import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { newGame } from '@/engine/state'
import { addMemory, compactMemories, deleteMemory, editMemory, ensureRelationship, formatContext, recordMemory, selectContext, setAffinity } from '@/engine/social'
import {
  bondDailyDecay,
  buildBondGraphData,
  cancelBondTransition,
  confirmRomanceBond,
  dampenAffinityDeltaBySolidity,
  ensureAllBondStates,
  ensureBondState,
  listNpcBondMemories,
  reconcileHostileBond,
  solidityTier,
} from '@/engine/bondWeb'
import { campLogActive, canPlayerConfess, syncCampLogMilestones } from '@/engine/campEvents'
import { guildQuests } from '@/engine/town'
import { npcRecord } from '@/engine/npcs'
import { freeSlave, joinParty } from '@/engine/party'
import { enslaveAbductedCompanion, persuadeAbductedCompanion, violateAbductedCompanion } from '@/engine/captives'
import { applyBondAiInsight, buildRuleBondInsight, parseBondInsightResponse } from '@/narrator/bondAi'
import { parseSaveFile } from '@/stores/saves'
import type { NpcRecord } from '@/engine/types'

function addNpc(s: ReturnType<typeof newGame>, overrides: Partial<NpcRecord>): NpcRecord {
  const npc: NpcRecord = {
    id: overrides.id ?? 'npc_bond_test',
    name: overrides.name ?? '商販莉莎',
    race: 'human',
    gender: 'female',
    role: 'commoner',
    occupation: '布商',
    level: 4,
    traits: ['精明', '熱心'],
    ...overrides,
  }
  s.npcs ??= {}
  s.npcs[npc.id] = npc
  ensureRelationship(s, npc)
  return npc
}

describe('記憶驅動人際關係網（bondWeb + social + campEvents + bondAi）', () => {
  it('1. 交易記憶需累積足夠往來並滿足好感門檻才確立「生意夥伴」，堅硬程度提供抗磨滅護盾', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 4001 })
    const merchant = addNpc(s, { id: 'npc_merch_1', name: '商賈安娜' })
    setAffinity(s, merchant.id, 15)

    addMemory(s, {
      time: { ...s.time },
      location: s.location,
      scene: '集市布坊',
      participants: ['pc', merchant.id],
      summary: '在布坊完成大筆絲綢買賣交易並議定折扣。',
      importance: 2,
    })

    const bond = ensureBondState(s, merchant.id)!
    // 單筆交易不再直接確立正式商夥，而是開啟轉變軌道
    expect(bond.type).toBe('acquaintance')
    expect(bond.transition?.to).toBe('business')

    // 多次交易完成確立並加深堅硬程度
    for (let i = 0; i < 4; i++) {
      addMemory(s, {
        time: { ...s.time, day: s.time.day + i },
        location: s.location,
        scene: '集市布坊',
        participants: ['pc', merchant.id],
        summary: `與${merchant.name}再次商貿採購與批發貨品，合作默契十足。`,
        importance: 2,
      })
    }
    expect(bond.type).toBe('business')
    const solAfterEstablish = bond.solidity
    expect(solAfterEstablish).toBeGreaterThan(0)

    for (let i = 0; i < 4; i++) {
      addMemory(s, {
        time: { ...s.time, day: s.time.day + 5 + i },
        location: s.location,
        scene: '集市布坊',
        participants: ['pc', merchant.id],
        summary: `與${merchant.name}履約交割大宗布料訂單。`,
        importance: 2,
      })
    }
    expect(bond.solidity).toBeGreaterThan(solAfterEstablish)
    expect(solidityTier(bond.solidity).level).toBeGreaterThanOrEqual(3)

    // 堅硬程度越高，普通小摩擦跌幅越被柔化，但背叛原樣不減免
    const softened = dampenAffinityDeltaBySolidity(s, merchant.id, -10, false)
    expect(Math.abs(softened)).toBeLessThan(10)
    expect(dampenAffinityDeltaBySolidity(s, merchant.id, -10, true)).toBe(-10)
  })

  it('2. 關係轉變鎖定機制：生意夥伴→相識好友開始轉變後，完成前絕不跳軌至第三種正面關係，且不可跳級直達摯友', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', gender: 'male', seed: 4002 })
    const npc = addNpc(s, { id: 'npc_trans_1', name: '藥鋪老闆麥爾斯' })
    setAffinity(s, npc.id, 15)

    // 先確立生意夥伴（Lv.1）
    for (let i = 0; i < 4; i++) {
      addMemory(s, {
        time: { ...s.time, day: 1 + i },
        location: s.location,
        participants: ['pc', npc.id],
        summary: '在藥鋪簽下長期藥草買賣交易約定並履約。',
        importance: 2,
      })
    }
    const bond = ensureBondState(s, npc.id)!
    expect(bond.type).toBe('business')
    setAffinity(s, npc.id, 30)

    // 談心記憶先開啟「生意夥伴(Lv.1) → 相識好友(Lv.2)」轉變並鎖定（絕不直接跳級到摯友 Lv.3）
    addMemory(s, {
      time: { ...s.time, day: 5 },
      location: s.location,
      participants: ['pc', npc.id],
      summary: '深夜在爐火邊促膝談心，傾訴彼此的童年心事。',
      importance: 2,
    })
    expect(bond.transition).toBeTruthy()
    expect(bond.transition!.from).toBe('business')
    expect(bond.transition!.to).toBe('friend')
    const progAfterTalk = bond.transition!.progress

    // 轉變鎖定期間，突然送一條戰鬥記憶（comrade方向）絕不可切走軌道！
    addMemory(s, {
      time: { ...s.time, day: 6 },
      location: s.location,
      participants: ['pc', npc.id],
      summary: '一同擊退襲擊商隊的哥布林戰鬥。',
      importance: 2,
    })
    expect(bond.transition!.to).toBe('friend')
    expect(bond.transition!.progress).toBe(progAfterTalk)

    // 持續談心推滿進度條 → 正式升級為相識好友（Lv.2），並將「生意夥伴」保留在過往淵源 pastBonds！
    for (let i = 0; i < 10 && bond.type !== 'friend'; i++) {
      addMemory(s, {
        time: { ...s.time, day: 7 + i },
        location: s.location,
        participants: ['pc', npc.id],
        summary: '再次徹夜長談彼此理想，聊得投機無比。',
        importance: 2,
      })
    }
    expect(bond.type).toBe('friend')
    expect(bond.transition ?? null).toBeNull()
    expect(bond.pastBonds).toContain('business')
  })

  it('3. 重大背叛直接崩斷正面轉變軌道，且「仇敵」單向無需確認即刻生效', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'rogue', gender: 'male', seed: 4003 })
    const npc = addNpc(s, { id: 'npc_betray_1', name: '旅伴艾倫' })
    setAffinity(s, npc.id, 15)

    for (let i = 0; i < 4; i++) {
      addMemory(s, {
        time: { ...s.time, day: 1 + i },
        location: s.location,
        participants: ['pc', npc.id],
        summary: '買賣貨物成為可靠的生意夥伴。',
        importance: 2,
      })
    }
    setAffinity(s, npc.id, 25)
    addMemory(s, {
      time: { ...s.time, day: 5 },
      location: s.location,
      participants: ['pc', npc.id],
      summary: '徹夜談心聊了許多心裡話。',
      importance: 2,
    })
    const bond = ensureBondState(s, npc.id)!
    expect(bond.transition?.to).toBe('friend')

    // 重大背叛（importance 3）立刻崩斷轉變，單向變仇敵！
    addMemory(s, {
      time: { ...s.time, day: 6 },
      location: s.location,
      participants: ['pc', npc.id],
      summary: '背叛並偷襲傷害了對方，強行劫財引發劇烈仇恨。',
      importance: 3,
      bondTag: 'betrayal',
    })
    expect(bond.transition ?? null).toBeNull()
    expect(['rival', 'enemy']).toContain(bond.type)

    // 另一位角色：單靠隱性好感暴跌至 -30，無需確認也立刻單向變成「仇敵」
    const npc2 = addNpc(s, { id: 'npc_hate_1', name: '暴躁獵人' })
    setAffinity(s, npc2.id, -35)
    expect(ensureBondState(s, npc2.id)!.type).toBe('enemy')
  })

  it('4. 戀人轉變進度滿 100% 進入等待定情儀式，自動觸發長休夜話表白與定情確立', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 4004 })
    const mate = addNpc(s, {
      id: 'npc_lover_mate',
      name: '女遊俠希兒',
      role: 'adventurer',
      class: 'ranger',
      level: 4,
    })
    joinParty(s, mate, 'voluntary')
    setAffinity(s, mate.id, 60)

    // 先推進戀愛記憶直到 awaitingCeremony
    for (let i = 0; i < 12; i++) {
      addMemory(s, {
        time: { ...s.time, day: 1 + i },
        location: s.location,
        participants: ['pc', mate.id],
        summary: '月下曖昧依偎，彼此臉紅心動、含情脈脈傾訴愛慕。',
        importance: 2,
        bondTag: 'romance',
      })
    }
    const bond = ensureBondState(s, mate.id)!
    expect(bond.transition?.to).toBe('lover')
    expect(bond.transition?.awaitingCeremony).toBe(true)

    // 即使隱性好感還沒刷到 80，也能直接解鎖主動表白與長休夜話表白待辦！
    expect(canPlayerConfess(s, mate.id)).toBe(true)
    syncCampLogMilestones(s)
    expect(campLogActive(s).some((e) => e.kind === 'confession' && e.npcId === mate.id)).toBe(true)

    // 確認定情後正式成為戀人並清空轉變鎖
    confirmRomanceBond(s, mate.id, false)
    expect(bond.type).toBe('lover')
    expect(bond.transition ?? null).toBeNull()
  })

  it('5. 未確立關係前的淺層日常記憶隨天數自然消退，而救命／重要記憶永不磨滅；釘選可復活珍藏', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', gender: 'male', seed: 4005 })
    const stranger = addNpc(s, { id: 'npc_fade_1', name: '路過旅人諾亞' })

    const shallow = addMemory(s, {
      time: { day: 1, hour: 10, minute: 0 },
      location: s.location,
      participants: ['pc', stranger.id],
      summary: '在廣場擦肩寒暄了兩句。',
      importance: 1,
      bondTag: 'meet',
    })
    const rescue = addMemory(s, {
      time: { day: 1, hour: 12, minute: 0 },
      location: s.location,
      participants: ['pc', stranger.id],
      summary: '在山道捨命相救，將瀕死的他背出險境。',
      importance: 3,
      bondTag: 'rescue',
    })
    expect(rescue.indelible).toBe(true)
    // 強制保留為未確立關係測試淺層記憶消退規則
    const bond = ensureBondState(s, stranger.id)!
    bond.type = 'acquaintance'
    bond.lastDeepenedDay = 1
    s.relationships![stranger.id]!.lastSeen = { time: { day: 1, hour: 12, minute: 0 }, location: s.location }

    // 推進 15 天無互動 → 淺層記憶淡忘 faded=true，救命記憶永不消退！
    const decayed = bondDailyDecay(s, 1, 16)
    expect(decayed.fadedMemories).toBeGreaterThanOrEqual(1)
    expect(shallow.faded).toBe(true)
    expect(rescue.faded).not.toBe(true)

    // 已淡忘記憶不會進 AI 檢索上下文
    const ctx = selectContext(s, { participants: ['pc', stranger.id], location: s.location, time: { day: 16, hour: 10, minute: 0 } })
    expect(ctx.memories.some((m) => m.id === shallow.id)).toBe(false)
    expect(ctx.memories.some((m) => m.id === rescue.id)).toBe(true)

    // 玩家手動釘選已淡忘記憶 → 立刻解除 faded 並標記永不磨滅！
    editMemory(s, shallow.id, { pinned: true })
    expect(shallow.faded).toBeFalsy()
    expect(shallow.indelible).toBe(true)

    // 測試主動保持距離中止轉變
    bond.transition = {
      from: 'acquaintance',
      to: 'confidant',
      progress: 12,
      required: 40,
      startedDay: 16,
      lastAdvanceDay: 16,
      catalystMemoryIds: [],
    }
    expect(cancelBondTransition(s, stranger.id)).toBe(true)
    expect(bond.transition ?? null).toBeNull()
  })

  it('6. AI 深度解讀禁含好感數字清洗 + 星圖二手人脈資料 + formatContext 隱性好感與新羈絆同步', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'wizard', gender: 'female', seed: 4006 })
    const baron = addNpc(s, { id: 'npc_baron', name: '男爵羅蘭', occupation: '男爵', nobleRank: 'baron', tags: ['noble'] })
    const earl = addNpc(s, { id: 'npc_earl', name: '伯爵維克多', occupation: '伯爵', nobleRank: 'earl', tags: ['noble'] })
    s.relationships![baron.id]!.toOthers[earl.id] = '王宮同僚'

    addMemory(s, {
      time: { ...s.time },
      location: s.location,
      participants: ['pc', baron.id],
      summary: '幫男爵辦妥貴族委託並獲得他在上流圈的賞識與引薦。',
      importance: 2,
      bondTag: 'noble_favor',
    })

    // AI 解讀安全解析應清洗意外輸出的好感度數字
    const parsed = parseBondInsightResponse(
      JSON.stringify({
        causeTag: '晨光貴族圈賞識',
        innerView: '我對你親密度 68，欣賞你的才幹與氣度，日後願為你引薦更高層貴族。',
        nextHint: '再協助處理一樁貴族事務即可更加穩固。',
      }),
      s,
      baron.id,
    )
    expect(parsed.innerView).not.toContain('68')
    applyBondAiInsight(s, baron.id, parsed)
    expect(ensureBondState(s, baron.id)!.causeTag).toBe('晨光貴族圈賞識')

    // 離線規則兜底正常運作
    const ruleInsight = buildRuleBondInsight(s, baron.id)
    expect(ruleInsight.source).toBe('rules')
    expect(ruleInsight.causeTag.length).toBeGreaterThan(0)

    // 星圖資料包含二手人脈連與節點記憶
    const graph = buildBondGraphData(s)
    expect(graph.nodes.length).toBeGreaterThanOrEqual(2)
    expect(graph.secondaryEdges.some((e) => (e.from === baron.id && e.to === earl.id) || (e.from === earl.id && e.to === baron.id))).toBe(true)
    expect(listNpcBondMemories(s, baron.id).length).toBeGreaterThanOrEqual(1)

    // 餵給 AI 的 formatContext 同時保留隱性親密度與新羈絆資訊
    const ctxText = formatContext(s, selectContext(s, { participants: ['pc', baron.id], location: s.location }))
    expect(ctxText).toContain('對方眼中關係')
    expect(ctxText).toContain('晨光貴族圈賞識')
    expect(ctxText).toContain('親密度')
  })

  it('7. 可產生並校驗 18 位完整羈絆星圖演示存檔（dev-bond-web-save.json）', () => {
    const outPath = resolve(process.cwd(), 'public/dev-bond-web-save.json')
    if (process.env.GENERATE_BOND_WEB_SAVE === '1') {
      const freshPath = resolve(process.cwd(), 'public/dev-fresh-save.json')
      const base = parseSaveFile(readFileSync(freshPath, 'utf-8'))
      const s = base.state
      s.time = { day: 18, hour: 10, minute: 30 }
      s.money_cc = 4280
      s.reputation = { ...(s.reputation ?? {}), dawn_kingdom: 18, guild: 26, holy_ring: 12 }
      s.guild = { rank: 'D', merit: 32 }
      const pc = s.party.find((m) => m.isPlayer)!
      pc.level = 6
      pc.hp = pc.maxHp = 52
      pc.xp = 1280
      s.inventory.push(
        { name: '治療藥劑', qty: 4 },
        { name: '銀製胸針', qty: 2 },
        { name: '晨光蜂蜜酒', qty: 3 },
      )

      const meet = (id: string, fallbackName: string, aff: number, toPlayer: string) => {
        const rec = npcRecord(s, id)
        const rel = ensureRelationship(s, rec ?? { id, name: fallbackName })
        setAffinity(s, id, aff)
        rel.toPlayer = toPlayer
        rel.firstMet = { time: { day: 1, hour: 9, minute: 0 }, location: 'dawnlight' }
        rel.lastSeen = { time: { day: 17, hour: 18, minute: 0 }, location: 'dawnlight' }
        return { rec, rel }
      }
      const mem = (
        id: string,
        day: number,
        scene: string,
        summary: string,
        importance: 1 | 2 | 3,
        bondTag?: Parameters<typeof addMemory>[1]['bondTag'],
        indelible?: boolean,
      ) =>
        addMemory(s, {
          time: { day, hour: 14, minute: 0 },
          location: 'dawnlight',
          scene,
          participants: ['pc', id],
          summary,
          importance,
          ...(bondTag ? { bondTag } : {}),
          ...(indelible !== undefined ? { indelible } : {}),
        })

      // 讓米菈、琥珀、莉莉安入隊隨行（4人滿編冒險隊！）
      for (const pid of ['npc_mira', 'npc_amber', 'npc_lilian']) {
        const rec = npcRecord(s, pid)
        if (rec && !s.party.some((m) => m.id === pid)) {
          joinParty(s, rec, 'voluntary')
        }
      }

      // 1) 米菈：結髮眷侶（銘刻骨血）
      const mira = meet('npc_mira', '米菈', 95, '與你歷經無數生死，已在晨曦聖堂許下白首誓約的結髮妻子。')
      mira.rel.romance = 'spouse'
      mira.rel.marriedDay = 15
      mira.rel.marriedAt = 'dawnlight'
      mem('npc_mira', 3, '蛇溪洞窟・深層', '在洞窟塌方時你捨身護住米菈，兩人背靠背殺出重圍。', 3, 'rescue', true)
      mem('npc_mira', 11, '晨光城・日輪廣場', '煙火夜色下與米菈互訴心意，成為彼此的戀人。', 3, 'romance', true)
      mem('npc_mira', 15, '晨曦聖堂', '在眾人與鐘聲見證下與米菈舉辦正式婚禮，結為夫妻。', 3, 'romance', true)
      confirmRomanceBond(s, 'npc_mira', true)
      ensureBondState(s, 'npc_mira')!.solidity = 94
      ensureBondState(s, 'npc_mira')!.causeTag = '聖堂白首與生死之誓'
      ensureBondState(s, 'npc_mira')!.innerView = '不管前路還有多少風雪，只要你在身旁，我便再也不會畏懼。'

      // 2) 琥珀：並肩戰友 → 心動戀人（進度 100% awaitingCeremony，今晚長休夜話定情！）
      meet('npc_amber', '琥珀', 76, '並肩作戰至今，藏在眼底的眷戀已經快要藏不住了。')
      mem('npc_amber', 2, '舊礦坑外圍', '與琥珀默契配合清剿礦坑魔物，從此並肩同行。', 2, 'combat')
      mem('npc_amber', 8, '林間營火', '夜深守夜時琥珀第一次靠在你肩上，輕聲談起往事與心動。', 2, 'romance')
      mem('npc_amber', 14, '河畔長橋', '暮色微風中並肩散步，兩人指尖相觸，曖昧情愫滿溢。', 2, 'romance')
      const amberBond = ensureBondState(s, 'npc_amber')!
      amberBond.type = 'comrade'
      amberBond.solidity = 68
      amberBond.causeTag = '並肩作戰・情愫暗生'
      amberBond.innerView = '嘴上總說只是搭檔，可每次見你受傷，我的心都比誰都慌……今晚營火邊，該告訴你了。'
      amberBond.transition = {
        from: 'comrade',
        to: 'lover',
        progress: 82,
        required: 82,
        startedDay: 8,
        lastAdvanceDay: 17,
        awaitingCeremony: true,
        catalystMemoryIds: (s.memories ?? []).filter((m) => m.participants.includes('npc_amber') && m.bondTag === 'romance').map((m) => m.id),
      }
      syncCampLogMilestones(s)

      // 3) 莉娜：心動戀人（牢不可破）
      const lina = meet('npc_lina', '莉娜', 86, '月下定情的溫柔戀人，總在旅途間掛念你的安危。')
      lina.rel.romance = 'lover'
      mem('npc_lina', 6, '月光長廊', '與莉娜在長廊下互訴愛慕、定下戀人約定。', 3, 'romance', true)
      mem('npc_lina', 13, '紅橡木酒館', '久別重逢，兩人深情相擁並共飲蜂蜜酒。', 2, 'romance')
      confirmRomanceBond(s, 'npc_lina', false)
      ensureBondState(s, 'npc_lina')!.solidity = 78
      ensureBondState(s, 'npc_lina')!.causeTag = '月下定情・相思難忘'

      // 4) 莉莉安：並肩戰友（銘刻骨血）
      meet('npc_lilian', '莉莉安', 64, '無條件把後背交給你的鐵血戰友。')
      mem('npc_lilian', 4, '幽暗古墓', '在古墓伏擊戰中你替莉莉安擋下致命毒箭，死裡逃生。', 3, 'rescue', true)
      mem('npc_lilian', 9, '灰霧林地', '與莉莉安合力斬殺林地首領魔狼，凱旋而歸。', 3, 'combat', true)
      mem('npc_lilian', 16, '晨光城近郊', '再度聯手肅清城郊盜匪營寨，配合滴水不漏。', 2, 'combat')
      const lilBond = ensureBondState(s, 'npc_lilian')!
      lilBond.type = 'comrade'
      lilBond.solidity = 88
      lilBond.causeTag = '幽暗古墓擋箭共生死'
      lilBond.innerView = '這條命有一半是你從鬼門關拉回來的，只要你一聲令下，刀山火海我陪你闖。'

      // 5) 羅莎琳（紅橡木酒館老闆娘）：生意夥伴 ──▶ 知心摯友（鎖定轉變中 66%！）
      meet('npc_rosalyn_tavern', '羅莎琳', 48, '從精明掌櫃漸漸把你當成能吐露心事的貼心人。')
      mem('npc_rosalyn_tavern', 2, '紅橡木酒館', '在酒館常年採購補給並談妥熟客折扣交易。', 2, 'trade')
      mem('npc_rosalyn_tavern', 7, '紅橡木酒館', '幫羅莎琳解決酒窖貨款難題，交易往來越發默契。', 2, 'trade')
      const rt1 = mem('npc_rosalyn_tavern', 12, '紅橡木酒館・吧台', '打烊後留下陪羅莎琳促膝談心，聽她說起早年開店的辛酸。', 2, 'heart_talk')
      const rt2 = mem('npc_rosalyn_tavern', 16, '紅橡木酒館・吧台', '再度深夜長談彼此理想，聊得投機無比。', 2, 'heart_talk')
      const rosBond = ensureBondState(s, 'npc_rosalyn_tavern')!
      rosBond.type = 'business'
      rosBond.solidity = 52
      rosBond.causeTag = '紅橡木吧台常客深談'
      rosBond.innerView = '起初只當你是爽快的熟客，這幾晚聊下來，才發現你比誰都懂我心裡的苦。'
      rosBond.transition = {
        from: 'business',
        to: 'confidant',
        progress: 48,
        required: 73,
        startedDay: 12,
        lastAdvanceDay: 16,
        catalystMemoryIds: [rt1.id, rt2.id],
      }

      // 6) 蕾娜（賣花的姑娘）：知心摯友（過往淵源：business）
      meet('npc_lena', '蕾娜', 58, '從花攤熟客走成無話不談的暖心知己。')
      mem('npc_lena', 3, '日輪廣場花攤', '多次向蕾娜買花並幫她趕走刁難的醉漢。', 2, 'trade')
      mem('npc_lena', 10, '城南花園', '午後並肩坐在花圃邊聊遍家常與心願，徹底交心。', 2, 'heart_talk')
      const lenaBond = ensureBondState(s, 'npc_lena')!
      lenaBond.type = 'confidant'
      lenaBond.solidity = 58
      lenaBond.pastBonds = ['business']
      lenaBond.transition = null
      lenaBond.causeTag = '花攤熟客・午後交心'
      lenaBond.innerView = '每次遠遠看見你走來，心情就會亮起來；有什麼心事我都願意第一個告訴你。'

      // 7) 奧蕾莉亞女卿（執政女卿）：賞識與引薦（牢不可破 + 貴族二手人脈樞紐！）
      const aur = meet('npc_aurelia_special', '奧蕾莉亞女卿', 62, '十分欣賞你的見識與格局，願在晨曦王國上流圈替你美言引薦。')
      mem('npc_aurelia_special', 9, '日輪廣場・舌戰', '在廣場唇槍舌劍以嚴密邏輯折服奧蕾莉亞女卿，贏得高階權貴青睞。', 3, 'noble_favor', true)
      mem('npc_aurelia_special', 14, '晨曦市政廳', '圓滿辦妥奧蕾莉亞女卿交代的王國商道秘務，獲許引薦承諾。', 3, 'noble_favor', true)
      const aurBond = ensureBondState(s, 'npc_aurelia_special')!
      aurBond.type = 'patron'
      aurBond.solidity = 74
      aurBond.causeTag = '舌戰折服・許諾王宮引薦'
      aurBond.innerView = '難得在民間見到有如此膽識與分寸的年輕人，若你聲望齊備，我願親筆為你舉薦授勳。'

      // 8) 洛倫佐・德・瓦洛（貴族）：生意夥伴 ──▶ 賞識與引薦（轉變鎖定 52%）
      const lor = meet('npc_lorenzo_valois', '洛倫佐・德・瓦洛', 38, '起初只是利益往來，如今正逐漸對你刮目相看。')
      mem('npc_lorenzo_valois', 5, '貴族區沙龍', '與洛倫佐做了一筆稀有礦石買賣交易。', 2, 'trade')
      const lorCat = mem('npc_lorenzo_valois', 15, '貴族晚宴', '在晚宴上替洛倫佐化解尷尬，贏得對方賞識。', 2, 'noble_favor')
      const lorBond = ensureBondState(s, 'npc_lorenzo_valois')!
      lorBond.type = 'business'
      lorBond.solidity = 36
      lorBond.causeTag = '沙龍商契・晚宴相助'
      lorBond.transition = {
        from: 'business',
        to: 'patron',
        progress: 34,
        required: 65,
        startedDay: 15,
        lastAdvanceDay: 15,
        catalystMemoryIds: [lorCat.id],
      }

      // 9) 塞德里克大主教：賞識與引薦（穩固深厚）
      const ced = meet('npc_cedric_special', '塞德里克大主教', 52, '對你虔誠正直的品格讚許有加的聖堂高層。')
      mem('npc_cedric_special', 12, '晨曦聖堂', '協助大主教淨化城郊邪祟祭壇，深得教會賞識。', 3, 'noble_favor', true)
      const cedBond = ensureBondState(s, 'npc_cedric_special')!
      cedBond.type = 'patron'
      cedBond.solidity = 56
      cedBond.causeTag = '淨化祭壇・聖堂嘉許'

      // 10) 安納塔西亞（王室）：恩情與守護（牢不可破）
      const ana = meet('npc_anastasia', '安納塔西亞', 66, '銘記你曾於危難之際挺身護駕的王室貴人。')
      mem('npc_anastasia', 10, '晨光城郊古道', '馬車遇襲時你捨身擊退刺客，護得安納塔西亞安然無恙。', 3, 'rescue', true)
      const anaBond = ensureBondState(s, 'npc_anastasia')!
      anaBond.type = 'benefactor'
      anaBond.solidity = 72
      anaBond.causeTag = '古道護駕・銘記救命恩'

      // 11) 希爾德加德（怪人魔導師）：師徒授業（穩固深厚）
      meet('npc_hildegard', '希爾德加德', 45, '嘴上嫌你笨拙、實則傾囊相授的怪才魔導師。')
      mem('npc_hildegard', 6, '鐘樓奧術閣', '虛心向希爾德加德拜師請教高階魔紋與施法訣竅。', 3, 'mentorship', true)
      const hilBond = ensureBondState(s, 'npc_hildegard')!
      hilBond.type = 'mentor'
      hilBond.solidity = 54
      hilBond.causeTag = '鐘樓請教・傾囊傳藝'

      // 12) 米米（見習女僕）：家僕與後勤（穩固深厚）
      meet('npc_mimi', '米米', 46, '勤快貼心、把你的行囊與營地料理得井井有條的小女僕。')
      mem('npc_mimi', 7, '城西宅院', '邀米米幫忙打理營地後勤與熱騰騰的晨間餐點。', 2, 'household')
      const mimiBond = ensureBondState(s, 'npc_mimi')!
      mimiBond.type = 'household'
      mimiBond.solidity = 48
      mimiBond.causeTag = '細心持家・營地熱膳'

      // 13) 艾莉諾・晨光：知心摯友（漸成氣候）
      const ele = meet('npc_eleanor_dawn', '艾莉諾・晨光', 42, '溫婉善良的聖堂修女，常與你分享城中見聞與祈願。')
      mem('npc_eleanor_dawn', 11, '聖堂中庭', '與艾莉諾在庭院樹下談心祈禱，彼此心意投契。', 2, 'heart_talk')
      const eleBond = ensureBondState(s, 'npc_eleanor_dawn')!
      eleBond.type = 'confidant'
      eleBond.solidity = 38
      eleBond.causeTag = '聖堂樹下・溫言敘心'

      // 14) 托比亞斯・葛林：恩情與守護（穩固深厚）
      const tob = meet('npc_tobias_green', '托比亞斯・葛林', 49, '曾於惡戰後施以聖光妙手救回你性命的醫者牧師。')
      mem('npc_tobias_green', 5, '城東醫館', '你身中劇毒倒在城門前，托比亞斯徹夜守候施法相救。', 3, 'rescue', true)
      const tobBond = ensureBondState(s, 'npc_tobias_green')!
      tobBond.type = 'benefactor'
      tobBond.solidity = 52
      tobBond.causeTag = '徹夜施救・解毒續命'

      // 15) 席恩（吟遊詩人）：萍水相逢 ──▶ 知心摯友（轉變中 45%）
      meet('npc_sean_minstrel', '席恩', 24, '把你的冒險事蹟寫進民謠裡傳唱的灑脫詩人。')
      const seanCat = mem('npc_sean_minstrel', 16, '紅橡木酒館', '請席恩喝了兩杯麥酒，聽他彈琴聊起大陸奇聞。', 1, 'heart_talk')
      const seanBond = ensureBondState(s, 'npc_sean_minstrel')!
      seanBond.type = 'acquaintance'
      seanBond.solidity = 16
      seanBond.causeTag = '酒館對飲・彈唱結緣'
      seanBond.transition = {
        from: 'acquaintance',
        to: 'confidant',
        progress: 9,
        required: 20,
        startedDay: 16,
        lastAdvanceDay: 16,
        catalystMemoryIds: [seanCat.id],
      }

      // 16) 布倫南：萍水相逢（附帶 1 條 15 天前已自然淡忘的「🌫️ 已淡忘」淺層記憶！）
      meet('npc_brennan_tavern', '布倫南', 5, '曾在酒館打過照面的匆匆過客。')
      const oldMem = mem('npc_brennan_tavern', 2, '紅橡木酒館', '在酒館門口與布倫南擦肩寒暄了幾句天氣。', 1, 'meet', false)
      oldMem.faded = true
      const breBond = ensureBondState(s, 'npc_brennan_tavern')!
      breBond.type = 'acquaintance'
      breBond.solidity = 8
      breBond.causeTag = '酒館一面之緣'
      breBond.lastDeepenedDay = 2

      // 17) 蕾婭（灰石堡女百夫長）：嫌隙宿怨（血紅鋸齒線，過往淵源：comrade）
      meet('npc_leia', '蕾婭', -22, '曾有一面並肩卻因立場尖銳對立而結下芥蒂的女百夫長。')
      mem('npc_leia', 13, '地牢石門', '在任務處置上與蕾婭激烈爭執翻臉，彼此針鋒相對。', 2, 'betrayal')
      const leiaBond = ensureBondState(s, 'npc_leia')!
      leiaBond.type = 'rival'
      leiaBond.pastBonds = ['comrade']
      leiaBond.solidity = 46
      leiaBond.transition = null
      leiaBond.causeTag = '立場決裂・針鋒相對'
      leiaBond.innerView = '別以為這件事就這麼算了，下一次在戰場或公堂遇見，我定要討個說法。'

      // 18) 魯恩：仇敵（單向無需確認！粗壯裂紋血紅鋸齒線）
      meet('npc_rune', '魯恩', -68, '因當年背信構陷而恨你入骨的死敵。')
      mem('npc_rune', 14, '黑市暗巷', '在暗巷中徹底撕破臉並遭其構陷偷襲，結下不共戴天之仇。', 3, 'betrayal', true)
      const runeBond = ensureBondState(s, 'npc_rune')!
      runeBond.type = 'enemy'
      runeBond.solidity = 82
      runeBond.transition = null
      runeBond.causeTag = '暗巷背信・死仇難解'
      runeBond.innerView = '只要我還活著一天，就絕不會放過你——這筆血帳遲早要連本帶利討回來！'

      // 編織 NPC 之間豐富的「二手人脈網（toOthers）」供星圖展示！
      aur.rel.toOthers = {
        ...aur.rel.toOthers,
        npc_lorenzo_valois: '政壇盟友',
        npc_cedric_special: '議事同僚',
        npc_anastasia: '王室舊識',
      }
      lor.rel.toOthers = { ...lor.rel.toOthers, npc_aurelia_special: '仰慕引薦人', npc_rosalyn_tavern: '酒館常客' }
      ced.rel.toOthers = { ...ced.rel.toOthers, npc_eleanor_dawn: '聖堂下屬', npc_tobias_green: '同門牧師' }
      ele.rel.toOthers = { ...ele.rel.toOthers, npc_tobias_green: '聖堂同袍', npc_lena: '摯友' }
      tob.rel.toOthers = { ...tob.rel.toOthers, npc_eleanor_dawn: '聖堂同袍' }
      ana.rel.toOthers = { ...ana.rel.toOthers, npc_aurelia_special: '朝堂重臣', npc_leia: '麾下舊部' }

      // 刷新晨光城最新五色 3D 委託公告欄
      guildQuests(s)
      ensureAllBondStates(s)

      const payload = JSON.stringify({ state: s, narrations: base.narrations ?? {}, usage: base.usage ?? {} })
      // 嚴格通過遊戲真實 parseSaveFile + Schema 校驗！
      const verified = parseSaveFile(payload)
      expect(Object.keys(verified.state.relationships ?? {}).length).toBeGreaterThanOrEqual(18)
      writeFileSync(outPath, payload, 'utf-8')
    }

    if (existsSync(outPath)) {
      const parsed = parseSaveFile(readFileSync(outPath, 'utf-8'))
      expect(Object.keys(parsed.state.relationships ?? {}).length).toBeGreaterThanOrEqual(18)
    }
  })

  it('8. 對隨隊俘虜進行侵犯／刻印奴隸時，絕不誤傷同隊旁觀的自願隊友，並支援舊檔假仇敵自癒', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 4008 })
    // 1) 加入親近信任的自願隊友蕾婭
    const leia = addNpc(s, { id: 'npc_leia_test', name: '蕾婭', role: 'guard', class: 'fighter', level: 5 })
    joinParty(s, leia, 'voluntary')
    const leiaRel = ensureRelationship(s, leia)
    setAffinity(s, leia.id, 65)
    const leiaBond = ensureBondState(s, leia.id)!
    leiaBond.type = 'confidant'
    leiaBond.solidity = 60

    // 2) 加入一名隨隊俘虜
    const captive = addNpc(s, { id: 'npc_bandit_cap', name: '山賊頭目', class: 'rogue', level: 3 })
    joinParty(s, captive, 'captive')
    ensureRelationship(s, captive)

    // 3) 連續對俘虜執行侵犯與刻印奴隸
    violateAbductedCompanion(s, captive.id)
    enslaveAbductedCompanion(s, captive.id)

    // 俘虜本人應受到背叛／敵意懲罰
    expect(['rival', 'enemy']).toContain(ensureBondState(s, captive.id)!.type)
    // 同隊旁觀的自願隊友蕾婭必須毫髮無傷！
    expect(ensureBondState(s, leia.id)!.type).toBe('confidant')
    expect(ensureBondState(s, leia.id)!.solidity).toBe(60)
    expect(leiaRel.affinity).toBe(65)

    // 4) 模擬已被 v0.7.3 舊 Bug 誤傷成仇敵的存檔（好感 65、無敵對標記、僅有針對俘虜的背叛記憶）
    const corrupted = ensureBondState(s, leia.id)!
    corrupted.pastBonds = ['comrade']
    corrupted.type = 'enemy'
    corrupted.solidity = 55
    corrupted.causeTag = '深仇大恨不共戴天'
    // 重新確保狀態時自動自癒回 comrade
    const healed = ensureBondState(s, leia.id)!
    expect(healed.type).toBe('comrade')
    expect(healed.solidity).toBeGreaterThanOrEqual(45)
  })

  it('9. 劇情／委託／夢境／AI 總結敏感詞絕不誤傷隊友與友方，且支援俘虜轉正和解、護盾防秒殺、刪記憶重算、安全合併與正確離線側寫', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 4009 })
    const mate = addNpc(s, { id: 'npc_isadora_t', name: '伊莎朵拉', class: 'wizard', level: 5 })
    joinParty(s, mate, 'voluntary')
    const rel = ensureRelationship(s, mate)
    setAffinity(s, mate.id, 60)
    const bond = ensureBondState(s, mate.id)!
    bond.type = 'confidant'
    bond.solidity = 80

    // A) 劇情私奔完成（importance 3 + 含「趕出」+ 正好感）絕不能把伊莎朵拉打成仇敵或嫌隙
    recordMemory(s, {
      schema_version: '0.1',
      report_id: 'rep-elope',
      kind: 'event',
      time: { start: { ...s.time }, end: { ...s.time } },
      location: { at: s.location, region: 'central' },
      party: [{ id: 'pc', name: '林恩', race: 'human', class: 'fighter', level: 5, hp: 30, max_hp: 30, status: [] }, { id: mate.id, name: mate.name, race: 'human', class: 'mage', level: 5, hp: 25, max_hp: 25, status: [] }],
      others: [{ id: mate.id, name: mate.name, role: 'npc' }],
      story: { id: 'isadora_elope', node: 'vow', status: 'completed' },
      timeline: [],
      outcome: { result: 'success', summary: '侯爵把你們趕出了大門。伊莎朵拉卻笑了：走，我們私奔！', tags: ['特殊任務'] },
      changes: { affinity: [{ npc: mate.id, delta: 20, after: 80 }] },
    })
    expect(ensureBondState(s, mate.id)!.type).toBe('confidant')

    // B) 接取含「襲擊了／勒索」摘要的任務、夢境「強迫自己醒過來」、否定句「不會背叛」全都不誤傷全隊
    addMemory(s, {
      time: { ...s.time },
      location: s.location,
      participants: ['pc', mate.id],
      summary: '飛龍襲擊了朝聖隊伍，有人拿信來勒索她，她發誓絕不會背叛，你強迫自己醒過來。',
      importance: 3,
    })
    expect(ensureBondState(s, mate.id)!.type).toBe('confidant')

    // C) 俘虜先變仇敵 → 刷好感後透過 reconcileHostileBond / 說服轉正 → 正式脫離仇敵成為戰友
    const cap = addNpc(s, { id: 'npc_cap_reconcile', name: '雪刃', class: 'rogue', level: 4 })
    joinParty(s, cap, 'captive')
    ensureRelationship(s, cap)
    setAffinity(s, cap.id, -35)
    expect(ensureBondState(s, cap.id)!.type).toBe('enemy')
    setAffinity(s, cap.id, 20)
    reconcileHostileBond(s, cap.id, 'comrade', '戰後冰釋並肩同行')
    expect(ensureBondState(s, cap.id)!.type).toBe('comrade')

    // D) 敵對角色的離線規則側寫絕不寫出深情台詞，且離線兜底不寫 aiRefinedDay
    const foe = addNpc(s, { id: 'npc_true_foe', name: '惡棍布蘭', class: 'rogue', level: 3 })
    ensureRelationship(s, foe)
    setAffinity(s, foe.id, -50)
    const foeBond = ensureBondState(s, foe.id)!
    expect(foeBond.type).toBe('enemy')
    const ruleInsight = buildRuleBondInsight(s, foe.id)
    expect(ruleInsight.innerView).not.toContain('這份情分')
    applyBondAiInsight(s, foe.id, ruleInsight)
    expect(foeBond.aiRefinedDay).toBeUndefined()

    // E) 高堅硬度（>= 75）正面好友好感跌穿 -25 時，護盾生效：先裂解為 rival 而非一步秒成 enemy
    const shieldPal = addNpc(s, { id: 'npc_shield_pal', name: '鐵盾霍克', class: 'fighter', level: 6 })
    ensureRelationship(s, shieldPal)
    const spBond = ensureBondState(s, shieldPal.id)!
    spBond.type = 'comrade'
    spBond.solidity = 85
    setAffinity(s, shieldPal.id, -30)
    expect(ensureBondState(s, shieldPal.id)!.type).toBe('rival')

    // F) 刪除誤判背叛記憶後自動解除假仇敵；取消釘選能正常取消 indelible
    const pal2 = addNpc(s, { id: 'npc_del_mem', name: '書記官艾拉', class: 'wizard', level: 2 })
    ensureRelationship(s, pal2)
    setAffinity(s, pal2.id, 5)
    const badMem = addMemory(s, {
      time: { ...s.time },
      location: s.location,
      participants: ['pc', pal2.id],
      summary: '背叛並偷襲傷害了對方。',
      importance: 3,
      bondTag: 'betrayal',
    })
    expect(['rival', 'enemy']).toContain(ensureBondState(s, pal2.id)!.type)
    deleteMemory(s, badMem.id)
    expect(ensureBondState(s, pal2.id)!.type).toBe('acquaintance')

    const pinMem = addMemory(s, {
      time: { ...s.time },
      location: s.location,
      participants: ['pc', pal2.id],
      summary: '在廣場打招呼閒聊。',
      importance: 1,
    })
    editMemory(s, pinMem.id, { pinned: true })
    expect(pinMem.indelible).toBe(true)
    editMemory(s, pinMem.id, { pinned: false })
    expect(pinMem.indelible).toBe(false)

    // G) compactMemories 絕不跨人物拼接不同 NPC 的日常記憶
    s.memories = []
    for (let i = 0; i < 35; i++) {
      s.memories.push({
        id: `m-a-${i}`,
        time: { day: 1, hour: 8, minute: i },
        location: s.location,
        participants: ['pc', mate.id],
        summary: `與伊莎朵拉日常對話 ${i}`,
        importance: 1,
        bondTag: 'heart_talk',
      })
      s.memories.push({
        id: `m-b-${i}`,
        time: { day: 1, hour: 9, minute: i },
        location: s.location,
        participants: ['pc', pal2.id],
        summary: `與艾拉日常對話 ${i}`,
        importance: 1,
        bondTag: 'meet',
      })
    }
    compactMemories(s, 30)
    for (const m of s.memories) {
      expect(m.participants.includes(mate.id) && m.participants.includes(pal2.id)).toBe(false)
    }

    // 確認 freeSlave / persuadeAbductedCompanion 類型引用無誤
    expect(typeof freeSlave).toBe('function')
    expect(typeof persuadeAbductedCompanion).toBe('function')
  })
})

import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  campLogActive,
  canPlayerConfess,
  isLover,
  markCampEventsConsumed,
  noteCampEvent,
  planCampNight,
  promoteHiredToPartner,
  resolveConfession,
  resolveCompanionConflict,
  resolveFriendlyFire,
  resolveTrustCrisis,
  syncCampLogMilestones,
} from '@/engine/campEvents'
import { enterCampMap, exitCampMap, isInCampMap } from '@/engine/campMaps'
import { CAMP_BACKGROUNDS, CAMP_PREP_LINES, continueCampFreeChat, evaluateCampPlayerReply, generateCampNightDrama, inferPlayerReplyIntent } from '@/engine/campNightAi'
import { findKind, enterLocation, currentArea, isRevealed } from '@/engine/grid'
import { getGalgameSpriteSet, resolveGalgameSpriteVariant } from '@/engine/galgameSprites'
import { npcRecord } from '@/engine/npcs'
import { joinParty } from '@/engine/party'
import { peopleHere } from '@/engine/population'
import { ensureRelationship, setAffinity } from '@/engine/social'
import { newGame } from '@/engine/state'
import { parseSaveFile } from '@/stores/saves'

const OFFLINE_AI = { ready: false, provider: 'openai' as const, config: { apiKey: '', model: '', baseUrl: '' } }

function buildAmberTestState() {
  const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 202612 })
  state.money_cc = 2500
  state.time = { day: 4, hour: 21, minute: 30 }
  state.inventory.push({ name: '乾糧', qty: 12 })
  enterLocation(state)

  // 把主角直接擺在晨光城旅店門口／旅店格，方便老大讀檔後立刻點底部正中大圓「長休」按鈕體驗！
  const area = currentArea(state)
  const innSpot = findKind(area, 'inn')
  if (innSpot) {
    state.position = { area: area.key, x: innSpot.x, y: innSpot.y }
  }

  // 1. 琥珀（好感 80，正式夥伴）：因個人劇情自帶表白，不應走長休 80 好感通用表白
  const amberRec = npcRecord(state, 'npc_amber')!
  joinParty(state, amberRec, 'voluntary')
  ensureRelationship(state, amberRec)
  setAffinity(state, 'npc_amber', 80)

  // 2. 莉娜（雇傭狀態 hired，好感 44）：觸發「雇傭好感 40+ 主動轉正成為正式夥伴」，順延於第二次長休演繹
  const linaRec = npcRecord(state, 'npc_lina')!
  joinParty(state, linaRec, 'hired')
  ensureRelationship(state, linaRec)
  setAffinity(state, 'npc_lina', 44)

  // 3. 瑟琳（正式夥伴 voluntary，好感 80）：無個人故事表白，觸發「長休高好感主動表白」
  const seleneRec = npcRecord(state, 'npc_selene')!
  joinParty(state, seleneRec, 'voluntary')
  ensureRelationship(state, seleneRec)
  setAffinity(state, 'npc_selene', 80)

  // 額外記上一條白天並肩討伐強敵的關聯事件，展示「優先級排隊＋關聯事件串聯」效果！
  noteCampEvent(state, {
    kind: 'boss_victory',
    npcId: 'npc_selene',
    npcName: '瑟琳',
    title: '聯手討伐溪蛇魔母後的慶功之夜',
    summary: '今天小隊在地下城深處合力擊倒了強敵「溪蛇魔母」，瑟琳在危急關頭替你擋下了致命一擊。',
    expiresDay: state.time.day + 3,
  })
  syncCampLogMilestones(state)
  return state
}

describe('Camp long rest notebook, priority linking, dual-AI fallback, and camp maps', () => {
  it('queues confession (80) only for non-story-confession partners, excludes Amber, and links boss_victory cleanly by priority', () => {
    const state = buildAmberTestState()
    const active = campLogActive(state)
    expect(active.map((e) => e.kind)).toEqual(['confession', 'hired_to_partner', 'boss_victory'])

    // 第一次長休主戲：瑟琳（無劇情表白正式夥伴）80 好感表白；琥珀因故事自帶表白絕不會被記進長休表白！
    const plan1 = planCampNight(state)
    expect(plan1.primary?.kind).toBe('confession')
    expect(plan1.primary?.npcId).toBe('npc_selene')
    expect(active.some((e) => e.kind === 'confession' && e.npcId === 'npc_amber')).toBe(false)
    expect(plan1.linked.some((e) => e.kind === 'boss_victory')).toBe(true)
    expect(plan1.remainingCount).toBe(1)

    // 結算第一晚後，第二次長休主戲自然輪到「莉娜（雇傭 44 好感）主動轉為正式夥伴」
    markCampEventsConsumed(state, [plan1.primary!.id, ...plan1.linked.map((e) => e.id)])
    const plan2 = planCampNight(state)
    expect(plan2.primary?.kind).toBe('hired_to_partner')
    expect(plan2.primary?.npcId).toBe('npc_lina')
  })

  it('runs 100% offline rules drama with separated narration/dialogue and free-text intent settlement', async () => {
    const state = buildAmberTestState()
    expect(CAMP_PREP_LINES.length).toBeGreaterThanOrEqual(12)
    expect(Object.keys(CAMP_BACKGROUNDS)).toEqual(['inn', 'camp', 'safe', 'home'])

    const plan = planCampNight(state)
    const drama = await generateCampNightDrama({
      state,
      place: 'inn',
      plan,
      language: 'zh-Hans',
      scriptAi: OFFLINE_AI,
      proseAi: OFFLINE_AI,
    })
    expect(drama.source).toBe('rules')
    expect(drama.decisionKind).toBe('confession')
    expect(drama.beats.length).toBeGreaterThanOrEqual(2)
    expect(drama.beats.every((b) => (b.kind === 'narration' && b.narration.length > 0 && !b.dialogue) || (b.kind === 'dialogue' && (b.dialogue?.length ?? 0) > 0 && !b.narration))).toBe(true)

    // 玩家自由打字答應琥珀表白 → 判定為 accept 並落盤成為戀人
    expect(inferPlayerReplyIntent('confession', '我也喜欢你，琥珀，我们在一起吧')).toBe('accept')
    expect(inferPlayerReplyIntent('confession', '抱歉，我还是想先保持朋友关系')).toBe('decline')

    const evalRes = await evaluateCampPlayerReply({
      state,
      drama,
      playerText: '当然愿意，以后你就是我的恋人了！',
      language: 'zh-Hans',
      judgeAi: OFFLINE_AI,
      proseAi: OFFLINE_AI,
    })
    expect(evalRes.intent).toBe('accept')
    expect(evalRes.replyBeats.some((b) => b.kind === 'narration' && b.narration.length > 0)).toBe(true)
    expect(evalRes.replyBeats.some((b) => b.kind === 'dialogue' && (b.dialogue?.length ?? 0) > 0)).toBe(true)

    const outcome = resolveConfession(state, 'npc_selene', true, 'npc')
    expect(outcome.changed).toBe(true)
    expect(isLover(state, 'npc_selene')).toBe(true)
    expect(canPlayerConfess(state, 'npc_selene')).toBe(false)
    expect(canPlayerConfess(state, 'npc_amber')).toBe(false)
  })

  it('promotes hired companion to voluntary partner at 40+ and restricts trust-crisis split strictly to hired bond', () => {
    const state = buildAmberTestState()
    const lina = state.party.find((m) => m.id === 'npc_lina')!
    const selene = state.party.find((m) => m.id === 'npc_selene')!
    expect(lina.bond).toBe('hired')
    expect(selene.bond).toBe('voluntary')

    // 正式夥伴（voluntary）即使信任危機談崩也絕不散夥
    const partnerCrisis = resolveTrustCrisis(state, 'npc_selene', 'split')
    expect(partnerCrisis.leftParty).toBeFalsy()
    expect(state.party.some((m) => m.id === 'npc_selene')).toBe(true)

    // 雇傭狀態（hired）接受轉正後成為正式夥伴 voluntary
    const promo = promoteHiredToPartner(state, 'npc_lina', true)
    expect(promo.changed).toBe(true)
    expect(lina.bond).toBe('voluntary')

    // 驗證若仍是雇傭狀態（另建狀態）談崩才會散夥
    const state2 = buildAmberTestState()
    const hiredSplit = resolveTrustCrisis(state2, 'npc_lina', 'split')
    expect(hiredSplit.leftParty).toBe(true)
    expect(state2.party.some((m) => m.id === 'npc_lina')).toBe(false)
  })

  it('builds distinct camp special maps per rest place, populates all companions for chat, and restores exact return position', () => {
    const state = buildAmberTestState()
    const origPos = { ...state.position! }
    const origLoc = state.location

    const innArea = enterCampMap(state, 'inn')
    expect(isInCampMap(state)).toBe(true)
    expect(innArea.key).toBe('camp/inn')
    expect(innArea.cells.some((c) => c.kind === 'fireplace')).toBe(true)
    expect(innArea.cells.some((c) => c.kind === 'bed')).toBe(true)

    // 長休專屬地圖裡三位隊友全部現身可自由走過去聊天！
    const present = peopleHere(state)
    expect(present.map((p) => p.rec.id).sort()).toEqual(['npc_amber', 'npc_lina', 'npc_selene'])

    // 切換到野外營地與安全房也各有不同飾品格局
    const wildArea = enterCampMap(state, 'camp')
    expect(wildArea.cells.some((c) => c.kind === 'tree')).toBe(true)
    expect(wildArea.cells.some((c) => c.kind === 'safe')).toBe(true)
    const safeArea = enterCampMap(state, 'safe')
    expect(safeArea.cells.some((c) => c.kind === 'torch_wall')).toBe(true)
    expect(safeArea.cells.some((c) => c.kind === 'weapon_rack')).toBe(true)

    // 離開營地精確還原至原地點與原座標
    exitCampMap(state)
    expect(isInCampMap(state)).toBe(false)
    expect(state.location).toBe(origLoc)
    expect(state.position).toEqual(origPos)
  })

  it('exports valid Amber 80-affinity + 2 companions test save parseable by parseSaveFile', () => {
    const state = buildAmberTestState()
    const payload = JSON.stringify({ state, narrations: {} }, null, 2)
    const parsed = parseSaveFile(payload)
    expect(parsed.state.party.map((m) => m.id)).toEqual(['pc', 'npc_amber', 'npc_lina', 'npc_selene'])
    expect(parsed.state.relationships?.npc_amber?.affinity).toBe(80)
    expect(parsed.state.relationships?.npc_lina?.affinity).toBe(44)
    expect(parsed.state.party.find((m) => m.id === 'npc_lina')?.bond).toBe('hired')
    expect(campLogActive(parsed.state).length).toBeGreaterThanOrEqual(3)

    // 同步產出實測存檔供老大直接匯入體驗
    writeFileSync(resolve(process.cwd(), 'public/dev-camp-amber80-save.json'), payload, 'utf8')
    writeFileSync(resolve(process.cwd(), '../琥珀80好感-长休测试存档.json'), payload, 'utf8')
  })

  it('illuminates every cell of all four camp maps by default and registers all 18 Amber Galgame sprite files', () => {
    const state = buildAmberTestState()
    for (const place of ['inn', 'camp', 'safe', 'home'] as const) {
      const area = enterCampMap(state, place)
      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          expect(isRevealed(area, x, y), `${area.key} (${x},${y}) revealed`).toBe(true)
        }
      }
    }

    const expectedNpcIds = [
      'npc_amber',
      'npc_greta_silverscale',
      'npc_oswin_bridge',
      'npc_kaspar_nord',
      'npc_brunhild',
      'npc_isadora',
      'npc_mira',
      'npc_kai',
      'npc_sister_agathe',
    ]
    for (const npcId of expectedNpcIds) {
      const spriteSet = getGalgameSpriteSet(npcId)
      expect(spriteSet, `missing Galgame set for ${npcId}`).toBeTruthy()
      expect(spriteSet!.variants.length, `${npcId} should have 18 variants`).toBe(18)
      for (const v of spriteSet!.variants) {
        const diskPath = resolve(process.cwd(), 'public', v.url.split('?')[0]!.replace(/^\//, ''))
        expect(existsSync(diskPath), `missing sprite ${diskPath}`).toBe(true)
      }
    }

    expect(resolveGalgameSpriteVariant('npc_amber', { mood: 'shy', decisionKind: 'confession', text: '她的耳尖微紅，心跳加速' })?.id).toBe('blush_shy')
    expect(resolveGalgameSpriteVariant('npc_amber', { mood: 'warm', text: '舉起麥酒乾杯吧！' })?.id).toBe('drink')
    expect(resolveGalgameSpriteVariant('npc_amber', { mood: 'warm', text: '打了個哈欠，有點犯睏' })?.id).toBe('sleepy')
    expect(resolveGalgameSpriteVariant('npc_amber', { mood: 'warm', manualVariantId: 'smug' })?.id).toBe('smug')
  })

  it('generates rich 3-act alternating narration/dialogue frames and settles companion_conflict & friendly_fire', async () => {
    const state = buildAmberTestState()
    const plan = planCampNight(state)
    const drama = await generateCampNightDrama({
      state,
      place: 'inn',
      plan,
      language: 'zh-Hant',
      scriptAi: { ready: false, provider: 'openai', config: {} as never },
      proseAi: { ready: false, provider: 'openai', config: {} as never },
    })
    // 三幕式長休劇本應有完整群像吃飯鋪墊 → 散場獨處 → 告白高潮，至少 10 幀且嚴格單框交替
    expect(drama.beats.length).toBeGreaterThanOrEqual(10)
    expect(drama.beats.every((b) => b.kind === 'narration' || b.kind === 'dialogue')).toBe(true)
    expect(drama.beats.some((b) => b.kind === 'narration')).toBe(true)
    expect(drama.beats.some((b) => b.kind === 'dialogue')).toBe(true)

    // 玩家回應後應返回多幀交替收尾戲
    const reply = await evaluateCampPlayerReply({
      state,
      drama,
      playerText: '我也喜歡妳，我們在一起吧',
      language: 'zh-Hant',
      judgeAi: { ready: false, provider: 'openai', config: {} as never },
      proseAi: { ready: false, provider: 'openai', config: {} as never },
    })
    expect(reply.intent).toBe('accept')
    expect(reply.replyBeats.length).toBeGreaterThanOrEqual(2)

    // 隊友間矛盾調停：端水和解雙方各 +5，偏袒一方則一增一減
    expect(inferPlayerReplyIntent('companion_conflict', '都別吵了，兩人各退一步握手言和吧', { npcAName: '琥珀', npcBName: '莉娜' })).toBe('mediate')
    expect(inferPlayerReplyIntent('companion_conflict', '我覺得琥珀說得對，聽琥珀的', { npcAName: '琥珀', npcBName: '莉娜' })).toBe('side_a')
    expect(inferPlayerReplyIntent('companion_conflict', '莉娜有道理，我支持莉娜', { npcAName: '琥珀', npcBName: '莉娜' })).toBe('side_b')
    const med = resolveCompanionConflict(state, 'npc_amber', 'npc_lina', 'mediate')
    expect(med.changed).toBe(true)
    expect(state.relationships?.npc_amber?.affinity).toBe(85)
    expect(state.relationships?.npc_lina?.affinity).toBe(49)

    // 戰鬥誤傷復盤：溫柔安撫 +6 / 嚴厲批評 -4
    expect(inferPlayerReplyIntent('friendly_fire', '沒事別自責，下次我們約好暗號一起扛')).toBe('reconcile')
    expect(inferPlayerReplyIntent('friendly_fire', '你白天怎麼搞的太不小心了，差點害死人')).toBe('blame')
    const ff = resolveFriendlyFire(state, 'npc_selene', 'reconcile')
    expect(ff.changed).toBe(true)
    expect(state.relationships?.npc_selene?.affinity).toBe(86)
  })

  it('supports unlimited post-decision free chat and actions inside Galgame theatre without forcing map switch', async () => {
    const state = buildAmberTestState()
    resolveConfession(state, 'npc_amber', true, 'npc')
    const plan = planCampNight(state)
    const drama = await generateCampNightDrama({
      state,
      place: 'inn',
      plan,
      language: 'zh-Hant',
      scriptAi: OFFLINE_AI,
      proseAi: OFFLINE_AI,
    })

    const turn1 = await continueCampFreeChat({
      state,
      drama,
      playerText: '輕輕抱住琥珀，摸了摸她的頭',
      language: 'zh-Hant',
      proseAi: OFFLINE_AI,
    })
    expect(turn1.beats.length).toBeGreaterThanOrEqual(2)
    expect(turn1.beats.some((b) => b.kind === 'narration')).toBe(true)
    expect(turn1.beats.some((b) => b.kind === 'dialogue' && b.mood === 'shy')).toBe(true)

    const turn2 = await continueCampFreeChat({
      state,
      drama: { ...drama, beats: [...drama.beats, ...turn1.beats] },
      playerText: '再倒一杯麥酒乾杯聊聊明天的計畫吧',
      language: 'zh-Hant',
      proseAi: OFFLINE_AI,
    })
    expect(turn2.beats.length).toBeGreaterThanOrEqual(2)
    expect(turn2.beats.some((b) => b.kind === 'dialogue')).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { initializeWorldPopulation, areaOf, peopleHere } from '@/engine/population'
import { prebuildTradeStaff, sellPrice } from '@/engine/trade'
import { currentArea, enterLocation, goOutskirts } from '@/engine/grid'
import { longRest, campRest } from '@/engine/rest'
import { prepareAction, resolveAction, sanitizeJudgment } from '@/engine/actions'
import {
  acceptCommission,
  applyCommissionBatchAi,
  buildCommissionBatchPrompt,
  buildCommissionJudgeContext,
  commissionBadgeForNpc,
  commissionCurrentObjective,
  completeCommission,
  failCommission,
  grantCommissionQuestItem,
  isSpecialProtectedNpc,
  npcGiverCommission,
  refreshCityCommissions,
  revealCommission,
  syncCommissionPhysicalProgress,
  turnInCommissionWithReport,
} from '@/engine/commissions'
import { namedNpcById } from '@/engine/data'
import { npcRecord } from '@/engine/npcs'
import type { GameState } from '@/engine/types'

function setupRivervale(seed = 42): GameState {
  const s = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed })
  s.location = 'rivervale'
  s.money_cc = 1000
  s.inventory.push({ name: '乾糧', qty: 10 })
  initializeWorldPopulation(s)
  prebuildTradeStaff(s)
  enterLocation(s)
  return s
}

function moveToNpcArea(s: GameState, npcId: string) {
  const rec = npcRecord(s, npcId)
  const key = rec ? areaOf(s, rec) : undefined
  if (key && s.position) {
    s.position.area = key
  }
  const found = peopleHere(s).find((p) => p.rec.id === npcId)
  if (found && s.position) {
    s.position.x = found.x
    s.position.y = found.y
  }
}

describe('臨時委託系統 × 開放 AI 世界行動總線', () => {
  it('城內旅店長休與城鎮郊外紮營長休均刷新本城臨時委託，並保留已接取委託', () => {
    const s = setupRivervale(101)
    const first = refreshCityCommissions(s, 'rivervale', { force: true })
    expect(first.length).toBeGreaterThanOrEqual(4)
    expect(first.length).toBeLessThanOrEqual(6)

    // 確認能涵蓋固定駐守 / 特殊具名 / 流動 NPC 候選池且每位委託人都帶右上角 'offer' 氣泡
    for (const c of first) {
      expect(commissionBadgeForNpc(s, c.giverId)).toBe('offer')
    }

    // 接取第一筆公開委託（若是隱秘型先揭露再接）
    const pick = first[0]!
    if (pick.visibility === 'hidden') revealCommission(s, pick.id)
    const acc = acceptCommission(s, pick.id)
    expect(acc.ok).toBe(true)

    // 進入河谷鎮銀鱗旅店（rivervale/bank_i_in）的旅店格長休
    s.position!.area = 'rivervale/bank_i_in'
    const area = currentArea(s)
    const innIdx = area.cells.findIndex((c) => c.kind === 'inn' || c.kind === 'bed')
    expect(innIdx).toBeGreaterThanOrEqual(0)
    s.position!.x = innIdx % area.width
    s.position!.y = Math.floor(innIdx / area.width)
    s.time.day = 2
    s.time.hour = 22
    const restRep = longRest(s, 'inn')
    expect(restRep.outcome.summary).toContain('臨時請託')

    // 已接取委託必須被保留（accepted 或物理條件達成轉為 ready），新刷新日期更新為睡醒後的第 3 天
    expect(s.commissions!.some((c) => c.id === pick.id && (c.status === 'accepted' || c.status === 'ready'))).toBe(true)
    expect(s.commissionRefreshDay?.rivervale).toBe(s.time.day)

    // 回到河谷鎮西門出城前往郊外，在郊外紮營長休也應刷新河谷鎮臨時委託
    enterLocation(s)
    goOutskirts(s)
    ;(s.party[0]!.perks ??= []).push('star_sleeper')
    s.time.day += 2
    s.time.hour = 21
    s.lastLongRest = { day: 1, hour: 8, minute: 0 }
    // 確保不觸發夜襲以便驗證紮營長休刷新
    s.options = { ...(s.options ?? {}), ambushMult: 0 } as GameState['options']
    const campRes = campRest(s)
    expect('report_id' in campRes).toBe(true)
    expect(s.commissionRefreshDay?.rivervale).toBe(s.time.day)
  })

  it('特殊具名 NPC 與駐守 NPC 絕不可被選為暗殺目標，AI 企圖暗殺或 world_ops 企圖擊殺特殊 NPC 均被嚴格攔截', () => {
    const s = setupRivervale(202)
    // 確保格蕾塔在冊
    const greta = namedNpcById('npc_greta_silverscale')
    expect(greta).toBeTruthy()
    expect(isSpecialProtectedNpc(s, { id: 'npc_greta_silverscale', name: greta!.name, race: greta!.race, level: greta!.level, personality: greta!.personality } as never)).toBe(true)

    // 批量刷新多次，驗證絕不會產生以特殊具名 NPC 為暗殺目標的委託
    for (let i = 0; i < 8; i++) {
      s.time.day += 1
      const created = refreshCityCommissions(s, 'rivervale', { force: true })
      for (const c of created) {
        if (c.category === 'assassinate' && c.targetNpcId) {
          const rec = s.npcs?.[c.targetNpcId] ?? namedNpcById(c.targetNpcId)
          expect(rec).toBeTruthy()
          expect(isSpecialProtectedNpc(s, rec!)).toBe(false)
        }
      }
    }

    // 驗證 AI 批次出題回傳企圖暗殺特殊 NPC「npc_greta_silverscale」會被強制降級（不得保留 assassinate 目標）
    const drafts = (s.commissions ?? []).filter((c) => c.status === 'offered')
    expect(drafts.length).toBeGreaterThan(0)
    const prompt = buildCommissionBatchPrompt(s, 'rivervale', drafts.slice(0, 1))
    expect(prompt?.system).toContain('絕對不可作為暗殺目標')
    const targetDraft = drafts[0]!
    const fakeAi = JSON.stringify({
      commissions: [
        {
          commissionId: targetDraft.id,
          category: 'assassinate',
          risk: 'deadly',
          visibility: 'hidden',
          mood: '滿懷殺意',
          title: '除掉旅店老闆娘',
          brief: '暗殺格蕾塔',
          pitch: '幫我除掉格蕾塔',
          targetNpcId: 'npc_greta_silverscale',
          revealCheck: { attr: 'cha', dc: 13, tell: '眼神飄忽', surfaceLine: '沒什麼事' },
        },
      ],
    })
    applyCommissionBatchAi(s, 'rivervale', fakeAi)
    expect(targetDraft.category).not.toBe('assassinate')

    // 驗證 world_ops 的 npc_kill 也會攔截特殊 NPC「npc_greta_silverscale」
    moveToNpcArea(s, 'npc_greta_silverscale')
    const pending = prepareAction(s, { kind: 'free', target: 'npc_greta_silverscale', text: '嘗試襲擊格蕾塔' })
    const jug = sanitizeJudgment(s, pending, {
      degree: 'critical',
      attr: 'dex',
      dc: 12,
      rationale: '測試攔截',
      summary: '測試攔截',
      effects: [],
      world_ops: [{ op: 'npc_kill', npc: 'npc_greta_silverscale', witnessed: true, reason: '測試' }],
      relationship_updates: [],
    })
    expect(jug.world_ops ?? []).toHaveLength(0)
    resolveAction(s, jug)
    expect(s.npcs?.npc_greta_silverscale?.dead).toBeFalsy()
  })

  it('隱秘委託兩段式觸發：未揭露前不可接取，試探檢定成功經 world_ops 揭露後才可接取', () => {
    const s = setupRivervale(303)
    const created = refreshCityCommissions(s, 'rivervale', { force: true })
    const c = created[0]!
    // 強制設為隱秘型以精準測試兩段式流程
    c.visibility = 'hidden'
    c.status = 'offered'
    c.revealCheck = { attr: 'cha', dc: 12, tell: '手心滲汗、眼神閃躲', surfaceLine: '沒事，只是風大。' }

    // 未揭露前禁止直接接取
    const deny = acceptCommission(s, c.id)
    expect(deny.ok).toBe(false)

    // 檢視送給判定 AI 的上下文：必須提醒勿洩露真實請託，只有成功才下 commission_reveal
    const ctx = buildCommissionJudgeContext(s, c.giverId)
    expect(ctx).toContain('隱藏委託')
    expect(ctx).toContain('commission_reveal')

    // 模擬玩家主動試探套話並成功，AI 回傳 commission_reveal
    moveToNpcArea(s, c.giverId)
    const pending = prepareAction(s, {
      kind: 'free',
      target: c.giverId,
      text: '壓低聲音追問對方到底在怕什麼',
      overrideAttr: 'cha',
      overrideDc: 12,
    })
    const jug = sanitizeJudgment(s, pending, {
      degree: 'success',
      attr: 'cha',
      dc: 12,
      rationale: '套話成功',
      summary: '你套出了對方的心事。',
      effects: [],
      world_ops: [{ op: 'commission_reveal', id: c.id, note: '對方終於壓低聲音吐露真相' }],
      relationship_updates: [],
    })
    resolveAction(s, jug)
    expect(c.status).toBe('revealed')
    expect(acceptCommission(s, c.id).ok).toBe(true)
    expect(c.status).toBe('accepted')
  })

  it('暗殺檢定成功可擊殺普通 NPC；暗殺失敗絕不擊殺，並支援活人反擊（start_combat）或開口交涉揭露前因後果（commission_progress）', () => {
    const s = setupRivervale(404)
    const regularTarget = peopleHere(s).map((p) => p.rec).find((n) => !n.dead && !isSpecialProtectedNpc(s, n))
      ?? Object.values(s.npcs ?? {}).find((n) => !n.dead && !isSpecialProtectedNpc(s, n))
    expect(regularTarget).toBeTruthy()
    const targetId = regularTarget!.id
    moveToNpcArea(s, targetId)

    const created = refreshCityCommissions(s, 'rivervale', { force: true })
    const c = created[0]!
    c.status = 'accepted'
    c.category = 'assassinate'
    c.targetNpcId = targetId
    c.targetNpcName = regularTarget!.name

    // 場景 A：暗殺檢定失敗（fail）+ AI 決定目標是活人先喝止並說出內情，同時嘗試亂發 npc_kill 必須被攔截！
    const pFailTalk = prepareAction(s, { kind: 'free', target: targetId, text: '從背後拔出匕首試圖暗殺' })
    const jFailTalk = sanitizeJudgment(s, pFailTalk, {
      degree: 'fail',
      attr: 'dex',
      dc: 14,
      rationale: '腳步聲驚動了對方，對方急忙退開並舉手喝止道出隱情',
      summary: '暗殺失手，目標沒有立刻反撲，反而向你揭露了雇主的惡行。',
      effects: [],
      world_ops: [
        { op: 'npc_kill', npc: targetId, reason: '失敗時不應生效' },
        { op: 'commission_progress', id: c.id, note: '目標揭穿了雇主侵吞帳款的內幕，提議假死合作', ready: true },
        { op: 'npc_memory', npc: targetId, note: '遭主角暗殺未遂後與其對峙談判' },
      ],
      relationship_updates: [],
    })
    expect(jFailTalk.world_ops?.some((o) => o.op === 'npc_kill')).toBe(false)
    expect(jFailTalk.world_ops?.some((o) => o.op === 'commission_progress')).toBe(true)
    resolveAction(s, jFailTalk)
    expect(s.npcs![targetId]!.dead).toBeFalsy()
    expect(c.status).toBe('ready')
    expect(commissionBadgeForNpc(s, c.giverId)).toBe('ready')
    expect(s.memories?.some((m) => m.participants.includes(targetId) && m.summary.includes('談判'))).toBe(true)

    // 場景 B：暗殺檢定失敗（fail）+ AI 決定目標拔刀反擊 -> start_combat 真實切入戰鬥
    const pFailCombat = prepareAction(s, { kind: 'free', target: targetId, text: '再次偷襲' })
    const jFailCombat = sanitizeJudgment(s, pFailCombat, {
      degree: 'fail',
      attr: 'dex',
      dc: 14,
      rationale: '目標徹底激怒，拔出短劍反擊',
      summary: '偷襲失手，目標拔刀反擊！',
      effects: [],
      world_ops: [{ op: 'start_combat', npc: targetId, surprise: 'enemy', reason: '暗殺失手引發反擊' }],
      relationship_updates: [],
    })
    resolveAction(s, jFailCombat)
    expect(s.combat).toBeTruthy()
    expect(s.npcs![targetId]!.hostile).toBe(true)
    // 清理戰鬥態後再測場景 C：暗殺檢定成功 -> npc_kill 生效並把委託自動同步為 ready
    delete s.combat
    c.status = 'accepted'
    moveToNpcArea(s, targetId)
    const pSucc = prepareAction(s, { kind: 'free', target: targetId, text: '看準破綻一擊致命' })
    const jSucc = sanitizeJudgment(s, pSucc, {
      degree: 'success',
      attr: 'dex',
      dc: 13,
      rationale: '一擊得手',
      summary: '你乾淨俐落地解決了目標。',
      effects: [],
      world_ops: [{ op: 'npc_kill', npc: targetId, witnessed: false, reason: '暗殺得手' }],
      relationship_updates: [],
    })
    resolveAction(s, jSucc)
    expect(s.npcs![targetId]!.dead).toBe(true)
    expect(c.status).toBe('ready')
  })

  it('任務信物不可賣給商店且結案自動清理；物理進度同步、報酬上限夾住與 npc_relocate 生效', () => {
    const s = setupRivervale(505)
    const created = refreshCityCommissions(s, 'rivervale', { force: true })
    const c = created[0]!
    c.status = 'accepted'
    c.category = 'buy'
    c.targetItem = '魚竿'
    c.targetQty = 1

    // 1. 發放專屬任務信物 -> 不可在商店出售
    expect(grantCommissionQuestItem(s, c.id, '舊帳簿殘頁', 1)).toBe(true)
    expect(s.inventory.some((i) => i.name === '舊帳簿殘頁' && i.questCommissionId === c.id)).toBe(true)
    expect(sellPrice(s, 'rivervale:general', '舊帳簿殘頁')).toBeNull()

    // 2. 取得目標物品「魚竿」後，物理進度同步自動將委託切為 ready
    s.inventory.push({ name: '魚竿', qty: 1 })
    const synced = syncCommissionPhysicalProgress(s)
    expect(synced.some((x) => x.id === c.id)).toBe(true)
    expect(c.status).toBe('ready')

    // 3. 完成結算：就算給出誇張金錢也必須被 rewardBudget.moneyMax 夾住，且任務信物自動回收
    const beforeMoney = s.money_cc
    const done = completeCommission(s, c.id, { money: 999_999, xp: 999_999, affinity: 99, consumeItem: true })
    expect(done.ok).toBe(true)
    if (done.ok) {
      expect(done.money).toBeLessThanOrEqual(c.rewardBudget.moneyMax)
      expect(done.xp).toBeLessThanOrEqual(c.rewardBudget.xpMax)
      expect(done.affinity).toBeLessThanOrEqual(c.rewardBudget.affinityMax)
      expect(s.money_cc).toBe(beforeMoney + done.money)
    }
    expect(s.inventory.some((i) => i.name === '舊帳簿殘頁')).toBe(false)
    expect(npcGiverCommission(s, c.giverId)).toBeUndefined()

    // 4. npc_relocate 讓普通 NPC 暫離城鎮數天，areaOf 回傳 undefined
    const regularNpc = peopleHere(s).map((p) => p.rec).find((n) => !n.dead && !isSpecialProtectedNpc(s, n))
      ?? Object.values(s.npcs ?? {}).find((n) => !n.dead && !isSpecialProtectedNpc(s, n))!
    moveToNpcArea(s, regularNpc.id)
    const pReloc = prepareAction(s, { kind: 'free', target: regularNpc.id, text: '勸說對方暫時離開河谷鎮避風頭' })
    const jReloc = sanitizeJudgment(s, pReloc, {
      degree: 'success',
      attr: 'cha',
      dc: 12,
      rationale: '對方聽勸收拾行囊暫離',
      summary: '對方決定出城避避風頭。',
      effects: [],
      world_ops: [{ op: 'npc_relocate', npc: regularNpc.id, days: 3, reason: '暫避風頭' }],
      relationship_updates: [],
    })
    resolveAction(s, jReloc)
    expect(s.npcs![regularNpc.id]!.awayUntilDay).toBe(s.time.day + 3)
    expect(areaOf(s, s.npcs![regularNpc.id]!)).toBeUndefined()

    // 5. 反水舉報 failCommission(..., betrayed=true)
    const c2 = created[1]!
    c2.status = 'accepted'
    const betrayed = failCommission(s, c2.id, '向衛兵舉報了雇主', true)
    expect(betrayed?.status).toBe('betrayed')
  })

  it('對方提出新條件時 commission_progress 動態更新 currentObjective 與目標人物／物品，且交付產出完整冒險日誌對話報告', () => {
    const s = setupRivervale(606)
    const created = refreshCityCommissions(s, 'rivervale', { force: true })
    const c = created[0]!
    if (c.visibility === 'hidden') revealCommission(s, c.id)
    acceptCommission(s, c.id)

    // 初始就有明確指引
    expect(commissionCurrentObjective(c).length).toBeGreaterThan(6)

    // 挑選兩位在場普通 NPC：先找第一位交涉，對方提出新要求（買 2 份麥酒並轉交給第二位）
    const others = peopleHere(s).map((p) => p.rec).filter((r) => r.id !== c.giverId && !r.dead)
    expect(others.length).toBeGreaterThanOrEqual(2)
    const npcA = others[0]!
    const npcB = others[1]!
    moveToNpcArea(s, npcA.id)

    const pStep = prepareAction(s, { kind: 'free', target: npcA.id, text: '向對方轉達委託人的要求並協商條件' })
    const jStep = sanitizeJudgment(s, pStep, {
      degree: 'success',
      attr: 'cha',
      dc: 12,
      rationale: '對方願意鬆口，但開出新條件',
      summary: `${npcA.name}答應幫忙，但要你先買兩份麥酒再找${npcB.name}簽字。`,
      effects: [],
      world_ops: [
        {
          op: 'commission_progress',
          id: c.id,
          note: `${npcA.name}開出新條件：帶 2 份麥酒去找${npcB.name}畫押`,
          next_objective: `先買 2 份「麥酒」，再找「${npcB.name}」畫押確認，最後回去向「${c.giverName}」覆命`,
          target_npc: npcB.id,
          target_item: '麥酒',
          target_qty: 2,
          ready: false,
        },
      ],
      relationship_updates: [],
    })
    resolveAction(s, jStep)

    // 冒險筆記指引、關聯人物與需求物品必須全部即時跟進，不再停留在最初要求！
    expect(c.currentObjective).toContain(npcB.name)
    expect(c.currentObjective).toContain('麥酒')
    expect(c.targetNpcId).toBe(npcB.id)
    expect(c.targetNpcName).toBe(npcB.name)
    expect(c.targetItem).toBe('麥酒')
    expect(c.targetQty).toBe(2)

    // 買齊 2 份麥酒後，物理同步自動切為 ready 並更新交付指引
    s.inventory.push({ name: '麥酒', qty: 2 })
    syncCommissionPhysicalProgress(s)
    expect(c.status).toBe('ready')
    expect(commissionCurrentObjective(c)).toContain(c.giverName)

    // 正式交付：產出寫入 state.reports 的對話正文報告，含途中進展、玩家台詞與委託人對話聚焦
    const reportsBefore = s.reports.length
    const turned = turnInCommissionWithReport(s, c.id, '麥酒和畫押都辦妥了，您過目！')
    expect(turned.ok).toBe(true)
    if (turned.ok) {
      expect(s.reports.length).toBe(reportsBefore + 1)
      expect(turned.report.kind).toBe('social')
      expect(turned.report.outcome.tags).toContain('交付結案')
      expect(turned.report.others?.some((o) => o.id === c.giverId)).toBe(true)
      expect(turned.report.outcome.summary).toContain('麥酒和畫押都辦妥了')
      expect(turned.report.narration?.focus?.some((f) => f.includes('完整對話正文'))).toBe(true)
      expect(turned.report.narration?.focus?.some((f) => f.includes(npcA.name))).toBe(true)
      expect(turned.commission.status).toBe('completed')
    }
  })
})

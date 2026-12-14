// 長休營地實景互動活動引擎（純本地確定性規則、零 AI 等待）：
// 讓玩家在進入營地、背景非同步醞釀長休夜話的空檔有豐富的 RPG 整備事可做：
// 1. cook     — 篝火／壁爐煮夜宵（次日全隊暫時生命＋全檢定 Buff，加隊友好感）
// 2. sharpen  — 武器架磨刀保養（次日全隊命中 +1／傷害 +1）
// 3. meditate — 書架／燈下研讀與冥想（次日全隊智信檢定 +1／豁免 +1，並累積少許復盤歷練）
// 4. dice     — 圓桌／火堆爐火擲骰局（不耗整備精力、每晚 2 局，拉隊友比 2d6 大小賺零花與好感）
// 5. watch    — 野外／安全房排班守夜（顯著降低夜襲機率，次日全隊迴避 +1／先攻 +2）

import { attrOf, gainXp } from './character'
import { companionRules, conditionName, itemDef, locationById } from './data'
import type { CellKind } from './grid'
import { formatMoney } from './money'
import { gainCondition, pcOf } from './party'
import { roll } from './rng'
import { ensureRelationship, setAffinity } from './social'
import { addItem, commitReport, newReportId, withRng } from './state'
import { hasFlag, setFlag } from './storyFlags'
import type { Character, GameState, Report, TimelineEntry } from './types'

export type CampActivityKind = 'cook' | 'sharpen' | 'meditate' | 'dice' | 'watch'

export const CAMP_MAX_PREP_ACTIONS = 2
export const CAMP_MAX_DICE_GAMES = 2
export const CAMP_DICE_STAKE_CC = 10

export interface CampDiceRound {
  opponentId: string | null
  opponentName: string
  playerDice: [number, number]
  opponentDice: [number, number]
  playerTotal: number
  opponentTotal: number
  outcome: 'win' | 'lose' | 'draw'
  stakeCc: number
  moneyDeltaCc: number
  quips: string
}

export interface CampActivityResult {
  ok: boolean
  kind: CampActivityKind
  title: string
  summary: string
  buffId?: string
  buffName?: string
  dice?: CampDiceRound
  error?: string
}

const FOOD_NAME_RE = /肉|魚|魚乾|烤|燉|湯|酒|麥酒|葡萄酒|麵包|果|莓|甜|糖|蜜|乳酪|起司|蛋|茶|餐|菜|餅|派|麵|飯/

/** 尋找背包中可用於營地煮夜宵的精選食材（避開乾糧，保留乾糧作為野外紮營必備口糧） */
export function findCampCookIngredient(state: GameState): string | null {
  for (const item of state.inventory) {
    if (!item || item.qty <= 0 || item.name === '乾糧') continue
    const def = itemDef(item.name)
    if (def?.category === 'consumable' && FOOD_NAME_RE.test(item.name)) return item.name
    if (FOOD_NAME_RE.test(item.name) && def?.category !== 'weapon' && def?.category !== 'armor' && def?.category !== 'shield') {
      return item.name
    }
  }
  return null
}

/** 根據守夜隊員的靈巧與智力，計算野外夜襲機率減免比例（45% ～ 70%） */
export function computeWatchAmbushReduction(member: Character | undefined | null): number {
  if (!member) return 0
  const score = attrOf(member, 'dex') + attrOf(member, 'int')
  const raw = 0.45 + Math.max(0, score - 20) * 0.015
  return Math.round(Math.max(0.45, Math.min(0.7, raw)) * 100) / 100
}

/** 將營地地圖上的家具／設施格子對應到預設互動活動 */
export function campActivityForCell(kind: CellKind | undefined | null): CampActivityKind | null {
  if (!kind) return null
  if (kind === 'fireplace' || kind === 'safe') return 'cook'
  if (kind === 'weapon_rack') return 'sharpen'
  if (kind === 'shelf') return 'meditate'
  if (kind === 'table' || kind === 'barrel') return 'dice'
  return null
}

function ensureSession(state: GameState) {
  const s = state.campSession
  if (!s) return null
  if (typeof s.actionsLeft !== 'number') s.actionsLeft = CAMP_MAX_PREP_ACTIONS
  if (!Array.isArray(s.doneActions)) s.doneActions = []
  if (!Array.isArray(s.pendingBuffs)) s.pendingBuffs = []
  if (typeof s.diceGamesPlayed !== 'number') s.diceGamesPlayed = 0
  if (!Array.isArray(s.activityLog)) s.activityLog = []
  return s
}

function pushPendingBuff(pending: string[], buffId: string) {
  const def = companionRules.conditions[buffId]
  if (!def) return
  if (def.group) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const ex = companionRules.conditions[pending[i]!]
      if (ex?.group === def.group) pending.splice(i, 1)
    }
  }
  if (!pending.includes(buffId)) pending.push(buffId)
}

function nudgePartyAffinity(state: GameState, delta: number, onlyNpcId?: string | null): string[] {
  const names: string[] = []
  for (const m of state.party) {
    if (m.isPlayer) continue
    if (onlyNpcId && m.id !== onlyNpcId) continue
    const rel = ensureRelationship(state, { id: m.id, name: m.name })
    const cur = rel.affinity ?? m.affinity ?? 0
    const next = Math.max(-100, Math.min(100, cur + delta))
    setAffinity(state, m.id, next)
    names.push(m.name)
  }
  return names
}

/** 在營地內執行一項純本地即時活動（零 AI 等待，立刻回饋與更新狀態） */
export function performCampActivity(
  state: GameState,
  kind: CampActivityKind,
  opts?: { targetMemberId?: string | null; useIngredient?: boolean },
): CampActivityResult {
  const session = ensureSession(state)
  if (!session) {
    return { ok: false, kind, title: '營地活動', summary: '', error: '目前不在長休營地中' }
  }

  // 1. 排班守夜（野外／安全房專屬，不消耗整備精力，可於入睡前改派）
  if (kind === 'watch') {
    if (session.place !== 'camp' && session.place !== 'safe') {
      return { ok: false, kind, title: '排班守夜', summary: '', error: '城鎮旅店與自家無須排班守夜' }
    }
    const chosen = state.party.find((m) => m.id === opts?.targetMemberId) ?? pcOf(state)
    session.watchMemberId = chosen.id
    if (!session.doneActions!.includes('watch')) session.doneActions!.push('watch')
    pushPendingBuff(session.pendingBuffs!, 'camp_watch')
    const pct = Math.round(computeWatchAmbushReduction(chosen) * 100)
    const msg = chosen.isPlayer
      ? `決定今晚親自輪值主守夜，野外夜襲風險降低 ${pct}%；明日全隊獲得「${conditionName('camp_watch')}」（迴避 +1、先攻 +2）。`
      : `安排 ${chosen.name} 擔任今晚主守夜，野外夜襲風險降低 ${pct}%；明日全隊獲得「${conditionName('camp_watch')}」（迴避 +1、先攻 +2）。`
    session.activityLog!.unshift(`🛡️ ${msg}`)
    return {
      ok: true,
      kind,
      title: '排班守夜',
      summary: msg,
      buffId: 'camp_watch',
      buffName: conditionName('camp_watch'),
    }
  }

  // 2. 爐火擲骰小賭局（不消耗整備精力，每晚最多 2 局）
  if (kind === 'dice') {
    if ((session.diceGamesPlayed ?? 0) >= CAMP_MAX_DICE_GAMES) {
      return { ok: false, kind, title: '爐火擲骰局', summary: '', error: `今晚已經玩滿 ${CAMP_MAX_DICE_GAMES} 局擲骰啦，留點精神好好睡一覺吧` }
    }
    const companions = state.party.filter((m) => !m.isPlayer)
    const opponent = companions.find((m) => m.id === opts?.targetMemberId) ?? companions[0] ?? null
    const opponentName = opponent ? opponent.name : (session.place === 'inn' ? '旅店夥計' : '營火骰盅')
    const canBet = state.money_cc >= CAMP_DICE_STAKE_CC
    const stakeCc = canBet ? CAMP_DICE_STAKE_CC : 0

    const round = withRng(state, (rng): CampDiceRound => {
      const p1 = roll(rng, '1d6').total
      const p2 = roll(rng, '1d6').total
      const o1 = roll(rng, '1d6').total
      const o2 = roll(rng, '1d6').total
      const pTot = p1 + p2
      const oTot = o1 + o2
      const outcome: 'win' | 'lose' | 'draw' = pTot > oTot ? 'win' : pTot < oTot ? 'lose' : 'draw'
      const moneyDeltaCc = outcome === 'win' ? stakeCc : outcome === 'lose' ? -stakeCc : 0
      const winQuips = [
        `「哇，${pTot} 點！今晚手氣好得像被酒館幸運女神親過一樣！」`,
        `「願賭服輸，這把算你贏——下回可得讓我扳回來！」`,
      ]
      const loseQuips = [
        `「嘿嘿，${oTot} 點蓋過你啦！今晚這份彩頭我就不客氣收下囉～」`,
        `「看來今晚的火光比較偏心我這邊呢。」`,
      ]
      const drawQuips = [
        `「居然都是 ${pTot} 點平手！真是默契十足，乾一杯算和局！」`,
      ]
      const pool = outcome === 'win' ? winQuips : outcome === 'lose' ? loseQuips : drawQuips
      const quips = rng.pick(pool)
      return {
        opponentId: opponent?.id ?? null,
        opponentName,
        playerDice: [p1, p2],
        opponentDice: [o1, o2],
        playerTotal: pTot,
        opponentTotal: oTot,
        outcome,
        stakeCc,
        moneyDeltaCc,
        quips,
      }
    })

    session.diceGamesPlayed = (session.diceGamesPlayed ?? 0) + 1
    if (round.moneyDeltaCc !== 0) {
      state.money_cc = Math.max(0, state.money_cc + round.moneyDeltaCc)
    }
    if (opponent) {
      nudgePartyAffinity(state, 1, opponent.id)
    }
    const betNote = round.stakeCc > 0
      ? (round.outcome === 'win' ? `，贏得 ${formatMoney(round.stakeCc)}` : round.outcome === 'lose' ? `，輸掉 ${formatMoney(round.stakeCc)}` : '，彩頭各自收回')
      : '（友誼局）'
    const affNote = opponent ? `，與${opponentName}氣氛升溫（好感 +1）` : ''
    const verdict = round.outcome === 'win' ? '你勝出' : round.outcome === 'lose' ? `${opponentName}勝出` : '平手'
    const summary = `和${opponentName}擲 2d6 比大小：你擲出 ${round.playerDice[0]}+${round.playerDice[1]}=${round.playerTotal}，對方擲出 ${round.opponentDice[0]}+${round.opponentDice[1]}=${round.opponentTotal}——${verdict}${betNote}${affNote}。`
    session.activityLog!.unshift(`🎲 ${summary}`)
    return { ok: true, kind, title: '爐火擲骰局', summary, dice: round }
  }

  // 3. 以下三項整備活動（cook / sharpen / meditate）每晚各限 1 次，共用 2 點營地整備精力
  if (session.doneActions!.includes(kind)) {
    const labels: Record<string, string> = { cook: '煮夜宵', sharpen: '磨刀保養', meditate: '燈下冥想' }
    return { ok: false, kind, title: labels[kind] ?? '營地活動', summary: '', error: `今晚已經做過「${labels[kind] ?? kind}」了` }
  }
  if ((session.actionsLeft ?? 0) <= 0) {
    return { ok: false, kind, title: '營地整備', summary: '', error: '今晚的營地整備精力已用完（可繼續找隊友聊天、擲骰或直接入睡）' }
  }

  if (kind === 'cook') {
    const ing = opts?.useIngredient === false ? null : findCampCookIngredient(state)
    let buffId = 'camp_meal'
    let usedText = '利用現有營地口糧熬了一鍋熱騰騰的香料濃湯'
    let affDelta = 1
    if (ing) {
      const slot = state.inventory.find((i) => i.name === ing && i.qty > 0)
      if (slot) {
        slot.qty -= 1
        if (slot.qty <= 0) state.inventory = state.inventory.filter((i) => i.qty > 0)
        buffId = 'camp_feast'
        usedText = `取出一份「${ing}」在火上細火慢燉成香氣四溢的營火大餐`
        affDelta = 2
      }
    }
    session.actionsLeft = Math.max(0, (session.actionsLeft ?? 1) - 1)
    session.doneActions!.push('cook')
    pushPendingBuff(session.pendingBuffs!, buffId)
    const mates = nudgePartyAffinity(state, affDelta)
    const mateNote = mates.length ? `，${mates.join('、')}吃得心滿意足（好感 +${affDelta}）` : ''
    const buffName = conditionName(buffId)
    const summary = `${usedText}${mateNote}；明日醒來全隊將獲得「${buffName}」。`
    session.activityLog!.unshift(`🔥 ${summary}`)
    return { ok: true, kind, title: '篝火煮夜宵', summary, buffId, buffName }
  }

  if (kind === 'sharpen') {
    session.actionsLeft = Math.max(0, (session.actionsLeft ?? 1) - 1)
    session.doneActions!.push('sharpen')
    pushPendingBuff(session.pendingBuffs!, 'camp_sharpen')
    const buffName = conditionName('camp_sharpen')
    const summary = `在火光下逐一打磨刃口、檢修扣帶並上油防鏽；明日醒來全隊將獲得「${buffName}」（戰鬥命中 +1、傷害 +1）。`
    session.activityLog!.unshift(`⚔️ ${summary}`)
    return { ok: true, kind, title: '磨刀與裝備保養', summary, buffId: 'camp_sharpen', buffName }
  }

  // meditate
  session.actionsLeft = Math.max(0, (session.actionsLeft ?? 1) - 1)
  session.doneActions!.push('meditate')
  pushPendingBuff(session.pendingBuffs!, 'camp_meditate')
  const pc = pcOf(state)
  const xpGain = Math.min(120, Math.max(15, pc.level * 15))
  withRng(state, (rng) => {
    gainXp(pc, xpGain, rng, false)
  })
  const buffName = conditionName('camp_meditate')
  const summary = `在暖黃燈火旁翻閱旅途札記、整理法術與招式心得（主角歷練 +${xpGain}）；明日醒來全隊將獲得「${buffName}」（智信檢定 +1、豁免 +1）。`
  session.activityLog!.unshift(`📚 ${summary}`)
  return { ok: true, kind, title: '燈下研讀與冥想', summary, buffId: 'camp_meditate', buffName }
}

export interface FarkleTurnLogEntry {
  round: number
  actor: 'player' | 'npc'
  actorName: string
  rolled: number[]
  specialNotes?: string[]
  kind: 'pick' | 'bank' | 'bust'
  picked?: number[]
  comboLabel?: string
  gainedPoints?: number
  turnPointsAfter?: number
  hotDice?: boolean
  totalAfter?: number
}

export interface CampFarkleSettlementInput {
  opponentId: string | null
  opponentName: string
  outcome: 'win' | 'lose'
  playerScore: number
  opponentScore: number
  targetScore: number
  stakeCc: number
  freePlay?: boolean
  turns?: FarkleTurnLogEntry[]
  playerSpecialDice?: string[]
  npcSpecialDice?: string[]
}

export interface CampFarkleSettlementResult {
  moneyDeltaCc: number
  affinityDelta: number
  summary: string
  tutorialOutcome?: 'win' | 'lose'
  report: Report
}

/** 結算一場長休木桌六面骰（Farkle）對局：更新白鸛彩頭、隊友好感、寫入含完整逐擲紀錄的冒險日誌供正文敘事 */
export function settleCampFarkleMatch(
  state: GameState,
  opts: CampFarkleSettlementInput,
): CampFarkleSettlementResult {
  const session = ensureSession(state)
  const tutorial = state.origin === 'deprived' && session?.place === 'barracks'
    && hasFlag(state, 'deprived_tutorial_camp_started')
    && !hasFlag(state, 'deprived_tutorial_sleep_done')
    && !hasFlag(state, 'deprived_tutorial_dice_done')
  const effectiveStake = opts.freePlay ? 0 : Math.max(0, Math.floor(opts.stakeCc))
  let moneyDeltaCc = 0
  if (effectiveStake > 0) {
    if (opts.outcome === 'win') {
      moneyDeltaCc = effectiveStake
    } else {
      const loss = Math.min(state.money_cc, effectiveStake)
      moneyDeltaCc = -loss
    }
  }
  const affinityDelta = opts.opponentId ? (opts.outcome === 'win' ? 3 : 2) : 0
  if (opts.opponentId && affinityDelta > 0) {
    nudgePartyAffinity(state, affinityDelta, opts.opponentId)
  }
  const moneyText = moneyDeltaCc > 0
    ? `贏得 ${formatMoney(moneyDeltaCc)}`
    : moneyDeltaCc < 0
      ? `輸掉 ${formatMoney(-moneyDeltaCc)}`
      : '純切磋無彩頭'
  const affText = affinityDelta > 0 ? `，與${opts.opponentName}好感 +${affinityDelta}` : ''
  const verdict = opts.outcome === 'win' ? '勝出' : '惜敗'
  let summary = `爐火木桌骰局對${opts.opponentName}${verdict}（${opts.playerScore}：${opts.opponentScore}，目標 ${opts.targetScore}），${moneyText}${affText}。`
  const gainedItems: { name: string; qty: number; owner: 'pc' }[] = []
  if (tutorial) {
    setFlag(state, 'deprived_tutorial_dice_done', true)
    setFlag(state, 'deprived_tutorial_dice_outcome', opts.outcome)
    if (opts.outcome === 'win') {
      gainedItems.push({ name: '幸運黃銅骰', qty: 1, owner: 'pc' })
      summary += ' 獲得「幸運黃銅骰」×1。'
    }
  }
  if (session) {
    session.diceGamesPlayed = (session.diceGamesPlayed ?? 0) + 1
    session.activityLog!.unshift(`🎲 ${summary}`)
  }

  // 生成完整木桌骰局冒險日誌（比照戰鬥日誌逐回合紀錄雙方每次擲骰點數、所選組合、熱骰與爆骰）
  const pc = pcOf(state)
  const now = { ...state.time }
  const loc = locationById(state.location)
  const oppActorId = opts.opponentId || 'farkle_opponent'
  const timeline: TimelineEntry[] = []
  let seq = 1
  if (opts.playerSpecialDice?.length || opts.npcSpecialDice?.length) {
    const parts: string[] = []
    if (opts.playerSpecialDice?.length) parts.push(`${pc.name}攜帶特殊骰：${opts.playerSpecialDice.join('、')}`)
    if (opts.npcSpecialDice?.length) parts.push(`${opts.opponentName}攜帶特殊骰：${opts.npcSpecialDice.join('、')}`)
    timeline.push({
      seq: seq++,
      time: now,
      round: 0,
      actor: pc.id,
      action: `骰局開桌（目標 ${opts.targetScore} 分・${moneyText}；${parts.join('；')}）`,
      result: 'none',
    })
  }
  for (const t of opts.turns ?? []) {
    const actorId = t.actor === 'player' ? pc.id : oppActorId
    const rolledStr = `[${t.rolled.join(', ')}]`
    const specStr = t.specialNotes?.length ? `（${t.specialNotes.join('、')}）` : ''
    let action = ''
    let result: TimelineEntry['result'] = 'success'
    if (t.kind === 'bust') {
      const lost = t.turnPointsAfter ?? 0
      action = `擲出 ${rolledStr}${specStr} → 爆骰（Farkle）！${lost > 0 ? `本輪累計 ${lost} 分化為烏有` : '無任何可計分組合，直接換手'}`
      result = 'fumble'
    } else if (t.kind === 'bank') {
      const pickedStr = t.picked?.length ? `[${t.picked.join(', ')}]` : ''
      const combo = t.comboLabel ? `「${t.comboLabel}」` : ''
      action = `擲出 ${rolledStr}${specStr} → 拿走 ${pickedStr}${combo}（+${t.gainedPoints ?? 0}），見好就收落袋 +${t.turnPointsAfter ?? 0}（總分 ${t.totalAfter ?? 0}）`
      result = (t.turnPointsAfter ?? 0) >= 500 ? 'critical' : 'success'
    } else {
      const pickedStr = t.picked?.length ? `[${t.picked.join(', ')}]` : ''
      const combo = t.comboLabel ? `「${t.comboLabel}」` : ''
      const hotText = t.hotDice ? '，🔥 觸發清台熱骰（6 顆解鎖重擲）！' : `，本輪累計 ${t.turnPointsAfter ?? 0} 分選擇續擲`
      action = `擲出 ${rolledStr}${specStr} → 拿走 ${pickedStr}${combo}（+${t.gainedPoints ?? 0}）${hotText}`
      result = t.hotDice || (t.gainedPoints ?? 0) >= 500 ? 'critical' : 'success'
    }
    timeline.push({
      seq: seq++,
      time: now,
      round: t.round,
      actor: actorId,
      action,
      result,
    })
  }
  if (!timeline.length) {
    timeline.push({
      seq: 1,
      time: now,
      round: 1,
      actor: pc.id,
      target: oppActorId,
      action: `與${opts.opponentName}進行木桌六面骰對局（${opts.playerScore}：${opts.opponentScore}）`,
      result: opts.outcome === 'win' ? 'success' : 'fail',
    })
  }

  const inPartyOpp = opts.opponentId && state.party.some((m) => m.id === opts.opponentId)
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'social',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・木桌骰子棋局` },
    party: [],
    ...(!inPartyOpp ? { others: [{ id: oppActorId, name: opts.opponentName, role: 'npc' as const }] } : {}),
    timeline,
    outcome: {
      result: opts.outcome === 'win' ? 'success' : 'failure',
      summary,
      tags: ['骰子棋局', '營地娛樂'],
    },
    changes: {
      ...(moneyDeltaCc !== 0 ? { money_cc: moneyDeltaCc } : {}),
      ...(gainedItems.length ? { items_gained: gainedItems } : {}),
    },
  }
  const committed = commitReport(state, report)

  return {
    moneyDeltaCc,
    affinityDelta,
    summary,
    ...(tutorial ? { tutorialOutcome: opts.outcome } : {}),
    report: committed,
  }
}

/** 黎明長休數值結算完成後，正式把昨夜營地準備好的次日 Buff 套用到全隊（避免被 longRest 清除舊狀態時誤刪） */
export function applyCampMorningBuffs(state: GameState, pendingBuffs: string[] | undefined): string[] {
  if (!pendingBuffs?.length) return []
  const appliedNames: string[] = []
  for (const buffId of pendingBuffs) {
    if (!companionRules.conditions[buffId]) continue
    for (const m of state.party) {
      gainCondition(m, buffId)
    }
    const name = conditionName(buffId)
    if (!appliedNames.includes(name)) appliedNames.push(name)
  }
  return appliedNames
}

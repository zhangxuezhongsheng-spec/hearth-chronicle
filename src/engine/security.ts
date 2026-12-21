// 衛兵警戒、通緝、罰金與聲望（見 docs/NPC_SYSTEM.md 第 9 節，規則在 data/rules/security.json）。

import securityJson from '@data/rules/security.json'
import { snapshot } from './character'
import { canonicalReputationFaction, economy, geography, HUMAN_ALLIANCE_ID, isMergedHumanSubFaction, locationById, regionById, skillName, type AttrId, type SkillId } from './data'
import { formatMoney } from './money'
import { hasKnightPalaceAccess } from './nobility'
import { pcOf } from './party'
import { roll, withBonus } from './rng'
import { addHours, commitReport, newReportId, withRng } from './state'
import type { GameState, Report } from './types'
import { gameRule } from './gameRules'
import { pcTagEffect } from './pcTags'
import { checkParts, rollBreakdown, sumParts } from './rollParts'
import { getWorldEventAlertMod } from './worldModifiers'

/** 偷竊偷到的物品：池子、身分對池子（security.json 的 steal.items） */
export interface StealPool { categories?: string[]; shops?: string[]; names?: string[] }
export interface StealItems {
  success_chance: number; value_mult: number; per_level: number; min_ratio: number
  pools: Record<string, StealPool>; tags: Record<string, string[]>; classes: Record<string, string[]>; default: string[]
}

export const securityRules = securityJson as unknown as {
  alert: { max: number; decay_days: number; gate_dc_base: number; gate_dc_per_level: number }
  fines: { alert_days: number; wanted_days: number }
  reputation_bands: { min: number; buy: number; sell: number; fine: number }[]
  palace_reputation: number
  palace_persuade: { dc_base: number; dc_per_reputation: number; dc_max: number; fumble_alert: number }
  steal: {
    base: number; wary: number; loot_days: number[]
    fail: { affinity: number; alert: number; reputation: number }
    fumble: { affinity: number; alert: number; reputation: number }
    items: StealItems
  }
  attack: { base: number; alert_here: number; reputation_here: number; alert_haunts: number; reputation_haunts: number }
}

export function factionName(id: string): string {
  const fid = canonicalReputationFaction(id) ?? id
  return geography.factions.find((f) => f.id === fid)?.name ?? fid
}

export function reputationOf(state: GameState, faction: string | null | undefined): number {
  const fid = canonicalReputationFaction(faction)
  if (!fid) return 0
  let total = state.reputation[fid] ?? 0
  if (fid === HUMAN_ALLIANCE_ID) {
    for (const [k, v] of Object.entries(state.reputation)) {
      if (isMergedHumanSubFaction(k) && typeof v === 'number' && Number.isFinite(v)) total += v
    }
  }
  return total
}

/** 場所的聲望門檻（王城、地標、神殿的服務）：聲望夠，或主角帶著不看聲望的標籤（皇族） */
export function meetsReputation(state: GameState, faction: string | null | undefined, min: number): boolean {
  return reputationOf(state, faction) >= min || pcTagEffect(state, 'bypass_reputation')
}

/** 依地點所屬勢力的聲望：買入、賣出價與罰金的倍率 */
export function reputationBand(state: GameState, locId = state.location) {
  const rep = reputationOf(state, locationById(locId).faction)
  return securityRules.reputation_bands.find((b) => rep >= b.min) ?? securityRules.reputation_bands.at(-1)!
}

// ---- 警戒與通緝 ----

/** 玩家個人在該地點的犯案警戒（不含世界大事件臨時修正；用於 raiseAlert 避免污染 wanted 通緝） */
function personalAlertLevel(state: GameState, locId = state.location): number {
  const a = state.alerts?.[locId]
  if (!a) return 0
  return Math.max(0, a.level - Math.floor((state.time.day - a.day) / gameRule(state, 'alertDecayDays')))
}

/** 地點目前的警戒（最後一次犯案後每 decay_days 天降 1，另疊加活躍世界大事件的臨時戒嚴修正；不影響通緝清單） */
export function alertLevel(state: GameState, locId = state.location): number {
  const base = personalAlertLevel(state, locId)
  const mod = getWorldEventAlertMod(state, locId).delta
  if (!mod) return base
  return Math.max(0, Math.min(securityRules.alert.max, base + mod))
}

export function isWanted(state: GameState, faction: string | null | undefined): boolean {
  const fid = canonicalReputationFaction(faction)
  if (!fid || !state.wanted) return false
  if (state.wanted[fid]) return true
  if (fid === HUMAN_ALLIANCE_ID) {
    return Object.keys(state.wanted).some((k) => isMergedHumanSubFaction(k) && !!state.wanted?.[k])
  }
  return false
}

/** 提高地點的警戒（只有聚落有衛兵）；達到上限時被該勢力通緝。回傳說明文字。 */
export function raiseAlert(state: GameState, locId: string, n: number): string {
  const loc = locationById(locId)
  if (loc.type === 'dungeon' || n <= 0) return ''
  const level = Math.min(securityRules.alert.max, personalAlertLevel(state, locId) + n)
  ;(state.alerts ??= {})[locId] = { level, day: state.time.day }
  delete state.gatePass?.[locId]
  const fid = canonicalReputationFaction(loc.faction)
  if (level >= securityRules.alert.max && fid && !isWanted(state, fid)) {
    ;(state.wanted ??= {})[fid] = { day: state.time.day }
    return `${loc.name}的衛兵警戒升到 ${level}，你被${factionName(fid)}通緝了。`
  }
  return `${loc.name}的衛兵警戒升到 ${level}。`
}

function living(): number {
  return economy.commoner_living_cc_per_day
}

/** 警戒罰金：一般人生活 alert_days 天 × 警戒等級 × 聲望倍率 */
export function alertFine(state: GameState, locId = state.location): number {
  return Math.round(living() * securityRules.fines.alert_days * alertLevel(state, locId) * reputationBand(state, locId).fine)
}

/** 通緝罰金：一般人生活 wanted_days 天 × 聲望倍率 */
export function wantedFine(state: GameState, faction: string): number {
  const rep = reputationOf(state, faction)
  const band = securityRules.reputation_bands.find((b) => rep >= b.min) ?? securityRules.reputation_bands.at(-1)!
  return Math.round(living() * securityRules.fines.wanted_days * band.fine)
}

/** 這座城的城門現在要繳的罰金（通緝優先）；不用繳時為 0 */
export function fineDue(state: GameState, locId = state.location): { amount: number; wanted: boolean } {
  const faction = locationById(locId).faction
  if (isWanted(state, faction)) return { amount: wantedFine(state, faction!), wanted: true }
  return { amount: alertFine(state, locId), wanted: false }
}

export function securityReport(state: GameState, summary: string, result: Report['outcome']['result'], scene?: string): Report {
  const loc = locationById(state.location)
  const pc = pcOf(state)
  const start = { ...state.time }
  return {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'social',
    time: { start, end: addHours(start, 0.25) },
    location: { at: state.location, region: loc.region, scene: scene ?? `${loc.name}的城門` },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    outcome: { result, summary, tags: [scene ? '王城' : '城門'] },
    changes: {},
    narration: { pov: 'second_person', length: 'short' },
    lore_keys: [loc.name, regionById(loc.region).name],
  }
}

/** 在城門繳罰金：通緝時解除通緝，否則清空警戒 */
export function payFine(state: GameState): Report {
  const loc = locationById(state.location)
  const due = fineDue(state)
  if (!due.amount) throw new Error('沒有要繳的罰金')
  if (state.money_cc < due.amount) throw new Error(`罰金 ${formatMoney(due.amount)}，錢不夠`)
  const report = securityReport(
    state,
    due.wanted
      ? `在${loc.name}的城門繳了 ${formatMoney(due.amount)} 的罰金（賄賂），${factionName(loc.faction!)}解除了對你的通緝。`
      : `在${loc.name}的城門繳了 ${formatMoney(due.amount)} 的罰金，衛兵不再盯著你。`,
    'success',
  )
  report.changes.money_cc = -due.amount
  if (due.wanted && state.wanted) {
    const fid = canonicalReputationFaction(loc.faction)
    if (fid) delete state.wanted[fid]
    if (fid === HUMAN_ALLIANCE_ID) {
      for (const k of Object.keys(state.wanted)) {
        if (isMergedHumanSubFaction(k)) delete state.wanted[k]
      }
    }
  }
  delete state.alerts?.[loc.id]
  delete state.gateBlock?.[loc.id]
  ;(state.gatePass ??= {})[loc.id] = state.time.day
  return commitReport(state, report)
}

/** 抵達時被擋在城外（付不出罰金） */
export function turnedAway(state: GameState, reason: string): Report {
  return commitReport(state, securityReport(state, `抵達${locationById(state.location).name}，但衛兵不讓你進城：${reason}你只好先待在城外。`, 'failure'))
}

/** 抵達聚落時的盤查：沒過時，付得起就自動繳罰金，付不起就被擋在城外（回傳 false） */
export function arrivalCheck(state: GameState): boolean {
  if (locationById(state.location).type === 'dungeon') return true
  const g = gateCheck(state)
  if (g.ok) return true
  const due = fineDue(state)
  if (due.amount && state.money_cc >= due.amount) {
    payFine(state)
    return true
  }
  turnedAway(state, g.reason ?? '')
  return false
}

/** 應付城門盤查的方式：照檢定分類挑總值最高的 */
const GATE_WAYS: { skill: SkillId; attr: AttrId; success: string }[] = [
  { skill: 'persuade', attr: 'cha', success: '講了一番道理、亮出身分，衛兵就放行了' },
  { skill: 'deceive', attr: 'cha', success: '三言兩語編了個說法應付了過去' },
  { skill: 'stealth', attr: 'dex', success: '低調地混在人群裡過去了' },
]

export interface GateResult {
  ok: boolean
  /** 盤查的紀錄（有擲骰時） */
  report?: Report
  reason?: string
}

/**
 * 出入城門的盤查：通緝時不能通過（要繳罰金）；警戒 1 以上要檢定，當天通過就不再查，失敗當天就過不去。
 */
export function gateCheck(state: GameState, locId = state.location): GateResult {
  const loc = locationById(locId)
  if (loc.type === 'dungeon') return { ok: true }
  const day = state.time.day
  if (isWanted(state, loc.faction)) {
    return { ok: false, reason: `你被${factionName(loc.faction!)}通緝，衛兵不讓你通過；繳交罰金 ${formatMoney(wantedFine(state, loc.faction!))} 可以解除通緝。` }
  }
  const level = alertLevel(state, locId)
  if (level === 0 || state.gatePass?.[locId] === day) return { ok: true }
  if (state.gateBlock?.[locId] === day) {
    return { ok: false, reason: `衛兵記得你，今天不會放你過去；繳交罰金 ${formatMoney(alertFine(state, locId))} 就能通過。` }
  }
  const pc = pcOf(state)
  // 應付盤查的方式（檢定分類，docs/ACTIONS.md 第 2 節）：講道理亮身分（說服）、說謊（欺瞞）、混在人群裡（潛行），挑總值最高的
  const ways = GATE_WAYS.map((w) => {
    const parts = checkParts(pc, { context: 'gate', attr: w.attr, skill: w.skill })
    return { ...w, parts, bonus: sumParts(parts) }
  })
  const way = ways.reduce((a, b) => (b.bonus > a.bonus ? b : a))
  const attr = way.attr
  const dice = withBonus('1d20', way.bonus)
  const dc = securityRules.alert.gate_dc_base + securityRules.alert.gate_dc_per_level * level
  const r = withRng(state, (rng) => roll(rng, dice))
  const ok = r.total >= dc
  if (ok) (state.gatePass ??= {})[locId] = day
  else (state.gateBlock ??= {})[locId] = day
  const report = securityReport(
    state,
    ok ? `${loc.name}的衛兵盤查了一番，你${way.success}。` : `${loc.name}的衛兵認出了你，把你攔了下來。`,
    ok ? 'success' : 'failure',
  )
  const alertMod = getWorldEventAlertMod(state, locId)
  const dcParts = [
    { label: '基礎', value: securityRules.alert.gate_dc_base },
    {
      label: alertMod.delta && alertMod.reason ? `警戒 ${level}（含時局：${alertMod.reason}）` : `警戒 ${level}`,
      value: securityRules.alert.gate_dc_per_level * level,
    },
  ]
  report.timeline = [{
    seq: 1, time: report.time.start, actor: 'pc', action: `${skillName(way.skill)}檢定（${attr === 'dex' ? '靈巧' : '魅力'}）・城門盤查（警戒 ${level}）`,
    roll: {
      dice, value: r.total, dc,
      ...rollBreakdown(r.rolls[0]!, way.parts, { dcParts }),
    },
    result: ok ? 'success' : 'fail',
  }]
  commitReport(state, report)
  return ok
    ? { ok: true, report }
    : { ok: false, report, reason: `衛兵不讓你通過；繳交罰金 ${formatMoney(alertFine(state, locId))} 就能通過。` }
}

/** 貴族區與王城：通緝中不能進入；王城需要聲望、許可、皇族的身分，或當天說服了衛兵 */
export function zoneEntryBlock(state: GameState, zone: string | undefined, summoned = false): string | null {
  if (zone !== 'noble' && zone !== 'palace') return null
  const loc = locationById(state.location)
  if (isWanted(state, loc.faction)) return `你被${factionName(loc.faction!)}通緝，衛兵不讓你進入${zone === 'palace' ? '王城' : '貴族區'}。`
  // 被召見（任務點在王城的地標裡）：衛兵放行
  if (zone === 'palace' && !summoned && palaceNeedsPersuading(state)) {
    return state.palaceBlock?.[loc.id] === state.time.day
      ? '王城的衛兵今天不會再聽你說了。'
      : `王城的衛兵擋住了你：需受封為【${loc.faction ? `${factionName(loc.faction)}・騎士` : '騎士'}】（或聲望達到 ${securityRules.palace_reputation}／持有通行許可）；亦可試著說服衛兵。`
  }
  return null
}

/** 尚未受封騎士、聲望不夠、沒有許可且今天也還沒說服衛兵：進王城要先說服（騎士以上爵位或主角是皇族時直接免檢放行）。
 *  許可：程式的 palace_permit:<聚落>，或特殊任務設的劇情旗標 palace_permit_<聚落>（例如宮裡的人給的腰牌） */
export function palaceNeedsPersuading(state: GameState): boolean {
  const loc = locationById(state.location)
  if (hasKnightPalaceAccess(state, loc.faction)) return false
  return !meetsReputation(state, loc.faction, securityRules.palace_reputation)
    && !state.flags[`palace_permit:${loc.id}`] && !state.flags[`story:palace_permit_${loc.id}`]
    && state.palacePass?.[loc.id] !== state.time.day
}

/** 說服王城衛兵的 DC：差的聲望越多越難 */
export function palacePersuadeDc(state: GameState): number {
  const r = securityRules.palace_persuade
  const gap = Math.max(0, securityRules.palace_reputation - reputationOf(state, locationById(state.location).faction))
  return Math.min(r.dc_max, r.dc_base + Math.floor(gap * r.dc_per_reputation))
}

/**
 * 說服王城的衛兵（主角魅力）：成功當天可以自由進出王城，失敗當天不會再聽你說，大失敗衛兵起疑（警戒上升）。
 * 呼叫的人要確認主角站在通往王城的路口（grid.ts 的 persuadePalaceGuard）。
 */
export function persuadePalaceGuard(state: GameState, palaceName = '王城'): Report {
  const loc = locationById(state.location)
  assertMayPersuadePalace(state)
  const pc = pcOf(state)
  const parts = checkParts(pc, { context: 'gate', kind: 'palace_gate', attr: 'cha' })
  const dice = withBonus('1d20', sumParts(parts))
  const dc = palacePersuadeDc(state)
  const r = withRng(state, (rng) => roll(rng, dice))
  const fumble = r.rolls[0] === 1
  const ok = !fumble && r.total >= dc
  const report = securityReport(state, settlePalacePersuasion(state, ok, fumble, palaceName), ok ? 'success' : 'failure', `${loc.name}・${palaceName}的大門`)
  report.timeline = [{
    seq: 1, time: report.time.start, actor: 'pc', action: `說服檢定（魅力）・說服${palaceName}的衛兵`,
    roll: { dice, value: r.total, dc, ...rollBreakdown(r.rolls[0]!, parts) }, result: ok ? 'success' : fumble ? 'fumble' : 'fail',
  }]
  return commitReport(state, report)
}

/** 現在能不能說服王城的衛兵：通緝中、已經放行、今天被拒絕過都不行 */
export function assertMayPersuadePalace(state: GameState) {
  const loc = locationById(state.location)
  if (isWanted(state, loc.faction)) throw new Error(`你被${factionName(loc.faction!)}通緝，衛兵不會聽你說。`)
  if (!palaceNeedsPersuading(state)) throw new Error('衛兵已經放行了')
  if (state.palaceBlock?.[loc.id] === state.time.day) throw new Error('王城的衛兵今天不會再聽你說了')
}

/** 說服王城衛兵的結果：成功當天放行；失敗當天不再聽；大失敗另外提高這裡的警戒。回傳結果的描述 */
export function settlePalacePersuasion(state: GameState, ok: boolean, fumble: boolean, palaceName = '王城'): string {
  const loc = locationById(state.location)
  const day = state.time.day
  if (ok) (state.palacePass ??= {})[loc.id] = day
  else (state.palaceBlock ??= {})[loc.id] = day
  if (ok) return `你說服了${palaceName}的衛兵，他們今天放你進出${palaceName}。`
  const alertNote = fumble && securityRules.palace_persuade.fumble_alert ? raiseAlert(state, loc.id, securityRules.palace_persuade.fumble_alert) : ''
  return fumble ? `你的說詞漏洞百出，${palaceName}的衛兵起了疑心，把你趕走了。${alertNote}` : `${palaceName}的衛兵不為所動，今天不會再聽你說了。`
}

/** 犯案被目擊：地點警戒與勢力聲望下降（同一個勢力只扣一次） */
export function consequences(state: GameState, report: Report, places: { location: string; alert: number; reputation: number }[]): string[] {
  const notes: string[] = []
  const factions = new Set<string>()
  for (const p of places) {
    const loc = locationById(p.location)
    const note = raiseAlert(state, p.location, p.alert)
    if (note) notes.push(note)
    const fid = canonicalReputationFaction(loc.faction)
    if (fid && p.reputation && !factions.has(fid)) {
      factions.add(fid)
      ;(report.changes.reputation ??= []).push({ faction: fid, delta: p.reputation })
    }
  }
  return notes
}

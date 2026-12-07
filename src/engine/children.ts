// 嬰兒系統（懷孕生產後的寶寶管理：性別確定、親手取名／改名、神殿育幼院、自家住宅、以及【隨行攜帶】！）。
// - 嬰兒不是 NPC：存在 state.children，不進 NPC 登錄，不參與成人向或戰鬥系統。
// - 可存放於三個地方：
//   1) 神殿育幼院（每天寄養費）
//   2) 自己的房子（不用錢，不一定要有搖籃）
//   3) 帶在隊伍成員身邊（kind: 'carried'）：可跨城親自帶著走並隨時安置到任何一座城的新家／神殿；
//      但攜帶嬰兒的那位隊員會掛上「懷抱嬰兒」Debuff，無法上場參與戰鬥！

import { addCondition, gainCondition, pcOf, removeCondition } from './party'
import { geography, homeRules, isSettlement, itemDef, locationName, type Location } from './data'
import { hasNursery } from './rooms'
import { familyRules } from './pregMarks'
import { formatMoney } from './money'
import { blockKeys, settlementArea } from './grid'
import { commitReport } from './state'
import { baseReport } from './town'
import { shortestPath } from './world'
import type { Character, ChildPlace, ChildRecord, GameState, Home, Report } from './types'

interface NurseryRules { fee_cc: number; escort_cc_per_day: number }
const nursery = () => familyRules.nursery as NurseryRules

const TAG = '家人'
export const CARRYING_BABY_CONDITION = 'carrying_baby'

export function childrenOf(state: GameState): ChildRecord[] {
  return state.children ?? []
}

export function childById(state: GameState, id: string): ChildRecord | undefined {
  return childrenOf(state).find((c) => c.id === id)
}

export function babyGenderLabel(gender: string): string {
  if (gender === 'male') return '男孩 ♂'
  if (gender === 'female') return '女孩 ♀'
  return gender
}

/** 自己買的房子（主人的家不算） */
export function ownHomes(state: GameState): Home[] {
  return Object.values(state.homes ?? {}).filter((h) => !h.master)
}

/** 這座聚落有沒有神殿 */
export function hasTemple(location: string): boolean {
  const loc = findSettlement(location)
  return !!loc && blockKeys(loc.id).some((k) => settlementArea(k, false)?.cells.some((c) => c.kind === 'temple'))
}

function findSettlement(id: string): Location | undefined {
  const loc = geography.locations.find((l) => l.id === id)
  return loc && isSettlement(loc) ? loc : undefined
}

/** 路程（天，取最短的那一端）；走不到時是很大的數 */
function roadDays(from: string, to: string): number {
  return shortestPath(from, to)?.days[0] ?? 1e6
}

/** 離這裡最近、有神殿的聚落（自己有神殿就是自己）；整個世界都沒有神殿時回到原地 */
export function nearestTemple(from: string): string {
  if (hasTemple(from)) return from
  let best: { id: string; days: number } | undefined
  for (const l of geography.locations) {
    if (!isSettlement(l) || !hasTemple(l.id)) continue
    const days = roadDays(from, l.id)
    if (!best || days < best.days) best = { id: l.id, days }
  }
  return best?.id ?? from
}

/** 正在被隊伍攜帶隨行的所有嬰兒 */
export function carriedChildren(state: GameState): ChildRecord[] {
  return childrenOf(state).filter((c) => c.where.kind === 'carried')
}

/** 指定隊員目前懷中抱著的嬰兒 */
export function carriedChildrenOf(state: GameState, memberId: string): ChildRecord[] {
  return childrenOf(state).filter((c) => c.where.kind === 'carried' && c.where.carrierId === memberId)
}

/** 指定隊員目前是否正攜帶嬰兒（攜帶者將受「懷抱嬰兒」Debuff 影響，無法參與戰鬥） */
export function isCarryingChild(state: GameState, memberId: string): boolean {
  return childrenOf(state).some((c) => c.where.kind === 'carried' && c.where.carrierId === memberId)
}

/** 列出目前隊伍中可以抱起嬰兒的成員（在場、未離隊、非俘虜） */
export function eligibleBabyCarriers(state: GameState): Character[] {
  return state.party.filter((m) => !m.status.includes('away') && m.bond !== 'captive')
}

/** 同步全隊的「懷抱嬰兒（無法參戰）」Debuff 狀態 */
export function syncBabyCarrierConditions(state: GameState): void {
  const carrierIds = new Set(
    carriedChildren(state)
      .map((c) => (c.where.kind === 'carried' ? c.where.carrierId : ''))
      .filter(Boolean),
  )
  for (const m of state.party) {
    if (carrierIds.has(m.id)) {
      addCondition(m, CARRYING_BABY_CONDITION)
    } else if (m.status.includes(CARRYING_BABY_CONDITION)) {
      removeCondition(m, CARRYING_BABY_CONDITION)
    }
  }
}

/** 嬰兒在哪裡的一句話 */
export function placeText(state: GameState, where: ChildPlace): string {
  if (where.kind === 'carried') {
    const carrier = state.party.find((m) => m.id === where.carrierId)
    return carrier ? `${carrier.isPlayer ? '你' : carrier.name}的懷裡（隨行照料・無法參戰）` : '隊伍隨行中'
  }
  if (where.kind === 'temple') return `${locationName(where.location)}的神殿育幼院`
  const home = state.homes?.[where.home]
  return home ? `自己的房子「${home.name}」（${locationName(home.location)}）` : '自己的房子'
}

/** 嬰兒所在的聚落（隨行中視為與主角位於同一地點） */
export function placeLocation(state: GameState, where: ChildPlace): string | undefined {
  if (where.kind === 'carried') return state.location
  return where.kind === 'temple' ? where.location : state.homes?.[where.home]?.location
}

/**
 * 不在隊上的人生的嬰兒自動送去哪裡：主角有房子送房子（母親那座城的優先，否則照路程最近的），
 * 沒有房子送母親那座城的神殿（沒有神殿時送到最近有神殿的聚落）
 */
export function autoPlace(state: GameState, motherLocation: string): ChildPlace {
  const homes = ownHomes(state)
  if (homes.length) {
    const here = homes.find((h) => h.location === motherLocation)
    const home = here ?? [...homes].sort((a, b) => roadDays(motherLocation, a.location) - roadDays(motherLocation, b.location))[0]!
    return { kind: 'home', home: home.id }
  }
  return templePlace(state, nearestTemple(motherLocation))
}

function templePlace(state: GameState, location: string): ChildPlace {
  return { kind: 'temple', location, since: state.time.day, paidUntil: state.time.day }
}

/** 生產之後可以選的地方：這座城的房子、神殿、以及【由隊員帶在身邊（攜帶者無法參戰）】 */
export function birthPlaceOptions(state: GameState): { id: string; label: string; place: ChildPlace }[] {
  const loc = state.location
  const out: { id: string; label: string; place: ChildPlace }[] = []
  for (const h of ownHomes(state).filter((x) => x.location === loc)) {
    out.push({ id: h.id, label: `🏡 自己的房子「${h.name}」`, place: { kind: 'home', home: h.id } })
  }
  if (hasTemple(loc)) {
    out.push({ id: 'temple', label: `⛪ ${locationName(loc)}的神殿育幼院（每天 ${formatMoney(nursery().fee_cc)}）`, place: templePlace(state, loc) })
  }
  for (const m of eligibleBabyCarriers(state)) {
    out.push({
      id: `carry:${m.id}`,
      label: `🤱 帶在身邊：由${m.isPlayer ? '你' : m.name}懷抱隨行（無法參戰）`,
      place: { kind: 'carried', carrierId: m.id },
    })
  }
  return out
}

/** 新增一個嬰兒（回傳記錄） */
export function addChild(state: GameState, child: Omit<ChildRecord, 'id'>): ChildRecord {
  const list = (state.children ??= [])
  const n = list.reduce((max, c) => Math.max(max, Number(c.id.slice(1)) || 0), 0) + 1
  const rec: ChildRecord = { id: `c${n}`, ...child }
  list.push(rec)
  if (rec.where.kind === 'carried') syncBabyCarrierConditions(state)
  return rec
}

/** 給嬰兒取名或改名 */
export function renameChild(state: GameState, id: string, newName: string): ChildRecord {
  const c = childById(state, id)
  if (!c) throw new Error('沒有這個孩子')
  const trimmed = newName.trim().slice(0, 16)
  if (!trimmed) throw new Error('請輸入孩子的名字')
  c.name = trimmed
  return c
}

// ---- 神殿的育幼院 ----

/** 欠了幾天的寄養費（寄養的第一天不收） */
export function owedDays(state: GameState, c: ChildRecord): number {
  return c.where.kind === 'temple' ? Math.max(0, state.time.day - c.where.paidUntil) : 0
}

export function owedFee(state: GameState, c: ChildRecord): number {
  return owedDays(state, c) * nursery().fee_cc
}

/** 寄在這座城神殿的嬰兒 */
export function childrenAtTemple(state: GameState, location: string): ChildRecord[] {
  return childrenOf(state).filter((c) => c.where.kind === 'temple' && c.where.location === location)
}

/** 這座城神殿育幼院欠的寄養費 */
export function templeDebt(state: GameState, location = state.location): number {
  return childrenAtTemple(state, location).reduce((sum, c) => sum + owedFee(state, c), 0)
}

/** 神殿的其他服務（治療、解咒、洗刺青、診察）：欠了寄養費要先繳清 */
export function nurseryRefusal(state: GameState): string | undefined {
  const debt = templeDebt(state)
  return debt > 0 ? `先繳清育幼院的寄養費（${formatMoney(debt)}），神殿才肯替你做別的事` : undefined
}

function nurseryReport(state: GameState, hours: number, scene: string): Report {
  const report = baseReport(state, 'social', hours)
  report.location.scene = scene
  report.outcome = { result: 'neutral', tags: [TAG] }
  report.narration = { pov: 'second_person', length: 'short' }
  return report
}

/** 繳寄養費：把欠的繳清，再預繳 days 天 */
export function payNursery(state: GameState, days = 0): Report {
  const kids = childrenAtTemple(state, state.location)
  if (!kids.length) throw new Error('這座神殿沒有寄養你的孩子')
  const owed = templeDebt(state)
  const prepay = Math.max(0, Math.floor(days)) * nursery().fee_cc * kids.length
  const cost = owed + prepay
  if (cost <= 0) throw new Error('沒有欠寄養費')
  if (state.money_cc < cost) throw new Error('金錢不足')
  for (const c of kids) if (c.where.kind === 'temple') c.where.paidUntil = Math.max(c.where.paidUntil, state.time.day) + Math.max(0, Math.floor(days))
  const report = nurseryReport(state, 0.2, `${locationName(state.location)}的神殿育幼院`)
  report.changes.money_cc = -cost
  report.outcome.summary = `繳了育幼院的寄養費 ${formatMoney(cost)}${prepay ? `（預繳 ${Math.floor(days)} 天）` : ''}。`
  return commitReport(state, report)
}

/** 探望／抱抱嬰兒：人在育幼院、房子，或正隨行帶在身邊都可以 */
export function visitChild(state: GameState, id: string): Report {
  const c = childById(state, id)
  if (!c) throw new Error('沒有這個孩子')
  if (placeLocation(state, c.where) !== state.location) throw new Error(`${c.name}不在這座城`)
  const pc = pcOf(state)
  const report = nurseryReport(state, 0.5, placeText(state, c.where))
  const home = c.where.kind === 'home' ? state.homes?.[c.where.home] : undefined
  gainCondition(pc, home && hasNursery(home) ? homeRules.rooms.nursery_condition : 'family_smile', report)
  report.outcome.summary = c.where.kind === 'carried'
    ? `溫柔地逗了逗懷裡的${c.name}。${c.name}咯咯笑著抓緊你的衣領不放。`
    : `去看了${c.name}。${c.name}睡得很熟，小手抓著你的手指不放。`
  report.narration = { pov: 'second_person', length: 'short', focus: ['看孩子的溫馨片刻'] }
  return commitReport(state, report)
}

/** 搖籃的數量 */
function cribsIn(home: Home): number {
  let n = 0
  for (const a of Object.values(home.areas)) for (const c of a.cells) if (c.furniture && itemDef(c.furniture)?.furniture?.function === 'crib') n++
  return n
}

/** 住在這棟房子的嬰兒 */
export function childrenAtHome(state: GameState, homeId: string): ChildRecord[] {
  return childrenOf(state).filter((c) => c.where.kind === 'home' && c.where.home === homeId)
}

/** 收起搖籃時：搖籃數不能少於住在家裡的嬰兒數 */
export function cribRefusal(state: GameState, home: Home): string | undefined {
  const kids = childrenAtHome(state, home.id).length
  const cribs = cribsIn(home)
  return kids && cribs && cribs <= kids ? '搖籃上睡著孩子，先把孩子送去別的地方或抱起來' : undefined
}

/**
 * 帶上嬰兒隨行（或交給隊伍中另一位成員抱著）：
 * - 若從神殿育幼院帶走且欠寄養費，需一併繳清；
 * - 攜帶者立即掛上「懷抱嬰兒」Debuff，無法上場參與戰鬥！
 */
export function carryChild(state: GameState, id: string, carrierId = 'pc'): Report {
  const c = childById(state, id)
  if (!c) throw new Error('沒有這個孩子')
  const from = placeLocation(state, c.where)
  if (from !== state.location) throw new Error(`要到${c.name}所在的城裡才能帶走`)
  const carrier = state.party.find((m) => m.id === carrierId && !m.status.includes('away') && m.bond !== 'captive')
  if (!carrier) throw new Error('指定的攜帶成員目前不在隊伍裡')
  if (c.where.kind === 'carried' && c.where.carrierId === carrier.id) {
    throw new Error(`${c.name}已經由${carrier.isPlayer ? '你' : carrier.name}抱著了`)
  }

  const owed = owedFee(state, c)
  if (owed > 0 && state.money_cc < owed) {
    throw new Error(`金錢不足，需先繳清育幼院寄養費 ${formatMoney(owed)}`)
  }

  const prevWhere = placeText(state, c.where)
  const report = nurseryReport(state, 0.2, prevWhere)
  if (owed > 0) report.changes.money_cc = -owed

  c.where = { kind: 'carried', carrierId: carrier.id }
  syncBabyCarrierConditions(state)

  const who = carrier.isPlayer ? '你' : carrier.name
  const otherFighters = state.party.filter((m) => m.hp > 0 && m.class !== 'noncombatant' && !m.status.includes('away') && !isCarryingChild(state, m.id))
  const warn = otherFighters.length === 0 ? '（注意：隊伍中暫無其他可戰成員，出城遇敵將極度危險！）' : ''
  const feeText = owed > 0 ? `（並繳清寄養費 ${formatMoney(owed)}）` : ''
  report.outcome.summary = `${who}小心翼翼地抱起${c.name}帶在身邊隨行${feeText}。${who}獲得「懷抱嬰兒」狀態，將無法上場參與戰鬥。${warn}`
  return commitReport(state, report)
}

/** 隊友離隊時：自動把對方懷裡抱著的嬰兒安全轉交給主角（若主角不可用則自動送回家／神殿） */
export function handoffCarriedChildrenOnLeave(state: GameState, leavingMemberId: string): void {
  const kids = carriedChildrenOf(state, leavingMemberId)
  if (!kids.length) return
  const pc = state.party.find((m) => m.isPlayer)
  for (const k of kids) {
    if (pc && pc.id !== leavingMemberId) {
      k.where = { kind: 'carried', carrierId: pc.id }
    } else {
      k.where = autoPlace(state, state.location)
    }
  }
  syncBabyCarrierConditions(state)
}

/**
 * 把嬰兒送到別的地方（也支援將「隨行攜帶中的嬰兒」直接放下安置在當前這座城的房子或神殿育幼院！）：
 * 同一座城（含隨行放下）不用護送費；別的城由神殿派人護送，費用照路程。原本在育幼院欠的寄養費一起繳清。
 */
export function moveChild(state: GameState, id: string, to: ChildDest): Report {
  const c = childById(state, id)
  if (!c) throw new Error('沒有這個孩子')
  const from = placeLocation(state, c.where)
  if (from !== state.location) throw new Error(`要到${c.name}所在的城裡才能安排`)
  let dest: ChildPlace
  if (to.kind === 'home') {
    const home = state.homes?.[to.home]
    if (!home || home.master) throw new Error('沒有這棟房子')
    if (c.where.kind === 'home' && c.where.home === home.id) throw new Error(`${c.name}已經在這裡了`)
    dest = { kind: 'home', home: home.id }
  } else {
    if (!hasTemple(to.location)) throw new Error(`${locationName(to.location)}沒有神殿`)
    if (c.where.kind === 'temple' && c.where.location === to.location) throw new Error(`${c.name}已經在這裡了`)
    dest = templePlace(state, to.location)
  }
  const target = placeLocation(state, dest)!
  const days = target === from ? 0 : Math.max(1, Math.ceil(roadDays(from, target)))
  const escort = days * nursery().escort_cc_per_day
  const owed = owedFee(state, c)
  const cost = escort + owed
  if (state.money_cc < cost) throw new Error(`金錢不足（要 ${formatMoney(cost)}）`)
  const wasCarried = c.where.kind === 'carried'
  const report = nurseryReport(state, wasCarried ? 0.2 : 0.5, placeText(state, c.where))
  if (cost) report.changes.money_cc = -cost
  const where = placeText(state, dest)
  c.where = dest
  if (wasCarried) syncBabyCarrierConditions(state)
  const fees = [owed ? `繳清寄養費 ${formatMoney(owed)}` : '', escort ? `請神殿派人護送 ${formatMoney(escort)}` : ''].filter(Boolean).join('、')
  report.outcome.summary = wasCarried
    ? `將懷中的${c.name}安頓到${where}${fees ? `（${fees}）` : ''}，隨行照料狀態已解除。`
    : `把${c.name}送到${where}${fees ? `（${fees}）` : ''}。`
  return commitReport(state, report)
}

export type ChildDest = { kind: 'temple'; location: string } | { kind: 'home'; home: string }

/**
 * 可以把這個孩子送去的別的城：自己在別的城的房子，以及那些城、和這座城以外的神殿育幼院。
 */
export function childMoveOptions(state: GameState, c: ChildRecord): { to: ChildDest; label: string; cost: number }[] {
  const from = placeLocation(state, c.where)
  if (!from) return []
  const owed = owedFee(state, c)
  const cost = (loc: string) => Math.max(1, Math.ceil(roadDays(from, loc))) * nursery().escort_cc_per_day + owed
  const homes = ownHomes(state).filter((h) => h.location !== from)
  const temples = [...new Set(homes.map((h) => h.location))].filter((l) => hasTemple(l))
  return [
    ...homes.map((h) => ({ to: { kind: 'home' as const, home: h.id }, label: placeText(state, { kind: 'home', home: h.id }), cost: cost(h.location) })),
    ...temples.map((l) => ({ to: { kind: 'temple' as const, location: l }, label: `${locationName(l)}的神殿育幼院`, cost: cost(l) })),
  ]
}

/** 交給 AI 的一般敘事：主角的孩子在哪裡（成人場景的提示詞不送） */
export function childrenNote(state: GameState): string {
  const list = childrenOf(state)
  if (!list.length) return ''
  const parent = (p: { id?: string; name: string }) => (p.id === 'pc' ? '主角' : p.name)
  const parents = (c: ChildRecord) => `母親${parent(c.mother)}、${c.father ? `父親${parent(c.father)}` : '父親不明'}`
  return `主角照顧的孩子（嬰兒）：${list.map((c) => `${c.name}（${babyGenderLabel(c.gender)}・${parents(c)}；${placeText(state, c.where)}）`).join('、')}`
}

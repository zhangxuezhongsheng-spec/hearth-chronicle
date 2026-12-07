// 主人的家（data/rules/slavery.json 的 master_home，見 docs/COMPANIONS.md 第 3.4 節）：
// - 主角有主人時，主人在自己的城市有一棟房子：那座城固定地圖上的民宅（manor 設施格），不佔待售的空地。
//   存檔只記主人、城市與家裡的人（state.masterHome）；地圖依聚落規模固定生成，不存進存檔。
// - 主人照舊帶著主角行動，但離家太久會想回家：允許離家的天數依印記、主人的親密度與標籤；逾期後可能發生「主人要回家」事件。
// - 在主人的家裡要出門，先過出門檢定（主人今天同意才走得出大門）。
// - 逃亡後被找到、逾期被帶回家：直接回到主人的家，而且「嚴加看管」，之後出門與出城都更難。
// - 家庭名單只保留存檔中已有的成員；不生成或移動人口，也不推測親屬關係。

import { homeRules, locationById, slaveryRules, type Degree } from './data'
import { currentArea, getArea, placeAt, position, type Area } from './grid'
import { generateHome, homeOfArea, manorOf } from './homes'
import { setMasterHomeResolver } from './homeResolver'
import { npcRecord } from './npcs'
import { addAffinity, isBound, pcOf, punish } from './party'
import { contractTerms } from './slavery'
import { contractOf } from './tattoos'
import { Rng } from './rng'
import { addHours } from './state'
import { arrive, daysToHours } from './travel'
import type { ContractRef, GameState, GameTime, Home, NpcRecord, Report } from './types'
import { reachable, shortestPath } from './world'

const rules = () => slaveryRules.master_home

function hoursOf(t: GameTime): number {
  return t.day * 24 + (t.hour ?? 0) + (t.minute ?? 0) / 60
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0
  return h
}

function pcContract(state: GameState): ContractRef | undefined {
  return contractOf(pcOf(state))
}

export function masterHomeId(master: string): string {
  return `m-${master}`
}

/** 主人的家在哪座城：主人登錄的地點（聚落），否則主角現在所在的聚落；那裡沒有民宅時是最近的、有民宅的聚落 */
function homeCity(state: GameState, master: NpcRecord): string | undefined {
  const ok = (id: string | undefined) => {
    if (!id) return false
    try {
      return locationById(id).type !== 'dungeon' && !!manorOf(id)
    } catch {
      return false
    }
  }
  const first = [master.location, state.location].find(ok)
  if (first) return first
  const from = master.location ?? state.location
  return reachable(from).find((r) => ok(r.id))?.id
}

/** 主人的身分決定房子的規格（沒寫的依聚落的規模） */
function districtFor(master: NpcRecord | undefined, location: string): Home['district'] {
  for (const t of master?.tags ?? []) {
    const d = rules().district[t]
    if (d) return d
  }
  return homeRules.by_location[locationById(location).type] ?? 'cottage'
}

// 主人的家的地圖：同樣規格的都長一樣（依規格的固定種子），不存進存檔；同一棟只產生一次
const layoutCache = new Map<string, Home>()

/** 依存檔的 state.masterHome 產生主人的家（主人、城市、民宅的位置、規格固定時一直是同一個物件） */
function buildMasterHome(state: GameState): Home | undefined {
  const m = state.masterHome
  if (!m) return undefined
  const manor = manorOf(m.location)
  if (!manor) return undefined
  const master = npcRecord(state, m.master)
  const district = m.district && homeRules.districts[m.district] ? m.district : districtFor(master, m.location)
  const id = masterHomeId(m.master)
  const key = `${id}:${m.location}:${district}`
  let home = layoutCache.get(key)
  if (!home) {
    const base: Omit<Home, 'floors' | 'areas'> = {
      id, name: `${master?.name ?? '主人'}的家`, location: m.location, district,
      lot: { area: manor.area, x: manor.x, y: manor.y, street: manor.street }, bought: { day: 1, hour: 0 }, price_cc: 0, master: m.master,
    }
    home = { ...base, ...generateHome(base, new Rng(hash(`master-home:${district}`))) }
    // 出口通往門口的街道
    for (const a of Object.values(home.areas)) for (const cell of a.cells) if (cell.dir === 'out') cell.link = { area: manor.area, ...manor.street }
    layoutCache.set(key, home)
  }
  home.household = m.household
  return home
}

/** 目前主人的家（主角有主人、而且已經決定了主人的家時） */
export function currentMasterHome(state: GameState): Home | undefined {
  const c = pcContract(state)
  return c?.master && state.masterHome?.master === c.master ? buildMasterHome(state) : undefined
}

setMasterHomeResolver(currentMasterHome)

/** 現在站在主人的家裡 */
export function atMasterHome(state: GameState, area: Pick<Area, 'key' | 'kind'> = currentArea(state)): boolean {
  const home = homeOfArea(state, area)
  return !!home?.master && home.master === pcContract(state)?.master
}

/** 拿掉不是現任主人的家（換主人、獲釋時）；人還在裡面就站到門口的街上 */
function dropStale(state: GameState, keep?: string) {
  const m = state.masterHome
  if (!m || m.master === keep) return
  const home = buildMasterHome(state)
  if (home && state.position?.area.startsWith(`home/${home.id}/`)) placeAt(state, getArea(state, home.lot.area), home.lot.street.x, home.lot.street.y)
  const saved = state as GameState & { masterHouseholds?: Record<string, string[]> }
  saved.masterHouseholds ??= {}
  saved.masterHouseholds[m.master] = [...(m.household ?? [])]
  delete state.masterHome
}

/** 這個位置在房子裡：那一層存在，座標也在那一層的範圍內 */
function insideHome(home: Home, p: { area: string; x: number; y: number }): boolean {
  const a = home.areas[p.area]
  return !!a && p.x >= 0 && p.y >= 0 && p.x < a.width && p.y < a.height
}

/** 主人家裡的人 */
export function householdOf(state: GameState, home: Home | undefined = currentMasterHome(state)): NpcRecord[] {
  return (home?.household ?? []).map((id) => state.npcs?.[id]).filter((r): r is NpcRecord => !!r && !r.dead)
}

/**
 * 確保現任主人的家存在（主角有主人時），舊主人的家拿掉。
 * 第一次需要時決定在哪座城（那座城的民宅就是主人的家），僅恢復已有家庭名單；找不到民宅時沒有房子（也就沒有離家期限）。
 */
export function syncMasterHome(state: GameState): Home | undefined {
  const c = pcContract(state)
  dropStale(state, c?.master || undefined)
  if (!c?.master) return undefined
  const master = npcRecord(state, c.master)
  if (!state.masterHome) {
    if (!master) return undefined
    c.home ??= homeCity(state, master)
    if (!c.home || !manorOf(c.home)) return undefined
    const saved = state as GameState & { masterHouseholds?: Record<string, string[]> }
    state.masterHome = { master: master.id, location: c.home, household: [...(saved.masterHouseholds?.[master.id] ?? [])], district: districtFor(master, c.home) }
    return buildMasterHome(state)
  }
  const home = buildMasterHome(state)
  if (!home) return undefined
  // 人在舊格局的房子裡（那一層不在了，或座標在這一層外面）：站到一樓的出口
  const p = state.position
  if (p?.area.startsWith(`home/${home.id}/`) && !insideHome(home, p)) {
    const at = entrance(home)
    placeAt(state, at.area, at.x, at.y)
  }
  return home
}

/** 一樓的出口（進門的地方） */
function entrance(home: Home): { area: Area; x: number; y: number } {
  const ground = home.areas[home.floors.find((k) => home.areas[k]?.homeFloor === 'ground')!]!
  const i = ground.cells.findIndex((c) => c.dir === 'out')
  return { area: ground, x: i % ground.width, y: Math.floor(i / ground.width) }
}

// ---- 離家期限 ----

/** 允許離家的天數：(印記基本天數 + 親密度加成 + 標籤天數) × 標籤倍率，夾在 min～max（以半天為單位） */
export function allowedDays(state: GameState): number {
  const c = pcContract(state)
  if (!c?.master) return 0
  const r = rules()
  let days = Math.max(0, (r.days.pivot_exit_dc - contractTerms(c).exit_dc) * r.days.per_dc)
  days += Math.trunc((state.relationships?.[c.master]?.affinity ?? 0) / r.days.affinity_step)
  let mult = 1
  for (const t of npcRecord(state, c.master)?.tags ?? []) {
    days += r.tag_days[t] ?? 0
    mult *= r.tag_mult[t] ?? 1
  }
  return Math.max(r.days.min, Math.min(r.days.max, Math.round(days * mult * 2) / 2))
}

// ---- 許可的期限（出門、出城共用） ----

export interface PermitWindow {
  /** 期限 */
  due: GameTime
  /** 這次給的長度（小時） */
  hours: number
  /** 也准出城 */
  exit: boolean
  /** 還剩幾小時（逾期為負） */
  hoursLeft: number
}

/**
 * 目前的許可：主人同意出門或出城時給一個期限，期限前可以自由出入，回家、回城不會重新算。
 * 舊存檔、剛成為奴隸還沒回過家（沒有許可、人不在主人的家裡）：期限從上次在家（或成為奴隸）時算。
 */
export function permitWindow(state: GameState): PermitWindow | undefined {
  if (!isBound(state)) return undefined
  const c = pcContract(state)!
  const now = hoursOf(state.time)
  if (c.permit) return { due: c.permit.due, hours: c.permit.hours, exit: !!c.permit.exit, hoursLeft: hoursOf(c.permit.due) - now }
  if (!currentMasterHome(state) || atMasterHome(state)) return undefined
  const hours = allowedDays(state) * 24
  const due = addHours(c.homeAt ?? c.since, hours)
  return { due, hours, exit: false, hoursLeft: hoursOf(due) - now }
}

/** 許可還有效（期限還沒到） */
export function permitActive(state: GameState): boolean {
  return (permitWindow(state)?.hoursLeft ?? 0) > 0
}

/**
 * 主人同意了：給 hours 小時的許可。已經有許可時取比較晚的期限（出城的許可順帶延長出門的許可），
 * 出城的許可一直有效到期限。
 */
export function grantPermit(state: GameState, hours: number, exit: boolean) {
  const c = pcContract(state)
  if (!c?.master) return
  const w = permitWindow(state)
  const fresh = addHours(state.time, hours)
  const keep = w && w.hoursLeft > 0 && hoursOf(w.due) > hoursOf(fresh)
  // 留著比較晚的期限時，長度也照原本的（剩不到 1/4 才能延長的門檻照那一張算）
  c.permit = { due: keep ? w.due : fresh, hours: keep ? Math.max(hours, w.hours) : hours, exit: exit || (!!w?.exit && w.hoursLeft > 0) }
  delete c.homeAt
}

/** 延長許可：從原本的期限（逾期時從現在）再加 hours 小時，准不准出城照舊 */
export function extendDeadline(state: GameState, hours: number) {
  const c = pcContract(state)
  if (!c?.master) return
  const w = permitWindow(state)
  const from = w && w.hoursLeft > 0 ? w.due : state.time
  c.permit = { due: addHours(from, hours), hours: w?.hours ?? hours, exit: !!w?.exit }
  delete c.homeAt
}

/** 被帶回主人的家、換了主人：許可作廢 */
export function clearPermit(state: GameState) {
  const c = pcContract(state)
  if (!c) return
  delete c.permit
  delete c.homeAt
}

export interface HomeDeadline {
  home: Home
  /** 允許離家的天數 */
  days: number
  /** 在主人的家裡 */
  atHome: boolean
  /** 有沒有還有效的許可 */
  permit: boolean
  /** 期限（在家裡、沒有許可時是「現在出門的話」的期限） */
  due: GameTime
  /** 這次許可的長度（小時） */
  hours: number
  /** 還剩幾小時（逾期為負） */
  hoursLeft: number
}

/** 離家期限：被主人帶著、主人有房子時才有 */
export function homeDeadline(state: GameState): HomeDeadline | undefined {
  if (!isBound(state)) return undefined
  const home = currentMasterHome(state)
  if (!home) return undefined
  const days = allowedDays(state)
  const atHome = atMasterHome(state)
  const w = permitWindow(state)
  const due = w?.due ?? addHours(state.time, days * 24)
  const hoursLeft = hoursOf(due) - hoursOf(state.time)
  return { home, days, atHome, permit: !!w && w.hoursLeft > 0, due, hours: w?.hours ?? days * 24, hoursLeft }
}

/** 逾期的天數（沒有逾期時 0；在家裡不算逾期） */
export function overdueDays(state: GameState): number {
  const d = homeDeadline(state)
  return d && !d.atHome && d.hoursLeft < 0 ? -d.hoursLeft / 24 : 0
}

/** 逾期時「主人要回家」事件的機率 */
export function overdueChance(state: GameState): number {
  const days = overdueDays(state)
  if (days <= 0) return 0
  const o = rules().overdue
  return Math.min(o.max, o.base + o.per_day * days)
}

/**
 * 可以申請延長嗎：許可剩不到 1/4（逾期也可以，但在主人的家裡逾期時要重新請求出門；
 * 主人沒有家時逾期就重新請求出城）。延長被拒的那天不能再問
 */
export function mayExtend(state: GameState): boolean {
  const w = permitWindow(state)
  if (!w || w.hoursLeft > w.hours / 4) return false
  if (w.hoursLeft <= 0 && (!currentMasterHome(state) || atMasterHome(state))) return false
  return !extendRefusedToday(state)
}

/**
 * 主人今天已經拒絕了延長或出城：兩個共用一個「今天不准」（任一個被拒，當天另一個也不能問）。
 * 延長被拒記在許可上（permit.refused），出城被拒記在這座城（masterRefuse）
 */
export function permitRefusedToday(state: GameState): boolean {
  const day = state.time.day
  return pcContract(state)?.permit?.refused === day || state.masterRefuse?.[state.location] === day
}

export function extendRefusedToday(state: GameState): boolean {
  return permitRefusedToday(state)
}

// ---- 嚴加看管 ----

/** 目前嚴加看管的點數（每 decay_days 天減 1 點） */
export function strictPoints(state: GameState): number {
  const s = pcContract(state)?.strict
  if (!s) return 0
  const days = (hoursOf(state.time) - hoursOf(s.since)) / 24
  return Math.max(0, s.points - Math.floor(days / rules().strict.decay_days))
}

export function addStrict(state: GameState, n: number) {
  const c = pcContract(state)
  if (!c || !n) return
  c.strict = { points: Math.max(0, Math.min(rules().strict.max, strictPoints(state) + n)), since: { ...state.time } }
}

// ---- 被帶回主人的家 ----

/**
 * 把隊伍帶回主人的家（被找到、逾期被帶回家）：在別的城市時花上路程的時間（記在報告的結束時間），站在一樓的出口。
 * 回傳一句說明；主人沒有房子時回傳空字串。
 */
export function sendToMasterHome(state: GameState, report: Report): string {
  const home = syncMasterHome(state)
  if (!home) return ''
  // 在旅途上（或旅途的臨時地圖裡）被帶回去：旅途就此中斷。不然一直算在旅途中，之後再也不能出發
  const onRoad = !!state.road
  if (onRoad) {
    if (state.side && state.areas) delete state.areas[state.side.area]
    if (state.areas) delete state.areas.road
    delete state.road
    delete state.roadEvent
    delete state.side
    delete state.pendingMove
  }
  let hours = 0
  if (state.location !== home.location || onRoad) {
    const path = shortestPath(state.location, home.location)
    hours = path ? daysToHours((path.days[0] + path.days[1]) / 2) : 0
    state.location = home.location
    arrive(state)
  }
  report.time.end = addHours(report.time.end, hours)
  const at = entrance(home)
  placeAt(state, at.area, at.x, at.y)
  // 帶回家：許可作廢，要再出門得重新請求
  clearPermit(state)
  const days = Math.round((hours / 24) * 10) / 10
  return `被帶回${locationById(home.location).name}的「${home.name}」${hours ? `（路上約 ${days} 天）` : ''}。`
}

// ---- 出門 ----

/** 在主人的家裡，主人的許可還有效嗎（不在主人的家裡時不用問；masterHousePass 是舊存檔當天的同意） */
export function mayLeaveHouse(state: GameState): boolean {
  if (!isBound(state) || !atMasterHome(state)) return true
  return permitActive(state) || state.masterHousePass === state.time.day
}

export function houseRefusedToday(state: GameState): boolean {
  return state.masterHouseRefuse === state.time.day
}

/** 要走出主人家的大門時檢查 */
export function assertMayLeaveHouse(state: GameState) {
  if (mayLeaveHouse(state)) return
  const name = pcContract(state)!.masterName
  if (houseRefusedToday(state)) throw new Error(`${name}今天不准你出門。`)
  throw new Error(`要出門，先請求${name}同意（工具列的「契約」→「請求主人讓你出門」）。`)
}

export function leaveDc(state: GameState): number {
  const c = pcContract(state)!
  const l = rules().leave
  const aff = state.relationships?.[c.master]?.affinity ?? 0
  return l.base + c.obedience + strictPoints(state) - Math.floor(aff / l.affinity_step)
}

export function setupLeave(state: GameState) {
  if (!isBound(state) || !atMasterHome(state)) throw new Error('只有在主人的家裡才需要請求出門')
  if (mayLeaveHouse(state)) throw new Error('主人已經同意你出門了，期限還沒到')
  if (houseRefusedToday(state)) throw new Error('主人今天已經拒絕了，明天再問')
  const c = pcContract(state)!
  const strict = strictPoints(state)
  const days = allowedDays(state)
  return {
    attr: rules().leave.attr, dc: leaveDc(state), hours: rules().leave.hours, targetName: c.masterName,
    situational: strict ? [{ label: '嚴加看管', value: 0 }] : [],
    scene: `${currentMasterHome(state)?.name ?? '主人的家'}・請求出門${strict ? `（嚴加看管 ${strict} 點，DC 已提高）` : ''}`,
    outcomes: {
      critical: `主人爽快答應，${days} 天內可以自由出入（親密度 +1）`, success: `主人同意，${days} 天內可以自由出入`, partial: `主人勉強同意，只給 ${days / 2} 天`,
      fail: '主人不准，今天不能出門', fumble: '主人不准，還覺得你想逃（輕度懲罰）',
    } as Partial<Record<Degree, string>>,
  }
}

export function applyLeave(state: GameState, report: Report, degree: Degree): string {
  const c = pcContract(state)!
  if (degree === 'critical' || degree === 'success' || degree === 'partial') {
    const days = allowedDays(state) / (degree === 'partial' ? 2 : 1)
    grantPermit(state, days * 24, false)
    if (degree === 'critical') addAffinity(state, report, c.master, 1, '主人心情不錯')
    return degree === 'partial' ? `${c.masterName}勉強點了頭，只准你出門 ${days} 天。` : `${c.masterName}同意你出門，${days} 天內回來就好。`
  }
  state.masterHouseRefuse = state.time.day
  if (degree === 'fumble') return `${c.masterName}起了疑心。${punish(state, 'light', report)}`
  return `${c.masterName}不准你今天出門。`
}

/** 主人的家的一行說明（給 AI 與畫面）：在哪、離家期限 */
export function masterHomeSummary(state: GameState): string {
  const d = homeDeadline(state)
  const home = d?.home ?? currentMasterHome(state)
  if (!home) return ''
  const people = householdOf(state, home).map((r) => `${r.occupation ?? ''}${r.name}`)
  const where = `${pcContract(state)?.masterName ?? '主人'}的家在${locationById(home.location).name}${people.length ? `（家裡還有：${people.join('、')}）` : ''}`
  if (!d) return `${where}。`
  const left = d.hoursLeft / 24
  if (d.atHome) return d.permit
    ? `${where}，現在在家裡；主人准的出門期限還剩約 ${Math.round(left * 10) / 10} 天。`
    : `${where}，現在在家裡；出門要先請主人同意，同意後允許離家約 ${d.days} 天。`
  return left >= 0
    ? `${where}，允許離家約 ${d.days} 天，還剩約 ${Math.round(left * 10) / 10} 天。`
    : `${where}，已經離家超過期限約 ${Math.round(-left * 10) / 10} 天，主人隨時會要你回去。`
}

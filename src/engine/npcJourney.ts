// 固定 NPC 的可存檔跨地旅行；時間單位為遊戲的絕對日（可含小數）。
import { geography, type Route, type RouteMode } from './data'
import { daysToHours } from './travel'

export interface JourneyLeg {
  from: string
  to: string
  mode: RouteMode
  /** 資料天數區間上限按 daysToHours 換算後的實際經過日（24 小時為一天）。 */
  days: number
}
export interface NpcJourney {
  npcId: string
  origin: string
  destination: string
  destinationGate: string
  legs: JourneyLeg[]
  legIndex: number
  remainingDays: number
  lastDay: number
  status: 'travelling' | 'waiting_at_gate'
}
export type JourneyPosition =
  | { kind: 'road'; from: string; to: string; mode: RouteMode; remainingDays: number }
  | { kind: 'gate'; location: string; gate: string }
export interface JourneyMap {
  routes: readonly Route[]
  locations: readonly { id: string; type: string }[]
}

/** 是否可沿此邊往指定方向通行；由調用方處理船資、能力、開放條件等。 */
export type JourneyPassable = (route: Route, from: string, to: string) => boolean
const ordinaryRoad: JourneyPassable = (route) => route.mode === 'road'

/** 預設只走官道；地下城不作中轉。自訂策略須自行檢查特殊條件。 */
export function planNpcJourney(from: string, to: string, map: JourneyMap = geography, passable: JourneyPassable = ordinaryRoad): JourneyLeg[] | null {
  if (from === to) return null
  const places = new Map(map.locations.map((loc) => [loc.id, loc.type]))
  if (!places.has(from) || !places.has(to) || places.get(from) === 'dungeon' || places.get(to) === 'dungeon') return null
  const distances = new Map<string, number>([[from, 0]])
  const previous = new Map<string, JourneyLeg>()
  const queue: [string, number][] = [[from, 0]]
  while (queue.length) {
    queue.sort((a, b) => a[1] - b[1])
    const [node, distance] = queue.shift()!
    if (distance !== distances.get(node)) continue
    if (node === to) break
    if (node !== from && places.get(node) === 'dungeon') continue
    for (const route of map.routes) {
      const next = route.a === node ? route.b : route.b === node ? route.a : null
      const days = route.days
      if (!next || !places.has(next) || !days || !Number.isFinite(days[0]) || !Number.isFinite(days[1]) || days[0] < 0 || days[1] < days[0] || !passable(route, node, next)) continue
      const duration = daysToHours(days[1]) / 24
      const cost = distance + duration
      if (cost < (distances.get(next) ?? Infinity)) {
        distances.set(next, cost)
        previous.set(next, { from: node, to: next, mode: route.mode, days: duration })
        queue.push([next, cost])
      }
    }
  }
  if (!previous.has(to)) return null
  const legs: JourneyLeg[] = []
  for (let node = to; node !== from;) {
    const leg = previous.get(node)!
    legs.unshift(leg)
    node = leg.from
  }
  return legs
}

/** 城門資料是調用方提供的聲明，非位置證明：調用方必須先驗證 NPC 真正到達該門，並確認目的地門存在。無路返回 null，不改動任何人口。 */
export function startNpcJourney(options: {
  npcId: string
  origin: string
  destination: string
  atGate: { location: string; gate: string }
  destinationGate: string
  day: number
}, map: JourneyMap = geography, passable: JourneyPassable = ordinaryRoad): NpcJourney | null {
  const { npcId, origin, destination, atGate, destinationGate, day } = options
  if (!npcId || !atGate?.gate || atGate.location !== origin || !destinationGate || !Number.isFinite(day)) return null
  const legs = planNpcJourney(origin, destination, map, passable)
  if (!legs?.length) return null
  return { npcId, origin, destination, destinationGate, legs, legIndex: 0, remainingDays: legs[0]!.days, lastDay: day, status: 'travelling' }
}

/** 返回新狀態，跨越多段路且拒絕時間倒退；目的地只進入城門等待狀態。 */
export function advanceNpcJourney(journey: NpcJourney, day: number): NpcJourney {
  if (!Number.isFinite(day) || day < journey.lastDay) throw new RangeError('Journey time cannot move backwards or be non-finite')
  const result = { ...journey }
  let elapsed = day - journey.lastDay
  result.lastDay = day
  if (result.status === 'waiting_at_gate') return result
  while (elapsed >= result.remainingDays) {
    elapsed -= result.remainingDays
    result.legIndex++
    if (result.legIndex === result.legs.length) {
      result.status = 'waiting_at_gate'
      result.remainingDays = 0
      return result
    }
    result.remainingDays = result.legs[result.legIndex]!.days
  }
  result.remainingDays -= elapsed
  return result
}

/** 旅行者只佔一種位置；到達後仍需調用方明確接入城市模擬。 */
export function npcJourneyPosition(journey: NpcJourney): JourneyPosition {
  if (journey.status === 'waiting_at_gate') return { kind: 'gate', location: journey.destination, gate: journey.destinationGate }
  const leg = journey.legs[journey.legIndex]!
  return { kind: 'road', from: leg.from, to: leg.to, mode: leg.mode, remainingDays: journey.remainingDays }
}

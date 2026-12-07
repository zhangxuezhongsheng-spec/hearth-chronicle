// 可序列化的 NPC 跨区域步行核心。调用方负责保存状态、选择日程目标和安排模拟时间。
// 仅自动使用 Cell.link；城门、楼梯等非 link 连接须由调用方提供显式边。
import { cellAt, walkable, type Area } from './grid'
import { findSmoothPath, hasClearLine, isPointWalkable, type Vec2 } from './freeMove'

export interface NpcTransitPosition extends Vec2 { area: string }
export interface NpcTransitEdge {
  from: NpcTransitPosition // 两端均为格心坐标
  to: NpcTransitPosition
}
export interface NpcTransitState {
  position: NpcTransitPosition
  targetArea: string
  status: 'moving' | 'arrived' | 'blocked'
}
export interface NpcTransitGraph {
  byKey: Map<string, Area>
  edges: NpcTransitEdge[]
  edgesByArea: Map<string, NpcTransitEdge[]>
  reverseAdj: Map<string, Set<string>>
  components: Map<string, Uint16Array>
}

const center = (x: number, y: number): Vec2 => ({ x: x + 0.5, y: y + 0.5 })
const same = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-7
const cellCenter = (p: Vec2) => same(p, center(Math.floor(p.x), Math.floor(p.y)))

function computeComponents(area: Area): Uint16Array {
  const w = area.width
  const h = area.height
  const total = w * h
  const comp = new Uint16Array(total)
  const queue = new Int32Array(total)
  const cells = area.cells
  let nextId = 1
  for (let i = 0; i < total; i++) {
    if (comp[i] !== 0 || !walkable(cells[i])) continue
    const id = nextId++
    comp[i] = id
    let head = 0
    let tail = 0
    queue[tail++] = i
    while (head < tail) {
      const cur = queue[head++]!
      const cx = cur % w
      const cy = (cur - cx) / w
      if (cx > 0) { const n = cur - 1; if (comp[n] === 0 && walkable(cells[n])) { comp[n] = id; queue[tail++] = n } }
      if (cx + 1 < w) { const n = cur + 1; if (comp[n] === 0 && walkable(cells[n])) { comp[n] = id; queue[tail++] = n } }
      if (cy > 0) { const n = cur - w; if (comp[n] === 0 && walkable(cells[n])) { comp[n] = id; queue[tail++] = n } }
      if (cy + 1 < h) { const n = cur + w; if (comp[n] === 0 && walkable(cells[n])) { comp[n] = id; queue[tail++] = n } }
    }
  }
  return comp
}

/** 从现有地图读取有向连接；调用方提供的附加边用于非 link 的出入口。 */
export function npcTransitEdges(areas: readonly Area[], extra: readonly NpcTransitEdge[] = []): NpcTransitEdge[] {
  const byKey = new Map(areas.map(a => [a.key, a]))
  const edges: NpcTransitEdge[] = []
  for (const area of areas) {
    for (let i = 0; i < area.cells.length; i++) {
      const cell = area.cells[i]!
      if (cell.kind !== 'link' || !cell.link) continue
      const to = center(cell.link.x, cell.link.y)
      edges.push({ from: { area: area.key, ...center(i % area.width, Math.floor(i / area.width)) }, to: { area: cell.link.area, ...to } })
    }
  }
  // 显式边也必须指向现存、可走的门格；不自动生成反向边。
  return [...edges, ...extra].filter(edge => {
    const from = byKey.get(edge.from.area)
    const to = byKey.get(edge.to.area)
    return !!from && !!to && cellCenter(edge.from) && cellCenter(edge.to)
      && isPointWalkable(from, edge.from.x, edge.from.y)
      && isPointWalkable(to, edge.to.x, edge.to.y)
      && !!cellAt(from, Math.floor(edge.from.x), Math.floor(edge.from.y))
  })
}

/** 预建单次时钟同步内复用的门拓扑图与区域连通分量（O(1) 判定同区可达）。 */
export function createNpcTransitGraph(areas: readonly Area[], extra: readonly NpcTransitEdge[] = []): NpcTransitGraph {
  const byKey = new Map(areas.map(a => [a.key, a]))
  const edges = npcTransitEdges(areas, extra)
  const edgesByArea = new Map<string, NpcTransitEdge[]>()
  const reverseAdj = new Map<string, Set<string>>()
  const components = new Map<string, Uint16Array>()
  for (const area of areas) components.set(area.key, computeComponents(area))
  for (const edge of edges) {
    let list = edgesByArea.get(edge.from.area)
    if (!list) edgesByArea.set(edge.from.area, list = [])
    list.push(edge)
    let rev = reverseAdj.get(edge.to.area)
    if (!rev) reverseAdj.set(edge.to.area, rev = new Set())
    rev.add(edge.from.area)
  }
  return { byKey, edges, edgesByArea, reverseAdj, components }
}

function areaDistancesTo(targetArea: string, reverseAdj: Map<string, Set<string>>): Map<string, number> {
  const dist = new Map<string, number>([[targetArea, 0]])
  const queue = [targetArea]
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]!
    const nextDist = dist.get(cur)! + 1
    for (const prev of reverseAdj.get(cur) ?? []) {
      if (!dist.has(prev)) {
        dist.set(prev, nextDist)
        queue.push(prev)
      }
    }
  }
  return dist
}

/** 返回从当前位置到目标区域的下一道可达门；逐门搜索，避免只按区域图选中墙后门。 */
export function planNpcTransit(
  position: NpcTransitPosition,
  targetArea: string,
  areasOrGraph: readonly Area[] | NpcTransitGraph,
  extra: readonly NpcTransitEdge[] = [],
): NpcTransitEdge[] | null {
  if (position.area === targetArea) return []
  const graph = Array.isArray(areasOrGraph) ? createNpcTransitGraph(areasOrGraph, extra) : areasOrGraph as NpcTransitGraph
  const dist = areaDistancesTo(targetArea, graph.reverseAdj)
  if (!dist.has(position.area)) return null
  const queue: { pos: NpcTransitPosition; route: NpcTransitEdge[] }[] = [{ pos: position, route: [] }]
  const visited = new Set<string>()
  for (let i = 0; i < queue.length; i++) {
    const { pos, route } = queue[i]!
    const area = graph.byKey.get(pos.area)
    if (!area || !isPointWalkable(area, pos.x, pos.y)) continue
    const comp = graph.components.get(pos.area)!
    const startComp = comp[Math.floor(pos.y) * area.width + Math.floor(pos.x)]!
    if (startComp === 0) continue
    const candidates = (graph.edgesByArea.get(pos.area) ?? [])
      .filter((edge) => dist.has(edge.to.area))
      .sort((a, b) => (dist.get(a.to.area) ?? Infinity) - (dist.get(b.to.area) ?? Infinity))
    for (const edge of candidates) {
      const key = `${edge.from.area}:${edge.from.x},${edge.from.y}>${edge.to.area}:${edge.to.x},${edge.to.y}`
      if (visited.has(key)) continue
      const edgeComp = comp[Math.floor(edge.from.y) * area.width + Math.floor(edge.from.x)]!
      if (edgeComp !== startComp) continue
      visited.add(key)
      const next = [...route, edge]
      if (edge.to.area === targetArea) return next
      queue.push({ pos: edge.to, route: next })
    }
  }
  return null
}

/** 按调用方提供的距离预算推进；只有到达门格中心并仍存在有效连接才可过门。无路时保持原位。 */
export function advanceNpcTransit(state: NpcTransitState, distance: number, areas: readonly Area[], extra: readonly NpcTransitEdge[] = []): NpcTransitState {
  let pos = { ...state.position }
  let remaining = Number.isFinite(distance) ? Math.max(0, distance) : 0
  const byKey = new Map(areas.map(a => [a.key, a]))
  // 每次跨门后重新规划，防止拓扑变更；有限循环也防止零距离连接循环。
  const maxCrossings = npcTransitEdges(areas, extra).length + 1
  let crossings = 0
  while (pos.area !== state.targetArea) {
    const route = planNpcTransit(pos, state.targetArea, areas, extra)
    if (!route?.length) return { ...state, position: pos, status: 'blocked' }
    const edge = route[0]!
    const area = byKey.get(pos.area)!
    const path = findSmoothPath(area, pos, edge.from, { allowGoalSnap: false })
    if (!path) return { ...state, position: pos, status: 'blocked' }
    // findSmoothPath 把小于 0.08 格视为已抵达；跨门仍必须用预算走到格心。
    const points = path.length || same(pos, edge.from) ? path : [edge.from]
    for (const point of points) {
      const d = Math.hypot(point.x - pos.x, point.y - pos.y)
      if (d > remaining) {
        if (remaining > 0) pos = { area: pos.area, x: pos.x + (point.x - pos.x) * remaining / d, y: pos.y + (point.y - pos.y) * remaining / d }
        return { ...state, position: pos, status: 'moving' }
      }
      remaining -= d
      pos = { area: pos.area, ...point }
    }
    if (!same(pos, edge.from)) return { ...state, position: pos, status: 'blocked' }
    pos = { ...edge.to }
    if (++crossings > maxCrossings) return { ...state, position: pos, status: 'blocked' }
  }
  return { ...state, position: pos, status: 'arrived' }
}

// NPC 實際位置與遊戲時鐘的可序列化控制器。呼叫者負責目標、地圖載入及日程切換。
import { cellAt, walkable, type Area } from './grid'
import { findSmoothPath, hasClearLine, isPointWalkable, type Vec2 } from './freeMove'
import { createNpcTransitGraph, npcTransitEdges, planNpcTransit, type NpcTransitEdge, type NpcTransitGraph, type NpcTransitPosition } from './npcTransit'

interface MovementPathCache {
  position: NpcTransitPosition
  target: NpcTransitPosition
  /** Exact collision bitmap, not a hash: changes cannot collide. */
  collision: string
  points: Vec2[]
  edge?: NpcTransitEdge
}
export interface NpcMovementState {
  position: NpcTransitPosition
  target: NpcTransitPosition
  status: 'moving' | 'arrived' | 'blocked'
  updatedAt: number
  /** Optional schedule slot signature to skip redundant re-evaluation between boundaries. */
  scheduleKey?: string
  /** Optional disposable optimization; old saves without it remain valid. */
  pathCache?: MovementPathCache
}
export interface NpcMovementContext {
  graph: NpcTransitGraph
  signatures: Map<string, string>
  walkablePoints: Map<string, NpcTransitPosition[]>
  walkablePointKeys: Map<string, Set<number>>
  extra: readonly NpcTransitEdge[]
  pathMemo: Map<string, Vec2[] | null>
}

const same = (a: NpcTransitPosition, b: NpcTransitPosition) => a.area === b.area && Math.hypot(a.x - b.x, a.y - b.y) < 1e-7
const sameEdge = (a: NpcTransitEdge, b: NpcTransitEdge) => same(a.from, b.from) && same(a.to, b.to)
const collisionSignature = (area: Area): string => {
  const cells = area.cells
  const n = cells.length
  const chars = new Array<string>(n)
  for (let i = 0; i < n; i++) chars[i] = walkable(cells[i]!) ? '1' : '0'
  return `${area.width},${area.height}:${chars.join('')}`
}
const verifiedCaches = new WeakSet<MovementPathCache>()

let cachedContextKey = ''
let cachedContextVal: NpcMovementContext | null = null
let cachedAreasSnap: { area: Area; key: string; width: number; height: number; bits: Uint8Array }[] = []
let cachedExtraSnap: readonly NpcTransitEdge[] = []

function sameExtraEdges(a: readonly NpcTransitEdge[], b: readonly NpcTransitEdge[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (!sameEdge(a[i]!, b[i]!)) return false
  }
  return true
}

function fastContextUnchanged(areas: readonly Area[], extra: readonly NpcTransitEdge[]): boolean {
  if (!cachedContextVal || cachedAreasSnap.length !== areas.length || !sameExtraEdges(cachedExtraSnap, extra)) return false
  for (let i = 0; i < areas.length; i++) {
    const area = areas[i]!
    const snap = cachedAreasSnap[i]!
    if (snap.key !== area.key || snap.width !== area.width || snap.height !== area.height) return false
    const cells = area.cells
    const bits = snap.bits
    if (cells.length !== bits.length) return false
    for (let j = 0; j < cells.length; j++) {
      if ((walkable(cells[j]!) ? 1 : 0) !== bits[j]) return false
    }
  }
  return true
}

/** 預建單次時鐘同步共用的地圖上下文：以無分配位圖比對與精確碰撞簽章快取，牆體或門未變時近零開銷重用拓撲與可走格。 */
export function createNpcMovementContext(areas: readonly Area[], extra: readonly NpcTransitEdge[] = []): NpcMovementContext {
  // 熱路徑：99% 步行跨格時地圖牆體與門未變，純 Uint8Array 掃描零陣列／零大字串分配
  if (fastContextUnchanged(areas, extra)) {
    let sameAreas = cachedContextVal!.graph.byKey.size === areas.length
    if (sameAreas) {
      for (let i = 0; i < areas.length; i++) {
        if (cachedAreasSnap[i]!.area !== areas[i]) { sameAreas = false; break }
      }
    }
    if (sameAreas) return cachedContextVal!
    const nextByKey = new Map<string, Area>()
    for (let i = 0; i < areas.length; i++) {
      const a = areas[i]!
      nextByKey.set(a.key, a)
      cachedAreasSnap[i]!.area = a
    }
    cachedContextVal = {
      ...cachedContextVal!,
      graph: { ...cachedContextVal!.graph, byKey: nextByKey },
      extra,
    }
    return cachedContextVal
  }

  const signatures = new Map<string, string>()
  let key = ''
  const nextSnap: typeof cachedAreasSnap = []
  for (const area of areas) {
    const cells = area.cells
    const n = cells.length
    const bits = new Uint8Array(n)
    const chars = new Array<string>(n)
    for (let i = 0; i < n; i++) {
      const w = walkable(cells[i]!)
      bits[i] = w ? 1 : 0
      chars[i] = w ? '1' : '0'
    }
    const sig = `${area.width},${area.height}:${chars.join('')}`
    signatures.set(area.key, sig)
    key += `${area.key}=${sig};`
    nextSnap.push({ area, key: area.key, width: area.width, height: area.height, bits })
  }
  if (extra.length) {
    key += '|'
    for (const e of extra) {
      key += `${e.from.area}:${e.from.x},${e.from.y}>${e.to.area}:${e.to.x},${e.to.y};`
    }
  }
  if (cachedContextVal && cachedContextKey === key) {
    cachedAreasSnap = nextSnap
    cachedExtraSnap = extra
    const nextByKey = new Map<string, Area>()
    for (const area of areas) nextByKey.set(area.key, area)
    cachedContextVal = {
      ...cachedContextVal,
      graph: { ...cachedContextVal.graph, byKey: nextByKey },
      extra,
    }
    return cachedContextVal
  }
  const graph = createNpcTransitGraph(areas, extra)
  const doorCompsByArea = new Map<string, Set<number>>()
  for (const edge of graph.edges) {
    const addComp = (pos: NpcTransitPosition) => {
      const a = graph.byKey.get(pos.area)
      const comp = graph.components.get(pos.area)
      if (!a || !comp) return
      const cid = comp[Math.floor(pos.y) * a.width + Math.floor(pos.x)]!
      if (!cid) return
      let set = doorCompsByArea.get(pos.area)
      if (!set) doorCompsByArea.set(pos.area, set = new Set())
      set.add(cid)
    }
    addComp(edge.from)
    addComp(edge.to)
  }
  const walkablePoints = new Map<string, NpcTransitPosition[]>()
  const walkablePointKeys = new Map<string, Set<number>>()
  for (const area of areas) {
    const comp = graph.components.get(area.key)
    const allowedComps = doorCompsByArea.get(area.key)
    const pts: NpcTransitPosition[] = []
    const keys = new Set<number>()
    for (let i = 0; i < area.cells.length; i++) {
      if (allowedComps && comp && !allowedComps.has(comp[i]!)) continue
      const x = i % area.width + 0.5
      const y = Math.floor(i / area.width) + 0.5
      if (isPointWalkable(area, x, y)) {
        pts.push({ area: area.key, x, y })
        keys.add(i)
      }
    }
    walkablePoints.set(area.key, pts)
    walkablePointKeys.set(area.key, keys)
  }
  const ctx: NpcMovementContext = { graph, signatures, walkablePoints, walkablePointKeys, extra, pathMemo: new Map() }
  cachedContextKey = key
  cachedContextVal = ctx
  cachedAreasSnap = nextSnap
  cachedExtraSnap = extra
  return ctx
}

function validEdge(edge: NpcTransitEdge, byKey: Map<string, Area>, extra: readonly NpcTransitEdge[]): boolean {
  if (!edge?.from || !edge.to || !Number.isFinite(edge.from.x) || !Number.isFinite(edge.from.y) || !Number.isFinite(edge.to.x) || !Number.isFinite(edge.to.y)
    || edge.from.x !== Math.floor(edge.from.x) + 0.5 || edge.from.y !== Math.floor(edge.from.y) + 0.5
    || edge.to.x !== Math.floor(edge.to.x) + 0.5 || edge.to.y !== Math.floor(edge.to.y) + 0.5) return false
  const area = byKey.get(edge.from.area)
  const target = byKey.get(edge.to.area)
  if (!area || !target || !isPointWalkable(area, edge.from.x, edge.from.y) || !isPointWalkable(target, edge.to.x, edge.to.y)) return false
  const cell = cellAt(area, Math.floor(edge.from.x), Math.floor(edge.from.y))
  const link = cell?.kind === 'link' && cell.link
  const original = !!link && link.area === edge.to.area && link.x + 0.5 === edge.to.x && link.y + 0.5 === edge.to.y
  return original || extra.some(candidate => sameEdge(candidate, edge))
}

/** 僅在首次遷移舊存檔時使用可信的實際位置，不要每次依日程重置。 */
export function createNpcMovement(position: NpcTransitPosition, now: number): NpcMovementState {
  if (!Number.isFinite(now)) throw new Error('NPC movement time must be finite')
  return { position: { ...position }, target: { ...position }, status: 'arrived', updatedAt: now }
}

/** 先以舊目標結算到切換時刻，再呼叫本函數設定新目標。 */
export function setNpcMovementTarget(state: NpcMovementState, target: NpcTransitPosition): NpcMovementState {
  if (same(state.target, target)) return { ...state, target: { ...target }, status: same(state.position, target) ? 'arrived' : 'moving' }
  const { pathCache: _discarded, ...rest } = state
  return { ...rest, target: { ...target }, status: same(state.position, target) ? 'arrived' : 'moving' }
}

/**
 * 推進到絕對遊戲分鐘；速度為每遊戲分鐘格數。同一時刻重複呼叫不會重複移動。
 * 換日程時應在每個邊界分段呼叫；地圖、門、目標或實際位置變化會使路徑失效。
 * 緩存僅保存當前區域的下一段，跨門後重新規劃；並非權威位置，可安全丟棄。
 */
export function advanceNpcMovement(
  state: NpcMovementState,
  now: number,
  speed: number,
  areas: readonly Area[],
  extra: readonly NpcTransitEdge[] = [],
  context?: NpcMovementContext,
): NpcMovementState {
  if (!Number.isFinite(now) || now <= state.updatedAt) return state
  const result: NpcMovementState = { ...state, position: { ...state.position }, target: { ...state.target }, updatedAt: now }
  if (!Number.isFinite(speed) || speed < 0) { delete result.pathCache; return { ...result, status: 'blocked' } }
  let remaining = (now - state.updatedAt) * speed
  if (!Number.isFinite(remaining)) { delete result.pathCache; return { ...result, status: 'blocked' } }
  const byKey = context ? context.graph.byKey : new Map(areas.map(a => [a.key, a]))
  const extraEdges = context ? context.extra : extra
  let crossings = 0
  let maxCrossings: number | undefined = context ? context.graph.edges.length : undefined
  while (true) {
    const pos = result.position
    const area = byKey.get(pos.area)
    if (!area || !isPointWalkable(area, pos.x, pos.y)) { delete result.pathCache; return { ...result, status: 'blocked' } }
    if (same(pos, result.target)) { delete result.pathCache; return { ...result, status: 'arrived' } }
    const signature = context?.signatures.get(area.key) ?? collisionSignature(area)
    let cache = result.pathCache
    let validCache = !!(cache && cache.position && cache.target && Array.isArray(cache.points)
      && same(cache.position, pos) && same(cache.target, result.target) && cache.collision === signature
      && (cache.edge ? validEdge(cache.edge, byKey, extraEdges) && cache.edge.from.area === pos.area : pos.area === result.target.area)
      && cache.points.length > 0)
    if (validCache && !verifiedCaches.has(cache!)) {
      const pts = cache!.points
      const last = pts[pts.length - 1]!
      const goalPt = cache!.edge ? cache!.edge.from : result.target
      validCache = pts.every((point, i) => point && Number.isFinite(point.x) && Number.isFinite(point.y) && hasClearLine(area, i ? pts[i - 1]! : pos, point))
        && Math.hypot(last.x - goalPt.x, last.y - goalPt.y) < 1e-7
      if (validCache) verifiedCaches.add(cache!)
    }
    if (!validCache) {
      delete result.pathCache
      const route = pos.area === result.target.area
        ? []
        : planNpcTransit(pos, result.target.area, context ? context.graph : areas, extraEdges)
      if (!route) return { ...result, status: 'blocked' }
      const edge = route[0]
      const goal = edge?.from ?? result.target
      if (!isPointWalkable(area, goal.x, goal.y)) return { ...result, status: 'blocked' }
      let points: Vec2[]
      if (hasClearLine(area, pos, goal)) {
        points = [{ x: goal.x, y: goal.y }]
      } else {
        const memoKey = context && pos.x === Math.floor(pos.x) + 0.5 && pos.y === Math.floor(pos.y) + 0.5
          && goal.x === Math.floor(goal.x) + 0.5 && goal.y === Math.floor(goal.y) + 0.5
          ? `${area.key}:${pos.x},${pos.y}>${goal.x},${goal.y}` : undefined
        let path: Vec2[] | null | undefined = memoKey ? context!.pathMemo.get(memoKey) : undefined
        if (path === undefined) {
          path = findSmoothPath(area, pos, goal, { allowGoalSnap: false })
          if (memoKey) context!.pathMemo.set(memoKey, path)
        }
        if (!path) return { ...result, status: 'blocked' }
        points = path.length ? [...path] : [{ x: goal.x, y: goal.y }]
        const last = points[points.length - 1]!
        if (Math.hypot(last.x - goal.x, last.y - goal.y) > 1e-7) {
          if (!hasClearLine(area, last, goal)) return { ...result, status: 'blocked' }
          points.push({ x: goal.x, y: goal.y })
        } else if (path.length === 0 && !hasClearLine(area, pos, goal)) {
          return { ...result, status: 'blocked' }
        }
      }
      cache = { position: { ...pos }, target: { ...result.target }, collision: signature, points, ...(edge ? { edge } : {}) }
      verifiedCaches.add(cache)
    }
    const edge = cache!.edge
    const pts = cache!.points
    let ptIdx = 0
    while (ptIdx < pts.length) {
      const point = pts[ptIdx]!
      const d = Math.hypot(point.x - result.position.x, point.y - result.position.y)
      if (d > remaining) {
        if (remaining > 0) result.position = { area: pos.area, x: result.position.x + (point.x - result.position.x) * remaining / d, y: result.position.y + (point.y - result.position.y) * remaining / d }
        const nextCache: MovementPathCache = { ...cache!, position: { ...result.position }, points: pts.slice(ptIdx) }
        verifiedCaches.add(nextCache)
        result.pathCache = nextCache
        return { ...result, status: 'moving' }
      }
      remaining -= d
      result.position = { area: pos.area, x: point.x, y: point.y }
      ptIdx++
    }
    delete result.pathCache
    if (!edge) return { ...result, status: 'arrived' }
    // No crossing until actually at the source, and only while the edge still exists.
    if (!same(result.position, edge.from) || !validEdge(edge, byKey, extraEdges)) return { ...result, status: 'blocked' }
    if (maxCrossings === undefined) maxCrossings = npcTransitEdges(areas, extraEdges).length
    if (++crossings > maxCrossings) return { ...result, status: 'blocked' }
    result.position = { ...edge.to }
  }
}

// NPC 實際位置與遊戲時鐘的可序列化控制器。呼叫者負責目標、地圖載入及日程切換。
import { contentRevision, specialKey, specialMaps } from './data'
import { cellAt, gridLayoutRevision, walkable, type Area } from './grid'
import { findSmoothPath, hasClearLine, isPointWalkable, nearestWalkablePoint, type Vec2 } from './freeMove'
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

interface WatchedCellSnap {
  idx: number
  walk: 0 | 1
  kind: string
  doorKind: string | undefined
  linkArea: string | undefined
  linkX: number | undefined
  linkY: number | undefined
}

interface SampleCellSnap {
  idx: number
  walk: 0 | 1
  kind: string
}

interface AreaContextSnap {
  area: Area
  cells: Area['cells']
  key: string
  location: string
  kind: Area['kind']
  width: number
  height: number
  len: number
  day: number | undefined
  rev: number
  watchCells: WatchedCellSnap[]
  samples: SampleCellSnap[]
  /** 針對玩家自宅、測試地圖與小型區塊（<= 256 格）保留完整位圖比對；大型聚落／固定近郊區塊走確定性結構指紋＋門點查驗，跨 clearAreas() 仍可 O(1) 命中 */
  bits: Uint8Array | null
}

interface CachedCityContext {
  groupKey: string
  fullCollisionKey: string
  rev: number
  ctx: NpcMovementContext
  snapsByKey: Map<string, AreaContextSnap>
  extra: readonly NpcTransitEdge[]
}

const CITY_CONTEXT_LRU_LIMIT = 8
const PATH_MEMO_LIMIT = 4096
const cityContextLru = new Map<string, CachedCityContext>()

const DYNAMIC_OVERLAY_KINDS = new Set<string>([
  'quest', 'chest', 'encounter', 'elite', 'resource', 'trap',
])
const isDynamicOverlayKind = (k: string): boolean => DYNAMIC_OVERLAY_KINDS.has(k) || k.startsWith('lm_')
const isWatchedGateOrLotKind = (k: string): boolean =>
  k === 'link' || k === 'lot' || k === 'manor' || k === 'gate' || k === 'exit'

function getLruCityContext(groupKey: string): CachedCityContext | undefined {
  const entry = cityContextLru.get(groupKey)
  if (!entry) return undefined
  cityContextLru.delete(groupKey)
  cityContextLru.set(groupKey, entry)
  return entry
}

function setLruCityContext(groupKey: string, entry: CachedCityContext): void {
  if (cityContextLru.has(groupKey)) {
    cityContextLru.delete(groupKey)
  } else if (cityContextLru.size >= CITY_CONTEXT_LRU_LIMIT) {
    const oldestKey = cityContextLru.keys().next().value
    if (oldestKey !== undefined) cityContextLru.delete(oldestKey)
  }
  cityContextLru.set(groupKey, entry)
}

function buildContextGroupKey(areas: readonly Area[], extra: readonly NpcTransitEdge[]): string {
  const n = areas.length
  let sorted = true
  for (let i = 1; i < n; i++) {
    if (areas[i - 1]!.key > areas[i]!.key) { sorted = false; break }
  }
  let key = ''
  if (sorted) {
    for (let i = 0; i < n; i++) key += `${areas[i]!.key};`
  } else {
    const keys = new Array<string>(n)
    for (let i = 0; i < n; i++) keys[i] = areas[i]!.key
    keys.sort()
    for (let i = 0; i < n; i++) key += `${keys[i]!};`
  }
  if (extra.length) {
    key += '|'
    for (let i = 0; i < extra.length; i++) {
      const e = extra[i]!
      key += `${e.from.area}:${e.from.x},${e.from.y}>${e.to.area}:${e.to.x},${e.to.y};`
    }
  }
  return key
}

let specialEndpointsRev = -1
let specialEndpointsByArea = new Map<string, { x: number; y: number }[]>()
const EMPTY_COORDS: readonly { x: number; y: number }[] = []

function getSpecialEndpointCoords(areaKey: string): readonly { x: number; y: number }[] {
  const rev = contentRevision()
  if (specialEndpointsRev !== rev) {
    specialEndpointsRev = rev
    specialEndpointsByArea = new Map()
    const push = (k: string, x: number, y: number) => {
      let arr = specialEndpointsByArea.get(k)
      if (!arr) specialEndpointsByArea.set(k, (arr = []))
      arr.push({ x, y })
    }
    for (const def of Object.values(specialMaps)) {
      const selfKey = specialKey(def.id)
      for (const c of def.connections ?? []) {
        push(selfKey, c.at.x, c.at.y)
        push(c.to.area, c.to.x, c.to.y)
      }
    }
  }
  return specialEndpointsByArea.get(areaKey) ?? EMPTY_COORDS
}

function buildAreaContextSnap(area: Area, bits: Uint8Array, rev: number): AreaContextSnap {
  const cells = area.cells
  const n = cells.length
  const watchIdxSet = new Set<number>()
  for (let i = 0; i < n; i++) {
    if (isWatchedGateOrLotKind(cells[i]!.kind)) watchIdxSet.add(i)
  }
  const epCoords = getSpecialEndpointCoords(area.key)
  for (let i = 0; i < epCoords.length; i++) {
    const e = epCoords[i]!
    if (e.x >= 0 && e.y >= 0 && e.x < area.width && e.y < area.height) {
      watchIdxSet.add(e.y * area.width + e.x)
    }
  }
  const watchCells: WatchedCellSnap[] = []
  for (const idx of watchIdxSet) {
    const c = cells[idx]
    if (!c) continue
    watchCells.push({
      idx,
      walk: bits[idx] ? 1 : 0,
      kind: c.kind,
      doorKind: c.doorKind,
      linkArea: c.link?.area,
      linkX: c.link?.x,
      linkY: c.link?.y,
    })
  }
  // 挑選最多 8 個穩定結構地格作為跨 clearAreas() 的確定性佈局指紋（優先選牆體／建築等不可走結構格，避開動態覆蓋的寶箱／任務／地標／刷怪點）
  const samples: SampleCellSnap[] = []
  if (n > 0) {
    const step = Math.max(1, Math.floor(n / 8))
    for (let base = 0; base < n && samples.length < 8; base += step) {
      const limit = Math.min(n, base + step)
      let pickedIdx = -1
      for (let idx = base; idx < limit; idx++) {
        if (watchIdxSet.has(idx)) continue
        if (!bits[idx]) {
          pickedIdx = idx
          break
        }
      }
      if (pickedIdx < 0) {
        for (let idx = base; idx < limit; idx++) {
          if (watchIdxSet.has(idx)) continue
          const k = cells[idx]!.kind
          if (isDynamicOverlayKind(k)) continue
          pickedIdx = idx
          break
        }
      }
      if (pickedIdx >= 0) {
        samples.push({
          idx: pickedIdx,
          walk: bits[pickedIdx] ? 1 : 0,
          kind: cells[pickedIdx]!.kind,
        })
      }
    }
  }
  const keepBits =
    area.kind === 'home'
    || area.location === 'test'
    || n <= 256
    || (area.kind !== 'settlement' && area.kind !== 'wild')
  return {
    area,
    cells,
    key: area.key,
    location: area.location,
    kind: area.kind,
    width: area.width,
    height: area.height,
    len: n,
    day: area.day,
    rev,
    watchCells,
    samples,
    bits: keepBits ? bits : null,
  }
}

function sameExtraEdges(a: readonly NpcTransitEdge[], b: readonly NpcTransitEdge[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (!sameEdge(a[i]!, b[i]!)) return false
  }
  return true
}

function isCityContextUnchanged(
  entry: CachedCityContext,
  areas: readonly Area[],
  extra: readonly NpcTransitEdge[],
  rev: number,
): boolean {
  if (entry.rev !== rev || entry.snapsByKey.size !== areas.length || !sameExtraEdges(entry.extra, extra)) return false
  for (let i = 0; i < areas.length; i++) {
    const area = areas[i]!
    const snap = entry.snapsByKey.get(area.key)
    if (!snap) return false
    const cells = area.cells
    if (
      snap.rev !== rev
      || snap.key !== area.key
      || snap.location !== area.location
      || snap.kind !== area.kind
      || snap.width !== area.width
      || snap.height !== area.height
      || snap.len !== cells.length
      || (snap.kind !== 'settlement' && snap.kind !== 'wild' && snap.day !== area.day)
    ) return false

    if (snap.bits) {
      const bits = snap.bits
      for (let j = 0; j < bits.length; j++) {
        if ((walkable(cells[j]!) ? 1 : 0) !== bits[j]) return false
      }
    } else {
      if (!snap.samples.length) return false
      const samples = snap.samples
      for (let j = 0; j < samples.length; j++) {
        const s = samples[j]!
        const c = cells[s.idx]
        if (!c) return false
        const w: 0 | 1 = walkable(c) ? 1 : 0
        if (w !== s.walk) return false
        if (c.kind !== s.kind && !(w === 1 && (isDynamicOverlayKind(c.kind) || isDynamicOverlayKind(s.kind)))) {
          return false
        }
      }
    }

    const watch = snap.watchCells
    for (let j = 0; j < watch.length; j++) {
      const w = watch[j]!
      const c = cells[w.idx]
      if (!c) return false
      if ((walkable(c) ? 1 : 0) !== w.walk) return false
      if (isWatchedGateOrLotKind(w.kind) || isWatchedGateOrLotKind(c.kind)) {
        if (c.kind !== w.kind || c.doorKind !== w.doorKind) return false
        if (c.link?.area !== w.linkArea || c.link?.x !== w.linkX || c.link?.y !== w.linkY) return false
      }
    }
  }
  return true
}

/** 預建時鐘同步共用的地圖上下文：8 城 LRU＋確定性結構指紋＋門／空地監控，跨城快行與 clearAreas() 返回時近零開銷重用拓撲與可走格。 */
export function createNpcMovementContext(areas: readonly Area[], extra: readonly NpcTransitEdge[] = []): NpcMovementContext {
  const rev = gridLayoutRevision()
  const groupKey = buildContextGroupKey(areas, extra)
  const hit = getLruCityContext(groupKey)

  // 熱路徑：時鐘跳動或跨城返回已造訪聚落時，牆體與門未變則 O(1) 零全圖掃描直接重用拓撲與尋路快取
  if (hit && isCityContextUnchanged(hit, areas, extra, rev)) {
    let sameAreas = hit.ctx.graph.byKey.size === areas.length
    if (sameAreas) {
      for (let i = 0; i < areas.length; i++) {
        const a = areas[i]!
        if (hit.ctx.graph.byKey.get(a.key) !== a) { sameAreas = false; break }
      }
    }
    if (sameAreas && hit.ctx.extra === extra) return hit.ctx
    const nextByKey = new Map<string, Area>()
    for (let i = 0; i < areas.length; i++) {
      const a = areas[i]!
      nextByKey.set(a.key, a)
      const snap = hit.snapsByKey.get(a.key)
      if (snap) {
        snap.area = a
        snap.cells = a.cells
        snap.day = a.day
      }
    }
    hit.extra = extra
    hit.ctx = {
      ...hit.ctx,
      graph: { ...hit.ctx.graph, byKey: nextByKey },
      extra,
    }
    return hit.ctx
  }

  const signatures = new Map<string, string>()
  const sigParts: string[] = []
  const nextSnapsByKey = new Map<string, AreaContextSnap>()
  for (const area of areas) {
    const cells = area.cells
    const n = cells.length
    const bits = new Uint8Array(n)
    const chars = new Array<string>(n)
    let linksDesc = ''
    for (let i = 0; i < n; i++) {
      const c = cells[i]!
      const w = walkable(c)
      bits[i] = w ? 1 : 0
      chars[i] = w ? '1' : '0'
      if (c.kind === 'link' && c.link) {
        linksDesc += `@${i}>${c.link.area}:${c.link.x},${c.link.y}`
      }
    }
    const sig = `${area.width},${area.height}:${chars.join('')}`
    signatures.set(area.key, sig)
    sigParts.push(`${area.key}=${sig}${linksDesc};`)
    nextSnapsByKey.set(area.key, buildAreaContextSnap(area, bits, rev))
  }
  if (sigParts.length > 1) sigParts.sort()
  let fullCollisionKey = sigParts.join('')
  if (extra.length) {
    fullCollisionKey += '|'
    for (const e of extra) {
      fullCollisionKey += `${e.from.area}:${e.from.x},${e.from.y}>${e.to.area}:${e.to.x},${e.to.y};`
    }
  }
  if (hit && hit.fullCollisionKey === fullCollisionKey && sameExtraEdges(hit.extra, extra)) {
    hit.rev = rev
    hit.snapsByKey = nextSnapsByKey
    hit.extra = extra
    const nextByKey = new Map<string, Area>()
    for (const area of areas) nextByKey.set(area.key, area)
    hit.ctx = {
      ...hit.ctx,
      graph: { ...hit.ctx.graph, byKey: nextByKey },
      extra,
    }
    return hit.ctx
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
  if (nextSnapsByKey.size === areas.length) {
    setLruCityContext(groupKey, {
      groupKey,
      fullCollisionKey,
      rev,
      ctx,
      snapsByKey: nextSnapsByKey,
      extra,
    })
  }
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
          if (memoKey) {
            if (context!.pathMemo.size >= PATH_MEMO_LIMIT) context!.pathMemo.clear()
            context!.pathMemo.set(memoKey, path)
          }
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
        if (remaining > 0) {
          const nx = result.position.x + (point.x - result.position.x) * remaining / d
          const ny = result.position.y + (point.y - result.position.y) * remaining / d
          if (isPointWalkable(area, nx, ny)) {
            result.position = { area: pos.area, x: nx, y: ny }
          } else {
            const safe = nearestWalkablePoint(area, { x: nx, y: ny })
            if (safe) result.position = { area: pos.area, x: safe.x, y: safe.y }
          }
        }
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

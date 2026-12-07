import * as THREE from 'three'
import { WORLD_H, WORLD_W, type WorldRoute3D } from './worldMapData'

/** A visualization of graph edges, not surveyed road alignments. Heights are in atlas coordinates. */
export interface WorldRoadOptions {
  sampleHeight: (x: number, z: number) => number
  /** Optional authoritative water classifier. Without it no bridges are inferred. */
  isWater?: (x: number, z: number) => boolean
  waterLevel?: number
  /** Approximate sampling interval in world units. */
  spacing?: number
}

export interface WorldRoadHandle {
  group: THREE.Group
  dispose: () => void
  /** Route IDs for which a dry surface path could not be found. */
  unreachable: string[]
  /** Exact sampled ribbon centerlines, in route a-to-b order; unreachable routes are absent. */
  paths: ReadonlyMap<string, readonly Readonly<{ x: number; z: number }>[]>
  /** Outbound road entry angles (radians in XZ plane) per node id, used to align city gates and avenues. */
  entryAngles: ReadonlyMap<string, readonly number[]>
}

type Point = { x: number; z: number }

function routeHash(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 1000) / 1000
}

/** Bounded grid search; failure is explicit and never converted into a causeway. */
function findDryPath(a: Point, b: Point, options: WorldRoadOptions): Point[] | null {
  const wet = options.isWater!
  const cell = 1
  const pad = 76
  const minX = Math.max(-WORLD_W / 2, Math.floor(Math.min(a.x, b.x) - pad))
  const maxX = Math.min(WORLD_W / 2, Math.ceil(Math.max(a.x, b.x) + pad))
  const minZ = Math.max(-WORLD_H / 2, Math.floor(Math.min(a.z, b.z) - pad))
  const maxZ = Math.min(WORLD_H / 2, Math.ceil(Math.max(a.z, b.z) + pad))
  const cols = Math.round((maxX - minX) / cell) + 1
  const rows = Math.round((maxZ - minZ) / cell) + 1
  const count = cols * rows
  const at = (id: number): Point => ({ x: minX + (id % cols) * cell, z: minZ + Math.floor(id / cols) * cell })
  const dryLine = (p: Point, q: Point) => {
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.25))
    for (let i = 0; i <= n; i++) if (wet(p.x + (q.x - p.x) * i / n, p.z + (q.z - p.z) * i / n)) return false
    return true
  }
  if (wet(a.x, a.z) || wet(b.x, b.z)) return null
  const nearest = (p: Point): number => {
    const cx = Math.round((p.x - minX) / cell), cz = Math.round((p.z - minZ) / cell)
    let chosen = -1, dist = Infinity
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const x = cx + dx, z = cz + dz
      if (x < 0 || x >= cols || z < 0 || z >= rows) continue
      const id = z * cols + x, q = at(id), d = Math.hypot(q.x - p.x, q.z - p.z)
      if (d < dist && dryLine(p, q)) { chosen = id; dist = d }
    }
    return chosen
  }
  const start = nearest(a), goal = nearest(b)
  if (start < 0 || goal < 0) return null
  const cost = new Float64Array(count); cost.fill(Infinity); cost[start] = 0
  const parent = new Int32Array(count); parent.fill(-1)
  const heap: { id: number; priority: number; cost: number }[] = []
  const push = (entry: { id: number; priority: number; cost: number }) => {
    heap.push(entry); let i = heap.length - 1
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p]!.priority <= entry.priority) break; heap[i] = heap[p]!; i = p }
    heap[i] = entry
  }
  const pop = () => {
    const top = heap[0]!, last = heap.pop()!
    if (heap.length) {
      let i = 0
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1
        if (child + 1 < heap.length && heap[child + 1]!.priority < heap[child]!.priority) child++
        if (heap[child]!.priority >= last.priority) break
        heap[i] = heap[child]!; i = child
      }
      heap[i] = last
    }
    return top
  }
  const target = at(goal)
  push({ id: start, priority: 0, cost: 0 })
  while (heap.length) {
    const item = pop(), id = item.id
    if (item.cost !== cost[id]) continue
    if (id === goal) break
    const p = at(id), gx = id % cols, gz = Math.floor(id / cols)
    const h = options.sampleHeight(p.x, p.z)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue
      const x = gx + dx, z = gz + dz
      if (x < 0 || x >= cols || z < 0 || z >= rows) continue
      const next = z * cols + x, q = at(next)
      if (!dryLine(p, q)) continue
      const distance = Math.hypot(dx, dz) * cell
      const rise = Math.abs(options.sampleHeight(q.x, q.z) - h)
      const nextCost = item.cost + distance + rise * 3 + rise * rise / distance
      if (nextCost >= cost[next]!) continue
      cost[next] = nextCost; parent[next] = id
      push({ id: next, cost: nextCost, priority: nextCost + Math.hypot(q.x - target.x, q.z - target.z) })
    }
  }
  if (!Number.isFinite(cost[goal])) return null
  const raw: Point[] = []
  for (let id = goal; id !== -1; id = parent[id]!) raw.push(at(id))
  raw.reverse()
  let full: Point[] = [a, ...raw, b]

  // 2-pass water-safe Chaikin corner smoothing so detours bend organically like hand-drawn roads
  for (let pass = 0; pass < 2 && full.length >= 3; pass++) {
    const nextPts: Point[] = [full[0]!]
    for (let i = 0; i < full.length - 1; i++) {
      const p0 = full[i]!, p1 = full[i + 1]!
      const q: Point = { x: p0.x * 0.75 + p1.x * 0.25, z: p0.z * 0.75 + p1.z * 0.25 }
      const r: Point = { x: p0.x * 0.25 + p1.x * 0.75, z: p0.z * 0.25 + p1.z * 0.75 }
      const prev = nextPts[nextPts.length - 1]!
      if (dryLine(prev, q) && dryLine(q, r)) {
        nextPts.push(q, r)
      } else {
        nextPts.push(p1)
      }
    }
    nextPts.push(full[full.length - 1]!)
    full = nextPts
  }
  return full
}

/** Builds batched ribbons for surface routes only. Underground and sea routes are not roads. */
export function createWorldRoadMeshes(routes: readonly WorldRoute3D[], options: WorldRoadOptions): WorldRoadHandle {
  const group = new THREE.Group()
  group.name = 'world-roads'
  const surfaces: number[] = []
  const surfaceColors: number[] = []
  const shoulders: number[] = []
  const shoulderColors: number[] = []
  const bridges: number[] = []
  const bridgeColors: number[] = []
  const unreachable: string[] = []
  const paths = new Map<string, readonly Readonly<{ x: number; z: number }>[]>()
  const entryMap = new Map<string, number[]>()
  const spacing = Math.max(0.1, options.spacing ?? 0.36)
  const waterLevel = options.waterLevel ?? 0.05

  const tmpColor = new THREE.Color()
  const addQuad = (outPos: number[], outCol: number[], hex: string, a: number[], b: number[], c: number[], d: number[]) => {
    outPos.push(...a, ...b, ...c, ...b, ...d, ...c)
    tmpColor.set(hex)
    for (let k = 0; k < 6; k++) outCol.push(tmpColor.r, tmpColor.g, tmpColor.b)
  }

  const recordAngle = (nodeId: string | undefined, ang: number) => {
    if (!nodeId) return
    const arr = entryMap.get(nodeId)
    if (arr) arr.push(ang)
    else entryMap.set(nodeId, [ang])
  }

  for (const route of routes) {
    if (route.mode !== 'road' && route.mode !== 'trail' && route.mode !== 'wild') continue
    const dx = route.b.wx - route.a.wx
    const dz = route.b.wz - route.a.wz
    const length = Math.hypot(dx, dz)
    if (length < 1e-6) continue
    const nx = -dz / length
    const nz = dx / length
    const width = route.mode === 'road' ? 0.36 : route.mode === 'trail' ? 0.25 : 0.17
    const surfHex = route.mode === 'road' ? '#e5dcc6' : route.mode === 'trail' ? '#d0c29f' : '#b5a684'
    const edgeHex = route.mode === 'road' ? '#4a4335' : route.mode === 'trail' ? '#554d3d' : '#5e5645'

    let steps = Math.max(2, Math.ceil(length / (options.isWater ? Math.min(spacing, 0.25) : spacing)))
    const seed = routeHash(route.id ?? `${route.a.wx},${route.a.wz}-${route.b.wx},${route.b.wz}`)
    const sWaveSign = seed > 0.5 ? 1 : -1
    const bend = Math.min(6.4, length * 0.115)
    const candidates = [bend * 0.38, -bend * 0.38, bend * 0.85, -bend * 0.85, 0]
    const path = (t: number, amplitude: number) => {
      const env = Math.sin(Math.PI * t)
      const sWave =
        amplitude === 0
          ? 0
          : Math.sin(Math.PI * 2 * t) * amplitude * 0.24 * sWaveSign +
            env * Math.sin(Math.PI * 3 * t + seed * 4.2) * amplitude * 0.10
      const offset = env * amplitude + sWave
      return { x: route.a.wx + dx * t + nx * offset, z: route.a.wz + dz * t + nz * offset }
    }
    let best = candidates[0]!
    let bestScore = Infinity
    for (const candidate of candidates) {
      let score = Math.abs(candidate - bend * 0.38) * 0.02
      let previousHeight: number | undefined
      for (let i = 0; i <= steps; i++) {
        const p = path(i / steps, candidate)
        const height = options.sampleHeight(p.x, p.z)
        if (options.isWater?.(p.x, p.z)) score += 100
        if (previousHeight !== undefined) score += Math.abs(height - previousHeight)
        previousHeight = height
      }
      if (score < bestScore) { bestScore = score; best = candidate }
    }
    let centers = Array.from({ length: steps + 1 }, (_, i) => {
      const p = path(i / steps, best)
      return { ...p, water: options.isWater?.(p.x, p.z) ?? false }
    })
    if (options.isWater && centers.some(p => p.water)) {
      const found = findDryPath({ x: route.a.wx, z: route.a.wz }, { x: route.b.wx, z: route.b.wz }, options)
      if (!found) { unreachable.push(route.id); continue }
      const sampled: typeof centers = []
      for (let i = 0; i < found.length - 1; i++) {
        const a = found[i]!, b = found[i + 1]!
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / spacing))
        for (let j = 0; j < n; j++) sampled.push({ x: a.x + (b.x - a.x) * j / n, z: a.z + (b.z - a.z) * j / n, water: false })
      }
      sampled.push({ ...found[found.length - 1]!, water: false })
      centers = sampled
      steps = centers.length - 1
    }
    paths.set(route.id, Object.freeze(centers.map(({ x, z }) => Object.freeze({ x, z }))))

    // Record accurate outbound road tangent angles at both endpoint settlements
    const lookIdxA = Math.min(steps, Math.max(1, Math.round(2.2 / spacing)))
    const pA = centers[lookIdxA]!
    recordAngle(route.a.id, Math.atan2(pA.z - route.a.wz, pA.x - route.a.wx))
    const lookIdxB = Math.max(0, steps - Math.max(1, Math.round(2.2 / spacing)))
    const pB = centers[lookIdxB]!
    recordAngle(route.b.id, Math.atan2(pB.z - route.b.wz, pB.x - route.b.wx))

    const bridgePoint = new Array<boolean>(steps + 1).fill(false)
    for (let i = 0; i <= steps;) {
      if (!centers[i]!.water) { i++; continue }
      const start = i
      while (i <= steps && centers[i]!.water) i++
      const end = i - 1
      if (start > 0 && end < steps && (end - start + 1) * length / steps <= 2) {
        for (let j = start; j <= end; j++) bridgePoint[j] = true
      }
    }
    type Section = { left: number[]; right: number[]; outerL: number[]; outerR: number[]; water: boolean; bridge: boolean }
    const sections: Section[] = centers.map((center, i) => {
      const before = centers[Math.max(0, i - 1)]!
      const after = centers[Math.min(steps, i + 1)]!
      const tangentLength = Math.hypot(after.x - before.x, after.z - before.z) || 1
      const localNx = -(after.z - before.z) / tangentLength
      const localNz = (after.x - before.x) / tangentLength
      const point = (offset: number, lift: number): number[] => {
        const px = center.x + localNx * offset
        const pz = center.z + localNz * offset
        const h = options.sampleHeight(px, pz)
        return [px, (bridgePoint[i] ? Math.max(h, waterLevel + 0.11) : h) + lift, pz]
      }
      return {
        left: point(-width / 2, 0.046),
        right: point(width / 2, 0.046),
        outerL: point(-width * 0.84, 0.026),
        outerR: point(width * 0.84, 0.026),
        water: center.water,
        bridge: bridgePoint[i]!,
      }
    })
    for (let i = 0; i < steps; i++) {
      const a = sections[i]!
      const b = sections[i + 1]!
      if ((a.water && !a.bridge) || (b.water && !b.bridge)) continue
      if (a.bridge || b.bridge) {
        addQuad(bridges, bridgeColors, '#d8d0bd', a.left, a.right, b.left, b.right)
      } else {
        addQuad(surfaces, surfaceColors, surfHex, a.left, a.right, b.left, b.right)
      }
      addQuad(shoulders, shoulderColors, edgeHex, a.outerL, a.left, b.outerL, b.left)
      addQuad(shoulders, shoulderColors, edgeHex, a.right, a.outerR, b.right, b.outerR)
    }
  }

  const resources: { dispose: () => void }[] = []
  const addMesh = (positions: number[], colors: number[], name: string, roughness: number) => {
    if (!positions.length) return
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.computeVertexNormals()
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    mesh.receiveShadow = true
    group.add(mesh)
    resources.push(geometry, material)
  }
  addMesh(shoulders, shoulderColors, 'road-shoulders', 0.94)
  addMesh(surfaces, surfaceColors, 'road-surfaces', 0.82)
  addMesh(bridges, bridgeColors, 'road-bridges', 0.78)

  const frozenAngles = new Map<string, readonly number[]>()
  for (const [k, v] of entryMap) frozenAngles.set(k, Object.freeze([...v]))

  let disposed = false
  return {
    group,
    unreachable,
    paths,
    entryAngles: frozenAngles,
    dispose: () => {
      if (disposed) return
      disposed = true
      group.removeFromParent()
      for (const resource of resources) resource.dispose()
      group.clear()
    },
  }
}

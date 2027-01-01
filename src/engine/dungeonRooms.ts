// 4 層「房間＋短直景觀走廊」地牢拓撲生成器、5 分鐘節奏守衛與零穿模裝潢槽位規劃器
import type { Area, Cell } from './grid'
import type { Rng } from './rng'
import type { DungeonRoomRole, DungeonThemeSpec, PropKind } from './dungeonThemes'

export const DUNGEON_ROOM_LAYER_DIMS: ReadonlyArray<[number, number]> = [
  [22, 22], // L0: 3m19s 典型
  [24, 24], // L1: 3m55s 典型
  [26, 26], // L2: 3m58s 典型
  [28, 28], // L3: 3m57s 典型（全部嚴格 < 280s / 5 分鐘）
]

export interface DungeonDoorway {
  gx: number
  gy: number
  dir: 'N' | 'S' | 'E' | 'W'
}

export interface DungeonRoom {
  id: string
  role: DungeonRoomRole
  x: number
  y: number
  w: number
  h: number
  doorways: DungeonDoorway[]
}

export interface PlannedRoomProp {
  id: string
  roomId: string
  propKind: PropKind
  mount: 'wall_back' | 'wall_side' | 'corner_accent' | 'floor_hero'
  wx: number
  wz: number
  halfW: number
  halfD: number
  yawRad: number
}

export interface CarvedDungeonSkeleton {
  width: number
  height: number
  cells: Cell[]
  startIdx: number
  safeIdx: number
  farIdx: number
  treasuryIdx: number | null
  interiorPool: number[]
}

/** 嚴格控制單層探索總耗時 <= 280 秒（< 5 分鐘）的戰鬥與交互上限 */
export function clampDungeonPacingCounts(opts: {
  hasBoss: boolean
  encounters: number
  elites: number
  chests: number
  traps: number
  resources: number
}) {
  const elites = opts.hasBoss ? 0 : Math.min(1, Math.max(0, opts.elites))
  const maxEnc = opts.hasBoss || elites > 0 ? 2 : 3
  return {
    encounters: Math.min(maxEnc, Math.max(0, opts.encounters)),
    elites,
    chests: Math.min(2, Math.max(0, opts.chests)),
    traps: Math.min(1, Math.max(0, opts.traps)),
    resources: Math.min(1, Math.max(0, opts.resources)),
  }
}

export function carveDungeonRoomsAndCorridors(layer: number, rng: Rng): CarvedDungeonSkeleton {
  const idx = Math.max(0, Math.min(3, layer))
  const [W, H] = DUNGEON_ROOM_LAYER_DIMS[idx]!
  const cells: Cell[] = Array.from({ length: W * H }, () => ({ kind: 'wall' }) as Cell)
  const setFloor = (x: number, y: number) => {
    if (x >= 1 && x < W - 1 && y >= 1 && y < H - 1) cells[y * W + x] = { kind: 'floor' }
  }
  const carveRect = (x0: number, y0: number, rw: number, rh: number) => {
    for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) setFloor(x, y)
  }
  const carveH = (x0: number, x1: number, y: number, wide: boolean) => {
    const [a, b] = x0 <= x1 ? [x0, x1] : [x1, x0]
    for (let x = a; x <= b; x++) { setFloor(x, y); if (wide) setFloor(x, y + 1) }
  }
  const carveV = (y0: number, y1: number, x: number, wide: boolean) => {
    const [a, b] = y0 <= y1 ? [y0, y1] : [y1, y0]
    for (let y = a; y <= b; y++) { setFloor(x, y); if (wide) setFloor(x + 1, y) }
  }

  const cx = Math.floor(W / 2) + (W >= 24 ? rng.int(-1, 1) : 0)
  const doorwaySet = new Set<string>()
  const markDoor = (x: number, y: number) => doorwaySet.add(`${x},${y}`)

  const foyer = { x: cx - 1, y: H - 4, w: 3, h: 3 }
  carveRect(foyer.x, foyer.y, foyer.w, foyer.h)
  const startIdx = (foyer.y + 2) * W + cx

  const sancWest = rng.chance(0.5)
  const sancX = sancWest ? foyer.x - 5 : foyer.x + 5
  const sanctuary = { x: sancX, y: foyer.y, w: 3, h: 3 }
  carveRect(sanctuary.x, sanctuary.y, 3, 3)
  if (sancWest) {
    carveH(sanctuary.x + 3, foyer.x - 1, foyer.y + 1, false)
    markDoor(sanctuary.x + 2, foyer.y + 1); markDoor(foyer.x, foyer.y + 1)
  } else {
    carveH(foyer.x + 3, sanctuary.x - 1, foyer.y + 1, false)
    markDoor(foyer.x + 2, foyer.y + 1); markDoor(sanctuary.x, foyer.y + 1)
  }
  const safeIdx = (sanctuary.y + 1) * W + (sanctuary.x + 1)

  const sanctumX = Math.max(2, Math.min(W - 7, cx - 2 + rng.int(-1, 1)))
  const sanctum = { x: sanctumX, y: 1, w: 5, h: 5 }
  carveRect(sanctum.x, sanctum.y, 5, 5)
  const farIdx = sanctum.y * W + (sanctum.x + 2)
  const hallCount = idx >= 2 ? 2 : 2
  const usableTop = sanctum.y + sanctum.h + 2
  const usableBot = foyer.y - 2
  const totalSpan = usableBot - usableTop + 1
  const slotH = Math.max(4, Math.floor((totalSpan - 2) / hallCount))
  const halls: { x: number; y: number; w: number; h: number }[] = []

  for (let i = 0; i < hallCount; i++) {
    const hw = rng.int(4, 5)
    const hh = Math.min(5, slotH)
    const yBot = usableBot - i * (slotH + 2)
    const hy = Math.max(usableTop, yBot - hh + 1)
    const hx = Math.max(2, Math.min(W - hw - 2, cx - Math.floor(hw / 2) + rng.int(-1, 1)))
    const h = { x: hx, y: hy, w: hw, h: hh }
    carveRect(h.x, h.y, h.w, h.h)
    halls.push(h)
  }

  let treasuryIdx: number | null = null
  const allRooms = [foyer, sanctuary, sanctum, ...halls]
  if (idx >= 1 && halls.length > 0) {
    const anchor = halls[idx >= 2 ? 1 : 0] ?? halls[0]!
    const tWest = !sancWest
    const tx = tWest ? anchor.x - 5 : anchor.x + anchor.w + 2
    const ty = Math.max(2, Math.min(H - 5, anchor.y + 1))
    if (tx >= 1 && tx + 3 <= W - 1) {
      const tr = { x: tx, y: ty, w: 3, h: 3 }
      carveRect(tr.x, tr.y, 3, 3)
      allRooms.push(tr)
      if (tWest) {
        carveH(tx + 3, anchor.x - 1, ty + 1, false)
        markDoor(tx + 2, ty + 1); markDoor(anchor.x, ty + 1)
      } else {
        carveH(anchor.x + anchor.w, tx - 1, ty + 1, false)
        markDoor(anchor.x + anchor.w - 1, ty + 1); markDoor(tx, ty + 1)
      }
      treasuryIdx = (ty + 1) * W + (tx + 1)
    }
  }

  const chain = [foyer, ...halls, sanctum]
  for (let i = 0; i < chain.length - 1; i++) {
    const a = chain[i]!, b = chain[i + 1]!
    const ovL = Math.max(a.x, b.x), ovR = Math.min(a.x + a.w - 1, b.x + b.w - 1)
    if (ovL <= ovR) {
      const wide = ovR - ovL >= 1
      const corrX = wide ? Math.floor((ovL + ovR - 1) / 2) : ovL
      carveV(b.y + b.h, a.y - 1, corrX, wide)
      for (let d = 0; d < (wide ? 2 : 1); d++) { markDoor(corrX + d, a.y); markDoor(corrX + d, b.y + b.h - 1) }
    } else {
      const ax = a.x + Math.floor(a.w / 2), bx = b.x + Math.floor(b.w / 2), midY = Math.floor((a.y + b.y + b.h) / 2)
      carveV(midY, a.y - 1, ax, false); carveH(ax, bx, midY, false); carveV(b.y + b.h, midY, bx, false)
      markDoor(ax, a.y); markDoor(bx, b.y + b.h - 1)
    }
  }

  const interiorPool: number[] = []
  for (const h of halls) {
    for (let y = h.y + 1; y < h.y + h.h - 1; y++) {
      for (let x = h.x + 1; x < h.x + h.w - 1; x++) {
        if (!doorwaySet.has(`${x},${y}`)) interiorPool.push(y * W + x)
      }
    }
  }
  rng.shuffle(interiorPool)
  return { width: W, height: H, cells, startIdx, safeIdx, farIdx, treasuryIdx, interiorPool }
}

export const ROOM_TILE_M = 3.8

export function extractDungeonRooms(area: Area): DungeonRoom[] {
  const { width: W, height: H, cells } = area
  const isWalk = (x: number, y: number) =>
    x >= 0 && x < W && y >= 0 && y < H && cells[y * W + x]?.kind !== 'wall'

  const core = new Uint8Array(W * H)
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      if (isWalk(x, y) && isWalk(x + 1, y) && isWalk(x, y + 1) && isWalk(x + 1, y + 1)) {
        core[y * W + x] = core[y * W + x + 1] = core[(y + 1) * W + x] = core[(y + 1) * W + x + 1] = 1
      }
    }
  }

  // 對 2 格寬長直走廊去核：若某列高 >= 3 且左右兩側均為牆（寬僅 2 格），標回走廊而非房間！
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 2; x++) {
      if (core[y * W + x] && core[y * W + x + 1] && !isWalk(x - 1, y) && !isWalk(x + 2, y)) {
        if (!isWalk(x - 1, y - 1) && !isWalk(x + 2, y - 1) && isWalk(x, y - 1) && isWalk(x, y + 1)) {
          core[y * W + x] = 0; core[y * W + x + 1] = 0
        }
      }
    }
  }

  const seen = new Uint8Array(W * H)
  const rooms: DungeonRoom[] = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!core[i] || seen[i]) continue
      let minX = x, maxX = x, minY = y, maxY = y
      const q = [i]; seen[i] = 1
      while (q.length > 0) {
        const cur = q.shift()!
        const cx = cur % W, cy = Math.floor(cur / W)
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = cx + dx, ny = cy + dy, ni = ny * W + nx
          if (nx >= 0 && nx < W && ny >= 0 && ny < H && core[ni] && !seen[ni]) { seen[ni] = 1; q.push(ni) }
        }
      }
      const rw = maxX - minX + 1, rh = maxY - minY + 1
      if (rw < 3 || rh < 3) continue
      const doorways: DungeonDoorway[] = []
      for (let gx = minX; gx <= maxX; gx++) {
        if (isWalk(gx, minY - 1)) doorways.push({ gx, gy: minY, dir: 'N' })
        if (isWalk(gx, maxY + 1)) doorways.push({ gx, gy: maxY, dir: 'S' })
      }
      for (let gy = minY; gy <= maxY; gy++) {
        if (isWalk(minX - 1, gy)) doorways.push({ gx: minX, gy, dir: 'W' })
        if (isWalk(maxX + 1, gy)) doorways.push({ gx: maxX, gy, dir: 'E' })
      }
      const kinds = new Set<string>()
      for (let gy = minY; gy <= maxY; gy++) for (let gx = minX; gx <= maxX; gx++) kinds.add(cells[gy * W + gx]?.kind ?? 'wall')
      let role: DungeonRoomRole = 'hall'
      if (kinds.has('boss') || kinds.has('stairs_down')) role = 'sanctum'
      else if (kinds.has('exit') || kinds.has('stairs_up')) role = 'foyer'
      else if (kinds.has('safe')) role = 'sanctuary'
      else if (kinds.has('chest') && doorways.length <= 1) role = 'treasury'
      rooms.push({ id: `rm_${rooms.length}`, role, x: minX, y: minY, w: rw, h: rh, doorways })
    }
  }
  return rooms
}

interface Box2 { minX: number; maxX: number; minZ: number; maxZ: number }

export function planRoomFurnishingSlots(room: DungeonRoom, area: Area, theme: DungeonThemeSpec): PlannedRoomProp[] {
  const HT = ROOM_TILE_M * 0.5
  const toW = (gx: number, gy: number) => ({
    wx: gx * ROOM_TILE_M,
    wz: gy * ROOM_TILE_M,
  })
  const hit = (a: Box2, b: Box2, pad = 0) =>
    a.minX - pad < b.maxX && a.maxX + pad > b.minX && a.minZ - pad < b.maxZ && a.maxZ + pad > b.minZ
  const mkBox = (x: number, z: number, hw: number, hd: number): Box2 =>
    ({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd })

  const nw = toW(room.x, room.y), se = toW(room.x + room.w - 1, room.y + room.h - 1)
  const minX = nw.wx - HT, maxX = se.wx + HT, minZ = nw.wz - HT, maxZ = se.wz + HT
  const midX = (minX + maxX) * 0.5, midZ = (minZ + maxZ) * 0.5
  const forbidden: Box2[] = []

  for (const d of room.doorways ?? []) {
    const { wx, wz } = toW(d.gx, d.gy)
    if (d.dir === 'N') forbidden.push({ minX: wx - 1.55, maxX: wx + 1.55, minZ: wz - HT, maxZ: wz - HT + 4.2 })
    if (d.dir === 'S') forbidden.push({ minX: wx - 1.55, maxX: wx + 1.55, minZ: wz + HT - 4.2, maxZ: wz + HT })
    if (d.dir === 'W') forbidden.push({ minX: wx - HT, maxX: wx - HT + 4.2, minZ: wz - 1.55, maxZ: wz + 1.55 })
    if (d.dir === 'E') forbidden.push({ minX: wx + HT - 4.2, maxX: wx + HT, minZ: wz - 1.55, maxZ: wz + 1.55 })
    forbidden.push({ minX: Math.min(wx, midX) - 0.92, maxX: Math.max(wx, midX) + 0.92, minZ: wz - 0.92, maxZ: wz + 0.92 })
    forbidden.push({ minX: midX - 0.92, maxX: midX + 0.92, minZ: Math.min(wz, midZ) - 0.92, maxZ: Math.max(wz, midZ) + 0.92 })
  }

  for (let gy = room.y; gy < room.y + room.h; gy++) {
    for (let gx = room.x; gx < room.x + room.w; gx++) {
      const k = area.cells[gy * area.width + gx]?.kind
      if (k && k !== 'floor' && k !== 'wall') {
        const { wx, wz } = toW(gx, gy)
        forbidden.push(mkBox(wx, wz, 1.48, 1.48))
      }
    }
  }
  for (const [cx, cz] of [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ]] as const) {
    forbidden.push(mkBox(cx, cz, 0.6, 0.6))
  }

  const load = theme.roleProps[room.role] ?? theme.roleProps.hall
  const cands: PlannedRoomProp[] = []
  const WALL_PAD = 0.42
  for (let gx = room.x; gx < room.x + room.w; gx++) {
    const { wx } = toW(gx, room.y)
    cands.push({ id: `${room.id}_n_${gx}`, roomId: room.id, propKind: load.back, mount: 'wall_back', wx, wz: minZ + WALL_PAD + 0.48, halfW: 0.92, halfD: 0.48, yawRad: 0 })
  }
  for (let gy = room.y; gy < room.y + room.h; gy++) {
    const { wz } = toW(room.x, gy)
    cands.push({ id: `${room.id}_w_${gy}`, roomId: room.id, propKind: load.side, mount: 'wall_side', wx: minX + WALL_PAD + 0.48, wz, halfW: 0.48, halfD: 0.92, yawRad: Math.PI * 0.5 })
    cands.push({ id: `${room.id}_e_${gy}`, roomId: room.id, propKind: load.side, mount: 'wall_side', wx: maxX - WALL_PAD - 0.48, wz, halfW: 0.48, halfD: 0.92, yawRad: -Math.PI * 0.5 })
  }
  for (const [sx, sz, tag, yaw] of [[-1, -1, 'nw', 0.78], [1, -1, 'ne', -0.78], [-1, 1, 'sw', 2.35], [1, 1, 'se', -2.35]] as const) {
    cands.push({
      id: `${room.id}_c_${tag}`, roomId: room.id, propKind: load.corner, mount: 'corner_accent',
      wx: sx < 0 ? minX + 1.05 : maxX - 1.05, wz: sz < 0 ? minZ + 1.05 : maxZ - 1.05, halfW: 0.46, halfD: 0.46, yawRad: yaw,
    })
  }
  if (load.hero && room.w >= 5 && room.h >= 5 && room.role !== 'sanctum') {
    cands.unshift({ id: `${room.id}_hero`, roomId: room.id, propKind: load.hero, mount: 'floor_hero', wx: midX, wz: midZ, halfW: 0.85, halfD: 0.85, yawRad: 0 })
  }

  const out: PlannedRoomProp[] = []
  const placed: Box2[] = []
  const maxProps = room.w >= 5 ? 5 : room.w >= 4 ? 4 : 2
  for (const c of cands) {
    if (out.length >= maxProps) break
    const box = mkBox(c.wx, c.wz, c.halfW, c.halfD)
    if (box.minX < minX + 0.36 || box.maxX > maxX - 0.36 || box.minZ < minZ + 0.36 || box.maxZ > maxZ - 0.36) continue
    if (forbidden.some((f) => hit(box, f))) continue
    if (placed.some((p) => hit(box, p, 0.9))) continue
    out.push(c)
    placed.push(box)
  }
  return out
}


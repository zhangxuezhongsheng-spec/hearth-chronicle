// 大世界連續自由移動（無格線限制）與 NPC 自主漫步／行為仿真引擎
//
// 設計原則：
// 1. 戰鬥系統（CombatGrid）完全不動，本模組僅服務大世界地圖（城鎮、室內、近郊、地下城、特殊地圖；跨城 road 維持原樣）。
// 2. 底層地格（Area.cells）退居幕後作為碰撞導航網格（NavMesh）與事件觸發區，不改變存檔格式。
// 3. 主角與 NPC 均在連續浮點世界座標 (x, y) ∈ [0, width] × [0, height] 中平滑移動（格子 (gx, gy) 中心為 (gx + 0.5, gy + 0.5)）。
// 4. NPC 具備獨立自主行為狀態機（漫步、踱步、駐足、偶遇面對面聊天、孩童奔跑、面對主角轉身），完全不依賴主角移動才動。

import type { HeroDirection } from '@/components/ui/heroSprites'
import { enemies, type EncounterGroup } from './data'
import { cellAt, cellName, walkable, type Area, type CellKind } from './grid'
import { pickChatBubble, pickNpcBubble, type NpcBubbleRole } from './npcBubbles'
import type { GameState } from './types'
import { getActiveNewsBubbles } from './worldModifiers'

export interface NewsBubblePool {
  general?: readonly string[]
  chat?: readonly string[]
}

let cachedNewsBubbleKey = ''
let cachedNewsBubbles: { general: readonly string[]; chat: readonly string[] } = { general: [], chat: [] }

/** 按城鎮與最新期《白鸛月報》輕量快取街頭時事氣泡池（絕不在 60fps 幀迴圈中重複分配） */
export function syncWorldNewsBubblePool(
  state: Pick<GameState, 'location' | 'time' | 'worldNews'> | null | undefined,
  locationId?: string,
): { general: readonly string[]; chat: readonly string[] } {
  const wn = state?.worldNews
  const loc = locationId ?? state?.location ?? ''
  const latest = wn?.issues?.[wn.issues.length - 1]
  const evSig = wn?.activeEvents?.length ? wn.activeEvents.map((e) => `${e.uid}:${e.stage}`).join(',') : ''
  const key = `${loc}|${latest?.id ?? ''}|${latest?.polishStatus ?? ''}|${evSig}`
  if (key === cachedNewsBubbleKey) return cachedNewsBubbles
  cachedNewsBubbleKey = key
  if (!wn) {
    cachedNewsBubbles = { general: [], chat: [] }
    return cachedNewsBubbles
  }
  const got = getActiveNewsBubbles(state, loc)
  cachedNewsBubbles = { general: got.general, chat: got.chat }
  return cachedNewsBubbles
}

export interface Vec2 {
  x: number
  y: number
}

/** 主角與 NPC 的圓形碰撞半徑（單位：格） */
export const ACTOR_RADIUS = 0.23

/** 判斷某個連續浮點座標點（含圓形碰撞體）是否可通行 */
export function isPointWalkable(area: Area, x: number, y: number, radius = ACTOR_RADIUS): boolean {
  const w = area.width
  const h = area.height
  if (x - radius < 0.04 || y - radius < 0.04 || x + radius > w - 0.04 || y + radius > h - 0.04) {
    return false
  }
  const cells = area.cells
  const gx0 = Math.floor(x)
  const gy0 = Math.floor(y)
  if (!walkable(cells[gy0 * w + gx0])) return false
  const gxl = Math.floor(x - radius)
  const gxr = Math.floor(x + radius)
  const gyt = Math.floor(y - radius)
  const gyb = Math.floor(y + radius)
  if (gxl !== gx0 || gyt !== gy0) {
    if (!walkable(cells[gyt * w + gxl])) return false
  }
  if (gxr !== gx0 || gyt !== gy0) {
    if (!walkable(cells[gyt * w + gxr])) return false
  }
  if (gxl !== gx0 || gyb !== gy0) {
    if (!walkable(cells[gyb * w + gxl])) return false
  }
  if (gxr !== gx0 || gyb !== gy0) {
    if (!walkable(cells[gyb * w + gxr])) return false
  }
  return true
}

/** 連續移動＋貼牆滑行：碰到斜牆或建築邊角時自動沿可通行軸平滑滑動，絕不卡牆角 */
export function slideMove(
  area: Area,
  from: Vec2,
  dx: number,
  dy: number,
  radius = ACTOR_RADIUS,
): { pos: Vec2; moved: number; blocked: boolean } {
  const nx = from.x + dx
  const ny = from.y + dy
  if (isPointWalkable(area, nx, ny, radius)) {
    return { pos: { x: nx, y: ny }, moved: Math.hypot(dx, dy), blocked: false }
  }
  // 分軸嘗試滑牆
  let rx = from.x
  let ry = from.y
  let movedAny = false
  if (Math.abs(dx) > 1e-5 && isPointWalkable(area, nx, from.y, radius)) {
    rx = nx
    movedAny = true
  }
  if (Math.abs(dy) > 1e-5 && isPointWalkable(area, rx, ny, radius)) {
    ry = ny
    movedAny = true
  }
  if (!movedAny && !isPointWalkable(area, from.x, from.y, radius)) {
    const slim = Math.min(0.05, radius)
    if (isPointWalkable(area, nx, ny, slim)) {
      rx = nx
      ry = ny
      movedAny = true
    } else {
      const snap = nearestWalkablePoint(area, { x: nx, y: ny }, radius)
      if (snap) {
        rx = snap.x
        ry = snap.y
        movedAny = Math.hypot(rx - from.x, ry - from.y) > 1e-5
      }
    }
  }
  const moved = Math.hypot(rx - from.x, ry - from.y)
  return { pos: { x: rx, y: ry }, moved, blocked: !movedAny }
}

/** 視線直線無障礙檢測（精確解析掃描 AABB 碰撞盒，確保線段上任意插值點皆嚴格滿足 isPointWalkable，絕不擦角穿牆） */
export function hasClearLine(area: Area, a: Vec2, b: Vec2, radius = ACTOR_RADIUS): boolean {
  if (!isPointWalkable(area, a.x, a.y, radius) || !isPointWalkable(area, b.x, b.y, radius)) {
    return false
  }
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.hypot(dx, dy) < 1e-6) return true
  const w = area.width
  const h = area.height
  const cells = area.cells
  const pad = radius + 1e-6
  const gxStart = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad))
  const gxEnd = Math.min(w - 1, Math.floor(Math.max(a.x, b.x) + pad))
  const gyStart = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad))
  const gyEnd = Math.min(h - 1, Math.floor(Math.max(a.y, b.y) + pad))
  const absDx = Math.abs(dx)
  const absDy = Math.abs(dy)
  if (absDx >= absDy) {
    const invDx = 1 / dx
    for (let gx = gxStart; gx <= gxEnd; gx++) {
      let tx0 = (gx - pad - a.x) * invDx
      let tx1 = (gx + 1 + pad - a.x) * invDx
      if (tx0 > tx1) {
        const tmp = tx0
        tx0 = tx1
        tx1 = tmp
      }
      const tLo = tx0 > 0 ? tx0 : 0
      const tHi = tx1 < 1 ? tx1 : 1
      if (tLo > tHi) continue
      const y0 = a.y + dy * tLo
      const y1 = a.y + dy * tHi
      const cGyStart = Math.max(gyStart, Math.floor(Math.min(y0, y1) - pad))
      const cGyEnd = Math.min(gyEnd, Math.floor(Math.max(y0, y1) + pad))
      for (let gy = cGyStart; gy <= cGyEnd; gy++) {
        if (walkable(cells[gy * w + gx])) continue
        if (absDy < 1e-9) {
          if (a.y >= gy - pad && a.y <= gy + 1 + pad) return false
        } else {
          let ty0 = (gy - pad - a.y) / dy
          let ty1 = (gy + 1 + pad - a.y) / dy
          if (ty0 > ty1) {
            const tmp = ty0
            ty0 = ty1
            ty1 = tmp
          }
          const enter = tLo > ty0 ? tLo : ty0
          const exit = tHi < ty1 ? tHi : ty1
          if (enter <= exit) return false
        }
      }
    }
  } else {
    const invDy = 1 / dy
    for (let gy = gyStart; gy <= gyEnd; gy++) {
      let ty0 = (gy - pad - a.y) * invDy
      let ty1 = (gy + 1 + pad - a.y) * invDy
      if (ty0 > ty1) {
        const tmp = ty0
        ty0 = ty1
        ty1 = tmp
      }
      const tLo = ty0 > 0 ? ty0 : 0
      const tHi = ty1 < 1 ? ty1 : 1
      if (tLo > tHi) continue
      const x0 = a.x + dx * tLo
      const x1 = a.x + dx * tHi
      const cGxStart = Math.max(gxStart, Math.floor(Math.min(x0, x1) - pad))
      const cGxEnd = Math.min(gxEnd, Math.floor(Math.max(x0, x1) + pad))
      for (let gx = cGxStart; gx <= cGxEnd; gx++) {
        if (walkable(cells[gy * w + gx])) continue
        if (absDx < 1e-9) {
          if (a.x >= gx - pad && a.x <= gx + 1 + pad) return false
        } else {
          let tx0 = (gx - pad - a.x) / dx
          let tx1 = (gx + 1 + pad - a.x) / dx
          if (tx0 > tx1) {
            const tmp = tx0
            tx0 = tx1
            tx1 = tmp
          }
          const enter = tLo > tx0 ? tLo : tx0
          const exit = tHi < tx1 ? tHi : tx1
          if (enter <= exit) return false
        }
      }
    }
  }
  return true
}

/** 若玩家點在建築牆邊或不可通行物件上，自動找附近最近的可通行落點 */
export function nearestWalkablePoint(area: Area, target: Vec2, radius = ACTOR_RADIUS): Vec2 | null {
  const clamped: Vec2 = {
    x: Math.max(radius + 0.06, Math.min(area.width - radius - 0.06, target.x)),
    y: Math.max(radius + 0.06, Math.min(area.height - radius - 0.06, target.y)),
  }
  if (isPointWalkable(area, clamped.x, clamped.y, radius)) return clamped
  const gx = Math.floor(clamped.x)
  const gy = Math.floor(clamped.y)
  if (walkable(cellAt(area, gx, gy))) {
    // 該格可通行但點擊貼近相鄰牆邊：沿著朝格心方向二分收攏，讓落點盡量緊貼滑鼠點擊處
    const cx = gx + 0.5
    const cy = gy + 0.5
    if (isPointWalkable(area, cx, cy, radius)) {
      let lo = 0
      let hi = 1
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) * 0.5
        const px = clamped.x + (cx - clamped.x) * mid
        const py = clamped.y + (cy - clamped.y) * mid
        if (isPointWalkable(area, px, py, radius)) hi = mid
        else lo = mid
      }
      return {
        x: clamped.x + (cx - clamped.x) * hi,
        y: clamped.y + (cy - clamped.y) * hi,
      }
    }
    return { x: cx, y: cy }
  }
  let best: Vec2 | null = null
  let bestD = Infinity
  for (let r = 1; r <= 2; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = gx + dx
        const cy = gy + dy
        if (!walkable(cellAt(area, cx, cy))) continue
        const cand = { x: cx + 0.5, y: cy + 0.5 }
        const d = Math.hypot(cand.x - clamped.x, cand.y - clamped.y)
        if (d < bestD) {
          bestD = d
          best = cand
        }
      }
    }
    if (best) return best
  }
  return null
}

const DIRS_8: readonly [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
]

// A* 共用 TypedArray 緩衝池（單調遞增戳記法，單次尋路零 TypedArray 分配、零 .fill()）
let astarCap = 0
let astarG = new Float32Array(0)
let astarF = new Float32Array(0)
let astarFrom = new Int32Array(0)
let astarStamp = new Uint32Array(0)
let astarClosed = new Uint32Array(0)
let astarHeap = new Int32Array(0)
let astarCurStamp = 0

function ensureAstarBuffers(total: number): void {
  if (total > astarCap) {
    astarCap = Math.max(total, astarCap * 2, 1024)
    astarG = new Float32Array(astarCap)
    astarF = new Float32Array(astarCap)
    astarFrom = new Int32Array(astarCap)
    astarStamp = new Uint32Array(astarCap)
    astarClosed = new Uint32Array(astarCap)
    if (astarHeap.length < astarCap * 2) {
      astarHeap = new Int32Array(astarCap * 2)
    }
  }
}

/**
 * 計算任意起點到任意終點的連續平滑自由路徑：
 * - 若直線上完全無障礙：直接回傳 [goal]，走任意角度直線！
 * - 若有牆體／障礙：8 向 A* 避障（防穿對角牆角）＋視線拉直（String-Pulling）消除折線鋸齒！
 */
export function findSmoothPath(
  area: Area,
  start: Vec2,
  rawGoal: Vec2,
  opts: { radius?: number; maxNodes?: number; allowGoalSnap?: boolean } = {},
): Vec2[] | null {
  const radius = opts.radius ?? ACTOR_RADIUS
  const goal = opts.allowGoalSnap !== false ? nearestWalkablePoint(area, rawGoal, radius) : (isPointWalkable(area, rawGoal.x, rawGoal.y, radius) ? rawGoal : null)
  if (!goal) return null
  if (Math.hypot(goal.x - start.x, goal.y - start.y) < 0.08) return []

  // 直線暢通時直接任意角度斜走過去！
  if (hasClearLine(area, start, goal, radius)) {
    return [goal]
  }

  const sx = Math.floor(start.x)
  const sy = Math.floor(start.y)
  const tx = Math.floor(goal.x)
  const ty = Math.floor(goal.y)
  if (sx === tx && sy === ty) return [goal]

  const w = area.width
  const h = area.height
  const total = w * h
  const cells = area.cells
  const startKey = sy * w + sx
  const goalKey = ty * w + tx

  ensureAstarBuffers(total)
  if (++astarCurStamp >= 0xfffffff0) {
    astarStamp.fill(0)
    astarClosed.fill(0)
    astarCurStamp = 1
  }
  const stamp = astarCurStamp
  const gScore = astarG
  const fScore = astarF
  const cameFrom = astarFrom
  const visitedStamp = astarStamp
  const closedStamp = astarClosed

  visitedStamp[startKey] = stamp
  gScore[startKey] = 0
  fScore[startKey] = Math.hypot(tx - sx, ty - sy)
  cameFrom[startKey] = -1

  // Binary min-heap in pooled Int32Array ordered by fScore[k]
  let heapLen = 1
  astarHeap[0] = startKey
  const heapPush = (k: number) => {
    if (heapLen >= astarHeap.length) {
      const nextHeap = new Int32Array(astarHeap.length * 2)
      nextHeap.set(astarHeap)
      astarHeap = nextHeap
    }
    let i = heapLen++
    astarHeap[i] = k
    while (i > 0) {
      const p = (i - 1) >> 1
      const pk = astarHeap[p]!
      const ik = astarHeap[i]!
      if (fScore[pk]! <= fScore[ik]!) break
      astarHeap[p] = ik
      astarHeap[i] = pk
      i = p
    }
  }
  const heapPop = (): number => {
    const top = astarHeap[0]!
    const last = astarHeap[--heapLen]!
    if (heapLen > 0) {
      astarHeap[0] = last
      let i = 0
      const n = heapLen
      while (true) {
        const l = (i << 1) + 1
        const r = l + 1
        let smallest = i
        if (l < n && fScore[astarHeap[l]!]! < fScore[astarHeap[smallest]!]!) smallest = l
        if (r < n && fScore[astarHeap[r]!]! < fScore[astarHeap[smallest]!]!) smallest = r
        if (smallest === i) break
        const tmp = astarHeap[i]!
        astarHeap[i] = astarHeap[smallest]!
        astarHeap[smallest] = tmp
        i = smallest
      }
    }
    return top
  }

  const maxNodes = opts.maxNodes ?? Math.max(900, total * 2)
  let expanded = 0

  while (heapLen > 0 && expanded < maxNodes) {
    const cur = heapPop()
    if (closedStamp[cur] === stamp) continue
    if (cur === goalKey) break
    closedStamp[cur] = stamp
    expanded++

    const cx = cur % w
    const cy = (cur - cx) / w
    const curG = gScore[cur]!

    for (let d = 0; d < 8; d++) {
      const dir = DIRS_8[d]!
      const dx = dir[0]
      const dy = dir[1]
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const nk = ny * w + nx
      if (closedStamp[nk] === stamp) continue
      if (!walkable(cells[nk])) continue
      // 嚴禁穿對角牆角：斜走時兩個相鄰正交格也必須可通行
      if (dx !== 0 && dy !== 0) {
        if (!walkable(cells[cy * w + nx]) || !walkable(cells[ny * w + cx])) continue
      }
      const tentative = curG + dir[2]
      if (visitedStamp[nk] !== stamp || tentative < gScore[nk]!) {
        visitedStamp[nk] = stamp
        cameFrom[nk] = cur
        gScore[nk] = tentative
        fScore[nk] = tentative + Math.hypot(tx - nx, ty - ny)
        heapPush(nk)
      }
    }
  }

  if (visitedStamp[goalKey] !== stamp || cameFrom[goalKey] === -1) return null

  const rawWaypoints: Vec2[] = []
  let k = goalKey
  while (k !== -1 && k !== startKey && rawWaypoints.length <= total) {
    const kx = k % w
    rawWaypoints.push({ x: kx + 0.5, y: (k - kx) / w + 0.5 })
    k = cameFrom[k]!
  }
  rawWaypoints.reverse()
  // 最後一個航點替換為精確點擊座標
  if (rawWaypoints.length) rawWaypoints[rawWaypoints.length - 1] = goal

  // 視線拉直（String-Pulling）：前向倍增掃描，避免長折線從尾端反覆失敗測試
  const full = [start, ...rawWaypoints]
  const smoothed: Vec2[] = []
  let anchorIdx = 0
  const lastIdx = full.length - 1
  while (anchorIdx < lastIdx) {
    if (anchorIdx + 1 === lastIdx || hasClearLine(area, full[anchorIdx]!, full[lastIdx]!, radius)) {
      smoothed.push(full[lastIdx]!)
      break
    }
    let farthest = anchorIdx + 1
    let step = 2
    while (anchorIdx + step < lastIdx && hasClearLine(area, full[anchorIdx]!, full[anchorIdx + step]!, radius)) {
      farthest = anchorIdx + step
      step <<= 1
    }
    let lo = farthest
    let hi = Math.min(lastIdx - 1, anchorIdx + step)
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (hasClearLine(area, full[anchorIdx]!, full[mid]!, radius)) lo = mid
      else hi = mid
    }
    smoothed.push(full[lo]!)
    anchorIdx = lo
  }
  return smoothed
}

/** 依移動方向向量計算最自然的人物四方向朝向 */
export function dirFromVector(dx: number, dy: number, fallback: HeroDirection = 'down'): HeroDirection {
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return fallback
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right'
  return dy < 0 ? 'up' : 'down'
}

// ======================== NPC 自主漫步與日常活人行為仿真 ========================

export type NpcSimRole = 'staff' | 'child' | 'merchant' | 'adventurer' | 'special' | 'commoner'

export interface NpcSimSeed {
  id: string
  x: number
  y: number
  role: NpcSimRole
  /** 更細分的身分（皇族／貴族／神官／商人／店員／孩童／冒險者／特殊要人／平民），供精準綁定專屬台詞氣泡 */
  subRole?: NpcBubbleRole
  /** 12 大職業 ID（如 bard / fighter / wizard / ranger 等），供呈現該職業專屬小動作與台詞 */
  classId?: string
  /** 角色等級（供野外／Boss 圖交戰實力懸殊評估使用） */
  level?: number
  hostile?: boolean
  /** 是否為可參與狩獵／遇敵交戰的冒險者（含特殊角色中的冒險者） */
  isAdventurer?: boolean
  /** 所屬冒險者小隊識別鍵（同隊 >= 2 人即視為冒險者隊伍，可主動攻擊精英怪並結伴行動） */
  squadKey?: string
  /** 奴隸綁定跟隨的貴族／皇族主人 id（絕不獨自亂逛，寸步不離貼身隨行） */
  followMasterId?: string
  /** 固定小隊今天跟隨的隊長 id（地圖上與隊長結伴平滑步行） */
  followLeaderId?: string
  /** 是否為吟遊詩人（城內與酒館傳唱氣泡） */
  isBard?: boolean
  /** 固定駐守在攤位／櫃台前的 NPC：圍繞自己攤位小範圍活動並偶爾做出職業動作 */
  anchored?: boolean
  /** 當前日程時段是否處於工作狀態（供低機率自然觸發偶發工作動作，絕不持續鬼畜） */
  working?: boolean
}

export type NpcPurposeKind =
  | 'stall'
  | 'table'
  | 'counter'
  | 'board'
  | 'shelf'
  | 'fireplace'
  | 'barrel'
  | 'shopfront'
  | 'fountain'
  | 'well'
  | 'bridge'
  | 'water_edge'
  | 'temple'
  | 'plaza'
  | 'stroll'

export interface AreaPurposeSpot {
  key: string
  kind: NpcPurposeKind
  /** 目標物件本身所在格 */
  x: number
  y: number
  /** NPC 駐足時站立的可通行世界座標 */
  standX: number
  standY: number
  /** 站定後應該面向的方向（面對攤位／木桌／吧台／公告欄等） */
  faceDir: HeroDirection
  targetCellKind: CellKind
  targetName?: string
}

export interface NpcSimAgent {
  id: string
  role: NpcSimRole
  subRole?: NpcBubbleRole
  classId?: string
  level: number
  hostile: boolean
  isAdventurer: boolean
  squadKey: string | null
  followMasterId: string | null
  followLeaderId: string | null
  isBard: boolean
  anchored: boolean
  working: boolean
  /** 偶發職業動作倒計時（> 0 時才顯示 work_1 / work_2，歸零即恢復正常站立） */
  workAnimTimer: number
  /** 當前偶發職業動作幀（0 -> work_1, 1 -> work_2） */
  workAnimFrame: 0 | 1
  /** 偶發動作幀切換累計秒數 */
  workAnimTick: number
  /** 當前正在執行的具體有目的行為分類 */
  purposeKind: NpcPurposeKind | null
  /** 當前具體行為描述（供對話面板與人員清單與畫面站位 100% 同步） */
  purposeText: string | null
  /** 抵達目標後應面向的方向 */
  purposeFaceDir: HeroDirection | null
  /** 當前佔用的 POI 座標鍵，避免多個 NPC 擠在同一格重疊 */
  purposeSpotKey: string | null
  /** 待到達的目的點資訊（正在走過去途中） */
  pendingPurpose: AreaPurposeSpot | null
  homeX: number
  homeY: number
  fx: number
  fy: number
  dir: HeroDirection
  walking: boolean
  state: 'idle' | 'walk' | 'chat' | 'work' | 'play' | 'chase' | 'flee' | 'fight'
  timer: number
  path: Vec2[]
  speed: number
  bubble: string | null
  lastBubble: string | null
  bubbleTimer: number
  /** 正在禮貌面向主角致意的剩餘秒數（到期即恢復自由漫步，絕不永久定身） */
  greetTimer: number
  /** 致意結束後的冷卻秒數（冷卻期間不再因主角靜止而停步） */
  greetCooldown: number
  chatPartnerId: string | null
  engageMonsterId: string | null
  fleeFromId: string | null
  combatCooldown: number
  /** 尋路失敗後的冷卻秒數（避免樹林／障礙隔開時 60fps 反覆跑 A* 燒滿手機 CPU） */
  repathCooldown?: number
  /** 跟隨主人或隊長時的距離遲滯狀態（避免在門檻邊界微幅抖動） */
  following?: boolean
  seedState: number
}

function nextRand(agent: NpcSimAgent): number {
  // 輕量確定性 LCG，每隻 NPC 獨立演進、不污染遊戲主 RNG
  agent.seedState = (Math.imul(agent.seedState, 1664525) + 1013904223) >>> 0
  return agent.seedState / 0x100000000
}

function hashId(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h || 1
}

function speedForRole(role: NpcSimRole): number {
  if (role === 'child') return 1.28
  if (role === 'staff') return 0.62
  if (role === 'adventurer') return 0.98
  if (role === 'special') return 0.78
  return 0.82
}

/** 同步／建立當前區域所有 NPC 的自主仿真代理（保留已在場 NPC 的即時位置，不瞬移重置） */
export function syncNpcAgents(
  prev: Map<string, NpcSimAgent>,
  seeds: readonly NpcSimSeed[],
): Map<string, NpcSimAgent> {
  const next = new Map<string, NpcSimAgent>()
  for (const s of seeds) {
    const existing = prev.get(s.id)
    const isAdv = s.isAdventurer ?? (s.role === 'adventurer')
    const squadKey = s.squadKey ?? null
    const followMasterId = s.followMasterId ?? null
    const followLeaderId = s.followLeaderId ?? null
    const isBard = !!s.isBard
    if (existing) {
      existing.role = s.role
      existing.subRole = s.subRole
      existing.classId = s.classId
      existing.level = Math.max(1, s.level ?? existing.level ?? 1)
      existing.hostile = !!s.hostile
      existing.isAdventurer = isAdv
      existing.squadKey = squadKey
      existing.followMasterId = followMasterId
      existing.followLeaderId = followLeaderId
      existing.isBard = isBard
      existing.anchored = !!s.anchored
      existing.working = !!s.working
      if (!existing.working) {
        existing.workAnimTimer = 0
        if (existing.state === 'work') existing.state = 'idle'
      }
      existing.homeX = s.x + 0.5
      existing.homeY = s.y + 0.5
      next.set(s.id, existing)
      continue
    }
    const seedState = hashId(s.id)
    const dirs: HeroDirection[] = ['down', 'left', 'right', 'up']
    const agent: NpcSimAgent = {
      id: s.id,
      role: s.role,
      subRole: s.subRole,
      classId: s.classId,
      level: Math.max(1, s.level ?? 1),
      hostile: !!s.hostile,
      isAdventurer: isAdv,
      squadKey,
      followMasterId,
      followLeaderId,
      isBard,
      anchored: !!s.anchored,
      working: !!s.working,
      workAnimTimer: 0,
      workAnimFrame: 0,
      workAnimTick: 0,
      purposeKind: null,
      purposeText: null,
      purposeFaceDir: null,
      purposeSpotKey: null,
      pendingPurpose: null,
      homeX: s.x + 0.5,
      homeY: s.y + 0.5,
      fx: s.x + 0.5,
      fy: s.y + 0.5,
      dir: s.anchored ? 'down' : dirs[seedState % dirs.length]!,
      walking: false,
      state: 'idle',
      timer: 1.8 + (seedState % 3600) / 1000,
      path: [],
      speed: speedForRole(s.role),
      bubble: null,
      lastBubble: null,
      bubbleTimer: 0,
      greetTimer: 0,
      greetCooldown: 0,
      chatPartnerId: null,
      engageMonsterId: null,
      fleeFromId: null,
      combatCooldown: 0,
      seedState,
    }
    next.set(s.id, agent)
  }
  return next
}

// ======================== 有目的行為 POI 掃描與即時狀態表 ========================

const liveNpcPurposes = new Map<string, Map<string, string>>()

/** 查詢某 NPC 此刻在當前地圖上正在執行的具體有目的行為（供對話框／人員列表與站位 100% 同步） */
export function getLiveNpcPurpose(areaKey: string, npcId: string): string | undefined {
  return liveNpcPurposes.get(areaKey)?.get(npcId)
}

/** 寫入或更新 NPC 的即時目的描述 */
function recordLiveNpcPurpose(areaKey: string, npcId: string, text: string | null): void {
  if (!text) {
    liveNpcPurposes.get(areaKey)?.delete(npcId)
    return
  }
  let bucket = liveNpcPurposes.get(areaKey)
  if (!bucket) {
    if (liveNpcPurposes.size > 16) liveNpcPurposes.clear()
    bucket = new Map<string, string>()
    liveNpcPurposes.set(areaKey, bucket)
  }
  bucket.set(npcId, text)
}

/** 換圖或重置時清空即時目的快取 */
export function clearLiveNpcPurposes(areaKey?: string): void {
  if (areaKey) liveNpcPurposes.delete(areaKey)
  else liveNpcPurposes.clear()
}

type IndoorVenueKind = 'tavern' | 'guild' | 'inn' | 'temple' | 'smithy' | 'tailor' | 'jeweler' | 'magic' | 'brothel' | 'shop' | 'other'

const indoorVenueCache = new WeakMap<Area, IndoorVenueKind>()
function detectIndoorVenue(area: Area): IndoorVenueKind {
  const hit = indoorVenueCache.get(area)
  if (hit) return hit
  let venue: IndoorVenueKind = 'other'
  const kinds = new Set<CellKind>()
  for (const c of area.cells) kinds.add(c.kind)
  if (kinds.has('tavern') || area.name.includes('酒館') || area.name.includes('酒馆') || area.key.includes('_t_in')) venue = 'tavern'
  else if (kinds.has('guild') || area.name.includes('公會') || area.name.includes('公会') || area.key.includes('_g_in')) venue = 'guild'
  else if (kinds.has('inn') || area.name.includes('旅店') || area.name.includes('旅舍') || area.key.includes('_i_in')) venue = 'inn'
  else if (kinds.has('temple') || area.name.includes('神殿') || area.name.includes('祈禱') || area.name.includes('教堂') || area.key.includes('_c_in')) venue = 'temple'
  else if (kinds.has('smithy') || area.name.includes('鐵匠') || area.name.includes('铁匠') || area.key.includes('_f_in')) venue = 'smithy'
  else if (kinds.has('tailor') || area.name.includes('裁縫') || area.name.includes('裁缝') || area.key.includes('_d_in')) venue = 'tailor'
  else if (kinds.has('jeweler') || area.name.includes('珠寶') || area.name.includes('珠宝') || area.key.includes('_j_in')) venue = 'jeweler'
  else if (kinds.has('magic') || area.name.includes('魔法') || area.key.includes('_m_in')) venue = 'magic'
  else if (kinds.has('brothel') || area.name.includes('娼館') || area.name.includes('暗香') || area.key.includes('_b_in')) venue = 'brothel'
  else if (kinds.has('shop') || kinds.has('bakery') || kinds.has('butcher') || kinds.has('apothecary') || area.name.includes('店') || area.name.includes('鋪')) venue = 'shop'
  indoorVenueCache.set(area, venue)
  return venue
}

const OUTDOOR_SHOPFRONT_KINDS = new Set<CellKind>([
  'shop', 'smithy', 'bakery', 'butcher', 'tailor', 'jeweler', 'magic', 'apothecary', 'cobbler',
  'tavern', 'guild', 'temple', 'inn', 'brothel', 'bank', 'stable', 'bathhouse',
])

const areaPurposeSpotCache = new WeakMap<Area, AreaPurposeSpot[]>()

/** 掃描地圖上所有有明確意義的駐足互動點（木桌旁、吧台前、攤位前、公告欄前、貨架前、壁爐旁、商鋪門前、噴泉／水井／河岸邊） */
export function collectAreaPurposeSpots(area: Area): AreaPurposeSpot[] {
  const hit = areaPurposeSpotCache.get(area)
  if (hit) return hit

  const spots: AreaPurposeSpot[] = []
  const isCamp = area.key.startsWith('camp/')
  if (area.kind !== 'settlement' && area.kind !== 'home' && !area.indoor && !isCamp) {
    areaPurposeSpotCache.set(area, spots)
    return spots
  }

  const w = area.width
  const h = area.height
  const seenKey = new Set<string>()
  const addSpot = (
    kind: NpcPurposeKind,
    x: number,
    y: number,
    sx: number,
    sy: number,
    faceDir: HeroDirection,
    targetCellKind: CellKind,
    targetName?: string,
  ) => {
    if (!isPointWalkable(area, sx, sy, 0.22)) return
    const key = `${kind}:${x},${y}@${Math.round(sx * 10)},${Math.round(sy * 10)}`
    if (seenKey.has(key)) return
    seenKey.add(key)
    spots.push({ key, kind, x, y, standX: sx, standY: sy, faceDir, targetCellKind, targetName })
  }

  const ortho: readonly [number, number, HeroDirection][] = [
    [0, 1, 'up'],
    [-1, 0, 'right'],
    [1, 0, 'left'],
    [0, -1, 'down'],
  ]

  let waterCount = 0
  let plazaCount = 0

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = area.cells[y * w + x]
      if (!c) continue
      const ck = c.kind

      // 1) 木桌：四鄰可通行格皆可作為圍桌站位，自動面朝木桌
      if (ck === 'table') {
        for (const [dx, dy, face] of ortho) {
          const nx = x + dx
          const ny = y + dy
          const nc = cellAt(area, nx, ny)
          if (!nc || !walkable(nc) || nc.kind === 'counter' || nc.kind === 'bed') continue
          addSpot('table', x, y, nx + 0.5, ny + 0.5, face, ck, c.name)
        }
        continue
      }

      // 2) 吧台／前台：客人站在南側（或相鄰非吧台可走格）面向吧台點酒／問事
      if (ck === 'counter') {
        const south = cellAt(area, x, y + 1)
        if (south && walkable(south) && south.kind !== 'counter') {
          addSpot('counter', x, y, x + 0.5, y + 1.42, 'up', ck, c.name)
        } else {
          for (const [dx, dy, face] of ortho) {
            const nc = cellAt(area, x + dx, y + dy)
            if (nc && walkable(nc) && nc.kind !== 'counter' && nc.kind !== 'tavern' && nc.kind !== 'inn' && nc.kind !== 'guild') {
              addSpot('counter', x, y, x + dx + 0.5, y + dy + 0.5, face, ck, c.name)
              break
            }
          }
        }
        continue
      }

      // 3) 委託公告欄：站在正前方（優先南側）面朝公告欄細看委託
      if (ck === 'board') {
        for (const [dx, dy, face] of ortho) {
          const nc = cellAt(area, x + dx, y + dy)
          if (nc && walkable(nc)) {
            addSpot('board', x, y, x + dx + 0.5, y + dy + 0.5, face, ck, c.name)
            if (dx === 0 && dy === 1) {
              // 公告欄正前方稍微左右錯開也可多站一位冒險者
              addSpot('board', x, y, x + 0.25, y + 1.52, 'up', ck, c.name)
              addSpot('board', x, y, x + 0.78, y + 1.52, 'up', ck, c.name)
            }
            break
          }
        }
        continue
      }

      // 4) 貨架／書架、壁爐、酒桶、噴泉、水井、長休營地篝火吊鍋(safe)與兵器架：鄰格駐足並面向目標
      if (ck === 'shelf' || ck === 'fireplace' || ck === 'barrel' || ck === 'fountain' || ck === 'well' || (isCamp && (ck === 'safe' || ck === 'weapon_rack' || ck === 'cart'))) {
        const pKind: NpcPurposeKind = (ck === 'safe' || ck === 'weapon_rack' || ck === 'cart') ? 'fireplace' : ck
        const maxSides = (ck === 'fountain' || ck === 'well' || ck === 'safe') ? 4 : 2
        let added = 0
        for (const [dx, dy, face] of ortho) {
          if (added >= maxSides) break
          const nc = cellAt(area, x + dx, y + dy)
          if (!nc || !walkable(nc) || nc.kind === 'counter' || nc.kind === 'bed') continue
          addSpot(pKind, x, y, x + dx + 0.5, y + dy + 0.5, face, ck, c.name)
          added++
        }
        continue
      }

      // 5) 室外市集攤位／廊簷商鋪：客人站在攤位正前方南側（絕不與攤主重疊），面朝北挑菜／買東西
      if (ck === 'stall' && !area.indoor) {
        const south = cellAt(area, x, y + 1)
        if (south && walkable(south) && south.kind !== 'stall') {
          addSpot('stall', x, y, x + 0.5, y + 1.48, 'up', ck, c.name)
        } else {
          for (const [dx, dy, face] of ortho) {
            const nc = cellAt(area, x + dx, y + dy)
            if (nc && walkable(nc) && nc.kind !== 'stall') {
              addSpot('stall', x, y, x + dx + 0.5, y + dy + 0.5, face, ck, c.name)
              break
            }
          }
        }
        continue
      }

      // 6) 室內神殿祭壇：信徒與冒險者面朝神像祈禱
      if (ck === 'temple' && area.indoor) {
        const south = cellAt(area, x, y + 1)
        if (south && walkable(south)) addSpot('temple', x, y, x + 0.5, y + 1.55, 'up', ck, c.name)
        const s2 = cellAt(area, x, y + 2)
        if (s2 && walkable(s2)) addSpot('temple', x, y, x + 0.5, y + 2.45, 'up', ck, c.name)
        continue
      }

      // 7) 室外商鋪與功能建築門前：駐足打量櫥窗／整理行裝準備進店
      if (!area.indoor && OUTDOOR_SHOPFRONT_KINDS.has(ck)) {
        const south = cellAt(area, x, y + 1)
        if (south && walkable(south) && !OUTDOOR_SHOPFRONT_KINDS.has(south.kind)) {
          addSpot('shopfront', x, y, x + 0.5, y + 1.45, 'up', ck, c.name || cellName(ck))
        } else if (walkable(c)) {
          addSpot('shopfront', x, y, x + 0.5, y + 0.62, 'up', ck, c.name || cellName(ck))
        }
        continue
      }

      // 8) 室外石橋與臨水觀景點（稀疏採樣，避免過密）
      if (!area.indoor && ck === 'bridge' && (x + y) % 2 === 0 && waterCount < 10) {
        addSpot('bridge', x, y, x + 0.5, y + 0.5, 'down', ck, c.name)
        waterCount++
        continue
      }
      if (!area.indoor && (ck === 'floor' || ck === 'plaza') && (x * 7 + y * 13) % 5 === 0 && waterCount < 14) {
        for (const [dx, dy, face] of ortho) {
          if (cellAt(area, x + dx, y + dy)?.kind === 'water') {
            addSpot('water_edge', x, y, x + 0.5, y + 0.5, face, ck, '河岸')
            waterCount++
            break
          }
        }
        continue
      }

      // 9) 室外廣場（稀疏採樣數個駐足點）
      if (!area.indoor && ck === 'plaza' && (x % 3 === 1 && y % 3 === 1) && plazaCount < 8) {
        addSpot('plaza', x, y, x + 0.5, y + 0.5, 'down', ck, c.name)
        plazaCount++
      }
    }
  }

  areaPurposeSpotCache.set(area, spots)
  return spots
}

function pickFrom<T>(arr: readonly T[], r: number): T {
  return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))]!
}

/** 依地圖語境、NPC 身分與目前目標 POI 產生真實且有目的的活動文案（絕不出現「一個人靜靜地站著」） */
export function describePurposeSpot(
  area: Area,
  agent: Pick<NpcSimAgent, 'role' | 'subRole' | 'isAdventurer' | 'isBard' | 'classId'>,
  spot: AreaPurposeSpot,
  roll: number,
): string {
  const isAdv = agent.isAdventurer || agent.role === 'adventurer'
  const isNoble = agent.subRole === 'noble' || agent.subRole === 'royal'
  const isPriest = agent.subRole === 'priest'
  const isCamp = area.key.startsWith('camp/')
  const venue = area.indoor ? detectIndoorVenue(area) : 'other'

  if (isCamp) {
    if (spot.kind === 'table') {
      return pickFrom([
        '坐在骰子棋盤桌旁搖晃木骰，笑邀同伴來一局',
        '趴在骰子棋盤旁盤算點數走勢，興致勃勃',
      ], roll)
    }
    if (spot.kind === 'board') {
      return pickFrom([
        '站在營地編隊案前研究路線與明日輪換陣容',
        '俯身清點營地行軍地圖與後勤物資清單',
      ], roll)
    }
    if (spot.kind === 'fireplace') {
      if (spot.targetCellKind === 'weapon_rack') return '在兵器架前仔細擦拭刀鋒、保養護甲扣帶'
      if (spot.targetCellKind === 'cart') return '靠在補給篷車旁清點口糧與清水'
      return agent.isBard
        ? '靠在暖火邊輕撥琴弦，哼起悠揚的營地夜曲'
        : pickFrom([
            '守在烹飪灶火旁照看熱湯火候，香氣四溢',
            '圍在暖爐篝火旁烤手歇腳、和大家談天說地',
          ], roll)
    }
    if (spot.kind === 'shelf') return '在書架前翻看旅途札記與風物見聞'
    if (spot.kind === 'barrel') return '靠在酒桶旁給大夥兒倒上溫熱麥酒與果飲'
    return '在寬敞營地裡舒展筋骨、和同伴自在閒聊'
  }

  switch (spot.kind) {
    case 'stall':
      if (isAdv) {
        return pickFrom([
          '在市集攤位前採買遠行口糧與乾糧',
          '站在攤位前挑選新鮮果蔬與旅途補給',
          '在攤位前向攤主詢價置辦行糧',
        ], roll)
      }
      if (isNoble) return '在攤位前細挑今日最上乘的新鮮貨色'
      return pickFrom([
        '在市集攤位前仔細挑選今日鮮菜與食材',
        '站在攤位前與攤主討價還價買菜',
        '在攤位前查看今日剛擺出的鮮貨',
      ], roll)

    case 'table':
      if (venue === 'tavern') {
        if (agent.isBard || agent.classId === 'bard') return '在酒館木桌旁輕撥琴弦、聽眾人說著見聞'
        if (isAdv) {
          return pickFrom([
            '在酒館木桌旁舉杯喝麥酒歇腳',
            '在木桌前盤點戰利品並和熟人交換委託情報',
            '在酒館桌旁享用熱餐、養精蓄銳',
          ], roll)
        }
        return pickFrom([
          '在酒館木桌旁小酌麥酒解解乏',
          '在木桌前邊吃熱飯邊聽大夥兒聊家常',
        ], roll)
      }
      if (venue === 'guild') {
        return isAdv
          ? pickFrom(['在公會木桌前攤開地圖商議委託路線', '在桌旁核對委託單與清點隨身補給'], roll)
          : '在公會桌案前填寫要張貼的委託單'
      }
      if (venue === 'inn') {
        return isAdv
          ? pickFrom(['在旅店大廳木桌旁歇腳整頓行囊', '在長桌前吃口熱飯、盤算明日出發時辰'], roll)
          : '在旅店木桌旁喝茶歇腳、打聽過客消息'
      }
      if (venue === 'temple') {
        return '在祈禱長椅旁合十靜心默禱'
      }
      if (venue === 'tailor') return '在展示台前細看布料紋理與成衣做工'
      if (venue === 'smithy') return '在陳列桌前檢視新鍛出的兵刃鋒口'
      return pickFrom(['在桌案前仔細端詳陳列物品', '在木桌旁歇腳整理隨身物件'], roll)

    case 'counter':
      if (venue === 'tavern') {
        return pickFrom([
          '在吧台前向酒保點酒並打聽城內風聲',
          '靠在吧台前結帳順口問起近郊新消息',
        ], roll)
      }
      if (venue === 'guild') {
        return isAdv
          ? pickFrom(['在公會櫃台前詢問委託細節與報酬', '在櫃台前登記剛完成的委託交差'], roll)
          : '在公會櫃台前向職員說明委託需求'
      }
      if (venue === 'inn') return '在旅店前台打聽客房與城鎮近況'
      return '在櫃台前向掌櫃詢價採買物資'

    case 'board':
      return isAdv
        ? pickFrom([
            '在委託公告欄前細看今日懸賞與賞金',
            '站在公告欄前盤算下一樁要接的委託',
            '逐條查閱公告欄上的魔物討伐與護送任務',
          ], roll)
        : pickFrom([
            '站在公告欄前閱讀城鎮告示與招工單',
            '在公告欄前留意近期商路與物價通告',
          ], roll)

    case 'shelf':
      if (venue === 'magic') return '在藥劑與卷軸架前仔細辨認魔法物品'
      if (venue === 'tailor') return '在布匹貨架前比對衣料顏色與手感'
      if (venue === 'jeweler') return '在展櫃貨架前鑑賞寶石與飾品成色'
      return isAdv
        ? '在貨架前比對補給藥水與遠行裝備'
        : '在貨架前精挑細選日常所需貨物'

    case 'fireplace':
      return pickFrom([
        '在壁爐旁烤火暖身、靜心整理思緒',
        '靠在暖爐邊烘乾衣角順便歇口氣',
      ], roll)

    case 'barrel':
      return venue === 'tavern'
        ? '在酒桶旁端詳酒館剛開封的新釀麥酒'
        : '在木桶貨堆旁查看剛運抵的存貨'

    case 'temple':
      return isPriest
        ? '在神像前整理供品並低聲誦念祈福經文'
        : isAdv
          ? '在神像前靜心祈求下一次冒險平安歸來'
          : '在神像前點燭默禱、祈願家人安康'

    case 'shopfront': {
      const ck = spot.targetCellKind
      if (ck === 'smithy') return isAdv ? '在鐵匠鋪門前打量新打的兵刃與護甲' : '在鐵匠鋪外看著火光聽打鐵聲'
      if (ck === 'bakery') return '在麵包房門前聞香挑選剛出爐的熱麵包'
      if (ck === 'butcher') return '在肉鋪門前查看今日鮮肉與燻腸成色'
      if (ck === 'apothecary' || ck === 'magic') return isAdv ? '在店門前盤算添置療傷藥水與卷軸' : '在鋪子門前打量架上的藥瓶與草藥'
      if (ck === 'tailor') return '在裁縫鋪櫥窗前欣賞新上架的衣裳'
      if (ck === 'jeweler') return '在珠寶店門前打量櫥窗裡閃亮的飾品'
      if (ck === 'tavern') return '在酒館門前聽著裡頭笑鬧聲準備進去歇腳'
      if (ck === 'guild') return isAdv ? '在冒險者公會門前整理裝備準備接活' : '在公會門前留意往來冒險者與布告'
      if (ck === 'temple') return '在神殿台階前整頓衣襟、準備入內祈禱'
      if (ck === 'inn') return '在旅店門前整理行囊、盤算今晚落腳處'
      if (ck === 'stable') return '在馬廄外查看健馬與商旅車馬動向'
      return `在${spot.targetName || cellName(ck)}門前駐足打量貨色與價錢`
    }

    case 'fountain':
      return isAdv
        ? '在噴泉旁歇腳擦汗並檢視隨身裝備'
        : '在噴泉邊乘涼歇腳、留意廣場往來行人'

    case 'well':
      return '在水井邊打水潤喉、稍作停歇'

    case 'bridge':
    case 'water_edge':
      return isAdv
        ? '站在河岸石橋邊吹風、盤算下一趟出城路線'
        : '憑欄望著河面水勢、靜心整理今日瑣事'

    case 'plaza':
      if (agent.isBard || agent.classId === 'bard') return '在廣場旁試撥琴弦準備獻唱一曲'
      return isAdv
        ? '在廣場一側靜立觀察街頭動靜並盤算行程'
        : '在廣場旁駐足聽著市集喧鬧、盤算接下來去處'

    default:
      return isAdv
        ? '沿街巡看各處商鋪與市集準備採買補給'
        : '沿街緩步趕往下一處辦事'
  }
}

/** 抵達特定 POI 時冒出的簡短貼景氣泡（4–12 字，讓站位、氣泡與目的文案完全一致） */
function pickPurposeBubble(area: Area, agent: NpcSimAgent, spot: AreaPurposeSpot, roll: number): string | null {
  const isCamp = area.key.startsWith('camp/')
  if (isCamp) {
    if (agent.isBard && roll < 0.45) {
      return pickFrom(['♪ 夜風輕吹爐火暖～', '♪ 敬今夜與明日的旅途～', '調個弦，等會兒給大家唱一曲！'], roll)
    }
    const campPool: readonly string[] = (() => {
      switch (spot.kind) {
        case 'table':
          return ['誰來和我搖兩把骰子？', '這局快艇我手氣正旺！', '坐下玩一把放鬆下嘛～', '看我這把擲出大順子！']
        case 'board':
          return ['明早換誰上場比較穩？', '營地補給清點完畢～', '把這條行軍路線標清楚']
        case 'fireplace':
          return spot.targetCellKind === 'weapon_rack'
            ? ['把兵刃磨亮，明天好用', '護甲扣帶再緊一緊']
            : ['這鍋燉湯越熬越香了！', '烤烤火真暖和呀～', '剛切好鮮菜，誰想試菜？', '夜色真美，好好歇一晚']
        case 'barrel':
          return ['來杯暖身麥酒不？', '這桶果酒醇香得很']
        case 'shelf':
          return ['睡前翻兩頁遊記真愜意', '記下今天的冒險見聞']
        default:
          return ['今晚營地真寬敞舒服～', '明天也要一起加油啊！']
      }
    })()
    return pickFrom(campPool, roll)
  }
  const venue = area.indoor ? detectIndoorVenue(area) : 'other'
  const isAdv = agent.isAdventurer || agent.role === 'adventurer'
  const pool: readonly string[] = (() => {
    switch (spot.kind) {
      case 'stall':
        return isAdv
          ? ['買點乾糧路上吃', '老闆，這果子怎麼賣？', '挑點新鮮口糧補貨', '這攤的貨看著挺不錯']
          : ['這批鮮菜水靈得很', '老闆，稱兩斤這個', '比昨天便宜了些嘛', '挑幾樣今晚做菜用']
      case 'table':
        if (venue === 'tavern') return ['這杯麥酒夠順口', '先歇腳吃口熱飯', '聽說城外又有委託了', '乾杯，辛苦一整天啦']
        if (venue === 'guild') return ['這條路線應該最穩妥', '先把補給清單對一遍', '這單委託報酬真不錯']
        if (venue === 'inn') return ['終於能坐下喘口氣了', '今晚好好睡上一覺', '旅店燉湯味道真香']
        if (venue === 'temple') return ['願聖光護佑一路平安', '心裡頓時安靜了許多']
        return ['這件做工確實精細', '仔細挑挑哪樣更合手']
      case 'counter':
        if (venue === 'tavern') return ['老闆，來杯麥酒！', '最近城裡有啥新鮮事？', '今天燉的什麼熱湯？']
        if (venue === 'guild') return ['我想接這張委託單', '麻煩幫忙核對一下報酬']
        if (venue === 'inn') return ['掌櫃，今晚還有空房嗎？', '打聽一下近郊路況']
        return ['掌櫃，這件怎麼算？', '麻煩幫我包起來']
      case 'board':
        return isAdv
          ? ['看看今天有啥好委託', '這張懸賞賞金真高', '接個近郊清剿試試手', '剛貼了張新任務單']
          : ['瞧瞧鎮上出了啥新告示', '最近商路好像挺太平']
      case 'shelf':
        return ['比對一下這瓶藥水', '這架上貨色挺齊全', '備兩樣路上用得著的']
      case 'fireplace':
        return ['烤烤火真暖和呀', '爐火邊歇著最舒服']
      case 'temple':
        return ['祈願明日平安順利', '在神像前靜心片刻']
      case 'shopfront':
        return spot.targetCellKind === 'smithy'
          ? ['這把劍打得真亮堂', '該抽空來修修護甲了']
          : spot.targetCellKind === 'bakery'
            ? ['剛出爐的麵包真香！', '買條熱麵包帶著吃']
            : ['進去瞧瞧有啥好貨', '看看今天新上了什麼']
      case 'fountain':
      case 'well':
        return ['洗把臉清醒清醒', '在噴泉邊歇一會兒']
      case 'bridge':
      case 'water_edge':
        return ['河風吹著真舒坦', '望著河水理理思緒']
      default:
        return []
    }
  })()
  if (!pool.length) return null
  return pickFrom(pool, roll)
}

/** 計算某個目的點對某 NPC 的吸引力權重（避免隨機亂挑，並自動過濾已打烊無攤主的夜間空攤） */
function scorePurposeSpot(
  area: Area,
  agent: NpcSimAgent,
  spot: AreaPurposeSpot,
  occupiedCounts: Map<string, number>,
  hasOpenStallVendors: boolean,
): number {
  const isAdv = agent.isAdventurer || agent.role === 'adventurer'
  const venue = area.indoor ? detectIndoorVenue(area) : 'other'

  // 夜間攤主全都收攤回家時，路人不再跑去黑漆漆的空攤買東西
  if (spot.kind === 'stall' && !hasOpenStallVendors) return 0

  const isCamp = area.key.startsWith('camp/')
  let w = 1
  if (isCamp) {
    if (spot.kind === 'table') w = 8.5
    else if (spot.kind === 'fireplace') w = 8.0
    else if (spot.kind === 'board') w = 5.0
    else if (spot.kind === 'barrel' || spot.kind === 'shelf') w = 3.5
    else w = 2.0
  } else if (area.indoor) {
    if (venue === 'tavern') {
      if (spot.kind === 'table') w = 9
      else if (spot.kind === 'counter') w = 5.5
      else if (spot.kind === 'fireplace') w = 2.5
      else if (spot.kind === 'barrel') w = 1.5
      else w = 1
    } else if (venue === 'guild') {
      if (spot.kind === 'board') w = isAdv ? 10 : 4
      else if (spot.kind === 'counter') w = 6
      else if (spot.kind === 'table') w = 5.5
      else if (spot.kind === 'fireplace' || spot.kind === 'shelf') w = 1.5
    } else if (venue === 'inn') {
      if (spot.kind === 'table') w = 7
      else if (spot.kind === 'fireplace') w = 4.5
      else if (spot.kind === 'counter') w = 4
      else if (spot.kind === 'shelf') w = 2
    } else if (venue === 'temple') {
      if (spot.kind === 'temple') w = 9
      else if (spot.kind === 'table') w = 5
      else w = 1.5
    } else {
      if (spot.kind === 'shelf') w = 7
      else if (spot.kind === 'table') w = 5.5
      else if (spot.kind === 'counter') w = 5
      else w = 1.5
    }
  } else {
    // 室外城鎮街區：攤位購物、公告欄看懸賞、商鋪門前挑貨、噴泉／橋邊歇腳
    if (spot.kind === 'stall') w = isAdv ? 6.5 : 8.5
    else if (spot.kind === 'board') w = isAdv ? 9.5 : 2.8
    else if (spot.kind === 'shopfront') {
      w = isAdv && (spot.targetCellKind === 'smithy' || spot.targetCellKind === 'guild' || spot.targetCellKind === 'tavern' || spot.targetCellKind === 'apothecary' || spot.targetCellKind === 'magic')
        ? 7.5
        : 4.5
    } else if (spot.kind === 'fountain' || spot.kind === 'well') w = 3.2
    else if (spot.kind === 'bridge' || spot.kind === 'water_edge') w = 2.6
    else if (spot.kind === 'plaza') w = (agent.isBard || agent.classId === 'bard') ? 6.5 : 1.6
  }

  // 距離越近越自然（避免橫跨整張 60 格大地圖長途奔襲；長休營地允許跨廳串門）
  const dist = Math.hypot(spot.standX - agent.fx, spot.standY - agent.fy)
  const maxDist = isCamp ? 20 : area.indoor ? 14 : 13
  if (dist > maxDist) return 0
  if (dist < 0.35 && spot.key === agent.purposeSpotKey) return 0
  const distFactor = 1 / (1 + dist * 0.22)

  // 避免多個 NPC 疊在同一格上
  const occ = occupiedCounts.get(spot.key) ?? 0
  const crowdFactor = occ === 0 ? 1 : occ === 1 ? 0.12 : 0.01

  return w * distFactor * crowdFactor
}

function pickPurposeTarget(
  area: Area,
  agent: NpcSimAgent,
  allAgents: readonly NpcSimAgent[],
  spots: readonly AreaPurposeSpot[],
  pathBudget?: { left: number },
): { spot: AreaPurposeSpot; path: Vec2[] } | null {
  if (!spots.length) return null
  const occupied = new Map<string, number>()
  let hasOpenStallVendors = false
  for (const other of allAgents) {
    if (other.anchored && other.working) hasOpenStallVendors = true
    if (other.id === agent.id) continue
    if (other.purposeSpotKey) occupied.set(other.purposeSpotKey, (occupied.get(other.purposeSpotKey) ?? 0) + 1)
    if (other.pendingPurpose) occupied.set(other.pendingPurpose.key, (occupied.get(other.pendingPurpose.key) ?? 0) + 1)
  }

  const scored: { spot: AreaPurposeSpot; w: number }[] = []
  let totalW = 0
  for (const sp of spots) {
    const w = scorePurposeSpot(area, agent, sp, occupied, hasOpenStallVendors)
    if (w > 0) {
      scored.push({ spot: sp, w })
      totalW += w
    }
  }
  if (!scored.length || totalW <= 0) return null

  // 最多嘗試 4 個按權重抽出的候選點，找到一條順暢可達的路徑
  for (let attempt = 0; attempt < Math.min(4, scored.length); attempt++) {
    if (pathBudget) {
      if (pathBudget.left <= 0) return null
      pathBudget.left--
    }
    let roll = nextRand(agent) * totalW
    let chosenIdx = scored.length - 1
    for (let i = 0; i < scored.length; i++) {
      roll -= scored[i]!.w
      if (roll <= 0) {
        chosenIdx = i
        break
      }
    }
    const pick = scored.splice(chosenIdx, 1)[0]!
    totalW -= pick.w
    const spot = pick.spot
    const path = findSmoothPath(
      area,
      { x: agent.fx, y: agent.fy },
      { x: spot.standX, y: spot.standY },
      { radius: 0.22, maxNodes: 260, allowGoalSnap: true },
    )
    if (path && path.length) return { spot, path }
  }
  return null
}

function findNearestPurposeSpot(spots: readonly AreaPurposeSpot[], fx: number, fy: number, maxDist = 0.85): AreaPurposeSpot | null {
  let best: AreaPurposeSpot | null = null
  let bestD = maxDist
  for (const sp of spots) {
    const d = Math.hypot(sp.standX - fx, sp.standY - fy)
    if (d <= bestD) {
      bestD = d
      best = sp
    }
  }
  return best
}

/** 駐守攤主／掌櫃專屬的攤前小範圍踱步：只在自己攤位正面左右走動理貨與迎客，絕不離開自己的攤位（<= 1.0 格） */
function pickStallPacePath(area: Area, agent: NpcSimAgent, pathBudget?: { left: number }): Vec2[] | null {
  const candidates: Vec2[] = []
  // 優先沿自己攤位正面左右小幅踱步，偶爾向前邁半步招呼路人，絕不繞去別家攤位
  const offsets: readonly [number, number][] = [
    [-0.72, 0.14],
    [0.72, 0.14],
    [-0.52, 0.42],
    [0.52, 0.42],
    [0.0, 0.48],
    [-0.82, 0.0],
    [0.82, 0.0],
    [0.0, 0.0],
  ]
  for (const [ox, oy] of offsets) {
    const tx = agent.homeX + ox
    const ty = agent.homeY + oy
    if (Math.hypot(tx - agent.fx, ty - agent.fy) < 0.36) continue
    if (Math.hypot(tx - agent.homeX, ty - agent.homeY) > 1.0) continue
    if (!isPointWalkable(area, tx, ty, 0.2)) continue
    candidates.push({ x: tx, y: ty })
  }
  // 打亂候選順序並挑第一個直線或近距可達的點
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(agent) * (i + 1))
    const tmp = candidates[i]!; candidates[i] = candidates[j]!; candidates[j] = tmp
  }
  for (const pt of candidates.slice(0, 4)) {
    if (pathBudget) {
      if (pathBudget.left <= 0) return null
      pathBudget.left--
    }
    const path = findSmoothPath(area, { x: agent.fx, y: agent.fy }, pt, { radius: 0.2, maxNodes: 140, allowGoalSnap: false })
    if (path && path.length) return path
  }
  return null
}

function pickWanderPath(area: Area, agent: NpcSimAgent, pathBudget?: { left: number }): Vec2[] | null {
  const radius = agent.anchored
    ? 0.65
    : agent.role === 'staff'
      ? 1.05
      : area.kind === 'dungeon'
        ? 1.8
        : area.kind === 'wild'
          ? (agent.isAdventurer ? 4.4 : 2.2)
          : agent.role === 'child'
            ? 4.6
            : agent.role === 'adventurer'
              ? 5.2
              : 4.0

  for (let tries = 0; tries < 10; tries++) {
    if (pathBudget && pathBudget.left <= 0) return null
    const angle = nextRand(agent) * Math.PI * 2
    const dist = (0.45 + nextRand(agent) * 0.55) * radius
    const tx = agent.homeX + Math.cos(angle) * dist
    const ty = agent.homeY + Math.sin(angle) * dist
    if (!isPointWalkable(area, tx, ty, 0.22)) continue
    if (pathBudget) pathBudget.left--
    const path = findSmoothPath(area, { x: agent.fx, y: agent.fy }, { x: tx, y: ty }, { radius: 0.22, maxNodes: 260, allowGoalSnap: false })
    if (path && path.length) return path
  }
  // 窄巷／室內櫃檯旁兜底：從目前位置向外均勻探測近距離可通行落點，確保不因地形狹窄永遠原地站死
  const baseAngle = nextRand(agent) * Math.PI * 2
  const fallbackDists = agent.role === 'staff' ? [0.85, 1.35, 0.55] : [1.4, 2.2, 0.85]
  for (const dist of fallbackDists) {
    for (let i = 0; i < 8; i++) {
      if (pathBudget && pathBudget.left <= 0) return null
      const ang = baseAngle + (i * Math.PI) / 4
      const tx = agent.fx + Math.cos(ang) * dist
      const ty = agent.fy + Math.sin(ang) * dist
      if (!isPointWalkable(area, tx, ty, 0.22)) continue
      if (pathBudget) pathBudget.left--
      const path = findSmoothPath(area, { x: agent.fx, y: agent.fy }, { x: tx, y: ty }, { radius: 0.22, maxNodes: 180, allowGoalSnap: false })
      if (path && path.length) return path
    }
  }
  return null
}

/** 推進一幀所有 NPC 的自主漫步、偶遇聊天、駐足張望與面對主角轉身 */
export function tickNpcAgents(
  area: Area,
  agents: Map<string, NpcSimAgent>,
  dtSec: number,
  pcPos: Vec2,
  pcMoving = false,
  clockDrivenIds?: Set<string>,
  pathBudget?: { left: number },
  newsBubbles?: NewsBubblePool,
): void {
  const dt = Math.min(0.1, Math.max(0, dtSec))
  if (dt <= 0) return

  const civicArea = area.kind === 'settlement' || area.kind === 'home' || !!area.indoor
  const newsGeneralPool = civicArea ? (newsBubbles?.general ?? cachedNewsBubbles.general) : undefined
  const newsChatPool = civicArea ? (newsBubbles?.chat ?? cachedNewsBubbles.chat) : undefined

  const list = [...agents.values()]
  const purposeSpots = collectAreaPurposeSpots(area)
  for (const a of list) {
    // 首次進入有 POI 的城鎮／室內場景時，若腳下正處於木桌／吧台／攤位／公告欄旁，立刻面向目標並同步真實目的
    if (
      !a.purposeKind
      && !a.pendingPurpose
      && !a.anchored
      && a.role !== 'staff'
      && !a.hostile
      && !a.followMasterId
      && !a.followLeaderId
      && purposeSpots.length > 0
    ) {
      const nearSpot = findNearestPurposeSpot(purposeSpots, a.fx, a.fy, 0.92)
      if (nearSpot) {
        a.purposeKind = nearSpot.kind
        a.purposeSpotKey = nearSpot.key
        a.purposeFaceDir = nearSpot.faceDir
        a.purposeText = describePurposeSpot(area, a, nearSpot, nextRand(a))
        a.dir = nearSpot.faceDir
        a.timer = area.indoor ? (5.5 + nextRand(a) * 7.5) : (4.5 + nextRand(a) * 6.5)
        recordLiveNpcPurpose(area.key, a.id, a.purposeText)
      } else {
        // 不在任何興趣點旁：盡快走向一個有目的的地方，不站在空地上發呆
        a.timer = Math.min(a.timer, 0.45 + nextRand(a) * 1.35)
      }
    }

    if (a.bubbleTimer > 0) {
      a.bubbleTimer -= dt
      if (a.bubbleTimer <= 0) {
        a.bubbleTimer = 0
        a.bubble = null
      }
    }

    if (a.combatCooldown > 0) a.combatCooldown = Math.max(0, a.combatCooldown - dt)
    if (a.greetCooldown > 0) a.greetCooldown = Math.max(0, a.greetCooldown - dt)
    if (a.repathCooldown && a.repathCooldown > 0) a.repathCooldown = Math.max(0, a.repathCooldown - dt)
    // 正在追擊怪物、逃離精英怪或激戰中的冒險者由生態循環驅動，不走日常閒逛
    if (a.state === 'chase' || a.state === 'flee' || a.state === 'fight') continue
    // 正在依世界時鐘實際追趕新座標中的 NPC 保持時鐘路線，不插播隨機漫步
    if (clockDrivenIds?.has(a.id)) continue

    // 奴隸隨從：寸步不離緊跟綁定的貴族／皇族主人（距離遲滯 startDist=1.35 / stopDist=0.85，杜絕門檻抖動；遇牆自動 A* 繞障）
    if (a.followMasterId) {
      const master = agents.get(a.followMasterId)
      if (master) {
        const dx = master.fx - a.fx
        const dy = master.fy - a.fy
        const d = Math.hypot(dx, dy)
        const startDist = 1.35
        const stopDist = 0.85
        if (a.following ? d > stopDist : d > startDist) {
          a.following = true
          const step = Math.max(a.speed, master.speed * 1.08) * dt
          const clear = hasClearLine(area, { x: a.fx, y: a.fy }, { x: master.fx, y: master.fy }, 0.22)
          if (clear) {
            a.path = []
            const moveDist = Math.min(step, Math.max(0, d - stopDist))
            const vx = (dx / d) * moveDist
            const vy = (dy / d) * moveDist
            const res = slideMove(area, { x: a.fx, y: a.fy }, vx, vy, 0.22)
            a.fx = res.pos.x
            a.fy = res.pos.y
            a.dir = dirFromVector(dx, dy, a.dir)
            a.walking = !res.blocked && moveDist > 1e-4
            a.state = a.walking ? 'walk' : 'idle'
          } else {
            if (!a.path.length && !(a.repathCooldown && a.repathCooldown > 0) && (!pathBudget || pathBudget.left > 0)) {
              if (pathBudget) pathBudget.left--
              const route = findSmoothPath(area, { x: a.fx, y: a.fy }, { x: master.fx, y: master.fy }, { radius: 0.22, maxNodes: 180 })
              if (route?.length) a.path = route
              else a.repathCooldown = 1.2
            }
            const wp = a.path[0]
            if (wp) {
              const wdx = wp.x - a.fx
              const wdy = wp.y - a.fy
              const wd = Math.hypot(wdx, wdy)
              if (wd <= step + 0.04) {
                a.fx = wp.x; a.fy = wp.y; a.path.shift()
                a.walking = true; a.state = 'walk'
              } else {
                const res = slideMove(area, { x: a.fx, y: a.fy }, (wdx / wd) * step, (wdy / wd) * step, 0.22)
                a.fx = res.pos.x; a.fy = res.pos.y
                a.dir = dirFromVector(wdx, wdy, a.dir)
                a.walking = !res.blocked; a.state = 'walk'
                if (res.blocked) a.path = []
              }
            }
          }
        } else {
          a.following = false
          a.walking = false
          a.state = 'idle'
          a.path = []
          a.dir = master.dir
        }
        continue
      }
      a.following = false
    }

    // 固定冒險者小隊隊員（如曙光勇者團、星屑三重奏）：與隊長同區時平滑結伴跟行（距離遲滯 + 停步後直接 continue 不落入隨機亂逛）
    if (a.followLeaderId) {
      const leader = agents.get(a.followLeaderId)
      if (leader) {
        const dx = leader.fx - a.fx
        const dy = leader.fy - a.fy
        const d = Math.hypot(dx, dy)
        const startDist = 1.35
        const stopDist = 0.85
        if (a.following ? d > stopDist : d > startDist) {
          a.following = true
          const step = Math.max(a.speed, leader.speed * 1.1) * dt
          const clear = hasClearLine(area, { x: a.fx, y: a.fy }, { x: leader.fx, y: leader.fy }, 0.22)
          if (clear) {
            a.path = []
            const moveDist = Math.min(step, Math.max(0, d - stopDist))
            const vx = (dx / d) * moveDist
            const vy = (dy / d) * moveDist
            const res = slideMove(area, { x: a.fx, y: a.fy }, vx, vy, 0.22)
            a.fx = res.pos.x
            a.fy = res.pos.y
            a.dir = dirFromVector(dx, dy, a.dir)
            a.walking = !res.blocked && moveDist > 1e-4
            a.state = a.walking ? 'walk' : 'idle'
          } else {
            if (!a.path.length && !(a.repathCooldown && a.repathCooldown > 0) && (!pathBudget || pathBudget.left > 0)) {
              if (pathBudget) pathBudget.left--
              const route = findSmoothPath(area, { x: a.fx, y: a.fy }, { x: leader.fx, y: leader.fy }, { radius: 0.22, maxNodes: 180 })
              if (route?.length) a.path = route
              else a.repathCooldown = 1.2
            }
            const wp = a.path[0]
            if (wp) {
              const wdx = wp.x - a.fx
              const wdy = wp.y - a.fy
              const wd = Math.hypot(wdx, wdy)
              if (wd <= step + 0.04) {
                a.fx = wp.x; a.fy = wp.y; a.path.shift()
                a.walking = true; a.state = 'walk'
              } else {
                const res = slideMove(area, { x: a.fx, y: a.fy }, (wdx / wd) * step, (wdy / wd) * step, 0.22)
                a.fx = res.pos.x; a.fy = res.pos.y
                a.dir = dirFromVector(wdx, wdy, a.dir)
                a.walking = !res.blocked; a.state = 'walk'
                if (res.blocked) a.path = []
              }
            }
          }
        } else {
          a.following = false
          a.walking = false
          a.state = 'idle'
          a.path = []
          a.dir = leader.dir
        }
        continue
      }
      a.following = false
    }

    // 主角靠近且停下時，非敵對 NPC 僅短暫禮貌停步轉身致意（~1.6秒），隨後進入冷卻並繼續自由漫步，絕不會被永久定身！
    const distToPc = Math.hypot(pcPos.x - a.fx, pcPos.y - a.fy)
    if (a.greetTimer > 0) {
      a.greetTimer = Math.max(0, a.greetTimer - dt)
      if (!pcMoving && distToPc < 1.55 && a.greetTimer > 0) {
        a.walking = false
        a.dir = dirFromVector(pcPos.x - a.fx, pcPos.y - a.fy, a.dir)
        continue
      }
      a.greetTimer = 0
      a.greetCooldown = 16
      a.timer = Math.min(a.timer, 0.45)
    } else if (!a.hostile && !pcMoving && distToPc < 1.35 && a.greetCooldown <= 0) {
      a.walking = false
      a.path = []
      a.dir = dirFromVector(pcPos.x - a.fx, pcPos.y - a.fy, a.dir)
      a.greetTimer = 1.6
      continue
    }

    // 1. 正在漫步移動中
    if ((a.state === 'walk' || a.state === 'play') && a.path.length) {
      const target = a.path[0]!
      const dx = target.x - a.fx
      const dy = target.y - a.fy
      const d = Math.hypot(dx, dy)
      const step = a.speed * dt
      if (d <= step + 0.03) {
        a.fx = target.x
        a.fy = target.y
        a.path.shift()
        if (!a.path.length) {
          a.walking = false
          a.state = 'idle'
          const arrivedSpot = a.pendingPurpose
          a.pendingPurpose = null
          if (arrivedSpot) {
            // 抵達具體有目的的點位（攤位前、木桌旁、吧台前、公告欄前、貨架前等）：面朝目標並穩穩駐足辦事
            a.purposeKind = arrivedSpot.kind
            a.purposeSpotKey = arrivedSpot.key
            a.purposeFaceDir = arrivedSpot.faceDir
            a.purposeText = describePurposeSpot(area, a, arrivedSpot, nextRand(a))
            a.dir = arrivedSpot.faceDir
            a.timer = area.indoor
              ? (7.5 + nextRand(a) * 7.5)
              : (a.role === 'child' ? 2.6 + nextRand(a) * 2.4 : 5.5 + nextRand(a) * 6.0)
            recordLiveNpcPurpose(area.key, a.id, a.purposeText)
            if (nextRand(a) < 0.48) {
              const pLine = pickPurposeBubble(area, a, arrivedSpot, nextRand(a))
              const line = pLine || pickNpcBubble({
                role: a.role,
                subRole: a.subRole,
                classId: a.classId,
                isBard: a.isBard,
                isAdventurer: a.isAdventurer,
                lastBubble: a.lastBubble,
                indoor: area.indoor,
                areaKind: area.kind,
                newsPool: newsGeneralPool,
              }, () => nextRand(a))
              a.bubble = line
              a.lastBubble = line
              a.bubbleTimer = 3.0
            }
          } else {
            if (a.anchored) {
              if (nextRand(a) < 0.72) a.dir = 'down'
              a.timer = 1.4 + nextRand(a) * 1.8
            } else {
              a.timer = (a.role === 'child' ? 0.9 : 1.5) + nextRand(a) * (a.role === 'staff' ? 2.6 : 2.2)
            }
            // 到達後偶爾冒出專屬職業／身分日常氣泡
            if (nextRand(a) < 0.42) {
              const line = pickNpcBubble({
                role: a.role,
                subRole: a.subRole,
                classId: a.classId,
                isBard: a.isBard,
                isAdventurer: a.isAdventurer,
                lastBubble: a.lastBubble,
                indoor: area.indoor,
                areaKind: area.kind,
                newsPool: newsGeneralPool,
              }, () => nextRand(a))
              a.bubble = line
              a.lastBubble = line
              a.bubbleTimer = 2.8
            }
          }
        }
      } else {
        const vx = (dx / d) * step
        const vy = (dy / d) * step
        const res = slideMove(area, { x: a.fx, y: a.fy }, vx, vy, 0.22)
        a.fx = res.pos.x
        a.fy = res.pos.y
        a.dir = dirFromVector(vx, vy, a.dir)
        a.walking = !res.blocked
        if (res.blocked) {
          a.path = []
          a.pendingPurpose = null
          a.walking = false
          a.state = 'idle'
          a.timer = 1.6 + nextRand(a) * 2.0
        }
      }
      continue
    }

    // 2. 正在偶遇聊天中
    if (a.state === 'chat') {
      a.walking = false
      a.timer -= dt
      const partner = a.chatPartnerId ? agents.get(a.chatPartnerId) : undefined
      if (partner) {
        a.dir = dirFromVector(partner.fx - a.fx, partner.fy - a.fy, a.dir)
      }
      if (a.timer <= 0 || !partner || Math.hypot(partner.fx - a.fx, partner.fy - a.fy) > 2.4) {
        a.state = 'idle'
        a.chatPartnerId = null
        a.timer = 1.5 + nextRand(a) * 2.5
      }
      continue
    }

    // 2.5 偶發職業動作短暫演出（少數時間觸發，做完 2.2～3.6 秒立刻恢復正常平靜站立，絕不鬼畜循環）
    if (a.state === 'work' && a.workAnimTimer > 0) {
      a.walking = false
      a.workAnimTimer -= dt
      a.workAnimTick += dt
      if (a.workAnimTick >= 0.95) {
        a.workAnimTick = 0
        a.workAnimFrame = a.workAnimFrame === 0 ? 1 : 0
      }
      if (a.workAnimTimer <= 0) {
        a.workAnimTimer = 0
        a.workAnimTick = 0
        a.workAnimFrame = 0
        a.state = 'idle'
        a.dir = a.anchored ? 'down' : a.dir
        a.timer = a.anchored ? (1.4 + nextRand(a) * 1.6) : (2.6 + nextRand(a) * 3.6)
      }
      continue
    }

    // 3. 待機倒數完畢 -> 攤主圍繞自己攤位自然小步踱步／轉身理貨／偶爾觸發職業動作，絕不僵直站樁也不離開攤位
    a.walking = false
    a.timer -= dt
    if (a.timer > 0) continue

    if (a.anchored) {
      const actRoll = nextRand(a)
      // ~24%：觸發一次短暫職業專屬動作（舉菜籃／托鮮魚／晃香料瓶／撥算盤），做完即切回走動或張望
      if (a.working && actRoll < 0.24) {
        a.state = 'work'
        a.dir = 'down'
        a.workAnimTimer = 2.2 + nextRand(a) * 1.1
        a.workAnimFrame = 0
        a.workAnimTick = 0
        if (nextRand(a) < 0.45 && !a.bubble) {
          const line = pickNpcBubble({
            role: 'staff',
            subRole: a.subRole ?? 'staff',
            lastBubble: a.lastBubble,
            indoor: area.indoor,
            areaKind: area.kind,
            newsPool: newsGeneralPool,
          }, () => nextRand(a))
          a.bubble = line
          a.lastBubble = line
          a.bubbleTimer = 2.6
        }
        continue
      }
      // ~50%：在自己攤位正面周邊小範圍左右踱步理貨／迎客，始終守在自家攤位前（<= 1.0 格）
      if (actRoll < 0.74 && (!pathBudget || pathBudget.left > 0)) {
        const distHome = Math.hypot(a.fx - a.homeX, a.fy - a.homeY)
        let path: Vec2[] | null
        if (distHome > 0.65) {
          if (pathBudget) pathBudget.left--
          path = findSmoothPath(area, { x: a.fx, y: a.fy }, { x: a.homeX, y: a.homeY }, { radius: 0.2, maxNodes: 140, allowGoalSnap: true })
        } else {
          path = pickStallPacePath(area, a, pathBudget)
        }
        if (path && path.length) {
          a.path = path
          a.state = 'walk'
          a.walking = true
          continue
        }
      }
      // ~26%：在攤位前自然轉身張望、回頭整理一下貨架或招呼過路人（絕不死板一直盯正前方）
      const glanceDirs: HeroDirection[] = ['down', 'left', 'right', 'up', 'down']
      a.dir = glanceDirs[Math.floor(nextRand(a) * glanceDirs.length)]!
      a.state = 'idle'
      a.timer = 1.4 + nextRand(a) * 1.6
      if (nextRand(a) < 0.26 && !a.bubble) {
        const line = pickNpcBubble({
          role: 'staff',
          subRole: a.subRole ?? 'staff',
          lastBubble: a.lastBubble,
          indoor: area.indoor,
          areaKind: area.kind,
          newsPool: newsGeneralPool,
        }, () => nextRand(a))
        a.bubble = line
        a.lastBubble = line
        a.bubbleTimer = 2.4
      }
      continue
    }

    // 3a. 檢查身旁有沒有同樣空閒的鄰居可以面對面聊兩句（城鎮／室內／長休營地限定）
    if (a.role !== 'staff' && (area.kind === 'settlement' || area.kind === 'home' || area.indoor || area.key.startsWith('camp/')) && nextRand(a) < (area.key.startsWith('camp/') ? 0.36 : 0.28)) {
      const partner = list.find((other) =>
        other.id !== a.id
        && !other.hostile
        && other.role !== 'staff'
        && other.state === 'idle'
        && !other.chatPartnerId
        && Math.hypot(other.fx - a.fx, other.fy - a.fy) <= 1.9,
      )
      if (partner) {
        const dur = 3.2 + nextRand(a) * 2.4
        a.state = 'chat'
        a.chatPartnerId = partner.id
        a.timer = dur
        a.dir = dirFromVector(partner.fx - a.fx, partner.fy - a.fy, a.dir)
        const line = pickChatBubble(() => nextRand(a), a.lastBubble, newsChatPool)
        a.bubble = line
        a.lastBubble = line
        a.bubbleTimer = 3.0

        partner.state = 'chat'
        partner.chatPartnerId = a.id
        partner.timer = dur
        partner.dir = dirFromVector(a.fx - partner.fx, a.fy - partner.fy, partner.dir)
        continue
      }
    }

    // 3b. 正常情況平靜站著，少數時間（~16%）觸發一次專屬職業待機動效；
    //     在有 POI 的城鎮／室內場景中，所有非駐守 NPC 均以明確目的點為導向（攤位前買菜、酒館木桌前喝酒、吧台前點酒、公告欄前看委託、貨架前挑貨等），絕不莫名其妙亂逛！
    const roll = nextRand(a)
    if (a.working && roll < 0.16) {
      a.state = 'work'
      a.workAnimTimer = 2.4 + nextRand(a) * 1.4
      a.workAnimFrame = 0
      a.workAnimTick = 0
      continue
    }

    if (purposeSpots.length > 0 && a.role !== 'staff' && !a.hostile) {
      // 已在某個具體興趣點前：約 45% 繼續穩穩留在這裡辦事（面朝目標，不瞎跑），約 55% 換去下一個有目的的地點
      const stayHere = !!a.purposeSpotKey && roll < (area.indoor ? 0.62 : 0.48)
      if (!stayHere) {
        if (pathBudget && pathBudget.left <= 0) {
          a.timer = 0.35 + nextRand(a) * 0.55
          continue
        }
        const nextGoal = pickPurposeTarget(area, a, list, purposeSpots, pathBudget)
        if (nextGoal) {
          a.path = nextGoal.path
          a.pendingPurpose = nextGoal.spot
          a.purposeSpotKey = null
          a.purposeKind = nextGoal.spot.kind
          a.purposeFaceDir = nextGoal.spot.faceDir
          // 在前往途中也掛上明確去向目的
          const destDesc = describePurposeSpot(area, a, nextGoal.spot, nextRand(a))
          a.purposeText = destDesc
          recordLiveNpcPurpose(area.key, a.id, destDesc)
          a.state = a.role === 'child' ? 'play' : 'walk'
          a.walking = true
          continue
        }
      }
      // 留在當前目標前繼續平靜駐足（保持面朝目標，絕不背對木桌／攤位亂轉）
      if (a.purposeFaceDir) a.dir = a.purposeFaceDir
      a.state = 'idle'
      a.timer = area.indoor ? (5.0 + nextRand(a) * 6.5) : (3.6 + nextRand(a) * 4.5)
      const bubbleProb = a.isBard || a.classId === 'bard' ? 0.72 : 0.36
      if (!a.bubble && nextRand(a) < bubbleProb) {
        const curSpot = a.purposeSpotKey ? purposeSpots.find((sp) => sp.key === a.purposeSpotKey) : undefined
        const pLine = curSpot ? pickPurposeBubble(area, a, curSpot, nextRand(a)) : null
        const line = pLine || pickNpcBubble({
          role: a.role,
          subRole: a.subRole,
          classId: a.classId,
          isBard: a.isBard,
          isAdventurer: a.isAdventurer,
          lastBubble: a.lastBubble,
          indoor: area.indoor,
          areaKind: area.kind,
          newsPool: newsGeneralPool,
        }, () => nextRand(a))
        a.bubble = line
        a.lastBubble = line
        a.bubbleTimer = a.isBard || a.classId === 'bard' ? 3.2 : 2.6
      }
      continue
    }

    // 無 POI 場景（荒野／地下城／空白測試區）或職員：保持原有近距離自然巡走與兜底邏輯
    const walkChance = a.role === 'staff' ? 0.36 : a.role === 'child' ? 0.68 : 0.44
    if (roll < 0.16 + walkChance) {
      if (pathBudget && pathBudget.left <= 0) {
        a.timer = 0.25 + nextRand(a) * 0.45
        continue
      }
      const path = pickWanderPath(area, a, pathBudget)
      if (path && path.length) {
        a.path = path
        a.state = a.role === 'child' ? 'play' : 'walk'
        a.walking = true
        if (a.role === 'child' && nextRand(a) < 0.36) {
          const line = pickNpcBubble({
            role: 'child',
            subRole: 'child',
            lastBubble: a.lastBubble,
            indoor: area.indoor,
            areaKind: area.kind,
          }, () => nextRand(a))
          a.bubble = line
          a.lastBubble = line
          a.bubbleTimer = 2.2
        }
        continue
      }
    }

    // 3c. 原地短暫停頓或冒出日常氣泡（吟遊詩人高機率彈琴傳唱）
    const dirs: HeroDirection[] = ['down', 'left', 'right', 'up']
    a.dir = a.purposeFaceDir ?? dirs[Math.floor(nextRand(a) * dirs.length)]!
    a.state = 'idle'
    a.timer = 2.2 + nextRand(a) * 2.6
    const bubbleProb = a.isBard || a.classId === 'bard' ? 0.78 : 0.48
    if (nextRand(a) < bubbleProb) {
      const line = pickNpcBubble({
        role: a.role,
        subRole: a.subRole,
        classId: a.classId,
        isBard: a.isBard,
        isAdventurer: a.isAdventurer,
        lastBubble: a.lastBubble,
        indoor: area.indoor,
        areaKind: area.kind,
        newsPool: newsGeneralPool,
      }, () => nextRand(a))
      a.bubble = line
      a.lastBubble = line
      a.bubbleTimer = a.isBard || a.classId === 'bard' ? 3.2 : 2.6
    }
  }
}

// ======================== 活體怪物漫遊與冒險者生態交戰仿真 ========================
//
// 核心生態鐵律：
// 1. 所有怪物（普通怪與精英怪）絕不會主動追擊玩家（pcPos），必須由玩家主動靠近或點擊才會開戰。
// 2. 地下城／地牢（area.kind === 'dungeon' || area.kind === 'side'）內，普通怪、精英怪與 Boss 一律守在原位不動。
// 3. 野外普通怪自由漫遊，偵測範圍為 2 格：2 格內遇見冒險者時，普通怪與冒險者雙方互相追擊並爆發交戰，立即彈出「支援」標籤。
// 4. 野外精英怪自由漫遊，本身絕不主動攻擊任何敵人：
//    - 2 格內遇見精英怪的是「冒險者隊伍（同隊在場 >= 2 人）」→ 全隊主動追擊圍攻，接敵後精英怪被迫反擊並彈出「支援」標籤；
//    - 2 格內遇見精英怪的是「單人冒險者」→ 單人冒險者立刻掉頭逃離！

export const MONSTER_DETECT_RANGE = 2.0
export const ENGAGE_CONTACT_RANGE = 0.85
export const ELITE_FLEE_SAFE_RANGE = 4.2

export type MonsterTier = 'normal' | 'elite'

export interface MonsterSimAgent {
  id: string
  cellX: number
  cellY: number
  tier: MonsterTier
  group: EncounterGroup
  leadEnemyId: string
  homeX: number
  homeY: number
  fx: number
  fy: number
  /** 地下城／地牢裡為 true：普通怪與精英怪只守在自己的原位，不自動移動 */
  stationary: boolean
  state: 'idle' | 'walk' | 'chase' | 'fight'
  timer: number
  path: Vec2[]
  speed: number
  facingLeft: boolean
  /** 四方向朝向（供 2D 像素精靈怪物在大世界呈現正面／背面／朝左／朝右漫步） */
  dir: HeroDirection
  chaseTargetId: string | null
  /** 正在與此怪物激戰中的冒險者 NPC id 列表（僅允許單一 NPC 或同一小隊成員參戰，絕不混入路人） */
  engagedAllyIds: string[]
  /** 該怪物群的最高等級（用於顯示與實力懸殊判定） */
  maxLevel: number
  /** 當前交戰是否處於「實力懸殊巨大」危局（為 true 時地圖才彈出「🆘 危急助戰」按鈕允許玩家支援） */
  canAssist: boolean
  /** 當前交戰友軍最高等級（供懸殊標籤展示對比） */
  allyMaxLevel: number
  fightTimer: number
  combatCooldown: number
  /** 若此怪物屬於公會近郊討伐／驅除委託的指定目標，記錄其 questId（頭頂標明黃水晶、不被路人冒險者搶殺） */
  questId?: string
  seedState: number
}

const FLEE_BUBBLES = ['精英怪！快撤！', '太危險了，先溜！', '打不過，快跑！', '得找隊友才行！'] as const
const ENGAGE_BUBBLES = ['發現魔物！迎敵！', '小心！接戰了！', '上啊！解決牠！'] as const
const ELITE_SQUAD_BUBBLES = ['全隊集火精英怪！', '陣型拉開，圍攻牠！', '兄弟們一起上！'] as const
const SOS_BUBBLES = ['這怪物太強了！快來搭把手！', '頂不住了！求大佬助戰！', '實力差太遠，誰來幫幫我們！'] as const

function monsterGroupMaxLevel(group: readonly [string, number][]): number {
  let maxLv = 1
  for (const [id] of group) {
    const lv = enemies[id]?.level ?? 1
    if (lv > maxLv) maxLv = lv
  }
  return maxLv
}

/** 判斷實時交戰中友軍與怪物是否實力懸殊巨大（與 population.ts evaluateSkirmishDisparity 口徑 100% 同步） */
export function evaluateSimFightAssist(
  allies: readonly NpcSimAgent[],
  m: Pick<MonsterSimAgent, 'group' | 'tier' | 'maxLevel'>,
): { canAssist: boolean; allyMaxLevel: number; enemyMaxLevel: number } {
  if (!allies.length || !m.group.length) {
    return { canAssist: false, allyMaxLevel: 1, enemyMaxLevel: m.maxLevel }
  }
  const allyLevels = allies.map((a) => Math.max(1, a.level ?? 1))
  const allyMaxLevel = Math.max(...allyLevels)
  const allyAvgLevel = allyLevels.reduce((s, lv) => s + lv, 0) / allyLevels.length
  const allyPower = allyLevels.reduce((s, lv) => s + lv, 0)

  let enemyMaxLevel = 1
  let enemyPower = 0
  const tierBonus = m.tier === 'elite' ? 2.0 : 0
  for (const [eid, qty] of m.group) {
    const n = Math.max(1, qty)
    const lv = Math.max(1, enemies[eid]?.level ?? 1)
    if (lv > enemyMaxLevel) enemyMaxLevel = lv
    enemyPower += n * (lv * 1.15 + tierBonus)
  }
  const levelGap = enemyMaxLevel - allyMaxLevel
  const powerRatio = enemyPower / Math.max(1, allyPower)
  const canAssist = levelGap >= 4 || (enemyMaxLevel >= allyAvgLevel + 3 && powerRatio >= 1.85)
  return { canAssist, allyMaxLevel, enemyMaxLevel }
}

/** 地下城與支線地牢內，普通怪與精英怪皆固定守位、不自動漫遊 */
export function isStationaryMonsterArea(area: Area): boolean {
  return area.kind === 'dungeon' || area.kind === 'side'
}

function nextMonsterRand(m: MonsterSimAgent): number {
  m.seedState = (Math.imul(m.seedState, 1664525) + 1013904223) >>> 0
  return m.seedState / 0x100000000
}

/** 依當前區域未清除的普通怪（encounter）、精英怪（elite）與討伐委託怪（quest）同步地圖活體怪物實體（保留漫遊中的即時座標） */
export function syncMonsterAgents(
  area: Area,
  prev: Map<string, MonsterSimAgent>,
  resolveQuestGroup?: (questId: string) => [string, number][] | undefined,
): Map<string, MonsterSimAgent> {
  const next = new Map<string, MonsterSimAgent>()
  if (area.kind === 'road' || area.kind === 'home') return next
  const questOnly = area.kind === 'settlement'
  const stationary = isStationaryMonsterArea(area)
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const cell = cellAt(area, x, y)
      if (!cell || cell.done) continue
      let group = cell.group
      let questId: string | undefined
      if (cell.kind === 'quest' && !cell.storyNode && cell.questId) {
        const resolved = resolveQuestGroup?.(cell.questId)
        group = cell.group?.length ? cell.group : resolved
        if (!group?.length) continue
        questId = cell.questId
      } else if (questOnly || (cell.kind !== 'encounter' && cell.kind !== 'elite')) {
        continue
      }
      if (!group?.length) continue
      const tier: MonsterTier = cell.kind === 'elite' ? 'elite' : 'normal'
      const id = `${area.key}:${x},${y}`
      const leadEnemyId = group[0]![0]
      const maxLevel = monsterGroupMaxLevel(group)
      const existing = prev.get(id)
      if (existing) {
        existing.tier = tier
        existing.group = group
        existing.leadEnemyId = leadEnemyId
        existing.maxLevel = maxLevel
        existing.stationary = stationary
        existing.questId = questId
        if (stationary) {
          existing.fx = existing.homeX
          existing.fy = existing.homeY
          existing.path = []
          if (existing.state !== 'fight') existing.state = 'idle'
        }
        next.set(id, existing)
        continue
      }
      const seedState = hashId(id)
      const m: MonsterSimAgent = {
        id,
        cellX: x,
        cellY: y,
        tier,
        group,
        leadEnemyId,
        homeX: x + 0.5,
        homeY: y + 0.5,
        fx: x + 0.5,
        fy: y + 0.5,
        stationary,
        state: 'idle',
        timer: 0.8 + (seedState % 2800) / 1000,
        path: [],
        speed: tier === 'elite' ? 0.88 : 1.12,
        facingLeft: (seedState & 1) === 1,
        dir: (seedState & 1) === 1 ? 'left' : 'right',
        chaseTargetId: null,
        engagedAllyIds: [],
        maxLevel,
        canAssist: false,
        allyMaxLevel: 1,
        fightTimer: 0,
        combatCooldown: 0,
        questId,
        seedState,
      }
      next.set(id, m)
    }
  }
  return next
}

function pickMonsterWanderPath(area: Area, m: MonsterSimAgent, pathBudget?: { left: number }): Vec2[] | null {
  const radius = m.questId ? (area.indoor || area.kind === 'settlement' ? 1.15 : 2.4) : (m.tier === 'elite' ? 4.2 : 5.0)
  for (let tries = 0; tries < 10; tries++) {
    if (pathBudget && pathBudget.left <= 0) return null
    const angle = nextMonsterRand(m) * Math.PI * 2
    const dist = (0.45 + nextMonsterRand(m) * 0.55) * radius
    const tx = m.homeX + Math.cos(angle) * dist
    const ty = m.homeY + Math.sin(angle) * dist
    if (!isPointWalkable(area, tx, ty, 0.24)) continue
    if (pathBudget) pathBudget.left--
    const path = findSmoothPath(area, { x: m.fx, y: m.fy }, { x: tx, y: ty }, { radius: 0.24, maxNodes: 260, allowGoalSnap: false })
    if (path && path.length) return path
  }
  return null
}

function pickFleePath(area: Area, agent: NpcSimAgent, threat: Vec2, pathBudget?: { left: number }): Vec2[] | null {
  const awayX = agent.fx - threat.x
  const awayY = agent.fy - threat.y
  const baseAngle = Math.atan2(awayY || 0.01, awayX || 0.01)
  const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35]
  for (const off of offsets) {
    for (const dist of [4.6, 3.4, 2.4]) {
      if (pathBudget && pathBudget.left <= 0) return null
      const tx = agent.fx + Math.cos(baseAngle + off) * dist
      const ty = agent.fy + Math.sin(baseAngle + off) * dist
      if (!isPointWalkable(area, tx, ty, 0.22)) continue
      if (pathBudget) pathBudget.left--
      const path = findSmoothPath(area, { x: agent.fx, y: agent.fy }, { x: tx, y: ty }, { radius: 0.22, maxNodes: 220, allowGoalSnap: false })
      if (path && path.length) return path
    }
  }
  return null
}

function isCombatAdventurer(a: NpcSimAgent): boolean {
  return a.isAdventurer && !a.hostile && a.role !== 'staff'
}

/**
 * 推進一幀完整大世界生態：
 * - 活體普通怪與精英怪漫遊（地下城內守位不動；絕不主動追擊玩家）
 * - 冒險者（單人／2–4 人隨機小隊）與怪物 2 格偵測、追擊交戰、支援標籤彈出、單人遇精英怪逃離
 * - 2–4 人小隊結伴編隊行動
 * - 其餘 NPC 日常漫步與互動（clockDrivenIds 中正在時鐘趕路的 NPC 跳過日常閒逛，但在野外仍會正常偵測怪物並接戰／逃離）
 */
export interface EcosystemTickOpts {
  /** 單幀最多執行幾次 A* 尋路，避免野外多隻怪物與小隊同時尋路造成手機卡頓 */
  maxPathfinds?: number
  /** 超出此半徑（格）且未處於交戰／追擊狀態的遠處野外怪物暫停漫遊運算 */
  simRadius?: number
  /** 可選覆寫當月新聞街頭短句池（省略時自動沿用輕量快取） */
  newsBubbles?: NewsBubblePool
}

export function tickWorldEcosystem(
  area: Area,
  npcAgents: Map<string, NpcSimAgent>,
  monsterAgents: Map<string, MonsterSimAgent>,
  dtSec: number,
  pcPos: Vec2,
  pcMoving = false,
  clockDrivenIds?: Set<string>,
  lockedNpcId?: string | null,
  opts?: EcosystemTickOpts,
): void {
  const dt = Math.min(0.1, Math.max(0, dtSec))
  if (dt <= 0) return

  const pathBudget = { left: opts?.maxPathfinds ?? 6 }
  const simRadiusSq = opts?.simRadius ? opts.simRadius * opts.simRadius : Infinity

  const npcs = [...npcAgents.values()]
  const monsters = [...monsterAgents.values()]

  // 1) 統計每支在場冒險者隊伍成員列表（同 squadKey 人數 >= 2 即判定為「冒險者隊伍」）
  const squadMembers = new Map<string, NpcSimAgent[]>()
  for (const a of npcs) {
    if (!isCombatAdventurer(a) || !a.squadKey) continue
    const list = squadMembers.get(a.squadKey)
    if (list) list.push(a)
    else squadMembers.set(a.squadKey, [a])
  }
  const isInSquad = (a: NpcSimAgent): boolean => !!(a.squadKey && (squadMembers.get(a.squadKey)?.length ?? 0) >= 2)
  const teamOf = (a: NpcSimAgent): NpcSimAgent[] => (a.squadKey ? (squadMembers.get(a.squadKey) ?? [a]) : [a])

  // 2) 清理已消失怪物的引用與更新激戰／追擊／逃跑中冒險者的計時器（其餘日常 NPC 由末尾 tickNpcAgents 更新）
  for (const a of npcs) {
    if (a.state === 'chase' || a.state === 'flee' || a.state === 'fight') {
      if (a.bubbleTimer > 0) {
        a.bubbleTimer = Math.max(0, a.bubbleTimer - dt)
        if (a.bubbleTimer <= 0) a.bubble = null
      }
      if (a.combatCooldown > 0) a.combatCooldown = Math.max(0, a.combatCooldown - dt)
      if (a.repathCooldown && a.repathCooldown > 0) a.repathCooldown = Math.max(0, a.repathCooldown - dt)
    }
    if (a.engageMonsterId && !monsterAgents.has(a.engageMonsterId)) {
      a.engageMonsterId = null
      if (a.state === 'fight' || a.state === 'chase') {
        a.state = 'idle'
        a.walking = false
        a.path = []
        a.timer = 1.2
      }
    }
    if (a.fleeFromId && !monsterAgents.has(a.fleeFromId)) {
      a.fleeFromId = null
      if (a.state === 'flee') {
        a.state = 'idle'
        a.walking = false
        a.path = []
      }
    }
  }

  for (const m of monsters) {
    if (m.combatCooldown > 0) m.combatCooldown = Math.max(0, m.combatCooldown - dt)
    m.engagedAllyIds = m.engagedAllyIds.filter((id) => npcAgents.has(id))
    if (m.state === 'fight' && !m.engagedAllyIds.length) {
      m.state = 'idle'
      m.canAssist = false
      m.fightTimer = 0
      m.timer = 1.2
    }
  }

  /**
   * 規則 1 守門：當怪物正與某名 NPC（或其小隊）交戰時，
   * 其他非同小隊（squadKey 不同或獨行）的 NPC 絕不會加入這場戰鬥！
   */
  const canJoinMonsterFight = (m: MonsterSimAgent, adv: NpcSimAgent): boolean => {
    if (m.state !== 'fight' || !m.engagedAllyIds.length) return true
    if (m.engagedAllyIds.includes(adv.id)) return true
    const first = npcAgents.get(m.engagedAllyIds[0]!)
    if (!first) return true
    return !!(first.squadKey && adv.squadKey && first.squadKey === adv.squadKey)
  }

  const refreshFightAssist = (m: MonsterSimAgent) => {
    const allies = m.engagedAllyIds
      .map((id) => npcAgents.get(id))
      .filter((x): x is NpcSimAgent => !!x)
    const evalRes = evaluateSimFightAssist(allies, m)
    m.canAssist = evalRes.canAssist
    m.allyMaxLevel = evalRes.allyMaxLevel
    m.maxLevel = evalRes.enemyMaxLevel
  }

  const startFight = (m: MonsterSimAgent, adv: NpcSimAgent) => {
    // 非同隊路人絕不得介入正在進行中的戰鬥
    if (!canJoinMonsterFight(m, adv)) return
    const team = isInSquad(adv)
      ? teamOf(adv).filter((mate) => Math.hypot(mate.fx - m.fx, mate.fy - m.fy) <= 3.6)
      : [adv]
    const participants = team.length ? team : [adv]
    m.state = 'fight'
    m.path = []
    m.chaseTargetId = null
    m.fightTimer = Math.max(m.fightTimer, 28)
    for (const mate of participants) {
      if (!m.engagedAllyIds.includes(mate.id)) m.engagedAllyIds.push(mate.id)
      mate.state = 'fight'
      mate.walking = false
      mate.path = []
      mate.engageMonsterId = m.id
      mate.fleeFromId = null
      mate.dir = dirFromVector(m.fx - mate.fx, m.fy - mate.fy, mate.dir)
    }
    refreshFightAssist(m)
    const lead = participants[0]!
    m.facingLeft = lead.fx < m.fx
    m.dir = dirFromVector(lead.fx - m.fx, lead.fy - m.fy, m.facingLeft ? 'left' : 'right')
    if (m.canAssist) {
      lead.bubble = SOS_BUBBLES[Math.floor(nextRand(lead) * SOS_BUBBLES.length)]!
      lead.bubbleTimer = 3.8
    } else if (!lead.bubble) {
      const pool = m.tier === 'elite' ? ELITE_SQUAD_BUBBLES : ENGAGE_BUBBLES
      lead.bubble = pool[Math.floor(nextRand(lead) * pool.length)]!
      lead.bubbleTimer = 3.0
    }
  }

  // 3) 冒險者偵測（偵測範圍 = 2 格）：城鎮／室內委託怪專供玩家討伐，城內 NPC 不會越俎代庖搶怪
  //    - 遇見普通怪 → 冒險者主動追擊交戰（單人或小隊皆然）
  //    - 遇見精英怪 → 冒險者隊伍（>= 2人）全隊主動追擊攻擊；單人冒險者立刻逃離！
  if (monsters.length > 0 && !isStationaryMonsterArea(area) && area.kind !== 'settlement') {
    for (const a of npcs) {
      if (!isCombatAdventurer(a) || a.state === 'fight' || a.combatCooldown > 0 || a.id === lockedNpcId) continue

      // 正在逃離精英怪中：繼續加速遠離直到拉開安全距離
      if (a.state === 'flee') {
        const threat = a.fleeFromId ? monsterAgents.get(a.fleeFromId) : undefined
        const safe = !threat || Math.hypot(a.fx - threat.fx, a.fy - threat.fy) >= ELITE_FLEE_SAFE_RANGE
        if (safe) {
          a.state = 'idle'
          a.walking = false
          a.path = []
          a.fleeFromId = null
          a.timer = 1.4
          continue
        }
        const fleeSpeed = a.speed * 1.38
        if (!a.path.length && !(a.repathCooldown && a.repathCooldown > 0) && pathBudget.left > 0) {
          const p = pickFleePath(area, a, { x: threat.fx, y: threat.fy }, pathBudget)
          if (p && p.length) a.path = p
          else a.repathCooldown = 1.0
        }
        if (a.path.length) {
          const wp = a.path[0]!
          const dx = wp.x - a.fx
          const dy = wp.y - a.fy
          const d = Math.hypot(dx, dy)
          const step = fleeSpeed * dt
          if (d <= step + 0.04) {
            a.fx = wp.x
            a.fy = wp.y
            a.path.shift()
          } else {
            const res = slideMove(area, { x: a.fx, y: a.fy }, (dx / d) * step, (dy / d) * step, 0.22)
            a.fx = res.pos.x
            a.fy = res.pos.y
            a.dir = dirFromVector(dx, dy, a.dir)
            a.walking = !res.blocked
            if (res.blocked) a.path = []
          }
        } else {
          // 退無可退時沿反方向滑牆
          const dx = a.fx - threat.fx
          const dy = a.fy - threat.fy
          const d = Math.hypot(dx, dy) || 1
          const res = slideMove(area, { x: a.fx, y: a.fy }, (dx / d) * fleeSpeed * dt, (dy / d) * fleeSpeed * dt, 0.22)
          a.fx = res.pos.x
          a.fy = res.pos.y
          a.dir = dirFromVector(dx, dy, a.dir)
          a.walking = !res.blocked
        }
        continue
      }

      // 正在追擊目標怪物中
      if (a.state === 'chase') {
        const target = a.engageMonsterId ? monsterAgents.get(a.engageMonsterId) : undefined
        if (!target || target.combatCooldown > 0 || !canJoinMonsterFight(target, a)) {
          a.state = 'idle'
          a.walking = false
          a.engageMonsterId = null
          a.path = []
          continue
        }
        const dist = Math.hypot(target.fx - a.fx, target.fy - a.fy)
        // 若追到目標怪物（<= 0.85 格）→ 爆發交戰！
        if (dist <= ENGAGE_CONTACT_RANGE) {
          startFight(target, a)
          continue
        }
        // 拉得太遠（> 5.5 格）放棄追擊
        if (dist > 5.5) {
          a.state = 'idle'
          a.walking = false
          a.engageMonsterId = null
          a.path = []
          continue
        }
        const chaseSpeed = a.speed * 1.18
        const vx = ((target.fx - a.fx) / dist) * chaseSpeed * dt
        const vy = ((target.fy - a.fy) / dist) * chaseSpeed * dt
        const res = slideMove(area, { x: a.fx, y: a.fy }, vx, vy, 0.22)
        a.fx = res.pos.x
        a.fy = res.pos.y
        a.dir = dirFromVector(vx, vy, a.dir)
        a.walking = !res.blocked
        continue
      }

      // 掃描 2 格內的怪物（先檢查精英怪、再檢查普通怪；已被非同隊 NPC 接戰的怪物一律忽略，絕不插手他人戰鬥）
      let nearElite: MonsterSimAgent | undefined
      let nearEliteD = MONSTER_DETECT_RANGE + 1e-6
      let nearNormal: MonsterSimAgent | undefined
      let nearNormalD = MONSTER_DETECT_RANGE + 1e-6
      for (const m of monsters) {
        if (m.combatCooldown > 0 || m.questId) continue
        if (!canJoinMonsterFight(m, a)) continue
        const d = Math.hypot(m.fx - a.fx, m.fy - a.fy)
        if (d > MONSTER_DETECT_RANGE) continue
        if (m.tier === 'elite' && d < nearEliteD) {
          nearEliteD = d
          nearElite = m
        } else if (m.tier === 'normal' && d < nearNormalD) {
          nearNormalD = d
          nearNormal = m
        }
      }

      if (nearElite) {
        if (isInSquad(a)) {
          // 冒險者隊伍（2–4人）：全隊主動攻擊精英怪！
          for (const mate of teamOf(a)) {
            if (mate.state === 'fight' || mate.combatCooldown > 0) continue
            mate.state = 'chase'
            mate.engageMonsterId = nearElite.id
            mate.fleeFromId = null
            mate.path = []
            mate.walking = true
          }
          a.bubble = ELITE_SQUAD_BUBBLES[Math.floor(nextRand(a) * ELITE_SQUAD_BUBBLES.length)]!
          a.bubbleTimer = 2.6
          continue
        }
        // 單人冒險者遇到精英怪：立刻逃離！
        a.state = 'flee'
        a.fleeFromId = nearElite.id
        a.engageMonsterId = null
        a.path = []
        a.walking = true
        a.bubble = FLEE_BUBBLES[Math.floor(nextRand(a) * FLEE_BUBBLES.length)]!
        a.bubbleTimer = 2.6
        continue
      }

      if (nearNormal) {
        // 冒險者在 2 格內偵測到普通怪：主動追擊交戰（小隊則全隊迎敵）
        for (const mate of teamOf(a)) {
          if (mate.state === 'fight' || mate.combatCooldown > 0) continue
          mate.state = 'chase'
          mate.engageMonsterId = nearNormal.id
          mate.fleeFromId = null
          mate.path = []
          mate.walking = true
        }
        if (!a.bubble) {
          a.bubble = ENGAGE_BUBBLES[Math.floor(nextRand(a) * ENGAGE_BUBBLES.length)]!
          a.bubbleTimer = 2.2
        }
      }
    }
  }

  // 4) 活體怪物自身 AI 推進：
  //    - 地下城（stationary）：牢牢守在原地，絕不移動
  //    - 野外普通怪：自由漫遊；2 格內偵測到冒險者時主動追擊並交戰（絕不追擊玩家！）
  //    - 野外精英怪：自由漫遊；本身絕不主動攻擊或追擊任何敵人（既不追冒險者，也不追玩家！）
  for (const m of monsters) {
    if (m.state === 'fight') {
      m.fightTimer -= dt
      refreshFightAssist(m)
      const leadAlly = m.engagedAllyIds.length ? npcAgents.get(m.engagedAllyIds[0]!) : undefined
      if (leadAlly) {
        m.facingLeft = leadAlly.fx < m.fx
        m.dir = dirFromVector(leadAlly.fx - m.fx, leadAlly.fy - m.fy, m.facingLeft ? 'left' : 'right')
        if (m.canAssist && !leadAlly.bubble) {
          leadAlly.bubble = SOS_BUBBLES[Math.floor(nextRand(leadAlly) * SOS_BUBBLES.length)]!
          leadAlly.bubbleTimer = 3.6
        }
      }
      if (m.fightTimer <= 0 || !m.engagedAllyIds.length) {
        // 交戰一段時間後若玩家未介入，雙方暫時脫離並進入冷卻
        for (const aid of m.engagedAllyIds) {
          const ally = npcAgents.get(aid)
          if (ally) {
            ally.state = 'idle'
            ally.engageMonsterId = null
            ally.walking = false
            ally.combatCooldown = 8
            ally.timer = 1.8
          }
        }
        m.engagedAllyIds = []
        m.canAssist = false
        m.state = 'idle'
        m.fightTimer = 0
        m.combatCooldown = 8
        m.timer = 2.2
      }
      continue
    }

    // 地下城／地牢怪物守位規則：完全不自動移動
    if (m.stationary) {
      m.path = []
      m.chaseTargetId = null
      m.state = 'idle'
      continue
    }

    // 距離鏡頭過遠且不在交戰／追擊中的野外怪物略過本幀漫遊與偵測，節省手機端 CPU
    if (simRadiusSq < Infinity && m.state !== 'chase') {
      const mdx = m.fx - pcPos.x
      const mdy = m.fy - pcPos.y
      if (mdx * mdx + mdy * mdy > simRadiusSq) continue
    }

    // 普通怪：2 格內偵測非敵對冒險者 → 主動追擊交戰（鐵律：絕不掃描或追擊玩家 pcPos！）
    if (m.tier === 'normal' && m.combatCooldown <= 0) {
      let target = m.chaseTargetId ? npcAgents.get(m.chaseTargetId) : undefined
      if (target && (!isCombatAdventurer(target) || target.state === 'flee' || target.combatCooldown > 0 || Math.hypot(target.fx - m.fx, target.fy - m.fy) > 4.5)) {
        target = undefined
        m.chaseTargetId = null
      }
      if (!target) {
        let bestD = MONSTER_DETECT_RANGE + 1e-6
        for (const a of npcs) {
          if (!isCombatAdventurer(a) || a.state === 'fight' || a.state === 'flee' || a.combatCooldown > 0) continue
          const d = Math.hypot(a.fx - m.fx, a.fy - m.fy)
          if (d <= MONSTER_DETECT_RANGE && d < bestD) {
            bestD = d
            target = a
          }
        }
        if (target) {
          m.chaseTargetId = target.id
          m.state = 'chase'
          m.path = []
        }
      }
      if (target && m.state === 'chase') {
        const dist = Math.hypot(target.fx - m.fx, target.fy - m.fy)
        if (dist <= ENGAGE_CONTACT_RANGE) {
          startFight(m, target)
          continue
        }
        const chaseSpeed = m.speed * 1.24
        const vx = ((target.fx - m.fx) / dist) * chaseSpeed * dt
        const vy = ((target.fy - m.fy) / dist) * chaseSpeed * dt
        const res = slideMove(area, { x: m.fx, y: m.fy }, vx, vy, 0.24)
        m.fx = res.pos.x
        m.fy = res.pos.y
        if (Math.abs(vx) > 1e-4) m.facingLeft = vx < 0
        m.dir = dirFromVector(vx, vy, m.dir)
        continue
      }
    }

    // 精英怪（及未追擊狀態的普通怪）：只在野外自由漫遊，絕不主動攻擊敵人或玩家
    if (m.state === 'walk' && m.path.length) {
      const wp = m.path[0]!
      const dx = wp.x - m.fx
      const dy = wp.y - m.fy
      const d = Math.hypot(dx, dy)
      const step = m.speed * dt
      if (d <= step + 0.03) {
        m.fx = wp.x
        m.fy = wp.y
        m.path.shift()
        if (!m.path.length) {
          m.state = 'idle'
          m.timer = 1.8 + nextMonsterRand(m) * 2.8
        }
      } else {
        const vx = (dx / d) * step
        const vy = (dy / d) * step
        const res = slideMove(area, { x: m.fx, y: m.fy }, vx, vy, 0.24)
        m.fx = res.pos.x
        m.fy = res.pos.y
        if (Math.abs(vx) > 1e-4) m.facingLeft = vx < 0
        m.dir = dirFromVector(vx, vy, m.dir)
        if (res.blocked) {
          m.path = []
          m.state = 'idle'
          m.timer = 1.4 + nextMonsterRand(m) * 2.0
        }
      }
      continue
    }

    m.timer -= dt
    if (m.timer > 0) continue
    if (nextMonsterRand(m) < 0.78) {
      if (pathBudget.left <= 0) {
        m.timer = 0.35 + nextMonsterRand(m) * 0.55
        continue
      }
      const path = pickMonsterWanderPath(area, m, pathBudget)
      if (path && path.length) {
        m.path = path
        m.state = 'walk'
        continue
      }
    }
    m.state = 'idle'
    m.timer = 1.5 + nextMonsterRand(m) * 2.5
  }

  // 5) 2–4 人冒險者小隊結伴跟隨：空閒隊員自動跟隨隊長保持緊湊隊形
  for (const [, members] of squadMembers) {
    if (members.length < 2) continue
    const leader = members[0]!
    if (leader.state === 'fight' || leader.state === 'chase' || leader.state === 'flee' || clockDrivenIds?.has(leader.id)) continue
    for (let i = 1; i < members.length; i++) {
      const mate = members[i]!
      if (mate.state === 'fight' || mate.state === 'chase' || mate.state === 'flee' || clockDrivenIds?.has(mate.id)) continue
      if (mate.repathCooldown && mate.repathCooldown > 0) continue
      const d = Math.hypot(leader.fx - mate.fx, leader.fy - mate.fy)
      if (d > 1.75 && (!mate.path.length || mate.state === 'idle' || mate.state === 'work')) {
        if (pathBudget.left <= 0) break
        pathBudget.left--
        const angle = (i * 2.1) % (Math.PI * 2)
        const desired = { x: leader.fx + Math.cos(angle) * 0.85, y: leader.fy + Math.sin(angle) * 0.85 }
        const path = findSmoothPath(area, { x: mate.fx, y: mate.fy }, desired, { radius: 0.22, maxNodes: 160 })
        if (path && path.length) {
          mate.path = path
          mate.state = 'walk'
          mate.walking = true
        } else {
          mate.repathCooldown = 1.25
        }
      }
    }
  }

  // 6) 其餘處於日常狀態的 NPC 正常執行自由漫步／聊天／面對主角轉身
  tickNpcAgents(area, npcAgents, dt, pcPos, pcMoving, clockDrivenIds, pathBudget, opts?.newsBubbles)
}

export interface DebateStageSignal {
  opponentId: string
  /** 辯論舞台中點格座標（浮點） */
  centerX: number
  centerY: number
  /** 對手右側對峙目標格座標（開戰後平滑走到舞台整體右側） */
  opponentTargetX?: number
  opponentTargetY?: number
  /** 對手最新發言氣泡（變更時立刻刷新對手氣泡） */
  enemyBubble?: string | null
  /** 氣泡更新序號，變動時強制重設對手氣泡計時 */
  enemyBubbleSeq?: number
}

const DEBATE_SPECTATOR_BUBBLES = [
  '快看，那邊吵起來了！',
  '這口才真夠犀利啊！',
  '湊近點聽聽，有好戲看！',
  '句句戳中要害，好精彩！',
  '氣氛越來越緊張了……',
  '這話說得有理有據啊！',
  '嘖嘖，看對方怎麼接招！',
  '別擠別擠，讓我也看看！',
  '哇，這波反擊太絕了！',
  '兩人唇槍舌劍，不相上下呢！',
]

/**
 * 2.5D 實景舌戰圍觀驅動：
 * - 讓對手平滑走位至舞台右側對峙點並面向左側主角、刷新辯論發言氣泡
 * - 自動吸引周圍 ~5.6 格內的閒逛／空閒路人靠攏至舞台後方半圈駐足圍觀，絕不插在雙方中間擋視線，並隨機冒出吃瓜氣泡
 * - 把參與圍觀的路人 ID 加入 clockDrivenIds，避免日常隨機漫步把圍觀群眾帶走
 */
export function tickDebateSpectators(
  area: Area,
  npcAgents: Map<string, NpcSimAgent>,
  dtSec: number,
  pcPos: Vec2,
  stage: DebateStageSignal,
  clockDrivenIds: Set<string>,
  lastBubbleSeqRef: { seq: number },
): string[] {
  const dt = Math.min(0.1, Math.max(0, dtSec))
  const spectatorIds: string[] = []
  const opp = npcAgents.get(stage.opponentId)
  if (opp) {
    clockDrivenIds.add(opp.id)
    opp.path = []
    if (opp.bubbleTimer > 0) {
      opp.bubbleTimer = Math.max(0, opp.bubbleTimer - dt)
      if (opp.bubbleTimer <= 0) opp.bubble = null
    }
    if (Number.isFinite(stage.opponentTargetX) && Number.isFinite(stage.opponentTargetY)) {
      const tx = stage.opponentTargetX!
      const ty = stage.opponentTargetY!
      const dx = tx - opp.fx
      const dy = ty - opp.fy
      const d = Math.hypot(dx, dy)
      if (d > 0.08) {
        const step = Math.min(d, 4.4 * dt)
        opp.fx += (dx / d) * step
        opp.fy += (dy / d) * step
        opp.dir = dirFromVector(dx, dy, opp.dir)
        opp.walking = true
        opp.state = 'walk'
      } else {
        opp.fx = tx
        opp.fy = ty
        opp.walking = false
        opp.state = 'idle'
        opp.dir = 'left'
      }
    } else {
      opp.walking = false
      opp.dir = dirFromVector(pcPos.x - opp.fx, pcPos.y - opp.fy, opp.dir)
    }
    if (stage.enemyBubble && stage.enemyBubbleSeq && stage.enemyBubbleSeq !== lastBubbleSeqRef.seq) {
      lastBubbleSeqRef.seq = stage.enemyBubbleSeq
      opp.bubble = stage.enemyBubble
      opp.bubbleTimer = 5.4
    }
  }

  // 挑選半徑 5.8 格內的路人（最多 8 位，排除站崗、固定、敵對、激戰與主僕隨從）
  const eligible: Array<{ agent: NpcSimAgent; dist: number }> = []
  for (const a of npcAgents.values()) {
    if (a.id === stage.opponentId) continue
    if (a.anchored || a.role === 'staff' || a.hostile || a.followMasterId) continue
    if (a.state === 'fight' || a.state === 'chase' || a.state === 'flee') continue
    const d = Math.hypot(a.fx - stage.centerX, a.fy - stage.centerY)
    if (d <= 5.8) {
      eligible.push({ agent: a, dist: d })
    }
  }
  eligible.sort((a, b) => a.dist - b.dist)
  const crowd = eligible.slice(0, 8)
  const pathBudget = { left: 2 }

  for (let i = 0; i < crowd.length; i++) {
    const a = crowd[i]!.agent
    clockDrivenIds.add(a.id)
    if (a.bubbleTimer > 0) {
      a.bubbleTimer = Math.max(0, a.bubbleTimer - dt)
      if (a.bubbleTimer <= 0) a.bubble = null
    }
    if (a.repathCooldown && a.repathCooldown > 0) {
      a.repathCooldown = Math.max(0, a.repathCooldown - dt)
    }

    // 圍觀站位半徑 2.55~3.5 格，主要在舞台上方（北側）半圓弧散開，絕不擋在左主角與右對手中間！
    const tFrac = crowd.length <= 1 ? 0.5 : i / (crowd.length - 1)
    const baseAngle = -Math.PI * 0.9 + tFrac * Math.PI * 0.8
    const ringR = 2.6 + (i % 3) * 0.38
    const desiredRaw = {
      x: stage.centerX + Math.cos(baseAngle) * ringR,
      y: stage.centerY + Math.sin(baseAngle) * ringR,
    }
    const target = nearestWalkablePoint(area, desiredRaw, 0.24) ?? desiredRaw
    const distToSpot = Math.hypot(target.x - a.fx, target.y - a.fy)
    const distToCenter = Math.hypot(stage.centerX - a.fx, stage.centerY - a.fy)

    if (distToSpot > 0.55) {
      const step = Math.max(a.speed, 1.45) * dt
      const clear = hasClearLine(area, { x: a.fx, y: a.fy }, target, 0.22)
      if (clear) {
        a.path = []
        const dx = target.x - a.fx
        const dy = target.y - a.fy
        const d = Math.hypot(dx, dy) || 1
        const res = slideMove(area, { x: a.fx, y: a.fy }, (dx / d) * Math.min(step, d), (dy / d) * Math.min(step, d), 0.22)
        a.fx = res.pos.x
        a.fy = res.pos.y
        a.dir = dirFromVector(dx, dy, a.dir)
        a.walking = !res.blocked
        a.state = 'walk'
      } else {
        if (!a.path.length && !(a.repathCooldown && a.repathCooldown > 0) && pathBudget.left > 0) {
          pathBudget.left--
          const route = findSmoothPath(area, { x: a.fx, y: a.fy }, target, { radius: 0.22, maxNodes: 150 })
          if (route?.length) a.path = route
          else a.repathCooldown = 1.4
        }
        const wp = a.path[0]
        if (wp) {
          const wdx = wp.x - a.fx
          const wdy = wp.y - a.fy
          const wd = Math.hypot(wdx, wdy)
          if (wd <= step + 0.05) {
            a.fx = wp.x
            a.fy = wp.y
            a.path.shift()
          } else {
            const res = slideMove(area, { x: a.fx, y: a.fy }, (wdx / wd) * step, (wdy / wd) * step, 0.22)
            a.fx = res.pos.x
            a.fy = res.pos.y
            if (res.blocked) a.path = []
          }
          a.dir = dirFromVector(wdx, wdy, a.dir)
          a.walking = true
          a.state = 'walk'
        } else {
          a.walking = false
          a.dir = dirFromVector(stage.centerX - a.fx, stage.centerY - a.fy, a.dir)
        }
      }
    } else {
      a.walking = false
      a.path = []
      a.state = 'idle'
      a.dir = dirFromVector(stage.centerX - a.fx, stage.centerY - a.fy, a.dir)
      spectatorIds.push(a.id)
      // 已就位圍觀的路人：定時冒出吃瓜氣泡！
      if (a.bubbleTimer <= 0 && nextRand(a) < dt * 0.28) {
        const idx = Math.floor(nextRand(a) * DEBATE_SPECTATOR_BUBBLES.length)
        a.bubble = DEBATE_SPECTATOR_BUBBLES[idx] ?? DEBATE_SPECTATOR_BUBBLES[0]!
        a.bubbleTimer = 3.2 + nextRand(a) * 1.8
      }
    }
    // 走進 4.0 格內就已經算在圍觀現場
    if (distToCenter <= 4.0 && !spectatorIds.includes(a.id)) {
      spectatorIds.push(a.id)
    }
  }
  return spectatorIds
}

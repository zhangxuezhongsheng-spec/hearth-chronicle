// 大世界連續自由移動（無格線限制）與 NPC 自主漫步／行為仿真引擎
//
// 設計原則：
// 1. 戰鬥系統（CombatGrid）完全不動，本模組僅服務大世界地圖（城鎮、室內、近郊、地下城、特殊地圖；跨城 road 維持原樣）。
// 2. 底層地格（Area.cells）退居幕後作為碰撞導航網格（NavMesh）與事件觸發區，不改變存檔格式。
// 3. 主角與 NPC 均在連續浮點世界座標 (x, y) ∈ [0, width] × [0, height] 中平滑移動（格子 (gx, gy) 中心為 (gx + 0.5, gy + 0.5)）。
// 4. NPC 具備獨立自主行為狀態機（漫步、踱步、駐足、偶遇面對面聊天、孩童奔跑、面對主角轉身），完全不依賴主角移動才動。

import type { HeroDirection } from '@/components/ui/heroSprites'
import type { EncounterGroup } from './data'
import { cellAt, walkable, type Area } from './grid'
import { pickChatBubble, pickNpcBubble, type NpcBubbleRole } from './npcBubbles'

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
  const moved = Math.hypot(rx - from.x, ry - from.y)
  return { pos: { x: rx, y: ry }, moved, blocked: !movedAny }
}

/** 視線直線無障礙檢測（用於自由斜向直走與路徑拉直） */
export function hasClearLine(area: Area, a: Vec2, b: Vec2, radius = ACTOR_RADIUS): boolean {
  const dist = Math.hypot(b.x - a.x, b.y - a.y)
  if (dist < 1e-4) return isPointWalkable(area, b.x, b.y, radius)
  const steps = Math.max(2, Math.ceil(dist / 0.14))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const px = a.x + (b.x - a.x) * t
    const py = a.y + (b.y - a.y) * t
    if (!isPointWalkable(area, px, py, radius)) return false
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

  const gScore = new Float32Array(total)
  gScore.fill(Infinity)
  const fScore = new Float32Array(total)
  fScore.fill(Infinity)
  const cameFrom = new Int32Array(total)
  cameFrom.fill(-1)
  // 0 = unvisited, 1 = inOpen, 2 = closed
  const nodeState = new Uint8Array(total)

  gScore[startKey] = 0
  fScore[startKey] = Math.hypot(tx - sx, ty - sy)
  nodeState[startKey] = 1

  // Binary min-heap of node keys ordered by fScore[k]
  const heap: number[] = [startKey]
  const heapPush = (k: number) => {
    heap.push(k)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (fScore[heap[p]!]! <= fScore[heap[i]!]!) break
      const tmp = heap[p]!; heap[p] = heap[i]!; heap[i] = tmp
      i = p
    }
  }
  const heapPop = (): number => {
    const top = heap[0]!
    const last = heap.pop()!
    if (heap.length > 0) {
      heap[0] = last
      let i = 0
      const n = heap.length
      while (true) {
        const l = (i << 1) + 1
        const r = l + 1
        let smallest = i
        if (l < n && fScore[heap[l]!]! < fScore[heap[smallest]!]!) smallest = l
        if (r < n && fScore[heap[r]!]! < fScore[heap[smallest]!]!) smallest = r
        if (smallest === i) break
        const tmp = heap[i]!; heap[i] = heap[smallest]!; heap[smallest] = tmp
        i = smallest
      }
    }
    return top
  }

  const maxNodes = opts.maxNodes ?? Math.max(900, total * 2)
  let expanded = 0

  while (heap.length && expanded < maxNodes) {
    const cur = heapPop()
    if (nodeState[cur] === 2) continue
    if (cur === goalKey) break
    nodeState[cur] = 2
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
      if (nodeState[nk] === 2) continue
      if (!walkable(cells[nk])) continue
      // 嚴禁穿對角牆角：斜走時兩個相鄰正交格也必須可通行
      if (dx !== 0 && dy !== 0) {
        if (!walkable(cells[cy * w + nx]) || !walkable(cells[ny * w + cx])) continue
      }
      const tentative = curG + dir[2]
      if (tentative < gScore[nk]!) {
        cameFrom[nk] = cur
        gScore[nk] = tentative
        fScore[nk] = tentative + Math.hypot(tx - nx, ty - ny)
        nodeState[nk] = 1
        heapPush(nk)
      }
    }
  }

  if (cameFrom[goalKey] === -1) return null

  const rawWaypoints: Vec2[] = []
  let k = goalKey
  while (k !== -1 && k !== startKey) {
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
}

export interface NpcSimAgent {
  id: string
  role: NpcSimRole
  subRole?: NpcBubbleRole
  classId?: string
  hostile: boolean
  isAdventurer: boolean
  squadKey: string | null
  followMasterId: string | null
  followLeaderId: string | null
  isBard: boolean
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
  if (role === 'child') return 1.85
  if (role === 'staff') return 0.85
  if (role === 'adventurer') return 1.45
  if (role === 'special') return 1.1
  return 1.2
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
      existing.hostile = !!s.hostile
      existing.isAdventurer = isAdv
      existing.squadKey = squadKey
      existing.followMasterId = followMasterId
      existing.followLeaderId = followLeaderId
      existing.isBard = isBard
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
      hostile: !!s.hostile,
      isAdventurer: isAdv,
      squadKey,
      followMasterId,
      followLeaderId,
      isBard,
      homeX: s.x + 0.5,
      homeY: s.y + 0.5,
      fx: s.x + 0.5,
      fy: s.y + 0.5,
      dir: dirs[seedState % dirs.length]!,
      walking: false,
      state: 'idle',
      timer: 0.25 + (seedState % 1600) / 1000,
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

function pickWanderPath(area: Area, agent: NpcSimAgent): Vec2[] | null {
  const radius = agent.role === 'staff'
    ? 1.15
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
    const angle = nextRand(agent) * Math.PI * 2
    const dist = (0.45 + nextRand(agent) * 0.55) * radius
    const tx = agent.homeX + Math.cos(angle) * dist
    const ty = agent.homeY + Math.sin(angle) * dist
    if (!isPointWalkable(area, tx, ty, 0.22)) continue
    const path = findSmoothPath(area, { x: agent.fx, y: agent.fy }, { x: tx, y: ty }, { radius: 0.22, maxNodes: 260, allowGoalSnap: false })
    if (path && path.length) return path
  }
  // 窄巷／室內櫃檯旁兜底：從目前位置向外均勻探測近距離可通行落點，確保不因地形狹窄永遠原地站死
  const baseAngle = nextRand(agent) * Math.PI * 2
  const fallbackDists = agent.role === 'staff' ? [0.85, 1.35, 0.55] : [1.4, 2.2, 0.85]
  for (const dist of fallbackDists) {
    for (let i = 0; i < 8; i++) {
      const ang = baseAngle + (i * Math.PI) / 4
      const tx = agent.fx + Math.cos(ang) * dist
      const ty = agent.fy + Math.sin(ang) * dist
      if (!isPointWalkable(area, tx, ty, 0.22)) continue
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
): void {
  const dt = Math.min(0.1, Math.max(0, dtSec))
  if (dt <= 0) return

  const list = [...agents.values()]
  for (const a of list) {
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

    // 奴隸隨從：寸步不離緊跟綁定的貴族／皇族主人（遇牆或家具自動 A* 繞障，絕不卡牆掉隊蒸發）
    if (a.followMasterId) {
      const master = agents.get(a.followMasterId)
      if (master) {
        const dx = master.fx - a.fx
        const dy = master.fy - a.fy
        const d = Math.hypot(dx, dy)
        if (d > 1.05) {
          const step = Math.max(a.speed, master.speed * 1.08) * dt
          const clear = hasClearLine(area, { x: a.fx, y: a.fy }, { x: master.fx, y: master.fy }, 0.22)
          if (clear) {
            a.path = []
            const vx = (dx / d) * Math.min(step, d - 0.72)
            const vy = (dy / d) * Math.min(step, d - 0.72)
            const res = slideMove(area, { x: a.fx, y: a.fy }, vx, vy, 0.22)
            a.fx = res.pos.x
            a.fy = res.pos.y
            a.dir = dirFromVector(dx, dy, a.dir)
            a.walking = !res.blocked
            a.state = 'walk'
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
          a.walking = false
          a.state = 'idle'
          a.path = []
          a.dir = master.dir
        }
        continue
      }
    }

    // 固定冒險者小隊隊員（如曙光勇者團、星屑三重奏）：與隊長同區時平滑結伴跟行（遇牆自動繞障），避免隊長走遠後隊員卡牆落單
    if (a.followLeaderId) {
      const leader = agents.get(a.followLeaderId)
      if (leader) {
        const dx = leader.fx - a.fx
        const dy = leader.fy - a.fy
        const d = Math.hypot(dx, dy)
        if (d > 1.45) {
          const step = Math.max(a.speed, leader.speed * 1.1) * dt
          const clear = hasClearLine(area, { x: a.fx, y: a.fy }, { x: leader.fx, y: leader.fy }, 0.22)
          if (clear) {
            a.path = []
            const vx = (dx / d) * Math.min(step, d - 0.95)
            const vy = (dy / d) * Math.min(step, d - 0.95)
            const res = slideMove(area, { x: a.fx, y: a.fy }, vx, vy, 0.22)
            a.fx = res.pos.x
            a.fy = res.pos.y
            a.dir = dirFromVector(dx, dy, a.dir)
            a.walking = !res.blocked
            a.state = 'walk'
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
          continue
        }
      }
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
          a.timer = (a.role === 'child' ? 0.9 : 1.5) + nextRand(a) * (a.role === 'staff' ? 2.6 : 2.2)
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
            }, () => nextRand(a))
            a.bubble = line
            a.lastBubble = line
            a.bubbleTimer = 2.8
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

    // 3. 待機倒數完畢 -> 自主決定下一個鮮活行為（找附近人聊兩句 / 四處漫步 / 原地做事）
    a.walking = false
    a.timer -= dt
    if (a.timer > 0) continue

    // 3a. 檢查身旁有沒有同樣空閒的鄰居可以面對面聊兩句（城鎮／室內限定）
    if (a.role !== 'staff' && (area.kind === 'settlement' || area.kind === 'home' || area.indoor) && nextRand(a) < 0.28) {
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
        const line = pickChatBubble(() => nextRand(a), a.lastBubble)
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

    // 3b. 自主挑選新目標漫步（孩童為玩耍跑動）
    const roll = nextRand(a)
    const walkChance = a.role === 'staff' ? 0.68 : a.role === 'child' ? 0.88 : 0.82
    if (roll < walkChance) {
      if (pathBudget && pathBudget.left <= 0) {
        a.timer = 0.25 + nextRand(a) * 0.45
        continue
      }
      if (pathBudget) pathBudget.left--
      const path = pickWanderPath(area, a)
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

    // 3c. 原地轉身張望或做專屬職業／身分小動作（吟遊詩人高機率彈琴傳唱）
    const dirs: HeroDirection[] = ['down', 'left', 'right', 'up']
    a.dir = dirs[Math.floor(nextRand(a) * dirs.length)]!
    a.state = 'work'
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
  /** 正在與此怪物激戰中的冒險者 NPC id 列表（非空時地圖彈出「⚔ 支援」標籤） */
  engagedAllyIds: string[]
  fightTimer: number
  combatCooldown: number
  /** 若此怪物屬於公會近郊討伐／驅除委託的指定目標，記錄其 questId（頭頂標明黃水晶、不被路人冒險者搶殺） */
  questId?: string
  seedState: number
}

const FLEE_BUBBLES = ['精英怪！快撤！', '太危險了，先溜！', '打不過，快跑！', '得找隊友才行！'] as const
const ENGAGE_BUBBLES = ['發現魔物！迎敵！', '小心！接戰了！', '上啊！解決牠！'] as const
const ELITE_SQUAD_BUBBLES = ['全隊集火精英怪！', '陣型拉開，圍攻牠！', '兄弟們一起上！'] as const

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
      const existing = prev.get(id)
      if (existing) {
        existing.tier = tier
        existing.group = group
        existing.leadEnemyId = leadEnemyId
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

function pickMonsterWanderPath(area: Area, m: MonsterSimAgent): Vec2[] | null {
  const radius = m.questId ? (area.indoor || area.kind === 'settlement' ? 1.15 : 2.4) : (m.tier === 'elite' ? 4.2 : 5.0)
  for (let tries = 0; tries < 10; tries++) {
    const angle = nextMonsterRand(m) * Math.PI * 2
    const dist = (0.45 + nextMonsterRand(m) * 0.55) * radius
    const tx = m.homeX + Math.cos(angle) * dist
    const ty = m.homeY + Math.sin(angle) * dist
    if (!isPointWalkable(area, tx, ty, 0.24)) continue
    const path = findSmoothPath(area, { x: m.fx, y: m.fy }, { x: tx, y: ty }, { radius: 0.24, maxNodes: 260, allowGoalSnap: false })
    if (path && path.length) return path
  }
  return null
}

function pickFleePath(area: Area, agent: NpcSimAgent, threat: Vec2): Vec2[] | null {
  const awayX = agent.fx - threat.x
  const awayY = agent.fy - threat.y
  const baseAngle = Math.atan2(awayY || 0.01, awayX || 0.01)
  const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35]
  for (const off of offsets) {
    for (const dist of [4.6, 3.4, 2.4]) {
      const tx = agent.fx + Math.cos(baseAngle + off) * dist
      const ty = agent.fy + Math.sin(baseAngle + off) * dist
      if (!isPointWalkable(area, tx, ty, 0.22)) continue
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
      m.fightTimer = 0
      m.timer = 1.2
    }
  }

  const startFight = (m: MonsterSimAgent, adv: NpcSimAgent) => {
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
    const lead = participants[0]!
    m.facingLeft = lead.fx < m.fx
    m.dir = dirFromVector(lead.fx - m.fx, lead.fy - m.fy, m.facingLeft ? 'left' : 'right')
    if (!lead.bubble) {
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
          pathBudget.left--
          const p = pickFleePath(area, a, { x: threat.fx, y: threat.fy })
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
        if (!target || target.combatCooldown > 0) {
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

      // 掃描 2 格內的怪物（先檢查精英怪、再檢查普通怪）
      let nearElite: MonsterSimAgent | undefined
      let nearEliteD = MONSTER_DETECT_RANGE + 1e-6
      let nearNormal: MonsterSimAgent | undefined
      let nearNormalD = MONSTER_DETECT_RANGE + 1e-6
      for (const m of monsters) {
        if (m.combatCooldown > 0 || m.questId) continue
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
      const leadAlly = m.engagedAllyIds.length ? npcAgents.get(m.engagedAllyIds[0]!) : undefined
      if (leadAlly) {
        m.facingLeft = leadAlly.fx < m.fx
        m.dir = dirFromVector(leadAlly.fx - m.fx, leadAlly.fy - m.fy, m.facingLeft ? 'left' : 'right')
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
      pathBudget.left--
      const path = pickMonsterWanderPath(area, m)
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
  tickNpcAgents(area, npcAgents, dt, pcPos, pcMoving, clockDrivenIds, pathBudget)
}

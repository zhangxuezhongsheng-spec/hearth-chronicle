import type { HeroDirection } from './ui/heroSprites'

export interface PartyTrailSample {
  x: number
  y: number
  dir: HeroDirection
}

/** 隊友沿領隊足跡跟隨的間距（單位：地圖格） */
export const LOCAL_FOLLOWER_SPACING = 0.78
/** 小地圖領隊身後最多顯示幾名跟隨隊友 */
export const MAX_LOCAL_FOLLOWERS = 3
/** 軌跡最低採樣步長（避免原地微顫灌爆陣列） */
const MIN_SAMPLE_DIST = 0.045
/** 軌跡最大保留總長度（約 5.5 格，足夠 3 位隊友流暢轉彎） */
const MAX_TRAIL_LENGTH = 5.5

function oppositeVector(dir: HeroDirection): [number, number] {
  if (dir === 'left') return [1, 0]
  if (dir === 'right') return [-1, 0]
  if (dir === 'up') return [0, 1]
  return [0, -1]
}

export function dirFromDelta(dx: number, dy: number, fallback: HeroDirection): HeroDirection {
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return fallback
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right'
  return dy < 0 ? 'up' : 'down'
}

/**
 * 切換場景、開啟跟隨或重置位置時，沿領隊背後方向播種初始足跡：
 * - 若後方可站立（isPassable），依序往後排開，避免角色重疊
 * - 若後方是牆／建築，嘗試左右側可站格，最後才退回領隊腳下，絕不卡進障礙物
 */
export function seedFollowerTrail(
  x: number,
  y: number,
  dir: HeroDirection,
  followerCount: number,
  isPassable?: (px: number, py: number) => boolean,
): PartyTrailSample[] {
  const trail: PartyTrailSample[] = [{ x, y, dir }]
  const count = Math.max(0, Math.min(MAX_LOCAL_FOLLOWERS, followerCount))
  if (count === 0) return trail

  const [bx, by] = oppositeVector(dir)
  // 候選延伸方向：正後方優先，其次左右兩側
  const candidates: [number, number][] = [
    [bx, by],
    [-by, bx],
    [by, -bx],
  ]

  let curX = x
  let curY = y
  const stepsPerSlot = 4
  const stepDist = LOCAL_FOLLOWER_SPACING / stepsPerSlot
  for (let slot = 0; slot < count; slot++) {
    let picked: [number, number] | null = null
    for (const [vx, vy] of candidates) {
      const tx = curX + vx * LOCAL_FOLLOWER_SPACING
      const ty = curY + vy * LOCAL_FOLLOWER_SPACING
      if (!isPassable || isPassable(tx, ty)) {
        picked = [vx, vy]
        break
      }
    }
    if (!picked) break
    for (let s = 1; s <= stepsPerSlot; s++) {
      const nx = curX + picked[0] * stepDist * s
      const ny = curY + picked[1] * stepDist * s
      if (isPassable && !isPassable(nx, ny)) break
      trail.push({ x: nx, y: ny, dir })
    }
    curX = trail[trail.length - 1]!.x
    curY = trail[trail.length - 1]!.y
  }
  return trail
}

/** 將領隊最新位置插入足跡前端，並依總弧長修剪尾巴 */
export function recordLeaderTrail(
  trail: PartyTrailSample[],
  x: number,
  y: number,
  dir: HeroDirection,
): void {
  if (trail.length === 0) {
    trail.push({ x, y, dir })
    return
  }
  const head = trail[0]!
  const d = Math.hypot(x - head.x, y - head.y)
  if (d < MIN_SAMPLE_DIST) {
    head.dir = dir
    return
  }
  trail.unshift({ x, y, dir })

  let acc = 0
  let keep = trail.length
  for (let i = 1; i < trail.length; i++) {
    const prev = trail[i - 1]!
    const cur = trail[i]!
    acc += Math.hypot(cur.x - prev.x, cur.y - prev.y)
    if (acc > MAX_TRAIL_LENGTH) {
      keep = i + 1
      break
    }
  }
  if (keep < trail.length) trail.length = keep
}

/** 沿足跡往回採樣距離領隊 `distance` 格的平滑目標位置與朝向 */
export function sampleTrailAtDistance(
  trail: readonly PartyTrailSample[],
  distance: number,
  fallback: PartyTrailSample,
): PartyTrailSample {
  if (trail.length === 0) return fallback
  if (distance <= 0 || trail.length === 1) return trail[0]!

  let acc = 0
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1]!
    const b = trail[i]!
    const seg = Math.hypot(b.x - a.x, b.y - a.y)
    if (seg < 1e-6) continue
    if (acc + seg >= distance) {
      const t = (distance - acc) / seg
      const x = a.x + (b.x - a.x) * t
      const y = a.y + (b.y - a.y) * t
      // 朝向指向前一個足跡點（朝領隊前進方向看）
      const dir = dirFromDelta(a.x - b.x, a.y - b.y, a.dir)
      return { x, y, dir }
    }
    acc += seg
  }
  const last = trail[trail.length - 1]!
  return last
}

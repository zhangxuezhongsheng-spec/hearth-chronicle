import type { TimelineEntry } from '@/engine/types'

/** Shared by the path player and timeline scheduler; long paths must finish before the next entry. */
export const moveStepMs = (speed: 1 | 2): number => speed === 2 ? 95 : 170

export function entryPlaybackMs(t: TimelineEntry, speed: 1 | 2, backlog: number): number {
  if (t.staminaLog) return speed === 1 ? 120 : 80
  const steps = t.moves?.length
    ? Math.max(0, ...t.moves.filter(m => !m.teleport).map(m => Math.max(0, m.path.length - 1)))
    : Math.max(0, (t.movePath?.length ?? 1) - 1)
  const pause = steps > 0
    ? Math.max(280, steps * moveStepMs(speed) + 140)
    : t.action.startsWith('移動至')
      ? (speed === 1 ? 320 : 200)
      : backlog > 6 ? (speed === 1 ? 340 : 220) : (speed === 1 ? 620 : 400)
  // The hit reaction ends at (210 + 280) * slow, later than the lunge itself.
  const hasImpact = !!t.target || t.effects?.some(e => e.type === 'damage')
  return hasImpact ? Math.max(pause, Math.round(490 * (speed === 1 ? 1.32 : 1)) + 20) : pause
}

// 魯恩 Galgame 立繪表情差分統一入口

export type RuneMood = 'neutral' | 'serious' | 'smile' | 'shout' | 'worried' | 'smirk'

export const ALL_RUNE_MOODS: readonly RuneMood[] = [
  'neutral',
  'serious',
  'smile',
  'shout',
  'worried',
  'smirk',
]

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

export function runePortraitUrl(mood: RuneMood = 'neutral'): string {
  return `${BASE}portraits/rune/${mood}.webp?v=2`
}

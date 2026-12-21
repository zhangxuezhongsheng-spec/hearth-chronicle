// 可重現的亂數（mulberry32）。狀態存進 GameState，讀檔後的擲骰結果與存檔前一致。

export class Rng {
  constructor(public state: number) {}

  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** 含兩端的整數 */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1))
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('pick from empty list')
    return items[this.int(0, items.length - 1)]!
  }

  chance(p: number): boolean {
    return this.next() < p
  }

  /** 原地 Fisher-Yates 洗牌並回傳該陣列 */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i)
      const tmp = items[i]!
      items[i] = items[j]!
      items[j] = tmp
    }
    return items
  }
}

export interface DiceRoll {
  dice: string
  rolls: number[]
  total: number
}

const DICE_RE = /^(\d*)d(\d+)([+-]\d+)?$/

/** 擲骰，例如 "1d20+5"、"2d6"、"d8"。critical 時骰子數量加倍。 */
export function roll(rng: Rng, dice: string, critical = false): DiceRoll {
  const m = DICE_RE.exec(dice.replace(/\s+/g, ''))
  if (!m) throw new Error(`bad dice: ${dice}`)
  const count = (Number(m[1]) || 1) * (critical ? 2 : 1)
  const sides = Number(m[2])
  const mod = Number(m[3] ?? 0)
  const rolls = Array.from({ length: count }, () => rng.int(1, sides))
  return { dice, rolls, total: rolls.reduce((a, b) => a + b, 0) + mod }
}

export function withBonus(dice: string, bonus: number): string {
  if (bonus === 0) return dice
  return `${dice}${bonus > 0 ? '+' : ''}${bonus}`
}

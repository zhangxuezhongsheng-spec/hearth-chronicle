import type { Character } from './types'

export const BASE_STAMINA = 100
export const MAX_STAMINA = 200

/** STR ≤ 10 保持基础上限；10 以上按凸曲线增长，STR 30 正好达到 200。 */
export function maxStamina(character: Pick<Character, 'attrs'>): number {
  const str = Math.max(0, Math.min(30, Math.floor(Number(character.attrs.str) || 0)))
  const extra = Math.round((Math.max(0, str - 10) ** 2) / 4)
  return Math.min(MAX_STAMINA, BASE_STAMINA + extra)
}

/** 旧存档没有 stamina 时视为满体力；读取时永远夹在 0..上限。 */
export function currentStamina(character: Pick<Character, 'attrs' | 'stamina'>): number {
  const max = maxStamina(character)
  const value = typeof character.stamina === 'number' && Number.isFinite(character.stamina) ? Math.round(character.stamina) : max
  return Math.max(0, Math.min(max, value))
}

export function staminaRatio(character: Pick<Character, 'attrs' | 'stamina'>): number {
  const max = maxStamina(character)
  return max > 0 ? currentStamina(character) / max : 0
}

/** 体力比例对所有 d20 检定的情境修正。75% 与 50% 归中性段，25% 归低体力段。 */
export function staminaCheckBonus(character: Pick<Character, 'attrs' | 'stamina'>): number {
  const ratio = staminaRatio(character)
  if (ratio > 0.75) return 1
  if (ratio >= 0.5) return 0
  if (ratio >= 0.25) return -1
  return -2
}

export function staminaXpMultiplier(character: Pick<Character, 'attrs' | 'stamina'>): number {
  const ratio = staminaRatio(character)
  if (ratio > 0.75) return 1.1
  if (ratio >= 0.5) return 1
  if (ratio >= 0.25) return 0.9
  return 0.7
}

export interface StaminaChange {
  before: number
  after: number
  max: number
}

/** 正数恢复、负数消耗；写回角色并返回变化明细。 */
export function changeStamina(character: Character, delta: number): StaminaChange {
  const max = maxStamina(character)
  const before = currentStamina(character)
  const after = Math.max(0, Math.min(max, Math.round(before + delta)))
  character.stamina = after
  return { before, after, max }
}

export function setStamina(character: Character, value: number): StaminaChange {
  const max = maxStamina(character)
  const before = currentStamina(character)
  const after = Math.max(0, Math.min(max, Math.round(value)))
  character.stamina = after
  return { before, after, max }
}

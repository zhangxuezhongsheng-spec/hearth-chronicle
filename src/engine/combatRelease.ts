// 戰鬥中解放的加值（紙娃娃下方的總表；docs/LEWD_STATS.md 第 7、14.1、24 節，docs/FAMILY.md 第 4.3 節）：
// 拘束具、淫服、寄生物、懷孕的雙面效應，平常是減值、戰鬥中變成增益。拘束具的部分全身合計有上限（存檔規則），
// 每一項寫成「套上上限後的值」與「實際加總」，兩個不一樣時畫面寫成「迴避 +3（+5）」。和 combat.ts 開戰時算的一樣。

import type { Mods } from './data'
import { gameRule } from './gameRules'
import { MOD_NAME } from './gear'
import { parasiteTwoFace } from './parasites'
import { pregnancyTwoFace } from './pregCombat'
import { adultOutfitPieces, KEY_CUSTODY_NAME, outfitCombat, schoolsOf, twoFaceCombat } from './schools'
import { statusDef } from './data'
import type { Character, GameState } from './types'

export interface ReleaseRow {
  key: string
  name: string
  /** 戰鬥中實際生效的值（拘束具的部分套上全身上限） */
  value: number
  /** 還沒套上限的加總 */
  raw: number
  /** 鑰匙保管提高了這一項的上限：「眼罩的鑰匙交給同伴保管：迴避上限 +1」（滑鼠移上去看；沒有時沒有） */
  keyNote?: string
}

export interface CombatRelease {
  /** 慾望戰鬥關著、沒修流派：說明為什麼沒有 */
  off?: string
  rows: ReleaseRow[]
  /** 免疫的狀態（拘束程度 3） */
  immune: string[]
  /** 造成的慾望（淫服、寄生物） */
  lustBonus: number
  /** 懷孕後期：有隊友倒下時再加 */
  allyDown: ReleaseRow[]
  /** 來源：「拘束具 2 件」「淫服 3 件」「寄生」「懷孕」 */
  sources: string[]
}

const ORDER = ['initiative', 'hit', 'evade', 'save', 'damage', 'dr', 'ap_regen', 'crit']
const nameOf = (k: string) => (k === 'initiative' ? '先攻' : MOD_NAME[k] ?? k)

function add(into: Record<string, number>, mods: Mods | undefined) {
  for (const [k, v] of Object.entries(mods ?? {})) if (v) into[k] = (into[k] ?? 0) + v
}
function rows(value: Record<string, number>, raw: Record<string, number>): ReleaseRow[] {
  const keys = [...new Set([...Object.keys(value), ...Object.keys(raw)])].filter((k) => value[k] || raw[k])
  keys.sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99))
  return keys.map((key) => ({ key, name: nameOf(key), value: value[key] ?? 0, raw: raw[key] ?? 0 }))
}

/** 慾望戰鬥已移除：不再提供雙面效應戰鬥加成 */
export function combatRelease(_state: GameState | null | undefined, _c: Character): CombatRelease {
  return { rows: [], immune: [], lustBonus: 0, allyDown: [], sources: [] }
}

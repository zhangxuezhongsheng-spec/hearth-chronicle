// 多出來的經驗的用途（docs/PERKS.md 4.3 節；data/rules/progression.json 的 xp_sinks）：
// 鑽研特質（一次學特質的機會：三選一，或寫說法交給 AI）、苦練屬性（30 級滿級後換一點屬性點）、鑽研技能（補學一個基礎期技能：三選一）。
// 花費 = 起始花費 × 倍率 ^ 已經換過幾次（存檔規則 xpPerkBase、xpPerkMult……，預設在 xp_sinks），三種各算各的（Character.xpSinks）；從目前的經驗扣，還沒滿級時會延後升級。

import { attributeRules, progression } from './data'
import { abilityChoices, baseLearnable, settleSinkPending } from './character'
export { sinkPending, settleSinkPending } from './character'
import { learnablePerks, offerPerks } from './perks'
import type { Rng } from './rng'
import { gameRule, type NumericRule } from './gameRules'
import type { Character, GameState } from './types'

export type XpSink = 'perk' | 'attr' | 'ability'
export const XP_SINKS: XpSink[] = ['perk', 'attr', 'ability']

const rule = (kind: XpSink) => progression.xp_sinks[kind]

export function xpSinkName(kind: XpSink): string {
  return rule(kind).name
}

/** 換過幾次 */
export function xpSinkCount(c: Character, kind: XpSink): number {
  return c.xpSinks?.[kind] ?? 0
}

const RULE_KEYS: Record<XpSink, [NumericRule, NumericRule]> = {
  perk: ['xpPerkBase', 'xpPerkMult'], attr: ['xpAttrBase', 'xpAttrMult'], ability: ['xpAbilityBase', 'xpAbilityMult'],
}

/** 下一次的花費：起始花費 × 倍率 ^ 換過幾次（起始花費與倍率是存檔規則；沒給 state 時用預設） */
export function xpSinkCost(c: Character, kind: XpSink, state?: Pick<GameState, 'options'> | null): number {
  const [base, mult] = RULE_KEYS[kind]
  return Math.round(gameRule(state, base) * gameRule(state, mult) ** xpSinkCount(c, kind))
}

/** 鑽研特質的選項來源（和升級一樣：慾望流派的特質不在裡面） */
const perkPool = (c: Character) => learnablePerks(c).filter((p) => !p.school)

/** 不能換的原因（可以時是 undefined） */
export function xpSinkBlocked(c: Character, kind: XpSink, state?: Pick<GameState, 'options'> | null): string | undefined {
  const r = rule(kind)
  if (c.level < r.min_level) return `${r.min_level} 級之後才能${r.name}`
  if (kind === 'perk' && c.perkOffers?.some((o) => o.source.startsWith(r.name))) return '先處理上一次鑽研特質的機會'
  if (kind === 'perk' && !perkPool(c).length) return '沒有還能學的特質'
  if (kind === 'attr' && attributeRules.attributes.every((a) => c.attrs[a.id] >= attributeRules.score.max)) return '屬性都到上限了'
  if (kind === 'attr' && c.attrPoints >= attrRoom(c)) return `手上的 ${c.attrPoints} 點屬性已經夠把屬性加滿了`
  if (kind === 'ability' && c.pendingAbilityChoices?.length) return '先選完還沒選的技能'
  if (kind === 'ability' && !baseLearnable(c).length) return '沒有還能鑽研的基礎技能'
  const cost = xpSinkCost(c, kind, state)
  if (c.xp < cost) return `經驗不夠（要 ${cost}，現在 ${c.xp}）`
  return undefined
}

/** 屬性還能加幾點：每個屬性離上限還差多少的總和 */
export function attrRoom(c: Pick<Character, 'attrs'>): number {
  return attributeRules.attributes.reduce((n, a) => n + Math.max(0, attributeRules.score.max - c.attrs[a.id]), 0)
}

/**
 * 加不上去的屬性點（屬性都快滿了，手上的點數比還能加的多）：用經驗換來的退回經驗（照當時的花費，最後換的先退），
 * 升級給的直接收回。回傳退回的經驗（沒有多的時是 0）。分配完、讀檔時呼叫，免得「待處理」卡著消不掉。
 */
export function refundSpareAttrPoints(c: Character, state?: Pick<GameState, 'options'> | null): number {
  const spare = c.attrPoints - attrRoom(c)
  if (spare <= 0) return 0
  settleSinkPending(c)
  const bought = Math.min(spare, c.xpSinkPending?.attr ?? 0)
  let xp = 0
  for (let i = 0; i < bought; i++) {
    const n = xpSinkCount(c, 'attr')
    if (n <= 0) break
    ;(c.xpSinks ??= {}).attr = n - 1
    xp += xpSinkCost(c, 'attr', state)
  }
  c.xp += xp
  c.attrPoints -= spare
  if (c.respecPoints) c.respecPoints = Math.min(c.respecPoints, c.attrPoints)
  if (!c.respecPoints) delete c.respecPoints
  if (c.xpSinkPending?.attr) c.xpSinkPending = { ...c.xpSinkPending, attr: c.xpSinkPending.attr - bought }
  settleSinkPending(c)
  return xp
}

/** 用經驗換：扣經驗、記一次，給特質的機會、屬性點或技能三選一。回傳一句說明 */
export function spendXp(c: Character, kind: XpSink, rng: Rng, state?: Pick<GameState, 'options'> | null): string {
  const why = xpSinkBlocked(c, kind, state)
  if (why) throw new Error(why)
  const r = rule(kind)
  const cost = xpSinkCost(c, kind, state)
  const n = xpSinkCount(c, kind) + 1
  if (kind === 'perk') {
    const pool = perkPool(c)
    const picks: string[] = []
    while (picks.length < 3 && pool.length) picks.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!.id)
    if (!offerPerks(c, `${r.name}（第 ${n} 次）`, picks)) throw new Error('沒有還能學的特質')
  } else if (kind === 'attr') {
    settleSinkPending(c)
    c.attrPoints += 1
    c.xpSinkPending = { ...c.xpSinkPending, attr: (c.xpSinkPending?.attr ?? 0) + 1 }
  } else {
    settleSinkPending(c)
    c.pendingAbilityChoices = [...(c.pendingAbilityChoices ?? []), abilityChoices(c, rng)]
    c.xpSinkPending = { ...c.xpSinkPending, ability: (c.xpSinkPending?.ability ?? 0) + 1 }
  }
  c.xp -= cost
  ;(c.xpSinks ??= {})[kind] = n
  const what = kind === 'perk' ? '一次學特質的機會（在事件視窗選）' : kind === 'attr' ? '一點屬性點' : '一次技能三選一（在能力分頁選）'
  return `${c.name}${r.name}：花了 ${cost} 經驗，得到${what}。`
}

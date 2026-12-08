// 《博德之門 3》風格戰鬥行動結果預判（純函式計算，不消耗亂數、不修改戰鬥狀態）。
// 精準反映本遊戲的命中競骰、迴避下限、優勢／劣勢、半掩體 +2、貼臉遠程劣勢、抗性弱點、物理減傷 DR 與借機攻擊威脅。

import { dexEvadeBonus, evadeFloor, luckyThreshold, mod } from './character'
import {
  abilityRangeOf, castCircle, defenseMult, isActive, isFriendlyFireAoe, isInRange, isThreatened, moveProvokesOpportunity,
  offenseMult, weaponRangeOf, type Combatant, type CombatState, type ReachableCell,
} from './combat'
import {
  canMeleeAcrossElevation, elevationAt, elevationCombatMod, elevationTierName, FLANK_MULT, flankRelation, gridDist,
  hasCover, hasLineOfSight, posKey, pushDestination, tileAt, type FlankKind,
} from './combatGrid'
import {
  attrName, combatRules, damageType, damageTypeName, statusDef, type AbilityDef, type AttrId, type DamagePart, type Mods,
} from './data'
import { hasClassPassive, hasTriumphReady, isWufuPoiseTriggered, rogueCritBonus } from './combatTriggers'
import { upcastAbility, upcastLevels } from './upcast'

export interface PreviewTag {
  text: string
  kind: 'adv' | 'dis' | 'info' | 'warn' | 'kill'
}

export interface AffinityBadge {
  kind: 'weak' | 'resist' | 'immune'
  label: string
  mult: number
  typeName: string
}

export interface UnitAffinityTag {
  type: string
  typeName: string
  kind: 'weak' | 'resist' | 'immune'
  mult: number
  label: string
}

export interface TargetPreview {
  targetId: string
  targetName: string
  hp: number
  maxHp: number
  tempHp: number
  kind: 'damage' | 'heal' | 'buff' | 'debuff' | 'shove'
  damageMin: number
  damageMax: number
  damageType?: string
  healMin: number
  healMax: number
  /** 行動生效後的預計剩餘生命區間（治療時為回復後生命） */
  remainMin: number
  remainMax: number
  canKill: boolean
  guaranteedKill: boolean
  hitChance?: number
  critChance?: number
  saveInfo?: { attrName: string; dc: number; failChance: number; onSave: 'half' | 'none' }
  shoveInfo?: { successChance: number; willCollide: boolean; collisionMin: number; collisionMax: number }
  statuses: string[]
  tags: PreviewTag[]
  /** 範圍傷害技能波及同陣營友軍 */
  friendlyFire?: boolean
  /** 側襲（+30%）或背襲（+50%） */
  flank?: FlankKind
  /** 目標對此攻擊／技能傷害屬性的弱點／抗性／免疫標記 */
  affinity?: AffinityBadge | null
}

export interface MovePreview {
  cost: number
  moveLeft: number
  hasDifficult: boolean
  entersThreat: boolean
  gainsCover: boolean
  provokers: { id: string; name: string; dmgMin: number; dmgMax: number; hitChance: number }[]
}

export interface BlockedPreview {
  reason: string
}

function parseDiceRange(dice: string): [number, number] {
  const m = /^(\d*)d(\d+)([+-]\d+)?$/.exec(dice.trim())
  if (!m) {
    const n = Number(dice) || 0
    return [n, n]
  }
  const count = m[1] ? Number(m[1]) : 1
  const sides = Number(m[2])
  const bonus = m[3] ? Number(m[3]) : 0
  return [count + bonus, count * sides + bonus]
}

function modsSum(c: Combatant): Required<Mods> {
  const total: Required<Mods> = { hit: 0, evade: 0, save: 0, damage: 0, dr: 0, ap_regen: 0, crit: 0, threat: 0, initiative: 0 }
  const add = (m?: Mods) => {
    for (const [k, v] of Object.entries(m ?? {})) total[k as keyof Mods] += v ?? 0
  }
  add(c.baseMods)
  for (const s of c.statuses) add(statusDef(s.id).mods)
  return total
}

function hasStun(c: Combatant): boolean {
  return c.statuses.some((s) => statusDef(s.id).control === 'stun')
}

function attrOfAbility(actor: Combatant, a?: AbilityDef): AttrId {
  if (!a?.attr) return actor.weapon.attr
  return a.attr === 'casting' ? actor.castingAttr : a.attr
}

/** 1d20 在優勢(+1)／正常(0)／劣勢(-1)下擲出各面 1..20 的精確機率分佈 */
function d20Dist(advSign: number): number[] {
  const probs = Array.from({ length: 21 }, () => 0)
  if (advSign === 0) {
    for (let i = 1; i <= 20; i++) probs[i] = 1 / 20
    return probs
  }
  for (let a = 1; a <= 20; a++) {
    for (let b = 1; b <= 20; b++) {
      const v = advSign > 0 ? Math.max(a, b) : Math.min(a, b)
      probs[v]! += 1 / 400
    }
  }
  return probs
}

/** 計算命中率、暴擊率與優劣勢來源明細 */
function computeHitMetrics(combat: CombatState, actor: Combatant, target: Combatant, a?: AbilityDef) {
  let adv = 0
  let dis = 0
  const tags: PreviewTag[] = []

  if (a?.adv) { adv++; tags.push({ text: `▲ 優勢（${a.name}）`, kind: 'adv' }) }
  for (const s of actor.statuses) {
    const def = statusDef(s.id)
    if (def.advantage?.includes('attack')) { adv++; tags.push({ text: `▲ 優勢（${def.name}）`, kind: 'adv' }) }
    if (def.disadvantage?.includes('attack')) { dis++; tags.push({ text: `▼ 劣勢（${def.name}）`, kind: 'dis' }) }
  }
  for (const s of target.statuses) {
    const def = statusDef(s.id)
    if (def.attacked_advantage) { adv++; tags.push({ text: `▲ 優勢（目標${def.name}）`, kind: 'adv' }) }
    if (def.attacked_disadvantage) { dis++; tags.push({ text: `▼ 劣勢（目標${def.name}）`, kind: 'dis' }) }
  }

  const atkRange = a ? abilityRangeOf(actor, a) : weaponRangeOf(actor)
  if (combat.grid && atkRange >= 3 && isThreatened(combat, actor)) {
    dis++
    tags.push({ text: '▼ 近戰威脅（貼臉遠程劣勢）', kind: 'dis' })
  }

  const cover = !!combat.grid && !!actor.pos && !!target.pos && atkRange >= 3 && !a?.ignore_los && hasCover(combat.grid, actor.pos, target.pos)
  if (cover) tags.push({ text: '🛡 目標半掩體（迴避 +2）', kind: 'warn' })

  const elevMod = combat.grid && actor.pos && target.pos ? elevationCombatMod(combat.grid, actor.pos, target.pos) : null
  const highGroundHit = elevMod?.hitBonus ?? 0
  if (elevMod && elevMod.adv > 0) {
    adv++
    tags.push({ text: `▲ ⛰ ${elevMod.label}（優勢・命中 +${highGroundHit}）`, kind: 'adv' })
  } else if (elevMod && elevMod.adv < 0) {
    dis++
    tags.push({ text: `▼ ⛰ ${elevMod.label}（劣勢）`, kind: 'dis' })
  }

  const atkMods = modsSum(actor)
  const tgtMods = modsSum(target)
  const atkAttr = attrOfAbility(actor, a)
  const triumphHit = hasTriumphReady(actor) ? 2 : 0
  if (triumphHit) tags.push({ text: '⚔ 乘勝（命中 +2、傷害 +20%）', kind: 'adv' })
  const atkBonus = actor.prof + mod(actor.attrs[atkAttr]) + atkMods.hit + (a?.hit ?? 0) + triumphHit + highGroundHit
  const targetCtrls = new Set<string>(target.statuses.map((s) => statusDef(s.id).control).filter((c): c is NonNullable<typeof c> => !!c))
  const flankKind = combat.grid && actor.pos && target.pos && target.facing ? flankRelation(actor.pos, target.pos, target.facing) : 'front'
  const rogueBonus = rogueCritBonus(combat, actor, target, flankKind, targetCtrls)
  if (rogueBonus.bonus > 0) tags.push({ text: `🗡 致命破綻（暴擊閾值 -${rogueBonus.bonus}）`, kind: 'adv' })
  const arcaneBurst = a?.type === 'spell' && hasClassPassive(actor, 'wizard') && !!actor.passiveState?.arcaneBurstReady
  if (arcaneBurst) tags.push({ text: '💥 奧術爆發（必定幸運一擊）', kind: 'adv' })
  const critThresh = arcaneBurst ? 1 : luckyThreshold(actor.attrs, atkMods.crit + (a?.crit ?? 0) + rogueBonus.bonus)

  const atkDist = d20Dist(Math.sign(adv - dis))
  let critProb = 0
  for (let n = critThresh; n <= 20; n++) critProb += atkDist[n]!

  const stunned = hasStun(target)
  if (stunned) {
    tags.push({ text: '⚡ 目標暈眩（迴避 0，必中）', kind: 'adv' })
    const hitProb = 1 - atkDist[1]! // 僅自然 1 失手
    return { hitChance: Math.round(hitProb * 100), critChance: Math.round(critProb * 100), tags }
  }

  // 防守方迴避骰分佈
  let evAdv = 0
  let evDis = 0
  for (const s of target.statuses) {
    const def = statusDef(s.id)
    if (def.advantage?.includes('evade')) evAdv++
    if (def.disadvantage?.includes('evade')) evDis++
  }
  const evDist = d20Dist(Math.sign(evAdv - evDis))
  const floor = evadeFloor(target.attrs, target.armorDexCap)
  const evBonus = dexEvadeBonus(target.attrs, target.armorDexCap) + target.armorEvade + tgtMods.evade + (cover ? 2 : 0)
  if (target.armorDexCap === 0 && target.armorEvade > 0) tags.push({ text: `🛡 重甲防禦 +${target.armorEvade}`, kind: 'warn' })

  let hitProb = 0
  for (let n = 1; n <= 20; n++) {
    const pa = atkDist[n]!
    if (pa === 0) continue
    if (n >= critThresh) {
      hitProb += pa
      continue
    }
    if (n === 1) continue
    const atkTotal = n + atkBonus
    for (let e = 1; e <= 20; e++) {
      const pe = evDist[e]!
      if (pe === 0) continue
      const evTotal = Math.max(floor, e) + evBonus
      if (atkTotal >= evTotal) hitProb += pa * pe
    }
  }
  return { hitChance: Math.round(hitProb * 100), critChance: Math.round(critProb * 100), tags }
}

function fmtMult(m: number): string {
  return String(Math.round(m * 100) / 100)
}

/** 彙整單位目前所有的屬性弱點、抗性與免疫（同時計入基礎 resist、分組抗性如 physical 與身上臨時狀態，絕不因未知 key 崩潰） */
export function unitAffinityTags(unit: Combatant): UnitAffinityTag[] {
  const types = new Set<string>(Object.keys(unit.resist ?? {}))
  for (const s of unit.statuses ?? []) {
    const res = statusDef(s.id).resist
    if (res) {
      for (const k of Object.keys(res)) types.add(k)
    }
  }
  const out: UnitAffinityTag[] = []
  for (const type of types) {
    let rawMult = 1
    try {
      rawMult = defenseMult(unit, type)
    } catch {
      // 分組鍵（如 physical / elemental）或舊存檔非標準鍵：安全退回直接加總該鍵的基礎與狀態修正
      let delta = unit.resist?.[type] ?? 0
      for (const s of unit.statuses ?? []) {
        delta += statusDef(s.id).resist?.[type] ?? 0
      }
      rawMult = Math.max(0, 1 + delta)
    }
    const mult = Math.round(rawMult * 100) / 100
    if (Math.abs(mult - 1) < 0.001) continue
    const typeName = damageTypeName(type)
    if (mult === 0) {
      out.push({ type, typeName, kind: 'immune', mult: 0, label: `${typeName} 免疫` })
    } else if (mult > 1) {
      out.push({ type, typeName, kind: 'weak', mult, label: `${typeName} 弱點 ×${fmtMult(mult)}` })
    } else {
      out.push({ type, typeName, kind: 'resist', mult, label: `${typeName} 抗性 ×${fmtMult(mult)}` })
    }
  }
  const rank = (k: UnitAffinityTag['kind']) => (k === 'weak' ? 0 : k === 'resist' ? 1 : 2)
  out.sort((a, b) => rank(a.kind) - rank(b.kind) || (a.kind === 'weak' ? b.mult - a.mult : a.mult - b.mult))
  return out
}

/** 計算指定單位對某技能／法術傷害屬性的弱點／抗性／免疫（供 AOE 頭頂徽章與懸停預覽共用） */
export function abilityAffinityAgainst(
  actor: Combatant,
  target: Combatant,
  ability?: AbilityDef,
): AffinityBadge | null {
  const parts = ability?.damage
  if (!parts?.length) return null

  let allImmune = true
  let bestWeak: { mult: number; typeName: string } | null = null
  let bestResist: { mult: number; typeName: string } | null = null
  let firstImmuneType = ''

  for (const p of parts) {
    const type = p.weapon ? actor.weapon.type : (p.type ?? actor.weapon.type)
    const mult = Math.round(defenseMult(target, type) * 100) / 100
    const typeName = damageTypeName(type)
    if (mult > 0) allImmune = false
    if (mult === 0 && !firstImmuneType) firstImmuneType = typeName
    if (mult > 1 && (!bestWeak || mult > bestWeak.mult)) {
      bestWeak = { mult, typeName }
    } else if (mult > 0 && mult < 1 && (!bestResist || mult < bestResist.mult)) {
      bestResist = { mult, typeName }
    }
  }

  if (allImmune) {
    return { kind: 'immune', label: '免疫', mult: 0, typeName: firstImmuneType || damageTypeName(actor.weapon.type) }
  }
  if (bestWeak && bestResist) {
    if (bestWeak.mult - 1 >= 1 - bestResist.mult) {
      return { kind: 'weak', label: `弱點 ×${fmtMult(bestWeak.mult)}`, mult: bestWeak.mult, typeName: bestWeak.typeName }
    }
    return { kind: 'resist', label: `抗性 ×${fmtMult(bestResist.mult)}`, mult: bestResist.mult, typeName: bestResist.typeName }
  }
  if (bestWeak) {
    return { kind: 'weak', label: `弱點 ×${fmtMult(bestWeak.mult)}`, mult: bestWeak.mult, typeName: bestWeak.typeName }
  }
  if (bestResist) {
    return { kind: 'resist', label: `抗性 ×${fmtMult(bestResist.mult)}`, mult: bestResist.mult, typeName: bestResist.typeName }
  }
  if (firstImmuneType) {
    return { kind: 'resist', label: '部分免疫', mult: 0.5, typeName: firstImmuneType }
  }
  return null
}

/** 計算傷害上下限（考慮武器／法術骰、倍率、屬性抗性／弱點與物理護甲 DR） */
function computeDamageRange(
  actor: Combatant,
  target: Combatant,
  parts: DamagePart[],
  a?: AbilityDef,
  tags?: PreviewTag[],
  flankMult = 1,
): { min: number; max: number; mainType: string } {
  const flatDmg = modsSum(actor).damage
  const tgtMods = modsSum(target)
  const hits = a?.hits ?? 1
  const abilityMult = a?.mult ?? 1
  const dmgMult = actor.dmgMult ?? 1
  const weaponMult = actor.weaponMult ?? 1
  const triumphMult = hasTriumphReady(actor) && (!a || a.resolve === 'attack') ? 1.2 : 1
  const poise = isWufuPoiseTriggered(actor, a ? 'skill' : 'attack')
  if (poise && tags) tags.push({ text: '🥋 剛柔破勢（無視 100% 物理 DR）', kind: 'adv' })
  const cantripMult = a?.type === 'cantrip' ? 1 + combatRules.cantrip.scale_levels.filter((lv) => actor.level >= lv).length : 1

  let totalMin = 0
  let totalMax = 0
  let mainType = actor.weapon.type
  let topMax = -1
  let notedResist = false

  for (const p of parts) {
    let lo = 0
    let hi = 0
    let type = p.type ?? actor.weapon.type
    if (p.weapon) {
      const [dLo, dHi] = parseDiceRange(actor.weapon.dice)
      const bonus = mod(actor.attrs[actor.weapon.attr]) + flatDmg
      lo = Math.floor((dLo + bonus) * weaponMult)
      hi = Math.floor((dHi + bonus) * weaponMult)
      type = actor.weapon.type
    } else {
      const [dLo, dHi] = parseDiceRange(p.dice ?? '1d4')
      lo = dLo * cantripMult
      hi = dHi * cantripMult
      if (p.scale) {
        const extra = Math.floor((actor.level - 1) / p.scale.per)
        const [sLo, sHi] = parseDiceRange(p.scale.dice)
        lo += sLo * extra
        hi += sHi * extra
      }
      if (p.mod) {
        const m = mod(actor.attrs[attrOfAbility(actor, a)])
        lo += m
        hi += m
      }
    }
    const off = offenseMult(actor, type)
    const def = defenseMult(target, type)
    if (!notedResist && tags && def !== 1) {
      notedResist = true
      if (def > 1) tags.push({ text: `🔥 弱點（${damageTypeName(type)} ×${def.toFixed(2).replace(/\.00$/, '')}）`, kind: 'adv' })
      else if (def === 0) tags.push({ text: `🛡 免疫（${damageTypeName(type)}）`, kind: 'dis' })
      else tags.push({ text: `🛡 抗性（${damageTypeName(type)} ×${def.toFixed(2).replace(/\.00$/, '')}）`, kind: 'warn' })
    }
    const mult = off * abilityMult * flankMult * def * dmgMult * triumphMult
    const isPhys = damageType(type).group === 'physical'
    const dr = (p.pierce ? 0 : (isPhys && !poise ? target.armorDr : 0) + tgtMods.dr)
    const finalLo = Math.max(0, Math.round(lo * mult) - dr)
    const finalHi = Math.max(0, Math.round(hi * mult) - dr)
    totalMin += finalLo
    totalMax += finalHi
    if (finalHi > topMax) { topMax = finalHi; mainType = type }
  }

  return { min: totalMin * hits, max: totalMax * hits, mainType: damageTypeName(mainType) }
}

/** 計算對指定目標執行武器攻擊／技能／推擠的完整 BG3 預判結果 */
export function previewTargetOutcome(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  opt: { kind: 'attack' | 'shove' | 'ability'; ability?: AbilityDef; circle?: number },
): TargetPreview {
  const tags: PreviewTag[] = []
  const statuses: string[] = []

  // 1) 推擠預判
  if (opt.kind === 'shove') {
    const actorMod = Math.max(mod(actor.attrs.str), mod(actor.attrs.dex))
    const targetMod = Math.max(mod(target.attrs.str), mod(target.attrs.dex))
    const dc = 10 + targetMod
    const bonus = actor.prof + actorMod
    const need = dc - bonus
    const succ = Math.max(0, Math.min(20, 21 - need)) * 5
    const occ = new Set<string>()
    for (const c of combat.combatants) if (isActive(c) && c.pos && c.id !== target.id) occ.add(posKey(c.pos.x, c.pos.y))
    const res = combat.grid && actor.pos && target.pos ? pushDestination(combat.grid, actor.pos, target.pos, 1, occ) : { moved: 1, collided: false }
    if (res.collided) tags.push({ text: '💥 會撞上障礙物：追加 1~4 鈍擊傷害', kind: 'adv' })
    else if (res.moved > 0) tags.push({ text: '💨 成功時向後推退 1 格', kind: 'info' })
    const dmgMin = res.collided ? 1 : 0
    const dmgMax = res.collided ? 4 : 0
    const effHp = target.hp + target.tempHp
    return {
      targetId: target.id, targetName: target.name, hp: target.hp, maxHp: target.maxHp, tempHp: target.tempHp,
      kind: 'shove',
      damageMin: dmgMin, damageMax: dmgMax, damageType: res.collided ? '鈍擊' : undefined,
      healMin: 0, healMax: 0,
      remainMin: Math.max(0, target.hp - Math.max(0, dmgMax - target.tempHp)),
      remainMax: Math.max(0, target.hp - Math.max(0, dmgMin - target.tempHp)),
      canKill: dmgMax >= effHp && dmgMax > 0,
      guaranteedKill: dmgMin >= effHp && dmgMin > 0,
      shoveInfo: { successChance: succ, willCollide: res.collided, collisionMin: 1, collisionMax: 4 },
      statuses: [],
      tags,
    }
  }

  const flank: FlankKind = combat.grid && actor.pos && target.pos && target.facing && actor.id !== target.id && actor.side !== target.side
    ? flankRelation(actor.pos, target.pos, target.facing)
    : 'front'
  const flankMult = FLANK_MULT[flank]

  // 2) 武器普通攻擊
  if (opt.kind === 'attack' || !opt.ability) {
    const { hitChance, critChance, tags: hitTags } = computeHitMetrics(combat, actor, target)
    tags.push(...hitTags)
    if (flank === 'back') tags.unshift({ text: '🗡 背襲 +50% 傷害', kind: 'adv' })
    else if (flank === 'side') tags.unshift({ text: '⚡ 側襲 +30% 傷害', kind: 'adv' })
    const dmg = computeDamageRange(actor, target, [{ weapon: true }], undefined, tags, flankMult)
    const remainMin = Math.max(0, target.hp - Math.max(0, dmg.max - target.tempHp))
    const remainMax = Math.max(0, target.hp - Math.max(0, dmg.min - target.tempHp))
    const canKill = dmg.max >= target.hp + target.tempHp && dmg.max > 0
    const guaranteedKill = dmg.min >= target.hp + target.tempHp && hitChance >= 95
    if (guaranteedKill) tags.push({ text: '💀 命中必殺！', kind: 'kill' })
    else if (canKill) tags.push({ text: '💀 有機會擊殺', kind: 'kill' })
    return {
      targetId: target.id, targetName: target.name, hp: target.hp, maxHp: target.maxHp, tempHp: target.tempHp,
      kind: 'damage',
      damageMin: dmg.min, damageMax: dmg.max, damageType: dmg.mainType,
      healMin: 0, healMax: 0, remainMin, remainMax, canKill, guaranteedKill,
      hitChance, critChance, statuses, tags, flank,
    }
  }

  // 3) 能力／法術（含升環計算）
  let a = opt.ability
  if (a.type === 'spell') {
    const c = castCircle(actor, a, opt.circle)
    if (c !== null) a = upcastAbility(a, upcastLevels(a, c))
  }
  for (const ap of a.apply ?? []) {
    if ((ap.to ?? 'target') === 'target' || (ap.to === 'enemies' && target.side !== actor.side) || (ap.to === 'allies' && target.side === actor.side)) {
      statuses.push(`${statusDef(ap.status).name}（${ap.turns}回合）`)
    }
  }
  if (a.move?.kind === 'knockback') tags.push({ text: `💨 擊退 ${a.move.dist} 格`, kind: 'info' })
  if (a.move?.kind === 'retreat') tags.push({ text: `↩ 攻擊後安全後撤 ${a.move.dist} 格`, kind: 'info' })
  if (a.move?.kind === 'charge') tags.push({ text: `⚡ 衝鋒貼身發動攻擊`, kind: 'info' })

  // 治療類
  if (a.heal && !a.damage?.length) {
    const h = a.heal
    let lo = 0
    let hi = 0
    if (h.full) {
      lo = target.maxHp
      hi = target.maxHp
    } else {
      const [dLo, dHi] = h.dice ? parseDiceRange(h.dice) : [0, 0]
      const extra = (h.flat ?? 0) + (h.mod ? mod(actor.attrs[attrOfAbility(actor, a)]) : 0) + (h.level ? actor.level : 0)
      lo = Math.max(1, dLo + extra)
      hi = Math.max(1, dHi + extra)
    }
    return {
      targetId: target.id, targetName: target.name, hp: target.hp, maxHp: target.maxHp, tempHp: target.tempHp,
      kind: 'heal',
      damageMin: 0, damageMax: 0, healMin: lo, healMax: hi,
      remainMin: Math.min(target.maxHp, target.hp + lo),
      remainMax: Math.min(target.maxHp, target.hp + hi),
      canKill: false, guaranteedKill: false, statuses, tags,
    }
  }

  // 純 Buff / Debuff（無傷害）
  if (!a.damage?.length) {
    let saveInfo: TargetPreview['saveInfo']
    if (a.resolve === 'save') {
      const saveAttr = a.save ?? 'dex'
      const dc = combatRules.save.dc_base + actor.prof + mod(actor.attrs[attrOfAbility(actor, a)])
      const bonus = mod(target.attrs[saveAttr]) + modsSum(target).save + (target.saveBonus?.[saveAttr] ?? 0)
      const failCount = Math.max(0, Math.min(20, dc - bonus - 1))
      saveInfo = { attrName: attrName(saveAttr), dc, failChance: Math.round((failCount / 20) * 100), onSave: a.on_save ?? 'none' }
    }
    return {
      targetId: target.id, targetName: target.name, hp: target.hp, maxHp: target.maxHp, tempHp: target.tempHp,
      kind: target.side === actor.side ? 'buff' : 'debuff',
      damageMin: 0, damageMax: 0, healMin: 0, healMax: 0,
      remainMin: target.hp, remainMax: target.hp, canKill: false, guaranteedKill: false,
      saveInfo, statuses, tags,
    }
  }

  // 傷害類能力
  const friendlyFire = target.side === actor.side && target.id !== actor.id && isFriendlyFireAoe(a)
  if (friendlyFire) {
    tags.unshift({ text: '⚠ 友方傷害：檢定未過將受到誤傷', kind: 'dis' })
  } else if (flank === 'back') {
    tags.unshift({ text: '🗡 背襲 +50% 傷害', kind: 'adv' })
  } else if (flank === 'side') {
    tags.unshift({ text: '⚡ 側襲 +30% 傷害', kind: 'adv' })
  }
  const dmg = computeDamageRange(actor, target, a.damage, a, tags, friendlyFire ? 1 : flankMult)
  let hitChance: number | undefined
  let critChance: number | undefined
  let saveInfo: TargetPreview['saveInfo']

  if (a.resolve === 'attack') {
    const m = computeHitMetrics(combat, actor, target, a)
    hitChance = m.hitChance
    critChance = m.critChance
    tags.unshift(...m.tags)
  } else if (a.resolve === 'save' || friendlyFire) {
    const saveAttr = a.save ?? 'dex'
    const dc = combatRules.save.dc_base + actor.prof + mod(actor.attrs[attrOfAbility(actor, a)])
    const bonus = mod(target.attrs[saveAttr]) + modsSum(target).save + (target.saveBonus?.[saveAttr] ?? 0)
    const failCount = Math.max(0, Math.min(20, dc - bonus - 1))
    const onSave = friendlyFire ? 'none' : (a.on_save ?? 'half')
    saveInfo = { attrName: attrName(saveAttr), dc, failChance: Math.round((failCount / 20) * 100), onSave }
    tags.push({ text: `${attrName(saveAttr)}豁免 DC ${dc}（${onSave === 'half' ? '成功減半' : '成功免傷'}）`, kind: 'info' })
  } else {
    hitChance = 100
    tags.push({ text: '✨ 必中效果', kind: 'adv' })
  }

  const effMin = saveInfo?.onSave === 'half' ? Math.floor(dmg.min / 2) : saveInfo?.onSave === 'none' ? 0 : dmg.min
  const remainMin = Math.max(0, target.hp - Math.max(0, dmg.max - target.tempHp))
  const remainMax = Math.max(0, target.hp - Math.max(0, effMin - target.tempHp))
  const canKill = dmg.max >= target.hp + target.tempHp && dmg.max > 0
  const guaranteedKill = effMin >= target.hp + target.tempHp && (hitChance === undefined || hitChance >= 95)
  if (guaranteedKill) tags.push({ text: '💀 必殺！', kind: 'kill' })
  else if (canKill) tags.push({ text: '💀 有機會擊殺', kind: 'kill' })

  return {
    targetId: target.id, targetName: target.name, hp: target.hp, maxHp: target.maxHp, tempHp: target.tempHp,
    kind: 'damage',
    damageMin: dmg.min, damageMax: dmg.max, damageType: dmg.mainType,
    healMin: 0, healMax: 0, remainMin, remainMax, canKill, guaranteedKill,
    hitChance, critChance, saveInfo, statuses, tags, friendlyFire, flank: friendlyFire ? 'front' : flank,
    affinity: abilityAffinityAgainst(actor, target, a),
  }
}

/** 計算移動至目標格的預判（含極醒目的借機攻擊威脅、困難地形、落點半掩體與進入近戰威脅區提醒） */
export function previewMoveOutcome(combat: CombatState, actor: Combatant, dest: ReachableCell): MovePreview {
  const grid = combat.grid
  const hasDifficult = !!grid && dest.path.some((p) => tileAt(grid, p.x, p.y) === 'difficult')
  const foes = combat.combatants.filter((c) => c.side !== actor.side && isActive(c) && c.pos)
  const entersThreat = !!grid && foes.some((f) =>
    f.pos && gridDist(dest, f.pos) <= 1 && canMeleeAcrossElevation(grid, dest, f.pos, actor.footprint, f.footprint, 1) && !hasStun(f),
  )
  const gainsCover = !!grid && [
    [1, 0], [-1, 0], [0, 1], [0, -1],
  ].some(([dx, dy]) => {
    const t = tileAt(grid, dest.x + dx!, dest.y + dy!)
    return t === 'cover' || t === 'obstacle'
  })
  const rawProvokers = moveProvokesOpportunity(combat, actor, dest.path)
  const provokers = rawProvokers.map((foe) => {
    const p = previewTargetOutcome(combat, foe, actor, { kind: 'attack' })
    return {
      id: foe.id,
      name: foe.name,
      dmgMin: p.damageMin,
      dmgMax: p.damageMax,
      hitChance: p.hitChance ?? 50,
    }
  })
  return {
    cost: dest.cost,
    moveLeft: Math.max(0, (actor.moveLeft ?? 0) - dest.cost),
    hasDifficult,
    entersThreat,
    gainsCover,
    provokers,
  }
}

/** 若滑鼠停在不可攻擊的敵人上，說明原因（超距幾格／被高障礙擋住視線） */
export function whyTargetBlocked(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  opt: { kind: 'attack' | 'shove' | 'ability'; ability?: AbilityDef },
): BlockedPreview | null {
  if (!combat.grid || !actor.pos || !target.pos) return null
  if (opt.kind === 'ability' && opt.ability?.move?.kind === 'charge') {
    const dx = target.pos.x - actor.pos.x
    const dy = target.pos.y - actor.pos.y
    if (dx !== 0 && dy !== 0) {
      return { reason: '衝鋒技能僅能沿直線（同行或同列）發動，請先調整站位對齊目標' }
    }
    const dist = Math.abs(dx) + Math.abs(dy)
    if (dist > opt.ability.move.dist) {
      return { reason: `超出衝鋒距離（目前直線距離 ${dist} 格，需要 ≤ ${opt.ability.move.dist} 格）` }
    }
    if (!canMeleeAcrossElevation(combat.grid, actor.pos, target.pos, actor.footprint, target.footprint)) {
      const myTier = elevationTierName(elevationAt(combat.grid, actor.pos.x, actor.pos.y))
      const tgtTier = elevationTierName(elevationAt(combat.grid, target.pos.x, target.pos.y))
      return { reason: `高低差阻隔（${myTier}→${tgtTier}）：近戰衝鋒無法跨高度撞擊，請先經樓梯／斜坡移動至同高度` }
    }
    return { reason: '直線衝鋒路徑被障礙物或其他單位阻擋，無法衝撞通過' }
  }
  const range = opt.kind === 'shove' ? 1 : opt.kind === 'attack' ? weaponRangeOf(actor) : abilityRangeOf(actor, opt.ability!)
  const dist = gridDist(actor.pos, target.pos)
  if (dist > range) {
    return { reason: `超出射程（目前距離 ${dist} 格，需要 ≤ ${range} 格）` }
  }
  if (range >= 1 && range <= 2 && target.side !== actor.side && !canMeleeAcrossElevation(combat.grid, actor.pos, target.pos, actor.footprint, target.footprint, range)) {
    const myTier = elevationTierName(elevationAt(combat.grid, actor.pos.x, actor.pos.y))
    const tgtTier = elevationTierName(elevationAt(combat.grid, target.pos.x, target.pos.y))
    return { reason: `高低差阻隔（${myTier}無法近戰攻擊${tgtTier}）：近戰類技能不能跨高度攻擊，請經樓梯／斜坡移動至同高度` }
  }
  const ignoreLos = !!opt.ability?.ignore_los
  if (!ignoreLos && range >= 3 && !hasLineOfSight(combat.grid, actor.pos, target.pos)) {
    return { reason: '視線被高障礙物阻擋，請側移繞開石柱／大樹' }
  }
  if (!isInRange(combat, actor, target, range, ignoreLos)) {
    return { reason: '目前位置無法瞄準此目標' }
  }
  return null
}

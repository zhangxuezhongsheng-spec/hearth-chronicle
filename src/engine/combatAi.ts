// 戰棋自動戰鬥戰術 AI 引擎（敵對怪物、世界首領與我方自動戰鬥／合戰友軍共用）
// 核心職責：
// 1. 職業與流派識別（刺客繞後、重甲前排、遠程拉扯、治療支援、召喚統帥、高機動力首領）
// 2. 戰棋走位決策：主動尋找背襲（+50%）／側襲（+30%）格、規避借機攻擊、遠程找高地掩體與脫離風箏、治療者主動走進施法射程救人
// 3. 位移技能戰術運用：直線衝鋒走位對齊、跳躍砸入人堆或背後、瞬移切後排背刺或危急脫險、後撤射擊、撞牆擊退與拉近脆皮
// 4. 零發呆保證：隊友自動戰鬥（auto_turn／autoAlly）永遠積極接敵、施法／普攻／輔助／防禦，絕不原地掛機。

import { combatRules, statusDef, type AbilityDef, type ApplyDef, type SummonDef } from './data'
import type { Rng } from './rng'
import type { CombatAction, Combatant, CombatState } from './combat'
import {
  canMeleeAcrossElevation, chargeDestination, elevationCombatMod, findBestApproachPath,
  FLANK_MULT, flankRelation, gridDist, hasCover, hasLineOfSight, posKey, pushDestination,
  unitGridDist, type BattlePos, type ReachableCell,
} from './combatGrid'

export interface CombatAiHost {
  isActive: (c: Combatant) => boolean
  isDying: (c: Combatant) => boolean
  isRooted: (c: Combatant) => boolean
  controls: (c: Combatant) => Set<string>
  foesOf: (combat: CombatState, c: Combatant) => Combatant[]
  alliesOf: (combat: CombatState, c: Combatant) => Combatant[]
  healableAlliesOf: (combat: CombatState, c: Combatant) => Combatant[]
  occupiedSets: (combat: CombatState, actor: Combatant) => { all: Set<string>; allies: Set<string> }
  actorReachable: (combat: CombatState, actor: Combatant) => Map<string, ReachableCell>
  moveProvokesOpportunity: (combat: CombatState, actor: Combatant, path: BattlePos[]) => Combatant[]
  isThreatened: (combat: CombatState, actor: Combatant) => boolean
  isInRange: (combat: CombatState, actor: Combatant, target: Combatant, range: number, ignoreLos?: boolean) => boolean
  weaponRangeOf: (c: Combatant) => number
  weaponAttackApCost?: (actor?: Combatant, consumeDiscount?: boolean) => number
  abilityApCost: (a: AbilityDef, actor?: Combatant) => number
  abilityRangeOf: (actor: Combatant, a: AbilityDef) => number
  combatAbilityDef: (actor: Combatant, id: string) => AbilityDef
  usableAbilities: (combat: CombatState, actorId: string) => AbilityDef[]
  validTargets: (combat: CombatState, actorId: string, a?: AbilityDef) => Combatant[]
  validCastTiles: (combat: CombatState, actor: Combatant, a: AbilityDef) => BattlePos[]
  previewAoeCells: (combat: CombatState, actor: Combatant, a: AbilityDef, center: BattlePos) => { cells: BattlePos[]; targets: Combatant[] }
  isFriendlyFireAoe: (a: AbilityDef, actor?: Combatant) => boolean
  defenseMult: (c: Combatant, type: string) => number
  effectiveLustMax: (c: Combatant) => number
  availableSummonSlots: (combat: CombatState, caster: Combatant, spec: SummonDef) => number
  shoveTargets: (combat: CombatState, actor: Combatant) => Combatant[]
  pickByThreat: (rng: Rng, foes: Combatant[], actor: Combatant) => Combatant
  wantsToFlee: (actor: Combatant) => boolean
  perform: (combat: CombatState, actor: Combatant, action: CombatAction, rng: Rng) => void
  moveCombatant: (combat: CombatState, actor: Combatant, x: number, y: number, rng: Rng) => void
  useAbility: (combat: CombatState, rng: Rng, actor: Combatant, a: AbilityDef, targetId?: string, circle?: number, tile?: BattlePos) => void
  weaponAttack: (combat: CombatState, rng: Rng, actor: Combatant, target: Combatant, action: string) => void
  flushReleases: (combat: CombatState, rng: Rng) => void
  checkEnd: (combat: CombatState) => void
}

export interface TacticalRole {
  isParty: boolean
  isBacklineHunter: boolean
  isFlanker: boolean
  isRanged: boolean
  isHealer: boolean
  isCaster: boolean
  isSummoner: boolean
  isTank: boolean
  preferredRange: number
}

export interface AiActionPlan {
  ability: AbilityDef
  target?: string
  tile?: BattlePos
  score: number
}

const hpRatio = (c: Combatant) => c.hp / Math.max(1, c.maxHp)

/** 估算骰子表達式的平均期望值（如 "4d10+6" → 28） */
function avgDice(formula?: string): number {
  if (!formula) return 0
  const m = formula.trim().match(/^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/i)
  if (!m) {
    const n = Number(formula)
    return Number.isFinite(n) ? n : 6
  }
  const cnt = Number(m[1])
  const sides = Number(m[2])
  const sign = m[3] === '-' ? -1 : 1
  const flat = m[4] ? Number(m[4]) * sign : 0
  return cnt * ((sides + 1) / 2) + flat
}

function estimateAbilityDamage(actor: Combatant, a: AbilityDef, target: Combatant, host: CombatAiHost): number {
  if (!a.damage?.length) return 0
  let total = 0
  const hits = a.hits ?? 1
  for (const part of a.damage) {
    const base = part.weapon ? avgDice(actor.weapon.dice) : avgDice(part.dice)
    const attrKey = part.weapon ? actor.weapon.attr : (a.attr === 'casting' ? actor.castingAttr : (a.attr ?? 'str'))
    const attrMod = part.mod || part.weapon ? Math.floor(((actor.attrs[attrKey] ?? 10) - 10) / 2) : 0
    const dmgType = part.weapon ? actor.weapon.type : (part.type ?? 'slashing')
    const mult = part.pierce ? 1 : host.defenseMult(target, dmgType)
    total += Math.max(0, (base + attrMod) * mult)
  }
  const critBonus = a.crit ? 1 + a.crit * 0.06 : 1
  return total * hits * (a.mult ?? 1) * critBonus
}

function estimateWeaponDamage(actor: Combatant, target: Combatant, host: CombatAiHost): number {
  const base = avgDice(actor.weapon.dice)
  const attrMod = Math.floor(((actor.attrs[actor.weapon.attr] ?? 10) - 10) / 2)
  const mult = host.defenseMult(target, actor.weapon.type)
  return Math.max(1, (base + attrMod) * mult)
}

/** 能力是否會替目標施加尚未擁有的狀態 */
function freshStatuses(a: AbilityDef, who: Combatant, to: ApplyDef['to'][]): boolean {
  const list = (a.apply ?? []).filter((x) => to.includes(x.to ?? 'target'))
  return list.length > 0 && list.some((x) => !who.statuses.some((s) => s.id === x.status))
}

function isHardControlStatus(statusId: string): boolean {
  if (!statusId) return false
  const c = statusDef(statusId).control
  return c === 'stun' || c === 'confuse' || c === 'silence' || c === 'no_cast' || statusId === 'restrained' || statusId === 'blinded' || statusId === 'prone'
}

/** 依職業、武器射程、法術庫與 aiStyle 判斷戰術定位 */
export function inferCombatRole(actor: Combatant, host: CombatAiHost): TacticalRole {
  const isParty = actor.side === 'party'
  const wRange = host.weaponRangeOf(actor)
  const cls = actor.classId ?? ''
  const sub = actor.subclass ?? ''
  const defs = actor.abilities.map((id) => {
    try { return host.combatAbilityDef(actor, id) } catch { return null }
  }).filter((a): a is AbilityDef => !!a)

  const hasHealOrRevive = defs.some((a) => !!a.heal || !!a.revive)
  const hasSummon = defs.some((a) => !!a.summon)
  const hasGapCloser = defs.some((a) => a.move?.kind === 'teleport' || a.move?.kind === 'leap' || a.move?.kind === 'charge')
  const hasSpells = actor.slotMax.some((x) => x > 0) || defs.some((a) => a.type === 'spell' || a.type === 'cantrip')
  const rangedSpellMax = defs
    .filter((a) => (a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies') && a.target !== 'self' && a.target !== 'all_allies')
    .reduce((m, a) => Math.max(m, host.abilityRangeOf(actor, a)), 0)

  const isBacklineHunter = actor.aiStyle === 'backline_hunter' || !!actor.ai?.ignore_threat
  const isTank = actor.aiStyle === 'juggernaut' || cls === 'fighter' || cls === 'paladin' || cls === 'barbarian'
    || sub === 'druid_moon' || sub === 'wufu_badao'
  const isHealer = (cls === 'cleric' && sub !== 'cleric_light') || (cls === 'bard' && sub !== 'bard_swords')
    || (cls === 'druid' && sub !== 'druid_moon') || (hasHealOrRevive && !isTank && sub !== 'cleric_light' && sub !== 'bard_swords')
  const isCaster = cls === 'wizard' || cls === 'xianshi' || sub === 'cleric_light' || (hasSpells && rangedSpellMax >= 4 && !isTank && sub !== 'bard_swords')
  const isRanged = !isBacklineHunter && sub !== 'druid_moon' && sub !== 'bard_swords' && (
    actor.aiStyle === 'kiter' || wRange >= 3 || cls === 'ranger' || (isCaster && wRange >= 3) || cls === 'wizard'
  )
  const isFlanker =
    isBacklineHunter
    || actor.aiStyle === 'flanker'
    || cls === 'rogue'
    || cls === 'monk'
    || sub === 'bard_swords'
    || (!isRanged && actor.attrs.dex >= 16)
    || (!isRanged && hasGapCloser && actor.attrs.dex >= 14)
  const isSummoner = actor.aiStyle === 'summoner' || hasSummon

  const preferredRange = isRanged
    ? Math.max(wRange, Math.min(6, rangedSpellMax || 4))
    : Math.max(1, wRange)

  return { isParty, isBacklineHunter, isFlanker, isRanged, isHealer, isCaster, isSummoner, isTank, preferredRange }
}

/** 動態計算角色「目前實際可施放」的最高進攻射程（避免一次性長距技能用完後仍誤以為在射程內而原地防禦發呆） */
function currentOffensiveRange(combat: CombatState, actor: Combatant, role: TacticalRole, host: CombatAiHost): number {
  const wRange = host.weaponRangeOf(actor)
  if (!role.isRanged) return Math.max(1, wRange)
  const usableMax = host.usableAbilities(combat, actor.id)
    .filter((a) =>
      (!!a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies' || a.target === 'random_enemies')
      && a.target !== 'self'
      && a.target !== 'all_allies'
      && a.move?.kind !== 'teleport',
    )
    .reduce((m, a) => Math.max(m, host.abilityRangeOf(actor, a)), 0)
  return Math.min(6, Math.max(wRange, usableMax))
}

/** 計算角色對某目標的戰術優先分數（我方聚焦殘血／破盾／近身威脅；敵方兼顧仇恨／後排脆皮／斬殺機會） */
function scoreTargetPriority(combat: CombatState, actor: Combatant, foe: Combatant, role: TacticalRole, host: CombatAiHost): number {
  const dist = combat.grid && actor.pos && foe.pos ? unitGridDist(actor.pos, actor.footprint, foe.pos, foe.footprint) : 1
  const ratio = hpRatio(foe)
  let score = 20

  if (actor.side === 'party') {
    // 1) 首領展開相位護盾時全隊集火破盾，搶出「破防震盪」易傷視窗！
    if (foe.bossState && foe.bossState.phaseShield > 0 && foe.bossState.shieldWindowTurns > 0) {
      score += 42
    }
    // 2) 斬殺殘血目標優先減員
    if (ratio <= 0.25 || foe.hp <= 38) score += 36
    else if (ratio <= 0.5) score += 16
    // 3) 召喚出來的小怪若貼近我方脆皮或殘血，優先清理；否則壓制高威脅目標
    if (foe.summoned) {
      const threateningSquishy = host.alliesOf(combat, actor).some((al) =>
        al.pos && foe.pos && unitGridDist(al.pos, al.footprint, foe.pos, foe.footprint) <= 2 && al.armorDr <= 3,
      )
      score += threateningSquishy ? 26 : 12
    }
    if (foe.boss || foe.headliner) score += 14
    // 4) 射程內／可及敵人大幅優先，杜絕近戰穿過臉前敵人去追十格外的目標
    if (host.isInRange(combat, actor, foe, role.preferredRange)) score += 28
    else if (dist <= (actor.moveLeft ?? 0) + role.preferredRange) score += 16
    else score -= dist * 3.5
  } else {
    // 敵對怪物／世界首領：尊重仇恨同時展現族群與戰術個性
    const foeRole = inferCombatRole(foe, host)
    const ignoreThreat = role.isBacklineHunter || !!actor.ai?.ignore_threat
    const prefer = actor.ai?.prefer

    if (!ignoreThreat) {
      const focus = actor.ai?.focus ?? 1
      score += Math.min(35, (foe.threat ?? 0) * 0.45 * focus)
    } else {
      // 無視前排坦克仇恨的後排獵手：直接鎖定治療、法師、脆皮與靠後站位！
      if (foeRole.isHealer) score += 48
      if (foeRole.isCaster || foeRole.isRanged) score += 36
      if (foe.armorDr <= 2) score += 26
      if (foeRole.isTank && foe.armorDr >= 4) score -= 22
      if (combat.grid && foe.pos && foe.pos.x <= 3) score += 12
    }

    // 顯式偏好（弱者／施法者／治療者／後排）同步生效，與 UI 仇恨權重一致
    if (prefer === 'weakest') score += Math.round((1 - ratio) * 42)
    else if (prefer === 'caster' && (foeRole.isCaster || foe.slotMax.length > 0)) score += 32
    else if (prefer === 'healer' && foeRole.isHealer) score += 38
    else if (prefer === 'backline' && (foeRole.isHealer || foeRole.isCaster || foeRole.isRanged || foe.armorDr <= 2)) score += 28

    // 斬殺低血量目標（製造真實戰鬥壓力！）
    if (ratio <= 0.28 || foe.hp <= 30) score += 30
    else if (ratio <= 0.5) score += 12
    // 刺客／高速首領／法系控制首領偏好切入脆皮後排（治療與低甲法師）
    if (!ignoreThreat && (role.isFlanker || actor.aiStyle === 'controller' || actor.boss)) {
      if (foeRole.isHealer) score += role.isFlanker ? 26 : 14
      if (foeRole.isCaster || foe.armorDr <= 2) score += role.isFlanker ? 18 : 9
    }
    if (host.isInRange(combat, actor, foe, role.preferredRange)) score += ignoreThreat ? 10 : 20
    else if (dist <= (actor.moveLeft ?? 0) + role.preferredRange + 2) score += 12
    else score -= dist * (ignoreThreat ? 1.2 : 2.5)
  }

  return score
}

/** 選出本步驟的主要鎖定目標（嘲諷強制優先） */
function pickTacticalTarget(combat: CombatState, rng: Rng, actor: Combatant, role: TacticalRole, host: CombatAiHost): { target: Combatant; taunted: boolean } {
  const foes = host.foesOf(combat, actor)
  const taunt = actor.statuses.find((s) => statusDef(s.id).control === 'taunt')
  const taunter = taunt && foes.find((f) => f.id === taunt.source)
  if (taunter) return { target: taunter, taunted: true }
  if (foes.length === 1) return { target: foes[0]!, taunted: false }

  const ranked = foes
    .map((f) => ({ f, s: scoreTargetPriority(combat, actor, f, role, host) }))
    .sort((a, b) => b.s - a.s)

  if (actor.side === 'party') {
    return { target: ranked[0]!.f, taunted: false }
  }
  // 無視仇恨的切後排獵手／明確嗜血偏好怪物高度專一鎖定最脆後排，不隨意轉打前排坦克
  if (role.isBacklineHunter || actor.ai?.prefer === 'healer' || actor.ai?.prefer === 'backline') {
    return { target: ranked[0]!.f, taunted: false }
  }
  // 敵人保留少量不可預測性（前兩名依分數加權，或若首領無明確壓倒優勢則融入仇恨隨機性）
  const top = ranked.slice(0, 2)
  const sum = top.reduce((acc, x) => acc + Math.max(1, x.s) ** 2, 0)
  let r = rng.next() * sum
  for (const x of top) {
    r -= Math.max(1, x.s) ** 2
    if (r <= 0) return { target: x.f, taunted: false }
  }
  return { target: ranked[0]!.f, taunted: false }
}

/** 檢查某格相對於所有敵人是否安全（距離、掩體、高地、非受威脅） */
function safetyScoreOfCell(combat: CombatState, actor: Combatant, cell: BattlePos, foes: Combatant[], host: CombatAiHost): number {
  const grid = combat.grid
  if (!grid) return 0
  let minFoeDist = Infinity
  let threatened = false
  let coverCount = 0
  let highGround = 0
  for (const f of foes) {
    if (!f.pos) continue
    const d = unitGridDist(cell, actor.footprint, f.pos, f.footprint)
    if (d < minFoeDist) minFoeDist = d
    if (d <= 1 && host.weaponRangeOf(f) <= 2 && canMeleeAcrossElevation(grid, cell, f.pos, actor.footprint, f.footprint, 1)) {
      threatened = true
    }
    if (hasCover(grid, f.pos, cell)) coverCount++
    const em = elevationCombatMod(grid, cell, f.pos)
    if (em.adv > 0) highGround = Math.max(highGround, em.adv * 6 + em.hitBonus * 3)
  }
  return (threatened ? -35 : 15) + Math.min(6, minFoeDist) * 4 + coverCount * 5 + highGround
}

/** 尋找最適合「治療者救人」的走位格：當隊友瀕死／重傷但超出治療射程時，優先走進治療射程！ */
function tryMoveToHealAlly(combat: CombatState, actor: Combatant, rng: Rng, host: CombatAiHost): boolean {
  const grid = combat.grid
  if (!grid || !actor.pos || host.isRooted(actor) || (actor.moveLeft ?? 0) <= 0) return false
  const healSkills = actor.abilities
    .filter((id) => {
      try {
        const a = host.combatAbilityDef(actor, id)
        return (!!a.heal || !!a.revive) && (a.target === 'ally' || a.target === 'ally_or_downed') && host.abilityApCost(a, actor) <= actor.ap
      } catch {
        return false
      }
    })
    .map((id) => host.combatAbilityDef(actor, id))
    .filter((a) => {
      if (a.type === 'spell') {
        const minC = a.circle ?? 1
        return actor.slots.slice(minC - 1).some((n) => n > 0)
      }
      return true
    })
  if (healSkills.length === 0) return false

  const maxHealRange = healSkills.reduce((m, a) => Math.max(m, host.abilityRangeOf(actor, a)), 1)
  const urgentAllies = combat.combatants
    .filter((c) => c.side === actor.side && !c.fled && c.pos && (host.isDying(c) || (host.isActive(c) && hpRatio(c) < 0.5)))
    .sort((a, b) => (host.isDying(b) ? 1 : 0) - (host.isDying(a) ? 1 : 0) || hpRatio(a) - hpRatio(b))

  const needy = urgentAllies[0]
  if (!needy || !needy.pos) return false
  if (host.isInRange(combat, actor, needy, maxHealRange)) return false

  const reach = host.actorReachable(combat, actor)
  const foes = host.foesOf(combat, actor)
  let bestCell: ReachableCell | null = null
  let bestScore = -Infinity
  for (const cell of reach.values()) {
    if (unitGridDist(cell, actor.footprint, needy.pos, needy.footprint) > maxHealRange) continue
    if (maxHealRange >= 3 && !hasLineOfSight(grid, cell, needy.pos)) continue
    const oaPenalty = host.moveProvokesOpportunity(combat, actor, cell.path).length * 40
    const score = safetyScoreOfCell(combat, actor, cell, foes, host) - oaPenalty - cell.cost * 0.5
    if (score > bestScore) {
      bestScore = score
      bestCell = cell
    }
  }
  if (bestCell) {
    host.moveCombatant(combat, actor, bestCell.x, bestCell.y, rng)
    return true
  }
  // 本回合走不到治療射程內，則往重傷隊友方向推進
  const { all, allies } = host.occupiedSets(combat, actor)
  const path = findBestApproachPath(
    grid,
    actor.pos,
    (p) => unitGridDist(p, actor.footprint, needy.pos!, needy.footprint) <= maxHealRange,
    all,
    allies,
    actor.footprint,
  )
  if (path?.length) {
    let farthest: ReachableCell | null = null
    for (const step of path) {
      const r = reach.get(posKey(step.x, step.y))
      if (r && host.moveProvokesOpportunity(combat, actor, r.path).length === 0) farthest = r
    }
    if (farthest) {
      host.moveCombatant(combat, actor, farthest.x, farthest.y, rng)
      return true
    }
  }
  return false
}

/** 檢查角色是否擁有可立即命中選定目標的位移突進技能（衝鋒／飛躍／攻擊型瞬移），若無法觸及目標則回傳 null 以便先用免費移動拉近距離 */
function hasReadyGapCloser(combat: CombatState, actor: Combatant, target: Combatant, host: CombatAiHost): AbilityDef | null {
  const grid = combat.grid
  for (const a of host.usableAbilities(combat, actor.id)) {
    if (a.move?.kind === 'charge') {
      if (host.validTargets(combat, actor.id, a).some((t) => t.id === target.id)) return a
      continue
    }
    if ((a.move?.kind === 'leap' || a.move?.kind === 'teleport') && (a.damage?.length || a.target === 'enemy')) {
      if (!grid || !actor.pos || !target.pos) return a
      const tiles = host.validCastTiles(combat, actor, a)
      if (tiles.length === 0) continue
      if (a.aoe) {
        if (tiles.some((p) => host.previewAoeCells(combat, actor, a, p).targets.some((t) => t.id === target.id))) {
          return a
        }
        continue
      }
      if (a.target === 'enemy') {
        const atkRange = Math.max(1, host.abilityRangeOf(actor, a))
        const canReachTarget = tiles.some((p) => {
          if (unitGridDist(p, actor.footprint, target.pos!, target.footprint) > atkRange) return false
          if (atkRange <= 2 && !canMeleeAcrossElevation(grid, p, target.pos!, actor.footprint, target.footprint, atkRange)) return false
          if (!a.ignore_los && atkRange >= 3 && !hasLineOfSight(grid, p, target.pos!)) return false
          return true
        })
        if (canReachTarget) return a
      }
    }
  }
  return null
}

/** 若持有直線衝鋒技能但目前不在同一直線上，檢查能否靠少許步行對齊同行／同列發動衝鋒！ */
function tryAlignForCharge(combat: CombatState, actor: Combatant, target: Combatant, rng: Rng, host: CombatAiHost): boolean {
  const grid = combat.grid
  if (!grid || !actor.pos || !target.pos || host.isRooted(actor) || (actor.moveLeft ?? 0) <= 0) return false
  if ((actor.footprint?.w ?? 1) > 1 || (actor.footprint?.h ?? 1) > 1) return false
  const chargeSkill = actor.abilities
    .map((id) => { try { return host.combatAbilityDef(actor, id) } catch { return null } })
    .find((a): a is AbilityDef => !!a && a.move?.kind === 'charge' && host.abilityApCost(a, actor) <= actor.ap)
  if (!chargeSkill || !chargeSkill.move) return false
  const { all, allies } = host.occupiedSets(combat, actor)
  // 若已經能直接衝鋒就不必多走
  if (chargeDestination(grid, actor.pos, target.pos, chargeSkill.move.dist, all, allies)) return false

  const reach = host.actorReachable(combat, actor)
  let bestCell: ReachableCell | null = null
  let bestCost = Infinity
  for (const cell of reach.values()) {
    const d = gridDist(cell, target.pos)
    if (d < 2 || d > chargeSkill.move.dist) continue
    if (cell.x !== target.pos.x && cell.y !== target.pos.y) continue
    if (host.moveProvokesOpportunity(combat, actor, cell.path).length > 0) continue
    if (!chargeDestination(grid, cell, target.pos, chargeSkill.move.dist, all, allies)) continue
    if (cell.cost < bestCost) {
      bestCost = cell.cost
      bestCell = cell
    }
  }
  if (bestCell) {
    host.moveCombatant(combat, actor, bestCell.x, bestCell.y, rng)
    return true
  }
  return false
}

/** 評估某格作為近戰攻擊格的分數（強烈獎勵背襲 +50% 與側襲 +30%，嚴厲懲罰無謂的借機攻擊） */
function meleePositionScore(
  combat: CombatState,
  actor: Combatant,
  pos: BattlePos,
  target: Combatant,
  path: BattlePos[],
  role: TacticalRole,
  host: CombatAiHost,
): number {
  const grid = combat.grid!
  const flank = target.facing && target.pos ? flankRelation(pos, target.pos, target.facing) : 'front'
  const flankWeight = role.isFlanker ? 1.45 : 1.0
  const flankScore = (flank === 'back' ? 46 : flank === 'side' ? 24 : 0) * flankWeight
  const oaCount = path.length > 0 ? host.moveProvokesOpportunity(combat, actor, path).length : 0
  // 刺客與高機動單位若能零借機繞到背後，效益極高；絕不白白吃借機
  const oaPenalty = oaCount * (hpRatio(actor) < 0.45 ? 75 : 52)
  const elevMod = target.pos ? elevationCombatMod(grid, pos, target.pos) : { adv: 0, hitBonus: 0 }
  const dist = target.pos ? unitGridDist(pos, actor.footprint, target.pos, target.footprint) : 1
  return flankScore + elevMod.adv * 6 + elevMod.hitBonus * 3 - oaPenalty - path.length * 1.2 - dist * 1.5
}

/** 執行戰棋走位（主動繞後背刺、遠程風箏高地、脫離貼臉、疾跑追擊） */
export function moveTactically(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  role: TacticalRole,
  rng: Rng,
  host: CombatAiHost,
): boolean {
  const grid = combat.grid
  if (!grid || !actor.pos || !target.pos || host.isRooted(actor)) return false

  // 1) 治療者優先走進搶救瀕死／重傷隊友的射程
  if (role.isHealer && tryMoveToHealAlly(combat, actor, rng, host)) {
    host.checkEnd(combat)
    return true
  }

  // 2) 若已能施放強勢突進位移技（衝鋒／飛躍／瞬移背刺）且能直接觸及選定目標，保留 AP 與位置讓技能直接飛過去！
  const wRange = host.weaponRangeOf(actor)
  const inWeaponNow = host.isInRange(combat, actor, target, wRange)
  if ((!inWeaponNow || role.isBacklineHunter) && !role.isRanged) {
    const gapCloser = hasReadyGapCloser(combat, actor, target, host)
    if (gapCloser) {
      // 切後排獵手如果已經能直接瞬移／飛躍切到後排目標背後，就不先步行撞前排借機！
      if (!inWeaponNow || gapCloser.move?.kind === 'teleport' || gapCloser.move?.kind === 'leap') return false
    }
    if (!inWeaponNow && tryAlignForCharge(combat, actor, target, rng, host)) {
      host.checkEnd(combat)
      return true
    }
  }

  const foes = host.foesOf(combat, actor)

  // 3) 遠程／法系拉扯與高地掩體站位（採用目前實際可用的進攻射程，避免長距技能冷卻／耗盡後站遠發呆）
  if (role.isRanged) {
    const activeRange = currentOffensiveRange(combat, actor, role, host)
    const threatened = host.isThreatened(combat, actor)
    // 若被近戰貼臉，但手上有瞬移／後撤／擊退技，交給行動階段先用技能漂亮脫身！
    if (threatened) {
      const hasEscapeSkill = host.usableAbilities(combat, actor.id).some((a) =>
        a.move?.kind === 'teleport' || a.move?.kind === 'retreat' || a.move?.kind === 'knockback',
      )
      if (hasEscapeSkill) return false
      // 否則若還未脫離且留得住 AP（或血量偏危），先花 1 AP 脫離再拉開距離！
      if (!actor.disengaged && actor.ap >= 1 && (actor.ap >= 3 || hpRatio(actor) < 0.6)) {
        host.perform(combat, actor, { type: 'disengage' }, rng)
      }
    }

    const reach = host.actorReachable(combat, actor)
    if (reach.size > 0) {
      const curInRange = host.isInRange(combat, actor, target, activeRange)
      const curScore =
        (curInRange ? 30 : -40)
        + safetyScoreOfCell(combat, actor, actor.pos, foes, host)

      let bestCell: ReachableCell | null = null
      let bestScore = curScore + (threatened ? 4 : 10) // 沒受威脅時要有明確高地／掩體／射程收益才移動
      for (const cell of reach.values()) {
        const d = unitGridDist(cell, actor.footprint, target.pos, target.footprint)
        const inR = d <= activeRange && (activeRange < 3 || hasLineOfSight(grid, cell, target.pos))
        if (!inR && curInRange && !threatened) continue
        const oaPenalty = host.moveProvokesOpportunity(combat, actor, cell.path).length * 55
        const rangeScore = inR ? 30 + Math.min(d, activeRange) * 2.5 : -25 - Math.abs(d - activeRange) * 4
        const score = rangeScore + safetyScoreOfCell(combat, actor, cell, foes, host) - oaPenalty - cell.cost * 0.4
        if (score > bestScore) {
          bestScore = score
          bestCell = cell
        }
      }
      if (bestCell) {
        host.moveCombatant(combat, actor, bestCell.x, bestCell.y, rng)
        host.checkEnd(combat)
        return true
      }
    }

    // 仍不在射程／沒視線：沿最短路徑繞過障礙走到能打到的位置
    if (!host.isInRange(combat, actor, target, activeRange)) {
      return approachAlongPath(combat, actor, target, activeRange, rng, host)
    }
    return false
  }

  // 4) 近戰／刺客／高速首領：主動繞後背刺（+50%）或側襲（+30%）！
  const reach = host.actorReachable(combat, actor)
  const meleeRange = Math.max(1, wRange)
  const curMeleeScore = inWeaponNow
    ? meleePositionScore(combat, actor, actor.pos, target, [], role, host)
    : -999

  let bestMeleeCell: ReachableCell | null = null
  // 如果已在近戰射程內，只有能升級成背襲／側襲（差值 ≥ 16 且不吃借機）才繞後走位
  let bestMeleeScore = inWeaponNow ? curMeleeScore + 16 : -Infinity
  for (const cell of reach.values()) {
    const d = unitGridDist(cell, actor.footprint, target.pos, target.footprint)
    if (d > meleeRange) continue
    if (!canMeleeAcrossElevation(grid, cell, target.pos, actor.footprint, target.footprint, meleeRange)) continue
    const s = meleePositionScore(combat, actor, cell, target, cell.path, role, host)
    if (s > bestMeleeScore) {
      bestMeleeScore = s
      bestMeleeCell = cell
    }
  }
  if (bestMeleeCell) {
    host.moveCombatant(combat, actor, bestMeleeCell.x, bestMeleeCell.y, rng)
    host.checkEnd(combat)
    return true
  }

  // 若已經能打到目標，無需再瞎走
  if (inWeaponNow) return false

  // 否則若有遠程技能已可施放，仍可選擇先不硬衝；否則全圖尋路迫近
  const maxSkillRange = host.usableAbilities(combat, actor.id)
    .filter((a) => a.target !== 'self' && a.target !== 'all_allies')
    .reduce((m, a) => Math.max(m, host.abilityRangeOf(actor, a)), meleeRange)
  if (maxSkillRange > meleeRange && host.isInRange(combat, actor, target, maxSkillRange)) {
    return false
  }

  return approachAlongPath(combat, actor, target, meleeRange, rng, host)
}

/** 全圖尋路朝目標逼近（支援樓梯高低差與障礙繞行，必要時退回最接近格） */
function approachAlongPath(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  desiredRange: number,
  rng: Rng,
  host: CombatAiHost,
): boolean {
  const grid = combat.grid
  if (!grid || !actor.pos || !target.pos || host.isRooted(actor) || (actor.moveLeft ?? 0) <= 0) return false
  const reach = host.actorReachable(combat, actor)
  if (reach.size === 0) return false
  const { all, allies } = host.occupiedSets(combat, actor)

  const fullPath = findBestApproachPath(
    grid,
    actor.pos,
    (p) =>
      unitGridDist(p, actor.footprint, target.pos!, target.footprint) <= desiredRange
      && (desiredRange >= 3
        ? hasLineOfSight(grid, p, target.pos!)
        : canMeleeAcrossElevation(grid, p, target.pos!, actor.footprint, target.footprint, desiredRange)),
    all,
    allies,
    actor.footprint,
  )
  if (fullPath && fullPath.length > 0) {
    let farthest: ReachableCell | null = null
    for (const step of fullPath) {
      const r = reach.get(posKey(step.x, step.y))
      if (r && host.moveProvokesOpportunity(combat, actor, r.path).length === 0) farthest = r
    }
    if (!farthest) {
      for (const step of fullPath) {
        const r = reach.get(posKey(step.x, step.y))
        if (r) farthest = r
      }
    }
    if (farthest) {
      host.moveCombatant(combat, actor, farthest.x, farthest.y, rng)
      host.checkEnd(combat)
      return true
    }
  }

  // 找不到直達目標的路徑時，走向能縮短與目標距離（且不白吃借機）的最近格
  let nearest: ReachableCell | null = null
  let bestScore = -Infinity
  const curDist = unitGridDist(actor.pos, actor.footprint, target.pos, target.footprint)
  for (const cell of reach.values()) {
    const d = unitGridDist(cell, actor.footprint, target.pos, target.footprint)
    if (d >= curDist) continue
    const oaPenalty = host.moveProvokesOpportunity(combat, actor, cell.path).length * 40
    const score = (curDist - d) * 10 - oaPenalty - cell.cost * 0.3
    if (score > bestScore) {
      bestScore = score
      nearest = cell
    }
  }
  if (nearest) {
    host.moveCombatant(combat, actor, nearest.x, nearest.y, rng)
    host.checkEnd(combat)
    return true
  }
  return false
}

/** 掃描地格 AOE 的最佳落點（覆蓋最多高價值敵人，同時嚴格規避誤傷隊友） */
function pickBestAoeTile(
  combat: CombatState,
  actor: Combatant,
  a: AbilityDef,
  role: TacticalRole,
  host: CombatAiHost,
): { tile: BattlePos; foeCount: number; allyCount: number; value: number } | null {
  if (!combat.grid || !actor.pos || !a.aoe) return null
  const candidates = a.aoe.shape === 'self_area'
    ? [actor.pos]
    : host.validCastTiles(combat, actor, a)
  if (!candidates.length) return null

  const ff = host.isFriendlyFireAoe(a, actor)
  let best: { tile: BattlePos; foeCount: number; allyCount: number; value: number } | null = null

  for (const p of candidates) {
    const { targets } = host.previewAoeCells(combat, actor, a, p)
    const hitFoes = targets.filter((u) => u.side !== actor.side)
    if (hitFoes.length === 0) continue
    const hitAllies = targets.filter((u) => u.side === actor.side && u.id !== actor.id)
    // 友方誤傷硬性保護：絕不拿火球去炸瀕死／殘血隊友，且一般不炸多於敵人的隊友
    if (ff && hitAllies.some((al) => host.isDying(al) || hpRatio(al) < 0.5)) continue
    if (ff && hitAllies.length > 0 && (actor.side === 'party' || hitFoes.length <= hitAllies.length)) continue

    let value = 0
    for (const f of hitFoes) {
      const est = estimateAbilityDamage(actor, a, f, host)
      const killBonus = est >= f.hp ? 1.8 : 0
      const shieldBonus = f.bossState && f.bossState.phaseShield > 0 ? 1.5 : 0
      const squishyBonus = actor.side === 'enemy' && f.armorDr <= 2 ? 0.5 : 0
      value += 2.2 + Math.min(4.5, est / 28) + killBonus + shieldBonus + squishyBonus
    }
    value -= hitAllies.length * (ff ? 8.5 : 0)

    // 跳躍落地同時檢視落點安全性與背刺朝向
    if (a.move?.kind === 'leap') {
      const foes = host.foesOf(combat, actor)
      if (!role.isRanged) {
        const backAny = hitFoes.some((f) => f.pos && f.facing && flankRelation(p, f.pos, f.facing) === 'back')
        if (backAny) value += 1.5
      } else {
        value += safetyScoreOfCell(combat, actor, p, foes, host) * 0.03
      }
    }

    if (!best || value > best.value) {
      best = { tile: p, foeCount: hitFoes.length, allyCount: hitAllies.length, value }
    }
  }
  return best
}

/** 替瞬移／跳躍型單體攻擊技能挑選最佳「繞後背刺」落點與目標 */
function pickBestBlinkStrike(
  combat: CombatState,
  actor: Combatant,
  a: AbilityDef,
  role: TacticalRole,
  taunted: boolean,
  primaryTarget: Combatant,
  host: CombatAiHost,
): { tile: BattlePos; target: Combatant; score: number } | null {
  const grid = combat.grid
  if (!grid || !actor.pos) return null
  const tiles = host.validCastTiles(combat, actor, a)
  if (!tiles.length) return null
  const atkRange = Math.max(1, host.abilityRangeOf(actor, a))
  const foes = taunted ? [primaryTarget] : host.foesOf(combat, actor)

  let best: { tile: BattlePos; target: Combatant; score: number } | null = null
  for (const f of foes) {
    if (!f.pos) continue
    const prio = scoreTargetPriority(combat, actor, f, role, host)
    const baseDmg = estimateAbilityDamage(actor, a, f, host)
    for (const p of tiles) {
      if (unitGridDist(p, actor.footprint, f.pos, f.footprint) > atkRange) continue
      if (atkRange <= 2 && !canMeleeAcrossElevation(grid, p, f.pos, actor.footprint, f.footprint, atkRange)) continue
      if (!a.ignore_los && atkRange >= 3 && !hasLineOfSight(grid, p, f.pos)) continue
      const flank = f.facing ? flankRelation(p, f.pos, f.facing) : 'front'
      const mult = FLANK_MULT[flank]
      const est = baseDmg * mult
      const killBonus = est >= f.hp ? 4.5 : 0
      const flankBonus = flank === 'back' ? 3.8 : flank === 'side' ? 1.8 : 0
      const lifestealBonus = a.lifesteal && hpRatio(actor) < 0.75 ? 2.2 : 0
      const hunterBonus = role.isBacklineHunter && f.id === primaryTarget.id ? 4.2 : 0
      const score = 4.2 + Math.min(5, est / 24) + flankBonus + killBonus + lifestealBonus + hunterBonus + prio * 0.06
      if (!best || score > best.score) {
        best = { tile: p, target: f, score }
      }
    }
  }
  return best
}

/** 評估純瞬移（迷蹤步／星躍／幻步／時空摺疊）用於保命拉開距離或近戰背刺切入的落點 */
function pickBestPureTeleport(
  combat: CombatState,
  actor: Combatant,
  a: AbilityDef,
  role: TacticalRole,
  target: Combatant,
  host: CombatAiHost,
): { tile: BattlePos; score: number } | null {
  const grid = combat.grid
  if (!grid || !actor.pos) return null
  const tiles = host.validCastTiles(combat, actor, a)
  if (!tiles.length) return null
  const foes = host.foesOf(combat, actor)
  const threatened = host.isThreatened(combat, actor)

  // A) 遠程／法系／殘血保命脫離（或附帶回血／加速的戰術拉扯）：必須留在有效射程與視線內，絕不瞬移進死角拖戰！
  if ((threatened && (role.isRanged || hpRatio(actor) < 0.55)) || (a.heal && hpRatio(actor) < 0.65)) {
    const activeRange = currentOffensiveRange(combat, actor, role, host)
    let bestTile: BattlePos | null = null
    let bestScore = -Infinity
    for (const p of tiles) {
      const safe = safetyScoreOfCell(combat, actor, p, foes, host)
      const canShoot = !!target.pos
        && unitGridDist(p, actor.footprint, target.pos, target.footprint) <= activeRange
        && (activeRange < 3 || hasLineOfSight(grid, p, target.pos))
      const keepRange = canShoot ? 48 : -35
      const s = safe + keepRange
      if (s > bestScore) {
        bestScore = s
        bestTile = p
      }
    }
    if (bestTile) {
      let score = threatened ? 7.8 : 5.2
      if (a.heal && hpRatio(actor) < 0.65) score += 3.2
      if (a.ap_gain) score += 1.5
      return { tile: bestTile, score }
    }
  }

  // B) 近戰／刺客遠距離無法步行到位時，若瞬移後還剩足夠 AP 發動攻擊，直接閃現至敵人背後背刺！
  const atkAp = host.weaponAttackApCost ? host.weaponAttackApCost(actor) : combatRules.action_costs.weapon_attack
  if (!role.isRanged && target.pos && actor.ap - host.abilityApCost(a, actor) >= atkAp) {
    const curDist = unitGridDist(actor.pos, actor.footprint, target.pos, target.footprint)
    const wRange = host.weaponRangeOf(actor)
    if (curDist > wRange + (actor.moveLeft ?? 0)) {
      let bestTile: BattlePos | null = null
      let bestScore = -Infinity
      for (const p of tiles) {
        if (unitGridDist(p, actor.footprint, target.pos, target.footprint) > wRange) continue
        if (!canMeleeAcrossElevation(grid, p, target.pos, actor.footprint, target.footprint, wRange)) continue
        const flank = target.facing ? flankRelation(p, target.pos, target.facing) : 'front'
        const s = (flank === 'back' ? 40 : flank === 'side' ? 20 : 5)
        if (s > bestScore) {
          bestScore = s
          bestTile = p
        }
      }
      if (bestTile) return { tile: bestTile, score: 7.4 }
    }
  }

  return null
}

/** 綜合戰術評分，選出本步驟最佳行動（或回傳 null 表示使用武器攻擊） */
export function chooseTacticalAction(
  combat: CombatState,
  rng: Rng,
  actor: Combatant,
  target: Combatant,
  taunted: boolean,
  host: CombatAiHost,
): { ability: AbilityDef; target?: string; tile?: BattlePos } | null {
  const role = inferCombatRole(actor, host)
  const foes = host.foesOf(combat, actor)
  const allies = host.alliesOf(combat, actor)
  const options: AiActionPlan[] = []
  const threatened = host.isThreatened(combat, actor)
  const wRange = host.weaponRangeOf(actor)
  const inWeapon = !combat.grid || host.isInRange(combat, actor, target, wRange)

  for (const a of host.usableAbilities(combat, actor.id)) {
    const isLimited = a.uses?.per_combat !== undefined || a.uses?.per_rest !== undefined
    const isSubclassSkill = a.id.startsWith('sc_')
    const isSubclassUlt = isSubclassSkill && a.uses?.per_combat === 1
    const isBossSig = a.id.startsWith('wb_sk_') || a.id.startsWith('db_sk_') || /^(solar_eclipse|abyssal_maelstrom|chronos_fracture|crimson_blood_feast|astral_supernova|mythic_dominion)/.test(a.id)
    const sigBonus = a.id.startsWith('db_sk_') ? 1.6 : isBossSig ? 1.8 : isSubclassSkill ? 1.0 : 0

    // 1) 慾望消退
    if (a.lust_relief && !a.damage?.length) {
      const pool = a.target === 'self' ? [actor] : a.target === 'ally' ? host.validTargets(combat, actor.id, a) : allies
      const needy = pool
        .filter((c) => c.lust !== undefined && c.lust / host.effectiveLustMax(c) >= 0.5)
        .sort((x, y) => (y.lust ?? 0) / host.effectiveLustMax(y) - (x.lust ?? 0) / host.effectiveLustMax(x))
      if (needy.length) options.push({ ability: a, ...(a.target === 'ally' ? { target: needy[0]!.id } : {}), score: 7.5 })
      continue
    }
    if (a.damage?.some((d) => d.type === 'lust') && host.defenseMult(target, 'lust') <= 0 && !a.damage.some((d) => d.pierce)) continue
    if (a.burst && (actor.lust ?? 0) < host.effectiveLustMax(actor) * 0.7) continue

    // 2) 復活倒下隊友（最高戰術優先級！無人倒下時若技能同時具備治療效果，必須繼續往下評估治療！）
    if (a.revive) {
      const down = combat.combatants
        .filter((x) => x.side === actor.side && !x.fled && x.hp <= 0)
        .filter((x) => a.target === 'all_allies' || host.isInRange(combat, actor, x, host.abilityRangeOf(actor, a), !!a.ignore_los))
      if (down.length) {
        options.push({ ability: a, target: a.target === 'ally_or_downed' ? down[0]!.id : undefined, score: 17 + down.length * 2 })
        continue
      }
      if (!a.heal) continue
    }

    // 3) 召喚增援（世界首領與召喚師的核心戰術）
    if (a.summon && !a.damage?.length) {
      const openSlots = host.availableSummonSlots(combat, actor, a.summon)
      if (openSlots <= 0) {
        // 若同時帶治療／護盾，僅在確實需要時施放，否則不浪費 AP
        if (!(a.heal && hpRatio(actor) < 0.65)) continue
      } else {
        const earlyBonus = combat.round <= 2 ? 3.2 : 1.0
        const roleBonus = role.isSummoner ? 2.0 : 0.8
        options.push({ ability: a, score: 8.6 + earlyBonus + roleBonus + openSlots * 0.6 })
        continue
      }
    }

    // 4) 治療（搶救瀕死隊友 > 穩定血線 > 群體抬血；兼顧招牌治療、治療量、附盾與淨化價值）
    if (a.heal && !a.damage?.length && a.move?.kind !== 'teleport') {
      const pool = a.target === 'self'
        ? [actor]
        : a.target === 'all_allies'
          ? host.healableAlliesOf(combat, actor)
          : host.validTargets(combat, actor.id, a)
      const healAttrKey = a.attr === 'casting' ? actor.castingAttr : (a.attr ?? 'fai')
      const healAttrMod = Math.max(0, Math.floor(((actor.attrs[healAttrKey] ?? 10) - 10) / 2))
      const calcAvgHeal = (refTarget: Combatant) => a.heal!.full
        ? refTarget.maxHp
        : (a.heal!.flat ?? 0) + avgDice(a.heal!.dice) + (a.heal!.mod ? healAttrMod : 0) + (a.heal!.level ? actor.level : 0)
      const dyingAlly = pool.find((x) => host.isDying(x))
      if (dyingAlly) {
        const sizeBonus = Math.min(3, calcAvgHeal(dyingAlly) / 18)
        options.push({
          ability: a,
          target: a.target === 'ally' || a.target === 'ally_or_downed' ? dyingAlly.id : undefined,
          score: 16.5 + sigBonus + sizeBonus * 0.5,
        })
        continue
      }
      const threshold = role.isHealer ? 0.72 : 0.58
      const hurt = pool.filter((x) => hpRatio(x) < threshold).sort((x, y) => hpRatio(x) - hpRatio(y))
      if (!hurt.length) continue
      const multiBonus = a.target === 'all_allies' && hurt.length >= 2 ? hurt.length * 1.6 : 0
      const worst = hurt[0]!
      const avgHeal = calcAvgHeal(worst)
      const sizeBonus = Math.min(3, avgHeal / 18)
      const shieldBonus = a.shield ? 1.5 : 0
      const hasAnyDebuff = pool.some((x) => x.statuses.some((s) => statusDef(s.id).kind === 'debuff'))
      const cleanseBonus = a.cleanse && hasAnyDebuff ? 1.2 : 0
      options.push({
        ability: a,
        target: a.target === 'ally' || a.target === 'ally_or_downed' ? worst.id : undefined,
        score: 6.2 + (1 - hpRatio(worst)) * 8.5 + multiBonus + sigBonus + sizeBonus + shieldBonus + cleanseBonus,
      })
      continue
    }

    // 5) 淨化（特別針對硬控狀態）
    if (a.cleanse && !a.damage?.length) {
      const pool = a.target === 'ally' ? host.validTargets(combat, actor.id, a) : allies
      const hardCC = pool.find((x) => x.statuses.some((s) => isHardControlStatus(s.id)))
      if (hardCC) {
        options.push({ ability: a, target: a.target === 'ally' ? hardCC.id : undefined, score: 10.5 })
        continue
      }
      const dirty = pool.find((x) => x.statuses.some((s) => statusDef(s.id).kind === 'debuff'))
      if (dirty) options.push({ ability: a, target: a.target === 'ally' ? dirty.id : undefined, score: 4.8 })
      continue
    }

    // 6) 純瞬移（迷蹤步／星躍／幻步／時空摺疊）
    if (a.move?.kind === 'teleport' && !a.damage?.length && !a.aoe) {
      const tp = pickBestPureTeleport(combat, actor, a, role, target, host)
      if (tp) options.push({ ability: a, tile: tp.tile, score: tp.score + sigBonus })
      continue
    }

    // 7) 增益／護盾／回環／友軍支援（不重複疊加相同狀態；開場與護盾空缺時積極使用；不浪費 per_combat:1 大招給收尾雜兵）
    const harmful = !!a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies' || a.target === 'random_enemies'
    if (!harmful) {
      if (a.recover_slot) {
        options.push({ ability: a, score: 7.2 })
        continue
      }
      // 收尾防呆：若場上只剩 1 隻極低血非首領小怪，避免浪費 per_combat:1 增益大招
      const trivialCleanup = isSubclassUlt
        && foes.length === 1
        && !foes[0]!.boss
        && !foes[0]!.headliner
        && foes[0]!.hp <= Math.max(12, estimateWeaponDamage(actor, foes[0]!, host) * 1.2)
      if (trivialCleanup) continue

      if (a.target === 'ally') {
        const validAllies = host.validTargets(combat, actor.id, a)
        if (!validAllies.length) continue
        if (a.ap_give) {
          const candidates = validAllies
            .filter((u) => u.id !== actor.id && host.isActive(u) && u.ap < u.apMax)
            .sort((x, y) => (y.apMax - y.ap) - (x.apMax - x.ap) || y.level - x.level)
          const bestAlly = candidates[0]
          if (bestAlly) {
            options.push({ ability: a, target: bestAlly.id, score: 6.4 + sigBonus })
          }
          continue
        }
        if (a.shield) {
          const needy = validAllies
            .filter((u) => host.isActive(u) && u.tempHp < Math.round(u.maxHp * 0.25))
            .sort((x, y) => hpRatio(x) - hpRatio(y))
          if (needy.length) {
            const pick = needy[0]!
            options.push({ ability: a, target: pick.id, score: 5.5 + (1 - hpRatio(pick)) * 5.0 + sigBonus })
          }
          continue
        }
        const buffTarget = validAllies.find((u) => freshStatuses(a, u, ['target']))
        if (buffTarget) {
          options.push({ ability: a, target: buffTarget.id, score: 5.2 + sigBonus })
        }
        continue
      }

      const who = a.target === 'self' ? [actor] : a.target === 'all_allies' ? allies : [actor]
      const hasFresh = who.some((w) => freshStatuses(a, w, ['self', 'allies', 'target']))
      const needsShield = !!a.shield && who.some((w) => w.tempHp < Math.round(w.maxHp * 0.25))
      if (!hasFresh && !needsShield && !a.ap_gain) continue
      if (a.target === 'self' && taunted && !needsShield && !a.ap_gain) continue
      const isBossFight = foes.some((f) => f.boss || f.headliner)
      const selfCost = host.abilityApCost(a, actor)
      // 高費自體防禦／變身 Buff（如圖騰野蠻人 sc_totem_primal_avatar 或 >=3 AP 純自增益）：
      // 僅在血線 <80%、首領戰或面對 >=3 名敵人時施放，讓前排第 1–2 回合積極輸出不陷疊 Buff 迴圈
      if (
        actor.side === 'party'
        && a.target === 'self'
        && !a.ap_gain
        && (a.id === 'sc_totem_primal_avatar' || selfCost >= 3)
        && hpRatio(actor) >= 0.8
        && !isBossFight
        && foes.length < 3
      ) {
        continue
      }
      const earlyBonus = combat.round <= 2 ? 2.2 : 0.4
      const shieldBonus = needsShield && who.some((w) => hpRatio(w) < 0.78) ? 2.8 : needsShield ? 1.6 : 0
      const apBonus = a.ap_gain ? 2.2 : 0
      options.push({
        ability: a,
        target: undefined,
        score: 4.5 + earlyBonus + shieldBonus + apBonus + sigBonus - (isLimited ? 0.4 : 0),
      })
      continue
    }

    const lustBonus = actor.ai?.lust && (a.damage?.some((d) => d.type === 'lust') || a.lust_gain || a.apply?.some((x) => !!x?.status && statusDef(x.status).dot?.type === 'lust')) ? actor.ai.lust : 1

    // 8) 瞬移／跳躍 + 單體打擊（例如暗影瞬殺、猩紅血步華爾茲、流沙潛行毒襲）
    if ((a.move?.kind === 'teleport' || a.move?.kind === 'leap') && a.target === 'enemy') {
      const strike = pickBestBlinkStrike(combat, actor, a, role, taunted, target, host)
      if (strike) {
        const wasteUlt = isSubclassUlt && !strike.target.boss && !strike.target.headliner
          && strike.target.hp <= Math.max(12, estimateWeaponDamage(actor, strike.target, host) * 1.15)
        if (!wasteUlt) {
          options.push({ ability: a, target: strike.target.id, tile: strike.tile, score: (strike.score + sigBonus) * lustBonus })
        }
      }
      continue
    }

    // 9) 範圍技能（含跳躍 AOE 如野蠻飛躍、墜星天降、霜牙撲殺、以及火球術／龍息／超新星等）
    if (combat.grid && a.aoe) {
      const aoePick = pickBestAoeTile(combat, actor, a, role, host)
      if (!aoePick) continue
      // 禁止將 per_combat:1 子職業大招浪費在單隻極低血小怪上
      if (isSubclassUlt && aoePick.foeCount === 1) {
        const hitFoe = host.previewAoeCells(combat, actor, a, aoePick.tile).targets.find((u) => u.side !== actor.side)
        if (hitFoe && !hitFoe.boss && !hitFoe.headliner && hitFoe.hp <= Math.max(14, estimateWeaponDamage(actor, hitFoe, host) * 1.25)) {
          continue
        }
      }
      let score = aoePick.value + sigBonus + (isSubclassUlt && aoePick.foeCount >= 2 ? 1.6 : 0)
      if (a.move?.kind === 'leap' && !inWeapon) score += 3.0 // 跳躍兼顧突進縮距
      if (a.move?.kind === 'knockback' && threatened) score += 2.2
      if (a.move?.kind === 'pull') score += 1.6
      if (a.lifesteal && hpRatio(actor) < 0.75) score += 2.0
      if (a.summon && host.availableSummonSlots(combat, actor, a.summon) > 0) score += 2.4
      options.push({ ability: a, tile: aoePick.tile, score: score * lustBonus })
      continue
    }

    // 10) 單體進攻／位移／減益技能
    if (a.target === 'enemy') {
      const valid = host.validTargets(combat, actor.id, a)
      if (!valid.length) continue
      const candidates = taunted ? valid.filter((v) => v.id === target.id) : valid
      if (!candidates.length) continue

      let bestSub: { unit: Combatant; score: number } | null = null
      for (const cand of candidates) {
        if (!a.damage?.length && !freshStatuses(a, cand, ['target'])) continue
        if (!a.damage?.length && a.apply?.every((x) => x.if_weaker) && cand.level >= actor.level) continue
        // 不浪費 per_combat:1 單體大招在殘血一刀可收的非首領雜兵身上
        if (isSubclassUlt && !cand.boss && !cand.headliner && cand.hp <= Math.max(12, estimateWeaponDamage(actor, cand, host) * 1.15)) {
          continue
        }

        const flank = combat.grid && actor.pos && cand.pos && cand.facing
          ? flankRelation(actor.pos, cand.pos, cand.facing)
          : 'front'
        const est = estimateAbilityDamage(actor, a, cand, host) * FLANK_MULT[flank]
        const killBonus = est > 0 && est >= cand.hp ? 4.8 : 0
        const shieldBonus = cand.bossState && cand.bossState.phaseShield > 0 && est > 0 ? 2.4 : 0
        const prioBonus = cand.id === target.id ? 1.5 : 0
        const ccBonus = (a.apply ?? []).some((ap) => isHardControlStatus(ap.status) && !cand.statuses.some((s) => s.id === ap.status)) ? 2.6 : 0
        const markBonus = (a.apply ?? []).some((ap) => (ap.status === 'vow_nemesis' || ap.status === 'talisman_hex') && !cand.statuses.some((s) => s.id === ap.status)) ? 2.8 : 0
        const ultBossBonus = isSubclassUlt && (cand.boss || cand.headliner || hpRatio(cand) >= 0.45) ? 1.8 : 0

        let moveBonus = 0
        if (a.move?.kind === 'charge') {
          const d = combat.grid && actor.pos && cand.pos ? unitGridDist(actor.pos, actor.footprint, cand.pos, cand.footprint) : 1
          moveBonus = d >= 2 ? 3.8 : 1.0
        } else if (a.move?.kind === 'retreat' && threatened) {
          moveBonus = 4.5
        } else if (a.move?.kind === 'knockback' && combat.grid && actor.pos && cand.pos) {
          const push = pushDestination(combat.grid, actor.pos, cand.pos, a.move.dist, host.occupiedSets(combat, cand).all, cand.footprint)
          if (threatened) moveBonus += 2.6
          if (push.collided) moveBonus += 2.4
        } else if (a.move?.kind === 'pull' && combat.grid && actor.pos && cand.pos) {
          const d = unitGridDist(actor.pos, actor.footprint, cand.pos, cand.footprint)
          if (d >= 3) moveBonus += 3.2
        }

        const lifestealBonus = a.lifesteal && hpRatio(actor) < 0.75 ? 2.2 : 0
        const baseScore = a.damage?.length ? 3.4 + Math.min(5.5, est / 22) : 3.2
        const s = (baseScore + killBonus + shieldBonus + prioBonus + ccBonus + markBonus + ultBossBonus + moveBonus + lifestealBonus + sigBonus) * lustBonus
        if (!bestSub || s > bestSub.score) {
          bestSub = { unit: cand, score: s }
        }
      }
      if (bestSub) {
        options.push({ ability: a, target: bestSub.unit.id, score: bestSub.score })
      }
      continue
    }

    // 11) 全場型或隨機多段技能（如十二冥鐘、星輝天裁、萬羽霜翎、九頭劇毒噬咬陣、魔法飛彈）
    const sampleHits = a.target === 'random_enemies' ? (a.count ?? 2) : foes.length
    const avgEst = foes.length > 0
      ? foes.reduce((sum, f) => sum + estimateAbilityDamage(actor, a, f, host), 0) / foes.length
      : 0
    const score = (2.8 + Math.min(4.5, avgEst / 26) + Math.min(5, sampleHits * 1.1) + sigBonus) * lustBonus
    if (score > 0) options.push({ ability: a, score })
  }

  // 低血量解禁大招額外加分（開閘後首領積極施放壓軸招！）
  for (const o of options) {
    if (actor.hpGates?.[o.ability.id] !== undefined) o.score += 2.2
  }

  // 計算基本武器攻擊的基準分數
  const weaponApCost = host.weaponAttackApCost ? host.weaponAttackApCost(actor) : combatRules.action_costs.weapon_attack
  const canWeapon = actor.ap >= weaponApCost && inWeapon
  let weaponScore = 0
  if (canWeapon) {
    const flank = combat.grid && actor.pos && target.pos && target.facing
      ? flankRelation(actor.pos, target.pos, target.facing)
      : 'front'
    const wEst = estimateWeaponDamage(actor, target, host) * FLANK_MULT[flank]
    const killBonus = wEst >= target.hp ? 4.5 : 0
    const flankBonus = flank === 'back' ? 1.8 : flank === 'side' ? 0.9 : 0
    weaponScore = 3.2 + Math.min(4.5, wEst / 22) + killBonus + flankBonus
  }

  if (!options.length) return null
  options.sort((a, b) => b.score - a.score)
  const top = options[0]!

  // 我方自動戰鬥：高度聰明且穩定（只採納最高分方案，除非普攻明顯更佳如殘血斬殺）
  if (actor.side === 'party') {
    if (canWeapon && weaponScore > top.score + 0.4) return null
    return { ability: top.ability, ...(top.target ? { target: top.target } : {}), ...(top.tile ? { tile: top.tile } : {}) }
  }

  // 敵方／首領 AI：從最優候選（差距 25% 內）加權抽取，聰明而不死板！
  const cutoff = Math.max(top.score, weaponScore) * 0.74
  const pool = options.filter((o) => o.score >= cutoff).slice(0, 3)
  const includeWeapon = canWeapon && weaponScore >= cutoff
  const total = pool.reduce((s, o) => s + o.score ** 3, 0) + (includeWeapon ? weaponScore ** 3 : 0)
  if (total <= 0) return null
  let r = rng.next() * total
  for (const o of pool) {
    r -= o.score ** 3
    if (r <= 0) return { ability: o.ability, ...(o.target ? { target: o.target } : {}), ...(o.tile ? { tile: o.tile } : {}) }
  }
  return null
}

/** 執行一位參戰者（敵對怪物、世界首領、我方自動戰鬥隊員或合戰友軍）的完整戰術回合 */
export function runTacticalTurn(combat: CombatState, actor: Combatant, rng: Rng, host: CombatAiHost) {
  const role = inferCombatRole(actor, host)

  for (let step = 0; step < 8 && combat.status === 'ongoing' && host.isActive(actor) && !host.controls(actor).has('stun'); step++) {
    const foes = host.foesOf(combat, actor)
    if (foes.length === 0) return

    // 敵人撤退邏輯（首領絕不逃跑）
    if (host.wantsToFlee(actor) && actor.ap >= combatRules.action_costs.flee) {
      host.perform(combat, actor, { type: 'flee' }, rng)
      host.checkEnd(combat)
      if (actor.fled) return
      continue
    }

    const { target, taunted } = pickTacticalTarget(combat, rng, actor, role, host)

    // 1) 戰術走位（治療救人／繞後背刺／高地掩體／對齊衝鋒／脫離拉扯）
    if (combat.grid && actor.pos && target.pos && !host.isRooted(actor)) {
      moveTactically(combat, actor, target, role, rng, host)
      if (!host.isActive(actor) || combat.status !== 'ongoing') return
    }

    // 2) 選擇並執行技能或攻擊
    const plan = chooseTacticalAction(combat, rng, actor, target, taunted, host)
    if (plan) {
      host.useAbility(combat, rng, actor, plan.ability, plan.target, undefined, plan.tile)
      host.flushReleases(combat, rng)
      host.checkEnd(combat)
      continue
    }

    const wRange = host.weaponRangeOf(actor)
    const atkApCost = host.weaponAttackApCost ? host.weaponAttackApCost(actor) : combatRules.action_costs.weapon_attack
    if (actor.ap >= atkApCost && (!combat.grid || host.isInRange(combat, actor, target, wRange))) {
      actor.ap -= host.weaponAttackApCost ? host.weaponAttackApCost(actor, true) : combatRules.action_costs.weapon_attack
      host.weaponAttack(combat, rng, actor, target, '攻擊')
      host.flushReleases(combat, rng)
      host.checkEnd(combat)
      continue
    }

    // 主目標打不到：檢查射程內是否能攻擊任何其他敵人（杜絕發呆！）
    const inReachFoe = combat.grid && !taunted
      ? foes
        .filter((f) => host.isInRange(combat, actor, f, wRange))
        .sort((a, b) => hpRatio(a) - hpRatio(b))[0]
      : undefined
    if (inReachFoe && actor.ap >= atkApCost) {
      actor.ap -= host.weaponAttackApCost ? host.weaponAttackApCost(actor, true) : combatRules.action_costs.weapon_attack
      host.weaponAttack(combat, rng, actor, inReachFoe, '攻擊')
      host.flushReleases(combat, rng)
      host.checkEnd(combat)
      continue
    }

    // 3) 還打不到任何敵人且有 AP：疾跑繼續拉近距離（採用實際可用進攻射程，杜絕遠程站遠發呆）！
    if (combat.grid && actor.pos && target.pos && !host.isRooted(actor) && !actor.dashed && actor.ap >= 1) {
      const activeRange = currentOffensiveRange(combat, actor, role, host)
      const curDist = unitGridDist(actor.pos, actor.footprint, target.pos, target.footprint)
      if (curDist > activeRange || !host.isInRange(combat, actor, target, activeRange)) {
        host.perform(combat, actor, { type: 'dash' }, rng)
        const advanced = approachAlongPath(combat, actor, target, activeRange, rng, host)
        if (!host.isActive(actor) || combat.status !== 'ongoing') return
        if (advanced) continue
      }
    }

    // 4) 剩餘 1 AP 的收尾聰明動作：遠程被貼臉先嘗試推擠（不對瀕死或巨型首領使用）；否則舉盾／防禦 (+3 迴避) 不浪費 AP！
    if (role.isRanged && host.isThreatened(combat, actor) && actor.ap >= 1) {
      const shovable = host.shoveTargets(combat, actor).filter((f) =>
        host.isActive(f) && !f.boss && (f.footprint?.w ?? 1) === 1 && (f.footprint?.h ?? 1) === 1,
      )
      if (shovable.length > 0) {
        host.perform(combat, actor, { type: 'shove', target: shovable[0]!.id }, rng)
        host.checkEnd(combat)
        if (!host.isActive(actor) || combat.status !== 'ongoing') return
        // 推開後若還有殘餘移動力，立刻拉開距離！
        if ((actor.moveLeft ?? 0) > 0 && !host.isThreatened(combat, actor)) {
          moveTactically(combat, actor, target, role, rng, host)
        }
        continue
      }
    }

    if (actor.ap >= combatRules.action_costs.defend && !actor.statuses.some((s) => s.id === 'defending')) {
      host.perform(combat, actor, { type: 'defend' }, rng)
      host.checkEnd(combat)
    }
    break
  }

  // 5) 遠程／法系收尾風箏：打完輸出後若還有多餘移動力且未受威脅，退往更安全的高地或掩體
  if (
    combat.status === 'ongoing'
    && host.isActive(actor)
    && role.isRanged
    && combat.grid
    && actor.pos
    && !host.isRooted(actor)
    && (actor.moveLeft ?? 0) > 0
    && !host.isThreatened(combat, actor)
  ) {
    const foes = host.foesOf(combat, actor)
    const minDist = foes.reduce((m, f) => f.pos ? Math.min(m, unitGridDist(actor.pos!, actor.footprint, f.pos, f.footprint)) : m, Infinity)
    if (minDist <= 2) {
      const reach = host.actorReachable(combat, actor)
      let best: ReachableCell | null = null
      let bestScore = safetyScoreOfCell(combat, actor, actor.pos, foes, host) + 10
      const activeRange = currentOffensiveRange(combat, actor, role, host)
      for (const cell of reach.values()) {
        if (host.moveProvokesOpportunity(combat, actor, cell.path).length > 0) continue
        // 風箏後撤必須仍保有對至少一名敵人的射程與視線，絕不退進掩體死角拖戰
        const stillInSight = foes.some((f) =>
          f.pos
          && unitGridDist(cell, actor.footprint, f.pos, f.footprint) <= activeRange
          && (activeRange < 3 || hasLineOfSight(combat.grid, cell, f.pos)),
        )
        if (!stillInSight) continue
        const s = safetyScoreOfCell(combat, actor, cell, foes, host)
        if (s > bestScore) {
          bestScore = s
          best = cell
        }
      }
      if (best) {
        host.moveCombatant(combat, actor, best.x, best.y, rng)
        host.checkEnd(combat)
      }
    }
  }
}

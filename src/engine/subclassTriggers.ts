// 5E 衍生子職業戰鬥觸發引擎（24 子職業 × 96 里程碑）
// - 採 O(1) 派發表 SUBCLASS_HANDLERS[subclassId]，完全讀取 data/rules/subclasses.json 的 params 參數驅動；
// - 所有回合限次、戰鬥限次與動態狀態皆存於 Combatant.passiveState（subProcsTurn / subProcsCombat / subState），天然支援存檔序列化；
// - 所有被動追傷／反擊必傳 skipTriggers: true、所有被動治療必傳 isTriggered: true，嚴格杜絕遞迴死循環；
// - 所有被動回 AP 一律經 grantBonusAp(..., { source: 'passive' })，所有臨時護盾一律經 grantTempShield(...) 受 35%／50% 硬上限約束。

import { mod } from './character'
import { damageType, enemies, statusDef, type AbilityDef, type AffinityMap, type AttrId, type Mods, type SubclassMilestoneDef } from './data'
import { unitGridDist } from './combatGrid'
import { subclassDef, unlockedSubclassMilestones } from './subclasses'
import type { Rng } from './rng'
import type { Effect } from './types'
import type { Combatant, CombatState, FlankKind } from './combat'
import {
  grantBonusAp, grantTempShield,
  type PassiveBadge, type TriggerHost,
} from './combatTriggers'

// ---- 上下文介面 ----

export interface SubclassStaticModsResult {
  mods: Partial<Mods>
  resist: AffinityMap
  moveBonus: number
  spellDcBonus: number
  immuneStatuses: string[]
  immuneKnockback: boolean
}

export interface SubclassBeforeAttackCtx {
  ability?: AbilityDef
  flank: FlankKind
  adv: number
  hitBonus: number
  forceCrit: boolean
  ignoreHalfCover: boolean
  evadeBonusForTarget: number
  notes: string[]
}

export interface SubclassCritThresholdCtx {
  ability?: AbilityDef
  flank: FlankKind
  rogueSituational?: boolean
  bonus: number
  /** 僅記錄純子職業被動暴擊減免（受總被動暴擊帽約束） */
  passiveBonus: number
}

export interface SubclassBeforeDamageCtx {
  ability?: AbilityDef
  damageTypes: string[]
  flank: FlankKind
  poiseActive: boolean
  crit: boolean
  isEcho?: boolean
  isAoe?: boolean
  isMelee?: boolean
  /** 若為塑能學派友軍保護，直接取消本次友軍傷害 */
  cancelFriendlyFire: boolean
  /** 額外加算入 offenseMult 的增傷（不形成外層乘區） */
  extraOffense: number
  /** 固定附加傷害（例如塑能 +mod(int)、光明牧 +mod(fai)） */
  flatBonusDamage: number
  /** 無視全部物理 DR */
  ignorePhysicalDr: boolean
  /** 無視部分物理 DR（如月亮德 0.5） */
  ignorePhysicalDrRatio: number
  /** 強制最低側襲／背襲等級（如暗影宗影步切背） */
  minFlank?: FlankKind
  /** 忽略目標非免疫元素抗性比例（如符籙宗 Lv.15 的 0.5） */
  ignoreElementalResistRatio: number
  /** 是否啟動滿骰（如塑能過載） */
  maximizeDamageDice: boolean
  notes: string[]
}

export interface SubclassIncomingDamageCtx {
  ability?: AbilityDef
  damageTypes: string[]
  isAoe: boolean
  isDot: boolean
  isMelee: boolean
  /** 傷害乘數調整（如幽域閃避 0.75、氣脈卸勁 0.70） */
  mult: number
  /** 額外固定減傷（如獵人多目標防禦 +2 DR） */
  extraDr: number
  /** 固定減傷值（如逸聞犀利削語、防護投射結界吸收量） */
  flatReduce: number
  /** 額外抗性倍率（如熊圖騰 -0.35 非心靈抗性），受全局 defenseMult >= 0.25 約束 */
  extraResistMult: number
  notes: string[]
}

export interface SubclassHealModifyCtx {
  ability?: AbilityDef
  circle?: number
  flatBonus: number
  maximizeDice: boolean
  notes: string[]
}

export interface SubclassHitInfo {
  ability?: AbilityDef
  crit: boolean
  poiseActive: boolean
  dealtDamage: number
  damageTypes: string[]
  isMelee: boolean
  isRanged: boolean
  isAoe: boolean
  flank: FlankKind
  qiPursuitTriggered?: boolean
  xianshiShifted?: boolean
}

export interface SubclassRollFailedCtx {
  kind: 'attack' | 'save'
  ability?: AbilityDef
  isMelee: boolean
  natural: number
  total: number
  dc: number
  bonusAdded: number
  rerollWithAdv: boolean
  notes: string[]
}

// ---- 共用輔助 ----

type ParamMap = Record<string, unknown>

function milestoneOf(c: Combatant, milestoneId: string): SubclassMilestoneDef | undefined {
  if (!c.subclass || !c.classId) return undefined
  const def = subclassDef(c.subclass)
  if (!def || def.parentClass !== c.classId) return undefined
  return unlockedSubclassMilestones({ class: c.classId, level: c.level, subclass: c.subclass })
    .find((m) => m.id === milestoneId)
}

function paramsOf(c: Combatant, milestoneId: string): ParamMap | undefined {
  const m = milestoneOf(c, milestoneId)
  return m ? ((m.params ?? {}) as ParamMap) : undefined
}

function numParam(p: ParamMap | undefined, key: string, fallback: number): number {
  const v = p?.[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function strParam(p: ParamMap | undefined, key: string, fallback: string): string {
  const v = p?.[key]
  return typeof v === 'string' && v.length > 0 ? v : fallback
}

function boolParam(p: ParamMap | undefined, key: string, fallback = false): boolean {
  const v = p?.[key]
  return typeof v === 'boolean' ? v : fallback
}

function strArrParam(p: ParamMap | undefined, key: string, fallback: string[] = []): string[] {
  const v = p?.[key]
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : fallback
}

function ensurePs(c: Combatant) {
  return (c.passiveState ??= {})
}

function subState(c: Combatant): Record<string, number | boolean | string> {
  const ps = ensurePs(c)
  return (ps.subState ??= {})
}

function canSubProc(c: Combatant, key: string, perTurn?: number, perCombat?: number): boolean {
  const ps = ensurePs(c)
  const turn = (ps.subProcsTurn ??= {})
  const combat = (ps.subProcsCombat ??= {})
  if (perTurn !== undefined && (turn[key] ?? 0) >= perTurn) return false
  if (perCombat !== undefined && (combat[key] ?? 0) >= perCombat) return false
  return true
}

function markSubProc(c: Combatant, key: string) {
  const ps = ensurePs(c)
  const turn = (ps.subProcsTurn ??= {})
  const combat = (ps.subProcsCombat ??= {})
  turn[key] = (turn[key] ?? 0) + 1
  combat[key] = (combat[key] ?? 0) + 1
}

function hasStatus(c: Combatant, statusId: string): boolean {
  return c.statuses.some((s) => s.id === statusId)
}

function hasAnyStatus(c: Combatant, ids: string[]): boolean {
  return ids.some((id) => hasStatus(c, id))
}

function distBetween(combat: CombatState | undefined, a: Combatant, b: Combatant): number {
  if (!combat?.grid || !a.pos || !b.pos) return 1
  return unitGridDist(a.pos, a.footprint, b.pos, b.footprint)
}

function activeAllies(combat: CombatState, c: Combatant, host?: TriggerHost): Combatant[] {
  if (host?.alliesOf) return host.alliesOf(combat, c)
  return combat.combatants.filter((u) => u.side === c.side && !u.fled && u.hp > 0 && u.vitalState !== 'downed' && u.vitalState !== 'dying')
}

function activeFoes(combat: CombatState, c: Combatant, host?: TriggerHost): Combatant[] {
  if (host?.foesOf) return host.foesOf(combat, c)
  return combat.combatants.filter((u) => u.side !== c.side && !u.fled && u.hp > 0 && u.vitalState !== 'downed' && u.vitalState !== 'dying')
}

function isUndeadOrUnholy(target: Combatant): boolean {
  const kind = target.defId ? enemies[target.defId]?.kind : undefined
  if (kind === 'undead' || kind === 'fiend' || kind === 'demon' || kind === 'shadow') return true
  return /亡靈|骷髏|殭屍|幽靈|巫妖|惡魔|魔族|暗影|不死/.test(target.name)
}

function rollBonus(host: TriggerHost, rng: Rng, dice: string, element: string, label: string): number {
  return host.rollBonusDamageDice
    ? host.rollBonusDamageDice(rng, dice, 1, { element, label })
    : host.rollDice(rng, dice, 1)
}

function isSpellOrSkillOffensive(a?: AbilityDef): boolean {
  if (!a) return true
  return a.resolve === 'attack' || !!a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies' || a.target === 'random_enemies'
}

const ELEMENTAL_DEBUFF_IDS = new Set(['burning', 'chilled', 'frozen', 'shocked', 'poisoned', 'spore_rot', 'corroded'])

function isElementalType(t: string): boolean {
  const g = damageType(t).group
  return g === 'elemental'
}

export function isMeleeAbility(actor: Combatant, a?: AbilityDef): boolean {
  if (!a) return (actor.weapon.range ?? 1) <= 2
  if (a.type === 'spell' || a.type === 'cantrip') return false
  if (a.move?.kind === 'charge' || a.move?.kind === 'leap' || (a.move?.kind === 'teleport' && a.target === 'enemy')) {
    return true
  }
  if (a.range !== undefined) return a.range <= 2
  return (actor.weapon.range ?? 1) <= 2
}

function isMeleeRange(actor: Combatant, a?: AbilityDef): boolean {
  return isMeleeAbility(actor, a)
}

// ---- 24 子職業處理器介面 ----

export interface SubclassHandler {
  onCombatStart?: (combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onTurnStart?: (combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost, prevAp?: number) => void
  onTurnEnd?: (combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onStaticMods?: (combat: CombatState | undefined, actor: Combatant, out: SubclassStaticModsResult) => void
  onBeforeAttack?: (combat: CombatState | undefined, actor: Combatant, target: Combatant, ctx: SubclassBeforeAttackCtx) => void
  onModifyCritThreshold?: (combat: CombatState | undefined, actor: Combatant, target: Combatant, ctx: SubclassCritThresholdCtx) => void
  onBeforeDamage?: (combat: CombatState, actor: Combatant, target: Combatant, ctx: SubclassBeforeDamageCtx, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onIncomingDamage?: (combat: CombatState, attacker: Combatant | null, target: Combatant, ctx: SubclassIncomingDamageCtx, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onHealModify?: (combat: CombatState | undefined, actor: Combatant, target: Combatant, ctx: SubclassHealModifyCtx) => void
  onHit?: (combat: CombatState, actor: Combatant, target: Combatant, info: SubclassHitInfo, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onCrit?: (combat: CombatState, actor: Combatant, target: Combatant, info: SubclassHitInfo, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onMiss?: (combat: CombatState, actor: Combatant, target: Combatant, info: { ability?: AbilityDef; isMelee: boolean; isRanged: boolean }, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onTargetMissed?: (combat: CombatState, defender: Combatant, attacker: Combatant, info: { ability?: AbilityDef; isMelee: boolean }, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onDamaged?: (combat: CombatState, victim: Combatant, attacker: Combatant | null, dmg: number, info: { isMelee: boolean; isAoe: boolean; wardAbsorbed?: number }, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onAllyDamaged?: (combat: CombatState, watcher: Combatant, ally: Combatant, attacker: Combatant | null, dmg: number, info: { isAoe: boolean; preIntercept?: boolean; incomingCtx?: SubclassIncomingDamageCtx }, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onKill?: (combat: CombatState, killer: Combatant, victim: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onHeal?: (combat: CombatState, healer: Combatant, target: Combatant, amount: number, overflow: number, isTriggered: boolean, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onShield?: (combat: CombatState, source: Combatant, target: Combatant, amount: number, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onApplyStatus?: (combat: CombatState, source: Combatant, target: Combatant, statusId: string, ability: AbilityDef | undefined, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onCastSpell?: (combat: CombatState, caster: Combatant, ability: AbilityDef, circle: number, info: { dealtDamage?: boolean; target?: Combatant | null; targets?: Combatant[] }, rng: Rng, effects: Effect[], host: TriggerHost) => { missileCircle?: number } | void
  onActionComplete?: (combat: CombatState, actor: Combatant, ability: AbilityDef, rng: Rng, effects: Effect[], host: TriggerHost) => void
  onRollFailed?: (combat: CombatState | undefined, actor: Combatant, ctx: SubclassRollFailedCtx, rng: Rng, effects: Effect[], host: TriggerHost) => void
}

// ============================================================================
// 24 子職業 O(1) 派發註冊表（12 主職業 × 2 衍生子職業）
// ============================================================================

export const SUBCLASS_HANDLERS: Record<string, SubclassHandler> = {
  // --------------------------------------------------------------------------
  // 1. 戰士 · 戰鬥大師 (fighter_battle_master)
  // --------------------------------------------------------------------------
  fighter_battle_master: {
    onCombatStart(_combat, actor, _rng, effects) {
      const p3 = paramsOf(actor, 'bm_superiority_dice')
      if (!p3) return
      const p11 = paramsOf(actor, 'bm_relentless_maneuver')
      const maxDice = p11 ? numParam(p11, 'upgradeDice', 5) : numParam(p3, 'maxDice', 4)
      const die = p11 ? strParam(p11, 'upgradeDie', '1d10') : strParam(p3, 'die', '1d8')
      const st = subState(actor)
      st.bmDice = maxDice
      st.bmMaxDice = maxDice
      st.bmDie = die
      effects.push({ type: 'note', target: actor.id, text: `【戰術優勢骰】戰備就緒：獲得 ${maxDice} 枚 ${die} 戰術骰` })
    },
    onTurnStart(_combat, actor, _rng, effects) {
      const p15 = paramsOf(actor, 'bm_supreme_commander')
      if (!p15) return
      const st = subState(actor)
      const minDice = numParam(p15, 'minDiceOnTurnStart', 1)
      const cur = Number(st.bmDice ?? 0)
      if (cur < minDice) {
        st.bmDice = minDice
        effects.push({ type: 'note', target: actor.id, text: `【絕境統帥】戰術骰耗盡，自動補回 ${minDice} 枚戰術骰` })
      }
    },
    onBeforeAttack(_combat, actor, target, ctx) {
      const p7 = paramsOf(actor, 'bm_tactical_eye')
      if (!p7) return
      const hasDebuff = target.statuses.some((s) => statusDef(s.id).kind === 'debuff')
      const flanked = ctx.flank === 'side' || ctx.flank === 'back'
      if (hasDebuff || flanked) {
        const bonus = numParam(p7, 'debuffedOrFlankedHitBonus', 2)
        ctx.hitBonus += bonus
        ctx.notes.push(`洞悉陣型 +${bonus}`)
      }
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p15 = paramsOf(actor, 'bm_supreme_commander')
      if (!p15 || !boolParam(p15, 'ignorePhysicalDrOnDice', true)) return
      const p3 = paramsOf(actor, 'bm_superiority_dice')
      if (!p3) return
      const st = subState(actor)
      const perTurn = numParam(p3, 'perTurn', 1)
      if (Number(st.bmDice ?? 0) > 0 && canSubProc(actor, 'bm_superiority_dice', perTurn)) {
        ctx.ignorePhysicalDr = true
        ctx.notes.push('絕境統帥・無視物理 DR')
      }
    },
    onHit(combat, actor, target, _info, rng, effects, host) {
      const p3 = paramsOf(actor, 'bm_superiority_dice')
      if (!p3 || !host.isActive(target)) return
      const st = subState(actor)
      const diceLeft = Number(st.bmDice ?? 0)
      const perTurn = numParam(p3, 'perTurn', 1)
      if (diceLeft <= 0 || !canSubProc(actor, 'bm_superiority_dice', perTurn)) return

      markSubProc(actor, 'bm_superiority_dice')
      st.bmDice = diceLeft - 1
      const die = String(st.bmDie ?? strParam(p3, 'die', '1d8'))
      const dmg = rollBonus(host, rng, die, actor.weapon.type, '戰術優勢骰')
      const ignoreDr = !!paramsOf(actor, 'bm_supreme_commander')
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: actor.weapon.type, weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: ignoreDr,
        skipTriggers: true,
      })
      const stId = strParam(p3, 'applyStatus', 'exposed')
      const stTurns = numParam(p3, 'applyTurns', 1)
      if (host.isActive(target)) {
        host.inflict(target, { id: stId, turns: stTurns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
      }
      effects.push({ type: 'note', target: target.id, text: `【戰術優勢骰】消耗 1 枚（餘 ${st.bmDice}），追傷 ${die} 並附加破綻` })

      // Lv.7 洞悉陣型：令目標鄰近 1 名友軍獲得「援助」
      const p7 = paramsOf(actor, 'bm_tactical_eye')
      if (p7 && canSubProc(actor, 'bm_tactical_eye_aid', numParam(p7, 'perTurn', 1))) {
        const radius = numParam(p7, 'allyRadius', 2)
        const candidates = activeAllies(combat, actor, host)
          .filter((al) => al.id !== actor.id && distBetween(combat, al, target) <= radius)
        if (candidates.length > 0) {
          markSubProc(actor, 'bm_tactical_eye_aid')
          const ally = candidates[0]!
          const allySt = strParam(p7, 'allyGrantStatus', 'aided')
          const allyTurns = numParam(p7, 'allyGrantTurns', 2)
          host.inflict(ally, { id: allySt, turns: allyTurns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
          effects.push({ type: 'note', target: ally.id, text: `【洞悉陣型】策應 ${ally.name} 獲得「援助」` })
        }
      }
    },
    onKill(_combat, killer, _victim, _rng, effects) {
      const p11 = paramsOf(killer, 'bm_relentless_maneuver')
      if (!p11) return
      if (!canSubProc(killer, 'bm_relentless_maneuver', numParam(p11, 'perTurn', 1))) return
      markSubProc(killer, 'bm_relentless_maneuver')
      const st = subState(killer)
      const maxDice = Number(st.bmMaxDice ?? numParam(p11, 'upgradeDice', 5))
      const rec = numParam(p11, 'recoverDiceOnKill', 1)
      st.bmDice = Math.min(maxDice, Number(st.bmDice ?? 0) + rec)
      const ap = grantBonusAp(killer, numParam(p11, 'apGainOnKill', 1), { source: 'passive' })
      effects.push({ type: 'note', target: killer.id, text: `【精算連環】回復 ${rec} 枚戰術骰（${st.bmDice}/${maxDice}）${ap > 0 ? `並 +${ap} AP` : ''}` })
    },
  },

  // --------------------------------------------------------------------------
  // 2. 戰士 · 勇士 (fighter_champion)
  // --------------------------------------------------------------------------
  fighter_champion: {
    onStaticMods(_combat, actor, out) {
      const p7 = paramsOf(actor, 'champ_remarkable_athlete')
      if (p7) out.moveBonus += numParam(p7, 'moveBonus', 1)
    },
    onTurnStart(combat, actor, rng, effects, host) {
      const p15 = paramsOf(actor, 'champ_superior_survivor')
      if (!p15) return
      const ratio = numParam(p15, 'regenBelowRatio', 0.5)
      if (actor.hp > 0 && actor.hp < actor.maxHp * ratio) {
        const amt = numParam(p15, 'regenFlat', 4) + (boolParam(p15, 'regenAddProf', true) ? actor.prof : 0)
        host.heal(combat, rng, actor, actor, amt, effects, { isTriggered: true })
        effects.push({ type: 'note', target: actor.id, text: `【浴血倖存者】半血再生，回復 ${amt} HP` })
      }
    },
    onCrit(combat, actor, target, _info, rng, effects, host) {
      const p3 = paramsOf(actor, 'champ_improved_crit')
      if (p3 && host.isActive(target) && canSubProc(actor, 'champ_improved_crit', numParam(p3, 'perTurn', 1))) {
        markSubProc(actor, 'champ_improved_crit')
        const dice = strParam(p3, 'critBonusDice', '1d6')
        const dmg = rollBonus(host, rng, dice, actor.weapon.type, '精通重擊')
        host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: actor.weapon.type, weapon: false }], effects, {
          noFlank: true,
          skipTriggers: true,
        })
        effects.push({ type: 'note', target: target.id, text: `【精通重擊】暴擊額外追加 ${dice} 武器傷害` })
      }
      const p7 = paramsOf(actor, 'champ_remarkable_athlete')
      if (p7 && boolParam(p7, 'critGrantsTriumph', true) && canSubProc(actor, 'champ_triumph', numParam(p7, 'perTurn', 1))) {
        markSubProc(actor, 'champ_triumph')
        const ps = ensurePs(actor)
        ps.triumphStacks = (ps.triumphStacks ?? 0) + 1
        effects.push({ type: 'note', target: actor.id, text: `【超凡體魄】暴擊激發 1 層「乘勝」（目前 ${ps.triumphStacks} 層）` })
      }
      const p11 = paramsOf(actor, 'champ_heroic_surge')
      if (p11 && canSubProc(actor, 'champ_heroic_surge', numParam(p11, 'perTurn', 1))) {
        markSubProc(actor, 'champ_heroic_surge')
        const ap = grantBonusAp(actor, numParam(p11, 'critApGain', 1), { source: 'passive' })
        const shieldRaw = numParam(p11, 'critShieldFlat', 4) + Math.ceil(actor.level * numParam(p11, 'critShieldPerLevel', 0.5))
        const added = grantTempShield(actor, shieldRaw, { mode: 'max', capRatio: numParam(p11, 'shieldCapRatio', 0.35) })
        effects.push({
          type: 'note',
          target: actor.id,
          text: `【冠軍氣魄】暴擊鼓舞${ap > 0 ? ` +${ap} AP` : ''}${added > 0 ? `、獲得 ${added} 點臨時護盾` : ''}`,
        })
      }
    },
  },

  // --------------------------------------------------------------------------
  // 3. 野蠻人 · 狂戰士道途 (barbarian_berserker)
  // --------------------------------------------------------------------------
  barbarian_berserker: {
    onStaticMods(_combat, actor, out) {
      const p7 = paramsOf(actor, 'berserk_mindless_rage')
      if (!p7) return
      if (!boolParam(p7, 'whileRaging', true) || hasStatus(actor, 'raging')) {
        out.mods.save = (out.mods.save ?? 0) + numParam(p7, 'ragingSaveBonus', 2)
        out.immuneStatuses.push(...strArrParam(p7, 'immuneStatuses', ['frightened', 'confused', 'taunted']))
      }
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const m7 = milestoneOf(actor, 'berserk_mindless_rage')
      if (!m7) return
      const p7 = (m7.params ?? {}) as ParamMap
      if (boolParam(p7, 'whileRaging', true) && !hasStatus(actor, 'raging')) return
      // 若 subclasses.json 已移除 staticOffense.physical（改為參數驅動），於此加算入 offenseMult；避免重複計算
      if (!(m7.staticOffense?.physical) && ctx.damageTypes.some((t) => damageType(t).group === 'physical')) {
        const bonus = numParam(p7, 'ragingPhysicalOffense', 0.1)
        if (bonus > 0) {
          ctx.extraOffense += bonus
          ctx.notes.push(`無心狂怒 +${Math.round(bonus * 100)}%`)
        }
      }
    },
    onBeforeAttack(_combat, actor, _target, ctx) {
      const p3 = paramsOf(actor, 'berserk_frenzy')
      if (!p3) return
      if (boolParam(p3, 'whileRaging', true) && !hasStatus(actor, 'raging')) return
      if (!isMeleeRange(actor, ctx.ability)) return
      if (canSubProc(actor, 'berserk_frenzy_hit', numParam(p3, 'perTurn', 1))) {
        const hb = numParam(p3, 'hitBonus', 1)
        ctx.hitBonus += hb
        ctx.notes.push(`狂亂嗜戰 +${hb}`)
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p3 = paramsOf(actor, 'berserk_frenzy')
      if (!p3 || !info.isMelee || !host.isActive(target)) return
      if (boolParam(p3, 'whileRaging', true) && !hasStatus(actor, 'raging')) return
      const perTurn = numParam(p3, 'perTurn', 1)
      if (!canSubProc(actor, 'berserk_frenzy_hit', perTurn)) return
      markSubProc(actor, 'berserk_frenzy_hit')
      const dice = strParam(p3, 'bonusDice', '1d6')
      const dmg = rollBonus(host, rng, dice, actor.weapon.type, '狂亂嗜戰')
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: actor.weapon.type, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: `【狂亂嗜戰】狂暴首擊追傷 ${dice}` })
    },
    onCrit(combat, actor, target, _info, rng, effects, host) {
      triggerBerserkerRoar(combat, actor, target, rng, effects, host)
    },
    onKill(combat, killer, victim, rng, effects, host) {
      triggerBerserkerRoar(combat, killer, victim, rng, effects, host)
    },
    onDamaged(combat, victim, attacker, dmg, info, rng, effects, host) {
      const p15 = paramsOf(victim, 'berserk_retaliation')
      if (!p15 || dmg <= 0 || !attacker || attacker.id === victim.id || attacker.side === victim.side) return
      if (!host.isActive(victim) || !host.isActive(attacker)) return
      const raging = boolParam(p15, 'orRaging', true) && hasStatus(victim, 'raging')
      const rageOk = (victim.passiveState?.bloodRageStacks ?? 0) >= numParam(p15, 'minBloodRage', 2)
      if (!raging && !rageOk) return
      if (!info.isMelee && distBetween(combat, victim, attacker) > numParam(p15, 'maxRange', 1)) return
      if (distBetween(combat, victim, attacker) > numParam(p15, 'maxRange', 1)) return
      if (!canSubProc(victim, 'berserk_retaliation', numParam(p15, 'perTurn', 1))) return
      markSubProc(victim, 'berserk_retaliation')
      const dice = strParam(p15, 'counterDice', '1d10')
      const attrKey = strParam(p15, 'counterAttr', 'str') as AttrId
      const raw = Math.max(1, rollBonus(host, rng, dice, victim.weapon.type, '以血還血') + mod(victim.attrs[attrKey]))
      host.dealDamage(combat, rng, victim, attacker, [{ amount: raw, type: victim.weapon.type, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: attacker.id, text: `【以血還血】${victim.name} 怒反劈一擊！` })
    },
  },

  // --------------------------------------------------------------------------
  // 4. 野蠻人 · 圖騰武士道途 (barbarian_totem)
  // --------------------------------------------------------------------------
  barbarian_totem: {
    onCombatStart(_combat, actor, _rng, effects) {
      const p7 = paramsOf(actor, 'totem_eagle_sight')
      if (!p7) return
      const raw = numParam(p7, 'startShieldFlat', 8) + actor.level * numParam(p7, 'startShieldPerLevel', 1)
      const added = grantTempShield(actor, raw, { mode: 'max', capRatio: numParam(p7, 'shieldCapRatio', 0.35) })
      if (added > 0) effects.push({ type: 'note', target: actor.id, text: `【雄鷹視野】先靈庇佑：開戰獲得 ${added} 點臨時護盾` })
    },
    onStaticMods(_combat, actor, out) {
      const p3 = paramsOf(actor, 'totem_bear_spirit')
      if (p3 && (!boolParam(p3, 'whileRaging', true) || hasStatus(actor, 'raging'))) {
        const resistVal = numParam(p3, 'resistNonPsychic', -0.35)
        const excl = new Set(strArrParam(p3, 'excludeTypes', ['psychic', 'lust']))
        // 對非心靈、非魅惑的魔法／元素／神聖／暗影／奧術傷害套用 -35% 抗性（受全局 0.25 地板保護）
        for (const t of ['fire', 'cold', 'lightning', 'poison', 'acid', 'thunder', 'radiant', 'necrotic', 'force']) {
          if (!excl.has(t)) out.resist[t] = resistVal
        }
      }
      const p7 = paramsOf(actor, 'totem_eagle_sight')
      if (p7) out.moveBonus += numParam(p7, 'moveBonus', 1)
    },
    onTurnStart(combat, actor, rng, effects, host) {
      const p11 = paramsOf(actor, 'totem_wolf_pack')
      if (!p11) return
      if (boolParam(p11, 'whileRaging', true) && !hasStatus(actor, 'raging')) return
      const radius = numParam(p11, 'auraRadius', 2)
      const stId = strParam(p11, 'auraStatus', 'totem_wolf_aura')
      const turns = numParam(p11, 'auraTurns', 1)
      let count = 0
      for (const ally of activeAllies(combat, actor, host)) {
        if (ally.id === actor.id) continue
        if (distBetween(combat, actor, ally) <= radius) {
          host.inflict(ally, { id: stId, turns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
          count++
        }
      }
      if (count > 0) {
        effects.push({ type: 'note', target: actor.id, text: `【蒼狼獵群】激勵周圍 ${count} 名友軍獲得「狼靈獵群」` })
      }
    },
    onAllyDamaged(combat, watcher, ally, attacker, dmg, info, rng, effects, host) {
      if (!info.preIntercept || !info.incomingCtx || info.isAoe || dmg <= 0) return
      const p15 = paramsOf(watcher, 'totem_primal_guardian')
      if (!p15 || !host.isActive(watcher) || watcher.id === ally.id) return
      if (watcher.hp <= watcher.maxHp * numParam(p15, 'minSelfHpRatio', 0.2)) return
      if (distBetween(combat, watcher, ally) > numParam(p15, 'radius', 2)) return
      if (!canSubProc(watcher, 'totem_primal_guardian', numParam(p15, 'perTurn', 1))) return
      markSubProc(watcher, 'totem_primal_guardian')
      const shared = Math.max(1, Math.round(dmg * numParam(p15, 'shareRatio', 0.3)))
      info.incomingCtx.flatReduce += shared
      host.dealDamage(combat, rng, attacker, watcher, [{ amount: shared, type: 'force', weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: true,
        skipTriggers: true,
      })
      const stId = strParam(p15, 'allyGrantStatus', 'protected')
      host.inflict(ally, { id: stId, turns: numParam(p15, 'allyGrantTurns', 1), source: watcher.id }, effects, { combat, rng, source: watcher, skipTriggers: true })
      effects.push({ type: 'note', target: ally.id, text: `【荒野不屈巨靈】${watcher.name} 代為分擔 ${shared} 點傷害並賦予「守護」` })
    },
  },

  // --------------------------------------------------------------------------
  // 5. 聖騎士 · 奉獻之誓 (paladin_devotion)
  // --------------------------------------------------------------------------
  paladin_devotion: {
    onCombatStart(combat, actor, _rng, effects, host) {
      const p3 = paramsOf(actor, 'devo_radiant_aegis')
      if (!p3) return
      const raw = numParam(p3, 'startShieldFlat', 6) + actor.level * numParam(p3, 'startShieldPerLevel', 1)
      const capRatio = numParam(p3, 'shieldCapRatio', 0.35)
      const selfAdded = grantTempShield(actor, raw, { mode: 'max', capRatio })
      if (selfAdded > 0) effects.push({ type: 'note', target: actor.id, text: `【聖盾溢光】開戰獲得 ${selfAdded} 點聖誓護盾` })
      const allies = activeAllies(combat, actor, host).filter((u) => u.id !== actor.id)
      if (allies.length > 0) {
        allies.sort((a, b) => a.maxHp - b.maxHp)
        const frag = allies[0]!
        const allyAdded = grantTempShield(frag, raw, { mode: 'max', capRatio })
        if (allyAdded > 0) effects.push({ type: 'note', target: frag.id, text: `【聖盾溢光】為 ${frag.name} 賦予 ${allyAdded} 點聖誓護盾` })
      }
    },
    onStaticMods(_combat, actor, out) {
      const p7 = paramsOf(actor, 'devo_aura_of_devotion')
      if (!p7) return
      out.immuneStatuses.push(...strArrParam(p7, 'immuneStatuses', ['frightened', 'confused']))
      if (actor.tempHp > 0) {
        out.mods.dr = (out.mods.dr ?? 0) + numParam(p7, 'shieldedDrBonus', 1)
      }
    },
    onHeal(_combat, healer, target, _amount, _overflow, _isTriggered, rng, effects) {
      tryDevotionPurityCleanse(healer, target, rng, effects, '治療')
    },
    onShield(_combat, source, target, _amount, rng, effects) {
      tryDevotionPurityCleanse(source, target, rng, effects, '護盾')
    },
    onAllyDamaged(combat, watcher, ally, attacker, dmg, info, rng, effects, host) {
      if (!info.preIntercept || !info.incomingCtx || dmg <= 0) return
      const p15 = paramsOf(watcher, 'devo_holy_martyrdom')
      if (!p15 || !host.isActive(watcher) || watcher.id === ally.id) return
      if (distBetween(combat, watcher, ally) > numParam(p15, 'radius', 3)) return
      if (boolParam(p15, 'lethalOnly', true) && dmg < ally.hp + ally.tempHp) return
      if (!canSubProc(watcher, 'devo_holy_martyrdom', numParam(p15, 'perTurn', 1), numParam(p15, 'perCombat', 2))) return
      markSubProc(watcher, 'devo_holy_martyrdom')
      const shared = Math.max(1, Math.round(dmg * numParam(p15, 'shareRatio', 0.5)))
      info.incomingCtx.flatReduce += shared
      const shieldAmt = numParam(p15, 'emergencyShieldFlat', 10) + watcher.level * numParam(p15, 'emergencyShieldPerLevel', 1)
      const shieldAdded = grantTempShield(ally, shieldAmt, { mode: 'max', capRatio: 0.35 })
      host.dealDamage(combat, rng, attacker, watcher, [{ amount: shared, type: 'radiant', weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: true,
        skipTriggers: true,
      })
      effects.push({
        type: 'note',
        target: ally.id,
        text: `【聖光殉道】${watcher.name} 挺身代承 ${shared} 點致命傷，並賦予 ${ally.name} ${shieldAdded} 點緊急聖盾！`,
      })
    },
  },

  // --------------------------------------------------------------------------
  // 6. 聖騎士 · 復仇之誓 (paladin_vengeance)
  // --------------------------------------------------------------------------
  paladin_vengeance: {
    onBeforeAttack(_combat, actor, target, ctx) {
      const p3 = paramsOf(actor, 'veng_sworn_enmity')
      if (!p3) return
      const marks = strArrParam(p3, 'targetStatuses', ['vow_nemesis', 'hunter_mark', 'marked'])
      if (hasAnyStatus(target, marks)) {
        const hb = numParam(p3, 'hitBonus', 2)
        ctx.hitBonus += hb
        ctx.notes.push(`不共戴天 +${hb}`)
      }
    },
    onModifyCritThreshold(_combat, actor, target, ctx) {
      const p3 = paramsOf(actor, 'veng_sworn_enmity')
      if (!p3) return
      const marks = strArrParam(p3, 'targetStatuses', ['vow_nemesis', 'hunter_mark', 'marked'])
      if (hasAnyStatus(target, marks)) {
        const cb = numParam(p3, 'critBonus', 1)
        ctx.bonus += cb
        ctx.passiveBonus += cb
      }
    },
    onHit(_combat, actor, target, _info, _rng, effects) {
      const p7 = paramsOf(actor, 'veng_relentless_avenger')
      if (p7 && hasStatus(target, 'vow_nemesis') && canSubProc(actor, 'veng_move', numParam(p7, 'perTurn', 1))) {
        markSubProc(actor, 'veng_move')
        const mv = numParam(p7, 'moveBonusOnHit', 2)
        actor.moveLeft = (actor.moveLeft ?? 0) + mv
        effects.push({ type: 'note', target: actor.id, text: `【無情追擊】命中誓敵，本回合移動力 +${mv}` })
      }
    },
    onCrit(_combat, actor, _target, _info, _rng, effects) {
      const p11 = paramsOf(actor, 'veng_judgment_smite')
      if (!p11 || !boolParam(p11, 'recoverCircle1OnCrit', true)) return
      if ((actor.slotMax[0] ?? 0) <= (actor.slots[0] ?? 0)) return
      if (!canSubProc(actor, 'veng_slot', numParam(p11, 'perTurn', 1), numParam(p11, 'perCombat', 2))) return
      markSubProc(actor, 'veng_slot')
      actor.slots[0] = Math.min(actor.slotMax[0] ?? 0, (actor.slots[0] ?? 0) + 1)
      effects.push({ type: 'note', target: actor.id, text: '【審判至聖斬】暴擊回復 1 個 1 環法術位' })
    },
    onKill(combat, killer, victim, rng, effects, host) {
      const p7 = paramsOf(killer, 'veng_relentless_avenger')
      if (!p7 || !hasStatus(victim, 'vow_nemesis')) return
      if (!canSubProc(killer, 'veng_kill', numParam(p7, 'perTurn', 1))) return
      markSubProc(killer, 'veng_kill')
      const ap = grantBonusAp(killer, numParam(p7, 'apGainOnNemesisKill', 1), { source: 'passive' })
      let xferNote = ''
      if (boolParam(p7, 'transferNemesisOnKill', true)) {
        const foes = activeFoes(combat, killer, host).filter((f) => f.id !== victim.id)
        if (foes.length > 0) {
          foes.sort((a, b) => b.hp - a.hp)
          const next = foes[0]!
          host.inflict(next, { id: 'vow_nemesis', turns: 3, source: killer.id }, effects, { combat, rng, source: killer, skipTriggers: true })
          xferNote = `，誓敵標記轉移至 ${next.name}`
        }
      }
      effects.push({ type: 'note', target: killer.id, text: `【無情追擊】斬殺誓敵${ap > 0 ? ` +${ap} AP` : ''}${xferNote}` })
    },
    onDamaged(combat, victim, attacker, dmg, _info, rng, effects, host) {
      if (dmg > 0 && attacker) triggerVengeanceCounter(combat, victim, attacker, rng, effects, host)
    },
    onAllyDamaged(combat, watcher, _ally, attacker, dmg, info, rng, effects, host) {
      if (!info.preIntercept && dmg > 0 && attacker) triggerVengeanceCounter(combat, watcher, attacker, rng, effects, host)
    },
  },

  // --------------------------------------------------------------------------
  // 7. 遊俠 · 獵人 (ranger_hunter)
  // --------------------------------------------------------------------------
  ranger_hunter: {
    onTurnStart(_combat, actor) {
      // 清空上輪「同一敵人多次攻擊」計數
      const st = subState(actor)
      for (const k of Object.keys(st)) {
        if (k.startsWith('hunterHitBy_')) delete st[k]
      }
    },
    onBeforeAttack(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'hunter_multiattack_defense')
      if (p7 && boolParam(p7, 'ignoreHalfCover', true) && !isMeleeRange(actor, ctx.ability)) {
        ctx.ignoreHalfCover = true
      }
    },
    onIncomingDamage(_combat, attacker, target, ctx) {
      const p7 = paramsOf(target, 'hunter_multiattack_defense')
      if (!p7 || !attacker || attacker.side === target.side) return
      const st = subState(target)
      const count = Number(st[`hunterHitBy_${attacker.id}`] ?? 0)
      if (count >= 1) {
        const dr = numParam(p7, 'repeatAttackerDrBonus', 2)
        ctx.extraDr += dr
        ctx.notes.push(`多目標防禦 DR +${dr}`)
      }
    },
    onDamaged(_combat, victim, attacker, dmg) {
      if (dmg <= 0 || !attacker || attacker.side === victim.side) return
      if (!paramsOf(victim, 'hunter_multiattack_defense')) return
      const st = subState(victim)
      const key = `hunterHitBy_${attacker.id}`
      st[key] = Number(st[key] ?? 0) + 1
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      // Lv.3 巨人殺手
      const p3 = paramsOf(actor, 'hunter_colossus_slayer')
      if (p3 && host.isActive(target) && target.hp < target.maxHp && canSubProc(actor, 'hunter_colossus_slayer', numParam(p3, 'perTurn', 1))) {
        markSubProc(actor, 'hunter_colossus_slayer')
        const dice = actor.level >= 11 ? strParam(p3, 'lv11Dice', '1d8') : strParam(p3, 'injuredBonusDice', '1d6')
        const dType = strParam(p3, 'damageType', 'piercing')
        const dmg = rollBonus(host, rng, dice, dType, '巨人殺手')
        host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
          noFlank: true,
          skipTriggers: true,
        })
        effects.push({ type: 'note', target: target.id, text: `【巨人殺手】追擊受傷目標，額外 ${dice} 穿刺傷` })
      }
      // Lv.11 箭矢彈射
      const p11 = paramsOf(actor, 'hunter_ricochet_arrow')
      if (p11 && info.isRanged && !info.isAoe && canSubProc(actor, 'hunter_ricochet', numParam(p11, 'perTurn', 1))) {
        const radius = numParam(p11, 'ricochetRadius', 2)
        const others = activeFoes(combat, actor, host).filter((f) => f.id !== target.id && distBetween(combat, f, target) <= radius)
        if (others.length > 0) {
          markSubProc(actor, 'hunter_ricochet')
          const second = rng.pick(others)
          const dice = strParam(p11, 'ricochetDice', '1d8')
          const attrKey = strParam(p11, 'ricochetAttr', 'dex') as AttrId
          const dType = strParam(p11, 'damageType', 'piercing')
          const raw = Math.max(1, rollBonus(host, rng, dice, dType, '箭矢彈射') + mod(actor.attrs[attrKey]))
          host.dealDamage(combat, rng, actor, second, [{ amount: raw, type: dType, weapon: false }], effects, {
            noFlank: true,
            skipTriggers: true,
          })
          effects.push({ type: 'note', target: second.id, text: `【箭矢彈射】副箭彈射命中 ${second.name}！` })
        }
      }
    },
    onCrit(combat, actor, target, _info, rng, effects, host) {
      const p15 = paramsOf(actor, 'hunter_perfect_hunt')
      if (!p15 || !canSubProc(actor, 'hunter_perfect_hunt', numParam(p15, 'perTurn', 1))) return
      if (!hasAnyStatus(target, ['hunter_mark', 'marked'])) return
      markSubProc(actor, 'hunter_perfect_hunt')
      if (boolParam(p15, 'refreshMarkOnCrit', true) && host.isActive(target)) {
        host.inflict(target, { id: 'hunter_mark', turns: 2, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
      }
      const ap = grantBonusAp(actor, numParam(p15, 'critApGain', 1), { source: 'passive' })
      effects.push({ type: 'note', target: actor.id, text: `【完美狩獵】標記暴擊刷新獵人標記${ap > 0 ? `並 +${ap} AP` : ''}` })
    },
  },

  // --------------------------------------------------------------------------
  // 8. 遊俠 · 幽域追蹤者 (ranger_gloom_stalker)
  // --------------------------------------------------------------------------
  ranger_gloom_stalker: {
    onStaticMods(combat, actor, out) {
      const p3 = paramsOf(actor, 'gloom_dread_ambusher')
      if (p3 && combat && combat.round === 1) {
        out.moveBonus += numParam(p3, 'round1MoveBonus', 2)
      }
    },
    onTurnStart(combat, actor, _rng, effects) {
      const p3 = paramsOf(actor, 'gloom_dread_ambusher')
      if (p3 && combat.round === 1 && canSubProc(actor, 'gloom_r1_ap', 1, numParam(p3, 'perCombat', 1))) {
        markSubProc(actor, 'gloom_r1_ap')
        const ap = grantBonusAp(actor, numParam(p3, 'round1ApGain', 1), { source: 'passive', allowOverMax: 1 })
        if (ap > 0) effects.push({ type: 'note', target: actor.id, text: `【幽域伏擊者】首輪突襲：移動 +${numParam(p3, 'round1MoveBonus', 2)}、+${ap} AP` })
      }
    },
    onHit(combat, actor, target, _info, rng, effects, host) {
      const p3 = paramsOf(actor, 'gloom_dread_ambusher')
      if (!p3 || combat.round !== 1 || !host.isActive(target)) return
      if (!canSubProc(actor, 'gloom_r1_hit', 1, numParam(p3, 'perCombat', 1))) return
      markSubProc(actor, 'gloom_r1_hit')
      const dice = strParam(p3, 'round1BonusDice', '1d8')
      const dType = strParam(p3, 'round1DamageType', 'necrotic')
      const dmg = rollBonus(host, rng, dice, dType, '幽域伏擊')
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      const markTurns = numParam(p3, 'applyMarkTurns', 2)
      if (host.isActive(target)) {
        host.inflict(target, { id: 'hunter_mark', turns: markTurns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
      }
      effects.push({ type: 'note', target: target.id, text: `【幽域伏擊者】首輪奇襲追傷 ${dice} 暗影傷並標記` })
    },
    onTurnEnd(combat, actor, rng, effects, host) {
      const p7 = paramsOf(actor, 'gloom_iron_mind')
      if (!p7 || !host.isActive(actor)) return
      const radius = numParam(p7, 'noAdjacentRadius', 1)
      const hasAdj = activeFoes(combat, actor, host).some((f) => distBetween(combat, actor, f) <= radius)
      if (hasAdj) return
      if (!canSubProc(actor, 'gloom_end_hide', 1, numParam(p7, 'perCombat', 3))) return
      markSubProc(actor, 'gloom_end_hide')
      host.inflict(actor, { id: strParam(p7, 'grantStatus', 'hidden'), turns: numParam(p7, 'grantTurns', 1), source: actor.id }, effects, {
        combat, rng, source: actor, skipTriggers: true,
      })
      effects.push({ type: 'note', target: actor.id, text: '【鋼鐵心智】周圍無敵，融入暗影獲得 1 回合「隱匿」' })
    },
    onMiss(combat, actor, target, _info, rng, effects, host) {
      const p11 = paramsOf(actor, 'gloom_stalkers_flurry')
      if (!p11 || !host.isActive(actor) || !host.isActive(target)) return
      if (!canSubProc(actor, 'gloom_flurry', numParam(p11, 'perTurn', 1))) return
      markSubProc(actor, 'gloom_flurry')
      const mult = numParam(p11, 'followUpMult', 0.85)
      if (host.freeFollowUpAttack) {
        effects.push({ type: 'note', target: actor.id, text: '【潛行者追擊】失手立刻補射一次跟進攻擊！' })
        host.freeFollowUpAttack(combat, rng, actor, target, mult, effects)
      }
    },
    onIncomingDamage(_combat, attacker, target, ctx) {
      const p15 = paramsOf(target, 'gloom_shadowy_dodge')
      if (!p15 || ctx.isDot || !attacker || attacker.side === target.side) return
      if (!canSubProc(target, 'gloom_dodge', numParam(p15, 'perTurn', 1))) return
      markSubProc(target, 'gloom_dodge')
      const red = numParam(p15, 'damageReduceRatio', 0.25)
      ctx.mult *= Math.max(0.25, 1 - red)
      ctx.notes.push(`幽影閃避 -${Math.round(red * 100)}%`)
      subState(target).gloomRetreatPending = true
    },
    onDamaged(combat, victim, attacker, _dmg, _info, _rng, effects, host) {
      const st = subState(victim)
      if (!st.gloomRetreatPending) return
      st.gloomRetreatPending = false
      const p15 = paramsOf(victim, 'gloom_shadowy_dodge')
      if (!p15 || !attacker || !host.isActive(victim)) return
      if (host.retreatSelf) {
        host.retreatSelf(combat, victim, attacker, numParam(p15, 'retreatDist', 1), effects)
      }
    },
  },

  // --------------------------------------------------------------------------
  // 9. 遊蕩者 · 刺客 (rogue_assassin)
  // --------------------------------------------------------------------------
  rogue_assassin: {
    onBeforeAttack(combat, actor, target, ctx) {
      const p3 = paramsOf(actor, 'assn_assassinate')
      if (!p3) return
      const notActed = !!combat && !(combat.actedThisRound ?? []).includes(target.id)
      const stealth = hasAnyStatus(actor, ['hidden', 'invisible'])
      if (boolParam(p3, 'advVsUnactedOrHidden', true) && (notActed || stealth)) {
        ctx.adv += 1
        ctx.notes.push('先手暗殺・優勢')
      }
      if (
        boolParam(p3, 'round1ForceCritVsUnacted', true)
        && combat?.round === 1
        && notActed
        && canSubProc(actor, 'assn_r1_crit', 1, numParam(p3, 'perCombat', 1))
      ) {
        markSubProc(actor, 'assn_r1_crit')
        ctx.forceCrit = true
        ctx.notes.push('先手暗殺・首輪必暴')
      }
    },
    onBeforeDamage(combat, actor, target, ctx, rng, effects, host) {
      const p15 = paramsOf(actor, 'assn_death_strike')
      if (!p15 || !ctx.crit) return
      const highHp = target.hp / Math.max(1, target.maxHp) >= numParam(p15, 'minTargetHpRatio', 0.8)
      const notActed = boolParam(p15, 'orUnacted', true) && !(combat.actedThisRound ?? []).includes(target.id)
      if (!highHp && !notActed) return
      if (!canSubProc(actor, 'assn_death_strike', 1, numParam(p15, 'perCombat', 1))) return
      markSubProc(actor, 'assn_death_strike')
      const dc = 8 + actor.prof + mod(actor.attrs.dex)
      const saveAttr = strParam(p15, 'saveAttr', 'str') as AttrId
      const saved = host.savingThrow ? host.savingThrow(rng, target, saveAttr, dc, combat, effects).success : false
      if (!saved) {
        ctx.extraOffense += numParam(p15, 'offenseBonus', 0.15)
        subState(actor).assnDeathStrikePending = true
        ctx.notes.push('死亡一擊 +15%')
      } else {
        effects.push({ type: 'note', target: target.id, text: '【死亡一擊】目標力量豁免成功，避開致命要害' })
      }
    },
    onHit(combat, actor, target, _info, rng, effects, host) {
      // Lv.15 死亡一擊追傷 2d8
      const st = subState(actor)
      if (st.assnDeathStrikePending) {
        st.assnDeathStrikePending = false
        const p15 = paramsOf(actor, 'assn_death_strike')
        if (p15 && host.isActive(target)) {
          const dice = strParam(p15, 'bonusDice', '2d8')
          const dType = strParam(p15, 'damageType', 'piercing')
          const dmg = rollBonus(host, rng, dice, dType, '死亡一擊')
          host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
            noFlank: true,
            skipTriggers: true,
          })
          effects.push({ type: 'note', target: target.id, text: `【死亡一擊】致命穿心追傷 ${dice} 穿刺傷！` })
        }
      }
      // Lv.7 致命淬毒
      const p7 = paramsOf(actor, 'assn_deadly_venom')
      if (p7 && host.isActive(target) && canSubProc(actor, 'assn_venom', numParam(p7, 'perTurn', 1))) {
        const reqs = strArrParam(p7, 'requireStatuses', ['bleeding', 'poisoned'])
        if (hasAnyStatus(target, reqs)) {
          markSubProc(actor, 'assn_venom')
          const dice = strParam(p7, 'bonusDice', '1d8')
          const dType = strParam(p7, 'damageType', 'poison')
          const dmg = rollBonus(host, rng, dice, dType, '致命淬毒')
          host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
            noFlank: true,
            ignorePhysicalDr: boolParam(p7, 'ignorePhysicalDr', true),
            skipTriggers: true,
          })
          effects.push({ type: 'note', target: target.id, text: `【致命淬毒】引毒發作，追加 ${dice} 毒素傷害` })
        }
      }
    },
    onKill(combat, killer, _victim, rng, effects, host) {
      const p11 = paramsOf(killer, 'assn_vanish_in_blood')
      if (!p11 || !canSubProc(killer, 'assn_vanish', numParam(p11, 'perTurn', 1))) return
      markSubProc(killer, 'assn_vanish')
      host.inflict(killer, { id: strParam(p11, 'grantStatus', 'hidden'), turns: numParam(p11, 'grantTurns', 1), source: killer.id }, effects, {
        combat, rng, source: killer, skipTriggers: true,
      })
      const mv = numParam(p11, 'moveBonus', 2)
      killer.moveLeft = (killer.moveLeft ?? 0) + mv
      const ap = grantBonusAp(killer, numParam(p11, 'apGain', 1), { source: 'passive' })
      effects.push({ type: 'note', target: killer.id, text: `【影逝無痕】擊殺隱匿、移動 +${mv}${ap > 0 ? `、+${ap} AP` : ''}` })
    },
  },

  // --------------------------------------------------------------------------
  // 10. 遊蕩者 · 瀟灑劍客 (rogue_swashbuckler)
  // --------------------------------------------------------------------------
  rogue_swashbuckler: {
    onStaticMods(combat, actor, out) {
      const p3 = paramsOf(actor, 'swash_fancy_footwork')
      if (p3 && boolParam(p3, 'initAddChaMod', true)) {
        // staticMods.initiative 已加 2；若魅力修正高於 2，補齊差額
        const extraInit = Math.max(0, mod(actor.attrs.cha) - 2)
        if (extraInit > 0) out.mods.initiative = (out.mods.initiative ?? 0) + extraInit
      }
      const p7 = paramsOf(actor, 'swash_panache')
      if (p7 && combat) {
        const adjFoes = activeFoes(combat, actor).filter((f) => distBetween(combat, actor, f) <= 1)
        if (adjFoes.length === 1) {
          out.mods.evade = (out.mods.evade ?? 0) + numParam(p7, 'duelEvadeBonus', 2)
        }
      }
    },
    onBeforeAttack(_combat, actor, _target, ctx) {
      const p3 = paramsOf(actor, 'swash_fancy_footwork')
      if (!p3 || !isMeleeRange(actor, ctx.ability)) return
      if (boolParam(p3, 'disengageOnMelee', true)) {
        actor.disengaged = true
      }
    },
    onModifyCritThreshold(combat, actor, target, ctx) {
      const p3 = paramsOf(actor, 'swash_fancy_footwork')
      if (!p3 || !boolParam(p3, 'soloDuelCountsAsFlank', true) || ctx.rogueSituational) return
      if (isSoloDuelTarget(combat, actor, target)) {
        // 孤立 1v1 視同夾擊，觸發遊蕩者額外 -2 暴擊閾值
        ctx.bonus += 2
        ctx.passiveBonus += 2
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p3 = paramsOf(actor, 'swash_fancy_footwork')
      if (!p3 || !info.isMelee) return
      if (boolParam(p3, 'disengageOnMelee', true)) actor.disengaged = true
      if (canSubProc(actor, 'swash_footwork_mv', numParam(p3, 'perTurn', 1))) {
        markSubProc(actor, 'swash_footwork_mv')
        const mv = numParam(p3, 'meleeMoveBonus', 1)
        if (mv > 0) actor.moveLeft = (actor.moveLeft ?? 0) + mv
      }
      if (host.isActive(target) && isSoloDuelTarget(combat, actor, target) && canSubProc(actor, 'swash_solo_duel', numParam(p3, 'perTurn', 1))) {
        markSubProc(actor, 'swash_solo_duel')
        const dice = actor.level >= 11
          ? strParam(p3, 'soloDuelLv11Dice', '2d6')
          : strParam(p3, 'soloDuelBonusDice', '1d6')
        const dType = actor.weapon.type
        const dmg = rollBonus(host, rng, dice, dType, '孤傲決鬥')
        host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
          noFlank: true,
          skipTriggers: true,
        })
        effects.push({ type: 'note', target: target.id, text: `【輕快步法】1v1 單挑視同夾擊，追加 ${dice} 傷害` })
      }
    },
    onCrit(combat, actor, target, _info, rng, effects, host) {
      const p7 = paramsOf(actor, 'swash_panache')
      if (!p7 || !host.isActive(target) || !canSubProc(actor, 'swash_panache', numParam(p7, 'perTurn', 1))) return
      markSubProc(actor, 'swash_panache')
      host.inflict(target, { id: strParam(p7, 'critApplyStatus', 'hindered'), turns: numParam(p7, 'critApplyTurns', 1), source: actor.id }, effects, {
        combat, rng, source: actor, skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: '【決鬥迷魅】暴擊擾亂目標，附加「妨礙」' })
    },
    onTargetMissed(combat, defender, attacker, info, rng, effects, host) {
      const p11 = paramsOf(defender, 'swash_elegant_riposte')
      if (!p11 || !info.isMelee || !host.isActive(defender) || !host.isActive(attacker)) return
      if (distBetween(combat, defender, attacker) > numParam(p11, 'maxRange', 1)) return
      if (!canSubProc(defender, 'swash_riposte', numParam(p11, 'perTurn', 1))) return
      markSubProc(defender, 'swash_riposte')
      const dice = strParam(p11, 'counterDice', '1d8')
      const attrKey = strParam(p11, 'counterAttr', 'dex') as AttrId
      const dType = strParam(p11, 'damageType', 'piercing')
      const raw = Math.max(1, rollBonus(host, rng, dice, dType, '優雅反擊') + mod(defender.attrs[attrKey]))
      host.dealDamage(combat, rng, defender, attacker, [{ amount: raw, type: dType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: attacker.id, text: `【優雅反擊】${defender.name} 閃避後順勢刺劍反挑！` })
    },
    onRollFailed(_combat, actor, ctx) {
      const p15 = paramsOf(actor, 'swash_master_duelist')
      if (!p15 || ctx.kind !== 'attack' || ctx.natural === 1) return
      if (boolParam(p15, 'meleeOnly', true) && !ctx.isMelee) return
      if (!canSubProc(actor, 'swash_duelist', numParam(p15, 'perTurn', 1), numParam(p15, 'perCombat', 2))) return
      markSubProc(actor, 'swash_duelist')
      ctx.rerollWithAdv = boolParam(p15, 'rerollWithAdv', true)
      ctx.notes.push('絕世決鬥者・優勢重骰')
    },
  },

  // --------------------------------------------------------------------------
  // 11. 武僧 · 散打宗 (monk_open_hand)
  // --------------------------------------------------------------------------
  monk_open_hand: {
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p11 = paramsOf(actor, 'oh_tranquil_penetration')
      if (!p11 || !ctx.isMelee) return
      if ((actor.passiveState?.flowStacks ?? 0) >= numParam(p11, 'ignoreDrAtFlow', 4)) {
        ctx.ignorePhysicalDr = true
        ctx.notes.push('寧靜破甲・無視物理 DR')
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p3 = paramsOf(actor, 'oh_open_hand_technique')
      if (!p3 || !info.qiPursuitTriggered || !host.isActive(target)) return
      if (!canSubProc(actor, 'oh_open_hand_technique', numParam(p3, 'perTurn', 1))) return
      markSubProc(actor, 'oh_open_hand_technique')
      const dice = strParam(p3, 'bonusDice', '1d4')
      const dType = strParam(p3, 'damageType', 'bludgeoning')
      const dmg = rollBonus(host, rng, dice, dType, '散打勁道')
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: true,
        skipTriggers: true,
      })
      const dcAttr = strParam(p3, 'dcAttr', 'fai') as AttrId
      const saveAttr = strParam(p3, 'saveAttr', 'str') as AttrId
      const dc = 8 + actor.prof + mod(actor.attrs[dcAttr])
      const saved = host.savingThrow ? host.savingThrow(rng, target, saveAttr, dc, combat, effects).success : false
      if (!saved && host.isActive(target)) {
        const applied = host.inflict(target, { id: strParam(p3, 'applyStatus', 'prone'), turns: numParam(p3, 'applyTurns', 1), source: actor.id }, effects, {
          combat, rng, source: actor, skipTriggers: true,
        })
        if (!applied && host.pushTarget) {
          host.pushTarget(combat, actor, target, numParam(p3, 'knockbackDist', 1), effects, rng)
        }
      }
    },
    onDamaged(combat, victim, _attacker, dmg, _info, rng, effects, host) {
      const p7 = paramsOf(victim, 'oh_wholeness_of_body')
      if (!p7 || dmg <= 0 || !host.isActive(victim)) return
      if (victim.hp / Math.max(1, victim.maxHp) >= numParam(p7, 'triggerBelowRatio', 0.5)) return
      if (!canSubProc(victim, 'oh_wholeness', 1, numParam(p7, 'perCombat', 1))) return
      markSubProc(victim, 'oh_wholeness')
      const healAmt = host.rollDice(rng, strParam(p7, 'healDice', '2d8'), 1) + (boolParam(p7, 'healAddLevel', true) ? victim.level : 0)
      host.heal(combat, rng, victim, victim, healAmt, effects, { isTriggered: true })
      const cleanable = victim.statuses.filter((s) => statusDef(s.id).kind === 'debuff' && !statusDef(s.id).no_cleanse)
      let cleanseNote = ''
      if (cleanable.length > 0 && numParam(p7, 'cleanseCount', 1) > 0) {
        const picked = rng.pick(cleanable)
        victim.statuses = victim.statuses.filter((s) => s !== picked)
        effects.push({ type: 'status_remove', target: victim.id, status: statusDef(picked.id).name })
        cleanseNote = `並淨化「${statusDef(picked.id).name}」`
      }
      effects.push({ type: 'note', target: victim.id, text: `【身軀合一】運氣回春回復 ${healAmt} HP${cleanseNote}` })
    },
    onCrit(combat, actor, target, _info, rng, effects, host) {
      const p15 = paramsOf(actor, 'oh_quivering_palm')
      if (!p15 || (actor.passiveState?.flowStacks ?? 0) < numParam(p15, 'minFlow', 3)) return
      if (!canSubProc(actor, 'oh_quivering_palm', numParam(p15, 'perTurn', 1))) return
      markSubProc(actor, 'oh_quivering_palm')
      const turns = numParam(p15, 'applyTurns', 1)
      if (host.isActive(target)) {
        for (const stId of strArrParam(p15, 'applyStatuses', ['concussed', 'exposed'])) {
          host.inflict(target, { id: stId, turns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
        }
      }
      const ap = grantBonusAp(actor, numParam(p15, 'apGain', 1), { source: 'passive' })
      effects.push({ type: 'note', target: actor.id, text: `【震脈絕掌】高流勢暴擊震盪破綻${ap > 0 ? `並 +${ap} AP` : ''}` })
    },
  },

  // --------------------------------------------------------------------------
  // 12. 武僧 · 暗影宗 (monk_shadow)
  // --------------------------------------------------------------------------
  monk_shadow: {
    onStaticMods(_combat, actor, out) {
      const p3 = paramsOf(actor, 'shad_shadow_arts')
      if (p3) out.moveBonus += numParam(p3, 'moveBonus', 1)
    },
    onTurnStart(_combat, actor) {
      subState(actor).shadowAmbushReady = false
      subState(actor).shadowStealthSnapshot = false
    },
    onBeforeAttack(_combat, actor, _target, ctx) {
      const p3 = paramsOf(actor, 'shad_shadow_arts')
      if (!p3) return
      const stealthList = strArrParam(p3, 'stealthStatuses', ['hidden', 'blur', 'invisible'])
      if (hasAnyStatus(actor, stealthList)) {
        subState(actor).shadowStealthSnapshot = true
        if (boolParam(p3, 'advWhenStealth', true)) {
          ctx.adv += 1
          ctx.notes.push('暗影秘藝・優勢')
        }
      } else {
        subState(actor).shadowStealthSnapshot = false
      }
    },
    onModifyCritThreshold(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'shad_shadow_ambush')
      if (!p7 || !subState(actor).shadowAmbushReady || !isMeleeRange(actor, ctx.ability)) return
      const cb = numParam(p7, 'critBonusAfterMove', 2)
      ctx.bonus += cb
      ctx.passiveBonus += cb
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'shad_shadow_ambush')
      if (!p7 || !subState(actor).shadowAmbushReady || !ctx.isMelee) return
      const minFlank = strParam(p7, 'minFlankAfterMove', 'side') as FlankKind
      ctx.minFlank = minFlank
      subState(actor).shadowAmbushReady = false
      ctx.notes.push('影步切背・側襲')
    },
    onHit(combat, actor, target, _info, rng, effects, host) {
      const p3 = paramsOf(actor, 'shad_shadow_arts')
      if (!p3 || !host.isActive(target)) return
      const stealthList = strArrParam(p3, 'stealthStatuses', ['hidden', 'blur', 'invisible'])
      const wasStealth = Boolean(subState(actor).shadowStealthSnapshot) || hasAnyStatus(actor, stealthList)
      if (!wasStealth || !canSubProc(actor, 'shad_shadow_arts', numParam(p3, 'perTurn', 1))) return
      markSubProc(actor, 'shad_shadow_arts')
      subState(actor).shadowStealthSnapshot = false
      const dice = strParam(p3, 'bonusDice', '1d6')
      const dType = strParam(p3, 'damageType', 'necrotic')
      const dmg = rollBonus(host, rng, dice, dType, '暗影秘藝')
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: `【暗影秘藝】潛影突襲追加 ${dice} 暗影傷` })
    },
    onActionComplete(_combat, actor, ability, _rng, effects) {
      const p7 = paramsOf(actor, 'shad_shadow_ambush')
      if (!p7 || !ability.move) return
      if (!['teleport', 'leap', 'charge', 'retreat'].includes(ability.move.kind)) return
      if (!canSubProc(actor, 'shad_ambush_arm', numParam(p7, 'perTurn', 1))) return
      markSubProc(actor, 'shad_ambush_arm')
      subState(actor).shadowAmbushReady = true
      effects.push({ type: 'note', target: actor.id, text: '【影步切背】下次近戰暴擊閾值 -2 且至少視同側襲' })
    },
    onKill(combat, killer, _victim, rng, effects, host) {
      triggerShadowCloak(combat, killer, rng, effects, host)
    },
    onApplyStatus(combat, source, target, statusId, _ability, rng, effects, host) {
      if (target.side === source.side) return
      const p11 = paramsOf(source, 'shad_cloak_of_shadows')
      if (!p11) return
      const triggers = strArrParam(p11, 'triggerStatuses', ['silenced', 'blinded'])
      if (triggers.includes(statusId)) {
        triggerShadowCloak(combat, source, rng, effects, host)
      }
    },
    onAllyDamaged(combat, watcher, _ally, attacker, dmg, info, rng, effects, host) {
      if (info.preIntercept || dmg <= 0 || !attacker || attacker.side === watcher.side) return
      const p15 = paramsOf(watcher, 'shad_opportunist')
      if (!p15 || !host.isActive(watcher) || !host.isActive(attacker)) return
      if (distBetween(combat, watcher, attacker) > numParam(p15, 'maxRange', 2)) return
      if (!canSubProc(watcher, 'shad_opportunist', numParam(p15, 'perTurn', 1))) return
      markSubProc(watcher, 'shad_opportunist')
      const dice = strParam(p15, 'counterDice', '1d8')
      const attrKey = strParam(p15, 'counterAttr', 'dex') as AttrId
      const dType = strParam(p15, 'damageType', 'necrotic')
      const raw = Math.max(1, rollBonus(host, rng, dice, dType, '暗影投機手') + mod(watcher.attrs[attrKey]))
      host.dealDamage(combat, rng, watcher, attacker, [{ amount: raw, type: dType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: attacker.id, text: `【暗影投機手】${watcher.name} 瞬閃暗影補擊！` })
    },
  },

  // --------------------------------------------------------------------------
  // 13. 吟遊詩人 · 逸聞學院 (bard_lore)
  // --------------------------------------------------------------------------
  bard_lore: {
    onCombatStart(_combat, actor, _rng, effects) {
      const p3 = paramsOf(actor, 'lore_cutting_words')
      if (!p3) return
      const ps = ensurePs(actor)
      const maxNotes = numParam(p3, 'maxNotes', 4)
      const extra = numParam(p3, 'extraStartNotes', 1)
      ps.fateNotes = Math.min(maxNotes, (ps.fateNotes ?? 0) + extra)
      effects.push({ type: 'note', target: actor.id, text: `【犀利削語】額外譜出 ${extra} 枚命運音符（${ps.fateNotes}/${maxNotes}）` })
    },
    onStaticMods(_combat, actor, out) {
      const p7 = paramsOf(actor, 'lore_erudite_casting')
      if (p7) out.spellDcBonus += numParam(p7, 'spellDcBonus', 1)
    },
    onTurnStart(_combat, actor, _rng, effects) {
      const p15 = paramsOf(actor, 'lore_peerless_skill')
      if (!p15) return
      const ps = ensurePs(actor)
      const minNotes = numParam(p15, 'minNotesOnTurnStart', 1)
      if ((ps.fateNotes ?? 0) < minNotes) {
        ps.fateNotes = minNotes
        effects.push({ type: 'note', target: actor.id, text: `【無雙技藝】音符自動補譜至 ${minNotes} 枚` })
      }
    },
    onAllyDamaged(_combat, watcher, ally, _attacker, dmg, info, rng, effects, host) {
      if (!info.preIntercept || !info.incomingCtx || info.isAoe || dmg <= 0 || watcher.id === ally.id) return
      const p3 = paramsOf(watcher, 'lore_cutting_words')
      if (!p3 || !host.isActive(watcher)) return
      const ps = ensurePs(watcher)
      if ((ps.fateNotes ?? 0) <= 0) return
      if (!canSubProc(watcher, 'lore_cutting_words', numParam(p3, 'perTurn', 1))) return
      markSubProc(watcher, 'lore_cutting_words')
      ps.fateNotes = Math.max(0, (ps.fateNotes ?? 1) - 1)
      const dice = watcher.level >= 11 ? strParam(p3, 'lv11Dice', '1d10') : strParam(p3, 'reduceDice', '1d8')
      const attrKey = strParam(p3, 'reduceAttr', 'cha') as AttrId
      const reduced = Math.max(1, host.rollDice(rng, dice, 1) + Math.max(0, mod(watcher.attrs[attrKey])))
      info.incomingCtx.flatReduce += reduced
      effects.push({ type: 'note', target: ally.id, text: `【犀利削語】${watcher.name} 耗 1 音符削弱敵擊，減傷 ${reduced} 點` })
    },
    onCastSpell(_combat, caster, ability, circle, _info, rng, effects) {
      const p7 = paramsOf(caster, 'lore_erudite_casting')
      if (!p7 || ability.type !== 'spell' || circle < 1) return
      if (!canSubProc(caster, 'lore_erudite', numParam(p7, 'perTurn', 1))) return
      const maxNotes = bardMaxNotes(caster)
      const ps = ensurePs(caster)
      if ((ps.fateNotes ?? 0) >= maxNotes) return
      if (rng.chance(numParam(p7, 'noteRecoverChance', 0.5))) {
        markSubProc(caster, 'lore_erudite')
        ps.fateNotes = Math.min(maxNotes, (ps.fateNotes ?? 0) + 1)
        effects.push({ type: 'note', target: caster.id, text: `【博學施法】施法靈感迸發，回復 1 枚命運音符（${ps.fateNotes}/${maxNotes}）` })
      }
    },
    onRollFailed(_combat, actor, ctx, rng, effects, host) {
      const p15 = paramsOf(actor, 'lore_peerless_skill')
      if (!p15 || ctx.natural === 1) return
      if (!canSubProc(actor, 'lore_peerless_skill', 1, numParam(p15, 'perCombat', 2))) return
      markSubProc(actor, 'lore_peerless_skill')
      const bonus = host.rollDice(rng, strParam(p15, 'selfRescueDice', '1d8'), 1)
      ctx.bonusAdded += bonus
      ctx.notes.push(`無雙技藝 +${bonus}`)
      effects.push({ type: 'note', target: actor.id, text: `【無雙技藝】免耗音符追加 +${bonus} 檢定補正！` })
    },
  },

  // --------------------------------------------------------------------------
  // 14. 吟遊詩人 · 劍舞學院 (bard_swords)
  // --------------------------------------------------------------------------
  bard_swords: {
    onTurnStart(_combat, actor) {
      subState(actor).swordsLastKind = ''
      subState(actor).swordsWeaveReady = false
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'swords_tempo_weave')
      if (!p7) return
      const st = subState(actor)
      const curKind = ctx.ability && (ctx.ability.type === 'spell' || ctx.ability.type === 'cantrip') ? 'spell' : (ctx.isMelee ? 'melee' : '')
      if (!curKind) return
      const prev = String(st.swordsLastKind ?? '')
      if (prev && prev !== curKind && canSubProc(actor, 'swords_tempo_weave', numParam(p7, 'perTurn', 1))) {
        markSubProc(actor, 'swords_tempo_weave')
        ctx.extraOffense += numParam(p7, 'weaveOffenseBonus', 0.15)
        ctx.notes.push('節拍連擊 +15%')
        const ps = ensurePs(actor)
        const maxN = bardMaxNotes(actor)
        const gain = numParam(p7, 'weaveNoteGain', 1)
        if ((ps.fateNotes ?? 0) < maxN) {
          ps.fateNotes = Math.min(maxN, (ps.fateNotes ?? 0) + gain)
        }
      }
      st.swordsLastKind = curKind
    },
    onCastSpell(_combat, caster, ability) {
      if (ability.type === 'spell' || ability.type === 'cantrip') {
        subState(caster).swordsLastKind = 'spell'
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      if (!info.isMelee) return
      const st = subState(actor)
      if (!st.swordsLastKind) st.swordsLastKind = 'melee'
      // Lv.3 決鬥劍舞
      const p3 = paramsOf(actor, 'swords_blade_flourish')
      if (p3 && canSubProc(actor, 'swords_flourish', numParam(p3, 'perTurn', 1))) {
        markSubProc(actor, 'swords_flourish')
        const mv = numParam(p3, 'moveBonusOnMeleeHit', 1)
        if (mv > 0) actor.moveLeft = (actor.moveLeft ?? 0) + mv
        host.inflict(actor, { id: strParam(p3, 'grantStatus', 'blade_flourish'), turns: numParam(p3, 'grantTurns', 1), source: actor.id }, effects, {
          combat, rng, source: actor, skipTriggers: true,
        })
        effects.push({ type: 'note', target: actor.id, text: `【決鬥劍舞】移動 +${mv} 並進入「劍舞華步」` })
      }
      // Lv.11 華彩耗音 & Lv.15 大師劍舞
      const p11 = paramsOf(actor, 'swords_note_blade')
      const p15 = paramsOf(actor, 'swords_master_flourish')
      if ((p11 || p15) && host.isActive(target) && canSubProc(actor, 'swords_note_blade', numParam(p11 ?? p15, 'perTurn', 1))) {
        const ps = ensurePs(actor)
        const hasNote = (ps.fateNotes ?? 0) > 0
        if (hasNote || p15) {
          markSubProc(actor, 'swords_note_blade')
          let dice: string
          let label: string
          if (hasNote) {
            ps.fateNotes = Math.max(0, (ps.fateNotes ?? 1) - 1)
            dice = p15 ? strParam(p15, 'noteFlourishDice', '1d10') : strParam(p11, 'spendNoteDice', '1d8')
            label = p15 ? '大師劍舞（耗音）' : '華彩耗音'
          } else {
            dice = strParam(p15, 'freeFlourishDice', '1d6')
            label = '大師劍舞'
          }
          const dType = strParam(p11 ?? p15, 'damageType', 'psychic')
          const dmg = rollBonus(host, rng, dice, dType, label)
          host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
            noFlank: true,
            skipTriggers: true,
          })
          effects.push({ type: 'note', target: target.id, text: `【${label}】心靈劍氣追加 ${dice} 傷害` })
        }
      }
    },
    onCrit(_combat, actor, _target, info, _rng, effects) {
      const p11 = paramsOf(actor, 'swords_note_blade')
      if (!p11 || !info.isMelee || !canSubProc(actor, 'swords_crit_ap', numParam(p11, 'perTurn', 1))) return
      markSubProc(actor, 'swords_crit_ap')
      const ap = grantBonusAp(actor, numParam(p11, 'critApGain', 1), { source: 'passive' })
      if (ap > 0) effects.push({ type: 'note', target: actor.id, text: `【華彩耗音】近戰暴擊回復 +${ap} AP` })
    },
  },

  // --------------------------------------------------------------------------
  // 15. 牧師 · 生命領域 (cleric_life)
  // --------------------------------------------------------------------------
  cleric_life: {
    onHealModify(_combat, actor, _target, ctx) {
      const p3 = paramsOf(actor, 'life_disciple')
      if (p3) {
        const extra = numParam(p3, 'flatBonus', 2) + (boolParam(p3, 'addCircleOrLevelDiv3', true) ? (ctx.circle ?? Math.floor(actor.level / 3)) : 0)
        ctx.flatBonus += extra
        ctx.notes.push(`生命門徒 +${extra}`)
      }
      const p15 = paramsOf(actor, 'life_supreme_healing')
      if (p15 && boolParam(p15, 'maximizeHealDice', true)) {
        if (ctx.maximizeDice) {
          ctx.notes.push('至高療癒・滿骰')
        } else if (canSubProc(actor, 'life_supreme_healing', numParam(p15, 'perTurn', 1))) {
          markSubProc(actor, 'life_supreme_healing')
          ctx.maximizeDice = true
          ctx.notes.push('至高療癒・滿骰')
        }
      }
    },
    onHit(combat, actor, target, _info, rng, effects, host) {
      const p7 = paramsOf(actor, 'life_blessed_healer')
      if (!p7 || !host.isActive(target) || target.side === actor.side) return
      if (!canSubProc(actor, 'life_blessed_smite', numParam(p7, 'radiantHitPerTurn', 1))) return
      markSubProc(actor, 'life_blessed_smite')
      const bonus = Math.max(1, mod(actor.attrs.fai))
      host.dealDamage(combat, rng, actor, target, [{ amount: bonus, type: 'radiant', weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: `【受祝醫者】聖輝懲戒追加 ${bonus} 點神聖傷害` })
    },
    onHeal(combat, healer, target, _amount, overflow, isTriggered, rng, effects, host) {
      // Lv.7 受祝醫者：治療隊友時自身回血
      const p7 = paramsOf(healer, 'life_blessed_healer')
      if (p7 && !isTriggered && target.id !== healer.id && target.side === healer.side && host.isActive(healer)) {
        if (canSubProc(healer, 'life_blessed_healer', numParam(p7, 'perTurn', 2))) {
          markSubProc(healer, 'life_blessed_healer')
          const selfAmt = numParam(p7, 'selfHealFlat', 2) + (boolParam(p7, 'selfHealAddFaiMod', true) ? Math.max(0, mod(healer.attrs.fai)) : 0)
          host.heal(combat, rng, healer, healer, selfAmt, effects, { isTriggered: true })
          effects.push({ type: 'note', target: healer.id, text: `【受祝醫者】自身同步回復 ${selfAmt} HP` })
        }
      }
      // Lv.11 聖恩溢盾：溢出治療轉臨時護盾（封頂 35% 最大生命）
      const p11 = paramsOf(healer, 'life_overflow_shield')
      if (p11 && overflow > 0 && target.side === healer.side) {
        const gain = Math.round(overflow * numParam(p11, 'overflowShieldRatio', 0.4))
        if (gain > 0) {
          const added = grantTempShield(target, gain, { mode: 'add', capRatio: numParam(p11, 'shieldCapRatio', 0.35) })
          if (added > 0) {
            effects.push({ type: 'note', target: target.id, text: `【聖恩溢盾】溢出治療轉化為 ${added} 點臨時護盾` })
          }
        }
      }
    },
  },

  // --------------------------------------------------------------------------
  // 16. 牧師 · 光明領域 (cleric_light)
  // --------------------------------------------------------------------------
  cleric_light: {
    onStaticMods(_combat, actor, out) {
      const p15 = paramsOf(actor, 'light_corona_of_light')
      if (p15) out.spellDcBonus += numParam(p15, 'spellDcBonus', 1)
    },
    onTurnStart(combat, actor, _rng, effects, host) {
      const p15 = paramsOf(actor, 'light_corona_of_light')
      if (!p15 || !canSubProc(actor, 'light_corona_ap', numParam(p15, 'perTurn', 1))) return
      const statuses = strArrParam(p15, 'checkEnemyStatuses', ['solar_flare', 'burning'])
      if (activeFoes(combat, actor, host).some((f) => hasAnyStatus(f, statuses))) {
        markSubProc(actor, 'light_corona_ap')
        const ap = grantBonusAp(actor, numParam(p15, 'apGain', 1), { source: 'passive' })
        effects.push({ type: 'note', target: actor.id, text: `【烈陽冕座】灼炎共鳴${ap > 0 ? `，回復 +${ap} AP` : '（AP 已滿）'}` })
      }
    },
    onBeforeDamage(_combat, actor, target, ctx) {
      const p7 = paramsOf(actor, 'light_potent_spellcasting')
      if (!p7 || !ctx.ability) return
      const validTypes = new Set(strArrParam(p7, 'damageTypes', ['radiant', 'fire']))
      if (!ctx.damageTypes.some((t) => validTypes.has(t))) return
      const attrKey = strParam(p7, 'flatBonusAttr', 'fai') as AttrId
      const flat = Math.min(numParam(p7, 'flatBonusCap', 5), Math.max(1, mod(actor.attrs[attrKey])))
      ctx.flatBonusDamage += flat
      ctx.notes.push(`強效聖焰 +${flat}`)
      if (isUndeadOrUnholy(target)) {
        ctx.extraOffense += numParam(p7, 'vsUndeadOffenseBonus', 0.15)
        ctx.notes.push('驅邪聖焰 +15%')
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p11 = paramsOf(actor, 'light_solar_detonation')
      if (!p11 || !host.isActive(target)) return
      if (info.damageTypes.includes('fire')) {
        host.inflict(target, { id: 'burning', turns: numParam(p11, 'fireAppliesBurnTurns', 1), source: actor.id }, effects, {
          combat, rng, source: actor, skipTriggers: true,
        })
      }
      if (info.damageTypes.includes('radiant')) {
        const reqs = strArrParam(p11, 'radiantTriggerStatuses', ['burning', 'solar_flare'])
        if (hasAnyStatus(target, reqs) && canSubProc(actor, 'light_solar_detonation', numParam(p11, 'perTurn', 1))) {
          markSubProc(actor, 'light_solar_detonation')
          const dice = strParam(p11, 'bonusDice', '2d6')
          const bType = strParam(p11, 'bonusType', 'radiant')
          const dmg = rollBonus(host, rng, dice, bType, '晨曦連灼')
          host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: bType, weapon: false }], effects, {
            noFlank: true,
            skipTriggers: true,
          })
          effects.push({ type: 'note', target: target.id, text: `【晨曦連灼】神聖耀光引爆灼炎，追爆 ${dice} 神聖傷！` })
        }
      }
    },
    onDamaged(combat, victim, attacker, dmg, _info, rng, effects, host) {
      if (dmg > 0 && attacker) triggerWardingFlare(combat, victim, victim, attacker, rng, effects, host)
    },
    onAllyDamaged(combat, watcher, ally, attacker, dmg, info, rng, effects, host) {
      if (!info.preIntercept && dmg > 0 && attacker) triggerWardingFlare(combat, watcher, ally, attacker, rng, effects, host)
    },
  },

  // --------------------------------------------------------------------------
  // 17. 德魯伊 · 月亮結社 (druid_moon)
  // --------------------------------------------------------------------------
  druid_moon: {
    onCombatStart(combat, actor, rng, effects, host) {
      const p15 = paramsOf(actor, 'moon_thousand_forms')
      if (!p15) return
      host.inflict(actor, { id: 'beast_form', turns: numParam(p15, 'startBeastTurns', 3), source: actor.id }, effects, {
        combat, rng, source: actor, skipTriggers: true,
      })
      const raw = numParam(p15, 'startShieldFlat', 10) + actor.level * numParam(p15, 'startShieldPerLevel', 1)
      const added = grantTempShield(actor, raw, { mode: 'max', capRatio: numParam(p15, 'shieldCapRatio', 0.35) })
      effects.push({ type: 'note', target: actor.id, text: `【千面月獸】開戰自動化身野獸形態${added > 0 ? `並獲 ${added} 點護盾` : ''}` })
    },
    onTurnStart(_combat, actor, _rng, effects) {
      const p15 = paramsOf(actor, 'moon_thousand_forms')
      if (!p15 || !hasStatus(actor, 'beast_form')) return
      if (actor.hp / Math.max(1, actor.maxHp) < numParam(p15, 'lowHpRatio', 0.4)) {
        const attrKey = strParam(p15, 'turnShieldAttr', 'fai') as AttrId
        const raw = numParam(p15, 'turnShieldFlat', 6) + Math.max(0, mod(actor.attrs[attrKey]))
        const added = grantTempShield(actor, raw, { mode: 'add', capRatio: numParam(p15, 'shieldCapRatio', 0.35) })
        if (added > 0) effects.push({ type: 'note', target: actor.id, text: `【千面月獸】殘血護體，補充 ${added} 點野性護盾` })
      }
    },
    onStaticMods(_combat, actor, out) {
      if (!hasStatus(actor, 'beast_form')) return
      const p3 = paramsOf(actor, 'moon_combat_wild_shape')
      if (p3) {
        out.mods.dr = (out.mods.dr ?? 0) + numParam(p3, 'beastDr', 1)
        out.mods.threat = (out.mods.threat ?? 0) + numParam(p3, 'beastThreat', 0.25)
      }
      const p11 = paramsOf(actor, 'moon_elemental_wild_shape')
      if (p11) {
        out.resist.elemental = numParam(p11, 'beastElementalResist', -0.25)
        out.moveBonus += numParam(p11, 'beastMoveBonus', 1)
        out.mods.dr = (out.mods.dr ?? 0) + numParam(p11, 'beastExtraDr', 1)
      }
    },
    onApplyStatus(_combat, source, target, statusId, _ability, _rng, effects) {
      if (target.id !== source.id || statusId !== 'beast_form') return
      const p3 = paramsOf(source, 'moon_combat_wild_shape')
      if (!p3) return
      if (!canSubProc(source, 'moon_ws_shield', 1, numParam(p3, 'shieldRefreshPerCombat', 2))) return
      markSubProc(source, 'moon_ws_shield')
      const raw = numParam(p3, 'wildShapeShieldFlat', 10) + source.level * numParam(p3, 'wildShapeShieldPerLevel', 2)
      const added = grantTempShield(source, raw, { mode: 'max', capRatio: numParam(p3, 'shieldCapRatio', 0.35) })
      if (added > 0) effects.push({ type: 'note', target: source.id, text: `【戰鬥荒野形態】獲得 ${added} 點巨獸臨時護盾` })
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'moon_primal_strike')
      if (!p7 || !ctx.isMelee) return
      if (boolParam(p7, 'whileBeastForm', true) && !hasStatus(actor, 'beast_form')) return
      ctx.ignorePhysicalDrRatio = Math.max(ctx.ignorePhysicalDrRatio, numParam(p7, 'ignoreDrRatio', 0.5))
      ctx.notes.push('原初爪擊・破甲 50%')
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      if (!info.isMelee || !hasStatus(actor, 'beast_form')) return
      const p7 = paramsOf(actor, 'moon_primal_strike')
      if (p7 && host.isActive(target)) {
        host.inflict(target, { id: strParam(p7, 'applyStatus', 'bleeding'), turns: numParam(p7, 'applyTurns', 2), source: actor.id }, effects, {
          combat, rng, source: actor, skipTriggers: true,
        })
        if (canSubProc(actor, 'moon_primal_heal', numParam(p7, 'perTurn', 1))) {
          markSubProc(actor, 'moon_primal_heal')
          const attrKey = strParam(p7, 'healAttr', 'fai') as AttrId
          const amt = Math.max(1, host.rollDice(rng, strParam(p7, 'healOnHitDice', '1d6'), 1) + Math.max(0, mod(actor.attrs[attrKey])))
          host.heal(combat, rng, actor, actor, amt, effects, { isTriggered: true })
          effects.push({ type: 'note', target: actor.id, text: `【原初爪擊】嗜血撕咬回復 ${amt} HP` })
        }
      }
      const p11 = paramsOf(actor, 'moon_elemental_wild_shape')
      if (p11 && host.isActive(target) && canSubProc(actor, 'moon_elem_hit', numParam(p11, 'perTurn', 1))) {
        markSubProc(actor, 'moon_elem_hit')
        const dice = strParam(p11, 'bonusDice', '1d8')
        const bType = strParam(p11, 'bonusType', 'lightning')
        const dmg = rollBonus(host, rng, dice, bType, '元素巨獸')
        host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: bType, weapon: false }], effects, {
          noFlank: true,
          skipTriggers: true,
        })
        effects.push({ type: 'note', target: target.id, text: `【元素巨獸】巨爪纏雷追加 ${dice} 閃電傷` })
      }
    },
  },

  // --------------------------------------------------------------------------
  // 18. 德魯伊 · 孢子結社 (druid_spores)
  // --------------------------------------------------------------------------
  druid_spores: {
    onCombatStart(_combat, actor, _rng, effects) {
      const p7 = paramsOf(actor, 'spores_symbiotic_entity')
      if (!p7) return
      const raw = numParam(p7, 'startShieldFlat', 8) + actor.level * numParam(p7, 'startShieldPerLevel', 1)
      const added = grantTempShield(actor, raw, { mode: 'max', capRatio: numParam(p7, 'shieldCapRatio', 0.35) })
      if (added > 0) effects.push({ type: 'note', target: actor.id, text: `【共生實體】開戰張開 ${added} 點共生菌盾` })
    },
    onStaticMods(_combat, actor, out) {
      const p15 = paramsOf(actor, 'spores_fungal_body')
      if (p15) out.immuneStatuses.push(...strArrParam(p15, 'immuneStatuses', ['poisoned', 'blinded', 'frightened']))
    },
    onTurnStart(combat, actor, rng, effects, host) {
      const p3 = paramsOf(actor, 'spores_halo')
      if (!p3 || !host.isActive(actor)) return
      const p7 = paramsOf(actor, 'spores_symbiotic_entity')
      const radius = numParam(p3, 'auraRadius', 2)
      const dice = p7 && actor.tempHp > 0 ? strParam(p7, 'shieldedAuraDice', '2d4') : strParam(p3, 'damageDice', '1d4')
      const lvDiv = Math.max(1, numParam(p3, 'damageLevelDiv', 4))
      const dType = strParam(p3, 'damageType', 'necrotic')
      const stId = strParam(p3, 'applyStatus', 'spore_rot')
      const stTurns = numParam(p3, 'applyTurns', 2)
      const chance = numParam(p3, 'applyChance', 0.6)
      const foes = activeFoes(combat, actor, host).filter((f) => distBetween(combat, actor, f) <= radius)
      for (const foe of foes) {
        const amt = host.rollDice(rng, dice, 1) + Math.floor(actor.level / lvDiv)
        host.dealDamage(combat, rng, actor, foe, [{ amount: amt, type: dType, weapon: false }], effects, {
          dot: true,
          noFlank: true,
          skipTriggers: true,
        })
        if (host.isActive(foe) && rng.chance(chance)) {
          host.inflict(foe, { id: stId, turns: stTurns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
        }
      }
      if (foes.length > 0) {
        effects.push({ type: 'note', target: actor.id, text: `【孢子光環】腐孢擴散侵蝕周圍 ${foes.length} 名敵人（${dice}）` })
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p7 = paramsOf(actor, 'spores_symbiotic_entity')
      if (!p7 || actor.tempHp <= 0 || !info.ability || !host.isActive(target)) return
      if (!canSubProc(actor, 'spores_symbiotic_hit', numParam(p7, 'perTurn', 1))) return
      markSubProc(actor, 'spores_symbiotic_hit')
      const dice = strParam(p7, 'shieldedBonusDice', '1d6')
      const bType = strParam(p7, 'bonusType', 'poison')
      const dmg = rollBonus(host, rng, dice, bType, '共生實體')
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: bType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: `【共生實體】護盾共鳴追加 ${dice} 毒素傷` })
    },
    onKill(combat, killer, victim, rng, effects, host) {
      const p15 = paramsOf(killer, 'spores_fungal_body')
      if (!p15 || !canSubProc(killer, 'spores_spread_kill', numParam(p15, 'perTurn', 1))) return
      const statuses = strArrParam(p15, 'spreadStatuses', ['spore_rot', 'poisoned'])
      const carried = statuses.filter((id) => hasStatus(victim, id))
      if (!carried.length) return
      const radius = numParam(p15, 'spreadRadius', 2)
      const candidates = activeFoes(combat, killer, host).filter((f) => f.id !== victim.id && distBetween(combat, f, victim) <= radius)
      if (!candidates.length) return
      markSubProc(killer, 'spores_spread_kill')
      const next = rng.pick(candidates)
      const turns = numParam(p15, 'spreadTurns', 2)
      for (const stId of carried) {
        host.inflict(next, { id: stId, turns, source: killer.id }, effects, { combat, rng, source: killer })
      }
      effects.push({ type: 'note', target: next.id, text: `【菌絲不朽體】腐孢從倒下的 ${victim.name} 傳染至 ${next.name}！` })
    },
  },

  // --------------------------------------------------------------------------
  // 19. 法師 · 塑能學派 (wizard_evocation)
  // --------------------------------------------------------------------------
  wizard_evocation: {
    onBeforeDamage(_combat, actor, target, ctx) {
      // Lv.3 法術塑形：友軍 0 誤傷
      const p3 = paramsOf(actor, 'evoc_sculpt_spells')
      if (p3 && boolParam(p3, 'preventFriendlyFire', true) && target.side === actor.side && target.id !== actor.id) {
        ctx.cancelFriendlyFire = true
        return
      }
      // Lv.11 強效塑能：元素／奧術法術 +min(5, mod(int))，回響飛彈每發 +2
      const p11 = paramsOf(actor, 'evoc_empowered_evocation')
      if (p11 && ctx.ability && (ctx.ability.type === 'spell' || ctx.ability.type === 'cantrip')) {
        if (ctx.isEcho && ctx.ability.id === 'magic_missile') {
          const eb = numParam(p11, 'echoMissileFlatBonus', 2)
          ctx.flatBonusDamage += eb
          ctx.notes.push(`強效塑能飛彈 +${eb}`)
        } else {
          const groups = new Set(strArrParam(p11, 'damageGroups', ['elemental', 'arcane']))
          if (ctx.damageTypes.some((t) => groups.has(damageType(t).group))) {
            const attrKey = strParam(p11, 'flatBonusAttr', 'int') as AttrId
            const flat = Math.min(numParam(p11, 'flatBonusCap', 5), Math.max(1, mod(actor.attrs[attrKey])))
            ctx.flatBonusDamage += flat
            ctx.notes.push(`強效塑能 +${flat}`)
          }
        }
      }
    },
    onCastSpell(_combat, caster, ability, _circle, info, rng, effects) {
      // Lv.7 強效戲法：戲法造成傷害時 50% 額外 +1 奧術充能
      const p7 = paramsOf(caster, 'evoc_potent_cantrip')
      if (p7 && ability.type === 'cantrip' && info.dealtDamage && canSubProc(caster, 'evoc_cantrip_charge', numParam(p7, 'perTurn', 1))) {
        if (rng.chance(numParam(p7, 'cantripChargeChance', 0.5))) {
          markSubProc(caster, 'evoc_cantrip_charge')
          const ps = ensurePs(caster)
          const next = (ps.arcaneCharges ?? 0) + 1
          if (next >= 9) {
            ps.arcaneCharges = 0
            ps.arcaneBurstReady = true
            effects.push({ type: 'note', target: caster.id, text: '【強效戲法】奧術充能滿 9 層，啟動「奧術爆發」！' })
          } else {
            ps.arcaneCharges = next
            if (next === 3 || next === 6) {
              effects.push({ type: 'note', target: caster.id, text: `【強效戲法】戲法共鳴，奧術充能達 ${next} 層！免費激發 1 次 1 環「奧術飛彈」` })
              return { missileCircle: 1 }
            }
            effects.push({ type: 'note', target: caster.id, text: `【強效戲法】戲法共鳴，奧術充能 +1（${ps.arcaneCharges}/9）` })
          }
        }
      }
    },
  },

  // --------------------------------------------------------------------------
  // 20. 法師 · 防護學派 (wizard_abjuration)
  // --------------------------------------------------------------------------
  wizard_abjuration: {
    onCombatStart(_combat, actor, _rng, effects) {
      const p3 = paramsOf(actor, 'abj_arcane_ward')
      if (!p3) return
      const cap = abjurationWardCap(actor, p3)
      const added = grantTempShield(actor, cap, { mode: 'max', capRatio: numParam(p3, 'wardCapRatio', 0.35) })
      if (added > 0) effects.push({ type: 'note', target: actor.id, text: `【奧術結界】開戰展開 ${added} 點奧術結界護盾` })
    },
    onCastSpell(_combat, caster, ability, circle, _info, _rng, effects) {
      const p3 = paramsOf(caster, 'abj_arcane_ward')
      if (p3 && ability.type === 'spell' && circle >= 1) {
        const cap = abjurationWardCap(caster, p3)
        const gain = circle * numParam(p3, 'rechargePerCircle', 2)
        const next = Math.max(caster.tempHp, Math.min(cap, caster.tempHp + gain))
        const added = Math.max(0, next - caster.tempHp)
        caster.tempHp = next
        if (added > 0) effects.push({ type: 'note', target: caster.id, text: `【奧術結界】施法充能 +${added} 點護盾（目前 ${caster.tempHp}）` })
      }
    },
    onDamaged(combat, victim, attacker, dmg, info, rng, effects, host) {
      const p3 = paramsOf(victim, 'abj_arcane_ward')
      if (!p3 || dmg <= 0 || !attacker || attacker.side === victim.side || !host.isActive(attacker)) return
      if (!(info.wardAbsorbed && info.wardAbsorbed > 0)) return
      if (!canSubProc(victim, 'abj_retaliate', numParam(p3, 'perTurn', 1))) return
      markSubProc(victim, 'abj_retaliate')
      const dice = strParam(p3, 'retaliateDice', '1d4')
      const dType = strParam(p3, 'retaliateType', 'force')
      const retDmg = rollBonus(host, rng, dice, dType, '奧術結界反震')
      host.dealDamage(combat, rng, victim, attacker, [{ amount: retDmg, type: dType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: attacker.id, text: `【奧術結界】護盾承傷反震 ${dice} 奧術傷` })
    },
    onAllyDamaged(combat, watcher, ally, _attacker, dmg, info, _rng, effects, host) {
      if (!info.preIntercept || !info.incomingCtx || dmg <= 0 || watcher.id === ally.id) return
      const p7 = paramsOf(watcher, 'abj_projected_ward')
      if (!p7 || !host.isActive(watcher) || watcher.tempHp <= 0) return
      if (distBetween(combat, watcher, ally) > numParam(p7, 'radius', 4)) return
      if (!canSubProc(watcher, 'abj_projected_ward', numParam(p7, 'perTurn', 1))) return
      markSubProc(watcher, 'abj_projected_ward')
      const absorb = Math.min(watcher.tempHp, Math.max(1, Math.floor(dmg * numParam(p7, 'absorbRatio', 0.5))))
      watcher.tempHp -= absorb
      info.incomingCtx.flatReduce += absorb
      effects.push({ type: 'note', target: ally.id, text: `【投射結界】${watcher.name} 投射奧術結界代吸 ${absorb} 點傷害` })
    },
    onApplyStatus(_combat, source, target, statusId, _ability, _rng, effects) {
      const p11 = paramsOf(source, 'abj_improved_abjuration')
      if (!p11 || statusId !== 'silenced' || target.side === source.side) return
      const drain = numParam(p11, 'drainApOnSilence', 1)
      if (drain > 0 && target.ap > 0) {
        const cut = Math.min(target.ap, drain)
        target.ap -= cut
        effects.push({ type: 'note', target: target.id, text: `【強化反制】沉默成功，抽取 ${target.name} ${cut} AP` })
      }
    },
  },

  // --------------------------------------------------------------------------
  // 21. 武夫 · 霸刀橫練宗 (wufu_badao)
  // --------------------------------------------------------------------------
  wufu_badao: {
    onStaticMods(_combat, actor, out) {
      const p15 = paramsOf(actor, 'badao_diamond_body')
      if (!p15) return
      out.immuneStatuses.push(...strArrParam(p15, 'immuneStatuses', ['prone']))
      if (boolParam(p15, 'immuneKnockback', true)) out.immuneKnockback = true
    },
    onActionComplete(_combat, actor, ability, _rng, effects) {
      const p3 = paramsOf(actor, 'badao_iron_bones')
      if (!p3 || isSpellOrSkillOffensive(ability)) return
      if (!canSubProc(actor, 'badao_stance_shield', numParam(p3, 'perTurn', 1))) return
      markSubProc(actor, 'badao_stance_shield')
      const raw = numParam(p3, 'nonAttackShieldFlat', 6) + actor.level * numParam(p3, 'nonAttackShieldPerLevel', 1)
      const added = grantTempShield(actor, raw, { mode: 'max', capRatio: numParam(p3, 'shieldCapRatio', 0.35) })
      if (added > 0) effects.push({ type: 'note', target: actor.id, text: `【橫練鐵骨】運勁姿態獲得 ${added} 點硬氣功護盾` })
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'badao_armor_sunder')
      if (p7 && ctx.poiseActive) {
        ctx.extraOffense += numParam(p7, 'poiseOffenseBonus', 0.15)
        ctx.notes.push('霸刀裂甲 +15%')
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p7 = paramsOf(actor, 'badao_armor_sunder')
      if (p7 && info.poiseActive && host.isActive(target) && canSubProc(actor, 'badao_sunder', numParam(p7, 'perTurn', 1))) {
        markSubProc(actor, 'badao_sunder')
        host.inflict(target, { id: strParam(p7, 'poiseApplyStatus', 'exposed'), turns: numParam(p7, 'poiseApplyTurns', 2), source: actor.id }, effects, {
          combat, rng, source: actor, skipTriggers: true,
        })
        effects.push({ type: 'note', target: target.id, text: '【霸刀裂甲】破勢重劈附加 2 回合「破綻」' })
      }
    },
    onCrit(_combat, actor, _target, info, _rng, effects) {
      if (info.ability) triggerBadaoUnbroken(actor, effects)
    },
    onKill(_combat, killer, _victim, _rng, effects) {
      triggerBadaoUnbroken(killer, effects)
    },
    onDamaged(combat, victim, attacker, dmg, info, rng, effects, host) {
      const p15 = paramsOf(victim, 'badao_diamond_body')
      if (!p15 || dmg <= 0 || !info.isMelee || !attacker || attacker.side === victim.side) return
      if (!host.isActive(victim) || !host.isActive(attacker)) return
      const stances = strArrParam(p15, 'stanceStatuses', ['iron_shirt', 'steadfast', 'iron_unyielding'])
      if (!hasAnyStatus(victim, stances)) return
      if (!canSubProc(victim, 'badao_counter', numParam(p15, 'perTurn', 2))) return
      markSubProc(victim, 'badao_counter')
      const dice = strParam(p15, 'counterDice', '1d8')
      const attrKey = strParam(p15, 'counterAttr', 'str') as AttrId
      const dType = strParam(p15, 'damageType', 'bludgeoning')
      const raw = Math.max(1, rollBonus(host, rng, dice, dType, '金剛不動霸體') + mod(victim.attrs[attrKey]))
      host.dealDamage(combat, rng, victim, attacker, [{ amount: raw, type: dType, weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: attacker.id, text: `【金剛不動霸體】橫練震力反傷 ${attacker.name}！` })
    },
  },

  // --------------------------------------------------------------------------
  // 22. 武夫 · 宗師氣脈宗 (wufu_qimai)
  // --------------------------------------------------------------------------
  wufu_qimai: {
    onTurnStart(combat, actor, rng, effects, host, prevAp) {
      const p15 = paramsOf(actor, 'qimai_heaven_earth_qi')
      if (!p15) return
      const apBefore = prevAp ?? actor.ap
      if (apBefore >= numParam(p15, 'reserveApThreshold', 2)) {
        host.inflict(actor, {
          id: strParam(p15, 'grantStatus', 'deflecting'),
          turns: numParam(p15, 'grantTurns', 1),
          value: 4 + actor.prof,
          source: actor.id,
        }, effects, { combat, rng, source: actor, skipTriggers: true })
        effects.push({ type: 'note', target: actor.id, text: '【天人合一氣海】上輪留氣自轉，自動獲得「偏轉」' })
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      const p3 = paramsOf(actor, 'qimai_qi_circulation')
      if (!p3 || !info.poiseActive || !canSubProc(actor, 'qimai_qi_circ', numParam(p3, 'perTurn', 1))) return
      markSubProc(actor, 'qimai_qi_circ')
      const ap = grantBonusAp(actor, numParam(p3, 'poiseApGain', 1), { source: 'passive' })
      if (host.isActive(target)) {
        const dice = strParam(p3, 'poiseBonusDice', '1d6')
        const dType = strParam(p3, 'damageType', 'force')
        const dmg = rollBonus(host, rng, dice, dType, '周天氣脈')
        host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: dType, weapon: false }], effects, {
          noFlank: true,
          skipTriggers: true,
        })
      }
      effects.push({ type: 'note', target: actor.id, text: `【周天氣脈】破勢流轉追傷內勁${ap > 0 ? `並 +${ap} AP` : ''}` })
    },
    onIncomingDamage(_combat, attacker, target, ctx) {
      const p11 = paramsOf(target, 'qimai_redirect_force')
      if (!p11 || ctx.isDot || !attacker || attacker.side === target.side) return
      if (boolParam(p11, 'meleeOnly', true) && !ctx.isMelee) return
      if (!canSubProc(target, 'qimai_redirect', numParam(p11, 'perTurn', 1))) return
      markSubProc(target, 'qimai_redirect')
      const ratio = numParam(p11, 'reduceRatio', 0.3)
      ctx.mult *= Math.max(0.25, 1 - ratio)
      ctx.notes.push(`借力化勁 -${Math.round(ratio * 100)}%`)
      subState(target).qimaiReflectPending = ratio
    },
    onDamaged(combat, victim, attacker, dmg, _info, rng, effects, host) {
      const st = subState(victim)
      const ratio = Number(st.qimaiReflectPending ?? 0)
      if (ratio <= 0) return
      st.qimaiReflectPending = 0
      const p11 = paramsOf(victim, 'qimai_redirect_force')
      if (!p11 || !attacker || !host.isActive(victim) || !host.isActive(attacker)) return
      const attrKey = strParam(p11, 'reflectAttr', 'dex') as AttrId
      const minRoll = Math.max(1, rollBonus(host, rng, strParam(p11, 'minReflectDice', '1d8'), strParam(p11, 'damageType', 'force'), '借力化勁') + mod(victim.attrs[attrKey]))
      const reducedEst = Math.round((dmg / Math.max(0.1, 1 - ratio)) * ratio)
      const reflectAmt = Math.max(minRoll, reducedEst)
      host.dealDamage(combat, rng, victim, attacker, [{ amount: reflectAmt, type: strParam(p11, 'damageType', 'force'), weapon: false }], effects, {
        noFlank: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: attacker.id, text: `【借力化勁】${victim.name} 卸勁反震 ${reflectAmt} 點奧術內勁！` })
    },
  },

  // --------------------------------------------------------------------------
  // 23. 仙術師 · 御劍劍修 (xianshi_jianxiu)
  // --------------------------------------------------------------------------
  xianshi_jianxiu: {
    onCombatStart(_combat, actor, _rng, effects) {
      const p3 = paramsOf(actor, 'jian_sword_gourd')
      if (!p3) return
      const ps = ensurePs(actor)
      const start = numParam(p3, 'startSwordIntent', 2)
      const maxI = numParam(p3, 'maxSwordIntent', 4)
      ps.swordIntent = Math.min(maxI, Math.max(ps.swordIntent ?? 0, start))
      effects.push({ type: 'note', target: actor.id, text: `【養劍葫】開戰即凝 ${ps.swordIntent}/${maxI} 道御劍劍意` })
    },
    onBeforeAttack(_combat, actor, _target, ctx) {
      const p11 = paramsOf(actor, 'jian_twin_resonance')
      if (p11 && boolParam(p11, 'intentIgnoreDrAndCover', true)) {
        ctx.ignoreHalfCover = true
      }
    },
    onModifyCritThreshold(_combat, actor, _target, ctx) {
      const p7 = paramsOf(actor, 'jian_sword_heart')
      if (!p7) return
      const intent = actor.passiveState?.swordIntent ?? 0
      const per2 = numParam(p7, 'critPer2Intent', 1)
      const cap = numParam(p7, 'maxCritFromIntent', 2)
      const cb = Math.min(cap, Math.floor(intent / 2) * per2)
      if (cb > 0) {
        ctx.bonus += cb
        ctx.passiveBonus += cb
      }
    },
    onBeforeDamage(_combat, actor, _target, ctx) {
      const p15 = paramsOf(actor, 'jian_one_sword_breaks_all')
      if (!p15) return
      const intent = actor.passiveState?.swordIntent ?? 0
      const isSingleOrLine = !ctx.isAoe || ctx.ability?.aoe?.shape === 'line'
      if (intent >= numParam(p15, 'maxIntentThreshold', 4) && isSingleOrLine) {
        ctx.extraOffense += numParam(p15, 'maxIntentOffenseBonus', 0.15)
        ctx.notes.push('一劍破萬法 +15%')
      }
    },
    onHit(_combat, actor, _target, info, _rng, effects) {
      const p3 = paramsOf(actor, 'jian_sword_gourd')
      if (!p3) return
      const validTypes = new Set(strArrParam(p3, 'grantOnDamageTypes', ['force', 'slashing']))
      if (!info.damageTypes.some((t) => validTypes.has(t))) return
      if (!canSubProc(actor, 'jian_gourd_hit', numParam(p3, 'perTurn', 1))) return
      const ps = ensurePs(actor)
      const maxI = xianshiMaxSwordIntent(actor)
      if ((ps.swordIntent ?? 0) < maxI) {
        markSubProc(actor, 'jian_gourd_hit')
        ps.swordIntent = Math.min(maxI, (ps.swordIntent ?? 0) + 1)
        effects.push({ type: 'note', target: actor.id, text: `【養劍葫】劍氣共鳴，凝聚 1 道御劍劍意（${ps.swordIntent}/${maxI}）` })
      }
    },
    onCrit(_combat, actor, _target, _info, _rng, effects) {
      const p11 = paramsOf(actor, 'jian_twin_resonance')
      if (!p11 || !canSubProc(actor, 'jian_crit_intent', numParam(p11, 'perTurn', 1))) return
      const ps = ensurePs(actor)
      const maxI = xianshiMaxSwordIntent(actor)
      if ((ps.swordIntent ?? 0) < maxI) {
        markSubProc(actor, 'jian_crit_intent')
        ps.swordIntent = Math.min(maxI, (ps.swordIntent ?? 0) + numParam(p11, 'critGrantIntent', 1))
        effects.push({ type: 'note', target: actor.id, text: `【劍氣凌霄】暴擊額外凝聚劍意（${ps.swordIntent}/${maxI}）` })
      }
    },
    onKill(combat, killer, victim, rng, effects, host) {
      const p15 = paramsOf(killer, 'jian_one_sword_breaks_all')
      if (!p15 || !canSubProc(killer, 'jian_kill_slash', numParam(p15, 'perTurn', 1))) return
      const foes = activeFoes(combat, killer, host).filter((f) => f.id !== victim.id)
      if (!foes.length) return
      markSubProc(killer, 'jian_kill_slash')
      foes.sort((a, b) => a.hp - b.hp)
      const next = foes[0]!
      const dice = strParam(p15, 'killSlashDice', '2d6')
      const dType = strParam(p15, 'damageType', 'force')
      const dmg = rollBonus(host, rng, dice, dType, '一劍破萬法')
      host.dealDamage(combat, rng, killer, next, [{ amount: dmg, type: dType, weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: next.id, text: `【一劍破萬法】劍光飛斬剩餘最弱敵人 ${next.name}（${dice}）！` })
    },
  },

  // --------------------------------------------------------------------------
  // 24. 仙術師 · 五行符籙宗 (xianshi_fulu)
  // --------------------------------------------------------------------------
  xianshi_fulu: {
    onBeforeDamage(_combat, actor, target, ctx) {
      // Lv.15 五行圓融大陣：對帶五行鎮煞或 ≥2 元素負面目標無視 50% 非免疫元素抗性
      const p15 = paramsOf(actor, 'fulu_grand_five_elements')
      if (p15 && fuluGrandConditionMet(target, p15) && ctx.damageTypes.some(isElementalType)) {
        ctx.ignoreElementalResistRatio = Math.max(ctx.ignoreElementalResistRatio, numParam(p15, 'ignoreResistRatio', 0.5))
        ctx.notes.push('五行圓融・貫穿 50% 元素抗性')
      }
    },
    onHit(combat, actor, target, info, rng, effects, host) {
      if (!info.xianshiShifted) return
      const p3 = paramsOf(actor, 'fulu_elemental_harmony')
      if (p3 && host.isActive(target) && canSubProc(actor, 'fulu_hex', numParam(p3, 'perTurn', 1))) {
        markSubProc(actor, 'fulu_hex')
        host.inflict(target, { id: strParam(p3, 'applyStatus', 'talisman_hex'), turns: numParam(p3, 'applyTurns', 1), source: actor.id }, effects, {
          combat, rng, source: actor, skipTriggers: true,
        })
        effects.push({ type: 'note', target: target.id, text: '【相生符法】五行流轉附加 1 回合「五行鎮煞」' })
      }
    },
    onCastSpell(combat, caster, ability, circle, info, _rng, effects, host) {
      // Lv.7 金光護壇：施放防禦／治療／護盾類符法時，為自身與受術者附加護盾
      const p7 = paramsOf(caster, 'fulu_golden_ward')
      const isSupportCast = !!ability.heal || !!ability.shield || (ability.apply ?? []).some((ap) => !!ap?.status && statusDef(ap.status).kind === 'buff')
      if (p7 && isSupportCast && canSubProc(caster, 'fulu_golden_ward', numParam(p7, 'perTurn', 1))) {
        markSubProc(caster, 'fulu_golden_ward')
        const attrKey = strParam(p7, 'wardShieldAttr', 'fai') as AttrId
        const raw = numParam(p7, 'wardShieldFlat', 6) + Math.max(0, mod(caster.attrs[attrKey]))
        const capRatio = numParam(p7, 'shieldCapRatio', 0.35)
        const selfAdd = grantTempShield(caster, raw, { mode: 'add', capRatio })
        const allyCandidates = ability.target === 'all_allies'
          ? (info.targets?.length ? info.targets : activeAllies(combat, caster, host)).filter((u) => u.id !== caster.id && u.side === caster.side)
          : info.target && info.target.id !== caster.id && info.target.side === caster.side
            ? [info.target]
            : (info.targets ?? []).filter((u) => u.id !== caster.id && u.side === caster.side).sort((a, b) => a.hp - b.hp).slice(0, 1)
        const shieldedNames: string[] = []
        for (const al of allyCandidates) {
          const tAdd = grantTempShield(al, raw, { mode: 'add', capRatio })
          if (tAdd > 0 || al.tempHp > 0) {
            shieldedNames.push(tAdd > 0 ? `${al.name}(+${tAdd})` : al.name)
          }
        }
        const allyNote = shieldedNames.length > 0 ? `，並為 ${shieldedNames.join('、')} 賦予金光護盾` : ''
        if (selfAdd > 0 || allyNote) {
          effects.push({ type: 'note', target: caster.id, text: `【金光護壇】獲得 ${selfAdd} 點金光護盾${allyNote}` })
        }
      }
      // Lv.11 靈符節流：累計觸發 2 次五行相生後，下次施放 1–4 環法術返還環位並 +1 AP（每戰 2 次）
      const p11 = paramsOf(caster, 'fulu_talisman_economy')
      if (p11 && ability.type === 'spell' && circle >= 1 && circle <= numParam(p11, 'maxRefundCircle', 4)) {
        const st = subState(caster)
        if (st.fuluRefundReady && canSubProc(caster, 'fulu_refund', numParam(p11, 'perTurn', 1), numParam(p11, 'perCombat', 2))) {
          markSubProc(caster, 'fulu_refund')
          st.fuluRefundReady = false
          if (caster.slots[circle - 1] !== undefined && caster.slotMax[circle - 1] !== undefined) {
            caster.slots[circle - 1] = Math.min(caster.slotMax[circle - 1]!, caster.slots[circle - 1]! + 1)
          }
          const ap = grantBonusAp(caster, numParam(p11, 'apGain', 1), { source: 'passive' })
          effects.push({ type: 'note', target: caster.id, text: `【靈符節流】返還 1 個 ${circle} 環法術位${ap > 0 ? `並 +${ap} AP` : ''}` })
        }
      }
    },
  },
}

// ---- 私有專項輔助函式 ----

function tryDevotionPurityCleanse(
  source: Combatant,
  target: Combatant,
  rng: Rng,
  effects: Effect[],
  reason: '治療' | '護盾',
) {
  const p11 = paramsOf(source, 'devo_purity_light')
  if (!p11 || target.side !== source.side) return
  if (!canSubProc(source, 'devo_cleanse', numParam(p11, 'perTurn', 1))) return
  const cleanable = target.statuses.filter((s) => statusDef(s.id).kind === 'debuff' && !statusDef(s.id).no_cleanse)
  if (!cleanable.length) return
  markSubProc(source, 'devo_cleanse')
  const picked = rng.pick(cleanable)
  target.statuses = target.statuses.filter((s) => s !== picked)
  effects.push({ type: 'status_remove', target: target.id, status: statusDef(picked.id).name })
  effects.push({ type: 'note', target: target.id, text: `【純潔聖輝】${reason}同時淨化了「${statusDef(picked.id).name}」` })
}

function triggerBerserkerRoar(combat: CombatState, actor: Combatant, origin: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  const p11 = paramsOf(actor, 'berserk_intimidating_presence')
  if (!p11 || !canSubProc(actor, 'berserk_roar', numParam(p11, 'perTurn', 1))) return
  const radius = numParam(p11, 'radius', 2)
  const foes = activeFoes(combat, actor, host).filter((f) => f.id !== origin.id && distBetween(combat, f, origin) <= radius)
  if (!foes.length) return
  markSubProc(actor, 'berserk_roar')
  const saveAttr = strParam(p11, 'saveAttr', 'fai') as AttrId
  const dcAttr = strParam(p11, 'dcAttr', 'str') as AttrId
  const dc = 8 + actor.prof + mod(actor.attrs[dcAttr])
  const stId = strParam(p11, 'applyStatus', 'frightened')
  const stTurns = numParam(p11, 'applyTurns', 1)
  let feared = 0
  for (const foe of foes) {
    const saved = host.savingThrow ? host.savingThrow(rng, foe, saveAttr, dc, combat, effects).success : false
    if (!saved) {
      if (host.inflict(foe, { id: stId, turns: stTurns, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })) {
        feared++
      }
    }
  }
  if (feared > 0) effects.push({ type: 'note', target: actor.id, text: `【震懾咆哮】震懾周圍 ${feared} 名敵人陷入恐懼！` })
}

function triggerVengeanceCounter(combat: CombatState, paladin: Combatant, attacker: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  const p15 = paramsOf(paladin, 'veng_soul_of_vengeance')
  if (!p15 || !host.isActive(paladin) || !host.isActive(attacker) || attacker.side === paladin.side) return
  if (boolParam(p15, 'requireNemesis', true) && !hasStatus(attacker, 'vow_nemesis')) return
  if (distBetween(combat, paladin, attacker) > numParam(p15, 'maxRange', 2)) return
  if (!canSubProc(paladin, 'veng_soul_counter', numParam(p15, 'perTurn', 1))) return
  markSubProc(paladin, 'veng_soul_counter')
  const wDmg = Math.max(1, rollBonus(host, rng, strParam(p15, 'weaponDice', '1d8'), paladin.weapon.type, '復仇靈魂') + mod(paladin.attrs.str))
  const rDmg = rollBonus(host, rng, strParam(p15, 'radiantDice', '1d8'), 'radiant', '復仇聖焰')
  host.dealDamage(combat, rng, paladin, attacker, [
    { amount: wDmg, type: paladin.weapon.type, weapon: false },
    { amount: rDmg, type: 'radiant', weapon: false },
  ], effects, { noFlank: true, skipTriggers: true })
  effects.push({ type: 'note', target: attacker.id, text: `【復仇靈魂】${paladin.name} 對誓敵發動神聖反斬！` })
}

function isSoloDuelTarget(combat: CombatState | undefined, actor: Combatant, target: Combatant): boolean {
  if (!combat) return true
  const othersNearTarget = activeFoes(combat, actor).filter((f) => f.id !== target.id && distBetween(combat, f, target) <= 1)
  return othersNearTarget.length === 0
}

function triggerShadowCloak(combat: CombatState, monk: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  const p11 = paramsOf(monk, 'shad_cloak_of_shadows')
  if (!p11 || !canSubProc(monk, 'shad_cloak', numParam(p11, 'perTurn', 1))) return
  markSubProc(monk, 'shad_cloak')
  host.inflict(monk, { id: strParam(p11, 'grantStatus', 'blur'), turns: numParam(p11, 'grantTurns', 1), source: monk.id }, effects, {
    combat, rng, source: monk, skipTriggers: true,
  })
  const delta = numParam(p11, 'threatDelta', -10)
  if (host.addThreat) host.addThreat(monk, delta)
  else monk.threat = Math.max(0, monk.threat + delta)
  effects.push({ type: 'note', target: monk.id, text: '【幽影斗篷】化入朦朧陰影並降低仇恨' })
}

function triggerWardingFlare(combat: CombatState, cleric: Combatant, victim: Combatant, attacker: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  const p3 = paramsOf(cleric, 'light_warding_flare')
  if (!p3 || !host.isActive(cleric) || !host.isActive(attacker) || attacker.side === cleric.side) return
  if (victim.id !== cleric.id) {
    if (cleric.level < numParam(p3, 'allyProtectAtLv', 7)) return
    if (distBetween(combat, cleric, victim) > numParam(p3, 'allyRadius', 3)) return
  }
  if (!canSubProc(cleric, 'light_warding_flare', numParam(p3, 'perTurn', 1), numParam(p3, 'perCombat', 4))) return
  markSubProc(cleric, 'light_warding_flare')
  host.inflict(attacker, { id: strParam(p3, 'applyStatus', 'solar_flare'), turns: numParam(p3, 'applyTurns', 1), source: cleric.id }, effects, {
    combat, rng, source: cleric, skipTriggers: true,
  })
  effects.push({ type: 'note', target: attacker.id, text: `【防護閃光】${cleric.name} 爆發烈陽耀光，令 ${attacker.name} 陷入耀目灼傷！` })
}

function abjurationWardCap(actor: Combatant, p3: ParamMap): number {
  const ratioCap = Math.floor(actor.maxHp * numParam(p3, 'wardCapRatio', 0.35))
  const formulaCap = actor.level * numParam(p3, 'wardPerLevel', 2) + (boolParam(p3, 'wardAddIntMod', true) ? Math.max(1, mod(actor.attrs.int)) : 0)
  return Math.max(1, Math.min(ratioCap, formulaCap))
}

function triggerBadaoUnbroken(actor: Combatant, effects: Effect[]) {
  const p11 = paramsOf(actor, 'badao_unbroken_blade')
  if (!p11 || !canSubProc(actor, 'badao_unbroken', numParam(p11, 'perTurn', 1))) return
  markSubProc(actor, 'badao_unbroken')
  if (boolParam(p11, 'resetPoiseOnCritOrKill', true)) {
    ensurePs(actor).poiseUsedTurn = false
  }
  const ap = grantBonusAp(actor, numParam(p11, 'apGain', 1), { source: 'passive' })
  effects.push({ type: 'note', target: actor.id, text: `【刀勢不絕】重置本回合「剛柔破勢」${ap > 0 ? `並 +${ap} AP` : ''}` })
}

function fuluGrandConditionMet(target: Combatant, p15: ParamMap): boolean {
  if (hasStatus(target, strParam(p15, 'checkStatus', 'talisman_hex'))) return true
  const elemCount = target.statuses.filter((s) => ELEMENTAL_DEBUFF_IDS.has(s.id)).length
  return elemCount >= numParam(p15, 'minElementalDebuffs', 2)
}

// ============================================================================
// 公開查詢與規則協同輔助函式（供 combat.ts / combatTriggers.ts / combatAi.ts 呼叫）
// ============================================================================

function handlerFor(c: Combatant | null | undefined): SubclassHandler | undefined {
  if (!c?.subclass || !c.classId) return undefined
  const def = subclassDef(c.subclass)
  if (!def || def.parentClass !== c.classId) return undefined
  return SUBCLASS_HANDLERS[c.subclass]
}

/** 吟遊詩人最大命運音符上限（逸聞學院 Lv.3 起為 4，其餘為 3） */
export function bardMaxNotes(c: Combatant): number {
  const p3 = paramsOf(c, 'lore_cutting_words')
  return p3 ? numParam(p3, 'maxNotes', 4) : 3
}

/** 仙術師最大御劍劍意上限（御劍劍修 Lv.3 起為 4，其餘為 3） */
export function xianshiMaxSwordIntent(c: Combatant): number {
  const p3 = paramsOf(c, 'jian_sword_gourd')
  return p3 ? numParam(p3, 'maxSwordIntent', 4) : 3
}

/** 御劍劍修 Lv.7+ 飛劍追傷骰面升級（1d6 vs 預設 1d4）與 Lv.11+ 無視 DR */
export function xianshiSwordChaseConfig(c: Combatant): { dieSides: string; ignoreDr: boolean } {
  const p7 = paramsOf(c, 'jian_sword_heart')
  const p11 = paramsOf(c, 'jian_twin_resonance')
  const perDie = p7 ? strParam(p7, 'intentDice', '1d6') : '1d4'
  const m = perDie.match(/d(\d+)/i)
  return {
    dieSides: m ? m[1]! : '4',
    ignoreDr: !!(p11 && boolParam(p11, 'intentIgnoreDrAndCover', true)),
  }
}

/** 五行符籙宗是否覆寫【五行相生】為加算 +25% 並累計靈符節流次數 */
export function fuluFiveElementConfig(c: Combatant): { additiveBonus?: number; trackShift: () => boolean } | null {
  const p3 = paramsOf(c, 'fulu_elemental_harmony')
  if (!p3) return null
  return {
    additiveBonus: numParam(p3, 'fiveElementBonus', 0.25),
    trackShift: () => {
      const p11 = paramsOf(c, 'fulu_talisman_economy')
      if (!p11) return false
      const st = subState(c)
      if (st.fuluRefundReady) return false
      const next = Number(st.fuluShiftCount ?? 0) + 1
      const req = numParam(p11, 'requiredTriggers', 2)
      if (next >= req) {
        st.fuluShiftCount = 0
        st.fuluRefundReady = true
        return true
      }
      st.fuluShiftCount = next
      return false
    },
  }
}

/** 五行符籙宗 Lv.15 對帶鎮煞／雙元素異常敵人法術 DC 加值 */
export function subclassSaveDcBonus(actor: Combatant, target?: Combatant): number {
  let bonus = 0
  const modRes = subclassStaticMods(undefined, actor)
  bonus += modRes.spellDcBonus
  if (target) {
    const p15 = paramsOf(actor, 'fulu_grand_five_elements')
    if (p15 && fuluGrandConditionMet(target, p15)) {
      bonus += numParam(p15, 'dcBonus', 2)
    }
  }
  return bonus
}

/** 聖騎士【聖誓懲戒】治療轉護盾比例（奉獻之誓 Lv.3 提升至 0.45） */
export function paladinHealShieldRatio(c: Combatant): number {
  const p3 = paramsOf(c, 'devo_radiant_aegis')
  return p3 ? numParam(p3, 'healShieldRatio', 0.45) : 0.35
}

/** 聖騎士【聖誓懲戒】持盾神聖追傷配置（奉獻 Lv.11 升 1d8 + 不死惡魔 1d4；復仇 Lv.3 對誓敵免護盾觸發） */
export function paladinSmiteConfig(actor: Combatant, target: Combatant): {
  canTrigger: boolean
  dice: string
  extraUnholyDice?: string
} {
  const p3v = paramsOf(actor, 'veng_sworn_enmity')
  const marks = p3v ? strArrParam(p3v, 'targetStatuses', ['vow_nemesis', 'hunter_mark', 'marked']) : []
  const vengFree = !!(p3v && boolParam(p3v, 'smiteWithoutShield', true) && hasAnyStatus(target, marks) && canSubProc(actor, 'veng_free_smite', numParam(p3v, 'perTurn', 1)))
  const canTrigger = actor.tempHp > 0 || vengFree
  if (vengFree && actor.tempHp <= 0) markSubProc(actor, 'veng_free_smite')

  const p11d = paramsOf(actor, 'devo_purity_light')
  if (p11d) {
    return {
      canTrigger,
      dice: strParam(p11d, 'shieldHitDice', '1d8'),
      ...(isUndeadOrUnholy(target) ? { extraUnholyDice: strParam(p11d, 'vsUnholyBonusDice', '1d4') } : {}),
    }
  }
  return { canTrigger, dice: '1d6' }
}

/** 牧師【神恩傳導】連鎖治療比例（生命領域 Lv.3 升至 0.40） */
export function clericChainHealRatio(c: Combatant): number {
  const p3 = paramsOf(c, 'life_disciple')
  return p3 ? numParam(p3, 'chainHealRatio', 0.4) : 0.3
}

/** 遊俠【獵物弱點】獵人標記觸發機率（獵人 Lv.3 對帶負面目標提升至 100%） */
export function rangerHunterMarkChance(c: Combatant): number {
  const p3 = paramsOf(c, 'hunter_colossus_slayer')
  return p3 && boolParam(p3, 'guaranteedMarkOnDebuffed', true) ? 1.0 : 0.5
}

/** 武僧【行雲流水】勁氣追擊骰面（散打宗 Lv.11 升至 2d6） */
export function monkQiPursuitDice(c: Combatant): string {
  const p11 = paramsOf(c, 'oh_tranquil_penetration')
  return p11 ? strParam(p11, 'upgradedChaseDice', '2d6') : '1d6'
}

/** 武夫【剛柔破勢】非暴擊附加狀態（宗師氣脈宗 Lv.7 升級為 meridian_seal） */
export function wufuPoiseStatusId(c: Combatant): string {
  const p7 = paramsOf(c, 'qimai_meridian_strike')
  if (p7 && canSubProc(c, 'qimai_meridian_seal', numParam(p7, 'perTurn', 1))) {
    markSubProc(c, 'qimai_meridian_seal')
    return strParam(p7, 'upgradePoiseStatus', 'meridian_seal')
  }
  return 'concussed'
}

/** 德魯伊【自然蔓延】引爆時孢子結社 Lv.11 協同（+15% 增傷與補充護盾） */
export function sporesDetonateBonus(source: Combatant, effects: Effect[]): number {
  const p11 = paramsOf(source, 'spores_spreading_blight')
  if (!p11) return 1
  if (canSubProc(source, 'spores_detonate_shield', numParam(p11, 'perTurn', 2))) {
    markSubProc(source, 'spores_detonate_shield')
    const attrKey = strParam(p11, 'detonateShieldAttr', 'fai') as AttrId
    const raw = numParam(p11, 'detonateShieldFlat', 5) + Math.max(0, mod(source.attrs[attrKey]))
    const added = grantTempShield(source, raw, { mode: 'add', capRatio: numParam(p11, 'shieldCapRatio', 0.35) })
    if (added > 0) effects.push({ type: 'note', target: source.id, text: `【蔓延連鎖】引爆孢子補充 ${added} 點護盾` })
  }
  return 1 + numParam(p11, 'detonateOffenseBonus', 0.15)
}

/** 逸聞學院 Lv.11：命運協奏翻盤成功時被救隊友同步回 +1 AP */
export function subclassOnBardFateRescue(bard: Combatant, rescuedAlly: Combatant, effects?: Effect[]): number {
  const p11 = paramsOf(bard, 'lore_magical_secrets')
  if (!p11 || rescuedAlly.id === bard.id) return 0
  if (!canSubProc(bard, 'lore_rescue_ally_ap', numParam(p11, 'perTurn', 1))) return 0
  markSubProc(bard, 'lore_rescue_ally_ap')
  const gain = grantBonusAp(rescuedAlly, numParam(p11, 'allyApGainOnRescue', 1), { source: 'passive' })
  if (gain > 0) {
    effects?.push({ type: 'note', target: rescuedAlly.id, text: `【額外魔法奧秘】命運翻盤同步回復 ${rescuedAlly.name} +${gain} AP` })
  }
  return gain
}

/** 戰士【戰意】消耗乘勝時，戰鬥大師 Lv.11 同步觸發精算連環 */
export function subclassOnTriumphConsumed(actor: Combatant, effects?: Effect[]) {
  const p11 = paramsOf(actor, 'bm_relentless_maneuver')
  if (!p11 || !canSubProc(actor, 'bm_relentless_maneuver', numParam(p11, 'perTurn', 1))) return
  markSubProc(actor, 'bm_relentless_maneuver')
  const st = subState(actor)
  const maxDice = Number(st.bmMaxDice ?? numParam(p11, 'upgradeDice', 5))
  const rec = numParam(p11, 'recoverDiceOnKill', 1)
  st.bmDice = Math.min(maxDice, Number(st.bmDice ?? 0) + rec)
  const ap = grantBonusAp(actor, numParam(p11, 'apGainOnKill', 1), { source: 'passive' })
  effects?.push({ type: 'note', target: actor.id, text: `【精算連環】乘勝追擊回復 ${rec} 枚戰術骰${ap > 0 ? `並 +${ap} AP` : ''}` })
}

/** 塑能學派 Lv.3：範圍法術／戲法完全免除友軍誤傷 */
export function hasEvocationSculptSpells(actor: Combatant | undefined): boolean {
  if (!actor) return false
  const p3 = paramsOf(actor, 'evoc_sculpt_spells')
  return !!(p3 && boolParam(p3, 'preventFriendlyFire', true))
}

/** 塑能學派 Lv.7：戲法目標豁免成功仍承受半額傷害 */
export function hasEvocationPotentCantrip(actor: Combatant | undefined): boolean {
  if (!actor) return false
  const p7 = paramsOf(actor, 'evoc_potent_cantrip')
  return !!(p7 && boolParam(p7, 'cantripHalfOnSave', true))
}

/** 塑能學派 Lv.15：檢查並消耗每戰 1 次 1–5 環範圍傷害法術過載滿骰 */
export function tryConsumeEvocationOverchannel(actor: Combatant, a: AbilityDef, circle: number, isEcho: boolean): boolean {
  if (isEcho || a.type !== 'spell' || !a.damage?.length) return false
  const p15 = paramsOf(actor, 'evoc_overchannel')
  if (!p15) return false
  if (circle < 1 || circle > numParam(p15, 'maxCircle', 5)) return false
  const isAoe = !!a.aoe || a.target === 'all_enemies'
  if (boolParam(p15, 'aoeOnly', true) && !isAoe) return false
  if (!canSubProc(actor, 'evoc_overchannel', 1, numParam(p15, 'perCombat', 1))) return false
  markSubProc(actor, 'evoc_overchannel')
  return true
}

/** 生命領域 Lv.15：於單次施放層級消耗每回合 1 次至高療癒滿骰（使群體治療全體目標同享滿骰） */
export function tryConsumeLifeSupremeHealing(actor: Combatant, a: AbilityDef): boolean {
  if (!a.heal || a.heal.full || !a.heal.dice) return false
  const p15 = paramsOf(actor, 'life_supreme_healing')
  if (!p15 || !boolParam(p15, 'maximizeHealDice', true)) return false
  if (!canSubProc(actor, 'life_supreme_healing', numParam(p15, 'perTurn', 1))) return false
  markSubProc(actor, 'life_supreme_healing')
  return true
}

/** 狂戰士 Lv.7 無心狂怒條件增傷校正：若資料表仍將物理 +10% 寫於 staticOffense，未狂暴時於 offenseMult 扣回 */
export function subclassConditionalOffenseAdjust(c: Combatant, type: string): number {
  if (damageType(type).group !== 'physical') return 0
  const m7 = milestoneOf(c, 'berserk_mindless_rage')
  if (!m7) return 0
  const baked = m7.staticOffense?.physical ?? 0
  if (baked <= 0) return 0
  const p7 = (m7.params ?? {}) as ParamMap
  if (boolParam(p7, 'whileRaging', true) && !hasStatus(c, 'raging')) {
    return -baked
  }
  return 0
}

/** 防護學派 Lv.11 & 狂戰士 Lv.3 血怒>=2：技能 AP 消耗減 1（最低 1 AP，每回合 1 次） */
export function subclassAbilityApDiscount(actor: Combatant | undefined, a: AbilityDef, consume = false): number {
  if (!actor) return 0
  let discount = 0
  const p11 = paramsOf(actor, 'abj_improved_abjuration')
  if (p11) {
    const isAbjSkill = a.id.startsWith('sc_abj_')
      || (a.type === 'spell' && (!!a.shield || (a.apply ?? []).some((ap) => ap.status === 'silenced' || ap.status === 'faith_shield' || ap.status === 'holy_aura' || ap.status === 'shielded' || ap.status === 'protected')))
    if (isAbjSkill && canSubProc(actor, 'abj_ap_discount', numParam(p11, 'perTurn', 1))) {
      if (consume) markSubProc(actor, 'abj_ap_discount')
      discount += numParam(p11, 'abjurationApDiscount', 1)
    }
  }
  const p3b = paramsOf(actor, 'berserk_frenzy')
  if (
    p3b
    && (!boolParam(p3b, 'whileRaging', true) || hasStatus(actor, 'raging'))
    && (actor.passiveState?.bloodRageStacks ?? 0) >= numParam(p3b, 'apRefundAtBloodRage', 2)
    && isMeleeAbility(actor, a)
    && (a.resolve === 'attack' || !!a.damage?.length)
    && canSubProc(actor, 'berserk_frenzy_ap', numParam(p3b, 'perTurn', 1))
  ) {
    if (consume) markSubProc(actor, 'berserk_frenzy_ap')
    discount += numParam(p3b, 'apRefund', 1)
  }
  return discount
}

/** 狂戰士 Lv.3 狂亂嗜戰：狂暴且血怒 >= 2 層時，本回合首次近戰普攻 AP 消耗減 1（最低 1 AP） */
export function subclassWeaponAttackApDiscount(actor: Combatant | undefined, consume = false): number {
  if (!actor) return 0
  const p3b = paramsOf(actor, 'berserk_frenzy')
  if (
    p3b
    && (!boolParam(p3b, 'whileRaging', true) || hasStatus(actor, 'raging'))
    && (actor.passiveState?.bloodRageStacks ?? 0) >= numParam(p3b, 'apRefundAtBloodRage', 2)
    && (actor.weapon.range ?? 1) <= 2
    && canSubProc(actor, 'berserk_frenzy_ap', numParam(p3b, 'perTurn', 1))
  ) {
    if (consume) markSubProc(actor, 'berserk_frenzy_ap')
    return numParam(p3b, 'apRefund', 1)
  }
  return 0
}

/** 子職業動態主屬性替換（劍舞學院 max(dex,cha)、月亮結社野獸 max(str,fai)、氣脈宗 Lv.15 max(str,dex)） */
export function subclassAttackAttr(actor: Combatant, a?: AbilityDef): AttrId | null {
  if (!isMeleeRange(actor, a)) return null
  const pSwords = paramsOf(actor, 'swords_blade_flourish')
  if (pSwords && boolParam(pSwords, 'useMaxDexChaForMelee', true)) {
    return actor.attrs.cha > actor.attrs.dex ? 'cha' : 'dex'
  }
  const pMoon = paramsOf(actor, 'moon_combat_wild_shape')
  if (pMoon && boolParam(pMoon, 'useMaxStrFai', true) && hasStatus(actor, 'beast_form')) {
    return actor.attrs.fai > actor.attrs.str ? 'fai' : 'str'
  }
  const pQimai = paramsOf(actor, 'qimai_heaven_earth_qi')
  if (pQimai && boolParam(pQimai, 'useMaxStrDex', true)) {
    return actor.attrs.dex > actor.attrs.str ? 'dex' : 'str'
  }
  return null
}

/** 查詢角色是否受子職業（含周圍 2 格奉獻聖騎光環）免疫特定狀態 */
export function isSubclassImmuneToStatus(combat: CombatState | undefined, target: Combatant, statusId: string): boolean {
  const mods = subclassStaticMods(combat, target)
  return mods.immuneStatuses.includes(statusId)
}

/** 查詢角色是否受子職業免疫強制擊退（霸刀橫練宗 Lv.15） */
export function isSubclassImmuneToKnockback(combat: CombatState | undefined, target: Combatant): boolean {
  return subclassStaticMods(combat, target).immuneKnockback
}

/** 子職業戰鬥 UI 徽章 */
export function subclassBadgesOf(c: Combatant): PassiveBadge[] {
  const out: PassiveBadge[] = []
  const st = c.passiveState?.subState
  if (!c.subclass) return out
  if (c.subclass === 'fighter_battle_master' && st && st.bmDice !== undefined) {
    const dice = Number(st.bmDice ?? 0)
    const maxD = Number(st.bmMaxDice ?? 4)
    const die = String(st.bmDie ?? '1d8')
    out.push({
      key: 'sub_bm_dice',
      label: `戰術骰 ${dice}/${maxD}`,
      title: `【戰鬥大師】剩餘 ${dice} 枚 ${die} 戰術骰，命中自動追傷並附加破綻`,
      tone: dice > 0 ? 'charge' : 'buff',
    })
  }
  if (c.subclass === 'monk_shadow' && st?.shadowAmbushReady) {
    out.push({
      key: 'sub_shad_ambush',
      label: '影步切背',
      title: '【暗影宗】本回合下次近戰暴擊閾值 -2 且至少視同側襲',
      tone: 'ready',
    })
  }
  if (c.subclass === 'xianshi_fulu' && st?.fuluRefundReady) {
    out.push({
      key: 'sub_fulu_refund',
      label: '靈符節流就緒',
      title: '【五行符籙宗】下次施放 1–4 環法術返還環位並 +1 AP',
      tone: 'ready',
    })
  }
  return out
}

// ============================================================================
// 公開鉤子派發函式（供 combatTriggers.ts & combat.ts 呼叫）
// ============================================================================

export function subclassCombatStart(combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  handlerFor(actor)?.onCombatStart?.(combat, actor, rng, effects, host)
}

export function subclassTurnStart(combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost, prevAp?: number) {
  if (actor.passiveState?.subProcsTurn) {
    actor.passiveState.subProcsTurn = {}
  }
  handlerFor(actor)?.onTurnStart?.(combat, actor, rng, effects, host, prevAp)
}

export function subclassTurnEnd(combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  handlerFor(actor)?.onTurnEnd?.(combat, actor, rng, effects, host)
}

export function subclassStaticMods(combat: CombatState | undefined, actor: Combatant): SubclassStaticModsResult {
  const out: SubclassStaticModsResult = {
    mods: {},
    resist: {},
    moveBonus: 0,
    spellDcBonus: 0,
    immuneStatuses: [],
    immuneKnockback: false,
  }
  handlerFor(actor)?.onStaticMods?.(combat, actor, out)

  // 隊友光環：奉獻聖騎 Lv.7 奉獻光環（周圍 2 格友軍豁免 +2 並免疫恐懼／困惑）
  if (combat) {
    for (const u of combat.combatants) {
      if (u.side !== actor.side || u.id === actor.id || u.fled || u.hp <= 0 || u.vitalState === 'downed' || u.vitalState === 'dying') continue
      if (u.subclass !== 'paladin_devotion') continue
      const p7 = paramsOf(u, 'devo_aura_of_devotion')
      if (!p7) continue
      if (distBetween(combat, u, actor) <= numParam(p7, 'auraRadius', 2)) {
        out.mods.save = (out.mods.save ?? 0) + numParam(p7, 'auraSaveBonus', 2)
        out.immuneStatuses.push(...strArrParam(p7, 'immuneStatuses', ['frightened', 'confused']))
        break
      }
    }
  }
  return out
}

export function subclassBeforeAttack(
  combat: CombatState | undefined,
  actor: Combatant,
  target: Combatant,
  ctx: SubclassBeforeAttackCtx,
) {
  handlerFor(actor)?.onBeforeAttack?.(combat, actor, target, ctx)
  // 獵人 Lv.7 多目標防禦：同回合受到同一敵人第 2 次以上攻擊時迴避 +4
  const p7h = paramsOf(target, 'hunter_multiattack_defense')
  if (p7h && actor.side !== target.side) {
    const count = Number(subState(target)[`hunterHitBy_${actor.id}`] ?? 0)
    if (count >= 1) {
      ctx.evadeBonusForTarget += numParam(p7h, 'repeatAttackerEvadeBonus', 4)
    }
  }
}

export function subclassModifyCritThreshold(
  combat: CombatState | undefined,
  actor: Combatant,
  target: Combatant,
  ctx: SubclassCritThresholdCtx,
): SubclassCritThresholdCtx {
  handlerFor(actor)?.onModifyCritThreshold?.(combat, actor, target, ctx)
  return ctx
}

export function subclassBeforeDamage(
  combat: CombatState,
  actor: Combatant | null,
  target: Combatant,
  ctx: SubclassBeforeDamageCtx,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  if (!actor) return
  handlerFor(actor)?.onBeforeDamage?.(combat, actor, target, ctx, rng, effects, host)
}

export function subclassIncomingDamage(
  combat: CombatState,
  attacker: Combatant | null,
  target: Combatant,
  ctx: SubclassIncomingDamageCtx,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(target)?.onIncomingDamage?.(combat, attacker, target, ctx, rng, effects, host)
}

export function subclassHealModify(
  combat: CombatState | undefined,
  actor: Combatant | null,
  target: Combatant,
  ctx: SubclassHealModifyCtx,
) {
  if (!actor) return
  handlerFor(actor)?.onHealModify?.(combat, actor, target, ctx)
}

export function subclassHit(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  info: SubclassHitInfo,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(actor)?.onHit?.(combat, actor, target, info, rng, effects, host)
}

export function subclassCrit(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  info: SubclassHitInfo,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(actor)?.onCrit?.(combat, actor, target, info, rng, effects, host)
}

export function subclassMiss(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  info: { ability?: AbilityDef; isMelee: boolean; isRanged: boolean },
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(actor)?.onMiss?.(combat, actor, target, info, rng, effects, host)
  if (actor.side !== target.side) {
    handlerFor(target)?.onTargetMissed?.(combat, target, actor, info, rng, effects, host)
  }
}

export function subclassDamaged(
  combat: CombatState,
  victim: Combatant,
  attacker: Combatant | null,
  dmg: number,
  info: { isMelee: boolean; isAoe: boolean; wardAbsorbed?: number },
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(victim)?.onDamaged?.(combat, victim, attacker, dmg, info, rng, effects, host)
}

export function subclassAllyDamaged(
  combat: CombatState,
  ally: Combatant,
  attacker: Combatant | null,
  dmg: number,
  info: { isAoe: boolean; preIntercept?: boolean; incomingCtx?: SubclassIncomingDamageCtx },
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  for (const watcher of combat.combatants) {
    if (watcher.side !== ally.side || watcher.id === ally.id || watcher.fled || !host.isActive(watcher)) continue
    handlerFor(watcher)?.onAllyDamaged?.(combat, watcher, ally, attacker, dmg, info, rng, effects, host)
  }
}

export function subclassKill(
  combat: CombatState,
  killer: Combatant,
  victim: Combatant,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(killer)?.onKill?.(combat, killer, victim, rng, effects, host)
}

export function subclassHeal(
  combat: CombatState,
  healer: Combatant,
  target: Combatant,
  amount: number,
  overflow: number,
  isTriggered: boolean,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(healer)?.onHeal?.(combat, healer, target, amount, overflow, isTriggered, rng, effects, host)
}

export function subclassShield(
  combat: CombatState,
  source: Combatant,
  target: Combatant,
  amount: number,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(source)?.onShield?.(combat, source, target, amount, rng, effects, host)
}

export function subclassApplyStatus(
  combat: CombatState,
  source: Combatant,
  target: Combatant,
  statusId: string,
  ability: AbilityDef | undefined,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(source)?.onApplyStatus?.(combat, source, target, statusId, ability, rng, effects, host)
}

export function subclassCastSpell(
  combat: CombatState,
  caster: Combatant,
  ability: AbilityDef,
  circle: number,
  info: { dealtDamage?: boolean; target?: Combatant | null; targets?: Combatant[] },
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
): { missileCircle?: number } | void {
  return handlerFor(caster)?.onCastSpell?.(combat, caster, ability, circle, info, rng, effects, host)
}

export function subclassActionComplete(
  combat: CombatState,
  actor: Combatant,
  ability: AbilityDef,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(actor)?.onActionComplete?.(combat, actor, ability, rng, effects, host)
}

export function subclassRollFailed(
  combat: CombatState | undefined,
  actor: Combatant,
  ctx: SubclassRollFailedCtx,
  rng: Rng,
  effects: Effect[],
  host: TriggerHost,
) {
  handlerFor(actor)?.onRollFailed?.(combat, actor, ctx, rng, effects, host)
}

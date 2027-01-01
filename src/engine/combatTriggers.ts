// 戰鬥觸發器引擎（Phase 2 + 5E 衍生子職業觸發鉤子）
// 統一驅動全部 12 職業的核心機制被動 + 24 個 5E 衍生子職業里程碑觸發 + 裝備詞條／套裝與首領機制。
// 所有動態層數與每回合觸發上限皆存於 Combatant.passiveState，天然支援存檔序列化，並嚴格防遞迴死循環與防超模護欄。

import { mod } from './character'
import { classPassiveDef, combatRules, statusDef, type AbilityDef, type AttrId, type SummonDef } from './data'
import {
  gearSetDef, runGearCombatStart, runGearOnCast, runGearOnDamaged, runGearOnHeal, runGearOnHit, runGearOnKill,
  runGearTurnStart,
} from './gearTriggers'
import {
  dungeonBossBadgesOf, runDungeonBossCombatStart, runDungeonBossOnAllyDeath, runDungeonBossOnDamaged,
  runDungeonBossOnHit,
} from './bossMechanics'
import {
  bardMaxNotes, clericChainHealRatio, fuluFiveElementConfig, isMeleeAbility, monkQiPursuitDice,
  paladinHealShieldRatio, paladinSmiteConfig, rangerHunterMarkChance, sporesDetonateBonus,
  subclassAllyDamaged, subclassApplyStatus, subclassBadgesOf, subclassCastSpell, subclassCombatStart,
  subclassCrit, subclassDamaged, subclassHeal, subclassHit, subclassKill, subclassOnBardFateRescue,
  subclassOnTriumphConsumed, subclassTurnEnd, subclassTurnStart, wufuPoiseStatusId,
  xianshiMaxSwordIntent, xianshiSwordChaseConfig,
} from './subclassTriggers'
import type { Rng } from './rng'
import type { Effect } from './types'
import type { Combatant, CombatState, FlankKind, StatusInstance } from './combat'

export type WufuActionKind = 'attack' | 'skill' | 'non_attack'

export interface CombatPassiveState {
  /** 戰士【戰意】：當前「乘勝」層數（下次攻擊命中 +2、傷害 +20%） */
  triumphStacks?: number
  /** 戰士【戰意】：本回合已觸發獲得乘勝次數（上限 2） */
  triumphGainedTurn?: number
  /** 野蠻人【血怒沸騰】：當前血怒層數（0–5，每層攻擊力 +10%、全傷 +8%） */
  bloodRageStacks?: number
  /** 聖騎士【聖誓懲戒】：戰鬥開始獲得「誓言」 */
  oathActive?: boolean
  /** 遊俠【獵物弱點】：戰鬥開始獲得「弱點探知」 */
  weaknessSenseActive?: boolean
  /** 遊俠【獵物弱點】：本回合已觸發標記判定的目標 id */
  hunterMarkTargetsTurn?: string[]
  /** 遊蕩者【致命破綻】：本回合暴擊回 AP＋流血已觸發次數（上限 2） */
  critProcTurn?: number
  /** 武僧【行雲流水】：本回合命中疊加的「流勢」層數（0–5，回合結束清零） */
  flowStacks?: number
  /** 武僧【行雲流水】：本回合是否已觸發「勁氣追擊」 */
  qiPursuitUsedTurn?: boolean
  /** 法師【奧術回響】：「奧術充能」層數（0–9） */
  arcaneCharges?: number
  /** 法師【奧術回響】：下個法術額外釋放一次（達 3、6 層觸發） */
  arcaneEchoReady?: boolean
  /** 法師【奧術回響】：「奧術爆發」——下次耗環法術必定幸運一擊（達 9 層觸發） */
  arcaneBurstReady?: boolean
  /** 牧師【神恩傳導】：本回合是否已觸發連鎖治療／淨化 */
  graceUsedTurn?: boolean
  /** 德魯伊【自然蔓延】：本回合已引爆過 DoT 的目標 id */
  spreadDetonatedTurn?: string[]
  /** 吟遊詩人【命運協奏】：「命運音符」枚數（0–3，逸聞學院上限 4） */
  fateNotes?: number
  /** 吟遊詩人【命運協奏】：本回合是否已觸發過音符翻盤 */
  fateUsedTurn?: boolean
  /** 武夫【剛柔破勢】：上一次行動類型 */
  lastActionKind?: WufuActionKind
  /** 武夫【剛柔破勢】：本回合是否已觸發過破勢 */
  poiseUsedTurn?: boolean
  /** 仙術師【五行相生】：上一次主動造成的傷害屬性 */
  lastDamageType?: string
  /** 仙術師【五行相生】：當前凝聚的「御劍劍意」道數（0–3，御劍劍修上限 4） */
  swordIntent?: number
  /** 仙術師【五行相生】：本回合是否已觸發劍氣追傷 */
  swordIntentUsedTurn?: boolean
  /** 防超模護欄：本回合透過主職／衍生子職業被動額外獲得的 AP 累計（硬上限 <= 2） */
  passiveBonusApTurn?: number
  /** 5E 衍生子職業：本回合各里程碑觸發次數（每回合開始重置） */
  subProcsTurn?: Record<string, number>
  /** 5E 衍生子職業：本場戰鬥各里程碑觸發次數 */
  subProcsCombat?: Record<string, number>
  /** 5E 衍生子職業：可序列化戰鬥動態狀態（戰術骰、影步蓄勢、符籙計數等） */
  subState?: Record<string, number | boolean | string>
  /** Phase 5：裝備觸發詞條與套裝的本回合觸發次數 */
  gearProcsTurn?: Record<string, number>
  /** Phase 5：裝備觸發詞條與套裝的本場戰鬥觸發次數 */
  gearProcsCombat?: Record<string, number>
}

export interface PassiveBadge {
  key: string
  label: string
  title: string
  tone: 'buff' | 'ready' | 'charge'
}

export interface TriggerDamageRoll {
  amount: number
  type: string
  weapon: boolean
  pierce?: boolean
}

export interface TriggerHost {
  isActive: (c: Combatant) => boolean
  isDying: (c: Combatant) => boolean
  controls: (c: Combatant) => Set<string>
  alliesOf?: (combat: CombatState, c: Combatant) => Combatant[]
  foesOf?: (combat: CombatState, c: Combatant) => Combatant[]
  rollDice: (rng: Rng, dice: string, mult?: number) => number
  /** 命中時附帶的額外屬性傷害骰（納入同批 3D 白色附加屬性骰齊投，未提供時退回 rollDice） */
  rollBonusDamageDice?: (rng: Rng, dice: string, mult: number, meta: { element: string; label: string }) => number
  savingThrow?: (rng: Rng, target: Combatant, attr: AttrId, dc: number, combat?: CombatState, effects?: Effect[]) => { success: boolean }
  pushTarget?: (combat: CombatState, actor: Combatant, target: Combatant, dist: number, effects: Effect[], rng: Rng) => void
  retreatSelf?: (combat: CombatState, actor: Combatant, from: Combatant, dist: number, effects: Effect[]) => void
  freeFollowUpAttack?: (combat: CombatState, rng: Rng, actor: Combatant, target: Combatant, mult: number, effects: Effect[]) => void
  addThreat?: (c: Combatant, amount: number) => void
  inflict: (
    target: Combatant,
    inst: StatusInstance,
    effects: Effect[],
    ctx?: { combat: CombatState; rng: Rng; source: Combatant | null; skipTriggers?: boolean },
  ) => boolean
  dealDamage: (
    combat: CombatState,
    rng: Rng,
    attacker: Combatant | null,
    target: Combatant,
    rolls: TriggerDamageRoll[],
    effects: Effect[],
    opts?: { mult?: number; half?: boolean; dot?: boolean; crit?: boolean; aoe?: boolean; noFlank?: boolean; ignorePhysicalDr?: boolean; skipTriggers?: boolean },
  ) => number
  heal: (
    combat: CombatState,
    rng: Rng,
    healer: Combatant | null,
    target: Combatant,
    amount: number,
    effects: Effect[],
    opts?: { isTriggered?: boolean },
  ) => number
  pushLog: (combat: CombatState, actorId: string, action: string, effects: Effect[], targetId?: string) => void
  summon?: (combat: CombatState, rng: Rng, caster: Combatant, spec: SummonDef, effects: Effect[], actionLabel?: string) => Combatant[]
}

function psOf(c: Combatant): CombatPassiveState {
  return (c.passiveState ??= {})
}

// ---- 防超模核心工具：統一 AP 返還與臨時護盾上限 ----

const PASSIVE_BONUS_AP_CAP_PER_TURN = 2

/**
 * 統一的戰鬥內額外 AP 返還收口（封堵所有被動／裝備／技能旁路漏洞）：
 * - 全程強制 actor.ap <= min(actor.apMax, combatRules.ap.max ?? 9)（僅 time_stop 等傳入 allowOverMax 除外）
 * - 全程強制 actor.apGainedTurn <= combatRules.ap.max_bonus_ap_per_turn (4)
 * - 當 source === 'passive' 時，額外強制 passiveState.passiveBonusApTurn <= 2
 */
export function grantBonusAp(
  actor: Combatant,
  amount: number,
  opts: { source?: 'passive' | 'gear' | 'skill'; allowOverMax?: number; overrideTurnCap?: number } = {},
): number {
  if (!actor || amount <= 0) return 0
  const globalApMax = combatRules.ap.max ?? 9
  const hardApMax = opts.overrideTurnCap !== undefined
    ? actor.apMax + (opts.allowOverMax ?? 0)
    : Math.min(globalApMax, actor.apMax + (opts.allowOverMax ?? 0))
  const roomAp = Math.max(0, hardApMax - actor.ap)
  if (roomAp <= 0) return 0

  const turnCap = opts.overrideTurnCap ?? (combatRules.ap.max_bonus_ap_per_turn ?? 4)
  const gainedTurn = actor.apGainedTurn ?? 0
  let roomTurn = Math.max(0, turnCap - gainedTurn)
  if (roomTurn <= 0) return 0

  const isPassive = opts.source === 'passive'
  if (isPassive) {
    const ps = psOf(actor)
    const passiveUsed = ps.passiveBonusApTurn ?? 0
    roomTurn = Math.min(roomTurn, Math.max(0, PASSIVE_BONUS_AP_CAP_PER_TURN - passiveUsed))
    if (roomTurn <= 0) return 0
  }

  const actual = Math.min(amount, roomAp, roomTurn)
  if (actual <= 0) return 0
  actor.ap += actual
  actor.apGainedTurn = gainedTurn + actual
  if (isPassive) {
    const ps = psOf(actor)
    ps.passiveBonusApTurn = (ps.passiveBonusApTurn ?? 0) + actual
  }
  return actual
}

/**
 * 統一的臨時生命護盾（TempHP）賦予工具（遵循 5E 不疊加原則與防死鎖硬上限）：
 * - 一般可刷新來源：封頂 Math.round(target.maxHp * 0.35)
 * - 每戰 1 次大招來源（ultimate: true）：封頂 Math.round(target.maxHp * 0.50)
 * - 預設 mode = 'max'（取較大值）；充能型護盾（如奧術結界、聖誓溢盾）可用 mode = 'add' 但仍嚴格封頂於 cap
 */
export function grantTempShield(
  target: Combatant,
  amount: number,
  opts: { mode?: 'max' | 'add'; capRatio?: number; ultimate?: boolean } = {},
): number {
  if (!target || amount <= 0) return 0
  const capRatio = opts.capRatio ?? (opts.ultimate ? 0.5 : 0.35)
  const cap = Math.max(1, Math.round(target.maxHp * capRatio))
  const before = target.tempHp
  let next: number
  if (opts.mode === 'add') {
    next = Math.max(before, Math.min(cap, before + amount))
  } else {
    const cappedGain = Math.min(cap, amount)
    next = Math.max(before, cappedGain)
  }
  target.tempHp = next
  return Math.max(0, next - before)
}

/** 判斷戰鬥單位是否啟用了指定主職業的核心機制被動（純 5E 單主職鎖定） */
export function hasClassPassive(c: Pick<Combatant, 'classId'> | null | undefined, classId: string): boolean {
  if (!c) return false
  return c.classId === classId
}

/** 列出戰鬥單位當前啟動的職業核心被動 id */
export function activeCombatPassives(c: Pick<Combatant, 'classId'>): string[] {
  if (c.classId && classPassiveDef(c.classId)) return [c.classId]
  return []
}

// ---- 野蠻人【血怒沸騰】 ----

/** 生命低於 60% 獲 1 層，此後每少 10% 再疊 1 層（上限 5 層） */
export function calcBloodRageStacks(hp: number, maxHp: number): number {
  if (maxHp <= 0 || hp <= 0) return 0
  const ratio = hp / maxHp
  if (ratio >= 0.6) return 0
  return Math.min(5, 1 + Math.floor((0.6 - ratio) / 0.1 + 1e-9))
}

export function syncBloodRage(c: Combatant, effects?: Effect[]): number {
  if (!hasClassPassive(c, 'barbarian')) return 0
  const ps = psOf(c)
  const prev = ps.bloodRageStacks ?? 0
  const next = calcBloodRageStacks(c.hp, c.maxHp)
  ps.bloodRageStacks = next
  if (effects && next !== prev) {
    if (next > 0) {
      effects.push({ type: 'note', target: c.id, text: `【血怒沸騰】血怒 ${next} 層（增傷 +${next * 10}%、減傷 +${next * 8}%）` })
    } else if (prev > 0) {
      effects.push({ type: 'note', target: c.id, text: '【血怒沸騰】生命回升至 60% 以上，血怒平息' })
    }
  }
  return next
}

/** 野蠻人血怒帶來的全增傷加成（每層 +10%，併入 offenseMult） */
export function bloodRageOffenseBonus(c: Combatant | null | undefined): number {
  if (!c || !hasClassPassive(c, 'barbarian')) return 0
  const stacks = c.passiveState?.bloodRageStacks ?? calcBloodRageStacks(c.hp, c.maxHp)
  return stacks * 0.1
}

/** 野蠻人血怒帶來的全減傷比例（每層 +8%，併入 defenseMult，上限 40%） */
export function bloodRageDamageReduction(c: Combatant | null | undefined): number {
  if (!c || !hasClassPassive(c, 'barbarian')) return 0
  const stacks = c.passiveState?.bloodRageStacks ?? calcBloodRageStacks(c.hp, c.maxHp)
  return stacks * 0.08
}

// ---- 開戰與回合生命週期 ----

export function triggerCombatStart(combat: CombatState, host: TriggerHost, rng?: Rng) {
  for (const c of combat.combatants) {
    const hasPassives = activeCombatPassives(c).length > 0
    const hasSubclass = !!c.subclass
    const hasGearSets = (c.gearSets?.length ?? 0) > 0
    if (!hasPassives && !hasSubclass && !hasGearSets) continue
    const ps = psOf(c)
    const effects: Effect[] = []
    if (hasClassPassive(c, 'paladin')) {
      ps.oathActive = true
      const ratioPct = Math.round(paladinHealShieldRatio(c) * 100)
      effects.push({ type: 'note', target: c.id, text: `【聖誓懲戒】獲得「誓言」（治療附帶 ${ratioPct}% 臨時護盾，持盾命中附帶神聖傷）` })
    }
    if (hasClassPassive(c, 'ranger')) {
      ps.weaknessSenseActive = true
      const pct = Math.round(rangerHunterMarkChance(c) * 100)
      effects.push({ type: 'note', target: c.id, text: `【獵物弱點】獲得「弱點探知」（命中帶負面目標 ${pct}% 掛獵人標記）` })
    }
    if (hasClassPassive(c, 'bard')) {
      const maxNotes = bardMaxNotes(c)
      ps.fateNotes = Math.min(maxNotes, (ps.fateNotes ?? 0) + 1)
      effects.push({ type: 'note', target: c.id, text: `【命運協奏】獲得 1 枚「命運音符」（目前 ${ps.fateNotes}/${maxNotes}）` })
    }
    if (hasClassPassive(c, 'barbarian')) {
      syncBloodRage(c, effects)
    }
    if (hasSubclass && rng) {
      subclassCombatStart(combat, c, rng, effects, host)
    }
    if (hasGearSets) {
      runGearCombatStart(combat, c, effects)
    }
    if (effects.length) {
      host.pushLog(combat, c.id, hasPassives || hasSubclass ? '職業與流派機制啟動' : '套裝共鳴啟動', effects)
    }
  }
  runDungeonBossCombatStart(combat, host)
}

export function triggerTurnStart(
  combat: CombatState,
  actor: Combatant,
  rng?: Rng,
  effects?: Effect[],
  host?: TriggerHost,
  prevAp?: number,
) {
  // 全隊吟遊詩人的「每回合限 1 次」在任何己方回合開始時刷新，確保每位隊友主動回合都有機會獲救
  if (actor.side === 'party') {
    for (const u of combat.combatants) {
      if (u.side === 'party' && hasClassPassive(u, 'bard') && u.passiveState) {
        u.passiveState.fateUsedTurn = false
      }
    }
  }
  if (actor.passiveState) {
    actor.passiveState.passiveBonusApTurn = 0
    actor.passiveState.subProcsTurn = {}
  }
  if (rng && effects && host) {
    runGearTurnStart(combat, actor, rng, effects, host)
  } else if (actor.passiveState?.gearProcsTurn) {
    actor.passiveState.gearProcsTurn = {}
  }
  if (activeCombatPassives(actor).length > 0) {
    const ps = psOf(actor)
    ps.triumphGainedTurn = 0
    ps.hunterMarkTargetsTurn = []
    ps.critProcTurn = 0
    ps.flowStacks = 0
    ps.qiPursuitUsedTurn = false
    ps.graceUsedTurn = false
    ps.spreadDetonatedTurn = []
    ps.poiseUsedTurn = false
    ps.swordIntentUsedTurn = false
    if (hasClassPassive(actor, 'barbarian')) {
      syncBloodRage(actor)
    }
  }
  if (actor.subclass && rng && effects && host) {
    subclassTurnStart(combat, actor, rng, effects, host, prevAp)
  }
}

export function triggerTurnEnd(
  actor: Combatant,
  combat?: CombatState,
  rng?: Rng,
  effects?: Effect[],
  host?: TriggerHost,
) {
  if (actor.passiveState && hasClassPassive(actor, 'monk')) {
    actor.passiveState.flowStacks = 0
    actor.passiveState.qiPursuitUsedTurn = false
  }
  if (actor.subclass && combat && rng && effects && host) {
    subclassTurnEnd(combat, actor, rng, effects, host)
  }
}

// ---- 攻擊前與暴擊閾值修正 ----

/** 遊蕩者【致命破綻】暴擊閾值額外降低值（永久 -1；受控／劣勢／夾擊／本輪未行動再 -2） */
export function rogueCritBonus(
  combat: CombatState | undefined,
  actor: Combatant,
  target: Combatant,
  flank: FlankKind,
  targetControls: Set<string>,
): { bonus: number; situational: boolean } {
  if (!hasClassPassive(actor, 'rogue')) return { bonus: 0, situational: false }
  const hasControl = targetControls.size > 0 || target.statuses.some((s) => s.id === 'prone' || s.id === 'rooted' || s.id === 'entangled')
  const hasDisadv = target.statuses.some((s) => {
    const d = statusDef(s.id)
    return !!d.disadvantage?.length || !!d.attacked_advantage
  })
  const isFlanked = flank === 'side' || flank === 'back'
  const notActedYet = !!combat && !(combat.actedThisRound ?? []).includes(target.id)
  const situational = hasControl || hasDisadv || isFlanked || notActedYet
  return { bonus: 1 + (situational ? 2 : 0), situational }
}

/** 戰士【戰意】：消耗 1 層「乘勝」（命中 +2、傷害 +20%）；同步觸發戰鬥大師 Lv.11 精算連環 */
export function consumeTriumph(actor: Combatant, effects?: Effect[]): { hitBonus: number; dmgMult: number } | null {
  if (!hasClassPassive(actor, 'fighter')) return null
  const ps = actor.passiveState
  if (!ps || (ps.triumphStacks ?? 0) <= 0) return null
  ps.triumphStacks = (ps.triumphStacks ?? 1) - 1
  subclassOnTriumphConsumed(actor, effects)
  return { hitBonus: 2, dmgMult: 1.2 }
}

/** 查詢戰士是否有可用乘勝（預判顯示用，不消耗） */
export function hasTriumphReady(actor: Combatant): boolean {
  return hasClassPassive(actor, 'fighter') && (actor.passiveState?.triumphStacks ?? 0) > 0
}

/** 武夫【剛柔破勢】：判斷本次普攻或戰技是否進入「破勢」（無視 100% 物理 DR） */
export function isWufuPoiseTriggered(actor: Combatant, curKind: 'attack' | 'skill'): boolean {
  if (!hasClassPassive(actor, 'wufu')) return false
  const ps = actor.passiveState
  if (!ps || ps.poiseUsedTurn) return false
  const prev = ps.lastActionKind
  if (!prev) return false
  return prev === 'non_attack' || (curKind === 'attack' && prev === 'skill') || (curKind === 'skill' && prev === 'attack')
}

export function recordWufuAction(actor: Combatant, kind: WufuActionKind) {
  if (!hasClassPassive(actor, 'wufu')) return
  psOf(actor).lastActionKind = kind
}

// ---- 法師【奧術回響】 ----

/** 判斷本次耗環法術是否觸發「奧術爆發」（必定幸運一擊） */
export function consumeArcaneBurst(actor: Combatant, a: AbilityDef, isEcho: boolean): boolean {
  if (isEcho || a.type !== 'spell' || !hasClassPassive(actor, 'wizard')) return false
  const ps = actor.passiveState
  if (!ps?.arcaneBurstReady) return false
  ps.arcaneBurstReady = false
  return true
}

/**
 * 施放消耗環位法術／戲法時處理【奧術回響】＋裝備觸發＋子職業施法鉤子
 */
export function triggerOnCastSpell(
  actor: Combatant,
  a: AbilityDef,
  castCircle: number,
  effects: Effect[],
  isEcho: boolean,
  rng?: Rng,
  ctx?: { combat?: CombatState; host?: TriggerHost; dealtDamage?: boolean; target?: Combatant | null; targets?: Combatant[] },
): { missileCircle?: number } {
  if (isEcho) return {}
  if (a.type === 'spell' && rng) {
    runGearOnCast(actor, rng, effects)
  }
  let subMissileCircle: number | undefined
  if (actor.subclass && rng && ctx?.combat && ctx?.host) {
    const res = subclassCastSpell(
      ctx.combat,
      actor,
      a,
      castCircle,
      { dealtDamage: ctx.dealtDamage, target: ctx.target, targets: ctx.targets },
      rng,
      effects,
      ctx.host,
    )
    if (res?.missileCircle) subMissileCircle = res.missileCircle
  }
  if (a.type !== 'spell' || !hasClassPassive(actor, 'wizard')) {
    return subMissileCircle ? { missileCircle: subMissileCircle } : {}
  }
  const ps = psOf(actor)
  const next = (ps.arcaneCharges ?? 0) + 1
  if (next >= 9) {
    ps.arcaneCharges = 0
    ps.arcaneBurstReady = true
    effects.push({ type: 'note', target: actor.id, text: '【奧術回響】奧術充能達 9 層！充能歸零，獲得「奧術爆發」（下次耗環法術必定幸運一擊）' })
    return {}
  }
  ps.arcaneCharges = next
  if (next === 3 || next === 6) {
    const circle = Math.max(1, castCircle)
    effects.push({ type: 'note', target: actor.id, text: `【奧術回響】奧術充能達 ${next} 層！免費激發 1 次 ${circle} 環「奧術飛彈」` })
    return { missileCircle: circle }
  }
  return {}
}

// ---- 吟遊詩人【命運協奏】 ----

export interface FateRescueResult {
  triggered: boolean
  rescued: boolean
  bonus: number
  bardId?: string
  bardName?: string
  allyApGained?: number
}

/**
 * 隊友主動回合擲出低骰（d20 原始骰 2–6；大失敗 1 無效）導致空刀或豁免失敗時，
 * 消耗己方詩人 1 枚「命運音符」追加 +1d6 命運補正；翻盤成功回復 1 AP（受 grantBonusAp 護欄約束，每回合限 1 次）。
 */
export function tryBardFateRescue(
  combat: CombatState | undefined,
  rng: Rng,
  roller: Combatant,
  natural: number,
  total: number,
  dc: number,
  host: TriggerHost,
  effects?: Effect[],
): FateRescueResult {
  if (!combat || roller.side !== 'party') return { triggered: false, rescued: false, bonus: 0 }
  const activeId = combat.order[combat.turn]
  const activeUnit = combat.combatants.find((c) => c.id === activeId)
  if (!activeUnit || activeUnit.side !== 'party') return { triggered: false, rescued: false, bonus: 0 }
  if (natural <= 1 || natural > 6 || total >= dc) return { triggered: false, rescued: false, bonus: 0 }

  const candidates = combat.combatants.filter(
    (u) => u.side === 'party' && host.isActive(u) && hasClassPassive(u, 'bard') && (u.passiveState?.fateNotes ?? 0) > 0 && !u.passiveState?.fateUsedTurn,
  )
  if (!candidates.length) return { triggered: false, rescued: false, bonus: 0 }
  const bard = candidates.find((u) => u.id === roller.id) ?? candidates[0]!
  const ps = psOf(bard)
  ps.fateNotes = Math.max(0, (ps.fateNotes ?? 1) - 1)
  ps.fateUsedTurn = true
  const bonus = host.rollDice(rng, '1d6', 1)
  const rescued = total + bonus >= dc
  let allyApGained = 0
  if (rescued) {
    grantBonusAp(bard, 1, { source: 'passive' })
    allyApGained = subclassOnBardFateRescue(bard, roller, effects)
  }
  return { triggered: true, rescued, bonus, bardId: bard.id, bardName: bard.name, allyApGained }
}

// ---- 仙術師【五行相生】 ----

export interface XianshiShiftResult {
  mult: number
  additiveBonus: number
  shifted: boolean
}

/** 主傷害結算前檢查【五行相生】：傷害屬性異於上次時 +20% 傷害（五行符籙宗改為加算 +25%）並凝 1 道「御劍劍意」 */
export function applyXianshiShift(
  attacker: Combatant | null,
  primaryType: string,
  effects: Effect[],
): XianshiShiftResult {
  if (!attacker || !hasClassPassive(attacker, 'xianshi')) return { mult: 1, additiveBonus: 0, shifted: false }
  const ps = psOf(attacker)
  const prev = ps.lastDamageType
  ps.lastDamageType = primaryType
  if (prev && prev !== primaryType) {
    const maxI = xianshiMaxSwordIntent(attacker)
    ps.swordIntent = Math.min(maxI, (ps.swordIntent ?? 0) + 1)
    const fulu = fuluFiveElementConfig(attacker)
    if (fulu) {
      const readyNow = fulu.trackShift()
      const pct = Math.round((fulu.additiveBonus ?? 0.25) * 100)
      effects.push({
        type: 'note',
        target: attacker.id,
        text: `【相生符法】五行流轉加算傷害 +${pct}%，凝聚 1 道御劍劍意（${ps.swordIntent}/${maxI}）${readyNow ? '，靈符節流就緒！' : ''}`,
      })
      return { mult: 1, additiveBonus: fulu.additiveBonus ?? 0.25, shifted: true }
    }
    effects.push({
      type: 'note',
      target: attacker.id,
      text: `【五行相生】屬性流轉傷害 +20%，凝聚 1 道御劍劍意（${ps.swordIntent}/${maxI}）`,
    })
    return { mult: 1.2, additiveBonus: 0, shifted: true }
  }
  return { mult: 1, additiveBonus: 0, shifted: false }
}

// ---- 命中後統一觸發器 onHit & onCrit ----

export function triggerOnHit(
  combat: CombatState,
  rng: Rng,
  actor: Combatant,
  target: Combatant,
  ctx: {
    crit: boolean
    poiseActive: boolean
    dealtDamage?: number
    effects: Effect[]
    ability?: AbilityDef
    damageTypes?: string[]
    flank?: FlankKind
    isAoe?: boolean
    xianshiShifted?: boolean
  },
  host: TriggerHost,
) {
  if (target.side === actor.side) return
  const { crit, poiseActive, effects } = ctx
  let qiPursuitTriggered = false

  // 1. 聖騎士【聖誓懲戒】：持護盾（或復仇聖騎打誓敵）命中附帶神聖傷
  if (hasClassPassive(actor, 'paladin') && host.isActive(target)) {
    const smite = paladinSmiteConfig(actor, target)
    if (smite.canTrigger) {
      let holy = host.rollBonusDamageDice
        ? host.rollBonusDamageDice(rng, smite.dice, 1, { element: 'radiant', label: '聖誓懲戒' })
        : host.rollDice(rng, smite.dice, 1)
      if (smite.extraUnholyDice) {
        holy += host.rollDice(rng, smite.extraUnholyDice, 1)
      }
      host.dealDamage(combat, rng, actor, target, [{ amount: holy, type: 'radiant', weapon: false }], effects, { noFlank: true, skipTriggers: true })
      effects.push({
        type: 'note',
        target: target.id,
        text: `【聖誓懲戒】命中附帶 ${smite.dice}${smite.extraUnholyDice ? `+${smite.extraUnholyDice}` : ''} 神聖傷害`,
      })
    }
  }

  // 2. 遊俠【獵物弱點】：命中帶有 Debuff 的敵人時自動掛「獵人標記」（每目標每回合限 1 次；獵人 Lv.3 必中）
  if (hasClassPassive(actor, 'ranger') && host.isActive(target)) {
    const ps = psOf(actor)
    const marked = (ps.hunterMarkTargetsTurn ??= [])
    const hasDebuff = target.statuses.some((s) => statusDef(s.id).kind === 'debuff')
    if (hasDebuff && !marked.includes(target.id)) {
      marked.push(target.id)
      if (rng.next() < rangerHunterMarkChance(actor)) {
        host.inflict(target, { id: 'hunter_mark', turns: 2, source: actor.id }, effects, { combat, rng, source: actor })
        effects.push({ type: 'note', target: target.id, text: '【獵物弱點】觸發弱點探知，附加「獵人標記」（易傷 +15%）' })
      }
    }
  }

  // 3. 武夫【剛柔破勢】：破勢命中掛「震盪」（氣脈宗 Lv.7 升「封脈滯氣」；暴擊改「倒地」1 回合）
  if (poiseActive && hasClassPassive(actor, 'wufu')) {
    const ps = psOf(actor)
    ps.poiseUsedTurn = true
    if (host.isActive(target)) {
      if (crit) {
        host.inflict(target, { id: 'prone', turns: 1, source: actor.id }, effects, { combat, rng, source: actor })
        effects.push({ type: 'note', target: target.id, text: '【剛柔破勢】無視物理 DR 並以暴擊震倒目標（倒地 1 回合）' })
      } else {
        const stId = wufuPoiseStatusId(actor)
        host.inflict(target, { id: stId, turns: 1, source: actor.id }, effects, { combat, rng, source: actor })
        effects.push({
          type: 'note',
          target: target.id,
          text: stId === 'meridian_seal'
            ? '【點穴截脈】無視物理 DR 並附加「封脈滯氣」（命中 -2、AP -1、沉默）'
            : '【剛柔破勢】無視物理 DR 並附加「震盪」（下回合命中 -2）',
        })
      }
    }
  }

  // 4. 遊蕩者【致命破綻】：每次觸發暴擊立刻回 1 AP（受 grantBonusAp 護欄約束）並掛 2 回合「流血」（每回合限 2 次）
  if (crit && hasClassPassive(actor, 'rogue')) {
    const ps = psOf(actor)
    if ((ps.critProcTurn ?? 0) < 2) {
      ps.critProcTurn = (ps.critProcTurn ?? 0) + 1
      const gained = grantBonusAp(actor, 1, { source: 'passive' })
      if (host.isActive(target)) {
        host.inflict(target, { id: 'bleeding', turns: 2, source: actor.id }, effects, { combat, rng, source: actor })
      }
      effects.push({
        type: 'note',
        target: actor.id,
        text: `【致命破綻】暴擊回復 ${gained} AP 並施加流血（${ps.critProcTurn}/2）`,
      })
    }
  }

  // 5. 吟遊詩人【命運協奏】：觸發暴擊時積攢 1 枚「命運音符」（上限 3／逸聞 4）
  if (crit && hasClassPassive(actor, 'bard')) {
    const ps = psOf(actor)
    const maxNotes = bardMaxNotes(actor)
    if ((ps.fateNotes ?? 0) < maxNotes) {
      ps.fateNotes = (ps.fateNotes ?? 0) + 1
      effects.push({ type: 'note', target: actor.id, text: `【命運協奏】暴擊積攢 1 枚「命運音符」（${ps.fateNotes}/${maxNotes}）` })
    }
  }

  // 6. 武僧【行雲流水】：同回合每次命中疊 1 層流勢（上限 5）；滿 3 層免費追加無視物理 DR 的勁氣追擊（每回合 1 次）
  if (hasClassPassive(actor, 'monk')) {
    const ps = psOf(actor)
    ps.flowStacks = Math.min(5, (ps.flowStacks ?? 0) + 1)
    if (ps.flowStacks >= 3 && !ps.qiPursuitUsedTurn && host.isActive(target)) {
      ps.qiPursuitUsedTurn = true
      qiPursuitTriggered = true
      const attrBonus = Math.max(mod(actor.attrs.dex), mod(actor.attrs.fai))
      const chaseDice = monkQiPursuitDice(actor)
      const qiRoll = host.rollBonusDamageDice
        ? host.rollBonusDamageDice(rng, chaseDice, 1, { element: 'bludgeoning', label: '勁氣追擊' })
        : host.rollDice(rng, chaseDice, 1)
      const qiDmg = Math.max(1, qiRoll + attrBonus)
      host.dealDamage(combat, rng, actor, target, [{ amount: qiDmg, type: 'bludgeoning', weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: true,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: `【行雲流水】流勢滿 3 層！免費追加無視物理 DR 的「勁氣追擊」（${chaseDice}）` })
    }
  }

  // 7. 仙術師【五行相生】：持有御劍劍意時，攻擊命中飛出對應道數的劍氣追傷（每回合限 1 次）
  if (hasClassPassive(actor, 'xianshi') && host.isActive(target)) {
    const ps = psOf(actor)
    const intent = ps.swordIntent ?? 0
    if (intent > 0 && !ps.swordIntentUsedTurn) {
      ps.swordIntentUsedTurn = true
      const cfg = xianshiSwordChaseConfig(actor)
      const formula = `${intent}d${cfg.dieSides}`
      const swordDmg = host.rollBonusDamageDice
        ? host.rollBonusDamageDice(rng, formula, 1, { element: 'force', label: '御劍飛劍' })
        : host.rollDice(rng, formula, 1)
      host.dealDamage(combat, rng, actor, target, [{ amount: swordDmg, type: 'force', weapon: false }], effects, {
        noFlank: true,
        ignorePhysicalDr: cfg.ignoreDr,
        skipTriggers: true,
      })
      effects.push({ type: 'note', target: target.id, text: `【五行相生】${intent} 道御劍劍意齊鳴，飛劍追擊 ${swordDmg} 點奧術傷害` })
    }
  }

  // 8. 5E 衍生子職業 onHit & onCrit 觸發鉤子
  if (actor.subclass) {
    const a = ctx.ability
    const isMelee = isMeleeAbility(actor, a)
    const isRanged = !isMelee
    const hitInfo = {
      ability: a,
      crit,
      poiseActive,
      dealtDamage: ctx.dealtDamage ?? 0,
      damageTypes: ctx.damageTypes ?? [actor.weapon.type],
      isMelee,
      isRanged,
      isAoe: !!ctx.isAoe,
      flank: ctx.flank ?? 'front',
      qiPursuitTriggered,
      xianshiShifted: !!ctx.xianshiShifted,
    }
    subclassHit(combat, actor, target, hitInfo, rng, effects, host)
    if (crit) {
      subclassCrit(combat, actor, target, hitInfo, rng, effects, host)
    }
  }

  // 9. Phase 5：裝備觸發詞條與套裝（on_hit / on_crit / on_action_echo）
  runGearOnHit(combat, rng, actor, target, { crit, dealtDamage: ctx.dealtDamage ?? 0, effects }, host)
  // 10. 地牢層主專屬命中機制
  runDungeonBossOnHit(combat, rng, actor, target, { dealtDamage: ctx.dealtDamage ?? 0, effects }, host)
}

// ---- 受擊觸發器 onDamaged ----

export function triggerOnDamaged(
  combat: CombatState,
  rng: Rng,
  attacker: Combatant | null,
  target: Combatant,
  effects: Effect[],
  host: TriggerHost,
  hitMeta?: { damageTypes?: string[]; flank?: FlankKind; dmg?: number; isMelee?: boolean; isAoe?: boolean; wardAbsorbed?: number },
) {
  const dmg = hitMeta?.dmg ?? 1
  const isMelee = !!hitMeta?.isMelee
  const isAoe = !!hitMeta?.isAoe
  subclassDamaged(combat, target, attacker, dmg, { isMelee, isAoe, wardAbsorbed: hitMeta?.wardAbsorbed }, rng, effects, host)
  subclassAllyDamaged(combat, target, attacker, dmg, { isAoe, preIntercept: false }, rng, effects, host)
  runGearOnDamaged(combat, rng, attacker, target, effects, host)
  runDungeonBossOnDamaged(
    combat,
    rng,
    attacker,
    target,
    { damageTypes: hitMeta?.damageTypes ?? [], flank: hitMeta?.flank ?? 'front', effects },
    host,
  )
}

// ---- 擊殺觸發器 onKill ----

export function triggerOnKill(
  combat: CombatState,
  attacker: Combatant | null,
  target: Combatant,
  effects: Effect[],
  rng?: Rng,
  host?: TriggerHost,
) {
  runDungeonBossOnAllyDeath(combat, target, effects, rng, host)
  if (!attacker || attacker.side === target.side) return
  if (hasClassPassive(attacker, 'fighter')) {
    const ps = psOf(attacker)
    if ((ps.triumphGainedTurn ?? 0) < 2) {
      ps.triumphGainedTurn = (ps.triumphGainedTurn ?? 0) + 1
      ps.triumphStacks = (ps.triumphStacks ?? 0) + 1
      effects.push({
        type: 'note',
        target: attacker.id,
        text: `【戰意】擊敗 ${target.name}，獲得 1 層「乘勝」（下次攻擊命中 +2、傷害 +20%，目前 ${ps.triumphStacks} 層）`,
      })
    }
  }
  if (attacker.subclass && rng && host) {
    subclassKill(combat, attacker, target, rng, effects, host)
  }
  if (rng && host) {
    runGearOnKill(combat, rng, attacker, effects, host)
  }
}

// ---- 治療觸發器 onHeal ----

export function triggerOnHeal(
  combat: CombatState,
  rng: Rng,
  healer: Combatant | null,
  target: Combatant,
  rawAmount: number,
  effects: Effect[],
  host: TriggerHost,
  isTriggered = false,
  overflow = 0,
) {
  // 受療後即時同步野蠻人血怒
  syncBloodRage(target, effects)

  if (!healer || rawAmount <= 0 || target.side !== healer.side) return

  // 1. 聖騎士【聖誓懲戒】：治療額外賦予臨時生命護盾（奉獻之誓升至 45%，統一封頂 35% 最大生命）
  if (hasClassPassive(healer, 'paladin')) {
    const ratio = paladinHealShieldRatio(healer)
    const shieldGain = Math.max(1, Math.round(rawAmount * ratio))
    const added = grantTempShield(target, shieldGain, { mode: 'add', capRatio: 0.35 })
    if (added > 0) {
      effects.push({ type: 'note', target: target.id, text: `【聖誓懲戒】誓言庇佑，獲得 ${added} 點臨時生命護盾` })
    }
  }

  // 2. 牧師【神恩傳導】：為隊友治療時連鎖恢復另一名血量比例最低隊友（生命領域升至 40%，每回合限 1 次）
  if (!isTriggered && hasClassPassive(healer, 'cleric')) {
    const ps = psOf(healer)
    if (!ps.graceUsedTurn) {
      const others = combat.combatants.filter(
        (u) => u.side === healer.side && u.id !== target.id && !u.fled && (host.isActive(u) || host.isDying(u)),
      )
      if (others.length) {
        others.sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)))
        const lowest = others[0]!
        const chainAmt = Math.max(1, Math.round(rawAmount * clericChainHealRatio(healer)))
        ps.graceUsedTurn = true
        host.heal(combat, rng, healer, lowest, chainAmt, effects, { isTriggered: true })
        effects.push({ type: 'note', target: lowest.id, text: `【神恩傳導】連鎖回復 ${lowest.name} ${chainAmt} 點生命` })
      }
    }
  }

  // 3. 5E 衍生子職業治療鉤子（受祝醫者、聖恩溢盾、純潔聖輝淨化等）
  if (healer.subclass) {
    subclassHeal(combat, healer, target, rawAmount, overflow, isTriggered, rng, effects, host)
  }

  // 4. Phase 5：裝備治療觸發詞條（聖恩淨護）
  if (!isTriggered) {
    runGearOnHeal(healer, target, rng, effects)
  }
}

// ---- 施加狀態觸發器 onApplyStatus ----

export function triggerOnApplyStatus(
  combat: CombatState,
  rng: Rng,
  source: Combatant | null,
  target: Combatant,
  statusId: string,
  effects: Effect[],
  host: TriggerHost,
  ability?: AbilityDef,
) {
  if (!source || !statusId) return
  const def = statusDef(statusId)

  // 1. 牧師【神恩傳導】：為隊友施加正面 Buff 時淨化另一名最低血量隊友 1 負面
  if (def.kind === 'buff' && target.side === source.side && hasClassPassive(source, 'cleric')) {
    const ps = psOf(source)
    if (!ps.graceUsedTurn) {
      const cleanable = (u: Combatant) => u.statuses.filter((s) => statusDef(s.id).kind === 'debuff' && !statusDef(s.id).no_cleanse)
      const others = combat.combatants.filter(
        (u) => u.side === source.side && u.id !== target.id && !u.fled && (host.isActive(u) || host.isDying(u)) && cleanable(u).length > 0,
      )
      if (others.length) {
        others.sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)))
        const lowest = others[0]!
        const debuffs = cleanable(lowest)
        const picked = rng.pick(debuffs)
        lowest.statuses = lowest.statuses.filter((s) => s !== picked)
        ps.graceUsedTurn = true
        effects.push({ type: 'status_remove', target: lowest.id, status: statusDef(picked.id).name })
        effects.push({ type: 'note', target: lowest.id, text: `【神恩傳導】淨化 ${lowest.name} 身上的「${statusDef(picked.id).name}」` })
      }
    }
  }

  // 2. 德魯伊【自然蔓延】：對敵人施加負面狀態時若已有 ≥2 種負面則提前引爆全部 DoT
  if (def.kind === 'debuff' && target.side !== source.side && hasClassPassive(source, 'druid') && host.isActive(target)) {
    const ps = psOf(source)
    const done = (ps.spreadDetonatedTurn ??= [])
    if (!done.includes(target.id)) {
      const debuffs = target.statuses.filter((s) => statusDef(s.id).kind === 'debuff')
      if (debuffs.length >= 2) {
        const dotStatuses = debuffs.filter((s) => !!statusDef(s.id).dot)
        if (dotStatuses.length > 0) {
          done.push(target.id)
          const detMult = sporesDetonateBonus(source, effects)
          const rolls: TriggerDamageRoll[] = []
          for (const s of dotStatuses) {
            const d = statusDef(s.id).dot!
            const dmg = host.rollDice(rng, d.dice, 1) + (s.dice ? host.rollDice(rng, s.dice, 1) : 0)
            rolls.push({ amount: dmg, type: d.type, weapon: false })
          }
          const total = host.dealDamage(combat, rng, source, target, rolls, effects, {
            mult: detMult,
            dot: true,
            noFlank: true,
            skipTriggers: true,
          })
          effects.push({
            type: 'note',
            target: target.id,
            text: `【自然蔓延】引爆目標身上 ${dotStatuses.length} 種持續傷害（共 ${total} 點，不消耗持續回合）`,
          })
        }
      }
    }
  }

  // 3. 吟遊詩人【命運協奏】：施加控制或心靈減益時積攢 1 枚「命運音符」（上限 3／逸聞 4）
  if (def.kind === 'debuff' && target.side !== source.side && hasClassPassive(source, 'bard')) {
    const isControl = !!def.control || statusId === 'prone' || statusId === 'dancing'
    const isPsychic = !!ability?.damage?.some((d) => d.type === 'psychic') || statusId === 'mocked' || statusId === 'frightened' || statusId === 'dazed'
    if (isControl || isPsychic) {
      const ps = psOf(source)
      const maxNotes = bardMaxNotes(source)
      if ((ps.fateNotes ?? 0) < maxNotes) {
        ps.fateNotes = (ps.fateNotes ?? 0) + 1
        effects.push({ type: 'note', target: source.id, text: `【命運協奏】施加控制／心靈減益，積攢 1 枚「命運音符」（${ps.fateNotes}/${maxNotes}）` })
      }
    }
  }

  // 4. 5E 衍生子職業狀態鉤子
  if (source.subclass) {
    subclassApplyStatus(combat, source, target, statusId, ability, rng, effects, host)
  }
}

// ---- 戰鬥 UI 狀態徽章 ----

export function passiveBadgesOf(c: Combatant): PassiveBadge[] {
  const out: PassiveBadge[] = []
  const ps = c.passiveState
  if (hasClassPassive(c, 'fighter') && (ps?.triumphStacks ?? 0) > 0) {
    out.push({ key: 'triumph', label: `乘勝 ×${ps!.triumphStacks}`, title: '【戰意】下次攻擊命中 +2、傷害 +20%', tone: 'ready' })
  }
  if (hasClassPassive(c, 'barbarian')) {
    const stacks = ps?.bloodRageStacks ?? calcBloodRageStacks(c.hp, c.maxHp)
    if (stacks > 0) {
      out.push({ key: 'blood_rage', label: `血怒 ×${stacks}`, title: `【血怒沸騰】增傷 +${stacks * 10}%、減傷 +${stacks * 8}%`, tone: 'charge' })
    }
  }
  if (hasClassPassive(c, 'paladin') && ps?.oathActive) {
    const pct = Math.round(paladinHealShieldRatio(c) * 100)
    out.push({ key: 'oath', label: '誓言', title: `【聖誓懲戒】治療附帶 ${pct}% 護盾；持盾命中附神聖傷`, tone: 'buff' })
  }
  if (hasClassPassive(c, 'ranger') && ps?.weaknessSenseActive) {
    const pct = Math.round(rangerHunterMarkChance(c) * 100)
    out.push({ key: 'weakness', label: '弱點探知', title: `【獵物弱點】命中帶負面目標 ${pct}% 掛獵人標記（易傷 +15%）`, tone: 'buff' })
  }
  if (hasClassPassive(c, 'monk') && (ps?.flowStacks ?? 0) > 0) {
    out.push({ key: 'flow', label: `流勢 ${ps!.flowStacks}/3`, title: '【行雲流水】本回合滿 3 層觸發無視物理 DR 勁氣追擊', tone: ps!.flowStacks! >= 3 ? 'ready' : 'charge' })
  }
  if (hasClassPassive(c, 'wizard')) {
    if (ps?.arcaneBurstReady) {
      out.push({ key: 'arcane_burst', label: '奧術爆發', title: '【奧術回響】下次消耗環位法術必定幸運一擊', tone: 'ready' })
    }
    if ((ps?.arcaneCharges ?? 0) > 0) {
      out.push({ key: 'arcane_charge', label: `奧術充能 ${ps!.arcaneCharges}/9`, title: '【奧術回響】3、6 層激發同環數奧術飛彈，9 層化為必暴奧術爆發', tone: 'charge' })
    }
  }
  if (hasClassPassive(c, 'bard') && (ps?.fateNotes ?? 0) > 0) {
    out.push({ key: 'fate_notes', label: `命運音符 ×${ps!.fateNotes}`, title: '【命運協奏】隊友低骰 (2–6) 失敗時自動耗 1 枚補 +1d6，翻盤回 1 AP', tone: 'charge' })
  }
  if (hasClassPassive(c, 'wufu') && !ps?.poiseUsedTurn && ps?.lastActionKind) {
    const nextHint = ps.lastActionKind === 'non_attack' ? '任意攻擊觸發破勢' : ps.lastActionKind === 'attack' ? '接戰技觸發破勢' : '接普攻觸發破勢'
    out.push({ key: 'poise', label: '剛柔蓄勢', title: `【剛柔破勢】${nextHint}（無視物理 DR＋震盪／暴擊倒地）`, tone: 'ready' })
  }
  if (hasClassPassive(c, 'xianshi') && (ps?.swordIntent ?? 0) > 0) {
    const cfg = xianshiSwordChaseConfig(c)
    out.push({ key: 'sword_intent', label: `劍意 ×${ps!.swordIntent}`, title: `【五行相生】已凝聚 ${ps!.swordIntent} 道御劍劍意，命中追擊 ${ps!.swordIntent}d${cfg.dieSides} 奧術劍氣`, tone: 'charge' })
  }
  for (const b of subclassBadgesOf(c)) {
    out.push(b)
  }
  for (const setId of c.gearSets ?? []) {
    const s = gearSetDef(setId)
    if (s) out.push({ key: `set_${setId}`, label: `套裝・${s.name}`, title: s.desc, tone: 'buff' })
  }
  for (const b of dungeonBossBadgesOf(c)) {
    out.push(b)
  }
  if (c.bossState) {
    if (c.bossState.phaseShield > 0 && c.bossState.shieldWindowTurns > 0) {
      out.push({
        key: 'boss_phase_shield',
        label: `相位護盾 ${c.bossState.phaseShield}`,
        title: `剩餘 ${c.bossState.shieldWindowTurns} 回合內擊碎護盾可觸發「破防震盪」（易傷 +25%、AP -1）`,
        tone: 'charge',
      })
    }
    if (c.bossState.brokenTurns > 0) {
      out.push({
        key: 'boss_broken',
        label: `破防震盪 ${c.bossState.brokenTurns}T`,
        title: '相位護盾已擊破！全屬性易傷 +25%',
        tone: 'ready',
      })
    }
  }
  return out
}

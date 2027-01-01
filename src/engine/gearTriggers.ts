// Phase 5：終局世界 Boss 裝備與高階鍛造觸發詞條 & 2 件套套裝系統（接入 combatTriggers.ts）。

import gearTriggersJson from '@data/rules/gear_triggers.json'
import { enemies, statusDef, type AffinityMap, type Mods } from './data'
import type { Rng } from './rng'
import type { Character, Effect, GearSlot, GearSpec } from './types'
import type { Combatant, CombatState } from './combat'
import { grantBonusAp, grantTempShield, type TriggerHost } from './combatTriggers'

export type GearTriggerHook =
  | 'on_hit'
  | 'on_crit'
  | 'on_cast'
  | 'on_heal'
  | 'on_damaged'
  | 'on_kill'
  | 'on_turn_start'
  | 'on_action_echo'

export interface GearTriggerDef {
  id: string
  name: string
  hook: GearTriggerHook
  desc: string
  chance?: number
  damage?: { dice: string; type: string }
  bonus_kinds?: string[]
  status?: string
  turns?: number
  lifesteal_ratio?: number
  ap_gain?: number
  shield?: number
  heal?: number
  heal_ratio?: number
  cleanse_chance?: number
  hp_below?: number
  per_turn?: number
  per_combat?: number
}

export interface GearSetDef {
  id: string
  name: string
  pieces_required: number
  desc: string
  passive_mods?: Partial<Mods>
  passive_resist?: AffinityMap
  passive_offense?: AffinityMap
  combat_start_shield?: number
  hook: GearTriggerHook
  chance?: number
  damage?: { dice: string; type: string }
  status?: string
  turns?: number
  lifesteal_ratio?: number
  ap_gain?: number
  heal_ratio?: number
  per_turn?: number
}

export interface GearTriggerRules {
  version: number
  triggers: Record<string, GearTriggerDef>
  sets: Record<string, GearSetDef>
  craft_infusion: {
    min_tier: number
    qualities: string[]
    by_element: Record<string, string>
    by_slot_fallback: Record<string, string[]>
  }
}

export const gearTriggerRules = gearTriggersJson as unknown as GearTriggerRules

export function gearTriggerDef(id: string): GearTriggerDef | undefined {
  return gearTriggerRules.triggers[id]
}

export function gearSetDef(id: string): GearSetDef | undefined {
  return gearTriggerRules.sets[id]
}

/** 統計角色已穿戴裝備中的所有觸發詞條與已激活套裝（2 件套生效） */
export function collectEquippedTriggersAndSets(c: Pick<Character, 'gear'>): {
  triggers: string[]
  setCounts: Record<string, number>
  activeSets: GearSetDef[]
} {
  const triggerSet = new Set<string>()
  const setCounts: Record<string, number> = {}
  for (const g of Object.values(c.gear ?? {})) {
    if (!g?.spec) continue
    for (const t of g.spec.triggers ?? []) {
      if (gearTriggerRules.triggers[t]) triggerSet.add(t)
    }
    if (g.spec.setId && gearTriggerRules.sets[g.spec.setId]) {
      setCounts[g.spec.setId] = (setCounts[g.spec.setId] ?? 0) + 1
    }
  }
  const activeSets = Object.entries(setCounts)
    .filter(([id, cnt]) => cnt >= (gearTriggerRules.sets[id]?.pieces_required ?? 2))
    .map(([id]) => gearTriggerRules.sets[id]!)
  return { triggers: [...triggerSet], setCounts, activeSets }
}

/** 計算所有已激活套裝帶來的常駐面板加成（合入 gearBonuses） */
export function activeSetStaticBonuses(c: Pick<Character, 'gear'>): {
  mods: Mods
  resist: AffinityMap
  offense: AffinityMap
  activeSets: GearSetDef[]
} {
  const { activeSets } = collectEquippedTriggersAndSets(c)
  const mods: Mods = {}
  const resist: AffinityMap = {}
  const offense: AffinityMap = {}
  for (const s of activeSets) {
    for (const [k, v] of Object.entries(s.passive_mods ?? {})) {
      if (v) mods[k as keyof Mods] = (mods[k as keyof Mods] ?? 0) + v
    }
    for (const [k, v] of Object.entries(s.passive_resist ?? {})) {
      if (v) resist[k] = Math.round(((1 + (resist[k] ?? 0)) * (1 + v) - 1) * 1000) / 1000
    }
    for (const [k, v] of Object.entries(s.passive_offense ?? {})) {
      if (v) offense[k] = Math.round(((offense[k] ?? 0) + v) * 1000) / 1000
    }
  }
  return { mods, resist, offense, activeSets }
}

/** 高階鍛造（Tier >= 5 且 epic/legendary）自動賦能 1 條戰鬥觸發詞條 */
export function rollCraftTrigger(
  slot: GearSlot | string,
  tier: number,
  rarity: string,
  elements: string[],
  rng: Rng,
): string | undefined {
  const cfg = gearTriggerRules.craft_infusion
  if (tier < cfg.min_tier || !cfg.qualities.includes(rarity)) return undefined
  for (const el of elements) {
    const mapped = cfg.by_element[el]
    if (mapped && gearTriggerRules.triggers[mapped]) return mapped
  }
  const bucket =
    slot === 'ring_1' || slot === 'ring_2' ? 'ring'
      : slot === 'main_hand' || slot === 'off_hand' || slot === 'body' || slot === 'accessory' ? slot
        : 'body'
  const pool = cfg.by_slot_fallback[bucket] ?? cfg.by_slot_fallback.body ?? []
  const valid = pool.filter((id) => !!gearTriggerRules.triggers[id])
  return valid.length ? rng.pick(valid) : undefined
}

/** 單件裝備的觸發詞條與套裝摘要文字（給 describeGear 與 UI 顯示） */
export function describeGearTriggersAndSet(spec: Pick<GearSpec, 'triggers' | 'setId'>): string[] {
  const lines: string[] = []
  for (const id of spec.triggers ?? []) {
    const t = gearTriggerRules.triggers[id]
    if (t) lines.push(`觸發【${t.name}】：${t.desc}`)
  }
  if (spec.setId) {
    const s = gearTriggerRules.sets[spec.setId]
    if (s) lines.push(`套裝【${s.name}】${s.desc}`)
  }
  return lines
}

// ---- 戰鬥中的裝備詞條與套裝觸發執行器 ----

function getTriggerCounters(c: Combatant) {
  const ps = (c.passiveState ??= {})
  const turn = (ps.gearProcsTurn ??= {})
  const combat = (ps.gearProcsCombat ??= {})
  return { turn, combat }
}

function canProc(c: Combatant, key: string, perTurn?: number, perCombat?: number): boolean {
  const { turn, combat } = getTriggerCounters(c)
  if (perTurn !== undefined && (turn[key] ?? 0) >= perTurn) return false
  if (perCombat !== undefined && (combat[key] ?? 0) >= perCombat) return false
  return true
}

function markProc(c: Combatant, key: string) {
  const { turn, combat } = getTriggerCounters(c)
  turn[key] = (turn[key] ?? 0) + 1
  combat[key] = (combat[key] ?? 0) + 1
}

export function resetGearTurnCounters(actor: Combatant) {
  if (actor.passiveState?.gearProcsTurn) {
    actor.passiveState.gearProcsTurn = {}
  }
}

export function runGearCombatStart(combat: CombatState, c: Combatant, effects: Effect[]) {
  void combat
  for (const setId of c.gearSets ?? []) {
    const s = gearTriggerRules.sets[setId]
    if (!s?.combat_start_shield) continue
    const added = grantTempShield(c, s.combat_start_shield, { mode: 'max', capRatio: 0.35 })
    if (added > 0) {
      effects.push({
        type: 'note',
        target: c.id,
        text: `✨ 套裝【${s.name}】激活：開戰獲得 ${added} 點護盾`,
      })
    }
  }
}

export function runGearTurnStart(combat: CombatState, actor: Combatant, rng: Rng, effects: Effect[], host: TriggerHost) {
  resetGearTurnCounters(actor)
  for (const tid of actor.gearTriggers ?? []) {
    const t = gearTriggerRules.triggers[tid]
    if (!t || t.hook !== 'on_turn_start') continue
    if (t.heal && actor.hp < actor.maxHp) {
      host.heal(combat, rng, actor, actor, t.heal, effects, { isTriggered: true })
    }
    let shieldAdded = 0
    if (t.shield) {
      shieldAdded = grantTempShield(actor, t.shield, { mode: 'add', capRatio: 0.35 })
    }
    effects.push({
      type: 'note',
      target: actor.id,
      text: `✨ 詞條【${t.name}】：回復 ${t.heal ?? 0} HP 並獲得 ${shieldAdded} 點護盾`,
    })
  }
}

export function runGearOnHit(
  combat: CombatState,
  rng: Rng,
  actor: Combatant,
  target: Combatant,
  opts: { crit: boolean; dealtDamage: number; effects: Effect[] },
  host: TriggerHost,
) {
  const { crit, dealtDamage, effects } = opts
  const targetKind = target.defId ? enemies[target.defId]?.kind : undefined

  for (const tid of actor.gearTriggers ?? []) {
    const t = gearTriggerRules.triggers[tid]
    if (!t) continue
    if (t.hook !== 'on_hit' && !(crit && t.hook === 'on_crit')) continue
    if (!canProc(actor, `t:${tid}`, t.per_turn, t.per_combat)) continue
    if (t.chance !== undefined && !rng.chance(t.chance)) continue
    markProc(actor, `t:${tid}`)

    if (t.lifesteal_ratio && dealtDamage > 0) {
      const healAmt = Math.max(2, Math.round(dealtDamage * t.lifesteal_ratio))
      host.heal(combat, rng, actor, actor, healAmt, effects, { isTriggered: true })
      effects.push({ type: 'note', target: actor.id, text: `✨ 詞條【${t.name}】吸取 ${healAmt} HP` })
    }
    if (t.ap_gain) {
      const gained = grantBonusAp(actor, t.ap_gain, { source: 'gear' })
      if (gained > 0) effects.push({ type: 'note', target: actor.id, text: `✨ 詞條【${t.name}】回復 ${gained} AP` })
    }
    if (t.damage && host.isActive(target)) {
      let dmg = host.rollDice(rng, t.damage.dice)
      if (t.bonus_kinds && targetKind && t.bonus_kinds.includes(targetKind)) dmg *= 2
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: t.damage.type, weapon: false }], effects, { noFlank: true, skipTriggers: true })
      effects.push({ type: 'note', target: target.id, text: `✨ 詞條【${t.name}】追傷` })
    }
    if (t.status && host.isActive(target)) {
      host.inflict(target, { id: t.status, turns: t.turns ?? 2, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
    }
  }

  // 套裝效果
  for (const setId of actor.gearSets ?? []) {
    const s = gearTriggerRules.sets[setId]
    if (!s) continue
    const match = s.hook === 'on_hit' || (crit && s.hook === 'on_crit') || s.hook === 'on_action_echo'
    if (!match) continue
    if (!canProc(actor, `s:${setId}`, s.per_turn)) continue
    if (s.chance !== undefined && !rng.chance(s.chance)) continue
    markProc(actor, `s:${setId}`)

    if (s.ap_gain) {
      const gained = grantBonusAp(actor, s.ap_gain, { source: 'gear' })
      if (gained > 0) effects.push({ type: 'note', target: actor.id, text: `✨ 套裝【${s.name}】時序回溯：返還 ${gained} AP` })
    }
    if (s.lifesteal_ratio && dealtDamage > 0) {
      const healAmt = Math.max(3, Math.round(dealtDamage * s.lifesteal_ratio))
      host.heal(combat, rng, actor, actor, healAmt, effects, { isTriggered: true })
      effects.push({ type: 'note', target: actor.id, text: `✨ 套裝【${s.name}】血月汲取 ${healAmt} HP` })
    }
    if (s.damage && host.isActive(target)) {
      const dmg = host.rollDice(rng, s.damage.dice)
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: s.damage.type, weapon: false }], effects, { noFlank: true, skipTriggers: true })
      effects.push({ type: 'note', target: target.id, text: `✨ 套裝【${s.name}】追加傷害` })
    }
    if (s.status && host.isActive(target)) {
      host.inflict(target, { id: s.status, turns: s.turns ?? 2, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
    }
  }
}

export function runGearOnCast(actor: Combatant, rng: Rng, effects: Effect[]) {
  for (const tid of actor.gearTriggers ?? []) {
    const t = gearTriggerRules.triggers[tid]
    if (!t || t.hook !== 'on_cast') continue
    if (!canProc(actor, `t:${tid}`, t.per_turn, t.per_combat)) continue
    markProc(actor, `t:${tid}`)
    if (t.shield) {
      const added = grantTempShield(actor, t.shield, { mode: 'add', capRatio: 0.35 })
      if (added > 0) effects.push({ type: 'note', target: actor.id, text: `✨ 詞條【${t.name}】獲得 ${added} 點護盾` })
    }
  }
  for (const setId of actor.gearSets ?? []) {
    const s = gearTriggerRules.sets[setId]
    if (!s || s.hook !== 'on_action_echo') continue
    if (!canProc(actor, `s:${setId}`, s.per_turn)) continue
    if (s.chance !== undefined && !rng.chance(s.chance)) continue
    markProc(actor, `s:${setId}`)
    if (s.ap_gain) {
      const gained = grantBonusAp(actor, s.ap_gain, { source: 'gear' })
      if (gained > 0) effects.push({ type: 'note', target: actor.id, text: `✨ 套裝【${s.name}】時序回溯：施法返還 ${gained} AP` })
    }
  }
}

export function runGearOnHeal(healer: Combatant | null, target: Combatant, rng: Rng, effects: Effect[]) {
  if (!healer) return
  for (const tid of healer.gearTriggers ?? []) {
    const t = gearTriggerRules.triggers[tid]
    if (!t || t.hook !== 'on_heal') continue
    if (!canProc(healer, `t:${tid}`, t.per_turn, t.per_combat)) continue
    markProc(healer, `t:${tid}`)
    if (t.shield) {
      const added = grantTempShield(target, t.shield, { mode: 'add', capRatio: 0.35 })
      if (added > 0) effects.push({ type: 'note', target: target.id, text: `✨ 詞條【${t.name}】賦予 ${added} 點淨護護盾` })
    }
    if (t.cleanse_chance && rng.chance(t.cleanse_chance)) {
      const idx = target.statuses.findIndex((s) => {
        const d = statusDef(s.id)
        return d.kind === 'debuff' && !d.no_cleanse
      })
      if (idx >= 0) {
        const [removed] = target.statuses.splice(idx, 1)
        effects.push({ type: 'status_remove', target: target.id, status: statusDef(removed!.id).name })
      }
    }
  }
}

export function runGearOnDamaged(
  combat: CombatState,
  rng: Rng,
  attacker: Combatant | null,
  target: Combatant,
  effects: Effect[],
  host: TriggerHost,
) {
  if (!host.isActive(target)) return
  for (const tid of target.gearTriggers ?? []) {
    const t = gearTriggerRules.triggers[tid]
    if (!t || t.hook !== 'on_damaged') continue
    if (t.hp_below !== undefined && target.hp / Math.max(1, target.maxHp) > t.hp_below) continue
    if (!canProc(target, `t:${tid}`, t.per_turn, t.per_combat)) continue
    markProc(target, `t:${tid}`)
    if (t.shield) {
      const added = grantTempShield(target, t.shield, { mode: 'add', capRatio: 0.35 })
      if (added > 0) effects.push({ type: 'note', target: target.id, text: `🛡️ 詞條【${t.name}】觸發：獲得 ${added} 點護盾` })
    }
    if (t.damage && attacker && attacker.id !== target.id && host.isActive(attacker)) {
      const dmg = host.rollDice(rng, t.damage.dice)
      host.dealDamage(combat, rng, target, attacker, [{ amount: dmg, type: t.damage.type, weapon: false }], effects, { noFlank: true, skipTriggers: true })
      effects.push({ type: 'note', target: attacker.id, text: `✨ 詞條【${t.name}】反震傷害` })
    }
  }
  for (const setId of target.gearSets ?? []) {
    const s = gearTriggerRules.sets[setId]
    if (!s || s.hook !== 'on_damaged') continue
    if (!canProc(target, `s:${setId}`, s.per_turn)) continue
    markProc(target, `s:${setId}`)
    if (s.damage && attacker && attacker.id !== target.id && host.isActive(attacker)) {
      const dmg = host.rollDice(rng, s.damage.dice)
      host.dealDamage(combat, rng, target, attacker, [{ amount: dmg, type: s.damage.type, weapon: false }], effects, { noFlank: true, skipTriggers: true })
      if (s.status && host.isActive(attacker)) {
        host.inflict(attacker, { id: s.status, turns: s.turns ?? 2, source: target.id }, effects, { combat, rng, source: target, skipTriggers: true })
      }
      effects.push({ type: 'note', target: attacker.id, text: `❄️ 套裝【${s.name}】反震霜潮` })
    }
  }
}

export function runGearOnKill(
  combat: CombatState,
  rng: Rng,
  attacker: Combatant | null,
  effects: Effect[],
  host: TriggerHost,
) {
  if (!attacker || !host.isActive(attacker)) return
  for (const tid of attacker.gearTriggers ?? []) {
    const t = gearTriggerRules.triggers[tid]
    if (!t || t.hook !== 'on_kill') continue
    if (!canProc(attacker, `t:${tid}`, t.per_turn, t.per_combat)) continue
    markProc(attacker, `t:${tid}`)
    const gained = t.ap_gain ? grantBonusAp(attacker, t.ap_gain, { source: 'gear' }) : 0
    if (t.heal_ratio) {
      const amt = Math.max(5, Math.round(attacker.maxHp * t.heal_ratio))
      host.heal(combat, rng, attacker, attacker, amt, effects, { isTriggered: true })
    }
    effects.push({ type: 'note', target: attacker.id, text: `🔥 詞條【${t.name}】斬殺激勵：AP +${gained}` })
  }
  for (const setId of attacker.gearSets ?? []) {
    const s = gearTriggerRules.sets[setId]
    if (!s || s.hook !== 'on_kill') continue
    if (!canProc(attacker, `s:${setId}`, s.per_turn)) continue
    markProc(attacker, `s:${setId}`)
    const gained = s.ap_gain ? grantBonusAp(attacker, s.ap_gain, { source: 'gear' }) : 0
    if (s.heal_ratio) {
      const amt = Math.max(5, Math.round(attacker.maxHp * s.heal_ratio))
      host.heal(combat, rng, attacker, attacker, amt, effects, { isTriggered: true })
    }
    effects.push({ type: 'note', target: attacker.id, text: `✨ 套裝【${s.name}】破曉凱歌：AP +${gained}` })
  }
}

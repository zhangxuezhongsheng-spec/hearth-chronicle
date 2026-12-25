// 角色詳情的戰鬥加值與來源（character.ts 的 combatBonuses）：和開戰時的算法一樣
import { describe, expect, it } from 'vitest'
import { apRegenFor, combatBonuses, mod, proficiency, attrsOf, weaponFor } from '@/engine/character'
import { abilities, armorDef, evolutionAffixById } from '@/engine/data'
import { gearBonuses, gearSummary } from '@/engine/gear'
import { gearTriggerDef, runGearOnCast, runGearOnHit, runGearOnKill } from '@/engine/gearTriggers'
import { Rng } from '@/engine/rng'
import { affixFitsAbility, candidateAffixesFor, resolveEvolvedAbility, validateEvolutionSelection } from '@/engine/skillEvolution'
import { newGame } from '@/engine/state'
import { fieldCombatBonuses, startCombat } from '@/engine/combat'
import { enterLocation } from '@/engine/grid'

describe('combat bonuses in the character sheet', () => {
  it('adds up proficiency, attributes, armor, gear, perks and meals, and names each source', () => {
    const state = newGame({ name: '北眺', race: 'human', classId: 'ranger', seed: 4, birthplace: 'soriel' })
    enterLocation(state)
    const pc = state.party[0]!
    pc.status = [...(pc.status ?? []), 'honed']
    const b = combatBonuses(pc)
    const w = weaponFor(pc)
    expect(b.hit.parts[0]).toEqual({ src: '熟練', v: proficiency(pc.level) })
    expect(b.hit.total).toBe(proficiency(pc.level) + mod(attrsOf(pc)[w.attr]) + (gearBonuses(pc).mods.hit ?? 0))
    const evadeBase = Math.floor(mod(attrsOf(pc).dex) / 2) + armorDef(pc.armor).evade + (gearBonuses(pc).mods.evade ?? 0)
    expect(b.evade.total).toBe(evadeBase)
    // 磨利：戰鬥傷害 +1，來源寫「狀態」
    expect(b.damage.parts).toContainEqual({ src: '狀態', v: 1 })
    // 和開戰時的角色一樣（迴避：防具 + 修正）
    const combat = startCombat(state, [['goblin', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    expect(me.armorEvade + (me.baseMods?.evade ?? 0) + Math.floor(mod(me.attrs.dex) / 2)).toBe(b.evade.total)
  })

  it('counts gear toward AP regen, the same as in combat', () => {
    const state = newGame({ name: '北眺', race: 'human', classId: 'ranger', seed: 4, birthplace: 'soriel' })
    enterLocation(state)
    const pc = state.party[0]!
    pc.gear = { ...(pc.gear ?? {}), piercing_1: { name: '臍釘', spec: { base: 'navel_vigor', material: 'silver', rarity: 'rare', enchants: { mods: { ap_regen: 1 } } } } }
    const b = combatBonuses(pc)
    const gear = gearBonuses(pc).mods.ap_regen ?? 0
    expect(gear).toBeGreaterThan(0)
    expect(b.ap_regen.parts[0]).toEqual({ src: '基本', v: apRegenFor(pc.level) })
    expect(b.ap_regen.parts).toContainEqual({ src: '裝備', v: gear })
    const combat = startCombat(state, [['goblin', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    expect(me.apRegen + (me.baseMods?.ap_regen ?? 0)).toBe(b.ap_regen.total)
  })

  it('caps static gear ap_regen at gear_regen_cap (2) while keeping negative ap_regen and caps combatBonuses total at total_regen_cap (6)', () => {
    const state = newGame({ name: '北眺', race: 'human', classId: 'ranger', seed: 4, birthplace: 'soriel' })
    const pc = state.party[0]!
    pc.level = 25
    pc.gear = {
      piercing_1: { name: '極品臍釘甲', spec: { base: 'navel_vigor', material: 'starstone', rarity: 'legendary', enchants: { mods: { ap_regen: 2 } }, setId: 'set_chronos_echo' } },
      piercing_2: { name: '極品臍釘乙', spec: { base: 'navel_vigor', material: 'starstone', rarity: 'legendary', enchants: { mods: { ap_regen: 2 } }, setId: 'set_chronos_echo' } },
      underwear_bottom: { name: '極品吊襪內褲', spec: { base: 'garter_briefs', material: 'starweave', rarity: 'legendary', enchants: { mods: { ap_regen: 2 } } } },
    }
    pc.customPerks = [{ id: 'test_ap', name: '極速脈動', desc: '測試用', effects: [{ combat: { ap_regen: 3 } }] }]
    // 裝備合計原本高達 9+，應封頂為 gear_regen_cap (2)
    expect(gearBonuses(pc).mods.ap_regen).toBe(2)
    // 基本 4 + 裝備 2 + 特質 3 = 9，應封頂為 total_regen_cap (6)
    expect(combatBonuses(pc).ap_regen.total).toBe(6)

    // 負值 ap_regen 不被截斷為正數
    pc.gear = {
      ring_1: { name: '遲鈍戒', spec: { base: 'ring_guard', material: 'silver', enchants: { mods: { ap_regen: -2 } } } },
    }
    expect(gearBonuses(pc).mods.ap_regen).toBe(-2)
  })
})

describe('AP economy guards: swift_cast and gear triggers', () => {
  it('blocks swift_cast on AP-returning skills and clamps legacy evolved AP to prevent 0-net-cost loops', () => {
    const swift = evolutionAffixById.swift_cast!
    for (const id of ['battle_rhythm', 'opportunist'] as const) {
      const base = abilities[id]!
      expect(affixFitsAbility(base, swift)).toBe(false)
      expect(candidateAffixesFor(base).some((a) => a.id === 'swift_cast')).toBe(false)
      expect(validateEvolutionSelection(base, [], ['swift_cast'], 1).ok).toBe(false)
      // 舊存檔防護：即使強行傳入 swift_cast，最終 AP 消耗仍 >= 2（淨耗 >= 1）
      const legacy = resolveEvolvedAbility(base, { tier: 1, affixes: ['swift_cast'] })
      expect(legacy.ap).toBe(2)
    }
    // 非回 AP 技能仍可正常享受迅捷手法
    expect(affixFitsAbility(abilities.power_strike!, swift)).toBe(true)
    expect(resolveEvolvedAbility(abilities.power_strike!, { tier: 1, affixes: ['swift_cast'] }).ap).toBe(2)
  })

  it('caps kill_frenzy at +1 AP and prevents gear triggers/sets from overflowing apMax', () => {
    expect(gearTriggerDef('kill_frenzy')?.ap_gain).toBe(1)

    const rng = new Rng(7)
    const dummyHost = {
      isActive: () => true,
      rollDice: () => 4,
      dealDamage: () => {},
      heal: () => {},
      inflict: () => {},
    } as never
    // 未滿上限時 kill_frenzy 只回 +1 AP（不再是 +2）
    const killer = {
      id: 'pc',
      hp: 100,
      maxHp: 100,
      tempHp: 0,
      ap: 4,
      apMax: 7,
      statuses: [],
      gearTriggers: ['kill_frenzy'],
      gearSets: [],
    } as never
    const target = { id: 'e1', hp: 50, maxHp: 50, statuses: [] } as never
    runGearOnKill({ combatants: [killer, target] } as never, rng, killer, [], dummyHost)
    expect((killer as { ap: number }).ap).toBe(5)

    // 已達上限時，裝備詞條與套裝皆不得溢出 apMax
    const actor = {
      id: 'pc',
      hp: 100,
      maxHp: 100,
      tempHp: 0,
      ap: 7,
      apMax: 7,
      statuses: [],
      gearTriggers: ['crit_ap_surge', 'kill_frenzy'],
      gearSets: ['set_chronos_echo', 'set_dawn_vanguard'],
    } as never
    const combat = { combatants: [actor, target] } as never

    runGearOnHit(combat, rng, actor, target, { crit: true, dealtDamage: 20, effects: [] }, dummyHost)
    expect((actor as { ap: number }).ap).toBe(7)
    runGearOnCast(actor, rng, [])
    expect((actor as { ap: number }).ap).toBe(7)
    runGearOnKill(combat, rng, actor, [], dummyHost)
    expect((actor as { ap: number }).ap).toBe(7)
  })
})

describe('school and two-face bonuses on the character card', () => {
  it('matches what combat gives each turn when a locked leg binder triggers the bondage two-face effect', () => {
    const state = newGame({ name: '北眺', race: 'human', classId: 'ranger', seed: 4, birthplace: 'soriel', gender: '女', body: 'fem' })
    enterLocation(state)
    const pc = state.party[0]!
    pc.perks = [...(pc.perks ?? []), 'school_bondage']
    pc.gear = { ...(pc.gear ?? {}), legs: { name: '腿縛', spec: { base: 'leg_binder', material: 'leather' }, lock: 'gold' } } as never
    const field = fieldCombatBonuses(state, pc)
    const combat = startCombat(state, [['goblin', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    for (const k of ['ap_regen', 'hit', 'save', 'damage'] as const) expect(field[k].total, k).toBe((k === 'ap_regen' ? me.apRegen : 0) + (me.baseMods?.[k] ?? 0) + (k === 'hit' ? proficiency(pc.level) + mod(me.attrs[weaponFor(pc).attr]) : 0))
    // 角色卡以前沒算流派的雙面效應，會比戰鬥少
    expect(field.ap_regen.total).toBeGreaterThan(combatBonuses(pc).ap_regen.total)
  })
})

describe('weapon attribute in gear descriptions', () => {
  it('says whether a weapon uses strength or dexterity', () => {
    expect(gearSummary({ base: 'dagger', material: 'iron' })).toContain('（靈巧）')
    expect(gearSummary({ base: 'greatsword', material: 'iron' })).toMatch(/（力量、雙手）/)
  })
})

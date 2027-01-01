// Test Agent 4: 5E Subclass Edge-Cases, Progression, Retraining, Respec, NPC & Cross-Class Leak Fuzzer
// Covers all 12 combat classes × 24 5E derived subclasses.
import { describe, expect, it } from 'vitest'
import {
  apMaxFor, apRegenFor, attrsOf, baseAttrs, baseLearnable, combatBonuses, createNpc,
  gainXp, gearAffinities, learnAbility, learnable, luckyThreshold, nextBookAbility,
  setCarried, slotMaxFor, spendAttrPoint, xpToNext,
} from '@/engine/character'
import { act, currentActor, finishCombat, startCombat } from '@/engine/combat'
import {
  abilities, ATTR_IDS, attributeRules, classDef, combatClasses, geography,
  subclassRules, subclasses,
} from '@/engine/data'
import { applyEffects } from '@/engine/effects'
import { enterLocation } from '@/engine/grid'
import { generateWorldNpc } from '@/engine/npcGenerator'
import { characterFor, registerNpc } from '@/engine/npcs'
import { joinParty, pcOf } from '@/engine/party'
import { respecBlocked, respecCost, respecPoints, templeRespec } from '@/engine/respec'
import { Rng } from '@/engine/rng'
import { learnFromMentor, mentorCatalogFor, mentorLearnBlocked } from '@/engine/skillTracks'
import { newGame, commitReport } from '@/engine/state'
import {
  activeSubclassPassives, assignNpcSubclass, canLearnAbilityByClass, chooseSubclass,
  grantSubclassMilestoneAbilities, listSubclassesForClass, needsSubclassChoice,
  retrainSubclass, retrainSubclassBlocked, retrainSubclassCost, subclassChoiceBlocked,
  subclassDef, unlockedSubclassMilestones,
} from '@/engine/subclasses'
import { baseReport } from '@/engine/town'
import type { Character, GameState } from '@/engine/types'

const ALL_COMBAT_CLASS_IDS = Object.keys(combatClasses)
const ALL_SUBCLASSES = Object.values(subclasses)
const DUNGEON_LOC_ID = geography.locations.find((l) => l.type === 'dungeon')?.id ?? 'goblin_cave'

/** Verify numerical & structural invariants on a character at any level */
function assertCharacterInvariants(c: Character, context: string) {
  const attrs = attrsOf(c)
  for (const a of ATTR_IDS) {
    expect(Number.isFinite(attrs[a]), `${context}: attr ${a} is finite`).toBe(true)
    expect(Number.isNaN(attrs[a]), `${context}: attr ${a} not NaN`).toBe(false)
  }

  expect(Number.isFinite(c.maxHp), `${context}: maxHp finite`).toBe(true)
  expect(c.maxHp, `${context}: maxHp > 0`).toBeGreaterThan(0)
  expect(Number.isFinite(c.hp), `${context}: hp finite`).toBe(true)
  expect(c.hp, `${context}: hp <= maxHp`).toBeLessThanOrEqual(c.maxHp)
  expect(Number.isNaN(c.xp), `${context}: xp not NaN`).toBe(false)

  const apMax = apMaxFor(c.level, attrs)
  const apRegenBase = apRegenFor(c.level)
  const bonuses = combatBonuses(c)
  const aff = gearAffinities(c)
  const critBonus = aff.mods.crit ?? 0
  const lucky = luckyThreshold(attrs, critBonus)
  const slotMax = slotMaxFor(c.class, c.level, attrs, c.subclass)

  expect(Number.isFinite(apMax), `${context}: apMax finite`).toBe(true)
  expect(apMax, `${context}: apMax <= 9`).toBeLessThanOrEqual(9)
  expect(apMax, `${context}: apMax >= 3`).toBeGreaterThanOrEqual(3)

  expect(Number.isFinite(apRegenBase), `${context}: apRegenBase finite`).toBe(true)
  expect(apRegenBase, `${context}: apRegenBase <= 6`).toBeLessThanOrEqual(6)
  expect(Number.isFinite(bonuses.ap_regen.total), `${context}: total apRegen finite`).toBe(true)
  expect(bonuses.ap_regen.total, `${context}: total apRegen <= 6`).toBeLessThanOrEqual(6)

  expect(Number.isFinite(lucky), `${context}: luckyThreshold finite`).toBe(true)
  expect(lucky, `${context}: luckyThreshold >= 12`).toBeGreaterThanOrEqual(12)
  expect(lucky, `${context}: luckyThreshold <= 20`).toBeLessThanOrEqual(20)

  expect(c.slotsUsed.length, `${context}: slotsUsed.length <= slotMax.length`).toBeLessThanOrEqual(slotMax.length)

  // Check zero NaN across combatBonuses & gearAffinities
  for (const [k, b] of Object.entries(bonuses)) {
    expect(Number.isFinite(b.total), `${context}: combatBonuses.${k}.total finite`).toBe(true)
  }
  for (const [k, v] of Object.entries(aff.mods)) {
    expect(Number.isFinite(v ?? 0), `${context}: gearAffinities.mods.${k} finite`).toBe(true)
  }
  for (const [k, v] of Object.entries(aff.resist)) {
    expect(Number.isFinite(v), `${context}: gearAffinities.resist.${k} finite`).toBe(true)
  }
  for (const [k, v] of Object.entries(aff.offense)) {
    expect(Number.isFinite(v), `${context}: gearAffinities.offense.${k} finite`).toBe(true)
  }

  // Zero duplicate ability IDs
  expect(new Set(c.abilities).size, `${context}: no duplicate abilities`).toBe(c.abilities.length)
  if (c.loadout) {
    expect(new Set(c.loadout).size, `${context}: no duplicate loadout`).toBe(c.loadout.length)
  }
  if (c.subclassGrantedAbilities) {
    expect(new Set(c.subclassGrantedAbilities).size, `${context}: no duplicate subclassGrantedAbilities`).toBe(
      c.subclassGrantedAbilities.length,
    )
  }
}

function expectedGrantsUpTo(subclassId: string, level: number): string[] {
  const def = subclassDef(subclassId)!
  return def.milestones
    .filter((m) => m.level <= level)
    .flatMap((m) => m.grantAbilities ?? [])
}

function pickBookCantripFor(c: Character): string {
  const candidates = ['fire_bolt', 'ray_of_frost', 'sacred_flame', 'vicious_mockery', 'thorn_whip', 'produce_flame', 'guidance']
  return candidates.find((id) => abilities[id]?.type === 'cantrip' && !c.abilities.includes(id))!
}

function totalHours(state: GameState): number {
  return state.time.day * 24 + state.time.hour
}

describe('Suite 1: Full Lv.1 → Lv.20 Progression Sweep for ALL 24 Subclasses', () => {
  it('verifies 12 combat classes × 2 subclasses = 24 subclasses exist', () => {
    expect(ALL_COMBAT_CLASS_IDS.length).toBe(12)
    expect(ALL_SUBCLASSES.length).toBe(24)
    for (const clsId of ALL_COMBAT_CLASS_IDS) {
      expect(listSubclassesForClass(clsId).length).toBe(2)
    }
  })

  for (const sub of ALL_SUBCLASSES) {
    it(`${sub.parentClass} / ${sub.id} (${sub.name}): Lv.1 → Lv.20 step-by-step progression & invariants`, () => {
      const state = newGame({ name: `英雄_${sub.id}`, race: 'human', classId: sub.parentClass, seed: 100 + ALL_SUBCLASSES.indexOf(sub) })
      const pc = pcOf(state)
      const rng = new Rng(200 + ALL_SUBCLASSES.indexOf(sub))

      // Lv.1
      expect(pc.level).toBe(1)
      expect(needsSubclassChoice(pc)).toBe(false)
      expect(subclassChoiceBlocked(state, pc.id, sub.id)).toContain(`Lv.${subclassRules.unlock_level}`)
      assertCharacterInvariants(pc, `${sub.id}@Lv1`)

      // Lv.1 → Lv.2
      expect(gainXp(pc, xpToNext(pc.level), rng, true)).toBe(1)
      expect(pc.level).toBe(2)
      expect(needsSubclassChoice(pc)).toBe(false)
      expect(subclassChoiceBlocked(state, pc.id, sub.id)).toContain(`Lv.${subclassRules.unlock_level}`)
      assertCharacterInvariants(pc, `${sub.id}@Lv2`)

      // Lv.2 → Lv.3
      expect(gainXp(pc, xpToNext(pc.level), rng, true)).toBe(1)
      expect(pc.level).toBe(3)
      expect(needsSubclassChoice(pc)).toBe(true)
      expect(subclassChoiceBlocked(state, pc.id, sub.id)).toBeNull()

      // Free awakening at Lv.3 for 0 cc
      state.money_cc = 0
      chooseSubclass(state, pc.id, sub.id)
      expect(state.money_cc).toBe(0)
      expect(pc.subclass).toBe(sub.id)
      expect(needsSubclassChoice(pc)).toBe(false)

      const lv3Grants = expectedGrantsUpTo(sub.id, 3)
      expect(lv3Grants.length).toBeGreaterThan(0)
      expect(unlockedSubclassMilestones(pc).map((m) => m.level)).toEqual([3])
      expect(activeSubclassPassives(pc).map((m) => m.level)).toEqual([3])
      for (const abId of lv3Grants) {
        expect(pc.abilities).toContain(abId)
        expect(pc.subclassGrantedAbilities).toContain(abId)
      }
      assertCharacterInvariants(pc, `${sub.id}@Lv3`)

      // Step-by-step Lv.3 → Lv.20 via gainXp
      const priOrder = classDef(sub.parentClass).priority
      for (let targetLv = 4; targetLv <= 20; targetLv++) {
        const gainedLevels = gainXp(pc, xpToNext(pc.level), rng, true)
        expect(gainedLevels).toBe(1)
        expect(pc.level).toBe(targetLv)

        // Spend any gained attr points along class priority to test realistic stat scaling up to Lv.20
        while (pc.attrPoints > 0) {
          const targetAttr = priOrder.find((a) => pc.attrs[a] < attributeRules.score.max)
          if (!targetAttr) break
          spendAttrPoint(pc, targetAttr)
        }

        const expectedMilestones = [3, 7, 11, 15].filter((m) => m <= targetLv)
        expect(unlockedSubclassMilestones(pc).map((m) => m.level)).toEqual(expectedMilestones)
        expect(activeSubclassPassives(pc).map((m) => m.level)).toEqual(expectedMilestones)

        const expectedGrants = expectedGrantsUpTo(sub.id, targetLv)
        for (const abId of expectedGrants) {
          expect(pc.abilities, `${sub.id}@Lv${targetLv} missing ${abId}`).toContain(abId)
          expect(pc.subclassGrantedAbilities, `${sub.id}@Lv${targetLv} missing granted record ${abId}`).toContain(abId)
        }

        // No future milestone sc_* granted early, and zero sibling sc_*
        const scInAbilities = pc.abilities.filter((id) => id.startsWith('sc_'))
        expect(scInAbilities.sort()).toEqual([...expectedGrants].sort())

        assertCharacterInvariants(pc, `${sub.id}@Lv${targetLv}`)
      }

      // Idempotency check at Lv.20
      const again = grantSubclassMilestoneAbilities(pc, state)
      expect(again).toEqual([])
      assertCharacterInvariants(pc, `${sub.id}@Lv20-idempotent`)
    })
  }

  it('batch level jump Lv.1 → Lv.15 then awakening grants all 4 milestones and all 3 sc_* abilities cleanly', () => {
    const state = newGame({ name: '跳級測試', race: 'human', classId: 'wizard', seed: 901 })
    const pc = pcOf(state)
    const rng = new Rng(901)
    let totalXp = 0
    for (let lv = 1; lv < 15; lv++) totalXp += xpToNext(lv)
    gainXp(pc, totalXp, rng, true)
    expect(pc.level).toBe(15)
    expect(needsSubclassChoice(pc)).toBe(true)

    state.money_cc = 0
    chooseSubclass(state, pc.id, 'wizard_evocation')
    expect(state.money_cc).toBe(0)
    expect(unlockedSubclassMilestones(pc).map((m) => m.level)).toEqual([3, 7, 11, 15])
    expect(pc.subclassGrantedAbilities).toEqual(expectedGrantsUpTo('wizard_evocation', 15))
    assertCharacterInvariants(pc, 'wizard_evocation@batchLv15')
  })

  it('extreme attribute bounds (min=1 and max=30) keep apMax <= 9, apRegen <= 6, luckyThreshold in [12, 20]', () => {
    for (const score of [attributeRules.score.min, attributeRules.score.max]) {
      const state = newGame({ name: '極端測試', race: 'human', classId: 'fighter', seed: 902 })
      const pc = pcOf(state)
      pc.level = 20
      chooseSubclass(state, pc.id, 'fighter_champion')
      for (const a of ATTR_IDS) pc.attrs[a] = score
      assertCharacterInvariants(pc, `extreme_score_${score}`)
    }
  })
})

describe('Suite 2: Repeated Retraining Torture Loop (A -> B -> A -> B across all 12 classes at Lv.3, 7, 11, 15)', () => {
  const TEST_LEVELS = [3, 7, 11, 15] as const

  for (const classId of ALL_COMBAT_CLASS_IDS) {
    it(`${classId}: A -> B -> A -> B torture loop at Lv.3, Lv.7, Lv.11, Lv.15`, () => {
      const [subA, subB] = listSubclassesForClass(classId)
      expect(subA).toBeDefined()
      expect(subB).toBeDefined()

      for (const lv of TEST_LEVELS) {
        const state = newGame({ name: `轉修_${classId}_${lv}`, race: 'human', classId, seed: 300 + lv })
        enterLocation(state)
        const pc = pcOf(state)
        const rng = new Rng(300 + lv)
        while (pc.level < lv) gainXp(pc, xpToNext(pc.level), rng, true)

        // Record all main-class abilities + learn a book/tome cantrip
        const bookCantrip = pickBookCantripFor(pc)
        learnAbility(pc, bookCantrip)
        const preservedAbilities = [...pc.abilities]

        // Awaken subA for free
        chooseSubclass(state, pc.id, subA!.id)
        const aGrants = expectedGrantsUpTo(subA!.id, lv)
        const bGrants = expectedGrantsUpTo(subB!.id, lv)

        // Explicitly ensure some sc_* abilities are placed in loadout & evolvedSkills, and inflate slotsUsed
        pc.loadout = [...pc.abilities.filter((id) => abilities[id]?.type !== 'cantrip').slice(0, 2), ...aGrants.slice(0, 2)]
        pc.loadout = [...new Set(pc.loadout)]
        if (aGrants[0]) {
          pc.evolvedSkills = { [aGrants[0]]: { baseId: aGrants[0], name: '進化測試', tier: 1 } as never }
        }
        pc.slotsUsed = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]

        state.money_cc = 50_000
        const expectedCost = retrainSubclassCost(pc)
        const expectedHours = subclassRules.retrain_hours ?? 4
        const sequence = [subB!, subA!, subB!, subA!]

        for (let step = 0; step < sequence.length; step++) {
          const target = sequence[step]!
          const prev = target.id === subB!.id ? subA! : subB!
          const prevGrants = prev.id === subA!.id ? aGrants : bGrants
          const nextGrants = target.id === subA!.id ? aGrants : bGrants

          // Ensure prev sc_* appears in loadout before retrain to test loadout cleanup
          if (pc.loadout && prevGrants[0] && !pc.loadout.includes(prevGrants[0])) {
            pc.loadout = [prevGrants[0], ...pc.loadout.slice(0, 3)]
          }
          // Inflate slotsUsed again to test clamping every transition
          pc.slotsUsed = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]

          const moneyBefore = state.money_cc
          const hoursBefore = totalHours(state)

          const report = retrainSubclass(state, pc.id, target.id)
          expect(pc.subclass).toBe(target.id)
          expect(state.money_cc).toBe(moneyBefore - expectedCost)
          expect(totalHours(state) - hoursBefore).toBe(expectedHours)
          expect(report.changes.money_cc).toBe(-expectedCost)

          // 100% old branch sc_* revoked from BOTH abilities and loadout (and evolvedSkills)
          for (const oldId of prevGrants) {
            expect(pc.abilities, `${classId}@Lv${lv} step ${step}: old ${oldId} leaked in abilities`).not.toContain(oldId)
            expect(pc.loadout ?? [], `${classId}@Lv${lv} step ${step}: old ${oldId} leaked in loadout`).not.toContain(oldId)
            expect(pc.evolvedSkills?.[oldId], `${classId}@Lv${lv} step ${step}: old ${oldId} leaked in evolvedSkills`).toBeUndefined()
          }

          // 100% new branch eligible sc_* granted
          for (const newId of nextGrants) {
            expect(pc.abilities, `${classId}@Lv${lv} step ${step}: missing ${newId}`).toContain(newId)
            expect(pc.subclassGrantedAbilities, `${classId}@Lv${lv} step ${step}: missing granted ${newId}`).toContain(newId)
          }

          // Main-class + book-learned abilities NEVER deleted
          for (const keptId of preservedAbilities) {
            expect(pc.abilities, `${classId}@Lv${lv} step ${step}: lost preserved ${keptId}`).toContain(keptId)
          }

          // Zero duplicates & slotsUsed clamped
          assertCharacterInvariants(pc, `${classId}@Lv${lv}-retrain-${step}`)
        }
      }
    })
  }

  it('strictly rejects retraining during combat, outside town, insufficient funds, same subclass, cross-class, or unawakened', () => {
    const state = newGame({ name: '檢驗者', race: 'human', classId: 'fighter', seed: 400 })
    enterLocation(state)
    const pc = pcOf(state)
    pc.level = 11
    state.money_cc = 5000

    // Unawakened
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('尚未選擇')
    expect(() => retrainSubclass(state, pc.id, 'fighter_champion')).toThrow()

    chooseSubclass(state, pc.id, 'fighter_battle_master')

    // Same subclass
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_battle_master')).toContain('目前已修習')
    expect(() => retrainSubclass(state, pc.id, 'fighter_battle_master')).toThrow()

    // Cross-class subclass
    expect(retrainSubclassBlocked(state, pc.id, 'wizard_evocation')).toContain('無法跨主職業轉修')
    expect(() => retrainSubclass(state, pc.id, 'wizard_evocation')).toThrow()

    // Nonexistent subclass
    expect(retrainSubclassBlocked(state, pc.id, 'bogus_subclass')).toContain('無效')
    expect(() => retrainSubclass(state, pc.id, 'bogus_subclass')).toThrow()

    // Insufficient funds
    const cost = retrainSubclassCost(pc)
    state.money_cc = cost - 1
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('轉修費用不足')
    expect(() => retrainSubclass(state, pc.id, 'fighter_champion')).toThrow()
    state.money_cc = 5000

    // Outside town: road
    state.road = { from: 'soriel', to: 'dawnlight', totalHours: 8, elapsedHours: 2 } as never
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('城鎮')
    expect(() => retrainSubclass(state, pc.id, 'fighter_champion')).toThrow()
    delete state.road

    // Outside town: dungeon location
    const origLoc = state.location
    state.location = DUNGEON_LOC_ID
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('城鎮')
    expect(() => retrainSubclass(state, pc.id, 'fighter_champion')).toThrow()
    state.location = origLoc

    // Outside town: outskirts / dungeon layer / side area
    const origPos = state.position ? { ...state.position } : undefined
    for (const unsafeArea of [`${origLoc}/outskirts`, `${DUNGEON_LOC_ID}/layer_1`, 'side/forest_ambush']) {
      state.position = { area: unsafeArea, x: 1, y: 1 }
      expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion'), `unsafe area ${unsafeArea}`).toContain('城鎮')
      expect(() => retrainSubclass(state, pc.id, 'fighter_champion')).toThrow()
    }
    state.position = origPos

    // During combat
    startCombat(state, [['goblin', 1]])
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('戰鬥中')
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion', { free: true, ignoreTown: true })).toContain('戰鬥中')
    expect(() => retrainSubclass(state, pc.id, 'fighter_champion')).toThrow()
    delete state.combat
  })
})

describe('Suite 3: Temple Respec Interaction (respec.ts)', () => {
  it('default templeRespec (resetSubclass: false) preserves subclass & granted sc_* abilities while resetting attrs', () => {
    for (const [classId, subId] of [
      ['fighter', 'fighter_battle_master'],
      ['paladin', 'paladin_devotion'],
      ['wizard', 'wizard_evocation'],
    ] as const) {
      const state = newGame({ name: `洗點_${classId}`, race: 'human', classId, seed: 500, bonus: { str: 1, int: 1 } })
      enterLocation(state)
      const pc = pcOf(state)
      const rng = new Rng(500)
      while (pc.level < 11) gainXp(pc, xpToNext(pc.level), rng, true)
      spendAttrPoint(pc, classDef(classId).priority[0]!)
      spendAttrPoint(pc, classDef(classId).priority[1]!)

      chooseSubclass(state, pc.id, subId)
      const grantsBefore = [...(pc.subclassGrantedAbilities ?? [])]
      const chosenAtBefore = { ...pc.subclassChosenAt! }
      const base = baseAttrs(pc.class, pc.race)
      const ptsBefore = respecPoints(state, pc.id)
      expect(ptsBefore).toBeGreaterThan(0)

      state.money_cc = 50_000
      const cost = respecCost(state, pc.id)
      templeRespec(state, pc.id)

      expect(state.money_cc).toBe(50_000 - cost)
      expect(pc.attrs).toEqual(base)
      expect(pc.subclass).toBe(subId)
      expect(pc.subclassChosenAt).toEqual(chosenAtBefore)
      expect(pc.subclassGrantedAbilities).toEqual(grantsBefore)
      expect(needsSubclassChoice(pc)).toBe(false)
      for (const abId of grantsBefore) {
        expect(pc.abilities).toContain(abId)
      }
      assertCharacterInvariants(pc, `respec_keep_${classId}`)
    }
  })

  it('templeRespec with resetSubclass: true clears subclass & granted sc_* abilities and allows fresh awakening', () => {
    const state = newGame({ name: '洗點重選', race: 'human', classId: 'wizard', seed: 501, bonus: { int: 1 } })
    enterLocation(state)
    const pc = pcOf(state)
    const rng = new Rng(501)
    while (pc.level < 11) gainXp(pc, xpToNext(pc.level), rng, true)
    spendAttrPoint(pc, 'int')

    const bookCantrip = pickBookCantripFor(pc)
    learnAbility(pc, bookCantrip)
    const preserved = [...pc.abilities]

    chooseSubclass(state, pc.id, 'wizard_evocation')
    const evocGrants = expectedGrantsUpTo('wizard_evocation', 11)
    pc.loadout = [...pc.abilities.filter((id) => abilities[id]?.type !== 'cantrip').slice(0, 2), evocGrants[0]!]
    pc.slotsUsed = [1, 1, 1, 1, 1, 1, 1, 1, 1]
    state.money_cc = 50_000

    templeRespec(state, pc.id, { resetSubclass: true })

    expect(pc.subclass).toBeUndefined()
    expect(pc.subclassChosenAt).toBeUndefined()
    expect(pc.subclassGrantedAbilities).toBeUndefined()
    expect(needsSubclassChoice(pc)).toBe(true)
    for (const oldId of evocGrants) {
      expect(pc.abilities).not.toContain(oldId)
      expect(pc.loadout ?? []).not.toContain(oldId)
    }
    for (const kept of preserved) {
      expect(pc.abilities).toContain(kept)
    }
    assertCharacterInvariants(pc, 'respec_reset_wizard')

    // Fresh awakening into sibling subclass for 0 cc
    const moneyAfterRespec = state.money_cc
    chooseSubclass(state, pc.id, 'wizard_abjuration')
    expect(state.money_cc).toBe(moneyAfterRespec)
    expect(pc.subclass).toBe('wizard_abjuration')
    expect(needsSubclassChoice(pc)).toBe(false)
    for (const abId of expectedGrantsUpTo('wizard_abjuration', 11)) {
      expect(pc.abilities).toContain(abId)
      expect(pc.subclassGrantedAbilities).toContain(abId)
    }
    assertCharacterInvariants(pc, 'respec_reawaken_wizard_abjuration')
  })

  it('templeRespec with resetSubclass: true is allowed even when respecPoints === 0 (base attrs)', () => {
    const state = newGame({ name: '零點洗子職', race: 'human', classId: 'rogue', seed: 502 })
    enterLocation(state)
    const pc = pcOf(state)
    pc.level = 7
    chooseSubclass(state, pc.id, 'rogue_assassin')
    state.money_cc = 50_000

    expect(respecPoints(state, pc.id)).toBe(0)
    expect(respecBlocked(state, pc.id)).toContain('沒有可以重新分配')
    expect(respecBlocked(state, pc.id, { resetSubclass: true })).toBeUndefined()

    templeRespec(state, pc.id, { resetSubclass: true })
    expect(pc.subclass).toBeUndefined()
    expect(needsSubclassChoice(pc)).toBe(true)
    chooseSubclass(state, pc.id, 'rogue_swashbuckler')
    expect(pc.subclass).toBe('rogue_swashbuckler')
  })

  it('companion templeRespec preserves or clears subclass according to resetSubclass flag', () => {
    const state = newGame({ name: '隊長', race: 'human', classId: 'fighter', seed: 503 })
    enterLocation(state)
    state.money_cc = 100_000
    const rng = new Rng(503)
    const rec = generateWorldNpc(state, rng, { kind: 'adventurer', class: 'cleric', level: 7, location: state.location })
    registerNpc(state, rec)
    const comp = joinParty(state, rec, 'voluntary')
    expect(comp.subclass).toBeDefined()
    const origSub = comp.subclass!

    // Default keeps subclass
    templeRespec(state, comp.id)
    expect(comp.subclass).toBe(origSub)
    for (const abId of expectedGrantsUpTo(origSub, 7)) {
      expect(comp.abilities).toContain(abId)
    }

    // With resetSubclass: true clears subclass and allows re-awakening
    templeRespec(state, comp.id, { resetSubclass: true })
    expect(comp.subclass).toBeUndefined()
    expect(needsSubclassChoice(comp)).toBe(true)
    const otherSub = listSubclassesForClass('cleric').find((s) => s.id !== origSub)!
    chooseSubclass(state, comp.id, otherSub.id)
    expect(comp.subclass).toBe(otherSub.id)
    for (const abId of expectedGrantsUpTo(otherSub.id, 7)) {
      expect(comp.abilities).toContain(abId)
    }
  })
})

describe('Suite 4: Strict Cross-Class & Sibling-Subclass Zero-Leak Matrix (12 Classes × 24 Subclasses)', () => {
  const allNonSpecialAbilities = Object.values(abilities).filter(
    (a) => !a.classes.includes('monster') && !a.classes.includes('lewd'),
  )

  it('unawakened Lv.20 characters across all 12 classes cannot learn ANY sc_* ability through any gate', () => {
    const allScAbilities = Object.values(abilities).filter((a) => !!a.subclasses?.length)
    expect(allScAbilities.length).toBe(72)

    for (const classId of ALL_COMBAT_CLASS_IDS) {
      const state = newGame({ name: `未覺醒_${classId}`, race: 'human', classId, seed: 600 })
      const pc = pcOf(state)
      pc.level = 20
      for (const a of ATTR_IDS) pc.attrs[a] = 20

      const learnableIds = new Set(learnable(pc).map((a) => a.id))
      const baseIds = new Set(baseLearnable(pc).map((a) => a.id))
      const mentorIds = new Set(mentorCatalogFor(state, pc).map((o) => o.ability.id))

      for (const scAb of allScAbilities) {
        expect(canLearnAbilityByClass(pc, scAb).ok, `${classId}(unawakened) canLearn ${scAb.id}`).toBe(false)
        expect(learnableIds.has(scAb.id), `${classId}(unawakened) learnable leaked ${scAb.id}`).toBe(false)
        expect(baseIds.has(scAb.id), `${classId}(unawakened) baseLearnable leaked ${scAb.id}`).toBe(false)
        expect(mentorIds.has(scAb.id), `${classId}(unawakened) mentorCatalog leaked ${scAb.id}`).toBe(false)
        expect(() => learnAbility(pc, scAb.id), `${classId}(unawakened) learnAbility leaked ${scAb.id}`).toThrow()
      }

      // Check applyEffects blocks own-class sc_* when unawakened
      const ownSubs = listSubclassesForClass(classId)
      const ownScId = expectedGrantsUpTo(ownSubs[0]!.id, 3)[0]!
      const report = baseReport(state, 'action', 0)
      applyEffects(state, report, [{ type: 'ability', ability: ownScId }])
      expect(pc.abilities).not.toContain(ownScId)
    }
  })

  for (const sub of ALL_SUBCLASSES) {
    it(`${sub.parentClass} / ${sub.id}: zero cross-class & zero sibling-subclass leaks across all 6 gates`, () => {
      const state = newGame({ name: `洩漏測試_${sub.id}`, race: 'human', classId: sub.parentClass, seed: 700 + ALL_SUBCLASSES.indexOf(sub) })
      const pc = pcOf(state)
      pc.level = 20
      for (const a of ATTR_IDS) pc.attrs[a] = 20
      chooseSubclass(state, pc.id, sub.id)

      const siblingSub = listSubclassesForClass(sub.parentClass).find((s) => s.id !== sub.id)!
      const siblingAbilities = allNonSpecialAbilities.filter(
        (a) => a.subclasses?.includes(siblingSub.id) && !a.subclasses.includes(sub.id),
      )
      const otherClassAbilities = allNonSpecialAbilities.filter((a) => !a.classes.includes(sub.parentClass))

      expect(siblingAbilities.length).toBe(3)
      expect(otherClassAbilities.length).toBeGreaterThan(50)

      // 1. canLearnAbilityByClass
      for (const ab of [...siblingAbilities, ...otherClassAbilities]) {
        expect(canLearnAbilityByClass(pc, ab).ok, `${sub.id}: canLearnAbilityByClass leaked ${ab.id}`).toBe(false)
      }

      // 2. learnable
      const learnableList = learnable(pc)
      for (const a of learnableList) {
        expect(a.classes, `${sub.id}: learnable leaked cross-class ${a.id}`).toContain(sub.parentClass)
        if (a.subclasses?.length) {
          expect(a.subclasses, `${sub.id}: learnable leaked sibling ${a.id}`).toContain(sub.id)
        }
      }

      // 3. baseLearnable
      const baseList = baseLearnable(pc)
      for (const a of baseList) {
        expect(a.classes, `${sub.id}: baseLearnable leaked cross-class ${a.id}`).toContain(sub.parentClass)
        if (a.subclasses?.length) {
          expect(a.subclasses, `${sub.id}: baseLearnable leaked sibling ${a.id}`).toContain(sub.id)
        }
      }

      // 4. mentorCatalogFor
      const mentorList = mentorCatalogFor(state, pc)
      for (const offer of mentorList) {
        expect(offer.ability.classes, `${sub.id}: mentorCatalogFor leaked cross-class ${offer.ability.id}`).toContain(sub.parentClass)
        if (offer.ability.subclasses?.length) {
          expect(offer.ability.subclasses, `${sub.id}: mentorCatalogFor leaked sibling ${offer.ability.id}`).toContain(sub.id)
        }
      }

      // 5. learnAbility & nextBookAbility & learnFromMentor:
      //    - Sibling sc_* abilities MUST ALWAYS throw / be rejected
      //    - Other-class non-cantrip abilities MUST ALWAYS throw / be rejected
      //    (Track 3 tome cantrips are explicitly universal across combat classes in learnAbility/nextBookAbility,
      //     but still blocked in canLearnAbilityByClass / applyEffects / mentorCatalogFor!)
      for (const ab of siblingAbilities) {
        expect(() => learnAbility(pc, ab.id), `${sub.id}: learnAbility leaked sibling ${ab.id}`).toThrow()
        expect(nextBookAbility(pc, [ab.id]).ability, `${sub.id}: nextBookAbility leaked sibling ${ab.id}`).toBeUndefined()
        expect(mentorLearnBlocked(state, pc, ab), `${sub.id}: mentorLearnBlocked allowed sibling ${ab.id}`).not.toBeNull()
        expect(() => learnFromMentor(state, pc.id, ab.id)).toThrow()
      }

      const otherClassNonCantrips = otherClassAbilities.filter((a) => a.type !== 'cantrip')
      for (const ab of otherClassNonCantrips) {
        expect(() => learnAbility(pc, ab.id), `${sub.id}: learnAbility leaked cross-class ${ab.id}`).toThrow()
        expect(nextBookAbility(pc, [ab.id]).ability, `${sub.id}: nextBookAbility leaked cross-class ${ab.id}`).toBeUndefined()
      }

      // 6. applyEffects (sample all sibling abilities + representative cross-class abilities including cross-class cantrips & spells & skills)
      const crossClassSample = [
        ...siblingAbilities,
        ...otherClassAbilities.filter((a) => a.type === 'skill').slice(0, 5),
        ...otherClassAbilities.filter((a) => a.type === 'spell').slice(0, 5),
        ...otherClassAbilities.filter((a) => a.type === 'cantrip').slice(0, 3),
        ...otherClassAbilities.filter((a) => !!a.subclasses?.length).slice(0, 6),
      ]
      for (const ab of crossClassSample) {
        const report = baseReport(state, 'action', 0)
        const notes = applyEffects(state, report, [{ type: 'ability', ability: ab.id }])
        expect(pc.abilities, `${sub.id}: applyEffects leaked ${ab.id}`).not.toContain(ab.id)
        expect(notes.length).toBeGreaterThan(0)
      }
    })
  }
})

describe('Suite 5: NPC, Companion, Commoner & Mid-Combat Edge Cases', () => {
  it('noncombatant, commoner, campOnly & captive characters NEVER trigger needsSubclassChoice and reject chooseSubclass', () => {
    const state = newGame({ name: '主角', race: 'human', classId: 'fighter', seed: 800 })
    const rng = new Rng(800)

    // 1. Commoner via generateWorldNpc
    const commonerRec = generateWorldNpc(state, rng, { kind: 'commoner', level: 5, location: state.location })
    expect(commonerRec.subclass).toBeUndefined()
    const commonerChar = characterFor(state, commonerRec)
    expect(commonerChar.class).toBe('noncombatant')
    expect(commonerChar.subclass).toBeUndefined()
    expect(needsSubclassChoice(commonerChar)).toBe(false)
    expect(assignNpcSubclass(commonerChar, rng)).toBeUndefined()
    expect(commonerChar.subclass).toBeUndefined()

    // Add commoner to party and verify chooseSubclass rejects
    state.party.push(commonerChar)
    expect(needsSubclassChoice(commonerChar)).toBe(false)
    expect(subclassChoiceBlocked(state, commonerChar.id, 'fighter_battle_master')).toContain('非戰鬥人員')
    expect(() => chooseSubclass(state, commonerChar.id, 'fighter_battle_master')).toThrow()

    // 2. createNpc with explicit noncombatant class at Lv.10
    const nonc = createNpc({
      id: 'npc_nonc_10', name: '村民甲', race: 'human', class: 'noncombatant', level: 10,
      location: state.location, hire_cc: 0, personality: '溫和',
    }, new Rng(801))
    expect(nonc.subclass).toBeUndefined()
    expect(needsSubclassChoice(nonc)).toBe(false)

    // 3. Combat class marked nonCombatant / campOnly / captive
    for (const [label, patch] of [
      ['nonCombatant', { nonCombatant: true }],
      ['campOnly', { campOnly: true }],
      ['captive', { bond: 'captive' as const }],
    ] as const) {
      const m = createNpc({
        id: `npc_${label}`, name: `受限_${label}`, race: 'human', class: 'fighter', level: 2,
        location: state.location, hire_cc: 0, personality: '冷靜',
      }, new Rng(802))
      m.level = 5
      Object.assign(m, patch)
      state.party.push(m)
      expect(needsSubclassChoice(m), `${label} should not need subclass choice`).toBe(false)
      expect(subclassChoiceBlocked(state, m.id, 'fighter_battle_master'), `${label} choose blocked`).toContain('非戰鬥人員')
      expect(() => chooseSubclass(state, m.id, 'fighter_battle_master')).toThrow()
      expect(assignNpcSubclass(m, rng), `${label} assignNpcSubclass`).toBeUndefined()
    }
  })

  it('createNpc & generateWorldNpc deterministically assign valid 5E subclasses to Lv.3+ combat NPCs across all 12 classes', () => {
    const state = newGame({ name: '觀察者', race: 'human', classId: 'fighter', seed: 810 })

    for (const classId of ALL_COMBAT_CLASS_IDS) {
      // Lv.1 & Lv.2 NPCs must NOT have subclass
      for (const lowLv of [1, 2]) {
        const lowNpc = createNpc({
          id: `low_${classId}_${lowLv}`, name: `低級_${classId}`, race: 'human', class: classId,
          level: lowLv, location: state.location, hire_cc: 0, personality: '穩重',
        }, new Rng(1234))
        expect(lowNpc.subclass, `${classId}@Lv${lowLv} should have no subclass`).toBeUndefined()
      }

      // Lv.3, 7, 11, 15 createNpc: deterministic & valid parentClass & grants all eligible sc_*
      for (const lv of [3, 7, 11, 15]) {
        const def = {
          id: `det_${classId}_${lv}`, name: `冒險者_${classId}`, race: 'human', class: classId,
          level: lv, location: state.location, hire_cc: 0, personality: '果斷',
        }
        const npc1 = createNpc(def, new Rng(777 + lv))
        const npc2 = createNpc(def, new Rng(777 + lv))
        expect(npc1.subclass).toBeDefined()
        expect(npc1.subclass).toBe(npc2.subclass)
        const sDef = subclassDef(npc1.subclass)
        expect(sDef).toBeDefined()
        expect(sDef!.parentClass).toBe(classId)
        for (const abId of expectedGrantsUpTo(npc1.subclass!, lv)) {
          expect(npc1.abilities, `createNpc ${classId}@Lv${lv} missing ${abId}`).toContain(abId)
        }
        assertCharacterInvariants(npc1, `createNpc_${classId}@Lv${lv}`)
      }

      // Invalid cross-class def.subclass must be rejected and replaced with valid own-class subclass
      const foreignSub = ALL_SUBCLASSES.find((s) => s.parentClass !== classId)!
      const sanitized = createNpc({
        id: `san_${classId}`, name: `校驗_${classId}`, race: 'human', class: classId,
        subclass: foreignSub.id, level: 7, location: state.location, hire_cc: 0, personality: '嚴謹',
      }, new Rng(888))
      expect(sanitized.subclass).toBeDefined()
      expect(subclassDef(sanitized.subclass)!.parentClass).toBe(classId)
      expect(sanitized.subclass).not.toBe(foreignSub.id)

      // generateWorldNpc for Lv.11 adventurer
      const recA = generateWorldNpc(state, new Rng(999), { kind: 'adventurer', class: classId, level: 11, location: state.location, joinRoster: false })
      expect(recA.subclass).toBeDefined()
      expect(subclassDef(recA.subclass)!.parentClass).toBe(classId)
      const chA = characterFor(state, recA)
      expect(chA.subclass).toBe(recA.subclass)
      for (const abId of expectedGrantsUpTo(recA.subclass!, 11)) {
        expect(chA.abilities, `generateWorldNpc ${classId}@Lv11 missing ${abId}`).toContain(abId)
      }
      assertCharacterInvariants(chA, `worldNpc_${classId}@Lv11`)
    }
  })

  it('ALL 24 subclass Lv.15 NPCs enter combat via fromCharacter and execute AI turns cleanly without errors or NaN', () => {
    for (let i = 0; i < ALL_SUBCLASSES.length; i++) {
      const sub = ALL_SUBCLASSES[i]!
      const state = newGame({ name: '對練者', race: 'human', classId: 'fighter', seed: 850 + i })
      const pc = pcOf(state)
      pc.level = 15
      chooseSubclass(state, pc.id, 'fighter_champion')
      pc.maxHp = pc.hp = 500

      // Create Lv.15 NPC explicitly assigned to this 5E subclass
      const npcChar = createNpc({
        id: `duel_npc_${sub.id}`, name: `對手_${sub.name}`, race: 'human', class: sub.parentClass,
        subclass: sub.id, level: 15, location: state.location, hire_cc: 0, personality: '好戰',
      }, new Rng(850 + i))
      expect(npcChar.subclass).toBe(sub.id)

      registerNpc(state, {
        id: npcChar.id, name: npcChar.name, race: npcChar.race, class: npcChar.class,
        subclass: npcChar.subclass, level: npcChar.level, location: state.location,
        hire_cc: 0, personality: '好戰', character: npcChar,
      })

      const combat = startCombat(state, [], { npcs: [npcChar.id] })
      const enemyUnit = combat.combatants.find((c) => c.npcId === npcChar.id)
      expect(enemyUnit, `${sub.id}: NPC unit entered combat`).toBeDefined()
      expect(enemyUnit!.subclass).toBe(sub.id)
      expect(Number.isFinite(enemyUnit!.hp) && enemyUnit!.hp > 0).toBe(true)
      expect(Number.isFinite(enemyUnit!.apMax) && enemyUnit!.apMax <= 9).toBe(true)

      // Execute up to 4 full player end-turns so enemy NPC executes multiple tactical AI turns
      for (let round = 0; round < 4 && state.combat?.status === 'ongoing'; round++) {
        const actor = currentActor(state.combat)
        if (!actor || actor.side !== 'party') break
        if (actor.ap >= 1) act(state, { type: 'defend' })
        if (state.combat?.status === 'ongoing') act(state, { type: 'end_turn' })
      }

      // Verify zero NaN across all combatants after AI execution
      for (const u of combat.combatants) {
        expect(Number.isNaN(u.hp), `${sub.id}: combatant ${u.id} hp NaN`).toBe(false)
        expect(Number.isNaN(u.ap), `${sub.id}: combatant ${u.id} ap NaN`).toBe(false)
        expect(Number.isNaN(u.tempHp), `${sub.id}: combatant ${u.id} tempHp NaN`).toBe(false)
      }

      if (state.combat?.status !== 'ongoing') {
        finishCombat(state)
      } else {
        delete state.combat
      }
    }
  })

  it('chooseSubclass, retrainSubclass, and templeRespec are strictly blocked while state.combat is active', () => {
    const state = newGame({ name: '戰中測試', race: 'human', classId: 'paladin', seed: 890 })
    enterLocation(state)
    const pc = pcOf(state)
    pc.level = 7
    pc.attrPoints = 2
    spendAttrPoint(pc, 'str')
    state.money_cc = 10_000

    // Start combat BEFORE choosing subclass
    startCombat(state, [['goblin', 1]])
    expect(subclassChoiceBlocked(state, pc.id, 'paladin_devotion')).toBe('戰鬥中無法選擇進階子職業')
    expect(() => chooseSubclass(state, pc.id, 'paladin_devotion')).toThrow('戰鬥中無法選擇進階子職業')
    expect(respecBlocked(state, pc.id, { resetSubclass: true })).toBe('現在不能這麼做')
    expect(() => templeRespec(state, pc.id, { resetSubclass: true })).toThrow('現在不能這麼做')

    // End combat → chooseSubclass now succeeds
    delete state.combat
    chooseSubclass(state, pc.id, 'paladin_devotion')
    expect(pc.subclass).toBe('paladin_devotion')

    // Re-enter combat → retrainSubclass strictly blocked even with free/ignoreTown
    startCombat(state, [['goblin', 1]])
    expect(retrainSubclassBlocked(state, pc.id, 'paladin_vengeance')).toBe('戰鬥中無法轉修子職業')
    expect(retrainSubclassBlocked(state, pc.id, 'paladin_vengeance', { free: true, ignoreTown: true })).toBe('戰鬥中無法轉修子職業')
    expect(() => retrainSubclass(state, pc.id, 'paladin_vengeance')).toThrow('戰鬥中無法轉修子職業')
    expect(respecBlocked(state, pc.id, { resetSubclass: true })).toBe('現在不能這麼做')
    expect(() => templeRespec(state, pc.id, { resetSubclass: true })).toThrow('現在不能這麼做')

    // End combat → retrainSubclass succeeds
    delete state.combat
    retrainSubclass(state, pc.id, 'paladin_vengeance')
    expect(pc.subclass).toBe('paladin_vengeance')
  })

  it('commitReport XP level-ups emit awakening reminder at Lv.3 and milestone unlock notes at Lv.7/11/15 (skipping noncombatants)', () => {
    const state = newGame({ name: '日誌測試', race: 'human', classId: 'monk', seed: 895 })
    enterLocation(state)
    state.options = { ...state.options, xpMult: 1 }
    const pc = pcOf(state)
    const commoner = createNpc({
      id: 'cmn_log_test', name: '平民丙', race: 'human', class: 'noncombatant', level: 2,
      location: state.location, hire_cc: 0, personality: '老實',
    }, new Rng(895))
    state.party.push(commoner)

    // Cross Lv.1 → Lv.3 via commitReport (default xpMult=0.5 overridden to 1 above)
    const r3 = baseReport(state, 'action', 0)
    r3.changes.xp = [
      { actor: pc.id, amount: xpToNext(1) + xpToNext(2) + 10 },
      { actor: commoner.id, amount: xpToNext(2) + 10 },
    ]
    const committed3 = commitReport(state, r3)
    expect(pc.level).toBe(3)
    expect(committed3.outcome.summary).toContain('免費覺醒進階子職業')
    expect(committed3.outcome.summary).not.toContain('平民丙已達')

    chooseSubclass(state, pc.id, 'monk_open_hand')

    // Cross Lv.3 → Lv.7 via commitReport
    let xpTo7 = 0
    for (let lv = 3; lv < 7; lv++) xpTo7 += xpToNext(lv)
    const r7 = baseReport(state, 'action', 0)
    r7.changes.xp = [{ actor: pc.id, amount: xpTo7 }]
    const committed7 = commitReport(state, r7)
    expect(pc.level).toBe(7)
    expect(committed7.outcome.summary).toContain('解鎖子職業里程碑')
    expect(pc.abilities).toContain('sc_oh_wholeness_breath')
  })

  it('companion recruited at Lv.2 can awaken at Lv.3, retrain in town, and fight in party combat with subclass intact', () => {
    const state = newGame({ name: '團長', race: 'human', classId: 'fighter', seed: 896 })
    enterLocation(state)
    state.money_cc = 20_000
    const rng = new Rng(896)

    const rec = generateWorldNpc(state, rng, { kind: 'adventurer', class: 'ranger', level: 2, location: state.location })
    expect(rec.subclass).toBeUndefined()
    registerNpc(state, rec)
    const comp = joinParty(state, rec, 'voluntary')
    expect(needsSubclassChoice(comp)).toBe(false)

    gainXp(comp, xpToNext(2), rng, true)
    expect(comp.level).toBe(3)
    expect(needsSubclassChoice(comp)).toBe(true)

    chooseSubclass(state, comp.id, 'ranger_hunter')
    expect(comp.subclass).toBe('ranger_hunter')
    expect(comp.abilities).toContain('sc_hunter_horde_breaker')

    retrainSubclass(state, comp.id, 'ranger_gloom_stalker')
    expect(comp.subclass).toBe('ranger_gloom_stalker')
    expect(comp.abilities).not.toContain('sc_hunter_horde_breaker')
    expect(comp.abilities).toContain('sc_gloom_umbral_shot')

    const combat = startCombat(state, [['goblin', 1]])
    const compUnit = combat.combatants.find((u) => u.id === comp.id)
    expect(compUnit).toBeDefined()
    expect(compUnit!.subclass).toBe('ranger_gloom_stalker')
    expect(compUnit!.abilities).toContain('sc_gloom_umbral_shot')
    delete state.combat
  })

  it('loadout cap integrity during retrain when loadout is full (4/4 at Lv.7)', () => {
    const state = newGame({ name: '滿槽測試', race: 'human', classId: 'fighter', seed: 897 })
    enterLocation(state)
    const pc = pcOf(state)
    const rng = new Rng(897)
    while (pc.level < 7) gainXp(pc, xpToNext(pc.level), rng, true)
    state.money_cc = 20_000

    chooseSubclass(state, pc.id, 'fighter_battle_master')
    // Fill loadout to exact cap (4 at Lv.7) including 1 sc_bm skill
    const nonCantripMain = pc.abilities.filter((id) => !id.startsWith('sc_') && abilities[id]?.type !== 'cantrip').slice(0, 3)
    pc.loadout = [...nonCantripMain, 'sc_bm_commanders_strike']
    expect(pc.loadout.length).toBe(4)

    retrainSubclass(state, pc.id, 'fighter_champion')
    // Old sc_bm removed, 1 slot opened -> sc_champ_mighty_cleave carried, sc_champ_heroic_charge in library, loadout stays 4/4!
    expect(pc.loadout.length).toBe(4)
    expect(pc.loadout).not.toContain('sc_bm_commanders_strike')
    expect(pc.loadout).toContain('sc_champ_mighty_cleave')
    expect(pc.abilities).toContain('sc_champ_mighty_cleave')
    expect(pc.abilities).toContain('sc_champ_heroic_charge')
    // Can swap carried skill manually without error
    setCarried(pc, 'sc_champ_mighty_cleave', false, 4)
    setCarried(pc, 'sc_champ_heroic_charge', true, 4)
    expect(pc.loadout).toContain('sc_champ_heroic_charge')
    assertCharacterInvariants(pc, 'full_loadout_retrain')
  })
})

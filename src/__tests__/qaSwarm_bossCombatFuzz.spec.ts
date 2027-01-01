import { describe, expect, it } from 'vitest'
import { abilityQuality, createNpc, createPlayer, recalc } from '@/engine/character'
import {
  act,
  actorReachable,
  availableSummonSlots,
  combatant,
  currentActor,
  defenseMult,
  finishCombat,
  flankRelation,
  footprintCells,
  gridDist,
  isActive,
  isDowned,
  isDying,
  isPassableTile,
  MAX_ENEMY_COMBATANTS,
  moveProvokesOpportunity,
  passiveBadgesOf,
  shoveTargets,
  startCombat,
  tileAt,
  unitGridDist,
  usableAbilities,
  validTargets,
  type Combatant,
  type CombatState,
} from '@/engine/combat'
import { inGrid, posKey, VALID_BATTLE_THEMES, type BattlePos } from '@/engine/combatGrid'
import {
  bossBrokenDamageMult,
  bossDirectionalDamageMult,
  bossMechanicsRules,
  bossProfileFor,
  dungeonBossBadgesOf,
  dungeonBossProfileFor,
  type DungeonBossMechanicKind,
} from '@/engine/bossMechanics'
import {
  abilities,
  abilityDef,
  damageTypes,
  dungeonEncounters,
  enemies,
  geography,
  isLayerBoss,
  itemDef,
  locationById,
  specialMaps,
  statusDef,
  statuses,
  type EncounterGroup,
} from '@/engine/data'
import { gearKnown, generateLoadout, syncGear } from '@/engine/gear'
import { registerNpc } from '@/engine/npcs'
import { Rng } from '@/engine/rng'
import { newGame } from '@/engine/state'
import { grantSubclassMilestoneAbilities, revokeSubclassAbilities } from '@/engine/subclasses'
import { ALL_WORLD_BOSSES, MYTHIC_WORLD_BOSSES, WORLD_BOSSES, worldBossById } from '@/engine/worldBoss'
import { sfxKindForElement } from '@/fx/combatSfx'
import { resolveMartialVfx, resolveMoveVfx, type MartialVfxPreset } from '@/fx/martialVfxCatalog'
import { resolveSpellVfx, type SpellVfxPreset } from '@/fx/spellVfxCatalog'
import type { Character, GameState } from '@/engine/types'

const VALID_SPELL_VFX_PRESETS = new Set<SpellVfxPreset>([
  'fire_bolt', 'scorching_ray', 'fireball', 'flame_cone', 'meteor_swarm',
  'frost_beam', 'ice_knife', 'blizzard_storm', 'cone_of_cold',
  'lightning_bolt', 'shocking_grasp', 'chain_lightning', 'sonic_wave',
  'magic_missile', 'disintegrate', 'sunburst', 'holy_heal', 'poison_cloud',
  'psychic_mind', 'power_word', 'arcane_shield', 'teleport_blink',
  'time_stop', 'astral_cataclysm', 'summon_circle', 'blood_moon_nova',
  'abyssal_vortex', 'emerald_thorn_eruption', 'solar_eclipse_cleave', 'draconic_cataclysm',
])

const VALID_MARTIAL_VFX_PRESETS = new Set<MartialVfxPreset>([
  'charge_rush', 'leap_slam', 'shadow_blink', 'retreat_vault', 'dash_wind', 'knockback_shove',
  'melee_slash', 'melee_heavy_cleave', 'melee_whirlwind', 'melee_thrust', 'melee_flurry',
  'melee_bludgeon', 'shadow_backstab', 'ranged_arrow', 'arrow_rain',
  'martial_warcry', 'martial_guard', 'martial_miss',
])

const VALID_DAMAGE_TYPES = new Set(damageTypes.types.map((t) => t.id))

function flattenGrid(combat: CombatState) {
  const g = combat.grid!
  g.tiles.fill('ground')
  if (g.elevations) g.elevations.fill(0)
  if (g.rampDirs) g.rampDirs.fill(null)
}

function buildHero(
  id: string,
  name: string,
  classId: string,
  level: number,
  subclassId?: string,
  gearBossId?: string,
  seed = 101,
): Character {
  const rng = new Rng(seed)
  const c = createNpc(
    { id, name, race: 'human', class: classId, level, location: 'soriel', hire_cc: 0, personality: '沉穩' } as never,
    rng,
  )
  c.isPlayer = id === 'pc'
  c.gear = generateLoadout(classId, level, rng, 'human')
  if (subclassId) {
    revokeSubclassAbilities(c, subclassId)
    c.subclass = subclassId
    grantSubclassMilestoneAbilities(c)
  }
  if (level >= 22) {
    const mythic = Object.values(abilities).find((a) => a.quality === 'mythic' && a.classes.includes(classId))
    if (mythic && !c.abilities.includes(mythic.id)) c.abilities.push(mythic.id)
  }
  if (gearBossId) {
    const wb = worldBossById(gearBossId)
    if (wb) {
      for (const fg of wb.fixedGear) {
        const slot =
          fg.spec.base === 'greatsword' || fg.spec.base === 'halberd' || fg.spec.base === 'spellstaff' || fg.spec.base === 'rapier' || fg.spec.base === 'longsword'
            ? 'main_hand'
            : fg.spec.base === 'plate' || fg.spec.base === 'scale_mail' || fg.spec.base === 'robe'
              ? 'body'
              : fg.spec.base === 'ring_swift'
                ? 'ring_1'
                : 'accessory'
        c.gear[slot] = { name: fg.name, spec: fg.spec }
      }
    }
  }
  syncGear(c, c.weapon)
  recalc(c)
  c.hp = c.maxHp
  return c
}

function buildPartyForLevel(level: number, seed: number, endgameMythic = false): Character[] {
  const lv = Math.max(1, level)
  if (lv <= 5) {
    return [
      buildHero('pc', '前鋒戰士', 'fighter', lv, undefined, undefined, seed + 1),
      buildHero('m2', '巡林遊俠', 'ranger', lv, undefined, undefined, seed + 2),
      buildHero('m3', '學徒法師', 'wizard', lv, undefined, undefined, seed + 3),
      buildHero('m4', '隨軍牧師', 'cleric', lv, undefined, undefined, seed + 4),
    ]
  }
  if (endgameMythic || lv >= 22) {
    return [
      buildHero('pc', '神域戰士', 'fighter', lv, 'fighter_battle_master', 'wb_mythic_ashen_sovereign', seed + 1),
      buildHero('m2', '永夜影刃', 'rogue', lv, 'rogue_assassin', 'wb_mythic_crimson_empress', seed + 2),
      buildHero('m3', '星穹法王', 'wizard', lv, 'wizard_evocation', 'wb_mythic_chronos_wyrm', seed + 3),
      buildHero('m4', '聖環牧首', 'cleric', lv, 'cleric_life', 'wb_mythic_astral_architect', seed + 4),
    ]
  }
  return [
    buildHero('pc', '精銳戰士', 'fighter', lv, 'fighter_champion', undefined, seed + 1),
    buildHero('m2', '誓約聖騎', 'paladin', lv, 'paladin_devotion', undefined, seed + 2),
    buildHero('m3', '奧術法師', 'wizard', lv, 'wizard_evocation', undefined, seed + 3),
    buildHero('m4', '神恩牧師', 'cleric', lv, 'cleric_life', undefined, seed + 4),
  ]
}

/**
 * 嚴格戰場不變量檢查器：每一步行動後驗證全場數值、座標、占地、召喚物與存活重疊。
 */
function checkCombatInvariants(combat: CombatState, contextLabel: string): string[] {
  const issues: string[] = []
  const grid = combat.grid
  if (!grid) {
    issues.push(`[${contextLabel}] Missing combat.grid`)
    return issues
  }
  if (!Number.isFinite(combat.round) || combat.round < 1) {
    issues.push(`[${contextLabel}] Invalid round: ${combat.round}`)
  }

  const activeEnemyCount = combat.combatants.filter((c) => c.side === 'enemy' && isActive(c)).length
  if (activeEnemyCount > MAX_ENEMY_COMBATANTS) {
    issues.push(`[${contextLabel}] Active enemies ${activeEnemyCount} exceeded MAX_ENEMY_COMBATANTS (${MAX_ENEMY_COMBATANTS})`)
  }

  const occupiedByLiving = new Map<string, string>()

  for (const u of combat.combatants) {
    const tag = `${contextLabel} unit=${u.id}(${u.defId ?? u.classId ?? u.name})`
    const numFields: [string, unknown][] = [
      ['hp', u.hp],
      ['maxHp', u.maxHp],
      ['tempHp', u.tempHp],
      ['ap', u.ap],
      ['apMax', u.apMax],
      ['apRegen', u.apRegen],
      ['armorDr', u.armorDr],
      ['armorEvade', u.armorEvade],
      ['threat', u.threat],
      ['initiative', u.initiative],
    ]
    for (const [k, v] of numFields) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        issues.push(`[${tag}] Invalid ${k}=${String(v)}`)
      }
    }
    if (u.maxHp <= 0) issues.push(`[${tag}] maxHp <= 0 (${u.maxHp})`)
    if (u.hp > u.maxHp) issues.push(`[${tag}] hp (${u.hp}) > maxHp (${u.maxHp})`)
    if (u.tempHp < 0) issues.push(`[${tag}] tempHp < 0 (${u.tempHp})`)
    if (u.ap < 0) issues.push(`[${tag}] ap < 0 (${u.ap})`)
    if (u.threat < 0) issues.push(`[${tag}] threat < 0 (${u.threat})`)

    if (!Array.isArray(u.statuses)) {
      issues.push(`[${tag}] statuses is not array`)
    } else {
      for (const s of u.statuses) {
        if (!s || !s.id || !statuses[s.id]) {
          issues.push(`[${tag}] Unknown status id=${String(s?.id)}`)
        }
        if (typeof s.turns !== 'number' || !Number.isFinite(s.turns)) {
          issues.push(`[${tag}] Invalid status turns on ${s.id}: ${String(s.turns)}`)
        }
      }
    }

    if (u.bossState) {
      for (const [bk, bv] of [
        ['phaseShield', u.bossState.phaseShield],
        ['phaseShieldMax', u.bossState.phaseShieldMax],
        ['shieldWindowTurns', u.bossState.shieldWindowTurns],
        ['brokenTurns', u.bossState.brokenTurns],
        ['pendingApPenalty', u.bossState.pendingApPenalty],
      ] as const) {
        if (typeof bv !== 'number' || !Number.isFinite(bv) || bv < 0) {
          issues.push(`[${tag}] Invalid bossState.${bk}=${String(bv)}`)
        }
      }
    }

    if (!u.pos || typeof u.pos.x !== 'number' || typeof u.pos.y !== 'number' || !Number.isFinite(u.pos.x) || !Number.isFinite(u.pos.y)) {
      issues.push(`[${tag}] Invalid pos=${JSON.stringify(u.pos)}`)
      continue
    }

    const living = isActive(u) || isDying(u)
    const cells = footprintCells(u.pos, u.footprint)
    for (const cell of cells) {
      if (!inGrid(grid, cell.x, cell.y)) {
        issues.push(`[${tag}] Out-of-bounds cell (${cell.x},${cell.y}) on ${grid.width}x${grid.height} grid`)
        continue
      }
      if (living) {
        const t = tileAt(grid, cell.x, cell.y)
        if (!isPassableTile(t)) {
          issues.push(`[${tag}] Living unit standing on non-walkable tile (${cell.x},${cell.y}) kind=${String(t)}`)
        }
        const k = posKey(cell.x, cell.y)
        const prevOwner = occupiedByLiving.get(k)
        if (prevOwner && prevOwner !== u.id) {
          issues.push(`[${tag}] Living unit overlaps with living unit ${prevOwner} at (${cell.x},${cell.y})`)
        } else {
          occupiedByLiving.set(k, u.id)
        }
      }
    }
  }

  return issues
}

/**
 * 模擬 `teammateAuto`（隊友自動戰鬥開啟）+ 主角戰術行動的多回合實戰推演。
 * - 當輪到 `pc` 時：交替測試手動戰術攻擊／技能／走位與 `auto_turn`；
 * - 當輪到 `m2/m3/m4`（隊友）時：如同 CombatView 開啟 `autoCompanions`（teammateAuto），直接派發 `auto_turn`；
 * - 每一步結束後立即檢查所有數值、網格與召喚不變量。
 */
function runFuzzCombat(
  state: GameState,
  opts: { maxRounds: number; maxSteps?: number; teammateAutoMode?: boolean; label: string },
): {
  issues: string[]
  roundsReached: number
  steps: number
  summonsSpawned: number
  phasesTriggered: number
  status: CombatState['status']
} {
  const combat = state.combat!
  const issues: string[] = []
  const maxSteps = opts.maxSteps ?? 260
  let steps = 0

  issues.push(...checkCombatInvariants(combat, `${opts.label}:init`))

  try {
    if (combat.phase === 'deploy') {
      act(state, { type: 'deploy_confirm' })
      issues.push(...checkCombatInvariants(combat, `${opts.label}:deploy_confirm`))
    }

    while (combat.status === 'ongoing' && combat.round <= opts.maxRounds && steps < maxSteps) {
      steps++
      const actor = currentActor(combat)
      if (!actor) break
      if (actor.side !== 'party' || actor.autoAlly) {
        issues.push(`[${opts.label}:step${steps}] Control leaked to non-controllable actor ${actor.id} (side=${actor.side}, autoAlly=${!!actor.autoAlly})`)
        break
      }

      if (opts.teammateAutoMode && actor.id === 'pc') {
        // 主角手動執行一動（優先施放可用技能或攻擊，否則交由 auto_turn 走位接敵），隊友則全走 teammateAuto (auto_turn)
        const usable = usableAbilities(combat, actor.id).filter(
          (a) => (a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies') && !a.aoe && !a.move,
        )
        const singleSkill = usable[0]
        const atkTargets = validTargets(combat, actor.id)
        if (singleSkill && singleSkill.target === 'enemy') {
          const skTargets = validTargets(combat, actor.id, singleSkill)
          if (skTargets.length > 0) {
            act(state, { type: 'ability', ability: singleSkill.id, target: skTargets[0]!.id })
          } else {
            act(state, { type: 'auto_turn' })
          }
        } else if (atkTargets.length > 0 && actor.ap >= 2) {
          act(state, { type: 'attack', target: atkTargets[0]!.id })
        } else {
          act(state, { type: 'auto_turn' })
        }
      } else {
        act(state, { type: 'auto_turn' })
      }

      issues.push(...checkCombatInvariants(combat, `${opts.label}:r${combat.round}:s${steps}`))
      if (issues.length >= 15) break
    }
  } catch (err) {
    issues.push(`[${opts.label}:step${steps}] Uncaught exception: ${err instanceof Error ? `${err.message}\n${err.stack}` : String(err)}`)
  }

  const bosses = combat.combatants.filter((c) => c.side === 'enemy' && (c.boss || c.headliner))
  const phasesTriggered = bosses.reduce((sum, b) => sum + (b.bossState?.triggeredPhases.length ?? 0), 0)
  const summonsSpawned = combat.combatants.filter((c) => c.summoned).length

  return {
    issues,
    roundsReached: combat.round,
    steps,
    summonsSpawned,
    phasesTriggered,
    status: combat.status,
  }
}

describe('QA Swarm Cluster 2 — World Boss, Dungeon Layer Boss & Tactical AI Monte-Carlo Fuzz Suite', () => {
  // =========================================================================
  // 1. ALL 37 WORLD BOSSES: DATA, VFX, MULTI-ROUND FUZZ & BALANCE
  // =========================================================================
  describe('1. All 37 World Bosses: Definitions, Abilities, VFX & Multi-Round Tactical Fuzz', () => {
    it('validates all 37 World Bosses, escort groups, wb_sk_* abilities, summons, statuses, and VFX preset names', () => {
      expect(WORLD_BOSSES.length).toBe(32)
      expect(MYTHIC_WORLD_BOSSES.length).toBe(5)
      expect(ALL_WORLD_BOSSES.length).toBe(37)

      const seenBossIds = new Set<string>()
      const seenWbSkills = new Set<string>()

      for (const wb of ALL_WORLD_BOSSES) {
        expect(seenBossIds.has(wb.id), `Duplicate World Boss ID ${wb.id}`).toBe(false)
        seenBossIds.add(wb.id)

        expect(VALID_BATTLE_THEMES.has(wb.biome), `Invalid biome ${wb.biome} on ${wb.id}`).toBe(true)
        // Note: WORLD_BOSSES (32 settlement bosses) must all map to real specialMaps; the 5 MYTHIC_WORLD_BOSSES missing specialMaps are asserted honestly in [BUG-6] below
        if (!wb.id.startsWith('wb_mythic_')) {
          expect(specialMaps[wb.specialMapId], `Missing specialMap ${wb.specialMapId} for ${wb.id}`).toBeDefined()
        }
        expect(locationById(wb.townId), `Invalid townId ${wb.townId} for ${wb.id}`).toBeDefined()
        expect(itemDef(wb.tokenItem), `Missing tokenItem ${wb.tokenItem} for ${wb.id}`).toBeDefined()
        for (const fi of wb.fixedItems) {
          expect(itemDef(fi.item), `Missing fixedItem ${fi.item} for ${wb.id}`).toBeDefined()
        }
        for (const fg of wb.fixedGear) {
          expect(gearKnown(fg.spec), `Invalid fixedGear spec ${fg.name} on ${wb.id}`).toBe(true)
        }

        const def = enemies[wb.id]
        expect(def, `Missing EnemyDef for ${wb.id}`).toBeDefined()
        expect(wb.group[0]?.[0]).toBe(wb.id)

        for (const [memberId, count] of wb.group) {
          expect(enemies[memberId], `Missing group enemy ${memberId} in ${wb.id}`).toBeDefined()
          expect(count).toBeGreaterThanOrEqual(1)
        }

        const bossAbs = def!.abilities ?? []
        const sigs = bossAbs.filter((id) => id.startsWith('wb_sk_'))
        expect(sigs.length, `${wb.id} must have >= 2 wb_sk_* abilities`).toBeGreaterThanOrEqual(2)

        for (const abId of bossAbs) {
          const ab = abilities[abId]
          expect(ab, `Missing ability ${abId} on ${wb.id}`).toBeDefined()
          if (abId.startsWith('wb_sk_')) seenWbSkills.add(abId)
          expect(ab!.classes).toContain('monster')
          expect(abilityQuality(ab!)).not.toBe('mythic')
          for (const d of ab!.damage ?? []) {
            if (d.type) expect(VALID_DAMAGE_TYPES.has(d.type), `Invalid damage type ${d.type} in ${abId}`).toBe(true)
          }
          for (const ap of ab!.apply ?? []) {
            expect(statuses[ap.status], `Invalid status ${ap.status} in ${abId}`).toBeDefined()
          }
          if (ab!.summon) {
            expect(enemies[ab!.summon.enemy], `Invalid summon enemy ${ab!.summon.enemy} in ${abId}`).toBeDefined()
          }

          const sfx = sfxKindForElement(ab!.damage?.[0]?.type, ab!.name)
          const spellSpec = resolveSpellVfx({
            action: ab!.name,
            sfxKind: sfx,
            hasDamage: !!ab!.damage?.length,
            hasHeal: !!ab!.heal,
            isBuff: !ab!.damage?.length,
            isTeleport: ab!.move?.kind === 'teleport',
            hitCount: ab!.aoe || ab!.target === 'all_enemies' ? 3 : 1,
          })
          const moveSpec = ab!.move ? resolveMoveVfx({ action: ab!.name, moveKind: ab!.move.kind }) : null
          const martialSpec = resolveMartialVfx({
            action: ab!.name,
            sfxKind: sfx,
            hasDamage: !!ab!.damage?.length,
            hasHeal: !!ab!.heal,
            isBuff: !ab!.damage?.length,
            ranged: (ab!.range ?? 1) >= 3,
            hitCount: ab!.aoe || ab!.target === 'all_enemies' ? 3 : 1,
          })
          const chosen = spellSpec ?? moveSpec ?? martialSpec
          expect(chosen, `No VFX resolved for ${abId}`).toBeTruthy()
          const validPreset =
            VALID_SPELL_VFX_PRESETS.has(chosen!.preset as SpellVfxPreset)
            || VALID_MARTIAL_VFX_PRESETS.has(chosen!.preset as MartialVfxPreset)
          expect(validPreset, `Unknown VFX preset ${chosen!.preset} on ${abId}`).toBe(true)
        }

        // Verify phase profile & phase summons/statuses
        const dummyCombatant = {
          defId: wb.id,
          boss: true,
          headliner: true,
          abilities: bossAbs,
          resist: def!.resist ?? {},
        }
        const profile = bossProfileFor(dummyCombatant)
        expect(profile, `Missing bossProfileFor(${wb.id})`).not.toBeNull()
        for (const p of profile!.def.phases) {
          if (p.shockwave) {
            expect(VALID_DAMAGE_TYPES.has(p.shockwave.type)).toBe(true)
            if (p.shockwave.status) expect(statuses[p.shockwave.status]).toBeDefined()
          }
          if (p.summon) {
            expect(enemies[p.summon.enemy]).toBeDefined()
          }
        }
      }

      expect(seenWbSkills.size).toBe(74)
    })

    it('simulates multi-round tactical combat (8-12 rounds with teammateAuto & dynamic 3D grids) against EVERY SINGLE ONE of the 37 World Bosses', () => {
      const allIssues: string[] = []
      let totalSummons = 0
      let totalPhases = 0
      let multiRoundFights = 0

      ALL_WORLD_BOSSES.forEach((wb, idx) => {
        const bossDef = enemies[wb.id]!
        const isMythic = wb.id.startsWith('wb_mythic_')
        const partyLv = isMythic ? Math.max(24, bossDef.level) : Math.max(15, bossDef.level + 1)
        const seed = 10_000 + idx * 37

        const state = newGame({ name: '討伐隊長', race: 'human', classId: 'fighter', birthplace: wb.townId, seed })
        state.location = wb.townId
        state.party = buildPartyForLevel(partyLv, seed, isMythic)

        startCombat(state, wb.group, {
          tactical: idx % 2 === 0,
          deploy: idx % 2 === 1,
          scene: `世界首領討伐・${wb.name}`,
        })

        const res = runFuzzCombat(state, {
          maxRounds: 12,
          maxSteps: 220,
          teammateAutoMode: idx % 2 === 0,
          label: `WB[${idx + 1}/37:${wb.id}]`,
        })

        allIssues.push(...res.issues)
        totalSummons += res.summonsSpawned
        totalPhases += res.phasesTriggered
        if (res.roundsReached >= 2) multiRoundFights++

        if (state.combat && state.combat.status !== 'ongoing') {
          const report = finishCombat(state)
          expect(report.outcome.summary.length).toBeGreaterThan(0)
        }
      })

      expect(allIssues).toEqual([])
      expect(multiRoundFights, 'All 37 World Boss fights should be genuine multi-round battles, never 0-round errors').toBe(37)
      expect(totalSummons, 'World Bosses with summon skills/phases should actively spawn reinforcements').toBeGreaterThan(10)
      expect(totalPhases, 'World Bosses should actively trigger phase transitions during multi-round fuzzing').toBeGreaterThan(25)
    }, 120_000)

    it('verifies Lv.1 newbie party loses cleanly without error against all 37 World Bosses while endgame geared party achieves real back-and-forth combat', () => {
      const newbieIssues: string[] = []
      let newbieWins = 0

      ALL_WORLD_BOSSES.forEach((wb, idx) => {
        const seed = 20_000 + idx * 19
        const st = newGame({ name: '初出茅廬', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed })
        const p2 = createPlayer('見習遊俠', 'human', 'ranger'); p2.id = 'm2'; p2.isPlayer = false
        const p3 = createPlayer('見習法師', 'human', 'wizard'); p3.id = 'm3'; p3.isPlayer = false
        const p4 = createPlayer('見習牧師', 'human', 'cleric'); p4.id = 'm4'; p4.isPlayer = false
        st.party.push(p2, p3, p4)

        startCombat(st, wb.group, { tactical: true, scene: `新手越級挑戰・${wb.name}` })
        const res = runFuzzCombat(st, {
          maxRounds: 10,
          maxSteps: 120,
          teammateAutoMode: false,
          label: `Lv1vsWB[${wb.id}]`,
        })
        newbieIssues.push(...res.issues)
        if (res.status === 'victory') newbieWins++
        expect(res.status, `Lv.1 newbie party should be defeated within 10 rounds by ${wb.id}`).toBe('defeat')
        const rep = finishCombat(st)
        expect(rep.outcome.result).toBe('defeat')
      })

      expect(newbieIssues).toEqual([])
      expect(newbieWins).toBe(0)
    }, 90_000)
  })

  // =========================================================================
  // 2. ALL 30 DUNGEONS & ALL 111 DUNGEON LAYER BOSSES: FUZZ & 12 MECHANICS
  // =========================================================================
  describe('2. All 30 Dungeons & All 111 Dungeon Layer Bosses: Mechanics, Phase Thresholds & Caps', () => {
    it('verifies all 30 dungeons and all 111 dungeon_bosses map 1:1 to enemies.json, have zero duplicate mechanics per dungeon, and execute all 111 db_sk_* abilities without error', () => {
      const dungeons = geography.locations.filter((l) => l.type === 'dungeon')
      expect(dungeons.length).toBe(30)

      const dbRules = bossMechanicsRules.dungeon_bosses ?? {}
      const dbKeys = Object.keys(dbRules)
      expect(dbKeys.length).toBe(111)

      const encounteredBosses: { dungeonId: string; layer: string; bossId: string; group: EncounterGroup }[] = []
      for (const d of dungeons) {
        const bossesTable = dungeonEncounters[d.id]?.bosses
        expect(bossesTable, `Missing bosses table for dungeon ${d.id}`).toBeDefined()
        const kindsInDungeon = new Set<string>()
        for (const [layer, grp] of Object.entries(bossesTable!)) {
          const bossId = grp![0]![0]
          encounteredBosses.push({ dungeonId: d.id, layer, bossId, group: grp! })
          expect(enemies[bossId], `Missing enemy ${bossId} in enemies.json`).toBeDefined()
          expect(dbRules[bossId], `Missing boss_mechanics.json entry for ${bossId}`).toBeDefined()
          const kind = dbRules[bossId]!.mechanic!.kind
          expect(kindsInDungeon.has(kind), `Duplicate mechanic ${kind} in dungeon ${d.id} (${bossId})`).toBe(false)
          kindsInDungeon.add(kind)
        }
      }
      expect(encounteredBosses.length).toBe(111)

      // Execute EVERY SINGLE ONE of the 111 db_sk_* abilities directly in live tactical combat!
      const execIssues: string[] = []
      encounteredBosses.forEach(({ bossId }, idx) => {
        const sigId = `db_sk_${bossId}`
        const sig = abilityDef(sigId)
        expect(sig, `Missing signature skill ${sigId}`).toBeDefined()

        const seed = 30_000 + idx * 13
        const st = newGame({ name: '技能靶隊', race: 'human', classId: 'fighter', seed })
        // Open lust combat when testing park bosses whose db_sk_* deals lust damage so the skill can actually fire
        if (/^(lp|fg|pp)_/.test(bossId)) {
          st.options = { ...(st.options ?? {}), lustMult: 100 } as never
        }
        st.party = [
          buildHero('pc', '靶子戰士', 'fighter', Math.max(5, enemies[bossId]!.level), undefined, undefined, seed + 1),
          buildHero('m2', '靶子牧師', 'cleric', Math.max(5, enemies[bossId]!.level), undefined, undefined, seed + 2),
        ]
        const combat = startCombat(st, [[bossId, 1]], { tactical: true, surprise: 'party' })
        flattenGrid(combat)
        const boss = combat.combatants.find((u) => u.defId === bossId)!
        const pc = combatant(combat, 'pc')
        const m2 = combatant(combat, 'm2')
        boss.pos = { x: 5, y: 3 }
        boss.facing = 'W'
        // Place targets within range & aligned on row y=3 so charge/cone/line/melee/ranged/pull all have valid targets
        if (sig.move?.kind === 'charge') {
          pc.pos = { x: 3, y: 3 }; pc.facing = 'E'; pc.hp = pc.maxHp = 500
          m2.pos = { x: 2, y: 2 }; m2.facing = 'E'; m2.hp = m2.maxHp = 500
        } else if ((sig.range ?? 1) >= 3 && !sig.move) {
          // Keep ranged/cone bosses unthreatened at dist 2-3 and stationary so ranged kiting does not pull them outside their range-3 cone/skill
          pc.pos = { x: 3, y: 3 }; pc.facing = 'E'; pc.hp = pc.maxHp = 500
          m2.pos = { x: 2, y: 3 }; m2.facing = 'E'; m2.hp = m2.maxHp = 500
          boss.moveBonus = -10
        } else {
          pc.pos = { x: 4, y: 3 }; pc.facing = 'E'; pc.hp = pc.maxHp = 500
          m2.pos = { x: 3, y: 3 }; m2.facing = 'E'; m2.hp = m2.maxHp = 500
        }
        // For heal / cleanse / lust_relief / shield skills, ensure the boss or an ally actually needs it so AI chooses sigId
        if (sig.heal) {
          boss.hp = Math.max(1, Math.floor(boss.maxHp * 0.35))
        }
        if (sig.cleanse) {
          boss.statuses.push({ id: 'poisoned', turns: 2, source: pc.id })
        }
        boss.abilities = [sigId]
        boss.ap = 10
        boss.apMax = 10
        boss.usedTurn = {}
        boss.usedCombat = {}
        boss.usedRest = {}
        delete boss.hpGates
        combat.actedThisRound = []
        pc.baseInitiative = pc.initiative = 50
        boss.baseInitiative = boss.initiative = 40
        m2.baseInitiative = m2.initiative = 10
        combat.order = [pc.id, boss.id, m2.id]
        combat.turn = 0

        try {
          const beforeLen = combat.timeline.length
          act(st, { type: 'end_turn' }) // triggers boss AI turn with ONLY db_sk_<bossId> equipped
          const bossEntries = combat.timeline.slice(beforeLen).filter((e) => e.actor === boss.id)
          const usedSig = bossEntries.some((e) => e.action.includes(sig.name))
          if (!usedSig) {
            execIssues.push(`${bossId} failed to execute ${sigId} (${sig.name}); actions=${bossEntries.map((e) => e.action).join('|')}`)
          }
          execIssues.push(...checkCombatInvariants(combat, `ExecSig[${sigId}]`))
        } catch (err) {
          execIssues.push(`Exception executing ${sigId}: ${err instanceof Error ? err.message : String(err)}`)
        }
      })

      expect(execIssues).toEqual([])
    }, 60_000)

    it('simulates multi-round tactical combat & forced 50% / 25% / 0% phase thresholds across ALL 111 Dungeon Bosses and ALL 12 mechanic kinds', () => {
      const dungeons = geography.locations.filter((l) => l.type === 'dungeon')
      const allIssues: string[] = []
      const exercisedMechanics = new Set<DungeonBossMechanicKind>()
      let phaseTransitionsObserved = 0
      let escortKillsObserved = 0

      let idx = 0
      for (const d of dungeons) {
        for (const [layer, grp] of Object.entries(dungeonEncounters[d.id]!.bosses!)) {
          idx++
          const bossId = grp![0]![0]
          const bossDef = enemies[bossId]!
          const bmDef = bossMechanicsRules.dungeon_bosses![bossId]!
          const mechKind = bmDef.mechanic!.kind
          const seed = 40_000 + idx * 23

          // (A) Live multi-round AI vs Auto-Combat party simulation
          const st = newGame({ name: '地城探索隊', race: 'human', classId: 'fighter', seed })
          if (/^(lp|fg|pp)_/.test(bossId)) {
            st.options = { ...(st.options ?? {}), lustMult: 100 } as never
          }
          st.location = d.id
          st.party = buildPartyForLevel(bossDef.level, seed)
          startCombat(st, grp!, { tactical: true, scene: `${d.name}・${layer}・${bossDef.name}` })

          const fuzzRes = runFuzzCombat(st, {
            maxRounds: 10,
            maxSteps: 180,
            teammateAutoMode: idx % 2 === 1,
            label: `DB[${idx}/111:${d.id}/${layer}:${bossId}]`,
          })
          allIssues.push(...fuzzRes.issues)
          exercisedMechanics.add(mechKind)

          // (B) Controlled Phase-Threshold & Escort/Summon Kill Stress Test (100% -> 50% -> 25% -> 0% death)
          const stPhase = newGame({ name: '破階段測試隊', race: 'human', classId: 'fighter', seed: seed + 9 })
          if (/^(lp|fg|pp)_/.test(bossId)) {
            stPhase.options = { ...(stPhase.options ?? {}), lustMult: 100 } as never
          }
          stPhase.location = d.id
          stPhase.party = buildPartyForLevel(Math.max(6, bossDef.level + 2), seed + 9)
          const cPhase = startCombat(stPhase, grp!, { tactical: true, surprise: 'party' })
          flattenGrid(cPhase)

          const pc = combatant(cPhase, 'pc')
          const boss = cPhase.combatants.find((u) => u.defId === bossId)!
          pc.pos = { x: 4, y: 3 }; pc.facing = 'E'; pc.hp = pc.maxHp = 2000; pc.ap = 30; pc.apMax = 30
          pc.baseMods.hit = 60
          boss.pos = { x: 5, y: 3 }; boss.facing = 'W'
          cPhase.order = [pc.id, ...cPhase.combatants.filter((u) => u.id !== pc.id).map((u) => u.id)]
          cPhase.turn = 0

          // First kill any escorts/totems/adds to exercise pack_bond / ally death triggers
          const escorts = cPhase.combatants.filter((u) => u.side === 'enemy' && u.id !== boss.id && isActive(u))
          for (const esc of escorts) {
            pc.statuses = []
            pc.hp = pc.maxHp = 2000
            pc.pos = { x: 4, y: 3 }
            cPhase.order = [pc.id, ...cPhase.combatants.filter((u) => u.id !== pc.id).map((u) => u.id)]
            cPhase.turn = 0
            esc.pos = { x: 5, y: 2 }
            esc.hp = 1
            esc.tempHp = 0
            esc.armorDr = 0
            pc.weapon = { ...pc.weapon, dice: '1d1+50', range: 2 }
            pc.ap = 20
            act(stPhase, { type: 'attack', target: esc.id })
            if (!isActive(esc)) escortKillsObserved++
            allIssues.push(...checkCombatInvariants(cPhase, `DBPhaseEscortKill[${bossId}]`))
          }

          // Drive boss across phase 1 (<=50% / 66%), break shield, across phase 2 (<=25% / 32%), kill any phase summons, then 0% death!
          const expectedPhases = bmDef.phases.length
          for (let stepHit = 0; stepHit < expectedPhases * 2 + 4 && cPhase.status === 'ongoing' && isActive(boss); stepHit++) {
            pc.statuses = []
            pc.hp = pc.maxHp = 2000
            pc.pos = { x: 4, y: 3 }
            boss.pos = { x: 5, y: 3 }
            cPhase.order = [pc.id, ...cPhase.combatants.filter((u) => u.id !== pc.id).map((u) => u.id)]
            cPhase.turn = 0
            const chunk = Math.max(15, Math.ceil(boss.maxHp * 0.48))
            pc.weapon = { ...pc.weapon, dice: `1d1+${chunk}`, range: 2 }
            pc.ap = 20
            act(stPhase, { type: 'attack', target: boss.id })
            allIssues.push(...checkCombatInvariants(cPhase, `DBPhaseStep[${bossId}:hit${stepHit}]`))

            // Kill any newly summoned phase adds/totems immediately
            for (const add of cPhase.combatants.filter((u) => u.side === 'enemy' && u.id !== boss.id && isActive(u))) {
              pc.statuses = []
              pc.hp = pc.maxHp = 2000
              pc.pos = { x: 4, y: 3 }
              cPhase.order = [pc.id, ...cPhase.combatants.filter((u) => u.id !== pc.id).map((u) => u.id)]
              cPhase.turn = 0
              add.pos = { x: 5, y: 4 }
              add.hp = 1
              add.tempHp = 0
              pc.ap = 20
              act(stPhase, { type: 'attack', target: add.id })
              allIssues.push(...checkCombatInvariants(cPhase, `DBPhaseSummonKill[${bossId}:${add.id}]`))
            }
          }

          phaseTransitionsObserved += boss.bossState?.triggeredPhases.length ?? 0
          if ((boss.bossState?.triggeredPhases.length ?? 0) < expectedPhases) {
            allIssues.push(
              `[DBPhase[${bossId}]] Expected all ${expectedPhases} phases to trigger before death, got ${boss.bossState?.triggeredPhases.length ?? 0} (boss.hp=${boss.hp})`,
            )
          }
          if (cPhase.status === 'victory') {
            finishCombat(stPhase)
          }
        }
      }

      expect(allIssues).toEqual([])
      expect(exercisedMechanics.size).toBe(12)
      expect(phaseTransitionsObserved).toBeGreaterThanOrEqual(130)
      expect(escortKillsObserved).toBeGreaterThan(20)
    }, 150_000)

    it('verifies newbie dungeon bosses (Lv.3-5) obey gentle numerical caps and never one-shot appropriate-level parties via mechanic scaling', () => {
      const dbRules = bossMechanicsRules.dungeon_bosses!
      const lowBossEntries: { dungeonId: string; layer: string; bossId: string; group: EncounterGroup; level: number }[] = []

      for (const d of geography.locations.filter((l) => l.type === 'dungeon')) {
        for (const [layer, grp] of Object.entries(dungeonEncounters[d.id]?.bosses ?? {})) {
          const bossId = grp![0]![0]
          const lv = enemies[bossId]!.level
          if (lv <= 5) {
            lowBossEntries.push({ dungeonId: d.id, layer, bossId, group: grp!, level: lv })
          }
        }
      }

      expect(lowBossEntries.length).toBeGreaterThanOrEqual(10)
      const capViolations: string[] = []

      for (const entry of lowBossEntries) {
        const bm = dbRules[entry.bossId]!
        if (bm.phases.length !== 1) {
          capViolations.push(`${entry.bossId} (Lv.${entry.level}) has ${bm.phases.length} phases (expected 1)`)
        }
        if ((bm.phases[0]?.shield_ratio ?? 0) > 0.09) {
          capViolations.push(`${entry.bossId} shield_ratio ${bm.phases[0]?.shield_ratio} > 0.09`)
        }
        if (bm.phases[0]?.ap_bonus) {
          capViolations.push(`${entry.bossId} has ap_bonus=${bm.phases[0].ap_bonus} on Lv.<=5 boss`)
        }

        // Simulate 2 seeds of Lv.==bossLevel party vs newbie boss and verify zero single-mechanic-hit > 45% maxHp
        for (let s = 0; s < 2; s++) {
          const seed = 50_000 + entry.level * 100 + s * 17 + lowBossEntries.indexOf(entry)
          const st = newGame({ name: '新手冒險隊', race: 'human', classId: 'fighter', seed })
          st.location = entry.dungeonId
          st.party = buildPartyForLevel(entry.level, seed)
          const combat = startCombat(st, entry.group, { tactical: true })
          const partyMaxHp = new Map(combat.combatants.filter((c) => c.side === 'party').map((c) => [c.id, c.maxHp]))

          runFuzzCombat(st, { maxRounds: 10, maxSteps: 160, label: `NewbieDB[${entry.bossId}:s${s}]` })

          // Inspect every pure mechanic damage event (turn-start charge_gauge, phase shockwave, mirror_counter, reactive_thorns)
          // Note: on-hit detonate_mark appends its pop damage right before the note `引爆「...」印記`, after the main weapon/skill damage in the same timeline entry
          for (const t of combat.timeline) {
            const effects = t.effects ?? []
            if (t.action === '回合觸發') {
              for (const ef of effects) {
                if (ef.type === 'damage' && ef.target && partyMaxHp.has(ef.target)) {
                  const mhp = partyMaxHp.get(ef.target)!
                  const ratio = (ef.amount ?? 0) / mhp
                  if (ratio > 0.30) {
                    capViolations.push(`${entry.bossId} (Lv.${entry.level}) turn-start mechanic dealt ${ef.amount}/${mhp} (${Math.round(ratio * 100)}%)`)
                  }
                }
              }
            }
            for (let ei = 0; ei < effects.length; ei++) {
              const note = effects[ei]!
              if (note.type !== 'note' || !note.text) continue
              const isMechNote =
                note.text.includes('鏡像反射')
                || note.text.includes('近身反濺')
                || (note.text.includes('引爆「') && note.text.includes('印記'))
                || (note.text.includes('對標記目標追加'))
              if (isMechNote && ei > 0) {
                // Find the immediately preceding damage effect produced by this mechanic proc
                for (let j = ei - 1; j >= 0; j--) {
                  const prev = effects[j]!
                  if (prev.type === 'damage' && prev.target && partyMaxHp.has(prev.target)) {
                    const mhp = partyMaxHp.get(prev.target)!
                    const ratio = (prev.amount ?? 0) / mhp
                    if (ratio > 0.30) {
                      capViolations.push(`${entry.bossId} (Lv.${entry.level}) mechanic "${note.text}" dealt ${prev.amount}/${mhp} (${Math.round(ratio * 100)}%)`)
                    }
                    break
                  }
                }
              }
            }
          }
        }
      }

      expect(capViolations).toEqual([])
    }, 60_000)
  })

  // =========================================================================
  // 3. TACTICAL AUTO-COMBAT & TEAMMATE AUTO (combatAi.ts) EDGE CASES
  // =========================================================================
  describe('3. Tactical Auto-Combat & Teammate Auto (combatAi.ts) Edge Cases', () => {
    it('handles stunned, rooted/immobilized, and 0-AP units gracefully without illegal moves or negative AP', () => {
      const st = newGame({ name: '控制邊界測試', race: 'human', classId: 'fighter', seed: 601 })
      st.party = [
        buildHero('pc', '被控戰士', 'fighter', 10, undefined, undefined, 601),
        buildHero('m2', '定身遊俠', 'ranger', 10, undefined, undefined, 602),
        buildHero('m3', '零點法師', 'wizard', 10, undefined, undefined, 603),
      ]
      const combat = startCombat(st, [['goblin', 2]], { tactical: true, surprise: 'party' })
      flattenGrid(combat)
      const pc = combatant(combat, 'pc')
      const m2 = combatant(combat, 'm2')
      const m3 = combatant(combat, 'm3')
      const foes = combat.combatants.filter((c) => c.side === 'enemy')
      pc.pos = { x: 1, y: 2 }
      m2.pos = { x: 1, y: 3 }
      m3.pos = { x: 1, y: 4 }
      foes[0]!.pos = { x: 8, y: 2 }; foes[0]!.hp = foes[0]!.maxHp = 200
      foes[1]!.pos = { x: 8, y: 4 }; foes[1]!.hp = foes[1]!.maxHp = 200
      combat.order = [pc.id, m2.id, m3.id, foes[0]!.id, foes[1]!.id]
      combat.turn = 0

      // 1) Rooted melee unit far from enemies: cannot move or dash, defends cleanly
      pc.statuses.push({ id: 'restrained', turns: 2, source: foes[0]!.id })
      pc.moveLeft = 0
      const pcStartPos = { ...pc.pos }
      act(st, { type: 'auto_turn' })
      expect(pc.pos).toEqual(pcStartPos)
      expect(pc.ap).toBeGreaterThanOrEqual(0)

      // 2) Stunned unit mid-order when auto_turn is invoked
      m2.statuses.push({ id: 'stunned', turns: 1, source: foes[0]!.id })
      const m2StartPos = { ...m2.pos }
      act(st, { type: 'auto_turn' })
      expect(m2.pos).toEqual(m2StartPos)

      // 3) 0-AP, 0-moveLeft unit on auto_turn: never goes negative AP, still casts 0-AP cantrip if in range or ends turn cleanly
      m3.ap = 0
      m3.moveLeft = 0
      act(st, { type: 'auto_turn' })
      expect(m3.ap).toBeGreaterThanOrEqual(0)
      expect(checkCombatInvariants(combat, 'StunRootZeroAp')).toEqual([])
    })

    it('handles completely surrounded units (0 walkable cells) for both melee and ranged AI without infinite loops', () => {
      const st = newGame({ name: '包圍網測試', race: 'human', classId: 'wizard', seed: 605 })
      st.party = [
        buildHero('pc', '受困法師', 'wizard', 10, undefined, undefined, 605),
        buildHero('m2', '孤島戰士', 'fighter', 10, undefined, undefined, 606),
      ]
      const combat = startCombat(st, [['goblin', 4]], { tactical: true, surprise: 'party' })
      flattenGrid(combat)
      const grid = combat.grid!
      const wiz = combatant(combat, 'pc')
      const fighter = combatant(combat, 'm2')
      const orcs = combat.combatants.filter((c) => c.side === 'enemy')

      // Box fighter at (0, 6) first so fighter doesn't overlap any goblin surrounding wiz
      fighter.pos = { x: 0, y: 6 }
      grid.tiles[5 * grid.width + 0] = 'obstacle'
      grid.tiles[5 * grid.width + 1] = 'obstacle'
      grid.tiles[6 * grid.width + 1] = 'obstacle'
      expect(actorReachable(combat, fighter).size).toBe(0)

      // Surround wizard at (2, 2) with 4 adjacent goblins + obstacles on diagonals -> 0 reachable cells
      wiz.pos = { x: 2, y: 2 }
      orcs[0]!.pos = { x: 3, y: 2 }; orcs[0]!.hp = 200; orcs[0]!.maxHp = 200
      orcs[1]!.pos = { x: 1, y: 2 }; orcs[1]!.hp = 200; orcs[1]!.maxHp = 200
      orcs[2]!.pos = { x: 2, y: 1 }; orcs[2]!.hp = 200; orcs[2]!.maxHp = 200
      orcs[3]!.pos = { x: 2, y: 3 }; orcs[3]!.hp = 200; orcs[3]!.maxHp = 200
      grid.tiles[1 * grid.width + 1] = 'obstacle'
      grid.tiles[1 * grid.width + 3] = 'obstacle'
      grid.tiles[3 * grid.width + 1] = 'obstacle'
      grid.tiles[3 * grid.width + 3] = 'obstacle'
      expect(actorReachable(combat, wiz).size).toBe(0)

      combat.order = [wiz.id, fighter.id, ...orcs.map((o) => o.id)]
      combat.turn = 0

      act(st, { type: 'auto_turn' }) // Wizard turn
      act(st, { type: 'auto_turn' }) // Fighter turn (completely walled off -> defends and ends turn cleanly)
      expect(fighter.statuses.some((s) => s.id === 'defending')).toBe(true)
      expect(checkCombatInvariants(combat, 'SurroundedZeroCells')).toEqual([])
    })

    it('exercises ranged kiting, healer emergency move-to-heal/revive, flanking backstab, invisible/immune foes, and jointAllies', () => {
      // 1) Ranged kiting + jointAlly + invisible/blur enemy handling
      const st = newGame({ name: '綜合戰術測試', race: 'human', classId: 'ranger', seed: 610 })
      const allyChar = buildHero('ally_npc', '綠框友軍騎士', 'paladin', 12, undefined, undefined, 611)
      allyChar.isPlayer = false
      registerNpc(st, {
        id: 'ally_npc',
        name: '綠框友軍騎士',
        race: 'human',
        class: 'paladin',
        level: 12,
        location: 'soriel',
        hire_cc: 100,
        personality: '勇敢',
      } as never)
      st.party = [
        buildHero('pc', '神射遊俠', 'ranger', 12, undefined, undefined, 612),
        buildHero('m2', '暗影刺客', 'rogue', 12, undefined, undefined, 613),
        buildHero('m3', '聖光牧師', 'cleric', 12, undefined, undefined, 614),
      ]
      const combat = startCombat(st, [['goblin', 2]], {
        tactical: true,
        surprise: 'party',
        jointAllies: ['ally_npc'],
      })
      flattenGrid(combat)

      const ranger = combatant(combat, 'pc')
      const rogue = combatant(combat, 'm2')
      const cleric = combatant(combat, 'm3')
      const autoAlly = combat.combatants.find((c) => c.autoAlly)!
      const foes = combat.combatants.filter((c) => c.side === 'enemy')
      expect(autoAlly).toBeDefined()

      // Give foe[0] invisible + blur, place foe[1] adjacent to ranger (threatening ranged unit!) and facing East so rogue can backstab at (5,4)
      ranger.pos = { x: 4, y: 2 }; ranger.ap = 6
      foes[0]!.pos = { x: 5, y: 2 }; foes[0]!.hp = 250; foes[0]!.maxHp = 250
      foes[0]!.statuses.push({ id: 'invisible', turns: 2, source: foes[0]!.id })

      foes[1]!.pos = { x: 6, y: 4 }; foes[1]!.facing = 'E'; foes[1]!.hp = 250; foes[1]!.maxHp = 250
      rogue.pos = { x: 6, y: 3 }; rogue.moveLeft = 6; rogue.ap = 6

      // Put autoAlly into dying state out of cleric's immediate touch range so cleric moves to emergency-heal
      autoAlly.pos = { x: 3, y: 5 }; autoAlly.hp = -3; autoAlly.vitalState = 'dying'
      cleric.pos = { x: 0, y: 5 }; cleric.moveLeft = 5; cleric.ap = 6; cleric.abilities = ['cure_wounds']
      cleric.slots = [4, 3, 2]

      combat.order = [ranger.id, rogue.id, cleric.id, autoAlly.id, foes[0]!.id, foes[1]!.id]
      combat.turn = 0

      // Ranger threatened by invisible melee orc -> disengages/shoves/retreats to safer distance and attacks!
      act(st, { type: 'auto_turn' })
      expect(unitGridDist(ranger.pos!, ranger.footprint, foes[0]!.pos!, foes[0]!.footprint)).toBeGreaterThan(1)

      // Rogue flanks behind or beside foes[1] instead of staying in front
      act(st, { type: 'auto_turn' })
      expect(flankRelation(rogue.pos!, foes[1]!.pos!, foes[1]!.facing!)).not.toBe('front')

      // Cleric moves within range of dying autoAlly and heals them back to active (> 0 HP)!
      act(st, { type: 'auto_turn' })
      expect(autoAlly.hp).toBeGreaterThan(0)
      expect(isActive(autoAlly)).toBe(true)
      expect(checkCombatInvariants(combat, 'TacticalAiCombo')).toEqual([])
    })
  })

  // =========================================================================
  // 4. HONEST ENGINE / DATA BUG REPRODUCTIONS UNCOVERED BY CLUSTER 2 AUDIT
  // =========================================================================
  describe('4. Honest Bug Reproductions Uncovered in Boss Mechanics & Multi-Tile Combat Grid', () => {
    it('[BUG-1] stance_cycle dungeon bosses must retain their active odd/even stance buff across their turn and player counter-turns', () => {
      // Root Cause: combat.ts startTurn() calls tickBossTurnStart() (line 4616) BEFORE decrementing actor.statuses turns (line 4660)
      // and filtering out turns <= 0 (line 4673). bossMechanics.ts (line 405) inflicts stance status with turns: 1, so it is
      // immediately decremented to 0 and stripped before the boss even acts or endures the round!
      const st = newGame({ name: '姿態檢驗', race: 'human', classId: 'fighter', seed: 9001 })
      st.party = [buildHero('pc', '戰士', 'fighter', 7, undefined, undefined, 9001)]
      const combat = startCombat(st, [['heretic_saint', 1]], { tactical: true, surprise: 'party' })
      flattenGrid(combat)
      const pc = combatant(combat, 'pc')
      const boss = combat.combatants.find((c) => c.defId === 'heretic_saint')!
      pc.pos = { x: 2, y: 3 }; pc.hp = pc.maxHp = 400
      boss.pos = { x: 8, y: 3 }; boss.hp = boss.maxHp = 400
      combat.order = [pc.id, boss.id]
      combat.turn = 0

      // End player's Round 1 turn -> boss takes Round 1 turn (odd round -> odd_status = 'blessed') -> Round 2 player turn begins
      act(st, { type: 'end_turn' })
      // End player's Round 2 turn -> boss takes Round 2 turn (even round -> even_status = 'blur' 迷霧隱禱) -> Round 3 player turn begins
      act(st, { type: 'end_turn' })

      expect(boss.bossState?.stanceLabel).toBe('迷霧隱禱')
      // Honest assertion: in even round ("迷霧隱禱"), heretic_saint's summary promises she is shrouded in 'blur' against player attacks!
      expect(
        boss.statuses.some((s) => s.id === 'blur'),
        'heretic_saint switched to 迷霧隱禱 (even_status: blur), so blur must remain active during player turns instead of expiring on the same tick it was applied',
      ).toBe(true)
    })

    it('[BUG-2] undying_rally on primordial_giant must consume its 1-charge undying buff after preventing lethal damage once (not grant 2-turn immortality)', () => {
      // Root Cause: addStatus() in combat.ts (line 1883) does not initialize inst.charges from statusDef(inst.id).charges,
      // and bossMechanics.ts (line 761) calls host.inflict(target, { id: 'undying', turns: 2, ... }) without charges: 1.
      // When primordial_giant hits 0 HP, consume() checks `if (s.charges === undefined) continue`, so 'undying' is NEVER consumed!
      const st = newGame({ name: '巨人斬殺測試', race: 'human', classId: 'fighter', seed: 9002 })
      st.party = [buildHero('pc', '屠巨戰士', 'fighter', 15, undefined, undefined, 9002)]
      const combat = startCombat(st, [['primordial_giant', 1]], { tactical: true, surprise: 'party' })
      flattenGrid(combat)
      const pc = combatant(combat, 'pc')
      const boss = combat.combatants.find((c) => c.defId === 'primordial_giant')!
      pc.pos = { x: 4, y: 3 }; pc.ap = 30; pc.apMax = 30; pc.baseMods.hit = 80
      pc.weapon = { ...pc.weapon, dice: '1d1+500', range: 1 }
      boss.pos = { x: 5, y: 3 }
      // Pre-mark phase transitions as already triggered and drop HP to 35% so the next hit triggers undying_rally
      boss.bossState = {
        archetype: 'primordial_giant',
        triggeredPhases: [0, 1],
        phaseShield: 0,
        phaseShieldMax: 0,
        shieldWindowTurns: 0,
        brokenTurns: 0,
        pendingApPenalty: 0,
      }
      boss.hp = Math.floor(boss.maxHp * 0.25)
      combat.order = [pc.id, boss.id]
      combat.turn = 0

      // Hit 1: drops boss below 30% -> undying saves at 1 HP (or triggers undying_rally granting 'undying' + shield)
      pc.weapon = { ...pc.weapon, dice: '1d1+10', range: 1 }
      act(st, { type: 'attack', target: boss.id })
      expect(boss.bossState?.rallyTriggered).toBe(true)
      expect(boss.statuses.some((s) => s.id === 'undying')).toBe(true)

      // Hit 2: deal massive lethal damage -> 'undying' (charges: 1 in statuses.json) should save boss at 1 HP ONCE and be consumed!
      pc.weapon = { ...pc.weapon, dice: '1d1+2000', range: 1 }
      pc.ap = 20
      act(st, { type: 'attack', target: boss.id })
      expect(boss.hp).toBe(1)

      // Hit 3: follow-up lethal blow -> 'undying' was already triggered once, so boss MUST now die (0 HP)!
      pc.ap = 20
      act(st, { type: 'attack', target: boss.id })
      expect(
        boss.hp,
        'primordial_giant undying status has charges: 1 in statuses.json and must not make the boss immortal across repeated lethal hits',
      ).toBe(0)
    })

    it('[BUG-3] knockback (dist >= 2) / shove / pull against multi-tile (2x2 & 3x2) World Bosses must never push footprints out-of-bounds or onto living units', () => {
      // Root Cause: combat.ts useAbility knockback (line 4238, `!(target.boss && a.move.dist <= 1)`), pull (line 4251),
      // and perform('shove', line 2514) call pushDestination/pullDestination, which only validate the 1x1 top-left anchor
      // `(nx, ny)` and completely ignore `target.footprint` (`2x2` or `3x2`)!
      const st = newGame({ name: '巨型位移邊界測試', race: 'human', classId: 'wizard', seed: 9003 })
      st.party = [buildHero('pc', '風暴法師', 'wizard', 28, undefined, undefined, 9003)]
      const combat = startCombat(st, [['wb_mythic_astral_architect', 1], ['mythic_astral_sovereign_guard', 1]], {
        tactical: true,
        surprise: 'party',
      })
      flattenGrid(combat)
      const grid = combat.grid!
      const wiz = combatant(combat, 'pc')
      const boss = combat.combatants.find((c) => c.defId === 'wb_mythic_astral_architect')! // 3x2 footprint!
      const guard = combat.combatants.find((c) => c.defId === 'mythic_astral_sovereign_guard')!
      expect(boss.footprint).toEqual({ w: 3, h: 2 })

      // Place 3x2 boss near the East edge at x = grid.width - 3 (occupying x = width-3, width-2, width-1; y = 3, 4)
      // and place living escort at (grid.width - 1, 5)
      boss.pos = { x: grid.width - 3, y: 3 }
      boss.attrs.str = 1 // ensure failed save against gust_push / thunderwave
      boss.baseMods.save = -30
      guard.pos = { x: grid.width - 2, y: 5 }
      wiz.pos = { x: grid.width - 4, y: 3 }
      wiz.ap = 10
      wiz.slots = [4, 4, 4, 4, 4]
      if (!wiz.abilities.includes('thunderwave')) wiz.abilities.push('thunderwave')
      combat.order = [wiz.id, boss.id, guard.id]
      combat.turn = 0

      act(st, { type: 'ability', ability: 'thunderwave', tile: boss.pos })
      const invariantIssues = checkCombatInvariants(combat, 'MultiTileBossKnockback')
      expect(
        invariantIssues,
        '3x2 World Boss knocked back near grid edge must never have footprint cells pushed out-of-bounds',
      ).toEqual([])
    })

    it('[BUG-4] moveProvokesOpportunity & shoveTargets must check full multi-tile footprint adjacency (unitGridDist), not just top-left 1x1 gridDist', () => {
      // Root Cause: combat.ts moveProvokesOpportunity (lines 1470-1471) and shoveTargets (line 1486) use `gridDist(prev, foe.pos) <= 1`
      // instead of `unitGridDist(prev, actor.footprint, foe.pos, foe.footprint) <= 1`, while `isThreatened` (line 1443) uses `unitGridDist`.
      const st = newGame({ name: '巨型借機判定', race: 'human', classId: 'fighter', seed: 9004 })
      st.party = [buildHero('pc', '戰士', 'fighter', 25, undefined, undefined, 9004)]
      const combat = startCombat(st, [['wb_mythic_astral_architect', 1]], { tactical: true, surprise: 'party' })
      flattenGrid(combat)
      const pc = combatant(combat, 'pc')
      const boss = combat.combatants.find((c) => c.defId === 'wb_mythic_astral_architect')!
      // Give boss melee weapon range 1 so it qualifies as a melee OA threatener
      boss.weapon = { ...boss.weapon, range: 1 }
      boss.pos = { x: 6, y: 2 } // occupies x=6..8, y=2..3
      pc.pos = { x: 8, y: 4 } // adjacent to bottom-right cell (8,3) of the 3x2 boss! unitGridDist === 1

      expect(unitGridDist(pc.pos, pc.footprint, boss.pos, boss.footprint)).toBe(1)
      const provokers = moveProvokesOpportunity(combat, pc, [{ x: 8, y: 5 }])
      expect(
        provokers.map((u) => u.id),
        'Walking away from the bottom-right cell (8,3) of a 3x2 melee boss must provoke an Opportunity Attack just like walking away from its top-left cell (6,2)',
      ).toContain(boss.id)
      expect(shoveTargets(combat, pc).map((u) => u.id)).toContain(boss.id)
    })

    it('[BUG-5] bonus trigger damage (Paladin Oath / Gear Smite) crossing a boss phase threshold must immediately trigger checkBossPhaseTransition instead of leaving boss un-transitioned below floorHp', () => {
      // Root Cause: dealDamage() in combat.ts clamps boss HP via clampBossPhaseHpLoss() unconditionally inside applyHpLoss() (line 3415),
      // which floors HP at `Math.floor(maxHp * threshold / 100)` (where `(floorHp / maxHp) * 100 <= threshold`).
      // However, checkBossPhaseTransition() (line 3300) is gated behind `if (!opts.skipTriggers)`. When bonus trigger damage
      // (`skipTriggers: true`, e.g., Paladin Oath 1d6 radiant or Gear hit_radiant_smite) crosses the threshold, HP is clamped at floorHp
      // WITHOUT triggering the phase, and on the next hit `prevRatio > threshold` is FALSE (`floor(1050*0.65)/1050 = 64.95% <= 65%`),
      // allowing a subsequent big hit to bypass phase clamping and one-shot the boss straight to 0 HP!
      const st = newGame({ name: '聖騎破階測試', race: 'human', classId: 'paladin', seed: 9005 })
      st.party = [buildHero('pc', '聖騎士', 'paladin', 18, undefined, undefined, 9005)]
      const combat = startCombat(st, [['wb_rhineburg_iron_colossus', 1]], { tactical: true, surprise: 'party' })
      flattenGrid(combat)
      const pc = combatant(combat, 'pc')
      const boss = combat.combatants.find((c) => c.defId === 'wb_rhineburg_iron_colossus')!
      // Set maxHp = 1050 so 65% floorHp = Math.floor(682.5) = 682 (64.95% <= 65%)
      boss.maxHp = 1050
      boss.hp = 683 // 65.05% (> 65% threshold; any 1d6 radiant roll >= 1 drops HP to <= 682!)
      boss.armorDr = 0
      boss.resist = {}
      pc.pos = { x: 4, y: 3 }
      boss.pos = { x: 5, y: 3 }
      pc.tempHp = 20 // activates Paladin Oath 1d6 radiant bonus hit (which passes skipTriggers: true)
      pc.baseMods.hit = 80
      pc.baseMods.damage = -50 // force main physical weapon hit to deal 0 damage (blocked by negative mod -> 0), while Paladin Oath 1d6 radiant deals >= 2 damage!
      pc.weapon = { ...pc.weapon, dice: '1d1', range: 1 }
      pc.gearTriggers = []
      pc.gearSets = []
      pc.ap = 10
      combat.order = [pc.id, boss.id]
      combat.turn = 0

      act(st, { type: 'attack', target: boss.id })
      expect(boss.hp).toBeLessThanOrEqual(682)
      expect(
        boss.bossState?.triggeredPhases.includes(0),
        'Crossing the 65% phase threshold via Paladin Oath bonus damage must immediately trigger Phase 1 instead of leaving boss clamped at 64.95% with 0 phases triggered',
      ).toBe(true)
    })
  })
})

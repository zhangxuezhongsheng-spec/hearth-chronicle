import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  carriedAbilities, combatBonuses, createNpc, isCantrip, loadoutCapsOf, luckyThreshold, recalc,
} from '@/engine/character'
import {
  act, currentActor, defenseMult, startCombat, type Combatant, type CombatState,
} from '@/engine/combat'
import { abilities, subclasses } from '@/engine/data'
import { generateLoadout, syncGear } from '@/engine/gear'
import { Rng } from '@/engine/rng'
import { newGame } from '@/engine/state'
import {
  clearSubclass, grantSubclassMilestoneAbilities, unlockedSubclassMilestones,
} from '@/engine/subclasses'
import type { Character } from '@/engine/types'

// ============================================================================
// Constants & Configurations
// ============================================================================

const REPORT_PATH =
  'C:/Users/ASUS/.gemini/antigravity/brain/94397692-d5c6-4c36-972c-833609a4c129/scratch/subclass_5e/balance_arena_report.json'

const ALL_CLASSES = [
  'fighter', 'barbarian', 'paladin', 'ranger', 'rogue', 'monk',
  'bard', 'cleric', 'druid', 'wizard', 'wufu', 'xianshi',
] as const

const ALL_SUBCLASSES = Object.keys(subclasses)

type PeerGroup = 'Striker' | 'BruiserTank' | 'Caster' | 'Support'

const PEER_GROUP_OF: Record<string, PeerGroup> = {
  // Strikers (8)
  rogue_assassin: 'Striker',
  rogue_swashbuckler: 'Striker',
  ranger_hunter: 'Striker',
  ranger_gloom_stalker: 'Striker',
  monk_shadow: 'Striker',
  paladin_vengeance: 'Striker',
  barbarian_berserker: 'Striker',
  bard_swords: 'Striker',
  // Bruisers / Tanks (7)
  fighter_champion: 'BruiserTank',
  fighter_battle_master: 'BruiserTank',
  barbarian_totem: 'BruiserTank',
  monk_open_hand: 'BruiserTank',
  wufu_badao: 'BruiserTank',
  wufu_qimai: 'BruiserTank',
  druid_moon: 'BruiserTank',
  // Casters (4)
  wizard_evocation: 'Caster',
  xianshi_jianxiu: 'Caster',
  cleric_light: 'Caster',
  druid_spores: 'Caster',
  // Supports (5)
  cleric_life: 'Support',
  paladin_devotion: 'Support',
  bard_lore: 'Support',
  wizard_abjuration: 'Support',
  xianshi_fulu: 'Support',
}

/** Identical 3-ally template per parentClass so Base vs Subclass A vs Subclass B is 100% apples-to-apples */
const ALLY_TEMPLATE_FOR_CLASS: Record<string, [string, string, string]> = {
  fighter: ['ranger', 'wizard', 'cleric'],
  barbarian: ['ranger', 'wizard', 'cleric'],
  paladin: ['ranger', 'wizard', 'cleric'],
  wufu: ['ranger', 'wizard', 'cleric'],
  rogue: ['fighter', 'wizard', 'cleric'],
  monk: ['fighter', 'wizard', 'cleric'],
  ranger: ['fighter', 'wizard', 'cleric'],
  wizard: ['fighter', 'ranger', 'cleric'],
  xianshi: ['fighter', 'ranger', 'cleric'],
  cleric: ['fighter', 'ranger', 'wizard'],
  druid: ['fighter', 'ranger', 'wizard'],
  bard: ['fighter', 'ranger', 'wizard'],
}

// Prebuild name -> sc_* ability id lookup for exact timeline matching
const SC_ABILITIES = Object.values(abilities).filter((a) => a.id.startsWith('sc_'))
const SC_NAME_TO_ID = new Map<string, string>()
for (const a of SC_ABILITIES) {
  SC_NAME_TO_ID.set(a.name, a.id)
}

function matchScAbilityId(actionText: string): string | null {
  // Timeline actions look like "指揮打擊", "秘典借法・熾星爆（3 環）", or "塑形新星（1 環・奧術回響）"
  const clean = actionText.split(/[（(]/)[0]!.replace(/・奧術回響$/, '').trim()
  return SC_NAME_TO_ID.get(clean) ?? null
}

function parseShieldFromNote(text: string): number {
  let sum = 0
  const m1 = text.match(/臨時生命值\s*\d+（\+(\d+)）/)
  if (m1) sum += Number(m1[1])
  const re2 = /(\d+)\s*點[^\s，。；]*盾/g
  let m2: RegExpExecArray | null
  while ((m2 = re2.exec(text)) !== null) {
    sum += Number(m2[1])
  }
  return sum
}

// ============================================================================
// Deterministic Hero Builder (Strict Apples-to-Apples Base vs Subclass)
// ============================================================================

function buildHero(
  id: string,
  name: string,
  classId: string,
  level: number,
  subclassId: string | undefined,
  seed: number,
  equipSubclassSkills = true,
): Character {
  const rng = new Rng(seed)
  const c = createNpc(
    { id, name, race: 'human', class: classId, level, location: 'soriel', hire_cc: 0, personality: '沉穩' } as never,
    rng,
  )
  c.isPlayer = id === 'pc'
  // Always strip auto-assigned NPC subclass first so base & subclass share identical base stats/abilities
  clearSubclass(c)
  delete c.loadout
  delete c.cantripLoadout

  // Deterministic identical gear for base and subclasses at same seed
  const gearRng = new Rng(seed + 9973)
  c.gear = generateLoadout(classId, level, gearRng, 'human')

  if (subclassId) {
    c.subclass = subclassId
    grantSubclassMilestoneAbilities(c)
    if (equipSubclassSkills) {
      // Ensure unlocked sc_* skills are actively carried within the exact standard loadout cap
      const caps = loadoutCapsOf(c)
      const unlockedSc = unlockedSubclassMilestones(c)
        .flatMap((m) => m.grantAbilities ?? [])
        .filter((abId) => c.abilities.includes(abId))
      const scMain = unlockedSc.filter((abId) => !isCantrip(abId))
      const baseMain = carriedAbilities(c, caps).filter((abId) => !isCantrip(abId) && !scMain.includes(abId))
      const finalMain = [...scMain, ...baseMain].slice(0, caps.main > 0 ? caps.main : 99)
      c.loadout = finalMain
    }
  }

  syncGear(c, c.weapon)
  recalc(c)
  c.hp = c.maxHp
  return c
}

// ============================================================================
// Battle Simulator & Invariant Tracker
// ============================================================================

interface InvariantViolations {
  nanOrInf: string[]
  stuckBattles: string[]
  apCapViolations: string[]
  passiveApCapViolations: string[]
  drFloorViolations: string[]
  tempHpCapViolations: string[]
  critOverflowViolations: string[]
  stalematesOver20Rounds: string[]
}

interface SingleBattleMetrics {
  win: boolean
  status: string
  rounds: number
  heroDamage: number
  heroDpr: number
  heroHeal: number
  heroShield: number
  heroHealShieldPerRound: number
  heroHpPctEnd: number
  partyHpPctEnd: number
  heroTurns: number
  heroApSpentSamples: number[]
  maxBonusApTurn: number
  maxPassiveBonusApTurn: number
  maxSingleTurnDamage: number
  partyDamage: number
  partyDpr: number
  scSkillCasts: Record<string, number>
  bossMaxHp?: number
  bossPeakSingleTurnDmgPct?: number
  bossActionsTaken?: number
  bossPhasesTriggered?: number
  enemyActionsTaken: number
}

function checkCombatInvariants(
  label: string,
  combat: CombatState,
  violations: InvariantViolations,
) {
  for (const c of combat.combatants) {
    if (
      !Number.isFinite(c.hp) || !Number.isFinite(c.maxHp) || !Number.isFinite(c.tempHp)
      || !Number.isFinite(c.ap) || !Number.isFinite(c.apMax)
    ) {
      violations.nanOrInf.push(`${label}:${c.id}(hp=${c.hp},ap=${c.ap},tempHp=${c.tempHp})`)
    }
    if (c.side === 'party') {
      const usedTimeStop = (c.usedCombat?.time_stop ?? 0) > 0
      if (!usedTimeStop && (c.apMax > 9 || c.ap > 9)) {
        violations.apCapViolations.push(`${label}:${c.id}(ap=${c.ap},apMax=${c.apMax})`)
      }
      if (!usedTimeStop && (c.apGainedTurn ?? 0) > 4) {
        violations.apCapViolations.push(`${label}:${c.id}(apGainedTurn=${c.apGainedTurn})`)
      }
      if ((c.passiveState?.passiveBonusApTurn ?? 0) > 2) {
        violations.passiveApCapViolations.push(`${label}:${c.id}(passiveAp=${c.passiveState?.passiveBonusApTurn})`)
      }
      // Allow +1 rounding slack over 50% ultimate cap
      if (c.tempHp > Math.round(c.maxHp * 0.5) + 1) {
        violations.tempHpCapViolations.push(`${label}:${c.id}(tempHp=${c.tempHp},maxHp=${c.maxHp})`)
      }
      // Check non-immune DR floor >= 0.25 on slashing & fire
      for (const dt of ['slashing', 'fire']) {
        const dm = defenseMult(c, dt, combat)
        if (dm > 0 && dm < 0.25) {
          violations.drFloorViolations.push(`${label}:${c.id}(defenseMult[${dt}]=${dm})`)
        }
      }
    }
  }
}

function simulateBattle(opts: {
  label: string
  party: Character[]
  enemies: [string, number][]
  seed: number
  heroId?: string
  violations: InvariantViolations
  maxSteps?: number
}): SingleBattleMetrics {
  const { label, party, enemies: enc, seed, violations, maxSteps = 260 } = opts
  const heroId = opts.heroId ?? party[0]!.id

  // Static pre-battle checks on party
  for (const ch of party) {
    const bonuses = combatBonuses(ch)
    if (bonuses.ap_regen.total > 6) {
      violations.apCapViolations.push(`${label}:${ch.id}(ap_regen=${bonuses.ap_regen.total})`)
    }
    const baseCrit = luckyThreshold(ch.attrs, 0)
    if (baseCrit > 20 || baseCrit < 14) {
      violations.critOverflowViolations.push(`${label}:${ch.id}(baseCrit=${baseCrit})`)
    }
  }

  const st = newGame({ name: party[0]!.name, race: 'human', classId: party[0]!.class, seed })
  st.party = party
  const combat = startCombat(st, enc, { skipDeploy: true })

  const heroRef = combat.combatants.find((c) => c.id === heroId)!
  const bossRef = combat.combatants.find((c) => c.boss)
  const bossMaxHp = bossRef?.maxHp

  let heroTurns = 0
  const heroApSpentSamples: number[] = []
  let maxBonusApTurn = 0
  let maxPassiveBonusApTurn = 0

  let guard = 0
  while (combat.status === 'ongoing' && guard++ < maxSteps) {
    const cur = currentActor(combat)
    if (!cur || cur.side !== 'party') break

    const isHeroTurn = cur.id === heroId
    const apBefore = cur.ap
    const roundBefore = combat.round

    act(st, { type: 'auto_turn' })
    checkCombatInvariants(label, combat, violations)

    if (isHeroTurn) {
      heroTurns++
      const nextCur = currentActor(combat)
      // If turn did not immediately wrap back around to heroRef (which resets apGainedTurn), sample exact AP metrics
      if (combat.status !== 'ongoing' || nextCur?.id !== heroId || combat.round === roundBefore) {
        const gained = heroRef.apGainedTurn ?? 0
        const pGained = heroRef.passiveState?.passiveBonusApTurn ?? 0
        if (gained > maxBonusApTurn) maxBonusApTurn = gained
        if (pGained > maxPassiveBonusApTurn) maxPassiveBonusApTurn = pGained
        const spent = Math.max(0, apBefore + gained - heroRef.ap)
        if (Number.isFinite(spent)) heroApSpentSamples.push(spent)
      }
    }
  }

  if (combat.status === 'ongoing') {
    violations.stuckBattles.push(`${label}(rounds=${combat.round},steps=${guard})`)
  }
  if (combat.round > 20) {
    violations.stalematesOver20Rounds.push(`${label}(rounds=${combat.round},status=${combat.status})`)
  }

  // Analyze full combat timeline
  const partyIds = new Set(combat.combatants.filter((c) => c.side === 'party').map((c) => c.id))
  const enemyIds = new Set(combat.combatants.filter((c) => c.side === 'enemy').map((c) => c.id))

  let heroDamage = 0
  let heroHeal = 0
  let heroShield = 0
  let partyDamage = 0
  let enemyActionsTaken = 0
  let bossActionsTaken = 0
  const heroDmgByRound = new Map<number, number>()
  const heroDmgToBossByRound = new Map<number, number>()
  const scSkillCasts: Record<string, number> = {}

  for (const entry of combat.timeline) {
    const rnd = entry.round ?? 1
    if (enemyIds.has(entry.actor)) {
      enemyActionsTaken++
      if (bossRef && entry.actor === bossRef.id) bossActionsTaken++
    }
    if (entry.actor === heroId) {
      const scId = matchScAbilityId(entry.action)
      if (scId) scSkillCasts[scId] = (scSkillCasts[scId] ?? 0) + 1
    }

    for (const ef of entry.effects ?? []) {
      if (ef.type === 'damage') {
        const amt = ef.amount ?? 0
        if (!Number.isFinite(amt)) {
          violations.nanOrInf.push(`${label}:timeline_dmg(${amt})`)
          continue
        }
        const targetIsEnemy = ef.target ? enemyIds.has(ef.target) : (entry.target ? enemyIds.has(entry.target) : false)
        if (partyIds.has(entry.actor) && targetIsEnemy && !entry.friendlyFire) {
          partyDamage += amt
          if (entry.actor === heroId) {
            heroDamage += amt
            heroDmgByRound.set(rnd, (heroDmgByRound.get(rnd) ?? 0) + amt)
            if (bossRef && (ef.target === bossRef.id || (!ef.target && entry.target === bossRef.id))) {
              heroDmgToBossByRound.set(rnd, (heroDmgToBossByRound.get(rnd) ?? 0) + amt)
            }
          }
        }
      } else if (ef.type === 'heal') {
        const amt = ef.amount ?? 0
        if (!Number.isFinite(amt)) {
          violations.nanOrInf.push(`${label}:timeline_heal(${amt})`)
          continue
        }
        if (entry.actor === heroId) heroHeal += amt
      } else if (ef.type === 'note' && ef.text) {
        if (entry.actor === heroId) {
          heroShield += parseShieldFromNote(ef.text)
        }
      }
    }
  }

  const rounds = Math.max(1, combat.round)
  const maxSingleTurnDamage = heroDmgByRound.size > 0 ? Math.max(...heroDmgByRound.values()) : 0
  const maxBossTurnDmg = heroDmgToBossByRound.size > 0 ? Math.max(...heroDmgToBossByRound.values()) : 0

  const partyUnits = combat.combatants.filter((c) => c.side === 'party' && !c.summoned)
  const heroHpPctEnd = Math.max(0, heroRef.hp) / Math.max(1, heroRef.maxHp)
  const partyHpPctEnd =
    partyUnits.reduce((s, u) => s + Math.max(0, u.hp) / Math.max(1, u.maxHp), 0) / Math.max(1, partyUnits.length)

  return {
    win: combat.status === 'victory',
    status: combat.status,
    rounds,
    heroDamage,
    heroDpr: heroDamage / rounds,
    heroHeal,
    heroShield,
    heroHealShieldPerRound: (heroHeal + heroShield) / rounds,
    heroHpPctEnd,
    partyHpPctEnd,
    heroTurns,
    heroApSpentSamples,
    maxBonusApTurn,
    maxPassiveBonusApTurn,
    maxSingleTurnDamage,
    partyDamage,
    partyDpr: partyDamage / rounds,
    scSkillCasts,
    bossMaxHp,
    bossPeakSingleTurnDmgPct: bossMaxHp ? (maxBossTurnDmg / bossMaxHp) * 100 : undefined,
    bossActionsTaken: bossRef ? bossActionsTaken : undefined,
    bossPhasesTriggered: bossRef ? (bossRef.bossState?.triggeredPhases.length ?? 0) : undefined,
    enemyActionsTaken,
  }
}

// ============================================================================
// Aggregators & Statistics
// ============================================================================

interface BucketSummary {
  battles: number
  winRatePct: number
  avgRounds: number
  avgDpr: number
  avgHealShieldPerRound: number
  avgEffectiveContrib: number
  avgHeroHpPctEnd: number
  avgPartyHpPctEnd: number
  avgApSpentPerTurn: number
  maxBonusApTurn: number
  maxPassiveBonusApTurn: number
  maxSingleTurnDamage: number
  avgPartyDpr: number
  avgBossPeakSingleTurnPct?: number
  maxBossPeakSingleTurnPct?: number
  avgBossActionsTaken?: number
  minBossActionsTaken?: number
}

function summarizeBucket(list: SingleBattleMetrics[]): BucketSummary {
  const n = Math.max(1, list.length)
  const avgDpr = list.reduce((s, b) => s + b.heroDpr, 0) / n
  const avgHS = list.reduce((s, b) => s + b.heroHealShieldPerRound, 0) / n
  const allApSamples = list.flatMap((b) => b.heroApSpentSamples)
  const avgAp = allApSamples.length > 0 ? allApSamples.reduce((s, x) => s + x, 0) / allApSamples.length : 0

  const bossPeakList = list.map((b) => b.bossPeakSingleTurnDmgPct).filter((x): x is number => x !== undefined)
  const bossActList = list.map((b) => b.bossActionsTaken).filter((x): x is number => x !== undefined)

  return {
    battles: list.length,
    winRatePct: round2((list.filter((b) => b.win).length / n) * 100),
    avgRounds: round2(list.reduce((s, b) => s + b.rounds, 0) / n),
    avgDpr: round2(avgDpr),
    avgHealShieldPerRound: round2(avgHS),
    avgEffectiveContrib: round2(avgDpr + avgHS * 0.65),
    avgHeroHpPctEnd: round2((list.reduce((s, b) => s + b.heroHpPctEnd, 0) / n) * 100),
    avgPartyHpPctEnd: round2((list.reduce((s, b) => s + b.partyHpPctEnd, 0) / n) * 100),
    avgApSpentPerTurn: round2(avgAp),
    maxBonusApTurn: Math.max(0, ...list.map((b) => b.maxBonusApTurn)),
    maxPassiveBonusApTurn: Math.max(0, ...list.map((b) => b.maxPassiveBonusApTurn)),
    maxSingleTurnDamage: Math.max(0, ...list.map((b) => b.maxSingleTurnDamage)),
    avgPartyDpr: round2(list.reduce((s, b) => s + b.partyDpr, 0) / n),
    ...(bossPeakList.length > 0 ? {
      avgBossPeakSingleTurnPct: round2(bossPeakList.reduce((s, x) => s + x, 0) / bossPeakList.length),
      maxBossPeakSingleTurnPct: round2(Math.max(...bossPeakList)),
    } : {}),
    ...(bossActList.length > 0 ? {
      avgBossActionsTaken: round2(bossActList.reduce((s, x) => s + x, 0) / bossActList.length),
      minBossActionsTaken: Math.min(...bossActList),
    } : {}),
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function median(arr: number[]): number {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

function mean(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0
}

function cvPct(arr: number[]): number {
  if (arr.length < 2) return 0
  const m = mean(arr)
  if (m === 0) return 0
  const variance = arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length
  return round2((Math.sqrt(variance) / m) * 100)
}

function make4Party(classId: string, level: number, subclassId: string | undefined, seed: number): Character[] {
  const allies = ALLY_TEMPLATE_FOR_CLASS[classId]!
  return [
    buildHero('pc', `待測_${subclassId ?? classId}`, classId, level, subclassId, seed),
    buildHero('m2', `隊友_${allies[0]}`, allies[0], level, undefined, seed + 101),
    buildHero('m3', `隊友_${allies[1]}`, allies[1], level, undefined, seed + 202),
    buildHero('m4', `隊友_${allies[2]}`, allies[2], level, undefined, seed + 303),
  ]
}

// ============================================================================
// Shared Telemetry Store Across Describe Blocks
// ============================================================================

const violations: InvariantViolations = {
  nanOrInf: [],
  stuckBattles: [],
  apCapViolations: [],
  passiveApCapViolations: [],
  drFloorViolations: [],
  tempHpCapViolations: [],
  critOverflowViolations: [],
  stalematesOver20Rounds: [],
}

const scSkillCastTotals: Record<string, number> = {}
for (const a of SC_ABILITIES) scSkillCastTotals[a.id] = 0

function recordScCasts(casts: Record<string, number>) {
  for (const [k, v] of Object.entries(casts)) {
    scSkillCastTotals[k] = (scSkillCastTotals[k] ?? 0) + v
  }
}

// Keyed by specId (24 subclass IDs + 12 `base_<classId>` IDs)
const arenaAResults: Record<string, Record<string, BucketSummary>> = {}
const arenaBResults: Record<string, Record<string, BucketSummary>> = {}
const arenaCResults: {
  lv10Unbuilt: Record<string, BucketSummary>
  lv15Geared: Record<string, BucketSummary>
} = { lv10Unbuilt: {}, lv15Geared: {} }

const npcLoadoutDiagnostic: {
  testedAtLv11: number
  totalGrantedSc: number
  autoEquippedByCreateNpc: number
  benchedByCreateNpc: number
  benchedExamples: string[]
} = {
  testedAtLv11: 0,
  totalGrantedSc: 0,
  autoEquippedByCreateNpc: 0,
  benchedByCreateNpc: 0,
  benchedExamples: [],
}

let totalBattlesExecuted = 0

// ============================================================================
// Test Suite: 1,224+ Real Combat Balance Arena
// ============================================================================

describe('5E 24-Subclass Combat Balance Arena Simulator (1,224 Real Battles)', () => {
  it('Diagnostic: checks createNpc default loadout auto-equip behavior for sc_* skills', () => {
    for (const scId of ALL_SUBCLASSES) {
      const def = subclasses[scId]!
      const rng = new Rng(5001)
      const npc = createNpc(
        { id: 'diag', name: 'Diag', race: 'human', class: def.parentClass, level: 11, subclass: scId, location: 'soriel', hire_cc: 0, personality: '沉穩' } as never,
        rng,
      )
      const caps = loadoutCapsOf(npc)
      const carried = new Set(carriedAbilities(npc, caps))
      const granted = unlockedSubclassMilestones(npc).flatMap((m) => m.grantAbilities ?? [])
      npcLoadoutDiagnostic.testedAtLv11++
      for (const abId of granted) {
        npcLoadoutDiagnostic.totalGrantedSc++
        if (carried.has(abId)) {
          npcLoadoutDiagnostic.autoEquippedByCreateNpc++
        } else {
          npcLoadoutDiagnostic.benchedByCreateNpc++
          if (npcLoadoutDiagnostic.benchedExamples.length < 12) {
            npcLoadoutDiagnostic.benchedExamples.push(`${scId}:${abId}`)
          }
        }
      }
    }
    expect(npcLoadoutDiagnostic.testedAtLv11).toBe(24)
  })

  it('Arena A: Solo & 4-Party Standard Monster Benchmarks across all 24 Subclasses + 12 Base Classes (972 battles)', () => {
    const specs: { specId: string; classId: string; subclassId?: string }[] = [
      ...ALL_CLASSES.map((c) => ({ specId: `base_${c}`, classId: c, subclassId: undefined })),
      ...ALL_SUBCLASSES.map((s) => ({ specId: s, classId: subclasses[s]!.parentClass, subclassId: s })),
    ]

    const soloConfigs: { key: string; level: number; encounters: [string, number][][]; seeds: number[] }[] = [
      {
        key: 'solo_lv3',
        level: 3,
        encounters: [[['creek_serpent', 1]], [['salt_skeleton', 1]]],
        seeds: [1101, 1102, 1103, 1104],
      },
      {
        key: 'solo_lv7',
        level: 7,
        encounters: [[['ghost_pirate', 1]], [['abyssal_tentacle', 1]]],
        seeds: [2101, 2102, 2103, 2104],
      },
      {
        key: 'solo_lv11',
        level: 11,
        encounters: [[['heretic_inquisitor', 1]], [['serpent_elder', 1]]],
        seeds: [3101, 3102, 3103],
      },
    ]

    const partyConfigs: { key: string; level: number; encounter: [string, number][]; seeds: number[] }[] = [
      {
        key: 'party_lv3',
        level: 3,
        encounter: [['creek_serpent', 1], ['fallen_elf_archer', 1], ['salt_skeleton', 1], ['echo_ghost', 1]],
        seeds: [1201, 1202, 1203, 1204],
      },
      {
        key: 'party_lv7',
        level: 7,
        encounter: [['ghost_pirate', 1], ['hellfire_elemental', 1], ['sphinx_guardian', 1], ['fallen_elf_mage', 1]],
        seeds: [2201, 2202, 2203, 2204],
      },
      {
        key: 'party_lv11',
        level: 11,
        encounter: [['serpent_elder', 1], ['heretic_inquisitor', 1], ['blackiron_overseer', 1], ['ember_titan', 1]],
        seeds: [3201, 3202, 3203, 3204],
      },
      {
        key: 'party_lv15',
        level: 15,
        encounter: [['iron_cross_fanatic', 1], ['hr_siege_wreck', 1], ['hr_burning_shade', 1], ['echo_legionnaire', 1]],
        seeds: [4201, 4202, 4203, 4204],
      },
    ]

    for (const sp of specs) {
      arenaAResults[sp.specId] = {}

      for (const cfg of soloConfigs) {
        const runs: SingleBattleMetrics[] = []
        for (let i = 0; i < cfg.seeds.length; i++) {
          const seed = cfg.seeds[i]!
          const enc = cfg.encounters[i % cfg.encounters.length]!
          const hero = buildHero('pc', `單挑_${sp.specId}`, sp.classId, cfg.level, sp.subclassId, seed)
          const res = simulateBattle({
            label: `${cfg.key}:${sp.specId}:s${seed}`,
            party: [hero],
            enemies: enc,
            seed,
            violations,
          })
          totalBattlesExecuted++
          recordScCasts(res.scSkillCasts)
          runs.push(res)
        }
        arenaAResults[sp.specId]![cfg.key] = summarizeBucket(runs)
      }

      for (const cfg of partyConfigs) {
        const runs: SingleBattleMetrics[] = []
        for (const seed of cfg.seeds) {
          const party = make4Party(sp.classId, cfg.level, sp.subclassId, seed)
          const res = simulateBattle({
            label: `${cfg.key}:${sp.specId}:s${seed}`,
            party,
            enemies: cfg.encounter,
            seed,
            violations,
          })
          totalBattlesExecuted++
          recordScCasts(res.scSkillCasts)
          runs.push(res)
        }
        arenaAResults[sp.specId]![cfg.key] = summarizeBucket(runs)
      }
    }

    expect(totalBattlesExecuted).toBe(972)
    expect(violations.nanOrInf, `NaN/Inf detected: ${violations.nanOrInf.slice(0, 5).join(', ')}`).toHaveLength(0)
    expect(violations.stuckBattles, `Stuck battles: ${violations.stuckBattles.slice(0, 5).join(', ')}`).toHaveLength(0)
  }, 180_000)

  it('Arena B: Dungeon Layer Boss Gauntlet (Lv.4 Shallow, Lv.5-6 Mid, Lv.13 Abyss) across all 24 Subclasses (192 battles)', () => {
    const bossTiers: {
      key: string
      level: number
      fights: { bossName: string; encounter: [string, number][]; seed: number }[]
    }[] = [
      {
        key: 'boss_lv4_shallow',
        level: 4,
        fights: [
          { bossName: 'scarab_queen', encounter: [['scarab_queen', 1], ['linen_guard', 1]], seed: 5101 },
          { bossName: 'thorn_hag', encounter: [['thorn_hag', 1], ['dream_moth', 2]], seed: 5102 },
        ],
      },
      {
        key: 'boss_lv5_6_mid',
        level: 5,
        fights: [
          { bossName: 'heretic_saint', encounter: [['heretic_saint', 1], ['mist_wraith', 1]], seed: 5201 },
          { bossName: 'crypt_general', encounter: [['crypt_general', 1], ['skeleton_knight', 1]], seed: 5202 },
        ],
      },
      {
        key: 'boss_lv13_abyss',
        level: 13,
        fights: [
          { bossName: 'primordial_giant', encounter: [['primordial_giant', 1], ['rune_titan', 1]], seed: 5301 },
          { bossName: 'primordial_giant', encounter: [['primordial_giant', 1], ['rune_titan', 1]], seed: 5302 },
          { bossName: 'sea_god_remnant', encounter: [['sea_god_remnant', 1], ['abyssal_leviathan_spawn', 1]], seed: 5303 },
          { bossName: 'sea_god_remnant', encounter: [['sea_god_remnant', 1], ['abyssal_leviathan_spawn', 1]], seed: 5304 },
        ],
      },
    ]

    for (const scId of ALL_SUBCLASSES) {
      const classId = subclasses[scId]!.parentClass
      arenaBResults[scId] = {}
      for (const tier of bossTiers) {
        const runs: SingleBattleMetrics[] = []
        for (const f of tier.fights) {
          const heroLv = f.bossName === 'crypt_general' ? 6 : tier.level
          const party = make4Party(classId, heroLv, scId, f.seed)
          const res = simulateBattle({
            label: `${tier.key}:${f.bossName}:${scId}:s${f.seed}`,
            party,
            enemies: f.encounter,
            seed: f.seed,
            violations,
            maxSteps: 300,
          })
          totalBattlesExecuted++
          recordScCasts(res.scSkillCasts)
          runs.push(res)
        }
        arenaBResults[scId]![tier.key] = summarizeBucket(runs)
      }
    }

    expect(totalBattlesExecuted).toBe(972 + 192)
    expect(violations.nanOrInf).toHaveLength(0)
    expect(violations.stuckBattles).toHaveLength(0)
  })

  it('Arena C: World Boss High-Difficulty Integrity Check (Lv.10 unbuilt vs Lv.15 geared comps, 60 battles)', () => {
    const topDprSubs = [
      'rogue_assassin', 'fighter_champion', 'barbarian_berserker',
      'paladin_vengeance', 'wizard_evocation', 'xianshi_jianxiu',
    ]
    const worldBosses = ['wb_windhammer_fenrir', 'wb_dawnlight_forest_king']

    // 1) Lv.10 unbuilt 4-person parties across 6 top-DPR subclasses (24 battles)
    let lv10TotalWins = 0
    let lv10TotalFights = 0
    for (const scId of topDprSubs) {
      const classId = subclasses[scId]!.parentClass
      const runs: SingleBattleMetrics[] = []
      for (const wbId of worldBosses) {
        for (const seed of [6101, 6102]) {
          const party = make4Party(classId, 10, scId, seed)
          const res = simulateBattle({
            label: `wb_lv10:${wbId}:${scId}:s${seed}`,
            party,
            enemies: [[wbId, 1]],
            seed,
            violations,
            maxSteps: 260,
          })
          totalBattlesExecuted++
          recordScCasts(res.scSkillCasts)
          runs.push(res)
          lv10TotalFights++
          if (res.win) lv10TotalWins++
        }
      }
      arenaCResults.lv10Unbuilt[scId] = summarizeBucket(runs)
    }

    // 2) Lv.15 geared 4-person diverse comps covering ALL 24 subclasses (6 comps × 2 WBs × 3 seeds = 36 battles)
    const lv15Comps: { name: string; members: [string, string][] }[] = [
      {
        name: 'comp1_tactician_core',
        members: [
          ['fighter', 'fighter_battle_master'],
          ['ranger', 'ranger_hunter'],
          ['wizard', 'wizard_evocation'],
          ['cleric', 'cleric_life'],
        ],
      },
      {
        name: 'comp2_burst_crit',
        members: [
          ['fighter', 'fighter_champion'],
          ['rogue', 'rogue_assassin'],
          ['xianshi', 'xianshi_jianxiu'],
          ['paladin', 'paladin_devotion'],
        ],
      },
      {
        name: 'comp3_totem_ward',
        members: [
          ['barbarian', 'barbarian_totem'],
          ['rogue', 'rogue_swashbuckler'],
          ['wizard', 'wizard_abjuration'],
          ['bard', 'bard_lore'],
        ],
      },
      {
        name: 'comp4_rage_smite',
        members: [
          ['barbarian', 'barbarian_berserker'],
          ['paladin', 'paladin_vengeance'],
          ['cleric', 'cleric_light'],
          ['xianshi', 'xianshi_fulu'],
        ],
      },
      {
        name: 'comp5_wuxia_monk',
        members: [
          ['wufu', 'wufu_badao'],
          ['monk', 'monk_open_hand'],
          ['druid', 'druid_spores'],
          ['ranger', 'ranger_gloom_stalker'],
        ],
      },
      {
        name: 'comp6_shadow_moon',
        members: [
          ['wufu', 'wufu_qimai'],
          ['monk', 'monk_shadow'],
          ['druid', 'druid_moon'],
          ['bard', 'bard_swords'],
        ],
      },
    ]

    for (const comp of lv15Comps) {
      const runs: SingleBattleMetrics[] = []
      for (const wbId of worldBosses) {
        for (const seed of [7101, 7102, 7103]) {
          const party = comp.members.map(([cls, sub], idx) =>
            buildHero(idx === 0 ? 'pc' : `m${idx + 1}`, `${sub}`, cls, 15, sub, seed + idx * 31),
          )
          const res = simulateBattle({
            label: `wb_lv15:${wbId}:${comp.name}:s${seed}`,
            party,
            enemies: [[wbId, 1]],
            seed,
            violations,
            maxSteps: 320,
          })
          totalBattlesExecuted++
          recordScCasts(res.scSkillCasts)
          runs.push(res)
        }
      }
      arenaCResults.lv15Geared[comp.name] = summarizeBucket(runs)
    }

    expect(totalBattlesExecuted).toBe(1224)
    expect(lv10TotalWins / Math.max(1, lv10TotalFights)).toBeLessThanOrEqual(0.25)
    expect(violations.nanOrInf).toHaveLength(0)
    expect(violations.stuckBattles).toHaveLength(0)
  })

  it('Quantitative Outlier Analysis, Leaderboard Synthesis & JSON Telemetry Export', () => {
    // Build unified per-subclass leaderboard rows
    interface SubclassReportRow {
      subclassId: string
      name: string
      parentClass: string
      peerGroup: PeerGroup
      // Solo aggregate across Lv.3/7/11
      soloWinRateAvgPct: number
      soloLv3WinPct: number
      soloLv7WinPct: number
      soloLv11WinPct: number
      soloLv11Dpr: number
      // 4-Party metrics by level
      partyLv3Dpr: number
      partyLv7Dpr: number
      partyLv11Dpr: number
      partyLv15Dpr: number
      partyLv15HealShieldPerRound: number
      partyLv15EffectiveContrib: number
      partyLv15WinPct: number
      partyLv15AvgRounds: number
      partyLv15HpPctEnd: number
      partyLv15ApSpentPerTurn: number
      maxBonusApTurn: number
      maxPassiveBonusApTurn: number
      maxSingleTurnDamageLv15: number
      // Uplift vs Unspecialized Base Class
      baseLv3Dpr: number
      baseLv11Dpr: number
      baseLv15Dpr: number
      baseLv15EffectiveContrib: number
      upliftLv3DprPct: number
      upliftLv11DprPct: number
      upliftLv15DprPct: number
      upliftLv15ContribPct: number
      // Peer-group relative metrics (populated after peer medians)
      dprVsPeerMedianLv15: number
      contribVsPeerMedianLv15: number
      // Boss Gauntlet (Arena B)
      bossLv4WinPct: number
      bossLv56WinPct: number
      bossLv13WinPct: number
      bossLv13AvgRounds: number
      bossMaxSingleTurnDmgPct: number
      bossMinActionsTaken: number
      // sc_* skill usage
      scSkills: { id: string; name: string; casts: number }[]
      zeroCastScSkills: string[]
      // Flags
      flags: string[]
    }

    const rows: SubclassReportRow[] = []

    for (const scId of ALL_SUBCLASSES) {
      const def = subclasses[scId]!
      const parent = def.parentClass
      const subA = arenaAResults[scId]!
      const baseA = arenaAResults[`base_${parent}`]!
      const subB = arenaBResults[scId]!

      const p3 = subA.party_lv3!
      const p7 = subA.party_lv7!
      const p11 = subA.party_lv11!
      const p15 = subA.party_lv15!
      const s3 = subA.solo_lv3!
      const s7 = subA.solo_lv7!
      const s11 = subA.solo_lv11!

      const bp3 = baseA.party_lv3!
      const bp11 = baseA.party_lv11!
      const bp15 = baseA.party_lv15!

      const b4 = subB.boss_lv4_shallow!
      const b56 = subB.boss_lv5_6_mid!
      const b13 = subB.boss_lv13_abyss!

      const uplift = (subVal: number, baseVal: number) =>
        baseVal > 0 ? round2(((subVal - baseVal) / baseVal) * 100) : 0

      const grantedIds = def.milestones.flatMap((m) => m.grantAbilities ?? [])
      const scSkills = grantedIds.map((id) => ({
        id,
        name: abilities[id]?.name ?? id,
        casts: scSkillCastTotals[id] ?? 0,
      }))
      const zeroCastScSkills = scSkills.filter((x) => x.casts === 0).map((x) => x.id)

      const maxBonusAp = Math.max(
        s3.maxBonusApTurn, s7.maxBonusApTurn, s11.maxBonusApTurn,
        p3.maxBonusApTurn, p7.maxBonusApTurn, p11.maxBonusApTurn, p15.maxBonusApTurn,
        b4.maxBonusApTurn, b56.maxBonusApTurn, b13.maxBonusApTurn,
      )
      const maxPassiveAp = Math.max(
        s3.maxPassiveBonusApTurn, s7.maxPassiveBonusApTurn, s11.maxPassiveBonusApTurn,
        p3.maxPassiveBonusApTurn, p7.maxPassiveBonusApTurn, p11.maxPassiveBonusApTurn, p15.maxPassiveBonusApTurn,
        b4.maxPassiveBonusApTurn, b56.maxPassiveBonusApTurn, b13.maxPassiveBonusApTurn,
      )

      const bossMaxBurstPct = Math.max(
        b4.maxBossPeakSingleTurnPct ?? 0,
        b56.maxBossPeakSingleTurnPct ?? 0,
        b13.maxBossPeakSingleTurnPct ?? 0,
      )
      const bossMinActions = Math.min(
        b4.minBossActionsTaken ?? 99,
        b56.minBossActionsTaken ?? 99,
        b13.minBossActionsTaken ?? 99,
      )

      rows.push({
        subclassId: scId,
        name: def.name,
        parentClass: parent,
        peerGroup: PEER_GROUP_OF[scId]!,
        soloWinRateAvgPct: round2((s3.winRatePct + s7.winRatePct + s11.winRatePct) / 3),
        soloLv3WinPct: s3.winRatePct,
        soloLv7WinPct: s7.winRatePct,
        soloLv11WinPct: s11.winRatePct,
        soloLv11Dpr: s11.avgDpr,
        partyLv3Dpr: p3.avgDpr,
        partyLv7Dpr: p7.avgDpr,
        partyLv11Dpr: p11.avgDpr,
        partyLv15Dpr: p15.avgDpr,
        partyLv15HealShieldPerRound: p15.avgHealShieldPerRound,
        partyLv15EffectiveContrib: p15.avgEffectiveContrib,
        partyLv15WinPct: p15.winRatePct,
        partyLv15AvgRounds: p15.avgRounds,
        partyLv15HpPctEnd: p15.avgHeroHpPctEnd,
        partyLv15ApSpentPerTurn: p15.avgApSpentPerTurn,
        maxBonusApTurn: maxBonusAp,
        maxPassiveBonusApTurn: maxPassiveAp,
        maxSingleTurnDamageLv15: p15.maxSingleTurnDamage,
        baseLv3Dpr: bp3.avgDpr,
        baseLv11Dpr: bp11.avgDpr,
        baseLv15Dpr: bp15.avgDpr,
        baseLv15EffectiveContrib: bp15.avgEffectiveContrib,
        upliftLv3DprPct: uplift(p3.avgDpr, bp3.avgDpr),
        upliftLv11DprPct: uplift(p11.avgDpr, bp11.avgDpr),
        upliftLv15DprPct: uplift(p15.avgDpr, bp15.avgDpr),
        upliftLv15ContribPct: uplift(p15.avgEffectiveContrib, bp15.avgEffectiveContrib),
        dprVsPeerMedianLv15: 1,
        contribVsPeerMedianLv15: 1,
        bossLv4WinPct: b4.winRatePct,
        bossLv56WinPct: b56.winRatePct,
        bossLv13WinPct: b13.winRatePct,
        bossLv13AvgRounds: b13.avgRounds,
        bossMaxSingleTurnDmgPct: round2(bossMaxBurstPct),
        bossMinActionsTaken: bossMinActions,
        scSkills,
        zeroCastScSkills,
        flags: [],
      })
    }

    // Compute Peer Group Statistics
    const peerGroupStats: Record<string, {
      count: number
      subclasses: string[]
      medianDprLv15: number
      meanDprLv15: number
      cvDprLv15Pct: number
      maxMinDprRatioLv15: number
      medianContribLv15: number
      meanContribLv15: number
      cvContribLv15Pct: number
      maxMinContribRatioLv15: number
      medianUpliftContribLv15Pct: number
    }> = {}

    for (const pg of ['Striker', 'BruiserTank', 'Caster', 'Support'] as PeerGroup[]) {
      const grp = rows.filter((r) => r.peerGroup === pg)
      const dprs = grp.map((r) => r.partyLv15Dpr)
      const contribs = grp.map((r) => r.partyLv15EffectiveContrib)
      const medDpr = median(dprs)
      const medContrib = median(contribs)
      const minDpr = Math.min(...dprs)
      const maxDpr = Math.max(...dprs)
      const minContrib = Math.min(...contribs)
      const maxContrib = Math.max(...contribs)

      peerGroupStats[pg] = {
        count: grp.length,
        subclasses: grp.map((r) => r.subclassId),
        medianDprLv15: round2(medDpr),
        meanDprLv15: round2(mean(dprs)),
        cvDprLv15Pct: cvPct(dprs),
        maxMinDprRatioLv15: minDpr > 0 ? round2(maxDpr / minDpr) : 0,
        medianContribLv15: round2(medContrib),
        meanContribLv15: round2(mean(contribs)),
        cvContribLv15Pct: cvPct(contribs),
        maxMinContribRatioLv15: minContrib > 0 ? round2(maxContrib / minContrib) : 0,
        medianUpliftContribLv15Pct: round2(median(grp.map((r) => r.upliftLv15ContribPct))),
      }

      for (const r of grp) {
        r.dprVsPeerMedianLv15 = medDpr > 0 ? round2(r.partyLv15Dpr / medDpr) : 1
        r.contribVsPeerMedianLv15 = medContrib > 0 ? round2(r.partyLv15EffectiveContrib / medContrib) : 1
      }
    }

    // Overall 24-subclass dispersion
    const allDprs15 = rows.map((r) => r.partyLv15Dpr)
    const allContribs15 = rows.map((r) => r.partyLv15EffectiveContrib)
    const overallStats = {
      totalBattlesExecuted,
      all24DprLv15: {
        mean: round2(mean(allDprs15)),
        median: round2(median(allDprs15)),
        cvPct: cvPct(allDprs15),
        min: Math.min(...allDprs15),
        max: Math.max(...allDprs15),
        maxMinRatio: Math.min(...allDprs15) > 0 ? round2(Math.max(...allDprs15) / Math.min(...allDprs15)) : 0,
      },
      all24ContribLv15: {
        mean: round2(mean(allContribs15)),
        median: round2(median(allContribs15)),
        cvPct: cvPct(allContribs15),
        min: Math.min(...allContribs15),
        max: Math.max(...allContribs15),
        maxMinRatio: Math.min(...allContribs15) > 0 ? round2(Math.max(...allContribs15) / Math.min(...allContribs15)) : 0,
      },
    }

    // Outlier flagging per balance charter & mission rules
    const opOutliers: { subclassId: string; reasons: string[] }[] = []
    const upOutliers: { subclassId: string; reasons: string[] }[] = []
    const aiAnomalies: { subclassId: string; zeroCastSkills: string[] }[] = []

    for (const r of rows) {
      const opReasons: string[] = []
      const upReasons: string[] = []

      // OVERPOWERED checks
      if (r.upliftLv15ContribPct > 30) {
        opReasons.push(`Lv.15 Contrib uplift +${r.upliftLv15ContribPct}% (> +30%)`)
      } else if (r.upliftLv15DprPct > 30 && r.peerGroup !== 'Support') {
        opReasons.push(`Lv.15 DPR uplift +${r.upliftLv15DprPct}% (> +30%)`)
      }
      if (r.dprVsPeerMedianLv15 > 1.35) {
        opReasons.push(`Lv.15 DPR ${r.dprVsPeerMedianLv15}x peer median (> 1.35x)`)
      }
      if (r.bossMaxSingleTurnDmgPct > 45) {
        opReasons.push(`Peak Boss single-turn burst ${r.bossMaxSingleTurnDmgPct}% maxHp (> 45%)`)
      }
      if (r.bossMinActionsTaken < 3) {
        opReasons.push(`Boss min actions taken = ${r.bossMinActionsTaken} (< 3, stunlock/burst risk)`)
      }
      if (r.maxBonusApTurn > 4 || r.maxPassiveBonusApTurn > 2) {
        opReasons.push(`AP cap violation (bonus=${r.maxBonusApTurn}, passive=${r.maxPassiveBonusApTurn})`)
      }
      const lv10Wb = arenaCResults.lv10Unbuilt[r.subclassId]
      if (lv10Wb && lv10Wb.winRatePct > 20) {
        opReasons.push(`Trivializes World Boss at Lv.10 (${lv10Wb.winRatePct}% win rate)`)
      }

      // UNDERPOWERED checks
      if (r.upliftLv15ContribPct < 4 && r.upliftLv11DprPct < 4) {
        upReasons.push(`Lv.15 Contrib uplift +${r.upliftLv15ContribPct}% / Lv.11 DPR +${r.upliftLv11DprPct}% (< +4%)`)
      }
      if (r.dprVsPeerMedianLv15 < 0.70 && r.contribVsPeerMedianLv15 < 0.80) {
        upReasons.push(`Lv.15 DPR ${r.dprVsPeerMedianLv15}x & Contrib ${r.contribVsPeerMedianLv15}x peer median (< 0.70x without compensating utility)`)
      }
      if (r.soloWinRateAvgPct < 60) {
        upReasons.push(`Solo standard avg win rate ${r.soloWinRateAvgPct}% (< 60%)`)
      }

      if (opReasons.length) {
        r.flags.push(...opReasons.map((x) => `OP: ${x}`))
        opOutliers.push({ subclassId: r.subclassId, reasons: opReasons })
      }
      if (upReasons.length) {
        r.flags.push(...upReasons.map((x) => `UP: ${x}`))
        upOutliers.push({ subclassId: r.subclassId, reasons: upReasons })
      }
      if (r.zeroCastScSkills.length) {
        r.flags.push(`AI_ZERO_CAST: ${r.zeroCastScSkills.join(', ')}`)
        aiAnomalies.push({ subclassId: r.subclassId, zeroCastSkills: r.zeroCastScSkills })
      }
    }

    // Sort leaderboard by Lv.15 Effective Contribution descending
    const leaderboard = [...rows].sort((a, b) => b.partyLv15EffectiveContrib - a.partyLv15EffectiveContrib)

    const report = {
      generatedAt: new Date().toISOString(),
      totalBattlesExecuted,
      overallStats,
      peerGroupStats,
      npcLoadoutDiagnostic,
      invariantViolations: violations,
      outliers: {
        overpowered: opOutliers,
        underpowered: upOutliers,
        aiZeroCastSkills: aiAnomalies,
      },
      leaderboard,
      arenaA: arenaAResults,
      arenaB: arenaBResults,
      arenaC: arenaCResults,
      scSkillCastTotals,
    }

    fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8')

    // Print crisp console summary
    console.log(`\n=== 24-SUBCLASS BALANCE ARENA COMPLETE (${totalBattlesExecuted} REAL BATTLES) ===`)
    console.log('Overall Lv.15 DPR:', overallStats.all24DprLv15)
    console.log('Overall Lv.15 Contrib:', overallStats.all24ContribLv15)
    console.log('Peer Groups:', JSON.stringify(peerGroupStats, null, 2))
    console.log('OP Outliers:', opOutliers.length, opOutliers)
    console.log('UP Outliers:', upOutliers.length, upOutliers)
    console.log('AI Zero-Cast sc_* skills:', aiAnomalies.length, aiAnomalies)
    console.log('NPC Loadout Diagnostic:', npcLoadoutDiagnostic)
    console.log('Invariant Violations:', {
      nanOrInf: violations.nanOrInf.length,
      stuck: violations.stuckBattles.length,
      apCap: violations.apCapViolations.length,
      passiveApCap: violations.passiveApCapViolations.length,
      drFloor: violations.drFloorViolations.length,
      tempHpCap: violations.tempHpCapViolations.length,
      critOverflow: violations.critOverflowViolations.length,
      stalematesOver20: violations.stalematesOver20Rounds.length,
    })

    // Hard assertions: zero engine crashes / mathematical invariant violations
    expect(totalBattlesExecuted).toBeGreaterThanOrEqual(1000)
    expect(fs.existsSync(REPORT_PATH)).toBe(true)
    expect(violations.nanOrInf).toHaveLength(0)
    expect(violations.stuckBattles).toHaveLength(0)
    expect(violations.apCapViolations).toHaveLength(0)
    expect(violations.passiveApCapViolations).toHaveLength(0)
    expect(violations.drFloorViolations).toHaveLength(0)
    expect(violations.critOverflowViolations).toHaveLength(0)
  })
})

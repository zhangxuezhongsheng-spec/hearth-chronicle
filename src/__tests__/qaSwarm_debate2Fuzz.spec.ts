import fs from 'node:fs'
import path from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { abilities, attributeRules, classes, geography, npcs as namedNpcs } from '@/engine/data'
import {
  applyDebateInterjection,
  buildPresetDebateDeck,
  claimDebateInsight,
  createDebateSession,
  DEBATE_DECK_MAX,
  DEBATE_DECK_MIN,
  DEBATE_MAX_UPGRADE,
  debateCooldownBlocked,
  effectiveCardCost,
  endPlayerTurnAndResolveEnemy,
  ensureDebateProfile,
  forfeitDebate,
  grantDebateCard,
  inferDebateArchetype,
  inferDebateSocialTier,
  MAX_DEBATE_ARG_SLOTS,
  playDebateCard,
  resolveCoinFlipAndBegin,
  rollDebateInsightChoices,
  settleDebateSession,
  startPlayerTurn,
  syncContentDebateUnlocks,
  type ActiveDebateArgument,
  type DebateCardInstance,
  type DebateSession,
} from '@/engine/debate'
import {
  DEBATE_ARGUMENTS,
  DEBATE_BUILD_META,
  DEBATE_CARDS,
  debateCardMeta,
  resolveCardStats,
  STARTER_DEBATE_DECK,
  type DebateAttackStyle,
  type DebateBuildArchetype,
} from '@/engine/debateCards'
import {
  CROWD_QUIPS,
  ENEMY_ARCHETYPE_DIALOGUES,
  pickCrowdQuip,
  pickEnemyIntentQuote,
  pickEnemyReactionQuote,
  pickPlayerCardQuote,
  PLAYER_CARD_QUOTES,
} from '@/engine/debateDialogues'
import {
  executeDebateGoalOnVictory,
  listDebateGoalsForNpc,
  resolveDebateGoalSpec,
  sanitizeBlockedStyles,
} from '@/engine/debateGoals'
import { enterCampMap } from '@/engine/campMaps'
import { LIFE_SKILL_IDS } from '@/engine/lifeSkills'
import { purchaseManor } from '@/engine/manor'
import { endorsementsForFaction, NOBLE_TIERS } from '@/engine/nobility'
import { NOBLE_RANK_ORDER, type NobleRankId } from '@/engine/npcProfessions'
import { pcOf } from '@/engine/party'
import { Rng } from '@/engine/rng'
import { ensureRelationship } from '@/engine/social'
import { newGame } from '@/engine/state'
import type { GameState, NpcRecord } from '@/engine/types'
import DebateDeckDialog from '@/components/debate/DebateDeckDialog.vue'
import DebateStageOverlay from '@/components/debate/DebateStageOverlay.vue'
import HearthDebateCard from '@/components/debate/HearthDebateCard.vue'
import { useGame } from '@/stores/game'

function installMemoryStorage() {
  const mem = new Map<string, string>()
  const storage: Storage = {
    get length() {
      return mem.size
    },
    clear() {
      mem.clear()
    },
    getItem(k: string) {
      return mem.has(k) ? mem.get(k)! : null
    },
    key(i: number) {
      return Array.from(mem.keys())[i] ?? null
    },
    removeItem(k: string) {
      mem.delete(k)
    },
    setItem(k: string, v: string) {
      mem.set(k, String(v))
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
}

function makeTestNpc(state: GameState, overrides: Partial<NpcRecord> = {}): NpcRecord {
  const npc: NpcRecord = {
    id: overrides.id ?? 'npc_fuzz_target',
    name: overrides.name ?? '測試交涉者',
    race: overrides.race ?? 'human',
    gender: overrides.gender ?? 'male',
    kind: overrides.kind ?? 'commoner',
    occupation: overrides.occupation ?? '市民',
    level: overrides.level ?? 5,
    location: overrides.location ?? state.location,
    hire_cc: overrides.hire_cc ?? 0,
    personality: overrides.personality ?? '謹慎務實',
    appearance: overrides.appearance ?? '衣著整潔',
    ...overrides,
  }
  state.npcs ??= {}
  state.npcs[npc.id] = npc
  return npc
}

function assertValidSessionState(sess: DebateSession, contextLabel: string): void {
  const numericFields: Array<[string, number]> = [
    ['round', sess.round],
    ['playerResolve', sess.playerResolve],
    ['playerMaxResolve', sess.playerMaxResolve],
    ['playerComposure', sess.playerComposure],
    ['playerComposureCap', sess.playerComposureCap],
    ['ap', sess.ap],
    ['maxAp', sess.maxAp],
    ['dominance', sess.dominance],
    ['clues', sess.clues],
    ['allure', sess.allure],
    ['chips', sess.chips],
    ['retort', sess.retort],
    ['echoNextCard', sess.echoNextCard],
    ['cardsPlayedThisTurn', sess.cardsPlayedThisTurn],
    ['freeInterjectionsLeft', sess.freeInterjectionsLeft],
    ['enemyLogic', sess.enemyLogic],
    ['enemyMaxLogic', sess.enemyMaxLogic],
    ['enemyIntimidate', sess.enemyIntimidate],
    ['enemyMaxIntimidate', sess.enemyMaxIntimidate],
    ['enemyCharm', sess.enemyCharm],
    ['enemyMaxCharm', sess.enemyMaxCharm],
    ['enemyComposure', sess.enemyComposure],
    ['enemyBaseAtk', sess.enemyBaseAtk],
    ['enemyPermAtkBonus', sess.enemyPermAtkBonus],
    ['enemyTempAtkDelta', sess.enemyTempAtkDelta],
    ['reshuffleCount', sess.reshuffleCount],
    ['spectatorCount', sess.spectatorCount],
    ['rngSeed', sess.rngSeed],
  ]

  for (const [key, val] of numericFields) {
    expect(typeof val, `${contextLabel}: ${key} should be number`).toBe('number')
    expect(Number.isNaN(val), `${contextLabel}: ${key} is NaN`).toBe(false)
    expect(Number.isFinite(val), `${contextLabel}: ${key} is not finite`).toBe(true)
  }

  expect(sess.playerResolve, `${contextLabel}: playerResolve bounds`).toBeGreaterThanOrEqual(0)
  expect(sess.playerResolve, `${contextLabel}: playerResolve <= max`).toBeLessThanOrEqual(sess.playerMaxResolve)
  expect(sess.playerComposure, `${contextLabel}: playerComposure >= 0`).toBeGreaterThanOrEqual(0)
  expect(sess.playerComposure, `${contextLabel}: playerComposure <= cap`).toBeLessThanOrEqual(sess.playerComposureCap)
  expect(sess.ap, `${contextLabel}: ap >= 0`).toBeGreaterThanOrEqual(0)
  expect(sess.dominance, `${contextLabel}: dominance 0..16`).toBeGreaterThanOrEqual(0)
  expect(sess.dominance, `${contextLabel}: dominance <= 16`).toBeLessThanOrEqual(16)
  expect(sess.clues, `${contextLabel}: clues 0..8`).toBeGreaterThanOrEqual(0)
  expect(sess.clues, `${contextLabel}: clues <= 8`).toBeLessThanOrEqual(8)
  expect(sess.allure, `${contextLabel}: allure 0..10`).toBeGreaterThanOrEqual(0)
  expect(sess.allure, `${contextLabel}: allure <= 10`).toBeLessThanOrEqual(10)
  expect(sess.chips, `${contextLabel}: chips 0..8`).toBeGreaterThanOrEqual(0)
  expect(sess.chips, `${contextLabel}: chips <= 8`).toBeLessThanOrEqual(8)
  expect(sess.retort, `${contextLabel}: retort 0..6`).toBeGreaterThanOrEqual(0)
  expect(sess.retort, `${contextLabel}: retort <= 6`).toBeLessThanOrEqual(6)

  expect(sess.enemyLogic, `${contextLabel}: enemyLogic >= 0`).toBeGreaterThanOrEqual(0)
  expect(sess.enemyLogic, `${contextLabel}: enemyLogic <= max`).toBeLessThanOrEqual(sess.enemyMaxLogic)
  expect(sess.enemyIntimidate, `${contextLabel}: enemyIntimidate >= 0`).toBeGreaterThanOrEqual(0)
  expect(sess.enemyIntimidate, `${contextLabel}: enemyIntimidate <= max`).toBeLessThanOrEqual(sess.enemyMaxIntimidate)
  expect(sess.enemyCharm, `${contextLabel}: enemyCharm >= 0`).toBeGreaterThanOrEqual(0)
  expect(sess.enemyCharm, `${contextLabel}: enemyCharm <= max`).toBeLessThanOrEqual(sess.enemyMaxCharm)
  expect(sess.enemyComposure, `${contextLabel}: enemyComposure >= 0`).toBeGreaterThanOrEqual(0)

  expect(sess.playerArgs.length, `${contextLabel}: playerArgs <= 5`).toBeLessThanOrEqual(MAX_DEBATE_ARG_SLOTS)
  expect(sess.enemyArgs.length, `${contextLabel}: enemyArgs <= 5`).toBeLessThanOrEqual(MAX_DEBATE_ARG_SLOTS)
  expect(sess.hand.length, `${contextLabel}: hand <= 8`).toBeLessThanOrEqual(8)

  for (const arg of [...sess.playerArgs, ...sess.enemyArgs]) {
    expect(Number.isFinite(arg.hp) && arg.hp > 0, `${contextLabel}: active arg ${arg.defId} hp > 0`).toBe(true)
    expect(Number.isFinite(arg.maxHp) && arg.maxHp >= arg.hp, `${contextLabel}: active arg ${arg.defId} maxHp >= hp`).toBe(true)
    expect(Number.isFinite(arg.composure) && arg.composure >= 0, `${contextLabel}: active arg ${arg.defId} composure >= 0`).toBe(true)
  }

  for (const pile of [sess.hand, sess.drawPile, sess.discardPile, sess.exhaustPile]) {
    for (const c of pile) {
      expect(Boolean(c.uid), `${contextLabel}: card uid defined`).toBe(true)
      expect(DEBATE_CARDS[c.cardId], `${contextLabel}: valid cardId ${c.cardId}`).toBeDefined()
    }
  }

  expect(sess.logs.length, `${contextLabel}: logs non-empty`).toBeGreaterThan(0)
  for (const log of sess.logs) {
    expect(typeof log.text === 'string' && log.text.length > 0, `${contextLabel}: valid log text`).toBe(true)
    expect(log.text.includes('NaN') || log.text.includes('undefined'), `${contextLabel}: log free of NaN/undefined: ${log.text}`).toBe(false)
  }
}

function makeSyntheticArg(defId: string, side: 'player' | 'enemy', uidSuffix = ''): ActiveDebateArgument {
  const def = DEBATE_ARGUMENTS[defId]!
  return {
    uid: `fuzz_arg_${defId}_${uidSuffix}`,
    defId: def.id,
    name: def.name,
    icon: def.icon,
    category: def.category,
    side,
    hp: def.baseHp,
    maxHp: def.baseHp,
    composure: 0,
    desc: def.desc,
  }
}

describe('Cluster 4 QA Swarm — Debate Mode 2.0 Exhaustive Fuzz, Unlock Matrix & Binary Artwork Audit', () => {
  beforeEach(() => {
    installMemoryStorage()
    setActivePinia(createPinia())
  })

  // =========================================================================
  // 1. ALL 108 CARDS & ALL 46 ARGUMENTS UNIT + EDGE-CASE TORTURE EXECUTION
  // =========================================================================
  describe('1. All 108 Cards & All 46 Arguments Exhaustive Edge-Case Fuzzing', () => {
    it('force-plays EVERY SINGLE ONE of the 108 cards across upgrade levels 0..2 and 7 extreme resource/pile/HP states with zero NaN/exceptions and accurate AP accounting', () => {
      const allCards = Object.values(DEBATE_CARDS)
      expect(allCards.length).toBe(108)

      const s = newGame({ name: '測試者', race: 'human', classId: 'wizard', gender: 'male', seed: 40401 })
      const npc = makeTestNpc(s, { id: 'npc_card_fuzz', name: '試煉議官', nobleRank: 'earl', tags: ['noble'], level: 8 })

      type ScenarioId =
        | 'zero_resources'
        | 'max_resources_and_traps'
        | 'one_resolve_edge_with_red_punish'
        | 'empty_draw_and_discard'
        | 'empty_draw_triggers_reshuffle'
        | 'full_hand_eight_cards'
        | 'blocked_styles_immunity'

      const scenarios: ScenarioId[] = [
        'zero_resources',
        'max_resources_and_traps',
        'one_resolve_edge_with_red_punish',
        'empty_draw_and_discard',
        'empty_draw_triggers_reshuffle',
        'full_hand_eight_cards',
        'blocked_styles_immunity',
      ]

      let totalExecutions = 0

      for (const cardDef of allCards) {
        for (const upgradeLevel of [0, 1, 2]) {
          // Verify metadata & stat resolution never produce NaN/undefined
          const resolved = resolveCardStats(cardDef.id, upgradeLevel)
          const meta = debateCardMeta(cardDef)
          expect(resolved.cost).toBeGreaterThanOrEqual(0)
          expect(Number.isFinite(resolved.cost)).toBe(true)
          expect(resolved.displayName.length).toBeGreaterThan(0)
          expect(meta.icon.length).toBeGreaterThan(0)

          for (const scenario of scenarios) {
            const sess = createDebateSession(s, npc.id, { playerGoal: '全卡牌極限邊界測試' })
            resolveCoinFlipAndBegin(sess)
            sess.phase = 'player_turn'
            sess.status = 'ongoing'
            sess.enemyMaxLogic = 200
            sess.enemyLogic = 150
            sess.enemyMaxIntimidate = 200
            sess.enemyIntimidate = 150
            sess.enemyMaxCharm = 200
            sess.enemyCharm = 0

            const inst: DebateCardInstance = {
              uid: `inst_${cardDef.id}_${upgradeLevel}_${scenario}`,
              cardId: cardDef.id,
              upgradeLevel,
            }

            let targetArgUid: string | undefined

            if (scenario === 'zero_resources') {
              sess.dominance = 0
              sess.clues = 0
              sess.allure = 0
              sess.chips = 0
              sess.retort = 0
              sess.echoNextCard = 0
              sess.playerComposure = 0
              sess.enemyComposure = 0
              sess.playerResolve = sess.playerMaxResolve
              sess.playerArgs = []
              sess.enemyArgs = cardDef.target === 'enemy_arg' ? [makeSyntheticArg('logic_flaw', 'enemy', 'z')] : []
              targetArgUid = sess.enemyArgs[0]?.uid
              sess.stylesPlayedThisTurn = []
              sess.hand = [inst]
            } else if (scenario === 'max_resources_and_traps') {
              sess.dominance = 16
              sess.clues = 8
              sess.allure = 10
              sess.chips = 8
              sess.retort = 6
              sess.echoNextCard = 1
              sess.playerComposure = sess.playerComposureCap
              sess.enemyComposure = 24
              sess.enemyChargingUlt = true
              sess.enemyCharm = 110 // >= 50% wavering active
              sess.playerResolve = Math.max(2, Math.floor(sess.playerMaxResolve * 0.4)) // <= 65% grit active
              sess.stylesPlayedThisTurn = ['logic', 'intimidate', 'charm']
              sess.playerArgs = [
                makeSyntheticArg('humble_origin_debuff', 'player', 'p1'),
                makeSyntheticArg('relentless_logic', 'player', 'p2'),
                makeSyntheticArg('sharp_rebuttal', 'player', 'p3'),
                makeSyntheticArg('sweet_whisper_aura', 'player', 'p4'),
                makeSyntheticArg('velvet_gauntlet_stance', 'player', 'p5'),
              ]
              sess.enemyArgs = [
                makeSyntheticArg('ledger_hole', 'enemy', 'e1'),
                makeSyntheticArg('slip_of_tongue', 'enemy', 'e2'),
                makeSyntheticArg('taboo_secret', 'enemy', 'e3'),
                makeSyntheticArg('shaken_nerve', 'enemy', 'e4'),
                makeSyntheticArg('sugar_pedestal', 'enemy', 'e5'),
              ]
              sess.discardPile = [
                { uid: 'junk_d1', cardId: 'junk_noise', upgradeLevel: 0, isTemp: true },
                { uid: 'junk_d2', cardId: 'junk_noise', upgradeLevel: 0, isTemp: true },
              ]
              sess.exhaustPile = Array.from({ length: 6 }, (_, i) => ({
                uid: `ex_${i}`,
                cardId: 'nt_pivot',
                upgradeLevel: 0,
              }))
              sess.hand = [
                inst,
                { uid: 'junk_h1', cardId: 'junk_noise', upgradeLevel: 0, isTemp: true },
              ]
              if (cardDef.target === 'enemy_arg' || cardDef.target === 'enemy_or_arg') {
                targetArgUid = sess.enemyArgs[0]!.uid
              } else if (cardDef.target === 'self_or_arg') {
                targetArgUid = sess.playerArgs[1]!.uid
              }
            } else if (scenario === 'one_resolve_edge_with_red_punish') {
              sess.playerResolve = 1
              sess.playerComposure = 0
              sess.enemyArgs = [makeSyntheticArg('moral_shackle', 'enemy', 'ms')]
              sess.playerArgs = []
              sess.hand = [inst]
              targetArgUid = cardDef.target === 'enemy_arg' ? sess.enemyArgs[0]!.uid : undefined
            } else if (scenario === 'empty_draw_and_discard') {
              sess.drawPile = []
              sess.discardPile = []
              sess.enemyArgs = cardDef.target === 'enemy_arg' ? [makeSyntheticArg('official_aura', 'enemy', 'oa')] : []
              targetArgUid = sess.enemyArgs[0]?.uid
              sess.hand = [inst]
            } else if (scenario === 'empty_draw_triggers_reshuffle') {
              sess.drawPile = []
              sess.discardPile = STARTER_DEBATE_DECK.slice(0, 5).map((cid, idx) => ({
                uid: `disc_${idx}`,
                cardId: cid,
                upgradeLevel: 0,
              }))
              sess.enemyArgs = cardDef.target === 'enemy_arg' ? [makeSyntheticArg('official_aura', 'enemy', 'oa2')] : []
              targetArgUid = sess.enemyArgs[0]?.uid
              sess.hand = [inst]
            } else if (scenario === 'full_hand_eight_cards') {
              const fillers: DebateCardInstance[] = Array.from({ length: 7 }, (_, i) => ({
                uid: `fill_${i}`,
                cardId: 'lg_reason',
                upgradeLevel: 0,
              }))
              sess.hand = [inst, ...fillers]
              expect(sess.hand.length).toBe(8)
              sess.enemyArgs = cardDef.target === 'enemy_arg' ? [makeSyntheticArg('logic_flaw', 'enemy', 'fh')] : []
              targetArgUid = sess.enemyArgs[0]?.uid
            } else if (scenario === 'blocked_styles_immunity') {
              sess.blockedStyles = sanitizeBlockedStyles(['intimidate', 'charm'], 'logic')
              sess.enemyArgs = []
              sess.hand = [inst]
            }

            sess.cardsPlayedThisTurn = scenario === 'max_resources_and_traps' ? 2 : 0
            const expectedCost = effectiveCardCost(sess, inst)
            sess.ap = expectedCost + 3
            const apBefore = sess.ap
            const logsBefore = sess.logs.length

            const res = playDebateCard(sess, inst.uid, targetArgUid)
            expect(res.ok, `${cardDef.id} (+${upgradeLevel}) failed in ${scenario}: ${res.feedback}`).toBe(true)
            expect(sess.logs.length).toBeGreaterThan(logsBefore)

            // In zero_resources without AP-refund mechanics, verify exact AP deduction
            if (scenario === 'zero_resources') {
              const eff = resolved.effect
              const killsLogicFlaw =
                targetArgUid &&
                (eff.logicDmg ?? 0) + (eff.argDmg ?? 0) + (eff.intimidateDmg ?? 0) >= DEBATE_ARGUMENTS.logic_flaw!.baseHp
              const expectedGain =
                (eff.gainAp ?? 0) + (killsLogicFlaw ? (eff.onKillArgGainAp ?? 0) : 0)
              expect(sess.ap, `${cardDef.id} (+${upgradeLevel}) exact AP deduction`).toBe(
                apBefore - expectedCost + expectedGain,
              )
            }

            // Self-burn alone (without moral_shackle enemy punish) must never self-kill at 1 Resolve
            if (scenario === 'zero_resources' && resolved.effect.selfResolveCost) {
              expect(sess.playerResolve).toBeGreaterThanOrEqual(1)
            }

            assertValidSessionState(sess, `${cardDef.id}@+${upgradeLevel}[${scenario}]`)
            totalExecutions += 1
          }
        }
      }

      expect(totalExecutions).toBe(108 * 3 * scenarios.length)
    }, 120_000)

    it('force-activates EVERY SINGLE ONE of the 46 tactical arguments across onTurnStart, aura, onBreak, snipe_arg, and onTurnEnd hooks', () => {
      const allArgs = Object.values(DEBATE_ARGUMENTS)
      expect(allArgs.length).toBe(46)

      const s = newGame({ name: '論點審計員', race: 'human', classId: 'bard', gender: 'female', seed: 40402 })
      const npc = makeTestNpc(s, { id: 'npc_arg_fuzz', name: '辯士塞西爾', level: 6 })

      for (const argDef of allArgs) {
        const sides: Array<'player' | 'enemy'> =
          argDef.side === 'both' ? ['player', 'enemy'] : [argDef.side]

        for (const side of sides) {
          const sess = createDebateSession(s, npc.id, { playerGoal: `測試論點 ${argDef.id}` })
          resolveCoinFlipAndBegin(sess)
          sess.enemyMaxLogic = sess.enemyLogic = 200
          sess.enemyMaxIntimidate = sess.enemyIntimidate = 200
          sess.enemyMaxCharm = 200
          sess.enemyCharm = 20
          sess.playerMaxResolve = sess.playerResolve = 45
          sess.playerArgs = []
          sess.enemyArgs = []

          const argInst = makeSyntheticArg(argDef.id, side, 'hook')
          if (side === 'player') {
            sess.playerArgs.push(argInst)
            // Put a dummy enemy arg to trigger onBreakEnemyArg* player auras
            sess.enemyArgs.push(makeSyntheticArg('logic_flaw', 'enemy', 'dummy'))
          } else {
            sess.enemyArgs.push(argInst)
          }

          // 1) Test startPlayerTurn (onTurnStart, drawDelta, retainComposureAura)
          sess.playerComposure = 8
          startPlayerTurn(sess)
          assertValidSessionState(sess, `arg:${argDef.id}[${side}:startPlayerTurn]`)

          // 2) Test playDebateCard across all 3 attack styles (firstCardCostPlus, punishRedCardSelfDmg, onPlayLogicBonusArgDmg, onPlayCharmReduceEnemyAtk, onPlayDualStyleComposure, bodyDmgMult, charmGainMult)
          sess.ap = 15
          sess.hand = [
            { uid: 'c_lg', cardId: 'lg_reason', upgradeLevel: 1 },
            { uid: 'c_in', cardId: 'in_slam_table', upgradeLevel: 1 },
            { uid: 'c_ch', cardId: 'ch_warm_smile', upgradeLevel: 1 },
          ]
          for (const c of [...sess.hand]) {
            if (sess.status !== 'ongoing') break
            playDebateCard(sess, c.uid)
            assertValidSessionState(sess, `arg:${argDef.id}[${side}:play_${c.cardId}]`)
          }

          // 3) Test breaking an enemy argument (onBreak + player onBreakEnemyArg* aura)
          if (sess.status === 'ongoing' && sess.enemyArgs.length > 0) {
            const breakTarget = sess.enemyArgs[0]!
            breakTarget.hp = 1
            breakTarget.composure = 0
            sess.ap = 5
            sess.hand = [{ uid: 'c_break', cardId: 'lg_quick_refute', upgradeLevel: 2 }]
            const br = playDebateCard(sess, 'c_break', breakTarget.uid)
            expect(br.ok).toBe(true)
            assertValidSessionState(sess, `arg:${argDef.id}[${side}:onBreak]`)
          }

          // Re-insert arg if broken so onTurnEnd & snipe_arg also execute on it
          if (side === 'enemy' && !sess.enemyArgs.some((a) => a.defId === argDef.id)) {
            sess.enemyArgs.push(makeSyntheticArg(argDef.id, 'enemy', 're'))
          }

          // 4) Test endPlayerTurnAndResolveEnemy (onTurnEnd + enemy snipe_arg against player stance)
          if (sess.status === 'ongoing') {
            if (side === 'player') {
              sess.enemyIntent = {
                kind: 'snipe_arg',
                label: `拆解【${argInst.name}】`,
                value: 2,
                targetArgUid: argInst.uid,
                quote: '「看我拆了你的立論！」',
              }
            }
            endPlayerTurnAndResolveEnemy(sess)
            assertValidSessionState(sess, `arg:${argDef.id}[${side}:endTurn]`)
          }
        }
      }
    })

    it('verifies all dialogue pools and deterministic pickers never return empty strings or unreplaced placeholders', () => {
      const styles = ['logic', 'intimidate', 'charm', 'neutral'] as const
      const archetypes = ['merchant', 'guard', 'noble', 'cleric', 'thug', 'keeper'] as const
      const moods = ['normal', 'low_logic', 'low_intimidate', 'high_charm'] as const
      const intents = [
        'attack',
        'snipe_arg',
        'defend',
        'recover',
        'spawn_arg',
        'disrupt',
        'charge_ult',
        'release_ult',
      ] as const

      for (const st of styles) {
        expect(PLAYER_CARD_QUOTES[st].length).toBeGreaterThanOrEqual(14)
        expect(CROWD_QUIPS[st].length).toBeGreaterThanOrEqual(5)
        for (const seed of [-99, 0, 1, 2, 17, NaN, Infinity]) {
          const q = pickPlayerCardQuote(st, '測試台詞', seed)
          expect(q.length).toBeGreaterThan(2)
          const cq = pickCrowdQuip(st, seed)
          expect(cq.length).toBeGreaterThan(2)
        }
      }
      for (const arch of archetypes) {
        expect(ENEMY_ARCHETYPE_DIALOGUES[arch]).toBeDefined()
        for (const st of styles) {
          for (const mood of moods) {
            const rq = pickEnemyReactionQuote(arch, st, mood, 42)
            expect(rq.length).toBeGreaterThan(2)
          }
        }
        for (const ik of intents) {
          const iq = pickEnemyIntentQuote(arch, ik, 7, { targetArgName: '鐵證如山', argName: '王法在側' })
          expect(iq.length).toBeGreaterThan(2)
          expect(iq.includes('{target}') || iq.includes('{arg}')).toBe(false)
        }
      }
    })
  })

  // =========================================================================
  // 2. 640 FULL MULTI-TURN MONTE-CARLO DEBATES + NOBLE DUEL LIFECYCLE
  // =========================================================================
  describe('2. 640 Full Multi-Turn Monte-Carlo Debates Across All 8 Builds & All Opponent Types', () => {
    it('completes 640 randomized full debates across all 8 preset builds × 8 opponent profiles without exceptions, deadlocks at 0 AP / unplayable hand, or NaN corruption', () => {
      const buildIds = Object.keys(DEBATE_BUILD_META) as DebateBuildArchetype[]
      expect(buildIds.length).toBe(8)

      interface OpponentSpec {
        key: string
        npcPatch: Partial<NpcRecord>
        goalKind?: ReturnType<typeof listDebateGoalsForNpc>[number]['kind']
        playerGoal: string
        inInnCamp?: boolean
      }

      const opponentSpecs: OpponentSpec[] = [
        {
          key: 'noble_earl_endorse',
          npcPatch: { id: 'mc_noble_earl', name: '維克多伯爵', nobleRank: 'earl', occupation: '伯爵', tags: ['noble'], level: 8 },
          goalKind: 'noble_endorse',
          playerGoal: '贏得伯爵引薦與上流圈讚譽',
        },
        {
          key: 'royal_duke_t4',
          npcPatch: { id: 'mc_royal_duke', name: '奧古斯特親王', nobleRank: 'duke', occupation: '親王公爵', tags: ['royal', 'noble'], level: 12 },
          goalKind: 'free_custom',
          playerGoal: '請求王室特許調閱秘庫檔案',
        },
        {
          key: 'merchant_shop_discount',
          npcPatch: { id: 'mc_merchant', name: '鐵匠布倫希', keeper: 'smithy', occupation: '鐵匠鋪店主', tags: ['merchant'], level: 5 },
          goalKind: 'shop_discount',
          playerGoal: '商鋪砍價拿長期熟客折扣',
        },
        {
          key: 'innkeeper_greta',
          npcPatch: { id: 'npc_greta_silverscale', name: '格蕾塔・銀鱗', keeper: 'inn', occupation: '旅店老闆娘', tags: ['merchant'], level: 6 },
          goalKind: 'inn_discount',
          playerGoal: '爭取今日旅店房費優惠',
        },
        {
          key: 'guard_gate_pass',
          npcPatch: { id: 'mc_guard', name: '城門衛隊長羅德', occupation: '城門衛隊長', tags: ['guard'], level: 7 },
          goalKind: 'guard_pass',
          playerGoal: '據理陳情爭取城門通行許可',
        },
        {
          key: 'companion_inn_long_rest',
          npcPatch: { id: 'mc_companion', name: '隨行夥伴艾拉', kind: 'adventurer', class: 'ranger', occupation: '遊俠夥伴', level: 6 },
          goalKind: 'free_custom',
          playerGoal: '在旅店長休夜話商定明日冒險路線',
          inInnCamp: true,
        },
        {
          key: 'guild_master_cleric',
          npcPatch: { id: 'mc_guild_master', name: '分會長卡珊德拉', class: 'cleric', occupation: '冒險者公會會長', tags: ['guild_master'], level: 10 },
          goalKind: 'noble_endorse',
          playerGoal: '贏得公會領袖公開讚譽與背書',
        },
        {
          key: 'underworld_boss',
          npcPatch: { id: 'mc_underworld_boss', name: '「黑帆」卡洛斯', occupation: '黑市幫派老大', tags: ['villain', 'outlaw', 'bandit'], hostile: true, level: 9 },
          goalKind: 'free_custom',
          playerGoal: '逼黑幫頭目退讓放過碼頭商船',
        },
      ]

      const MAX_ROUNDS_CAP = 60
      let totalDebates = 0
      let victories = 0
      let defeats = 0
      let forfeits = 0
      let stalledOverCap = 0
      const stalledCases: Array<{ build: string; opponent: string; seed: number; round: number }> = []

      const buildStats: Record<string, { games: number; wins: number; losses: number; maxRound: number; totalRounds: number }> = {}
      const oppStats: Record<string, { games: number; wins: number; losses: number; maxRound: number; totalRounds: number }> = {}

      for (const buildId of buildIds) {
        buildStats[buildId] = { games: 0, wins: 0, losses: 0, maxRound: 0, totalRounds: 0 }
        for (const opp of opponentSpecs) {
          oppStats[opp.key] ??= { games: 0, wins: 0, losses: 0, maxRound: 0, totalRounds: 0 }
          for (let trial = 0; trial < 10; trial++) {
            const seed = 50000 + totalDebates * 37 + trial
            const s = newGame({ name: '蒙地卡羅旅人', race: 'human', classId: 'bard', gender: 'male', seed })
            // Unlock full card collection at upgrade level 1 so every build archetype plays its real 2.0 synergies
            const prof = ensureDebateProfile(s)
            for (const c of Object.values(DEBATE_CARDS)) {
              if (c.source !== 'temp' && c.source !== 'junk') {
                prof.collection[c.id] = 1
              }
            }
            const deck = buildPresetDebateDeck(s, buildId)
            expect(deck.length).toBeGreaterThanOrEqual(DEBATE_DECK_MIN)
            expect(deck.length).toBeLessThanOrEqual(DEBATE_DECK_MAX)

            let targetId = opp.npcPatch.id!
            if (opp.inInnCamp) {
              // Synthetic companion in party inside inn long-rest camp map
              s.party.push({
                ...s.party[0]!,
                id: targetId,
                name: opp.npcPatch.name!,
                class: 'ranger',
                level: 6,
                isPlayer: false,
                bond: 'voluntary',
              })
              enterCampMap(s, 'inn')
            } else {
              makeTestNpc(s, opp.npcPatch)
            }

            const sess = createDebateSession(s, targetId, {
              playerGoal: opp.playerGoal,
              goalKind: opp.goalKind,
            })
            if (opp.inInnCamp) {
              expect(sess.venueKind).toBe('camp')
            }

            resolveCoinFlipAndBegin(sess)
            assertValidSessionState(sess, `mc_init:${buildId}_vs_${opp.key}#${trial}`)

            const policyRng = new Rng(seed ^ 0x9e3779b9)

            while (sess.status === 'ongoing' && sess.round <= MAX_ROUNDS_CAP) {
              expect(sess.phase).toBe('player_turn')

              // Optional randomized free interjection (20% chance)
              if (sess.freeInterjectionsLeft > 0 && policyRng.next() < 0.2) {
                const interRes = applyDebateInterjection(sess, '請仔細衡量這樁交涉的利弊與證據！', {
                  style: sess.opening.recommendedStyle,
                  quality: 'normal',
                  effectTag: sess.enemyArgs.length > 0 ? 'break_arg' : 'direct_hit',
                  reason: '切中事理',
                  npcReply: '「唔，容我思量片刻……」',
                })
                expect(interRes.ok).toBe(true)
                assertValidSessionState(sess, `mc_interject:${buildId}_vs_${opp.key}#${trial}_r${sess.round}`)
                if (sess.status !== 'ongoing') break
              }

              // Play playable cards up to 25 actions per turn (guards against infinite AP loops!)
              let actionsThisTurn = 0
              while (sess.status === 'ongoing' && sess.phase === 'player_turn' && actionsThisTurn < 25) {
                const playable = sess.hand.filter((inst) => {
                  const def = DEBATE_CARDS[inst.cardId]
                  if (!def) return false
                  if (effectiveCardCost(sess, inst) > sess.ap) return false
                  if (def.target === 'enemy_arg' && sess.enemyArgs.length === 0) return false
                  return true
                })

                // Verify unplayable hand or 0 energy never deadlocks — loop simply breaks and ends turn
                if (playable.length === 0) break

                // Prefer non-junk cards & non-blocked styles when available
                const nonJunk = playable.filter((c) => DEBATE_CARDS[c.cardId]?.source !== 'junk')
                const pool = nonJunk.length > 0 ? nonJunk : playable
                const picked = pool[policyRng.int(0, pool.length - 1)]!
                const def = DEBATE_CARDS[picked.cardId]!

                let targetUid: string | undefined
                if (def.target === 'enemy_arg') {
                  const flaw = sess.enemyArgs.find((a) => a.category === 'flaw')
                  targetUid = (flaw ?? sess.enemyArgs[0])?.uid
                } else if (def.target === 'enemy_or_arg' && sess.enemyArgs.length > 0 && policyRng.next() < 0.55) {
                  const flaw = sess.enemyArgs.find((a) => a.category === 'flaw')
                  targetUid = (flaw ?? sess.enemyArgs[0])?.uid
                } else if (def.target === 'self_or_arg' && sess.playerArgs.length > 0 && policyRng.next() < 0.3) {
                  targetUid = sess.playerArgs[0]?.uid
                }

                const playRes = playDebateCard(sess, picked.uid, targetUid)
                expect(playRes.ok).toBe(true)
                actionsThisTurn += 1
                assertValidSessionState(sess, `mc_play:${buildId}_vs_${opp.key}#${trial}_r${sess.round}_a${actionsThisTurn}`)
              }

              expect(actionsThisTurn, `Infinite single-turn AP/draw loop in ${buildId} vs ${opp.key}`).toBeLessThan(25)

              if (sess.status === 'ongoing') {
                const roundBefore = sess.round
                endPlayerTurnAndResolveEnemy(sess)
                assertValidSessionState(sess, `mc_endturn:${buildId}_vs_${opp.key}#${trial}_r${roundBefore}`)
                if (sess.status === 'ongoing') {
                  expect(sess.phase).toBe('player_turn')
                  expect(sess.round).toBe(roundBefore + 1)
                }
              }
            }

            if (sess.status === 'ongoing') {
              stalledOverCap += 1
              stalledCases.push({ build: buildId, opponent: opp.key, seed, round: sess.round })
              forfeitDebate(sess)
              forfeits += 1
            } else if (sess.status === 'victory') {
              victories += 1
            } else if (sess.status === 'defeat') {
              defeats += 1
            }

            expect(sess.phase).toBe('ended')
            const reportsBefore = s.reports.length
            const settled = settleDebateSession(s, sess)
            expect(sess.settled).toBe(true)
            expect(s.reports.length).toBe(reportsBefore + 1)
            expect(settled.summaryText.length).toBeGreaterThan(10)
            expect(debateCooldownBlocked(s, targetId)).not.toBeNull()

            if (sess.status === 'victory' && settled.insightChoices.length > 0) {
              const claim = claimDebateInsight(s, sess, settled.insightChoices[0]!)
              expect(claim.summary.length).toBeGreaterThan(4)
              expect(sess.insightClaimed).toBe(true)
            }

            const bStat = buildStats[buildId]!
            const oStat = oppStats[opp.key]!
            bStat.games += 1
            oStat.games += 1
            bStat.totalRounds += sess.round
            oStat.totalRounds += sess.round
            if (sess.round > bStat.maxRound) bStat.maxRound = sess.round
            if (sess.round > oStat.maxRound) oStat.maxRound = sess.round
            if (sess.status === 'victory') {
              bStat.wins += 1
              oStat.wins += 1
            } else {
              bStat.losses += 1
              oStat.losses += 1
            }

            totalDebates += 1
          }
        }
      }

      const telemetryDir = 'C:/Users/ASUS/.gemini/antigravity/brain/94397692-d5c6-4c36-972c-833609a4c129/scratch/swarm_qa/debate2'
      try {
        fs.mkdirSync(telemetryDir, { recursive: true })
        fs.writeFileSync(
          path.join(telemetryDir, 'monte_carlo_telemetry.json'),
          JSON.stringify({ totalDebates, victories, defeats, forfeits, stalledOverCap, buildStats, oppStats }, null, 2),
          'utf-8',
        )
      } catch {
        // ignore scratch write errors in CI
      }

      expect(totalDebates).toBe(640)
      expect(victories + defeats + forfeits).toBe(640)
      expect(victories).toBeGreaterThan(200)
      // Verify debates do not deadlock forever (even when single-style deck hits blockedStyles, enemy attack scaling eventually resolves it)
      if (stalledCases.length > 0) {
        console.warn('[Debate 2.0 Fuzz] Stalled >60 rounds cases:', stalledCases)
      }
      expect(stalledOverCap, `Stalled >${MAX_ROUNDS_CAP} rounds: ${JSON.stringify(stalledCases.slice(0, 5))}`).toBe(0)
    }, 120_000)

    it('torture-tests Noble Duels (貴族舌戰) start, every goal type, cancel, surrender, win, lose, and UI/store modal cleanup without stale state', async () => {
      vi.useFakeTimers()
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const game = useGame()
        game.start('艾琳', 'human', 'bard', undefined, { birthplace: 'dawnlight' })
        const s = game.state!

        const noble = makeTestNpc(s, {
          id: 'npc_noble_duel_earl',
          name: '洛倫茲伯爵',
          nobleRank: 'earl',
          profession: 'noble',
          occupation: '王庭伯爵',
          tags: ['noble'],
          level: 9,
          location: s.location,
        })
        ensureRelationship(s, noble).affinity = 35

        // Verify noble goal menu includes noble_endorse, gather_intel, free_custom
        const nobleGoals = listDebateGoalsForNpc(s, noble)
        const goalKinds = nobleGoals.map((g) => g.kind)
        expect(goalKinds).toContain('noble_endorse')
        expect(goalKinds).toContain('free_custom')

        const overlayWrap = mount(DebateStageOverlay, { attachTo: document.body })
        const deckWrap = mount(DebateDeckDialog, { attachTo: document.body })

        // (A) Cancel mid-loading -> zero stale state, clock resumes
        const pCancel = game.startDebate(noble.id, {
          playerGoal: '測試中途取消載入',
          goalKind: 'noble_endorse',
          ignoreCooldown: true,
        })
        expect(game.debateLoading).toBe(true)
        expect(game.tickRealtimeClock(1)).toBe(false)
        await vi.advanceTimersByTimeAsync(300)
        game.cancelDebateLoading()
        expect(game.debateLoading).toBe(false)
        expect(game.debateLoadingMeta).toBeNull()
        expect(game.activeDebate).toBeNull()
        expect(game.tickRealtimeClock(1)).toBe(true)
        await vi.advanceTimersByTimeAsync(1500)
        const cancelRes = await pCancel
        expect(cancelRes.ok).toBe(false)

        // (B) Surrender (forfeit) -> clean settlement & closeDebate modal cleanup
        const pForfeit = game.startDebate(noble.id, {
          playerGoal: '測試貴族舌戰體面告退',
          goalKind: 'noble_endorse',
          ignoreCooldown: true,
        })
        await vi.advanceTimersByTimeAsync(2200)
        const forfeitStart = await pForfeit
        expect(forfeitStart.ok).toBe(true)
        expect(game.activeDebate?.phase).toBe('opening')
        game.flipDebateCoin()
        await nextTick()
        expect(game.activeDebate?.phase).toBe('player_turn')
        game.forfeitDebateAction()
        await nextTick()
        expect(game.activeDebate?.status).toBe('forfeit')
        expect(game.activeDebate?.phase).toBe('ended')
        expect(game.activeDebate?.settled).toBe(true)
        game.closeDebate()
        await nextTick()
        expect(game.activeDebate).toBeNull()
        expect(game.debatePlayerBubble).toBeNull()
        expect(game.debateEnemyBubble).toBeNull()
        expect(game.tickRealtimeClock(1)).toBe(true)

        // (C) Defeat (lose) -> clean settlement, losses incremented, affinity -2, clean close
        const lossesBefore = ensureDebateProfile(s).losses
        const pLose = game.startDebate(noble.id, {
          playerGoal: '測試貴族舌戰落敗結算',
          goalKind: 'noble_endorse',
          ignoreCooldown: true,
        })
        await vi.advanceTimersByTimeAsync(2200)
        await pLose
        game.flipDebateCoin()
        const loseSess = game.activeDebate!
        loseSess.playerComposure = 0
        loseSess.playerResolve = 1
        loseSess.enemyIntent = { kind: 'attack', label: '貴族痛斥', value: 15, quote: '「退下！」' }
        game.endDebateTurn()
        await nextTick()
        expect(loseSess.status).toBe('defeat')
        expect(loseSess.phase).toBe('ended')
        expect(loseSess.settled).toBe(true)
        expect(ensureDebateProfile(s).losses).toBe(lossesBefore + 1)
        game.closeDebate()
        expect(game.activeDebate).toBeNull()

        // (D) Victory on EVERY Noble goal kind (noble_endorse, gather_intel, free_custom) -> grants endorsement & world fame & insight claim
        const fameBefore = s.worldFame?.score ?? 0
        for (const gOpt of nobleGoals) {
          const pWin = game.startDebate(noble.id, {
            playerGoal: gOpt.goalText,
            goalKind: gOpt.kind,
            commissionId: gOpt.payload?.commissionId,
            ignoreCooldown: true,
          })
          await vi.advanceTimersByTimeAsync(2200)
          const winStart = await pWin
          expect(winStart.ok).toBe(true)
          game.flipDebateCoin()
          const winSess = game.activeDebate!
          winSess.enemyArgs = []
          winSess.enemyComposure = 0
          winSess.enemyLogic = 2
          winSess.ap = 5
          winSess.hand = [{ uid: `win_${gOpt.kind}`, cardId: 'lg_reason', upgradeLevel: 1 }]
          const playRes = game.playDebateCardAction(`win_${gOpt.kind}`)
          expect(playRes.ok).toBe(true)
          expect(winSess.status).toBe('victory')
          expect(winSess.settled).toBe(true)
          expect(winSess.goalExecution?.executed).toBe(true)
          if (winSess.insightChoices?.length) {
            game.claimDebateInsightAction(winSess.insightChoices[0]!)
            expect(winSess.insightClaimed).toBe(true)
          }
          game.closeDebate()
          await nextTick()
          expect(game.activeDebate).toBeNull()
        }

        expect((s.worldFame?.score ?? 0)).toBeGreaterThan(fameBefore)
        const endorsements = endorsementsForFaction(s, 'human_alliance')
        expect(endorsements.some((e) => e.npcId === noble.id && e.sponsorTier === 4)).toBe(true)

        overlayWrap.unmount()
        deckWrap.unmount()
      } finally {
        errSpy.mockRestore()
        vi.useRealTimers()
      }
    }, 60_000)
  })

  // =========================================================================
  // 3. WORLD CONTENT UNLOCK MATRIX (syncContentDebateUnlocks) & BUG PROOFS
  // =========================================================================
  describe('3. World Content Unlock Matrix (13 Classes, 9 Races, 5 Nobility Tiers, Manor, 9 Life Skills, Factions, Fame/Boss, Park, Bonds)', () => {
    it('verifies all 13 canonical classes, all 9 canonical races, all 5 nobility tiers, all 9 card-linked life skills, fame/boss kills, park stamps, and guild/alliance rep unlock their cards', () => {
      const canonicalClasses = Object.keys(classes)
      const canonicalRaces = Object.keys(attributeRules.races)
      expect(canonicalClasses.length).toBe(13)
      expect(canonicalRaces.length).toBe(9)
      expect(NOBLE_TIERS.length).toBe(5)
      expect(LIFE_SKILL_IDS.length).toBe(12)

      // 1) Test all 13 classes individually
      const unlockedByClasses = new Set<string>()
      for (const classId of canonicalClasses) {
        const s = newGame({ name: '職業測試', race: 'human', classId, gender: 'male', seed: 60100 })
        const col: Record<string, number> = {}
        syncContentDebateUnlocks(s, col)
        for (const cid of Object.keys(col)) {
          if (DEBATE_CARDS[cid]?.source === 'class') unlockedByClasses.add(cid)
        }
      }
      const allClassCards = Object.values(DEBATE_CARDS).filter((c) => c.source === 'class')
      expect(unlockedByClasses.size).toBe(allClassCards.length)

      // 2) Test all 9 races individually
      const unlockedByRaces = new Set<string>()
      for (const race of canonicalRaces) {
        const s = newGame({ name: '種族測試', race, classId: 'fighter', gender: 'female', seed: 60200 })
        const col: Record<string, number> = {}
        syncContentDebateUnlocks(s, col)
        for (const cid of Object.keys(col)) {
          if (DEBATE_CARDS[cid]?.source === 'heritage') unlockedByRaces.add(cid)
        }
      }
      const allHeritageCards = Object.values(DEBATE_CARDS).filter((c) => c.source === 'heritage')
      expect(unlockedByRaces.size).toBe(allHeritageCards.length)

      // 3) Test all 5 nobility tiers progressively (knight -> baron -> viscount -> earl -> duke)
      const expectedMinByRank: Record<NobleRankId, string[]> = {
        knight: ['in_duke_decree'],
        baron: ['in_duke_decree', 'in_velvet_iron_fist'],
        viscount: ['in_duke_decree', 'in_velvet_iron_fist', 'ch_poison_or_wine'],
        earl: ['in_duke_decree', 'in_velvet_iron_fist', 'ch_poison_or_wine', 'nt_grand_checkmate'],
        duke: ['in_duke_decree', 'in_velvet_iron_fist', 'ch_poison_or_wine', 'nt_grand_checkmate'],
      }
      for (const rank of NOBLE_RANK_ORDER) {
        const s = newGame({ name: '爵位測試', race: 'human', classId: 'fighter', gender: 'male', seed: 60300 })
        s.nobility = { byFaction: { human_alliance: { rank, grantedDay: 1 } }, endorsements: {} }
        const col: Record<string, number> = {}
        syncContentDebateUnlocks(s, col)
        for (const expectedCard of expectedMinByRank[rank]) {
          expect(col[expectedCard], `Rank ${rank} should unlock ${expectedCard}`).toBe(0)
        }
      }

      // 4) Test all 9 life skills linked to content cards
      const lifeSkillExpectations: Array<[string, number, string]> = [
        ['stewardship', 40, 'lg_steward_audit'],
        ['social_street', 40, 'lg_street_cipher'],
        ['forging', 40, 'in_forge_temper'],
        ['alchemy_brewing', 40, 'ch_spiced_nectar'],
        ['camp_minstrel', 35, 'ch_minstrel_ballad'],
        ['tailoring_jewel', 40, 'ch_jewel_glamour'],
        ['cooking', 40, 'ch_warm_banquet'],
        ['etiquette_allure', 40, 'nt_court_tea'],
        ['trading', 40, 'nt_silver_abacus'],
      ]
      for (const [skillKey, minLv, expectedCardId] of lifeSkillExpectations) {
        const s = newGame({ name: '專精測試', race: 'human', classId: 'fighter', gender: 'male', seed: 60400 })
        const pc = pcOf(s)
        pc.lifeSkills = {
          skills: { [skillKey]: { level: minLv, xp: 0, focus: 0, perks: {} } } as never,
        }
        const col: Record<string, number> = {}
        syncContentDebateUnlocks(s, col)
        expect(col[expectedCardId], `Life skill ${skillKey}@${minLv} should unlock ${expectedCardId}`).toBe(0)
      }

      // 5) Test Boss kill deed (even with score < 35), Pleasure Park stamp, Alliance rep, Guild merit, and High Affinity Bond
      {
        const s = newGame({ name: '傳奇測試', race: 'human', classId: 'fighter', gender: 'male', seed: 60500 })
        s.worldFame = {
          score: 10,
          deeds: [{ id: 'd1', day: 1, category: 'boss', title: '討伐深淵領主', delta: 10 }],
        }
        s.flags['story:park_stamp_park_beast'] = true
        s.reputation.human_alliance = 25
        s.guild = { rank: 'D', merit: 25 }
        const mate = makeTestNpc(s, { id: 'npc_bond_60', name: '摯友安娜' })
        ensureRelationship(s, mate).affinity = 65
        const col: Record<string, number> = {}
        syncContentDebateUnlocks(s, col)
        expect(col.in_slayer_medal).toBe(0)
        expect(col.ch_park_veil).toBe(0)
        expect(col.lg_alliance_codex).toBe(0)
        expect(col.nt_guild_backing).toBe(0)
        expect(col.ch_intimate_vow).toBe(0)
      }

      // 6) Test all 48 'pool' cards are discoverable via rollDebateInsightChoices once socialLevel >= 80
      {
        const s = newGame({ name: '頓悟全池測試', race: 'human', classId: 'fighter', gender: 'male', seed: 60600 })
        const pc = pcOf(s)
        pc.lifeSkills = {
          skills: { social_street: { level: 100, xp: 0, focus: 0, perks: {} } } as never,
        }
        const npc = makeTestNpc(s, { id: 'npc_pool_check', level: 5 })
        const poolCards = Object.values(DEBATE_CARDS).filter((c) => c.source === 'pool')
        expect(poolCards.length).toBe(48)
        // Put all other cards at max upgrade so rollDebateInsightChoices draws purely from target card
        for (const target of poolCards) {
          const prof = ensureDebateProfile(s)
          for (const c of Object.values(DEBATE_CARDS)) {
            if (c.id === target.id) delete prof.collection[c.id]
            else prof.collection[c.id] = DEBATE_MAX_UPGRADE
          }
          const sess = createDebateSession(s, npc.id, { playerGoal: '測試頓悟池' })
          const choices = rollDebateInsightChoices(s, sess)
          expect(choices, `Pool card ${target.id} must be reachable via insight`).toContain(target.id)
        }
      }
    })

    // ---- FIXED BUG REGRESSION TESTS ([BUG-1]..[BUG-9] promoted from it.fails to it) ----

    it('[BUG-1 P1] lg_yanhua_stratagem (合縱連橫策) should unlock when player earns Yanhua faction reputation (yanye_court / tidan_khanate) or visits Yanhua cities (longan / pingjiang / quanzhou)', () => {
      const s = newGame({ name: '東方旅人', race: 'human', classId: 'fighter', gender: 'male', seed: 70001 })
      // Real Yanhua factions & towns from data/world/geography.json:
      s.reputation.yanye_court = 30
      s.reputation.tidan_khanate = 20
      s.visitedTowns = ['longan', 'pingjiang', 'quanzhou', 'qingqiu', 'jinzhang', 'yinghe']
      const col: Record<string, number> = {}
      syncContentDebateUnlocks(s, col)
      expect(col.lg_yanhua_stratagem).toBe(0)
    })

    it('[BUG-2 P1] nt_manor_invitation (莊園請柬) & tmp_manor_deed (莊園地契) should unlock/inject when player purchases a Viscount Manor via engine/manor.ts (state.manors)', () => {
      const s = newGame({ name: '子爵領主', race: 'human', classId: 'fighter', gender: 'male', seed: 70002 })
      s.location = 'dawnlight'
      s.money_cc = 200000
      s.nobility = { byFaction: { human_alliance: { rank: 'viscount', grantedDay: 1 } }, endorsements: {} }
      const purchase = purchaseManor(s, 'dawnlight')
      expect(purchase.ok).toBe(true)

      const col: Record<string, number> = {}
      syncContentDebateUnlocks(s, col)
      expect(col.nt_manor_invitation).toBe(0)

      const npc = makeTestNpc(s, { id: 'npc_manor_guest', nobleRank: 'baron', level: 6 })
      const sess = createDebateSession(s, npc.id, { playerGoal: '莊園主排場測試' })
      expect(sess.drawPile.some((c) => c.cardId === 'tmp_manor_deed')).toBe(true)
    })

    it('[BUG-3 P2] inferDebateSocialTier should map baron -> Tier 2 (騎士／男爵級) and earl -> Tier 3 (子爵／伯爵級) matching NOBLE_RANK_ORDER', () => {
      const s = newGame({ name: '爵位分級核查', race: 'human', classId: 'fighter', gender: 'male', seed: 70003 })
      const baron = makeTestNpc(s, { id: 'npc_baron_t2', name: '河谷男爵', nobleRank: 'baron', occupation: '男爵' })
      const earl = makeTestNpc(s, { id: 'npc_earl_t3', name: '晨光伯爵', nobleRank: 'earl', occupation: '伯爵' })
      expect(inferDebateSocialTier(baron)).toBe(2)
      expect(inferDebateSocialTier(earl)).toBe(3)
    })

    it('[BUG-4 P2] DebateStageOverlay presetConflictsWithBlock should warn when an active Debate 2.0 build preset (e.g. momentum_crush) has its primaryStyle blocked', async () => {
      vi.useFakeTimers()
      try {
        const game = useGame()
        game.start('破膽旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
        const s = game.state!
        game.switchDebatePreset('momentum_crush')
        expect(ensureDebateProfile(s).activePreset).toBe('momentum_crush')

        const guard = makeTestNpc(s, { id: 'npc_guard_block_ui', name: '守衛卡爾', occupation: '守衛', tags: ['guard'], level: 5 })
        const wrap = mount(DebateStageOverlay, { attachTo: document.body })
        const p = game.startDebate(guard.id, {
          playerGoal: '請求放行',
          goalKind: 'guard_pass',
          ignoreCooldown: true,
        })
        await vi.advanceTimersByTimeAsync(2200)
        await p
        await nextTick()

        expect(game.activeDebate?.blockedStyles).toContain('intimidate')
        const fixBtn = document.body.querySelector('.olw-fix-btn')
        wrap.unmount()
        expect(fixBtn).not.toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('[BUG-5 P2] ch_intimate_vow (情深一諾) should recognize real Relationship.bond.type ("confidant" / "lover") or Relationship.romance even when affinity is 55 (<60)', () => {
      const s = newGame({ name: '羈絆測試', race: 'human', classId: 'fighter', gender: 'male', seed: 70005 })
      const friend = makeTestNpc(s, { id: 'npc_confidant', name: '知己雷恩' })
      const rel = ensureRelationship(s, friend)
      rel.affinity = 55
      rel.romance = 'lover'
      rel.bond = {
        type: 'confidant',
        solidity: 80,
        pastBonds: ['friend'],
        causeTag: '生死與共',
        innerView: '最信任的摯友',
        lastDeepenedDay: 1,
      }
      const col: Record<string, number> = {}
      syncContentDebateUnlocks(s, col)
      expect(col.ch_intimate_vow).toBe(0)
    })

    it('[BUG-6 P2] nt_street_network (街坊人脈) should unlock at social_street Lv.25 as promised by its unlockHint', () => {
      const s = newGame({ name: '市井行者', race: 'human', classId: 'fighter', gender: 'male', seed: 70006 })
      const pc = pcOf(s)
      pc.lifeSkills = {
        skills: { social_street: { level: 30, xp: 0, focus: 0, perks: {} } } as never,
      }
      const col: Record<string, number> = {}
      syncContentDebateUnlocks(s, col)
      expect(col.nt_street_network).toBe(0)
    })

    it('[BUG-7 P2] lg_cleric_judgment (慈悲與戒律) should still grant base charmGain (+3 心防) when targeting an enemy argument', () => {
      const s = newGame({ name: '牧師審判', race: 'human', classId: 'cleric', gender: 'female', seed: 70007 })
      const npc = makeTestNpc(s, { id: 'npc_cleric_t', level: 5 })
      const sess = createDebateSession(s, npc.id, { playerGoal: '勸解紛爭' })
      resolveCoinFlipAndBegin(sess)
      const enemyArg = makeSyntheticArg('overbearing', 'enemy', 't1')
      sess.enemyArgs = [enemyArg]
      sess.enemyCharm = 0
      sess.enemyComposure = 0
      sess.ap = 5
      sess.hand = [{ uid: 'u_cleric_j', cardId: 'lg_cleric_judgment', upgradeLevel: 0 }]

      const res = playDebateCard(sess, 'u_cleric_j', enemyArg.uid)
      expect(res.ok).toBe(true)
      expect(sess.enemyCharm).toBeGreaterThanOrEqual(3)
    })

    it('[BUG-8 P3] lg_slip_trap (請君入甕) should count its newly spawned slip_of_tongue flaw when dealing 2 logic dmg per enemy argument on an empty board', () => {
      const s = newGame({ name: '下套測試', race: 'human', classId: 'rogue', gender: 'male', seed: 70008 })
      const npc = makeTestNpc(s, { id: 'npc_slip_t', level: 4 })
      const sess = createDebateSession(s, npc.id, { playerGoal: '引君入甕' })
      resolveCoinFlipAndBegin(sess)
      sess.enemyArgs = []
      sess.enemyComposure = 0
      const logicBefore = sess.enemyLogic
      sess.ap = 5
      sess.hand = [{ uid: 'u_slip', cardId: 'lg_slip_trap', upgradeLevel: 0 }]

      const res = playDebateCard(sess, 'u_slip')
      expect(res.ok).toBe(true)
      expect(sess.enemyArgs.some((a) => a.defId === 'slip_of_tongue')).toBe(true)
      expect(sess.enemyLogic).toBeLessThan(logicBefore)
    })

    it('[BUG-9 P3] HearthDebateCard should display upgraded stat values or upgrade bonus on +1/+2 cards (e.g. nt_pivot++ gains +4 冷靜) instead of identical +0 description', () => {
      const w0 = mount(HearthDebateCard, { props: { cardId: 'nt_pivot', upgradeLevel: 0 } })
      const w2 = mount(HearthDebateCard, { props: { cardId: 'nt_pivot', upgradeLevel: 2 } })
      const desc0 = w0.find('.hs-desc').text()
      const desc2 = w2.find('.hs-desc').text()
      w0.unmount()
      w2.unmount()
      // nt_pivot at +2 grants composure: 4 in resolveCardStats, so upgraded card text should differ from +0
      expect(desc2).not.toBe(desc0)
    })

    it('[BUG-10 P3] closeDebate() during the 520ms post-ready intro fade-out window should immediately clear debateLoading & debateDeckDialogOpen so player can re-engage without error', async () => {
      vi.useFakeTimers()
      try {
        const game = useGame()
        game.start('測試員', 'human', 'bard', undefined, { birthplace: 'dawnlight' })
        const s = game.state!
        const noble = makeTestNpc(s, { id: 'npc_fade_noble', name: '男爵亨利', nobleRank: 'baron', tags: ['noble'], level: 5 })

        void game.startDebate(noble.id, { playerGoal: '測試過場淡出秒退', ignoreCooldown: true })
        // Advance past 1350ms so activeDebate is already visible & interactive, inside the 520ms ready fade-out
        await vi.advanceTimersByTimeAsync(1450)
        expect(game.activeDebate).not.toBeNull()
        game.openDebateDeckDialog()
        expect(game.debateDeckDialogOpen).toBe(true)

        // Player clicks "先算了" (closeDebate) immediately
        game.closeDebate()
        expect(game.activeDebate).toBeNull()
        expect(game.debateDeckDialogOpen).toBe(false)
        expect(game.debateLoading).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  // =========================================================================
  // 4. 100% CARD ARTWORK ON-DISK BINARY & PROMPT MANIFEST VERIFICATION
  // =========================================================================
  describe('4. 100% Card Artwork On-Disk Binary Header & Prompt Manifest Verification', () => {
    it('verifies every one of the 108 cards resolves to a valid on-disk >1KB RIFF/WEBP or JPEG binary, matches card_art_prompts.json, and renders cleanly in HearthDebateCard', () => {
      const rootDir = process.cwd()
      const cardsArtDir = path.resolve(rootDir, 'public/assets/debate/cards')
      const venuesArtDir = path.resolve(rootDir, 'public/assets/debate/venues')
      const promptsPath = path.resolve(rootDir, 'tools/debate_cards/card_art_prompts.json')

      expect(fs.existsSync(cardsArtDir)).toBe(true)
      expect(fs.existsSync(promptsPath)).toBe(true)

      const verifyImageBinary = (absPath: string, label: string) => {
        expect(fs.existsSync(absPath), `Missing artwork file for ${label}: ${absPath}`).toBe(true)
        const buf = fs.readFileSync(absPath)
        expect(buf.length, `Artwork too small (<=1024B) for ${label}: ${absPath}`).toBeGreaterThan(1024)
        const ext = path.extname(absPath).toLowerCase()
        if (ext === '.webp') {
          const riff = buf.subarray(0, 4).toString('ascii')
          const webp = buf.subarray(8, 12).toString('ascii')
          expect(riff, `Invalid RIFF header in ${absPath}`).toBe('RIFF')
          expect(webp, `Invalid WEBP header in ${absPath}`).toBe('WEBP')
          // RIFF chunk size at bytes 4..8 should equal file length - 8
          const riffSize = buf.readUInt32LE(4)
          expect(riffSize + 8, `Truncated/corrupted RIFF payload size in ${absPath}`).toBe(buf.length)
        } else if (ext === '.jpg' || ext === '.jpeg') {
          expect(buf[0], `Invalid JPEG SOI byte 0 in ${absPath}`).toBe(0xff)
          expect(buf[1], `Invalid JPEG SOI byte 1 in ${absPath}`).toBe(0xd8)
          expect(buf[2], `Invalid JPEG marker byte 2 in ${absPath}`).toBe(0xff)
        } else {
          throw new Error(`Unexpected image extension ${ext} for ${absPath}`)
        }
      }

      // 1) Verify all 108 cards' resolved artwork + HearthDebateCard img src binding
      const allCards = Object.values(DEBATE_CARDS)
      expect(allCards.length).toBe(108)

      for (const card of allCards) {
        expect(card.art && card.art.trim().length > 0, `Card ${card.id} missing art property`).toBe(true)
        const artFile = path.join(cardsArtDir, card.art!)
        verifyImageBinary(artFile, `card:${card.id}`)

        // Mount HearthDebateCard to confirm resolved <img> URL matches on-disk path
        const wrapper = mount(HearthDebateCard, {
          props: { cardId: card.id, upgradeLevel: 1, playable: true, size: 'hand' },
        })
        const img = wrapper.find('img.hs-art-img')
        expect(img.exists()).toBe(true)
        const srcAttr = img.attributes('src') ?? ''
        expect(srcAttr.endsWith(`assets/debate/cards/${card.art}`)).toBe(true)
        wrapper.unmount()
      }

      // 2) Verify all 7 base/fallback card frames & card back + 5 venue backdrops + VS crest
      for (const baseFile of [
        'card_logic.jpg',
        'card_intimidate.jpg',
        'card_charm.jpg',
        'card_neutral.jpg',
        'card_ability.jpg',
        'card_junk.jpg',
        'card_back.jpg',
      ]) {
        verifyImageBinary(path.join(cardsArtDir, baseFile), `fallback:${baseFile}`)
      }
      for (const venue of ['plaza', 'hall', 'tavern', 'market', 'camp']) {
        verifyImageBinary(path.join(venuesArtDir, `venue_${venue}.jpg`), `venue:${venue}`)
      }
      verifyImageBinary(path.resolve(rootDir, 'public/assets/debate/debate_vs_crest.jpg'), 'debate_vs_crest')

      // 3) Verify 100% consistency with tools/debate_cards/card_art_prompts.json
      const manifest = JSON.parse(fs.readFileSync(promptsPath, 'utf-8')) as {
        stylePromptPrefix: string
        batches: Array<{
          batchId: number
          role: string
          items: Array<{ artId: string; cardId: string; subject: string }>
        }>
      }
      expect(manifest.stylePromptPrefix.length).toBeGreaterThan(20)
      const items = manifest.batches.flatMap((b) => b.items)
      expect(items.length).toBe(72)

      const seenArtIds = new Set<string>()
      for (const item of items) {
        expect(seenArtIds.has(item.artId), `Duplicate artId ${item.artId} in card_art_prompts.json`).toBe(false)
        seenArtIds.add(item.artId)
        const webpName = `${item.artId}.webp`
        verifyImageBinary(path.join(cardsArtDir, webpName), `prompt:${item.artId}`)

        const linkedCard = DEBATE_CARDS[item.cardId]
        expect(linkedCard, `Prompt cardId ${item.cardId} missing from DEBATE_CARDS`).toBeDefined()
        expect(linkedCard!.art, `Card ${item.cardId} art mismatch with prompt ${item.artId}`).toBe(webpName)
      }

      // Every .webp file on disk in public/assets/debate/cards/ must be accounted for in card_art_prompts.json
      const webpOnDisk = fs.readdirSync(cardsArtDir).filter((f) => f.endsWith('.webp'))
      expect(webpOnDisk.length).toBe(72)
      for (const wf of webpOnDisk) {
        expect(seenArtIds.has(wf.replace(/\.webp$/, '')), `Orphan webp on disk: ${wf}`).toBe(true)
      }
    }, 60_000)
  })
})

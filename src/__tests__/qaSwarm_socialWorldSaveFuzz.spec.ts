import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import type { GameState, NpcRecord, Report } from '@/engine/types'
import {
  advanceTime,
  commitReport,
  migrate,
  newGame,
  newReportId,
  player,
} from '@/engine/state'
import { archiveOldReports } from '@/stores/logArchive'
import {
  canonicalReputationFaction,
  geography,
  listReputationFactions,
  locationById,
  perkSourceRules,
} from '@/engine/data'
import travelEventsJson from '@data/rules/travel_events.json'
import { currentArea, enterLocation, position, standOn } from '@/engine/grid'
import { reputationOf } from '@/engine/security'
import {
  addMemory,
  ensureRelationship,
  setAffinity,
} from '@/engine/social'
import {
  BOND_TYPE_META,
  bondTierOf,
  buildBondGraphData,
  canTransitionBond,
  confirmRomanceBond,
  ensureAllBondStates,
  ensureBondState,
  reconcileHostileBond,
  type BondMemoryTag,
  type BondType,
} from '@/engine/bondWeb'
import {
  buyDeal,
  prebuildTradeStaff,
  sellItem,
  shopState,
} from '@/engine/trade'
import {
  prepareAction,
  resolveAction,
} from '@/engine/actions'
import {
  directInvitePreview,
  invitable,
  inviteRefusal,
  tavernCandidates,
  validateInvite,
} from '@/engine/companions'
import {
  apMaxFor,
  gainXp,
} from '@/engine/character'
import {
  isNoncombatant,
  joinParty,
} from '@/engine/party'
import { hasPerk } from '@/engine/perks'
import { dismiss } from '@/engine/town'
import {
  characterFor,
  npcKind,
  npcRecord,
  registerNpc,
} from '@/engine/npcs'
import {
  ensureRoster,
  initializeWorldPopulation,
  refreshRosters,
  syncWorldNpcMovement,
} from '@/engine/population'
import { portraitSubject } from '@/narrator/imageInfo'
import { resolvePoolPortrait } from '@/engine/portraitPool'
import { act, finishCombat, startCombat } from '@/engine/combat'
import { longRest, shortRest } from '@/engine/rest'
import {
  joinPartyOrReserve,
  moveReserveMemberToCombat,
  previewCampCommonerRecruit,
  recruitCommonerToCamp,
  settleCampReserveOnWake,
  swapCombatAndReserve,
} from '@/engine/campRoster'
import { syncGear } from '@/engine/gear'
import { MAX_WORLD_NPC_MEETINGS_PER_TRIP } from '@/engine/worldNpcTravel'
import { syncCampLogMilestones } from '@/engine/campEvents'
import {
  checkNobilityPromotion,
  formatNobilityPromptContext,
} from '@/engine/nobility'
import { checkFactionReputationPerks } from '@/engine/perkMastery'
import { buildDebateOpeningPrompt } from '@/narrator/debateAi'
import {
  answerRoadEvent,
  bypassRoadEncounter,
  DAILY_ROAD_EVENT_CHANCE,
  engageRoadEncounter,
  leaveSide,
  MAX_REGULAR_ROAD_POPUPS,
  MIN_ROAD_POPUP_CELL_GAP,
  optionBlocked,
  peekNextRoadEncounter,
  roadMove,
  startJourney,
  type RoadOption,
} from '@/engine/road'
import { Rng } from '@/engine/rng'
import {
  collectSaveParts,
  COMPACT_SAVE_PREFIX,
  decodeCompactSave,
  encodeCompactSave,
  splitSaveCode,
} from '@/engine/saveCodec'
import { parseSaveFile } from '@/stores/saves'
import { useGame } from '@/stores/game'
import { useImageSettings } from '@/stores/image'
import { idbGet, portraitKey, usePortraits } from '@/stores/portraits'
import { sceneKey, useScenes } from '@/stores/scenes'
import { useSettings } from '@/stores/settings'
import { renderImage, type ImageRequest } from '@/narrator/imageProviders'

globalThis.Blob = NodeBlob as unknown as typeof Blob

let mockAiReplies: string[] = []
vi.mock('@/narrator/providers', () => ({
  completeText: vi.fn(async () => mockAiReplies.shift() ?? '{}'),
  streamNarration: vi.fn(async function* () {
    yield ''
  }),
}))

let capturedImageRequests: ImageRequest[] = []
let imageRenderCounter = 0
vi.mock('@/narrator/imageProviders', async (orig) => ({
  ...(await orig<typeof import('@/narrator/imageProviders')>()),
  renderImage: vi.fn(async (_service: unknown, _cfg: unknown, req: ImageRequest) => {
    capturedImageRequests.push(req)
    return {
      blob: new Blob([`mock-image-payload-${++imageRenderCounter}`], { type: 'image/png' }),
      seed: imageRenderCounter,
    }
  }),
}))

const HUMAN_SUB_FACTION_IDS = ['rhine_empire', 'dawn_kingdom', 'aude_federation', 'holy_ring'] as const

function flushAsync(ms = 25): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function makeFreshDawnlightState(seed = 20261225): GameState {
  const s = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    birthplace: 'dawnlight',
    seed,
  })
  s.money_cc = 50_000
  ensureRoster(s, 'dawnlight')
  prebuildTradeStaff(s)
  enterLocation(s)
  return s
}

// ============================================================================
// PILLAR 1: 5-Tier Relationship Hierarchy & Fuzzing
// ============================================================================
describe('Pillar 1: 5-Tier Relationship Hierarchy (路人 → 合作伙伴 → 朋友/伙伴 → 挚友 → 亲人/情侣)', () => {
  it('simulates 30+ merchant haggles/bargains & trades in Dawnlight City and proves bargaining NEVER jumps to 挚友 (caps at Tier 1 business)', () => {
    const state = makeFreshDawnlightState(101)
    expect(state.location).toBe('dawnlight')
    const pc = player(state)
    pc.attrs.cha = 20 // Maximize bargain critical chance

    const shop = shopState(state, 'general')
    const keeper = npcRecord(state, shop.keeper)
    expect(keeper).toBeDefined()
    const keeperId = keeper!.id

    // 1) Simulate 25 direct action bargains (`prepareAction` / `resolveAction` kind: 'bargain')
    let actionBargains = 0
    for (let i = 0; i < 25; i++) {
      state.time.day += 1
      const refreshedShop = shopState(state, 'general')
      const deal = refreshedShop.deals.find(
        (d) => d.stock > 0 && !d.haggled && d.gives.some((g) => g.type === 'money' && (g.amount ?? 0) > 0),
      )
      if (!deal) continue
      const target = `general|${deal.id}`
      prepareAction(state, { kind: 'bargain', target, text: '老主顧了，算便宜一點吧！' })
      state.pendingAction!.natural = i % 2 === 0 ? 20 : 15
      const report = resolveAction(state, null)
      expect(['action', 'social', 'trade']).toContain(report.kind)
      actionBargains++

      if (deal.stock > 0) {
        buyDeal(state, 'general', deal.id)
      }
    }
    expect(actionBargains).toBeGreaterThanOrEqual(20)

    // 2) Simulate 10 cart bargains (`general|cart|...`) + item sales
    state.inventory.push({ name: '乾糧', qty: 30 })
    for (let i = 0; i < 10; i++) {
      state.time.day += 1
      const refreshedShop = shopState(state, 'general')
      const deal = refreshedShop.deals.find(
        (d) => d.stock > 0 && d.gives.some((g) => g.type === 'money' && (g.amount ?? 0) > 0),
      )
      if (!deal) break
      const cartTarget = `general|cart|${JSON.stringify({ buy: [{ dealId: deal.id, qty: 1 }], sell: [] })}`
      prepareAction(state, { kind: 'bargain', target: cartTarget, text: '整批拿貨，給個批發價吧！' })
      state.pendingAction!.natural = 20
      const cartReport = resolveAction(state, null)
      expect(['action', 'social', 'trade']).toContain(cartReport.kind)
      sellItem(state, 'general', '乾糧', 1)
    }

    const bond = ensureBondState(state, keeperId)
    expect(bond).toBeDefined()
    const tier = bondTierOf(bond!.type)
    const meta = BOND_TYPE_META[bond!.type]

    // Strictly capped at Tier <= 1 (acquaintance or business / 合作伙伴), NEVER friend (Tier 2) or confidant (Tier 3 挚友)!
    expect(tier).toBeLessThanOrEqual(1)
    expect(['acquaintance', 'business']).toContain(bond!.type)
    expect(bond!.type).not.toBe('confidant')
    expect(bond!.type).not.toBe('friend')
    expect(meta.tier).toBeLessThanOrEqual(1)
  })

  it('fuzzes 1,200+ seeded random positive/neutral social interactions and verifies strict tier monotonicity & zero lateral overwrites', () => {
    const state = makeFreshDawnlightState(2026)
    const rng = new Rng(998877)

    const initialConfigs: Array<{ id: string; name: string; startBond: BondType; startAff: number; noble?: boolean }> = [
      { id: 'fuzz_t0_a', name: '路人甲', startBond: 'acquaintance', startAff: 5 },
      { id: 'fuzz_t0_b', name: '路人乙', startBond: 'acquaintance', startAff: 15 },
      { id: 'fuzz_t1_biz', name: '行商馬克', startBond: 'business', startAff: 35 },
      { id: 'fuzz_t1_pat', name: '貴族門客', startBond: 'patron', startAff: 40, noble: true },
      { id: 'fuzz_t2_frd', name: '好友莉亞', startBond: 'friend', startAff: 55 },
      { id: 'fuzz_t2_cmd', name: '戰友雷恩', startBond: 'comrade', startAff: 60 },
      { id: 'fuzz_t3_cnf', name: '摯友蘇菲', startBond: 'confidant', startAff: 80 },
      { id: 'fuzz_t3_ben', name: '恩人凱爾', startBond: 'benefactor', startAff: 78 },
      { id: 'fuzz_t4_kin', name: '義妹米拉', startBond: 'kin', startAff: 92 },
      { id: 'fuzz_t4_lov', name: '戀人艾琳', startBond: 'lover', startAff: 90 },
    ]

    for (const cfg of initialConfigs) {
      const rec = registerNpc(state, {
        id: cfg.id,
        name: cfg.name,
        kind: 'adventurer',
        race: 'human',
        gender: '女',
        class: 'fighter',
        level: 4,
        location: 'dawnlight',
        ...(cfg.noble ? { socialTier: 3, tags: ['noble'] } : {}),
      })
      const rel = ensureRelationship(state, rec)
      setAffinity(state, cfg.id, cfg.startAff)
      if (cfg.startBond === 'lover') {
        rel.romance = 'lover'
        state.flags[`camp:lover:${cfg.id}`] = true
      }
      const b = ensureBondState(state, cfg.id)!
      b.type = cfg.startBond
      b.solidity = 65
    }

    const positiveTags: Array<{ tag: BondMemoryTag; summary: string; affDelta: number }> = [
      { tag: 'chat', summary: '在晨光城街頭閒聊日常見聞', affDelta: 1 },
      { tag: 'trade', summary: '在集市完成一筆公平的物資交易與議價', affDelta: 1 },
      { tag: 'noble_favor', summary: '協助完成了委託與貴族引薦事務', affDelta: 2 },
      { tag: 'combat', summary: '在野外並肩作戰擊退魔物，互相掩護', affDelta: 2 },
      { tag: 'heart_talk', summary: '在營火旁促膝長談，收下精心準備的禮物並傾訴心事', affDelta: 3 },
      { tag: 'mentorship', summary: '切磋請教武藝與冒險心得', affDelta: 2 },
      { tag: 'household', summary: '在宅邸共進晚餐，照料日常起居', affDelta: 2 },
      { tag: 'rescue', summary: '在危急關頭挺身相救脫離險境', affDelta: 4 },
      { tag: 'romance', summary: '月下漫步互訴曖昧情愫，氣氛溫馨動人', affDelta: 3 },
    ]

    let interactionsExecuted = 0
    for (let step = 0; step < 1250; step++) {
      const cfg = initialConfigs[rng.int(0, initialConfigs.length - 1)]!
      const actSpec = positiveTags[rng.int(0, positiveTags.length - 1)]!
      const rel = state.relationships[cfg.id]!
      const bondBefore = ensureBondState(state, cfg.id)!
      const typeBefore = bondBefore.type
      const tierBefore = bondTierOf(typeBefore)

      expect(BOND_TYPE_META[typeBefore].tier).toBeGreaterThanOrEqual(0)

      const nextAff = Math.min(100, rel.affinity + rng.int(0, actSpec.affDelta))
      setAffinity(state, cfg.id, nextAff)

      const importance = (rng.int(1, 3) as 1 | 2 | 3)
      addMemory(
        state,
        {
          time: { day: state.time.day + Math.floor(step / 20), hour: (step % 12) + 8 },
          location: 'dawnlight',
          participants: ['pc', cfg.id],
          summary: actSpec.summary,
          importance,
          bondTag: actSpec.tag,
        },
        { allowBetrayal: false, targetNpcIds: [cfg.id] },
      )

      const bondAfter = ensureBondState(state, cfg.id)!
      const typeAfter = bondAfter.type
      const tierAfter = bondTierOf(typeAfter)

      // INVARIANT 1: Never downgrades tier on positive/neutral interactions
      expect(
        tierAfter,
        `Step ${step} (${cfg.id}, tag=${actSpec.tag}): downgraded from ${typeBefore} (T${tierBefore}) to ${typeAfter} (T${tierAfter})`,
      ).toBeGreaterThanOrEqual(tierBefore)

      // INVARIANT 2: Never laterally overwrites at the same tier (except lover -> spouse which requires ceremony)
      if (tierAfter === tierBefore && typeBefore !== typeAfter) {
        expect(`${typeBefore}->${typeAfter}`).toBe('lover->spouse')
      }

      // INVARIANT 3: Confidant (挚友) is NEVER overwritten into business (商队伙伴) or comrade (战友)
      if (typeBefore === 'confidant') {
        expect(typeAfter).not.toBe('business')
        expect(typeAfter).not.toBe('comrade')
        expect(typeAfter).not.toBe('benefactor')
      }

      interactionsExecuted++
    }

    expect(interactionsExecuted).toBe(1250)
  })

  it('enforces 5-tier monotonic guards in confirmRomanceBond, reconcileHostileBond, and initial ensureBondState derivation (BUG-SOC-01/02/03 fixed)', () => {
    const state = makeFreshDawnlightState(303)

    // --- Fix 1 (BUG-SOC-01): confirmRomanceBond(state, id, false) NEVER overwrites Tier 4 `kin` -> `lover` or downgrades `spouse` -> `lover` ---
    const kinNpc = registerNpc(state, {
      id: 'diag_kin_npc',
      name: '義姊卡蜜拉',
      kind: 'adventurer',
      race: 'human',
      gender: '女',
      class: 'paladin',
      level: 5,
      location: 'dawnlight',
    })
    ensureRelationship(state, kinNpc)
    setAffinity(state, kinNpc.id, 95)
    const kinBond = ensureBondState(state, kinNpc.id)!
    kinBond.type = 'kin'
    expect(canTransitionBond('kin', 'lover')).toBe(false)
    confirmRomanceBond(state, kinNpc.id, false)
    expect(state.relationships[kinNpc.id]!.bond!.type).toBe('kin')

    const spouseNpc = registerNpc(state, {
      id: 'diag_spouse_npc',
      name: '妻子艾琳',
      kind: 'adventurer',
      race: 'human',
      gender: '女',
      class: 'cleric',
      level: 5,
      location: 'dawnlight',
    })
    ensureRelationship(state, spouseNpc)
    setAffinity(state, spouseNpc.id, 100)
    confirmRomanceBond(state, spouseNpc.id, true)
    expect(state.relationships[spouseNpc.id]!.bond!.type).toBe('spouse')
    confirmRomanceBond(state, spouseNpc.id, false)
    expect(state.relationships[spouseNpc.id]!.bond!.type).toBe('spouse')
    expect(state.relationships[spouseNpc.id]!.bond!.pastBonds).not.toContain('spouse')

    // --- Fix 2 (BUG-SOC-02): reconcileHostileBond restores highest non-hostile pastBond whose affinity threshold is still met ---
    const formerConfidant = registerNpc(state, {
      id: 'diag_reconcile_npc',
      name: '舊摯友洛克',
      kind: 'adventurer',
      race: 'human',
      gender: '男',
      class: 'ranger',
      level: 6,
      location: 'dawnlight',
    })
    ensureRelationship(state, formerConfidant)
    setAffinity(state, formerConfidant.id, 75)
    const fcBond = ensureBondState(state, formerConfidant.id)!
    fcBond.type = 'rival'
    fcBond.pastBonds = ['confidant']
    reconcileHostileBond(state, formerConfidant.id, 'acquaintance', '誤會冰釋')
    expect(state.relationships[formerConfidant.id]!.bond!.type).toBe('confidant')

    // Low-affinity reconciliation does NOT restore confidant above threshold
    const lowAffFormer = registerNpc(state, {
      id: 'diag_reconcile_low_npc',
      name: '疏遠舊友馬爾',
      kind: 'adventurer',
      race: 'human',
      gender: '男',
      class: 'fighter',
      level: 4,
      location: 'dawnlight',
    })
    ensureRelationship(state, lowAffFormer)
    setAffinity(state, lowAffFormer.id, 5)
    const laBond = ensureBondState(state, lowAffFormer.id)!
    laBond.type = 'rival'
    laBond.pastBonds = ['confidant']
    reconcileHostileBond(state, lowAffFormer.id, 'acquaintance', '暫時休戰')
    expect(state.relationships[lowAffFormer.id]!.bond!.type).toBe('acquaintance')

    // --- Fix 3 (BUG-SOC-03): initial ensureBondState on legacy un-bonded high-affinity campReserve NPC derives Tier 3 confidant ---
    const legacyReserveConfidant = registerNpc(state, {
      id: 'diag_legacy_reserve_npc',
      name: '備戰摯友緹娜',
      kind: 'adventurer',
      race: 'human',
      gender: '女',
      class: 'wizard',
      level: 5,
      location: 'dawnlight',
    })
    ensureRelationship(state, legacyReserveConfidant)
    setAffinity(state, legacyReserveConfidant.id, 88)
    ;(state.campReserve ??= []).push(characterFor(state, legacyReserveConfidant))
    delete state.relationships[legacyReserveConfidant.id]!.bond
    const derivedBond = ensureBondState(state, legacyReserveConfidant.id)!
    expect(derivedBond.type).toBe('confidant')
    expect(bondTierOf(derivedBond.type)).toBe(3)
  })
})

// ============================================================================
// PILLAR 2: Commoner Recruitment (`邀請入隊`)
// ============================================================================
describe('Pillar 2: Commoner Recruitment (邀請入隊) & Full Lifecycle Survival', () => {
  it('checks eligibility across commoner archetypes, recruits an ordinary commoner, and survives combat + auto-turn + level-up + camp/inn rest + dismiss', () => {
    const state = makeFreshDawnlightState(404)
    const rosterIds = state.rosters?.dawnlight?.members ?? []
    const rosterRecords = rosterIds.map((id) => npcRecord(state, id)).filter((r): r is NpcRecord => !!r)

    let commoner = rosterRecords.find(
      (r) =>
        npcKind(r) === 'commoner'
        && !r.stationed
        && !r.facilityStaff
        && !r.keeper
        && !r.fixed
        && !r.tags?.includes('child')
        && !r.tags?.includes('noble')
        && !r.tags?.includes('royal'),
    )
    if (!commoner) {
      commoner = registerNpc(state, {
        id: 'gen_commoner_baker_1',
        name: '麵包師托姆',
        kind: 'commoner',
        race: 'human',
        gender: '男',
        class: 'noncombatant',
        level: 1,
        occupation: '麵包學徒',
        location: 'dawnlight',
      })
      ;(state.rosters ??= {}).dawnlight ??= { refreshed: state.time.day, members: [] }
      state.rosters.dawnlight.members.push(commoner.id)
    }

    // Position the commoner right next to the player so presentHere(state, commoner.id) is true
    const pPos = position(state)
    commoner.at = { area: currentArea(state).key, x: pPos.x, y: pPos.y, until: 1e9 }

    // Below min_affinity (0): directInvitePreview(state, npcId) shows eligible=true, canInvite=false
    ensureRelationship(state, commoner)
    setAffinity(state, commoner.id, -5)
    const lowAffPreview = directInvitePreview(state, commoner.id)
    expect(lowAffPreview.eligible).toBe(true)
    expect(lowAffPreview.canInvite).toBe(false)
    expect(lowAffPreview.isCommoner).toBe(true)

    // Raise affinity to >= 30
    setAffinity(state, commoner.id, 45)
    const readyPreview = directInvitePreview(state, commoner.id)
    expect(readyPreview.eligible).toBe(true)
    expect(readyPreview.canInvite).toBe(true)
    expect(inviteRefusal(state, commoner.id)).toBeUndefined()
    expect(() => validateInvite(state, commoner!.id)).not.toThrow()

    // Execute recruitment via formal `invite` action (`prepareAction` + `resolveAction`)
    prepareAction(state, { kind: 'invite', target: commoner.id, text: '一起同行冒險吧！' })
    state.pendingAction!.natural = 20
    const inviteReport = resolveAction(state, null)
    expect(inviteReport.outcome.result).toMatch(/success|critical/)

    const recruited = state.party.find((m) => m.id === commoner!.id)
    expect(recruited).toBeDefined()

    // Verify stats, class, HP, AP, equipment slots, and portrait hooks
    expect(recruited!.class).toBe('noncombatant')
    expect(isNoncombatant(recruited!)).toBe(true)
    expect(recruited!.level).toBeGreaterThanOrEqual(1)
    expect(recruited!.hp).toBeGreaterThan(0)
    expect(recruited!.maxHp).toBeGreaterThan(0)
    expect(apMaxFor(recruited!.level, recruited!.attrs)).toBeGreaterThanOrEqual(3)
    expect(recruited!.gear).toBeDefined()
    expect(typeof recruited!.gear).toBe('object')

    // Portrait resolution must not crash even though portraitPoolManifest has no `noncombatant` pool
    const pSubj = portraitSubject(state, recruited!.id)
    expect(pSubj).not.toBeNull()
    expect(pSubj?.name).toBe(recruited!.name)
    expect(() => resolvePoolPortrait(state, recruited!.id)).not.toThrow()

    // 1) Survives entering combat + auto-combat turns + victory finishCombat
    const combat = startCombat(state, [['giant_rat', 1]])
    expect(combat.combatants.some((c) => c.id === recruited!.id)).toBe(false)
    expect(combat.combatants.some((c) => c.id === 'pc')).toBe(true)

    for (let turnGuard = 0; state.combat && state.combat.status === 'ongoing' && turnGuard < 40; turnGuard++) {
      act(state, { type: 'auto_turn' })
    }
    if (state.combat && state.combat.status === 'ongoing') {
      for (const foe of state.combat.combatants.filter((c) => c.side === 'enemy')) foe.hp = 0
      state.combat.status = 'victory'
    }
    const combatReport = finishCombat(state)
    expect(combatReport.kind).toBe('combat')
    expect(state.party.some((m) => m.id === recruited!.id)).toBe(true)

    // 2) Survives defeat bystander rescue roll in finishCombat without null-pointer crash
    startCombat(state, [['goblin', 1]])
    act(state, { type: 'surrender', willing: true })
    expect(state.combat?.status).toBe('defeat')
    expect(() => finishCombat(state)).not.toThrow()
    player(state).hp = player(state).maxHp

    // 3) Survives level-up (`gainXp`)
    const lvlBefore = recruited!.level
    const maxHpBefore = recruited!.maxHp
    const gainedLevels = gainXp(recruited!, 1200)
    expect(gainedLevels).toBeGreaterThanOrEqual(1)
    expect(recruited!.level).toBeGreaterThan(lvlBefore)
    expect(recruited!.maxHp).toBeGreaterThanOrEqual(maxHpBefore)
    expect(recruited!.hp).toBeGreaterThan(0)

    // 4) Survives short rest, inn long rest, and camp reserve wake settlement
    recruited!.hp = Math.max(1, recruited!.maxHp - 3)
    expect(() => shortRest(state)).not.toThrow()
    standOn(state, 'inn')
    expect(() => longRest(state, 'inn')).not.toThrow()
    expect(recruited!.hp).toBe(recruited!.maxHp)

    const bakerForCamp = registerNpc(state, {
      id: 'gen_camp_cook_1',
      name: '廚娘瑪莎',
      kind: 'commoner',
      race: 'human',
      gender: '女',
      class: 'noncombatant',
      level: 1,
      occupation: '麵包師',
      location: 'dawnlight',
    })
    ensureRelationship(state, bakerForCamp)
    setAffinity(state, bakerForCamp.id, 40)
    const campPreview = previewCampCommonerRecruit(state, bakerForCamp)
    expect(campPreview.allowed).toBe(true)
    const campRecruitRes = recruitCommonerToCamp(state, bakerForCamp)
    expect(campRecruitRes.ok).toBe(true)
    expect(() => settleCampReserveOnWake(state)).not.toThrow()

    // 5) Survives dismissing from party (`dismiss`) cleanly without null-pointer crash
    const dismissReport = dismiss(state, recruited!.id)
    expect(['action', 'social']).toContain(dismissReport.kind)
    expect(state.party.some((m) => m.id === recruited!.id)).toBe(false)
    const restoredRec = npcRecord(state, recruited!.id)
    expect(restoredRec).toBeDefined()
    expect(npcKind(restoredRec!)).toBe('commoner')
  })

  it('enforces BUG-REC-01 (stationed resident shopkeepers & children blocked by inviteRefusal/validateInvite) and BUG-REC-02 (noncombatant commoners never enter combat)', () => {
    const state = makeFreshDawnlightState(405)
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)
    standOn(state, 'shop')
    const pPos = position(state)
    const areaKey = currentArea(state).key

    // --- Fix BUG-REC-01: Resident shopkeeper assigned by prebuildTradeStaff is consistently blocked by directInvitePreview, inviteRefusal, invitable, and validateInvite ---
    const shop = shopState(state, 'general')
    const shopKeeper = npcRecord(state, shop.keeper)!
    shopKeeper.at = { area: areaKey, x: pPos.x, y: pPos.y, until: 1e9 }
    expect(shopKeeper.stationed).toBe(true)
    ensureRelationship(state, shopKeeper)
    setAffinity(state, shopKeeper.id, 50)
    expect(directInvitePreview(state, shopKeeper.id).eligible).toBe(false)
    expect(inviteRefusal(state, shopKeeper.id)).toMatch(/顧店/)
    expect(invitable(state).some((r) => r.id === shopKeeper.id)).toBe(false)
    expect(() => validateInvite(state, shopKeeper.id)).toThrow(/顧店/)

    // Child commoner check (placed right next to player)
    const childNpc = registerNpc(state, {
      id: 'gen_child_test',
      name: '小豆子',
      kind: 'commoner',
      race: 'human',
      gender: '男',
      class: 'noncombatant',
      level: 1,
      tags: ['child'],
      location: 'dawnlight',
    })
    childNpc.at = { area: areaKey, x: pPos.x, y: pPos.y, until: 1e9 }
    state.rosters!.dawnlight!.members.push(childNpc.id)
    ensureRelationship(state, childNpc)
    setAffinity(state, childNpc.id, 50)
    expect(directInvitePreview(state, childNpc.id).eligible).toBe(false)
    expect(inviteRefusal(state, childNpc.id)).toMatch(/年紀還小/)
    expect(invitable(state).some((r) => r.id === childNpc.id)).toBe(false)
    expect(() => validateInvite(state, childNpc.id)).toThrow(/年紀還小/)

    // --- Fix BUG-REC-02: Noncombatant commoner swapped from campReserve into party is STILL safely excluded from combat ---
    for (let i = 1; i <= 3; i++) {
      const adv = registerNpc(state, {
        id: `adv_fill_${i}`,
        name: `冒險者${i}號`,
        kind: 'adventurer',
        race: 'human',
        gender: '男',
        class: 'fighter',
        level: 3,
        location: 'dawnlight',
      })
      joinParty(state, adv, 'voluntary')
    }
    expect(state.party).toHaveLength(4)

    const debateCommoner = registerNpc(state, {
      id: 'gen_debate_commoner',
      name: '村夫阿木',
      kind: 'commoner',
      race: 'human',
      gender: '男',
      class: 'noncombatant',
      level: 1,
      occupation: '農夫',
      location: 'dawnlight',
    })
    const placed = joinPartyOrReserve(state, debateCommoner, 'voluntary')
    expect(placed.placedIn).toBe('reserve')
    expect(placed.member.class).toBe('noncombatant')
    expect(isNoncombatant(placed.member)).toBe(true)

    state.campSession = {
      active: true,
      location: 'dawnlight',
      source: 'camp',
      cookedCount: 0,
      talkedNpcIds: [],
    } as unknown as GameState['campSession']
    const swapRes = swapCombatAndReserve(state, 'adv_fill_1', debateCommoner.id)
    expect(typeof moveReserveMemberToCombat).toBe('function')
    if (swapRes.ok) {
      // Even when accompanying in state.party, noncombatant commoners MUST be filtered out of active combat
      const combat = startCombat(state, [['giant_rat', 1]])
      expect(combat.combatants.some((c) => c.id === debateCommoner.id)).toBe(false)
      expect(combat.combatants.some((c) => c.id === 'pc')).toBe(true)
      delete state.combat
    } else {
      expect(state.party.some((m) => m.id === debateCommoner.id)).toBe(false)
    }
  })
})

// ============================================================================
// PILLAR 3: Unified Human Faction Reputation (`人类诸国联邦` / `human_alliance`)
// ============================================================================
describe('Pillar 3: Unified Human Faction Reputation (人类诸国联邦 / human_alliance)', () => {
  it('verifies legacy split human reputations/wanted/nobility migrate cleanly into human_alliance and round-trip through saveCodec', async () => {
    const state = makeFreshDawnlightState(505)

    state.reputation = {
      rhine_empire: 25,
      dawn_kingdom: 30,
      aude_federation: 15,
      holy_ring: -10,
      silvermoon: 20,
    }
    state.wanted = {
      rhine_empire: { day: 4 },
      dawn_kingdom: { day: 2 },
    }
    state.nobility = {
      byFaction: {
        rhine_empire: { rank: 'knight', knightedDay: 3 } as never,
        dawn_kingdom: { rank: 'baron', knightedDay: 5 } as never,
      },
      endorsements: {
        'rhine_empire:npc_1': {
          npcId: 'npc_1',
          npcName: '貴族甲',
          factionId: 'rhine_empire',
          sponsorTier: 3,
          sponsorTitle: '子爵',
          day: 2,
          source: 'commission',
        } as never,
        'dawn_kingdom:npc_2': {
          npcId: 'npc_2',
          npcName: '貴族乙',
          factionId: 'dawn_kingdom',
          sponsorTier: 4,
          sponsorTitle: '伯爵',
          day: 3,
          source: 'debate',
        } as never,
      },
      stipendLastClaimDay: {},
      banquetLastDay: {},
    } as unknown as GameState['nobility']

    const rawJson = JSON.stringify({ version: 1, savedAt: Date.now(), state })
    const encoded = await encodeCompactSave(rawJson)
    expect(encoded.code.startsWith(COMPACT_SAVE_PREFIX) || encoded.code.startsWith('{')).toBe(true)
    const decodedJson = await decodeCompactSave(encoded.code)
    const parsed = parseSaveFile(decodedJson)
    migrate(parsed.state)

    for (const subId of HUMAN_SUB_FACTION_IDS) {
      expect(parsed.state.reputation[subId]).toBeUndefined()
      expect(parsed.state.wanted?.[subId]).toBeUndefined()
      expect(parsed.state.nobility?.byFaction?.[subId]).toBeUndefined()
    }
    expect(parsed.state.reputation.human_alliance).toBe(60)
    expect(parsed.state.reputation.silvermoon).toBe(20)
    expect(reputationOf(parsed.state, 'dawn_kingdom')).toBe(60)
    expect(reputationOf(parsed.state, 'rhine_empire')).toBe(60)
    expect(reputationOf(parsed.state, 'aude_federation')).toBe(60)
    expect(reputationOf(parsed.state, 'holy_ring')).toBe(60)

    expect(parsed.state.wanted?.human_alliance?.day).toBe(2)
    expect(parsed.state.nobility?.byFaction?.human_alliance?.rank).toBe('baron')
    const endorsementEntries = Object.entries(parsed.state.nobility?.endorsements ?? {})
    expect(endorsementEntries.length).toBe(2)
    expect(endorsementEntries.every(([k, e]) => k.startsWith('human_alliance:') && e.factionId === 'human_alliance')).toBe(true)

    // Verify commitReport canonicalizes incoming split human faction deltas (capped by baron rank cap = 110)
    const repReport: Report = {
      schema_version: '0.1',
      report_id: newReportId(parsed.state),
      kind: 'event',
      time: { start: { ...parsed.state.time }, end: { ...parsed.state.time } },
      location: { at: 'dawnlight' },
      party: [],
      outcome: { result: 'success', summary: '聖環教區賑災' },
      changes: {
        reputation: [
          { faction: 'holy_ring', delta: 5 },
          { faction: 'dawn_kingdom', delta: 3 },
        ],
      },
    }
    commitReport(parsed.state, repReport)
    expect(parsed.state.reputation.holy_ring).toBeUndefined()
    expect(parsed.state.reputation.dawn_kingdom).toBeUndefined()
    expect(parsed.state.reputation.human_alliance).toBe(68)

    const boardIds = listReputationFactions().map((f) => f.id)
    expect(boardIds).toContain('human_alliance')
    for (const subId of HUMAN_SUB_FACTION_IDS) {
      expect(boardIds).not.toContain(subId)
    }
  })

  it('verifies BUG-FAC-01 (debateAi.ts reads canonical human_alliance reputation) and BUG-FAC-02 (unified human_alliance perks in perk_sources.json)', () => {
    const state = makeFreshDawnlightState(506)
    state.reputation.human_alliance = 85

    const dawnlightLoc = locationById('dawnlight')
    expect(dawnlightLoc.faction).toBe('dawn_kingdom')
    expect(canonicalReputationFaction(dawnlightLoc.faction)).toBe('human_alliance')
    expect(reputationOf(state, dawnlightLoc.faction)).toBe(85)

    // --- Fix BUG-FAC-01: buildDebateOpeningPrompt reads canonical reputationOf(state, loc.faction) -> 85! ---
    const npc = registerNpc(state, {
      id: 'debate_rep_probe_npc',
      name: '晨光城學者',
      kind: 'commoner',
      race: 'human',
      gender: '男',
      class: 'noncombatant',
      level: 1,
      location: 'dawnlight',
    })
    const prompt = buildDebateOpeningPrompt(state, npc, '打聽城中近況')
    const parsedUser = JSON.parse(prompt.user) as { 玩家?: { 當地聲望?: number } }
    expect(parsedUser.玩家?.當地聲望).toBe(85)

    // --- Fix BUG-FAC-02: perk_sources.json unifies human perks under human_alliance with zero unreachable split sub-faction entries ---
    expect(perkSourceRules.faction_perks.human_alliance).toBeDefined()
    for (const subId of HUMAN_SUB_FACTION_IDS) {
      expect(perkSourceRules.faction_perks[subId]).toBeUndefined()
    }
    const notes = checkFactionReputationPerks(state, 'dawn_kingdom')
    expect(notes.length).toBeGreaterThanOrEqual(2)
    expect(hasPerk(player(state), 'diplomat')).toBe(true)
    expect(hasPerk(player(state), 'faction_human_alliance_honored')).toBe(true)
  })
})

// ============================================================================
// PILLAR 4: World Map Travel Performance & Popup Event Probability
// ============================================================================
describe('Pillar 4: World Map Travel Performance & Popup Event Probability', () => {
  it('simulates 200 multi-day trips across world routes, measuring popup frequency & execution speed', () => {
    const settlementIds = new Set(
      geography.locations.filter((l) => l.type !== 'dungeon').map((l) => l.id),
    )
    const routePairs: Array<[string, string]> = []
    for (const r of geography.routes) {
      if (settlementIds.has(r.a) && settlementIds.has(r.b) && r.days && (r.days[1] ?? r.days[0] ?? 1) >= 2) {
        routePairs.push([r.a, r.b])
        routePairs.push([r.b, r.a])
      }
    }
    expect(routePairs.length).toBeGreaterThan(10)

    expect(DAILY_ROAD_EVENT_CHANCE).toBeLessThanOrEqual(0.08)
    expect(MAX_REGULAR_ROAD_POPUPS).toBeLessThanOrEqual(3)
    expect(MIN_ROAD_POPUP_CELL_GAP).toBeGreaterThanOrEqual(2)
    expect(MAX_WORLD_NPC_MEETINGS_PER_TRIP).toBe(1)

    const t0 = performance.now()
    let completedTrips = 0
    let totalCellsStepped = 0
    let totalPopups = 0
    let totalRegularEventPopups = 0
    let totalCombatPopups = 0
    let totalNpcPopups = 0
    let maxPopupsInSingleTrip = 0

    const state = makeFreshDawnlightState(7700)
    state.money_cc = 500_000
    state.inventory.push({ name: '乾糧', qty: 2000 })
    player(state).level = 10

    for (let tripIdx = 0; tripIdx < 200; tripIdx++) {
      const [fromId, toId] = routePairs[tripIdx % routePairs.length]!
      state.location = fromId
      delete state.road
      delete state.roadEvent
      delete state.side
      delete state.combat
      enterLocation(state)

      try {
        startJourney(state, toId)
      } catch {
        state.location = 'dawnlight'
        enterLocation(state)
        startJourney(state, 'rivervale')
      }

      expect(state.road).toBeDefined()
      let tripPopups = 0
      let stepSafety = 0

      while (state.road && stepSafety < 120) {
        stepSafety++
        if (state.combat) {
          delete state.combat
        }
        if (state.side) {
          leaveSide(state)
        }
        if (state.roadEvent) {
          const tpl = travelEventsJson.templates.find((t) => t.id === state.roadEvent!.template)
          const validOptIdx = (tpl?.options ?? []).findIndex((o) => !optionBlocked(state, o as RoadOption))
          if (validOptIdx >= 0) {
            answerRoadEvent(state, validOptIdx)
          } else {
            delete state.roadEvent
          }
          continue
        }

        const peek = peekNextRoadEncounter(state)
        if (peek) {
          tripPopups++
          totalPopups++
          if (peek.category === 'combat') totalCombatPopups++
          else if (peek.category === 'npc') totalNpcPopups++
          else totalRegularEventPopups++

          totalCellsStepped++
          if (peek.category === 'event' || peek.category === 'advanced') {
            engageRoadEncounter(state)
            if (state.combat) delete state.combat
            if (state.side) leaveSide(state)
          } else {
            bypassRoadEncounter(state)
          }
          continue
        }

        totalCellsStepped++
        roadMove(state, 1, 0)
      }

      maxPopupsInSingleTrip = Math.max(maxPopupsInSingleTrip, tripPopups)
      completedTrips++
    }

    const elapsedMs = performance.now() - t0
    const avgPopupsPerTrip = totalPopups / completedTrips
    const popupPerStepRate = totalPopups / Math.max(1, totalCellsStepped)

    expect(completedTrips).toBe(200)
    expect(elapsedMs).toBeLessThan(35_000)
    expect(popupPerStepRate).toBeLessThan(0.30)
    expect(avgPopupsPerTrip).toBeLessThan(2.5)
    expect(totalRegularEventPopups / completedTrips).toBeLessThanOrEqual(MAX_REGULAR_ROAD_POPUPS)
    expect(totalCombatPopups + totalNpcPopups + totalRegularEventPopups).toBe(totalPopups)
  })

  it('exhaustively executes EVERY road choice & check template in travel_events.json without unhandled error', () => {
    const roadTemplates = travelEventsJson.templates.filter((t) => (t.scope ?? 'road') === 'road')
    expect(roadTemplates.length).toBeGreaterThan(15)

    let choicesTested = 0
    let checksTested = 0

    for (const tpl of roadTemplates) {
      if (tpl.kind === 'choice') {
        const opts = (tpl.options ?? []) as RoadOption[]
        expect(opts.length, `Choice template ${tpl.id} has no options`).toBeGreaterThan(0)
        for (let optIdx = 0; optIdx < opts.length; optIdx++) {
          const s = makeFreshDawnlightState(8000 + choicesTested)
          s.money_cc = 5000
          s.inventory.push({ name: '乾糧', qty: 20 }, { name: '治療藥水', qty: 10 }, { name: '火把', qty: 5 })
          startJourney(s, 'rivervale')
          s.roadEvent = { x: 1, template: tpl.id }

          const blockedReason = optionBlocked(s, opts[optIdx]!)
          if (blockedReason) {
            expect(() => answerRoadEvent(s, optIdx)).toThrow('這個選項現在不能選')
          } else {
            expect(() => answerRoadEvent(s, optIdx), `Road choice ${tpl.id} option #${optIdx} threw`).not.toThrow()
          }
          if (s.combat) delete s.combat
          choicesTested++
        }
      } else if (tpl.kind === 'check') {
        for (const forcedRoll of [1, 20]) {
          const s = makeFreshDawnlightState(9000 + checksTested * 13 + forcedRoll)
          s.money_cc = 5000
          s.inventory.push({ name: '乾糧', qty: 20 })
          startJourney(s, 'rivervale')
          const roadArea = s.areas!.road!
          roadArea.cells[1] = {
            kind: 'event',
            road: roadArea.cells[1]!.road ?? { leg: 0, hours: 24 },
            event: {
              tier: (tpl.tier as 'normal' | 'advanced') ?? 'normal',
              template: tpl.id,
              roll: forcedRoll,
            },
          }
          expect(() => roadMove(s, 1, 0), `Road check ${tpl.id} (roll=${forcedRoll}) threw`).not.toThrow()
          if (s.roadEvent) {
            const followOpts = (tpl.options ?? []) as RoadOption[]
            for (let optIdx = 0; optIdx < followOpts.length; optIdx++) {
              s.roadEvent = { x: 1, template: tpl.id }
              if (!optionBlocked(s, followOpts[optIdx]!)) {
                expect(() => answerRoadEvent(s, optIdx), `Advanced follow-up ${tpl.id} opt #${optIdx} threw`).not.toThrow()
              }
              if (s.combat) delete s.combat
              if (s.side) leaveSide(s)
            }
          }
          if (s.combat) delete s.combat
          checksTested++
        }
      }
    }

    expect(choicesTested).toBeGreaterThan(15)
    expect(checksTested).toBeGreaterThan(15)
  })
})

// ============================================================================
// PILLAR 5: Adventure Log Image Favoriting & AI Prompt Preview Hook
// ============================================================================
describe('Pillar 5: Adventure Log Image Favoriting & AI Prompt Preview Hook', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined' && typeof localStorage.clear === 'function') {
      localStorage.clear()
    }
    mockAiReplies = []
    capturedImageRequests = []
    imageRenderCounter = 0
    vi.mocked(renderImage).mockClear()
  })

  it('persists favorited adventure log images (@fav:) & CG across archiveOldReports, original @scene: deletion, and full save/load roundtrip', async () => {
    setActivePinia(createPinia())
    const settings = useSettings()
    settings.sources[0]!.configs.anthropic = { apiKey: 'test-key', model: 'claude-opus-5-5' }
    const image = useImageSettings()
    image.service = 'novelai'
    image.configs.novelai.apiKey = 'nai-key'
    const game = useGame()
    game.start('林恩', 'human', 'fighter')

    const scenes = useScenes()
    const portraits = usePortraits()

    const favReport: Report = {
      schema_version: '0.1',
      report_id: 'r-qa-fav-heroic-1',
      kind: 'event',
      time: { start: { ...game.state!.time }, end: { ...game.state!.time } },
      location: { at: 'dawnlight', scene: '晨光大聖堂' },
      party: [],
      outcome: { result: 'success', summary: '在晨光大聖堂見證聖火儀式' },
      changes: {},
      cg: [{ src: 'cg/cathedral_dawn.webp', caption: '聖堂晨曦' }],
    }
    game.state!.reports.push(favReport)
    game.narrations[favReport.report_id] = {
      text: '晨曦穿過彩繪玻璃灑落祭壇。\n\n林恩在燭火前許下誓言。',
      status: 'done',
    }

    mockAiReplies.push(JSON.stringify({
      images: [{ after: 2, rating: 'general', scene: 'stained glass cathedral altar', characters: [] }],
    }))
    await scenes.generate(game.state!, favReport)
    const baseKey = sceneKey(game.state!, favReport.report_id)
    const generatedSceneKeys = scenes.keysOf(baseKey)
    expect(generatedSceneKeys).toHaveLength(1)

    expect(game.toggleFavoriteLog(favReport)).toBe(true)
    await flushAsync()

    expect(game.favoriteLogs).toHaveLength(1)
    const favEntry = game.favoriteLogs[0]!
    expect(favEntry.images).toHaveLength(1)
    expect(favEntry.images![0]!.key).toBe(`@fav:${favReport.report_id}#0`)
    expect(favEntry.cg).toEqual([{ src: 'cg/cathedral_dawn.webp', caption: '聖堂晨曦' }])

    for (let i = 0; i < 160; i++) {
      game.state!.reports.push({
        schema_version: '0.1',
        report_id: `r-filler-${i}`,
        kind: 'action',
        time: { start: { day: 2 + Math.floor(i / 10), hour: 10 }, end: { day: 2 + Math.floor(i / 10), hour: 11 } },
        location: { at: 'dawnlight' },
        party: [],
        outcome: { result: 'success', summary: `日常巡邏紀錄 #${i}` },
        changes: {},
      })
    }
    const archivedCount = archiveOldReports(game.state!, 80, game.narrations, game.usage)
    expect(archivedCount).toBeGreaterThan(0)
    expect(game.state!.reports.some((r) => r.report_id === favReport.report_id)).toBe(false)
    expect(game.state!.logArchive?.some((a) => a.id === favReport.report_id)).toBe(true)

    await scenes.remove(generatedSceneKeys[0]!)
    expect(scenes.keysOf(baseKey)).toHaveLength(0)

    const seed = game.state!.seed
    const exportedPortraits = await portraits.exportFor(seed)
    expect(exportedPortraits[`@fav:${favReport.report_id}#0`]).toBeDefined()

    const savePayload = JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      state: JSON.parse(JSON.stringify(game.state!)),
      portraits: exportedPortraits,
    })
    const compact = await encodeCompactSave(savePayload)
    const restoredRaw = await decodeCompactSave(compact.code)
    const restoredSave = parseSaveFile(restoredRaw)
    migrate(restoredSave.state)

    expect(restoredSave.state.favoriteLogs).toHaveLength(1)
    expect(restoredSave.state.favoriteLogs![0]!.story).toContain('晨曦穿過彩繪玻璃')
    expect(restoredSave.state.favoriteLogs![0]!.images?.[0]?.key).toBe(`@fav:${favReport.report_id}#0`)
    expect(restoredSave.state.favoriteLogs![0]!.cg).toEqual([{ src: 'cg/cathedral_dawn.webp', caption: '聖堂晨曦' }])
    expect(restoredSave.portraits?.[`@fav:${favReport.report_id}#0`]).toBeDefined()

    await portraits.importFor(99999, restoredSave.portraits!)
    const importedBlobRec = await idbGet<{ blob: Blob }>(`99999:@fav:${favReport.report_id}#0`)
    expect(importedBlobRec?.blob).toBeDefined()
    expect(await importedBlobRec!.blob.text()).toBe('mock-image-payload-1')
  })

  it('supports AI prompt preview, custom editing, and cancellation before calling image API across scenes and portraits', async () => {
    setActivePinia(createPinia())
    const settings = useSettings()
    settings.sources[0]!.configs.anthropic = { apiKey: 'test-key', model: 'claude-opus-5-5' }
    const image = useImageSettings()
    image.service = 'novelai'
    image.configs.novelai.apiKey = 'nai-key'
    image.configs.novelai.negative = 'default bad quality'
    image.preprocess.novelai = ''
    expect(image.confirmPromptBeforeGenerate).toBe(true)

    const game = useGame()
    game.start('林恩', 'human', 'fighter')
    const scenes = useScenes()
    const portraits = usePortraits()

    const report: Report = {
      schema_version: '0.1',
      report_id: 'r-prompt-preview-1',
      kind: 'event',
      time: { start: { ...game.state!.time }, end: { ...game.state!.time } },
      location: { at: 'dawnlight' },
      party: [],
      outcome: { result: 'success', summary: '廣場噴泉邂逅' },
      changes: {},
    }
    game.state!.reports.push(report)
    game.narrations[report.report_id] = { text: '噴泉水花在陽光下閃爍。', status: 'done' }

    mockAiReplies.push(JSON.stringify({
      images: [{ after: 1, rating: 'general', scene: 'fountain plaza', characters: [] }],
    }))
    const cancelTask = scenes.generate(game.state!, report, { confirmPrompt: true })
    await flushAsync()
    expect(image.pendingPromptReview).not.toBeNull()
    image.cancelPromptReview()
    await cancelTask
    expect(image.pendingPromptReview).toBeNull()
    expect(capturedImageRequests).toHaveLength(0)

    mockAiReplies.push(JSON.stringify({
      images: [{ after: 1, rating: 'general', scene: 'fountain plaza', characters: [] }],
    }))
    const editTask = scenes.generate(game.state!, report, { confirmPrompt: true })
    await flushAsync()
    expect(image.pendingPromptReview).not.toBeNull()
    image.confirmPromptReview({
      items: [
        {
          id: 'seg-0',
          prompt: 'masterpiece, custom edited fountain plaza at sunset, dramatic rim lighting',
          negative: 'custom negative watermark, ugly',
        },
      ],
    })
    await editTask
    expect(capturedImageRequests).toHaveLength(1)
    expect(capturedImageRequests[0]!.prompt).toBe('masterpiece, custom edited fountain plaza at sunset, dramatic rim lighting')
    expect(capturedImageRequests[0]!.negative).toBe('custom negative watermark, ugly')

    const pcId = game.state!.party[0]!.id
    const pKey = portraitKey(game.state!, pcId)
    const portraitTask = portraits.generate(game.state!, pcId, { confirmPrompt: true })
    await flushAsync()
    expect(image.pendingPromptReview).not.toBeNull()
    image.confirmPromptReview({
      items: [
        {
          id: pKey,
          prompt: 'edited silver armor knight portrait, crisp anime cel shading',
          negative: 'blurry face',
        },
      ],
    })
    await portraitTask
    expect(capturedImageRequests).toHaveLength(2)
    expect(capturedImageRequests[1]!.prompt).toBe('edited silver armor knight portrait, crisp anime cel shading')
    expect(capturedImageRequests[1]!.negative).toBe('blurry face')
  })
})

// ============================================================================
// PILLAR 6: SaveCodec Fuzzing & ALL Real Save Files
// ============================================================================
describe('Pillar 6: SaveCodec Fuzzing & All Real Save Files Migration + 5-Tick Simulation', () => {
  it('fuzzes saveCodec multi-part splitting, out-of-order reassembly, chat noise stripping, and corrupted payload rejection', async () => {
    const state = makeFreshDawnlightState(707)
    const raw = JSON.stringify({ version: 1, savedAt: Date.now(), state })
    const encoded = await encodeCompactSave(raw, 400)

    const parts = splitSaveCode(encoded.code, 400)
    expect(parts.length).toBeGreaterThan(2)

    const shuffledWithNoise = [...parts]
      .reverse()
      .map((part, idx) => `[聊天複製記錄 #${idx + 1}]\n  ${part}  \n---`)
      .join('\n\n')

    const collected = collectSaveParts(shuffledWithNoise)
    expect(collected.kind).toBe('complete')
    expect(collected.assembled).toBe(encoded.code)
    const decoded = await decodeCompactSave(shuffledWithNoise)
    expect(JSON.parse(decoded).state.seed).toBe(707)

    // Missing middle part returns partial status and decodeCompactSave rejects cleanly
    const missingMiddle = parts.filter((_, idx) => idx !== 1).join('\n')
    const partialStatus = collectSaveParts(missingMiddle)
    expect(partialStatus.kind).toBe('partial')
    expect(partialStatus.missing).toContain(2)
    await expect(decodeCompactSave(missingMiddle)).rejects.toThrow(/分片備份不完整/)

    // Corrupted base64 / truncated gzip / invalid JSON payloads reject cleanly
    const badInputs = [
      '',
      '   ',
      'ELONDIA1:!!!not-base64!!!',
      'ELONDIA1:AAAA',
      encoded.code.slice(0, Math.floor(encoded.code.length / 2)),
      '{"not_a_save": true}',
    ]
    for (const bad of badInputs) {
      await expect(async () => {
        const text = await decodeCompactSave(bad)
        parseSaveFile(text)
      }).rejects.toThrow()
    }
  })

  it('loads ALL real save JSON files from Desktop root & public/, migrates, advances 5 ticks, queries menus, and re-serializes cleanly', async () => {
    const desktopRoot = path.resolve(process.cwd(), '..')
    const publicDir = path.resolve(process.cwd(), 'public')

    const candidateFiles: Array<{ label: string; fullPath: string }> = []

    if (fs.existsSync(desktopRoot)) {
      for (const name of fs.readdirSync(desktopRoot)) {
        if (!name.endsWith('.json')) continue
        if (name === 'vk_swiftshader_icd.json') continue
        candidateFiles.push({
          label: `desktop/${name}`,
          fullPath: path.join(desktopRoot, name),
        })
      }
    }

    if (fs.existsSync(publicDir)) {
      for (const name of fs.readdirSync(publicDir)) {
        if (!name.endsWith('.json')) continue
        candidateFiles.push({
          label: `public/${name}`,
          fullPath: path.join(publicDir, name),
        })
      }
    }

    expect(candidateFiles.length).toBeGreaterThanOrEqual(30)

    const vkPath = path.join(desktopRoot, 'vk_swiftshader_icd.json')
    if (fs.existsSync(vkPath)) {
      expect(() => parseSaveFile(fs.readFileSync(vkPath, 'utf8'))).toThrow()
    }

    let loadedSavesCount = 0
    for (const file of candidateFiles) {
      const rawText = fs.readFileSync(file.fullPath, 'utf8')
      const save = parseSaveFile(rawText)
      const s = save.state

      // 1) Run full game.load migration & initialization sequence
      expect(() => {
        migrate(s)
        for (const m of s.party) syncGear(m)
        if (!s.road && !s.combat) {
          const loc = geography.locations.find((l) => l.id === s.location)
          if (loc && loc.type !== 'dungeon') {
            ensureRoster(s, s.location)
          }
          refreshRosters(s)
          syncWorldNpcMovement(s)
        }
        ensureAllBondStates(s)
        syncCampLogMilestones(s)
      }, `Migration/init crashed on ${file.label}`).not.toThrow()

      // Verify unified human faction invariant post-migration
      for (const subId of HUMAN_SUB_FACTION_IDS) {
        expect(s.reputation[subId], `${file.label} still has split reputation.${subId}`).toBeUndefined()
      }

      // 2) Query menus/panels (Bond Star Map, Faction Board, Nobility Promotion, Tavern/Shop if in town)
      expect(() => {
        const graph = buildBondGraphData(s)
        expect(graph.nodes.length).toBeGreaterThanOrEqual(0)
        const board = listReputationFactions()
        expect(board.length).toBeGreaterThan(0)
        checkNobilityPromotion(s, 'human_alliance')
        formatNobilityPromptContext(s)
        const loc = geography.locations.find((l) => l.id === s.location)
        if (loc && loc.type !== 'dungeon' && !s.road && !s.combat) {
          if (loc.facilities?.includes('tavern')) tavernCandidates(s)
          if (loc.facilities?.includes('general')) {
            prebuildTradeStaff(s)
            shopState(s, 'general')
          }
        }
      }, `Menu/panel query crashed on ${file.label}`).not.toThrow()

      // 3) Advance 5 game ticks
      expect(() => {
        for (let tick = 0; tick < 5; tick++) {
          advanceTime(s, 1)
        }
      }, `Advancing 5 ticks crashed on ${file.label}`).not.toThrow()

      // 4) Re-serialize & deserialize + compact saveCodec round-trip
      const wrappedSave = JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        state: s,
      })
      const reloaded = parseSaveFile(wrappedSave)
      expect(reloaded.state.party.length).toBeGreaterThanOrEqual(1)

      if (wrappedSave.length <= 2_600_000) {
        const compact = await encodeCompactSave(wrappedSave)
        const unpacked = await decodeCompactSave(compact.code)
        const reparsed = parseSaveFile(unpacked)
        expect(reparsed.state.location).toBe(s.location)
      }

      loadedSavesCount++
    }

    expect(loadedSavesCount).toBe(candidateFiles.length)
  }, 120_000)
})

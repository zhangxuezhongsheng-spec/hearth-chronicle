// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SubClassPanel from '@/components/SubClassPanel.vue'
import LevelUpPanel from '@/components/events/LevelUpPanel.vue'
import EventCenter from '@/components/events/EventCenter.vue'
import { eventDialogOpen } from '@/components/events/eventQueue'
import PlacePanel from '@/components/PlacePanel.vue'
import MentorSkillPanel from '@/components/MentorSkillPanel.vue'
import CharacterDialog from '@/components/party/CharacterDialog.vue'
import PartyCards from '@/components/party/PartyCards.vue'
import TabletopHeroCard from '@/components/tabletop/TabletopHeroCard.vue'
import CombatView from '@/components/CombatView.vue'

import { attrsOf, createPlayer, slotMaxFor } from '@/engine/character'
import { startCombat } from '@/engine/combat'
import { classes, subclassRules } from '@/engine/data'
import { registerNpc } from '@/engine/npcs'
import { pcOf } from '@/engine/party'
import { migrate, newGame, SAVE_SCHEMA } from '@/engine/state'
import {
  chooseSubclass,
  needsSubclassChoice,
  retrainSubclassCost,
  subclassDef,
} from '@/engine/subclasses'
import type { Character, GameState } from '@/engine/types'
import { useGame } from '@/stores/game'
import { parseSaveFile, slotMeta, slotStore } from '@/stores/saves'

const sourceRoot = resolve(__dirname, '../..')
const projectRoot = resolve(sourceRoot, '..')
const publicDir = resolve(sourceRoot, 'public')

const readSrc = (rel: string) => readFileSync(resolve(sourceRoot, rel), 'utf8').replace(/\r\n/g, '\n')

const FORBIDDEN_LEGACY_UI_TEXTS = [
  '副職槽位',
  '卸下副職',
  '拜師解鎖副職',
  '副職最高限史詩',
] as const

const FORBIDDEN_LEGACY_SAVE_KEYS = [
  'unlockedSubClasses',
  'activeSubClass',
  'subClassMastery',
  'subClasses',
] as const

interface VueRuntimeCapture {
  errors: unknown[]
  warnings: string[]
  restore: () => void
}

function captureVueRuntime(wrapper: VueWrapper<any>): VueRuntimeCapture {
  const errors: unknown[] = []
  const warnings: string[] = []
  const cfg = wrapper.vm.$.appContext.config
  const prevErr = cfg.errorHandler
  const prevWarn = cfg.warnHandler
  cfg.errorHandler = (err) => {
    errors.push(err)
  }
  cfg.warnHandler = (msg, _inst, trace) => {
    warnings.push(`${msg}${trace ? `\n${trace}` : ''}`)
  }
  return {
    errors,
    warnings,
    restore: () => {
      cfg.errorHandler = prevErr
      cfg.warnHandler = prevWarn
    },
  }
}

function assertCleanRuntime(cap: VueRuntimeCapture, label: string) {
  expect(cap.errors, `${label}: unexpected Vue errors`).toEqual([])
  expect(
    cap.errors.some((e) => String(e).includes('emitsOptions')),
    `${label}: emitsOptions crash detected`,
  ).toBe(false)
  expect(cap.warnings, `${label}: unexpected Vue warnings`).toEqual([])
}

function assertNoLegacyUiText(text: string, label: string) {
  for (const forbidden of FORBIDDEN_LEGACY_UI_TEXTS) {
    expect(text, `${label} must not contain legacy cross-class text "${forbidden}"`).not.toContain(forbidden)
  }
}

function assertNoLegacyKeysOnState(state: GameState, label: string) {
  const checkChar = (c: Character | undefined, tag: string) => {
    if (!c) return
    const rec = c as unknown as Record<string, unknown>
    for (const k of FORBIDDEN_LEGACY_SAVE_KEYS) {
      expect(rec[k], `${label} (${tag}) still has legacy key ${k}`).toBeUndefined()
    }
    if (c.subclass) {
      const def = subclassDef(c.subclass)
      expect(def, `${label} (${tag}) has unknown subclass "${c.subclass}"`).toBeDefined()
      expect(def!.parentClass, `${label} (${tag}) subclass parentClass mismatch`).toBe(c.class)
      expect(!!classes[c.class]?.noncombat, `${label} (${tag}) noncombat class should not have subclass`).toBe(false)
    }
    if (Array.isArray(c.slotsUsed)) {
      const maxSlots = slotMaxFor(c.class, c.level, attrsOf(c), c.subclass).length
      expect(c.slotsUsed.length, `${label} (${tag}) slotsUsed exceeds maxSlots`).toBeLessThanOrEqual(maxSlots)
    }
  }

  for (const m of state.party ?? []) checkChar(m, `party:${m.id}`)
  for (const m of state.campReserve ?? []) checkChar(m, `campReserve:${m.id}`)
  for (const [id, npc] of Object.entries(state.npcs ?? {})) {
    const c = npc.character
    checkChar(c, `npc:${id}`)
    if (
      c
      && c.level >= subclassRules.unlock_level
      && !classes[c.class]?.noncombat
      && !c.nonCombatant
      && !c.campOnly
      && classes[c.class]
    ) {
      expect(c.subclass, `${label} (npc:${id}, class=${c.class}, lv=${c.level}) missing Lv.3+ 5E subclass`).toBeTruthy()
      const def = subclassDef(c.subclass)
      expect(def?.parentClass, `${label} (npc:${id}) invalid NPC subclass parentClass`).toBe(c.class)
    }
  }

  if (state.combat?.combatants) {
    for (const u of state.combat.combatants) {
      expect(
        (u as unknown as Record<string, unknown>).subClass,
        `${label} (combatant:${u.id}) still has legacy Combatant.subClass`,
      ).toBeUndefined()
    }
  }
}

describe('5E Subclass UI Components, Legacy Save Migration (v19 -> v20) & Full Regression Audit', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    eventDialogOpen.value = false
    setActivePinia(createPinia())
  })

  afterEach(() => {
    eventDialogOpen.value = false
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  // =========================================================================
  // 1. SubClassPanel.vue — State A / B / C & Retrain / Road-Block Lifecycle
  // =========================================================================
  describe('1. SubClassPanel.vue — State A (Lv.1 Preview), State B (Lv.3 Awaken), State C (Lv.7 Milestones & Retrain)', () => {
    it('State A (Lv.1 Fighter): renders both 戰鬥大師 & 勇士 locked roadmap previews and ZERO legacy 12-class cross-class buttons', async () => {
      const game = useGame()
      game.start('艾倫', 'human', 'fighter', undefined, { birthplace: 'soriel' })
      const pc = pcOf(game.state!)
      expect(pc.level).toBe(1)
      expect(pc.subclass).toBeUndefined()

      const wrapper = mount(SubClassPanel, {
        attachTo: document.body,
        props: { initialMemberId: pc.id },
      })
      const cap = captureVueRuntime(wrapper)

      try {
        await nextTick()
        const text = wrapper.text()
        assertNoLegacyUiText(text, 'SubClassPanel State A')

        // Exactly 2 derived Fighter branches rendered as locked roadmap previews
        const previewCards = wrapper.findAll('.branch-card.preview')
        expect(previewCards).toHaveLength(2)
        expect(text).toContain('戰鬥大師')
        expect(text).toContain('勇士')

        // Both cards show disabled "🔒 需達 Lv.3 覺醒" buttons
        const lockedBtns = wrapper.findAll('.locked-btn')
        expect(lockedBtns).toHaveLength(2)
        for (const btn of lockedBtns) {
          expect(btn.text()).toContain('🔒 需達 Lv.3 覺醒')
          expect((btn.element as HTMLButtonElement).disabled).toBe(true)
        }

        // Zero legacy cross-class 12-class buttons (no Wizard / Paladin / Cleric / Rogue cross-class cards)
        const allBtnTexts = wrapper.findAll('button').map((b) => b.text())
        for (const foreignClass of ['法師', '聖騎士', '野蠻人', '遊俠', '遊蕩者', '牧師', '德魯伊', '吟遊詩人', '武僧', '武夫', '仙術師']) {
          expect(allBtnTexts.some((t) => t.includes(foreignClass)), `unexpected cross-class button "${foreignClass}"`).toBe(false)
        }

        assertCleanRuntime(cap, 'SubClassPanel State A')
      } finally {
        cap.restore()
        wrapper.unmount()
      }
    })

    it('State B (Lv.3 Fighter, !subclass): golden dual-card comparison, aptitude badge, inline confirm bar, calls game.chooseSubclass, grants sc_* skill, transitions to State C', async () => {
      const game = useGame()
      game.start('艾倫', 'human', 'fighter', undefined, { birthplace: 'soriel' })
      const pc = pcOf(game.state!)
      pc.level = 3
      pc.attrs.str = 14
      pc.attrs.dex = 12
      pc.attrs.int = 12
      game.state!.money_cc = 0 // Awakening is 100% free

      const chooseSpy = vi.spyOn(game, 'chooseSubclass')

      const wrapper = mount(SubClassPanel, {
        attachTo: document.body,
        props: { initialMemberId: pc.id },
      })
      const cap = captureVueRuntime(wrapper)

      try {
        await nextTick()
        const text = wrapper.text()
        assertNoLegacyUiText(text, 'SubClassPanel State B')

        // Golden dual-card awaken mode
        const awakenCards = wrapper.findAll('.branch-card.awaken')
        expect(awakenCards).toHaveLength(2)
        expect(wrapper.find('.awaken-banner').exists()).toBe(true)
        expect(text).toContain('戰鬥大師')
        expect(text).toContain('勇士')

        // Aptitude badge rendered
        expect(wrapper.find('.meta-chip.fit').exists()).toBe(true)
        expect(wrapper.find('.meta-chip.fit').text()).toContain('高度契合')

        // Click choose on 戰鬥大師 -> opens inline confirm bar (NO window.confirm)
        const chooseBmBtn = wrapper.findAll('button.awaken-btn').find((b) => b.text().includes('戰鬥大師'))
        expect(chooseBmBtn).toBeTruthy()
        await chooseBmBtn!.trigger('click')
        await nextTick()

        const confirmBar = wrapper.find('.confirm-bar')
        expect(confirmBar.exists()).toBe(true)
        expect(confirmBar.text()).toContain('確認覺醒')

        // Click confirm button -> calls game.chooseSubclass, sets member.subclass, grants Lv.3 sc_* skill, transitions to State C
        const confirmGoBtn = confirmBar.find('button.confirm-go')
        expect(confirmGoBtn.exists()).toBe(true)
        await confirmGoBtn.trigger('click')
        await nextTick()

        expect(chooseSpy).toHaveBeenCalledTimes(1)
        expect(chooseSpy).toHaveBeenCalledWith(pc.id, 'fighter_battle_master', { source: '職業分支覺醒' })
        expect(pc.subclass).toBe('fighter_battle_master')
        expect(pc.abilities).toContain('sc_bm_commanders_strike')
        expect(pc.subclassGrantedAbilities).toContain('sc_bm_commanders_strike')
        expect(game.state!.money_cc).toBe(0)

        // Transitioned cleanly to State C
        expect(wrapper.find('.active-crest-card').exists()).toBe(true)
        expect(wrapper.find('.crest-name').text()).toContain('戰士 · 戰鬥大師')
        expect(wrapper.find('.flourish-toast').exists()).toBe(true)

        assertCleanRuntime(cap, 'SubClassPanel State B -> C')
      } finally {
        cap.restore()
        wrapper.unmount()
      }
    })

    it('State C (Lv.7 fighter_battle_master in town): displays crest, Lv.3 & Lv.7 active milestones, Lv.11 & Lv.15 locked, sibling comparison, clean retrain to fighter_champion, and inline road block', async () => {
      const game = useGame()
      game.start('艾倫', 'human', 'fighter', undefined, { birthplace: 'soriel' })
      const s = game.state!
      const pc = pcOf(s)
      pc.level = 7
      s.money_cc = 2000
      if (!pc.abilities.includes('power_strike')) pc.abilities.push('power_strike')
      chooseSubclass(s, pc.id, 'fighter_battle_master')
      expect(pc.abilities).toContain('sc_bm_commanders_strike')
      expect(pc.abilities).toContain('sc_bm_lunging_feint')

      const wrapper = mount(SubClassPanel, {
        attachTo: document.body,
        props: { initialMemberId: pc.id },
      })
      const cap = captureVueRuntime(wrapper)

      try {
        await nextTick()
        const text = wrapper.text()
        assertNoLegacyUiText(text, 'SubClassPanel State C')

        // Crest & progress badge
        expect(wrapper.find('.crest-name').text()).toContain('戰士 · 戰鬥大師')
        expect(wrapper.find('.progress-badge').text()).toContain('2 / 4')

        // Milestones: Lv.3 & Lv.7 active, Lv.11 next, Lv.15 locked
        const activeCards = wrapper.findAll('.ms-card.active')
        const nextCards = wrapper.findAll('.ms-card.next')
        const lockedCards = wrapper.findAll('.ms-card.locked')
        expect(activeCards).toHaveLength(2)
        expect(activeCards[0]!.text()).toContain('Lv.3')
        expect(activeCards[1]!.text()).toContain('Lv.7')
        expect(nextCards).toHaveLength(1)
        expect(nextCards[0]!.text()).toContain('Lv.11')
        expect(lockedCards).toHaveLength(1)
        expect(lockedCards[0]!.text()).toContain('Lv.15')

        // Sibling comparison present
        const siblingDetails = wrapper.find('details.sibling-details')
        expect(siblingDetails.exists()).toBe(true)
        expect(siblingDetails.text()).toContain('勇士')

        // Retrain section in town: click retrain -> inline confirm -> confirm switches to fighter_champion
        const expectedCost = retrainSubclassCost(pc)
        const moneyBefore = s.money_cc
        const retrainBtn = wrapper.find('button.retrain-btn')
        expect(retrainBtn.exists()).toBe(true)
        expect((retrainBtn.element as HTMLButtonElement).disabled).toBe(false)
        expect(retrainBtn.text()).toContain('重修為【勇士】')

        await retrainBtn.trigger('click')
        await nextTick()

        const confirmBar = wrapper.find('.retrain-box .confirm-bar')
        expect(confirmBar.exists()).toBe(true)
        expect(confirmBar.text()).toContain('確認重修')

        await confirmBar.find('button.confirm-go').trigger('click')
        await nextTick()

        // Verify clean swap sc_bm_* -> sc_champ_*, main skill preserved, money deducted
        expect(pc.subclass).toBe('fighter_champion')
        expect(s.money_cc).toBe(moneyBefore - expectedCost)
        expect(pc.abilities).toContain('power_strike')
        expect(pc.abilities.some((id) => id.startsWith('sc_bm_'))).toBe(false)
        expect(pc.abilities).toContain('sc_champ_mighty_cleave')
        expect(pc.abilities).toContain('sc_champ_heroic_charge')
        expect(wrapper.find('.crest-name').text()).toContain('戰士 · 勇士')

        // Now move onto the road (outside town) -> verify inline blocked reason & disabled retrain button
        s.road = { from: 'soriel', to: 'dawnlight', totalHours: 8, elapsedHours: 2 } as any
        await nextTick()

        const blockedInline = wrapper.find('.retrain-box .blocked-inline')
        expect(blockedInline.exists()).toBe(true)
        expect(blockedInline.text()).toContain('需身處城鎮或安全聚落才能轉修子職業')
        const blockedRetrainBtn = wrapper.find('button.retrain-btn')
        expect(blockedRetrainBtn.exists()).toBe(true)
        expect((blockedRetrainBtn.element as HTMLButtonElement).disabled).toBe(true)

        delete s.road
        await nextTick()
        assertCleanRuntime(cap, 'SubClassPanel State C & Retrain')
      } finally {
        cap.restore()
        wrapper.unmount()
      }
    })
  })

  // =========================================================================
  // 2. LevelUpPanel.vue & EventCenter.vue — Lv.3 Awakening Callout
  // =========================================================================
  describe('2. LevelUpPanel.vue & EventCenter.vue — Lv.3 職業分支覺醒 Callout', () => {
    it('renders golden "🌟 Lv.3 職業分支覺醒" callout and clicking "✨ 立即覺醒子職業" opens game.subclassDialogMemberId', async () => {
      const game = useGame()
      game.start('艾倫', 'human', 'fighter', undefined, { birthplace: 'soriel' })
      const pc = pcOf(game.state!)
      pc.level = 3
      expect(needsSubclassChoice(pc)).toBe(true)

      // 1) Standalone LevelUpPanel mount & emit verification
      const lvWrap = mount(LevelUpPanel, {
        attachTo: document.body,
        props: { id: pc.id },
      })
      const lvCap = captureVueRuntime(lvWrap)

      try {
        await nextTick()
        assertNoLegacyUiText(lvWrap.text(), 'LevelUpPanel')
        expect(lvWrap.find('.subclass-callout').exists()).toBe(true)
        expect(lvWrap.find('.sc-badge').text()).toContain('🌟 Lv.3 職業分支覺醒')
        expect(lvWrap.text()).toContain('戰鬥大師')
        expect(lvWrap.text()).toContain('勇士')

        const ctaBtn = lvWrap.find('button.awaken-cta')
        expect(ctaBtn.exists()).toBe(true)
        expect(ctaBtn.text()).toContain('✨ 立即覺醒子職業')
        await ctaBtn.trigger('click')
        await nextTick()

        expect(lvWrap.emitted('open-subclass')).toEqual([[pc.id]])
        assertCleanRuntime(lvCap, 'LevelUpPanel')
      } finally {
        lvCap.restore()
        lvWrap.unmount()
      }

      // 2) Wired through EventCenter.vue -> clicking CTA directly sets game.subclassDialogMemberId
      expect(game.subclassDialogMemberId).toBeNull()
      eventDialogOpen.value = true
      const ecWrap = mount(EventCenter, { attachTo: document.body })
      const ecCap = captureVueRuntime(ecWrap)

      try {
        await nextTick()
        const ecCta = document.body.querySelector('button.awaken-cta') as HTMLButtonElement | null
        expect(ecCta).not.toBeNull()
        ecCta!.click()
        await nextTick()

        expect(game.subclassDialogMemberId).toBe(pc.id)
        expect(eventDialogOpen.value).toBe(false)
        assertCleanRuntime(ecCap, 'EventCenter -> LevelUpPanel')
      } finally {
        ecCap.restore()
        ecWrap.unmount()
      }
    })
  })

  // =========================================================================
  // 3. All Related UI Panels & HUDs — Zero Legacy UI & Clean [主職 · 子職] Badges
  // =========================================================================
  describe('3. PlacePanel, MentorSkillPanel, CharacterDialog, PartyCards, TabletopHeroCard & CombatView Audit', () => {
    it('verifies zero legacy cross-class UI strings in source templates of all 8 subclass-aware Vue components', () => {
      const files = [
        'src/components/SubClassPanel.vue',
        'src/components/events/LevelUpPanel.vue',
        'src/components/PlacePanel.vue',
        'src/components/MentorSkillPanel.vue',
        'src/components/party/CharacterDialog.vue',
        'src/components/party/PartyCards.vue',
        'src/components/tabletop/TabletopHeroCard.vue',
        'src/components/CombatView.vue',
      ]
      for (const rel of files) {
        const src = readSrc(rel)
        assertNoLegacyUiText(src, rel)
      }
    })

    it('mounts PlacePanel, MentorSkillPanel, CharacterDialog, PartyCards, TabletopHeroCard, and CombatView cleanly with [主職 · 子職] badges and ZERO Vue warnings/errors', async () => {
      const game = useGame()
      game.start('艾倫', 'human', 'fighter', undefined, { birthplace: 'soriel' })
      const s = game.state!
      const pc = pcOf(s)
      pc.level = 7
      s.money_cc = 2000
      chooseSubclass(s, pc.id, 'fighter_battle_master')

      // Add an unawakened Lv.3 companion so both awakened crest & awakenable CTA are exercised
      const ally = createPlayer('萊恩', 'elf', 'ranger')
      ally.id = 'ally_ranger_lv3'
      ally.isPlayer = false
      ally.bond = 'hired'
      ally.level = 3
      s.party.push(ally)

      // 1) PlacePanel at guild
      game.focusedFacilityKind = 'guild'
      const placeWrap = mount(PlacePanel, { attachTo: document.body })
      const placeCap = captureVueRuntime(placeWrap)
      try {
        await nextTick()
        const text = placeWrap.text()
        assertNoLegacyUiText(text, 'PlacePanel')
        expect(text).toContain('🌟 職業分支與子職業覺醒')
        expect(text).toContain('1 人可覺醒')
        // After awakening ally too, PlacePanel guild badge displays PC's [主職 · 子職]
        chooseSubclass(s, ally.id, 'ranger_hunter')
        await nextTick()
        expect(placeWrap.text()).toContain('戰士 · 戰鬥大師')
        // Revert ally back to unawakened for downstream card checks
        delete ally.subclass
        delete ally.subclassChosenAt
        delete ally.subclassGrantedAbilities
        await nextTick()
        assertCleanRuntime(placeCap, 'PlacePanel')
      } finally {
        game.focusedFacilityKind = null
        placeCap.restore()
        placeWrap.unmount()
      }

      // 2) MentorSkillPanel at guild
      const mentorWrap = mount(MentorSkillPanel, {
        attachTo: document.body,
        props: { spot: 'guild' },
      })
      const mentorCap = captureVueRuntime(mentorWrap)
      try {
        await nextTick()
        const text = mentorWrap.text()
        assertNoLegacyUiText(text, 'MentorSkillPanel')
        expect(text).toContain('戰士 · 戰鬥大師')
        expect(text).toContain('主職')
        assertCleanRuntime(mentorCap, 'MentorSkillPanel')
      } finally {
        mentorCap.restore()
        mentorWrap.unmount()
      }

      // 3) CharacterDialog (stats tab & abilities tab)
      const charWrap = mount(CharacterDialog, {
        attachTo: document.body,
        props: { open: true, member: pc.id, tab: 'stats' },
      })
      const charCap = captureVueRuntime(charWrap)
      try {
        await nextTick()
        const statsText = document.body.textContent ?? ''
        assertNoLegacyUiText(statsText, 'CharacterDialog(stats)')
        expect(statsText).toContain('戰士 · 戰鬥大師')
        expect(statsText).toContain('查看分支 / 重修')

        await charWrap.setProps({ tab: 'abilities' })
        await nextTick()
        const abText = document.body.textContent ?? ''
        assertNoLegacyUiText(abText, 'CharacterDialog(abilities)')
        expect(abText).toContain('5E 子職業')
        expect(abText).toContain('戰士 · 戰鬥大師')
        expect(abText).toContain('已啟用 2 / 4 里程碑')
        assertCleanRuntime(charCap, 'CharacterDialog')
      } finally {
        charCap.restore()
        charWrap.unmount()
      }

      // 4) PartyCards
      const partyWrap = mount(PartyCards, { attachTo: document.body })
      const partyCap = captureVueRuntime(partyWrap)
      try {
        await nextTick()
        const text = partyWrap.text()
        assertNoLegacyUiText(text, 'PartyCards')
        expect(partyWrap.find('.cls-crest').text()).toBe('戰士 · 戰鬥大師')
        expect(partyWrap.find('.awaken-badge').text()).toContain('可覺醒子職業')
        assertCleanRuntime(partyCap, 'PartyCards')
      } finally {
        partyCap.restore()
        partyWrap.unmount()
      }

      // 5) TabletopHeroCard
      const heroWrap = mount(TabletopHeroCard, {
        attachTo: document.body,
        props: { moneyShown: s.money_cc },
      })
      const heroCap = captureVueRuntime(heroWrap)
      try {
        await nextTick()
        const text = heroWrap.text()
        assertNoLegacyUiText(text, 'TabletopHeroCard')
        expect(heroWrap.find('.hero-sub').text()).toContain('戰士 · 戰鬥大師')
        assertCleanRuntime(heroCap, 'TabletopHeroCard')
      } finally {
        heroCap.restore()
        heroWrap.unmount()
      }

      // 6) CombatView (active combat with awakened Fighter PC)
      startCombat(s, [['goblin', 1]])
      const combatWrap = mount(CombatView, { attachTo: document.body })
      const combatCap = captureVueRuntime(combatWrap)
      try {
        await nextTick()
        const text = combatWrap.text()
        assertNoLegacyUiText(text, 'CombatView')
        const subCrests = combatWrap.findAll('.sub-crest')
        expect(subCrests.length).toBeGreaterThan(0)
        expect(subCrests[0]!.text()).toContain('戰鬥大師')
        expect(subCrests[0]!.attributes('title')).toContain('戰士 · 戰鬥大師')
        assertCleanRuntime(combatCap, 'CombatView')
      } finally {
        combatCap.restore()
        combatWrap.unmount()
        delete s.combat
      }
    })
  })

  // =========================================================================
  // 4. SAVE_SCHEMA 19 -> 20 Synthetic Legacy Save Migration & fake-indexeddb Round-Trip
  // =========================================================================
  describe('4. SAVE_SCHEMA 19 -> 20 Synthetic Legacy Migration & IndexedDB Round-Trip', () => {
    it('strips all legacy cross-class keys, cleans mid-combat Combatant.subClass, clamps inflated slotsUsed, preserves main-class skills, assigns Lv.3+ NPC subclasses, and round-trips through fake-indexeddb', async () => {
      const state = newGame({ name: '老檔勇者', race: 'human', classId: 'fighter', seed: 2026 })
      const pc = pcOf(state)
      pc.level = 5
      if (!pc.abilities.includes('power_strike')) pc.abilities.push('power_strike')
      if (!pc.abilities.includes('second_wind')) pc.abilities.push('second_wind')

      // Valid awakened ally (should survive migration intact)
      const ally = createPlayer('影刃', 'elf', 'rogue')
      ally.id = 'ally_rogue'
      ally.isPlayer = false
      ally.level = 6
      state.party.push(ally)
      chooseSubclass(state, ally.id, 'rogue_assassin')

      // Camp reserve member with legacy fields
      const reserve = createPlayer('老兵', 'dwarf', 'paladin')
      reserve.id = 'camp_paladin'
      reserve.isPlayer = false
      reserve.level = 4
      state.campReserve = [reserve]

      // World NPCs: Lv.5 combat NPC (must receive valid 5E subclass) & Lv.5 noncombatant (must NOT)
      const wizardChar = createPlayer('奧術學者馬庫斯', 'human', 'wizard')
      wizardChar.id = 'npc_lv5_wizard'
      wizardChar.isPlayer = false
      wizardChar.level = 5
      const combatNpc = registerNpc(state, {
        id: wizardChar.id,
        name: wizardChar.name,
        gender: 'male',
        occupation: '法師',
        location: state.location,
        character: wizardChar,
      } as any)

      const civilianChar = createPlayer('麵包師傅托馬斯', 'human', 'noncombatant')
      civilianChar.id = 'npc_lv5_civilian'
      civilianChar.isPlayer = false
      civilianChar.level = 5
      const civilianNpc = registerNpc(state, {
        id: civilianChar.id,
        name: civilianChar.name,
        gender: 'male',
        occupation: '麵包師',
        location: state.location,
        character: civilianChar,
      } as any)

      // Start combat so we can inject legacy Combatant.subClass
      startCombat(state, [['goblin', 1]])

      // Build synthetic v19 payload stuffed with every legacy cross-class field
      const raw = JSON.parse(JSON.stringify(state))
      raw.schema = 19

      const injectLegacy = (obj: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
        obj.unlockedSubClasses = ['wizard', 'paladin', 'cleric']
        obj.activeSubClass = 'wizard'
        obj.subClassMastery = { wizard: 75, paladin: 30 }
        obj.subClasses = [{ classId: 'wizard', xp: 4500, unlocked: true }]
        Object.assign(obj, extra)
      }

      // PC has legacy cross-class keys, illegal cross-class subclass, AND inflated cross-class slotsUsed
      injectLegacy(raw.party[0], {
        subclass: 'wizard_evocation',
        slotsUsed: [2, 1, 1],
      })
      // Ally has legacy cross-class keys alongside valid rogue_assassin
      injectLegacy(raw.party[1])
      // Camp reserve has legacy cross-class keys
      injectLegacy(raw.campReserve[0], { slotsUsed: [1, 1, 1, 1] })
      // Combat NPC has legacy keys & no 5E subclass yet
      delete raw.npcs[combatNpc.id].character.subclass
      injectLegacy(raw.npcs[combatNpc.id].character)
      // Civilian NPC has legacy keys & illegal subclass
      injectLegacy(raw.npcs[civilianNpc.id].character, { subclass: 'fighter_champion' })
      // Active combatants carry legacy Combatant.subClass
      for (const u of raw.combat.combatants) {
        u.subClass = 'wizard'
      }

      // Parse + migrate
      const parsed = parseSaveFile(JSON.stringify({ state: raw }))
      const migrated = migrate(parsed.state)

      expect(SAVE_SCHEMA).toBe(20)
      expect(migrated.schema).toBe(20)
      assertNoLegacyKeysOnState(migrated, 'synthetic-v19-save')

      // PC: illegal cross-class subclass stripped, slotsUsed clamped to 0, main skills preserved, ready for Lv.3+ awakening
      const mPc = migrated.party[0]!
      expect(mPc.subclass).toBeUndefined()
      expect(mPc.slotsUsed).toEqual([])
      expect(mPc.abilities).toContain('power_strike')
      expect(mPc.abilities).toContain('second_wind')
      expect(needsSubclassChoice(mPc)).toBe(true)

      // Ally: valid rogue_assassin preserved & synced onto active combatant
      const mAlly = migrated.party[1]!
      expect(mAlly.subclass).toBe('rogue_assassin')
      const allyCombatant = migrated.combat?.combatants.find((u) => u.id === ally.id) as any
      expect(allyCombatant?.subClass).toBeUndefined()
      expect(allyCombatant?.subclass).toBe('rogue_assassin')

      // World NPCs: Lv.5 combat NPC deterministically assigned valid wizard subclass; civilian has none
      const mWiz = migrated.npcs[combatNpc.id]!.character
      expect(mWiz.subclass).toBeTruthy()
      expect(subclassDef(mWiz.subclass)?.parentClass).toBe('wizard')
      const mCiv = migrated.npcs[civilianNpc.id]!.character
      expect(mCiv.subclass).toBeUndefined()

      // Round-trip through fake-indexeddb slotStore
      const store = slotStore()
      const savePayload = { state: migrated, narrations: {}, usage: {} }
      const meta = slotMeta('v19_migrated_slot', 'v19 遷移測試檔', 'manual', savePayload)
      await store.put(meta, savePayload)
      const reloaded = await store.get('v19_migrated_slot')
      expect(reloaded).toBeDefined()
      expect(reloaded!.state.schema).toBe(20)
      assertNoLegacyKeysOnState(reloaded!.state, 'indexeddb-reloaded-v20')
      await store.remove('v19_migrated_slot')
    })
  })

  // =========================================================================
  // 5. Real Save Files Stress Audit (Project Root *.json & public/dev-*-save.json)
  // =========================================================================
  describe('5. Real Save Corpus Audit — Project Root *.json & public/dev-*-save.json', () => {
    it('loads, parses, migrates to schema 20, validates NPC/party subclasses, and round-trips EVERY real save file with ZERO errors', () => {
      const rootJsons = readdirSync(projectRoot)
        .filter((f) => f.endsWith('.json'))
        .map((f) => ({ label: `root/${f}`, fullPath: resolve(projectRoot, f) }))

      const publicJsons = readdirSync(publicDir)
        .filter((f) => /^dev-.*-save\.json$/i.test(f) || f === 'lust-skill-save.json')
        .map((f) => ({ label: `public/${f}`, fullPath: resolve(publicDir, f) }))

      const allFiles = [...rootJsons, ...publicJsons]
      expect(allFiles.length).toBeGreaterThan(20)

      let verifiedSaves = 0
      const skippedNonSaves: string[] = []

      for (const entry of allFiles) {
        const text = readFileSync(entry.fullPath, 'utf8')
        const rawJson = JSON.parse(text) as Record<string, unknown>

        // Filter out non-game config JSON files (e.g., vk_swiftshader_icd.json)
        if (!rawJson || typeof rawJson !== 'object' || !('state' in rawJson)) {
          skippedNonSaves.push(entry.label)
          continue
        }

        const parsed = parseSaveFile(text)
        const migrated = migrate(parsed.state)
        expect(migrated.schema, `${entry.label}: schema should migrate to 20`).toBe(SAVE_SCHEMA)
        assertNoLegacyKeysOnState(migrated, entry.label)

        // Clean round-trip serialization -> parseSaveFile -> migrate
        const serialized = JSON.stringify({
          state: migrated,
          narrations: parsed.narrations ?? {},
          usage: parsed.usage ?? {},
        })
        const roundTripParsed = parseSaveFile(serialized)
        const roundTripMigrated = migrate(roundTripParsed.state)
        expect(roundTripMigrated.schema, `${entry.label}: round-trip schema mismatch`).toBe(SAVE_SCHEMA)
        expect(
          roundTripMigrated.party.map((m) => ({ id: m.id, class: m.class, subclass: m.subclass })),
          `${entry.label}: round-trip party subclass mismatch`,
        ).toEqual(migrated.party.map((m) => ({ id: m.id, class: m.class, subclass: m.subclass })))
        assertNoLegacyKeysOnState(roundTripMigrated, `${entry.label} (round-trip)`)

        verifiedSaves++
      }

      // Ensure we genuinely audited all real root + public saves (30+ files)
      expect(verifiedSaves).toBeGreaterThanOrEqual(30)
      // Only non-save config JSON like vk_swiftshader_icd.json should be skipped
      for (const skipped of skippedNonSaves) {
        expect(skipped).toMatch(/vk_swiftshader_icd\.json$/i)
      }
    }, 60_000)
  })
})

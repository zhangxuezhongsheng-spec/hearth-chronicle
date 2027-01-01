// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Stub massive 100MB+ inline base64 terrain sprite maps & WebGL 3D canvases in happy-dom
// so mounting real MobileGame / DebateStageOverlay / CampActivityOverlay tests real Vue lifecycle
// without compiling 100MB base64 sprite bundles into Vite's temp transform cache.
vi.mock('@/components/MapPanel.vue', () => ({
  default: { name: 'MapPanelStub', render: () => null },
}))
vi.mock('@/components/CombatView.vue', () => ({
  default: { name: 'CombatViewStub', render: () => null },
}))
vi.mock('@/components/tabletop/VillageStreet.vue', () => ({
  default: { name: 'VillageStreetStub', render: () => null },
}))
vi.mock('@/components/dungeon3d/Dungeon3DStage.vue', () => ({
  default: { name: 'Dungeon3DStageStub', render: () => null },
}))
vi.mock('@/components/guild/GuildQuestBoard3D.vue', () => ({
  default: { name: 'GuildQuestBoard3DStub', render: () => null },
}))
vi.mock('@/components/camp/CampFarkleModal.vue', () => ({
  default: { name: 'CampFarkleModalStub', render: () => null },
}))
vi.mock('@/components/debate/debateArena3D', () => ({
  createDebateArena3D: () =>
    new Proxy(
      {},
      {
        get: (_t, prop) =>
          prop === 'getAnchors'
            ? () => ({
                leftHead: { x: 260, y: 240 },
                rightHead: { x: 960, y: 240 },
                spectators: [],
              })
            : () => {},
      },
    ),
}))

import AchievementToast from '@/components/AchievementToast.vue'
import AppDialog from '@/components/AppDialog.vue'
import ToastHost from '@/components/ToastHost.vue'
import CampActivityOverlay from '@/components/camp/CampActivityOverlay.vue'
import CampRestTheatre from '@/components/camp/CampRestTheatre.vue'
import DebateIntroTransition from '@/components/debate/DebateIntroTransition.vue'
import DebateStageOverlay from '@/components/debate/DebateStageOverlay.vue'
import EventCenter from '@/components/events/EventCenter.vue'
import { eventDialogOpen } from '@/components/events/eventQueue'
import BottomSheet from '@/components/mobile/BottomSheet.vue'
import MobileGame from '@/components/mobile/MobileGame.vue'
import { MOBILE_MEDIA_QUERY } from '@/components/mobile/mobile'
import TabletopAiFloatingPanel from '@/components/tabletop/TabletopAiFloatingPanel.vue'
import TabletopDmScreen from '@/components/tabletop/TabletopDmScreen.vue'
import TabletopLogTome from '@/components/tabletop/TabletopLogTome.vue'
import TabletopNpcDialogue from '@/components/tabletop/TabletopNpcDialogue.vue'
import TabletopTopHud from '@/components/tabletop/TabletopTopHud.vue'
import { computeTabletopHudScale } from '@/components/tabletop/hudScale'
import WorldMapHud from '@/components/worldmap/WorldMapHud.vue'

import { enterCampMap, exitCampMap } from '@/engine/campMaps'
import { registerNpc } from '@/engine/npcs'
import { useAchievements } from '@/stores/achievements'
import { useGame } from '@/stores/game'

const rootDir = resolve(__dirname, '../..')
const readSrc = (rel: string) => readFileSync(resolve(rootDir, rel), 'utf8').replace(/\r\n/g, '\n')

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

describe('Cluster 7 QA Swarm — Vue 3.5 Lifecycle, emitsOptions Crash, 2.5D Freeze, Leak & Mobile Layout Audit', () => {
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
  // 1. emitsOptions & Vue 3.5 Patch Crash Stress Suite
  // =========================================================================
  describe('1. Vue 3.5 emitsOptions / Patch Crash Stress & Transition/Teleport Audits', () => {
    it('stress-toggles TabletopTopHud, TabletopDmScreen, TabletopLogTome, TabletopNpcDialogue, and TabletopAiFloatingPanel under 150 rapid clock ticks & mount/unmount cycles with zero emitsOptions errors', async () => {
      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
      const s = game.state!

      // Ensure an in-range NPC on the current settlement grid so TabletopNpcDialogue renders full WC3 panel
      const npcId = game.here[0]?.rec.id ?? 'qa_npc_blacksmith'
      if (!s.npcs[npcId]) {
        registerNpc(s, {
          id: npcId,
          name: '鐵匠格倫',
          gender: 'male',
          occupation: '鐵匠',
          location: s.location,
          homeArea: s.position.area,
          position: { area: s.position.area, x: s.position.x, y: s.position.y },
        } as any)
      }
      game.pinNpcPosition(npcId, s.position.area, s.position.x, s.position.y, true)

      const Harness = defineComponent({
        props: {
          showHud: { type: Boolean, default: true },
          showDm: { type: Boolean, default: true },
          tomeOpen: { type: Boolean, default: true },
          aiOpen: { type: Boolean, default: false },
          showDialogueHost: { type: Boolean, default: true },
        },
        setup(props) {
          return () =>
            h('div', { class: 'qa-tabletop-harness' }, [
              props.showHud
                ? h(TabletopTopHud, {
                    crime: null,
                    eventCount: 0,
                    blockingEvent: false,
                  })
                : null,
              props.showDm ? h(TabletopDmScreen) : null,
              props.tomeOpen
                ? h(TabletopLogTome, {
                    compact: true,
                    enslaved: false,
                    canAskMaster: false,
                    ownsSlaves: false,
                  })
                : null,
              h(TabletopAiFloatingPanel, { open: props.aiOpen }),
              props.showDialogueHost ? h(TabletopNpcDialogue) : null,
            ])
        },
      })

      const wrapper = mount(Harness, {
        attachTo: document.body,
        props: { showHud: true, showDm: true, tomeOpen: true, aiOpen: false, showDialogueHost: true },
      })
      const cap = captureVueRuntime(wrapper)

      try {
        // Rapidly alternate high-frequency clock ticks (crossing hours & day phases), dialogue open/close,
        // NPC walking out of range mid-dialogue, and overlay visibility churn.
        for (let i = 0; i < 150; i++) {
          if (i % 15 === 3) {
            game.openNpcDialogue(npcId)
          } else if (i % 15 === 7) {
            // Simulate NPC walking to another area mid-dialogue -> triggers post-flush watcher close
            if (s.npcs[npcId]) {
              s.npcs[npcId]!.position = { area: 'nonexistent_area', x: 0, y: 0 }
              game.hereTick++
            }
          } else if (i % 15 === 8) {
            if (s.npcs[npcId]) {
              s.npcs[npcId]!.position = { area: s.position.area, x: s.position.x, y: s.position.y }
              game.hereTick++
            }
          } else if (i % 15 === 11) {
            game.closeNpcDialogue(false)
          }

          // Advance clock by larger increments every 10th iteration to force dawn/day/dusk/night rollovers
          game.tickRealtimeClock(i % 10 === 0 ? 60 : 4)

          if (i % 6 === 0) {
            await wrapper.setProps({
              tomeOpen: i % 12 === 0,
              aiOpen: i % 18 === 0,
              showDm: i % 24 !== 0,
              showHud: i % 30 !== 0,
            })
          }
          await nextTick()
        }

        expect(cap.errors).toEqual([])
        expect(cap.errors.some((e) => String(e).includes('emitsOptions'))).toBe(false)
        expect(cap.warnings).toEqual([])
      } finally {
        cap.restore()
        wrapper.unmount()
      }
    })

    it('stress-cycles DebateIntroTransition + DebateStageOverlay across loading -> opening -> coin -> card play -> forfeit -> close -> rapid unmount with zero emitsOptions crashes, and verifies closeDebate clears debateLoading & debateDeckDialogOpen', async () => {
      vi.useFakeTimers()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
      const s = game.state!
      const mateId = 'qa_debate_mate'
      s.party.push({
        ...s.party[0]!,
        id: mateId,
        name: '艾莉婭',
        isPlayer: false,
        bond: 'hired',
      })
      enterCampMap(s, 'inn')

      const introWrap = mount(DebateIntroTransition, {
        attachTo: document.body,
        props: {
          visible: false,
          meta: null,
        },
      })
      const stageWrap = mount(DebateStageOverlay, { attachTo: document.body })
      const cap = captureVueRuntime(stageWrap)

      try {
        for (let cycle = 0; cycle < 3; cycle++) {
          const startPromise = game.startDebate(mateId, {
            playerGoal: `測試回合 ${cycle}`,
            ignoreCooldown: true,
          })
          await nextTick()
          await introWrap.setProps({
            visible: game.debateLoading,
            meta: game.debateLoadingMeta,
          })
          await nextTick()

          await vi.advanceTimersByTimeAsync(2200)
          await startPromise
          await nextTick()

          await introWrap.setProps({ visible: false, meta: null })
          await nextTick()

          expect(game.activeDebate).toBeTruthy()
          game.flipDebateCoin()
          await nextTick()

          if (game.activeDebate?.hand.length) {
            game.playDebateCardAction(game.activeDebate.hand[0]!.uid)
            await nextTick()
          }

          game.openDebateDeckDialog()
          expect(game.debateDeckDialogOpen).toBe(true)

          // Close debate IMMEDIATELY while animations/timers are active
          game.forfeitDebateAction()
          await nextTick()
          game.closeDebate()
          await nextTick()

          expect(game.debateLoading).toBe(false)
          expect(game.debateLoadingMeta).toBeNull()
          expect(game.debateDeckDialogOpen).toBe(false)
        }

        // Also verify [BUG-10]: closeDebate() during the intro loading/fade window immediately clears debateLoading
        const midPromise = game.startDebate(mateId, {
          playerGoal: '中途關閉測試',
          ignoreCooldown: true,
        })
        await nextTick()
        expect(game.debateLoading).toBe(true)
        game.openDebateDeckDialog()
        game.closeDebate()
        expect(game.debateLoading).toBe(false)
        expect(game.debateDeckDialogOpen).toBe(false)

        stageWrap.unmount()
        introWrap.unmount()
        await vi.runAllTimersAsync()
        await midPromise
        await nextTick()

        expect(cap.errors).toEqual([])
        expect(cap.errors.some((e) => String(e).includes('emitsOptions'))).toBe(false)
      } finally {
        cap.restore()
        warnSpy.mockRestore()
        errSpy.mockRestore()
      }
    })

    it('stress-toggles EventCenter, CampActivityOverlay, CampRestTheatre, WorldMapHud, MobileGame, and ToastHost without Vue runtime errors', async () => {
      vi.useFakeTimers()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
      const s = game.state!

      const eventWrap = mount(EventCenter, { attachTo: document.body })
      const campOverlayWrap = mount(CampActivityOverlay, { attachTo: document.body, props: { sandboxMode: true } })
      const campTheatreWrap = mount(CampRestTheatre, { attachTo: document.body })
      const toastWrap = mount(ToastHost, { attachTo: document.body })
      const worldHudWrap = mount(WorldMapHud, {
        attachTo: document.body,
        props: {
          here: s.location,
          visible: true,
          screenLabels: [],
          regionLabels: [],
          activeDioramaNode: null,
          camDist: 18,
          camYaw: 0,
        },
      })
      const mobileWrap = mount(MobileGame, {
        attachTo: document.body,
        props: {
          hud: {
            day: 1,
            clock: '08:00',
            daytime: true,
            place: '河谷鎮',
            money: '10 銅',
            crime: null,
          },
          events: 0,
          blockingEvent: false,
          badges: {
            party: false,
            relations: 0,
            notebook: 0,
            contract: false,
          },
          enslaved: false,
          ownsSlaves: false,
        },
      })
      const cap = captureVueRuntime(mobileWrap)

      try {
        // Toggle EventCenter modal open/close
        eventDialogOpen.value = true
        await nextTick()
        eventDialogOpen.value = false
        await nextTick()

        // Enter camp map -> toggle CampRestTheatre phases prep -> sleep -> null
        enterCampMap(s, 'camp')
        await nextTick()
        game.campTheatre = {
          place: 'camp',
          phase: 'prep',
          drama: null,
          plan: null,
        } as any
        await nextTick()
        await vi.advanceTimersByTimeAsync(1200)

        game.campTheatre = {
          place: 'camp',
          phase: 'sleep',
          drama: null,
          plan: null,
        } as any
        await nextTick()
        await vi.advanceTimersByTimeAsync(1000)

        game.campTheatre = null
        exitCampMap(s)
        await nextTick()

        // Trigger & dismiss multiple error toasts during clock ticks
        for (let i = 0; i < 10; i++) {
          game.error = `壓力測試訊息 #${i}`
          game.tickRealtimeClock(5)
          await nextTick()
        }
        for (const t of [...game.toasts]) game.dismissToast(t.id)
        await nextTick()

        expect(cap.errors).toEqual([])
        expect(cap.errors.some((e) => String(e).includes('emitsOptions'))).toBe(false)
      } finally {
        cap.restore()
        mobileWrap.unmount()
        worldHudWrap.unmount()
        toastWrap.unmount()
        campTheatreWrap.unmount()
        campOverlayWrap.unmount()
        eventWrap.unmount()
        warnSpy.mockRestore()
      }
    })

    it('verifies AchievementToast eliminates <Teleport> + v-if + <transition-group> teardown hazard using plain v-for + :empty hiding', async () => {
      const achSrc = readSrc('src/components/AchievementToast.vue')
      expect(achSrc).toContain('<Teleport to="body">')
      expect(achSrc).not.toContain('v-if="ach.toasts.length"')
      expect(achSrc).not.toContain('<transition-group')
      expect(achSrc).toContain('.ach-toast-stack:empty')

      const ach = useAchievements()
      const wrapper = mount(AchievementToast, { attachTo: document.body })
      const cap = captureVueRuntime(wrapper)

      try {
        // Push two synthetic achievement toasts and rapidly dismiss them 2 -> 1 -> 0
        ach.toasts.push(
          {
            id: 901,
            achievement: {
              id: 'qa_ach_1',
              title: '初入江湖',
              desc: '測試成就 1',
              icon: '⚔️',
              category: 'story',
            } as any,
          },
          {
            id: 902,
            achievement: {
              id: 'qa_ach_2',
              title: '百戰歸來',
              desc: '測試成就 2',
              icon: '🛡️',
              category: 'combat',
            } as any,
          },
        )
        await nextTick()
        expect(document.body.querySelectorAll('.ach-toast')).toHaveLength(2)

        ach.dismissToast(901)
        await nextTick()
        ach.dismissToast(902)
        await nextTick()

        // Stack remains stably mounted in body with 0 toast items (hidden via CSS :empty)
        expect(document.body.querySelector('.ach-toast-stack')).not.toBeNull()
        expect(document.body.querySelectorAll('.ach-toast')).toHaveLength(0)
        expect(cap.errors).toEqual([])
      } finally {
        cap.restore()
        wrapper.unmount()
      }
    })

    it('verifies post-await emit(...) calls are guarded by isUnmounted checks in modal/form components', () => {
      const guardedFiles = [
        'src/components/cooking/CookingMinigameModal.vue',
        'src/components/smithing/SmithingMinigameModal.vue',
        'src/components/content/IconField.vue',
        'src/components/items/CartPanel.vue',
        'src/components/SaveDialog.vue',
      ]

      for (const file of guardedFiles) {
        const src = readSrc(file)
        expect(src).toContain('let isUnmounted = false')
        expect(src).toContain('if (isUnmounted) return')
      }
    })
  })

  // =========================================================================
  // 2. 2.5D Post-Dialogue Movement, worldPaused Fix, Manor Door, Dialog Stacking & Focus Locks
  // =========================================================================
  describe('2. 2.5D Post-Dialogue Movement, worldPaused Fix, Manor Door, Dialog Stacking & Overlay Audits', () => {
    it('verifies VillageStreet.vue fixes worldPaused dead-code freeze (VUE-25D-001) and manor door E action (MANOR-01)', () => {
      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
      expect(game.freeMoveAllowed).toBe(true)
      expect(game.canFreeMove()).toBe(true)

      game.setWorldPaused(true)
      expect(game.worldPaused).toBe(true)
      expect(game.freeMoveAllowed).toBe(true)
      expect(game.canFreeMove()).toBe(false)

      const streetSrc = readSrc('src/components/tabletop/VillageStreet.vue')

      // 1. canInteract ignores worldPaused and canDismissDialogue uses canInteract()
      expect(streetSrc).toMatch(/const canInteract = \(\) =>[\s\S]{0,180}game\.freeMoveAllowed/)
      expect(streetSrc).toContain('const canDismissDialogue = () =>\n  canInteract() && !!game.dialogueNpcId')
      // 2. onOverlayClick & act check canInteract() and unpause worldPaused BEFORE checking enabled()
      expect(streetSrc).toMatch(
        /function onOverlayClick\(item: StreetOverlayItem\)\s*\{\s*if \(!canInteract\(\) \|\| !view\) return\s*if \(game\.dialogueNpcId\) game\.closeNpcDialogue\(false\)\s*if \(game\.worldPaused\) game\.setWorldPaused\(false\)/,
      )
      expect(streetSrc).toMatch(
        /function act\(s: any\)\s*\{\s*if \(!canInteract\(\) \|\| !s\) return\s*if \(game\.dialogueNpcId\) game\.closeNpcDialogue\(false\)\s*if \(game\.worldPaused\) game\.setWorldPaused\(false\)/,
      )
      // 3. MANOR-01: manor door/stairs actions call game.enterManor(parsed.cityId, targetZone) directly
      expect(streetSrc).toContain('game.enterManor(parsed.cityId, targetZone)')
    })

    it('verifies AppDialog monotonic z-index stacking puts newly opened child dialogs strictly above parent dialogs', async () => {
      const parentWrap = mount(AppDialog, {
        attachTo: document.body,
        props: { open: false, title: '父對話框' },
      })
      const childWrap = mount(AppDialog, {
        attachTo: document.body,
        props: { open: false, title: '子對話框' },
      })

      try {
        await parentWrap.setProps({ open: true })
        await nextTick()
        await childWrap.setProps({ open: true })
        await nextTick()

        const dialogs = [...document.body.querySelectorAll<HTMLDialogElement>('dialog.app-dialog')]
        expect(dialogs).toHaveLength(2)
        const parentZ = Number(dialogs[0]!.dataset.dialogZ || dialogs[0]!.style.zIndex || 0)
        const childZ = Number(dialogs[1]!.dataset.dialogZ || dialogs[1]!.style.zIndex || 0)
        expect(parentZ).toBeGreaterThan(0)
        expect(childZ).toBeGreaterThan(parentZ)

        // Closing and reopening parent promotes parent above child
        await parentWrap.setProps({ open: false })
        await nextTick()
        await parentWrap.setProps({ open: true })
        await nextTick()
        const reopenedParentZ = Number(dialogs[0]!.dataset.dialogZ || dialogs[0]!.style.zIndex || 0)
        expect(reopenedParentZ).toBeGreaterThan(childZ)
      } finally {
        childWrap.unmount()
        parentWrap.unmount()
      }

      // ImagePromptConfirmDialog is mounted at the end of App.vue template
      const appSrc = readSrc('src/App.vue')
      expect(appSrc.indexOf('<ImagePromptConfirmDialog />')).toBeGreaterThan(appSrc.indexOf('<EventCenter'))
    })

    it('verifies TabletopNpcDialogue closes cleanly on toAction & ESC, and TabletopStage z-index stacking prevents HUD/drawer collisions', async () => {
      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
      const s = game.state!
      const npcId = game.here[0]?.rec.id ?? 'qa_innkeeper'
      if (!s.npcs[npcId]) {
        registerNpc(s, {
          id: npcId,
          name: '旅店老闆瑪莎',
          gender: 'female',
          occupation: '旅店老闆',
          location: s.location,
          homeArea: s.position.area,
          position: { area: s.position.area, x: s.position.x, y: s.position.y },
        } as any)
      }
      game.pinNpcPosition(npcId, s.position.area, s.position.x, s.position.y, true)

      game.openNpcDialogue(npcId)
      const wrapper = mount(TabletopNpcDialogue, { attachTo: document.body })
      await nextTick()
      expect(game.dialogueNpcId).toBe(npcId)

      // 1. Clicking 「主動行動」 (toAction) adds target to actionTargets AND closes dialogueNpcId cleanly
      const freeActBtn = wrapper.findAll('button').find((b) => b.text().includes('主動行動'))
      expect(freeActBtn).toBeTruthy()
      await freeActBtn!.trigger('click')
      await nextTick()
      expect(game.actionTargets).toContain(npcId)
      expect(game.dialogueNpcId).toBeNull()

      // 2. Re-open dialogue and verify Escape still dismisses TabletopNpcDialogue
      game.openNpcDialogue(npcId)
      await nextTick()
      expect(game.dialogueNpcId).toBe(npcId)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await nextTick()
      expect(game.dialogueNpcId).toBeNull()

      // 3. Verify triggerFacilityService closes dialogue and z-index hierarchy in TabletopStage.vue
      const dlgSrc = readSrc('src/components/tabletop/TabletopNpcDialogue.vue')
      expect(dlgSrc).toMatch(/else if \(svc\.action === 'rest'\) \{\s*game\.closeNpcDialogue\(false\)/)
      expect(dlgSrc).toMatch(/else if \(svc\.action === 'travel'\) \{\s*game\.closeNpcDialogue\(false\)/)

      const stageSrc = readSrc('src/components/tabletop/TabletopStage.vue')
      expect(stageSrc).toMatch(/\.table-center\.has-dialogue\s*\{\s*z-index:\s*20;/)
      expect(stageSrc).toMatch(/\.village-top-right-bar\s*\{[\s\S]{0,180}z-index:\s*18;/)
      expect(stageSrc).toMatch(/\.d3d-npc-dialogue-overlay\s*\{[\s\S]{0,200}z-index:\s*26;/)
      expect(stageSrc).toMatch(/\.drawer-backdrop\s*\{[\s\S]{0,160}z-index:\s*28;/)
      expect(stageSrc).toContain('.table-center.camp-centered.has-dialogue')

      wrapper.unmount()
    })

    it('verifies dungeonScene.ts registers and cleans up window blur, document visibilitychange, and pointercancel handlers', () => {
      const dungeonSceneSrc = readSrc('src/components/dungeon3d/dungeonScene.ts')
      const villageSceneSrc = readSrc('src/components/tabletop/villageScene.js')

      expect(villageSceneSrc).toContain("window.addEventListener('blur',blur)")
      expect(dungeonSceneSrc).toContain("window.addEventListener('blur', onBlur)")
      expect(dungeonSceneSrc).toContain("document.addEventListener('visibilitychange', onVisibilityChange)")
      expect(dungeonSceneSrc).toContain("window.addEventListener('pointercancel', onPointerUp)")
      expect(dungeonSceneSrc).toContain("window.removeEventListener('blur', onBlur)")
      expect(dungeonSceneSrc).toContain("document.removeEventListener('visibilitychange', onVisibilityChange)")
      expect(dungeonSceneSrc).toContain("window.removeEventListener('pointercancel', onPointerUp)")
    })
  })

  // =========================================================================
  // 3. Timer, Event Listener & WebGL Context Memory Leak Suite
  // =========================================================================
  describe('3. Timer, Event Listener & WebGL Context Memory Leak Audits', () => {
    it('verifies App.vue caches narrowMql MediaQueryList, cancels stopMoney & rAF handles, and binds window listeners inside onMounted', () => {
      const appSrc = readSrc('src/App.vue')
      expect(appSrc).toContain('let narrowMql: MediaQueryList | null = null')
      expect(appSrc).toContain('narrowMql = window.matchMedia(NARROW)')
      expect(appSrc).toContain("narrowMql.addEventListener('change', onNarrow)")
      expect(appSrc).toContain("narrowMql?.removeEventListener('change', onNarrow)")
      expect(appSrc).toContain('stopMoney?.()')
      expect(appSrc).toContain('cancelRevealAnim()')
    })

    it('verifies BottomSheet.vue cleans up window pointerup/pointercancel listeners and does NOT emit("close") after pointercancel or unmount', async () => {
      const closeSpy = vi.fn()
      const wrapper = mount(BottomSheet, {
        attachTo: document.body,
        props: {
          open: true,
          title: '測試抽屜',
          onClose: closeSpy,
        } as any,
      })
      await nextTick()

      const grip = wrapper.find('.grip')
      expect(grip.exists()).toBe(true)

      // 1. User touches .grip at clientY = 100
      grip.element.dispatchEvent(new PointerEvent('pointerdown', { clientY: 100, bubbles: true }))

      // 2. Mobile touch is cancelled (pointercancel) AND component unmounts
      window.dispatchEvent(new PointerEvent('pointercancel', { clientY: 100, bubbles: true }))
      wrapper.unmount()

      // 3. Subsequent unrelated pointerup at clientY = 220 must NOT invoke emit('close')
      window.dispatchEvent(new PointerEvent('pointerup', { clientY: 220, bubbles: true }))
      expect(closeSpy).toHaveBeenCalledTimes(0)
    })

    it('verifies TabletopAiFloatingPanel.vue ends drag cleanly on pointercancel', async () => {
      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })

      const wrapper = mount(TabletopAiFloatingPanel, {
        attachTo: document.body,
        props: { open: true },
      })
      await nextTick()

      const head = wrapper.find('.af-head')
      expect(head.exists()).toBe(true)

      // Start dragging header at (500, 80)
      head.element.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 500, clientY: 80, bubbles: true }))
      await nextTick()

      // OS cancels pointer stream via pointercancel
      window.dispatchEvent(new PointerEvent('pointercancel', { clientX: 500, clientY: 80, bubbles: true }))
      await nextTick()

      // Subsequent cursor movement must NOT move the panel
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 320, clientY: 210, bubbles: true }))
      await nextTick()

      const panelEl = wrapper.find('.ai-float-window').element as HTMLElement
      expect(panelEl).toBeTruthy()
      expect(panelEl.style.transform).toBe('translate3d(0px, 0px, 0)')

      wrapper.unmount()
    })

    it('verifies transient THREE.WebGLRenderer modules release GPU contexts via forceContextLoss() / disposeRenderer()', () => {
      expect(readSrc('src/components/worldmap/threeDispose.ts')).toContain('forceContextLoss')
      expect(readSrc('src/components/tabletop/villageScene.js')).toContain('forceContextLoss')

      const transientModules = [
        'src/components/dungeon3d/dungeonScene.ts',
        'src/components/DiceAchievementDialog.vue',
        'src/components/cooking/cookingPan3D.ts',
        'src/components/smithing/smithingForge3D.ts',
        'src/components/camp/farkleBoard3D.ts',
        'src/components/guild/questBoard3D.ts',
        'src/components/newspaper/newspaperPhysics3D.ts',
      ]

      for (const file of transientModules) {
        const src = readSrc(file)
        expect(src).toContain('WebGLRenderer')
        expect(src.includes('forceContextLoss') || src.includes('disposeRenderer(')).toBe(true)
      }
    })
  })

  // =========================================================================
  // 4. UI Overlap, Breakpoint Gap & Mobile Minimap / Transition Audit Suite
  // =========================================================================
  describe('4. UI Overlap, Mobile Breakpoints, Radar Minimap & Transition Audits', () => {
    it('evaluates computeTabletopHudScale across 1920x1080..375x667 and verifies ToastHost clears top-right toolbars and close buttons', () => {
      expect(computeTabletopHudScale(1920, 1080, true)).toBe(1)
      expect(computeTabletopHudScale(1280, 720, true)).toBeCloseTo(720 / 940, 3)
      expect(computeTabletopHudScale(1280, 720, false)).toBeCloseTo(720 / 940, 3)
      expect(computeTabletopHudScale(768, 1024, true)).toBe(0.52)
      expect(computeTabletopHudScale(390, 844, false)).toBe(0.52)
      expect(computeTabletopHudScale(375, 667, false)).toBe(0.52)

      // ToastHost is now offset downward to top: calc(env(safe-area-inset-top, 0px) + 64px)
      const toastSrc = readSrc('src/components/ToastHost.vue')
      expect(toastSrc).toContain('top: calc(env(safe-area-inset-top, 0px) + 64px)')
      expect(toastSrc).toContain('right: calc(env(safe-area-inset-right, 0px) + 10px)')

      const toastBox = { left: 1280 - 10 - 380, right: 1280 - 10, top: 64, bottom: 118, z: 1000 }
      const villageTopRightBar = { left: 820, right: 1268, top: 12.3, bottom: 42.3, z: 21 }
      const tomeCloseBtn = { left: 1242, right: 1270, top: 8, bottom: 36, z: 22 }

      const overlaps = (a: typeof toastBox, b: typeof toastBox) =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

      expect(overlaps(toastBox, villageTopRightBar)).toBe(false)
      expect(overlaps(toastBox, tomeCloseBtn)).toBe(false)
    })

    it('verifies Dungeon3DStage mobile CSS covers <= 768px via .d3d-root.mobile with safe-area insets and MobileGame hides .log-fab in dungeon3dView', () => {
      expect(MOBILE_MEDIA_QUERY).toBe('(max-width: 768px), (max-height: 500px) and (pointer: coarse)')

      const d3dSrc = readSrc('src/components/dungeon3d/Dungeon3DStage.vue')
      expect(d3dSrc).not.toContain('@media (max-width: 720px)')
      expect(d3dSrc).toContain('@media (max-width: 768px)')
      expect(d3dSrc).toContain('.d3d-root.mobile .d3d-hud-tl')
      expect(d3dSrc).toContain('safe-area-inset-top')
      expect(d3dSrc).toContain('safe-area-inset-bottom')

      const mobileSrc = readSrc('src/components/mobile/MobileGame.vue')
      expect(mobileSrc).toMatch(/v-if="!dungeon3dView"[\s\S]{0,60}class="log-fab"/)
    })

    it('verifies Dungeon3D mobile radar minimap stays compact (<= 128px) across 20x20, 36x36, and 48x48 grids', () => {
      const d3dSrc = readSrc('src/components/dungeon3d/Dungeon3DStage.vue')
      expect(d3dSrc).toContain('max-width: 128px')
      expect(d3dSrc).toContain('const maxGridPx = 112')

      const calcMobileMinimapWidth = (span: number) => {
        const gap = span > 28 ? 0 : 1
        const tilePx = Math.max(2, Math.min(5, Math.floor((112 - (span - 1) * gap) / span)))
        const paddingAndBorder = 14
        return span * tilePx + (span - 1) * gap + paddingAndBorder
      }

      expect(calcMobileMinimapWidth(20)).toBeLessThanOrEqual(128)
      expect(calcMobileMinimapWidth(36)).toBeLessThanOrEqual(128)
      expect(calcMobileMinimapWidth(48)).toBeLessThanOrEqual(128)
    })

    it('verifies TabletopHeroCard protects hero name from clipping and AreaMap/LeiaDefeatCutscene Transition slots are structurally clean', () => {
      const heroCardSrc = readSrc('src/components/tabletop/TabletopHeroCard.vue')
      expect(heroCardSrc).toContain('min-width: min(3.2em, 100%)')

      const areaMapSrc = readSrc('src/components/AreaMap.vue')
      expect(areaMapSrc).toContain('<Transition name="bump-tip" mode="out-in">')
      expect(areaMapSrc).toContain('key="bumping"')
      expect(areaMapSrc).toContain('key="link"')
      expect(areaMapSrc).toContain('key="dark"')

      const leiaSrc = readSrc('src/components/opening/LeiaDefeatCutscene.vue')
      const stageFadeBlock = leiaSrc.match(/<Transition name="stage-fade" mode="out-in">[\s\S]*?<\/Transition>/)?.[0] ?? ''
      expect(stageFadeBlock).not.toContain('<!--')
    })
  })
})

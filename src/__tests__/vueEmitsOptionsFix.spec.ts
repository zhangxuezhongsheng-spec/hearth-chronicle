// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ToastHost from '@/components/ToastHost.vue'
import TabletopNpcDialogue from '@/components/tabletop/TabletopNpcDialogue.vue'
import TabletopTopHud from '@/components/tabletop/TabletopTopHud.vue'
import DebateStageOverlay from '@/components/debate/DebateStageOverlay.vue'
import { enterCampMap, exitCampMap } from '@/engine/campMaps'
import { registerNpc } from '@/engine/npcs'
import { useGame } from '@/stores/game'

const rootDir = resolve(__dirname, '../..')
const readSrc = (rel: string) => readFileSync(resolve(rootDir, rel), 'utf8').replace(/\r\n/g, '\n')

describe('emitsOptions & companion interaction fixes', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    setActivePinia(createPinia())
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('prevents browser auto-translate in index.html', () => {
    const html = readSrc('index.html')
    expect(html).toMatch(/<html[^>]*translate="no"[^>]*class="notranslate"/)
    expect(html).toContain('<meta name="google" content="notranslate">')
  })

  it('ToastHost uses zero child component instances, no TransitionGroup, and handles dialog open/close/detach safely', async () => {
    const src = readSrc('src/components/ToastHost.vue')
    expect(src).not.toContain('TransitionGroup')
    expect(src).not.toContain('GameIcon')
    expect(src).toContain('ICON_PATHS')

    const game = useGame()
    const wrapper = mount(ToastHost, { attachTo: document.body })
    const errors: unknown[] = []
    const origErrorHandler = wrapper.vm.$.appContext.config.errorHandler
    wrapper.vm.$.appContext.config.errorHandler = (err) => errors.push(err)

    try {
      // 推入、重複計次、超過上限 4 則
      game.error = '第一則錯誤\n細節 1'
      await nextTick()
      game.error = null
      await nextTick()
      game.error = '第一則錯誤\n細節 1'
      await nextTick()
      expect(game.toasts).toHaveLength(1)
      expect(game.toasts[0]!.count).toBe(2)

      for (const msg of ['錯誤二', '錯誤三', '錯誤四', '錯誤五']) {
        game.error = msg
        await nextTick()
      }
      expect(game.toasts).toHaveLength(4)
      expect(document.body.querySelectorAll('.toast')).toHaveLength(4)

      // 開啟 dialog -> 搬移 toast 到 dialog 內
      const dlg = document.createElement('dialog')
      dlg.setAttribute('open', '')
      document.body.appendChild(dlg)
      await nextTick()
      await new Promise((r) => setTimeout(r, 10))
      expect(dlg.querySelectorAll('.toast')).toHaveLength(4)

      // 直接移除 dialog（模擬斷離 DOM）-> 安全回退至 body
      dlg.remove()
      await nextTick()
      await new Promise((r) => setTimeout(r, 10))
      expect(document.body.querySelectorAll('.toast')).toHaveLength(4)

      // 逐一關閉
      for (const t of [...game.toasts]) game.dismissToast(t.id)
      await nextTick()
      expect(document.body.querySelectorAll('.toast')).toHaveLength(0)
      expect(errors).toEqual([])
    } finally {
      wrapper.vm.$.appContext.config.errorHandler = origErrorHandler
      wrapper.unmount()
    }
  })

  it('short-circuits NPC-only interactions against active party members without replacing game.state', async () => {
    const game = useGame()
    game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
    const s = game.state!
    const mateId = 'mate_borin'
    s.party.push({
      ...s.party[0]!,
      id: mateId,
      name: '波林・銅鬚',
      isPlayer: false,
      bond: 'hired',
    })
    const beforeRef = game.state

    await game.perform({ kind: 'chat', target: mateId, text: '' })

    expect(game.error).toBe('隊友不需要這樣互動，可以用自由行動')
    expect(game.state).toBe(beforeRef)
  })

  it('hides NPC-only buttons for active party members while keeping 舌戰交涉 available', () => {
    const dlg = readSrc('src/components/tabletop/TabletopNpcDialogue.vue')
    expect(dlg).toContain('const isActivePartyMember = computed(')
    expect(dlg).toContain('v-if="!isActivePartyMember"')
    expect(dlg).toContain('隊友可直接透過「主動行動」自由對話與互動。')
    // 舌戰交涉 button and goal box must NOT be gated behind !isActivePartyMember
    expect(dlg).toMatch(/<button\s+type="button"\s+class="act-btn"\s+:disabled="busy \|\| game\.debateLoading \|\| !!debateCooldownBlocked\(s, targetNpc\.rec\.id\)"/)
    expect(dlg).toContain('<div v-if="debateOpen" class="debate-goal-box">')

    const people = readSrc('src/components/PeoplePanel.vue')
    expect(people).toContain('const isPartyMember = (id: string)')
    expect(people).toContain('v-else-if="isPartyMember(p.rec.id)"')
    expect(people).toContain('發起「舌戰交涉」')
    expect(people).toContain('@click="launchDebate(p)"')
  })

  it('removes Vue Transition wrapper from TabletopNpcDialogue and uses CSS animation instead', () => {
    const dlg = readSrc('src/components/tabletop/TabletopNpcDialogue.vue')
    expect(dlg).not.toContain('wc3-dlg-drop')
    expect(dlg).not.toMatch(/<template>\s*<Transition/)
    expect(dlg).toContain('animation: wc3-dlg-in 0.54s cubic-bezier(0.2, 0.86, 0.34, 1) both;')
  })

  it('starts, plays, and settles debate in camp/inn for both registered and synthetic companions', async () => {
    vi.useFakeTimers()
    try {
      const game = useGame()
      game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
      const s = game.state!

      // 1) Registered companion (present in state.npcs AND state.party)
      const regNpc = registerNpc(s, {
        id: 'mate_registered',
        name: '雷歐・銀刃',
        occupation: '劍士',
        level: 3,
      })
      s.party.push({
        ...s.party[0]!,
        id: regNpc.id,
        name: regNpc.name,
        isPlayer: false,
        bond: 'hired',
      })

      // 2) Synthetic companion (only in state.party, NOT in state.npcs)
      const synthId = 'mate_synthetic'
      s.party.push({
        ...s.party[0]!,
        id: synthId,
        name: '艾拉・無籍',
        isPlayer: false,
        bond: 'voluntary',
      })
      expect(s.npcs?.[synthId]).toBeUndefined()

      enterCampMap(s, 'inn')
      expect(game.area.key).toBe('camp/inn')

      for (const targetId of [regNpc.id, synthId]) {
        const p = game.startDebate(targetId, {
          playerGoal: '在旅店商量明天路線',
          goalKind: 'free_custom',
          contextKind: 'npc_talk',
          ignoreCooldown: true,
        })
        await vi.advanceTimersByTimeAsync(2200)
        const res = await p
        expect(res.ok).toBe(true)
        if (!res.ok) continue
        expect(res.session.venueKind).toBe('camp')
        expect(game.activeDebate?.npcId).toBe(targetId)

        const flip = game.flipDebateCoin()
        expect(flip).toBeTruthy()
        if (game.activeDebate?.hand.length) {
          const card = game.activeDebate.hand.find((c) => c.cardId !== 'junk_noise') ?? game.activeDebate.hand[0]!
          game.playDebateCardAction(card.uid)
        }
        game.endDebateTurn()
        game.forfeitDebateAction()
        expect(game.activeDebate?.status).toBe('forfeit')
        expect(game.activeDebate?.settled).toBe(true)
        game.closeDebate()
        expect(game.activeDebate).toBeNull()
        // Synthetic companion lookup must not pollute state.npcs
        if (targetId === synthId) {
          expect(s.npcs?.[synthId]).toBeUndefined()
        }
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('mounts TabletopNpcDialogue, DebateStageOverlay, and ToastHost together through companion inn debate with zero emitsOptions errors', async () => {
    vi.useFakeTimers()
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const game = useGame()
    game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
    const s = game.state!
    const mateId = 'mate_inn_ui'
    s.party.push({
      ...s.party[0]!,
      id: mateId,
      name: '波林・銅鬚',
      isPlayer: false,
      bond: 'hired',
    })
    enterCampMap(s, 'inn')
    await nextTick()
    game.openNpcDialogue(mateId)

    const errors: unknown[] = []
    const dlgWrap = mount(TabletopNpcDialogue, { attachTo: document.body })
    const debateWrap = mount(DebateStageOverlay, { attachTo: document.body })
    const toastWrap = mount(ToastHost, { attachTo: document.body })
    const appConfig = dlgWrap.vm.$.appContext.config
    const origHandler = appConfig.errorHandler
    appConfig.errorHandler = (err) => errors.push(err)

    try {
      await nextTick()
      // Verify 舌戰交涉 button IS shown for companion in camp/inn
      const debateBtn = dlgWrap.findAll('button').find((b) => b.text().includes('舌戰交涉'))
      expect(debateBtn).toBeTruthy()
      await debateBtn!.trigger('click')
      await nextTick()

      // Launch debate via the UI button ("開戰！")
      const startBtn = dlgWrap.findAll('button').find((b) => b.text().includes('開戰！'))
      expect(startBtn).toBeTruthy()
      await startBtn!.trigger('click')
      await vi.advanceTimersByTimeAsync(2200)
      await nextTick()

      expect(game.dialogueNpcId).toBeNull()
      expect(game.activeDebate?.npcId).toBe(mateId)

      // Flip coin, play a card, end turn, forfeit, close debate
      game.flipDebateCoin()
      await nextTick()
      if (game.activeDebate?.hand.length) {
        game.playDebateCardAction(game.activeDebate.hand[0]!.uid)
        await nextTick()
      }
      game.endDebateTurn()
      await nextTick()
      game.forfeitDebateAction()
      await nextTick()
      game.closeDebate()
      await nextTick()

      expect(errors).toEqual([])
      expect(errors.some((e) => String(e).includes('emitsOptions'))).toBe(false)
    } finally {
      appConfig.errorHandler = origHandler
      dlgWrap.unmount()
      debateWrap.unmount()
      toastWrap.unmount()
      errSpy.mockRestore()
      vi.useRealTimers()
    }
  })

  it('pauses tickRealtimeClock during activeDebate, debateLoading, and campTheatre and resumes afterwards', () => {
    const game = useGame()
    game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
    expect(game.tickRealtimeClock(1)).toBe(true)

    game.debateLoading = true
    expect(game.tickRealtimeClock(1)).toBe(false)
    game.debateLoading = false
    expect(game.tickRealtimeClock(1)).toBe(true)

    game.activeDebate = { id: 'mock', npcId: 'npc_x' } as never
    expect(game.tickRealtimeClock(1)).toBe(false)
    game.activeDebate = null
    expect(game.tickRealtimeClock(1)).toBe(true)

    game.campTheatre = { phase: 'drama' } as never
    expect(game.tickRealtimeClock(1)).toBe(false)
    game.campTheatre = null
    expect(game.tickRealtimeClock(1)).toBe(true)
  })

  it('preserves game.error across tickRealtimeClock so ticks cannot re-trigger toast cascades', async () => {
    const game = useGame()
    game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
    game.error = '既有錯誤訊息'
    await nextTick()
    expect(game.toasts).toHaveLength(1)
    expect(game.toasts[0]!.count).toBe(1)

    expect(game.tickRealtimeClock(1)).toBe(true)
    expect(game.tickRealtimeClock(1)).toBe(true)
    expect(game.tickRealtimeClock(1)).toBe(true)
    await nextTick()

    expect(game.error).toBe('既有錯誤訊息')
    expect(game.toasts).toHaveLength(1)
    expect(game.toasts[0]!.count).toBe(1)
  })

  it('ticks TabletopTopHud + ToastHost across rivervale outdoor, hour/phase boundaries, and camp/inn with zero Vue errors', async () => {
    const game = useGame()
    game.start('旅人', 'human', 'fighter', undefined, { birthplace: 'rivervale' })
    const s = game.state!
    s.time.hour = 17
    s.time.minute = 52

    const errors: unknown[] = []
    const hudWrap = mount(TabletopTopHud, {
      props: { crime: null, eventCount: 0, blockingEvent: false },
      attachTo: document.body,
    })
    const toastWrap = mount(ToastHost, { attachTo: document.body })
    const appConfig = hudWrap.vm.$.appContext.config
    const origHandler = appConfig.errorHandler
    appConfig.errorHandler = (err) => errors.push(err)

    try {
      await nextTick()
      // 10 ticks outdoor crossing 17:52 -> 18:02 (morning -> dusk boundary)
      for (let i = 0; i < 10; i++) {
        expect(game.tickRealtimeClock(1)).toBe(true)
        await nextTick()
      }
      expect(s.time.hour).toBe(18)
      expect(s.time.minute).toBe(2)
      expect(hudWrap.find('.clock-time').text()).toBe('18:02')

      // Switch to camp/inn and tick 10 more minutes indoors
      enterCampMap(s, 'inn')
      await nextTick()
      for (let i = 0; i < 10; i++) {
        expect(game.tickRealtimeClock(1)).toBe(true)
        await nextTick()
      }
      expect(s.time.hour).toBe(18)
      expect(s.time.minute).toBe(12)
      expect(hudWrap.find('.clock-time').text()).toBe('18:12')
      exitCampMap(s)
      await nextTick()

      expect(errors).toEqual([])
      expect(errors.some((e) => String(e).includes('emitsOptions'))).toBe(false)
    } finally {
      appConfig.errorHandler = origHandler
      hudWrap.unmount()
      toastWrap.unmount()
    }
  })

  it('hardens CampActivityOverlay Teleport target and separates TabletopStage v-if branches', () => {
    const camp = readSrc('src/components/camp/CampActivityOverlay.vue')
    expect(camp).toContain('dockTargetEl')
    expect(camp).toContain('el?.isConnected')
    expect(camp).toContain(':to="useBoardDock && dockTargetEl ? dockTargetEl : \'body\'"')

    const stage = readSrc('src/components/tabletop/TabletopStage.vue')
    expect(stage).toContain('<div v-if="!dungeon3dView && villageView"')

    const main = readSrc('src/main.ts')
    expect(main).toContain('formatComponentChain')
    expect(main).toContain('首次錯誤：')
  })
})

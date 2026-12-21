import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import Ajv2020 from 'ajv/dist/2020'
import reportSchema from '../../schemas/report.schema.json'
import { enterLocation, standOn } from '@/engine/grid'
import { npcRecord } from '@/engine/npcs'
import { joinParty } from '@/engine/party'
import { DAILY_ROAD_EVENT_CHANCE, ROAD_KEY, roadJourneySnapshot } from '@/engine/road'
import { commitReport, newGame, newReportId } from '@/engine/state'
import { pickTravelActivity, TRAVEL_ACTIVITY_POOL } from '@/engine/travelActivities'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { ENCOUNTER_DECISION_SECONDS, useFastTravelController } from '@/components/worldmap/useFastTravelController'
import WorldTravelEventCard from '@/components/worldmap/WorldTravelEventCard.vue'
import WorldTravelLogPanel from '@/components/worldmap/WorldTravelLogPanel.vue'
import WorldTravelTopClock from '@/components/worldmap/WorldTravelTopClock.vue'

const streamCalls: Array<{ prompt: { system: string; user: string } }> = []

vi.mock('@/narrator/providers', () => ({
  streamNarration: vi.fn(async function* (_provider: string, _config: unknown, prompt: { system: string; user: string }) {
    streamCalls.push({ prompt })
    yield '一路風塵僕僕，歷經沿途見聞與林間小戰後，一行人終於順利抵達目的地。'
  }),
}))

function setupTraveler(seed = 23) {
  const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed, birthplace: 'soriel' })
  enterLocation(state)
  standOn(state, 'gate')
  state.money_cc = 3000
  state.guild!.rank = 'C'
  const game = useGame()
  game.state = state

  const settings = useSettings()
  settings.aiNarration = true
  settings.sources[0]!.configs.anthropic = { apiKey: 'test-key-for-unified-travel', model: 'claude-sonnet-4-5' }
  settings.narrateKinds.travel = true
  settings.narrateKinds.event = true
  settings.narrateKinds.combat = true

  return game
}

describe('Journey floating log & deferred unified AI narration', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    streamCalls.length = 0
  })

  it('records all encounters into road.log, defers mid-trip AI calls, and sends one unified prompt to AI on arrival', async () => {
    const game = setupTraveler(23)
    game.travel('albena')
    const state = game.state!
    const roadArea = state.areas![ROAD_KEY]!

    // Arrange deterministic multi-encounter journey:
    // cell 1: choice event -> player chooses PARTICIPATE (engage + answerRoadEvent + side map + combat + leaveSide)
    // cell 2: ambush encounter -> player chooses BYPASS
    // remaining cells: clear road (preserve waypoint/arrive)
    roadArea.cells[1] = {
      ...roadArea.cells[1]!,
      kind: 'event',
      event: { tier: 'normal', template: 'stuck_wagon' },
      group: undefined,
    }
    if (roadArea.cells[2] && roadArea.cells[2].kind !== 'arrive' && roadArea.cells[2].kind !== 'waypoint') {
      roadArea.cells[2] = {
        ...roadArea.cells[2]!,
        kind: 'encounter',
        group: [['bandit', 2]],
        event: undefined,
      }
    }
    for (let i = 3; i < roadArea.cells.length - 1; i++) {
      if (roadArea.cells[i]!.kind !== 'waypoint') {
        roadArea.cells[i] = { ...roadArea.cells[i]!, kind: 'road', event: undefined, group: undefined }
      }
    }

    // Departure is logged immediately
    const initialSnap = roadJourneySnapshot(state, 0)!
    expect(initialSnap.log.length).toBe(1)
    expect(initialSnap.log[0]!.category).toBe('depart')

    // 1) Engage cell 1 event -> enters side map & opens roadEvent choice
    game.engageRoadEncounter()
    await flushPromises()
    expect(streamCalls.length).toBe(0)
    expect(state.roadEvent).toBeDefined()
    expect(state.side).toBeDefined()

    // Answer the road event while still in journey -> recorded in road.log, AI narration DEFERRED!
    game.answerRoadEvent(0)
    await flushPromises()
    expect(streamCalls.length).toBe(0)

    // Simulate a combat victory inside the side map while still on the road
    const sideCombat = commitReport(state, {
      schema_version: '0.1',
      report_id: newReportId(state),
      kind: 'combat',
      time: { start: { ...state.time }, end: { ...state.time } },
      location: { at: state.location, region: 'central', scene: '驛道林畔空地・攔路強盜伏擊' },
      party: [{ id: 'pc', name: '艾倫', hp: [28, 22] }],
      outcome: {
        result: 'victory',
        summary: '擊退 2 名攔路強盜，撿回一袋銅幣與乾糧。',
        tags: ['戰鬥'],
      },
      changes: {
        money_cc: 45,
        items_gained: [{ name: '乾糧', qty: 1 }],
      },
    })
    expect(sideCombat.kind).toBe('combat')

    // Leave the side map back to the 3D world map
    game.leaveSide()
    await flushPromises()
    expect(state.side).toBeUndefined()
    expect(streamCalls.length).toBe(0)

    // 2) Bypass cell 2 if it's our ambush encounter
    if (roadArea.cells[2]?.kind === 'encounter') {
      game.bypassRoadEncounter()
      await flushPromises()
      expect(streamCalls.length).toBe(0)
    }

    // Check snapshot log has captured departure, engage, event answer, side combat, return, and bypass
    const midSnap = roadJourneySnapshot(state, 0)!
    const categories = midSnap.log.map((item) => item.category)
    expect(categories).toContain('depart')
    expect(categories).toContain('engage')
    expect(categories).toContain('event')
    expect(categories).toContain('combat')
    expect(categories).toContain('return')
    if (roadArea.cells[2]?.kind === 'encounter') {
      expect(categories).toContain('bypass')
    }

    // 3) Finish moving to destination -> triggers EXACTLY ONE unified AI narration call!
    for (let guard = 0; guard < 30 && state.road; guard++) {
      game.move(1, 0)
    }
    await vi.waitFor(() => {
      expect(streamCalls.length).toBe(1)
    })

    expect(state.road).toBeUndefined()
    expect(state.location).toBe('albena')

    // Verify the unified travel report conforms to report.schema.json
    const travelReport = [...state.reports].reverse().find((r) => r.kind === 'travel')!
    expect(travelReport).toBeDefined()
    expect(travelReport.outcome.result).toBe('arrived')
    const ajv = new Ajv2020({ allErrors: true })
    const validate = ajv.compile(reportSchema)
    expect(validate(travelReport), JSON.stringify(validate.errors)).toBe(true)

    // Verify the unified AI prompt includes all encountered events & unified instruction
    const sentUserPrompt = streamCalls[0]!.prompt.user
    expect(sentUserPrompt).toContain('陷在泥裡的馬車')
    expect(sentUserPrompt).toContain('攔路強盜')
    expect(sentUserPrompt).toContain('整趟長途旅行結束後的統一彙整報告')
    if (roadArea.cells[2]?.kind === 'encounter') {
      expect(sentUserPrompt).toContain('繞道而行')
    }
  })

  it('renders the WC3-style WorldTravelLogPanel floating window with all recorded encounters and collapse toggle', async () => {
    const game = setupTraveler(31)
    game.travel('dawnlight')
    const state = game.state!
    const roadArea = state.areas![ROAD_KEY]!
    roadArea.cells[1] = {
      ...roadArea.cells[1]!,
      kind: 'event',
      event: { tier: 'normal', template: 'stuck_wagon' },
    }

    game.bypassRoadEncounter()
    const snap = roadJourneySnapshot(state, 0)!

    const wrapper = mount(WorldTravelLogPanel, {
      props: {
        journey: snap,
        docked: true,
      },
    })

    expect(wrapper.text()).toContain('旅途紀事')
    expect(wrapper.text()).toContain('陷在泥裡的馬車')
    expect(wrapper.text()).toContain('繞道而行')
    expect(wrapper.text()).toContain('旅行結束後統一發給 AI 撰寫正文')

    // Toggle collapse
    await wrapper.find('.log-toggle-btn').trigger('click')
    expect(wrapper.find('.log-toggle-btn').text()).toContain('展開')
    await wrapper.find('.log-toggle-btn').trigger('click')
    expect(wrapper.find('.log-toggle-btn').text()).toContain('收起')

    wrapper.unmount()
  })

  it('uses a lowered daily 4% formal event trigger rate with per-trip cap & 3-cell spacing', () => {
    expect(DAILY_ROAD_EVENT_CHANCE).toBe(0.04)
    let totalDays = 0
    let formalTriggered = 0
    for (let seed = 100; seed < 260; seed++) {
      const game = setupTraveler(seed)
      game.travel('snowridge')
      const cells = game.state!.areas![ROAD_KEY]!.cells
      let regularPopupsInTrip = 0
      let lastRegularIdx = -99
      cells.forEach((c, idx) => {
        if (!c.road || c.kind === 'waypoint' || c.kind === 'arrive') return
        totalDays++
        if (c.kind === 'encounter' || (c.kind === 'event' && c.event?.tier !== 'special')) {
          formalTriggered++
          if (c.kind === 'encounter' || c.event?.tier === 'normal' || c.event?.tier === 'advanced') {
            regularPopupsInTrip++
            expect(idx - lastRegularIdx).toBeGreaterThanOrEqual(3)
            lastRegularIdx = idx
          }
        }
      })
      expect(regularPopupsInTrip).toBeLessThanOrEqual(2)
    }
    const empiricalRate = formalTriggered / Math.max(1, totalDays)
    expect(totalDays).toBeGreaterThan(500)
    // Lowered 4% base daily + 3-cell spacing & 2-popup regular cap (statistical band 1.0%..7.5%)
    expect(empiricalRate).toBeGreaterThan(0.01)
    expect(empiricalRate).toBeLessThan(0.075)
  })

  it('counts down encounter decision timer and auto-bypasses to resume marching when time expires', () => {
    const game = setupTraveler(55)
    game.travel('dawnlight')
    const state = game.state!
    const roadArea = state.areas![ROAD_KEY]!
    roadArea.cells[1] = {
      ...roadArea.cells[1]!,
      kind: 'event',
      event: { tier: 'normal', template: 'stuck_wagon' },
      group: undefined,
    }
    for (let i = 2; i < roadArea.cells.length - 1; i++) {
      if (roadArea.cells[i]!.kind !== 'waypoint') {
        roadArea.cells[i] = { ...roadArea.cells[i]!, kind: 'road', event: undefined, group: undefined }
      }
    }

    const ctrl = useFastTravelController()
    // Advance until encounter popup appears
    for (let step = 0; step < 30 && !ctrl.activeEncounter.value; step++) {
      ctrl.tickFastTravel(0.08, { wx: -55, wz: -20 })
    }
    expect(ctrl.activeEncounter.value).not.toBeNull()
    expect(ctrl.encounterCountdownLeft.value).toBeGreaterThan(ENCOUNTER_DECISION_SECONDS - 0.5)

    // Render countdown bar inside WorldTravelEventCard
    const card = mount(WorldTravelEventCard, {
      props: {
        encounter: ctrl.activeEncounter.value,
        countdownRatio: ctrl.encounterCountdownRatio.value,
        countdownSeconds: ctrl.encounterCountdownLeft.value,
        docked: true,
      },
    })
    expect(card.text()).toContain('抉擇倒計時')
    expect(card.text()).toContain('秒')
    card.unmount()

    // Let full countdown elapse without clicking -> auto bypasses and resumes marching!
    const ticksNeeded = Math.ceil((ENCOUNTER_DECISION_SECONDS + 0.5) / 0.08)
    for (let i = 0; i < ticksNeeded && ctrl.activeEncounter.value; i++) {
      ctrl.tickFastTravel(0.08, { wx: -55, wz: -20 })
    }
    expect(ctrl.activeEncounter.value).toBeNull()
    expect(state.position!.x).toBe(1)
    expect(state.road!.log!.some((item) => item.badge === '逾時略過')).toBe(true)
  })

  it('rolls preset ambient activities (including real companion names) in the top clock and sends them to AI at journey end', async () => {
    expect(TRAVEL_ACTIVITY_POOL.length).toBeGreaterThanOrEqual(45)

    const game = setupTraveler(77)
    const amber = npcRecord(game.state!, 'npc_amber')!
    joinParty(game.state!, amber, 'voluntary')

    // Direct pool check with Amber in party
    const compLine = pickTravelActivity({
      companions: ['琥珀'],
      mode: 'road',
      worldHour: 14,
      random: () => 0.0, // picks companion pool index 0 -> '正在和琥珀聊天打趣'
    })
    expect(compLine).toContain('琥珀')

    game.travel('dawnlight')
    const state = game.state!
    const roadArea = state.areas![ROAD_KEY]!
    for (let i = 1; i < roadArea.cells.length - 1; i++) {
      if (roadArea.cells[i]!.kind !== 'waypoint') {
        roadArea.cells[i] = { ...roadArea.cells[i]!, kind: 'road', event: undefined, group: undefined }
      }
    }

    const ctrl = useFastTravelController()
    expect(ctrl.currentAmbientActivity.value.length).toBeGreaterThan(0)

    // Render top clock and verify the ambient activity appears in the exact .recent-line slot
    const clock = mount(WorldTravelTopClock, {
      props: {
        journey: ctrl.journey.value,
        speedMode: ctrl.speedMode.value,
        paused: false,
        slowingForEvent: false,
        followingCamera: true,
        ambientActivity: ctrl.currentAmbientActivity.value,
        ambientKey: ctrl.ambientActivitySeq.value,
      },
    })
    expect(clock.find('.recent-line').text()).toContain(ctrl.currentAmbientActivity.value)
    clock.unmount()

    // March all the way to destination -> multiple ambient activities roll & record without calling AI mid-trip
    for (let step = 0; step < 300 && state.road; step++) {
      ctrl.tickFastTravel(0.08, { wx: -45, wz: -18 })
    }
    await vi.waitFor(() => {
      expect(streamCalls.length).toBe(1)
    })

    const travelReport = [...state.reports].reverse().find((r) => r.kind === 'travel')!
    const ajv = new Ajv2020({ allErrors: true })
    const validate = ajv.compile(reportSchema)
    expect(validate(travelReport), JSON.stringify(validate.errors)).toBe(true)

    // Verify rolled ambient activities are sent in the unified AI prompt
    const sentUserPrompt = streamCalls[0]!.prompt.user
    expect(sentUserPrompt).toContain('沿途日常片段')
  })
})

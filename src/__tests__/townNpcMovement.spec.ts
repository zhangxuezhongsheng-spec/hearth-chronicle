import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { areaOf, npcCell, syncTownNpcMovement, initializeWorldPopulation } from '@/engine/population'
import { getArea } from '@/engine/grid'
import { createNpcMovement } from '@/engine/npcMovement'
import { npcTransitEdges } from '@/engine/npcTransit'
import { npcScheduleBoundaryMinutes, resolveNpcSchedule } from '@/engine/npcSchedule'
import type { NpcRecord } from '@/engine/types'

describe('town NPC persistent movement integration', () => {
  it('covers every minute-level venue boundary across schedule archetypes', () => {
    const tags = ['slave', 'performer', 'prostitute', 'royal', 'noble', 'merchant', 'priest', 'child', 'guard', 'blacksmith', 'scholar', 'hunter', 'thief', 'traveler', '']
    for (const kind of ['adventurer', 'commoner'] as const) for (const tag of tags) for (const day of [1, 3, 10]) {
      const rec = { id: `boundary_${kind}_${tag}_${day}`, kind, class: tag === 'performer' ? 'bard' : 'fighter', tags: tag ? [tag] : [] }
      const boundaries = new Set(npcScheduleBoundaryMinutes(rec, day))
      let previous = resolveNpcSchedule(rec, { day, hour: 0, minute: 0 }).venue
      for (let m = 1; m < 1440; m++) {
        const venue = resolveNpcSchedule(rec, { day, hour: Math.floor(m / 60), minute: m % 60 }).venue
        if (venue !== previous) expect(boundaries.has(m), `${rec.id} minute ${m}`).toBe(true)
        previous = venue
      }
    }
  }, 30000)
  it('profiles a full population for an ordinary game-minute', () => {
    const state = newGame({ name: 'test', race: 'human', classId: 'fighter', seed: 21, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    const t0 = performance.now()
    syncTownNpcMovement(state)
    const init = performance.now() - t0
    state.time.minute++
    const t1 = performance.now()
    syncTownNpcMovement(state)
    const step = performance.now() - t1
    state.time.minute++
    const t1b = performance.now()
    syncTownNpcMovement(state)
    const warmStep = performance.now() - t1b
    const [id, movement] = Object.entries(state.npcMovement ?? {})[0]!
    const original = state.npcs[id]!
    for (let i = Object.keys(state.npcMovement ?? {}).length; i < 200; i++) {
      const copyId = `perf_${i}`
      state.npcs[copyId] = { ...original, id: copyId }
      state.npcMovement![copyId] = structuredClone(movement)
    }
    state.time.day++
    const t2 = performance.now()
    syncTownNpcMovement(state)
    const day = performance.now() - t2
    const managed = Object.keys(state.npcMovement ?? {}).length
    const journeys = Object.keys(state.npcJourneys ?? {}).length
    console.info(`town movement: init ${init.toFixed(1)}ms, firstMin ${step.toFixed(1)}ms, warmMin ${warmStep.toFixed(1)}ms, day/200 ${day.toFixed(1)}ms, managed ${managed}, journeys ${journeys}`)
    expect(managed + journeys).toBeGreaterThanOrEqual(200)
  }, 30000)
  it('crosses a real tavern link only after time advances', () => {
    const state = newGame({ name: 'test', race: 'human', classId: 'fighter', seed: 21, birthplace: 'dawnlight' })
    const rec = { id: 'tavern_test', name: 'test', race: 'human', gender: 'male', class: 'fighter', hire_cc: 0, personality: '', kind: 'adventurer', level: 1, location: 'dawnlight', haunts: [{ location: 'dawnlight', zone: 'town', weight: 1 }] } as NpcRecord
    state.npcs = { [rec.id]: rec }
    const minute = Array.from({ length: 1440 }, (_, i) => i).find((m) => resolveNpcSchedule(rec, { day: 3, hour: Math.floor(m / 60), minute: m % 60 }).venue === 'tavern')!
    state.time = { day: 3, hour: Math.floor(minute / 60), minute: minute % 60 }
    const gate = getArea(state, 'dawnlight/gate'), tavern = getArea(state, 'dawnlight/tavern_in')
    const edge = npcTransitEdges([gate, tavern]).find((e) => e.from.area === gate.key && e.to.area === tavern.key)!
    expect(edge).toBeDefined()
    state.npcMovement = { [rec.id]: createNpcMovement(edge.from, 3 * 1440 + minute) }
    syncTownNpcMovement(state)
    expect(state.npcMovement[rec.id]!.position).toEqual(edge.from)
    state.time = { day: 3, hour: Math.floor((minute + 1) / 60), minute: (minute + 1) % 60 }
    syncTownNpcMovement(state)
    expect(state.npcMovement[rec.id]!.position.area).toBe(tavern.key)
    expect(areaOf(state, rec)).toBe(tavern.key)
    const p = state.npcMovement[rec.id]!.position
    expect(npcCell(state, rec, tavern)).toEqual({ x: Math.floor(p.x), y: Math.floor(p.y) })
  })
  it('keeps the authoritative position across schedule changes and save/load', () => {
    const state = newGame({ name: 'test', race: 'human', classId: 'fighter', seed: 21, birthplace: 'dawnlight' })
    state.time = { day: 3, hour: 9, minute: 0 }
    const rec = { id: 'movement_test', name: 'test', race: 'human', gender: 'male', class: 'fighter', hire_cc: 0, personality: '', kind: 'commoner', level: 1, location: 'dawnlight', haunts: [{ location: 'dawnlight', zone: 'town', weight: 1 }] } as NpcRecord
    state.npcs = { [rec.id]: rec }
    const area = getArea(state, 'dawnlight/gate')
    const cell = area.cells.findIndex((c) => c.kind === 'floor' || c.kind === 'plaza')
    const position = { area: area.key, x: cell % area.width + 0.5, y: Math.floor(cell / area.width) + 0.5 }
    state.npcMovement = { [rec.id]: createNpcMovement(position, 3 * 1440 + 540) }
    const playerBefore = JSON.stringify({ position: state.position, party: state.party })
    syncTownNpcMovement(state)
    expect(areaOf(state, rec)).toBe(area.key)
    expect(npcCell(state, rec, area)).toEqual({ x: Math.floor(position.x), y: Math.floor(position.y) })
    expect(JSON.stringify({ position: state.position, party: state.party })).toBe(playerBefore)
    const saved = JSON.parse(JSON.stringify(state)) as typeof state
    saved.time.minute++
    syncTownNpcMovement(saved)
    const p = saved.npcMovement![rec.id]!.position
    expect(areaOf(saved, rec)).toBe(p.area)
    expect(npcCell(saved, rec, getArea(saved, p.area))).toEqual({ x: Math.floor(p.x), y: Math.floor(p.y) })
  })
})

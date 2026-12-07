import { describe, expect, it } from 'vitest'
import { geography } from '@/engine/data'
import { enterLocation, getArea } from '@/engine/grid'
import { createNpcMovement } from '@/engine/npcMovement'
import { planNpcJourney } from '@/engine/npcJourney'
import {
  allNpcs, areaOf, initializeWorldPopulation, npcCell, settlementGatePosition,
  syncWorldNpcMovement, whereaboutsText,
} from '@/engine/population'
import { advanceTime, newGame } from '@/engine/state'
import type { NpcRecord } from '@/engine/types'

function findRoadPair(): { from: string; to: string; days: number } {
  for (const r of geography.routes) {
    if (r.mode !== 'road') continue
    const a = geography.locations.find((l) => l.id === r.a && l.type !== 'dungeon')
    const b = geography.locations.find((l) => l.id === r.b && l.type !== 'dungeon')
    if (a && b) return { from: a.id, to: b.id, days: r.days[1] }
  }
  throw new Error('No road-connected settlement pair found')
}

describe('world cross-city migration and clock dispatch', () => {
  it('walks physically to origin gate before departing, travels on road, lands at destination gate, and conserves population', () => {
    const pair = findRoadPair()
    const state = newGame({ name: 'Trav', race: 'human', classId: 'fighter', seed: 11, birthplace: pair.from })
    enterLocation(state)
    state.time = { day: 3, hour: 9, minute: 0 }

    const originGate = settlementGatePosition(state, pair.from)!
    const destGate = settlementGatePosition(state, pair.to)!
    expect(originGate).not.toBeNull()
    expect(destGate).not.toBeNull()
    expect(planNpcJourney(pair.from, pair.to)).not.toBeNull()

    // Start NPC inside origin town at a walkable cell AWAY from the gate so they must physically walk there first.
    const gateArea = getArea(state, originGate.area)
    const startIdx = gateArea.cells.findIndex((c, i) => {
      const x = i % gateArea.width + 0.5
      const y = Math.floor(i / gateArea.width) + 0.5
      return (c.kind === 'floor' || c.kind === 'plaza') && Math.hypot(x - originGate.x, y - originGate.y) >= 3
    })
    expect(startIdx).toBeGreaterThanOrEqual(0)
    const startPos = {
      area: gateArea.key,
      x: startIdx % gateArea.width + 0.5,
      y: Math.floor(startIdx / gateArea.width) + 0.5,
    }

    const rec: NpcRecord = {
      id: 'migrator_1',
      name: '行腳商',
      race: 'human',
      gender: 'male',
      kind: 'commoner',
      level: 2,
      location: pair.from,
      hire_cc: 0,
      personality: '',
      haunts: [{ location: pair.to, zone: 'town', weight: 1 }],
    }
    state.npcs = { [rec.id]: rec }
    state.rosters = {
      [pair.from]: { members: [rec.id], day: 3 },
      [pair.to]: { members: [], day: 3 },
    }
    state.npcMovement = {
      [rec.id]: createNpcMovement(startPos, 3 * 1440 + 9 * 60),
    }

    const playerBefore = JSON.stringify({ position: state.position, party: state.party })

    // Advance 1 minute: NPC starts walking toward the gate, must NOT have teleported onto the road yet.
    advanceTime(state, 1 / 60)
    expect(state.npcJourneys?.[rec.id]).toBeUndefined()
    expect(state.npcMovement?.[rec.id]?.position.area).toBe(originGate.area)
    expect(areaOf(state, rec)).toBe(originGate.area)

    // Advance enough time in town to walk to the gate and depart onto the road (3 hours = 21.6 tiles > map distance).
    advanceTime(state, 3)
    expect(state.npcJourneys?.[rec.id]).toBeDefined()
    expect(state.npcMovement?.[rec.id]).toBeUndefined()
    expect(areaOf(state, rec)).toBeUndefined()
    expect(npcCell(state, rec, gateArea)).toBeNull()
    expect(whereaboutsText(state, rec)).toContain('途中')

    // Save/load JSON round-trip mid-journey preserves exact state.
    const reloaded = JSON.parse(JSON.stringify(state)) as typeof state
    // Advance past full road duration so NPC arrives at destination gate even though player is still in pair.from.
    advanceTime(reloaded, (pair.days + 2) * 24)

    expect(reloaded.npcJourneys?.[rec.id]).toBeUndefined()
    expect(reloaded.npcMovement?.[rec.id]).toBeDefined()
    expect(reloaded.npcMovement![rec.id]!.position).toEqual(destGate)
    expect(reloaded.npcs[rec.id]!.location).toBe(pair.to)

    // Roster conservation: moved atomically from origin to destination without duplicates or loss.
    expect(reloaded.rosters![pair.from]!.members).not.toContain(rec.id)
    expect(reloaded.rosters![pair.to]!.members).toContain(rec.id)
    expect(reloaded.position).toEqual(JSON.parse(playerBefore).position)
    expect(reloaded.party.map((m) => m.id)).toEqual(JSON.parse(playerBefore).party.map((m: { id: string }) => m.id))
  })

  it('refuses non-road cross-city travel and handles malformed/legacy save entries safely', () => {
    const state = newGame({ name: 'Safe', race: 'human', classId: 'fighter', seed: 19, birthplace: 'dawnlight' })
    enterLocation(state)
    state.time = { day: 2, hour: 10, minute: 0 }

    // Find a settlement NOT reachable by ordinary road from dawnlight.
    const unreachable = geography.locations.find((l) => l.type !== 'dungeon' && l.id !== 'dawnlight' && !planNpcJourney('dawnlight', l.id))
    expect(unreachable).toBeDefined()

    const gate = settlementGatePosition(state, 'dawnlight')!
    const rec: NpcRecord = {
      id: 'no_road_npc',
      name: '遠客',
      race: 'human',
      gender: 'female',
      kind: 'commoner',
      level: 1,
      location: 'dawnlight',
      hire_cc: 0,
      personality: '',
      haunts: [{ location: unreachable!.id, zone: 'town', weight: 1 }],
    }
    state.npcs = { [rec.id]: rec }
    state.npcMovement = {
      [rec.id]: createNpcMovement(gate, 2 * 1440 + 10 * 60),
      // Malformed movement entry from a broken save must not crash.
      corrupt_move: { position: { area: 'nonexistent', x: NaN, y: 0 }, target: { area: 'nonexistent', x: 0, y: 0 }, status: 'moving', updatedAt: 0 },
    }
    state.npcJourneys = {
      // Malformed journey entry from a broken save must not crash or teleport.
      corrupt_journey: { npcId: '', origin: 'x', destination: 'y', destinationGate: '', legs: [], legIndex: 0, remainingDays: -1, lastDay: NaN, status: 'travelling' },
    }

    expect(() => advanceTime(state, 6)).not.toThrow()
    expect(state.npcJourneys?.[rec.id]).toBeUndefined()
    expect(state.npcMovement?.[rec.id]?.position).toEqual(gate)
  })

  it('keeps end-to-end advanceTime clock dispatch under 50ms per ordinary minute with full world population', () => {
    const state = newGame({ name: 'Perf', race: 'human', classId: 'fighter', seed: 21, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    enterLocation(state)
    syncWorldNpcMovement(state)
    // Warm up JIT and first movement step
    advanceTime(state, 1 / 60)
    advanceTime(state, 1 / 60)

    const samples: number[] = []
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now()
      advanceTime(state, 1 / 60)
      samples.push(performance.now() - t0)
    }
    samples.sort((a, b) => a - b)
    const median = samples[Math.floor(samples.length / 2)]!
    const p95 = samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1)]!
    console.info(`clock dispatch advanceTime(1min) across ${allNpcs(state).length} world NPCs: median ${median.toFixed(1)}ms, p95 ${p95.toFixed(1)}ms`)
    expect(median).toBeLessThan(50)
  })
})

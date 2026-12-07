import { describe, expect, it } from 'vitest'
import { advanceNpcJourney, npcJourneyPosition, planNpcJourney, startNpcJourney, type JourneyMap } from '../engine/npcJourney'

const map: JourneyMap = {
  locations: ['a', 'b', 'c', 'isolated'].map((id) => ({ id, type: 'town' })),
  routes: [
    { a: 'a', b: 'b', days: [1, 2], mode: 'road' },
    { a: 'b', b: 'c', days: [3, 3], mode: 'sea' },
  ],
}
const options = { npcId: 'npc', origin: 'a', destination: 'c', atGate: { location: 'a', gate: 'west' }, destinationGate: 'east', day: 10 }

describe('NPC journey', () => {
  it('requires an explicit departure at the origin gate and an actual route', () => {
    expect(startNpcJourney({ ...options, atGate: { location: 'b', gate: 'x' } }, map)).toBeNull()
    expect(startNpcJourney({ ...options, destination: 'isolated' }, map)).toBeNull()
    expect(startNpcJourney({ ...options, destination: 'a' }, map)).toBeNull()
    expect(planNpcJourney('c', 'a', map)).toBeNull()
    expect(planNpcJourney('c', 'a', map, () => true)?.map((leg) => leg.mode)).toEqual(['sea', 'road'])
    expect(planNpcJourney('c', 'a', map, (_route, from) => from !== 'c')).toBeNull()
  })
  it('tracks each real edge, survives serialization and waits at the destination gate', () => {
    const start = startNpcJourney(options, map, () => true)!
    expect(npcJourneyPosition(start)).toEqual({ kind: 'road', from: 'a', to: 'b', mode: 'road', remainingDays: 2 })
    const first = advanceNpcJourney(start, 11)
    expect(first.remainingDays).toBe(1)
    expect(start.remainingDays).toBe(2)
    const restored = JSON.parse(JSON.stringify(first))
    const second = advanceNpcJourney(restored, 12.5)
    expect(npcJourneyPosition(second)).toEqual({ kind: 'road', from: 'b', to: 'c', mode: 'sea', remainingDays: 2.5 })
    const arrived = advanceNpcJourney(second, 20)
    expect(npcJourneyPosition(arrived)).toEqual({ kind: 'gate', location: 'c', gate: 'east' })
    expect(advanceNpcJourney(arrived, 21).status).toBe('waiting_at_gate')
    expect(() => advanceNpcJourney(second, 12)).toThrow(RangeError)
  })
  it('uses real default geography and supports zero-day legs without hanging', () => {
    expect(planNpcJourney('soriel', 'rivervale')).toEqual([{ from: 'soriel', to: 'rivervale', days: 2, mode: 'road' }])
    const zero: JourneyMap = { locations: map.locations, routes: [{ a: 'a', b: 'b', days: [0, 0], mode: 'road' }, { a: 'b', b: 'c', days: [1, 1], mode: 'trail' }] }
    const started = startNpcJourney(options, zero, () => true)!
    expect(npcJourneyPosition(advanceNpcJourney(started, 10))).toEqual({ kind: 'road', from: 'b', to: 'c', mode: 'trail', remainingDays: 1 })
  })
  it('converts half-day journeys to six elapsed hours like player travel', () => {
    const half: JourneyMap = { locations: map.locations, routes: [{ a: 'a', b: 'c', days: [0.5, 0.5], mode: 'road' }] }
    const journey = startNpcJourney(options, half)!
    expect(journey.remainingDays).toBe(0.25)
    expect(advanceNpcJourney(journey, 10.249).status).toBe('travelling')
    expect(advanceNpcJourney(journey, 10.25).status).toBe('waiting_at_gate')
  })
  it('never routes through dungeons or invalid edges', () => {
    const invalid: JourneyMap = { locations: [...map.locations, { id: 'd', type: 'dungeon' }], routes: [
      { a: 'a', b: 'd', days: [0, 0], mode: 'trail' }, { a: 'd', b: 'c', days: [0, 0], mode: 'trail' },
      { a: 'a', b: 'c', days: null, mode: 'road' },
    ] }
    expect(planNpcJourney('a', 'c', invalid)).toBeNull()
  })
})

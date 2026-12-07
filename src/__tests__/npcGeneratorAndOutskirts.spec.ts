import { describe, expect, it } from 'vitest'
import { enterLocation, goOutskirts } from '@/engine/grid'
import { createNpcGenBatch, generateEventNpc, generateWorldNpc } from '@/engine/npcGenerator'
import { areaOf, initializeWorldPopulation, peopleHere, syncWorldNpcMovement } from '@/engine/population'
import { Rng } from '@/engine/rng'
import { advanceTime, newGame } from '@/engine/state'

describe('random NPC generator engine and Dawnlight outskirts activity', () => {
  it('generates persistent event NPCs that join rosters and subsequently follow world schedules/movement', () => {
    const state = newGame({ name: 'Gen', race: 'human', classId: 'fighter', seed: 12, birthplace: 'rivervale' })
    state.rosters = { rivervale: { members: [], day: 1 } }
    enterLocation(state)

    const batch = createNpcGenBatch(state)
    const rng = new Rng(99)
    const generated = Array.from({ length: 12 }, () => generateWorldNpc(state, rng, { location: 'rivervale', kind: 'adventurer', batch }))
    const r2 = generateEventNpc(state, rng, { location: 'rivervale', kind: 'adventurer', levelCap: 3, batch })

    expect(new Set([...generated, r2].map((r) => r.name)).size).toBe(13)
    expect(generated[0]!.haunts?.length).toBeGreaterThan(0)
    expect(r2.haunts?.length).toBeGreaterThan(0)
    expect(r2.level).toBeLessThanOrEqual(3)
    expect(state.rosters.rivervale!.members).toContain(generated[0]!.id)
    expect(state.rosters.rivervale!.members).toContain(r2.id)

    // Newly generated event NPC seamlessly joins persistent town movement without teleporting.
    const dayInTown = Array.from({ length: 30 }, (_, i) => i + 1).find((d) => {
      state.time = { day: d, hour: 12, minute: 0 }
      return areaOf(state, r2)?.startsWith('rivervale/')
    })!
    expect(dayInTown).toBeDefined()
    state.time = { day: dayInTown, hour: 12, minute: 0 }
    syncWorldNpcMovement(state)
    expect(state.npcMovement?.[r2.id]).toBeDefined()
    expect(areaOf(state, r2)).toBe(state.npcMovement![r2.id]!.position.area)
  })

  it('walks Dawnlight adventurers out through the real city gate into outskirts during hunting hours and back by evening', () => {
    const state = newGame({ name: 'Outskirts', race: 'human', classId: 'fighter', seed: 4, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    enterLocation(state)
    syncWorldNpcMovement(state)

    // Morning -> afternoon hunting hours: NPCs walk through dawnlight/gate into dawnlight/outskirts.
    for (let h = 0; h < 6; h++) advanceTime(state, 1) // Day 1 15:00
    goOutskirts(state)
    const afternoonHere = peopleHere(state)
    expect(afternoonHere.length).toBeGreaterThanOrEqual(10)
    // Every managed NPC in outskirts is physically tracked in dawnlight/outskirts.
    const managedInOutskirts = afternoonHere.filter((p) => state.npcMovement?.[p.rec.id]?.position.area === 'dawnlight/outskirts')
    expect(managedInOutskirts.length).toBeGreaterThanOrEqual(8)

    // Evening 20:00: adventurers walk back through outskirts exit -> town gate into town!
    for (let h = 0; h < 5; h++) advanceTime(state, 1) // Day 1 20:00
    const eveningHere = peopleHere(state)
    expect(eveningHere.length).toBeLessThan(afternoonHere.length / 2)
  })
})

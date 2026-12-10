import { describe, expect, it } from 'vitest'
import { geography } from '@/engine/data'
import { newGame } from '@/engine/state'
import { allNpcs, initializeWorldPopulation } from '@/engine/population'
import { prebuildTradeStaff } from '@/engine/trade'
import { initializeMarketPopulation } from '@/engine/companions'

describe('world population budget', () => {
  it('creates a balanced Plan A population (~2,000-2,300) across 32 settlements with varied city sizes', () => {
    const state = newGame({ name: 'Budget', race: 'human', classId: 'fighter', seed: 4, birthplace: 'soriel' })
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)
    const blackMarketAdded = initializeMarketPopulation(state, 22)

    const settlements = geography.locations.filter((l) => l.type !== 'dungeon')
    const population = allNpcs(state)
    const rosterMembers = Object.values(state.rosters ?? {}).flatMap((roster) => roster.members)
    const avgPerCity = rosterMembers.length / settlements.length
    const firstIds = population.map((npc) => npc.id).sort()
    const firstCount = population.length

    expect(settlements).toHaveLength(33)
    expect(blackMarketAdded).toBeGreaterThanOrEqual(0)
    expect(avgPerCity).toBeGreaterThanOrEqual(55)
    expect(avgPerCity).toBeLessThanOrEqual(80)
    expect(firstCount).toBeGreaterThanOrEqual(1_900)
    expect(firstCount).toBeLessThanOrEqual(2_700)
    // Cities have varied scales: major capitals > cities > towns > villages > outposts.
    expect(state.rosters!.dawnlight!.members.length).toBeGreaterThanOrEqual(110)
    expect(state.rosters!.albena!.members.length).toBeGreaterThan(state.rosters!.rivervale!.members.length)
    expect(state.rosters!.rivervale!.members.length).toBeGreaterThan(state.rosters!.windhammer!.members.length)
    expect(state.rosters!.windhammer!.members.length).toBeGreaterThan(state.rosters!.snowridge!.members.length)
    expect(new Set(rosterMembers).size).toBe(rosterMembers.length)

    // Re-running initialization is idempotent and cannot make replacement residents.
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)
    expect(initializeMarketPopulation(state, 100)).toBe(0)
    expect(allNpcs(state).map((npc) => npc.id).sort()).toEqual(firstIds)
    expect(allNpcs(state)).toHaveLength(firstCount)
  })
})

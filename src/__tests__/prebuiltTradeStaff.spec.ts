import { describe, expect, it } from 'vitest'
import { geography } from '@/engine/data'
import { newGame } from '@/engine/state'
import { initializeWorldPopulation } from '@/engine/population'
import { availableKeeper, ensureAreaKeepers, guildClerkFor, keeperFor, prebuildTradeStaff, shopState } from '@/engine/trade'
import { canNegotiate, startNegotiation } from '@/engine/negotiation'

const game = () => {
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 37, birthplace: 'rhineburg' })
  initializeWorldPopulation(state)
  return state
}

describe('prebuilt trade staff', () => {
  it('prebuilds by reusing roster residents, without increasing population or moving anyone', () => {
    const state = game()
    const count = Object.keys(state.npcs ?? {}).length
    const positions = JSON.stringify(Object.fromEntries(Object.entries(state.npcs ?? {}).map(([id, r]) => [id, { area: r.area, position: r.position, at: r.at }])))
    const rng = state.rngState
    prebuildTradeStaff(state)
    expect(state.rngState).toBe(rng)
    expect(Object.keys(state.npcs ?? {}).length).toBe(count)
    expect(JSON.stringify(Object.fromEntries(Object.entries(state.npcs ?? {}).map(([id, r]) => [id, { area: r.area, position: r.position, at: r.at }])))).toBe(positions)
    const smithyKeeper = availableKeeper(state, 'smithy')
    expect(smithyKeeper).toBeTruthy()
    expect(keeperFor(state, 'smithy')).toBe(smithyKeeper)
    expect(guildClerkFor(state)).toBeTruthy()
  })

  it('does not allocate one resident to multiple facilities', () => {
    const state = game()
    prebuildTradeStaff(state)
    const workers = Object.values(state.npcs ?? {}).filter((r) => r.keeper || r.spot === 'guild')
    expect(new Set(workers.map((r) => r.id)).size).toBe(workers.length)
  })

  it('does not add waystation staff or alter anyone\'s position, and serves only if keeper is physically at waystation', () => {
    const state = game()
    const route = geography.routes[0]!
    state.road = { from: route.a, to: route.b } as NonNullable<typeof state.road>
    state.side = { area: 'side/waystation' } as NonNullable<typeof state.side>
    const beforeCount = Object.keys(state.npcs ?? {}).length
    const before = JSON.stringify(Object.fromEntries(Object.entries(state.npcs ?? {}).map(([id, r]) => [id, { area: r.area, position: r.position, at: r.at }])))
    prebuildTradeStaff(state)
    expect(Object.keys(state.npcs ?? {}).length).toBe(beforeCount)
    expect(JSON.stringify(Object.fromEntries(Object.entries(state.npcs ?? {}).map(([id, r]) => [id, { area: r.area, position: r.position, at: r.at }])))).toBe(before)
    expect(availableKeeper(state, 'general')).toBeUndefined()
    // When a pre-existing waystation keeper is physically stationed at side/waystation, service is available.
    const ends = [route.a, route.b].sort()
    const wsId = `keeper_ws_${ends.join('_')}_general`
    state.npcs[wsId] = { id: wsId, name: '驛站店主', race: 'human', gender: 'male', kind: 'commoner', level: 2, location: ends[0]!, hire_cc: 0, personality: '', at: { area: 'side/waystation', x: 1, y: 1, until: 999 } }
    expect(availableKeeper(state, 'general')).toBe(wsId)
  })

  it('reuses a suitable existing local worker without changing their position', () => {
    const state = game()
    const resident = Object.values(state.npcs ?? {}).find((r) => r.location === state.location && !r.dead && !state.party.some((p) => p.id === r.id))!
    resident.spot = 'smithy'
    resident.tags = [...(resident.tags ?? []), 'merchant']
    const before = JSON.stringify({ area: resident.area, position: resident.position, at: resident.at })
    expect(availableKeeper(state, 'smithy')).toBe(resident.id)
    expect(JSON.stringify({ area: resident.area, position: resident.position, at: resident.at })).toBe(before)
  })

  it('old saves with no eligible staff fail safely without creating NPCs', () => {
    const state = game()
    state.npcs = {}
    state.rosters = {}
    const count = Object.keys(state.npcs).length
    expect(availableKeeper(state, 'smithy')).toBeUndefined()
    expect(() => ensureAreaKeepers(state, { indoor: true, cells: [{ kind: 'smithy' }] })).not.toThrow()
    expect(canNegotiate(state, 'shop_discount', { shop: 'smithy' })).toBe('這間店目前沒有店員')
    expect(() => keeperFor(state, 'smithy')).toThrow('沒有店員')
    expect(() => shopState(state, 'smithy')).toThrow('沒有店員')
    expect(Object.keys(state.npcs)).toHaveLength(count)
  })
})

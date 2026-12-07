import { afterEach, describe, expect, it, vi } from 'vitest'
import { acceptPartyOffer, initializeMarketPopulation, marketStock, offerSelf, waitForParty } from '@/engine/companions'
import { slaveryRules, tagDef } from '@/engine/data'
import { enterLocation, getArea, standOn, type CellKind } from '@/engine/grid'
import { enterUnderworld } from '@/engine/underworld'
import { generateNpc, npcKind } from '@/engine/npcs'
import * as population from '@/engine/population'
import * as squads from '@/engine/squads'
import { newGame, withRng } from '@/engine/state'

function game(seed = 1) {
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed })
  state.location = 'albena'
  enterLocation(state)
  state.npcs = {}
  return state
}
function person(state: ReturnType<typeof game>, tags: string[] = []) {
  return withRng(state, (rng) => generateNpc(state, rng, { tags }, 'fixture'))
}
afterEach(() => vi.restoreAllMocks())

describe('companions use existing people', () => {
  it('initializes only bounded once-only black market residents at real nearby floor cells', () => {
    const state = game()
    const count = initializeMarketPopulation(state, 100)
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThanOrEqual(100)
    expect(Object.keys(state.npcs!)).toHaveLength(count)
    expect(state.markets?.['albena/public']).toBeUndefined()
    const listings = state.markets!['albena/black']!.stock
    expect(listings.length).toBeGreaterThan(0)
    for (const listing of listings) {
      const rec = state.npcs![listing.npc]!
      expect(rec.tags).toContain('slave')
      expect(rec.location).toBe('albena')
      expect(rec.at?.area).toBe('sm/sm_uw_albena')
      const area = getArea(state, rec.at!.area)
      expect(area.cells[rec.at!.y * area.width + rec.at!.x]!.kind).toBe('floor')
      expect(Math.max(Math.abs(rec.at!.x - 2), Math.abs(rec.at!.y - 1))).toBeLessThanOrEqual(2)
    }
    state.flags['underworld:albena'] = true
    standOn(state, 'tavern')
    enterUnderworld(state)
    expect(standOn(state, 'lm_uw_black_albena' as CellKind)).toBe(true)
    expect(marketStock(state, 'black').length).toBe(listings.length)
    expect(initializeMarketPopulation(state, 100)).toBe(0)
    expect(Object.keys(state.npcs!)).toHaveLength(count)
  })
  it('respects a tight world population budget without later refills', () => {
    const state = game()
    const made = initializeMarketPopulation(state, 2)
    expect(made).toBeGreaterThan(0)
    expect(made).toBeLessThanOrEqual(2)
    for (const market of Object.values(state.markets ?? {})) market.stock = []
    expect(initializeMarketPopulation(state, 100)).toBe(0)
    expect(Object.keys(state.npcs!)).toHaveLength(made)
  })

  it('keeps all three no-candidate paths safe without creating NPCs', () => {
    const state = game()
    expect(marketStock(state, 'public')).toEqual([])
    expect(waitForParty(state).outcome.result).toBe('neutral')
    expect(offerSelf(state, 'public').outcome.result).toBe('neutral')
    expect(Object.keys(state.npcs!)).toEqual([])
  })

  it('only retains valid existing local market listings and never creates stock', () => {
    vi.spyOn(population, 'presentHere').mockReturnValue(true)
    const state = game()
    const slave = person(state, ['slave'])
    const civilian = person(state)
    state.markets = { 'albena/public': { day: state.time.day - 1, stock: [
      { npc: slave.id, price_cc: 300, contract: 'combat' },
      { npc: civilian.id, price_cc: 300, contract: 'combat' },
    ] } }
    const before = Object.keys(state.npcs!)
    expect(marketStock(state, 'public').map((x) => x.npc)).toEqual([slave.id])
    expect(Object.keys(state.npcs!)).toEqual(before)
    slave.dead = true
    expect(marketStock(state, 'public')).toEqual([])
  })

  it('only offers a complete nearby squad and rechecks proximity before joining', () => {
    vi.spyOn(population, 'presentHere').mockReturnValue(true)
    const state = game()
    const leader = person(state)
    const member = person(state)
    const sq = { leader: leader.id, members: [member.id], name: '測試小隊', together: 1 }
    vi.spyOn(squads, 'squads').mockReturnValue([sq])
    vi.spyOn(squads, 'squadActive').mockReturnValue(true)
    state.party[0]!.attrs.cha = 30
    for (let i = 0; i < 100 && !state.partyOffers?.length; i++) waitForParty(state)
    const offer = state.partyOffers?.[0]
    expect(offer).toMatchObject({ leader: leader.id, members: [member.id] })
    expect(Object.keys(state.npcs!)).toHaveLength(2)
    vi.spyOn(population, 'presentHere').mockReturnValue(false)
    expect(() => acceptPartyOffer(state, offer!.id)).toThrow('不在附近')
    expect(state.party).toHaveLength(1)
  })

  it('uses an eligible existing buyer without creating a household or changing identity', () => {
    vi.spyOn(population, 'presentHere').mockReturnValue(true)
    const state = game()
    const buyer = person(state)
    const tag = Object.keys(slaveryRules.master_tags.tags).find((id) => id !== 'prostitute'
      && slaveryRules.master_tags.tags[id]!.public > 0
      && (tagDef(id)?.kinds ?? ['adventurer']).includes(npcKind(buyer))
      && slaveryRules.master_tags.kinds[npcKind(buyer)]?.market > 0)!
    expect(tag).toBeTruthy()
    buyer.tags = [tag]
    const before = { id: buyer.id, name: buyer.name, race: buyer.race, class: buyer.class, tags: [...buyer.tags] }
    state.party[0]!.attrs.cha = 30
    let success = false
    for (let i = 0; i < 100 && !success; i++) success = offerSelf(state, 'public').outcome.result === 'success'
    expect(success).toBe(true)
    expect(state.npcs![buyer.id]).toMatchObject(before)
    expect(Object.keys(state.npcs!)).toEqual([buyer.id])
  })
})

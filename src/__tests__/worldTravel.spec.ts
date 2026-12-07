import { describe, expect, it } from 'vitest'
import { enterLocation } from '@/engine/grid'
import { startJourney } from '@/engine/road'
import { newGame } from '@/engine/state'
import { openFor } from '@/engine/storyFlags'
import { shortestPath } from '@/engine/world'
import { evaluateWorldMapTravel } from '@/components/worldmap/worldTravel'

function makeState() {
  const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 7, birthplace: 'dawnlight' })
  enterLocation(state)
  state.money_cc = 2000
  return state
}

describe('evaluateWorldMapTravel', () => {
  it('allows direct travel from a settlement to a reachable city and embarks cleanly', () => {
    const state = makeState()
    const path = shortestPath(state.location, 'soriel', openFor(state))
    expect(path).toBeTruthy()
    const res = evaluateWorldMapTravel(state, 'soriel', path)
    expect(res.canTravel).toBe(true)
    expect(res.reason).toBe('')
    startJourney(state, 'soriel')
    expect(state.road?.to).toBe('soriel')
  })

  it('blocks when sea fare exceeds party money', () => {
    const state = makeState()
    state.money_cc = 0
    const path = shortestPath(state.location, 'tidehaven', openFor(state))
    expect(path).toBeTruthy()
    const res = evaluateWorldMapTravel(state, 'tidehaven', path)
    expect(res.totalFare).toBeGreaterThan(0)
    expect(res.canTravel).toBe(false)
    expect(res.reason).toContain('船資不足')
  })

  it('blocks when already on the road', () => {
    const state = makeState()
    const path = shortestPath(state.location, 'soriel', openFor(state))
    startJourney(state, 'soriel')
    const onRoad = evaluateWorldMapTravel(state, 'soriel', path)
    expect(onRoad.canTravel).toBe(false)
    expect(onRoad.reason).toContain('旅途中')
  })
})

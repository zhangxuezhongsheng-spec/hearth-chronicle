import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { currentArea, enterLocation, standOn } from '@/engine/grid'
import { ROAD_KEY } from '@/engine/road'
import { newGame } from '@/engine/state'
import { useGame } from '@/stores/game'

/** Store-level contract for a world-map controller: the UI must call the real store,
 * check canFreeMove before each step, and hand blocking events back to the player. */
function setup(origin = 'soriel') {
  const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 3, birthplace: 'soriel' })
  state.location = origin
  enterLocation(state)
  standOn(state, 'gate')
  state.money_cc = 2000
  state.guild!.rank = 'E'
  const game = useGame()
  game.state = state
  return game
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('world-map road walking: store contract', () => {
  it('charges sea fare at embarkation and refuses an unaffordable journey', () => {
    const game = setup('tidehaven')
    game.state!.money_cc = 49
    game.travel('coral_bay')
    expect(game.state!.road).toBeUndefined()
    expect(game.state!.money_cc).toBe(49)
    game.state!.money_cc = 90
    game.travel('coral_bay')
    expect(game.state!.road?.to).toBe('coral_bay')
    expect(game.state!.road?.fare).toBe(50)
    expect(game.state!.money_cc).toBe(40)
  })

  it('a single store move advances exactly one road cell and arrival is committed by the engine', () => {
    const game = setup()
    game.travel('rivervale')
    expect(game.state!.road).toBeDefined()
    // Make this deterministic; this test concerns movement and arrival, not the random event distribution.
    const area = game.state!.areas![ROAD_KEY]!
    for (const cell of area.cells) {
      if (cell.kind === 'event' || cell.kind === 'encounter') cell.kind = 'road'
      delete cell.event
      delete cell.group
    }
    const start = game.state!.position!.x
    game.move(1, 0)
    expect(game.state!.position!.x).toBe(start + 1)
    expect(game.state!.location).toBe('soriel')
    expect(game.state!.road!.hours).toBeGreaterThan(0)
    for (let i = 0; i < area.cells.length && game.state!.road; i++) {
      expect(game.canFreeMove()).toBe(true)
      game.move(1, 0)
    }
    expect(game.state!.road).toBeUndefined()
    expect(game.state!.location).toBe('rivervale')
    expect(currentArea(game.state!).kind).toBe('settlement')
    expect(game.state!.reports.at(-1)).toMatchObject({ kind: 'travel', outcome: { result: 'arrived' } })
  })

  it('a blocking story event prevents the controller from advancing past it', () => {
    const game = setup()
    game.travel('albena')
    const area = game.state!.areas![ROAD_KEY]!
    area.cells[1] = { ...area.cells[1]!, kind: 'event', event: { tier: 'special', story: 'overturned_wagon' } }
    const result = game.move(1, 0)
    expect(result?.report?.story?.status).toBe('started')
    expect(game.state!.position!.x).toBe(1)
    expect(game.state!.road).toBeDefined()
    expect(game.canFreeMove()).toBe(false)
    // Do not call game.move here: stopping and handing off is the controller's responsibility.
  })
})

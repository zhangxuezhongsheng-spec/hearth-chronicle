import { describe, expect, it } from 'vitest'
import { createDawnlightSandboxSave } from '@/engine/demoSave'
import { cellAt, crossLink, currentArea, currentCell, getArea, pathTo, placeAt, position, walkable } from '@/engine/grid'

// Street door coordinates and their expected indoor entrance/exit coordinates.
const doors = [
  [17, 20, 'tavern_in', 7, 10],
  [14, 20, 'inn_in', 5, 7],
  [22, 10, 'guild_in', 5, 7],
  [22, 25, 'tailor_in', 4, 6],
  [27, 12, 'jeweler_in', 4, 6],
  [4, 12, 'magic_in', 4, 6],
  [15, 11, 'temple_in', 5, 6],
  [26, 18, 'brothel_in', 5, 8],
  [13, 4, 'informant_in', 4, 6],
  [10, 25, 'tattoo_in', 4, 6],
  [4, 17, 'carver_in', 4, 6],
  [10, 10, 'bank_in', 5, 6],
  [14, 25, 'bathhouse_in', 5, 7],
] as const

// Outdoor open-front street workshops & shops served directly on dawnlight/gate.
const outdoorWorkshops = [
  [11, 28, 'shop'],
  [4, 26, 'smithy'],
  [21, 19, 'apothecary'],
  [17, 22, 'bakery'],
  [14, 22, 'butcher'],
  [17, 25, 'cobbler'],
  [21, 28, 'stable'],
] as const

describe('Dawnlight building door links', () => {
  it('covers 13 distinct indoor street doors plus 7 outdoor street workshops', () => {
    expect(doors).toHaveLength(13)
    expect(new Set(doors.map(([x, y]) => `${x},${y}`)).size).toBe(13)
    expect(new Set(doors.map(([, , room]) => room)).size).toBe(13)
    expect(outdoorWorkshops).toHaveLength(7)
  })

  it.each(outdoorWorkshops)('reaches outdoor workshop (%i, %i) for %s directly on the street', (x, y, kind) => {
    const state = createDawnlightSandboxSave()
    const city = getArea(state, 'dawnlight/gate')
    const cell = cellAt(city, x, y)
    expect(walkable(cell)).toBe(true)
    expect(cell?.kind).toBe(kind)
    expect(cell?.link).toBeUndefined()
    const path = pathTo(state, x, y)
    expect(path).not.toBeNull()
    expect(path?.at(-1)).toEqual({ x, y })
  })

  it.each(doors)('reaches street door (%i, %i) for %s from the spawn', (x, y) => {
    const state = createDawnlightSandboxSave()
    expect(position(state)).toMatchObject({ area: 'dawnlight/gate', x: 16, y: 20 })
    const door = cellAt(currentArea(state), x, y)
    expect(walkable(door)).toBe(true)
    const path = pathTo(state, x, y)
    expect(path).not.toBeNull()
    expect(path?.at(-1)).toEqual({ x, y })
  })

  it.each(doors)('connects street (%i, %i) and %s in both directions', (x, y, interior, ix, iy) => {
    const state = createDawnlightSandboxSave()
    const city = getArea(state, 'dawnlight/gate')
    expect(position(state)).toMatchObject({ area: city.key, x: 16, y: 20 })
    const door = cellAt(city, x, y)
    expect(walkable(door)).toBe(true)
    expect(door).toMatchObject({ kind: 'link', dir: 'in', link: { area: `dawnlight/${interior}`, x: ix, y: iy } })
    placeAt(state, city, x, y)
    crossLink(state)
    expect(currentArea(state)).toMatchObject({ key: `dawnlight/${interior}`, indoor: true })
    expect(position(state)).toMatchObject({ area: `dawnlight/${interior}`, x: ix, y: iy })
    expect(currentCell(state)).toMatchObject({ kind: 'link', dir: 'out', link: { area: city.key, x, y } })
    crossLink(state)
    expect(position(state)).toMatchObject({ area: city.key, x, y })
    expect(currentArea(state).key).toBe(city.key)
  })
})


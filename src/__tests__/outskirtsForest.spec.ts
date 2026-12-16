import { describe, expect, it } from 'vitest'
import { createDawnlightSandboxSave } from '@/engine/demoSave'
import { enemies, geography, outskirtsDef, specialMaps, wildEncounters } from '@/engine/data'
import { WORLD_BOSSES } from '@/engine/worldBoss'
import {
  cellAt, clearAreas, currentArea, findKind, isRevealed, outskirtsKey, pathTo, placeOutside, position, reveal, respawnOutskirts, stepMinutesFor, walkable,
} from '@/engine/grid'
import { withRng } from '@/engine/state'
import type { GameState } from '@/engine/types'

/** 進近郊（不經過城門盤查） */
function enterOutskirts(state: GameState) {
  placeOutside(state)
  return currentArea(state)
}

describe('Dawnlight fixed outskirts forest', () => {
  it('uses a hand-authored map instead of the random generator', () => {
    const def = outskirtsDef('dawnlight')
    expect(def).toBeTruthy()
    expect(def!.name).toContain('晨霧')
    const state = createDawnlightSandboxSave()
    const area = enterOutskirts(state)
    expect(area.kind).toBe('wild')
    expect(area.name).toContain('晨霧之森')
    expect(area.width).toBe(26)
    expect(area.height).toBe(19)
    // 出口固定在地圖下方中央，主角站上去
    const exit = findKind(area, 'exit')!
    expect(exit).toEqual({ x: 12, y: 16 })
    expect(position(state)).toMatchObject({ area: area.key, x: 12, y: 16 })
  })

  it('draws the same forest every time (fixed terrain, no reroll)', () => {
    const first = createDawnlightSandboxSave()
    const shapeA = enterOutskirts(first).cells.map((c) => c.kind).join(',')
    const second = createDawnlightSandboxSave()
    const shapeB = enterOutskirts(second).cells.map((c) => c.kind).join(',')
    expect(shapeA).toBe(shapeB)
  })

  it('lays out forest terrain, spawn points, elite, traps, resources and chests', () => {
    const state = createDawnlightSandboxSave()
    const area = enterOutskirts(state)
    const kinds = area.cells.map((c) => c.kind)
    for (const k of ['grass', 'tallgrass', 'bush', 'rock', 'trail', 'wall', 'water', 'bridge', 'exit'] as const) {
      expect(kinds).toContain(k)
    }
    // 灌木與岩石擋路，草地、高草與林間小徑可以走
    expect(walkable({ kind: 'bush' })).toBe(false)
    expect(walkable({ kind: 'rock' })).toBe(false)
    expect(walkable({ kind: 'grass' })).toBe(true)
    expect(walkable({ kind: 'tallgrass' })).toBe(true)
    expect(walkable({ kind: 'trail' })).toBe(true)
    // 刷怪點：固定點每次進圖重擲，隨機點換天重擲
    const fixed = area.cells.filter((c) => c.spawn === 'fixed')
    const random = area.cells.filter((c) => c.spawn === 'random')
    expect(fixed.length).toBeGreaterThan(0)
    expect(random.length).toBeGreaterThan(0)
    expect(fixed.every((c) => c.kind === 'encounter' && c.group?.length)).toBe(true)
    expect(area.cells.filter((c) => c.kind === 'elite').length).toBe(1)
    expect(area.cells.filter((c) => c.kind === 'trap').length).toBe(2)
    expect(area.cells.filter((c) => c.kind === 'chest').length).toBe(2)
    expect(area.cells.filter((c) => c.kind === 'resource').length).toBe(4)
  })

  it('keeps quest-board monsters reachable through the region encounter table', () => {
    const state = createDawnlightSandboxSave()
    const area = enterOutskirts(state)
    // 遭遇表來自地區（同一個 wildEncounters），委託板的怪物仍然會出現在刷怪點上
    const ids = new Set(area.cells.flatMap((c) => (c.group ?? []).map(([id]) => id)))
    expect(ids.size).toBeGreaterThan(0)
    expect(area.cells.some((c) => c.spawn === 'fixed' && c.group?.some(([id]) => ids.has(id)))).toBe(true)
  })

  it('remembers the explored cells after leaving and coming back', () => {
    const state = createDawnlightSandboxSave()
    const key = outskirtsKey('dawnlight')
    const area = enterOutskirts(state)
    // 走到林心附近多看幾格
    reveal(area, 5, 3, 2)
    reveal(area, 20, 10, 2)
    expect(isRevealed(area, 5, 3)).toBe(true)
    clearAreas(state)
    expect(state.explored?.[key]?.length).toBeGreaterThan(0)
    // 再進近郊：地圖重建，但看過的格子還亮著
    const again = enterOutskirts(state)
    expect(again.cells.map((c) => c.kind).join(',')).toBe(area.cells.map((c) => c.kind).join(','))
    expect(isRevealed(again, 5, 3)).toBe(true)
    expect(isRevealed(again, 20, 10)).toBe(true)
    // 沒去過的地方仍然是黑的
    expect(isRevealed(again, 24, 1)).toBe(false)
  })

  it('respawns monsters on fixed points whenever you come back', () => {
    const state = createDawnlightSandboxSave()
    const area = enterOutskirts(state)
    const spawns = area.cells.filter((c) => c.spawn === 'fixed')
    for (const c of spawns) c.done = true
    let revived = 0
    for (let i = 0; i < 12; i++) {
      for (const c of spawns) c.done = true
      withRng(state, (rng) => respawnOutskirts(state, area, rng, false))
      revived = spawns.filter((c) => !c.done).length
      if (revived > 0) break
    }
    expect(revived).toBeGreaterThan(0)
  })

  it('restores random spawns, resources and traps when the day changes', () => {
    const state = createDawnlightSandboxSave()
    const area = enterOutskirts(state)
    const random = area.cells.find((c) => c.spawn === 'random')!
    const resource = area.cells.find((c) => c.kind === 'resource')!
    const trap = area.cells.find((c) => c.kind === 'trap')!
    random.done = true
    resource.done = true
    trap.done = true
    state.time = { ...state.time, day: state.time.day + 1 }
    withRng(state, (rng) => respawnOutskirts(state, area, rng, true))
    expect(random.done).toBeFalsy()
    expect(resource.done).toBeFalsy()
    expect(trap.done).toBeFalsy()
  })

  it('walks out of the gate onto the same forest without regenerating it', () => {
    const state = createDawnlightSandboxSave()
    const first = enterOutskirts(state)
    const before = first.cells.map((c) => c.kind).join(',')
    // 同一天再站回出口：地圖不動，只補委託點
    placeOutside(state)
    const again = currentArea(state)
    expect(again.cells.map((c) => c.kind).join(',')).toBe(before)
    expect(cellAt(again, 12, 16)?.kind).toBe('exit')
  })

  it('walks one cell a minute in the outskirts', () => {
    expect(stepMinutesFor('wild')).toBe(1)
    expect(stepMinutesFor('settlement')).toBe(1)
    expect(stepMinutesFor('dungeon')).toBe(1)
  })

  it('still finds a path in the dark (no “can not get there” for unexplored cells)', () => {
    const state = createDawnlightSandboxSave()
    // 半夜進林子：沒有光，視野 0 格
    state.time = { ...state.time, day: 1, hour: 23, minute: 0 }
    const area = enterOutskirts(state)
    expect(isRevealed(area, 12, 15)).toBe(false)
    // 還沒揭開的格子照樣能走過去，走過去就揭開
    const path = pathTo(state, 12, 13)
    expect(path).toBeTruthy()
    expect(path!.length).toBeGreaterThan(1)
  })

  it('keeps all region outskirts low-level (Lv 1-2) while all 32 World Boss special maps spawn high-level biome monsters (Lv 6+)', () => {
    for (const r of geography.regions) {
      const table = wildEncounters(r.id)
      expect(table.length, `wild table for ${r.id}`).toBeGreaterThan(0)
      for (const g of table) {
        for (const [id] of g) {
          const lv = enemies[id]?.level ?? 0
          expect(lv, `${r.id} wild enemy ${id}`).toBeGreaterThanOrEqual(1)
          expect(lv, `${r.id} wild enemy ${id}`).toBeLessThanOrEqual(2)
        }
      }
    }
    for (const wb of WORLD_BOSSES) {
      const sm = specialMaps[wb.specialMapId]
      expect(sm?.table?.length ?? 0, `boss map table ${wb.specialMapId}`).toBeGreaterThanOrEqual(4)
      for (const g of sm!.table!) {
        for (const [id] of g) {
          const def = enemies[id]
          expect(def, `${wb.specialMapId} enemy ${id}`).toBeDefined()
          expect(def!.level, `${wb.specialMapId} enemy ${id} should be high-level`).toBeGreaterThanOrEqual(6)
        }
      }
    }
  })
})

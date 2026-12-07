import { describe, expect, it } from 'vitest'
import type { Area, Cell } from '@/engine/grid'
import { advanceNpcMovement, createNpcMovement, setNpcMovementTarget } from '@/engine/npcMovement'

function area(key: string): Area {
  return { key, location: 'test', name: key, kind: 'settlement', width: 5, height: 3, cells: Array.from({ length: 15 }, (): Cell => ({ kind: 'floor' })) }
}
const start = { area: 'a', x: 0.5, y: 1.5 }
const target = { area: 'b', x: 3.5, y: 1.5 }
function maps() {
  const a = area('a'), b = area('b')
  a.cells[8] = { kind: 'link', link: { area: 'b', x: 1, y: 1 } }
  return [a, b]
}

describe('NPC movement controller', () => {
  it('walks to the door, crosses and continues to the exact indoor goal with the same time budget', () => {
    const areas = maps()
    const initial = setNpcMovementTarget(createNpcMovement(start, 10), target)
    const beforeDoor = advanceNpcMovement(initial, 12.9, 1, areas)
    expect(beforeDoor.position.area).toBe('a')
    expect(beforeDoor.position.x).toBeCloseTo(3.4)
    const saved = JSON.parse(JSON.stringify(beforeDoor))
    const after = advanceNpcMovement(saved, 14, 1, areas)
    expect(after.position.area).toBe('b')
    expect(after.position.x).toBeCloseTo(2.5)
    expect(after.status).toBe('moving')
    const done = advanceNpcMovement(after, 15, 1, areas)
    expect(done.position).toEqual(target)
    expect(done.status).toBe('arrived')
  })
  it('is idempotent at the same clock and does not rewind on time rollback', () => {
    const initial = setNpcMovementTarget(createNpcMovement(start, 10), target)
    const next = advanceNpcMovement(initial, 11, 1, maps())
    expect(advanceNpcMovement(next, 11, 1, maps())).toBe(next)
    expect(advanceNpcMovement(next, 9, 1, maps())).toBe(next)
  })
  it('retains actual position if a door is removed or target is unreachable', () => {
    const areas = maps()
    const initial = setNpcMovementTarget(createNpcMovement(start, 0), target)
    const moving = advanceNpcMovement(initial, 1, 1, areas)
    areas[0]!.cells[8] = { kind: 'wall' }
    const blocked = advanceNpcMovement(moving, 2, 1, areas)
    expect(blocked.status).toBe('blocked')
    expect(blocked.position).toEqual(moving.position)
    expect(blocked.updatedAt).toBe(2)
  })
  it('invalidates a serialized cache when a wall appears in its path', () => {
    const a = area('a')
    const initial = setNpcMovementTarget(createNpcMovement(start, 0), { area: 'a', x: 4.5, y: 1.5 })
    const first = advanceNpcMovement(initial, 1, 0.5, [a])
    expect(first.pathCache).toBeDefined()
    const saved = JSON.parse(JSON.stringify(first))
    for (let y = 0; y < 3; y++) a.cells[y * 5 + 2] = { kind: 'wall' }
    const blocked = advanceNpcMovement(saved, 2, 10, [a])
    expect(blocked.status).toBe('blocked')
    expect(blocked.position).toEqual(first.position)
  })
  it('invalidates a cached door when its target changes without changing walkability', () => {
    const areas = maps()
    const initial = setNpcMovementTarget(createNpcMovement(start, 0), target)
    const first = advanceNpcMovement(initial, 1, 1, areas)
    areas[0]!.cells[8] = { kind: 'link', link: { area: 'missing', x: 1, y: 1 } }
    const next = advanceNpcMovement(first, 10, 1, areas)
    expect(next.status).toBe('blocked')
    expect(next.position).toEqual(first.position)
  })
  it('discards cache for a changed target or externally changed position', () => {
    const areas = maps()
    const first = advanceNpcMovement(setNpcMovementTarget(createNpcMovement(start, 0), target), 1, 1, areas)
    const changed = setNpcMovementTarget(first, { area: 'a', x: 0.5, y: 1.5 })
    expect(changed.pathCache).toBeUndefined()
    expect(advanceNpcMovement(changed, 2, 1, areas).position).toEqual(start)
    const displaced = { ...first, position: { area: 'a', x: 0.5, y: 0.5 } }
    const next = advanceNpcMovement(displaced, 2, 0.1, areas)
    expect(Math.hypot(next.position.x - 0.5, next.position.y - 0.5)).toBeCloseTo(0.1)
  })
  it('benchmarks cached versus deliberately uncached obstacle routes', () => {
    const a: Area = { key: 'bench', location: 'test', name: 'bench', kind: 'settlement', width: 30, height: 30, cells: Array.from({ length: 900 }, () => ({ kind: 'floor' })) }
    for (let y = 0; y < 25; y++) a.cells[y * 30 + 15] = { kind: 'wall' }
    const make = () => Array.from({ length: 131 }, (_, i) => setNpcMovementTarget(createNpcMovement({ area: 'bench', x: 2.5, y: 2.5 + i % 8 }, 0), { area: 'bench', x: 27.5, y: 2.5 + i % 8 }))
    const run = (cached: boolean) => {
      let agents = make()
      const t = performance.now()
      for (let minute = 1; minute <= 8; minute++) agents = agents.map(s => {
        if (!cached) { const { pathCache: _ignored, ...rest } = s; return advanceNpcMovement(rest, minute, 0.12, [a]) }
        return advanceNpcMovement(s, minute, 0.12, [a])
      })
      return { ms: performance.now() - t, agents }
    }
    const cached = run(true), uncached = run(false)
    expect(cached.agents.map(s => s.position)).toEqual(uncached.agents.map(s => s.position))
    console.log(`131 NPC × 8 ticks, cached ${cached.ms.toFixed(1)}ms, uncached ${uncached.ms.toFixed(1)}ms`)
  })
  it('walks to a same-area destination without teleporting', () => {
    const initial = setNpcMovementTarget(createNpcMovement(start, 0), { area: 'a', x: 3.5, y: 1.5 })
    const next = advanceNpcMovement(initial, 1, 1, maps())
    expect(next.position).toEqual({ area: 'a', x: 1.5, y: 1.5 })
    expect(next.status).toBe('moving')
  })
})

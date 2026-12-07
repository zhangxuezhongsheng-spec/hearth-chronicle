import { describe, expect, it } from 'vitest'
import type { Area, Cell } from '@/engine/grid'
import { advanceNpcTransit, npcTransitEdges, planNpcTransit, type NpcTransitState } from '@/engine/npcTransit'

function area(key: string): Area {
  return { key, location: 'test', name: key, kind: 'settlement', width: 5, height: 3, cells: Array.from({ length: 15 }, (): Cell => ({ kind: 'floor' })) }
}
function link(a: Area, x: number, target: string, tx: number) {
  a.cells[5 + x] = { kind: 'link', link: { area: target, x: tx, y: 1 } }
}
function state(): NpcTransitState {
  return { position: { area: 'a', x: 0.5, y: 1.5 }, targetArea: 'b', status: 'moving' }
}

describe('persistent NPC transit core', () => {
  it('walks to the actual door before crossing and survives serialization', () => {
    const a = area('a'), b = area('b')
    link(a, 3, 'b', 1)
    const first = advanceNpcTransit(state(), 2.95, [a, b])
    expect(first.position.area).toBe('a')
    expect(first.position.x).toBeCloseTo(3.45)
    const saved = JSON.parse(JSON.stringify(first)) as NpcTransitState
    const next = advanceNpcTransit(saved, 0.04, [a, b])
    expect(next.position.area).toBe('a')
    const done = advanceNpcTransit(next, 0.01, [a, b])
    expect(done.status).toBe('arrived')
    expect(done.position).toEqual({ area: 'b', x: 1.5, y: 1.5 })
  })
  it('does not invent reverse links or cross invalid doors', () => {
    const a = area('a'), b = area('b')
    link(a, 3, 'b', 1)
    expect(npcTransitEdges([a, b])).toHaveLength(1)
    expect(planNpcTransit({ area: 'b', x: 1.5, y: 1.5 }, 'a', [a, b])).toBeNull()
    b.cells[6] = { kind: 'wall' }
    expect(advanceNpcTransit(state(), 100, [a, b]).status).toBe('blocked')
  })
  it('routes via reachable doors, not an unreachable direct edge', () => {
    const a = area('a'), b = area('b'), c = area('c')
    for (let y = 0; y < 3; y++) a.cells[y * 5 + 2] = { kind: 'wall' }
    link(a, 4, 'b', 1)
    link(a, 1, 'c', 1)
    link(c, 3, 'b', 2)
    const result = advanceNpcTransit(state(), 20, [a, b, c])
    expect(result.position).toEqual({ area: 'b', x: 2.5, y: 1.5 })
    expect(result.status).toBe('arrived')
  })
  it('replans when topology changes and supports explicit directed gates', () => {
    const a = area('a'), b = area('b')
    const gate = { from: { area: 'a', x: 3.5, y: 1.5 }, to: { area: 'b', x: 1.5, y: 1.5 } }
    const moving = advanceNpcTransit(state(), 1, [a, b], [gate])
    expect(moving.position.x).toBe(1.5)
    expect(advanceNpcTransit(moving, 10, [a, b]).position).toEqual(moving.position)
    expect(advanceNpcTransit(moving, 10, [a, b], [gate]).status).toBe('arrived')
  })
})

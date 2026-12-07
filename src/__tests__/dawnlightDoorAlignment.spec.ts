import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '../components/ui/dawnlightDoorAlignment'
import { dawnlightSpriteDoorAnchor } from '../components/ui/dawnlightBuildingSprites'
import { createDawnlightSandboxSave } from '@/engine/demoSave'
import { getArea } from '@/engine/grid'

describe('Dawnlight building door alignment', () => {
  it('has visual anchors for each building-linked indoor entrance', () => {
    const city = getArea(createDawnlightSandboxSave(), 'dawnlight/gate')
    const doors = city.cells.filter(cell => cell.kind === 'link' && cell.dir === 'in' && cell.bldg)
    expect(doors).toHaveLength(19)
    for (const cell of doors) expect(dawnlightSpriteDoorAnchor(cell.bldg!.id), cell.bldg!.id).toBeDefined()
  })
  it.each([
    { box: { left: 8, top: 7, width: 4, height: 4 }, anchor: { x: .661, y: .894, aspect: 640 / 490 }, x: 10, y: 11 },
    { box: { left: 15, top: 19, width: 3, height: 3 }, anchor: { x: .38, y: .88, aspect: 320 / 315 }, x: 17, y: 20 },
  ])('aligns the painted threshold with the unchanged link cell', ({ box, anchor, x, y }) => {
    const result = alignSpriteToDoor(box, x, y, anchor)
    expect(result.left + result.width * anchor.x).toBeCloseTo(x + .5)
    expect(result.top + result.height * anchor.y).toBeCloseTo(y + .8)
    expect(result.width / result.height).toBeCloseTo(anchor.aspect)
    expect(result.width).toBeLessThanOrEqual(box.width)
    expect(result.height).toBeLessThanOrEqual(box.height)
  })
})

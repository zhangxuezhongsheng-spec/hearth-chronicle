import { describe, expect, it } from 'vitest'
import type { BattleTile } from '@/engine/combatGrid'
import { computeBattleTileSpecs, tileHeightAtProgress } from '@/components/tabletop/battleDiorama3D'

describe('battleDiorama3D terrain elevation and popup animation', () => {
  const tiles: BattleTile[] = Array.from({ length: 12 * 7 }, (_, i) => {
    if (i === 14 || i === 30) return 'obstacle'
    if (i === 20 || i === 42) return 'cover'
    if (i === 25 || i === 50) return 'difficult'
    return 'ground'
  })

  it('produces varied voxel elevations where obstacles rise above difficult basins', () => {
    const specs = computeBattleTileSpecs({
      id: 'battle_test_1',
      width: 12,
      height: 7,
      theme: 'forest',
      tiles,
      cellPx: 129,
    })
    expect(specs).toHaveLength(84)

    const obstacles = specs.filter((s) => s.tile === 'obstacle')
    const difficults = specs.filter((s) => s.tile === 'difficult')
    const grounds = specs.filter((s) => s.tile === 'ground')

    const minObs = Math.min(...obstacles.map((s) => s.targetHeight))
    const maxDiff = Math.max(...difficults.map((s) => s.targetHeight))
    expect(minObs).toBeGreaterThan(maxDiff + 0.14)

    // 平地本身也有高低錯落起伏（有的高於基準、有的低於基準）
    const groundHeights = grounds.map((s) => s.targetHeight)
    expect(Math.max(...groundHeights) - Math.min(...groundHeights)).toBeGreaterThan(0.1)

    // 同一地形下 84 格覆蓋全部 5 種差異化地塊變體與多種朝向，絕不單調重複
    const usedVariants = new Set(specs.map((s) => s.tileVariant))
    expect(usedVariants.size).toBe(5)
    const usedRots = new Set(specs.map((s) => s.tileQuarterRot))
    expect(usedRots.size).toBe(4)
  })

  it('stays tucked inside the closed book and pops into varied heights as the book opens', () => {
    const specs = computeBattleTileSpecs({
      id: 'battle_test_2',
      width: 12,
      height: 7,
      theme: 'forest',
      tiles,
      cellPx: 129,
    })
    const obs = specs.find((s) => s.tile === 'obstacle')!
    const diff = specs.find((s) => s.tile === 'difficult')!

    expect(tileHeightAtProgress(obs, 0)).toBe(0)
    expect(tileHeightAtProgress(obs, 0.4)).toBe(0)
    expect(tileHeightAtProgress(obs, 1)).toBeCloseTo(obs.targetHeight, 4)
    expect(tileHeightAtProgress(diff, 1)).toBeCloseTo(diff.targetHeight, 4)
    expect(tileHeightAtProgress(obs, 1)).toBeGreaterThan(tileHeightAtProgress(diff, 1))
  })
})

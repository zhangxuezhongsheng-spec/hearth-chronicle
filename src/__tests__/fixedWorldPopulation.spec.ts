import { describe, expect, it } from 'vitest'
import { geography, npcs as namedNpcs } from '@/engine/data'
import { newGame } from '@/engine/state'
import { ensureRoster, initializeWorldPopulation, pruneNpcs, refreshRosters, rosterSize, spawnVisitors, ensureRandomAdventurerSquads, ensureAreaSkirmishes, spawnWorldBossAdventurers } from '@/engine/population'
import { getArea, enterLocation, goOutskirts, standOn } from '@/engine/grid'

function game() {
  return newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 4, birthplace: 'soriel' })
}

describe('固定世界人口', () => {
  it('新局初始化全部有名單的地點且保持隨機狀態', () => {
    const s = game()
    const rng = s.rngState
    initializeWorldPopulation(s)
    for (const loc of geography.locations.filter((l) => rosterSize(l))) {
      expect(s.rosters?.[loc.id]).toBeDefined()
      for (const n of namedNpcs.filter((n) => n.location === loc.id)) expect(s.rosters![loc.id]!.members).toContain(n.id)
    }
    expect(s.rngState).toBe(rng)
    const before = JSON.stringify(s.npcs)
    initializeWorldPopulation(s)
    expect(JSON.stringify(s.npcs)).toBe(before)
  })

  it('時間推進和區域入口不產生或刪除人口', () => {
    const s = game()
    initializeWorldPopulation(s)
    enterLocation(s)
    standOn(s, 'gate')
    goOutskirts(s)
    const area = getArea(s, s.position!.area)
    const before = Object.keys(s.npcs ?? {}).sort()
    const rosters = JSON.stringify(s.rosters)
    s.time.day += 100
    refreshRosters(s)
    spawnVisitors(s, area, null)
    ensureRandomAdventurerSquads(s, area)
    ensureAreaSkirmishes(s, area)
    spawnWorldBossAdventurers(s, area)
    pruneNpcs(s)
    expect(Object.keys(s.npcs ?? {}).sort()).toEqual(before)
    expect(JSON.stringify(s.rosters)).toBe(rosters)
  })

  it('舊檔缺名單只收錄既有角色，保留資料和原有名單', () => {
    const s = game()
    initializeWorldPopulation(s)
    const loc = 'soriel'
    const existing = s.rosters![loc]!.members
    const id = existing.find((x) => s.npcs?.[x])!
    s.npcs![id]!.dead = true
    delete s.rosters![loc]
    const before = JSON.stringify(s.npcs)
    const restored = ensureRoster(s, loc)!
    expect(restored.members).toContain(id)
    expect(JSON.stringify(s.npcs)).toBe(before)
    const original = JSON.stringify(restored)
    ensureRoster(s, loc)
    refreshRosters(s)
    pruneNpcs(s)
    expect(JSON.stringify(restored)).toBe(original)
    expect(JSON.stringify(s.npcs)).toBe(before)
  })
})

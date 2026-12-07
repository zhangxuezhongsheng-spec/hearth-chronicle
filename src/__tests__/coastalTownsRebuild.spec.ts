import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  COAST_FERRY_BUILDING_SPRITES,
  coastFerryPropSpriteUrl,
  coastFerrySpriteDoorAnchor,
  coastFerryTerrainTileUrl,
  isCoastFerryOutdoorArea,
} from '@/components/ui/coastFerryBuildingSprites'
import {
  CORAL_BAY_BUILDING_SPRITES,
  coralBayPropSpriteUrl,
  coralBaySpriteDoorAnchor,
  coralBayTerrainTileUrl,
  isCoralBayOutdoorArea,
} from '@/components/ui/coralBayBuildingSprites'
import { cellAt, crossLink, enterLocation, getArea, placeAt } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { peopleHere } from '@/engine/population'
import { newGame } from '@/engine/state'
import { parseSaveFile } from '@/stores/saves'

describe('Twin coastal folk towns (Coast Ferry & Coral Bay) differentiated rebuild', () => {
  it('archives all 4 newly generated seaside folk sprites into modular manifest and on disk', () => {
    const mfPath = resolve(process.cwd(), 'public/sprites/modular/manifest.json')
    const mf = JSON.parse(readFileSync(mfPath, 'utf8')) as { total: number }
    expect(mf.total).toBeGreaterThanOrEqual(514)
    for (const rel of [
      'public/sprites/modular/medieval/reference_buildings/ferry_lighthouse_cottage.webp',
      'public/sprites/modular/medieval/reference_buildings/coral_sea_shrine.webp',
      'public/sprites/modular/medieval/special/fisherman_net_boat.webp',
      'public/sprites/modular/medieval/special/coral_pearl_stall.webp',
    ]) {
      expect(existsSync(resolve(process.cwd(), rel)), `missing modular piece ${rel}`).toBe(true)
    }
  })

  it('rebuilds Coast Ferry (ferry & village) as a misty temperate east-sea fishing port with reef lighthouse, piers, boats, and folk cottages', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'coast_ferry/ferry': [34, 26],
      'coast_ferry/village': [32, 24],
    }
    const state = newGame({ name: '渡口旅人', race: 'human', classId: 'rogue', birthplace: 'coast_ferry', seed: 921 })
    enterLocation(state)

    let totalBuildings = 0
    let totalBoats = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isCoastFerryOutdoorArea(areaKey)).toBe(true)
      const area = getArea(state, areaKey)
      expect(area.width).toBe(expW)
      expect(area.height).toBe(expH)

      let waterCount = 0
      let pierCount = 0
      const entityIds = new Set<string>()
      const doors: { id: string; x: number; y: number }[] = []

      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const c = cellAt(area, x, y)
          if (!c) continue
          if (c.kind === 'water') waterCount++
          if (c.kind === 'bridge') pierCount++
          if (!c.bldg) continue
          entityIds.add(c.bldg.id)
          const isDoor = !!c.doorKind || c.kind === 'lot' || !!c.home || c.kind === 'manor' || c.kind === 'stable'
          if (isDoor) doors.push({ id: c.bldg.id, x, y })
        }
      }

      expect(waterCount, `${areaKey} must have eastern sea`).toBeGreaterThanOrEqual(80)
      expect(pierCount, `${areaKey} must have timber piers`).toBeGreaterThanOrEqual(10)

      for (const id of entityIds) {
        if (id.startsWith('b_ship_')) totalBoats++
        else totalBuildings++
        const sprite = COAST_FERRY_BUILDING_SPRITES[id]
        expect(sprite, `missing Coast Ferry sprite for ${id}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = coastFerrySpriteDoorAnchor(id)
        expect(anchor, `missing anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 3, height: 2 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked`).toBeUndefined()
        const walkable = ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'sand'].includes(front!.kind) || front!.kind.startsWith('lm_')
        expect(walkable, `door ${d.id} front cell kind=${front!.kind}`).toBe(true)
      }
    }

    expect(totalBuildings).toBeGreaterThanOrEqual(32)
    expect(totalBoats).toBe(8)
    expect(coastFerryTerrainTileUrl('bridge', 22, 13, 'ew_t')).toContain('pier_ew_t.webp')
    expect(coastFerryPropSpriteUrl('bush', 20, 10)).toContain('net_rack.webp')
    expect(coastFerryPropSpriteUrl('stall', 18, 12)).toContain('stall_fish.webp')
  })

  it('rebuilds Coral Bay (docks & town) as a sunny tropical south-lagoon coral pearl town with sandy beach, pearl stalls, and Sea-Spirit Shrine', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'coral_bay/docks': [36, 26],
      'coral_bay/town': [32, 24],
    }
    const state = newGame({ name: '採珠旅人', race: 'human', classId: 'rogue', birthplace: 'coral_bay', seed: 922 })
    enterLocation(state)

    let totalBuildings = 0
    let totalBoats = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isCoralBayOutdoorArea(areaKey)).toBe(true)
      const area = getArea(state, areaKey)
      expect(area.width).toBe(expW)
      expect(area.height).toBe(expH)

      let waterCount = 0
      let sandCount = 0
      let pierCount = 0
      const entityIds = new Set<string>()
      const doors: { id: string; x: number; y: number }[] = []

      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const c = cellAt(area, x, y)
          if (!c) continue
          if (c.kind === 'water') waterCount++
          if (c.kind === 'sand') sandCount++
          if (c.kind === 'bridge') pierCount++
          if (!c.bldg) continue
          entityIds.add(c.bldg.id)
          const isDoor = !!c.doorKind || c.kind === 'lot' || !!c.home || c.kind === 'manor' || c.kind === 'stable'
          if (isDoor) doors.push({ id: c.bldg.id, x, y })
        }
      }

      expect(waterCount, `${areaKey} must have turquoise coral lagoon`).toBeGreaterThanOrEqual(40)
      expect(sandCount, `${areaKey} must have golden-white sandy beach`).toBeGreaterThanOrEqual(20)
      expect(pierCount, `${areaKey} must have warm timber piers`).toBeGreaterThanOrEqual(8)

      for (const id of entityIds) {
        if (id.startsWith('b_ship_')) totalBoats++
        else totalBuildings++
        const sprite = CORAL_BAY_BUILDING_SPRITES[id]
        expect(sprite, `missing Coral Bay sprite for ${id}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = coralBaySpriteDoorAnchor(id)
        expect(anchor, `missing anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 3, height: 2 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked`).toBeUndefined()
        const walkable = ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'sand'].includes(front!.kind) || front!.kind.startsWith('lm_')
        expect(walkable, `door ${d.id} front cell kind=${front!.kind}`).toBe(true)
      }
    }

    expect(totalBuildings).toBeGreaterThanOrEqual(30)
    expect(totalBoats).toBe(8)
    expect(coralBayTerrainTileUrl('sand', 10, 16)).toContain('sand_')
    expect(coralBayPropSpriteUrl('stall', 14, 15)).toContain('pearl_stall.webp')
    expect(coralBayPropSpriteUrl('bush', 17, 23)).toContain('coral_bush_')
    expect(coralBayPropSpriteUrl('tree', 5, 1)).toContain('palm_')
  })

  it('models all 4 for-sale houses (2 in Coast Ferry, 2 in Coral Bay) and supports buying in both towns', () => {
    for (const [loc, sprites, anchorFn] of [
      ['coast_ferry', COAST_FERRY_BUILDING_SPRITES, coastFerrySpriteDoorAnchor] as const,
      ['coral_bay', CORAL_BAY_BUILDING_SPRITES, coralBaySpriteDoorAnchor] as const,
    ]) {
      const state = newGame({ name: '漁鎮買家', race: 'human', classId: 'fighter', birthplace: loc, seed: 923 })
      state.money_cc = 100000
      enterLocation(state)
      const lots = lotsOf(loc)
      expect(lots).toHaveLength(2)
      for (const lot of lots) {
        const area = getArea(state, lot.area)
        const doorCell = cellAt(area, lot.x, lot.y)
        expect(doorCell?.kind).toBe('lot')
        expect(doorCell?.bldg).toBeDefined()
        expect(sprites[doorCell!.bldg!.id]).toBeDefined()
        expect(anchorFn(doorCell!.bldg!.id)).toBeDefined()
        expect(['floor', 'alley', 'plaza']).toContain(cellAt(area, lot.street.x, lot.street.y)?.kind)
      }
      const bought = buyHome(state, lots[0]!.id)
      expect(bought).toBeDefined()
      const after = getArea(state, lots[0]!.area)
      expect(cellAt(after, lots[0]!.x, lots[0]!.y)?.kind).toBe('link')
      expect(cellAt(after, lots[0]!.x, lots[0]!.y)?.home).toBeDefined()
    }
  })

  it('connects districts bidirectionally and mounts both outdoor landmarks cleanly', () => {
    const lmRaw = JSON.parse(readFileSync(resolve(process.cwd(), 'data/world/landmarks.json'), 'utf8'))
    const lms = (lmRaw.landmarks ?? lmRaw) as { id: string; at: { area: string; x: number; y: number } }[]
    const byId = Object.fromEntries(lms.map((x) => [x.id, x]))

    // Coast Ferry: ferry <-> village + lm_ferry_lighthouse
    const cf = newGame({ name: '渡口巡查', race: 'human', classId: 'rogue', birthplace: 'coast_ferry', seed: 924 })
    enterLocation(cf)
    const cfFerry = getArea(cf, 'coast_ferry/ferry')
    placeAt(cf, cfFerry, 11, 0)
    crossLink(cf)
    expect(cf.position?.area).toBe('coast_ferry/village')
    const cfVillage = getArea(cf, 'coast_ferry/village')
    placeAt(cf, cfVillage, 11, 23)
    crossLink(cf)
    expect(cf.position?.area).toBe('coast_ferry/ferry')
    expect(['floor', 'lm_ferry_lighthouse']).toContain(cellAt(cfFerry, byId.lm_ferry_lighthouse!.at.x, byId.lm_ferry_lighthouse!.at.y)?.kind)

    // Coral Bay: docks <-> town + lm_sea_spirit_shrine
    const cb = newGame({ name: '珊瑚巡查', race: 'human', classId: 'rogue', birthplace: 'coral_bay', seed: 925 })
    enterLocation(cb)
    const cbDocks = getArea(cb, 'coral_bay/docks')
    placeAt(cb, cbDocks, 35, 13)
    crossLink(cb)
    expect(cb.position?.area).toBe('coral_bay/town')
    const cbTown = getArea(cb, 'coral_bay/town')
    placeAt(cb, cbTown, 0, 12)
    crossLink(cb)
    expect(cb.position?.area).toBe('coral_bay/docks')
    expect(['floor', 'lm_sea_spirit_shrine']).toContain(cellAt(cbTown, byId.lm_sea_spirit_shrine!.at.x, byId.lm_sea_spirit_shrine!.at.y)?.kind)
  })

  it('ships full-population dev-coast-ferry-save.json and dev-coral-bay-save.json', () => {
    for (const [file, loc, startArea, areas, minRoster] of [
      ['public/dev-coast-ferry-save.json', 'coast_ferry', 'coast_ferry/ferry', ['coast_ferry/ferry', 'coast_ferry/village'], 60] as const,
      ['public/dev-coral-bay-save.json', 'coral_bay', 'coral_bay/docks', ['coral_bay/docks', 'coral_bay/town'], 65] as const,
    ]) {
      const savePath = resolve(process.cwd(), file)
      expect(existsSync(savePath), `missing ${file}`).toBe(true)
      const text = readFileSync(savePath, 'utf8')
      const parsed = parseSaveFile(text)
      const state = parsed.state
      expect(state.position?.area).toBe(startArea)
      expect(state.rosters?.[loc]?.members?.length ?? 0).toBeGreaterThanOrEqual(minRoster)
      const outdoorTotal = areas.reduce((acc, a) => acc + peopleHere(state, a).length, 0)
      expect(outdoorTotal).toBeGreaterThanOrEqual(12)
    }
  })
})

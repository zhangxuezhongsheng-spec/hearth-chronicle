import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  isTidehavenOutdoorArea,
  TIDEHAVEN_BUILDING_SPRITES,
  tidehavenPropSpriteUrl,
  tidehavenSpriteDoorAnchor,
  tidehavenTerrainTileUrl,
} from '@/components/ui/tidehavenBuildingSprites'
import { cellAt, crossLink, enterLocation, getArea, placeAt } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { peopleHere } from '@/engine/population'
import { newGame } from '@/engine/state'

describe('Tidehaven crescent deep-water harbor rebuild, merchant ship fleet, piers, modeled lots, and live population', () => {
  it('stores all 7 newly generated Tidehaven ship & harbor landmark sprites in modular manifest and on disk', () => {
    const mfPath = resolve(process.cwd(), 'public/sprites/modular/manifest.json')
    const mf = JSON.parse(readFileSync(mfPath, 'utf8')) as { total: number }
    expect(mf.total).toBeGreaterThanOrEqual(510)
    for (const rel of [
      'public/sprites/modular/medieval/special/ship_galleon.webp',
      'public/sprites/modular/medieval/special/ship_brigantine.webp',
      'public/sprites/modular/medieval/special/ship_caravel.webp',
      'public/sprites/modular/medieval/special/ship_sloop.webp',
      'public/sprites/modular/medieval/reference_buildings/tidehaven_lighthouse.webp',
      'public/sprites/modular/medieval/reference_buildings/seven_tides_hall.webp',
      'public/sprites/modular/medieval/reference_buildings/pearl_bathhouse.webp',
    ]) {
      expect(existsSync(resolve(process.cwd(), rel)), `missing modular piece ${rel}`).toBe(true)
    }
  })

  it('expands all 5 Tidehaven harbor districts with crescent sea waters, timber piers, 27 docked ships, 101 buildings, and open road fronts', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'tidehaven/docks': [44, 32],
      'tidehaven/market': [40, 28],
      'tidehaven/lower': [38, 28],
      'tidehaven/noble': [36, 28],
      'tidehaven/palace': [36, 26],
    }

    const state = newGame({ name: '七潮船長', race: 'human', classId: 'rogue', birthplace: 'tidehaven', seed: 818 })
    enterLocation(state)

    let totalBuildings = 0
    let totalShips = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isTidehavenOutdoorArea(areaKey)).toBe(true)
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

      expect(waterCount, `${areaKey} must have sea waters`).toBeGreaterThanOrEqual(80)
      expect(pierCount, `${areaKey} must have timber piers`).toBeGreaterThanOrEqual(12)

      for (const id of entityIds) {
        if (id.startsWith('b_ship_')) totalShips++
        else totalBuildings++
        const sprite = TIDEHAVEN_BUILDING_SPRITES[id]
        expect(sprite, `missing sprite mapping for ${id} in ${areaKey}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = tidehavenSpriteDoorAnchor(id)
        expect(anchor, `missing anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 4, height: 3 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked`).toBeUndefined()
        const isWalkableFront =
          ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'carpet'].includes(front!.kind)
          || front!.kind.startsWith('lm_')
        expect(isWalkableFront, `door ${d.id} front cell kind=${front!.kind}`).toBe(true)
      }
    }

    expect(totalBuildings).toBe(101)
    expect(totalShips).toBe(27)
    expect(tidehavenTerrainTileUrl('bridge', 21, 20, 'ns_l')).toContain('pier_ns_l.webp')
    expect(tidehavenTerrainTileUrl('bridge', 12, 22, 'ew_t')).toContain('pier_ew_t.webp')
    expect(tidehavenTerrainTileUrl('water', 20, 28)).toContain('water_')
    expect(tidehavenPropSpriteUrl('tree', 5, 5)).toMatch(/(palm_|pine_sea)\.webp/)
    expect(tidehavenPropSpriteUrl('stall', 14, 13)).toContain('stall_sea_')
  })

  it('models all 4 Tidehaven for-sale houses (lots) as full buildings and allows buying a noble seafront manor', () => {
    const state = newGame({ name: '海商買家', race: 'human', classId: 'fighter', birthplace: 'tidehaven', seed: 828 })
    state.money_cc = 200000
    enterLocation(state)

    const lots = lotsOf('tidehaven')
    expect(lots).toHaveLength(4)
    expect(lots.filter((l) => l.district === 'manor')).toHaveLength(2)

    for (const lot of lots) {
      const area = getArea(state, lot.area)
      const doorCell = cellAt(area, lot.x, lot.y)
      expect(doorCell?.kind).toBe('lot')
      expect(doorCell?.bldg, `lot ${lot.id} must be modeled`).toBeDefined()
      expect(TIDEHAVEN_BUILDING_SPRITES[doorCell!.bldg!.id]).toBeDefined()
      expect(tidehavenSpriteDoorAnchor(doorCell!.bldg!.id)).toBeDefined()
      const streetCell = cellAt(area, lot.street.x, lot.street.y)
      expect(['floor', 'alley', 'plaza']).toContain(streetCell?.kind)
    }

    const nobleLot = lots.find((l) => l.area === 'tidehaven/noble')!
    const bought = buyHome(state, nobleLot.id)
    expect(bought).toBeDefined()
    const after = getArea(state, 'tidehaven/noble')
    const boughtDoor = cellAt(after, nobleLot.x, nobleLot.y)
    expect(boughtDoor?.kind).toBe('link')
    expect(boughtDoor?.home).toBeDefined()
    expect(boughtDoor?.bldg?.id).toBe('b_noble_house_0')
  })

  it('connects all 5 Tidehaven harbor districts bidirectionally and keeps landmarks on open walkable tiles', () => {
    const state = newGame({ name: '巡港客', race: 'human', classId: 'rogue', birthplace: 'tidehaven', seed: 838 })
    state.reputation = { ...(state.reputation ?? {}), seven_tides: 25 }
    enterLocation(state)

    const docks = getArea(state, 'tidehaven/docks')
    // 2: docks <-> lower
    placeAt(state, docks, 43, 11)
    crossLink(state)
    expect(state.position?.area).toBe('tidehaven/lower')
    const lower = getArea(state, 'tidehaven/lower')
    placeAt(state, lower, 0, 11)
    crossLink(state)
    expect(state.position?.area).toBe('tidehaven/docks')

    // 1 -> 3 -> 4: docks -> market -> noble -> palace -> noble
    placeAt(state, docks, 21, 0)
    crossLink(state)
    expect(state.position?.area).toBe('tidehaven/market')
    const market = getArea(state, 'tidehaven/market')
    placeAt(state, market, 19, 0)
    crossLink(state)
    expect(state.position?.area).toBe('tidehaven/noble')
    const noble = getArea(state, 'tidehaven/noble')
    placeAt(state, noble, 17, 0)
    crossLink(state)
    expect(state.position?.area).toBe('tidehaven/palace')
    const palace = getArea(state, 'tidehaven/palace')
    placeAt(state, palace, 17, 25)
    crossLink(state)
    expect(state.position?.area).toBe('tidehaven/noble')

    const lmRaw = JSON.parse(readFileSync(resolve(process.cwd(), 'data/world/landmarks.json'), 'utf8'))
    const lms = (lmRaw.landmarks ?? lmRaw) as { id: string; at: { area: string; x: number; y: number } }[]
    const byId = Object.fromEntries(lms.map((x) => [x.id, x]))
    expect(cellAt(docks, byId.lm_deep_tide_pier!.at.x, byId.lm_deep_tide_pier!.at.y)?.kind).toBe('lm_deep_tide_pier')
    expect(['floor', 'lm_pearl_bath']).toContain(cellAt(lower, byId.lm_pearl_bath!.at.x, byId.lm_pearl_bath!.at.y)?.kind)
    expect(['floor', 'lm_seven_tides_hall']).toContain(cellAt(noble, byId.lm_seven_tides_hall!.at.x, byId.lm_seven_tides_hall!.at.y)?.kind)
  })

  it('ships a full-population dev-tidehaven-save.json with lively sailors and sea merchants across all 5 districts', () => {
    const savePath = resolve(process.cwd(), 'public/dev-tidehaven-save.json')
    expect(existsSync(savePath)).toBe(true)
    const raw = JSON.parse(readFileSync(savePath, 'utf8'))
    const state = raw.state ?? raw
    expect(state.position?.area).toBe('tidehaven/docks')
    const rosterLen = state.rosters?.tidehaven?.members?.length ?? 0
    expect(rosterLen).toBeGreaterThanOrEqual(150)
    const outdoorTotal =
      peopleHere(state, 'tidehaven/docks').length
      + peopleHere(state, 'tidehaven/market').length
      + peopleHere(state, 'tidehaven/lower').length
      + peopleHere(state, 'tidehaven/noble').length
      + peopleHere(state, 'tidehaven/palace').length
    expect(outdoorTotal).toBeGreaterThanOrEqual(30)
  })
})

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  ALBENA_BUILDING_SPRITES,
  albenaPropSpriteUrl,
  albenaSpriteDoorAnchor,
  albenaTerrainTileUrl,
  isAlbenaOutdoorArea,
} from '@/components/ui/albenaBuildingSprites'
import { cellAt, crossLink, enterLocation, getArea, placeAt } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { peopleHere } from '@/engine/population'
import { newGame } from '@/engine/state'

describe('Albena terraced hillside city rebuild, stairways, AI landmarks, modeled lots, and live population', () => {
  it('stores all 4 newly generated Albena landmark sprites in modular manifest and on disk', () => {
    const mfPath = resolve(process.cwd(), 'public/sprites/modular/manifest.json')
    const mf = JSON.parse(readFileSync(mfPath, 'utf8')) as { total: number }
    expect(mf.total).toBeGreaterThanOrEqual(503)
    for (const rel of [
      'public/sprites/modular/medieval/reference_buildings/windoath_tower.webp',
      'public/sprites/modular/medieval/reference_buildings/golden_dice.webp',
      'public/sprites/modular/medieval/reference_buildings/winery_exchange.webp',
      'public/sprites/modular/medieval/reference_buildings/riverside_atelier.webp',
    ]) {
      expect(existsSync(resolve(process.cwd(), rel)), `missing modular piece ${rel}`).toBe(true)
    }
  })

  it('expands all 3 Albena terraced districts with retaining walls, stairways, valid sprites, anchors, and open road fronts', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'albena/gate': [38, 30],
      'albena/market': [40, 30],
      'albena/river': [38, 30],
    }

    const state = newGame({ name: '白鸛旅商', race: 'human', classId: 'rogue', birthplace: 'albena', seed: 606 })
    enterLocation(state)

    let totalBuildings = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isAlbenaOutdoorArea(areaKey)).toBe(true)
      const area = getArea(state, areaKey)
      expect(area.width).toBe(expW)
      expect(area.height).toBe(expH)

      // 驗證立體階梯山城特徵：同時擁有拱券擋土牆 (rampart) 與攀升石階/石拱橋 (bridge)
      let rampartCount = 0
      let stairOrBridgeCount = 0
      const bldgIds = new Set<string>()
      const doors: { id: string; x: number; y: number }[] = []

      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const c = cellAt(area, x, y)
          if (!c) continue
          if (c.kind === 'rampart') rampartCount++
          if (c.kind === 'bridge') stairOrBridgeCount++
          if (!c.bldg) continue
          bldgIds.add(c.bldg.id)
          const isDoor = !!c.doorKind || c.kind === 'lot' || !!c.home || c.kind === 'manor' || c.kind === 'stable'
          if (isDoor) doors.push({ id: c.bldg.id, x, y })
        }
      }

      expect(rampartCount, `${areaKey} must have terraced retaining walls`).toBeGreaterThanOrEqual(30)
      expect(stairOrBridgeCount, `${areaKey} must have climbing stairways`).toBeGreaterThanOrEqual(8)

      totalBuildings += bldgIds.size
      expect(bldgIds.size).toBeGreaterThanOrEqual(22)

      for (const id of bldgIds) {
        const sprite = ALBENA_BUILDING_SPRITES[id]
        expect(sprite, `missing sprite mapping for ${id} in ${areaKey}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = albenaSpriteDoorAnchor(id)
        expect(anchor, `missing door anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 4, height: 3 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked by another building`).toBeUndefined()
        const isWalkableFront =
          ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'carpet'].includes(front!.kind)
          || front!.kind.startsWith('lm_')
        expect(isWalkableFront, `door ${d.id} front cell kind=${front!.kind}`).toBe(true)
      }
    }

    expect(totalBuildings).toBe(96)
    expect(albenaTerrainTileUrl('bridge', 18, 20, 'stairs_l')).toContain('stairs_ns_l.webp')
    expect(albenaTerrainTileUrl('bridge', 12, 24, 'bridge_l')).toContain('bridge_ns_l.webp')
    expect(albenaTerrainTileUrl('rampart', 6, 20)).toContain('terrace_wall_0.webp')
    expect(albenaPropSpriteUrl('stall', 14, 16)).toContain('stall_tent_')
    expect(albenaPropSpriteUrl('gate', 18, 29)).toContain('city_gate_albena.webp')
  })

  it('models all 3 Albena for-sale houses (lots) as full buildings and allows buying them cleanly', () => {
    const state = newGame({ name: '聯邦買家', race: 'human', classId: 'fighter', birthplace: 'albena', seed: 616 })
    state.money_cc = 200000
    enterLocation(state)

    const lots = lotsOf('albena')
    expect(lots).toHaveLength(3)

    for (const lot of lots) {
      const area = getArea(state, lot.area)
      const doorCell = cellAt(area, lot.x, lot.y)
      expect(doorCell?.kind).toBe('lot')
      expect(doorCell?.bldg, `lot ${lot.id} must be modeled`).toBeDefined()
      expect(ALBENA_BUILDING_SPRITES[doorCell!.bldg!.id]).toBeDefined()
      expect(albenaSpriteDoorAnchor(doorCell!.bldg!.id)).toBeDefined()
      const streetCell = cellAt(area, lot.street.x, lot.street.y)
      expect(['floor', 'alley', 'plaza']).toContain(streetCell?.kind)
    }

    const bought = buyHome(state, lots[0]!.id)
    expect(bought).toBeDefined()
    const after = getArea(state, lots[0]!.area)
    const boughtDoor = cellAt(after, lots[0]!.x, lots[0]!.y)
    expect(boughtDoor?.kind).toBe('link')
    expect(boughtDoor?.home).toBeDefined()
    expect(boughtDoor?.bldg).toBeDefined()
  })

  it('connects all 3 Albena terraced districts bidirectionally and mounts all 4 outdoor landmarks on walkable tiles', () => {
    const state = newGame({ name: '登高客', race: 'human', classId: 'rogue', birthplace: 'albena', seed: 626 })
    enterLocation(state)

    const gate = getArea(state, 'albena/gate')
    placeAt(state, gate, 18, 0)
    crossLink(state)
    expect(state.position?.area).toBe('albena/market')

    const market = getArea(state, 'albena/market')
    placeAt(state, market, 19, 0)
    crossLink(state)
    expect(state.position?.area).toBe('albena/river')

    const river = getArea(state, 'albena/river')
    placeAt(state, river, 18, 29)
    crossLink(state)
    expect(state.position?.area).toBe('albena/market')

    const lmRaw = JSON.parse(readFileSync(resolve(process.cwd(), 'data/world/landmarks.json'), 'utf8'))
    const lms = (lmRaw.landmarks ?? lmRaw) as { id: string; at: { area: string; x: number; y: number } }[]
    const byId = Object.fromEntries(lms.map((x) => [x.id, x]))
    expect(cellAt(market, byId.lm_free_market!.at.x, byId.lm_free_market!.at.y)?.kind).toBe('lm_free_market')
    expect(['floor', 'lm_golden_dice']).toContain(cellAt(market, byId.lm_golden_dice!.at.x, byId.lm_golden_dice!.at.y)?.kind)
    expect(cellAt(river, byId.lm_windoath_tower!.at.x, byId.lm_windoath_tower!.at.y)?.kind).toBe('lm_windoath_tower')
    expect(['floor', 'lm_nude_atelier']).toContain(cellAt(river, byId.lm_nude_atelier!.at.x, byId.lm_nude_atelier!.at.y)?.kind)
  })

  it('ships a full-population dev-albena-save.json with lively mercantile NPCs across all 3 terraced districts', () => {
    const savePath = resolve(process.cwd(), 'public/dev-albena-save.json')
    expect(existsSync(savePath)).toBe(true)
    const raw = JSON.parse(readFileSync(savePath, 'utf8'))
    const state = raw.state ?? raw
    expect(state.position?.area).toBe('albena/gate')
    const rosterLen = state.rosters?.albena?.members?.length ?? 0
    expect(rosterLen).toBeGreaterThanOrEqual(130)
    const outdoorTotal =
      peopleHere(state, 'albena/gate').length
      + peopleHere(state, 'albena/market').length
      + peopleHere(state, 'albena/river').length
    expect(outdoorTotal).toBeGreaterThanOrEqual(20)
  })
})

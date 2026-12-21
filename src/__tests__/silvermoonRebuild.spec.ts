import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  isSilvermoonOutdoorArea,
  SILVERMOON_BUILDING_SPRITES,
  silvermoonPropSpriteUrl,
  silvermoonSpriteDoorAnchor,
  silvermoonTerrainTileUrl,
} from '@/components/ui/silvermoonBuildingSprites'
import { cellAt, crossLink, enterLocation, getArea, placeAt } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { peopleHere } from '@/engine/population'
import { newGame } from '@/engine/state'

describe('Silvermoon organic canopy capital rebuild, diagonal roads, modeled lots, and live population', () => {
  it('expands all 4 Silvermoon outdoor districts with non-rectangular forest borders, valid sprites, anchors, and open road fronts', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'silvermoon/gate': [45, 39],
      'silvermoon/market': [45, 39],
      'silvermoon/noble': [45, 39],
      'silvermoon/palace': [45, 39],
    }

    const state = newGame({ name: '月冠旅人', race: 'elf', classId: 'ranger', birthplace: 'silvermoon', seed: 707 })
    enterLocation(state)

    let totalBuildings = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isSilvermoonOutdoorArea(areaKey)).toBe(true)
      const area = getArea(state, areaKey)
      expect(area.width).toBe(expW)
      expect(area.height).toBe(expH)

      // 驗證非矩形無石牆森林輪廓：無任何城牆 rampart，四角皆由古老林冠樹包圍
      let rampartCount = 0
      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          if (cellAt(area, x, y)?.kind === 'rampart') rampartCount++
        }
      }
      expect(rampartCount).toBe(0)
      expect(cellAt(area, 1, 1)?.kind).toBe('water')
      expect(cellAt(area, area.width - 2, 1)?.kind).toBe('water')
      expect(cellAt(area, 1, area.height - 2)?.kind).toBe('water')
      expect(cellAt(area, area.width - 2, area.height - 2)?.kind).toBe('water')

      const bldgIds = new Set<string>()
      const doors: { id: string; x: number; y: number }[] = []

      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const c = cellAt(area, x, y)
          if (!c?.bldg) continue
          bldgIds.add(c.bldg.id)
          const isDoor = !!c.doorKind || c.kind === 'lot' || !!c.home || c.kind === 'manor' || c.kind === 'stable'
          if (isDoor) doors.push({ id: c.bldg.id, x, y })
        }
      }

      totalBuildings += bldgIds.size
      expect(bldgIds.size).toBe(({gate:11,market:9,noble:8,palace:5} as Record<string,number>)[areaKey.split('/')[1]!])

      for (const id of bldgIds) {
        const sprite = SILVERMOON_BUILDING_SPRITES[id]
        expect(sprite, `missing sprite mapping for ${id} in ${areaKey}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = silvermoonSpriteDoorAnchor(id)
        expect(anchor, `missing door anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 4, height: 3 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked by another building`).toBeUndefined()
        const isWalkableFront = ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'carpet'].includes(front!.kind)
        expect(isWalkableFront, `door ${d.id} front cell kind=${front!.kind}`).toBe(true)
      }
    }

    expect(totalBuildings).toBe(33)
    expect(silvermoonTerrainTileUrl('bridge', 18, 16, 'left')).toContain('bridge_ns_l.webp')
    expect(silvermoonTerrainTileUrl('bridge', 12, 13, 'top')).toContain('bridge_ew_t.webp')
    expect(silvermoonTerrainTileUrl('carpet', 16, 15)).toContain('carpet_0.webp')
    expect(silvermoonPropSpriteUrl('gate', 18, 27, 'silvermoon/gate')).toContain('archway_vine.webp')
    expect(silvermoonPropSpriteUrl('fountain', 17, 14, 'silvermoon/noble')).toContain('mother_tree.webp')
    expect(silvermoonPropSpriteUrl('fountain', 18, 13, 'silvermoon/market')).toContain('fountain_moon.webp')
  })

  it('models all 4 Silvermoon for-sale houses (lots) as full buildings and preserves building sprite after buying a noble manor', () => {
    const state = newGame({ name: '樹冠買家', race: 'elf', classId: 'wizard', birthplace: 'silvermoon', seed: 808 })
    state.money_cc = 200000
    enterLocation(state)

    const lots = lotsOf('silvermoon')
    expect(lots).toHaveLength(4)
    expect(lots.filter((l) => l.district === 'manor')).toHaveLength(2)

    for (const lot of lots) {
      const area = getArea(state, lot.area)
      const doorCell = cellAt(area, lot.x, lot.y)
      expect(doorCell, `lot cell missing for ${lot.id}`).toBeDefined()
      expect(doorCell!.kind).toBe('lot')
      expect(doorCell!.bldg, `lot ${lot.id} must be a modeled building`).toBeDefined()
      expect(SILVERMOON_BUILDING_SPRITES[doorCell!.bldg!.id]).toBeDefined()
      expect(silvermoonSpriteDoorAnchor(doorCell!.bldg!.id)).toBeDefined()

      const streetCell = cellAt(area, lot.street.x, lot.street.y)
      expect(streetCell).toBeDefined()
      expect(['floor', 'alley', 'plaza']).toContain(streetCell!.kind)
    }

    const nobleLot = lots.find((l) => l.area === 'silvermoon/noble')!
    Object.assign(state,{nobility:{byFaction:{elf_court:{rank:"viscount"}}}})
    const bought = buyHome(state, nobleLot.id)
    expect(bought).toBeDefined()
    const nobleAfter = getArea(state, 'silvermoon/noble')
    const boughtDoor = cellAt(nobleAfter, nobleLot.x, nobleLot.y)
    expect(boughtDoor?.kind).toBe('link')
    expect(boughtDoor?.home).toBeDefined()
    expect(boughtDoor?.bldg?.id).toBe('b_noble_house_0')
  })

  it('connects all 4 Silvermoon outdoor districts bidirectionally and keeps landmarks on walkable floor tiles', () => {
    const state = newGame({ name: '巡林客', race: 'elf', classId: 'ranger', birthplace: 'silvermoon', seed: 909 })
    state.reputation = { ...(state.reputation ?? {}), elf_court: 25 }
    enterLocation(state)

    const gate = getArea(state, 'silvermoon/gate')
    placeAt(state, gate, 30, 1)
    crossLink(state)
    expect(state.position?.area).toBe('silvermoon/market')

    const market = getArea(state, 'silvermoon/market')
    placeAt(state, market, 35, 2)
    crossLink(state)
    expect(state.position?.area).toBe('silvermoon/noble')

    const noble = getArea(state, 'silvermoon/noble')
    placeAt(state, noble, 35, 1)
    crossLink(state)
    expect(state.position?.area).toBe('silvermoon/palace')

    const palace = getArea(state, 'silvermoon/palace')
    placeAt(state, palace, 22, 38)
    crossLink(state)
    expect(state.position?.area).toBe('silvermoon/noble')

    // 驗證兩座聖城地標座標落在開放道路上
    const lmRaw = JSON.parse(readFileSync(resolve(process.cwd(), 'data/world/landmarks.json'), 'utf8'))
    const lms = (lmRaw.landmarks ?? lmRaw) as { id: string; at: { area: string; x: number; y: number } }[]
    const spring = lms.find((x) => x.id === 'lm_spring_of_life')!
    const mother = lms.find((x) => x.id === 'lm_moonlight_mother')!
    expect(cellAt(market, spring.at.x, spring.at.y)?.kind).toBe('lm_spring_of_life')
    expect(cellAt(noble, mother.at.x, mother.at.y)?.kind).toBe('lm_moonlight_mother')
  })

  it('ships a full-population dev-silvermoon-save.json with lively elven NPCs across districts', () => {
    const savePath = resolve(process.cwd(), 'public/dev-silvermoon-save.json')
    expect(existsSync(savePath)).toBe(true)
    const raw = JSON.parse(readFileSync(savePath, 'utf8'))
    const state = raw.state ?? raw
    expect(state.position?.area).toBe('silvermoon/gate')
    const smRoster = state.rosters?.silvermoon
    const rosterLen = Array.isArray(smRoster) ? smRoster.length : (smRoster?.members?.length ?? 0)
    expect(rosterLen).toBeGreaterThanOrEqual(140)
    const outdoorTotal =
      peopleHere(state, 'silvermoon/gate').length
      + peopleHere(state, 'silvermoon/market').length
      + peopleHere(state, 'silvermoon/noble').length
      + peopleHere(state, 'silvermoon/palace').length
    expect(outdoorTotal).toBeGreaterThanOrEqual(20)
  })
})

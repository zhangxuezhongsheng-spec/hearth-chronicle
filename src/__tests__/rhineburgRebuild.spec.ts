import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  isRhineburgOutdoorArea,
  RHINEBURG_BUILDING_SPRITES,
  rhineburgCustomMilitaryProps,
  rhineburgPropSpriteUrl,
  rhineburgSpriteDoorAnchor,
  rhineburgTerrainTileUrl,
} from '@/components/ui/rhineburgBuildingSprites'
import { landmarkDef } from '@/engine/data'
import { cellAt, crossLink, enterLocation, getArea, placeAt, walkable } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { initializeWorldPopulation, peopleHere, syncWorldNpcMovement } from '@/engine/population'
import { newGame } from '@/engine/state'
import { prebuildTradeStaff } from '@/engine/trade'
import { initializeMarketPopulation } from '@/engine/companions'

describe('Rhineburg military fortress capital expansion & visual asset kit', () => {
  it('archives all 8 newly created Rhineburg military landmark & fortress sprites into modular manifest and disk', () => {
    const mfPath = resolve(process.cwd(), 'public/sprites/modular/manifest.json')
    expect(existsSync(mfPath)).toBe(true)
    const mf = JSON.parse(readFileSync(mfPath, 'utf8')) as {
      total: number
      items: { style: string; category: string; name: string; path: string }[]
    }
    expect(mf.total).toBeGreaterThanOrEqual(520)

    for (const rel of [
      'public/sprites/modular/medieval/reference_buildings/rhine_knight_academy.webp',
      'public/sprites/modular/medieval/reference_buildings/rhine_imperial_armory.webp',
      'public/sprites/modular/medieval/reference_buildings/rhine_citadel_palace.webp',
      'public/sprites/modular/medieval/reference_buildings/rhine_mage_academy.webp',
      'public/sprites/modular/medieval/reference_buildings/rhine_barracks.webp',
      'public/sprites/modular/medieval/special/rhine_fortress_gate.webp',
      'public/sprites/modular/medieval/special/rhine_bastion_tower.webp',
      'public/sprites/modular/medieval/special/rhine_parade_dais.webp',
    ]) {
      expect(existsSync(resolve(process.cwd(), rel)), `missing modular piece ${rel}`).toBe(true)
    }
  })

  it('expands all 5 Rhineburg outdoor districts with valid sprites, anchors, military props, and road-facing doors', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'rhineburg/gate': [38, 28],
      'rhineburg/avenue': [40, 28],
      'rhineburg/lower': [34, 26],
      'rhineburg/noble': [34, 26],
      'rhineburg/palace': [34, 26],
    }

    const state = newGame({ name: '帝國騎士', race: 'human', classId: 'fighter', birthplace: 'rhineburg', seed: 707 })
    enterLocation(state)

    let totalBuildings = 0
    let totalMilProps = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isRhineburgOutdoorArea(areaKey)).toBe(true)
      const area = getArea(state, areaKey)
      expect(area.width).toBe(expW)
      expect(area.height).toBe(expH)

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
      expect(bldgIds.size).toBeGreaterThanOrEqual(9)

      for (const id of bldgIds) {
        const sprite = RHINEBURG_BUILDING_SPRITES[id]
        expect(sprite, `missing sprite mapping for ${id} in ${areaKey}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = rhineburgSpriteDoorAnchor(id)
        expect(anchor, `missing door anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 4, height: 3 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) missing front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked by building`).toBeUndefined()
        const okFront = ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'carpet'].includes(front!.kind) || front!.kind.startsWith('lm_')
        expect(okFront, `door ${d.id} front kind=${front!.kind}`).toBe(true)
      }

      const milProps = rhineburgCustomMilitaryProps(areaKey)
      totalMilProps += milProps.length
      for (const mp of milProps) {
        const rel = mp.src.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing military prop ${rel}`).toBe(true)
      }
    }

    expect(totalBuildings).toBeGreaterThanOrEqual(90)
    expect(totalMilProps).toBeGreaterThanOrEqual(70)
    expect(rhineburgTerrainTileUrl('bridge', 18, 27, 'left')).toContain('bridge_ns_l.webp')
    expect(rhineburgTerrainTileUrl('bridge', 10, 14, 'top')).toContain('bridge_ew_t.webp')
    expect(rhineburgTerrainTileUrl('rampart', 6, 1)).toContain('rampart_')
    expect(rhineburgPropSpriteUrl('battlement', 1, 1)).toContain('bastion_tower.webp')
  })

  it('places all 4 Rhineburg landmarks on walkable cells and supports cross-district traversal & buying all 4 lots', () => {
    const state = newGame({ name: '帝國騎士', race: 'human', classId: 'fighter', birthplace: 'rhineburg', seed: 808 })
    state.money_cc = 500000
    state.reputation.rhine_empire = 30
    enterLocation(state)

    for (const lmId of ['lm_knight_academy', 'lm_imperial_armory', 'lm_wives_salon', 'lm_lower_massage']) {
      const lm = landmarkDef(lmId)
      expect(lm, `missing landmark ${lmId}`).toBeDefined()
      const area = getArea(state, lm!.at.area)
      const cell = cellAt(area, lm!.at.x, lm!.at.y)
      expect(cell && walkable(cell), `landmark ${lmId} at ${lm!.at.area}(${lm!.at.x},${lm!.at.y}) not walkable`).toBe(true)
    }

    // 驗證 4 棟待售房皆可正常購買
    const lots = lotsOf('rhineburg')
    expect(lots).toHaveLength(4)
    expect(lots.some((l) => l.district === 'manor')).toBe(true)
    for (const lot of lots) {
      const area = getArea(state, lot.area)
      const front = cellAt(area, lot.street.x, lot.street.y)
      expect(front && walkable(front)).toBe(true)
      placeAt(state, area, lot.street.x, lot.street.y)
      const r = buyHome(state, lot.id)
      expect(r.outcome.result).not.toBe('fail')
    }

    // 驗證五大區跨區連接完整暢通：gate -> avenue -> noble -> palace，以及 gate -> lower
    placeAt(state, getArea(state, 'rhineburg/gate'), 36, 15)
    crossLink(state)
    expect(state.position?.area).toBe('rhineburg/avenue')

    placeAt(state, getArea(state, 'rhineburg/avenue'), 19, 1)
    crossLink(state)
    expect(state.position?.area).toBe('rhineburg/noble')

    placeAt(state, getArea(state, 'rhineburg/noble'), 16, 1)
    crossLink(state)
    expect(state.position?.area).toBe('rhineburg/palace')

    placeAt(state, getArea(state, 'rhineburg/gate'), 1, 15)
    crossLink(state)
    expect(state.position?.area).toBe('rhineburg/lower')
  })

  it('builds a valid full-population Rhineburg dev showcase save when GEN_RHINEBURG_SAVE=1', () => {
    if (process.env.GEN_RHINEBURG_SAVE !== '1') return
    const state = newGame({ name: '萊茵見習騎士', race: 'human', classId: 'paladin', birthplace: 'rhineburg', seed: 909 })
    state.money_cc = 150000
    state.reputation.rhine_empire = 30
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)
    initializeMarketPopulation(state, 22)
    enterLocation(state)
    // 預載並揭開萊茵堡五大室外城區完整迷霧，方便直接巡城檢閱
    for (const key of ['rhineburg/gate', 'rhineburg/avenue', 'rhineburg/lower', 'rhineburg/noble', 'rhineburg/palace']) {
      const a = getArea(state, key)
      a.seen = new Array<number>(a.width * a.height).fill(1)
    }
    placeAt(state, getArea(state, 'rhineburg/gate'), 18, 19)
    state.time.hour = 10
    state.time.minute = 0
    syncWorldNpcMovement(state)
    expect(peopleHere(state).length).toBeGreaterThan(15)
    const outPath = resolve(process.cwd(), 'public/dev-rhineburg-save.json')
    writeFileSync(outPath, JSON.stringify({ state }), 'utf8')
    expect(existsSync(outPath)).toBe(true)
  })
})

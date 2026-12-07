import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  DAWNLIGHT_BUILDING_SPRITES,
  dawnlightSpriteDoorAnchor,
} from '@/components/ui/dawnlightBuildingSprites'
import {
  isSorielOutdoorArea,
  SORIEL_BUILDING_SPRITES,
  sorielPropSpriteUrl,
  sorielSpriteDoorAnchor,
  sorielTerrainTileUrl,
} from '@/components/ui/sorielBuildingSprites'
import { cellAt, crossLink, currentArea, enterLocation, getArea, placeAt, position, walkable } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { initializeWorldPopulation, peopleHere } from '@/engine/population'
import { newGame } from '@/engine/state'

describe('Soriel grand capital expansion, modular buildings, and modeled for-sale homes', () => {
  it('stores all 10 newly generated Soriel medieval modular sprites in manifest and on disk', () => {
    const mfPath = resolve(process.cwd(), 'public/sprites/modular/manifest.json')
    expect(existsSync(mfPath)).toBe(true)
    const mf = JSON.parse(readFileSync(mfPath, 'utf8')) as {
      total: number
      items: { style: string; category: string; name: string; path: string }[]
    }
    expect(mf.total).toBeGreaterThanOrEqual(495)
    for (const rel of [
      'public/sprites/modular/medieval/reference_buildings/grand_cathedral.webp',
      'public/sprites/modular/medieval/reference_buildings/noble_villa.webp',
      'public/sprites/modular/medieval/reference_buildings/magic.webp',
      'public/sprites/modular/medieval/reference_buildings/jeweler.webp',
      'public/sprites/modular/medieval/reference_buildings/carver.webp',
      'public/sprites/modular/medieval/reference_buildings/tattoo.webp',
      'public/sprites/modular/medieval/reference_buildings/bathhouse.webp',
      'public/sprites/modular/medieval/special/rampart_wall.webp',
      'public/sprites/modular/medieval/special/rampart_tower.webp',
      'public/sprites/modular/medieval/special/city_gate.webp',
    ]) {
      expect(existsSync(resolve(process.cwd(), rel)), `missing modular piece ${rel}`).toBe(true)
    }
  })

  it('expands all 4 Soriel outdoor districts with valid sprites, disk files, door anchors, and road-facing doors', () => {
    const expectedSizes: Record<string, [number, number]> = {
      'soriel/pilgrim': [38, 28],
      'soriel/market': [40, 30],
      'soriel/sanctum': [36, 28],
      'soriel/harbor': [36, 28],
    }

    const state = newGame({ name: '聖城旅人', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 303 })
    enterLocation(state)

    let totalBuildings = 0
    for (const [areaKey, [expW, expH]] of Object.entries(expectedSizes)) {
      expect(isSorielOutdoorArea(areaKey)).toBe(true)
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
      expect(bldgIds.size).toBeGreaterThanOrEqual(32)

      for (const id of bldgIds) {
        const sprite = SORIEL_BUILDING_SPRITES[id]
        expect(sprite, `missing sprite mapping for ${id} in ${areaKey}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = sorielSpriteDoorAnchor(id)
        expect(anchor, `missing door anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 4, height: 3 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      // 嚴格驗證「先修路、再放房」：每扇功能大門與待售房大門正下方 y+1 均為開放可行走道路
      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell blocked by another building`).toBeUndefined()
        const isWalkableFront = ['floor', 'alley', 'plaza', 'bridge', 'gate', 'link'].includes(front!.kind) || front!.kind.startsWith('lm_')
        expect(isWalkableFront, `door ${d.id} front cell kind=${front!.kind}`).toBe(true)
      }
    }

    expect(totalBuildings).toBe(158)
    expect(sorielTerrainTileUrl('bridge', 18, 0, 'left')).toContain('bridge_ns_l.webp')
    expect(sorielTerrainTileUrl('bridge', 0, 14, 'top')).toContain('bridge_ew_t.webp')
    expect(sorielTerrainTileUrl('rampart', 5, 1)).toContain('rampart.webp')
    expect(sorielPropSpriteUrl('gate', 18, 26)).toContain('city_gate.webp')
    expect(sorielPropSpriteUrl('battlement', 1, 1)).toContain('rampart_tower.webp')
  })

  it('models all 4 for-sale houses (lots) as full buildings with sprites & door anchors and allows buying them', () => {
    const state = newGame({ name: '王都買家', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 404 })
    state.money_cc = 200000
    enterLocation(state)

    const lots = lotsOf('soriel')
    expect(lots).toHaveLength(4)
    expect(lots.some((l) => l.district === 'manor')).toBe(true)

    for (const lot of lots) {
      const area = getArea(state, lot.area)
      const doorCell = cellAt(area, lot.x, lot.y)
      expect(doorCell, `lot cell missing for ${lot.id}`).toBeDefined()
      expect(doorCell!.kind).toBe('lot')
      expect(doorCell!.bldg, `for-sale lot ${lot.id} MUST belong to a modeled building!`).toBeDefined()
      expect(SORIEL_BUILDING_SPRITES[doorCell!.bldg!.id], `missing sprite for lot building ${doorCell!.bldg!.id}`).toBeDefined()
      expect(sorielSpriteDoorAnchor(doorCell!.bldg!.id), `missing doorAnchor for lot building ${doorCell!.bldg!.id}`).toBeDefined()

      const streetCell = cellAt(area, lot.street.x, lot.street.y)
      expect(streetCell, `lot street cell missing for ${lot.id}`).toBeDefined()
      expect(['floor', 'alley', 'plaza']).toContain(streetCell!.kind)
    }

    // 測試實際購買內環貴族區待售莊園豪宅後，門格依然完整保留建築建模並可走入宅邸
    const nobleLot = lots.find((l) => l.area === 'soriel/sanctum')!
    const bought = buyHome(state, nobleLot.id)
    expect(bought).toBeDefined()
    expect(Object.keys(state.homes ?? {}).length).toBe(1)
    const sanctumAfter = getArea(state, 'soriel/sanctum')
    const boughtDoor = cellAt(sanctumAfter, nobleLot.x, nobleLot.y)
    expect(boughtDoor?.kind).toBe('link')
    expect(boughtDoor?.home).toBeDefined()
    expect(boughtDoor?.bldg?.id).toBe('b_sanctum_lot_0')
  })

  it('connects all 4 Soriel outdoor districts bidirectionally and keeps all 19 facility interiors enterable', () => {
    const state = newGame({ name: '巡城者', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 505 })
    enterLocation(state)

    const pilgrim = getArea(state, 'soriel/pilgrim')
    // 1: pilgrim <-> market
    placeAt(state, pilgrim, 18, 1)
    crossLink(state)
    expect(state.position?.area).toBe('soriel/market')
    const market = getArea(state, 'soriel/market')
    placeAt(state, market, 19, 28)
    crossLink(state)
    expect(state.position?.area).toBe('soriel/pilgrim')

    // 2: pilgrim <-> sanctum
    placeAt(state, pilgrim, 1, 14)
    crossLink(state)
    expect(state.position?.area).toBe('soriel/sanctum')
    const sanctum = getArea(state, 'soriel/sanctum')
    placeAt(state, sanctum, 34, 14)
    crossLink(state)
    expect(state.position?.area).toBe('soriel/pilgrim')

    // 3: pilgrim <-> harbor
    placeAt(state, pilgrim, 36, 14)
    crossLink(state)
    expect(state.position?.area).toBe('soriel/harbor')
    const harbor = getArea(state, 'soriel/harbor')
    placeAt(state, harbor, 1, 9)
    crossLink(state)
    expect(state.position?.area).toBe('soriel/pilgrim')

    // 驗證四大城區全部 19 間既有室內均可正常進入與離開
    let indoorCount = 0
    for (const key of ['soriel/pilgrim', 'soriel/market', 'soriel/sanctum', 'soriel/harbor']) {
      const a = getArea(state, key)
      for (let y = 0; y < a.height; y++) {
        for (let x = 0; x < a.width; x++) {
          const c = cellAt(a, x, y)
          if (c?.doorKind && c.link?.area.endsWith('_in')) {
            indoorCount++
            placeAt(state, a, x, y)
            crossLink(state)
            expect(state.position?.area).toBe(c.link.area)
            crossLink(state)
            expect(state.position?.area).toBe(key)
          }
        }
      }
    }
    expect(indoorCount).toBe(19)
  })

  it('rescues legacy saves whose player position falls inside a rebuilt building and populates lively NPCs across all 4 Soriel districts', () => {
    const state = newGame({ name: '王都巡查', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 606 })
    initializeWorldPopulation(state)
    state.time.hour = 10
    enterLocation(state)

    // 1. 模擬舊存檔主角座標落入新版 b_pilgrim_manor 建築牆體內 (12, 18)：currentArea 應自動把主角救回鄰近開放街道格
    state.position = { area: 'soriel/pilgrim', x: 12, y: 18 }
    const rescuedArea = currentArea(state)
    const p = position(state)
    const curCell = cellAt(rescuedArea, p.x, p.y)
    expect(curCell).toBeDefined()
    expect(walkable(curCell)).toBe(true)
    expect(curCell!.bldg).toBeUndefined()

    // 2. 驗證索里耶爾 4 大室外城區均有人氣充沛的活人 NPC
    let totalOutdoor = 0
    for (const key of ['soriel/pilgrim', 'soriel/market', 'soriel/sanctum', 'soriel/harbor']) {
      const a = getArea(state, key)
      const cx = key === 'soriel/market' ? 19 : 17
      const cy = key === 'soriel/harbor' ? 9 : 14
      placeAt(state, a, cx, cy)
      const cnt = peopleHere(state).length
      expect(cnt, `${key} should have lively outdoor NPCs`).toBeGreaterThanOrEqual(8)
      totalOutdoor += cnt
    }
    expect(totalOutdoor).toBeGreaterThanOrEqual(45)

    // 3. 驗證 public/dev-soriel-save.json 已包含完整人口名單，不會呈現空城
    const devSavePath = resolve(process.cwd(), 'public/dev-soriel-save.json')
    expect(existsSync(devSavePath)).toBe(true)
    const devSave = JSON.parse(readFileSync(devSavePath, 'utf8')) as {
      state: { rosters?: Record<string, { members: string[] }>; npcs?: Record<string, unknown> }
    }
    expect(devSave.state.rosters?.soriel?.members.length ?? 0).toBeGreaterThanOrEqual(150)
    expect(Object.keys(devSave.state.npcs ?? {}).length).toBeGreaterThanOrEqual(500)
  })

  it('keeps Dawnlight 32x32 completely connected with zero unreachable road cells and clear main avenues', () => {
    const state = newGame({ name: '晨光旅人', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 707 })
    enterLocation(state)
    const city = getArea(state, 'dawnlight/gate')
    expect(city.width).toBe(32)
    expect(city.height).toBe(32)

    // BFS 從南城門 (15, 30) 掃描所有可通行格，斷言零不可達孤島
    const q: [number, number][] = [[15, 30]]
    const vis = new Set<number>([30 * city.width + 15])
    while (q.length) {
      const [cx, cy] = q.shift()!
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= city.width || ny >= city.height) continue
        const idx = ny * city.width + nx
        if (vis.has(idx)) continue
        if (walkable(cellAt(city, nx, ny))) {
          vis.add(idx)
          q.push([nx, ny])
        }
      }
    }
    const unreachable: string[] = []
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        if (walkable(cellAt(city, x, y)) && !vis.has(y * city.width + x)) {
          unreachable.push(`(${x},${y})`)
        }
      }
    }
    expect(unreachable).toEqual([])

    // 三條主幹橫道 y=6, 23, 29 全線暢通
    for (const y of [6, 23, 29]) {
      for (let x = 3; x <= 28; x++) {
        expect(walkable(cellAt(city, x, y)), `Dawnlight main road (${x},${y}) blocked`).toBe(true)
      }
    }

    // 全部 36 棟晨光城建築已切換至模組化像素庫，磁碟檔案與門錨 100% 齊全
    const dlBldgs = new Set<string>()
    for (const c of city.cells) if (c.bldg) dlBldgs.add(c.bldg.id)
    expect(dlBldgs.size).toBe(36)
    for (const id of dlBldgs) {
      const sprite = DAWNLIGHT_BUILDING_SPRITES[id]
      expect(sprite, `missing modular sprite for Dawnlight ${id}`).toBeDefined()
      expect(sprite).not.toContain('review-buildings')
      const rel = sprite!.replace(/^\//, '')
      expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
      expect(dawnlightSpriteDoorAnchor(id), `missing door anchor for Dawnlight ${id}`).toBeDefined()
    }
  })
})

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alignSpriteToDoor } from '@/components/ui/dawnlightDoorAlignment'
import {
  isRivervaleOutdoorArea,
  RIVERVALE_BUILDING_SPRITES,
  rivervalePropSpriteUrl,
  rivervaleSpriteDoorAnchor,
  rivervaleTerrainTileUrl,
} from '@/components/ui/rivervaleBuildingSprites'
import { cellAt, crossLink, enterLocation, getArea, placeAt, walkable } from '@/engine/grid'
import { newGame } from '@/engine/state'

describe('Modular town asset library & Rivervale road-first rebuild', () => {
  it('stores all 4 regional modular pixel libraries (medieval, snow, elf, desert) with manifest and files on disk', () => {
    const mfPath = resolve(process.cwd(), 'public/sprites/modular/manifest.json')
    expect(existsSync(mfPath)).toBe(true)
    const mf = JSON.parse(readFileSync(mfPath, 'utf8')) as {
      total: number
      styles: string[]
      items: { style: string; category: string; name: string; path: string }[]
    }
    expect(mf.styles).toEqual(['medieval', 'snow', 'elf', 'desert'])
    expect(mf.total).toBeGreaterThanOrEqual(450)
    for (const style of mf.styles) {
      expect(mf.items.some((x) => x.style === style)).toBe(true)
    }
    // 抽檢關鍵散件與補生成的河水/石橋/裁縫鋪/密信屋均實際落盤
    for (const rel of [
      'public/sprites/modular/medieval/roads/water_river.webp',
      'public/sprites/modular/medieval/roads/bridge_ns.webp',
      'public/sprites/modular/medieval/special/fountain_stone.webp',
      'public/sprites/modular/medieval/reference_buildings/tailor.webp',
      'public/sprites/modular/medieval/reference_buildings/informant.webp',
      'public/sprites/rivervale/tiles/bridge_ns_l.webp',
      'public/sprites/rivervale/tiles/bridge_ns_r.webp',
    ]) {
      expect(existsSync(resolve(process.cwd(), rel)), `missing ${rel}`).toBe(true)
    }
  })

  it('registers all Rivervale modular buildings with valid sprites, disk files, and precise door anchors', () => {
    expect(isRivervaleOutdoorArea('rivervale/bank')).toBe(true)
    expect(isRivervaleOutdoorArea('rivervale/upper')).toBe(true)
    expect(isRivervaleOutdoorArea('dawnlight/gate')).toBe(false)

    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 101 })
    enterLocation(state)

    for (const areaKey of ['rivervale/bank', 'rivervale/upper']) {
      const area = getArea(state, areaKey)
      const bldgIds = new Set<string>()
      const doors: { id: string; x: number; y: number }[] = []

      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const c = cellAt(area, x, y)
          if (!c?.bldg) continue
          bldgIds.add(c.bldg.id)
          const isDoor = !!c.doorKind || c.kind === 'manor' || c.kind === 'stable'
          if (isDoor) doors.push({ id: c.bldg.id, x, y })
        }
      }

      for (const id of bldgIds) {
        const sprite = RIVERVALE_BUILDING_SPRITES[id]
        expect(sprite, `missing sprite mapping for ${id} in ${areaKey}`).toBeDefined()
        const rel = sprite!.replace(/^\//, '')
        expect(existsSync(resolve(process.cwd(), 'public', rel)), `missing disk file ${rel}`).toBe(true)
        const anchor = rivervaleSpriteDoorAnchor(id)
        expect(anchor, `missing door anchor for ${id}`).toBeDefined()
        const aligned = alignSpriteToDoor({ left: 0, top: 0, width: 4, height: 3 }, 5, 5, anchor!)
        expect(aligned.width).toBeGreaterThan(0)
        expect(aligned.height).toBeGreaterThan(0)
      }

      // 嚴格檢查「先畫路、再放房」：每扇功能建築大門正下方 y+1 皆為可通行道路／廣場格
      for (const d of doors) {
        const front = cellAt(area, d.x, d.y + 1)
        expect(front, `door ${d.id} at (${d.x},${d.y}) has no front cell`).toBeDefined()
        expect(front!.bldg, `door ${d.id} front cell should not be blocked by another building`).toBeUndefined()
        expect(walkable(front), d.id).toBe(true)
        expect(['floor', 'alley', 'plaza', 'bridge', 'gate', 'link', 'lm_silverscale_inn']).toContain(front!.kind)
      }
    }

    // 確認河谷鎮地磚與道具皆可解析
    expect(rivervaleTerrainTileUrl('bridge', 14, 10, 'left')).toContain('bridge_ns_l.webp')
    expect(rivervaleTerrainTileUrl('bridge', 15, 10, 'right')).toContain('bridge_ns_r.webp')
    expect(rivervaleTerrainTileUrl('water', 3, 10)).toContain('water_')
    expect(rivervalePropSpriteUrl('fountain', 14, 15)).toContain('fountain.webp')
  })

  it('connects Rivervale bank and upper districts bidirectionally and keeps the seven interiors and both outdoor services accessible', () => {
    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 202 })
    enterLocation(state)

    const bank = getArea(state, 'rivervale/bank')
    expect(bank.width).toBe(61)
    expect(bank.height).toBe(43)
    placeAt(state, bank, 18, 10)
    crossLink(state)
    expect(state.position?.area).toBe('rivervale/upper')
    const upper = getArea(state, 'rivervale/upper')
    expect(upper.width).toBe(31)
    expect(upper.height).toBe(20)
    placeAt(state, upper, 15, 17)
    crossLink(state)
    expect(state.position?.area).toBe('rivervale/bank')
    expect(cellAt(bank,16,32)?.kind).toBe('smithy')
    expect(cellAt(bank,48,14)?.kind).toBe('shop')
    const bankDoors = [
      { x: 16, y: 15, target: 'rivervale/bank_g_in' },
      { x: 55, y: 21, target: 'rivervale/bank_d_in' },
      { x: 42, y: 16, target: 'rivervale/bank_t_in' },
      { x: 47, y: 34, target: 'rivervale/bank_i_in' },
    ]
    for (const d of bankDoors) {
      placeAt(state, bank, d.x, d.y)
      crossLink(state)
      expect(state.position?.area, `entering (${d.x},${d.y})`).toBe(d.target)
      crossLink(state)
      expect(state.position?.area, `exiting ${d.target}`).toBe('rivervale/bank')
    }

    const upperDoors = [
      { x: 15, y: 6, target: 'rivervale/upper_c_in' },
      { x: 5, y: 8, target: 'rivervale/upper_n_in' },
      { x: 24, y: 14, target: 'rivervale/upper_b_in' },
    ]
    for (const d of upperDoors) {
      placeAt(state, upper, d.x, d.y)
      crossLink(state)
      expect(state.position?.area, `entering upper (${d.x},${d.y})`).toBe(d.target)
      crossLink(state)
      expect(state.position?.area, `exiting ${d.target}`).toBe('rivervale/upper')
    }
  })
})

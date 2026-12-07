import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { itemRules } from '@/engine/data'
import { buyHome, furnitureIn, lotsOf, placeFurniture, rotateFurniture, takeFurniture } from '@/engine/homes'
import { furnitureFootprint, resolveFurnitureAnchor } from '@/engine/furnitureFootprint'
import { HOME_TILE_FILES } from '@/components/ui/homeTileSprites'
import { getArea, placeAt } from '@/engine/grid'
import { newGame } from '@/engine/state'
import { parseSaveFile } from '@/stores/saves'
import {
  FURNITURE_SPRITES,
  furnitureAllowedDirs,
  furnitureSpriteUrl,
  isFlatFurniture,
  nextFurnitureAllowedDir,
} from '@/components/ui/furnitureSprites'
import { generateHouseDecorSave } from '../../scripts/generate-house-decor-save'

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('furniture orthographic multi-direction pixel sprites', () => {
  it('provides valid transparent PNG sprites for every built-in furniture item and every allowed direction', () => {
    const furnitureItems = itemRules.items.filter((i) => i.category === 'furniture')
    expect(furnitureItems.length).toBeGreaterThanOrEqual(42)

    const pubDir = resolve(process.cwd(), 'public')
    let totalFilesChecked = 0

    for (const item of furnitureItems) {
      const meta = FURNITURE_SPRITES[item.name]
      expect(meta, `missing sprite meta for furniture: ${item.name}`).toBeTruthy()
      const dirs = furnitureAllowedDirs(item.name)
      expect(dirs.length).toBeGreaterThanOrEqual(1)

      for (const dir of dirs) {
        const url = furnitureSpriteUrl(item.name, dir)
        expect(url, `missing sprite url for ${item.name} [${dir}]`).toBeTruthy()
        const rel = url!.replace(/^\/+/, '')
        const filePath = resolve(pubDir, rel)
        expect(existsSync(filePath), `missing PNG file: ${filePath}`).toBe(true)
        const buf = readFileSync(filePath)
        expect(buf.length, `PNG too small: ${filePath}`).toBeGreaterThan(200)
        expect(buf.subarray(0, 8).equals(PNG_SIG), `invalid PNG header: ${filePath}`).toBe(true)
        totalFilesChecked++
      }
    }

    // 至少涵蓋 42 件基礎 + 四向與橫豎多方向精靈（總計超過 110 張實體透明 PNG）
    expect(totalFilesChecked).toBeGreaterThan(100)

    // 確認 8 張星露谷房間材質地磚／牆面皆存在且為有效 PNG
    for (const tileName of HOME_TILE_FILES) {
      const tilePath = resolve(pubDir, 'assets/home_tiles', tileName)
      expect(existsSync(tilePath), `missing home tile: ${tilePath}`).toBe(true)
      const buf = readFileSync(tilePath)
      expect(buf.length).toBeGreaterThan(500)
      expect(buf.subarray(0, 8).equals(PNG_SIG)).toBe(true)
    }
  })

  it('supports 4-direction rotation for beds/desks/cabinets and H/V toggle for rugs/screens', () => {
    expect(furnitureAllowedDirs('羽毛床')).toEqual(['down', 'left', 'up', 'right'])
    expect(furnitureAllowedDirs('四柱大床')).toEqual(['down', 'left', 'up', 'right'])
    expect(furnitureAllowedDirs('書桌')).toEqual(['down', 'left', 'up', 'right'])
    expect(furnitureAllowedDirs('羊毛地毯')).toEqual(['down', 'right'])
    expect(furnitureAllowedDirs('屏風')).toEqual(['down', 'right'])
    expect(furnitureAllowedDirs('盆栽')).toEqual(['down'])

    expect(nextFurnitureAllowedDir('羽毛床', 'down')).toBe('left')
    expect(nextFurnitureAllowedDir('羽毛床', 'left')).toBe('up')
    expect(nextFurnitureAllowedDir('羽毛床', 'up')).toBe('right')
    expect(nextFurnitureAllowedDir('羽毛床', 'right')).toBe('down')

    expect(nextFurnitureAllowedDir('羊毛地毯', 'down')).toBe('right')
    expect(nextFurnitureAllowedDir('羊毛地毯', 'right')).toBe('down')

    expect(isFlatFurniture('羊毛地毯')).toBe(true)
    expect(isFlatFurniture('傳送陣')).toBe(true)
    expect(isFlatFurniture('羽毛床')).toBe(false)
  })

  it('places, rotates, and removes multi-tile furniture cleanly with anchor cells', () => {
    expect(furnitureFootprint('四柱大床', 'down')).toEqual({ w: 2, h: 2 })
    expect(furnitureFootprint('羽毛床', 'down')).toEqual({ w: 1, h: 2 })
    expect(furnitureFootprint('羽毛床', 'right')).toEqual({ w: 2, h: 1 })
    expect(furnitureFootprint('書桌', 'down')).toEqual({ w: 2, h: 1 })
    expect(furnitureFootprint('書桌', 'right')).toEqual({ w: 1, h: 2 })
    expect(furnitureFootprint('盆栽', 'down')).toEqual({ w: 1, h: 1 })

    const state = newGame({ seed: 12345, name: '測試者', race: 'human', classId: 'fighter', birthplace: 'dawnlight' })
    state.money_cc = 100_000
    const lot = lotsOf('dawnlight')[0]!
    const street = getArea(state, lot.area)
    placeAt(state, street, lot.x, lot.y)
    buyHome(state, lot.id, '多格測試屋')
    const home = Object.values(state.homes!)[0]!
    const ground = home.areas[home.floors.find((k) => home.areas[k]?.homeFloor === 'ground')!]!

    // 找一個 2×2 都是 floor 的空位
    let ox = -1
    let oy = -1
    for (let y = 1; y < ground.height - 2 && ox < 0; y++) {
      for (let x = 1; x < ground.width - 2 && ox < 0; x++) {
        const ok = [
          ground.cells[y * ground.width + x],
          ground.cells[y * ground.width + x + 1],
          ground.cells[(y + 1) * ground.width + x],
          ground.cells[(y + 1) * ground.width + x + 1],
        ].every((c) => c?.kind === 'floor')
        if (ok) { ox = x; oy = y }
      }
    }
    expect(ox).toBeGreaterThan(0)

    state.inventory.push({ name: '羽毛床', qty: 1 })
    placeAt(state, ground, ox, oy)
    // 羽毛床朝右 → 2×1（主格 ox,oy；附屬格 ox+1,oy）
    placeFurniture(state, ground, ox, oy, '羽毛床', 'right')
    expect(ground.cells[oy * ground.width + ox]!.furniture).toBe('羽毛床')
    expect(ground.cells[oy * ground.width + ox + 1]!.furnitureAnchor).toEqual({ x: ox, y: oy })
    expect(resolveFurnitureAnchor(ground, ox + 1, oy)?.x).toBe(ox)
    // 只計入 1 件家具（附屬格絕不重複計數）
    expect(furnitureIn(home).length).toBe(1)

    // 站在附屬格旋轉為朝下 → 1×2（附屬格轉移到 ox, oy+1）
    const next = rotateFurniture(state, ground, ox + 1, oy, 'down')
    expect(next).toBe('down')
    expect(ground.cells[oy * ground.width + ox + 1]!.furnitureAnchor).toBeUndefined()
    expect(ground.cells[(oy + 1) * ground.width + ox]!.furnitureAnchor).toEqual({ x: ox, y: oy })

    // 站在附屬格收起整張床 → 主格與附屬格全清乾淨
    takeFurniture(state, ground, ox, oy + 1)
    expect(ground.cells[oy * ground.width + ox]!.furniture).toBeUndefined()
    expect(ground.cells[(oy + 1) * ground.width + ox]!.furnitureAnchor).toBeUndefined()
  })

  it('ships a valid furnished house preview save with multi-directional orthographic decor', () => {
    if (process.env.GENERATE_HOUSE_DECOR_SAVE === '1') {
      const info = generateHouseDecorSave()
      expect(info.placedCount).toBeGreaterThanOrEqual(20)
    }
    const devPath = resolve(process.cwd(), 'public/dev-house-decor-save.json')
    expect(existsSync(devPath)).toBe(true)
    const parsed = parseSaveFile(readFileSync(devPath, 'utf-8'))
    const homes = Object.values(parsed.state.homes ?? {})
    expect(homes.length).toBeGreaterThanOrEqual(1)
    const placed = furnitureIn(homes[0]!)
    expect(placed.length).toBeGreaterThanOrEqual(20)
    // 確認存檔內包含不同方向（橫擺／豎擺／朝左／朝右／朝上）的實際展示
    const dirsUsed = new Set(placed.map((f) => f.dir ?? 'down'))
    expect(dirsUsed.size).toBeGreaterThanOrEqual(3)
    for (const f of placed) {
      expect(furnitureSpriteUrl(f.name, f.dir), `missing sprite for ${f.name} [${f.dir ?? 'down'}]`).toBeTruthy()
    }
  })
})

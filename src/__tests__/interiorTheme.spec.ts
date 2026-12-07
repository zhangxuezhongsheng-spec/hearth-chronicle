import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { locationById } from '@/engine/data'
import { blocksFor, getArea } from '@/engine/grid'
import { newGame } from '@/engine/state'
import mapsJson from '../../data/world/maps.json'
import {
  ALL_INTERIOR_TILE_THEMES,
  indoorTileUrl,
  resolveBuildingRole,
  resolveIndoorPropSprite,
  resolveInteriorTheme,
} from '@/components/ui/interiorTheme'

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('settlement building interiors: regional Stardew themes, bespoke props, and pathing', () => {
  it('provides valid PNG tile packs for all 9 regional interior themes plus bath water', () => {
    const pub = resolve(process.cwd(), 'public/assets/interior_tiles')
    for (const theme of ALL_INTERIOR_TILE_THEMES) {
      for (const part of ['floor', 'wall_face', 'wall_top', 'carpet'] as const) {
        const p = resolve(pub, `${theme}_${part}.png`)
        expect(existsSync(p), `missing tile: ${p}`).toBe(true)
        const buf = readFileSync(p)
        expect(buf.length).toBeGreaterThan(300)
        expect(buf.subarray(0, 8).equals(PNG_SIG)).toBe(true)
      }
    }
    const waterPath = resolve(pub, 'bath_water.png')
    expect(existsSync(waterPath)).toBe(true)
  })

  it('assigns distinct regional themes across central, elven, eastern, steppe, dwarf, desert, demon, maritime, and sanctum', () => {
    const state = newGame({ seed: 42, name: '巡檢員', race: 'human', classId: 'fighter', birthplace: 'dawnlight' })
    expect(resolveInteriorTheme(getArea(state, 'dawnlight/tavern_in'))).toBe('central')
    expect(resolveInteriorTheme(getArea(state, 'dawnlight/temple_in'))).toBe('sanctum')
    expect(resolveInteriorTheme(getArea(state, 'dawnlight/bank_in'))).toBe('sanctum')
    expect(resolveInteriorTheme(getArea(state, 'silvermoon/gate_t_in'))).toBe('elf')
    expect(resolveInteriorTheme(getArea(state, 'longan/washe_t_in'))).toBe('east')
    expect(resolveInteriorTheme(getArea(state, 'longan/yujie_c_in'))).toBe('east')
    expect(resolveInteriorTheme(getArea(state, 'jinzhang/zhangshi_t_in'))).toBe('steppe')
    expect(resolveInteriorTheme(getArea(state, 'ironforge/gate_g_in'))).toBe('north')
    const firstIndoor = (locId: string) => {
      const b = blocksFor(locationById(locId)).find((x) => x.indoor)!
      return getArea(state, `${locId}/${b.id}`)
    }
    expect(resolveInteriorTheme(firstIndoor('sandcastle'))).toBe('desert')
    expect(resolveInteriorTheme(firstIndoor('bloodplume'))).toBe('demon')
    expect(resolveInteriorTheme(firstIndoor('tidehaven'))).toBe('maritime')
  })

  it('decorates every building role with bespoke sprites that all exist on disk', () => {
    const state = newGame({ seed: 42, name: '巡檢員', race: 'human', classId: 'fighter', birthplace: 'dawnlight' })
    const pub = resolve(process.cwd(), 'public')

    const tavern = getArea(state, 'dawnlight/tavern_in')
    const guild = getArea(state, 'dawnlight/guild_in')
    const temple = getArea(state, 'dawnlight/temple_in')
    const eastTemple = getArea(state, 'longan/yujie_c_in')
    const smithy = getArea(state, 'dawnlight/smithy_in')
    const tailor = getArea(state, 'dawnlight/tailor_in')
    const jeweler = getArea(state, 'dawnlight/jeweler_in')
    const magic = getArea(state, 'dawnlight/magic_in')
    const bank = getArea(state, 'dawnlight/bank_in')
    const brothel = getArea(state, 'dawnlight/brothel_in')

    expect(resolveBuildingRole(tavern)).toBe('tavern')
    expect(resolveBuildingRole(guild)).toBe('guild')
    expect(resolveBuildingRole(temple)).toBe('temple')
    expect(resolveBuildingRole(eastTemple)).toBe('temple')
    expect(resolveBuildingRole(smithy)).toBe('smithy')
    expect(resolveBuildingRole(tailor)).toBe('tailor')
    expect(resolveBuildingRole(jeweler)).toBe('jeweler')
    expect(resolveBuildingRole(magic)).toBe('magic')
    expect(resolveBuildingRole(bank)).toBe('bank')
    expect(resolveBuildingRole(brothel)).toBe('brothel')

    // 確認神殿祭壇依地區分化（中央大陸大理石祭壇 vs 東方紅木香案）
    const cIdx = temple.cells.findIndex((c) => c.kind === 'temple')
    const ecIdx = eastTemple.cells.findIndex((c) => c.kind === 'temple')
    const westernAltar = resolveIndoorPropSprite(temple, temple.cells[cIdx]!, cIdx % temple.width, Math.floor(cIdx / temple.width))
    const easternAltar = resolveIndoorPropSprite(eastTemple, eastTemple.cells[ecIdx]!, ecIdx % eastTemple.width, Math.floor(ecIdx / eastTemple.width))
    expect(westernAltar?.url).toContain('temple_altar.png')
    expect(easternAltar?.url).toContain('east_altar.png')

    // 確認不同職能建築的貨架與櫃台彼此不同且每個引用 PNG 真實存在
    const checked = new Set<string>()
    for (const area of [tavern, guild, temple, eastTemple, smithy, tailor, jeweler, magic, bank, brothel]) {
      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const tUrl = indoorTileUrl(area, x, y)
          if (tUrl && !checked.has(tUrl)) {
            checked.add(tUrl)
            expect(existsSync(resolve(pub, tUrl.replace(/^\/+/, ''))), tUrl).toBe(true)
          }
          const p = resolveIndoorPropSprite(area, area.cells[y * area.width + x]!, x, y)
          if (p && !checked.has(p.url)) {
            checked.add(p.url)
            expect(existsSync(resolve(pub, p.url.replace(/^\/+/, ''))), p.url).toBe(true)
          }
        }
      }
    }
    expect(checked.size).toBeGreaterThan(25)
  })

  it('keeps all 345 settlement indoor buildings free of pathfinding blockages', () => {
    const BLOCKED = new Set(['wall', 'water', 'counter', 'table', 'barrel', 'fireplace', 'shelf', 'nightstand', 'crate', 'plant', 'board'])
    const legend = mapsJson.legend as Record<string, { kind: string }>
    const blocked: string[] = []

    for (const [locId, m] of Object.entries(mapsJson.maps)) {
      // 確保地點存在
      expect(() => locationById(locId)).not.toThrow()
      for (const b of m.blocks ?? []) {
        if (!b.indoor) continue
        const h = b.grid.length
        const w = b.grid[0]!.length
        const cells: string[] = []
        const exits: [number, number][] = []
        const targets: [number, number, string][] = []
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const ch = b.grid[y]![x]!
            const kind = legend[ch]?.kind ?? (/[a-z@%&!?*]/.test(ch) ? 'link' : 'wall')
            cells.push(kind)
            if (kind === 'link') exits.push([x, y])
            if (['tavern', 'inn', 'guild', 'shop', 'smithy', 'tailor', 'jeweler', 'magic', 'temple', 'brothel', 'informant', 'tattoo', 'carver', 'bank', 'apothecary', 'bakery', 'butcher', 'cobbler', 'bathhouse', 'bed', 'board'].includes(kind)) {
              targets.push([x, y, kind])
            }
          }
        }
        const vis = new Set<string>(exits.map(([x, y]) => `${x},${y}`))
        const q = [...exits]
        while (q.length) {
          const [cx, cy] = q.shift()!
          for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
            const nx = cx + dx
            const ny = cy + dy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const k = `${nx},${ny}`
            if (vis.has(k) || BLOCKED.has(cells[ny * w + nx]!)) continue
            vis.add(k)
            q.push([nx, ny])
          }
        }
        for (const [tx, ty, tk] of targets) {
          const direct = vis.has(`${tx},${ty}`) || [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => vis.has(`${tx + dx!},${ty + dy!}`))
          const acrossCounter = [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => {
            const cx = tx + dx!
            const cy = ty + dy!
            return cells[cy * w + cx] === 'counter' && vis.has(`${cx + dx!},${cy + dy!}`)
          })
          if (!direct && !acrossCounter) blocked.push(`${locId}/${b.id}:${tk}@${tx},${ty}`)
        }
      }
    }
    expect(blocked).toEqual([])
  })
})

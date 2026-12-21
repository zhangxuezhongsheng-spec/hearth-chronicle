import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { arrive } from '@/engine/travel'
import { currentArea, descend, findKind, placeAt, walkable } from '@/engine/grid'
import {
  analyzeDungeonTopology,
  formatDungeonHudHeader,
  is3DDungeonArea,
  pendingDungeonModeChoice,
  resolveDungeonBiome,
} from '@/engine/dungeonMeta'
import { computeDungeonWalkPath, selectSpriteDirection } from '@/components/dungeon3d/dungeonScene'
import { buildSobelNormalBuffer } from '@/components/dungeon3d/dungeonTextures'

describe('3D over-the-shoulder HD-2D dungeon system & dual-mode entry', () => {
  it('offers dual-mode choice on very first dungeon entry while keeping dungeonStory intact for Story Mode', () => {
    const s = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 2026 })
    s.location = 'mist_abbey'
    arrive(s)

    // 底層保持 dungeonStory 第 0 章，同時入口門扉允許玩家首次進入即二選一
    expect(s.dungeonStory?.id).toBe('mist_abbey')
    expect(s.dungeonStory?.chapter).toBe(0)
    expect(pendingDungeonModeChoice(s)).toBe(true)

    // 若玩家選擇 3D 越肩探索：清除 dungeonStory 並標記 dungeonExploreChoice
    s.dungeonExploreChoice = s.location
    delete s.dungeonModeConfirmed
    delete s.dungeonStory
    expect(pendingDungeonModeChoice(s)).toBe(false)
    expect(is3DDungeonArea(currentArea(s))).toBe(true)

    // 若玩家再度抵達：重新開放雙模式選擇
    arrive(s)
    expect(s.dungeonExploreChoice).toBeUndefined()
    expect(pendingDungeonModeChoice(s)).toBe(true)

    // 若玩家選擇確認故事模式：關閉門扉直接進入紀行書卷
    s.dungeonModeConfirmed = true
    expect(pendingDungeonModeChoice(s)).toBe(false)
  })

  it('formats concept-art faithful HUD header for Mist Abbey layers (晨霧修道院 / I / 失聲迴廊 · 初探 / 淺層 01 / 04)', () => {
    const s = newGame({ name: '旅人', race: 'human', classId: 'paladin', birthplace: 'soriel', seed: 77 })
    s.location = 'mist_abbey'
    arrive(s)
    delete s.dungeonStory
    s.dungeonExploreChoice = 'mist_abbey'

    const layer0 = currentArea(s)
    const h0 = formatDungeonHudHeader(s, layer0)
    expect(h0.title).toBe('晨霧修道院')
    expect(h0.visitTag).toBe('初探')
    expect(h0.progressCurrent).toBe('00')
    expect(h0.progressTotal).toBe('04')

    // 踏入下行階梯進入淺層（第 1 層）
    const down = findKind(layer0, 'stairs_down')!
    expect(down).toBeTruthy()
    placeAt(s, layer0, down.x, down.y)
    descend(s)

    const layer1 = currentArea(s)
    const h1 = formatDungeonHudHeader(s, layer1)
    expect(h1.title).toBe('晨霧修道院')
    expect(h1.roman).toBe('I')
    expect(h1.subTitle).toBe('失聲迴廊')
    expect(h1.visitTag).toBe('初探')
    expect(h1.layerLabel).toBe('淺層')
    expect(h1.progressCurrent).toBe('01')
    expect(h1.progressTotal).toBe('04')
  })

  it('maps random-carved dungeon grids into connected 3D vaulted naves, continuous spine carpets, sconces, and rose window', () => {
    for (const locId of ['mist_abbey', 'whisper_crypt', 'snake_creek', 'giants_spine', 'ember_rift', 'moonshadow_roots', 'quicksand_temple', 'forbidden_garden']) {
      const s = newGame({ name: '旅人', race: 'human', classId: 'ranger', birthplace: 'soriel', seed: 314 })
      s.location = locId
      arrive(s)
      delete s.dungeonStory
      const a0 = currentArea(s)
      if ((a0.layer ?? 0) === 0) {
        const down = findKind(a0, 'stairs_down')
        if (down) {
          placeAt(s, a0, down.x, down.y)
          descend(s)
        }
      }
      const area = currentArea(s)
      const palette = resolveDungeonBiome(locId)
      expect(palette.stoneBase).toMatch(/^#[0-9a-fA-F]{6}$/)

      const topo = analyzeDungeonTopology(area)
      const walkableCount = area.cells.filter((c) => walkable(c)).length
      expect(topo.walkableCells.length).toBe(walkableCount)
      expect(topo.spinePath.length).toBeGreaterThanOrEqual(2)
      expect(topo.carpets.length).toBe(topo.spinePath.length)
      expect(topo.walls.length).toBeGreaterThan(0)
      expect(topo.sconces.length).toBeGreaterThan(0)
      expect(topo.roseWindow).not.toBeNull()
    }
  })

  it('applies hysteresis to 4-way OTS sprite direction selection and produces normalized Sobel normals', () => {
    // 鏡頭朝北 (0, -1)，主角背對鏡頭往前走 -> 'up'
    expect(selectSpriteDirection(0, -1, 0, -1, null)).toBe('up')
    // 主角轉身面向鏡頭 -> 'down'
    expect(selectSpriteDirection(0, 1, 0, -1, null)).toBe('down')
    // 48° 邊界在遲滯區內保持 'up' 不閃爍
    const rad48 = (48 * Math.PI) / 180
    expect(selectSpriteDirection(Math.sin(rad48), -Math.cos(rad48), 0, -1, 'up', 10)).toBe('up')

    // Sobel 法線向量長度校驗
    const h = new Float32Array(16 * 16)
    for (let i = 0; i < h.length; i++) h[i] = (i % 7) / 7
    const norm = buildSobelNormalBuffer(h, 16, 2.2)
    expect(norm.length).toBe(16 * 16 * 4)
    for (let i = 0; i < 16 * 16; i++) {
      const nx = (norm[i * 4]! / 255) * 2 - 1
      const ny = (norm[i * 4 + 1]! / 255) * 2 - 1
      const nz = (norm[i * 4 + 2]! / 255) * 2 - 1
      const len = Math.hypot(nx, ny, nz)
      expect(len).toBeGreaterThan(0.97)
      expect(len).toBeLessThan(1.03)
    }
  })

  it('computes multi-corner BFS waypoints around walls with solidMargin stop-short and avoids placing breakables on non-floor cells', () => {
    const s = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 901 })
    s.location = 'mist_abbey'
    arrive(s)
    delete s.dungeonStory
    const area = currentArea(s)
    const topo = analyzeDungeonTopology(area)

    // 裝飾性可擊碎物僅生成在純 floor 空地格，絕不佔用寶箱、出口、樓梯或機關格
    for (const brk of topo.breakables) {
      const cell = area.cells[brk.gy * area.width + brk.gx]
      expect(cell?.kind).toBe('floor')
      expect(cell?.storyNode).toBeUndefined()
    }

    // 構造 L 型轉角走廊驗證多轉角 BFS 航點與 solidMargin 提前停步
    const lCorridor = {
      ...area,
      width: 4,
      height: 4,
      cells: Array.from({ length: 16 }, (_, idx) => {
        const x = idx % 4
        const y = Math.floor(idx / 4)
        const open = (y === 0 && x <= 2) || (x === 2 && y <= 2)
        return { kind: open ? 'floor' : 'wall' } as any
      }),
    }
    const pts = computeDungeonWalkPath(lCorridor, 0, 0, 2, 2, 1.42)
    expect(pts.length).toBe(2)
    // 第 1 個轉角點必須在 (2, 0)，第 2 個終點在 Z 軸提前 1.42m 停步不撞實體
    expect(pts[0]!.wx).toBeCloseTo(2 * 3.8, 3)
    expect(pts[0]!.wz).toBeCloseTo(0, 3)
    expect(pts[1]!.wx).toBeCloseTo(2 * 3.8, 3)
    expect(pts[1]!.wz).toBeCloseTo(2 * 3.8 - 1.42, 3)
  })
})

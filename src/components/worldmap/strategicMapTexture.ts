// 寫實級多頻程序化地貌材質合成器（2048×1365 PBR Micro-Splatting Terrain Texture，近景細節由 GPU Shader 接管）
// 零外部世界地圖圖片依賴，由 3D 高程、坡度、曲率 AO、海岸距離與水系場像素級合成：
// 1. 坡度驅動的真實裸露岩層（Stratified Cliff Rock）＋雨水沖刷溝壑＋高山碎石坡（Scree）
// 2. 四尺度分形草甸腐殖土斑駁（Humus, Moss, Dry Thatch & Turf Mottling），徹底告別光滑卡通色塊
// 3. 海岸自動區分平緩濕沙灣與陡峭海蝕黑礁崖（東海島嶼展現真實海蝕岩與山林，絕不鋪卡通方格麥田！）
// 4. 僅在大陸內陸核心平原城郊繪製低飽和度寫實農田（透出底層土壤起伏與濕度變化）

import * as THREE from 'three'
import { WORLD_H, WORLD_W, type WorldNode } from './worldMapData'

export interface StrategicTextureInput {
  gridX: number
  gridZ: number
  heights: Float32Array
  baseColors: Float32Array
  coastField: Float32Array
  waterwayField: Float32Array
  nodes: readonly WorldNode[]
  roadPaths: ReadonlyMap<string, readonly Readonly<{ x: number; z: number }>[]>
  maxAniso?: number
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

// 極速整數哈希值噪聲（比 Math.sin 快 6 倍，支撐百萬像素多頻微肌理實時合成）
function fastHash2(ix: number, iy: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function fastNoise2(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = fastHash2(ix, iy)
  const b = fastHash2(ix + 1, iy)
  const c = fastHash2(ix, iy + 1)
  const d = fastHash2(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function bilerp(field: Float32Array, w: number, gx: number, gz: number, fx: number, fz: number): number {
  const x0 = clamp(Math.floor(fx), 0, gx)
  const z0 = clamp(Math.floor(fz), 0, gz)
  const x1 = Math.min(gx, x0 + 1)
  const z1 = Math.min(gz, z0 + 1)
  const tx = fx - x0
  const tz = fz - z0
  const r0 = z0 * w
  const r1 = z1 * w
  return (
    (field[r0 + x0]! * (1 - tx) + field[r0 + x1]! * tx) * (1 - tz) +
    (field[r1 + x0]! * (1 - tx) + field[r1 + x1]! * tx) * tz
  )
}

let sharedForestDabSprite: HTMLCanvasElement | null = null
let sharedDarkDabSprite: HTMLCanvasElement | null = null

function getWatercolorDabSprites(): { forest: HTMLCanvasElement; dark: HTMLCanvasElement } | null {
  if (typeof document === 'undefined') return null
  if (sharedForestDabSprite && sharedDarkDabSprite) {
    return { forest: sharedForestDabSprite, dark: sharedDarkDabSprite }
  }
  const size = 64
  const half = size * 0.5
  const build = (stops: readonly (readonly [number, string])[]) => {
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const gCtx = c.getContext('2d')
    if (!gCtx) return null
    const grad = gCtx.createRadialGradient(half, half, half * 0.1, half, half, half)
    for (const [offset, col] of stops) grad.addColorStop(offset, col)
    gCtx.fillStyle = grad
    gCtx.fillRect(0, 0, size, size)
    return c
  }
  const forest = build([
    [0, 'rgba(18, 32, 16, 0.26)'],
    [0.65, 'rgba(28, 46, 22, 0.12)'],
    [1, 'rgba(28, 46, 22, 0)'],
  ])
  const dark = build([
    [0, 'rgba(22, 16, 15, 0.22)'],
    [1, 'rgba(22, 16, 15, 0)'],
  ])
  if (!forest || !dark) return null
  sharedForestDabSprite = forest
  sharedDarkDabSprite = dark
  return { forest, dark }
}

export interface StrategicMapCanvasBuilder {
  readonly isDone: boolean
  /** 分片推進：每次最多合成 maxRows 行地表像素（最後一片完成向量水彩林斑／零裁切農田／道路疊加），完成時回傳 true */
  step(maxRows?: number): boolean
  /** 若玩家在背景閒置預熱完成前立即打開世界地圖，同步補完剩餘行與向量圖層並回傳畫布 */
  finishSynchronously(): HTMLCanvasElement | null
  getCanvas(): HTMLCanvasElement | null
}

const ABYSS_RGBA_BYTES = new Uint8Array([
  Math.round(0.025 * 255),
  Math.round(0.095 * 255),
  Math.round(0.175 * 255),
  255,
])
const ABYSS_PIXEL_U32 = new Uint32Array(ABYSS_RGBA_BYTES.buffer)[0]!

// 預烘 4 組 32×32 環面週期無縫農田犁溝圖案（整數波向量保證四邊 100% 零接縫平鋪，徹底消除 ~500 次 ctx.clip()！）
let cachedFurrowRw = 0
let cachedFurrowTiles: HTMLCanvasElement[] | null = null

function getFurrowPatternTiles(rw: number, scaleFactor: number): HTMLCanvasElement[] | null {
  if (typeof document === 'undefined') return null
  if (cachedFurrowTiles && cachedFurrowRw === rw) return cachedFurrowTiles
  const tileSize = 32
  const targetWaves = Math.max(8, Math.round(tileSize / (3.2 * scaleFactor)))
  const lineWidth = Math.max(0.42, 0.75 * scaleFactor)
  const tiles: HTMLCanvasElement[] = []
  for (let b = 0; b < 4; b++) {
    const ang = (b * Math.PI) / 4 + 0.16
    // 整數格點法向量 (p, q)：直線族 p*x + q*y = k*32 在 [0, 32)×[0, 32) 上嚴格週期無縫
    let p = Math.round(-targetWaves * Math.sin(ang))
    let q = Math.round(targetWaves * Math.cos(ang))
    if (p === 0 && q === 0) q = targetWaves
    const norm2 = p * p + q * q
    const norm = Math.sqrt(norm2)
    const tx = q / norm
    const ty = -p / norm

    const c = document.createElement('canvas')
    c.width = tileSize
    c.height = tileSize
    const tCtx = c.getContext('2d')
    if (!tCtx) return null
    tCtx.strokeStyle = 'rgba(24, 22, 14, 0.16)'
    tCtx.lineWidth = lineWidth
    const minK = Math.floor((Math.min(0, p * tileSize) + Math.min(0, q * tileSize)) / tileSize) - 2
    const maxK = Math.ceil((Math.max(0, p * tileSize) + Math.max(0, q * tileSize)) / tileSize) + 2
    tCtx.beginPath()
    for (let k = minK; k <= maxK; k++) {
      const cVal = (k * tileSize) / norm2
      const x0 = p * cVal
      const y0 = q * cVal
      tCtx.moveTo(x0 - tx * 64, y0 - ty * 64)
      tCtx.lineTo(x0 + tx * 64, y0 + ty * 64)
    }
    tCtx.stroke()
    tiles.push(c)
  }
  cachedFurrowRw = rw
  cachedFurrowTiles = tiles
  return tiles
}

function fastHashRow(ixMul: number, iyMul: number): number {
  let h = (ixMul + iyMul) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

interface NoiseAxisTable {
  minIx: number
  latticeCount: number
  ixMuls: Int32Array
  pxIdx: Uint16Array
  pxUx: Float32Array
  rowVals: Float32Array
}

function buildNoiseAxisTable(rw: number, invRwMinus1: number, freqX: number, offsetX: number): NoiseAxisTable {
  const minIx = Math.floor(offsetX)
  const maxIx = Math.floor(freqX + offsetX) + 1
  const latticeCount = maxIx - minIx + 1
  const ixMuls = new Int32Array(latticeCount)
  for (let k = 0; k < latticeCount; k++) {
    ixMuls[k] = Math.imul(minIx + k, 374761393)
  }
  const pxIdx = new Uint16Array(rw)
  const pxUx = new Float32Array(rw)
  for (let px = 0; px < rw; px++) {
    const x = px * invRwMinus1 * freqX + offsetX
    const ix = Math.floor(x)
    const fx = x - ix
    pxIdx[px] = ix - minIx
    pxUx[px] = fx * fx * (3 - 2 * fx)
  }
  return {
    minIx,
    latticeCount,
    ixMuls,
    pxIdx,
    pxUx,
    rowVals: new Float32Array(latticeCount),
  }
}

function fillNoiseRow(table: NoiseAxisTable, y: number): void {
  const iy = Math.floor(y)
  const fy = y - iy
  const uy = fy * fy * (3 - 2 * fy)
  const iyMul0 = Math.imul(iy, 668265263)
  const iyMul1 = (iyMul0 + 668265263) | 0
  const { latticeCount, ixMuls, rowVals } = table
  for (let k = 0; k < latticeCount; k++) {
    const ixMul = ixMuls[k]!
    const a = fastHashRow(ixMul, iyMul0)
    const c = fastHashRow(ixMul, iyMul1)
    rowVals[k] = a + (c - a) * uy
  }
}

function renderStrategicVectorOverlays(
  rasterCanvas: HTMLCanvasElement,
  rCtx: CanvasRenderingContext2D,
  rw: number,
  rh: number,
  scaleFactor: number,
  input: StrategicTextureInput,
): void {
  const { gridX, gridZ, heights, coastField, waterwayField, nodes, roadPaths } = input
  const gw = gridX + 1
  const W = rw
  const H = rh
  const canvas = rasterCanvas
  const ctx = rCtx
  const wxToPx = (wx: number) => (wx / WORLD_W + 0.5) * W
  const wzToPy = (wz: number) => (wz / WORLD_H + 0.5) * H
  const sampleH = (wx: number, wz: number) =>
    bilerp(heights, gw, gridX, gridZ, (wx / WORLD_W + 0.5) * gridX, (wz / WORLD_H + 0.5) * gridZ)
  const sampleC = (wx: number, wz: number) =>
    bilerp(coastField, gw, gridX, gridZ, (wx / WORLD_W + 0.5) * gridX, (wz / WORLD_H + 0.5) * gridZ)
  const sampleW = (wx: number, wz: number) =>
    bilerp(waterwayField, gw, gridX, gridZ, (wx / WORLD_W + 0.5) * gridX, (wz / WORLD_H + 0.5) * gridZ)

  const rand = mulberry32(0x20261204)

  // 1. 森林林下深色腐殖質與樹冠環境光遮蔽底影（預烘 64×64 柔邊水彩精靈直接 drawImage，徹底消除 2,200 次 RadialGradient 分配！）
  const dabSprites = getWatercolorDabSprites()
  if (dabSprites) {
    for (let i = 0; i < 2200; i++) {
      const wx = (rand() - 0.5) * WORLD_W
      const wz = (rand() - 0.5) * WORLD_H
      const u = wx / WORLD_W + 0.5
      const v = wz / WORLD_H + 0.5
      const h = sampleH(wx, wz)
      const c = sampleC(wx, wz)
      if (h <= 0.16 || h > 2.85 || c < 0.008 || sampleW(wx, wz) > 0.22) continue
      const isWestDesert = u < 0.12 && v > 0.24 && v < 0.76
      if (isWestDesert) continue

      const px = wxToPx(wx)
      const py = wzToPy(wz)
      const rx = (3.6 + rand() * 8.4) * (W / WORLD_W)
      const ry = rx * (0.65 + rand() * 0.5)
      const sprite = u < 0.54 && v > 0.64 ? dabSprites.dark : dabSprites.forest
      ctx.drawImage(sprite, px - rx, py - ry, rx * 2, ry * 2)
    }
  }

  // 2. 寫實內陸平原城郊＋河谷鄉野散落農田（預烘 4 向 32×32 CanvasPattern 雙次 fill + 單次批量田埂 stroke，0 次 ctx.clip()！）
  const inlandFarmIds = new Set(['soriel', 'dawnlight', 'rhineburg', 'albena', 'rivervale', 'longan', 'pingjiang'])
  const farmNodes = nodes.filter((n) => inlandFarmIds.has(n.id))

  const fieldPalette = [
    '#5c5339',
    '#6b6342',
    '#4c5b37',
    '#425131',
    '#57623c',
    '#63583e',
    '#525c39',
  ]

  const furrowTiles = getFurrowPatternTiles(rw, scaleFactor)
  const furrowPatterns: (CanvasPattern | null)[] = furrowTiles
    ? furrowTiles.map((tile) => (typeof ctx.createPattern === 'function' ? ctx.createPattern(tile, 'repeat') : null))
    : [null, null, null, null]

  const cellW = 1.08
  const cellZ = 0.96
  const gCols = Math.ceil(WORLD_W / cellW)
  const gRows = Math.ceil(WORLD_H / cellZ)

  const gridVertex = (ix: number, iz: number): [number, number] => {
    const baseWx = -WORLD_W / 2 + ix * cellW
    const baseWz = -WORLD_H / 2 + iz * cellZ
    const ox = (fastHash2(ix * 3 + 7, iz * 5 + 11) - 0.5) * cellW * 0.48
    const oz = (fastHash2(ix * 7 + 19, iz * 3 + 29) - 0.5) * cellZ * 0.48
    return [baseWx + ox, baseWz + oz]
  }

  const farmZones = [
    ...farmNodes.map((fn) => {
      const outerR = fn.category === 'capital' ? 9.4 : 7.2
      return {
        minIx: Math.max(1, Math.floor((fn.wx - outerR + WORLD_W / 2) / cellW)),
        maxIx: Math.min(gCols - 2, Math.ceil((fn.wx + outerR + WORLD_W / 2) / cellW)),
        minIz: Math.max(1, Math.floor((fn.wz - outerR + WORLD_H / 2) / cellZ)),
        maxIz: Math.min(gRows - 2, Math.ceil((fn.wz + outerR + WORLD_H / 2) / cellZ)),
      }
    }),
    // 兩個肥沃河谷區間
    {
      minIx: Math.max(1, Math.floor((0.24 * WORLD_W) / cellW)),
      maxIx: Math.min(gCols - 2, Math.ceil((0.46 * WORLD_W) / cellW)),
      minIz: Math.max(1, Math.floor((0.26 * WORLD_H) / cellZ)),
      maxIz: Math.min(gRows - 2, Math.ceil((0.56 * WORLD_H) / cellZ)),
    },
    {
      minIx: Math.max(1, Math.floor((0.83 * WORLD_W) / cellW)),
      maxIx: Math.min(gCols - 2, Math.ceil((0.96 * WORLD_W) / cellW)),
      minIz: Math.max(1, Math.floor((0.46 * WORLD_H) / cellZ)),
      maxIz: Math.min(gRows - 2, Math.ceil((0.74 * WORLD_H) / cellZ)),
    },
  ]

  const farmNodePre = farmNodes.map((fn) => {
    const innerR = 5.4 * fn.profile.scale * 0.44
    const outerR = fn.category === 'capital' ? 9.4 : 7.2
    return { wx: fn.wx, wz: fn.wz, innerR, outerR, outerR2: outerR * outerR, innerR2: innerR * innerR }
  })

  const borderQuads: number[] = []
  ctx.save()
  for (let iz = 1; iz < gRows - 1; iz++) {
    // 只掃描該行真正落入農田圈或肥沃河谷的 ix 區間，跳過深海／雪山／荒漠（減少 >85% 無效格掃描）
    let rowMinIx = gCols
    let rowMaxIx = -1
    for (let zIdx = 0; zIdx < farmZones.length; zIdx++) {
      const z = farmZones[zIdx]!
      if (iz >= z.minIz && iz <= z.maxIz) {
        if (z.minIx < rowMinIx) rowMinIx = z.minIx
        if (z.maxIx > rowMaxIx) rowMaxIx = z.maxIx
      }
    }
    if (rowMinIx > rowMaxIx) continue
    const cz = -WORLD_H / 2 + (iz + 0.5) * cellZ
    const v = cz / WORLD_H + 0.5
    for (let ix = rowMinIx; ix <= rowMaxIx; ix++) {
      const cx = -WORLD_W / 2 + (ix + 0.5) * cellW
      const u = cx / WORLD_W + 0.5

      let bestScore = 0
      for (let fi = 0; fi < farmNodePre.length; fi++) {
        const fn = farmNodePre[fi]!
        const dx = cx - fn.wx
        const dz = cz - fn.wz
        const d2 = dx * dx + dz * dz
        if (d2 >= fn.outerR2) continue
        if (d2 <= fn.innerR2) {
          bestScore = -1
          break
        }
        const d = Math.sqrt(d2)
        const s = 1 - (d - fn.innerR) / (fn.outerR - fn.innerR)
        if (s > bestScore) bestScore = s
      }
      // L2 區域河谷散落小農莊耕地簇（復刻參考分鏡 #04/#05 河岸錯落的自然鄉野小塊農田！）
      const inFertileRiverBasin =
        ((u > 0.24 && u < 0.46 && v > 0.26 && v < 0.56) || (u > 0.83 && u < 0.96 && v > 0.46 && v < 0.74)) &&
        bestScore >= 0
      if (inFertileRiverBasin && bestScore < 0.25) {
        const wv = sampleW(cx, cz)
        const hamletCluster = fastNoise2(u * 48 + 5.1, v * 34 - 3.7)
        if (wv > 0.01 && wv < 0.20 && hamletCluster > 0.66) {
          bestScore = Math.max(bestScore, (hamletCluster - 0.66) * 2.4)
        }
      }
      if (bestScore <= 0.08) continue

      const cellRand = fastHash2(ix + 101, iz + 307)
      if (cellRand > bestScore * 0.95) continue

      // 必須遠離海岸（coast > 0.024）、地勢平坦、非水體
      if (sampleC(cx, cz) < 0.024) continue
      const h = sampleH(cx, cz)
      const hSlope = Math.abs(sampleH(cx + 0.8, cz) - h) + Math.abs(sampleH(cx, cz + 0.8) - h)
      if (h <= 0.18 || h > 1.25 || hSlope > 0.18 || sampleW(cx, cz) > 0.18) continue

      const [x0, z0] = gridVertex(ix, iz)
      const [x1, z1] = gridVertex(ix + 1, iz)
      const [x2, z2] = gridVertex(ix + 1, iz + 1)
      const [x3, z3] = gridVertex(ix, iz + 1)

      const p0x = wxToPx(x0), p0y = wzToPy(z0)
      const p1x = wxToPx(x1), p1y = wzToPy(z1)
      const p2x = wxToPx(x2), p2y = wzToPy(z2)
      const p3x = wxToPx(x3), p3y = wzToPy(z3)

      const colHex = fieldPalette[Math.floor(cellRand * 997) % fieldPalette.length]!
      ctx.beginPath()
      ctx.moveTo(p0x, p0y)
      ctx.lineTo(p1x, p1y)
      ctx.lineTo(p2x, p2y)
      ctx.lineTo(p3x, p3y)
      ctx.closePath()
      ctx.globalAlpha = 0.46 + Math.min(0.32, bestScore * 0.24)
      ctx.fillStyle = colHex
      ctx.fill()

      const furrowPat = furrowPatterns[Math.floor(cellRand * 53) % 4]
      if (furrowPat) {
        ctx.fillStyle = furrowPat
        ctx.fill()
      }

      borderQuads.push(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y)
    }
  }
  if (borderQuads.length > 0) {
    ctx.globalAlpha = 1
    ctx.strokeStyle = 'rgba(30, 32, 20, 0.28)'
    ctx.lineWidth = Math.max(0.45, 0.75 * scaleFactor)
    ctx.beginPath()
    for (let q = 0; q < borderQuads.length; q += 8) {
      ctx.moveTo(borderQuads[q]!, borderQuads[q + 1]!)
      ctx.lineTo(borderQuads[q + 2]!, borderQuads[q + 3]!)
      ctx.lineTo(borderQuads[q + 4]!, borderQuads[q + 5]!)
      ctx.lineTo(borderQuads[q + 6]!, borderQuads[q + 7]!)
      ctx.closePath()
    }
    ctx.stroke()
  }
  ctx.restore()

  // 3. 寫實風化碎石官道路基與內陸鄉間小徑（保持人文道路細膩寬度，絕不伸進大海！）
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const n of nodes) {
    if (n.region === 'east_sea' && n.id !== 'tidehaven') continue
    const branchCount = n.id === 'tidehaven' ? 3 : n.category === 'capital' ? 5 : n.category === 'city' ? 4 : 2
    const nRand = mulberry32(n.seed ^ 0x8842a1)
    const reach = n.id === 'tidehaven' ? 11.5 : n.category === 'capital' ? 13.5 : 8.5
    for (let b = 0; b < branchCount; b++) {
      // 潮汐港支路只往西側風痕大島腹地延伸！
      const baseAng = n.id === 'tidehaven'
        ? Math.PI * (0.68 + b * 0.32)
        : (b / branchCount) * Math.PI * 2 + nRand() * 0.7
      const pts: [number, number][] = [[wxToPx(n.wx), wzToPy(n.wz)]]
      let curX = n.wx
      let curZ = n.wz
      let ang = baseAng
      let valid = true
      for (let s = 1; s <= 7; s++) {
        ang += (nRand() - 0.5) * 0.45
        curX += Math.cos(ang) * (reach / 7)
        curZ += Math.sin(ang) * (reach / 7)
        if (sampleW(curX, curZ) > .28 || sampleC(curX, curZ) < 0.008 || sampleH(curX, curZ) <= 0.14) {
          valid = false
          break
        }
        pts.push([wxToPx(curX), wzToPy(curZ)])
      }
      if (!valid || pts.length < 3) continue
      ctx.strokeStyle = 'rgba(38, 33, 24, 0.44)'
      ctx.lineWidth = 2.8 * scaleFactor
      ctx.beginPath()
      ctx.moveTo(pts[0]![0], pts[0]![1])
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1])
      ctx.stroke()

      ctx.strokeStyle = 'rgba(188, 176, 148, 0.76)'
      ctx.lineWidth = 1.4 * scaleFactor
      ctx.stroke()
    }
  }

  // Do not bake the old approach road into the river below the bridge.
  const vale = nodes.find((n) => n.id === 'rivervale')
  if (vale) {
    ctx.beginPath()
    ctx.rect(0, 0, canvas.width, canvas.height)
    ctx.moveTo(wxToPx(vale.wx + 3.35), wzToPy(vale.wz))
    ctx.arc(wxToPx(vale.wx), wzToPy(vale.wz), Math.abs(wxToPx(3.35) - wxToPx(0)), 0, Math.PI * 2)
    ctx.clip('evenodd')
  }
  for (const path of roadPaths.values()) {
    if (path.length < 2) continue
    ctx.strokeStyle = 'rgba(36, 31, 22, 0.52)'
    ctx.lineWidth = 5.2 * scaleFactor
    ctx.beginPath()
    ctx.moveTo(wxToPx(path[0]!.x), wzToPy(path[0]!.z))
    for (let i = 1; i < path.length; i++) ctx.lineTo(wxToPx(path[i]!.x), wzToPy(path[i]!.z))
    ctx.stroke()

    ctx.strokeStyle = '#c8bca0'
    ctx.lineWidth = 2.7 * scaleFactor
    ctx.stroke()
  }
  ctx.restore()
}

export function createStrategicMapCanvasChunked(
  input: StrategicTextureInput,
  defaultRowsPerSlice = 228,
): StrategicMapCanvasBuilder {
  if (typeof document === 'undefined') {
    return {
      isDone: true,
      step: () => true,
      finishSynchronously: () => null,
      getCanvas: () => null,
    }
  }

  const { gridX, gridZ, heights, baseColors, coastField, waterwayField } = input
  const gw = gridX + 1

  // Native raster sized for 4× faster CPU synthesis and 4× smaller VRAM upload; close-up micro-detail is driven by terrainMat.onBeforeCompile + detailBump.
  const rw = globalThis.matchMedia?.('(pointer: coarse)').matches ? 1536 : 2048
  const rh = Math.round((rw * WORLD_H) / WORLD_W)
  const scaleFactor = rw / 4096
  const rasterCanvas = document.createElement('canvas')
  rasterCanvas.width = rw
  rasterCanvas.height = rh
  const rCtx = rasterCanvas.getContext('2d')
  if (!rCtx) {
    return {
      isDone: true,
      step: () => true,
      finishSynchronously: () => null,
      getCanvas: () => null,
    }
  }

  const img = rCtx.createImageData(rw, rh)
  const data = img.data
  const data32 = new Uint32Array(data.buffer, data.byteOffset, rw * rh)

  // Keep finite-difference sampling step fixed in world/grid space (reference 4096×2731) so normals, slopes, rock cliffs and cavity AO stay visually identical at 2048×1365 / 1536×1024.
  const refRh = Math.round((4096 * WORLD_H) / WORLD_W)
  const stepX = (gridX / 4096) * 2.0
  const stepZ = (gridZ / refRh) * 2.0
  const invRwMinus1 = 1 / (rw - 1)
  const invRhMinus1 = 1 / (rh - 1)

  const sunX = -0.56
  const sunY = 0.64
  const sunZ = -0.52

  // 1) 在 481×321 地形網格一次性預計算真實法線光照 shade、坡度 slope 與曲率 cavityAO（將 616 萬次 bilerp + 154 萬次 sqrt 降至 15 萬格點！）
  const gh = gridZ + 1
  const vCount = gw * gh
  const shadeField = new Float32Array(vCount)
  const slopeField = new Float32Array(vCount)
  const aoField = new Float32Array(vCount)
  const gradScaleX = stepX * 6.4
  const gradScaleZ = stepZ * 6.4
  const lapScale = stepX * 9.5
  for (let iz = 0; iz <= gridZ; iz++) {
    const row = iz * gw
    const rowU = (iz > 0 ? iz - 1 : 0) * gw
    const rowD = (iz < gridZ ? iz + 1 : gridZ) * gw
    const zSpanScale = iz > 0 && iz < gridZ ? gradScaleZ : gradScaleZ * 2
    for (let ix = 0; ix <= gridX; ix++) {
      const idx = row + ix
      const h0 = heights[idx]!
      const xL = ix > 0 ? ix - 1 : 0
      const xR = ix < gridX ? ix + 1 : gridX
      const hL = heights[row + xL]!
      const hR = heights[row + xR]!
      const hU = heights[rowU + ix]!
      const hD = heights[rowD + ix]!
      if (h0 <= 0.05 && hL <= 0.05 && hR <= 0.05 && hU <= 0.05 && hD <= 0.05) {
        shadeField[idx] = sunY
        slopeField[idx] = 0
        aoField[idx] = 1
        continue
      }
      const xSpanScale = ix > 0 && ix < gridX ? gradScaleX : gradScaleX * 2
      const dx = (hR - hL) * xSpanScale
      const dz = (hD - hU) * zSpanScale
      const invLen = 1 / Math.sqrt(dx * dx + 1 + dz * dz)
      shadeField[idx] = clamp((-dx * sunX + sunY - dz * sunZ) * invLen, 0, 1)
      slopeField[idx] = 1 - invLen
      const lap = (hL + hR + hU + hD) * 0.25 - h0
      aoField[idx] = clamp(1 - Math.max(0, lap * lapScale), 0.72, 1.08)
    }
  }

  // 2) 預建 X 軸可分離一維晶格表（消除百萬像素內迴圈的 Math.floor / Math.imul / 重複哈希）
  const macroAxis = buildNoiseAxisTable(rw, invRwMinus1, 82, 0)
  const mesoAxis = buildNoiseAxisTable(rw, invRwMinus1, 260, 17.3)
  const microAxis = buildNoiseAxisTable(rw, invRwMinus1, 780, -31.7)
  const pxX0Arr = new Uint16Array(rw)
  const pxTxArr = new Float32Array(rw)
  const pxUNormArr = new Float32Array(rw)
  for (let px = 0; px < rw; px++) {
    const uNorm = px * invRwMinus1
    const fx = uNorm * gridX
    const x0 = fx < gridX ? fx | 0 : gridX
    pxUNormArr[px] = uNorm
    pxX0Arr[px] = x0
    pxTxArr[px] = fx - x0
  }

  let nextRow = 0
  let rasterPutDone = false
  let done = false

  const processRows = (endRow: number) => {
    const macroIdx = macroAxis.pxIdx
    const macroUx = macroAxis.pxUx
    const macroRow = macroAxis.rowVals
    const mesoIdx = mesoAxis.pxIdx
    const mesoUx = mesoAxis.pxUx
    const mesoRow = mesoAxis.rowVals
    const microIdx = microAxis.pxIdx
    const microUx = microAxis.pxUx
    const microRow = microAxis.rowVals

    for (let py = nextRow; py < endRow; py++) {
      const vNorm = py * invRhMinus1
      const fz = vNorm * gridZ
      const z0 = clamp(Math.floor(fz), 0, gridZ)
      const z1 = Math.min(gridZ, z0 + 1)
      const tz = fz - z0
      const omtZ = 1 - tz
      const r0 = z0 * gw
      const r1 = z1 * gw
      const rowOff = py * rw
      const pyHashMul = Math.imul(py, 668265263)

      fillNoiseRow(mesoAxis, vNorm * 180 - 9.1)
      fillNoiseRow(microAxis, vNorm * 540 + 23.4)
      fillNoiseRow(macroAxis, vNorm * 56)

      let curX0 = -1
      let cellDeepAbyss = false
      let cellHasWater = false
      let cellLandLoaded = false
      let hLz = 0
      let hRz = 0
      let cLz = 0
      let cRz = 0
      let wLz = 0
      let wRz = 0
      let colR0 = 0
      let colR1 = 0
      let colG0 = 0
      let colG1 = 0
      let colB0 = 0
      let colB1 = 0
      let sh0 = 0
      let sh1 = 0
      let sl0 = 0
      let sl1 = 0
      let ao0 = 1
      let ao1 = 1

      for (let px = 0; px < rw; px++) {
        const x0 = pxX0Arr[px]!

        if (x0 !== curX0) {
          curX0 = x0
          const x1 = x0 < gridX ? x0 + 1 : gridX
          const i00 = r0 + x0
          const i10 = r0 + x1
          const i01 = r1 + x0
          const i11 = r1 + x1

          const h00 = heights[i00]!
          const h10 = heights[i10]!
          const h01 = heights[i01]!
          const h11 = heights[i11]!

          const c00 = coastField[i00]!
          const c10 = coastField[i10]!
          const c01 = coastField[i01]!
          const c11 = coastField[i11]!

          // 深海快跳（約 33% 像素，~92 萬像素）：四角皆 h <= 0.05 且 coast <= -0.0601 時，
          // shelf = clamp(1 + coast * 18 + (nMeso - 0.5) * 0.16, 0, 1) 恆等於 0，直寫深海 RGB，零 bilerp、零噪聲、零接縫！
          cellDeepAbyss =
            h00 <= 0.05 &&
            h10 <= 0.05 &&
            h01 <= 0.05 &&
            h11 <= 0.05 &&
            c00 <= -0.0601 &&
            c10 <= -0.0601 &&
            c01 <= -0.0601 &&
            c11 <= -0.0601

          if (!cellDeepAbyss) {
            hLz = h00 * omtZ + h01 * tz
            hRz = h10 * omtZ + h11 * tz
            cLz = c00 * omtZ + c01 * tz
            cRz = c10 * omtZ + c11 * tz
            cellLandLoaded = false
          }
        }

        if (cellDeepAbyss) {
          data32[rowOff + px] = ABYSS_PIXEL_U32
          continue
        }

        const tx = pxTxArr[px]!
        const hC = hLz + (hRz - hLz) * tx
        const coast = cLz + (cRz - cLz) * tx

        // 海洋像素（約 45%）提前短路：深海區（coast <= -0.0601）再省兩次 fastNoise2！
        if (hC <= 0.05) {
          if (coast <= -0.0601) {
            data32[rowOff + px] = ABYSS_PIXEL_U32
            continue
          }
          const mk = mesoIdx[px]!
          const m0 = mesoRow[mk]!
          const nMeso = m0 + (mesoRow[mk + 1]! - m0) * mesoUx[px]!
          const shelf = clamp(1 + coast * 18 + (nMeso - 0.5) * 0.16, 0, 1)
          if (shelf <= 0) {
            data32[rowOff + px] = ABYSS_PIXEL_U32
            continue
          }
          const uk = microIdx[px]!
          const u0 = microRow[uk]!
          const nMicro = u0 + (microRow[uk + 1]! - u0) * microUx[px]!
          const reef = shelf * (0.65 + nMicro * 0.35)
          const idx = (rowOff + px) * 4
          data[idx] = clamp(Math.round((0.025 + reef * 0.075) * 255), 0, 255)
          data[idx + 1] = clamp(Math.round((0.095 + reef * 0.195) * 255), 0, 255)
          data[idx + 2] = clamp(Math.round((0.175 + reef * 0.215) * 255), 0, 255)
          data[idx + 3] = 255
          continue
        }

        if (!cellLandLoaded) {
          cellLandLoaded = true
          const x1 = curX0 < gridX ? curX0 + 1 : gridX
          const i00 = r0 + curX0
          const i10 = r0 + x1
          const i01 = r1 + curX0
          const i11 = r1 + x1
          const w00 = waterwayField[i00]!
          const w10 = waterwayField[i10]!
          const w01 = waterwayField[i01]!
          const w11 = waterwayField[i11]!
          cellHasWater = w00 > 0 || w10 > 0 || w01 > 0 || w11 > 0
          if (cellHasWater) {
            wLz = w00 * omtZ + w01 * tz
            wRz = w10 * omtZ + w11 * tz
          }
          const c00_3 = i00 * 3
          const c10_3 = i10 * 3
          const c01_3 = i01 * 3
          const c11_3 = i11 * 3
          colR0 = baseColors[c00_3]! * omtZ + baseColors[c01_3]! * tz
          colR1 = baseColors[c10_3]! * omtZ + baseColors[c11_3]! * tz
          colG0 = baseColors[c00_3 + 1]! * omtZ + baseColors[c01_3 + 1]! * tz
          colG1 = baseColors[c10_3 + 1]! * omtZ + baseColors[c11_3 + 1]! * tz
          colB0 = baseColors[c00_3 + 2]! * omtZ + baseColors[c01_3 + 2]! * tz
          colB1 = baseColors[c10_3 + 2]! * omtZ + baseColors[c11_3 + 2]! * tz
          sh0 = shadeField[i00]! * omtZ + shadeField[i01]! * tz
          sh1 = shadeField[i10]! * omtZ + shadeField[i11]! * tz
          sl0 = slopeField[i00]! * omtZ + slopeField[i01]! * tz
          sl1 = slopeField[i10]! * omtZ + slopeField[i11]! * tz
          ao0 = aoField[i00]! * omtZ + aoField[i01]! * tz
          ao1 = aoField[i10]! * omtZ + aoField[i11]! * tz
        }

        const water = cellHasWater ? wLz + (wRz - wLz) * tx : 0
        const uk = microIdx[px]!
        const u0 = microRow[uk]!
        const nMicro = u0 + (microRow[uk + 1]! - u0) * microUx[px]!
        let r: number
        let g: number
        let b: number

        if (water >= 0.38) {
          // 內陸河湖深沉自然水色與岸灘卵石過渡
          const bank = 1 - clamp((water - 0.38) / 0.5, 0, 1)
          r = 0.09 + bank * 0.16 + (nMicro - 0.5) * 0.02
          g = 0.255 + bank * 0.15 + (nMicro - 0.5) * 0.02
          b = 0.31 + bank * 0.08 + (nMicro - 0.5) * 0.02
        } else {
          r = colR0 + (colR1 - colR0) * tx
          g = colG0 + (colG1 - colG0) * tx
          b = colB0 + (colB1 - colB0) * tx

          const ak = macroIdx[px]!
          const a0 = macroRow[ak]!
          const nMacro = a0 + (macroRow[ak + 1]! - a0) * macroUx[px]!
          const mk = mesoIdx[px]!
          const m0 = mesoRow[mk]!
          const nMeso = m0 + (mesoRow[mk + 1]! - m0) * mesoUx[px]!
          let fh = (Math.imul(px, 374761393) + pyHashMul) | 0
          fh = Math.imul(fh ^ (fh >>> 13), 1274126177)
          const nFine = ((fh ^ (fh >>> 16)) >>> 0) / 4294967296
          const turfBlend = nMacro * 0.46 + nMeso * 0.35 + nMicro * 0.19

          const shade = sh0 + (sh1 - sh0) * tx
          const slope = sl0 + (sl1 - sl0) * tx
          const cavityAO = ao0 + (ao1 - ao0) * tx

          // 1) 腐殖土、枯草與深淺苔草斑駁混合（徹底打破單調塑料純色！）
          const loamAmt = clamp((0.52 - turfBlend) * 1.35, 0, 0.55) * (1 - clamp((hC - 2.6) * 0.65, 0, 1))
          r += (0.29 - r) * loamAmt
          g += (0.25 - g) * loamAmt
          b += (0.17 - b) * loamAmt

          const dryGrassAmt = clamp((turfBlend - 0.58) * 1.4, 0, 0.45) * (1 - clamp((hC - 2.4) * 0.65, 0, 1))
          r += (0.42 - r) * dryGrassAmt
          g += (0.41 - g) * dryGrassAmt
          b += (0.24 - b) * dryGrassAmt

          // 2) 坡度驅動的寫實裸露層理岩壁（陡坡、海蝕崖、山脊自動剝離草皮露出岩石與裂縫！）
          const rockWeight = clamp((slope - 0.016) * 24 + (hC - 1.65) * 0.26 + (nMeso - 0.5) * 0.25, 0, 1)
          if (rockWeight > 0.02) {
            // 沉積岩／花崗岩層理條紋
            const strata = Math.sin(hC * 22 + nMeso * 3.8 + pxUNormArr[px]! * 28) * 0.5 + 0.5
            const rockR = 0.31 + strata * 0.11 + (nMicro - 0.5) * 0.08
            const rockG = 0.29 + strata * 0.10 + (nMicro - 0.5) * 0.08
            const rockB = 0.27 + strata * 0.09 + (nMicro - 0.5) * 0.07
            r += (rockR - r) * rockWeight * 0.88
            g += (rockG - g) * rockWeight * 0.88
            b += (rockB - b) * rockWeight * 0.88
          }

          // 3) 真實海岸交界：平緩灣口為濕潤細沙灘，陡峭岬角與孤島為深暗海蝕礁石！
          if (coast < 0.016) {
            const shoreT = 1 - coast / 0.016
            const isCliff = clamp((slope - 0.014) * 32, 0, 1)
            // 濕沙色 vs 暗礁色
            const shR = 0.54 * (1 - isCliff) + 0.21 * isCliff
            const shG = 0.49 * (1 - isCliff) + 0.21 * isCliff
            const shB = 0.37 * (1 - isCliff) + 0.20 * isCliff
            const wetDarken = coast < 0.004 ? 0.78 : 1.0
            const amt = shoreT * shoreT * 0.82
            r += (shR * wetDarken - r) * amt
            g += (shG * wetDarken - g) * amt
            b += (shB * wetDarken - b) * amt
          }

          // 4) 高山雪線斑駁岩石過渡（風吹殘雪只積在緩坡與凹處，陡峭岩壁依然露黑岩！）
          if (hC > 2.75) {
            const snowFactor = clamp((hC - 2.75) * 0.52 - slope * 6.5 + (nMeso - 0.5) * 0.35, 0, 0.94)
            r += (0.88 - r) * snowFactor
            g += (0.91 - g) * snowFactor
            b += (0.93 - b) * snowFactor
          }

          // 5) 極克制的微地貌自然陰影＋曲率 AO（去掉卡通粗黑等高線！）
          const lightMul = (0.74 + shade * 0.44) * cavityAO
          const microGrain = (nMicro - 0.5) * 0.065 + (nFine - 0.5) * 0.028
          r = r * lightMul + microGrain
          g = g * lightMul + microGrain
          b = b * lightMul + microGrain * 0.85
        }

        const idx = (rowOff + px) * 4
        data[idx] = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0
        data[idx + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0
        data[idx + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0
        data[idx + 3] = 255
      }
    }
    nextRow = endRow
  }

  const finalizeOverlays = () => {
    if (!rasterPutDone) {
      rCtx.putImageData(img, 0, 0)
      rasterPutDone = true
    }
    renderStrategicVectorOverlays(rasterCanvas, rCtx, rw, rh, scaleFactor, input)
    done = true
  }

  return {
    get isDone() {
      return done
    },
    step(maxRows = defaultRowsPerSlice): boolean {
      if (done) return true
      if (nextRow < rh) {
        const rows = Math.max(1, maxRows | 0)
        processRows(Math.min(rh, nextRow + rows))
        return false
      }
      finalizeOverlays()
      return true
    },
    finishSynchronously(): HTMLCanvasElement {
      if (!done) {
        if (nextRow < rh) processRows(rh)
        finalizeOverlays()
      }
      return rasterCanvas
    },
    getCanvas(): HTMLCanvasElement | null {
      return done ? rasterCanvas : null
    },
  }
}

export function createStrategicMapCanvas(input: StrategicTextureInput): HTMLCanvasElement | null {
  return createStrategicMapCanvasChunked(input).finishSynchronously()
}

export function createStrategicMapTexture(input: StrategicTextureInput): THREE.CanvasTexture | null {
  const canvas = createStrategicMapCanvas(input)
  if (!canvas) return null
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(16, input.maxAniso ?? 8)
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  return tex
}

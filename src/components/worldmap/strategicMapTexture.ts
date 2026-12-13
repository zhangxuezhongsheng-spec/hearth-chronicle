// 寫實級多頻程序化地貌材質合成器（4096×2731 PBR Micro-Splatting Terrain Texture）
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

function bilerpRGB(
  colors: Float32Array,
  w: number,
  gx: number,
  gz: number,
  fx: number,
  fz: number,
  out: [number, number, number],
) {
  const x0 = clamp(Math.floor(fx), 0, gx)
  const z0 = clamp(Math.floor(fz), 0, gz)
  const x1 = Math.min(gx, x0 + 1)
  const z1 = Math.min(gz, z0 + 1)
  const tx = fx - x0
  const tz = fz - z0
  const i00 = (z0 * w + x0) * 3
  const i10 = (z0 * w + x1) * 3
  const i01 = (z1 * w + x0) * 3
  const i11 = (z1 * w + x1) * 3
  for (let c = 0; c < 3; c++) {
    out[c] =
      (colors[i00 + c]! * (1 - tx) + colors[i10 + c]! * tx) * (1 - tz) +
      (colors[i01 + c]! * (1 - tx) + colors[i11 + c]! * tx) * tz
  }
}

export function createStrategicMapCanvas(input: StrategicTextureInput): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null

  const { gridX, gridZ, heights, baseColors, coastField, waterwayField, nodes, roadPaths } = input
  const gw = gridX + 1

  // Native raster, no intermediate enlargement.
  const rw = globalThis.matchMedia?.('(pointer: coarse)').matches ? 2048 : 4096
  const rh = Math.round(rw * WORLD_H / WORLD_W)
  const rasterCanvas = document.createElement('canvas')
  rasterCanvas.width = rw
  rasterCanvas.height = rh
  const rCtx = rasterCanvas.getContext('2d')
  if (!rCtx) return null

  const img = rCtx.createImageData(rw, rh)
  const data = img.data
  const rgb: [number, number, number] = [0, 0, 0]
  const stepX = (gridX / rw) * 2.0
  const stepZ = (gridZ / rh) * 2.0

  const sunX = -0.56
  const sunY = 0.64
  const sunZ = -0.52

  for (let py = 0; py < rh; py++) {
    const vNorm = py / (rh - 1)
    const fz = vNorm * gridZ
    const rowOff = py * rw
    for (let px = 0; px < rw; px++) {
      const uNorm = px / (rw - 1)
      const fx = uNorm * gridX

      const hC = bilerp(heights, gw, gridX, gridZ, fx, fz)
      const coast = bilerp(coastField, gw, gridX, gridZ, fx, fz)
      const idx = (rowOff + px) * 4

      // 海洋像素（約 45%）提前短路：跳過四方向法線、底色 RGB 三通道與高頻地形噪聲
      if (hC <= 0.05) {
        const nMeso = fastNoise2(uNorm * 260 + 17.3, vNorm * 180 - 9.1)
        const nMicro = fastNoise2(uNorm * 780 - 31.7, vNorm * 540 + 23.4)
        const shelf = clamp(1 + coast * 18 + (nMeso - 0.5) * 0.16, 0, 1)
        const reef = shelf * (0.65 + nMicro * 0.35)
        data[idx] = clamp(Math.round((0.025 + reef * 0.075) * 255), 0, 255)
        data[idx + 1] = clamp(Math.round((0.095 + reef * 0.195) * 255), 0, 255)
        data[idx + 2] = clamp(Math.round((0.175 + reef * 0.215) * 255), 0, 255)
        data[idx + 3] = 255
        continue
      }

      const water = bilerp(waterwayField, gw, gridX, gridZ, fx, fz)
      const nMicro = fastNoise2(uNorm * 780 - 31.7, vNorm * 540 + 23.4)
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
        const hR = bilerp(heights, gw, gridX, gridZ, fx + stepX < gridX ? fx + stepX : gridX, fz)
        const hL = bilerp(heights, gw, gridX, gridZ, fx - stepX > 0 ? fx - stepX : 0, fz)
        const hD = bilerp(heights, gw, gridX, gridZ, fx, fz + stepZ < gridZ ? fz + stepZ : gridZ)
        const hU = bilerp(heights, gw, gridX, gridZ, fx, fz - stepZ > 0 ? fz - stepZ : 0)
        bilerpRGB(baseColors, gw, gridX, gridZ, fx, fz, rgb)
        r = rgb[0]
        g = rgb[1]
        b = rgb[2]

        // 四尺度高頻自然地表噪聲（宏觀斑塊＋中觀草叢＋微觀土壤顆粒＋岩層紋理，隨擴大世界加密頻率！）
        const nMacro = fastNoise2(uNorm * 82, vNorm * 56)
        const nMeso = fastNoise2(uNorm * 260 + 17.3, vNorm * 180 - 9.1)
        const nFine = fastHash2(px, py)
        const turfBlend = nMacro * 0.46 + nMeso * 0.35 + nMicro * 0.19

        // 真實梯度法線與地形凹凸曲率（適配 480×320 擴大世界的高程梯度）
        const dx = (hR - hL) * 6.4
        const dz = (hD - hU) * 6.4
        const invLen = 1 / Math.sqrt(dx * dx + 1 + dz * dz)
        const nx = -dx * invLen
        const ny = invLen
        const nz = -dz * invLen
        const shade = clamp(nx * sunX + ny * sunY + nz * sunZ, 0, 1)
        const slope = 1 - ny
        // 拉普拉斯曲率：凹谷壓暗積聚腐殖土，凸脊提亮風化露岩
        const laplacian = (hL + hR + hU + hD) * 0.25 - hC
        const cavityAO = clamp(1 - Math.max(0, laplacian * 9.5), 0.72, 1.08)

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
          const strata = Math.sin(hC * 22 + nMeso * 3.8 + uNorm * 28) * 0.5 + 0.5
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

      data[idx] = clamp(Math.round(r * 255), 0, 255)
      data[idx + 1] = clamp(Math.round(g * 255), 0, 255)
      data[idx + 2] = clamp(Math.round(b * 255), 0, 255)
      data[idx + 3] = 255
    }
  }
  rCtx.putImageData(img, 0, 0)

  const W = rw, H = rh
  const canvas = rasterCanvas, ctx = rCtx
  const wxToPx = (wx: number) => (wx / WORLD_W + 0.5) * W
  const wzToPy = (wz: number) => (wz / WORLD_H + 0.5) * H
  const sampleH = (wx: number, wz: number) =>
    bilerp(heights, gw, gridX, gridZ, (wx / WORLD_W + 0.5) * gridX, (wz / WORLD_H + 0.5) * gridZ)
  const sampleC = (wx: number, wz: number) =>
    bilerp(coastField, gw, gridX, gridZ, (wx / WORLD_W + 0.5) * gridX, (wz / WORLD_H + 0.5) * gridZ)
  const sampleW = (wx: number, wz: number) =>
    bilerp(waterwayField, gw, gridX, gridZ, (wx / WORLD_W + 0.5) * gridX, (wz / WORLD_H + 0.5) * gridZ)

  const rand = mulberry32(0x20261204)

  // 1. 森林林下深色腐殖質與樹冠環境光遮蔽底影（歸一化 u/v 覆蓋整片 480×320 大陸！）
  ctx.save()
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
    const grad = ctx.createRadialGradient(px, py, rx * 0.1, px, py, rx)
    if (u < 0.54 && v > 0.64) {
      grad.addColorStop(0, 'rgba(22, 16, 15, 0.22)')
      grad.addColorStop(1, 'rgba(22, 16, 15, 0)')
    } else {
      grad.addColorStop(0, 'rgba(18, 32, 16, 0.26)')
      grad.addColorStop(0.65, 'rgba(28, 46, 22, 0.12)')
      grad.addColorStop(1, 'rgba(28, 46, 22, 0)')
    }
    ctx.save()
    ctx.translate(px, py)
    ctx.scale(1, ry / rx)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, rx, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  ctx.restore()

  // 2. 寫實內陸平原城郊＋河谷鄉野散落農田（保持人文真實田塊尺寸，海島、港口岬角、荒原 0 方格！）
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
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(p0x, p0y)
      ctx.lineTo(p1x, p1y)
      ctx.lineTo(p2x, p2y)
      ctx.lineTo(p3x, p3y)
      ctx.closePath()
      ctx.globalAlpha = 0.46 + Math.min(0.32, bestScore * 0.24)
      ctx.fillStyle = colHex
      ctx.fill()

      ctx.clip()
      const furrowAng = ((Math.floor(cellRand * 53) % 4) * Math.PI) / 4 + 0.16
      ctx.translate((p0x + p2x) * 0.5, (p0y + p2y) * 0.5)
      ctx.rotate(furrowAng)
      ctx.strokeStyle = 'rgba(24, 22, 14, 0.16)'
      ctx.lineWidth = 0.75
      ctx.beginPath()
      for (let ly = -16; ly <= 16; ly += 3.2) {
        ctx.moveTo(-20, ly)
        ctx.lineTo(20, ly)
      }
      ctx.stroke()
      ctx.restore()

      ctx.beginPath()
      ctx.moveTo(p0x, p0y)
      ctx.lineTo(p1x, p1y)
      ctx.lineTo(p2x, p2y)
      ctx.lineTo(p3x, p3y)
      ctx.closePath()
      ctx.strokeStyle = 'rgba(30, 32, 20, 0.28)'
      ctx.lineWidth = 0.75
      ctx.stroke()
    }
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
      ctx.lineWidth = 2.8
      ctx.beginPath()
      ctx.moveTo(pts[0]![0], pts[0]![1])
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1])
      ctx.stroke()

      ctx.strokeStyle = 'rgba(188, 176, 148, 0.76)'
      ctx.lineWidth = 1.4
      ctx.stroke()
    }
  }

  // Do not bake the old approach road into the river below the bridge.
  const vale=nodes.find(n=>n.id==='rivervale')
  if(vale){
    ctx.beginPath()
    ctx.rect(0,0,canvas.width,canvas.height)
    ctx.moveTo(wxToPx(vale.wx+3.35),wzToPy(vale.wz))
    ctx.arc(wxToPx(vale.wx),wzToPy(vale.wz),Math.abs(wxToPx(3.35)-wxToPx(0)),0,Math.PI*2)
    ctx.clip('evenodd')
  }
  for (const path of roadPaths.values()) {
    if (path.length < 2) continue
    ctx.strokeStyle = 'rgba(36, 31, 22, 0.52)'
    ctx.lineWidth = 5.2
    ctx.beginPath()
    ctx.moveTo(wxToPx(path[0]!.x), wzToPy(path[0]!.z))
    for (let i = 1; i < path.length; i++) ctx.lineTo(wxToPx(path[i]!.x), wzToPy(path[i]!.z))
    ctx.stroke()

    ctx.strokeStyle = '#c8bca0'
    ctx.lineWidth = 2.7
    ctx.stroke()
  }
  ctx.restore()

  return canvas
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

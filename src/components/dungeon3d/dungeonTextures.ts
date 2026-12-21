// 《八方旅人》風格 HD-2D 高清像素 PBR 材質與法線／粗糙度／自發光程序化貼圖生成器。
// 所有貼圖強制 NearestFilter + 關閉 Mipmap，保留銳利像素顆粒，同時透過 3x3 Sobel 法線貼圖與粗糙度貼圖接收真實 3D 燭光高光與陰影。

import * as THREE from 'three'
import type { DungeonBiomePalette } from '@/engine/dungeonMeta'

export interface PixelPBRSet {
  map: THREE.DataTexture
  normalMap: THREE.DataTexture
  roughnessMap: THREE.DataTexture
  emissiveMap?: THREE.DataTexture
  dispose: () => void
}

export interface DungeonMaterialSuite {
  wallMat: THREE.MeshStandardMaterial
  ceilMat: THREE.MeshStandardMaterial
  floorMat: THREE.MeshStandardMaterial
  carpetMat: THREE.MeshStandardMaterial
  trimMat: THREE.MeshStandardMaterial
  woodIronMat: THREE.MeshStandardMaterial
  alcoveMistMat: THREE.MeshBasicMaterial
  roseGlassMat: THREE.MeshBasicMaterial
  lancetGlassMat: THREE.MeshBasicMaterial
  flameMat: THREE.MeshBasicMaterial
  dispose: () => void
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

function hash2d(x: number, y: number, seed: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0
  n = Math.imul(n ^ (n >>> 13), 1274126177) | 0
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex)
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]
}

function makePixelDataTexture(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
  repeatX = 1,
  repeatY = 1,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.colorSpace = colorSpace
  tex.needsUpdate = true
  return tex
}

/** 3x3 無縫循環 Sobel 高度轉法線貼圖 */
export function buildSobelNormalBuffer(height: Float32Array, size: number, strength = 2.25): Uint8Array {
  const out = new Uint8Array(size * size * 4)
  const sample = (x: number, y: number): number => {
    const sx = ((x % size) + size) % size
    const sy = ((y % size) + size) % size
    return height[sy * size + sx] ?? 0.5
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1)
      const t = sample(x, y - 1)
      const tr = sample(x + 1, y - 1)
      const l = sample(x - 1, y)
      const r = sample(x + 1, y)
      const bl = sample(x - 1, y + 1)
      const b = sample(x, y + 1)
      const br = sample(x + 1, y + 1)

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl)
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr)
      let nx = -dx * strength
      let ny = -dy * strength
      let nz = 1.0
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      nx *= invLen
      ny *= invLen
      nz *= invLen

      const idx = (y * size + x) * 4
      out[idx] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255)
      out[idx + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255)
      out[idx + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255)
      out[idx + 3] = 255
    }
  }
  return out
}

/** 128x128 精雕石砌牆面（帶牆根潮濕暗角與發光青苔孢子像素簇） */
export function createAshlarWallPBR(palette: DungeonBiomePalette, seed = 101): PixelPBRSet {
  const size = 128
  const count = size * size
  const albedo = new Uint8Array(count * 4)
  const rough = new Uint8Array(count * 4)
  const emis = new Uint8Array(count * 4)
  const height = new Float32Array(count)

  const [br, bg, bb] = hexToRgb(palette.stoneBase)
  const [ar, ag, ab] = hexToRgb(palette.stoneAlt)
  const [mr, mg, mb] = hexToRgb(palette.sporeColor)

  const brickH = 16
  const brickW = 32

  for (let y = 0; y < size; y++) {
    // DataTexture y=0 為底部：讓底部牆根長出概念圖同款青色發光苔蘚與碎裂暗紋
    const row = Math.floor(y / brickH)
    const offset = row % 2 === 1 ? brickW >> 1 : 0
    const ly = y % brickH
    const dampMul = y < 26 ? 0.76 + (y / 26) * 0.24 : 1.0

    for (let x = 0; x < size; x++) {
      const bx = (x + offset) % size
      const col = Math.floor(bx / brickW)
      const lx = bx % brickW
      const idx = (y * size + x) * 4

      const isMortar = ly === 0 || lx === 0
      const isHighlightTop = !isMortar && ly === brickH - 1
      const isShadowBot = !isMortar && ly === 1
      const isBevelSide = !isMortar && (lx === 1 || lx === brickW - 1)
      const blockRnd = hash2d(col, row, seed)
      const pixelNoise = (hash2d(x, y, seed + 3) - 0.5) * 0.12
      // 偶發像素石縫細裂紋
      const crack = !isMortar && hash2d(col, row, seed + 29) > 0.78 && Math.abs(lx - ((ly * 2 + col * 5) % brickW)) <= 0

      let r: number
      let g: number
      let b: number
      let roughByte: number
      let er = 0
      let eg = 0
      let eb = 0

      if (isMortar || crack) {
        height[y * size + x] = crack ? 0.24 : 0.1
        r = Math.round(ar * 0.5 * dampMul)
        g = Math.round(ag * 0.5 * dampMul)
        b = Math.round(ab * 0.54 * dampMul)
        roughByte = 244
      } else {
        const bevelH = isHighlightTop ? 0.92 : isShadowBot || isBevelSide ? 0.74 : 0.84
        height[y * size + x] = clamp(bevelH + (blockRnd - 0.5) * 0.14 + pixelNoise * 0.45, 0, 1)
        const mix = blockRnd > 0.68 ? 0.44 : blockRnd < 0.22 ? 0.1 : 0.26
        const bevelLight = isHighlightTop ? 1.12 : isShadowBot ? 0.86 : isBevelSide ? 0.92 : 1.0
        const shade = (bevelLight + pixelNoise) * dampMul
        r = clamp(Math.round((br * (1 - mix) + ar * mix) * shade), 0, 255)
        g = clamp(Math.round((bg * (1 - mix) + ag * mix) * shade), 0, 255)
        b = clamp(Math.round((bb * (1 - mix) + ab * mix) * shade), 0, 255)
        roughByte = clamp(Math.round((0.68 + (hash2d(x, y, seed + 7) - 0.5) * 0.22) * 255), 105, 240)
      }

      // 牆根極低處微弱苔蘚像素點（僅貼近地磚接縫 y < 6，避免牆面出現大塊亮綠條紋）
      if (y < 6) {
        const chance = ((6 - y) / 6) * 0.16
        if (hash2d(x >> 1, y >> 1, seed + 41) < chance && hash2d(x, y, seed + 59) > 0.52) {
          r = clamp(Math.round(r * 0.55 + mr * 0.45), 0, 255)
          g = clamp(Math.round(g * 0.55 + mg * 0.45), 0, 255)
          b = clamp(Math.round(b * 0.55 + mb * 0.45), 0, 255)
          er = Math.round(mr * 0.38)
          eg = Math.round(mg * 0.38)
          eb = Math.round(mb * 0.38)
          roughByte = 190
        }
      }

      albedo[idx] = r
      albedo[idx + 1] = g
      albedo[idx + 2] = b
      albedo[idx + 3] = 255
      rough[idx] = rough[idx + 1] = rough[idx + 2] = roughByte
      rough[idx + 3] = 255
      emis[idx] = er
      emis[idx + 1] = eg
      emis[idx + 2] = eb
      emis[idx + 3] = 255
    }
  }

  const map = makePixelDataTexture(albedo, size, THREE.SRGBColorSpace)
  const normalMap = makePixelDataTexture(buildSobelNormalBuffer(height, size, 2.35), size, THREE.NoColorSpace)
  const roughnessMap = makePixelDataTexture(rough, size, THREE.NoColorSpace)
  const emissiveMap = makePixelDataTexture(emis, size, THREE.SRGBColorSpace)

  return {
    map,
    normalMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
      emissiveMap.dispose()
    },
  }
}

/** 128x128 青石板地磚（含碎石像素顆粒、濕潤反光斑塊與石縫微光） */
export function createFlagstoneFloorPBR(palette: DungeonBiomePalette, seed = 303): PixelPBRSet {
  const size = 128
  const count = size * size
  const albedo = new Uint8Array(count * 4)
  const rough = new Uint8Array(count * 4)
  const emis = new Uint8Array(count * 4)
  const height = new Float32Array(count)

  const [br, bg, bb] = hexToRgb(palette.floorBase)
  const [ar, ag, ab] = hexToRgb(palette.floorAlt)
  const [mr, mg, mb] = hexToRgb(palette.sporeColor)
  const tile = 32

  for (let y = 0; y < size; y++) {
    const ty = Math.floor(y / tile)
    const ly = y % tile
    for (let x = 0; x < size; x++) {
      const sx = (x + (ty % 2 === 1 ? 16 : 0)) % size
      const tx = Math.floor(sx / tile)
      const lx = sx % tile
      const idx = (y * size + x) * 4

      const isSeam = lx === 0 || ly === 0
      const isBevel = !isSeam && (lx === 1 || ly === 1 || lx === tile - 1 || ly === tile - 1)
      const slabRnd = hash2d(tx, ty, seed)
      const grain = (hash2d(x, y, seed + 11) - 0.5) * 0.11
      // 散落黑色碎石像素點（模仿概念圖地磚上的像素小碎石）
      const pebble = !isSeam && hash2d(x, y, seed + 73) > 0.982
      // 潮濕石面反光區（粗糙度降低，能反射兩側燭火暖光！）
      const puddle = hash2d(x >> 3, y >> 3, seed + 89) > 0.72

      let r: number
      let g: number
      let b: number
      let roughByte: number
      let er = 0
      let eg = 0
      let eb = 0

      if (isSeam) {
        height[y * size + x] = 0.08
        r = Math.round(ar * 0.48)
        g = Math.round(ag * 0.48)
        b = Math.round(ab * 0.52)
        roughByte = 240
        if (hash2d(x >> 1, y >> 1, seed + 97) > 0.94) {
          r = mr
          g = mg
          b = mb
          er = Math.round(mr * 0.7)
          eg = Math.round(mg * 0.7)
          eb = Math.round(mb * 0.7)
        }
      } else if (pebble) {
        height[y * size + x] = 0.95
        r = Math.round(ar * 0.42)
        g = Math.round(ag * 0.42)
        b = Math.round(ab * 0.45)
        roughByte = 220
      } else {
        height[y * size + x] = clamp((isBevel ? 0.72 : 0.84) + (slabRnd - 0.5) * 0.12 + grain * 0.4, 0, 1)
        const mix = slabRnd > 0.6 ? 0.42 : 0.18
        const shade = (isBevel ? 0.91 : 1.0) + grain
        r = clamp(Math.round((br * (1 - mix) + ar * mix) * shade), 0, 255)
        g = clamp(Math.round((bg * (1 - mix) + ag * mix) * shade), 0, 255)
        b = clamp(Math.round((bb * (1 - mix) + ab * mix) * shade), 0, 255)
        roughByte = puddle ? 78 : clamp(Math.round((0.56 + (hash2d(x, y, seed + 19) - 0.5) * 0.18) * 255), 95, 215)
      }

      albedo[idx] = r
      albedo[idx + 1] = g
      albedo[idx + 2] = b
      albedo[idx + 3] = 255
      rough[idx] = rough[idx + 1] = rough[idx + 2] = roughByte
      rough[idx + 3] = 255
      emis[idx] = er
      emis[idx + 1] = eg
      emis[idx + 2] = eb
      emis[idx + 3] = 255
    }
  }

  const map = makePixelDataTexture(albedo, size, THREE.SRGBColorSpace)
  const normalMap = makePixelDataTexture(buildSobelNormalBuffer(height, size, 2.0), size, THREE.NoColorSpace)
  const roughnessMap = makePixelDataTexture(rough, size, THREE.NoColorSpace)
  const emissiveMap = makePixelDataTexture(emis, size, THREE.SRGBColorSpace)

  return {
    map,
    normalMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
      emissiveMap.dispose()
    },
  }
}

/** 64x64 紅金雙滾邊刺繡禮拜堂長毯（1:1 還原概念圖中央紅毯紋理） */
export function createRunnerCarpetPBR(palette: DungeonBiomePalette, seed = 707): PixelPBRSet {
  const size = 64
  const count = size * size
  const albedo = new Uint8Array(count * 4)
  const rough = new Uint8Array(count * 4)
  const emis = new Uint8Array(count * 4)
  const height = new Float32Array(count)

  const [mr, mg, mb] = hexToRgb(palette.carpetMain)
  const [gr, gg, gb] = hexToRgb(palette.carpetBorder)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const distEdge = Math.min(x, size - 1 - x)
      const isOuterGold = distEdge === 2 || distEdge === 3
      const isInnerGold = distEdge === 6
      const isGold = isOuterGold || isInnerGold
      const isTileLine = y % 16 === 0
      const weave = ((x + y) & 1) === 0 ? 0.95 : 1.05
      const speck = hash2d(x, y, seed + 5) > 0.965 ? 0.65 : 1.0

      if (isGold) {
        albedo[idx] = clamp(Math.round(gr * weave), 0, 255)
        albedo[idx + 1] = clamp(Math.round(gg * weave), 0, 255)
        albedo[idx + 2] = clamp(Math.round(gb * weave), 0, 255)
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 105
        emis[idx] = Math.round(gr * 0.14)
        emis[idx + 1] = Math.round(gg * 0.14)
        emis[idx + 2] = Math.round(gb * 0.08)
        height[y * size + x] = 0.88
      } else {
        const shade = (isTileLine ? 0.74 : 1.0) * weave * speck
        albedo[idx] = clamp(Math.round(mr * shade), 0, 255)
        albedo[idx + 1] = clamp(Math.round(mg * shade), 0, 255)
        albedo[idx + 2] = clamp(Math.round(mb * shade), 0, 255)
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 226
        height[y * size + x] = isTileLine ? 0.44 : 0.68 + ((x + y) & 1) * 0.06
      }
      albedo[idx + 3] = rough[idx + 3] = emis[idx + 3] = 255
    }
  }

  const map = makePixelDataTexture(albedo, size, THREE.SRGBColorSpace)
  const normalMap = makePixelDataTexture(buildSobelNormalBuffer(height, size, 1.75), size, THREE.NoColorSpace)
  const roughnessMap = makePixelDataTexture(rough, size, THREE.NoColorSpace)
  const emissiveMap = makePixelDataTexture(emis, size, THREE.SRGBColorSpace)

  return {
    map,
    normalMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
      emissiveMap.dispose()
    },
  }
}

/** 64x64 壁柱與拱肋雕花石材 */
export function createPilasterTrimPBR(palette: DungeonBiomePalette, seed = 505): PixelPBRSet {
  const size = 64
  const count = size * size
  const albedo = new Uint8Array(count * 4)
  const rough = new Uint8Array(count * 4)
  const height = new Float32Array(count)

  const [tr, tg, tb] = hexToRgb(palette.trim)
  const [ar, ag, ab] = hexToRgb(palette.stoneAlt)

  for (let y = 0; y < size; y++) {
    const course = y % 16 === 0
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const flute = x === 4 || x === 5 || x === size - 5 || x === size - 6 || x === 31 || x === 32
      const noise = (hash2d(x, y, seed) - 0.5) * 0.1
      if (course) {
        height[y * size + x] = 0.18
        albedo[idx] = Math.round(ar * 0.65)
        albedo[idx + 1] = Math.round(ag * 0.65)
        albedo[idx + 2] = Math.round(ab * 0.68)
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 235
      } else {
        height[y * size + x] = flute ? 0.52 : 0.86 + noise * 0.3
        const s = (flute ? 0.84 : 1.02) + noise
        albedo[idx] = clamp(Math.round(tr * s), 0, 255)
        albedo[idx + 1] = clamp(Math.round(tg * s), 0, 255)
        albedo[idx + 2] = clamp(Math.round(tb * s), 0, 255)
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 175
      }
      albedo[idx + 3] = rough[idx + 3] = 255
    }
  }

  const map = makePixelDataTexture(albedo, size, THREE.SRGBColorSpace)
  const normalMap = makePixelDataTexture(buildSobelNormalBuffer(height, size, 2.1), size, THREE.NoColorSpace)
  const roughnessMap = makePixelDataTexture(rough, size, THREE.NoColorSpace)

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/** 64x64 橡木與鍛鐵鉚釘材質（用於 3D 寶箱、可擊碎木箱、酒桶與門扉） */
export function createWoodIronPBR(seed = 909): PixelPBRSet {
  const size = 64
  const count = size * size
  const albedo = new Uint8Array(count * 4)
  const rough = new Uint8Array(count * 4)
  const height = new Float32Array(count)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const ironBand = x < 5 || x >= size - 5 || y < 4 || y >= size - 4
      const rivet = ironBand && (x === 2 || x === size - 3) && y % 12 === 6
      const plankGap = !ironBand && x % 12 === 0
      const grain = (hash2d(x, y >> 2, seed) - 0.5) * 0.16

      if (rivet) {
        albedo[idx] = 228
        albedo[idx + 1] = 182
        albedo[idx + 2] = 92
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 85
        height[y * size + x] = 0.98
      } else if (ironBand) {
        albedo[idx] = 58
        albedo[idx + 1] = 62
        albedo[idx + 2] = 72
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 115
        height[y * size + x] = 0.88
      } else if (plankGap) {
        albedo[idx] = 48
        albedo[idx + 1] = 30
        albedo[idx + 2] = 20
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 245
        height[y * size + x] = 0.2
      } else {
        const s = 1.0 + grain
        albedo[idx] = clamp(Math.round(132 * s), 0, 255)
        albedo[idx + 1] = clamp(Math.round(84 * s), 0, 255)
        albedo[idx + 2] = clamp(Math.round(48 * s), 0, 255)
        rough[idx] = rough[idx + 1] = rough[idx + 2] = 198
        height[y * size + x] = 0.68 + grain * 0.4
      }
      albedo[idx + 3] = rough[idx + 3] = 255
    }
  }

  const map = makePixelDataTexture(albedo, size, THREE.SRGBColorSpace)
  const normalMap = makePixelDataTexture(buildSobelNormalBuffer(height, size, 2.0), size, THREE.NoColorSpace)
  const roughnessMap = makePixelDataTexture(rough, size, THREE.NoColorSpace)

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}

/** 96x96 像素彩繪玫瑰花窗貼圖（還原概念圖遠端八輻金色玫瑰聖窗） */
export function createRoseWindowTexture(palette: DungeonBiomePalette): THREE.DataTexture {
  const size = 96
  const data = new Uint8Array(size * size * 4)
  const [gr, gg, gb] = hexToRgb(palette.roseGlow)
  const [fr, fg, fb] = hexToRgb(palette.flameCore)
  const cx = (size - 1) * 0.5
  const cy = (size - 1) * 0.5
  const maxR = size * 0.47

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const dx = x - cx
      const dy = y - cy
      const r = Math.hypot(dx, dy)
      if (r > maxR) {
        data[idx + 3] = 0
        continue
      }
      const ang = Math.atan2(dy, dx)
      const spokeDist = Math.abs(Math.sin(ang * 4)) * r
      const isOuterRing = r > maxR * 0.88
      const isMidRing = Math.abs(r - maxR * 0.52) < 1.7
      const isSpoke = spokeDist < 1.45 && r > maxR * 0.16
      const isHub = r < maxR * 0.16

      if (isOuterRing || isMidRing || isSpoke) {
        data[idx] = Math.round(gr * 0.42)
        data[idx + 1] = Math.round(gg * 0.36)
        data[idx + 2] = Math.round(gb * 0.32)
        data[idx + 3] = 255
      } else if (isHub) {
        data[idx] = fr
        data[idx + 1] = fg
        data[idx + 2] = fb
        data[idx + 3] = 255
      } else {
        const petal = 0.78 + 0.22 * Math.cos(ang * 8)
        const coreMix = clamp(1 - r / maxR, 0, 1)
        data[idx] = clamp(Math.round((gr * (1 - coreMix * 0.5) + fr * coreMix * 0.5) * petal), 0, 255)
        data[idx + 1] = clamp(Math.round((gg * (1 - coreMix * 0.5) + fg * coreMix * 0.5) * petal), 0, 255)
        data[idx + 2] = clamp(Math.round((gb * (1 - coreMix * 0.5) + fb * coreMix * 0.5) * petal), 0, 255)
        data[idx + 3] = 255
      }
    }
  }

  const tex = makePixelDataTexture(data, size, THREE.SRGBColorSpace)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

/** 32x32 像素燭火火苗貼圖 */
export function createPixelFlameTexture(palette: DungeonBiomePalette): THREE.DataTexture {
  const size = 32
  const data = new Uint8Array(size * size * 4)
  const [or, og, ob] = hexToRgb(palette.sconceLight)
  const [cr, cg, cb] = hexToRgb(palette.flameCore)

  for (let y = 0; y < size; y++) {
    const ny = y / (size - 1) // 0=底，1=尖端
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1) - 0.5) * 2
      const idx = (y * size + x) * 4
      // 水滴形像素火苗包絡
      const halfW = ny < 0.35 ? 0.24 + ny * 0.55 : Math.max(0.03, 0.44 * (1 - (ny - 0.35) / 0.65))
      const d = Math.abs(nx) / halfW
      if (ny < 0.06 || ny > 0.96 || d > 1.0) {
        data[idx + 3] = 0
        continue
      }
      const core = d < 0.48 && ny < 0.62
      data[idx] = core ? cr : or
      data[idx + 1] = core ? cg : og
      data[idx + 2] = core ? cb : ob
      data[idx + 3] = d > 0.82 ? 185 : 255
    }
  }

  const tex = makePixelDataTexture(data, size, THREE.SRGBColorSpace)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

/** 64x64 哥德尖拱鉛條彩繪玻璃花窗貼圖（寶石藍／琥珀金／緋紅菱格馬賽克 + 鐵藝窗欞） */
export function createLancetWindowTexture(palette: DungeonBiomePalette): THREE.DataTexture {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  const [gr, gg, gb] = hexToRgb(palette.roseGlow)
  const [sr, sg, sb] = hexToRgb(palette.sconceLight)
  const [mr, mg, mb] = hexToRgb(palette.sporeColor)

  for (let y = 0; y < size; y++) {
    const ny = y / (size - 1)
    // 哥德尖拱輪廓：下半部直立 (ny < 0.62)，上半部雙圓弧收尖
    const halfW = ny < 0.62 ? 0.44 : Math.max(0, 0.44 * Math.sqrt(Math.max(0, 1 - Math.pow((ny - 0.62) / 0.35, 1.65))))
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const nx = Math.abs(x / (size - 1) - 0.5)
      if (nx > halfW || ny < 0.04 || ny > 0.96) {
        data[idx + 3] = 0
        continue
      }
      const isBorder = nx > halfW - 0.045 || ny < 0.075
      const isMullion = nx < 0.024 || Math.abs(ny - 0.34) < 0.018 || Math.abs(ny - 0.62) < 0.02
      const isLeadCame = ((x + y) % 9 === 0) || ((x - y + 64) % 9 === 0)
      if (isBorder || isMullion) {
        data[idx] = 28; data[idx + 1] = 32; data[idx + 2] = 42; data[idx + 3] = 255
      } else if (isLeadCame) {
        data[idx] = 46; data[idx + 1] = 52; data[idx + 2] = 66; data[idx + 3] = 255
      } else {
        const cellH = hash2d(Math.floor((x + y) / 9), Math.floor((x - y + 64) / 9), 733)
        const archRosette = ny > 0.66 && Math.hypot(nx, ny - 0.77) < 0.12
        let r: number, g: number, b: number
        if (archRosette || cellH > 0.66) {
          r = gr; g = gg; b = gb
        } else if (cellH > 0.33) {
          r = Math.round(sr * 0.92 + 20); g = Math.round(sg * 0.85 + 15); b = Math.round(sb * 0.75 + 25)
        } else {
          r = Math.round(mr * 0.55 + 48); g = Math.round(mg * 0.68 + 65); b = Math.min(255, Math.round(mb * 0.9 + 95))
        }
        const glow = 0.85 + 0.25 * (1 - nx / Math.max(0.08, halfW))
        data[idx] = clamp(Math.round(r * glow), 0, 255)
        data[idx + 1] = clamp(Math.round(g * glow), 0, 255)
        data[idx + 2] = clamp(Math.round(b * glow), 0, 255)
        data[idx + 3] = 248
      }
    }
  }
  const tex = makePixelDataTexture(data, size, THREE.SRGBColorSpace)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

/** 一次性建立整套生態 HD-2D PBR 材質並封裝無洩漏釋放函式 */
export function createBiomeMaterialSuite(palette: DungeonBiomePalette): DungeonMaterialSuite {
  const wallSet = createAshlarWallPBR(palette)
  const floorSet = createFlagstoneFloorPBR(palette)
  const carpetSet = createRunnerCarpetPBR(palette)
  const trimSet = createPilasterTrimPBR(palette)
  const woodSet = createWoodIronPBR()
  const roseTex = createRoseWindowTexture(palette)
  const lancetTex = createLancetWindowTexture(palette)
  const flameTex = createPixelFlameTexture(palette)

  const wallMat = new THREE.MeshStandardMaterial({
    map: wallSet.map,
    normalMap: wallSet.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: wallSet.roughnessMap,
    emissiveMap: wallSet.emissiveMap,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.45,
    roughness: 0.88,
    metalness: 0.04,
  })

  const ceilMat = new THREE.MeshStandardMaterial({
    map: wallSet.map,
    normalMap: wallSet.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: wallSet.roughnessMap,
    roughness: 0.86,
    metalness: 0.05,
    side: THREE.DoubleSide,
  })

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorSet.map,
    normalMap: floorSet.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: floorSet.roughnessMap,
    emissiveMap: floorSet.emissiveMap,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.65,
    roughness: 0.82,
    metalness: 0.08,
  })

  const carpetMat = new THREE.MeshStandardMaterial({
    map: carpetSet.map,
    normalMap: carpetSet.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: carpetSet.roughnessMap,
    emissiveMap: carpetSet.emissiveMap,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.45,
    roughness: 0.9,
    metalness: 0.12,
  })

  const trimMat = new THREE.MeshStandardMaterial({
    map: trimSet.map,
    normalMap: trimSet.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: trimSet.roughnessMap,
    roughness: 0.8,
    metalness: 0.06,
  })

  const woodIronMat = new THREE.MeshStandardMaterial({
    map: woodSet.map,
    normalMap: woodSet.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: woodSet.roughnessMap,
    roughness: 0.78,
    metalness: 0.18,
  })

  const alcoveMistMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.alcoveMist),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  })

  const roseGlassMat = new THREE.MeshBasicMaterial({
    map: roseTex,
    transparent: true,
    side: THREE.DoubleSide,
  })

  const lancetGlassMat = new THREE.MeshBasicMaterial({
    map: lancetTex,
    transparent: true,
    side: THREE.DoubleSide,
  })

  const flameMat = new THREE.MeshBasicMaterial({
    map: flameTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  })

  return {
    wallMat,
    ceilMat,
    floorMat,
    carpetMat,
    trimMat,
    woodIronMat,
    alcoveMistMat,
    roseGlassMat,
    lancetGlassMat,
    flameMat,
    dispose: () => {
      wallSet.dispose()
      floorSet.dispose()
      carpetSet.dispose()
      trimSet.dispose()
      woodSet.dispose()
      roseTex.dispose()
      lancetTex.dispose()
      flameTex.dispose()
      wallMat.dispose()
      ceilMat.dispose()
      floorMat.dispose()
      carpetMat.dispose()
      trimMat.dispose()
      woodIronMat.dispose()
      alcoveMistMat.dispose()
      roseGlassMat.dispose()
      lancetGlassMat.dispose()
      flameMat.dispose()
    },
  }
}

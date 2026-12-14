// 3D 立體書戰棋沙盤引擎：隨古籍翻開波浪式展開 12×7 立體地形方塊（有的升高、有的降低），
// 每個主題具備 5 種差異化高清變體地塊、地表微縮 3D 小物件、精緻複合 3D 樹木／障礙／掩體／圍岸波光水窪，
// 並原生渲染貼合方塊頂面的高辨識度 3D 懸停金框與高低起伏 3D 移動預覽路徑。
import * as THREE from 'three'
import { normalizeBattleTheme, type BattleTheme, type BattleTile, type Facing } from '@/engine/combatGrid'
import { OPEN_SURFACE_Y } from './battleBook'
import { createThemeMaterialSet, TILE_VARIANT_COUNT, type ThemeMaterialSet } from './battleTileTextures'

export interface BattleDioramaConfig {
  id: string
  width: number
  height: number
  theme: BattleTheme
  tiles: BattleTile[]
  elevations?: number[]
  rampDirs?: (Facing | null)[]
  cellPx: number
}

export type BattleHighlightKind =
  | 'none'
  | 'deploy'
  | 'deploy-ok'
  | 'reachable'
  | 'hover-path'
  | 'provoke'
  | 'in-range'
  | 'cast-ok'
  | 'cast-tp'
  | 'aoe'
  | 'target'
  | 'active'

export interface BattleTileHighlight {
  x: number
  y: number
  kind: BattleHighlightKind
  hovered?: boolean
}

export interface BattlePathNode {
  x: number
  y: number
}

export interface BattleTileSpec {
  x: number
  y: number
  tile: BattleTile
  /** 是否為非長方形輪廓裁切掉的空缺懸崖格 */
  isVoid: boolean
  /** 邏輯層高：低地 -1 / 平地 0 / 高地 +1，樓梯或斜坡為 -0.5 / +0.5 */
  elevation: number
  /** 樓梯／斜坡的高處朝向（指向更高一層相鄰格） */
  rampDir: Facing | null
  /** 樓梯／斜坡低端頂面高度 */
  lowHeight: number
  /** 樓梯／斜坡高端頂面高度 */
  highHeight: number
  /** 在 1600×1000 未投影棋盤中的格子中心 CSS 座標 */
  cssX: number
  cssY: number
  /** 相對 battleBook.root 的局部座標 */
  localX: number
  localZ: number
  /** 展開後的目標方塊頂面高度（相對 OPEN_SURFACE_Y，單位：Three.js world units） */
  targetHeight: number
  /** 翻書波浪展開的相位延遲（0..0.18） */
  waveDelay: number
  /** 確定性隨機數（0..1，供障礙／掩體類型使用） */
  variant: number
  /** 地塊貼圖變體索引（0..4，5 種差異化地塊） */
  tileVariant: number
  /** 地塊 90° 隨機朝向（0..3） */
  tileQuarterRot: number
  /** 地塊側面變體（0..1） */
  sideVariant: number
  rotY: number
}

export const SURFACE_SCALE = 0.0052
const MID_PLATE_H = 0.175
const CAP_THICKNESS = 0.038
/** 每一層高台的實體高度差（低地 -1 ≈ 0.145、平地 0 ≈ 0.445、高地 +1 ≈ 0.745） */
export const ELEV_STEP_H = 0.30
const BASE_GROUND_H = 0.145
const tierWorldHeight = (elev: number) => BASE_GROUND_H + (elev + 1) * ELEV_STEP_H

function hashStr(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function hash2d(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041)
  n = (n ^ (n >>> 13)) >>> 0
  n = Math.imul(n, 1274126177) >>> 0
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function smoothNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2d(ix, iy, seed)
  const b = hash2d(ix + 1, iy, seed)
  const c = hash2d(ix, iy + 1, seed)
  const d = hash2d(ix + 1, iy + 1, seed)
  return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}

function easeOutBack(t: number, overshoot = 1.35): number {
  const u = THREE.MathUtils.clamp(t, 0, 1) - 1
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u
}

/**
 * 純函式計算每個戰鬥格子的 3D 方塊目標高度、變體與位置（供 3D 沙盤、CSS3D 互動格與單位立牌完全共享）。
 */
export function computeBattleTileSpecs(cfg: BattleDioramaConfig): BattleTileSpec[] {
  const { id, width, height, theme, tiles, elevations, rampDirs, cellPx } = cfg
  const seed = hashStr(`${id}|${theme}|${width}x${height}`)
  const boardW = width * cellPx + (width - 1) + 8
  const boardH = height * cellPx + (height - 1) + 8
  const halfW = (width - 1) / 2
  const halfH = (height - 1) / 2
  const specs: BattleTileSpec[] = []

  const flatArchitectural = theme === 'indoor' || theme === 'arena' || theme === 'castle' || theme === 'town'
  const hasRealElevation = !!elevations && elevations.some((e) => Math.abs(e) > 0.01)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      const tile = tiles[idx] ?? 'ground'
      const isVoid = tile === 'void'
      const elevation = elevations?.[idx] ?? 0
      const rampDir = rampDirs?.[idx] ?? null
      const cssX = (1600 - boardW) / 2 + 4 + x * (cellPx + 1) + cellPx / 2
      const cssY = (1000 - boardH) / 2 + 4 + y * (cellPx + 1) + cellPx / 2
      const localX = (cssX - 800) * SURFACE_SCALE
      const localZ = (cssY - 500) * SURFACE_SCALE

      const n1 = smoothNoise2d(x * 0.42 + 1.3, y * 0.42 + 2.1, seed)
      const n2 = smoothNoise2d(x * 0.88 + 5.7, y * 0.88 + 3.4, seed ^ 0x9e3779b9)
      const hill = n1 * 0.68 + n2 * 0.32
      const stepped = Math.round(hill * 4) / 4
      const jitter = (hash2d(x, y, seed ^ 0x517cc1b7) - 0.5) * 0.022

      let targetHeight: number
      let lowHeight = BASE_GROUND_H
      let highHeight = BASE_GROUND_H
      if (isVoid) {
        targetHeight = 0
      } else if (tile === 'stairs' || tile === 'ramp') {
        const lowerLevel = Math.floor(elevation)
        lowHeight = tierWorldHeight(lowerLevel)
        highHeight = tierWorldHeight(lowerLevel + 1)
        targetHeight = (lowHeight + highHeight) * 0.5
      } else if (hasRealElevation) {
        const baseL = tierWorldHeight(elevation)
        if (tile === 'difficult') {
          targetHeight = Math.max(0.085, baseL - 0.045) + hash2d(x, y, seed ^ 0x33) * 0.014
        } else if (tile === 'obstacle') {
          targetHeight = baseL + 0.03 + jitter * 0.6
        } else if (tile === 'cover') {
          targetHeight = baseL + 0.015 + jitter * 0.5
        } else {
          targetHeight = baseL + jitter * 0.65
        }
        lowHeight = targetHeight
        highHeight = targetHeight
      } else {
        // 舊存檔無分層高度資料時保留原本微起伏美感
        if (tile === 'difficult') {
          targetHeight = 0.08 + hash2d(x, y, seed ^ 0x33) * 0.025
        } else if (tile === 'obstacle') {
          targetHeight = (flatArchitectural ? 0.25 : 0.27) + stepped * (flatArchitectural ? 0.09 : 0.14) + jitter
        } else if (tile === 'cover') {
          targetHeight = (flatArchitectural ? 0.22 : 0.23) + stepped * (flatArchitectural ? 0.07 : 0.11) + jitter
        } else {
          targetHeight = flatArchitectural
            ? 0.145 + stepped * 0.145 + jitter
            : 0.13 + stepped * 0.215 + jitter
        }
        targetHeight = THREE.MathUtils.clamp(targetHeight, 0.075, 0.43)
        lowHeight = targetHeight
        highHeight = targetHeight
      }

      const distSpine = Math.abs(x - halfW) / Math.max(1, halfW)
      const distRow = Math.abs(y - halfH) / Math.max(1, halfH)
      const waveDelay = distSpine * 0.115 + distRow * 0.045 + hash2d(x, y, seed ^ 0x77) * 0.022
      const variant = hash2d(x, y, seed ^ 0xabcd)
      const vRoll = hash2d(x, y, seed ^ 0x13579bdf)
      const tileVariant = Math.floor(vRoll * TILE_VARIANT_COUNT) % TILE_VARIANT_COUNT
      const tileQuarterRot = Math.floor(hash2d(x, y, seed ^ 0x2468ace0) * 4) % 4
      const sideVariant = hash2d(x, y, seed ^ 0x55aa55aa) > 0.5 ? 1 : 0
      const rotY = hash2d(x, y, seed ^ 0xdead) * Math.PI * 2

      specs.push({
        x, y, tile, isVoid, elevation, rampDir, lowHeight, highHeight,
        cssX, cssY, localX, localZ, targetHeight, waveDelay,
        variant, tileVariant, tileQuarterRot, sideVariant, rotY,
      })
    }
  }
  return specs
}

/** 計算某一格在當前翻書進度 progress (0..1) 下的實時方塊頂面高度（相對 OPEN_SURFACE_Y） */
export function tileHeightAtProgress(spec: BattleTileSpec, progress: number): number {
  if (spec.isVoid || progress <= 0.42) return 0
  const emergeStart = 0.44 + spec.waveDelay * 0.55
  const emergeEnd = emergeStart + 0.17
  const emergeT = smoothstep(emergeStart, emergeEnd, progress)
  if (emergeT <= 0.001) return 0

  const morphStart = 0.57 + spec.waveDelay * 0.72
  const morphEnd = Math.min(0.95, morphStart + 0.28)
  const rawMorph = THREE.MathUtils.clamp((progress - morphStart) / Math.max(1e-4, morphEnd - morphStart), 0, 1)
  const rising = spec.targetHeight >= MID_PLATE_H
  const morphEase = rising ? easeOutBack(rawMorph, 1.05) : smoothstep(0, 1, rawMorph)

  const base = MID_PLATE_H * emergeT
  const morphed = THREE.MathUtils.lerp(MID_PLATE_H, spec.targetHeight, morphEase)
  return Math.max(0.012, rawMorph <= 0 ? base : THREE.MathUtils.lerp(base, morphed, smoothstep(0, 0.22, rawMorph)))
}

// ======================== 精緻複合 3D 道具建模庫（杜絕單色塑膠感！） ========================

interface AnimatedProp {
  root: THREE.Group
  spec: BattleTileSpec
  swayPart?: THREE.Object3D
  flickerPart?: THREE.Object3D
  phase: number
  isScatter?: boolean
}

function makeMat(color: number, roughness = 0.8, metalness = 0.05, emissive = 0x000000, emissiveIntensity = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity, flatShading: true })
}

/** 普通平地格邊角的微縮 3D 地表生態裝飾（不擋角色站立，大幅提升沙盤精細度與變體感） */
function buildGroundScatter(theme: BattleTheme, spec: BattleTileSpec, mats: ThemeMaterialSet): THREE.Group | null {
  // 約 46% 的平地格生成 1~2 個貼邊微縮生態小物件，中心留空給單位立牌
  if (spec.variant > 0.46) return null
  const g = new THREE.Group()
  const cornerAng = spec.rotY
  const ox = Math.cos(cornerAng) * 0.21
  const oz = Math.sin(cornerAng) * 0.21

  if (theme === 'desert' || theme === 'arena') {
    if (spec.tileVariant === 1 || spec.tileVariant === 3) {
      // 小風化赤砂岩碎礫堆（多色階）
      const s1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.052, 0), mats.sandstoneMat)
      s1.position.set(ox, 0.025, oz)
      s1.scale.set(1.25, 0.65, 0.95)
      s1.castShadow = true
      const s2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.034, 0), makeMat(0x824c27, 0.88))
      s2.position.set(ox + 0.05, 0.018, oz - 0.04)
      s2.scale.set(1.1, 0.6, 1.2)
      g.add(s1, s2)
    } else {
      // 幾簇耐旱沙棘枯草
      const grassMat = makeMat(0x8d853c, 0.84)
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + spec.variant * 5
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.09, 4), grassMat)
        blade.position.set(ox + Math.cos(a) * 0.022, 0.04, oz + Math.sin(a) * 0.022)
        blade.rotation.z = -Math.cos(a) * 0.36
        blade.rotation.x = Math.sin(a) * 0.36
        g.add(blade)
      }
      const p = new THREE.Mesh(new THREE.DodecahedronGeometry(0.028, 0), makeMat(0x9a6234, 0.86))
      p.position.set(-ox * 0.85, 0.014, -oz * 0.7)
      p.scale.set(1.2, 0.55, 1)
      g.add(p)
    }
  } else if (theme === 'forest') {
    if (spec.tileVariant === 1) {
      // 立體小花草叢
      const leaf = makeMat(0x498a35, 0.78)
      const flowerCol = spec.sideVariant ? 0xfff0b2 : 0xf7c2d2
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1
        const bl = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 4), leaf)
        bl.position.set(ox + Math.cos(a) * 0.025, 0.036, oz + Math.sin(a) * 0.025)
        bl.rotation.z = -Math.cos(a) * 0.3
        const fl = new THREE.Mesh(new THREE.SphereGeometry(0.016, 5, 5), makeMat(flowerCol, 0.5))
        fl.position.set(ox + Math.cos(a) * 0.035, 0.072, oz + Math.sin(a) * 0.035)
        g.add(bl, fl)
      }
    } else {
      // 小圓蘑菇＋林間碎石
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.045, 5), makeMat(0xe8dec6, 0.8))
      stem.position.set(ox, 0.022, oz)
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.028, 6), makeMat(spec.sideVariant ? 0xc9422e : 0xb87e42, 0.65))
      cap.position.set(ox, 0.052, oz)
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.036, 0), mats.stoneMat)
      stone.position.set(ox - 0.05, 0.018, oz + 0.04)
      stone.scale.set(1.2, 0.6, 0.9)
      g.add(stem, cap, stone)
    }
  } else if (theme === 'snow') {
    const ice = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), makeMat(0x9edbf5, 0.22, 0.18, 0x1d5e85, 0.25))
    ice.position.set(ox, 0.025, oz)
    ice.scale.set(0.8, 1.35, 0.8)
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.042, 0), makeMat(0x64778a, 0.82))
    rock.position.set(ox + 0.045, 0.02, oz - 0.035)
    rock.scale.set(1.2, 0.65, 1)
    g.add(ice, rock)
  } else if (theme === 'lava') {
    const slag = new THREE.Mesh(new THREE.DodecahedronGeometry(0.048, 0), makeMat(0x281f23, 0.72))
    slag.position.set(ox, 0.024, oz)
    slag.scale.set(1.3, 0.65, 0.9)
    const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), makeMat(0xff6b1c, 0.25, 0, 0xff4508, 1.2))
    ember.position.set(ox - 0.04, 0.016, oz + 0.03)
    g.add(slag, ember)
  } else if (theme === 'graveyard' || theme === 'swamp') {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.042, 0), mats.stoneMat)
    r.position.set(ox, 0.02, oz)
    r.scale.set(1.2, 0.65, 0.9)
    const grass = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.085, 4), makeMat(theme === 'swamp' ? 0x587a38 : 0x6b7556, 0.84))
    grass.position.set(ox + 0.04, 0.04, oz + 0.02)
    g.add(r, grass)
  } else if (theme === 'water') {
    const shell = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.045, 5), makeMat(0xefe1c8, 0.55))
    shell.position.set(ox, 0.015, oz)
    shell.rotation.z = 1.2
    const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.038, 0), mats.stoneMat)
    pebble.position.set(ox - 0.045, 0.016, oz + 0.03)
    pebble.scale.set(1.3, 0.5, 1)
    g.add(shell, pebble)
  } else if (theme !== 'indoor') {
    // 城鎮／城堡／地城：角落小碎石片
    const chip = new THREE.Mesh(new THREE.DodecahedronGeometry(0.035, 0), mats.stoneMat)
    chip.position.set(ox, 0.016, oz)
    chip.scale.set(1.3, 0.5, 0.9)
    g.add(chip)
  } else {
    return null
  }
  return g
}

/** 困難地形（水窪／綠洲／熔岩池／泥沼）圍岸卵石與水邊蘆葦裝飾 */
function buildDifficultRimDecor(theme: BattleTheme, spec: BattleTileSpec, mats: ThemeMaterialSet): THREE.Group {
  const g = new THREE.Group()
  const rockMat = theme === 'desert' || theme === 'arena' ? mats.sandstoneMat : theme === 'lava' ? makeMat(0x281e22, 0.72) : mats.stoneMat
  // 四角點綴圍岸小石頭
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.45 + spec.variant
    const dist = 0.25 + (i % 2) * 0.03
    const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.042 + (i % 2) * 0.014, 0), rockMat)
    pebble.position.set(Math.cos(a) * dist, 0.026, Math.sin(a) * dist)
    pebble.scale.set(1.25, 0.62, 0.95)
    pebble.castShadow = true
    g.add(pebble)
  }
  // 沙漠綠洲／森林／沼澤／水岸在池邊長幾株纖細青翠蘆葦水草
  if (theme === 'desert' || theme === 'forest' || theme === 'swamp' || theme === 'water') {
    const reedMat = makeMat(theme === 'swamp' ? 0x567034 : 0x4f9440, 0.78)
    const tipMat = makeMat(0x6b4728, 0.85)
    for (let r = 0; r < 3; r++) {
      const a = spec.rotY + r * 0.45
      const bx = Math.cos(a) * 0.24
      const bz = Math.sin(a) * 0.24
      const h = 0.13 + (r % 2) * 0.05
      const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.012, h, 4), reedMat)
      reed.position.set(bx, h / 2 + 0.01, bz)
      reed.rotation.z = -Math.cos(a) * 0.22
      reed.rotation.x = Math.sin(a) * 0.22
      g.add(reed)
      if (r === 1) {
        const cattail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.045, 5), tipMat)
        cattail.position.set(bx - Math.cos(a) * 0.02, h + 0.01, bz + Math.sin(a) * 0.02)
        g.add(cattail)
      }
    }
  }
  return g
}

function buildObstacleProp(theme: BattleTheme, spec: BattleTileSpec, mats: ThemeMaterialSet): { root: THREE.Group; swayPart?: THREE.Object3D; flickerPart?: THREE.Object3D } {
  const g = new THREE.Group()
  const v = spec.variant
  let swayPart: THREE.Object3D | undefined
  let flickerPart: THREE.Object3D | undefined

  if (theme === 'desert') {
    if (v < 0.4) {
      // 變體 1：多層階梯風蝕赤砂岩奇峰（Hoodoos，5 層交錯紋理岩層＋基座碎石與旱草，徹底消除塑膠六棱柱感！）
      const layers: [number, number, number, number, number][] = [
        [0.24, 0.28, 0.14, 0.07, 0x9c572b],
        [0.19, 0.23, 0.16, 0.21, 0xb86d38],
        [0.14, 0.18, 0.18, 0.37, 0x8f4e26],
        [0.22, 0.16, 0.13, 0.51, 0xc98249],
        [0.17, 0.22, 0.09, 0.61, 0xd99c62],
      ]
      layers.forEach(([rt, rb, h, cy, col], idx) => {
        const mat = idx % 2 === 0 ? mats.sandstoneMat : makeMat(col, 0.86)
        const slab = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 7), mat)
        slab.position.set((idx % 2 ? 0.018 : -0.015), cy, (idx % 3 === 0 ? 0.014 : -0.012))
        slab.rotation.y = idx * 0.65
        slab.scale.set(1.06, 1, 0.92)
        slab.castShadow = true
        slab.receiveShadow = true
        g.add(slab)
      })
      // 基座圍繞 4 塊棱角風化碎岩與一叢沙棘
      for (let r = 0; r < 4; r++) {
        const a = (r / 4) * Math.PI * 2 + 0.3
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.085 + (r % 2) * 0.03, 0), r % 2 ? mats.sandstoneMat : makeMat(0x7c4522, 0.88))
        rock.position.set(Math.cos(a) * 0.2, 0.055, Math.sin(a) * 0.2)
        rock.scale.set(1.2, 0.72, 0.95)
        rock.castShadow = true
        g.add(rock)
      }
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), makeMat(0x768538, 0.84))
      bush.position.set(-0.2, 0.06, 0.15)
      bush.scale.set(1.2, 0.7, 1.1)
      g.add(bush)
    } else if (v < 0.74) {
      // 變體 2：綠洲彎幹椰棕樹（分節環紋樹幹＋8 片兩段彎折羽狀葉＋椰子＋樹基沙石）
      let topY = 0
      let topX = 0
      const segs = 5
      for (let s = 0; s < segs; s++) {
        const rBot = 0.08 - s * 0.008
        const rTop = 0.066 - s * 0.007
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 0.155, 7), mats.barkMat)
        seg.position.set(topX + s * 0.016, topY + 0.072, 0)
        seg.rotation.z = -0.075 * (s + 1)
        seg.castShadow = true
        g.add(seg)
        // 棕櫚節環
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rBot * 0.96, 0.009, 4, 7), makeMat(0x4c2f18, 0.9))
        ring.rotation.x = Math.PI / 2
        ring.position.set(topX + s * 0.014, topY + 0.02, 0)
        g.add(ring)
        topX += 0.026
        topY += 0.135
      }
      const crown = new THREE.Group()
      crown.position.set(topX + 0.02, topY + 0.01, 0)
      const leafA = makeMat(0x4a8e36, 0.72)
      const leafB = makeMat(0x61a642, 0.72)
      for (let f = 0; f < 8; f++) {
        const ang = (f / 8) * Math.PI * 2
        const pivot = new THREE.Group()
        pivot.rotation.y = ang
        const seg1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.09), f % 2 ? leafA : leafB)
        seg1.position.set(0.11, 0.055, 0)
        seg1.rotation.z = 0.36
        seg1.castShadow = true
        const seg2 = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 4), f % 2 ? leafB : leafA)
        seg2.scale.set(1, 1, 0.28)
        seg2.position.set(0.29, -0.01, 0)
        seg2.rotation.z = -1.92
        seg2.castShadow = true
        pivot.add(seg1, seg2)
        crown.add(pivot)
      }
      // 三顆棕褐色椰子
      const cocoMat = makeMat(0x523118, 0.65)
      for (let c = 0; c < 3; c++) {
        const ca = (c / 3) * Math.PI * 2
        const coco = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 6), cocoMat)
        coco.position.set(Math.cos(ca) * 0.05, -0.03, Math.sin(ca) * 0.05)
        crown.add(coco)
      }
      g.add(crown)
      swayPart = crown
      // 樹基沙丘碎岩
      const baseRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), mats.sandstoneMat)
      baseRock.position.set(-0.14, 0.05, 0.1)
      baseRock.scale.set(1.3, 0.65, 1)
      baseRock.castShadow = true
      g.add(baseRock)
    } else {
      // 變體 3：沙漠古遺蹟方尖碑與斜倒斷柱
      const step1 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.38), mats.sandstoneMat)
      step1.position.y = 0.04
      step1.castShadow = true
      const step2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.28), makeMat(0xc48b4e, 0.82))
      step2.position.y = 0.12
      step2.castShadow = true
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.12, 0.52, 4), mats.sandstoneMat)
      shaft.position.y = 0.42
      shaft.rotation.y = Math.PI / 4
      shaft.castShadow = true
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.076, 0.13, 4), makeMat(0xdcb056, 0.35, 0.65))
      tip.position.y = 0.745
      tip.rotation.y = Math.PI / 4
      tip.castShadow = true
      const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.24, 6), makeMat(0x9e6334, 0.86))
      fallen.position.set(0.18, 0.05, 0.15)
      fallen.rotation.set(0.15, 0.5, Math.PI / 2)
      fallen.castShadow = true
      g.add(step1, step2, shaft, tip, fallen)
    }
  } else if (theme === 'forest') {
    if (v < 0.74) {
      const isPine = v > 0.44
      const trunkH = isPine ? 0.35 : 0.43
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.098, trunkH, 7), mats.barkMat)
      trunk.position.y = trunkH / 2
      trunk.castShadow = true
      trunk.receiveShadow = true
      g.add(trunk)
      for (let r = 0; r < 3; r++) {
        const ang = (r / 3) * Math.PI * 2 + v * 4
        const rootMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.045, 0.15, 5), mats.barkMat)
        rootMesh.position.set(Math.cos(ang) * 0.08, 0.048, Math.sin(ang) * 0.08)
        rootMesh.rotation.z = -Math.cos(ang) * 0.55
        rootMesh.rotation.x = Math.sin(ang) * 0.55
        rootMesh.castShadow = true
        g.add(rootMesh)
      }
      const crown = new THREE.Group()
      crown.position.y = trunkH
      if (isPine) {
        for (const ly of [
          { y: 0.10, r: 0.27, h: 0.33, col: 0x245929 },
          { y: 0.29, r: 0.22, h: 0.29, col: 0x306e32 },
          { y: 0.45, r: 0.15, h: 0.24, col: 0x3e853c },
        ]) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(ly.r, ly.h, 7), makeMat(ly.col, 0.78))
          cone.position.y = ly.y
          cone.rotation.y = ly.y * 3
          cone.castShadow = true
          crown.add(cone)
        }
      } else {
        const leafColors = [0x2c682a, 0x3e8233, 0x579e3e, 0x32702d]
        const puffs: [number, number, number, number][] = [
          [0, 0.19, 0, 0.23], [-0.13, 0.12, 0.09, 0.17], [0.14, 0.13, -0.07, 0.175],
          [0.04, 0.11, 0.13, 0.155], [-0.08, 0.25, -0.07, 0.16], [0.08, 0.28, 0.05, 0.14],
        ]
        puffs.forEach(([px, py, pz, pr], idx) => {
          const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), makeMat(leafColors[idx % leafColors.length]!, 0.76))
          puff.position.set(px, py, pz)
          puff.scale.set(1.06, 0.84, 1.04)
          puff.castShadow = true
          crown.add(puff)
        })
      }
      g.add(crown)
      swayPart = crown
      const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.068, 0), mats.stoneMat)
      pebble.position.set(0.16, 0.036, 0.12)
      pebble.scale.set(1.2, 0.7, 1)
      pebble.castShadow = true
      g.add(pebble)
    } else {
      // 覆苔多塊森林巨岩峰
      const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 1), mats.stoneMat)
      r1.position.set(-0.02, 0.26, 0)
      r1.scale.set(1.04, 1.38, 0.9)
      r1.castShadow = true
      const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 0), makeMat(0x5b615b, 0.88))
      r2.position.set(0.15, 0.14, 0.11)
      r2.castShadow = true
      const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 1), makeMat(0x4b8736, 0.8))
      moss.position.set(-0.02, 0.46, 0.02)
      moss.scale.set(1.12, 0.45, 1.0)
      g.add(r1, r2, moss)
    }
  } else if (theme === 'snow') {
    if (v < 0.7) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 0.3, 6), mats.barkMat)
      trunk.position.y = 0.15
      trunk.castShadow = true
      g.add(trunk)
      const crown = new THREE.Group()
      crown.position.y = 0.28
      for (let i = 0; i < 3; i++) {
        const r = 0.26 - i * 0.055
        const h = 0.29 - i * 0.03
        const y = i * 0.18 + 0.11
        const pine = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), makeMat(0x284d49, 0.8))
        pine.position.y = y
        pine.castShadow = true
        const snowCap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.86, h * 0.56, 7), makeMat(0xedf6fc, 0.52))
        snowCap.position.y = y + h * 0.24
        snowCap.castShadow = true
        crown.add(pine, snowCap)
      }
      g.add(crown)
      swayPart = crown
    } else {
      const iceMat = makeMat(0x8ed6f5, 0.2, 0.2, 0x206894, 0.35)
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + 0.4
        const h = i === 0 ? 0.68 : 0.36 + (i % 2) * 0.14
        const spire = new THREE.Mesh(new THREE.ConeGeometry(i === 0 ? 0.12 : 0.08, h, 5), iceMat)
        spire.position.set(i === 0 ? 0 : Math.cos(ang) * 0.12, h / 2, i === 0 ? 0 : Math.sin(ang) * 0.12)
        if (i > 0) {
          spire.rotation.z = -Math.cos(ang) * 0.22
          spire.rotation.x = Math.sin(ang) * 0.22
        }
        spire.castShadow = true
        g.add(spire)
      }
    }
  } else if (theme === 'graveyard' || theme === 'swamp') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.11, 0.48, 6), mats.barkMat)
    trunk.position.y = 0.24
    trunk.rotation.z = 0.12
    trunk.castShadow = true
    g.add(trunk)
    const branches = new THREE.Group()
    branches.position.set(0.04, 0.42, 0)
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2 + 0.5
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.038, 0.32, 5), mats.barkMat)
      br.position.set(Math.cos(ang) * 0.1, 0.11, Math.sin(ang) * 0.1)
      br.rotation.z = -Math.cos(ang) * 0.75
      br.rotation.x = Math.sin(ang) * 0.75
      br.castShadow = true
      branches.add(br)
    }
    if (theme === 'swamp') {
      const mossMat = makeMat(0x4b6e34, 0.82)
      for (let m = 0; m < 3; m++) {
        const blob = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), mossMat)
        blob.position.set((m - 1) * 0.12, 0.16 + (m % 2) * 0.06, (m === 1 ? 0.1 : -0.08))
        blob.scale.set(1.2, 0.65, 1)
        branches.add(blob)
      }
    }
    g.add(branches)
    swayPart = branches
  } else if (theme === 'lava') {
    const obsMat = makeMat(0x211b22, 0.36, 0.35)
    const glowMat = makeMat(0xff5a14, 0.3, 0.05, 0xff4206, 1.3)
    const baseGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.06, 6), glowMat)
    baseGlow.position.y = 0.03
    g.add(baseGlow)
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + v * 3
      const h = i === 0 ? 0.76 : 0.4 + i * 0.07
      const spike = new THREE.Mesh(new THREE.ConeGeometry(i === 0 ? 0.13 : 0.08, h, 5), obsMat)
      spike.position.set(i === 0 ? 0 : Math.cos(ang) * 0.12, h / 2, i === 0 ? 0 : Math.sin(ang) * 0.12)
      if (i > 0) {
        spike.rotation.z = -Math.cos(ang) * 0.28
        spike.rotation.x = Math.sin(ang) * 0.28
      }
      spike.castShadow = true
      g.add(spike)
    }
    flickerPart = baseGlow
  } else if (theme === 'water') {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 1), mats.stoneMat)
    rock.position.y = 0.28
    rock.scale.set(1.05, 1.45, 0.92)
    rock.castShadow = true
    const sideRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), makeMat(0x465559, 0.76))
    sideRock.position.set(0.15, 0.13, 0.1)
    sideRock.castShadow = true
    const coral = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08, 0), makeMat(0xd96b52, 0.68))
    coral.position.set(-0.14, 0.14, 0.13)
    g.add(rock, sideRock, coral)
  } else if (theme === 'indoor') {
    const brass = makeMat(0xd6a64c, 0.28, 0.78)
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.32), mats.woodMat)
    base.position.y = 0.05
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.64, 0.22), mats.woodMat)
    shaft.position.y = 0.42
    shaft.castShadow = true
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.08, 0.30), mats.woodMat)
    cap.position.y = 0.76
    const ring = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.24), brass)
    ring.position.y = 0.66
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.11, 5), makeMat(0xffcc55, 0.2, 0, 0xff9922, 1.6))
    flame.position.set(0, 0.86, 0)
    g.add(base, shaft, cap, ring, flame)
    flickerPart = flame
  } else {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.10, 0.34), mats.stoneMat)
    base.position.y = 0.05
    base.castShadow = true
    const colH = v > 0.55 ? 0.62 : 0.48
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, colH, 8), mats.stoneMat)
    shaft.position.y = 0.10 + colH / 2
    shaft.castShadow = true
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.08, 0.30), mats.stoneMat)
    cap.position.y = 0.10 + colH + 0.04
    cap.castShadow = true
    g.add(base, shaft, cap)

    if (theme === 'dungeon') {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), makeMat(0x6ecbff, 0.2, 0.25, 0x3b96e0, 0.9))
      crystal.position.y = 0.10 + colH + 0.17
      crystal.scale.set(0.75, 1.45, 0.75)
      g.add(crystal)
      flickerPart = crystal
    } else if (v > 0.45) {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.08, 0.08, 8), makeMat(0x3a2e28, 0.45, 0.65))
      bowl.position.y = 0.10 + colH + 0.12
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 6), makeMat(0xffa834, 0.2, 0, 0xff6e14, 1.5))
      fire.position.y = 0.10 + colH + 0.23
      g.add(bowl, fire)
      flickerPart = fire
    }
  }

  return { root: g, swayPart, flickerPart }
}

function buildCoverProp(theme: BattleTheme, spec: BattleTileSpec, mats: ThemeMaterialSet): { root: THREE.Group; swayPart?: THREE.Object3D; flickerPart?: THREE.Object3D } {
  const g = new THREE.Group()
  const v = spec.variant
  let swayPart: THREE.Object3D | undefined
  let flickerPart: THREE.Object3D | undefined

  if (theme === 'desert') {
    if (v < 0.38) {
      // 變體 1：多色階風化砂岩巨石群＋沙棘灌草（絕非單色圓球！）
      const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.17, 0), mats.sandstoneMat)
      r1.position.set(-0.07, 0.12, -0.02)
      r1.scale.set(1.35, 0.85, 0.92)
      r1.rotation.set(0.2, 0.4, 0.1)
      r1.castShadow = true
      const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), makeMat(0x8c4f28, 0.88))
      r2.position.set(0.13, 0.08, 0.07)
      r2.scale.set(1.15, 0.78, 1.05)
      r2.castShadow = true
      const r3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.085, 0), makeMat(0xc48b4f, 0.84))
      r3.position.set(0.03, 0.06, -0.14)
      r3.castShadow = true
      const shrub = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), makeMat(0x6d8236, 0.82))
      shrub.position.set(-0.16, 0.055, 0.14)
      shrub.scale.set(1.2, 0.7, 1.1)
      g.add(r1, r2, r3, shrub)
    } else if (v < 0.7) {
      // 變體 2：分枝沙漠巨仙人掌＋頂端黃花
      const cacMat = makeMat(0x3f7d3a, 0.74)
      const main = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.34, 7), cacMat)
      main.position.y = 0.17
      main.castShadow = true
      const topDome = new THREE.Mesh(new THREE.SphereGeometry(0.062, 7, 6), cacMat)
      topDome.position.y = 0.34
      const armL1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.042, 0.12, 6), cacMat)
      armL1.rotation.z = Math.PI / 2
      armL1.position.set(-0.09, 0.18, 0)
      const armL2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.042, 0.14, 6), cacMat)
      armL2.position.set(-0.14, 0.25, 0)
      armL2.castShadow = true
      const armR1 = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.04, 0.11, 6), cacMat)
      armR1.rotation.z = Math.PI / 2
      armR1.position.set(0.085, 0.13, 0.02)
      const armR2 = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.04, 0.13, 6), cacMat)
      armR2.position.set(0.135, 0.195, 0.02)
      armR2.castShadow = true
      const flower = new THREE.Mesh(new THREE.DodecahedronGeometry(0.03, 0), makeMat(0xffd24c, 0.45))
      flower.position.set(0, 0.405, 0)
      const basePeb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.06, 0), mats.sandstoneMat)
      basePeb.position.set(0.11, 0.03, -0.09)
      basePeb.scale.set(1.2, 0.6, 1)
      g.add(main, topDome, armL1, armL2, armR1, armR2, flower, basePeb)
    } else {
      // 變體 3：商旅鉚釘貨箱＋遮陽帆布捲＋麻繩貨包
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.24), mats.woodMat)
      crate.position.set(-0.06, 0.11, -0.02)
      crate.castShadow = true
      const sack = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 1), makeMat(0xc9b084, 0.88))
      sack.position.set(0.14, 0.085, 0.08)
      sack.scale.set(1.1, 0.85, 1)
      sack.castShadow = true
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.22), makeMat(0xebd8b4, 0.85))
      cloth.position.set(-0.05, 0.23, 0.01)
      cloth.rotation.set(0.14, 0.18, -0.08)
      g.add(crate, sack, cloth)
    }
  } else if (theme === 'forest') {
    if (v < 0.5) {
      const bush = new THREE.Group()
      const cols = [0x357830, 0x48913a, 0x2d6929]
      const pts: [number, number, number, number][] = [
        [0, 0.12, 0, 0.17], [-0.12, 0.09, 0.06, 0.125], [0.12, 0.10, -0.05, 0.13], [0.04, 0.15, 0.09, 0.11],
      ]
      pts.forEach(([x, y, z, r], i) => {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), makeMat(cols[i % cols.length]!, 0.76))
        m.position.set(x, y, z)
        m.scale.set(1.1, 0.85, 1.05)
        m.castShadow = true
        bush.add(m)
      })
      for (let b = 0; b < 4; b++) {
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.024, 5, 5), makeMat(0xd93829, 0.4))
        berry.position.set((b - 1.5) * 0.075, 0.18 + (b % 2) * 0.04, (b % 2 ? 0.1 : -0.09))
        bush.add(berry)
      }
      g.add(bush)
      swayPart = bush
    } else if (v < 0.78) {
      const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), mats.stoneMat)
      r1.position.set(-0.04, 0.12, 0)
      r1.scale.set(1.3, 0.85, 0.95)
      r1.castShadow = true
      const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), makeMat(0x5c635c, 0.88))
      r2.position.set(0.14, 0.08, 0.07)
      r2.castShadow = true
      const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 1), makeMat(0x4b8736, 0.8))
      moss.position.set(-0.05, 0.21, 0)
      moss.scale.set(1.2, 0.38, 0.95)
      g.add(r1, r2, moss)
    } else {
      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.22, 8), mats.barkMat)
      stump.position.y = 0.11
      stump.castShadow = true
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.02, 8), makeMat(0xc79e6b, 0.82))
      top.position.y = 0.22
      g.add(stump, top)
    }
  } else if (theme === 'graveyard') {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.08), mats.stoneMat)
    slab.position.set(0, 0.17, 0)
    slab.rotation.z = (v - 0.5) * 0.16
    slab.castShadow = true
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 8), mats.stoneMat)
    arch.rotation.x = Math.PI / 2
    arch.position.set(0, 0.34, 0)
    const wisp = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), makeMat(0x78f0c0, 0.2, 0, 0x3ad6a0, 1.2))
    wisp.position.set(0.16, 0.14, 0.1)
    g.add(slab, arch, wisp)
    flickerPart = wisp
  } else if (theme === 'swamp') {
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.22, 7), mats.barkMat)
    stump.position.y = 0.11
    stump.castShadow = true
    g.add(stump)
    const capMat = makeMat(0x9a62d9, 0.45, 0.05, 0x6630ad, 0.6)
    for (let m = 0; m < 3; m++) {
      const ang = (m / 3) * Math.PI * 2
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.1, 5), makeMat(0xd6ccb4, 0.8))
      stem.position.set(Math.cos(ang) * 0.15, 0.05, Math.sin(ang) * 0.15)
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.05, 6), capMat)
      cap.position.set(Math.cos(ang) * 0.15, 0.11, Math.sin(ang) * 0.15)
      g.add(stem, cap)
    }
  } else if (theme === 'indoor') {
    if (v < 0.55) {
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.34), mats.woodMat)
      top.position.y = 0.25
      top.castShadow = true
      g.add(top)
      for (const [lx, lz] of [[-0.16, -0.12], [0.16, -0.12], [-0.16, 0.12], [0.16, 0.12]] as const) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.24, 0.045), makeMat(0x52331c, 0.72))
        leg.position.set(lx, 0.12, lz)
        leg.castShadow = true
        g.add(leg)
      }
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.075, 7), makeMat(0xc79546, 0.35, 0.65))
      mug.position.set(0.07, 0.31, 0.03)
      g.add(mug)
    } else {
      const hoop = makeMat(0x3a322e, 0.4, 0.72)
      for (const [bx, bz, s] of [[-0.09, -0.04, 1], [0.11, 0.08, 0.86]] as const) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.105 * s, 0.11 * s, 0.28 * s, 8), mats.woodMat)
        barrel.position.set(bx, 0.14 * s, bz)
        barrel.castShadow = true
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.112 * s, 0.112 * s, 0.03, 8), hoop)
        band.position.set(bx, 0.18 * s, bz)
        g.add(barrel, band)
      }
    }
  } else if (theme === 'lava') {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), makeMat(0x2a2125, 0.72))
    rock.position.y = 0.13
    rock.scale.set(1.25, 0.85, 0.95)
    rock.castShadow = true
    const ember = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.06), makeMat(0xff5a14, 0.3, 0, 0xff4508, 1.3))
    ember.position.set(0, 0.04, 0.12)
    g.add(rock, ember)
    flickerPart = ember
  } else if (theme === 'town' || theme === 'castle' || theme === 'water' || theme === 'arena') {
    if (v < 0.55) {
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), mats.woodMat)
      c1.position.set(-0.07, 0.12, -0.04)
      c1.castShadow = true
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.18, 0.19), makeMat(0x634224, 0.78))
      c2.position.set(0.13, 0.09, 0.09)
      c2.rotation.y = 0.35
      c2.castShadow = true
      g.add(c1, c2)
    } else {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.18), mats.stoneMat)
      wall.position.y = 0.13
      wall.castShadow = true
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.05, 0.21), makeMat(0xa59f94, 0.8))
      cap.position.y = 0.27
      g.add(wall, cap)
    }
  } else {
    const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), mats.stoneMat)
    r1.position.set(-0.04, 0.13, 0)
    r1.scale.set(1.28, 0.88, 0.96)
    r1.castShadow = true
    const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), makeMat(0x5c6875, 0.86))
    r2.position.set(0.15, 0.08, 0.08)
    r2.castShadow = true
    g.add(r1, r2)
    if (theme === 'snow') {
      const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 1), makeMat(0xedf6fc, 0.52))
      cap.position.set(-0.04, 0.24, 0)
      cap.scale.set(1.25, 0.35, 0.95)
      g.add(cap)
    }
  }

  return { root: g, swayPart, flickerPart }
}

// ======================== 3D 頂面高辨識度懸停金框（永遠緊貼方塊頂面！） ========================

function buildHoverReticle(capW: number): { group: THREE.Group; glowMats: THREE.MeshBasicMaterial[] } {
  const group = new THREE.Group()
  const glowMats: THREE.MeshBasicMaterial[] = []
  const half = capW * 0.49
  const barT = capW * 0.075
  const cornerLen = capW * 0.27
  const cornerH = 0.022

  // 1) 深色高對比外襯描邊底框（確保在亮沙地／雪地也無比清晰！）
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x261404, transparent: true, opacity: 0.82, depthWrite: false })
  const outer = half + barT * 0.28
  const darkEdges: [number, number, number, number][] = [
    [0, -outer, capW * 1.02, barT * 1.35],
    [0, outer, capW * 1.02, barT * 1.35],
    [-outer, 0, barT * 1.35, capW * 1.02],
    [outer, 0, barT * 1.35, capW * 1.02],
  ]
  for (const [x, z, w, d] of darkEdges) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), darkMat)
    m.rotation.x = -Math.PI / 2
    m.position.set(x, 0.002, z)
    group.add(m)
  }

  // 2) 高亮鎏金主邊框（明亮高飽和暖金 #ffea54）
  const goldMat = new THREE.MeshBasicMaterial({ color: 0xffea54, transparent: true, opacity: 0.96, depthWrite: false })
  glowMats.push(goldMat)
  const goldEdges: [number, number, number, number][] = [
    [0, -half, capW * 0.98, barT * 0.72],
    [0, half, capW * 0.98, barT * 0.72],
    [-half, 0, barT * 0.72, capW * 0.98],
    [half, 0, barT * 0.72, capW * 0.98],
  ]
  for (const [x, z, w, d] of goldEdges) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), goldMat)
    m.rotation.x = -Math.PI / 2
    m.position.set(x, 0.006, z)
    group.add(m)
  }

  // 3) 四角立體凸起 L 形亮金轉角括號（從任何 3D 角度俯視／側視都一眼鎖定方塊頂部！）
  const cornerMat = new THREE.MeshBasicMaterial({ color: 0xfff6a8 })
  glowMats.push(cornerMat)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const legX = new THREE.Mesh(new THREE.BoxGeometry(cornerLen, cornerH, barT * 0.9), cornerMat)
    legX.position.set(sx * (half - cornerLen / 2 + barT * 0.35), cornerH / 2 + 0.004, sz * (half + barT * 0.1))
    const legZ = new THREE.Mesh(new THREE.BoxGeometry(barT * 0.9, cornerH, cornerLen), cornerMat)
    legZ.position.set(sx * (half + barT * 0.1), cornerH / 2 + 0.004, sz * (half - cornerLen / 2 + barT * 0.35))
    group.add(legX, legZ)
  }

  // 4) 頂面柔亮金膜
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xffe86b, transparent: true, opacity: 0.16, depthWrite: false })
  glowMats.push(fillMat)
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(capW * 0.92, capW * 0.92), fillMat)
  fill.rotation.x = -Math.PI / 2
  fill.position.y = 0.003
  group.add(fill)

  group.visible = false
  return { group, glowMats }
}

// ======================== 高亮配色表（帶清晰邊框的高對比低突兀戰棋配色） ========================

const HIGHLIGHT_STYLE: Record<BattleHighlightKind, { color: number; opacity: number } | null> = {
  none: null,
  deploy: { color: 0x3ba8f2, opacity: 0.52 },
  'deploy-ok': { color: 0x56ccff, opacity: 0.72 },
  reachable: { color: 0x16b8dc, opacity: 0.68 },
  'hover-path': { color: 0xf6be38, opacity: 0.82 },
  provoke: { color: 0xff7330, opacity: 0.80 },
  'in-range': { color: 0xf05c50, opacity: 0.44 },
  'cast-ok': { color: 0x38ceff, opacity: 0.72 },
  'cast-tp': { color: 0xb875ff, opacity: 0.76 },
  aoe: { color: 0xff522e, opacity: 0.82 },
  target: { color: 0xff3b30, opacity: 0.84 },
  active: { color: 0xffd75e, opacity: 0.68 },
}

let sharedHlTileTex: THREE.CanvasTexture | null = null
/** 生成共享戰棋高亮格貼圖：中心柔和半透（保留草地／石板紋理）＋四周銳利邊框＋四角微強調折角 */
function getHighlightTileTexture(): THREE.CanvasTexture {
  if (sharedHlTileTex) return sharedHlTileTex
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, size, size)
  // 中心半透柔和填充（不蓋死地形細節）
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)'
  ctx.fillRect(6, 6, size - 12, size - 12)
  // 細微內漸層增加邊界清晰度
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)'
  ctx.lineWidth = 6
  ctx.strokeRect(5, 5, size - 10, size - 10)
  // 四角 L 形加厚折角（讓每個可走格一眼分明）
  ctx.fillStyle = 'rgba(255, 255, 255, 1)'
  const cLen = 22
  const cThick = 8
  // 左上
  ctx.fillRect(2, 2, cLen, cThick)
  ctx.fillRect(2, 2, cThick, cLen)
  // 右上
  ctx.fillRect(size - cLen - 2, 2, cLen, cThick)
  ctx.fillRect(size - cThick - 2, 2, cThick, cLen)
  // 左下
  ctx.fillRect(2, size - cThick - 2, cLen, cThick)
  ctx.fillRect(2, size - cLen - 2, cThick, cLen)
  // 右下
  ctx.fillRect(size - cLen - 2, size - cThick - 2, cLen, cThick)
  ctx.fillRect(size - cThick - 2, size - cLen - 2, cThick, cLen)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  sharedHlTileTex = tex
  return tex
}

/** 依樓梯／斜坡的高處朝向換算 Y 軸旋轉弧度（建模基準為高處朝向 +X 東方） */
function rampYawFor(dir: Facing | null): number {
  if (dir === 'N') return Math.PI / 2
  if (dir === 'W') return Math.PI
  if (dir === 'S') return -Math.PI / 2
  return 0
}

/** 構造真・3D 5 級實體石階（從 lowH 無縫逐級升至 highH，附雙側矮石護欄與踏面高光！） */
function buildStairsGroup(
  theme: BattleTheme,
  capW: number,
  lowH: number,
  highH: number,
  mats: ThemeMaterialSet,
): THREE.Group {
  const g = new THREE.Group()
  const steps = 5
  const rise = Math.max(0.08, highH - lowH)
  const stepD = capW / steps
  const treadW = capW * 0.86
  const isWarm = theme === 'desert' || theme === 'arena' || theme === 'town' || theme === 'indoor'
  const treadColor = theme === 'lava' ? 0x6b4b3e : theme === 'snow' ? 0xdbe6f0 : isWarm ? 0xd8c39b : 0xb8b2a2
  const riserColor = theme === 'lava' ? 0x3b2620 : theme === 'snow' ? 0x8ea4b8 : isWarm ? 0x8f754d : 0x6c665a
  const curbColor = theme === 'lava' ? 0x4f352c : isWarm ? 0x9c8056 : 0x7a7467
  const treadMat = makeMat(treadColor, 0.72, 0.06)
  const riserMat = makeMat(riserColor, 0.86, 0.04)
  const curbMat = makeMat(curbColor, 0.78, 0.06)

  for (let i = 0; i < steps; i++) {
    const h = lowH + ((i + 1) / steps) * rise
    const cx = -capW / 2 + (i + 0.5) * stepD
    // 實心踢面柱體（直抵書頁，絕無懸空漏光）
    const body = new THREE.Mesh(new THREE.BoxGeometry(stepD * 1.03, Math.max(0.02, h - 0.018), treadW), riserMat)
    body.position.set(cx, Math.max(0.01, (h - 0.018) / 2), 0)
    body.castShadow = true
    body.receiveShadow = true
    g.add(body)
    // 亮色石板踏面（微凸出形成清晰的階梯明暗條紋！）
    const tread = new THREE.Mesh(new THREE.BoxGeometry(stepD * 1.06, 0.022, treadW * 1.02), treadMat)
    tread.position.set(cx, h - 0.011, 0)
    tread.castShadow = true
    tread.receiveShadow = true
    g.add(tread)
  }

  // 兩側貼合階梯傾角的無縫矮石護邊扶手（明確區分樓梯入口與兩側懸崖邊界！）
  const railW = capW * 0.082
  const half = capW * 0.495
  const slopeLen = Math.hypot(capW * 0.96, rise)
  const slopeAng = Math.atan2(rise, capW * 0.96)
  for (const side of [-1, 1]) {
    const zPos = side * (treadW / 2 + railW * 0.44)
    const z0 = zPos - railW / 2
    const z1 = zPos + railW / 2
    const wLow = lowH + 0.025
    const wHigh = highH + 0.025
    const railPos = new Float32Array([
      // 外側面
      -half, 0, z1,   half, 0, z1,   half, wHigh, z1,
      -half, 0, z1,   half, wHigh, z1, -half, wLow, z1,
      // 內側面
      -half, 0, z0,  -half, wLow, z0,  half, wHigh, z0,
      -half, 0, z0,   half, wHigh, z0, half, 0, z0,
      // 頂斜面
      -half, wLow, z0, -half, wLow, z1, half, wHigh, z1,
      -half, wLow, z0,  half, wHigh, z1, half, wHigh, z0,
    ])
    const railGeo = new THREE.BufferGeometry()
    railGeo.setAttribute('position', new THREE.BufferAttribute(railPos, 3))
    railGeo.computeVertexNormals()
    const wall = new THREE.Mesh(railGeo, mats.stoneMat)
    wall.castShadow = true
    wall.receiveShadow = true
    g.add(wall)
    // 頂部斜向亮色石壓條
    const handrail = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.024, railW * 1.18), curbMat)
    handrail.position.set(0, (wLow + wHigh) * 0.5 + 0.008, zPos)
    handrail.rotation.z = slopeAng
    handrail.castShadow = true
    g.add(handrail)
  }
  return g
}

/** 構造真・3D 實心楔形斜坡（含防滑橫木／岩紋踏條與雙側木石護邊，從 lowH 平滑斜升至 highH！） */
function buildRampGroup(
  theme: BattleTheme,
  capW: number,
  lowH: number,
  highH: number,
  mats: ThemeMaterialSet,
): THREE.Group {
  const g = new THREE.Group()
  const rise = Math.max(0.08, highH - lowH)
  const half = capW * 0.495
  const rampW = capW * 0.92
  const halfZ = rampW / 2

  // 1) 實心斜坡楔塊（自訂 6 頂點三稜柱 + 下底座，從 y = 0 實心落地，絕無漏縫）
  const positions = new Float32Array([
    // 頂部斜面（兩三角形，朝上法線）
    -half, lowH, -halfZ,  -half, lowH, halfZ,   half, highH, halfZ,
    -half, lowH, -halfZ,   half, highH, halfZ,  half, highH, -halfZ,
    // 北側立面 (-Z)
    -half, 0, -halfZ,  -half, lowH, -halfZ,  half, highH, -halfZ,
    -half, 0, -halfZ,   half, highH, -halfZ, half, 0, -halfZ,
    // 南側立面 (+Z)
    -half, 0, halfZ,   half, 0, halfZ,   half, highH, halfZ,
    -half, 0, halfZ,   half, highH, halfZ, -half, lowH, halfZ,
    // 東側高端立面 (+X)
    half, 0, -halfZ,  half, highH, -halfZ, half, highH, halfZ,
    half, 0, -halfZ,  half, highH, halfZ,  half, 0, halfZ,
    // 西側低端立面 (-X)
    -half, 0, halfZ,  -half, lowH, halfZ, -half, lowH, -halfZ,
    -half, 0, halfZ,  -half, lowH, -halfZ, -half, 0, -halfZ,
  ])
  const wedgeGeo = new THREE.BufferGeometry()
  wedgeGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  wedgeGeo.computeVertexNormals()

  const slopeCol = theme === 'forest' || theme === 'swamp' ? 0x8f7349
    : theme === 'snow' ? 0xcad9e6
      : theme === 'lava' ? 0x5c3c30
        : theme === 'desert' ? 0xcfa56c
          : 0xb0966c
  const wedgeMat = makeMat(slopeCol, 0.84, 0.04)
  const wedge = new THREE.Mesh(wedgeGeo, wedgeMat)
  wedge.castShadow = true
  wedge.receiveShadow = true
  g.add(wedge)

  // 2) 斜面上嵌入 4 道高對比防滑橫木／石條，讓人一眼看清坡道走向！
  const slopeAng = Math.atan2(rise, capW * 0.98)
  const barMat = theme === 'snow' || theme === 'dungeon' || theme === 'castle' ? mats.stoneMat : mats.woodMat
  for (let i = 0; i < 4; i++) {
    const f = (i + 0.5) / 4
    const bx = -half + f * (half * 2)
    const by = lowH + f * rise
    const bar = new THREE.Mesh(new THREE.BoxGeometry(capW * 0.075, 0.016, rampW * 0.86), barMat)
    bar.position.set(bx, by + 0.004, 0)
    bar.rotation.z = slopeAng
    bar.castShadow = true
    bar.receiveShadow = true
    g.add(bar)
  }

  // 3) 兩側護邊圓木／石緣
  const edgeLen = Math.hypot(capW * 0.96, rise)
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(edgeLen, 0.032, capW * 0.065), mats.woodMat)
    edge.position.set(0, lowH + rise * 0.5 + 0.014, side * (halfZ - capW * 0.02))
    edge.rotation.z = slopeAng
    edge.castShadow = true
    g.add(edge)
  }
  return g
}

/** 為高地／平地俯瞰低地的臨空懸崖邊緣添加精緻微縮石檐壓條（強化低地／平地／高地三層輪廓，不擋樓梯入口！） */
function buildCliffRimGroup(
  spec: BattleTileSpec,
  specs: BattleTileSpec[],
  width: number,
  height: number,
  capW: number,
  mats: ThemeMaterialSet,
): THREE.Group | null {
  if (spec.isVoid || spec.tile === 'stairs' || spec.tile === 'ramp') return null
  const g = new THREE.Group()
  let count = 0
  const half = capW * 0.48
  const barT = capW * 0.08
  const barH = 0.028
  const dirs: [number, number, number, number, boolean][] = [
    [0, -1, 0, -half + barT * 0.4, true],
    [0, 1, 0, half - barT * 0.4, true],
    [-1, 0, -half + barT * 0.4, 0, false],
    [1, 0, half - barT * 0.4, 0, false],
  ]
  const trimMat = makeMat(0xc8b288, 0.72, 0.08)
  for (const [dx, dy, ox, oz, horiz] of dirs) {
    const nx = spec.x + dx
    const ny = spec.y + dy
    const nb = nx >= 0 && ny >= 0 && nx < width && ny < height ? specs[ny * width + nx] : undefined
    // 若鄰格是連通此高臺的樓梯／斜坡，則該側保持敞開不放檐邊！
    if (nb && (nb.tile === 'stairs' || nb.tile === 'ramp') && Math.abs(nb.elevation - (spec.elevation - 0.5)) < 0.1) continue
    // 高地(+1)臨空外緣或任一俯瞰更低一層（高地→平地/低地、平地→低地）皆加壓條
    const isDrop = (!nb || nb.isVoid) ? spec.elevation >= 0.75 : nb.elevation < spec.elevation - 0.55
    if (!isDrop) continue
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(horiz ? capW * 0.96 : barT, barH, horiz ? barT : capW * 0.96),
      spec.elevation >= 0.75 ? trimMat : mats.stoneMat,
    )
    mesh.position.set(ox, barH * 0.42, oz)
    mesh.castShadow = true
    g.add(mesh)
    count++
  }
  return count > 0 ? g : null
}

// ======================== BattleDiorama3D 主引擎 ========================

interface TileVisual {
  spec: BattleTileSpec
  bodyMesh?: THREE.Mesh
  capMesh?: THREE.Mesh
  slopeGroup?: THREE.Group
  cliffRim?: THREE.Group
  diffMesh?: THREE.Mesh
  diffRim?: THREE.Group
  hlMesh: THREE.Mesh
  hlMat: THREE.MeshBasicMaterial
  currentTopY: number
}

export class BattleDiorama3D {
  readonly root = new THREE.Group()
  private config: BattleDioramaConfig | null = null
  private specs: BattleTileSpec[] = []
  private visuals: (TileVisual | null)[] = []
  private props: AnimatedProp[] = []
  private frameGroup: THREE.Group | null = null
  private themeMats: ThemeMaterialSet | null = null
  private sharedGeos: THREE.BufferGeometry[] = []
  private hoverReticle: { group: THREE.Group; glowMats: THREE.MeshBasicMaterial[] } | null = null
  private hoveredCoord: { x: number; y: number } | null = null
  private pathGroup: THREE.Group | null = null
  private pathCells: BattlePathNode[] = []
  private pathDanger = false
  private lastProgress = 0
  private readonly maxAnisotropy: number

  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy
    this.root.name = 'BattleDiorama3D'
    this.root.visible = false
  }

  getConfig(): BattleDioramaConfig | null {
    return this.config
  }

  getMaxTileHeight(): number {
    if (this.specs.length === 0) return 0.38
    let m = 0.28
    for (const s of this.specs) if (s.targetHeight > m) m = s.targetHeight
    return m
  }

  syncGrid(cfg: BattleDioramaConfig | null) {
    if (!cfg) {
      this.clear()
      return
    }
    const prev = this.config
    if (
      prev
      && prev.id === cfg.id
      && prev.theme === cfg.theme
      && prev.width === cfg.width
      && prev.height === cfg.height
      && prev.cellPx === cfg.cellPx
      && prev.tiles.length === cfg.tiles.length
      && prev.tiles.every((t, i) => t === cfg.tiles[i])
      && (prev.elevations?.length ?? 0) === (cfg.elevations?.length ?? 0)
      && (prev.elevations ?? []).every((e, i) => e === cfg.elevations?.[i])
    ) {
      return
    }

    this.clear()
    const safeTheme = normalizeBattleTheme(cfg.theme)
    const nextCfg: BattleDioramaConfig = {
      ...cfg,
      theme: safeTheme,
      tiles: [...cfg.tiles],
      elevations: cfg.elevations ? [...cfg.elevations] : undefined,
      rampDirs: cfg.rampDirs ? [...cfg.rampDirs] : undefined,
    }
    const nextSpecs = computeBattleTileSpecs(nextCfg)
    const nextMats = createThemeMaterialSet(safeTheme, this.maxAnisotropy)
    this.config = nextCfg
    this.specs = nextSpecs
    this.themeMats = nextMats

    const tileSpan = cfg.cellPx * SURFACE_SCALE
    const blockW = tileSpan * 0.96
    const capW = tileSpan * 0.99
    const hasVoid = this.specs.some((s) => s.isVoid)

    const bodyGeo = new THREE.BoxGeometry(blockW, 1, blockW)
    const capGeo = new THREE.BoxGeometry(capW, CAP_THICKNESS, capW)
    const diffGeo = new THREE.PlaneGeometry(capW * 0.92, capW * 0.92)
    diffGeo.rotateX(-Math.PI / 2)
    const hlGeo = new THREE.PlaneGeometry(capW * 0.93, capW * 0.93)
    hlGeo.rotateX(-Math.PI / 2)
    this.sharedGeos.push(bodyGeo, capGeo, diffGeo, hlGeo)

    // 預先組裝 5 種頂面 × 2 種側面的材質陣列（每格獨立隨機分配，徹底告別單調重複）
    const bodyMatPairs = this.themeMats.bodySideMats.map((sideM) => [
      sideM, sideM, this.themeMats!.topMats[0]!, this.themeMats!.bottomMat, sideM, sideM,
    ])
    const capMatGrid = this.themeMats.topMats.map((topM) =>
      this.themeMats!.capSideMats.map((capSide) => [
        capSide, capSide, topM, this.themeMats!.bottomMat, capSide, capSide,
      ]),
    )

    // 1) 若為傳統全實心矩形盤，保留沙盤木質壓邊外框；若為不規則非長方形地形，直接讓立體石臺從羊皮紙書頁拔地而起，輪廓一覽無遺！
    if (!hasVoid) {
      const totalW = (cfg.width * cfg.cellPx + (cfg.width - 1) + 8) * SURFACE_SCALE
      const totalD = (cfg.height * cfg.cellPx + (cfg.height - 1) + 8) * SURFACE_SCALE
      const frame = new THREE.Group()
      const rimMat = new THREE.MeshStandardMaterial({ color: 0x3b2414, roughness: 0.56, metalness: 0.14 })
      const rimT = 0.08
      const rimH = 0.055
      const north = new THREE.Mesh(new THREE.BoxGeometry(totalW + rimT * 2, rimH, rimT), rimMat)
      north.position.set(0, OPEN_SURFACE_Y + rimH / 2, -(totalD + rimT) / 2)
      const south = north.clone()
      south.position.z = (totalD + rimT) / 2
      const west = new THREE.Mesh(new THREE.BoxGeometry(rimT, rimH, totalD), rimMat)
      west.position.set(-(totalW + rimT) / 2, OPEN_SURFACE_Y + rimH / 2, 0)
      const east = west.clone()
      east.position.x = (totalW + rimT) / 2
      const bed = new THREE.Mesh(
        new THREE.PlaneGeometry(totalW, totalD),
        new THREE.MeshStandardMaterial({ color: 0x261a11, roughness: 0.92 }),
      )
      bed.rotation.x = -Math.PI / 2
      bed.position.y = OPEN_SURFACE_Y + 0.002
      frame.add(north, south, west, east, bed)
      this.root.add(frame)
      this.frameGroup = frame
    }

    // 2) 建立差異化立體方塊、多層高臺懸崖檐邊、真 3D 石階樓梯與實心楔形斜坡！
    for (const spec of this.specs) {
      if (spec.isVoid) {
        this.visuals.push(null)
        continue
      }

      const hlMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: getHighlightTileTexture(),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
      const hlMesh = new THREE.Mesh(hlGeo, hlMat)
      hlMesh.position.set(spec.localX, OPEN_SURFACE_Y + 0.02, spec.localZ)
      hlMesh.visible = false
      this.root.add(hlMesh)

      if (spec.tile === 'stairs' || spec.tile === 'ramp') {
        const slopeGroup = spec.tile === 'stairs'
          ? buildStairsGroup(cfg.theme, capW, spec.lowHeight, spec.highHeight, this.themeMats)
          : buildRampGroup(cfg.theme, capW, spec.lowHeight, spec.highHeight, this.themeMats)
        slopeGroup.position.set(spec.localX, OPEN_SURFACE_Y, spec.localZ)
        slopeGroup.rotation.y = rampYawFor(spec.rampDir)
        slopeGroup.scale.y = 0.01
        slopeGroup.visible = false
        this.root.add(slopeGroup)

        // 高亮薄膜隨斜坡同步傾斜貼合
        const slopeAng = Math.atan2(spec.highHeight - spec.lowHeight, capW)
        hlMesh.rotation.order = 'YXZ'
        hlMesh.rotation.y = rampYawFor(spec.rampDir)
        hlMesh.rotation.z = slopeAng

        this.visuals.push({ spec, slopeGroup, hlMesh, hlMat, currentTopY: 0 })
        continue
      }

      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatPairs[spec.sideVariant]!)
      bodyMesh.position.set(spec.localX, OPEN_SURFACE_Y, spec.localZ)
      bodyMesh.castShadow = true
      bodyMesh.receiveShadow = true
      this.root.add(bodyMesh)

      const capMesh = new THREE.Mesh(capGeo, capMatGrid[spec.tileVariant]![spec.sideVariant]!)
      capMesh.position.set(spec.localX, OPEN_SURFACE_Y, spec.localZ)
      capMesh.rotation.y = (spec.tileQuarterRot * Math.PI) / 2
      capMesh.castShadow = true
      capMesh.receiveShadow = true
      this.root.add(capMesh)

      const cliffRim = buildCliffRimGroup(spec, this.specs, cfg.width, cfg.height, capW, this.themeMats) ?? undefined
      if (cliffRim) {
        cliffRim.position.set(spec.localX, OPEN_SURFACE_Y, spec.localZ)
        cliffRim.visible = false
        this.root.add(cliffRim)
      }

      let diffMesh: THREE.Mesh | undefined
      let diffRim: THREE.Group | undefined
      if (spec.tile === 'difficult') {
        diffMesh = new THREE.Mesh(diffGeo, this.themeMats.diffMat)
        diffMesh.position.set(spec.localX, OPEN_SURFACE_Y + 0.05, spec.localZ)
        diffMesh.receiveShadow = true
        this.root.add(diffMesh)

        diffRim = buildDifficultRimDecor(cfg.theme, spec, this.themeMats)
        diffRim.position.set(spec.localX, OPEN_SURFACE_Y + 0.05, spec.localZ)
        diffRim.visible = false
        this.root.add(diffRim)
      }

      this.visuals.push({
        spec, bodyMesh, capMesh, cliffRim, diffMesh, diffRim, hlMesh, hlMat, currentTopY: 0,
      })

      if (spec.tile === 'obstacle' || spec.tile === 'cover') {
        const built = spec.tile === 'obstacle'
          ? buildObstacleProp(cfg.theme, spec, this.themeMats)
          : buildCoverProp(cfg.theme, spec, this.themeMats)
        built.root.position.set(spec.localX, OPEN_SURFACE_Y, spec.localZ)
        built.root.rotation.y = spec.rotY
        built.root.scale.setScalar(0.001)
        built.root.visible = false
        this.root.add(built.root)
        this.props.push({
          root: built.root,
          spec,
          swayPart: built.swayPart,
          flickerPart: built.flickerPart,
          phase: spec.variant * Math.PI * 2,
        })
      } else if (spec.tile === 'ground') {
        const scatter = buildGroundScatter(cfg.theme, spec, this.themeMats)
        if (scatter) {
          scatter.position.set(spec.localX, OPEN_SURFACE_Y, spec.localZ)
          scatter.scale.setScalar(0.001)
          scatter.visible = false
          this.root.add(scatter)
          this.props.push({
            root: scatter,
            spec,
            phase: spec.variant * Math.PI * 2,
            isScatter: true,
          })
        }
      }
    }

    // 3) 頂面發光立體懸停金框（永遠貼合方塊頂部，絕不飄在底部！）
    this.hoverReticle = buildHoverReticle(capW)
    this.root.add(this.hoverReticle.group)

    // 4) 3D 起伏移動預覽路徑容器
    this.pathGroup = new THREE.Group()
    this.root.add(this.pathGroup)

    this.update(this.lastProgress, 0)
  }

  setHighlights(items: BattleTileHighlight[]) {
    if (!this.config) return
    const { width, height } = this.config
    this.hoveredCoord = null
    for (const v of this.visuals) {
      if (!v) continue
      v.hlMesh.visible = false
      v.hlMat.opacity = 0
    }
    for (const item of items) {
      if (item.x < 0 || item.y < 0 || item.x >= width || item.y >= height) continue
      const vis = this.visuals[item.y * width + item.x]
      if (!vis) continue
      if (item.hovered) this.hoveredCoord = { x: item.x, y: item.y }
      const st = HIGHLIGHT_STYLE[item.kind]
      if (st) {
        vis.hlMat.color.setHex(st.color)
        vis.hlMat.opacity = item.hovered ? Math.min(0.95, st.opacity + 0.16) : st.opacity
        vis.hlMesh.visible = true
      }
    }
    this.updateHoverReticle(0)
  }

  /** 在 3D 方塊頂面上渲染跟隨地形高低起伏的發光移動預覽路徑＋節點珠＋終點光環 */
  setMovePath(cells: BattlePathNode[], danger = false) {
    this.pathCells = cells
    this.pathDanger = danger
    this.rebuildPathMeshes()
  }

  private rebuildPathMeshes() {
    if (!this.pathGroup) return
    this.pathGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
    this.pathGroup.clear()
    if (!this.config || this.pathCells.length < 2 || this.lastProgress < 0.9) return

    const { width } = this.config
    const rimCol = this.pathDanger ? 0x5a1409 : 0x0a2e3e
    const mainCol = this.pathDanger ? 0xff6b35 : 0x24e5ff
    const coreCol = this.pathDanger ? 0xffe49e : 0xf0fdff
    const pts: THREE.Vector3[] = []

    for (const cell of this.pathCells) {
      const spec = this.specs[cell.y * width + cell.x]
      if (!spec) continue
      const y = OPEN_SURFACE_Y + tileHeightAtProgress(spec, this.lastProgress) + (spec.tile === 'difficult' ? 0.052 : 0.038)
      pts.push(new THREE.Vector3(spec.localX, y, spec.localZ))
    }
    if (pts.length < 2) return

    // 分段折線加插值中點，讓路徑沿著高低台階流暢翻越方塊頂部
    const curvePts: THREE.Vector3[] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!
      const b = pts[i + 1]!
      curvePts.push(a)
      const mid = new THREE.Vector3().lerpVectors(a, b, 0.5)
      mid.y = Math.max(a.y, b.y) + 0.036
      curvePts.push(mid)
    }
    curvePts.push(pts[pts.length - 1]!)

    const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.25)
    const segs = Math.max(18, pts.length * 10)
    // 外層深色暗影描邊管線（讓亮青／暖橙路徑在草地、沙地、石板與雪地上都清晰不融背景）
    const rimTube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segs, 0.044, 8, false),
      new THREE.MeshBasicMaterial({ color: rimCol, transparent: true, opacity: 0.78 }),
    )
    rimTube.position.y = -0.008
    const mainTube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segs, 0.028, 8, false),
      new THREE.MeshBasicMaterial({ color: mainCol, transparent: true, opacity: 0.96 }),
    )
    this.pathGroup.add(rimTube, mainTube)

    // 中途踏步光珠（深色托底外圈＋明亮核心珠）
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i]!
      const rimDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.056, 10, 10),
        new THREE.MeshBasicMaterial({ color: rimCol, transparent: true, opacity: 0.85 }),
      )
      rimDot.position.set(p.x, p.y - 0.006, p.z)
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 10, 10),
        new THREE.MeshBasicMaterial({ color: coreCol }),
      )
      dot.position.copy(p)
      this.pathGroup.add(rimDot, dot)
    }

    // 終點三層高對比落點光環（深色底圈＋琉璃青／暖橙主環＋中心亮點）
    const end = pts[pts.length - 1]!
    const rimRing = new THREE.Mesh(
      new THREE.RingGeometry(0.105, 0.205, 28),
      new THREE.MeshBasicMaterial({ color: rimCol, side: THREE.DoubleSide, transparent: true, opacity: 0.82, depthWrite: false }),
    )
    rimRing.rotation.x = -Math.PI / 2
    rimRing.position.set(end.x, end.y - 0.018, end.z)
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.185, 28),
      new THREE.MeshBasicMaterial({ color: mainCol, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false }),
    )
    outerRing.rotation.x = -Math.PI / 2
    outerRing.position.set(end.x, end.y - 0.013, end.z)
    const innerRing = new THREE.Mesh(
      new THREE.CircleGeometry(0.068, 20),
      new THREE.MeshBasicMaterial({ color: coreCol, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false }),
    )
    innerRing.rotation.x = -Math.PI / 2
    innerRing.position.set(end.x, end.y - 0.01, end.z)
    this.pathGroup.add(rimRing, outerRing, innerRing)
  }

  private updateHoverReticle(elapsedTime: number) {
    if (!this.hoverReticle || !this.config) return
    if (!this.hoveredCoord || this.lastProgress < 0.88) {
      this.hoverReticle.group.visible = false
      return
    }
    const idx = this.hoveredCoord.y * this.config.width + this.hoveredCoord.x
    const vis = this.visuals[idx]
    if (!vis) {
      this.hoverReticle.group.visible = false
      return
    }
    const topY = tileHeightAtProgress(vis.spec, this.lastProgress)
    const extra = vis.diffMesh ? 0.026 : 0.01
    this.hoverReticle.group.visible = true
    this.hoverReticle.group.position.set(vis.spec.localX, OPEN_SURFACE_Y + topY + extra, vis.spec.localZ)
    const pulse = 0.88 + Math.sin(elapsedTime * 5.2) * 0.12
    const [goldMat, , fillMat] = this.hoverReticle.glowMats
    if (goldMat) goldMat.opacity = pulse
    if (fillMat) fillMat.opacity = 0.13 + Math.sin(elapsedTime * 5.2) * 0.05
  }

  /**
   * 依據 1600×1000 棋盤上的 CSS 座標（支援移動中小數座標與樓梯／斜坡平滑爬升插值）查詢實時 3D 方塊頂面高度（相對 OPEN_SURFACE_Y）。
   */
  getSurfaceHeightAtCss(cssX: number, cssY: number, progress: number): number {
    if (!this.config || this.specs.length === 0) return 0
    const { width, height, cellPx } = this.config
    const boardW = width * cellPx + (width - 1) + 8
    const boardH = height * cellPx + (height - 1) + 8
    const gx = (cssX - ((1600 - boardW) / 2 + 4) - cellPx / 2) / (cellPx + 1)
    const gy = (cssY - ((1000 - boardH) / 2 + 4) - cellPx / 2) / (cellPx + 1)

    const cx = THREE.MathUtils.clamp(Math.round(gx), 0, width - 1)
    const cy = THREE.MathUtils.clamp(Math.round(gy), 0, height - 1)
    const centerSpec = this.specs[cy * width + cx]
    if (centerSpec && !centerSpec.isVoid) {
      const centerTop = tileHeightAtProgress(centerSpec, progress)
      if ((centerSpec.tile === 'stairs' || centerSpec.tile === 'ramp') && centerSpec.rampDir && centerSpec.targetHeight > 0.001) {
        const localDx = THREE.MathUtils.clamp(gx - cx, -0.5, 0.5)
        const localDy = THREE.MathUtils.clamp(gy - cy, -0.5, 0.5)
        const along = centerSpec.rampDir === 'E' ? localDx
          : centerSpec.rampDir === 'W' ? -localDx
            : centerSpec.rampDir === 'S' ? localDy
              : -localDy
        const ratio = centerTop / centerSpec.targetHeight
        const slopeY = THREE.MathUtils.lerp(centerSpec.lowHeight, centerSpec.highHeight, along + 0.5)
        return slopeY * ratio
      }
      return centerTop
    }

    const x0 = THREE.MathUtils.clamp(Math.floor(gx), 0, width - 1)
    const x1 = THREE.MathUtils.clamp(x0 + 1, 0, width - 1)
    const y0 = THREE.MathUtils.clamp(Math.floor(gy), 0, height - 1)
    const y1 = THREE.MathUtils.clamp(y0 + 1, 0, height - 1)
    const fx = THREE.MathUtils.clamp(gx - x0, 0, 1)
    const fy = THREE.MathUtils.clamp(gy - y0, 0, 1)

    const h00 = tileHeightAtProgress(this.specs[y0 * width + x0]!, progress)
    const h10 = tileHeightAtProgress(this.specs[y0 * width + x1]!, progress)
    const h01 = tileHeightAtProgress(this.specs[y1 * width + x0]!, progress)
    const h11 = tileHeightAtProgress(this.specs[y1 * width + x1]!, progress)

    const top = h00 + (h10 - h00) * fx
    const bot = h01 + (h11 - h01) * fx
    return top + (bot - top) * fy
  }

  update(progress: number, elapsedTime: number) {
    const crossedReady = this.lastProgress < 0.9 && progress >= 0.9
    this.lastProgress = progress
    const show = !!this.config && progress > 0.42
    this.root.visible = show
    if (!show) return

    if (this.frameGroup) {
      const fScale = smoothstep(0.42, 0.62, progress)
      this.frameGroup.visible = fScale > 0.01
      this.frameGroup.scale.set(1, Math.max(0.02, fScale), 1)
    }

    for (const vis of this.visuals) {
      if (!vis) continue
      const topH = tileHeightAtProgress(vis.spec, progress)
      vis.currentTopY = topH
      const visOn = topH > 0.008

      if (vis.slopeGroup) {
        vis.slopeGroup.visible = visOn
        if (!visOn) continue
        const ratio = vis.spec.targetHeight > 0.001 ? topH / vis.spec.targetHeight : 1
        vis.slopeGroup.scale.y = Math.max(0.02, ratio)
        vis.hlMesh.position.y = OPEN_SURFACE_Y + topH + 0.024
        continue
      }

      if (vis.bodyMesh) vis.bodyMesh.visible = visOn
      if (vis.capMesh) vis.capMesh.visible = visOn
      if (vis.cliffRim) vis.cliffRim.visible = visOn && progress > 0.62
      if (!visOn) continue

      const bodyH = Math.max(0.01, topH - CAP_THICKNESS * 0.72)
      if (vis.bodyMesh) {
        vis.bodyMesh.scale.y = bodyH
        vis.bodyMesh.position.y = OPEN_SURFACE_Y + bodyH / 2
      }

      const capScaleY = Math.min(1, topH / CAP_THICKNESS)
      if (vis.capMesh) {
        vis.capMesh.scale.y = Math.max(0.08, capScaleY)
        vis.capMesh.position.y = OPEN_SURFACE_Y + topH - (CAP_THICKNESS * capScaleY) / 2
      }
      if (vis.cliffRim) {
        vis.cliffRim.position.y = OPEN_SURFACE_Y + topH - 0.002
      }

      if (vis.diffMesh) {
        const wave = Math.sin(elapsedTime * 2.2 + vis.spec.x * 0.9 + vis.spec.y * 1.1) * 0.006
        vis.diffMesh.visible = progress > 0.64
        vis.diffMesh.position.y = OPEN_SURFACE_Y + topH + 0.018 + wave
      }
      if (vis.diffRim) {
        const rimT = smoothstep(0.68, 0.92, progress)
        vis.diffRim.visible = rimT > 0.02
        vis.diffRim.position.y = OPEN_SURFACE_Y + topH - 0.004
        vis.diffRim.scale.setScalar(Math.max(0.02, rimT))
      }

      vis.hlMesh.position.y = OPEN_SURFACE_Y + topH + (vis.diffMesh ? 0.025 : 0.006)
    }

    for (const p of this.props) {
      const topH = tileHeightAtProgress(p.spec, progress)
      const propStart = (p.isScatter ? 0.7 : 0.65) + p.spec.waveDelay * 0.62
      const propEnd = Math.min(0.99, propStart + 0.22)
      const t = THREE.MathUtils.clamp((progress - propStart) / Math.max(1e-4, propEnd - propStart), 0, 1)
      if (t <= 0.005) {
        p.root.visible = false
        continue
      }
      p.root.visible = true
      const popY = p.isScatter ? smoothstep(0, 1, t) : easeOutBack(t, 1.45)
      const popXZ = smoothstep(0, 0.65, t)
      p.root.position.y = OPEN_SURFACE_Y + topH - 0.003
      p.root.scale.set(Math.max(0.02, popXZ), Math.max(0.02, popY), Math.max(0.02, popXZ))

      if (p.swayPart && t >= 0.95) {
        p.swayPart.rotation.z = Math.sin(elapsedTime * 1.5 + p.phase) * 0.032
        p.swayPart.rotation.x = Math.cos(elapsedTime * 1.15 + p.phase) * 0.022
      }
      if (p.flickerPart && t >= 0.95) {
        const pulse = 0.9 + Math.sin(elapsedTime * 6.5 + p.phase) * 0.14
        p.flickerPart.scale.set(pulse, 0.88 + Math.cos(elapsedTime * 8.2 + p.phase) * 0.18, pulse)
      }
    }

    this.updateHoverReticle(elapsedTime)
    if (crossedReady && this.pathCells.length >= 2) {
      this.rebuildPathMeshes()
    }
  }

  clear() {
    const sharedMatSet = new Set<THREE.Material>()
    if (this.themeMats) {
      for (const m of this.themeMats.topMats) sharedMatSet.add(m)
      for (const m of this.themeMats.capSideMats) sharedMatSet.add(m)
      for (const m of this.themeMats.bodySideMats) sharedMatSet.add(m)
      sharedMatSet.add(this.themeMats.bottomMat)
      sharedMatSet.add(this.themeMats.diffMat)
      sharedMatSet.add(this.themeMats.barkMat)
      sharedMatSet.add(this.themeMats.stoneMat)
      sharedMatSet.add(this.themeMats.sandstoneMat)
      sharedMatSet.add(this.themeMats.woodMat)
    }

    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (!this.sharedGeos.includes(obj.geometry)) obj.geometry.dispose()
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          if (!sharedMatSet.has(m)) m.dispose()
        }
      }
    })
    for (const g of this.sharedGeos) g.dispose()
    this.sharedGeos.length = 0
    for (const m of sharedMatSet) m.dispose()
    if (this.themeMats) {
      for (const tex of this.themeMats.textures) tex.dispose()
      this.themeMats = null
    }
    this.root.clear()
    this.visuals.length = 0
    this.props.length = 0
    this.specs.length = 0
    this.frameGroup = null
    this.hoverReticle = null
    this.hoveredCoord = null
    this.pathGroup = null
    this.pathCells = []
    this.config = null
    this.root.visible = false
  }

  dispose() {
    this.clear()
  }
}

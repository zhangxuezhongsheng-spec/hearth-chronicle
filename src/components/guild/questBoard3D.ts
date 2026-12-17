// 《爐火傳說／埃隆迪亞大陸》3D 超寫實木製冒險者公會委託公告欄 ＋ 即時 Verlet 軟體紙張物理引擎
// - PBR 寫實材質管線：即時高精程序化 Canvas 兜底 ＋ 非同步升級 public/assets/board/* 高清貼圖 ＋ 即時 3×3 Sobel normalMap 與粗糙度圖
// - 8 塊獨立橫向厚橡木拼板（真縫隙、微 Z 高低差、色溫差與鐵釘）＋ 四邊厚重木框 ＋ 原木立柱 ＋ 斜挑木瓦防雨檐 ＋ 鍛鐵包角與立體圓頭鉚釘
// - 右上角鍛鐵彎鉤懸掛 3D 玻璃提燈（雙軸阻尼單擺剛體物理 ＋ 動態搖曳暖光陰影 PointLight ＋ 浮動微塵光粒）
// - 每張委託告示為 512×660 高清手撕毛邊羊皮紙（5 色水彩浸潤 ＋ 火漆蠟印 ＋ F~S 7 階木刻怪物輪廓油墨印章 ＋ 狀態印戳 ＋ 紙張凹凸粗糙貼圖）
// - 6×8（48 頂點）Verlet 軟體布料物理：結構／剪切／抗彎彈簧 ＋ 動態穿堂風場 ＋ 背板防穿模約束 ＋ 滑鼠拂過氣流推動 ＋ 拔釘飄至鏡頭閱覽 ＋ 撕紙飛向玩家 ＋ 交付金紅火漆衝擊波光粒消散

import * as THREE from 'three'
import { disposeMaterial, disposeObject3D, disposeRenderer, disposeTexture } from '@/components/worldmap/threeDispose'
import type { GuildRank } from '@/engine/types'
import {
  MONSTER_RANK_META,
  QUEST_CATEGORY_STYLE,
  type MonsterRankMeta,
  type QuestCategoryStyle,
  type QuestRewardCategory,
} from '@/engine/questBoardMeta'

// ═══════════════════════════════════════════════════════════════════════════
//  1. 對外匯出契約（供 GuildQuestBoard3D.vue 直接調用）
// ═══════════════════════════════════════════════════════════════════════════

export interface BoardNoticeInput {
  id: string
  title: string
  rank: GuildRank
  category: QuestRewardCategory
  status: 'available' | 'accepted' | 'ready' | 'completed'
  areaLabel: string
  rewardText: string
  bonusText?: string
  deadlineText?: string
  progressText?: string
  isExam?: boolean
  isWorldBoss?: boolean
  rankTooLow?: boolean
  highlighted?: boolean // 篩選匹配與否，預設 true；false 時半暗化微縮
}

export interface QuestBoard3DCallbacks {
  onSelect: (id: string | null) => void
  onHover?: (id: string | null) => void
  onPinPull?: () => void
  onPaperRustle?: () => void
  onTear?: () => void
  onPinHammer?: () => void
}

export interface QuestBoard3DController {
  setNotices(list: BoardNoticeInput[]): void
  selectNotice(id: string | null): void
  playAcceptTear(id: string): Promise<void>
  playTurnInStamp(id: string): Promise<void>
  setLocationTitle(locName: string, factionName: string, repValue: number): void
  playIntroSweep(): void
  resetCamera(): void
  dispose(): void
}

// ═══════════════════════════════════════════════════════════════════════════
//  2. 常數、確定性偽隨機與色彩工具
// ═══════════════════════════════════════════════════════════════════════════

const BASE_URL = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'
const BOARD_ASSET_DIR = `${BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`}assets/board/`

const BOARD_SURFACE_Z = 0.0
const BOARD_INNER_W = 8.4
const BOARD_INNER_H = 4.65
const NOTICE_CANVAS_W = 512
const NOTICE_CANVAS_H = 660

const CLOTH_SEG_X = 5
const CLOTH_SEG_Y = 7
const CLOTH_COLS = CLOTH_SEG_X + 1 // 6
const CLOTH_ROWS = CLOTH_SEG_Y + 1 // 8
const CLOTH_VERTS = CLOTH_COLS * CLOTH_ROWS // 48

const FONT_HAND = "'LXGW WenKai TC', 'Noto Serif TC', 'Noto Serif SC', serif"
const FONT_SERIF = "'Noto Serif TC', 'Noto Serif SC', 'PMingLiU', serif"

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1)
  return 1 - u * u * u
}

function easeInOutQuad(t: number): number {
  const x = clamp(t, 0, 1)
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface RgbTuple {
  r: number
  g: number
  b: number
}

function parseColorToRgb(color: string, fallback: RgbTuple): RgbTuple {
  const c = color.trim()
  const hex6 = /^#([0-9a-f]{6})$/i.exec(c)
  if (hex6 && hex6[1]) {
    const h = hex6[1]
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    }
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(c)
  if (hex3 && hex3[1]) {
    const h = hex3[1]
    return {
      r: parseInt(h.charAt(0) + h.charAt(0), 16),
      g: parseInt(h.charAt(1) + h.charAt(1), 16),
      b: parseInt(h.charAt(2) + h.charAt(2), 16),
    }
  }
  const rgbm = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c)
  if (rgbm && rgbm[1] && rgbm[2] && rgbm[3]) {
    return {
      r: clamp(Number(rgbm[1]), 0, 255),
      g: clamp(Number(rgbm[2]), 0, 255),
      b: clamp(Number(rgbm[3]), 0, 255),
    }
  }
  return fallback
}

function rgba(c: RgbTuple, a: number): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`
}

function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  return {
    r: lerp(a.r, b.r, t),
    g: lerp(a.g, b.g, t),
    b: lerp(a.b, b.b, t),
  }
}

function rgbToHexNum(c: RgbTuple): number {
  return ((clamp(Math.round(c.r), 0, 255) << 16) | (clamp(Math.round(c.g), 0, 255) << 8) | clamp(Math.round(c.b), 0, 255)) >>> 0
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w * 0.5, h * 0.5)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

// ═══════════════════════════════════════════════════════════════════════════
//  3. 五色委託分類樣式 & F~S 七階怪物輪廓印章（直接銜接 questBoardMeta.ts）
// ═══════════════════════════════════════════════════════════════════════════

interface CategoryVisualTheme {
  style: QuestCategoryStyle
  washRgb: RgbTuple // 水彩浸潤中心基色（五色分明又自然融入羊皮紙纖維）
  edgeRgb: RgbTuple // 紙邊深色暈染
  inkAccent: string // 邊框與徽記主墨色
  inkDark: string // 標題與內文深墨色
  waxRgb: RgbTuple // 火漆蠟印主色
  pinKind: 'iron' | 'brass' | 'wax'
}

function resolveCategoryVisual(notice: BoardNoticeInput): CategoryVisualTheme {
  const style: QuestCategoryStyle =
    QUEST_CATEGORY_STYLE[notice.category] ?? QUEST_CATEGORY_STYLE.bounty_gold

  const paperRgb = parseColorToRgb(style.paperTint, { r: 238, g: 222, b: 188 })
  const borderRgb = parseColorToRgb(style.borderHex, { r: 112, g: 72, b: 36 })
  let waxRgb = parseColorToRgb(style.waxHex, borderRgb)

  // 在暖橙色提燈打光下仍保持藍／紅／金／綠／紫五色鮮明辨識度，同時維持自然手工水彩浸潤感
  const washRgb = mixRgb(paperRgb, borderRgb, 0.16)
  const edgeRgb = mixRgb(borderRgb, { r: 54, g: 32, b: 18 }, 0.34)

  let pinKind: 'iron' | 'brass' | 'wax' = 'iron'
  if (notice.isExam) {
    pinKind = 'wax'
    waxRgb = { r: 202, g: 142, b: 32 }
  } else if (notice.isWorldBoss) {
    pinKind = 'wax'
    waxRgb = { r: 152, g: 24, b: 48 }
  } else if (style.id === 'bounty_gold') {
    pinKind = 'brass'
  } else if (style.id === 'special_curio' || style.id === 'realm_reputation') {
    pinKind = 'wax'
  } else if (style.id === 'supply_craft') {
    pinKind = 'brass'
  } else {
    pinKind = 'iron'
  }

  return {
    style,
    washRgb,
    edgeRgb,
    inkAccent: style.borderHex,
    inkDark: style.inkHex,
    waxRgb,
    pinKind,
  }
}

function resolveRankVisual(rank: GuildRank): MonsterRankMeta {
  return MONSTER_RANK_META[rank] ?? MONSTER_RANK_META.F
}

// ═══════════════════════════════════════════════════════════════════════════
//  4. PBR 貼圖合成管線：程序化兜底 ＋ Sobel 法線圖 ＋ 粗糙度圖 ＋ 非同步升級
// ═══════════════════════════════════════════════════════════════════════════

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

interface GeneratedPbrMaps {
  normalMap: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
  bumpMap?: THREE.CanvasTexture
}

/**
 * 從任意高清圖片或 Canvas 即時萃取真實 3×3 Sobel 法線圖與溝槽粗糙度圖
 */
function generatePbrMapsFromSource(
  source: HTMLImageElement | HTMLCanvasElement,
  opts: {
    size?: number
    normalStrength: number
    roughMin: number
    roughMax: number
    wrapRepeat?: boolean
    includeBump?: boolean
  },
): GeneratedPbrMaps {
  const size = opts.size ?? 512
  const work = createCanvas(size, size)
  const wctx = work.getContext('2d')!
  wctx.drawImage(source, 0, 0, size, size)
  const srcData = wctx.getImageData(0, 0, size, size).data

  const lum = new Float32Array(size * size)
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const r = srcData[p] ?? 128
    const g = srcData[p + 1] ?? 128
    const b = srcData[p + 2] ?? 128
    lum[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  }

  const normCanvas = createCanvas(size, size)
  const nctx = normCanvas.getContext('2d')!
  const normImg = nctx.createImageData(size, size)
  const nd = normImg.data

  const roughCanvas = createCanvas(size, size)
  const rctx = roughCanvas.getContext('2d')!
  const roughImg = rctx.createImageData(size, size)
  const rd = roughImg.data

  const bumpCanvas = opts.includeBump ? createCanvas(size, size) : null
  const bctx = bumpCanvas ? bumpCanvas.getContext('2d')! : null
  const bumpImg = bctx ? bctx.createImageData(size, size) : null
  const bd = bumpImg ? bumpImg.data : null

  const str = opts.normalStrength
  const rMin = opts.roughMin
  const rMax = opts.roughMax

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size
    const wy = ((y % size) + size) % size
    return lum[wy * size + wx] ?? 0.5
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1)
      const tc = sample(x, y - 1)
      const tr = sample(x + 1, y - 1)
      const ml = sample(x - 1, y)
      const mc = sample(x, y)
      const mr = sample(x + 1, y)
      const bl = sample(x - 1, y + 1)
      const bc = sample(x, y + 1)
      const br = sample(x + 1, y + 1)

      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl)
      const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr)

      let nx = -gx * str
      let ny = gy * str
      let nz = 1.0
      const invLen = 1 / Math.hypot(nx, ny, nz)
      nx *= invLen
      ny *= invLen
      nz *= invLen

      const idx = (y * size + x) * 4
      nd[idx] = Math.round((nx * 0.5 + 0.5) * 255)
      nd[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      nd[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      nd[idx + 3] = 255

      // 暗縫、木孔與纖維凹陷較粗糙；凸出磨光處粗糙度略低
      const slope = clamp(Math.hypot(gx, gy) * 1.4, 0, 1)
      const roughVal = clamp(lerp(rMax, rMin, mc * 0.78 + (1 - slope) * 0.22), 0.12, 1.0)
      const rv = Math.round(roughVal * 255)
      rd[idx] = rv
      rd[idx + 1] = rv
      rd[idx + 2] = rv
      rd[idx + 3] = 255

      if (bd) {
        const bv = Math.round(clamp(mc, 0, 1) * 255)
        bd[idx] = bv
        bd[idx + 1] = bv
        bd[idx + 2] = bv
        bd[idx + 3] = 255
      }
    }
  }

  nctx.putImageData(normImg, 0, 0)
  rctx.putImageData(roughImg, 0, 0)
  if (bctx && bumpImg) bctx.putImageData(bumpImg, 0, 0)

  // 立即歸零暫存畫布避免記憶體佔用
  work.width = 0
  work.height = 0

  const normalMap = new THREE.CanvasTexture(normCanvas)
  normalMap.colorSpace = THREE.NoColorSpace
  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  roughnessMap.colorSpace = THREE.NoColorSpace

  if (opts.wrapRepeat) {
    normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping
    roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping
  }

  let bumpMap: THREE.CanvasTexture | undefined
  if (bumpCanvas) {
    bumpMap = new THREE.CanvasTexture(bumpCanvas)
    bumpMap.colorSpace = THREE.NoColorSpace
    if (opts.wrapRepeat) bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping
  }

  return { normalMap, roughnessMap, bumpMap }
}

/** 兜底程序化深橡木橫向拼板紋理（首幀即刻呈現真實木紋，無黑屏等待） */
function createProceduralOakPlanksCanvas(): HTMLCanvasElement {
  const w = 512
  const h = 512
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  const rng = mulberry32(41029)

  ctx.fillStyle = '#5a3b24'
  ctx.fillRect(0, 0, w, h)

  const bands = 8
  const bandH = h / bands
  for (let b = 0; b < bands; b++) {
    const y0 = b * bandH
    const tone = (rng() - 0.5) * 18
    const baseR = clamp(96 + tone, 68, 122)
    const baseG = clamp(63 + tone * 0.72, 44, 84)
    const baseB = clamp(39 + tone * 0.45, 25, 56)

    const grad = ctx.createLinearGradient(0, y0, 0, y0 + bandH)
    grad.addColorStop(0, `rgb(${Math.round(baseR * 0.78)},${Math.round(baseG * 0.76)},${Math.round(baseB * 0.76)})`)
    grad.addColorStop(0.22, `rgb(${Math.round(baseR * 1.04)},${Math.round(baseG * 1.03)},${Math.round(baseB * 1.02)})`)
    grad.addColorStop(0.82, `rgb(${Math.round(baseR * 0.94)},${Math.round(baseG * 0.94)},${Math.round(baseB * 0.92)})`)
    grad.addColorStop(1, `rgb(${Math.round(baseR * 0.72)},${Math.round(baseG * 0.7)},${Math.round(baseB * 0.68)})`)
    ctx.fillStyle = grad
    ctx.fillRect(0, y0, w, bandH)

    // 精細木紋纖維線條
    for (let i = 0; i < 42; i++) {
      const ly = y0 + 2 + rng() * (bandH - 4)
      const amp = 1.2 + rng() * 3.8
      const freq = 0.008 + rng() * 0.018
      const phase = rng() * Math.PI * 2
      const dark = rng() > 0.35
      ctx.strokeStyle = dark
        ? `rgba(34, 18, 9, ${0.14 + rng() * 0.24})`
        : `rgba(156, 114, 72, ${0.08 + rng() * 0.14})`
      ctx.lineWidth = 0.7 + rng() * 1.6
      ctx.beginPath()
      for (let x = 0; x <= w; x += 16) {
        const yy = ly + Math.sin(x * freq + phase) * amp
        if (x === 0) ctx.moveTo(x, yy)
        else ctx.lineTo(x, yy)
      }
      ctx.stroke()
    }

    // 橡木節疤
    const knots = 1 + Math.floor(rng() * 2)
    for (let k = 0; k < knots; k++) {
      const kx = 40 + rng() * (w - 80)
      const ky = y0 + bandH * (0.28 + rng() * 0.44)
      const krx = 10 + rng() * 16
      const kry = 4 + rng() * 6
      for (let ring = 3; ring >= 0; ring--) {
        ctx.strokeStyle = `rgba(28, 14, 7, ${0.22 + (3 - ring) * 0.12})`
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.ellipse(kx, ky, krx * (0.35 + ring * 0.24), kry * (0.35 + ring * 0.24), (rng() - 0.5) * 0.25, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    // 拼板間暗縫
    ctx.fillStyle = 'rgba(16, 8, 4, 0.78)'
    ctx.fillRect(0, y0 + bandH - 2, w, 2)
  }
  return canvas
}

/** 兜底程序化深核桃木直向大樑紋理 */
function createProceduralFrameTimberCanvas(): HTMLCanvasElement {
  const w = 512
  const h = 512
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  const rng = mulberry32(99173)

  ctx.fillStyle = '#3c2a1c'
  ctx.fillRect(0, 0, w, h)

  for (let i = 0; i < 190; i++) {
    const x = rng() * w
    const amp = 2 + rng() * 6
    const freq = 0.008 + rng() * 0.02
    const phase = rng() * Math.PI * 2
    ctx.strokeStyle = rng() > 0.3
      ? `rgba(20, 12, 7, ${0.18 + rng() * 0.28})`
      : `rgba(118, 86, 56, ${0.10 + rng() * 0.16})`
    ctx.lineWidth = 1 + rng() * 2.4
    ctx.beginPath()
    for (let y = 0; y <= h; y += 16) {
      const xx = x + Math.sin(y * freq + phase) * amp
      if (y === 0) ctx.moveTo(xx, y)
      else ctx.lineTo(xx, y)
    }
    ctx.stroke()
  }
  return canvas
}

/** 兜底程序化手工羊皮紙纖維底圖 */
function createProceduralParchmentCanvas(): HTMLCanvasElement {
  const w = 512
  const h = 512
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  const rng = mulberry32(77315)

  const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, w * 0.72)
  bg.addColorStop(0, '#f3e7cb')
  bg.addColorStop(0.68, '#e8d7b2')
  bg.addColorStop(1, '#d4bc8e')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  // 柔和紙漿水斑
  for (let i = 0; i < 48; i++) {
    const cx = rng() * w
    const cy = rng() * h
    const rad = 28 + rng() * 80
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad)
    const warm = rng() > 0.4
    g.addColorStop(0, warm ? 'rgba(176, 138, 88, 0.09)' : 'rgba(255, 248, 228, 0.11)')
    g.addColorStop(1, 'rgba(176, 138, 88, 0)')
    ctx.fillStyle = g
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2)
  }

  // 細微亞麻紙纖維與微塵斑點
  for (let i = 0; i < 650; i++) {
    const x = rng() * w
    const y = rng() * h
    const len = 3 + rng() * 14
    const ang = rng() * Math.PI * 2
    ctx.strokeStyle = rng() > 0.45 ? 'rgba(138, 104, 62, 0.11)' : 'rgba(255, 250, 236, 0.16)'
    ctx.lineWidth = 0.6 + rng() * 0.8
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = `rgba(110, 78, 42, ${0.06 + rng() * 0.12})`
    ctx.fillRect(rng() * w, rng() * h, 1.5, 1.5)
  }

  return canvas
}

/** 兜底程序化溫暖公會大廳木牆遠景（帶柔和爐火暈染） */
function createProceduralGuildWallCanvas(): HTMLCanvasElement {
  const w = 512
  const h = 320
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d')!

  const base = ctx.createRadialGradient(w * 0.5, h * 0.56, 20, w * 0.5, h * 0.5, w * 0.7)
  base.addColorStop(0, '#4f321c')
  base.addColorStop(0.45, '#2b1b11')
  base.addColorStop(1, '#120b07')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)

  // 模糊木柱與遠處壁爐暖暈
  const hearth = ctx.createRadialGradient(w * 0.5, h * 0.64, 10, w * 0.5, h * 0.64, 150)
  hearth.addColorStop(0, 'rgba(255, 154, 62, 0.34)')
  hearth.addColorStop(0.55, 'rgba(186, 88, 28, 0.14)')
  hearth.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = hearth
  ctx.fillRect(0, 0, w, h)

  ctx.fillStyle = 'rgba(12, 7, 4, 0.45)'
  for (let x = 0; x < w; x += 64) {
    ctx.fillRect(x, 0, 10, h)
  }
  return canvas
}

/** 將高清公會大廳背景柔焦暗化（相容全瀏覽器，不依賴 ctx.filter） */
function createBlurredGuildBackdropCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const w = 1024
  const h = 576
  // 先縮至低解析度再柔化放大，達成跨瀏覽器一致景深散景感（Safari 13 也支援）
  const small = createCanvas(220, 124)
  const sctx = small.getContext('2d')!
  sctx.imageSmoothingEnabled = true
  sctx.imageSmoothingQuality = 'high'
  sctx.drawImage(img, 0, 0, small.width, small.height)

  const out = createCanvas(w, h)
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(small, 0, 0, w, h)
  small.width = 0
  small.height = 0

  // 暗暖調壓低亮度，讓前景木板與五色紙張跳脫而出
  ctx.fillStyle = 'rgba(22, 13, 8, 0.48)'
  ctx.fillRect(0, 0, w, h)

  const vig = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.14, w * 0.5, h * 0.5, w * 0.62)
  vig.addColorStop(0, 'rgba(255, 178, 92, 0.08)')
  vig.addColorStop(0.6, 'rgba(16, 9, 5, 0.28)')
  vig.addColorStop(1, 'rgba(8, 5, 3, 0.82)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)
  return out
}

/** 鍛鐵錘擊微凸凹凸與粗糙貼圖 */
function createWroughtIronMaps(): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256
  const src = createCanvas(size, size)
  const ctx = src.getContext('2d')!
  const rng = mulberry32(55123)

  ctx.fillStyle = '#6c6f74'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 420; i++) {
    const x = rng() * size
    const y = rng() * size
    const rad = 4 + rng() * 14
    const g = ctx.createRadialGradient(x, y, 1, x, y, rad)
    const bright = rng() > 0.5 ? 158 : 78
    g.addColorStop(0, `rgba(${bright},${bright},${bright},0.22)`)
    g.addColorStop(1, `rgba(${bright},${bright},${bright},0)`)
    ctx.fillStyle = g
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }
  const maps = generatePbrMapsFromSource(src, {
    size: 256,
    normalStrength: 2.0,
    roughMin: 0.28,
    roughMax: 0.58,
    wrapRepeat: true,
  })
  src.width = 0
  src.height = 0
  return { normalMap: maps.normalMap, roughnessMap: maps.roughnessMap }
}

/** 柔和圓形微光精靈貼圖（提燈火暈、微塵光粒、金紅光屑共用） */
function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 128
  const c = createCanvas(size, size)
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255, 252, 232, 1)')
  g.addColorStop(0.28, 'rgba(255, 214, 134, 0.72)')
  g.addColorStop(0.65, 'rgba(255, 148, 56, 0.22)')
  g.addColorStop(1, 'rgba(255, 110, 20, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 滑鼠聚焦紙面邊緣暖金光輝 emissiveMap（邊緣亮起暖金光暈、中央通透不泛白字跡） */
function createPaperHoverRimTexture(): THREE.CanvasTexture {
  const w = 256
  const h = 330
  const c = createCanvas(w, h)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#0c0804'
  ctx.fillRect(0, 0, w, h)

  // 四邊柔和暖金內光邊框
  const topG = ctx.createLinearGradient(0, 0, 0, 52)
  topG.addColorStop(0, 'rgba(255, 224, 132, 1)')
  topG.addColorStop(1, 'rgba(255, 224, 132, 0)')
  ctx.fillStyle = topG
  ctx.fillRect(0, 0, w, 52)

  const botG = ctx.createLinearGradient(0, h, 0, h - 52)
  botG.addColorStop(0, 'rgba(255, 224, 132, 1)')
  botG.addColorStop(1, 'rgba(255, 224, 132, 0)')
  ctx.fillStyle = botG
  ctx.fillRect(0, h - 52, w, 52)

  const leftG = ctx.createLinearGradient(0, 0, 44, 0)
  leftG.addColorStop(0, 'rgba(255, 224, 132, 1)')
  leftG.addColorStop(1, 'rgba(255, 224, 132, 0)')
  ctx.fillStyle = leftG
  ctx.fillRect(0, 0, 44, h)

  const rightG = ctx.createLinearGradient(w, 0, w - 44, 0)
  rightG.addColorStop(0, 'rgba(255, 224, 132, 1)')
  rightG.addColorStop(1, 'rgba(255, 224, 132, 0)')
  ctx.fillStyle = rightG
  ctx.fillRect(w - 44, 0, 44, h)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 建立旋轉 90° 的木紋畫布（讓橫向木框大樑木紋順著橫向延伸） */
function createRotated90Canvas(source: HTMLImageElement | HTMLCanvasElement, size = 512): HTMLCanvasElement {
  const c = createCanvas(size, size)
  const ctx = c.getContext('2d')!
  ctx.translate(size / 2, size / 2)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(source, -size / 2, -size / 2, size, size)
  return c
}

function loadImageAsync(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

// ═══════════════════════════════════════════════════════════════════════════
//  5. 512×660 高清手撕毛邊羊皮紙繪製引擎（含 F~S 怪物輪廓印章）
// ═══════════════════════════════════════════════════════════════════════════

interface DecklePoint {
  x: number
  y: number
}

/** 確定性手撕毛邊紙形輪廓（四邊自然撕裂鋸齒與輕微折角缺口，絕非死板矩形） */
function generateDeckledPolygon(w: number, h: number, seed: number): DecklePoint[] {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  const pad = 16
  const pts: DecklePoint[] = []

  // 四角略帶微小隨機撕缺
  const dogEarBR = rng() < 0.42 ? 14 + rng() * 14 : 0
  const notchSide = rng() < 0.55 ? (rng() < 0.5 ? 'left' : 'right') : 'none'
  const notchPos = 0.25 + rng() * 0.5

  const pushEdge = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    nx: number,
    ny: number,
    steps: number,
    hasNotch: boolean,
  ) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps
      let jitter = (rng() - 0.5) * 7.5 + Math.sin(t * Math.PI * (5 + Math.floor(rng() * 3))) * 2.2
      if (i === 0 || i === steps - 1) jitter *= 0.35
      // 紙邊偶發小撕口
      if (hasNotch && Math.abs(t - notchPos) < 0.045) {
        const d = 1 - Math.abs(t - notchPos) / 0.045
        jitter -= d * (8 + rng() * 7)
      }
      pts.push({
        x: lerp(x0, x1, t) + nx * jitter,
        y: lerp(y0, y1, t) + ny * jitter,
      })
    }
  }

  // 上邊（左 → 右）
  pushEdge(pad, pad, w - pad, pad, 0, -1, 26, false)
  // 右邊（上 → 下）
  pushEdge(w - pad, pad, w - pad, h - pad - dogEarBR, 1, 0, 32, notchSide === 'right')
  if (dogEarBR > 0) {
    pts.push({ x: w - pad - dogEarBR * 0.52, y: h - pad - dogEarBR * 0.42 })
  }
  // 下邊（右 → 左）
  pushEdge(w - pad - dogEarBR, h - pad, pad, h - pad, 0, 1, 26, false)
  // 左邊（下 → 上）
  pushEdge(pad, h - pad, pad, pad, -1, 0, 32, notchSide === 'left')

  return pts
}

function tracePolygon(ctx: CanvasRenderingContext2D, pts: readonly DecklePoint[]): void {
  if (pts.length === 0) return
  ctx.beginPath()
  ctx.moveTo(pts[0]!.x, pts[0]!.y)
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i]!.x, pts[i]!.y)
  }
  ctx.closePath()
}

/** 繪製文字並自動按中文字元斷行（最多 maxLines 行，超長優雅加省略號） */
function wrapCjkText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = text.trim()
  if (!clean) return []
  const lines: string[] = []
  let current = ''
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charAt(i)
    if (ch === '\n') {
      lines.push(current)
      current = ''
      if (lines.length >= maxLines) break
      continue
    }
    const next = current + ch
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      if (lines.length + 1 >= maxLines) {
        // 最後一行收尾加省略號
        let trimmed = current
        while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1)
        }
        lines.push(`${trimmed}…`)
        return lines
      }
      lines.push(current)
      current = ch
    } else {
      current = next
    }
  }
  if (current.length > 0 && lines.length < maxLines) {
    lines.push(current)
  }
  return lines
}

/**
 * 渲染一張 512×660 高清中古手撕羊皮紙委託告示
 */
function renderNoticeCanvas(
  canvas: HTMLCanvasElement,
  notice: BoardNoticeInput,
  parchmentSource: HTMLImageElement | HTMLCanvasElement,
  extraStampGlow = 0,
): void {
  const w = canvas.width
  const h = canvas.height
  const ctx = canvas.getContext('2d')!
  const seed = hashString(notice.id)
  const rng = mulberry32(seed)
  const theme = resolveCategoryVisual(notice)
  const rankInfo = resolveRankVisual(notice.rank)

  ctx.clearRect(0, 0, w, h)

  // 1. 手撕毛邊 Alpha 遮罩
  const poly = generateDeckledPolygon(w, h, seed)
  ctx.save()
  tracePolygon(ctx, poly)
  ctx.clip()

  // 2. 真實羊皮紙底紋（微幅隨機裁切位移與翻轉，讓每張紙紋理皆獨一無二）
  ctx.save()
  const flipX = rng() > 0.5 ? -1 : 1
  const flipY = rng() > 0.5 ? -1 : 1
  ctx.translate(w / 2, h / 2)
  ctx.scale(flipX, flipY)
  ctx.drawImage(parchmentSource, -w / 2 - 14, -h / 2 - 14, w + 28, h + 28)
  ctx.restore()

  // 3. 按委託分類染色的自然水彩浸潤底色（multiply 保留紙纖維顆粒）
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  const washGrad = ctx.createRadialGradient(w * 0.48, h * 0.36, 36, w * 0.5, h * 0.5, h * 0.62)
  washGrad.addColorStop(0, rgba(mixRgb(theme.washRgb, { r: 252, g: 245, b: 228 }, 0.32), 0.72))
  washGrad.addColorStop(0.66, rgba(theme.washRgb, 0.78))
  washGrad.addColorStop(1, rgba(theme.edgeRgb, 0.62))
  ctx.fillStyle = washGrad
  ctx.fillRect(0, 0, w, h)

  // 不均勻手工水彩暈斑
  for (let i = 0; i < 6; i++) {
    const bx = 50 + rng() * (w - 100)
    const by = 60 + rng() * (h - 120)
    const br = 70 + rng() * 110
    const bg = ctx.createRadialGradient(bx, by, 8, bx, by, br)
    bg.addColorStop(0, rgba(theme.washRgb, 0.22))
    bg.addColorStop(1, rgba(theme.washRgb, 0))
    ctx.fillStyle = bg
    ctx.fillRect(bx - br, by - br, br * 2, br * 2)
  }
  ctx.restore()

  // 4. 紙張微焦做舊暗邊與自然折痕高光／陰影
  ctx.save()
  const edgeVig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, h * 0.64)
  edgeVig.addColorStop(0, 'rgba(66, 38, 16, 0)')
  edgeVig.addColorStop(0.76, 'rgba(72, 42, 18, 0.14)')
  edgeVig.addColorStop(1, 'rgba(42, 20, 8, 0.46)')
  ctx.fillStyle = edgeVig
  ctx.fillRect(0, 0, w, h)

  // 沿手撕邊緣描一層細焦邊與內亮纖維毛邊
  tracePolygon(ctx, poly)
  ctx.strokeStyle = 'rgba(54, 28, 12, 0.58)'
  ctx.lineWidth = 7
  ctx.stroke()
  ctx.strokeStyle = 'rgba(248, 236, 208, 0.38)'
  ctx.lineWidth = 2
  ctx.stroke()

  // 隨機 1~2 道自然折痕
  const creaseY = h * (0.44 + (rng() - 0.5) * 0.16)
  const creaseSlope = (rng() - 0.5) * 34
  ctx.strokeStyle = 'rgba(58, 34, 16, 0.12)'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(16, creaseY - creaseSlope)
  ctx.lineTo(w - 16, creaseY + creaseSlope)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255, 248, 230, 0.20)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(16, creaseY - creaseSlope + 2.5)
  ctx.lineTo(w - 16, creaseY + creaseSlope + 2.5)
  ctx.stroke()
  ctx.restore()

  // 5. 復古雙線墨水花邊框（晉升考核／世界頭目加鎏金紋飾）
  const isSpecial = Boolean(notice.isExam || notice.isWorldBoss)
  const frameColor = notice.isExam
    ? '#8c5a10'
    : notice.isWorldBoss
      ? '#7c1622'
      : theme.inkAccent

  ctx.save()
  ctx.strokeStyle = frameColor
  ctx.globalAlpha = 0.72
  ctx.lineWidth = isSpecial ? 3.5 : 2.4
  roundedRectPath(ctx, 34, 34, w - 68, h - 68, 8)
  ctx.stroke()

  ctx.lineWidth = 1.2
  ctx.globalAlpha = 0.48
  roundedRectPath(ctx, 43, 43, w - 86, h - 86, 5)
  ctx.stroke()

  // 四角復古雕花小飾點
  const corners: Array<[number, number]> = [
    [43, 43],
    [w - 43, 43],
    [43, h - 43],
    [w - 43, h - 43],
  ]
  ctx.fillStyle = frameColor
  ctx.globalAlpha = 0.75
  for (const [cx, cy] of corners) {
    ctx.beginPath()
    ctx.arc(cx, cy, isSpecial ? 5.5 : 4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // 6. 頂部立體火漆蠟印壓紋（呼應 3D 釘子所在處）
  ctx.save()
  const waxX = w * 0.5
  const waxY = 58
  const waxR = isSpecial ? 30 : 25
  const waxDark = mixRgb(theme.waxRgb, { r: 22, g: 8, b: 6 }, 0.42)
  const waxLight = mixRgb(theme.waxRgb, { r: 255, g: 228, b: 196 }, 0.34)
  // 不規則融蠟外緣
  ctx.beginPath()
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2
    const rad = waxR * (0.94 + Math.sin(ang * 5 + seed) * 0.08 + (rng() - 0.5) * 0.06)
    const px = waxX + Math.cos(ang) * rad
    const py = waxY + Math.sin(ang) * rad
    if (a === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  const waxGrad = ctx.createRadialGradient(waxX - 6, waxY - 6, 3, waxX, waxY, waxR * 1.1)
  waxGrad.addColorStop(0, rgba(waxLight, 0.96))
  waxGrad.addColorStop(0.65, rgba(theme.waxRgb, 0.95))
  waxGrad.addColorStop(1, rgba(waxDark, 0.95))
  ctx.fillStyle = waxGrad
  ctx.fill()
  ctx.strokeStyle = rgba(waxDark, 0.75)
  ctx.lineWidth = 2
  ctx.stroke()

  // 蠟印內壓環與十字星徽
  ctx.strokeStyle = rgba(waxLight, 0.55)
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.arc(waxX, waxY, waxR * 0.68, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // 7. 頂部橫幅標籤（晉升考核／世界頭目／五色分類標籤 ＋ 地區）
  ctx.save()
  const topBannerY = 98
  const catText = notice.isExam
    ? '★ 公會晉升考核 ★'
    : notice.isWorldBoss
      ? '☠ 世界頭目懸賞 ☠'
      : `${theme.style.icon} ${theme.style.label}`

  // 左側分類實色墨印徽條（讓藍／紅／金／綠／紫五色在遠景一覽無遺）
  ctx.font = `700 20px ${FONT_SERIF}`
  const catMetrics = ctx.measureText(catText)
  const pillW = Math.min(242, catMetrics.width + 26)
  roundedRectPath(ctx, 54, topBannerY - 22, pillW, 33, 6)
  ctx.fillStyle = notice.isExam
    ? '#8c5a10'
    : notice.isWorldBoss
      ? '#7c1622'
      : theme.style.badgeBg
  ctx.globalAlpha = 0.88
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.strokeStyle = frameColor
  ctx.lineWidth = 1.4
  ctx.stroke()

  ctx.fillStyle = '#fbf3de'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText(catText, 66, topBannerY - 5)

  // 右側地區手寫小標
  if (notice.areaLabel) {
    ctx.font = `700 19px ${FONT_HAND}`
    ctx.fillStyle = theme.inkDark
    ctx.globalAlpha = 0.86
    ctx.textAlign = 'right'
    ctx.fillText(`◈ ${notice.areaLabel}`, w - 56, topBannerY - 5)
  }
  ctx.restore()

  // 8. 中央醒目 F~S 怪物輪廓木刻油墨印章（使用 questBoardMeta.ts 的七階貝茲曲線剪影）
  ctx.save()
  const stampCx = w * 0.5
  const stampCy = 226
  const stampTilt = (rng() - 0.5) * 0.085
  ctx.translate(stampCx, stampCy)
  ctx.rotate(stampTilt)

  // 印章底圓＋復古雙圈齒邊
  const stampR = 82
  ctx.fillStyle = 'rgba(252, 245, 228, 0.42)'
  ctx.beginPath()
  ctx.arc(0, 0, stampR, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = rankInfo.inkColor
  ctx.globalAlpha = 0.86
  ctx.lineWidth = 3.4
  ctx.beginPath()
  ctx.arc(0, 0, stampR, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1.5
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.arc(0, 0, stampR - 8, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  // 繪製七階怪物貝茲曲線木刻剪影
  ctx.globalAlpha = 0.88
  rankInfo.drawCanvasSilhouette(ctx, -6, -3, 118, rankInfo.inkColor)

  // 印章右上角醒目階級大字（F~S）
  ctx.globalAlpha = 0.96
  ctx.fillStyle = rankInfo.inkColor
  ctx.beginPath()
  ctx.arc(56, -52, 29, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#f5e7c4'
  ctx.lineWidth = 2.6
  ctx.stroke()

  ctx.font = `700 35px ${FONT_SERIF}`
  ctx.fillStyle = '#fbf0d2'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(notice.rank, 56, -50)

  // 印章底部小字（階級怪物名與危險星級）
  const starStr = '★'.repeat(clamp(rankInfo.stars, 1, 7))
  ctx.font = `700 16px ${FONT_SERIF}`
  ctx.fillStyle = rankInfo.inkColor
  ctx.globalAlpha = 0.90
  ctx.fillText(`${rankInfo.monsterName}・${rankInfo.dangerLabel}  ${starStr}`, 0, stampR + 18)
  ctx.restore()

  // 9. 委託標題（清晰繁中手寫風格，最多 2 行）
  ctx.save()
  ctx.fillStyle = theme.inkDark
  const titleFontSize = notice.title.length > 13 ? 30 : 35
  ctx.font = `700 ${titleFontSize}px ${FONT_HAND}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const titleLines = wrapCjkText(ctx, notice.title, w - 112, 2)
  const titleStartY = 342
  const lineH = titleFontSize + 9
  for (let i = 0; i < titleLines.length; i++) {
    ctx.fillText(titleLines[i]!, w * 0.5, titleStartY + i * lineH)
  }
  ctx.restore()

  // 10. 裝飾墨水隔線
  const divY = titleLines.length >= 2 ? 430 : 408
  ctx.save()
  ctx.strokeStyle = frameColor
  ctx.globalAlpha = 0.52
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(64, divY)
  ctx.lineTo(w * 0.5 - 24, divY)
  ctx.moveTo(w * 0.5 + 24, divY)
  ctx.lineTo(w - 64, divY)
  ctx.stroke()
  // 中間小菱形
  ctx.fillStyle = frameColor
  ctx.beginPath()
  ctx.moveTo(w * 0.5, divY - 6)
  ctx.lineTo(w * 0.5 + 9, divY)
  ctx.lineTo(w * 0.5, divY + 6)
  ctx.lineTo(w * 0.5 - 9, divY)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // 11. 報酬／聲望徽記／進度／期限區塊
  ctx.save()
  let curY = divY + 20

  // 報酬箱底
  roundedRectPath(ctx, 60, curY, w - 120, notice.bonusText ? 92 : 58, 8)
  ctx.fillStyle = 'rgba(54, 34, 16, 0.085)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(72, 46, 22, 0.25)'
  ctx.lineWidth = 1.2
  ctx.stroke()

  // 金幣報酬主行
  ctx.font = `700 26px ${FONT_SERIF}`
  ctx.fillStyle = '#6d3e08'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const rewardLine = wrapCjkText(ctx, `✦ 報酬：${notice.rewardText}`, w - 144, 1)[0] ?? notice.rewardText
  ctx.fillText(rewardLine, w * 0.5, curY + 29)

  // 國家聲望／額外獎勵副行
  if (notice.bonusText) {
    ctx.font = `700 20px ${FONT_HAND}`
    ctx.fillStyle = theme.inkAccent
    const bonusLine = wrapCjkText(ctx, `⚜ ${notice.bonusText}`, w - 144, 1)[0] ?? notice.bonusText
    ctx.fillText(bonusLine, w * 0.5, curY + 68)
  }

  curY += notice.bonusText ? 108 : 74

  // 進度與期限列
  ctx.textBaseline = 'top'
  if (notice.progressText) {
    ctx.font = `700 21px ${FONT_HAND}`
    ctx.fillStyle = '#254a78'
    ctx.textAlign = 'center'
    const progLine = wrapCjkText(ctx, `進度：${notice.progressText}`, w - 120, 1)[0] ?? notice.progressText
    ctx.fillText(progLine, w * 0.5, curY)
    curY += 32
  }

  if (notice.deadlineText) {
    ctx.font = `700 19px ${FONT_SERIF}`
    ctx.fillStyle = '#6b3622'
    ctx.textAlign = 'center'
    const dlLine = wrapCjkText(ctx, `⏳ ${notice.deadlineText}`, w - 120, 1)[0] ?? notice.deadlineText
    ctx.fillText(dlLine, w * 0.5, Math.min(curY, h - 78))
  } else {
    ctx.font = `400 16px ${FONT_SERIF}`
    ctx.fillStyle = 'rgba(72, 48, 28, 0.58)'
    ctx.textAlign = 'center'
    ctx.fillText('— 埃隆迪亞冒險者公會印發 —', w * 0.5, h - 72)
  }
  ctx.restore()

  // 12. 狀態斜蓋大印戳（「進行中」「可交付！」「已完成」「階級不足」）
  let stampLabel = ''
  let stampColor = ''
  let stampBg = ''
  if (notice.status === 'ready') {
    stampLabel = '可交付！'
    stampColor = '#a61b1b'
    stampBg = 'rgba(255, 224, 152, 0.78)'
  } else if (notice.status === 'accepted') {
    stampLabel = '進行中'
    stampColor = '#1c4a82'
    stampBg = 'rgba(214, 232, 250, 0.72)'
  } else if (notice.status === 'completed') {
    stampLabel = '已完成'
    stampColor = '#3f5a36'
    stampBg = 'rgba(222, 236, 212, 0.75)'
  } else if (notice.rankTooLow) {
    stampLabel = '階級不足'
    stampColor = '#574a42'
    stampBg = 'rgba(218, 206, 192, 0.80)'
  }

  if (notice.rankTooLow && notice.status === 'available') {
    // 階級不足略加陳舊灰霧，不掩蓋文字閱讀
    ctx.fillStyle = 'rgba(64, 54, 46, 0.22)'
    ctx.fillRect(0, 0, w, h)
  }

  if (stampLabel) {
    ctx.save()
    ctx.translate(w * 0.67, h * 0.56)
    ctx.rotate(-0.24)
    const sw = 186
    const sh = 62
    roundedRectPath(ctx, -sw / 2, -sh / 2, sw, sh, 8)
    ctx.fillStyle = stampBg
    ctx.fill()
    ctx.strokeStyle = stampColor
    ctx.lineWidth = 4.5
    ctx.stroke()
    roundedRectPath(ctx, -sw / 2 + 6, -sh / 2 + 6, sw - 12, sh - 12, 4)
    ctx.lineWidth = 1.6
    ctx.stroke()

    ctx.font = `700 32px ${FONT_SERIF}`
    ctx.fillStyle = stampColor
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(stampLabel, 0, 2)
    ctx.restore()
  }

  // 13. 交付蓋章瞬間的金紅火漆大印光輝
  if (extraStampGlow > 0.01) {
    ctx.save()
    ctx.translate(w * 0.5, h * 0.52)
    ctx.rotate(-0.12)
    ctx.globalAlpha = clamp(extraStampGlow, 0, 1)
    const rg = ctx.createRadialGradient(0, 0, 14, 0, 0, 130)
    rg.addColorStop(0, 'rgba(255, 218, 112, 0.92)')
    rg.addColorStop(0.52, 'rgba(202, 36, 26, 0.82)')
    rg.addColorStop(1, 'rgba(180, 26, 18, 0)')
    ctx.fillStyle = rg
    ctx.beginPath()
    ctx.arc(0, 0, 130, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = '#ffe18c'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.arc(0, 0, 82, 0, Math.PI * 2)
    ctx.stroke()
    ctx.font = `700 44px ${FONT_SERIF}`
    ctx.fillStyle = '#fff3c4'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('完 畢', 0, 2)
    ctx.restore()
  }

  ctx.restore() // 結束手撕毛邊 clip
}

/** 繪製公告欄頂部雕刻木牌（顯示城市公會名、勢力與聲望值） */
function renderLocationPlaqueCanvas(
  canvas: HTMLCanvasElement,
  locName: string,
  factionName: string,
  repValue: number,
): void {
  const w = canvas.width
  const h = canvas.height
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, w, h)

  // 深胡桃木牌底色與邊緣倒角陰影
  const bg = ctx.createLinearGradient(0, 0, 0, h)
  bg.addColorStop(0, '#3a2515')
  bg.addColorStop(0.5, '#2b1a0e')
  bg.addColorStop(1, '#1e1209')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  // 細木紋線
  ctx.strokeStyle = 'rgba(12, 6, 2, 0.25)'
  ctx.lineWidth = 1.5
  for (let y = 8; y < h; y += 9) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(w * 0.33, y + 3, w * 0.66, y - 3, w, y)
    ctx.stroke()
  }

  // 古銅金邊框
  ctx.strokeStyle = '#c89b4b'
  ctx.lineWidth = 4
  roundedRectPath(ctx, 10, 10, w - 20, h - 20, 8)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(245, 212, 134, 0.45)'
  ctx.lineWidth = 1.5
  roundedRectPath(ctx, 18, 18, w - 36, h - 36, 5)
  ctx.stroke()

  // 主標題（地點公會）
  const titleText = locName ? `${locName}・冒險者公會委託欄` : '埃隆迪亞冒險者公會委託欄'
  ctx.font = `700 36px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'
  ctx.fillText(titleText, w / 2 + 2, h * 0.38 + 2)
  ctx.fillStyle = '#f2d38a'
  ctx.fillText(titleText, w / 2, h * 0.38)

  // 副標題（國家勢力與聲望）
  const repSign = repValue >= 0 ? `+${repValue}` : `${repValue}`
  const subText = factionName
    ? `⚜ ${factionName}   聲望 ${repSign} ⚜`
    : '⚜ 誠徵勇者・依階承接・憑印結賞 ⚜'
  ctx.font = `700 22px ${FONT_HAND}`
  ctx.fillStyle = '#d4b47c'
  ctx.fillText(subText, w / 2, h * 0.74)
}

// ═══════════════════════════════════════════════════════════════════════════
//  6. Verlet 軟體布料與 3D 圖釘實體定義
// ═══════════════════════════════════════════════════════════════════════════

interface ClothSpring {
  a: number
  b: number
  rest: number
  stiffness: number
}

interface ClothVertex {
  x: number
  y: number
  z: number
  px: number
  py: number
  pz: number
  restLocalX: number
  restLocalY: number
  pinned: boolean
  curlBias: number
  rowNorm: number // 0 (頂) ~ 1 (底)
}

type NoticeMode = 'board' | 'selected' | 'returning' | 'tearing' | 'stamping'

interface PinVisual {
  group: THREE.Group
  basePos: THREE.Vector3
  pos: THREE.Vector3
  vel: THREE.Vector3
  rot: THREE.Euler
  angVel: THREE.Vector3
  pullProgress: number // 0 = 釘在木板上, 1 = 拔出懸浮
  popped: boolean
  hammerBounce: number
}

interface NoticeEntity {
  input: BoardNoticeInput
  signature: string
  mesh: THREE.Mesh
  geometry: THREE.PlaneGeometry
  material: THREE.MeshStandardMaterial
  canvas: HTMLCanvasElement
  texture: THREE.CanvasTexture
  pin: PinVisual
  width: number
  height: number
  anchorX: number
  anchorY: number
  baseZ: number
  tiltZ: number
  targetAnchorX: number
  targetAnchorY: number
  targetBaseZ: number
  targetTiltZ: number
  targetScale: number
  currentScale: number
  verts: ClothVertex[]
  springs: ClothSpring[]
  mode: NoticeMode
  modeTime: number
  hovered: boolean
  hoverGlow: number
  dimFactor: number
  tearResolve?: () => void
  stampResolve?: () => void
  stampRing?: THREE.Mesh
  stampParticles?: {
    points: THREE.Points
    positions: Float32Array
    velocities: Float32Array
    baseAlphas: Float32Array
  }
  tornScrapSpawned?: boolean
  stampedRedrawn?: boolean
}

function noticeVisualSignature(n: BoardNoticeInput): string {
  return [
    n.id,
    n.title,
    n.rank,
    String(n.category),
    n.status,
    n.areaLabel,
    n.rewardText,
    n.bonusText ?? '',
    n.deadlineText ?? '',
    n.progressText ?? '',
    n.isExam ? '1' : '0',
    n.isWorldBoss ? '1' : '0',
    n.rankTooLow ? '1' : '0',
  ].join('|')
}

function createPinVisual(kind: 'iron' | 'brass' | 'wax', waxRgb: RgbTuple, ironMaps: { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture }): PinVisual {
  const group = new THREE.Group()

  // 釘桿（嵌入橡木板中）
  const shaftMat = new THREE.MeshStandardMaterial({
    color: kind === 'brass' ? 0x9c7b38 : 0x2a2c30,
    metalness: 0.82,
    roughness: 0.34,
  })
  const shaftGeo = new THREE.CylinderGeometry(0.015, 0.008, 0.14, 8)
  const shaft = new THREE.Mesh(shaftGeo, shaftMat)
  shaft.rotation.x = Math.PI / 2
  shaft.position.z = -0.045
  group.add(shaft)

  if (kind === 'wax') {
    // 3D 立體火漆蠟封鈕扣
    const waxMat = new THREE.MeshStandardMaterial({
      color: rgbToHexNum(waxRgb),
      roughness: 0.42,
      metalness: 0.06,
      clearcoat: 0,
    } as THREE.MeshStandardMaterialParameters)
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.032, 16), waxMat)
    disc.rotation.x = Math.PI / 2
    disc.position.z = 0.014
    disc.castShadow = true
    group.add(disc)

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.016, 8, 18), waxMat)
    rim.position.z = 0.022
    rim.castShadow = true
    group.add(rim)

    const crestMat = new THREE.MeshStandardMaterial({
      color: rgbToHexNum(mixRgb(waxRgb, { r: 255, g: 224, b: 170 }, 0.28)),
      roughness: 0.38,
      metalness: 0.12,
    })
    const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.014, 12), crestMat)
    crest.rotation.x = Math.PI / 2
    crest.position.z = 0.028
    group.add(crest)
  } else {
    // 鍛鐵圓頭釘 或 黃銅圖釘
    const headMat = new THREE.MeshStandardMaterial({
      color: kind === 'brass' ? 0xd2a44c : 0x3b3d42,
      metalness: kind === 'brass' ? 0.84 : 0.78,
      roughness: kind === 'brass' ? 0.26 : 0.36,
      normalMap: ironMaps.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: ironMaps.roughnessMap,
    })
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 10), headMat)
    head.scale.set(1, 1, 0.52)
    head.position.z = 0.024
    head.castShadow = true
    group.add(head)

    // 釘頭墊圈
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.068, 0.014, 14), headMat)
    collar.rotation.x = Math.PI / 2
    collar.position.z = 0.008
    collar.castShadow = true
    group.add(collar)
  }

  return {
    group,
    basePos: new THREE.Vector3(),
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    pullProgress: 0,
    popped: false,
    hammerBounce: 0,
  }
}

/** 計算告示頂部單釘點在世界空間中的座標 */
function computeLocalToWorld(
  anchorX: number,
  anchorY: number,
  baseZ: number,
  tiltZ: number,
  scale: number,
  lx: number,
  ly: number,
): { x: number; y: number; z: number } {
  const sx = lx * scale
  const sy = ly * scale
  const c = Math.cos(tiltZ)
  const s = Math.sin(tiltZ)
  return {
    x: anchorX + sx * c - sy * s,
    y: anchorY + sx * s + sy * c,
    z: baseZ,
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  7. 主引擎工廠：createQuestBoard3D
// ═══════════════════════════════════════════════════════════════════════════

export function createQuestBoard3D(
  container: HTMLElement,
  callbacks: QuestBoard3DCallbacks,
): QuestBoard3DController {
  let disposed = false

  // ── 場景與渲染器初始化 ──
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x160e09)
  scene.fog = new THREE.FogExp2(0x180f0a, 0.032)

  const initW = Math.max(container.clientWidth, 320)
  const initH = Math.max(container.clientHeight, 240)

  const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 45)
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(initW, initH)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.touchAction = 'none'
  renderer.domElement.style.userSelect = 'none'
  container.appendChild(renderer.domElement)

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  // ── 共享即時程序化 PBR 貼圖（首幀無等待，高清圖到達後平滑升級） ──
  const oakFallbackCanvas = createProceduralOakPlanksCanvas()
  const oakMapsInit = generatePbrMapsFromSource(oakFallbackCanvas, {
    size: 512,
    normalStrength: 2.9,
    roughMin: 0.72,
    roughMax: 0.96,
    wrapRepeat: true,
  })
  const oakAlbedoTexInit = new THREE.CanvasTexture(oakFallbackCanvas)
  oakAlbedoTexInit.colorSpace = THREE.SRGBColorSpace
  oakAlbedoTexInit.wrapS = oakAlbedoTexInit.wrapT = THREE.RepeatWrapping
  oakAlbedoTexInit.anisotropy = maxAniso

  const frameFallbackCanvas = createProceduralFrameTimberCanvas()
  const frameMapsVInit = generatePbrMapsFromSource(frameFallbackCanvas, {
    size: 512,
    normalStrength: 3.3,
    roughMin: 0.70,
    roughMax: 0.95,
    wrapRepeat: true,
  })
  const frameAlbedoVInit = new THREE.CanvasTexture(frameFallbackCanvas)
  frameAlbedoVInit.colorSpace = THREE.SRGBColorSpace
  frameAlbedoVInit.wrapS = frameAlbedoVInit.wrapT = THREE.RepeatWrapping
  frameAlbedoVInit.anisotropy = maxAniso

  const frameRotCanvas = createRotated90Canvas(frameFallbackCanvas, 512)
  const frameMapsHInit = generatePbrMapsFromSource(frameRotCanvas, {
    size: 512,
    normalStrength: 3.3,
    roughMin: 0.70,
    roughMax: 0.95,
    wrapRepeat: true,
  })
  const frameAlbedoHInit = new THREE.CanvasTexture(frameRotCanvas)
  frameAlbedoHInit.colorSpace = THREE.SRGBColorSpace
  frameAlbedoHInit.wrapS = frameAlbedoHInit.wrapT = THREE.RepeatWrapping
  frameAlbedoHInit.anisotropy = maxAniso

  let parchmentSource: HTMLImageElement | HTMLCanvasElement = createProceduralParchmentCanvas()
  const paperMapsInit = generatePbrMapsFromSource(parchmentSource, {
    size: 512,
    normalStrength: 1.5,
    roughMin: 0.84,
    roughMax: 0.98,
    includeBump: true,
  })
  let sharedPaperBumpMap = paperMapsInit.bumpMap!
  let sharedPaperRoughMap = paperMapsInit.roughnessMap
  // 釋放紙張不需要的 normalMap（紙張使用 bumpMap + roughnessMap 更細膩柔和）
  disposeTexture(paperMapsInit.normalMap)

  const ironMaps = createWroughtIronMaps()
  const softGlowTex = createSoftGlowTexture()
  const hoverRimGlowTex = createPaperHoverRimTexture()

  const wallFallbackCanvas = createProceduralGuildWallCanvas()
  const wallBgTexInit = new THREE.CanvasTexture(wallFallbackCanvas)
  wallBgTexInit.colorSpace = THREE.SRGBColorSpace

  // ── 燈光系統：溫暖主前側柔光 ＋ 冷藍環境補光 ＋ 搖曳提燈動態點光 ──
  const hemiLight = new THREE.HemisphereLight(0x88aad8, 0x3b2416, 0.62)
  scene.add(hemiLight)

  const keyDirLight = new THREE.DirectionalLight(0xffe6bf, 1.28)
  keyDirLight.position.set(-3.1, 3.6, 6.4)
  keyDirLight.castShadow = true
  keyDirLight.shadow.mapSize.set(1024, 1024)
  keyDirLight.shadow.camera.near = 1.5
  keyDirLight.shadow.camera.far = 16
  keyDirLight.shadow.camera.left = -6.2
  keyDirLight.shadow.camera.right = 6.2
  keyDirLight.shadow.camera.top = 4.5
  keyDirLight.shadow.camera.bottom = -4.5
  keyDirLight.shadow.bias = -0.0007
  keyDirLight.shadow.normalBias = 0.018
  scene.add(keyDirLight)

  const coolRimLight = new THREE.DirectionalLight(0x7ca6e2, 0.42)
  coolRimLight.position.set(-5.8, -1.6, 3.4)
  scene.add(coolRimLight)

  // ── 遠背景：溫暖模糊公會大廳走廊木牆 ──
  const backdropMat = new THREE.MeshBasicMaterial({
    map: wallBgTexInit,
    color: 0xffffff,
    fog: false,
  })
  // 微弧形景深背幕（比平板更有環繞空間感）
  const backdropGeo = new THREE.PlaneGeometry(24, 13.5, 20, 4)
  const bdPos = backdropGeo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < bdPos.count; i++) {
    const bx = bdPos.getX(i)
    bdPos.setZ(i, -(bx * bx) * 0.016)
  }
  backdropGeo.computeVertexNormals()
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat)
  backdropMesh.position.set(0, 0.15, -5.6)
  scene.add(backdropMesh)

  // ═════════════════════════════════════════════════════════════════════════
  //  8. 寫實 3D 木製冒險者公會公告欄建築群組
  // ═════════════════════════════════════════════════════════════════════════

  const boardGroup = new THREE.Group()
  scene.add(boardGroup)

  // 記錄需隨高清貼圖升級的材質清單
  const plankMaterials: THREE.MeshStandardMaterial[] = []
  const plankTextures: THREE.Texture[] = []
  const frameMatV = new THREE.MeshStandardMaterial({
    map: frameAlbedoVInit,
    normalMap: frameMapsVInit.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: frameMapsVInit.roughnessMap,
    roughness: 0.85,
    metalness: 0.04,
    color: 0xd9c7b4,
  })
  const frameMatH = new THREE.MeshStandardMaterial({
    map: frameAlbedoHInit,
    normalMap: frameMapsHInit.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: frameMapsHInit.roughnessMap,
    roughness: 0.85,
    metalness: 0.04,
    color: 0xd9c7b4,
  })
  const shingleMat = new THREE.MeshStandardMaterial({
    map: frameAlbedoHInit,
    normalMap: frameMapsHInit.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: frameMapsHInit.roughnessMap,
    roughness: 0.88,
    metalness: 0.03,
    color: 0x9c826d,
  })
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2d3035,
    metalness: 0.78,
    roughness: 0.36,
    normalMap: ironMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: ironMaps.roughnessMap,
  })
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99c47,
    metalness: 0.84,
    roughness: 0.28,
    normalMap: ironMaps.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
  })

  // 8-1. 背板暗底槽（從 8 塊拼板縫隙透出的深影）
  const backingRecess = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_INNER_W + 0.3, BOARD_INNER_H + 0.25, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x160d07, roughness: 0.96, metalness: 0.02 }),
  )
  backingRecess.position.set(0, 0, BOARD_SURFACE_Z - 0.145)
  boardGroup.add(backingRecess)

  // 8-2. 8 塊獨立橫向厚橡木拼板（真實暗縫、微 Z 高低差、微色溫差、拼板鐵釘孔）
  const PLANK_COUNT = 8
  const plankGap = 0.022
  const plankH = (BOARD_INNER_H - plankGap * (PLANK_COUNT - 1)) / PLANK_COUNT
  const plankDepth = 0.14
  const plankRng = mulberry32(202607)

  const nailHeadGeo = new THREE.CylinderGeometry(0.026, 0.03, 0.018, 8)
  const nailHoleMat = new THREE.MeshStandardMaterial({
    color: 0x1e1f22,
    metalness: 0.74,
    roughness: 0.44,
  })

  for (let i = 0; i < PLANK_COUNT; i++) {
    const y = BOARD_INNER_H * 0.5 - plankH * 0.5 - i * (plankH + plankGap)
    const zOffset = (plankRng() - 0.5) * 0.014
    const shade = 0.88 + plankRng() * 0.20
    const warmShift = (plankRng() - 0.5) * 0.08

    // 每塊板切取橫向橡木紋理的不同條帶，避免重複機械感
    const pTex = oakAlbedoTexInit.clone()
    pTex.needsUpdate = true
    pTex.repeat.set(1.0, 1 / PLANK_COUNT)
    pTex.offset.set(plankRng() * 0.12, (i / PLANK_COUNT) % 1)
    plankTextures.push(pTex)

    const pMat = new THREE.MeshStandardMaterial({
      map: pTex,
      normalMap: oakMapsInit.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: oakMapsInit.roughnessMap,
      roughness: 0.84,
      metalness: 0.04,
      color: new THREE.Color(
        clamp(shade + warmShift, 0.72, 1.12),
        clamp(shade, 0.70, 1.08),
        clamp(shade - warmShift * 0.8, 0.66, 1.04),
      ),
    })
    plankMaterials.push(pMat)

    const plank = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_INNER_W + 0.14, plankH, plankDepth),
      pMat,
    )
    plank.position.set(0, y, BOARD_SURFACE_Z - plankDepth * 0.5 + zOffset)
    plank.receiveShadow = true
    plank.castShadow = true
    boardGroup.add(plank)

    // 每塊木板左、中、右三排真實鍛鐵固定釘頭
    const studXs = [-BOARD_INNER_W * 0.465, 0, BOARD_INNER_W * 0.465]
    for (const sx of studXs) {
      for (const dy of [-plankH * 0.22, plankH * 0.22]) {
        const nail = new THREE.Mesh(nailHeadGeo, nailHoleMat)
        nail.rotation.x = Math.PI / 2
        nail.position.set(
          sx + (plankRng() - 0.5) * 0.03,
          y + dy + (plankRng() - 0.5) * 0.02,
          BOARD_SURFACE_Z + zOffset + 0.004,
        )
        nail.receiveShadow = true
        boardGroup.add(nail)
      }
    }
  }

  // 8-3. 厚重四邊外框木樑 ＋ 內嵌階梯飾條
  const frameThick = 0.36
  const frameDepth = 0.28
  const frameCenterZ = BOARD_SURFACE_Z + 0.03

  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(BOARD_INNER_W + frameThick * 2 + 0.18, frameThick, frameDepth), frameMatH)
  topBeam.position.set(0, BOARD_INNER_H * 0.5 + frameThick * 0.5, frameCenterZ)
  topBeam.castShadow = true
  topBeam.receiveShadow = true
  boardGroup.add(topBeam)

  const bottomBeam = new THREE.Mesh(new THREE.BoxGeometry(BOARD_INNER_W + frameThick * 2 + 0.26, frameThick + 0.04, frameDepth + 0.10), frameMatH)
  bottomBeam.position.set(0, -BOARD_INNER_H * 0.5 - frameThick * 0.5, frameCenterZ + 0.04)
  bottomBeam.castShadow = true
  bottomBeam.receiveShadow = true
  boardGroup.add(bottomBeam)

  // 底部窄木擱條上的生活化小道具：一小段用剩的紅火漆棒與粉筆頭
  const waxStick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.035, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: 0x8f1e1c, roughness: 0.42, metalness: 0.04 }),
  )
  waxStick.rotation.z = Math.PI / 2 - 0.05
  waxStick.rotation.y = 0.16
  waxStick.position.set(-2.95, -BOARD_INNER_H * 0.5 - 0.02, frameCenterZ + 0.16)
  waxStick.castShadow = true
  boardGroup.add(waxStick)

  const chalkPiece = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.024, 0.16, 8),
    new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.95, metalness: 0.0 }),
  )
  chalkPiece.rotation.z = Math.PI / 2 + 0.08
  chalkPiece.rotation.y = -0.22
  chalkPiece.position.set(-2.55, -BOARD_INNER_H * 0.5 - 0.03, frameCenterZ + 0.17)
  boardGroup.add(chalkPiece)

  for (const side of [-1, 1]) {
    const sideBeam = new THREE.Mesh(new THREE.BoxGeometry(frameThick, BOARD_INNER_H, frameDepth), frameMatV)
    sideBeam.position.set(side * (BOARD_INNER_W * 0.5 + frameThick * 0.5), 0, frameCenterZ)
    sideBeam.castShadow = true
    sideBeam.receiveShadow = true
    boardGroup.add(sideBeam)

    // 內框倒角壓條
    const innerTrimV = new THREE.Mesh(new THREE.BoxGeometry(0.075, BOARD_INNER_H, 0.08), frameMatV)
    innerTrimV.position.set(side * (BOARD_INNER_W * 0.5 + 0.02), 0, BOARD_SURFACE_Z + 0.04)
    boardGroup.add(innerTrimV)
  }
  for (const sy of [-1, 1]) {
    const innerTrimH = new THREE.Mesh(new THREE.BoxGeometry(BOARD_INNER_W + 0.04, 0.075, 0.08), frameMatH)
    innerTrimH.position.set(0, sy * (BOARD_INNER_H * 0.5 + 0.02), BOARD_SURFACE_Z + 0.04)
    boardGroup.add(innerTrimH)
  }

  // 8-4. 兩側粗原木立柱（撐起防雨檐與整面公告欄）
  for (const side of [-1, 1]) {
    const postX = side * (BOARD_INNER_W * 0.5 + frameThick + 0.19)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 6.7, 12), frameMatV)
    post.position.set(postX, -0.25, BOARD_SURFACE_Z - 0.02)
    post.castShadow = true
    post.receiveShadow = true
    boardGroup.add(post)

    // 立柱頂端雕木冠帽
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.56), frameMatH)
    cap.position.set(postX, 3.06, BOARD_SURFACE_Z - 0.02)
    cap.castShadow = true
    boardGroup.add(cap)

    // 鍛鐵立柱箍帶（上下兩道）
    for (const bandY of [-2.35, 2.35]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.246, 0.14, 12), ironMat)
      band.position.set(postX, bandY, BOARD_SURFACE_Z - 0.02)
      band.castShadow = true
      boardGroup.add(band)
    }
  }

  // 8-5. 頂部斜挑瓦片／木條防雨檐（雙層重疊舊橡木瓦片 ＋ 支撐椽木）
  const eaveGroup = new THREE.Group()
  eaveGroup.position.set(0, BOARD_INNER_H * 0.5 + frameThick + 0.26, BOARD_SURFACE_Z + 0.28)
  boardGroup.add(eaveGroup)

  const eaveWidth = BOARD_INNER_W + frameThick * 2 + 1.32
  // 主屋脊橫樑
  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(eaveWidth + 0.16, 0.20, 0.26), frameMatH)
  ridgeBeam.position.set(0, 0.34, -0.36)
  ridgeBeam.castShadow = true
  eaveGroup.add(ridgeBeam)

  // 5 根斜撐木椽
  for (let r = -2; r <= 2; r++) {
    const rx = r * (eaveWidth * 0.22)
    const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 1.24), frameMatV)
    rafter.position.set(rx, 0.06, 0.05)
    rafter.rotation.x = 0.40
    rafter.castShadow = true
    eaveGroup.add(rafter)
  }

  // 斜挑屋簷底板
  const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(eaveWidth, 0.07, 1.32), frameMatH)
  roofDeck.position.set(0, 0.15, 0.08)
  roofDeck.rotation.x = 0.40
  roofDeck.castShadow = true
  roofDeck.receiveShadow = true
  eaveGroup.add(roofDeck)

  // 雙層錯落重疊手工橡木瓦片（每片略微隨機傾角與凹凸，光影層次超寫實）
  const shingleCols = 19
  const shingleW = eaveWidth / shingleCols - 0.025
  const shRng = mulberry32(88317)
  for (let row = 0; row < 2; row++) {
    const rowShift = row * (shingleW * 0.5)
    for (let c = 0; c < shingleCols; c++) {
      const sx = -eaveWidth * 0.5 + shingleW * 0.5 + c * (eaveWidth / shingleCols) + (row === 1 ? (c === shingleCols - 1 ? -rowShift : rowShift * 0.35) : 0)
      const shingle = new THREE.Mesh(
        new THREE.BoxGeometry(shingleW, 0.045, 0.68),
        shingleMat,
      )
      const zStep = row === 0 ? 0.36 : -0.18
      const yStep = row === 0 ? 0.08 : 0.31
      shingle.position.set(sx, yStep + (shRng() - 0.5) * 0.012, zStep)
      shingle.rotation.x = 0.40 + (shRng() - 0.5) * 0.05
      shingle.rotation.z = (shRng() - 0.5) * 0.03
      shingle.castShadow = true
      shingle.receiveShadow = true
      eaveGroup.add(shingle)
    }
  }

  // 8-6. 四角鍛鐵包角金屬片與立體圓頭鉚釘
  const rivetGeo = new THREE.SphereGeometry(0.034, 10, 8)
  const cornerDefs: Array<{ sx: number; sy: number }> = [
    { sx: -1, sy: 1 },
    { sx: 1, sy: 1 },
    { sx: -1, sy: -1 },
    { sx: 1, sy: -1 },
  ]
  for (const { sx, sy } of cornerDefs) {
    const cx = sx * (BOARD_INNER_W * 0.5 + frameThick * 0.5)
    const cy = sy * (BOARD_INNER_H * 0.5 + frameThick * 0.5)
    const zFront = frameCenterZ + frameDepth * 0.5 + 0.014

    // 鍛鐵 L 型包角（橫臂 ＋ 豎臂）
    const armH = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.24, 0.028), ironMat)
    armH.position.set(cx - sx * 0.25, cy, zFront)
    armH.castShadow = true
    boardGroup.add(armH)

    const armV = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.86, 0.028), ironMat)
    armV.position.set(cx, cy - sy * 0.25, zFront)
    armV.castShadow = true
    boardGroup.add(armV)

    // 5 顆立體鍛鐵圓頭鉚釘
    const rivetPts: Array<[number, number]> = [
      [cx, cy],
      [cx - sx * 0.30, cy],
      [cx - sx * 0.56, cy],
      [cx, cy - sy * 0.30],
      [cx, cy - sy * 0.56],
    ]
    for (const [rx, ry] of rivetPts) {
      const rivet = new THREE.Mesh(rivetGeo, ironMat)
      rivet.scale.set(1, 1, 0.58)
      rivet.position.set(rx, ry, zFront + 0.014)
      rivet.castShadow = true
      boardGroup.add(rivet)
    }
  }

  // 8-7. 頂部雕刻公會木匾（由 setLocationTitle 即時更新）
  const plaqueCanvas = createCanvas(768, 144)
  renderLocationPlaqueCanvas(plaqueCanvas, '', '', 0)
  const plaqueTex = new THREE.CanvasTexture(plaqueCanvas)
  plaqueTex.colorSpace = THREE.SRGBColorSpace
  plaqueTex.anisotropy = maxAniso

  const plaqueMatFront = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    roughness: 0.62,
    metalness: 0.14,
  })
  const plaqueBox = new THREE.Mesh(
    new THREE.BoxGeometry(3.85, 0.68, 0.09),
    [frameMatV, frameMatV, frameMatH, frameMatH, plaqueMatFront, frameMatH],
  )
  plaqueBox.position.set(0, BOARD_INNER_H * 0.5 + frameThick * 0.55, frameCenterZ + frameDepth * 0.5 + 0.05)
  plaqueBox.castShadow = true
  plaqueBox.receiveShadow = true
  boardGroup.add(plaqueBox)

  // 木匾四角古銅鉚釘
  for (const dx of [-1.76, 1.76]) {
    for (const dy of [-0.22, 0.22]) {
      const stud = new THREE.Mesh(rivetGeo, brassMat)
      stud.scale.set(0.85, 0.85, 0.55)
      stud.position.set(dx, BOARD_INNER_H * 0.5 + frameThick * 0.55 + dy, frameCenterZ + frameDepth * 0.5 + 0.105)
      boardGroup.add(stud)
    }
  }

  // 8-8. 公告欄生活痕跡：幾枚陳年歪舊鐵釘 ＋ 過去撕剩的碎羊皮紙角
  const decorScrapsGroup = new THREE.Group()
  boardGroup.add(decorScrapsGroup)

  function spawnTornScrapOnBoard(x: number, y: number, z: number, tintColor: number, seedVal: number): void {
    const sr = mulberry32(seedVal)
    const shape = new THREE.Shape()
    const sz = 0.13 + sr() * 0.08
    shape.moveTo(-sz * 0.55, sz * 0.35)
    shape.lineTo(sz * 0.55, sz * 0.28)
    shape.lineTo(sz * 0.36, -sz * 0.42)
    shape.lineTo(sz * 0.06, -sz * 0.22)
    shape.lineTo(-sz * 0.18, -sz * 0.55)
    shape.lineTo(-sz * 0.48, -sz * 0.15)
    shape.closePath()
    const geo = new THREE.ShapeGeometry(shape)
    const mat = new THREE.MeshStandardMaterial({
      color: tintColor,
      roughness: 0.92,
      metalness: 0.01,
      side: THREE.DoubleSide,
    })
    const scrap = new THREE.Mesh(geo, mat)
    scrap.position.set(x, y, z)
    scrap.rotation.z = (sr() - 0.5) * 0.7
    scrap.rotation.x = 0.08 + sr() * 0.12
    scrap.castShadow = true
    scrap.receiveShadow = true
    decorScrapsGroup.add(scrap)

    // 舊小鐵釘
    const oldNail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.01, 0.09, 6), ironMat)
    oldNail.rotation.x = Math.PI / 2 + (sr() - 0.5) * 0.25
    oldNail.rotation.z = (sr() - 0.5) * 0.25
    oldNail.position.set(x, y + sz * 0.14, z + 0.022)
    decorScrapsGroup.add(oldNail)
  }

  const ambientDecorSpots: Array<[number, number, number]> = [
    [-3.95, 1.98, 0xd8c39b],
    [3.88, -1.94, 0xcfb78f],
    [-3.82, -1.86, 0xd4be97],
    [3.92, 1.82, 0xc8b288],
  ]
  ambientDecorSpots.forEach(([ax, ay, col], idx) => {
    spawnTornScrapOnBoard(ax, ay, BOARD_SURFACE_Z + 0.016, col, 6100 + idx * 97)
  })
  // 幾枚單獨歪斜舊鐵釘
  const strayNails: Array<[number, number]> = [
    [-3.98, 0.45],
    [3.96, -0.38],
    [-1.45, 2.12],
    [2.32, 2.08],
    [0.65, -2.14],
  ]
  for (let i = 0; i < strayNails.length; i++) {
    const [nx, ny] = strayNails[i]!
    const nShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.009, 0.11, 6), ironMat)
    nShaft.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.18 : -0.14)
    nShaft.rotation.z = (i - 2) * 0.12
    nShaft.position.set(nx, ny, BOARD_SURFACE_Z + 0.032)
    nShaft.castShadow = true
    decorScrapsGroup.add(nShaft)
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  9. 右上角鍛鐵彎鉤 ＋ 3D 玻璃提燈（雙軸阻尼單擺物理 ＋ 動態暖光陰影）
  // ═════════════════════════════════════════════════════════════════════════

  const lanternAnchor = new THREE.Vector3(BOARD_INNER_W * 0.5 + frameThick + 0.18, 2.52, BOARD_SURFACE_Z + 0.14)

  // 鍛鐵掛鉤彎臂（CatmullRomCurve3 管狀鍛鐵 ＋ 渦卷飾環）
  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(lanternAnchor.x, lanternAnchor.y - 0.18, lanternAnchor.z - 0.06),
    new THREE.Vector3(lanternAnchor.x - 0.02, lanternAnchor.y + 0.18, lanternAnchor.z + 0.34),
    new THREE.Vector3(lanternAnchor.x - 0.16, lanternAnchor.y + 0.24, lanternAnchor.z + 0.78),
    new THREE.Vector3(lanternAnchor.x - 0.34, lanternAnchor.y + 0.08, lanternAnchor.z + 0.96),
  ])
  const hookTube = new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 22, 0.038, 8, false), ironMat)
  hookTube.castShadow = true
  boardGroup.add(hookTube)

  // 牆面鍛鐵底座板
  const hookMount = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.06), ironMat)
  hookMount.position.set(lanternAnchor.x, lanternAnchor.y - 0.14, lanternAnchor.z + 0.02)
  boardGroup.add(hookMount)

  // 提燈單擺樞軸
  const lanternPivotPos = new THREE.Vector3(lanternAnchor.x - 0.34, lanternAnchor.y + 0.06, lanternAnchor.z + 0.96)
  const lanternPivot = new THREE.Group()
  lanternPivot.position.copy(lanternPivotPos)
  boardGroup.add(lanternPivot)

  // 鐵環與三節短鍊條
  for (let c = 0; c < 3; c++) {
    const link = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.011, 6, 12), ironMat)
    link.position.y = -0.045 - c * 0.065
    link.rotation.y = (c % 2) * (Math.PI / 2)
    lanternPivot.add(link)
  }

  // 提燈主體掛在樞軸下 -0.26m 處
  const lanternBody = new THREE.Group()
  lanternBody.position.y = -0.24
  lanternPivot.add(lanternBody)

  // 頂部階梯鍛鐵煙帽
  const capTop = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.20, 4), ironMat)
  capTop.position.y = -0.06
  capTop.rotation.y = Math.PI / 4
  capTop.castShadow = true
  lanternBody.add(capTop)

  const capChimney = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.09, 8), ironMat)
  capChimney.position.y = 0.05
  lanternBody.add(capChimney)

  // 四角鍛鐵燈籠立柱與上下框
  const frameTopRing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.34), ironMat)
  frameTopRing.position.y = -0.17
  lanternBody.add(frameTopRing)

  const frameBotRing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, 0.28), ironMat)
  frameBotRing.position.y = -0.62
  frameBotRing.castShadow = true
  lanternBody.add(frameBotRing)

  const botFinial = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 6), ironMat)
  botFinial.rotation.x = Math.PI
  botFinial.position.y = -0.71
  lanternBody.add(botFinial)

  for (const cx of [-0.14, 0.14]) {
    for (const cz of [-0.14, 0.14]) {
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.46, 6), ironMat)
      rib.position.set(cx, -0.395, cz)
      rib.rotation.z = cx > 0 ? 0.06 : -0.06
      rib.rotation.x = cz > 0 ? -0.06 : 0.06
      rib.castShadow = true
      lanternBody.add(rib)
    }
  }

  // 磨砂暖色玻璃燈罩
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xffd596,
    emissive: 0xff9832,
    emissiveIntensity: 0.78,
    roughness: 0.24,
    metalness: 0.06,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
  })
  const glassShell = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.128, 0.42, 4, 1, true), lanternGlassMat)
  glassShell.position.y = -0.395
  glassShell.rotation.y = Math.PI / 4
  lanternBody.add(glassShell)

  // 內部黃銅燭台、蠟燭與搖曳 3D 火苗
  const candleWax = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.048, 0.15, 10),
    new THREE.MeshStandardMaterial({ color: 0xf4e3be, roughness: 0.65, emissive: 0xffaa44, emissiveIntensity: 0.25 }),
  )
  candleWax.position.y = -0.51
  lanternBody.add(candleWax)

  const flameMat = new THREE.MeshBasicMaterial({ color: 0xfff3c2 })
  const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.13, 8), flameMat)
  flameMesh.position.y = -0.37
  lanternBody.add(flameMesh)

  const flameHaloMat = new THREE.SpriteMaterial({
    map: softGlowTex,
    color: 0xffae4a,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const flameHalo = new THREE.Sprite(flameHaloMat)
  flameHalo.scale.set(0.95, 0.95, 1)
  flameHalo.position.y = -0.38
  lanternBody.add(flameHalo)

  // 提燈內驅動的暖橙色陰影點光源（隨單擺實時移動光影！）
  const lanternLight = new THREE.PointLight(0xff9c3e, 14.5, 18, 1.55)
  lanternLight.castShadow = true
  lanternLight.shadow.mapSize.set(1024, 1024)
  lanternLight.shadow.bias = -0.0009
  lanternLight.shadow.normalBias = 0.02
  lanternLight.shadow.radius = 3.2
  lanternLight.position.set(0, -0.39, 0)
  lanternBody.add(lanternLight)

  // 雙軸阻尼單擺物理狀態
  const pendulum = {
    angleX: 0.07, // 左右擺角（繞 Z 軸）
    angleZ: 0.03, // 前後擺角（繞 X 軸）
    velX: 0.0,
    velZ: 0.0,
    yaw: 0.0,
    yawVel: 0.0,
    length: 0.68,
    gravity: 9.8,
    damping: 0.42,
  }

  function impulseLantern(ix: number, iz: number): void {
    pendulum.velX = clamp(pendulum.velX + ix, -2.4, 2.4)
    pendulum.velZ = clamp(pendulum.velZ + iz, -1.6, 1.6)
    pendulum.yawVel = clamp(pendulum.yawVel + ix * 0.45, -1.4, 1.4)
  }

  // ── 氛圍浮動暖塵微粒（穿過提燈光束的空氣感） ──
  const DUST_COUNT = 54
  const dustPos = new Float32Array(DUST_COUNT * 3)
  const dustPhases = new Float32Array(DUST_COUNT)
  const dustRng = mulberry32(31415)
  for (let i = 0; i < DUST_COUNT; i++) {
    dustPos[i * 3] = (dustRng() - 0.5) * 10.5
    dustPos[i * 3 + 1] = (dustRng() - 0.5) * 5.8
    dustPos[i * 3 + 2] = 0.35 + dustRng() * 3.0
    dustPhases[i] = dustRng() * Math.PI * 2
  }
  const dustGeo = new THREE.BufferGeometry()
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
  const dustMat = new THREE.PointsMaterial({
    map: softGlowTex,
    color: 0xffd38a,
    size: 0.11,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const dustPoints = new THREE.Points(dustGeo, dustMat)
  scene.add(dustPoints)

  // ═════════════════════════════════════════════════════════════════════════
  //  10. 非同步載入高清 PBR 寫實貼圖並平滑升級（Sobel 法線 ＋ 粗糙度圖）
  // ═════════════════════════════════════════════════════════════════════════

  const disposableExtraTextures: THREE.Texture[] = [oakAlbedoTexInit]

  void Promise.all([
    loadImageAsync(`${BOARD_ASSET_DIR}wood_oak_albedo.jpg`),
    loadImageAsync(`${BOARD_ASSET_DIR}wood_frame_albedo.jpg`),
    loadImageAsync(`${BOARD_ASSET_DIR}parchment_base.jpg`),
    loadImageAsync(`${BOARD_ASSET_DIR}guild_wall_bg.jpg`),
  ]).then(([oakImg, frameImg, parchmentImg, wallImg]) => {
    if (disposed) return

    // 升級 8 塊橫向橡木拼板（真貼圖 ＋ 即時 Sobel 法線 ＋ 粗糙度）
    if (oakImg) {
      const hdOakMaps = generatePbrMapsFromSource(oakImg, {
        size: 512,
        normalStrength: 3.1,
        roughMin: 0.72,
        roughMax: 0.96,
        wrapRepeat: true,
      })
      const baseHdTex = new THREE.Texture(oakImg)
      baseHdTex.colorSpace = THREE.SRGBColorSpace
      baseHdTex.wrapS = baseHdTex.wrapT = THREE.RepeatWrapping
      baseHdTex.anisotropy = maxAniso
      baseHdTex.needsUpdate = true
      disposableExtraTextures.push(baseHdTex)

      const oldNorm = oakMapsInit.normalMap
      const oldRough = oakMapsInit.roughnessMap

      plankMaterials.forEach((mat, idx) => {
        const oldMap = mat.map
        const sliceTex = baseHdTex.clone()
        sliceTex.needsUpdate = true
        sliceTex.repeat.set(1.0, 1 / PLANK_COUNT)
        sliceTex.offset.set(oldMap ? oldMap.offset.x : 0, (idx / PLANK_COUNT) % 1)
        mat.map = sliceTex
        mat.normalMap = hdOakMaps.normalMap
        mat.roughnessMap = hdOakMaps.roughnessMap
        mat.needsUpdate = true
        if (oldMap) disposeTexture(oldMap)
      })
      disposeTexture(oakAlbedoTexInit)
      disposeTexture(oldNorm)
      disposeTexture(oldRough)
    }

    // 升級四邊厚重木框、原木立柱與防雨木瓦（直向與橫向各自分別對齊木紋！）
    if (frameImg) {
      const hdV = new THREE.Texture(frameImg)
      hdV.colorSpace = THREE.SRGBColorSpace
      hdV.wrapS = hdV.wrapT = THREE.RepeatWrapping
      hdV.anisotropy = maxAniso
      hdV.needsUpdate = true
      const hdMapsV = generatePbrMapsFromSource(frameImg, {
        size: 512,
        normalStrength: 3.4,
        roughMin: 0.70,
        roughMax: 0.96,
        wrapRepeat: true,
      })

      const rotCanvas = createRotated90Canvas(frameImg, 512)
      const hdH = new THREE.CanvasTexture(rotCanvas)
      hdH.colorSpace = THREE.SRGBColorSpace
      hdH.wrapS = hdH.wrapT = THREE.RepeatWrapping
      hdH.anisotropy = maxAniso
      const hdMapsH = generatePbrMapsFromSource(rotCanvas, {
        size: 512,
        normalStrength: 3.4,
        roughMin: 0.70,
        roughMax: 0.96,
        wrapRepeat: true,
      })

      const oldV = frameMatV.map
      const oldVN = frameMatV.normalMap
      const oldVR = frameMatV.roughnessMap
      frameMatV.map = hdV
      frameMatV.normalMap = hdMapsV.normalMap
      frameMatV.roughnessMap = hdMapsV.roughnessMap
      frameMatV.needsUpdate = true

      const oldH = frameMatH.map
      const oldHN = frameMatH.normalMap
      const oldHR = frameMatH.roughnessMap
      frameMatH.map = hdH
      frameMatH.normalMap = hdMapsH.normalMap
      frameMatH.roughnessMap = hdMapsH.roughnessMap
      frameMatH.needsUpdate = true

      shingleMat.map = hdH
      shingleMat.normalMap = hdMapsH.normalMap
      shingleMat.roughnessMap = hdMapsH.roughnessMap
      shingleMat.needsUpdate = true

      disposeTexture(oldV)
      disposeTexture(oldVN)
      disposeTexture(oldVR)
      disposeTexture(oldH)
      disposeTexture(oldHN)
      disposeTexture(oldHR)
    }

    // 升級真實羊皮紙纖維底圖與紙張 bumpMap / roughnessMap，並即時重繪所有在架告示
    if (parchmentImg) {
      const oldPaperCanvas = parchmentSource
      parchmentSource = parchmentImg
      const hdPaperMaps = generatePbrMapsFromSource(parchmentImg, {
        size: 512,
        normalStrength: 1.5,
        roughMin: 0.85,
        roughMax: 0.98,
        includeBump: true,
      })
      disposeTexture(hdPaperMaps.normalMap)

      const oldBump = sharedPaperBumpMap
      const oldRough = sharedPaperRoughMap
      sharedPaperBumpMap = hdPaperMaps.bumpMap!
      sharedPaperRoughMap = hdPaperMaps.roughnessMap

      for (const ent of notices.values()) {
        renderNoticeCanvas(ent.canvas, ent.input, parchmentSource, ent.stampedRedrawn ? 1 : 0)
        ent.texture.needsUpdate = true
        ent.material.bumpMap = sharedPaperBumpMap
        ent.material.roughnessMap = sharedPaperRoughMap
        ent.material.needsUpdate = true
      }

      disposeTexture(oldBump)
      disposeTexture(oldRough)
      if (oldPaperCanvas instanceof HTMLCanvasElement) {
        oldPaperCanvas.width = 0
        oldPaperCanvas.height = 0
      }
    }

    // 升級溫暖公會大廳景深背景
    if (wallImg) {
      const blurredCanvas = createBlurredGuildBackdropCanvas(wallImg)
      const hdWallTex = new THREE.CanvasTexture(blurredCanvas)
      hdWallTex.colorSpace = THREE.SRGBColorSpace
      const oldWall = backdropMat.map
      backdropMat.map = hdWallTex
      backdropMat.needsUpdate = true
      disposeTexture(oldWall)
    }
  })

  // ═════════════════════════════════════════════════════════════════════════
  //  11. 委託告示集合、自適應自然錯落排布與 Verlet 軟體布料管理
  // ═════════════════════════════════════════════════════════════════════════

  const noticesGroup = new THREE.Group()
  boardGroup.add(noticesGroup)

  const notices = new Map<string, NoticeEntity>()
  let noticeOrder: string[] = []
  let selectedId: string | null = null
  let hoveredId: string | null = null

  function createNoticeEntity(input: BoardNoticeInput, slot: LayoutSlot): NoticeEntity {
    const seed = hashString(input.id)
    const rng = mulberry32(seed)
    const theme = resolveCategoryVisual(input)

    const canvas = createCanvas(NOTICE_CANVAS_W, NOTICE_CANVAS_H)
    renderNoticeCanvas(canvas, input, parchmentSource)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = maxAniso

    const geometry = new THREE.PlaneGeometry(slot.w, slot.h, CLOTH_SEG_X, CLOTH_SEG_Y)
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      bumpMap: sharedPaperBumpMap,
      bumpScale: 0.012,
      roughnessMap: sharedPaperRoughMap,
      roughness: 0.90,
      metalness: 0.01,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.30,
      depthWrite: true,
      emissive: new THREE.Color(0xffbd4a),
      emissiveMap: hoverRimGlowTex,
      emissiveIntensity: 0,
    })

    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    mesh.userData.noticeId = input.id
    noticesGroup.add(mesh)

    // 從 PlaneGeometry 初始化 6×8 = 48 個 Verlet 頂點（直接居於世界空間）
    const posAttr = geometry.attributes.position as THREE.BufferAttribute
    const verts: ClothVertex[] = []
    for (let r = 0; r < CLOTH_ROWS; r++) {
      for (let c = 0; c < CLOTH_COLS; c++) {
        const idx = r * CLOTH_COLS + c
        const lx = posAttr.getX(idx)
        const ly = posAttr.getY(idx)
        const rowNorm = r / CLOTH_SEG_Y
        const edgeDist = Math.abs(c / CLOTH_SEG_X - 0.5) * 2 // 中央 0, 兩邊 1
        // 紙張下緣與下角自然輕微向前翹起，營造真實羊皮紙貼放立體感
        const curlBias = Math.pow(rowNorm, 1.8) * (0.014 + edgeDist * (0.022 + rng() * 0.028))
        const pinned = r === 0 && (c === 2 || c === 3)
        const wp = computeLocalToWorld(slot.x, slot.y, slot.z, slot.tiltZ, slot.scale, lx, ly)
        const wz = wp.z + (pinned ? 0 : curlBias)
        verts.push({
          x: wp.x,
          y: wp.y,
          z: wz,
          px: wp.x,
          py: wp.y,
          pz: wz,
          restLocalX: lx,
          restLocalY: ly,
          pinned,
          curlBias,
          rowNorm,
        })
        posAttr.setXYZ(idx, wp.x, wp.y, wz)
      }
    }
    posAttr.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()

    // 建構結構（橫／縱）、剪切（對角）、抗彎（隔點）三類彈簧，賦予羊皮紙適度挺括感
    const springs: ClothSpring[] = []
    const addSpring = (r1: number, c1: number, r2: number, c2: number, stiffness: number) => {
      if (r2 < 0 || r2 >= CLOTH_ROWS || c2 < 0 || c2 >= CLOTH_COLS) return
      const a = r1 * CLOTH_COLS + c1
      const b = r2 * CLOTH_COLS + c2
      const va = verts[a]!
      const vb = verts[b]!
      const rest = Math.hypot(va.restLocalX - vb.restLocalX, va.restLocalY - vb.restLocalY)
      springs.push({ a, b, rest, stiffness })
    }

    for (let r = 0; r < CLOTH_ROWS; r++) {
      for (let c = 0; c < CLOTH_COLS; c++) {
        // 結構彈簧
        addSpring(r, c, r, c + 1, 0.92)
        addSpring(r, c, r + 1, c, 0.94)
        // 剪切彈簧（抗斜切拉長）
        addSpring(r, c, r + 1, c + 1, 0.78)
        addSpring(r, c, r + 1, c - 1, 0.78)
        // 抗彎彈簧（賦予紙張挺括感，不垂垮成濕布）
        addSpring(r, c, r, c + 2, 0.56)
        addSpring(r, c, r + 2, c, 0.58)
      }
    }

    // 3D 立體釘子／黃銅釘／火漆蠟封鈕扣
    const pin = createPinVisual(theme.pinKind, theme.waxRgb, ironMaps)
    const pinAnchor = computeLocalToWorld(slot.x, slot.y, slot.z, slot.tiltZ, slot.scale, 0, slot.h * 0.435)
    pin.basePos.set(pinAnchor.x, pinAnchor.y, pinAnchor.z + 0.008)
    pin.pos.copy(pin.basePos)
    pin.rot.set((rng() - 0.5) * 0.14, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.4)
    pin.group.position.copy(pin.pos)
    pin.group.rotation.copy(pin.rot)
    noticesGroup.add(pin.group)

    return {
      input,
      signature: noticeVisualSignature(input),
      mesh,
      geometry,
      material,
      canvas,
      texture,
      pin,
      width: slot.w,
      height: slot.h,
      anchorX: slot.x,
      anchorY: slot.y,
      baseZ: slot.z,
      tiltZ: slot.tiltZ,
      targetAnchorX: slot.x,
      targetAnchorY: slot.y,
      targetBaseZ: slot.z,
      targetTiltZ: slot.tiltZ,
      targetScale: slot.scale,
      currentScale: slot.scale,
      verts,
      springs,
      mode: 'board',
      modeTime: 0,
      hovered: false,
      hoverGlow: 0,
      dimFactor: input.highlighted === false ? 0.35 : 1.0,
    }
  }

  function disposeNoticeEntity(ent: NoticeEntity): void {
    noticesGroup.remove(ent.mesh)
    noticesGroup.remove(ent.pin.group)
    if (ent.stampRing) {
      noticesGroup.remove(ent.stampRing)
      ent.stampRing.geometry.dispose()
      disposeMaterial(ent.stampRing.material as THREE.Material)
      ent.stampRing = undefined
    }
    if (ent.stampParticles) {
      noticesGroup.remove(ent.stampParticles.points)
      ent.stampParticles.points.geometry.dispose()
      const pMat = ent.stampParticles.points.material as THREE.PointsMaterial
      pMat.map = null
      disposeMaterial(pMat)
      ent.stampParticles = undefined
    }
    ent.geometry.dispose()
    // 解除共享 paper bump/roughness/emissiveMap 引用避免誤釋放共享貼圖
    ent.material.bumpMap = null
    ent.material.roughnessMap = null
    ent.material.emissiveMap = null
    disposeMaterial(ent.material)
    ent.canvas.width = 0
    ent.canvas.height = 0
    // 解除 pin 材質對共享 ironMaps 的引用後再釋放
    ent.pin.group.traverse((child) => {
      const m = (child as THREE.Mesh).material
      if (m instanceof THREE.MeshStandardMaterial) {
        if (m.normalMap === ironMaps.normalMap) m.normalMap = null
        if (m.roughnessMap === ironMaps.roughnessMap) m.roughnessMap = null
      }
    })
    disposeObject3D(ent.pin.group)
    if (ent.tearResolve) {
      const fn = ent.tearResolve
      ent.tearResolve = undefined
      fn()
    }
    if (ent.stampResolve) {
      const fn = ent.stampResolve
      ent.stampResolve = undefined
      fn()
    }
  }

  interface LayoutSlot {
    x: number
    y: number
    z: number
    w: number
    h: number
    tiltZ: number
    scale: number
  }

  /** 自適應有機排布演算法（支援 1~24+ 張自然錯落貼滿木板） */
  function computeBoardLayout(list: BoardNoticeInput[]): Map<string, LayoutSlot> {
    const slots = new Map<string, LayoutSlot>()
    const count = list.length
    if (count === 0) return slots

    let cols = 4
    if (count <= 3) cols = count
    else if (count <= 8) cols = 4
    else if (count <= 15) cols = 5
    else if (count <= 20) cols = 5
    else cols = 6

    const rows = Math.ceil(count / cols)
    const usableW = BOARD_INNER_W - 0.65
    const usableH = BOARD_INNER_H - 0.50

    const cellW = usableW / Math.max(cols, 1)
    const cellH = usableH / Math.max(rows, 1)

    // 單張基準寬高（保持 512:660 ≈ 0.776 的羊皮紙黃金比例，張數多時適度微縮並允許微重疊）
    const baseW = clamp(Math.min(cellW * 0.92, cellH * 0.84 * 0.776), 0.92, 1.56)
    const baseH = baseW * (NOTICE_CANVAS_H / NOTICE_CANVAS_W)

    for (let idx = 0; idx < count; idx++) {
      const item = list[idx]!
      const r = Math.floor(idx / cols)
      const c = idx % cols
      const itemsInRow = r === rows - 1 ? count - r * cols : cols
      const rowSpanW = itemsInRow * cellW
      const rowLeft = -rowSpanW * 0.5 + cellW * 0.5

      const rng = mulberry32(hashString(item.id) ^ 0x51a7c3)
      // 每張紙帶確定性微尺寸變化、隨機歪斜角度（-0.145 ~ +0.145 rad）、自然位置抖動與層疊深度
      const specialBoost = item.isExam || item.isWorldBoss ? 1.07 : 1.0
      const wScale = (0.94 + rng() * 0.12) * specialBoost
      const hScale = (0.94 + rng() * 0.12) * specialBoost
      const w = baseW * wScale
      const h = baseH * hScale

      const jitterX = (rng() - 0.5) * Math.min(0.32, cellW * 0.24)
      const jitterY = (rng() - 0.5) * Math.min(0.24, cellH * 0.20)
      const tiltZ = (rng() - 0.5) * 0.29 // -0.145 ~ +0.145 rad

      const rawX = rowLeft + c * cellW + jitterX
      const rawY = ((rows - 1) * 0.5 - r) * Math.min(cellH, baseH * 0.96) + jitterY

      const maxX = BOARD_INNER_W * 0.5 - w * 0.52 - 0.08
      const maxY = BOARD_INNER_H * 0.5 - h * 0.52 - 0.08
      const x = clamp(rawX, -Math.max(0.2, maxX), Math.max(0.2, maxX))
      const y = clamp(rawY, -Math.max(0.2, maxY), Math.max(0.2, maxY))
      // 交錯 Z 深度（完全在木板表面 +0.022 以上，確保重疊不閃爍穿模）
      const z = BOARD_SURFACE_Z + 0.022 + ((idx % 5) * 0.0085) + (item.isExam || item.isWorldBoss ? 0.014 : 0)

      slots.set(item.id, {
        x,
        y,
        z,
        w,
        h,
        tiltZ,
        scale: item.highlighted === false ? 0.90 : 1.0,
      })
    }
    return slots
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  12. 鏡頭控制（自適應框景 ＋ 開場入鏡 ＋ 視差 ＋ 縮放 ＋ 拖拽平移）
  // ═════════════════════════════════════════════════════════════════════════

  let baseCamZ = 8.4
  function computeIdealCamZ(aspect: number): number {
    const vFovRad = THREE.MathUtils.degToRad(camera.fov)
    const halfTanV = Math.tan(vFovRad * 0.5)
    const halfTanH = halfTanV * Math.max(aspect, 0.45)
    // 確保整面木板 ＋ 原木立柱 ＋ 防雨檐 ＋ 搖曳提燈完整入鏡
    const needZForH = 3.55 / halfTanV
    const needZForW = 5.45 / halfTanH
    return clamp(Math.max(needZForH, needZForW), 6.8, 15.8)
  }
  baseCamZ = computeIdealCamZ(initW / initH)

  const camState = {
    zoomOffset: 0,
    targetZoomOffset: 0,
    panX: 0,
    panY: 0.08,
    targetPanX: 0,
    targetPanY: 0.08,
    parallaxX: 0,
    parallaxY: 0,
    pointerNdcX: 0,
    pointerNdcY: 0,
    introActive: false,
    introElapsed: 0,
    introDuration: 0.76,
  }

  camera.position.set(0, 0.08, baseCamZ)
  camera.lookAt(0, 0.05, 0)

  // 動態全域微風陣風增強（入場推鏡時掀起滿牆沙沙微風）
  let globalWindBoost = 0

  function triggerIntroSweepInternal(): void {
    camState.introActive = true
    camState.introElapsed = 0
    camState.targetZoomOffset = 0
    camState.targetPanX = 0
    camState.targetPanY = 0.08
    globalWindBoost = 1.65
    impulseLantern(0.58, 0.24)
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  13. 滑鼠／觸控互動：氣流拂紙、點選拔釘、右鍵／空白拖拽平移、雙擊復位
  // ═════════════════════════════════════════════════════════════════════════

  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2(99, 99)
  const prevPointerNdc = new THREE.Vector2(99, 99)
  let pointerInside = false
  let lastRustleAt = 0

  let isDragging = false
  let dragButton = -1
  let dragMoved = false
  let dragStartX = 0
  let dragStartY = 0
  let dragStartPanX = 0
  let dragStartPanY = 0

  function updatePointerFromEvent(e: PointerEvent): void {
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    prevPointerNdc.copy(pointerNdc)
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    camState.pointerNdcX = clamp(pointerNdc.x, -1, 1)
    camState.pointerNdcY = clamp(pointerNdc.y, -1, 1)
  }

  function raycastNotices(): { entity: NoticeEntity; point: THREE.Vector3 } | null {
    const pickables: THREE.Object3D[] = []
    for (const ent of notices.values()) {
      if (ent.mode === 'tearing' || ent.mode === 'stamping') continue
      pickables.push(ent.mesh)
    }
    if (pickables.length === 0) return null
    raycaster.setFromCamera(pointerNdc, camera)
    const hits = raycaster.intersectObjects(pickables, false)
    for (const hit of hits) {
      const id = hit.object.userData.noticeId as string | undefined
      if (!id) continue
      const ent = notices.get(id)
      if (ent) return { entity: ent, point: hit.point }
    }
    return null
  }

  function applyHoverAirImpulse(ent: NoticeEntity, hitPoint: THREE.Vector3, vx: number, vy: number): void {
    const speed = Math.hypot(vx, vy)
    if (speed < 0.002) return
    const clampedSpeed = Math.min(speed, 0.14)
    const radius = Math.max(ent.width, ent.height) * 0.62

    for (let i = 0; i < ent.verts.length; i++) {
      const v = ent.verts[i]!
      if (v.pinned && ent.mode === 'board') continue
      const dist = Math.hypot(v.x - hitPoint.x, v.y - hitPoint.y)
      if (dist > radius) continue
      const falloff = Math.cos((dist / radius) * Math.PI * 0.5)
      const weight = falloff * falloff * (0.28 + v.rowNorm * 0.72)
      // 在 Verlet 中，改變 prev 位置即等同施加精準速度衝量
      v.px -= vx * weight * 0.34
      v.py -= vy * weight * 0.24
      // 滑鼠快速劃過產生向外的空氣吸力翻角
      v.pz -= clampedSpeed * weight * 0.42
    }

    const now = performance.now()
    if (clampedSpeed > 0.015 && now - lastRustleAt > 280) {
      lastRustleAt = now
      callbacks.onPaperRustle?.()
    }
  }

  function setHoveredEntity(nextId: string | null): void {
    if (hoveredId === nextId) return
    if (hoveredId) {
      const prev = notices.get(hoveredId)
      if (prev) prev.hovered = false
    }
    hoveredId = nextId
    if (hoveredId) {
      const next = notices.get(hoveredId)
      if (next) {
        next.hovered = true
        const now = performance.now()
        if (now - lastRustleAt > 240) {
          lastRustleAt = now
          callbacks.onPaperRustle?.()
        }
      }
    }
    callbacks.onHover?.(hoveredId)
    renderer.domElement.style.cursor = isDragging ? 'grabbing' : hoveredId ? 'pointer' : 'grab'
  }

  function selectNoticeInternal(id: string | null, emitCallback: boolean): void {
    if (id !== null && !notices.has(id)) id = null
    if (selectedId === id) return

    // 先讓前一張選中紙飛回木板原位
    if (selectedId) {
      const prev = notices.get(selectedId)
      if (prev && prev.mode === 'selected') {
        prev.mode = 'returning'
        prev.modeTime = 0
      }
    }

    selectedId = id
    if (selectedId) {
      const next = notices.get(selectedId)
      if (next && next.mode !== 'tearing' && next.mode !== 'stamping') {
        next.mode = 'selected'
        next.modeTime = 0
        // 釋放釘點並給紙張一個優雅的初始離板微風感
        for (const v of next.verts) {
          v.pz -= 0.014 * (0.4 + v.rowNorm)
        }
        callbacks.onPinPull?.()
      }
    }

    if (emitCallback) {
      callbacks.onSelect(selectedId)
    }
  }

  const onPointerMove = (e: PointerEvent) => {
    if (disposed) return
    pointerInside = true
    const hadPrev = pointerNdc.x < 10
    updatePointerFromEvent(e)

    const dvx = hadPrev ? pointerNdc.x - prevPointerNdc.x : 0
    const dvy = hadPrev ? pointerNdc.y - prevPointerNdc.y : 0

    // 滑鼠移動輕輕吹動右上角提燈
    if (Math.abs(dvx) + Math.abs(dvy) > 0.002) {
      impulseLantern(dvx * 0.42, dvy * 0.16)
    }

    if (isDragging) {
      const dxPx = e.clientX - dragStartX
      const dyPx = e.clientY - dragStartY
      if (Math.hypot(dxPx, dyPx) > 6) dragMoved = true
      const panScale = (baseCamZ + camState.zoomOffset) * 0.00118
      camState.targetPanX = clamp(dragStartPanX - dxPx * panScale, -2.8, 2.8)
      camState.targetPanY = clamp(dragStartPanY + dyPx * panScale, -1.6, 1.7)
      renderer.domElement.style.cursor = 'grabbing'
      return
    }

    const hit = raycastNotices()
    if (hit) {
      setHoveredEntity(hit.entity.input.id)
      applyHoverAirImpulse(hit.entity, hit.point, dvx * 1.6, dvy * 1.6)
    } else {
      setHoveredEntity(null)
    }
  }

  const onPointerDown = (e: PointerEvent) => {
    if (disposed) return
    pointerInside = true
    updatePointerFromEvent(e)
    dragButton = e.button
    dragStartX = e.clientX
    dragStartY = e.clientY
    dragStartPanX = camState.targetPanX
    dragStartPanY = camState.targetPanY
    dragMoved = false

    const hit = raycastNotices()
    // 右鍵隨時可拖移視角；左鍵點在空白木板處也可拖移視角
    if (e.button === 2 || (e.button === 0 && !hit)) {
      isDragging = true
      renderer.domElement.style.cursor = 'grabbing'
    }
  }

  const onPointerUp = (e: PointerEvent) => {
    if (disposed) return
    const wasDragging = isDragging
    const moved = dragMoved
    const btn = dragButton
    isDragging = false
    dragButton = -1
    renderer.domElement.style.cursor = hoveredId ? 'pointer' : 'grab'

    if (btn !== 0 || moved) return
    updatePointerFromEvent(e)
    const hit = raycastNotices()
    if (hit) {
      const hitId = hit.entity.input.id
      if (selectedId !== hitId) {
        selectNoticeInternal(hitId, true)
      }
    } else if (!wasDragging || !moved) {
      // 點擊空白木板或背景時取消選中，讓告示飛回釘位
      if (selectedId !== null) {
        selectNoticeInternal(null, true)
      }
    }
  }

  const onPointerLeave = () => {
    pointerInside = false
    setHoveredEntity(null)
  }

  const onWheel = (e: WheelEvent) => {
    if (disposed) return
    e.preventDefault()
    const delta = clamp(e.deltaY, -120, 120) * 0.0055
    camState.targetZoomOffset = clamp(camState.targetZoomOffset + delta, -3.1, 1.8)
  }

  const onDblClick = (e: MouseEvent) => {
    if (disposed) return
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    }
    const hit = raycastNotices()
    if (!hit) {
      camState.targetZoomOffset = 0
      camState.targetPanX = 0
      camState.targetPanY = 0.08
    }
  }

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault()
  }

  const dom = renderer.domElement
  dom.addEventListener('pointermove', onPointerMove)
  dom.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointerup', onPointerUp)
  dom.addEventListener('pointerleave', onPointerLeave)
  dom.addEventListener('wheel', onWheel, { passive: false })
  dom.addEventListener('dblclick', onDblClick)
  dom.addEventListener('contextmenu', onContextMenu)

  // ResizeObserver 自適應容器寬高
  const handleResize = () => {
    if (disposed) return
    const w = Math.max(container.clientWidth, 160)
    const h = Math.max(container.clientHeight, 120)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    baseCamZ = computeIdealCamZ(w / h)
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null
  resizeObserver?.observe(container)

  // ═════════════════════════════════════════════════════════════════════════
  //  14. 物理模擬主步進：Verlet 布料 ＋ 單擺提燈 ＋ 拔釘／撕紙／蓋章動畫
  // ═════════════════════════════════════════════════════════════════════════

  const tmpCamForward = new THREE.Vector3()
  const tmpCamRight = new THREE.Vector3()
  const tmpCamUp = new THREE.Vector3()
  const tmpInspectCenter = new THREE.Vector3()
  let frameCounter = 0

  function stepPendulum(dt: number, elapsed: number): void {
    // 連續柔和穿堂風微推提燈
    const draftX = Math.sin(elapsed * 0.78) * 0.14 + Math.sin(elapsed * 1.92) * 0.06
    const draftZ = Math.cos(elapsed * 0.63 + 1.1) * 0.08
    const gOverL = pendulum.gravity / pendulum.length

    const accX = -gOverL * Math.sin(pendulum.angleX) - pendulum.damping * pendulum.velX + draftX
    const accZ = -gOverL * Math.sin(pendulum.angleZ) - pendulum.damping * pendulum.velZ + draftZ

    pendulum.velX += accX * dt
    pendulum.velZ += accZ * dt
    pendulum.angleX = clamp(pendulum.angleX + pendulum.velX * dt, -0.58, 0.58)
    pendulum.angleZ = clamp(pendulum.angleZ + pendulum.velZ * dt, -0.42, 0.42)

    pendulum.yawVel += (-2.2 * pendulum.yaw - 0.65 * pendulum.yawVel) * dt
    pendulum.yaw += pendulum.yawVel * dt

    lanternPivot.rotation.z = pendulum.angleX
    lanternPivot.rotation.x = pendulum.angleZ
    lanternPivot.rotation.y = pendulum.yaw

    // 燭火自然跳動與暖光微閃
    const flicker =
      Math.sin(elapsed * 11.4) * 0.055 +
      Math.sin(elapsed * 19.7 + 1.3) * 0.035 +
      Math.cos(elapsed * 6.2) * 0.045
    lanternLight.intensity = 14.5 + flicker * 14.0
    flameMesh.scale.set(1 + flicker * 0.5, 1 + flicker * 1.4, 1 + flicker * 0.5)
    flameMesh.rotation.z = -pendulum.angleX * 0.65 + Math.sin(elapsed * 9.5) * 0.08
    const haloScale = 0.92 + flicker * 0.55
    flameHalo.scale.set(haloScale, haloScale, 1)
    lanternGlassMat.emissiveIntensity = 0.76 + flicker * 0.8
  }

  function stepNoticeCloth(ent: NoticeEntity, dt: number, elapsed: number): void {
    ent.modeTime += dt

    // 平滑插值版面槽位（篩選或列表變更時不瞬移）
    const slotLerp = Math.min(1, dt * 8.5)
    ent.anchorX = lerp(ent.anchorX, ent.targetAnchorX, slotLerp)
    ent.anchorY = lerp(ent.anchorY, ent.targetAnchorY, slotLerp)
    ent.baseZ = lerp(ent.baseZ, ent.targetBaseZ, slotLerp)
    ent.tiltZ = lerp(ent.tiltZ, ent.targetTiltZ, slotLerp)
    ent.currentScale = lerp(ent.currentScale, ent.targetScale, slotLerp)

    // 篩選暗化與 Hover 暖金邊光
    const isSelected = ent.mode === 'selected'
    const otherFocused = selectedId !== null && selectedId !== ent.input.id
    const targetDim = ent.input.highlighted === false ? 0.44 : otherFocused ? 0.78 : 1.0
    ent.dimFactor = lerp(ent.dimFactor, targetDim, Math.min(1, dt * 9))
    const colVal = clamp(ent.dimFactor, 0.35, 1.0)
    ent.material.color.setRGB(colVal, colVal * (ent.input.highlighted === false ? 0.96 : 1), colVal * (ent.input.highlighted === false ? 0.91 : 1))

    const targetGlow = ent.mode === 'stamping'
      ? Math.max(0.22, (1 - ent.modeTime / 0.65) * 1.05)
      : isSelected
        ? 0.42
        : ent.hovered
          ? 0.72
          : 0.0
    ent.hoverGlow = lerp(ent.hoverGlow, targetGlow, Math.min(1, dt * 11))
    ent.material.emissiveIntensity = ent.hoverGlow
    if (ent.mode === 'stamping') {
      if (ent.material.emissiveMap !== null) {
        ent.material.emissiveMap = null
        ent.material.needsUpdate = true
      }
      ent.material.emissive.setHex(0xffb44c)
    } else {
      if (ent.material.emissiveMap !== hoverRimGlowTex) {
        ent.material.emissiveMap = hoverRimGlowTex
        ent.material.needsUpdate = true
      }
      ent.material.emissive.setHex(0xffbe4d)
    }

    const baseOpacity = ent.input.highlighted === false ? 0.74 : 1.0
    if (ent.mode !== 'tearing' && ent.mode !== 'stamping') {
      ent.material.opacity = lerp(ent.material.opacity, baseOpacity, Math.min(1, dt * 10))
      ent.material.depthWrite = ent.material.opacity > 0.92
    }

    // ── 圖釘物理更新 ──
    const pinAnchor = computeLocalToWorld(
      ent.anchorX,
      ent.anchorY,
      ent.baseZ,
      ent.tiltZ,
      ent.currentScale,
      0,
      ent.height * 0.435,
    )
    ent.pin.basePos.set(pinAnchor.x, pinAnchor.y, pinAnchor.z + 0.009)

    if (ent.pin.popped) {
      // 撕紙時圖釘按重力拋物線旋轉彈出掉落
      ent.pin.vel.y -= 14.5 * dt
      ent.pin.pos.addScaledVector(ent.pin.vel, dt)
      ent.pin.rot.x += ent.pin.angVel.x * dt
      ent.pin.rot.y += ent.pin.angVel.y * dt
      ent.pin.rot.z += ent.pin.angVel.z * dt
      ent.pin.group.position.copy(ent.pin.pos)
      ent.pin.group.rotation.copy(ent.pin.rot)
      const fadeScale = clamp(1 - Math.max(0, ent.modeTime - 0.35) / 0.30, 0, 1)
      ent.pin.group.scale.setScalar(Math.max(0.001, fadeScale))
    } else {
      const wantPull = ent.mode === 'selected' ? 1 : 0
      ent.pin.pullProgress = lerp(ent.pin.pullProgress, wantPull, Math.min(1, dt * 10.5))
      if (ent.pin.hammerBounce > 0) {
        ent.pin.hammerBounce = Math.max(0, ent.pin.hammerBounce - dt * 5.2)
      }
      const pullZ = ent.pin.pullProgress * 0.34 - Math.sin(ent.pin.hammerBounce * Math.PI) * 0.025
      const pullY = ent.pin.pullProgress * 0.14
      ent.pin.pos.set(ent.pin.basePos.x, ent.pin.basePos.y + pullY, ent.pin.basePos.z + pullZ)
      ent.pin.group.position.copy(ent.pin.pos)
      ent.pin.group.rotation.set(
        ent.pin.rot.x - ent.pin.pullProgress * 0.45,
        ent.pin.rot.y,
        ent.pin.rot.z,
      )
      const pScale = 1 - ent.pin.pullProgress * 0.35
      ent.pin.group.scale.setScalar(pScale)
      ent.pin.group.visible = ent.pin.pullProgress < 0.96
    }

    // ── Verlet 48 頂點核心物理步進 ──
    const verts = ent.verts
    const damping = ent.mode === 'tearing' ? 0.982 : 0.954
    const dt2 = dt * dt
    const windStrength = 1.0 + globalWindBoost

    if (ent.mode === 'selected') {
      // 拔釘飄至鏡頭前舒適閱覽位置（帶柔和呼吸擺動與微弧紙張立體感）
      camera.getWorldDirection(tmpCamForward)
      tmpCamRight.set(1, 0, 0).applyQuaternion(camera.quaternion)
      tmpCamUp.set(0, 1, 0).applyQuaternion(camera.quaternion)

      const inspectDist = clamp(2.62, 2.2, 3.1)
      tmpInspectCenter.copy(camera.position).addScaledVector(tmpCamForward, inspectDist)
      tmpInspectCenter.addScaledVector(tmpCamUp, 0.02 + Math.sin(elapsed * 1.9) * 0.015)

      // 目標大小：依視口自適應縮放，讓 512×660 文字極致清晰
      const inspectScale = clamp(1.38 / Math.max(ent.height, 0.8), 0.96, 1.48)
      const swayRoll = Math.sin(elapsed * 1.35) * 0.022
      const cosR = Math.cos(swayRoll)
      const sinR = Math.sin(swayRoll)

      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]!
        const lx = v.restLocalX * inspectScale
        const ly = v.restLocalY * inspectScale
        const rx = lx * cosR - ly * sinR
        const ry = lx * sinR + ly * cosR
        // 紙張微幅自然拱弧，受提燈與前光照出柔和紙面立體層次
        const gentleBow = (1 - (lx / (ent.width * inspectScale * 0.5 + 0.01)) ** 2) * 0.032
          + Math.sin(elapsed * 2.2 + v.rowNorm * 2.4) * 0.008 * v.rowNorm

        const tx = tmpInspectCenter.x + tmpCamRight.x * rx + tmpCamUp.x * ry - tmpCamForward.x * gentleBow
        const ty = tmpInspectCenter.y + tmpCamRight.y * rx + tmpCamUp.y * ry - tmpCamForward.y * gentleBow
        const tz = tmpInspectCenter.z + tmpCamRight.z * rx + tmpCamUp.z * ry - tmpCamForward.z * gentleBow

        const vx = (v.x - v.px) * 0.84
        const vy = (v.y - v.py) * 0.84
        const vz = (v.z - v.pz) * 0.84
        v.px = v.x
        v.py = v.y
        v.pz = v.z

        // 頂部比底角略先到達，使紙張飛向鏡頭時底部產生自然氣流拖尾飄動！
        const pullK = (185 - v.rowNorm * 45) * dt2
        v.x += vx + (tx - v.x) * pullK
        v.y += vy + (ty - v.y) * pullK
        v.z += vz + (tz - v.z) * pullK
      }
    } else if (ent.mode === 'returning') {
      // 取消選中：優雅飄回木板原位，到位後釘回圖釘並觸發 onPinHammer
      let maxErr = 0
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]!
        const wp = computeLocalToWorld(ent.anchorX, ent.anchorY, ent.baseZ, ent.tiltZ, ent.currentScale, v.restLocalX, v.restLocalY)
        const tz = wp.z + (v.pinned ? 0 : v.curlBias)

        const vx = (v.x - v.px) * 0.85
        const vy = (v.y - v.py) * 0.85
        const vz = (v.z - v.pz) * 0.85
        v.px = v.x
        v.py = v.y
        v.pz = v.z

        const pullK = (200 - v.rowNorm * 42) * dt2
        v.x += vx + (wp.x - v.x) * pullK
        v.y += vy + (wp.y - v.y) * pullK
        v.z += vz + (tz - v.z) * pullK

        const err = Math.hypot(wp.x - v.x, wp.y - v.y, tz - v.z)
        if (err > maxErr) maxErr = err
      }
      if (maxErr < 0.045 || ent.modeTime > 0.52) {
        ent.mode = 'board'
        ent.modeTime = 0
        ent.pin.hammerBounce = 1.0
        callbacks.onPinHammer?.()
      }
    } else if (ent.mode === 'tearing') {
      // 接取撕紙動畫（~650ms）：前 115ms 左上角仍扯住產生真實撕扯布料變形，隨後斜向下旋轉飛向玩家手中！
      const t = ent.modeTime
      if (!ent.tornScrapSpawned && t > 0.09) {
        ent.tornScrapSpawned = true
        const theme = resolveCategoryVisual(ent.input)
        spawnTornScrapOnBoard(
          ent.pin.basePos.x,
          ent.pin.basePos.y - 0.03,
          ent.baseZ + 0.005,
          rgbToHexNum(mixRgb(theme.washRgb, { r: 235, g: 220, b: 188 }, 0.35)),
          hashString(ent.input.id) + 777,
        )
      }

      const holdTopLeft = t < 0.115
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]!
        if (holdTopLeft && i === 2) {
          // 扯離瞬間頂部一角短暫掛住釘孔，拉出逼真紙面褶皺
          continue
        }
        const vx = (v.x - v.px) * damping
        const vy = (v.y - v.py) * damping
        const vz = (v.z - v.pz) * damping
        v.px = v.x
        v.py = v.y
        v.pz = v.z

        // 強力向下斜向扯力 ＋ 飛向鏡頭下方（玩家手中）
        const cornerBias = 0.65 + v.rowNorm * 0.95
        const ripX = (2.4 + (i % CLOTH_COLS) * 0.45) * cornerBias
        const ripY = (-16.8 - v.rowNorm * 5.2) * (t < 0.14 ? 1.4 : 1.0)
        const ripZ = (11.5 + Math.sin(t * 16 + v.rowNorm * 4) * 3.8) * cornerBias

        v.x += vx + ripX * dt2
        v.y += vy + ripY * dt2
        v.z += vz + ripZ * dt2
      }

      ent.material.opacity = clamp(1 - Math.max(0, t - 0.40) / 0.25, 0, 1)
      ent.material.depthWrite = false

      if (t >= 0.65) {
        const res = ent.tearResolve
        ent.tearResolve = undefined
        notices.delete(ent.input.id)
        noticeOrder = noticeOrder.filter((x) => x !== ent.input.id)
        if (selectedId === ent.input.id) selectedId = null
        if (hoveredId === ent.input.id) setHoveredEntity(null)
        disposeNoticeEntity(ent)
        res?.()
        return
      }
    } else if (ent.mode === 'stamping') {
      // 交付蓋章動畫（~650ms）：金紅火漆衝擊波震動 → 輕盈上揚化為金色光粒飄散！
      const t = ent.modeTime

      // 更新衝擊波光環
      if (ent.stampRing) {
        const p = clamp(t / 0.38, 0, 1)
        const ringScale = 0.25 + easeOutCubic(p) * 1.95
        ent.stampRing.scale.setScalar(ringScale)
        const rMat = ent.stampRing.material as THREE.MeshBasicMaterial
        rMat.opacity = clamp((1 - p) * 0.92, 0, 1)
      }

      // 紙張微震（前 220ms）隨後輕盈上浮飄散
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]!
        const vx = (v.x - v.px) * 0.90
        const vy = (v.y - v.py) * 0.90
        const vz = (v.z - v.pz) * 0.90
        v.px = v.x
        v.py = v.y
        v.pz = v.z

        if (t < 0.22) {
          const shake = Math.sin(t * 72 + i) * 6.5 * (1 - t / 0.22)
          v.x += vx + shake * 0.25 * dt2
          v.y += vy + shake * 0.25 * dt2
          v.z += vz + shake * dt2
        } else {
          // 輕盈上揚並略微向前飄散
          const lift = 6.2 + (i % 5) * 0.55
          const swirlX = Math.sin(t * 7 + i * 0.6) * 1.8
          v.x += vx + swirlX * dt2
          v.y += vy + lift * dt2
          v.z += vz + 2.8 * dt2
        }
      }

      // 更新金色光粒飄散
      if (ent.stampParticles) {
        const { points, positions, velocities } = ent.stampParticles
        const pMat = points.material as THREE.PointsMaterial
        const pActive = clamp((t - 0.14) / 0.51, 0, 1)
        pMat.opacity = t < 0.14 ? 0 : Math.sin(pActive * Math.PI) * 0.95
        if (t >= 0.14) {
          const count = positions.length / 3
          for (let k = 0; k < count; k++) {
            const idx3 = k * 3
            positions[idx3] = (positions[idx3] ?? 0) + (velocities[idx3] ?? 0) * dt
            positions[idx3 + 1] = (positions[idx3 + 1] ?? 0) + (velocities[idx3 + 1] ?? 0) * dt
            positions[idx3 + 2] = (positions[idx3 + 2] ?? 0) + (velocities[idx3 + 2] ?? 0) * dt
            velocities[idx3 + 1] = (velocities[idx3 + 1] ?? 0) + 1.4 * dt
          }
          const attr = points.geometry.attributes.position as THREE.BufferAttribute
          attr.needsUpdate = true
        }
      }

      ent.material.opacity = clamp(1 - Math.max(0, t - 0.24) / 0.36, 0, 1)
      ent.material.depthWrite = false

      if (t >= 0.65) {
        const res = ent.stampResolve
        ent.stampResolve = undefined
        notices.delete(ent.input.id)
        noticeOrder = noticeOrder.filter((x) => x !== ent.input.id)
        if (selectedId === ent.input.id) selectedId = null
        if (hoveredId === ent.input.id) setHoveredEntity(null)
        disposeNoticeEntity(ent)
        res?.()
        return
      }
    } else {
      // ── 釘在木板上的常態軟体物理：重力 ＋ 多頻動態穿堂風 ＋ 自然紙面微翹 ──
      const gravityY = -4.2
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]!
        const wp = computeLocalToWorld(ent.anchorX, ent.anchorY, ent.baseZ, ent.tiltZ, ent.currentScale, v.restLocalX, v.restLocalY)

        if (v.pinned) {
          v.x = wp.x
          v.y = wp.y
          v.z = wp.z
          v.px = wp.x
          v.py = wp.y
          v.pz = wp.z
          continue
        }

        const vx = (v.x - v.px) * damping
        const vy = (v.y - v.py) * damping
        const vz = (v.z - v.pz) * damping
        v.px = v.x
        v.py = v.y
        v.pz = v.z

        // 多頻動態穿堂風場（掠過整面木板形成波浪式飄動）
        const wave1 = Math.sin(v.x * 0.72 - elapsed * 1.55 + v.y * 0.35)
        const wave2 = Math.cos(v.x * 1.38 + elapsed * 2.45 - v.y * 0.62)
        const gustWave = Math.max(0, Math.sin(elapsed * 0.58 - v.x * 0.24))
        const breeze = (0.34 + 0.42 * wave1 + 0.22 * wave2 + 0.75 * gustWave) * windStrength

        const flutterScale = Math.pow(v.rowNorm, 1.3)
        // 羊皮紙輕微復原張力（維持紙張自然挺直與微翹弧度，不會塌成軟布）
        const restZ = wp.z + v.curlBias
        const restoreK = 14.5
        const fx = (wp.x - v.x) * restoreK + breeze * 0.32 * flutterScale
        const fy = gravityY * 0.26 + (wp.y - v.y) * (restoreK * 1.15)
        const fz = (restZ - v.z) * 18.0 + breeze * 1.38 * flutterScale

        v.x += vx + fx * dt2
        v.y += vy + fy * dt2
        v.z += vz + fz * dt2
      }
    }

    // ── 4 輪距離約束迭代（結構 ＋ 剪切 ＋ 抗彎彈簧）＋ 嚴格木板背面防穿模約束 ──
    const isBoardBound = ent.mode === 'board'
    const minSurfaceZ = Math.max(BOARD_SURFACE_Z + 0.015, ent.baseZ)
    const springScale = ent.mode === 'selected'
      ? clamp(1.38 / Math.max(ent.height, 0.8), 0.96, 1.48)
      : ent.currentScale
    const iterations = ent.mode === 'board' ? 4 : 3

    for (let iter = 0; iter < iterations; iter++) {
      for (let s = 0; s < ent.springs.length; s++) {
        const sp = ent.springs[s]!
        const va = verts[sp.a]!
        const vb = verts[sp.b]!
        const dx = vb.x - va.x
        const dy = vb.y - va.y
        const dz = vb.z - va.z
        const dist = Math.hypot(dx, dy, dz)
        if (dist < 1e-5) continue
        const targetDist = sp.rest * springScale
        const diff = ((dist - targetDist) / dist) * sp.stiffness
        const pinA = isBoardBound && va.pinned
        const pinB = isBoardBound && vb.pinned
        if (pinA && pinB) continue
        if (pinA) {
          vb.x -= dx * diff
          vb.y -= dy * diff
          vb.z -= dz * diff
        } else if (pinB) {
          va.x += dx * diff
          va.y += dy * diff
          va.z += dz * diff
        } else {
          const half = diff * 0.5
          va.x += dx * half
          va.y += dy * half
          va.z += dz * half
          vb.x -= dx * half
          vb.y -= dy * half
          vb.z -= dz * half
        }
      }

      // 木板背面防穿模約束：所有在架紙張頂點 Z 絕不會穿進木板（z >= baseZ >= BOARD_SURFACE_Z + 0.015）
      if (isBoardBound || ent.mode === 'returning') {
        for (let i = 0; i < verts.length; i++) {
          const v = verts[i]!
          if (v.z < minSurfaceZ) {
            v.z = minSurfaceZ
            if (v.pz < minSurfaceZ) v.pz = minSurfaceZ
          }
        }
      }
    }

    // 寫回頂點並即時重算平滑頂點法線，讓搖曳提燈在紙張折痕上即時流動光影！
    const posAttr = ent.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]!
      posAttr.setXYZ(i, v.x, v.y, v.z)
    }
    posAttr.needsUpdate = true
    ent.geometry.computeVertexNormals()

    // 定期同步包圍球，保證移動中與選中飄起時的 Raycaster 命中百分百準確
    if (ent.mode !== 'board' || frameCounter % 8 === 0) {
      ent.geometry.computeBoundingSphere()
    }
  }

  // ── 動畫主循環 ──
  let rafId = 0
  let lastTime = performance.now()
  let elapsed = 0

  const animate = (now: number) => {
    if (disposed) return
    rafId = window.requestAnimationFrame(animate)

    const rawDt = (now - lastTime) * 0.001
    lastTime = now
    const dt = clamp(rawDt, 0.001, 0.033)
    elapsed += dt
    frameCounter++

    // 全域入場微風平滑衰減
    if (globalWindBoost > 0.001) {
      globalWindBoost *= Math.exp(-dt * 2.1)
    } else {
      globalWindBoost = 0
    }

    // 1. 步進提燈雙軸阻尼單擺物理與搖曳暖光
    stepPendulum(dt, elapsed)

    // 2. 更新相機（入場推鏡 ＋ 滑鼠輕微立體視差 ＋ 縮放 ＋ 平移）
    const smoothK = Math.min(1, dt * 7.5)
    camState.zoomOffset = lerp(camState.zoomOffset, camState.targetZoomOffset, smoothK)
    camState.panX = lerp(camState.panX, camState.targetPanX, smoothK)
    camState.panY = lerp(camState.panY, camState.targetPanY, smoothK)

    const targetParaX = pointerInside ? camState.pointerNdcX * 0.26 : 0
    const targetParaY = pointerInside ? camState.pointerNdcY * 0.14 : 0
    camState.parallaxX = lerp(camState.parallaxX, targetParaX, Math.min(1, dt * 4.5))
    camState.parallaxY = lerp(camState.parallaxY, targetParaY, Math.min(1, dt * 4.5))

    const restingCamX = camState.panX + camState.parallaxX
    const restingCamY = camState.panY + camState.parallaxY
    const restingCamZ = clamp(baseCamZ + camState.zoomOffset, 4.2, 17.5)

    if (camState.introActive) {
      camState.introElapsed += dt
      const p = clamp(camState.introElapsed / camState.introDuration, 0, 1)
      const e = easeOutCubic(p)
      // 模擬冒險者推門走近公告欄前微微抬頭望去
      const startX = 0.36
      const startY = -0.82
      const startZ = baseCamZ + 2.65
      camera.position.set(
        lerp(startX, restingCamX, e),
        lerp(startY, restingCamY, e),
        lerp(startZ, restingCamZ, e),
      )
      camera.lookAt(
        lerp(0.08, camState.panX + camState.parallaxX * 0.25, e),
        lerp(0.32, camState.panY + camState.parallaxY * 0.25, e),
        0,
      )
      if (p >= 1) camState.introActive = false
    } else {
      camera.position.set(restingCamX, restingCamY, restingCamZ)
      camera.lookAt(
        camState.panX + camState.parallaxX * 0.25,
        camState.panY + camState.parallaxY * 0.25,
        0,
      )
    }

    // 3. 步進所有羊皮紙 Verlet 軟體布料與 3D 圖釘
    const snapshot = Array.from(notices.values())
    for (let i = 0; i < snapshot.length; i++) {
      stepNoticeCloth(snapshot[i]!, dt, elapsed)
    }

    // 4. 漂浮暖塵光粒緩慢隨氣流上升
    const dAttr = dustGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < DUST_COUNT; i++) {
      const ph = dustPhases[i] ?? 0
      let dx = dAttr.getX(i) + Math.sin(elapsed * 0.45 + ph) * 0.0022
      let dy = dAttr.getY(i) + 0.0032
      if (dy > 3.1) dy = -2.8
      if (dx > 5.4) dx = -5.4
      if (dx < -5.4) dx = 5.4
      dAttr.setXY(i, dx, dy)
    }
    dAttr.needsUpdate = true

    renderer.render(scene, camera)
  }

  rafId = window.requestAnimationFrame(animate)

  // ═════════════════════════════════════════════════════════════════════════
  //  15. 對外控制器 API 實作
  // ═════════════════════════════════════════════════════════════════════════

  const controller: QuestBoard3DController = {
    setNotices(list: BoardNoticeInput[]): void {
      if (disposed) return
      const nextIds = new Set(list.map((n) => n.id))
      const layout = computeBoardLayout(list)

      // 移除不在新列表中的紙張（正在播放撕紙／交付光粒消散動畫中的保留至播完）
      for (const [id, ent] of Array.from(notices.entries())) {
        if (!nextIds.has(id) && ent.mode !== 'tearing' && ent.mode !== 'stamping') {
          if (selectedId === id) selectedId = null
          if (hoveredId === id) setHoveredEntity(null)
          disposeNoticeEntity(ent)
          notices.delete(id)
        }
      }

      // 更新既有或新建紙張
      for (const item of list) {
        const slot = layout.get(item.id)
        if (!slot) continue
        const existing = notices.get(item.id)
        if (existing && existing.mode !== 'tearing' && existing.mode !== 'stamping') {
          const sig = noticeVisualSignature(item)
          existing.input = item
          existing.targetAnchorX = slot.x
          existing.targetAnchorY = slot.y
          existing.targetBaseZ = slot.z
          existing.targetTiltZ = slot.tiltZ
          existing.targetScale = slot.scale * (slot.w / Math.max(existing.width, 0.1))
          if (sig !== existing.signature) {
            existing.signature = sig
            renderNoticeCanvas(existing.canvas, item, parchmentSource)
            existing.texture.needsUpdate = true
          }
        } else if (!existing) {
          const created = createNoticeEntity(item, slot)
          notices.set(item.id, created)
        }
      }

      noticeOrder = list.map((n) => n.id)
    },

    selectNotice(id: string | null): void {
      if (disposed) return
      selectNoticeInternal(id, false)
    },

    playAcceptTear(id: string): Promise<void> {
      if (disposed) return Promise.resolve()
      const ent = notices.get(id)
      if (!ent || ent.mode === 'tearing' || ent.mode === 'stamping') {
        return Promise.resolve()
      }

      return new Promise<void>((resolve) => {
        ent.mode = 'tearing'
        ent.modeTime = 0
        ent.tearResolve = resolve
        ent.tornScrapSpawned = false

        // 3D 圖釘彈出（剛體拋物線旋轉飛落）
        ent.pin.popped = true
        ent.pin.group.visible = true
        ent.pin.vel.set(1.6 + Math.random() * 1.1, 3.6 + Math.random() * 1.2, 2.4 + Math.random() * 0.9)
        ent.pin.angVel.set(9.5, -7.2, 11.4)

        // 給紙張下角一個瞬時扯動初速度
        for (let i = 0; i < ent.verts.length; i++) {
          const v = ent.verts[i]!
          v.px -= (0.028 + v.rowNorm * 0.04)
          v.py += (0.045 + v.rowNorm * 0.06)
          v.pz -= (0.032 + v.rowNorm * 0.05)
        }

        impulseLantern(0.36, 0.16)
        callbacks.onTear?.()
      })
    },

    playTurnInStamp(id: string): Promise<void> {
      if (disposed) return Promise.resolve()
      const ent = notices.get(id)
      if (!ent || ent.mode === 'tearing' || ent.mode === 'stamping') {
        return Promise.resolve()
      }

      return new Promise<void>((resolve) => {
        ent.mode = 'stamping'
        ent.modeTime = 0
        ent.stampResolve = resolve
        ent.stampedRedrawn = true

        // 在羊皮紙面上亮起金紅火漆大印
        renderNoticeCanvas(ent.canvas, ent.input, parchmentSource, 1.0)
        ent.texture.needsUpdate = true

        // 計算當前紙面中心（無論正浮在鏡頭前或釘在木板上都能精準蓋印）
        const centerVert = ent.verts[Math.floor(CLOTH_VERTS / 2)]!
        const cx = centerVert.x
        const cy = centerVert.y
        const cz = centerVert.z + 0.08

        // 金紅火漆衝擊波光環
        const ringGeo = new THREE.RingGeometry(0.28, 0.42, 32)
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xffb848,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const ring = new THREE.Mesh(ringGeo, ringMat)
        ring.position.set(cx, cy, cz)
        ring.lookAt(camera.position)
        noticesGroup.add(ring)
        ent.stampRing = ring

        // 48 顆金色昇華光粒系統
        const pCount = 48
        const pPositions = new Float32Array(pCount * 3)
        const pVelocities = new Float32Array(pCount * 3)
        const pBaseAlphas = new Float32Array(pCount)
        const prng = mulberry32(hashString(ent.input.id) ^ 0xabcdef)
        for (let k = 0; k < pCount; k++) {
          const v = ent.verts[k % ent.verts.length]!
          pPositions[k * 3] = v.x + (prng() - 0.5) * 0.16
          pPositions[k * 3 + 1] = v.y + (prng() - 0.5) * 0.16
          pPositions[k * 3 + 2] = v.z + 0.04
          pVelocities[k * 3] = (prng() - 0.5) * 1.4
          pVelocities[k * 3 + 1] = 1.2 + prng() * 2.1
          pVelocities[k * 3 + 2] = 0.6 + prng() * 1.1
          pBaseAlphas[k] = 0.6 + prng() * 0.4
        }
        const pGeo = new THREE.BufferGeometry()
        pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3))
        const pMat = new THREE.PointsMaterial({
          map: softGlowTex,
          color: 0xffd772,
          size: 0.24,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
        const points = new THREE.Points(pGeo, pMat)
        noticesGroup.add(points)
        ent.stampParticles = { points, positions: pPositions, velocities: pVelocities, baseAlphas: pBaseAlphas }

        // 衝擊震顫初衝量
        for (const v of ent.verts) {
          v.pz += 0.038 * (0.6 + easeInOutQuad(1 - Math.abs(v.rowNorm - 0.5) * 2))
        }

        impulseLantern(-0.28, 0.20)
      })
    },

    setLocationTitle(locName: string, factionName: string, repValue: number): void {
      if (disposed) return
      renderLocationPlaqueCanvas(plaqueCanvas, locName, factionName, repValue)
      plaqueTex.needsUpdate = true
    },

    playIntroSweep(): void {
      if (disposed) return
      triggerIntroSweepInternal()
    },

    resetCamera(): void {
      if (disposed) return
      camState.introActive = false
      camState.targetZoomOffset = 0
      camState.targetPanX = 0
      camState.targetPanY = 0.08
    },

    dispose(): void {
      if (disposed) return
      disposed = true
      window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()

      dom.removeEventListener('pointermove', onPointerMove)
      dom.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      dom.removeEventListener('pointerleave', onPointerLeave)
      dom.removeEventListener('wheel', onWheel)
      dom.removeEventListener('dblclick', onDblClick)
      dom.removeEventListener('contextmenu', onContextMenu)

      // 釋放所有委託紙張、圖釘與進行中特效（並 resolve 未完成的 Promise）
      for (const ent of Array.from(notices.values())) {
        disposeNoticeEntity(ent)
      }
      notices.clear()
      noticeOrder = []

      // 釋放共享貼圖與畫布緩衝
      const seen = new Set<unknown>()
      disposeObject3D(scene, seen)
      disposeTexture(sharedPaperBumpMap, seen)
      disposeTexture(sharedPaperRoughMap, seen)
      disposeTexture(ironMaps.normalMap, seen)
      disposeTexture(ironMaps.roughnessMap, seen)
      disposeTexture(softGlowTex, seen)
      disposeTexture(hoverRimGlowTex, seen)
      disposeTexture(plaqueTex, seen)
      for (const tex of plankTextures) disposeTexture(tex, seen)
      for (const tex of disposableExtraTextures) disposeTexture(tex, seen)
      if (parchmentSource instanceof HTMLCanvasElement) {
        parchmentSource.width = 0
        parchmentSource.height = 0
      }
      plaqueCanvas.width = 0
      plaqueCanvas.height = 0

      disposeRenderer(renderer)
    },
  }

  return controller
}

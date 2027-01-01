// 《白鸛月報》真·3D 物理新聞紙引擎 ＋ 電影級酒館油燈光影 ＋ 超清復古活字排版渲染器
// - 桌台與對開物理結構：胡桃木酒館桌面（異步升級貼圖 ＋ 高精程序化兜底 ＋ Sobel 法線／粗糙度圖）
//   ＋ 左底頁（第 1 版）＋ 右底頁（第 4 版）＋ 48×32 高細分動態翻頁活頁（正面第 2 版／背面第 3 版）＋ 折疊紙疊側厚
// - 不可伸縮弧長積分柱面／圓錐捲頁運動學 ＋ 二階彈簧阻尼（拖拽掀角、慣性甩頁、懸停微掀紙角、開報 0.55s 彈性展平波紋）
// - 三點電影級油燈燭光光影（左上搖曳暖金 SpotLight 1024×1024 PCFSoftShadowMap ＋ 側面冷藍窗光補光 ＋ 暖環境反射 ＋ 浮動微塵）
// - 1200×1640×4 版復古歐洲活字印刷多欄排版離屏 Canvas 渲染 ＋ 精確 UV 命中區登記 ＋ 懸停／選中暖金聚焦框

import * as THREE from 'three'
import type { NewspaperArticle, NewspaperIssue } from '@/engine/worldNewsTypes'
import { playPageTurn, playPaperRustleLight, playPaperUnfold } from '@/fx/newspaperSfx'

// ═══════════════════════════════════════════════════════════════════════════
//  1. 對外公共契約
// ═══════════════════════════════════════════════════════════════════════════

export interface Newspaper3DCallbacks {
  onSpreadChange?: (spread: 0 | 1) => void
  onHoverArticle?: (article: NewspaperArticle | null) => void
  onSelectArticle?: (article: NewspaperArticle) => void
  onClickOutside?: () => void
}

// ═══════════════════════════════════════════════════════════════════════════
//  2. 幾何與排版常數
// ═══════════════════════════════════════════════════════════════════════════

const BASE_URL = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'
const NEWSPAPER_ASSET_DIR = `${BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`}assets/newspaper/`

/** 單頁 3D 世界尺寸（嚴格匹配 1200×1640 = 0.7317 寬高比，確保鉛字零拉伸） */
const PAGE_W = 2.62
const PAGE_H = 3.58
const BASE_STACK_Y = 0.022
const LEAF_CLEARANCE_Y = 0.016

/** 高細分翻頁活頁頂點數（48×32 段 = 1617 頂點） */
const LEAF_SEG_X = 48
const LEAF_SEG_Y = 32
const BASE_SEG_X = 24
const BASE_SEG_Y = 24

/** 單頁高解析度印刷排版畫布 */
const CANVAS_W = 1200
const CANVAS_H = 1640

const MIN_ZOOM = 1.0
const MAX_ZOOM = 1.75

const FONT_SERIF = "'Noto Serif TC', 'Noto Serif SC', 'PMingLiU', Georgia, serif"
const FONT_CALLIG = "'LXGW WenKai TC', 'Noto Serif TC', 'Noto Serif SC', serif"

const NO_LINE_START = new Set([
  '，', '。', '！', '？', '、', '；', '：', '」', '』', '）', '】', '》', '〉', '…', '—', '·', '・',
  ',', '.', '!', '?', ';', ':', ')', ']', '}', '％', '%',
])
const NO_LINE_END = new Set(['「', '『', '（', '【', '《', '〈', '(', '[', '{'])

// ═══════════════════════════════════════════════════════════════════════════
//  3. 數學與偽隨機工具
// ═══════════════════════════════════════════════════════════════════════════

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1)
  return t * t * (3 - 2 * t)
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

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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

/**
 * 真實對折新聞紙的靜止中縫微拱曲線（靠近中脊微微隆起、外邊緣自然貼合桌面）
 * @param uDist 距中縫歸一化距離 [0..1]
 * @param vNorm 縱向歸一化座標 [0..1]
 */
function restFoldArchY(uDist: number, vNorm: number): number {
  // 中脊處極淺折谷 + 距中脊 14%~38% 自然隆起 + 外緣微貼桌面 + 極輕微有機波浪
  const ridge = Math.sin(Math.pow(clamp(uDist, 0, 1), 0.72) * Math.PI) * 0.064
  const spineCrease = -0.011 * Math.exp(-uDist * 14)
  const edgeWave =
    Math.sin(vNorm * Math.PI * 2.1 + uDist * 1.4) * 0.0055 * smoothstep(0.18, 0.95, uDist)
  return Math.max(0.002, ridge + spineCrease + edgeWave + 0.006)
}

// ═══════════════════════════════════════════════════════════════════════════
//  4. 高精程序化 PBR 紋理生成器（無外部圖檔時零黑屏、高質感兜底）
// ═══════════════════════════════════════════════════════════════════════════

interface DeskPbrPack {
  normalMap: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
}

/** 3×3 Sobel 即時法線圖與粗糙度圖萃取 */
function buildSobelMapsFromSource(
  source: HTMLImageElement | HTMLCanvasElement,
  size: number,
  normalStrength: number,
  roughMin: number,
  roughMax: number,
): DeskPbrPack {
  const work = createCanvas(size, size)
  const wctx = work.getContext('2d')!
  wctx.drawImage(source, 0, 0, size, size)
  const src = wctx.getImageData(0, 0, size, size).data

  const lum = new Float32Array(size * size)
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const r = src[p] ?? 128
    const g = src[p + 1] ?? 128
    const b = src[p + 2] ?? 128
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

  const sample = (x: number, y: number): number => {
    const xx = (x + size) % size
    const yy = (y + size) % size
    return lum[yy * size + xx] ?? 0.5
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

      const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * normalStrength
      const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * normalStrength
      const gz = 1.0
      const invLen = 1 / Math.sqrt(gx * gx + gy * gy + gz * gz)

      const idx = (y * size + x) * 4
      nd[idx] = Math.round((-gx * invLen * 0.5 + 0.5) * 255)
      nd[idx + 1] = Math.round((-gy * invLen * 0.5 + 0.5) * 255)
      nd[idx + 2] = Math.round((gz * invLen * 0.5 + 0.5) * 255)
      nd[idx + 3] = 255

      const rough = clamp(lerp(roughMax, roughMin, mc), 0, 1)
      const rv = Math.round(rough * 255)
      rd[idx] = rv
      rd[idx + 1] = rv
      rd[idx + 2] = rv
      rd[idx + 3] = 255
    }
  }

  nctx.putImageData(normImg, 0, 0)
  rctx.putImageData(roughImg, 0, 0)

  const normalMap = new THREE.CanvasTexture(normCanvas)
  normalMap.wrapS = THREE.RepeatWrapping
  normalMap.wrapT = THREE.RepeatWrapping
  normalMap.needsUpdate = true

  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  roughnessMap.wrapS = THREE.RepeatWrapping
  roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.needsUpdate = true

  return { normalMap, roughnessMap }
}

/** 高精程序化酒館胡桃木拼接桌面紋理（1024×1024） */
function generateWalnutDeskCanvas(): HTMLCanvasElement {
  const size = 1024
  const c = createCanvas(size, size)
  const ctx = c.getContext('2d')!
  const rand = mulberry32(417093)

  // 基礎深烤胡桃木底色
  ctx.fillStyle = '#362115'
  ctx.fillRect(0, 0, size, size)

  const plankCount = 5
  const plankH = size / plankCount

  for (let p = 0; p < plankCount; p++) {
    const y0 = Math.floor(p * plankH)
    const h = Math.ceil(plankH)
    const toneShift = (rand() - 0.5) * 16

    // 單塊胡桃木板的橫向色溫漸層
    const grad = ctx.createLinearGradient(0, y0, size, y0 + h)
    grad.addColorStop(0, `rgb(${Math.round(54 + toneShift)}, ${Math.round(33 + toneShift * 0.65)}, ${Math.round(20 + toneShift * 0.45)})`)
    grad.addColorStop(0.45, `rgb(${Math.round(74 + toneShift)}, ${Math.round(45 + toneShift * 0.65)}, ${Math.round(26 + toneShift * 0.45)})`)
    grad.addColorStop(1, `rgb(${Math.round(48 + toneShift)}, ${Math.round(29 + toneShift * 0.65)}, ${Math.round(18 + toneShift * 0.45)})`)
    ctx.fillStyle = grad
    ctx.fillRect(0, y0, size, h)

    // 木紋年輪與山形導管絲路
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, y0, size, h)
    ctx.clip()

    const freqA = 0.004 + rand() * 0.003
    const phaseA = rand() * Math.PI * 2
    const knotX = size * (0.18 + rand() * 0.64)
    const knotY = y0 + h * (0.28 + rand() * 0.44)

    for (let s = 0; s < 145; s++) {
      const baseY = y0 + (s / 145) * h
      const dark = rand() > 0.35
      ctx.strokeStyle = dark
        ? `rgba(22, 11, 6, ${0.11 + rand() * 0.24})`
        : `rgba(128, 84, 46, ${0.06 + rand() * 0.12})`
      ctx.lineWidth = 0.6 + rand() * 2.1
      ctx.beginPath()
      for (let x = 0; x <= size; x += 24) {
        const dx = x - knotX
        const dy = baseY - knotY
        const dist = Math.sqrt(dx * dx + dy * dy * 4.5)
        const knotDeflect = Math.exp(-dist * 0.011) * (dy >= 0 ? 1 : -1) * 14
        const wave =
          Math.sin(x * freqA + phaseA + s * 0.14) * 5.2 +
          Math.sin(x * freqA * 2.7 + s * 0.35) * 1.8
        const yy = baseY + wave + knotDeflect
        if (x === 0) ctx.moveTo(x, yy)
        else ctx.lineTo(x, yy)
      }
      ctx.stroke()
    }

    // 細密胡桃木導管微孔
    for (let k = 0; k < 420; k++) {
      const px = rand() * size
      const py = y0 + rand() * h
      const pw = 6 + rand() * 24
      ctx.fillStyle = `rgba(16, 8, 4, ${0.12 + rand() * 0.18})`
      ctx.fillRect(px, py, pw, 1 + rand() * 1.1)
    }

    ctx.restore()

    // 拼板接縫暗槽與上油倒角微光
    if (p > 0) {
      ctx.fillStyle = 'rgba(12, 6, 3, 0.78)'
      ctx.fillRect(0, y0 - 1.5, size, 3.2)
      ctx.fillStyle = 'rgba(168, 118, 72, 0.14)'
      ctx.fillRect(0, y0 + 2, size, 1.5)
    }
  }

  // 酒館歲月痕跡：邊角極淡酒杯環印與桌面深暖包漿暗角
  ctx.save()
  ctx.strokeStyle = 'rgba(24, 12, 6, 0.2)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(size * 0.12, size * 0.84, 58, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  const vig = ctx.createRadialGradient(size * 0.45, size * 0.42, size * 0.15, size * 0.5, size * 0.5, size * 0.75)
  vig.addColorStop(0, 'rgba(255, 204, 130, 0.07)')
  vig.addColorStop(0.65, 'rgba(0, 0, 0, 0)')
  vig.addColorStop(1, 'rgba(10, 5, 2, 0.48)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, size, size)

  return c
}

/** 高精程序化泛黃古舊新聞紙底圖（1024×1024） */
function generateNewsprintAlbedoCanvas(): HTMLCanvasElement {
  const size = 1024
  const c = createCanvas(size, size)
  const ctx = c.getContext('2d')!
  const rand = mulberry32(990817)

  // 復古米黃新聞紙基調
  const baseGrad = ctx.createRadialGradient(size * 0.5, size * 0.48, size * 0.08, size * 0.5, size * 0.5, size * 0.72)
  baseGrad.addColorStop(0, '#eee4cc')
  baseGrad.addColorStop(0.7, '#e7dab9')
  baseGrad.addColorStop(1, '#d8c59e')
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, size, size)

  // 有機紙漿雲斑
  for (let i = 0; i < 65; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 45 + rand() * 140
    const g = ctx.createRadialGradient(x, y, 2, x, y, r)
    const warm = rand() > 0.45
    g.addColorStop(0, warm ? 'rgba(182, 152, 102, 0.075)' : 'rgba(252, 245, 226, 0.07)')
    g.addColorStop(1, 'rgba(182, 152, 102, 0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  // 手工抄紙橫向細簾紋（Laid Paper Wire Lines）
  ctx.fillStyle = 'rgba(138, 114, 78, 0.045)'
  for (let y = 0; y < size; y += 5) {
    ctx.fillRect(0, y, size, 1)
  }
  ctx.fillStyle = 'rgba(130, 106, 72, 0.035)'
  for (let x = 28; x < size; x += 68) {
    ctx.fillRect(x, 0, 1.2, size)
  }

  // 細微木漿纖維與年代褐色小斑點（Foxing）
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 2 + rand() * 9
    const ang = rand() * Math.PI * 2
    ctx.strokeStyle = rand() > 0.25 ? 'rgba(116, 92, 60, 0.14)' : 'rgba(255, 250, 236, 0.22)'
    ctx.lineWidth = 0.65
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  for (let i = 0; i < 240; i++) {
    const x = rand() * size
    const y = rand() * size
    const rad = 0.6 + rand() * 1.9
    ctx.fillStyle = `rgba(122, 86, 46, ${0.06 + rand() * 0.12})`
    ctx.beginPath()
    ctx.arc(x, y, rad, 0, Math.PI * 2)
    ctx.fill()
  }

  return c
}

/** 高精程序化紙漿纖維與折痕凹凸貼圖（1024×1024） */
function generateNewsprintBumpCanvas(): HTMLCanvasElement {
  const size = 1024
  const c = createCanvas(size, size)
  const ctx = c.getContext('2d')!
  const rand = mulberry32(314159)

  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, size, size)

  // 緩慢起伏的紙面張力波紋
  for (let i = 0; i < 42; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 60 + rand() * 160
    const g = ctx.createRadialGradient(x, y, 4, x, y, r)
    const bright = rand() > 0.5
    g.addColorStop(0, bright ? 'rgba(180, 180, 180, 0.16)' : 'rgba(84, 84, 84, 0.16)')
    g.addColorStop(1, 'rgba(128, 128, 128, 0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  // 細微抄紙橫向簾紋
  for (let y = 0; y < size; y += 5) {
    ctx.fillStyle = y % 10 === 0 ? 'rgba(165,165,165,0.16)' : 'rgba(98,98,98,0.12)'
    ctx.fillRect(0, y, size, 1.5)
  }

  // 精細木漿短纖維顆粒
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 2 + rand() * 7
    const ang = rand() * Math.PI * 2
    const v = rand() > 0.5 ? 195 : 70
    ctx.strokeStyle = `rgba(${v}, ${v}, ${v}, 0.24)`
    ctx.lineWidth = 0.85
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  // 報紙中線輕微水平摺痕（如同剛從報童書袋裡對折取出）
  const creaseY = size * 0.5
  const cg = ctx.createLinearGradient(0, creaseY - 14, 0, creaseY + 14)
  cg.addColorStop(0, 'rgba(128,128,128,0)')
  cg.addColorStop(0.42, 'rgba(68,68,68,0.34)')
  cg.addColorStop(0.54, 'rgba(196,196,196,0.36)')
  cg.addColorStop(1, 'rgba(128,128,128,0)')
  ctx.fillStyle = cg
  ctx.fillRect(0, creaseY - 14, size, 28)

  return c
}

/** 復古銅版木刻《白鸛徽章》程序化插畫兜底（380×200） */
function generateStorkWoodcutCanvas(): HTMLCanvasElement {
  const w = 380
  const h = 200
  const c = createCanvas(w, h)
  const ctx = c.getContext('2d')!

  // 透明米白底（之後會以 multiply 混合到報紙紙面上）
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)

  const cx = w * 0.5
  const cy = h * 0.56

  ctx.save()
  ctx.strokeStyle = '#251a11'
  ctx.fillStyle = '#251a11'

  // 1. 銅版雕線光芒背景
  ctx.lineWidth = 1.15
  for (let i = -9; i <= 9; i++) {
    const ang = -Math.PI * 0.5 + i * 0.145
    const r0 = 32
    const r1 = i % 2 === 0 ? 84 : 66
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0)
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1)
    ctx.stroke()
  }

  // 2. 橢圓桂冠徽框
  ctx.lineWidth = 2.2
  ctx.beginPath()
  ctx.ellipse(cx, cy + 2, 128, 66, 0, 0.18, Math.PI - 0.18)
  ctx.stroke()
  ctx.lineWidth = 1.1
  ctx.beginPath()
  ctx.ellipse(cx, cy + 2, 121, 59, 0, 0.22, Math.PI - 0.22)
  ctx.stroke()

  // 左右對稱月桂葉片
  for (const side of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const t = k / 5
      const lx = cx + side * (56 + t * 66)
      const ly = cy + 56 - t * 44
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(side * (-0.35 - t * 0.55))
      ctx.beginPath()
      ctx.ellipse(0, 0, 11, 4.2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  // 3. 展翅飛翔的白鸛剪影與羽翼刻線
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#1f150d'
  ctx.lineWidth = 2.5

  // 左翼
  ctx.beginPath()
  ctx.moveTo(cx - 12, cy - 4)
  ctx.bezierCurveTo(cx - 48, cy - 58, cx - 102, cy - 52, cx - 134, cy - 18)
  ctx.bezierCurveTo(cx - 98, cy - 10, cx - 64, cy + 4, cx - 22, cy + 8)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // 右翼
  ctx.beginPath()
  ctx.moveTo(cx + 12, cy - 4)
  ctx.bezierCurveTo(cx + 48, cy - 58, cx + 102, cy - 52, cx + 134, cy - 18)
  ctx.bezierCurveTo(cx + 98, cy - 10, cx + 64, cy + 4, cx + 22, cy + 8)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // 翼羽木刻陰影排線
  ctx.lineWidth = 1.35
  for (const side of [-1, 1]) {
    for (let f = 0; f < 5; f++) {
      const bx = cx + side * (28 + f * 18)
      const by = cy - 16 - f * 3
      ctx.beginPath()
      ctx.moveTo(bx, by)
      ctx.quadraticCurveTo(bx + side * 14, by + 10, bx + side * 22, by + 16)
      ctx.stroke()
    }
  }

  // 鸛身、修長脖頸與長喙
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.ellipse(cx, cy + 4, 24, 13, -0.08, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  // 尾羽（深黑鸛尾特徵）
  ctx.fillStyle = '#251a11'
  ctx.beginPath()
  ctx.moveTo(cx - 22, cy + 5)
  ctx.lineTo(cx - 52, cy + 16)
  ctx.lineTo(cx - 44, cy + 23)
  ctx.lineTo(cx - 18, cy + 12)
  ctx.closePath()
  ctx.fill()

  // 修長曲頸與頭
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(cx + 16, cy - 2)
  ctx.quadraticCurveTo(cx + 32, cy - 26, cx + 24, cy - 42)
  ctx.quadraticCurveTo(cx + 18, cy - 48, cx + 12, cy - 42)
  ctx.quadraticCurveTo(cx + 20, cy - 26, cx + 6, cy - 6)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // 頭頂微小報館皇冠
  ctx.fillStyle = '#251a11'
  ctx.beginPath()
  ctx.moveTo(cx + 11, cy - 48)
  ctx.lineTo(cx + 13, cy - 57)
  ctx.lineTo(cx + 18, cy - 52)
  ctx.lineTo(cx + 22, cy - 59)
  ctx.lineTo(cx + 26, cy - 51)
  ctx.lineTo(cx + 28, cy - 47)
  ctx.closePath()
  ctx.fill()

  // 長喙與銜著的捲軸報簡
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.moveTo(cx + 24, cy - 41)
  ctx.lineTo(cx + 58, cy - 35)
  ctx.lineTo(cx + 24, cy - 36)
  ctx.stroke()

  // 喙銜報卷
  ctx.fillStyle = '#ffffff'
  ctx.lineWidth = 2
  roundedRectPath(ctx, cx + 44, cy - 34, 24, 13, 4)
  ctx.fill()
  ctx.stroke()
  // 捲軸紅封印小點
  ctx.fillStyle = '#8b241c'
  ctx.beginPath()
  ctx.arc(cx + 56, cy - 27.5, 3.3, 0, Math.PI * 2)
  ctx.fill()

  // 眼睛
  ctx.fillStyle = '#1f150d'
  ctx.beginPath()
  ctx.arc(cx + 21, cy - 41, 1.8, 0, Math.PI * 2)
  ctx.fill()

  // 底部古典絲帶銘文
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#251a11'
  ctx.lineWidth = 1.8
  roundedRectPath(ctx, cx - 54, cy + 44, 108, 22, 3)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#251a11'
  ctx.font = `700 13px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('STORK GAZETTE', cx, cy + 55.5)

  ctx.restore()
  return c
}

// ═══════════════════════════════════════════════════════════════════════════
//  5. 超清復古活字排版 Canvas 引擎（1200×1640 × 4 版 ＋ 精確 UV 命中區）
// ═══════════════════════════════════════════════════════════════════════════

interface ArticleHitRegion {
  page: 1 | 2 | 3 | 4
  article: NewspaperArticle
  px: number
  py: number
  pw: number
  ph: number
  u0: number
  v0: number
  u1: number
  v1: number
}

interface PageCanvasSlot {
  page: 1 | 2 | 3 | 4
  baseCanvas: HTMLCanvasElement
  displayCanvas: HTMLCanvasElement
  texture: THREE.CanvasTexture
  hits: ArticleHitRegion[]
  lastHighlightKey: string
}

interface NewspaperAssets {
  newsprintAlbedo: HTMLImageElement | HTMLCanvasElement
  newsprintBump: HTMLImageElement | HTMLCanvasElement
  storkWoodcut: HTMLImageElement | HTMLCanvasElement
}

function displayHeadline(a: NewspaperArticle): string {
  return (a.aiHeadline || a.headline || '無題簡訊').trim()
}

function displayBody(a: NewspaperArticle): string {
  return (a.aiBody || a.body || '').trim()
}

/** 精準 CJK ＋ 英文單詞混排斷行器（支援首字下沉前 N 行縮排與避頭尾標點） */
function wrapLetterpressText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  options?: { indentLines?: number; indentWidth?: number; maxLines?: number },
): string[] {
  const indentLines = options?.indentLines ?? 0
  const indentWidth = options?.indentWidth ?? 0
  const maxLines = options?.maxLines ?? 999
  const lines: string[] = []
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n')

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const raw = (paragraphs[pIdx] ?? '').trim()
    if (!raw) {
      if (lines.length > 0 && lines.length < maxLines) lines.push('')
      continue
    }

    // 拆分為 CJK 單字或連續拉丁單詞 token
    const tokens: string[] = []
    let latinBuf = ''
    for (const ch of raw) {
      if (/[A-Za-z0-9._+-]/.test(ch)) {
        latinBuf += ch
      } else {
        if (latinBuf) {
          tokens.push(latinBuf)
          latinBuf = ''
        }
        tokens.push(ch)
      }
    }
    if (latinBuf) tokens.push(latinBuf)

    let cur = ''
    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i] ?? ''
      const lineIdx = lines.length
      const availW = Math.max(40, maxWidth - (lineIdx < indentLines ? indentWidth : 0))
      const next = cur + tk
      if (cur && ctx.measureText(next).width > availW) {
        // 避頭標點處理：若當前符號不可置於行首，強行留在行尾
        if (tk.length === 1 && NO_LINE_START.has(tk)) {
          lines.push(next)
          cur = ''
        } else if (cur.length > 1 && NO_LINE_END.has(cur.slice(-1))) {
          const carried = cur.slice(-1)
          lines.push(cur.slice(0, -1))
          cur = carried + tk
        } else {
          lines.push(cur.trimEnd())
          cur = tk === ' ' ? '' : tk
        }
        if (lines.length >= maxLines) {
          const last = lines[maxLines - 1] ?? ''
          lines[maxLines - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : `${last}…`
          return lines
        }
      } else {
        cur = next
      }
    }
    if (cur) {
      lines.push(cur.trimEnd())
      if (lines.length >= maxLines) return lines
    }
  }
  return lines
}

function drawOrnamentalDivider(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  const cx = x + w * 0.5
  ctx.save()
  ctx.strokeStyle = 'rgba(42, 30, 19, 0.72)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(x + 8, y)
  ctx.lineTo(cx - 64, y)
  ctx.moveTo(cx + 64, y)
  ctx.lineTo(x + w - 8, y)
  ctx.stroke()

  ctx.fillStyle = '#312214'
  ctx.font = `600 18px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('❖  ✦  ❖', cx, y + 1)
  ctx.restore()
}

/** 斑駁朱紅木刻圓戳「✓ 已辦妥」或灰色過期印章 */
function drawArticleStatusStamp(
  ctx: CanvasRenderingContext2D,
  article: NewspaperArticle,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): void {
  if (article.status === 'done') {
    const cx = rx + rw - 72
    const cy = ry + Math.min(72, rh * 0.38)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-0.24)

    // 外雙圓印框
    ctx.strokeStyle = 'rgba(166, 30, 22, 0.84)'
    ctx.lineWidth = 4.2
    ctx.beginPath()
    ctx.arc(0, 0, 44, 0, Math.PI * 2)
    ctx.stroke()

    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(0, 0, 36, 0, Math.PI * 2)
    ctx.stroke()

    // 淡朱砂底暈
    ctx.fillStyle = 'rgba(178, 34, 24, 0.08)'
    ctx.beginPath()
    ctx.arc(0, 0, 43, 0, Math.PI * 2)
    ctx.fill()

    // 印文「✓ 已辦妥」
    ctx.fillStyle = 'rgba(162, 26, 18, 0.9)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `900 18px ${FONT_SERIF}`
    ctx.fillText('✓', 0, -16)
    ctx.font = `900 22px ${FONT_SERIF}`
    ctx.fillText('已辦妥', 0, 7)
    ctx.font = `700 10px ${FONT_SERIF}`
    ctx.fillText('STORK SEAL', 0, 26)

    // 模擬木刻印泥斑駁缺墨微點
    const rand = mulberry32(article.id.length * 997 + 17)
    ctx.fillStyle = 'rgba(235, 222, 194, 0.45)'
    for (let i = 0; i < 38; i++) {
      const a = rand() * Math.PI * 2
      const r = rand() * 44
      ctx.fillRect(Math.cos(a) * r, Math.sin(a) * r, 2.2, 1.8)
    }
    ctx.restore()
  } else if (article.status === 'expired' || article.status === 'invalidated') {
    const label = article.status === 'expired' ? '已 過 期' : '已 作 廢'
    const cx = rx + rw - 74
    const cy = ry + 48
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-0.18)
    ctx.strokeStyle = 'rgba(84, 78, 70, 0.72)'
    ctx.lineWidth = 3
    ctx.strokeRect(-50, -18, 100, 36)
    ctx.fillStyle = 'rgba(84, 78, 70, 0.8)'
    ctx.font = `800 20px ${FONT_SERIF}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 0, 1)
    ctx.restore()
  }
}

/** 已追蹤文章角上的金黃回形針／朱漆釘針 */
function drawTrackedPin(ctx: CanvasRenderingContext2D, rx: number, ry: number, rw: number): void {
  const px = rx + rw - 24
  const py = ry + 18
  ctx.save()
  ctx.translate(px, py)
  ctx.rotate(0.28)

  // 投射於紙面的細緻陰影
  ctx.fillStyle = 'rgba(28, 16, 8, 0.28)'
  ctx.beginPath()
  ctx.ellipse(4, 6, 13, 12, 0, 0, Math.PI * 2)
  ctx.fill()

  // 復古黃銅別針環
  ctx.strokeStyle = '#9c6e1e'
  ctx.lineWidth = 4.2
  roundedRectPath(ctx, -8, -18, 16, 42, 8)
  ctx.stroke()

  ctx.strokeStyle = '#f2cc6e'
  ctx.lineWidth = 1.6
  roundedRectPath(ctx, -7, -17, 14, 40, 7)
  ctx.stroke()

  // 頂端朱漆釘頭
  const g = ctx.createRadialGradient(-3, -4, 1, 0, 0, 11)
  g.addColorStop(0, '#ff8e78')
  g.addColorStop(0.55, '#b8291d')
  g.addColorStop(1, '#5d120c')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, 10.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#d9a441'
  ctx.lineWidth = 1.6
  ctx.stroke()

  ctx.restore()
}

/** 繪製新聞紙基底、極淡背面油墨透印、中縫裝訂陰影、校對準星與版框 */
function drawPageSubstrate(
  ctx: CanvasRenderingContext2D,
  page: 1 | 2 | 3 | 4,
  issue: NewspaperIssue,
  assets: NewspaperAssets,
): void {
  // 1. 鋪設高精新聞紙底紋
  ctx.drawImage(assets.newsprintAlbedo, 0, 0, CANVAS_W, CANVAS_H)

  // 2. 極淡背面鉛字透印感（2.4% 透明度模擬薄新聞紙真實油墨微透）
  ctx.save()
  ctx.fillStyle = 'rgba(42, 32, 22, 0.024)'
  for (let col = 0; col < 2; col++) {
    const bx = 76 + col * 544
    for (let row = 0; row < 28; row++) {
      const by = 140 + row * 48
      const w = 440 + ((row * 37 + col * 73) % 70)
      ctx.fillRect(bx, by, w, 12)
    }
  }
  ctx.restore()

  // 3. 四邊歲月微焦暗角
  const edgeVig = ctx.createRadialGradient(
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    CANVAS_W * 0.34,
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    CANVAS_H * 0.68,
  )
  edgeVig.addColorStop(0, 'rgba(0,0,0,0)')
  edgeVig.addColorStop(1, 'rgba(98, 70, 36, 0.16)')
  ctx.fillStyle = edgeVig
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

  // 4. 中縫柔和裝訂折脊陰影（左頁第 1/3 版在右側；右頁第 2/4 版在左側）
  const isLeftPage = page === 1 || page === 3
  const gutterGrad = isLeftPage
    ? ctx.createLinearGradient(CANVAS_W - 115, 0, CANVAS_W, 0)
    : ctx.createLinearGradient(0, 0, 115, 0)
  if (isLeftPage) {
    gutterGrad.addColorStop(0, 'rgba(32, 20, 10, 0)')
    gutterGrad.addColorStop(0.75, 'rgba(32, 20, 10, 0.09)')
    gutterGrad.addColorStop(1, 'rgba(22, 13, 6, 0.26)')
    ctx.fillStyle = gutterGrad
    ctx.fillRect(CANVAS_W - 115, 0, 115, CANVAS_H)
  } else {
    gutterGrad.addColorStop(0, 'rgba(22, 13, 6, 0.26)')
    gutterGrad.addColorStop(0.25, 'rgba(32, 20, 10, 0.09)')
    gutterGrad.addColorStop(1, 'rgba(32, 20, 10, 0)')
    ctx.fillStyle = gutterGrad
    ctx.fillRect(0, 0, 115, CANVAS_H)
  }

  // 5. 印刷校對準星（Crop / Registration Marks）
  ctx.save()
  ctx.strokeStyle = 'rgba(46, 33, 22, 0.36)'
  ctx.lineWidth = 1.2
  const marks: Array<[number, number]> = [
    [28, 28],
    [CANVAS_W - 28, 28],
    [28, CANVAS_H - 28],
    [CANVAS_W - 28, CANVAS_H - 28],
  ]
  for (const [mx, my] of marks) {
    ctx.beginPath()
    ctx.moveTo(mx - 10, my)
    ctx.lineTo(mx + 10, my)
    ctx.moveTo(mx, my - 10)
    ctx.lineTo(mx, my + 10)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(mx, my, 4.5, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()

  // 6. 經典雙粗細印刷版框
  const padX = 48
  const padTop = 44
  const padBot = 50
  ctx.strokeStyle = '#241a10'
  ctx.lineWidth = 3.2
  ctx.strokeRect(padX, padTop, CANVAS_W - padX * 2, CANVAS_H - padTop - padBot)
  ctx.lineWidth = 1.1
  ctx.strokeRect(padX + 6, padTop + 6, CANVAS_W - (padX + 6) * 2, CANVAS_H - (padTop + 6) - (padBot + 6))

  // 7. 頁尾報館版權欄
  const footY = CANVAS_H - 26
  ctx.fillStyle = '#3c2c1c'
  ctx.font = `600 15px ${FONT_SERIF}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText(`《白鸛月報》總第 ${issue.issueNo} 期`, padX + 4, footY)
  ctx.textAlign = 'center'
  ctx.fillText('❦  埃隆迪亞大陸白鸛報館 · 活字印行  ❦', CANVAS_W * 0.5, footY)
  ctx.textAlign = 'right'
  ctx.fillText(`第 ${page} 版 / 共 4 版`, CANVAS_W - padX - 4, footY)
}

/** 繪製第 2~4 版書眉（Running Header） */
function drawRunningHeader(
  ctx: CanvasRenderingContext2D,
  page: 2 | 3 | 4,
  issue: NewspaperIssue,
  subtitle: string,
): number {
  const x = 68
  const w = CANVAS_W - 136
  const y = 78

  ctx.fillStyle = '#251a10'
  ctx.textBaseline = 'middle'
  ctx.font = `600 18px ${FONT_SERIF}`
  ctx.textAlign = 'left'
  ctx.fillText(`總第 ${issue.issueNo} 期 · ${issue.dateLabel}`, x, y)

  ctx.font = `800 26px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.fillText('《 白 鸛 月 報 》', CANVAS_W * 0.5, y)

  ctx.font = `700 18px ${FONT_SERIF}`
  ctx.textAlign = 'right'
  ctx.fillText(`第 ${page} 版 · ${subtitle}`, x + w, y)

  // 雙底線
  ctx.strokeStyle = '#241a10'
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.moveTo(x, y + 22)
  ctx.lineTo(x + w, y + 22)
  ctx.stroke()
  ctx.lineWidth = 1.0
  ctx.beginPath()
  ctx.moveTo(x, y + 27)
  ctx.lineTo(x + w, y + 27)
  ctx.stroke()

  return y + 44
}

/** 繪製實景互動文章卡片（第 2~4 版與第 1 版副欄通用），並精確登記 UV 命中區 */
function drawArticleCard(
  ctx: CanvasRenderingContext2D,
  page: 1 | 2 | 3 | 4,
  article: NewspaperArticle,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: {
    borderStyle?: 'solid' | 'dashed' | 'double' | 'ornate'
    accentColor?: string
    dropCap?: boolean
    columns?: 1 | 2
    hits: ArticleHitRegion[]
  },
): void {
  const accent = opts.accentColor ?? '#7f2419'
  const borderStyle = opts.borderStyle ?? 'solid'

  // 登記精確 UV 命中區
  opts.hits.push({
    page,
    article,
    px: x,
    py: y,
    pw: w,
    ph: h,
    u0: x / CANVAS_W,
    u1: (x + w) / CANVAS_W,
    v0: 1 - (y + h) / CANVAS_H,
    v1: 1 - y / CANVAS_H,
  })

  ctx.save()
  // 淡紙卡色差基底（增加報面分塊層次）
  ctx.fillStyle = article.binding ? 'rgba(252, 244, 224, 0.34)' : 'rgba(244, 234, 208, 0.2)'
  ctx.fillRect(x, y, w, h)

  // 邊框樣式
  ctx.strokeStyle = '#2d2014'
  if (borderStyle === 'dashed') {
    ctx.lineWidth = 2.0
    ctx.setLineDash([10, 6])
    ctx.strokeRect(x + 2, y + 2, w - 4, h - 4)
    ctx.setLineDash([])
    // 四角小剪報標記
    ctx.fillStyle = '#2d2014'
    ctx.font = `700 13px ${FONT_SERIF}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText('✂', x + 8, y + 4)
  } else if (borderStyle === 'double') {
    ctx.lineWidth = 2.4
    ctx.strokeRect(x + 2, y + 2, w - 4, h - 4)
    ctx.lineWidth = 1.0
    ctx.strokeRect(x + 7, y + 7, w - 14, h - 14)
  } else if (borderStyle === 'ornate') {
    ctx.lineWidth = 2.2
    ctx.strokeRect(x + 3, y + 3, w - 6, h - 6)
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.2
    ctx.strokeRect(x + 9, y + 9, w - 18, h - 18)
    // 四角裝飾星花
    ctx.fillStyle = accent
    ctx.font = `700 16px ${FONT_SERIF}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('✦', x + 18, y + 18)
    ctx.fillText('✦', x + w - 18, y + 18)
    ctx.fillText('✦', x + 18, y + h - 18)
    ctx.fillText('✦', x + w - 18, y + h - 18)
  } else {
    ctx.lineWidth = 1.6
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2)
  }

  const innerPad = borderStyle === 'ornate' ? 24 : 18
  const ix = x + innerPad
  const iw = w - innerPad * 2
  let cy = y + innerPad

  // 1. 黑底反白小欄目標籤條 ＋ 城鎮／綁定資訊
  const tagText = (article.tag || '快訊').trim()
  ctx.font = `700 17px ${FONT_SERIF}`
  const tagW = Math.min(iw * 0.55, ctx.measureText(tagText).width + 22)
  ctx.fillStyle = article.section === 'bounty_board' ? '#7a1f16' : '#241a10'
  ctx.fillRect(ix, cy, tagW, 28)
  ctx.fillStyle = '#f3e7ca'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(tagText, ix + tagW * 0.5, cy + 14.5)

  // 右側附加標籤（階級 / 商情倍率 / 城鎮）
  let rightMeta = article.locationName ? `📍 ${article.locationName}` : ''
  if (article.binding?.kind === 'guild_quest') {
    rightMeta = `${article.binding.rank} 級懸賞 · ${article.locationName ?? '公會'}`
  } else if (article.binding?.kind === 'market_opportunity') {
    const pct = Math.round((article.binding.mult - 1) * 100)
    const sign = pct >= 0 ? `+${pct}%` : `${pct}%`
    rightMeta = `特約行情 ${sign}`
  } else if (article.binding?.kind === 'npc_commission' && article.binding.visibility === 'hidden') {
    rightMeta = `暗號密託 · ${article.locationName ?? ''}`
  }
  if (rightMeta) {
    ctx.fillStyle = '#523820'
    ctx.font = `700 16px ${FONT_SERIF}`
    ctx.textAlign = 'right'
    ctx.fillText(rightMeta, ix + iw - (article.tracked ? 26 : 2), cy + 14.5)
  }
  cy += 38

  // 2. 標題（自動微調字級適配）
  const headline = displayHeadline(article)
  const headFontSize = w > 720 ? 32 : h < 280 ? 22 : 26
  ctx.fillStyle = '#1b120a'
  ctx.font = `900 ${headFontSize}px ${FONT_SERIF}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const headLines = wrapLetterpressText(ctx, headline, iw, { maxLines: 2 })
  for (const hl of headLines) {
    ctx.fillText(hl, ix, cy)
    cy += headFontSize * 1.24
  }

  // 副標題
  if (article.subhead && h > 250) {
    ctx.fillStyle = '#5a3e23'
    ctx.font = `600 17px ${FONT_CALLIG}`
    const subLines = wrapLetterpressText(ctx, article.subhead, iw, { maxLines: 1 })
    for (const sl of subLines) {
      ctx.fillText(sl, ix, cy + 2)
      cy += 24
    }
  }

  // 標題下方細分隔線
  ctx.strokeStyle = 'rgba(42, 28, 16, 0.45)'
  ctx.lineWidth = 1.1
  ctx.beginPath()
  ctx.moveTo(ix, cy + 4)
  ctx.lineTo(ix + iw, cy + 4)
  ctx.stroke()
  cy += 14

  // 預留底部狀態徽記空間
  const footerH = 34
  const bodyBottom = y + h - innerPad - footerH
  const availBodyH = Math.max(40, bodyBottom - cy)

  // 3. 正文排版（支援單欄／雙欄與首字下沉）
  const bodyText = displayBody(article)
  const bodyFontSize = h < 270 ? 18 : 20
  const lineH = Math.round(bodyFontSize * 1.44)
  ctx.fillStyle = '#251a10'
  ctx.font = `500 ${bodyFontSize}px ${FONT_SERIF}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'

  const useTwoCols = opts.columns === 2 && iw > 620
  if (useTwoCols) {
    const colGap = 28
    const colW = (iw - colGap) * 0.5
    const maxLinesPerCol = Math.max(2, Math.floor(availBodyH / lineH))

    let textToFlow = bodyText
    let dropLines = 0
    let dropW = 0
    if (opts.dropCap && bodyText.length > 2) {
      const firstChar = Array.from(bodyText)[0] ?? ''
      textToFlow = Array.from(bodyText).slice(1).join('')
      const capBox = Math.min(72, lineH * 2.55)
      drawDropCapBox(ctx, ix, cy + 2, capBox, firstChar, accent)
      dropLines = 3
      dropW = capBox + 12
    }

    const col1Lines = wrapLetterpressText(ctx, textToFlow, colW, {
      indentLines: dropLines,
      indentWidth: dropW,
      maxLines: maxLinesPerCol * 2,
    })

    const leftSlice = col1Lines.slice(0, maxLinesPerCol)
    for (let i = 0; i < leftSlice.length; i++) {
      const line = leftSlice[i] ?? ''
      const lx = i < dropLines ? ix + dropW : ix
      ctx.fillText(line, lx, cy + i * lineH)
    }

    // 欄間細線
    ctx.strokeStyle = 'rgba(42, 28, 16, 0.28)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(ix + colW + colGap * 0.5, cy)
    ctx.lineTo(ix + colW + colGap * 0.5, bodyBottom - 4)
    ctx.stroke()

    const rightSlice = col1Lines.slice(maxLinesPerCol, maxLinesPerCol * 2)
    const rx2 = ix + colW + colGap
    for (let i = 0; i < rightSlice.length; i++) {
      ctx.fillText(rightSlice[i] ?? '', rx2, cy + i * lineH)
    }
  } else {
    const maxLines = Math.max(2, Math.floor(availBodyH / lineH))
    let textToFlow = bodyText
    let dropLines = 0
    let dropW = 0
    if (opts.dropCap && bodyText.length > 2 && maxLines >= 4) {
      const firstChar = Array.from(bodyText)[0] ?? ''
      textToFlow = Array.from(bodyText).slice(1).join('')
      const capBox = Math.min(68, lineH * 2.4)
      drawDropCapBox(ctx, ix, cy + 2, capBox, firstChar, accent)
      dropLines = 3
      dropW = capBox + 12
    }

    const lines = wrapLetterpressText(ctx, textToFlow, iw, {
      indentLines: dropLines,
      indentWidth: dropW,
      maxLines,
    })
    for (let i = 0; i < lines.length; i++) {
      const lx = i < dropLines ? ix + dropW : ix
      ctx.fillText(lines[i] ?? '', lx, cy + i * lineH)
    }
  }

  // 4. 底部實景追蹤／狀態徽記列
  const footY = y + h - innerPad - 12
  ctx.strokeStyle = 'rgba(45, 32, 18, 0.22)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(ix, footY - 14)
  ctx.lineTo(ix + iw, footY - 14)
  ctx.stroke()

  ctx.font = `700 15px ${FONT_SERIF}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  let leftBadge = '❖ 點擊精讀詳情'
  if (article.tracked) {
    ctx.fillStyle = '#9c2519'
    leftBadge = '📌 已加入線索追蹤'
  } else if (article.binding) {
    ctx.fillStyle = '#6c471b'
    leftBadge = '📌 可追蹤實景線索'
  } else {
    ctx.fillStyle = '#5a4630'
  }
  ctx.fillText(leftBadge, ix, footY)

  // 右下狀態短簽
  ctx.textAlign = 'right'
  if (article.status === 'done') {
    ctx.fillStyle = '#9e2318'
    ctx.fillText('✓ 已辦妥', ix + iw, footY)
  } else if (article.status === 'active') {
    ctx.fillStyle = '#2f5d38'
    ctx.fillText('● 進行中', ix + iw, footY)
  } else if (article.statusNote) {
    ctx.fillStyle = '#63492c'
    ctx.fillText(article.statusNote.slice(0, 14), ix + iw, footY)
  } else if (article.binding?.kind === 'guild_quest') {
    ctx.fillStyle = '#7b4f14'
    ctx.fillText(`賞金 ${article.binding.rewardCc} 銅`, ix + iw, footY)
  }

  // 5. 追蹤別針與狀態印戳
  if (article.tracked) {
    drawTrackedPin(ctx, x, y, w)
  }
  drawArticleStatusStamp(ctx, article, x, y, w, h)
  ctx.restore()
}

/** 復古雕花首字下沉裝飾框（Drop Cap） */
function drawDropCapBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  char: string,
  accent: string,
): void {
  ctx.save()
  // 古羊皮雕板底色
  ctx.fillStyle = 'rgba(138, 36, 24, 0.08)'
  ctx.fillRect(x, y, size, size)

  ctx.strokeStyle = '#24190f'
  ctx.lineWidth = 2.6
  ctx.strokeRect(x, y, size, size)

  ctx.strokeStyle = accent
  ctx.lineWidth = 1.2
  ctx.strokeRect(x + 5, y + 5, size - 10, size - 10)

  // 四角雕花小點
  ctx.fillStyle = accent
  const d = 8.5
  for (const [dx, dy] of [
    [x + d, y + d],
    [x + size - d, y + d],
    [x + d, y + size - d],
    [x + size - d, y + size - d],
  ]) {
    ctx.beginPath()
    ctx.arc(dx, dy, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }

  // 下沉大字
  ctx.fillStyle = '#1b1109'
  ctx.font = `900 ${Math.round(size * 0.62)}px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(char, x + size * 0.5, y + size * 0.53)
  ctx.restore()
}

/** 繪製第 1 版：頭版報頭視覺巔峰 ＋ 頭條主文 ＋ 世態影響速覽條 ＋ 上月餘波 */
function renderPage1(
  ctx: CanvasRenderingContext2D,
  issue: NewspaperIssue,
  assets: NewspaperAssets,
  hits: ArticleHitRegion[],
): void {
  drawPageSubstrate(ctx, 1, issue, assets)

  const x = 66
  const w = CANVAS_W - 132
  let cy = 66

  // ── A. 報頭視覺巔峰（左耳框 · 銅版白鸛徽章與大報頭 · 右耳框）──
  // 頂部經典雙粗細飾線
  ctx.strokeStyle = '#1e150c'
  ctx.lineWidth = 4.2
  ctx.beginPath()
  ctx.moveTo(x, cy)
  ctx.lineTo(x + w, cy)
  ctx.stroke()
  ctx.lineWidth = 1.3
  ctx.beginPath()
  ctx.moveTo(x, cy + 6)
  ctx.lineTo(x + w, cy + 6)
  ctx.stroke()
  cy += 16

  const earW = 212
  const earH = 148
  const centerX = x + earW + 18
  const centerW = w - earW * 2 - 36

  // 左耳框：季節世態短簽
  ctx.save()
  ctx.strokeStyle = '#261b10'
  ctx.lineWidth = 2
  ctx.strokeRect(x, cy, earW, earH)
  ctx.lineWidth = 1
  ctx.strokeRect(x + 5, cy + 5, earW - 10, earH - 10)
  ctx.fillStyle = '#261b10'
  ctx.fillRect(x + 12, cy + 12, earW - 24, 24)
  ctx.fillStyle = '#efe3c5'
  ctx.font = `700 14px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('✦ 世 態 風 向 ✦', x + earW * 0.5, cy + 24.5)
  ctx.fillStyle = '#23170d'
  ctx.font = `800 21px ${FONT_SERIF}`
  const moodLines = wrapLetterpressText(ctx, issue.moodTag || '大陸安泰', earW - 28, { maxLines: 3 })
  moodLines.forEach((line, idx) => {
    ctx.fillText(line, x + earW * 0.5, cy + 64 + idx * 28)
  })
  ctx.restore()

  // 右耳框：天時曆法 ＋ 定價
  const rightEarX = x + w - earW
  ctx.save()
  ctx.strokeStyle = '#261b10'
  ctx.lineWidth = 2
  ctx.strokeRect(rightEarX, cy, earW, earH)
  ctx.lineWidth = 1
  ctx.strokeRect(rightEarX + 5, cy + 5, earW - 10, earH - 10)
  ctx.fillStyle = '#7a1f16'
  ctx.fillRect(rightEarX + 12, cy + 12, earW - 24, 24)
  ctx.fillStyle = '#f5e9ce'
  ctx.font = `700 14px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('☀ 天 時 曆 法 ☀', rightEarX + earW * 0.5, cy + 24.5)
  ctx.fillStyle = '#261a0e'
  ctx.font = `600 17px ${FONT_SERIF}`
  const weatherLines = wrapLetterpressText(ctx, issue.weatherNote || '風調雨順', earW - 26, { maxLines: 2 })
  weatherLines.forEach((line, idx) => {
    ctx.fillText(line, rightEarX + earW * 0.5, cy + 58 + idx * 24)
  })
  // 定價條
  ctx.strokeStyle = 'rgba(42, 28, 16, 0.5)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(rightEarX + 16, cy + earH - 36)
  ctx.lineTo(rightEarX + earW - 16, cy + earH - 36)
  ctx.stroke()
  ctx.fillStyle = '#5c3a18'
  ctx.font = `800 16px ${FONT_SERIF}`
  ctx.fillText('零售定價 · 2 白鸛', rightEarX + earW * 0.5, cy + earH - 20)
  ctx.restore()

  // 正中：銅版木刻白鸛徽章（以 multiply 融進紙紋）＋ 莊嚴大字《白 鸛 月 報》
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  const emblemW = 196
  const emblemH = 102
  ctx.drawImage(assets.storkWoodcut, centerX + (centerW - emblemW) * 0.5, cy - 8, emblemW, emblemH)
  ctx.restore()

  ctx.fillStyle = '#181009'
  ctx.font = `900 72px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('白  鸛  月  報', CANVAS_W * 0.5, cy + 124)

  cy += earH + 16

  // 報頭副題橫欄
  ctx.strokeStyle = '#20160d'
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.moveTo(x, cy)
  ctx.lineTo(x + w, cy)
  ctx.stroke()

  ctx.fillStyle = '#2a1d11'
  ctx.font = `700 18px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(
    `埃隆迪亞大陸全境發行  ·  爐火公報  ·  總第 ${issue.issueNo} 期  ·  ${issue.dateLabel}`,
    CANVAS_W * 0.5,
    cy + 19,
  )

  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(x, cy + 36)
  ctx.lineTo(x + w, cy + 36)
  ctx.stroke()
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.moveTo(x, cy + 41)
  ctx.lineTo(x + w, cy + 41)
  ctx.stroke()
  cy += 58

  // ── B. 頭版頭條主新聞與副欄 ──
  const page1Articles = issue.articles.filter((a) => a.page === 1)
  const lead =
    page1Articles.find((a) => a.section === 'front_headline') ??
    page1Articles[0] ??
    issue.articles[0]
  const secondary = page1Articles.filter((a) => a.id !== lead?.id)

  const bottomLimit = CANVAS_H - 68
  const secondaryAreaH = secondary.length > 0 ? Math.min(430, secondary.length === 1 ? 375 : 410) : 0
  const leadBoxH = bottomLimit - cy - (secondaryAreaH > 0 ? secondaryAreaH + 28 : 0)

  if (lead) {
    const lx = x
    const ly = cy
    const lw = w
    // 無副頭條且正文較短時預留底部精緻報館啟事框，杜絕創刊號頭版下方大塊留白
    const shortLead = secondary.length === 0 && displayBody(lead).length < 220
    const lh = shortLead ? Math.min(Math.max(460, leadBoxH * 0.62), 680) : Math.max(360, leadBoxH)

    // 登記頭版頭條命中區
    hits.push({
      page: 1,
      article: lead,
      px: lx,
      py: ly,
      pw: lw,
      ph: lh,
      u0: lx / CANVAS_W,
      u1: (lx + lw) / CANVAS_W,
      v0: 1 - (ly + lh) / CANVAS_H,
      v1: 1 - ly / CANVAS_H,
    })

    let ty = ly + 4
    // 暗紅朱砂頭條印章 ＋ 發生地點
    const stampLabel = lead.tag || '頭版頭條'
    ctx.save()
    ctx.font = `900 20px ${FONT_SERIF}`
    const stW = Math.max(106, ctx.measureText(stampLabel).width + 28)
    ctx.fillStyle = '#8b1f16'
    ctx.fillRect(lx, ty, stW, 34)
    ctx.strokeStyle = '#f2dfb8'
    ctx.lineWidth = 1.4
    ctx.strokeRect(lx + 3, ty + 3, stW - 6, 28)
    ctx.fillStyle = '#f7ecd3'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(stampLabel, lx + stW * 0.5, ty + 17.5)

    if (lead.locationName) {
      ctx.fillStyle = '#5c3c1e'
      ctx.font = `700 19px ${FONT_SERIF}`
      ctx.textAlign = 'left'
      ctx.fillText(`【本報特派 · ${lead.locationName}急電】`, lx + stW + 16, ty + 18)
    }
    ctx.restore()
    ty += 46

    // 通欄黑體大標題（自動匹配 1~2 行最佳視覺衝擊力）
    const hlText = displayHeadline(lead)
    let hlSize = hlText.length > 18 ? 48 : 58
    ctx.fillStyle = '#150d07'
    ctx.font = `900 ${hlSize}px ${FONT_SERIF}`
    let hlLines = wrapLetterpressText(ctx, hlText, lw - 8, { maxLines: 2 })
    if (hlLines.length > 2) {
      hlSize = 44
      ctx.font = `900 ${hlSize}px ${FONT_SERIF}`
      hlLines = wrapLetterpressText(ctx, hlText, lw - 8, { maxLines: 2 })
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const line of hlLines) {
      ctx.fillText(line, lx + lw * 0.5, ty)
      ty += hlSize * 1.2
    }

    // 副題導語
    if (lead.subhead) {
      ctx.fillStyle = '#4e351d'
      ctx.font = `700 22px ${FONT_CALLIG}`
      ctx.textAlign = 'center'
      ctx.fillText(`—— ${lead.subhead} ——`, lx + lw * 0.5, ty + 4)
      ty += 34
    }

    // 標題下雙細線
    ctx.strokeStyle = '#2d2013'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(lx + 24, ty + 6)
    ctx.lineTo(lx + lw - 24, ty + 6)
    ctx.stroke()
    ty += 22

    // 預留「世態影響速覽條」底部區塊
    const badges = lead.modifierBadges ?? []
    const badgeStripH = badges.length > 0 ? 84 : 34
    const bodyEndY = ly + lh - badgeStripH - 12
    const bodyH = Math.max(120, bodyEndY - ty)

    // 首字下沉（Drop Cap）＋ 雙欄精排正文
    const bodyStr = displayBody(lead)
    const chars = Array.from(bodyStr)
    const dropChar = chars[0] ?? '白'
    const restText = chars.slice(1).join('')

    const colGap = 36
    const colW = (lw - colGap) * 0.5
    const bodyFont = 22
    const bodyLH = 33
    const dropBoxSize = 96

    drawDropCapBox(ctx, lx, ty + 2, dropBoxSize, dropChar, '#8b1f16')

    ctx.fillStyle = '#20160d'
    ctx.font = `500 ${bodyFont}px ${FONT_SERIF}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'

    const maxPerCol = Math.max(4, Math.floor(bodyH / bodyLH))
    const allLines = wrapLetterpressText(ctx, restText, colW, {
      indentLines: 3,
      indentWidth: dropBoxSize + 14,
      maxLines: maxPerCol * 2,
    })

    const col1 = allLines.slice(0, maxPerCol)
    for (let i = 0; i < col1.length; i++) {
      const tx = i < 3 ? lx + dropBoxSize + 14 : lx
      ctx.fillText(col1[i] ?? '', tx, ty + i * bodyLH)
    }

    // 欄間垂直細線
    ctx.strokeStyle = 'rgba(42, 28, 16, 0.35)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(lx + colW + colGap * 0.5, ty)
    ctx.lineTo(lx + colW + colGap * 0.5, bodyEndY - 6)
    ctx.stroke()

    const col2 = allLines.slice(maxPerCol, maxPerCol * 2)
    const col2X = lx + colW + colGap
    for (let i = 0; i < col2.length; i++) {
      ctx.fillText(col2[i] ?? '', col2X, ty + i * bodyLH)
    }

    // 底部暗金復古框「世態影響速覽條」
    const stripY = ly + lh - badgeStripH
    if (badges.length > 0) {
      ctx.save()
      ctx.fillStyle = 'rgba(138, 102, 36, 0.12)'
      ctx.fillRect(lx, stripY, lw, badgeStripH - 6)
      ctx.strokeStyle = '#7a591e'
      ctx.lineWidth = 2.2
      ctx.strokeRect(lx, stripY, lw, badgeStripH - 6)
      ctx.lineWidth = 1.0
      ctx.strokeRect(lx + 4, stripY + 4, lw - 8, badgeStripH - 14)

      ctx.fillStyle = '#634310'
      ctx.font = `800 17px ${FONT_SERIF}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText('◆ 世 態 影 響 速 覽', lx + 16, stripY + 11)

      ctx.fillStyle = '#2b1d0e'
      ctx.font = `600 17px ${FONT_SERIF}`
      const joined = badges.map((b) => `【${b}】`).join('  ·  ')
      const bLines = wrapLetterpressText(ctx, joined, lw - 32, { maxLines: 2 })
      bLines.forEach((bl, idx) => {
        ctx.fillText(bl, lx + 16, stripY + 36 + idx * 21)
      })
      ctx.restore()
    } else {
      ctx.fillStyle = '#664a28'
      ctx.font = `700 16px ${FONT_SERIF}`
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText(lead.tracked ? '📌 已追蹤此頭條線索' : '❖ 點擊頭條查閱詳情與城鎮位置', lx + lw - 4, stripY + 14)
    }

    if (lead.tracked) drawTrackedPin(ctx, lx, ly, lw)
    drawArticleStatusStamp(ctx, lead, lx, ly, lw, lh)

    cy = ly + lh + 14
  }

  // ── C. 底部「上月餘波」／副頭條欄 ──
  if (secondary.length > 0) {
    drawOrnamentalDivider(ctx, x, cy, w)
    cy += 16
    const remH = Math.max(220, bottomLimit - cy)
    if (secondary.length === 1) {
      drawArticleCard(ctx, 1, secondary[0]!, x, cy, w, remH, {
        borderStyle: 'double',
        columns: 2,
        hits,
      })
    } else {
      const gap = 22
      const count = Math.min(2, secondary.length)
      const cardW = (w - gap * (count - 1)) / count
      for (let i = 0; i < count; i++) {
        drawArticleCard(ctx, 1, secondary[i]!, x + i * (cardW + gap), cy, cardW, remH, {
          borderStyle: 'double',
          hits,
        })
      }
    }
  } else if (bottomLimit - cy > 220) {
    drawOrnamentalDivider(ctx, x, cy + 4, w)
    cy += 24
    drawVintageFillerBox(ctx, x, cy, w, bottomLimit - cy, 1, issue)
  }
}

/** 第 2~4 版通用精細多欄活字排版 */
function renderInnerPage(
  ctx: CanvasRenderingContext2D,
  page: 2 | 3 | 4,
  issue: NewspaperIssue,
  assets: NewspaperAssets,
  hits: ArticleHitRegion[],
): void {
  drawPageSubstrate(ctx, page, issue, assets)

  const pageMeta: Record<2 | 3 | 4, { sub: string; banner: string; motto: string; accent: string }> = {
    2: {
      sub: '實景懸賞與尋人',
      banner: '公 會 紅 榜 · 實 景 懸 賞 與 急 聘 告 示',
      motto: '凡見報之懸賞與密託皆經各城分會核驗，持報赴任可憑暗號減免交涉難度',
      accent: '#822218',
    },
    3: {
      sub: '白鸛商情與人物風聞',
      banner: '白 鸛 商 情 · 行 情 速 報 與 人 物 風 聞',
      motto: '大陸商路漲跌一手掌握 · 城邦名士與冒險者軼聞直擊',
      accent: '#7a5418',
    },
    4: {
      sub: '爐火副刊奇聞連載',
      banner: '爐 火 副 刊 · 市 井 奇 聞 與 跨 期 連 載',
      motto: '酒館爐邊佐酒必讀 · 大陸百態奇譚與連載戲本',
      accent: '#59335c',
    },
  }

  const meta = pageMeta[page]
  let cy = drawRunningHeader(ctx, page, issue, meta.sub)

  const x = 66
  const w = CANVAS_W - 132

  // 版面黑底燙金感大橫幅
  ctx.save()
  ctx.fillStyle = '#21170e'
  ctx.fillRect(x, cy, w, 54)
  ctx.strokeStyle = '#c8a55c'
  ctx.lineWidth = 1.5
  ctx.strokeRect(x + 5, cy + 5, w - 10, 44)
  ctx.fillStyle = '#f4e7c8'
  ctx.font = `900 26px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(meta.banner, CANVAS_W * 0.5, cy + 28)
  ctx.restore()
  cy += 64

  ctx.fillStyle = '#5a4228'
  ctx.font = `600 16px ${FONT_CALLIG}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillText(`—— ${meta.motto} ——`, CANVAS_W * 0.5, cy)
  cy += 30

  const articles = issue.articles.filter((a) => a.page === page)
  const bottomLimit = CANVAS_H - 68
  const availH = bottomLimit - cy

  if (articles.length === 0) {
    drawVintageFillerBox(ctx, x, cy + 24, w, availH - 48, page, issue)
    return
  }

  const gapX = 24
  const gapY = 22

  // 依文章數量智慧編排報面結構（杜絕擁擠或大面積留白）
  if (articles.length === 1) {
    const featH = Math.min(availH - 220, 760)
    drawArticleCard(ctx, page, articles[0]!, x, cy, w, featH, {
      borderStyle: page === 2 ? 'dashed' : 'ornate',
      accentColor: meta.accent,
      dropCap: true,
      columns: 2,
      hits,
    })
    drawOrnamentalDivider(ctx, x, cy + featH + 18, w)
    drawVintageFillerBox(ctx, x, cy + featH + 36, w, bottomLimit - (cy + featH + 36), page, issue)
    return
  }

  if (articles.length === 2) {
    const h1 = Math.floor(availH * 0.52)
    const h2 = availH - h1 - gapY - 14
    drawArticleCard(ctx, page, articles[0]!, x, cy, w, h1, {
      borderStyle: page === 2 ? 'dashed' : 'ornate',
      accentColor: meta.accent,
      dropCap: true,
      columns: 2,
      hits,
    })
    drawOrnamentalDivider(ctx, x, cy + h1 + 16, w)
    drawArticleCard(ctx, page, articles[1]!, x, cy + h1 + 32, w, h2, {
      borderStyle: page === 4 ? 'double' : 'solid',
      accentColor: meta.accent,
      columns: 2,
      hits,
    })
    return
  }

  if (articles.length === 3) {
    // 上方通欄重點專題 ＋ 下方兩欄精排
    const topH = Math.floor(availH * 0.44)
    const botH = availH - topH - 34
    const colW = (w - gapX) * 0.5
    drawArticleCard(ctx, page, articles[0]!, x, cy, w, topH, {
      borderStyle: page === 2 ? 'dashed' : 'ornate',
      accentColor: meta.accent,
      dropCap: true,
      columns: 2,
      hits,
    })
    drawOrnamentalDivider(ctx, x, cy + topH + 17, w)
    const by = cy + topH + 34
    drawArticleCard(ctx, page, articles[1]!, x, by, colW, botH, {
      borderStyle: page === 2 ? 'dashed' : 'double',
      accentColor: meta.accent,
      hits,
    })
    drawArticleCard(ctx, page, articles[2]!, x + colW + gapX, by, colW, botH, {
      borderStyle: page === 2 ? 'dashed' : 'double',
      accentColor: meta.accent,
      hits,
    })
    return
  }

  // 4 篇及以上：2 欄多列格柵（最多 6 篇精排）
  const capped = articles.slice(0, 6)
  const rows = Math.ceil(capped.length / 2)
  const colW = (w - gapX) * 0.5
  const rowH = Math.floor((availH - gapY * (rows - 1)) / rows)

  for (let i = 0; i < capped.length; i++) {
    const art = capped[i]!
    const r = Math.floor(i / 2)
    const c = i % 2
    const isLastOdd = i === capped.length - 1 && capped.length % 2 === 1
    const cx = x + c * (colW + gapX)
    const ry = cy + r * (rowH + gapY)
    const cw = isLastOdd ? w : colW

    drawArticleCard(ctx, page, art, cx, ry, cw, rowH, {
      borderStyle:
        page === 2
          ? 'dashed'
          : art.section === 'player_spotlight' || art.section === 'serial_drama'
            ? 'ornate'
            : 'double',
      accentColor: meta.accent,
      dropCap: i === 0 && rowH > 320,
      columns: isLastOdd ? 2 : 1,
      hits,
    })
  }
}

/** 復古報館廣告／勘誤補白欄（確保版面永遠飽滿優雅） */
function drawVintageFillerBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  page: 2 | 3 | 4,
  issue: NewspaperIssue,
): void {
  if (h < 110) return
  ctx.save()
  ctx.fillStyle = 'rgba(132, 98, 52, 0.09)'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = '#3c2a18'
  ctx.lineWidth = 2
  ctx.setLineDash([6, 4])
  ctx.strokeRect(x + 4, y + 4, w - 8, h - 8)
  ctx.setLineDash([])

  const title =
    page === 2
      ? '❖ 白鸛報館 · 緊急懸賞投遞處 ❖'
      : page === 3
        ? '❖ 商隊行腳 · 特約信鷹訂閱啟事 ❖'
        : '❖ 爐火酒館廣告 · 徵集大陸軼聞 ❖'
  const copy =
    page === 2
      ? '各地冒險者公會與領主府如有緊急魔物討伐、失物招領或密件委託，請於每月朔日前委由白鸛信鷹送達本館排字房。'
      : page === 3
        ? '開通白鸛信鷹自動訂閱服務，每逢月朔清晨準時飛送最新一期《白鸛月報》至您下榻的旅店或營地，絕不錯過高價收購良機！'
        : `本期（總第 ${issue.issueNo} 期）由埃隆迪亞白鸛報館鉛字手排印行。歡迎旅人向各城酒館掌櫃投遞奇聞軼事，一經錄用即贈麥酒兩大杯！`

  ctx.fillStyle = '#2b1d10'
  ctx.font = `800 22px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillText(title, x + w * 0.5, y + 22)

  ctx.fillStyle = '#47331e'
  ctx.font = `500 18px ${FONT_CALLIG}`
  const lines = wrapLetterpressText(ctx, copy, w - 88, { maxLines: 4 })
  lines.forEach((line, i) => {
    ctx.fillText(line, x + w * 0.5, y + 60 + i * 28)
  })
  ctx.restore()
}

/** 疊加懸停／選中文章的暖金螢光聚焦框（僅於懸停或選中變化時重繪，零每幀開銷） */
function compositePageHighlight(
  slot: PageCanvasSlot,
  hoveredId: string | null,
  selectedId: string | null,
): void {
  const relevantHover = slot.hits.find((h) => h.article.id === hoveredId) ?? null
  const relevantSelect = slot.hits.find((h) => h.article.id === selectedId) ?? null
  const key = `${relevantHover?.article.id ?? ''}|${relevantSelect?.article.id ?? ''}`
  if (slot.lastHighlightKey === key) return
  slot.lastHighlightKey = key

  const ctx = slot.displayCanvas.getContext('2d')!
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
  ctx.drawImage(slot.baseCanvas, 0, 0)

  const drawFocusFrame = (hit: ArticleHitRegion, mode: 'hover' | 'select') => {
    const pad = 5
    const x = hit.px - pad
    const y = hit.py - pad
    const w = hit.pw + pad * 2
    const h = hit.ph + pad * 2

    ctx.save()
    // 微妙暖金高光紙面洗染
    ctx.fillStyle = mode === 'select' ? 'rgba(232, 176, 62, 0.14)' : 'rgba(245, 198, 92, 0.1)'
    ctx.fillRect(x, y, w, h)

    // 柔焦暖金外發光框線
    ctx.shadowColor = mode === 'select' ? 'rgba(214, 134, 24, 0.72)' : 'rgba(235, 178, 56, 0.65)'
    ctx.shadowBlur = mode === 'select' ? 18 : 14
    ctx.strokeStyle = mode === 'select' ? 'rgba(186, 98, 18, 0.92)' : 'rgba(218, 158, 38, 0.88)'
    ctx.lineWidth = mode === 'select' ? 4.2 : 3.2
    ctx.strokeRect(x, y, w, h)

    // 四角精緻燙金包角括弧
    ctx.shadowBlur = 0
    ctx.strokeStyle = mode === 'select' ? '#b0341c' : '#c9881c'
    ctx.lineWidth = 5
    const b = 22
    const corners: Array<[number, number, number, number]> = [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + h, 1, -1],
      [x + w, y + h, -1, -1],
    ]
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath()
      ctx.moveTo(cx, cy + sy * b)
      ctx.lineTo(cx, cy)
      ctx.lineTo(cx + sx * b, cy)
      ctx.stroke()
    }
    ctx.restore()
  }

  if (relevantSelect) drawFocusFrame(relevantSelect, 'select')
  if (relevantHover && relevantHover.article.id !== relevantSelect?.article.id) {
    drawFocusFrame(relevantHover, 'hover')
  }
  slot.texture.needsUpdate = true
}

// ═══════════════════════════════════════════════════════════════════════════
//  6. 真·3D 物理新聞紙舞台控制器（Newspaper3DStage）
// ═══════════════════════════════════════════════════════════════════════════

export class Newspaper3DStage {
  private readonly canvas: HTMLCanvasElement
  private readonly callbacks: Newspaper3DCallbacks
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera

  private readonly deskMesh: THREE.Mesh
  private readonly deskMaterial: THREE.ShadowMaterial
  private deskNormalMap: THREE.CanvasTexture | null = null
  private deskRoughnessMap: THREE.CanvasTexture | null = null
  private readonly paperGroup: THREE.Group

  private readonly leftBaseGeo: THREE.PlaneGeometry
  private readonly rightBaseGeo: THREE.PlaneGeometry
  private readonly leafGeo: THREE.PlaneGeometry
  private readonly leftBaseMesh: THREE.Mesh
  private readonly rightBaseMesh: THREE.Mesh
  private readonly leafFrontMesh: THREE.Mesh
  private readonly leafBackMesh: THREE.Mesh

  private readonly paperMaterials: THREE.MeshStandardMaterial[] = []
  private readonly paperBumpTexture: THREE.Texture
  private readonly pageSlots: [PageCanvasSlot, PageCanvasSlot, PageCanvasSlot, PageCanvasSlot]

  private readonly lampSpot: THREE.SpotLight
  private readonly candlePoint: THREE.PointLight
  private readonly dustPoints: THREE.Points
  private readonly dustBasePos: Float32Array

  private readonly assets: NewspaperAssets
  private currentIssue: NewspaperIssue | null = null
  private selectedArticleId: string | null = null
  private hoveredArticle: NewspaperArticle | null = null

  // ── 物理翻頁與彈性紙張狀態 ──
  private spread: 0 | 1 = 0
  private turnP = 0 // 0 = 平貼右側（第 0 對開：1+2 版），1 = 平貼左側（第 1 對開：3+4 版）
  private turnTarget = 0
  private turnVel = 0
  private isFlipping = false

  private grabZ = 0.55 // [-1..+1] 縱向抓點（+1 下角、-1 上角）
  private grabZTarget = 0.55
  private hoverPeel = 0
  private hoverPeelTarget = 0
  private hoverCornerSign = 1 // +1 下角、-1 上角

  private flutterAmp = 0
  private flutterPhase = 0
  private unfoldElapsed = 0 // 0 ~ 0.55s 開報彈性展平波紋
  private unfoldActive = false
  private slideInElapsed = 0 // 0 ~ 0.64s 自右向左 3D 翻飛展開懸浮入場
  private slideInActive = false
  private hasPlayedUnfoldOnce = false
  private leafDirty = true

  // ── 相機視差、縮放與平移狀態 ──
  private zoom = 1.0
  private zoomTarget = 1.0
  private panX = 0
  private panZ = 0
  private panXTarget = 0
  private panZTarget = 0
  private parallaxX = 0
  private parallaxY = 0
  private parallaxXTarget = 0
  private parallaxYTarget = 0

  // ── 指標互動狀態 ──
  private readonly raycaster = new THREE.Raycaster()
  private readonly ndc = new THREE.Vector2()
  private readonly deskPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BASE_STACK_Y)
  private readonly rayHitPoint = new THREE.Vector3()

  private activePointerId: number | null = null
  private dragMode: 'none' | 'pending' | 'flip' | 'pan' = 'none'
  private downClientX = 0
  private downClientY = 0
  private lastClientX = 0
  private lastClientY = 0
  private lastDragTurnP = 0
  private dragTurnVel = 0
  private downStartedInEdgeZone = false
  private wasInHoverCorner = false

  // ── 生命週期與計時 ──
  private rafId: number | null = null
  private lastFrameTs = 0
  private elapsedSec = 0
  private disposed = false
  private resizeObserver: ResizeObserver | null = null

  constructor(canvas: HTMLCanvasElement, callbacks: Newspaper3DCallbacks = {}) {
    this.canvas = canvas
    this.callbacks = callbacks

    // 1. 初始化透明懸浮高保真 WebGLRenderer（PCFSoftShadowMap ＋ ACESFilmicToneMapping，透出底層遊戲實景）
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.setPixelRatio(Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.06
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene = new THREE.Scene()
    this.scene.background = null

    this.camera = new THREE.PerspectiveCamera(36, 16 / 10, 0.1, 40)
    this.camera.position.set(0, 6.2, 1.05)
    this.camera.lookAt(0, 0, 0.02)

    // 2. 建立程序化兜底貼圖資產包
    const newsprintAlbedoCanvas = generateNewsprintAlbedoCanvas()
    const newsprintBumpCanvas = generateNewsprintBumpCanvas()
    const storkWoodcutCanvas = generateStorkWoodcutCanvas()

    this.assets = {
      newsprintAlbedo: newsprintAlbedoCanvas,
      newsprintBump: newsprintBumpCanvas,
      storkWoodcut: storkWoodcutCanvas,
    }

    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy() || 4)

    // 3. 透明投影承托平面（保留報紙懸浮與翻頁落在遊戲畫面上的真實柔軟陰影，絕不遮擋背景遊戲世界）
    this.deskMaterial = new THREE.ShadowMaterial({
      opacity: 0.42,
    })

    const deskGeo = new THREE.PlaneGeometry(18, 13)
    deskGeo.rotateX(-Math.PI * 0.5)
    this.deskMesh = new THREE.Mesh(deskGeo, this.deskMaterial)
    this.deskMesh.position.y = 0
    this.deskMesh.receiveShadow = true
    this.scene.add(this.deskMesh)

    // 報紙實體群組（統一承接「從右往左 3D 翻飛展開」懸浮入場動畫）
    this.paperGroup = new THREE.Group()
    this.scene.add(this.paperGroup)

    // 4. 報紙底層折疊紙疊側厚（營造實體多頁對折大報份量感與落桌接觸陰影）
    this.buildPaperStackBase()

    // 5. 建立 4 版離屏 Canvas ＋ CanvasTexture
    this.paperBumpTexture = new THREE.CanvasTexture(newsprintBumpCanvas)
    this.paperBumpTexture.wrapS = THREE.RepeatWrapping
    this.paperBumpTexture.wrapT = THREE.RepeatWrapping
    this.paperBumpTexture.anisotropy = Math.min(8, maxAniso)

    const createSlot = (page: 1 | 2 | 3 | 4): PageCanvasSlot => {
      const baseCanvas = createCanvas(CANVAS_W, CANVAS_H)
      const displayCanvas = createCanvas(CANVAS_W, CANVAS_H)
      const texture = new THREE.CanvasTexture(displayCanvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = maxAniso
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.magFilter = THREE.LinearFilter

      // 第 3 版位於動態翻頁活頁的 BackSide：翻到左側後 UV.u 會左右鏡像，預先反轉 repeat.x 確保正向閱讀！
      if (page === 3) {
        texture.wrapS = THREE.RepeatWrapping
        texture.repeat.x = -1
        texture.offset.x = 1
      }
      return {
        page,
        baseCanvas,
        displayCanvas,
        texture,
        hits: [],
        lastHighlightKey: '',
      }
    }

    this.pageSlots = [createSlot(1), createSlot(2), createSlot(3), createSlot(4)]

    const makePaperMat = (slot: PageCanvasSlot, side: THREE.Side, isLeaf = false): THREE.MeshStandardMaterial => {
      const mat = new THREE.MeshStandardMaterial({
        map: slot.texture,
        bumpMap: this.paperBumpTexture,
        bumpScale: 0.018,
        roughness: 0.88,
        metalness: 0.02,
        side,
        ...(isLeaf ? { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } : {}),
      })
      this.paperMaterials.push(mat)
      return mat
    }

    // 6. 左底頁（第 1 版）、右底頁（第 4 版）、48×32 高細分動態翻頁活頁（正面第 2 版／背面第 3 版）
    this.leftBaseGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, BASE_SEG_X, BASE_SEG_Y)
    this.rightBaseGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, BASE_SEG_X, BASE_SEG_Y)
    this.leafGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, LEAF_SEG_X, LEAF_SEG_Y)

    this.leftBaseMesh = new THREE.Mesh(this.leftBaseGeo, makePaperMat(this.pageSlots[0], THREE.FrontSide, false))
    this.leftBaseMesh.receiveShadow = true
    this.leftBaseMesh.castShadow = true
    this.paperGroup.add(this.leftBaseMesh)

    this.rightBaseMesh = new THREE.Mesh(this.rightBaseGeo, makePaperMat(this.pageSlots[3], THREE.FrontSide, false))
    this.rightBaseMesh.receiveShadow = true
    this.rightBaseMesh.castShadow = true
    this.paperGroup.add(this.rightBaseMesh)

    this.leafFrontMesh = new THREE.Mesh(this.leafGeo, makePaperMat(this.pageSlots[1], THREE.FrontSide, true))
    this.leafFrontMesh.castShadow = true
    this.leafFrontMesh.receiveShadow = true
    this.paperGroup.add(this.leafFrontMesh)

    this.leafBackMesh = new THREE.Mesh(this.leafGeo, makePaperMat(this.pageSlots[2], THREE.BackSide, true))
    this.leafBackMesh.castShadow = true
    this.leafBackMesh.receiveShadow = true
    this.paperGroup.add(this.leafBackMesh)

    // 初始化靜止中縫拱起頂點
    this.updateBasePagesGeometry(1)
    this.updateTurningLeafGeometry()

    // 7. 電影級酒館三點光影 ＋ 浮動微塵
    // (a) 主光源：左上搖曳暖金油燈 SpotLight（1024×1024 柔和陰影）
    this.lampSpot = new THREE.SpotLight('#ffcf86', 58, 18, Math.PI * 0.36, 0.52, 1.35)
    this.lampSpot.position.set(-3.55, 5.1, -2.35)
    this.lampSpot.target.position.set(0.12, 0, 0.08)
    this.lampSpot.castShadow = true
    this.lampSpot.shadow.mapSize.set(1024, 1024)
    this.lampSpot.shadow.camera.near = 1.6
    this.lampSpot.shadow.camera.far = 14
    this.lampSpot.shadow.bias = -0.00035
    this.lampSpot.shadow.normalBias = 0.014
    this.lampSpot.shadow.radius = 3.2
    this.scene.add(this.lampSpot)
    this.scene.add(this.lampSpot.target)

    // (b) 左上側低角度油燈暖光暈（勾勒紙漿纖維與胡桃木孔隙立體感）
    this.candlePoint = new THREE.PointLight('#ffa74d', 4.6, 11, 1.8)
    this.candlePoint.position.set(-4.1, 1.28, -2.0)
    this.scene.add(this.candlePoint)

    // (c) 右側冷調窗光補光（清晨／月夜冷藍，勾勒捲頁邊緣立體輪廓）
    const windowFill = new THREE.DirectionalLight('#9ab8e8', 0.44)
    windowFill.position.set(4.8, 3.6, 1.4)
    this.scene.add(windowFill)

    // (d) 桌面暖環境半球光（確保鉛字於暗部依然清晰可讀、不死黑）
    const hemi = new THREE.HemisphereLight('#ffe9c8', '#3c2514', 0.62)
    this.scene.add(hemi)

    // (e) 油燈光柱下的浮動酒館微塵
    const dustCount = 40
    const dustPos = new Float32Array(dustCount * 3)
    const dustRand = mulberry32(202607)
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (dustRand() - 0.55) * 6.8
      dustPos[i * 3 + 1] = 0.25 + dustRand() * 2.5
      dustPos[i * 3 + 2] = (dustRand() - 0.5) * 4.6
    }
    this.dustBasePos = new Float32Array(dustPos)
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
    const dustMat = new THREE.PointsMaterial({
      color: '#ffdba0',
      size: 0.032,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.dustPoints = new THREE.Points(dustGeo, dustMat)
    this.scene.add(this.dustPoints)

    // 8. 非同步嘗試載入 /assets/newspaper/* 高清圖片（找不到時靜默保持高精程序化紋理）
    this.loadExternalAssetsAsync()

    // 9. 綁定尺寸監聽與指標事件
    this.bindEvents()
    this.resize()
    this.startLoop()
  }

  // ── 公開 API ──────────────────────────────────────────────────────────────

  public setIssue(issue: NewspaperIssue, selectedArticleId: string | null = null): void {
    const isNewIssue = this.currentIssue?.id !== issue.id
    this.currentIssue = issue
    this.selectedArticleId = selectedArticleId

    this.renderAllPages()

    if (isNewIssue) {
      this.unfoldElapsed = 0
      this.unfoldActive = true
      this.slideInElapsed = 0
      this.slideInActive = true
      // 起始於右側外緣並帶優雅翻折斜角，從右往左 3D 翻飛展平至玩家眼前
      this.paperGroup.position.set(6.2, 0.48, 0.14)
      this.paperGroup.rotation.set(0.06, -0.52, 0.08)
      this.leafDirty = true
      if (!this.hasPlayedUnfoldOnce) {
        this.hasPlayedUnfoldOnce = true
        playPaperUnfold()
      }
    }
  }

  public flipToSpread(spread: 0 | 1): void {
    if (this.disposed) return
    const changed = this.spread !== spread
    this.spread = spread
    this.turnTarget = spread === 1 ? 1 : 0
    this.isFlipping = true
    this.hoverPeelTarget = 0
    this.grabZTarget = 0.56 // 模擬人手輕捏下角翻頁的自然斜角弧度

    if (changed || Math.abs(this.turnP - this.turnTarget) > 0.05) {
      const dir = this.turnTarget > this.turnP ? 1 : -1
      this.turnVel = dir * Math.max(Math.abs(this.turnVel), 1.65)
      this.flutterAmp = Math.max(this.flutterAmp, 0.036)
      playPageTurn(0.75)
      if (changed) {
        this.clearHoverArticle()
        this.callbacks.onSpreadChange?.(this.spread)
      }
    }
  }

  public getSpread(): 0 | 1 {
    return this.spread
  }

  public setZoom(zoom: number): void {
    this.zoomTarget = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
    this.clampPanTargets()
  }

  public panBy(dx: number, dy: number): void {
    const scale = 0.0055 / Math.max(1, this.zoomTarget)
    this.panXTarget -= dx * scale
    this.panZTarget -= dy * scale
    this.clampPanTargets()
  }

  public resize(): void {
    if (this.disposed) return
    const rect = this.canvas.getBoundingClientRect()
    const w = Math.max(1, Math.floor(rect.width || this.canvas.clientWidth || 800))
    const h = Math.max(1, Math.floor(rect.height || this.canvas.clientHeight || 560))

    this.renderer.setPixelRatio(Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2))
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.updateCameraTransform(1)
  }

  public dispose(): void {
    if (this.disposed) return
    this.disposed = true

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }

    this.unbindEvents()

    // 徹底釋放全部幾何、材質與貼圖（保留外部傳入的 canvas DOM 節點）
    const seenGeo = new Set<THREE.BufferGeometry>()
    const seenMat = new Set<THREE.Material>()
    const seenTex = new Set<THREE.Texture>()

    const disposeTex = (tex: THREE.Texture | null | undefined) => {
      if (!tex || seenTex.has(tex)) return
      seenTex.add(tex)
      tex.dispose()
    }

    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }
      if (m.geometry && !seenGeo.has(m.geometry)) {
        seenGeo.add(m.geometry)
        m.geometry.dispose()
      }
      if (m.material) {
        const list = Array.isArray(m.material) ? m.material : [m.material]
        for (const mat of list) {
          if (seenMat.has(mat)) continue
          seenMat.add(mat)
          const rec = mat as unknown as Record<string, unknown>
          for (const key of ['map', 'bumpMap', 'normalMap', 'roughnessMap']) {
            const val = rec[key]
            if (val instanceof THREE.Texture) disposeTex(val)
          }
          mat.dispose()
        }
      }
    })

    disposeTex(this.deskNormalMap)
    disposeTex(this.deskRoughnessMap)
    disposeTex(this.paperBumpTexture)

    for (const slot of this.pageSlots) {
      disposeTex(slot.texture)
      slot.baseCanvas.width = 0
      slot.baseCanvas.height = 0
      slot.displayCanvas.width = 0
      slot.displayCanvas.height = 0
    }

    try {
      this.renderer.renderLists?.dispose?.()
    } catch {
      // ignore
    }
    try {
      this.renderer.dispose()
    } catch {
      // ignore
    }
    try {
      this.renderer.forceContextLoss()
    } catch {
      // ignore
    }
  }

  // ── 場景建構與非同步紋理升級 ─────────────────────────────────────────────

  private buildPaperStackBase(): void {
    // 兩層微錯開泛黃新聞紙底座，塑造真實多頁對折報紙厚度與落桌投影
    const stackMat = new THREE.MeshStandardMaterial({
      color: '#d9caa6',
      roughness: 0.92,
      metalness: 0.01,
    })
    const leftStack = new THREE.Mesh(new THREE.BoxGeometry(PAGE_W - 0.02, BASE_STACK_Y, PAGE_H - 0.02), stackMat)
    leftStack.position.set(-PAGE_W * 0.5 - 0.01, BASE_STACK_Y * 0.5, 0.008)
    leftStack.castShadow = true
    leftStack.receiveShadow = true
    this.paperGroup.add(leftStack)

    const rightStack = new THREE.Mesh(new THREE.BoxGeometry(PAGE_W - 0.02, BASE_STACK_Y, PAGE_H - 0.02), stackMat)
    rightStack.position.set(PAGE_W * 0.5 + 0.01, BASE_STACK_Y * 0.5, -0.006)
    rightStack.castShadow = true
    rightStack.receiveShadow = true
    this.paperGroup.add(rightStack)

    // 中縫暗色裝訂陰影帶
    const spineMat = new THREE.MeshStandardMaterial({
      color: '#5a432b',
      roughness: 0.95,
      metalness: 0.0,
    })
    const spineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.03, BASE_STACK_Y + 0.006, PAGE_H + 0.005), spineMat)
    spineStrip.position.set(0, (BASE_STACK_Y + 0.006) * 0.5, 0)
    spineStrip.receiveShadow = true
    this.paperGroup.add(spineStrip)
  }

  private loadExternalAssetsAsync(): void {
    const loadImg = (filename: string, onLoad: (img: HTMLImageElement) => void) => {
      if (typeof Image === 'undefined') return
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (this.disposed || img.naturalWidth <= 0) return
        onLoad(img)
      }
      img.onerror = () => {
        // 載入失敗靜默沿用高精程序化兜底紋理
      }
      img.src = `${NEWSPAPER_ASSET_DIR}${filename}`
    }

    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy() || 4)

    loadImg('newsprint_albedo.jpg', (img) => {
      this.assets.newsprintAlbedo = img
      if (this.currentIssue) this.renderAllPages()
    })

    loadImg('stork_masthead_woodcut.jpg', (img) => {
      this.assets.storkWoodcut = img
      if (this.currentIssue) this.renderAllPages()
    })

    loadImg('newsprint_bump.jpg', (img) => {
      this.assets.newsprintBump = img
      const tex = new THREE.Texture(img)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
      tex.anisotropy = Math.min(8, maxAniso)
      tex.needsUpdate = true
      for (const mat of this.paperMaterials) {
        mat.bumpMap = tex
        mat.needsUpdate = true
      }
    })
  }

  private renderAllPages(): void {
    const issue = this.currentIssue
    if (!issue) return

    for (const slot of this.pageSlots) {
      slot.hits = []
      slot.lastHighlightKey = '__dirty__'
      const ctx = slot.baseCanvas.getContext('2d')!
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
      if (slot.page === 1) {
        renderPage1(ctx, issue, this.assets, slot.hits)
      } else {
        renderInnerPage(ctx, slot.page, issue, this.assets, slot.hits)
      }
      compositePageHighlight(slot, this.hoveredArticle?.id ?? null, this.selectedArticleId)
    }
  }

  private refreshHighlights(): void {
    const hoverId = this.hoveredArticle?.id ?? null
    for (const slot of this.pageSlots) {
      compositePageHighlight(slot, hoverId, this.selectedArticleId)
    }
  }

  // ── 紙張物理變形：底頁對折拱起 ＋ 0.55s 攤開波紋 ＋ 48×32 不可伸縮圓錐捲頁 ──

  /** 更新左右底頁頂點（含自然中縫拱起與開報 0.55s 溫和彈性展平波紋，確保底頁絕不頂穿活頁） */
  private updateBasePagesGeometry(unfoldT: number): void {
    const damp = unfoldT >= 1 ? 0 : Math.exp(-unfoldT * 5.2)
    const unfoldLift = unfoldT >= 1 ? 0 : Math.pow(1 - unfoldT, 2.2) * 0.07

    const applySide = (geo: THREE.PlaneGeometry, isLeft: boolean) => {
      const pos = geo.attributes.position as THREE.BufferAttribute
      const cols = BASE_SEG_X + 1
      const rows = BASE_SEG_Y + 1

      for (let j = 0; j < rows; j++) {
        const v = 1 - j / BASE_SEG_Y // top=1, bottom=0
        const z = (0.5 - v) * PAGE_H
        for (let i = 0; i < cols; i++) {
          const u = i / BASE_SEG_X // left=0, right=1
          const idx = j * cols + i
          // 距中縫距離 [0..1]
          const uDist = isLeft ? 1 - u : u
          const x = isLeft ? -uDist * PAGE_W : uDist * PAGE_W
          let y = BASE_STACK_Y + restFoldArchY(uDist, v)

          if (unfoldT < 1) {
            // 開報抖開彈性展平波紋（左頁獨立展平；右頁位於活頁下方保持極低振幅防止穿模）
            const ampScale = isLeft ? 1 : 0.35
            const wave = Math.sin(uDist * 8.5 - unfoldT * 22.0) * 0.035 * ampScale * damp * smoothstep(0.05, 0.9, uDist)
            const flap = unfoldLift * ampScale * Math.pow(uDist, 1.35)
            y = Math.max(BASE_STACK_Y + 0.002, y + wave + flap)
          }
          pos.setXYZ(idx, x, y, z)
        }
      }
      pos.needsUpdate = true
      geo.computeVertexNormals()
      geo.computeBoundingSphere()
    }

    applySide(this.leftBaseGeo, true)
    applySide(this.rightBaseGeo, false)
  }

  /**
   * 48×32 高細分動態活頁變形核心（不可伸縮弧長積分 ＋ 柱面／圓錐斜捲 ＋ 空氣阻尼波紋）
   * - u = 0 永遠錨定於中縫 x = 0；u = 1 為外緣，沿每條水平肋線嚴格積算 cos(α)·ds, sin(α)·ds
   */
  private updateTurningLeafGeometry(): void {
    const pos = this.leafGeo.attributes.position as THREE.BufferAttribute
    const cols = LEAF_SEG_X + 1
    const rows = LEAF_SEG_Y + 1
    const ds = PAGE_W / LEAF_SEG_X

    const p = clamp(this.turnP, 0, 1)
    const baseTheta = p * Math.PI // 0 = 右頁平放，π = 左頁平放
    const midAir = Math.sin(baseTheta) // 0 在兩端，1 在正上方中線
    const speedNorm = clamp(this.turnVel * 0.22, -0.55, 0.55)

    // 攤開入場波紋疊加到活頁（當位於靜止第 0 頁開報時與底頁同步波動）
    const unfoldT = this.unfoldActive ? clamp(this.unfoldElapsed / 0.55, 0, 1) : 1
    const unfoldDamp = unfoldT >= 1 ? 0 : Math.exp(-unfoldT * 5.2)
    const unfoldLift = unfoldT >= 1 ? 0 : Math.pow(1 - unfoldT, 2.2) * 0.44

    // 懸停掀角強度（僅於頁角附近產生局部圓錐翹起 8~13 度）
    const peel = this.hoverPeel * (1 - smoothstep(0.02, 0.16, Math.min(p, 1 - p)))
    const isRestingLeft = p > 0.5

    for (let j = 0; j < rows; j++) {
      const v = 1 - j / LEAF_SEG_Y // 1 = 頂端, 0 = 底端
      const zNorm = 1 - 2 * v // -1 = 頂端, +1 = 底端
      const zBase = (0.5 - v) * PAGE_H

      // 與抓點 grabZ 的縱向距離（決定圓錐捲頁的斜向滯後）
      const distFromGrab = Math.abs(zNorm - this.grabZ) * 0.5 // [0..1]
      // 抓點領先翻動，遠離抓點的另一端滯後捲曲
      const twistDir = this.turnTarget >= 0.5 || this.dragTurnVel > 0 ? 1 : -1
      const conicalLag = -twistDir * midAir * (0.28 + Math.abs(speedNorm) * 0.22) * distFromGrab

      // 懸停紙角權重（靠近 hoverCornerSign 的那一角才微微翹起）
      const cornerZWeight = smoothstep(0.05, 0.96, zNorm * this.hoverCornerSign)

      // 中脊起點
      let x = 0
      let y = BASE_STACK_Y + LEAF_CLEARANCE_Y + restFoldArchY(0, v)

      pos.setXYZ(j * cols, x, y, zBase)

      for (let i = 1; i <= LEAF_SEG_X; i++) {
        const u = i / LEAF_SEG_X // 距中縫歸一化距離 [0..1]

        // 1. 靜止貼桌時的自然中縫微拱斜率（使活頁平放時與底頁嚴絲合縫貼合）
        const restYPrev = restFoldArchY((i - 1) / LEAF_SEG_X, v)
        const restYCur = restFoldArchY(u, v)
        const restSlope = Math.atan2(restYCur - restYPrev, ds)

        // 2. 翻頁柱面＋圓錐彎曲角（由中脊向紙緣平滑漸變）
        // 中脊受裝訂約束略為柔緩過渡，外緣展現空氣阻力 S 形柔韌弧度
        const spineEase = smoothstep(0, 0.22, u)
        const airBow =
          midAir *
          (0.32 * Math.sin(u * Math.PI) - speedNorm * 0.42 * Math.pow(u, 1.35))
        const edgeCurl =
          midAir * (0.22 * Math.pow(u, 2.2) * (isRestingLeft ? -1 : 1) * (1 - distFromGrab * 0.45))

        // 3. 懸停微掀紙角（局部外角翹起約 10~13°，帶柔和圓錐捲曲）
        let peelAngle = 0
        if (peel > 0.001) {
          const cornerU = smoothstep(0.56, 1.0, u)
          const cornerMask = cornerU * cornerZWeight
          // 右頁向上左捲（+角度），左頁向上右捲（-角度，從 π 往回掀）
          peelAngle = (isRestingLeft ? -1 : 1) * peel * cornerMask * 0.34
        }

        // 4. 二階彈簧阻尼紙面彈性微顫（拖拽加速度與落桌輕拍激發）
        const flutter =
          this.flutterAmp > 0.0005
            ? Math.sin(u * 6.8 - this.flutterPhase) * this.flutterAmp * smoothstep(0.1, 0.95, u)
            : 0

        // 5. 開報 0.55s 展平波紋
        const unfoldAng =
          unfoldT < 1
            ? (isRestingLeft ? -1 : 1) *
              (Math.sin(u * 8.5 - unfoldT * 22.0) * 0.14 * unfoldDamp + unfoldLift * 0.38 * u) *
              smoothstep(0.05, 0.9, u)
            : 0

        // 合成當前切線角 α（在 p→0 或 p→1 時平順過渡至精確靜止拱起斜率）
        const restFactor = 1 - smoothstep(0.0, 0.14, midAir)
        const flatTargetAngle = isRestingLeft ? Math.PI - restSlope : restSlope
        const dynamicAngle =
          baseTheta +
          conicalLag * spineEase +
          airBow * spineEase +
          edgeCurl +
          peelAngle +
          flutter +
          unfoldAng

        const alpha = lerp(dynamicAngle, flatTargetAngle + peelAngle + flutter + unfoldAng, restFactor)

        // 不可伸縮弧長推進
        x += Math.cos(alpha) * ds
        y += Math.sin(alpha) * ds

        // 軟桌面防穿模約束（同步計入底頁開報波紋高度，確保活頁任何瞬間絕不穿透底頁或桌面）
        const uDistFromSpine = clamp(Math.abs(x) / PAGE_W, 0, 1)
        const baseUnfoldExtra =
          unfoldT < 1
            ? Math.max(
                0,
                Math.sin(uDistFromSpine * 8.5 - unfoldT * 22.0) * 0.035 * unfoldDamp * smoothstep(0.05, 0.9, uDistFromSpine) +
                  Math.pow(1 - unfoldT, 2.2) * 0.07 * Math.pow(uDistFromSpine, 1.35),
              )
            : 0
        const floorY = BASE_STACK_Y + LEAF_CLEARANCE_Y + restFoldArchY(uDistFromSpine, v) + baseUnfoldExtra
        if (y < floorY) {
          y = floorY
        }

        // 圓錐捲頁帶來的極細微 Z 軸幾何收束，增強真實三維立體感
        const zWarp = zBase + midAir * Math.sin(u * Math.PI) * (zNorm - this.grabZ) * 0.032

        pos.setXYZ(j * cols + i, x, y, zWarp)
      }
    }

    pos.needsUpdate = true
    this.leafGeo.computeVertexNormals()
    this.leafGeo.computeBoundingSphere()
  }

  // ── 物理步進與光影循環 ────────────────────────────────────────────────────

  private startLoop(): void {
    this.lastFrameTs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const tick = (now: number) => {
      if (this.disposed) return
      const dt = clamp((now - this.lastFrameTs) / 1000, 0.001, 0.05)
      this.lastFrameTs = now
      this.elapsedSec += dt

      this.stepPhysics(dt)
      this.stepLightingAndAtmosphere(this.elapsedSec)
      this.updateCameraTransform(dt)

      this.renderer.render(this.scene, this.camera)
      this.rafId = requestAnimationFrame(tick)
    }
    this.rafId = requestAnimationFrame(tick)
  }

  private stepPhysics(dt: number): void {
    // 0. 報紙整份「從右往左 3D 翻飛展開」懸浮入場動效（0.64s 阻尼緩出落定）
    if (this.slideInActive) {
      this.slideInElapsed += dt
      const t = clamp(this.slideInElapsed / 0.64, 0, 1)
      const easeOut = 1 - Math.pow(1 - t, 4)
      const settle = 1 - easeOut
      this.paperGroup.position.set(
        6.2 * settle,
        0.48 * Math.pow(settle, 1.4),
        0.14 * settle,
      )
      this.paperGroup.rotation.set(
        0.06 * settle,
        -0.52 * Math.pow(settle, 1.25),
        0.08 * settle,
      )
      if (t >= 1) {
        this.slideInActive = false
        this.paperGroup.position.set(0, 0, 0)
        this.paperGroup.rotation.set(0, 0, 0)
      }
    }

    // 1. 開報 0.55 秒彈性展平波紋
    if (this.unfoldActive) {
      this.unfoldElapsed += dt
      const t = clamp(this.unfoldElapsed / 0.55, 0, 1)
      this.updateBasePagesGeometry(t)
      this.leafDirty = true
      if (t >= 1) {
        this.unfoldActive = false
        this.updateBasePagesGeometry(1)
      }
    }

    // 2. 抓點與懸停紙角彈簧平滑
    const prevPeel = this.hoverPeel
    this.hoverPeel = lerp(this.hoverPeel, this.hoverPeelTarget, 1 - Math.exp(-dt * 12))
    this.grabZ = lerp(this.grabZ, this.grabZTarget, 1 - Math.exp(-dt * 10))
    if (Math.abs(this.hoverPeel - prevPeel) > 0.0005) {
      this.leafDirty = true
    }

    // 3. 動態翻頁二階彈簧阻尼物理
    if (this.dragMode === 'flip') {
      const prevP = this.turnP
      this.turnP = lerp(this.turnP, this.turnTarget, 1 - Math.exp(-dt * 20))
      const instVel = (this.turnP - prevP) / Math.max(dt, 0.004)
      const accel = Math.abs(instVel - this.turnVel)
      this.turnVel = lerp(this.turnVel, instVel, 0.45)
      if (accel > 0.35) {
        this.flutterAmp = Math.min(0.085, this.flutterAmp + accel * 0.0045)
      }
      this.leafDirty = true
    } else if (this.isFlipping) {
      // 彈簧剛度 k=34、阻尼 c=9.8，提供俐落且具紙張慣性回彈的翻頁拋物線
      const stiffness = 34
      const damping = 9.8
      const err = this.turnTarget - this.turnP
      const acc = err * stiffness - this.turnVel * damping
      this.turnVel += acc * dt
      this.turnP += this.turnVel * dt

      // 抵達桌面瞬間觸發輕微落桌彈跳波紋
      if (this.turnP <= 0) {
        this.turnP = 0
        if (Math.abs(this.turnVel) > 0.28) {
          this.flutterAmp = Math.max(this.flutterAmp, Math.min(0.055, Math.abs(this.turnVel) * 0.02))
        }
        this.turnVel = -this.turnVel * 0.14
      } else if (this.turnP >= 1) {
        this.turnP = 1
        if (Math.abs(this.turnVel) > 0.28) {
          this.flutterAmp = Math.max(this.flutterAmp, Math.min(0.055, Math.abs(this.turnVel) * 0.02))
        }
        this.turnVel = -this.turnVel * 0.14
      }

      this.leafDirty = true
      if (Math.abs(this.turnTarget - this.turnP) < 0.0018 && Math.abs(this.turnVel) < 0.012) {
        this.turnP = this.turnTarget
        this.turnVel = 0
        this.isFlipping = false
      }
    }

    // 4. 紙面彈性微顫衰減
    if (this.flutterAmp > 0.0004) {
      this.flutterPhase += dt * 24
      this.flutterAmp *= Math.exp(-dt * 5.6)
      this.leafDirty = true
    } else if (this.flutterAmp > 0) {
      this.flutterAmp = 0
      this.leafDirty = true
    }

    if (this.leafDirty) {
      this.updateTurningLeafGeometry()
      this.leafDirty = false
    }
  }

  private stepLightingAndAtmosphere(t: number): void {
    // 多頻正弦自然呼吸搖曳（無頻閃、宛若真實酒館油燈燭火）
    const flicker =
      Math.sin(t * 2.15) * 0.45 +
      Math.sin(t * 5.3 + 1.2) * 0.3 +
      Math.sin(t * 11.7 + 0.6) * 0.15 +
      Math.cos(t * 17.3) * 0.1

    this.lampSpot.intensity = 58 + flicker * 2.6
    this.lampSpot.position.x = -3.55 + Math.sin(t * 1.4) * 0.045
    this.lampSpot.position.z = -2.35 + Math.cos(t * 1.85) * 0.04

    this.candlePoint.intensity = 4.6 + flicker * 0.35

    // 暖金油燈光束中緩慢飄浮的酒館微塵
    const pos = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute
    const count = pos.count
    for (let i = 0; i < count; i++) {
      const bx = this.dustBasePos[i * 3] ?? 0
      const by = this.dustBasePos[i * 3 + 1] ?? 1
      const bz = this.dustBasePos[i * 3 + 2] ?? 0
      const phase = i * 1.73
      pos.setXYZ(
        i,
        bx + Math.sin(t * 0.28 + phase) * 0.18,
        by + Math.cos(t * 0.22 + phase * 1.3) * 0.09,
        bz + Math.sin(t * 0.19 + phase * 0.8) * 0.14,
      )
    }
    pos.needsUpdate = true
  }

  private clampPanTargets(): void {
    const maxPanX = Math.max(0, (this.zoomTarget - 1) * 2.1)
    const maxPanZ = Math.max(0, (this.zoomTarget - 1) * 1.45)
    this.panXTarget = clamp(this.panXTarget, -maxPanX, maxPanX)
    this.panZTarget = clamp(this.panZTarget, -maxPanZ, maxPanZ)
  }

  private updateCameraTransform(dt: number): void {
    const k = dt >= 1 ? 1 : 1 - Math.exp(-dt * 9.5)
    this.zoom = lerp(this.zoom, this.zoomTarget, k)
    this.panX = lerp(this.panX, this.panXTarget, k)
    this.panZ = lerp(this.panZ, this.panZTarget, k)

    // 依畫布長寬比動態計算最佳觀看距離，讓懸浮大報端正清晰、四周保留通透遊戲實景視野
    const aspect = Math.max(0.75, this.camera.aspect)
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov)
    const fitH = (PAGE_H * 1.18) / (2 * Math.tan(fovRad * 0.5))
    const fitW = (PAGE_W * 2.18) / (2 * Math.tan(fovRad * 0.5) * aspect)
    const baseDist = Math.max(fitH, fitW) / this.zoom

    // 鎖定穩定視角（不隨鼠標移動晃動！讓玩家安穩舒適地細讀每一行鉛字）
    const tiltRad = THREE.MathUtils.degToRad(9.5)
    const camX = this.panX
    const camY = Math.cos(tiltRad) * baseDist
    const camZ = this.panZ + Math.sin(tiltRad) * baseDist

    this.camera.position.set(camX, camY, camZ)
    this.camera.lookAt(this.panX, 0.02, this.panZ + 0.02)
  }

  // ── 射線檢測、點擊／拖拽消歧與指標互動 ────────────────────────────────────

  private updateRayFromEvent(e: PointerEvent | WheelEvent): boolean {
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
    this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.ndc, this.camera)
    return true
  }

  private raycastDeskPoint(e: PointerEvent): THREE.Vector3 | null {
    if (!this.updateRayFromEvent(e)) return null
    return this.raycaster.ray.intersectPlane(this.deskPlane, this.rayHitPoint)
  }

  /** 對當前可見版面執行精確 UV 命中檢測 */
  private pickVisiblePaper(e: PointerEvent): {
    page: 1 | 2 | 3 | 4
    u: number
    v: number
    article: NewspaperArticle | null
    inTurnEdge: boolean
    cornerSign: number
  } | null {
    if (!this.updateRayFromEvent(e)) return null

    // 靜止於 Spread 0 時可見左底頁（Page 1）與活頁正面（Page 2）
    // 靜止於 Spread 1 時可見活頁背面（Page 3）與右底頁（Page 4）
    const targets: THREE.Object3D[] =
      this.spread === 0
        ? [this.leafFrontMesh, this.leftBaseMesh]
        : [this.leafBackMesh, this.rightBaseMesh]

    const hits = this.raycaster.intersectObjects(targets, false)
    const first = hits[0]
    if (!first || !first.uv) return null

    let page: 1 | 2 | 3 | 4
    let u = first.uv.x
    const v = first.uv.y

    if (first.object === this.leftBaseMesh) {
      page = 1
    } else if (first.object === this.leafFrontMesh) {
      page = 2
    } else if (first.object === this.leafBackMesh) {
      page = 3
      // BackSide 貼圖做了水平反轉，對應命中 UV 也需一致反轉
      u = 1 - u
    } else {
      page = 4
    }

    // 判定是否位於翻頁熱區（Spread 0 的右頁外緣／紙角；Spread 1 的左頁外緣／紙角）
    const inCornerV = v < 0.3 || v > 0.7
    let inTurnEdge = false
    if (this.spread === 0 && page === 2) {
      inTurnEdge = u > 0.84 || (u > 0.72 && inCornerV)
    } else if (this.spread === 1 && page === 3) {
      inTurnEdge = u < 0.16 || (u < 0.28 && inCornerV)
    }
    const cornerSign = v < 0.5 ? 1 : -1

    const slot = this.pageSlots[page - 1]
    let matched: NewspaperArticle | null = null
    if (slot) {
      for (const reg of slot.hits) {
        if (u >= reg.u0 && u <= reg.u1 && v >= reg.v0 && v <= reg.v1) {
          matched = reg.article
          break
        }
      }
    }

    return { page, u, v, article: matched, inTurnEdge, cornerSign }
  }

  private setHoverArticle(article: NewspaperArticle | null): void {
    if (this.hoveredArticle?.id === article?.id) return
    this.hoveredArticle = article
    this.refreshHighlights()
    this.callbacks.onHoverArticle?.(article)
  }

  private clearHoverArticle(): void {
    if (!this.hoveredArticle) return
    this.hoveredArticle = null
    this.refreshHighlights()
    this.callbacks.onHoverArticle?.(null)
  }

  // ── 事件監聽與清理 ────────────────────────────────────────────────────────

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.disposed || e.button !== 0) return
    this.activePointerId = e.pointerId
    try {
      this.canvas.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
    this.downClientX = e.clientX
    this.downClientY = e.clientY
    this.lastClientX = e.clientX
    this.lastClientY = e.clientY
    this.dragTurnVel = 0

    const pick = this.pickVisiblePaper(e)
    this.downStartedInEdgeZone = Boolean(pick?.inTurnEdge)
    if (pick?.inTurnEdge) {
      this.grabZTarget = clamp((0.5 - pick.v) * 2, -0.92, 0.92)
    }
    this.dragMode = 'pending'
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.disposed) return

    // 正在按住拖動
    if (this.activePointerId === e.pointerId && this.dragMode !== 'none') {
      const dxTotal = e.clientX - this.downClientX
      const dyTotal = e.clientY - this.downClientY
      const dist = Math.hypot(dxTotal, dyTotal)

      if (this.dragMode === 'pending' && dist >= 8) {
        // 決定是「拖拽翻頁」還是「放大態平移」
        const isHorizontalFlick = Math.abs(dxTotal) > Math.abs(dyTotal) * 1.15
        if (this.downStartedInEdgeZone || (this.zoomTarget <= 1.06 && isHorizontalFlick)) {
          this.dragMode = 'flip'
          this.isFlipping = false
          this.hoverPeelTarget = 0
          this.lastDragTurnP = this.turnP
          this.clearHoverArticle()
          this.canvas.style.cursor = 'grabbing'
          playPaperRustleLight(this.spread === 0 ? 0.32 : -0.32)
        } else if (this.zoomTarget > 1.04) {
          this.dragMode = 'pan'
          this.canvas.style.cursor = 'grabbing'
        } else {
          this.dragMode = 'flip'
          this.isFlipping = false
          this.hoverPeelTarget = 0
          this.lastDragTurnP = this.turnP
          this.clearHoverArticle()
          this.canvas.style.cursor = 'grabbing'
        }
      }

      if (this.dragMode === 'flip') {
        const pt = this.raycastDeskPoint(e)
        if (pt) {
          // 將桌面 X 座標 [-PAGE_W .. +PAGE_W] 映射至 turnTarget [1 .. 0]
          const nextP = clamp(0.5 - pt.x / (PAGE_W * 1.92), 0.01, 0.99)
          this.dragTurnVel = nextP - this.lastDragTurnP
          this.lastDragTurnP = nextP
          this.turnTarget = nextP
          this.grabZTarget = clamp(pt.z / (PAGE_H * 0.5), -0.92, 0.92)
        }
      } else if (this.dragMode === 'pan') {
        const dx = e.clientX - this.lastClientX
        const dy = e.clientY - this.lastClientY
        this.panBy(dx, dy)
      }

      this.lastClientX = e.clientX
      this.lastClientY = e.clientY
      return
    }

    // 自由懸停：紙角微掀 ＋ 文章暖金高亮
    if (this.isFlipping) return
    const pick = this.pickVisiblePaper(e)
    if (pick && pick.inTurnEdge) {
      this.hoverCornerSign = pick.cornerSign
      this.hoverPeelTarget = 1.0
      this.grabZTarget = pick.cornerSign * 0.82
      this.canvas.style.cursor = 'grab'
      if (!this.wasInHoverCorner) {
        this.wasInHoverCorner = true
        playPaperRustleLight(this.spread === 0 ? 0.35 : -0.35)
      }
      // 在純外角掀動區時暫不干擾懸停文章（若邊角內仍有文章仍可提示）
      this.setHoverArticle(pick.article)
    } else {
      this.hoverPeelTarget = 0
      this.wasInHoverCorner = false
      if (pick?.article) {
        this.setHoverArticle(pick.article)
        this.canvas.style.cursor = 'pointer'
      } else {
        this.clearHoverArticle()
        this.canvas.style.cursor = this.zoomTarget > 1.04 ? 'grab' : 'default'
      }
    }
  }

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.disposed || this.activePointerId !== e.pointerId) return
    try {
      this.canvas.releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }

    const dxTotal = e.clientX - this.downClientX
    const dyTotal = e.clientY - this.downClientY
    const dist = Math.hypot(dxTotal, dyTotal)
    const mode = this.dragMode

    this.activePointerId = null
    this.dragMode = 'none'
    this.canvas.style.cursor = 'default'

    if (mode === 'flip') {
      // 松手物理慣性判定：過中線或甩動速度達門檻即翻完，否則柔順彈回桌面！
      const flickLeft = this.dragTurnVel > 0.022
      const flickRight = this.dragTurnVel < -0.022
      let targetSpread: 0 | 1 = this.spread
      if (this.spread === 0) {
        targetSpread = this.turnP > 0.44 || flickLeft ? 1 : 0
      } else {
        targetSpread = this.turnP < 0.56 || flickRight ? 0 : 1
      }

      const changed = targetSpread !== this.spread
      this.spread = targetSpread
      this.turnTarget = targetSpread === 1 ? 1 : 0
      this.isFlipping = true
      const intensity = clamp(0.45 + Math.abs(this.dragTurnVel) * 14, 0.35, 1.25)
      this.turnVel = (targetSpread === 1 ? 1 : -1) * Math.max(Math.abs(this.turnVel), 1.35 + intensity * 0.9)

      if (changed) {
        playPageTurn(intensity)
        this.callbacks.onSpreadChange?.(this.spread)
      } else {
        playPaperRustleLight(this.spread === 0 ? 0.25 : -0.25)
      }
      return
    }

    // 移動距離 < 8px 判定為純粹點擊
    if (dist < 8) {
      const pick = this.pickVisiblePaper(e)
      if (!pick) {
        // 點擊報紙外圍透明遊戲畫面區域 → 順手收起懸浮報紙
        this.callbacks.onClickOutside?.()
        return
      }
      // 若點在純翻頁紙角邊緣（沒有壓到文章），直接溫順翻頁
      if (pick.inTurnEdge && !pick.article) {
        this.flipToSpread(this.spread === 0 ? 1 : 0)
        return
      }
      if (pick.article) {
        this.selectedArticleId = pick.article.id
        this.refreshHighlights()
        this.callbacks.onSelectArticle?.(pick.article)
        return
      }
      if (pick.inTurnEdge) {
        this.flipToSpread(this.spread === 0 ? 1 : 0)
      }
    }
  }

  private readonly onPointerLeave = (): void => {
    this.parallaxXTarget = 0
    this.parallaxYTarget = 0
    if (this.dragMode === 'none') {
      this.hoverPeelTarget = 0
      this.wasInHoverCorner = false
      this.clearHoverArticle()
    }
  }

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.disposed) return
    e.preventDefault()
    const delta = -Math.sign(e.deltaY) * 0.14
    this.setZoom(this.zoomTarget + delta)
  }

  private readonly onWindowResize = (): void => {
    this.resize()
  }

  private bindEvents(): void {
    this.canvas.style.touchAction = 'none'
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('pointercancel', this.onPointerUp)
    this.canvas.addEventListener('pointerleave', this.onPointerLeave)
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false })

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onWindowResize)
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize())
      this.resizeObserver.observe(this.canvas)
    }
  }

  private unbindEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerUp)
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave)
    this.canvas.removeEventListener('wheel', this.onWheel)

    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onWindowResize)
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }
  }
}

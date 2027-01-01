// 5E 子職業專屬 60fps Canvas 特效 — 奧術／神聖／自然／吟遊四大系渲染器（Squad VFX-3）
// 負責 4 套原型（共 24 種招式變體）：
//   11. bard_symphony_waltz     — 逸聞／劍詠吟遊詩人
//   12. divine_corona_sanctuary — 生命／光明領域牧師
//   13. nature_lunar_spore      — 月亮／孢子結社德魯伊
//   14. arcane_prism_cataclysm  — 塑能／防護學派法師
// 所有筆觸遵循「深墨勾底 (source-over) → 飽和主色 → 熾白鋒芒 (lighter)」高對比原則，
// 完整適配淺色 2D 羊皮紙與深色 3D 棋盤，所有半徑以 safeR 防護，確保零 NaN、零負半徑。

import type { MartialRenderHelpers, MartialRenderHost } from '../martialVfxRenderer'
import {
  drawBeamLine,
  drawGroundFissures,
  drawHexShieldDome,
  drawRunicRing,
  drawStarFlare,
  drawTripleArc,
  safeR,
} from './primitives'
import type { SubclassVfxRenderCtx, SubclassVfxSpec } from './types'

const PRESETS_VFX3 = new Set<string>([
  'bard_symphony_waltz',
  'divine_corona_sanctuary',
  'nature_lunar_spore',
  'arcane_prism_cataclysm',
])

interface Palette {
  ink: string
  primary: string
  secondary: string
  core: string
  accent: string
}

function getCentroid(pts: { x: number; y: number }[]): { x: number; y: number } {
  if (pts.length === 0) return { x: 0, y: 0 }
  let sx = 0
  let sy = 0
  for (const p of pts) {
    sx += p.x
    sy += p.y
  }
  return { x: sx / pts.length, y: sy / pts.length }
}

function getClusterRadius(pts: { x: number; y: number }[], center: { x: number; y: number }, minR: number): number {
  let maxD = 0
  for (const p of pts) {
    const d = Math.hypot(p.x - center.x, p.y - center.y)
    if (d > maxD) maxD = d
  }
  return Math.max(minR, maxD)
}

function makeOnce(sp: MartialRenderHost) {
  const flags = (sp.burstFlags ??= {})
  return (key: string, cond: boolean, fn: () => void) => {
    if (cond && !flags[key]) {
      flags[key] = true
      fn()
    }
  }
}

// ============================================================================
// 專屬藝術繪製原語（音符、閃電、新月、聖翼、玫瑰窗、菌蓋、光柱、鎖鏈、波紋帶）
// ============================================================================

/** 繪製高張力發光音符（八分音符：橢圓符頭 + 符幹 + 優雅符尾） */
function drawMusicalNote(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rot: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || size <= 1.5) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const rx = safeR(size * 0.44)
  const ry = safeR(size * 0.31)
  const stemH = size * 1.48

  const traceNote = (pad: number) => {
    ctx.beginPath()
    ctx.ellipse(0, 0, safeR(rx + pad), safeR(ry + pad * 0.7), -0.35, 0, Math.PI * 2)
  }

  // 1. 深墨描底
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.fillStyle = colors.ink
  ctx.strokeStyle = colors.ink
  traceNote(Math.max(1.4, size * 0.14))
  ctx.fill()
  ctx.lineWidth = Math.max(2.6, size * 0.3)
  ctx.beginPath()
  ctx.moveTo(rx * 0.8, -ry * 0.2)
  ctx.lineTo(rx * 0.8, -stemH)
  ctx.quadraticCurveTo(rx * 2.5, -stemH * 0.72, rx * 1.65, -stemH * 0.28)
  ctx.stroke()

  // 2. 飽和主色
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = colors.primary
  ctx.strokeStyle = colors.primary
  traceNote(0)
  ctx.fill()
  ctx.lineWidth = Math.max(1.5, size * 0.16)
  ctx.beginPath()
  ctx.moveTo(rx * 0.8, -ry * 0.2)
  ctx.lineTo(rx * 0.8, -stemH)
  ctx.quadraticCurveTo(rx * 2.5, -stemH * 0.72, rx * 1.65, -stemH * 0.28)
  ctx.stroke()

  // 3. 熾白高光
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.92)
  ctx.fillStyle = colors.core
  ctx.beginPath()
  ctx.ellipse(-rx * 0.18, -ry * 0.16, safeR(rx * 0.42), safeR(ry * 0.28), -0.35, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(0.9, size * 0.08)
  ctx.beginPath()
  ctx.moveTo(rx * 0.8, -ry * 0.35)
  ctx.lineTo(rx * 0.8, -stemH * 0.96)
  ctx.stroke()

  ctx.restore()
}

/** 繪製波浪／螺旋／鋸齒音律絲帶 */
function drawWaveRibbon(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  amp: number,
  cycles: number,
  phase: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  startFrac = 0,
  endFrac = 1,
  jagged = false,
): void {
  if (alpha <= 0.01 || endFrac <= startFrac + 0.005) return
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  if (dist < 1) return
  const ux = dx / dist
  const uy = dy / dist
  const nx = -uy
  const ny = ux
  const steps = Math.max(16, Math.min(56, Math.round(dist / 7)))

  const pts: { x: number; y: number }[] = []
  for (let i = 0; i <= steps; i++) {
    const f = startFrac + ((endFrac - startFrac) * i) / steps
    const env = Math.sin(f * Math.PI)
    const raw = f * cycles * Math.PI * 2 + phase
    let wave = Math.sin(raw)
    if (jagged) {
      // 銳利鋸齒調和波（毒舌諷刺音浪）
      const saw = (2 / Math.PI) * Math.asin(Math.sin(raw))
      wave = saw * 0.72 + Math.sin(raw * 2.5) * 0.28
    }
    const off = wave * amp * (0.28 + 0.72 * env)
    pts.push({
      x: x0 + dx * f + nx * off,
      y: y0 + dy * f + ny * off,
    })
  }
  if (pts.length < 2) return

  const strokePoly = () => {
    ctx.beginPath()
    ctx.moveTo(pts[0]!.x, pts[0]!.y)
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i]!.x, pts[i]!.y)
    }
    ctx.stroke()
  }

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = jagged ? 'miter' : 'round'

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.86)
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = Math.max(1.4, width * 1.55)
  strokePoly()

  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = Math.max(1, width)
  strokePoly()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(0.9, width * 0.35)
  strokePoly()

  ctx.restore()
}

/** 繪製高對比垂直聖光柱／孢子噴柱／奧術天柱 */
function drawVerticalColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  halfW: number,
  height: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || halfW <= 1 || height <= 2) return
  ctx.save()
  const topY = y - height

  // 1. 深墨側邊對比影
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.45)
  const inkGrad = ctx.createLinearGradient(x - halfW * 1.25, y, x + halfW * 1.25, y)
  inkGrad.addColorStop(0, 'rgba(0,0,0,0)')
  inkGrad.addColorStop(0.22, colors.ink)
  inkGrad.addColorStop(0.78, colors.ink)
  inkGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = inkGrad
  ctx.fillRect(x - halfW * 1.25, topY, halfW * 2.5, height)

  // 2. 飽和主色光柱（由底向上柔和漸隱）
  ctx.globalAlpha = Math.min(1, alpha * 0.72)
  const bodyGrad = ctx.createLinearGradient(x, y, x, topY)
  bodyGrad.addColorStop(0, colors.primary)
  bodyGrad.addColorStop(0.62, colors.primary)
  bodyGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = bodyGrad
  ctx.fillRect(x - halfW, topY, halfW * 2, height)

  // 3. 熾白光核（lighter）
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.88)
  const coreGrad = ctx.createLinearGradient(x, y, x, topY)
  coreGrad.addColorStop(0, colors.core)
  coreGrad.addColorStop(0.55, colors.core)
  coreGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = coreGrad
  ctx.fillRect(x - halfW * 0.38, topY, halfW * 0.76, height)

  ctx.restore()
}

/** 繪製三尖星冠（改寫史詩盟友頭頂徽記） */
function drawStarCrown(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || size <= 2) return
  ctx.save()
  ctx.translate(x, y)
  const w = size
  const h = size * 0.62

  const traceCrown = () => {
    ctx.beginPath()
    ctx.moveTo(-w * 0.52, h * 0.35)
    ctx.lineTo(-w * 0.62, -h * 0.35)
    ctx.lineTo(-w * 0.22, 0)
    ctx.lineTo(0, -h * 0.68)
    ctx.lineTo(w * 0.22, 0)
    ctx.lineTo(w * 0.62, -h * 0.35)
    ctx.lineTo(w * 0.52, h * 0.35)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = Math.max(2.4, size * 0.16)
  ctx.lineJoin = 'round'
  traceCrown()
  ctx.stroke()

  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = colors.primary
  traceCrown()
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.1, size * 0.08)
  traceCrown()
  ctx.stroke()

  ctx.restore()
}

/** 繪製聖潔天使雙翼弧線（聖血庇護） */
function drawAngelicWings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  span: number,
  spread: number,
  colors: { ink: string; primary: string; secondary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || span <= 3) return
  ctx.save()
  ctx.translate(cx, cy)

  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    for (let f = 0; f < 3; f++) {
      const featherSpan = span * (1 - f * 0.19) * spread
      const lift = span * (0.58 - f * 0.2) * spread
      const yOff = f * span * 0.11

      const traceFeather = () => {
        ctx.beginPath()
        ctx.moveTo(span * 0.14, yOff)
        ctx.quadraticCurveTo(featherSpan * 0.58, -lift * 1.15 + yOff, featherSpan, -lift * 0.45 + yOff)
        ctx.quadraticCurveTo(featherSpan * 0.64, -lift * 0.25 + yOff + span * 0.14, span * 0.18, yOff + span * 0.12)
        ctx.closePath()
      }

      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = Math.min(1, alpha * 0.85)
      ctx.strokeStyle = colors.ink
      ctx.lineWidth = Math.max(2.2, span * 0.075)
      traceFeather()
      ctx.stroke()

      ctx.globalAlpha = Math.min(1, alpha * (0.95 - f * 0.1))
      ctx.fillStyle = f === 0 ? colors.primary : colors.secondary
      traceFeather()
      ctx.fill()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = Math.min(1, alpha * 0.85)
      ctx.strokeStyle = colors.core
      ctx.lineWidth = Math.max(1.1, span * 0.032)
      ctx.beginPath()
      ctx.moveTo(span * 0.18, yOff + span * 0.03)
      ctx.quadraticCurveTo(featherSpan * 0.56, -lift * 0.88 + yOff, featherSpan * 0.94, -lift * 0.44 + yOff)
      ctx.stroke()
    }
    ctx.restore()
  }

  ctx.restore()
}

/** 繪製銀月彎月徽記（銀月撲殺） */
function drawCrescentMoon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rot: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || radius <= 2) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  const r = safeR(radius)

  const traceMoon = (pad: number) => {
    const ro = safeR(r + pad)
    ctx.beginPath()
    ctx.arc(0, 0, ro, -Math.PI * 0.68, Math.PI * 0.68, false)
    ctx.arc(ro * 0.46, 0, safeR(ro * 0.8), Math.PI * 0.56, -Math.PI * 0.56, true)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.88)
  ctx.fillStyle = colors.ink
  traceMoon(Math.max(1.6, r * 0.1))
  ctx.fill()

  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = colors.primary
  traceMoon(0)
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.92)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.2, r * 0.09)
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 0.9), -Math.PI * 0.58, Math.PI * 0.58, false)
  ctx.stroke()

  ctx.restore()
}

/** 繪製分岔元素閃電（元素巨獸狂潮） */
function drawForkedLightning(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  rand: (n: number) => number,
): void {
  if (alpha <= 0.01) return
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  if (dist < 2) return
  const nx = -dy / dist
  const ny = dx / dist
  const segs = Math.max(5, Math.min(12, Math.round(dist / 26)))
  const jitter = Math.min(dist * 0.22, 26)

  const mainPts: { x: number; y: number }[] = [{ x: x0, y: y0 }]
  for (let i = 1; i < segs; i++) {
    const f = i / segs
    const off = (rand(seed + i * 19.7) - 0.5) * 2 * jitter * Math.sin(f * Math.PI)
    mainPts.push({ x: x0 + dx * f + nx * off, y: y0 + dy * f + ny * off })
  }
  mainPts.push({ x: x1, y: y1 })

  // 兩道分支電弧
  const forks: { x: number; y: number }[][] = []
  for (let b = 0; b < 2; b++) {
    const idx = Math.max(1, Math.min(mainPts.length - 2, Math.floor((0.35 + b * 0.3) * segs)))
    const base = mainPts[idx]!
    const ang = Math.atan2(dy, dx) + (b === 0 ? 0.62 : -0.65) + (rand(seed + b * 41.3) - 0.5) * 0.4
    const len = dist * (0.24 + rand(seed + b * 23.1) * 0.14)
    const midX = base.x + Math.cos(ang) * len * 0.52 + (rand(seed + b * 53.7) - 0.5) * 12
    const midY = base.y + Math.sin(ang) * len * 0.52 + (rand(seed + b * 61.9) - 0.5) * 12
    const endX = base.x + Math.cos(ang) * len
    const endY = base.y + Math.sin(ang) * len
    forks.push([base, { x: midX, y: midY }, { x: endX, y: endY }])
  }

  const drawPath = (pts: { x: number; y: number }[]) => {
    ctx.beginPath()
    ctx.moveTo(pts[0]!.x, pts[0]!.y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
    ctx.stroke()
  }

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'miter'

  // 墨線外層
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.85)
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = Math.max(2, width * 1.75)
  drawPath(mainPts)
  ctx.lineWidth = Math.max(1.4, width * 1.1)
  for (const fk of forks) drawPath(fk)

  // 主色電弧
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = Math.max(1.2, width)
  drawPath(mainPts)
  ctx.lineWidth = Math.max(0.9, width * 0.62)
  for (const fk of forks) drawPath(fk)

  // 熾白內核
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(0.9, width * 0.42)
  drawPath(mainPts)
  ctx.lineWidth = Math.max(0.7, width * 0.28)
  for (const fk of forks) drawPath(fk)

  ctx.restore()
}

/** 繪製發光螢光菌蓋（共生菌幕／朽界菌潮） */
function drawFungalCap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  colors: { ink: string; primary: string; secondary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || r <= 2) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  const rad = safeR(r)

  // 菌柄
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.fillStyle = colors.ink
  ctx.fillRect(-rad * 0.28 - 1.2, 0, rad * 0.56 + 2.4, rad * 0.78 + 1.5)
  ctx.fillStyle = colors.secondary
  ctx.fillRect(-rad * 0.24, 0, rad * 0.48, rad * 0.74)

  // 菌傘外廓
  const traceCap = (pad: number) => {
    const cr = safeR(rad + pad)
    ctx.beginPath()
    ctx.arc(0, 0, cr, Math.PI, 0, false)
    ctx.quadraticCurveTo(0, cr * 0.34, -cr, 0)
    ctx.closePath()
  }

  ctx.fillStyle = colors.ink
  traceCap(Math.max(1.4, rad * 0.16))
  ctx.fill()

  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = colors.primary
  traceCap(0)
  ctx.fill()

  // 發光孢點
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.92)
  ctx.fillStyle = colors.core
  const spots = [
    { sx: -rad * 0.42, sy: -rad * 0.32, sr: rad * 0.16 },
    { sx: rad * 0.05, sy: -rad * 0.58, sr: rad * 0.19 },
    { sx: rad * 0.44, sy: -rad * 0.26, sr: rad * 0.14 },
  ]
  for (const sp of spots) {
    ctx.beginPath()
    ctx.arc(sp.sx, sp.sy, safeR(sp.sr), 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

/** 繪製奧術反制鎖鏈（破魔反制鎖） */
function drawArcaneChain(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  linkLen: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01) return
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  if (dist < 3) return
  const ang = Math.atan2(dy, dx)
  const step = Math.max(8, linkLen)
  const count = Math.max(2, Math.floor(dist / step))

  ctx.save()
  ctx.translate(x0, y0)
  ctx.rotate(ang)

  for (let i = 0; i < count; i++) {
    const cx = (i + 0.5) * (dist / count)
    const rx = safeR(step * 0.42)
    const ry = safeR(i % 2 === 0 ? width * 0.95 : width * 0.5)

    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = Math.min(1, alpha * 0.88)
    ctx.strokeStyle = colors.ink
    ctx.lineWidth = Math.max(2.2, width * 0.72)
    ctx.beginPath()
    ctx.ellipse(cx, 0, rx, ry, 0, 0, Math.PI * 2)
    ctx.stroke()

    ctx.globalAlpha = Math.min(1, alpha)
    ctx.strokeStyle = colors.primary
    ctx.lineWidth = Math.max(1.3, width * 0.44)
    ctx.beginPath()
    ctx.ellipse(cx, 0, rx, ry, 0, 0, Math.PI * 2)
    ctx.stroke()

    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = Math.min(1, alpha * 0.85)
    ctx.strokeStyle = colors.core
    ctx.lineWidth = Math.max(0.8, width * 0.2)
    ctx.beginPath()
    ctx.ellipse(cx, 0, safeR(rx * 0.86), safeR(ry * 0.82), 0, -0.4, Math.PI * 0.75)
    ctx.stroke()
  }

  ctx.restore()
}

/** 繪製熾陽神槍菱形槍尖 */
function drawSpearhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  halfW: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || len <= 2) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  const traceHead = (pad: number) => {
    ctx.beginPath()
    ctx.moveTo(len + pad, 0)
    ctx.lineTo(0, -(halfW + pad))
    ctx.lineTo(-len * 0.48 - pad * 0.5, 0)
    ctx.lineTo(0, halfW + pad)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.fillStyle = colors.ink
  traceHead(Math.max(1.6, halfW * 0.25))
  ctx.fill()

  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = colors.primary
  traceHead(0)
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  ctx.fillStyle = colors.core
  ctx.beginPath()
  ctx.moveTo(len * 0.82, 0)
  ctx.lineTo(0, -halfW * 0.52)
  ctx.lineTo(-len * 0.3, 0)
  ctx.lineTo(0, halfW * 0.52)
  ctx.closePath()
  ctx.fill()

  ctx.restore()
}

// ============================================================================
// 初始化函式（預置隕星／星片／日冕耀斑）
// ============================================================================

export function initArcaneDivineNatureVfx(
  sp: MartialRenderHost,
  spec: SubclassVfxSpec,
  cw: number,
  ch: number,
  h: MartialRenderHelpers,
): void {
  sp.burstFlags = sp.burstFlags ?? {}
  if (!PRESETS_VFX3.has(spec.preset)) return

  const fx = (sp.ev.fromX / 100) * cw
  const fy = (sp.ev.fromY / 100) * ch
  const tgts =
    sp.ev.targets.length > 0
      ? sp.ev.targets.map((p) => ({ x: (p.x / 100) * cw, y: (p.y / 100) * ch }))
      : [{ x: fx, y: fy }]
  const center = getCentroid(tgts)
  const scale = Math.max(1, Math.min(cw, ch) / 720)

  if (spec.preset === 'bard_symphony_waltz' && spec.variant === 'stolen_fireball') {
    for (let i = 0; i < tgts.length; i++) {
      const pt = tgts[i]!
      const startT = 0.14 + Math.min(0.14, i * 0.04)
      sp.meteors.push({
        tx: pt.x,
        ty: pt.y,
        sx: pt.x + (h.rand(sp.seed + i * 11.3) - 0.5) * 32 * scale,
        sy: pt.y - Math.max(150 * scale, ch * 0.32),
        startT,
        hitT: startT + 0.26,
        size: 26 * scale,
        exploded: false,
      })
    }
  } else if (spec.preset === 'arcane_prism_cataclysm' && spec.variant === 'overchannel_cataclysm') {
    // 主奧術天墜隕星（垂直轟落目標重心）
    sp.meteors.push({
      tx: center.x,
      ty: center.y,
      sx: center.x,
      sy: center.y - Math.max(210 * scale, ch * 0.44),
      startT: 0.2,
      hitT: 0.48,
      size: 40 * scale,
      exploded: false,
    })
    // 次級星片隨行墜落
    const shardCount = Math.max(4, Math.min(8, spec.count ?? Math.max(4, tgts.length + 2)))
    for (let i = 0; i < shardCount; i++) {
      const base = tgts[i % tgts.length]!
      const ang = h.rand(sp.seed + i * 17.9) * Math.PI * 2
      const dist = (18 + h.rand(sp.seed + i * 29.1) * 62) * scale
      const tx = base.x + Math.cos(ang) * dist
      const ty = base.y + Math.sin(ang) * dist * 0.68
      const startT = 0.26 + (i / shardCount) * 0.2
      sp.meteors.push({
        tx,
        ty,
        sx: tx + (h.rand(sp.seed + i * 7.3) - 0.5) * 60 * scale,
        sy: ty - Math.max(170 * scale, ch * 0.36),
        startT,
        hitT: startT + 0.2,
        size: (14 + h.rand(sp.seed + i * 13.1) * 8) * scale,
        exploded: false,
      })
    }
  } else if (spec.preset === 'divine_corona_sanctuary' && spec.variant === 'corona_of_light') {
    // 0 號位：降臨目標中心上空的微型烈日
    sp.meteors.push({
      tx: center.x,
      ty: center.y - 26 * scale,
      sx: center.x,
      sy: center.y - Math.max(200 * scale, ch * 0.4),
      startT: 0.04,
      hitT: 0.38,
      size: 46 * scale,
      exploded: false,
    })
    // 1..N 號位：爆發後的日冕耀斑雨
    const flareCount = Math.max(5, Math.min(8, tgts.length + 3))
    for (let i = 0; i < flareCount; i++) {
      const pt = tgts[i % tgts.length]!
      const ang = h.rand(sp.seed + i * 21.7) * Math.PI * 2
      const dist = (10 + h.rand(sp.seed + i * 31.3) * 44) * scale
      const startT = 0.38 + (i / flareCount) * 0.16
      sp.meteors.push({
        tx: pt.x + Math.cos(ang) * dist,
        ty: pt.y + Math.sin(ang) * dist * 0.66,
        sx: center.x,
        sy: center.y - 26 * scale,
        startT,
        hitT: startT + 0.18,
        size: (14 + h.rand(sp.seed + i * 9.7) * 7) * scale,
        exploded: false,
      })
    }
  }
}

// ============================================================================
// 主渲染分派入口
// ============================================================================

export function renderArcaneDivineNatureVfx(rc: SubclassVfxRenderCtx): boolean {
  const { spec } = rc
  if (!PRESETS_VFX3.has(spec.preset)) return false

  const tgts = rc.targets.length > 0 ? rc.targets : [{ x: rc.fromX, y: rc.fromY }]
  const pal: Palette = {
    ink: spec.ink || '#1a0b2e',
    primary: spec.primary || '#d946ef',
    secondary: spec.secondary || '#a855f7',
    core: spec.core || '#ffffff',
    accent: spec.accent ?? spec.secondary ?? '#facc15',
  }

  switch (spec.preset) {
    case 'bard_symphony_waltz':
      renderBardSymphonyWaltz(rc, tgts, pal)
      return true
    case 'divine_corona_sanctuary':
      renderDivineCoronaSanctuary(rc, tgts, pal)
      return true
    case 'nature_lunar_spore':
      renderNatureLunarSpore(rc, tgts, pal)
      return true
    case 'arcane_prism_cataclysm':
      renderArcanePrismCataclysm(rc, tgts, pal)
      return true
    default:
      return false
  }
}

// ============================================================================
// 11. 吟遊詩人 — bard_symphony_waltz（逸聞／劍詠學院）
// ============================================================================

function renderBardSymphonyWaltz(
  rc: SubclassVfxRenderCtx,
  tgts: { x: number; y: number }[],
  pal: Palette,
): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, crit, h } = rc
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 11-1. 毒舌諷刺 (biting_satire) ──
  if (variant === 'biting_satire' || !variant) {
    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!
      const waveP = h.clamp((t - 0.03) / 0.48, 0, 1)
      const tailFrac = h.clamp((waveP - 0.45) / 0.55, 0, 1)
      const headFrac = h.easeOutCubic(Math.min(1, waveP * 1.18))
      const waveAlpha = t < 0.65 ? Math.sin(h.clamp(t / 0.65, 0, 1) * Math.PI) : 0

      if (waveAlpha > 0.01) {
        // 帶刺鋸齒洋紅紫音浪
        drawWaveRibbon(
          ctx,
          fromX,
          fromY,
          pt.x,
          pt.y,
          unitR * 0.42,
          4.2,
          -t * 18 + ti * 1.3,
          6.4 * s,
          pal,
          waveAlpha,
          tailFrac,
          headFrac,
          true,
        )
        // 次層紫羅蘭諧波
        drawWaveRibbon(
          ctx,
          fromX,
          fromY,
          pt.x,
          pt.y,
          unitR * 0.24,
          6.5,
          t * 22 + ti,
          3.4 * s,
          { ink: pal.ink, primary: pal.secondary, core: pal.core },
          waveAlpha * 0.8,
          tailFrac,
          headFrac,
          false,
        )
      }

      // 飛馳風格化音符
      const noteCount = 5
      for (let i = 0; i < noteCount; i++) {
        const np = h.clamp((t - 0.05 - i * 0.06) / 0.44, 0, 1)
        if (np <= 0 || np >= 1) continue
        const ep = h.easeOutCubic(np)
        const ang = Math.atan2(pt.y - fromY, pt.x - fromX)
        const nx = -Math.sin(ang)
        const ny = Math.cos(ang)
        const wobble = Math.sin(np * Math.PI * 3.5 + i * 1.9) * unitR * 0.34
        const mx = fromX + (pt.x - fromX) * ep + nx * wobble
        const my = fromY + (pt.y - fromY) * ep + ny * wobble
        const na = Math.sin(np * Math.PI)
        drawMusicalNote(
          ctx,
          mx,
          my,
          (12 + (i % 2) * 3) * s,
          Math.sin(t * 14 + i) * 0.35,
          { ink: pal.ink, primary: i % 2 === 0 ? pal.primary : pal.accent, core: pal.core },
          na,
        )
      }

      // 目標心靈羽筆爆裂
      const hitP = h.clamp((t - 0.42) / 0.52, 0, 1)
      once(`satire_hit_${ti}`, hitP > 0, () => {
        if (ti === 0) h.triggerShakeOnce(0.42, crit ? 1.15 : 0.78)
        h.burstParticles(pt.x, pt.y, crit ? 24 : 16, t, {
          speedMin: 2.2,
          speedMax: 7.4,
          sizeMin: 3.0,
          sizeMax: 6.4,
          colors: [pal.core, pal.primary, pal.secondary, pal.accent],
          lifeMin: 0.24,
          lifeMax: 0.48,
          shape: 'diamond',
          drag: 0.9,
        })
      })

      if (hitP > 0 && hitP < 1) {
        const ha = 1 - hitP
        const eHit = h.easeOutCubic(hitP)
        // 銳利交叉心靈羽刺閃光
        drawStarFlare(ctx, pt.x, pt.y, unitR * (1.28 * eHit + 0.35) * ha, unitR * 0.16 * ha, 4, 0.35 + hitP * 0.6, pal, ha)
        for (let k = 0; k < 4; k++) {
          const ka = (k * Math.PI) / 2 + 0.45 + ti * 0.2
          const len = unitR * (0.65 + 0.85 * eHit)
          drawBeamLine(
            ctx,
            pt.x + Math.cos(ka) * unitR * 0.18 * eHit,
            pt.y + Math.sin(ka) * unitR * 0.18 * eHit,
            pt.x + Math.cos(ka) * len,
            pt.y + Math.sin(ka) * len,
            4.2 * s * ha,
            { ink: pal.ink, primary: pal.secondary, core: pal.core },
            ha,
          )
        }
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.25 + 1.15 * eHit)), 4.2 * s * ha, pal.primary, ha * 0.92, 0.72)
      }
    }
    return
  }

  // ── 11-2. 秘典借法・熾星爆 (stolen_fireball) ──
  if (variant === 'stolen_fireball') {
    const firePal = { ink: '#3b0714', primary: '#f97316', core: '#fff7ed' }
    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!
      const ringX = pt.x
      const ringY = pt.y - unitR * 1.65

      // 懸浮奧術秘典符文環展開
      const openP = h.clamp(t / 0.18, 0, 1)
      const closeA = t < 0.56 ? 1 : h.clamp(1 - (t - 0.56) / 0.22, 0, 1)
      if (closeA > 0.01) {
        const ringR = safeR(unitR * 0.92 * h.easeOutCubic(openP))
        drawRunicRing(ctx, ringX, ringY, ringR, t * 2.6 + ti, 6, pal, closeA * 0.95, 0.52, 2.6 * s)
        // 秘典書頁雙翼菱輝
        drawStarFlare(ctx, ringX, ringY, ringR * 0.52, ringR * 0.16, 4, -t * 1.8, pal, closeA * 0.85)
      }

      // 熾紅洋紅星隕下墜
      const shard = sp.meteors[ti]
      const startT = shard?.startT ?? 0.14
      const hitT = shard?.hitT ?? 0.4
      const sx = shard?.sx ?? ringX
      const sy = shard?.sy ?? ringY
      const tx = shard?.tx ?? pt.x
      const ty = shard?.ty ?? pt.y

      if (t >= startT && t < hitT) {
        const mp = h.clamp((t - startT) / Math.max(0.05, hitT - startT), 0, 1)
        const ep = h.easeInQuad(mp)
        const mx = sx + (tx - sx) * ep
        const my = sy + (ty - sy) * ep
        const tailX = sx + (tx - sx) * Math.max(0, ep - 0.34)
        const tailY = sy + (ty - sy) * Math.max(0, ep - 0.34)
        drawBeamLine(ctx, tailX, tailY, mx, my, 10 * s, firePal, 0.95)
        drawBeamLine(ctx, tailX, tailY, mx, my, 5.5 * s, pal, 0.85)
        h.drawGlowOrb(ctx, mx, my, safeR(22 * s), pal.core, '#f97316', pal.primary, 0.98)
        drawStarFlare(ctx, mx, my, 28 * s, 9 * s, 5, t * 9, firePal, 0.96)
      }

      // 雙重火炎＋心靈衝擊環與音符星火爆炸
      const expP = h.clamp((t - hitT) / Math.max(0.15, 1 - hitT), 0, 1)
      once(`stolen_fb_${ti}`, expP > 0, () => {
        if (shard) shard.exploded = true
        if (ti === 0) h.triggerShakeOnce(hitT, crit ? 1.38 : 1.08)
        h.burstParticles(tx, ty, crit ? 32 : 24, t, {
          speedMin: 2.6,
          speedMax: 9.2,
          sizeMin: 3.2,
          sizeMax: 7.4,
          colors: [pal.core, '#fb923c', '#ef4444', pal.primary, pal.secondary],
          lifeMin: 0.28,
          lifeMax: 0.56,
          shape: 'spark',
          gravity: 0.06,
          drag: 0.91,
        })
      })

      if (expP > 0 && expP < 1) {
        const ea = 1 - expP
        const ee = h.easeOutCubic(expP)
        h.drawGlowOrb(ctx, tx, ty, safeR(unitR * (1.75 * (1 - expP * 0.45))), pal.core, '#f97316', pal.primary, ea * 0.92)
        // 火炎外環 + 心靈洋紅內環
        h.drawShockRing(ctx, tx, ty, safeR(unitR * (0.3 + 2.05 * ee)), 7.5 * s * ea, '#f97316', ea, 0.68)
        h.drawShockRing(ctx, tx, ty, safeR(unitR * (0.2 + 1.5 * ee)), 5.2 * s * ea, pal.primary, ea * 0.95, 0.68)
        drawStarFlare(ctx, tx, ty, unitR * 1.45 * ea, unitR * 0.34 * ea, 8, expP * 2.4, firePal, ea)

        // 四散飛舞音符火花
        for (let n = 0; n < 6; n++) {
          const na = (n * Math.PI * 2) / 6 + sp.seed * 0.1 + expP * 0.8
          const nr = unitR * (0.45 + 1.55 * ee)
          drawMusicalNote(
            ctx,
            tx + Math.cos(na) * nr,
            ty + Math.sin(na) * nr * 0.72 - expP * 18 * s,
            11 * s * ea,
            na * 0.3,
            { ink: pal.ink, primary: n % 2 === 0 ? '#fb923c' : pal.primary, core: pal.core },
            ea,
          )
        }
      }
    }
    return
  }

  // ── 11-3. 改寫史詩 (chronicle_rewriting, grand) ──
  if (variant === 'chronicle_rewriting') {
    const center = getCentroid(tgts)
    const spanR = getClusterRadius(tgts, center, unitR * 1.8)
    const goldPal = { ink: pal.ink, primary: '#facc15', core: '#fefce8' }

    once('chronicle_burst', t >= 0.24, () => {
      h.triggerShakeOnce(0.24, 0.75)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 16, t, {
          speedMin: 1.4,
          speedMax: 4.8,
          sizeMin: 2.8,
          sizeMax: 5.8,
          colors: ['#fefce8', '#facc15', pal.primary, pal.secondary],
          lifeMin: 0.36,
          lifeMax: 0.68,
          shape: 'diamond',
          gravity: -0.07,
          drag: 0.94,
        })
      }
    })

    // 宏偉金紫五線譜光帶橫掃全體盟友
    const sweepP = h.clamp((t - 0.03) / 0.62, 0, 1)
    const staveAlpha = t < 0.88 ? Math.sin(h.clamp(t / 0.88, 0, 1) * Math.PI) : 0
    if (staveAlpha > 0.01) {
      const xStart = Math.min(fromX, center.x - spanR * 1.15)
      const xEnd = Math.max(fromX, center.x + spanR * 1.15)
      const endFrac = h.easeOutCubic(Math.min(1, sweepP * 1.25))
      const startFrac = h.clamp((t - 0.48) / 0.4, 0, 0.85)
      for (let line = -2; line <= 2; line++) {
        const yBase = center.y + line * 9.5 * s
        drawWaveRibbon(
          ctx,
          xStart,
          yBase,
          xEnd,
          yBase - 14 * s,
          unitR * 0.42,
          2.2,
          t * 5 + line * 0.22,
          (line === 0 ? 3.2 : 2.0) * s,
          line % 2 === 0 ? goldPal : pal,
          staveAlpha * (line === 0 ? 0.95 : 0.78),
          startFrac,
          endFrac,
          false,
        )
      }
    }

    // 每位盟友：腳下輝光譜環、升騰音符、頭頂閃耀金色星冠
    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!
      const allyP = h.clamp((t - 0.16 - (ti % 4) * 0.04) / 0.8, 0, 1)
      if (allyP <= 0) continue
      const aAlpha = Math.sin(allyP * Math.PI)
      const rise = h.easeOutCubic(Math.min(1, allyP * 1.6))

      drawRunicRing(ctx, pt.x, pt.y + unitR * 0.24, safeR(unitR * (0.78 + 0.24 * rise)), t * 1.8 + ti, 6, goldPal, aAlpha * 0.88, 0.56, 2.2 * s)
      h.drawGlowOrb(ctx, pt.x, pt.y - unitR * 0.25, safeR(unitR * 0.95), '#fefce8', '#facc15', pal.primary, aAlpha * 0.5)

      // 頭頂金色星冠
      const crownY = pt.y - unitR * (0.98 + 0.16 * Math.sin(allyP * Math.PI))
      drawStarCrown(ctx, pt.x, crownY, 22 * s * (0.7 + 0.3 * rise), goldPal, aAlpha)
      drawStarFlare(ctx, pt.x, crownY - 12 * s, 18 * s * aAlpha, 4.5 * s * aAlpha, 4, t * 2.5, goldPal, aAlpha)

      // 升騰音符
      for (let n = 0; n < 3; n++) {
        const np = (allyP * 1.4 + n * 0.33) % 1
        const nx = pt.x + Math.cos(t * 3.5 + n * 2.1 + ti) * unitR * 0.62
        const ny = pt.y + unitR * 0.25 - np * unitR * 1.65
        drawMusicalNote(
          ctx,
          nx,
          ny,
          10.5 * s,
          Math.sin(t * 6 + n) * 0.28,
          n % 2 === 0 ? goldPal : pal,
          aAlpha * Math.sin(np * Math.PI),
        )
      }
    }
    return
  }

  // ── 11-4. 守禦劍花 (defensive_flourish) ──
  if (variant === 'defensive_flourish') {
    const pt = tgts[0]!
    const targetAng = Math.hypot(pt.x - fromX, pt.y - fromY) > 1 ? Math.atan2(pt.y - fromY, pt.x - fromX) : 0

    // 施法者周身雙玫瑰金音律劍帶環繞護體
    const orbitAlpha = Math.sin(h.clamp(t / 0.94, 0, 1) * Math.PI)
    if (orbitAlpha > 0.01) {
      const r1 = safeR(unitR * 1.08)
      const r2 = safeR(unitR * 0.86)
      const spin = t * Math.PI * 3.2
      drawTripleArc(ctx, fromX, fromY, r1, spin, spin + Math.PI * 1.28, 7.5 * s, pal, orbitAlpha, 0.66)
      drawTripleArc(
        ctx,
        fromX,
        fromY,
        r2,
        -spin + 1.1,
        -spin + 1.1 + Math.PI * 1.2,
        5.5 * s,
        { ink: pal.ink, primary: pal.accent, core: pal.core },
        orbitAlpha * 0.9,
        0.66,
      )
      // 環繞劍花音符點綴
      for (let i = 0; i < 2; i++) {
        const na = spin + i * Math.PI + 1.1
        drawMusicalNote(
          ctx,
          fromX + Math.cos(na) * r1,
          fromY + Math.sin(na) * r1 * 0.66,
          10 * s,
          Math.sin(t * 10 + i) * 0.25,
          pal,
          orbitAlpha,
        )
      }
    }

    // 俐落共鳴軍刀斬弧朝向目標
    const slashP = h.clamp((t - 0.18) / 0.48, 0, 1)
    once('def_flourish_hit', slashP >= 0.28, () => {
      h.triggerShakeOnce(0.3, crit ? 1.1 : 0.72)
      h.burstParticles(pt.x, pt.y, crit ? 22 : 14, t, {
        speedMin: 2.2,
        speedMax: 6.8,
        sizeMin: 2.6,
        sizeMax: 5.4,
        colors: [pal.core, pal.primary, pal.accent],
        lifeMin: 0.22,
        lifeMax: 0.42,
        shape: 'spark',
        dirAngle: targetAng,
        spread: 1.1,
        drag: 0.9,
      })
    })

    if (slashP > 0 && slashP < 1) {
      const sa = Math.sin(slashP * Math.PI)
      const sweep = h.easeOutCubic(Math.min(1, slashP * 1.6))
      const cx = fromX + (pt.x - fromX) * 0.62
      const cy = fromY + (pt.y - fromY) * 0.62
      drawTripleArc(
        ctx,
        cx,
        cy,
        safeR(unitR * 1.48),
        targetAng - 1.25,
        targetAng - 1.25 + 2.5 * sweep,
        12 * s * sa,
        pal,
        sa,
        0.78,
      )
      drawStarFlare(ctx, pt.x, pt.y, unitR * 0.95 * sa, unitR * 0.18 * sa, 4, targetAng + 0.4, pal, sa)
      h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.25 + 0.95 * slashP)), 3.6 * s * sa, pal.accent, sa * 0.85, 0.72)
    }
    return
  }

  // ── 11-5. 裂空迴旋舞 (slashing_flourish) ──
  if (variant === 'slashing_flourish') {
    const spinP = h.clamp(t / 0.86, 0, 1)
    const spinAlpha = Math.sin(spinP * Math.PI)
    const maxR = Math.max(unitR * 2.15, getClusterRadius(tgts, { x: fromX, y: fromY }, unitR * 1.9) + unitR * 0.4)

    once('slash_flourish_hit', t >= 0.26, () => {
      h.triggerShakeOnce(0.26, crit ? 1.25 : 0.95)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 16, t, {
          speedMin: 2.5,
          speedMax: 7.6,
          sizeMin: 2.8,
          sizeMax: 5.8,
          colors: [pal.core, pal.primary, pal.secondary, pal.accent],
          lifeMin: 0.22,
          lifeMax: 0.45,
          shape: 'spark',
          drag: 0.9,
        })
      }
    })

    // 360° 雙螺旋玫瑰金與洋紅劍舞絲帶
    if (spinAlpha > 0.01) {
      const baseSpin = t * Math.PI * 5.2
      const expand = h.easeOutCubic(Math.min(1, t * 2.2))
      for (let hIdx = 0; hIdx < 2; hIdx++) {
        const phase = hIdx * Math.PI
        const rOuter = safeR(maxR * (0.48 + 0.52 * expand))
        const rInner = safeR(maxR * (0.3 + 0.42 * expand))
        const col = hIdx === 0 ? pal : { ink: pal.ink, primary: pal.secondary, core: pal.core }
        drawTripleArc(ctx, fromX, fromY, rOuter, baseSpin + phase, baseSpin + phase + Math.PI * 1.35, 11 * s * spinAlpha, col, spinAlpha, 0.68)
        drawTripleArc(ctx, fromX, fromY, rInner, -baseSpin + phase, -baseSpin + phase + Math.PI * 1.15, 7 * s * spinAlpha, { ink: pal.ink, primary: pal.accent, core: pal.core }, spinAlpha * 0.9, 0.68)
      }
      // 擴張和弦衝擊波
      const waveP = h.clamp((t - 0.16) / 0.68, 0, 1)
      if (waveP > 0 && waveP < 1) {
        const wa = 1 - waveP
        const we = h.easeOutCubic(waveP)
        h.drawShockRing(ctx, fromX, fromY, safeR(maxR * (0.28 + 0.95 * we)), 6.5 * s * wa, pal.primary, wa, 0.68)
        h.drawShockRing(ctx, fromX, fromY, safeR(maxR * (0.18 + 0.72 * we)), 4.0 * s * wa, pal.accent, wa * 0.9, 0.68)
      }
    }

    // 斬擊周圍每位敵人
    const cutP = h.clamp((t - 0.24) / 0.56, 0, 1)
    if (cutP > 0 && cutP < 1) {
      const ca = 1 - cutP
      for (let i = 0; i < tgts.length; i++) {
        const pt = tgts[i]!
        const a = Math.atan2(pt.y - fromY, pt.x - fromX)
        drawTripleArc(ctx, pt.x, pt.y, safeR(unitR * 0.92), a - 1.1, a + 1.1, 8 * s * ca, pal, ca, 0.76)
        drawStarFlare(ctx, pt.x, pt.y, unitR * 0.85 * ca, unitR * 0.16 * ca, 4, a + cutP * 2, pal, ca)
      }
    }
    return
  }

  // ── 11-6. 劍鳴終曲 (blade_crescendo, grand) ──
  const center = getCentroid(tgts)
  const dirAng = Math.hypot(center.x - fromX, center.y - fromY) > 1 ? Math.atan2(center.y - fromY, center.x - fromX) : 0

  // 第一段：蓄能共鳴長槍光束（t: 0.03..0.44）
  const lanceP = h.clamp((t - 0.03) / 0.42, 0, 1)
  if (lanceP > 0 && lanceP < 1) {
    const la = Math.sin(lanceP * Math.PI)
    const reach = h.easeOutCubic(Math.min(1, lanceP * 1.5))
    const ex = fromX + (center.x - fromX) * reach
    const ey = fromY + (center.y - fromY) * reach
    drawBeamLine(ctx, fromX, fromY, ex, ey, 11 * s * la, pal, la)
    drawWaveRibbon(ctx, fromX, fromY, ex, ey, unitR * 0.28, 3.5, -t * 20, 4.2 * s * la, { ink: pal.ink, primary: pal.accent, core: pal.core }, la, 0, 1, false)
    // 沿光束三枚共鳴環
    for (let r = 1; r <= 3; r++) {
      const frac = r * 0.26 * reach
      const rx = fromX + (center.x - fromX) * frac
      const ry = fromY + (center.y - fromY) * frac
      h.drawShockRing(ctx, rx, ry, safeR((12 + r * 7) * s * la), 2.8 * s * la, pal.accent, la * 0.85, 0.72)
    }
  }

  // 第二段：三和弦交錯新月升斬弧（t: 0.28..0.78）
  const chordAngles = [dirAng - 0.65, dirAng + 0.55, -Math.PI * 0.5]
  for (let c = 0; c < 3; c++) {
    const cp = h.clamp((t - (0.28 + c * 0.1)) / 0.42, 0, 1)
    once(`crescendo_chord_${c}`, cp >= 0.22, () => {
      h.triggerShakeOnce(0.32 + c * 0.1, 0.75 + c * 0.18)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 12, t, {
          speedMin: 2.4,
          speedMax: 7.2,
          sizeMin: 2.8,
          sizeMax: 6.0,
          colors: [pal.core, pal.primary, pal.secondary, pal.accent],
          lifeMin: 0.24,
          lifeMax: 0.48,
          shape: 'spark',
          drag: 0.9,
        })
      }
    })
    if (cp > 0 && cp < 1) {
      const ca = Math.sin(cp * Math.PI)
      const sweep = h.easeOutCubic(Math.min(1, cp * 1.7))
      const riseY = center.y + unitR * (0.35 - cp * 0.85)
      const rad = safeR(unitR * (1.45 + c * 0.34))
      const a0 = chordAngles[c]! - 1.35
      drawTripleArc(
        ctx,
        center.x,
        riseY,
        rad,
        a0,
        a0 + 2.7 * sweep,
        (11 + c * 2) * s * ca,
        c === 1 ? { ink: pal.ink, primary: pal.accent, core: pal.core } : pal,
        ca,
        0.74,
      )
    }
  }

  // 第三段：終曲交響星爆與飄浮高音閃輝（t: 0.56..1.0）
  const finP = h.clamp((t - 0.56) / 0.44, 0, 1)
  once('crescendo_finale', finP > 0, () => {
    h.triggerShakeOnce(0.56, crit ? 1.48 : 1.2)
    h.burstParticles(center.x, center.y, crit ? 38 : 28, t, {
      speedMin: 3.0,
      speedMax: 10.5,
      sizeMin: 3.4,
      sizeMax: 7.4,
      colors: [pal.core, '#facc15', pal.primary, pal.secondary],
      lifeMin: 0.3,
      lifeMax: 0.62,
      shape: 'diamond',
      drag: 0.9,
    })
  })
  if (finP > 0 && finP < 1) {
    const fa = 1 - finP
    const fe = h.easeOutCubic(finP)
    h.drawGlowOrb(ctx, center.x, center.y, safeR(unitR * 1.9 * fa), pal.core, pal.primary, pal.secondary, fa * 0.9)
    drawStarFlare(ctx, center.x, center.y, unitR * (2.35 * fe + 0.55) * fa, unitR * 0.36 * fa, 8, finP * 1.6, pal, fa)
    h.drawShockRing(ctx, center.x, center.y, safeR(unitR * (0.4 + 2.4 * fe)), 7.2 * s * fa, pal.primary, fa, 0.68)
    h.drawShockRing(ctx, center.x, center.y, safeR(unitR * (0.25 + 1.85 * fe)), 4.6 * s * fa, '#facc15', fa * 0.92, 0.68)
    for (let n = 0; n < 8; n++) {
      const ang = (n * Math.PI * 2) / 8 + finP * 1.1
      const dist = unitR * (0.65 + 1.7 * fe)
      drawMusicalNote(
        ctx,
        center.x + Math.cos(ang) * dist,
        center.y + Math.sin(ang) * dist * 0.72 - finP * 24 * s,
        12 * s * fa,
        Math.sin(t * 8 + n) * 0.3,
        n % 2 === 0 ? pal : { ink: pal.ink, primary: '#facc15', core: pal.core },
        fa,
      )
    }
  }
}

// ============================================================================
// 12. 牧師 — divine_corona_sanctuary（生命／光明領域）
// ============================================================================

function renderDivineCoronaSanctuary(
  rc: SubclassVfxRenderCtx,
  tgts: { x: number; y: number }[],
  pal: Palette,
): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, crit, h } = rc
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 12-1. 希望燈塔 (beacon_blessing) ──
  if (variant === 'beacon_blessing') {
    const pillarAlpha = Math.sin(h.clamp(t / 0.94, 0, 1) * Math.PI)
    const rise = h.easeOutCubic(Math.min(1, t * 3.2))

    once('beacon_pulse', t >= 0.18, () => {
      h.triggerShakeOnce(0.18, 0.65)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 14, t, {
          speedMin: 1.2,
          speedMax: 4.5,
          sizeMin: 2.8,
          sizeMax: 5.8,
          colors: [pal.core, pal.primary, pal.secondary],
          lifeMin: 0.34,
          lifeMax: 0.64,
          shape: 'diamond',
          gravity: -0.08,
          drag: 0.94,
        })
      }
    })

    // 施法者高聳暖金燈塔光柱
    if (pillarAlpha > 0.01) {
      const colH = unitR * 4.4 * rise
      drawVerticalColumn(ctx, fromX, fromY + unitR * 0.25, unitR * 0.56, colH, pal, pillarAlpha)
      const lanternY = fromY - colH * 0.72
      h.drawGlowOrb(ctx, fromX, lanternY, safeR(unitR * 0.92), pal.core, pal.primary, pal.secondary, pillarAlpha * 0.9)
      drawStarFlare(ctx, fromX, lanternY, unitR * 1.15 * pillarAlpha, unitR * 0.22 * pillarAlpha, 8, t * 2.4, pal, pillarAlpha)
      drawRunicRing(ctx, fromX, fromY + unitR * 0.22, safeR(unitR * 1.12), t * 1.6, 8, pal, pillarAlpha * 0.9, 0.56, 2.4 * s)

      // 向外橫掃的祝福光環
      for (let w = 0; w < 2; w++) {
        const wp = h.clamp((t - 0.14 - w * 0.22) / 0.58, 0, 1)
        if (wp > 0 && wp < 1) {
          const wa = 1 - wp
          h.drawShockRing(ctx, fromX, fromY, safeR(unitR * (0.4 + 2.8 * h.easeOutCubic(wp))), 5.2 * s * wa, pal.primary, wa * 0.9, 0.6)
        }
      }

      // 燈塔金輝光束照耀每位盟友
      const rayP = h.clamp((t - 0.14) / 0.72, 0, 1)
      if (rayP > 0 && rayP < 1) {
        const ra = Math.sin(rayP * Math.PI)
        for (const pt of tgts) {
          drawBeamLine(ctx, fromX, lanternY, pt.x, pt.y - unitR * 0.15, 7.2 * s * ra, pal, ra * 0.85)
          h.drawGlowOrb(ctx, pt.x, pt.y, safeR(unitR * 0.95), pal.core, pal.primary, pal.secondary, ra * 0.7)
          h.drawShockRing(ctx, pt.x, pt.y + unitR * 0.18, safeR(unitR * (0.45 + 0.55 * rayP)), 3.6 * s * ra, pal.core, ra * 0.9, 0.58)
        }
      }
    }
    return
  }

  // ── 12-2. 聖血庇護 (martyr_ward) ──
  if (variant === 'martyr_ward') {
    const crimsonGold = { ink: '#450a0a', primary: '#ef4444', core: '#fef3c7' }
    once('martyr_bless', t >= 0.22, () => {
      h.triggerShakeOnce(0.22, 0.6)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 16, t, {
          speedMin: 1.4,
          speedMax: 4.8,
          sizeMin: 2.8,
          sizeMax: 5.6,
          colors: [pal.core, pal.primary, '#ef4444', pal.accent],
          lifeMin: 0.34,
          lifeMax: 0.62,
          shape: 'diamond',
          gravity: -0.06,
          drag: 0.93,
        })
      }
    })

    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!
      // 脈動猩紅金色聖血牽絆線（施法者 → 盟友）
      const linkP = h.clamp((t - 0.04) / 0.84, 0, 1)
      if (linkP > 0 && linkP < 1) {
        const la = Math.sin(linkP * Math.PI)
        const reach = h.easeOutCubic(Math.min(1, linkP * 2.6))
        const ex = fromX + (pt.x - fromX) * reach
        const ey = fromY + (pt.y - fromY) * reach
        drawBeamLine(ctx, fromX, fromY, ex, ey, 5.2 * s * la, crimsonGold, la * 0.92)
        drawWaveRibbon(ctx, fromX, fromY, ex, ey, unitR * 0.18, 3.0, -t * 14 + ti, 3.4 * s * la, pal, la * 0.9, 0, 1, false)
        // 沿生命線流動的金色光珠
        for (let b = 0; b < 3; b++) {
          const bf = (t * 1.8 + b * 0.33) % 1
          if (bf <= reach) {
            const bx = fromX + (pt.x - fromX) * bf
            const by = fromY + (pt.y - fromY) * bf
            h.drawGlowOrb(ctx, bx, by, safeR(9 * s), pal.core, pal.primary, '#ef4444', la)
          }
        }
      }

      // 盟友處展開雙天使光翼與金色庇護光輪
      const wingP = h.clamp((t - 0.18) / 0.78, 0, 1)
      if (wingP > 0 && wingP < 1) {
        const wa = Math.sin(wingP * Math.PI)
        const spread = h.easeOutCubic(Math.min(1, wingP * 2.2))
        drawAngelicWings(
          ctx,
          pt.x,
          pt.y - unitR * 0.12,
          unitR * 1.55,
          spread,
          { ink: pal.ink, primary: pal.primary, secondary: '#fca5a5', core: pal.core },
          wa,
        )
        // 頭頂金色聖環
        const haloY = pt.y - unitR * 0.96
        drawTripleArc(ctx, pt.x, haloY, safeR(unitR * 0.56 * spread), 0, Math.PI * 2, 4.6 * s * wa, pal, wa, 0.38)
        drawStarFlare(ctx, pt.x, haloY, 16 * s * wa, 4 * s * wa, 4, t * 2, pal, wa)
      }
    }
    return
  }

  // ── 12-3. 生命奇蹟聖域 (miracle_sanctuary, grand) ──
  if (variant === 'miracle_sanctuary') {
    const center = getCentroid(tgts)
    const domeR = getClusterRadius(tgts, center, unitR * 2.05) + unitR * 0.55
    const emPal = { ink: pal.ink, primary: '#10b981', core: '#ecfdf5' }

    once('miracle_burst', t >= 0.2, () => {
      h.triggerShakeOnce(0.2, 0.85)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 18, t, {
          speedMin: 1.5,
          speedMax: 5.4,
          sizeMin: 3.0,
          sizeMax: 6.4,
          colors: ['#fefce8', '#facc15', '#34d399', '#10b981'],
          lifeMin: 0.4,
          lifeMax: 0.74,
          shape: 'diamond',
          gravity: -0.1,
          drag: 0.94,
        })
      }
    })

    const domeAlpha = Math.sin(h.clamp(t / 0.96, 0, 1) * Math.PI)
    const openE = h.easeOutCubic(Math.min(1, t * 2.8))

    if (domeAlpha > 0.01) {
      // 宏偉教堂彩繪玻璃金翠地陣（12 邊主法陣 + 玫瑰花窗花瓣）
      const rNow = safeR(domeR * openE)
      drawRunicRing(ctx, center.x, center.y + unitR * 0.12, rNow, t * 0.85, 12, pal, domeAlpha * 0.95, 0.56, 3.2 * s)
      drawRunicRing(ctx, center.x, center.y + unitR * 0.12, safeR(rNow * 0.68), -t * 1.15, 6, emPal, domeAlpha * 0.92, 0.56, 2.4 * s)

      // 教堂彩窗輻射拱瓣
      ctx.save()
      ctx.translate(center.x, center.y + unitR * 0.12)
      ctx.scale(1, 0.56)
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI * 2) / 8 + t * 0.4
        const px = Math.cos(ang) * rNow * 0.78
        const py = Math.sin(ang) * rNow * 0.78
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = domeAlpha * 0.45
        ctx.fillStyle = i % 2 === 0 ? pal.primary : '#10b981'
        ctx.beginPath()
        ctx.arc(px, py, safeR(rNow * 0.16), 0, Math.PI * 2)
        ctx.fill()
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = domeAlpha * 0.75
        ctx.strokeStyle = pal.core
        ctx.lineWidth = 1.6 * s
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(px, py)
        ctx.stroke()
      }
      ctx.restore()

      // 降臨每位盟友的奇蹟聖光柱與翡翠生命星火
      const colP = h.clamp((t - 0.14) / 0.76, 0, 1)
      if (colP > 0 && colP < 1) {
        const ca = Math.sin(colP * Math.PI)
        for (let i = 0; i < tgts.length; i++) {
          const pt = tgts[i]!
          drawVerticalColumn(ctx, pt.x, pt.y + unitR * 0.2, unitR * 0.48, unitR * 3.8, i % 2 === 0 ? pal : emPal, ca * 0.92)
          h.drawShockRing(ctx, pt.x, pt.y + unitR * 0.18, safeR(unitR * (0.4 + 0.7 * colP)), 3.8 * s * ca, '#34d399', ca * 0.88, 0.56)
          drawStarFlare(ctx, pt.x, pt.y - unitR * 0.55, unitR * 0.7 * ca, unitR * 0.16 * ca, 4, t * 2 + i, pal, ca)
        }
      }
    }
    return
  }

  // ── 12-4. 拂曉聖輝 (dawn_radiance) ──
  if (variant === 'dawn_radiance' || !variant) {
    const waveMaxR = Math.max(unitR * 2.5, getClusterRadius(tgts, { x: fromX, y: fromY }, unitR * 2.1) + unitR * 0.5)
    once('dawn_burst', t >= 0.18, () => {
      h.triggerShakeOnce(0.18, crit ? 1.2 : 0.9)
      h.burstParticles(fromX, fromY, 26, t, {
        speedMin: 3.0,
        speedMax: 9.0,
        sizeMin: 3.0,
        sizeMax: 6.4,
        colors: [pal.core, '#fef08a', '#f59e0b', pal.primary],
        lifeMin: 0.24,
        lifeMax: 0.5,
        shape: 'spark',
        drag: 0.9,
      })
    })

    // 12 道耀眼拂曉朝日芒線自施法者迸發
    const burstP = h.clamp(t / 0.86, 0, 1)
    if (burstP > 0 && burstP < 1) {
      const ba = Math.sin(burstP * Math.PI)
      const be = h.easeOutCubic(Math.min(1, burstP * 1.45))
      h.drawGlowOrb(ctx, fromX, fromY, safeR(unitR * 1.55 * be), pal.core, '#fde047', pal.primary, ba * 0.92)
      for (let i = 0; i < 12; i++) {
        const ang = (i * Math.PI * 2) / 12 + t * 0.55
        const len = waveMaxR * (i % 2 === 0 ? 0.95 : 0.66) * be
        drawBeamLine(
          ctx,
          fromX + Math.cos(ang) * unitR * 0.22,
          fromY + Math.sin(ang) * unitR * 0.22,
          fromX + Math.cos(ang) * len,
          fromY + Math.sin(ang) * len,
          (i % 2 === 0 ? 6.8 : 4.2) * s * ba,
          pal,
          ba * 0.92,
        )
      }
      drawStarFlare(ctx, fromX, fromY, unitR * 1.4 * ba, unitR * 0.34 * ba, 12, t * 0.9, pal, ba)

      // 擴張琥珀白淨化光波灼燒敵人
      const wp = h.clamp((t - 0.14) / 0.72, 0, 1)
      if (wp > 0 && wp < 1) {
        const wa = 1 - wp
        const we = h.easeOutCubic(wp)
        drawTripleArc(ctx, fromX, fromY, safeR(waveMaxR * (0.2 + 0.92 * we)), 0, Math.PI * 2, 10 * s * wa, pal, wa, 0.72)
        h.drawShockRing(ctx, fromX, fromY, safeR(waveMaxR * (0.15 + 0.74 * we)), 4.6 * s * wa, pal.core, wa * 0.92, 0.72)
      }
    }

    // 敵人灼燒星輝
    const searP = h.clamp((t - 0.26) / 0.54, 0, 1)
    if (searP > 0 && searP < 1) {
      const sa = 1 - searP
      for (const pt of tgts) {
        drawStarFlare(ctx, pt.x, pt.y, unitR * 0.95 * sa, unitR * 0.22 * sa, 6, searP * 2.2, pal, sa)
      }
    }
    return
  }

  // ── 12-5. 熾陽神槍 (solar_lance) ──
  if (variant === 'solar_lance') {
    // 找最遠目標決定貫穿軸線
    let far = tgts[0]!
    let maxD = 0
    for (const pt of tgts) {
      const d = Math.hypot(pt.x - fromX, pt.y - fromY)
      if (d >= maxD) {
        maxD = d
        far = pt
      }
    }
    const ang = maxD > 1 ? Math.atan2(far.y - fromY, far.x - fromX) : 0
    const totalLen = Math.max(unitR * 3.0, maxD + unitR * 0.85)
    const endX = fromX + Math.cos(ang) * totalLen
    const endY = fromY + Math.sin(ang) * totalLen

    once('solar_lance_hit', t >= 0.2, () => {
      h.triggerShakeOnce(0.2, crit ? 1.3 : 0.98)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 18, t, {
          speedMin: 2.8,
          speedMax: 8.6,
          sizeMin: 3.0,
          sizeMax: 6.2,
          colors: [pal.core, '#fef08a', '#f59e0b', pal.primary],
          lifeMin: 0.22,
          lifeMax: 0.46,
          shape: 'spark',
          dirAngle: ang,
          spread: 0.8,
          drag: 0.9,
        })
      }
    })

    const lanceP = h.clamp((t - 0.05) / 0.78, 0, 1)
    if (lanceP > 0 && lanceP < 1) {
      const la = Math.sin(lanceP * Math.PI)
      const shoot = h.easeOutCubic(Math.min(1, lanceP * 2.6))
      const tipX = fromX + (endX - fromX) * shoot
      const tipY = fromY + (endY - fromY) * shoot

      // 熾白金神槍主軸 + 菱形槍尖
      drawBeamLine(ctx, fromX, fromY, tipX, tipY, 13 * s * la, pal, la)
      drawSpearhead(ctx, tipX, tipY, ang, 34 * s, 14 * s, pal, la)
      h.drawGlowOrb(ctx, tipX, tipY, safeR(24 * s * la), pal.core, '#fde047', pal.primary, la)

      // 4 道尾隨日漿光環（垂直槍身傾斜）
      for (let r = 0; r < 4; r++) {
        const frac = (0.18 + r * 0.2) * shoot
        const rx = fromX + (endX - fromX) * frac
        const ry = fromY + (endY - fromY) * frac
        const ringR = safeR((18 + r * 6) * s * (0.65 + 0.55 * lanceP))
        ctx.save()
        ctx.translate(rx, ry)
        ctx.rotate(ang)
        ctx.scale(0.38, 1)
        drawTripleArc(ctx, 0, 0, ringR, 0, Math.PI * 2, 4.4 * s * la, pal, la * 0.9, 1)
        ctx.restore()
      }

      // 貫穿目標耀閃
      for (const pt of tgts) {
        drawStarFlare(ctx, pt.x, pt.y, unitR * 0.95 * la, unitR * 0.22 * la, 4, ang + 0.4, pal, la)
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.25 + 0.9 * lanceP)), 4 * s * la, pal.primary, la * 0.85, 0.72)
      }
    }
    return
  }

  // ── 12-6. 真陽日冕審判 (corona_of_light, grand) ──
  const center = getCentroid(tgts)
  const sunShard = sp.meteors[0]
  const sunEndX = sunShard?.tx ?? center.x
  const sunEndY = sunShard?.ty ?? center.y - unitR * 0.65
  const sunStartX = sunShard?.sx ?? center.x
  const sunStartY = sunShard?.sy ?? center.y - unitR * 4.4

  const descP = h.clamp((t - 0.04) / 0.34, 0, 1)
  const eruptP = h.clamp((t - 0.38) / 0.62, 0, 1)
  const sunX = sunStartX + (sunEndX - sunStartX) * h.easeOutCubic(descP)
  const sunY = sunStartY + (sunEndY - sunStartY) * h.easeOutCubic(descP)

  once('corona_erupt', eruptP > 0, () => {
    if (sunShard) sunShard.exploded = true
    h.triggerShakeOnce(0.38, crit ? 1.55 : 1.28)
    h.burstParticles(center.x, center.y, crit ? 42 : 30, t, {
      speedMin: 3.2,
      speedMax: 11.2,
      sizeMin: 3.4,
      sizeMax: 7.8,
      colors: [pal.core, '#fef08a', '#fb923c', '#f59e0b', pal.primary],
      lifeMin: 0.32,
      lifeMax: 0.66,
      shape: 'spark',
      drag: 0.91,
    })
  })

  // 降臨的巨型微型烈日本體
  const sunAlpha = t < 0.86 ? Math.min(1, t * 5) : h.clamp(1 - (t - 0.86) / 0.14, 0, 1)
  if (sunAlpha > 0.01) {
    const sunR = safeR(unitR * (0.55 + 0.55 * h.easeOutCubic(descP)) * (1 + 0.22 * Math.sin(eruptP * Math.PI)))
    h.drawGlowOrb(ctx, sunX, sunY, safeR(sunR * 2.15), pal.core, '#fde047', '#f97316', sunAlpha * 0.94)
    // 深墨日緣＋熾白核心
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = sunAlpha * 0.88
    ctx.strokeStyle = pal.ink
    ctx.lineWidth = 4.2 * s
    ctx.fillStyle = '#fde047'
    ctx.beginPath()
    ctx.arc(sunX, sunY, safeR(sunR * 0.72), 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = sunAlpha
    ctx.fillStyle = pal.core
    ctx.beginPath()
    ctx.arc(sunX, sunY, safeR(sunR * 0.5), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // 旋轉日冕日珥電漿弧
    for (let a = 0; a < 3; a++) {
      const rot = t * (2.8 + a * 0.9) * (a % 2 === 0 ? 1 : -1) + a * 2.1
      drawTripleArc(ctx, sunX, sunY, safeR(sunR * (1.08 + a * 0.24)), rot, rot + Math.PI * 1.15, (6.5 - a) * s * sunAlpha, pal, sunAlpha * 0.92, 0.82)
    }
  }

  // 爆發：12 道旋轉日冕光線 + 灼燒審判衝擊波 + 耀斑雨
  if (eruptP > 0 && eruptP < 1) {
    const ea = 1 - eruptP
    const ee = h.easeOutCubic(eruptP)
    const maxRay = Math.max(unitR * 3.1, getClusterRadius(tgts, center, unitR * 2.4) + unitR * 0.8)

    for (let r = 0; r < 12; r++) {
      const ang = (r * Math.PI * 2) / 12 + eruptP * 1.35
      const len = maxRay * (r % 2 === 0 ? 1.0 : 0.72) * Math.min(1, ee * 1.3)
      drawBeamLine(ctx, sunX, sunY, sunX + Math.cos(ang) * len, sunY + Math.sin(ang) * len, (r % 2 === 0 ? 8.5 : 5.2) * s * ea, pal, ea)
    }

    // 三重審判衝擊波
    h.drawShockRing(ctx, center.x, center.y, safeR(maxRay * (0.2 + 0.96 * ee)), 8.2 * s * ea, '#f97316', ea, 0.64)
    h.drawShockRing(ctx, center.x, center.y, safeR(maxRay * (0.14 + 0.72 * ee)), 5.8 * s * ea, pal.primary, ea * 0.95, 0.64)
    h.drawShockRing(ctx, center.x, center.y, safeR(maxRay * (0.08 + 0.48 * ee)), 4.0 * s * ea, pal.core, ea * 0.9, 0.64)
    drawStarFlare(ctx, sunX, sunY, unitR * 2.2 * ea, unitR * 0.44 * ea, 12, eruptP * 1.8, pal, ea)

    // 耀斑隕雨（sp.meteors[1..]）
    for (let i = 1; i < sp.meteors.length; i++) {
      const m = sp.meteors[i]!
      if (t >= m.startT && t <= m.hitT + 0.25) {
        const mp = h.clamp((t - m.startT) / Math.max(0.05, m.hitT - m.startT), 0, 1)
        const mx = m.sx + (m.tx - m.sx) * mp
        const my = m.sy + (m.ty - m.sy) * mp
        if (mp < 1) {
          drawBeamLine(ctx, m.sx + (m.tx - m.sx) * Math.max(0, mp - 0.35), m.sy + (m.ty - m.sy) * Math.max(0, mp - 0.35), mx, my, 5.2 * s, pal, 0.9)
          drawStarFlare(ctx, mx, my, 14 * s, 4 * s, 4, t * 8 + i, pal, 0.95)
        } else {
          const fp = h.clamp((t - m.hitT) / 0.25, 0, 1)
          h.drawShockRing(ctx, m.tx, m.ty, safeR(unitR * (0.2 + 0.7 * fp)), 3.4 * s * (1 - fp), pal.primary, 1 - fp, 0.65)
        }
      }
    }
  }
}

// ============================================================================
// 13. 德魯伊 — nature_lunar_spore（月亮／孢子結社）
// ============================================================================

function renderNatureLunarSpore(
  rc: SubclassVfxRenderCtx,
  tgts: { x: number; y: number }[],
  pal: Palette,
): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, crit, h } = rc
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 13-1. 銀月撲殺 (primal_pounce) ──
  if (variant === 'primal_pounce' || !variant) {
    const pt = tgts[0]!
    const leapP = h.clamp(t / 0.46, 0, 1)

    // 銀月拋物線撲擊軌跡（施法者 → 目標）
    if (leapP > 0 && t < 0.72) {
      const trailA = t < 0.46 ? 0.95 : h.clamp(1 - (t - 0.46) / 0.26, 0, 1)
      const midX = (fromX + pt.x) * 0.5
      const midY = Math.min(fromY, pt.y) - unitR * 1.45
      const headU = h.easeOutCubic(leapP)
      const tailU = Math.max(0, headU - 0.58)
      const steps = 18

      const pts: { x: number; y: number }[] = []
      for (let i = 0; i <= steps; i++) {
        const u = tailU + ((headU - tailU) * i) / steps
        const inv = 1 - u
        pts.push({
          x: inv * inv * fromX + 2 * inv * u * midX + u * u * pt.x,
          y: inv * inv * fromY + 2 * inv * u * midY + u * u * pt.y,
        })
      }

      const strokeArc = () => {
        ctx.beginPath()
        ctx.moveTo(pts[0]!.x, pts[0]!.y)
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
        ctx.stroke()
      }

      ctx.save()
      ctx.lineCap = 'round'
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = trailA * 0.85
      ctx.strokeStyle = pal.ink
      ctx.lineWidth = 11 * s
      strokeArc()
      ctx.globalAlpha = trailA
      ctx.strokeStyle = pal.primary
      ctx.lineWidth = 7 * s
      strokeArc()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = trailA * 0.95
      ctx.strokeStyle = pal.core
      ctx.lineWidth = 2.6 * s
      strokeArc()
      ctx.restore()
    }

    // 三道兇猛銀青獸爪撕裂弧 + 銳利彎月徽記
    const clawP = h.clamp((t - 0.28) / 0.64, 0, 1)
    once('pounce_claw', clawP >= 0.14, () => {
      h.triggerShakeOnce(0.36, crit ? 1.25 : 0.92)
      h.burstParticles(pt.x, pt.y, crit ? 24 : 16, t, {
        speedMin: 2.6,
        speedMax: 8.2,
        sizeMin: 2.8,
        sizeMax: 6.2,
        colors: [pal.core, '#e0f2fe', '#38bdf8', pal.primary],
        lifeMin: 0.24,
        lifeMax: 0.48,
        shape: 'spark',
        drag: 0.9,
      })
    })

    if (clawP > 0 && clawP < 1) {
      const ca = Math.sin(clawP * Math.PI)
      const sweep = h.easeOutCubic(Math.min(1, clawP * 1.85))
      // 背後彎月徽記
      drawCrescentMoon(ctx, pt.x - unitR * 0.12, pt.y - unitR * 0.2, unitR * 0.96, -0.45, pal, ca * 0.92)

      // 3 道平行獸爪裂弧
      for (let i = -1; i <= 1; i++) {
        const offX = i * unitR * 0.26
        const offY = i * unitR * 0.22
        const r = safeR(unitR * (1.28 - Math.abs(i) * 0.12))
        const a0 = -2.25
        const a1 = a0 + 2.15 * sweep
        drawTripleArc(ctx, pt.x + offX, pt.y + offY, r, a0, a1, (9.5 - Math.abs(i) * 1.5) * s * ca, pal, ca, 0.78)
      }
      h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.28 + 1.15 * clawP)), 4.4 * s * ca, pal.primary, ca * 0.9, 0.7)
    }
    return
  }

  // ── 13-2. 野性癒合 (feral_mending) ──
  if (variant === 'feral_mending') {
    const cx = fromX
    const cy = fromY
    const emPal = { ink: pal.ink, primary: '#10b981', core: '#ecfdf5' }

    once('feral_mend_pulse', t >= 0.16, () => {
      h.burstParticles(cx, cy, 22, t, {
        speedMin: 1.2,
        speedMax: 4.4,
        sizeMin: 2.8,
        sizeMax: 5.8,
        colors: ['#ecfdf5', '#34d399', '#10b981', pal.core, pal.secondary],
        lifeMin: 0.38,
        lifeMax: 0.72,
        shape: 'diamond',
        gravity: -0.09,
        drag: 0.94,
      })
    })

    const alpha = Math.sin(h.clamp(t / 0.96, 0, 1) * Math.PI)
    if (alpha > 0.01) {
      const pulse = 1 + 0.1 * Math.sin(t * Math.PI * 6)
      // 翡翠螺旋藤蔓繭（3 道交纏上升螺旋）
      for (let v = 0; v < 3; v++) {
        const phase = (v * Math.PI * 2) / 3 + t * 5.2
        const pts: { x: number; y: number }[] = []
        for (let i = 0; i <= 26; i++) {
          const f = i / 26
          const ang = phase + f * Math.PI * 2.4
          const rx = unitR * (0.98 * Math.sin(f * Math.PI) + 0.25) * pulse
          const yOff = (0.55 - f * 1.25) * unitR
          pts.push({ x: cx + Math.cos(ang) * rx, y: cy + yOff + Math.sin(ang) * rx * 0.34 })
        }
        const traceVine = () => {
          ctx.beginPath()
          ctx.moveTo(pts[0]!.x, pts[0]!.y)
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
          ctx.stroke()
        }
        ctx.save()
        ctx.lineCap = 'round'
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = alpha * 0.85
        ctx.strokeStyle = emPal.ink
        ctx.lineWidth = 6.2 * s
        traceVine()
        ctx.globalAlpha = alpha
        ctx.strokeStyle = v === 0 ? pal.primary : emPal.primary
        ctx.lineWidth = 3.6 * s
        traceVine()
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = alpha * 0.88
        ctx.strokeStyle = emPal.core
        ctx.lineWidth = 1.4 * s
        traceVine()
        ctx.restore()
      }

      // 環繞銀月光點
      for (let m = 0; m < 6; m++) {
        const ang = t * 3.8 + (m * Math.PI * 2) / 6
        const mx = cx + Math.cos(ang) * unitR * 1.16
        const my = cy + Math.sin(ang) * unitR * 0.72 - Math.sin(t * 5 + m) * 10 * s
        h.drawGlowOrb(ctx, mx, my, safeR(9 * s), '#ffffff', '#bae6fd', '#34d399', alpha * 0.95)
      }

      // 翡翠復元心環
      h.drawGlowOrb(ctx, cx, cy, safeR(unitR * 0.95 * pulse), '#ecfdf5', '#34d399', '#059669', alpha * 0.62)
      h.drawShockRing(ctx, cx, cy, safeR(unitR * (0.45 + 0.72 * t)), 4.6 * s * alpha, '#34d399', alpha * 0.92, 0.72)
      drawStarFlare(ctx, cx, cy - unitR * 0.1, unitR * 0.68 * alpha * pulse, unitR * 0.22 * alpha, 4, t * 1.6, emPal, alpha)
    }
    return
  }

  // ── 13-3. 元素巨獸狂潮 (elemental_rampage, grand) ──
  if (variant === 'elemental_rampage') {
    const center = getCentroid(tgts)
    const maxR = Math.max(unitR * 2.25, getClusterRadius(tgts, center, unitR * 1.9) + unitR * 0.55)
    const stormPal = { ink: '#0f172a', primary: '#38bdf8', core: '#f0f9ff' }
    const earthPal = { ink: pal.ink, primary: '#10b981', core: '#d1fae5' }

    once('rampage_quake', t >= 0.14, () => {
      h.triggerShakeOnce(0.14, crit ? 1.48 : 1.2)
      h.burstParticles(center.x, center.y, crit ? 36 : 26, t, {
        speedMin: 2.8,
        speedMax: 9.6,
        sizeMin: 3.4,
        sizeMax: 7.4,
        colors: [pal.ink, '#10b981', '#38bdf8', '#e0f2fe', pal.primary],
        lifeMin: 0.3,
        lifeMax: 0.62,
        shape: 'square',
        gravity: 0.12,
        drag: 0.91,
      })
    })

    // 1. 輻射地裂紋（元素巨獸踐踏）
    const fisP = h.clamp((t - 0.1) / 0.86, 0, 1)
    if (fisP > 0 && fisP < 1) {
      const fa = fisP < 0.72 ? Math.min(1, fisP * 4) : (1 - fisP) / 0.28
      drawGroundFissures(ctx, center.x, center.y + unitR * 0.14, safeR(maxR * 0.88 * h.easeOutCubic(Math.min(1, fisP * 2.2))), 10, sp.seed, earthPal, fa * 0.92, 0.58)
    }

    // 2. 施法者與目標之間跳躍的分岔風暴閃電
    const boltP = h.clamp((t - 0.08) / 0.76, 0, 1)
    if (boltP > 0 && boltP < 1) {
      const ba = Math.sin(boltP * Math.PI)
      const frameBucket = Math.floor(t * 24)
      for (let i = 0; i < tgts.length; i++) {
        const pt = tgts[i]!
        drawForkedLightning(ctx, fromX, fromY, pt.x, pt.y, sp.seed + frameBucket * 13.7 + i * 31.1, 5.2 * s, stormPal, ba, h.rand)
        drawStarFlare(ctx, pt.x, pt.y, unitR * 0.92 * ba, unitR * 0.2 * ba, 6, t * 7 + i, stormPal, ba)
      }
    }

    // 3. 狂湧銀翠元素衝擊波與狂風旋弧
    const surgeP = h.clamp((t - 0.18) / 0.76, 0, 1)
    if (surgeP > 0 && surgeP < 1) {
      const sa = 1 - surgeP
      const se = h.easeOutCubic(surgeP)
      h.drawShockRing(ctx, center.x, center.y, safeR(maxR * (0.22 + 0.95 * se)), 7.6 * s * sa, '#10b981', sa, 0.62)
      h.drawShockRing(ctx, center.x, center.y, safeR(maxR * (0.14 + 0.72 * se)), 5.4 * s * sa, '#e0f2fe', sa * 0.92, 0.62)
      const rot = t * 6.5
      drawTripleArc(ctx, center.x, center.y, safeR(maxR * 0.68), rot, rot + Math.PI * 1.25, 8.5 * s * sa, earthPal, sa * 0.9, 0.62)
      drawTripleArc(ctx, center.x, center.y, safeR(maxR * 0.5), -rot + 1.2, -rot + 1.2 + Math.PI * 1.15, 6.2 * s * sa, stormPal, sa * 0.9, 0.62)
    }
    return
  }

  // ── 13-4. 共生菌幕 (symbiotic_bloom) ──
  if (variant === 'symbiotic_bloom') {
    const cx = fromX
    const cy = fromY
    const sporePal = { ink: '#1a2e05', primary: '#a3e635', secondary: '#a855f7', core: '#f7fee7' }

    once('symbiotic_spores', t >= 0.14, () => {
      h.burstParticles(cx, cy, 24, t, {
        speedMin: 0.9,
        speedMax: 3.6,
        sizeMin: 5.5,
        sizeMax: 12.0,
        colors: ['#84cc16', '#a3e635', '#9333ea', '#4c1d95'],
        lifeMin: 0.42,
        lifeMax: 0.78,
        shape: 'smoke',
        gravity: -0.04,
        drag: 0.95,
      })
      h.burstParticles(cx, cy, 18, t, {
        speedMin: 1.4,
        speedMax: 4.8,
        sizeMin: 2.5,
        sizeMax: 5.2,
        colors: ['#f7fee7', '#bef264', '#c084fc'],
        lifeMin: 0.36,
        lifeMax: 0.7,
        shape: 'circle',
        gravity: -0.05,
        drag: 0.94,
      })
    })

    const alpha = Math.sin(h.clamp(t / 0.96, 0, 1) * Math.PI)
    if (alpha > 0.01) {
      const expand = h.easeOutCubic(Math.min(1, t * 2.5))
      const haloR = safeR(unitR * 1.32 * expand)

      // 螢光黃綠紫孢子靈光環
      h.drawGlowOrb(ctx, cx, cy, safeR(haloR * 1.05), '#f7fee7', '#a3e635', '#7e22ce', alpha * 0.45)
      drawRunicRing(ctx, cx, cy + unitR * 0.12, haloR, t * 1.5, 5, sporePal, alpha * 0.88, 0.62, 2.5 * s)
      drawTripleArc(ctx, cx, cy + unitR * 0.12, safeR(haloR * 0.78), -t * 2.4, -t * 2.4 + Math.PI * 1.5, 4.5 * s * alpha, { ink: sporePal.ink, primary: sporePal.secondary, core: sporePal.core }, alpha * 0.85, 0.62)

      // 5 枚環繞施法者旋轉的發光菌蓋／菌球
      for (let i = 0; i < 5; i++) {
        const ang = t * 2.6 + (i * Math.PI * 2) / 5
        const fx = cx + Math.cos(ang) * haloR * 0.96
        const fy = cy + Math.sin(ang) * haloR * 0.62 + Math.sin(t * 7 + i) * 5 * s
        h.drawGlowOrb(ctx, fx, fy, safeR(15 * s), '#f7fee7', '#a3e635', '#9333ea', alpha * 0.65)
        drawFungalCap(ctx, fx, fy, 11.5 * s, Math.sin(t * 5 + i) * 0.2, sporePal, alpha)
      }
    }
    return
  }

  // ── 13-5. 腐孢爆綻 (blight_detonation) ──
  if (variant === 'blight_detonation') {
    const blightPal = { ink: '#1a2e05', primary: '#84cc16', secondary: '#7e22ce', core: '#ecfccb' }
    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!

      // 階段一（t < 0.35）：目標身上膨脹脈動的死靈酸綠孢核
      if (t < 0.38) {
        const swellP = h.clamp(t / 0.35, 0, 1)
        const pulse = 1 + 0.22 * Math.sin(swellP * Math.PI * 5)
        const coreR = safeR(unitR * (0.28 + 0.42 * swellP) * pulse)
        h.drawGlowOrb(ctx, pt.x, pt.y, safeR(coreR * 1.75), blightPal.core, blightPal.primary, blightPal.secondary, 0.92)
        ctx.save()
        ctx.globalCompositeOperation = 'source-over'
        ctx.fillStyle = blightPal.primary
        ctx.strokeStyle = blightPal.ink
        ctx.lineWidth = 3.2 * s
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, safeR(coreR * 0.65), 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (1.2 - 0.72 * swellP)), 3.0 * s, blightPal.secondary, 0.75 * swellP, 0.72)
      }

      // 階段二（t >= 0.35）：菌核炸裂、放射狀鋸齒菌絲觸鬚與腐蝕衝擊環
      const detP = h.clamp((t - 0.35) / 0.65, 0, 1)
      once(`blight_det_${ti}`, detP > 0, () => {
        if (ti === 0) h.triggerShakeOnce(0.35, crit ? 1.25 : 0.96)
        h.burstParticles(pt.x, pt.y, crit ? 24 : 18, t, {
          speedMin: 2.2,
          speedMax: 7.8,
          sizeMin: 3.0,
          sizeMax: 6.5,
          colors: ['#ecfccb', '#a3e635', '#84cc16', '#9333ea'],
          lifeMin: 0.26,
          lifeMax: 0.56,
          shape: 'circle',
          drag: 0.9,
        })
        h.burstParticles(pt.x, pt.y, 12, t, {
          speedMin: 1.4,
          speedMax: 4.5,
          sizeMin: 6.5,
          sizeMax: 13.0,
          colors: ['#4d7c0f', '#6b21a8', '#84cc16'],
          lifeMin: 0.36,
          lifeMax: 0.68,
          shape: 'smoke',
          gravity: -0.04,
          drag: 0.94,
        })
      })

      if (detP > 0 && detP < 1) {
        const da = 1 - detP
        const de = h.easeOutCubic(detP)
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.28 + 1.85 * de)), 6.8 * s * da, blightPal.primary, da, 0.68)
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.2 + 1.32 * de)), 4.6 * s * da, blightPal.secondary, da * 0.92, 0.68)

        // 9 條鋸齒放射狀菌絲觸鬚
        for (let k = 0; k < 9; k++) {
          const ang = (k * Math.PI * 2) / 9 + (h.rand(sp.seed + ti * 19 + k * 7.1) - 0.5) * 0.35
          const len = unitR * (0.95 + 0.95 * de) * (0.78 + h.rand(sp.seed + k * 13.3) * 0.34)
          const ex = pt.x + Math.cos(ang) * len
          const ey = pt.y + Math.sin(ang) * len * 0.78
          drawWaveRibbon(
            ctx,
            pt.x,
            pt.y,
            ex,
            ey,
            unitR * 0.16,
            2.2,
            k * 1.4,
            4.2 * s * da,
            k % 2 === 0 ? blightPal : { ink: blightPal.ink, primary: blightPal.secondary, core: blightPal.core },
            da,
            0,
            1,
            true,
          )
        }
        drawStarFlare(ctx, pt.x, pt.y, unitR * 1.05 * da, unitR * 0.25 * da, 6, detP * 2.5, blightPal, da)
      }
    }
    return
  }

  // ── 13-6. 朽界菌潮 (fungal_apocalypse, grand) ──
  const center = getCentroid(tgts)
  const webR = getClusterRadius(tgts, center, unitR * 2.15) + unitR * 0.5
  const apocPal = { ink: '#1a0b2e', primary: '#a3e635', secondary: '#7e22ce', core: '#f7fee7' }

  once('fungal_apoc_erupt', t >= 0.24, () => {
    h.triggerShakeOnce(0.24, crit ? 1.45 : 1.18)
    for (const pt of tgts) {
      h.burstParticles(pt.x, pt.y, 18, t, {
        speedMin: 1.6,
        speedMax: 6.2,
        sizeMin: 7.0,
        sizeMax: 15.0,
        colors: ['#84cc16', '#a3e635', '#7e22ce', '#3b0764'],
        lifeMin: 0.42,
        lifeMax: 0.78,
        shape: 'smoke',
        gravity: -0.07,
        drag: 0.94,
      })
      h.burstParticles(pt.x, pt.y, 14, t, {
        speedMin: 2.2,
        speedMax: 7.4,
        sizeMin: 2.8,
        sizeMax: 5.8,
        colors: ['#f7fee7', '#bef264', '#c084fc'],
        lifeMin: 0.34,
        lifeMax: 0.66,
        shape: 'circle',
        gravity: -0.05,
        drag: 0.93,
      })
    }
  })

  const webAlpha = Math.sin(h.clamp(t / 0.96, 0, 1) * Math.PI)
  const grow = h.easeOutCubic(Math.min(1, t * 2.8))

  if (webAlpha > 0.01) {
    // 螢光綠與深紫菌絲地網連接目標群與中心
    drawRunicRing(ctx, center.x, center.y + unitR * 0.14, safeR(webR * grow), t * 0.6, 7, apocPal, webAlpha * 0.88, 0.56, 2.8 * s)
    for (let i = 0; i < tgts.length; i++) {
      const p1 = tgts[i]!
      const p2 = tgts[(i + 1) % tgts.length]!
      drawWaveRibbon(ctx, center.x, center.y, p1.x, p1.y, unitR * 0.22, 2.5, i * 1.2, 4.4 * s, apocPal, webAlpha * 0.9, 0, grow, true)
      if (tgts.length > 1) {
        drawWaveRibbon(ctx, p1.x, p1.y, p2.x, p2.y, unitR * 0.18, 2.2, i * 2.1, 3.6 * s, { ink: apocPal.ink, primary: apocPal.secondary, core: apocPal.core }, webAlpha * 0.82, 0, grow, true)
      }
    }
    // 輻射菌絲支脈
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI * 2) / 8 + sp.seed * 0.05
      const ex = center.x + Math.cos(ang) * webR * grow
      const ey = center.y + Math.sin(ang) * webR * 0.58 * grow
      drawWaveRibbon(ctx, center.x, center.y, ex, ey, unitR * 0.14, 2.0, k, 3.2 * s, apocPal, webAlpha * 0.78, 0, 1, true)
    }

    // 噴發毒孢噴泉柱與湧現菌蓋
    const geyserP = h.clamp((t - 0.2) / 0.72, 0, 1)
    if (geyserP > 0 && geyserP < 1) {
      const ga = Math.sin(geyserP * Math.PI)
      const ge = h.easeOutCubic(Math.min(1, geyserP * 1.8))
      for (let i = 0; i < tgts.length; i++) {
        const pt = tgts[i]!
        drawVerticalColumn(ctx, pt.x, pt.y + unitR * 0.18, unitR * 0.46, unitR * 3.2 * ge, i % 2 === 0 ? apocPal : { ink: apocPal.ink, primary: apocPal.secondary, core: apocPal.core }, ga * 0.9)
        drawFungalCap(ctx, pt.x - unitR * 0.36, pt.y + unitR * 0.16, 12 * s * ge, -0.15, apocPal, ga)
        drawFungalCap(ctx, pt.x + unitR * 0.36, pt.y + unitR * 0.2, 10 * s * ge, 0.18, apocPal, ga)
        h.drawShockRing(ctx, pt.x, pt.y + unitR * 0.14, safeR(unitR * (0.35 + 1.15 * geyserP)), 4.6 * s * ga, apocPal.primary, ga * 0.9, 0.58)
      }
    }
  }
}

// ============================================================================
// 14. 法師 — arcane_prism_cataclysm（塑能／防護學派）
// ============================================================================

function renderArcanePrismCataclysm(
  rc: SubclassVfxRenderCtx,
  tgts: { x: number; y: number }[],
  pal: Palette,
): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, crit, h } = rc
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 14-1. 塑能星環 (sculpted_nova) ──
  if (variant === 'sculpted_nova' || !variant) {
    const maxR = Math.max(unitR * 2.35, getClusterRadius(tgts, { x: fromX, y: fromY }, unitR * 2.0) + unitR * 0.45)

    once('sculpted_nova_burst', t >= 0.14, () => {
      h.triggerShakeOnce(0.14, crit ? 1.18 : 0.86)
      h.burstParticles(fromX, fromY, 26, t, {
        speedMin: 3.2,
        speedMax: 9.2,
        sizeMin: 2.8,
        sizeMax: 6.0,
        colors: [pal.core, '#38bdf8', '#3b82f6', pal.primary],
        lifeMin: 0.24,
        lifeMax: 0.5,
        shape: 'diamond',
        drag: 0.9,
      })
    })

    const novaP = h.clamp((t - 0.04) / 0.84, 0, 1)
    if (novaP > 0 && novaP < 1) {
      const na = 1 - novaP
      const ne = h.easeOutCubic(novaP)
      const rNow = safeR(maxR * (0.24 + 0.86 * ne))

      // 精密鈷青八邊星形多邊環（雙重反旋形成八角星）
      drawRunicRing(ctx, fromX, fromY, rNow, t * 1.4, 8, pal, na, 0.68, 3.0 * s)
      drawRunicRing(ctx, fromX, fromY, safeR(rNow * 0.84), -t * 1.4 + Math.PI / 8, 8, { ink: pal.ink, primary: pal.secondary, core: pal.core }, na * 0.9, 0.68, 2.2 * s)
      h.drawShockRing(ctx, fromX, fromY, safeR(rNow * 1.06), 5.4 * s * na, pal.core, na * 0.88, 0.68)

      // 8 枚外推擊退箭簇（>）沿星環外衝
      ctx.save()
      ctx.translate(fromX, fromY)
      ctx.scale(1, 0.68)
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI * 2) / 8
        const chevR = rNow * 1.08
        const cx = Math.cos(ang) * chevR
        const cy = Math.sin(ang) * chevR
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(ang)
        const sz = 11 * s
        const traceChev = () => {
          ctx.beginPath()
          ctx.moveTo(-sz * 0.6, -sz * 0.72)
          ctx.lineTo(sz * 0.55, 0)
          ctx.lineTo(-sz * 0.6, sz * 0.72)
        }
        ctx.lineCap = 'round'
        ctx.lineJoin = 'miter'
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = na * 0.88
        ctx.strokeStyle = pal.ink
        ctx.lineWidth = 5.2 * s
        traceChev()
        ctx.stroke()
        ctx.globalAlpha = na
        ctx.strokeStyle = pal.primary
        ctx.lineWidth = 2.8 * s
        traceChev()
        ctx.stroke()
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = na * 0.92
        ctx.strokeStyle = pal.core
        ctx.lineWidth = 1.2 * s
        traceChev()
        ctx.stroke()
        ctx.restore()
      }
      ctx.restore()
    }
    return
  }

  // ── 14-2. 三元聚能束 (elemental_convergence) ──
  if (variant === 'elemental_convergence') {
    let far = tgts[0]!
    let maxD = 0
    for (const pt of tgts) {
      const d = Math.hypot(pt.x - fromX, pt.y - fromY)
      if (d >= maxD) {
        maxD = d
        far = pt
      }
    }
    const ang = maxD > 1 ? Math.atan2(far.y - fromY, far.x - fromX) : 0
    const beamLen = Math.max(unitR * 3.1, maxD + unitR * 0.75)
    const endX = fromX + Math.cos(ang) * beamLen
    const endY = fromY + Math.sin(ang) * beamLen

    const fireStrand = { ink: '#431407', primary: '#ff5722', core: '#fff7ed' }
    const iceStrand = { ink: '#082f49', primary: '#38bdf8', core: '#f0f9ff' }
    const stormStrand = { ink: '#2e1065', primary: '#facc15', core: '#faf5ff' }

    once('tri_beam_hit', t >= 0.2, () => {
      h.triggerShakeOnce(0.2, crit ? 1.35 : 1.05)
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 24, t, {
          speedMin: 2.8,
          speedMax: 9.2,
          sizeMin: 3.0,
          sizeMax: 6.4,
          colors: ['#ffffff', '#ff5722', '#38bdf8', '#facc15', '#a855f7'],
          lifeMin: 0.24,
          lifeMax: 0.52,
          shape: 'spark',
          dirAngle: ang,
          spread: 1.15,
          drag: 0.9,
        })
      }
    })

    const beamP = h.clamp((t - 0.04) / 0.84, 0, 1)
    if (beamP > 0 && beamP < 1) {
      const ba = Math.sin(beamP * Math.PI)
      const reach = h.easeOutCubic(Math.min(1, beamP * 2.5))
      const curX = fromX + (endX - fromX) * reach
      const curY = fromY + (endY - fromY) * reach

      // 中心稜光聚能核
      drawBeamLine(ctx, fromX, fromY, curX, curY, 9.5 * s * ba, { ink: pal.ink, primary: '#a855f7', core: '#ffffff' }, ba * 0.92)

      // 三股元素螺旋交纏光束（火 #ff5722、冰 #38bdf8、雷金紫 #facc15/#a855f7）
      const strands = [fireStrand, iceStrand, stormStrand]
      for (let i = 0; i < 3; i++) {
        drawWaveRibbon(
          ctx,
          fromX,
          fromY,
          curX,
          curY,
          unitR * 0.34,
          4.0,
          -t * 24 + (i * Math.PI * 2) / 3,
          6.0 * s * ba,
          strands[i]!,
          ba,
          0,
          1,
          false,
        )
      }

      // 目標處稜鏡三元星爆
      for (const pt of tgts) {
        h.drawGlowOrb(ctx, pt.x, pt.y, safeR(unitR * 1.15 * ba), '#ffffff', '#38bdf8', '#a855f7', ba * 0.8)
        drawStarFlare(ctx, pt.x, pt.y, unitR * 1.35 * ba, unitR * 0.28 * ba, 8, t * 4.2, { ink: pal.ink, primary: '#facc15', core: '#ffffff' }, ba)
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.3 + 1.15 * beamP)), 4.6 * s * ba, '#ff5722', ba * 0.88, 0.7)
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.2 + 0.82 * beamP)), 3.6 * s * ba, '#38bdf8', ba * 0.88, 0.7)
      }
    }
    return
  }

  // ── 14-3. 過載奧術天墜 (overchannel_cataclysm, grand) ──
  if (variant === 'overchannel_cataclysm') {
    const center = getCentroid(tgts)
    const astroX = center.x
    const astroY = center.y - unitR * 2.15
    const mainShard = sp.meteors[0]
    const hitT = mainShard?.hitT ?? 0.48

    // 階段一：天穹雙層反向旋轉過載星盤法陣
    const astroAlpha = t < 0.76 ? Math.min(1, t * 5.2) : h.clamp(1 - (t - 0.76) / 0.2, 0, 1)
    if (astroAlpha > 0.01) {
      const open = h.easeOutCubic(Math.min(1, t * 3.5))
      const astroR = safeR(unitR * 1.75 * open)
      drawRunicRing(ctx, astroX, astroY, astroR, t * 2.2, 8, pal, astroAlpha, 0.48, 3.2 * s)
      drawRunicRing(ctx, astroX, astroY, safeR(astroR * 0.66), -t * 3.1, 6, { ink: pal.ink, primary: pal.accent, core: pal.core }, astroAlpha * 0.95, 0.48, 2.4 * s)
      h.drawGlowOrb(ctx, astroX, astroY, safeR(astroR * 0.55), pal.core, pal.primary, pal.secondary, astroAlpha * 0.88)
    }

    // 階段二：巨型隕星光柱與星片群俯衝天墜
    const plungeStart = mainShard?.startT ?? 0.2
    if (t >= plungeStart && t < hitT + 0.18) {
      const pp = h.clamp((t - plungeStart) / Math.max(0.06, hitT - plungeStart), 0, 1)
      const fadeAfter = t <= hitT ? 1 : h.clamp(1 - (t - hitT) / 0.18, 0, 1)
      const sy = mainShard?.sy ?? astroY
      const curY = sy + (center.y - sy) * h.easeInQuad(pp)
      drawVerticalColumn(ctx, center.x, curY, unitR * 0.62 * fadeAfter, Math.max(10, curY - astroY + unitR * 0.8), pal, fadeAfter)
      drawBeamLine(ctx, astroX, astroY, center.x, curY, 16 * s * fadeAfter, pal, fadeAfter)
      if (pp < 1) {
        h.drawGlowOrb(ctx, center.x, curY, safeR(32 * s), pal.core, pal.primary, pal.secondary, 0.98)
        drawStarFlare(ctx, center.x, curY, 42 * s, 12 * s, 6, t * 10, pal, 0.98)
      }
    }

    // 伴隨墜落的奧術星片（sp.meteors[1..]）
    for (let i = 1; i < sp.meteors.length; i++) {
      const m = sp.meteors[i]!
      if (t >= m.startT && t <= m.hitT + 0.22) {
        const mp = h.clamp((t - m.startT) / Math.max(0.05, m.hitT - m.startT), 0, 1)
        const mx = m.sx + (m.tx - m.sx) * mp
        const my = m.sy + (m.ty - m.sy) * mp
        if (mp < 1) {
          drawBeamLine(ctx, m.sx + (m.tx - m.sx) * Math.max(0, mp - 0.3), m.sy + (m.ty - m.sy) * Math.max(0, mp - 0.3), mx, my, 5.2 * s, { ink: pal.ink, primary: pal.accent, core: pal.core }, 0.9)
          drawStarFlare(ctx, mx, my, 15 * s, 4.5 * s, 4, t * 9 + i, pal, 0.95)
        } else {
          const spP = h.clamp((t - m.hitT) / 0.22, 0, 1)
          h.drawShockRing(ctx, m.tx, m.ty, safeR(unitR * (0.2 + 0.72 * spP)), 3.2 * s * (1 - spP), pal.accent, 1 - spP, 0.62)
        }
      }
    }

    // 階段三：天墜災變衝擊（三重衝擊環 + 地裂 + 過載星爆）
    const impP = h.clamp((t - hitT) / Math.max(0.12, 1 - hitT), 0, 1)
    once('overchannel_impact', impP > 0, () => {
      if (mainShard) mainShard.exploded = true
      h.triggerShakeOnce(hitT, crit ? 1.6 : 1.32)
      h.burstParticles(center.x, center.y, crit ? 44 : 34, t, {
        speedMin: 3.4,
        speedMax: 11.5,
        sizeMin: 3.6,
        sizeMax: 8.0,
        colors: [pal.core, pal.primary, pal.secondary, pal.accent, '#38bdf8'],
        lifeMin: 0.32,
        lifeMax: 0.66,
        shape: 'diamond',
        drag: 0.9,
      })
    })

    if (impP > 0 && impP < 1) {
      const ia = 1 - impP
      const ie = h.easeOutCubic(impP)
      const blastR = Math.max(unitR * 2.8, getClusterRadius(tgts, center, unitR * 2.2) + unitR * 0.7)
      drawGroundFissures(ctx, center.x, center.y + unitR * 0.14, safeR(blastR * 0.85 * Math.min(1, ie * 1.4)), 12, sp.seed, pal, ia * 0.95, 0.58)
      h.drawGlowOrb(ctx, center.x, center.y, safeR(unitR * 2.1 * ia), pal.core, pal.primary, pal.secondary, ia * 0.92)
      h.drawShockRing(ctx, center.x, center.y, safeR(blastR * (0.22 + 0.98 * ie)), 8.6 * s * ia, pal.primary, ia, 0.62)
      h.drawShockRing(ctx, center.x, center.y, safeR(blastR * (0.14 + 0.74 * ie)), 6.0 * s * ia, pal.accent, ia * 0.95, 0.62)
      h.drawShockRing(ctx, center.x, center.y, safeR(blastR * (0.08 + 0.5 * ie)), 4.2 * s * ia, pal.core, ia * 0.92, 0.62)
      drawStarFlare(ctx, center.x, center.y, unitR * 2.3 * ia, unitR * 0.42 * ia, 8, impP * 2.1, pal, ia)
    }
    return
  }

  // ── 14-4. 奧術壁壘投射 (aegis_projection) ──
  if (variant === 'aegis_projection') {
    once('aegis_cast', t >= 0.2, () => {
      for (const pt of tgts) {
        h.burstParticles(pt.x, pt.y, 16, t, {
          speedMin: 1.5,
          speedMax: 4.8,
          sizeMin: 2.8,
          sizeMax: 5.6,
          colors: [pal.core, '#38bdf8', pal.primary, pal.secondary],
          lifeMin: 0.34,
          lifeMax: 0.64,
          shape: 'diamond',
          drag: 0.93,
        })
      }
    })

    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!
      // 湛藍青色奧術投射牽線
      const tetherP = h.clamp((t - 0.03) / 0.68, 0, 1)
      if (tetherP > 0 && tetherP < 1) {
        const ta = Math.sin(tetherP * Math.PI)
        const reach = h.easeOutCubic(Math.min(1, tetherP * 2.6))
        const ex = fromX + (pt.x - fromX) * reach
        const ey = fromY + (pt.y - fromY) * reach
        drawBeamLine(ctx, fromX, fromY, ex, ey, 5.0 * s * ta, pal, ta * 0.9)
        // 沿光束滑行的幾何符文菱片
        for (let k = 0; k < 3; k++) {
          const kf = (t * 2.1 + k * 0.33) % 1
          if (kf <= reach) {
            drawStarFlare(ctx, fromX + (pt.x - fromX) * kf, fromY + (pt.y - fromY) * kf, 10 * s * ta, 4.5 * s * ta, 4, 0, pal, ta)
          }
        }
      }

      // 目標盟友處旋轉六邊蜂巢結界與 4 枚浮空符文菱石
      const domeP = h.clamp((t - 0.16) / 0.82, 0, 1)
      if (domeP > 0 && domeP < 1) {
        const da = Math.sin(domeP * Math.PI)
        const open = h.easeOutCubic(Math.min(1, domeP * 2.4))
        const shieldR = safeR(unitR * 1.18 * open)
        drawHexShieldDome(ctx, pt.x, pt.y, shieldR, t * 1.5 + ti, pal, da)

        for (let d = 0; d < 4; d++) {
          const ang = -t * 2.4 + (d * Math.PI) / 2
          const dx = pt.x + Math.cos(ang) * shieldR * 1.12
          const dy = pt.y + Math.sin(ang) * shieldR * 0.78
          drawStarFlare(ctx, dx, dy, 10.5 * s * da, 4.2 * s * da, 4, ang, pal, da)
        }
      }
    }
    return
  }

  // ── 14-5. 破魔反制鎖 (spell_breaker) ──
  if (variant === 'spell_breaker') {
    for (let ti = 0; ti < tgts.length; ti++) {
      const pt = tgts[ti]!
      const snapP = h.clamp((t - 0.04) / 0.28, 0, 1)
      const lockP = h.clamp((t - 0.32) / 0.62, 0, 1)

      once(`spell_break_snap_${ti}`, lockP > 0, () => {
        if (ti === 0) h.triggerShakeOnce(0.32, crit ? 1.25 : 0.92)
        h.burstParticles(pt.x, pt.y, crit ? 24 : 18, t, {
          speedMin: 2.6,
          speedMax: 8.2,
          sizeMin: 3.0,
          sizeMax: 6.2,
          colors: [pal.core, '#38bdf8', '#a855f7', pal.primary],
          lifeMin: 0.22,
          lifeMax: 0.46,
          shape: 'diamond',
          drag: 0.9,
        })
      })

      // 4 條青紫奧術鎖鏈自四角猛然收鎖目標
      const chainAlpha = t < 0.82 ? Math.min(1, t * 6) * (t < 0.56 ? 1 : h.clamp(1 - (t - 0.56) / 0.26, 0, 1)) : 0
      if (chainAlpha > 0.01) {
        const reach = h.easeOutCubic(snapP)
        const chainR = unitR * 2.05
        for (let c = 0; c < 4; c++) {
          const ang = (c * Math.PI) / 2 + Math.PI / 4
          const ox = pt.x + Math.cos(ang) * chainR
          const oy = pt.y + Math.sin(ang) * chainR * 0.82
          const ex = ox + (pt.x - ox) * reach
          const ey = oy + (pt.y - oy) * reach
          drawArcaneChain(ctx, ox, oy, ex, ey, 14 * s, 5.2 * s, c % 2 === 0 ? pal : { ink: pal.ink, primary: pal.secondary, core: pal.core }, chainAlpha)
        }
      }

      // 互鎖反制符文環向內崩碎與銳利破魔十字閃光
      if (lockP > 0 && lockP < 1) {
        const la = 1 - lockP
        const crushR = safeR(unitR * (1.28 - 0.72 * h.easeInQuad(Math.min(1, lockP * 1.45))))
        drawRunicRing(ctx, pt.x, pt.y, crushR, lockP * 5.2, 6, pal, la, 0.74, 2.8 * s)
        drawRunicRing(ctx, pt.x, pt.y, safeR(crushR * 0.76), -lockP * 6.4, 4, { ink: pal.ink, primary: pal.secondary, core: pal.core }, la * 0.95, 0.74, 2.4 * s)

        // 銳利反魔 X 十字閃光
        const crossL = unitR * (1.15 * la + 0.28)
        drawBeamLine(ctx, pt.x - crossL, pt.y - crossL * 0.8, pt.x + crossL, pt.y + crossL * 0.8, 6.2 * s * la, pal, la)
        drawBeamLine(ctx, pt.x + crossL, pt.y - crossL * 0.8, pt.x - crossL, pt.y + crossL * 0.8, 6.2 * s * la, { ink: pal.ink, primary: pal.secondary, core: pal.core }, la)
        drawStarFlare(ctx, pt.x, pt.y, unitR * 1.1 * la, unitR * 0.16 * la, 4, Math.PI / 4, pal, la)
        h.drawShockRing(ctx, pt.x, pt.y, safeR(unitR * (0.25 + 1.35 * h.easeOutCubic(lockP))), 4.8 * s * la, pal.primary, la, 0.72)
      }
    }
    return
  }

  // ── 14-6. 絕對防護穹頂 (sanctum_dome, grand) ──
  const center = getCentroid(tgts)
  const domeR = getClusterRadius(tgts, center, unitR * 2.15) + unitR * 0.65

  once('sanctum_dome_rise', t >= 0.18, () => {
    h.triggerShakeOnce(0.18, 0.78)
    for (const pt of tgts) {
      h.burstParticles(pt.x, pt.y, 16, t, {
        speedMin: 1.5,
        speedMax: 5.2,
        sizeMin: 2.8,
        sizeMax: 6.0,
        colors: [pal.core, '#38bdf8', '#2563eb', pal.primary],
        lifeMin: 0.38,
        lifeMax: 0.72,
        shape: 'diamond',
        gravity: -0.05,
        drag: 0.94,
      })
    }
  })

  const domeAlpha = Math.sin(h.clamp(t / 0.96, 0, 1) * Math.PI)
  const open = h.easeOutCubic(Math.min(1, t * 2.6))

  if (domeAlpha > 0.01) {
    const rNow = safeR(domeR * open)
    // 宏偉藍寶石水晶大教堂蜂巢結界穹頂
    drawHexShieldDome(ctx, center.x, center.y, rNow, t * 0.7, pal, domeAlpha * 0.95)
    drawRunicRing(ctx, center.x, center.y + unitR * 0.14, safeR(rNow * 1.04), -t * 1.1, 12, pal, domeAlpha * 0.92, 0.56, 3.0 * s)
    h.drawShockRing(ctx, center.x, center.y, safeR(rNow * (0.65 + 0.42 * t)), 4.6 * s * domeAlpha, pal.core, domeAlpha * 0.85, 0.62)

    // 每位盟友專屬環繞微型符文壁壘
    for (let i = 0; i < tgts.length; i++) {
      const pt = tgts[i]!
      const miniR = safeR(unitR * 0.96 * open)
      drawHexShieldDome(ctx, pt.x, pt.y, miniR, -t * 1.8 + i * 0.9, pal, domeAlpha * 0.9)
      drawRunicRing(ctx, pt.x, pt.y + unitR * 0.14, safeR(miniR * 1.08), t * 2.0 + i, 6, { ink: pal.ink, primary: pal.accent, core: pal.core }, domeAlpha * 0.85, 0.56, 2.0 * s)
      drawStarFlare(ctx, pt.x, pt.y - miniR * 0.85, 13 * s * domeAlpha, 3.8 * s * domeAlpha, 4, t * 2.5 + i, pal, domeAlpha)
    }
  }
}

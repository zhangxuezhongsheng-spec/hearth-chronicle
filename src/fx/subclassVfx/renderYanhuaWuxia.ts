// 東方炎華武俠與仙術子職業 60fps Canvas 特效渲染器（Squad VFX-4）
// 涵蓋 4 套東方炎華專屬演出原型（12 種高對比多段招式變體）：
//   15) badao_overlord_cleave    — 武夫・霸刀流（橫練霸體訣／霸刀斷嶽／霸王八荒斬）
//   16) qimai_taiji_meridian     — 武夫・氣脈流（一指點脈／四兩撥千斤／九脈歸宗震空掌）
//   17) jianxiu_myriad_swords    — 仙術師・劍修派（雙儀飛劍訣／御劍凌虛陣／太虛誅仙劍指）
//   18) fulu_bagua_five_elements — 仙術師・符籙派（五行鎮煞符／太乙護身靈符／八卦乾坤大陣）
//
// 所有繪製嚴守「深墨描底 (source-over) → 飽和主色 → 熾白鋒芒 (lighter)」三層高對比原則，
// 並以 safeR() 嚴防負半徑／NaN，在淺色羊皮紙 2D 與深色 3D 桌遊棋盤皆鮮明凌厲。

import type { MartialRenderHelpers, MartialRenderHost, VfxFallingShard } from '../martialVfxRenderer'
import {
  drawBeamLine,
  drawGroundFissures,
  drawRunicRing,
  drawStarFlare,
  drawStylizedSword,
  drawTripleArc,
  safeR,
} from './primitives'
import type { SubclassVfxRenderCtx, SubclassVfxSpec } from './types'

interface Palette {
  ink: string
  primary: string
  secondary: string
  core: string
  accent: string
}

interface Pt {
  x: number
  y: number
}

const YANHUA_PRESETS = new Set<string>([
  'badao_overlord_cleave',
  'qimai_taiji_meridian',
  'jianxiu_myriad_swords',
  'fulu_bagua_five_elements',
])

function resolveTargets(targets: Pt[], fromX: number, fromY: number): Pt[] {
  return targets.length > 0 ? targets : [{ x: fromX, y: fromY }]
}

function getCentroid(pts: Pt[], fallbackX: number, fallbackY: number): Pt {
  if (pts.length === 0) return { x: fallbackX, y: fallbackY }
  let sx = 0
  let sy = 0
  for (const p of pts) {
    sx += p.x
    sy += p.y
  }
  return { x: sx / pts.length, y: sy / pts.length }
}

function safeAngle(dx: number, dy: number, fallback = 0): number {
  return Math.hypot(dx, dy) > 1e-3 ? Math.atan2(dy, dx) : fallback
}

function makeOnce(sp: MartialRenderHost) {
  const flags = (sp.burstFlags = sp.burstFlags ?? {})
  return (key: string, cond: boolean, fn: () => void) => {
    if (!cond || flags[key]) return
    flags[key] = true
    fn()
  }
}

// ============================================================================
// 東方水墨、太極、道家靈符與先天八卦專屬繪製原語
// ============================================================================

/** 水墨霸刀新月斬弧：墨韻粗筆描底＋熾熱刀氣漸層＋破空飛白鋒芒 */
function drawInkSaberCrescent(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAng: number,
  endAng: number,
  thickness: number,
  colors: Palette,
  alpha: number,
  tiltY = 0.78,
): void {
  if (alpha <= 0.01 || Math.abs(endAng - startAng) < 0.02 || radius <= 2) return
  const r = safeR(radius)
  const steps = 28
  const outerPts: Pt[] = []
  const innerPts: Pt[] = []

  for (let i = 0; i <= steps; i++) {
    const u = i / steps
    const ang = startAng + (endAng - startAng) * u
    // 刀頭厚重、刀尾收鋒飛白
    const profile = Math.sin(Math.pow(u, 0.72) * Math.PI)
    const w = Math.max(1.2, thickness * Math.pow(Math.max(0, profile), 0.65))
    const cos = Math.cos(ang)
    const sin = Math.sin(ang) * tiltY
    outerPts.push({ x: cx + cos * (r + w * 0.44), y: cy + sin * (r + w * 0.44) })
    innerPts.push({
      x: cx + cos * Math.max(2, r - w * 0.92),
      y: cy + sin * Math.max(2, r - w * 0.92),
    })
  }

  const firstOuter = outerPts[0]
  const lastOuter = outerPts[outerPts.length - 1]
  if (!firstOuter || !lastOuter) return

  const traceBody = () => {
    ctx.beginPath()
    ctx.moveTo(firstOuter.x, firstOuter.y)
    for (let i = 1; i < outerPts.length; i++) {
      const p = outerPts[i]
      if (p) ctx.lineTo(p.x, p.y)
    }
    for (let i = innerPts.length - 1; i >= 0; i--) {
      const p = innerPts[i]
      if (p) ctx.lineTo(p.x, p.y)
    }
    ctx.closePath()
  }

  ctx.save()
  // 1. 濃墨厚底與焦墨外暈
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.94)
  ctx.fillStyle = colors.ink
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = Math.max(3.2, thickness * 0.28)
  ctx.lineJoin = 'round'
  traceBody()
  ctx.fill()
  ctx.stroke()

  // 2. 熾紅／赤金刀罡主體
  const grad = ctx.createLinearGradient(firstOuter.x, firstOuter.y, lastOuter.x, lastOuter.y)
  grad.addColorStop(0, colors.ink)
  grad.addColorStop(0.24, colors.primary)
  grad.addColorStop(0.68, colors.secondary)
  grad.addColorStop(1, colors.core)
  ctx.globalAlpha = Math.min(1, alpha * 0.95)
  ctx.fillStyle = grad
  traceBody()
  ctx.fill()

  // 3. 最外鋒刃熾白高光弧
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(2.2, thickness * 0.22)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(firstOuter.x, firstOuter.y)
  for (let i = 1; i < outerPts.length; i++) {
    const p = outerPts[i]
    if (p) ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()
  ctx.restore()
}

/** 飛白書法墨勁筆觸（霸氣威壓／水墨龍紋用） */
function drawCalligraphyStroke(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx1: number,
  cy1: number,
  x1: number,
  y1: number,
  width: number,
  inkColor: string,
  highlightColor: string,
  alpha: number,
): void {
  if (alpha <= 0.01 || width <= 0.4) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.strokeStyle = inkColor
  ctx.lineWidth = width * 1.45
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.quadraticCurveTo(cx1, cy1, x1, y1)
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.55)
  ctx.strokeStyle = highlightColor
  ctx.lineWidth = Math.max(1, width * 0.32)
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.quadraticCurveTo(cx1, cy1, x1, y1)
  ctx.stroke()
  ctx.restore()
}

/** 正統 Canvas 繪製太極雙魚圖（陽玉白半圓、陰玄墨半圓、S 型雙半圓曲線與陰陽魚眼） */
function drawTaijiEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  colors: { ink: string; primary: string; secondary?: string; core: string },
  alpha: number,
  tiltY = 0.78,
): void {
  if (alpha <= 0.01 || radius <= 3) return
  const r = safeR(radius)
  const halfR = safeR(r * 0.5)
  const eyeR = safeR(r * 0.14)

  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, tiltY)
  ctx.rotate(rot)

  // 1. 深墨外廓描底
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.95)
  ctx.fillStyle = colors.ink
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 1.07), 0, Math.PI * 2)
  ctx.fill()

  // 2. 陽魚（右／上玉白琉璃半邊）
  const yangGrad = ctx.createRadialGradient(-r * 0.15, -halfR * 0.5, safeR(r * 0.06), 0, 0, r)
  yangGrad.addColorStop(0, colors.core)
  yangGrad.addColorStop(0.65, '#f0fdf4')
  yangGrad.addColorStop(1, colors.primary)
  ctx.fillStyle = yangGrad
  ctx.beginPath()
  ctx.arc(0, 0, r, -Math.PI * 0.5, Math.PI * 0.5, false)
  ctx.arc(0, halfR, halfR, Math.PI * 0.5, -Math.PI * 0.5, false)
  ctx.arc(0, -halfR, halfR, Math.PI * 0.5, -Math.PI * 0.5, true)
  ctx.closePath()
  ctx.fill()

  // 3. 陰魚（左／下玄墨幽深半邊）
  const yinGrad = ctx.createRadialGradient(r * 0.12, halfR * 0.5, safeR(r * 0.05), 0, 0, r)
  yinGrad.addColorStop(0, '#1e293b')
  yinGrad.addColorStop(0.7, colors.ink)
  yinGrad.addColorStop(1, '#090d14')
  ctx.fillStyle = yinGrad
  ctx.beginPath()
  ctx.arc(0, 0, r, Math.PI * 0.5, -Math.PI * 0.5, false)
  ctx.arc(0, -halfR, halfR, -Math.PI * 0.5, Math.PI * 0.5, false)
  ctx.arc(0, halfR, halfR, -Math.PI * 0.5, Math.PI * 0.5, true)
  ctx.closePath()
  ctx.fill()

  // 4. 陽中有陰（玄墨魚眼於上方陽頭）
  ctx.fillStyle = colors.ink
  ctx.beginPath()
  ctx.arc(0, -halfR, eyeR, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = Math.max(1, r * 0.03)
  ctx.stroke()

  // 5. 陰中有陽（玉白熾光魚眼於下方陰頭）
  ctx.fillStyle = colors.core
  ctx.beginPath()
  ctx.arc(0, halfR, eyeR, 0, Math.PI * 2)
  ctx.fill()

  // 6. S 型太極界線與外環玉光高光
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.88)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.3, r * 0.045)
  ctx.beginPath()
  ctx.arc(0, -halfR, halfR, -Math.PI * 0.5, Math.PI * 0.5, false)
  ctx.arc(0, halfR, halfR, -Math.PI * 0.5, Math.PI * 0.5, true)
  ctx.stroke()

  ctx.strokeStyle = colors.primary
  ctx.lineWidth = Math.max(1.8, r * 0.055)
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 1.02), 0, Math.PI * 2)
  ctx.stroke()

  ctx.restore()
}

/** 繪製發光道家黃紙靈符（含墨邊、金黃符紙、朱砂雙框與雷紋咒字筆畫） */
function drawTaoistTalisman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  w: number,
  h: number,
  colors: { ink: string; primary: string; secondary?: string; core: string; accent?: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || w <= 2 || h <= 4) return
  const hw = w * 0.5
  const hh = h * 0.5
  const vermilion = colors.accent ?? '#dc2626'

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  // 1. 外圈柔金仙光暈
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.42)
  const auraR = safeR(Math.hypot(hw, hh) * 1.35)
  const aura = ctx.createRadialGradient(0, 0, safeR(hw * 0.2), 0, 0, auraR)
  aura.addColorStop(0, colors.core)
  aura.addColorStop(0.55, colors.primary)
  aura.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(0, 0, auraR, 0, Math.PI * 2)
  ctx.fill()

  // 2. 深墨硬邊輪廓（確保淺色羊皮紙上極度立體）
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  ctx.fillStyle = colors.ink
  const pad = Math.max(1.6, w * 0.11)
  ctx.fillRect(-hw - pad, -hh - pad, w + pad * 2, h + pad * 2)

  // 3. 金黃發光符紙本體
  const paperGrad = ctx.createLinearGradient(-hw, -hh, hw, hh)
  paperGrad.addColorStop(0, '#fef9c3')
  paperGrad.addColorStop(0.42, '#facc15')
  paperGrad.addColorStop(0.85, colors.primary)
  paperGrad.addColorStop(1, '#d97706')
  ctx.fillStyle = paperGrad
  ctx.fillRect(-hw, -hh, w, h)

  // 4. 朱砂內框
  const inset = Math.max(1.5, w * 0.12)
  ctx.strokeStyle = vermilion
  ctx.lineWidth = Math.max(1.2, w * 0.075)
  ctx.strokeRect(-hw + inset, -hh + inset, Math.max(1, w - inset * 2), Math.max(1, h - inset * 2))

  // 5. 道教符頭三清敕令筆勢＋中軸鋸齒雷符＋鎮煞底印
  ctx.strokeStyle = vermilion
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(1.25, w * 0.085)

  // 符頭三勾（三清冠）
  ctx.beginPath()
  ctx.moveTo(-hw * 0.5, -hh * 0.62)
  ctx.lineTo(0, -hh * 0.78)
  ctx.lineTo(hw * 0.5, -hh * 0.62)
  ctx.moveTo(-hw * 0.52, -hh * 0.48)
  ctx.lineTo(hw * 0.52, -hh * 0.48)
  ctx.stroke()

  // 中段鋸齒朱砂咒紋
  ctx.beginPath()
  ctx.moveTo(0, -hh * 0.45)
  ctx.lineTo(hw * 0.42, -hh * 0.24)
  ctx.lineTo(-hw * 0.42, -hh * 0.04)
  ctx.lineTo(hw * 0.42, hh * 0.16)
  ctx.lineTo(-hw * 0.38, hh * 0.36)
  ctx.lineTo(0, hh * 0.52)
  ctx.stroke()

  // 符膽直貫脊線與符尾十字鎮印
  ctx.beginPath()
  ctx.moveTo(0, -hh * 0.68)
  ctx.lineTo(0, hh * 0.72)
  ctx.moveTo(-hw * 0.44, hh * 0.62)
  ctx.lineTo(hw * 0.44, hh * 0.62)
  ctx.stroke()

  // 6. 熾白金芒高光邊
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.72)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1, w * 0.045)
  ctx.strokeRect(-hw, -hh, w, h)

  ctx.restore()
}

/** 繪製正統八邊形八卦大陣（含完整 0..7 二進位三爻卦象：實爻「—」與斷爻「--」＋太極內核） */
function drawBaguaArray(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  rot: number,
  colors: { ink: string; primary: string; secondary?: string; core: string; accent?: string },
  alpha: number,
  tiltY = 0.66,
): void {
  if (alpha <= 0.01 || r <= 8) return
  const rad = safeR(r)
  const midR = safeR(rad * 0.64)
  const innerR = safeR(rad * 0.36)

  const traceOctagon = (radius: number) => {
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8
      const px = Math.cos(ang) * radius
      const py = Math.sin(ang) * radius
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
  }

  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, tiltY)
  ctx.rotate(rot)

  // 1. 陣盤微透光底盤
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.28)
  const floorGrad = ctx.createRadialGradient(0, 0, safeR(innerR * 0.4), 0, 0, rad)
  floorGrad.addColorStop(0, colors.core)
  floorGrad.addColorStop(0.55, colors.primary)
  floorGrad.addColorStop(1, colors.ink)
  ctx.fillStyle = floorGrad
  traceOctagon(rad)
  ctx.fill()

  // 2. 外／中／內三層八角陣框（深墨描底 → 飽滿金光 → 熾白高光）
  const ringRadii = [rad, safeR(rad * 0.92), midR]
  for (let k = 0; k < ringRadii.length; k++) {
    const rr = ringRadii[k]
    if (rr === undefined) continue
    const baseW = k === 0 ? Math.max(2.6, rad * 0.032) : Math.max(1.6, rad * 0.02)

    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = Math.min(1, alpha * 0.9)
    ctx.strokeStyle = colors.ink
    ctx.lineWidth = baseW * 1.9
    traceOctagon(rr)
    ctx.stroke()

    ctx.globalAlpha = Math.min(1, alpha * 0.98)
    ctx.strokeStyle = k === 1 ? (colors.accent ?? colors.primary) : colors.primary
    ctx.lineWidth = baseW
    traceOctagon(rr)
    ctx.stroke()

    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = Math.min(1, alpha * 0.72)
    ctx.strokeStyle = colors.core
    ctx.lineWidth = Math.max(1, baseW * 0.42)
    traceOctagon(rr)
    ctx.stroke()
  }

  // 3. 八卦隔牆輻射分隔線
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.72)
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = Math.max(1.8, rad * 0.018)
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 + Math.PI / 8
    ctx.beginPath()
    ctx.moveTo(Math.cos(ang) * midR, Math.sin(ang) * midR)
    ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad)
    ctx.stroke()
  }

  // 4. 八方位卦象（0..7 二進位三爻：1=陽實爻「—」，0=陰斷爻「--」）
  const barHalfLen = rad * 0.165
  const gapHalf = rad * 0.034
  const barThick = Math.max(2.2, rad * 0.032)

  for (let i = 0; i < 8; i++) {
    // 讓第 0 卦朝頂部對稱展開，依二進位 0..7 涵蓋全部八卦組合
    const sectorAng = (i * Math.PI) / 4
    ctx.save()
    ctx.rotate(sectorAng)

    for (let bit = 0; bit < 3; bit++) {
      const isSolid = ((i >> bit) & 1) === 1
      const yPos = -(midR + (rad * 0.9 - midR) * (0.24 + bit * 0.28))

      const strokeBar = () => {
        ctx.beginPath()
        if (isSolid) {
          ctx.moveTo(-barHalfLen, yPos)
          ctx.lineTo(barHalfLen, yPos)
        } else {
          ctx.moveTo(-barHalfLen, yPos)
          ctx.lineTo(-gapHalf, yPos)
          ctx.moveTo(gapHalf, yPos)
          ctx.lineTo(barHalfLen, yPos)
        }
        ctx.stroke()
      }

      ctx.lineCap = 'butt'
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = Math.min(1, alpha * 0.94)
      ctx.strokeStyle = colors.ink
      ctx.lineWidth = barThick * 1.75
      strokeBar()

      ctx.globalAlpha = Math.min(1, alpha)
      ctx.strokeStyle = colors.primary
      ctx.lineWidth = barThick
      strokeBar()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = Math.min(1, alpha * 0.85)
      ctx.strokeStyle = colors.core
      ctx.lineWidth = Math.max(1, barThick * 0.36)
      strokeBar()
    }

    ctx.restore()
  }

  ctx.restore()

  // 5. 陣心反向緩轉太極雙魚核心
  drawTaijiEmblem(ctx, cx, cy, safeR(innerR * 0.96), -rot * 1.35, colors, alpha * 0.96, tiltY)
}

/** 繪製高張力五行雷電折線（符籙鎮煞／八卦神雷柱） */
function drawJaggedBolt(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  seed: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  segments = 7,
): void {
  if (alpha <= 0.01) return
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy)
  if (len < 2) return
  const nx = -dy / len
  const ny = dx / len
  const pts: Pt[] = [{ x: x0, y: y0 }]
  const jitterAmp = Math.min(len * 0.16, Math.max(8, width * 3.8))

  for (let i = 1; i < segments; i++) {
    const u = i / segments
    const hash = Math.sin((seed + i * 19.7) * 91.3 + 47.1) * 43758.5453
    const n = (hash - Math.floor(hash) - 0.5) * 2
    const env = Math.sin(u * Math.PI)
    pts.push({
      x: x0 + dx * u + nx * n * jitterAmp * env,
      y: y0 + dy * u + ny * n * jitterAmp * env,
    })
  }
  pts.push({ x: x1, y: y1 })

  const trace = () => {
    const first = pts[0]
    if (!first) return
    ctx.beginPath()
    ctx.moveTo(first.x, first.y)
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i]
      if (p) ctx.lineTo(p.x, p.y)
    }
    ctx.stroke()
  }

  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.88)
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = width * 1.9
  trace()

  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = width
  trace()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.95)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.2, width * 0.42)
  trace()
  ctx.restore()
}

// ============================================================================
// 1. 初始化函式：初始化 burstFlags 與萬劍／天降劍雨彈道資料
// ============================================================================

export function initYanhuaWuxiaVfx(
  sp: MartialRenderHost,
  spec: SubclassVfxSpec,
  cw: number,
  ch: number,
  h: MartialRenderHelpers,
): void {
  sp.burstFlags = sp.burstFlags ?? {}
  if (!YANHUA_PRESETS.has(spec.preset)) return

  const safeW = Math.max(1, cw)
  const safeH = Math.max(1, ch)
  const fx = ((sp.ev?.fromX ?? 50) / 100) * safeW
  const fy = ((sp.ev?.fromY ?? 50) / 100) * safeH
  const rawTargets = sp.ev?.targets && sp.ev.targets.length > 0 ? sp.ev.targets : [{ x: sp.ev?.fromX ?? 50, y: sp.ev?.fromY ?? 50 }]
  const pxTargets: Pt[] = rawTargets.map((p) => ({
    x: (p.x / 100) * safeW,
    y: (p.y / 100) * safeH,
  }))
  const center = getCentroid(pxTargets, fx, fy)
  const baseUnit = Math.max(24, Math.min(safeW, safeH) * 0.055)

  // 太虛誅仙劍指：預先生成 14 柄由太虛劍門直墜劍線與目標群的飛劍群
  if (spec.preset === 'jianxiu_myriad_swords' && spec.variant === 'myriad_execution') {
    const count = Math.max(12, spec.count ?? (sp.ev?.crit ? 16 : 14))
    const gateX = fx * 0.35 + center.x * 0.65
    const gateY = Math.min(fy, center.y) - Math.max(baseUnit * 3.1, safeH * 0.24)
    for (let i = 0; i < count; i++) {
      const targetPt = pxTargets[i % pxTargets.length] ?? center
      const lineU = 0.25 + (i / Math.max(1, count - 1)) * 0.75
      const spreadX = (h.rand(sp.seed + i * 11.3) - 0.5) * baseUnit * 1.9
      const spreadY = (h.rand(sp.seed + i * 17.9) - 0.5) * baseUnit * 1.2
      const tx = i % 3 === 0 ? fx + (center.x - fx) * lineU + spreadX * 0.55 : targetPt.x + spreadX
      const ty = i % 3 === 0 ? fy + (center.y - fy) * lineU + spreadY * 0.55 : targetPt.y + spreadY
      const gateAng = h.rand(sp.seed + i * 23.1) * Math.PI * 2
      const gateR = (0.35 + h.rand(sp.seed + i * 29.7) * 1.25) * baseUnit
      const startT = 0.1 + (i / count) * 0.32 + h.rand(sp.seed + i * 7.3) * 0.04
      sp.meteors.push({
        sx: gateX + Math.cos(gateAng) * gateR,
        sy: gateY + Math.sin(gateAng) * gateR * 0.45,
        tx,
        ty,
        startT,
        hitT: startT + 0.18 + h.rand(sp.seed + i * 5.1) * 0.05,
        size: 36 + h.rand(sp.seed + i * 13.7) * 16,
        exploded: false,
      })
    }
  }

  // 八卦乾坤大陣：預先配置 3 道三才天柱（神雷／離火／寒冰）的落點分片
  if (spec.preset === 'fulu_bagua_five_elements' && spec.variant === 'bagua_formation') {
    for (let i = 0; i < 3; i++) {
      const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / 3
      const rOff = baseUnit * 1.28
      const tgt = pxTargets[i % pxTargets.length]
      const tx = pxTargets.length >= 3 && tgt ? tgt.x : center.x + Math.cos(ang) * rOff
      const ty = pxTargets.length >= 3 && tgt ? tgt.y : center.y + Math.sin(ang) * rOff * 0.65
      const startT = 0.34 + i * 0.06
      sp.meteors.push({
        sx: tx + (i - 1) * baseUnit * 0.35,
        sy: Math.min(ty - safeH * 0.48, -40),
        tx,
        ty,
        startT,
        hitT: startT + 0.12,
        size: 48,
        exploded: false,
      })
    }
  }
}

// ============================================================================
// 2. 主渲染分派器
// ============================================================================

export function renderYanhuaWuxiaVfx(rc: SubclassVfxRenderCtx): boolean {
  const { spec } = rc
  if (!YANHUA_PRESETS.has(spec.preset)) return false

  const palette: Palette = {
    ink: spec.ink || '#14110f',
    primary: spec.primary || '#d97706',
    secondary: spec.secondary || '#f59e0b',
    core: spec.core || '#fffbeb',
    accent: spec.accent || spec.secondary || '#ef4444',
  }

  switch (spec.preset) {
    case 'badao_overlord_cleave':
      renderBadaoOverlordCleave(rc, palette)
      return true
    case 'qimai_taiji_meridian':
      renderQimaiTaijiMeridian(rc, palette)
      return true
    case 'jianxiu_myriad_swords':
      renderJianxiuMyriadSwords(rc, palette)
      return true
    case 'fulu_bagua_five_elements':
      renderFuluBaguaFiveElements(rc, palette)
      return true
    default:
      return false
  }
}

// ============================================================================
// Preset 15: badao_overlord_cleave（武夫・霸刀流）
// ============================================================================

function renderBadaoOverlordCleave(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, crit, h } = rc
  const unitR = safeR(rc.unitR)
  const s = Number.isFinite(rc.s) && rc.s > 0.1 ? rc.s : 1
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const center = getCentroid(tgts, fromX, fromY)
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 15a. 橫練霸體訣 (iron_stance)：正統金鐘罩＋三層青銅金符環＋書法霸氣墨勁 ──
  if (variant === 'iron_stance') {
    const cx = fromX
    const cy = fromY
    const appear = h.easeOutCubic(h.clamp(t / 0.18, 0, 1))
    const fade = t < 0.78 ? 1 : h.clamp((1 - t) / 0.22, 0, 1)
    const env = appear * fade

    once('iron_stamp', t >= 0.04, () => {
      h.triggerShakeOnce(0.06, 0.55)
      h.burstParticles(cx, cy + unitR * 0.35, 18, t, {
        speedMin: 1.8 * s,
        speedMax: 4.8 * s,
        sizeMin: 3.5 * s,
        sizeMax: 7.5 * s,
        colors: [pal.ink, '#b45309', '#f59e0b', pal.core],
        lifeMin: 0.3,
        lifeMax: 0.62,
        shape: 'spark',
        gravity: -0.05,
        drag: 0.93,
      })
    })
    once('iron_chime', t >= 0.28, () => {
      h.burstParticles(cx, cy - unitR * 0.2, 14, t, {
        speedMin: 2.2 * s,
        speedMax: 5.5 * s,
        sizeMin: 3 * s,
        sizeMax: 6.5 * s,
        colors: ['#fbbf24', '#fde68a', pal.primary, pal.core],
        lifeMin: 0.28,
        lifeMax: 0.52,
        shape: 'diamond',
        gravity: -0.04,
        drag: 0.92,
      })
    })

    // 底部鎮地青銅金鐘音紋
    const chimeP = h.clamp((t - 0.16) / 0.58, 0, 1)
    if (chimeP > 0 && chimeP < 1) {
      h.drawShockRing(
        ctx,
        cx,
        cy + unitR * 0.42,
        safeR(unitR * (0.75 + h.easeOutCubic(chimeP) * 1.65)),
        Math.max(1.2, 5.5 * s * (1 - chimeP)),
        '#f59e0b',
        (1 - chimeP) * 0.9,
        0.46,
      )
    }

    // 三層同心青銅金符環（下盤、鐘腰、鐘頂）
    const ringLayers = [
      { yOff: unitR * 0.42, r: unitR * 1.38, rot: t * 2.2, tilt: 0.44, sides: 8 },
      { yOff: -unitR * 0.06, r: unitR * 1.18, rot: -t * 2.8, tilt: 0.4, sides: 6 },
      { yOff: -unitR * 0.62, r: unitR * 0.78, rot: t * 3.4, tilt: 0.36, sides: 6 },
    ]
    for (const rl of ringLayers) {
      drawRunicRing(
        ctx,
        cx,
        cy + rl.yOff,
        safeR(rl.r * appear),
        rl.rot,
        rl.sides,
        { ink: pal.ink, primary: '#d97706', core: '#fef3c7' },
        env * 0.9,
        rl.tilt,
        2.4 * s,
      )
    }

    // 正統金鐘罩拱形鐘身剪影（鐘紐、鐘肩、鐘腹弦紋、微張鐘口）
    const bellW = unitR * 1.24 * (0.7 + 0.3 * appear)
    const bellTopY = cy - unitR * 1.32 * appear
    const bellBotY = cy + unitR * 0.54
    const pulse = 1 + Math.sin(t * Math.PI * 6) * 0.025

    const traceBellPath = (scaleX: number) => {
      const bw = bellW * scaleX
      ctx.beginPath()
      ctx.moveTo(cx - bw * 1.06, bellBotY)
      ctx.bezierCurveTo(
        cx - bw * 0.92,
        cy + unitR * 0.08,
        cx - bw * 0.86,
        cy - unitR * 0.82,
        cx - bw * 0.38,
        bellTopY + unitR * 0.16,
      )
      ctx.quadraticCurveTo(cx, bellTopY - unitR * 0.12, cx + bw * 0.38, bellTopY + unitR * 0.16)
      ctx.bezierCurveTo(
        cx + bw * 0.86,
        cy - unitR * 0.82,
        cx + bw * 0.92,
        cy + unitR * 0.08,
        cx + bw * 1.06,
        bellBotY,
      )
      ctx.ellipse(cx, bellBotY, safeR(bw * 1.06), safeR(unitR * 0.34), 0, 0, Math.PI, false)
      ctx.closePath()
    }

    ctx.save()
    // 鐘內金銅琉璃氣幕填充
    const bellGrad = ctx.createLinearGradient(cx - bellW, bellTopY, cx + bellW, bellBotY)
    bellGrad.addColorStop(0, 'rgba(254, 243, 199, 0.52)')
    bellGrad.addColorStop(0.32, 'rgba(245, 158, 11, 0.34)')
    bellGrad.addColorStop(0.75, 'rgba(180, 83, 9, 0.42)')
    bellGrad.addColorStop(1, 'rgba(120, 53, 15, 0.5)')
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = env * 0.92
    ctx.fillStyle = bellGrad
    traceBellPath(pulse)
    ctx.fill()

    // 深墨重器外輪廓
    ctx.strokeStyle = pal.ink
    ctx.lineWidth = 6.2 * s
    ctx.lineJoin = 'round'
    traceBellPath(pulse)
    ctx.stroke()

    // 青銅赤金主體鐘廓
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 3.2 * s
    traceBellPath(pulse)
    ctx.stroke()

    // 鐘頂龍鈕拱環
    const crownR = safeR(unitR * 0.22 * appear)
    ctx.strokeStyle = pal.ink
    ctx.lineWidth = 5 * s
    ctx.beginPath()
    ctx.arc(cx, bellTopY - unitR * 0.06, crownR, Math.PI, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 2.4 * s
    ctx.beginPath()
    ctx.arc(cx, bellTopY - unitR * 0.06, crownR, Math.PI, Math.PI * 2)
    ctx.stroke()

    // 鐘身三道水平凸弦紋與中央豎脊光帶
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = env * 0.82
    ctx.strokeStyle = '#fef3c7'
    ctx.lineWidth = 1.8 * s
    for (let b = 0; b < 3; b++) {
      const frac = 0.28 + b * 0.26
      const ry = bellTopY + (bellBotY - bellTopY) * frac
      const rx = safeR(bellW * (0.64 + frac * 0.34) * pulse)
      ctx.beginPath()
      ctx.ellipse(cx, ry, rx, safeR(unitR * 0.14), 0, 0.12 * Math.PI, 0.88 * Math.PI)
      ctx.stroke()
    }
    // 鐘壁熾白反光高光
    ctx.lineWidth = 2.6 * s
    ctx.beginPath()
    ctx.moveTo(cx - bellW * 0.52, bellTopY + unitR * 0.28)
    ctx.quadraticCurveTo(cx - bellW * 0.66, cy - unitR * 0.15, cx - bellW * 0.72, bellBotY - unitR * 0.12)
    ctx.stroke()
    ctx.restore()

    // 升騰濃墨書法霸氣筆觸（6 道環繞鐘身飛揚）
    for (let i = 0; i < 6; i++) {
      const phase = (t * 1.45 + i / 6) % 1
      const strokeA = Math.sin(phase * Math.PI) * env * 0.92
      if (strokeA <= 0.02) continue
      const ang = (i * Math.PI) / 3 + t * 1.2
      const rx = Math.cos(ang) * unitR * 1.32
      const baseY = cy + unitR * 0.52 - phase * unitR * 1.55
      const sway = Math.sin(phase * Math.PI * 2 + i) * unitR * 0.24
      drawCalligraphyStroke(
        ctx,
        cx + rx,
        baseY + unitR * 0.35,
        cx + rx + sway,
        baseY,
        cx + rx * 0.78 - sway * 0.4,
        baseY - unitR * 0.55,
        (4.6 - phase * 1.6) * s,
        pal.ink,
        '#fde68a',
        strokeA,
      )
    }
    return
  }

  // ── 15c. 霸王八荒斬 (eight_slashes, grand)：八方羅盤水墨金刀風暴＋墨龍環＋中央碎地大爆 ──
  if (variant === 'eight_slashes') {
    const distToTgt = Math.hypot(center.x - fromX, center.y - fromY)
    const arenaX = distToTgt > unitR * 2.1 ? center.x : (fromX + center.x) * 0.5
    const arenaY = distToTgt > unitR * 2.1 ? center.y : (fromY + center.y) * 0.5
    const stormR = Math.max(unitR * 2.35, Math.min(unitR * 3.4, distToTgt * 0.6 + unitR * 1.9))

    // 開場：施法者瞬切入陣的水墨拖刀痕
    if (distToTgt > unitR * 1.2 && t < 0.32) {
      const dashA = h.clamp(1 - t / 0.32, 0, 1)
      drawBeamLine(
        ctx,
        fromX,
        fromY,
        arenaX,
        arenaY,
        8 * s * dashA,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        dashA * 0.9,
      )
    }

    // 八方羅盤預兆陣環
    const compassA = t < 0.14 ? t / 0.14 : t < 0.72 ? 0.92 : h.clamp((1 - t) / 0.28, 0, 1) * 0.92
    drawRunicRing(
      ctx,
      arenaX,
      arenaY,
      safeR(stormR * (0.75 + 0.25 * h.easeOutCubic(h.clamp(t / 0.25, 0, 1)))),
      t * 1.65,
      8,
      { ink: pal.ink, primary: pal.secondary, core: pal.core },
      compassA * 0.85,
      0.66,
      2.6 * s,
    )

    // 8 方位赤金水墨狂刀依序疾斬（t = 0.08..0.68 錯落爆發）
    for (let i = 0; i < 8; i++) {
      const startT = 0.08 + i * 0.072
      const dur = 0.24
      const p = h.clamp((t - startT) / dur, 0, 1)
      const dirAng = (i * Math.PI) / 4 - Math.PI * 0.5

      once(`eight_slash_${i}`, t >= startT + 0.02, () => {
        if (i % 2 === 0) {
          h.emitShake(Math.max(3, spec.shakePx * 0.35))
        }
        const bx = arenaX + Math.cos(dirAng) * stormR * 0.55
        const by = arenaY + Math.sin(dirAng) * stormR * 0.55 * 0.74
        h.burstParticles(bx, by, 9, t, {
          speedMin: 2.5 * s,
          speedMax: 7.2 * s,
          sizeMin: 3.2 * s,
          sizeMax: 6.8 * s,
          colors: [pal.ink, pal.primary, pal.secondary, pal.core],
          lifeMin: 0.2,
          lifeMax: 0.42,
          shape: 'spark',
          dirAngle: dirAng,
          spread: 0.85,
          drag: 0.91,
        })
      })

      if (p <= 0 || p >= 1) continue
      const slashAlpha = Math.sin(p * Math.PI)
      const sweepEase = h.easeOutCubic(p)
      const span = 1.28
      const arcStart = dirAng - span * 0.55 + sweepEase * 0.35
      const arcEnd = arcStart + span * (0.45 + sweepEase * 0.55)
      const arcR = stormR * (0.48 + (i % 2) * 0.22 + sweepEase * 0.34)

      drawInkSaberCrescent(
        ctx,
        arenaX,
        arenaY,
        safeR(arcR),
        arcStart,
        arcEnd,
        (20 + (i % 2) * 5) * s,
        pal,
        slashAlpha * 0.98,
        0.74,
      )

      // 對應八荒方位的破空直線刀芒
      const rayLen = stormR * (0.55 + sweepEase * 0.62)
      const rx1 = arenaX + Math.cos(dirAng) * rayLen
      const ry1 = arenaY + Math.sin(dirAng) * rayLen * 0.74
      drawBeamLine(
        ctx,
        arenaX - Math.cos(dirAng) * unitR * 0.3,
        arenaY - Math.sin(dirAng) * unitR * 0.3 * 0.74,
        rx1,
        ry1,
        5.2 * s * slashAlpha,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        slashAlpha * 0.95,
      )
      drawStarFlare(
        ctx,
        rx1,
        ry1,
        safeR(unitR * 0.45 * slashAlpha),
        safeR(unitR * 0.11 * slashAlpha),
        4,
        dirAng,
        { ink: pal.ink, primary: pal.secondary, core: pal.core },
        slashAlpha * 0.9,
      )
    }

    // 盤旋水墨霸龍環（雙重濃墨狂草筆勢繞陣呼嘯）
    if (t >= 0.2 && t <= 0.9) {
      const dragonP = h.clamp((t - 0.2) / 0.7, 0, 1)
      const dragonA = Math.sin(dragonP * Math.PI) * 0.95
      const rotBase = t * 5.2
      drawTripleArc(
        ctx,
        arenaX,
        arenaY,
        safeR(stormR * (0.72 + dragonP * 0.32)),
        rotBase,
        rotBase + Math.PI * 1.45,
        11 * s,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        dragonA,
        0.68,
      )
      drawTripleArc(
        ctx,
        arenaX,
        arenaY,
        safeR(stormR * (0.52 + dragonP * 0.28)),
        -rotBase * 1.15 + Math.PI,
        -rotBase * 1.15 + Math.PI * 2.25,
        8.5 * s,
        { ink: pal.ink, primary: pal.secondary, core: pal.core },
        dragonA * 0.92,
        0.68,
      )
      // 飛白墨點龍鱗軌跡
      for (let d = 0; d < 6; d++) {
        const a0 = rotBase + (d * Math.PI) / 3
        const a1 = a0 + 0.55
        const rr = stormR * (0.8 + (d % 2) * 0.14)
        drawCalligraphyStroke(
          ctx,
          arenaX + Math.cos(a0) * rr,
          arenaY + Math.sin(a0) * rr * 0.68,
          arenaX + Math.cos((a0 + a1) * 0.5) * rr * 1.15,
          arenaY + Math.sin((a0 + a1) * 0.5) * rr * 1.15 * 0.68,
          arenaX + Math.cos(a1) * rr * 0.94,
          arenaY + Math.sin(a1) * rr * 0.94 * 0.68,
          6.2 * s,
          pal.ink,
          pal.secondary,
          dragonA * 0.85,
        )
      }
    }

    // 終結：中央碎地大爆裂（t = 0.62..0.98）
    if (t >= 0.6) {
      const finP = h.clamp((t - 0.6) / 0.38, 0, 1)
      const finFade = 1 - finP
      once('eight_finale', t >= 0.62, () => {
        h.triggerShakeOnce(0.62, crit ? 1.65 : 1.35)
        h.emitShake(Math.max(8, spec.shakePx * (crit ? 1.55 : 1.25)))
        h.burstParticles(arenaX, arenaY, crit ? 42 : 32, t, {
          speedMin: 3.2 * s,
          speedMax: 10.5 * s,
          sizeMin: 4.5 * s,
          sizeMax: 10.5 * s,
          colors: [pal.ink, pal.primary, pal.secondary, '#fde047', pal.core],
          lifeMin: 0.26,
          lifeMax: 0.55,
          shape: 'diamond',
          gravity: 0.08,
          drag: 0.92,
        })
        h.burstParticles(arenaX, arenaY, 18, t, {
          speedMin: 2.0 * s,
          speedMax: 6.5 * s,
          sizeMin: 7 * s,
          sizeMax: 14 * s,
          colors: [pal.ink, 'rgba(20,17,15,0.88)', pal.primary],
          lifeMin: 0.25,
          lifeMax: 0.48,
          shape: 'smoke',
          drag: 0.9,
        })
      })

      drawGroundFissures(
        ctx,
        arenaX,
        arenaY,
        safeR(stormR * (0.45 + h.easeOutCubic(Math.min(1, finP * 1.8)) * 0.78)),
        12,
        sp.seed + 88,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        Math.min(1, finFade * 1.35),
        0.64,
      )

      for (let k = 0; k < 3; k++) {
        const rp = h.clamp((finP - k * 0.08) / 0.75, 0, 1)
        if (rp <= 0 || rp >= 1) continue
        h.drawShockRing(
          ctx,
          arenaX,
          arenaY,
          safeR(stormR * (0.28 + h.easeOutCubic(rp) * 1.05)),
          Math.max(1.5, (8.5 - k * 1.8) * s * (1 - rp)),
          k === 0 ? pal.core : k === 1 ? pal.secondary : pal.primary,
          (1 - rp) * 0.96,
          0.66,
        )
      }

      if (finP < 0.55) {
        const flashA = Math.sin((finP / 0.55) * Math.PI)
        drawStarFlare(
          ctx,
          arenaX,
          arenaY,
          safeR(unitR * (1.8 + finP * 1.6)),
          safeR(unitR * 0.34),
          8,
          finP * 1.2,
          { ink: pal.ink, primary: pal.secondary, core: pal.core },
          flashA,
        )
      }
    }
    return
  }

  // ── 15b. 霸刀斷嶽 (cleave_mountain / default)：巨型水墨熔紅新月重刀波＋墨滴飛濺＋斷嶽地裂 ──
  const aimAng = safeAngle(center.x - fromX, center.y - fromY, 0)
  const reach = Math.max(unitR * 2.5, Math.hypot(center.x - fromX, center.y - fromY) + unitR * 0.85)

  // 0.00..0.18：蓄力拔刀重勢
  if (t < 0.22) {
    const chargeP = h.clamp(t / 0.18, 0, 1)
    const chargeA = Math.sin(chargeP * Math.PI)
    const backX = fromX - Math.cos(aimAng) * unitR * 0.45
    const backY = fromY - Math.sin(aimAng) * unitR * 0.45
    h.drawGlowOrb(ctx, backX, backY, safeR(unitR * (0.45 + chargeP * 0.4)), pal.core, pal.primary, pal.ink, chargeA * 0.88)
    drawStarFlare(
      ctx,
      backX,
      backY,
      safeR(unitR * 0.85 * chargeA),
      safeR(unitR * 0.16 * chargeA),
      4,
      aimAng + Math.PI * 0.25,
      { ink: pal.ink, primary: pal.primary, core: pal.core },
      chargeA,
    )
  }

  // 0.14..0.72：橫掃千鈞的水墨熾紅重刀新月波
  if (t >= 0.12 && t <= 0.78) {
    const waveP = h.clamp((t - 0.12) / 0.56, 0, 1)
    const waveEase = h.easeOutCubic(waveP)
    const waveA = waveP < 0.18 ? waveP / 0.18 : h.clamp((1 - waveP) / 0.82, 0, 1)
    const curR = safeR(unitR * 0.72 + waveEase * (reach - unitR * 0.45))
    const halfCone = 0.92 + waveEase * 0.24

    // 主重刀波
    drawInkSaberCrescent(
      ctx,
      fromX,
      fromY,
      curR,
      aimAng - halfCone,
      aimAng + halfCone,
      (30 - waveP * 10) * s,
      pal,
      waveA,
      0.86,
    )
    // 次級追蹤熾紅刀氣尾浪
    if (waveP > 0.08) {
      drawInkSaberCrescent(
        ctx,
        fromX,
        fromY,
        safeR(curR * 0.76),
        aimAng - halfCone * 0.85,
        aimAng + halfCone * 0.85,
        15 * s,
        { ...pal, primary: pal.secondary },
        waveA * 0.75,
        0.86,
      )
    }

    // 飛濺濃墨與熔紅水墨滴（16 枚沿刀弧甩飛）
    ctx.save()
    for (let i = 0; i < 16; i++) {
      const u = i / 15
      const ang = aimAng - halfCone * 1.05 + u * halfCone * 2.1
      const jitterR = (0.72 + h.rand(sp.seed + i * 9.7) * 0.55) * curR
      const dropX = fromX + Math.cos(ang) * jitterR
      const dropY = fromY + Math.sin(ang) * jitterR * 0.86
      const dropLen = (6 + h.rand(sp.seed + i * 13.1) * 11) * s
      const dropW = (2.6 + h.rand(sp.seed + i * 17.3) * 3.8) * s
      ctx.save()
      ctx.translate(dropX, dropY)
      ctx.rotate(ang + Math.PI * 0.5)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = waveA * 0.92
      ctx.fillStyle = i % 3 === 0 ? pal.primary : pal.ink
      ctx.beginPath()
      ctx.ellipse(0, 0, safeR(dropLen), safeR(dropW), 0, 0, Math.PI * 2)
      ctx.fill()
      if (i % 3 === 0) {
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = waveA * 0.78
        ctx.fillStyle = pal.core
        ctx.beginPath()
        ctx.ellipse(0, 0, safeR(dropLen * 0.45), safeR(dropW * 0.42), 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
    ctx.restore()
  }

  // 0.22..0.96：斷嶽熔岩地裂與目標爆發
  once('cleave_hit', t >= 0.22, () => {
    h.triggerShakeOnce(0.22, crit ? 1.5 : 1.18)
    for (const tgt of tgts) {
      h.burstParticles(tgt.x, tgt.y, crit ? 24 : 16, t, {
        speedMin: 2.6 * s,
        speedMax: 8.6 * s,
        sizeMin: 4 * s,
        sizeMax: 9.5 * s,
        colors: [pal.ink, pal.primary, pal.secondary, pal.core],
        lifeMin: 0.24,
        lifeMax: 0.5,
        shape: 'diamond',
        dirAngle: aimAng,
        spread: 1.4,
        gravity: 0.1,
        drag: 0.92,
      })
      h.burstParticles(tgt.x, tgt.y, 10, t, {
        speedMin: 1.6 * s,
        speedMax: 4.8 * s,
        sizeMin: 6.5 * s,
        sizeMax: 13 * s,
        colors: [pal.ink, 'rgba(28,22,19,0.85)'],
        lifeMin: 0.26,
        lifeMax: 0.52,
        shape: 'smoke',
        drag: 0.9,
      })
    }
  })

  if (t >= 0.2) {
    const fisP = h.clamp((t - 0.2) / 0.78, 0, 1)
    const fisGrow = h.easeOutCubic(Math.min(1, fisP * 2.4))
    const fisA = fisP < 0.2 ? fisP / 0.2 : h.clamp((1 - fisP) / 0.8, 0, 1)

    // 貫穿施法者到目標的斷嶽主峽谷裂線
    const canyonX1 = fromX + Math.cos(aimAng) * reach * fisGrow
    const canyonY1 = fromY + Math.sin(aimAng) * reach * fisGrow
    drawJaggedBolt(
      ctx,
      fromX + Math.cos(aimAng) * unitR * 0.4,
      fromY + Math.sin(aimAng) * unitR * 0.4,
      canyonX1,
      canyonY1,
      5.5 * s,
      sp.seed + 15,
      { ink: pal.ink, primary: pal.primary, core: pal.core },
      fisA * 0.92,
      8,
    )

    // 每個目標腳下的熔岩深裂紋
    for (let i = 0; i < tgts.length; i++) {
      const tgt = tgts[i]
      if (!tgt) continue
      drawGroundFissures(
        ctx,
        tgt.x,
        tgt.y + unitR * 0.15,
        safeR(unitR * (0.75 + fisGrow * 1.15)),
        8,
        sp.seed + i * 29,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        fisA * 0.95,
        0.62,
      )
      if (fisP < 0.42) {
        const ringP = fisP / 0.42
        h.drawShockRing(
          ctx,
          tgt.x,
          tgt.y,
          safeR(unitR * (0.4 + h.easeOutCubic(ringP) * 1.45)),
          Math.max(1.2, 5.2 * s * (1 - ringP)),
          pal.secondary,
          (1 - ringP) * 0.92,
          0.66,
        )
      }
    }
  }
}

// ============================================================================
// Preset 16: qimai_taiji_meridian（武夫・氣脈流）
// ============================================================================

function renderQimaiTaijiMeridian(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, crit, h } = rc
  const unitR = safeR(rc.unitR)
  const s = Number.isFinite(rc.s) && rc.s > 0.1 ? rc.s : 1
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const center = getCentroid(tgts, fromX, fromY)
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 16b. 四兩撥千斤 (taiji_redirect)：正統旋轉太極雙魚圖＋雙流絲綢氣勁旋繞 ──
  if (variant === 'taiji_redirect') {
    const cx = fromX
    const cy = fromY
    const appear = h.easeOutCubic(h.clamp(t / 0.22, 0, 1))
    const fade = t < 0.78 ? 1 : h.clamp((1 - t) / 0.22, 0, 1)
    const env = appear * fade

    once('taiji_flow', t >= 0.05, () => {
      h.triggerShakeOnce(0.08, 0.5)
      h.burstParticles(cx, cy, 16, t, {
        speedMin: 1.4 * s,
        speedMax: 4.2 * s,
        sizeMin: 3.2 * s,
        sizeMax: 6.8 * s,
        colors: [pal.ink, pal.primary, pal.secondary, pal.core],
        lifeMin: 0.34,
        lifeMax: 0.68,
        shape: 'circle',
        drag: 0.94,
      })
    })
    once('taiji_turn', t >= 0.44, () => {
      h.burstParticles(cx, cy, 14, t, {
        speedMin: 2.0 * s,
        speedMax: 5.2 * s,
        sizeMin: 3 * s,
        sizeMax: 6 * s,
        colors: [pal.core, pal.primary, '#a7f3d0'],
        lifeMin: 0.26,
        lifeMax: 0.5,
        shape: 'spark',
        drag: 0.93,
      })
    })

    const taijiR = safeR(unitR * 1.24 * (0.45 + 0.55 * appear))
    const rot = t * Math.PI * 2.5

    // 外圍流轉太極氣盤外環
    drawRunicRing(
      ctx,
      cx,
      cy,
      safeR(taijiR * 1.26),
      -rot * 0.55,
      8,
      { ink: pal.ink, primary: pal.primary, core: pal.core },
      env * 0.78,
      0.76,
      2.1 * s,
    )

    // 正統太極雙魚徽記
    drawTaijiEmblem(
      ctx,
      cx,
      cy,
      taijiR,
      rot,
      { ink: pal.ink, primary: pal.primary, secondary: pal.secondary, core: pal.core },
      env * 0.96,
      0.76,
    )

    // 雙流綢帶氣勁（一玉白、一玄墨金，螺旋纏繞施法者呈現借力化勁之美）
    for (let strand = 0; strand < 2; strand++) {
      const baseAng = rot * 1.4 + strand * Math.PI
      const pts: Pt[] = []
      const segs = 26
      for (let i = 0; i <= segs; i++) {
        const u = i / segs
        const ang = baseAng - u * Math.PI * 1.65
        const rWave = taijiR * (1.12 + Math.sin(u * Math.PI * 2 + t * 6) * 0.22 + u * 0.36)
        pts.push({
          x: cx + Math.cos(ang) * rWave,
          y: cy + Math.sin(ang) * rWave * 0.74 - Math.sin(u * Math.PI) * unitR * 0.28,
        })
      }
      const p0 = pts[0]
      if (!p0) continue
      const traceSilk = () => {
        ctx.beginPath()
        ctx.moveTo(p0.x, p0.y)
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i]
          if (p) ctx.lineTo(p.x, p.y)
        }
        ctx.stroke()
      }

      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = env * 0.88
      ctx.strokeStyle = pal.ink
      ctx.lineWidth = 8.5 * s
      traceSilk()

      ctx.globalAlpha = env * 0.96
      ctx.strokeStyle = strand === 0 ? pal.primary : pal.secondary
      ctx.lineWidth = 4.6 * s
      traceSilk()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = env * 0.85
      ctx.strokeStyle = strand === 0 ? pal.core : pal.primary
      ctx.lineWidth = 2.0 * s
      traceSilk()
      ctx.restore()

      // 綢帶前端靈光星點
      drawStarFlare(
        ctx,
        p0.x,
        p0.y,
        safeR(unitR * 0.34 * env),
        safeR(unitR * 0.1 * env),
        4,
        rot,
        { ink: pal.ink, primary: strand === 0 ? pal.primary : pal.secondary, core: pal.core },
        env * 0.92,
      )
    }

    // 若有明確外目標，追加一道「借力撥轉」偏折氣弧指向目標
    if (Math.hypot(center.x - cx, center.y - cy) > unitR * 0.7 && t >= 0.3 && t <= 0.85) {
      const defP = h.clamp((t - 0.3) / 0.55, 0, 1)
      const defAng = safeAngle(center.x - cx, center.y - cy, 0)
      drawTripleArc(
        ctx,
        cx,
        cy,
        safeR(unitR * (1.2 + h.easeOutCubic(defP) * 1.45)),
        defAng - 0.75,
        defAng + 0.75,
        7.5 * s * (1 - defP * 0.4),
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        Math.sin(defP * Math.PI) * 0.92,
        0.78,
      )
    }
    return
  }

  // ── 16c. 九脈歸宗震空掌 (nine_meridians, grand)：九脈星圖旋聚＋震空玉金巨掌印＋三層破空震盪環 ──
  if (variant === 'nine_meridians') {
    const aimAng = safeAngle(center.x - fromX, center.y - fromY, 0)
    const impactX = center.x
    const impactY = center.y

    // 0.00..0.42：九脈星宿節點繞施法者點亮並沿螺旋氣脈歸宗匯聚至掌心落點
    if (t <= 0.44) {
      const convP = h.clamp(t / 0.38, 0, 1)
      const convEase = h.easeInQuad(convP)
      const nodePositions: Pt[] = []

      for (let i = 0; i < 9; i++) {
        const spiralAng = (i * Math.PI * 2) / 9 + convP * Math.PI * 2.4
        const orbitR = unitR * (1.65 - convEase * 1.35) * (0.75 + (i % 3) * 0.18)
        const baseX = fromX + (impactX - fromX) * convEase
        const baseY = fromY + (impactY - fromY) * convEase
        const nx = baseX + Math.cos(spiralAng) * orbitR
        const ny = baseY + Math.sin(spiralAng) * orbitR * 0.74
        nodePositions.push({ x: nx, y: ny })

        // 彗尾氣脈絲
        const prevAng = spiralAng - 0.55
        const prevR = orbitR * 1.16
        drawBeamLine(
          ctx,
          baseX + Math.cos(prevAng) * prevR,
          baseY + Math.sin(prevAng) * prevR * 0.74,
          nx,
          ny,
          3.4 * s,
          { ink: pal.ink, primary: i % 2 === 0 ? pal.primary : pal.secondary, core: pal.core },
          Math.min(1, t * 4.5) * (1 - convP * 0.25),
        )
      }

      // 連線九脈星宿網
      for (let i = 0; i < nodePositions.length; i++) {
        const a = nodePositions[i]
        const b = nodePositions[(i + 1) % nodePositions.length]
        if (!a || !b) continue
        drawBeamLine(
          ctx,
          a.x,
          a.y,
          b.x,
          b.y,
          1.8 * s,
          { ink: pal.ink, primary: pal.secondary, core: pal.core },
          0.65 * (1 - convP * 0.3),
        )
      }
      for (let i = 0; i < nodePositions.length; i++) {
        const p = nodePositions[i]
        if (!p) continue
        h.drawGlowOrb(ctx, p.x, p.y, safeR((7.5 + (i % 3) * 2) * s), pal.core, pal.primary, pal.ink, 0.95)
      }
    }

    // 0.34..0.98：震空巨掌印爆發＋三層破空氣浪衝擊環
    once('nine_palm_hit', t >= 0.36, () => {
      h.triggerShakeOnce(0.36, crit ? 1.55 : 1.28)
      h.emitShake(Math.max(7, spec.shakePx * (crit ? 1.45 : 1.18)))
      for (const tgt of tgts) {
        h.burstParticles(tgt.x, tgt.y, crit ? 28 : 20, t, {
          speedMin: 3.0 * s,
          speedMax: 9.8 * s,
          sizeMin: 3.8 * s,
          sizeMax: 8.8 * s,
          colors: [pal.ink, pal.primary, pal.secondary, '#a7f3d0', pal.core],
          lifeMin: 0.28,
          lifeMax: 0.58,
          shape: 'spark',
          drag: 0.92,
        })
      }
    })

    if (t >= 0.34) {
      const impP = h.clamp((t - 0.34) / 0.64, 0, 1)
      const palmGrow = h.easeOutCubic(Math.min(1, impP * 2.6))
      const palmFade = impP < 0.16 ? impP / 0.16 : h.clamp((1 - impP) / 0.84, 0, 1)

      // 震地裂紋
      drawGroundFissures(
        ctx,
        impactX,
        impactY,
        safeR(unitR * (0.9 + palmGrow * 1.55)),
        9,
        sp.seed + 99,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        palmFade * 0.88,
        0.64,
      )

      // 巨型玉金氣勁掌印（掌心勞宮漩渦＋五指放射勁芒）
      const palmR = safeR(unitR * (0.72 + palmGrow * 0.92))
      ctx.save()
      ctx.translate(impactX, impactY)
      ctx.rotate(aimAng + Math.PI * 0.5)

      const tracePalmShape = (scale: number) => {
        const pr = palmR * scale
        // 掌心主圓
        ctx.beginPath()
        ctx.ellipse(0, pr * 0.16, safeR(pr * 0.54), safeR(pr * 0.5), 0, 0, Math.PI * 2)
        // 五指（拇指至小指弧形展開）
        const fingers = [
          { x: -pr * 0.64, y: pr * 0.08, ang: -0.95, len: pr * 0.44, w: pr * 0.15 },
          { x: -pr * 0.36, y: -pr * 0.52, ang: -0.26, len: pr * 0.62, w: pr * 0.135 },
          { x: -pr * 0.04, y: -pr * 0.64, ang: -0.02, len: pr * 0.72, w: pr * 0.14 },
          { x: pr * 0.28, y: -pr * 0.54, ang: 0.22, len: pr * 0.64, w: pr * 0.135 },
          { x: pr * 0.54, y: -pr * 0.34, ang: 0.48, len: pr * 0.5, w: pr * 0.12 },
        ]
        for (const f of fingers) {
          ctx.save()
          ctx.translate(f.x, f.y)
          ctx.rotate(f.ang)
          ctx.moveTo(f.w, 0)
          ctx.ellipse(0, 0, safeR(f.w), safeR(f.len * 0.5), 0, 0, Math.PI * 2)
          ctx.restore()
        }
      }

      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = palmFade * 0.88
      ctx.fillStyle = pal.ink
      ctx.strokeStyle = pal.ink
      ctx.lineWidth = 6 * s
      tracePalmShape(1.06)
      ctx.fill()
      ctx.stroke()

      const palmGrad = ctx.createRadialGradient(0, 0, safeR(palmR * 0.08), 0, 0, safeR(palmR * 1.1))
      palmGrad.addColorStop(0, pal.core)
      palmGrad.addColorStop(0.5, pal.primary)
      palmGrad.addColorStop(1, pal.secondary)
      ctx.globalAlpha = palmFade * 0.9
      ctx.fillStyle = palmGrad
      tracePalmShape(0.96)
      ctx.fill()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = palmFade * 0.92
      ctx.strokeStyle = pal.core
      ctx.lineWidth = 2.6 * s
      tracePalmShape(0.98)
      ctx.stroke()
      ctx.restore()

      // 掌心太極勞宮印核
      drawTaijiEmblem(
        ctx,
        impactX,
        impactY,
        safeR(palmR * 0.42),
        impP * Math.PI * 3,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        palmFade * 0.95,
        0.82,
      )

      // 三層破空震盪衝擊環
      for (let k = 0; k < 3; k++) {
        const rp = h.clamp((impP - k * 0.1) / 0.72, 0, 1)
        if (rp <= 0 || rp >= 1) continue
        const rr = safeR(unitR * (0.45 + h.easeOutCubic(rp) * (2.65 - k * 0.25)))
        drawTripleArc(
          ctx,
          impactX,
          impactY,
          rr,
          0,
          Math.PI * 2,
          (7.8 - k * 1.5) * s * (1 - rp * 0.6),
          { ink: pal.ink, primary: k === 1 ? pal.secondary : pal.primary, core: pal.core },
          (1 - rp) * 0.94,
          0.66,
        )
      }
    }
    return
  }

  // ── 16a. 一指點脈 (acupoint_finger / default)：凝練玉金氣針疾點＋七星經脈穴位依序封鎖 ──
  // 0.00..0.16：指尖凝氣
  if (t < 0.2) {
    const p = h.clamp(t / 0.16, 0, 1)
    h.drawGlowOrb(ctx, fromX, fromY, safeR(unitR * 0.45 * Math.sin(p * Math.PI)), pal.core, pal.primary, pal.ink, 0.92)
  }

  // 0.08..0.44：玉金氣勁點脈指光直貫目標
  if (t >= 0.08 && t <= 0.46) {
    const beamP = h.clamp((t - 0.08) / 0.36, 0, 1)
    const reachU = h.easeOutCubic(Math.min(1, beamP * 3.2))
    const beamA = beamP < 0.2 ? beamP / 0.2 : h.clamp((1 - beamP) / 0.8, 0, 1)

    for (const tgt of tgts) {
      const tipX = fromX + (tgt.x - fromX) * reachU
      const tipY = fromY + (tgt.y - fromY) * reachU
      drawBeamLine(
        ctx,
        fromX,
        fromY,
        tipX,
        tipY,
        6.2 * s * beamA,
        { ink: pal.ink, primary: pal.primary, core: pal.core },
        beamA,
      )
      // 繞針螺旋玉氣細絲
      const dx = tipX - fromX
      const dy = tipY - fromY
      const d = Math.hypot(dx, dy)
      if (d > 8) {
        const nx = -dy / d
        const ny = dx / d
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = beamA * 0.85
        ctx.strokeStyle = pal.secondary
        ctx.lineWidth = 2 * s
        ctx.beginPath()
        for (let k = 0; k <= 18; k++) {
          const u = k / 18
          const wave = Math.sin(u * Math.PI * 4 - t * 18) * unitR * 0.16 * Math.sin(u * Math.PI)
          const px = fromX + dx * u + nx * wave
          const py = fromY + dy * u + ny * wave
          if (k === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.stroke()
        ctx.restore()
      }

      drawStarFlare(
        ctx,
        tipX,
        tipY,
        safeR(unitR * 0.62 * beamA),
        safeR(unitR * 0.14 * beamA),
        4,
        safeAngle(tgt.x - fromX, tgt.y - fromY, 0),
        { ink: pal.ink, primary: pal.secondary, core: pal.core },
        beamA,
      )
    }
  }

  // 0.18..0.94：目標周身 7 處北斗經脈穴位依序點亮並鎖上墨金封脈印環
  once('acupoint_lock', t >= 0.46, () => {
    h.triggerShakeOnce(0.46, crit ? 1.05 : 0.72)
    for (const tgt of tgts) {
      h.burstParticles(tgt.x, tgt.y, crit ? 22 : 15, t, {
        speedMin: 1.8 * s,
        speedMax: 5.6 * s,
        sizeMin: 3 * s,
        sizeMax: 6.8 * s,
        colors: [pal.ink, pal.primary, pal.secondary, pal.core],
        lifeMin: 0.25,
        lifeMax: 0.5,
        shape: 'diamond',
        drag: 0.93,
      })
    }
  })

  // 七星人體經脈偏移（百會、膻中、雙肩井、氣海、雙湧泉脈）
  const acupointOffsets: Pt[] = [
    { x: 0, y: -0.68 },
    { x: -0.36, y: -0.36 },
    { x: 0.36, y: -0.36 },
    { x: 0, y: -0.14 },
    { x: 0, y: 0.18 },
    { x: -0.32, y: 0.46 },
    { x: 0.32, y: 0.46 },
  ]

  if (t >= 0.16) {
    const fade = t < 0.78 ? 1 : h.clamp((1 - t) / 0.22, 0, 1)
    for (const tgt of tgts) {
      const litPts: Pt[] = []
      for (let i = 0; i < acupointOffsets.length; i++) {
        const off = acupointOffsets[i]
        if (!off) continue
        const nodeT = 0.18 + i * 0.045
        if (t < nodeT) continue
        const pop = h.easeOutCubic(h.clamp((t - nodeT) / 0.1, 0, 1))
        const px = tgt.x + off.x * unitR
        const py = tgt.y + off.y * unitR
        litPts.push({ x: px, y: py })

        // 經脈導氣連線
        const prev = litPts[litPts.length - 2]
        if (prev) {
          drawBeamLine(
            ctx,
            prev.x,
            prev.y,
            px,
            py,
            2.1 * s,
            { ink: pal.ink, primary: pal.secondary, core: pal.core },
            fade * 0.85,
          )
        }

        // 穴位星芒節點
        h.drawGlowOrb(ctx, px, py, safeR((7.5 + pop * 3.5) * s), pal.core, pal.primary, pal.ink, fade * 0.96)
        drawStarFlare(
          ctx,
          px,
          py,
          safeR(unitR * 0.24 * pop),
          safeR(unitR * 0.06 * pop),
          4,
          t * 3 + i,
          { ink: pal.ink, primary: pal.secondary, core: pal.core },
          fade * 0.92,
        )
      }

      // 0.46..0.95：墨金封脈印環向內鎖緊
      if (t >= 0.44) {
        const lockP = h.clamp((t - 0.44) / 0.54, 0, 1)
        const clampScale = 1.48 - h.easeOutCubic(Math.min(1, lockP * 2.4)) * 0.48
        const lockA = fade * Math.min(1, lockP * 5)
        drawRunicRing(
          ctx,
          tgt.x,
          tgt.y,
          safeR(unitR * 1.08 * clampScale),
          -lockP * 2.6,
          7,
          { ink: pal.ink, primary: pal.secondary, core: pal.core },
          lockA * 0.95,
          0.78,
          2.5 * s,
        )
        if (lockP < 0.4) {
          const rp = lockP / 0.4
          h.drawShockRing(
            ctx,
            tgt.x,
            tgt.y,
            safeR(unitR * (0.4 + h.easeOutCubic(rp) * 1.25)),
            Math.max(1.2, 4.2 * s * (1 - rp)),
            pal.primary,
            (1 - rp) * 0.9,
            0.76,
          )
        }
      }
    }
  }
}

// ============================================================================
// Preset 17: jianxiu_myriad_swords（仙術師・劍修派）
// ============================================================================

function renderJianxiuMyriadSwords(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, cw, ch, crit, h } = rc
  const unitR = safeR(rc.unitR)
  const s = Number.isFinite(rc.s) && rc.s > 0.1 ? rc.s : 1
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const center = getCentroid(tgts, fromX, fromY)
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 17b. 御劍凌虛陣 (sword_array)：青光劍遁閃現＋六柄懸浮飛劍環繞劍陣＋靈犀玉線 ──
  if (variant === 'sword_array') {
    const cx = fromX
    const cy = fromY
    const appear = h.easeOutCubic(h.clamp(t / 0.2, 0, 1))
    const fade = t < 0.78 ? 1 : h.clamp((1 - t) / 0.22, 0, 1)
    const env = appear * fade

    once('array_flash', t >= 0.03, () => {
      h.triggerShakeOnce(0.05, 0.55)
      h.burstParticles(cx, cy, 18, t, {
        speedMin: 2.2 * s,
        speedMax: 6.4 * s,
        sizeMin: 3 * s,
        sizeMax: 6.5 * s,
        colors: [pal.ink, '#06b6d4', '#67e8f9', pal.core],
        lifeMin: 0.25,
        lifeMax: 0.52,
        shape: 'spark',
        drag: 0.92,
      })
    })
    once('array_lock', t >= 0.45, () => {
      h.burstParticles(cx, cy, 14, t, {
        speedMin: 1.5 * s,
        speedMax: 4.5 * s,
        sizeMin: 2.8 * s,
        sizeMax: 5.8 * s,
        colors: ['#22d3ee', '#a5f3fc', pal.secondary, pal.core],
        lifeMin: 0.28,
        lifeMax: 0.54,
        shape: 'diamond',
        gravity: -0.05,
        drag: 0.93,
      })
    })

    // 0.00..0.30：凌虛劍光瞬移閃影（若目標座標與施法者不同則拉出青光遁線）
    if (t < 0.32) {
      const flashP = h.clamp(t / 0.3, 0, 1)
      const flashA = Math.sin(flashP * Math.PI)
      drawBeamLine(
        ctx,
        cx,
        cy - unitR * 2.1,
        cx,
        cy + unitR * 0.9,
        9.5 * s * flashA,
        { ink: pal.ink, primary: '#22d3ee', core: pal.core },
        flashA * 0.92,
      )
      drawStarFlare(
        ctx,
        cx,
        cy,
        safeR(unitR * 1.55 * flashA),
        safeR(unitR * 0.24 * flashA),
        4,
        flashP * 0.5,
        { ink: pal.ink, primary: '#22d3ee', core: pal.core },
        flashA,
      )
      if (Math.hypot(center.x - cx, center.y - cy) > unitR * 0.6) {
        drawBeamLine(
          ctx,
          center.x,
          center.y,
          cx,
          cy,
          6.5 * s * flashA,
          { ink: pal.ink, primary: '#06b6d4', core: pal.core },
          flashA * 0.85,
        )
      }
      h.drawShockRing(
        ctx,
        cx,
        cy,
        safeR(unitR * (0.45 + h.easeOutCubic(flashP) * 1.55)),
        Math.max(1.2, 4.8 * s * (1 - flashP)),
        '#22d3ee',
        (1 - flashP) * 0.9,
        0.72,
      )
    }

    // 仙家六合劍陣光環
    const haloR = safeR(unitR * 1.46 * (0.45 + 0.55 * appear))
    const orbitRot = t * Math.PI * 2.1
    drawRunicRing(
      ctx,
      cx,
      cy,
      safeR(haloR * 0.82),
      -orbitRot * 0.65,
      6,
      { ink: pal.ink, primary: pal.primary, core: pal.core },
      env * 0.88,
      0.74,
      2.2 * s,
    )

    // 計算 6 柄懸浮飛劍軌道點，先繪靈犀玉色劍絲連線，再繪飛劍本體
    const swordPts: { x: number; y: number; ang: number }[] = []
    for (let i = 0; i < 6; i++) {
      const ang = orbitRot + (i * Math.PI) / 3
      const sx = cx + Math.cos(ang) * haloR
      const sy = cy + Math.sin(ang) * haloR * 0.74
      swordPts.push({ x: sx, y: sy, ang })
    }

    // 靈犀玉色光絲（相鄰六角星絲＋隔點三星絲）
    for (let i = 0; i < 6; i++) {
      const a = swordPts[i]
      const b = swordPts[(i + 1) % 6]
      const c = swordPts[(i + 2) % 6]
      if (a && b) {
        drawBeamLine(
          ctx,
          a.x,
          a.y,
          b.x,
          b.y,
          2.2 * s,
          { ink: pal.ink, primary: '#22d3ee', core: pal.core },
          env * 0.82,
        )
      }
      if (a && c) {
        drawBeamLine(
          ctx,
          a.x,
          a.y,
          c.x,
          c.y,
          1.3 * s,
          { ink: pal.ink, primary: pal.secondary, core: pal.core },
          env * 0.45,
        )
      }
    }

    // 6 柄徑向朝外凌虛飛劍
    const swordLen = safeR(unitR * 1.02)
    const swordW = safeR(unitR * 0.17)
    for (let i = 0; i < swordPts.length; i++) {
      const p = swordPts[i]
      if (!p) continue
      const hover = Math.sin(t * Math.PI * 6 + i) * 3.5 * s
      const bladeAngle = safeAngle(p.x - cx, p.y - cy, p.ang)
      drawStylizedSword(
        ctx,
        p.x,
        p.y + hover,
        bladeAngle,
        swordLen,
        swordW,
        {
          ink: pal.ink,
          primary: i % 2 === 0 ? '#22d3ee' : pal.primary,
          secondary: pal.secondary,
          core: pal.core,
        },
        env * 0.98,
      )
      drawStarFlare(
        ctx,
        p.x + Math.cos(bladeAngle) * swordLen * 0.5,
        p.y + hover + Math.sin(bladeAngle) * swordLen * 0.5,
        safeR(unitR * 0.24 * env),
        safeR(unitR * 0.06 * env),
        4,
        bladeAngle,
        { ink: pal.ink, primary: '#67e8f9', core: pal.core },
        env * 0.85,
      )
    }

    // 中段劍鳴共鳴波
    if (t >= 0.42 && t <= 0.8) {
      const hp = h.clamp((t - 0.42) / 0.38, 0, 1)
      drawTripleArc(
        ctx,
        cx,
        cy,
        safeR(haloR * (0.65 + h.easeOutCubic(hp) * 0.9)),
        0,
        Math.PI * 2,
        5.5 * s * (1 - hp * 0.5),
        { ink: pal.ink, primary: '#22d3ee', core: pal.core },
        Math.sin(hp * Math.PI) * 0.85,
        0.74,
      )
    }
    return
  }

  // ── 17c. 太虛誅仙劍指 (myriad_execution, grand)：天際太虛劍門＋十餘飛劍萬劍歸宗＋太虛誅仙巨劍天降 ──
  if (variant === 'myriad_execution') {
    const gateX = fromX * 0.35 + center.x * 0.65
    const gateY = Math.min(fromY, center.y) - Math.max(unitR * 3.0, ch * 0.22)

    // 若未經 init 或 meteors 為空，動態回退生成 12 柄飛劍分片
    if (sp.meteors.length === 0) {
      for (let i = 0; i < 12; i++) {
        const tgt = tgts[i % tgts.length] ?? center
        const spreadX = (h.rand(sp.seed + i * 11.3) - 0.5) * unitR * 1.9
        const spreadY = (h.rand(sp.seed + i * 17.9) - 0.5) * unitR * 1.15
        const gAng = (i * Math.PI * 2) / 12
        const gR = unitR * (0.55 + (i % 3) * 0.35)
        const startT = 0.1 + (i / 12) * 0.32
        sp.meteors.push({
          sx: gateX + Math.cos(gAng) * gR,
          sy: gateY + Math.sin(gAng) * gR * 0.45,
          tx: tgt.x + spreadX,
          ty: tgt.y + spreadY,
          startT,
          hitT: startT + 0.19,
          size: 38 * s,
          exploded: false,
        })
      }
    }

    // 1. 蒼穹太虛劍門（雙層逆向符環天門）
    if (t < 0.78) {
      const gateAppear = h.easeOutCubic(h.clamp(t / 0.16, 0, 1))
      const gateFade = t < 0.58 ? 1 : h.clamp((0.78 - t) / 0.2, 0, 1)
      const gateA = gateAppear * gateFade
      const gateR = safeR(unitR * 2.25 * gateAppear)

      h.drawGlowOrb(ctx, gateX, gateY, safeR(gateR * 0.95), pal.core, '#22d3ee', pal.ink, gateA * 0.65)
      drawRunicRing(
        ctx,
        gateX,
        gateY,
        gateR,
        t * 1.8,
        8,
        { ink: pal.ink, primary: pal.secondary, core: pal.core },
        gateA * 0.95,
        0.44,
        3.0 * s,
      )
      drawRunicRing(
        ctx,
        gateX,
        gateY,
        safeR(gateR * 0.68),
        -t * 2.6,
        6,
        { ink: pal.ink, primary: '#22d3ee', core: pal.core },
        gateA * 0.92,
        0.44,
        2.2 * s,
      )
    }

    // 2. 萬劍流光齊墜（12+ 柄飛劍自劍門直刺劍線與目標）
    for (let i = 0; i < sp.meteors.length; i++) {
      const m: VfxFallingShard | undefined = sp.meteors[i]
      if (!m) continue
      const flyDur = Math.max(0.05, m.hitT - m.startT)
      const p = h.clamp((t - m.startT) / flyDur, 0, 1)

      if (t >= m.hitT && !m.exploded) {
        m.exploded = true
        h.burstParticles(m.tx, m.ty, 7, t, {
          speedMin: 2.0 * s,
          speedMax: 5.8 * s,
          sizeMin: 2.8 * s,
          sizeMax: 5.8 * s,
          colors: [pal.ink, '#22d3ee', pal.secondary, pal.core],
          lifeMin: 0.18,
          lifeMax: 0.36,
          shape: 'spark',
          drag: 0.91,
        })
      }

      if (t < m.startT) continue
      const ang = safeAngle(m.tx - m.sx, m.ty - m.sy, Math.PI * 0.5)

      if (t <= m.hitT) {
        const u = h.easeInQuad(p)
        const curX = m.sx + (m.tx - m.sx) * u
        const curY = m.sy + (m.ty - m.sy) * u
        const tailU = Math.max(0, u - 0.32)
        const tailX = m.sx + (m.tx - m.sx) * tailU
        const tailY = m.sy + (m.ty - m.sy) * tailU

        drawBeamLine(
          ctx,
          tailX,
          tailY,
          curX,
          curY,
          3.4 * s,
          { ink: pal.ink, primary: i % 2 === 0 ? '#22d3ee' : pal.secondary, core: pal.core },
          0.86,
        )
        drawStylizedSword(
          ctx,
          curX,
          curY,
          ang,
          safeR(unitR * 0.95),
          safeR(unitR * 0.16),
          {
            ink: pal.ink,
            primary: i % 2 === 0 ? '#22d3ee' : pal.primary,
            secondary: pal.secondary,
            core: pal.core,
          },
          0.98,
        )
      } else {
        // 插地殘劍與落地劍圈餘暉
        const afterP = h.clamp((t - m.hitT) / 0.28, 0, 1)
        if (afterP < 1) {
          const afterA = 1 - afterP
          drawStylizedSword(
            ctx,
            m.tx - Math.cos(ang) * unitR * 0.22,
            m.ty - Math.sin(ang) * unitR * 0.22,
            ang,
            safeR(unitR * 0.85),
            safeR(unitR * 0.14),
            { ink: pal.ink, primary: '#22d3ee', secondary: pal.secondary, core: pal.core },
            afterA * 0.78,
          )
          h.drawShockRing(
            ctx,
            m.tx,
            m.ty,
            safeR(unitR * (0.2 + h.easeOutCubic(afterP) * 0.72)),
            Math.max(1, 2.8 * s * afterA),
            '#67e8f9',
            afterA * 0.75,
            0.64,
          )
        }
      }
    }

    // 3. 壓軸：一柄鎮壓天地的「太虛誅仙玉金巨劍」自天門垂直轟落！
    if (t >= 0.42) {
      const descP = h.clamp((t - 0.42) / 0.16, 0, 1)
      const hitP = h.clamp((t - 0.58) / 0.4, 0, 1)
      const descEase = h.easeInQuad(descP)
      const swordFade = t < 0.82 ? 1 : h.clamp((1 - t) / 0.18, 0, 1)

      const startY = Math.min(gateY, center.y - Math.max(unitR * 5.2, ch * 0.36))
      const tipY = startY + (center.y - startY) * descEase
      const swordLen = safeR(unitR * 4.2)
      const swordW = safeR(unitR * 0.72)

      // 巨劍墜落時貫穿天際的光柱軌跡
      drawBeamLine(
        ctx,
        center.x,
        startY - unitR,
        center.x,
        tipY,
        (descP < 1 ? 14 : 20 * (1 - hitP * 0.8)) * s,
        { ink: pal.ink, primary: '#22d3ee', core: pal.core },
        swordFade * (descP < 1 ? 0.75 : (1 - hitP) * 0.9),
      )

      // 誅仙玉金巨劍本體（劍尖對準 tipY，故中心在 tipY - swordLen * 0.46）
      drawStylizedSword(
        ctx,
        center.x,
        tipY - swordLen * 0.46,
        Math.PI * 0.5,
        swordLen,
        swordW,
        {
          ink: pal.ink,
          primary: '#22d3ee',
          secondary: '#facc15',
          core: pal.core,
        },
        swordFade,
      )

      // 巨劍劍身外環仙環
      drawRunicRing(
        ctx,
        center.x,
        tipY - swordLen * 0.52,
        safeR(unitR * 1.15),
        t * 3.8,
        6,
        { ink: pal.ink, primary: '#facc15', core: pal.core },
        swordFade * 0.88,
        0.36,
        2.4 * s,
      )

      once('myriad_greatsword_hit', t >= 0.58, () => {
        h.triggerShakeOnce(0.58, crit ? 1.75 : 1.45)
        h.emitShake(Math.max(9, spec.shakePx * (crit ? 1.65 : 1.38)))
        h.burstParticles(center.x, center.y, crit ? 46 : 36, t, {
          speedMin: 3.4 * s,
          speedMax: 11.2 * s,
          sizeMin: 4.2 * s,
          sizeMax: 10.5 * s,
          colors: [pal.ink, '#22d3ee', '#facc15', '#a5f3fc', pal.core],
          lifeMin: 0.28,
          lifeMax: 0.6,
          shape: 'diamond',
          gravity: 0.05,
          drag: 0.92,
        })
      })

      if (t >= 0.58) {
        const expFade = 1 - hitP
        const expGrow = h.easeOutCubic(Math.min(1, hitP * 2.2))

        // 巨劍劈地大裂谷
        drawGroundFissures(
          ctx,
          center.x,
          center.y,
          safeR(unitR * (1.2 + expGrow * 2.2)),
          12,
          sp.seed + 177,
          { ink: pal.ink, primary: '#22d3ee', core: pal.core },
          Math.min(1, expFade * 1.35),
          0.62,
        )

        // 三重誅仙劍波衝擊環
        for (let k = 0; k < 3; k++) {
          const rp = h.clamp((hitP - k * 0.08) / 0.76, 0, 1)
          if (rp <= 0 || rp >= 1) continue
          h.drawShockRing(
            ctx,
            center.x,
            center.y,
            safeR(unitR * (0.45 + h.easeOutCubic(rp) * (3.2 - k * 0.35))),
            Math.max(1.5, (9 - k * 2) * s * (1 - rp)),
            k === 0 ? pal.core : k === 1 ? '#facc15' : '#22d3ee',
            (1 - rp) * 0.96,
            0.64,
          )
        }

        // 致盲八芒誅仙星爆閃光
        if (hitP < 0.52) {
          const flareA = Math.sin((hitP / 0.52) * Math.PI)
          drawStarFlare(
            ctx,
            center.x,
            center.y,
            safeR(unitR * (2.6 + hitP * 1.8)),
            safeR(unitR * 0.36),
            8,
            hitP * 0.9,
            { ink: pal.ink, primary: '#facc15', core: pal.core },
            flareA,
          )
        }
      }
    }
    // 保留 cw 引用以免 lint 告警並確保畫布安全
    void cw
    return
  }

  // ── 17a. 雙儀飛劍訣 (twin_swords / default)：青玉與金白雙飛劍對稱 S 型交織＋十字劍芒爆閃 ──
  const aimAng = safeAngle(center.x - fromX, center.y - fromY, 0)
  const dist = Math.max(unitR * 1.8, Math.hypot(center.x - fromX, center.y - fromY))
  const perpX = -Math.sin(aimAng)
  const perpY = Math.cos(aimAng)
  const amp = Math.min(unitR * 1.45, Math.max(unitR * 0.72, dist * 0.24))

  const evalTwinPos = (u: number, sign: number, tx: number, ty: number): Pt => {
    const bx = fromX + (tx - fromX) * u
    const by = fromY + (ty - fromY) * u
    const lateral = sign * Math.sin(u * Math.PI * 2) * amp * Math.sin(Math.min(1, u) * Math.PI)
    return { x: bx + perpX * lateral, y: by + perpY * lateral }
  }

  // 0.00..0.72：雙儀飛劍沿對稱 S 型正弦軌道疾掠貫穿目標
  const flyP = h.clamp(t / 0.66, 0, 1)
  if (flyP < 1) {
    const uHead = h.easeOutCubic(flyP) * 1.18
    const swordAlpha = flyP < 0.1 ? flyP / 0.1 : flyP > 0.78 ? h.clamp((1 - flyP) / 0.22, 0, 1) : 1
    const twinColors = [
      { ink: pal.ink, primary: '#22d3ee', secondary: '#0284c7', core: '#ecfeff' }, // 青玉陰劍
      { ink: pal.ink, primary: '#facc15', secondary: '#f59e0b', core: '#fffbeb' }, // 金白陽劍
    ]

    for (const tgt of tgts) {
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1
        const cSet = twinColors[side]
        if (!cSet) continue

        // 繪製 S 型劍氣尾帶
        const trailSegs = 16
        const uTail = Math.max(0, uHead - 0.36)
        const trailPts: Pt[] = []
        for (let k = 0; k <= trailSegs; k++) {
          const uu = uTail + ((uHead - uTail) * k) / trailSegs
          trailPts.push(evalTwinPos(uu, sign, tgt.x, tgt.y))
        }
        const firstP = trailPts[0]
        if (firstP) {
          const traceTrail = () => {
            ctx.beginPath()
            ctx.moveTo(firstP.x, firstP.y)
            for (let k = 1; k < trailPts.length; k++) {
              const p = trailPts[k]
              if (p) ctx.lineTo(p.x, p.y)
            }
            ctx.stroke()
          }
          ctx.save()
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'
          ctx.globalCompositeOperation = 'source-over'
          ctx.globalAlpha = swordAlpha * 0.82
          ctx.strokeStyle = cSet.ink
          ctx.lineWidth = 7.2 * s
          traceTrail()

          ctx.globalAlpha = swordAlpha * 0.94
          ctx.strokeStyle = cSet.primary
          ctx.lineWidth = 3.8 * s
          traceTrail()

          ctx.globalCompositeOperation = 'lighter'
          ctx.globalAlpha = swordAlpha * 0.9
          ctx.strokeStyle = cSet.core
          ctx.lineWidth = 1.6 * s
          traceTrail()
          ctx.restore()
        }

        // 計算切線方向繪製實體飛劍
        const head = evalTwinPos(uHead, sign, tgt.x, tgt.y)
        const prev = evalTwinPos(Math.max(0, uHead - 0.03), sign, tgt.x, tgt.y)
        const tangentAng = safeAngle(head.x - prev.x, head.y - prev.y, aimAng)
        drawStylizedSword(
          ctx,
          head.x,
          head.y,
          tangentAng,
          safeR(unitR * 1.18),
          safeR(unitR * 0.19),
          cSet,
          swordAlpha,
        )
      }
    }
  }

  // 0.44..0.94：雙劍於目標交會，炸開燦爛「雙儀十字劍芒」X 斬！
  once('twin_cross', t >= 0.44, () => {
    h.triggerShakeOnce(0.44, crit ? 1.3 : 0.92)
    for (const tgt of tgts) {
      h.burstParticles(tgt.x, tgt.y, crit ? 24 : 16, t, {
        speedMin: 2.6 * s,
        speedMax: 8.2 * s,
        sizeMin: 3.4 * s,
        sizeMax: 7.4 * s,
        colors: [pal.ink, '#22d3ee', '#facc15', '#ecfeff', pal.core],
        lifeMin: 0.22,
        lifeMax: 0.48,
        shape: 'spark',
        drag: 0.91,
      })
    }
  })

  if (t >= 0.42) {
    const xp = h.clamp((t - 0.42) / 0.5, 0, 1)
    const xA = xp < 0.16 ? xp / 0.16 : h.clamp((1 - xp) / 0.84, 0, 1)
    const slashLen = unitR * (0.95 + h.easeOutCubic(Math.min(1, xp * 2.2)) * 0.95)

    for (const tgt of tgts) {
      const a1 = aimAng + Math.PI * 0.24
      const a2 = aimAng - Math.PI * 0.24
      // 青玉斜斬
      drawBeamLine(
        ctx,
        tgt.x - Math.cos(a1) * slashLen,
        tgt.y - Math.sin(a1) * slashLen,
        tgt.x + Math.cos(a1) * slashLen,
        tgt.y + Math.sin(a1) * slashLen,
        7.5 * s * xA,
        { ink: pal.ink, primary: '#22d3ee', core: '#ecfeff' },
        xA,
      )
      // 金白交叉斜斬
      drawBeamLine(
        ctx,
        tgt.x - Math.cos(a2) * slashLen,
        tgt.y - Math.sin(a2) * slashLen,
        tgt.x + Math.cos(a2) * slashLen,
        tgt.y + Math.sin(a2) * slashLen,
        7.5 * s * xA,
        { ink: pal.ink, primary: '#facc15', core: '#fffbeb' },
        xA,
      )
      drawStarFlare(
        ctx,
        tgt.x,
        tgt.y,
        safeR(unitR * 1.25 * xA),
        safeR(unitR * 0.22 * xA),
        4,
        aimAng,
        { ink: pal.ink, primary: '#facc15', core: pal.core },
        xA,
      )
      drawTripleArc(
        ctx,
        tgt.x,
        tgt.y,
        safeR(unitR * (0.42 + h.easeOutCubic(xp) * 1.35)),
        0,
        Math.PI * 2,
        5 * s * (1 - xp * 0.6),
        { ink: pal.ink, primary: '#22d3ee', core: pal.core },
        (1 - xp) * 0.88,
        0.74,
      )
    }
  }
}

// ============================================================================
// Preset 18: fulu_bagua_five_elements（仙術師・符籙派）
// ============================================================================

function renderFuluBaguaFiveElements(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, ch, crit, h } = rc
  const unitR = safeR(rc.unitR)
  const s = Number.isFinite(rc.s) && rc.s > 0.1 ? rc.s : 1
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const center = getCentroid(tgts, fromX, fromY)
  const once = makeOnce(sp)
  const variant = spec.variant

  // ── 18b. 太乙護身靈符 (golden_ward)：繞體巡遊金符＋暖金太乙護身光環＋朱砂靈火升騰 ──
  if (variant === 'golden_ward') {
    const appear = h.easeOutCubic(h.clamp(t / 0.2, 0, 1))
    const fade = t < 0.78 ? 1 : h.clamp((1 - t) / 0.22, 0, 1)
    const env = appear * fade

    for (let idx = 0; idx < tgts.length; idx++) {
      const ally = tgts[idx]
      if (!ally) continue

      once(`ward_rise_${idx}`, t >= 0.06, () => {
        if (idx === 0) h.triggerShakeOnce(0.08, 0.42)
        h.burstParticles(ally.x, ally.y + unitR * 0.25, 16, t, {
          speedMin: 1.2 * s,
          speedMax: 3.8 * s,
          sizeMin: 3 * s,
          sizeMax: 6.2 * s,
          colors: ['#dc2626', '#f97316', '#facc15', '#fef08a', pal.core],
          lifeMin: 0.36,
          lifeMax: 0.74,
          shape: 'spark',
          gravity: -0.065,
          drag: 0.95,
        })
      })

      // 暖金太乙氣罩微光
      h.drawGlowOrb(
        ctx,
        ally.x,
        ally.y - unitR * 0.08,
        safeR(unitR * 1.42 * appear),
        '#fef9c3',
        '#f59e0b',
        'rgba(217, 119, 6, 0)',
        env * 0.56,
      )

      // 腳下太乙八卦護體法輪
      drawRunicRing(
        ctx,
        ally.x,
        ally.y + unitR * 0.38,
        safeR(unitR * 1.26 * appear),
        t * 1.8 + idx,
        8,
        { ink: pal.ink, primary: '#f59e0b', core: '#fef9c3' },
        env * 0.92,
        0.52,
        2.3 * s,
      )

      // 頭頂護身金環
      drawTripleArc(
        ctx,
        ally.x,
        ally.y - unitR * 0.72,
        safeR(unitR * 0.68 * appear),
        0,
        Math.PI * 2,
        3.6 * s,
        { ink: pal.ink, primary: '#fbbf24', core: '#fffbeb' },
        env * 0.88,
        0.42,
      )

      // 4 道繞體巡遊的太乙靈符（按 Z 深度先畫後方再畫前方）
      const orbitR = unitR * 1.24 * appear
      const slipW = safeR(unitR * 0.34)
      const slipH = safeR(unitR * 0.64)
      const orbitSlips: { x: number; y: number; depth: number; tilt: number }[] = []
      for (let k = 0; k < 4; k++) {
        const ang = t * Math.PI * 2.2 + (k * Math.PI) / 2 + idx * 0.7
        const ox = ally.x + Math.cos(ang) * orbitR
        const oy = ally.y + Math.sin(ang) * orbitR * 0.48 - Math.sin(t * 6 + k) * unitR * 0.12
        orbitSlips.push({
          x: ox,
          y: oy,
          depth: Math.sin(ang),
          tilt: Math.cos(ang) * 0.18,
        })
      }
      orbitSlips.sort((a, b) => a.depth - b.depth)

      for (const slip of orbitSlips) {
        const depthAlpha = slip.depth < 0 ? 0.72 : 1
        drawTaoistTalisman(
          ctx,
          slip.x,
          slip.y,
          slip.tilt,
          slipW,
          slipH,
          { ink: pal.ink, primary: '#facc15', core: '#fffbeb', accent: '#dc2626' },
          env * depthAlpha,
        )
      }

      // 升騰朱砂靈火火星流
      for (let spk = 0; spk < 6; spk++) {
        const u = (t * 1.6 + spk / 6 + idx * 0.21) % 1
        const sa = Math.sin(u * Math.PI) * env * 0.9
        if (sa <= 0.02) continue
        const ang = spk * 1.05 + t * 2.1
        const sx = ally.x + Math.cos(ang) * unitR * (0.45 + (spk % 3) * 0.28)
        const sy = ally.y + unitR * 0.45 - u * unitR * 1.45
        drawBeamLine(
          ctx,
          sx,
          sy + unitR * 0.18,
          sx,
          sy,
          2.4 * s,
          { ink: pal.ink, primary: spk % 2 === 0 ? '#ef4444' : '#f59e0b', core: '#fef08a' },
          sa,
        )
      }
    }
    return
  }

  // ── 18c. 八卦乾坤大陣 (bagua_formation, grand)：巨型旋轉先天八卦陣＋八方靈符＋雷火冰三才天柱 ──
  if (variant === 'bagua_formation') {
    const arrGrow = h.easeOutCubic(h.clamp(t / 0.24, 0, 1))
    const arrFade = t < 0.8 ? 1 : h.clamp((1 - t) / 0.2, 0, 1)
    const arrEnv = arrGrow * arrFade
    const baguaR = safeR(unitR * (0.6 + arrGrow * 2.15))
    const baguaRot = t * Math.PI * 1.25

    // 1. 巨型八邊形先天八卦陣（含完整 8 組三爻實／斷卦象＋旋轉太極陣核）
    drawBaguaArray(
      ctx,
      center.x,
      center.y,
      baguaR,
      baguaRot,
      { ink: pal.ink, primary: pal.primary, secondary: pal.secondary, core: pal.core, accent: '#dc2626' },
      arrEnv * 0.96,
      0.64,
    )

    // 2. 8 枚鎮壇道家靈符環繞八卦八角同步懸浮旋轉
    const talismanOrbitR = baguaR * 1.1
    const tw = safeR(unitR * 0.34)
    const th = safeR(unitR * 0.64)
    for (let i = 0; i < 8; i++) {
      const ang = baguaRot + (i * Math.PI) / 4 + Math.PI / 8
      const tx = center.x + Math.cos(ang) * talismanOrbitR
      const ty = center.y + Math.sin(ang) * talismanOrbitR * 0.64 - unitR * 0.24 - Math.sin(t * 7 + i) * 4 * s
      drawTaoistTalisman(
        ctx,
        tx,
        ty,
        Math.cos(ang) * 0.14,
        tw,
        th,
        { ink: pal.ink, primary: '#facc15', core: '#fffbeb', accent: '#dc2626' },
        arrEnv * 0.96,
      )
    }

    // 3. 雷（青金）、火（朱紅）、冰（冰藍）三才天柱同步轟落陣眼！
    const pillarDefs = [
      {
        name: 'lightning',
        startT: 0.34,
        primary: '#22d3ee',
        secondary: '#facc15',
        core: '#ecfeff',
        angle: -Math.PI * 0.5,
      },
      {
        name: 'fire',
        startT: 0.4,
        primary: '#ef4444',
        secondary: '#f97316',
        core: '#fff7ed',
        angle: -Math.PI * 0.5 + (Math.PI * 2) / 3,
      },
      {
        name: 'frost',
        startT: 0.46,
        primary: '#38bdf8',
        secondary: '#93c5fd',
        core: '#f0f9ff',
        angle: -Math.PI * 0.5 + (Math.PI * 4) / 3,
      },
    ]

    for (let i = 0; i < pillarDefs.length; i++) {
      const def = pillarDefs[i]
      if (!def) continue
      const meteor = sp.meteors[i]
      const px = meteor ? meteor.tx : center.x + Math.cos(def.angle) * baguaR * 0.56
      const py = meteor ? meteor.ty : center.y + Math.sin(def.angle) * baguaR * 0.56 * 0.64
      const skyY = Math.min(py - Math.max(unitR * 5.2, ch * 0.42), -30)

      once(`bagua_pillar_${i}`, t >= def.startT + 0.04, () => {
        h.emitShake(Math.max(4, spec.shakePx * 0.45))
        h.burstParticles(px, py, 16, t, {
          speedMin: 2.4 * s,
          speedMax: 7.8 * s,
          sizeMin: 3.4 * s,
          sizeMax: 8.2 * s,
          colors: [pal.ink, def.primary, def.secondary, def.core],
          lifeMin: 0.24,
          lifeMax: 0.52,
          shape: i === 2 ? 'diamond' : 'spark',
          gravity: i === 1 ? -0.05 : 0.05,
          drag: 0.92,
        })
      })

      if (t < def.startT) continue
      const pp = h.clamp((t - def.startT) / 0.46, 0, 1)
      const dropU = h.easeInQuad(Math.min(1, pp * 4.5))
      const curBotY = skyY + (py - skyY) * dropU
      const pa = pp < 0.14 ? pp / 0.14 : h.clamp((1 - pp) / 0.86, 0, 1)

      // 天柱主光束
      drawBeamLine(
        ctx,
        px,
        skyY,
        px,
        curBotY,
        (22 - pp * 8) * s,
        { ink: pal.ink, primary: def.primary, core: def.core },
        pa * 0.95,
      )

      // 元素特徵細節：神雷鋸齒閃電／離火螺旋炎帶／玄冰六芒冰晶
      if (i === 0) {
        drawJaggedBolt(
          ctx,
          px - unitR * 0.22,
          skyY,
          px,
          curBotY,
          4.2 * s,
          sp.seed + 301 + Math.floor(t * 24),
          { ink: pal.ink, primary: def.secondary, core: def.core },
          pa,
          9,
        )
        drawJaggedBolt(
          ctx,
          px + unitR * 0.22,
          skyY,
          px,
          curBotY,
          3.2 * s,
          sp.seed + 409 + Math.floor(t * 24),
          { ink: pal.ink, primary: def.primary, core: def.core },
          pa * 0.88,
          8,
        )
      } else if (i === 1) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = pa * 0.9
        ctx.strokeStyle = def.secondary
        ctx.lineWidth = 4 * s
        ctx.beginPath()
        for (let k = 0; k <= 18; k++) {
          const u = k / 18
          const hx = px + Math.sin(u * Math.PI * 5 - t * 20) * unitR * 0.36
          const hy = skyY + (curBotY - skyY) * u
          if (k === 0) ctx.moveTo(hx, hy)
          else ctx.lineTo(hx, hy)
        }
        ctx.stroke()
        ctx.restore()
      } else {
        drawStarFlare(
          ctx,
          px,
          curBotY,
          safeR(unitR * 1.15 * pa),
          safeR(unitR * 0.24 * pa),
          6,
          t * 2.5,
          { ink: pal.ink, primary: def.primary, core: def.core },
          pa,
        )
      }

      // 落地元素震盪環與星爆
      if (dropU >= 0.98) {
        const ringP = h.clamp((pp - 0.18) / 0.72, 0, 1)
        h.drawShockRing(
          ctx,
          px,
          py,
          safeR(unitR * (0.35 + h.easeOutCubic(ringP) * 1.45)),
          Math.max(1.2, 5.2 * s * (1 - ringP)),
          def.primary,
          (1 - ringP) * 0.95,
          0.62,
        )
        drawStarFlare(
          ctx,
          px,
          py,
          safeR(unitR * 0.9 * pa),
          safeR(unitR * 0.2 * pa),
          4,
          pp * 1.2,
          { ink: pal.ink, primary: def.secondary, core: def.core },
          pa * 0.92,
        )
      }
    }

    // 4. 三才歸元大共鳴爆發（t >= 0.50）
    once('bagua_tri_impact', t >= 0.5, () => {
      h.triggerShakeOnce(0.5, crit ? 1.7 : 1.4)
      h.emitShake(Math.max(9, spec.shakePx * (crit ? 1.55 : 1.3)))
      h.burstParticles(center.x, center.y, crit ? 40 : 30, t, {
        speedMin: 3.0 * s,
        speedMax: 10.2 * s,
        sizeMin: 4 * s,
        sizeMax: 9.5 * s,
        colors: [pal.ink, '#22d3ee', '#ef4444', '#38bdf8', '#facc15', pal.core],
        lifeMin: 0.28,
        lifeMax: 0.58,
        shape: 'diamond',
        drag: 0.92,
      })
    })

    if (t >= 0.5) {
      const resP = h.clamp((t - 0.5) / 0.46, 0, 1)
      const resFade = 1 - resP
      drawGroundFissures(
        ctx,
        center.x,
        center.y,
        safeR(baguaR * (0.55 + h.easeOutCubic(Math.min(1, resP * 2)) * 0.58)),
        8,
        sp.seed + 188,
        { ink: pal.ink, primary: pal.secondary, core: pal.core },
        Math.min(1, resFade * 1.25),
        0.64,
      )
      for (let k = 0; k < 2; k++) {
        const rp = h.clamp((resP - k * 0.1) / 0.78, 0, 1)
        if (rp <= 0 || rp >= 1) continue
        h.drawShockRing(
          ctx,
          center.x,
          center.y,
          safeR(baguaR * (0.35 + h.easeOutCubic(rp) * 1.12)),
          Math.max(1.5, (7.5 - k * 2) * s * (1 - rp)),
          k === 0 ? '#facc15' : '#22d3ee',
          (1 - rp) * 0.95,
          0.64,
        )
      }
    }
    return
  }

  // ── 18a. 五行鎮煞符 (elemental_seal / default)：五靈符飛鎖五芒星陣＋五行神雷＋朱砂烈火爆 ──
  const pentR = safeR(unitR * 1.56)
  const fiveElementColors = [
    '#facc15', // 金
    '#34d399', // 木
    '#38bdf8', // 水
    '#f97316', // 火
    '#d97706', // 土
  ]

  const slipTargets: Pt[] = []
  for (let i = 0; i < 5; i++) {
    const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / 5
    slipTargets.push({
      x: center.x + Math.cos(ang) * pentR,
      y: center.y + Math.sin(ang) * pentR * 0.72,
    })
  }

  // 0.00..0.72：5 枚道家靈符自施法者疾飛並定錨於目標周圍五芒星頂點
  if (t < 0.76) {
    const flyP = h.clamp(t / 0.28, 0, 1)
    const flyEase = h.easeOutCubic(flyP)
    const slipFade = t < 0.56 ? 1 : h.clamp((0.76 - t) / 0.2, 0, 1)

    for (let i = 0; i < 5; i++) {
      const dest = slipTargets[i]
      const elemCol = fiveElementColors[i] ?? '#facc15'
      if (!dest) continue
      const sx = fromX + (dest.x - fromX) * flyEase
      const sy = fromY + (dest.y - fromY) * flyEase - Math.sin(flyP * Math.PI) * unitR * 0.65
      const tilt = (1 - flyEase) * (i - 2) * 0.45

      h.drawGlowOrb(ctx, sx, sy, safeR(unitR * 0.42), pal.core, elemCol, 'rgba(0,0,0,0)', slipFade * 0.68)
      drawTaoistTalisman(
        ctx,
        sx,
        sy,
        tilt,
        safeR(unitR * 0.36),
        safeR(unitR * 0.68),
        { ink: pal.ink, primary: '#facc15', core: '#fffbeb', accent: '#dc2626' },
        slipFade,
      )
    }
  }

  // 0.24..0.64：五行五芒星陣連通＋五行雷電齊劈中央目標
  if (t >= 0.24 && t <= 0.68) {
    const sealP = h.clamp((t - 0.24) / 0.42, 0, 1)
    const sealA = sealP < 0.16 ? sealP / 0.16 : h.clamp((1 - sealP) / 0.84, 0, 1)

    // 五芒星相生相剋光網（0→2→4→1→3→0）
    const starOrder = [0, 2, 4, 1, 3, 0]
    for (let k = 0; k < 5; k++) {
      const idxA = starOrder[k]
      const idxB = starOrder[k + 1]
      const pa = idxA !== undefined ? slipTargets[idxA] : undefined
      const pb = idxB !== undefined ? slipTargets[idxB] : undefined
      if (!pa || !pb) continue
      drawBeamLine(
        ctx,
        pa.x,
        pa.y,
        pb.x,
        pb.y,
        3.2 * s,
        { ink: pal.ink, primary: fiveElementColors[k] ?? pal.primary, core: pal.core },
        sealA * 0.92,
      )
    }

    // 五行閃電由五符直劈陣心
    for (let i = 0; i < 5; i++) {
      const src = slipTargets[i]
      const tgt = tgts[i % tgts.length] ?? center
      const elemCol = fiveElementColors[i] ?? pal.primary
      if (!src) continue
      drawJaggedBolt(
        ctx,
        src.x,
        src.y,
        tgt.x,
        tgt.y,
        3.6 * s,
        sp.seed + i * 37 + Math.floor(t * 20),
        { ink: pal.ink, primary: elemCol, core: pal.core },
        sealA * 0.96,
        6,
      )
    }
  }

  // 0.48..0.96：朱砂烈火鎮煞爆裂
  once('seal_detonate', t >= 0.48, () => {
    h.triggerShakeOnce(0.48, crit ? 1.38 : 1.08)
    h.burstParticles(center.x, center.y, crit ? 34 : 24, t, {
      speedMin: 2.6 * s,
      speedMax: 9.0 * s,
      sizeMin: 3.8 * s,
      sizeMax: 8.8 * s,
      colors: [pal.ink, '#dc2626', '#f97316', '#facc15', '#34d399', '#38bdf8', pal.core],
      lifeMin: 0.26,
      lifeMax: 0.56,
      shape: 'diamond',
      drag: 0.92,
    })
  })

  if (t >= 0.46) {
    const detP = h.clamp((t - 0.46) / 0.52, 0, 1)
    const detFade = 1 - detP
    const detGrow = h.easeOutCubic(Math.min(1, detP * 2.4))

    drawGroundFissures(
      ctx,
      center.x,
      center.y,
      safeR(unitR * (0.85 + detGrow * 1.45)),
      8,
      sp.seed + 155,
      { ink: pal.ink, primary: '#ef4444', core: '#fef08a' },
      Math.min(1, detFade * 1.25),
      0.66,
    )
    drawRunicRing(
      ctx,
      center.x,
      center.y,
      safeR(pentR * (0.72 + detGrow * 0.52)),
      detP * 2.2,
      5,
      { ink: pal.ink, primary: '#dc2626', core: '#fef08a' },
      detFade * 0.94,
      0.7,
      2.8 * s,
    )
    h.drawGlowOrb(
      ctx,
      center.x,
      center.y,
      safeR(unitR * (1.2 + detGrow * 0.9)),
      '#fffbeb',
      '#ef4444',
      'rgba(185, 28, 28, 0)',
      detFade * 0.85,
    )
    if (detP < 0.5) {
      const fa = Math.sin((detP / 0.5) * Math.PI)
      drawStarFlare(
        ctx,
        center.x,
        center.y,
        safeR(unitR * (1.7 + detP * 1.1)),
        safeR(unitR * 0.28),
        5,
        -Math.PI * 0.5 + detP * 0.6,
        { ink: pal.ink, primary: '#ef4444', core: '#fef9c3' },
        fa,
      )
    }
    h.drawShockRing(
      ctx,
      center.x,
      center.y,
      safeR(unitR * (0.4 + h.easeOutCubic(detP) * 2.25)),
      Math.max(1.4, 6.5 * s * detFade),
      '#f97316',
      detFade * 0.95,
      0.68,
    )
  }
}

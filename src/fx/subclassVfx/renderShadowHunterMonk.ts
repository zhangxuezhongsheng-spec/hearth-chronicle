// 5E 子職業專屬 60fps Canvas 特效 — 遊俠／遊蕩者／武僧（5 套原型 × 15 招式變體）
// 涵蓋：
//   6) hunter_precision_volley  (Ranger Hunter: horde_breaker / pinning_net / colossus_barrage)
//   7) umbral_nightmare_barrage (Ranger Gloom Stalker: umbral_shot / shadow_veil / nightmare_volley)
//   8) assassin_crimson_mark    (Rogue Assassin: throat_slit / venom_flask / phantom_garrote)
//   9) swashbuckler_rose_duel   (Rogue Swashbuckler: riposte_lunge / daring_taunt / crimson_waltz)
//  10) monk_qi_shadow_palm      (Open Hand & Shadow Monk: palm_push / wholeness_breath / shatter_meridian / shadow_step / silence_palm / eclipse_assault)
//
// 所有繪筆嚴格遵循「深墨勾底 (source-over) → 飽和主色 → 熾白鋒芒 (lighter)」三層高對比渲染，
// 並以 safeR 防護所有半徑、sp.burstFlags 控制單次粒子與震屏觸發，確保零 NaN、零負半徑、高幀率流暢演出。

import type { MartialRenderHelpers, MartialRenderHost } from '../martialVfxRenderer'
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

function getPalette(spec: SubclassVfxSpec): Palette {
  return {
    ink: spec.ink || '#111827',
    primary: spec.primary || '#10b981',
    secondary: spec.secondary || '#f59e0b',
    core: spec.core || '#ffffff',
    accent: spec.accent || spec.secondary || '#fde68a',
  }
}

function burstOnce(flags: Record<string, boolean>, key: string, fn: () => void): void {
  if (flags[key]) return
  flags[key] = true
  fn()
}

function resolveTargets(targets: Pt[], fromX: number, fromY: number): Pt[] {
  return targets.length > 0 ? targets : [{ x: fromX, y: fromY }]
}

function getCentroid(pts: Pt[]): Pt {
  if (pts.length === 0) return { x: 0, y: 0 }
  let sx = 0
  let sy = 0
  for (let i = 0; i < pts.length; i++) {
    sx += pts[i]!.x
    sy += pts[i]!.y
  }
  return { x: sx / pts.length, y: sy / pts.length }
}

function safeAngle(dx: number, dy: number, fallback = 0): number {
  return Math.hypot(dx, dy) > 0.5 ? Math.atan2(dy, dx) : fallback
}

function quadBezier(p0: Pt, p1: Pt, p2: Pt, u: number): Pt {
  const inv = 1 - u
  return {
    x: inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x,
    y: inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y,
  }
}

function quadBezierTangent(p0: Pt, p1: Pt, p2: Pt, u: number): Pt {
  return {
    x: 2 * (1 - u) * (p1.x - p0.x) + 2 * u * (p2.x - p1.x),
    y: 2 * (1 - u) * (p1.y - p0.y) + 2 * u * (p2.y - p1.y),
  }
}

// ---------------- 專屬高對比繪製原語 ----------------

/** 銳利箭矢（深墨外框＋高飽和箭桿與倒鉤鏃頭＋三羽尾翼＋熾白核心） */
function drawArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  pal: Palette,
  alpha: number,
): void {
  if (alpha <= 0.01 || length <= 2) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  const halfL = length * 0.5
  const w = Math.max(1.5, width)

  // 1) 深墨箭身與鏃頭外廓
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.92)
  ctx.strokeStyle = pal.ink
  ctx.lineWidth = w * 1.9
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-halfL, 0)
  ctx.lineTo(halfL * 0.72, 0)
  ctx.stroke()

  // 倒鉤箭頭（深墨描底）
  const traceHead = (pad: number) => {
    ctx.beginPath()
    ctx.moveTo(halfL + pad * 1.3, 0)
    ctx.lineTo(halfL * 0.42 - pad, -(w * 1.65 + pad))
    ctx.lineTo(halfL * 0.62, 0)
    ctx.lineTo(halfL * 0.42 - pad, w * 1.65 + pad)
    ctx.closePath()
  }
  ctx.fillStyle = pal.ink
  traceHead(Math.max(1.2, w * 0.35))
  ctx.fill()

  // 尾羽（深墨描底）
  const drawFletching = (strokeCol: string, lw: number, spread: number) => {
    ctx.strokeStyle = strokeCol
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.moveTo(-halfL * 0.52, 0)
    ctx.lineTo(-halfL * 1.04, -spread)
    ctx.moveTo(-halfL * 0.76, 0)
    ctx.lineTo(-halfL * 1.18, -spread * 0.88)
    ctx.moveTo(-halfL * 0.52, 0)
    ctx.lineTo(-halfL * 1.04, spread)
    ctx.moveTo(-halfL * 0.76, 0)
    ctx.lineTo(-halfL * 1.18, spread * 0.88)
    ctx.stroke()
  }
  drawFletching(pal.ink, w * 1.15, w * 1.9)

  // 2) 高飽和箭桿、羽翼、鏃頭
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = pal.primary
  ctx.lineWidth = w * 0.95
  ctx.beginPath()
  ctx.moveTo(-halfL, 0)
  ctx.lineTo(halfL * 0.72, 0)
  ctx.stroke()

  drawFletching(pal.accent, w * 0.65, w * 1.8)

  ctx.fillStyle = pal.primary
  traceHead(0)
  ctx.fill()

  // 3) 熾白高速鋒芒中線
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.95)
  ctx.strokeStyle = pal.core
  ctx.lineWidth = Math.max(1.1, w * 0.38)
  ctx.beginPath()
  ctx.moveTo(-halfL * 0.85, 0)
  ctx.lineTo(halfL * 0.92, 0)
  ctx.stroke()

  ctx.restore()
}

/** 垂直於飛行方向的斜向破風螺旋氣環（連珠箭／幽影狙殺／推碑掌用） */
function drawWindSpiralRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  radius: number,
  lineW: number,
  pal: Palette,
  alpha: number,
  flatten = 0.34,
): void {
  if (alpha <= 0.01 || radius <= 1.5) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(flatten, 1)

  const r = safeR(radius)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.82)
  ctx.strokeStyle = pal.ink
  ctx.lineWidth = lineW * 1.65
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalAlpha = Math.min(1, alpha * 0.95)
  ctx.strokeStyle = pal.primary
  ctx.lineWidth = lineW
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.strokeStyle = pal.core
  ctx.lineWidth = Math.max(1.1, lineW * 0.42)
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 0.96), -Math.PI * 0.65, Math.PI * 0.65)
  ctx.stroke()

  ctx.restore()
}

/** 新月刀光／暗影斬弧（兩端收尖、中段飽滿，三層墨底＋漸層主體＋熾白外緣） */
function drawCrescentArc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAng: number,
  endAng: number,
  thickness: number,
  pal: Palette,
  alpha: number,
  tiltY = 0.82,
): void {
  if (alpha <= 0.01 || radius <= 2 || Math.abs(endAng - startAng) < 0.02) return
  const steps = 20
  const outer: Pt[] = []
  const inner: Pt[] = []

  for (let i = 0; i <= steps; i++) {
    const u = i / steps
    const ang = startAng + (endAng - startAng) * u
    const profile = Math.sin(Math.pow(u, 0.78) * Math.PI)
    const w = thickness * Math.pow(Math.max(0, profile), 0.7)
    const cos = Math.cos(ang)
    const sin = Math.sin(ang) * tiltY
    outer.push({ x: cx + cos * (radius + w * 0.46), y: cy + sin * (radius + w * 0.46) })
    inner.push({
      x: cx + cos * Math.max(1.5, radius - w * 0.82),
      y: cy + sin * Math.max(1.5, radius - w * 0.82),
    })
  }

  const trace = () => {
    ctx.beginPath()
    ctx.moveTo(outer[0]!.x, outer[0]!.y)
    for (let i = 1; i < outer.length; i++) ctx.lineTo(outer[i]!.x, outer[i]!.y)
    for (let i = inner.length - 1; i >= 0; i--) ctx.lineTo(inner[i]!.x, inner[i]!.y)
    ctx.closePath()
  }

  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.88)
  ctx.fillStyle = pal.ink
  ctx.strokeStyle = pal.ink
  ctx.lineWidth = Math.max(2.4, thickness * 0.22)
  ctx.lineJoin = 'round'
  trace()
  ctx.fill()
  ctx.stroke()

  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  const g = ctx.createLinearGradient(
    outer[0]!.x,
    outer[0]!.y,
    outer[outer.length - 1]!.x,
    outer[outer.length - 1]!.y,
  )
  g.addColorStop(0, pal.secondary)
  g.addColorStop(0.5, pal.primary)
  g.addColorStop(1, pal.core)
  ctx.fillStyle = g
  trace()
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = pal.core
  ctx.lineWidth = Math.max(1.8, thickness * 0.18)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(outer[0]!.x, outer[0]!.y)
  for (let i = 1; i < outer.length; i++) ctx.lineTo(outer[i]!.x, outer[i]!.y)
  ctx.stroke()
  ctx.restore()
}

/** 風格化緋紅玫瑰花瓣／菱形花瓣（浪客決鬥＆華爾滋用） */
function drawRosePetal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rot: number,
  pal: Palette,
  alpha: number,
): void {
  if (alpha <= 0.01 || size <= 1) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)

  const trace = (sc: number) => {
    const r = size * sc
    ctx.beginPath()
    ctx.moveTo(r * 1.1, 0)
    ctx.quadraticCurveTo(r * 0.25, -r * 0.78, -r * 0.95, 0)
    ctx.quadraticCurveTo(r * 0.25, r * 0.78, r * 1.1, 0)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.85)
  ctx.fillStyle = pal.ink
  trace(1.22)
  ctx.fill()

  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  const g = ctx.createLinearGradient(-size, 0, size, 0)
  g.addColorStop(0, pal.secondary)
  g.addColorStop(0.65, pal.primary)
  g.addColorStop(1, pal.accent)
  ctx.fillStyle = g
  trace(1)
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.78)
  ctx.fillStyle = pal.core
  trace(0.45)
  ctx.fill()

  ctx.restore()
}

/** 暗蝕黑日／永夜新月蝕盤（幽影遊俠＆暗影武僧用） */
function drawEclipseDisk(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  pal: Palette,
  alpha: number,
): void {
  if (alpha <= 0.01 || radius <= 2) return
  const r = safeR(radius)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)

  // 外環紫靛熾光日冕
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.85)
  const corona = ctx.createRadialGradient(0, 0, safeR(r * 0.65), 0, 0, safeR(r * 1.55))
  corona.addColorStop(0, pal.core)
  corona.addColorStop(0.32, pal.primary)
  corona.addColorStop(0.7, pal.secondary)
  corona.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = corona
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 1.55), 0, Math.PI * 2)
  ctx.fill()

  // 深墨蝕核
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  ctx.fillStyle = pal.ink
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 0.92), 0, Math.PI * 2)
  ctx.fill()

  // 外緣銳利新月光弧
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = pal.core
  ctx.lineWidth = Math.max(1.6, r * 0.1)
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 0.94), -Math.PI * 0.45, Math.PI * 0.55)
  ctx.stroke()

  ctx.restore()
}

/** 沉默封印 X 紅墨／暗墨十字印（喉刃襲殺／無聲絕命絞／封喉暗掌用） */
function drawSilenceX(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  rot: number,
  pal: Palette,
  alpha: number,
  lineW = 4.2,
): void {
  if (alpha <= 0.01 || size <= 2) return
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)

  drawBeamLine(ctx, -size, -size, size, size, lineW, pal, alpha)
  drawBeamLine(ctx, size, -size, -size, size, lineW, pal, alpha)

  ctx.restore()
}

/** 發光氣功掌印／暗影掌印輪廓（朝向 +X 或正面對敵蓋印） */
function drawEnergyPalm(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  scale: number,
  pal: Palette,
  alpha: number,
  isShadow = false,
): void {
  if (alpha <= 0.01 || scale <= 0.08) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(scale, scale)

  const fingers: { x0: number; y0: number; x1: number; y1: number; w: number }[] = [
    // 拇指
    { x0: -4, y0: 9, x1: 6, y1: 18, w: 4.2 },
    // 食指
    { x0: 4, y0: 6, x1: 21, y1: 10, w: 3.8 },
    // 中指
    { x0: 6, y0: 1, x1: 25, y1: 1, w: 4.0 },
    // 無名指
    { x0: 5, y0: -5, x1: 22, y1: -7, w: 3.7 },
    // 小指
    { x0: 2, y0: -10, x1: 16, y1: -14, w: 3.2 },
  ]

  const drawLayer = (
    fillCol: string,
    strokeCol: string,
    pad: number,
    comp: GlobalCompositeOperation,
    a: number,
  ) => {
    ctx.globalCompositeOperation = comp
    ctx.globalAlpha = Math.min(1, a)
    ctx.fillStyle = fillCol
    ctx.strokeStyle = strokeCol
    ctx.lineCap = 'round'

    // 掌心橢圓
    ctx.beginPath()
    ctx.ellipse(-2, 0, safeR(11 + pad), safeR(11.5 + pad), 0, 0, Math.PI * 2)
    ctx.fill()

    // 五指發散
    for (let i = 0; i < fingers.length; i++) {
      const f = fingers[i]!
      ctx.lineWidth = Math.max(1.2, f.w + pad * 2)
      ctx.beginPath()
      ctx.moveTo(f.x0, f.y0)
      ctx.lineTo(f.x1, f.y1)
      ctx.stroke()
    }
  }

  // 1) 深墨厚實輪廓
  drawLayer(pal.ink, pal.ink, 3.0, 'source-over', alpha * 0.92)
  // 2) 高飽和主色氣勁／暗影掌體
  drawLayer(
    isShadow ? pal.secondary : pal.primary,
    isShadow ? pal.primary : pal.primary,
    0.8,
    'source-over',
    alpha * 0.94,
  )
  // 3) 熾白經脈高光核心
  drawLayer(pal.core, pal.core, -1.1, 'lighter', alpha * (isShadow ? 0.72 : 0.92))

  // 掌心內氣旋環
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.strokeStyle = isShadow ? pal.accent : pal.core
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.arc(-2, 0, safeR(5.5), 0, Math.PI * 2)
  ctx.stroke()

  ctx.restore()
}

// ---------------- 初始化（箭雨／蒺藜箭預構彈道） ----------------

function populatePinningMeteors(
  sp: MartialRenderHost,
  fromX: number,
  fromY: number,
  tgts: Pt[],
  cw: number,
  ch: number,
  unitR: number,
  s: number,
  rand: (seed: number) => number,
  count: number,
): void {
  const c = getCentroid(tgts)
  const dirSign = c.x >= fromX ? -1 : 1
  for (let i = 0; i < count; i++) {
    const base = tgts[i % tgts.length]!
    const ang = (i * Math.PI * 2) / count + (rand(sp.seed + i * 9.7) - 0.5) * 0.35
    const dist = unitR * (0.45 + rand(sp.seed + i * 13.3) * 0.72)
    const tx = base.x + Math.cos(ang) * dist
    const ty = base.y + Math.sin(ang) * dist * 0.68
    const startT = 0.02 + (i / count) * 0.18
    const hitT = Math.min(0.42, startT + 0.22)
    sp.meteors.push({
      tx,
      ty,
      sx: fromX + dirSign * (cw * 0.04) + (rand(sp.seed + i * 5.1) - 0.5) * unitR * 0.6,
      sy: Math.min(fromY, ty - ch * 0.26) - rand(sp.seed + i * 7.3) * unitR,
      startT,
      hitT,
      size: (24 + rand(sp.seed + i * 11.1) * 7) * s,
      exploded: false,
    })
  }
}

function populateNightmareMeteors(
  sp: MartialRenderHost,
  tgts: Pt[],
  ch: number,
  unitR: number,
  s: number,
  rand: (seed: number) => number,
  count: number,
): void {
  const c = getCentroid(tgts)
  const riftY = Math.max(ch * 0.1, c.y - unitR * 2.6)
  for (let i = 0; i < count; i++) {
    const base = tgts[i % tgts.length]!
    const ang = rand(sp.seed + i * 17.3) * Math.PI * 2
    const spread = unitR * (0.1 + rand(sp.seed + i * 21.1) * 0.95)
    const tx = base.x + Math.cos(ang) * spread
    const ty = base.y + Math.sin(ang) * spread * 0.72
    const sx = c.x + (rand(sp.seed + i * 8.9) - 0.5) * unitR * 2.4
    const sy = riftY + (rand(sp.seed + i * 6.1) - 0.5) * unitR * 0.35
    const startT = 0.12 + (i / count) * 0.44 + rand(sp.seed + i * 4.3) * 0.04
    sp.meteors.push({
      tx,
      ty,
      sx,
      sy,
      startT,
      hitT: Math.min(0.84, startT + 0.18),
      size: (26 + rand(sp.seed + i * 13.7) * 9) * s,
      exploded: false,
    })
  }
}

export function initShadowHunterMonkVfx(
  sp: MartialRenderHost,
  spec: SubclassVfxSpec,
  cw: number,
  ch: number,
  h: MartialRenderHelpers,
): void {
  sp.burstFlags = sp.burstFlags ?? {}
  const W = Math.max(100, cw || 720)
  const H = Math.max(100, ch || 420)
  const fromX = (sp.ev.fromX / 100) * W
  const fromY = (sp.ev.fromY / 100) * H
  const tgts =
    sp.ev.targets.length > 0
      ? sp.ev.targets.map((p) => ({ x: (p.x / 100) * W, y: (p.y / 100) * H }))
      : [{ x: fromX, y: fromY }]
  const unitR = Math.max(26, Math.min(W, H) * 0.085)
  const s = Math.max(1, unitR / 44)

  if (spec.preset === 'hunter_precision_volley' && spec.variant === 'pinning_net') {
    const count = Math.max(6, Math.min(10, spec.count ?? 7))
    populatePinningMeteors(sp, fromX, fromY, tgts, W, H, unitR, s, h.rand, count)
  } else if (spec.preset === 'umbral_nightmare_barrage' && spec.variant === 'nightmare_volley') {
    const count = Math.max(10, Math.min(16, spec.count ?? (sp.ev.crit ? 14 : 11)))
    populateNightmareMeteors(sp, tgts, H, unitR, s, h.rand, count)
  }
}

// ---------------- 6) 遊俠・獵人（hunter_precision_volley） ----------------

function renderHunterPrecisionVolley(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, cw, ch, t, fromX, fromY, h } = rc
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const uR = safeR(rc.unitR || 36)
  const s = Math.max(0.6, rc.s || 1)
  const flags = (sp.burstFlags ??= {})
  const variant = spec.variant || 'horde_breaker'

  if (variant === 'pinning_net') {
    if (sp.meteors.length === 0) {
      populatePinningMeteors(
        sp,
        fromX,
        fromY,
        tgts,
        cw || 720,
        ch || 420,
        uR,
        s,
        h.rand,
        Math.max(6, spec.count ?? 7),
      )
    }

    // 1) 拋物線箭雨落釘
    for (let i = 0; i < sp.meteors.length; i++) {
      const m = sp.meteors[i]!
      if (t < m.startT) continue
      const u = h.clamp((t - m.startT) / Math.max(0.06, m.hitT - m.startT), 0, 1)
      const mid: Pt = {
        x: (m.sx + m.tx) * 0.5,
        y: Math.min(m.sy, m.ty) - uR * 1.15,
      }
      const p0: Pt = { x: m.sx, y: m.sy }
      const p2: Pt = { x: m.tx, y: m.ty }

      if (u < 1) {
        const cur = quadBezier(p0, mid, p2, u)
        const prev = quadBezier(p0, mid, p2, Math.max(0, u - 0.16))
        const tan = quadBezierTangent(p0, mid, p2, u)
        const ang = safeAngle(tan.x, tan.y, Math.PI * 0.5)
        drawBeamLine(ctx, prev.x, prev.y, cur.x, cur.y, 3.2 * s, pal, 0.86)
        drawArrow(ctx, cur.x, cur.y, ang, m.size, 3.4 * s, pal, 0.98)
      } else {
        if (!m.exploded) {
          m.exploded = true
          h.burstParticles(m.tx, m.ty, 5, t, {
            speedMin: 1.2 * s,
            speedMax: 3.4 * s,
            sizeMin: 2 * s,
            sizeMax: 4.2 * s,
            colors: [pal.primary, pal.accent, pal.core],
            lifeMin: 0.18,
            lifeMax: 0.34,
            shape: 'spark',
            drag: 0.9,
          })
        }
        // 插地尾羽殘影與小釘環
        const fade = h.clamp(1 - (t - m.hitT) / 0.58, 0, 1)
        if (fade > 0.02) {
          const hitAng = safeAngle(m.tx - mid.x, m.ty - mid.y, Math.PI * 0.45)
          drawArrow(ctx, m.tx, m.ty, hitAng, m.size * 0.72, 2.6 * s, pal, fade * 0.85)
          h.drawShockRing(ctx, m.tx, m.ty, safeR(uR * (0.14 + (1 - fade) * 0.32)), 2 * s, pal.accent, fade * 0.75, 0.68)
        }
      }
    }

    // 2) 展開發光荊棘捕網＋金屬蒺藜星芒
    if (t >= 0.28) {
      const unfold = h.easeOutCubic(h.clamp((t - 0.28) / 0.22, 0, 1))
      const fade = t < 0.78 ? 1 : h.clamp(1 - (t - 0.78) / 0.22, 0, 1)
      const alpha = unfold * fade
      const c = getCentroid(tgts)

      let maxSpread = 0
      for (let i = 0; i < tgts.length; i++) {
        maxSpread = Math.max(maxSpread, Math.hypot(tgts[i]!.x - c.x, tgts[i]!.y - c.y))
      }
      const netR = safeR(Math.min(uR * 2.6, Math.max(uR * 1.48, maxSpread + uR * 0.78)) * unfold)

      burstOnce(flags, 'pinning_web_snap', () => {
        h.triggerShakeOnce(0.36, 0.85)
        h.burstParticles(c.x, c.y, 14, t, {
          speedMin: 1.8 * s,
          speedMax: 4.8 * s,
          sizeMin: 2.5 * s,
          sizeMax: 5.2 * s,
          colors: [pal.primary, pal.secondary, pal.core],
          lifeMin: 0.25,
          lifeMax: 0.46,
          shape: 'diamond',
          drag: 0.92,
        })
      })

      ctx.save()
      ctx.translate(c.x, c.y)
      ctx.scale(1, 0.68)

      const spokes = 8
      const drawNetGeometry = (strokeCol: string, lw: number, comp: GlobalCompositeOperation, a: number) => {
        ctx.globalCompositeOperation = comp
        ctx.globalAlpha = Math.min(1, a)
        ctx.strokeStyle = strokeCol
        ctx.lineWidth = lw

        // 同心網環（3 層）
        for (let ring = 1; ring <= 3; ring++) {
          const rr = safeR((netR * ring) / 3)
          ctx.beginPath()
          for (let i = 0; i <= spokes; i++) {
            const ang = (i * Math.PI * 2) / spokes
            const px = Math.cos(ang) * rr
            const py = Math.sin(ang) * rr
            if (i === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.stroke()
        }

        // 徑向錨繩＋交叉斜網線
        for (let i = 0; i < spokes; i++) {
          const ang = (i * Math.PI * 2) / spokes
          const nextAng = ((i + 1) * Math.PI * 2) / spokes
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(Math.cos(ang) * netR, Math.sin(ang) * netR)
          ctx.stroke()

          // 交叉斜拉索
          ctx.beginPath()
          ctx.moveTo(Math.cos(ang) * netR * 0.34, Math.sin(ang) * netR * 0.34)
          ctx.lineTo(Math.cos(nextAng) * netR * 0.68, Math.sin(nextAng) * netR * 0.68)
          ctx.moveTo(Math.cos(ang) * netR * 0.68, Math.sin(ang) * netR * 0.68)
          ctx.lineTo(Math.cos(nextAng) * netR, Math.sin(nextAng) * netR)
          ctx.stroke()

          // 荊棘倒刺
          const thornR = netR * 0.56
          const tx = Math.cos(ang) * thornR
          const ty = Math.sin(ang) * thornR
          const perp = ang + Math.PI * 0.5
          ctx.beginPath()
          ctx.moveTo(tx - Math.cos(perp) * 5 * s, ty - Math.sin(perp) * 5 * s)
          ctx.lineTo(tx + Math.cos(perp) * 5 * s, ty + Math.sin(perp) * 5 * s)
          ctx.stroke()
        }

        // 外圍張力圓環
        ctx.beginPath()
        ctx.arc(0, 0, safeR(netR * 1.02), 0, Math.PI * 2)
        ctx.stroke()
      }

      drawNetGeometry(pal.ink, 4.4 * s, 'source-over', alpha * 0.88)
      drawNetGeometry(pal.primary, 2.2 * s, 'source-over', alpha * 0.96)
      drawNetGeometry(pal.core, 1.05 * s, 'lighter', alpha * 0.78)
      ctx.restore()

      // 金屬蒺藜星芒閃光（外圈與中心節點）
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI * 2) / 8 + 0.2
        const gx = c.x + Math.cos(ang) * netR * 0.88
        const gy = c.y + Math.sin(ang) * netR * 0.88 * 0.68
        const pulse = 0.72 + 0.28 * Math.sin(t * 24 + i * 1.7)
        drawStarFlare(ctx, gx, gy, safeR(11 * s * pulse), safeR(2.6 * s), 4, t * 2.5 + i, pal, alpha * 0.95)
      }
      drawStarFlare(ctx, c.x, c.y, safeR(16 * s), safeR(4 * s), 4, -t * 2, pal, alpha)
    }
    return
  }

  if (variant === 'colossus_barrage') {
    const primaryTarget = tgts[0]!
    const aimAng = safeAngle(primaryTarget.x - fromX, primaryTarget.y - fromY, 0)
    const perpX = -Math.sin(aimAng)
    const perpY = Math.cos(aimAng)
    const count = Math.max(6, Math.min(8, spec.count ?? 6))

    // 1) 6 連珠高初速破甲磁軌箭（t = 0.05..0.75）
    for (let i = 0; i < count; i++) {
      const target = tgts[i % tgts.length]!
      const t0 = 0.05 + i * 0.092
      const dur = 0.145
      const hitT = t0 + dur
      if (t < t0) continue

      const laneOff = ((i % 3) - 1) * uR * 0.16
      const sx = fromX + perpX * laneOff
      const sy = fromY + perpY * laneOff
      const tx = target.x + perpX * laneOff * 0.45
      const ty = target.y + perpY * laneOff * 0.45
      const segAng = safeAngle(tx - sx, ty - sy, aimAng)

      if (t <= hitT + 0.16) {
        const u = h.clamp((t - t0) / dur, 0, 1)
        const tailU = h.clamp(u - 0.55, 0, 1)
        const fade = t <= hitT ? 1 : h.clamp(1 - (t - hitT) / 0.16, 0, 1)

        const hx = sx + (tx - sx) * u
        const hy = sy + (ty - sy) * u
        const bx = sx + (tx - sx) * tailU
        const by = sy + (ty - sy) * tailU

        // 漸細高速光尾
        drawBeamLine(ctx, bx, by, hx, hy, (5.2 + (i / count) * 2.2) * s, pal, fade * 0.95)

        // 螺旋破風氣環
        for (let rIdx = 0; rIdx < 2; rIdx++) {
          const ru = h.clamp(u - 0.12 - rIdx * 0.18, 0, 1)
          const rx = sx + (tx - sx) * ru
          const ry = sy + (ty - sy) * ru
          const rr = safeR((11 + rIdx * 6 + (1 - fade) * 8) * s)
          drawWindSpiralRing(ctx, rx, ry, segAng, rr, 2.2 * s, pal, fade * (0.9 - rIdx * 0.25))
        }

        if (u < 1) {
          drawArrow(ctx, hx, hy, segAng, 36 * s, 4.4 * s, pal, 1)
        }
      }

      if (t >= hitT) {
        burstOnce(flags, `cb_hit_${i}`, () => {
          h.emitShake(spec.shakePx * 0.36)
          h.burstParticles(tx, ty, 8, t, {
            speedMin: 2.2 * s,
            speedMax: 6.2 * s,
            sizeMin: 2.2 * s,
            sizeMax: 4.8 * s,
            colors: [pal.primary, pal.accent, pal.core],
            lifeMin: 0.16,
            lifeMax: 0.34,
            shape: 'spark',
            dirAngle: segAng,
            spread: 1.35,
            drag: 0.91,
          })
        })

        const hitFade = h.clamp(1 - (t - hitT) / 0.22, 0, 1)
        if (hitFade > 0.02) {
          drawStarFlare(
            ctx,
            tx,
            ty,
            safeR((24 + i * 3) * s * (1.2 - hitFade * 0.35)),
            safeR(5.5 * s),
            4,
            segAng + i * 0.4,
            pal,
            hitFade,
          )
        }
      }
    }

    // 2) 終結破甲馬赫震盪錐＋超巨星芒爆裂（t = 0.66..1.00）
    if (t >= 0.66) {
      const u = h.easeOutCubic(h.clamp((t - 0.66) / 0.34, 0, 1))
      const fade = h.clamp(1 - (t - 0.72) / 0.28, 0, 1)

      burstOnce(flags, 'cb_finale', () => {
        h.triggerShakeOnce(0.68, 1.35)
        h.burstParticles(primaryTarget.x, primaryTarget.y, 26, t, {
          speedMin: 3.2 * s,
          speedMax: 9.2 * s,
          sizeMin: 3 * s,
          sizeMax: 6.8 * s,
          colors: [pal.primary, pal.secondary, pal.accent, pal.core],
          lifeMin: 0.24,
          lifeMax: 0.52,
          shape: 'diamond',
          dirAngle: aimAng,
          spread: 1.2,
          drag: 0.92,
        })
      })

      drawGroundFissures(
        ctx,
        primaryTarget.x,
        primaryTarget.y,
        safeR(uR * (0.9 + u * 1.15)),
        7,
        sp.seed + 31,
        pal,
        fade * 0.85,
      )

      // 貫穿震盪錐（3 層前推破風環＋圓錐外張衝擊線）
      for (let w = 0; w < 3; w++) {
        const dist = uR * (0.35 + u * (1.35 + w * 0.42))
        const wx = primaryTarget.x + Math.cos(aimAng) * dist
        const wy = primaryTarget.y + Math.sin(aimAng) * dist
        const wr = safeR(uR * (0.36 + u * (0.58 + w * 0.24)))
        drawWindSpiralRing(ctx, wx, wy, aimAng, wr, (4.0 - w * 0.8) * s, pal, fade * (0.95 - w * 0.2), 0.32)
      }

      // 破甲錐兩翼衝擊光線
      for (const side of [-1, 1]) {
        const wingAng = aimAng + side * 0.42
        const ex = primaryTarget.x + Math.cos(wingAng) * uR * (0.9 + u * 1.55)
        const ey = primaryTarget.y + Math.sin(wingAng) * uR * (0.9 + u * 1.55)
        drawBeamLine(ctx, primaryTarget.x, primaryTarget.y, ex, ey, 4.4 * s * fade, pal, fade * 0.92)
      }

      h.drawGlowOrb(
        ctx,
        primaryTarget.x,
        primaryTarget.y,
        safeR(uR * (0.65 + u * 0.65)),
        pal.core,
        pal.primary,
        pal.secondary,
        fade * 0.9,
      )
      drawStarFlare(
        ctx,
        primaryTarget.x,
        primaryTarget.y,
        safeR(uR * (1.45 + u * 0.7)),
        safeR(uR * 0.24),
        8,
        aimAng + u * 0.8,
        pal,
        fade,
      )
    }
    return
  }

  // 預設：horde_breaker（破群雙矢）
  const c = getCentroid(tgts)
  const splitPt: Pt = {
    x: fromX + (c.x - fromX) * 0.38,
    y: fromY + (c.y - fromY) * 0.38,
  }
  const mainAng = safeAngle(splitPt.x - fromX, splitPt.y - fromY, 0)
  const perpX = -Math.sin(mainAng)
  const perpY = Math.cos(mainAng)

  // Phase 1: 雙矢齊發至分裂點（0.00..0.28）
  if (t <= 0.38) {
    const u = h.clamp(t / 0.26, 0, 1)
    const fade = t <= 0.26 ? 1 : h.clamp(1 - (t - 0.26) / 0.12, 0, 1)

    burstOnce(flags, 'hb_launch', () => {
      h.burstParticles(fromX, fromY, 8, t, {
        speedMin: 1.4 * s,
        speedMax: 4.2 * s,
        sizeMin: 2 * s,
        sizeMax: 4.2 * s,
        colors: [pal.primary, pal.accent, pal.core],
        lifeMin: 0.18,
        lifeMax: 0.32,
        shape: 'spark',
        dirAngle: mainAng,
        spread: 0.65,
      })
    })

    for (const side of [-1, 1]) {
      const off = side * 6 * s
      const ax = fromX + (splitPt.x - fromX) * u + perpX * off
      const ay = fromY + (splitPt.y - fromY) * u + perpY * off
      const tx0 = fromX + (splitPt.x - fromX) * Math.max(0, u - 0.5) + perpX * off
      const ty0 = fromY + (splitPt.y - fromY) * Math.max(0, u - 0.5) + perpY * off
      drawBeamLine(ctx, tx0, ty0, ax, ay, 3.4 * s, pal, fade * 0.9)
      if (u < 1) {
        drawArrow(ctx, ax, ay, mainAng, 30 * s, 3.6 * s, pal, fade)
      }
    }
  }

  // Phase 2: 空中動態分岔射向所有目標（0.24..0.64）
  if (t >= 0.24) {
    burstOnce(flags, 'hb_split', () => {
      h.burstParticles(splitPt.x, splitPt.y, 10, t, {
        speedMin: 1.5 * s,
        speedMax: 4.5 * s,
        sizeMin: 2.2 * s,
        sizeMax: 4.5 * s,
        colors: [pal.accent, pal.primary, pal.core],
        lifeMin: 0.18,
        lifeMax: 0.35,
        shape: 'diamond',
      })
    })

    const splitFade = h.clamp(1 - (t - 0.24) / 0.22, 0, 1)
    if (splitFade > 0.02) {
      drawStarFlare(ctx, splitPt.x, splitPt.y, safeR(22 * s * splitFade), safeR(5 * s), 4, t * 6, pal, splitFade)
      h.drawShockRing(ctx, splitPt.x, splitPt.y, safeR(uR * (0.2 + (1 - splitFade) * 0.55)), 2.2 * s, pal.accent, splitFade)
    }

    // 若僅單一目標，刻意分裂成左右雙弧夾擊該目標，強化「破群雙矢」感
    const branches: { target: Pt; curveSign: number }[] =
      tgts.length === 1
        ? [
            { target: tgts[0]!, curveSign: -1 },
            { target: tgts[0]!, curveSign: 1 },
          ]
        : tgts.map((pt, idx) => ({ target: pt, curveSign: idx % 2 === 0 ? -1 : 1 }))

    const u = h.clamp((t - 0.24) / 0.28, 0, 1)
    const trailFade = t <= 0.52 ? 1 : h.clamp(1 - (t - 0.52) / 0.2, 0, 1)

    for (let i = 0; i < branches.length; i++) {
      const b = branches[i]!
      const bAng = safeAngle(b.target.x - splitPt.x, b.target.y - splitPt.y, mainAng)
      const bDist = Math.hypot(b.target.x - splitPt.x, b.target.y - splitPt.y)
      const bow = Math.max(uR * 0.55, bDist * 0.22) * b.curveSign
      const ctrl: Pt = {
        x: (splitPt.x + b.target.x) * 0.5 - Math.sin(bAng) * bow,
        y: (splitPt.y + b.target.y) * 0.5 + Math.cos(bAng) * bow,
      }

      if (trailFade > 0.02) {
        const segs = 7
        const uStart = Math.max(0, u - 0.58)
        for (let k = 0; k < segs; k++) {
          const ua = uStart + ((u - uStart) * k) / segs
          const ub = uStart + ((u - uStart) * (k + 1)) / segs
          const pa = quadBezier(splitPt, ctrl, b.target, ua)
          const pb = quadBezier(splitPt, ctrl, b.target, ub)
          drawBeamLine(ctx, pa.x, pa.y, pb.x, pb.y, (1.6 + (k / segs) * 2.8) * s, pal, trailFade * 0.9)
        }
      }

      if (u < 1) {
        const cur = quadBezier(splitPt, ctrl, b.target, u)
        const tan = quadBezierTangent(splitPt, ctrl, b.target, u)
        const a = safeAngle(tan.x, tan.y, bAng)
        drawArrow(ctx, cur.x, cur.y, a, 31 * s, 3.8 * s, pal, 1)
      }
    }
  }

  // Phase 3: 獵手菱形標記鎖定＋穿透星芒爆裂（0.50..1.00）
  if (t >= 0.5) {
    const u = h.easeOutCubic(h.clamp((t - 0.5) / 0.22, 0, 1))
    const fade = t < 0.78 ? 1 : h.clamp(1 - (t - 0.78) / 0.22, 0, 1)

    burstOnce(flags, 'hb_impact', () => {
      h.triggerShakeOnce(0.52, 0.9)
      for (let i = 0; i < tgts.length; i++) {
        const tg = tgts[i]!
        h.burstParticles(tg.x, tg.y, 12, t, {
          speedMin: 2 * s,
          speedMax: 5.5 * s,
          sizeMin: 2.2 * s,
          sizeMax: 5 * s,
          colors: [pal.primary, pal.accent, pal.core],
          lifeMin: 0.2,
          lifeMax: 0.42,
          shape: 'spark',
          drag: 0.91,
        })
      }
    })

    for (let i = 0; i < tgts.length; i++) {
      const tg = tgts[i]!
      const lockR = safeR(uR * (1.28 - u * 0.36))
      // 4 邊菱形獵手印記鎖定環
      drawRunicRing(ctx, tg.x, tg.y, lockR, Math.PI * 0.25 + u * 0.4, 4, pal, fade * 0.96, 0.86, 2.5 * s)
      h.drawShockRing(ctx, tg.x, tg.y, safeR(uR * (0.35 + u * 0.95)), 2.8 * s, pal.primary, fade * 0.85, 0.82)
      drawStarFlare(
        ctx,
        tg.x,
        tg.y,
        safeR(uR * (0.92 * (1 - u * 0.28))),
        safeR(uR * 0.16),
        4,
        Math.PI * 0.25,
        pal,
        fade,
      )
    }
  }
}

// ---------------- 7) 遊俠・幽影行者（umbral_nightmare_barrage） ----------------

function renderUmbralNightmareBarrage(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, ch, t, fromX, fromY, h } = rc
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const uR = safeR(rc.unitR || 36)
  const s = Math.max(0.6, rc.s || 1)
  const flags = (sp.burstFlags ??= {})
  const variant = spec.variant || 'umbral_shot'

  if (variant === 'shadow_veil') {
    const dest = tgts[0]!
    const sameSpot = Math.hypot(dest.x - fromX, dest.y - fromY) < uR * 0.35
    const aimAng = safeAngle(dest.x - fromX, dest.y - fromY, 0)

    // Phase 1: 施法者周身墨紫漩渦＋暗影飛羽弧（0.00..0.58）
    if (t <= 0.62) {
      const u = h.clamp(t / 0.56, 0, 1)
      const fade = t < 0.35 ? h.clamp(t / 0.12, 0, 1) : h.clamp(1 - (t - 0.35) / 0.27, 0, 1)

      burstOnce(flags, 'sv_origin', () => {
        h.burstParticles(fromX, fromY, 14, t, {
          speedMin: 1.5 * s,
          speedMax: 4.4 * s,
          sizeMin: 3 * s,
          sizeMax: 6.5 * s,
          colors: [pal.ink, pal.primary, pal.secondary, pal.core],
          lifeMin: 0.24,
          lifeMax: 0.48,
          shape: 'smoke',
          drag: 0.93,
        })
      })

      drawEclipseDisk(ctx, fromX, fromY, safeR(uR * (0.62 - u * 0.22)), t * 4, pal, fade * 0.78)
      for (let k = 0; k < 3; k++) {
        const ang0 = t * (5.2 + k * 1.4) + (k * Math.PI * 2) / 3
        const rad = safeR(uR * (1.15 - u * 0.42 + k * 0.14))
        drawTripleArc(ctx, fromX, fromY, rad, ang0, ang0 + Math.PI * 1.05, (4.2 - k * 0.7) * s, pal, fade * 0.9, 0.7)
      }

      // 漂浮彎曲暗影羽弧
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6 + t * 2.8
        const dist = uR * (0.45 + u * 1.15)
        const fx = fromX + Math.cos(ang) * dist
        const fy = fromY + Math.sin(ang) * dist * 0.76
        drawCrescentArc(ctx, fx, fy, safeR(13 * s), ang - 0.9, ang + 0.9, 5.2 * s, pal, fade * 0.92, 0.9)
      }
    }

    // Phase 2: 幽靈相移絲帶（原點→終點，0.16..0.76）
    if (!sameSpot && t >= 0.16 && t <= 0.78) {
      const u = h.easeOutCubic(h.clamp((t - 0.16) / 0.36, 0, 1))
      const fade = t < 0.52 ? 1 : h.clamp(1 - (t - 0.52) / 0.26, 0, 1)
      const dist = Math.hypot(dest.x - fromX, dest.y - fromY)
      const perpX = -Math.sin(aimAng)
      const perpY = Math.cos(aimAng)

      // 雙條 S 形幽靈相移絲帶
      for (const side of [-1, 1]) {
        const segs = 12
        const pts: Pt[] = []
        for (let i = 0; i <= segs; i++) {
          const p = (i / segs) * u
          const wave = Math.sin(p * Math.PI * 2) * Math.min(uR * 0.65, dist * 0.16) * side
          pts.push({
            x: fromX + (dest.x - fromX) * p + perpX * wave,
            y: fromY + (dest.y - fromY) * p + perpY * wave,
          })
        }
        for (let i = 0; i < pts.length - 1; i++) {
          const w = (2.4 + Math.sin((i / segs) * Math.PI) * 3.8) * s
          drawBeamLine(ctx, pts[i]!.x, pts[i]!.y, pts[i + 1]!.x, pts[i + 1]!.y, w, pal, fade * 0.88)
        }
      }

      // 相移殘影菱芒
      for (let g = 1; g <= 3; g++) {
        const gu = Math.max(0, u - g * 0.16)
        const gx = fromX + (dest.x - fromX) * gu
        const gy = fromY + (dest.y - fromY) * gu
        drawStarFlare(ctx, gx, gy, safeR(15 * s * (1 - g * 0.2)), safeR(4 * s), 4, aimAng, pal, fade * 0.72)
      }
    }

    // Phase 3: 目標位置暗幕再現與飛羽散落（0.45..1.00）
    if (t >= 0.45) {
      const u = h.easeOutCubic(h.clamp((t - 0.45) / 0.55, 0, 1))
      const fade = t < 0.74 ? 1 : h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

      burstOnce(flags, 'sv_dest', () => {
        h.triggerShakeOnce(0.48, 0.75)
        h.burstParticles(dest.x, dest.y, 14, t, {
          speedMin: 1.6 * s,
          speedMax: 4.8 * s,
          sizeMin: 2.5 * s,
          sizeMax: 5.5 * s,
          colors: [pal.primary, pal.secondary, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.45,
          shape: 'diamond',
          drag: 0.92,
        })
      })

      drawRunicRing(ctx, dest.x, dest.y, safeR(uR * (0.55 + u * 0.72)), -t * 3.2, 6, pal, fade * 0.9, 0.68, 2.2 * s)
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6 - t * 2.4
        const rad = uR * (0.35 + u * 1.15)
        const fx = dest.x + Math.cos(ang) * rad
        const fy = dest.y + Math.sin(ang) * rad * 0.74
        drawCrescentArc(ctx, fx, fy, safeR(14 * s), ang - 0.85, ang + 0.85, 5.5 * s, pal, fade * 0.9, 0.85)
      }
      drawStarFlare(ctx, dest.x, dest.y, safeR(uR * 0.75 * fade), safeR(uR * 0.14), 4, t * 2, pal, fade)
    }
    return
  }

  if (variant === 'nightmare_volley') {
    const c = getCentroid(tgts)
    const H = Math.max(200, ch || 420)
    if (sp.meteors.length === 0) {
      populateNightmareMeteors(sp, tgts, H, uR, s, h.rand, Math.max(10, spec.count ?? 12))
    }

    const riftY = Math.max(H * 0.1, c.y - uR * 2.6)

    // Phase 1: 頭頂暗月裂空隙（0.00..0.92）
    const riftOpen = h.easeOutCubic(h.clamp(t / 0.18, 0, 1))
    const riftClose = t < 0.72 ? 1 : h.clamp(1 - (t - 0.72) / 0.24, 0, 1)
    const riftA = riftOpen * riftClose
    if (riftA > 0.02) {
      drawEclipseDisk(ctx, c.x, riftY, safeR(uR * 0.88 * riftOpen), t * 1.4, pal, riftA * 0.95)
      const riftSpan = uR * 2.15 * riftOpen
      drawBeamLine(ctx, c.x - riftSpan, riftY, c.x + riftSpan, riftY, 5.8 * s * riftA, pal, riftA * 0.92)
      drawTripleArc(
        ctx,
        c.x,
        riftY,
        safeR(uR * 1.38 * riftOpen),
        Math.PI * 0.12,
        Math.PI * 0.88,
        4.2 * s,
        pal,
        riftA * 0.85,
        0.42,
      )
    }

    // Phase 2: 10+ 紫靛影箭自裂隙傾瀉而下
    for (let i = 0; i < sp.meteors.length; i++) {
      const m = sp.meteors[i]!
      if (t < m.startT) continue
      const u = h.clamp((t - m.startT) / Math.max(0.06, m.hitT - m.startT), 0, 1)
      const ang = safeAngle(m.tx - m.sx, m.ty - m.sy, Math.PI * 0.5)

      if (u < 1) {
        const curX = m.sx + (m.tx - m.sx) * u
        const curY = m.sy + (m.ty - m.sy) * u
        const tailU = Math.max(0, u - 0.42)
        const bx = m.sx + (m.tx - m.sx) * tailU
        const by = m.sy + (m.ty - m.sy) * tailU
        drawBeamLine(ctx, bx, by, curX, curY, 3.6 * s, pal, 0.9)
        drawArrow(ctx, curX, curY, ang, m.size, 3.6 * s, pal, 1)
      } else {
        if (!m.exploded) {
          m.exploded = true
          h.burstParticles(m.tx, m.ty, 7, t, {
            speedMin: 1.6 * s,
            speedMax: 4.8 * s,
            sizeMin: 2.2 * s,
            sizeMax: 4.8 * s,
            colors: [pal.primary, pal.secondary, pal.core],
            lifeMin: 0.18,
            lifeMax: 0.36,
            shape: 'diamond',
            drag: 0.91,
          })
        }
        const fade = h.clamp(1 - (t - m.hitT) / 0.28, 0, 1)
        if (fade > 0.02) {
          drawStarFlare(ctx, m.tx, m.ty, safeR(18 * s * fade), safeR(3.6 * s), 4, ang, pal, fade)
          h.drawShockRing(ctx, m.tx, m.ty, safeR(uR * (0.18 + (1 - fade) * 0.52)), 2.2 * s, pal.primary, fade * 0.85, 0.66)
        }
      }
    }

    // Phase 3: 蔓生夢魘暗影觸鬚＋恐懼符印環（0.34..1.00）
    if (t >= 0.34) {
      const u = h.easeOutCubic(h.clamp((t - 0.34) / 0.3, 0, 1))
      const fade = t < 0.74 ? 1 : h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

      burstOnce(flags, 'nv_fear_burst', () => {
        h.triggerShakeOnce(0.42, 1.3)
        h.burstParticles(c.x, c.y, 22, t, {
          speedMin: 2.2 * s,
          speedMax: 6.8 * s,
          sizeMin: 3 * s,
          sizeMax: 6.4 * s,
          colors: [pal.ink, pal.primary, pal.secondary, pal.core],
          lifeMin: 0.28,
          lifeMax: 0.55,
          shape: 'smoke',
          drag: 0.92,
        })
      })

      drawGroundFissures(ctx, c.x, c.y, safeR(uR * (1.2 + u * 1.15)), 8, sp.seed + 19, pal, fade * 0.82)
      drawRunicRing(ctx, c.x, c.y, safeR(uR * (1.1 + u * 0.85)), -t * 1.8, 5, pal, fade * 0.95, 0.66, 2.8 * s)

      // 8 條扭動蔓生暗影觸鬚
      const tendrils = 8
      for (let i = 0; i < tendrils; i++) {
        const baseAng = (i * Math.PI * 2) / tendrils + 0.15
        const reach = uR * (0.65 + u * 1.55)
        const sway = Math.sin(t * 10 + i * 1.9) * uR * 0.34
        const p0: Pt = { x: c.x, y: c.y }
        const p1: Pt = {
          x: c.x + Math.cos(baseAng) * reach * 0.52 - Math.sin(baseAng) * sway,
          y: c.y + (Math.sin(baseAng) * reach * 0.52 + Math.cos(baseAng) * sway) * 0.68,
        }
        const p2: Pt = {
          x: c.x + Math.cos(baseAng) * reach,
          y: c.y + Math.sin(baseAng) * reach * 0.68,
        }

        ctx.save()
        ctx.lineCap = 'round'
        const strokeCurve = (col: string, lw: number, comp: GlobalCompositeOperation, a: number) => {
          ctx.globalCompositeOperation = comp
          ctx.globalAlpha = Math.min(1, a)
          ctx.strokeStyle = col
          ctx.lineWidth = lw
          ctx.beginPath()
          ctx.moveTo(p0.x, p0.y)
          ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y)
          ctx.stroke()
        }
        strokeCurve(pal.ink, 5.8 * s * fade, 'source-over', fade * 0.88)
        strokeCurve(pal.primary, 2.8 * s * fade, 'source-over', fade * 0.92)
        strokeCurve(pal.core, 1.1 * s * fade, 'lighter', fade * 0.72)
        ctx.restore()
      }
    }
    return
  }

  // 預設：umbral_shot（幽影狙殺）
  for (let i = 0; i < tgts.length; i++) {
    const tg = tgts[i]!
    const aimAng = safeAngle(tg.x - fromX, tg.y - fromY, 0)

    // Phase 1: 銳利紫黑雷射瞄準線收束鎖定（0.00..0.34）
    if (t <= 0.36) {
      const u = h.easeInQuad(h.clamp(t / 0.32, 0, 1))
      const fade = t <= 0.3 ? 1 : h.clamp(1 - (t - 0.3) / 0.06, 0, 1)
      const width = Math.max(1.4, (4.8 - u * 3.2) * s)
      drawBeamLine(ctx, fromX, fromY, tg.x, tg.y, width, pal, fade * (0.65 + u * 0.35))

      // 收束瞄準括弧環
      const bracketR = safeR(uR * (1.45 - u * 0.85))
      drawTripleArc(ctx, tg.x, tg.y, bracketR, -0.5, 0.5, 2.8 * s, pal, fade * 0.95, 1)
      drawTripleArc(ctx, tg.x, tg.y, bracketR, Math.PI - 0.5, Math.PI + 0.5, 2.8 * s, pal, fade * 0.95, 1)
      drawStarFlare(ctx, tg.x, tg.y, safeR(14 * s * (0.4 + u * 0.7)), safeR(3 * s), 4, Math.PI * 0.25, pal, fade)
    }

    // Phase 2: 虛空狙殺箭高速貫穿（0.30..0.72）
    if (t >= 0.3) {
      const u = h.clamp((t - 0.3) / 0.13, 0, 1)
      const trailFade = t <= 0.43 ? 1 : h.clamp(1 - (t - 0.43) / 0.28, 0, 1)
      const overX = tg.x + Math.cos(aimAng) * uR * 0.95
      const overY = tg.y + Math.sin(aimAng) * uR * 0.95

      if (trailFade > 0.02) {
        const hx = fromX + (overX - fromX) * u
        const hy = fromY + (overY - fromY) * u
        drawBeamLine(ctx, fromX, fromY, hx, hy, 5.4 * s * trailFade, pal, trailFade * 0.95)
        drawWindSpiralRing(
          ctx,
          fromX + (tg.x - fromX) * Math.min(0.85, u),
          fromY + (tg.y - fromY) * Math.min(0.85, u),
          aimAng,
          safeR(uR * 0.45),
          2.6 * s,
          pal,
          trailFade * 0.9,
        )
        if (u < 1) {
          drawArrow(ctx, hx, hy, aimAng, 38 * s, 4.4 * s, pal, 1)
        }
      }
    }

    // Phase 3: 暗蝕致盲環＋擊退衝擊波（0.40..1.00）
    if (t >= 0.4) {
      const u = h.easeOutCubic(h.clamp((t - 0.4) / 0.58, 0, 1))
      const fade = t < 0.72 ? 1 : h.clamp(1 - (t - 0.72) / 0.28, 0, 1)

      burstOnce(flags, `umbral_hit_${i}`, () => {
        if (i === 0) h.triggerShakeOnce(0.42, 1.05)
        h.burstParticles(tg.x, tg.y, 16, t, {
          speedMin: 2.2 * s,
          speedMax: 6.6 * s,
          sizeMin: 2.4 * s,
          sizeMax: 5.4 * s,
          colors: [pal.ink, pal.primary, pal.secondary, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.46,
          shape: 'spark',
          dirAngle: aimAng,
          spread: 1.25,
          drag: 0.91,
        })
      })

      drawEclipseDisk(ctx, tg.x, tg.y, safeR(uR * (0.48 + u * 0.24)), t * 2.4, pal, fade * 0.92)
      drawRunicRing(ctx, tg.x, tg.y, safeR(uR * (0.72 + u * 0.52)), -t * 2.5, 6, pal, fade * 0.9, 0.78, 2.4 * s)

      // 擊退方向衝擊波弧
      for (let w = 0; w < 2; w++) {
        const wr = safeR(uR * (0.55 + u * (1.0 + w * 0.45)))
        drawTripleArc(ctx, tg.x, tg.y, wr, aimAng - 0.78, aimAng + 0.78, (4.2 - w * 1.2) * s, pal, fade * 0.9, 0.85)
      }
      drawStarFlare(ctx, tg.x, tg.y, safeR(uR * 1.05 * (1 - u * 0.4)), safeR(uR * 0.16), 4, aimAng, pal, fade)
    }
  }
}

// ---------------- 8) 遊蕩者・刺客（assassin_crimson_mark） ----------------

function renderAssassinCrimsonMark(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, h } = rc
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const uR = safeR(rc.unitR || 36)
  const s = Math.max(0.6, rc.s || 1)
  const flags = (sp.burstFlags ??= {})
  const variant = spec.variant || 'throat_slit'

  if (variant === 'venom_flask') {
    const c = getCentroid(tgts)
    const dist = Math.hypot(c.x - fromX, c.y - fromY)
    const arcLift = Math.max(uR * 1.65, dist * 0.28)
    const p0: Pt = { x: fromX, y: fromY }
    const p1: Pt = { x: (fromX + c.x) * 0.5, y: Math.min(fromY, c.y) - arcLift }
    const p2: Pt = { x: c.x, y: c.y }

    // Phase 1: 拋物線螢光毒瓶飛擲（0.00..0.30）
    if (t <= 0.31) {
      const u = h.clamp(t / 0.3, 0, 1)
      const cur = quadBezier(p0, p1, p2, u)

      // 飛行軌跡毒液微弧
      const segs = 8
      const uStart = Math.max(0, u - 0.48)
      for (let k = 0; k < segs; k++) {
        const ua = uStart + ((u - uStart) * k) / segs
        const ub = uStart + ((u - uStart) * (k + 1)) / segs
        const pa = quadBezier(p0, p1, p2, ua)
        const pb = quadBezier(p0, p1, p2, ub)
        drawBeamLine(ctx, pa.x, pa.y, pb.x, pb.y, (1.4 + (k / segs) * 2.2) * s, pal, 0.78)
      }

      // 旋轉毒藥燒瓶
      ctx.save()
      ctx.translate(cur.x, cur.y)
      ctx.rotate(u * Math.PI * 4.5)
      const fr = safeR(9.5 * s)

      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = pal.ink
      ctx.beginPath()
      ctx.arc(0, 2 * s, safeR(fr * 1.24), 0, Math.PI * 2)
      ctx.fill()
      ctx.fillRect(-3.6 * s, -fr * 1.35, 7.2 * s, fr * 0.9)

      ctx.fillStyle = pal.primary
      ctx.beginPath()
      ctx.arc(0, 2 * s, fr, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = pal.secondary
      ctx.fillRect(-2.2 * s, -fr * 1.15, 4.4 * s, fr * 0.7)

      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = pal.core
      ctx.beginPath()
      ctx.arc(-2.5 * s, 0, safeR(fr * 0.42), 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // Phase 2: 0.30 碎裂化作腐骨毒霧穹頂＋上升毒環＋腐蝕地陣（0.30..1.00）
    if (t >= 0.3) {
      const u = h.easeOutCubic(h.clamp((t - 0.3) / 0.25, 0, 1))
      const fade = t < 0.76 ? 1 : h.clamp(1 - (t - 0.76) / 0.24, 0, 1)
      const domeR = safeR(uR * (0.65 + u * 1.18))

      burstOnce(flags, 'vf_shatter', () => {
        h.triggerShakeOnce(0.3, 0.92)
        h.burstParticles(c.x, c.y, 18, t, {
          speedMin: 1.8 * s,
          speedMax: 5.4 * s,
          sizeMin: 2.5 * s,
          sizeMax: 6 * s,
          colors: [pal.primary, pal.accent, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.48,
          shape: 'diamond',
          drag: 0.91,
        })
        h.burstParticles(c.x, c.y, 14, t, {
          speedMin: 0.8 * s,
          speedMax: 2.8 * s,
          sizeMin: 7 * s,
          sizeMax: 14 * s,
          colors: [pal.primary, pal.secondary, pal.ink],
          lifeMin: 0.36,
          lifeMax: 0.65,
          shape: 'smoke',
          gravity: -0.05 * s,
          drag: 0.94,
        })
      })

      // 地面腐蝕符文環
      drawRunicRing(ctx, c.x, c.y + uR * 0.12, safeR(domeR * 1.04), t * 1.4, 6, pal, fade * 0.94, 0.62, 2.6 * s)

      // 翻騰毒霧穹頂（外墨底＋內酸綠半透明雲團）
      ctx.save()
      const grad = ctx.createRadialGradient(c.x, c.y - domeR * 0.15, safeR(domeR * 0.1), c.x, c.y, domeR)
      grad.addColorStop(0, pal.core)
      grad.addColorStop(0.38, pal.primary)
      grad.addColorStop(0.78, pal.secondary)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = fade * 0.44
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(c.x, c.y, domeR, 0, Math.PI * 2)
      ctx.fill()

      // 旋轉毒雲泡團
      for (let k = 0; k < 5; k++) {
        const ang = t * 2.1 + (k * Math.PI * 2) / 5
        const bx = c.x + Math.cos(ang) * domeR * 0.46
        const by = c.y + Math.sin(ang) * domeR * 0.34
        const br = safeR(domeR * (0.34 + 0.08 * Math.sin(t * 7 + k)))
        ctx.globalAlpha = fade * 0.32
        ctx.fillStyle = k % 2 === 0 ? pal.primary : pal.ink
        ctx.beginPath()
        ctx.arc(bx, by, br, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      // 4 層上升半透明毒氣光環
      for (let rIdx = 0; rIdx < 4; rIdx++) {
        const prog = ((t - 0.3) * 1.55 + rIdx * 0.25) % 1
        const ry = c.y + uR * 0.25 - prog * uR * 1.55
        const rx = c.x + Math.sin(prog * Math.PI * 2 + rIdx) * 6 * s
        const rr = safeR(domeR * (0.85 - prog * 0.32))
        const ra = fade * Math.sin(prog * Math.PI) * 0.85
        drawTripleArc(ctx, rx, ry, rr, 0, Math.PI * 2, 2.2 * s, pal, ra, 0.42)
      }

      // 碎裂瞬間閃星
      const shatterFlash = h.clamp(1 - (t - 0.3) / 0.18, 0, 1)
      if (shatterFlash > 0.02) {
        drawStarFlare(ctx, c.x, c.y, safeR(uR * 0.95 * shatterFlash), safeR(uR * 0.18), 6, t * 4, pal, shatterFlash)
      }
    }
    return
  }

  if (variant === 'phantom_garrote') {
    const primaryTarget = tgts[0]!
    const dashAng = safeAngle(primaryTarget.x - fromX, primaryTarget.y - fromY, 0)

    // Phase 1: 幽影閃切突入目標（0.00..0.28）
    if (t <= 0.32) {
      const u = h.easeOutCubic(h.clamp(t / 0.22, 0, 1))
      const fade = t <= 0.2 ? 1 : h.clamp(1 - (t - 0.2) / 0.12, 0, 1)

      burstOnce(flags, 'pg_blink', () => {
        h.burstParticles(fromX, fromY, 10, t, {
          speedMin: 1.5 * s,
          speedMax: 4.5 * s,
          sizeMin: 3 * s,
          sizeMax: 6 * s,
          colors: [pal.ink, pal.primary, pal.accent],
          lifeMin: 0.18,
          lifeMax: 0.36,
          shape: 'smoke',
        })
      })

      const hx = fromX + (primaryTarget.x - fromX) * u
      const hy = fromY + (primaryTarget.y - fromY) * u
      drawBeamLine(ctx, fromX, fromY, hx, hy, 5.2 * s * fade, pal, fade * 0.9)

      // 雙重幽影瞬步殘影箭頭
      for (let g = 1; g <= 3; g++) {
        const gu = Math.max(0, u - g * 0.18)
        const gx = fromX + (primaryTarget.x - fromX) * gu
        const gy = fromY + (primaryTarget.y - fromY) * gu
        drawCrescentArc(ctx, gx, gy, safeR(uR * 0.42), dashAng - 0.9, dashAng + 0.9, 5 * s, pal, fade * (0.8 - g * 0.2), 0.9)
      }
    }

    // Phase 2: 雙重猩紅翠毒絞絲橢圓絞緊（0.18..0.54）
    if (t >= 0.18 && t <= 0.56) {
      const u = h.easeInQuad(h.clamp((t - 0.18) / 0.34, 0, 1))
      const alpha = t < 0.24 ? h.clamp((t - 0.18) / 0.06, 0, 1) : 1

      for (let i = 0; i < tgts.length; i++) {
        const tg = tgts[i]!
        const rx = safeR(uR * (1.58 - u * 1.28))
        const ry = safeR(rx * 0.42)

        for (const tilt of [-0.38, 0.38]) {
          ctx.save()
          ctx.translate(tg.x, tg.y)
          ctx.rotate(tilt + u * 0.35 * Math.sign(tilt))

          // 1) 深墨絞絲底線
          ctx.globalCompositeOperation = 'source-over'
          ctx.globalAlpha = alpha * 0.92
          ctx.strokeStyle = pal.ink
          ctx.lineWidth = (4.6 - u * 1.4) * s
          ctx.beginPath()
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
          ctx.stroke()

          // 2) 猩紅＋毒翠主絞絲
          ctx.strokeStyle = tilt > 0 ? pal.primary : pal.accent
          ctx.lineWidth = (2.4 - u * 0.6) * s
          ctx.beginPath()
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
          ctx.stroke()

          // 3) 熾白張力鋒芒
          ctx.globalCompositeOperation = 'lighter'
          ctx.strokeStyle = pal.core
          ctx.lineWidth = 1.15 * s
          ctx.beginPath()
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        }

        // 絞緊點金屬張力閃光
        drawStarFlare(
          ctx,
          tg.x + rx * 0.72,
          tg.y,
          safeR((8 + u * 12) * s),
          safeR(2.5 * s),
          4,
          t * 8,
          pal,
          alpha,
        )
        drawStarFlare(
          ctx,
          tg.x - rx * 0.72,
          tg.y,
          safeR((8 + u * 12) * s),
          safeR(2.5 * s),
          4,
          -t * 8,
          pal,
          alpha,
        )
      }
    }

    // Phase 3: t = 0.52 絕命斷喉大爆裂（巨型猩紅死兆十字＋雙 X 斬＋毒火花）
    if (t >= 0.52) {
      const u = h.easeOutCubic(h.clamp((t - 0.52) / 0.48, 0, 1))
      const fade = t < 0.72 ? 1 : h.clamp(1 - (t - 0.72) / 0.28, 0, 1)

      burstOnce(flags, 'pg_snap', () => {
        h.triggerShakeOnce(0.52, 1.35)
        for (let i = 0; i < tgts.length; i++) {
          const tg = tgts[i]!
          h.burstParticles(tg.x, tg.y, 24, t, {
            speedMin: 2.8 * s,
            speedMax: 8.6 * s,
            sizeMin: 2.8 * s,
            sizeMax: 6.4 * s,
            colors: [pal.primary, pal.secondary, pal.accent, pal.core],
            lifeMin: 0.24,
            lifeMax: 0.52,
            shape: 'diamond',
            drag: 0.91,
          })
        }
      })

      for (let i = 0; i < tgts.length; i++) {
        const tg = tgts[i]!
        const slashLen = uR * (1.35 + u * 0.85)
        // 雙重巨型 X 絕命斬
        drawSilenceX(ctx, tg.x, tg.y, slashLen, 0, pal, fade, 6.2 * s * fade)
        drawSilenceX(ctx, tg.x, tg.y, slashLen * 0.72, Math.PI * 0.25, pal, fade * 0.85, 3.6 * s * fade)

        h.drawShockRing(ctx, tg.x, tg.y, safeR(uR * (0.4 + u * 1.65)), 3.6 * s, pal.primary, fade * 0.92, 0.78)
        h.drawShockRing(ctx, tg.x, tg.y, safeR(uR * (0.25 + u * 1.15)), 2.4 * s, pal.accent, fade * 0.85, 0.78)
        h.drawGlowOrb(ctx, tg.x, tg.y, safeR(uR * (0.7 + u * 0.5)), pal.core, pal.primary, pal.secondary, fade * 0.85)
        drawStarFlare(ctx, tg.x, tg.y, safeR(uR * (1.65 - u * 0.35)), safeR(uR * 0.22), 8, u * 0.5, pal, fade)
      }
    }
    return
  }

  // 預設：throat_slit（喉刃襲殺）
  for (let i = 0; i < tgts.length; i++) {
    const tg = tgts[i]!
    const cutAng = -0.14
    const cos = Math.cos(cutAng)
    const sin = Math.sin(cutAng)
    const leftX = tg.x - cos * uR * 1.75
    const leftY = tg.y - sin * uR * 1.75
    const rightX = tg.x + cos * uR * 1.85
    const rightY = tg.y + sin * uR * 1.85

    // Phase 1: 超高速橫向銀紅一閃斬過目標（0.00..0.44）
    if (t <= 0.48) {
      const u = h.easeOutCubic(h.clamp(t / 0.18, 0, 1))
      const fade = t <= 0.22 ? 1 : h.clamp(1 - (t - 0.22) / 0.26, 0, 1)
      const hx = leftX + (rightX - leftX) * u
      const hy = leftY + (rightY - leftY) * u
      drawBeamLine(ctx, leftX, leftY, hx, hy, (5.8 - u * 1.8) * s, pal, fade)

      // 刀尖銀白極速閃點
      if (u < 1) {
        drawStarFlare(ctx, hx, hy, safeR(26 * s), safeR(5 * s), 4, cutAng, pal, 1)
      }
    }

    // Phase 2: 延遲刃花綻放＋紅墨沉默 X 封印＋血晶火花（0.24..1.00）
    if (t >= 0.24) {
      const u = h.easeOutCubic(h.clamp((t - 0.24) / 0.32, 0, 1))
      const fade = t < 0.72 ? 1 : h.clamp(1 - (t - 0.72) / 0.28, 0, 1)

      burstOnce(flags, `ts_bloom_${i}`, () => {
        if (i === 0) h.triggerShakeOnce(0.26, 1.0)
        h.burstParticles(tg.x, tg.y, 16, t, {
          speedMin: 2.4 * s,
          speedMax: 7.2 * s,
          sizeMin: 2.6 * s,
          sizeMax: 5.8 * s,
          colors: [pal.primary, pal.secondary, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.48,
          shape: 'diamond',
          dirAngle: cutAng,
          spread: 1.4,
          drag: 0.91,
        })
      })

      // 延遲綻放的橫向銳利銀紅刃光
      const bloomSpan = uR * (0.85 + u * 0.9)
      drawBeamLine(
        ctx,
        tg.x - cos * bloomSpan,
        tg.y - sin * bloomSpan,
        tg.x + cos * bloomSpan,
        tg.y + sin * bloomSpan,
        3.4 * s * fade,
        pal,
        fade * 0.88,
      )
      drawStarFlare(ctx, tg.x, tg.y, safeR(uR * (1.15 - u * 0.3)), safeR(uR * 0.16), 4, cutAng, pal, fade)
      h.drawShockRing(ctx, tg.x, tg.y, safeR(uR * (0.28 + u * 0.95)), 2.6 * s, pal.primary, fade * 0.85, 0.82)

      // 紅墨沉默 X 封印＋四邊暗殺鎖環
      if (t >= 0.3) {
        const sealU = h.easeOutCubic(h.clamp((t - 0.3) / 0.18, 0, 1))
        const sealSize = uR * (0.58 * (1.28 - sealU * 0.28))
        drawSilenceX(ctx, tg.x, tg.y, sealSize, 0, pal, fade * 0.96, 4.2 * s)
        drawRunicRing(ctx, tg.x, tg.y, safeR(uR * 0.82), Math.PI * 0.25, 4, pal, fade * 0.82, 0.86, 2.2 * s)
      }
    }
  }
}

// ---------------- 9) 遊蕩者・浪客（swashbuckler_rose_duel） ----------------

function renderSwashbucklerRoseDuel(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, h } = rc
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const uR = safeR(rc.unitR || 36)
  const s = Math.max(0.6, rc.s || 1)
  const flags = (sp.burstFlags ??= {})
  const variant = spec.variant || 'riposte_lunge'

  if (variant === 'daring_taunt') {
    for (let i = 0; i < tgts.length; i++) {
      const tg = tgts[i]!
      const snapU = h.easeOutCubic(h.clamp(t / 0.28, 0, 1))
      const fade = t < 0.76 ? 1 : h.clamp(1 - (t - 0.76) / 0.24, 0, 1)

      // 1) 戲劇聚光燈柱與閃耀舞台光環
      ctx.save()
      const coneTopW = uR * 0.42
      const coneBotW = uR * 1.25 * snapU
      const coneH = uR * 2.5
      const spotGrad = ctx.createLinearGradient(tg.x, tg.y - coneH, tg.x, tg.y + uR * 0.3)
      spotGrad.addColorStop(0, 'rgba(255,255,255,0)')
      spotGrad.addColorStop(0.55, pal.accent)
      spotGrad.addColorStop(1, pal.primary)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = fade * 0.26
      ctx.fillStyle = spotGrad
      ctx.beginPath()
      ctx.moveTo(tg.x - coneTopW, tg.y - coneH)
      ctx.lineTo(tg.x + coneTopW, tg.y - coneH)
      ctx.lineTo(tg.x + coneBotW, tg.y + uR * 0.25)
      ctx.lineTo(tg.x - coneBotW, tg.y + uR * 0.25)
      ctx.closePath()
      ctx.fill()
      ctx.restore()

      drawRunicRing(
        ctx,
        tg.x,
        tg.y + uR * 0.16,
        safeR(uR * (1.18 * snapU)),
        t * 1.9,
        8,
        pal,
        fade * 0.94,
        0.58,
        2.6 * s,
      )

      // 2) 交鋒華麗雙刀徽章（drawStylizedSword 交叉合鎖）
      const slide = (1 - snapU) * uR * 1.05
      const swordLen = uR * 1.85
      const swordW = 11 * s
      const emblemY = tg.y - uR * 0.22

      drawStylizedSword(
        ctx,
        tg.x - slide * 0.75,
        emblemY - slide * 0.45,
        0.68,
        swordLen,
        swordW,
        pal,
        fade * 0.98,
      )
      drawStylizedSword(
        ctx,
        tg.x + slide * 0.75,
        emblemY - slide * 0.45,
        Math.PI - 0.68,
        swordLen,
        swordW,
        pal,
        fade * 0.98,
      )

      if (t >= 0.26) {
        burstOnce(flags, `dt_clang_${i}`, () => {
          if (i === 0) h.triggerShakeOnce(0.28, 0.78)
          h.burstParticles(tg.x, emblemY, 16, t, {
            speedMin: 1.8 * s,
            speedMax: 5.5 * s,
            sizeMin: 2.5 * s,
            sizeMax: 5.5 * s,
            colors: [pal.accent, pal.primary, pal.core],
            lifeMin: 0.22,
            lifeMax: 0.48,
            shape: 'diamond',
            drag: 0.92,
          })
        })

        // 3) 交鋒處綻放發光緋紅玫瑰紋章
        const roseU = h.easeOutCubic(h.clamp((t - 0.26) / 0.22, 0, 1))
        for (let p = 0; p < 6; p++) {
          const ang = (p * Math.PI * 2) / 6 + t * 1.1
          const pr = uR * 0.26 * roseU
          drawRosePetal(
            ctx,
            tg.x + Math.cos(ang) * pr,
            emblemY + Math.sin(ang) * pr,
            safeR(11 * s * roseU),
            ang,
            pal,
            fade * 0.96,
          )
        }
        drawStarFlare(ctx, tg.x, emblemY, safeR(uR * 0.82 * fade), safeR(uR * 0.16), 4, t * 2.2, pal, fade)
      }

      // 環繞舞台的閃爍金星
      for (let k = 0; k < 5; k++) {
        const ang = t * 2.8 + (k * Math.PI * 2) / 5
        const sx = tg.x + Math.cos(ang) * uR * 1.25 * snapU
        const sy = tg.y + Math.sin(ang) * uR * 0.72 * snapU
        const tw = 0.55 + 0.45 * Math.sin(t * 18 + k * 2.1)
        drawStarFlare(ctx, sx, sy, safeR(9.5 * s * tw), safeR(2.2 * s), 4, ang, pal, fade * 0.9)
      }
    }
    return
  }

  if (variant === 'crimson_waltz') {
    const c = getCentroid(tgts)
    const rx = uR * 1.85
    const ry = uR * 1.12

    // Phase 1: 華麗 8 字形（雙紐線）緋紅金緞劍舞（0.04..0.82）
    if (t >= 0.04 && t <= 0.88) {
      const u = h.clamp((t - 0.04) / 0.74, 0, 1)
      const fade = t < 0.68 ? 1 : h.clamp(1 - (t - 0.68) / 0.2, 0, 1)
      const segs = 36
      const tailLen = 0.42
      const u0 = Math.max(0, u - tailLen)

      const lissajous = (p: number): Pt => {
        const th = p * Math.PI * 4
        return {
          x: c.x + Math.sin(th) * rx,
          y: c.y + Math.sin(th * 0.5) * Math.cos(th * 0.5) * 2 * ry,
        }
      }

      for (let k = 0; k < segs; k++) {
        const pa = lissajous(u0 + ((u - u0) * k) / segs)
        const pb = lissajous(u0 + ((u - u0) * (k + 1)) / segs)
        const prog = k / segs
        const w = (2.2 + prog * 5.2) * s
        drawBeamLine(ctx, pa.x, pa.y, pb.x, pb.y, w, pal, fade * (0.35 + prog * 0.65))
      }

      // 劍舞領航旋弧斬
      const lead = lissajous(u)
      const prev = lissajous(Math.max(0, u - 0.02))
      const leadAng = safeAngle(lead.x - prev.x, lead.y - prev.y, 0)
      drawCrescentArc(ctx, lead.x, lead.y, safeR(uR * 0.56), leadAng - 1.1, leadAng + 1.1, 8.5 * s, pal, fade, 0.86)
      drawStarFlare(ctx, lead.x, lead.y, safeR(24 * s), safeR(5.5 * s), 4, leadAng, pal, fade)

      // 華爾滋三拍節奏爆點（0.22 / 0.46 / 0.68）
      const beats = [0.22, 0.46, 0.68]
      for (let b = 0; b < beats.length; b++) {
        const bt = beats[b]!
        if (t >= bt) {
          burstOnce(flags, `cw_beat_${b}`, () => {
            h.emitShake(spec.shakePx * 0.38)
            const tg = tgts[b % tgts.length]!
            h.burstParticles(tg.x, tg.y, 12, t, {
              speedMin: 2.2 * s,
              speedMax: 6 * s,
              sizeMin: 2.8 * s,
              sizeMax: 5.8 * s,
              colors: [pal.primary, pal.accent, pal.core],
              lifeMin: 0.22,
              lifeMax: 0.45,
              shape: 'diamond',
              drag: 0.92,
            })
          })
          const bf = h.clamp(1 - (t - bt) / 0.22, 0, 1)
          if (bf > 0.02) {
            const tg = tgts[b % tgts.length]!
            drawTripleArc(
              ctx,
              tg.x,
              tg.y,
              safeR(uR * (0.65 + (1 - bf) * 0.95)),
              b * 1.2,
              b * 1.2 + Math.PI * 1.4,
              4.2 * s,
              pal,
              bf,
              0.72,
            )
          }
        }
      }
    }

    // Phase 2: 漫天旋轉玫瑰菱瓣瀑布（0.16..1.00）
    if (t >= 0.16) {
      const pu = h.clamp((t - 0.16) / 0.84, 0, 1)
      const pFade = t < 0.78 ? h.clamp((t - 0.16) / 0.14, 0, 1) : h.clamp(1 - (t - 0.78) / 0.22, 0, 1)
      const petals = 16
      for (let i = 0; i < petals; i++) {
        const seedA = h.rand(sp.seed + i * 11.7) * Math.PI * 2
        const orbitR = uR * (0.45 + h.rand(sp.seed + i * 19.3) * 1.65) * (0.55 + pu * 0.75)
        const ang = seedA + pu * (3.6 + (i % 3) * 0.9)
        const px = c.x + Math.cos(ang) * orbitR
        const py = c.y + Math.sin(ang) * orbitR * 0.68 - (0.35 - pu) * uR * 0.45
        const sz = (7.5 + (i % 4) * 2.2) * s
        drawRosePetal(ctx, px, py, safeR(sz), ang * 1.8 + i, pal, pFade * 0.94)
      }
    }

    // Phase 3: 高潮終樂章華爾滋星芒爆發（0.68..1.00）
    if (t >= 0.68) {
      const u = h.easeOutCubic(h.clamp((t - 0.68) / 0.32, 0, 1))
      const fade = h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

      burstOnce(flags, 'cw_crescendo', () => {
        h.triggerShakeOnce(0.7, 1.25)
        h.burstParticles(c.x, c.y, 26, t, {
          speedMin: 2.8 * s,
          speedMax: 8.4 * s,
          sizeMin: 3 * s,
          sizeMax: 6.5 * s,
          colors: [pal.primary, pal.secondary, pal.accent, pal.core],
          lifeMin: 0.26,
          lifeMax: 0.54,
          shape: 'diamond',
          drag: 0.92,
        })
      })

      drawRunicRing(ctx, c.x, c.y, safeR(uR * (0.85 + u * 1.15)), t * 2.4, 8, pal, fade * 0.9, 0.66, 2.8 * s)
      h.drawShockRing(ctx, c.x, c.y, safeR(uR * (0.45 + u * 1.85)), 3.8 * s, pal.accent, fade * 0.9, 0.72)
      h.drawGlowOrb(ctx, c.x, c.y, safeR(uR * (0.65 + u * 0.45)), pal.core, pal.primary, pal.accent, fade * 0.88)
      drawStarFlare(ctx, c.x, c.y, safeR(uR * (1.55 - u * 0.3)), safeR(uR * 0.22), 8, u * 0.9, pal, fade)
    }
    return
  }

  // 預設：riposte_lunge（華步疾刺）
  const tg = tgts[0]!
  const aimAng = safeAngle(tg.x - fromX, tg.y - fromY, 0)
  const perpX = -Math.sin(aimAng)
  const perpY = Math.cos(aimAng)
  const dist = Math.max(uR * 1.4, Math.hypot(tg.x - fromX, tg.y - fromY))
  const zAmp = Math.min(uR * 0.85, dist * 0.24)

  // Z 字優雅刺劍突刺路徑（4 個節點）
  const zPts: Pt[] = [
    { x: fromX, y: fromY },
    {
      x: fromX + (tg.x - fromX) * 0.34 + perpX * zAmp,
      y: fromY + (tg.y - fromY) * 0.34 + perpY * zAmp,
    },
    {
      x: fromX + (tg.x - fromX) * 0.68 - perpX * zAmp,
      y: fromY + (tg.y - fromY) * 0.68 - perpY * zAmp,
    },
    { x: tg.x, y: tg.y },
  ]

  // Phase 1: Z 字花步銀紅劍花軌跡（0.00..0.58）
  if (t <= 0.62) {
    const u = h.easeOutCubic(h.clamp(t / 0.36, 0, 1))
    const fade = t <= 0.36 ? 1 : h.clamp(1 - (t - 0.36) / 0.26, 0, 1)
    const totalSegs = 3
    const scaled = u * totalSegs

    for (let seg = 0; seg < totalSegs; seg++) {
      const su = h.clamp(scaled - seg, 0, 1)
      if (su <= 0) continue
      const a = zPts[seg]!
      const b = zPts[seg + 1]!
      const ex = a.x + (b.x - a.x) * su
      const ey = a.y + (b.y - a.y) * su
      drawBeamLine(ctx, a.x, a.y, ex, ey, (3.2 + seg * 1.1) * s, pal, fade * 0.95)
      if (su < 1) {
        drawStarFlare(ctx, ex, ey, safeR(20 * s), safeR(4.2 * s), 4, aimAng, pal, fade)
      }
    }
  }

  // Phase 2: 精準刺穿閃光＋招架微光環＋飄落緋紅花瓣（0.32..1.00）
  if (t >= 0.32) {
    const u = h.easeOutCubic(h.clamp((t - 0.32) / 0.68, 0, 1))
    const fade = t < 0.74 ? 1 : h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

    burstOnce(flags, 'rl_thrust', () => {
      h.triggerShakeOnce(0.35, 0.9)
      for (let i = 0; i < tgts.length; i++) {
        const curT = tgts[i]!
        h.burstParticles(curT.x, curT.y, 14, t, {
          speedMin: 2.2 * s,
          speedMax: 6.4 * s,
          sizeMin: 2.4 * s,
          sizeMax: 5.2 * s,
          colors: [pal.primary, pal.accent, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.44,
          shape: 'spark',
          dirAngle: aimAng,
          spread: 1.0,
          drag: 0.91,
        })
      }
    })

    for (let i = 0; i < tgts.length; i++) {
      const curT = tgts[i]!
      const needleLen = uR * (1.25 + u * 0.65)
      drawBeamLine(
        ctx,
        curT.x - Math.cos(aimAng) * needleLen * 0.55,
        curT.y - Math.sin(aimAng) * needleLen * 0.55,
        curT.x + Math.cos(aimAng) * needleLen,
        curT.y + Math.sin(aimAng) * needleLen,
        4.6 * s * fade,
        pal,
        fade,
      )
      drawStarFlare(ctx, curT.x, curT.y, safeR(uR * (1.1 - u * 0.35)), safeR(uR * 0.16), 4, aimAng, pal, fade)
      // 招架微光雙環
      drawTripleArc(ctx, curT.x, curT.y, safeR(uR * (0.48 + u * 0.65)), -0.9 + t * 3, 1.4 + t * 3, 2.8 * s, pal, fade * 0.88, 0.78)
      h.drawShockRing(ctx, curT.x, curT.y, safeR(uR * (0.3 + u * 0.95)), 2.2 * s, pal.accent, fade * 0.8, 0.78)

      // 8 片隨風飄落的緋紅玫瑰花瓣
      for (let p = 0; p < 8; p++) {
        const pAng = aimAng + (p - 3.5) * 0.48
        const pDist = uR * (0.28 + u * (1.1 + (p % 3) * 0.28))
        const px = curT.x + Math.cos(pAng) * pDist
        const py = curT.y + Math.sin(pAng) * pDist + u * u * 18 * s
        drawRosePetal(ctx, px, py, safeR((7.5 + (p % 3) * 2) * s), pAng + u * 3.8 + p, pal, fade * 0.94)
      }
    }
  }
}

// ---------------- 10) 武僧・散打＆暗影（monk_qi_shadow_palm） ----------------

function renderMonkQiShadowPalm(rc: SubclassVfxRenderCtx, pal: Palette): void {
  const { ctx, sp, spec, t, fromX, fromY, h } = rc
  const tgts = resolveTargets(rc.targets, fromX, fromY)
  const uR = safeR(rc.unitR || 36)
  const s = Math.max(0.6, rc.s || 1)
  const flags = (sp.burstFlags ??= {})
  const variant = spec.variant || 'palm_push'

  // 1) wholeness_breath（歸元調息：蓮華氣環吸氣收束 <0.45 → 吐納諧振展開 >=0.45＋上升經脈氣珠）
  if (variant === 'wholeness_breath') {
    const isInhale = t < 0.45
    const phaseU = isInhale
      ? h.easeInQuad(h.clamp(t / 0.45, 0, 1))
      : h.easeOutCubic(h.clamp((t - 0.45) / 0.55, 0, 1))
    const fade = t < 0.1 ? h.clamp(t / 0.1, 0, 1) : t > 0.78 ? h.clamp(1 - (t - 0.78) / 0.22, 0, 1) : 1
    const baseR = isInhale ? uR * (1.78 - phaseU * 1.1) : uR * (0.68 + phaseU * 1.25)

    if (!isInhale) {
      burstOnce(flags, 'wb_exhale', () => {
        h.burstParticles(fromX, fromY, 18, t, {
          speedMin: 1.2 * s,
          speedMax: 3.8 * s,
          sizeMin: 2.4 * s,
          sizeMax: 5.2 * s,
          colors: [pal.primary, pal.accent, pal.core],
          lifeMin: 0.28,
          lifeMax: 0.55,
          shape: 'circle',
          gravity: -0.06 * s,
          drag: 0.94,
        })
      })
    }

    // 柔和內氣核心光球
    h.drawGlowOrb(
      ctx,
      fromX,
      fromY,
      safeR(uR * (isInhale ? 0.5 + phaseU * 0.45 : 0.95 - phaseU * 0.25)),
      pal.core,
      pal.primary,
      pal.secondary,
      fade * 0.82,
    )

    // 8 瓣金翠蓮華呼吸陣
    ctx.save()
    ctx.translate(fromX, fromY)
    ctx.scale(1, 0.72)
    ctx.rotate(t * (isInhale ? 1.2 : -1.1))
    const petals = 8
    const drawLotus = (strokeCol: string, lw: number, comp: GlobalCompositeOperation, a: number) => {
      ctx.globalCompositeOperation = comp
      ctx.globalAlpha = Math.min(1, a)
      ctx.strokeStyle = strokeCol
      ctx.lineWidth = lw
      for (let i = 0; i < petals; i++) {
        const ang = (i * Math.PI * 2) / petals
        ctx.save()
        ctx.rotate(ang)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(baseR * 0.48, -baseR * 0.34, baseR, 0)
        ctx.quadraticCurveTo(baseR * 0.48, baseR * 0.34, 0, 0)
        ctx.stroke()
        ctx.restore()
      }
    }
    drawLotus(pal.ink, 4.4 * s, 'source-over', fade * 0.85)
    drawLotus(pal.primary, 2.3 * s, 'source-over', fade * 0.95)
    drawLotus(pal.core, 1.1 * s, 'lighter', fade * 0.85)
    ctx.restore()

    // 雙層呼吸符環
    drawRunicRing(ctx, fromX, fromY, safeR(baseR * 1.04), t * 1.3, 8, pal, fade * 0.92, 0.72, 2.5 * s)
    h.drawShockRing(ctx, fromX, fromY, safeR(baseR * 0.74), 2.4 * s, pal.accent, fade * 0.82, 0.72)

    // 8 顆上升經脈氣珠
    for (let i = 0; i < 8; i++) {
      const orbProg = (t * 1.25 + i * 0.125) % 1
      const ang = (i * Math.PI * 2) / 8 + t * 2.4
      const rad = uR * (0.55 + 0.35 * Math.sin(orbProg * Math.PI))
      const ox = fromX + Math.cos(ang) * rad
      const oy = fromY + uR * 0.35 - orbProg * uR * 1.85
      const oa = fade * Math.sin(orbProg * Math.PI)
      h.drawGlowOrb(ctx, ox, oy, safeR(7.5 * s), pal.core, pal.primary, pal.secondary, oa * 0.95)
    }
    return
  }

  // 2) shatter_meridian（碎空震魂連掌，grand：5 連環繞幻影氣掌 → 巨型中宮掌印爆裂＋碎震同心環）
  if (variant === 'shatter_meridian') {
    const tg = tgts[0]!
    const hits = Math.max(5, Math.min(7, spec.count ?? 5))

    // Phase 1: 5 連環繞金青幻影掌（t = 0.08..0.58）
    for (let i = 0; i < hits; i++) {
      const hitT = 0.08 + i * 0.095
      const dur = 0.15
      if (t < hitT || t > hitT + dur + 0.18) continue

      const curT = tgts[i % tgts.length]!
      const ang = -Math.PI * 0.75 + (i * Math.PI * 2) / hits
      const u = h.easeOutCubic(h.clamp((t - hitT) / dur, 0, 1))
      const fade = t <= hitT + dur ? 1 : h.clamp(1 - (t - (hitT + dur)) / 0.18, 0, 1)

      const startDist = uR * 1.55
      const endDist = uR * 0.24
      const curDist = startDist + (endDist - startDist) * u
      const px = curT.x + Math.cos(ang) * curDist
      const py = curT.y + Math.sin(ang) * curDist
      const inwardAng = ang + Math.PI

      drawBeamLine(
        ctx,
        curT.x + Math.cos(ang) * startDist,
        curT.y + Math.sin(ang) * startDist,
        px,
        py,
        4.2 * s * fade,
        pal,
        fade * 0.85,
      )
      drawEnergyPalm(ctx, px, py, inwardAng, (0.92 + u * 0.28) * s, pal, fade, false)

      if (u >= 0.75) {
        burstOnce(flags, `sm_hit_${i}`, () => {
          h.emitShake(spec.shakePx * 0.34)
          h.burstParticles(curT.x, curT.y, 8, t, {
            speedMin: 2.2 * s,
            speedMax: 5.8 * s,
            sizeMin: 2.4 * s,
            sizeMax: 4.8 * s,
            colors: [pal.primary, pal.accent, pal.core],
            lifeMin: 0.16,
            lifeMax: 0.34,
            shape: 'spark',
            dirAngle: inwardAng,
            spread: 1.5,
          })
        })
        drawStarFlare(ctx, curT.x, curT.y, safeR(uR * 0.72 * fade), safeR(uR * 0.15), 4, inwardAng, pal, fade)
      }
    }

    // Phase 2: 中宮巨型發光掌印爆裂＋同心碎震波環（0.56..1.00）
    if (t >= 0.56) {
      const u = h.easeOutCubic(h.clamp((t - 0.56) / 0.44, 0, 1))
      const fade = t < 0.74 ? 1 : h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

      burstOnce(flags, 'sm_finale', () => {
        h.triggerShakeOnce(0.58, 1.38)
        h.burstParticles(tg.x, tg.y, 28, t, {
          speedMin: 3.2 * s,
          speedMax: 9.2 * s,
          sizeMin: 3 * s,
          sizeMax: 6.8 * s,
          colors: [pal.primary, pal.secondary, pal.accent, pal.core],
          lifeMin: 0.26,
          lifeMax: 0.54,
          shape: 'diamond',
          drag: 0.91,
        })
      })

      drawGroundFissures(ctx, tg.x, tg.y, safeR(uR * (1.1 + u * 1.25)), 8, sp.seed + 43, pal, fade * 0.88)
      drawRunicRing(ctx, tg.x, tg.y, safeR(uR * (0.95 + u * 0.8)), t * 1.8, 8, pal, fade * 0.92, 0.72, 2.8 * s)

      // 3 層同心碎空衝擊環
      for (let w = 0; w < 3; w++) {
        const wr = safeR(uR * (0.45 + u * (1.2 + w * 0.52)))
        drawTripleArc(ctx, tg.x, tg.y, wr, w * 0.6, w * 0.6 + Math.PI * 1.85, (4.4 - w * 1.0) * s, pal, fade * (0.95 - w * 0.2), 0.78)
      }

      h.drawGlowOrb(ctx, tg.x, tg.y, safeR(uR * (0.85 + u * 0.55)), pal.core, pal.primary, pal.accent, fade * 0.9)
      // 巨型蓋印掌印（豎直朝上）
      drawEnergyPalm(ctx, tg.x, tg.y, -Math.PI * 0.5, (1.65 + u * 0.42) * s, pal, fade, false)
      drawStarFlare(ctx, tg.x, tg.y, safeR(uR * (1.5 - u * 0.3)), safeR(uR * 0.22), 8, u * 0.6, pal, fade * 0.92)
    }
    return
  }

  // 3) shadow_step（影步瞬閃：墨靛忍煙內爆 → 折線暗影殘影閃切 → 新月再現爆裂）
  if (variant === 'shadow_step') {
    const dest = tgts[0]!
    const aimAng = safeAngle(dest.x - fromX, dest.y - fromY, 0)
    const perpX = -Math.sin(aimAng)
    const perpY = Math.cos(aimAng)
    const dist = Math.hypot(dest.x - fromX, dest.y - fromY)
    const zigAmp = Math.min(uR * 0.72, Math.max(uR * 0.35, dist * 0.18))

    // Phase 1: 原地墨靛忍煙環內爆（0.00..0.38）
    if (t <= 0.4) {
      const u = h.easeInQuad(h.clamp(t / 0.32, 0, 1))
      const fade = t <= 0.28 ? 1 : h.clamp(1 - (t - 0.28) / 0.12, 0, 1)

      burstOnce(flags, 'ss_implode', () => {
        h.burstParticles(fromX, fromY, 14, t, {
          speedMin: 1.4 * s,
          speedMax: 4.2 * s,
          sizeMin: 5 * s,
          sizeMax: 11 * s,
          colors: [pal.ink, pal.primary, pal.secondary],
          lifeMin: 0.2,
          lifeMax: 0.42,
          shape: 'smoke',
          drag: 0.92,
        })
      })

      const rad = safeR(uR * (1.32 - u * 1.05))
      drawTripleArc(ctx, fromX, fromY, rad, t * 6, t * 6 + Math.PI * 1.5, 4.4 * s, pal, fade * 0.92, 0.74)
      drawEclipseDisk(ctx, fromX, fromY, safeR(uR * (0.68 - u * 0.45)), -t * 5, pal, fade * 0.88)
      drawStarFlare(ctx, fromX, fromY, safeR(uR * (0.28 + u * 0.65) * fade), safeR(4 * s), 4, t * 4, pal, fade)
    }

    // Phase 2: 折線暗影殘影疾閃（0.18..0.68）
    if (t >= 0.18 && t <= 0.7) {
      const u = h.easeOutCubic(h.clamp((t - 0.18) / 0.34, 0, 1))
      const fade = t <= 0.52 ? 1 : h.clamp(1 - (t - 0.52) / 0.18, 0, 1)
      const pts: Pt[] = [
        { x: fromX, y: fromY },
        { x: fromX + (dest.x - fromX) * 0.35 + perpX * zigAmp, y: fromY + (dest.y - fromY) * 0.35 + perpY * zigAmp },
        { x: fromX + (dest.x - fromX) * 0.7 - perpX * zigAmp, y: fromY + (dest.y - fromY) * 0.7 - perpY * zigAmp },
        { x: dest.x, y: dest.y },
      ]

      const segCount = 3
      const prog = u * segCount
      for (let seg = 0; seg < segCount; seg++) {
        const su = h.clamp(prog - seg, 0, 1)
        if (su <= 0) continue
        const a = pts[seg]!
        const b = pts[seg + 1]!
        const ex = a.x + (b.x - a.x) * su
        const ey = a.y + (b.y - a.y) * su
        drawBeamLine(ctx, a.x, a.y, ex, ey, 4.6 * s * fade, pal, fade * 0.94)
        if (seg > 0) {
          drawStarFlare(ctx, a.x, a.y, safeR(16 * s * fade), safeR(4 * s), 4, aimAng, pal, fade * 0.85)
        }
      }
    }

    // Phase 3: 終點新月雙弧再現爆裂（0.48..1.00）
    if (t >= 0.48) {
      const u = h.easeOutCubic(h.clamp((t - 0.48) / 0.52, 0, 1))
      const fade = t < 0.74 ? 1 : h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

      burstOnce(flags, 'ss_arrive', () => {
        h.triggerShakeOnce(0.5, 0.85)
        h.burstParticles(dest.x, dest.y, 16, t, {
          speedMin: 2 * s,
          speedMax: 5.8 * s,
          sizeMin: 2.8 * s,
          sizeMax: 6 * s,
          colors: [pal.ink, pal.primary, pal.accent, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.46,
          shape: 'diamond',
          drag: 0.91,
        })
      })

      const cr = safeR(uR * (0.55 + u * 0.78))
      drawCrescentArc(ctx, dest.x, dest.y, cr, aimAng - 1.15, aimAng + 0.95, 9 * s * fade, pal, fade, 0.86)
      drawCrescentArc(ctx, dest.x, dest.y, safeR(cr * 0.84), aimAng + Math.PI - 1.0, aimAng + Math.PI + 0.9, 7 * s * fade, pal, fade * 0.88, 0.86)
      h.drawShockRing(ctx, dest.x, dest.y, safeR(uR * (0.3 + u * 1.1)), 2.6 * s, pal.primary, fade * 0.85, 0.74)
      drawStarFlare(ctx, dest.x, dest.y, safeR(uR * 0.95 * fade), safeR(uR * 0.16), 4, aimAng, pal, fade)
    }
    return
  }

  // 4) silence_palm（封喉暗掌：深淵紫靛暗影掌突刺＋收縮暗經脈封環＋沉默叉印與墨煙縷）
  if (variant === 'silence_palm') {
    for (let i = 0; i < tgts.length; i++) {
      const tg = tgts[i]!
      const aimAng = safeAngle(tg.x - fromX, tg.y - fromY, 0)

      // Phase 1: 暗影掌突刺（0.00..0.46）
      if (t <= 0.48) {
        const u = h.easeOutCubic(h.clamp(t / 0.34, 0, 1))
        const fade = t <= 0.34 ? 1 : h.clamp(1 - (t - 0.34) / 0.14, 0, 1)
        const px = fromX + (tg.x - fromX) * u
        const py = fromY + (tg.y - fromY) * u

        drawBeamLine(ctx, fromX, fromY, px, py, 5.2 * s * fade, pal, fade * 0.86)
        drawEnergyPalm(ctx, px, py, aimAng, (1.1 + u * 0.3) * s, pal, fade, true)
      }

      // Phase 2: 收縮暗經脈封環＋沉默符文叉印＋墨煙縷（0.32..1.00）
      if (t >= 0.32) {
        const u = h.easeOutCubic(h.clamp((t - 0.32) / 0.24, 0, 1))
        const fade = t < 0.76 ? 1 : h.clamp(1 - (t - 0.76) / 0.24, 0, 1)

        burstOnce(flags, `sp_seal_${i}`, () => {
          if (i === 0) h.triggerShakeOnce(0.34, 0.92)
          h.burstParticles(tg.x, tg.y, 16, t, {
            speedMin: 1.4 * s,
            speedMax: 4.8 * s,
            sizeMin: 3.5 * s,
            sizeMax: 8.5 * s,
            colors: [pal.ink, pal.primary, pal.secondary, pal.core],
            lifeMin: 0.26,
            lifeMax: 0.54,
            shape: 'smoke',
            gravity: -0.05 * s,
            drag: 0.93,
          })
        })

        // 收縮後鎖死的暗經脈封環
        const sealR = safeR(uR * (1.42 - u * 0.58))
        drawEclipseDisk(ctx, tg.x, tg.y, safeR(sealR * 0.62), -t * 1.5, pal, fade * 0.78)
        drawRunicRing(ctx, tg.x, tg.y, sealR, -t * 1.4, 6, pal, fade * 0.96, 0.82, 2.8 * s)
        drawSilenceX(ctx, tg.x, tg.y, sealR * 0.66, 0, pal, fade, 4.4 * s)

        // 4 縷裊裊升騰的墨紫煙絲
        for (let k = 0; k < 4; k++) {
          const baseAng = (k * Math.PI * 2) / 4 + 0.5
          const sx = tg.x + Math.cos(baseAng) * sealR * 0.55
          const sy = tg.y + Math.sin(baseAng) * sealR * 0.45
          const rise = uR * (0.55 + (t - 0.32) * 1.15)
          const sway = Math.sin(t * 9 + k * 2) * 10 * s
          ctx.save()
          ctx.lineCap = 'round'
          ctx.globalCompositeOperation = 'source-over'
          ctx.globalAlpha = fade * 0.82
          ctx.strokeStyle = pal.ink
          ctx.lineWidth = 4.2 * s
          ctx.beginPath()
          ctx.moveTo(sx, sy)
          ctx.quadraticCurveTo(sx + sway, sy - rise * 0.5, sx - sway * 0.6, sy - rise)
          ctx.stroke()

          ctx.globalCompositeOperation = 'lighter'
          ctx.globalAlpha = fade * 0.72
          ctx.strokeStyle = pal.primary
          ctx.lineWidth = 1.8 * s
          ctx.stroke()
          ctx.restore()
        }
      }
    }
    return
  }

  // 5) eclipse_assault（幽影九重殺，grand：9 段高速折線暗影電閃跳斬所有目標 → 中心暗月蝕爆）
  if (variant === 'eclipse_assault') {
    const c = getCentroid(tgts)
    const steps = 9

    // 預構 10 個折線跳斬節點（起點→穿插所有目標與側翼折點→匯聚中心）
    const pts: Pt[] = [{ x: fromX, y: fromY }]
    for (let i = 0; i < steps; i++) {
      const tg = tgts[i % tgts.length]!
      if (i === steps - 1) {
        pts.push({ x: c.x, y: c.y })
      } else {
        const ang = (i * 2.39996) + h.rand(sp.seed + i * 7.3) * 0.7
        const rad = i % 2 === 0 ? uR * 0.25 : uR * 1.15
        pts.push({
          x: tg.x + Math.cos(ang) * rad,
          y: tg.y + Math.sin(ang) * rad * 0.78,
        })
      }
    }

    // Phase 1: 9 段高速暗影折線電閃跳斬（0.04..0.72）
    for (let i = 0; i < steps; i++) {
      const stepT = 0.04 + i * 0.068
      const stepDur = 0.075
      if (t < stepT) continue
      const fade = t <= stepT + stepDur ? 1 : h.clamp(1 - (t - (stepT + stepDur)) / 0.22, 0, 1)
      if (fade <= 0.01) continue

      const a = pts[i]!
      const b = pts[i + 1]!
      const u = h.clamp((t - stepT) / stepDur, 0, 1)
      const ex = a.x + (b.x - a.x) * u
      const ey = a.y + (b.y - a.y) * u
      const ang = safeAngle(b.x - a.x, b.y - a.y, 0)

      drawBeamLine(ctx, a.x, a.y, ex, ey, (4.8 + (i / steps) * 1.8) * s * fade, pal, fade * 0.96)

      if (u >= 0.85) {
        burstOnce(flags, `ea_step_${i}`, () => {
          h.emitShake(spec.shakePx * 0.28)
          h.burstParticles(b.x, b.y, 6, t, {
            speedMin: 2.2 * s,
            speedMax: 6.2 * s,
            sizeMin: 2.2 * s,
            sizeMax: 4.8 * s,
            colors: [pal.primary, pal.accent, pal.core],
            lifeMin: 0.14,
            lifeMax: 0.28,
            shape: 'spark',
            dirAngle: ang,
            spread: 1.6,
          })
        })

        // 暗影新月跳斬弧
        drawCrescentArc(ctx, b.x, b.y, safeR(uR * 0.74), ang - 1.15, ang + 1.15, 7.8 * s * fade, pal, fade * 0.94, 0.84)
        drawStarFlare(ctx, b.x, b.y, safeR(22 * s * fade), safeR(4.5 * s), 4, ang, pal, fade)
      }
    }

    // Phase 2: 中心暗月日蝕大爆裂（0.66..1.00）
    if (t >= 0.66) {
      const u = h.easeOutCubic(h.clamp((t - 0.66) / 0.34, 0, 1))
      const fade = h.clamp(1 - (t - 0.74) / 0.26, 0, 1)

      burstOnce(flags, 'ea_eclipse', () => {
        h.triggerShakeOnce(0.68, 1.42)
        h.burstParticles(c.x, c.y, 30, t, {
          speedMin: 3.4 * s,
          speedMax: 9.8 * s,
          sizeMin: 3 * s,
          sizeMax: 7 * s,
          colors: [pal.ink, pal.primary, pal.secondary, pal.core],
          lifeMin: 0.26,
          lifeMax: 0.56,
          shape: 'diamond',
          drag: 0.91,
        })
      })

      drawGroundFissures(ctx, c.x, c.y, safeR(uR * (1.2 + u * 1.4)), 9, sp.seed + 71, pal, fade * 0.88)
      drawEclipseDisk(ctx, c.x, c.y, safeR(uR * (0.95 + u * 0.55)), t * 2.2, pal, fade)
      drawRunicRing(ctx, c.x, c.y, safeR(uR * (1.1 + u * 1.05)), -t * 2.4, 9, pal, fade * 0.92, 0.68, 3 * s)

      for (let k = 0; k < 4; k++) {
        const arcAng = (k * Math.PI) / 2 + u * 1.6
        drawTripleArc(
          ctx,
          c.x,
          c.y,
          safeR(uR * (0.9 + u * 1.45)),
          arcAng,
          arcAng + Math.PI * 0.42,
          4.6 * s * fade,
          pal,
          fade * 0.9,
          0.76,
        )
      }
      drawStarFlare(ctx, c.x, c.y, safeR(uR * (1.7 - u * 0.35)), safeR(uR * 0.24), 8, u * 0.7, pal, fade)
    }
    return
  }

  // 6) 預設：palm_push（推碑化勁掌：金翠能量掌印前推＋3 層擴張氣砲震盪錐波）
  const primaryTarget = tgts[0]!
  const aimAng = safeAngle(primaryTarget.x - fromX, primaryTarget.y - fromY, 0)
  const perpX = -Math.sin(aimAng)
  const perpY = Math.cos(aimAng)

  // Phase 1: 金翠能量掌印自施法者猛推向目標（0.00..0.56）
  if (t <= 0.6) {
    const u = h.easeOutCubic(h.clamp(t / 0.4, 0, 1))
    const fade = t <= 0.4 ? 1 : h.clamp(1 - (t - 0.4) / 0.2, 0, 1)
    const px = fromX + (primaryTarget.x - fromX) * u
    const py = fromY + (primaryTarget.y - fromY) * u

    // 氣勁破風推進線（3 條平行氣流）
    for (const lane of [-1, 0, 1]) {
      const off = lane * 11 * s
      const lw = (lane === 0 ? 4.8 : 2.6) * s * fade
      drawBeamLine(ctx, fromX + perpX * off, fromY + perpY * off, px + perpX * off, py + perpY * off, lw, pal, fade * 0.85)
    }

    drawEnergyPalm(ctx, px, py, aimAng, (1.15 + u * 0.55) * s, pal, fade, false)
  }

  // Phase 2: 3 層擴張氣砲圓錐衝擊波向外轟擊（0.26..1.00）
  if (t >= 0.26) {
    burstOnce(flags, 'pp_cannon', () => {
      h.triggerShakeOnce(0.32, 1.05)
      for (let i = 0; i < tgts.length; i++) {
        const curT = tgts[i]!
        h.burstParticles(curT.x, curT.y, 18, t, {
          speedMin: 2.8 * s,
          speedMax: 7.8 * s,
          sizeMin: 2.6 * s,
          sizeMax: 5.8 * s,
          colors: [pal.primary, pal.accent, pal.core],
          lifeMin: 0.22,
          lifeMax: 0.48,
          shape: 'spark',
          dirAngle: aimAng,
          spread: 1.05,
          drag: 0.91,
        })
      }
    })

    for (let w = 0; w < 3; w++) {
      const wt = 0.26 + w * 0.11
      if (t < wt) continue
      const wu = h.easeOutCubic(h.clamp((t - wt) / 0.48, 0, 1))
      const wf = h.clamp(1 - (t - wt) / 0.54, 0, 1)
      if (wf <= 0.02) continue

      const travel = uR * (0.2 + wu * (1.75 + w * 0.35))
      const wx = primaryTarget.x + Math.cos(aimAng) * travel
      const wy = primaryTarget.y + Math.sin(aimAng) * travel
      const coneR = safeR(uR * (0.42 + wu * (0.95 + w * 0.22)))

      // 斜向氣砲衝擊環＋前推新月氣浪
      drawWindSpiralRing(ctx, wx, wy, aimAng, coneR, (4.4 - w * 0.8) * s, pal, wf * 0.95, 0.36)
      drawTripleArc(
        ctx,
        primaryTarget.x,
        primaryTarget.y,
        safeR(uR * (0.5 + wu * (1.35 + w * 0.28))),
        aimAng - 0.82,
        aimAng + 0.82,
        (4.2 - w * 0.9) * s,
        pal,
        wf * 0.88,
        0.86,
      )
    }

    const coreFade = h.clamp(1 - (t - 0.3) / 0.42, 0, 1)
    if (coreFade > 0.02) {
      drawStarFlare(
        ctx,
        primaryTarget.x,
        primaryTarget.y,
        safeR(uR * 1.15 * coreFade),
        safeR(uR * 0.2),
        4,
        aimAng,
        pal,
        coreFade,
      )
    }
  }
}

// ---------------- 統一派發入口 ----------------

export function renderShadowHunterMonkVfx(rc: SubclassVfxRenderCtx): boolean {
  const preset = rc.spec.preset
  const pal = getPalette(rc.spec)

  switch (preset) {
    case 'hunter_precision_volley':
      renderHunterPrecisionVolley(rc, pal)
      return true
    case 'umbral_nightmare_barrage':
      renderUmbralNightmareBarrage(rc, pal)
      return true
    case 'assassin_crimson_mark':
      renderAssassinCrimsonMark(rc, pal)
      return true
    case 'swashbuckler_rose_duel':
      renderSwashbucklerRoseDuel(rc, pal)
      return true
    case 'monk_qi_shadow_palm':
      renderMonkQiShadowPalm(rc, pal)
      return true
    default:
      return false
  }
}

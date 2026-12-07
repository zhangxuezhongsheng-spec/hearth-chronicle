// 非魔法武技／弓箭／位移類 60fps Canvas 高對比特效渲染模組
// 所有繪筆皆採「深墨勾底 (source-over) → 高飽和主色 → 熾白鋒芒 (lighter)」三層渲染，
// 並以 s = Math.max(1, unitR / 44) 自適應 2D 小棋盤與 3D 1600×1000 遠景書頁棋盤，
// 確保在淺色羊皮紙／石磚 2D 與 3D 桌遊棋盤上刀光厚重銳利、碎地立體、箭雨分明。

import type { CombatVfxEvent, MartialVfxPreset, MartialVfxSpec } from './martialVfxCatalog'

export interface VfxParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  alpha: number
  born: number
  life: number
  shape: 'circle' | 'spark' | 'diamond' | 'square' | 'ring' | 'smoke'
  gravity: number
  drag: number
  rot: number
  vrot: number
}

export interface VfxFallingShard {
  tx: number
  ty: number
  sx: number
  sy: number
  startT: number
  hitT: number
  size: number
  exploded: boolean
}

export interface MartialRenderHost {
  ev: CombatVfxEvent
  seed: number
  particles: VfxParticle[]
  meteors: VfxFallingShard[]
  shaken: boolean
  burstFlags?: Record<string, boolean>
}

export interface MartialRenderHelpers {
  rand: (seed: number) => number
  clamp: (v: number, lo: number, hi: number) => number
  easeOutCubic: (t: number) => number
  easeInQuad: (t: number) => number
  drawShockRing: (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    lineW: number,
    color: string,
    alpha: number,
    tiltY?: number,
  ) => void
  drawGlowOrb: (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    core: string,
    mid: string,
    outer: string,
    alpha?: number,
  ) => void
  burstParticles: (
    cx: number,
    cy: number,
    count: number,
    nowT: number,
    opts: {
      speedMin: number
      speedMax: number
      sizeMin: number
      sizeMax: number
      colors: string[]
      lifeMin: number
      lifeMax: number
      shape: VfxParticle['shape']
      gravity?: number
      drag?: number
      dirAngle?: number
      spread?: number
    },
  ) => void
  triggerShakeOnce: (atT: number, mult?: number) => void
  emitShake: (px: number) => void
}

const MARTIAL_PRESET_SET = new Set<string>([
  'charge_rush',
  'leap_slam',
  'shadow_blink',
  'retreat_vault',
  'dash_wind',
  'knockback_shove',
  'melee_slash',
  'melee_heavy_cleave',
  'melee_whirlwind',
  'melee_thrust',
  'melee_flurry',
  'melee_bludgeon',
  'shadow_backstab',
  'ranged_arrow',
  'arrow_rain',
  'martial_warcry',
  'martial_guard',
  'martial_miss',
])

export function isMartialPreset(preset: string): preset is MartialVfxPreset {
  return MARTIAL_PRESET_SET.has(preset)
}

/** 預先初始化箭雨落點與弓箭連射等專屬結構 */
export function initMartialVfx(
  sp: MartialRenderHost,
  W: number,
  H: number,
  fx: number,
  fy: number,
  tgts: { x: number; y: number }[],
  unitR: number,
  rand: (s: number) => number,
) {
  const spec = sp.ev.spec as MartialVfxSpec
  const s = Math.max(1, unitR / 44)
  sp.burstFlags = {}

  if (spec.preset === 'arrow_rain') {
    const count = spec.count ?? (sp.ev.crit ? 22 : 16)
    for (let i = 0; i < count; i++) {
      const base = tgts[i % tgts.length]!
      const ang = rand(sp.seed + i * 13.1) * Math.PI * 2
      const dist = (0.12 + rand(sp.seed + i * 17.3) * 1.35) * unitR
      const tx = base.x + Math.cos(ang) * dist
      const ty = base.y + Math.sin(ang) * dist * 0.78
      const dirSign = tx >= fx ? -1 : 1
      const startT = 0.08 + (i / count) * 0.4 + rand(sp.seed + i * 7.7) * 0.05
      sp.meteors.push({
        tx,
        ty,
        sx: tx + dirSign * (unitR * 1.7 + rand(sp.seed + i * 5.3) * unitR * 0.9),
        sy: ty - H * 0.52 - rand(sp.seed + i * 3.9) * 65,
        startT,
        hitT: startT + 0.19,
        size: (24 + rand(sp.seed + i * 11.7) * 10) * s,
        exploded: false,
      })
    }
  } else if (spec.preset === 'ranged_arrow') {
    const shots = spec.variant === 'rapid' ? (spec.count ?? 3) : 1
    for (let i = 0; i < shots; i++) {
      const base = tgts[i % tgts.length]!
      const jx = shots > 1 ? (rand(sp.seed + i * 19.3) - 0.5) * unitR * 0.4 : 0
      const jy = shots > 1 ? (rand(sp.seed + i * 23.7) - 0.5) * unitR * 0.32 : 0
      const startT = 0.06 + i * 0.13
      sp.meteors.push({
        tx: base.x + jx,
        ty: base.y + jy,
        sx: fx,
        sy: fy,
        startT,
        hitT: startT + 0.25,
        size: 30 * s,
        exploded: false,
      })
    }
  }
}

// ---------------- 高對比武技繪筆原語 ----------------

/** 繪製高張力新月刀光斬弧（尖端收細、中段厚重飽滿，三層墨底＋高飽和主色＋熾白鋒芒） */
function drawCrescentSlash(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAng: number,
  endAng: number,
  thickness: number,
  ink: string,
  primary: string,
  secondary: string,
  core: string,
  alpha: number,
  tiltY = 0.88,
) {
  if (alpha <= 0.01 || Math.abs(endAng - startAng) < 0.02) return
  const steps = 26
  const outerPts: { x: number; y: number }[] = []
  const innerPts: { x: number; y: number }[] = []

  for (let i = 0; i <= steps; i++) {
    const u = i / steps
    const ang = startAng + (endAng - startAng) * u
    const profile = Math.sin(Math.pow(u, 0.76) * Math.PI)
    const w = thickness * Math.pow(Math.max(0, profile), 0.68)
    const cos = Math.cos(ang)
    const sin = Math.sin(ang) * tiltY
    outerPts.push({ x: cx + cos * (radius + w * 0.45), y: cy + sin * (radius + w * 0.45) })
    innerPts.push({ x: cx + cos * Math.max(2, radius - w * 0.85), y: cy + sin * Math.max(2, radius - w * 0.85) })
  }

  const traceShape = () => {
    ctx.beginPath()
    ctx.moveTo(outerPts[0]!.x, outerPts[0]!.y)
    for (let i = 1; i < outerPts.length; i++) ctx.lineTo(outerPts[i]!.x, outerPts[i]!.y)
    for (let i = innerPts.length - 1; i >= 0; i--) ctx.lineTo(innerPts[i]!.x, innerPts[i]!.y)
    ctx.closePath()
  }

  ctx.save()
  // 1) 深墨／玄鋼厚實描底（在淺色石磚棋盤上立體彈出！）
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.92)
  ctx.fillStyle = ink
  ctx.strokeStyle = ink
  ctx.lineWidth = Math.max(3.5, thickness * 0.24)
  ctx.lineJoin = 'round'
  traceShape()
  ctx.fill()
  ctx.stroke()

  // 2) 高飽和主刃光體
  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  const g = ctx.createLinearGradient(
    outerPts[0]!.x,
    outerPts[0]!.y,
    outerPts[outerPts.length - 1]!.x,
    outerPts[outerPts.length - 1]!.y,
  )
  g.addColorStop(0, primary)
  g.addColorStop(0.5, secondary)
  g.addColorStop(1, core)
  ctx.fillStyle = g
  traceShape()
  ctx.fill()

  // 3) 最外鋒芒熾白高光弧
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = core
  ctx.lineWidth = Math.max(2.6, thickness * 0.2)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(outerPts[0]!.x, outerPts[0]!.y)
  for (let i = 1; i < outerPts.length; i++) ctx.lineTo(outerPts[i]!.x, outerPts[i]!.y)
  ctx.stroke()
  ctx.restore()
}

/** 繪製銳利四芒星刀鋒／槍尖閃光 */
function drawCrossGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rot: number,
  ink: string,
  color: string,
  core: string,
  alpha: number,
) {
  if (alpha <= 0.01 || radius <= 2) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)

  const drawStar = (rx: number, ry: number) => {
    ctx.beginPath()
    ctx.moveTo(0, -rx)
    ctx.quadraticCurveTo(ry * 0.45, -ry * 0.45, rx, 0)
    ctx.quadraticCurveTo(ry * 0.45, ry * 0.45, 0, rx)
    ctx.quadraticCurveTo(-ry * 0.45, ry * 0.45, -rx, 0)
    ctx.quadraticCurveTo(-ry * 0.45, -ry * 0.45, 0, -rx)
    ctx.closePath()
    ctx.fill()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.8)
  ctx.fillStyle = ink
  drawStar(radius * 1.18, radius * 0.28)

  ctx.globalAlpha = Math.min(1, alpha * 0.96)
  ctx.fillStyle = color
  drawStar(radius, radius * 0.21)

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = core
  drawStar(radius * 0.72, radius * 0.13)
  ctx.restore()
}

/** 繪製直線凌厲割裂刃痕（供連環斬、暗殺 X 斬、獸爪爪痕、速度線） */
function drawSlashStreak(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  ink: string,
  primary: string,
  core: string,
  alpha: number,
) {
  if (alpha <= 0.01) return
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy)
  if (len < 2) return
  const nx = -dy / len
  const ny = dx / len
  const mx = (x0 + x1) * 0.5
  const my = (y0 + y1) * 0.5

  const traceDiamond = (w: number) => {
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.quadraticCurveTo(mx + nx * w, my + ny * w, x1, y1)
    ctx.quadraticCurveTo(mx - nx * w, my - ny * w, x0, y0)
    ctx.closePath()
    ctx.fill()
  }

  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.9)
  ctx.fillStyle = ink
  traceDiamond(width * 1.42)

  ctx.globalAlpha = Math.min(1, alpha * 0.98)
  ctx.fillStyle = primary
  traceDiamond(width * 0.92)

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = core
  traceDiamond(width * 0.42)
  ctx.restore()
}

/** 繪製放射狀碎地裂紋與深色震裂坑影（野蠻飛躍、重劈、地裂、撞牆專屬！） */
function drawCrackedGround(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  seed: number,
  ink: string,
  glowColor: string,
  alpha: number,
  rand: (s: number) => number,
  s: number,
  branches = 7,
) {
  if (alpha <= 0.01 || radius <= 4) return
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, 0.74)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // 中心深色碎裂衝擊坑底影（在淺米色石磚上極度醒目！）
  ctx.globalCompositeOperation = 'source-over'
  const pitG = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.75)
  pitG.addColorStop(0, 'rgba(38, 16, 8, 0.62)')
  pitG.addColorStop(0.55, 'rgba(92, 40, 14, 0.28)')
  pitG.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.globalAlpha = alpha * 0.92
  ctx.fillStyle = pitG
  ctx.beginPath()
  ctx.arc(0, 0, radius * 0.75, 0, Math.PI * 2)
  ctx.fill()

  const paths: { x: number; y: number }[][] = []
  for (let i = 0; i < branches; i++) {
    const baseAng = (i / branches) * Math.PI * 2 + (rand(seed + i * 7.1) - 0.5) * 0.42
    const rLen = radius * (0.72 + rand(seed + i * 11.3) * 0.42)
    const segs = 4
    const pts: { x: number; y: number }[] = [{ x: 0, y: 0 }]
    for (let k = 1; k <= segs; k++) {
      const f = k / segs
      const j = (rand(seed + i * 29 + k * 5.7) - 0.5) * 0.34
      pts.push({
        x: Math.cos(baseAng + j) * rLen * f,
        y: Math.sin(baseAng + j) * rLen * f,
      })
    }
    paths.push(pts)
  }

  // 1) 熾熱震盪餘輝縫隙光
  ctx.globalAlpha = alpha * 0.72
  ctx.strokeStyle = glowColor
  ctx.lineWidth = 7.5 * s
  for (const pts of paths) {
    ctx.beginPath()
    ctx.moveTo(pts[0]!.x, pts[0]!.y)
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]!.x, pts[k]!.y)
    ctx.stroke()
  }

  // 2) 深棕墨色粗獷地裂實線
  ctx.globalAlpha = alpha * 0.96
  ctx.strokeStyle = ink
  ctx.lineWidth = 3.8 * s
  for (const pts of paths) {
    ctx.beginPath()
    ctx.moveTo(pts[0]!.x, pts[0]!.y)
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]!.x, pts[k]!.y)
    ctx.stroke()
  }
  ctx.restore()
}

/** 繪製流線型破風馬赫錐／力場人字波（衝鋒、推擠、擊退專屬！） */
function drawMotionChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  span: number,
  lineW: number,
  ink: string,
  primary: string,
  core: string,
  alpha: number,
) {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(ang)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const trace = () => {
    ctx.beginPath()
    ctx.moveTo(-span * 0.58, -span * 0.76)
    ctx.quadraticCurveTo(span * 0.46, 0, -span * 0.58, span * 0.76)
    ctx.stroke()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.85)
  ctx.strokeStyle = ink
  ctx.lineWidth = lineW * 2.35
  trace()

  ctx.globalAlpha = Math.min(1, alpha * 0.98)
  ctx.strokeStyle = primary
  ctx.lineWidth = lineW * 1.4
  trace()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = core
  ctx.lineWidth = Math.max(2, lineW * 0.58)
  trace()
  ctx.restore()
}

/** 繪製實體高對比箭矢（含金屬箭頭、箭桿、雪白尾羽與破空絲帶，隨解析度等比放大） */
function drawArrowProjectile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  length: number,
  ink: string,
  primary: string,
  secondary: string,
  core: string,
  alpha: number,
  s: number,
  trailLen = 44,
) {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(ang)

  // 1) 破空流光風帶尾跡
  if (trailLen > 0) {
    const tLen = trailLen * s
    const g = ctx.createLinearGradient(-length - tLen, 0, 4 * s, 0)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.45, primary)
    g.addColorStop(1, core)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = alpha * 0.86
    ctx.strokeStyle = g
    ctx.lineWidth = 6.5 * s
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-length - tLen, 0)
    ctx.lineTo(-2 * s, 0)
    ctx.stroke()
  }

  // 2) 深墨勾邊箭桿
  ctx.globalAlpha = alpha
  ctx.strokeStyle = ink
  ctx.lineWidth = 6.2 * s
  ctx.beginPath()
  ctx.moveTo(-length, 0)
  ctx.lineTo(4 * s, 0)
  ctx.stroke()

  ctx.strokeStyle = secondary
  ctx.lineWidth = 2.8 * s
  ctx.beginPath()
  ctx.moveTo(-length, 0)
  ctx.lineTo(3 * s, 0)
  ctx.stroke()

  // 3) 銳利金屬箭頭
  ctx.fillStyle = ink
  ctx.beginPath()
  ctx.moveTo(13 * s, 0)
  ctx.lineTo(-4 * s, -7.8 * s)
  ctx.lineTo(0, 0)
  ctx.lineTo(-4 * s, 7.8 * s)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = core
  ctx.beginPath()
  ctx.moveTo(10.5 * s, 0)
  ctx.lineTo(-1.5 * s, -4.8 * s)
  ctx.lineTo(1.2 * s, 0)
  ctx.lineTo(-1.5 * s, 4.8 * s)
  ctx.closePath()
  ctx.fill()

  // 4) 雙側雪白尾羽
  ctx.strokeStyle = ink
  ctx.lineWidth = 4 * s
  ctx.beginPath()
  ctx.moveTo(-length + 5 * s, 0)
  ctx.lineTo(-length - 5 * s, -7.5 * s)
  ctx.moveTo(-length + 5 * s, 0)
  ctx.lineTo(-length - 5 * s, 7.5 * s)
  ctx.stroke()

  ctx.strokeStyle = core
  ctx.lineWidth = 2.2 * s
  ctx.beginPath()
  ctx.moveTo(-length + 5 * s, 0)
  ctx.lineTo(-length - 4.5 * s, -7 * s)
  ctx.moveTo(-length + 5 * s, 0)
  ctx.lineTo(-length - 4.5 * s, 7 * s)
  ctx.stroke()
  ctx.restore()
}

/** 繪製哥德式盾牌徽紋與金屬斜掃光（防禦／舉盾／鐵壁專屬！） */
function drawShieldEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  ink: string,
  primary: string,
  secondary: string,
  core: string,
  alpha: number,
  sheenT: number,
  s: number,
) {
  if (alpha <= 0.01 || radius <= 4) return
  ctx.save()
  ctx.translate(cx, cy)

  const w = radius * 0.86
  const h = radius * 1.04
  const traceShield = () => {
    ctx.beginPath()
    ctx.moveTo(0, -h)
    ctx.lineTo(w, -h * 0.62)
    ctx.quadraticCurveTo(w * 0.96, h * 0.34, 0, h)
    ctx.quadraticCurveTo(-w * 0.96, h * 0.34, -w, -h * 0.62)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.52
  const fillG = ctx.createLinearGradient(-w, -h, w, h)
  fillG.addColorStop(0, secondary)
  fillG.addColorStop(0.5, primary)
  fillG.addColorStop(1, ink)
  ctx.fillStyle = fillG
  traceShield()
  ctx.fill()

  ctx.globalAlpha = alpha * 0.95
  ctx.strokeStyle = ink
  ctx.lineWidth = 7.2 * s
  ctx.lineJoin = 'round'
  traceShield()
  ctx.stroke()

  ctx.strokeStyle = primary
  ctx.lineWidth = 3.8 * s
  traceShield()
  ctx.stroke()

  ctx.globalAlpha = alpha * 0.85
  ctx.strokeStyle = core
  ctx.lineWidth = 2.4 * s
  ctx.beginPath()
  ctx.moveTo(0, -h * 0.72)
  ctx.lineTo(0, h * 0.72)
  ctx.moveTo(-w * 0.68, -h * 0.14)
  ctx.lineTo(w * 0.68, -h * 0.14)
  ctx.stroke()

  if (sheenT > 0 && sheenT < 1) {
    ctx.save()
    traceShield()
    ctx.clip()
    const sx = (-1.4 + sheenT * 2.8) * w
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = alpha * 0.92
    ctx.strokeStyle = core
    ctx.lineWidth = radius * 0.34
    ctx.beginPath()
    ctx.moveTo(sx - w * 0.5, -h * 1.2)
    ctx.lineTo(sx + w * 0.5, h * 1.2)
    ctx.stroke()
    ctx.restore()
  }
  ctx.restore()
}

// ---------------- 主分發渲染函數（18 種武技與位移） ----------------

export function renderMartialVfx(
  ctx: CanvasRenderingContext2D,
  sp: MartialRenderHost,
  W: number,
  H: number,
  fx: number,
  fy: number,
  tgts: { x: number; y: number }[],
  cx: number,
  cy: number,
  unitR: number,
  t: number,
  h: MartialRenderHelpers,
) {
  const spec = sp.ev.spec as MartialVfxSpec
  const { preset, primary, secondary, core, ink, variant } = spec
  const crit = sp.ev.crit
  // 自適應解析度縮放因子：2D 720px 下約 1.0，3D 1600×1000 遠景書頁棋盤下約 2.0，保證刀光／箭雨／地裂飽滿震撼！
  const s = Math.max(1, unitR / 44)
  const flags = (sp.burstFlags ??= {})
  const once = (key: string, cond: boolean, fn: () => void) => {
    if (cond && !flags[key]) {
      flags[key] = true
      fn()
    }
  }
  const ring = (x: number, y: number, r: number, lw: number, col: string, a: number, tilt = 0.72) => {
    h.drawShockRing(ctx, x, y, r, lw * 1.45 * s, col, a, tilt)
  }
  const burst = (
    bx: number,
    by: number,
    count: number,
    nowT: number,
    opts: Parameters<MartialRenderHelpers['burstParticles']>[4],
  ) => {
    h.burstParticles(bx, by, count, nowT, {
      ...opts,
      speedMin: opts.speedMin * (0.85 + 0.45 * s),
      speedMax: opts.speedMax * (0.85 + 0.45 * s),
      sizeMin: opts.sizeMin * (0.85 + 0.45 * s),
      sizeMax: opts.sizeMax * (0.85 + 0.45 * s),
    })
  }

  // ===== 1. 直線衝鋒 (charge_rush) =====
  if (preset === 'charge_rush') {
    const dest = tgts[0]!
    const ang = Math.atan2(dest.y - fy, dest.x - fx)
    const dist = Math.max(12, Math.hypot(dest.x - fx, dest.y - fy))
    const rushP = h.clamp(t / 0.62, 0, 1)
    const headX = fx + (dest.x - fx) * h.easeOutCubic(rushP)
    const headY = fy + (dest.y - fy) * h.easeOutCubic(rushP)
    const fade = t < 0.68 ? 1 : Math.max(0, (1 - t) / 0.32)

    once('start', t >= 0.02, () => {
      burst(fx, fy, 16, t, {
        speedMin: 1.6,
        speedMax: 4.8,
        sizeMin: 6,
        sizeMax: 13,
        colors: ['rgba(176,136,88,0.85)', primary, secondary],
        lifeMin: 0.28,
        lifeMax: 0.54,
        shape: 'smoke',
        dirAngle: ang + Math.PI,
        spread: 1.25,
        drag: 0.92,
      })
    })
    once('arrive', t >= 0.54, () => {
      h.triggerShakeOnce(0.54, 1)
      burst(dest.x, dest.y, 24, t, {
        speedMin: 2.5,
        speedMax: 7.2,
        sizeMin: 3.5,
        sizeMax: 7.5,
        colors: [core, secondary, primary, 'rgba(186,144,96,0.9)'],
        lifeMin: 0.24,
        lifeMax: 0.48,
        shape: 'spark',
        dirAngle: ang,
        spread: 1.5,
        drag: 0.91,
      })
    })

    // 厚重衝鋒破風殘影流帶
    ctx.save()
    const g = ctx.createLinearGradient(fx, fy, headX, headY)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(0.45, primary)
    g.addColorStop(1, secondary)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = fade * 0.78
    ctx.strokeStyle = ink
    ctx.lineWidth = unitR * 0.92
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(fx, fy)
    ctx.lineTo(headX, headY)
    ctx.stroke()

    ctx.globalAlpha = fade * 0.92
    ctx.strokeStyle = g
    ctx.lineWidth = unitR * 0.64
    ctx.beginPath()
    ctx.moveTo(fx, fy)
    ctx.lineTo(headX, headY)
    ctx.stroke()

    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = fade * 0.82
    ctx.strokeStyle = core
    ctx.lineWidth = unitR * 0.22
    ctx.beginPath()
    ctx.moveTo(fx, fy)
    ctx.lineTo(headX, headY)
    ctx.stroke()
    ctx.restore()

    // 平行破風速度線
    const nx = -Math.sin(ang)
    const ny = Math.cos(ang)
    for (let i = 0; i < 6; i++) {
      const side = (i - 2.5) * unitR * 0.28
      const segStart = h.clamp(rushP - 0.62 + (i % 3) * 0.08, 0, 1)
      const segEnd = h.clamp(rushP - (i % 2) * 0.06, 0, 1)
      if (segEnd <= segStart + 0.02) continue
      const sx = fx + (dest.x - fx) * segStart + nx * side
      const sy = fy + (dest.y - fy) * segStart + ny * side
      const ex = fx + (dest.x - fx) * segEnd + nx * side
      const ey = fy + (dest.y - fy) * segEnd + ny * side
      drawSlashStreak(ctx, sx, sy, ex, ey, 3.8 * s, ink, secondary, core, fade * 0.9)
    }

    // 三層大型推進馬赫破風人字錐
    for (let k = 0; k < 3; k++) {
      const cp = h.clamp((rushP - k * 0.14) / 0.7, 0, 1)
      if (cp <= 0.02 || cp >= 1) continue
      const px = fx + (dest.x - fx) * cp
      const py = fy + (dest.y - fy) * cp
      drawMotionChevron(ctx, px, py, ang, unitR * (1.05 + k * 0.16), (5.2 - k * 0.7) * s, ink, primary, core, (1 - cp * 0.32) * fade)
    }

    if (t >= 0.45) {
      const impP = h.clamp((t - 0.45) / 0.55, 0, 1)
      ring(dest.x, dest.y + 4, unitR * (0.4 + h.easeOutCubic(impP) * 1.7), 6 * (1 - impP), primary, (1 - impP) * 0.96)
      if (variant === 'holy') {
        h.drawGlowOrb(ctx, dest.x, dest.y, unitR * 1.35 * (1 - impP * 0.45), core, secondary, primary, (1 - impP) * 0.9)
      }
    }
    if (dist > 8 && t < 0.38) {
      ring(fx, fy + 6, unitR * (0.28 + (t / 0.38) * 1.05), 3.6 * (1 - t / 0.38), secondary, 1 - t / 0.38)
    }
    return
  }

  // ===== 2. 騰空飛躍與碎地砸擊 (leap_slam) =====
  if (preset === 'leap_slam') {
    const dest = tgts[0]!
    const dist = Math.hypot(dest.x - fx, dest.y - fy)
    const arcH = Math.min(200 * s, Math.max(82 * s, dist * 0.42))
    const flyP = h.clamp(t / 0.52, 0, 1)
    const isHeavy = variant !== 'wind_leap'

    once('takeoff', t >= 0.02, () => {
      burst(fx, fy + 6, 16, t, {
        speedMin: 1.6,
        speedMax: 4.5,
        sizeMin: 6,
        sizeMax: 13,
        colors: isHeavy ? ['rgba(172,134,90,0.88)', secondary, primary] : ['#bae6fd', '#e0f2fe', primary],
        lifeMin: 0.25,
        lifeMax: 0.48,
        shape: 'smoke',
        drag: 0.92,
      })
    })
    once('land', t >= 0.48, () => {
      h.triggerShakeOnce(0.48, isHeavy ? 1.15 : 0.45)
      burst(dest.x, dest.y + 4, isHeavy ? 32 : 16, t, {
        speedMin: 2.6,
        speedMax: isHeavy ? 8.4 : 5.2,
        sizeMin: isHeavy ? 4.5 : 3,
        sizeMax: isHeavy ? 9 : 6,
        colors: isHeavy ? [ink, '#92400e', primary, secondary, core] : [core, secondary, primary],
        lifeMin: 0.28,
        lifeMax: 0.54,
        shape: isHeavy ? 'square' : 'spark',
        gravity: isHeavy ? 0.15 : 0.02,
        drag: 0.93,
      })
    })

    if (t < 0.4) {
      const p0 = t / 0.4
      ring(fx, fy + 6, unitR * (0.3 + h.easeOutCubic(p0) * 1.15), 4.8 * (1 - p0), secondary, (1 - p0) * 0.9)
    }

    // 高空拋物線厚實流光弧帶
    const trailFade = t < 0.62 ? 1 : Math.max(0, 1 - (t - 0.62) / 0.34)
    if (trailFade > 0.02) {
      const steps = 24
      const pts: { x: number; y: number }[] = []
      const maxU = Math.min(1, flyP)
      for (let i = 0; i <= steps; i++) {
        const u = (i / steps) * maxU
        const px = fx + (dest.x - fx) * u
        const py = fy + (dest.y - fy) * u - Math.sin(u * Math.PI) * arcH
        pts.push({ x: px, y: py })
      }
      if (pts.length >= 2) {
        ctx.save()
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        const trace = () => {
          ctx.beginPath()
          ctx.moveTo(pts[0]!.x, pts[0]!.y)
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
          ctx.stroke()
        }
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = trailFade * 0.8
        ctx.strokeStyle = ink
        ctx.lineWidth = (isHeavy ? 18 : 11) * s
        trace()

        ctx.globalAlpha = trailFade * 0.96
        ctx.strokeStyle = primary
        ctx.lineWidth = (isHeavy ? 11 : 6.8) * s
        trace()

        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = trailFade
        ctx.strokeStyle = core
        ctx.lineWidth = (isHeavy ? 4.4 : 2.8) * s
        trace()
        ctx.restore()

        if (flyP < 0.98) {
          const tip = pts[pts.length - 1]!
          h.drawGlowOrb(ctx, tip.x, tip.y, unitR * (isHeavy ? 0.68 : 0.45), core, secondary, primary, 0.96)
        }
      }
    }

    // 落點重墜碎地裂坑＋雙層厚重衝擊環（裂坑短暫停留後再平滑淡出，強化砸地重量感）
    if (t >= 0.46) {
      const impP = h.clamp((t - 0.46) / 0.54, 0, 1)
      const fadeOut = 1 - impP
      const crackA = impP < 0.58 ? 1 : Math.max(0, (1 - impP) / 0.42)
      if (isHeavy) {
        drawCrackedGround(ctx, dest.x, dest.y + 6, unitR * (1.55 + h.easeOutCubic(Math.min(1, impP * 2.4)) * 0.95), sp.seed, ink, primary, crackA * 0.98, h.rand, s, 9)
        h.drawGlowOrb(ctx, dest.x, dest.y + 2, unitR * 1.45 * fadeOut, core, secondary, primary, fadeOut * 0.92)
      }
      ring(dest.x, dest.y + 6, unitR * (0.4 + h.easeOutCubic(impP) * (isHeavy ? 2.45 : 1.55)), (isHeavy ? 8 : 4.8) * fadeOut, primary, fadeOut * 0.98)
      ring(dest.x, dest.y + 6, unitR * (0.24 + h.easeOutCubic(Math.max(0, impP - 0.1)) * (isHeavy ? 1.8 : 1.1)), 5 * fadeOut, secondary, fadeOut * 0.92)
    }
    return
  }

  // ===== 3. 影步暗影瞬閃 (shadow_blink) =====
  if (preset === 'shadow_blink') {
    const dest = tgts[0]!
    once('shadow_start', t >= 0.02, () => {
      burst(fx, fy, 20, t, {
        speedMin: 1.6,
        speedMax: 5.5,
        sizeMin: 7,
        sizeMax: 15,
        colors: ['#180c24', '#4c1d95', primary],
        lifeMin: 0.28,
        lifeMax: 0.54,
        shape: 'smoke',
        drag: 0.91,
      })
    })
    once('shadow_end', t >= 0.3, () => {
      h.triggerShakeOnce(0.3, 0.75)
      burst(dest.x, dest.y, 20, t, {
        speedMin: 2.0,
        speedMax: 6.2,
        sizeMin: 4,
        sizeMax: 9,
        colors: [core, primary, secondary, '#1e1b4b'],
        lifeMin: 0.25,
        lifeMax: 0.48,
        shape: 'diamond',
        drag: 0.92,
      })
    })

    if (t < 0.48) {
      const a1 = 1 - t / 0.48
      ring(fx, fy + 4, unitR * (0.35 + (1 - a1) * 1.15), 5 * a1, secondary, a1 * 0.92)
      drawSlashStreak(ctx, fx - unitR * 0.75, fy - unitR * 0.55, fx + unitR * 0.75, fy + unitR * 0.55, 7 * s, ink, primary, core, a1 * 0.95)
    }

    if (t > 0.06 && t < 0.74) {
      const lineA = Math.sin(((t - 0.06) / 0.68) * Math.PI)
      drawSlashStreak(ctx, fx, fy, dest.x, dest.y, 11 * s, ink, primary, core, lineA * 0.98)
      for (let i = 1; i <= 2; i++) {
        const f = i / 3
        const mx = fx + (dest.x - fx) * f
        const my = fy + (dest.y - fy) * f
        drawCrossGlint(ctx, mx, my, unitR * 0.65, Math.PI / 4, ink, secondary, core, lineA * 0.88)
      }
    }

    if (t >= 0.24) {
      const p2 = h.clamp((t - 0.24) / 0.76, 0, 1)
      const a2 = 1 - p2
      ring(dest.x, dest.y + 4, unitR * (1.45 - h.easeOutCubic(Math.min(1, p2 * 2)) * 0.6), 5.4 * a2, primary, a2 * 0.96)
      drawCrossGlint(ctx, dest.x, dest.y, unitR * (1.15 * Math.sin(p2 * Math.PI)), 0, ink, primary, core, a2)
    }
    return
  }

  // ===== 4. 靈巧後撤／後躍步法 (retreat_vault) =====
  if (preset === 'retreat_vault') {
    const dest = tgts[0]!
    const flyP = h.clamp(t / 0.62, 0, 1)
    const fade = t < 0.65 ? 1 : Math.max(0, (1 - t) / 0.35)
    const arcH = 44 * s

    once('kickoff', t >= 0.02, () => {
      burst(fx, fy + 6, 12, t, {
        speedMin: 1.4,
        speedMax: 3.8,
        sizeMin: 5,
        sizeMax: 11,
        colors: ['rgba(186,158,122,0.82)', secondary, primary],
        lifeMin: 0.24,
        lifeMax: 0.46,
        shape: 'smoke',
        drag: 0.92,
      })
    })
    once('vault_land', t >= 0.56, () => {
      burst(dest.x, dest.y + 5, 12, t, {
        speedMin: 1.6,
        speedMax: 4.4,
        sizeMin: 3,
        sizeMax: 6,
        colors: [core, secondary, primary],
        lifeMin: 0.22,
        lifeMax: 0.42,
        shape: 'diamond',
        drag: 0.93,
      })
    })

    const steps = 18
    ctx.save()
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i <= steps; i++) {
      const u = (i / steps) * flyP
      const px = fx + (dest.x - fx) * u
      const py = fy + (dest.y - fy) * u - Math.sin(u * Math.PI) * arcH
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = fade * 0.72
    ctx.strokeStyle = ink
    ctx.lineWidth = 10 * s
    ctx.stroke()

    ctx.globalAlpha = fade * 0.94
    ctx.strokeStyle = primary
    ctx.lineWidth = 5.6 * s
    ctx.stroke()

    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = fade * 0.96
    ctx.strokeStyle = core
    ctx.lineWidth = 2.4 * s
    ctx.stroke()
    ctx.restore()

    if (t < 0.42) {
      const p0 = t / 0.42
      ring(fx, fy + 6, unitR * (0.28 + h.easeOutCubic(p0) * 0.95), 4 * (1 - p0), primary, (1 - p0) * 0.9)
    }
    if (t >= 0.52) {
      const p1 = (t - 0.52) / 0.48
      ring(dest.x, dest.y + 6, unitR * (0.28 + h.easeOutCubic(p1) * 1.15), 4.2 * (1 - p1), secondary, (1 - p1) * 0.94)
    }
    return
  }

  // ===== 5. 疾跑／脫離／身法加速 (dash_wind) =====
  if (preset === 'dash_wind') {
    const pt = tgts[0] ?? { x: fx, y: fy }
    const isFeint = variant === 'feint'
    once('dash_burst', t >= 0.03, () => {
      burst(pt.x, pt.y + 6, 18, t, {
        speedMin: 1.6,
        speedMax: 5.0,
        sizeMin: isFeint ? 6 : 3,
        sizeMax: isFeint ? 13 : 6.5,
        colors: isFeint ? ['rgba(100,116,139,0.82)', secondary, core] : [core, secondary, primary],
        lifeMin: 0.28,
        lifeMax: 0.58,
        shape: isFeint ? 'smoke' : 'spark',
        gravity: -0.05,
        drag: 0.93,
      })
    })

    const env = t < 0.2 ? t / 0.2 : Math.max(0, (1 - t) / 0.8)
    for (let k = 0; k < 2; k++) {
      const p = h.clamp((t - k * 0.14) / 0.68, 0, 1)
      if (p <= 0 || p >= 1) continue
      ring(pt.x, pt.y + 8, unitR * (0.38 + h.easeOutCubic(p) * 1.35), 4.8 * (1 - p), k === 0 ? primary : secondary, (1 - p) * 0.94)
    }

    for (let i = 0; i < 3; i++) {
      const p = h.clamp((t - i * 0.08) / 0.62, 0, 1)
      if (p <= 0 || p >= 1) continue
      const ox = (i - 1) * unitR * 0.52
      const yBase = pt.y + unitR * 0.65 - h.easeOutCubic(p) * unitR * 1.45
      const len = unitR * (0.85 + (i % 2) * 0.25)
      drawSlashStreak(
        ctx,
        pt.x + ox - len * 0.22,
        yBase + len * 0.5,
        pt.x + ox + len * 0.22,
        yBase - len * 0.5,
        5 * s,
        ink,
        i % 2 === 0 ? primary : secondary,
        core,
        Math.sin(p * Math.PI) * 0.95,
      )
    }

    drawCrescentSlash(
      ctx,
      pt.x,
      pt.y + 4,
      unitR * (0.88 + t * 0.42),
      -Math.PI * 0.8 + t * 4.4,
      Math.PI * 0.45 + t * 4.4,
      13 * s,
      ink,
      primary,
      secondary,
      core,
      env * 0.9,
      0.66,
    )
    return
  }

  // ===== 6. 推擠／擊退／拉近／撞牆 (knockback_shove) =====
  if (preset === 'knockback_shove') {
    const dest = tgts[0]!
    const ang = Math.atan2(dest.y - fy, dest.x - fx)
    const isWall = variant === 'wall_slam'
    const isPull = variant === 'pull'

    once('shove_start', t >= 0.04, () => {
      h.triggerShakeOnce(0.06, isWall ? 0.6 : 0.9)
      burst(fx, fy, 15, t, {
        speedMin: 2.0,
        speedMax: 5.5,
        sizeMin: 5,
        sizeMax: 11,
        colors: ['rgba(176,138,94,0.85)', secondary, primary],
        lifeMin: 0.24,
        lifeMax: 0.48,
        shape: 'smoke',
        dirAngle: ang,
        spread: 0.95,
        drag: 0.91,
      })
    })
    once('wall_hit', isWall && t >= 0.42, () => {
      h.emitShake(spec.shakePx)
      burst(dest.x, dest.y, 28, t, {
        speedMin: 2.8,
        speedMax: 8.0,
        sizeMin: 4.2,
        sizeMax: 8.5,
        colors: [ink, '#92400e', primary, secondary, core],
        lifeMin: 0.26,
        lifeMax: 0.5,
        shape: 'square',
        gravity: 0.14,
        drag: 0.92,
      })
    })

    for (let k = 0; k < 3; k++) {
      const p = h.clamp((t - k * 0.09) / 0.56, 0, 1)
      if (p <= 0 || p >= 1) continue
      const u = isPull ? 1 - h.easeOutCubic(p) : h.easeOutCubic(p)
      const px = fx + (dest.x - fx) * u
      const py = fy + (dest.y - fy) * u
      drawMotionChevron(ctx, px, py, isPull ? ang + Math.PI : ang, unitR * (0.95 + k * 0.18), (5.6 - k * 0.7) * s, ink, primary, core, (1 - p) * 0.98)
    }

    const skidA = t < 0.6 ? 0.78 : Math.max(0, (1 - t) / 0.4) * 0.78
    const nx = -Math.sin(ang) * 9 * s
    const ny = Math.cos(ang) * 9 * s
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = skidA
    ctx.strokeStyle = 'rgba(98, 70, 42, 0.9)'
    ctx.lineWidth = 4.6 * s
    ctx.setLineDash([10 * s, 7 * s])
    ctx.beginPath()
    ctx.moveTo(fx + nx, fy + ny + 6)
    ctx.lineTo(dest.x + nx, dest.y + ny + 6)
    ctx.moveTo(fx - nx, fy - ny + 6)
    ctx.lineTo(dest.x - nx, dest.y - ny + 6)
    ctx.stroke()
    ctx.restore()

    if (isWall && t >= 0.38) {
      const wp = h.clamp((t - 0.38) / 0.62, 0, 1)
      const wa = 1 - wp
      drawCrackedGround(ctx, dest.x, dest.y + 4, unitR * (1.1 + h.easeOutCubic(wp) * 0.8), sp.seed, ink, primary, wa * 0.98, h.rand, s, 7)
      drawCrossGlint(ctx, dest.x, dest.y, unitR * (1.3 * Math.sin(Math.min(1, wp * 1.4) * Math.PI)), Math.PI / 4, ink, primary, core, wa)
      ring(dest.x, dest.y + 4, unitR * (0.35 + h.easeOutCubic(wp) * 1.8), 6.2 * wa, primary, wa * 0.96)
    }
    return
  }

  // ===== 7. 近戰新月斬擊／劍氣波 (melee_slash) =====
  if (preset === 'melee_slash') {
    const isWave = variant === 'blade_wave'
    const baseAng = Math.atan2(cy - fy, cx - fx)
    const swingP = h.clamp(t / 0.56, 0, 1)

    once('slash_hit', t >= (isWave ? 0.28 : 0.16), () => {
      h.triggerShakeOnce(0.16, crit ? 1.4 : 0.9)
      for (const pt of tgts) {
        burst(pt.x, pt.y, crit ? 26 : 16, t, {
          speedMin: 2.4,
          speedMax: crit ? 7.6 : 5.8,
          sizeMin: 3.2,
          sizeMax: crit ? 7.2 : 5.4,
          colors: crit ? [core, '#fde047', '#ef4444'] : [core, secondary, primary],
          lifeMin: 0.22,
          lifeMax: 0.44,
          shape: 'spark',
          dirAngle: baseAng,
          spread: 1.45,
          drag: 0.91,
        })
      }
    })

    if (isWave) {
      const travelP = h.clamp(t / 0.66, 0, 1)
      const fade = t < 0.62 ? 1 : Math.max(0, (1 - t) / 0.38)
      for (const pt of tgts) {
        const a = Math.atan2(pt.y - fy, pt.x - fx)
        const wx = fx + (pt.x - fx) * h.easeOutCubic(travelP)
        const wy = fy + (pt.y - fy) * h.easeOutCubic(travelP)
        drawCrescentSlash(
          ctx,
          wx - Math.cos(a) * unitR * 0.35,
          wy - Math.sin(a) * unitR * 0.35,
          unitR * (1.28 + travelP * 0.32),
          a - 1.2,
          a + 1.2,
          26 * s * fade,
          ink,
          primary,
          secondary,
          core,
          fade * 0.98,
          0.95,
        )
        if (travelP > 0.45) {
          const gA = 1 - h.clamp((t - 0.3) / 0.55, 0, 1)
          drawCrossGlint(ctx, pt.x, pt.y, unitR * 1.18 * gA, a, ink, primary, core, gA)
        }
      }
      return
    }

    for (const pt of tgts) {
      const a = Math.atan2(pt.y - fy, pt.x - fx)
      const dirFlip = (sp.seed % 2) > 1 ? 1 : -1
      const sweepFrom = a - 1.4 * dirFlip
      const sweepCur = sweepFrom + 2.8 * dirFlip * h.easeOutCubic(swingP)
      const fade = t < 0.48 ? 1 : Math.max(0, (1 - t) / 0.52)

      drawCrescentSlash(
        ctx,
        pt.x - Math.cos(a) * unitR * 0.22,
        pt.y - Math.sin(a) * unitR * 0.22,
        unitR * (crit ? 1.46 : 1.24),
        Math.min(sweepFrom, sweepCur),
        Math.max(sweepFrom, sweepCur),
        (crit ? 30 : 22) * s * (0.45 + fade * 0.55),
        ink,
        crit ? '#dc2626' : primary,
        crit ? '#fde047' : secondary,
        core,
        fade * 0.98,
      )

      if (crit && t > 0.14) {
        const p2 = h.clamp((t - 0.14) / 0.56, 0, 1)
        const s2From = a + 1.35 * dirFlip
        const s2Cur = s2From - 2.7 * dirFlip * h.easeOutCubic(p2)
        drawCrescentSlash(
          ctx,
          pt.x,
          pt.y,
          unitR * 1.38,
          Math.min(s2From, s2Cur),
          Math.max(s2From, s2Cur),
          24 * s * (1 - p2 * 0.45),
          '#3b0a0a',
          '#ef4444',
          '#fde047',
          '#ffffff',
          Math.max(0, 1 - p2) * 0.96,
        )
      }

      if (t > 0.12 && t < 0.74) {
        const gl = Math.sin(((t - 0.12) / 0.62) * Math.PI)
        drawCrossGlint(ctx, pt.x, pt.y, unitR * (crit ? 1.38 : 0.98), a + 0.35, ink, crit ? '#ef4444' : secondary, core, gl)
      }
      if (t > 0.15) {
        const rp = h.clamp((t - 0.15) / 0.55, 0, 1)
        ring(pt.x, pt.y + 4, unitR * (0.34 + h.easeOutCubic(rp) * (crit ? 1.45 : 1.05)), 4.4 * (1 - rp), crit ? '#ef4444' : secondary, (1 - rp) * 0.85)
      }
    }
    return
  }

  // ===== 8. 重劈／泰坦之擊／粉碎重擊／處決 (melee_heavy_cleave) =====
  if (preset === 'melee_heavy_cleave') {
    const swingP = h.clamp(t / 0.48, 0, 1)
    once('heavy_hit', t >= 0.18, () => {
      h.triggerShakeOnce(0.18, crit ? 1.25 : 1)
      for (const pt of tgts) {
        burst(pt.x, pt.y, crit ? 32 : 24, t, {
          speedMin: 2.8,
          speedMax: 8.8,
          sizeMin: 4,
          sizeMax: 8.5,
          colors: [core, secondary, primary, ink],
          lifeMin: 0.28,
          lifeMax: 0.54,
          shape: 'spark',
          gravity: 0.1,
          drag: 0.91,
        })
      }
    })

    for (const pt of tgts) {
      const a = Math.atan2(pt.y - fy, pt.x - fx)
      const fade = t < 0.46 ? 1 : Math.max(0, (1 - t) / 0.54)
      const startA = a - 1.62
      const endA = startA + 3.24 * h.easeOutCubic(swingP)

      // 巨型厚重雙層重劈新月弧
      drawCrescentSlash(
        ctx,
        pt.x - Math.cos(a) * unitR * 0.18,
        pt.y - Math.sin(a) * unitR * 0.18,
        unitR * (spec.grand ? 1.82 : 1.56),
        startA,
        endA,
        (spec.grand ? 42 : 34) * s * (0.4 + fade * 0.6),
        ink,
        primary,
        secondary,
        core,
        fade,
        0.9,
      )

      if (t >= 0.16) {
        const ip = h.clamp((t - 0.16) / 0.84, 0, 1)
        const ia = 1 - ip
        drawCrackedGround(ctx, pt.x, pt.y + 8, unitR * (1.35 + h.easeOutCubic(Math.min(1, ip * 2)) * 0.85), sp.seed, ink, primary, ia * 0.98, h.rand, s, 8)
        h.drawGlowOrb(ctx, pt.x, pt.y, unitR * 1.45 * ia, core, secondary, primary, ia * 0.9)
        drawCrossGlint(ctx, pt.x, pt.y, unitR * 1.55 * Math.sin(Math.min(1, ip * 1.5) * Math.PI), a - 0.2, ink, primary, core, ia)
        ring(pt.x, pt.y + 6, unitR * (0.38 + h.easeOutCubic(ip) * 2.15), 7.5 * ia, primary, ia * 0.98)
        ring(pt.x, pt.y + 6, unitR * (0.24 + h.easeOutCubic(Math.max(0, ip - 0.1)) * 1.5), 4.8 * ia, secondary, ia * 0.9)
      }
    }
    return
  }

  // ===== 9. 旋風斬／橫掃千軍／橫掃 (melee_whirlwind) =====
  if (preset === 'melee_whirlwind') {
    const big = !!spec.grand
    const spinR = unitR * (big ? 2.48 : 1.98)
    const env = t < 0.14 ? t / 0.14 : t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3)

    once('whirl_hit', t >= 0.16, () => {
      h.triggerShakeOnce(0.16, crit ? 1.25 : 1)
      burst(fx, fy, big ? 34 : 22, t, {
        speedMin: 2.8,
        speedMax: 8.2,
        sizeMin: 3.5,
        sizeMax: 7.5,
        colors: [core, secondary, primary],
        lifeMin: 0.28,
        lifeMax: 0.54,
        shape: 'spark',
        drag: 0.92,
      })
    })

    const rot1 = -Math.PI * 0.6 + h.easeOutCubic(t) * Math.PI * (big ? 3.8 : 2.6)
    const rot2 = rot1 + Math.PI
    drawCrescentSlash(ctx, fx, fy + 4, spinR, rot1, rot1 + Math.PI * 1.28, (big ? 38 : 28) * s, ink, primary, secondary, core, env * 0.98, 0.72)
    drawCrescentSlash(ctx, fx, fy + 4, spinR * 0.84, rot2, rot2 + Math.PI * 1.15, (big ? 30 : 22) * s, ink, secondary, core, '#ffffff', env * 0.94, 0.72)
    if (big) {
      drawCrescentSlash(ctx, fx, fy + 4, spinR * 0.56, -rot1 * 1.15, -rot1 * 1.15 + Math.PI * 1.1, 20 * s, ink, primary, secondary, core, env * 0.88, 0.72)
    }

    ring(fx, fy + 6, spinR * (0.8 + h.easeOutCubic(t) * 0.42), 6.2 * env, primary, env * 0.94, 0.72)

    if (t > 0.12 && t < 0.8) {
      const gl = Math.sin(((t - 0.12) / 0.68) * Math.PI)
      for (const pt of tgts) {
        if (Math.hypot(pt.x - fx, pt.y - fy) < 4) continue
        drawCrossGlint(ctx, pt.x, pt.y, unitR * 1.15, t * 5, ink, secondary, core, gl * 0.98)
      }
    }
    return
  }

  // ===== 10. 高速突刺／透甲槍／破甲 (melee_thrust) =====
  if (preset === 'melee_thrust') {
    const thrustP = h.clamp(t / 0.36, 0, 1)
    const fade = t < 0.44 ? 1 : Math.max(0, (1 - t) / 0.56)

    once('thrust_hit', t >= 0.15, () => {
      h.triggerShakeOnce(0.15, crit ? 1.3 : 0.9)
      for (const pt of tgts) {
        const a = Math.atan2(pt.y - fy, pt.x - fx)
        burst(pt.x, pt.y, crit ? 24 : 16, t, {
          speedMin: 3.0,
          speedMax: 8.4,
          sizeMin: 3,
          sizeMax: 6.5,
          colors: [core, secondary, primary],
          lifeMin: 0.22,
          lifeMax: 0.44,
          shape: 'spark',
          dirAngle: a,
          spread: 0.7,
          drag: 0.91,
        })
      }
    })

    for (const pt of tgts) {
      const a = Math.atan2(pt.y - fy, pt.x - fx)
      const ux = Math.cos(a)
      const uy = Math.sin(a)
      const sx = fx + ux * unitR * 0.1
      const sy = fy + uy * unitR * 0.1
      const over = unitR * (crit ? 1.15 : 0.82)
      const ex = sx + (pt.x + ux * over - sx) * h.easeOutCubic(thrustP)
      const ey = sy + (pt.y + uy * over - sy) * h.easeOutCubic(thrustP)

      drawSlashStreak(ctx, sx, sy, ex, ey, (crit ? 16 : 12) * s * fade, ink, primary, core, fade)

      if (t >= 0.14) {
        const rp = h.clamp((t - 0.14) / 0.68, 0, 1)
        const ra = 1 - rp
        for (let k = 0; k < 3; k++) {
          const offset = (k - 0.5) * unitR * 0.42
          const rx = pt.x + ux * offset
          const ry = pt.y + uy * offset
          const ringR = unitR * (0.35 + h.easeOutCubic(rp) * (1.02 - k * 0.2))
          ctx.save()
          ctx.translate(rx, ry)
          ctx.rotate(a)
          ctx.scale(0.4, 1)
          ctx.globalCompositeOperation = 'source-over'
          ctx.globalAlpha = ra * 0.92
          ctx.strokeStyle = ink
          ctx.lineWidth = (7 - k * 1.2) * s * ra
          ctx.beginPath()
          ctx.arc(0, 0, ringR, 0, Math.PI * 2)
          ctx.stroke()
          ctx.strokeStyle = k === 0 ? core : primary
          ctx.lineWidth = (3.8 - k * 0.7) * s * ra
          ctx.beginPath()
          ctx.arc(0, 0, ringR, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        }
        drawCrossGlint(ctx, pt.x, pt.y, unitR * (crit ? 1.32 : 1.02) * ra, a, ink, primary, core, ra)
      }
    }
    return
  }

  // ===== 11. 多段連斬／連環刺／刀舞／獸爪撕裂 (melee_flurry) =====
  if (preset === 'melee_flurry') {
    const isClaw = variant === 'claw'
    const count = spec.count ?? (isClaw ? 3 : 4)

    for (const pt of tgts) {
      const baseA = Math.atan2(pt.y - fy, pt.x - fx)

      if (isClaw) {
        const p = h.clamp(t / 0.58, 0, 1)
        const fade = t < 0.48 ? 1 : Math.max(0, (1 - t) / 0.52)
        once('claw_hit', t >= 0.14, () => {
          h.triggerShakeOnce(0.14, crit ? 1.2 : 0.85)
          burst(pt.x, pt.y, 20, t, {
            speedMin: 2.2,
            speedMax: 6.4,
            sizeMin: 3,
            sizeMax: 6.5,
            colors: [core, primary, secondary, ink],
            lifeMin: 0.24,
            lifeMax: 0.46,
            shape: 'spark',
            dirAngle: baseA + 0.55,
            spread: 1.0,
            drag: 0.91,
          })
        })
        const clawAng = -0.65
        const ux = Math.cos(clawAng)
        const uy = Math.sin(clawAng)
        const nx = -uy
        const ny = ux
        for (let i = -1; i <= 1; i++) {
          const off = i * unitR * 0.34
          const len = unitR * (1.55 - Math.abs(i) * 0.16)
          const sx = pt.x + nx * off - ux * len * 0.5
          const sy = pt.y + ny * off - uy * len * 0.5
          const ex = sx + ux * len * h.easeOutCubic(h.clamp((p - (i + 1) * 0.06) / 0.72, 0, 1))
          const ey = sy + uy * len * h.easeOutCubic(h.clamp((p - (i + 1) * 0.06) / 0.72, 0, 1))
          drawSlashStreak(ctx, sx, sy, ex, ey, 9.5 * s * fade, ink, primary, core, fade)
        }
      } else {
        const angles = [-0.72, 0.78, -0.18, 1.15]
        for (let i = 0; i < count; i++) {
          const st = i * 0.13
          const p = h.clamp((t - st) / 0.44, 0, 1)
          if (p <= 0 || p >= 1) continue
          once(`flurry_${i}`, p >= 0.25, () => {
            if (i === 0) h.triggerShakeOnce(0.1, crit ? 1.15 : 0.8)
            burst(pt.x, pt.y, 9, t, {
              speedMin: 2.2,
              speedMax: 6.6,
              sizeMin: 2.8,
              sizeMax: 5.8,
              colors: [core, secondary, primary],
              lifeMin: 0.2,
              lifeMax: 0.38,
              shape: 'spark',
              dirAngle: angles[i % angles.length]!,
              spread: 0.9,
              drag: 0.91,
            })
          })
          const ang = angles[i % angles.length]!
          const len = unitR * (1.68 + (i % 2) * 0.25)
          const jx = ((i % 2) * 2 - 1) * unitR * 0.16
          const jy = (i - 1.5) * unitR * 0.12
          const drawP = h.easeOutCubic(Math.min(1, p * 2.2))
          const fade = Math.sin(p * Math.PI)
          const sx = pt.x + jx - Math.cos(ang) * len * 0.5
          const sy = pt.y + jy - Math.sin(ang) * len * 0.5
          const ex = sx + Math.cos(ang) * len * drawP
          const ey = sy + Math.sin(ang) * len * drawP
          drawSlashStreak(ctx, sx, sy, ex, ey, 9.5 * s * fade, ink, i % 2 === 0 ? primary : secondary, core, fade)
          drawCrossGlint(ctx, pt.x + jx, pt.y + jy, unitR * 0.8 * fade, ang, ink, secondary, core, fade * 0.95)
        }
      }
    }
    return
  }

  // ===== 12. 鈍擊重拳／盾擊／崩拳／地裂／踐踏 (melee_bludgeon) =====
  if (preset === 'melee_bludgeon') {
    const isEarth = variant === 'heavy_earth'
    once('bludgeon_hit', t >= 0.14, () => {
      h.triggerShakeOnce(0.14, isEarth ? 1.15 : crit ? 1.2 : 0.9)
      for (const pt of tgts) {
        burst(pt.x, pt.y + 4, isEarth ? 26 : 18, t, {
          speedMin: 2.2,
          speedMax: isEarth ? 7.8 : 6.0,
          sizeMin: 3.8,
          sizeMax: isEarth ? 8.2 : 6.5,
          colors: [ink, '#92400e', primary, secondary, core],
          lifeMin: 0.26,
          lifeMax: 0.5,
          shape: 'square',
          gravity: 0.13,
          drag: 0.92,
        })
      }
    })

    for (const pt of tgts) {
      const a = Math.atan2(pt.y - fy, pt.x - fx)
      const ip = h.clamp((t - 0.08) / 0.86, 0, 1)
      const ia = 1 - ip

      if (t < 0.42 && Math.hypot(pt.x - fx, pt.y - fy) > 6) {
        const mp = t / 0.42
        const px = fx + (pt.x - fx) * h.easeOutCubic(mp)
        const py = fy + (pt.y - fy) * h.easeOutCubic(mp)
        drawMotionChevron(ctx, px, py, a, unitR * 1.05, 6.2 * s, ink, primary, core, (1 - mp * 0.35) * 0.95)
      }

      if (t >= 0.08) {
        drawCrackedGround(
          ctx,
          pt.x,
          pt.y + 7,
          unitR * (isEarth ? 1.75 : 1.15) * (0.48 + h.easeOutCubic(Math.min(1, ip * 2.2)) * 0.65),
          sp.seed + pt.x,
          ink,
          primary,
          ia * (isEarth ? 0.98 : 0.88),
          h.rand,
          s,
          isEarth ? 9 : 6,
        )
        h.drawGlowOrb(ctx, pt.x, pt.y, unitR * (isEarth ? 1.38 : 0.95) * ia, core, secondary, primary, ia * 0.9)
        ring(pt.x, pt.y + 5, unitR * (0.35 + h.easeOutCubic(ip) * (isEarth ? 2.25 : 1.55)), (isEarth ? 7.2 : 5.4) * ia, primary, ia * 0.98)
        ring(pt.x, pt.y + 5, unitR * (0.22 + h.easeOutCubic(Math.max(0, ip - 0.1)) * (isEarth ? 1.55 : 1.1)), 4.2 * ia, secondary, ia * 0.92)
      }
    }
    return
  }

  // ===== 13. 偷襲／暗殺／靈魂收割／點穴 (shadow_backstab) =====
  if (preset === 'shadow_backstab') {
    once('backstab_hit', t >= 0.14, () => {
      h.triggerShakeOnce(0.14, crit ? 1.3 : 1)
      for (const pt of tgts) {
        burst(pt.x, pt.y, crit ? 28 : 20, t, {
          speedMin: 2.2,
          speedMax: 6.8,
          sizeMin: 3.8,
          sizeMax: 8,
          colors: [ink, secondary, primary, core],
          lifeMin: 0.28,
          lifeMax: 0.52,
          shape: 'diamond',
          drag: 0.91,
        })
      }
    })

    for (const pt of tgts) {
      const p1 = h.clamp(t / 0.36, 0, 1)
      const p2 = h.clamp((t - 0.1) / 0.38, 0, 1)
      const fade = t < 0.48 ? 1 : Math.max(0, (1 - t) / 0.52)
      const span = unitR * (crit ? 1.75 : 1.42)

      h.drawGlowOrb(ctx, pt.x, pt.y, unitR * 1.35 * fade, core, primary, ink, fade * 0.82)

      const e1 = h.easeOutCubic(p1)
      drawSlashStreak(
        ctx,
        pt.x - span * 0.65,
        pt.y - span * 0.55,
        pt.x - span * 0.65 + span * 1.3 * e1,
        pt.y - span * 0.55 + span * 1.1 * e1,
        12 * s * fade,
        ink,
        primary,
        core,
        fade,
      )
      if (p2 > 0) {
        const e2 = h.easeOutCubic(p2)
        drawSlashStreak(
          ctx,
          pt.x + span * 0.65,
          pt.y - span * 0.55,
          pt.x + span * 0.65 - span * 1.3 * e2,
          pt.y - span * 0.55 + span * 1.1 * e2,
          11.2 * s * fade,
          ink,
          secondary,
          core,
          fade,
        )
      }

      if (t >= 0.14) {
        const ga = Math.sin(h.clamp((t - 0.14) / 0.68, 0, 1) * Math.PI)
        drawCrossGlint(ctx, pt.x, pt.y, unitR * (crit ? 1.65 : 1.25), 0, ink, primary, core, ga)
      }
    }
    return
  }

  // ===== 14. 弓箭射擊／瞄準／連射／飛刀 (ranged_arrow) =====
  if (preset === 'ranged_arrow') {
    const aimA = Math.atan2(cy - fy, cx - fx)
    if (t < 0.36) {
      const bp = t / 0.36
      drawCrescentSlash(
        ctx,
        fx + Math.cos(aimA) * unitR * 0.3,
        fy + Math.sin(aimA) * unitR * 0.3,
        unitR * 0.72,
        aimA - 1.0,
        aimA + 1.0,
        10 * s * (1 - bp),
        ink,
        primary,
        secondary,
        core,
        (1 - bp) * 0.94,
        1,
      )
    }

    for (const m of sp.meteors) {
      if (t < m.startT) continue
      const ang = Math.atan2(m.ty - m.sy, m.tx - m.sx)
      if (t < m.hitT) {
        const fp = (t - m.startT) / Math.max(0.01, m.hitT - m.startT)
        const ax = m.sx + (m.tx - m.sx) * fp
        const ay = m.sy + (m.ty - m.sy) * fp
        drawArrowProjectile(ctx, ax, ay, ang, m.size, ink, primary, secondary, core, 1, s, 56)
      } else {
        if (!m.exploded) {
          m.exploded = true
          h.triggerShakeOnce(m.hitT, crit ? 1.3 : 0.85)
          burst(m.tx, m.ty, crit ? 22 : 14, t, {
            speedMin: 2.2,
            speedMax: crit ? 7.2 : 5.4,
            sizeMin: 2.8,
            sizeMax: 6.0,
            colors: [core, secondary, primary],
            lifeMin: 0.22,
            lifeMax: 0.4,
            shape: 'spark',
            dirAngle: ang,
            spread: 1.1,
            drag: 0.91,
          })
        }
        const impP = h.clamp((t - m.hitT) / 0.44, 0, 1)
        if (impP < 1) {
          const ia = 1 - impP
          drawCrossGlint(ctx, m.tx, m.ty, unitR * (crit ? 1.28 : 0.92) * ia, ang, ink, primary, core, ia)
          ring(m.tx, m.ty + 2, unitR * (0.28 + h.easeOutCubic(impP) * (crit ? 1.3 : 0.9)), 4.6 * ia, primary, ia * 0.92)
        }
      }
    }
    return
  }

  // ===== 15. 箭雨／箭雨風暴／天穹之矢 (arrow_rain) =====
  if (preset === 'arrow_rain') {
    if (t < 0.38) {
      const p0 = t / 0.38
      ring(fx, fy - unitR * 0.25, unitR * (0.4 + h.easeOutCubic(p0) * 1.15), 4.8 * (1 - p0), primary, (1 - p0) * 0.92, 0.55)
    }

    const zoneA = t < 0.16 ? t / 0.16 : t < 0.74 ? 0.9 : Math.max(0, (1 - t) / 0.26) * 0.9
    ring(cx, cy + 8, unitR * (spec.grand ? 2.15 : 1.7), 4.4, primary, zoneA * 0.76, 0.72)

    for (const m of sp.meteors) {
      if (t < m.startT) continue
      const ang = Math.atan2(m.ty - m.sy, m.tx - m.sx)
      if (t < m.hitT) {
        const fp = (t - m.startT) / Math.max(0.01, m.hitT - m.startT)
        const ax = m.sx + (m.tx - m.sx) * fp
        const ay = m.sy + (m.ty - m.sy) * fp
        drawArrowProjectile(ctx, ax, ay, ang, m.size, ink, primary, secondary, core, 0.98, s, 40)
      } else {
        if (!m.exploded) {
          m.exploded = true
          h.triggerShakeOnce(m.hitT, 0.75)
          burst(m.tx, m.ty, 7, t, {
            speedMin: 1.8,
            speedMax: 5.0,
            sizeMin: 2.5,
            sizeMax: 5.0,
            colors: [core, secondary, primary],
            lifeMin: 0.18,
            lifeMax: 0.36,
            shape: 'spark',
            drag: 0.9,
          })
        }
        const impP = h.clamp((t - m.hitT) / 0.36, 0, 1)
        if (impP < 1) {
          const ia = 1 - impP
          drawArrowProjectile(ctx, m.tx, m.ty, ang, m.size * 0.78, ink, primary, secondary, core, ia * 0.85, s, 0)
          ring(m.tx, m.ty + 2, unitR * (0.2 + h.easeOutCubic(impP) * 0.7), 3.4 * ia, secondary, ia * 0.88)
        }
      }
    }
    return
  }

  // ===== 16. 戰嚎／狂暴／戰歌／集結號令／動作如潮 (martial_warcry) =====
  if (preset === 'martial_warcry') {
    const origin = { x: fx, y: fy }
    once('warcry_burst', t >= 0.05, () => {
      h.triggerShakeOnce(0.08, 0.85)
      burst(origin.x, origin.y, spec.grand ? 30 : 22, t, {
        speedMin: 1.6,
        speedMax: 5.6,
        sizeMin: 3.8,
        sizeMax: 7.8,
        colors: [core, secondary, primary],
        lifeMin: 0.32,
        lifeMax: 0.66,
        shape: 'diamond',
        gravity: -0.09,
        drag: 0.94,
      })
    })

    for (let k = 0; k < 4; k++) {
      const p = h.clamp((t - k * 0.1) / 0.66, 0, 1)
      if (p <= 0 || p >= 1) continue
      const maxR = unitR * (spec.grand ? 2.85 : 2.0)
      ring(
        origin.x,
        origin.y + 4,
        unitR * 0.3 + h.easeOutCubic(p) * maxR,
        (6.4 - k * 0.8) * (1 - p),
        k % 2 === 0 ? primary : secondary,
        (1 - p) * 0.96,
        0.74,
      )
    }

    const rayA = Math.sin(h.clamp(t / 0.78, 0, 1) * Math.PI)
    if (rayA > 0.02) {
      const rays = 10
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * Math.PI * 2 + t * 0.8
        const r0 = unitR * 0.4
        const r1 = unitR * (1.42 + (i % 2) * 0.5) * h.easeOutCubic(Math.min(1, t * 1.8))
        drawSlashStreak(
          ctx,
          origin.x + Math.cos(ang) * r0,
          origin.y + Math.sin(ang) * r0 * 0.76,
          origin.x + Math.cos(ang) * r1,
          origin.y + Math.sin(ang) * r1 * 0.76,
          5.5 * s,
          ink,
          i % 2 === 0 ? primary : secondary,
          core,
          rayA * 0.92,
        )
      }
      h.drawGlowOrb(ctx, origin.x, origin.y, unitR * 1.2 * rayA, core, secondary, primary, rayA * 0.78)
    }

    for (const pt of tgts) {
      if (Math.hypot(pt.x - origin.x, pt.y - origin.y) < 6) continue
      const tp = h.clamp((t - 0.16) / 0.68, 0, 1)
      if (tp > 0 && tp < 1) {
        ring(pt.x, pt.y + 6, unitR * (0.35 + h.easeOutCubic(tp) * 1.1), 4.6 * (1 - tp), secondary, (1 - tp) * 0.92)
      }
    }
    return
  }

  // ===== 17. 防禦姿態／舉盾／先祖守護 (martial_guard) =====
  if (preset === 'martial_guard') {
    const targets = tgts.length ? tgts : [{ x: fx, y: fy }]
    const env = t < 0.18 ? t / 0.18 : t < 0.72 ? 1 : Math.max(0, (1 - t) / 0.28)
    const popScale = 0.76 + h.easeOutCubic(Math.min(1, t / 0.25)) * 0.28

    for (const pt of targets) {
      ring(pt.x, pt.y + unitR * 0.32, unitR * (1.05 + t * 0.35), 4.6 * env, primary, env * 0.9, 0.64)
      drawShieldEmblem(ctx, pt.x, pt.y - 6 * s, unitR * 1.15 * popScale, ink, primary, secondary, core, env, h.clamp((t - 0.14) / 0.55, 0, 1), s)
      if (t > 0.2 && t < 0.78) {
        const gA = Math.sin(((t - 0.2) / 0.58) * Math.PI)
        drawCrossGlint(ctx, pt.x + unitR * 0.42, pt.y - unitR * 0.42, unitR * 0.58, 0, ink, secondary, core, gA * 0.96)
      }
    }
    return
  }

  // ===== 18. 未命中揮空／招架微星閃 (martial_miss) =====
  if (preset === 'martial_miss') {
    const pt = tgts[0] ?? { x: fx, y: fy }
    const a = Math.atan2(pt.y - fy, pt.x - fx)
    const p = h.clamp(t / 0.72, 0, 1)
    const fade = 1 - p
    drawCrescentSlash(
      ctx,
      pt.x - Math.cos(a) * unitR * 0.25,
      pt.y - Math.sin(a) * unitR * 0.25,
      unitR * 0.92,
      a - 0.85,
      a - 0.85 + 1.7 * h.easeOutCubic(p),
      10 * s * fade,
      ink,
      primary,
      secondary,
      core,
      fade * 0.82,
    )
    if (t > 0.1 && t < 0.65) {
      drawCrossGlint(ctx, pt.x, pt.y, unitR * 0.58 * Math.sin(((t - 0.1) / 0.55) * Math.PI), a + 0.6, ink, primary, core, 0.8)
    }
  }
}

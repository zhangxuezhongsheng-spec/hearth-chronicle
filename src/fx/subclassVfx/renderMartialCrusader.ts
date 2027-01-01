// 5E 衍生子職業專屬 60fps Canvas 特效 — 戰士／野蠻人／聖騎士（Martial & Crusader VFX Studio）
// 涵蓋 5 套多段式演出原型 × 15 種專屬招式變體：
// 1. tactical_command_matrix   (戰術大師：command / feint / tactician)
// 2. champion_crimson_cleave   (冠軍勇士＆狂戰士：mighty_cleave / heroic_charge / flurry / frenzied_chop / blood_roar / rampage)
// 3. primal_totem_spirit       (圖騰武士：bear_slam / wolf_howl / primal_avatar)
// 4. holy_bastion_nimbus       (奉獻聖騎士：sacred_bastion / turn_unholy / holy_nimbus)
// 5. vengeance_judgment_blade  (復仇聖騎士：oath_verdict / hunters_leap / inquisitor_smite)
//
// 所有繪製層皆遵守「深墨描底 (source-over) → 飽和主色 → 熾白鋒芒 (lighter)」高對比原則，
// 確保在淺色羊皮紙 2D 棋盤與深色 3D 桌遊棋盤上皆銳利醒目。

import type { MartialRenderHelpers, MartialRenderHost } from '../martialVfxRenderer'
import {
  drawBeamLine,
  drawGroundFissures,
  drawHexShieldDome,
  drawRunicRing,
  drawStarFlare,
  drawStylizedSword,
  drawTripleArc,
  safeR,
} from './primitives'
import type { SubclassVfxRenderCtx, SubclassVfxSpec } from './types'

interface ColorPalette {
  ink: string
  primary: string
  secondary: string
  core: string
  accent: string
}

function getPalette(spec: SubclassVfxSpec): ColorPalette {
  return {
    ink: spec.ink || '#1a1110',
    primary: spec.primary || '#f59e0b',
    secondary: spec.secondary || '#d97706',
    core: spec.core || '#fffbeb',
    accent: spec.accent || spec.secondary || '#fde68a',
  }
}

function getSafeTargets(rc: SubclassVfxRenderCtx): { x: number; y: number }[] {
  return rc.targets.length > 0 ? rc.targets : [{ x: rc.fromX, y: rc.fromY }]
}

function getFlags(sp: MartialRenderHost): Record<string, boolean> {
  if (!sp.burstFlags) sp.burstFlags = {}
  return sp.burstFlags
}

function safeAlpha(a: number): number {
  return Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 0
}

/** 三層高對比衝擊波光環（確保淺色羊皮紙與深色棋盤皆清晰立體） */
function drawContrastShockRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  lineW: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  tiltY = 0.62,
): void {
  const a = safeAlpha(alpha)
  if (a <= 0.01 || radius <= 1) return
  const r = safeR(radius)
  const w = Math.max(1.2, lineW)

  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, tiltY)

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a * 0.82
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = w * 1.65
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalAlpha = a
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = w
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = a * 0.88
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1, w * 0.36)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.restore()
}

/** 戰術方向箭頭／衝擊折線（朝向 angle） */
function drawChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  const a = safeAlpha(alpha)
  if (a <= 0.01 || size <= 1) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const trace = () => {
    ctx.beginPath()
    ctx.moveTo(-size * 0.72, -size * 0.65)
    ctx.lineTo(size * 0.35, 0)
    ctx.lineTo(-size * 0.72, size * 0.65)
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a * 0.88
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = width * 1.55
  trace()
  ctx.stroke()

  ctx.globalAlpha = a
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = width
  trace()
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = a * 0.92
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.1, width * 0.36)
  trace()
  ctx.stroke()

  ctx.restore()
}

/** 沖天能量／狂怒／審判聖火光柱（底部中心於 x, y，向上延伸 height） */
function drawVerticalPillar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  colors: { ink: string; primary: string; secondary: string; core: string },
  alpha: number,
): void {
  const a = safeAlpha(alpha)
  if (a <= 0.01 || width <= 1 || height <= 2) return
  const hw = width * 0.5

  ctx.save()
  // 1. 深墨外暈描底
  const inkGrad = ctx.createLinearGradient(x, y, x, y - height)
  inkGrad.addColorStop(0, colors.ink)
  inkGrad.addColorStop(0.75, colors.ink)
  inkGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a * 0.55
  ctx.fillStyle = inkGrad
  ctx.fillRect(x - hw * 1.24, y - height, hw * 2.48, height)

  // 2. 飽和主體能量柱
  const bodyGrad = ctx.createLinearGradient(x - hw, y, x + hw, y)
  bodyGrad.addColorStop(0, 'rgba(0,0,0,0)')
  bodyGrad.addColorStop(0.2, colors.secondary)
  bodyGrad.addColorStop(0.5, colors.primary)
  bodyGrad.addColorStop(0.8, colors.secondary)
  bodyGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = a * 0.92
  ctx.fillStyle = bodyGrad
  ctx.fillRect(x - hw, y - height, hw * 2, height)

  // 頂部漸隱遮罩線條：改用垂直雙層光核
  const coreGrad = ctx.createLinearGradient(x, y, x, y - height)
  coreGrad.addColorStop(0, colors.core)
  coreGrad.addColorStop(0.6, colors.primary)
  coreGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = a * 0.9
  ctx.fillStyle = coreGrad
  ctx.fillRect(x - hw * 0.38, y - height, hw * 0.76, height)

  // 左右邊緣銳利光線
  ctx.strokeStyle = colors.ink
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a * 0.7
  ctx.lineWidth = Math.max(1.5, width * 0.07)
  ctx.beginPath()
  ctx.moveTo(x - hw * 0.98, y)
  ctx.lineTo(x - hw * 0.85, y - height * 0.88)
  ctx.moveTo(x + hw * 0.98, y)
  ctx.lineTo(x + hw * 0.85, y - height * 0.88)
  ctx.stroke()

  ctx.restore()
}

/** 確定性鋸齒電弧（狂戰血海雷霆／高壓能量） */
function drawLightningArc(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  segs: number,
  amp: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  const a = safeAlpha(alpha)
  if (a <= 0.01 || segs < 2) return
  const dx = x1 - x0
  const dy = y1 - y0
  const dist = Math.hypot(dx, dy)
  if (dist < 2) return
  const nx = -dy / dist
  const ny = dx / dist

  const pts: { x: number; y: number }[] = [{ x: x0, y: y0 }]
  for (let i = 1; i < segs; i++) {
    const f = i / segs
    const pseudo = Math.sin((seed + i * 17.3) * 127.1 + 311.7) * 43758.5453
    const jitter = (pseudo - Math.floor(pseudo) - 0.5) * 2
    const env = Math.sin(f * Math.PI)
    pts.push({
      x: x0 + dx * f + nx * jitter * amp * env,
      y: y0 + dy * f + ny * jitter * amp * env,
    })
  }
  pts.push({ x: x1, y: y1 })

  const trace = () => {
    ctx.beginPath()
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!
      if (i === 0) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    }
  }

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a * 0.86
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = width * 1.7
  trace()
  ctx.stroke()

  ctx.globalAlpha = a
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = width
  trace()
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = a * 0.95
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1, width * 0.38)
  trace()
  ctx.stroke()

  ctx.restore()
}

/** 繪製對稱展開的羽翼（神聖天使翼／蒼鷹圖騰翼） */
function drawStylizedWings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  span: number,
  angle: number,
  flap: number,
  colors: { ink: string; primary: string; secondary: string; core: string },
  alpha: number,
): void {
  const a = safeAlpha(alpha)
  if (a <= 0.01 || span <= 4) return

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(angle)

  for (const side of [-1, 1] as const) {
    ctx.save()
    ctx.scale(side, 1)
    ctx.rotate(-0.22 + flap * 0.25)

    // 3 層層疊羽刃
    for (let layer = 0; layer < 3; layer++) {
      const len = span * (1 - layer * 0.22)
      const drop = span * (0.28 + layer * 0.16)
      const traceFeather = () => {
        ctx.beginPath()
        ctx.moveTo(0, layer * span * 0.06)
        ctx.quadraticCurveTo(len * 0.48, -span * 0.34 + layer * span * 0.12, len, -span * 0.12 + drop)
        ctx.quadraticCurveTo(len * 0.52, drop * 0.48, 0, span * 0.16 + layer * span * 0.08)
        ctx.closePath()
      }

      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = a * 0.82
      ctx.fillStyle = colors.ink
      ctx.strokeStyle = colors.ink
      ctx.lineWidth = Math.max(2, span * 0.05)
      traceFeather()
      ctx.stroke()

      ctx.globalAlpha = a * (0.92 - layer * 0.14)
      ctx.fillStyle = layer === 0 ? colors.primary : colors.secondary
      traceFeather()
      ctx.fill()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = a * 0.72
      ctx.strokeStyle = colors.core
      ctx.lineWidth = Math.max(1.1, span * 0.025)
      ctx.beginPath()
      ctx.moveTo(span * 0.06, layer * span * 0.06)
      ctx.quadraticCurveTo(len * 0.48, -span * 0.24 + layer * span * 0.1, len * 0.94, -span * 0.1 + drop)
      ctx.stroke()
    }
    ctx.restore()
  }

  ctx.restore()
}

/** 繪製發光新月徽記（蒼狼集獵號／三靈降臨狼靈） */
function drawCrescentMoon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  const a = safeAlpha(alpha)
  if (a <= 0.01 || radius <= 2) return
  const r = safeR(radius)

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)

  const traceMoon = (rad: number) => {
    ctx.beginPath()
    ctx.arc(0, 0, safeR(rad), -Math.PI * 0.65, Math.PI * 0.65, false)
    ctx.arc(rad * 0.36, 0, safeR(rad * 0.78), Math.PI * 0.56, -Math.PI * 0.56, true)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a * 0.88
  ctx.fillStyle = colors.ink
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = Math.max(2.2, r * 0.16)
  traceMoon(r)
  ctx.stroke()
  ctx.fill()

  ctx.globalAlpha = a
  ctx.fillStyle = colors.primary
  traceMoon(r * 0.94)
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = a * 0.9
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.2, r * 0.09)
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 0.86), -Math.PI * 0.55, Math.PI * 0.55, false)
  ctx.stroke()

  ctx.restore()
}

// ============================================================================
//  1. 預初始化函式：initMartialCrusaderVfx
// ============================================================================

export function initMartialCrusaderVfx(
  sp: MartialRenderHost,
  spec: SubclassVfxSpec,
  cw: number,
  ch: number,
  h: MartialRenderHelpers,
): void {
  sp.burstFlags = sp.burstFlags ?? {}
  const W = Number.isFinite(cw) && cw > 0 ? cw : 800
  const H = Number.isFinite(ch) && ch > 0 ? ch : 600

  const rawTargets =
    sp.ev?.targets && sp.ev.targets.length > 0
      ? sp.ev.targets
      : [{ x: sp.ev?.fromX ?? 50, y: sp.ev?.fromY ?? 50 }]
  const tgts = rawTargets.map((pt) => ({
    x: (pt.x / 100) * W,
    y: (pt.y / 100) * H,
  }))
  const span = Math.max(28, Math.min(W, H) * 0.09)

  // 熾焰天罰斬：預先生成天降審判火刃碎片
  if (spec.preset === 'vengeance_judgment_blade' && spec.variant === 'inquisitor_smite') {
    const count = spec.count ?? 10
    for (let i = 0; i < count; i++) {
      const base = tgts[i % tgts.length]!
      const ang = h.rand(sp.seed + i * 11.7) * Math.PI * 2
      const dist = (0.45 + h.rand(sp.seed + i * 19.3) * 1.25) * span
      const tx = base.x + Math.cos(ang) * dist
      const ty = base.y + Math.sin(ang) * dist * 0.65
      const startT = 0.24 + h.rand(sp.seed + i * 7.1) * 0.24
      const hitT = Math.min(0.86, startT + 0.16 + h.rand(sp.seed + i * 5.3) * 0.1)
      sp.meteors.push({
        tx,
        ty,
        sx: tx + (h.rand(sp.seed + i * 3.7) - 0.5) * span * 0.4,
        sy: ty - Math.max(H * 0.42, span * 3.8),
        startT,
        hitT,
        size: 5 + h.rand(sp.seed + i * 13.9) * 5,
        exploded: false,
      })
    }
    return
  }

  // 圖騰武士：巨熊震踏飛濺碎石／三靈降臨匯聚靈晶
  if (spec.preset === 'primal_totem_spirit') {
    if (spec.variant === 'bear_slam' || spec.variant === 'primal_avatar') {
      const count = spec.variant === 'primal_avatar' ? 9 : 8
      const originX = ((sp.ev?.fromX ?? 50) / 100) * W
      const originY = ((sp.ev?.fromY ?? 50) / 100) * H
      for (let i = 0; i < count; i++) {
        const base = spec.variant === 'primal_avatar' ? { x: originX, y: originY } : tgts[i % tgts.length]!
        const ang = (i / count) * Math.PI * 2 + h.rand(sp.seed + i * 9.1) * 0.45
        const dist = (0.5 + h.rand(sp.seed + i * 14.3) * 1.35) * span
        const startT = spec.variant === 'primal_avatar' ? 0.06 + (i % 3) * 0.06 : 0.26 + h.rand(sp.seed + i * 4.1) * 0.08
        const hitT = spec.variant === 'primal_avatar' ? 0.42 : Math.min(0.86, startT + 0.32 + h.rand(sp.seed + i * 6.7) * 0.14)
        sp.meteors.push({
          tx: spec.variant === 'primal_avatar' ? base.x : base.x + Math.cos(ang) * dist,
          ty: spec.variant === 'primal_avatar' ? base.y : base.y + Math.sin(ang) * dist * 0.62,
          sx: spec.variant === 'primal_avatar' ? base.x + Math.cos(ang) * dist * 1.4 : base.x,
          sy: spec.variant === 'primal_avatar' ? base.y + Math.sin(ang) * dist * 0.9 - span * 0.8 : base.y,
          startT,
          hitT,
          size: 4 + h.rand(sp.seed + i * 17.7) * 4.5,
          exploded: false,
        })
      }
    }
    return
  }

  // 聖潔日輪：天降聖光羽塵
  if (spec.preset === 'holy_bastion_nimbus' && spec.variant === 'holy_nimbus') {
    const cx = ((sp.ev?.fromX ?? 50) / 100) * W
    const cy = ((sp.ev?.fromY ?? 50) / 100) * H
    for (let i = 0; i < 8; i++) {
      const offX = (h.rand(sp.seed + i * 8.3) - 0.5) * span * 3.2
      const startT = 0.05 + h.rand(sp.seed + i * 12.1) * 0.35
      sp.meteors.push({
        tx: cx + offX,
        ty: cy + (h.rand(sp.seed + i * 15.7) - 0.3) * span,
        sx: cx + offX * 0.85,
        sy: Math.max(0, cy - span * 3.6),
        startT,
        hitT: Math.min(0.95, startT + 0.45),
        size: 3.5 + h.rand(sp.seed + i * 19.1) * 3.5,
        exploded: false,
      })
    }
  }
}

// ============================================================================
//  2. Preset 1: tactical_command_matrix（戰士・戰術大師）
// ============================================================================

function renderTacticalCommandMatrix(rc: SubclassVfxRenderCtx): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, h } = rc
  const pal = getPalette(spec)
  const targets = getSafeTargets(rc)
  const flags = getFlags(sp)
  const variant = spec.variant || 'command'

  // ── Variant C: 破陣軍略 (tactician, grand) ──
  if (variant === 'tactician') {
    let sumX = fromX
    let sumY = fromY
    for (const pt of targets) {
      sumX += pt.x
      sumY += pt.y
    }
    const cx = sumX / (targets.length + 1)
    const cy = sumY / (targets.length + 1)

    const gridIn = h.easeOutCubic(h.clamp(t / 0.28, 0, 1))
    const fadeOut = 1 - h.clamp((t - 0.76) / 0.24, 0, 1)
    const gridA = safeAlpha(gridIn * fadeOut)

    // 1. 戰場菱形戰術方陣網格覆蓋
    if (gridA > 0.01) {
      const maxSpan = unitR * 3.8 * (0.25 + 0.75 * gridIn)
      const step = Math.max(16, unitR * 0.92)
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(1, 0.62)
      ctx.rotate(Math.PI / 4 + t * 0.14)

      const halfSteps = Math.max(2, Math.min(5, Math.ceil(maxSpan / step)))
      const bound = halfSteps * step

      // 外框墨線與金框
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = gridA * 0.65
      ctx.strokeStyle = pal.ink
      ctx.lineWidth = 4.2 * s
      ctx.strokeRect(-bound, -bound, bound * 2, bound * 2)

      ctx.globalAlpha = gridA * 0.52
      ctx.strokeStyle = pal.primary
      ctx.lineWidth = 1.6 * s
      for (let i = -halfSteps; i <= halfSteps; i++) {
        const p = i * step
        ctx.beginPath()
        ctx.moveTo(p, -bound)
        ctx.lineTo(p, bound)
        ctx.moveTo(-bound, p)
        ctx.lineTo(bound, p)
        ctx.stroke()
      }

      // 交叉節點星點
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = gridA * 0.78
      ctx.fillStyle = pal.core
      for (let ix = -halfSteps; ix <= halfSteps; ix++) {
        for (let iy = -halfSteps; iy <= halfSteps; iy++) {
          if ((Math.abs(ix) + Math.abs(iy)) % 2 !== 0) continue
          ctx.beginPath()
          ctx.arc(ix * step, iy * step, safeR(2.2 * s), 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.restore()
    }

    // 2. 雙層巨型旋轉戰術羅盤陣
    const compR = unitR * (1.35 + 0.65 * gridIn)
    drawRunicRing(ctx, cx, cy, safeR(compR), t * 1.9, 8, pal, gridA * 0.92, 0.62, 2.8 * s)
    drawRunicRing(ctx, cx, cy, safeR(compR * 0.68), -t * 2.8, 4, { ink: pal.ink, primary: pal.accent, core: pal.core }, gridA * 0.88, 0.62, 2.2 * s)

    // 羅盤四方指針
    if (gridA > 0.02) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(1, 0.62)
      ctx.rotate(t * 1.1)
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2
        const tipX = Math.cos(ang) * compR * 1.18
        const tipY = Math.sin(ang) * compR * 1.18
        drawBeamLine(ctx, Math.cos(ang) * compR * 0.72, Math.sin(ang) * compR * 0.72, tipX, tipY, 3.6 * s, pal, gridA * 0.9)
      }
      ctx.restore()
    }

    // 3. 統帥雙弧橫掃斬擊
    if (t >= 0.22 && t <= 0.74) {
      const p = h.clamp((t - 0.22) / 0.52, 0, 1)
      const sweepA = safeAlpha(Math.sin(p * Math.PI))
      const sweepR = unitR * (1.55 + 0.95 * h.easeOutCubic(p))
      const a0 = -Math.PI * 0.85 + p * Math.PI * 1.45
      drawTripleArc(ctx, cx, cy, safeR(sweepR), a0 - 1.35, a0, 12 * s * sweepA, pal, sweepA, 0.62)
      const a1 = Math.PI * 0.15 + p * Math.PI * 1.45
      drawTripleArc(ctx, cx, cy, safeR(sweepR * 0.82), a1 - 1.25, a1, 9 * s * sweepA, { ink: pal.ink, primary: pal.secondary, core: pal.core }, sweepA * 0.9, 0.62)
    }

    // 4. 向量鎖定光束射向每個目標
    if (t >= 0.16 && t <= 0.86) {
      const lp = h.easeOutCubic(h.clamp((t - 0.16) / 0.22, 0, 1))
      const beamA = safeAlpha(lp * (1 - h.clamp((t - 0.64) / 0.22, 0, 1)))
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i]!
        const ex = fromX + (tgt.x - fromX) * lp
        const ey = fromY + (tgt.y - fromY) * lp
        const dist = Math.hypot(tgt.x - fromX, tgt.y - fromY)
        if (dist > 6) {
          drawBeamLine(ctx, fromX, fromY, ex, ey, 4.6 * s, pal, beamA)
          const ang = Math.atan2(tgt.y - fromY, tgt.x - fromX)
          const chFrac = (t * 2.6 + i * 0.27) % 1
          if (chFrac < lp) {
            drawChevron(
              ctx,
              fromX + (tgt.x - fromX) * chFrac,
              fromY + (tgt.y - fromY) * chFrac,
              ang,
              10 * s,
              3 * s,
              pal,
              beamA,
            )
          }
        }
        // 目標菱形鎖定框與星芒
        drawRunicRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.78 + 0.15 * Math.sin(t * 14))), -t * 3.4 + i, 4, pal, beamA * 0.95, 0.72, 2.2 * s)
        if (t >= 0.30) {
          const hitP = h.clamp((t - 0.30) / 0.36, 0, 1)
          const fA = safeAlpha(1 - hitP)
          drawStarFlare(ctx, tgt.x, tgt.y, unitR * 0.78 * (0.5 + 0.7 * hitP), unitR * 0.15, 4, Math.PI / 4 + t * 2, pal, fA)
        }
      }
    }

    // 5. 戰旗衝擊波與旗幟剪影
    if (t >= 0.32 && t <= 0.92) {
      const bp = h.clamp((t - 0.32) / 0.6, 0, 1)
      const ba = safeAlpha(1 - bp)
      drawContrastShockRing(ctx, cx, cy, safeR(unitR * (0.6 + 3.2 * h.easeOutCubic(bp))), 6.5 * s * ba + 1.5, pal, ba, 0.62)

      // 施法者上方戰旗光徽
      const flagA = safeAlpha(Math.sin(Math.min(1, bp * 1.4) * Math.PI))
      if (flagA > 0.02) {
        const bx = fromX
        const by = fromY - unitR * 1.15
        drawBeamLine(ctx, bx, by + unitR * 0.9, bx, by - unitR * 0.95, 3.5 * s, pal, flagA)
        ctx.save()
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = flagA * 0.88
        ctx.fillStyle = pal.ink
        ctx.beginPath()
        ctx.moveTo(bx, by - unitR * 0.92)
        ctx.lineTo(bx + unitR * 0.92, by - unitR * 0.56)
        ctx.lineTo(bx, by - unitR * 0.16)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = pal.primary
        ctx.beginPath()
        ctx.moveTo(bx + 2 * s, by - unitR * 0.84)
        ctx.lineTo(bx + unitR * 0.8, by - unitR * 0.56)
        ctx.lineTo(bx + 2 * s, by - unitR * 0.24)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    }

    if (!flags.grid && t >= 0.08) {
      flags.grid = true
      h.burstParticles(cx, cy, 18, t, {
        speedMin: 40 * s,
        speedMax: 150 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [pal.primary, pal.core, pal.accent],
        lifeMin: 0.35,
        lifeMax: 0.65,
        shape: 'diamond',
        drag: 0.93,
      })
    }
    if (!flags.banner && t >= 0.34) {
      flags.banner = true
      h.triggerShakeOnce(0.34, 1.25)
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 16, t, {
          speedMin: 60 * s,
          speedMax: 210 * s,
          sizeMin: 3 * s,
          sizeMax: 6.5 * s,
          colors: [pal.core, pal.primary, pal.secondary],
          lifeMin: 0.28,
          lifeMax: 0.58,
          shape: 'spark',
          drag: 0.91,
        })
      }
    }
    return
  }

  // ── Variant B: 突刺破勢 (feint) ──
  if (variant === 'feint') {
    for (let idx = 0; idx < targets.length; idx++) {
      const tgt = targets[idx]!
      const dx = tgt.x - fromX
      const dy = tgt.y - fromY
      const dist = Math.max(12, Math.hypot(dx, dy))
      const ang = Math.atan2(dy, dx)
      const nx = -Math.sin(ang)
      const ny = Math.cos(ang)

      // 雙偏移殘影虛晃突刺光束
      const feints = [
        { t0: 0.04, t1: 0.36, side: 1, key: `f1_${idx}` },
        { t0: 0.13, t1: 0.44, side: -1, key: `f2_${idx}` },
      ]
      for (const f of feints) {
        if (t >= f.t0 && t <= f.t1) {
          const p = h.clamp((t - f.t0) / (f.t1 - f.t0), 0, 1)
          const prog = h.easeOutCubic(Math.min(1, p * 1.9))
          const a = safeAlpha(Math.sin(p * Math.PI) * 0.85)
          const lat = f.side * unitR * 0.48
          const sx = fromX + nx * lat * 0.65
          const sy = fromY + ny * lat * 0.65
          const ex = sx + (tgt.x + nx * lat * 0.32 - sx) * prog
          const ey = sy + (tgt.y + ny * lat * 0.32 - sy) * prog
          drawBeamLine(ctx, sx, sy, ex, ey, 5.2 * s, { ink: pal.ink, primary: pal.secondary, core: pal.core }, a)
          drawStarFlare(ctx, ex, ey, 14 * s, 3.2 * s, 4, ang, pal, a * 0.9)
        }
        if (!flags[f.key] && t >= f.t0 + 0.06) {
          flags[f.key] = true
          h.burstParticles(fromX + dx * 0.65 + nx * f.side * unitR * 0.3, fromY + dy * 0.65 + ny * f.side * unitR * 0.3, 7, t, {
            speedMin: 40 * s,
            speedMax: 120 * s,
            sizeMin: 2 * s,
            sizeMax: 4.5 * s,
            colors: [pal.accent, pal.core],
            lifeMin: 0.18,
            lifeMax: 0.34,
            shape: 'spark',
            dirAngle: ang,
            spread: 0.5,
          })
        }
      }

      // 主突刺穿甲光槍
      if (t >= 0.25 && t <= 0.78) {
        const p = h.clamp((t - 0.25) / 0.53, 0, 1)
        const thrustP = h.easeOutCubic(Math.min(1, p * 2.8))
        const fade = safeAlpha(1 - h.clamp((p - 0.42) / 0.58, 0, 1))
        const overLen = dist + unitR * 0.72
        const tipX = fromX + Math.cos(ang) * overLen * thrustP
        const tipY = fromY + Math.sin(ang) * overLen * thrustP
        drawBeamLine(ctx, fromX, fromY, tipX, tipY, 10.5 * s * (0.45 + 0.55 * fade), pal, fade)

        // 銳利矛尖菱形閃光
        ctx.save()
        ctx.translate(tipX, tipY)
        ctx.rotate(ang)
        const tipL = unitR * 0.48
        const tipW = unitR * 0.16
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = fade * 0.9
        ctx.fillStyle = pal.ink
        ctx.beginPath()
        ctx.moveTo(tipL * 1.15, 0)
        ctx.lineTo(-tipL * 0.45, -tipW * 1.3)
        ctx.lineTo(-tipL * 0.2, 0)
        ctx.lineTo(-tipL * 0.45, tipW * 1.3)
        ctx.closePath()
        ctx.fill()
        ctx.globalCompositeOperation = 'lighter'
        ctx.fillStyle = pal.core
        ctx.beginPath()
        ctx.moveTo(tipL, 0)
        ctx.lineTo(-tipL * 0.32, -tipW * 0.82)
        ctx.lineTo(-tipL * 0.12, 0)
        ctx.lineTo(-tipL * 0.32, tipW * 0.82)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }

      // 擊退衝擊弧與破甲十字爆裂
      if (t >= 0.30 && t <= 0.88) {
        const ip = h.clamp((t - 0.30) / 0.58, 0, 1)
        const ia = safeAlpha(1 - ip)
        const arcR1 = unitR * (0.45 + 1.35 * h.easeOutCubic(ip))
        const arcR2 = unitR * (0.28 + 0.95 * h.easeOutCubic(ip))
        drawTripleArc(ctx, tgt.x, tgt.y, safeR(arcR1), ang - 0.92, ang + 0.92, 8.5 * s * ia + 1.5, pal, ia, 1)
        drawTripleArc(ctx, tgt.x, tgt.y, safeR(arcR2), ang - 0.72, ang + 0.72, 5.5 * s * ia + 1, { ink: pal.ink, primary: pal.accent, core: pal.core }, ia * 0.9, 1)

        // 擊退方向折線箭
        for (let k = 0; k < 2; k++) {
          const shift = unitR * (0.42 + k * 0.42 + ip * 0.75)
          drawChevron(ctx, tgt.x + Math.cos(ang) * shift, tgt.y + Math.sin(ang) * shift, ang, 14 * s, 3.8 * s, pal, ia * (1 - k * 0.25))
        }

        // 緋金破甲十字星芒
        const crossLen = unitR * (0.45 + 0.7 * h.easeOutCubic(Math.min(1, ip * 1.8)))
        const shatterCols = { ink: pal.ink, primary: pal.accent, core: pal.core }
        for (const cAng of [Math.PI / 4, -Math.PI / 4]) {
          drawBeamLine(
            ctx,
            tgt.x - Math.cos(cAng) * crossLen,
            tgt.y - Math.sin(cAng) * crossLen,
            tgt.x + Math.cos(cAng) * crossLen,
            tgt.y + Math.sin(cAng) * crossLen,
            5.2 * s * ia + 1.2,
            shatterCols,
            ia,
          )
        }
        drawStarFlare(ctx, tgt.x, tgt.y, unitR * 0.95 * (0.4 + 0.6 * (1 - ip)), unitR * 0.16, 4, ang + Math.PI / 4, pal, ia)
      }
    }

    if (!flags.pierce && t >= 0.30) {
      flags.pierce = true
      h.triggerShakeOnce(0.30, 0.95)
      for (const tgt of targets) {
        const ang = Math.atan2(tgt.y - fromY, tgt.x - fromX)
        h.burstParticles(tgt.x, tgt.y, 18, t, {
          speedMin: 80 * s,
          speedMax: 240 * s,
          sizeMin: 3 * s,
          sizeMax: 6 * s,
          colors: [pal.primary, pal.accent, pal.core],
          lifeMin: 0.25,
          lifeMax: 0.55,
          shape: 'spark',
          dirAngle: ang,
          spread: 0.95,
          drag: 0.91,
        })
        h.burstParticles(tgt.x, tgt.y, 10, t, {
          speedMin: 55 * s,
          speedMax: 165 * s,
          sizeMin: 3 * s,
          sizeMax: 5.5 * s,
          colors: [pal.ink, pal.secondary, pal.primary],
          lifeMin: 0.3,
          lifeMax: 0.6,
          shape: 'square',
          gravity: 110 * s,
          dirAngle: ang,
          spread: 1.4,
        })
      }
    }
    return
  }

  // ── Variant A (default): 統帥指令 (command) ──
  const openP = h.easeOutCubic(h.clamp(t / 0.22, 0, 1))
  const fade = 1 - h.clamp((t - 0.72) / 0.28, 0, 1)
  const mainA = safeAlpha(openP * fade)

  // 1. 施法者腳下金琥珀戰術羅盤環
  drawRunicRing(ctx, fromX, fromY, safeR(unitR * (0.95 + 0.35 * openP)), t * 2.2, 8, pal, mainA, 0.62, 2.6 * s)
  drawRunicRing(ctx, fromX, fromY, safeR(unitR * 0.62 * openP), -t * 3.1, 4, { ink: pal.ink, primary: pal.accent, core: pal.core }, mainA * 0.85, 0.62, 1.8 * s)

  // 2. 連結施法者 → 盟友的方向折線光束 + 目標羅盤與激勵星芒
  const beamP = h.easeOutCubic(h.clamp((t - 0.08) / 0.24, 0, 1))
  const beamA = safeAlpha(beamP * (1 - h.clamp((t - 0.64) / 0.28, 0, 1)))

  for (let i = 0; i < targets.length; i++) {
    const tgt = targets[i]!
    const dist = Math.hypot(tgt.x - fromX, tgt.y - fromY)
    if (dist > 6 && beamA > 0.01) {
      const ex = fromX + (tgt.x - fromX) * beamP
      const ey = fromY + (tgt.y - fromY) * beamP
      drawBeamLine(ctx, fromX, fromY, ex, ey, 5.2 * s, pal, beamA)

      const ang = Math.atan2(tgt.y - fromY, tgt.x - fromX)
      for (let c = 0; c < 3; c++) {
        const frac = (t * 2.4 + c * 0.33) % 1
        if (frac <= beamP && frac >= 0.08) {
          drawChevron(ctx, fromX + (tgt.x - fromX) * frac, fromY + (tgt.y - fromY) * frac, ang, 11 * s, 3.2 * s, pal, beamA)
        }
      }
    }

    if (t >= 0.16) {
      const tp = h.easeOutCubic(h.clamp((t - 0.16) / 0.22, 0, 1))
      const ta = safeAlpha(tp * fade)
      drawRunicRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.85 + 0.32 * tp)), -t * 2.4 + i * 0.6, 6, pal, ta, 0.62, 2.4 * s)
      h.drawGlowOrb(ctx, tgt.x, tgt.y - unitR * 0.15, safeR(unitR * 0.9 * tp), pal.core, pal.primary, 'rgba(0,0,0,0)', ta * 0.45)

      // 旋轉士氣星芒與上升激勵箭頭
      const starScale = 0.6 + 0.4 * Math.sin(t * 10 + i)
      drawStarFlare(ctx, tgt.x, tgt.y - unitR * 0.25, unitR * 0.62 * starScale * tp, unitR * 0.14 * tp, 8, t * 2.8 + i, pal, ta)
      const rise = (t - 0.16) * unitR * 1.1
      drawChevron(ctx, tgt.x, tgt.y - unitR * 0.45 - rise * 0.55, -Math.PI / 2, 13 * s, 3.4 * s, pal, ta * 0.9)
    }
  }

  if (!flags.cast && t >= 0.06) {
    flags.cast = true
    h.burstParticles(fromX, fromY, 12, t, {
      speedMin: 30 * s,
      speedMax: 100 * s,
      sizeMin: 2.5 * s,
      sizeMax: 5 * s,
      colors: [pal.primary, pal.core],
      lifeMin: 0.3,
      lifeMax: 0.55,
      shape: 'diamond',
      gravity: -24 * s,
    })
  }
  if (!flags.rally && t >= 0.24) {
    flags.rally = true
    h.triggerShakeOnce(0.24, 0.5)
    for (const tgt of targets) {
      h.burstParticles(tgt.x, tgt.y, 18, t, {
        speedMin: 45 * s,
        speedMax: 145 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.8 * s,
        colors: [pal.core, pal.primary, pal.accent],
        lifeMin: 0.35,
        lifeMax: 0.68,
        shape: 'spark',
        dirAngle: -Math.PI / 2,
        spread: 1.5,
        gravity: -32 * s,
        drag: 0.94,
      })
    }
  }
}

// ============================================================================
//  3. Preset 2: champion_crimson_cleave（戰士冠軍勇士＆野蠻人狂戰士）
// ============================================================================

function renderChampionCrimsonCleave(rc: SubclassVfxRenderCtx): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, h } = rc
  const pal = getPalette(spec)
  const targets = getSafeTargets(rc)
  const flags = getFlags(sp)
  const variant = spec.variant || 'mighty_cleave'

  // ── Variant F: 血海屠戮 (rampage, grand) ──
  if (variant === 'rampage') {
    const spinIn = h.easeOutCubic(h.clamp(t / 0.18, 0, 1))
    const fade = 1 - h.clamp((t - 0.74) / 0.26, 0, 1)
    const a = safeAlpha(spinIn * fade)

    // 1. 徑向裂地紋
    if (t >= 0.16) {
      const fp = h.easeOutCubic(h.clamp((t - 0.16) / 0.22, 0, 1))
      drawGroundFissures(ctx, fromX, fromY, safeR(unitR * 2.55 * fp), 10, sp.seed, pal, safeAlpha(fade * 0.95), 0.6)
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i]!
        if (Math.hypot(tgt.x - fromX, tgt.y - fromY) > unitR * 0.9) {
          drawGroundFissures(ctx, tgt.x, tgt.y, safeR(unitR * 1.45 * fp), 7, sp.seed + i * 19, pal, safeAlpha(fade * 0.85), 0.6)
        }
      }
    }

    // 2. 360° 雙層血焰黑曜石旋風斬環
    const rot1 = t * 14.5
    const rot2 = -t * 11.2
    const rOuter = unitR * (1.75 + 0.72 * spinIn)
    const rInner = unitR * (1.1 + 0.45 * spinIn)
    drawTripleArc(ctx, fromX, fromY, safeR(rOuter), rot1, rot1 + Math.PI * 1.72, 16 * s * a + 2, pal, a, 0.58)
    drawTripleArc(ctx, fromX, fromY, safeR(rOuter * 0.9), rot1 + Math.PI, rot1 + Math.PI * 2.55, 11 * s * a + 1.5, { ink: pal.ink, primary: pal.secondary, core: pal.core }, a * 0.9, 0.58)
    drawTripleArc(ctx, fromX, fromY, safeR(rInner), rot2, rot2 + Math.PI * 1.65, 12 * s * a + 1.5, { ink: pal.ink, primary: pal.accent, core: pal.core }, a * 0.92, 0.58)

    // 衝擊震盪波
    if (t >= 0.20) {
      const wp = h.clamp((t - 0.20) / 0.52, 0, 1)
      drawContrastShockRing(ctx, fromX, fromY, safeR(unitR * (0.8 + 2.5 * h.easeOutCubic(wp))), 7 * s * (1 - wp) + 1.5, pal, 1 - wp, 0.58)
    }

    // 3. 狂暴赤紅閃電弧
    if (t >= 0.14 && t <= 0.84) {
      const bucket = Math.floor(t * 22)
      const la = safeAlpha(Math.sin(h.clamp((t - 0.14) / 0.7, 0, 1) * Math.PI))
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 + t * 4.2
        const sx = fromX + Math.cos(ang) * rInner * 0.6
        const sy = fromY + Math.sin(ang) * rInner * 0.38
        const ex = fromX + Math.cos(ang + 0.35) * rOuter * 1.25
        const ey = fromY + Math.sin(ang + 0.35) * rOuter * 0.75
        drawLightningArc(ctx, sx, sy, ex, ey, sp.seed + bucket * 31 + i * 17, 6, 16 * s, 3.6 * s, pal, la * 0.95)
      }
      // 命中遠處目標的斬擊星芒
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i]!
        drawStarFlare(ctx, tgt.x, tgt.y, unitR * 0.72 * la, unitR * 0.14 * la, 4, t * 7 + i, pal, la)
      }
    }

    if (!flags.spin1 && t >= 0.14) {
      flags.spin1 = true
      h.burstParticles(fromX, fromY, 24, t, {
        speedMin: 90 * s,
        speedMax: 250 * s,
        sizeMin: 3 * s,
        sizeMax: 6.5 * s,
        colors: [pal.primary, pal.secondary, pal.core, pal.ink],
        lifeMin: 0.28,
        lifeMax: 0.62,
        shape: 'spark',
        drag: 0.92,
      })
    }
    if (!flags.spin2 && t >= 0.26) {
      flags.spin2 = true
      h.triggerShakeOnce(0.26, 1.35)
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 18, t, {
          speedMin: 75 * s,
          speedMax: 230 * s,
          sizeMin: 3 * s,
          sizeMax: 6 * s,
          colors: [pal.core, pal.primary, pal.accent],
          lifeMin: 0.28,
          lifeMax: 0.58,
          shape: 'diamond',
          drag: 0.91,
        })
      }
    }
    if (!flags.finisher && t >= 0.54) {
      flags.finisher = true
      h.burstParticles(fromX, fromY, 22, t, {
        speedMin: 80 * s,
        speedMax: 240 * s,
        sizeMin: 3.5 * s,
        sizeMax: 7 * s,
        colors: [pal.primary, pal.core, pal.ink],
        lifeMin: 0.25,
        lifeMax: 0.5,
        shape: 'square',
        gravity: 90 * s,
      })
    }
    return
  }

  // ── Variant E: 鮮血狂嚎 (blood_roar) ──
  if (variant === 'blood_roar') {
    const riseP = h.easeOutCubic(h.clamp(t / 0.2, 0, 1))
    const fade = 1 - h.clamp((t - 0.72) / 0.28, 0, 1)
    const a = safeAlpha(riseP * fade)

    // 1. 沖天猩紅狂怒光柱
    const pulse = 1 + 0.16 * Math.sin(t * 32)
    drawVerticalPillar(ctx, fromX, fromY + unitR * 0.2, unitR * 1.15 * pulse, unitR * 4.4 * riseP, pal, a)

    // 光柱內上升血焰氣線
    if (a > 0.05) {
      for (let i = 0; i < 5; i++) {
        const offX = ((i - 2) / 2.2) * unitR * 0.42
        const yBase = fromY - ((t * 3.8 + i * 0.21) % 1) * unitR * 3.4
        drawBeamLine(ctx, fromX + offX, yBase + unitR * 0.65, fromX + offX, yBase, 3.2 * s, pal, a * 0.85)
      }
    }

    // 2. 12 枚鋸齒獸牙輻射氣焰尖刺
    if (a > 0.02) {
      ctx.save()
      ctx.translate(fromX, fromY)
      ctx.scale(1, 0.64)
      const spikes = 12
      const baseR = unitR * 0.58
      const tipR = unitR * (1.58 + 0.24 * Math.sin(t * 28))
      const traceSpikes = (scale: number) => {
        ctx.beginPath()
        for (let i = 0; i < spikes * 2; i++) {
          const isTip = i % 2 === 0
          const r = (isTip ? tipR : baseR) * scale
          const ang = (i * Math.PI) / spikes + t * 0.8
          const px = Math.cos(ang) * r
          const py = Math.sin(ang) * r
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.closePath()
      }

      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = a * 0.85
      ctx.fillStyle = pal.ink
      traceSpikes(1.08)
      ctx.fill()

      ctx.globalAlpha = a * 0.92
      ctx.fillStyle = pal.primary
      traceSpikes(0.96)
      ctx.fill()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = a * 0.82
      ctx.fillStyle = pal.core
      traceSpikes(0.58)
      ctx.fill()
      ctx.restore()
    }

    // 3. 三道脈衝擴張音波震盪環
    const waves = [0.08, 0.26, 0.44]
    for (let i = 0; i < waves.length; i++) {
      const t0 = waves[i]!
      if (t >= t0 && t <= t0 + 0.46) {
        const wp = h.clamp((t - t0) / 0.46, 0, 1)
        const wa = safeAlpha(1 - wp)
        drawContrastShockRing(ctx, fromX, fromY, safeR(unitR * (0.45 + 2.85 * h.easeOutCubic(wp))), 7.5 * s * wa + 1.4, pal, wa, 0.6)
      }
    }

    const bursts = [
      { key: 'roar1', at: 0.10, shake: true },
      { key: 'roar2', at: 0.30, shake: false },
      { key: 'roar3', at: 0.48, shake: false },
    ]
    for (const b of bursts) {
      if (!flags[b.key] && t >= b.at) {
        flags[b.key] = true
        if (b.shake) h.triggerShakeOnce(b.at, 1.05)
        h.burstParticles(fromX, fromY, 18, t, {
          speedMin: 70 * s,
          speedMax: 210 * s,
          sizeMin: 3 * s,
          sizeMax: 6 * s,
          colors: [pal.primary, pal.secondary, pal.core],
          lifeMin: 0.28,
          lifeMax: 0.6,
          shape: 'spark',
          gravity: -45 * s,
          drag: 0.93,
        })
      }
    }
    return
  }

  // ── Variant D: 狂亂裂斬 (frenzied_chop) ──
  if (variant === 'frenzied_chop') {
    for (let idx = 0; idx < targets.length; idx++) {
      const tgt = targets[idx]!

      // 雙斧 X 字重劈弧
      const chops = [
        { t0: 0.06, t1: 0.60, start: -Math.PI * 0.85, end: Math.PI * 0.22, col: pal },
        { t0: 0.18, t1: 0.72, start: Math.PI * 0.85, end: -Math.PI * 0.22, col: { ink: pal.ink, primary: pal.secondary, core: pal.core } },
      ]
      for (const ch of chops) {
        if (t >= ch.t0 && t <= ch.t1) {
          const p = h.clamp((t - ch.t0) / (ch.t1 - ch.t0), 0, 1)
          const prog = h.easeOutCubic(Math.min(1, p * 2.1))
          const a = safeAlpha(1 - h.clamp((p - 0.45) / 0.55, 0, 1))
          const curEnd = ch.start + (ch.end - ch.start) * prog
          const minA = Math.min(ch.start, curEnd)
          const maxA = Math.max(ch.start, curEnd)
          drawTripleArc(ctx, tgt.x, tgt.y, safeR(unitR * (1.18 + 0.22 * prog)), minA, maxA, 15 * s * a + 2, ch.col, a, 0.84)
        }
      }

      // 3 道鋸齒狂野撕裂爪痕
      if (t >= 0.22 && t <= 0.86) {
        const rp = h.clamp((t - 0.22) / 0.64, 0, 1)
        const ra = safeAlpha(1 - h.clamp((rp - 0.42) / 0.58, 0, 1))
        const slashLen = unitR * 1.55 * h.easeOutCubic(Math.min(1, rp * 2.6))
        for (let k = -1; k <= 1; k++) {
          const ox = k * unitR * 0.28
          const oy = -k * unitR * 0.22
          drawLightningArc(
            ctx,
            tgt.x + ox - slashLen * 0.55,
            tgt.y + oy - slashLen * 0.52,
            tgt.x + ox + slashLen * 0.55,
            tgt.y + oy + slashLen * 0.52,
            sp.seed + idx * 13 + k * 7,
            5,
            8 * s,
            5.2 * s * ra + 1.2,
            pal,
            ra,
          )
        }
        drawGroundFissures(ctx, tgt.x, tgt.y, safeR(unitR * 1.35 * h.easeOutCubic(Math.min(1, rp * 2))), 6, sp.seed + idx * 11, pal, ra * 0.85, 0.6)
        drawStarFlare(ctx, tgt.x, tgt.y, unitR * 0.95 * ra, unitR * 0.18 * ra, 6, t * 5, pal, ra)
      }
    }

    if (!flags.chop1 && t >= 0.16) {
      flags.chop1 = true
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 14, t, {
          speedMin: 60 * s,
          speedMax: 195 * s,
          sizeMin: 3 * s,
          sizeMax: 6 * s,
          colors: [pal.primary, pal.core, pal.secondary],
          lifeMin: 0.22,
          lifeMax: 0.48,
          shape: 'spark',
        })
      }
    }
    if (!flags.chop2 && t >= 0.28) {
      flags.chop2 = true
      h.triggerShakeOnce(0.28, 1.15)
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 22, t, {
          speedMin: 80 * s,
          speedMax: 240 * s,
          sizeMin: 3 * s,
          sizeMax: 6.8 * s,
          colors: [pal.primary, pal.accent, pal.core, pal.ink],
          lifeMin: 0.28,
          lifeMax: 0.6,
          shape: 'diamond',
          gravity: 85 * s,
          drag: 0.92,
        })
      }
    }
    return
  }

  // ── Variant C: 冠軍連斬 (flurry) ──
  if (variant === 'flurry') {
    const stages = [
      { t0: 0.05, dur: 0.26, rot: -0.72, tiltY: 0.42, rMult: 1.18, w: 11, final: false },
      { t0: 0.18, dur: 0.26, rot: 0.72, tiltY: 0.42, rMult: 1.22, w: 11, final: false },
      { t0: 0.31, dur: 0.26, rot: 0.0, tiltY: 0.34, rMult: 1.32, w: 12, final: false },
      { t0: 0.44, dur: 0.26, rot: 2.38, tiltY: 0.44, rMult: 1.26, w: 12.5, final: false },
      { t0: 0.56, dur: 0.34, rot: -Math.PI / 2, tiltY: 0.52, rMult: 1.55, w: 17, final: true },
    ]

    for (let i = 0; i < stages.length; i++) {
      const st = stages[i]!
      if (t >= st.t0 && t <= st.t0 + st.dur) {
        const p = h.clamp((t - st.t0) / st.dur, 0, 1)
        const prog = h.easeOutCubic(Math.min(1, p * 2.4))
        const a = safeAlpha(1 - h.clamp((p - 0.38) / 0.62, 0, 1))
        const col = st.final ? pal : i % 2 === 0 ? pal : { ink: pal.ink, primary: pal.secondary, core: pal.core }

        for (const tgt of targets) {
          ctx.save()
          ctx.translate(tgt.x, tgt.y)
          ctx.rotate(st.rot)
          const r = safeR(unitR * st.rMult)
          const startA = -Math.PI * 0.72
          const endA = startA + Math.PI * 1.44 * prog
          drawTripleArc(ctx, 0, 0, r, startA, endA, st.w * s * a + 1.5, col, a, st.tiltY)
          // 銳利刀刃斬線
          drawBeamLine(ctx, -r * 0.92, 0, r * 0.92 * prog, 0, (st.final ? 6.5 : 4.2) * s * a + 1, col, a)
          ctx.restore()

          drawStarFlare(
            ctx,
            tgt.x,
            tgt.y,
            unitR * (st.final ? 1.15 : 0.72) * a,
            unitR * (st.final ? 0.2 : 0.12) * a,
            st.final ? 8 : 4,
            st.rot + p * 1.2,
            col,
            a,
          )
          if (st.final) {
            drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.4 + 1.85 * h.easeOutCubic(p))), 6 * s * a + 1.2, pal, a, 0.62)
          }
        }
      }

      const flagKey = `flurry_${i}`
      if (!flags[flagKey] && t >= st.t0 + 0.04) {
        flags[flagKey] = true
        if (st.final) {
          h.triggerShakeOnce(st.t0 + 0.04, 1.15)
        } else {
          h.emitShake(Math.max(1.5, spec.shakePx * 0.32))
        }
        for (const tgt of targets) {
          h.burstParticles(tgt.x, tgt.y, st.final ? 22 : 9, t, {
            speedMin: (st.final ? 85 : 55) * s,
            speedMax: (st.final ? 250 : 165) * s,
            sizeMin: 2.5 * s,
            sizeMax: (st.final ? 6.5 : 4.8) * s,
            colors: [pal.core, pal.primary, pal.accent],
            lifeMin: 0.2,
            lifeMax: st.final ? 0.56 : 0.36,
            shape: 'spark',
            dirAngle: st.rot,
            spread: st.final ? Math.PI * 2 : 1.1,
            drag: 0.91,
          })
        }
      }
    }
    return
  }

  // ── Variant B: 無畏衝陣 (heroic_charge) ──
  if (variant === 'heroic_charge') {
    const tgt = targets[0]!
    const dx = tgt.x - fromX
    const dy = tgt.y - fromY
    const ang = Math.hypot(dx, dy) > 2 ? Math.atan2(dy, dx) : 0
    const nx = -Math.sin(ang)
    const ny = Math.cos(ang)

    const dashP = h.easeOutCubic(h.clamp(t / 0.36, 0, 1))
    const headX = fromX + dx * dashP
    const headY = fromY + dy * dashP
    const trailA = safeAlpha(1 - h.clamp((t - 0.38) / 0.42, 0, 1))

    // 1. 彗星裝甲衝鋒光軌與雙側破風氣刃
    if (trailA > 0.01) {
      drawBeamLine(ctx, fromX, fromY, headX, headY, 13.5 * s * (0.4 + 0.6 * trailA), pal, trailA)
      // 雙側破風流線
      for (const side of [-1, 1] as const) {
        const wOff = side * unitR * 0.42
        const tailFrac = Math.max(0, dashP - 0.52)
        const tx0 = fromX + dx * tailFrac + nx * wOff * 1.15
        const ty0 = fromY + dy * tailFrac + ny * wOff * 1.15
        const tx1 = headX - Math.cos(ang) * unitR * 0.2 + nx * wOff * 0.35
        const ty1 = headY - Math.sin(ang) * unitR * 0.2 + ny * wOff * 0.35
        drawBeamLine(ctx, tx0, ty0, tx1, ty1, 5.2 * s * trailA, { ink: pal.ink, primary: pal.accent, core: pal.core }, trailA * 0.92)
      }
      // 彗星箭頭破風馬赫錐
      if (t <= 0.46) {
        const noseA = safeAlpha(1 - h.clamp((t - 0.34) / 0.12, 0, 1))
        drawChevron(ctx, headX, headY, ang, unitR * 0.82, 5.5 * s, pal, noseA)
        drawChevron(ctx, headX - Math.cos(ang) * unitR * 0.35, headY - Math.sin(ang) * unitR * 0.35, ang, unitR * 0.62, 3.6 * s, { ink: pal.ink, primary: pal.accent, core: pal.core }, noseA * 0.85)
        h.drawGlowOrb(ctx, headX, headY, safeR(unitR * 0.85), pal.core, pal.primary, 'rgba(0,0,0,0)', noseA * 0.72)
      }
    }

    // 2. 命中壁壘衝擊波環與金色盾星閃光
    if (t >= 0.32 && t <= 0.94) {
      const ip = h.clamp((t - 0.32) / 0.62, 0, 1)
      const ia = safeAlpha(1 - ip)
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.45 + 2.15 * h.easeOutCubic(ip))), 8 * s * ia + 1.5, pal, ia, 0.64)
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.25 + 1.35 * h.easeOutCubic(ip))), 5 * s * ia + 1, { ink: pal.ink, primary: pal.accent, core: pal.core }, ia * 0.85, 0.64)
      drawHexShieldDome(ctx, tgt.x, tgt.y, safeR(unitR * (0.75 + 0.4 * h.easeOutCubic(ip))), ang + ip * 0.6, pal, ia * 0.78)
      drawStarFlare(ctx, tgt.x, tgt.y, unitR * 1.15 * (0.45 + 0.55 * ia), unitR * 0.2 * ia, 8, ang + ip * 1.5, pal, ia)
    }

    if (!flags.launch && t >= 0.04) {
      flags.launch = true
      h.burstParticles(fromX, fromY, 12, t, {
        speedMin: 40 * s,
        speedMax: 130 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5 * s,
        colors: [pal.primary, pal.core],
        lifeMin: 0.2,
        lifeMax: 0.4,
        shape: 'spark',
        dirAngle: ang + Math.PI,
        spread: 0.9,
      })
    }
    if (!flags.impact && t >= 0.34) {
      flags.impact = true
      h.triggerShakeOnce(0.34, 1.1)
      h.burstParticles(tgt.x, tgt.y, 24, t, {
        speedMin: 80 * s,
        speedMax: 240 * s,
        sizeMin: 3 * s,
        sizeMax: 6.5 * s,
        colors: [pal.core, pal.primary, pal.accent, pal.secondary],
        lifeMin: 0.28,
        lifeMax: 0.6,
        shape: 'spark',
        drag: 0.91,
      })
    }
    return
  }

  // ── Variant A (default): 霸王猛劈 (mighty_cleave) ──
  for (let idx = 0; idx < targets.length; idx++) {
    const tgt = targets[idx]!
    const ang = Math.hypot(tgt.x - fromX, tgt.y - fromY) > 6 ? Math.atan2(tgt.y - fromY, tgt.x - fromX) : 0

    // 1. 高舉重刃當頭下劈巨弧
    if (t >= 0.08 && t <= 0.64) {
      const p = h.clamp((t - 0.08) / 0.56, 0, 1)
      const swing = h.easeOutCubic(Math.min(1, p * 2.2))
      const a = safeAlpha(1 - h.clamp((p - 0.44) / 0.56, 0, 1))
      ctx.save()
      ctx.translate(tgt.x, tgt.y - unitR * 0.25)
      ctx.rotate(ang * 0.25)
      const startA = -Math.PI * 0.92
      const endA = startA + Math.PI * 1.42 * swing
      drawTripleArc(ctx, 0, 0, safeR(unitR * 1.55), startA, endA, 18 * s * a + 2, pal, a, 0.92)
      drawTripleArc(ctx, 0, 0, safeR(unitR * 1.18), startA + 0.12, endA, 9 * s * a + 1.2, { ink: pal.ink, primary: pal.secondary, core: pal.core }, a * 0.85, 0.92)
      ctx.restore()
    }

    // 2. 垂直裂地溝壑、熾紅刀痕與血金爆閃
    if (t >= 0.26 && t <= 0.94) {
      const ip = h.clamp((t - 0.26) / 0.68, 0, 1)
      const ia = safeAlpha(1 - h.clamp((ip - 0.32) / 0.68, 0, 1))
      const cleftLen = unitR * 1.55 * h.easeOutCubic(Math.min(1, ip * 2.6))

      drawGroundFissures(ctx, tgt.x, tgt.y, safeR(unitR * 1.85 * h.easeOutCubic(Math.min(1, ip * 2.2))), 8, sp.seed + idx * 17, pal, ia, 0.6)
      // 熾熱裂口主刀線
      drawBeamLine(
        ctx,
        tgt.x - Math.cos(ang) * cleftLen * 0.38,
        tgt.y - Math.sin(ang) * cleftLen * 0.38 - unitR * 0.55 * (1 - ip),
        tgt.x + Math.cos(ang) * cleftLen,
        tgt.y + Math.sin(ang) * cleftLen,
        9.5 * s * ia + 1.5,
        pal,
        ia,
      )
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.4 + 1.75 * h.easeOutCubic(ip))), 7 * s * ia + 1.2, pal, ia, 0.6)
      drawStarFlare(ctx, tgt.x, tgt.y, unitR * 1.1 * ia, unitR * 0.2 * ia, 6, ang + ip * 1.1, pal, ia)
    }
  }

  if (!flags.impact && t >= 0.28) {
    flags.impact = true
    h.triggerShakeOnce(0.28, 1.15)
    for (const tgt of targets) {
      const ang = Math.atan2(tgt.y - fromY, tgt.x - fromX)
      h.burstParticles(tgt.x, tgt.y, 22, t, {
        speedMin: 80 * s,
        speedMax: 245 * s,
        sizeMin: 3 * s,
        sizeMax: 6.5 * s,
        colors: [pal.primary, pal.core, pal.accent, pal.secondary],
        lifeMin: 0.26,
        lifeMax: 0.58,
        shape: 'spark',
        dirAngle: ang,
        spread: 1.7,
        drag: 0.91,
      })
      h.burstParticles(tgt.x, tgt.y, 12, t, {
        speedMin: 55 * s,
        speedMax: 165 * s,
        sizeMin: 3.5 * s,
        sizeMax: 6.5 * s,
        colors: [pal.ink, pal.secondary, pal.primary],
        lifeMin: 0.32,
        lifeMax: 0.62,
        shape: 'square',
        gravity: 135 * s,
      })
    }
  }
}

// ============================================================================
//  4. Preset 3: primal_totem_spirit（野蠻人・圖騰武士）
// ============================================================================

function renderPrimalTotemSpirit(rc: SubclassVfxRenderCtx): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, h } = rc
  const pal = getPalette(spec)
  const targets = getSafeTargets(rc)
  const flags = getFlags(sp)
  const variant = spec.variant || 'bear_slam'

  // ── Variant C: 三靈降臨 (primal_avatar, grand) ──
  if (variant === 'primal_avatar') {
    const bearCol = { ink: '#06261b', primary: '#10b981', secondary: '#059669', core: '#d1fae5' }
    const wolfCol = { ink: '#08263b', primary: '#38bdf8', secondary: '#0284c7', core: '#e0f2fe' }
    const eagleCol = { ink: '#3b1d06', primary: '#f59e0b', secondary: '#d97706', core: '#fef3c7' }

    // 1. 三枚靈獸圖騰徽章螺旋收束（t = 0..0.44）
    if (t <= 0.48) {
      const p = h.clamp(t / 0.44, 0, 1)
      const spiralR = unitR * 2.35 * (1 - h.easeInQuad(p))
      const medA = safeAlpha(Math.min(1, t / 0.08) * (1 - h.clamp((t - 0.42) / 0.06, 0, 1)))
      const spirits = [
        { baseAng: -Math.PI / 2, col: bearCol, kind: 'bear' as const },
        { baseAng: -Math.PI / 2 + (Math.PI * 2) / 3, col: wolfCol, kind: 'wolf' as const },
        { baseAng: -Math.PI / 2 + (Math.PI * 4) / 3, col: eagleCol, kind: 'eagle' as const },
      ]

      for (const spItem of spirits) {
        const ang = spItem.baseAng + p * 7.8
        const mx = fromX + Math.cos(ang) * spiralR
        const my = fromY + Math.sin(ang) * spiralR * 0.68

        // 螺旋尾跡
        const prevAng = ang - 0.52
        const prevR = Math.min(unitR * 2.4, spiralR + unitR * 0.38)
        drawBeamLine(
          ctx,
          fromX + Math.cos(prevAng) * prevR,
          fromY + Math.sin(prevAng) * prevR * 0.68,
          mx,
          my,
          5.5 * s,
          spItem.col,
          medA * 0.78,
        )

        // 圖騰圓章底框
        const medR = safeR(unitR * 0.42)
        ctx.save()
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = medA * 0.92
        ctx.fillStyle = spItem.col.ink
        ctx.beginPath()
        ctx.arc(mx, my, safeR(medR * 1.15), 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = spItem.col.primary
        ctx.lineWidth = 2.6 * s
        ctx.beginPath()
        ctx.arc(mx, my, medR, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()

        if (spItem.kind === 'bear') {
          // 翡翠巨熊三爪徽
          for (let c = -1; c <= 1; c++) {
            drawBeamLine(
              ctx,
              mx + c * medR * 0.36 - medR * 0.16,
              my - medR * 0.45,
              mx + c * medR * 0.36 + medR * 0.16,
              my + medR * 0.45,
              2.6 * s,
              spItem.col,
              medA,
            )
          }
        } else if (spItem.kind === 'wolf') {
          // 霜青蒼狼新月徽
          drawCrescentMoon(ctx, mx, my, medR * 0.66, -0.35, spItem.col, medA)
        } else {
          // 琥珀巨鷹雙翼徽
          drawStylizedWings(ctx, mx, my, medR * 1.1, 0, Math.sin(t * 18) * 0.4, spItem.col, medA)
        }
      }
    }

    // 預初始化匯聚靈晶（若有）
    for (const m of sp.meteors) {
      if (t >= m.startT && t <= m.hitT) {
        const mp = h.easeInQuad(h.clamp((t - m.startT) / Math.max(0.05, m.hitT - m.startT), 0, 1))
        const px = m.sx + (m.tx - m.sx) * mp
        const py = m.sy + (m.ty - m.sy) * mp
        drawStarFlare(ctx, px, py, m.size * 2.1 * s, m.size * 0.45 * s, 4, t * 8, pal, 0.85 * (1 - mp * 0.3))
      }
    }

    // 2. 匯聚爆發：高聳菱形六邊護盾穹頂 + 三色原始符文環 + 鷹翼展開
    if (t >= 0.40) {
      const ep = h.clamp((t - 0.40) / 0.6, 0, 1)
      const open = h.easeOutCubic(Math.min(1, ep * 3.2))
      const fade = safeAlpha(1 - h.clamp((ep - 0.56) / 0.44, 0, 1))
      const a = safeAlpha(open * fade)

      // 三色同心原始符文環
      drawRunicRing(ctx, fromX, fromY, safeR(unitR * 2.15 * open), t * 1.8, 8, bearCol, a * 0.92, 0.6, 2.8 * s)
      drawRunicRing(ctx, fromX, fromY, safeR(unitR * 1.62 * open), -t * 2.5, 6, wolfCol, a * 0.92, 0.6, 2.5 * s)
      drawRunicRing(ctx, fromX, fromY, safeR(unitR * 1.12 * open), t * 3.2, 4, eagleCol, a * 0.95, 0.6, 2.2 * s)

      // 背後展開的琥珀蒼鷹靈翼
      drawStylizedWings(ctx, fromX, fromY - unitR * 0.35, unitR * 1.9 * open, 0, Math.sin(t * 9) * 0.25, eagleCol, a * 0.88)

      // 高聳菱形化六邊靈盾穹頂
      ctx.save()
      ctx.translate(fromX, fromY - unitR * 0.2)
      ctx.scale(0.92, 1.26)
      drawHexShieldDome(ctx, 0, 0, safeR(unitR * 1.28 * open), Math.PI / 6 + t * 0.55, pal, a)
      ctx.restore()

      // 爆發瞬間星芒與衝擊波
      if (ep < 0.45) {
        const bp = ep / 0.45
        const ba = safeAlpha(1 - bp)
        drawContrastShockRing(ctx, fromX, fromY, safeR(unitR * (0.4 + 2.7 * h.easeOutCubic(bp))), 8 * s * ba + 1.5, bearCol, ba, 0.6)
        drawStarFlare(ctx, fromX, fromY - unitR * 0.2, unitR * 1.65 * ba, unitR * 0.24 * ba, 8, t * 3, eagleCol, ba)
      }
    }

    if (!flags.orbit && t >= 0.06) {
      flags.orbit = true
      h.burstParticles(fromX, fromY, 15, t, {
        speedMin: 40 * s,
        speedMax: 120 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5 * s,
        colors: [bearCol.primary, wolfCol.primary, eagleCol.primary],
        lifeMin: 0.28,
        lifeMax: 0.48,
        shape: 'diamond',
      })
    }
    if (!flags.erupt && t >= 0.42) {
      flags.erupt = true
      h.triggerShakeOnce(0.42, 1.3)
      h.burstParticles(fromX, fromY, 32, t, {
        speedMin: 80 * s,
        speedMax: 245 * s,
        sizeMin: 3 * s,
        sizeMax: 6.8 * s,
        colors: [bearCol.primary, wolfCol.primary, eagleCol.primary, '#ffffff'],
        lifeMin: 0.32,
        lifeMax: 0.66,
        shape: 'spark',
        drag: 0.92,
      })
    }
    return
  }

  // ── Variant B: 蒼狼集獵號 (wolf_howl) ──
  if (variant === 'wolf_howl') {
    const wolfPal = {
      ink: pal.ink,
      primary: spec.primary || '#38bdf8',
      secondary: spec.secondary || '#0284c7',
      core: spec.core || '#e0f2fe',
    }
    const open = h.easeOutCubic(h.clamp(t / 0.2, 0, 1))
    const fade = 1 - h.clamp((t - 0.72) / 0.28, 0, 1)
    const a = safeAlpha(open * fade)

    // 1. 施法者上方霜青新月狼嗥徽記
    const moonX = fromX
    const moonY = fromY - unitR * (1.2 + 0.22 * open)
    h.drawGlowOrb(ctx, moonX, moonY, safeR(unitR * 0.95 * open), wolfPal.core, wolfPal.primary, 'rgba(0,0,0,0)', a * 0.55)
    drawCrescentMoon(ctx, moonX, moonY, safeR(unitR * 0.62 * open), -0.35 + Math.sin(t * 5) * 0.08, wolfPal, a)
    drawStarFlare(ctx, moonX - unitR * 0.24, moonY - unitR * 0.14, unitR * 0.34 * a, unitR * 0.07 * a, 4, t * 2.4, wolfPal, a * 0.9)

    // 2. 三道諧波狼嚎擴張光環
    const howlStarts = [0.10, 0.26, 0.42]
    for (const t0 of howlStarts) {
      if (t >= t0 && t <= t0 + 0.48) {
        const wp = h.clamp((t - t0) / 0.48, 0, 1)
        const wa = safeAlpha(1 - wp)
        drawContrastShockRing(ctx, fromX, fromY, safeR(unitR * (0.45 + 2.6 * h.easeOutCubic(wp))), 6 * s * wa + 1.2, wolfPal, wa, 0.62)
      }
    }

    // 3. 靈狼群獵羈絆光束連結施法者 → 每個盟友目標
    if (t >= 0.14 && t <= 0.88) {
      const lp = h.easeOutCubic(h.clamp((t - 0.14) / 0.24, 0, 1))
      const tetherA = safeAlpha(lp * (1 - h.clamp((t - 0.66) / 0.22, 0, 1)))
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i]!
        const dx = tgt.x - fromX
        const dy = tgt.y - fromY
        const dist = Math.hypot(dx, dy)
        if (dist > 6) {
          const mx = fromX + dx * 0.5
          const my = fromY + dy * 0.5 - Math.min(unitR * 0.85, dist * 0.22)
          // 兩段弧形靈絆光線
          const p1 = Math.min(1, lp * 2)
          const p2 = h.clamp((lp - 0.5) * 2, 0, 1)
          drawBeamLine(ctx, fromX, fromY, fromX + (mx - fromX) * p1, fromY + (my - fromY) * p1, 4.8 * s, wolfPal, tetherA)
          if (p2 > 0) {
            drawBeamLine(ctx, mx, my, mx + (tgt.x - mx) * p2, my + (tgt.y - my) * p2, 4.8 * s, wolfPal, tetherA)
          }
          // 沿羈絆奔馳的狼靈光點
          const u = (t * 2.5 + i * 0.3) % 1
          if (u < lp) {
            const inv = 1 - u
            const wx = inv * inv * fromX + 2 * inv * u * mx + u * u * tgt.x
            const wy = inv * inv * fromY + 2 * inv * u * my + u * u * tgt.y
            drawStarFlare(ctx, wx, wy, 12 * s, 3 * s, 4, t * 6, wolfPal, tetherA)
          }
        }
        // 盟友腳下霜青圖騰環
        drawRunicRing(ctx, tgt.x, tgt.y, safeR(unitR * 0.92 * lp), -t * 2.6 + i, 6, wolfPal, tetherA, 0.62, 2.2 * s)
        drawStarFlare(ctx, tgt.x, tgt.y - unitR * 0.15, unitR * 0.52 * tetherA, unitR * 0.1 * tetherA, 4, t * 3, wolfPal, tetherA * 0.9)
      }
    }

    if (!flags.howl && t >= 0.12) {
      flags.howl = true
      h.triggerShakeOnce(0.16, 0.65)
      h.burstParticles(fromX, fromY - unitR * 0.5, 16, t, {
        speedMin: 45 * s,
        speedMax: 145 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [wolfPal.primary, wolfPal.core, pal.accent],
        lifeMin: 0.32,
        lifeMax: 0.62,
        shape: 'spark',
        gravity: -28 * s,
      })
    }
    if (!flags.pack && t >= 0.30) {
      flags.pack = true
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 14, t, {
          speedMin: 40 * s,
          speedMax: 135 * s,
          sizeMin: 2.5 * s,
          sizeMax: 5 * s,
          colors: [wolfPal.core, wolfPal.primary, wolfPal.secondary],
          lifeMin: 0.3,
          lifeMax: 0.58,
          shape: 'diamond',
          gravity: -22 * s,
        })
      }
    }
    return
  }

  // ── Variant A (default): 巨熊震踏 (bear_slam) ──
  for (let idx = 0; idx < targets.length; idx++) {
    const tgt = targets[idx]!

    // 1. 翡翠琥珀巨熊靈爪凌空猛拍（4 道弧形利爪斬痕）
    if (t >= 0.04 && t <= 0.58) {
      const cp = h.clamp((t - 0.04) / 0.54, 0, 1)
      const prog = h.easeOutCubic(Math.min(1, cp * 2.4))
      const ca = safeAlpha(1 - h.clamp((cp - 0.42) / 0.58, 0, 1))
      const clawOffsets = [-0.52, -0.18, 0.18, 0.52]

      for (let c = 0; c < clawOffsets.length; c++) {
        const off = clawOffsets[c]! * unitR
        const sx = tgt.x + off - unitR * 0.55
        const sy = tgt.y - unitR * 1.45 + Math.abs(off) * 0.25
        const ex = tgt.x + off + unitR * 0.42
        const ey = tgt.y + unitR * 0.65 - Math.abs(off) * 0.18
        const cxEnd = sx + (ex - sx) * prog
        const cyEnd = sy + (ey - sy) * prog
        const clawCol = c % 2 === 0 ? pal : { ink: pal.ink, primary: pal.accent, core: pal.core }
        drawBeamLine(ctx, sx, sy, cxEnd, cyEnd, (9.5 - Math.abs(c - 1.5) * 1.4) * s * ca + 1.5, clawCol, ca)
      }
    }

    // 2. 震地巨型放射裂紋與重型雙層地震衝擊波
    if (t >= 0.24 && t <= 0.96) {
      const spP = h.clamp((t - 0.24) / 0.72, 0, 1)
      const grow = h.easeOutCubic(Math.min(1, spP * 2.4))
      const sa = safeAlpha(1 - h.clamp((spP - 0.35) / 0.65, 0, 1))
      drawGroundFissures(ctx, tgt.x, tgt.y, safeR(unitR * 2.4 * grow), 10, sp.seed + idx * 23, pal, sa, 0.6)
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.45 + 2.45 * h.easeOutCubic(spP))), 9 * s * (1 - spP) + 1.5, pal, 1 - spP, 0.6)
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.28 + 1.55 * h.easeOutCubic(spP))), 5.5 * s * (1 - spP) + 1, { ink: pal.ink, primary: pal.accent, core: pal.core }, (1 - spP) * 0.9, 0.6)
      drawStarFlare(ctx, tgt.x, tgt.y, unitR * 0.95 * sa, unitR * 0.2 * sa, 6, t * 2.2, pal, sa * 0.9)
    }
  }

  // 飛濺碎石塊（來自 sp.meteors）
  for (const m of sp.meteors) {
    if (t >= m.startT && t <= m.hitT) {
      const mp = h.clamp((t - m.startT) / Math.max(0.05, m.hitT - m.startT), 0, 1)
      const px = m.sx + (m.tx - m.sx) * mp
      const arcLift = Math.sin(mp * Math.PI) * unitR * 1.4
      const py = m.sy + (m.ty - m.sy) * mp - arcLift
      const ra = safeAlpha(1 - mp * 0.7)
      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(mp * 9)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = ra
      ctx.fillStyle = pal.ink
      const sz = m.size * s
      ctx.fillRect(-sz * 0.65, -sz * 0.65, sz * 1.3, sz * 1.3)
      ctx.fillStyle = pal.secondary
      ctx.fillRect(-sz * 0.45, -sz * 0.45, sz * 0.9, sz * 0.9)
      ctx.restore()
    }
  }

  if (!flags.slam && t >= 0.26) {
    flags.slam = true
    h.triggerShakeOnce(0.26, 1.25)
    for (const tgt of targets) {
      h.burstParticles(tgt.x, tgt.y, 18, t, {
        speedMin: 65 * s,
        speedMax: 210 * s,
        sizeMin: 4 * s,
        sizeMax: 8 * s,
        colors: [pal.ink, pal.secondary, pal.accent],
        lifeMin: 0.35,
        lifeMax: 0.68,
        shape: 'square',
        gravity: 165 * s,
        dirAngle: -Math.PI / 2,
        spread: 2.2,
      })
      h.burstParticles(tgt.x, tgt.y, 18, t, {
        speedMin: 75 * s,
        speedMax: 220 * s,
        sizeMin: 3 * s,
        sizeMax: 6 * s,
        colors: [pal.primary, pal.core, pal.accent],
        lifeMin: 0.26,
        lifeMax: 0.56,
        shape: 'spark',
        drag: 0.92,
      })
    }
  }
}

// ============================================================================
//  5. Preset 4: holy_bastion_nimbus（聖騎士・奉獻之誓）
// ============================================================================

function renderHolyBastionNimbus(rc: SubclassVfxRenderCtx): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, h } = rc
  const pal = getPalette(spec)
  const targets = getSafeTargets(rc)
  const flags = getFlags(sp)
  const variant = spec.variant || 'sacred_bastion'

  // ── Variant C: 聖潔日輪 (holy_nimbus, grand) ──
  if (variant === 'holy_nimbus') {
    const open = h.easeOutCubic(h.clamp(t / 0.22, 0, 1))
    const fade = 1 - h.clamp((t - 0.74) / 0.26, 0, 1)
    const a = safeAlpha(open * fade)

    // 1. 聖詠天降光柱群（5 道從天幕灑落的教堂聖光柱）
    const shafts = [-1.65, -0.82, 0, 0.82, 1.65]
    for (let i = 0; i < shafts.length; i++) {
      const sx = fromX + shafts[i]! * unitR
      const shimmer = 0.72 + 0.28 * Math.sin(t * 10 + i * 1.4)
      const w = (i === 2 ? 0.95 : 0.45) * unitR * open
      drawVerticalPillar(ctx, sx, fromY + unitR * 0.45, w, Math.max(unitR * 4.5, fromY + unitR * 0.45), pal, a * shimmer * (i === 2 ? 0.85 : 0.45))
    }

    // 2. 施法者身後旋轉 12 道日曜光輪
    const haloX = fromX
    const haloY = fromY - unitR * 0.35
    const haloR = unitR * 1.42 * open

    h.drawGlowOrb(ctx, haloX, haloY, safeR(haloR * 1.35), pal.core, pal.primary, 'rgba(0,0,0,0)', a * 0.55)
    drawRunicRing(ctx, haloX, haloY, safeR(haloR), t * 1.15, 12, pal, a, 1, 2.8 * s)
    drawRunicRing(ctx, haloX, haloY, safeR(haloR * 0.68), -t * 1.6, 6, { ink: pal.ink, primary: pal.accent, core: pal.core }, a * 0.9, 1, 2 * s)

    // 12 道長短交錯雕塑日光芒
    if (a > 0.02) {
      ctx.save()
      ctx.translate(haloX, haloY)
      ctx.rotate(t * 0.95)
      for (let i = 0; i < 12; i++) {
        const ang = (i * Math.PI * 2) / 12
        const isLong = i % 2 === 0
        const innerR = haloR * 0.82
        const tipR = haloR * (isLong ? 1.62 : 1.34)
        const halfW = (isLong ? 0.1 : 0.065) * haloR

        ctx.save()
        ctx.rotate(ang)
        const traceRay = (pad: number) => {
          ctx.beginPath()
          ctx.moveTo(innerR, -(halfW + pad))
          ctx.lineTo(tipR + pad * 2, 0)
          ctx.lineTo(innerR, halfW + pad)
          ctx.closePath()
        }
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = a * 0.82
        ctx.fillStyle = pal.ink
        traceRay(1.6 * s)
        ctx.fill()

        ctx.globalAlpha = a * 0.95
        ctx.fillStyle = isLong ? pal.primary : pal.accent
        traceRay(0)
        ctx.fill()

        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = a * 0.9
        ctx.fillStyle = pal.core
        ctx.beginPath()
        ctx.moveTo(innerR + 2 * s, -halfW * 0.42)
        ctx.lineTo(tipR * 0.92, 0)
        ctx.lineTo(innerR + 2 * s, halfW * 0.42)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }

    // 3. 腳下神聖光環與脈衝波
    drawRunicRing(ctx, fromX, fromY + unitR * 0.12, safeR(unitR * 1.85 * open), -t * 1.5, 8, pal, a * 0.92, 0.58, 2.5 * s)
    for (const t0 of [0.14, 0.42]) {
      if (t >= t0 && t <= t0 + 0.48) {
        const wp = h.clamp((t - t0) / 0.48, 0, 1)
        drawContrastShockRing(ctx, fromX, fromY + unitR * 0.1, safeR(unitR * (0.6 + 2.4 * h.easeOutCubic(wp))), 6 * s * (1 - wp) + 1.2, pal, 1 - wp, 0.58)
      }
    }

    // 天降聖光羽塵（sp.meteors）
    for (const m of sp.meteors) {
      if (t >= m.startT && t <= m.hitT) {
        const mp = h.clamp((t - m.startT) / Math.max(0.05, m.hitT - m.startT), 0, 1)
        const px = m.sx + (m.tx - m.sx) * mp + Math.sin(mp * 9) * 8 * s
        const py = m.sy + (m.ty - m.sy) * mp
        drawStarFlare(ctx, px, py, m.size * 2.2 * s, m.size * 0.4 * s, 4, mp * 5, pal, Math.sin(mp * Math.PI) * 0.9)
      }
    }

    if (!flags.nimbus && t >= 0.14) {
      flags.nimbus = true
      h.triggerShakeOnce(0.18, 0.85)
      h.burstParticles(fromX, fromY - unitR * 0.2, 24, t, {
        speedMin: 45 * s,
        speedMax: 165 * s,
        sizeMin: 2.5 * s,
        sizeMax: 6 * s,
        colors: [pal.core, pal.primary, pal.accent],
        lifeMin: 0.4,
        lifeMax: 0.75,
        shape: 'diamond',
        gravity: -28 * s,
        drag: 0.94,
      })
    }
    if (!flags.choir && t >= 0.44) {
      flags.choir = true
      h.burstParticles(fromX, fromY, 18, t, {
        speedMin: 50 * s,
        speedMax: 175 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [pal.core, pal.primary],
        lifeMin: 0.32,
        lifeMax: 0.62,
        shape: 'spark',
        gravity: -20 * s,
      })
    }
    return
  }

  // ── Variant B: 驅邪耀光 (turn_unholy) ──
  if (variant === 'turn_unholy') {
    const expP = h.easeOutCubic(h.clamp(t / 0.34, 0, 1))
    const fade = 1 - h.clamp((t - 0.68) / 0.32, 0, 1)
    const a = safeAlpha(expP * fade)

    // 1. 擴張教堂玫瑰花窗法陣（12 瓣）
    const roseR = unitR * (0.65 + 2.15 * expP)
    drawRunicRing(ctx, fromX, fromY, safeR(roseR), t * 1.1, 12, pal, a, 0.64, 2.8 * s)
    drawRunicRing(ctx, fromX, fromY, safeR(roseR * 0.64), -t * 1.7, 6, { ink: pal.ink, primary: pal.accent, core: pal.core }, a * 0.9, 0.64, 2.1 * s)
    drawContrastShockRing(ctx, fromX, fromY, safeR(roseR * 1.08), 7 * s * fade + 1.4, pal, a * 0.85, 0.64)

    // 2. 致盲 8 道輝光十字太陽射線
    if (a > 0.02) {
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4 + t * 0.35
        const rayLen = unitR * (i % 2 === 0 ? 2.6 : 1.75) * expP
        drawBeamLine(
          ctx,
          fromX,
          fromY,
          fromX + Math.cos(ang) * rayLen,
          fromY + Math.sin(ang) * rayLen * 0.72,
          (i % 2 === 0 ? 7.2 : 4.4) * s * a + 1.2,
          pal,
          a * 0.92,
        )
      }
      drawStarFlare(ctx, fromX, fromY, unitR * 1.25 * a, unitR * 0.22 * a, 8, t * 1.4, pal, a)
    }

    // 3. 淨化光束擊中每個敵方目標並爆開驅邪星芒
    if (t >= 0.20 && t <= 0.86) {
      const bp = h.clamp((t - 0.20) / 0.66, 0, 1)
      const reach = h.easeOutCubic(Math.min(1, bp * 3))
      const ba = safeAlpha(1 - h.clamp((bp - 0.42) / 0.58, 0, 1))
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i]!
        const dist = Math.hypot(tgt.x - fromX, tgt.y - fromY)
        if (dist > 6) {
          drawBeamLine(ctx, fromX, fromY, fromX + (tgt.x - fromX) * reach, fromY + (tgt.y - fromY) * reach, 6.4 * s * ba + 1.2, pal, ba)
        }
        // 天降淨化十字光
        drawBeamLine(ctx, tgt.x, tgt.y - unitR * 2.1 * reach, tgt.x, tgt.y + unitR * 0.25, 6 * s * ba + 1, pal, ba * 0.88)
        drawStarFlare(ctx, tgt.x, tgt.y, unitR * 1.05 * ba, unitR * 0.18 * ba, 8, Math.PI / 8 + t * 3 + i, pal, ba)
        drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.35 + 1.25 * h.easeOutCubic(bp))), 5.2 * s * ba + 1, pal, ba, 0.62)
      }
    }

    if (!flags.rose && t >= 0.08) {
      flags.rose = true
      h.burstParticles(fromX, fromY, 18, t, {
        speedMin: 60 * s,
        speedMax: 185 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [pal.core, pal.primary, pal.accent],
        lifeMin: 0.3,
        lifeMax: 0.6,
        shape: 'spark',
      })
    }
    if (!flags.purify && t >= 0.26) {
      flags.purify = true
      h.triggerShakeOnce(0.26, 1.0)
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 18, t, {
          speedMin: 65 * s,
          speedMax: 210 * s,
          sizeMin: 3 * s,
          sizeMax: 6 * s,
          colors: [pal.core, pal.primary, pal.secondary],
          lifeMin: 0.26,
          lifeMax: 0.56,
          shape: 'diamond',
          drag: 0.91,
        })
      }
    }
    return
  }

  // ── Variant A (default): 聖光壁壘 (sacred_bastion) ──
  const linkP = h.easeOutCubic(h.clamp(t / 0.24, 0, 1))
  const fade = 1 - h.clamp((t - 0.72) / 0.28, 0, 1)
  const a = safeAlpha(linkP * fade)

  // 1. 互鎖金色聖光網路連結所有盟友
  if (a > 0.01) {
    for (let i = 0; i < targets.length; i++) {
      const tgt = targets[i]!
      if (Math.hypot(tgt.x - fromX, tgt.y - fromY) > 6) {
        drawBeamLine(ctx, fromX, fromY, fromX + (tgt.x - fromX) * linkP, fromY + (tgt.y - fromY) * linkP, 4.8 * s, pal, a * 0.92)
      }
      if (targets.length > 1) {
        const next = targets[(i + 1) % targets.length]!
        if (Math.hypot(next.x - tgt.x, next.y - tgt.y) > 6) {
          drawBeamLine(ctx, tgt.x, tgt.y, tgt.x + (next.x - tgt.x) * linkP, tgt.y + (next.y - tgt.y) * linkP, 3.8 * s, { ink: pal.ink, primary: pal.accent, core: pal.core }, a * 0.78)
        }
      }
    }
  }

  // 2. 每個盟友上方豎起閃耀六邊形聖盾穹頂 + 白金升騰羽光
  if (t >= 0.12) {
    const dp = h.easeOutCubic(h.clamp((t - 0.12) / 0.24, 0, 1))
    const da = safeAlpha(dp * fade)
    const pulse = 1 + 0.05 * Math.sin(t * 14)

    for (let i = 0; i < targets.length; i++) {
      const tgt = targets[i]!
      drawRunicRing(ctx, tgt.x, tgt.y + unitR * 0.12, safeR(unitR * 1.15 * dp), t * 1.6 + i, 6, pal, da * 0.92, 0.58, 2.2 * s)
      drawHexShieldDome(ctx, tgt.x, tgt.y - unitR * 0.08, safeR(unitR * 1.18 * dp * pulse), t * 0.8 + i * 0.5, pal, da)
      drawStarFlare(ctx, tgt.x, tgt.y - unitR * 0.95 * dp, unitR * 0.42 * da, unitR * 0.09 * da, 4, t * 2.5, pal, da)

      // 兩道飄升白金羽弧
      for (const side of [-1, 1] as const) {
        const lift = ((t * 1.4 + i * 0.2 + (side > 0 ? 0.5 : 0)) % 1) * unitR * 1.35
        const fx = tgt.x + side * unitR * 0.58 + Math.sin(t * 8 + side) * 6 * s
        const fy = tgt.y + unitR * 0.2 - lift
        drawBeamLine(ctx, fx - side * 5 * s, fy + 6 * s, fx + side * 5 * s, fy - 6 * s, 2.8 * s, pal, da * 0.85)
      }
    }
  }

  if (!flags.dome && t >= 0.22) {
    flags.dome = true
    h.triggerShakeOnce(0.22, 0.55)
    for (const tgt of targets) {
      h.burstParticles(tgt.x, tgt.y, 16, t, {
        speedMin: 35 * s,
        speedMax: 125 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [pal.core, pal.primary, pal.accent],
        lifeMin: 0.36,
        lifeMax: 0.72,
        shape: 'diamond',
        dirAngle: -Math.PI / 2,
        spread: 1.6,
        gravity: -28 * s,
        drag: 0.94,
      })
    }
  }
}

// ============================================================================
//  6. Preset 5: vengeance_judgment_blade（聖騎士・復仇之誓）
// ============================================================================

function renderVengeanceJudgmentBlade(rc: SubclassVfxRenderCtx): void {
  const { ctx, sp, spec, t, fromX, fromY, unitR, s, h } = rc
  const pal = getPalette(spec)
  const targets = getSafeTargets(rc)
  const flags = getFlags(sp)
  const variant = spec.variant || 'oath_verdict'

  // ── Variant C: 熾焰天罰斬 (inquisitor_smite, grand) ──
  if (variant === 'inquisitor_smite') {
    const impactT = 0.36

    for (let idx = 0; idx < targets.length; idx++) {
      const tgt = targets[idx]!

      // 1. 高空天裂審判法陣 + 地面鎖定陣
      const riftOpen = h.easeOutCubic(h.clamp(t / 0.16, 0, 1))
      const riftFade = 1 - h.clamp((t - 0.56) / 0.24, 0, 1)
      const riftA = safeAlpha(riftOpen * riftFade)
      if (riftA > 0.01) {
        const skyY = tgt.y - unitR * 3.45
        drawRunicRing(ctx, tgt.x, skyY, safeR(unitR * 1.55 * riftOpen), t * 2.8, 8, pal, riftA, 0.42, 2.8 * s)
        h.drawGlowOrb(ctx, tgt.x, skyY, safeR(unitR * 1.45 * riftOpen), pal.core, pal.primary, 'rgba(0,0,0,0)', riftA * 0.65)
      }

      // 地面預警鎖定環
      if (t <= 0.45) {
        const lockA = safeAlpha(riftOpen * (1 - h.clamp((t - 0.34) / 0.11, 0, 1)))
        drawRunicRing(ctx, tgt.x, tgt.y, safeR(unitR * 1.25), -t * 3.8, 4, pal, lockA, 0.6, 2.4 * s)
      }

      // 2. 命中後的沖天審判烈焰光柱、熔岩裂地與衝擊震盪波（先畫底層，讓巨劍立體疊在前方）
      if (t >= impactT) {
        const ip = h.clamp((t - impactT) / (1 - impactT), 0, 1)
        const pillarFade = safeAlpha(1 - h.clamp((ip - 0.28) / 0.72, 0, 1))
        const pillarW = unitR * (1.75 - 0.55 * ip) * (1 + 0.12 * Math.sin(t * 38))
        drawVerticalPillar(ctx, tgt.x, tgt.y + unitR * 0.2, pillarW, Math.max(unitR * 5.2, tgt.y + unitR * 0.2), pal, pillarFade * 0.94)

        const fissureGrow = h.easeOutCubic(Math.min(1, ip * 2.8))
        drawGroundFissures(ctx, tgt.x, tgt.y, safeR(unitR * 2.65 * fissureGrow), 12, sp.seed + idx * 31, pal, pillarFade, 0.6)
        drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.5 + 3.1 * h.easeOutCubic(ip))), 10 * s * (1 - ip) + 1.8, pal, 1 - ip, 0.6)
        drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.3 + 2.0 * h.easeOutCubic(ip))), 6.5 * s * (1 - ip) + 1.2, { ink: pal.ink, primary: pal.accent, core: pal.core }, (1 - ip) * 0.92, 0.6)
      }

      // 3. 巨型天降審判大劍直插目標（t = 0.12..0.36 墜落，0.36..0.95 插地震顫消散）
      if (t >= 0.10 && t <= 0.96) {
        const swordLen = unitR * 3.55
        const swordW = unitR * 0.62
        let centerY: number
        let swordA: number
        let vibX = 0

        if (t < impactT) {
          const dp = h.easeInQuad(h.clamp((t - 0.10) / (impactT - 0.10), 0, 1))
          const startTipY = tgt.y - unitR * 4.4
          const curTipY = startTipY + (tgt.y - startTipY) * dp
          centerY = curTipY - swordLen * 0.5
          swordA = safeAlpha(Math.min(1, (t - 0.10) / 0.08))

          // 下墜烈焰雙尾跡
          drawBeamLine(ctx, tgt.x - swordW * 0.42, centerY - swordLen * 0.4, tgt.x - swordW * 0.42, centerY - swordLen * 1.15, 5.5 * s, pal, swordA * 0.8)
          drawBeamLine(ctx, tgt.x + swordW * 0.42, centerY - swordLen * 0.4, tgt.x + swordW * 0.42, centerY - swordLen * 1.15, 5.5 * s, pal, swordA * 0.8)
        } else {
          const ep = h.clamp((t - impactT) / (0.96 - impactT), 0, 1)
          // 劍尖嵌入地面 0.18 * unitR
          centerY = tgt.y + unitR * 0.18 - swordLen * 0.5
          swordA = safeAlpha(1 - h.clamp((ep - 0.55) / 0.45, 0, 1))
          if (ep < 0.25) {
            vibX = Math.sin(t * 140) * 5.5 * s * (1 - ep / 0.25)
          }
        }

        drawStylizedSword(ctx, tgt.x + vibX, centerY, Math.PI / 2, swordLen, swordW, pal, swordA)
      }

      // 4. 命中致盲星芒十字閃光
      if (t >= impactT && t <= 0.86) {
        const fp = h.clamp((t - impactT) / 0.5, 0, 1)
        const fa = safeAlpha(1 - fp)
        h.drawGlowOrb(ctx, tgt.x, tgt.y, safeR(unitR * 2.1 * (0.45 + 0.55 * fa)), pal.core, pal.primary, 'rgba(0,0,0,0)', fa * 0.8)
        drawStarFlare(ctx, tgt.x, tgt.y, unitR * 1.85 * (0.4 + 0.6 * fa), unitR * 0.28 * fa, 8, t * 2.4 + idx, pal, fa)
      }
    }

    // 5. 周邊天降審判火刃碎片（預初始化於 sp.meteors）
    for (const m of sp.meteors) {
      if (t >= m.startT && t <= m.hitT) {
        const mp = h.easeInQuad(h.clamp((t - m.startT) / Math.max(0.05, m.hitT - m.startT), 0, 1))
        const px = m.sx + (m.tx - m.sx) * mp
        const py = m.sy + (m.ty - m.sy) * mp
        const ang = Math.atan2(m.ty - m.sy, m.tx - m.sx)
        drawBeamLine(ctx, px - Math.cos(ang) * 28 * s, py - Math.sin(ang) * 28 * s, px, py, m.size * 0.72 * s, pal, 0.92)
        drawStarFlare(ctx, px, py, m.size * 1.8 * s, m.size * 0.35 * s, 4, ang, pal, 0.95)
      }
      if (!m.exploded && t >= m.hitT) {
        m.exploded = true
        h.burstParticles(m.tx, m.ty, 7, t, {
          speedMin: 40 * s,
          speedMax: 135 * s,
          sizeMin: 2.5 * s,
          sizeMax: 5 * s,
          colors: [pal.primary, pal.core, pal.accent],
          lifeMin: 0.18,
          lifeMax: 0.36,
          shape: 'spark',
        })
      }
    }

    if (!flags.rift && t >= 0.06) {
      flags.rift = true
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y - unitR * 3.3, 14, t, {
          speedMin: 35 * s,
          speedMax: 120 * s,
          sizeMin: 2.5 * s,
          sizeMax: 5 * s,
          colors: [pal.core, pal.primary, pal.accent],
          lifeMin: 0.24,
          lifeMax: 0.45,
          shape: 'diamond',
        })
      }
    }
    if (!flags.impact && t >= impactT) {
      flags.impact = true
      h.triggerShakeOnce(0.36, 1.35)
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 32, t, {
          speedMin: 95 * s,
          speedMax: 280 * s,
          sizeMin: 3.5 * s,
          sizeMax: 7.5 * s,
          colors: [pal.core, pal.primary, pal.accent, pal.secondary],
          lifeMin: 0.3,
          lifeMax: 0.68,
          shape: 'spark',
          drag: 0.91,
        })
        h.burstParticles(tgt.x, tgt.y, 16, t, {
          speedMin: 65 * s,
          speedMax: 190 * s,
          sizeMin: 4 * s,
          sizeMax: 7.5 * s,
          colors: [pal.ink, pal.secondary, pal.primary],
          lifeMin: 0.34,
          lifeMax: 0.66,
          shape: 'square',
          gravity: 155 * s,
        })
      }
    }
    if (!flags.aftershock && t >= 0.56) {
      flags.aftershock = true
      for (const tgt of targets) {
        h.burstParticles(tgt.x, tgt.y, 16, t, {
          speedMin: 45 * s,
          speedMax: 155 * s,
          sizeMin: 2.5 * s,
          sizeMax: 5.5 * s,
          colors: [pal.primary, pal.core],
          lifeMin: 0.26,
          lifeMax: 0.52,
          shape: 'diamond',
          gravity: -40 * s,
        })
      }
    }
    return
  }

  // ── Variant B: 裁決突襲 (hunters_leap) ──
  if (variant === 'hunters_leap') {
    const tgt = targets[0]!
    const dx = tgt.x - fromX
    const dy = tgt.y - fromY
    const dist = Math.hypot(dx, dy)
    const arcH = Math.max(unitR * 2.25, dist * 0.46)
    const leapDur = 0.38

    const sampleArc = (u: number) => {
      const cu = h.clamp(u, 0, 1)
      return {
        x: fromX + dx * cu,
        y: fromY + dy * cu - Math.sin(cu * Math.PI) * arcH,
      }
    }

    // 1. 高拋物線熾焰俯衝光帶與燃燒天使翼
    const prog = h.easeOutCubic(h.clamp(t / leapDur, 0, 1))
    const trailFade = safeAlpha(1 - h.clamp((t - leapDur) / 0.38, 0, 1))
    if (trailFade > 0.01) {
      const steps = 16
      const pts: { x: number; y: number }[] = []
      for (let i = 0; i <= steps; i++) {
        pts.push(sampleArc((i / steps) * prog))
      }

      const traceArc = () => {
        ctx.beginPath()
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i]!
          if (i === 0) ctx.moveTo(p.x, p.y)
          else ctx.lineTo(p.x, p.y)
        }
      }

      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = trailFade * 0.85
      ctx.strokeStyle = pal.ink
      ctx.lineWidth = 15 * s * trailFade + 2
      traceArc()
      ctx.stroke()

      ctx.globalAlpha = trailFade
      ctx.strokeStyle = pal.primary
      ctx.lineWidth = 9.5 * s * trailFade + 1.5
      traceArc()
      ctx.stroke()

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = trailFade * 0.94
      ctx.strokeStyle = pal.core
      ctx.lineWidth = 3.5 * s * trailFade + 1
      traceArc()
      ctx.stroke()
      ctx.restore()

      // 俯衝天使雙翼
      if (t <= leapDur + 0.14) {
        const cur = sampleArc(prog)
        const prev = sampleArc(Math.max(0, prog - 0.05))
        const diveAng = Math.atan2(cur.y - prev.y, cur.x - prev.x)
        const wingA = safeAlpha(1 - h.clamp((t - leapDur) / 0.14, 0, 1))
        drawStylizedWings(ctx, cur.x, cur.y, unitR * 1.45, diveAng + Math.PI / 2, Math.sin(prog * Math.PI) * 0.65, pal, wingA)
        h.drawGlowOrb(ctx, cur.x, cur.y, safeR(unitR * 0.8), pal.core, pal.primary, 'rgba(0,0,0,0)', wingA * 0.72)
      }
    }

    // 2. 落地聖火隕坑（裂地紋 + 雙衝擊環 + 十字聖火閃）
    if (t >= leapDur - 0.02) {
      const ip = h.clamp((t - (leapDur - 0.02)) / (1 - (leapDur - 0.02)), 0, 1)
      const ia = safeAlpha(1 - h.clamp((ip - 0.25) / 0.75, 0, 1))
      const grow = h.easeOutCubic(Math.min(1, ip * 2.8))

      drawGroundFissures(ctx, tgt.x, tgt.y, safeR(unitR * 2.25 * grow), 10, sp.seed, pal, ia, 0.6)
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.45 + 2.4 * h.easeOutCubic(ip))), 8.5 * s * (1 - ip) + 1.5, pal, 1 - ip, 0.6)
      drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.28 + 1.55 * h.easeOutCubic(ip))), 5.2 * s * (1 - ip) + 1.1, { ink: pal.ink, primary: pal.accent, core: pal.core }, (1 - ip) * 0.9, 0.6)
      h.drawGlowOrb(ctx, tgt.x, tgt.y, safeR(unitR * 1.5 * ia), pal.core, pal.primary, 'rgba(0,0,0,0)', ia * 0.75)
      drawStarFlare(ctx, tgt.x, tgt.y, unitR * 1.35 * ia, unitR * 0.22 * ia, 4, ip * 1.2, pal, ia)
    }

    if (!flags.takeoff && t >= 0.04) {
      flags.takeoff = true
      h.burstParticles(fromX, fromY, 14, t, {
        speedMin: 40 * s,
        speedMax: 135 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [pal.core, pal.primary, pal.accent],
        lifeMin: 0.25,
        lifeMax: 0.5,
        shape: 'diamond',
        gravity: -30 * s,
      })
    }
    if (!flags.impact && t >= leapDur) {
      flags.impact = true
      h.triggerShakeOnce(leapDur, 1.25)
      h.burstParticles(tgt.x, tgt.y, 26, t, {
        speedMin: 85 * s,
        speedMax: 255 * s,
        sizeMin: 3 * s,
        sizeMax: 6.8 * s,
        colors: [pal.core, pal.primary, pal.accent, pal.secondary],
        lifeMin: 0.28,
        lifeMax: 0.62,
        shape: 'spark',
        drag: 0.91,
      })
      h.burstParticles(tgt.x, tgt.y, 12, t, {
        speedMin: 55 * s,
        speedMax: 165 * s,
        sizeMin: 3.5 * s,
        sizeMax: 6.5 * s,
        colors: [pal.ink, pal.secondary, pal.primary],
        lifeMin: 0.3,
        lifeMax: 0.6,
        shape: 'square',
        gravity: 145 * s,
      })
    }
    return
  }

  // ── Variant A (default): 復仇宣言 (oath_verdict) ──
  const open = h.easeOutCubic(h.clamp(t / 0.2, 0, 1))
  const fade = 1 - h.clamp((t - 0.72) / 0.28, 0, 1)
  const a = safeAlpha(open * fade)

  for (let idx = 0; idx < targets.length; idx++) {
    const tgt = targets[idx]!

    // 1. 地面陰鬱旋轉審判法環
    drawRunicRing(ctx, tgt.x, tgt.y, safeR(unitR * 1.48 * open), t * 2.4 + idx, 8, pal, a, 0.6, 2.8 * s)
    drawRunicRing(ctx, tgt.x, tgt.y, safeR(unitR * 0.96 * open), -t * 3.2, 4, { ink: pal.ink, primary: pal.secondary, core: pal.core }, a * 0.9, 0.6, 2 * s)

    // 2. 四條烈焰鎖鏈由四隅向中心驟然鎖緊
    if (t >= 0.10 && t <= 0.92) {
      const cp = h.easeOutCubic(h.clamp((t - 0.10) / 0.24, 0, 1))
      const ca = safeAlpha(cp * fade)
      const chainR = unitR * 1.95
      const lockSnap = t >= 0.32 ? 1 + 0.08 * Math.exp(-(t - 0.32) * 16) : 1

      for (let c = 0; c < 4; c++) {
        const ang = Math.PI / 4 + (c * Math.PI) / 2
        const ax = tgt.x + Math.cos(ang) * chainR
        const ay = tgt.y + Math.sin(ang) * chainR * 0.76
        const ex = ax + (tgt.x - ax) * cp * lockSnap
        const ey = ay + (tgt.y - ay) * cp * lockSnap
        drawBeamLine(ctx, ax, ay, ex, ey, 4.6 * s, pal, ca)

        // 鎖鏈環節橫刻度
        const segs = 6
        const nx = -Math.sin(ang)
        const ny = Math.cos(ang)
        for (let k = 1; k < segs; k++) {
          const f = k / segs
          if (f > cp) break
          const lx = ax + (tgt.x - ax) * f
          const ly = ay + (tgt.y - ay) * f
          const tickLen = (k % 2 === 0 ? 6.5 : 4.2) * s
          drawBeamLine(ctx, lx - nx * tickLen, ly - ny * tickLen, lx + nx * tickLen, ly + ny * tickLen, 2.5 * s, { ink: pal.ink, primary: pal.accent, core: pal.core }, ca * 0.92)
        }
      }
    }

    // 3. 緋金審判十字烙印從天壓落並灼燒
    if (t >= 0.06 && t <= 0.94) {
      const dropP = h.easeInQuad(h.clamp((t - 0.06) / 0.20, 0, 1))
      const brandY = tgt.y - unitR * 1.75 * (1 - dropP) - unitR * 0.18
      const brandA = safeAlpha(Math.min(1, (t - 0.06) / 0.08) * fade)
      const pulse = t >= 0.26 ? 1 + 0.09 * Math.sin((t - 0.26) * 26) : 1
      const vLen = unitR * 1.38 * pulse
      const hLen = unitR * 0.88 * pulse
      const crossY = brandY - vLen * 0.18

      drawBeamLine(ctx, tgt.x, brandY - vLen * 0.62, tgt.x, brandY + vLen * 0.62, 8.2 * s, pal, brandA)
      drawBeamLine(ctx, tgt.x - hLen * 0.56, crossY, tgt.x + hLen * 0.56, crossY, 7.2 * s, pal, brandA)
      drawStarFlare(ctx, tgt.x, crossY, unitR * 0.58 * brandA * pulse, unitR * 0.13 * brandA, 4, 0, pal, brandA)

      if (t >= 0.26 && t <= 0.72) {
        const spP = h.clamp((t - 0.26) / 0.46, 0, 1)
        drawContrastShockRing(ctx, tgt.x, tgt.y, safeR(unitR * (0.4 + 1.65 * h.easeOutCubic(spP))), 6.5 * s * (1 - spP) + 1.2, pal, 1 - spP, 0.6)
      }
    }
  }

  if (!flags.brand && t >= 0.26) {
    flags.brand = true
    h.triggerShakeOnce(0.28, 0.95)
    for (const tgt of targets) {
      h.burstParticles(tgt.x, tgt.y, 18, t, {
        speedMin: 60 * s,
        speedMax: 190 * s,
        sizeMin: 3 * s,
        sizeMax: 6 * s,
        colors: [pal.primary, pal.core, pal.accent],
        lifeMin: 0.26,
        lifeMax: 0.56,
        shape: 'spark',
        drag: 0.92,
      })
    }
  }
  if (!flags.chains && t >= 0.34) {
    flags.chains = true
    for (const tgt of targets) {
      h.burstParticles(tgt.x, tgt.y, 14, t, {
        speedMin: 50 * s,
        speedMax: 165 * s,
        sizeMin: 2.5 * s,
        sizeMax: 5.5 * s,
        colors: [pal.accent, pal.core, pal.secondary],
        lifeMin: 0.24,
        lifeMax: 0.5,
        shape: 'diamond',
      })
    }
  }
}

// ============================================================================
//  7. 統一派發入口：renderMartialCrusaderVfx
// ============================================================================

export function renderMartialCrusaderVfx(rc: SubclassVfxRenderCtx): boolean {
  switch (rc.spec.preset) {
    case 'tactical_command_matrix':
      renderTacticalCommandMatrix(rc)
      return true
    case 'champion_crimson_cleave':
      renderChampionCrimsonCleave(rc)
      return true
    case 'primal_totem_spirit':
      renderPrimalTotemSpirit(rc)
      return true
    case 'holy_bastion_nimbus':
      renderHolyBastionNimbus(rc)
      return true
    case 'vengeance_judgment_blade':
      renderVengeanceJudgmentBlade(rc)
      return true
    default:
      return false
  }
}

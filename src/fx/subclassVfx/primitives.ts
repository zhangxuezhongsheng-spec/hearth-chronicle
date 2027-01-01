// 5E 子職業專屬 60fps Canvas 特效 — 高對比三層幾何與粒子繪製原語
// 所有繪製函式皆採「深墨勾底 (source-over) → 飽和主色 → 熾白鋒芒 (lighter)」原則，
// 並確保在任何 Canvas 尺寸下不產生 NaN 或負半徑例外。

export function safeR(r: number): number {
  return Number.isFinite(r) && r > 0.1 ? r : 0.1
}

/** 三層高張力發光弧線（刀光／劍氣／光環通用） */
export function drawTripleArc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  tiltY = 0.72,
): void {
  if (alpha <= 0.01 || radius <= 1) return
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, tiltY)
  ctx.lineCap = 'round'

  // 1. 深墨厚邊
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = Math.min(1, alpha * 0.88)
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = width * 1.42
  ctx.beginPath()
  ctx.arc(0, 0, safeR(radius), startAngle, endAngle)
  ctx.stroke()

  // 2. 高飽和主色
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.arc(0, 0, safeR(radius), startAngle, endAngle)
  ctx.stroke()

  // 3. 熾白鋒芒核心
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.min(1, alpha * 0.92)
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.2, width * 0.36)
  ctx.beginPath()
  ctx.arc(0, 0, safeR(radius), startAngle, endAngle)
  ctx.stroke()

  ctx.restore()
}

/** 銳利星芒十字閃光（命中／暴擊／聖光／劍尖） */
export function drawStarFlare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  points: number,
  rot: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || outerR <= 1) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)

  const traceStar = (oR: number, iR: number) => {
    ctx.beginPath()
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? oR : iR
      const ang = (i * Math.PI) / points
      const px = Math.cos(ang) * r
      const py = Math.sin(ang) * r
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.82
  ctx.fillStyle = colors.ink
  traceStar(outerR * 1.15, innerR * 1.25)
  ctx.fill()

  ctx.globalAlpha = alpha
  ctx.fillStyle = colors.primary
  traceStar(outerR, innerR)
  ctx.fill()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * 0.95
  ctx.fillStyle = colors.core
  traceStar(outerR * 0.62, innerR * 0.58)
  ctx.fill()

  ctx.restore()
}

/** 銳利發光刀刃／長矛／光束線段（附深墨底線與熾白核心） */
export function drawBeamLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.lineCap = 'round'

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.85
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = width * 1.48
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()

  ctx.globalAlpha = alpha
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * 0.95
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.2, width * 0.35)
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()

  ctx.restore()
}

/** 旋轉符文／法陣／戰術羅盤外環（帶刻度與內接多邊形） */
export function drawRunicRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  sides: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  tiltY = 0.66,
  lineW = 2.4,
): void {
  if (alpha <= 0.01 || radius <= 2) return
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, tiltY)
  ctx.rotate(rot)

  const r = safeR(radius)
  // 外圈
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.8
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = lineW * 1.8
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalAlpha = alpha
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = lineW
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  // 內圈
  ctx.beginPath()
  ctx.arc(0, 0, safeR(r * 0.82), 0, Math.PI * 2)
  ctx.stroke()

  // 內接多邊形
  if (sides >= 3) {
    ctx.beginPath()
    for (let i = 0; i <= sides; i++) {
      const ang = (i * Math.PI * 2) / sides
      const px = Math.cos(ang) * r * 0.82
      const py = Math.sin(ang) * r * 0.82
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }

  // 刻度符節
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * 0.85
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1, lineW * 0.55)
  const ticks = Math.max(6, sides * 2)
  for (let i = 0; i < ticks; i++) {
    const ang = (i * Math.PI * 2) / ticks
    ctx.beginPath()
    ctx.moveTo(Math.cos(ang) * r * 0.84, Math.sin(ang) * r * 0.84)
    ctx.lineTo(Math.cos(ang) * r * 0.98, Math.sin(ang) * r * 0.98)
    ctx.stroke()
  }

  ctx.restore()
}

/** 繪製高張力飛劍／審判巨劍（角度朝向 +X） */
export function drawStylizedSword(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  colors: { ink: string; primary: string; secondary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || length <= 2) return
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  const halfL = length * 0.5
  const hw = width * 0.5

  // 劍身輪廓
  const traceBlade = (pad: number) => {
    ctx.beginPath()
    ctx.moveTo(halfL + pad, 0)
    ctx.lineTo(halfL * 0.55, -(hw + pad))
    ctx.lineTo(-halfL * 0.65, -(hw * 0.85 + pad))
    ctx.lineTo(-halfL * 0.65, hw * 0.85 + pad)
    ctx.lineTo(halfL * 0.55, hw + pad)
    ctx.closePath()
  }

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.9
  ctx.fillStyle = colors.ink
  traceBlade(Math.max(1.5, width * 0.28))
  ctx.fill()

  const grad = ctx.createLinearGradient(-halfL, 0, halfL, 0)
  grad.addColorStop(0, colors.secondary)
  grad.addColorStop(0.55, colors.primary)
  grad.addColorStop(1, colors.core)
  ctx.globalAlpha = alpha
  ctx.fillStyle = grad
  traceBlade(0)
  ctx.fill()

  // 護手與劍柄
  ctx.fillStyle = colors.ink
  ctx.fillRect(-halfL * 0.72 - 1.5, -hw * 2.1 - 1.5, width * 0.52 + 3, hw * 4.2 + 3)
  ctx.fillStyle = colors.secondary
  ctx.fillRect(-halfL * 0.72, -hw * 2.1, width * 0.52, hw * 4.2)
  ctx.fillStyle = colors.ink
  ctx.fillRect(-halfL - 1, -hw * 0.45 - 1, halfL * 0.34 + 2, hw * 0.9 + 2)
  ctx.fillStyle = colors.primary
  ctx.fillRect(-halfL, -hw * 0.45, halfL * 0.34, hw * 0.9)

  // 中脊高光
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * 0.95
  ctx.strokeStyle = colors.core
  ctx.lineWidth = Math.max(1.1, width * 0.24)
  ctx.beginPath()
  ctx.moveTo(-halfL * 0.55, 0)
  ctx.lineTo(halfL * 0.88, 0)
  ctx.stroke()

  ctx.restore()
}

/** 繪製六邊形蜂巢結界格（防護法師／聖光壁壘用） */
export function drawHexShieldDome(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  colors: { ink: string; primary: string; secondary: string; core: string },
  alpha: number,
): void {
  if (alpha <= 0.01 || radius <= 4) return
  ctx.save()
  ctx.translate(cx, cy)

  const r = safeR(radius)
  const bg = ctx.createRadialGradient(0, -r * 0.25, r * 0.1, 0, 0, r)
  bg.addColorStop(0, colors.core)
  bg.addColorStop(0.55, colors.primary)
  bg.addColorStop(1, 'rgba(0,0,0,0)')

  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.32
  ctx.fillStyle = bg
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()

  // 外接六邊形＋旋轉內六邊形
  const traceHex = (rad: number, angleOff: number) => {
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const ang = angleOff + (i * Math.PI) / 3
      const px = Math.cos(ang) * rad
      const py = Math.sin(ang) * rad
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
  }

  ctx.globalAlpha = alpha * 0.78
  ctx.strokeStyle = colors.ink
  ctx.lineWidth = 4.2
  traceHex(r * 0.96, rot)
  ctx.stroke()

  ctx.globalAlpha = alpha * 0.95
  ctx.strokeStyle = colors.primary
  ctx.lineWidth = 2.4
  traceHex(r * 0.96, rot)
  ctx.stroke()

  // 蜂巢內部晶格
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * 0.75
  ctx.strokeStyle = colors.core
  ctx.lineWidth = 1.4
  traceHex(r * 0.52, -rot * 0.6)
  ctx.stroke()
  for (let i = 0; i < 6; i++) {
    const ang = rot + (i * Math.PI) / 3
    ctx.beginPath()
    ctx.moveTo(Math.cos(ang) * r * 0.52, Math.sin(ang) * r * 0.52)
    ctx.lineTo(Math.cos(ang) * r * 0.96, Math.sin(ang) * r * 0.96)
    ctx.stroke()
  }

  ctx.restore()
}

/** 繪製裂地紋（震踏／斷嶽／重劈／天降巨劍） */
export function drawGroundFissures(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  spokes: number,
  seed: number,
  colors: { ink: string; primary: string; core: string },
  alpha: number,
  tiltY = 0.62,
): void {
  if (alpha <= 0.01 || radius <= 3) return
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, tiltY)

  const pseudo = (n: number) => {
    const v = Math.sin((seed + n) * 127.1 + 311.7) * 43758.5453123
    return v - Math.floor(v)
  }

  for (let i = 0; i < spokes; i++) {
    const baseAng = (i * Math.PI * 2) / spokes + (pseudo(i * 3.1) - 0.5) * 0.35
    const len = radius * (0.68 + pseudo(i * 5.7) * 0.42)
    const midAng = baseAng + (pseudo(i * 7.3) - 0.5) * 0.32
    const mx = Math.cos(midAng) * len * 0.52
    const my = Math.sin(midAng) * len * 0.52
    const ex = Math.cos(baseAng) * len
    const ey = Math.sin(baseAng) * len

    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = alpha * 0.9
    ctx.strokeStyle = colors.ink
    ctx.lineWidth = 4.2
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(mx, my)
    ctx.lineTo(ex, ey)
    ctx.stroke()

    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = alpha * 0.85
    ctx.strokeStyle = colors.primary
    ctx.lineWidth = 1.9
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(mx, my)
    ctx.lineTo(ex, ey)
    ctx.stroke()
  }

  ctx.restore()
}

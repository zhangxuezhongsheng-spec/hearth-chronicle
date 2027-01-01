<script setup lang="ts">
// 高幀率 Canvas 法術技能特效引擎（2D 平面戰棋＋3D 桌面賞桌通用）
// 結合客製像素魔法陣精靈貼圖（sigil_arcane / flame / frost / thunder）與多段式程序粒子：
// 蓄力旋轉法陣 → 彈道／射線／扇形浪潮／天降隕石＆冰雹／分形連鎖閃電 → 命中爆裂衝擊環、餘燼、冰晶與像素解離灰燼。

import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { SpellSigilKind } from '@/fx/spellVfxCatalog'
import type { CombatVfxEvent } from '@/fx/martialVfxCatalog'
import { initMartialVfx, isMartialPreset, renderMartialVfx } from '@/fx/martialVfxRenderer'
import { initSubclassVfx, isSubclassVfxPreset, renderSubclassVfx } from '@/fx/subclassVfxRenderer'

const emit = defineEmits<{
  shake: [intensity: number]
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)

interface ActiveSpell {
  ev: CombatVfxEvent
  startMs: number
  durationMs: number
  shaken: boolean
  seed: number
  particles: Particle[]
  bolts: BoltSegment[]
  meteors: FallingShard[]
  missiles: HomingMissile[]
  lastBoltRefresh: number
  burstFlags?: Record<string, boolean>
}

interface Particle {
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

interface BoltSegment {
  pts: { x: number; y: number }[]
  branches: { x: number; y: number }[][]
  startT: number
  endT: number
  width: number
}

interface FallingShard {
  tx: number
  ty: number
  sx: number
  sy: number
  startT: number
  hitT: number
  size: number
  exploded: boolean
}

interface HomingMissile {
  cx: number
  cy: number
  tx: number
  ty: number
  startT: number
  hitT: number
  exploded: boolean
}

const SIGIL_URLS: Record<SpellSigilKind, string> = {
  arcane: '/sprites/fx/spell_sigils/sigil_arcane.webp',
  flame: '/sprites/fx/spell_sigils/sigil_flame.webp',
  frost: '/sprites/fx/spell_sigils/sigil_frost.webp',
  thunder: '/sprites/fx/spell_sigils/sigil_thunder.webp',
}

const sigilImages: Partial<Record<SpellSigilKind, HTMLImageElement>> = {}
const activeSpells: ActiveSpell[] = []
let rafId = 0
let seqSeed = 1

function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1)
  return 1 - u * u * u
}

function easeInQuad(t: number): number {
  const u = clamp(t, 0, 1)
  return u * u
}

/** 確定性分形鋸齒閃電折線生成器（含次級分叉電弧） */
function buildFractalBolt(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  jitterScale = 0.22,
  depth = 4,
): { pts: { x: number; y: number }[]; branches: { x: number; y: number }[][] } {
  let pts = [{ x: x0, y: y0 }, { x: x1, y: y1 }]
  let s = seed
  for (let d = 0; d < depth; d++) {
    const next: { x: number; y: number }[] = [pts[0]!]
    const decay = Math.pow(0.56, d)
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!
      const b = pts[i + 1]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = Math.hypot(dx, dy) || 1
      const nx = -dy / len
      const ny = dx / len
      s += 13.7
      const off = (rand(s) - 0.5) * 2 * len * jitterScale * decay
      next.push({ x: (a.x + b.x) * 0.5 + nx * off, y: (a.y + b.y) * 0.5 + ny * off })
      next.push(b)
    }
    pts = next
  }

  const branches: { x: number; y: number }[][] = []
  for (let i = 2; i < pts.length - 2; i += 3) {
    s += 29.3
    if (rand(s) > 0.45) continue
    const p = pts[i]!
    const ang = Math.atan2(y1 - y0, x1 - x0) + (rand(s + 1.9) - 0.5) * 1.4
    const blen = Math.hypot(x1 - x0, y1 - y0) * (0.14 + rand(s + 3.1) * 0.16)
    const bx = p.x + Math.cos(ang) * blen
    const by = p.y + Math.sin(ang) * blen
    const mid = {
      x: (p.x + bx) * 0.5 + (rand(s + 5.7) - 0.5) * blen * 0.35,
      y: (p.y + by) * 0.5 + (rand(s + 7.1) - 0.5) * blen * 0.35,
    }
    branches.push([p, mid, { x: bx, y: by }])
  }
  return { pts, branches }
}

/** 繪製旋轉像素魔法陣（先實色高對比描底＋再疊加法發光，在淺色石磚棋盤上也銳利璀璨！） */
function drawSigil(
  ctx: CanvasRenderingContext2D,
  kind: SpellSigilKind,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  alpha: number,
  color: string,
  tiltY = 0.72,
) {
  if (alpha <= 0.01 || radius <= 2) return
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, tiltY)
  ctx.rotate(rot)

  const img = sigilImages[kind]
  if (img && img.complete && img.naturalWidth > 0) {
    // 實色層（確保淺色羊皮紙棋盤上符文清晰不發白）
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = clamp(alpha * 0.82, 0, 1)
    ctx.drawImage(img, -radius, -radius, radius * 2, radius * 2)
    // 加法發光層（賦予霓虹魔力光輝）
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = clamp(alpha * 0.72, 0, 1)
    ctx.drawImage(img, -radius, -radius, radius * 2, radius * 2)
  } else {
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = clamp(alpha, 0, 1)
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(1.5, radius * 0.045)
    ctx.beginPath()
    ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2)
    ctx.stroke()
    for (let k = 0; k < 2; k++) {
      ctx.beginPath()
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3
        const px = Math.cos(a) * radius * 0.88
        const py = Math.sin(a) * radius * 0.88
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.stroke()
    }
  }
  ctx.restore()
}

function drawGlowOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  core: string,
  mid: string,
  outer: string,
  alpha = 1,
) {
  if (r <= 0.5 || alpha <= 0.01) return
  ctx.save()
  // 1) 飽和實彩光球底層（讓火焰／冰爆／雷球在明亮棋盤上立體飽滿）
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = clamp(alpha * 0.72, 0, 1)
  const gBase = ctx.createRadialGradient(x, y, 0, x, y, r)
  gBase.addColorStop(0, mid)
  gBase.addColorStop(0.5, outer)
  gBase.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = gBase
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  // 2) 熾白高光加法核心
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = clamp(alpha * 0.9, 0, 1)
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.88)
  g.addColorStop(0, core)
  g.addColorStop(0.38, mid)
  g.addColorStop(0.78, outer)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r * 0.88, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawShockRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  lineW: number,
  color: string,
  alpha: number,
  tiltY = 0.72,
) {
  if (r <= 1 || alpha <= 0.01) return
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, tiltY)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = clamp(alpha * 0.68, 0, 1)
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.5, lineW * 1.25)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = clamp(alpha * 0.92, 0, 1)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(1, lineW * 0.55)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function drawBoltPolyline(
  ctx: CanvasRenderingContext2D,
  pts: readonly { x: number; y: number }[],
  colorOuter: string,
  colorCore: string,
  width: number,
  alpha: number,
) {
  if (pts.length < 2 || alpha <= 0.01) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const trace = () => {
    ctx.beginPath()
    ctx.moveTo(pts[0]!.x, pts[0]!.y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
    ctx.stroke()
  }

  // 1) 深色對比光暈邊（讓亮青／亮橘閃電與射線在淺米色棋盤上依舊銳利炸裂！）
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha * 0.45
  ctx.strokeStyle = 'rgba(18, 12, 34, 0.85)'
  ctx.lineWidth = width * 2.9
  trace()

  // 2) 高飽和主色光體
  ctx.globalAlpha = alpha * 0.92
  ctx.strokeStyle = colorOuter
  ctx.lineWidth = width * 1.9
  trace()

  // 3) 加法發光熾白核心
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha
  ctx.strokeStyle = colorCore
  ctx.lineWidth = Math.max(1.5, width * 0.82)
  trace()
  ctx.restore()
}

function burstParticles(
  sp: ActiveSpell,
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
    shape: Particle['shape']
    gravity?: number
    drag?: number
    dirAngle?: number
    spread?: number
  },
) {
  for (let i = 0; i < count; i++) {
    const s = sp.seed + i * 19.7 + nowT * 997
    const ang = opts.dirAngle !== undefined
      ? opts.dirAngle + (rand(s) - 0.5) * (opts.spread ?? 0.9)
      : rand(s) * Math.PI * 2
    const spd = opts.speedMin + rand(s + 2.3) * (opts.speedMax - opts.speedMin)
    const size = opts.sizeMin + rand(s + 4.1) * (opts.sizeMax - opts.sizeMin)
    const life = opts.lifeMin + rand(s + 6.7) * (opts.lifeMax - opts.lifeMin)
    const col = opts.colors[Math.floor(rand(s + 8.9) * opts.colors.length) % opts.colors.length]!
    sp.particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      size,
      color: col,
      alpha: 1,
      born: nowT,
      life,
      shape: opts.shape,
      gravity: opts.gravity ?? 0,
      drag: opts.drag ?? 0.95,
      rot: rand(s + 11.1) * Math.PI * 2,
      vrot: (rand(s + 13.3) - 0.5) * 0.25,
    })
  }
}

function updateAndDrawParticles(ctx: CanvasRenderingContext2D, sp: ActiveSpell, t: number, dtSec: number) {
  for (const p of sp.particles) {
    const age = t - p.born
    if (age < 0 || age > p.life) continue
    const prog = age / p.life
    const step = dtSec * 60
    p.x += p.vx * step
    p.y += p.vy * step
    p.vy += p.gravity * step
    const d = Math.pow(p.drag, step)
    p.vx *= d
    p.vy *= d
    p.rot += p.vrot * step
    const a = (1 - prog) * p.alpha

    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = clamp(a, 0, 1)
    ctx.translate(p.x, p.y)
    ctx.rotate(p.rot)
    if (p.shape !== 'smoke') {
      ctx.shadowColor = p.color
      ctx.shadowBlur = 7
    }

    if (p.shape === 'circle') {
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(0, 0, p.size * (1 - prog * 0.45), 0, Math.PI * 2)
      ctx.fill()
    } else if (p.shape === 'smoke') {
      const r = p.size * (0.7 + prog * 1.15)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
      g.addColorStop(0, p.color)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()
    } else if (p.shape === 'spark') {
      ctx.fillStyle = p.color
      const len = p.size * (2.2 - prog * 1.2)
      ctx.fillRect(-len * 0.5, -p.size * 0.25, len, Math.max(1.2, p.size * 0.5))
    } else if (p.shape === 'diamond') {
      ctx.fillStyle = p.color
      const sz = p.size * (1 - prog * 0.35)
      ctx.beginPath()
      ctx.moveTo(0, -sz * 1.5)
      ctx.lineTo(sz * 0.72, 0)
      ctx.lineTo(0, sz * 1.5)
      ctx.lineTo(-sz * 0.72, 0)
      ctx.closePath()
      ctx.fill()
    } else if (p.shape === 'square') {
      ctx.fillStyle = p.color
      const sz = Math.max(2, p.size * (1 - prog * 0.4))
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz)
    } else if (p.shape === 'ring') {
      ctx.strokeStyle = p.color
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(0, 0, p.size * (0.6 + prog * 1.8), 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
}

/** 觸發一次完整的多段式法術或非魔法武技／位移演出 */
function spawnSpell(ev: CombatVfxEvent) {
  const canvas = canvasRef.value
  const W = canvas ? canvas.clientWidth || 720 : 720
  const H = canvas ? canvas.clientHeight || 420 : 420
  const px = (xPct: number) => (xPct / 100) * W
  const py = (yPct: number) => (yPct / 100) * H

  const fx = px(ev.fromX)
  const fy = py(ev.fromY)
  const tgts = ev.targets.length ? ev.targets.map((p) => ({ x: px(p.x), y: py(p.y) })) : [{ x: fx, y: fy }]
  const cx = tgts.reduce((s, p) => s + p.x, 0) / tgts.length
  const cy = tgts.reduce((s, p) => s + p.y, 0) / tgts.length
  const unitR = Math.max(26, Math.min(W, H) * 0.085)

  const seed = (seqSeed++ * 73.13) % 9973
  const durationMs = Math.round(ev.spec.durationMs * ev.speedScale * (ev.crit ? 1.12 : 1))
  const sp: ActiveSpell = {
    ev,
    startMs: performance.now(),
    durationMs,
    shaken: false,
    seed,
    particles: [],
    bolts: [],
    meteors: [],
    missiles: [],
    lastBoltRefresh: -1,
  }

  const preset = ev.spec.preset
  const { primary, secondary, core } = ev.spec

  // 預先初始化各類法術、非魔法武技或 5E 子職業專屬結構（隕石群、追蹤飛彈、閃電鏈、箭雨、飛劍陣等）
  if (isSubclassVfxPreset(preset)) {
    initSubclassVfx(sp, W, H, {
      rand,
      clamp,
      easeOutCubic,
      easeInQuad,
      drawShockRing,
      drawGlowOrb,
      burstParticles: (bx, by, count, nowT, opts) => burstParticles(sp, bx, by, count, nowT, opts),
      triggerShakeOnce: () => {},
      emitShake: () => {},
    })
  } else if (isMartialPreset(preset)) {
    initMartialVfx(sp, W, H, fx, fy, tgts, unitR, rand)
  } else if (preset === 'meteor_swarm') {
    const count = Math.max(4, Math.min(6, tgts.length + 2))
    for (let i = 0; i < count; i++) {
      const base = tgts[i % tgts.length]!
      const jx = (rand(seed + i * 11) - 0.5) * unitR * 1.4
      const jy = (rand(seed + i * 17) - 0.5) * unitR * 1.0
      const tx = base.x + jx
      const ty = base.y + jy
      const startT = 0.08 + i * 0.09
      sp.meteors.push({
        tx,
        ty,
        sx: tx - unitR * 2.8 - rand(seed + i * 5) * unitR,
        sy: ty - H * 0.62 - rand(seed + i * 7) * 50,
        startT,
        hitT: startT + 0.28,
        size: unitR * (0.44 + rand(seed + i * 3) * 0.16),
        exploded: false,
      })
    }
  } else if (preset === 'blizzard_storm' || preset === 'cone_of_cold') {
    const count = preset === 'blizzard_storm' ? 28 : 22
    const aimAng = Math.atan2(cy - fy, cx - fx)
    for (let i = 0; i < count; i++) {
      let tx: number
      let ty: number
      if (preset === 'blizzard_storm') {
        const base = tgts[i % tgts.length]!
        const ang = rand(seed + i * 9) * Math.PI * 2
        const dist = rand(seed + i * 13) * unitR * 1.9
        tx = base.x + Math.cos(ang) * dist
        ty = base.y + Math.sin(ang) * dist * 0.78
      } else {
        const spread = (rand(seed + i * 9) - 0.5) * 0.85
        const dist = unitR * (0.9 + rand(seed + i * 13) * 3.1)
        tx = fx + Math.cos(aimAng + spread) * dist
        ty = fy + Math.sin(aimAng + spread) * dist
      }
      const startT = 0.08 + rand(seed + i * 23) * 0.36
      sp.meteors.push({
        tx,
        ty,
        sx: preset === 'cone_of_cold' ? fx + (rand(seed + i * 5) - 0.5) * 18 : tx + unitR * 0.9,
        sy: preset === 'cone_of_cold' ? fy + (rand(seed + i * 7) - 0.5) * 18 : ty - H * 0.42,
        startT,
        hitT: startT + 0.22,
        size: 6 + rand(seed + i * 3) * 7,
        exploded: false,
      })
    }
  } else if (preset === 'magic_missile' || preset === 'scorching_ray') {
    const count = preset === 'magic_missile' ? Math.max(4, tgts.length + 2) : 3
    for (let i = 0; i < count; i++) {
      const target = tgts[i % tgts.length]!
      const side = i % 2 === 0 ? 1 : -1
      const dx = target.x - fx
      const dy = target.y - fy
      const len = Math.hypot(dx, dy) || 1
      const nx = -dy / len
      const ny = dx / len
      const bend = (preset === 'magic_missile' ? 0.42 : 0.16) * Math.max(len, unitR * 1.6) * side * (0.7 + rand(seed + i * 19) * 0.55)
      const startT = 0.08 + i * 0.08
      sp.missiles.push({
        cx: (fx + target.x) * 0.5 + nx * bend,
        cy: (fy + target.y) * 0.5 + ny * bend,
        tx: target.x + (rand(seed + i * 31) - 0.5) * 12,
        ty: target.y + (rand(seed + i * 37) - 0.5) * 12,
        startT,
        hitT: startT + (preset === 'magic_missile' ? 0.34 : 0.24),
        exploded: false,
      })
    }
  } else if (preset === 'astral_cataclysm' || preset === 'draconic_cataclysm') {
    const pillars = Math.max(5, tgts.length + 3)
    for (let i = 0; i < pillars; i++) {
      const base = tgts[i % tgts.length]!
      const tx = i < tgts.length ? base.x : cx + (rand(seed + i * 17) - 0.5) * W * 0.38
      const ty = i < tgts.length ? base.y : cy + (rand(seed + i * 23) - 0.5) * H * 0.34
      const startT = 0.14 + i * 0.08
      sp.meteors.push({
        tx,
        ty,
        sx: tx,
        sy: -40,
        startT,
        hitT: startT + 0.16,
        size: unitR * 0.65,
        exploded: false,
      })
    }
  } else if (preset === 'summon_circle') {
    for (let i = 0; i < tgts.length; i++) {
      const pt = tgts[i]!
      sp.bolts.push({
        ...buildFractalBolt(fx, fy, pt.x, pt.y, seed + i * 31.7, 0.16, 3),
        startT: 0.05,
        endT: 0.58,
        width: 3.4,
      })
    }
  } else if (preset === 'abyssal_vortex') {
    for (let i = 0; i < Math.max(3, tgts.length); i++) {
      const pt = tgts[i % tgts.length]!
      sp.bolts.push({
        ...buildFractalBolt(cx, cy, pt.x, pt.y, seed + i * 41.3, 0.24, 4),
        startT: 0.16 + i * 0.05,
        endT: 0.78,
        width: 3.2,
      })
    }
  } else if (preset === 'flame_cone') {
    const aimAng = Math.atan2(cy - fy, cx - fx)
    burstParticles(sp, fx, fy, 46, 0.12, {
      speedMin: 3.4,
      speedMax: 7.8,
      sizeMin: 6,
      sizeMax: 16,
      colors: [primary, secondary, core, '#ff3d00'],
      lifeMin: 0.34,
      lifeMax: 0.64,
      shape: 'circle',
      drag: 0.94,
      dirAngle: aimAng,
      spread: 0.88,
    })
    burstParticles(sp, fx, fy, 26, 0.16, {
      speedMin: 4.5,
      speedMax: 9.5,
      sizeMin: 3,
      sizeMax: 7,
      colors: [core, secondary, primary],
      lifeMin: 0.3,
      lifeMax: 0.58,
      shape: 'spark',
      drag: 0.95,
      dirAngle: aimAng,
      spread: 0.96,
    })
  } else if (preset === 'poison_cloud') {
    for (const tgt of tgts) {
      burstParticles(sp, tgt.x, tgt.y, 18, 0.28, {
        speedMin: 0.4,
        speedMax: 2.2,
        sizeMin: 12,
        sizeMax: 26,
        colors: ['rgba(94, 219, 82, 0.55)', 'rgba(163, 230, 53, 0.45)', 'rgba(34, 139, 34, 0.5)'],
        lifeMin: 0.45,
        lifeMax: 0.72,
        shape: 'smoke',
        gravity: -0.025,
        drag: 0.96,
      })
      burstParticles(sp, tgt.x, tgt.y, 20, 0.3, {
        speedMin: 0.8,
        speedMax: 3.4,
        sizeMin: 3,
        sizeMax: 6.5,
        colors: [primary, secondary, core],
        lifeMin: 0.35,
        lifeMax: 0.62,
        shape: 'ring',
        gravity: -0.04,
        drag: 0.95,
      })
    }
  } else if (preset === 'holy_heal') {
    for (const tgt of tgts) {
      burstParticles(sp, tgt.x, tgt.y + 8, 28, 0.1, {
        speedMin: 0.7,
        speedMax: 2.8,
        sizeMin: 3,
        sizeMax: 6.5,
        colors: [primary, secondary, core],
        lifeMin: 0.45,
        lifeMax: 0.78,
        shape: 'diamond',
        gravity: -0.08,
        drag: 0.96,
      })
    }
  } else if (preset === 'arcane_shield') {
    for (const tgt of tgts) {
      burstParticles(sp, tgt.x, tgt.y + 6, 22, 0.12, {
        speedMin: 0.6,
        speedMax: 2.4,
        sizeMin: 2.5,
        sizeMax: 5.5,
        colors: [primary, secondary, core],
        lifeMin: 0.42,
        lifeMax: 0.72,
        shape: 'diamond',
        gravity: -0.06,
        drag: 0.96,
      })
    }
  } else if (preset === 'teleport_blink') {
    burstParticles(sp, fx, fy, 26, 0.04, {
      speedMin: 1.0,
      speedMax: 4.0,
      sizeMin: 2.5,
      sizeMax: 6,
      colors: [primary, secondary, core],
      lifeMin: 0.35,
      lifeMax: 0.62,
      shape: 'diamond',
      drag: 0.92,
    })
    const dest = tgts[0]!
    burstParticles(sp, dest.x, dest.y, 32, 0.24, {
      speedMin: 1.2,
      speedMax: 4.8,
      sizeMin: 3,
      sizeMax: 6.5,
      colors: [secondary, primary, core],
      lifeMin: 0.38,
      lifeMax: 0.68,
      shape: 'diamond',
      drag: 0.93,
    })
  } else if (preset === 'psychic_mind') {
    for (const tgt of tgts) {
      burstParticles(sp, tgt.x, tgt.y, 24, 0.22, {
        speedMin: 1.0,
        speedMax: 3.6,
        sizeMin: 3.5,
        sizeMax: 7,
        colors: [primary, secondary, core],
        lifeMin: 0.38,
        lifeMax: 0.68,
        shape: 'diamond',
        drag: 0.94,
      })
    }
  } else if (preset === 'sonic_wave') {
    burstParticles(sp, cx, cy, 34, 0.22, {
      speedMin: 3.0,
      speedMax: 7.5,
      sizeMin: 3,
      sizeMax: 7.5,
      colors: [primary, secondary, core],
      lifeMin: 0.32,
      lifeMax: 0.58,
      shape: 'diamond',
      drag: 0.92,
    })
  }

  activeSpells.push(sp)
  if (!rafId) {
    lastFrameMs = performance.now()
    rafId = requestAnimationFrame(renderLoop)
  }
}

let lastFrameMs = 0

function renderSpell(ctx: CanvasRenderingContext2D, sp: ActiveSpell, W: number, H: number, t: number, dtSec: number) {
  const { ev } = sp
  const { spec } = ev
  const { preset, sigil, primary, secondary, core } = spec
  const px = (xPct: number) => (xPct / 100) * W
  const py = (yPct: number) => (yPct / 100) * H

  const fx = px(ev.fromX)
  const fy = py(ev.fromY)
  const tgts = ev.targets.length ? ev.targets.map((p) => ({ x: px(p.x), y: py(p.y) })) : [{ x: fx, y: fy }]
  const cx = tgts.reduce((s, p) => s + p.x, 0) / tgts.length
  const cy = tgts.reduce((s, p) => s + p.y, 0) / tgts.length
  const unitR = Math.max(28, Math.min(W, H) * 0.088)
  const critBoost = ev.crit ? 1.25 : 1

  const triggerShakeOnce = (atT: number, mult = 1) => {
    if (!sp.shaken && t >= atT && spec.shakePx > 0) {
      sp.shaken = true
      emit('shake', spec.shakePx * critBoost * mult)
    }
  }

  // 0a) 5E 衍生子職業 72 技能專屬多段式特效（18 套獨立原型，不混用法師通用法陣）
  if (isSubclassVfxPreset(preset)) {
    renderSubclassVfx(ctx, sp, W, H, fx, fy, tgts, unitR, t, {
      rand,
      clamp,
      easeOutCubic,
      easeInQuad,
      drawShockRing,
      drawGlowOrb,
      burstParticles: (bx, by, count, nowT, opts) => burstParticles(sp, bx, by, count, nowT, opts),
      triggerShakeOnce,
      emitShake: (pxVal) => emit('shake', pxVal * critBoost),
    })
    updateAndDrawParticles(ctx, sp, t, dtSec)
    return
  }

  // 0b) 非魔法近戰／弓箭／位移／戰嚎／防禦特效（不繪製法師魔法陣，純高張力武技表現）
  if (isMartialPreset(preset)) {
    renderMartialVfx(ctx, sp, W, H, fx, fy, tgts, cx, cy, unitR, t, {
      rand,
      clamp,
      easeOutCubic,
      easeInQuad,
      drawShockRing,
      drawGlowOrb,
      burstParticles: (bx, by, count, nowT, opts) => burstParticles(sp, bx, by, count, nowT, opts),
      triggerShakeOnce,
      emitShake: (pxVal) => emit('shake', pxVal * critBoost),
    })
    updateAndDrawParticles(ctx, sp, t, dtSec)
    return
  }

  // 1) 施法者腳下像素魔法陣（幾乎所有法術開場都先旋轉亮起！）
  if (sigil && preset !== 'time_stop' && preset !== 'astral_cataclysm') {
    const castA = t < 0.14 ? t / 0.14 : t < 0.58 ? 1 : Math.max(0, (0.78 - t) / 0.2)
    const castR = unitR * (0.72 + 0.28 * easeOutCubic(t / 0.2)) * (spec.grand ? 1.25 : 1)
    drawSigil(ctx, sigil, fx, fy + unitR * 0.18, castR, t * 2.8, castA * 0.92, primary, 0.68)
  }

  // 2) 分法術原型專屬高光演出
  if (preset === 'fire_bolt' || preset === 'ice_knife') {
    const hitT = 0.42
    const tgt = tgts[0]!
    if (t <= hitT) {
      const u = easeInQuad(t / hitT)
      const bx = fx + (tgt.x - fx) * u
      const by = fy + (tgt.y - fy) * u
      // 曳光尾跡
      const tailU = Math.max(0, u - 0.22)
      const tx = fx + (tgt.x - fx) * tailU
      const ty = fy + (tgt.y - fy) * tailU
      drawBoltPolyline(ctx, [{ x: tx, y: ty }, { x: bx, y: by }], primary, core, preset === 'ice_knife' ? 4.5 : 6, 0.95)
      drawGlowOrb(ctx, bx, by, unitR * 0.42, core, secondary, primary, 1)
      if (preset === 'ice_knife') {
        const ang = Math.atan2(tgt.y - fy, tgt.x - fx)
        ctx.save()
        ctx.translate(bx, by)
        ctx.rotate(ang)
        ctx.globalCompositeOperation = 'lighter'
        ctx.fillStyle = core
        ctx.beginPath()
        ctx.moveTo(16, 0)
        ctx.lineTo(-8, 6)
        ctx.lineTo(-4, 0)
        ctx.lineTo(-8, -6)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    } else {
      triggerShakeOnce(hitT)
      if (sp.particles.length === 0) {
        burstParticles(sp, tgt.x, tgt.y, preset === 'ice_knife' ? 30 : 28, hitT, {
          speedMin: 1.8,
          speedMax: 6.2,
          sizeMin: 3,
          sizeMax: 7.5,
          colors: [core, secondary, primary],
          lifeMin: 0.28,
          lifeMax: 0.54,
          shape: preset === 'ice_knife' ? 'diamond' : 'spark',
          gravity: preset === 'ice_knife' ? 0.05 : -0.02,
          drag: 0.93,
        })
      }
      const p = (t - hitT) / (1 - hitT)
      drawSigil(ctx, sigil, tgt.x, tgt.y + 6, unitR * (0.65 + p * 0.55), -t * 3.2, (1 - p) * 0.8, primary, 0.72)
      drawShockRing(ctx, tgt.x, tgt.y, unitR * (0.25 + easeOutCubic(p) * 1.15), 5 * (1 - p), secondary, (1 - p) * 0.95)
      drawGlowOrb(ctx, tgt.x, tgt.y, unitR * (0.9 * (1 - p * 0.65)), core, secondary, primary, (1 - p) * 0.95)
    }
  } else if (preset === 'fireball') {
    const hitT = 0.36
    if (t <= hitT) {
      const u = t / hitT
      const arcH = Math.sin(u * Math.PI) * unitR * 1.55
      const bx = fx + (cx - fx) * u
      const by = fy + (cy - fy) * u - arcH
      drawGlowOrb(ctx, bx, by, unitR * (0.55 + u * 0.22), core, secondary, primary, 1)
      drawShockRing(ctx, bx, by, unitR * 0.38, 3, secondary, 0.8, 1)
      // 飛行沿途火星
      if (Math.floor(t * 60) % 2 === 0) {
        burstParticles(sp, bx, by, 2, t, {
          speedMin: 0.4,
          speedMax: 1.8,
          sizeMin: 2.5,
          sizeMax: 5.5,
          colors: [secondary, primary, core],
          lifeMin: 0.16,
          lifeMax: 0.3,
          shape: 'circle',
          drag: 0.94,
        })
      }
    } else {
      triggerShakeOnce(hitT)
      if (!sp.meteors.length) {
        sp.meteors.push({ tx: cx, ty: cy, sx: cx, sy: cy, startT: hitT, hitT, size: unitR, exploded: true })
        burstParticles(sp, cx, cy, 52, hitT, {
          speedMin: 2.4,
          speedMax: 8.8,
          sizeMin: 3.5,
          sizeMax: 9,
          colors: [core, secondary, primary, '#ff3b14'],
          lifeMin: 0.3,
          lifeMax: 0.62,
          shape: 'spark',
          gravity: -0.025,
          drag: 0.93,
        })
        burstParticles(sp, cx, cy, 24, hitT, {
          speedMin: 1.2,
          speedMax: 4.5,
          sizeMin: 10,
          sizeMax: 24,
          colors: ['rgba(255,100,28,0.65)', 'rgba(255,190,65,0.55)', 'rgba(180,40,12,0.45)'],
          lifeMin: 0.38,
          lifeMax: 0.64,
          shape: 'smoke',
          gravity: -0.04,
          drag: 0.94,
        })
      }
      const p = (t - hitT) / (1 - hitT)
      const blastR = unitR * (1.75 + (tgts.length > 1 ? 0.55 : 0)) * critBoost
      drawSigil(ctx, 'flame', cx, cy + 8, blastR * (0.65 + easeOutCubic(p) * 0.55), t * 2.4, (1 - p) * 0.92, primary, 0.72)
      drawGlowOrb(ctx, cx, cy, blastR * (1.15 - p * 0.35), core, secondary, primary, Math.pow(1 - p, 0.75))
      drawShockRing(ctx, cx, cy, blastR * easeOutCubic(p) * 1.25, 8 * (1 - p), secondary, (1 - p) * 0.98)
      drawShockRing(ctx, cx, cy, blastR * easeOutCubic(Math.max(0, p - 0.1)) * 0.95, 5 * (1 - p), primary, (1 - p) * 0.85)
    }
  } else if (preset === 'flame_cone') {
    triggerShakeOnce(0.18)
    const aimAng = Math.atan2(cy - fy, cx - fx)
    const coneLen = unitR * 3.1
    const a = t < 0.15 ? t / 0.15 : Math.max(0, (0.85 - t) / 0.7)
    ctx.save()
    ctx.translate(fx, fy)
    ctx.rotate(aimAng)
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = a * 0.65
    const g = ctx.createRadialGradient(0, 0, 8, 0, 0, coneLen)
    g.addColorStop(0, core)
    g.addColorStop(0.35, secondary)
    g.addColorStop(0.75, primary)
    g.addColorStop(1, 'rgba(255,60,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, coneLen * easeOutCubic(Math.min(1, t / 0.35)), -0.46, 0.46)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  } else if (preset === 'meteor_swarm') {
    const fieldR = unitR * 2.35
    const fieldA = t < 0.15 ? t / 0.15 : Math.max(0, (0.95 - t) / 0.35)
    drawSigil(ctx, 'flame', cx, cy + 8, fieldR, -t * 1.8, fieldA * 0.85, primary, 0.7)

    for (const m of sp.meteors) {
      if (t >= m.startT && t <= m.hitT) {
        const u = easeInQuad((t - m.startT) / (m.hitT - m.startT))
        const mx = m.sx + (m.tx - m.sx) * u
        const my = m.sy + (m.ty - m.sy) * u
        // 目標警示小火環
        drawShockRing(ctx, m.tx, m.ty + 6, m.size * (1.5 - u * 0.7), 2.5, primary, 0.7 * u)
        // 灼熱隕石尾跡＋核心
        const tailU = Math.max(0, u - 0.32)
        const tx = m.sx + (m.tx - m.sx) * tailU
        const ty = m.sy + (m.ty - m.sy) * tailU
        drawBoltPolyline(ctx, [{ x: tx, y: ty }, { x: mx, y: my }], primary, core, m.size * 0.45, 0.92)
        drawGlowOrb(ctx, mx, my, m.size * 1.15, core, secondary, primary, 1)
      } else if (t > m.hitT) {
        if (!m.exploded) {
          m.exploded = true
          emit('shake', spec.shakePx * 0.85)
          burstParticles(sp, m.tx, m.ty, 26, t, {
            speedMin: 2.2,
            speedMax: 7.5,
            sizeMin: 3,
            sizeMax: 8,
            colors: [core, secondary, primary, '#dc2626'],
            lifeMin: 0.25,
            lifeMax: 0.48,
            shape: 'spark',
            gravity: 0.04,
            drag: 0.93,
          })
        }
        const p = clamp((t - m.hitT) / 0.42, 0, 1)
        if (p < 1) {
          drawGlowOrb(ctx, m.tx, m.ty, m.size * 2.2 * (1 - p * 0.3), core, secondary, primary, (1 - p) * 0.95)
          drawShockRing(ctx, m.tx, m.ty + 4, m.size * (0.6 + easeOutCubic(p) * 2.5), 7 * (1 - p), secondary, (1 - p) * 0.95)
        }
      }
    }
  } else if (preset === 'frost_beam') {
    const tgt = tgts[0]!
    const beamA = t < 0.14 ? t / 0.14 : t < 0.56 ? 1 : Math.max(0, (0.78 - t) / 0.22)
    if (beamA > 0) {
      triggerShakeOnce(0.18)
      const u = Math.min(1, t / 0.18)
      const ex = fx + (tgt.x - fx) * u
      const ey = fy + (tgt.y - fy) * u
      drawBoltPolyline(ctx, [{ x: fx, y: fy }, { x: ex, y: ey }], primary, core, 6.5, beamA)
      if (u >= 1 && sp.particles.length === 0) {
        burstParticles(sp, tgt.x, tgt.y, 32, t, {
          speedMin: 1.5,
          speedMax: 5.5,
          sizeMin: 3.5,
          sizeMax: 8,
          colors: [core, secondary, primary],
          lifeMin: 0.32,
          lifeMax: 0.62,
          shape: 'diamond',
          gravity: 0.03,
          drag: 0.93,
        })
      }
      if (u >= 1) {
        drawSigil(ctx, 'frost', tgt.x, tgt.y + 6, unitR * 0.95, t * 2.2, beamA * 0.9, primary, 0.72)
        drawGlowOrb(ctx, tgt.x, tgt.y, unitR * 0.85, core, secondary, primary, beamA * 0.85)
      }
    }
  } else if (preset === 'blizzard_storm' || preset === 'cone_of_cold') {
    triggerShakeOnce(0.24)
    const fieldR = unitR * (preset === 'blizzard_storm' ? 2.4 : 1.75)
    const fieldA = t < 0.14 ? t / 0.14 : Math.max(0, (0.96 - t) / 0.34)
    drawSigil(ctx, 'frost', cx, cy + 8, fieldR, t * 1.9, fieldA * 0.88, primary, 0.72)

    if (preset === 'cone_of_cold') {
      const aimAng = Math.atan2(cy - fy, cx - fx)
      ctx.save()
      ctx.translate(fx, fy)
      ctx.rotate(aimAng)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = fieldA * 0.52
      const g = ctx.createRadialGradient(0, 0, 8, 0, 0, unitR * 3.5)
      g.addColorStop(0, core)
      g.addColorStop(0.4, secondary)
      g.addColorStop(0.8, primary)
      g.addColorStop(1, 'rgba(80,200,255,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.arc(0, 0, unitR * 3.5 * easeOutCubic(Math.min(1, t / 0.3)), -0.48, 0.48)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }

    for (const sh of sp.meteors) {
      if (t >= sh.startT && t <= sh.hitT) {
        const u = (t - sh.startT) / (sh.hitT - sh.startT)
        const sx = sh.sx + (sh.tx - sh.sx) * u
        const sy = sh.sy + (sh.ty - sh.sy) * u
        const ang = Math.atan2(sh.ty - sh.sy, sh.tx - sh.sx)
        ctx.save()
        ctx.translate(sx, sy)
        ctx.rotate(ang)
        ctx.globalCompositeOperation = 'lighter'
        ctx.fillStyle = core
        ctx.strokeStyle = primary
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.moveTo(sh.size * 1.4, 0)
        ctx.lineTo(-sh.size * 0.7, sh.size * 0.38)
        ctx.lineTo(-sh.size * 0.35, 0)
        ctx.lineTo(-sh.size * 0.7, -sh.size * 0.38)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      } else if (t > sh.hitT) {
        if (!sh.exploded) {
          sh.exploded = true
          burstParticles(sp, sh.tx, sh.ty, 5, t, {
            speedMin: 1.0,
            speedMax: 3.4,
            sizeMin: 2.5,
            sizeMax: 5.5,
            colors: [core, secondary, primary],
            lifeMin: 0.22,
            lifeMax: 0.4,
            shape: 'diamond',
            drag: 0.92,
          })
        }
        const p = clamp((t - sh.hitT) / 0.32, 0, 1)
        if (p < 1) {
          drawShockRing(ctx, sh.tx, sh.ty + 3, sh.size * (0.8 + p * 2.2), 2.5 * (1 - p), secondary, (1 - p) * 0.75)
        }
      }
    }
  } else if (preset === 'lightning_bolt' || preset === 'chain_lightning' || preset === 'shocking_grasp') {
    triggerShakeOnce(0.14)
    // 每 48ms 重算一次分形閃電，呈現真實高頻高壓閃爍！
    const tickIdx = Math.floor(t * 18)
    if (tickIdx !== sp.lastBoltRefresh) {
      sp.lastBoltRefresh = tickIdx
      sp.bolts = []
      if (preset === 'chain_lightning') {
        const sorted = [...tgts].sort((a, b) => Math.hypot(a.x - fx, a.y - fy) - Math.hypot(b.x - fx, b.y - fy))
        let prev = { x: fx, y: fy }
        sorted.forEach((pt, idx) => {
          const st = 0.06 + idx * 0.1
          const b = buildFractalBolt(prev.x, prev.y, pt.x, pt.y, sp.seed + tickIdx * 41 + idx * 17, 0.24, 4)
          sp.bolts.push({ ...b, startT: st, endT: Math.min(0.92, st + 0.48), width: Math.max(3, 5.2 - idx * 0.5) })
          prev = pt
        })
      } else if (preset === 'lightning_bolt') {
        const farthest = tgts.reduce((best, p) => (Math.hypot(p.x - fx, p.y - fy) > Math.hypot(best.x - fx, best.y - fy) ? p : best), tgts[0]!)
        for (let k = 0; k < 2; k++) {
          const b = buildFractalBolt(fx, fy, farthest.x, farthest.y, sp.seed + tickIdx * 37 + k * 71, 0.18 + k * 0.06, 4)
          sp.bolts.push({ ...b, startT: 0.06, endT: 0.76, width: k === 0 ? 5.6 : 2.6 })
        }
      } else {
        const tgt = tgts[0]!
        for (let k = 0; k < 3; k++) {
          const b = buildFractalBolt(fx, fy, tgt.x, tgt.y, sp.seed + tickIdx * 29 + k * 53, 0.34, 3)
          sp.bolts.push({ ...b, startT: 0.05, endT: 0.72, width: 3.4 })
        }
      }
    }

    if (sp.particles.length === 0 && t > 0.14) {
      for (const pt of tgts) {
        burstParticles(sp, pt.x, pt.y, 18, t, {
          speedMin: 2.0,
          speedMax: 6.5,
          sizeMin: 2.5,
          sizeMax: 6,
          colors: [core, primary, secondary],
          lifeMin: 0.24,
          lifeMax: 0.5,
          shape: 'spark',
          drag: 0.91,
        })
      }
    }

    for (const b of sp.bolts) {
      if (t < b.startT || t > b.endT) continue
      const p = (t - b.startT) / (b.endT - b.startT)
      const a = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 0.65)
      drawBoltPolyline(ctx, b.pts, primary, core, b.width, a)
      for (const br of b.branches) drawBoltPolyline(ctx, br, secondary, core, b.width * 0.45, a * 0.75)
      const endPt = b.pts[b.pts.length - 1]!
      drawGlowOrb(ctx, endPt.x, endPt.y, unitR * 0.78, core, primary, secondary, a * 0.9)
      drawSigil(ctx, 'thunder', endPt.x, endPt.y + 6, unitR * 0.78, -t * 4.5, a * 0.75, primary, 0.72)
    }
  } else if (preset === 'sonic_wave') {
    triggerShakeOnce(0.16)
    const originX = tgts.length > 1 && Math.hypot(cx - fx, cy - fy) < unitR * 2.2 ? fx : cx
    const originY = tgts.length > 1 && Math.hypot(cx - fx, cy - fy) < unitR * 2.2 ? fy : cy
    for (let k = 0; k < 4; k++) {
      const p = clamp((t - k * 0.08) / 0.65, 0, 1)
      if (p <= 0 || p >= 1) continue
      const r = unitR * (0.35 + easeOutCubic(p) * 2.65)
      drawShockRing(ctx, originX, originY, r, (7 - k) * (1 - p), k % 2 === 0 ? core : primary, (1 - p) * 0.92, 0.78)
    }
    drawGlowOrb(ctx, originX, originY, unitR * 1.15 * (1 - t), core, secondary, primary, Math.max(0, 1 - t * 1.6))
  } else if (preset === 'magic_missile' || preset === 'scorching_ray') {
    for (const m of sp.missiles) {
      if (t >= m.startT && t <= m.hitT) {
        const u = (t - m.startT) / (m.hitT - m.startT)
        const sample = (s: number) => {
          const inv = 1 - s
          return {
            x: inv * inv * fx + 2 * inv * s * m.cx + s * s * m.tx,
            y: inv * inv * fy + 2 * inv * s * m.cy + s * s * m.ty,
          }
        }
        const trail: { x: number; y: number }[] = []
        for (let k = 0; k <= 8; k++) {
          const su = Math.max(0, u - (8 - k) * 0.032)
          trail.push(sample(su))
        }
        drawBoltPolyline(ctx, trail, primary, core, preset === 'scorching_ray' ? 4.2 : 3.6, 0.95)
        const head = trail[trail.length - 1]!
        drawGlowOrb(ctx, head.x, head.y, unitR * 0.32, core, secondary, primary, 1)
      } else if (t > m.hitT) {
        if (!m.exploded) {
          m.exploded = true
          triggerShakeOnce(m.hitT)
          burstParticles(sp, m.tx, m.ty, 14, t, {
            speedMin: 1.6,
            speedMax: 5.0,
            sizeMin: 2.5,
            sizeMax: 6,
            colors: [core, secondary, primary],
            lifeMin: 0.24,
            lifeMax: 0.44,
            shape: preset === 'magic_missile' ? 'diamond' : 'spark',
            drag: 0.92,
          })
        }
        const p = clamp((t - m.hitT) / 0.34, 0, 1)
        if (p < 1) {
          drawGlowOrb(ctx, m.tx, m.ty, unitR * 0.65 * (1 - p * 0.5), core, secondary, primary, (1 - p) * 0.95)
          drawShockRing(ctx, m.tx, m.ty, unitR * (0.2 + easeOutCubic(p) * 0.85), 4 * (1 - p), secondary, (1 - p) * 0.9)
        }
      }
    }
  } else if (preset === 'disintegrate') {
    const tgt = tgts[0]!
    triggerShakeOnce(0.18)
    const beamA = t < 0.12 ? t / 0.12 : t < 0.54 ? 1 : Math.max(0, (0.72 - t) / 0.18)
    if (beamA > 0) {
      drawBoltPolyline(ctx, [{ x: fx, y: fy }, { x: tgt.x, y: tgt.y }], primary, core, 6.2 + Math.sin(t * 70) * 1.4, beamA)
      drawGlowOrb(ctx, tgt.x, tgt.y, unitR * 0.9, core, secondary, primary, beamA)
    }
    if (sp.particles.length === 0 && t >= 0.2) {
      // 標誌性「解離化灰」：大量向上飄散的翠綠像素方塊！
      burstParticles(sp, tgt.x, tgt.y, 46, t, {
        speedMin: 0.8,
        speedMax: 4.2,
        sizeMin: 3.5,
        sizeMax: 7.5,
        colors: [primary, secondary, core, '#10b981'],
        lifeMin: 0.4,
        lifeMax: 0.78,
        shape: 'square',
        gravity: -0.075,
        drag: 0.95,
      })
    }
    const p = clamp((t - 0.18) / 0.75, 0, 1)
    if (p > 0) {
      drawSigil(ctx, 'arcane', tgt.x, tgt.y + 6, unitR * (1.1 - p * 0.35), t * 3.5, (1 - p) * 0.88, primary, 0.72)
    }
  } else if (preset === 'sunburst' || preset === 'holy_heal') {
    triggerShakeOnce(0.22)
    const isHeal = preset === 'holy_heal'
    const targets = isHeal ? tgts : [({ x: cx, y: cy })]
    for (const pt of targets) {
      const p = clamp(t / 0.92, 0, 1)
      const colA = t < 0.18 ? t / 0.18 : Math.max(0, (0.86 - t) / 0.68)
      const beamW = unitR * (isHeal ? 0.95 : 1.9) * (0.7 + 0.3 * Math.sin(p * Math.PI))
      // 天降神聖光柱
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = colA * 0.75
      const g = ctx.createLinearGradient(pt.x - beamW, 0, pt.x + beamW, 0)
      g.addColorStop(0, 'rgba(0,0,0,0)')
      g.addColorStop(0.28, primary)
      g.addColorStop(0.5, core)
      g.addColorStop(0.72, primary)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(pt.x - beamW, 0, beamW * 2, pt.y + unitR * 0.3)
      ctx.restore()

      drawSigil(ctx, 'flame', pt.x, pt.y + 8, unitR * (isHeal ? 1.1 : 2.15), t * 2.1, colA * 0.92, primary, 0.7)
      drawGlowOrb(ctx, pt.x, pt.y, unitR * (isHeal ? 1.0 : 2.0), core, secondary, primary, colA * 0.9)
      drawShockRing(ctx, pt.x, pt.y + 4, unitR * (0.4 + easeOutCubic(p) * (isHeal ? 1.2 : 2.4)), 6 * (1 - p), secondary, (1 - p) * 0.9)
    }
    if (!isHeal && sp.particles.length === 0 && t > 0.16) {
      burstParticles(sp, cx, cy, 42, t, {
        speedMin: 2.2,
        speedMax: 7.4,
        sizeMin: 3.5,
        sizeMax: 8,
        colors: [core, secondary, primary],
        lifeMin: 0.35,
        lifeMax: 0.68,
        shape: 'diamond',
        drag: 0.93,
      })
    }
  } else if (preset === 'poison_cloud') {
    const hitT = 0.28
    if (t < hitT) {
      const u = t / hitT
      const bx = fx + (cx - fx) * u
      const by = fy + (cy - fy) * u - Math.sin(u * Math.PI) * unitR * 0.8
      drawGlowOrb(ctx, bx, by, unitR * 0.38, core, secondary, primary, 0.95)
    } else {
      triggerShakeOnce(hitT)
      const p = (t - hitT) / (1 - hitT)
      for (const pt of tgts) {
        drawShockRing(ctx, pt.x, pt.y + 6, unitR * (0.4 + easeOutCubic(p) * 1.15), 4 * (1 - p), primary, (1 - p) * 0.78)
      }
    }
  } else if (preset === 'psychic_mind') {
    triggerShakeOnce(0.2)
    for (const pt of tgts) {
      for (let k = 0; k < 3; k++) {
        const p = clamp((t - k * 0.12) / 0.65, 0, 1)
        if (p <= 0 || p >= 1) continue
        drawShockRing(ctx, pt.x, pt.y, unitR * (0.25 + easeOutCubic(p) * 1.35), 4.5 * (1 - p), k % 2 === 0 ? primary : secondary, (1 - p) * 0.92, 0.85)
      }
      drawSigil(ctx, 'arcane', pt.x, pt.y, unitR * 0.9, -t * 3.0, Math.sin(t * Math.PI) * 0.85, primary, 0.85)
    }
  } else if (preset === 'power_word') {
    triggerShakeOnce(0.32)
    for (const pt of tgts) {
      const p = clamp(t / 0.92, 0, 1)
      // 真言法陣由大驟縮鎖死目標！
      const shrinkR = unitR * (1.85 - easeOutCubic(Math.min(1, p / 0.45)) * 0.75)
      const a = p < 0.7 ? 0.95 : Math.max(0, (1 - p) / 0.3)
      drawSigil(ctx, 'thunder', pt.x, pt.y + 6, shrinkR, t * 3.4, a, primary, 0.72)
      drawSigil(ctx, 'arcane', pt.x, pt.y - 6, shrinkR * 0.76, -t * 2.8, a * 0.8, secondary, 0.72)
      if (p > 0.3 && p < 0.75) {
        const flash = 1 - Math.abs((p - 0.45) / 0.3)
        drawGlowOrb(ctx, pt.x, pt.y, unitR * 1.35, core, primary, secondary, flash * 0.9)
      }
    }
  } else if (preset === 'arcane_shield') {
    for (const pt of tgts) {
      const a = t < 0.2 ? t / 0.2 : Math.max(0, (0.95 - t) / 0.5)
      const r = unitR * (0.75 + 0.18 * easeOutCubic(Math.min(1, t / 0.3)))
      drawSigil(ctx, 'arcane', pt.x, pt.y + unitR * 0.2, r * 1.15, t * 2.2, a * 0.88, primary, 0.65)
      // 六邊形發光奧術護盾穹頂
      ctx.save()
      ctx.translate(pt.x, pt.y - 2)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = a * 0.88
      ctx.strokeStyle = primary
      ctx.fillStyle = 'rgba(96, 165, 250, 0.18)'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 - Math.PI / 6 + t * 0.45
        const hx = Math.cos(ang) * r
        const hy = Math.sin(ang) * r
        if (i === 0) ctx.moveTo(hx, hy)
        else ctx.lineTo(hx, hy)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  } else if (preset === 'teleport_blink') {
    const dest = tgts[0]!
    const a1 = Math.max(0, 1 - t * 2.1)
    const a2 = t > 0.2 ? Math.max(0, 1 - (t - 0.2) * 1.35) : 0
    if (a1 > 0) {
      drawSigil(ctx, 'arcane', fx, fy + 6, unitR * (1.15 * a1 + 0.2), t * 6, a1, primary, 0.72)
      drawGlowOrb(ctx, fx, fy, unitR * 0.9 * a1, core, secondary, primary, a1)
    }
    if (Math.hypot(dest.x - fx, dest.y - fy) > 6 && t > 0.12 && t < 0.65) {
      const trA = Math.sin(((t - 0.12) / 0.53) * Math.PI)
      drawBoltPolyline(ctx, [{ x: fx, y: fy }, { x: dest.x, y: dest.y }], secondary, core, 3.2, trA * 0.85)
    }
    if (a2 > 0) {
      drawSigil(ctx, 'arcane', dest.x, dest.y + 6, unitR * (0.45 + (1 - a2) * 0.85), -t * 5, a2, secondary, 0.72)
      drawGlowOrb(ctx, dest.x, dest.y, unitR * 1.05 * a2, core, secondary, primary, a2)
    }
  } else if (preset === 'time_stop') {
    triggerShakeOnce(0.2)
    const mx = W * 0.5
    const my = H * 0.5
    const R = Math.min(W, H) * 0.44
    const a = t < 0.15 ? t / 0.15 : t < 0.72 ? 1 : Math.max(0, (1 - t) / 0.28)
    // 全屏鎏金時鐘魔法陣
    drawSigil(ctx, 'arcane', mx, my, R * (0.75 + 0.25 * easeOutCubic(t / 0.3)), t * 0.8, a * 0.72, primary, 1)
    drawShockRing(ctx, mx, my, R * 1.45 * easeOutCubic(t), 5 * (1 - t), secondary, a * 0.85, 1)

    // 旋轉並戛然而止的時鐘指針與十二刻度
    ctx.save()
    ctx.translate(mx, my)
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = a * 0.92
    ctx.strokeStyle = primary
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.arc(0, 0, R * 0.78, 0, Math.PI * 2)
    ctx.stroke()
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6
      ctx.beginPath()
      ctx.moveTo(Math.cos(ang) * R * 0.68, Math.sin(ang) * R * 0.68)
      ctx.lineTo(Math.cos(ang) * R * 0.78, Math.sin(ang) * R * 0.78)
      ctx.stroke()
    }
    const spin = Math.min(t / 0.42, 1)
    const handAng1 = -Math.PI / 2 + easeOutCubic(spin) * Math.PI * 3.5
    const handAng2 = -Math.PI / 2 + easeOutCubic(spin) * Math.PI * 0.65
    ctx.strokeStyle = core
    ctx.lineWidth = 3.6
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(handAng1) * R * 0.62, Math.sin(handAng1) * R * 0.62)
    ctx.stroke()
    ctx.lineWidth = 4.6
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(handAng2) * R * 0.42, Math.sin(handAng2) * R * 0.42)
    ctx.stroke()
    ctx.restore()
  } else if (preset === 'astral_cataclysm') {
    // 神話終極法術：雙層逆旋星辰大陣＋多道天墜星隕光柱連環轟炸！
    const mx = W * 0.52
    const my = H * 0.5
    const grandR = Math.min(W, H) * 0.46
    const grandA = t < 0.14 ? t / 0.14 : t < 0.76 ? 1 : Math.max(0, (1 - t) / 0.24)
    drawSigil(ctx, 'arcane', mx, my, grandR, t * 1.4, grandA * 0.85, primary, 0.78)
    drawSigil(ctx, 'flame', mx, my, grandR * 0.68, -t * 2.1, grandA * 0.75, secondary, 0.78)

    for (const m of sp.meteors) {
      if (t >= m.startT) {
        const p = clamp((t - m.startT) / 0.46, 0, 1)
        if (!m.exploded && t >= m.hitT) {
          m.exploded = true
          emit('shake', spec.shakePx * 0.9)
          burstParticles(sp, m.tx, m.ty, 22, t, {
            speedMin: 2.2,
            speedMax: 7.5,
            sizeMin: 3,
            sizeMax: 7.5,
            colors: [core, primary, secondary, '#ffd966'],
            lifeMin: 0.26,
            lifeMax: 0.52,
            shape: 'diamond',
            drag: 0.93,
          })
        }
        if (p < 1) {
          const bw = m.size * 0.72 * (1 - p * 0.55)
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          ctx.globalAlpha = (1 - p) * 0.92
          const g = ctx.createLinearGradient(m.tx - bw, 0, m.tx + bw, 0)
          g.addColorStop(0, 'rgba(0,0,0,0)')
          g.addColorStop(0.25, primary)
          g.addColorStop(0.5, core)
          g.addColorStop(0.75, secondary)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g
          ctx.fillRect(m.tx - bw, 0, bw * 2, m.ty + 18)
          ctx.restore()
          drawGlowOrb(ctx, m.tx, m.ty, m.size * 1.65 * (1 - p * 0.3), core, primary, secondary, 1 - p)
          drawShockRing(ctx, m.tx, m.ty + 4, m.size * (0.4 + easeOutCubic(p) * 2.2), 6 * (1 - p), secondary, 1 - p)
        }
      }
    }
  } else if (preset === 'summon_circle') {
    // 世界首領召喚法陣：施法者連結魔力導束 + 每個增援落點雙層旋轉召喚門與衝天靈光柱！
    triggerShakeOnce(0.28)
    const auraA = t < 0.18 ? t / 0.18 : t < 0.78 ? 1 : Math.max(0, (1 - t) / 0.22)
    drawSigil(ctx, spec.sigil, fx, fy + 6, unitR * 1.15, t * 3.5, auraA * 0.85, primary, 0.72)
    for (const b of sp.bolts) {
      if (t >= b.startT && t <= b.endT) {
        const bp = (t - b.startT) / (b.endT - b.startT)
        drawBoltPolyline(ctx, b.pts, primary, core, b.width, Math.sin(bp * Math.PI) * 0.85)
      }
    }
    if (t >= 0.32 && !(sp.burstFlags?.summon_burst)) {
      ;(sp.burstFlags ??= {}).summon_burst = true
      for (const pt of tgts) {
        burstParticles(sp, pt.x, pt.y, 18, t, {
          speedMin: 1.4,
          speedMax: 4.8,
          sizeMin: 2.5,
          sizeMax: 6,
          colors: [core, primary, secondary],
          lifeMin: 0.28,
          lifeMax: 0.54,
          shape: 'diamond',
          gravity: -0.06,
          drag: 0.94,
        })
      }
    }
    for (const pt of tgts) {
      const expand = easeOutCubic(clamp(t / 0.45, 0, 1))
      const r = unitR * (0.35 + expand * 1.05)
      drawSigil(ctx, spec.sigil, pt.x, pt.y + 8, r, -t * 4.2, auraA * 0.95, primary, 0.68)
      drawSigil(ctx, 'arcane', pt.x, pt.y + 8, r * 0.68, t * 5.2, auraA * 0.8, secondary, 0.68)
      const colW = unitR * 0.56 * (1 - clamp((t - 0.35) / 0.65, 0, 1) * 0.6)
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = auraA * 0.72
      const g = ctx.createLinearGradient(pt.x - colW, 0, pt.x + colW, 0)
      g.addColorStop(0, 'rgba(0,0,0,0)')
      g.addColorStop(0.28, primary)
      g.addColorStop(0.5, core)
      g.addColorStop(0.72, secondary)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(pt.x - colW, Math.max(0, pt.y - H * 0.48), colW * 2, H * 0.5)
      ctx.restore()
      drawShockRing(ctx, pt.x, pt.y + 6, unitR * (0.25 + easeOutCubic(t) * 1.45), 4.5 * (1 - t), secondary, auraA * 0.9, 0.68)
    }
  } else if (preset === 'blood_moon_nova') {
    // 猩紅血月狂宴：懸空血月光環 + 緋紅斬刃波紋 + 鮮血吸取流光回湧施法者！
    triggerShakeOnce(0.26)
    const moonA = t < 0.16 ? t / 0.16 : t < 0.74 ? 1 : Math.max(0, (1 - t) / 0.26)
    const mx = cx
    const my = Math.max(unitR * 1.1, cy - unitR * 0.9)
    drawGlowOrb(ctx, mx, my, unitR * 1.45, core, primary, secondary, moonA * 0.92)
    drawSigil(ctx, 'arcane', cx, cy + 6, unitR * 2.1, -t * 2.2, moonA * 0.78, primary, 0.72)
    for (let k = 0; k < 3; k++) {
      const rp = clamp((t - k * 0.12) / 0.62, 0, 1)
      if (rp > 0 && rp < 1) {
        drawShockRing(ctx, cx, cy, unitR * (0.4 + easeOutCubic(rp) * 2.8), 6 * (1 - rp), k % 2 === 0 ? primary : secondary, (1 - rp) * 0.95, 0.74)
      }
    }
    if (t >= 0.28 && !(sp.burstFlags?.blood_burst)) {
      ;(sp.burstFlags ??= {}).blood_burst = true
      for (const pt of tgts) {
        burstParticles(sp, pt.x, pt.y, 18, t, {
          speedMin: 2.0,
          speedMax: 6.5,
          sizeMin: 3,
          sizeMax: 6.5,
          colors: [primary, secondary, core],
          lifeMin: 0.28,
          lifeMax: 0.56,
          shape: 'spark',
          drag: 0.93,
        })
      }
    }
    if (t > 0.34 && t < 0.92) {
      const spProg = clamp((t - 0.34) / 0.56, 0, 1)
      for (const pt of tgts) {
        const sx = pt.x + (fx - pt.x) * easeInQuad(spProg)
        const sy = pt.y + (fy - pt.y) * easeInQuad(spProg) - Math.sin(spProg * Math.PI) * unitR * 0.75
        drawGlowOrb(ctx, sx, sy, unitR * 0.38 * (1 - spProg * 0.35), core, primary, secondary, 1 - spProg * 0.4)
      }
    }
  } else if (preset === 'abyssal_vortex') {
    // 歸墟深淵漩渦：旋轉海淵法陣 + 內旋潮汐環 + 暴雷電弧！
    triggerShakeOnce(0.3)
    const a = t < 0.15 ? t / 0.15 : t < 0.78 ? 1 : Math.max(0, (1 - t) / 0.22)
    drawSigil(ctx, spec.sigil, cx, cy + 4, unitR * 2.25, t * 4.2, a * 0.88, primary, 0.7)
    drawSigil(ctx, 'thunder', cx, cy + 4, unitR * 1.4, -t * 5.8, a * 0.78, secondary, 0.7)
    for (let k = 0; k < 4; k++) {
      const p = (t * 1.8 + k * 0.25) % 1
      const r = unitR * (2.5 - easeOutCubic(p) * 2.1)
      drawShockRing(ctx, cx, cy + 4, r, 4.8 * (1 - p * 0.5), k % 2 === 0 ? primary : secondary, a * Math.sin(p * Math.PI), 0.7)
    }
    for (const b of sp.bolts) {
      if (t >= b.startT && t <= b.endT) {
        drawBoltPolyline(ctx, b.pts, secondary, core, b.width, a * 0.92)
        for (const br of b.branches) drawBoltPolyline(ctx, br, primary, core, b.width * 0.55, a * 0.75)
      }
    }
    if (t >= 0.3 && !(sp.burstFlags?.vortex_burst)) {
      ;(sp.burstFlags ??= {}).vortex_burst = true
      burstParticles(sp, cx, cy, 28, t, {
        speedMin: 1.8,
        speedMax: 6.2,
        sizeMin: 2.5,
        sizeMax: 6.5,
        colors: [core, primary, secondary],
        lifeMin: 0.3,
        lifeMax: 0.6,
        shape: 'circle',
        drag: 0.94,
      })
    }
  } else if (preset === 'emerald_thorn_eruption') {
    // 枯榮荊棘劇毒爆發：破土而出的翠綠荊棘尖刺 + 劇毒孢子衝擊環！
    triggerShakeOnce(0.26)
    const a = t < 0.14 ? t / 0.14 : t < 0.75 ? 1 : Math.max(0, (1 - t) / 0.25)
    for (const pt of tgts) {
      drawSigil(ctx, 'thunder', pt.x, pt.y + 8, unitR * 1.25, t * 2.8, a * 0.85, primary, 0.68)
      const spikeGrow = easeOutCubic(clamp(t / 0.38, 0, 1))
      ctx.save()
      ctx.translate(pt.x, pt.y + 6)
      ctx.globalAlpha = a * 0.92
      for (let i = 0; i < 6; i++) {
        const ang = -Math.PI + (i / 5) * Math.PI + (rand(sp.seed + i * 7.3) - 0.5) * 0.22
        const len = unitR * (0.95 + rand(sp.seed + i * 11.1) * 0.75) * spikeGrow
        const w = 5.5
        ctx.fillStyle = i % 2 === 0 ? primary : secondary
        ctx.strokeStyle = '#052e16'
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.moveTo(Math.cos(ang + Math.PI / 2) * w, Math.sin(ang + Math.PI / 2) * w)
        ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len)
        ctx.lineTo(Math.cos(ang - Math.PI / 2) * w, Math.sin(ang - Math.PI / 2) * w)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
      ctx.restore()
      drawShockRing(ctx, pt.x, pt.y + 6, unitR * (0.3 + easeOutCubic(t) * 1.75), 5 * (1 - t), secondary, a * 0.88, 0.7)
    }
    if (t >= 0.24 && !(sp.burstFlags?.thorn_burst)) {
      ;(sp.burstFlags ??= {}).thorn_burst = true
      for (const pt of tgts) {
        burstParticles(sp, pt.x, pt.y, 18, t, {
          speedMin: 1.5,
          speedMax: 5.5,
          sizeMin: 3,
          sizeMax: 7,
          colors: [primary, secondary, core, '#15803d'],
          lifeMin: 0.3,
          lifeMax: 0.6,
          shape: 'diamond',
          gravity: -0.04,
          drag: 0.94,
        })
      }
    }
  } else if (preset === 'solar_eclipse_cleave') {
    // 日蝕焚天斬：黑金日蝕環 + 橫掃戰場的巨型雙層烈焰月牙斬弧！
    triggerShakeOnce(0.28)
    const a = t < 0.14 ? t / 0.14 : t < 0.76 ? 1 : Math.max(0, (1 - t) / 0.24)
    drawSigil(ctx, 'flame', cx, cy + 4, unitR * 2.1, t * 2.5, a * 0.88, primary, 0.72)
    ctx.save()
    ctx.globalAlpha = a * 0.92
    drawGlowOrb(ctx, cx, cy - unitR * 0.45, unitR * 1.15, core, primary, secondary, a)
    ctx.fillStyle = 'rgba(15, 10, 20, 0.88)'
    ctx.beginPath()
    ctx.arc(cx, cy - unitR * 0.45, unitR * 0.44, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    const slashP = easeOutCubic(clamp((t - 0.12) / 0.48, 0, 1))
    const slashA = t > 0.12 && t < 0.82 ? Math.sin(clamp((t - 0.12) / 0.7, 0, 1) * Math.PI) : 0
    if (slashA > 0.02) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(1.35, 0.68)
      const startA = -Math.PI * 0.85
      const endA = startA + Math.PI * 1.55 * slashP
      ctx.lineCap = 'round'
      ctx.globalAlpha = slashA * 0.75
      ctx.strokeStyle = '#450a0a'
      ctx.lineWidth = unitR * 0.42
      ctx.beginPath()
      ctx.arc(0, 0, unitR * 1.65, startA, endA)
      ctx.stroke()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = slashA
      ctx.strokeStyle = primary
      ctx.lineWidth = unitR * 0.26
      ctx.beginPath()
      ctx.arc(0, 0, unitR * 1.65, startA, endA)
      ctx.stroke()
      ctx.strokeStyle = core
      ctx.lineWidth = unitR * 0.1
      ctx.beginPath()
      ctx.arc(0, 0, unitR * 1.65, startA, endA)
      ctx.stroke()
      ctx.restore()
    }
    drawShockRing(ctx, cx, cy + 6, unitR * (0.4 + easeOutCubic(t) * 2.6), 6.5 * (1 - t), primary, a * 0.9, 0.7)
    if (t >= 0.26 && !(sp.burstFlags?.eclipse_burst)) {
      ;(sp.burstFlags ??= {}).eclipse_burst = true
      burstParticles(sp, cx, cy, 32, t, {
        speedMin: 2.5,
        speedMax: 8.2,
        sizeMin: 3,
        sizeMax: 7.5,
        colors: [core, primary, secondary, '#fde047'],
        lifeMin: 0.26,
        lifeMax: 0.56,
        shape: 'spark',
        drag: 0.93,
      })
    }
  } else if (preset === 'draconic_cataclysm') {
    // 災龍天劫／巨像崩裂：雙重巨陣 + 連環元素天柱轟擊 + 全場震波！
    const grandR = Math.min(W, H) * 0.42
    const grandA = t < 0.14 ? t / 0.14 : t < 0.78 ? 1 : Math.max(0, (1 - t) / 0.22)
    drawSigil(ctx, spec.sigil, cx, cy + 4, grandR * 0.85, t * 2.2, grandA * 0.85, primary, 0.74)
    drawShockRing(ctx, cx, cy + 4, unitR * (0.4 + easeOutCubic(t) * 3.1), 7 * (1 - t), primary, grandA * 0.88, 0.72)
    for (const m of sp.meteors) {
      if (t >= m.startT) {
        const p = clamp((t - m.startT) / 0.45, 0, 1)
        if (!m.exploded && t >= m.hitT) {
          m.exploded = true
          emit('shake', spec.shakePx * 0.85)
          burstParticles(sp, m.tx, m.ty, 20, t, {
            speedMin: 2.0,
            speedMax: 7.2,
            sizeMin: 3,
            sizeMax: 7.5,
            colors: [core, primary, secondary],
            lifeMin: 0.25,
            lifeMax: 0.52,
            shape: 'spark',
            drag: 0.93,
          })
        }
        if (p < 1) {
          const bw = m.size * 0.7 * (1 - p * 0.52)
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          ctx.globalAlpha = (1 - p) * 0.92
          const g = ctx.createLinearGradient(m.tx - bw, 0, m.tx + bw, 0)
          g.addColorStop(0, 'rgba(0,0,0,0)')
          g.addColorStop(0.25, primary)
          g.addColorStop(0.5, core)
          g.addColorStop(0.75, secondary)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g
          ctx.fillRect(m.tx - bw, 0, bw * 2, m.ty + 18)
          ctx.restore()
          drawGlowOrb(ctx, m.tx, m.ty, m.size * 1.55 * (1 - p * 0.3), core, primary, secondary, 1 - p)
          drawShockRing(ctx, m.tx, m.ty + 4, m.size * (0.35 + easeOutCubic(p) * 2.1), 5.5 * (1 - p), secondary, 1 - p)
        }
      }
    }
  }

  // 3) 統一更新與繪製該法術的活躍粒子群
  updateAndDrawParticles(ctx, sp, t, dtSec)
}

function renderLoop(now: number) {
  const canvas = canvasRef.value
  if (!canvas || activeSpells.length === 0) {
    rafId = 0
    if (canvas) {
      const ctx = canvas.getContext('2d')
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
    }
    return
  }

  const cw = Math.max(1, canvas.clientWidth)
  const ch = Math.max(1, canvas.clientHeight)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const targetW = Math.round(cw * dpr)
  const targetH = Math.round(ch * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    rafId = 0
    return
  }

  const dtSec = Math.min(0.05, Math.max(0.004, (now - lastFrameMs) / 1000))
  lastFrameMs = now

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cw, ch)

  for (let i = activeSpells.length - 1; i >= 0; i--) {
    const sp = activeSpells[i]!
    const t = (now - sp.startMs) / sp.durationMs
    if (t >= 1) {
      activeSpells.splice(i, 1)
      continue
    }
    renderSpell(ctx, sp, cw, ch, clamp(t, 0, 1), dtSec)
  }

  ctx.restore()

  if (activeSpells.length > 0) {
    rafId = requestAnimationFrame(renderLoop)
  } else {
    rafId = 0
  }
}

onMounted(() => {
  if (typeof Image === 'undefined') return
  for (const [k, url] of Object.entries(SIGIL_URLS) as [SpellSigilKind, string][]) {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    sigilImages[k] = img
  }
})

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
  activeSpells.length = 0
})

defineExpose({ spawnSpell, spawnVfx: spawnSpell })
</script>

<template>
  <canvas ref="canvasRef" class="spell-vfx-canvas" aria-hidden="true" />
</template>

<style scoped>
.spell-vfx-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 6;
}
</style>

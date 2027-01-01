// 專屬高精 3D 爐火舌戰舞台引擎（Blender 烘焙質感 ×《爐石戰記》×《八方旅人》HD-2D 級視覺）
// - 電影級 3D 弧形全景繪景背景幕（Curved Diorama Backdrop），載入 5 大專屬奇幻油畫並支援日夜智慧分級調色與爐火光影互動
// - 雙層浮雕車削雕刻 3D 前景魔法辯論圓台（LatheGeometry 倒角＋高精石板/大理石/橡木紋 bumpMap＋古銅鎏金鑲邊＋律法發光符文環＋柔和無縫接地）
// - 舞台左右外沿精鑄 3D 鍛鐵雕花火盆／鎏金立式燭台（LatheGeometry＋多層漸層搖曳火苗＋即時暖色點光源動態打光）
// - 動態體積光柱（God Rays）＋ 96 顆柔和圓光漂浮氛圍光粒（微塵／火星／流螢）
// - 多段式流派實體粒子打擊（邏輯藍符文飛刃／威懾熔岩隕星／魅惑雙螺旋粉心／通用鎏金護盾穹頂／論點碎裂 3D 晶體爆破）＋ 鏡頭震屏／微距推進 ＋ 真實角色攻防受擊動作幀切換

import * as THREE from 'three'
import type { DebateVenueKind } from '@/engine/debate'
import { charSpriteUrl } from '@/components/ui/charSprites'
import { disposeObject3D, disposeRenderer } from '../worldmap/threeDispose'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

export type DebateActionStyle = 'logic' | 'intimidate' | 'charm' | 'neutral' | 'enemy'

export interface DebateArenaAnchors {
  leftHead: { x: number; y: number }
  leftFoot: { x: number; y: number }
  rightHead: { x: number; y: number }
  rightFoot: { x: number; y: number }
  spectators: Array<{ id: string; x: number; y: number }>
}

export interface DebateArena3DOptions {
  container: HTMLElement
  venueKind: DebateVenueKind
  isNight: boolean
  playerSpriteId: string
  enemySpriteId: string
  spectatorSprites: Array<{ id: string; spriteId: string; name: string }>
  onAnchors: (anchors: DebateArenaAnchors) => void
}

export interface DebateArena3DController {
  triggerAction: (side: 'player' | 'enemy', style: DebateActionStyle) => void
  triggerHit: (side: 'player' | 'enemy') => void
  setCharmWavering: (wavering: boolean) => void
  triggerArgBreak: (side: 'player' | 'enemy') => void
  triggerScreenShake: (intensity?: number, duration?: number, zoomPunch?: number) => void
  triggerBurst: (side: 'player' | 'enemy' | 'center', style?: DebateActionStyle | 'break', scale?: number) => void
  dispose: () => void
}

// ── 場地專屬光影、調色、材質與氛圍配置 ──
interface VenueVisualPreset {
  bgDay: number
  bgNight: number
  backdropTintDay: [number, number, number]
  backdropTintNight: [number, number, number]
  backdropWarmGlow: [number, number, number]
  nightPreserveWarmth: number
  hemiSkyDay: number
  hemiSkyNight: number
  hemiGround: number
  keyColorDay: number
  keyColorNight: number
  keyIntensityDay: number
  keyIntensityNight: number
  rimColor: number
  centerGlowColor: number
  centerGlowIntensity: number
  brazierStyle: 'brazier' | 'candelabra'
  brazierFlameTint: number
  rayColorDay: number
  rayColorNight: number
  rayOpacityDay: number
  rayOpacityNight: number
  rayAngle: number
  particleColorsDay: number[]
  particleColorsNight: number[]
  daisRimColor: number
  daisAccentColor: number
  runeIdleColor: number
}

const VENUE_PRESETS: Record<DebateVenueKind, VenueVisualPreset> = {
  plaza: {
    bgDay: 0x3b2c1d,
    bgNight: 0x0e1526,
    backdropTintDay: [1.08, 1.05, 1.0],
    backdropTintNight: [0.46, 0.56, 0.82],
    backdropWarmGlow: [1.18, 0.95, 0.68],
    nightPreserveWarmth: 0.72,
    hemiSkyDay: 0xfff1d6,
    hemiSkyNight: 0x6b89c9,
    hemiGround: 0x453120,
    keyColorDay: 0xffebc2,
    keyColorNight: 0x9bb8ff,
    keyIntensityDay: 1.55,
    keyIntensityNight: 0.88,
    rimColor: 0xffb866,
    centerGlowColor: 0xffd28a,
    centerGlowIntensity: 1.0,
    brazierStyle: 'brazier',
    brazierFlameTint: 0xff9a3c,
    rayColorDay: 0xffe4a0,
    rayColorNight: 0x8eb8ff,
    rayOpacityDay: 0.16,
    rayOpacityNight: 0.11,
    rayAngle: -0.28,
    particleColorsDay: [0xfff0b8, 0xffd27a, 0xffe9c7],
    particleColorsNight: [0xb4d4ff, 0xffd27a, 0xffe399],
    daisRimColor: 0xc99648,
    daisAccentColor: 0xe6be72,
    runeIdleColor: 0xf5cc76,
  },
  hall: {
    bgDay: 0x221711,
    bgNight: 0x130e14,
    backdropTintDay: [1.08, 1.04, 0.98],
    backdropTintNight: [0.68, 0.68, 0.84],
    backdropWarmGlow: [1.22, 1.0, 0.72],
    nightPreserveWarmth: 0.85,
    hemiSkyDay: 0xffe8c2,
    hemiSkyNight: 0x8a8fc4,
    hemiGround: 0x3d2419,
    keyColorDay: 0xffe2a8,
    keyColorNight: 0xc9beff,
    keyIntensityDay: 1.45,
    keyIntensityNight: 0.95,
    rimColor: 0xffc46b,
    centerGlowColor: 0xffd47a,
    centerGlowIntensity: 1.55,
    brazierStyle: 'candelabra',
    brazierFlameTint: 0xffc062,
    rayColorDay: 0xffe194,
    rayColorNight: 0xd4c2ff,
    rayOpacityDay: 0.19,
    rayOpacityNight: 0.12,
    rayAngle: 0.0,
    particleColorsDay: [0xffe79e, 0xffcc66, 0xfff5d6],
    particleColorsNight: [0xffd885, 0xd8c8ff, 0xffe9b0],
    daisRimColor: 0xd8a84e,
    daisAccentColor: 0xf4d484,
    runeIdleColor: 0xffd978,
  },
  tavern: {
    bgDay: 0x1f130b,
    bgNight: 0x160d07,
    backdropTintDay: [1.08, 1.03, 0.96],
    backdropTintNight: [0.92, 0.84, 0.78],
    backdropWarmGlow: [1.2, 0.92, 0.6],
    nightPreserveWarmth: 0.9,
    hemiSkyDay: 0xffd8a8,
    hemiSkyNight: 0xffbe82,
    hemiGround: 0x331c0e,
    keyColorDay: 0xffc682,
    keyColorNight: 0xffad63,
    keyIntensityDay: 1.32,
    keyIntensityNight: 1.08,
    rimColor: 0xff8a3b,
    centerGlowColor: 0xff8830,
    centerGlowIntensity: 2.35,
    brazierStyle: 'brazier',
    brazierFlameTint: 0xff882e,
    rayColorDay: 0xffca7a,
    rayColorNight: 0xffa652,
    rayOpacityDay: 0.13,
    rayOpacityNight: 0.11,
    rayAngle: 0.22,
    particleColorsDay: [0xffb454, 0xffd98a, 0xff7838],
    particleColorsNight: [0xff9d40, 0xffcf75, 0xff692b],
    daisRimColor: 0xb67e3c,
    daisAccentColor: 0xdba55b,
    runeIdleColor: 0xffba63,
  },
  market: {
    bgDay: 0x263442,
    bgNight: 0x0d1729,
    backdropTintDay: [1.09, 1.06, 1.01],
    backdropTintNight: [0.48, 0.59, 0.85],
    backdropWarmGlow: [1.22, 0.96, 0.66],
    nightPreserveWarmth: 0.78,
    hemiSkyDay: 0xffeed4,
    hemiSkyNight: 0x6c8ec9,
    hemiGround: 0x3a2e25,
    keyColorDay: 0xffe4b8,
    keyColorNight: 0x95baff,
    keyIntensityDay: 1.5,
    keyIntensityNight: 0.88,
    rimColor: 0xffb36b,
    centerGlowColor: 0xffc77a,
    centerGlowIntensity: 1.15,
    brazierStyle: 'brazier',
    brazierFlameTint: 0xff9f43,
    rayColorDay: 0xffe3a8,
    rayColorNight: 0x8fb8ff,
    rayOpacityDay: 0.16,
    rayOpacityNight: 0.11,
    rayAngle: -0.34,
    particleColorsDay: [0xfff2c2, 0xffd485, 0xb8ecff],
    particleColorsNight: [0xffd278, 0x9ecaff, 0xffe6a6],
    daisRimColor: 0xc2934e,
    daisAccentColor: 0xe3ba74,
    runeIdleColor: 0xf2c977,
  },
  camp: {
    bgDay: 0x161d2e,
    bgNight: 0x0b1020,
    backdropTintDay: [1.1, 1.04, 0.98],
    backdropTintNight: [0.96, 0.98, 1.06],
    backdropWarmGlow: [1.24, 0.92, 0.62],
    nightPreserveWarmth: 0.92,
    hemiSkyDay: 0x9ab0de,
    hemiSkyNight: 0x6f88c7,
    hemiGround: 0x2b1d14,
    keyColorDay: 0xbfd4ff,
    keyColorNight: 0x8fb0f5,
    keyIntensityDay: 1.05,
    keyIntensityNight: 0.85,
    rimColor: 0xff9340,
    centerGlowColor: 0xff8229,
    centerGlowIntensity: 2.55,
    brazierStyle: 'brazier',
    brazierFlameTint: 0xff8229,
    rayColorDay: 0xb6ceff,
    rayColorNight: 0x8eb2ff,
    rayOpacityDay: 0.12,
    rayOpacityNight: 0.13,
    rayAngle: 0.3,
    particleColorsDay: [0xffb44c, 0xffe48f, 0x96ffc8],
    particleColorsNight: [0xff9e3d, 0xffe480, 0x94ffb8],
    daisRimColor: 0x9e7d4b,
    daisAccentColor: 0xc9a362,
    runeIdleColor: 0xf7b95c,
  },
}

// ── 高精程序化紋理工具 ──
function makeCanvasTex(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts?: { srgb?: boolean; repeatX?: number; repeatY?: number },
): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d')!
  draw(ctx, width, height)
  const tex = new THREE.CanvasTexture(c)
  if (opts?.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace
  if ((opts?.repeatX ?? 1) > 1 || (opts?.repeatY ?? 1) > 1) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(opts?.repeatX ?? 1, opts?.repeatY ?? 1)
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
  }
  tex.needsUpdate = true
  return tex
}

function makeSoftGlowTex(innerHex = '#ffffff', midHex = '#ffdca0'): THREE.CanvasTexture {
  return makeCanvasTex(128, 128, (ctx, s) => {
    const cx = s / 2
    const g = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx)
    g.addColorStop(0, innerHex)
    g.addColorStop(0.24, midHex)
    g.addColorStop(0.55, midHex + '55')
    g.addColorStop(0.82, midHex + '14')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

function makeParticleBokehTex(): THREE.CanvasTexture {
  return makeCanvasTex(128, 128, (ctx, s) => {
    const cx = s / 2
    const g = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.22, 'rgba(255,255,255,0.92)')
    g.addColorStop(0.48, 'rgba(255,255,255,0.36)')
    g.addColorStop(0.78, 'rgba(255,255,255,0.08)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

function makeSoftShadowTex(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, s) => {
    const cx = s / 2
    const g = ctx.createRadialGradient(cx, cx, s * 0.04, cx, cx, cx * 0.86)
    g.addColorStop(0, 'rgba(8,5,3,0.62)')
    g.addColorStop(0.42, 'rgba(10,6,4,0.34)')
    g.addColorStop(0.72, 'rgba(10,6,4,0.09)')
    g.addColorStop(1, 'rgba(10,6,4,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

function makeDaisGroundSkirtTex(): THREE.CanvasTexture {
  return makeCanvasTex(512, 512, (ctx, s) => {
    const cx = s / 2
    const g = ctx.createRadialGradient(cx, cx, s * 0.28, cx, cx, cx)
    g.addColorStop(0, 'rgba(12,8,4,0.45)')
    g.addColorStop(0.56, 'rgba(12,8,4,0.68)')
    g.addColorStop(0.72, 'rgba(14,9,5,0.28)')
    g.addColorStop(0.9, 'rgba(16,10,6,0.05)')
    g.addColorStop(1, 'rgba(16,10,6,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

function makeGodRayTex(): THREE.CanvasTexture {
  return makeCanvasTex(256, 512, (ctx, w, h) => {
    // 水平柔和鐘形衰減＋垂直自然漸隱（零生硬矩形邊緣！）
    const img = ctx.createImageData(w, h)
    const d = img.data
    for (let y = 0; y < h; y++) {
      const v = y / (h - 1)
      const vertFade = Math.sin(Math.min(1, v * 1.12) * Math.PI) * Math.pow(1 - v, 0.55)
      for (let x = 0; x < w; x++) {
        const u = (x / (w - 1)) * 2 - 1
        const horiz = Math.exp(-u * u * 3.8)
        const streak = 0.78 + 0.22 * Math.sin(u * 14.0) * Math.exp(-u * u * 2.2)
        const a = Math.max(0, Math.min(1, horiz * vertFade * streak))
        const idx = (y * w + x) * 4
        d[idx] = 255
        d[idx + 1] = 250
        d[idx + 2] = 236
        d[idx + 3] = Math.round(a * 255)
      }
    }
    ctx.putImageData(img, 0, 0)
  })
}

function makeFlameTex(outerHex = '#ff5a14', midHex = '#ffae38', coreHex = '#fffbe0'): THREE.CanvasTexture {
  return makeCanvasTex(256, 384, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const cx = w * 0.5
    // 外焰淚滴漸層
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(cx, h * 0.05)
    ctx.bezierCurveTo(w * 0.78, h * 0.34, w * 0.92, h * 0.72, cx, h * 0.95)
    ctx.bezierCurveTo(w * 0.08, h * 0.72, w * 0.22, h * 0.34, cx, h * 0.05)
    ctx.closePath()
    const g1 = ctx.createRadialGradient(cx, h * 0.72, w * 0.04, cx, h * 0.62, w * 0.46)
    g1.addColorStop(0, coreHex)
    g1.addColorStop(0.28, midHex)
    g1.addColorStop(0.68, outerHex + 'aa')
    g1.addColorStop(1, outerHex + '00')
    ctx.fillStyle = g1
    ctx.fill()

    // 內核亮芯
    ctx.beginPath()
    ctx.moveTo(cx, h * 0.28)
    ctx.bezierCurveTo(w * 0.67, h * 0.52, w * 0.72, h * 0.78, cx, h * 0.9)
    ctx.bezierCurveTo(w * 0.28, h * 0.78, w * 0.33, h * 0.52, cx, h * 0.28)
    ctx.closePath()
    const g2 = ctx.createRadialGradient(cx, h * 0.74, 2, cx, h * 0.7, w * 0.24)
    g2.addColorStop(0, '#ffffff')
    g2.addColorStop(0.45, coreHex + 'dd')
    g2.addColorStop(1, midHex + '00')
    ctx.fillStyle = g2
    ctx.fill()
    ctx.restore()
  })
}

function makeHeartTex(fillRing = false): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, s) => {
    const cx = s / 2
    const cy = s * 0.53
    const sc = s * 0.31
    ctx.save()
    ctx.translate(cx, cy)
    ctx.beginPath()
    ctx.moveTo(0, sc * 0.85)
    ctx.bezierCurveTo(-sc * 1.35, sc * 0.1, -sc * 1.15, -sc * 1.05, 0, -sc * 0.35)
    ctx.bezierCurveTo(sc * 1.15, -sc * 1.05, sc * 1.35, sc * 0.1, 0, sc * 0.85)
    ctx.closePath()
    if (fillRing) {
      ctx.shadowColor = '#ff72bf'
      ctx.shadowBlur = 22
      ctx.strokeStyle = '#ffd6ee'
      ctx.lineWidth = 10
      ctx.stroke()
      ctx.strokeStyle = '#ff63b4'
      ctx.lineWidth = 4
      ctx.stroke()
    } else {
      const g = ctx.createRadialGradient(0, -sc * 0.1, 4, 0, 0, sc * 1.2)
      g.addColorStop(0, '#fff2fa')
      g.addColorStop(0.45, '#ff80c4')
      g.addColorStop(1, 'rgba(255,80,170,0)')
      ctx.fillStyle = g
      ctx.fill()
    }
    ctx.restore()
  })
}

function makeLawCircleTex(): THREE.CanvasTexture {
  return makeCanvasTex(512, 512, (ctx, s) => {
    const cx = s / 2
    const cy = s / 2
    const R = s * 0.44
    ctx.save()
    ctx.translate(cx, cy)

    // 中心柔光底暈
    const bg = ctx.createRadialGradient(0, 0, 6, 0, 0, R)
    bg.addColorStop(0, 'rgba(180,235,255,0.65)')
    bg.addColorStop(0.42, 'rgba(72,168,255,0.22)')
    bg.addColorStop(0.82, 'rgba(255,215,120,0.16)')
    bg.addColorStop(1, 'rgba(72,168,255,0)')
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.arc(0, 0, R, 0, Math.PI * 2)
    ctx.fill()

    // 雙外環＋內六芒法陣
    ctx.shadowColor = '#5cb8ff'
    ctx.shadowBlur = 14
    ctx.strokeStyle = '#d9f4ff'
    ctx.lineWidth = 4.5
    ctx.beginPath()
    ctx.arc(0, 0, R * 0.94, 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = '#ffdf85'
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.arc(0, 0, R * 0.78, 0, Math.PI * 2)
    ctx.stroke()

    // 兩個交錯正三角形
    for (let k = 0; k < 2; k++) {
      ctx.beginPath()
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + (k * Math.PI) / 3 - Math.PI / 2
        const px = Math.cos(a) * R * 0.76
        const py = Math.sin(a) * R * 0.76
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.strokeStyle = k === 0 ? '#92d5ff' : '#ffe18c'
      ctx.lineWidth = 3
      ctx.stroke()
    }

    // 16 道律法刻痕
    ctx.strokeStyle = '#e5f8ff'
    ctx.lineWidth = 2.4
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const r0 = R * 0.8
      const r1 = R * (i % 2 === 0 ? 0.93 : 0.89)
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1)
      ctx.stroke()
    }
    ctx.restore()
  })
}

function makeShockwaveTex(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, s) => {
    const cx = s / 2
    const g = ctx.createRadialGradient(cx, cx, s * 0.24, cx, cx, cx)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.56, 'rgba(255,255,255,0.08)')
    g.addColorStop(0.75, 'rgba(255,255,255,0.92)')
    g.addColorStop(0.86, 'rgba(255,255,255,0.45)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

function makeShieldHexTex(): THREE.CanvasTexture {
  return makeCanvasTex(512, 256, (ctx, w, h) => {
    // 穹頂黃金六邊符文護盾網格（頂部濃亮、底部柔和漸隱）
    const grad = ctx.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, 'rgba(255,244,196,0.48)')
    grad.addColorStop(0.45, 'rgba(255,212,102,0.28)')
    grad.addColorStop(0.85, 'rgba(245,180,58,0.14)')
    grad.addColorStop(1, 'rgba(245,180,58,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    ctx.strokeStyle = 'rgba(255,238,170,0.68)'
    ctx.lineWidth = 2
    const r = 22
    const dx = r * 1.5
    const dy = r * Math.sqrt(3)
    for (let col = -1; col < w / dx + 2; col++) {
      for (let row = -1; row < h / dy + 2; row++) {
        const cx = col * dx
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2)
        const fade = Math.max(0, 1 - cy / h)
        ctx.strokeStyle = `rgba(255,236,162,${(0.18 + fade * 0.56).toFixed(2)})`
        ctx.beginPath()
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2
          const px = cx + Math.cos(a) * r * 0.92
          const py = cy + Math.sin(a) * r * 0.92
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.closePath()
        ctx.stroke()
      }
    }
    // 底部亮金邊環
    const rim = ctx.createLinearGradient(0, h * 0.72, 0, h)
    rim.addColorStop(0, 'rgba(255,220,120,0)')
    rim.addColorStop(0.55, 'rgba(255,230,145,0.68)')
    rim.addColorStop(1, 'rgba(255,210,100,0)')
    ctx.fillStyle = rim
    ctx.fillRect(0, h * 0.72, w, h * 0.28)
  })
}

function makeBronzeBumpTex(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, s) => {
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, s, s)
    // 細緻錘紋與拉絲金屬質感
    for (let i = 0; i < 420; i++) {
      const x = (Math.sin(i * 12.9898) * 43758.5453) % 1
      const y = (Math.sin(i * 78.233) * 19341.123) % 1
      const px = Math.abs(x) * s
      const py = Math.abs(y) * s
      const rad = 3 + (i % 7) * 1.4
      const v = i % 2 === 0 ? 156 : 102
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad)
      g.addColorStop(0, `rgba(${v},${v},${v},0.28)`)
      g.addColorStop(1, 'rgba(128,128,128,0)')
      ctx.fillStyle = g
      ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2)
    }
    ctx.strokeStyle = 'rgba(205,205,205,0.16)'
    ctx.lineWidth = 1
    for (let y = 0; y < s; y += 6) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(s, y)
      ctx.stroke()
    }
  }, { srgb: false, repeatX: 4, repeatY: 2 })
}

// ── 雙層精雕魔法辯論圓台高精頂面貼圖（Diffuse + Bump + 柔和融合 Alpha） ──
function makeDaisTopTextures(venueKind: DebateVenueKind): {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
} {
  const size = 1024
  const cDiff = document.createElement('canvas')
  cDiff.width = size
  cDiff.height = size
  const ctx = cDiff.getContext('2d')!

  const cBump = document.createElement('canvas')
  cBump.width = size
  cBump.height = size
  const bctx = cBump.getContext('2d')!

  const cx = size / 2
  const cy = size / 2
  const R = size * 0.485

  // 依 5 大場地設定石材／大理石／橡木基底色
  const pal =
    venueKind === 'tavern'
      ? { base: '#6e4729', alt: '#5d3a20', grout: '#2e1a0d', highlight: 'rgba(255,212,150,0.14)', inlay: '#c99748' }
      : venueKind === 'hall'
        ? { base: '#e2d7c2', alt: '#d3c5ab', grout: '#8b775b', highlight: 'rgba(255,248,225,0.22)', inlay: '#d4a246' }
        : venueKind === 'camp'
          ? { base: '#6b655c', alt: '#57524a', grout: '#292723', highlight: 'rgba(220,210,185,0.12)', inlay: '#b58d4e' }
          : venueKind === 'market'
            ? { base: '#ccb799', alt: '#b8a283', grout: '#6e5c45', highlight: 'rgba(255,238,200,0.16)', inlay: '#c8974b' }
            : { base: '#d9c4a1', alt: '#c7b08a', grout: '#7b664b', highlight: 'rgba(255,242,208,0.18)', inlay: '#cf9e4c' }

  // 背景基底
  const baseGrad = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, R)
  baseGrad.addColorStop(0, pal.base)
  baseGrad.addColorStop(0.75, pal.alt)
  baseGrad.addColorStop(1, pal.grout)
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, size, size)

  bctx.fillStyle = '#909090'
  bctx.fillRect(0, 0, size, size)

  if (venueKind === 'tavern') {
    // 暖爐橡木木板紋理＋木紋纖維＋黃銅釘環
    const plankCount = 14
    const ph = size / plankCount
    for (let i = 0; i < plankCount; i++) {
      const y = i * ph
      ctx.fillStyle = i % 2 === 0 ? '#6e4729' : '#613d22'
      ctx.fillRect(0, y + 3, size, ph - 5)
      // 木紋纖維條紋
      for (let g = 0; g < 8; g++) {
        const gy = y + 6 + (g / 8) * (ph - 12)
        ctx.strokeStyle = g % 2 === 0 ? 'rgba(255,214,158,0.08)' : 'rgba(28,14,6,0.16)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(0, gy)
        ctx.bezierCurveTo(size * 0.33, gy + Math.sin(i + g) * 4, size * 0.66, gy - Math.cos(i + g) * 4, size, gy)
        ctx.stroke()
      }
      // 接縫凹槽（bump 深溝）
      ctx.fillStyle = 'rgba(24,12,5,0.68)'
      ctx.fillRect(0, y, size, 3.5)
      bctx.fillStyle = '#2a2a2a'
      bctx.fillRect(0, y, size, 4)
      bctx.fillStyle = '#b4b4b4'
      bctx.fillRect(0, y + 4, size, 3)
    }
  } else {
    // 同心放射狀精砌石板／大理石紋（完美貼合廣場／聖殿／集市／遺跡圓台！）
    const rings = [
      { r0: 0.0, r1: 0.16, segs: 8 },
      { r0: 0.16, r1: 0.36, segs: 16 },
      { r0: 0.36, r1: 0.58, segs: 24 },
      { r0: 0.58, r1: 0.78, segs: 32 },
      { r0: 0.78, r1: 0.98, segs: 40 },
    ]
    for (let ri = 0; ri < rings.length; ri++) {
      const ring = rings[ri]!
      const innerR = ring.r0 * R
      const outerR = ring.r1 * R
      for (let s = 0; s < ring.segs; s++) {
        const a0 = (s / ring.segs) * Math.PI * 2 + (ri % 2) * (Math.PI / ring.segs)
        const a1 = ((s + 1) / ring.segs) * Math.PI * 2 + (ri % 2) * (Math.PI / ring.segs)
        const tone = ((s * 7 + ri * 13) % 5) / 4
        ctx.beginPath()
        ctx.arc(cx, cy, outerR - 2.2, a0 + 0.008, a1 - 0.008)
        if (innerR > 1) {
          ctx.arc(cx, cy, innerR + 2.2, a1 - 0.008, a0 + 0.008, true)
        } else {
          ctx.lineTo(cx, cy)
        }
        ctx.closePath()
        ctx.fillStyle = tone > 0.5 ? pal.base : pal.alt
        ctx.fill()
        // 微妙亮暗石材變化
        ctx.fillStyle = `rgba(255,245,220,${(tone * 0.08).toFixed(3)})`
        ctx.fill()

        // 浮雕石塊邊緣高光與溝縫 bump
        ctx.strokeStyle = pal.grout
        ctx.lineWidth = 3.5
        ctx.stroke()

        bctx.beginPath()
        bctx.arc(cx, cy, outerR - 2.2, a0 + 0.008, a1 - 0.008)
        if (innerR > 1) bctx.arc(cx, cy, innerR + 2.2, a1 - 0.008, a0 + 0.008, true)
        else bctx.lineTo(cx, cy)
        bctx.closePath()
        const bv = Math.round(135 + tone * 32)
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`
        bctx.fill()
        bctx.strokeStyle = '#303030'
        bctx.lineWidth = 4.5
        bctx.stroke()
      }
    }

    // 聖殿專屬：中央紅金皇室地毯紋飾條帶
    if (venueKind === 'hall') {
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, R * 0.92, 0, Math.PI * 2)
      ctx.clip()
      const cg = ctx.createLinearGradient(0, cy - R * 0.28, 0, cy + R * 0.28)
      cg.addColorStop(0, '#6e161d')
      cg.addColorStop(0.5, '#962229')
      cg.addColorStop(1, '#6e161d')
      ctx.fillStyle = cg
      ctx.fillRect(cx - R * 0.92, cy - R * 0.24, R * 1.84, R * 0.48)
      ctx.strokeStyle = '#e6bd63'
      ctx.lineWidth = 6
      ctx.strokeRect(cx - R * 0.92, cy - R * 0.21, R * 1.84, R * 0.42)
      ctx.restore()
    }

    // 營地遺跡專屬：石縫點點青苔
    if (venueKind === 'camp') {
      for (let i = 0; i < 42; i++) {
        const ang = i * 2.39996
        const dist = R * (0.48 + ((i * 37) % 45) / 100)
        const mx = cx + Math.cos(ang) * dist
        const my = cy + Math.sin(ang) * dist
        const mg = ctx.createRadialGradient(mx, my, 2, mx, my, 18 + (i % 5) * 6)
        mg.addColorStop(0, 'rgba(72,96,46,0.45)')
        mg.addColorStop(1, 'rgba(72,96,46,0)')
        ctx.fillStyle = mg
        ctx.beginPath()
        ctx.arc(mx, my, 24, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // 細緻微粒肌理噪點（避免塑膠光滑感！）
  for (let i = 0; i < 1600; i++) {
    const px = ((i * 7919) % size)
    const py = ((i * 6271) % size)
    const sz = 1.5 + (i % 3)
    const light = i % 2 === 0
    ctx.fillStyle = light ? 'rgba(255,245,220,0.06)' : 'rgba(18,10,5,0.08)'
    ctx.fillRect(px, py, sz, sz)
    bctx.fillStyle = light ? 'rgba(210,210,210,0.12)' : 'rgba(70,70,70,0.14)'
    bctx.fillRect(px, py, sz, sz)
  }

  // 古銅鎏金鑲嵌同心環紋＆幾何凱爾特編織外帶
  ctx.save()
  ctx.translate(cx, cy)
  bctx.save()
  bctx.translate(cx, cy)

  for (const frac of [0.95, 0.785, 0.585, 0.355]) {
    ctx.strokeStyle = pal.inlay
    ctx.lineWidth = frac > 0.9 ? 7 : 4.5
    ctx.beginPath()
    ctx.arc(0, 0, R * frac, 0, Math.PI * 2)
    ctx.stroke()

    bctx.strokeStyle = '#e5e5e5'
    bctx.lineWidth = frac > 0.9 ? 7 : 4
    bctx.beginPath()
    bctx.arc(0, 0, R * frac, 0, Math.PI * 2)
    bctx.stroke()
  }

  // 外環菱形雕花鑲嵌帶（0.79 ~ 0.94）
  const diamondCount = 36
  for (let i = 0; i < diamondCount; i++) {
    const a = (i / diamondCount) * Math.PI * 2
    const rMid = R * 0.865
    ctx.save()
    ctx.rotate(a)
    ctx.strokeStyle = 'rgba(232,190,108,0.68)'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(rMid - 18, 0)
    ctx.lineTo(rMid, 12)
    ctx.lineTo(rMid + 18, 0)
    ctx.lineTo(rMid, -12)
    ctx.closePath()
    ctx.stroke()
    ctx.restore()

    bctx.save()
    bctx.rotate(a)
    bctx.strokeStyle = '#dcdcdc'
    bctx.lineWidth = 3
    bctx.beginPath()
    bctx.moveTo(rMid - 18, 0)
    bctx.lineTo(rMid, 12)
    bctx.lineTo(rMid + 18, 0)
    bctx.lineTo(rMid, -12)
    bctx.closePath()
    bctx.stroke()
    bctx.restore()
  }

  // 中心柔和聚光烘焙暗角（讓角色站立處更有劇場層次）
  const bake = ctx.createRadialGradient(0, 0, R * 0.12, 0, 0, R)
  bake.addColorStop(0, pal.highlight)
  bake.addColorStop(0.68, 'rgba(0,0,0,0)')
  bake.addColorStop(1, 'rgba(18,10,5,0.34)')
  ctx.fillStyle = bake
  ctx.beginPath()
  ctx.arc(0, 0, R, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
  bctx.restore()

  const map = new THREE.CanvasTexture(cDiff)
  map.colorSpace = THREE.SRGBColorSpace
  const bumpMap = new THREE.CanvasTexture(cBump)
  return { map, bumpMap }
}

// ── 律法符文發光陣紋貼圖（疊加於圓台表面，隨流派變色呼吸！） ──
function makeDaisRuneTex(): THREE.CanvasTexture {
  return makeCanvasTex(1024, 1024, (ctx, s) => {
    const cx = s / 2
    const cy = s / 2
    const R = s * 0.465
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = '#ffffff'
    ctx.fillStyle = '#ffffff'
    ctx.shadowColor = '#ffffff'
    ctx.shadowBlur = 12

    // 精細同心律法圓環
    for (const [rad, lw, alpha] of [
      [R * 0.94, 3.2, 0.82],
      [R * 0.79, 2.2, 0.72],
      [R * 0.6, 1.8, 0.48],
      [R * 0.24, 2.4, 0.65],
    ] as const) {
      ctx.globalAlpha = alpha
      ctx.lineWidth = lw
      ctx.beginPath()
      ctx.arc(0, 0, rad, 0, Math.PI * 2)
      ctx.stroke()
    }

    // 24 組幾何魔法辯論符文（古奧術與天平刻痕，非亂碼字元）
    const runeCount = 24
    ctx.globalAlpha = 0.88
    ctx.lineWidth = 2.6
    for (let i = 0; i < runeCount; i++) {
      const a = (i / runeCount) * Math.PI * 2
      const rMid = R * 0.865
      ctx.save()
      ctx.rotate(a)
      ctx.translate(rMid, 0)
      const pat = i % 4
      ctx.beginPath()
      if (pat === 0) {
        // 天平菱符
        ctx.moveTo(-14, 0)
        ctx.lineTo(14, 0)
        ctx.moveTo(0, -14)
        ctx.lineTo(10, 0)
        ctx.lineTo(0, 14)
        ctx.lineTo(-10, 0)
        ctx.closePath()
      } else if (pat === 1) {
        // 雙尖矛符
        ctx.moveTo(-13, -8)
        ctx.lineTo(13, 0)
        ctx.lineTo(-13, 8)
        ctx.moveTo(-4, -10)
        ctx.lineTo(-4, 10)
      } else if (pat === 2) {
        // 雙圓律印
        ctx.arc(0, 0, 9, 0, Math.PI * 2)
        ctx.moveTo(-15, 0)
        ctx.lineTo(15, 0)
      } else {
        // 折線星芒
        ctx.moveTo(-12, -9)
        ctx.lineTo(0, -3)
        ctx.lineTo(12, -9)
        ctx.moveTo(-12, 9)
        ctx.lineTo(0, 3)
        ctx.lineTo(12, 9)
        ctx.moveTo(0, -13)
        ctx.lineTo(0, 13)
      }
      ctx.stroke()
      ctx.restore()
    }

    // 左右對峙雙圓環與中央聯結天平線（精準對齊主角 x = -2.45 與對手 x = +2.45 腳下！）
    ctx.globalAlpha = 0.68
    ctx.lineWidth = 2.6
    const duelOffset = R * 0.63
    for (const sx of [-duelOffset, duelOffset]) {
      ctx.beginPath()
      ctx.arc(sx, 0, R * 0.19, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(sx, 0, R * 0.145, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.moveTo(-duelOffset + R * 0.19, 0)
    ctx.lineTo(-R * 0.24, 0)
    ctx.moveTo(R * 0.24, 0)
    ctx.lineTo(duelOffset - R * 0.19, 0)
    ctx.stroke()

    // 中央八芒辯論星印
    ctx.globalAlpha = 0.72
    ctx.lineWidth = 2.2
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const len = i % 2 === 0 ? R * 0.22 : R * 0.14
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len)
      ctx.stroke()
    }
    ctx.restore()
  })
}

// ── 曲線全景繪景著色器（智慧日夜分級調色＋保留燈火暖光＋溫潤暗角） ──
const BACKDROP_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const BACKDROP_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uReady;
  uniform vec3 uFallback;
  uniform vec3 uTint;
  uniform vec3 uWarmGlow;
  uniform float uIsNight;
  uniform float uPreserveWarmth;
  uniform float uFirePulse;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec3 col = mix(uFallback, tex.rgb, uReady);

    // 計算暖光源像素權重（讓夜景下石牆與天空轉為幽藍月色，而燈籠／爐火／彩窗依舊燦爛生輝！）
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float warmth = clamp((col.r - col.b) * 1.85 + (col.g - col.b) * 0.5, 0.0, 1.0);
    float hotLight = smoothstep(0.32, 0.85, luma) * smoothstep(0.18, 0.65, warmth);

    vec3 graded = col * uTint;
    if (uIsNight > 0.5) {
      vec3 warmBoost = col * uWarmGlow * (1.0 + uFirePulse * 0.14);
      graded = mix(graded, warmBoost, hotLight * uPreserveWarmth);
    } else {
      // 白天微提暖光層次，融入爐火呼吸感
      graded += col * vec3(0.08, 0.05, 0.01) * hotLight * (0.5 + uFirePulse * 0.5);
    }

    // 輕柔電影邊緣暗角與底部接地深韻，讓 3D 前景舞台與人物更跳脫立體
    vec2 centered = vUv - vec2(0.5, 0.48);
    float vig = 1.0 - smoothstep(0.42, 0.88, length(centered * vec2(1.15, 1.05))) * 0.26;
    graded *= vig;

    gl_FragColor = vec4(graded, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function createDebateArena3D(opts: DebateArena3DOptions): DebateArena3DController {
  const { container, venueKind, isNight, playerSpriteId, enemySpriteId, spectatorSprites, onAnchors } = opts
  const preset = VENUE_PRESETS[venueKind] ?? VENUE_PRESETS.plaza

  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res)
    return res
  }

  // ── 場景與相機（精確校準 16:9 透視，確保頭頂 UI、3D 角色、油畫全景與底部卡牌完美無遮擋！） ──
  const scene = new THREE.Scene()
  const bgHex = isNight ? preset.bgNight : preset.bgDay
  scene.background = new THREE.Color(bgHex)

  const w0 = Math.max(container.clientWidth, 320)
  const h0 = Math.max(container.clientHeight, 240)
  const baseCamPos = new THREE.Vector3(0, 2.48, 9.35)
  const baseLookAt = new THREE.Vector3(0, 1.16, 0)

  const camera = new THREE.PerspectiveCamera(34, w0 / h0, 0.1, 100)
  camera.position.copy(baseCamPos)
  camera.lookAt(baseLookAt)

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(w0, h0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = isNight ? 1.06 : 1.12
  renderer.outputColorSpace = THREE.SRGBColorSpace
  container.appendChild(renderer.domElement)

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  // ── 1) 電影級 3D 弧形全景繪景背景幕（Curved Diorama Backdrop） ──
  const backdropRadius = 16.5
  const backdropHeight = 16.8
  const backdropAspect = 1344 / 756 // 16:9 精繪油畫比例
  const backdropArcWidth = backdropHeight * backdropAspect
  const backdropThetaLen = backdropArcWidth / backdropRadius
  const backdropGeo = track(
    new THREE.CylinderGeometry(
      backdropRadius,
      backdropRadius,
      backdropHeight,
      64,
      8,
      true,
      Math.PI - backdropThetaLen / 2,
      backdropThetaLen,
    ),
  )
  // 水平鏡像並翻轉繞序：令內側面朝向鏡頭且 u=0 在左、u=1 在右，零接縫無鏡像！
  backdropGeo.scale(-1, 1, 1)

  const texLoader = new THREE.TextureLoader()
  const venueUrl = `${BASE}assets/debate/venues/venue_${venueKind}.jpg`
  const backdropUniforms = {
    uMap: { value: null as THREE.Texture | null },
    uReady: { value: 0 },
    uFallback: { value: new THREE.Color(bgHex) },
    uTint: { value: new THREE.Vector3(...(isNight ? preset.backdropTintNight : preset.backdropTintDay)) },
    uWarmGlow: { value: new THREE.Vector3(...preset.backdropWarmGlow) },
    uIsNight: { value: isNight ? 1.0 : 0.0 },
    uPreserveWarmth: { value: preset.nightPreserveWarmth },
    uFirePulse: { value: 0.0 },
  }
  let backdropTargetReady = 0
  const venueTex = track(
    texLoader.load(
      venueUrl,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = maxAniso
        t.minFilter = THREE.LinearMipmapLinearFilter
        t.magFilter = THREE.LinearFilter
        t.wrapS = THREE.ClampToEdgeWrapping
        t.wrapT = THREE.ClampToEdgeWrapping
        backdropTargetReady = 1
      },
      undefined,
      () => {
        backdropTargetReady = 0
      },
    ),
  )
  venueTex.colorSpace = THREE.SRGBColorSpace
  backdropUniforms.uMap.value = venueTex

  const backdropMat = track(
    new THREE.ShaderMaterial({
      uniforms: backdropUniforms,
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat)
  backdropMesh.position.set(0, -0.56, 2.2)
  backdropMesh.renderOrder = -10
  scene.add(backdropMesh)

  // 依據視窗寬高比自適應覆蓋縮放（從 4:3 到 21:9 超寬螢幕絕不露黑邊！）
  const updateBackdropCover = (cw: number, ch: number) => {
    const aspect = cw / Math.max(1, ch)
    const wideBoost = aspect > backdropAspect ? (aspect / backdropAspect) * 1.04 : 1.0
    const tallBoost = aspect < 1.35 ? 1.08 : 1.0
    const s = Math.max(wideBoost, tallBoost)
    backdropMesh.scale.set(s, s, 1)
  }
  updateBackdropCover(w0, h0)

  // ── 2) 電影級三點打光＋動態火光＋打擊瞬間能量補光 ──
  const hemi = new THREE.HemisphereLight(
    isNight ? preset.hemiSkyNight : preset.hemiSkyDay,
    preset.hemiGround,
    isNight ? 0.68 : 0.94,
  )
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight(
    isNight ? preset.keyColorNight : preset.keyColorDay,
    isNight ? preset.keyIntensityNight : preset.keyIntensityDay,
  )
  keyLight.position.set(4.8, 9.2, 6.4)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 26
  keyLight.shadow.camera.left = -6.8
  keyLight.shadow.camera.right = 6.8
  keyLight.shadow.camera.top = 6.2
  keyLight.shadow.camera.bottom = -4.5
  keyLight.shadow.bias = -0.0005
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(preset.rimColor, isNight ? 0.68 : 0.56)
  rimLight.position.set(-5.2, 4.6, -5.8)
  scene.add(rimLight)

  // 中央後方場地氛圍點光（壁爐／篝火／玫瑰窗暖流）
  const centerGlowLight = new THREE.PointLight(
    preset.centerGlowColor,
    preset.centerGlowIntensity * (isNight ? 1.18 : 0.85),
    15,
    1.5,
  )
  centerGlowLight.position.set(0, 1.85, -2.9)
  scene.add(centerGlowLight)

  // 打擊瞬間動態舞台補光（隨流派瞬間照亮 3D 浮雕圓台與古銅金環！）
  const impactLight = new THREE.PointLight(0xffd978, 0, 12, 1.4)
  impactLight.position.set(0, 1.65, 0.85)
  scene.add(impactLight)

  // ── 3) 精雕細琢 3D 前景雙層浮雕魔法辯論圓台（劇院橢圓透視，完美承接油畫地板並完整呈現前緣鎏金雕花！） ──
  const floorY = 0.16
  const daisZ = 0.14
  const daisGroup = new THREE.Group()
  daisGroup.position.set(0, 0, daisZ)
  daisGroup.scale.set(1, 1, 0.56)
  scene.add(daisGroup)

  // 柔和透明接地投影裙邊（完全消除生硬幾何邊界，讓圓台像直接長在油畫石地上！）
  const skirtTex = track(makeDaisGroundSkirtTex())
  const skirtMat = track(
    new THREE.MeshBasicMaterial({
      map: skirtTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    }),
  )
  const groundSkirt = new THREE.Mesh(track(new THREE.CircleGeometry(6.7, 64)), skirtMat)
  groundSkirt.rotation.x = -Math.PI / 2
  groundSkirt.position.y = -0.015
  groundSkirt.renderOrder = -2
  daisGroup.add(groundSkirt)

  // 透明實時陰影承接面（承接火盆與圓台的真實柔影，絕不遮擋背景油畫！）
  const shadowCatcher = new THREE.Mesh(
    track(new THREE.PlaneGeometry(14, 12)),
    track(new THREE.ShadowMaterial({ opacity: 0.34 })),
  )
  shadowCatcher.rotation.x = -Math.PI / 2
  shadowCatcher.position.y = 0.002
  shadowCatcher.receiveShadow = true
  shadowCatcher.renderOrder = -1
  daisGroup.add(shadowCatcher)

  // 共用高精紋理
  const { map: daisTopMap, bumpMap: daisTopBump } = makeDaisTopTextures(venueKind)
  track(daisTopMap)
  track(daisTopBump)
  daisTopMap.anisotropy = maxAniso
  daisTopBump.anisotropy = maxAniso

  const bronzeBump = track(makeBronzeBumpTex())
  bronzeBump.anisotropy = maxAniso

  // 雙層倒角車削台座本體（LatheGeometry：底層外擴台基 -> 凹槽雕花腰線 -> 上層倒角簷口）
  const daisProfile: THREE.Vector2[] = [
    new THREE.Vector2(4.78, -0.04),
    new THREE.Vector2(4.62, 0.03),
    new THREE.Vector2(4.46, 0.045),
    new THREE.Vector2(4.42, 0.085),
    new THREE.Vector2(4.33, 0.095),
    new THREE.Vector2(4.33, 0.132),
    new THREE.Vector2(4.44, 0.145),
    new THREE.Vector2(4.38, floorY),
    new THREE.Vector2(4.24, floorY),
  ]
  const daisBodyGeo = track(new THREE.LatheGeometry(daisProfile, 72))
  const daisSideColor =
    venueKind === 'tavern'
      ? 0x5c3c24
      : venueKind === 'hall'
        ? 0xd6c9b2
        : venueKind === 'camp'
          ? 0x54504a
          : 0xbba685
  const daisBodyMat = track(
    new THREE.MeshStandardMaterial({
      color: daisSideColor,
      bumpMap: bronzeBump,
      bumpScale: 0.028,
      roughness: 0.82,
      metalness: 0.08,
      transparent: true,
      opacity: 0.9,
    }),
  )
  const daisBody = new THREE.Mesh(daisBodyGeo, daisBodyMat)
  daisBody.receiveShadow = true
  daisBody.castShadow = true
  daisGroup.add(daisBody)

  // 圓台頂部浮雕石板／橡木盤面（略微半透明融合，與背景油畫渾然一體）
  const daisTopGeo = track(new THREE.CircleGeometry(4.26, 72))
  const daisTopMat = track(
    new THREE.MeshStandardMaterial({
      map: daisTopMap,
      bumpMap: daisTopBump,
      bumpScale: 0.042,
      roughness: venueKind === 'hall' ? 0.44 : venueKind === 'tavern' ? 0.64 : 0.76,
      metalness: venueKind === 'hall' ? 0.14 : 0.06,
      transparent: true,
      opacity: 0.89,
    }),
  )
  const daisTop = new THREE.Mesh(daisTopGeo, daisTopMat)
  daisTop.rotation.x = -Math.PI / 2
  daisTop.position.y = floorY + 0.002
  daisTop.receiveShadow = true
  daisTop.renderOrder = 1
  daisGroup.add(daisTop)

  // 多層倒角古銅鎏金外環與內飾金框
  const bronzeDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c4223,
      bumpMap: bronzeBump,
      bumpScale: 0.018,
      roughness: 0.42,
      metalness: 0.76,
    }),
  )
  const goldTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: preset.daisRimColor,
      emissive: new THREE.Color(preset.daisRimColor).multiplyScalar(0.08),
      bumpMap: bronzeBump,
      bumpScale: 0.012,
      roughness: 0.28,
      metalness: 0.84,
    }),
  )
  const brightGoldMat = track(
    new THREE.MeshStandardMaterial({
      color: preset.daisAccentColor,
      emissive: new THREE.Color(preset.daisAccentColor).multiplyScalar(0.12),
      roughness: 0.22,
      metalness: 0.88,
    }),
  )

  // 下層古銅護圈
  const lowerRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.56, 0.036, 12, 72)), bronzeDarkMat)
  lowerRing.rotation.x = Math.PI / 2
  lowerRing.position.y = 0.048
  daisGroup.add(lowerRing)

  // 上層雙道倒角鎏金皇冠主環
  const mainOuterRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.36, 0.056, 14, 72)), goldTrimMat)
  mainOuterRing.rotation.x = Math.PI / 2
  mainOuterRing.position.y = floorY + 0.008
  mainOuterRing.castShadow = true
  daisGroup.add(mainOuterRing)

  const innerGoldRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.14, 0.022, 10, 72)), brightGoldMat)
  innerGoldRing.rotation.x = Math.PI / 2
  innerGoldRing.position.y = floorY + 0.012
  daisGroup.add(innerGoldRing)

  // 內圈法陣銅環（區隔中央核心區）
  const coreBrassRing = new THREE.Mesh(track(new THREE.TorusGeometry(3.26, 0.018, 8, 64)), goldTrimMat)
  coreBrassRing.rotation.x = Math.PI / 2
  coreBrassRing.position.y = floorY + 0.008
  daisGroup.add(coreBrassRing)

  // 沿鎏金外環鑲嵌 16 枚浮雕鍛金鉚釘徽章
  const studGeo = track(new THREE.OctahedronGeometry(0.068, 1))
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const stud = new THREE.Mesh(studGeo, i % 2 === 0 ? brightGoldMat : bronzeDarkMat)
    stud.scale.set(1.15, 0.48, 1.15)
    stud.position.set(Math.cos(a) * 4.36, floorY + 0.052, Math.sin(a) * 4.36)
    daisGroup.add(stud)
  }

  // 發光律法符文刻紋疊加層（靜態柔和鎏金呼吸，出牌命中時隨流派迸發對應色輝！）
  const runeTex = track(makeDaisRuneTex())
  runeTex.anisotropy = maxAniso
  const runeIdleColor = new THREE.Color(preset.runeIdleColor)
  const runeCurrentColor = runeIdleColor.clone()
  const runeTargetColor = runeIdleColor.clone()
  let runePulseBoost = 0
  const runeMat = track(
    new THREE.MeshBasicMaterial({
      map: runeTex,
      color: runeCurrentColor,
      transparent: true,
      opacity: isNight ? 0.38 : 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const runeDisc = new THREE.Mesh(track(new THREE.PlaneGeometry(8.35, 8.35)), runeMat)
  runeDisc.rotation.x = -Math.PI / 2
  runeDisc.position.y = floorY + 0.014
  runeDisc.renderOrder = 2
  daisGroup.add(runeDisc)

  // ── 4) 左右舞台外沿精鑄 3D 鍛鐵雕花火盆／鎏金立式燭台（LatheGeometry＋多層搖曳火苗＋動態暖點光） ──
  const wroughtIronMat = track(
    new THREE.MeshStandardMaterial({
      color: preset.brazierStyle === 'candelabra' ? 0x9b7438 : 0x2c2724,
      bumpMap: bronzeBump,
      bumpScale: 0.02,
      roughness: preset.brazierStyle === 'candelabra' ? 0.32 : 0.52,
      metalness: 0.82,
    }),
  )

  const brazierProfile: THREE.Vector2[] =
    preset.brazierStyle === 'candelabra'
      ? [
          new THREE.Vector2(0.01, 0.0),
          new THREE.Vector2(0.36, 0.0),
          new THREE.Vector2(0.33, 0.08),
          new THREE.Vector2(0.2, 0.16),
          new THREE.Vector2(0.11, 0.28),
          new THREE.Vector2(0.085, 0.62),
          new THREE.Vector2(0.145, 0.72),
          new THREE.Vector2(0.075, 0.84),
          new THREE.Vector2(0.07, 1.24),
          new THREE.Vector2(0.14, 1.34),
          new THREE.Vector2(0.28, 1.44),
          new THREE.Vector2(0.35, 1.54),
          new THREE.Vector2(0.29, 1.56),
          new THREE.Vector2(0.24, 1.44),
          new THREE.Vector2(0.01, 1.4),
        ]
      : [
          new THREE.Vector2(0.01, 0.0),
          new THREE.Vector2(0.42, 0.0),
          new THREE.Vector2(0.38, 0.09),
          new THREE.Vector2(0.24, 0.18),
          new THREE.Vector2(0.14, 0.34),
          new THREE.Vector2(0.11, 0.66),
          new THREE.Vector2(0.19, 0.78),
          new THREE.Vector2(0.13, 0.9),
          new THREE.Vector2(0.24, 1.06),
          new THREE.Vector2(0.46, 1.22),
          new THREE.Vector2(0.52, 1.35),
          new THREE.Vector2(0.45, 1.38),
          new THREE.Vector2(0.36, 1.24),
          new THREE.Vector2(0.01, 1.18),
        ]
  const brazierGeo = track(new THREE.LatheGeometry(brazierProfile, 32))
  const bowlTopY = preset.brazierStyle === 'candelabra' ? 1.48 : 1.26

  const flameOuterTex = track(makeFlameTex('#ff4b12', '#ff9e2c', '#fff6c8'))
  const flameInnerTex = track(makeFlameTex('#ff8c1a', '#ffd257', '#ffffff'))
  const warmHaloTex = track(makeSoftGlowTex('#ffe4a0', '#ff8c2e'))
  const flamePlaneGeo = track(new THREE.PlaneGeometry(0.68, 1.08))
  const innerFlamePlaneGeo = track(new THREE.PlaneGeometry(0.44, 0.74))
  const emberBedGeo = track(new THREE.SphereGeometry(preset.brazierStyle === 'candelabra' ? 0.22 : 0.34, 16, 10))
  const emberBedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b1206,
      emissive: 0xff5a12,
      emissiveIntensity: 1.65,
      roughness: 0.9,
    }),
  )
  const ribGeo = track(new THREE.TorusGeometry(0.24, 0.022, 8, 20, Math.PI * 0.82))

  interface BrazierAnim {
    outerFlames: THREE.Mesh[]
    innerFlames: THREE.Mesh[]
    halo: THREE.Sprite
    light: THREE.PointLight
    baseLightPos: THREE.Vector3
    phase: number
  }
  const braziers: BrazierAnim[] = []

  const brazierCoords: Array<{ x: number; z: number; phase: number }> = [
    { x: -4.06, z: -0.58, phase: 0.4 },
    { x: 4.06, z: -0.58, phase: 2.9 },
  ]

  for (const bc of brazierCoords) {
    const grp = new THREE.Group()
    grp.position.set(bc.x, 0.02, bc.z)
    scene.add(grp)

    const body = new THREE.Mesh(brazierGeo, wroughtIronMat)
    body.castShadow = true
    body.receiveShadow = true
    grp.add(body)

    // 鍛造鎏金腰環與 4 道雕花卷鐵托架
    const collar = new THREE.Mesh(track(new THREE.TorusGeometry(preset.brazierStyle === 'candelabra' ? 0.16 : 0.21, 0.025, 8, 24)), goldTrimMat)
    collar.rotation.x = Math.PI / 2
    collar.position.y = 0.76
    grp.add(collar)

    const rimBand = new THREE.Mesh(
      track(new THREE.TorusGeometry(preset.brazierStyle === 'candelabra' ? 0.34 : 0.5, 0.026, 8, 28)),
      goldTrimMat,
    )
    rimBand.rotation.x = Math.PI / 2
    rimBand.position.y = bowlTopY + 0.04
    grp.add(rimBand)

    for (let r = 0; r < 4; r++) {
      const rib = new THREE.Mesh(ribGeo, goldTrimMat)
      const ang = (r / 4) * Math.PI * 2 + Math.PI / 4
      rib.position.set(Math.cos(ang) * 0.22, bowlTopY - 0.14, Math.sin(ang) * 0.22)
      rib.rotation.y = -ang
      rib.rotation.z = -0.35
      grp.add(rib)
    }

    // 炙熱炭火床
    const coal = new THREE.Mesh(emberBedGeo, emberBedMat)
    coal.scale.set(1, 0.36, 1)
    coal.position.y = bowlTopY - 0.02
    grp.add(coal)

    // 多層漸層交叉搖曳火苗（AdditiveBlending，毫無生硬三角錐塑膠感！）
    const outerMat = track(
      new THREE.MeshBasicMaterial({
        map: flameOuterTex,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    const innerMat = track(
      new THREE.MeshBasicMaterial({
        map: flameInnerTex,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )

    const outerFlames: THREE.Mesh[] = []
    const innerFlames: THREE.Mesh[] = []
    for (const rotY of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const of = new THREE.Mesh(flamePlaneGeo, outerMat)
      of.position.y = bowlTopY + 0.44
      of.rotation.y = rotY
      grp.add(of)
      outerFlames.push(of)

      const inf = new THREE.Mesh(innerFlamePlaneGeo, innerMat)
      inf.position.y = bowlTopY + 0.32
      inf.rotation.y = rotY + 0.3
      grp.add(inf)
      innerFlames.push(inf)
    }

    // 暖色熱浪光暈精靈
    const haloMat = track(
      new THREE.SpriteMaterial({
        map: warmHaloTex,
        color: preset.brazierFlameTint,
        transparent: true,
        opacity: isNight ? 0.62 : 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    const halo = new THREE.Sprite(haloMat)
    halo.position.set(0, bowlTopY + 0.34, 0)
    halo.scale.set(1.9, 1.9, 1)
    grp.add(halo)

    // 即時暖色動態點光源（實時將火光打在圓台古銅環與角色側緣！）
    const pt = new THREE.PointLight(preset.brazierFlameTint, isNight ? 3.2 : 2.1, 11.5, 1.55)
    const baseLightPos = new THREE.Vector3(bc.x, bowlTopY + 0.65, bc.z + 0.35)
    pt.position.copy(baseLightPos)
    scene.add(pt)

    braziers.push({ outerFlames, innerFlames, halo, light: pt, baseLightPos, phase: bc.phase })
  }

  // ── 5) 動態體積陽光柱（God Rays，3 條柔和斜射半透明金色光束） ──
  const godRayTex = track(makeGodRayTex())
  const rayGeo = track(new THREE.PlaneGeometry(2.65, 11.5))
  const rayColor = isNight ? preset.rayColorNight : preset.rayColorDay
  const rayBaseOpacity = isNight ? preset.rayOpacityNight : preset.rayOpacityDay

  interface GodRayEntry {
    mesh: THREE.Mesh
    mat: THREE.MeshBasicMaterial
    baseX: number
    baseOpacity: number
    phase: number
    speed: number
  }
  const godRays: GodRayEntry[] = []
  const rayConfigs = [
    { x: -2.4, y: 4.3, z: -4.2, w: 1.15, opMul: 0.92, phase: 0.0, speed: 0.55 },
    { x: 0.25, y: 4.6, z: -4.9, w: 1.45, opMul: 1.05, phase: 2.1, speed: 0.42 },
    { x: 2.75, y: 4.2, z: -4.0, w: 1.0, opMul: 0.82, phase: 4.3, speed: 0.62 },
  ]
  for (const rc of rayConfigs) {
    const rMat = track(
      new THREE.MeshBasicMaterial({
        map: godRayTex,
        color: rayColor,
        transparent: true,
        opacity: rayBaseOpacity * rc.opMul,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    const ray = new THREE.Mesh(rayGeo, rMat)
    ray.position.set(rc.x, rc.y, rc.z)
    ray.scale.set(rc.w, 1, 1)
    ray.rotation.z = preset.rayAngle + (rc.x * -0.02)
    scene.add(ray)
    godRays.push({
      mesh: ray,
      mat: rMat,
      baseX: rc.x,
      baseOpacity: rayBaseOpacity * rc.opMul,
      phase: rc.phase,
      speed: rc.speed,
    })
  }

  // ── 6) 96 顆柔和圓光漂浮氛圍微粒（日光微塵／爐火星火／夜空流螢，絕非醜陋方塊！） ──
  const bokehTex = track(makeParticleBokehTex())
  const particleCount = 96
  const pPos = new Float32Array(particleCount * 3)
  const pCol = new Float32Array(particleCount * 3)
  const pBaseCol = new Float32Array(particleCount * 3)
  const pSpeed = new Float32Array(particleCount)
  const pPhase = new Float32Array(particleCount)
  const pDrift = new Float32Array(particleCount)
  const palColors = (isNight ? preset.particleColorsNight : preset.particleColorsDay).map((hex) => new THREE.Color(hex))

  for (let i = 0; i < particleCount; i++) {
    // 前 24 顆集中在左右火盆上方作為上升火星，其餘 72 顆均勻飄浮於整個 3D 舞台體積內
    if (i < 24) {
      const bx = i < 12 ? -4.06 : 4.06
      pPos[i * 3] = bx + (Math.random() - 0.5) * 0.55
      pPos[i * 3 + 1] = bowlTopY + 0.25 + Math.random() * 2.8
      pPos[i * 3 + 2] = -0.58 + (Math.random() - 0.5) * 0.55
      pSpeed[i] = 0.42 + Math.random() * 0.38
      pDrift[i] = 0.22
    } else {
      pPos[i * 3] = (Math.random() - 0.5) * 13.5
      pPos[i * 3 + 1] = 0.25 + Math.random() * 5.2
      pPos[i * 3 + 2] = -4.6 + Math.random() * 6.8
      pSpeed[i] = 0.16 + Math.random() * 0.26
      pDrift[i] = 0.35 + Math.random() * 0.45
    }
    pPhase[i] = Math.random() * Math.PI * 2
    const c = i < 24 ? new THREE.Color(0xffb454) : palColors[i % palColors.length]!
    pBaseCol[i * 3] = c.r
    pBaseCol[i * 3 + 1] = c.g
    pBaseCol[i * 3 + 2] = c.b
    pCol[i * 3] = c.r
    pCol[i * 3 + 1] = c.g
    pCol[i * 3 + 2] = c.b
  }
  const pGeo = track(new THREE.BufferGeometry())
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3))
  const pMat = track(
    new THREE.PointsMaterial({
      map: bokehTex,
      size: 0.21,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  )
  const ambientDust = new THREE.Points(pGeo, pMat)
  scene.add(ambientDust)

  // ── 7) 高清像素角色精靈與真實攻防受擊動作幀切換系統 ──
  const spriteTexCache = new Map<string, THREE.Texture>()
  type ActorPoseKey =
    | 'idle_right'
    | 'idle_left'
    | 'battle_right'
    | 'battle_left'
    | 'attack_right'
    | 'attack_left'
    | 'defend_right'
    | 'defend_left'
    | 'hurt_right'
    | 'hurt_left'
    | 'hit_right'
    | 'hit_left'

  function resolveCanonicalPose(pose: ActorPoseKey): string {
    // charSpriteUrl / HERO_POSES 使用 hurt_right / hurt_left 作為受擊差分幀
    if (pose === 'hit_right') return 'hurt_right'
    if (pose === 'hit_left') return 'hurt_left'
    return pose
  }

  function getCharTex(spriteId: string, pose: ActorPoseKey): THREE.Texture {
    const canonical = resolveCanonicalPose(pose)
    const k = `${spriteId}:${canonical}`
    const cached = spriteTexCache.get(k)
    if (cached) return cached
    const url = charSpriteUrl(spriteId, canonical)
    const t = track(texLoader.load(url))
    t.magFilter = THREE.NearestFilter
    t.minFilter = THREE.NearestFilter
    t.colorSpace = THREE.SRGBColorSpace
    spriteTexCache.set(k, t)
    return t
  }

  // 預載雙方所有攻／防／受擊／待機幀，確保切換動作零閃爍！
  const playerTexIdle = getCharTex(playerSpriteId, 'idle_right')
  const playerTexAttack = getCharTex(playerSpriteId, 'attack_right')
  const playerTexDefend = getCharTex(playerSpriteId, 'defend_right')
  const playerTexHurt = getCharTex(playerSpriteId, 'hurt_right')

  const enemyTexIdle = getCharTex(enemySpriteId, 'idle_left')
  const enemyTexAttack = getCharTex(enemySpriteId, 'attack_left')
  const enemyTexHurt = getCharTex(enemySpriteId, 'hurt_left')

  const actorHeight = 1.96
  const softShadowTex = track(makeSoftShadowTex())
  const shadowGeo = track(new THREE.PlaneGeometry(1.12, 0.58))
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: softShadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  )

  // 左側主角（x = -2.45，面朝右；關閉 depthWrite + 設 alphaTest 徹底消除精靈透明矩形裁切怪影！）
  const playerBaseX = -2.45
  const playerBaseZ = 0.24
  const playerMat = track(
    new THREE.SpriteMaterial({
      map: playerTexIdle,
      transparent: true,
      alphaTest: 0.12,
      depthWrite: false,
    }),
  )
  const playerSprite = new THREE.Sprite(playerMat)
  playerSprite.scale.set(actorHeight, actorHeight, 1)
  playerSprite.position.set(playerBaseX, floorY + actorHeight * 0.485, playerBaseZ)
  playerSprite.renderOrder = 6
  scene.add(playerSprite)

  const playerShadow = new THREE.Mesh(shadowGeo, shadowMat)
  playerShadow.rotation.x = -Math.PI / 2
  playerShadow.position.set(playerBaseX, floorY + 0.016, playerBaseZ)
  playerShadow.renderOrder = 3
  scene.add(playerShadow)

  const playerRingMat = track(
    new THREE.MeshBasicMaterial({
      map: track(makeSoftGlowTex('#ffea9f', '#e5a93c')),
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const playerRing = new THREE.Mesh(track(new THREE.PlaneGeometry(2.15, 2.15)), playerRingMat)
  playerRing.rotation.x = -Math.PI / 2
  playerRing.position.set(playerBaseX, floorY + 0.02, playerBaseZ)
  playerRing.renderOrder = 4
  scene.add(playerRing)

  // 右側對手（x = +2.45，面朝左）
  const enemyBaseX = 2.45
  const enemyBaseZ = 0.24
  const enemyMat = track(
    new THREE.SpriteMaterial({
      map: enemyTexIdle,
      transparent: true,
      alphaTest: 0.12,
      depthWrite: false,
    }),
  )
  const enemySprite = new THREE.Sprite(enemyMat)
  enemySprite.scale.set(actorHeight, actorHeight, 1)
  enemySprite.position.set(enemyBaseX, floorY + actorHeight * 0.485, enemyBaseZ)
  enemySprite.renderOrder = 6
  scene.add(enemySprite)

  const enemyShadow = new THREE.Mesh(shadowGeo, shadowMat)
  enemyShadow.rotation.x = -Math.PI / 2
  enemyShadow.position.set(enemyBaseX, floorY + 0.016, enemyBaseZ)
  enemyShadow.renderOrder = 3
  scene.add(enemyShadow)

  const enemyRingMat = track(
    new THREE.MeshBasicMaterial({
      map: track(makeSoftGlowTex('#ffd29c', '#d46c38')),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const enemyRing = new THREE.Mesh(track(new THREE.PlaneGeometry(2.15, 2.15)), enemyRingMat)
  enemyRing.rotation.x = -Math.PI / 2
  enemyRing.position.set(enemyBaseX, floorY + 0.02, enemyBaseZ)
  enemyRing.renderOrder = 4
  scene.add(enemyRing)

  // 心防動搖專屬粉金心環與上升心形微粒池
  const heartFillTex = track(makeHeartTex(false))
  const heartRingTex = track(makeHeartTex(true))
  const charmHaloMat = track(
    new THREE.MeshBasicMaterial({
      map: heartRingTex,
      color: 0xff85c8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  const charmHalo = new THREE.Mesh(track(new THREE.PlaneGeometry(2.1, 2.1)), charmHaloMat)
  charmHalo.position.set(enemyBaseX, floorY + 1.08, enemyBaseZ - 0.14)
  scene.add(charmHalo)

  // 後方柔和圍觀路人（3~4 人站在 z = -2.3 ~ -2.8，縮放 0.78，絕不搶主角與頭頂面板視線！）
  const specSpots = [
    { x: -3.22, z: -2.35, pose: 'idle_right' as const },
    { x: -1.16, z: -2.76, pose: 'idle_right' as const },
    { x: 1.16, z: -2.76, pose: 'idle_left' as const },
    { x: 3.22, z: -2.35, pose: 'idle_left' as const },
  ]
  const specHeight = actorHeight * 0.78
  const specEntries: Array<{ id: string; sprite: THREE.Sprite; baseY: number; phase: number }> = []
  spectatorSprites.slice(0, 4).forEach((sp, i) => {
    const slot = specSpots[i]!
    const sm = track(
      new THREE.SpriteMaterial({
        map: getCharTex(sp.spriteId, slot.pose),
        color: isNight ? 0xc2cde8 : 0xebe2d5,
        transparent: true,
        opacity: 0.86,
        alphaTest: 0.12,
        depthWrite: false,
      }),
    )
    const sObj = new THREE.Sprite(sm)
    sObj.scale.set(specHeight, specHeight, 1)
    const by = 0.08 + specHeight * 0.485
    sObj.position.set(slot.x, by, slot.z)
    sObj.renderOrder = 5
    scene.add(sObj)

    const ss = new THREE.Mesh(shadowGeo, shadowMat)
    ss.scale.setScalar(0.72)
    ss.rotation.x = -Math.PI / 2
    ss.position.set(slot.x, 0.04, slot.z)
    ss.renderOrder = 2
    scene.add(ss)
    specEntries.push({ id: sp.id, sprite: sObj, baseY: by, phase: i * 1.55 })
  })

  // ── 8) 多段式流派打擊特效系統（飛彈＋命中光環＋火花＋3D 護盾穹頂＋論點碎裂晶體） ──
  const lawCircleTex = track(makeLawCircleTex())
  const shockwaveTex = track(makeShockwaveTex())
  const shieldHexTex = track(makeShieldHexTex())
  const logicBladeGeo = track(new THREE.OctahedronGeometry(0.24, 0))
  const meteorGeo = track(new THREE.DodecahedronGeometry(0.27, 1))
  const charmOrbGeo = track(new THREE.SphereGeometry(0.14, 12, 12))
  const enemySlashGeo = track(new THREE.RingGeometry(0.18, 0.44, 18, 1, -Math.PI * 0.45, Math.PI * 0.9))
  const shardGeo = track(new THREE.OctahedronGeometry(0.13, 0))
  const flatPlaneGeo = track(new THREE.PlaneGeometry(1, 1))
  const shieldDomeGeo = track(new THREE.SphereGeometry(1.38, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.54))
  const shieldRingGeo = track(new THREE.TorusGeometry(1.34, 0.032, 10, 48))

  // 共享動態微粒系統（拖尾、火花、花瓣、金粒，單一高效更新陣列）
  interface SparkFx {
    sprite: THREE.Sprite
    vx: number
    vy: number
    vz: number
    gravity: number
    drag: number
    age: number
    life: number
    startScale: number
    endScale: number
    spin: number
  }
  const activeSparks: SparkFx[] = []

  const spawnSpark = (cfg: {
    x: number
    y: number
    z: number
    vx: number
    vy: number
    vz: number
    color: number
    life: number
    startScale: number
    endScale?: number
    gravity?: number
    drag?: number
    tex?: THREE.Texture
    spin?: number
  }) => {
    const mat = new THREE.SpriteMaterial({
      map: cfg.tex ?? bokehTex,
      color: cfg.color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const sp = new THREE.Sprite(mat)
    sp.position.set(cfg.x, cfg.y, cfg.z)
    sp.scale.setScalar(cfg.startScale)
    scene.add(sp)
    activeSparks.push({
      sprite: sp,
      vx: cfg.vx,
      vy: cfg.vy,
      vz: cfg.vz,
      gravity: cfg.gravity ?? -3.2,
      drag: cfg.drag ?? 1.4,
      age: 0,
      life: cfg.life,
      startScale: cfg.startScale,
      endScale: cfg.endScale ?? 0.04,
      spin: cfg.spin ?? 0,
    })
  }

  // 擴散光環／法陣／地面震波池
  interface RingFx {
    mesh: THREE.Mesh
    mat: THREE.MeshBasicMaterial
    age: number
    life: number
    startScale: number
    endScale: number
    spinZ: number
    riseY: number
    peakOpacity: number
  }
  const activeRings: RingFx[] = []

  const spawnRing = (cfg: {
    x: number
    y: number
    z: number
    tex: THREE.Texture
    color: number
    startScale: number
    endScale: number
    life: number
    flat?: boolean
    spinZ?: number
    riseY?: number
    peakOpacity?: number
  }) => {
    const mat = new THREE.MeshBasicMaterial({
      map: cfg.tex,
      color: cfg.color,
      transparent: true,
      opacity: cfg.peakOpacity ?? 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(flatPlaneGeo, mat)
    mesh.position.set(cfg.x, cfg.y, cfg.z)
    if (cfg.flat) mesh.rotation.x = -Math.PI / 2
    mesh.scale.setScalar(cfg.startScale)
    scene.add(mesh)
    activeRings.push({
      mesh,
      mat,
      age: 0,
      life: cfg.life,
      startScale: cfg.startScale,
      endScale: cfg.endScale,
      spinZ: cfg.spinZ ?? 0,
      riseY: cfg.riseY ?? 0,
      peakOpacity: cfg.peakOpacity ?? 0.95,
    })
  }

  // 3D 碎裂晶體碎片池（論點碎裂爆破專用！）
  interface ShardFx {
    mesh: THREE.Mesh
    mat: THREE.MeshStandardMaterial
    vx: number
    vy: number
    vz: number
    rx: number
    ry: number
    rz: number
    age: number
    life: number
  }
  const activeShards: ShardFx[] = []

  // 3D 鎏金護盾穹頂池（通用防禦牌專用！）
  interface ShieldDomeFx {
    group: THREE.Group
    domeMat: THREE.MeshBasicMaterial
    ringA: THREE.Mesh
    ringB: THREE.Mesh
    ringMat: THREE.MeshBasicMaterial
    age: number
    life: number
  }
  const activeShields: ShieldDomeFx[] = []

  // 飛行流派光束／飛刃／隕星／雙螺旋粉心池
  interface ProjectileFx {
    style: DebateActionStyle
    side: 'player' | 'enemy'
    group: THREE.Group
    extraA?: THREE.Object3D
    extraB?: THREE.Object3D
    materials: THREE.Material[]
    t: number
    speed: number
    fromX: number
    toX: number
    arcH: number
    trailAcc: number
  }
  const activeProjectiles: ProjectileFx[] = []

  // 鏡頭震屏＋微距推進＋動態補光狀態
  let shakeIntensity = 0
  let shakeDuration = 0.25
  let shakeElapsed = 0.25
  let zoomPunchCur = 0
  let zoomPunchTarget = 0
  let impactLightIntensity = 0
  let charmParticleAcc = 0

  const doScreenShake = (intensity = 0.42, duration = 0.28, zoomPunch = 0.18) => {
    shakeIntensity = Math.max(shakeIntensity, intensity)
    shakeDuration = Math.max(0.12, duration)
    shakeElapsed = 0
    zoomPunchTarget = Math.max(zoomPunchTarget, zoomPunch)
  }

  const pulseStageLight = (hex: number, power: number, x: number) => {
    impactLight.color.setHex(hex)
    impactLight.position.set(x, 1.55, 0.9)
    impactLightIntensity = Math.max(impactLightIntensity, power)
    runeTargetColor.setHex(hex)
    runePulseBoost = Math.min(1.1, runePulseBoost + 0.65)
  }

  // ── 各流派命中爆裂與特技生成函式 ──
  const spawnShieldDome = (x: number, z: number, scale = 1) => {
    const grp = new THREE.Group()
    grp.position.set(x, floorY + 0.02, z)
    scene.add(grp)

    const domeMat = new THREE.MeshBasicMaterial({
      map: shieldHexTex,
      color: 0xffdf7a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const dome = new THREE.Mesh(shieldDomeGeo, domeMat)
    dome.scale.set(scale, scale * 1.38, scale)
    grp.add(dome)

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffe89c,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const ringA = new THREE.Mesh(shieldRingGeo, ringMat)
    ringA.rotation.x = Math.PI / 2
    ringA.position.y = 0.22
    ringA.scale.setScalar(scale)
    grp.add(ringA)

    const ringB = new THREE.Mesh(shieldRingGeo, ringMat)
    ringB.rotation.x = Math.PI / 2
    ringB.position.y = 0.95
    ringB.scale.setScalar(scale * 0.86)
    grp.add(ringB)

    activeShields.push({ group: grp, domeMat, ringA, ringB, ringMat, age: 0, life: 1.05 })

    // 地面金光擴散環＋26 顆上升螺旋金粒
    spawnRing({
      x,
      y: floorY + 0.04,
      z,
      tex: shockwaveTex,
      color: 0xffdf78,
      startScale: 0.7 * scale,
      endScale: 3.1 * scale,
      life: 0.62,
      flat: true,
      peakOpacity: 0.85,
    })
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2
      const rad = (0.45 + Math.random() * 0.85) * scale
      spawnSpark({
        x: x + Math.cos(a) * rad,
        y: floorY + 0.12 + Math.random() * 0.65,
        z: z + Math.sin(a) * rad * 0.6,
        vx: Math.cos(a) * 0.28,
        vy: 1.35 + Math.random() * 1.45,
        vz: Math.sin(a) * 0.22,
        color: i % 3 === 0 ? 0xffffff : 0xffd966,
        life: 0.65 + Math.random() * 0.45,
        startScale: 0.16 + Math.random() * 0.14,
        endScale: 0.02,
        gravity: -0.35,
        drag: 0.8,
      })
    }
    pulseStageLight(0xffd966, 3.4, x)
  }

  const doTriggerBurst = (
    side: 'player' | 'enemy' | 'center',
    style: DebateActionStyle | 'break' = 'logic',
    scale = 1,
  ) => {
    const tx = side === 'player' ? playerBaseX : side === 'enemy' ? enemyBaseX : 0
    const ty = floorY + 1.12
    const tz = side === 'center' ? 0.35 : 0.38

    if (style === 'neutral') {
      spawnShieldDome(tx, side === 'center' ? 0.2 : 0.24, scale)
      return
    }

    if (style === 'logic') {
      // 旋轉藍金律法法陣光環＋四濺冰藍金火花
      spawnRing({
        x: tx,
        y: ty,
        z: tz + 0.12,
        tex: lawCircleTex,
        color: 0x70c4ff,
        startScale: 0.55 * scale,
        endScale: 2.85 * scale,
        life: 0.56,
        spinZ: 3.4,
        peakOpacity: 0.96,
      })
      spawnRing({
        x: tx,
        y: floorY + 0.04,
        z: tz,
        tex: shockwaveTex,
        color: 0x56b2ff,
        startScale: 0.6 * scale,
        endScale: 2.7 * scale,
        life: 0.45,
        flat: true,
        peakOpacity: 0.72,
      })
      for (let i = 0; i < 28; i++) {
        const a = Math.random() * Math.PI * 2
        const spd = (2.1 + Math.random() * 3.4) * scale
        spawnSpark({
          x: tx,
          y: ty,
          z: tz,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd * 0.85 + 0.8,
          vz: (Math.random() - 0.5) * 1.8,
          color: i % 3 === 0 ? 0xffea9c : i % 2 === 0 ? 0x64c2ff : 0xe0f6ff,
          life: 0.42 + Math.random() * 0.34,
          startScale: 0.22 + Math.random() * 0.16,
          gravity: -4.2,
          drag: 2.2,
        })
      }
      doScreenShake(0.28 * scale, 0.22, 0.16 * scale)
      pulseStageLight(0x52b6ff, 4.2, tx)
      return
    }

    if (style === 'intimidate') {
      // 爆裂赤橙火星＋雙層地面震波擴散環＋強震屏！
      spawnRing({
        x: tx,
        y: ty,
        z: tz + 0.1,
        tex: shockwaveTex,
        color: 0xff7a29,
        startScale: 0.5 * scale,
        endScale: 3.1 * scale,
        life: 0.42,
        peakOpacity: 1.0,
      })
      spawnRing({
        x: tx,
        y: floorY + 0.04,
        z: tz,
        tex: shockwaveTex,
        color: 0xff4c1c,
        startScale: 0.55 * scale,
        endScale: 4.1 * scale,
        life: 0.54,
        flat: true,
        peakOpacity: 0.92,
      })
      spawnRing({
        x: tx,
        y: floorY + 0.05,
        z: tz,
        tex: shockwaveTex,
        color: 0xffcf54,
        startScale: 0.35 * scale,
        endScale: 2.9 * scale,
        life: 0.38,
        flat: true,
        peakOpacity: 0.85,
      })
      for (let i = 0; i < 38; i++) {
        const a = Math.random() * Math.PI * 2
        const spd = (2.6 + Math.random() * 4.4) * scale
        spawnSpark({
          x: tx + (Math.random() - 0.5) * 0.3,
          y: ty + (Math.random() - 0.5) * 0.3,
          z: tz,
          vx: Math.cos(a) * spd,
          vy: Math.abs(Math.sin(a)) * spd * 0.95 + 1.2,
          vz: (Math.random() - 0.5) * 2.2,
          color: i % 4 === 0 ? 0xfff2b2 : i % 2 === 0 ? 0xff541c : 0xffa62b,
          life: 0.48 + Math.random() * 0.44,
          startScale: 0.24 + Math.random() * 0.22,
          gravity: -5.8,
          drag: 1.6,
        })
      }
      doScreenShake(0.58 * scale, 0.34, 0.32 * scale)
      pulseStageLight(0xff5a1f, 5.8, tx)
      return
    }

    if (style === 'charm') {
      // 心形光漣漪＋漫天飄散粉金光瓣！
      spawnRing({
        x: tx,
        y: ty + 0.08,
        z: tz + 0.14,
        tex: heartRingTex,
        color: 0xff82c6,
        startScale: 0.55 * scale,
        endScale: 2.75 * scale,
        life: 0.68,
        riseY: 0.42,
        peakOpacity: 0.92,
      })
      spawnRing({
        x: tx,
        y: floorY + 0.04,
        z: tz,
        tex: shockwaveTex,
        color: 0xff9bd2,
        startScale: 0.5 * scale,
        endScale: 2.6 * scale,
        life: 0.58,
        flat: true,
        peakOpacity: 0.65,
      })
      for (let i = 0; i < 30; i++) {
        const a = Math.random() * Math.PI * 2
        const spd = (1.1 + Math.random() * 2.4) * scale
        const isHeart = i % 3 === 0
        spawnSpark({
          x: tx + (Math.random() - 0.5) * 0.45,
          y: ty + (Math.random() - 0.5) * 0.45,
          z: tz + (Math.random() - 0.5) * 0.4,
          vx: Math.cos(a) * spd,
          vy: 0.8 + Math.random() * 2.1,
          vz: (Math.random() - 0.5) * 1.4,
          color: i % 4 === 0 ? 0xffe9a8 : i % 2 === 0 ? 0xff74bc : 0xffbce2,
          life: 0.72 + Math.random() * 0.56,
          startScale: isHeart ? 0.28 + Math.random() * 0.16 : 0.18 + Math.random() * 0.14,
          endScale: 0.03,
          gravity: -1.15,
          drag: 1.75,
          tex: isHeart ? heartFillTex : bokehTex,
          spin: (Math.random() - 0.5) * 5.2,
        })
      }
      doScreenShake(0.16 * scale, 0.2, 0.12 * scale)
      pulseStageLight(0xff74be, 3.8, tx)
      return
    }

    if (style === 'break') {
      // 論點碎裂震撼爆破：42 枚 3D 翻滾金晶碎片＋雙重光爆震波＋40 火花＋強震屏微距推進！
      spawnRing({
        x: tx,
        y: ty,
        z: tz + 0.16,
        tex: lawCircleTex,
        color: 0xffe48a,
        startScale: 0.65 * scale,
        endScale: 3.8 * scale,
        life: 0.62,
        spinZ: -4.2,
        peakOpacity: 1.0,
      })
      spawnRing({
        x: tx,
        y: ty,
        z: tz + 0.14,
        tex: shockwaveTex,
        color: 0xffffff,
        startScale: 0.45 * scale,
        endScale: 3.9 * scale,
        life: 0.44,
        peakOpacity: 1.0,
      })
      spawnRing({
        x: tx,
        y: floorY + 0.05,
        z: tz,
        tex: shockwaveTex,
        color: 0xffb845,
        startScale: 0.6 * scale,
        endScale: 4.8 * scale,
        life: 0.58,
        flat: true,
        peakOpacity: 0.94,
      })
      for (let i = 0; i < 42; i++) {
        const a = Math.random() * Math.PI * 2
        const spd = (2.8 + Math.random() * 4.6) * scale
        const isGold = i % 2 === 0
        const sMat = new THREE.MeshStandardMaterial({
          color: isGold ? 0xffe184 : 0x9ce2ff,
          emissive: isGold ? 0xff9e2c : 0x4da8ff,
          emissiveIntensity: 0.95,
          roughness: 0.2,
          metalness: 0.85,
          transparent: true,
          opacity: 1,
        })
        const sh = new THREE.Mesh(shardGeo, sMat)
        sh.position.set(tx + (Math.random() - 0.5) * 0.4, ty + (Math.random() - 0.5) * 0.4, tz)
        sh.scale.set(0.6 + Math.random() * 0.8, 1.0 + Math.random() * 0.9, 0.35 + Math.random() * 0.4)
        scene.add(sh)
        activeShards.push({
          mesh: sh,
          mat: sMat,
          vx: Math.cos(a) * spd,
          vy: 1.6 + Math.random() * 3.8,
          vz: (Math.random() - 0.5) * 3.2,
          rx: (Math.random() - 0.5) * 14,
          ry: (Math.random() - 0.5) * 14,
          rz: (Math.random() - 0.5) * 14,
          age: 0,
          life: 0.72 + Math.random() * 0.48,
        })
      }
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2
        const spd = (2.5 + Math.random() * 5.2) * scale
        spawnSpark({
          x: tx,
          y: ty,
          z: tz,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd + 1.2,
          vz: (Math.random() - 0.5) * 2.5,
          color: i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xffcf54 : 0xff7038,
          life: 0.55 + Math.random() * 0.42,
          startScale: 0.26 + Math.random() * 0.2,
          gravity: -5.2,
          drag: 1.5,
        })
      }
      doScreenShake(0.86 * scale, 0.46, 0.46 * scale)
      pulseStageLight(0xffd970, 7.2, tx)
      return
    }

    // enemy（敵方紅紫重擊爆裂）
    spawnRing({
      x: tx,
      y: ty,
      z: tz + 0.12,
      tex: shockwaveTex,
      color: 0xff4a58,
      startScale: 0.5 * scale,
      endScale: 2.9 * scale,
      life: 0.44,
      peakOpacity: 0.95,
    })
    spawnRing({
      x: tx,
      y: floorY + 0.04,
      z: tz,
      tex: shockwaveTex,
      color: 0xd9384a,
      startScale: 0.5 * scale,
      endScale: 3.1 * scale,
      life: 0.48,
      flat: true,
      peakOpacity: 0.78,
    })
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2
      const spd = (2.2 + Math.random() * 3.6) * scale
      spawnSpark({
        x: tx,
        y: ty,
        z: tz,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.85 + 0.9,
        vz: (Math.random() - 0.5) * 1.8,
        color: i % 3 === 0 ? 0xffb370 : 0xff3b4d,
        life: 0.42 + Math.random() * 0.35,
        startScale: 0.22 + Math.random() * 0.18,
        gravity: -4.8,
        drag: 1.8,
      })
    }
    doScreenShake(0.46 * scale, 0.3, 0.24 * scale)
    pulseStageLight(0xff4252, 4.8, tx)
  }

  // ── 飛彈生成器（依流派打造專屬立體幾何＋雙螺旋／符文飛刃／熔岩隕星！） ──
  const spawnStyleProjectile = (side: 'player' | 'enemy', style: DebateActionStyle) => {
    const fromX = side === 'player' ? playerBaseX + 0.55 : enemyBaseX - 0.55
    const toX = side === 'player' ? enemyBaseX - 0.18 : playerBaseX + 0.18
    const grp = new THREE.Group()
    grp.position.set(fromX, floorY + 1.15, 0.42)
    scene.add(grp)

    const mats: THREE.Material[] = []
    let extraA: THREE.Object3D | undefined
    let extraB: THREE.Object3D | undefined
    let speed = 3.2
    let arcH = 0.72

    if (style === 'logic') {
      // 高速寶藍符文飛刃＋旋轉金光外環
      speed = 3.85
      arcH = 0.42
      const bladeMat = new THREE.MeshBasicMaterial({ color: 0xb8ecff })
      const blade = new THREE.Mesh(logicBladeGeo, bladeMat)
      blade.scale.set(2.35, 0.52, 0.52)
      grp.add(blade)
      mats.push(bladeMat)

      const haloMat = new THREE.SpriteMaterial({
        map: bokehTex,
        color: 0x44aaff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const halo = new THREE.Sprite(haloMat)
      halo.scale.set(1.15, 0.72, 1)
      grp.add(halo)
      mats.push(haloMat)

      const ringMat = new THREE.MeshBasicMaterial({
        map: lawCircleTex,
        color: 0x99deff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const ring = new THREE.Mesh(flatPlaneGeo, ringMat)
      ring.scale.setScalar(0.88)
      grp.add(ring)
      mats.push(ringMat)
      extraA = ring
    } else if (style === 'intimidate') {
      // 炙熱熔岩隕星重錘
      speed = 2.9
      arcH = 1.18
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xff7722,
        emissive: 0xff4500,
        emissiveIntensity: 2.2,
        roughness: 0.35,
      })
      const rock = new THREE.Mesh(meteorGeo, coreMat)
      grp.add(rock)
      mats.push(coreMat)
      extraA = rock

      const coronaMat = new THREE.SpriteMaterial({
        map: warmHaloTex,
        color: 0xff7824,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const corona = new THREE.Sprite(coronaMat)
      corona.scale.setScalar(1.65)
      grp.add(corona)
      mats.push(coronaMat)
    } else if (style === 'charm') {
      // 優雅雙螺旋玫瑰粉心光流
      speed = 2.65
      arcH = 0.65
      const m1 = new THREE.MeshBasicMaterial({ color: 0xff88ca })
      const m2 = new THREE.MeshBasicMaterial({ color: 0xffe6a6 })
      const orbA = new THREE.Mesh(charmOrbGeo, m1)
      const orbB = new THREE.Mesh(charmOrbGeo, m2)
      grp.add(orbA, orbB)
      mats.push(m1, m2)

      const gMat = new THREE.SpriteMaterial({
        map: heartFillTex,
        color: 0xff7ec6,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const heartGlow = new THREE.Sprite(gMat)
      heartGlow.scale.setScalar(0.85)
      orbA.add(heartGlow)
      mats.push(gMat)

      extraA = orbA
      extraB = orbB
    } else {
      // 敵方紅紫新月斬擊波
      speed = 3.45
      arcH = 0.54
      const sMat = new THREE.MeshBasicMaterial({
        color: 0xff4a58,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
      const slash = new THREE.Mesh(enemySlashGeo, sMat)
      slash.rotation.z = side === 'enemy' ? Math.PI : 0
      slash.scale.setScalar(1.45)
      grp.add(slash)
      mats.push(sMat)
      extraA = slash

      const glowMat = new THREE.SpriteMaterial({
        map: bokehTex,
        color: 0xff3b4d,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const glow = new THREE.Sprite(glowMat)
      glow.scale.setScalar(1.25)
      grp.add(glow)
      mats.push(glowMat)
    }

    activeProjectiles.push({
      style,
      side,
      group: grp,
      extraA,
      extraB,
      materials: mats,
      t: 0,
      speed,
      fromX,
      toX,
      arcH,
      trailAcc: 0,
    })
  }

  // ── 角色動作狀態機 ──
  let playerLunge = 0
  let enemyLunge = 0
  let playerHit = 0
  let enemyHit = 0
  let playerPoseMode: 'idle' | 'attack' | 'defend' | 'hurt' = 'idle'
  let enemyPoseMode: 'idle' | 'attack' | 'hurt' = 'idle'
  let playerPoseTimer = 0
  let enemyPoseTimer = 0
  let charmWavering = false
  let pointerX = 0
  let pointerY = 0

  const setPlayerPose = (mode: 'idle' | 'attack' | 'defend' | 'hurt', dur = 0) => {
    playerPoseMode = mode
    playerPoseTimer = dur
    const nextTex =
      mode === 'attack'
        ? playerTexAttack
        : mode === 'defend'
          ? playerTexDefend
          : mode === 'hurt'
            ? playerTexHurt
            : playerTexIdle
    if (playerMat.map !== nextTex) {
      playerMat.map = nextTex
      playerMat.needsUpdate = true
    }
  }

  const setEnemyPose = (mode: 'idle' | 'attack' | 'hurt', dur = 0) => {
    enemyPoseMode = mode
    enemyPoseTimer = dur
    const nextTex = mode === 'attack' ? enemyTexAttack : mode === 'hurt' ? enemyTexHurt : enemyTexIdle
    if (enemyMat.map !== nextTex) {
      enemyMat.map = nextTex
      enemyMat.needsUpdate = true
    }
  }

  const onPointerMove = (e: PointerEvent) => {
    const rect = container.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2
    pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2
  }
  window.addEventListener('pointermove', onPointerMove, { passive: true })

  const ro = new ResizeObserver(() => {
    const nw = Math.max(container.clientWidth, 320)
    const nh = Math.max(container.clientHeight, 240)
    camera.aspect = nw / nh
    camera.updateProjectionMatrix()
    renderer.setSize(nw, nh)
    updateBackdropCover(nw, nh)
  })
  ro.observe(container)

  const proj = new THREE.Vector3()
  const projectPt = (x: number, y: number, z: number, cw: number, ch: number) => {
    proj.set(x, y, z).project(camera)
    return {
      x: (proj.x * 0.5 + 0.5) * cw,
      y: (-proj.y * 0.5 + 0.5) * ch,
    }
  }

  let disposed = false
  let rafId = 0
  let lastMs = performance.now()
  let lastAnchorMs = -100

  const tick = (nowMs: number) => {
    if (disposed) return
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000))
    lastMs = nowMs
    const t = nowMs * 0.001

    // 1. 背景幕平滑淡入＋爐火呼吸
    if (backdropUniforms.uReady.value < backdropTargetReady) {
      backdropUniforms.uReady.value = Math.min(1, backdropUniforms.uReady.value + dt * 4.2)
    }
    const fireWave = Math.sin(t * 6.8) * 0.5 + Math.cos(t * 11.4) * 0.35 + Math.sin(t * 17.2) * 0.15
    backdropUniforms.uFirePulse.value = fireWave * 0.5 + 0.5

    // 2. 視差運鏡＋震屏＋微距推進（Zoom Punch）
    zoomPunchCur += (zoomPunchTarget - zoomPunchCur) * Math.min(1, dt * 16)
    zoomPunchTarget = Math.max(0, zoomPunchTarget - dt * 2.2)

    let shakeX = 0
    let shakeY = 0
    let shakeRoll = 0
    if (shakeElapsed < shakeDuration) {
      shakeElapsed += dt
      const rem = Math.max(0, 1 - shakeElapsed / shakeDuration)
      const amp = shakeIntensity * rem * rem
      shakeX = (Math.sin(t * 68) * 0.65 + Math.cos(t * 107) * 0.35) * amp * 0.28
      shakeY = (Math.cos(t * 74) * 0.65 + Math.sin(t * 113) * 0.35) * amp * 0.22
      shakeRoll = Math.sin(t * 61) * amp * 0.014
      if (shakeElapsed >= shakeDuration) shakeIntensity = 0
    }

    const targetCamX = pointerX * 0.26
    const targetCamY = baseCamPos.y - pointerY * 0.1
    const targetCamZ = baseCamPos.z - zoomPunchCur
    camera.position.x += (targetCamX - camera.position.x) * Math.min(1, dt * 4.0)
    camera.position.y += (targetCamY - camera.position.y) * Math.min(1, dt * 4.0)
    camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, dt * 10.0)

    const savedX = camera.position.x
    const savedY = camera.position.y
    camera.position.x += shakeX
    camera.position.y += shakeY
    camera.lookAt(baseLookAt.x + shakeX * 0.35, baseLookAt.y + shakeY * 0.3, baseLookAt.z)
    if (shakeRoll !== 0) camera.rotateZ(shakeRoll)

    // 3. 動態火盆火苗＋實時暖光＋體積陽光柱＋律法符文呼吸
    centerGlowLight.intensity =
      preset.centerGlowIntensity * (isNight ? 1.15 : 0.85) + fireWave * 0.28

    for (const b of braziers) {
      const f1 = Math.sin(t * 8.4 + b.phase)
      const f2 = Math.cos(t * 13.7 + b.phase * 1.6)
      const scaleY = 1 + f1 * 0.14 + f2 * 0.07
      const scaleX = 1 - f1 * 0.06 + f2 * 0.05
      const sway = Math.sin(t * 5.8 + b.phase) * 0.065
      for (let i = 0; i < b.outerFlames.length; i++) {
        const of = b.outerFlames[i]!
        of.scale.set(scaleX, scaleY + (i === 1 ? 0.08 : 0), 1)
        of.rotation.z = sway * (i % 2 === 0 ? 1 : -0.7)
      }
      for (let i = 0; i < b.innerFlames.length; i++) {
        const inf = b.innerFlames[i]!
        inf.scale.set(1 + f2 * 0.08, 1 + f1 * 0.18, 1)
        inf.rotation.z = -sway * 0.8
      }
      const haloSc = 1.85 + f1 * 0.18 + f2 * 0.08
      b.halo.scale.set(haloSc, haloSc, 1)
      b.light.intensity = (isNight ? 3.25 : 2.15) + f1 * 0.42 + f2 * 0.24
      b.light.position.set(
        b.baseLightPos.x + Math.sin(t * 9.2 + b.phase) * 0.04,
        b.baseLightPos.y + f2 * 0.03,
        b.baseLightPos.z,
      )
    }

    // 動態打擊舞台光與圓台律法符文脈衝衰減
    if (impactLightIntensity > 0.01) {
      impactLightIntensity = Math.max(0, impactLightIntensity - dt * 11.5)
      impactLight.intensity = impactLightIntensity
    } else {
      impactLight.intensity = 0
    }
    if (runePulseBoost > 0) {
      runePulseBoost = Math.max(0, runePulseBoost - dt * 1.45)
    } else {
      runeTargetColor.copy(runeIdleColor)
    }
    runeCurrentColor.lerp(runeTargetColor, Math.min(1, dt * 6.5))
    runeMat.color.copy(runeCurrentColor)
    runeMat.opacity = (isNight ? 0.36 : 0.26) + Math.sin(t * 2.1) * 0.06 + runePulseBoost * 0.42
    runeDisc.rotation.z = Math.sin(t * 0.22) * 0.04

    // 體積陽光柱輕柔呼吸與微移
    for (const gr of godRays) {
      const pulse = 0.78 + Math.sin(t * gr.speed + gr.phase) * 0.22
      gr.mat.opacity = gr.baseOpacity * pulse
      gr.mesh.position.x = gr.baseX + Math.sin(t * 0.28 + gr.phase) * 0.18
    }

    // 96 顆柔和圓光漂浮微粒（帶平順漸入漸出，零生硬跳變！）
    const posAttr = pGeo.getAttribute('position') as THREE.BufferAttribute
    const colAttr = pGeo.getAttribute('color') as THREE.BufferAttribute
    for (let i = 0; i < particleCount; i++) {
      let px = posAttr.getX(i)
      let py = posAttr.getY(i) + dt * pSpeed[i]!
      const minY = i < 24 ? bowlTopY + 0.18 : 0.22
      const maxY = i < 24 ? bowlTopY + 3.2 : 5.45
      if (py > maxY) {
        py = minY
        if (i < 24) {
          const bx = i < 12 ? -4.06 : 4.06
          px = bx + (Math.random() - 0.5) * 0.42
        } else {
          px = (Math.random() - 0.5) * 13.5
        }
      }
      px += Math.sin(t * 1.4 + pPhase[i]!) * dt * pDrift[i]!
      posAttr.setXY(i, px, py)

      const lifeU = (py - minY) / (maxY - minY)
      const fade = Math.sin(Math.max(0, Math.min(1, lifeU)) * Math.PI) * (0.65 + 0.35 * Math.sin(t * 3.2 + pPhase[i]!))
      colAttr.setXYZ(i, pBaseCol[i * 3]! * fade, pBaseCol[i * 3 + 1]! * fade, pBaseCol[i * 3 + 2]! * fade)
    }
    posAttr.needsUpdate = true
    colAttr.needsUpdate = true

    // 4. 角色動作幀計時器、衝刺躍步、受擊震退與呼吸
    if (playerPoseTimer > 0) {
      playerPoseTimer -= dt
      if (playerPoseTimer <= 0 && playerPoseMode !== 'idle') setPlayerPose('idle')
    }
    if (enemyPoseTimer > 0) {
      enemyPoseTimer -= dt
      if (enemyPoseTimer <= 0 && enemyPoseMode !== 'idle') setEnemyPose('idle')
    }

    if (playerLunge > 0) playerLunge = Math.max(0, playerLunge - dt * 2.65)
    if (enemyLunge > 0) enemyLunge = Math.max(0, enemyLunge - dt * 2.65)
    if (playerHit > 0) playerHit = Math.max(0, playerHit - dt * 2.85)
    if (enemyHit > 0) enemyHit = Math.max(0, enemyHit - dt * 2.85)

    const pLungeArc = Math.sin(playerLunge * Math.PI)
    const pLungeX = pLungeArc * 1.08
    const pLungeHop = pLungeArc * 0.24
    const pHitX = -Math.sin(playerHit * Math.PI * 3.5) * 0.22 * playerHit - playerHit * 0.12
    const pBreath = Math.sin(t * 2.8) * 0.03
    playerSprite.position.set(
      playerBaseX + pLungeX + pHitX,
      floorY + actorHeight * 0.485 + pBreath + pLungeHop,
      playerBaseZ,
    )
    const pSquashX = 1 - pBreath * 0.32 + pLungeArc * 0.08 - playerHit * 0.06
    const pSquashY = 1 + pBreath * 0.52 - pLungeArc * 0.05 + playerHit * 0.05
    playerSprite.scale.set(actorHeight * pSquashX, actorHeight * pSquashY, 1)
    playerShadow.position.x = playerSprite.position.x
    playerShadow.scale.setScalar(1 - pLungeHop * 0.42)
    playerRing.position.x = playerSprite.position.x
    playerMat.color.setHex(playerHit > 0.22 ? 0xff9e9e : 0xffffff)

    const eLungeArc = Math.sin(enemyLunge * Math.PI)
    const eLungeX = -eLungeArc * 1.08
    const eLungeHop = eLungeArc * 0.24
    const eHitX = Math.sin(enemyHit * Math.PI * 3.5) * 0.22 * enemyHit + enemyHit * 0.12
    const eBreath = Math.sin(t * 2.6 + 1.2) * 0.03
    enemySprite.position.set(
      enemyBaseX + eLungeX + eHitX,
      floorY + actorHeight * 0.485 + eBreath + eLungeHop,
      enemyBaseZ,
    )
    const eSquashX = 1 - eBreath * 0.32 + eLungeArc * 0.08 - enemyHit * 0.06
    const eSquashY = 1 + eBreath * 0.52 - eLungeArc * 0.05 + enemyHit * 0.05
    enemySprite.scale.set(actorHeight * eSquashX, actorHeight * eSquashY, 1)
    enemyShadow.position.x = enemySprite.position.x
    enemyShadow.scale.setScalar(1 - eLungeHop * 0.42)
    enemyRing.position.x = enemySprite.position.x
    enemyMat.color.setHex(enemyHit > 0.22 ? 0xff9e9e : charmWavering ? 0xffe0ef : 0xffffff)

    // 心防動搖魅惑粉金光環＋持續飄升粉心微粒
    if (charmWavering) {
      enemyRingMat.opacity = 0.58 + Math.sin(t * 4.8) * 0.2
      enemyRingMat.color.setHex(0xff7ec8)
      charmHalo.position.x = enemySprite.position.x
      charmHaloMat.opacity = 0.28 + Math.sin(t * 3.6) * 0.12
      const chSc = 1.95 + Math.sin(t * 2.4) * 0.12
      charmHalo.scale.set(chSc, chSc, 1)
      charmParticleAcc += dt
      if (charmParticleAcc > 0.24) {
        charmParticleAcc = 0
        spawnSpark({
          x: enemySprite.position.x + (Math.random() - 0.5) * 1.1,
          y: floorY + 0.35 + Math.random() * 0.9,
          z: enemyBaseZ + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 0.35,
          vy: 0.72 + Math.random() * 0.55,
          vz: 0,
          color: Math.random() > 0.35 ? 0xff82ca : 0xffe6a6,
          life: 1.05,
          startScale: 0.22,
          endScale: 0.04,
          gravity: 0.1,
          drag: 0.6,
          tex: heartFillTex,
        })
      }
    } else {
      enemyRingMat.opacity = 0.42
      enemyRingMat.color.setHex(0xffffff)
      charmHaloMat.opacity = Math.max(0, charmHaloMat.opacity - dt * 2.5)
    }

    // 圍觀路人自然微動與偶爾小跳呼應
    for (const se of specEntries) {
      const hop = Math.max(0, Math.sin(t * 2.1 + se.phase) - 0.87) * 0.95
      se.sprite.position.y = se.baseY + hop
    }

    // 5. 更新飛行流派特效束
    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
      const pr = activeProjectiles[i]!
      pr.t += dt * pr.speed
      if (pr.t >= 1) {
        const hitSide: 'player' | 'enemy' = pr.side === 'player' ? 'enemy' : 'player'
        doTriggerBurst(hitSide, pr.style, 1)
        if (hitSide === 'enemy') {
          enemyHit = Math.max(enemyHit, 0.85)
          setEnemyPose('hurt', 0.36)
        } else {
          playerHit = Math.max(playerHit, 0.85)
          setPlayerPose('hurt', 0.36)
        }
        scene.remove(pr.group)
        for (const m of pr.materials) m.dispose()
        activeProjectiles.splice(i, 1)
      } else {
        const u = pr.t
        const x = THREE.MathUtils.lerp(pr.fromX, pr.toX, u)
        const y = floorY + 1.12 + Math.sin(u * Math.PI) * pr.arcH
        pr.group.position.set(x, y, 0.44)

        if (pr.style === 'logic') {
          if (pr.extraA) pr.extraA.rotation.z += dt * 12
          pr.group.rotation.z = (pr.toX > pr.fromX ? 1 : -1) * Math.cos(u * Math.PI) * 0.25
        } else if (pr.style === 'intimidate') {
          if (pr.extraA) {
            pr.extraA.rotation.x += dt * 9
            pr.extraA.rotation.y += dt * 11
          }
          const sc = 0.88 + Math.sin(u * Math.PI) * 0.45
          pr.group.scale.setScalar(sc)
        } else if (pr.style === 'charm') {
          // 雙螺旋優雅纏繞軌跡
          const ang = u * Math.PI * 6.5
          const rad = 0.26 * Math.sin(u * Math.PI) + 0.09
          if (pr.extraA) pr.extraA.position.set(0, Math.sin(ang) * rad, Math.cos(ang) * rad)
          if (pr.extraB) pr.extraB.position.set(0, -Math.sin(ang) * rad, -Math.cos(ang) * rad)
        } else if (pr.extraA) {
          pr.extraA.rotation.z += dt * (pr.side === 'enemy' ? -10 : 10)
        }

        // 持續沿途拋撒流派拖尾光粒
        pr.trailAcc += dt
        if (pr.trailAcc >= 0.018) {
          pr.trailAcc = 0
          const trailColor =
            pr.style === 'logic'
              ? 0x6ac6ff
              : pr.style === 'intimidate'
                ? 0xff7024
                : pr.style === 'charm'
                  ? 0xff82c8
                  : 0xff4558
          spawnSpark({
            x: x + (Math.random() - 0.5) * 0.16,
            y: y + (Math.random() - 0.5) * 0.16,
            z: 0.42 + (Math.random() - 0.5) * 0.12,
            vx: (Math.random() - 0.5) * 0.55,
            vy: (Math.random() - 0.3) * 0.65,
            vz: 0,
            color: trailColor,
            life: pr.style === 'charm' ? 0.48 : 0.28,
            startScale: pr.style === 'intimidate' ? 0.28 : 0.2,
            endScale: 0.02,
            gravity: pr.style === 'charm' ? -0.4 : -1.5,
            drag: 2.2,
            tex: pr.style === 'charm' && Math.random() > 0.5 ? heartFillTex : bokehTex,
          })
        }
      }
    }

    // 6. 更新擴散法陣／震波光環
    for (let i = activeRings.length - 1; i >= 0; i--) {
      const r = activeRings[i]!
      r.age += dt
      if (r.age >= r.life) {
        scene.remove(r.mesh)
        r.mat.dispose()
        activeRings.splice(i, 1)
      } else {
        const u = r.age / r.life
        const ease = 1 - Math.pow(1 - u, 3)
        r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, ease))
        r.mat.opacity = r.peakOpacity * Math.pow(1 - u, 1.45)
        if (r.spinZ !== 0) r.mesh.rotation.z += r.spinZ * dt
        if (r.riseY !== 0) r.mesh.position.y += r.riseY * dt
      }
    }

    // 7. 更新 3D 鎏金護盾穹頂
    for (let i = activeShields.length - 1; i >= 0; i--) {
      const sh = activeShields[i]!
      sh.age += dt
      if (sh.age >= sh.life) {
        scene.remove(sh.group)
        sh.domeMat.dispose()
        sh.ringMat.dispose()
        activeShields.splice(i, 1)
      } else {
        const u = sh.age / sh.life
        const fadeIn = Math.min(1, u * 5.5)
        const fadeOut = Math.pow(1 - Math.max(0, (u - 0.35) / 0.65), 1.5)
        const alpha = fadeIn * fadeOut
        sh.domeMat.opacity = alpha * 0.68
        sh.ringMat.opacity = alpha * 0.85
        sh.group.rotation.y += dt * 1.4
        sh.ringA.position.y = 0.18 + u * 1.45
        sh.ringB.position.y = 1.15 - u * 0.72
      }
    }

    // 8. 更新 3D 翻滾碎裂晶體
    for (let i = activeShards.length - 1; i >= 0; i--) {
      const sh = activeShards[i]!
      sh.age += dt
      if (sh.age >= sh.life) {
        scene.remove(sh.mesh)
        sh.mat.dispose()
        activeShards.splice(i, 1)
      } else {
        const u = sh.age / sh.life
        sh.vy -= 9.2 * dt
        sh.mesh.position.x += sh.vx * dt
        sh.mesh.position.y += sh.vy * dt
        sh.mesh.position.z += sh.vz * dt
        if (sh.mesh.position.y < floorY + 0.04) {
          sh.mesh.position.y = floorY + 0.04
          sh.vy *= -0.35
          sh.vx *= 0.7
          sh.vz *= 0.7
        }
        sh.mesh.rotation.x += sh.rx * dt
        sh.mesh.rotation.y += sh.ry * dt
        sh.mesh.rotation.z += sh.rz * dt
        sh.mat.opacity = 1 - Math.pow(u, 2)
      }
    }

    // 9. 更新火花／光瓣／金粒池
    for (let i = activeSparks.length - 1; i >= 0; i--) {
      const sp = activeSparks[i]!
      sp.age += dt
      if (sp.age >= sp.life) {
        scene.remove(sp.sprite)
        sp.sprite.material.dispose()
        activeSparks.splice(i, 1)
      } else {
        const u = sp.age / sp.life
        const damp = Math.exp(-sp.drag * dt)
        sp.vx *= damp
        sp.vz *= damp
        sp.vy += sp.gravity * dt
        sp.sprite.position.x += sp.vx * dt
        sp.sprite.position.y += sp.vy * dt
        sp.sprite.position.z += sp.vz * dt
        const sc = THREE.MathUtils.lerp(sp.startScale, sp.endScale, u)
        sp.sprite.scale.setScalar(sc)
        sp.sprite.material.opacity = Math.pow(1 - u, 1.35)
        if (sp.spin !== 0) sp.sprite.material.rotation += sp.spin * dt
      }
    }

    renderer.render(scene, camera)

    // 還原鏡頭未震動基礎位姿供下幀平滑插值（同時先保留本幀震動矩陣完成精準錨點投影）
    if (nowMs - lastAnchorMs > 30) {
      lastAnchorMs = nowMs
      const cw = container.clientWidth
      const ch = container.clientHeight
      if (cw > 0 && ch > 0) {
        onAnchors({
          leftHead: projectPt(playerSprite.position.x, floorY + actorHeight + 0.16, playerBaseZ, cw, ch),
          leftFoot: projectPt(playerSprite.position.x, floorY - 0.04, playerBaseZ, cw, ch),
          rightHead: projectPt(enemySprite.position.x, floorY + actorHeight + 0.16, enemyBaseZ, cw, ch),
          rightFoot: projectPt(enemySprite.position.x, floorY - 0.04, enemyBaseZ, cw, ch),
          spectators: specEntries.map((se) => ({
            id: se.id,
            ...projectPt(se.sprite.position.x, se.baseY + specHeight * 0.56, se.sprite.position.z, cw, ch),
          })),
        })
      }
    }

    camera.position.x = savedX
    camera.position.y = savedY

    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)

  return {
    triggerAction(side, style) {
      if (side === 'player') {
        playerLunge = 1
        if (style === 'neutral') {
          setPlayerPose('defend', 0.44)
          spawnShieldDome(playerBaseX, playerBaseZ, 1)
        } else {
          setPlayerPose('attack', 0.4)
          spawnStyleProjectile('player', style)
        }
      } else {
        enemyLunge = 1
        setEnemyPose('attack', 0.4)
        spawnStyleProjectile('enemy', style === 'neutral' ? 'enemy' : style)
      }
    },
    triggerHit(side) {
      if (side === 'player') {
        playerHit = 1
        setPlayerPose('hurt', 0.38)
        doScreenShake(0.32, 0.24, 0.14)
      } else {
        enemyHit = 1
        setEnemyPose('hurt', 0.38)
        doScreenShake(0.24, 0.2, 0.12)
      }
    },
    setCharmWavering(wavering) {
      charmWavering = wavering
    },
    triggerArgBreak(side) {
      if (side === 'player') {
        playerHit = 1
        setPlayerPose('hurt', 0.48)
      } else {
        enemyHit = 1
        setEnemyPose('hurt', 0.48)
      }
      doTriggerBurst(side, 'break', 1.12)
    },
    triggerScreenShake(intensity = 0.45, duration = 0.28, zoomPunch = 0.2) {
      doScreenShake(intensity, duration, zoomPunch)
    },
    triggerBurst(side, style = 'logic', scale = 1) {
      doTriggerBurst(side, style, scale)
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(rafId)
      ro.disconnect()
      window.removeEventListener('pointermove', onPointerMove)

      for (const pr of activeProjectiles) {
        scene.remove(pr.group)
        for (const m of pr.materials) m.dispose()
      }
      activeProjectiles.length = 0

      for (const r of activeRings) {
        scene.remove(r.mesh)
        r.mat.dispose()
      }
      activeRings.length = 0

      for (const sh of activeShields) {
        scene.remove(sh.group)
        sh.domeMat.dispose()
        sh.ringMat.dispose()
      }
      activeShields.length = 0

      for (const sh of activeShards) {
        scene.remove(sh.mesh)
        sh.mat.dispose()
      }
      activeShards.length = 0

      for (const sp of activeSparks) {
        scene.remove(sp.sprite)
        sp.sprite.material.dispose()
      }
      activeSparks.length = 0

      const seen = new Set<unknown>()
      disposeObject3D(scene, seen)
      for (const d of disposables) {
        if (!seen.has(d)) {
          seen.add(d)
          try {
            d.dispose()
          } catch {
            // ignore
          }
        }
      }
      disposables.length = 0
      disposeRenderer(renderer)
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}

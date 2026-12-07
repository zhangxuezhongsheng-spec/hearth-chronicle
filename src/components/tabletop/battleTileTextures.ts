// 12 種戰場地貌主題 × 5 種差異化高清變體地塊貼圖、側面剖面、動態水面紋理與 3D 道具材質庫
import * as THREE from 'three'
import { normalizeBattleTheme, type BattleTheme } from '@/engine/combatGrid'

export const TILE_VARIANT_COUNT = 5

export interface ThemeMaterialSet {
  /** 5 種截然不同的頂面變體材質（每種附帶獨立凹凸貼圖） */
  topMats: THREE.MeshStandardMaterial[]
  /** 2 種頂帽側面邊緣材質 */
  capSideMats: THREE.MeshStandardMaterial[]
  /** 2 種方塊柱身側面剖面材質 */
  bodySideMats: THREE.MeshStandardMaterial[]
  bottomMat: THREE.MeshStandardMaterial
  /** 困難地形（水窪／綠洲／熔岩池／泥沼）動態表面材質 */
  diffMat: THREE.MeshStandardMaterial
  /** 共用道具程序化細節材質（樹皮、砂岩、青石、原木、磚石） */
  barkMat: THREE.MeshStandardMaterial
  stoneMat: THREE.MeshStandardMaterial
  sandstoneMat: THREE.MeshStandardMaterial
  woodMat: THREE.MeshStandardMaterial
  textures: THREE.Texture[]
}

function hashStr(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function makeRng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function makeCanvas(size = 256, scale = 2): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = size * scale
  c.height = size * scale
  const ctx = c.getContext('2d')!
  if (scale !== 1) ctx.scale(scale, scale)
  return [c, ctx]
}

function drawTileBevel(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, lightAlpha = 0.2, darkAlpha = 0.32) {
  ctx.save()
  ctx.globalAlpha = 1
  ctx.strokeStyle = `rgba(255, 245, 220, ${lightAlpha})`
  ctx.lineWidth = 4
  ctx.strokeRect(4, 4, 248, 248)
  ctx.strokeStyle = `rgba(18, 12, 8, ${darkAlpha})`
  ctx.lineWidth = 3
  ctx.strokeRect(1.5, 1.5, 253, 253)
  ctx.restore()

  bctx.save()
  bctx.globalAlpha = 1
  bctx.strokeStyle = '#383838'
  bctx.lineWidth = 5
  bctx.strokeRect(2.5, 2.5, 251, 251)
  bctx.restore()
}

function scatterNoise(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, rng: () => number, cols: string[], count: number, rMin: number, rMax: number, alpha = 0.28) {
  for (let i = 0; i < count; i++) {
    const x = rng() * 256
    const y = rng() * 256
    const r = rMin + rng() * (rMax - rMin)
    ctx.fillStyle = cols[Math.floor(rng() * cols.length)]!
    ctx.globalAlpha = alpha * (0.6 + rng() * 0.7)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()

    bctx.fillStyle = rng() > 0.5 ? '#a2a2a2' : '#5e5e5e'
    bctx.globalAlpha = 0.24
    bctx.beginPath()
    bctx.arc(x, y, r * 0.72, 0, Math.PI * 2)
    bctx.fill()
  }
  ctx.globalAlpha = 1
  bctx.globalAlpha = 1
}

function drawPebbles(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, rng: () => number, count: number, cols: string[], minR = 3, maxR = 9) {
  for (let i = 0; i < count; i++) {
    const x = 14 + rng() * 228
    const y = 14 + rng() * 228
    const rx = minR + rng() * (maxR - minR)
    const ry = rx * (0.62 + rng() * 0.4)
    const ang = rng() * Math.PI
    // 陰影
    ctx.save()
    ctx.translate(x + 2, y + 2.5)
    ctx.rotate(ang)
    ctx.fillStyle = 'rgba(20, 12, 6, 0.34)'
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    // 石面
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(ang)
    ctx.fillStyle = cols[Math.floor(rng() * cols.length)]!
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255, 244, 224, 0.25)'
    ctx.beginPath()
    ctx.ellipse(-rx * 0.24, -ry * 0.24, rx * 0.45, ry * 0.36, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    bctx.save()
    bctx.translate(x, y)
    bctx.rotate(ang)
    bctx.fillStyle = '#d4d4d4'
    bctx.beginPath()
    bctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    bctx.fill()
    bctx.restore()
  }
}

function drawCracks(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, rng: () => number, count: number, strokeCol: string, width = 2.2) {
  for (let i = 0; i < count; i++) {
    let x = 22 + rng() * 212
    let y = 22 + rng() * 212
    const steps = 4 + Math.floor(rng() * 4)
    ctx.strokeStyle = strokeCol
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    bctx.strokeStyle = '#282828'
    bctx.lineWidth = width + 1.4
    ctx.beginPath()
    bctx.beginPath()
    ctx.moveTo(x, y)
    bctx.moveTo(x, y)
    let dir = rng() * Math.PI * 2
    for (let s = 0; s < steps; s++) {
      dir += (rng() - 0.5) * 1.15
      const len = 18 + rng() * 28
      x = Math.max(8, Math.min(248, x + Math.cos(dir) * len))
      y = Math.max(8, Math.min(248, y + Math.sin(dir) * len))
      ctx.lineTo(x, y)
      bctx.lineTo(x, y)
    }
    ctx.stroke()
    bctx.stroke()
  }
}

function drawDryTufts(ctx: CanvasRenderingContext2D, rng: () => number, count: number, colA: string, colB: string) {
  for (let i = 0; i < count; i++) {
    const cx = 24 + rng() * 208
    const cy = 24 + rng() * 208
    ctx.fillStyle = 'rgba(30, 18, 8, 0.24)'
    ctx.beginPath()
    ctx.ellipse(cx, cy + 3, 9, 4.5, 0, 0, Math.PI * 2)
    ctx.fill()
    const blades = 5 + Math.floor(rng() * 4)
    for (let b = 0; b < blades; b++) {
      const ang = -Math.PI * 0.92 + (b / Math.max(1, blades - 1)) * Math.PI * 0.84 + (rng() - 0.5) * 0.2
      const len = 7 + rng() * 9
      ctx.strokeStyle = b % 2 === 0 ? colA : colB
      ctx.lineWidth = 1.9
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.quadraticCurveTo(cx + Math.cos(ang) * len * 0.5, cy + Math.sin(ang) * len * 0.8, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len)
      ctx.stroke()
    }
  }
}

/** 繪製單張主題地塊頂面變體（5 種明顯不同地貌細節） */
function paintThemeTopVariant(theme: BattleTheme, variant: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(256)
  const [bc, bctx] = makeCanvas(256)
  const rng = makeRng(hashStr(`top_${theme}_v${variant}`))
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 256, 256)

  if (theme === 'desert') {
    const baseCols = ['#d4a460', '#c99352', '#c28c4e', '#cf9f5d', '#cc9957']
    ctx.fillStyle = baseCols[variant % baseCols.length]!
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#e6bf7e', '#b67d3d', '#dfb36f', '#a66b32'], 320, 2, 12, 0.24)

    if (variant === 0) {
      // 變體 0：風蝕波浪沙丘（立體明暗沙脊＋高光沙峰）
      for (let y = -12; y < 272; y += 26) {
        const amp = 8 + rng() * 6
        ctx.strokeStyle = 'rgba(130, 74, 24, 0.38)'
        ctx.lineWidth = 9
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.bezierCurveTo(85, y + amp, 170, y - amp, 256, y + 3)
        ctx.stroke()
        ctx.strokeStyle = 'rgba(255, 232, 176, 0.45)'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(0, y - 5)
        ctx.bezierCurveTo(85, y + amp - 5, 170, y - amp - 5, 256, y - 2)
        ctx.stroke()

        bctx.strokeStyle = '#c4c4c4'
        bctx.lineWidth = 10
        bctx.beginPath()
        bctx.moveTo(0, y - 3)
        bctx.bezierCurveTo(85, y + amp - 3, 170, y - amp - 3, 256, y)
        bctx.stroke()
      }
      drawPebbles(ctx, bctx, rng, 6, ['#9c6334', '#b87f4b', '#7d4d26'], 2.5, 5)
    } else if (variant === 1) {
      // 變體 1：赤岩裸露碎礫戈壁
      ctx.fillStyle = 'rgba(150, 82, 38, 0.42)'
      for (let i = 0; i < 4; i++) {
        ctx.beginPath()
        ctx.ellipse(45 + rng() * 165, 45 + rng() * 165, 36 + rng() * 32, 22 + rng() * 24, rng() * Math.PI, 0, Math.PI * 2)
        ctx.fill()
      }
      drawCracks(ctx, bctx, rng, 5, 'rgba(92, 46, 18, 0.5)', 2)
      drawPebbles(ctx, bctx, rng, 28, ['#8c4d26', '#a86538', '#6b3b1e', '#c9935b', '#75533a'], 3, 10)
    } else if (variant === 2) {
      // 變體 2：乾裂紅土鹽鹼龜裂地
      const pts: [number, number][] = []
      for (let gy = 0; gy < 5; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          pts.push([gx * 54 + 12 + (rng() - 0.5) * 24, gy * 54 + 12 + (rng() - 0.5) * 24])
        }
      }
      ctx.strokeStyle = 'rgba(96, 52, 22, 0.58)'
      ctx.lineWidth = 2.8
      bctx.strokeStyle = '#242424'
      bctx.lineWidth = 4.2
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const d = Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1])
          if (d < 72) {
            ctx.beginPath(); ctx.moveTo(pts[i]![0], pts[i]![1]); ctx.lineTo(pts[j]![0], pts[j]![1]); ctx.stroke()
            bctx.beginPath(); bctx.moveTo(pts[i]![0], pts[i]![1]); bctx.lineTo(pts[j]![0], pts[j]![1]); bctx.stroke()
          }
        }
      }
      // 鹽鹼泛白斑與旱草
      scatterNoise(ctx, bctx, rng, ['#efe0be', '#e0c692'], 38, 4, 14, 0.22)
      drawDryTufts(ctx, rng, 4, '#8b7e3c', '#b59a4a')
    } else if (variant === 3) {
      // 變體 3：半埋古遺蹟砂岩殘磚
      const bricks = [
        [24, 30, 88, 54], [122, 26, 98, 58],
        [36, 96, 106, 62], [154, 102, 74, 54],
        [44, 170, 92, 56], [148, 168, 76, 52],
      ]
      for (const [bx, by, bw, bh] of bricks) {
        if (rng() < 0.2) continue
        ctx.fillStyle = rng() > 0.5 ? '#b98b54' : '#a87844'
        ctx.fillRect(bx!, by!, bw!, bh!)
        ctx.strokeStyle = 'rgba(72, 42, 18, 0.65)'
        ctx.lineWidth = 3
        ctx.strokeRect(bx!, by!, bw!, bh!)
        ctx.strokeStyle = 'rgba(246, 218, 160, 0.35)'
        ctx.lineWidth = 1.6
        ctx.strokeRect(bx! + 6, by! + 6, bw! - 12, bh! - 12)
        bctx.fillStyle = '#bcbcbc'
        bctx.fillRect(bx! + 2, by! + 2, bw! - 4, bh! - 4)
        bctx.strokeStyle = '#2a2a2a'
        bctx.lineWidth = 4
        bctx.strokeRect(bx!, by!, bw!, bh!)
      }
      // 覆蓋流沙舌半掩石磚
      const sandGrad = ctx.createLinearGradient(0, 0, 256, 256)
      sandGrad.addColorStop(0, 'rgba(216, 172, 104, 0.72)')
      sandGrad.addColorStop(0.45, 'rgba(216, 172, 104, 0.08)')
      sandGrad.addColorStop(1, 'rgba(216, 172, 104, 0.64)')
      ctx.fillStyle = sandGrad
      ctx.fillRect(0, 0, 256, 256)
      drawPebbles(ctx, bctx, rng, 10, ['#8e5d32', '#6e4522'], 3, 7)
    } else {
      // 變體 4：商旅車轍與旱草沙地
      for (const off of [78, 168]) {
        ctx.strokeStyle = 'rgba(128, 74, 28, 0.45)'
        ctx.lineWidth = 14
        ctx.beginPath()
        ctx.moveTo(0, off)
        ctx.bezierCurveTo(84, off + 18, 172, off - 14, 256, off + 6)
        ctx.stroke()
        ctx.strokeStyle = 'rgba(248, 220, 162, 0.38)'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(0, off - 8)
        ctx.bezierCurveTo(84, off + 10, 172, off - 22, 256, off - 2)
        ctx.stroke()
        bctx.strokeStyle = '#404040'
        bctx.lineWidth = 14
        bctx.beginPath()
        bctx.moveTo(0, off)
        bctx.bezierCurveTo(84, off + 18, 172, off - 14, 256, off + 6)
        bctx.stroke()
      }
      drawDryTufts(ctx, rng, 8, '#7c8539', '#a89444')
      drawPebbles(ctx, bctx, rng, 12, ['#945d31', '#704421'], 2.5, 6)
    }
  } else if (theme === 'forest') {
    const baseCols = ['#5a8b3c', '#538338', '#629041', '#4d7c34', '#58863d']
    ctx.fillStyle = baseCols[variant % baseCols.length]!
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#72a849', '#3f6a29', '#83b555', '#4b7831'], 380, 4, 16, 0.25)

    if (variant === 0) {
      // 繁茂林間草叢
      drawDryTufts(ctx, rng, 18, '#87be56', '#386122')
      drawPebbles(ctx, bctx, rng, 4, ['#7b7a72', '#64665f'], 3, 6)
    } else if (variant === 1) {
      // 野花點綴空地
      drawDryTufts(ctx, rng, 12, '#7db54e', '#3c6825')
      for (let f = 0; f < 16; f++) {
        const fx = 20 + rng() * 216
        const fy = 20 + rng() * 216
        const col = f % 3 === 0 ? '#fff5c8' : f % 3 === 1 ? '#ffd86b' : '#f2c2d4'
        ctx.fillStyle = col
        for (let p = 0; p < 4; p++) {
          const a = (p / 4) * Math.PI * 2
          ctx.beginPath(); ctx.arc(fx + Math.cos(a) * 3, fy + Math.sin(a) * 3, 2.3, 0, Math.PI * 2); ctx.fill()
        }
        ctx.fillStyle = '#d98a1c'
        ctx.beginPath(); ctx.arc(fx, fy, 1.8, 0, Math.PI * 2); ctx.fill()
      }
    } else if (variant === 2) {
      // 林間泥徑與踏腳石
      ctx.strokeStyle = 'rgba(130, 92, 54, 0.72)'
      ctx.lineWidth = 64
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(0, 118)
      ctx.bezierCurveTo(82, 82, 166, 174, 256, 132)
      ctx.stroke()
      scatterNoise(ctx, bctx, rng, ['#94693f', '#6b4929'], 90, 2, 7, 0.25)
      drawPebbles(ctx, bctx, rng, 10, ['#8e9088', '#757870', '#a3a69c'], 9, 18)
    } else if (variant === 3) {
      // 秋葉苔蘚林地
      scatterNoise(ctx, bctx, rng, ['#355e25', '#2a4d1e'], 70, 8, 22, 0.3)
      for (let l = 0; l < 24; l++) {
        ctx.save()
        ctx.translate(16 + rng() * 224, 16 + rng() * 224)
        ctx.rotate(rng() * Math.PI)
        ctx.fillStyle = l % 3 === 0 ? '#c97b32' : l % 3 === 1 ? '#b05629' : '#d6a43e'
        ctx.beginPath(); ctx.ellipse(0, 0, 6, 3.2, 0, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
      }
    } else {
      // 露出樹根與蕨草
      ctx.strokeStyle = '#5c3c22'
      ctx.lineWidth = 9
      ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(10, 42); ctx.quadraticCurveTo(96, 98, 172, 64); ctx.stroke()
      ctx.lineWidth = 6
      ctx.beginPath(); ctx.moveTo(86, 86); ctx.quadraticCurveTo(132, 148, 228, 178); ctx.stroke()
      bctx.strokeStyle = '#d0d0d0'; bctx.lineWidth = 10
      bctx.beginPath(); bctx.moveTo(10, 42); bctx.quadraticCurveTo(96, 98, 172, 64); bctx.stroke()
      drawDryTufts(ctx, rng, 11, '#4c8738', '#79b350')
      drawPebbles(ctx, bctx, rng, 8, ['#73766e', '#585c54'], 4, 8)
    }
  } else if (theme === 'snow') {
    const baseCols = ['#ddebf4', '#d4e4f0', '#e3eff7', '#cfe0ec', '#dae8f2']
    ctx.fillStyle = baseCols[variant % baseCols.length]!
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#ffffff', '#b8d0e3', '#c8ddeb'], 280, 3, 14, 0.3)

    if (variant === 0) {
      for (let y = 18; y < 256; y += 34) {
        ctx.strokeStyle = 'rgba(148, 184, 212, 0.38)'
        ctx.lineWidth = 9
        ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(90, y + 10, 170, y - 10, 256, y); ctx.stroke()
      }
    } else if (variant === 1) {
      // 露雪凍岩
      drawPebbles(ctx, bctx, rng, 18, ['#6c7e91', '#546678', '#8396a8', '#dce8f2'], 6, 18)
    } else if (variant === 2) {
      // 薄冰裂紋
      ctx.fillStyle = 'rgba(130, 196, 232, 0.45)'
      ctx.beginPath(); ctx.ellipse(128, 128, 84, 62, 0.3, 0, Math.PI * 2); ctx.fill()
      drawCracks(ctx, bctx, rng, 7, 'rgba(245, 252, 255, 0.78)', 2)
    } else if (variant === 3) {
      // 雪地腳印與松針
      for (let k = 0; k < 6; k++) {
        ctx.fillStyle = 'rgba(128, 162, 190, 0.48)'
        ctx.beginPath(); ctx.ellipse(34 + k * 38, 110 + (k % 2 ? 18 : -14), 10, 6, 0.2, 0, Math.PI * 2); ctx.fill()
      }
      drawDryTufts(ctx, rng, 7, '#4c6658', '#6e5c45')
    } else {
      // 寒風雪壟與枯草
      drawDryTufts(ctx, rng, 10, '#8d8462', '#6d6952')
      drawPebbles(ctx, bctx, rng, 8, ['#798b9e', '#596b7d'], 3, 8)
    }
  } else if (theme === 'town' || theme === 'castle' || theme === 'dungeon') {
    const palMap = {
      town: { base: '#968f83', a: '#aea79a', b: '#7c756b', c: '#666057', moss: '#527a3a', accent: '#c9a66b' },
      castle: { base: '#a8a298', a: '#c2bcb2', b: '#8e887f', c: '#706a62', moss: '#617a4d', accent: '#d8b464' },
      dungeon: { base: '#5d646e', a: '#727a86', b: '#4a5059', c: '#363b42', moss: '#3f6b4b', accent: '#56c2ff' },
    }[theme]
    ctx.fillStyle = palMap.base
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, [palMap.a, palMap.b, palMap.c], 240, 2, 9, 0.25)

    if (variant === 0 || variant === 2 || variant === 3) {
      // 錯落砌石地磚
      const rows = variant === 0 ? 4 : 3
      const rh = 256 / rows
      for (let r = 0; r < rows; r++) {
        const cols = variant === 0 ? 4 : 3
        const cw = 256 / cols
        const off = (r % 2) * (cw * 0.45)
        for (let col = -1; col <= cols; col++) {
          const x = col * cw + off
          const y = r * rh
          ctx.fillStyle = rng() > 0.5 ? palMap.a : rng() > 0.5 ? palMap.base : palMap.b
          ctx.fillRect(x + 3, y + 3, cw - 6, rh - 6)
          ctx.strokeStyle = 'rgba(20, 18, 16, 0.52)'
          ctx.lineWidth = 3.2
          ctx.strokeRect(x + 2, y + 2, cw - 4, rh - 4)
          bctx.fillStyle = '#a8a8a8'
          bctx.fillRect(x + 4, y + 4, cw - 8, rh - 8)
          bctx.strokeStyle = '#282828'
          bctx.lineWidth = 4
          bctx.strokeRect(x + 2, y + 2, cw - 4, rh - 4)
        }
      }
      if (variant === 2) {
        // 磚縫青苔或潮濕滲水
        scatterNoise(ctx, bctx, rng, [palMap.moss, '#395e2c'], 65, 4, 13, 0.42)
        drawCracks(ctx, bctx, rng, 4, 'rgba(20, 18, 15, 0.6)', 2.2)
      } else if (variant === 3) {
        // 戰損裂痕與碎石
        drawCracks(ctx, bctx, rng, 6, 'rgba(18, 16, 14, 0.65)', 2.4)
        drawPebbles(ctx, bctx, rng, 12, [palMap.a, palMap.c], 2.5, 6.5)
      }
    } else if (variant === 1) {
      // 精雕拼花／鵝卵石花紋
      if (theme === 'town') {
        drawPebbles(ctx, bctx, rng, 48, [palMap.a, palMap.b, palMap.base, palMap.c], 8, 16)
      } else {
        // 菱形大廳拼花石磚
        ctx.strokeStyle = 'rgba(25, 22, 18, 0.48)'
        ctx.lineWidth = 3
        for (let i = -256; i <= 512; i += 64) {
          ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke()
          ctx.beginPath(); ctx.moveTo(i + 256, 0); ctx.lineTo(i, 256); ctx.stroke()
        }
        ctx.strokeStyle = theme === 'castle' ? 'rgba(220, 180, 96, 0.42)' : 'rgba(86, 194, 255, 0.38)'
        ctx.lineWidth = 2.5
        ctx.strokeRect(42, 42, 172, 172)
      }
    } else {
      // 變體 4：特殊裝飾（城鎮落葉格柵／城堡紅金錦毯角／地城發光古符文）
      ctx.strokeStyle = 'rgba(24, 20, 18, 0.5)'
      ctx.lineWidth = 3
      ctx.strokeRect(12, 12, 232, 232)
      if (theme === 'dungeon') {
        ctx.strokeStyle = 'rgba(92, 204, 255, 0.58)'
        ctx.lineWidth = 3
        ctx.beginPath(); ctx.arc(128, 128, 66, 0, Math.PI * 2); ctx.stroke()
        ctx.beginPath(); ctx.moveTo(128, 52); ctx.lineTo(192, 166); ctx.lineTo(64, 166); ctx.closePath(); ctx.stroke()
      } else if (theme === 'castle') {
        ctx.fillStyle = '#7c2222'
        ctx.fillRect(28, 28, 200, 200)
        ctx.strokeStyle = '#d9b056'
        ctx.lineWidth = 6
        ctx.strokeRect(38, 38, 180, 180)
      } else {
        // 城鎮鐵排水格柵＋落葉
        ctx.fillStyle = '#333438'
        ctx.fillRect(88, 88, 80, 80)
        ctx.strokeStyle = '#686b70'
        ctx.lineWidth = 4
        for (let g = 98; g < 164; g += 14) {
          ctx.beginPath(); ctx.moveTo(g, 90); ctx.lineTo(g, 166); ctx.stroke()
        }
        for (let l = 0; l < 10; l++) {
          ctx.fillStyle = l % 2 === 0 ? '#c98838' : '#b5632a'
          ctx.beginPath(); ctx.ellipse(24 + rng() * 208, 24 + rng() * 208, 5, 3, rng() * 3, 0, Math.PI * 2); ctx.fill()
        }
      }
    }
  } else if (theme === 'indoor') {
    const baseCols = ['#8e6039', '#855834', '#966840', '#7e522f', '#8c5e38']
    ctx.fillStyle = baseCols[variant % baseCols.length]!
    ctx.fillRect(0, 0, 256, 256)
    const planks = variant === 1 ? 6 : 5
    const ph = 256 / planks
    for (let p = 0; p < planks; p++) {
      ctx.fillStyle = p % 2 === 0 ? '#976942' : '#815532'
      ctx.fillRect(0, p * ph, 256, ph)
      ctx.strokeStyle = '#472c16'
      ctx.lineWidth = 2.6
      ctx.beginPath(); ctx.moveTo(0, p * ph); ctx.lineTo(256, p * ph); ctx.stroke()
      const joint = 40 + ((p * 87 + variant * 43) % 180)
      ctx.beginPath(); ctx.moveTo(joint, p * ph); ctx.lineTo(joint, (p + 1) * ph); ctx.stroke()
      for (let g = 0; g < 12; g++) {
        ctx.strokeStyle = g % 2 ? 'rgba(255,220,175,0.14)' : 'rgba(38,18,6,0.18)'
        ctx.lineWidth = 1.3
        const gy = p * ph + rng() * ph
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.quadraticCurveTo(128, gy + (rng() - 0.5) * 8, 256, gy); ctx.stroke()
      }
    }
    if (variant === 2) {
      // 磨損亮斑與木節
      ctx.fillStyle = 'rgba(245, 210, 155, 0.16)'
      ctx.beginPath(); ctx.ellipse(128, 128, 72, 46, 0.2, 0, Math.PI * 2); ctx.fill()
    } else if (variant === 3) {
      // 酒館花地毯角
      ctx.fillStyle = '#75221e'
      ctx.fillRect(24, 24, 208, 208)
      ctx.strokeStyle = '#d4a34c'
      ctx.lineWidth = 6
      ctx.strokeRect(36, 36, 184, 184)
      ctx.strokeStyle = 'rgba(240, 204, 122, 0.55)'
      ctx.lineWidth = 2
      ctx.strokeRect(48, 48, 160, 160)
    } else if (variant === 4) {
      // 壁爐石鑲板
      ctx.fillStyle = '#7a746c'
      ctx.fillRect(48, 48, 160, 160)
      ctx.strokeStyle = '#3a2414'
      ctx.lineWidth = 5
      ctx.strokeRect(48, 48, 160, 160)
    }
  } else if (theme === 'graveyard') {
    ctx.fillStyle = variant % 2 === 0 ? '#5a6856' : '#4f5c4d'
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#6f7d69', '#3d473b', '#4d5349', '#615d52'], 320, 4, 15, 0.28)
    if (variant === 1 || variant === 3) {
      for (let i = 0; i < 4; i++) {
        const bx = 24 + (i % 2) * 110 + (rng() - 0.5) * 16
        const by = 24 + Math.floor(i / 2) * 110 + (rng() - 0.5) * 16
        ctx.fillStyle = '#757a75'
        ctx.fillRect(bx, by, 86, 78)
        ctx.strokeStyle = '#2c302c'
        ctx.lineWidth = 3
        ctx.strokeRect(bx, by, 86, 78)
      }
      drawCracks(ctx, bctx, rng, 5, 'rgba(24, 28, 24, 0.6)', 2)
    } else {
      drawDryTufts(ctx, rng, 14, '#7d8563', '#495443')
      drawPebbles(ctx, bctx, rng, 12, ['#7b807a', '#595e59', '#999e95'], 3, 9)
    }
  } else if (theme === 'lava') {
    ctx.fillStyle = variant % 2 === 0 ? '#362d30' : '#2d2428'
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#4e4145', '#21191c', '#5e4844'], 260, 4, 16, 0.35)
    if (variant === 1 || variant === 4) {
      drawCracks(ctx, bctx, rng, 6, '#ff5c1a', 3)
      drawCracks(ctx, bctx, rng, 4, '#ffaa38', 1.3)
    } else if (variant === 2) {
      scatterNoise(ctx, bctx, rng, ['#696063', '#4d4649'], 90, 5, 16, 0.32)
      scatterNoise(ctx, bctx, rng, ['#ff6820', '#ffaa3b'], 22, 1.5, 3.5, 0.85)
    } else if (variant === 3) {
      scatterNoise(ctx, bctx, rng, ['#b89c32', '#8f7822'], 38, 4, 12, 0.45)
      drawPebbles(ctx, bctx, rng, 14, ['#2a2226', '#4a3d40'], 4, 11)
    } else {
      drawCracks(ctx, bctx, rng, 5, 'rgba(18, 12, 14, 0.72)', 2.8)
      drawPebbles(ctx, bctx, rng, 16, ['#463a3e', '#261e21'], 3, 9)
    }
  } else if (theme === 'swamp') {
    ctx.fillStyle = variant % 2 === 0 ? '#506438' : '#4a5934'
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#647d45', '#3b4a28', '#524430', '#3d3223'], 340, 5, 18, 0.3)
    if (variant === 1) {
      ctx.strokeStyle = '#473624'; ctx.lineWidth = 8
      ctx.beginPath(); ctx.moveTo(16, 200); ctx.bezierCurveTo(88, 140, 152, 160, 232, 64); ctx.stroke()
    } else if (variant === 2) {
      scatterNoise(ctx, bctx, rng, ['#5a8744', '#72a354'], 42, 5, 12, 0.5)
    } else if (variant === 3) {
      scatterNoise(ctx, bctx, rng, ['#78529e', '#587846'], 26, 3, 9, 0.42)
    }
    drawDryTufts(ctx, rng, 12, '#6d8247', '#4a572c')
    drawPebbles(ctx, bctx, rng, 8, ['#4e5446', '#3d392d'], 3, 8)
  } else if (theme === 'water') {
    ctx.fillStyle = variant === 1 ? '#877259' : '#7b8980'
    ctx.fillRect(0, 0, 256, 256)
    if (variant === 1) {
      // 海港木棧道
      const planks = 5
      for (let p = 0; p < planks; p++) {
        ctx.fillStyle = p % 2 === 0 ? '#8c7458' : '#78634b'
        ctx.fillRect(0, p * 51, 256, 51)
        ctx.strokeStyle = '#3d3023'; ctx.lineWidth = 3
        ctx.beginPath(); ctx.moveTo(0, p * 51); ctx.lineTo(256, p * 51); ctx.stroke()
      }
    } else if (variant === 2) {
      // 退潮濕沙與貝殼
      ctx.fillStyle = '#b39d76'
      ctx.fillRect(0, 0, 256, 256)
      scatterNoise(ctx, bctx, rng, ['#c9b48c', '#917d5b'], 220, 3, 12, 0.28)
      drawPebbles(ctx, bctx, rng, 16, ['#f2e6d0', '#d9c6b0', '#8c8f88'], 3, 8)
    } else {
      scatterNoise(ctx, bctx, rng, ['#92a398', '#606e65', '#4c6e5c'], 260, 4, 14, 0.28)
      drawPebbles(ctx, bctx, rng, 24, ['#8c9690', '#6a7570', '#a6b0a8', '#52615c'], 5, 13)
    }
  } else {
    // arena 競技場（5 種不同沙地＋石邊＋戰車軌跡＋碎石）
    ctx.fillStyle = variant % 2 === 0 ? '#c99f65' : '#bf945b'
    ctx.fillRect(0, 0, 256, 256)
    scatterNoise(ctx, bctx, rng, ['#dfb87d', '#a87d48', '#d4ad72', '#946b3b'], 320, 3, 12, 0.26)
    if (variant === 1) {
      for (const off of [84, 172]) {
        ctx.strokeStyle = 'rgba(122, 76, 34, 0.42)'; ctx.lineWidth = 12
        ctx.beginPath(); ctx.moveTo(0, off); ctx.lineTo(256, off + 14); ctx.stroke()
      }
    } else if (variant === 2) {
      ctx.fillStyle = '#aba192'
      ctx.fillRect(0, 0, 256, 54)
      ctx.strokeStyle = '#5c5246'; ctx.lineWidth = 3
      ctx.strokeRect(2, 2, 252, 50)
    } else if (variant === 3) {
      scatterNoise(ctx, bctx, rng, ['#a66238', '#8c4e2a'], 55, 6, 18, 0.24)
    }
    drawPebbles(ctx, bctx, rng, 14, ['#94724a', '#7a5c3a', '#b3956d'], 2.5, 7)
  }

  drawTileBevel(ctx, bctx, 0.22, 0.34)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  const bump = new THREE.CanvasTexture(bc)
  return { map, bump }
}

/** 繪製側面剖面貼圖（2 套變體） */
function paintThemeSideVariant(theme: BattleTheme, variant: number): { map: THREE.CanvasTexture; capColor: string } {
  const [c, ctx] = makeCanvas(256)
  const rng = makeRng(hashStr(`side_${theme}_v${variant}`))

  const cfg: Record<BattleTheme, { cap: string; a: string; b: string; style: 'earth' | 'stone' | 'sandstone' | 'wood' | 'lava' }> = {
    forest: { cap: '#46742c', a: '#7a5234', b: '#52341f', style: 'earth' },
    snow: { cap: '#dbeaf4', a: '#677c90', b: '#435566', style: 'stone' },
    desert: { cap: '#c6934d', a: '#a86938', b: '#7a4722', style: 'sandstone' },
    town: { cap: '#8a8376', a: '#6e685f', b: '#4c4740', style: 'stone' },
    castle: { cap: '#9d978e', a: '#7a756e', b: '#54504a', style: 'stone' },
    dungeon: { cap: '#525862', a: '#464c56', b: '#2c3038', style: 'stone' },
    indoor: { cap: '#784e2d', a: '#5e3c22', b: '#3d2514', style: 'wood' },
    graveyard: { cap: '#495645', a: '#4d4640', b: '#302b27', style: 'earth' },
    lava: { cap: '#33292c', a: '#2b2225', b: '#1a1416', style: 'lava' },
    swamp: { cap: '#43572e', a: '#4f3e2c', b: '#322619', style: 'earth' },
    water: { cap: '#697870', a: '#56625d', b: '#3a423f', style: 'stone' },
    arena: { cap: '#b58b52', a: '#8c6946', b: '#5e442c', style: 'sandstone' },
  }
  const s = cfg[normalizeBattleTheme(theme)] ?? cfg.dungeon
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, s.a)
  grad.addColorStop(0.65, s.b)
  grad.addColorStop(1, '#20150d')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  if (s.style === 'stone' || s.style === 'lava') {
    for (let r = 0; r < 4; r++) {
      const y = r * 64
      ctx.strokeStyle = s.style === 'lava' ? 'rgba(255, 92, 26, 0.55)' : 'rgba(18, 14, 10, 0.48)'
      ctx.lineWidth = 4
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke()
      const off = ((r + variant) % 2) * 44
      for (let col = 0; col < 4; col++) {
        const vx = (col * 84 + off) % 256
        ctx.beginPath(); ctx.moveTo(vx, y); ctx.lineTo(vx, y + 64); ctx.stroke()
      }
    }
  } else if (s.style === 'sandstone') {
    // 沙漠沉積砂岩層理紋
    for (let y = 16; y < 256; y += 22) {
      ctx.strokeStyle = y % 44 === 16 ? 'rgba(242, 198, 134, 0.25)' : 'rgba(72, 34, 12, 0.34)'
      ctx.lineWidth = 5 + rng() * 5
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(85, y + (rng() - 0.5) * 14, 170, y + (rng() - 0.5) * 14, 256, y)
      ctx.stroke()
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(235,190,126,0.18)' : 'rgba(54,26,10,0.28)'
      ctx.beginPath(); ctx.ellipse(rng() * 256, rng() * 256, 5 + rng() * 10, 3 + rng() * 5, 0, 0, Math.PI * 2); ctx.fill()
    }
  } else if (s.style === 'wood') {
    for (let x = 0; x < 256; x += 64) {
      ctx.strokeStyle = 'rgba(24, 12, 5, 0.45)'; ctx.lineWidth = 4
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke()
    }
  } else {
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,235,205,0.1)' : 'rgba(18,10,5,0.26)'
      ctx.beginPath(); ctx.ellipse(rng() * 256, rng() * 256, 6 + rng() * 14, 3 + rng() * 7, 0, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.strokeStyle = 'rgba(14, 9, 5, 0.42)'
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, 250, 250)

  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  return { map, capColor: s.cap }
}

/** 繪製水波／熔岩／泥沼動態漣漪貼圖 */
function paintDifficultSurfaceTexture(theme: BattleTheme): { map: THREE.CanvasTexture; emissive: number; emissiveInt: number; rough: number; opacity: number } {
  const [c, ctx] = makeCanvas(256)
  const rng = makeRng(hashStr(`diff_${theme}`))

  if (theme === 'lava') {
    const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 148)
    g.addColorStop(0, '#ffda59')
    g.addColorStop(0.45, '#ff6818')
    g.addColorStop(0.85, '#b82508')
    g.addColorStop(1, '#3d150c')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = 'rgba(255, 240, 160, 0.55)'
      ctx.lineWidth = 3
      ctx.beginPath(); ctx.arc(40 + rng() * 176, 40 + rng() * 176, 14 + rng() * 24, 0, Math.PI * 1.4); ctx.stroke()
    }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace
    return { map, emissive: 0xff4508, emissiveInt: 0.95, rough: 0.3, opacity: 0.96 }
  }

  if (theme === 'swamp') {
    const g = ctx.createRadialGradient(128, 128, 14, 128, 128, 150)
    g.addColorStop(0, '#628246')
    g.addColorStop(0.65, '#3e592f')
    g.addColorStop(1, '#26361d')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 16; i++) {
      const bx = 28 + rng() * 200
      const by = 28 + rng() * 200
      const br = 6 + rng() * 14
      ctx.strokeStyle = 'rgba(176, 224, 126, 0.45)'
      ctx.lineWidth = 2.5
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.stroke()
    }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace
    return { map, emissive: 0x1d3b14, emissiveInt: 0.25, rough: 0.22, opacity: 0.9 }
  }

  // 清澈水波／沙漠綠洲碧水／北境冰水
  const centerCol = theme === 'desert' ? '#49b8b8' : theme === 'snow' ? '#70c4ec' : '#3ea4cc'
  const edgeCol = theme === 'desert' ? '#1c6e78' : theme === 'snow' ? '#2c6e96' : '#185475'
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 150)
  g.addColorStop(0, centerCol)
  g.addColorStop(0.75, edgeCol)
  g.addColorStop(1, '#10354a')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  // 水面焦散亮網與波光
  for (let i = 0; i < 14; i++) {
    const rx = 32 + rng() * 192
    const ry = 32 + rng() * 192
    ctx.strokeStyle = 'rgba(220, 250, 255, 0.42)'
    ctx.lineWidth = 2.4
    ctx.beginPath(); ctx.ellipse(rx, ry, 18 + rng() * 24, 8 + rng() * 10, rng() * 0.6, 0, Math.PI * 1.6); ctx.stroke()
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace
  return { map, emissive: 0x0f3b52, emissiveInt: 0.2, rough: 0.14, opacity: 0.88 }
}

/** 共用 3D 道具程序化細節紋理（樹皮、砂岩、青石、木箱），徹底消除單色塑膠感 */
function makePropDetailTexture(kind: 'bark' | 'stone' | 'sandstone' | 'wood'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128)
  const rng = makeRng(hashStr(`prop_${kind}`))
  if (kind === 'bark') {
    ctx.fillStyle = '#5c3d26'
    ctx.fillRect(0, 0, 128, 128)
    for (let x = 0; x < 128; x += 6) {
      ctx.strokeStyle = x % 12 === 0 ? '#3a2414' : '#785234'
      ctx.lineWidth = 2.5
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.quadraticCurveTo(x + (rng() - 0.5) * 6, 64, x + (rng() - 0.5) * 4, 128); ctx.stroke()
    }
  } else if (kind === 'sandstone') {
    ctx.fillStyle = '#b8723d'
    ctx.fillRect(0, 0, 128, 128)
    const layers = ['#c9854a', '#9c582b', '#d99e62', '#824621', '#be7a42']
    for (let y = 0; y < 128; y += 12) {
      ctx.fillStyle = layers[Math.floor(y / 12) % layers.length]!
      ctx.fillRect(0, y, 128, 12)
      ctx.strokeStyle = 'rgba(56, 24, 8, 0.42)'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y + (rng() - 0.5) * 4); ctx.stroke()
    }
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,226,178,0.16)' : 'rgba(42,18,6,0.22)'
      ctx.fillRect(rng() * 128, rng() * 128, 3, 3)
    }
  } else if (kind === 'stone') {
    ctx.fillStyle = '#7c807e'
    ctx.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(220,224,218,0.18)' : 'rgba(32,36,34,0.26)'
      ctx.fillRect(rng() * 128, rng() * 128, 4 + rng() * 10, 4 + rng() * 8)
    }
    ctx.strokeStyle = 'rgba(28,32,30,0.45)'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(14, 20); ctx.lineTo(54, 62); ctx.lineTo(96, 48); ctx.stroke()
  } else {
    ctx.fillStyle = '#8b6038'
    ctx.fillRect(0, 0, 128, 128)
    for (let y = 0; y < 128; y += 24) {
      ctx.strokeStyle = '#472d16'; ctx.lineWidth = 3
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke()
    }
    ctx.strokeStyle = '#3b322a'; ctx.lineWidth = 8
    ctx.strokeRect(4, 4, 120, 120)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

export function createThemeMaterialSet(theme: BattleTheme, maxAnisotropy = 8): ThemeMaterialSet {
  const safeTheme = normalizeBattleTheme(theme)
  const textures: THREE.Texture[] = []
  const topMats: THREE.MeshStandardMaterial[] = []
  const rough = safeTheme === 'snow' ? 0.52 : safeTheme === 'lava' ? 0.72 : 0.82

  for (let v = 0; v < TILE_VARIANT_COUNT; v++) {
    const { map, bump } = paintThemeTopVariant(safeTheme, v)
    textures.push(map, bump)
    topMats.push(new THREE.MeshStandardMaterial({
      map,
      bumpMap: bump,
      bumpScale: 0.028,
      roughness: rough,
      metalness: 0.04,
    }))
  }

  const capSideMats: THREE.MeshStandardMaterial[] = []
  const bodySideMats: THREE.MeshStandardMaterial[] = []
  for (let s = 0; s < 2; s++) {
    const { map, capColor } = paintThemeSideVariant(safeTheme, s)
    textures.push(map)
    capSideMats.push(new THREE.MeshStandardMaterial({
      color: capColor,
      roughness: 0.74,
      metalness: 0.04,
    }))
    bodySideMats.push(new THREE.MeshStandardMaterial({
      map,
      roughness: 0.86,
      metalness: 0.05,
    }))
  }

  const bottomMat = new THREE.MeshStandardMaterial({ color: 0x261a12, roughness: 0.92 })
  const diff = paintDifficultSurfaceTexture(safeTheme)
  textures.push(diff.map)
  const diffMat = new THREE.MeshStandardMaterial({
    map: diff.map,
    emissive: new THREE.Color(diff.emissive),
    emissiveIntensity: diff.emissiveInt,
    roughness: diff.rough,
    metalness: safeTheme === 'lava' ? 0.06 : 0.22,
    transparent: diff.opacity < 0.95,
    opacity: diff.opacity,
  })

  const barkTex = makePropDetailTexture('bark')
  const stoneTex = makePropDetailTexture('stone')
  const sandstoneTex = makePropDetailTexture('sandstone')
  const woodTex = makePropDetailTexture('wood')
  textures.push(barkTex, stoneTex, sandstoneTex, woodTex)

  // 全數開啟各向異性過濾與三線性 Mipmap，避免斜俯視角看 3D 戰棋方塊與水面時貼圖發糊起鋸齒
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16))
  for (const tex of textures) {
    tex.anisotropy = aniso
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.magFilter = THREE.LinearFilter
  }

  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.88, metalness: 0.03 })
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.84, metalness: 0.06, flatShading: true })
  const sandstoneMat = new THREE.MeshStandardMaterial({ map: sandstoneTex, roughness: 0.82, metalness: 0.04, flatShading: true })
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.72, metalness: 0.08 })

  return {
    topMats,
    capSideMats,
    bodySideMats,
    bottomMat,
    diffMat,
    barkMat,
    stoneMat,
    sandstoneMat,
    woodMat,
    textures,
  }
}

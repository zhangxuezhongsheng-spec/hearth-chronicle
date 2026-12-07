import * as THREE from 'three'

export const BOOK_COVER_W = 4.65
export const BOOK_COVER_D = 6.0
export const BOOK_COVER_T = 0.16
export const BOOK_PAGE_W = 4.38
export const BOOK_PAGE_D = 5.52
export const BOOK_HALF_STACK = 0.52
export const BOOK_SPINE_X = -0.75
export const BOOK_CENTER_Z = 0.15
export const OPEN_SURFACE_Y = BOOK_COVER_T + BOOK_HALF_STACK + 0.014

export interface BattleBookRig {
  root: THREE.Group
  update(progress: number): void
}

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function makeRng(seedStart: number) {
  let seed = seedStart
  return () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }
}

/** 在畫布上繪製哥德式尖拱四葉花菱框（參照古籍壓花輪廓） */
function traceOgeeCartouche(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
  ctx.beginPath()
  ctx.moveTo(cx, cy - ry)
  // 右上尖拱弧 → 右腰尖角 → 右下尖拱弧
  ctx.bezierCurveTo(cx + rx * 0.24, cy - ry * 0.62, cx + rx * 0.88, cy - ry * 0.58, cx + rx * 0.84, cy - ry * 0.24)
  ctx.quadraticCurveTo(cx + rx * 0.80, cy - ry * 0.08, cx + rx, cy)
  ctx.quadraticCurveTo(cx + rx * 0.80, cy + ry * 0.08, cx + rx * 0.84, cy + ry * 0.24)
  ctx.bezierCurveTo(cx + rx * 0.88, cy + ry * 0.58, cx + rx * 0.24, cy + ry * 0.62, cx, cy + ry)
  // 左下尖拱弧 → 左腰尖角 → 左上尖拱弧
  ctx.bezierCurveTo(cx - rx * 0.24, cy + ry * 0.62, cx - rx * 0.88, cy + ry * 0.58, cx - rx * 0.84, cy + ry * 0.24)
  ctx.quadraticCurveTo(cx - rx * 0.80, cy + ry * 0.08, cx - rx, cy)
  ctx.quadraticCurveTo(cx - rx * 0.80, cy - ry * 0.08, cx - rx * 0.84, cy - ry * 0.24)
  ctx.bezierCurveTo(cx - rx * 0.88, cy - ry * 0.58, cx - rx * 0.24, cy - ry * 0.62, cx, cy - ry)
  ctx.closePath()
}

/** 繪製中世紀紋章躍獅（Rampant Lion，面向左側，供色彩與凹凸圖共用） */
function drawRampantLion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  fill: string,
  highlight: string,
  shadow: string,
) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  // 1. S 形捲曲長尾與尾端毛簇（右側）
  ctx.strokeStyle = fill
  ctx.lineWidth = 11
  ctx.beginPath()
  ctx.moveTo(42, 42)
  ctx.bezierCurveTo(106, 20, 128, -28, 92, -62)
  ctx.bezierCurveTo(72, -80, 92, -118, 122, -104)
  ctx.stroke()
  // 尾巴裝飾分岔卷鬚
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(98, -32)
  ctx.quadraticCurveTo(132, -46, 126, -72)
  ctx.moveTo(90, -56)
  ctx.quadraticCurveTo(68, -68, 76, -88)
  ctx.stroke()
  // 尾端毛穗
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(116, -108)
  ctx.bezierCurveTo(140, -126, 152, -96, 124, -84)
  ctx.bezierCurveTo(136, -98, 124, -104, 116, -108)
  ctx.fill()

  // 2. 右後腿（微後蹬）與左後腿（前跨支撐）
  ctx.fillStyle = fill
  // 後蹬腿（右下）
  ctx.beginPath()
  ctx.moveTo(22, 42)
  ctx.bezierCurveTo(56, 56, 68, 92, 60, 134)
  ctx.lineTo(74, 154)
  ctx.lineTo(44, 156)
  ctx.lineTo(36, 132)
  ctx.bezierCurveTo(38, 102, 26, 84, 8, 74)
  ctx.closePath()
  ctx.fill()
  // 前跨支撐腿（左下）
  ctx.beginPath()
  ctx.moveTo(6, 54)
  ctx.bezierCurveTo(-18, 78, -32, 110, -40, 146)
  ctx.lineTo(-68, 156)
  ctx.lineTo(-74, 142)
  ctx.lineTo(-46, 128)
  ctx.bezierCurveTo(-36, 98, -26, 72, -10, 44)
  ctx.closePath()
  ctx.fill()

  // 3. 拱起瘦腰與厚實胸腔
  ctx.beginPath()
  ctx.moveTo(-26, -54)
  ctx.bezierCurveTo(14, -56, 44, -22, 34, 16)
  ctx.bezierCurveTo(28, 36, 46, 52, 38, 66)
  ctx.bezierCurveTo(22, 82, -6, 78, -14, 54)
  ctx.bezierCurveTo(-20, 32, -8, 16, -18, -6)
  ctx.bezierCurveTo(-30, -24, -40, -40, -26, -54)
  ctx.closePath()
  ctx.fill()

  // 4. 兩隻高舉揮爪的前臂
  // 上前爪
  ctx.beginPath()
  ctx.moveTo(-24, -46)
  ctx.bezierCurveTo(-56, -56, -86, -74, -106, -92)
  ctx.lineTo(-124, -84)
  ctx.lineTo(-116, -72)
  ctx.lineTo(-128, -62)
  ctx.lineTo(-110, -56)
  ctx.bezierCurveTo(-84, -56, -56, -34, -26, -24)
  ctx.closePath()
  ctx.fill()
  // 下前爪
  ctx.beginPath()
  ctx.moveTo(-24, -16)
  ctx.bezierCurveTo(-58, -10, -86, 6, -110, 8)
  ctx.lineTo(-122, 22)
  ctx.lineTo(-108, 28)
  ctx.lineTo(-114, 40)
  ctx.lineTo(-94, 34)
  ctx.bezierCurveTo(-68, 24, -46, 8, -18, 2)
  ctx.closePath()
  ctx.fill()

  // 5. 層疊張揚的獅鬃（多簇火焰狀鬃毛）
  const maneTufts: [number, number, number, number, number, number][] = [
    [-20, -116, 12, -126, 22, -98],
    [10, -106, 48, -106, 36, -76],
    [22, -82, 62, -74, 42, -46],
    [26, -54, 62, -40, 38, -18],
    [16, -30, 48, -12, 24, 4],
    [-8, -108, -28, -130, -34, -102],
  ]
  for (const [x0, y0, cx1, cy1, x1, y1] of maneTufts) {
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.quadraticCurveTo(cx1, cy1, x1, y1)
    ctx.lineTo(-4, -54)
    ctx.closePath()
    ctx.fill()
  }

  // 6. 怒吼獅首（向左張口露舌）
  ctx.beginPath()
  ctx.moveTo(-18, -112)
  ctx.bezierCurveTo(-42, -118, -66, -112, -80, -96)
  ctx.lineTo(-92, -88)
  ctx.lineTo(-76, -76) // 上顎
  ctx.lineTo(-60, -76)
  ctx.lineTo(-82, -62) // 下顎
  ctx.lineTo(-68, -54)
  ctx.bezierCurveTo(-48, -54, -30, -64, -16, -76)
  ctx.closePath()
  ctx.fill()
  // 吐出的細舌
  ctx.strokeStyle = highlight
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(-66, -70)
  ctx.quadraticCurveTo(-84, -68, -94, -74)
  ctx.stroke()

  // 7. 浮雕肌肉與鬃毛陰影刻線（立體感關鍵）
  ctx.strokeStyle = shadow
  ctx.lineWidth = 3.5
  const lines: [number, number, number, number, number, number][] = [
    [-28, -98, -42, -100, -52, -92], // 眉骨
    [-12, -96, 16, -88, 28, -66],    // 鬃毛紋 1
    [-10, -76, 18, -66, 30, -40],    // 鬃毛紋 2
    [-12, -52, 14, -40, 22, -16],    // 鬃毛紋 3
    [-4, -22, 16, -6, 14, 18],       // 肋骨線
    [-2, 18, 12, 34, 24, 48],        // 腹股溝
    [22, 54, 42, 76, 46, 114],       // 右腿肌線
    [-12, 60, -28, 90, -42, 124],    // 左腿肌線
  ]
  for (const [x0, y0, cx1, cy1, x1, y1] of lines) {
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.quadraticCurveTo(cx1, cy1, x1, y1)
    ctx.stroke()
  }
  // 獅眼
  ctx.fillStyle = shadow
  ctx.beginPath()
  ctx.arc(-52, -96, 4.5, 0, Math.PI * 2)
  ctx.fill()

  // 8. 浮雕受光高光邊
  ctx.strokeStyle = highlight
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.moveTo(-78, -96)
  ctx.quadraticCurveTo(-56, -112, -20, -110)
  ctx.moveTo(-102, -88)
  ctx.quadraticCurveTo(-64, -66, -24, -46)
  ctx.moveTo(16, -24)
  ctx.quadraticCurveTo(36, 4, 28, 42)
  ctx.stroke()

  ctx.restore()
}

/** 繪製對稱哥德卷草角花 */
function drawCornerScroll(ctx: CanvasRenderingContext2D, x: number, y: number, sx: number, sy: number, color: string, lw: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(sx, sy)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'

  ctx.beginPath()
  ctx.moveTo(8, 112)
  ctx.bezierCurveTo(6, 54, 26, 26, 112, 8)
  ctx.moveTo(14, 86)
  ctx.bezierCurveTo(36, 78, 52, 58, 46, 36)
  ctx.bezierCurveTo(42, 22, 24, 22, 22, 36)
  ctx.moveTo(86, 14)
  ctx.bezierCurveTo(78, 36, 58, 52, 36, 46)
  ctx.moveTo(24, 62)
  ctx.quadraticCurveTo(56, 60, 66, 34)
  ctx.moveTo(62, 24)
  ctx.quadraticCurveTo(60, 56, 34, 66)
  ctx.stroke()

  // 葉片小尖
  for (const [lx, ly, r] of [[24, 24, 6], [52, 20, 4.5], [20, 52, 4.5], [88, 26, 4], [26, 88, 4]] as const) {
    ctx.beginPath()
    ctx.arc(lx, ly, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function makeBookLeatherTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const w = 1024
  const h = 1280
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!

  const bc = document.createElement('canvas')
  bc.width = w
  bc.height = h
  const bctx = bc.getContext('2d')!

  const rand = makeRng(4099)

  // 1. 深沉做舊暗栗棕牛皮底色（貼合古籍滄桑濃郁革感）
  const baseGrad = ctx.createRadialGradient(w * 0.52, h * 0.48, 80, w * 0.5, h * 0.5, h * 0.68)
  baseGrad.addColorStop(0, '#362115')
  baseGrad.addColorStop(0.56, '#26160e')
  baseGrad.addColorStop(1, '#170c07')
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, w, h)

  bctx.fillStyle = '#5c5c5c'
  bctx.fillRect(0, 0, w, h)

  // 2. 多尺度有機斑駁做舊（模擬百年手澤油潤與磨損）
  for (let i = 0; i < 420; i++) {
    const x = rand() * w
    const y = rand() * h
    const rad = 18 + rand() * 88
    const warm = rand() > 0.48
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad)
    g.addColorStop(0, warm ? 'rgba(112, 74, 44, 0.14)' : 'rgba(14, 7, 3, 0.18)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }

  // 細密真皮毛孔顆粒 + 輕微歲月刮痕
  for (let i = 0; i < 14000; i++) {
    const x = rand() * w
    const y = rand() * h
    const s = 1 + rand() * 2.8
    const light = rand() > 0.52
    ctx.fillStyle = light ? 'rgba(146, 102, 64, 0.08)' : 'rgba(12, 5, 2, 0.11)'
    ctx.fillRect(x, y, s, s)
    bctx.fillStyle = light ? 'rgba(155,155,155,0.16)' : 'rgba(28,28,28,0.18)'
    bctx.fillRect(x, y, s, s)
  }
  for (let i = 0; i < 120; i++) {
    const x0 = rand() * w
    const y0 = rand() * h
    const ang = rand() * Math.PI * 2
    const len = 18 + rand() * 74
    ctx.strokeStyle = rand() > 0.4 ? 'rgba(138, 98, 62, 0.14)' : 'rgba(16, 8, 4, 0.22)'
    ctx.lineWidth = 0.8 + rand() * 1.4
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len)
    ctx.stroke()
  }

  // 3. 四周厚書板邊緣明顯的淺棕磨白（參照圖最具真實感的邊緣磨損）
  const edgeWear = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(0, 'rgba(148, 108, 70, 0.55)')
    g.addColorStop(0.28, 'rgba(116, 80, 48, 0.22)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(rx, ry, rw, rh)
  }
  edgeWear(0, 0, 0, 46, 0, 0, w, 46)
  edgeWear(0, h, 0, h - 46, 0, h - 46, w, 46)
  edgeWear(w, 0, w - 46, 0, w - 46, 0, 46, h)
  // 左側書脊折頁壓溝
  const hinge = ctx.createLinearGradient(0, 0, 96, 0)
  hinge.addColorStop(0, 'rgba(128, 90, 56, 0.34)')
  hinge.addColorStop(0.42, 'rgba(10, 4, 2, 0.65)')
  hinge.addColorStop(0.68, 'rgba(130, 92, 58, 0.24)')
  hinge.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = hinge
  ctx.fillRect(0, 0, 96, h)
  bctx.fillStyle = '#141414'
  bctx.fillRect(36, 0, 14, h)

  // 4. 古舊細雙線壓金外框與哥德角花
  const padL = 94
  const pad = 66
  const fw = w - padL - pad
  const fh = h - pad * 2
  const drawAntiqueRect = (inset: number, color: string, lw: number, bColor: string) => {
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.strokeRect(padL + inset, pad + inset, fw - inset * 2, fh - inset * 2)
    bctx.strokeStyle = bColor
    bctx.lineWidth = lw + 2
    bctx.strokeRect(padL + inset, pad + inset, fw - inset * 2, fh - inset * 2)
  }
  drawAntiqueRect(0, 'rgba(18, 9, 4, 0.72)', 8, '#141414')
  drawAntiqueRect(5, 'rgba(176, 140, 88, 0.72)', 3.2, '#b8b8b8')
  drawAntiqueRect(18, 'rgba(18, 9, 4, 0.64)', 5, '#1c1c1c')
  drawAntiqueRect(23, 'rgba(164, 128, 78, 0.56)', 2.2, '#9e9e9e')

  const cx0 = padL + 26
  const cx1 = padL + fw - 26
  const cy0 = pad + 26
  const cy1 = pad + fh - 26
  for (const [qx, qy, sx, sy] of [[cx0, cy0, 1, 1], [cx1, cy0, -1, 1], [cx0, cy1, 1, -1], [cx1, cy1, -1, -1]] as const) {
    drawCornerScroll(ctx, qx, qy, sx, sy, 'rgba(178, 142, 90, 0.74)', 4)
    drawCornerScroll(bctx, qx, qy, sx, sy, '#c8c8c8', 5)
  }

  // 5. 中央尖拱四葉花菱框（參照圖雙層尖拱花框）
  const mx = padL + fw * 0.5
  const my = h * 0.5
  for (const [tctx, strokeOuter, strokeInner, shadowFill] of [
    [ctx, 'rgba(182, 146, 94, 0.78)', 'rgba(156, 120, 74, 0.56)', 'rgba(20, 10, 5, 0.24)'],
    [bctx, '#d4d4d4', '#a8a8a8', '#3c3c3c'],
  ] as const) {
    traceOgeeCartouche(tctx, mx, my, 272, 376)
    tctx.fillStyle = shadowFill
    tctx.fill()
    tctx.strokeStyle = strokeOuter
    tctx.lineWidth = 4.5
    tctx.stroke()

    traceOgeeCartouche(tctx, mx, my, 246, 344)
    tctx.strokeStyle = strokeInner
    tctx.lineWidth = 2.6
    tctx.stroke()

    // 左右腰部哥德尖飾花葉
    for (const dir of [-1, 1]) {
      tctx.beginPath()
      tctx.moveTo(mx + dir * 246, my - 58)
      tctx.quadraticCurveTo(mx + dir * 308, my, mx + dir * 246, my + 58)
      tctx.strokeStyle = strokeOuter
      tctx.lineWidth = 3.2
      tctx.stroke()
    }
  }

  // 6. 中央浮雕躍獅紋章（褪色古金浮雕 + 深褐立體陰影）
  drawRampantLion(ctx, mx + 6, my + 6, 1.38, '#b69766', '#d6bc8c', '#2b170b')
  drawRampantLion(bctx, mx + 6, my + 6, 1.38, '#ebebeb', '#ffffff', '#222222')

  // 7. 最後覆蓋細密做舊斑駁，讓壓金獅紋與花框自然融入百年舊皮
  for (let i = 0; i < 1800; i++) {
    const x = rand() * w
    const y = rand() * h
    ctx.fillStyle = rand() > 0.35 ? 'rgba(28, 15, 8, 0.22)' : 'rgba(134, 98, 62, 0.14)'
    ctx.fillRect(x, y, 2 + rand() * 7, 1 + rand() * 3.5)
  }

  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const bump = new THREE.CanvasTexture(bc)
  bump.anisotropy = 8
  return { map, bump }
}

function makeSpineLeatherTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const w = 512
  const h = 1024
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  const bc = document.createElement('canvas')
  bc.width = w
  bc.height = h
  const bctx = bc.getContext('2d')!
  const rand = makeRng(8821)

  const g = ctx.createLinearGradient(0, 0, w, 0)
  g.addColorStop(0, '#23130b')
  g.addColorStop(0.5, '#3b2416')
  g.addColorStop(1, '#201109')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  bctx.fillStyle = '#606060'
  bctx.fillRect(0, 0, w, h)

  for (let i = 0; i < 6500; i++) {
    const x = rand() * w
    const y = rand() * h
    const s = 1 + rand() * 3
    const light = rand() > 0.5
    ctx.fillStyle = light ? 'rgba(138, 96, 60, 0.1)' : 'rgba(10, 5, 2, 0.14)'
    ctx.fillRect(x, y, s, s)
    bctx.fillStyle = light ? 'rgba(165,165,165,0.16)' : 'rgba(25,25,25,0.18)'
    bctx.fillRect(x, y, s, s)
  }
  // 5 道凸筋位置的磨白包漿與雙壓線
  for (const frac of [0.14, 0.32, 0.5, 0.68, 0.86]) {
    const ry = frac * h
    const wear = ctx.createLinearGradient(0, ry - 26, 0, ry + 26)
    wear.addColorStop(0, 'rgba(14, 7, 3, 0.5)')
    wear.addColorStop(0.5, 'rgba(148, 106, 68, 0.36)')
    wear.addColorStop(1, 'rgba(14, 7, 3, 0.5)')
    ctx.fillStyle = wear
    ctx.fillRect(0, ry - 26, w, 52)

    ctx.fillStyle = 'rgba(170, 134, 84, 0.28)'
    ctx.fillRect(0, ry - 28, w, 3)
    ctx.fillRect(0, ry + 25, w, 3)
    bctx.fillStyle = '#202020'
    bctx.fillRect(0, ry - 28, w, 5)
    bctx.fillRect(0, ry + 23, w, 5)
  }

  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const bump = new THREE.CanvasTexture(bc)
  bump.anisotropy = 8
  return { map, bump }
}

function makeEndpaperTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 320
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(128, 160, 14, 128, 160, 210)
  g.addColorStop(0, '#462118')
  g.addColorStop(1, '#220e09')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 320)
  ctx.strokeStyle = 'rgba(172, 134, 78, 0.48)'
  ctx.lineWidth = 3
  ctx.strokeRect(14, 14, 228, 292)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 厚重、微微波浪起伏的手工毛邊羊皮紙切口（色彩 + 凹凸） */
function makeBookPageEdgeTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const w = 512
  const h = 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!

  const bc = document.createElement('canvas')
  bc.width = w
  bc.height = h
  const bctx = bc.getContext('2d')!
  const rand = makeRng(5203)

  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#8f724b')
  grad.addColorStop(0.14, '#bfa375')
  grad.addColorStop(0.48, '#cfb689')
  grad.addColorStop(0.84, '#b89b6d')
  grad.addColorStop(1, '#7c5f3b')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, w, h)

  // 數十層微幅波浪起伏的厚實羊皮紙頁紋（週期無縫銜接，不出現豎向接縫）
  for (let y = 3; y < h - 2; y += 3.1) {
    const phase = rand() * Math.PI * 2
    const cycles1 = 1 + Math.floor(rand() * 2)
    const cycles2 = 3 + Math.floor(rand() * 3)
    const amp = 0.9 + rand() * 2.1
    const dark = rand() > 0.42
    ctx.strokeStyle = dark
      ? `rgba(64, 42, 20, ${0.24 + rand() * 0.34})`
      : `rgba(242, 224, 184, ${0.18 + rand() * 0.26})`
    ctx.lineWidth = 0.9 + rand() * 1.4
    bctx.strokeStyle = dark ? '#242424' : '#dedede'
    bctx.lineWidth = 1.4

    for (const tctx of [ctx, bctx]) {
      tctx.beginPath()
      for (let x = 0; x <= w; x += 16) {
        const u = (x / w) * Math.PI * 2
        const wy = y + Math.sin(u * cycles1 + phase) * amp + Math.cos(u * cycles2 - phase) * (amp * 0.42)
        if (x === 0) tctx.moveTo(x, wy)
        else tctx.lineTo(x, wy)
      }
      tctx.stroke()
    }
  }

  // 茶漬水痕與書角泛暗
  for (let i = 0; i < 45; i++) {
    const x = rand() * w
    const y = rand() * h
    const rx = 18 + rand() * 68
    const ry = 6 + rand() * 18
    ctx.fillStyle = `rgba(74, 48, 22, ${0.06 + rand() * 0.1})`
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  const map = new THREE.CanvasTexture(c)
  map.wrapS = THREE.RepeatWrapping
  map.repeat.set(1, 1)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const bump = new THREE.CanvasTexture(bc)
  bump.wrapS = THREE.RepeatWrapping
  bump.repeat.set(1, 1)
  bump.anisotropy = 8
  return { map, bump }
}

function makeOpenPageSideTexture(side: 'left' | 'right'): THREE.CanvasTexture {
  const w = 512
  const h = 640
  const scale = 2
  const c = document.createElement('canvas')
  c.width = w * scale
  c.height = h * scale
  const ctx = c.getContext('2d')!
  ctx.scale(scale, scale)
  const rand = makeRng(side === 'left' ? 701 : 919)

  const g = ctx.createLinearGradient(0, 0, w, 0)
  if (side === 'left') {
    g.addColorStop(0, '#bfa476')
    g.addColorStop(0.09, '#dfcba4')
    g.addColorStop(0.84, '#e0cca6')
    g.addColorStop(1, '#8c6f46')
  } else {
    g.addColorStop(0, '#8c6f46')
    g.addColorStop(0.16, '#e0cca6')
    g.addColorStop(0.91, '#dfcba4')
    g.addColorStop(1, '#bfa476')
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)

  const vg = ctx.createLinearGradient(0, 0, 0, h)
  vg.addColorStop(0, 'rgba(104, 72, 34, 0.32)')
  vg.addColorStop(0.08, 'rgba(104, 72, 34, 0)')
  vg.addColorStop(0.92, 'rgba(104, 72, 34, 0)')
  vg.addColorStop(1, 'rgba(94, 62, 28, 0.36)')
  ctx.fillStyle = vg
  ctx.fillRect(0, 0, w, h)

  for (let i = 0; i < 2000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(116, 82, 42, 0.07)' : 'rgba(255, 248, 224, 0.08)'
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 2)
  }

  ctx.strokeStyle = 'rgba(98, 64, 28, 0.45)'
  ctx.lineWidth = 2.4
  const outerX = side === 'left' ? 18 : 6
  const boxW = w - 24
  ctx.strokeRect(outerX, 16, boxW, h - 32)
  ctx.strokeStyle = 'rgba(156, 114, 52, 0.3)'
  ctx.lineWidth = 1.2
  ctx.strokeRect(outerX + 6, 22, boxW - 12, h - 44)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 鍛造做舊青銅哥德鳶尾書扣飾板（貼合封面右側邊緣，參照圖造型） */
function makeGothicClaspMesh(bronzeMat: THREE.Material, rivetMat: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  const shape = new THREE.Shape()
  // x = 0 為右側書邊，向 -x（封面內側）延伸約 1.05 單位，z 方向寬約 0.62
  shape.moveTo(0.04, -0.30)
  shape.lineTo(-0.34, -0.30)
  shape.quadraticCurveTo(-0.44, -0.14, -0.60, -0.14)
  shape.quadraticCurveTo(-0.68, -0.26, -0.78, -0.22)
  shape.quadraticCurveTo(-0.82, -0.12, -1.04, 0)
  shape.quadraticCurveTo(-0.82, 0.12, -0.78, 0.22)
  shape.quadraticCurveTo(-0.68, 0.26, -0.60, 0.14)
  shape.quadraticCurveTo(-0.44, 0.14, -0.34, 0.30)
  shape.lineTo(0.04, 0.30)
  shape.closePath()

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 2,
  })
  geo.rotateX(-Math.PI / 2)
  const plate = new THREE.Mesh(geo, bronzeMat)
  plate.castShadow = true
  plate.receiveShadow = true
  g.add(plate)

  // 三枚做舊青銅圓鉚釘
  for (const [rx, rz, rr] of [[-0.20, -0.17, 0.036], [-0.20, 0.17, 0.036], [-0.72, 0, 0.042]] as const) {
    const rivet = new THREE.Mesh(new THREE.SphereGeometry(rr, 10, 8), rivetMat)
    rivet.scale.set(1, 0.55, 1)
    rivet.position.set(rx, 0.056, rz)
    g.add(rivet)
  }
  return g
}

export function buildBattleBook(): BattleBookRig {
  const root = new THREE.Group()
  // 戰典 1:1 穩固置於 3D 木桌上，始終不縮放、不飛向鏡頭
  root.position.set(BOOK_SPINE_X, 0.004, BOOK_CENTER_Z)

  const { map: coverMap, bump: coverBump } = makeBookLeatherTextures()
  const { map: spineMap, bump: spineBump } = makeSpineLeatherTextures()
  const { map: pageEdgeMap, bump: pageEdgeBump } = makeBookPageEdgeTextures()
  const endpaperTex = makeEndpaperTexture()
  const leftPageTex = makeOpenPageSideTexture('left')
  const rightPageTex = makeOpenPageSideTexture('right')

  const leatherEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x321e13,
    bumpMap: spineBump,
    bumpScale: 0.04,
    roughness: 0.82,
    metalness: 0.04,
  })
  const leatherCoverMat = new THREE.MeshStandardMaterial({
    map: coverMap,
    bumpMap: coverBump,
    bumpScale: 0.085,
    roughness: 0.78,
    metalness: 0.08,
  })
  const spineMat = new THREE.MeshStandardMaterial({
    map: spineMap,
    bumpMap: spineBump,
    bumpScale: 0.075,
    roughness: 0.76,
    metalness: 0.06,
  })
  const endpaperMat = new THREE.MeshStandardMaterial({ map: endpaperTex, roughness: 0.84, metalness: 0.03 })
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0x8f7447,
    roughness: 0.48,
    metalness: 0.72,
    emissive: 0x1d1408,
    emissiveIntensity: 0.12,
  })
  const bronzeDarkMat = new THREE.MeshStandardMaterial({
    color: 0x6b5431,
    roughness: 0.54,
    metalness: 0.68,
  })
  const pageEdgeMat = new THREE.MeshStandardMaterial({
    map: pageEdgeMap,
    bumpMap: pageEdgeBump,
    bumpScale: 0.055,
    roughness: 0.9,
    metalness: 0.01,
  })
  const leftPageTopMat = new THREE.MeshStandardMaterial({ map: leftPageTex, roughness: 0.88, metalness: 0.01 })
  const rightPageTopMat = new THREE.MeshStandardMaterial({ map: rightPageTex, roughness: 0.88, metalness: 0.01 })
  const turnPageMat = new THREE.MeshStandardMaterial({
    color: 0xdec9a0,
    roughness: 0.88,
    metalness: 0.01,
    side: THREE.DoubleSide,
  })
  const ribbonMat = new THREE.MeshStandardMaterial({ color: 0x4b1a16, roughness: 0.84, metalness: 0.02, side: THREE.DoubleSide })

  const closedHeight = BOOK_COVER_T * 2 + BOOK_HALF_STACK * 2

  /** 厚重木芯包皮封面（附圓潤包邊條，避免銳利紙片感） */
  const addBoardBevel = (parent: THREE.Object3D, yMid: number) => {
    const r = BOOK_COVER_T * 0.5
    const foreRim = new THREE.Mesh(new THREE.CylinderGeometry(r, r, BOOK_COVER_D, 10), leatherEdgeMat)
    foreRim.rotation.x = Math.PI / 2
    foreRim.position.set(BOOK_COVER_W, yMid, 0)
    foreRim.castShadow = true
    parent.add(foreRim)
    for (const sz of [-1, 1]) {
      const tbRim = new THREE.Mesh(new THREE.CylinderGeometry(r, r, BOOK_COVER_W, 10), leatherEdgeMat)
      tbRim.rotation.z = Math.PI / 2
      tbRim.position.set(BOOK_COVER_W / 2, yMid, sz * (BOOK_COVER_D / 2))
      tbRim.castShadow = true
      parent.add(tbRim)
    }
  }

  // 1. 封底（右半邊，始終穩穩平貼桌面 x ∈ [0, BOOK_COVER_W]）
  const rightCover = new THREE.Group()
  const backMaterials = [leatherEdgeMat, leatherEdgeMat, endpaperMat, leatherEdgeMat, leatherEdgeMat, leatherEdgeMat]
  const backBoard = new THREE.Mesh(new THREE.BoxGeometry(BOOK_COVER_W, BOOK_COVER_T, BOOK_COVER_D), backMaterials)
  backBoard.position.set(BOOK_COVER_W / 2, BOOK_COVER_T / 2, 0)
  backBoard.castShadow = true
  backBoard.receiveShadow = true
  rightCover.add(backBoard)
  addBoardBevel(rightCover, BOOK_COVER_T / 2)
  // 封底右側兩組做舊青銅扣座
  for (const cz of [-1.42, 1.42]) {
    const catchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.56), bronzeDarkMat)
    catchPlate.position.set(BOOK_COVER_W + 0.05, BOOK_COVER_T * 0.55, cz)
    rightCover.add(catchPlate)
  }
  root.add(rightCover)

  // 2. 右側厚重毛邊書頁塊（閉合時高達 1.04，翻開後降為 0.52）
  const rightStackPivot = new THREE.Group()
  rightStackPivot.position.set(0, BOOK_COVER_T, 0)
  const rightPageW = BOOK_PAGE_W - 0.01
  const rightPageGeo = new THREE.BoxGeometry(rightPageW, BOOK_HALF_STACK, BOOK_PAGE_D)
  rightPageGeo.translate(rightPageW / 2 + 0.01, BOOK_HALF_STACK / 2, 0)
  const rightPageMesh = new THREE.Mesh(rightPageGeo, [
    pageEdgeMat, leatherEdgeMat, rightPageTopMat, pageEdgeMat, pageEdgeMat, pageEdgeMat,
  ])
  rightPageMesh.castShadow = true
  rightPageMesh.receiveShadow = true
  rightStackPivot.add(rightPageMesh)
  root.add(rightStackPivot)

  // 3. 左側厚重毛邊書頁塊（翻開後疊起至 0.52，與右側完全齊平）
  const leftStackPivot = new THREE.Group()
  leftStackPivot.position.set(0, BOOK_COVER_T, 0)
  const leftPageW = BOOK_PAGE_W - 0.01
  const leftPageGeo = new THREE.BoxGeometry(leftPageW, BOOK_HALF_STACK, BOOK_PAGE_D)
  leftPageGeo.translate(-(leftPageW / 2 + 0.01), BOOK_HALF_STACK / 2, 0)
  const leftPageMesh = new THREE.Mesh(leftPageGeo, [
    leatherEdgeMat, pageEdgeMat, leftPageTopMat, pageEdgeMat, pageEdgeMat, pageEdgeMat,
  ])
  leftPageMesh.castShadow = true
  leftPageMesh.receiveShadow = true
  leftStackPivot.add(leftPageMesh)
  root.add(leftStackPivot)

  // 4. 厚重圓弧皮革書脊 + 五道飽滿雙壓線凸筋（純做舊皮革質感，貼合參照圖）
  const spineGroup = new THREE.Group()
  const spineR = closedHeight / 2
  const spineGeo = new THREE.CylinderGeometry(spineR, spineR, BOOK_COVER_D + 0.04, 18, 1, false, Math.PI, Math.PI)
  spineGeo.rotateX(Math.PI / 2)
  const spineMesh = new THREE.Mesh(spineGeo, spineMat)
  spineMesh.castShadow = true
  spineMesh.receiveShadow = true
  spineGroup.add(spineMesh)

  for (const rz of [-2.16, -1.08, 0, 1.08, 2.16]) {
    // 主飽滿皮筋
    const mainRibGeo = new THREE.TorusGeometry(spineR + 0.02, 0.085, 10, 18, Math.PI)
    mainRibGeo.rotateZ(Math.PI / 2)
    const mainRib = new THREE.Mesh(mainRibGeo, spineMat)
    mainRib.position.z = rz
    mainRib.castShadow = true
    spineGroup.add(mainRib)
    // 兩側細壓槽凸稜
    for (const dz of [-0.11, 0.11]) {
      const subRibGeo = new THREE.TorusGeometry(spineR + 0.01, 0.026, 8, 16, Math.PI)
      subRibGeo.rotateZ(Math.PI / 2)
      const subRib = new THREE.Mesh(subRibGeo, leatherEdgeMat)
      subRib.position.z = rz + dz
      spineGroup.add(subRib)
    }
  }
  // 書脊上下端皮包頭（headband cap）
  for (const sz of [-1, 1]) {
    const capGeo = new THREE.TorusGeometry(spineR + 0.008, 0.048, 8, 16, Math.PI)
    capGeo.rotateZ(Math.PI / 2)
    const cap = new THREE.Mesh(capGeo, leatherEdgeMat)
    cap.position.z = sz * (BOOK_COVER_D / 2)
    spineGroup.add(cap)
  }
  root.add(spineGroup)

  // 5. 厚實皮革封面（含躍獅紋章浮雕與兩枚做舊青銅鳶尾書扣）
  const frontCoverPivot = new THREE.Group()
  const frontMaterials = [leatherEdgeMat, leatherEdgeMat, leatherCoverMat, endpaperMat, leatherEdgeMat, leatherEdgeMat]
  const frontBoard = new THREE.Mesh(new THREE.BoxGeometry(BOOK_COVER_W, BOOK_COVER_T, BOOK_COVER_D), frontMaterials)
  frontBoard.position.set(BOOK_COVER_W / 2, BOOK_COVER_T / 2, 0)
  frontBoard.castShadow = true
  frontBoard.receiveShadow = true
  frontCoverPivot.add(frontBoard)
  addBoardBevel(frontCoverPivot, BOOK_COVER_T / 2)

  // 封面右側兩枚雕塑感哥德鳶尾青銅扣（固定於封面 + 活動豎向扣帶）
  const claspPivots: THREE.Group[] = []
  for (const cz of [-1.42, 1.42]) {
    const topOrnament = makeGothicClaspMesh(bronzeMat, bronzeDarkMat)
    topOrnament.position.set(BOOK_COVER_W, BOOK_COVER_T + 0.002, cz)
    frontCoverPivot.add(topOrnament)

    const claspPivot = new THREE.Group()
    claspPivot.position.set(BOOK_COVER_W + 0.06, BOOK_COVER_T * 0.6, cz)
    const hingePin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.64, 10), bronzeDarkMat)
    hingePin.rotation.x = Math.PI / 2
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.085, closedHeight * 0.9, 0.52), bronzeMat)
    strap.position.set(0.03, -(closedHeight * 0.44), 0)
    strap.castShadow = true
    const strapRib = new THREE.Mesh(new THREE.BoxGeometry(0.105, closedHeight * 0.72, 0.12), bronzeDarkMat)
    strapRib.position.set(0.035, -(closedHeight * 0.44), 0)
    claspPivot.add(hingePin, strap, strapRib)
    frontCoverPivot.add(claspPivot)
    claspPivots.push(claspPivot)
  }
  root.add(frontCoverPivot)

  // 6. 翻頁動畫用的三張微弧羊皮紙散頁（厚典開合時由右向左飄然翻動）
  const turningPages: { pivot: THREE.Group; start: number; span: number }[] = []
  const makeArchPageGeo = (arch: number) => {
    const pw = BOOK_PAGE_W - 0.1
    const geo = new THREE.PlaneGeometry(pw, BOOK_PAGE_D - 0.08, 14, 1)
    geo.rotateX(-Math.PI / 2)
    geo.translate(pw / 2 + 0.03, 0, 0)
    const pos = geo.attributes.position!
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i)
      const u = THREE.MathUtils.clamp((px - 0.03) / pw, 0, 1)
      pos.setY(i, Math.sin(u * Math.PI) * arch)
    }
    geo.computeVertexNormals()
    return geo
  }
  for (const cfg of [
    { start: 0.16, span: 0.42, arch: 0.22 },
    { start: 0.27, span: 0.42, arch: 0.18 },
    { start: 0.38, span: 0.42, arch: 0.14 },
  ]) {
    const pivot = new THREE.Group()
    pivot.position.set(0, BOOK_COVER_T + BOOK_HALF_STACK, 0)
    const sheet = new THREE.Mesh(makeArchPageGeo(cfg.arch), turnPageMat)
    sheet.castShadow = true
    sheet.receiveShadow = true
    pivot.add(sheet)
    root.add(pivot)
    turningPages.push({ pivot, start: cfg.start, span: cfg.span })
  }

  // 7. 低調暗酒紅絲帶書籤（從書底自然垂出一小截）
  const ribbonGeo = new THREE.PlaneGeometry(0.22, 0.92, 1, 6)
  ribbonGeo.rotateX(-Math.PI / 2)
  const rpos = ribbonGeo.attributes.position!
  for (let i = 0; i < rpos.count; i++) {
    const rz = rpos.getZ(i)
    const u = (rz + 0.46) / 0.92
    rpos.setY(i, (1 - u) * 0.16 + Math.sin(u * Math.PI) * 0.025)
    rpos.setX(i, rpos.getX(i) + Math.sin(u * Math.PI * 1.2) * 0.04)
  }
  ribbonGeo.computeVertexNormals()
  const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat)
  ribbon.position.set(0.06, 0.012, BOOK_COVER_D / 2 + 0.34)
  ribbon.rotation.y = 0.08
  ribbon.castShadow = true
  root.add(ribbon)

  // 8. 攤開後書頁中縫柔影條
  const gutterCanvas = document.createElement('canvas')
  gutterCanvas.width = 64
  gutterCanvas.height = 8
  const gctx = gutterCanvas.getContext('2d')!
  const gg = gctx.createLinearGradient(0, 0, 64, 0)
  gg.addColorStop(0, 'rgba(30, 17, 7, 0)')
  gg.addColorStop(0.5, 'rgba(24, 12, 4, 0.48)')
  gg.addColorStop(1, 'rgba(30, 17, 7, 0)')
  gctx.fillStyle = gg
  gctx.fillRect(0, 0, 64, 8)
  const gutterTex = new THREE.CanvasTexture(gutterCanvas)
  const gutterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.58, BOOK_PAGE_D),
    new THREE.MeshBasicMaterial({ map: gutterTex, transparent: true, depthWrite: false }),
  )
  gutterMesh.rotation.x = -Math.PI / 2
  gutterMesh.position.set(0, BOOK_COVER_T + BOOK_HALF_STACK + 0.004, 0)
  root.add(gutterMesh)

  function update(progress: number) {
    const p = THREE.MathUtils.clamp(progress, 0, 1)
    const openEase = smoothstep(0.08, 0.72, p)
    const claspEase = smoothstep(0, 0.16, p)

    // 書本固定原地 1:1 平放在木桌上，不縮放也不向玩家移動
    root.scale.setScalar(1)
    root.position.set(BOOK_SPINE_X, 0.004, BOOK_CENTER_Z)

    // 厚重封面繞書脊向左 180° 沉穩翻開平鋪於桌面
    frontCoverPivot.position.set(0, THREE.MathUtils.lerp(BOOK_COVER_T + BOOK_HALF_STACK * 2, BOOK_COVER_T, openEase), 0)
    frontCoverPivot.rotation.z = openEase * Math.PI
    for (const cp of claspPivots) {
      cp.rotation.z = claspEase * 1.85
      cp.visible = openEase < 0.78
    }

    // 圓弧凸筋書脊隨翻開平滑旋平壓至書縫下方
    spineGroup.position.set(
      THREE.MathUtils.lerp(-0.02, 0, openEase),
      THREE.MathUtils.lerp(spineR, BOOK_COVER_T * 0.72, openEase),
      0,
    )
    spineGroup.rotation.z = openEase * (Math.PI / 2)
    spineGroup.scale.set(
      THREE.MathUtils.lerp(0.56, 0.18, openEase),
      THREE.MathUtils.lerp(1, 0.78, openEase),
      1,
    )

    // 右頁塊從完整厚塊降為半厚；左頁塊隨翻頁落地逐層疊至齊平
    rightStackPivot.scale.y = THREE.MathUtils.lerp(2, 1, smoothstep(0.18, 0.76, p))
    const leftFill = smoothstep(0.28, 0.82, p)
    leftStackPivot.visible = leftFill > 0.01
    leftStackPivot.scale.y = Math.max(0.02, leftFill)

    // 三張散頁依次翻動
    for (const tp of turningPages) {
      const localT = smoothstep(tp.start, tp.start + tp.span, p)
      const active = p > tp.start && p < tp.start + tp.span
      tp.pivot.visible = active
      if (active) {
        tp.pivot.rotation.z = localT * Math.PI
        tp.pivot.position.y = BOOK_COVER_T + BOOK_HALF_STACK + Math.sin(localT * Math.PI) * 0.08
      }
    }

    gutterMesh.visible = openEase > 0.55
    ;(gutterMesh.material as THREE.MeshBasicMaterial).opacity = smoothstep(0.55, 0.9, p)
    ribbon.position.x = THREE.MathUtils.lerp(BOOK_COVER_W * 0.3, 0.06, openEase)
    root.updateMatrixWorld(true)
  }

  update(0)
  return { root, update }
}

import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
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
  update(progress: number, leaf?:number): void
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

  // Blind tooling, interlaced compass borders and waxed linen stitches.
  for(const g of [ctx,bctx]){
    const height=g===bctx
    g.save()
    g.translate(526,640)
    for(const sign of [-1,1]){
      g.save()
      g.scale(1,sign)
      for(const side of [-1,1]){
        g.save()
        g.scale(side,1)
        for(const off of [0,10,27]){
          g.beginPath()
          g.moveTo(0,-522+off)
          g.bezierCurveTo(54,-418+off,330-off,-413,351-off,-96)
          g.lineTo(351-off,0)
          g.strokeStyle=height?'#161616':'#160c08'
          g.lineWidth=7
          g.stroke()
          g.strokeStyle=height?'#999':'#986137'
          g.lineWidth=2
          g.stroke()
        }
        for(let i=0;i<15;i++){
          g.save()
          g.translate(387,-140-i*23)
          g.rotate(.65)
          g.strokeStyle=height?'#333':'#99673d'
          g.lineWidth=2
          g.strokeRect(-6,-6,12,12)
          g.restore()
        }
        g.restore()
      }
      g.restore()
    }
    g.setLineDash([7,6])
    g.lineWidth=3
    g.strokeStyle=height?'#bdbdbd':'#b08050'
    g.strokeRect(-412,-600,870,1200)
    g.restore()
  }
  const shade=ctx.createRadialGradient(526,640,240,526,640,307)
  shade.addColorStop(0,'rgba(9,4,1,.92)')
  shade.addColorStop(1,'rgba(9,4,1,0)')
  ctx.fillStyle=shade
  ctx.fillRect(190,300,680,680)
  for(const sign of [-1,1]){
    ctx.save()
    ctx.translate(526,640)
    ctx.scale(1,sign)
    for(const side of [-1,1]){
      ctx.save()
      ctx.scale(side,1)
      ctx.strokeStyle='#95623a'
      ctx.lineWidth=2
      for(let j=0;j<3;j++){
        ctx.beginPath()
        ctx.moveTo(0,-460+j*9)
        ctx.bezierCurveTo(13,-395,139,-407+j*9,123,-348)
        ctx.bezierCurveTo(110,-314,57,-353,89,-367)
        ctx.stroke()
      }
      for(let j=0;j<7;j++){
        ctx.beginPath()
        ctx.ellipse(17+j*13,-401+j*6,5,14,-.55,0,2*Math.PI)
        ctx.stroke()
      }
      ctx.restore()
    }
    ctx.restore()
  }
  // Grain and rubbed high spots.
  const pixels=ctx.getImageData(0,0,w,h)
  const relief=bctx.getImageData(0,0,w,h)
  for(let i=0;i<pixels.data.length;i+=4){
    const grain=rand()+rand()-1
    const x=(i/4)%w,y=Math.floor(i/4/w)
    const wear=Math.exp(-Math.min(x,w-x,y,h-y)/27)
    for(let k=0;k<3;k++){
      pixels.data[i+k]! += grain*21+wear*(38+grain*48)*(1-.32*k)
      relief.data[i+k]! += grain*61
    }
  }
  ctx.putImageData(pixels,0,0)
  bctx.putImageData(relief,0,0)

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
  // Deckled folios, fibres and mottled sizing under the ink.
  for(let i=0;i<1700;i++){
    const x=rand()*w,y=rand()*h,r=1+rand()**4*29
    const cloud=ctx.createRadialGradient(x,y,0,x,y,r)
    cloud.addColorStop(0,i%2?'rgba(94,50,21,.065)':'rgba(255,252,234,.13)')
    cloud.addColorStop(1,'transparent')
    ctx.fillStyle=cloud;ctx.fillRect(x-r,y-r,r*2,r*2)
  }
  for(let i=0;i<44000;i++){
    ctx.fillStyle=i%2?'rgba(76,40,12,.115)':'rgba(255,251,224,.26)'
    ctx.fillRect(rand()*w,rand()*h,.3+rand()**6*4,.25+rand()*.6)
  }
  ctx.save()
  if(side==='right'){ctx.translate(w,0);ctx.scale(-1,1)}
  for(let i=0;i<16;i++){
    ctx.fillStyle=i%2?'#654420a3':'#ffecbd94'
    ctx.fillRect(i*.91,0,.95,h)
  }
  ctx.restore()
  ctx.strokeStyle='rgba(98,64,28,.26)'
  ctx.lineWidth=.9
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
// Dense signatures with scalloped fore-edges and small variations between gatherings.
function signatureBlock(width:number){
  const geo=new THREE.BoxGeometry(width,BOOK_HALF_STACK,BOOK_PAGE_D,24,96,24)
  const v=geo.attributes.position!
  for(let i=0;i<v.count;i++){
    const x=v.getX(i), y=v.getY(i), z=v.getZ(i)
    const row=Math.round((y/BOOK_HALF_STACK+.5)*96)
    const edge=.009*Math.abs(Math.sin(row*Math.PI/12))+.0016*Math.sin(row*7.3)+.001*Math.cos(5*x+row+z)
    v.setXYZ(i,x+edge*x*2/width,y,z+edge*z*2/BOOK_PAGE_D)
  }
  // Keep side normals smooth at subpixel paper edges.
  return geo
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
    bumpScale: 0.045,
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
    color: 0x997140,
    roughness: 0.48,
    metalness: 0.72,
    emissive: 0x1d1408,
    emissiveIntensity: 0.12,
  })
  const bronzeDarkMat = new THREE.MeshStandardMaterial({
    color: 0x513622,
    roughness: 0.54,
    metalness: 0.68,
  })
  const pageEdgeMat = new THREE.MeshStandardMaterial({
    map: pageEdgeMap,
    bumpMap: pageEdgeBump,
    bumpScale: 0.018,
    roughness: 0.9,
    metalness: 0.01,
  })
  const leftPageTopMat = new THREE.MeshStandardMaterial({ map: leftPageTex, roughness: 0.88, metalness: 0.01 })
  const rightPageTopMat = new THREE.MeshStandardMaterial({ map: rightPageTex, roughness: 0.88, metalness: 0.01 })
  const turnPageMat = new THREE.MeshStandardMaterial({
    map: rightPageTex, color: 0xffecd0,
    roughness: 0.88,
    metalness: 0.01,
    side: THREE.DoubleSide,
  })
  const ribbonMat = new THREE.MeshStandardMaterial({ color: 0x69211d, roughness: 0.84, metalness: 0.02, side: THREE.DoubleSide })

  const closedHeight = BOOK_COVER_T * 2 + BOOK_HALF_STACK * 2

  // 1. 封底（右半邊，始終穩穩平貼桌面 x ∈ [0, BOOK_COVER_W]）
  const rightCover = new THREE.Group()
  const backMaterials = [leatherEdgeMat, leatherEdgeMat, endpaperMat, leatherEdgeMat, leatherEdgeMat, leatherEdgeMat]
  const backBoard = new THREE.Mesh(new RoundedBoxGeometry(BOOK_COVER_W, BOOK_COVER_T, BOOK_COVER_D, 6, .072), backMaterials)
  backBoard.position.set(BOOK_COVER_W / 2, BOOK_COVER_T / 2, 0)
  backBoard.castShadow = true
  backBoard.receiveShadow = true
  rightCover.add(backBoard)

  root.add(rightCover)

  // 2. 右側厚重毛邊書頁塊（閉合時高達 1.04，翻開後降為 0.52）
  const rightStackPivot = new THREE.Group()
  rightStackPivot.position.set(0, BOOK_COVER_T, 0)
  const rightPageW = BOOK_PAGE_W - 0.01
  const rightPageGeo = signatureBlock(rightPageW)
  rightPageGeo.translate(rightPageW / 2 + 0.01, BOOK_HALF_STACK / 2, 0)
  function curvePages(geo:THREE.BoxGeometry,dir:number){
    const base=geo.attributes.position!, shape=base.clone()
    for(let i=0;i<base.count;i++){
      const u=Math.abs(base.getX(i))/BOOK_PAGE_W
      const drop=.115*Math.exp(-u*23)+.055*u**6+.012*Math.sin(u*8+dir*base.getZ(i))
      shape.setY(i,base.getY(i)-drop*Math.max(0,base.getY(i)/BOOK_HALF_STACK))
    }
    geo.morphAttributes.position=[shape]
    const curved=geo.clone()
    curved.setAttribute('position',shape)
    curved.computeVertexNormals()
    geo.morphAttributes.normal=[curved.getAttribute('normal').clone()]
    curved.dispose()
  }
  curvePages(rightPageGeo,1)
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
  const leftPageGeo = signatureBlock(leftPageW)
  leftPageGeo.translate(-(leftPageW / 2 + 0.01), BOOK_HALF_STACK / 2, 0)
  curvePages(leftPageGeo,-1)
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
  const spineGeo = new THREE.CylinderGeometry(spineR, spineR, BOOK_COVER_D + 0.04, 64, 1, false, Math.PI, Math.PI)
  spineGeo.rotateX(Math.PI / 2)
  const spineMesh = new THREE.Mesh(spineGeo, spineMat)
  spineMesh.castShadow = true
  spineMesh.receiveShadow = true
  spineGroup.add(spineMesh)

  // Bridge the flat side of the half-cylinder to the recessed page edges.
  // Both ends tuck into the boards and fold with the spine.
  const lining = new THREE.Mesh(
    new RoundedBoxGeometry(.52, spineR * 1.96, BOOK_COVER_D - .06, 5, .05),
    spineMat,
  )
  lining.position.x = .065
  lining.castShadow = lining.receiveShadow = true
  spineGroup.add(lining)

  for (const rz of [-2.16, -1.08, 0, 1.08, 2.16]) {
    // 主飽滿皮筋
    const mainRibGeo = new THREE.TorusGeometry(spineR + 0.02, 0.085, 14, 56, Math.PI)
    mainRibGeo.rotateZ(Math.PI / 2)
    const mainRib = new THREE.Mesh(mainRibGeo, spineMat)
    mainRib.position.z = rz
    mainRib.castShadow = true
    spineGroup.add(mainRib)
    // 兩側細壓槽凸稜
    for (const dz of [-0.11, 0.11]) {
      const subRibGeo = new THREE.TorusGeometry(spineR + 0.01, 0.026, 10, 56, Math.PI)
      subRibGeo.rotateZ(Math.PI / 2)
      const subRib = new THREE.Mesh(subRibGeo, bronzeMat)
      subRib.position.z = rz + dz
      spineGroup.add(subRib)
    }
  }
  // 書脊上下端皮包頭（headband cap）
  for (const sz of [-1, 1]) {
    const capGeo = new THREE.TorusGeometry(spineR + 0.008, 0.048, 10, 56, Math.PI)
    capGeo.rotateZ(Math.PI / 2)
    const cap = new THREE.Mesh(capGeo, leatherEdgeMat)
    cap.position.z = sz * (BOOK_COVER_D / 2)
    spineGroup.add(cap)
  }
  root.add(spineGroup)

  // 5. 厚實皮革封面
  const frontCoverPivot = new THREE.Group()
  const frontMaterials = [leatherEdgeMat, leatherEdgeMat, leatherCoverMat, endpaperMat, leatherEdgeMat, leatherEdgeMat]
  const frontBoard = new THREE.Mesh(new RoundedBoxGeometry(BOOK_COVER_W, BOOK_COVER_T, BOOK_COVER_D, 6, .072), frontMaterials)
  frontBoard.position.set(BOOK_COVER_W / 2, BOOK_COVER_T / 2, 0)
  frontBoard.castShadow = true
  frontBoard.receiveShadow = true
  frontCoverPivot.add(frontBoard)
  root.add(frontCoverPivot)
  const fittings=new THREE.Group()
  fittings.position.y=BOOK_COVER_T
  frontCoverPivot.add(fittings)
  const brass=new THREE.MeshStandardMaterial({color:0xc49758,metalness:.64,roughness:.43,bumpMap:spineBump,bumpScale:.012,emissive:0x211306})
  const enamel=new THREE.MeshStandardMaterial({color:0x182c2b,roughness:.57,metalness:.21,bumpMap:coverBump,bumpScale:.026})
  const put=(geo:THREE.BufferGeometry,mat:THREE.Material,x:number,y:number,z:number)=>{
    const mesh=new THREE.Mesh(geo,mat)
    mesh.position.set(x,y,z)
    mesh.castShadow=mesh.receiveShadow=true
    fittings.add(mesh)
    return mesh
  }
  const dialX=2.39
  const circle=(radius:number,tube:number,h:number,mat:THREE.Material)=>{
    const ring=put(new THREE.TorusGeometry(radius,tube,12,128),mat,dialX,h,0)
    ring.rotation.x=Math.PI/2
  }
  put(new THREE.CylinderGeometry(1.22,1.27,.037,128),bronzeDarkMat,dialX,.016,0)
  put(new THREE.CylinderGeometry(1.16,1.17,.02,128),enamel,dialX,.041,0)
  circle(1.23,.027,.038,brass)
  circle(1.16,.014,.055,bronzeMat)
  circle(.99,.019,.058,brass)
  circle(.91,.009,.055,bronzeMat)
  circle(.57,.014,.058,bronzeMat)
  const ticks=new THREE.InstancedMesh(new THREE.BoxGeometry(.019,.015,.11),brass,96)
  for(let i=0;i<96;i++){
    const a=i*Math.PI/48
    const matrix=new THREE.Matrix4().makeRotationY(a)
    matrix.scale(new THREE.Vector3(i%4?1:2,1,i%4?.42:1))
    ticks.setMatrixAt(i,matrix.setPosition(dialX+1.08*Math.sin(a),.058,1.08*Math.cos(a)))
  }
  fittings.add(ticks)
  // Faceted compass rose. Each ridge has two differently burnished faces.
  for(const sign of [-1,1]){
    const points:number[]=[]
    for(let i=0;i<16;i++){
      const a=i*Math.PI/8, len=i%2?.51:i%4?.84:1.37
      const vertex=(x:number,h:number,z:number)=>points.push(x*Math.cos(a)+z*Math.sin(a),h,z*Math.cos(a)-x*Math.sin(a))
      vertex(0,.151,.119)
      vertex(sign*(i%2?.064:.119),.059,.24)
      vertex(0,.077,len)
    }
    const geo=new THREE.BufferGeometry()
    geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3))
    geo.computeVertexNormals()
    const face=(sign===1?brass:bronzeMat).clone()
    face.side=THREE.DoubleSide
    put(geo,face,dialX,0,0)
  }
  put(new THREE.SphereGeometry(.178,40,20),brass,dialX,.115,0).scale.y=.47
  circle(.184,.019,.12,bronzeDarkMat)
  const mount=new THREE.Shape()
  mount.moveTo(0,0)
  mount.lineTo(1.03,0)
  mount.bezierCurveTo(.95,.15,.85,.05,.76,.18)
  mount.bezierCurveTo(.65,.34,.49,.13,.36,.36)
  mount.bezierCurveTo(.13,.49,.34,.65,.18,.76)
  mount.bezierCurveTo(.05,.85,.15,.95,0,1.03)
  mount.closePath()
  for(const t of [.29,.52]){
    for(const [x,y] of [[.094,t],[t,.094]] as const){
      const hole=new THREE.Path()
      hole.absellipse(x,y,.037,.037,0,2*Math.PI,true,0)
      mount.holes.push(hole)
    }
  }
  const casting=new THREE.ExtrudeGeometry(mount,{depth:.026,bevelThickness:.009,bevelSize:.009,bevelSegments:3})
  casting.rotateX(-Math.PI/2)
  const stud=new THREE.SphereGeometry(.046,16,10)
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const x=sx>0?.099:4.55,z=sz>0?2.9:-2.9
    put(casting,bronzeMat,x,.008,z).scale.set(sx,1,sz)
    for(const [u,v] of [[.14,.14],[.77,.07],[.07,.77],[.26,.26]] as const){
      put(stud,brass,x+sx*u,.046,z-sz*v).scale.y=.59
    }
  }
  // Wrapped leather bands at the sewing supports.
  const band=new RoundedBoxGeometry(.38,.077,.185,4,.038)
  for(const z of [-2.16,-1.08,0,1.08,2.16]){
    put(band,spineMat,.19,.007,z)
  }

  // All leaves share the centre seam. The upper text block travels with its board.
  const hingeY = BOOK_COVER_T + BOOK_HALF_STACK
  const turningPages = Array.from({length:5},(_,index)=>{
    const geo = new THREE.PlaneGeometry(BOOK_PAGE_W-.04,BOOK_PAGE_D-.04,36,8)
    geo.rotateX(-Math.PI/2)
    const sheet = new THREE.Mesh(geo,turnPageMat)
    sheet.position.y=hingeY
    sheet.castShadow=sheet.receiveShadow=true
    sheet.frustumCulled=false
    root.add(sheet)
    return {sheet,start:.105+.043*index}
  })

  // 7. 低調暗酒紅絲帶書籤（從書底自然垂出一小截）
  const ribbonGeo = new THREE.PlaneGeometry(0.23, 0.92, 8, 20)
  ribbonGeo.rotateX(-Math.PI / 2)
  const rpos = ribbonGeo.attributes.position!
  for (let i = 0; i < rpos.count; i++) {
    const rz = rpos.getZ(i)
    const u = (rz + 0.46) / 0.92
    const across=rpos.getX(i)/.115
    rpos.setZ(i,rz-.115*(1-Math.abs(across))*Math.pow(u,5))
    rpos.setY(i,.16*(1-smoothstep(.15,.69,u))+.009*Math.cos(across*4)*u)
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

  function update(progress: number, leaf=1) {
    const p = THREE.MathUtils.clamp(progress, 0, 1)
    const openEase = smoothstep(.075,.48,p)
    for(const page of [leftPageMesh,rightPageMesh])page.morphTargetInfluences![0]=smoothstep(.82,1,openEase)
    const angle = Math.PI*openEase
    const half = angle/2
    const c = Math.cos(half)
    const sn = Math.sin(half)
    frontCoverPivot.rotation.z = angle
    frontCoverPivot.position.set(-BOOK_HALF_STACK*Math.sin(angle),hingeY+BOOK_HALF_STACK*Math.cos(angle),0)
    leftStackPivot.rotation.z = angle-Math.PI
    leftStackPivot.position.copy(frontCoverPivot.position)
    fittings.scale.y = 1-.99*smoothstep(.78,.98,openEase)
    // Shorten the spine along the chord between the two boards.
    spineGroup.rotation.z=half
    spineGroup.position.set(-spineR*sn*c,hingeY-spineR*sn*sn,0)
    spineGroup.scale.set(.53*c,.86*c,1)
    spineGroup.visible=c>.005

    // Monotone angular curl keeps the sheets ordered even when playback reverses.
    for(const {sheet,start} of turningPages){
      const t=leaf<1 && p>.99 ? smoothstep((start-.105)*1.5,.74+(start-.105)*1.5,leaf) : smoothstep(start,start+.34,p)
      const theta=t*Math.PI
      sheet.visible=theta>.001 && angle-theta>.001
      if(!sheet.visible) continue
      const pos=sheet.geometry.attributes.position!
      const uv=sheet.geometry.attributes.uv!
      for(let i=0;i<pos.count;i++){
        const u=uv.getX(i)
        const r=.018+u*(BOOK_PAGE_W-.04)
        const a=theta-(.34*u+.065*uv.getY(i))*Math.sin(theta)
        pos.setXY(i,r*Math.cos(a),r*Math.sin(a))
      }
      pos.needsUpdate=true
      sheet.geometry.computeVertexNormals()
    }
    gutterMesh.visible=p>.62
    gutterMesh.material.opacity=smoothstep(.62,.72,p)
    ribbon.position.x = THREE.MathUtils.lerp(BOOK_COVER_W * 0.3, 0.06, openEase)
    root.updateMatrixWorld(true)
  }

  update(0)
  return { root, update }
}

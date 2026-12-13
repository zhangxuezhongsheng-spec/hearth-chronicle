import * as THREE from 'three'
import type { AttackDiceDamageSummary, AttackDieSpec, AttackDieStyle } from '@/engine/combat'
import {
  playAttackDiceClack,
  playAttackDiceRollTick,
  playAttackDiceSettle,
  playAttackDiceTableHit,
  playAttackDiceThrow,
} from '@/fx/combatSfx'

export interface AttackDiceRollMeta {
  storyThrow?: {halfWidth:number;halfHeight:number}
  actorName: string
  actionName: string
  formulaText: string
  crit: boolean
  speed: 1 | 2
  /** 停穩讀出真實骰點後即時推演最終傷害與百分比修正（不改動真實 GameState） */
  resolveDamage?: (values: number[]) => AttackDiceDamageSummary | null
}

export interface AttackDiceTelemetry {
  active: boolean
  phase: 'idle' | 'rolling' | 'settled' | 'fading'
  /** 骰子群投影到容器像素座標系的緊密包圍盒 */
  box: { left: number; top: number; right: number; bottom: number; width: number; height: number }
  /** 每顆已讀出點數的骰子（滾動中為空陣列，停穩後立即可讀） */
  values: number[]
  sides: number[]
  styles: AttackDieStyle[]
  total: number
  /** 停穩後算出的真實傷害與百分比修正摘要（所見即所得） */
  damageSummary: AttackDiceDamageSummary | null
  meta: AttackDiceRollMeta | null
  opacity: number
}

export interface AttackDiceRollOutcome {
  values: number[]
  total: number
}

interface FaceDef {
  normal: THREE.Vector3
  value: number
}

interface DieTemplate {
  geometry: THREE.BufferGeometry
  edgeGeometry: THREE.EdgesGeometry
  materials: THREE.Material[]
  faces: FaceDef[]
  localVertices: THREE.Vector3[]
  radius: number
  /** D4 讀底面法線對應的頂點值，其餘讀朝上 (+Y) 法線值 */
  readBottomFace: boolean
}

interface ActiveDie {
  spec: AttackDieSpec
  mesh: THREE.Mesh
  edges: THREE.LineSegments
  shadow: THREE.Mesh
  faces: FaceDef[]
  localVertices: THREE.Vector3[]
  radius: number
  readBottomFace: boolean
  pos: THREE.Vector3
  vel: THREE.Vector3
  quat: THREE.Quaternion
  angVel: THREE.Vector3
  spawnDelay: number
  spawned: boolean
  stillTime: number
  settled: boolean
  rolledValue: number
  lastHitSfxAt: number
  lastRollTickAt: number
}

const SUPPORTED_SIDES = new Set([4, 6, 8, 10, 12, 20])
const GRAVITY = 35.0
const RESTITUTION = 0.38
const FRICTION = 0.58
const WALL_RESTITUTION = 0.44
const DIE_DIE_RESTITUTION = 0.45

function normalizeSides(s: number): 4 | 6 | 8 | 10 | 12 | 20 {
  if (SUPPORTED_SIDES.has(s)) return s as 4 | 6 | 8 | 10 | 12 | 20
  if (s <= 4) return 4
  if (s <= 6) return 6
  if (s <= 8) return 8
  if (s <= 10) return 10
  if (s <= 12) return 12
  return 20
}

/** 生成酒館暖燭 + 窗外微涼天光反射環境貼圖，讓黑曜金與象牙晶骰子自帶立體光澤 */
function createTavernEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0x16100b)

  const addPanel = (color: number, w: number, h: number, pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    )
    mesh.position.set(...pos)
    mesh.lookAt(0, 0, 0)
    envScene.add(mesh)
  }

  addPanel(0xffe09c, 8, 5, [-5, 7, 4])
  addPanel(0xffbb66, 7, 5, [6, 5.5, 5])
  addPanel(0x88b4ff, 6, 6, [5, 7, -6])
  addPanel(0xfff5dc, 5, 5, [0, 9, 1])
  addPanel(0x4a2c16, 12, 12, [0, -6, 0])

  const rt = pmrem.fromScene(envScene, 0.04)
  pmrem.dispose()
  return rt.texture
}

/** 建立接觸軟陰影貼圖 */
function createSoftShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60)
  g.addColorStop(0, 'rgba(6, 4, 2, 0.68)')
  g.addColorStop(0.55, 'rgba(10, 6, 3, 0.34)')
  g.addColorStop(1, 'rgba(10, 6, 3, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

/** 繪製三款典藏風格 D6 面貼圖：黑曜金（技能／法術）、緋紅鎏金（武器攻擊）、月白聖玉（附加屬性） */
function makeD6FaceTexture(value: number, style: AttackDieStyle): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  if (style === 'obsidian') {
    const bg = ctx.createRadialGradient(size * 0.42, size * 0.36, 12, size * 0.5, size * 0.5, size * 0.72)
    bg.addColorStop(0, '#27201c')
    bg.addColorStop(0.65, '#110d0b')
    bg.addColorStop(1, '#070504')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)

    // 內嵌細金框與四角小切花
    ctx.strokeStyle = 'rgba(218, 174, 92, 0.52)'
    ctx.lineWidth = 4
    ctx.strokeRect(14, 14, size - 28, size - 28)

    // 中心精緻十字星芒刻紋
    ctx.save()
    ctx.translate(size / 2, size / 2)
    ctx.strokeStyle = 'rgba(222, 180, 96, 0.42)'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(-48, 0); ctx.lineTo(48, 0)
    ctx.moveTo(0, -48); ctx.lineTo(0, 48)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, 26, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(210, 168, 84, 0.24)'
    ctx.lineWidth = 1.6
    ctx.stroke()
    ctx.restore()
  } else if (style === 'crimson') {
    // 緋紅鎏金・紅寶石血釉（武器攻擊專用）：中心醇亮寶石紅 → 深緋酒紅 → 暗赤黑邊
    const bg = ctx.createRadialGradient(size * 0.40, size * 0.34, 14, size * 0.5, size * 0.5, size * 0.74)
    bg.addColorStop(0, value === 6 ? '#a6202a' : '#8d1822')
    bg.addColorStop(0.58, '#540b13')
    bg.addColorStop(1, '#220307')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)

    // 雙層暖金戰紋鑲邊 + 四角棱釘
    ctx.strokeStyle = 'rgba(246, 202, 118, 0.78)'
    ctx.lineWidth = 4.2
    ctx.strokeRect(14, 14, size - 28, size - 28)
    ctx.strokeStyle = 'rgba(255, 224, 152, 0.34)'
    ctx.lineWidth = 1.6
    ctx.strokeRect(23, 23, size - 46, size - 46)

    // 中央鋒銳菱形劍芒暗紋
    ctx.save()
    ctx.translate(size / 2, size / 2)
    ctx.strokeStyle = 'rgba(248, 206, 126, 0.32)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(0, -56); ctx.lineTo(14, 0); ctx.lineTo(0, 56); ctx.lineTo(-14, 0)
    ctx.closePath()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-56, 0); ctx.lineTo(0, -14); ctx.lineTo(56, 0); ctx.lineTo(0, 14)
    ctx.closePath()
    ctx.stroke()
    ctx.restore()

    // 四角微縮金釘
    ctx.fillStyle = 'rgba(250, 214, 134, 0.78)'
    for (const [cx, cy] of [[24, 24], [size - 24, 24], [24, size - 24], [size - 24, size - 24]] as const) {
      ctx.beginPath()
      ctx.arc(cx, cy, 3.6, 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    // 月白聖玉・雙色秘銀鎏金鑲邊（附加屬性專用）：純淨珍珠瓷白底 + 秘銀青藍外框 + 香檳金內細線
    const bg = ctx.createRadialGradient(size * 0.40, size * 0.34, 16, size * 0.5, size * 0.5, size * 0.76)
    bg.addColorStop(0, '#ffffff')
    bg.addColorStop(0.58, '#f1f5fa')
    bg.addColorStop(1, '#d3ddeb')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)

    // 珍珠菱形高光折面
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)'
    ctx.beginPath()
    ctx.moveTo(size * 0.5, 18)
    ctx.lineTo(size - 18, size * 0.5)
    ctx.lineTo(size * 0.5, size - 18)
    ctx.lineTo(18, size * 0.5)
    ctx.closePath()
    ctx.fill()

    // 外層冷秘銀青藍框 + 內層香檳鎏金細線（高對比不發灰）
    ctx.strokeStyle = 'rgba(72, 96, 134, 0.82)'
    ctx.lineWidth = 5.0
    ctx.strokeRect(14, 14, size - 28, size - 28)
    ctx.strokeStyle = 'rgba(208, 166, 82, 0.88)'
    ctx.lineWidth = 2.4
    ctx.strokeRect(22, 22, size - 44, size - 44)

    ctx.strokeStyle = 'rgba(130, 152, 184, 0.36)'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(size * 0.5, 22); ctx.lineTo(size - 22, size * 0.5)
    ctx.lineTo(size * 0.5, size - 22); ctx.lineTo(22, size * 0.5)
    ctx.closePath()
    ctx.stroke()
  }

  // 繪製立體圓點（pip）
  const pipCoords: Record<number, [number, number][]> = {
    1: [[0.5, 0.5]],
    2: [[0.28, 0.28], [0.72, 0.72]],
    3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
    6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
  }
  const r = value === 1 ? 26 : 19
  for (const [nx, ny] of pipCoords[value] ?? []) {
    const px = nx * size
    const py = ny * size
    ctx.save()
    // 凹槽外暗影
    ctx.beginPath()
    ctx.arc(px, py + 2.5, r + 2.5, 0, Math.PI * 2)
    ctx.fillStyle = style === 'obsidian'
      ? 'rgba(0,0,0,0.75)'
      : style === 'crimson'
        ? 'rgba(26, 2, 5, 0.78)'
        : 'rgba(42, 62, 92, 0.28)'
    ctx.fill()

    // 立體金屬圓珠
    const g = ctx.createRadialGradient(px - r * 0.32, py - r * 0.32, r * 0.12, px, py, r)
    if (style === 'obsidian') {
      g.addColorStop(0, value === 6 ? '#fff6cf' : '#ffe8a8')
      g.addColorStop(0.55, value === 6 ? '#f0be52' : '#d5a144')
      g.addColorStop(1, '#7c5319')
    } else if (style === 'crimson') {
      g.addColorStop(0, value === 6 ? '#fff9dc' : '#ffefc0')
      g.addColorStop(0.52, value === 6 ? '#f8ca62' : '#e4b04e')
      g.addColorStop(1, '#8c5618')
    } else {
      // 白玉骰使用深秘銀靛藍鑲金珠點，純白底上極銳利高貴
      g.addColorStop(0, value === 6 ? '#fff3cc' : '#dceaff')
      g.addColorStop(0.45, value === 6 ? '#c88d26' : '#354f7a')
      g.addColorStop(1, value === 6 ? '#6c4308' : '#16243b')
    }
    ctx.beginPath()
    ctx.arc(px, py, r, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()

    ctx.strokeStyle = style === 'obsidian'
      ? 'rgba(255, 236, 174, 0.65)'
      : style === 'crimson'
        ? 'rgba(255, 240, 186, 0.78)'
        : 'rgba(204, 166, 92, 0.78)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 繪製多面骰（D8/D10/D12/D20）面貼圖：黑曜金（技能法術）／緋紅鎏金（武器攻擊）／月白聖玉（附加屬性） */
function makePolyFaceTexture(
  value: number,
  sides: number,
  style: AttackDieStyle,
  shape: 'tri' | 'pent' | 'kite',
): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const isMax = value === sides
  const isMin = value === 1

  if (style === 'obsidian') {
    const bg = ctx.createRadialGradient(size * 0.48, size * 0.46, 12, size * 0.5, size * 0.5, size * 0.65)
    if (isMax) {
      bg.addColorStop(0, '#3a2b14')
      bg.addColorStop(0.65, '#191209')
      bg.addColorStop(1, '#090705')
    } else if (isMin) {
      bg.addColorStop(0, '#311414')
      bg.addColorStop(0.65, '#170a0a')
      bg.addColorStop(1, '#090505')
    } else {
      bg.addColorStop(0, '#261f1b')
      bg.addColorStop(0.65, '#110e0c')
      bg.addColorStop(1, '#070504')
    }
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)
  } else if (style === 'crimson') {
    const bg = ctx.createRadialGradient(size * 0.44, size * 0.42, 12, size * 0.5, size * 0.5, size * 0.68)
    if (isMax) {
      bg.addColorStop(0, '#ae2626')
      bg.addColorStop(0.62, '#620f15')
      bg.addColorStop(1, '#260408')
    } else if (isMin) {
      bg.addColorStop(0, '#5a1017')
      bg.addColorStop(0.65, '#30070c')
      bg.addColorStop(1, '#160205')
    } else {
      bg.addColorStop(0, '#8d1923')
      bg.addColorStop(0.62, '#530b13')
      bg.addColorStop(1, '#220307')
    }
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)
  } else {
    // 聖白珍珠玉底（純淨冷白帶微光）
    const bg = ctx.createRadialGradient(size * 0.44, size * 0.38, 14, size * 0.5, size * 0.5, size * 0.74)
    bg.addColorStop(0, '#ffffff')
    bg.addColorStop(0.62, isMax ? '#f7f3e8' : '#f0f4fa')
    bg.addColorStop(1, isMax ? '#dce0ea' : '#cfdbe9')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)
  }

  // 內飾幾何框（白色骰畫雙層冷秘銀＋香檳金邊；緋紅與黑曜畫鎏金邊）
  const traceShape = (scale = 1) => {
    const cx = size * 0.5
    const cy = size * 0.5
    const sx = (x: number) => cx + (x - cx) * scale
    const sy = (y: number) => cy + (y - cy) * scale
    if (shape === 'tri') {
      ctx.beginPath()
      ctx.moveTo(sx(size * 0.5), sy(size * 0.16))
      ctx.lineTo(sx(size * 0.84), sy(size * 0.82))
      ctx.lineTo(sx(size * 0.16), sy(size * 0.82))
      ctx.closePath()
    } else if (shape === 'pent') {
      ctx.beginPath()
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5
        const px = cx + Math.cos(a) * size * 0.37 * scale
        const py = cy + Math.sin(a) * size * 0.37 * scale
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
    } else {
      ctx.beginPath()
      ctx.moveTo(sx(size * 0.5), sy(size * 0.14))
      ctx.lineTo(sx(size * 0.82), sy(size * 0.48))
      ctx.lineTo(sx(size * 0.5), sy(size * 0.86))
      ctx.lineTo(sx(size * 0.18), sy(size * 0.48))
      ctx.closePath()
    }
  }

  ctx.save()
  ctx.strokeStyle = style === 'obsidian'
    ? (isMax ? 'rgba(255, 218, 118, 0.72)' : 'rgba(212, 170, 92, 0.42)')
    : style === 'crimson'
      ? (isMax ? 'rgba(255, 228, 140, 0.88)' : 'rgba(248, 206, 122, 0.68)')
      : 'rgba(84, 108, 146, 0.72)'
  ctx.lineWidth = shape === 'tri' ? 3.2 : 3.8
  traceShape(1)
  ctx.stroke()

  if (style === 'ivory') {
    ctx.strokeStyle = isMax ? 'rgba(222, 172, 68, 0.92)' : 'rgba(206, 168, 92, 0.78)'
    ctx.lineWidth = 1.8
    traceShape(0.87)
    ctx.stroke()
  } else if (style === 'crimson') {
    ctx.strokeStyle = 'rgba(255, 228, 158, 0.32)'
    ctx.lineWidth = 1.5
    traceShape(0.87)
    ctx.stroke()
  }
  ctx.restore()

  // 數字刻字
  const cy = shape === 'tri' ? size * 0.60 : size * 0.52
  const fontSize = sides >= 20 ? 78 : shape === 'tri' ? 84 : 88
  ctx.save()
  ctx.font = `900 ${fontSize}px "Noto Serif TC", "Georgia", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const label = String(value)
  ctx.lineWidth = 7
  ctx.strokeStyle = style === 'obsidian'
    ? 'rgba(0, 0, 0, 0.85)'
    : style === 'crimson'
      ? 'rgba(20, 2, 5, 0.92)'
      : 'rgba(255, 255, 255, 0.94)'
  ctx.strokeText(label, size * 0.5, cy)

  if (style === 'obsidian') {
    ctx.fillStyle = isMax ? '#ffe68e' : isMin ? '#f08278' : '#f2ca74'
  } else if (style === 'crimson') {
    ctx.fillStyle = isMax ? '#fff4c8' : isMin ? '#f49a8e' : '#ffe39e'
  } else {
    ctx.fillStyle = isMax ? '#a8680a' : isMin ? '#ad2424' : '#1b2942'
  }
  ctx.fillText(label, size * 0.5, cy)

  // 6 與 9 底部加橫槓區分
  if (value === 6 || value === 9) {
    ctx.fillRect(size * 0.41, cy + fontSize * 0.42, size * 0.18, 5)
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

function dedupeVertices(posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Vector3[] {
  const verts: THREE.Vector3[] = []
  const v = new THREE.Vector3()
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i)
    if (!verts.some((e) => e.distanceToSquared(v) < 1e-4)) {
      verts.push(v.clone())
    }
  }
  return verts
}

function makeDieMaterial(map: THREE.CanvasTexture, style: AttackDieStyle): THREE.MeshPhysicalMaterial {
  if (style === 'obsidian') {
    return new THREE.MeshPhysicalMaterial({
      map,
      roughness: 0.16,
      metalness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      reflectivity: 0.92,
      transparent: true,
      opacity: 1,
    })
  }
  if (style === 'crimson') {
    return new THREE.MeshPhysicalMaterial({
      map,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.96,
      transparent: true,
      opacity: 1,
    })
  }
  return new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 0.98,
    transparent: true,
    opacity: 0.97,
  })
}

function buildD6Template(radius: number, style: AttackDieStyle): DieTemplate {
  const side = radius * 1.48
  const geo = new THREE.BoxGeometry(side, side, side)
  // BoxGeometry 6 組面順序：+X, -X, +Y, -Y, +Z, -Z（對立面之和為 7）
  const faceDefs: { normal: THREE.Vector3; value: number }[] = [
    { normal: new THREE.Vector3(1, 0, 0), value: 3 },
    { normal: new THREE.Vector3(-1, 0, 0), value: 4 },
    { normal: new THREE.Vector3(0, 1, 0), value: 6 },
    { normal: new THREE.Vector3(0, -1, 0), value: 1 },
    { normal: new THREE.Vector3(0, 0, 1), value: 5 },
    { normal: new THREE.Vector3(0, 0, -1), value: 2 },
  ]
  const materials = faceDefs.map((f) => makeDieMaterial(makeD6FaceTexture(f.value, style), style))
  const h = side / 2
  const localVertices: THREE.Vector3[] = []
  for (const sx of [-h, h]) {
    for (const sy of [-h, h]) {
      for (const sz of [-h, h]) localVertices.push(new THREE.Vector3(sx, sy, sz))
    }
  }
  return {
    geometry: geo,
    edgeGeometry: new THREE.EdgesGeometry(geo, 12),
    materials,
    faces: faceDefs,
    localVertices,
    radius: Math.sqrt(3) * h,
    readBottomFace: false,
  }
}

/** 繪製標準跑團 D4 三角面貼圖：在三角形三個頂角分別標註對應頂點的點數，停穩時朝天頂角三面一致一眼可讀 */
function makeD4FaceTexture(
  cornerValues: [number, number, number],
  style: AttackDieStyle,
): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  if (style === 'obsidian') {
    const bg = ctx.createRadialGradient(size * 0.5, size * 0.5, 10, size * 0.5, size * 0.5, size * 0.65)
    bg.addColorStop(0, '#261f1b')
    bg.addColorStop(0.65, '#110e0c')
    bg.addColorStop(1, '#070504')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)
  } else if (style === 'crimson') {
    const bg = ctx.createRadialGradient(size * 0.46, size * 0.44, 10, size * 0.5, size * 0.5, size * 0.68)
    bg.addColorStop(0, '#8d1923')
    bg.addColorStop(0.62, '#530b13')
    bg.addColorStop(1, '#220307')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)
  } else {
    const bg = ctx.createRadialGradient(size * 0.45, size * 0.40, 12, size * 0.5, size * 0.5, size * 0.74)
    bg.addColorStop(0, '#ffffff')
    bg.addColorStop(0.62, '#f0f4fa')
    bg.addColorStop(1, '#cfdbe9')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)
  }

  // 三角內框
  ctx.strokeStyle = style === 'obsidian'
    ? 'rgba(218, 174, 92, 0.52)'
    : style === 'crimson'
      ? 'rgba(248, 206, 122, 0.74)'
      : 'rgba(84, 108, 146, 0.74)'
  ctx.lineWidth = 3.6
  ctx.beginPath()
  ctx.moveTo(size * 0.5, size * 0.12)
  ctx.lineTo(size * 0.86, size * 0.82)
  ctx.lineTo(size * 0.14, size * 0.82)
  ctx.closePath()
  ctx.stroke()

  if (style === 'ivory') {
    ctx.strokeStyle = 'rgba(206, 168, 92, 0.78)'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(size * 0.5, size * 0.19)
    ctx.lineTo(size * 0.80, size * 0.78)
    ctx.lineTo(size * 0.20, size * 0.78)
    ctx.closePath()
    ctx.stroke()
  }

  // 三個頂角（對齊 buildD4Template 的 UV：頂點 0 在上方 (0.5, 0.12)，頂點 1/2 在左右底角）
  const slots: [number, number, number][] = [
    [size * 0.5, size * 0.30, 0],
    [size * 0.28, size * 0.72, (-2 * Math.PI) / 3],
    [size * 0.72, size * 0.72, (2 * Math.PI) / 3],
  ]
  ctx.font = '900 50px "Noto Serif TC", "Georgia", serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  slots.forEach(([sx, sy, rot], idx) => {
    const label = String(cornerValues[idx]!)
    ctx.save()
    ctx.translate(sx, sy)
    ctx.rotate(rot)
    ctx.lineWidth = 5
    ctx.strokeStyle = style === 'obsidian'
      ? 'rgba(0,0,0,0.85)'
      : style === 'crimson'
        ? 'rgba(20, 2, 5, 0.90)'
        : 'rgba(255, 255, 255, 0.94)'
    ctx.strokeText(label, 0, 0)
    ctx.fillStyle = style === 'obsidian'
      ? '#f5cf7a'
      : style === 'crimson'
        ? '#ffe5a2'
        : '#1b2942'
    ctx.fillText(label, 0, 0)
    ctx.restore()
  })

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 專屬正四面體 D4 建構：4 個頂點編號 1..4，每個面三角各印對應頂點值，貼地底面對應唯一朝天頂點值！ */
function buildD4Template(radius: number, style: AttackDieStyle): DieTemplate {
  const raw = new THREE.TetrahedronGeometry(radius * 1.18, 0)
  const geo = raw.index ? raw.toNonIndexed() : raw
  const pos = geo.getAttribute('position')
  const verts = dedupeVertices(pos) // 精確 4 個頂點
  const vertIndexOf = (p: THREE.Vector3) =>
    verts.findIndex((v) => v.distanceToSquared(p) < 1e-4)

  const uvs = new Float32Array(pos.count * 2)
  const faces: FaceDef[] = []
  const materials: THREE.Material[] = []
  geo.clearGroups()

  const v0 = new THREE.Vector3()
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const n = new THREE.Vector3()
  const center = new THREE.Vector3()
  const triUv: [number, number][] = [
    [0.5, 0.88],  // Canvas 上方 y=0.12
    [0.14, 0.18], // Canvas 左下 y=0.82
    [0.86, 0.18], // Canvas 右下 y=0.82
  ]

  for (let i = 0; i < 4; i++) {
    const i0 = i * 3
    v0.fromBufferAttribute(pos, i0)
    v1.fromBufferAttribute(pos, i0 + 1)
    v2.fromBufferAttribute(pos, i0 + 2)
    n.crossVectors(v1.clone().sub(v0), v2.clone().sub(v0)).normalize()
    center.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3)
    if (n.dot(center) < 0) n.negate()

    const idxs = [vertIndexOf(v0), vertIndexOf(v1), vertIndexOf(v2)]
    // 該面的對面唯一頂點（當此面貼地朝下時，正朝天的就是這個頂點！）
    const oppIdx = [0, 1, 2, 3].find((vi) => !idxs.includes(vi)) ?? 0
    const oppVal = oppIdx + 1
    const cornerVals: [number, number, number] = [idxs[0]! + 1, idxs[1]! + 1, idxs[2]! + 1]

    for (let k = 0; k < 3; k++) {
      uvs[(i0 + k) * 2] = triUv[k]![0]
      uvs[(i0 + k) * 2 + 1] = triUv[k]![1]
    }
    faces.push({ normal: n.clone(), value: oppVal })
    geo.addGroup(i0, 3, i)
    materials.push(makeDieMaterial(makeD4FaceTexture(cornerVals, style), style))
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  const actualRadius = Math.max(...verts.map((p) => p.length()))
  return {
    geometry: geo,
    edgeGeometry: new THREE.EdgesGeometry(geo, 12),
    materials,
    faces,
    localVertices: verts,
    radius: actualRadius,
    readBottomFace: true,
  }
}

/** 通用三角形正多面體（D8 / D20）建構：每個三角面獨立貼上正立 UV 紋理與面法線 */
function buildTriPolyTemplate(sides: 8 | 20, radius: number, style: AttackDieStyle): DieTemplate {
  const baseGeo =
    sides === 8
      ? new THREE.OctahedronGeometry(radius * 1.06, 0)
      : new THREE.IcosahedronGeometry(radius, 0)
  const geo = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo
  const pos = geo.getAttribute('position')
  const faceCount = pos.count / 3
  const uvs = new Float32Array(pos.count * 2)
  const faces: FaceDef[] = []
  const materials: THREE.Material[] = []

  // 建立盡可能滿足對立面平衡的編號序列
  const values = Array.from({ length: faceCount }, (_, i) => i + 1)

  geo.clearGroups()
  const v0 = new THREE.Vector3()
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const n = new THREE.Vector3()
  const center = new THREE.Vector3()
  const uAxis = new THREE.Vector3()
  const vAxis = new THREE.Vector3()

  for (let i = 0; i < faceCount; i++) {
    const i0 = i * 3
    v0.fromBufferAttribute(pos, i0)
    v1.fromBufferAttribute(pos, i0 + 1)
    v2.fromBufferAttribute(pos, i0 + 2)
    e1.subVectors(v1, v0)
    e2.subVectors(v2, v0)
    n.crossVectors(e1, e2).normalize()
    center.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3)
    if (n.dot(center) < 0) n.negate()

    // 讓每個等邊三角形面的頂點 v0 朝向 UV 上方 (0.5, 0.88)，底邊 v1-v2 水平對應 (0.14..0.86, 0.16)
    vAxis.subVectors(v0, center).normalize()
    uAxis.crossVectors(vAxis, n).normalize()
    // 依據每個頂點在局部二維坐標的投影對應到等邊三角形 UV
    const localPts = [v0, v1, v2].map((p) => {
      const rel = p.clone().sub(center)
      return [rel.dot(uAxis), rel.dot(vAxis)] as const
    })
    const maxR = Math.max(1e-4, ...localPts.map(([ux, vy]) => Math.hypot(ux, vy)))
    for (let k = 0; k < 3; k++) {
      const [ux, vy] = localPts[k]!
      uvs[(i0 + k) * 2] = 0.5 + (ux / maxR) * 0.44
      uvs[(i0 + k) * 2 + 1] = 0.48 + (vy / maxR) * 0.44
    }

    const val = values[i]!
    faces.push({ normal: n.clone(), value: val })
    geo.addGroup(i0, 3, i)
    materials.push(makeDieMaterial(makePolyFaceTexture(val, sides, style, 'tri'), style))
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  const localVertices = dedupeVertices(pos)
  const actualRadius = Math.max(...localVertices.map((p) => p.length()))
  return {
    geometry: geo,
    edgeGeometry: new THREE.EdgesGeometry(geo, 12),
    materials,
    faces,
    localVertices,
    radius: actualRadius,
    readBottomFace: false,
  }
}

/** 正十二面體（D12）：將 36 個三角形按共面法線聚合成 12 個五邊形面組 */
function buildD12Template(radius: number, style: AttackDieStyle): DieTemplate {
  const raw = new THREE.DodecahedronGeometry(radius * 1.02, 0)
  const geo = raw.index ? raw.toNonIndexed() : raw
  const pos = geo.getAttribute('position')
  const triCount = pos.count / 3

  interface PentGroup {
    normal: THREE.Vector3
    tris: number[]
  }
  const groups: PentGroup[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    a.fromBufferAttribute(pos, t * 3)
    b.fromBufferAttribute(pos, t * 3 + 1)
    c.fromBufferAttribute(pos, t * 3 + 2)
    n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize()
    const cent = a.clone().add(b).add(c).multiplyScalar(1 / 3)
    if (n.dot(cent) < 0) n.negate()
    const match = groups.find((g) => g.normal.dot(n) > 0.995)
    if (match) match.tris.push(t)
    else groups.push({ normal: n.clone(), tris: [t] })
  }

  // 重新排列緩衝區使每個五邊形面組的三角形連續，才能 addGroup 綁獨立材質
  const newPositions = new Float32Array(pos.count * 3)
  const newUvs = new Float32Array(pos.count * 2)
  const faces: FaceDef[] = []
  const materials: THREE.Material[] = []
  const outGeo = new THREE.BufferGeometry()

  let writeVert = 0
  groups.forEach((g, gi) => {
    const startVert = writeVert
    const center = new THREE.Vector3()
    const pts: THREE.Vector3[] = []
    for (const t of g.tris) {
      for (let k = 0; k < 3; k++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, t * 3 + k)
        pts.push(p)
        center.add(p)
      }
    }
    center.multiplyScalar(1 / Math.max(1, pts.length))
    const refUp = Math.abs(g.normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
    const uAxis = new THREE.Vector3().crossVectors(refUp, g.normal).normalize()
    const vAxis = new THREE.Vector3().crossVectors(g.normal, uAxis).normalize()
    const maxR = Math.max(1e-4, ...pts.map((p) => p.distanceTo(center)))

    for (const p of pts) {
      newPositions[writeVert * 3] = p.x
      newPositions[writeVert * 3 + 1] = p.y
      newPositions[writeVert * 3 + 2] = p.z
      const rel = p.clone().sub(center)
      newUvs[writeVert * 2] = 0.5 + (rel.dot(uAxis) / maxR) * 0.44
      newUvs[writeVert * 2 + 1] = 0.5 + (rel.dot(vAxis) / maxR) * 0.44
      writeVert++
    }
    const val = gi + 1
    faces.push({ normal: g.normal.clone(), value: val })
    outGeo.addGroup(startVert, pts.length, gi)
    materials.push(makeDieMaterial(makePolyFaceTexture(val, 12, style, 'pent'), style))
  })

  outGeo.setAttribute('position', new THREE.BufferAttribute(newPositions, 3))
  outGeo.setAttribute('uv', new THREE.BufferAttribute(newUvs, 2))
  outGeo.computeVertexNormals()
  const localVertices = dedupeVertices(outGeo.getAttribute('position'))
  const actualRadius = Math.max(...localVertices.map((p) => p.length()))
  return {
    geometry: outGeo,
    edgeGeometry: new THREE.EdgesGeometry(outGeo, 14),
    materials,
    faces,
    localVertices,
    radius: actualRadius,
    readBottomFace: false,
  }
}

/** 十面偏方面體（D10 Pentagonal Trapezohedron）：12 頂點 + 10 個風箏面 */
function buildD10Template(radius: number, style: AttackDieStyle): DieTemplate {
  const r = radius * 1.06
  const poleY = r * 1.04
  const ringY = r * 0.135
  const ringR = r * 0.96

  const topPole = new THREE.Vector3(0, poleY, 0)
  const botPole = new THREE.Vector3(0, -poleY, 0)
  const upper: THREE.Vector3[] = []
  const lower: THREE.Vector3[] = []
  for (let i = 0; i < 5; i++) {
    const aTop = (i * Math.PI * 2) / 5
    const aBot = aTop + Math.PI / 5
    upper.push(new THREE.Vector3(Math.cos(aTop) * ringR, ringY, Math.sin(aTop) * ringR))
    lower.push(new THREE.Vector3(Math.cos(aBot) * ringR, -ringY, Math.sin(aBot) * ringR))
  }

  // 10 個風箏面：上環 5 面（奇數 1,3,5,7,9），下環 5 面（偶數 2,4,6,8,10）
  const kites: { pts: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]; value: number }[] = []
  for (let i = 0; i < 5; i++) {
    const next = (i + 1) % 5
    // 上半風箏面：topPole -> upper[next] -> lower[i] -> upper[i]
    kites.push({ pts: [topPole, upper[next]!, lower[i]!, upper[i]!], value: i * 2 + 1 })
    // 下半風箏面：botPole -> lower[i] -> upper[next] -> lower[next]
    kites.push({ pts: [botPole, lower[i]!, upper[next]!, lower[next]!], value: i * 2 + 2 })
  }

  const positions: number[] = []
  const uvs: number[] = []
  const faces: FaceDef[] = []
  const materials: THREE.Material[] = []
  const geo = new THREE.BufferGeometry()

  // 標準風箏 UV：頂點(0.5, 0.92), 右(0.86, 0.48), 底(0.5, 0.08), 左(0.14, 0.48)
  const kiteUv: [number, number][] = [
    [0.5, 0.92],
    [0.86, 0.48],
    [0.5, 0.08],
    [0.14, 0.48],
  ]

  kites.forEach((k, idx) => {
    const [p0, p1, p2, p3] = k.pts
    const cent = p0.clone().add(p1).add(p2).add(p3).multiplyScalar(0.25)
    const e1 = p1.clone().sub(p0)
    const e2 = p2.clone().sub(p0)
    const n = new THREE.Vector3().crossVectors(e1, e2).normalize()
    // 確保繞序朝外
    const flip = n.dot(cent) < 0
    if (flip) n.negate()
    const startVert = positions.length / 3
    const tris: [number, number, number][] = flip
      ? [[0, 2, 1], [0, 3, 2]]
      : [[0, 1, 2], [0, 2, 3]]
    for (const [ia, ib, ic] of tris) {
      for (const vi of [ia, ib, ic]) {
        const p = k.pts[vi]!
        positions.push(p.x, p.y, p.z)
        uvs.push(kiteUv[vi]![0], kiteUv[vi]![1])
      }
    }
    faces.push({ normal: n, value: k.value })
    geo.addGroup(startVert, 6, idx)
    materials.push(makeDieMaterial(makePolyFaceTexture(k.value, 10, style, 'kite'), style))
  })

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  const localVertices = [topPole, botPole, ...upper, ...lower]
  const actualRadius = Math.max(...localVertices.map((p) => p.length()))
  return {
    geometry: geo,
    edgeGeometry: new THREE.EdgesGeometry(geo, 12),
    materials,
    faces,
    localVertices,
    radius: actualRadius,
    readBottomFace: false,
  }
}

/**
 * 掛載於 3D 酒館桌面的實體攻擊骰物理引擎。
 * 獨立透明 WebGL 覆層與主場景共享完全一致的 3D 相機矩陣，
 * 讓多顆實體多面骰（D4/D6/D8/D10/D12/D20）真實從天而降、在戰棋桌面上彈跳碰撞滾停，
 * 停穩後直接讀取每顆骰子朝上法線對應的真實點數，再交給戰鬥引擎現場算傷！
 */
export class TabletopAttackDice3D {
  readonly domElement: HTMLCanvasElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly diceGroup: THREE.Group
  private readonly envTex: THREE.Texture
  private readonly shadowTex: THREE.CanvasTexture
  private readonly templateCache = new Map<string, DieTemplate>()
  private readonly edgeMatObsidian: THREE.LineBasicMaterial
  private readonly edgeMatCrimson: THREE.LineBasicMaterial
  private readonly edgeMatIvory: THREE.LineBasicMaterial

  private activeDice: ActiveDie[] = []
  private phase: 'idle' | 'rolling' | 'settled' | 'fading' = 'idle'
  private meta: AttackDiceRollMeta | null = null
  private surfaceY = 0.72
  private bounds = { minX: -2.8, maxX: 1.8, minZ: -1.4, maxZ: 1.9 }
  private elapsed = 0
  private settledAt = 0
  private fadeStart = 0
  private opacity = 1
  private resolvePending: ((outcome: AttackDiceRollOutcome) => void) | null = null
  private resolvedOutcome = false
  private currentValues: number[] = []
  private currentSides: number[] = []
  private currentStyles: AttackDieStyle[] = []
  private damageSummary: AttackDiceDamageSummary | null = null
  private lastGlobalHitSfxAt = -1
  private lastGlobalClackSfxAt = -1

  // 複用臨時向量以零 GC 運行 240Hz 物理子步
  private readonly tmpV1 = new THREE.Vector3()
  private readonly tmpV2 = new THREE.Vector3()
  private readonly tmpV3 = new THREE.Vector3()
  private readonly tmpV4 = new THREE.Vector3()
  private readonly tmpQ = new THREE.Quaternion()
  private readonly upAxis = new THREE.Vector3(0, 1, 0)

  constructor(width: number, height: number) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(Math.max(1, width), Math.max(1, height))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.18
    this.renderer.setClearColor(0x000000, 0)

    this.domElement = this.renderer.domElement
    Object.assign(this.domElement.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '4',
    })

    this.scene = new THREE.Scene()
    this.envTex = createTavernEnvTexture(this.renderer)
    this.scene.environment = this.envTex
    this.shadowTex = createSoftShadowTexture()

    // 與酒館主場景一致的暖金主光 + 清冷月光補光
    const hemi = new THREE.HemisphereLight(0xffe7bc, 0x3b2514, 1.05)
    this.scene.add(hemi)
    const key = new THREE.DirectionalLight(0xffe2ad, 2.2)
    key.position.set(-4.2, 13.5, 5.8)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0x9ec0ff, 0.85)
    rim.position.set(10, 8, -8)
    this.scene.add(rim)
    const fill = new THREE.PointLight(0xffb454, 1.4, 24)
    fill.position.set(2.5, 4.2, 3.8)
    this.scene.add(fill)

    this.diceGroup = new THREE.Group()
    this.scene.add(this.diceGroup)

    this.edgeMatObsidian = new THREE.LineBasicMaterial({ color: 0xdfb159, transparent: true, opacity: 0.76 })
    this.edgeMatCrimson = new THREE.LineBasicMaterial({ color: 0xf2be68, transparent: true, opacity: 0.84 })
    this.edgeMatIvory = new THREE.LineBasicMaterial({ color: 0x5d769b, transparent: true, opacity: 0.82 })
  }

  get isActive(): boolean {
    return this.phase !== 'idle'
  }

  resize(width: number, height: number) {
    this.renderer.setSize(Math.max(1, width), Math.max(1, height))
  }

  private getTemplate(sidesRaw: number, style: AttackDieStyle, scaleRadius: number): DieTemplate {
    const sides = normalizeSides(sidesRaw)
    const key = `${sides}:${style}:${scaleRadius.toFixed(2)}`
    const cached = this.templateCache.get(key)
    if (cached) return cached
    let tpl: DieTemplate
    if (sides === 4) tpl = buildD4Template(scaleRadius, style)
    else if (sides === 6) tpl = buildD6Template(scaleRadius, style)
    else if (sides === 12) tpl = buildD12Template(scaleRadius, style)
    else if (sides === 10) tpl = buildD10Template(scaleRadius, style)
    else tpl = buildTriPolyTemplate(sides, scaleRadius, style)
    this.templateCache.set(key, tpl)
    return tpl
  }

  private clearActiveMeshes() {
    for (const d of this.activeDice) {
      this.diceGroup.remove(d.mesh)
      this.diceGroup.remove(d.shadow)
      const mats = Array.isArray(d.mesh.material) ? d.mesh.material : [d.mesh.material]
      for (const m of mats) m.dispose()
      ;(d.edges.material as THREE.Material).dispose()
      d.shadow.geometry.dispose()
      ;(d.shadow.material as THREE.Material).dispose()
    }
    this.activeDice = []
  }

  /** 若前一次仍在跑，先立即結算並清理 */
  private rollWatchdog: ReturnType<typeof setTimeout> | null = null

  private clearRollWatchdog() {
    if (this.rollWatchdog) {
      clearTimeout(this.rollWatchdog)
      this.rollWatchdog = null
    }
  }

  cancel() {
    this.clearRollWatchdog()
    if (this.resolvePending) {
      const cb = this.resolvePending
      this.resolvePending = null
      const vals = this.activeDice.map((d) => this.readDieFace(d))
      cb({ values: vals, total: vals.reduce((a, b) => a + b, 0) })
    }
    this.clearActiveMeshes()
    this.phase = 'idle'
    this.meta = null
    this.currentValues = []
    this.currentSides = []
    this.currentStyles = []
    this.damageSummary = null
    this.renderer.clear()
  }

  /**
   * 拋落整組攻擊骰至 3D 桌面上，真實物理滾停後讀出每顆朝上的點數並 resolve。
   */
  roll(
    specs: readonly AttackDieSpec[],
    meta: AttackDiceRollMeta,
    surfaceY: number,
  ): Promise<AttackDiceRollOutcome> {
    if (this.resolvePending) {
      const prev = this.resolvePending
      this.resolvePending = null
      const fallback = this.activeDice.map((d) => this.readDieFace(d))
      prev({ values: fallback, total: fallback.reduce((a, b) => a + b, 0) })
    }
    this.clearActiveMeshes()

    if (!specs.length) {
      this.phase = 'idle'
      return Promise.resolve({ values: [], total: 0 })
    }

    this.surfaceY = surfaceY
    this.meta = meta
    this.elapsed = 0
    this.settledAt = 0
    this.fadeStart = 0
    this.opacity = 1
    this.resolvedOutcome = false
    this.currentValues = []
    this.currentSides = specs.map((s) => normalizeSides(s.sides))
    this.currentStyles = specs.map((s) => s.style)
    this.damageSummary = null
    this.lastGlobalHitSfxAt = -1
    this.lastGlobalClackSfxAt = -1
    this.phase = 'rolling'
    playAttackDiceThrow(specs.length)

    const count = specs.length
    // 依據骰子數量微調尺寸與桌面滾動範圍，確保 1 顆夠大氣、12+ 顆全掉下來也顆顆清晰散開不疊死
    const dieRadius = count <= 2 ? 0.50 : count <= 4 ? 0.45 : count <= 8 ? 0.39 : 0.34
    if (count <= 2) {
      this.bounds = { minX: -2.2, maxX: 1.0, minZ: -0.9, maxZ: 1.75 }
    } else if (count <= 6) {
      this.bounds = { minX: -3.0, maxX: 1.7, minZ: -1.4, maxZ: 1.95 }
    } else {
      this.bounds = { minX: -3.9, maxX: 2.5, minZ: -1.85, maxZ: 2.15 }
    }

    // 在空中排開一個不重疊的初始投擲陣列，再給隨機斜拋與旋轉角速度
    const cols = Math.ceil(Math.sqrt(count * 1.35))
    const rows = Math.ceil(count / cols)
    const spacing = dieRadius * 2.55
    const centerX = (this.bounds.minX + this.bounds.maxX) * 0.5 - 0.55
    const centerZ = (this.bounds.minZ + this.bounds.maxZ) * 0.5 - 0.45

    specs.forEach((spec, idx) => {
      const tpl = this.getTemplate(spec.sides, spec.style, dieRadius)
      // 獨立克隆材質陣列以支援最終淡出透明度控制而不污染快取
      const mats = tpl.materials.map((m) => m.clone())
      const mesh = new THREE.Mesh(tpl.geometry, mats)
      const baseEdge = spec.style === 'obsidian'
        ? this.edgeMatObsidian
        : spec.style === 'crimson'
          ? this.edgeMatCrimson
          : this.edgeMatIvory
      const edgeMat = baseEdge.clone()
      const edges = new THREE.LineSegments(tpl.edgeGeometry, edgeMat)
      mesh.add(edges)
      // 所有基礎傷害骰子第一幀全部同時出現在空中齊投落桌！
      mesh.visible = true
      this.diceGroup.add(mesh)

      const shadowGeo = new THREE.PlaneGeometry(tpl.radius * 2.5, tpl.radius * 2.5)
      const shadowMat = new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      })
      const shadow = new THREE.Mesh(shadowGeo, shadowMat)
      shadow.rotation.x = -Math.PI / 2
      shadow.position.y = surfaceY + 0.006
      shadow.visible = true
      this.diceGroup.add(shadow)

      const col = idx % cols
      const row = Math.floor(idx / cols)
      const ox = (col - (cols - 1) * 0.5) * spacing + (Math.random() - 0.5) * dieRadius * 0.55
      const oz = (row - (rows - 1) * 0.5) * spacing + (Math.random() - 0.5) * dieRadius * 0.55
      const startY = surfaceY + 2.35 + (idx % 3) * 0.18 + Math.random() * 0.22

      // 隨機初始四元數（確保真正不可預測的物理起手）
      const quat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2),
      )

      const pos = new THREE.Vector3(
        THREE.MathUtils.clamp(centerX + ox, this.bounds.minX + tpl.radius, this.bounds.maxX - tpl.radius),
        startY,
        THREE.MathUtils.clamp(centerZ + oz, this.bounds.minZ + tpl.radius, this.bounds.maxZ - tpl.radius),
      )
      if(meta.storyThrow){
        const {halfWidth:w,halfHeight:h}=meta.storyThrow
        this.bounds={minX:-w+.15,maxX:w-.15,minZ:-h+.2,maxZ:h+2.5}
        pos.set(w*(.36+.28*Math.random()),surfaceY+1.55,h+1.65)
      }
      mesh.position.copy(pos)
      mesh.quaternion.copy(quat)
      shadow.position.set(pos.x, surfaceY + 0.006, pos.z)

      // 整把同時從左上往右下齊擲，帶自然散射與高速翻滾角速度
      const vel = new THREE.Vector3(
        1.45 + (Math.random() - 0.5) * 2.3,
        -2.7 - Math.random() * 1.4,
        1.15 + (Math.random() - 0.5) * 2.0,
      )
      if(meta.storyThrow){
        const h=meta.storyThrow.halfHeight
        vel.set(-pos.x*1.95,2.7+Math.random(),-(h+1.65)*1.96)
      }
      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 19,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 19,
      )
      if (angVel.length() < 8) angVel.normalize().multiplyScalar(11)

      this.activeDice.push({
        spec,
        mesh,
        edges,
        shadow,
        faces: tpl.faces,
        localVertices: tpl.localVertices,
        radius: tpl.radius,
        readBottomFace: tpl.readBottomFace,
        pos,
        vel,
        quat,
        angVel,
        spawnDelay: 0,
        spawned: true,
        stillTime: 0,
        settled: false,
        rolledValue: 1,
        lastHitSfxAt: -1,
        lastRollTickAt: -1,
      })
    })

    this.clearRollWatchdog()
    return new Promise<AttackDiceRollOutcome>((resolve) => {
      const settle = (outcome: AttackDiceRollOutcome) => {
        this.clearRollWatchdog()
        resolve(outcome)
      }
      this.resolvePending = settle
      const maxWaitMs = (meta.speed ?? 1) >= 2 ? 3600 : 5600
      this.rollWatchdog = setTimeout(() => {
        if (this.resolvePending !== settle) return
        const vals = this.activeDice.map((d) => this.readDieFace(d))
        this.resolvePending = null
        this.clearRollWatchdog()
        this.resolvedOutcome = true
        this.phase = 'idle'
        this.clearActiveMeshes()
        this.renderer.clear()
        settle({ values: vals, total: vals.reduce((a, b) => a + b, 0) })
      }, maxWaitMs)
    })
  }

  /** 依據目前真實 3D 朝向，讀取該顆骰子真正朝上的點數面（完全無作弊） */
  private readDieFace(d: ActiveDie): number {
    let bestScore = d.readBottomFace ? Infinity : -Infinity
    let bestVal = 1
    for (const f of d.faces) {
      this.tmpV1.copy(f.normal).applyQuaternion(d.quat)
      const dot = this.tmpV1.y
      if (d.readBottomFace ? dot < bestScore : dot > bestScore) {
        bestScore = dot
        bestVal = f.value
      }
    }
    return bestVal
  }

  /** 尋找最貼近桌面法線 (-Y) 的底面，計算平滑貼平力矩（只防止卡在稜角奇點，不扭轉結果） */
  private applyGentleRestTorque(d: ActiveDie, dt: number) {
    let minDot = Infinity
    let bestBottomNormal: THREE.Vector3 | null = null
    for (const f of d.faces) {
      this.tmpV1.copy(f.normal).applyQuaternion(d.quat)
      if (this.tmpV1.y < minDot) {
        minDot = this.tmpV1.y
        bestBottomNormal = f.normal
      }
    }
    if (!bestBottomNormal) return
    const worldBottom = this.tmpV1.copy(bestBottomNormal).applyQuaternion(d.quat)
    // 目標是讓 worldBottom 對齊 (0, -1, 0)
    this.tmpV2.set(0, -1, 0)
    const axis = this.tmpV3.crossVectors(worldBottom, this.tmpV2)
    const sinAngle = axis.length()
    if (sinAngle > 1e-4) {
      axis.divideScalar(sinAngle)
      // 柔和重力傾倒扭矩：越接近平放越溫順收尾
      const torqueStrength = 26 * Math.min(1, sinAngle * 2.2)
      d.angVel.addScaledVector(axis, torqueStrength * dt)
    }
  }

  private stepPhysics(dt: number) {
    const substeps = 4
    const h = dt / substeps
    const invMass = 1.0

    for (let s = 0; s < substeps; s++) {
      // 1. 單顆重力、積分與桌面／圍牆多面體碰撞
      for (const d of this.activeDice) {
        if (!d.spawned) continue
        if (d.settled) continue

        const invInertia = 1 / (0.36 * d.radius * d.radius)

        d.vel.y -= GRAVITY * h
        d.pos.addScaledVector(d.vel, h)

        // 四元數角速度積分
        const omegaLen = d.angVel.length()
        if (omegaLen > 1e-5) {
          this.tmpV1.copy(d.angVel).divideScalar(omegaLen)
          this.tmpQ.setFromAxisAngle(this.tmpV1, omegaLen * h)
          d.quat.premultiply(this.tmpQ).normalize()
        }

        // 多面體頂點 vs 桌面平面碰撞檢測
        let minY = Infinity
        let contactCount = 0
        const avgContact = this.tmpV2.set(0, 0, 0)
        for (const lv of d.localVertices) {
          this.tmpV1.copy(lv).applyQuaternion(d.quat).add(d.pos)
          if (this.tmpV1.y < minY) minY = this.tmpV1.y
          if (this.tmpV1.y <= this.surfaceY + 0.008) {
            avgContact.add(this.tmpV1)
            contactCount++
          }
        }

        if (minY < this.surfaceY && contactCount > 0) {
          avgContact.divideScalar(contactCount)
          const penetration = this.surfaceY - minY
          d.pos.y += penetration

          // r = 接觸點相對質心
          const r = this.tmpV1.copy(avgContact).sub(d.pos)
          // 接觸點速度 = v + ω × r
          const vContact = this.tmpV3.crossVectors(d.angVel, r).add(d.vel)
          const vn = vContact.y

          const pan = THREE.MathUtils.clamp(d.pos.x / 4.2, -0.55, 0.55)
          let playedHardHit = false
          if (vn < 0) {
            const impact = -vn
            // 真實物理驅動砸桌／彈跳音效（每顆冷卻 + 全局節流避免多顆疊加爆音）
            if (impact >= 0.72) {
              const dtDie = this.elapsed - d.lastHitSfxAt
              const dtGlobal = this.elapsed - this.lastGlobalHitSfxAt
              if (dtDie >= 0.042 && dtGlobal >= 0.014) {
                const intensity = THREE.MathUtils.clamp((impact - 0.45) / 8.2, 0.14, 1.0)
                playAttackDiceTableHit(intensity, d.spec.style, pan)
                d.lastHitSfxAt = this.elapsed
                d.lastRollTickAt = this.elapsed
                this.lastGlobalHitSfxAt = this.elapsed
                playedHardHit = true
              }
            }

            const e = Math.abs(vn) < 0.85 ? 0 : RESTITUTION
            const rCrossN = this.tmpV4.crossVectors(r, this.upAxis)
            const denom = invMass + rCrossN.lengthSq() * invInertia
            const jn = (-(1 + e) * vn) / denom

            // 法向反彈脈衝
            d.vel.y += jn * invMass
            d.angVel.addScaledVector(rCrossN, jn * invInertia)

            // 切向庫侖摩擦脈衝（帶動逼真的桌面翻滾）
            const vtX = vContact.x
            const vtZ = vContact.z
            const vtLen = Math.hypot(vtX, vtZ)
            if (vtLen > 1e-4) {
              const tDir = this.tmpV4.set(vtX / vtLen, 0, vtZ / vtLen)
              const rCrossT = new THREE.Vector3().crossVectors(r, tDir)
              const denomT = invMass + rCrossT.lengthSq() * invInertia
              let jt = -vtLen / denomT
              const maxJt = jn * FRICTION
              jt = THREE.MathUtils.clamp(jt, -maxJt, maxJt)
              d.vel.addScaledVector(tDir, jt * invMass)
              d.angVel.addScaledVector(rCrossT, jt * invInertia)
            }
          }

          // 貼桌滾動翻面時的輕巧稜邊磕碰聲（隨角速度自然放緩收尾）
          if (!playedHardHit) {
            const vtSpeed = Math.hypot(vContact.x, vContact.z)
            if (omegaLen > 1.75 || vtSpeed > 0.45) {
              const tickGap = THREE.MathUtils.clamp(0.28 / Math.max(1.75, omegaLen), 0.052, 0.145)
              if (this.elapsed - d.lastRollTickAt >= tickGap && this.elapsed - d.lastHitSfxAt >= 0.048) {
                const rollIntensity = THREE.MathUtils.clamp((omegaLen / 11 + vtSpeed / 4.8) * 0.52, 0.1, 0.78)
                playAttackDiceRollTick(rollIntensity, d.spec.style, pan)
                d.lastRollTickAt = this.elapsed
              }
            }
          }

          // 貼桌時的滾動與空氣阻尼
          d.vel.x *= Math.exp(-3.4 * h)
          d.vel.z *= Math.exp(-3.4 * h)
          d.angVel.multiplyScalar(Math.exp(-3.2 * h))

          // 當速度已降低時施加溫和底面傾倒扭矩，避免卡在稜角上
          if (d.vel.lengthSq() < 2.5 && d.angVel.lengthSq() < 28) {
            this.applyGentleRestTorque(d, h)
          }
        } else {
          // 空中微阻尼
          d.vel.multiplyScalar(Math.exp(-0.22 * h))
          d.angVel.multiplyScalar(Math.exp(-0.25 * h))
        }

        // 桌面隱形圍牆碰撞（確保骰子永不飛出視野外或撞進右側行動欄）
        const pad = d.radius * 0.92
        let wallImpact = 0
        if (d.pos.x < this.bounds.minX + pad) {
          d.pos.x = this.bounds.minX + pad
          if (d.vel.x < 0) {
            wallImpact = Math.max(wallImpact, -d.vel.x)
            d.vel.x = -d.vel.x * WALL_RESTITUTION
          }
          d.angVel.z += d.vel.x * 0.6
        } else if (d.pos.x > this.bounds.maxX - pad) {
          d.pos.x = this.bounds.maxX - pad
          if (d.vel.x > 0) {
            wallImpact = Math.max(wallImpact, d.vel.x)
            d.vel.x = -d.vel.x * WALL_RESTITUTION
          }
          d.angVel.z -= d.vel.x * 0.6
        }
        if(this.meta?.storyThrow && d.pos.z < this.meta.storyThrow.halfHeight-pad-.2)
          this.bounds.maxZ=this.meta.storyThrow.halfHeight-.15
        if (d.pos.z < this.bounds.minZ + pad) {
          d.pos.z = this.bounds.minZ + pad
          if (d.vel.z < 0) {
            wallImpact = Math.max(wallImpact, -d.vel.z)
            d.vel.z = -d.vel.z * WALL_RESTITUTION
          }
          d.angVel.x -= d.vel.z * 0.6
        } else if (d.pos.z > this.bounds.maxZ - pad) {
          d.pos.z = this.bounds.maxZ - pad
          if (d.vel.z > 0) {
            wallImpact = Math.max(wallImpact, d.vel.z)
            d.vel.z = -d.vel.z * WALL_RESTITUTION
          }
          d.angVel.x += d.vel.z * 0.6
        }
        if (wallImpact > 1.2 && this.elapsed - d.lastHitSfxAt >= 0.05 && this.elapsed - this.lastGlobalHitSfxAt >= 0.018) {
          const pan = THREE.MathUtils.clamp(d.pos.x / 4.2, -0.55, 0.55)
          playAttackDiceTableHit(THREE.MathUtils.clamp(wallImpact / 10, 0.14, 0.52), d.spec.style, pan)
          d.lastHitSfxAt = this.elapsed
          this.lastGlobalHitSfxAt = this.elapsed
        }
      }

      // 2. 骰子與骰子間的真實彈性互撞與分離（多顆全掉下來時噼里啪啦散開）
      for (let i = 0; i < this.activeDice.length; i++) {
        const a = this.activeDice[i]!
        if (!a.spawned) continue
        for (let j = i + 1; j < this.activeDice.length; j++) {
          const b = this.activeDice[j]!
          if (!b.spawned) continue
          const diff = this.tmpV1.subVectors(b.pos, a.pos)
          const distSq = diff.lengthSq()
          const minDist = (a.radius + b.radius) * 0.94
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(Math.max(1e-6, distSq))
            const normal = dist > 1e-4 ? diff.divideScalar(dist) : this.tmpV1.set(1, 0, 0)
            const overlap = minDist - dist
            // 分離（若一方已停穩，若碰撞夠大也可稍微撞動它）
            const push = overlap * 0.52
            a.pos.addScaledVector(normal, -push)
            b.pos.addScaledVector(normal, push)

            const relVel = this.tmpV2.subVectors(b.vel, a.vel)
            const vn = relVel.dot(normal)
            if (vn < 0) {
              const jImp = (-(1 + DIE_DIE_RESTITUTION) * vn) * 0.5
              a.vel.addScaledVector(normal, -jImp)
              b.vel.addScaledVector(normal, jImp)
              // 輕微角動量攪動
              a.angVel.x += normal.z * jImp * 2.2
              a.angVel.z -= normal.x * jImp * 2.2
              b.angVel.x -= normal.z * jImp * 2.2
              b.angVel.z += normal.x * jImp * 2.2
              if (jImp > 0.35) {
                a.settled = false; a.stillTime = 0
                b.settled = false; b.stillTime = 0
              }
              if (jImp > 0.42 && this.elapsed - this.lastGlobalClackSfxAt >= 0.022) {
                const pan = THREE.MathUtils.clamp((a.pos.x + b.pos.x) * 0.5 / 4.2, -0.55, 0.55)
                playAttackDiceClack(THREE.MathUtils.clamp((jImp - 0.3) / 4.6, 0.16, 1.0), pan)
                this.lastGlobalClackSfxAt = this.elapsed
              }
            }
          }
        }
      }
    }
  }

  /** 將一顆幾乎靜止的骰子乾淨貼合到它當前朝向最接近的底面，並記錄最終點數 */
  private snapDieFlat(d: ActiveDie) {
    let minDot = Infinity
    let bestBottom: THREE.Vector3 | null = null
    for (const f of d.faces) {
      this.tmpV1.copy(f.normal).applyQuaternion(d.quat)
      if (this.tmpV1.y < minDot) {
        minDot = this.tmpV1.y
        bestBottom = f.normal
      }
    }
    if (bestBottom) {
      const worldBottom = this.tmpV1.copy(bestBottom).applyQuaternion(d.quat).normalize()
      this.tmpQ.setFromUnitVectors(worldBottom, this.tmpV2.set(0, -1, 0))
      d.quat.premultiply(this.tmpQ).normalize()
    }
    let minY = Infinity
    for (const lv of d.localVertices) {
      this.tmpV1.copy(lv).applyQuaternion(d.quat).add(d.pos)
      if (this.tmpV1.y < minY) minY = this.tmpV1.y
    }
    d.pos.y += this.surfaceY - minY
    d.vel.set(0, 0, 0)
    d.angVel.set(0, 0, 0)
    d.settled = true
    d.rolledValue = this.readDieFace(d)
  }

  /** 每幀更新物理並同步主 3D 相機繪製 */
  updateAndRender(camera: THREE.Camera, rawDt: number) {
    if (this.phase === 'idle') return

    const speedMult = this.meta?.speed === 2 ? 1.48 : 1.0
    const dt = Math.min(rawDt, 0.065) * speedMult
    this.elapsed += dt

    if (this.phase === 'rolling') {
      for (const d of this.activeDice) {
        if (!d.spawned && this.elapsed >= d.spawnDelay) {
          d.spawned = true
          d.mesh.visible = true
          d.shadow.visible = true
        }
      }

      this.stepPhysics(dt)

      // 檢查是否全部滾停
      let allSettled = true
      const forceTimeout = this.elapsed > 2.05
      for (const d of this.activeDice) {
        if (!d.spawned) {
          allSettled = false
          continue
        }
        if (d.settled) continue

        let minY = Infinity
        for (const lv of d.localVertices) {
          this.tmpV1.copy(lv).applyQuaternion(d.quat).add(d.pos)
          if (this.tmpV1.y < minY) minY = this.tmpV1.y
        }
        const nearFloor = Math.abs(minY - this.surfaceY) < 0.07
        if ((nearFloor && d.vel.lengthSq() < 0.045 && d.angVel.lengthSq() < 0.22) || forceTimeout) {
          d.stillTime += dt
          if (d.stillTime >= 0.11 || forceTimeout) {
            this.snapDieFlat(d)
          } else {
            allSettled = false
          }
        } else {
          d.stillTime = 0
          allSettled = false
        }
      }

      if (allSettled) {
        this.phase = 'settled'
        this.settledAt = this.elapsed
        this.currentValues = this.activeDice.map((d) => d.rolledValue)
        this.damageSummary = this.meta?.resolveDamage
          ? this.meta.resolveDamage(this.currentValues.slice())
          : null
        playAttackDiceSettle(!!this.meta?.crit, this.activeDice.length)
      }
    } else if (this.phase === 'settled') {
      // 停穩後讓玩家看清楚桌上的骰子點數與羊皮紙算式，再把真實數值交回戰鬥引擎結算傷害
      const holdDur = this.meta?.speed === 2 ? 0.72 : 1.15
      if (!this.resolvedOutcome && this.elapsed - this.settledAt >= holdDur) {
        this.resolvedOutcome = true
        const outcome: AttackDiceRollOutcome = {
          values: this.currentValues.slice(),
          total: this.currentValues.reduce((a, b) => a + b, 0),
        }
        const cb = this.resolvePending
        this.resolvePending = null
        cb?.(outcome)
        // 骰子再安靜躺在桌上陪伴攻擊特效 0.55 秒後淡出收走
        this.fadeStart = this.elapsed + (this.meta?.speed === 2 ? 0.35 : 0.55)
        this.phase = 'fading'
      }
    } else if (this.phase === 'fading') {
      if (this.elapsed >= this.fadeStart) {
        const fadeDur = 0.36
        const p = THREE.MathUtils.clamp((this.elapsed - this.fadeStart) / fadeDur, 0, 1)
        this.opacity = 1 - p
        if (p >= 1) {
          this.clearActiveMeshes()
          this.phase = 'idle'
          this.meta = null
          this.currentValues = []
          this.currentSides = []
          this.currentStyles = []
          this.damageSummary = null
          this.renderer.clear()
          return
        }
      }
    }

    // 同步 Three.js 網格與桌面接觸陰影
    for (const d of this.activeDice) {
      if (!d.spawned) continue
      d.mesh.position.copy(d.pos)
      d.mesh.quaternion.copy(d.quat)

      const mats = d.mesh.material as THREE.MeshPhysicalMaterial[]
      const baseAlpha = d.spec.style === 'ivory' ? 0.97 : 1.0
      for (const m of mats) {
        m.opacity = baseAlpha * this.opacity
      }
      const edgeAlpha = d.spec.style === 'crimson' ? 0.84 : d.spec.style === 'ivory' ? 0.82 : 0.76
      ;(d.edges.material as THREE.LineBasicMaterial).opacity = edgeAlpha * this.opacity

      const h = Math.max(0, d.pos.y - this.surfaceY - d.radius * 0.5)
      d.shadow.position.set(d.pos.x + h * 0.14, this.surfaceY + 0.006, d.pos.z - h * 0.08)
      const sScale = 1 + Math.min(1.4, h * 0.24)
      d.shadow.scale.setScalar(sScale)
      ;(d.shadow.material as THREE.MeshBasicMaterial).opacity =
        Math.max(0.08, 0.78 - h * 0.16) * this.opacity
    }

    this.renderer.render(this.scene, camera)
  }

  /** 將當前桌上骰子群的世界座標投影至視口螢幕像素，驅動黃銅四角框與拴繩羊皮紙標籤 */
  getTelemetry(camera: THREE.Camera, width: number, height: number, offsetX = 0, offsetY = 0): AttackDiceTelemetry {
    if (this.phase === 'idle' || !this.activeDice.length) {
      return {
        active: false,
        phase: 'idle',
        box: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
        values: [],
        sides: [],
        styles: [],
        total: 0,
        damageSummary: null,
        meta: null,
        opacity: 0,
      }
    }

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let anyVisible = false

    const proj = this.tmpV1
    for (const d of this.activeDice) {
      if (!d.spawned) continue
      anyVisible = true
      const r = d.radius * 1.05
      const offsets: [number, number, number][] = [
        [-r, -r, -r], [r, -r, -r], [-r, r, -r], [r, r, -r],
        [-r, -r, r], [r, -r, r], [-r, r, r], [r, r, r],
      ]
      for (const [ox, oy, oz] of offsets) {
        proj.set(d.pos.x + ox, d.pos.y + oy, d.pos.z + oz).project(camera)
        const sx = (proj.x + 1) * width * 0.5
        const sy = (1 - proj.y) * height * 0.5
        if (sx < minX) minX = sx
        if (sx > maxX) maxX = sx
        if (sy < minY) minY = sy
        if (sy > maxY) maxY = sy
      }
    }

    if (!anyVisible || !Number.isFinite(minX)) {
      const cx = width * 0.44
      const cy = height * 0.52
      minX = cx - 56; maxX = cx + 56; minY = cy - 56; maxY = cy + 56
    }

    // 留出精緻呼吸邊距並夾限在畫面安全區內
    const pad = this.phase === 'rolling' ? 16 : 8
    const left = THREE.MathUtils.clamp(minX - pad, 18, width - 110)
    const top = THREE.MathUtils.clamp(minY - pad, 64, height - 110)
    const right = THREE.MathUtils.clamp(maxX + pad, left + 74, width - 18)
    const bottom = THREE.MathUtils.clamp(maxY + pad, top + 74, height - 18)

    return {
      active: true,
      phase: this.phase,
      box: {
        left: left + offsetX,
        top: top + offsetY,
        right: right + offsetX,
        bottom: bottom + offsetY,
        width: right - left,
        height: bottom - top,
      },
      values: this.currentValues,
      sides: this.currentSides,
      styles: this.currentStyles,
      total: this.currentValues.reduce((a, b) => a + b, 0),
      damageSummary: this.damageSummary,
      meta: this.meta,
      opacity: this.opacity,
    }
  }

  dispose() {
    this.cancel()
    for (const tpl of this.templateCache.values()) {
      tpl.geometry.dispose()
      tpl.edgeGeometry.dispose()
      for (const m of tpl.materials) {
        const pm = m as THREE.MeshPhysicalMaterial
        pm.map?.dispose()
        pm.dispose()
      }
    }
    this.templateCache.clear()
    this.edgeMatObsidian.dispose()
    this.edgeMatCrimson.dispose()
    this.edgeMatIvory.dispose()
    this.shadowTex.dispose()
    this.envTex.dispose()
    this.renderer.dispose()
    this.domElement.remove()
  }
}

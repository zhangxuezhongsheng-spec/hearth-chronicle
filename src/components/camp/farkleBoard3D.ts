// 《天國：拯救》風格長休 3D 木櫃子轉場＋精雕實木骰盤＋六面攻擊骰物理下落引擎
// 1. 直接復用桌遊木桌的 buildTableShutters（深胡桃木雕花雙開門＋居中金色羅盤拉手）做開合過場
// 2. 沿用 tabletopAttackDice3D 的酒館暖燭環境反射＋重力剛體彈跳＋碰撞音效（專精 6 顆精美 d6 六面骰）
// 3. 採用真橡木／胡桃木實木拼板與凹凸木紋 bumpMap、雙層階梯實木盤框、四角黃銅包角鉚釘、清晰結構描邊與桌側酒館骰杯／金幣點綴

import * as THREE from 'three'
import { buildTableShutters, type TableShutterRig } from '@/components/tabletop/tableShutters'
import { disposeObject3D, disposeRenderer } from '@/components/worldmap/threeDispose'
import { getFarkleDieDef, type FarkleDieId, type FarkleDieVisual } from '@/engine/farkleDice'
import { tavernAudio } from '@/engine/tavernAudio'
import {
  playAttackDiceClack,
  playAttackDiceRollTick,
  playAttackDiceSettle,
  playAttackDiceTableHit,
  playAttackDiceThrow,
} from '@/fx/combatSfx'

export interface FarkleBoardDieState {
  slot: number
  dieId: FarkleDieId
  value: 1 | 2 | 3 | 4 | 5 | 6
  locked: boolean
  selected: boolean
  scorable: boolean
}

export interface FarkleBoard3DCallbacks {
  onDieClick?: (slot: number) => void
}

export interface FarkleBoard3DController {
  openShutters: () => Promise<void>
  closeShutters: () => Promise<void>
  rollDice: (dice: readonly FarkleBoardDieState[]) => Promise<void>
  syncState: (dice: readonly FarkleBoardDieState[]) => void
  clearDice: () => void
  resize: () => void
  dispose: () => void
}

const GRAVITY = 35.0
const RESTITUTION = 0.36
const FRICTION = 0.56
const WALL_RESTITUTION = 0.44
const DIE_DIE_RESTITUTION = 0.44

const BOARD_W = 10.6
const BOARD_D = 7.4
const PLAY_Y = 0.14
const DIE_SIZE = 0.86
const DIE_HALF = DIE_SIZE * 0.5
const PLAY_MIN_X = -BOARD_W * 0.4
const PLAY_MAX_X = BOARD_W * 0.4
const PLAY_MIN_Z = -0.58
const PLAY_MAX_Z = BOARD_D * 0.38
const TRAY_Z = -BOARD_D * 0.31

// BoxGeometry 6 個材質面順序：+X(3), -X(4), +Y(1), -Y(6), +Z(2), -Z(5)（對面之和均為 7）
const FACE_VALUES: readonly [number, number, number, number, number, number] = [3, 4, 1, 6, 2, 5]
const UP = new THREE.Vector3(0, 1, 0)

function baseQuatForFaceUp(value: 1 | 2 | 3 | 4 | 5 | 6): THREE.Quaternion {
  const q = new THREE.Quaternion()
  switch (value) {
    case 1: return q
    case 6: return q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
    case 2: return q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
    case 5: return q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    case 3: return q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
    case 4: return q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2)
  }
}

function createTavernEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0x1b120b)
  const addPanel = (color: number, w: number, h: number, pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    )
    mesh.position.set(...pos)
    mesh.lookAt(0, 0, 0)
    envScene.add(mesh)
  }
  addPanel(0xffe3a3, 9, 5, [-5, 7.5, 4])
  addPanel(0xffbe68, 7, 5, [6, 6.2, 5])
  addPanel(0xfff6df, 6, 6, [0, 9.5, 0.5])
  addPanel(0x5c361a, 12, 12, [0, -6, 0])
  const rt = pmrem.fromScene(envScene, 0.04)
  pmrem.dispose()
  return rt.texture
}

/** 繪製高精真實實木拼接紋理（含木板拼縫、年輪波紋、木節與自然漆面漸層）＋配套凹凸 bumpMap */
function createSolidWoodTextures(
  planks: number,
  palette: readonly string[],
  grainColor: string,
  withInlay = false,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 1024
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!

  const bc = document.createElement('canvas')
  bc.width = size
  bc.height = size
  const bctx = bc.getContext('2d')!
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, size, size)

  const plankH = size / planks
  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH
    const base = palette[p % palette.length]!
    const g = ctx.createLinearGradient(0, y0, size, y0 + plankH)
    g.addColorStop(0, base)
    g.addColorStop(0.5, palette[(p + 1) % palette.length]!)
    g.addColorStop(1, base)
    ctx.fillStyle = g
    ctx.fillRect(0, y0, size, plankH)

    // 精細長木纖維與波浪年輪
    const lines = 46
    for (let i = 0; i < lines; i++) {
      const ly = y0 + (i / lines) * plankH
      const freq = 0.008 + ((p * 7 + i * 3) % 5) * 0.0022
      const amp = 2.5 + ((p + i) % 4) * 1.4
      const phase = p * 2.1 + i * 0.55

      ctx.strokeStyle = grainColor
      ctx.globalAlpha = 0.08 + ((i * 5 + p) % 6) * 0.028
      ctx.lineWidth = 1.2 + (i % 3) * 0.9
      ctx.beginPath()
      ctx.moveTo(0, ly)
      for (let x = 0; x <= size; x += 32) {
        ctx.lineTo(x, ly + Math.sin(x * freq + phase) * amp)
      }
      ctx.stroke()

      // 凹凸木紋深度
      bctx.strokeStyle = i % 2 === 0 ? 'rgba(215,215,215,0.22)' : 'rgba(55,55,55,0.28)'
      bctx.lineWidth = 1.5
      bctx.beginPath()
      bctx.moveTo(0, ly)
      for (let x = 0; x <= size; x += 32) {
        bctx.lineTo(x, ly + Math.sin(x * freq + phase) * amp)
      }
      bctx.stroke()
    }
    ctx.globalAlpha = 1

    // 偶爾點綴自然實木樹節
    if (p % 2 === 1) {
      const kx = ((p * 293 + 170) % 720) + 150
      const ky = y0 + plankH * (0.35 + (p % 3) * 0.14)
      for (let r = 34; r >= 6; r -= 7) {
        ctx.strokeStyle = 'rgba(28, 14, 6, 0.16)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.ellipse(kx, ky, r * 1.8, r * 0.42, 0.04, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    // 清晰實木板拼縫暗槽＋微高光倒角
    if (p > 0) {
      ctx.fillStyle = 'rgba(14, 7, 3, 0.65)'
      ctx.fillRect(0, y0 - 2, size, 3.5)
      ctx.fillStyle = 'rgba(255, 224, 170, 0.08)'
      ctx.fillRect(0, y0 + 1.5, size, 2)

      bctx.fillStyle = '#1a1a1a'
      bctx.fillRect(0, y0 - 2, size, 4)
    }
  }

  // 實木骰盤底板專屬：邊緣手工焦糖暗角＋古典鎏金內框描邊＋盤心波西米亞星紋燙印
  if (withInlay) {
    const vig = ctx.createRadialGradient(size * 0.5, size * 0.58, size * 0.16, size * 0.5, size * 0.5, size * 0.68)
    vig.addColorStop(0, 'rgba(255, 214, 145, 0.09)')
    vig.addColorStop(0.68, 'rgba(24, 12, 5, 0.05)')
    vig.addColorStop(1, 'rgba(12, 6, 2, 0.52)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, size, size)

    // 雙層古典鎏金線框描邊（與木紋結合出精緻手工木盤感）
    ctx.strokeStyle = 'rgba(226, 178, 88, 0.58)'
    ctx.lineWidth = 4
    ctx.strokeRect(24, 24, size - 48, size - 48)
    ctx.strokeStyle = 'rgba(16, 8, 3, 0.65)'
    ctx.lineWidth = 2
    ctx.strokeRect(30, 30, size - 60, size - 60)
    ctx.strokeStyle = 'rgba(226, 178, 88, 0.28)'
    ctx.lineWidth = 2
    ctx.strokeRect(42, 42, size - 84, size - 84)

    // 盤心（擲骰區正中）燙金中世紀羅盤八芒星印記
    const cx = size * 0.5
    const cy = size * 0.63
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = 'rgba(226, 178, 88, 0.22)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, 0, 145, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, 124, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, 36, 0, Math.PI * 2)
    ctx.stroke()
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      const len = k % 2 === 0 ? 142 : 98
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * 36, Math.sin(a) * 36)
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len)
      ctx.stroke()
    }
    ctx.restore()

    // 凹槽燙印在 bumpMap 裡做出細微刻痕
    bctx.strokeStyle = '#303030'
    bctx.lineWidth = 4
    bctx.strokeRect(24, 24, size - 48, size - 48)
    bctx.beginPath()
    bctx.arc(cx, cy, 145, 0, Math.PI * 2)
    bctx.stroke()
  }

  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const bumpMap = new THREE.CanvasTexture(bc)
  bumpMap.anisotropy = 4
  return { map, bumpMap }
}

/** 頂部實木計分凹槽刻字（羅馬數字 I..VI） */
function createTraySlotTexture(roman: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#25150c'
  ctx.fillRect(0, 0, 128, 128)
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 72)
  g.addColorStop(0, 'rgba(65, 38, 20, 0.45)')
  g.addColorStop(1, 'rgba(8, 4, 2, 0.72)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  ctx.strokeStyle = '#c8963e'
  ctx.lineWidth = 5
  ctx.strokeRect(6, 6, 116, 116)
  ctx.strokeStyle = 'rgba(248, 218, 140, 0.35)'
  ctx.lineWidth = 2
  ctx.strokeRect(14, 14, 100, 100)
  ctx.fillStyle = 'rgba(218, 174, 92, 0.42)'
  ctx.font = 'bold 42px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(roman, 64, 66)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 60)
  g.addColorStop(0, 'rgba(4, 2, 1, 0.76)')
  g.addColorStop(0.55, 'rgba(8, 5, 2, 0.38)')
  g.addColorStop(1, 'rgba(8, 5, 2, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

function createDieFaceTexture(visual: FarkleDieVisual, faceVal: number): THREE.CanvasTexture {
  const size = 256
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!

  ctx.fillStyle = visual.bodyColor
  ctx.fillRect(0, 0, size, size)
  const grad = ctx.createRadialGradient(size * 0.42, size * 0.38, 12, size * 0.5, size * 0.5, size * 0.75)
  grad.addColorStop(0, 'rgba(255,255,255,0.18)')
  grad.addColorStop(0.68, 'rgba(255,255,255,0)')
  grad.addColorStop(1, 'rgba(0,0,0,0.3)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  // 外緣清晰深色＋金屬雙層倒角描邊
  ctx.strokeStyle = 'rgba(18, 10, 5, 0.78)'
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, size - 6, size - 6)
  ctx.strokeStyle = visual.edgeColor
  ctx.lineWidth = 9
  ctx.strokeRect(12, 12, size - 24, size - 24)
  ctx.strokeStyle = 'rgba(0,0,0,0.28)'
  ctx.lineWidth = 3
  ctx.strokeRect(22, 22, size - 44, size - 44)

  if (faceVal === 1 && visual.devilAce) {
    ctx.save()
    ctx.translate(size / 2, size / 2 + 4)
    ctx.fillStyle = visual.aceColor
    ctx.beginPath()
    ctx.moveTo(-48, -32)
    ctx.quadraticCurveTo(-74, -76, -34, -84)
    ctx.quadraticCurveTo(-34, -56, -20, -44)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(48, -32)
    ctx.quadraticCurveTo(74, -76, 34, -84)
    ctx.quadraticCurveTo(34, -56, 20, -44)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = visual.aceColor
    ctx.beginPath()
    ctx.moveTo(0, 68)
    ctx.quadraticCurveTo(-58, 34, -50, -24)
    ctx.quadraticCurveTo(0, -52, 50, -24)
    ctx.quadraticCurveTo(58, 34, 0, 68)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = visual.edgeColor
    ctx.lineWidth = 5
    ctx.stroke()
    ctx.fillStyle = '#ffe599'
    ctx.beginPath()
    ctx.moveTo(-34, -10)
    ctx.lineTo(-10, -2)
    ctx.lineTo(-26, 10)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(34, -10)
    ctx.lineTo(10, -2)
    ctx.lineTo(26, 10)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#181014'
    ctx.beginPath()
    ctx.moveTo(-28, 24)
    ctx.quadraticCurveTo(0, 46, 28, 24)
    ctx.quadraticCurveTo(0, 32, -28, 24)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  } else {
    const p1 = size * 0.27
    const p2 = size * 0.5
    const p3 = size * 0.73
    const coords: Record<number, [number, number][]> = {
      1: [[p2, p2]],
      2: [[p1, p1], [p3, p3]],
      3: [[p1, p1], [p2, p2], [p3, p3]],
      4: [[p1, p1], [p3, p1], [p1, p3], [p3, p3]],
      5: [[p1, p1], [p3, p1], [p2, p2], [p1, p3], [p3, p3]],
      6: [[p1, p1], [p3, p1], [p1, p2], [p3, p2], [p1, p3], [p3, p3]],
    }
    const pts = coords[faceVal] ?? [[p2, p2]]
    const r = faceVal === 1 ? 30 : 21
    for (const [x, y] of pts) {
      ctx.beginPath()
      ctx.arc(x, y, r + 3.5, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0,0,0,0.34)'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fillStyle = faceVal === 1 ? visual.aceColor : visual.pipColor
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.25, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,0.3)'
      ctx.fill()
    }
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

interface DieRig {
  slot: number
  dieId: FarkleDieId
  mesh: THREE.Mesh
  edges: THREE.LineSegments
  shadow: THREE.Mesh
  ring: THREE.Mesh
  pos: THREE.Vector3
  vel: THREE.Vector3
  quat: THREE.Quaternion
  angVel: THREE.Vector3
  targetValue: 1 | 2 | 3 | 4 | 5 | 6
  targetQuat: THREE.Quaternion
  locked: boolean
  selected: boolean
  scorable: boolean
  rolling: boolean
  spawnDelay: number
  spawned: boolean
  rollElapsed: number
  stillTime: number
  settled: boolean
  trayTarget: THREE.Vector3
  basePos: THREE.Vector3
  lastHitSfxAt: number
  lastTickSfxAt: number
}

export function createFarkleBoard3D(
  container: HTMLElement,
  callbacks: FarkleBoard3DCallbacks = {},
): FarkleBoard3DController | null {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  } catch {
    return null
  }

  const width = Math.max(240, container.clientWidth || 640)
  const height = Math.max(200, container.clientHeight || 420)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(width, height)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  container.innerHTML = ''
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x140d08)
  const envTex = createTavernEnvTexture(renderer)
  scene.environment = envTex

  const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 80)
  const updateCameraLayout = (w: number, h: number) => {
    const aspect = w / Math.max(1, h)
    camera.aspect = aspect
    if (aspect < 0.85) {
      camera.fov = 46
      camera.position.set(0, 14.8, 7.6)
    } else if (aspect < 1.2) {
      camera.fov = 41
      camera.position.set(0, 13.0, 6.8)
    } else {
      camera.fov = 36
      camera.position.set(0, 11.4, 6.1)
    }
    camera.lookAt(0, 0.25, -0.1)
    camera.updateProjectionMatrix()
  }
  updateCameraLayout(width, height)

  // 酒館暖燭立體布光（凸顯實木木紋與金屬描邊高光）
  const hemi = new THREE.HemisphereLight(0xffe9c2, 0x2b190d, 0.92)
  scene.add(hemi)
  const keyLight = new THREE.DirectionalLight(0xffe2ae, 1.65)
  keyLight.position.set(-4.5, 13.0, 5.8)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.near = 2
  keyLight.shadow.camera.far = 32
  keyLight.shadow.camera.left = -9
  keyLight.shadow.camera.right = 9
  keyLight.shadow.camera.top = 7.5
  keyLight.shadow.camera.bottom = -7.5
  keyLight.shadow.bias = -0.0005
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(0x8db2d9, 0.35)
  rimLight.position.set(6, 7, -7)
  scene.add(rimLight)

  const warmCandle = new THREE.PointLight(0xffac48, 1.35, 24, 1.35)
  warmCandle.position.set(5.4, 5.2, -2.2)
  scene.add(warmCandle)

  const disposables: { dispose: () => void }[] = [envTex]
  const track = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d)
    return d
  }

  // 三套不同深淺的真實實木紋理＋bumpMap
  const trayWood = createSolidWoodTextures(6, ['#6e4626', '#7b502c', '#633d20', '#734a28'], '#381e0c', true)
  const frameWood = createSolidWoodTextures(4, ['#4c2d17', '#58351c', '#422613'], '#1e0f06', false)
  const deskWood = createSolidWoodTextures(7, ['#2c1a0f', '#331f12', '#26160c'], '#120904', false)
  track(trayWood.map)
  track(trayWood.bumpMap)
  track(frameWood.map)
  track(frameWood.bumpMap)
  track(deskWood.map)
  track(deskWood.bumpMap)
  const shadowTex = track(createSoftShadowTexture())

  const trayWoodMat = track(new THREE.MeshStandardMaterial({
    map: trayWood.map,
    bumpMap: trayWood.bumpMap,
    bumpScale: 0.045,
    roughness: 0.48,
    metalness: 0.05,
  }))
  const woodMat = track(new THREE.MeshStandardMaterial({
    map: frameWood.map,
    bumpMap: frameWood.bumpMap,
    bumpScale: 0.055,
    roughness: 0.44,
    metalness: 0.07,
  }))
  const darkWoodMat = track(new THREE.MeshStandardMaterial({
    map: deskWood.map,
    bumpMap: deskWood.bumpMap,
    bumpScale: 0.04,
    roughness: 0.58,
    metalness: 0.05,
  }))
  const carvedGoldMat = track(new THREE.MeshStandardMaterial({ color: 0xc9963e, roughness: 0.3, metalness: 0.84 }))
  const solidGoldMat = track(new THREE.MeshStandardMaterial({ color: 0xe6ba5c, roughness: 0.22, metalness: 0.9 }))
  const darkBronzeMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4120, roughness: 0.38, metalness: 0.78 }))

  // 結構深色／鎏金描邊線材質（讓木盤與桌框棱角分明、精緻立體）
  const woodOutlineMat = track(new THREE.LineBasicMaterial({ color: 0x160b05, transparent: true, opacity: 0.82 }))
  const goldOutlineMat = track(new THREE.LineBasicMaterial({ color: 0xf0c975, transparent: true, opacity: 0.65 }))

  const addOutlinedBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    outlineMat: THREE.LineBasicMaterial = woodOutlineMat,
  ) => {
    const geo = track(new THREE.BoxGeometry(w, h, d))
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    const edges = new THREE.LineSegments(track(new THREE.EdgesGeometry(geo)), outlineMat)
    mesh.add(edges)
    parent.add(mesh)
    return mesh
  }

  const boardGroup = new THREE.Group()
  scene.add(boardGroup)

  // 1) 外圍酒館大實木桌面（深胡桃拼接長板＋金屬描邊飾條）
  const outerDesk = new THREE.Mesh(track(new THREE.BoxGeometry(26, 0.3, 19)), darkWoodMat)
  outerDesk.position.set(0, -0.22, 0)
  outerDesk.receiveShadow = true
  boardGroup.add(outerDesk)

  // 2) 中央「手工實木骰盤底板」（溫潤老橡木拼接＋盤心鎏金羅盤燙印）
  const woodTrayBase = new THREE.Mesh(track(new THREE.BoxGeometry(BOARD_W, 0.28, BOARD_D)), trayWoodMat)
  woodTrayBase.position.set(0, 0, 0)
  woodTrayBase.receiveShadow = true
  boardGroup.add(woodTrayBase)

  // 3) 頂部「實木雕鑿鎖骰計分槽」（深木槽條＋6 個獨立羅馬數字凹格＋鎏金隔梁）
  addOutlinedBox(boardGroup, BOARD_W - 0.36, 0.1, 1.58, darkWoodMat, 0, PLAY_Y + 0.02, TRAY_Z, woodOutlineMat)
  addOutlinedBox(boardGroup, BOARD_W - 0.3, 0.16, 0.18, woodMat, 0, PLAY_Y + 0.09, TRAY_Z + 0.84, woodOutlineMat)
  addOutlinedBox(boardGroup, BOARD_W - 0.4, 0.05, 0.08, solidGoldMat, 0, PLAY_Y + 0.18, TRAY_Z + 0.84, goldOutlineMat)

  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI']
  const slotPadGeo = track(new THREE.PlaneGeometry(1.16, 1.16))
  for (let i = 0; i < 6; i++) {
    const sx = (i - 2.5) * 1.5
    const sTex = track(createTraySlotTexture(romans[i]!))
    const sMat = track(new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.6, metalness: 0.12 }))
    const pad = new THREE.Mesh(slotPadGeo, sMat)
    pad.rotation.x = -Math.PI / 2
    pad.position.set(sx, PLAY_Y + 0.076, TRAY_Z)
    boardGroup.add(pad)
  }

  // 4) 雙層階梯實木盤框（外高厚胡桃木＋內層斜坡壓木條＋雙線鎏金飾邊＋深色木棱描邊）
  const outerH = 0.92
  const outerT = 0.62
  const innerH = 0.46
  const innerT = 0.22

  // 外層厚實木壁（帶清晰棱邊描邊）
  addOutlinedBox(boardGroup, BOARD_W + outerT * 2, outerH, outerT, woodMat, 0, outerH * 0.42, BOARD_D / 2 + outerT / 2)
  addOutlinedBox(boardGroup, BOARD_W + outerT * 2, outerH, outerT, woodMat, 0, outerH * 0.42, -(BOARD_D / 2 + outerT / 2))
  addOutlinedBox(boardGroup, outerT, outerH, BOARD_D, woodMat, -(BOARD_W / 2 + outerT / 2), outerH * 0.42, 0)
  addOutlinedBox(boardGroup, outerT, outerH, BOARD_D, woodMat, BOARD_W / 2 + outerT / 2, outerH * 0.42, 0)

  // 內層低階木襯條（做出真實實木盤的階梯層次感！）
  addOutlinedBox(boardGroup, BOARD_W, innerH, innerT, darkWoodMat, 0, innerH * 0.44, BOARD_D / 2 - innerT / 2)
  addOutlinedBox(boardGroup, BOARD_W, innerH, innerT, darkWoodMat, 0, innerH * 0.44, -(BOARD_D / 2 - innerT / 2))
  addOutlinedBox(boardGroup, innerT, innerH, BOARD_D - innerT * 2, darkWoodMat, -(BOARD_W / 2 - innerT / 2), innerH * 0.44, 0)
  addOutlinedBox(boardGroup, innerT, innerH, BOARD_D - innerT * 2, darkWoodMat, BOARD_W / 2 - innerT / 2, innerH * 0.44, 0)

  // 頂部框緣精細鎏金壓條（內外雙道描邊線）
  addOutlinedBox(boardGroup, BOARD_W + outerT * 1.5, 0.055, 0.09, solidGoldMat, 0, outerH * 0.9, BOARD_D / 2 + outerT / 2, goldOutlineMat)
  addOutlinedBox(boardGroup, BOARD_W + outerT * 1.5, 0.055, 0.09, solidGoldMat, 0, outerH * 0.9, -(BOARD_D / 2 + outerT / 2), goldOutlineMat)
  addOutlinedBox(boardGroup, 0.09, 0.055, BOARD_D + outerT * 1.5, solidGoldMat, -(BOARD_W / 2 + outerT / 2), outerH * 0.9, 0, goldOutlineMat)
  addOutlinedBox(boardGroup, 0.09, 0.055, BOARD_D + outerT * 1.5, solidGoldMat, BOARD_W / 2 + outerT / 2, outerH * 0.9, 0, goldOutlineMat)

  // 5) 四角鍛造黃銅 L 型護角包片＋立體銅鉚釘（波西米亞實木骰盒靈魂！）
  const rivetGeo = track(new THREE.SphereGeometry(0.068, 10, 8))
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const cx = sx * (BOARD_W / 2 + outerT / 2)
      const cz = sz * (BOARD_D / 2 + outerT / 2)
      // 轉角方帽包銅
      addOutlinedBox(boardGroup, outerT + 0.12, outerH + 0.06, outerT + 0.12, carvedGoldMat, cx, outerH * 0.43, cz, woodOutlineMat)
      // X 延伸銅臂
      addOutlinedBox(boardGroup, 1.35, 0.09, outerT + 0.08, solidGoldMat, cx - sx * 0.55, outerH * 0.91, cz, woodOutlineMat)
      // Z 延伸銅臂
      addOutlinedBox(boardGroup, outerT + 0.08, 0.09, 1.35, solidGoldMat, cx, outerH * 0.91, cz - sz * 0.55, woodOutlineMat)
      // 四顆立體鉚釘
      const rivetOffsets: [number, number][] = [
        [0, 0],
        [-sx * 0.82, 0],
        [0, -sz * 0.82],
      ]
      for (const [rx, rz] of rivetOffsets) {
        const rv = new THREE.Mesh(rivetGeo, darkBronzeMat)
        rv.position.set(cx + rx, outerH * 0.97, cz + rz)
        boardGroup.add(rv)
      }
    }
  }

  // 6) 桌外左右酒館小物點綴（左側雕花皮木搖骰杯＋右側散落白鸛金幣堆，不擋盤面）
  {
    const cupGroup = new THREE.Group()
    cupGroup.position.set(-(BOARD_W / 2 + 1.85), 0.72, 1.45)
    const cupBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.68, 0.52, 1.55, 20)), woodMat)
    cupBody.castShadow = true
    const cupRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.68, 0.055, 10, 24)), solidGoldMat)
    cupRim.rotation.x = Math.PI / 2
    cupRim.position.y = 0.76
    const cupBand = new THREE.Mesh(track(new THREE.TorusGeometry(0.59, 0.04, 8, 24)), carvedGoldMat)
    cupBand.rotation.x = Math.PI / 2
    cupBand.position.y = -0.25
    const cupHole = new THREE.Mesh(track(new THREE.CircleGeometry(0.62, 20)), darkWoodMat)
    cupHole.rotation.x = -Math.PI / 2
    cupHole.position.y = 0.778
    cupGroup.add(cupBody, cupRim, cupBand, cupHole)
    boardGroup.add(cupGroup)

    // 右側幾疊金幣彩頭
    const coinGeo = track(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 18))
    const stacks: [number, number, number][] = [
      [BOARD_W / 2 + 1.55, 1.55, 5],
      [BOARD_W / 2 + 2.12, 1.95, 3],
      [BOARD_W / 2 + 1.75, 2.38, 2],
    ]
    for (const [x, z, count] of stacks) {
      for (let k = 0; k < count; k++) {
        const coin = new THREE.Mesh(coinGeo, k % 2 === 0 ? solidGoldMat : carvedGoldMat)
        coin.position.set(x + (k % 2 ? 0.015 : -0.01), -0.04 + k * 0.062, z)
        coin.castShadow = true
        boardGroup.add(coin)
      }
    }
  }

  // 7) 復刻圖二「深胡桃木雙開門＋金色羅盤雙拉手」木櫃機關
  const shutters: TableShutterRig = buildTableShutters(
    BOARD_W + 1.4,
    BOARD_D + 1.4,
    woodMat,
    darkWoodMat,
    carvedGoldMat,
    solidGoldMat,
  )
  shutters.setClosed(1)
  boardGroup.add(shutters.root)

  // 骰子共用幾何與材質快取
  const dieGeo = track(new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE))
  const edgeGeo = track(new THREE.EdgesGeometry(dieGeo))
  const shadowGeo = track(new THREE.PlaneGeometry(DIE_SIZE * 1.65, DIE_SIZE * 1.65))
  const ringGeo = track(new THREE.RingGeometry(DIE_SIZE * 0.62, DIE_SIZE * 0.78, 28))

  const matCache = new Map<FarkleDieId, THREE.MeshStandardMaterial[]>()
  const getDieMaterials = (dieId: FarkleDieId): THREE.MeshStandardMaterial[] => {
    const cached = matCache.get(dieId)
    if (cached) return cached
    const def = getFarkleDieDef(dieId)
    const mats = FACE_VALUES.map((fv) => {
      const tex = track(createDieFaceTexture(def.visual, fv))
      return track(new THREE.MeshStandardMaterial({
        map: tex,
        roughness: def.visual.roughness,
        metalness: def.visual.metalness,
        envMapIntensity: 1.08,
      }))
    })
    matCache.set(dieId, mats)
    return mats
  }

  const diceGroup = new THREE.Group()
  boardGroup.add(diceGroup)

  const rigs = new Map<number, DieRig>()

  const disposeRig = (rig: DieRig) => {
    diceGroup.remove(rig.mesh, rig.shadow, rig.ring)
    ;(rig.edges.material as THREE.Material).dispose()
    ;(rig.shadow.material as THREE.Material).dispose()
    ;(rig.ring.material as THREE.Material).dispose()
  }

  const clearDice = () => {
    for (const rig of rigs.values()) disposeRig(rig)
    rigs.clear()
  }

  const ensureRig = (st: FarkleBoardDieState): DieRig => {
    const existing = rigs.get(st.slot)
    if (existing && existing.dieId === st.dieId) return existing
    if (existing) {
      disposeRig(existing)
      rigs.delete(st.slot)
    }

    const def = getFarkleDieDef(st.dieId)
    const mesh = new THREE.Mesh(dieGeo, getDieMaterials(st.dieId))
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.farkleSlot = st.slot

    const edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(def.visual.edgeColor), transparent: true, opacity: 0.85 })
    const edges = new THREE.LineSegments(edgeGeo, edgeMat)
    mesh.add(edges)

    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.7, depthWrite: false })
    const shadow = new THREE.Mesh(shadowGeo, shadowMat)
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = PLAY_Y + 0.008

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd260, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = PLAY_Y + 0.016

    diceGroup.add(mesh, shadow, ring)

    const trayX = (st.slot - 2.5) * 1.5
    const initX = (st.slot - 2.5) * 1.35
    const rig: DieRig = {
      slot: st.slot,
      dieId: st.dieId,
      mesh,
      edges,
      shadow,
      ring,
      pos: new THREE.Vector3(initX, PLAY_Y + DIE_HALF, 0.8),
      vel: new THREE.Vector3(),
      quat: baseQuatForFaceUp(st.value),
      angVel: new THREE.Vector3(),
      targetValue: st.value,
      targetQuat: baseQuatForFaceUp(st.value),
      locked: st.locked,
      selected: st.selected,
      scorable: st.scorable,
      rolling: false,
      spawnDelay: 0,
      spawned: true,
      rollElapsed: 0,
      stillTime: 0,
      settled: true,
      trayTarget: new THREE.Vector3(trayX, PLAY_Y + DIE_HALF + 0.08, TRAY_Z),
      basePos: new THREE.Vector3(initX, PLAY_Y + DIE_HALF, 0.8),
      lastHitSfxAt: 0,
      lastTickSfxAt: 0,
    }
    rigs.set(st.slot, rig)
    return rig
  }

  let shutterAmt = 1
  let shutterTarget = 1
  let shutterAnimResolve: (() => void) | null = null
  let shutterTimeoutId: number | null = null
  const shutterSpeed = 1.45

  const clearShutterTimer = () => {
    if (shutterTimeoutId !== null) {
      window.clearTimeout(shutterTimeoutId)
      shutterTimeoutId = null
    }
  }

  const finishShutterAnim = () => {
    clearShutterTimer()
    shutterAmt = shutterTarget
    shutters.setClosed(shutterAmt)
    if (shutterAnimResolve) {
      const done = shutterAnimResolve
      shutterAnimResolve = null
      done()
    }
  }

  const animateShutterTo = (target: number): Promise<void> => {
    shutterTarget = target
    tavernAudio.playTableShutter(target > 0.5)
    if (shutterAnimResolve) {
      clearShutterTimer()
      const prev = shutterAnimResolve
      shutterAnimResolve = null
      prev()
    }
    if (Math.abs(shutterAmt - target) <= 0.005) {
      shutterAmt = target
      shutters.setClosed(shutterAmt)
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      shutterAnimResolve = resolve
      shutterTimeoutId = window.setTimeout(() => {
        if (!disposed) finishShutterAnim()
      }, 1400)
    })
  }

  let rollResolve: (() => void) | null = null
  let rollTimeoutId: number | null = null
  let isAnyRolling = false
  let rollBatchElapsed = 0
  let simClock = 0

  const clearRollTimer = () => {
    if (rollTimeoutId !== null) {
      window.clearTimeout(rollTimeoutId)
      rollTimeoutId = null
    }
  }

  const finishRollBatch = (list: DieRig[]) => {
    clearRollTimer()
    const floorY = PLAY_Y + DIE_HALF
    for (const r of list) {
      r.spawned = true
      r.mesh.visible = true
      r.shadow.visible = true
      r.pos.y = floorY
      r.vel.set(0, 0, 0)
      r.angVel.set(0, 0, 0)
      r.quat.copy(r.targetQuat)
      r.basePos.copy(r.pos)
      r.settled = true
      r.rolling = false
    }
    // 最終去重疊，保證每顆骰子都乾爽分開好點擊
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!
          const b = list[j]!
          const dx = b.basePos.x - a.basePos.x
          const dz = b.basePos.z - a.basePos.z
          const dist = Math.hypot(dx, dz)
          const need = DIE_SIZE * 1.32
          if (dist < need) {
            const nx = dist > 0.001 ? dx / dist : 1
            const nz = dist > 0.001 ? dz / dist : 0
            const push = (need - dist) * 0.52
            a.basePos.x = Math.max(PLAY_MIN_X, Math.min(PLAY_MAX_X, a.basePos.x - nx * push))
            a.basePos.z = Math.max(PLAY_MIN_Z, Math.min(PLAY_MAX_Z, a.basePos.z - nz * push))
            b.basePos.x = Math.max(PLAY_MIN_X, Math.min(PLAY_MAX_X, b.basePos.x + nx * push))
            b.basePos.z = Math.max(PLAY_MIN_Z, Math.min(PLAY_MAX_Z, b.basePos.z + nz * push))
            a.pos.copy(a.basePos)
            b.pos.copy(b.basePos)
          }
        }
      }
    }
    isAnyRolling = false
    rollBatchElapsed = 0
    playAttackDiceSettle(false, list.length)
    if (rollResolve) {
      const done = rollResolve
      rollResolve = null
      done()
    }
  }

  const rollDice = (dice: readonly FarkleBoardDieState[]): Promise<void> => {
    if (rollResolve) {
      const prev = rollResolve
      rollResolve = null
      prev()
    }

    const activeIds = new Set(dice.map((d) => d.slot))
    for (const [slot, rig] of [...rigs.entries()]) {
      if (!activeIds.has(slot)) {
        disposeRig(rig)
        rigs.delete(slot)
      }
    }

    const toRoll: DieRig[] = []
    dice.forEach((st, idx) => {
      const rig = ensureRig(st)
      rig.locked = st.locked
      rig.selected = st.selected
      rig.scorable = st.scorable
      rig.targetValue = st.value

      if (st.locked) {
        rig.rolling = false
        rig.settled = true
        rig.spawned = true
        rig.targetQuat.copy(baseQuatForFaceUp(st.value))
      } else {
        const yaw = (Math.random() - 0.5) * 0.72
        const qYaw = new THREE.Quaternion().setFromAxisAngle(UP, yaw)
        rig.targetQuat.copy(qYaw.multiply(baseQuatForFaceUp(st.value)))

        const spreadX = (idx - 2.5) * 0.92 + (Math.random() - 0.5) * 0.75
        rig.pos.set(spreadX, 4.3 + Math.random() * 1.3, PLAY_MAX_Z - 0.3 + (Math.random() - 0.5) * 0.55)
        rig.vel.set((Math.random() - 0.5) * 4.2 - spreadX * 0.35, -1.6 - Math.random() * 2.1, -(3.7 + Math.random() * 2.3))
        rig.quat.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6))
        rig.angVel.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 18)
        rig.rolling = true
        rig.settled = false
        rig.stillTime = 0
        rig.rollElapsed = 0
        rig.spawnDelay = toRoll.length * 0.045
        rig.spawned = rig.spawnDelay <= 0
        rig.mesh.visible = rig.spawned
        rig.shadow.visible = rig.spawned
        rig.ring.visible = false
        toRoll.push(rig)
      }
    })

    if (!toRoll.length) return Promise.resolve()
    clearRollTimer()
    playAttackDiceThrow(toRoll.length)
    isAnyRolling = true
    rollBatchElapsed = 0
    return new Promise((resolve) => {
      rollResolve = resolve
      rollTimeoutId = window.setTimeout(() => {
        if (!disposed && isAnyRolling) {
          const list: DieRig[] = []
          for (const r of rigs.values()) {
            if (r.rolling) list.push(r)
          }
          finishRollBatch(list)
        }
      }, 2600)
    })
  }

  const syncState = (dice: readonly FarkleBoardDieState[]) => {
    for (const st of dice) {
      const rig = ensureRig(st)
      rig.locked = st.locked
      rig.selected = st.selected
      rig.scorable = st.scorable
      rig.targetValue = st.value
      if (st.locked && !rig.rolling) {
        rig.targetQuat.copy(baseQuatForFaceUp(st.value))
      }
    }
  }

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()

  const onPointerDown = (ev: PointerEvent) => {
    if (isAnyRolling || shutterAmt > 0.15) return
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera)
    const meshes: THREE.Object3D[] = []
    for (const r of rigs.values()) {
      if (!r.locked && r.mesh.visible) meshes.push(r.mesh)
    }
    const hits = raycaster.intersectObjects(meshes, false)
    if (hits.length > 0) {
      const slot = hits[0]!.object.userData.farkleSlot
      if (typeof slot === 'number') callbacks.onDieClick?.(slot)
    }
  }
  renderer.domElement.addEventListener('pointerdown', onPointerDown)

  let rafId = 0
  let disposed = false
  let lastNow = performance.now()
  const tmpQuat = new THREE.Quaternion()
  const tmpAxis = new THREE.Vector3()

  const stepPhysics = (dt: number) => {
    const rollingList: DieRig[] = []
    for (const r of rigs.values()) {
      if (r.rolling) rollingList.push(r)
    }
    if (!rollingList.length) {
      if (isAnyRolling) finishRollBatch([])
      return
    }

    rollBatchElapsed += dt
    if (rollBatchElapsed > 2.2) {
      finishRollBatch(rollingList)
      return
    }

    const floorY = PLAY_Y + DIE_HALF
    for (const r of rollingList) {
      if (!r.spawned) {
        r.spawnDelay -= dt
        if (r.spawnDelay <= 0) {
          r.spawned = true
          r.mesh.visible = true
          r.shadow.visible = true
        } else {
          continue
        }
      }
      if (r.settled) continue
      r.rollElapsed += dt

      const def = getFarkleDieDef(r.dieId)
      r.vel.y -= GRAVITY * dt
      r.pos.addScaledVector(r.vel, dt)

      if (r.pos.y < floorY) {
        r.pos.y = floorY
        const impact = Math.abs(r.vel.y)
        if (impact > 1.1) {
          r.vel.y = impact * RESTITUTION
          r.vel.x *= (1 - FRICTION * 0.45)
          r.vel.z *= (1 - FRICTION * 0.45)
          r.angVel.multiplyScalar(0.76)
          if (simClock - r.lastHitSfxAt > 0.055) {
            r.lastHitSfxAt = simClock
            const pan = Math.max(-0.85, Math.min(0.85, r.pos.x / (BOARD_W * 0.45)))
            playAttackDiceTableHit(Math.min(1, impact / 13), def.visual.soundMaterial, pan)
          }
        } else {
          r.vel.y = 0
          const drag = Math.exp(-5.6 * dt)
          r.vel.x *= drag
          r.vel.z *= drag
          r.angVel.multiplyScalar(Math.exp(-6.5 * dt))
          const spd = Math.hypot(r.vel.x, r.vel.z)
          if (spd > 0.65 && simClock - r.lastTickSfxAt > 0.09) {
            r.lastTickSfxAt = simClock
            const pan = Math.max(-0.85, Math.min(0.85, r.pos.x / (BOARD_W * 0.45)))
            playAttackDiceRollTick(Math.min(0.7, spd / 4.5), def.visual.soundMaterial, pan)
          }
        }
      }

      if (r.pos.x < PLAY_MIN_X) {
        r.pos.x = PLAY_MIN_X
        r.vel.x = Math.abs(r.vel.x) * WALL_RESTITUTION
      } else if (r.pos.x > PLAY_MAX_X) {
        r.pos.x = PLAY_MAX_X
        r.vel.x = -Math.abs(r.vel.x) * WALL_RESTITUTION
      }
      if (r.pos.z < PLAY_MIN_Z) {
        r.pos.z = PLAY_MIN_Z
        r.vel.z = Math.abs(r.vel.z) * WALL_RESTITUTION
      } else if (r.pos.z > PLAY_MAX_Z) {
        r.pos.z = PLAY_MAX_Z
        r.vel.z = -Math.abs(r.vel.z) * WALL_RESTITUTION
      }

      const speed = r.vel.length()
      const angSpeed = r.angVel.length()
      if (r.rollElapsed > 0.55 || (r.pos.y <= floorY + 0.04 && speed < 2.2)) {
        const blend = Math.min(1, dt * (r.rollElapsed > 1.0 ? 18 : 10.5))
        r.quat.slerp(r.targetQuat, blend)
        r.angVel.multiplyScalar(Math.exp(-8.5 * dt))
      } else {
        const angLen = angSpeed * dt
        if (angLen > 0.0001) {
          tmpAxis.copy(r.angVel).divideScalar(angSpeed)
          tmpQuat.setFromAxisAngle(tmpAxis, angLen)
          r.quat.premultiply(tmpQuat).normalize()
        }
      }

      const quatGap = 1 - Math.abs(r.quat.dot(r.targetQuat))
      if ((r.pos.y <= floorY + 0.025 && speed < 0.3 && angSpeed < 0.6 && quatGap < 0.004) || r.rollElapsed > 1.45) {
        r.stillTime += dt
        if (r.stillTime >= 0.07 || r.rollElapsed > 1.55) {
          r.pos.y = floorY
          r.vel.set(0, 0, 0)
          r.angVel.set(0, 0, 0)
          r.quat.copy(r.targetQuat)
          r.basePos.copy(r.pos)
          r.settled = true
        }
      } else {
        r.stillTime = 0
      }
    }

    // 骰體之間碰撞彈開
    const minDist = DIE_SIZE * 1.18
    for (let i = 0; i < rollingList.length; i++) {
      const a = rollingList[i]!
      if (!a.spawned) continue
      for (let j = i + 1; j < rollingList.length; j++) {
        const b = rollingList[j]!
        if (!b.spawned) continue
        const dx = b.pos.x - a.pos.x
        const dz = b.pos.z - a.pos.z
        const dist = Math.hypot(dx, dz)
        if (dist < minDist && dist > 0.0001 && Math.abs(a.pos.y - b.pos.y) < DIE_SIZE * 0.9) {
          const nx = dx / dist
          const nz = dz / dist
          const overlap = (minDist - dist) * 0.52
          a.pos.x = Math.max(PLAY_MIN_X, Math.min(PLAY_MAX_X, a.pos.x - nx * overlap))
          a.pos.z = Math.max(PLAY_MIN_Z, Math.min(PLAY_MAX_Z, a.pos.z - nz * overlap))
          b.pos.x = Math.max(PLAY_MIN_X, Math.min(PLAY_MAX_X, b.pos.x + nx * overlap))
          b.pos.z = Math.max(PLAY_MIN_Z, Math.min(PLAY_MAX_Z, b.pos.z + nz * overlap))
          const relVn = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz
          if (relVn < 0) {
            const imp = -(1 + DIE_DIE_RESTITUTION) * relVn * 0.5
            a.vel.x -= imp * nx
            a.vel.z -= imp * nz
            b.vel.x += imp * nx
            b.vel.z += imp * nz
            if (Math.abs(relVn) > 1.2 && simClock - a.lastHitSfxAt > 0.07) {
              a.lastHitSfxAt = simClock
              playAttackDiceClack(Math.min(0.85, Math.abs(relVn) / 7), (a.pos.x + b.pos.x) / BOARD_W)
            }
          }
        }
      }
    }

    // 所有滾動骰子全數停穩 → 一次性收尾並 resolve（絕不漏觸發！）
    if (rollingList.every((r) => r.spawned && r.settled)) {
      finishRollBatch(rollingList)
    }
  }

  const animate = (now: number) => {
    if (disposed) return
    rafId = requestAnimationFrame(animate)
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000))
    lastNow = now
    simClock += dt

    warmCandle.intensity = 1.32 + Math.sin(simClock * 5.2) * 0.06 + Math.sin(simClock * 8.7) * 0.04

    if (shutterAnimResolve || Math.abs(shutterAmt - shutterTarget) > 0.0001) {
      const dir = shutterTarget > shutterAmt ? 1 : -1
      shutterAmt = Math.max(0, Math.min(1, shutterAmt + dir * dt * shutterSpeed))
      if (
        Math.abs(shutterAmt - shutterTarget) <= 0.005 ||
        (dir > 0 && shutterAmt >= shutterTarget) ||
        (dir < 0 && shutterAmt <= shutterTarget)
      ) {
        finishShutterAnim()
      } else {
        shutters.setClosed(shutterAmt)
      }
    }

    if (isAnyRolling) {
      const subSteps = 2
      for (let s = 0; s < subSteps; s++) {
        if (!isAnyRolling) break
        stepPhysics(dt / subSteps)
      }
    }

    const pulse = 0.5 + 0.5 * Math.sin(simClock * 5.5)
    for (const r of rigs.values()) {
      if (!r.rolling) {
        const goal = r.locked
          ? r.trayTarget
          : new THREE.Vector3(r.basePos.x, PLAY_Y + DIE_HALF + (r.selected ? 0.28 + pulse * 0.05 : 0), r.basePos.z)
        r.pos.lerp(goal, Math.min(1, dt * 11))
        r.quat.slerp(r.targetQuat, Math.min(1, dt * 12))
      }

      r.mesh.position.copy(r.pos)
      r.mesh.quaternion.copy(r.quat)

      const lift = Math.max(0, r.pos.y - (PLAY_Y + DIE_HALF))
      r.shadow.position.set(r.pos.x, PLAY_Y + 0.008, r.pos.z)
      const sScale = Math.max(0.55, 1 - lift * 0.1)
      r.shadow.scale.setScalar(sScale)
      ;(r.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.16, 0.72 - lift * 0.12)

      const ringMat = r.ring.material as THREE.MeshBasicMaterial
      if (!r.rolling && !r.locked && (r.selected || r.scorable)) {
        r.ring.visible = true
        r.ring.position.set(r.pos.x, PLAY_Y + 0.018, r.pos.z)
        if (r.selected) {
          ringMat.color.setHex(0xffe16e)
          ringMat.opacity = 0.9 + pulse * 0.1
          r.ring.scale.setScalar(1.08 + pulse * 0.05)
        } else {
          ringMat.color.setHex(0xe8bd62)
          ringMat.opacity = 0.42 + pulse * 0.2
          r.ring.scale.setScalar(0.98)
        }
      } else {
        r.ring.visible = false
      }

      const edgeMat = r.edges.material as THREE.LineBasicMaterial
      if (r.selected) {
        edgeMat.color.setHex(0xfff099)
        edgeMat.opacity = 1
      } else {
        edgeMat.color.set(getFarkleDieDef(r.dieId).visual.edgeColor)
        edgeMat.opacity = r.locked ? 0.5 : 0.85
      }
    }

    renderer.render(scene, camera)
  }

  rafId = requestAnimationFrame(animate)

  const resize = () => {
    if (disposed) return
    const w = Math.max(240, container.clientWidth || 640)
    const h = Math.max(200, container.clientHeight || 420)
    renderer.setSize(w, h)
    updateCameraLayout(w, h)
  }

  const dispose = () => {
    disposed = true
    cancelAnimationFrame(rafId)
    clearShutterTimer()
    clearRollTimer()
    if (shutterAnimResolve) {
      const done = shutterAnimResolve
      shutterAnimResolve = null
      done()
    }
    if (rollResolve) {
      const done = rollResolve
      rollResolve = null
      done()
    }
    renderer.domElement.removeEventListener('pointerdown', onPointerDown)
    clearDice()
    shutters.dispose()
    disposeObject3D(scene)
    for (const d of disposables) d.dispose()
    disposeRenderer(renderer)
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement)
    }
  }

  return {
    openShutters: () => animateShutterTo(0),
    closeShutters: () => animateShutterTo(1),
    rollDice,
    syncState,
    clearDice,
    resize,
    dispose,
  }
}

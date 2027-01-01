// 平底鐵鍋「三輪風味骰」3D 廚房灶台舞台引擎
// 1. 復用 buildTableShutters 實現同款深胡桃木雕花雙開抽屜門轉場
// 2. 爐火炭床＋精雕黑鑄鐵平底鍋＋周邊精緻調味罐／油壺／砧板／香草番茄木鏟小飾品
// 3. 3 顆廚藝風味六面骰帶真實重力與圓形鍋壁彈跳落入平底鍋，支援點擊單顆重擲／翻面替換
// 4. 投完收鍋後：3D 鐵鍋蓋緩緩蓋合 → 蒸騰霧氣／焦煙粒子動畫 → 掀蓋揭菜！

import * as THREE from 'three'
import { buildTableShutters, type TableShutterRig } from '@/components/tabletop/tableShutters'
import { disposeObject3D, disposeRenderer } from '@/components/worldmap/threeDispose'
import { FLAVOR_FACES, type FlavorFaceNum } from '@/engine/cookingDice'
import {
  playAttackDiceClack,
  playAttackDiceSettle,
  playAttackDiceTableHit,
  playAttackDiceThrow,
} from '@/fx/combatSfx'

export interface PanDieSlot {
  slot: 0 | 1 | 2
  face: FlavorFaceNum
  selected?: boolean
}

export interface CookingPan3DCallbacks {
  onDieClick?: (slot: 0 | 1 | 2) => void
}

export interface CookingPan3DController {
  openShutters: () => Promise<void>
  closeShutters: () => Promise<void>
  setIngredientsVisual: (count: number, hasSeasoning: boolean) => void
  rollThreeDice: (faces: readonly [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum]) => Promise<void>
  rerollOneDie: (slot: 0 | 1 | 2, nextFace: FlavorFaceNum) => Promise<void>
  swapOneDie: (slot: 0 | 1 | 2, nextFace: FlavorFaceNum) => Promise<void>
  syncSelection: (selectedSlot: number | null) => void
  playCoverAndSteam: (opts?: { scorched?: boolean; fierce?: boolean }) => Promise<void>
  resetLid: () => void
  resize: () => void
  dispose: () => void
}

// 圓形鑄鐵平底鍋幾何參數
const PAN_CENTER_X = 0
const PAN_CENTER_Z = 0.25
const PAN_INNER_R = 2.52
const PAN_FLOOR_Y = 0.26
const DIE_SIZE = 0.84
const DIE_HALF = DIE_SIZE * 0.5
const GRAVITY = 34.0

// BoxGeometry 6 個面順序：+X(3), -X(4), +Y(1), -Y(6), +Z(2), -Z(5)
const FACE_VALUES: readonly [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum, FlavorFaceNum, FlavorFaceNum, FlavorFaceNum] = [
  3, 4, 1, 6, 2, 5,
]

function baseQuatForFaceUp(face: FlavorFaceNum): THREE.Quaternion {
  const q = new THREE.Quaternion()
  switch (face) {
    case 1: return q
    case 6: return q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
    case 2: return q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
    case 5: return q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    case 3: return q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
    case 4: return q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2)
  }
}

/** 輕量 WebAudio 滋滋油鍋與鍋蓋合鳴音效（不依賴外部音檔） */
function playSizzleSound(durationSec = 0.55, volume = 0.14) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const frames = Math.floor(ctx.sampleRate * durationSec)
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < frames; i++) {
      const env = Math.sin((i / frames) * Math.PI)
      data[i] = (Math.random() * 2 - 1) * env * 0.9
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 3400
    filter.Q.value = 0.9
    const gain = ctx.createGain()
    gain.gain.value = volume
    src.connect(filter).connect(gain).connect(ctx.destination)
    src.start()
    setTimeout(() => { void ctx.close().catch(() => {}) }, durationSec * 1000 + 120)
  } catch {
    // 靜音環境自動略過
  }
}

function playLidClangSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const freqs = [240, 418, 690]
    for (const f of freqs) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(f, now)
      osc.frequency.exponentialRampToValueAtTime(f * 0.82, now + 0.32)
      gain.gain.setValueAtTime(0.08, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.35)
    }
    setTimeout(() => { void ctx.close().catch(() => {}) }, 460)
  } catch {
    // 靜音環境略過
  }
}

function createKitchenEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0x1e130c)
  const addLightCard = (color: number, w: number, h: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    )
    m.position.set(...pos)
    m.lookAt(0, 0, 0)
    envScene.add(m)
  }
  addLightCard(0xffe6b3, 10, 6, [-5, 8, 4])
  addLightCard(0xffb562, 8, 5, [6, 6.5, 4])
  addLightCard(0xfff5e0, 7, 7, [0, 10, 0.5])
  addLightCard(0x9a3a14, 9, 9, [0, -5, 0])
  const rt = pmrem.fromScene(envScene, 0.04)
  pmrem.dispose()
  return rt.texture
}

function createCounterWoodTexture(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512
  const c = document.createElement('canvas')
  c.width = size; c.height = size
  const ctx = c.getContext('2d')!
  const bc = document.createElement('canvas')
  bc.width = size; bc.height = size
  const bctx = bc.getContext('2d')!
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, size, size)

  const planks = 6
  const ph = size / planks
  const tones = ['#5a3921', '#4d301b', '#623f25', '#492d19']
  for (let i = 0; i < planks; i++) {
    const y0 = i * ph
    const g = ctx.createLinearGradient(0, y0, size, y0 + ph)
    g.addColorStop(0, tones[i % tones.length]!)
    g.addColorStop(0.5, tones[(i + 1) % tones.length]!)
    g.addColorStop(1, tones[(i + 2) % tones.length]!)
    ctx.fillStyle = g
    ctx.fillRect(0, y0, size, ph)
    for (let k = 0; k < 24; k++) {
      const ly = y0 + (k / 24) * ph
      ctx.strokeStyle = 'rgba(28, 15, 7, 0.22)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(0, ly)
      for (let x = 0; x <= size; x += 32) {
        ctx.lineTo(x, ly + Math.sin(x * 0.015 + i + k) * 2.1)
      }
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(18, 9, 4, 0.72)'
    ctx.fillRect(0, y0, size, 3)
    bctx.fillStyle = '#252525'
    bctx.fillRect(0, y0, size, 3)
  }
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  const bump = new THREE.CanvasTexture(bc)
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping
  return { map, bump }
}

function createCastIronTexture(): THREE.CanvasTexture {
  const size = 256
  const c = document.createElement('canvas')
  c.width = size; c.height = size
  const ctx = c.getContext('2d')!
  const rg = ctx.createRadialGradient(size * 0.5, size * 0.5, 16, size * 0.5, size * 0.5, size * 0.5)
  rg.addColorStop(0, '#3a3430')
  rg.addColorStop(0.6, '#262321')
  rg.addColorStop(1, '#191716')
  ctx.fillStyle = rg
  ctx.fillRect(0, 0, size, size)
  // 細膩鑄鐵顆粒與熱油反光環
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % size
    const y = (i * 137) % size
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,235,200,0.04)' : 'rgba(0,0,0,0.12)'
    ctx.fillRect(x, y, 2, 2)
  }
  ctx.strokeStyle = 'rgba(255, 200, 120, 0.09)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size * 0.32, 0, Math.PI * 2)
  ctx.stroke()
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 繪製高精廚藝風味骰單面貼圖（彩色浮雕＋大圖示＋中文名稱） */
function createFlavorFaceTexture(face: FlavorFaceNum): THREE.CanvasTexture {
  const meta = FLAVOR_FACES[face]
  const size = 256
  const c = document.createElement('canvas')
  c.width = size; c.height = size
  const ctx = c.getContext('2d')!

  // 象牙／焦炭底色
  const g = ctx.createLinearGradient(0, 0, size, size)
  if (meta.isBad) {
    g.addColorStop(0, '#492a31')
    g.addColorStop(1, '#221216')
  } else {
    g.addColorStop(0, '#fbf3e0')
    g.addColorStop(1, '#e6d3ad')
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)

  // 外圈描金方框
  ctx.strokeStyle = meta.isBad ? '#d95462' : meta.color
  ctx.lineWidth = 14
  ctx.strokeRect(14, 14, size - 28, size - 28)

  ctx.strokeStyle = meta.isBad ? 'rgba(255,130,140,0.5)' : 'rgba(184, 134, 52, 0.55)'
  ctx.lineWidth = 4
  ctx.strokeRect(28, 28, size - 56, size - 56)

  // 中央彩色徽章底圓
  ctx.fillStyle = meta.isBad ? 'rgba(218, 72, 86, 0.24)' : `${meta.color}22`
  ctx.beginPath()
  ctx.arc(size / 2, size * 0.44, 62, 0, Math.PI * 2)
  ctx.fill()

  // 用精繪 Canvas 2D 矢量圖標取代系統 Emoji（跨平臺永遠銳利鮮明！）
  ctx.save()
  ctx.translate(size / 2, size * 0.44)
  if (face === 1) {
    // 🔥 猛火：層疊躍動火焰
    ctx.fillStyle = '#e04819'
    ctx.beginPath()
    ctx.moveTo(0, -48)
    ctx.bezierCurveTo(32, -18, 42, 16, 18, 40)
    ctx.bezierCurveTo(8, 48, -8, 48, -18, 40)
    ctx.bezierCurveTo(-42, 16, -32, -18, 0, -48)
    ctx.fill()
    ctx.fillStyle = '#ffbf3c'
    ctx.beginPath()
    ctx.moveTo(0, -18)
    ctx.bezierCurveTo(18, 0, 20, 22, 0, 36)
    ctx.bezierCurveTo(-20, 22, -18, 0, 0, -18)
    ctx.fill()
  } else if (face === 2) {
    // 🌿 提香：雙片嫩綠香草葉與莖脈
    ctx.strokeStyle = '#256b3a'
    ctx.lineWidth = 7
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-6, 40)
    ctx.quadraticCurveTo(2, 4, 8, -38)
    ctx.stroke()
    const drawLeaf = (ox: number, oy: number, rot: number, sc: number) => {
      ctx.save()
      ctx.translate(ox, oy)
      ctx.rotate(rot)
      ctx.scale(sc, sc)
      ctx.fillStyle = '#3da358'
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(26, -24, 46, -6)
      ctx.quadraticCurveTo(24, 22, 0, 0)
      ctx.fill()
      ctx.restore()
    }
    drawLeaf(-2, 14, -2.55, 0.92)
    drawLeaf(2, -4, -0.35, 1.0)
    drawLeaf(4, -24, -2.2, 0.72)
  } else if (face === 3) {
    // 🥄 顛勺：鍋鏟／長柄湯勺與動感弧線
    ctx.strokeStyle = '#9c6422'
    ctx.lineWidth = 10
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-34, 34)
    ctx.lineTo(14, -14)
    ctx.stroke()
    ctx.fillStyle = '#c4832c'
    ctx.beginPath()
    ctx.ellipse(24, -24, 22, 15, -Math.PI / 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#e5a94c'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.arc(0, 0, 42, -Math.PI * 0.85, -Math.PI * 0.4)
    ctx.stroke()
  } else if (face === 4) {
    // ✨ 鮮味：璀璨金色四角主星＋兩顆小星
    const drawStar = (cx: number, cy: number, rOut: number, rIn: number, col: string) => {
      ctx.fillStyle = col
      ctx.beginPath()
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? rOut : rIn
        const a = (i * Math.PI) / 4 - Math.PI / 2
        if (i === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
        else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
      }
      ctx.closePath()
      ctx.fill()
    }
    drawStar(-4, 2, 42, 13, '#d99a14')
    drawStar(-4, 2, 24, 8, '#ffe77a')
    drawStar(30, -28, 16, 5, '#e8ae24')
    drawStar(-32, -26, 12, 4, '#f0be3c')
  } else if (face === 5) {
    // 💧 穩火：清透水滴與高光
    ctx.fillStyle = '#257aa6'
    ctx.beginPath()
    ctx.moveTo(0, -44)
    ctx.bezierCurveTo(32, -6, 36, 26, 0, 40)
    ctx.bezierCurveTo(-36, 26, -32, -6, 0, -44)
    ctx.fill()
    ctx.fillStyle = '#9fe2ff'
    ctx.beginPath()
    ctx.ellipse(-10, 10, 7, 14, -0.35, 0, Math.PI * 2)
    ctx.fill()
  } else {
    // 💀 糊鍋：警示骷髏頭
    ctx.fillStyle = '#f2c8ce'
    ctx.beginPath()
    ctx.arc(0, -8, 30, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(-16, 12, 32, 22)
    ctx.fillStyle = '#2a1218'
    ctx.beginPath()
    ctx.arc(-11, -10, 7, 0, Math.PI * 2)
    ctx.arc(11, -10, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(-3, 2, 6, 8)
    ctx.fillRect(-10, 22, 4, 12)
    ctx.fillRect(-2, 22, 4, 12)
    ctx.fillRect(6, 22, 4, 12)
  }
  ctx.restore()

  // 底部清晰中文標籤
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 42px "Noto Serif TC", "Microsoft YaHei", serif'
  ctx.fillStyle = meta.isBad ? '#ff9ea8' : meta.color
  ctx.fillText(meta.name, size / 2, size * 0.81)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function createSteamParticleTexture(scorched: boolean): THREE.CanvasTexture {
  const size = 128
  const c = document.createElement('canvas')
  c.width = size; c.height = size
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2)
  if (scorched) {
    g.addColorStop(0, 'rgba(62, 54, 58, 0.82)')
    g.addColorStop(0.5, 'rgba(42, 36, 40, 0.44)')
    g.addColorStop(1, 'rgba(20, 18, 20, 0)')
  } else {
    g.addColorStop(0, 'rgba(255, 250, 236, 0.88)')
    g.addColorStop(0.45, 'rgba(255, 236, 198, 0.48)')
    g.addColorStop(1, 'rgba(255, 232, 188, 0)')
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

interface ActiveDieBody {
  slot: 0 | 1 | 2
  mesh: THREE.Mesh
  ring: THREE.Mesh
  face: FlavorFaceNum
  pos: THREE.Vector3
  vel: THREE.Vector3
  quat: THREE.Quaternion
  targetQuat: THREE.Quaternion
  angVel: THREE.Vector3
  settled: boolean
  settleTimer: number
  elapsed: number
  startedAt: number
}

interface SteamPuff {
  sprite: THREE.Sprite
  vx: number
  vy: number
  vz: number
  age: number
  life: number
  startScale: number
  endScale: number
}

export function createCookingPan3D(
  host: HTMLElement,
  callbacks: CookingPan3DCallbacks = {},
): CookingPan3DController {
  const w = Math.max(320, host.clientWidth || 720)
  const h = Math.max(240, host.clientHeight || 420)

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(w, h)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.display = 'block'
  host.innerHTML = ''
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x160e09)
  scene.environment = createKitchenEnv(renderer)

  const camera = new THREE.PerspectiveCamera(38, w / h, 0.2, 60)
  camera.position.set(0, 8.2, 6.9)
  camera.lookAt(0, 0.2, 0.25)

  // ---- 暖爐廚房光影 ----
  scene.add(new THREE.AmbientLight(0xfff0d4, 0.65))
  const keyLight = new THREE.DirectionalLight(0xffe6bd, 1.85)
  keyLight.position.set(-4.2, 11.5, 5.2)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.near = 2
  keyLight.shadow.camera.far = 26
  keyLight.shadow.camera.left = -7.5
  keyLight.shadow.camera.right = 7.5
  keyLight.shadow.camera.top = 7.5
  keyLight.shadow.camera.bottom = -7.5
  keyLight.shadow.bias = -0.0005
  scene.add(keyLight)

  const fillLight = new THREE.DirectionalLight(0xffb86c, 0.72)
  fillLight.position.set(6, 7, -3)
  scene.add(fillLight)

  // 鍋底炭火動態紅光
  const emberLight = new THREE.PointLight(0xff6b22, 2.4, 9.5, 1.5)
  emberLight.position.set(PAN_CENTER_X, 0.12, PAN_CENTER_Z)
  scene.add(emberLight)

  // ---- 實木料理灶台桌面 ----
  const woodTex = createCounterWoodTexture()
  const counterMat = new THREE.MeshStandardMaterial({
    map: woodTex.map,
    bumpMap: woodTex.bump,
    bumpScale: 0.04,
    roughness: 0.72,
    metalness: 0.04,
  })
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x331d0f,
    roughness: 0.78,
    metalness: 0.05,
  })
  const carvedGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd9a74c,
    roughness: 0.32,
    metalness: 0.76,
  })
  const solidGoldMat = new THREE.MeshStandardMaterial({
    color: 0xc28f37,
    roughness: 0.28,
    metalness: 0.82,
  })

  const counter = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.6, 14.5), counterMat)
  counter.position.set(0, -0.32, -0.8)
  counter.receiveShadow = true
  scene.add(counter)

  // ---- 中央磚石爐膛＋紅熾木炭 ----
  const hearthGroup = new THREE.Group()
  hearthGroup.position.set(PAN_CENTER_X, 0, PAN_CENTER_Z)
  scene.add(hearthGroup)

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4b423c, roughness: 0.92, metalness: 0.05 })
  const hearthRing = new THREE.Mesh(new THREE.CylinderGeometry(3.12, 3.32, 0.22, 28), stoneMat)
  hearthRing.position.y = 0.05
  hearthRing.receiveShadow = true
  hearthGroup.add(hearthRing)

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0x3b1206,
    emissive: 0xff4b12,
    emissiveIntensity: 1.5,
    roughness: 0.85,
  })
  const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(2.74, 2.74, 0.14, 24), emberMat)
  emberBed.position.y = 0.11
  hearthGroup.add(emberBed)

  // ---- 核心：精雕黑鑄鐵平底鍋（帶外翻鍋壁、長木柄、黃銅鉚釘） ----
  const panGroup = new THREE.Group()
  panGroup.position.set(PAN_CENTER_X, 0, PAN_CENTER_Z)
  scene.add(panGroup)

  const ironTex = createCastIronTexture()
  const castIronMat = new THREE.MeshStandardMaterial({
    map: ironTex,
    color: 0x2d2a28,
    roughness: 0.42,
    metalness: 0.72,
  })
  const castIronRimMat = new THREE.MeshStandardMaterial({
    color: 0x1e1c1b,
    roughness: 0.48,
    metalness: 0.78,
  })
  // 鍋底內盤（泛著一點點熱油光澤）
  const panFloor = new THREE.Mesh(new THREE.CylinderGeometry(PAN_INNER_R + 0.04, PAN_INNER_R - 0.12, 0.18, 42), castIronMat)
  panFloor.position.y = PAN_FLOOR_Y - 0.09
  panFloor.receiveShadow = true
  panFloor.castShadow = true
  panGroup.add(panFloor)

  // 圓形鑄鐵外翻鍋壁（敞口無頂蓋，讓骰子穩穩彈跳不飛出）
  const wallOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(PAN_INNER_R + 0.36, PAN_INNER_R + 0.04, 0.62, 42, 1, true),
    castIronRimMat,
  )
  wallOuter.position.y = PAN_FLOOR_Y + 0.25
  wallOuter.castShadow = true
  wallOuter.receiveShadow = true
  panGroup.add(wallOuter)

  const wallInner = new THREE.Mesh(
    new THREE.CylinderGeometry(PAN_INNER_R + 0.22, PAN_INNER_R - 0.02, 0.6, 42, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x252220, roughness: 0.36, metalness: 0.68, side: THREE.BackSide }),
  )
  wallInner.position.y = PAN_FLOOR_Y + 0.25
  panGroup.add(wallInner)

  // 鍋沿厚實圓環
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(PAN_INNER_R + 0.29, 0.085, 14, 48), castIronRimMat)
  rimTorus.rotation.x = Math.PI / 2
  rimTorus.position.y = PAN_FLOOR_Y + 0.54
  rimTorus.castShadow = true
  panGroup.add(rimTorus)

  // 鑄鐵輔助小提耳（左上方）
  const earMesh = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.075, 10, 20, Math.PI), castIronRimMat)
  earMesh.rotation.x = Math.PI / 2
  earMesh.rotation.z = Math.PI * 0.65
  earMesh.position.set(-2.6, PAN_FLOOR_Y + 0.44, -1.2)
  panGroup.add(earMesh)

  // 右下斜伸實木長手柄＋黃銅鉚釘＋掛環
  const handleGroup = new THREE.Group()
  handleGroup.position.set(2.35, PAN_FLOOR_Y + 0.46, 1.55)
  handleGroup.rotation.y = -0.58
  panGroup.add(handleGroup)

  const handleNeck = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.46), castIronRimMat)
  handleNeck.position.set(0.28, 0.04, 0)
  handleNeck.rotation.z = 0.12
  handleGroup.add(handleNeck)

  const handleWood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 2.3, 14),
    new THREE.MeshStandardMaterial({ color: 0x7b4722, roughness: 0.56, metalness: 0.08 }),
  )
  handleWood.rotation.z = -Math.PI / 2 + 0.14
  handleWood.position.set(1.65, 0.22, 0)
  handleWood.castShadow = true
  handleGroup.add(handleWood)

  for (const rx of [0.16, 0.42]) {
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10), solidGoldMat)
    rivet.position.set(rx, 0.06, 0)
    handleGroup.add(rivet)
  }
  const endRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 8, 18), solidGoldMat)
  endRing.position.set(2.86, 0.38, 0)
  handleGroup.add(endRing)

  // ---- 鍋內裝飾食材小丁（隨投入食材顯現） ----
  const ingDotsGroup = new THREE.Group()
  panGroup.add(ingDotsGroup)
  const ingPalette = [0xd64532, 0x56a34a, 0xf2c94c, 0xc77e48, 0xf6eedb, 0xeb8434]
  const ingMeshes: THREE.Mesh[] = []
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2 + (i % 3) * 0.2
    const rad = 1.65 + (i % 3) * 0.26
    const m = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.13 + (i % 2) * 0.04, 0),
      new THREE.MeshStandardMaterial({ color: ingPalette[i % ingPalette.length], roughness: 0.48 }),
    )
    m.position.set(Math.cos(angle) * rad, PAN_FLOOR_Y + 0.08, Math.sin(angle) * rad)
    m.visible = false
    ingDotsGroup.add(m)
    ingMeshes.push(m)
  }

  // ---- 周邊精緻調味料小飾品 ----
  const propsGroup = new THREE.Group()
  scene.add(propsGroup)

  // 1. 左上：實木砧板＋紅番茄＋青蔥段
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.14, 1.45),
    new THREE.MeshStandardMaterial({ color: 0x9b6b3e, roughness: 0.65 }),
  )
  board.position.set(-4.35, 0.06, -1.65)
  board.rotation.y = 0.18
  board.castShadow = true
  board.receiveShadow = true
  propsGroup.add(board)

  const tomatoMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.32 })
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f8c3a, roughness: 0.6 })
  for (const [tx, tz, sc] of [[-4.75, -1.78, 0.28], [-4.22, -1.42, 0.24]] as const) {
    const tom = new THREE.Mesh(new THREE.SphereGeometry(sc, 14, 12), tomatoMat)
    tom.scale.set(1.08, 0.85, 1.08)
    tom.position.set(tx, 0.13 + sc * 0.82, tz)
    tom.castShadow = true
    propsGroup.add(tom)
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 5), stemMat)
    leaf.position.set(tx, 0.13 + sc * 1.62, tz)
    propsGroup.add(leaf)
  }
  for (let i = 0; i < 3; i++) {
    const scallion = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.95, 8), stemMat)
    scallion.rotation.z = Math.PI / 2
    scallion.rotation.y = 0.42 + i * 0.08
    scallion.position.set(-3.92, 0.18 + i * 0.02, -1.85 + i * 0.11)
    propsGroup.add(scallion)
  }

  // 2. 右上：瓷白軟木塞海鹽罐＋黑胡椒磨瓶＋琥珀色橄欖油壺
  const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xf2ead9, roughness: 0.28 })
  const corkMat = new THREE.MeshStandardMaterial({ color: 0xb68452, roughness: 0.88 })
  const saltJar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.72, 18), ceramicMat)
  saltJar.position.set(3.85, 0.36, -1.85)
  saltJar.castShadow = true
  propsGroup.add(saltJar)
  const saltCork = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.18, 14), corkMat)
  saltCork.position.set(3.85, 0.78, -1.85)
  propsGroup.add(saltCork)

  const pepperMill = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.3, 1.05, 16),
    new THREE.MeshStandardMaterial({ color: 0x452613, roughness: 0.52 }),
  )
  pepperMill.position.set(4.62, 0.52, -1.55)
  pepperMill.castShadow = true
  propsGroup.add(pepperMill)
  const pepperTop = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 12), solidGoldMat)
  pepperTop.position.set(4.62, 1.08, -1.55)
  propsGroup.add(pepperTop)

  const oilBottle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.36, 1.15, 18),
    new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.14, metalness: 0.12, transparent: true, opacity: 0.88 }),
  )
  oilBottle.position.set(4.35, 0.58, -0.58)
  oilBottle.castShadow = true
  propsGroup.add(oilBottle)
  const oilNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.36, 12), corkMat)
  oilNeck.position.set(4.35, 1.24, -0.58)
  propsGroup.add(oilNeck)

  // 3. 左下：紫皮大蒜＋香草束＋紅辣椒
  const garlicMat = new THREE.MeshStandardMaterial({ color: 0xe9dfcf, roughness: 0.55 })
  for (const [gx, gz] of [[-4.15, 1.35], [-3.72, 1.72]] as const) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), garlicMat)
    bulb.scale.set(1, 0.82, 1)
    bulb.position.set(gx, 0.18, gz)
    bulb.castShadow = true
    propsGroup.add(bulb)
  }
  const chili = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.55, 8), tomatoMat)
  chili.rotation.z = Math.PI * 0.45
  chili.rotation.y = 0.6
  chili.position.set(-4.38, 0.1, 1.88)
  propsGroup.add(chili)

  // 4. 右側前景：小瓷碟＋金黃奶油塊＋實木炒菜鏟
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 0.08, 20), ceramicMat)
  dish.position.set(4.48, 0.04, 0.65)
  propsGroup.add(dish)
  const butter = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.22, 0.32),
    new THREE.MeshStandardMaterial({ color: 0xf7d66b, roughness: 0.38 }),
  )
  butter.position.set(4.48, 0.18, 0.65)
  butter.rotation.y = 0.25
  propsGroup.add(butter)

  const spatulaStick = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.06, 2.2),
    new THREE.MeshStandardMaterial({ color: 0xa87542, roughness: 0.6 }),
  )
  spatulaStick.position.set(-4.58, 0.08, 0.12)
  spatulaStick.rotation.y = -0.15
  propsGroup.add(spatulaStick)
  const spatulaBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.05, 0.62),
    new THREE.MeshStandardMaterial({ color: 0xa87542, roughness: 0.6 }),
  )
  spatulaBlade.position.set(-4.42, 0.07, -0.95)
  spatulaBlade.rotation.y = -0.15
  propsGroup.add(spatulaBlade)

  // ---- 3D 拱形黑鐵鍋蓋（預設懸停隱藏，收鍋時「哐當」蓋上並蒸騰！） ----
  const lidGroup = new THREE.Group()
  lidGroup.position.set(PAN_CENTER_X, 6.2, PAN_CENTER_Z)
  lidGroup.visible = false
  scene.add(lidGroup)

  const lidDome = new THREE.Mesh(
    new THREE.SphereGeometry(PAN_INNER_R + 0.32, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.34),
    new THREE.MeshStandardMaterial({ color: 0x262321, roughness: 0.34, metalness: 0.78 }),
  )
  lidDome.scale.set(1, 0.56, 1)
  lidDome.position.y = -0.58
  lidDome.castShadow = true
  lidGroup.add(lidDome)

  const lidRim = new THREE.Mesh(new THREE.TorusGeometry(PAN_INNER_R + 0.28, 0.07, 12, 42), solidGoldMat)
  lidRim.rotation.x = Math.PI / 2
  lidRim.position.y = 0.02
  lidGroup.add(lidRim)

  const lidKnobStem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.24, 14), solidGoldMat)
  lidKnobStem.position.y = 0.94
  lidGroup.add(lidKnobStem)
  const lidKnob = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), solidGoldMat)
  lidKnob.position.y = 1.12
  lidGroup.add(lidKnob)

  // ---- 蒸騰霧氣／焦煙粒子池 ----
  const steamGroup = new THREE.Group()
  scene.add(steamGroup)
  const steamTexNormal = createSteamParticleTexture(false)
  const steamTexScorched = createSteamParticleTexture(true)
  const steamPuffs: SteamPuff[] = []

  // ---- 3 顆廚藝風味六面骰 ----
  const dieGeo = new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE)
  const faceMats = FACE_VALUES.map((f) => new THREE.MeshStandardMaterial({
    map: createFlavorFaceTexture(f),
    roughness: 0.34,
    metalness: 0.06,
  }))
  const ringGeo = new THREE.RingGeometry(0.56, 0.72, 28)
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffd562,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  })

  const bodies: ActiveDieBody[] = []
  const diceGroup = new THREE.Group()
  scene.add(diceGroup)

  const restSlots: [number, number][] = [
    [-1.08, 0.45],
    [0.0, -0.52],
    [1.08, 0.45],
  ]

  for (let i = 0; i < 3; i++) {
    const slot = i as 0 | 1 | 2
    const mesh = new THREE.Mesh(dieGeo, faceMats)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData = { panDieSlot: slot }
    mesh.visible = false
    diceGroup.add(mesh)

    const ring = new THREE.Mesh(ringGeo, ringMat.clone())
    ring.rotation.x = -Math.PI / 2
    ring.visible = false
    diceGroup.add(ring)

    bodies.push({
      slot,
      mesh,
      ring,
      face: 1,
      pos: new THREE.Vector3(PAN_CENTER_X + restSlots[i]![0], PAN_FLOOR_Y + DIE_HALF, PAN_CENTER_Z + restSlots[i]![1]),
      vel: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      targetQuat: new THREE.Quaternion(),
      angVel: new THREE.Vector3(),
      settled: true,
      settleTimer: 0,
      elapsed: 0,
      startedAt: 0,
    })
  }

  // ---- 深胡桃木雕花雙開抽屜門轉場 ----
  const shutterWood = new THREE.MeshStandardMaterial({
    map: woodTex.map,
    color: 0x623b20,
    roughness: 0.62,
    metalness: 0.06,
  })
  const shutters: TableShutterRig = buildTableShutters(11.4, 7.6, shutterWood, darkWoodMat, carvedGoldMat, solidGoldMat)
  shutters.setClosed(1)
  scene.add(shutters.root)

  // ---- 點擊射線偵測（選中平底鍋裡的某顆骰子做替換／重擲） ----
  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const onPointerDown = (ev: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera)
    const hitMeshes = bodies.filter((b) => b.mesh.visible && b.settled).map((b) => b.mesh)
    const hits = raycaster.intersectObjects(hitMeshes, false)
    const first = hits[0]
    if (first && typeof first.object.userData.panDieSlot === 'number') {
      callbacks.onDieClick?.(first.object.userData.panDieSlot as 0 | 1 | 2)
    }
  }
  renderer.domElement.addEventListener('pointerdown', onPointerDown)

  // ---- 動畫主迴圈 ----
  let disposed = false
  let rafId = 0
  let lastT = performance.now()
  let clockT = 0
  let lidShaking = false
  let lidBaseY = PAN_FLOOR_Y + 0.56
  let rollDoneResolver: (() => void) | null = null

  function launchDie(b: ActiveDieBody, face: FlavorFaceNum, slotIdx: number) {
    b.face = face
    b.mesh.visible = true
    const [tx, tz] = restSlots[slotIdx]!
    b.pos.set(
      PAN_CENTER_X + tx * 0.72 + (Math.random() - 0.5) * 0.5,
      3.5 + slotIdx * 0.45,
      PAN_CENTER_Z + tz * 0.72 - 0.65,
    )
    b.vel.set(
      (PAN_CENTER_X + tx - b.pos.x) * 1.45 + (Math.random() - 0.5) * 1.6,
      1.6 + Math.random() * 1.2,
      (PAN_CENTER_Z + tz - b.pos.z) * 1.45 + (Math.random() - 0.5) * 1.4,
    )
    b.quat.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6))
    const yaw = (Math.random() - 0.5) * 0.9
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    b.targetQuat.copy(qYaw).multiply(baseQuatForFaceUp(face))
    b.angVel.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 18)
    b.settled = false
    b.settleTimer = 0
    b.elapsed = 0
    b.startedAt = performance.now()
    b.mesh.position.copy(b.pos)
    b.mesh.quaternion.copy(b.quat)
  }

  function stepDicePhysics(dt: number) {
    let anyMoving = false
    for (const b of bodies) {
      if (!b.mesh.visible) continue
      if (!b.settled) {
        anyMoving = true
        b.elapsed += dt
        b.vel.y -= GRAVITY * dt
        b.pos.addScaledVector(b.vel, dt)

        // 鍋底碰撞
        const floorY = PAN_FLOOR_Y + DIE_HALF
        if (b.pos.y <= floorY) {
          b.pos.y = floorY
          if (Math.abs(b.vel.y) > 1.8) {
            playAttackDiceTableHit(Math.min(1, Math.abs(b.vel.y) / 14))
            b.vel.y = -b.vel.y * 0.36
            b.vel.x *= 0.64
            b.vel.z *= 0.64
            b.angVel.multiplyScalar(0.6)
          } else {
            b.vel.y = 0
            b.vel.x *= Math.max(0, 1 - 6.5 * dt)
            b.vel.z *= Math.max(0, 1 - 6.5 * dt)
            b.angVel.multiplyScalar(Math.max(0, 1 - 8 * dt))
          }
        }

        // 圓形鑄鐵鍋內壁彈性約束（絕對不飛出鍋外）
        const dx = b.pos.x - PAN_CENTER_X
        const dz = b.pos.z - PAN_CENTER_Z
        const dist = Math.hypot(dx, dz)
        const maxR = PAN_INNER_R - DIE_HALF * 1.15
        if (dist > maxR && dist > 0.001) {
          const nx = dx / dist
          const nz = dz / dist
          b.pos.x = PAN_CENTER_X + nx * maxR
          b.pos.z = PAN_CENTER_Z + nz * maxR
          const vn = b.vel.x * nx + b.vel.z * nz
          if (vn > 0) {
            b.vel.x -= 1.55 * vn * nx
            b.vel.z -= 1.55 * vn * nz
            playAttackDiceClack(0.55)
          }
        }

        // 旋轉與尾段平滑吸附至目標面
        if (b.elapsed < 0.58) {
          const dAng = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(b.angVel.x * dt, b.angVel.y * dt, b.angVel.z * dt),
          )
          b.quat.premultiply(dAng).normalize()
        } else {
          b.quat.slerp(b.targetQuat, Math.min(1, dt * 11))
        }

        const wallSec = (performance.now() - b.startedAt) / 1000
        if (b.elapsed >= 1.35 || wallSec >= 1.5) {
          b.pos.y = floorY
          b.vel.set(0, 0, 0)
          b.quat.copy(b.targetQuat)
          b.settled = true
          playAttackDiceSettle(0.6)
        } else if (b.elapsed >= 0.65 && b.pos.y <= floorY + 0.03 && b.vel.lengthSq() < 0.16) {
          b.settleTimer += dt
          if (b.settleTimer >= 0.12) {
            b.pos.y = floorY
            b.vel.set(0, 0, 0)
            b.quat.copy(b.targetQuat)
            b.settled = true
            playAttackDiceSettle(0.6)
          }
        }
      }
      b.mesh.position.copy(b.pos)
      b.mesh.quaternion.copy(b.quat)
      b.ring.position.set(b.pos.x, PAN_FLOOR_Y + 0.03, b.pos.z)
    }

    // 骰子間簡易防重疊推開
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]!
        const b = bodies[j]!
        if (!a.mesh.visible || !b.mesh.visible) continue
        const dx = b.pos.x - a.pos.x
        const dz = b.pos.z - a.pos.z
        const d = Math.hypot(dx, dz)
        const minD = DIE_SIZE * 1.18
        if (d < minD && d > 0.001) {
          const push = (minD - d) * 0.5
          const nx = dx / d
          const nz = dz / d
          a.pos.x -= nx * push
          a.pos.z -= nz * push
          b.pos.x += nx * push
          b.pos.z += nz * push
        }
      }
    }

    if (!anyMoving && rollDoneResolver) {
      const done = rollDoneResolver
      rollDoneResolver = null
      done()
    }
  }

  function stepSteam(dt: number) {
    for (let i = steamPuffs.length - 1; i >= 0; i--) {
      const p = steamPuffs[i]!
      p.age += dt
      const t = p.age / p.life
      if (t >= 1) {
        steamGroup.remove(p.sprite)
        p.sprite.material.dispose()
        steamPuffs.splice(i, 1)
        continue
      }
      p.sprite.position.x += p.vx * dt
      p.sprite.position.y += p.vy * dt
      p.sprite.position.z += p.vz * dt
      const sc = p.startScale + (p.endScale - p.startScale) * t
      p.sprite.scale.set(sc, sc, 1)
      const alpha = t < 0.22 ? t / 0.22 : (1 - t) / 0.78
      p.sprite.material.opacity = Math.max(0, alpha * 0.85)
    }
  }

  function tick(now: number) {
    if (disposed) return
    rafId = requestAnimationFrame(tick)
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000))
    lastT = now
    clockT += dt

    // 爐火炭床呼吸閃爍
    emberLight.intensity = 2.1 + Math.sin(clockT * 7.2) * 0.35 + Math.cos(clockT * 11.4) * 0.18
    emberMat.emissiveIntensity = 1.35 + Math.sin(clockT * 6.5) * 0.25

    // 鍋蓋受蒸氣頂動微震
    if (lidShaking && lidGroup.visible) {
      lidGroup.position.y = lidBaseY + Math.abs(Math.sin(clockT * 26)) * 0.075
      lidGroup.rotation.z = Math.sin(clockT * 19) * 0.028
    }

    stepDicePhysics(dt)
    stepSteam(dt)
    renderer.render(scene, camera)
  }
  rafId = requestAnimationFrame(tick)

  function animateValue(durationMs: number, fn: (t: number) => void): Promise<void> {
    return new Promise((resolve) => {
      const start = performance.now()
      const step = (now: number) => {
        if (disposed) return resolve()
        const t = Math.min(1, (now - start) / durationMs)
        fn(t)
        if (t < 1) requestAnimationFrame(step)
        else resolve()
      }
      requestAnimationFrame(step)
    })
  }

  function spawnSteamWave(count: number, scorched: boolean) {
    const tex = scorched ? steamTexScorched : steamTexNormal
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2
      const rad = PAN_INNER_R * (0.45 + Math.random() * 0.58)
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false })
      const sp = new THREE.Sprite(mat)
      sp.position.set(PAN_CENTER_X + Math.cos(angle) * rad, PAN_FLOOR_Y + 0.65, PAN_CENTER_Z + Math.sin(angle) * rad)
      steamGroup.add(sp)
      steamPuffs.push({
        sprite: sp,
        vx: Math.cos(angle) * (0.35 + Math.random() * 0.45),
        vy: 1.55 + Math.random() * 1.15,
        vz: Math.sin(angle) * (0.35 + Math.random() * 0.45),
        age: 0,
        life: 0.95 + Math.random() * 0.65,
        startScale: 0.75 + Math.random() * 0.35,
        endScale: 2.3 + Math.random() * 0.95,
      })
    }
  }

  return {
    async openShutters() {
      await animateValue(520, (t) => {
        const ease = 1 - Math.pow(1 - t, 3)
        shutters.setClosed(1 - ease)
      })
      shutters.root.visible = false
    },

    async closeShutters() {
      shutters.root.visible = true
      await animateValue(420, (t) => {
        const ease = t * t * (3 - 2 * t)
        shutters.setClosed(ease)
      })
    },

    setIngredientsVisual(count: number, hasSeasoning: boolean) {
      const show = Math.min(ingMeshes.length, Math.max(0, count * 3))
      for (let i = 0; i < ingMeshes.length; i++) {
        ingMeshes[i]!.visible = i < show
      }
      if (hasSeasoning) {
        spawnSteamWave(6, false)
        playSizzleSound(0.32, 0.1)
      }
    },

    rollThreeDice(faces) {
      playAttackDiceThrow()
      playSizzleSound(0.55, 0.12)
      for (let i = 0; i < 3; i++) {
        launchDie(bodies[i]!, faces[i]!, i)
      }
      return new Promise((resolve) => {
        rollDoneResolver = resolve
      })
    },

    rerollOneDie(slot, nextFace) {
      playAttackDiceThrow()
      playSizzleSound(0.3, 0.09)
      launchDie(bodies[slot]!, nextFace, slot)
      return new Promise((resolve) => {
        rollDoneResolver = resolve
      })
    },

    async swapOneDie(slot, nextFace) {
      const b = bodies[slot]!
      b.face = nextFace
      b.mesh.visible = true
      const startY = PAN_FLOOR_Y + DIE_HALF
      const startQ = b.quat.clone()
      const targetQ = baseQuatForFaceUp(nextFace)
      playAttackDiceClack(0.75)
      await animateValue(380, (t) => {
        b.pos.y = startY + Math.sin(t * Math.PI) * 1.15
        b.quat.slerpQuaternions(startQ, targetQ, t)
        b.mesh.position.copy(b.pos)
        b.mesh.quaternion.copy(b.quat)
      })
      b.pos.y = startY
      b.quat.copy(targetQ)
      b.targetQuat.copy(targetQ)
      b.settled = true
      playAttackDiceSettle(0.7)
    },

    syncSelection(selectedSlot) {
      for (const b of bodies) {
        b.ring.visible = b.mesh.visible && selectedSlot === b.slot
      }
    },

    async playCoverAndSteam(opts = {}) {
      const scorched = !!opts.scorched
      lidGroup.visible = true
      lidGroup.rotation.set(0, 0, 0)
      lidGroup.position.set(PAN_CENTER_X, 5.4, PAN_CENTER_Z)

      // 1. 蓋上鐵鍋蓋
      await animateValue(420, (t) => {
        const ease = t * t
        lidGroup.position.y = 5.4 - (5.4 - lidBaseY) * ease
      })
      playLidClangSound()
      playSizzleSound(1.35, 0.16)

      // 2. 蒸騰霧氣動畫（多波噴湧）
      lidShaking = true
      spawnSteamWave(14, scorched)
      await animateValue(550, () => {})
      spawnSteamWave(16, scorched)
      await animateValue(620, () => {})
      spawnSteamWave(12, scorched)
      await animateValue(350, () => {})
      lidShaking = false
      lidGroup.rotation.set(0, 0, 0)

      // 3. 掀開鍋蓋出菜！
      playLidClangSound()
      spawnSteamWave(18, scorched)
      await animateValue(480, (t) => {
        const ease = 1 - Math.pow(1 - t, 3)
        lidGroup.position.y = lidBaseY + ease * 5.6
        lidGroup.position.x = PAN_CENTER_X - ease * 1.8
        lidGroup.rotation.z = ease * 0.35
      })
      lidGroup.visible = false
    },

    resetLid() {
      lidShaking = false
      lidGroup.visible = false
      lidGroup.position.set(PAN_CENTER_X, 5.4, PAN_CENTER_Z)
    },

    resize() {
      if (disposed) return
      const nw = Math.max(320, host.clientWidth || 720)
      const nh = Math.max(240, host.clientHeight || 420)
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh)
    },

    dispose() {
      disposed = true
      cancelAnimationFrame(rafId)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      shutters.dispose()
      for (const p of steamPuffs) p.sprite.material.dispose()
      steamTexNormal.dispose()
      steamTexScorched.dispose()
      woodTex.map.dispose()
      woodTex.bump.dispose()
      ironTex.dispose()
      for (const m of faceMats) {
        m.map?.dispose()
        m.dispose()
      }
      dieGeo.dispose()
      ringGeo.dispose()
      ringMat.dispose()
      disposeObject3D(scene)
      disposeRenderer(renderer)
      host.innerHTML = ''
    },
  }
}

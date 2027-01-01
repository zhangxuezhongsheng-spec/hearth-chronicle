// 《天國拯救 2》風格 3D 爐火打鐵工坊舞台（Three.js）
// 1. 復用 buildTableShutters 實現同款深胡桃木雕花雙開閘門轉場
// 2. 左區：石砌鍛造爐＋脈動炭火余燼＋會真實擠壓鼓風的皮革風箱＋鐵鉗夾持 5 段黑體輻射發光鐵胚
// 3. 中區：厚重雙角大鐵砧＋5 段動態塑形鐵胚（支援翻面）＋節拍收縮金環＋動態鍛造鐵錘＋物理彈跳 3D 火花系統
// 4. 右區：橡木鐵箍淬火水桶（白霧蒸騰特效）＋皮革命運骰盤（復用 diceVisuals3D 投擲 1～2 顆珠寶級 3D d20！）
// 5. 內置 WebAudio 合成打鐵音效：風箱鼓風、清脆高亢鐵砧金石鳴響、沉悶冷錘、淬火「滋啦」白霧

import * as THREE from 'three'
import { buildTableShutters, type TableShutterRig } from '@/components/tabletop/tableShutters'
import { disposeObject3D, disposeRenderer } from '@/components/worldmap/threeDispose'
import {
  buildLuxuryDieVisualTemplate,
  createLuxuryDiceEnvTexture,
  disposeLuxuryDieTemplate,
  extractStandardPolyFaces,
  instantiateLuxuryDie,
  type ClonedDieVisual,
  type LuxuryDieVisualTemplate,
  type PolyFaceGeom,
} from '@/components/tabletop/diceVisuals3D'
import type { DiceSkinId } from '@/engine/diceSkins'
import {
  SMITHING_SEGMENTS,
  TEMP_AMBIENT,
  TEMP_MAX,
  TEMP_OVERHEAT,
  type HammerHitQuality,
  type SmithingWorkpieceShape,
} from '@/engine/smithingMinigame'
import {
  playAttackDiceClack,
  playAttackDiceSettle,
  playAttackDiceTableHit,
  playAttackDiceThrow,
} from '@/fx/combatSfx'

export type SmithingStageCameraMode = 'heating' | 'hammering' | 'quench' | 'dice'

export interface SmithingForge3DCallbacks {
  onSegmentHover?: (seg: number) => void
  onChargeStart?: (seg: number) => void
  onChargeRelease?: () => void
  onForgeDragOffset?: (offset: number) => void
  onBellowsClick?: () => void
}

export interface SmithingForge3DController {
  openShutters: () => Promise<void>
  closeShutters: () => Promise<void>
  setCameraMode: (mode: SmithingStageCameraMode) => void
  setWorkpieceShape: (shape: SmithingWorkpieceShape) => void
  syncWorkpieceState: (opts: {
    temps: readonly number[]
    segForge: readonly number[]
    forgeOffset: number
    bellowsPower: number
    targetSeg: number
    chargePower: number
    isCharging: boolean
    inFurnace: boolean
    broken?: boolean
  }) => void
  triggerBellowsPulse: () => void
  playHammerStrike: (seg: number, quality: HammerHitQuality, sparkCount: number) => void
  playBreakOrExplodeFx: (kind: 'broken' | 'exploded') => void
  playQuench: () => Promise<void>
  rollOutcomeDice: (naturals: readonly number[], skinId: DiceSkinId, chosenIndex: number) => Promise<void>
  clearDice: () => void
  resize: () => void
  dispose: () => void
}

// ---------- WebAudio 輕量合成鐵匠鋪音效 ----------

let sharedAudioCtx: AudioContext | null = null
function getAudioCtx(): AudioContext | null {
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new Ctor()
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume().catch(() => {})
    return sharedAudioCtx
  } catch {
    return null
  }
}

export function playBellowsSfx() {
  const ctx = getAudioCtx()
  if (!ctx) return
  try {
    const dur = 0.42
    const frames = Math.floor(ctx.sampleRate * dur)
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < frames; i++) {
      const t = i / frames
      const env = Math.sin(t * Math.PI) * (0.65 + 0.35 * Math.sin(t * Math.PI * 2))
      data[i] = (Math.random() * 2 - 1) * env
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(340, ctx.currentTime)
    filter.frequency.exponentialRampToValueAtTime(920, ctx.currentTime + 0.16)
    filter.frequency.exponentialRampToValueAtTime(280, ctx.currentTime + dur)
    filter.Q.value = 1.4
    const gain = ctx.createGain()
    gain.gain.value = 0.16
    src.connect(filter).connect(gain).connect(ctx.destination)
    src.start()
  } catch {
    // 靜音環境略過
  }
}

export function playAnvilStrikeSfx(quality: HammerHitQuality) {
  const ctx = getAudioCtx()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    // 品質越高，金屬高頻泛音越清越洪亮；冷錘／過打／偏軟則發悶或刺耳
    const spec =
      quality === 'perfect'
        ? { freqs: [880, 1345, 2110, 3190], dur: 0.72, gain: 0.12, type: 'triangle' as OscillatorType }
        : quality === 'good'
          ? { freqs: [660, 1020, 1620], dur: 0.46, gain: 0.1, type: 'triangle' as OscillatorType }
          : quality === 'weak'
            ? { freqs: [310, 490], dur: 0.24, gain: 0.09, type: 'sine' as OscillatorType }
            : quality === 'overstrike' || quality === 'broken'
              ? { freqs: [145, 215, 390], dur: 0.34, gain: 0.14, type: 'sawtooth' as OscillatorType }
              : { freqs: [190, 285], dur: 0.18, gain: 0.11, type: 'sawtooth' as OscillatorType }

    for (let i = 0; i < spec.freqs.length; i++) {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = i === 0 ? spec.type : 'sine'
      const f = spec.freqs[i]!
      osc.frequency.setValueAtTime(f * (1 + (Math.random() - 0.5) * 0.02), now)
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, now + spec.dur)
      const amp = spec.gain / (1 + i * 0.65)
      g.gain.setValueAtTime(amp, now)
      g.gain.exponentialRampToValueAtTime(0.0008, now + spec.dur * (1 - i * 0.1))
      osc.connect(g).connect(ctx.destination)
      osc.start(now)
      osc.stop(now + spec.dur + 0.02)
    }

    // 瞬態錘面撞擊噪聲
    const clickLen = Math.floor(ctx.sampleRate * 0.045)
    const buf = ctx.createBuffer(1, clickLen, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < clickLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / clickLen, 2.2)
    }
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = quality === 'perfect' ? 1900 : 750
    const ng = ctx.createGain()
    ng.gain.value = quality === 'perfect' ? 0.18 : 0.12
    noise.connect(hp).connect(ng).connect(ctx.destination)
    noise.start(now)
  } catch {
    // 靜音環境略過
  }
}

export function playQuenchSfx() {
  const ctx = getAudioCtx()
  if (!ctx) return
  try {
    const dur = 1.05
    const frames = Math.floor(ctx.sampleRate * dur)
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < frames; i++) {
      const t = i / frames
      const env = Math.min(1, t * 12) * Math.pow(1 - t, 1.35)
      data[i] = (Math.random() * 2 - 1) * env
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(4200, ctx.currentTime)
    bp.frequency.exponentialRampToValueAtTime(1400, ctx.currentTime + dur)
    bp.Q.value = 0.7
    const g = ctx.createGain()
    g.gain.value = 0.18
    src.connect(bp).connect(g).connect(ctx.destination)
    src.start()
  } catch {
    // 靜音環境略過
  }
}

export function playBeatTickSfx(accent = false) {
  const ctx = getAudioCtx()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(accent ? 540 : 410, now)
    osc.frequency.exponentialRampToValueAtTime(accent ? 360 : 280, now + 0.055)
    g.gain.setValueAtTime(accent ? 0.036 : 0.022, now)
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.06)
    osc.connect(g).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.065)
  } catch {
    // 略過
  }
}

// ---------- 黑體輻射溫度著色（暗鐵 → 暗紅 → 櫻紅 → 熾橙 → 麥稈金黃 → 白熾過燒） ----------

const COL_COLD = new THREE.Color(0x3a3f4a)
const COL_DULL_RED = new THREE.Color(0x881b0c)
const COL_CHERRY = new THREE.Color(0xd6360c)
const COL_ORANGE = new THREE.Color(0xff7714)
const COL_GOLD = new THREE.Color(0xffd857)
const COL_WHITE = new THREE.Color(0xfff8e2)

function applyTempToMaterial(mat: THREE.MeshStandardMaterial, temp: number, forgePct: number) {
  const t = Math.max(TEMP_AMBIENT, Math.min(TEMP_MAX, temp))
  // 基礎冷鐵色會隨鍛打進度越打越銀亮
  const polishedSteel = new THREE.Color(0x3a3f4a).lerp(new THREE.Color(0x9ca6b8), forgePct / 100)
  mat.color.copy(polishedSteel)
  mat.metalness = 0.72 + (forgePct / 100) * 0.18
  mat.roughness = 0.56 - (forgePct / 100) * 0.24

  if (t < 420) {
    mat.emissive.setHex(0x000000)
    mat.emissiveIntensity = 0
    return
  }
  const c = new THREE.Color()
  let intensity = 0
  if (t < 600) {
    const k = (t - 420) / 180
    c.copy(COL_COLD).lerp(COL_DULL_RED, k)
    intensity = k * 0.55
  } else if (t < 750) {
    const k = (t - 600) / 150
    c.copy(COL_DULL_RED).lerp(COL_CHERRY, k)
    intensity = 0.55 + k * 0.55
  } else if (t < 870) {
    const k = (t - 750) / 120
    c.copy(COL_CHERRY).lerp(COL_ORANGE, k)
    intensity = 1.1 + k * 0.55
  } else if (t < TEMP_OVERHEAT) {
    const k = (t - 870) / (TEMP_OVERHEAT - 870)
    c.copy(COL_ORANGE).lerp(COL_GOLD, k)
    intensity = 1.65 + k * 0.55
  } else {
    const k = Math.min(1, (t - TEMP_OVERHEAT) / (TEMP_MAX - TEMP_OVERHEAT))
    c.copy(COL_GOLD).lerp(COL_WHITE, k)
    intensity = 2.2 + k * 0.75
  }
  mat.emissive.copy(c)
  mat.emissiveIntensity = intensity
}

// ---------- 輔助：計算 d20 讓指定點數面朝向正上方的四元數 ----------

function quatForD20ValueUp(faces: readonly PolyFaceGeom[], value: number): THREE.Quaternion {
  const f = faces.find((x) => x.value === value) ?? faces[0]!
  const up = new THREE.Vector3(0, 1, 0)
  const q = new THREE.Quaternion().setFromUnitVectors(f.normal.clone().normalize(), up)
  // 讓數字朝向鏡頭前方（+Z），觀感端正
  const rotatedV = f.vAxis.clone().applyQuaternion(q)
  rotatedV.y = 0
  if (rotatedV.lengthSq() > 1e-4) {
    rotatedV.normalize()
    const desired = new THREE.Vector3(0, 0, -1)
    const yaw = Math.atan2(
      rotatedV.x * desired.z - rotatedV.z * desired.x,
      rotatedV.x * desired.x + rotatedV.z * desired.z,
    )
    const qYaw = new THREE.Quaternion().setFromAxisAngle(up, -yaw)
    q.premultiply(qYaw)
  }
  return q
}

// ---------- 舞台主建構函數 ----------

export function createSmithingForge3D(
  host: HTMLElement,
  callbacks: SmithingForge3DCallbacks = {},
): SmithingForge3DController {
  const width = Math.max(320, host.clientWidth || 640)
  const height = Math.max(260, host.clientHeight || 420)

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(width, height)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  host.innerHTML = ''
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x120c09)
  scene.fog = new THREE.FogExp2(0x140d09, 0.036)

  const envTex = createLuxuryDiceEnvTexture(renderer)
  scene.environment = envTex

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60)

  // 相機分鏡預設（平滑插值切換，彼此完全獨立構圖不互搶鏡頭！）
  const CAM_PRESETS: Record<SmithingStageCameraMode, { pos: THREE.Vector3; look: THREE.Vector3 }> = {
    heating: { pos: new THREE.Vector3(-5.35, 4.15, 5.65), look: new THREE.Vector3(-5.15, 1.02, 0.08) },
    hammering: { pos: new THREE.Vector3(0.05, 3.85, 4.45), look: new THREE.Vector3(0.0, 1.22, 0.15) },
    quench: { pos: new THREE.Vector3(4.85, 4.05, 4.85), look: new THREE.Vector3(4.85, 0.95, -0.5) },
    dice: { pos: new THREE.Vector3(5.05, 4.25, 4.15), look: new THREE.Vector3(4.95, 0.52, 0.98) },
  }
  let camMode: SmithingStageCameraMode = 'heating'
  const camCurPos = CAM_PRESETS.heating.pos.clone()
  const camCurLook = CAM_PRESETS.heating.look.clone()
  camera.position.copy(camCurPos)
  camera.lookAt(camCurLook)

  // 光源系統：暖環境光 + 側上方聚光 + 爐火動態點光 + 鐵砧擊打閃光點光
  const hemi = new THREE.HemisphereLight(0xffe1b8, 0x261811, 0.72)
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight(0xfff0d4, 1.35)
  keyLight.position.set(2.5, 9.5, 6.2)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(512, 512)
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 24
  keyLight.shadow.camera.left = -9
  keyLight.shadow.camera.right = 9
  keyLight.shadow.camera.top = 7
  keyLight.shadow.camera.bottom = -7
  scene.add(keyLight)

  const furnaceLight = new THREE.PointLight(0xff6b1a, 5.2, 11, 1.5)
  furnaceLight.position.set(-5.0, 1.65, 0.1)
  scene.add(furnaceLight)

  const sparkFlashLight = new THREE.PointLight(0xffe082, 0, 7.5, 1.6)
  sparkFlashLight.position.set(0, 1.8, 0.2)
  scene.add(sparkFlashLight)

  // 共用材質
  const disposables: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj)
    return obj
  }

  const darkStoneMat = track(new THREE.MeshStandardMaterial({ color: 0x35312e, roughness: 0.9, metalness: 0.08 }))
  const brickMat = track(new THREE.MeshStandardMaterial({ color: 0x4b3328, roughness: 0.88, metalness: 0.06 }))
  const oakWoodMat = track(new THREE.MeshStandardMaterial({ color: 0x523420, roughness: 0.78, metalness: 0.05 }))
  const darkWalnutMat = track(new THREE.MeshStandardMaterial({ color: 0x2b1910, roughness: 0.74, metalness: 0.08 }))
  const leatherMat = track(new THREE.MeshStandardMaterial({ color: 0x6c2e1c, roughness: 0.72, metalness: 0.08 }))
  const brassMat = track(new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.34, metalness: 0.82 }))
  const goldTrimMat = track(new THREE.MeshStandardMaterial({ color: 0xe9be62, roughness: 0.28, metalness: 0.86 }))
  const castIronMat = track(new THREE.MeshStandardMaterial({ color: 0x252830, roughness: 0.46, metalness: 0.84 }))
  const anvilFaceMat = track(new THREE.MeshStandardMaterial({ color: 0x4b515c, roughness: 0.34, metalness: 0.88 }))
  const forgeTongsMat = track(new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.5, metalness: 0.85 }))

  // ---------- 1. 厚重工坊底座工作台與石牆背景 ----------
  const benchFloor = new THREE.Mesh(track(new THREE.BoxGeometry(19.5, 0.5, 8.2)), darkStoneMat)
  benchFloor.position.set(0, -0.25, 0)
  benchFloor.receiveShadow = true
  scene.add(benchFloor)

  const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(20.5, 8.0, 0.5)), brickMat)
  backWall.position.set(0, 3.2, -3.5)
  backWall.receiveShadow = true
  scene.add(backWall)

  // ---------- 2. 左區：中世紀石砌鍛造爐 ＋ 脈動炭火 ＋ 可擠壓皮風箱 ----------
  const furnaceGroup = new THREE.Group()
  furnaceGroup.position.set(-5.0, 0, 0)
  scene.add(furnaceGroup)

  const hearthBase = new THREE.Mesh(track(new THREE.BoxGeometry(3.5, 0.9, 2.8)), darkStoneMat)
  hearthBase.position.set(0, 0.45, 0)
  hearthBase.castShadow = true
  hearthBase.receiveShadow = true
  furnaceGroup.add(hearthBase)

  // 爐膛三面矮磚圍牆（前後留口方便鐵胚進出）
  const rimBack = new THREE.Mesh(track(new THREE.BoxGeometry(3.5, 0.85, 0.45)), brickMat)
  rimBack.position.set(0, 1.32, -1.18)
  rimBack.castShadow = true
  const rimLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.62, 2.2)), brickMat)
  rimLeft.position.set(-1.54, 1.2, 0)
  const rimRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.62, 2.2)), brickMat)
  rimRight.position.set(1.54, 1.2, 0)
  const rimFront = new THREE.Mesh(track(new THREE.BoxGeometry(3.5, 0.3, 0.34)), brickMat)
  rimFront.position.set(0, 1.04, 1.23)
  furnaceGroup.add(rimBack, rimLeft, rimRight, rimFront)

  // 爐心炭火床焦黑暗紅底層（讓立體發光炭塊更有層次感！）
  const emberBedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x160b08,
      emissive: new THREE.Color(0x8a1e06),
      emissiveIntensity: 0.72,
      roughness: 0.98,
    }),
  )
  const emberBed = new THREE.Mesh(track(new THREE.BoxGeometry(2.68, 0.14, 1.95)), emberBedMat)
  emberBed.position.set(0, 0.94, 0.04)
  furnaceGroup.add(emberBed)

  // 36 塊立體炭火塊（中心最亮，拉風箱瞬間爆燃）
  interface CoalEntry {
    mesh: THREE.Mesh
    mat: THREE.MeshStandardMaterial
    distFromCore: number
    phase: number
  }
  const coals: CoalEntry[] = []
  const coalGeo = track(new THREE.DodecahedronGeometry(0.19, 0))
  for (let i = 0; i < 36; i++) {
    const cx = ((i % 9) - 4) * 0.28 + (Math.sin(i * 3.7) * 0.08)
    const cz = (Math.floor(i / 9) - 1.5) * 0.38 + (Math.cos(i * 5.1) * 0.08)
    const dist = Math.hypot(cx * 0.9, cz * 1.1)
    const cMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1c1716,
        emissive: new THREE.Color(dist < 0.75 ? 0xff7014 : 0xa82208),
        emissiveIntensity: Math.max(0.2, 1.75 - dist * 0.95),
        roughness: 0.92,
      }),
    )
    const m = new THREE.Mesh(coalGeo, cMat)
    m.position.set(cx, 1.02 + Math.max(0, 0.14 - dist * 0.08), cz)
    m.scale.set(0.8 + (i % 3) * 0.22, 0.55 + (i % 2) * 0.25, 0.8 + ((i + 1) % 3) * 0.18)
    m.rotation.set(i * 0.7, i * 1.3, i * 0.5)
    furnaceGroup.add(m)
    coals.push({ mesh: m, mat: cMat, distFromCore: dist, phase: i * 0.85 })
  }

  // 爐心熱區視覺光圈（幫助玩家直觀對齊哪一段正在最猛火點上）
  const coreRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffb84d,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  const coreRing = new THREE.Mesh(track(new THREE.RingGeometry(0.42, 0.56, 28)), coreRingMat)
  coreRing.rotation.x = -Math.PI / 2
  coreRing.position.set(0, 1.15, 0.06)
  furnaceGroup.add(coreRing)

  // 皮革風箱（位在熔爐左後方，可點擊或按空白鍵拉動）
  const bellowsGroup = new THREE.Group()
  bellowsGroup.position.set(-2.35, 1.05, 0.1)
  bellowsGroup.rotation.y = 0.2
  furnaceGroup.add(bellowsGroup)

  const bellowsBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.1, 0.95)), oakWoodMat)
  const bellowsNozzle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.14, 0.7, 10)), brassMat)
  bellowsNozzle.rotation.z = Math.PI / 2
  bellowsNozzle.position.set(0.75, 0.12, 0)
  const bellowsBag = new THREE.Mesh(track(new THREE.BoxGeometry(0.98, 0.42, 0.82)), leatherMat)
  bellowsBag.position.set(-0.02, 0.26, 0)
  const bellowsTopPivot = new THREE.Group()
  bellowsTopPivot.position.set(0.54, 0.48, 0)
  const bellowsTop = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 0.1, 0.96)), oakWoodMat)
  bellowsTop.position.set(-0.56, 0, 0)
  const bellowsHandle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.045, 0.45, 8)), brassMat)
  bellowsHandle.rotation.z = Math.PI / 2
  bellowsHandle.position.set(-1.32, 0.02, 0)
  bellowsTopPivot.add(bellowsTop, bellowsHandle)
  bellowsGroup.add(bellowsBase, bellowsNozzle, bellowsBag, bellowsTopPivot)

  // ---------- 3. 中區：厚重橡木墩 ＋ 黑鐵雙角大鐵砧 ＋ 節拍瞄準環 ＋ 鍛造鐵錘 ----------
  const anvilGroup = new THREE.Group()
  anvilGroup.position.set(0, 0, 0.15)
  scene.add(anvilGroup)

  // 圓形橡木砧墩 ＋ 兩道鐵箍
  const stump = new THREE.Mesh(track(new THREE.CylinderGeometry(1.02, 1.14, 0.82, 18)), oakWoodMat)
  stump.position.set(0, 0.41, 0)
  stump.castShadow = true
  stump.receiveShadow = true
  anvilGroup.add(stump)
  for (const hy of [0.22, 0.64]) {
    const band = new THREE.Mesh(track(new THREE.CylinderGeometry(1.07, 1.09, 0.08, 18)), castIronMat)
    band.position.set(0, hy, 0)
    anvilGroup.add(band)
  }

  // 雙角大鐵砧本體
  const anvilFoot = new THREE.Mesh(track(new THREE.BoxGeometry(2.15, 0.18, 0.92)), castIronMat)
  anvilFoot.position.set(0, 0.91, 0)
  const anvilWaist = new THREE.Mesh(track(new THREE.BoxGeometry(1.55, 0.34, 0.64)), castIronMat)
  anvilWaist.position.set(0, 1.15, 0)
  const anvilFace = new THREE.Mesh(track(new THREE.BoxGeometry(2.75, 0.24, 0.96)), anvilFaceMat)
  anvilFace.position.set(0, 1.44, 0)
  anvilFace.castShadow = true
  anvilFace.receiveShadow = true
  // 尖錐砧角（Horn）
  const anvilHorn = new THREE.Mesh(track(new THREE.ConeGeometry(0.32, 1.15, 14)), castIronMat)
  anvilHorn.rotation.z = Math.PI / 2
  anvilHorn.position.set(-1.85, 1.44, 0)
  // 尾角（Heel）
  const anvilHeel = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 0.18, 0.68)), castIronMat)
  anvilHeel.position.set(1.58, 1.47, 0)
  anvilGroup.add(anvilFoot, anvilWaist, anvilFace, anvilHorn, anvilHeel)

  // 落點瞄準內圈 ＋ 節拍收縮外圈（僅在打鐵階段顯示）
  const reticleGroup = new THREE.Group()
  reticleGroup.position.set(0, 1.68, 0)
  anvilGroup.add(reticleGroup)

  const innerRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  const innerRing = new THREE.Mesh(track(new THREE.RingGeometry(0.18, 0.23, 28)), innerRingMat)
  innerRing.rotation.x = -Math.PI / 2
  reticleGroup.add(innerRing)

  const pulseRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff9b38,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  const pulseRing = new THREE.Mesh(track(new THREE.RingGeometry(0.2, 0.25, 28)), pulseRingMat)
  pulseRing.rotation.x = -Math.PI / 2
  reticleGroup.add(pulseRing)

  // 鍛造鐵錘
  const hammerPivot = new THREE.Group()
  hammerPivot.position.set(0, 2.38, 1.25)
  anvilGroup.add(hammerPivot)

  const hammerHandle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.068, 1.55, 10)), oakWoodMat)
  hammerHandle.rotation.x = Math.PI / 2
  hammerHandle.position.set(0, 0, -0.58)
  const hammerHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.56, 0.34)), castIronMat)
  hammerHead.position.set(0, -0.06, -1.25)
  hammerHead.castShadow = true
  const hammerCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.34, 0.08, 0.36)), anvilFaceMat)
  hammerCap.position.set(0, -0.35, -1.25)
  hammerPivot.add(hammerHandle, hammerHead, hammerCap)

  // ---------- 4. 可動態變形＆ 5 段獨立黑體發光的 3D 鐵胚（加鐵鉗） ----------
  const workpieceRoot = new THREE.Group()
  scene.add(workpieceRoot)

  const workpieceFlipPivot = new THREE.Group()
  workpieceRoot.add(workpieceFlipPivot)

  const segMeshes: THREE.Mesh[] = []
  const segMats: THREE.MeshStandardMaterial[] = []
  const segHitTargets: THREE.Mesh[] = []

  // 5 段鐵胚無縫銜接（單段寬 0.47 覆蓋 0.45 間距，形成連貫一體的發光金屬坯！）
  const SEG_SPACING = 0.45
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: 0x3a3f4a,
        roughness: 0.52,
        metalness: 0.78,
      }),
    )
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.47, 0.16, 0.35)), mat)
    mesh.position.set((i - 2) * SEG_SPACING, 0, 0)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.segmentIndex = i
    workpieceFlipPivot.add(mesh)
    segMeshes.push(mesh)
    segMats.push(mat)

    // 稍寬一點的透明點擊感應盒，方便滑鼠絲滑點中每一段
    const hitBox = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.46, 0.48, 0.92)),
      track(new THREE.MeshBasicMaterial({ visible: false })),
    )
    hitBox.position.set((i - 2) * SEG_SPACING, 0.1, 0)
    hitBox.userData.segmentIndex = i
    workpieceFlipPivot.add(hitBox)
    segHitTargets.push(hitBox)
  }

  // 夾住鐵胚左端的長柄鐵鉗（Tongs）
  const tongsGroup = new THREE.Group()
  tongsGroup.position.set(-1.18, 0, 0)
  const jawTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.05, 0.18)), forgeTongsMat)
  jawTop.position.set(0.08, 0.08, 0)
  const jawBot = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.05, 0.18)), forgeTongsMat)
  jawBot.position.set(0.08, -0.08, 0)
  const reinA = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.032, 1.55, 8)), forgeTongsMat)
  reinA.rotation.z = Math.PI / 2
  reinA.position.set(-0.78, 0, 0.07)
  const reinB = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.032, 1.55, 8)), forgeTongsMat)
  reinB.rotation.z = Math.PI / 2
  reinB.position.set(-0.78, 0, -0.07)
  tongsGroup.add(jawTop, jawBot, reinA, reinB)
  workpieceFlipPivot.add(tongsGroup)

  let curShape: SmithingWorkpieceShape = 'blade'
  function applyShapeProfile(shape: SmithingWorkpieceShape, frontForge: readonly number[], backForge: readonly number[]) {
    curShape = shape
    for (let i = 0; i < SMITHING_SEGMENTS; i++) {
      const f = ((frontForge[i] ?? 0) + (backForge[i] ?? 0)) / 200 // 0..1 鍛打成型度
      const m = segMeshes[i]!
      if (shape === 'blade') {
        // 劍胚：越往尖端（右端 i=4）越收窄；鍛打後變得更薄更修長
        const taper = i === 4 ? 0.62 : i === 3 ? 0.84 : i === 0 ? 0.72 : 1.0
        m.scale.set(1.0 + f * 0.08, 1.0 - f * 0.42, taper * (0.85 + f * 0.18))
      } else if (shape === 'axe') {
        // 斧錘胚：頭重尾輕，右半段寬厚扇開
        const headW = i >= 3 ? 1.55 + f * 0.38 : i === 2 ? 1.1 : 0.65
        m.scale.set(1.02, 1.15 - f * 0.32, headW)
      } else if (shape === 'spear') {
        // 槍戟胚：纖細尖銳
        const spearTaper = i === 4 ? 0.42 : i === 3 ? 0.68 : i === 2 ? 0.82 : 0.56
        m.scale.set(1.08 + f * 0.1, 0.9 - f * 0.36, spearTaper)
      } else {
        // 甲片／盾胚：寬闊圓潤護板，越打越平整弧挺
        const plateW = i === 0 || i === 4 ? 1.35 : 1.72
        m.scale.set(1.03, 0.92 - f * 0.35, plateW + f * 0.18)
      }
    }
  }

  // ---------- 5. 右區：橡木鐵箍淬火水桶 ＋ 皮革命運骰盤 ----------
  const quenchGroup = new THREE.Group()
  quenchGroup.position.set(4.85, 0, -0.55)
  scene.add(quenchGroup)

  const bucketBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.76, 0.64, 1.12, 18, 1, true)), oakWoodMat)
  bucketBody.position.set(0, 0.56, 0)
  bucketBody.castShadow = true
  const bucketInner = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.72, 0.61, 1.06, 18, 1, true)),
    track(new THREE.MeshStandardMaterial({ color: 0x332014, roughness: 0.9, side: THREE.BackSide })),
  )
  bucketInner.position.set(0, 0.56, 0)
  const bucketWater = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.71, 20)),
    track(new THREE.MeshStandardMaterial({ color: 0x1e4c62, roughness: 0.12, metalness: 0.25, emissive: 0x0b2533, emissiveIntensity: 0.5 })),
  )
  bucketWater.rotation.x = -Math.PI / 2
  bucketWater.position.set(0, 0.98, 0)
  quenchGroup.add(bucketBody, bucketInner, bucketWater)
  for (const by of [0.24, 0.88]) {
    const hoop = new THREE.Mesh(track(new THREE.TorusGeometry(by > 0.5 ? 0.74 : 0.68, 0.032, 8, 24)), castIronMat)
    hoop.rotation.x = Math.PI / 2
    hoop.position.set(0, by, 0)
    quenchGroup.add(hoop)
  }

  // 右前方：皮革命運骰盤
  const trayGroup = new THREE.Group()
  trayGroup.position.set(4.95, 0.04, 0.98)
  scene.add(trayGroup)

  const trayFloor = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.38, 1.46, 0.12, 8)),
    track(new THREE.MeshStandardMaterial({ color: 0x3a1814, roughness: 0.88, metalness: 0.04 })),
  )
  trayFloor.receiveShadow = true
  const trayRim = new THREE.Mesh(track(new THREE.TorusGeometry(1.38, 0.11, 8, 8)), darkWalnutMat)
  trayRim.rotation.x = Math.PI / 2
  trayRim.position.y = 0.12
  const trayTrim = new THREE.Mesh(track(new THREE.TorusGeometry(1.36, 0.032, 8, 8)), goldTrimMat)
  trayTrim.rotation.x = Math.PI / 2
  trayTrim.position.y = 0.21
  trayGroup.add(trayFloor, trayRim, trayTrim)

  // ---------- 6. 雙開胡桃木雕花閘門轉場 ----------
  const shutters: TableShutterRig = buildTableShutters(19.0, 7.6, oakWoodMat, darkWalnutMat, brassMat, goldTrimMat)
  shutters.root.position.set(0, 1.2, 0)
  shutters.setClosed(1)
  scene.add(shutters.root)

  // ---------- 7. 物理粒子系統（打鐵飛濺大火花 ＋ 爐膛飄升余燼 ＋ 淬火白霧） ----------
  interface SparkParticle {
    mesh: THREE.Mesh
    vel: THREE.Vector3
    life: number
    maxLife: number
    bounceY: number
    kind: 'spark' | 'ember' | 'steam'
  }
  const particles: SparkParticle[] = []
  const sparkGeo = track(new THREE.BoxGeometry(0.032, 0.032, 0.16))
  const emberGeo = track(new THREE.SphereGeometry(0.026, 6, 6))
  const steamGeo = track(new THREE.SphereGeometry(0.22, 8, 8))

  function spawnHammerSparks(origin: THREE.Vector3, count: number, quality: HammerHitQuality) {
    const colorPool =
      quality === 'perfect'
        ? [0xfffbe0, 0xffe46b, 0xffae2e, 0xff7b1c]
        : quality === 'good'
          ? [0xffd86b, 0xff8d24, 0xff5a18]
          : quality === 'overstrike' || quality === 'broken'
            ? [0xff4b3a, 0xd62418, 0xff9a44]
            : [0xd94518, 0x8f220e]

    const speedBoost = quality === 'perfect' ? 1.45 : quality === 'broken' ? 1.75 : quality === 'good' ? 1.0 : 0.62
    const sizeScale = quality === 'perfect' ? 1.35 : quality === 'broken' ? 1.55 : quality === 'good' ? 0.95 : 0.65

    for (let i = 0; i < count; i++) {
      const col = colorPool[i % colorPool.length]!
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1 })
      const mesh = new THREE.Mesh(sparkGeo, mat)
      mesh.position.copy(origin)
      mesh.scale.setScalar(sizeScale * (0.65 + Math.random() * 0.7))
      const angle = Math.random() * Math.PI * 2
      const horiz = (1.6 + Math.random() * 3.8) * speedBoost
      const up = (2.1 + Math.random() * 3.6) * speedBoost
      scene.add(mesh)
      particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * horiz, up, Math.sin(angle) * horiz),
        life: 0,
        maxLife: (0.42 + Math.random() * 0.45) * (quality === 'perfect' ? 1.25 : 0.9),
        bounceY: 1.58,
        kind: 'spark',
      })
    }
  }

  function spawnFurnaceEmber(burst = false) {
    if (particles.length > 90) return
    const mat = new THREE.MeshBasicMaterial({
      color: burst ? 0xffe27a : 0xff7b1c,
      transparent: true,
      opacity: 0.9,
    })
    const mesh = new THREE.Mesh(emberGeo, mat)
    mesh.scale.setScalar((burst ? 1.1 : 0.72) * (0.65 + Math.random() * 0.7))
    mesh.position.set(
      -5.0 + (Math.random() - 0.5) * 1.6,
      1.12 + Math.random() * 0.22,
      (Math.random() - 0.5) * 0.95,
    )
    scene.add(mesh)
    particles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * (burst ? 1.6 : 0.65), (burst ? 2.4 : 1.05) + Math.random() * 1.1, (Math.random() - 0.5) * 0.65),
      life: 0,
      maxLife: 0.65 + Math.random() * 0.55,
      bounceY: -10,
      kind: 'ember',
    })
  }

  function spawnSteamCloud() {
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xeef5fa,
        roughness: 1,
        metalness: 0,
        transparent: true,
        opacity: 0.72,
      })
      const mesh = new THREE.Mesh(steamGeo, mat)
      mesh.position.set(
        4.85 + (Math.random() - 0.5) * 0.65,
        1.04 + Math.random() * 0.15,
        -0.55 + (Math.random() - 0.5) * 0.65,
      )
      mesh.scale.setScalar(0.55 + Math.random() * 0.55)
      scene.add(mesh)
      particles.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.1 + Math.random() * 1.35, (Math.random() - 0.5) * 0.9),
        life: 0,
        maxLife: 0.95 + Math.random() * 0.65,
        bounceY: -10,
        kind: 'steam',
      })
    }
  }

  // ---------- 8. 3D 豪華 d20 骰子投擲管理 ----------
  const d20Poly = extractStandardPolyFaces(20, 0.54)
  disposables.push(d20Poly.baseGeometry, d20Poly.edgeGeometry)
  const diceTplCache = new Map<DiceSkinId, LuxuryDieVisualTemplate>()
  let activeDiceMeshes: {
    visual: ClonedDieVisual
    ring: THREE.Mesh
    startPos: THREE.Vector3
    endPos: THREE.Vector3
    targetQuat: THREE.Quaternion
    spinAxis: THREE.Vector3
    spinSpeed: number
    chosen: boolean
  }[] = []
  let diceAnimT = 1
  let diceStartTime = 0
  let diceResolve: (() => void) | null = null

  function getDiceTemplate(skin: DiceSkinId): LuxuryDieVisualTemplate {
    let tpl = diceTplCache.get(skin)
    if (!tpl) {
      tpl = buildLuxuryDieVisualTemplate(d20Poly.faces, 20, 0.54, skin, d20Poly.baseGeometry, d20Poly.edgeGeometry)
      diceTplCache.set(skin, tpl)
    }
    return tpl
  }

  function clearDice() {
    for (const d of activeDiceMeshes) {
      trayGroup.remove(d.visual.root)
      trayGroup.remove(d.ring)
      d.visual.dispose()
      ;(d.ring.material as THREE.Material).dispose()
      d.ring.geometry.dispose()
    }
    activeDiceMeshes = []
  }

  function rollOutcomeDice(naturals: readonly number[], skinId: DiceSkinId, chosenIndex: number): Promise<void> {
    clearDice()
    const tpl = getDiceTemplate(skinId)
    playAttackDiceThrow(naturals.length)

    const offsets = naturals.length === 2 ? [-0.62, 0.62] : [0]
    for (let i = 0; i < naturals.length; i++) {
      const val = naturals[i]!
      const visual = instantiateLuxuryDie(tpl)
      const startPos = new THREE.Vector3(offsets[i]! * 1.4 - 0.5, 3.2 + i * 0.35, -1.2)
      const endPos = new THREE.Vector3(offsets[i]!, 0.54, i === 0 ? 0.08 : -0.06)
      visual.root.position.copy(startPos)
      trayGroup.add(visual.root)

      const ringGeo = new THREE.RingGeometry(0.56, 0.68, 28)
      const ringMat = new THREE.MeshBasicMaterial({
        color: i === chosenIndex ? 0xffdf6b : 0x777777,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      })
      const ring = new THREE.Mesh(ringGeo, ringMat)
      ring.rotation.x = -Math.PI / 2
      ring.position.set(endPos.x, 0.09, endPos.z)
      trayGroup.add(ring)

      activeDiceMeshes.push({
        visual,
        ring,
        startPos,
        endPos,
        targetQuat: quatForD20ValueUp(d20Poly.faces, val),
        spinAxis: new THREE.Vector3(0.7 + i * 0.4, 1.0, 0.5 - i * 0.3).normalize(),
        spinSpeed: 13 + i * 2.5,
        chosen: i === chosenIndex,
      })
    }

    diceAnimT = 0
    diceStartTime = performance.now()
    return new Promise((resolve) => {
      diceResolve = resolve
      setTimeout(() => {
        playAttackDiceTableHit(0.95, 'obsidian', 0)
        if (naturals.length === 2) setTimeout(() => playAttackDiceClack(0.75, 0.2), 95)
      }, 310)
      setTimeout(() => {
        playAttackDiceTableHit(0.55, 'obsidian', 0.1)
      }, 610)
      // 低幀率環境兜底，確保 1.35 秒後必然定格並結算不卡住
      setTimeout(() => {
        if (diceResolve) {
          diceAnimT = 1
          for (const d of activeDiceMeshes) {
            d.visual.root.position.copy(d.endPos)
            d.visual.root.quaternion.copy(d.targetQuat)
            ;(d.ring.material as THREE.MeshBasicMaterial).opacity = d.chosen ? 0.92 : 0.28
            if (!d.chosen && activeDiceMeshes.length === 2) {
              for (const fe of d.visual.fadeEntries) {
                fe.mat.transparent = true
                fe.mat.opacity = fe.baseOpacity * 0.42
              }
            }
          }
          const fn = diceResolve
          diceResolve = null
          fn()
        }
      }, 1350)
    })
  }

  // ---------- 9. 互動與動畫狀態 ----------
  let shutterTarget = 1
  let shutterVal = 1
  let shutterResolve: (() => void) | null = null

  let bellowsAnim = 0
  let bellowsPowerLive = 0
  let hammerSwing = 0 // 0 = 待機，>0 正在揮落/回彈
  let hammerTargetX = 0
  let flipCurrentAngle = 0
  let flipTargetAngle = 0
  let flipLift = 0
  let shakeAmp = 0
  let quenchAnim = 0 // 0=不在淬火, >0 正在浸入水桶
  let inFurnaceLive = true
  let forgeOffsetLive = 0
  let chargePowerLive = 0
  let isChargingLive = false
  let lastSwingFromAngle = -0.35
  let emberTimer = 0
  let overheatSparkRate = 0

  // 滑鼠射線檢測（打鐵選段＆長按起錘蓄力／鬆開落錘、燒鐵拖曳位置、點風箱鼓風）
  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  let draggingForge = false
  let chargingPointer = false
  let dragStartX = 0
  let dragStartOffset = 0

  function updatePointer(ev: PointerEvent) {
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    pointer.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
  }

  function onPointerMove(ev: PointerEvent) {
    updatePointer(ev)
    if (draggingForge && camMode === 'heating') {
      const dx = (ev.clientX - dragStartX) / 85
      const next = Math.max(-2, Math.min(2, dragStartOffset + dx))
      callbacks.onForgeDragOffset?.(next)
      return
    }
    if (camMode === 'hammering') {
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(segHitTargets, false)
      if (hits.length > 0) {
        const seg = hits[0]!.object.userData.segmentIndex as number
        callbacks.onSegmentHover?.(seg)
      }
    }
  }

  function onPointerDown(ev: PointerEvent) {
    if (ev.button !== 0) return
    updatePointer(ev)
    raycaster.setFromCamera(pointer, camera)
    if (camMode === 'heating') {
      const bHits = raycaster.intersectObjects(bellowsGroup.children, true)
      if (bHits.length > 0) {
        callbacks.onBellowsClick?.()
        return
      }
      draggingForge = true
      dragStartX = ev.clientX
      dragStartOffset = forgeOffsetLive
    } else if (camMode === 'hammering') {
      chargingPointer = true
      const hits = raycaster.intersectObjects(segHitTargets, false)
      if (hits.length > 0) {
        const seg = hits[0]!.object.userData.segmentIndex as number
        callbacks.onSegmentHover?.(seg)
        callbacks.onChargeStart?.(seg)
      } else {
        // 點在鐵砧周邊也可直接對當前選中段開始長按起錘蓄力
        callbacks.onChargeStart?.(-1)
      }
    }
  }

  function onPointerUp() {
    draggingForge = false
    if (chargingPointer) {
      chargingPointer = false
      callbacks.onChargeRelease?.()
    }
  }

  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointerup', onPointerUp)

  // ---------- 10. 主渲染循環 ----------
  let disposed = false
  let rafId = 0
  let lastNow = performance.now()
  let elapsed = 0

  function animate(now: number) {
    if (disposed) return
    rafId = requestAnimationFrame(animate)
    const rawDt = Math.min(0.25, Math.max(0.001, (now - lastNow) / 1000))
    const dt = Math.min(0.05, rawDt)
    lastNow = now
    elapsed += rawDt

    // 1. 雙開胡桃木閘門動畫（使用 rawDt，低幀率裝置也能準時在 0.45 秒拉開！）
    if (Math.abs(shutterVal - shutterTarget) > 0.003) {
      const dir = shutterTarget > shutterVal ? 1 : -1
      shutterVal = Math.max(0, Math.min(1, shutterVal + dir * rawDt * 2.4))
      shutters.setClosed(shutterVal)
      if (Math.abs(shutterVal - shutterTarget) <= 0.004 && shutterResolve) {
        const fn = shutterResolve
        shutterResolve = null
        fn()
      }
    }

    // 2. 相機平滑運鏡 ＋ 敲擊微震（使用 rawDt 確保低幀率下鏡頭切換不掉隊）
    const preset = CAM_PRESETS[camMode]
    const camLerp = 1 - Math.exp(-rawDt * 7.8)
    camCurPos.lerp(preset.pos, camLerp)
    camCurLook.lerp(preset.look, camLerp)
    if (shakeAmp > 0.001) {
      camera.position.set(
        camCurPos.x + (Math.random() - 0.5) * shakeAmp,
        camCurPos.y + (Math.random() - 0.5) * shakeAmp,
        camCurPos.z + (Math.random() - 0.5) * shakeAmp * 0.5,
      )
      shakeAmp = Math.max(0, shakeAmp - dt * 0.65)
    } else {
      camera.position.copy(camCurPos)
    }
    camera.lookAt(camCurLook)

    // 3. 炭火與風箱動態
    const pulse = 0.88 + Math.sin(elapsed * 7.5) * 0.12
    furnaceLight.intensity = (4.2 + bellowsPowerLive * 5.8) * pulse
    emberBedMat.emissiveIntensity = (1.15 + bellowsPowerLive * 1.45) * pulse
    for (const c of coals) {
      const localPulse = 0.85 + Math.sin(elapsed * 6.2 + c.phase) * 0.15
      const boost = Math.max(0, 1 - c.distFromCore * 0.55) * (1.2 + bellowsPowerLive * 2.1)
      c.mat.emissiveIntensity = (0.28 + boost) * localPulse
    }

    // 風箱鼓動上板
    if (bellowsAnim > 0) {
      bellowsAnim = Math.max(0, bellowsAnim - dt * 2.8)
    }
    const squeeze = Math.sin(bellowsAnim * Math.PI)
    bellowsTopPivot.rotation.z = -0.18 + squeeze * 0.34
    bellowsBag.scale.y = 1.0 - squeeze * 0.42
    bellowsBag.position.y = 0.26 - squeeze * 0.08

    // 爐火零星上升火星
    emberTimer += dt * (1 + bellowsPowerLive * 4.5 + overheatSparkRate * 6)
    if (emberTimer > 0.14) {
      emberTimer = 0
      spawnFurnaceEmber(bellowsPowerLive > 0.45 || overheatSparkRate > 0.4)
    }

    // 4. 鐵胚位置平滑過渡（爐內 vs 鐵砧 vs 淬火桶）
    const wpTarget = quenchAnim > 0
      ? new THREE.Vector3(4.85, 1.38 - Math.sin(Math.min(1, quenchAnim) * Math.PI) * 0.55, -0.55)
      : inFurnaceLive
        ? new THREE.Vector3(-5.0 + forgeOffsetLive * SEG_SPACING, 1.26, 0.08)
        : new THREE.Vector3(0, 1.66 + flipLift, 0.15)
    workpieceRoot.position.lerp(wpTarget, 1 - Math.exp(-dt * 11))

    // 鐵胚翻面旋轉
    flipCurrentAngle += (flipTargetAngle - flipCurrentAngle) * (1 - Math.exp(-dt * 12))
    flipLift = Math.max(0, flipLift - dt * 1.6)
    workpieceFlipPivot.rotation.x = flipCurrentAngle
    // 淬火時稍微斜插進水桶
    const targetTiltZ = quenchAnim > 0 ? -0.62 : 0
    workpieceRoot.rotation.z += (targetTiltZ - workpieceRoot.rotation.z) * (1 - Math.exp(-dt * 8))

    // 5. 打鐵瞄準與長按起錘蓄力光環
    reticleGroup.visible = !inFurnaceLive && camMode === 'hammering'
    if (reticleGroup.visible) {
      reticleGroup.position.x += (hammerTargetX - reticleGroup.position.x) * (1 - Math.exp(-dt * 18))
      if (isChargingLive) {
        // 長按起錘時，外環隨蓄力穩穩收束聚焦並由暗紅轉金亮！
        const ringScale = 2.15 - chargePowerLive * 1.15
        pulseRing.scale.setScalar(ringScale)
        const isFull = chargePowerLive >= 0.82
        const isMid = chargePowerLive >= 0.45
        pulseRingMat.color.setHex(isFull ? 0xfff27d : isMid ? 0xffa638 : 0xe0523c)
        pulseRingMat.opacity = isFull ? 0.98 : 0.78
        innerRingMat.color.setHex(isFull ? 0xffffff : 0xffe082)
      } else {
        const breathe = 1.18 + Math.sin(elapsed * 3.4) * 0.08
        pulseRing.scale.setScalar(breathe)
        pulseRingMat.color.setHex(0xd99b43)
        pulseRingMat.opacity = 0.42
        innerRingMat.color.setHex(0xffe082)
      }
    }

    // 6. 鍛造鐵錘《天國拯救 2》式長按高舉蓄力 → 鬆手重砸落下
    hammerPivot.visible = camMode === 'hammering'
    if (hammerPivot.visible) {
      hammerPivot.position.x += (hammerTargetX - hammerPivot.position.x) * (1 - Math.exp(-dt * 18))
      if (hammerSwing > 0) {
        hammerSwing = Math.max(0, hammerSwing - dt * 5.0)
        // 從剛才起錘的高點狠狠砸向鐵砧（+0.64）再回彈至待機位（-0.18）
        const t = 1 - hammerSwing
        const startAng = lastSwingFromAngle
        const rot = t < 0.32
          ? startAng + (t / 0.32) * (0.64 - startAng)
          : 0.64 - ((t - 0.32) / 0.68) * (0.64 - (-0.18))
        hammerPivot.rotation.x = rot
      } else if (isChargingLive) {
        // 隨長按蓄力平滑高高舉起鐵錘（-0.18 -> -1.08），蓄滿時微震蓄勢！
        const targetLift = -0.18 - chargePowerLive * 0.9
        const tremor = chargePowerLive >= 0.82 ? Math.sin(elapsed * 42) * 0.018 : 0
        hammerPivot.rotation.x += (targetLift + tremor - hammerPivot.rotation.x) * (1 - Math.exp(-dt * 16))
        lastSwingFromAngle = hammerPivot.rotation.x
      } else {
        // 待機沉穩呼吸
        const idleBob = Math.sin(elapsed * 2.4) * 0.035
        const targetIdle = -0.18 + idleBob
        hammerPivot.rotation.x += (targetIdle - hammerPivot.rotation.x) * (1 - Math.exp(-dt * 10))
        lastSwingFromAngle = hammerPivot.rotation.x
      }
    }

    // 擊打閃光衰減
    if (sparkFlashLight.intensity > 0.05) {
      sparkFlashLight.intensity *= Math.exp(-dt * 16)
    } else {
      sparkFlashLight.intensity = 0
    }

    // 7. 粒子物理步進
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]!
      p.life += dt
      if (p.life >= p.maxLife) {
        scene.remove(p.mesh)
        ;(p.mesh.material as THREE.Material).dispose()
        particles.splice(i, 1)
        continue
      }
      const ratio = p.life / p.maxLife
      if (p.kind === 'spark') {
        p.vel.y -= 13.5 * dt
        p.mesh.position.addScaledVector(p.vel, dt)
        // 鐵砧台面彈性反彈
        if (p.mesh.position.y < p.bounceY && p.vel.y < 0 && Math.abs(p.mesh.position.x) < 1.8) {
          p.mesh.position.y = p.bounceY
          p.vel.y = -p.vel.y * 0.42
          p.vel.x *= 0.78
          p.vel.z *= 0.78
        }
        // 火花方向朝向速度向量拉出軌跡感
        if (p.vel.lengthSq() > 0.01) {
          p.mesh.lookAt(p.mesh.position.clone().add(p.vel))
        }
        ;(p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - ratio * ratio)
      } else if (p.kind === 'ember') {
        p.mesh.position.addScaledVector(p.vel, dt)
        p.vel.x += Math.sin(elapsed * 9 + i) * dt * 0.5
        ;(p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - ratio)
      } else {
        // 淬火白霧蒸騰膨脹消散
        p.mesh.position.addScaledVector(p.vel, dt)
        p.vel.multiplyScalar(0.97)
        p.mesh.scale.addScalar(dt * 1.15)
        ;(p.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, (1 - ratio) * 0.65)
      }
    }

    // 8. 3D d20 骰子投擲翻滾定格動畫（牆鐘時間驅動，固定 1.15 秒準時定格）
    if (diceAnimT < 1 && activeDiceMeshes.length > 0) {
      diceAnimT = Math.min(1, (now - diceStartTime) / 1150)
      const ease = 1 - Math.pow(1 - diceAnimT, 3)
      // 兩段重力拋物彈跳弧線
      const bounce =
        diceAnimT < 0.52
          ? Math.sin((diceAnimT / 0.52) * Math.PI) * 1.65
          : diceAnimT < 0.82
            ? Math.sin(((diceAnimT - 0.52) / 0.3) * Math.PI) * 0.42
            : Math.sin(((diceAnimT - 0.82) / 0.18) * Math.PI) * 0.1

      for (const d of activeDiceMeshes) {
        d.visual.root.position.lerpVectors(d.startPos, d.endPos, ease)
        d.visual.root.position.y = d.endPos.y + bounce + (1 - ease) * 1.2
        if (diceAnimT < 0.78) {
          d.visual.root.rotateOnAxis(d.spinAxis, d.spinSpeed * dt * (1 - diceAnimT * 0.6))
        } else {
          d.visual.root.quaternion.slerp(d.targetQuat, 1 - Math.exp(-dt * 14))
        }
        const rm = d.ring.material as THREE.MeshBasicMaterial
        rm.opacity = diceAnimT > 0.75 ? ((diceAnimT - 0.75) / 0.25) * (d.chosen ? 0.92 : 0.28) : 0
      }

      if (diceAnimT >= 1) {
        for (const d of activeDiceMeshes) {
          d.visual.root.position.copy(d.endPos)
          d.visual.root.quaternion.copy(d.targetQuat)
          // 雙骰時讓未生效的那顆稍微暗淡，突顯生效的那一顆！
          if (!d.chosen && activeDiceMeshes.length === 2) {
            for (const fe of d.visual.fadeEntries) {
              fe.mat.transparent = true
              fe.mat.opacity = fe.baseOpacity * 0.42
            }
          }
        }
        playAttackDiceSettle(true, activeDiceMeshes.length)
        if (diceResolve) {
          const fn = diceResolve
          diceResolve = null
          fn()
        }
      }
    }

    renderer.render(scene, camera)
  }

  rafId = requestAnimationFrame(animate)

  return {
    openShutters: () =>
      new Promise((resolve) => {
        shutterTarget = 0
        if (shutterVal <= 0.005) resolve()
        else shutterResolve = resolve
      }),
    closeShutters: () =>
      new Promise((resolve) => {
        shutterTarget = 1
        if (shutterVal >= 0.995) resolve()
        else shutterResolve = resolve
      }),
    setCameraMode: (mode) => {
      camMode = mode
    },
    setWorkpieceShape: (shape) => {
      applyShapeProfile(shape, [0, 0, 0, 0, 0], [0, 0, 0, 0, 0])
    },
    syncWorkpieceState: (opts) => {
      inFurnaceLive = opts.inFurnace
      forgeOffsetLive = opts.forgeOffset
      bellowsPowerLive = opts.bellowsPower
      chargePowerLive = opts.chargePower
      isChargingLive = opts.isCharging
      hammerTargetX = (opts.targetSeg - 2) * SEG_SPACING
      let overCnt = 0
      for (let i = 0; i < SMITHING_SEGMENTS; i++) {
        const temp = opts.temps[i] ?? TEMP_AMBIENT
        if (temp > TEMP_OVERHEAT) overCnt++
        const fAvg = opts.segForge[i] ?? 0
        applyTempToMaterial(segMats[i]!, temp, fAvg)
        // 斷刃時讓左右兩半視覺上裂開歪斜，強化斷掉反饋
        const m = segMeshes[i]!
        if (opts.broken) {
          const splitDir = i < 2 ? -1 : 1
          m.position.set((i - 2) * SEG_SPACING + splitDir * 0.14, splitDir * 0.03, splitDir * 0.08)
          m.rotation.z = splitDir * 0.18
        } else {
          m.position.set((i - 2) * SEG_SPACING, 0, 0)
          m.rotation.z = 0
        }
      }
      overheatSparkRate = overCnt / SMITHING_SEGMENTS
      applyShapeProfile(curShape, opts.segForge, opts.segForge)
    },
    triggerBellowsPulse: () => {
      bellowsAnim = 1
      playBellowsSfx()
      for (let i = 0; i < 4; i++) spawnFurnaceEmber(true)
    },
    playHammerStrike: (seg, quality, sparkCount) => {
      const clampedSeg = Math.max(0, Math.min(SMITHING_SEGMENTS - 1, seg))
      hammerTargetX = (clampedSeg - 2) * SEG_SPACING
      hammerSwing = 1
      shakeAmp = quality === 'broken' ? 0.42 : quality === 'perfect' ? 0.18 : quality === 'overstrike' ? 0.22 : quality === 'good' ? 0.09 : 0.04
      sparkFlashLight.position.set(hammerTargetX, 1.85, 0.22)
      sparkFlashLight.color.setHex(
        quality === 'perfect' ? 0xfff099
          : quality === 'good' ? 0xff9b38
            : quality === 'overstrike' || quality === 'broken' ? 0xff3b28
              : 0xb83812,
      )
      sparkFlashLight.intensity = quality === 'broken' ? 14 : quality === 'perfect' ? 11 : quality === 'good' ? 5.5 : 2.5
      const origin = new THREE.Vector3(hammerTargetX, 1.72, 0.15)
      spawnHammerSparks(origin, sparkCount, quality)
      playAnvilStrikeSfx(quality)
    },
    playBreakOrExplodeFx: (kind) => {
      shakeAmp = kind === 'exploded' ? 0.55 : 0.42
      const origin = kind === 'exploded' ? new THREE.Vector3(4.95, 0.9, 0.98) : new THREE.Vector3(0, 1.72, 0.15)
      sparkFlashLight.position.copy(origin)
      sparkFlashLight.color.setHex(0xff381e)
      sparkFlashLight.intensity = 16
      spawnHammerSparks(origin, kind === 'exploded' ? 58 : 34, 'broken')
      if (kind === 'exploded') spawnSteamCloud()
      playAnvilStrikeSfx('broken')
    },
    playQuench: () => {
      quenchAnim = 0.01
      playQuenchSfx()
      return new Promise((resolve) => {
        const start = performance.now()
        const tick = () => {
          const p = (performance.now() - start) / 1050
          quenchAnim = Math.min(1, p)
          if (p >= 0.25 && p < 0.34) spawnSteamCloud()
          if (p < 1 && !disposed) {
            requestAnimationFrame(tick)
          } else {
            quenchAnim = 0
            // 淬火後整根冷卻呈現亮鋼色澤
            for (let i = 0; i < SMITHING_SEGMENTS; i++) {
              applyTempToMaterial(segMats[i]!, 240, 100)
            }
            resolve()
          }
        }
        requestAnimationFrame(tick)
      })
    },
    rollOutcomeDice,
    clearDice,
    resize: () => {
      if (disposed) return
      const w = Math.max(320, host.clientWidth || 640)
      const h = Math.max(260, host.clientHeight || 420)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    },
    dispose: () => {
      disposed = true
      cancelAnimationFrame(rafId)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      clearDice()
      for (const tpl of diceTplCache.values()) {
        disposeLuxuryDieTemplate(tpl, d20Poly.baseGeometry)
      }
      diceTplCache.clear()
      for (const p of particles) {
        scene.remove(p.mesh)
        ;(p.mesh.material as THREE.Material).dispose()
      }
      particles.length = 0
      shutters.dispose()
      disposeObject3D(scene)
      for (const d of disposables) d.dispose()
      envTex.dispose()
      disposeRenderer(renderer)
      host.innerHTML = ''
    },
  }
}

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js'
import type { CombatProjection, StandeeHandle, StandeePlacement } from './combatProjection'
import {
  BOOK_CENTER_Z,
  BOOK_COVER_D,
  BOOK_COVER_W,
  BOOK_SPINE_X,
  OPEN_SURFACE_Y,
  buildBattleBook,
  type BattleBookRig,
} from './battleBook'
import {
  BattleDiorama3D,
  type BattleDioramaConfig,
  type BattlePathNode,
  type BattleTileHighlight,
} from './battleDiorama3D'
import { buildTableShutters, type TableShutterRig } from './tableShutters'
import { tavernAudio } from '@/engine/tavernAudio'
import { useSettings } from '@/stores/settings'
import type { Path } from '@/engine/world'
import { WorldAtlas3D, type AtlasUpdateSnapshot, type PartyVisualMember, type WorldNpcTraveler } from '@/components/worldmap/worldAtlas3D'
import { disposeObject3D, disposeRenderer } from '@/components/worldmap/threeDispose'
import { WORLD_H, WORLD_W, type PlaceCategory } from '@/components/worldmap/worldMapData'
import type { AttackDieSpec } from '@/engine/combat'
import {
  TabletopAttackDice3D,
  type AttackDiceRollMeta,
  type AttackDiceTelemetry,
} from './tabletopAttackDice3D'
import { buildDetailedDiceCluster } from './tabletopDecorDice'
import { createLuxuryDiceEnvTexture } from './diceVisuals3D'
import { useAchievements } from '@/stores/achievements'
import type { DiceSlotLoadout } from '@/engine/diceSkins'
import TabletopAttackDiceHud from './TabletopAttackDiceHud.vue'

export type AtlasPhasePublic = 'idle' | 'transition' | 'open'
export interface AtlasTravelerInput {
  active: boolean
  fromId?: string
  toId?: string
  progress?: number
  mode?: string
  moving?: boolean
  alert?: boolean
  followCamera?: boolean
  party?: readonly PartyVisualMember[]
}
export interface AtlasFramePayload extends AtlasUpdateSnapshot {
  camDist: number
  camYaw: number
  dt?: number
  labelsUpdated?: boolean
}

const props = defineProps<{
  /** 桌心鋪設的世界地圖圖片 URL */
  mapUrl: string
  /** 是否處於「第一人稱坐姿賞桌環視模式」（固定「我」的位置不動，自由轉動頭部視角 360° 環看酒館與桌面） */
  interactive: boolean
  /** 全屏過場動畫或新手村 3D 街道完全覆蓋底層桌面時掛起渲染與 rAF，釋放 GPU 與主執行緒 */
  suspended?: boolean
  /** 上層彈窗（AppDialog／EventCenter／RoadEventPanel／月報／爵位等）開啟時暫停 3D 渲染以消除 WebGL 爭用 */
  modalPaused?: boolean
  /** 大世界遭遇抉擇窗或路途事件開啟中，期間暫停同步建立 L3 城邦沙盤 */
  atlasPopupOpen?: boolean
  /** 棋格落在真實桌面；立卡獨立三維投影，操作介面保留屏幕 HUD。 */
  combatActive?: boolean
  storyActive?: boolean
  /** 手機端 3D 戰鬥專用模式：戰典居中滿框顯示，支援雙指旋轉與雙指捏合縮放 */
  mobileCombat?: boolean
  /** 是否啟動「3D 世界地圖大木桌機關模式」（左右推拉隔斷門合攏置換後揭示真 3D 沙盤世界地圖） */
  worldMapActive?: boolean
  /** 主角目前所在地點 ID（用於 3D 世界地圖脈衝光環） */
  hereLocation?: string
  /** 類《天國：拯救》大世界快速旅行角色狀態 */
  atlasTraveler?: AtlasTravelerInput | null
  /** 全大陸正在跨城旅行中的 NPC 旅人列表 */
  atlasNpcTravelers?: readonly WorldNpcTraveler[]
}>()

const emit = defineEmits<{
  'projection-ready': [projection: CombatProjection | null]
  'atlas-phase': [phase: AtlasPhasePublic]
  'village-flight': [opacity: number]
  'atlas-frame': [frame: AtlasFramePayload]
  'open-world-map': []
  'atlas-user-pan': []
  'webgl-lost': []
}>()
const container = ref<HTMLElement | null>(null)
const hoveringFlatMap = ref(false)
const attackDiceTelemetry = ref<AttackDiceTelemetry | null>(null)
const attackDiceViewport = ref({ width: 1280, height: 720 })
let attackDice3D: TabletopAttackDice3D | null = null
let decorDiceEnvTex: THREE.Texture | null = null
let decorDiceAnchor: THREE.Group | null = null
let wakeSceneLoop: (() => void) | null = null
const achievementsStore = useAchievements()

watch(
  () => [achievementsStore.loadout.crimson, achievementsStore.loadout.obsidian, achievementsStore.loadout.ivory] as const,
  () => {
    if (!decorDiceAnchor) return
    while (decorDiceAnchor.children.length > 0) {
      decorDiceAnchor.remove(decorDiceAnchor.children[0]!)
    }
    decorDiceAnchor.add(buildDiceCluster(decorDiceEnvTex, achievementsStore.loadout))
    wakeSceneLoop?.()
  },
)
const flatMapRaycaster = new THREE.Raycaster()
const flatMapNdc = new THREE.Vector2()
let freeDownX = 0
let freeDownY = 0
let freeDownButton = -1
let freeMoved = false

/**
 * 第一人稱坐姿眼睛位置（「我」穩坐於酒館木椅上，位置始終固定不移動！）
 * - 跑團桌面高度 y = 0，酒館地板 y = -5.6
 * - 「我」的雙眼位於桌前 (1.05, 6.2, 11.4)，低頭恰好把雕花金邊大桌置於主視野中央，
 *   抬頭與左右轉動腦袋即可 360° 環顧整座中世紀奇幻酒館！
 */
const EYE_POS = new THREE.Vector3(1.05, 6.2, 11.4)

const DEFAULT_LOOK = {
  yaw: 0,       // 左右轉頭弧度（0 = 正對桌面與壁爐；可無限制 360° 環顧！）
  pitch: -0.50, // 上下抬頭／低頭弧度（負值俯視桌面，正值仰望木梁大吊燈）
  fov: 44,      // 滾輪拉近拉遠焦距（模擬探身細看，人座位置不動）
}

const lookGoal = { ...DEFAULT_LOOK }
const lookCur = { ...DEFAULT_LOOK }
let eyeYGoal = EYE_POS.y
let eyeYCur = EYE_POS.y
let mouseNdcX = 0
let mouseNdcY = 0

function resetCamera() {
  // 就近取最短旋轉角歸零，避免多轉一圈
  const twoPi = Math.PI * 2
  const normalizedYaw = ((lookCur.yaw % twoPi) + twoPi) % twoPi
  lookCur.yaw = normalizedYaw > Math.PI ? normalizedYaw - twoPi : normalizedYaw
  lookGoal.yaw = DEFAULT_LOOK.yaw
  lookGoal.pitch = DEFAULT_LOOK.pitch
  lookGoal.fov = DEFAULT_LOOK.fov
  eyeYGoal = EYE_POS.y
}

function lookAtPreset(preset: 'table' | 'hearth' | 'bar' | 'room' | 'legs' | 'combat') {
  const twoPi = Math.PI * 2
  const normalizedYaw = ((lookCur.yaw % twoPi) + twoPi) % twoPi
  lookCur.yaw = normalizedYaw > Math.PI ? normalizedYaw - twoPi : normalizedYaw
  eyeYGoal = EYE_POS.y
  if (preset === 'combat') {
    lookGoal.yaw = 0
    lookGoal.pitch = -0.88
    lookGoal.fov = 56
    eyeYGoal = 9.2
  } else if (preset === 'table') {
    lookGoal.yaw = 0
    lookGoal.pitch = -0.50
    lookGoal.fov = 44
    eyeYGoal = EYE_POS.y
  } else if (preset === 'hearth') {
    lookGoal.yaw = 0.08
    lookGoal.pitch = 0.04
    lookGoal.fov = 52
  } else if (preset === 'bar') {
    lookGoal.yaw = 1.18
    lookGoal.pitch = -0.05
    lookGoal.fov = 54
  } else if (preset === 'room') {
    lookGoal.yaw = -2.25
    lookGoal.pitch = -0.04
    lookGoal.fov = 56
  } else if (preset === 'legs') {
    lookGoal.yaw = 0.36
    lookGoal.pitch = -0.78
    lookGoal.fov = 56
  }
}

// ======================== 3D 大木桌世界輿圖機關狀態機 ========================
const TABLE_W = 16.4
const TABLE_D = 10.8
const ATLAS_SCALE_X = TABLE_W / WORLD_W
const ATLAS_SCALE_Z = TABLE_D / WORLD_H
const ATLAS_SCALE_Y = 0.046

type AtlasInternalPhase = 'village_in' | 'village_out' | 'idle' | 'closing_in' | 'hold_in' | 'opening_in' | 'open' | 'closing_out' | 'hold_out' | 'opening_out'
let atlasPhase: AtlasInternalPhase = 'idle'
let atlasPhaseElapsed = 0
let atlasPublicPhase: AtlasPhasePublic = 'idle'
let atlasSurfaceShown = false
let worldAtlas: WorldAtlas3D | null = null
let tableShutters: TableShutterRig | null = null
let tableGroupRef: THREE.Group | null = null
let flatMapMeshRef: THREE.Mesh | null = null
let keyLightRef: THREE.DirectionalLight | null = null
let hemiLightRef: THREE.HemisphereLight | null = null
let atlasSelectedId = 'dawnlight'
let atlasHighlightPath: Path | null = null
let atlasRoutesVisible = true
let atlasBordersVisible = false
let atlasLightMood: 'morning' | 'noon' | 'dusk' = 'noon'
let atlasFilters: Record<PlaceCategory, boolean> = {
  capital: true, city: true, town: true, port: true, village: true, fort: true, dungeon: true,
}
let atlasTravelExtraDays = 0
let lastLabelProjTs = 0
let labelsForceDirty = true
let npcSettleUntilTs = 0
let lastProjTx = Number.NaN
let lastProjTz = Number.NaN
let lastProjDist = Number.NaN
let lastProjYaw = Number.NaN
let lastProjPitch = Number.NaN
let lastProjW = 0
let lastProjH = 0
let lastProjHere = ''
let lastProjSelected = ''
let lastProjBorders = false
let lastProjNpcCount = -1
let lastProjExtraDays = 0
let lastProjectedSnap: AtlasUpdateSnapshot | null = null

const _combatSurfaceLocal = new THREE.Vector3()
const _combatSurfaceRotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const _atlasEyeVec = new THREE.Vector3()
const _atlasTargetVec = new THREE.Vector3()
const _worldUpVec = new THREE.Vector3(0, 1, 0)
const _atlasLookMat = new THREE.Matrix4()
const _atlasQuat = new THREE.Quaternion()
const _atlasWheelNdc = new THREE.Vector2()
const _fitProjVec = new THREE.Vector3()

function setAtlasTravelExtraDays(days: number) {
  atlasTravelExtraDays = Number.isFinite(days) ? days : 0
}

const ATLAS_MIN_DIST = 8.5
const ATLAS_MAX_DIST = 435
const atlasCam = {
  tx: 0, tz: 0, dist: 390, yaw: 0, pitch: 0.94,
  goalTx: 0, goalTz: 0, goalDist: 390, goalYaw: 0, goalPitch: 0.94,
}
let atlasCamBlend = 0

function clampAtlasCam() {
  const maxX = WORLD_W * 0.46
  const maxZ = WORLD_H * 0.46
  atlasCam.goalTx = Math.max(-maxX, Math.min(maxX, atlasCam.goalTx))
  atlasCam.goalTz = Math.max(-maxZ, Math.min(maxZ, atlasCam.goalTz))
  atlasCam.goalDist = Math.max(ATLAS_MIN_DIST, Math.min(ATLAS_MAX_DIST, atlasCam.goalDist))
  atlasCam.goalPitch = Math.max(0.42, Math.min(1.5, atlasCam.goalPitch))
}

function setAtlasPublicPhase(p: AtlasPhasePublic) {
  if (atlasPublicPhase === p) return
  atlasPublicPhase = p
  emit('atlas-phase', p)
}

function ensureWorldAtlas() {
  if (worldAtlas || !tableGroupRef) return
  worldAtlas = new WorldAtlas3D(renderer?.capabilities.getMaxAnisotropy() ?? 8, () => {
    worldAtlas?.setRoutesVisible(atlasRoutesVisible)
    worldAtlas?.setBordersVisible(atlasBordersVisible)
    worldAtlas?.setHighlightPath(atlasHighlightPath)
  })
  worldAtlas.root.scale.set(ATLAS_SCALE_X, ATLAS_SCALE_Y, ATLAS_SCALE_Z)
  worldAtlas.root.position.set(0, 0.015, 0)
  worldAtlas.root.visible = false
  tableGroupRef.add(worldAtlas.root)
}

function applyAtlasLighting(active: boolean) {
  if (!keyLightRef || !hemiLightRef) return
  if (!active) {
    keyLightRef.color.setHex(0xffe0ac)
    keyLightRef.intensity = 1.85
    keyLightRef.position.set(-4.2, 13.5, 5.8)
    hemiLightRef.color.setHex(0xffd7a4)
    hemiLightRef.groundColor.setHex(0x3b2314)
    hemiLightRef.intensity = 0.82
    return
  }
  if (atlasLightMood === 'morning') {
    keyLightRef.color.setHex(0xffe4b8)
    keyLightRef.intensity = 2.05
    keyLightRef.position.set(9.5, 11.2, 3.5)
    hemiLightRef.color.setHex(0xd4e6ff)
    hemiLightRef.groundColor.setHex(0x524030)
    hemiLightRef.intensity = 0.96
  } else if (atlasLightMood === 'dusk') {
    keyLightRef.color.setHex(0xffab6b)
    keyLightRef.intensity = 1.95
    keyLightRef.position.set(-9.2, 8.8, 4.5)
    hemiLightRef.color.setHex(0xffceb0)
    hemiLightRef.groundColor.setHex(0x3a2824)
    hemiLightRef.intensity = 0.88
  } else {
    keyLightRef.color.setHex(0xfff5e0)
    keyLightRef.intensity = 2.15
    keyLightRef.position.set(3.5, 14.8, 5.2)
    hemiLightRef.color.setHex(0xe2f0ff)
    hemiLightRef.groundColor.setHex(0x564836)
    hemiLightRef.intensity = 0.98
  }
}

function atlasFlyToOverview() {
  atlasCam.goalTx = 0
  atlasCam.goalTz = 0
  atlasCam.goalDist = 390
  atlasCam.goalYaw = 0
  atlasCam.goalPitch = 0.94
}

function atlasFlyToNode(nodeId: string, closeUp = true) {
  ensureWorldAtlas()
  const n = worldAtlas?.nodeMap.get(nodeId)
  if (!n) return
  atlasSelectedId = n.id
  labelsForceDirty = true
  atlasCam.goalTx = n.wx
  atlasCam.goalTz = n.wz
  atlasCam.goalDist = closeUp ? 13.5 : 102
  atlasCam.goalPitch = closeUp ? 0.88 : 0.95
  clampAtlasCam()
}

function atlasFocusPoint(wx: number, wz: number, dist = 26, pitch = 0.85) {
  atlasCam.goalTx = wx
  atlasCam.goalTz = wz
  atlasCam.goalDist = dist
  atlasCam.goalPitch = pitch
  clampAtlasCam()
}

const atlasPanKeys = new Set<string>()
function isFormElementTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}
function clearAtlasPanKeys() {
  atlasPanKeys.clear()
}
function onAtlasKeyDown(e: KeyboardEvent) {
  if (atlasPhase !== 'open' || props.modalPaused || e.ctrlKey || e.metaKey || e.altKey || isFormElementTarget(e.target)) return
  if (document.querySelector('dialog[open]')) return
  const k = e.key.toLowerCase()
  if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
    atlasPanKeys.add(k)
    emit('atlas-user-pan')
  }
}
function onAtlasKeyUp(e: KeyboardEvent) {
  atlasPanKeys.delete(e.key.toLowerCase())
}

watch(
  () => props.atlasTraveler?.active,
  (active, prev) => {
    if (active && !prev) {
      // 剛開始大世界快速旅行時，切至高於 L3 沙盤門檻（64）的舒適巡航高度，避免行軍途中觸發同步沙盤建置卡頓
      atlasCam.goalDist = Math.min(atlasCam.goalDist, 74)
      atlasCam.goalPitch = 0.88
      clampAtlasCam()
    }
  },
)

watch(() => props.hereLocation, () => {
  labelsForceDirty = true
})

watch(() => props.atlasNpcTravelers, () => {
  labelsForceDirty = true
  npcSettleUntilTs = performance.now() + 900
})

function atlasZoom(factor: number) {
  atlasCam.goalDist *= factor
  clampAtlasCam()
}

function atlasResetNorth() {
  atlasCam.goalYaw = 0
}

function atlasSetTopDown(on: boolean) {
  atlasCam.goalPitch = on ? 1.46 : 0.92
}

function atlasSetLightMood(mood: 'morning' | 'noon' | 'dusk') {
  atlasLightMood = mood
  if (atlasPhase !== 'idle') applyAtlasLighting(true)
}

function atlasSetRoutesVisible(on: boolean) {
  atlasRoutesVisible = on
  worldAtlas?.setRoutesVisible(on)
}

function atlasSetBordersVisible(on: boolean) {
  atlasBordersVisible = on
  labelsForceDirty = true
  worldAtlas?.setBordersVisible(on)
}

function atlasSetFilters(f: Record<PlaceCategory, boolean>) {
  atlasFilters = { ...f }
  labelsForceDirty = true
}

function atlasSetSelection(selectedId: string, path: Path | null) {
  atlasSelectedId = selectedId
  atlasHighlightPath = path
  labelsForceDirty = true
  worldAtlas?.setHighlightPath(path)
}

let flightFrom={...atlasCam}
watch(() => props.worldMapActive, (on) => {
  if(props.hereLocation && ['novice_village','rivervale','soriel','dawnlight','rhineburg'].includes(props.hereLocation) && !props.combatActive){
    clearAtlasPanKeys()
    ensureWorldAtlas()
    if(worldAtlas?.nodeMap.has(props.hereLocation)){
      if(on && !atlasSurfaceShown){
        atlasFlyToNode(props.hereLocation)
        Object.assign(atlasCam,{tx:atlasCam.goalTx,tz:atlasCam.goalTz,dist:9,pitch:.53,yaw:0})
      }
      flightFrom={...atlasCam}
      if(on)atlasFlyToOverview()
      else {atlasFlyToNode(props.hereLocation);atlasCam.goalDist=9;atlasCam.goalPitch=.53}
      atlasPhase=on?'village_in':'village_out'
      atlasPhaseElapsed=0
      emit('village-flight',on?1:0)
      setAtlasPublicPhase('transition')
      return
    }
  }
  if (on) {
    ensureWorldAtlas()
    atlasFlyToOverview()
    atlasCam.tx = atlasCam.goalTx
    atlasCam.tz = atlasCam.goalTz
    atlasCam.dist = atlasCam.goalDist
    atlasCam.yaw = atlasCam.goalYaw
    atlasCam.pitch = atlasCam.goalPitch
    if (atlasPhase === 'idle' || atlasPhase === 'closing_out' || atlasPhase === 'hold_out' || atlasPhase === 'opening_out') {
      atlasPhase = 'closing_in'
      atlasPhaseElapsed = 0
      setAtlasPublicPhase('transition')
      tavernAudio.playTableShutter(true)
    }
  } else {
    clearAtlasPanKeys()
    if (atlasPhase === 'open' || atlasPhase === 'opening_in' || atlasPhase === 'hold_in' || atlasPhase === 'closing_in') {
      atlasFlyToOverview()
      atlasPhase = 'closing_out'
      atlasPhaseElapsed = 0
      setAtlasPublicPhase('transition')
      tavernAudio.playTableShutter(true)
    }
  }
})

defineExpose({
  resetCamera,
  lookAtPreset,
  atlasFlyToNode,
  atlasFocusPoint,
  atlasFlyToOverview,
  atlasZoom,
  atlasResetNorth,
  atlasSetTopDown,
  atlasSetLightMood,
  atlasSetRoutesVisible,
  atlasSetBordersVisible,
  atlasSetFilters,
  atlasSetSelection,
  setAtlasTravelExtraDays,
})

let renderer: THREE.WebGLRenderer | null = null
const webglUnavailable = ref(false)
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let mapMat: THREE.MeshStandardMaterial | null = null
let texLoader: THREE.TextureLoader | null = null
let animId = 0
let ro: ResizeObserver | null = null
let cssRenderer: CSS3DRenderer | null = null
let cssScene: THREE.Scene | null = null
let obstacleRenderer: CSS3DRenderer | null = null
let obstacleScene: THREE.Scene | null = null
let unitRenderer: CSS3DRenderer | null = null
let unitScene: THREE.Scene | null = null
interface StandeeEntry {
  object: CSS3DObject
  kind: 'unit' | 'obstacle'
  placement: StandeePlacement
  /** 殘留物（屍體）立牌：整層不吃滑鼠事件，讓點擊穿透到格子 */
  passThrough?: boolean
  groundLunge?: {
    start: number
    duration: number
    dx: number
    dy: number
    reach: number
    pullBack: number
  }
}
const standees = new Set<StandeeEntry>()
const SURFACE_SCALE = 0.0052
const standeePosition = new THREE.Vector3()
let battleBook: BattleBookRig | null = null
let battleDiorama: BattleDiorama3D | null = null
let combatObject: CSS3DObject | null = null
let storyTurn=1
watch(()=>props.storyActive,(reading,was)=>{
  if(was && !reading && props.combatActive)storyTurn=0
  if(container.value)fitCombatCamera(container.value.clientWidth,container.value.clientHeight)
})
let combatProgress = 0
// Terrain begins at 0.42 on its own timeline, after the final leaf settles.
const terrainProgress = () => Math.max(0, 1 - (1-combatProgress)*(.58/.37))
let lastCombatTime = 0
const combatCamera = new THREE.PerspectiveCamera(45, 1, 0.2, 220)
const combatTarget = new THREE.Vector3(BOOK_SPINE_X, OPEN_SURFACE_Y, BOOK_CENTER_Z)
const combatBasePitch = Math.atan2(8.6, 10)
let combatOrbitYawGoal = 0
let combatOrbitYawCur = 0
let combatOrbitPitchGoal = combatBasePitch
let combatOrbitPitchCur = combatBasePitch
let combatZoomGoal = 1
let combatZoomCur = 1
const combatDirection = new THREE.Vector3(0, Math.sin(combatOrbitPitchCur), Math.cos(combatOrbitPitchCur))
const baseCameraQuaternion = new THREE.Quaternion()
const tabletopProps: THREE.Object3D[] = []
let motionQuery: MediaQueryList | null = null

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Reserve the screen-space HUD, moving the camera over the fixed-position open tome on the table. */
function fitCombatCamera(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 32 || height < 32) return
  if (!Number.isFinite(combatOrbitYawCur)) combatOrbitYawCur = 0
  if (!Number.isFinite(combatOrbitPitchCur)) combatOrbitPitchCur = combatBasePitch
  if (!Number.isFinite(combatZoomCur)) combatZoomCur = 1
  combatOrbitPitchCur = THREE.MathUtils.clamp(combatOrbitPitchCur, 0.28, 1.24)
  combatZoomCur = THREE.MathUtils.clamp(combatZoomCur, 0.74, 1.38)
  const w = Math.max(32, width)
  const h = Math.max(32, height)
  if(props.storyActive){
    combatCamera.aspect=w/h
    combatCamera.setViewOffset(w,h,0,0,w,h)
    const distance=Math.max(3.22,4.99*h/w)/Math.tan(combatCamera.fov*Math.PI/360)
    combatCamera.position.copy(combatTarget).add(_fitProjVec.set(0,distance,.055*distance))
    combatCamera.lookAt(combatTarget)
    combatCamera.updateProjectionMatrix()
    return
  }
  const left = props.mobileCombat ? Math.min(8, w * 0.015) : Math.min(28, w * 0.025)
  const right = props.mobileCombat ? Math.min(8, w * 0.015) : Math.min(340, w * 0.3)
  const top = props.mobileCombat ? Math.min(36, h * 0.07) : Math.min(168, h * 0.22)
  const bottom = props.mobileCombat ? Math.min(24, h * 0.05) : Math.min(186, h * 0.25)
  combatCamera.aspect = w / h
  combatCamera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h)
  const rawLift = battleDiorama ? battleDiorama.getMaxTileHeight() : 0.36
  const terrainLift = Number.isFinite(rawLift) ? THREE.MathUtils.clamp(rawLift, 0, 2.5) : 0.36
  let cardTop = OPEN_SURFACE_Y + terrainLift + 0.98
  for (const entry of standees) {
    const sh = entry.placement.height
    if (Number.isFinite(sh) && sh > 0) {
      cardTop = Math.max(cardTop, OPEN_SURFACE_Y + terrainLift + Math.min(sh, 480) * SURFACE_SCALE)
    }
  }
  combatDirection.set(
    Math.sin(combatOrbitYawCur) * Math.cos(combatOrbitPitchCur),
    Math.sin(combatOrbitPitchCur),
    Math.cos(combatOrbitYawCur) * Math.cos(combatOrbitPitchCur),
  ).normalize()
  let distance = 6.2
  const maxSafeDistance = 42
  const halfX = BOOK_COVER_W + 0.2
  const halfZ = BOOK_COVER_D / 2 + 0.16
  for (let attempt = 0; attempt < 96; attempt++) {
    combatCamera.position.copy(combatTarget).addScaledVector(combatDirection, distance)
    combatCamera.lookAt(combatTarget)
    combatCamera.updateMatrixWorld(true)
    const fits = [BOOK_SPINE_X - halfX, BOOK_SPINE_X + halfX].every((x) =>
      [BOOK_CENTER_Z - halfZ, BOOK_CENTER_Z + halfZ].every((z) =>
        [OPEN_SURFACE_Y, cardTop].every((y) => {
          const p = _fitProjVec.set(x, y, z).project(combatCamera)
          const sx = (p.x + 1) * w / 2
          const sy = (1 - p.y) * h / 2
          return p.z > -1 && p.z < 1 && sx >= left && sx <= w - right && sy >= top && sy <= h - bottom
        }),
      ),
    )
    if (fits || distance >= maxSafeDistance) break
    distance = Math.min(maxSafeDistance, distance * 1.032)
  }
  const finalDistance = THREE.MathUtils.clamp(distance * combatZoomCur, 4.5, maxSafeDistance * 1.25)
  combatCamera.position.copy(combatTarget).addScaledVector(combatDirection, finalDistance)
  combatCamera.lookAt(combatTarget)
  combatCamera.updateMatrixWorld(true)
}

function orbitCombatCamera(deltaYaw: number, deltaPitch: number, immediate = false) {
  if (![deltaYaw, deltaPitch].every(Number.isFinite)) return
  combatOrbitYawGoal += deltaYaw
  combatOrbitPitchGoal = THREE.MathUtils.clamp(combatOrbitPitchGoal + deltaPitch, 0.28, 1.24)
  if (immediate || motionQuery?.matches) {
    combatOrbitYawCur = combatOrbitYawGoal
    combatOrbitPitchCur = combatOrbitPitchGoal
    if (container.value) fitCombatCamera(container.value.clientWidth, container.value.clientHeight)
  }
}

function zoomCombatCamera(delta: number) {
  if (!Number.isFinite(delta)) return
  combatZoomGoal = THREE.MathUtils.clamp(combatZoomGoal + delta, 0.74, 1.38)
  if (motionQuery?.matches) {
    combatZoomCur = combatZoomGoal
    if (container.value) fitCombatCamera(container.value.clientWidth, container.value.clientHeight)
  }
}

function resetCombatOrbit() {
  // 就近取最短角回正，避免多轉一圈
  const twoPi = Math.PI * 2
  const normalized = ((combatOrbitYawCur % twoPi) + twoPi) % twoPi
  combatOrbitYawCur = normalized > Math.PI ? normalized - twoPi : normalized
  combatOrbitYawGoal = 0
  combatOrbitPitchGoal = combatBasePitch
  combatZoomGoal = 1
  if (motionQuery?.matches) {
    combatOrbitYawCur = 0
    combatOrbitPitchCur = combatBasePitch
    combatZoomCur = 1
  }
  if (container.value) fitCombatCamera(container.value.clientWidth, container.value.clientHeight)
}

function updateStandee(entry: StandeeEntry) {
  if (!battleBook) return
  const { x, y, width, height } = entry.placement
  const object = entry.object
  object.element.style.width = `${Math.max(1, width)}px`
  object.element.style.height = `${Math.max(1, height)}px`
  let offsetX = 0
  let offsetY = 0
  const lunge = entry.groundLunge
  if (lunge) {
    const t = THREE.MathUtils.clamp((performance.now() - lunge.start) / lunge.duration, 0, 1)
    if (t >= 1) delete entry.groundLunge
    else {
      const times = [0, 0.28, 0.56, 0.68, 1]
      const values = [0, lunge.pullBack, lunge.reach, lunge.reach * 0.85, 0]
      let segment = 0
      while (segment < times.length - 2 && t > times[segment + 1]!) segment++
      const u = (t - times[segment]!) / (times[segment + 1]! - times[segment]!)
      const eased = u * u * (3 - 2 * u)
      const amount = THREE.MathUtils.lerp(values[segment]!, values[segment + 1]!, eased)
      offsetX = lunge.dx * amount
      offsetY = lunge.dy * amount
    }
  }
  const pop = smoothstep(0.72, 1, combatProgress)
  const scaleY = SURFACE_SCALE * Math.max(0.04, pop)
  object.scale.set(SURFACE_SCALE, scaleY, SURFACE_SCALE)
  // 角色立牌穩穩踏在對應 3D 立體方塊的實時頂面上，隨方塊升起與移動自動貼合高低差！
  const surfaceLift = battleDiorama
    ? battleDiorama.getSurfaceHeightAtCss(x + offsetX, y + offsetY, terrainProgress())
    : 0
  standeePosition.set(
    (x + offsetX - 800) * SURFACE_SCALE,
    OPEN_SURFACE_Y + surfaceLift + (height * scaleY) / 2,
    (y + offsetY - 500) * SURFACE_SCALE,
  )
  object.position.copy(battleBook.root.localToWorld(standeePosition))
  // Keep the card upright, but yaw its face toward the active camera. Its foot anchor stays on the block top.
  object.up.set(0, 1, 0)
  const viewer = camera?.position ?? combatCamera.position
  object.lookAt(viewer.x, object.position.y, viewer.z)
  const visible = combatProgress > 0.68
  const canOperate = !!props.combatActive && combatProgress === 1
  object.visible = visible
  object.element.style.visibility = visible ? 'visible' : 'hidden'
  object.element.style.opacity = visible ? String(Math.min(1, pop * 1.15)) : '0'
  object.element.style.pointerEvents = canOperate && entry.kind === 'unit' && !entry.passThrough ? 'auto' : 'none'
  object.element.inert = !canOperate
}

function lungeStandee(element: HTMLElement, dx: number, dy: number, duration: number, reach: number, pullBack: number): boolean {
  const entry = Array.from(standees).find((candidate) => candidate.object.element.contains(element))
  if (!entry || ![dx, dy, duration, reach, pullBack].every(Number.isFinite)) return false
  entry.groundLunge = { start: performance.now(), duration: Math.max(1, duration), dx, dy, reach, pullBack }
  updateStandee(entry)
  return true
}

function createStandee(kind: 'unit' | 'obstacle'): StandeeHandle {
  const element = document.createElement('div')
  element.className = `tabletop-standee tabletop-standee-${kind}`
  Object.assign(element.style, { pointerEvents: 'none', backfaceVisibility: 'hidden' })
  const object = new CSS3DObject(element)
  object.scale.setScalar(SURFACE_SCALE)
  const entry: StandeeEntry = { object, kind, placement: { x: 800, y: 500, width: 1, height: 1 } }
  standees.add(entry)
  ;(kind === 'unit' ? unitScene : obstacleScene)?.add(object)
  updateStandee(entry)
  return {
    element,
    setPassThrough(value: boolean) {
      entry.passThrough = value
      updateStandee(entry)
    },
    update(placement) {
      if (!standees.has(entry)) return
      const heightChanged = entry.placement.height !== placement.height
      entry.placement = { ...placement }
      updateStandee(entry)
      if (heightChanged && container.value) fitCombatCamera(container.value.clientWidth, container.value.clientHeight)
    },
    dispose() {
      if (!standees.delete(entry)) return
      object.removeFromParent()
      element.remove()
    },
  }
}

watch(() => props.combatActive, () => {
  isDragging = false
  isOrbitDragging = false
  if (!props.combatActive) {
    resetCombatOrbit()
    attackDice3D?.cancel()
    attackDiceTelemetry.value = null
  } else if (battleBook) {
    battleBook.root.visible = true
    battleBook.root.position.y = 0
    battleBook.root.scale.set(1, 1, 1)
  }
  lastCombatTime = performance.now()
})

// ======================== 程式化紋理產生器（零外網依賴） ========================

function makeCarvedGoldTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const w = 512
  const h = 64
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#8a5d1c')
  grad.addColorStop(0.22, '#f2cf78')
  grad.addColorStop(0.5, '#d5a03c')
  grad.addColorStop(0.78, '#f8dc8c')
  grad.addColorStop(1, '#6b4410')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  const bc = document.createElement('canvas')
  bc.width = w
  bc.height = h
  const bctx = bc.getContext('2d')!
  bctx.fillStyle = '#404040'
  bctx.fillRect(0, 0, w, h)

  for (let x = -h; x < w + h; x += 20) {
    ctx.strokeStyle = 'rgba(255, 245, 200, 0.75)'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(x, h)
    ctx.lineTo(x + h * 0.72, 0)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(72, 42, 8, 0.78)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(x + 7, h)
    ctx.lineTo(x + 7 + h * 0.72, 0)
    ctx.stroke()

    bctx.strokeStyle = '#ffffff'
    bctx.lineWidth = 7
    bctx.beginPath()
    bctx.moveTo(x, h)
    bctx.lineTo(x + h * 0.72, 0)
    bctx.stroke()

    bctx.strokeStyle = '#080808'
    bctx.lineWidth = 4
    bctx.beginPath()
    bctx.moveTo(x + 7, h)
    bctx.lineTo(x + 7 + h * 0.72, 0)
    bctx.stroke()
  }

  ctx.fillStyle = '#5a380c'
  ctx.fillRect(0, 0, w, 5)
  ctx.fillRect(0, h - 5, w, 5)
  ctx.fillStyle = '#ffebb0'
  ctx.fillRect(0, 5, w, 3)
  ctx.fillRect(0, h - 8, w, 3)

  bctx.fillStyle = '#d8d8d8'
  bctx.fillRect(0, 4, w, 4)
  bctx.fillRect(0, h - 8, w, 4)

  const map = new THREE.CanvasTexture(c)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(7, 1)
  map.colorSpace = THREE.SRGBColorSpace

  const bump = new THREE.CanvasTexture(bc)
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping
  bump.repeat.set(7, 1)

  return { map, bump }
}

function makeWalnutWoodTexture(repeatX = 3, repeatY = 3): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#2d1c12'
  ctx.fillRect(0, 0, 256, 256)
  for (let y = 0; y < 256; y += 2) {
    const shade = 30 + Math.sin(y * 0.14) * 10 + Math.cos(y * 0.37) * 5
    ctx.fillStyle = `rgb(${Math.round(shade * 1.42)}, ${Math.round(shade * 0.88)}, ${Math.round(shade * 0.54)})`
    ctx.fillRect(0, y, 256, 2)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makePlankFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#24160e'
  ctx.fillRect(0, 0, 512, 512)
  const plankH = 64
  for (let row = 0; row < 8; row++) {
    const y = row * plankH
    const offset = (row % 2) * 160
    for (let x = -offset; x < 512; x += 256) {
      const tone = 34 + ((row * 17 + x) % 15)
      ctx.fillStyle = `rgb(${Math.round(tone * 1.45)}, ${Math.round(tone * 0.92)}, ${Math.round(tone * 0.56)})`
      ctx.fillRect(x + 2, y + 2, 252, plankH - 4)
      // 木紋細絲
      ctx.fillStyle = 'rgba(20, 10, 4, 0.25)'
      for (let g = 6; g < plankH - 6; g += 8) {
        ctx.fillRect(x + 4, y + g, 248, 2)
      }
      // 鐵釘點
      ctx.fillStyle = '#140c07'
      ctx.fillRect(x + 12, y + 10, 4, 4)
      ctx.fillRect(x + 12, y + plankH - 14, 4, 4)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(7, 6)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeStoneWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#221c17'
  ctx.fillRect(0, 0, 512, 512)
  const rowH = 64
  for (let r = 0; r < 8; r++) {
    const y = r * rowH
    let x = (r % 2) * -48
    while (x < 512) {
      const w = 96 + ((r * 37 + Math.abs(x)) % 48)
      const v = 54 + ((r * 23 + Math.abs(x) * 7) % 24)
      ctx.fillStyle = `rgb(${Math.round(v * 1.12)}, ${Math.round(v * 0.98)}, ${Math.round(v * 0.84)})`
      ctx.fillRect(x + 4, y + 4, w - 8, rowH - 8)
      ctx.fillStyle = 'rgba(255, 224, 180, 0.08)'
      ctx.fillRect(x + 5, y + 5, w - 10, 6)
      ctx.fillStyle = 'rgba(10, 6, 4, 0.24)'
      ctx.fillRect(x + 5, y + rowH - 11, w - 10, 6)
      x += w
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(5, 3)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeRugTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#4e1616'
  ctx.fillRect(0, 0, 512, 512)
  ctx.strokeStyle = '#c49644'
  ctx.lineWidth = 14
  ctx.strokeRect(22, 22, 468, 468)
  ctx.strokeStyle = '#7e2620'
  ctx.lineWidth = 8
  ctx.strokeRect(46, 46, 420, 420)
  ctx.strokeStyle = '#d9b060'
  ctx.lineWidth = 4
  ctx.strokeRect(62, 62, 388, 388)
  // 中央菱形織紋
  ctx.strokeStyle = 'rgba(218, 175, 88, 0.55)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(256, 110)
  ctx.lineTo(400, 256)
  ctx.lineTo(256, 402)
  ctx.lineTo(112, 256)
  ctx.closePath()
  ctx.stroke()
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeStainedWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 384
  const ctx = c.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, 0, 384)
  grad.addColorStop(0, '#1e325c')
  grad.addColorStop(0.55, '#2b4775')
  grad.addColorStop(1, '#18253f')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 384)
  // 月暈
  const moon = ctx.createRadialGradient(168, 92, 6, 168, 92, 68)
  moon.addColorStop(0, 'rgba(230, 242, 255, 0.92)')
  moon.addColorStop(0.35, 'rgba(155, 195, 245, 0.42)')
  moon.addColorStop(1, 'rgba(30, 50, 92, 0)')
  ctx.fillStyle = moon
  ctx.fillRect(0, 0, 256, 384)
  // 鉛條菱格窗櫺
  ctx.strokeStyle = '#121318'
  ctx.lineWidth = 4
  for (let i = -384; i < 640; i += 36) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i + 256, 384)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(i + 256, 0)
    ctx.lineTo(i, 384)
    ctx.stroke()
  }
  ctx.lineWidth = 10
  ctx.strokeRect(4, 4, 248, 376)
  ctx.beginPath()
  ctx.moveTo(128, 0)
  ctx.lineTo(128, 384)
  ctx.moveTo(0, 192)
  ctx.lineTo(256, 192)
  ctx.stroke()
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeTavernSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 160
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#2d1a0f'
  ctx.fillRect(0, 0, 512, 160)
  ctx.strokeStyle = '#d4a348'
  ctx.lineWidth = 6
  ctx.strokeRect(10, 10, 492, 140)
  ctx.strokeStyle = 'rgba(212, 163, 72, 0.45)'
  ctx.lineWidth = 2
  ctx.strokeRect(20, 20, 472, 120)
  const simplified = useSettings().uiLanguage === 'zh-Hans'
  ctx.fillStyle = '#f4d993'
  ctx.font = 'bold 48px "Noto Serif SC", "Noto Serif TC", serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(simplified ? '炉 火 酒 馆' : '爐 火 酒 館', 256, 68)
  ctx.fillStyle = '#c89e52'
  ctx.font = 'bold 20px serif'
  ctx.fillText('THE HEARTHFIRE TAVERN', 256, 114)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeNoticeBoardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 384
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#3c2516'
  ctx.fillRect(0, 0, 512, 384)
  const notes = [
    { x: 28, y: 30, w: 120, h: 145, rot: -0.04, col: '#ead7b0' },
    { x: 175, y: 24, w: 138, h: 155, rot: 0.03, col: '#f2e2be' },
    { x: 342, y: 38, w: 132, h: 135, rot: -0.02, col: '#e4cca0' },
    { x: 52, y: 205, w: 140, h: 142, rot: 0.05, col: '#ebd9b2' },
    { x: 222, y: 198, w: 128, h: 150, rot: -0.04, col: '#f4e6c6' },
    { x: 368, y: 195, w: 112, h: 148, rot: 0.04, col: '#e2c99b' },
  ]
  for (const n of notes) {
    ctx.save()
    ctx.translate(n.x + n.w / 2, n.y + n.h / 2)
    ctx.rotate(n.rot)
    ctx.fillStyle = n.col
    ctx.fillRect(-n.w / 2, -n.h / 2, n.w, n.h)
    ctx.fillStyle = '#4a331d'
    ctx.fillRect(-n.w / 2 + 12, -n.h / 2 + 22, n.w - 24, 10)
    for (let l = 0; l < 5; l++) {
      ctx.fillStyle = 'rgba(74, 51, 29, 0.55)'
      ctx.fillRect(-n.w / 2 + 12, -n.h / 2 + 44 + l * 16, n.w - 28 - (l % 2) * 18, 5)
    }
    // 紅蠟封與圖釘
    ctx.fillStyle = '#a82218'
    ctx.beginPath()
    ctx.arc(0, -n.h / 2 + 10, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeChessboardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')!
  const step = 32
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#e6d3ad' : '#2f2015'
      ctx.fillRect(col * step, r * step, step, step)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ======================== 桌面 3D 擺件建模 ========================

function makeChessPiece(kind: 'king' | 'queen' | 'rook' | 'bishop' | 'pawn', isLight: boolean): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({
    color: isLight ? 0xefe2c6 : 0x221a16,
    roughness: isLight ? 0.34 : 0.28,
    metalness: isLight ? 0.08 : 0.22,
  })
  const profiles: Record<string, [number, number][]> = {
    pawn: [[0, 0], [0.14, 0], [0.14, 0.05], [0.1, 0.11], [0.06, 0.26], [0.09, 0.31], [0.05, 0.35], [0.095, 0.43], [0.07, 0.49], [0, 0.51]],
    rook: [[0, 0], [0.16, 0], [0.16, 0.06], [0.11, 0.14], [0.095, 0.42], [0.14, 0.47], [0.14, 0.57], [0.1, 0.57], [0.1, 0.52], [0, 0.52]],
    bishop: [[0, 0], [0.15, 0], [0.15, 0.06], [0.1, 0.14], [0.065, 0.38], [0.11, 0.49], [0.075, 0.6], [0.035, 0.66], [0, 0.69]],
    queen: [[0, 0], [0.17, 0], [0.17, 0.06], [0.12, 0.15], [0.075, 0.46], [0.13, 0.56], [0.09, 0.65], [0.12, 0.72], [0.05, 0.76], [0, 0.78]],
    king: [[0, 0], [0.18, 0], [0.18, 0.07], [0.12, 0.16], [0.08, 0.52], [0.135, 0.62], [0.1, 0.72], [0.13, 0.79], [0.06, 0.82], [0, 0.84]],
  }
  const pts = profiles[kind].map(([r, y]) => new THREE.Vector2(r, y))
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  g.add(mesh)
  if (kind === 'king') {
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.035), mat)
    crossV.position.y = 0.90
    crossV.castShadow = true
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.035), mat)
    crossH.position.y = 0.92
    crossH.castShadow = true
    g.add(crossV, crossH)
  } else if (kind === 'queen') {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), mat)
    orb.position.y = 0.81
    orb.castShadow = true
    g.add(orb)
  }
  return g
}

function buildChessSet(): THREE.Group {
  const group = new THREE.Group()
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.45, metalness: 0.12 })
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xcfa049, roughness: 0.3, metalness: 0.82 })
  const boardTex = makeChessboardTexture()
  const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.42, metalness: 0.05 })

  const base = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.16, 3.7), frameMat)
  base.position.y = 0.08
  base.castShadow = true
  base.receiveShadow = true
  group.add(base)

  const trim = new THREE.Mesh(new THREE.BoxGeometry(3.42, 0.17, 3.42), brassMat)
  trim.position.y = 0.082
  group.add(trim)

  const top = new THREE.Mesh(new THREE.BoxGeometry(3.32, 0.02, 3.32), boardMat)
  top.position.y = 0.17
  top.receiveShadow = true
  group.add(top)

  const cell = 3.32 / 8
  const atSquare = (col: number, row: number) => ({
    x: -3.32 / 2 + (col + 0.5) * cell,
    z: -3.32 / 2 + (row + 0.5) * cell,
  })
  const placements: [number, number, 'king' | 'queen' | 'rook' | 'bishop' | 'pawn', boolean][] = [
    [4, 0, 'king', true], [3, 1, 'queen', true], [0, 0, 'rook', true], [5, 2, 'bishop', true],
    [1, 1, 'pawn', true], [4, 2, 'pawn', true], [6, 1, 'pawn', true],
    [4, 7, 'king', false], [2, 5, 'queen', false], [7, 7, 'rook', false], [2, 6, 'bishop', false],
    [1, 6, 'pawn', false], [4, 5, 'pawn', false], [5, 6, 'pawn', false],
  ]
  for (const [c, r, k, light] of placements) {
    const p = makeChessPiece(k, light)
    const sq = atSquare(c, r)
    p.position.set(sq.x, 0.18, sq.z)
    group.add(p)
  }
  const fallen1 = makeChessPiece('pawn', true)
  fallen1.position.set(2.2, 0.11, -0.45)
  fallen1.rotation.set(Math.PI / 2, 0.4, 0.8)
  group.add(fallen1)
  const fallen2 = makeChessPiece('bishop', false)
  fallen2.position.set(2.05, 0.12, 0.72)
  fallen2.rotation.set(Math.PI / 2, -0.3, -0.6)
  group.add(fallen2)

  return group
}

function buildCandelabra(): { group: THREE.Group; flameMesh: THREE.Mesh; light: THREE.PointLight } {
  const g = new THREE.Group()
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a84c, roughness: 0.26, metalness: 0.85 })
  const wax = new THREE.MeshStandardMaterial({ color: 0xf4ebd2, roughness: 0.72 })

  const pts = [
    [0, 0], [0.55, 0], [0.52, 0.08], [0.36, 0.14], [0.16, 0.24],
    [0.12, 0.65], [0.22, 0.78], [0.1, 0.88], [0.13, 1.05], [0.34, 1.12], [0.32, 1.2], [0, 1.18],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const stand = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), brass)
  stand.castShadow = true
  stand.receiveShadow = true
  g.add(stand)

  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.155, 1.05, 16), wax)
  candle.position.y = 1.68
  candle.castShadow = true
  g.add(candle)

  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd76a })
  const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.28, 12), flameMat)
  flameMesh.position.y = 2.34
  g.add(flameMesh)

  const light = new THREE.PointLight(0xffb552, 14, 11, 1.6)
  light.position.set(0, 2.55, 0)
  light.castShadow = false
  g.add(light)

  return { group: g, flameMesh, light }
}

function buildDiceCluster(envMap?: THREE.Texture | null, loadout?: DiceSlotLoadout): THREE.Group {
  return buildDetailedDiceCluster(envMap, loadout)
}

function buildCompassAndScroll(): THREE.Group {
  const g = new THREE.Group()
  const brass = new THREE.MeshStandardMaterial({ color: 0xd4a448, roughness: 0.28, metalness: 0.85 })
  const dialMat = new THREE.MeshStandardMaterial({ color: 0xf3e5c3, roughness: 0.5 })
  const redMat = new THREE.MeshStandardMaterial({ color: 0xaa241b, roughness: 0.4 })

  const comp = new THREE.Group()
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.56, 0.14, 24), brass)
  rim.position.y = 0.07
  rim.castShadow = true
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.15, 24), dialMat)
  dial.position.y = 0.075
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.64), redMat)
  needle.position.y = 0.165
  needle.rotation.y = 0.55
  comp.add(rim, dial, needle)
  comp.position.set(-0.65, 0, 0.25)
  g.add(comp)

  const parchment = new THREE.MeshStandardMaterial({ color: 0xead8b1, roughness: 0.78 })
  const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.95, 16), parchment)
  scroll.rotation.z = Math.PI / 2
  scroll.rotation.y = 0.24
  scroll.position.set(0.65, 0.22, -0.22)
  scroll.castShadow = true
  const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.22, 16), redMat)
  ribbon.rotation.z = Math.PI / 2
  ribbon.rotation.y = 0.24
  ribbon.position.set(0.65, 0.22, -0.22)
  g.add(scroll, ribbon)

  return g
}

function buildGoblet(): THREE.Group {
  const g = new THREE.Group()
  const gold = new THREE.MeshStandardMaterial({ color: 0xdda844, roughness: 0.2, metalness: 0.9 })
  const pts = [
    [0, 0], [0.32, 0], [0.28, 0.07], [0.09, 0.15], [0.07, 0.46],
    [0.14, 0.54], [0.27, 0.7], [0.30, 0.96], [0.26, 0.96], [0.23, 0.72], [0.08, 0.54], [0, 0.52],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const cup = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), gold)
  cup.castShadow = true
  cup.receiveShadow = true
  g.add(cup)
  return g
}

// ======================== 中世紀酒館 3D 實景傢俱與室內建模 ========================

function makeTurnedTableLeg(woodMat: THREE.Material, goldMat: THREE.Material, legHeight: number): THREE.Group {
  const g = new THREE.Group()
  // 車削葫蘆鼓腹大桌腿（從地板 y=0 升到 y=legHeight）
  const pts = [
    [0, 0], [0.56, 0], [0.56, 0.45], [0.40, 0.65], [0.28, 1.05],
    [0.44, 1.75], [0.52, 2.45], [0.46, 3.10], [0.28, 3.65],
    [0.42, 4.15], [0.48, 4.65], [0.52, legHeight], [0, legHeight],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const shaft = new THREE.Mesh(new THREE.LatheGeometry(pts, 18), woodMat)
  shaft.castShadow = true
  shaft.receiveShadow = true
  g.add(shaft)

  // 上下包金銅箍環
  for (const ry of [0.68, 3.68]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 10, 20), goldMat)
    ring.rotation.x = Math.PI / 2
    ring.position.y = ry
    g.add(ring)
  }
  return g
}

function makeTavernChair(woodMat: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  // 椅面（距地板約 2.8）
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.24, 2.2), woodMat)
  seat.position.y = 2.8
  seat.castShadow = true
  seat.receiveShadow = true
  g.add(seat)

  // 四條椅腿
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.9, 0.9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.8, 0.24), woodMat)
      leg.position.set(sx, 1.4, sz)
      leg.castShadow = true
      g.add(leg)
    }
  }
  // 高背木椅背
  for (const sx of [-0.95, 0.95]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.5, 0.24), woodMat)
    post.position.set(sx, 4.55, -0.9)
    post.castShadow = true
    g.add(post)
  }
  for (const ry of [3.9, 5.0, 5.95]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.34, 0.16), woodMat)
    slat.position.set(0, ry, -0.9)
    g.add(slat)
  }
  return g
}

function makeOakBarrel(woodMat: THREE.Material, ironMat: THREE.Material, scale = 1): THREE.Group {
  const g = new THREE.Group()
  const pts = [
    [0, 0], [0.95, 0], [1.12, 0.55], [1.22, 1.35], [1.12, 2.15], [0.95, 2.7], [0, 2.7],
  ].map(([r, y]) => new THREE.Vector2(r * scale, y * scale))
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 18), woodMat)
  body.castShadow = true
  body.receiveShadow = true
  g.add(body)

  for (const fy of [0.35, 0.95, 1.75, 2.35]) {
    const r = (fy < 0.6 || fy > 2.1 ? 1.08 : 1.21) * scale
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045 * scale, 8, 22), ironMat)
    hoop.rotation.x = Math.PI / 2
    hoop.position.y = fy * scale
    g.add(hoop)
  }
  return g
}

function makeAleMug(woodMat: THREE.Material, brassMat: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.62, 14), woodMat)
  cup.position.y = 0.31
  const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.275, 0.07, 14), brassMat)
  hoop.position.y = 0.22
  const foam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: 0xf2e6c8, roughness: 0.9 }),
  )
  foam.position.y = 0.62
  g.add(cup, hoop, foam)
  return g
}

function buildMedievalTavern(
  sceneObj: THREE.Scene,
  floorY: number,
  woodMat: THREE.Material,
  darkWoodMat: THREE.Material,
  solidGoldMat: THREE.Material,
): {
  hearthFlame: THREE.Group
  hearthLight: THREE.PointLight
  chandelier: THREE.Group
  chandelierLight: THREE.PointLight
  sconceFlames: THREE.Mesh[]
} {
  const tavern = new THREE.Group()
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x26262a, roughness: 0.45, metalness: 0.85 })
  const stoneTex = makeStoneWallTexture()
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.88, metalness: 0.04 })
  const timberMat = new THREE.MeshStandardMaterial({ map: makeWalnutWoodTexture(2, 6), color: 0x7c5840, roughness: 0.72 })
  const plasterMat = new THREE.MeshStandardMaterial({ color: 0x5c4a38, roughness: 0.9 })
  const flameBasic = new THREE.MeshBasicMaterial({ color: 0xffc857 })

  const RW = 44 // X: -22..+22
  const RD = 38 // Z: -18..+20
  const wallH = 17.5

  // 1. 橡木寬木板地板 + 跑團桌下的暗紅金邊大地毯
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(RW, RD),
    new THREE.MeshStandardMaterial({ map: makePlankFloorTexture(), roughness: 0.74, metalness: 0.06 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(0, floorY, 1)
  floor.receiveShadow = true
  tavern.add(floor)

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(22.5, 16.5),
    new THREE.MeshStandardMaterial({ map: makeRugTexture(), roughness: 0.92 }),
  )
  rug.rotation.x = -Math.PI / 2
  rug.position.set(0, floorY + 0.02, 0)
  rug.receiveShadow = true
  tavern.add(rug)

  // 2. 四面中世紀石砌半木牆面
  const makeWall = (w: number, h: number, x: number, z: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), stoneMat)
    m.position.set(x, floorY + h / 2, z)
    m.rotation.y = ry
    m.receiveShadow = true
    tavern.add(m)
  }
  makeWall(RW, wallH, 0, -18, 0)         // 前牆（壁爐與彩窗）
  makeWall(RW, wallH, 0, 20, Math.PI)    // 後牆（酒館大門、懸賞欄、樓梯）
  makeWall(RD, wallH, -22, 1, Math.PI / 2)   // 左牆（橡木吧台與酒架）
  makeWall(RD, wallH, 22, 1, -Math.PI / 2)   // 右牆（月夜拱窗與酒客鄰桌）

  // 深色傾斜木屋頂與粗壯人字橫梁
  const roofL = new THREE.Mesh(new THREE.PlaneGeometry(RD + 2, 26), darkWoodMat)
  roofL.position.set(-11, floorY + wallH + 2.8, 1)
  roofL.rotation.set(0, Math.PI / 2, -0.32)
  roofL.rotation.order = 'YXZ'
  // 直接用兩塊斜坡頂盒更穩妥無背面剔除問題
  const pitchRoofL = new THREE.Mesh(new THREE.BoxGeometry(25, 0.45, RD + 2), darkWoodMat)
  pitchRoofL.position.set(-11.2, floorY + wallH + 2.1, 1)
  pitchRoofL.rotation.z = 0.24
  tavern.add(pitchRoofL)

  const pitchRoofR = new THREE.Mesh(new THREE.BoxGeometry(25, 0.45, RD + 2), darkWoodMat)
  pitchRoofR.position.set(11.2, floorY + wallH + 2.1, 1)
  pitchRoofR.rotation.z = -0.24
  tavern.add(pitchRoofR)

  // 半木結構立柱 + 橫跨大廳的粗木橫梁
  for (const bz of [-15, -7, 1, 9, 17]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(RW, 0.95, 0.85), timberMat)
    beam.position.set(0, floorY + wallH - 0.6, bz)
    tavern.add(beam)

    // 兩端牆邊粗立柱與斜撐
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, wallH, 0.9), timberMat)
      col.position.set(sx * (RW / 2 - 0.45), floorY + wallH / 2, bz)
      tavern.add(col)

      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.4, 0.55), timberMat)
      brace.position.set(sx * (RW / 2 - 1.9), floorY + wallH - 2.3, bz)
      brace.rotation.z = sx * 0.68
      tavern.add(brace)
    }
  }

  // 3. 正前方：熊熊燃燒的巨型中世紀石砌壁爐（抬頭即可見！）
  const hearth = new THREE.Group()
  hearth.position.set(0.2, floorY, -16.8)

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(7.2, wallH + 3, 2.4), stoneMat)
  chimney.position.set(0, (wallH + 3) / 2, -0.2)
  hearth.add(chimney)

  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(1.75, 5.4, 2.8), stoneMat)
  leftPillar.position.set(-2.75, 2.7, 0.4)
  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(1.75, 5.4, 2.8), stoneMat)
  rightPillar.position.set(2.75, 2.7, 0.4)
  const mantel = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.65, 3.2), timberMat)
  mantel.position.set(0, 5.55, 0.65)
  const hearthBack = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 5.0, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x160d0a, roughness: 0.98 }),
  )
  hearthBack.position.set(0, 2.5, 0.25)
  hearth.add(leftPillar, rightPillar, mantel, hearthBack)

  // 壁爐內燃燒原木與多層跳動火焰
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 2.5, 10), darkWoodMat)
    log.rotation.z = Math.PI / 2 + (i - 1) * 0.16
    log.rotation.y = (i - 1) * 0.25
    log.position.set((i - 1) * 0.22, 0.45 + i * 0.12, 0.85)
    hearth.add(log)
  }
  const hearthFlame = new THREE.Group()
  hearthFlame.position.set(0, 0.75, 0.95)
  const fOuter = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.6, 10), new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.88 }))
  fOuter.position.y = 1.2
  const fMid = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.1, 10), new THREE.MeshBasicMaterial({ color: 0xffaa2b, transparent: true, opacity: 0.92 }))
  fMid.position.set(0.22, 1.0, 0.15)
  const fCore = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.5, 8), new THREE.MeshBasicMaterial({ color: 0xfff0a8 }))
  fCore.position.set(-0.15, 0.78, 0.22)
  hearthFlame.add(fOuter, fMid, fCore)
  hearth.add(hearthFlame)

  const hearthLight = new THREE.PointLight(0xff8a30, 58, 30, 1.35)
  hearthLight.position.set(0, 2.6, 2.6)
  hearth.add(hearthLight)

  // 壁爐台上的酒館招牌「爐火酒館」與盾劍紋章
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 2.1, 0.28),
    new THREE.MeshStandardMaterial({ map: makeTavernSignTexture(), roughness: 0.55 }),
  )
  signMesh.position.set(0, 8.6, 1.15)
  hearth.add(signMesh)

  const shield = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.82, 0.18, 6), ironMat)
  shield.rotation.x = Math.PI / 2
  shield.position.set(0, 6.9, 1.18)
  const shieldRim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 8, 6), solidGoldMat)
  shieldRim.position.set(0, 6.9, 1.24)
  hearth.add(shield, shieldRim)

  tavern.add(hearth)

  // 4. 彩繪月夜鉛條拱窗（前牆兩側 + 右牆兩扇，透出月色冷光）
  const winTex = makeStainedWindowTexture()
  const winMat = new THREE.MeshStandardMaterial({
    map: winTex,
    emissive: new THREE.Color(0x284a82),
    emissiveMap: winTex,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  })
  const addWindow = (x: number, z: number, ry: number) => {
    const wg = new THREE.Group()
    wg.position.set(x, floorY + 8.6, z)
    wg.rotation.y = ry
    const frame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 6.4, 0.45), timberMat)
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 5.7), winMat)
    pane.position.z = 0.25
    wg.add(frame, pane)
    tavern.add(wg)
  }
  addWindow(-12.5, -17.7, 0)
  addWindow(12.5, -17.7, 0)
  addWindow(21.7, -5.5, -Math.PI / 2)
  addWindow(21.7, 6.5, -Math.PI / 2)

  // 5. 左側：中世紀酒館橡木長吧台 + 高聳酒架 + 酒瓶酒桶 + 圓木高腳凳
  const barGroup = new THREE.Group()
  barGroup.position.set(-16.2, floorY, -1.5)

  const barCounter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.8, 16.5), woodMat)
  barCounter.position.set(0, 1.9, 0)
  barCounter.castShadow = true
  barCounter.receiveShadow = true
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.34, 17.0), timberMat)
  barTop.position.set(0.15, 3.92, 0)
  const barRail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 16.2, 10), solidGoldMat)
  barRail.rotation.x = Math.PI / 2
  barRail.position.set(1.68, 0.72, 0)
  barGroup.add(barCounter, barTop, barRail)

  // 吧台前 5 張圓木高腳凳
  for (const sz of [-6.0, -3.0, 0, 3.0, 6.0]) {
    const stool = new THREE.Group()
    stool.position.set(2.8, 0, sz)
    const sTop = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.22, 16), timberMat)
    sTop.position.y = 2.65
    const sLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 2.6, 10), woodMat)
    sLeg.position.y = 1.3
    stool.add(sTop, sLeg)
    barGroup.add(stool)
  }

  // 吧台上的大橫置酒桶與木啤酒杯
  const tapBarrel = makeOakBarrel(woodMat, ironMat, 0.78)
  tapBarrel.rotation.z = Math.PI / 2
  tapBarrel.position.set(0.5, 4.95, -5.2)
  barGroup.add(tapBarrel)
  for (const mz of [-2.2, 0.6, 3.8]) {
    const mug = makeAleMug(woodMat, solidGoldMat)
    mug.position.set(0.7, 4.1, mz)
    barGroup.add(mug)
  }

  // 吧台後靠左牆三層酒架與彩色酒瓶
  const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9.6, 16.0), darkWoodMat)
  shelfBack.position.set(-4.8, 4.8, 0)
  barGroup.add(shelfBack)
  const bottleColors = [0x1c6b3a, 0x8f3a12, 0xb8741e, 0x6b1826, 0x265678]
  for (let lv = 0; lv < 3; lv++) {
    const sy = 3.6 + lv * 2.3
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 15.6), timberMat)
    plank.position.set(-4.2, sy, 0)
    barGroup.add(plank)
    for (let bi = -6; bi <= 6; bi++) {
      if ((bi + lv) % 4 === 0) continue
      const col = bottleColors[Math.abs(bi * 3 + lv) % bottleColors.length]!
      const bMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.18, metalness: 0.25 })
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.85, 10), bMat)
      body.position.set(-4.1, sy + 0.55, bi * 1.12)
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.35, 8), bMat)
      neck.position.set(-4.1, sy + 1.12, bi * 1.12)
      barGroup.add(body, neck)
    }
  }
  tavern.add(barGroup)

  // 6. 右側：兩張酒客鄰桌 + 木長凳 + 疊放橡木啤酒桶
  for (const tz of [-5.5, 5.5]) {
    const sideT = new THREE.Group()
    sideT.position.set(16.2, floorY, tz)
    const top = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.34, 6.2), woodMat)
    top.position.y = 3.8
    sideT.add(top)
    for (const lx of [-1.7, 1.7]) {
      for (const lz of [-2.4, 2.4]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.8, 0.35), darkWoodMat)
        l.position.set(lx, 1.9, lz)
        sideT.add(l)
      }
    }
    // 長凳
    for (const bx of [-3.1, 3.1]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.24, 5.4), timberMat)
      bench.position.set(bx, 2.1, 0)
      sideT.add(bench)
    }
    // 桌上的酒杯與小蠟燭
    const m1 = makeAleMug(woodMat, solidGoldMat)
    m1.position.set(-0.7, 3.98, -1.1)
    const m2 = makeAleMug(woodMat, solidGoldMat)
    m2.position.set(0.8, 3.98, 1.2)
    sideT.add(m1, m2)
    tavern.add(sideT)
  }

  // 牆角堆放的大橡木啤酒桶
  const barrelSpots: [number, number, number][] = [
    [-19.2, -13.5, 1.1], [-16.6, -14.2, 1.0], [-18.2, 14.5, 1.15],
    [18.8, -14.0, 1.15], [16.3, -14.8, 0.98], [18.5, 14.8, 1.1],
  ]
  for (const [bx, bz, sc] of barrelSpots) {
    const b = makeOakBarrel(woodMat, ironMat, sc)
    b.position.set(bx, floorY, bz)
    tavern.add(b)
  }

  // 7. 後牆（回頭可見！）：厚重拱頂酒館大門 + 冒險者懸賞委託布告欄 + 通往二樓木樓梯
  const doorGroup = new THREE.Group()
  doorGroup.position.set(0, floorY, 19.65)
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(6.8, 9.6, 0.8), timberMat)
  doorFrame.position.y = 4.8
  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(5.6, 8.8, 0.45), darkWoodMat)
  doorLeaf.position.set(0, 4.4, -0.25)
  for (const hy of [2.4, 6.4]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.26, 0.12), ironMat)
    strap.position.set(0, hy, -0.52)
    doorGroup.add(strap)
  }
  const ringHandle = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 8, 16), solidGoldMat)
  ringHandle.position.set(1.6, 4.1, -0.56)
  doorGroup.add(doorFrame, doorLeaf, ringHandle)
  tavern.add(doorGroup)

  // 冒險者懸賞委託布告欄
  const boardGroup = new THREE.Group()
  boardGroup.position.set(-9.5, floorY + 6.4, 19.45)
  const bFrame = new THREE.Mesh(new THREE.BoxGeometry(6.6, 5.0, 0.35), timberMat)
  const bFace = new THREE.Mesh(
    new THREE.PlaneGeometry(5.9, 4.3),
    new THREE.MeshStandardMaterial({ map: makeNoticeBoardTexture(), roughness: 0.82 }),
  )
  bFace.rotation.y = Math.PI
  bFace.position.z = -0.2
  boardGroup.add(bFrame, bFace)
  tavern.add(boardGroup)

  // 右後角通往二樓客房的木樓梯與扶手
  const stairs = new THREE.Group()
  stairs.position.set(11.5, floorY, 17.8)
  for (let i = 0; i < 11; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.48, 1.35), timberMat)
    step.position.set(i * 0.85, i * 0.92 + 0.45, 0)
    stairs.add(step)
  }
  const railBar = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.26, 0.26), timberMat)
  railBar.position.set(4.5, 7.6, -0.6)
  railBar.rotation.z = 0.82
  stairs.add(railBar)
  tavern.add(stairs)

  // 8. 頭頂巨型鍛鐵輪形大吊燈（抬頭仰望超有感！）
  const chandelier = new THREE.Group()
  chandelier.position.set(0.4, floorY + wallH - 5.2, -0.4)

  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6.2, 8), ironMat)
  chain.position.y = 3.2
  chandelier.add(chain)

  const wheel = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.16, 10, 28), ironMat)
  wheel.rotation.x = Math.PI / 2
  chandelier.add(wheel)

  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.12, 0.12), ironMat)
    spoke.rotation.y = (i * Math.PI) / 4
    chandelier.add(spoke)
  }
  const sconceFlames: THREE.Mesh[] = []
  const waxMat = new THREE.MeshStandardMaterial({ color: 0xf4e8ca, roughness: 0.75 })
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2
    const cx = Math.cos(ang) * 3.4
    const cz = Math.sin(ang) * 3.4
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.14, 0.12, 10), solidGoldMat)
    dish.position.set(cx, 0.18, cz)
    const cdl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.72, 10), waxMat)
    cdl.position.set(cx, 0.58, cz)
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 8), flameBasic)
    fl.position.set(cx, 1.08, cz)
    chandelier.add(dish, cdl, fl)
    sconceFlames.push(fl)
  }
  const chandelierLight = new THREE.PointLight(0xffcb78, 72, 42, 1.25)
  chandelierLight.position.set(0, -0.6, 0)
  chandelier.add(chandelierLight)
  tavern.add(chandelier)

  // 9. 四面牆壁鐵藝火把壁燈（讓 360° 每個方向都有暖光層次）
  const sconces: [number, number, number][] = [
    [-7.5, -17.2, 0], [8.0, -17.2, 0],
    [-21.2, -9.0, Math.PI / 2], [-21.2, 7.5, Math.PI / 2],
    [21.2, 0.5, -Math.PI / 2],
    [-5.5, 19.2, Math.PI], [6.5, 19.2, Math.PI],
  ]
  for (const [sx, sz, ry] of sconces) {
    const sg = new THREE.Group()
    sg.position.set(sx, floorY + 7.2, sz)
    sg.rotation.y = ry
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.2, 0.55), ironMat)
    const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 1.1, 8), woodMat)
    torch.position.set(0, 0.45, 0.35)
    torch.rotation.x = 0.22
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 8), flameBasic)
    fl.position.set(0, 1.2, 0.46)
    sg.add(bracket, torch, fl)
    sconceFlames.push(fl)
    tavern.add(sg)
  }
  // 吧台與後牆補光（柔和不喧賓奪主）
  const barWarm = new THREE.PointLight(0xffb45c, 26, 22, 1.4)
  barWarm.position.set(-13.5, floorY + 8.0, -1.5)
  tavern.add(barWarm)

  const backWarm = new THREE.PointLight(0xffb86a, 24, 24, 1.4)
  backWarm.position.set(0, floorY + 8.5, 14.5)
  tavern.add(backWarm)

  // 10. 圍繞跑團大桌擺放的 3 張酒館高背實木椅（對面、左、右）
  const chairOpp = makeTavernChair(woodMat)
  chairOpp.position.set(0.4, floorY, -8.2)
  chairOpp.rotation.y = 0.14
  tavern.add(chairOpp)

  const chairLeft = makeTavernChair(woodMat)
  chairLeft.position.set(-10.8, floorY, 0.4)
  chairLeft.rotation.y = Math.PI / 2 - 0.18
  tavern.add(chairLeft)

  const chairRight = makeTavernChair(woodMat)
  chairRight.position.set(10.8, floorY, -0.6)
  chairRight.rotation.y = -Math.PI / 2 + 0.22
  tavern.add(chairRight)

  // 我坐著的椅子（低頭往後轉可見椅邊）
  const myChair = makeTavernChair(woodMat)
  myChair.position.set(EYE_POS.x, floorY, EYE_POS.z + 0.65)
  myChair.rotation.y = Math.PI
  tavern.add(myChair)

  // 牆面壁掛補色（略微柔和的木屋抹灰腰線）
  const wainscotF = new THREE.Mesh(new THREE.BoxGeometry(RW, 0.22, 0.28), plasterMat)
  wainscotF.position.set(0, floorY + 4.2, -17.85)
  tavern.add(wainscotF)

  sceneObj.add(tavern)
  return { hearthFlame, hearthLight, chandelier, chandelierLight, sconceFlames }
}

function loadMapTexture(url: string) {
  if (!texLoader || !mapMat || !renderer) return
  texLoader.load(url, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = renderer?.capabilities.getMaxAnisotropy() ?? 8
    mapMat!.map = tex
    mapMat!.needsUpdate = true
  })
}

// ======================== 第一人稱「原位轉頭」指標互動 ========================

let isDragging = false
let isOrbitDragging = false
let atlasDragMode: 'none' | 'pan' | 'orbit' = 'none'
let lastX = 0
let lastY = 0
/** 手機 3D 戰鬥雙指旋轉與捏合縮放（單指完全放行給戰棋格與立牌點擊／拖拽） */
const combatTouches = new Map<number, { x: number; y: number }>()
let lastCombatPinchDist = 0
let lastCombatPinchMidX = 0
let lastCombatPinchMidY = 0

function readCombatPinch() {
  const pts = [...combatTouches.values()]
  if (pts.length < 2) return null
  const [a, b] = [pts[0]!, pts[1]!]
  return {
    dist: Math.max(14, Math.hypot(b.x - a.x, b.y - a.y)),
    midX: (a.x + b.x) * 0.5,
    midY: (a.y + b.y) * 0.5,
  }
}
const atlasRaycaster = new THREE.Raycaster()
const atlasHitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.04)
const atlasHitVec = new THREE.Vector3()

function isScrollableHudTarget(target: EventTarget | null): boolean {
  let node = target instanceof HTMLElement ? target : null
  while (node && node !== document.body) {
    if (node.classList.contains('scene-3d') || node.classList.contains('tabletop-combat-surface')) return false
    const style = window.getComputedStyle(node)
    const oy = style.overflowY
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 2) return true
    node = node.parentElement
  }
  return false
}

function onWindowPointerDown(e: PointerEvent) {
  if (e.pointerType === 'touch' && (props.combatActive || combatProgress > 0) && container.value?.contains(e.target as Node)) {
    combatTouches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (combatTouches.size >= 2) {
      const m = readCombatPinch()
      if (m) {
        lastCombatPinchDist = m.dist
        lastCombatPinchMidX = m.midX
        lastCombatPinchMidY = m.midY
      }
      e.preventDefault()
    }
    return
  }
  if (atlasPhase === 'open' && e.button === 1) {
    if ((e.target as HTMLElement)?.closest?.('.wm-hud, .wc3-travel-panel')) return
    atlasDragMode = 'orbit'
    lastX = e.clientX
    lastY = e.clientY
    e.preventDefault()
    return
  }
  if (!(props.combatActive || combatProgress > 0) || e.button !== 1) return
  isOrbitDragging = true
  lastX = e.clientX
  lastY = e.clientY
  e.preventDefault()
}

function onWindowMouseDown(e: MouseEvent) {
  // 阻止 Windows 瀏覽器中鍵自動滾動圖示彈出（戰鬥與 3D 世界地圖均使用中鍵旋轉視角）
  if ((props.combatActive || combatProgress > 0 || atlasPhase === 'open') && e.button === 1) e.preventDefault()
}

function onWindowPointerMove(e: PointerEvent) {
  if (e.pointerType === 'touch' && combatTouches.has(e.pointerId)) {
    combatTouches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (combatTouches.size >= 2) {
      const m = readCombatPinch()
      if (m && lastCombatPinchDist > 0) {
        const dx = m.midX - lastCombatPinchMidX
        const dy = m.midY - lastCombatPinchMidY
        orbitCombatCamera(-dx * 0.0068, dy * 0.0052, true)
        const zoomDelta = (lastCombatPinchDist - m.dist) * 0.0028
        if (Math.abs(zoomDelta) > 0.0005) zoomCombatCamera(zoomDelta)
      }
      if (m) {
        lastCombatPinchDist = m.dist
        lastCombatPinchMidX = m.midX
        lastCombatPinchMidY = m.midY
      }
    }
    return
  }
  if (atlasDragMode !== 'none') {
    const dx = e.clientX - lastX
    const dy = e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    if (atlasDragMode === 'pan') {
      const panSpeed = atlasCam.dist * 0.00145
      const cos = Math.cos(atlasCam.yaw)
      const sin = Math.sin(atlasCam.yaw)
      atlasCam.goalTx -= (dx * cos + dy * sin) * panSpeed
      atlasCam.goalTz -= (-dx * sin + dy * cos) * panSpeed
      clampAtlasCam()
      emit('atlas-user-pan')
    } else {
      atlasCam.goalYaw -= dx * 0.0062
      atlasCam.goalPitch = Math.max(0.42, Math.min(1.5, atlasCam.goalPitch + dy * 0.0052))
    }
    return
  }
  if (!isOrbitDragging) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  orbitCombatCamera(-dx * 0.0062, dy * 0.0048, true)
}

function onWindowPointerUp(e?: PointerEvent) {
  if (e && combatTouches.has(e.pointerId)) {
    combatTouches.delete(e.pointerId)
    if (combatTouches.size < 2) lastCombatPinchDist = 0
  }
  isOrbitDragging = false
  atlasDragMode = 'none'
}

function onWindowWheel(e: WheelEvent) {
  if (atlasPhase === 'open') {
    if (props.modalPaused || (e.target as HTMLElement)?.closest?.('.wm-hud, .wc3-travel-panel')) return
    e.preventDefault()
    const dir = e.deltaY > 0 ? 1.15 : 0.87
    const prevDist = atlasCam.goalDist
    atlasCam.goalDist = Math.max(ATLAS_MIN_DIST, Math.min(ATLAS_MAX_DIST, atlasCam.goalDist * dir))
    // 放大時朝游標指向的桌面位置輕微拉近，手感更精準
    if (dir < 1 && camera && container.value) {
      const r = container.value.getBoundingClientRect()
      const nx = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1
      const ny = -(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1)
      atlasRaycaster.setFromCamera(_atlasWheelNdc.set(nx, ny), camera)
      if (atlasRaycaster.ray.intersectPlane(atlasHitPlane, atlasHitVec)) {
        const hitAtlasX = atlasHitVec.x / ATLAS_SCALE_X
        const hitAtlasZ = atlasHitVec.z / ATLAS_SCALE_Z
        const pull = (1 - atlasCam.goalDist / prevDist) * 0.55
        atlasCam.goalTx += (hitAtlasX - atlasCam.goalTx) * pull
        atlasCam.goalTz += (hitAtlasZ - atlasCam.goalTz) * pull
      }
    }
    clampAtlasCam()
    return
  }
  if (!(props.combatActive || combatProgress > 0)) return
  if (isScrollableHudTarget(e.target)) return
  e.preventDefault()
  zoomCombatCamera(e.deltaY * 0.00055)
}

function hitTestFlatMap(clientX: number, clientY: number): boolean {
  const el = container.value
  if (!el || !camera || !flatMapMeshRef || !flatMapMeshRef.visible) return false
  if (!props.interactive || props.combatActive || props.worldMapActive || atlasPhase !== 'idle' || combatProgress > 0) {
    return false
  }
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  flatMapNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  )
  flatMapRaycaster.setFromCamera(flatMapNdc, camera)
  const mapHits = flatMapRaycaster.intersectObject(flatMapMeshRef, false)
  if (mapHits.length === 0) return false
  const mapDist = mapHits[0]!.distance
  // 若玩家點在擺放於桌面上的戰鬥書或其他高聳道具上，則不誤觸世界地圖
  const blockers: THREE.Object3D[] = []
  if (battleBook?.root.visible) blockers.push(battleBook.root)
  for (const prop of tabletopProps) {
    if (prop.visible) blockers.push(prop)
  }
  if (blockers.length > 0) {
    const blockerHits = flatMapRaycaster.intersectObjects(blockers, true)
    if (blockerHits.length > 0 && blockerHits[0]!.distance < mapDist - 0.05) {
      return false
    }
  }
  return true
}

function onPointerDown(e: PointerEvent) {
  if (atlasPhase === 'open') {
    if ((e.target as HTMLElement)?.closest?.('.wm-hud, .wc3-travel-panel')) return
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      atlasDragMode = 'orbit'
      e.preventDefault()
    } else if (e.button === 0) {
      atlasDragMode = 'pan'
    } else {
      return
    }
    lastX = e.clientX
    lastY = e.clientY
    ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
    return
  }
  if ((props.combatActive || combatProgress > 0) && e.button === 1) {
    isOrbitDragging = true
    lastX = e.clientX
    lastY = e.clientY
    e.preventDefault()
    ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
    return
  }
  if (!props.interactive || props.combatActive || combatProgress > 0) return
  isDragging = true
  freeDownX = e.clientX
  freeDownY = e.clientY
  freeDownButton = e.button
  freeMoved = false
  lastX = e.clientX
  lastY = e.clientY
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  const el = container.value
  if (el) {
    const r = el.getBoundingClientRect()
    mouseNdcX = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1
    mouseNdcY = ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1
  }
  if (atlasDragMode !== 'none') return
  if (isOrbitDragging) {
    const dx = e.clientX - lastX
    const dy = e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    orbitCombatCamera(-dx * 0.0062, dy * 0.0048, true)
    return
  }
  if (!props.interactive) {
    if (hoveringFlatMap.value) hoveringFlatMap.value = false
    return
  }
  if (!isDragging) {
    hoveringFlatMap.value = hitTestFlatMap(e.clientX, e.clientY)
    return
  }
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  if (!freeMoved && Math.hypot(e.clientX - freeDownX, e.clientY - freeDownY) >= 6) {
    freeMoved = true
    if (hoveringFlatMap.value) hoveringFlatMap.value = false
  }

  // 真正第一人稱原位轉頭：拖動畫面即轉動「我」的視角，位置完全不動！
  lookGoal.yaw += dx * 0.0046
  lookGoal.pitch = Math.max(-1.26, Math.min(0.95, lookGoal.pitch + dy * 0.0042))
}

function onPointerUp(e: PointerEvent) {
  const wasFreeClick =
    e.type === 'pointerup'
    && isDragging
    && freeDownButton === 0
    && !freeMoved
    && Math.hypot(e.clientX - freeDownX, e.clientY - freeDownY) < 6
    && props.interactive
    && !props.combatActive
    && !props.worldMapActive
    && atlasPhase === 'idle'
    && combatProgress <= 0

  if (isDragging || isOrbitDragging || atlasDragMode !== 'none') {
    ;(e.currentTarget as HTMLElement | null)?.releasePointerCapture?.(e.pointerId)
  }
  isDragging = false
  isOrbitDragging = false
  atlasDragMode = 'none'
  freeDownButton = -1
  freeMoved = false

  if (wasFreeClick && hitTestFlatMap(e.clientX, e.clientY)) {
    hoveringFlatMap.value = false
    emit('open-world-map')
  }
}

function onWheel(e: WheelEvent) {
  if (atlasPhase === 'open') return
  if (props.combatActive || combatProgress > 0) {
    e.preventDefault()
    zoomCombatCamera(e.deltaY * 0.00055)
    return
  }
  if (!props.interactive) return
  e.preventDefault()
  // 滾輪縮放視場角（拉近／拉遠焦距），「我」的座位位置始終不動
  lookGoal.fov = Math.max(24, Math.min(68, lookGoal.fov + e.deltaY * 0.025))
}

watch(() => props.mapUrl, (url) => loadMapTexture(url))

watch(() => props.interactive, (on) => {
  if (!on) {
    isDragging = false
    hoveringFlatMap.value = false
    if (!props.combatActive) resetCamera()
  }
})

onMounted(() => {
  const el = container.value
  if (!el) return

  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x120c08)
  scene.fog = new THREE.FogExp2(0x160e09, 0.0135)

  camera = new THREE.PerspectiveCamera(DEFAULT_LOOK.fov, Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight), 0.06, 220)
  camera.rotation.order = 'YXZ'
  camera.position.copy(EYE_POS)

  const isTouchOrCompact = window.matchMedia?.('(pointer: coarse)').matches || el.clientWidth < 960
  const resolveTargetDpr = () => {
    const raw = window.devicePixelRatio || 1
    if (props.mobileCombat) {
      // 手機 3D 戰典限制在 1.5× DPR，顯著降低顯存與填充壓力，避免戰鬥途中 GPU 回收觸發黑屏
      return Math.min(raw, 1.5)
    }
    if (props.combatActive || combatProgress > 0.05) {
      return Math.min(raw, isTouchOrCompact ? 1.5 : 1.75)
    }
    if (atlasPhase !== 'idle') {
      return Math.min(raw, isTouchOrCompact ? 1.35 : 1.5)
    }
    return Math.min(raw, isTouchOrCompact ? 1.35 : 1.5)
  }
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  } catch {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'default' })
    } catch (err) {
      console.warn('WebGL 無法初始化，3D 桌面已自動切換為 2D 兼容背景：', err)
      webglUnavailable.value = true
      emit('projection-ready', null)
      emit('webgl-lost')
      return
    }
  }
  renderer.setPixelRatio(resolveTargetDpr())
  renderer.setSize(Math.max(1, el.clientWidth), Math.max(1, el.clientHeight))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.16
  let webglContextLost = false
  let contextLostTimer: ReturnType<typeof setTimeout> | null = null
  let projectionHandle: CombatProjection | null = null
  const onContextLost = (e: Event) => {
    e.preventDefault()
    webglContextLost = true
    // WebGL 上下文遺失時立即結算任何進行中的 3D 攻擊骰，避免玩家出招 Promise 永久懸掛
    attackDice3D?.cancel()
    attackDiceTelemetry.value = null
    if (contextLostTimer) clearTimeout(contextLostTimer)
    contextLostTimer = setTimeout(() => {
      if (!webglContextLost) return
      console.warn('[Tabletop3DScene] WebGL context lost and did not restore in time; falling back to 2D')
      webglUnavailable.value = true
      emit('projection-ready', null)
      emit('webgl-lost')
    }, 1500)
  }
  const onContextRestored = () => {
    if (contextLostTimer) {
      clearTimeout(contextLostTimer)
      contextLostTimer = null
    }
    webglContextLost = false
    webglUnavailable.value = false
    if (projectionHandle) emit('projection-ready', projectionHandle)
    if (container.value && renderer && camera && scene) {
      const nw = container.value.clientWidth
      const nh = container.value.clientHeight
      if (nw >= 32 && nh >= 32) {
        renderer.setPixelRatio(resolveTargetDpr())
        renderer.setSize(nw, nh)
        camera.aspect = nw / nh
        camera.updateProjectionMatrix()
        fitCombatCamera(nw, nh)
      }
      renderer.shadowMap.needsUpdate = true
      try {
        renderer.render(scene, camera)
      } catch { /* ignore */ }
    }
  }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost, false)
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false)
  const domExt = renderer.domElement as HTMLCanvasElement & {
    __onCtxLost?: (e: Event) => void
    __onCtxRestored?: () => void
    __clearCtxTimer?: () => void
  }
  domExt.__onCtxLost = onContextLost
  domExt.__onCtxRestored = onContextRestored
  domExt.__clearCtxTimer = () => {
    if (contextLostTimer) {
      clearTimeout(contextLostTimer)
      contextLostTimer = null
    }
  }
  el.appendChild(renderer.domElement)

  // Three independent stacking contexts enforce ground < trees < party/enemies.
  // Each CSS renderer and WebGL use the exact same camera, including view offset.
  function makeProjectionRenderer(zIndex: number, layer: string) {
    const projection = new CSS3DRenderer()
    projection.setSize(el.clientWidth, el.clientHeight)
    projection.domElement.dataset.projectionLayer = layer
    Object.assign(projection.domElement.style, {
      position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: String(zIndex),
    })
    el.appendChild(projection.domElement)
    return projection
  }
  cssRenderer = makeProjectionRenderer(1, 'ground')
  obstacleRenderer = makeProjectionRenderer(2, 'obstacle')
  unitRenderer = makeProjectionRenderer(3, 'unit')
  cssScene = new THREE.Scene()
  obstacleScene = new THREE.Scene()
  unitScene = new THREE.Scene()
  const surface = document.createElement('div')
  surface.className = 'tabletop-combat-surface'
  Object.assign(surface.style, {
    width: '1600px', height: '1000px', boxSizing: 'border-box',
    pointerEvents: 'none', backfaceVisibility: 'hidden', transformStyle: 'preserve-3d',
  })
  // Vue owns the teleported grid subtree; Three owns only this stable target/pose.
  combatObject = new CSS3DObject(surface)
  combatObject.rotation.x = -Math.PI / 2
  combatObject.scale.setScalar(SURFACE_SCALE)
  cssScene.add(combatObject)
  battleBook = buildBattleBook()
  const battleAniso = Math.min(renderer.capabilities.getMaxAnisotropy() || 8, 8)
  battleDiorama = new BattleDiorama3D(battleAniso)
  battleBook.root.add(battleDiorama.root)
  scene.add(battleBook.root)
  const syncBattleGrid = (cfg: BattleDioramaConfig | null) => {
    if (props.combatActive && battleBook) {
      battleBook.root.visible = true
      battleBook.root.position.y = 0
      battleBook.root.scale.set(1, 1, 1)
    }
    battleDiorama?.syncGrid(cfg)
    if (battleDiorama) battleDiorama.update(terrainProgress(), 0)
    for (const entry of standees) updateStandee(entry)
    if (renderer) renderer.shadowMap.needsUpdate = true
    if (container.value) fitCombatCamera(container.value.clientWidth, container.value.clientHeight)
  }
  const syncBattleHighlights = (highlights: BattleTileHighlight[]) => {
    battleDiorama?.setHighlights(highlights)
  }
  const syncBattlePath = (cells: BattlePathNode[], danger: boolean) => {
    battleDiorama?.setMovePath(cells, danger)
  }
  attackDiceViewport.value = { width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) }
  // 惰性初始化 3D 實體骰子：電腦端獨立透明覆層；手機 3D 戰鬥直接複用主 renderer（零新增 WebGL Context，徹底避免雙顯存回收黑屏！）
  const ensureAttackDice3D = (): TabletopAttackDice3D | null => {
    if (webglContextLost || webglUnavailable.value || document.hidden) return null
    if (!props.mobileCombat) {
      if (!attackDice3D && container.value) {
        try {
          attackDice3D = new TabletopAttackDice3D(container.value.clientWidth, container.value.clientHeight)
          attackDice3D.domElement.style.display = 'none'
          container.value.appendChild(attackDice3D.domElement)
        } catch (err) {
          console.warn('3D 實體骰子無法初始化 WebGL，將自動降級為數值擲骰：', err)
          attackDice3D = null
        }
      }
      return attackDice3D
    }
    if (!attackDice3D && renderer && container.value) {
      try {
        attackDice3D = new TabletopAttackDice3D(
          container.value.clientWidth,
          container.value.clientHeight,
          { sharedRenderer: renderer },
        )
      } catch (err) {
        console.warn('手機 3D 共享渲染器實體骰子初始化失敗，將降級為數值擲骰：', err)
        attackDice3D = null
      }
    }
    return attackDice3D
  }
  const rollAttackDice = (specs: readonly AttackDieSpec[], meta: AttackDiceRollMeta) => {
    const surfaceLift = battleDiorama ? battleDiorama.getMaxTileHeight() : 0.36
    const dropSurfaceY = OPEN_SURFACE_Y + surfaceLift + 0.02
    const diceInst = ensureAttackDice3D()
    if (!diceInst) {
      const vals = specs.map((s) => 1 + Math.floor(Math.random() * Math.max(1, s.sides)))
      return Promise.resolve({ values: vals, total: vals.reduce((a, b) => a + b, 0) })
    }
    if (diceInst.ownsRenderer) diceInst.domElement.style.display = 'block'
    wakeLoop()
    return diceInst.roll(
      specs,
      props.mobileCombat ? { ...meta, mobileCompact: true } : meta,
      dropSurfaceY,
    )
  }
  const cancelAttackDice = () => {
    if (attackDice3D) {
      attackDice3D.cancel()
      if (attackDice3D.ownsRenderer) attackDice3D.domElement.style.display = 'none'
    }
    attackDiceTelemetry.value = null
  }
  if (import.meta.env.DEV) {
    ;(window as unknown as Record<string, unknown>).__devRollAttackDice = rollAttackDice
  }
  projectionHandle = {
    surface,
    createStandee,
    lunge: lungeStandee,
    orbit: orbitCombatCamera,
    resetOrbit: resetCombatOrbit,
    zoom: zoomCombatCamera,
    syncBattleGrid,
    syncBattleHighlights,
    syncBattlePath,
    rollAttackDice,
    cancelAttackDice,
  }
  emit('projection-ready', projectionHandle)
  fitCombatCamera(el.clientWidth, el.clientHeight)
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  lastCombatTime = performance.now()
  window.addEventListener('pointerdown', onWindowPointerDown, { passive: false })
  window.addEventListener('mousedown', onWindowMouseDown, { passive: false })
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerUp)
  window.addEventListener('wheel', onWindowWheel, { passive: false })
  window.addEventListener('keydown', onAtlasKeyDown)
  window.addEventListener('keyup', onAtlasKeyUp)
  window.addEventListener('blur', clearAtlasPanKeys)
  document.addEventListener('visibilitychange', clearAtlasPanKeys)

  texLoader = new THREE.TextureLoader()

  // 酒館暖金環境光 + 頂部吊燈陰影主光 + 窗外清冷月光補光
  hemiLightRef = new THREE.HemisphereLight(0xffd7a4, 0x3b2314, 0.82)
  scene.add(hemiLightRef)

  const keyLight = new THREE.DirectionalLight(0xffe0ac, 1.85)
  keyLightRef = keyLight
  keyLight.position.set(-4.2, 13.5, 5.8)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(2048, 2048)
  if (props.mobileCombat) {
    // 手機 3D 戰典專屬場景收緊陰影視錐，把 2048×2048 陰影貼圖全部集中在立體書棋盤上，消除鋸齒馬賽克陰影
    keyLight.shadow.camera.left = -7.2
    keyLight.shadow.camera.right = 6.2
    keyLight.shadow.camera.top = 5.6
    keyLight.shadow.camera.bottom = -5.6
  } else {
    keyLight.shadow.camera.left = -13
    keyLight.shadow.camera.right = 13
    keyLight.shadow.camera.top = 11
    keyLight.shadow.camera.bottom = -11
  }
  keyLight.shadow.camera.near = 2
  keyLight.shadow.camera.far = 32
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.024
  scene.add(keyLight)

  const moonRim = new THREE.DirectionalLight(0x7ca2e8, 0.62)
  moonRim.position.set(14, 9, -11)
  scene.add(moonRim)

  const FLOOR_Y = -5.6
  const W = 16.4
  const D = 10.8

  const walnutTex = makeWalnutWoodTexture(3, 3)
  const woodMat = new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.52, metalness: 0.08 })
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x1d120b, roughness: 0.64, metalness: 0.05 })
  const { map: goldMap, bump: goldBump } = makeCarvedGoldTextures()
  const carvedGoldMat = new THREE.MeshStandardMaterial({
    map: goldMap,
    bumpMap: goldBump,
    bumpScale: 0.095,
    roughness: 0.24,
    metalness: 0.82,
    emissive: new THREE.Color(0x4a2e08),
    emissiveIntensity: 0.42,
  })
  const solidGoldMat = new THREE.MeshStandardMaterial({
    color: 0xe6b855,
    roughness: 0.22,
    metalness: 0.85,
    emissive: new THREE.Color(0x3a2406),
    emissiveIntensity: 0.3,
  })

  // ==================== 1. 完整 3D 中世紀酒館大廳 ====================
  const tavernAnim = buildMedievalTavern(scene, FLOOR_Y, woodMat, darkWoodMat, solidGoldMat)
  // Keep the warm light independent: the high combat camera must not see the
  // chandelier geometry between its lens and the tabletop.
  scene.attach(tavernAnim.chandelierLight)

  // ==================== 2. 帶厚重雕花桌腳與桌裙的 3D 鑲金跑團大木桌 ====================
  const tableGroup = new THREE.Group()
  tableGroupRef = tableGroup

  mapMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.04 })
  loadMapTexture(props.mapUrl)
  const mapMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mapMat)
  mapMesh.rotation.x = -Math.PI / 2
  mapMesh.position.y = 0
  mapMesh.receiveShadow = true
  flatMapMeshRef = mapMesh
  tableGroup.add(mapMesh)

  // 左右雕花胡桃木推拉隔斷門（平時隱藏，點打開世界地圖時合攏封桌→門後置換成 3D 世界地圖→再次拉開！）
  tableShutters = buildTableShutters(W, D, woodMat, darkWoodMat, carvedGoldMat, solidGoldMat)
  tableGroup.add(tableShutters.root)

  // 桌底厚板
  const underDeck = new THREE.Mesh(new THREE.BoxGeometry(W + 2.1, 0.56, D + 2.1), darkWoodMat)
  underDeck.position.y = -0.29
  underDeck.castShadow = true
  underDeck.receiveShadow = true
  tableGroup.add(underDeck)

  // 桌裙圍板（apron）與金邊壓線
  const apronH = 0.86
  const apronF = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, apronH, 0.34), woodMat)
  apronF.position.set(0, -0.56 - apronH / 2, D / 2 + 0.25)
  const apronB = apronF.clone()
  apronB.position.z = -(D / 2 + 0.25)
  const apronL = new THREE.Mesh(new THREE.BoxGeometry(0.34, apronH, D + 0.6), woodMat)
  apronL.position.set(-(W / 2 + 0.25), -0.56 - apronH / 2, 0)
  const apronR = apronL.clone()
  apronR.position.x = W / 2 + 0.25
  tableGroup.add(apronF, apronB, apronL, apronR)

  // 四條厚實的 3D 車削雕花桌腳（穩穩踩在地板 y = -5.6 上！）
  const legHeight = Math.abs(FLOOR_Y) - 0.55
  const legOffsets: [number, number][] = [
    [-(W / 2 - 0.55), -(D / 2 - 0.45)],
    [W / 2 - 0.55, -(D / 2 - 0.45)],
    [-(W / 2 - 0.55), D / 2 - 0.45],
    [W / 2 - 0.55, D / 2 - 0.45],
  ]
  for (const [lx, lz] of legOffsets) {
    const leg = makeTurnedTableLeg(woodMat, solidGoldMat, legHeight)
    leg.position.set(lx, FLOOR_Y, lz)
    tableGroup.add(leg)
  }

  // 桌底口字／工字型厚重木拉桿橫撐（讓桌下結構紮實立體）
  const stretcherY = FLOOR_Y + 1.15
  const stretchL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, D - 0.9), woodMat)
  stretchL.position.set(-(W / 2 - 0.55), stretcherY, 0)
  stretchL.castShadow = true
  const stretchR = stretchL.clone()
  stretchR.position.x = W / 2 - 0.55
  const stretchMid = new THREE.Mesh(new THREE.BoxGeometry(W - 1.1, 0.42, 0.48), woodMat)
  stretchMid.position.set(0, stretcherY, 0)
  stretchMid.castShadow = true
  tableGroup.add(stretchL, stretchR, stretchMid)

  // 四周高差顯著的斜紋雕花鎏金邊框
  const addBorderRail = (len: number, posX: number, posZ: number, rotY: number) => {
    const rail = new THREE.Group()
    rail.position.set(posX, 0, posZ)
    rail.rotation.y = rotY

    const innerStep = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.42, 0.34), darkWoodMat)
    innerStep.position.set(0, 0.21, 0.17)
    innerStep.castShadow = true
    innerStep.receiveShadow = true
    rail.add(innerStep)

    const lowerBead = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, len + 0.16, 12), solidGoldMat)
    lowerBead.rotation.z = Math.PI / 2
    lowerBead.position.set(0, 0.41, 0.14)
    lowerBead.castShadow = true
    rail.add(lowerBead)

    const goldStrip = new THREE.Mesh(new THREE.BoxGeometry(len + 0.24, 0.34, 0.56), carvedGoldMat)
    goldStrip.position.set(0, 0.52, 0.40)
    goldStrip.rotation.x = 0.22
    goldStrip.castShadow = true
    goldStrip.receiveShadow = true
    rail.add(goldStrip)

    const topBead = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, len + 0.32, 14), solidGoldMat)
    topBead.rotation.z = Math.PI / 2
    topBead.position.set(0, 0.72, 0.62)
    topBead.castShadow = true
    rail.add(topBead)

    const outerWood = new THREE.Mesh(new THREE.BoxGeometry(len + 1.85, 0.82, 0.88), woodMat)
    outerWood.position.set(0, 0.26, 0.98)
    outerWood.castShadow = true
    outerWood.receiveShadow = true
    rail.add(outerWood)

    const outerGold = new THREE.Mesh(new THREE.BoxGeometry(len + 1.9, 0.1, 0.09), solidGoldMat)
    outerGold.position.set(0, 0.66, 1.40)
    rail.add(outerGold)

    tableGroup.add(rail)
  }

  addBorderRail(W, 0, -D / 2, Math.PI)
  addBorderRail(W, 0, D / 2, 0)
  addBorderRail(D, -W / 2, 0, -Math.PI / 2)
  addBorderRail(D, W / 2, 0, Math.PI / 2)

  // 四角雕花包金角柱頭
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new THREE.Group()
      corner.position.set(sx * (W / 2 + 0.58), 0, sz * (D / 2 + 0.58))
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.84, 1.12), woodMat)
      plinth.position.y = 0.32
      plinth.castShadow = true
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.16, 0.96), solidGoldMat)
      cap.position.y = 0.78
      cap.castShadow = true
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 14), solidGoldMat)
      finial.position.y = 0.96
      finial.castShadow = true
      corner.add(plinth, cap, finial)
      tableGroup.add(corner)
    }
  }

  scene.add(tableGroup)

  // ==================== 3. 跑團桌面 3D 建模小擺件（讓出中央戰典展開區域，沿桌緣擺設） ====================
  const chess = buildChessSet()
  chess.scale.setScalar(0.56)
  chess.position.set(-6.85, 0.002, 2.35)
  chess.rotation.y = Math.PI / 2
  scene.add(chess)

  const candelabra = buildCandelabra()
  candelabra.group.position.set(5.85, 0.002, -3.55)
  scene.add(candelabra.group)

  decorDiceEnvTex = createLuxuryDiceEnvTexture(renderer)
  decorDiceAnchor = new THREE.Group()
  decorDiceAnchor.scale.setScalar(0.85)
  decorDiceAnchor.position.set(5.95, 0.002, 2.15)
  decorDiceAnchor.rotation.y = 0.35
  const dice = decorDiceAnchor
  decorDiceAnchor.add(buildDiceCluster(decorDiceEnvTex, achievementsStore.loadout))
  scene.add(dice)

  const compassScroll = buildCompassAndScroll()
  compassScroll.scale.setScalar(0.82)
  compassScroll.position.set(-5.95, 0.002, -3.85)
  scene.add(compassScroll)

  const goblet = buildGoblet()
  goblet.position.set(6.35, 0.002, -0.75)
  scene.add(goblet)
  tabletopProps.push(chess, candelabra.group, dice, compassScroll, goblet)

  ro = new ResizeObserver(() => {
    if (!container.value || !renderer || !camera || webglContextLost) return
    const nw = container.value.clientWidth
    const nh = container.value.clientHeight
    // 忽略手機切屏、彈窗或輸入法過渡瞬間的 0×0 塌陷尺寸，避免把畫布縮成 1×1 或將相機算飛黑屏
    if (nw < 32 || nh < 32) return
    camera.aspect = nw / nh
    camera.updateProjectionMatrix()
    renderer.setSize(nw, nh)
    cssRenderer?.setSize(nw, nh)
    obstacleRenderer?.setSize(nw, nh)
    unitRenderer?.setSize(nw, nh)
    attackDice3D?.resize(nw, nh)
    attackDiceViewport.value = { width: Math.max(1, nw), height: Math.max(1, nh) }
    fitCombatCamera(nw, nh)
    staticFrameDirty = true
    labelsForceDirty = true
    if (props.suspended || props.modalPaused) return
    // setSize changes the camera-element's transform origin immediately. Updating
    // its matrix only on the next rAF leaves BCR/native hit tests using the old
    // perspective against the new dimensions. Commit every layer atomically.
    const blend = combatProgress * combatProgress * (3 - 2 * combatProgress)
    const view = combatCamera.view
    if (blend > 0 && view?.enabled) {
      camera.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX * blend, view.offsetY * blend, view.width, view.height)
    } else if (camera.view?.enabled) camera.clearViewOffset()
    try {
      renderer.render(scene!, camera)
      cssRenderer?.render(cssScene!, camera)
      obstacleRenderer?.render(obstacleScene!, camera)
      unitRenderer?.render(unitScene!, camera)
    } catch (err) {
      console.warn('[Tabletop3DScene] resize render error:', err)
    }
  })
  ro.observe(el)

  const clock = new THREE.Clock()
  let lastBgRenderTs = 0
  let staticFrameDirty = true
  let bookWasClosed = false
  let loopSuspended = !!props.suspended || !!props.modalPaused || document.hidden
  const scheduleLoop = () => {
    if (loopSuspended || props.suspended || (props.modalPaused && !attackDice3D?.isActive) || animId) return
    animId = requestAnimationFrame(animate)
  }
  const wakeLoop = () => {
    staticFrameDirty = true
    lastCombatTime = performance.now()
    scheduleLoop()
  }
  const syncLoopSuspension = () => {
    const wantSuspend = document.hidden || !!props.suspended || (!!props.modalPaused && !attackDice3D?.isActive)
    if (wantSuspend) {
      loopSuspended = true
      if (animId) {
        cancelAnimationFrame(animId)
        animId = 0
      }
    } else {
      loopSuspended = false
      wakeLoop()
    }
  }
  watch(
    () => [props.suspended, props.modalPaused, props.interactive, props.combatActive, props.worldMapActive, props.mapUrl, props.hereLocation] as const,
    () => {
      syncLoopSuspension()
    },
  )
  const onVisibilityChange = () => {
    clearAtlasPanKeys()
    syncLoopSuspension()
  }
  document.removeEventListener('visibilitychange', clearAtlasPanKeys)
  document.addEventListener('visibilitychange', onVisibilityChange)
  const animate = () => {
    animId = 0
    if (loopSuspended || props.suspended || (props.modalPaused && !attackDice3D?.isActive)) return
    // 頁面在背景或切換到「世界編輯器／提示詞」隱藏桌面時暫停 3D 渲染，釋放主執行緒與 GPU
    if (document.hidden || !container.value || container.value.offsetParent === null) {
      if (props.interactive || props.combatActive || props.worldMapActive || atlasPhase !== 'idle') {
        animId = requestAnimationFrame(animate)
      }
      return
    }

    const now = performance.now()
    const dt = Math.min(0.05, Math.max(0, (now - lastCombatTime) / 1000))
    const previousProgress = combatProgress
    const openDuration = props.mobileCombat ? 1.32 : 2.12
    combatProgress = motionQuery?.matches
      ? (props.combatActive ? 1 : 0)
      : THREE.MathUtils.clamp(combatProgress + dt * (props.combatActive ? 1 / openDuration : -1 / 1.15), 0, 1)

    // 戰鬥旋轉與縮放平滑阻尼插值
    const orbitLerp = 0.2
    const orbitMoving =
      Math.abs(combatOrbitYawGoal - combatOrbitYawCur) > 1e-4
      || Math.abs(combatOrbitPitchGoal - combatOrbitPitchCur) > 1e-4
      || Math.abs(combatZoomGoal - combatZoomCur) > 1e-4
    const cameraMoving =
      Math.abs(lookGoal.yaw - lookCur.yaw) > 1e-4
      || Math.abs(lookGoal.pitch - lookCur.pitch) > 1e-4
      || Math.abs(lookGoal.fov - lookCur.fov) > 0.05
      || Math.abs(eyeYGoal - eyeYCur) > 1e-4
    const inAtlasOrTransition = atlasPhase !== 'idle' || !!props.worldMapActive
    const inCombatOrTransition = !!props.combatActive || combatProgress > 0 || previousProgress > 0 || orbitMoving || cameraMoving || inAtlasOrTransition || !!attackDice3D?.isActive

    // 2D 沙盒地圖／灰石堡展開覆蓋且 3D 桌面完全靜止時：畫完 1 幀靜態背景即徹底停止 rAF 進入零耗電休眠（由 wakeLoop 按需喚醒）；
    // 自由賞桌模式維持流暢 ~15fps 節流，戰鬥／世界輿圖／鏡頭過渡滿幀運作。
    if (!inCombatOrTransition) {
      if (!props.interactive) {
        if (!staticFrameDirty) return
        staticFrameDirty = false
      } else {
        animId = requestAnimationFrame(animate)
        if (now - lastBgRenderTs < 66) return
      }
    } else {
      staticFrameDirty = true
      animId = requestAnimationFrame(animate)
    }
    lastCombatTime = now
    lastBgRenderTs = now

    const t = clock.getElapsedTime()

    // ==================== 3D 世界地圖大木桌推拉隔斷轉場狀態機 ====================
    // 依當前模式動態切換 WebGL 清晰度：3D 戰鬥拉滿高分抗鋸齒清晰度（最高 2.25×／2× DPR），大世界輿圖維持顯存安全上限
    const targetPr = resolveTargetDpr()
    if (
      !webglContextLost
      && Math.abs(renderer!.getPixelRatio() - targetPr) > 0.01
      && container.value
      && container.value.clientWidth >= 32
      && container.value.clientHeight >= 32
    ) {
      renderer!.setPixelRatio(targetPr)
      renderer!.setSize(container.value.clientWidth, container.value.clientHeight)
    }

    const restoreDesktopProps = () => {
      for (const prop of tabletopProps) {
        prop.visible = true
        const baseS = prop === dice ? 0.85 : prop === compassScroll ? 0.82 : 1
        prop.scale.set(baseS, baseS, baseS)
      }
      if (battleBook) {
        battleBook.root.visible = true
        battleBook.root.position.y = 0
        battleBook.root.scale.set(1, 1, 1)
      }
    }

    const setDesktopMode = (showAtlas: boolean) => {
      atlasSurfaceShown = showAtlas
      if (flatMapMeshRef) flatMapMeshRef.visible = !showAtlas
      for (const prop of tabletopProps) {
        prop.visible = !showAtlas
        const baseS = prop === dice ? 0.85 : prop === compassScroll ? 0.82 : 1
        prop.scale.set(baseS, baseS, baseS)
      }
      if (battleBook) {
        battleBook.root.visible = !showAtlas
        battleBook.root.position.y = 0
        battleBook.root.scale.set(1, 1, 1)
      }
      if (worldAtlas) worldAtlas.root.visible = showAtlas
      applyAtlasLighting(showAtlas)
      renderer!.shadowMap.needsUpdate = true
    }

    let shutterCloseAmt = 0
    const flying=atlasPhase==='village_in'||atlasPhase==='village_out'
    if(flying){
      if(!atlasSurfaceShown)setDesktopMode(true)
      atlasCamBlend=1
      if(worldAtlas)worldAtlas.root.scale.set(ATLAS_SCALE_X,ATLAS_SCALE_Y,ATLAS_SCALE_Z)
      atlasPhaseElapsed+=dt
      const outward=atlasPhase==='village_in'
      const u=Math.min(1,atlasPhaseElapsed/1.36)
      const t=smoothstep(.03,.98,u)
      atlasCam.dist=flightFrom.dist*Math.pow(atlasCam.goalDist/flightFrom.dist,t)
      const pan=outward?smoothstep(.36,1,u):smoothstep(0,.64,u)
      atlasCam.tx=flightFrom.tx+(atlasCam.goalTx-flightFrom.tx)*pan
      atlasCam.tz=flightFrom.tz+(atlasCam.goalTz-flightFrom.tz)*pan
      atlasCam.pitch=flightFrom.pitch+(atlasCam.goalPitch-flightFrom.pitch)*t
      atlasCam.yaw=flightFrom.yaw+(atlasCam.goalYaw-flightFrom.yaw)*t
      emit('village-flight',1-smoothstep(.06,.52,outward?u:1-u))
      if(u>=1){
        atlasPhase=outward?'open':'idle'
        if(outward)labelsForceDirty=true
        if(!outward){setDesktopMode(false);atlasCamBlend=0;restoreDesktopProps()}
        setAtlasPublicPhase(atlasPhase)
      }
    } else if (atlasPhase === 'closing_in') {
      atlasPhaseElapsed += dt
      // 先留 0.16s 讓鐵鏈把 2D 沙盒板拉起，隨後左右推拉隔斷流暢合攏，畫面不被遮擋且更有節奏感
      const p = Math.max(0, Math.min(1, (atlasPhaseElapsed - 0.16) / 0.48))
      shutterCloseAmt = p
      // 隔斷門滑入期間，燭台等高擺件與戰鬥書先平滑收入桌心暗格，徹底杜絕穿模（絕不改動戰鬥書自身厚度！）
      if (p > 0.2) {
        const sDown = Math.max(0.001, 1 - (p - 0.2) / 0.45)
        for (const prop of tabletopProps) {
          const baseS = prop === dice ? 0.85 : prop === compassScroll ? 0.82 : 1
          prop.scale.set(baseS, baseS * sDown, baseS)
          if (sDown <= 0.01) prop.visible = false
        }
        if (battleBook) {
          battleBook.root.position.y = -1.55 * (1 - sDown)
          if (sDown <= 0.01) battleBook.root.visible = false
        }
      }
      atlasCamBlend = Math.min(1, atlasCamBlend + dt * 1.45)
      if (p >= 1) {
        setDesktopMode(true)
        if (worldAtlas) worldAtlas.root.scale.set(ATLAS_SCALE_X, ATLAS_SCALE_Y * 0.25, ATLAS_SCALE_Z)
        atlasPhase = 'hold_in'
        atlasPhaseElapsed = 0
      }
    } else if (atlasPhase === 'hold_in') {
      atlasPhaseElapsed += dt
      shutterCloseAmt = 1
      atlasCamBlend = Math.min(1, atlasCamBlend + dt * 1.6)
      if (atlasPhaseElapsed >= 0.14) {
        atlasPhase = 'opening_in'
        atlasPhaseElapsed = 0
        tavernAudio.playTableShutter(false)
      }
    } else if (atlasPhase === 'opening_in') {
      atlasPhaseElapsed += dt
      const p = Math.min(1, atlasPhaseElapsed / 0.52)
      shutterCloseAmt = 1 - p
      atlasCamBlend = Math.min(1, atlasCamBlend + dt * 2.2)
      if (worldAtlas) {
        const lift = 0.25 + 0.75 * smoothstep(0.05, 0.95, p)
        worldAtlas.root.scale.set(ATLAS_SCALE_X, ATLAS_SCALE_Y * lift, ATLAS_SCALE_Z)
      }
      if (p >= 1) {
        atlasPhase = 'open'
        atlasPhaseElapsed = 0
        atlasCamBlend = 1
        labelsForceDirty = true
        if (worldAtlas) worldAtlas.root.scale.set(ATLAS_SCALE_X, ATLAS_SCALE_Y, ATLAS_SCALE_Z)
        setAtlasPublicPhase('open')
      }
    } else if (atlasPhase === 'open') {
      shutterCloseAmt = 0
      atlasCamBlend = 1
    } else if (atlasPhase === 'closing_out') {
      atlasPhaseElapsed += dt
      const p = Math.min(1, atlasPhaseElapsed / 0.42)
      shutterCloseAmt = p
      if (worldAtlas) {
        const sink = 1 - 0.75 * smoothstep(0.2, 0.95, p)
        worldAtlas.root.scale.set(ATLAS_SCALE_X, ATLAS_SCALE_Y * sink, ATLAS_SCALE_Z)
      }
      if (p >= 1) {
        setDesktopMode(false)
        for (const prop of tabletopProps) {
          prop.visible = false
          const baseS = prop === dice ? 0.85 : prop === compassScroll ? 0.82 : 1
          prop.scale.set(baseS, 0.001, baseS)
        }
        if (battleBook) {
          battleBook.root.visible = false
          battleBook.root.position.y = -1.55
        }
        atlasPhase = 'hold_out'
        atlasPhaseElapsed = 0
      }
    } else if (atlasPhase === 'hold_out') {
      atlasPhaseElapsed += dt
      shutterCloseAmt = 1
      if (atlasPhaseElapsed >= 0.12) {
        atlasPhase = 'opening_out'
        atlasPhaseElapsed = 0
        tavernAudio.playTableShutter(false)
      }
    } else if (atlasPhase === 'opening_out') {
      atlasPhaseElapsed += dt
      const p = Math.min(1, atlasPhaseElapsed / 0.46)
      shutterCloseAmt = 1 - p
      atlasCamBlend = Math.max(0, 1 - p * 1.15)
      if (p > 0.32) {
        const sUp = Math.min(1, (p - 0.32) / 0.46)
        const easeUp = sUp * sUp * (3 - 2 * sUp)
        for (const prop of tabletopProps) {
          prop.visible = true
          const baseS = prop === dice ? 0.85 : prop === compassScroll ? 0.82 : 1
          prop.scale.set(baseS, Math.max(0.01, baseS * easeUp), baseS)
        }
        if (battleBook) {
          battleBook.root.visible = true
          battleBook.root.position.y = -1.55 * (1 - easeUp)
        }
      }
      if (p >= 1) {
        atlasPhase = 'idle'
        atlasPhaseElapsed = 0
        atlasCamBlend = 0
        restoreDesktopProps()
        setAtlasPublicPhase('idle')
      }
    }
    tableShutters?.setClosed(shutterCloseAmt)

    // 純開啟 3D 大世界地圖期間（無任何投射陰影物件）暫停陰影貼圖通道，退出時自動恢復
    const wantShadowMap = atlasPhase !== 'open'
    if (renderer!.shadowMap.enabled !== wantShadowMap) {
      renderer!.shadowMap.enabled = wantShadowMap
      if (wantShadowMap) renderer!.shadowMap.needsUpdate = true
    }

    // 桌燭、壁爐火光與吊燈輕微搖曳
    candelabra.flameMesh.scale.set(
      1 + Math.sin(t * 9.3) * 0.08,
      1 + Math.cos(t * 11.7) * 0.14,
      1 + Math.sin(t * 8.1) * 0.08,
    )
    candelabra.light.intensity = 13.5 + Math.sin(t * 7.2) * 1.5 + Math.cos(t * 13.4) * 0.8

    tavernAnim.hearthFlame.scale.set(
      1 + Math.sin(t * 6.8) * 0.07,
      1 + Math.cos(t * 9.1) * 0.15,
      1 + Math.sin(t * 5.7) * 0.07,
    )
    tavernAnim.hearthLight.intensity = 56 + Math.sin(t * 7.8) * 6.5 + Math.cos(t * 14.2) * 3.5
    tavernAnim.chandelier.rotation.y = Math.sin(t * 0.35) * 0.035
    tavernAnim.chandelierLight.intensity = 70 + Math.sin(t * 4.5) * 3.0

    for (let i = 0; i < tavernAnim.sconceFlames.length; i++) {
      const f = tavernAnim.sconceFlames[i]!
      f.scale.y = 1 + Math.sin(t * 10 + i * 1.7) * 0.14
    }

    // 平滑阻尼插值（固定位置第一人稱轉頭）
    const lerp = 0.11
    lookCur.yaw += (lookGoal.yaw - lookCur.yaw) * lerp
    lookCur.pitch += (lookGoal.pitch - lookCur.pitch) * lerp
    lookCur.fov += (lookGoal.fov - lookCur.fov) * lerp
    eyeYCur += (eyeYGoal - eyeYCur) * lerp

    const swayYaw = props.interactive ? 0 : -mouseNdcX * 0.035
    const swayPitch = props.interactive ? 0 : -mouseNdcY * 0.02

    camera!.position.copy(EYE_POS)
    camera!.position.y = eyeYCur
    camera!.rotation.y = lookCur.yaw + swayYaw
    camera!.rotation.x = Math.max(-1.3, Math.min(0.98, lookCur.pitch + swayPitch))
    camera!.rotation.z = 0
    if (Math.abs(camera!.fov - lookCur.fov) > 0.05) {
      camera!.fov = lookCur.fov
      camera!.updateProjectionMatrix()
    }

    if (orbitMoving) {
      combatOrbitYawCur += (combatOrbitYawGoal - combatOrbitYawCur) * orbitLerp
      combatOrbitPitchCur += (combatOrbitPitchGoal - combatOrbitPitchCur) * orbitLerp
      combatZoomCur += (combatZoomGoal - combatZoomCur) * orbitLerp
      if (container.value) fitCombatCamera(container.value.clientWidth, container.value.clientHeight)
    }

    const blend = smoothstep(0, 0.92, combatProgress)
    const gridVisible = combatProgress > 0.63 && storyTurn>=.98
    const gridAlpha = smoothstep(0.63, 0.92, combatProgress)
    const bookIdleClosed = !props.combatActive && combatProgress === 0 && previousProgress === 0
    if (battleBook && combatObject) {
      if (props.combatActive) {
        battleBook.root.visible = true
        battleBook.root.position.y = 0
        battleBook.root.scale.set(1, 1, 1)
      }
      if (!bookIdleClosed || !bookWasClosed) {
        storyTurn=motionQuery?.matches?1:Math.min(1,storyTurn+dt/.72)
        battleBook.update(combatProgress,storyTurn)
        battleDiorama?.update(props.storyActive?0:Math.min(storyTurn,terrainProgress()), t)
        combatObject.visible = gridVisible
        _combatSurfaceLocal.set(0, OPEN_SURFACE_Y, 0)
        combatObject.position.copy(battleBook.root.localToWorld(_combatSurfaceLocal))
        combatObject.quaternion.copy(battleBook.root.quaternion).multiply(_combatSurfaceRotQuat)
        const canOperate = !!props.combatActive && combatProgress === 1
        combatObject.element.style.pointerEvents = canOperate ? 'auto' : 'none'
        combatObject.element.inert = !canOperate
        combatObject.element.style.visibility = gridVisible ? 'visible' : 'hidden'
        combatObject.element.style.opacity = gridVisible ? String(gridAlpha) : '0'
        for (const entry of standees) updateStandee(entry)
        // 擺件已沿桌緣讓開戰典展開範圍，戰鬥中持續保留在木桌上營造酒館臨場感（世界地圖模式下則由隔斷門隱藏）
        if (!atlasSurfaceShown) {
          for (const prop of tabletopProps) prop.visible = true
        }
        tavernAnim.chandelier.visible = !(combatProgress > 0.25 || !!props.combatActive || atlasCamBlend > 0.15)
        if (previousProgress !== combatProgress) renderer!.shadowMap.needsUpdate = true
        bookWasClosed = bookIdleClosed
      }
    }
    if (atlasCamBlend > 0.15) tavernAnim.chandelier.visible = false
    else if (!props.combatActive && combatProgress <= 0.25) tavernAnim.chandelier.visible = true

    if (blend > 0) {
      baseCameraQuaternion.copy(camera!.quaternion)
      camera!.position.lerp(combatCamera.position, blend)
      camera!.quaternion.copy(baseCameraQuaternion).slerp(combatCamera.quaternion, blend)
      camera!.fov = THREE.MathUtils.lerp(lookCur.fov, combatCamera.fov, blend)
      const view = combatCamera.view
      if (view?.enabled) {
        camera!.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX * blend, view.offsetY * blend, view.width, view.height)
      } else camera!.updateProjectionMatrix()
    } else if (atlasCamBlend > 0) {
      // WASD 大世界地圖平滑平移鏡頭位置（方向自動對齊當前鏡頭朝向 yaw，隨高度自適應移速！）
      if (atlasPhase === 'open' && atlasPanKeys.size > 0) {
        const fwd = Number(atlasPanKeys.has('w')) - Number(atlasPanKeys.has('s'))
        const right = Number(atlasPanKeys.has('d')) - Number(atlasPanKeys.has('a'))
        const len = Math.hypot(fwd, right)
        if (len > 0) {
          const step = (atlasCam.dist * 0.96 * dt) / len
          const sinY = Math.sin(atlasCam.yaw)
          const cosY = Math.cos(atlasCam.yaw)
          atlasCam.goalTx += (right * cosY - fwd * sinY) * step
          atlasCam.goalTz += (-right * sinY - fwd * cosY) * step
          clampAtlasCam()
        }
      }

      // 同步類《天國：拯救》3D 旅者棋子位置，並在跟隨模式下平滑牽引鏡頭
      let travelerWorld: { wx: number; wy: number; wz: number; heading: number } | null = null
      if (worldAtlas && atlasSurfaceShown) {
        const tr = props.atlasTraveler
        travelerWorld = worldAtlas.syncTraveler({
          active: !!tr?.active,
          fromId: tr?.fromId,
          toId: tr?.toId,
          progress: tr?.progress,
          mode: tr?.mode,
          moving: tr?.moving,
          alert: tr?.alert,
          party: tr?.party,
          tSec: t,
          camDistAtlas: atlasCam.dist,
          camYaw: atlasCam.yaw,
        })
        worldAtlas.syncNpcTravelers({
          travelers: props.atlasNpcTravelers ?? [],
          dt,
          tSec: t,
          camDistAtlas: atlasCam.dist,
          camYaw: atlasCam.yaw,
          moving: tr?.active ? !!tr.moving : false,
          extraDays: atlasTravelExtraDays,
        })
        if (travelerWorld && tr?.followCamera && atlasPanKeys.size === 0 && atlasDragMode === 'none') {
          atlasCam.goalTx = travelerWorld.wx
          atlasCam.goalTz = travelerWorld.wz
          clampAtlasCam()
        }
      }

      // 3D 世界地圖大木桌平滑阻尼運鏡：在 16.4×10.8 酒館大木桌上方自由平移、中鍵旋轉、滾輪無級俯衝進城邦沙盤！
      const ak = flying ? 0 : 1 - Math.exp(-dt * 9.5)
      atlasCam.tx += (atlasCam.goalTx - atlasCam.tx) * ak
      atlasCam.tz += (atlasCam.goalTz - atlasCam.tz) * ak
      atlasCam.dist += (atlasCam.goalDist - atlasCam.dist) * ak
      atlasCam.yaw += (atlasCam.goalYaw - atlasCam.yaw) * ak
      atlasCam.pitch += (atlasCam.goalPitch - atlasCam.pitch) * ak

      const targetWx = atlasCam.tx * ATLAS_SCALE_X
      const targetWz = atlasCam.tz * ATLAS_SCALE_Z
      const targetWy = (worldAtlas ? Math.max(0.1, worldAtlas.sampleHeight(atlasCam.tx, atlasCam.tz)) : 0.2) * ATLAS_SCALE_Y + 0.02
      const worldDist = atlasCam.dist * ATLAS_SCALE_X
      const horiz = Math.cos(atlasCam.pitch) * worldDist
      const ax = targetWx + Math.sin(atlasCam.yaw) * horiz
      const az = targetWz + Math.cos(atlasCam.yaw) * horiz
      const ay = targetWy + Math.sin(atlasCam.pitch) * worldDist

      const ab = smoothstep(0, 1, atlasCamBlend)
      _atlasEyeVec.set(ax, ay, az)
      _atlasTargetVec.set(targetWx, targetWy, targetWz)
      _atlasLookMat.lookAt(_atlasEyeVec, _atlasTargetVec, _worldUpVec)
      _atlasQuat.setFromRotationMatrix(_atlasLookMat)

      baseCameraQuaternion.copy(camera!.quaternion)
      camera!.position.lerp(_atlasEyeVec, ab)
      camera!.quaternion.copy(baseCameraQuaternion).slerp(_atlasQuat, ab)
      const targetFov = 42
      if (Math.abs(camera!.fov - targetFov) > 0.05) {
        camera!.fov = THREE.MathUtils.lerp(camera!.fov, targetFov, ab)
        camera!.updateProjectionMatrix()
      }
      if (camera!.view?.enabled) camera!.clearViewOffset()
      camera!.updateMatrixWorld()

      if (worldAtlas && atlasSurfaceShown && container.value) {
        const hereId = props.hereLocation ?? 'dawnlight'
        const hereNode = worldAtlas.nodeMap.get(hereId)
          ?? worldAtlas.routes.find((r) => r.a.id === hereId || r.b.id === hereId)?.a
          ?? worldAtlas.nodeMap.get('dawnlight')
          ?? worldAtlas.nodes[0]!
        const selNode = worldAtlas.nodeMap.get(atlasSelectedId) ?? hereNode
        const vw = container.value.clientWidth
        const vh = container.value.clientHeight
        const npcCount = props.atlasNpcTravelers?.length ?? 0
        const camMovedForLabels =
          Math.abs(atlasCam.tx - lastProjTx) > 0.02
          || Math.abs(atlasCam.tz - lastProjTz) > 0.02
          || Math.abs(atlasCam.dist - lastProjDist) > 0.05
          || Math.abs(atlasCam.yaw - lastProjYaw) > 0.0008
          || Math.abs(atlasCam.pitch - lastProjPitch) > 0.0008
          || vw !== lastProjW
          || vh !== lastProjH
          || hereId !== lastProjHere
          || atlasSelectedId !== lastProjSelected
          || atlasBordersVisible !== lastProjBorders
          || npcCount !== lastProjNpcCount
        const npcMovingForLabels =
          npcCount > 0
          && (
            (!!props.atlasTraveler?.active && !!props.atlasTraveler.moving)
            || Math.abs(atlasTravelExtraDays - lastProjExtraDays) > 0.0005
            || now < npcSettleUntilTs
          )
        const wantsProject = labelsForceDirty || camMovedForLabels || npcMovingForLabels
        const shouldProjectLabels =
          atlasPhase === 'open'
          && (labelsForceDirty || (wantsProject && now - lastLabelProjTs >= 32))
        const allowBuildDiorama =
          atlasPhase === 'open' && !props.atlasTraveler?.active && !props.atlasPopupOpen
        const snap = worldAtlas.update({
          dt,
          tSec: t,
          camera: camera!,
          viewportW: vw,
          viewportH: vh,
          camDistAtlas: atlasCam.dist,
          targetAtlasX: atlasCam.tx,
          targetAtlasZ: atlasCam.tz,
          hereNode,
          selectedNode: selNode,
          filters: atlasFilters,
          projectLabels: shouldProjectLabels,
          allowBuildDiorama,
        })
        if (atlasPhase === 'open') {
          if (shouldProjectLabels) {
            lastLabelProjTs = now
            labelsForceDirty = false
            lastProjTx = atlasCam.tx
            lastProjTz = atlasCam.tz
            lastProjDist = atlasCam.dist
            lastProjYaw = atlasCam.yaw
            lastProjPitch = atlasCam.pitch
            lastProjW = vw
            lastProjH = vh
            lastProjHere = hereId
            lastProjSelected = atlasSelectedId
            lastProjBorders = atlasBordersVisible
            lastProjNpcCount = npcCount
            lastProjExtraDays = atlasTravelExtraDays
            lastProjectedSnap = snap
            emit('atlas-frame', { ...snap, travelerWorld, camDist: atlasCam.dist, camYaw: atlasCam.yaw, dt, labelsUpdated: true })
          } else if (snap.activeDioramaNode !== (lastProjectedSnap?.activeDioramaNode ?? null)) {
            const mergedSnap: AtlasUpdateSnapshot = {
              screenLabels: lastProjectedSnap?.screenLabels ?? [],
              regionLabels: lastProjectedSnap?.regionLabels ?? [],
              realmLabels: lastProjectedSnap?.realmLabels ?? [],
              npcTravelerLabels: lastProjectedSnap?.npcTravelerLabels ?? [],
              manorLabels: lastProjectedSnap?.manorLabels,
              activeDioramaNode: snap.activeDioramaNode,
            }
            lastProjectedSnap = mergedSnap
            emit('atlas-frame', { ...mergedSnap, travelerWorld, camDist: atlasCam.dist, camYaw: atlasCam.yaw, dt, labelsUpdated: true })
          } else if (props.atlasTraveler?.active) {
            emit('atlas-frame', {
              screenLabels: lastProjectedSnap?.screenLabels ?? [],
              regionLabels: lastProjectedSnap?.regionLabels ?? [],
              realmLabels: lastProjectedSnap?.realmLabels ?? [],
              npcTravelerLabels: lastProjectedSnap?.npcTravelerLabels ?? [],
              manorLabels: lastProjectedSnap?.manorLabels,
              activeDioramaNode: snap.activeDioramaNode,
              travelerWorld,
              camDist: atlasCam.dist,
              camYaw: atlasCam.yaw,
              dt,
              labelsUpdated: false,
            })
          }
        }
      }
    } else if (camera!.view?.enabled) camera!.clearViewOffset()
    if (webglContextLost || !renderer || !scene || !camera) return
    try {
      renderer.render(scene, camera)
      // 非戰鬥合書狀態下略過 3 層 CSS3DRenderer DOM 矩陣更新，大幅降低探索畫面主執行緒負擔
      if (!bookIdleClosed || !bookWasClosed) {
        cssRenderer?.render(cssScene!, camera)
        obstacleRenderer?.render(obstacleScene!, camera)
        unitRenderer?.render(unitScene!, camera)
      }
      if (attackDice3D?.isActive) {
        attackDice3D.updateAndRender(camera, dt)
        if (attackDice3D.isActive && container.value) {
          const rect = container.value.getBoundingClientRect()
          attackDiceViewport.value = { width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) }
          attackDiceTelemetry.value = attackDice3D.getTelemetry(
            camera,
            Math.max(1, container.value.clientWidth),
            Math.max(1, container.value.clientHeight),
            rect.left,
            rect.top,
          )
        } else {
          if (attackDice3D && attackDice3D.ownsRenderer) attackDice3D.domElement.style.display = 'none'
          attackDiceTelemetry.value = null
        }
      } else {
        if (attackDice3D && attackDice3D.ownsRenderer && attackDice3D.domElement.style.display !== 'none') {
          attackDice3D.domElement.style.display = 'none'
        }
        if (attackDiceTelemetry.value) attackDiceTelemetry.value = null
      }
    } catch (err) {
      console.warn('[Tabletop3DScene] frame render error:', err)
    }
  }
  ;(el as HTMLElement & { __onVisChange?: () => void }).__onVisChange = onVisibilityChange
  wakeSceneLoop = wakeLoop
  animate()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(animId)
  animId = 0
  const visFn = (container.value as (HTMLElement & { __onVisChange?: () => void }) | null)?.__onVisChange
  if (visFn) document.removeEventListener('visibilitychange', visFn)
  attackDice3D?.dispose()
  attackDice3D = null
  decorDiceEnvTex?.dispose()
  decorDiceEnvTex = null
  decorDiceAnchor = null
  wakeSceneLoop = null
  attackDiceTelemetry.value = null
  worldAtlas?.dispose()
  worldAtlas = null
  tableShutters?.dispose()
  tableShutters = null
  tableGroupRef = null
  flatMapMeshRef = null
  keyLightRef = null
  hemiLightRef = null
  window.removeEventListener('pointerdown', onWindowPointerDown)
  window.removeEventListener('mousedown', onWindowMouseDown)
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
  window.removeEventListener('wheel', onWindowWheel)
  window.removeEventListener('keydown', onAtlasKeyDown)
  window.removeEventListener('keyup', onAtlasKeyUp)
  window.removeEventListener('blur', clearAtlasPanKeys)
  document.removeEventListener('visibilitychange', clearAtlasPanKeys)
  ro?.disconnect()
  ro = null
  emit('projection-ready', null)
  for (const entry of standees) {
    entry.object.removeFromParent()
    entry.object.element.remove()
  }
  standees.clear()
  cssRenderer?.domElement.remove()
  obstacleRenderer?.domElement.remove()
  unitRenderer?.domElement.remove()
  cssRenderer = null
  obstacleRenderer = null
  unitRenderer = null
  cssScene = null
  obstacleScene = null
  unitScene = null
  combatObject = null
  battleDiorama?.dispose()
  battleDiorama = null
  // 遞歸徹底釋放整張酒館桌面、戰鬥翻書、道具幾何體、材質與全部程式生成 CanvasTexture
  disposeObject3D(battleBook?.root)
  battleBook = null
  disposeObject3D(scene)
  if (renderer) {
    const dom = renderer.domElement as HTMLCanvasElement & {
      __onCtxLost?: (e: Event) => void
      __onCtxRestored?: () => void
      __clearCtxTimer?: () => void
    }
    dom.__clearCtxTimer?.()
    if (dom.__onCtxLost) dom.removeEventListener('webglcontextlost', dom.__onCtxLost)
    if (dom.__onCtxRestored) dom.removeEventListener('webglcontextrestored', dom.__onCtxRestored)
    disposeRenderer(renderer)
    renderer = null
  }
  tabletopProps.length = 0
  motionQuery = null
  scene = null
  camera = null
})
</script>

<template>
  <div
    ref="container"
    class="scene-3d"
    :class="{ interactive, 'hover-map': interactive && hoveringFlatMap, 'combat-orbit': combatActive, 'atlas-active': worldMapActive }"
    :title="interactive && hoveringFlatMap ? '點擊桌面世界地圖進入 3D 沙盤世界地圖' : undefined"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="hoveringFlatMap = false"
    @wheel="onWheel"
    @contextmenu.prevent
    @auxclick.prevent
    @dblclick="interactive && !combatActive && !worldMapActive && resetCamera()"
  >
    <div v-if="webglUnavailable" class="webgl-fallback">
      <div class="webgl-fallback-badge">目前瀏覽器未啟用 WebGL／硬體加速，已自動使用 2D 兼容桌面（開啟瀏覽器硬體加速可體驗 3D 跑團木桌）</div>
    </div>
    <TabletopAttackDiceHud
      :telemetry="attackDiceTelemetry"
      :viewport-width="attackDiceViewport.width"
      :viewport-height="attackDiceViewport.height"
    />
  </div>
</template>

<style scoped>
.scene-3d {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: hidden;
  user-select: none;
  pointer-events: none;
}
.scene-3d.interactive,
.scene-3d.combat-orbit,
.scene-3d.atlas-active {
  pointer-events: auto;
}
.scene-3d.interactive,
.scene-3d.atlas-active {
  cursor: grab;
}
.scene-3d.interactive.hover-map {
  cursor: pointer;
}
.scene-3d.interactive:active,
.scene-3d.atlas-active:active {
  cursor: grabbing;
}
.scene-3d :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}
.webgl-fallback {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 35%, #3a2717 0%, #23160d 55%, #120b06 100%);
  pointer-events: none;
}
.webgl-fallback-badge {
  position: absolute;
  right: 14px;
  bottom: 12px;
  max-width: 460px;
  padding: 6px 12px;
  border-radius: 8px;
  background: rgba(24, 16, 10, 0.82);
  border: 1px solid rgba(201, 155, 76, 0.45);
  color: #dfcaa0;
  font-size: 12px;
  line-height: 1.5;
}
</style>

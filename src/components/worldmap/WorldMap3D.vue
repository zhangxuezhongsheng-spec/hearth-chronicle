<script setup lang="ts">
// 獨立視窗版 3D 互動世界輿圖（供手機端或 MapPanel 彈窗使用；與酒館大木桌共用同一套高清 WorldAtlas3D 引擎，並統一改為中鍵旋轉視角！）
import { computed, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch } from 'vue'
import * as THREE from 'three'
import { charmLevel, charmName } from '@/engine/charm'
import { formatMoney } from '@/engine/money'
import { factionName } from '@/engine/security'
import { MODE_NAME } from '@/engine/travel'
import { shortestPath } from '@/engine/world'
import { openFor } from '@/engine/storyFlags'
import { DAY_PHASE_LABEL, dayPhaseMix, resolveDayPhase, type DayPhase, type DayPhaseMix } from '@/engine/atmosphere'
import { useGame } from '@/stores/game'
import { usePartyControl } from '@/stores/partyControl'
import { isMobile } from '@/components/mobile/mobile'
import GameIcon from '@/components/ui/GameIcon.vue'
import { LEGEND_ITEMS, WORLD_H, WORLD_W, type PlaceCategory, type WorldNode } from './worldMapData'
import { WorldAtlas3D, type RealmScreenLabel, type RegionScreenLabel, type ScreenLabel, type WorldNpcTraveler } from './worldAtlas3D'
import { seedWorldNpcJourneys, worldNpcTravelers } from '@/engine/worldNpcTravel'
import { disposeObject3D, disposeRenderer } from './threeDispose'
import { createCartoonAdventurer, extractPartyVisualMembers, type CartoonAdventurerRig } from './partyCartoonModels'
import { evaluateWorldMapTravel } from './worldTravel'
import { useFastTravelController } from './useFastTravelController'
import WorldTravelTopClock from './WorldTravelTopClock.vue'
import WorldTravelEventCard from './WorldTravelEventCard.vue'
import WorldTravelLogPanel from './WorldTravelLogPanel.vue'

const props = defineProps<{ here: string }>()
const emit = defineEmits<{ close: []; travelled: [destinationId: string] }>()
const game = useGame()
const mountRef = ref<HTMLElement | null>(null)
const loading = ref(true)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let sunLight: THREE.DirectionalLight | null = null
let hemiLight: THREE.HemisphereLight | null = null
let atlas: WorldAtlas3D | null = null
let rafId = 0
let coldBuildTimer: ReturnType<typeof setTimeout> | null = null
let unmounted = false
let resizeObserver: ResizeObserver | null = null

const selectedId = ref<string>(props.here)
/** 手機端預設收起大張城邦詳情卡，只留底部精簡地標條避免擋住 3D 地圖；點擊城邦標籤或「詳情」再展開 */
const detailOpen = ref(!isMobile.value)
const legendOpen = ref(!isMobile.value)
const showRoutes = ref(true)
const showBorders = ref(false)
const filters = reactive<Record<PlaceCategory, boolean>>({
  capital: true, city: true, town: true, port: true, village: true, fort: true, dungeon: true,
})
type LightMood = DayPhase
const lightMood = ref<LightMood>(resolveDayPhase(game.state?.time.hour))
/** 手動點右上角切換預覽時不再自動跟隨遊戲時間，直到時段真的變了 */
const manualMood = ref(false)
watch(() => game.state?.time.hour, (h) => {
  const next = resolveDayPhase(h)
  if (next !== lightMood.value) manualMood.value = false
  lightMood.value = next
})
watch(() => [game.state?.time.hour, game.state?.time.minute], () => { if (!manualMood.value) applyLightMood() })
const topDownMode = ref(false)
const camDist = ref(378)
const camYaw = ref(0)
const zoomLevel = computed<'L1' | 'L2' | 'L3'>(() => (camDist.value > 175 ? 'L1' : camDist.value > 58 ? 'L2' : 'L3'))
const zoomLevelText = computed(() => (zoomLevel.value === 'L1' ? 'L1 大陸全景' : zoomLevel.value === 'L2' ? 'L2 區域山河' : 'L3 城邦街巷'))
const frameOpacity = computed(() => Math.max(0, Math.min(1, (camDist.value - 245) / 85)))
const activeDioramaNode = ref<WorldNode | null>(null)
const screenLabels = ref<ScreenLabel[]>([])
const regionLabels = ref<RegionScreenLabel[]>([])
const realmLabels = ref<RealmScreenLabel[]>([])
const nodesReady = ref(0)
const exploring = ref(false)
const followingRoad = ref(false)
const roadVisualNotice = ref('')
const nearbyName = ref('')
const walkBlocked = ref(false)
const walkKeys = new Set<string>()
const walkerPos = new THREE.Vector2()
let walker: THREE.Group | null = null
let walkerRig: CartoonAdventurerRig | null = null
const partyCtrl = usePartyControl()
const partyVisuals = computed(() =>
  extractPartyVisualMembers(game.state?.party, {
    leaderId: partyCtrl.leaderId,
    followEnabled: partyCtrl.followEnabled,
    outfitContext: { state: game.state, outskirts: true },
  }),
)
let nearbyNode: WorldNode | null = null
let roadPointer: number | null = null
let roadAnimation: { from: number; to: number; elapsed: number } | null = null
const ROAD_STEP_SECONDS = 0.8

const mapPanKeys = new Set<string>()
const autoMarching = ref(false)
function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}
function isEditing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, button, [contenteditable]:not([contenteditable="false"])')
}
function clearWalkKeys() { walkKeys.clear(); mapPanKeys.clear(); roadPointer = null }
function onWalkKeyDown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const key = event.key.toLowerCase()
  if (!exploring.value && !followingRoad.value) {
    if (!isTextField(event.target) && (key === 'w' || key === 'a' || key === 's' || key === 'd')) {
      mapPanKeys.add(key)
      fastTravel.detachCameraFollow()
    }
    return
  }
  if (isEditing(event.target)) return
  if (followingRoad.value) {
    if (key === 'w' || key === 'arrowup') {
      event.preventDefault()
      if (!event.repeat && !walkKeys.has(key)) { walkKeys.add(key); stepRoad() }
    }
    return
  }
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
    event.preventDefault()
    walkKeys.add(key)
  } else if (key === 'e' && !event.repeat && nearbyNode) {
    event.preventDefault()
    selectedId.value = nearbyNode.id
  }
}
function onWalkKeyUp(event: KeyboardEvent) {
  const k = event.key.toLowerCase()
  walkKeys.delete(k)
  mapPanKeys.delete(k)
}
function stopExploring() {
  exploring.value = false
  clearWalkKeys()
  nearbyNode = null
  nearbyName.value = ''
  if (walker) walker.visible = false
}
function startExploring() {
  if (game.state?.road) return
  followingRoad.value = false
  const node = atlas?.nodeMap.get(props.here)
  if (!atlas?.isReady() || !node || !walker) return
  walkerPos.set(node.wx, node.wz)
  walker.position.set(node.wx, Math.max(0.12, atlas.sampleHeight(node.wx, node.wz)), node.wz)
  walker.visible = true
  exploring.value = true
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  walkBlocked.value = false
  camState.tx = camState.goalTx = node.wx
  camState.tz = camState.goalTz = node.wz
  camState.goalDist = 8
  camState.goalPitch = 0.65
}
function toggleExploring() {
  if (exploring.value) stopExploring()
  else startExploring()
}

// 用實際道路格的進度取樣可見路網；只改變縮比地圖顯示，不改寫旅途狀態。
function syncRoadMarker(visualX?: number): boolean {
  const state = game.state
  if (!state?.road || !atlas || !walker || game.area.kind !== 'road' || !state.position) return false
  const anchors = game.area.cells.flatMap((cell, index) => cell.town ? [{ index, node: atlas!.nodeMap.get(cell.town) }] : [])
  const x = visualX ?? state.position.x
  const left = [...anchors].reverse().find((a) => a.index <= x)
  const right = anchors.find((a) => a.index >= x)
  if (!left?.node || !right?.node) return false
  const t = left.index === right.index ? 0 : (x - left.index) / (right.index - left.index)
  const point = left.index === right.index ? null : atlas.sampleRoad(left.node.id, right.node.id, t)
  if (left.index === right.index) {
    roadVisualNotice.value = '標記位於旅途節點；進度由實際道路格決定。'
  } else if (point) {
    roadVisualNotice.value = '標記沿生成的陸路中心線顯示；道路仍是縮比示意。'
  } else {
    const leg = game.area.cells[Math.ceil(x)]?.road?.leg
    const mode = leg === undefined ? undefined : state.road.modes[leg]
    roadVisualNotice.value = mode === 'sea' || mode === 'dive'
      ? '這是航行或水下路段，標記為端點間示意，並非陸上道路。'
      : '此路段沒有可用的陸路幾何，標記為端點間示意，並非道路連通保證。'
  }
  walkerPos.set(point?.x ?? THREE.MathUtils.lerp(left.node.wx, right.node.wx, t), point?.z ?? THREE.MathUtils.lerp(left.node.wz, right.node.wz, t))
  walker.position.set(walkerPos.x, point?.y ?? Math.max(0.12, atlas.sampleHeight(walkerPos.x, walkerPos.y)), walkerPos.y)
  walker.visible = true
  camState.goalTx = walkerPos.x; camState.goalTz = walkerPos.y
  return true
}
const roadCanStep = computed(() => !!game.state?.road && game.area.kind === 'road' && game.canFreeMove() && !game.state.standoff && !game.state.side && !game.judging)
function startFollowingRoad() {
  if (!roadCanStep.value) return
  stopExploring()
  roadAnimation = null
  followingRoad.value = true
  if (!syncRoadMarker()) { followingRoad.value = false; return }
  camState.goalDist = 12; camState.goalPitch = 0.65
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
function stepRoad() {
  const state = game.state
  if (roadAnimation) return
  if (!followingRoad.value || !state?.road || !roadCanStep.value || !state.position) { clearWalkKeys(); return }
  const previousReports = state.reports.length
  const previousX = state.position.x
  const result = game.move(1, 0)
  const after = game.state
  if (!after?.road || result?.report || result?.combat || after.reports.length > previousReports || !roadCanStep.value) {
    clearWalkKeys(); roadAnimation = null; followingRoad.value = false
    emit('close') // 交給既有道路、事件或戰鬥介面；重新打開地圖可恢復。
    return
  }
  const nextX = after.position?.x
  if (nextX !== previousX + 1) {
    clearWalkKeys()
    travelFeedback.value = game.error || '這一步無法前進，請返回道路介面。'
    return
  }
  // 狀態先提交；只有未觸發事件的成功步伐才播放短動畫。
  if (!syncRoadMarker(previousX)) { clearWalkKeys(); followingRoad.value = false; emit('close'); return }
  roadAnimation = { from: previousX, to: nextX, elapsed: 0 }
}
function updateRoadWalk(dt: number) {
  if (!followingRoad.value) return
  if (!roadCanStep.value || (roadAnimation && game.state?.position?.x !== roadAnimation.to)) {
    clearWalkKeys(); roadAnimation = null
    return
  }
  if (roadAnimation) {
    roadAnimation.elapsed += dt
    const t = Math.min(1, roadAnimation.elapsed / ROAD_STEP_SECONDS)
    if (!syncRoadMarker(THREE.MathUtils.lerp(roadAnimation.from, roadAnimation.to, t))) {
      clearWalkKeys(); roadAnimation = null; followingRoad.value = false; emit('close'); return
    }
    if (t < 1) return
    roadAnimation = null
  }
  if (roadPointer !== null || walkKeys.has('w') || walkKeys.has('arrowup')) stepRoad()
}
function onRoadPointerDown(event: PointerEvent) {
  if (roadPointer !== null || !roadCanStep.value) return
  event.preventDefault()
  roadPointer = event.pointerId
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  stepRoad()
}
function onRoadPointerEnd(event: PointerEvent) {
  if (roadPointer === event.pointerId) roadPointer = null
}
function onRoadButtonClick(event: MouseEvent) {
  // 鍵盤／輔助技術 click；滑鼠及觸控由 pointerdown 處理，避免重複走格。
  if (event.detail === 0) stepRoad()
}

function updateWalker(dt: number) {
  if (!exploring.value || !atlas || !walker) return
  const forward = Number(walkKeys.has('w') || walkKeys.has('arrowup')) - Number(walkKeys.has('s') || walkKeys.has('arrowdown'))
  const right = Number(walkKeys.has('d') || walkKeys.has('arrowright')) - Number(walkKeys.has('a') || walkKeys.has('arrowleft'))
  const length = Math.hypot(forward, right)
  walkBlocked.value = false
  if (length > 0) {
    const sin = Math.sin(camState.yaw), cos = Math.cos(camState.yaw)
    const dx = (right * cos - forward * sin) / length * dt * 4
    const dz = (-right * sin - forward * cos) / length * dt * 4
    const nx = walkerPos.x + dx, nz = walkerPos.y + dz
    // 與地形使用同一份海陸遮罩；建築與道路仍非碰撞網格。
    if (Math.abs(nx) < WORLD_W / 2 - 0.5 && Math.abs(nz) < WORLD_H / 2 - 0.5 && !atlas.isWater(nx, nz)) {
      walkerPos.set(nx, nz)
      walker.rotation.y = Math.atan2(dx, dz)
    } else walkBlocked.value = true
  }
  walker.position.set(walkerPos.x, Math.max(0.12, atlas.sampleHeight(walkerPos.x, walkerPos.y)), walkerPos.y)
  walkerRig?.animate(performance.now() * 0.001, length > 0 ? 1 : 0, 0, false, walker.rotation.y, camState.yaw)
  camState.goalTx = walkerPos.x
  camState.goalTz = walkerPos.y
  let nearest: WorldNode | null = null
  let distance = 2.5
  for (const node of atlas.nodes) {
    const d = Math.hypot(node.wx - walkerPos.x, node.wz - walkerPos.y)
    if (d < distance) { distance = d; nearest = node }
  }
  nearbyNode = nearest
  nearbyName.value = nearest?.name ?? ''
}

const hereNode = computed<WorldNode | null>(() => {
  void nodesReady.value
  if (!atlas) return null
  return atlas.nodeMap.get(props.here)
    ?? atlas.routes.find((r) => r.a.id === props.here || r.b.id === props.here)?.a
    ?? atlas.nodeMap.get('dawnlight')
    ?? atlas.nodes[0]
    ?? null
})
const selectedNode = computed<WorldNode | null>(() => {
  void nodesReady.value
  if (!atlas) return null
  return atlas.nodeMap.get(selectedId.value) ?? hereNode.value
})
watch(() => props.here, () => {
  stopExploring()
  if (hereNode.value) selectedId.value = hereNode.value.id
})

const selectedRoute = computed(() => {
  if (!selectedNode.value || selectedNode.value.id === props.here) return null
  const open = game.state ? openFor(game.state) : undefined
  return shortestPath(props.here, selectedNode.value.id, open)
})
const selectedRouteDays = computed(() => {
  const p = selectedRoute.value
  if (!p) return ''
  return p.days[0] === p.days[1] ? `${p.days[0]} 天` : `${p.days[0]}～${p.days[1]} 天`
})
const selectedRouteModes = computed(() => {
  const p = selectedRoute.value
  if (!p) return ''
  return [...new Set(p.legs.map((l) => MODE_NAME[l.mode]))].join('／')
})
const travelInfo = computed(() => evaluateWorldMapTravel(game.state, selectedNode.value?.id ?? '', selectedRoute.value))
const travelFeedback = ref('')

watch(selectedId, () => {
  travelFeedback.value = ''
})

const fastTravel = useFastTravelController({
  onFocusTraveler(cue) {
    camState.goalTx = cue.wx
    camState.goalTz = cue.wz
    camState.goalDist = cue.dist
    camState.goalPitch = cue.pitch
    clampTarget()
  },
  onArrived(destId) {
    autoMarching.value = false
    emit('travelled', destId)
    emit('close')
  },
})

function onEngageWorld3DEncounter() {
  fastTravel.chooseEngage()
  autoMarching.value = false
  emit('close')
}

function embarkSelected() {
  const dest = selectedNode.value
  if (!dest || !travelInfo.value.canTravel) return
  travelFeedback.value = ''
  const prevReports = game.state?.reports.length ?? 0
  game.travel(dest.id, game.intent || undefined)
  if (game.state?.road) {
    game.intent = ''
    stopExploring()
    followingRoad.value = false
    autoMarching.value = true
    fastTravel.resumeCameraFollow()
    camState.goalDist = 74
    camState.goalPitch = 0.88
    clampTarget()
    return
  }
  if (game.error) {
    travelFeedback.value = game.error
    return
  }
  if ((game.state?.reports.length ?? 0) > prevReports) {
    emit('close')
  }
}

watch(selectedRoute, (p) => atlas?.setHighlightPath(p))
watch(showRoutes, (on) => atlas?.setRoutesVisible(on))
watch(showBorders, (on) => atlas?.setBordersVisible(on))

const camState = { tx: 0, tz: 0, dist: 378, yaw: 0, pitch: 0.94, goalTx: 0, goalTz: 0, goalDist: 378, goalYaw: 0, goalPitch: 0.94 }
const MIN_DIST = 7.5
const MAX_DIST = 425

function clampTarget() {
  camState.goalTx = Math.max(-WORLD_W * 0.46, Math.min(WORLD_W * 0.46, camState.goalTx))
  camState.goalTz = Math.max(-WORLD_H * 0.46, Math.min(WORLD_H * 0.46, camState.goalTz))
  camState.goalDist = exploring.value
    ? Math.max(3.8, Math.min(18, camState.goalDist))
    : Math.max(MIN_DIST, Math.min(MAX_DIST, camState.goalDist))
  camState.goalPitch = Math.max(0.42, Math.min(1.5, camState.goalPitch))
}

function flyToOverview() {
  stopExploring()
  camState.goalTx = 0; camState.goalTz = 0; camState.goalDist = 378; camState.goalYaw = 0
  camState.goalPitch = topDownMode.value ? 1.46 : 0.94
}
function flyToNode(node: WorldNode | null, closeUp = true) {
  if (!node) return
  stopExploring()
  selectedId.value = node.id
  camState.goalTx = node.wx; camState.goalTz = node.wz
  camState.goalDist = closeUp ? 12.6 : 98
  camState.goalPitch = topDownMode.value ? 1.44 : closeUp ? 0.96 : 0.94
  clampTarget()
}
function zoomStep(f: number) { camState.goalDist *= f; clampTarget() }
function resetNorth() { camState.goalYaw = 0 }
function toggleTopDown() { topDownMode.value = !topDownMode.value; camState.goalPitch = topDownMode.value ? 1.46 : 0.92 }
function cycleLightMood() {
  const order: LightMood[] = ['morning', 'dusk', 'night']
  manualMood.value = true
  lightMood.value = order[(order.indexOf(lightMood.value) + 1) % order.length]!
}

/** 三種天色的光照預設；實際光照依 dayPhaseMix 權重混合，再用補間慢慢轉過去 */
interface LightPreset {
  sun: THREE.Color; sunI: number; sunPos: THREE.Vector3
  hemi: THREE.Color; ground: THREE.Color; hemiI: number
  bg: THREE.Color; fog: THREE.Color; fogD: number
}
const preset = (sun: string, sunI: number, pos: [number, number, number], hemi: string, ground: string, hemiI: number, bg: string, fog: string, fogD: number): LightPreset => ({
  sun: new THREE.Color(sun), sunI, sunPos: new THREE.Vector3(...pos),
  hemi: new THREE.Color(hemi), ground: new THREE.Color(ground), hemiI,
  bg: new THREE.Color(bg), fog: new THREE.Color(fog), fogD,
})
const LIGHT_PRESETS: Record<LightMood, LightPreset> = {
  morning: preset('#fff0d2', 2.15, [175, 235, 110], '#dcecff', '#5a4b38', 0.98, '#22130b', '#1c120d', 0.00044),
  dusk: preset('#ff9e5e', 1.95, [-225, 108, 102], '#ffc5a2', '#3d2624', 0.88, '#26120f', '#2a1510', 0.00052),
  night: preset('#8fb2ff', 1.28, [-140, 210, -110], '#46609c', '#141b2e', 0.72, '#0a1020', '#0d1528', 0.00062),
}
function blendPresets(mix: DayPhaseMix): LightPreset {
  const out = preset('#000000', 0, [0, 0, 0], '#000000', '#000000', 0, '#000000', '#000000', 0)
  for (const k of ['morning', 'dusk', 'night'] as const) {
    const w = mix[k]
    if (w <= 0) continue
    const p = LIGHT_PRESETS[k]
    out.sun.r += p.sun.r * w; out.sun.g += p.sun.g * w; out.sun.b += p.sun.b * w
    out.hemi.r += p.hemi.r * w; out.hemi.g += p.hemi.g * w; out.hemi.b += p.hemi.b * w
    out.ground.r += p.ground.r * w; out.ground.g += p.ground.g * w; out.ground.b += p.ground.b * w
    out.bg.r += p.bg.r * w; out.bg.g += p.bg.g * w; out.bg.b += p.bg.b * w
    out.fog.r += p.fog.r * w; out.fog.g += p.fog.g * w; out.fog.b += p.fog.b * w
    out.sunPos.addScaledVector(p.sunPos, w)
    out.sunI += p.sunI * w; out.hemiI += p.hemiI * w; out.fogD += p.fogD * w
  }
  return out
}
let lightTweenRaf = 0
/** 從目前光照補間到目標光照（預設 1.8 秒），時段切換不再一下子跳色 */
function tweenLightTo(target: LightPreset, ms = 1800) {
  if (!sunLight || !hemiLight || !scene) return
  if (!(scene.background instanceof THREE.Color)) scene.background = new THREE.Color('#22130b')
  if (!(scene.fog instanceof THREE.FogExp2)) scene.fog = new THREE.FogExp2('#1c120d', 0.00044)
  const bg = scene.background as THREE.Color
  const fog = scene.fog as THREE.FogExp2
  const from: LightPreset = {
    sun: sunLight.color.clone(), sunI: sunLight.intensity, sunPos: sunLight.position.clone(),
    hemi: hemiLight.color.clone(), ground: hemiLight.groundColor.clone(), hemiI: hemiLight.intensity,
    bg: bg.clone(), fog: fog.color.clone(), fogD: fog.density,
  }
  if (lightTweenRaf) cancelAnimationFrame(lightTweenRaf)
  const t0 = performance.now()
  const step = (now: number) => {
    lightTweenRaf = 0
    if (!sunLight || !hemiLight) return
    const raw = ms <= 0 ? 1 : Math.min(1, (now - t0) / ms)
    const k = raw * raw * (3 - 2 * raw)
    sunLight.color.lerpColors(from.sun, target.sun, k)
    sunLight.intensity = from.sunI + (target.sunI - from.sunI) * k
    sunLight.position.lerpVectors(from.sunPos, target.sunPos, k)
    hemiLight.color.lerpColors(from.hemi, target.hemi, k)
    hemiLight.groundColor.lerpColors(from.ground, target.ground, k)
    hemiLight.intensity = from.hemiI + (target.hemiI - from.hemiI) * k
    bg.lerpColors(from.bg, target.bg, k)
    fog.color.lerpColors(from.fog, target.fog, k)
    fog.density = from.fogD + (target.fogD - from.fogD) * k
    if (raw < 1) lightTweenRaf = requestAnimationFrame(step)
  }
  lightTweenRaf = requestAnimationFrame(step)
}
function applyLightMood(instant = false) {
  if (!sunLight || !hemiLight) return
  const target = manualMood.value
    ? LIGHT_PRESETS[lightMood.value]
    : blendPresets(dayPhaseMix(game.state?.time.hour, game.state?.time.minute))
  tweenLightTo(target, instant ? 0 : 1800)
}
watch(lightMood, () => applyLightMood())

// ---- 滑鼠（左鍵平移、中鍵/Shift+左鍵旋轉、滾輪縮放）＋ 手機多點觸控（單指拖動平移、雙指捏合縮放與雙指旋轉） ----
let dragMode: 'none' | 'pan' | 'orbit' | 'pinch' = 'none'
let lastX = 0
let lastY = 0
let lastClickAt = 0
let lastClickNodeId = ''
const activePointers = new Map<number, { x: number; y: number }>()
let lastPinchDist = 0
let lastPinchAngle = 0
let lastPinchMidX = 0
let lastPinchMidY = 0

function readPinchMetrics() {
  const pts = [...activePointers.values()]
  if (pts.length < 2) return null
  const [a, b] = [pts[0]!, pts[1]!]
  const dx = b.x - a.x
  const dy = b.y - a.y
  return {
    dist: Math.max(12, Math.hypot(dx, dy)),
    angle: Math.atan2(dy, dx),
    midX: (a.x + b.x) * 0.5,
    midY: (a.y + b.y) * 0.5,
  }
}

function onMouseDown(e: MouseEvent) {
  if (e.button === 1) e.preventDefault()
}
function onPointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement)?.closest('.wm-hud, .wc3-travel-panel')) return
  if (e.pointerType === 'touch') {
    e.preventDefault()
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* ignore */ }
    fastTravel.detachCameraFollow()
    if (activePointers.size >= 2) {
      dragMode = 'pinch'
      const m = readPinchMetrics()
      if (m) {
        lastPinchDist = m.dist
        lastPinchAngle = m.angle
        lastPinchMidX = m.midX
        lastPinchMidY = m.midY
      }
    } else {
      dragMode = exploring.value ? 'orbit' : 'pan'
      lastX = e.clientX
      lastY = e.clientY
    }
    return
  }
  if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
    dragMode = 'orbit'
    e.preventDefault()
  } else if (e.button === 0) {
    dragMode = exploring.value ? 'orbit' : 'pan'
    fastTravel.detachCameraFollow()
  } else {
    return
  }
  lastX = e.clientX; lastY = e.clientY
  try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* ignore */ }
}
function onPointerMove(e: PointerEvent) {
  if (e.pointerType === 'touch' && activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (activePointers.size >= 2) {
      const m = readPinchMetrics()
      if (m) {
        if (dragMode !== 'pinch') {
          dragMode = 'pinch'
        } else {
          // 雙指捏合縮放
          const scale = lastPinchDist / m.dist
          if (Number.isFinite(scale) && scale > 0.5 && scale < 2) {
            camState.goalDist *= scale
          }
          // 雙指旋轉視角
          let dAngle = m.angle - lastPinchAngle
          if (dAngle > Math.PI) dAngle -= Math.PI * 2
          if (dAngle < -Math.PI) dAngle += Math.PI * 2
          camState.goalYaw -= dAngle * 0.9
          // 雙指同步平移跟手
          const mdx = m.midX - lastPinchMidX
          const mdy = m.midY - lastPinchMidY
          const sp = camState.dist * 0.0018
          const cos = Math.cos(camState.yaw)
          const sin = Math.sin(camState.yaw)
          camState.goalTx -= (mdx * cos + mdy * sin) * sp
          camState.goalTz -= (-mdx * sin + mdy * cos) * sp
          clampTarget()
        }
        lastPinchDist = m.dist
        lastPinchAngle = m.angle
        lastPinchMidX = m.midX
        lastPinchMidY = m.midY
      }
      return
    }
  }
  if (dragMode === 'none' || dragMode === 'pinch') return
  const dx = e.clientX - lastX; const dy = e.clientY - lastY
  lastX = e.clientX; lastY = e.clientY
  if (dragMode === 'pan') {
    const sp = camState.dist * (e.pointerType === 'touch' ? 0.0021 : 0.00145)
    const cos = Math.cos(camState.yaw); const sin = Math.sin(camState.yaw)
    camState.goalTx -= (dx * cos + dy * sin) * sp
    camState.goalTz -= (-dx * sin + dy * cos) * sp
    clampTarget()
  } else {
    camState.goalYaw -= dx * 0.0065
    camState.goalPitch = Math.max(0.42, Math.min(1.5, camState.goalPitch + dy * 0.0055))
    topDownMode.value = camState.goalPitch > 1.38
  }
}
function onPointerUp(e: PointerEvent) {
  if (activePointers.has(e.pointerId)) {
    activePointers.delete(e.pointerId)
    if (activePointers.size === 1) {
      const rem = [...activePointers.values()][0]!
      dragMode = exploring.value ? 'orbit' : 'pan'
      lastX = rem.x
      lastY = rem.y
    } else if (activePointers.size === 0) {
      dragMode = 'none'
    }
  } else {
    dragMode = 'none'
  }
  try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch { /* ignore */ }
}
function onWheel(e: WheelEvent) {
  if ((e.target as HTMLElement)?.closest('.wm-hud, .wc3-travel-panel')) return
  e.preventDefault()
  const dir = e.deltaY > 0 ? 1.15 : 0.87
  const prevDist = camState.goalDist
  camState.goalDist *= dir
  clampTarget()
  if (!exploring.value && dir < 1 && camera && mountRef.value) {
    const rect = mountRef.value.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera)
    const hit = new THREE.Vector3()
    if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.4), hit)) {
      const pull = (1 - camState.goalDist / prevDist) * 0.55
      camState.goalTx += (hit.x - camState.goalTx) * pull
      camState.goalTz += (hit.z - camState.goalTz) * pull
    }
  }
  clampTarget()
}
function onLabelClick(node: WorldNode | undefined) {
  if (!node) return
  if (exploring.value) { selectedId.value = node.id; detailOpen.value = true; return }
  const now = performance.now()
  if (lastClickNodeId === node.id && now - lastClickAt < 380) {
    flyToNode(node, true); lastClickAt = 0; return
  }
  lastClickNodeId = node.id; lastClickAt = now
  selectedId.value = node.id
  detailOpen.value = true
  if (camState.goalDist < 62) flyToNode(node, true)
}

onMounted(() => {
  const container = mountRef.value
  if (!container) return
  const width = Math.max(320, container.clientWidth)
  const height = Math.max(240, container.clientHeight)

  scene = new THREE.Scene()
  scene.background = new THREE.Color('#22130b')
  scene.fog = new THREE.FogExp2('#1c120d', 0.00046)
  camera = new THREE.PerspectiveCamera(42, width / height, 0.35, 1350)

  try {
    renderer = new THREE.WebGLRenderer({ antialias: !isMobile.value, powerPreference: 'high-performance' })
  } catch {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'default' })
    } catch (err) {
      console.warn('3D 世界地圖無法初始化 WebGL：', err)
      container.innerHTML = '<div style="display:grid;place-items:center;height:100%;padding:24px;color:#dfcaa0;background:#1e130b;text-align:center;font-size:14px;line-height:1.7;">目前瀏覽器未啟用 WebGL／硬體加速，無法渲染 3D 世界地圖。<br>請在瀏覽器設定中開啟硬體加速，或改用清單／2D 模式旅行。</div>'
      return
    }
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile.value ? 1.25 : 1.5))
  renderer.setSize(width, height)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const onContextLost = (e: Event) => { e.preventDefault() }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost, false)
  ;(renderer.domElement as HTMLCanvasElement & { __onCtxLost?: (e: Event) => void }).__onCtxLost = onContextLost
  container.appendChild(renderer.domElement)

  hemiLight = new THREE.HemisphereLight('#dfeeff', '#564a38', 0.96)
  sunLight = new THREE.DirectionalLight('#fff5df', 2.18)
  sunLight.position.set(115, 275, 140)
  const rimLight = new THREE.DirectionalLight('#84b4d8', 0.55)
  rimLight.position.set(-190, 135, -175)
  scene.add(hemiLight, sunLight, rimLight)
  applyLightMood(true)

  // 真 3D 胡桃紅木桌面襯底＋立體雕花燙金沙盤大畫框（適配 480×320 世界並保持固定視覺外框比例！）
  walker = new THREE.Group()
  const frameGroup = new THREE.Group()
  const woodMat = new THREE.MeshStandardMaterial({ color: '#33180d', roughness: 0.58, metalness: 0.08 })
  const seaBedMat = new THREE.MeshBasicMaterial({ color: '#051a2e' })
  const goldMat = new THREE.MeshStandardMaterial({ color: '#cfa34e', roughness: 0.34, metalness: 0.72 })
  const goldDarkMat = new THREE.MeshStandardMaterial({ color: '#7d591e', roughness: 0.46, metalness: 0.58 })

  const tablePlane = new THREE.Mesh(new THREE.PlaneGeometry(1360, 1020), woodMat)
  tablePlane.rotation.x = -Math.PI / 2
  tablePlane.position.y = -0.75
  const seaWell = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W + 2.4, WORLD_H + 2.4), seaBedMat)
  seaWell.rotation.x = -Math.PI / 2
  seaWell.position.y = -0.42
  frameGroup.add(tablePlane, seaWell)

  const rimW = 9.8
  const rimH = 3.6
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(WORLD_W + rimW * 2, rimH, rimW), goldMat)
  topBar.position.set(0, 0.55, -WORLD_H / 2 - rimW / 2)
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(WORLD_W + rimW * 2, rimH, rimW), goldMat)
  botBar.position.set(0, 0.55, WORLD_H / 2 + rimW / 2)
  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(rimW, rimH, WORLD_H), goldMat)
  leftBar.position.set(-WORLD_W / 2 - rimW / 2, 0.55, 0)
  const rightBar = new THREE.Mesh(new THREE.BoxGeometry(rimW, rimH, WORLD_H), goldMat)
  rightBar.position.set(WORLD_W / 2 + rimW / 2, 0.55, 0)
  frameGroup.add(topBar, botBar, leftBar, rightBar)

  // 四角立體浮雕金飾角花
  for (const [cx, cz] of [
    [-WORLD_W / 2 - rimW / 2, -WORLD_H / 2 - rimW / 2],
    [WORLD_W / 2 + rimW / 2, -WORLD_H / 2 - rimW / 2],
    [-WORLD_W / 2 - rimW / 2, WORLD_H / 2 + rimW / 2],
    [WORLD_W / 2 + rimW / 2, WORLD_H / 2 + rimW / 2],
  ] as const) {
    const boss = new THREE.Mesh(new THREE.BoxGeometry(rimW * 1.24, rimH * 1.28, rimW * 1.24), goldDarkMat)
    boss.position.set(cx, 0.85, cz)
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.4, 1.0, 12), goldMat)
    finial.position.set(cx, 2.75, cz)
    frameGroup.add(boss, finial)
  }
  scene.add(frameGroup)

  const mountAtlas = () => {
    if (unmounted || !renderer || !scene) return
    atlas = new WorldAtlas3D(renderer.capabilities.getMaxAnisotropy(), () => {
      nodesReady.value++
      if (hereNode.value) selectedId.value = hereNode.value.id
      atlas?.setRoutesVisible(showRoutes.value)
      atlas?.setBordersVisible?.(showBorders.value)
      atlas?.setHighlightPath(selectedRoute.value)
      loading.value = false
    })
    scene.add(atlas.root)
    nodesReady.value++
  }

  // 首次冷啟動時先讓瀏覽器把視窗與載入遮罩畫出一幀，徹底消除「點擊按鈕後畫面凍住」的體感；
  // 第二次開啟起靜態快取已就緒，直接同步秒開！
  const isVitest = typeof import.meta !== 'undefined' && Boolean((import.meta as { env?: { VITEST?: unknown } }).env?.VITEST)
  const checkWarm = (WorldAtlas3D as { isCacheWarm?: () => boolean }).isCacheWarm
  const needsColdYield = !isVitest && typeof checkWarm === 'function' && !checkWarm()
  if (needsColdYield) {
    coldBuildTimer = setTimeout(() => {
      coldBuildTimer = null
      mountAtlas()
    }, 16)
  } else {
    mountAtlas()
  }

  // Q 版二頭身卡通主角模型（取代舊圓錐棋子）
  walkerRig = createCartoonAdventurer(
    partyVisuals.value[0] ?? {
      id: 'player',
      name: '冒險者',
      race: 'human',
      classId: 'fighter',
      isPlayer: true,
    },
  )
  walker.add(walkerRig.group)
  walker.visible = false
  walker.userData.frameGroup = frameGroup
  scene.add(walker)
  window.addEventListener('keydown', onWalkKeyDown)
  window.addEventListener('keyup', onWalkKeyUp)
  window.addEventListener('blur', clearWalkKeys)
  document.addEventListener('visibilitychange', clearWalkKeys)
  window.addEventListener('focusin', clearWalkKeys)
  nodesReady.value++

  resizeObserver = new ResizeObserver(() => {
    if (!renderer || !camera || !container) return
    const nw = Math.max(320, container.clientWidth)
    const nh = Math.max(240, container.clientHeight)
    camera.aspect = nw / nh
    camera.updateProjectionMatrix()
    renderer.setSize(nw, nh)
  })
  resizeObserver.observe(container)

  let prevTs = performance.now()
  let lastLabelSig = ''
  let cachedNpcDay = -1
  let cachedNpcHour = -1
  let cachedNpcMin = -1
  let cachedNpcCell = -2
  let cachedNpcRoadHours = -1
  let cachedNpcPartyLen = -1
  let cachedNpcJourneysRef: Record<string, unknown> | undefined = undefined
  let cachedNpcJourneysCount = -1
  let cachedNpcTravelersList: WorldNpcTraveler[] = []
  const countOwnKeys = (obj: Record<string, unknown> | undefined): number => {
    if (!obj) return 0
    let n = 0
    for (const _ in obj) n++
    return n
  }
  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick)
    if (document.hidden) {
      prevTs = now
      return
    }
    const dt = Math.min(0.05, (now - prevTs) / 1000)
    prevTs = now
    updateWalker(dt)
    updateRoadWalk(dt)

    if (!exploring.value && !followingRoad.value && mapPanKeys.size > 0) {
      const fwd = Number(mapPanKeys.has('w')) - Number(mapPanKeys.has('s'))
      const right = Number(mapPanKeys.has('d')) - Number(mapPanKeys.has('a'))
      const len = Math.hypot(fwd, right)
      if (len > 0) {
        const step = (camState.dist * 0.96 * dt) / len
        const sinY = Math.sin(camState.yaw)
        const cosY = Math.cos(camState.yaw)
        camState.goalTx += (right * cosY - fwd * sinY) * step
        camState.goalTz += (-right * sinY - fwd * cosY) * step
        clampTarget()
      }
    }

    let travelerPose: { wx: number; wy: number; wz: number; heading: number } | null = null
    if (autoMarching.value && fastTravel.journey.value?.onWorldMap) {
      const j = fastTravel.journey.value
      travelerPose = atlas?.syncTraveler?.({
        active: true,
        fromId: j.legFromId,
        toId: j.legToId,
        progress: j.legProgress,
        mode: j.legMode,
        moving: !fastTravel.pausedByUser.value && (!fastTravel.activeEncounter.value || fastTravel.subStep.value < 0.84),
        alert: fastTravel.slowingForEvent.value || !!fastTravel.activeEncounter.value,
        party: partyVisuals.value,
        tSec: now * 0.001,
        camDistAtlas: camState.dist,
        camYaw: camState.yaw,
      }) ?? null
      if (travelerPose && fastTravel.followTraveler.value && mapPanKeys.size === 0 && dragMode === 'none') {
        camState.goalTx = travelerPose.wx
        camState.goalTz = travelerPose.wz
        clampTarget()
      }
      fastTravel.tickFastTravel(dt, travelerPose)
    } else {
      atlas?.syncTraveler?.({ active: false, tSec: now * 0.001, camDistAtlas: camState.dist })
    }
    const traveling = autoMarching.value && !!fastTravel.journey.value?.onWorldMap
    if (atlas && game.state) {
      const s = game.state
      let journeysCount = countOwnKeys(s.npcJourneys)
      if (journeysCount === 0) {
        seedWorldNpcJourneys(s)
        journeysCount = countOwnKeys(s.npcJourneys)
      }
      const journeysRef = s.npcJourneys ? toRaw(s.npcJourneys) : undefined
      const cellIndex = s.road ? (s.position?.x ?? fastTravel.journey.value?.cellIndex ?? -1) : -1
      const roadHours = s.road?.hours ?? -1
      if (
        s.time.day !== cachedNpcDay ||
        s.time.hour !== cachedNpcHour ||
        s.time.minute !== cachedNpcMin ||
        cellIndex !== cachedNpcCell ||
        roadHours !== cachedNpcRoadHours ||
        s.party.length !== cachedNpcPartyLen ||
        journeysRef !== cachedNpcJourneysRef ||
        journeysCount !== cachedNpcJourneysCount
      ) {
        cachedNpcDay = s.time.day
        cachedNpcHour = s.time.hour
        cachedNpcMin = s.time.minute
        cachedNpcCell = cellIndex
        cachedNpcRoadHours = roadHours
        cachedNpcPartyLen = s.party.length
        cachedNpcJourneysRef = journeysRef
        cachedNpcJourneysCount = journeysCount
        cachedNpcTravelersList = worldNpcTravelers(s, 0)
      }
      const extraDays = fastTravel.journey.value?.onWorldMap
        ? fastTravel.journey.value.subElapsedDays
        : 0
      atlas.syncNpcTravelers({
        travelers: cachedNpcTravelersList,
        dt,
        tSec: now * 0.001,
        camDistAtlas: camState.dist,
        camYaw: camState.yaw,
        moving: traveling && !fastTravel.pausedByUser.value,
        extraDays,
      })
    }
    const k = 1 - Math.exp(-dt * 9.5)
    camState.tx += (camState.goalTx - camState.tx) * k
    camState.tz += (camState.goalTz - camState.tz) * k
    camState.dist += (camState.goalDist - camState.dist) * k
    camState.yaw += (camState.goalYaw - camState.yaw) * k
    camState.pitch += (camState.goalPitch - camState.pitch) * k

    const ty = atlas ? Math.max(0.1, atlas.sampleHeight(camState.tx, camState.tz)) : 0.2
    const horiz = Math.cos(camState.pitch) * camState.dist
    camera!.position.set(camState.tx + Math.sin(camState.yaw) * horiz, ty + Math.sin(camState.pitch) * camState.dist, camState.tz + Math.cos(camState.yaw) * horiz)
    camera!.lookAt(camState.tx, ty, camState.tz)
    camera!.updateMatrixWorld()

    if (Math.abs(camDist.value - camState.dist) > 0.02) camDist.value = camState.dist
    if (Math.abs(camYaw.value - camState.yaw) > 0.0005) camYaw.value = camState.yaw

    if (atlas && hereNode.value && selectedNode.value) {
      const vw = container.clientWidth
      const vh = container.clientHeight
      const filterBits =
        (filters.capital ? 1 : 0) |
        (filters.city ? 2 : 0) |
        (filters.town ? 4 : 0) |
        (filters.port ? 8 : 0) |
        (filters.village ? 16 : 0) |
        (filters.fort ? 32 : 0) |
        (filters.dungeon ? 64 : 0) |
        (showBorders.value ? 128 : 0)
      const labelSig = `${Math.round(camState.tx * 40)},${Math.round(camState.tz * 40)},${Math.round(camState.dist * 20)},${Math.round(camState.yaw * 500)},${Math.round(camState.pitch * 500)},${vw}x${vh},${hereNode.value.id},${selectedNode.value.id},${filterBits}`
      const projectLabels = labelSig !== lastLabelSig
      const snap = atlas.update({
        dt, tSec: now * 0.001, camera: camera!,
        viewportW: vw, viewportH: vh,
        camDistAtlas: camState.dist, targetAtlasX: camState.tx, targetAtlasZ: camState.tz,
        hereNode: hereNode.value, selectedNode: selectedNode.value, filters,
        projectLabels,
        allowBuildDiorama: !fastTravel.journey.value?.active && !fastTravel.activeEncounter.value && !game.state?.roadEvent,
      })
      if (projectLabels) {
        lastLabelSig = labelSig
        screenLabels.value = snap.screenLabels
        regionLabels.value = snap.regionLabels
        realmLabels.value = snap.realmLabels
      }
      if (activeDioramaNode.value !== snap.activeDioramaNode) {
        activeDioramaNode.value = snap.activeDioramaNode
      }
    }
    renderer!.render(scene!, camera!)
  }
  rafId = requestAnimationFrame(tick)
})

onBeforeUnmount(() => {
  unmounted = true
  if (coldBuildTimer !== null) { clearTimeout(coldBuildTimer); coldBuildTimer = null }
  cancelAnimationFrame(rafId)
  if (lightTweenRaf) cancelAnimationFrame(lightTweenRaf)
  window.removeEventListener('keydown', onWalkKeyDown)
  window.removeEventListener('keyup', onWalkKeyUp)
  window.removeEventListener('blur', clearWalkKeys)
  document.removeEventListener('visibilitychange', clearWalkKeys)
  roadAnimation = null
  window.removeEventListener('focusin', clearWalkKeys)
  clearWalkKeys()
  const fg = walker?.userData?.frameGroup as THREE.Group | undefined
  disposeObject3D(fg)
  disposeObject3D(walker)
  walkerRig?.dispose()
  walkerRig = null
  walker = null
  resizeObserver?.disconnect()
  atlas?.dispose(); atlas = null
  disposeObject3D(scene)
  if (renderer) {
    const dom = renderer.domElement as HTMLCanvasElement & { __onCtxLost?: (e: Event) => void }
    if (dom.__onCtxLost) dom.removeEventListener('webglcontextlost', dom.__onCtxLost)
    disposeRenderer(renderer)
    renderer = null
  }
  scene = null; camera = null
})
</script>

<template>
  <div
    class="wm3d-root"
    @mousedown="onMouseDown"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @wheel="onWheel"
    @auxclick.prevent
  >
    <div ref="mountRef" class="wm3d-canvas" />
    <WorldTravelTopClock
      v-if="autoMarching"
      :journey="fastTravel.journey.value"
      :speed-mode="fastTravel.speedMode.value"
      :paused="fastTravel.pausedByUser.value"
      :slowing-for-event="fastTravel.slowingForEvent.value"
      :following-camera="fastTravel.followTraveler.value"
      :ambient-activity="fastTravel.currentAmbientActivity.value"
      :ambient-key="fastTravel.ambientActivitySeq.value"
      @toggle-speed="fastTravel.toggleSpeed()"
      @toggle-pause="fastTravel.togglePause()"
      @refocus="fastTravel.resumeCameraFollow()"
    />
    <div v-if="autoMarching" class="wc3-travel-right-stack">
      <WorldTravelEventCard
        :encounter="fastTravel.activeEncounter.value"
        :countdown-ratio="fastTravel.encounterCountdownRatio.value"
        :countdown-seconds="fastTravel.encounterCountdownLeft.value"
        docked
        @engage="onEngageWorld3DEncounter"
        @bypass="fastTravel.chooseBypass()"
      />
      <WorldTravelLogPanel
        :journey="fastTravel.journey.value"
        docked
      />
    </div>
    <div v-show="frameOpacity > 0.02" class="gilded-frame" :style="{ opacity: frameOpacity, transform: `scale(${1 + (1 - frameOpacity) * 0.06})` }" aria-hidden="true">
      <span class="corner tl" /><span class="corner tr" /><span class="corner bl" /><span class="corner br" />
    </div>

    <div class="overlay-layer" aria-hidden="true">
      <span v-for="r in regionLabels" v-show="r.visible" :key="r.id" class="region-tag" :style="{ transform: `translate3d(${r.x}px, ${r.y}px, 0) translate(-50%, -50%)` }">{{ r.name }}</span>
      <span
        v-for="rm in realmLabels"
        v-show="rm.visible && showBorders"
        :key="`realm-${rm.id}`"
        class="realm-tag"
        :style="{ transform: `translate3d(${rm.x}px, ${rm.y}px, 0) translate(-50%, -50%)`, color: rm.color }"
      >
        {{ rm.name }}
      </span>
    </div>

    <div class="overlay-layer labels-layer">
      <button
        v-for="lb in screenLabels"
        v-show="lb.visible"
        :key="lb.id"
        type="button"
        class="pin-label"
        :class="[lb.cat, { here: lb.isHere, selected: lb.isSelected }]"
        :style="{ transform: `translate3d(${lb.x}px, ${lb.y}px, 0) translate(-50%, -100%) scale(${lb.scale})` }"
        @pointerdown.stop
        @click.stop="onLabelClick(atlas?.nodeMap.get(lb.id))"
      >
        <i class="pin-dot" /><span>{{ lb.name }}</span><em v-if="lb.isHere" class="here-pill">{{ game.state?.road ? '出發地' : '當前' }}</em>
      </button>
    </div>

    <aside v-if="selectedNode" class="wm-hud hud-tl" :class="{ collapsed: !detailOpen }">
      <!-- 手機收起態：底部單行精簡地標條，不遮擋 3D 地圖主視野 -->
      <div v-if="!detailOpen" class="crest-mini-bar">
        <button type="button" class="mini-info-btn" @click="detailOpen = true">
          <span class="crest-shield mini" :class="selectedNode.category">
            <GameIcon :name="selectedNode.category === 'dungeon' ? 'skull' : selectedNode.category === 'port' ? 'compass' : 'flag'" :size="13" />
          </span>
          <span class="mini-texts">
            <strong>{{ selectedNode.name }}</strong>
            <small>{{ selectedNode.regionName }}<template v-if="selectedRoute"> · {{ selectedRouteDays }}</template></small>
          </span>
          <span class="mini-expand">詳情 ▲</span>
        </button>
        <button
          v-if="hereNode && selectedNode.id !== hereNode.id && selectedRoute && travelInfo.canTravel"
          type="button"
          class="mini-go-btn"
          @click="embarkSelected"
        >啟程</button>
        <button
          v-else
          type="button"
          class="mini-fly-btn"
          @click="flyToNode(selectedNode, true)"
        >俯瞰</button>
      </div>

      <div v-else class="crest-card">
        <div class="crest-head">
          <div class="crest-shield" :class="selectedNode.category">
            <GameIcon :name="selectedNode.category === 'dungeon' ? 'skull' : selectedNode.category === 'port' ? 'compass' : 'flag'" :size="18" />
          </div>
          <div class="crest-titles">
            <strong>{{ selectedNode.name }}</strong>
            <span>{{ selectedNode.regionName }}<template v-if="selectedNode.faction">・{{ factionName(selectedNode.faction) }}</template></span>
          </div>
          <button type="button" class="crest-close-btn" title="收起詳情" aria-label="收起詳情" @click="detailOpen = false">✕</button>
        </div>
        <p class="crest-lore">{{ selectedNode.profile.lore }}</p>
        <div v-if="selectedNode.profile.landmarks.length" class="crest-landmarks">
          <span v-for="lm in selectedNode.profile.landmarks.slice(0, 4)" :key="lm" class="lm-chip">{{ lm }}</span>
        </div>
        <div class="crest-meta">
          <span v-if="selectedNode.rawType !== 'dungeon'">魅氣・{{ charmName(charmLevel(selectedNode.id)) }}</span>
          <span v-if="hereNode && selectedNode.id === hereNode.id" class="meta-here">📍 {{ game.state?.road ? '旅途出發地' : '你目前正身處此地' }}</span>
          <template v-else-if="selectedRoute">
            <span class="meta-route">🧭 距此約 <b>{{ selectedRouteDays }}</b>（{{ selectedRouteModes }}）</span>
            <span v-if="travelInfo.viaText" class="meta-sub">途經：{{ travelInfo.viaText }}</span>
            <span v-if="travelInfo.totalFare > 0" class="meta-fare">
              ⛵ 船資：全隊 <b>{{ formatMoney(travelInfo.totalFare) }}</b><template v-if="travelInfo.partySize > 1">（每人 {{ formatMoney(travelInfo.perPersonFare) }}）</template>
            </span>
            <span v-if="travelInfo.overdueHint" class="meta-warn" :class="{ hard: travelInfo.overdue === 'will' }">⏳ {{ travelInfo.overdueHint }}</span>
          </template>
          <span v-else class="meta-muted">尚未探明直達航線</span>
        </div>
        <button
          v-if="hereNode && selectedNode.id !== hereNode.id && selectedRoute"
          type="button"
          class="travel-go-btn"
          :disabled="!travelInfo.canTravel"
          :title="travelInfo.canTravel ? `直接啟程前往 ${selectedNode.name}` : travelInfo.reason"
          @click="embarkSelected"
        >
          <GameIcon name="compass" :size="14" />
          <span>{{ travelInfo.canTravel ? `啟程前往・${selectedNode.name}` : travelInfo.reason }}</span>
        </button>
        <p v-if="travelFeedback" class="travel-err">{{ travelFeedback }}</p>
        <div class="crest-actions">
          <button type="button" class="gold-act primary" @click="flyToNode(selectedNode, true); if (isMobile) detailOpen = false"><GameIcon name="search" :size="13" />俯瞰 3D {{ selectedNode.category === 'dungeon' ? '遺跡' : '城邦' }}</button>
          <button type="button" class="gold-act" @click="flyToOverview; if (isMobile) detailOpen = false"><GameIcon name="map" :size="13" />全大陸全景</button>
        </div>
      </div>
    </aside>

    <aside class="wm-hud hud-bl">
      <div class="legend-card">
        <button type="button" class="legend-head" @click="legendOpen = !legendOpen">
          <span><GameIcon name="eye" :size="12" /> 圖例與篩選</span><small>{{ legendOpen ? '收起' : '展開' }}</small>
        </button>
        <div v-if="legendOpen" class="legend-list">
          <label v-for="item in LEGEND_ITEMS" :key="item.cat" class="leg-row">
            <input v-model="filters[item.cat]" type="checkbox" /><i class="leg-dot" :style="{ background: item.color }" /><span>{{ item.name }}</span>
          </label>
          <label class="leg-row route-row"><input v-model="showRoutes" type="checkbox" /><i class="leg-line" /><span>商路與海航線</span></label>
          <label class="leg-row"><input v-model="showBorders" type="checkbox" /><i class="leg-border" /><span>國境線與勢力版圖</span></label>
          <div v-if="showBorders" class="border-sub-legend">
            <span><i class="b-sample land" />主權國界</span>
            <span><i class="b-sample front" />魔族前線</span>
            <span><i class="b-sample sea" />東海海疆</span>
          </div>
        </div>
      </div>
    </aside>

    <aside class="wm-hud hud-tr">
      <div class="ctrl-bar">
        <button v-if="!game.state?.road" type="button" class="ctrl-btn" :class="{ on: exploring }" :disabled="loading || !atlas?.nodeMap.has(props.here)" @click="toggleExploring">{{ exploring ? '退出探索' : '探索行走' }}</button>
        <button v-else-if="!followingRoad" type="button" class="ctrl-btn" :disabled="loading || !roadCanStep" @click="startFollowingRoad">恢復旅途地圖</button>
        <button type="button" class="ctrl-btn" @click="flyToOverview"><GameIcon name="map" :size="13" />全景</button>
        <button type="button" class="ctrl-btn" @click="flyToNode(hereNode, false)"><GameIcon name="pin" :size="13" />定位我</button>
        <button type="button" class="ctrl-btn" :class="{ on: showBorders }" title="切換現實風格世界國境線與十二政權版圖（預設關閉）" @click="showBorders = !showBorders"><GameIcon name="flag" :size="13" />{{ showBorders ? '國境線：開' : '國境線' }}</button>
        <button type="button" class="ctrl-btn" :class="{ on: topDownMode }" @click="toggleTopDown"><GameIcon name="compass" :size="13" />{{ topDownMode ? '俯瞰中' : '3D斜視' }}</button>
        <button type="button" class="ctrl-btn" @click="cycleLightMood"><GameIcon :name="lightMood === 'night' ? 'moon' : 'sun'" :size="13" />{{ DAY_PHASE_LABEL[lightMood] }}</button>
      </div>
      <div v-if="activeDioramaNode" class="diorama-banner">
        <span>{{ activeDioramaNode.category === 'dungeon' ? '🕳 正在俯瞰 3D 地牢遺跡' : '🏰 正在俯瞰 3D 城邦沙盤' }}</span>
        <b>{{ activeDioramaNode.name }}</b>
      </div>
    </aside>

    <aside class="wm-hud hud-br">
      <div class="zoom-pill">
        <span class="lod-tag" :class="zoomLevel.toLowerCase()">{{ zoomLevelText }}</span>
        <div class="zoom-btns">
          <button type="button" @click="zoomStep(0.75)">＋</button>
          <button type="button" @click="zoomStep(1.32)">－</button>
        </div>
      </div>
      <button type="button" class="compass-dial" title="點擊復位正北（中鍵拖曳旋轉視角）" @click="resetNorth">
        <span class="compass-n">北</span>
        <span class="compass-needle" :style="{ transform: `rotate(${-camYaw}rad)` }" />
      </button>
    </aside>

    <div v-if="followingRoad" class="walk-notice wm-hud" role="status">
      <strong>實際旅途・道路進度示意</strong>
      <span>按住 W／上方向鍵或長按按鈕連續前進；每格都按遊戲規則結算。這不是人尺度道路。</span>
      <span>{{ roadVisualNotice }}</span>
      <button type="button" class="gold-act" :disabled="!roadCanStep" @click="stepRoad">往前走一格</button>
      <button type="button" class="gold-act" style="touch-action: none" :disabled="!roadCanStep" @pointerdown.stop="onRoadPointerDown" @pointerup.stop="onRoadPointerEnd" @pointercancel.stop="onRoadPointerEnd" @lostpointercapture="onRoadPointerEnd" @click.stop="onRoadButtonClick">按住持續前進</button>
      <button type="button" class="gold-act" @click="emit('close')">暫停並返回道路介面</button>
      <span v-if="!roadCanStep">旅途暫停，請返回遊戲處理事件或離開支線。</span>
      <span>遇到事件、戰鬥或抵達將返回遊戲；關閉地圖後仍可在道路介面繼續旅途，重新打開地圖可恢復。</span>
      <span v-if="travelFeedback">{{ travelFeedback }}</span>
    </div>
    <div v-else-if="exploring" class="walk-notice wm-hud" role="status">
      <strong>沙盤探索・非實際旅行</strong>
      <span>WASD／方向鍵移動，拖曳旋轉視角；不推進時間或旅途，也不改變實際所在地。</span>
      <span v-if="walkBlocked">已到地圖邊緣或疑似水域，無法前進。</span>
      <button v-if="nearbyName" type="button" class="gold-act" @click="nearbyNode && (selectedId = nearbyNode.id)">選擇附近地點：{{ nearbyName }}（E）</button>
      <span>選點後需使用原有「啟程」按鈕，仍會檢查權限及費用。</span>
    </div>
    <div v-else class="wm-hint" aria-hidden="true">WASD / 左鍵拖動調整地圖位置 · 滾輪無級縮放進 3D 城邦／地牢沙盤 · 中鍵拖動旋轉視角 · 雙擊城邦飛鏡俯瞰</div>
    <div v-if="loading" class="wm-loading">正在生成高清 3D 浮雕大陸與東海波光…</div>
  </div>
</template>

<style scoped>
.wm3d-root { position: relative; width: 100%; height: min(78vh, 760px); min-height: 520px; border-radius: 6px; overflow: hidden; background: #0c1721; user-select: none; -webkit-user-select: none; touch-action: none; cursor: grab; }
.wm3d-root:active { cursor: grabbing; }
.walk-notice { left: 50%; bottom: 12px; transform: translateX(-50%); display: flex; flex-direction: column; gap: 4px; width: min(440px, 80%); padding: 9px 12px; border: 1px solid #b99351; border-radius: 6px; background: rgba(12, 19, 24, .94); color: #f5e6be; font-size: .72rem; text-align: center; }
.walk-notice strong { color: #ffd877; }
.wm3d-canvas { position: absolute; inset: 0; }
.gilded-frame { position: absolute; inset: 0; pointer-events: none; z-index: 6; border: 14px solid transparent; border-image: linear-gradient(135deg, #d7b15e 0%, #6b491c 22%, #f4d98d 48%, #5e3e16 74%, #dfb864 100%) 1; box-shadow: inset 0 0 0 2px rgba(255, 232, 168, 0.72), inset 0 0 0 6px #2a190c, inset 0 0 26px rgba(0, 0, 0, 0.72); transition: opacity 0.14s linear; }
.gilded-frame .corner { position: absolute; width: 28px; height: 28px; border: 3px solid #f2d282; box-shadow: 0 0 10px rgba(0, 0, 0, 0.65); }
.gilded-frame .tl { top: 2px; left: 2px; border-right: none; border-bottom: none; }
.gilded-frame .tr { top: 2px; right: 2px; border-left: none; border-bottom: none; }
.gilded-frame .bl { bottom: 2px; left: 2px; border-right: none; border-top: none; }
.gilded-frame .br { bottom: 2px; right: 2px; border-left: none; border-top: none; }
.overlay-layer { position: absolute; inset: 0; pointer-events: none; z-index: 4; overflow: hidden; }
.labels-layer { z-index: 5; }
.region-tag { position: absolute; top: 0; left: 0; padding: 2px 8px; border-radius: 999px; background: rgba(18, 13, 9, 0.52); border: 1px solid rgba(226, 186, 108, 0.35); color: #f4dca6; font-size: 0.76rem; font-weight: 800; letter-spacing: 0.14em; text-shadow: 0 1px 4px #000; white-space: nowrap; }
.realm-tag { position: absolute; top: 0; left: 0; font-size: 0.84rem; font-weight: 800; letter-spacing: 0.24em; filter: brightness(1.26) saturate(1.08); text-shadow: 0 1px 2px rgba(8, 6, 4, 0.98), 0 0 8px rgba(8, 6, 4, 0.95), 0 0 16px rgba(8, 6, 4, 0.78); opacity: 0.94; white-space: nowrap; }
.pin-label { position: absolute; top: 0; left: 0; pointer-events: auto; display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px 2px 5px; min-height: 0; border-radius: 999px; border: 1px solid rgba(235, 200, 128, 0.55); background: rgba(20, 15, 11, 0.78); color: #faf0d7; font-size: 0.72rem; font-weight: 700; line-height: 1.25; white-space: nowrap; cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.65); }
.pin-label:hover { background: rgba(54, 34, 18, 0.92); border-color: #ffd97a; }
.pin-label.selected { background: rgba(34, 58, 76, 0.92); border-color: #7ee5ff; }
.pin-label.here { border-color: #ffd04a; }
.pin-dot { width: 7px; height: 7px; border-radius: 50%; background: #d99a2e; }
.pin-label.capital .pin-dot { background: #e04a3a; width: 8px; height: 8px; }
.pin-label.city .pin-dot { background: #d46b3b; }
.pin-label.port .pin-dot { background: #3986cc; }
.pin-label.village .pin-dot { background: #4ea352; }
.pin-label.fort .pin-dot { background: #9c7e66; }
.pin-label.dungeon .pin-dot { background: #b174e0; }
.here-pill { font-style: normal; font-size: 0.6rem; padding: 0 4px; border-radius: 3px; background: #ffd04a; color: #261608; font-weight: 800; }
.wm-hud { position: absolute; z-index: 8; pointer-events: auto; }
.hud-tl { top: 20px; left: 20px; width: 256px; max-width: calc(100% - 40px); }
.hud-bl { bottom: 32px; left: 20px; }
.hud-tr { top: 20px; right: 20px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.hud-br { bottom: 32px; right: 20px; display: flex; align-items: flex-end; gap: 10px; }
.wc3-travel-right-stack {
  position: absolute;
  right: 0;
  top: 76px;
  bottom: 98px;
  z-index: 52;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-end;
  gap: 10px;
  pointer-events: none;
}
.crest-card, .legend-card { background: linear-gradient(175deg, rgba(28, 20, 14, 0.96), rgba(16, 11, 8, 0.98)); border: 1px solid rgba(208, 166, 86, 0.68); border-radius: 6px; color: #f4e6c8; box-shadow: 0 10px 26px rgba(0, 0, 0, 0.68); }
.crest-card { padding: 10px 12px; display: grid; gap: 7px; }
.crest-head { display: flex; align-items: center; gap: 9px; }
.crest-shield { flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle at 35% 30%, #c44a34, #5c1b12); border: 2px solid #e4bc69; color: #fff2cc; }
.crest-shield.port { background: radial-gradient(circle at 35% 30%, #3a7cb5, #183a5c); }
.crest-shield.village { background: radial-gradient(circle at 35% 30%, #4b8f4c, #1d4420); }
.crest-shield.dungeon { background: radial-gradient(circle at 35% 30%, #864db8, #361952); }
.crest-titles { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.crest-titles strong { font-size: 0.98rem; color: #fce4aa; }
.crest-titles span { font-size: 0.7rem; color: #ccb68c; }
.crest-close-btn {
  flex: none; width: 26px; height: 26px; padding: 0; min-height: 0; border-radius: 50%;
  border: 1px solid rgba(208, 166, 86, 0.45); background: rgba(18, 13, 9, 0.8); color: #e8cfa0;
  font-size: 0.74rem; line-height: 1; cursor: pointer; display: grid; place-items: center;
}
.crest-close-btn:hover { border-color: #f3cb78; color: #fff; }
.crest-mini-bar {
  display: flex; align-items: center; gap: 6px; padding: 6px 8px;
  border-radius: 10px; background: linear-gradient(180deg, rgba(28, 20, 14, 0.96), rgba(16, 11, 8, 0.98));
  border: 1px solid rgba(208, 166, 86, 0.68); box-shadow: 0 8px 22px rgba(0, 0, 0, 0.7);
}
.mini-info-btn {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 0; min-height: 32px;
  border: none; background: transparent; box-shadow: none; color: #f4e6c8; text-align: left;
}
.crest-shield.mini { width: 26px; height: 26px; border-width: 1.5px; }
.mini-texts { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }
.mini-texts strong { font-size: 0.86rem; color: #fce4aa; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-texts small { font-size: 0.68rem; color: #ccb68c; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-expand { flex: none; font-size: 0.7rem; font-weight: 700; color: #f0ca75; white-space: nowrap; padding-right: 2px; }
.mini-go-btn, .mini-fly-btn {
  flex: none; padding: 5px 11px; min-height: 32px; border-radius: 6px; font-size: 0.76rem; font-weight: 800; white-space: nowrap;
}
.mini-go-btn { border: 1px solid #82d9a4; background: linear-gradient(180deg, #2d7a52, #1b4d34); color: #f4fff7; }
.mini-fly-btn { border: 1px solid #d99d43; background: linear-gradient(180deg, #b8422b, #7d2415); color: #fff2d6; }
.crest-lore { margin: 0; font-size: 0.74rem; line-height: 1.5; color: #e6d7ba; }
.crest-landmarks { display: flex; flex-wrap: wrap; gap: 4px; }
.lm-chip { padding: 1px 6px; border-radius: 3px; background: rgba(214, 170, 88, 0.14); border: 1px solid rgba(214, 170, 88, 0.35); color: #f0d494; font-size: 0.65rem; }
.crest-meta { display: flex; flex-direction: column; gap: 2px; font-size: 0.7rem; color: #cbb894; padding-top: 4px; border-top: 1px dashed rgba(214, 170, 88, 0.28); }
.meta-here { color: #ffd460; font-weight: 700; }
.meta-route { color: #8fe8ff; }
.meta-sub { color: #c7b89c; font-size: 0.67rem; }
.meta-fare { color: #f6d57a; }
.meta-warn { color: #f5b963; font-size: 0.68rem; }
.meta-warn.hard { color: #ff8e7a; font-weight: 700; }
.meta-muted { color: #9c8c72; }
.travel-go-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px;
  min-height: 0;
  border-radius: 5px;
  border: 1px solid #82d9a4;
  background: linear-gradient(180deg, #2d7a52, #1b4d34);
  color: #f4fff7;
  font-size: 0.78rem;
  font-weight: 800;
  letter-spacing: 0.03em;
  cursor: pointer;
  box-shadow: 0 3px 12px rgba(24, 96, 58, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  transition: filter 0.14s, transform 0.12s;
}
.travel-go-btn:hover:not(:disabled) { filter: brightness(1.12); transform: translateY(-1px); }
.travel-go-btn:active:not(:disabled) { transform: translateY(0); }
.travel-go-btn:disabled {
  border-color: rgba(186, 160, 114, 0.32);
  background: rgba(58, 48, 38, 0.72);
  color: #b4a38a;
  box-shadow: none;
  cursor: not-allowed;
}
.travel-err {
  margin: 0;
  padding: 4px 7px;
  border-radius: 4px;
  border: 1px solid rgba(235, 112, 92, 0.55);
  background: rgba(132, 34, 24, 0.34);
  color: #ffd0c6;
  font-size: 0.69rem;
  line-height: 1.4;
}
.crest-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.gold-act { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 5px 8px; min-height: 0; border-radius: 4px; border: 1px solid rgba(208, 166, 86, 0.6); background: rgba(244, 214, 146, 0.12); color: #f6e1b2; font-size: 0.72rem; font-weight: 700; cursor: pointer; }
.gold-act.primary { border-color: #d99d43; background: linear-gradient(180deg, #b8422b, #7d2415); color: #fff2d6; }
.legend-card { padding: 6px 9px; min-width: 144px; }
.legend-head { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0; min-height: 0; border: none; background: transparent; color: #f2d79a; font-size: 0.74rem; font-weight: 700; cursor: pointer; }
.legend-list { display: grid; gap: 4px; margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(208, 166, 86, 0.28); }
.leg-row { display: flex; align-items: center; gap: 6px; font-size: 0.7rem; color: #e6d8bc; cursor: pointer; }
.leg-row input { margin: 0; accent-color: #d9a043; }
.leg-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.leg-line { width: 14px; height: 0; border-top: 2px dashed #e6cf92; flex: none; }
.leg-border { width: 14px; height: 0; border-top: 2px solid #f4da90; box-shadow: 0 0 0 1px rgba(24, 16, 10, 0.8); flex: none; }
.route-row { margin-top: 2px; padding-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.border-sub-legend { display: flex; flex-wrap: wrap; gap: 4px 8px; padding-left: 18px; font-size: 0.63rem; color: #ccb892; }
.border-sub-legend span { display: inline-flex; align-items: center; gap: 4px; }
.b-sample { width: 12px; height: 0; flex: none; }
.b-sample.land { border-top: 2px solid #f6e09e; }
.b-sample.front { border-top: 2px dashed #ff545c; }
.b-sample.sea { border-top: 2px dotted #58c6ff; }
.ctrl-bar { display: flex; flex-wrap: wrap; gap: 5px; }
.ctrl-btn { display: inline-flex; align-items: center; gap: 4px; padding: 5px 9px; min-height: 0; border-radius: 999px; border: 1px solid rgba(212, 170, 92, 0.62); background: rgba(24, 17, 12, 0.86); color: #f3dfb4; font-size: 0.72rem; font-weight: 700; cursor: pointer; }
.ctrl-btn:hover, .ctrl-btn.on { background: rgba(150, 52, 32, 0.88); border-color: #f3cb78; color: #fff6dc; }
.diorama-banner { display: flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: rgba(30, 52, 42, 0.88); border: 1px solid rgba(136, 218, 170, 0.62); color: #daf8e4; font-size: 0.72rem; }
.diorama-banner b { color: #ffe799; }
.zoom-pill { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 999px; background: rgba(24, 17, 12, 0.88); border: 1px solid rgba(208, 166, 86, 0.58); color: #f3dfb4; font-size: 0.7rem; }
.lod-tag { font-weight: 700; white-space: nowrap; }
.lod-tag.l3 { color: #8cf0b4; }
.lod-tag.l2 { color: #8adfff; }
.zoom-btns { display: inline-flex; gap: 3px; }
.zoom-btns button { width: 22px; height: 22px; padding: 0; min-height: 0; border-radius: 50%; border: 1px solid rgba(212, 170, 92, 0.55); background: rgba(255, 240, 200, 0.1); color: #fae5b4; font-weight: 800; cursor: pointer; }
.compass-dial { position: relative; width: 48px; height: 48px; padding: 0; min-height: 0; border-radius: 50%; border: 2px solid #d5aa56; background: radial-gradient(circle, #2a1e15 0%, #140e0a 80%); cursor: pointer; }
.compass-n { position: absolute; top: 2px; left: 50%; transform: translateX(-50%); font-size: 0.56rem; font-weight: 800; color: #f2ca74; }
.compass-needle { position: absolute; top: 50%; left: 50%; width: 4px; height: 26px; margin-left: -2px; margin-top: -13px; background: linear-gradient(180deg, #e04632 0 50%, #d8cbb0 50% 100%); clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
.wm-hint { position: absolute; left: 50%; bottom: 7px; transform: translateX(-50%); z-index: 7; padding: 2px 10px; border-radius: 999px; background: rgba(12, 10, 8, 0.65); color: #d6c39c; font-size: 0.66rem; white-space: nowrap; pointer-events: none; }
.wm-loading { position: absolute; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(12, 23, 33, 0.86); color: #f4dca6; font-size: 0.92rem; font-weight: 700; }
/* 手機豎屏與橫屏全面適配：不遮擋 3D 畫面、工具列單行橫滑、城邦詳情改為底部可收起抽屜（橫屏靠左） */
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .wm3d-root { height: calc(100dvh - 168px); min-height: 410px; border-radius: 4px; }
  .gilded-frame { border-width: 5px; }
  .gilded-frame .corner { width: 14px; height: 14px; border-width: 2px; }
  .hud-tr {
    top: 8px; left: 8px; right: 8px; align-items: stretch; gap: 5px; pointer-events: none;
  }
  .ctrl-bar {
    pointer-events: auto;
    flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch;
    gap: 5px; padding-bottom: 2px;
  }
  .ctrl-bar::-webkit-scrollbar { display: none; }
  .ctrl-btn { flex: none; padding: 5px 10px; min-height: 30px; font-size: 0.72rem; white-space: nowrap; }
  .diorama-banner { align-self: flex-start; font-size: 0.68rem; padding: 3px 8px; }

  .hud-tl {
    top: auto; left: 8px; right: 8px; bottom: 8px; width: auto; max-width: none; z-index: 10;
  }
  .hud-tl .crest-card {
    max-height: 46dvh; overflow-y: auto; overscroll-behavior: contain; padding: 10px 11px; gap: 6px;
  }
  .hud-br {
    bottom: 62px; right: 8px; gap: 6px; align-items: center;
  }
  .zoom-pill { padding: 3px 6px; gap: 4px; font-size: 0.66rem; }
  .lod-tag { display: none; }
  .zoom-btns button { width: 28px; height: 28px; font-size: 0.85rem; }
  .compass-dial { width: 38px; height: 38px; }
  .compass-needle { height: 20px; margin-top: -10px; }
  .hud-bl { display: none; }
  .wm-hint { display: none; }
  .walk-notice { bottom: 62px; width: calc(100% - 16px); max-height: 38dvh; overflow-y: auto; }
  .pin-label { font-size: 0.68rem; padding: 2px 6px 2px 5px; }
}

/* 手機橫屏（844×390 等寬矮屏）：地圖撐滿全高，城邦詳情展開時靠左側窄欄、不蓋中間視野 */
@media (max-height: 500px) and (pointer: coarse) {
  .wm3d-root { height: calc(100dvh - 118px); min-height: 230px; }
  .hud-tl {
    top: 44px; bottom: 8px; left: 8px; right: auto; width: 232px; max-width: 44vw;
  }
  .hud-tl.collapsed {
    top: auto; bottom: 8px; width: 236px;
  }
  .hud-tl .crest-card { max-height: 100%; padding: 8px 10px; }
  .hud-br { bottom: 8px; right: 8px; }
}
</style>

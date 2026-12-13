<script setup lang="ts">
import { ref, shallowRef, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { useGame } from '@/stores/game'
import { resolveCharSpriteId } from '../ui/charSprites'
import { extractPartyVisualMembers } from '../worldmap/partyCartoonModels'
import { street } from './villageScene.js'
import { sceneSpots } from '@/engine/landmarks'
import { landmarkDef } from '@/engine/data'
import { walkable, cellName } from '@/engine/grid'
import { isMobile, isTouchDevice } from '../mobile/mobile'

const props = withDefaults(
  defineProps<{
    blocked: boolean
    mobileMode?: boolean
    expanded?: boolean
  }>(),
  {
    mobileMode: false,
    expanded: false,
  },
)

const game = useGame()
const root = ref<HTMLElement>()
const near = shallowRef<any>()
const emit = defineEmits(['atlas', 'flat', 'place', 'bag', 'rest', 'toggle-expand', 'talk'])

const touchUi = computed(() => props.mobileMode || isMobile.value || isTouchDevice.value)
const night = ref(localStorage.getItem('villageLight') === 'night')
watch(night, (n) => localStorage.setItem('villageLight', n ? 'night' : 'dusk'))

const area = game.area
const key = area.key
const backstage = key==='sm/sm_idol_backstage'
const river = key.startsWith('rivervale/')
const enabled = () =>
  !props.blocked && !game.guildDialog && game.canFreeMove() && !game.dialogueNpcId && game.area.key === key && !!root.value?.offsetWidth

const people = computed(() =>
  game.hereBase.map((p) => {
    const { rec, x, y, kind, staff } = p
    return {
      ...p,
      role: staff ? 'staff' : kind === 'adventurer' ? 'adventurer' : rec.tags?.includes('merchant') ? 'merchant' : 'commoner',
      classId: rec.character?.class,
      x: x - 16,
      z: y - 10,
      id: rec.id,
      name: rec.name,
      sprite: resolveCharSpriteId({ ...rec, role: 'npc', classId: rec.character?.class, kind, staff }),
    }
  }),
)

function step(x: number, y: number) {
  const a = game.area
  if (!enabled() || !walkable(a.cells[y * a.width + x])) return false
  game.syncFreeCell(x, y)
  return game.state?.position?.x === x && game.state.position.y === y
}

function act(s: any) {
  if (!enabled() || !s) return
  if (s.kind === 'board') {
    game.guildDialog = 'board'
    return
  }
  if (s.id) {
    game.pinNpcPosition(s.id, key, s.x + 16.5, s.z + 10.5, true)
    if (props.mobileMode) {
      emit('talk', s.id)
    } else {
      game.openNpcDialogue(s.id)
    }
    return
  }
  const x = s.x + 16
  const y = s.z + 10
  const p = game.state!.position!
  if ((p.x !== x || p.y !== y) && !step(x, y)) return
  if (backstage && s.kind==='exit') game.leaveSpecial()
  else if (s.kind === 'link') game.crossLink({ x, y })
  else if (s.kind === 'gate' && !river) emit('atlas')
  else emit('place')
}

let view: ReturnType<typeof street> | undefined
let timer = 0
const overviewOn = ref(false)

function reset() {
  if (game.area.key !== key || game.state?.combat || game.dialogueNpcId || props.blocked) return
  const p = game.resetVillagePosition()
  if (p) {
    view?.reset(p.x, p.y)
    overviewOn.value = false
  }
}

function toggleOverview() {
  if (!view) return
  overviewOn.value = !!view.toggleOverview()
}

// =========================================================================
// 移動端雙操控引擎：陀螺儀傾斜操控（DeviceOrientationEvent）+ 虛擬搖桿
// =========================================================================
const gyroActive = ref(false)
const gyroNotice = ref('')
const gyroDot = ref({ x: 0, y: 0 })
let gyroNoticeTimer: ReturnType<typeof setTimeout> | undefined
let gyroProbeTimer: ReturnType<typeof setTimeout> | undefined
let gyroHasSample = false
let gyroBaseBeta: number | null = null
let gyroBaseGamma: number | null = null
let gyroSmoothX = 0
let gyroSmoothZ = 0

// 虛擬搖桿狀態（手指按住時優先於陀螺儀）
const joyPadRef = ref<HTMLElement | null>(null)
const joyActive = ref(false)
const joyKnob = ref({ x: 0, y: 0 })
let joyPointerId: number | null = null
let joyCenter = { x: 0, y: 0 }
const JOY_MAX_R = 32
let joyVec = { x: 0, z: 0 }

function flashGyroNotice(msg: string, ms = 2600) {
  gyroNotice.value = msg
  clearTimeout(gyroNoticeTimer)
  gyroNoticeTimer = setTimeout(() => {
    gyroNotice.value = ''
  }, ms)
}

function syncMoveVector() {
  if (!view) return
  if (!enabled()) {
    view.setMoveVector(0, 0)
    return
  }
  if (joyActive.value) {
    view.setMoveVector(joyVec.x, joyVec.z)
  } else if (gyroActive.value) {
    view.setMoveVector(gyroSmoothX, gyroSmoothZ)
  } else {
    view.setMoveVector(0, 0)
  }
}

function screenAngleDeg(): number {
  const so = typeof screen !== 'undefined' ? screen.orientation?.angle : undefined
  if (typeof so === 'number') return ((so % 360) + 360) % 360
  const wo = typeof window !== 'undefined' ? (window as Window & { orientation?: number }).orientation : undefined
  if (typeof wo === 'number') return ((wo % 360) + 360) % 360
  return 0
}

function recalibrateGyro() {
  gyroBaseBeta = null
  gyroBaseGamma = null
  gyroSmoothX = 0
  gyroSmoothZ = 0
  gyroDot.value = { x: 0, y: 0 }
  syncMoveVector()
  if (gyroActive.value) flashGyroNotice('已以目前持握姿勢歸零校準', 1600)
}

function onDeviceOrientation(e: DeviceOrientationEvent) {
  if (!gyroActive.value) return
  if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return
  if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return
  gyroHasSample = true
  if (gyroProbeTimer) {
    clearTimeout(gyroProbeTimer)
    gyroProbeTimer = undefined
  }
  if (gyroBaseBeta === null || gyroBaseGamma === null) {
    gyroBaseBeta = e.beta
    gyroBaseGamma = e.gamma
    return
  }
  const dBeta = e.beta - gyroBaseBeta
  const dGamma = e.gamma - gyroBaseGamma
  const ang = screenAngleDeg()
  let rawX = 0
  let rawZ = 0
  // 依螢幕旋轉方向把設備傾角對應到螢幕左右（X）與前後（Z：前傾往前走即 -Z）
  if (ang === 90) {
    rawX = dBeta
    rawZ = -dGamma
  } else if (ang === 270) {
    rawX = -dBeta
    rawZ = dGamma
  } else if (ang === 180) {
    rawX = -dGamma
    rawZ = -dBeta
  } else {
    rawX = dGamma
    rawZ = dBeta
  }

  const DEAD = 6
  const MAX_TILT = 24
  const mapAxis = (deg: number) => {
    const abs = Math.abs(deg)
    if (abs <= DEAD) return 0
    const norm = Math.min(1, (abs - DEAD) / (MAX_TILT - DEAD))
    return Math.sign(deg) * norm
  }
  const tx = mapAxis(rawX)
  const tz = mapAxis(rawZ)
  // 低通濾波讓傾斜行走更滑順、不抖動
  gyroSmoothX += (tx - gyroSmoothX) * 0.28
  gyroSmoothZ += (tz - gyroSmoothZ) * 0.28
  if (Math.abs(gyroSmoothX) < 0.03) gyroSmoothX = 0
  if (Math.abs(gyroSmoothZ) < 0.03) gyroSmoothZ = 0
  gyroDot.value = { x: gyroSmoothX, y: gyroSmoothZ }
  syncMoveVector()
}

function disableGyro(silent = false) {
  if (typeof window !== 'undefined') {
    window.removeEventListener('deviceorientation', onDeviceOrientation)
  }
  clearTimeout(gyroProbeTimer)
  gyroProbeTimer = undefined
  gyroActive.value = false
  gyroHasSample = false
  gyroBaseBeta = null
  gyroBaseGamma = null
  gyroSmoothX = 0
  gyroSmoothZ = 0
  gyroDot.value = { x: 0, y: 0 }
  syncMoveVector()
  if (!silent) flashGyroNotice('已關閉陀螺儀操控', 1400)
}

async function toggleGyro() {
  if (gyroActive.value) {
    disableGyro()
    return
  }
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    flashGyroNotice('目前瀏覽器不支援陀螺儀，可用搖桿或點擊地面移動', 2600)
    return
  }
  try {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
    if (typeof DOE.requestPermission === 'function') {
      const perm = await DOE.requestPermission()
      if (perm !== 'granted') {
        flashGyroNotice('未取得動作與方向權限，已保留搖桿與點地移動', 2600)
        return
      }
    }
  } catch {
    flashGyroNotice('無法申請陀螺儀權限（需 HTTPS），可用搖桿或點地移動', 2800)
    return
  }

  gyroBaseBeta = null
  gyroBaseGamma = null
  gyroSmoothX = 0
  gyroSmoothZ = 0
  gyroHasSample = false
  gyroActive.value = true
  window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true })
  flashGyroNotice('陀螺儀已開啟：輕微傾斜手機移動，點「歸零」重校姿勢', 2400)

  clearTimeout(gyroProbeTimer)
  gyroProbeTimer = setTimeout(() => {
    if (gyroActive.value && !gyroHasSample) {
      disableGyro(true)
      flashGyroNotice('未偵測到陀螺儀感測器，已切換回搖桿與點地移動', 2800)
    }
  }, 1800)
}

function onOrientationChange() {
  if (gyroActive.value) {
    gyroBaseBeta = null
    gyroBaseGamma = null
  }
}

// 虛擬搖桿事件
function updateJoyFromPoint(clientX: number, clientY: number) {
  const dx = clientX - joyCenter.x
  const dy = clientY - joyCenter.y
  const dist = Math.hypot(dx, dy)
  const clamped = Math.min(JOY_MAX_R, dist)
  const ux = dist > 0.5 ? dx / dist : 0
  const uy = dist > 0.5 ? dy / dist : 0
  joyKnob.value = { x: ux * clamped, y: uy * clamped }
  const ratio = clamped / JOY_MAX_R
  if (ratio < 0.14) {
    joyVec = { x: 0, z: 0 }
  } else {
    const mag = (ratio - 0.14) / (1 - 0.14)
    joyVec = { x: ux * mag, z: uy * mag }
  }
  syncMoveVector()
}

function onJoyDown(e: PointerEvent) {
  if (!enabled() || !joyPadRef.value) return
  e.stopPropagation()
  e.preventDefault()
  const r = joyPadRef.value.getBoundingClientRect()
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  joyPointerId = e.pointerId
  joyActive.value = true
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  updateJoyFromPoint(e.clientX, e.clientY)
}

function onJoyMove(e: PointerEvent) {
  if (!joyActive.value || e.pointerId !== joyPointerId) return
  e.stopPropagation()
  e.preventDefault()
  updateJoyFromPoint(e.clientX, e.clientY)
}

function onJoyUp(e: PointerEvent) {
  if (e.pointerId !== joyPointerId) return
  e.stopPropagation()
  joyActive.value = false
  joyPointerId = null
  joyKnob.value = { x: 0, y: 0 }
  joyVec = { x: 0, z: 0 }
  syncMoveVector()
}

watch(
  () => [props.blocked, game.guildDialog, game.dialogueNpcId] as const,
  () => {
    if (!enabled()) {
      joyActive.value = false
      joyPointerId = null
      joyKnob.value = { x: 0, y: 0 }
      joyVec = { x: 0, z: 0 }
      view?.setMoveVector(0, 0)
    }
  },
)

onMounted(() => {
  const a = game.area
  const spots=backstage&&game.state?sceneSpots(game.state):new Map<string,string>()
  const spot=(i:number)=>spots.get([i%a.width,Math.floor(i/a.width)].join(','))
  const sites = a.cells.flatMap((c, i) =>
    (backstage && (c.kind==='exit'||spot(i))) ||
    c.kind === 'link' ||
    (river && !a.indoor && (landmarkDef(c.kind) || ['stall', 'bank', 'butcher', 'chest', 'cart', 'well'].includes(c.kind))) ||
    (a.indoor &&
      !['floor', 'wall', 'carpet', 'counter', 'plant', 'bed', 'shelf', 'crate', 'table', 'nightstand', 'barrel', 'fireplace', 'board', 'fence'].includes(
        c.kind,
      ) &&
      walkable(c)) ||
    ['board', 'gate', 'bakery', 'manor', 'apothecary', 'stable', 'fountain'].includes(c.kind)
      ? [
          {
            x: (i % a.width) - 16,
            z: Math.floor(i / a.width) - 10,
            kind: c.kind,
            name:
              backstage ? (c.kind==='exit'?'返回河岸舞台':spot(i)) : c.kind === 'board'
                ? '委托公告栏'
                : c.kind === 'link' && river && !c.doorKind
                  ? c.link?.area === 'rivervale/upper'
                    ? '前往议事区'
                    : '返回河岸区'
                  : c.kind === 'link' && a.indoor
                    ? '返回三桥街'
                    : c.kind === 'gate'
                      ? river
                        ? '城门 · 旅行与近郊'
                        : '世界地图'
                      : c.name || cellName(c.kind),
          },
        ]
      : [],
  )
  try {
    view = street(root.value!, {
      night: () => night.value,
      area,
      sites,
      start: game.state!.position!,
      leader: extractPartyVisualMembers(game.state!.party)[0]?.spriteId || 'hero',
      step,
      act,
      enabled,
      focus: (s: any) => (near.value = s),
    })
    view.populate(people.value)
    timer = window.setInterval(() => {
      if (enabled() && !document.hidden) game.tickRealtimeClock(1)
    }, 500)
  } catch (e) {
    console.error(e)
    emit('flat')
  }
  window.addEventListener('orientationchange', onOrientationChange)
})

watch(people, (p) => view?.populate(p))

onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(gyroNoticeTimer)
  clearTimeout(gyroProbeTimer)
  disableGyro(true)
  window.removeEventListener('orientationchange', onOrientationChange)
  view?.dispose()
})

defineExpose({ reset, toggleOverview })
</script>

<template>
  <div class="street" :class="{ 'is-mobile': mobileMode, 'is-touch': touchUi }">
    <div ref="root" class="view"></div>

    <!-- 手機專屬頂部半透明黑金微膠囊列（光照／全景／陀螺儀／2D平面／復位／全屏展開） -->
    <div v-if="mobileMode" class="m-street-bar" @pointerdown.stop>
      <button type="button" class="m-chip" :title="night ? '切換黃昏光照' : '切換黑夜光照'" @click="night = !night">
        {{ night ? '☾ 夜' : '☀ 昏' }}
      </button>
      <button type="button" class="m-chip" :class="{ active: overviewOn }" @click="toggleOverview">
        🗺 {{ overviewOn ? '跟隨' : '全景' }}
      </button>
      <button type="button" class="m-chip" :class="{ active: gyroActive }" @click="toggleGyro">
        🧭 {{ gyroActive ? '陀螺儀開' : '陀螺儀' }}
      </button>
      <button v-if="gyroActive" type="button" class="m-chip recenter" @click="recalibrateGyro">歸零</button>
      <button type="button" class="m-chip" @click="emit('flat')">⊞ 平面</button>
      <button type="button" class="m-chip" @click="reset">↺ 復位</button>
      <button type="button" class="m-chip" @click="emit('toggle-expand')">{{ expanded ? '⤡ 收起' : '⤢ 全屏' }}</button>
    </div>

    <!-- 桌面版：保留原有光照按鈕；觸控平板額外附帶陀螺儀開關 -->
    <template v-else>
      <button class="sunset" title="仅切换场景光照" @click="night = !night">{{ night ? '☾ 黑夜' : '☀ 黄昏' }}　⇄</button>
      <button v-if="touchUi" type="button" class="gyro-float" :class="{ active: gyroActive }" @click="toggleGyro">
        🧭 {{ gyroActive ? '陀螺儀開' : '陀螺儀' }}
      </button>
    </template>

    <!-- 陀螺儀微型水平儀與狀態提示 -->
    <div v-if="gyroActive" class="gyro-gauge" :class="{ mobile: mobileMode }" aria-hidden="true">
      <span class="gauge-cross" />
      <span
        class="gauge-dot"
        :style="{ transform: `translate(${(gyroDot.x * 14).toFixed(1)}px, ${(gyroDot.y * 14).toFixed(1)}px)` }"
      />
    </div>
    <div v-if="gyroNotice" class="gyro-toast" :class="{ mobile: mobileMode }" role="status">{{ gyroNotice }}</div>

    <!-- 移動端／觸控設備：左下角半透明虛擬搖桿（與點地尋路、陀螺儀三合一無縫並存） -->
    <div
      v-if="touchUi"
      ref="joyPadRef"
      class="joy-pad"
      :class="{ active: joyActive, mobile: mobileMode }"
      aria-label="虛擬搖桿移動"
      @pointerdown="onJoyDown"
      @pointermove="onJoyMove"
      @pointerup="onJoyUp"
      @pointercancel="onJoyUp"
    >
      <span class="joy-arrows" aria-hidden="true">
        <i class="a-up">▲</i>
        <i class="a-dn">▼</i>
        <i class="a-lt">◀</i>
        <i class="a-rt">▶</i>
      </span>
      <span
        class="joy-knob"
        :style="{ transform: `translate(${joyKnob.x.toFixed(1)}px, ${joyKnob.y.toFixed(1)}px)` }"
      />
    </div>

    <!-- 底部交互按鈕／操作提示 -->
    <button v-if="near" type="button" class="hint interactive" :class="{ mobile: mobileMode }" @click="act(near)">
      <kbd v-if="!mobileMode">E</kbd>
      <span v-else class="touch-ico" aria-hidden="true">{{ near.id ? '💬' : '✨' }}</span>
      <span>{{ near.name }}</span>
    </button>
    <div v-else-if="!mobileMode" class="hint passive" aria-hidden="true">
      <kbd>WASD</kbd><span class="or">/</span><kbd>左键</kbd><span>移动</span>
      <i class="sep">·</i>
      <kbd>M</kbd><span>全景</span>
      <i class="sep">·</i>
      <kbd>滚轮</kbd><span>缩放</span>
    </div>
    <div v-else class="hint passive mobile" aria-hidden="true">
      <span>{{ gyroActive ? '傾斜手機移動 · 點地尋路 · 雙指縮放' : '搖桿／點地移動 · 可開陀螺儀 · 雙指縮放' }}</span>
    </div>
  </div>
</template>

<style scoped>
.street {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: #48331c;
  user-select: none;
  -webkit-user-select: none;
}
.sunset {
  position: absolute;
  right: 16px;
  top: calc(80px * var(--hud-scale, 1) + 10px);
  color: #ffdf9a;
  background: #1c1624eb;
  border: 1px solid #bb9458;
  border-radius: 16px;
  padding: 5px 15px;
  font: 15px KaiTi, serif;
  z-index: 7;
  cursor: pointer;
}
.gyro-float {
  position: absolute;
  right: 16px;
  top: calc(80px * var(--hud-scale, 1) + 52px);
  z-index: 7;
  padding: 5px 12px;
  border-radius: 16px;
  background: rgba(24, 18, 13, 0.86);
  border: 1px solid rgba(206, 166, 94, 0.62);
  color: #f3dba4;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}
.gyro-float.active {
  background: linear-gradient(180deg, rgba(164, 112, 34, 0.92), rgba(108, 68, 16, 0.94));
  border-color: #ffe28c;
  color: #fff8de;
  box-shadow: 0 0 12px rgba(246, 200, 96, 0.45);
}

/* 手機 3D 街道頂欄微膠囊 */
.m-street-bar {
  position: absolute;
  top: 6px;
  left: 6px;
  right: 6px;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 5px;
  pointer-events: none;
}
.m-chip {
  pointer-events: auto;
  min-height: 28px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(18, 13, 10, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(214, 174, 102, 0.48);
  color: #f7e6bf;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.42);
}
.m-chip.active {
  background: linear-gradient(180deg, rgba(176, 120, 38, 0.92), rgba(114, 72, 18, 0.94));
  border-color: #ffe28c;
  color: #fff8e2;
  box-shadow: 0 0 10px rgba(244, 198, 92, 0.45);
}
.m-chip.recenter {
  background: rgba(42, 68, 56, 0.84);
  border-color: rgba(128, 218, 172, 0.65);
  color: #d8ffea;
}

/* 陀螺儀微型水平儀 */
.gyro-gauge {
  position: absolute;
  right: 16px;
  top: calc(80px * var(--hud-scale, 1) + 92px);
  z-index: 7;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(18, 14, 10, 0.72);
  border: 1.5px solid rgba(235, 192, 104, 0.72);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.5), inset 0 0 8px rgba(240, 196, 98, 0.16);
  display: grid;
  place-items: center;
  pointer-events: none;
}
.gyro-gauge.mobile {
  top: auto;
  right: 12px;
  bottom: 48px;
  width: 42px;
  height: 42px;
}
.gauge-cross {
  position: absolute;
  width: 14px;
  height: 14px;
  border: 1px dashed rgba(242, 206, 130, 0.45);
  border-radius: 50%;
}
.gauge-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #fff5cc, #efb242);
  box-shadow: 0 0 8px rgba(255, 212, 102, 0.9);
  transition: transform 0.06s linear;
}
.gyro-toast {
  position: absolute;
  left: 50%;
  top: 52px;
  transform: translateX(-50%);
  z-index: 10;
  max-width: min(92%, 340px);
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(20, 14, 10, 0.88);
  border: 1px solid rgba(235, 190, 96, 0.72);
  color: #ffefc8;
  font-size: 12px;
  font-weight: 600;
  text-align: center;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
  pointer-events: none;
}
.gyro-toast.mobile {
  top: 44px;
  font-size: 11.5px;
}

/* 左下角半透明虛擬搖桿 */
.joy-pad {
  position: absolute;
  left: 14px;
  bottom: 18px;
  z-index: 8;
  width: 92px;
  height: 92px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(24, 18, 12, 0.34) 0%, rgba(16, 12, 8, 0.58) 100%);
  border: 1.5px solid rgba(226, 186, 108, 0.45);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42), inset 0 0 12px rgba(245, 206, 124, 0.12);
  display: grid;
  place-items: center;
  touch-action: none;
  opacity: 0.82;
  transition: opacity 0.16s, border-color 0.16s;
}
.joy-pad:not(.mobile) {
  bottom: calc(96px * var(--hud-scale, 1));
}
.joy-pad.active {
  opacity: 1;
  border-color: rgba(250, 212, 124, 0.88);
}
.joy-arrows {
  position: absolute;
  inset: 0;
  pointer-events: none;
  color: rgba(242, 208, 138, 0.38);
  font-style: normal;
  font-size: 9px;
}
.joy-arrows i {
  position: absolute;
  font-style: normal;
}
.joy-arrows .a-up { top: 6px; left: 50%; transform: translateX(-50%); }
.joy-arrows .a-dn { bottom: 6px; left: 50%; transform: translateX(-50%); }
.joy-arrows .a-lt { left: 7px; top: 50%; transform: translateY(-50%); }
.joy-arrows .a-rt { right: 7px; top: 50%; transform: translateY(-50%); }
.joy-knob {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, rgba(255, 232, 174, 0.92), rgba(186, 134, 52, 0.88));
  border: 1.5px solid rgba(255, 240, 198, 0.82);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.55);
  pointer-events: none;
}

.view::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  box-shadow: inset 0 0 12vw #180d2966;
}
.view {
  position: absolute;
  inset: 0;
  overflow: hidden;
  touch-action: none;
}
.hint {
  position: absolute;
  left: 50%;
  bottom: calc(88px * var(--hud-scale, 1));
  transform: translateX(-50%) scale(var(--hud-scale, 1));
  transform-origin: bottom center;
  z-index: 7;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  border-radius: 999px;
  font-family: inherit;
}
.hint.mobile {
  bottom: 10px;
  transform: translateX(-50%);
}
.hint.passive {
  padding: 4px 13px;
  background: rgba(18, 13, 10, 0.36);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  border: 1px solid rgba(214, 174, 102, 0.22);
  color: rgba(244, 232, 206, 0.82);
  font-size: 12px;
  letter-spacing: 0.03em;
  pointer-events: none;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.72);
}
.hint.passive.mobile {
  padding: 3px 10px;
  font-size: 11px;
  max-width: calc(100% - 126px);
  left: auto;
  right: 10px;
  transform: none;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hint.passive kbd {
  display: inline-block;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 234, 186, 0.14);
  border: 1px solid rgba(235, 198, 126, 0.34);
  color: #f7dfa6;
  font: 700 11px/1.3 system-ui, sans-serif;
}
.hint.passive .sep {
  font-style: normal;
  opacity: 0.48;
  margin: 0 1px;
}
.hint.interactive {
  padding: 6px 15px 6px 10px;
  background: linear-gradient(180deg, rgba(44, 30, 18, 0.9), rgba(24, 16, 10, 0.92));
  backdrop-filter: blur(8px);
  border: 1.5px solid #ddb05c;
  color: #fff0cb;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.52), 0 0 14px rgba(232, 184, 88, 0.28);
  transition: transform 0.14s, filter 0.14s, border-color 0.14s;
}
.hint.interactive.mobile {
  min-height: 38px;
  padding: 6px 16px;
  font-size: 13.5px;
  left: auto;
  right: 12px;
  bottom: 14px;
  transform: none;
}
.hint.interactive:hover {
  border-color: #ffe08c;
  filter: brightness(1.1);
}
.hint.interactive kbd {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 20px;
  padding: 0 5px;
  border-radius: 5px;
  background: linear-gradient(180deg, #f3d282, #c79234);
  color: #261608;
  font: 800 12px/1 system-ui, sans-serif;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}
.touch-ico {
  font-size: 14px;
  line-height: 1;
}
</style>

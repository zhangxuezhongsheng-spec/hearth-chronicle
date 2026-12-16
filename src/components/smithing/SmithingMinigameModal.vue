<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { craftPlan, type AuxItem, type CraftOptions } from '@/engine/craft'
import { gearName, gearRules } from '@/engine/gear'
import { lifeSkillProgress } from '@/engine/lifeSkills'
import { formatMoney } from '@/engine/money'
import { pcOf } from '@/engine/party'
import {
  checkSmithingVenue,
  computeSmithingBaseModifier,
  createSmithingSim,
  evaluateHeatUniformity,
  flipWorkpiece,
  listMetalCraftBases,
  listMetalMaterials,
  overallForgeProgress,
  pumpBellows,
  rollSmithingOutcomeDice,
  shapeForBase,
  sideForgeProgress,
  SMITHING_BEAT_SEC,
  SMITHING_SEGMENTS,
  strikeAnvil,
  summarizeSmithingPerformance,
  TEMP_AMBIENT,
  TEMP_IDEAL_MAX,
  TEMP_IDEAL_MIN,
  TEMP_MAX,
  TEMP_OVERHEAT,
  tempBandOf,
  tickAnvilCooling,
  tickHeatingStep,
  type HammerHitOutcome,
  type SmithingDiceRollOutcome,
  type SmithingFinalResult,
  type SmithingPerformanceSummary,
  type SmithingSimState,
  type SmithingWorkpieceTarget,
} from '@/engine/smithingMinigame'
import { useGame } from '@/stores/game'
import {
  createSmithingForge3D,
  playBeatTickSfx,
  type SmithingForge3DController,
} from './smithingForge3D'

export interface SmithingLaunchPreset {
  mode?: 'real' | 'practice'
  crafterId?: string
  base?: string
  material?: string
  aux?: AuxItem[]
  opts?: CraftOptions
  wish?: string
  /** 從打造面板帶齊參數進來時，是否直接開爐進入燒鐵階段 */
  autoStart?: boolean
}

const props = defineProps<{
  open: boolean
  preset?: SmithingLaunchPreset | null
}>()
const emit = defineEmits<{ close: [] }>()

const game = useGame()
const state = computed(() => game.state)
const pc = computed(() => (state.value ? pcOf(state.value) : undefined))

type ModalPhase = 'opening' | 'setup' | 'heating' | 'hammering' | 'quenching' | 'dice_ready' | 'dice_rolling' | 'result' | 'closing'

const phase = ref<ModalPhase>('opening')
const webglFallback = ref(false)
const beatSoundOn = ref(true)

// 目標裝備配置
const mode = ref<'real' | 'practice'>('practice')
const crafterId = ref('pc')
const baseId = ref('longsword')
const materialId = ref('iron')
const auxList = ref<AuxItem[]>([])
const craftOpts = ref<CraftOptions>({})
const wishText = ref('')

// 實時打鐵模擬狀態
const sim = ref<SmithingSimState>(createSmithingSim('longsword'))
const targetSeg = ref(2)
const beatPhase = ref(0) // [0, 1)
const lastHit = ref<HammerHitOutcome | null>(null)
const hitBannerKey = ref(0)
const statusWarn = ref('')

// 結算狀態
const perfSummary = ref<SmithingPerformanceSummary | null>(null)
const preRolledDice = ref<SmithingDiceRollOutcome | null>(null)
const finalResult = ref<SmithingFinalResult | null>(null)

// 3D 舞台句柄與計時器
const stageHost = ref<HTMLElement | null>(null)
let forge3D: SmithingForge3DController | null = null
let resizeObs: ResizeObserver | null = null
let simRafId = 0
let lastSimTs = 0
let beatClock = 0
let lastBeatIdx = -1
const heldKeys = new Set<string>()

const SEG_LABELS = ['胚根 #1', '中後 #2', '中段 #3', '前段 #4', '胚尖 #5']
const metalBases = computed(() => listMetalCraftBases())
const metalMaterials = computed(() => listMetalMaterials())
const venue = computed(() => (state.value ? checkSmithingVenue(state.value) : { ok: true, venue: 'portable' as const, label: '鍛造爐', feeCc: 0, heatBonus: 1 }))
const crafter = computed(() => {
  if (!state.value) return undefined
  return state.value.party.find((m) => m.id === crafterId.value) ?? pc.value
})
const forgeProg = computed(() => (crafter.value ? lifeSkillProgress(crafter.value, 'forging') : { level: 0, xp: 0, focus: 0, perks: {} }))

const currentPlan = computed(() => {
  void game.stepTick
  if (!state.value || !crafter.value) return undefined
  if (!gearRules.bases[baseId.value] || !gearRules.materials[materialId.value]) return undefined
  try {
    return craftPlan(state.value, baseId.value, materialId.value, auxList.value, crafter.value, craftOpts.value)
  } catch {
    return undefined
  }
})

const realCraftReady = computed(() => !!currentPlan.value && !currentPlan.value.blocked)
const targetName = computed(() => {
  if (!gearRules.bases[baseId.value] || !gearRules.materials[materialId.value]) return '鐵器坯料'
  return gearName({ base: baseId.value, material: materialId.value })
})

const heatInfo = computed(() => evaluateHeatUniformity(sim.value.temps))
const totalForgePct = computed(() => overallForgeProgress(sim.value))
const frontPct = computed(() => sideForgeProgress(sim.value, 'front'))
const backPct = computed(() => sideForgeProgress(sim.value, 'back'))

const liveDicePreview = computed(() => {
  if (!crafter.value) return { baseModifier: 0, dc: 13 }
  return computeSmithingBaseModifier(crafter.value, mode.value === 'real' ? currentPlan.value : undefined)
})

const degreeMeta: Record<string, { label: string; cls: string }> = {
  critical: { label: '大成功・傳世精工！', cls: 'deg-crit' },
  success: { label: '成功・良兵利器', cls: 'deg-ok' },
  partial: { label: '勉強成形・略有微瑕', cls: 'deg-part' },
  fail: { label: '鍛造失敗・未能成器', cls: 'deg-fail' },
  fumble: { label: '大失敗・坯料崩裂！', cls: 'deg-fumble' },
}

const bandLabel: Record<string, string> = {
  cold: '冷鐵',
  warm: '暗紅',
  ideal: '熾紅金黃',
  hot: '高溫注意',
  overheat: '過燒！',
}

function tempBarColor(temp: number): string {
  const b = tempBandOf(temp)
  if (b === 'cold') return '#5c6678'
  if (b === 'warm') return '#c83a1c'
  if (b === 'ideal') return '#ffb938'
  if (b === 'hot') return '#ffe378'
  return '#ffffff'
}

function tempBarPct(temp: number): number {
  return Math.max(4, Math.min(100, Math.round(((temp - TEMP_AMBIENT) / (TEMP_MAX - TEMP_AMBIENT)) * 100)))
}

/** 計算當前節拍精準度 0..1（越接近 0 或 1 越精準） */
function currentBeatAccuracy(): number {
  const dist = Math.min(beatPhase.value, 1 - beatPhase.value) // [0, 0.5]
  // 黃金區 ±0.16 週期內給 0.84~1.0，次佳區給 0.45~0.84，之外平滑衰減
  if (dist <= 0.16) return 1 - (dist / 0.16) * 0.15
  if (dist <= 0.3) return 0.85 - ((dist - 0.16) / 0.14) * 0.38
  return Math.max(0.08, 0.47 - ((dist - 0.3) / 0.2) * 0.39)
}

function applyPreset() {
  const p = props.preset
  crafterId.value = p?.crafterId ?? 'pc'
  const validBase = p?.base && gearRules.bases[p.base]?.kind === 'metal' ? p.base : (metalBases.value[0]?.id ?? 'longsword')
  const validMat = p?.material && gearRules.materials[p.material]?.kind === 'metal' ? p.material : (metalMaterials.value[0]?.id ?? 'iron')
  baseId.value = validBase
  materialId.value = validMat
  auxList.value = p?.aux ? p.aux.map((a) => ({ ...a })) : []
  craftOpts.value = p?.opts ? { ...p.opts } : {}
  wishText.value = p?.wish ?? ''

  // 若帶了 real 模式且滿足前置，就預選真實鍛造；否則預設演練讓玩家也能直接玩
  if (p?.mode === 'real') {
    mode.value = realCraftReady.value ? 'real' : 'practice'
  } else if (p?.mode === 'practice') {
    mode.value = 'practice'
  } else {
    mode.value = realCraftReady.value ? 'real' : 'practice'
  }
}

function resetForgeRun() {
  sim.value = createSmithingSim(baseId.value)
  targetSeg.value = 2
  beatPhase.value = 0
  beatClock = 0
  lastBeatIdx = -1
  lastHit.value = null
  perfSummary.value = null
  preRolledDice.value = null
  finalResult.value = null
  statusWarn.value = ''
  forge3D?.clearDice()
  forge3D?.setWorkpieceShape(shapeForBase(baseId.value))
}

function startHeatingPhase() {
  if (mode.value === 'real' && !realCraftReady.value) {
    statusWarn.value = currentPlan.value?.blocked ?? '目前條件尚不足以進行真實鍛造，可切換「火候演練」先體驗打鐵手感！'
    return
  }
  resetForgeRun()
  phase.value = 'heating'
  forge3D?.setCameraMode('heating')
}

function doPumpBellows() {
  if (phase.value !== 'heating') return
  pumpBellows(sim.value, 0.56)
  forge3D?.triggerBellowsPulse()
}

function shiftForgeOffset(delta: number) {
  if (phase.value !== 'heating') return
  sim.value.forgeOffset = Math.max(-2, Math.min(2, Number((sim.value.forgeOffset + delta).toFixed(2))))
}

function moveToAnvil() {
  if (phase.value !== 'heating') return
  if (heatInfo.value.avgTemp < 460) {
    statusWarn.value = '鐵胚現在還是冷鐵呢！建議先拉風箱並移動鐵胚把各段燒紅（理想 750~960°C）再上鐵砧！'
    return
  }
  statusWarn.value = ''
  // 鎖存上砧當刻的最高均勻熾紅度
  if (heatInfo.value.score > sim.value.bestHeatScore) {
    sim.value.bestHeatScore = heatInfo.value.score
  }
  phase.value = 'hammering'
  beatClock = 0
  lastBeatIdx = -1
  forge3D?.setCameraMode('hammering')
}

function returnToFurnace() {
  if (phase.value !== 'hammering') return
  sim.value.reheatCount++
  phase.value = 'heating'
  statusWarn.value = '已夾回熔爐複熱！補拉兩下風箱燒均勻就能再回鐵砧繼續打。'
  forge3D?.setCameraMode('heating')
}

function doFlipSide() {
  if (phase.value !== 'hammering') return
  const next = flipWorkpiece(sim.value)
  forge3D?.playFlipWorkpiece(next)
  statusWarn.value = `已翻至【${next === 'front' ? '正面' : '反面'}】！繼續沿鐵胚均勻鍛打吧。`
}

function doStrikeAt(segIndex?: number) {
  if (phase.value !== 'hammering') return
  const seg = segIndex !== undefined && segIndex >= 0 ? segIndex : targetSeg.value
  targetSeg.value = Math.max(0, Math.min(SMITHING_SEGMENTS - 1, seg))
  const acc = currentBeatAccuracy()
  const out = strikeAnvil(sim.value, targetSeg.value, acc)
  lastHit.value = out
  hitBannerKey.value++
  statusWarn.value = ''
  forge3D?.playHammerStrike(out.segment, out.quality, out.sparkCount)
}

async function enterQuenchAndDice() {
  if (phase.value !== 'hammering') return
  if (sim.value.totalHits < 3) {
    statusWarn.value = '至少在鐵砧上敲個幾錘塑形，再浸水淬火吧！'
    return
  }
  statusWarn.value = ''
  perfSummary.value = summarizeSmithingPerformance(sim.value)
  phase.value = 'quenching'
  forge3D?.setCameraMode('quench')
  if (forge3D) {
    await forge3D.playQuench()
  } else {
    await new Promise((r) => setTimeout(r, 750))
  }
  if (phase.value !== 'quenching') return
  phase.value = 'dice_ready'
  forge3D?.setCameraMode('dice')
}

async function doRollOutcomeDice() {
  if (phase.value !== 'dice_ready' || !state.value || !perfSummary.value) return
  phase.value = 'dice_rolling'
  const perf = perfSummary.value
  const { baseModifier, dc } = liveDicePreview.value
  const diceOutcome = rollSmithingOutcomeDice(state.value, perf.profile, baseModifier, dc)
  preRolledDice.value = diceOutcome

  // 找出 3D 雙骰中生效的是第幾顆
  let chosenIdx = 0
  if (diceOutcome.naturals.length === 2) {
    chosenIdx = diceOutcome.naturals[0] === diceOutcome.chosenNatural ? 0 : 1
  }

  if (forge3D) {
    await forge3D.rollOutcomeDice(diceOutcome.naturals, perf.profile.diceSkin, chosenIdx)
  } else {
    await new Promise((r) => setTimeout(r, 700))
  }
  if (phase.value !== 'dice_rolling' || !state.value) return

  const target: SmithingWorkpieceTarget = {
    mode: mode.value,
    crafterId: crafterId.value,
    base: baseId.value,
    material: materialId.value,
    aux: auxList.value,
    opts: craftOpts.value,
    wish: wishText.value,
  }

  try {
    const res = game.settleSmithingMinigame(target, sim.value, diceOutcome)
    finalResult.value = res
    phase.value = 'result'
  } catch (err) {
    statusWarn.value = err instanceof Error ? err.message : String(err)
    phase.value = 'dice_ready'
  }
}

function restartAnother() {
  resetForgeRun()
  phase.value = 'setup'
  forge3D?.setCameraMode('heating')
}

async function handleClose() {
  if (phase.value === 'closing') return
  phase.value = 'closing'
  stopSimLoop()
  if (forge3D) {
    await forge3D.closeShutters()
  }
  dispose3D()
  emit('close')
}

// ---------- 模擬主循環（30Hz 獨立物理時鐘：熱力學 ＋ 節拍器 ＋ 3D 同步，不因畫面幀率波動而變慢） ----------

function startSimLoop() {
  stopSimLoop()
  lastSimTs = performance.now()
  simRafId = window.setInterval(() => {
    const now = performance.now()
    const rawDt = Math.min(0.24, Math.max(0.005, (now - lastSimTs) / 1000))
    lastSimTs = now
    const subSteps = Math.max(1, Math.ceil(rawDt / 0.05))
    const dt = rawDt / subSteps

    if (phase.value === 'heating') {
      for (let s = 0; s < subSteps; s++) {
        // 鍵盤長按絲滑滑動鐵胚
        if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) {
          sim.value.forgeOffset = Math.max(-2, sim.value.forgeOffset - dt * 2.55)
        }
        if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) {
          sim.value.forgeOffset = Math.min(2, sim.value.forgeOffset + dt * 2.55)
        }
        tickHeatingStep(sim.value, dt, venue.value.heatBonus)
      }
    } else if (phase.value === 'hammering') {
      for (let s = 0; s < subSteps; s++) tickAnvilCooling(sim.value, dt)
      beatClock += rawDt
      const totalBeats = beatClock / SMITHING_BEAT_SEC
      beatPhase.value = totalBeats % 1
      const beatIdx = Math.floor(totalBeats)
      if (beatIdx !== lastBeatIdx) {
        lastBeatIdx = beatIdx
        if (beatSoundOn.value) playBeatTickSfx(beatIdx % 4 === 0)
      }
    }

    forge3D?.syncWorkpieceState({
      temps: sim.value.temps,
      frontForge: sim.value.frontForge,
      backForge: sim.value.backForge,
      activeSide: sim.value.activeSide,
      forgeOffset: sim.value.forgeOffset,
      bellowsPower: sim.value.bellowsPower,
      targetSeg: targetSeg.value,
      beatPhase: beatPhase.value,
      inFurnace: phase.value === 'opening' || phase.value === 'setup' || phase.value === 'heating',
    })
  }, 33)
}

function stopSimLoop() {
  if (simRafId) {
    window.clearInterval(simRafId)
    simRafId = 0
  }
}

// ---------- 鍵盤操作支援 ----------

function onKeyDown(ev: KeyboardEvent) {
  if (!props.open) return
  const tag = (ev.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

  if (ev.code === 'Escape') {
    ev.preventDefault()
    void handleClose()
    return
  }

  heldKeys.add(ev.code)

  if (phase.value === 'heating') {
    if (ev.code === 'Space' || ev.code === 'KeyW') {
      ev.preventDefault()
      if (!ev.repeat) doPumpBellows()
    } else if (ev.code === 'Enter') {
      ev.preventDefault()
      moveToAnvil()
    }
  } else if (phase.value === 'hammering') {
    if (ev.code === 'Space') {
      ev.preventDefault()
      if (!ev.repeat) doStrikeAt()
    } else if (ev.code === 'KeyA' || ev.code === 'ArrowLeft') {
      ev.preventDefault()
      targetSeg.value = Math.max(0, targetSeg.value - 1)
    } else if (ev.code === 'KeyD' || ev.code === 'ArrowRight') {
      ev.preventDefault()
      targetSeg.value = Math.min(SMITHING_SEGMENTS - 1, targetSeg.value + 1)
    } else if (ev.code === 'KeyF') {
      ev.preventDefault()
      doFlipSide()
    } else if (ev.code === 'KeyR') {
      ev.preventDefault()
      returnToFurnace()
    }
  } else if (phase.value === 'dice_ready') {
    if (ev.code === 'Space' || ev.code === 'Enter') {
      ev.preventDefault()
      void doRollOutcomeDice()
    }
  }
}

function onKeyUp(ev: KeyboardEvent) {
  heldKeys.delete(ev.code)
}

// ---------- 3D 生命週期 ----------

function dispose3D() {
  resizeObs?.disconnect()
  resizeObs = null
  forge3D?.dispose()
  forge3D = null
}

async function mount3DStage() {
  await nextTick()
  webglFallback.value = false
  if (stageHost.value) {
    try {
      forge3D = createSmithingForge3D(stageHost.value, {
        onSegmentHover: (seg) => {
          if (phase.value === 'hammering') targetSeg.value = seg
        },
        onSegmentStrike: (seg) => {
          if (phase.value === 'hammering') doStrikeAt(seg >= 0 ? seg : undefined)
        },
        onForgeDragOffset: (offset) => {
          if (phase.value === 'heating') sim.value.forgeOffset = offset
        },
        onBellowsClick: () => {
          if (phase.value === 'heating') doPumpBellows()
        },
      })
      forge3D.setWorkpieceShape(shapeForBase(baseId.value))
      resizeObs = new ResizeObserver(() => forge3D?.resize())
      resizeObs.observe(stageHost.value)
    } catch {
      webglFallback.value = true
      forge3D = null
    }
  } else {
    webglFallback.value = true
  }
  startSimLoop()
  if (forge3D) {
    await forge3D.openShutters()
  }
  if (phase.value === 'opening') {
    if (props.preset?.autoStart && (mode.value === 'practice' || realCraftReady.value)) {
      startHeatingPhase()
    } else {
      phase.value = 'setup'
    }
  }
}

watch(baseId, (nextBase) => {
  if (phase.value === 'setup') {
    sim.value.shape = shapeForBase(nextBase)
    forge3D?.setWorkpieceShape(shapeForBase(nextBase))
  }
})

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      applyPreset()
      resetForgeRun()
      phase.value = 'opening'
      window.addEventListener('keydown', onKeyDown)
      window.addEventListener('keyup', onKeyUp)
      void mount3DStage()
    } else {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      heldKeys.clear()
      stopSimLoop()
      dispose3D()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  stopSimLoop()
  dispose3D()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open && state" class="sm-backdrop" @click.self="handleClose">
      <div class="sm-shell" role="dialog" aria-label="爐火打鐵工坊">
        <!-- 頂欄：工坊資訊 + 三階段進度條 -->
        <header class="sm-header">
          <div class="sm-title-wrap">
            <div class="sm-emblem">🔨</div>
            <div>
              <h2>爐火打鐵工坊・{{ targetName }}</h2>
              <div class="sm-meta-row">
                <span class="sm-pill venue">🔥 {{ venue.label }}</span>
                <span class="sm-pill mode" :class="{ real: mode === 'real' }">
                  {{ mode === 'real' ? '⚒️ 真實鍛造' : '🎯 火候演練（不耗材）' }}
                </span>
                <span class="sm-pill">鍛造熟練 Lv.{{ forgeProg.level }}</span>
              </div>
            </div>
          </div>

          <div class="sm-steps">
            <span
              class="sm-step"
              :class="{
                active: phase === 'setup' || phase === 'heating',
                done: phase === 'hammering' || phase === 'quenching' || phase === 'dice_ready' || phase === 'dice_rolling' || phase === 'result',
              }"
            >
              ① 熔爐燒鐵
            </span>
            <span
              class="sm-step"
              :class="{
                active: phase === 'hammering',
                done: phase === 'quenching' || phase === 'dice_ready' || phase === 'dice_rolling' || phase === 'result',
              }"
            >
              ② 鐵砧打鐵
            </span>
            <span
              class="sm-step"
              :class="{
                active: phase === 'quenching' || phase === 'dice_ready' || phase === 'dice_rolling',
                done: phase === 'result',
              }"
            >
              ③ 淬火擲骰
            </span>
          </div>

          <div class="sm-head-actions">
            <button
              type="button"
              class="sm-icon-btn"
              :title="beatSoundOn ? '關閉節拍提示音' : '開啟節拍提示音'"
              @click="beatSoundOn = !beatSoundOn"
            >
              {{ beatSoundOn ? '🔊' : '🔇' }}
            </button>
            <button type="button" class="sm-close" title="離開打鐵工坊" @click="handleClose">✕</button>
          </div>
        </header>

        <!-- 主體雙欄：左 3D 舞台 ＋ 右操作面板 -->
        <div class="sm-main">
          <!-- 左側：3D 熔爐＆鐵砧舞台 + 5 段實時溫控塑形條 -->
          <section class="sm-stage-col">
            <div class="sm-canvas-wrap">
              <div ref="stageHost" class="sm-canvas-host" />

              <!-- WebGL 不可用時的精緻 2D 互動兜底畫布 -->
              <div v-if="webglFallback" class="sm-fallback">
                <div class="fb-badge">
                  {{ phase === 'heating' ? '🔥 熔爐燒鐵區' : phase === 'hammering' ? '🔨 雙角大鐵砧' : '🎲 淬火與命運骰盤' }}
                </div>
                <div class="fb-bar-visual">
                  <button
                    v-for="idx in SMITHING_SEGMENTS"
                    :key="idx"
                    type="button"
                    class="fb-seg"
                    :class="{ active: phase === 'hammering' && targetSeg === idx - 1 }"
                    :style="{
                      background: tempBarColor(sim.temps[idx - 1]!),
                      boxShadow: sim.temps[idx - 1]! >= TEMP_IDEAL_MIN ? `0 0 18px ${tempBarColor(sim.temps[idx - 1]!)}` : 'none',
                    }"
                    @click="phase === 'hammering' ? doStrikeAt(idx - 1) : undefined"
                  >
                    <span>#{{ idx }}</span>
                    <small>{{ Math.round(sim.temps[idx - 1]!) }}°</small>
                  </button>
                </div>
              </div>

              <!-- 打鐵階段頂部「鎏金節拍同步條」 -->
              <div v-if="phase === 'hammering'" class="sm-rhythm-hud">
                <div class="rh-track">
                  <span class="rh-pip left" :style="{ left: `${(0.5 - Math.min(beatPhase, 1 - beatPhase)) * 100}%` }" />
                  <span class="rh-pip right" :style="{ right: `${(0.5 - Math.min(beatPhase, 1 - beatPhase)) * 100}%` }" />
                  <span
                    class="rh-diamond"
                    :class="{ sweet: Math.min(beatPhase, 1 - beatPhase) <= 0.16 }"
                  />
                </div>
                <div class="rh-caption">
                  <span>光點匯聚於金菱形瞬間落錘 → 爆發最大火花！</span>
                  <b v-if="sim.combo >= 2" class="rh-combo">⚡ {{ sim.combo }} 連擊</b>
                </div>
              </div>

              <!-- 打鐵即時反饋浮條 -->
              <div
                v-if="phase === 'hammering' && lastHit"
                :key="hitBannerKey"
                class="sm-hit-toast"
                :class="`q-${lastHit.quality}`"
              >
                <span class="ht-msg">{{ lastHit.feedback }}</span>
                <span class="ht-spark">火花強度 {{ lastHit.sparkIntensity }}%</span>
              </div>

              <!-- 燒鐵／淬火／擲骰階段底部氛圍提示 -->
              <div v-else-if="phase === 'heating'" class="sm-stage-tip">
                <b>🔥 燒鐵要領：</b>按 <b>A / D</b>（或拖動鐵胚）讓 5 段輪流對準爐心，按 <b>空白鍵／風箱</b> 鼓風，將整根燒至<b>均勻熾紅金黃（{{ TEMP_IDEAL_MIN }}–{{ TEMP_IDEAL_MAX }}°C）</b>，避免白熾過燒！
              </div>
              <div v-else-if="phase === 'quenching'" class="sm-stage-tip">
                <b>💧 浸水淬火中……</b>熾紅鐵胚沒入冷水桶，白霧蒸騰收緊鋼骨！
              </div>
              <div v-else-if="phase === 'dice_rolling'" class="sm-stage-tip">
                <b>🎲 命運檢定骰翻滾中……</b>看著這場打鐵表現能帶出怎樣的傳奇之作！
              </div>
            </div>

            <!-- 底部 5 段實時溫度與正反鍛打儀表帶 -->
            <div class="sm-seg-strip">
              <button
                v-for="i in SMITHING_SEGMENTS"
                :key="i"
                type="button"
                class="seg-card"
                :class="{
                  selected: phase === 'hammering' && targetSeg === i - 1,
                  hotcore: phase === 'heating' && Math.abs((i - 1) - (2 - sim.forgeOffset)) < 0.75,
                  over: tempBandOf(sim.temps[i - 1]!) === 'overheat',
                  ideal: tempBandOf(sim.temps[i - 1]!) === 'ideal',
                }"
                @click="phase === 'hammering' ? (targetSeg = i - 1) : (sim.forgeOffset = 2 - (i - 1))"
              >
                <div class="sc-top">
                  <b>{{ SEG_LABELS[i - 1] }}</b>
                  <span class="sc-band">{{ bandLabel[tempBandOf(sim.temps[i - 1]!)] }}</span>
                </div>
                <div class="sc-temp-track">
                  <div
                    class="sc-temp-fill"
                    :style="{ width: `${tempBarPct(sim.temps[i - 1]!)}%`, background: tempBarColor(sim.temps[i - 1]!) }"
                  />
                  <!-- 理想熾紅帶標記 -->
                  <span class="sc-ideal-zone" />
                </div>
                <div class="sc-forge-dual">
                  <span :class="{ cur: sim.activeSide === 'front' }">正 {{ sim.frontForge[i - 1] }}%</span>
                  <span :class="{ cur: sim.activeSide === 'back' }">反 {{ sim.backForge[i - 1] }}%</span>
                </div>
              </button>
            </div>
          </section>

          <!-- 右側：階段操作控制台 -->
          <aside class="sm-ctrl-col">
            <!-- 階段 0：挑選坯料與模式 -->
            <template v-if="phase === 'opening' || phase === 'setup'">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>🔥 準備開爐打鐵</h3>
                  <span class="cc-tip">先均勻燒紅鐵胚 → 鐵砧踩拍翻面打鐵（火花越大越佳）→ 最後投 d20 觸發對應表現特效！</span>
                </div>

                <div class="mode-toggle">
                  <button
                    type="button"
                    class="mt-btn"
                    :class="{ on: mode === 'real' }"
                    @click="mode = 'real'"
                  >
                    <b>⚒️ 真實鍛造</b>
                    <small>消耗材料・成器入包</small>
                  </button>
                  <button
                    type="button"
                    class="mt-btn"
                    :class="{ on: mode === 'practice' }"
                    @click="mode = 'practice'"
                  >
                    <b>🎯 火候演練</b>
                    <small>零耗材試打・賺熟練度</small>
                  </button>
                </div>

                <div class="pick-row">
                  <label>
                    <span>鍛造裝備（金屬底材）</span>
                    <select v-model="baseId" class="sm-select">
                      <option v-for="b in metalBases" :key="b.id" :value="b.id">{{ b.name }}</option>
                    </select>
                  </label>
                  <label>
                    <span>金屬材料</span>
                    <select v-model="materialId" class="sm-select">
                      <option v-for="m in metalMaterials" :key="m.id" :value="m.id">
                        {{ m.name }}（第 {{ m.tier }} 階）
                      </option>
                    </select>
                  </label>
                </div>

                <label v-if="mode === 'real'" class="wish-field">
                  <span>鍛造刻銘／自訂名稱（選填）</span>
                  <input
                    v-model="wishText"
                    type="text"
                    class="sm-input"
                    maxlength="24"
                    placeholder="例如：破曉、龍脊重劍…"
                  />
                </label>

                <div v-if="mode === 'real' && currentPlan" class="plan-box" :class="{ blocked: !realCraftReady }">
                  <div class="pb-row">
                    <span>目標成品：<b>{{ targetName }}</b></span>
                    <span>基準 DC <b>{{ currentPlan.dc }}</b></span>
                  </div>
                  <div class="pb-row small">
                    <span>需材料：{{ currentPlan.units }} 份（持有 {{ currentPlan.have }} 份）</span>
                    <span v-if="currentPlan.fee + currentPlan.buyCost > 0">花費：{{ formatMoney(currentPlan.fee + currentPlan.buyCost) }}</span>
                  </div>
                  <p v-if="currentPlan.blocked" class="pb-err">⚠️ {{ currentPlan.blocked }}</p>
                  <p v-else class="pb-ok">✓ 條件齊備！舊鍛造介面照常可用，走親手打鐵表現好能直接拿雙骰優勢與精工錘紋！</p>
                </div>

                <div v-else class="plan-box ok-practice">
                  <div class="pb-row">
                    <span>演練坯料：<b>{{ targetName }}</b></span>
                    <span>模擬 DC <b>{{ liveDicePreview.dc }}</b></span>
                  </div>
                  <p class="pb-ok">✨ 演練模式不扣材料與白鸛，完整體驗燒鐵 → 鐵砧火花打鐵 → d20 骰子特效，並賺取少量鍛造熟練度！</p>
                </div>

                <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                <button
                  type="button"
                  class="sm-btn gold big"
                  :disabled="phase === 'opening' || (mode === 'real' && !realCraftReady)"
                  @click="startHeatingPhase"
                >
                  🔥 點燃鍛造爐・開始燒鐵！
                </button>
              </div>
            </template>

            <!-- 階段 1：熔爐燒鐵 -->
            <template v-else-if="phase === 'heating'">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>① 熔爐燒鐵・均勻燒至熾紅金黃</h3>
                  <span class="cc-tip">爐火最猛處在正中，左右移動鐵胚讓 5 段都均勻燒亮！</span>
                </div>

                <div class="heat-gauge">
                  <div class="hg-top">
                    <span>均勻熾紅度</span>
                    <b :class="{ ready: heatInfo.score >= 76 }">{{ heatInfo.score }}%</b>
                  </div>
                  <div class="hg-bar">
                    <div class="hg-fill" :style="{ width: `${heatInfo.score}%` }" />
                  </div>
                  <div class="hg-meta">
                    <span>均溫 {{ heatInfo.avgTemp }}°C</span>
                    <span>溫差 {{ heatInfo.spread }}°C</span>
                    <span>理想段 {{ heatInfo.idealCount }} / {{ SMITHING_SEGMENTS }}</span>
                  </div>
                  <div v-if="heatInfo.overheatedCount > 0" class="hg-alert">
                    ⚠️ 有 {{ heatInfo.overheatedCount }} 個區段過燒（>{{ TEMP_OVERHEAT }}°C）！快挪開避火！
                  </div>
                </div>

                <!-- 爐內鐵胚位移控制 -->
                <div class="offset-ctrl">
                  <div class="oc-label">
                    <span>鐵胚在爐膛中的位置（A / D 或拖動 3D 鐵胚）</span>
                    <small>正對爐心：{{ SEG_LABELS[Math.max(0, Math.min(4, Math.round(2 - sim.forgeOffset)))] }}</small>
                  </div>
                  <div class="oc-row">
                    <button type="button" class="sm-btn sub tiny" @click="shiftForgeOffset(-0.65)">⬅ 往左抽 [A]</button>
                    <input
                      v-model.number="sim.forgeOffset"
                      type="range"
                      min="-2"
                      max="2"
                      step="0.05"
                      class="oc-slider"
                    />
                    <button type="button" class="sm-btn sub tiny" @click="shiftForgeOffset(0.65)">往右推 [D] ➡</button>
                  </div>
                </div>

                <!-- 拉風箱主按鈕 -->
                <button type="button" class="sm-btn fire big" @click="doPumpBellows">
                  💨 拉風箱鼓風升溫（空白鍵 / 連點）
                </button>
                <div class="bellows-meter">
                  <span>風箱鼓風力</span>
                  <div class="bm-track"><div class="bm-fill" :style="{ width: `${Math.round(sim.bellowsPower * 100)}%` }" /></div>
                </div>

                <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                <button
                  type="button"
                  class="sm-btn gold"
                  :class="{ pulse: heatInfo.score >= 75 }"
                  @click="moveToAnvil"
                >
                  🔨 {{ heatInfo.score >= 75 ? '火候已勻！夾上鐵砧開始打鐵！' : '夾上鐵砧（建議均勻度達 75%+）' }}
                </button>
              </div>
            </template>

            <!-- 階段 2：鐵砧打鐵 -->
            <template v-else-if="phase === 'hammering'">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>② 鐵砧打鐵・踩拍揮錘、沿胚挪動與翻面</h3>
                  <span class="cc-tip">金圈收縮重合時落錘火花最大！別原地死敲同一點，正反兩面都要打勻！</span>
                </div>

                <!-- 進度與餘溫總覽 -->
                <div class="anvil-stats">
                  <div class="as-box">
                    <span>總鍛打塑形</span>
                    <b>{{ totalForgePct }}%</b>
                    <small>正 {{ frontPct }}% · 反 {{ backPct }}%</small>
                  </div>
                  <div class="as-box">
                    <span>當前朝上面</span>
                    <b>{{ sim.activeSide === 'front' ? '正面 A' : '反面 B' }}</b>
                    <small>落點：{{ SEG_LABELS[targetSeg] }}</small>
                  </div>
                  <div class="as-box">
                    <span>完美重錘</span>
                    <b>{{ sim.perfectHits }} / {{ sim.totalHits }}</b>
                    <small>最高連擊 ×{{ sim.maxCombo }}</small>
                  </div>
                </div>

                <!-- 總塑形進度條 -->
                <div class="forge-progress">
                  <div class="fp-fill" :style="{ width: `${totalForgePct}%` }" />
                </div>

                <!-- 超大揮錘主按鈕 -->
                <button type="button" class="sm-btn gold big strike-btn" @click="doStrikeAt()">
                  🔨 踩拍揮錘敲擊【{{ SEG_LABELS[targetSeg] }}】（空白鍵 / 點鐵胚）
                </button>

                <!-- 落點移動、翻面、回爐快捷按鈕 -->
                <div class="anvil-actions-grid">
                  <button type="button" class="sm-btn sub tiny" :disabled="targetSeg <= 0" @click="targetSeg = Math.max(0, targetSeg - 1)">
                    ⬅ 左移落點 [A]
                  </button>
                  <button type="button" class="sm-btn sub tiny" :disabled="targetSeg >= SMITHING_SEGMENTS - 1" @click="targetSeg = Math.min(SMITHING_SEGMENTS - 1, targetSeg + 1)">
                    右移落點 [D] ➡
                  </button>
                  <button type="button" class="sm-btn amber tiny" @click="doFlipSide">
                    🔄 翻面 [F]（切至{{ sim.activeSide === 'front' ? '反面' : '正面' }}）
                  </button>
                  <button type="button" class="sm-btn fire-out tiny" @click="returnToFurnace">
                    🔥 回爐複熱 [R]（已回 {{ sim.reheatCount }} 次）
                  </button>
                </div>

                <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                <button
                  type="button"
                  class="sm-btn quench"
                  :class="{ ready: totalForgePct >= 100 }"
                  :disabled="sim.totalHits < 3"
                  @click="enterQuenchAndDice"
                >
                  💧 {{ totalForgePct >= 100 ? '雙面鍛打完成！立即浸水淬火 → 投命運骰！' : `提前浸水淬火（目前塑形 ${totalForgePct}%）` }}
                </button>
              </div>
            </template>

            <!-- 階段 2.5：淬火動畫 -->
            <template v-else-if="phase === 'quenching'">
              <div class="ctrl-card center-card">
                <div class="big-ico">💧</div>
                <h3>熾熱鐵胚浸入冷水淬火……</h3>
                <p class="muted">滋啦——！滾燙白霧四起，正在鎖定刀鋒與甲骨的最終韌性！</p>
              </div>
            </template>

            <!-- 階段 3A：打鐵評級＆專屬骰子效果預覽 → 等待玩家投 d20 -->
            <template v-else-if="(phase === 'dice_ready' || phase === 'dice_rolling') && perfSummary">
              <div class="ctrl-card">
                <div class="grade-hero" :class="`g-${perfSummary.grade}`">
                  <div class="gh-badge">{{ perfSummary.grade }}</div>
                  <div>
                    <h3>{{ perfSummary.profile.title }}</h3>
                    <p>{{ perfSummary.profile.tagline }}</p>
                  </div>
                  <div class="gh-score">{{ perfSummary.totalScore }}<span>分</span></div>
                </div>

                <div class="score-breakdown">
                  <div class="sb-row">
                    <span>🔥 燒鐵均勻度（35%）</span>
                    <b>{{ perfSummary.heatScore }} 分</b>
                  </div>
                  <div class="sb-row">
                    <span>⚡ 節奏與火花表現（40%）</span>
                    <b>{{ perfSummary.rhythmSparkScore }} 分（均火花 {{ perfSummary.stats.avgSpark }}%）</b>
                  </div>
                  <div class="sb-row">
                    <span>🔨 雙面均佈與塑形（25%）</span>
                    <b>{{ perfSummary.uniformityScore }} 分（完成 {{ perfSummary.stats.overallProgress }}%）</b>
                  </div>
                </div>

                <div class="dice-effect-box" :class="`g-${perfSummary.grade}`">
                  <div class="deb-title">🎲 本次打鐵表現賦予最終 d20 的效果：</div>
                  <ul>
                    <li v-for="line in perfSummary.profile.effectLines" :key="line">{{ line }}</li>
                  </ul>
                  <div class="deb-formula">
                    最終檢定：{{ perfSummary.profile.rollMode === 'advantage' ? '2d20（取高）' : perfSummary.profile.rollMode === 'disadvantage' ? '2d20（取低）' : '1d20' }}
                    + 工藝基礎 {{ liveDicePreview.baseModifier >= 0 ? `+${liveDicePreview.baseModifier}` : liveDicePreview.baseModifier }}
                    + 打鐵表現 {{ perfSummary.profile.rollBonus >= 0 ? `+${perfSummary.profile.rollBonus}` : perfSummary.profile.rollBonus }}
                    ／ 目標 DC {{ liveDicePreview.dc }}
                  </div>
                </div>

                <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                <button
                  type="button"
                  class="sm-btn gold big"
                  :disabled="phase === 'dice_rolling'"
                  @click="doRollOutcomeDice"
                >
                  🎲 {{ phase === 'dice_rolling' ? '命運 d20 翻滾落地中……' : '擲出命運 d20・見證成器時刻！' }}
                </button>
              </div>
            </template>

            <!-- 階段 3B：最終結果羊皮紙結算卡 -->
            <template v-else-if="phase === 'result' && finalResult">
              <div class="ctrl-card result-card">
                <div class="res-top">
                  <span class="res-deg" :class="degreeMeta[finalResult.dice.degree]?.cls">
                    {{ degreeMeta[finalResult.dice.degree]?.label }}
                  </span>
                  <span class="res-grade">打鐵評級 {{ finalResult.performance.grade }}（{{ finalResult.performance.totalScore }} 分）</span>
                </div>

                <!-- 骰點明牌區 -->
                <div class="res-dice-row">
                  <div class="rd-vals">
                    <span
                      v-for="(v, idx) in finalResult.dice.naturals"
                      :key="idx"
                      class="rd-die"
                      :class="{
                        chosen: v === finalResult.dice.chosenNatural && (idx === 0 || finalResult.dice.naturals[0] !== finalResult.dice.chosenNatural),
                        dropped: finalResult.dice.naturals.length === 2 && !(v === finalResult.dice.chosenNatural && (idx === 0 || finalResult.dice.naturals[0] !== finalResult.dice.chosenNatural)),
                      }"
                    >
                      d20: {{ v }}
                    </span>
                  </div>
                  <div class="rd-calc">
                    <span>生效 {{ finalResult.dice.chosenNatural }} {{ finalResult.dice.totalModifier >= 0 ? `+ ${finalResult.dice.totalModifier}` : `- ${Math.abs(finalResult.dice.totalModifier)}` }} = <b>{{ finalResult.dice.total }}</b></span>
                    <small>DC {{ finalResult.dice.dc }}{{ finalResult.dice.expandedCritTriggered ? ' · 觸發放寬大成功！' : '' }}</small>
                  </div>
                </div>

                <p class="res-summary">{{ finalResult.summaryText }}</p>

                <div v-if="finalResult.itemsGained.length" class="res-items">
                  <div class="ri-title">🎁 已收入行囊：</div>
                  <div class="ri-chips">
                    <span v-for="it in finalResult.itemsGained" :key="it.name" class="ri-chip">
                      ⚔️ {{ it.name }} ×{{ it.qty }}
                    </span>
                  </div>
                </div>
                <div v-else-if="finalResult.mode === 'practice' && finalResult.simulatedRarityName" class="res-items">
                  <div class="ri-title">🎯 演練模擬品質預估：</div>
                  <div class="ri-chips">
                    <span class="ri-chip">{{ finalResult.simulatedRarityName }}・{{ finalResult.targetName }}</span>
                  </div>
                </div>

                <div class="res-btn-row">
                  <button type="button" class="sm-btn gold" @click="restartAnother">🔨 再打一件</button>
                  <button type="button" class="sm-btn sub" @click="handleClose">收工離開</button>
                </div>
              </div>
            </template>

            <!-- 評級對應骰子效果速查卡（準備／燒鐵／打鐵期間常駐提示，目標一目瞭然） -->
            <div v-if="phase === 'setup' || phase === 'heating' || phase === 'hammering'" class="tier-guide-card">
              <div class="tg-hd">🎲 打鐵評級 → 最終命運骰子特效</div>
              <div class="tg-list">
                <div class="tg-row s"><b>S 爐火純青</b><span>雙骰優勢＋匠心 +5・18+ 大成功・品質升階＆精工錘紋</span></div>
                <div class="tg-row a"><b>A 火花四濺</b><span>雙骰優勢＋匠心 +3・19+ 大成功・附魔強化＆經驗 +30%</span></div>
                <div class="tg-row b"><b>B 紮實成形</b><span>標準單骰＋穩健 +1・常規成器</span></div>
                <div class="tg-row c"><b>C 火候略欠</b><span>單骰減值 −2・易出微瑕</span></div>
                <div class="tg-row d"><b>D 過燒冷錘</b><span>雙骰劣勢（取低）＋ −3・高報廢風險</span></div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sm-backdrop {
  position: fixed; inset: 0; z-index: 1260;
  background: rgba(8, 5, 3, 0.84); backdrop-filter: blur(4px);
  display: grid; place-items: center; padding: 14px;
}
.sm-shell {
  width: min(1220px, 98vw); height: min(810px, 95vh);
  border-radius: 14px; overflow: hidden; display: flex; flex-direction: column;
  background: linear-gradient(180deg, #1e130c 0%, #120b07 100%);
  border: 1.5px solid rgba(232, 174, 82, 0.6);
  box-shadow: 0 26px 70px rgba(0, 0, 0, 0.88); color: #f6ead4;
}
.sm-header {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 10px 16px; background: linear-gradient(180deg, #321d10, #1f120a);
  border-bottom: 1px solid rgba(224, 168, 86, 0.4);
}
.sm-title-wrap { display: flex; align-items: center; gap: 10px; }
.sm-emblem {
  width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; font-size: 21px;
  background: linear-gradient(135deg, #d95d1e, #7c2b0a); border: 1px solid #f7c768;
  box-shadow: 0 0 14px rgba(244, 128, 42, 0.35);
}
.sm-title-wrap h2 { margin: 0 0 3px; font-size: 16px; color: #fde6b4; letter-spacing: 0.03em; }
.sm-meta-row { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; }
.sm-pill {
  padding: 2px 8px; border-radius: 999px;
  border: 1px solid rgba(214, 170, 96, 0.38); background: rgba(32, 20, 13, 0.88); color: #e8d3ab;
}
.sm-pill.venue { border-color: rgba(244, 140, 56, 0.65); color: #ffd49c; }
.sm-pill.mode.real { border-color: rgba(244, 198, 102, 0.72); color: #ffe99b; background: rgba(112, 62, 16, 0.55); }

.sm-steps { display: flex; gap: 6px; flex-wrap: wrap; }
.sm-step {
  padding: 4px 11px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
  background: rgba(26, 17, 11, 0.88); border: 1px solid rgba(190, 150, 90, 0.28); color: #9c886a;
}
.sm-step.active { background: linear-gradient(180deg, #c65d1a, #84310a); border-color: #f6c96a; color: #fff7e2; }
.sm-step.done { background: rgba(46, 114, 66, 0.42); border-color: rgba(114, 214, 142, 0.6); color: #bcf5cb; }

.sm-head-actions { display: flex; gap: 6px; align-items: center; }
.sm-icon-btn, .sm-close {
  width: 32px; height: 32px; border-radius: 8px; cursor: pointer;
  background: rgba(44, 26, 16, 0.92); border: 1px solid rgba(214, 170, 96, 0.45); color: #f6e0b4; font-size: 14px;
}

.sm-main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.2fr 0.8fr; }
.sm-stage-col {
  display: flex; flex-direction: column; min-height: 0;
  border-right: 1px solid rgba(214, 170, 96, 0.28); background: #100906;
}
.sm-canvas-wrap { position: relative; flex: 1; min-height: 280px; overflow: hidden; }
.sm-canvas-host { width: 100%; height: 100%; cursor: crosshair; }

.sm-fallback {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
  background: radial-gradient(circle, #381e10, #120a07);
}
.fb-badge { font-size: 16px; font-weight: 800; color: #ffe4a4; }
.fb-bar-visual { display: flex; gap: 8px; }
.fb-seg {
  width: 68px; height: 76px; border-radius: 8px; border: 2px solid #2b1d12; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; justify-content: center; font-weight: 800; color: #1d120a;
}
.fb-seg.active { border-color: #fff2a6; transform: translateY(-4px); }

/* 打鐵節拍同步條 */
.sm-rhythm-hud {
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); width: min(440px, 90%);
  padding: 8px 14px; border-radius: 10px; pointer-events: none;
  background: rgba(18, 11, 7, 0.84); border: 1px solid rgba(240, 190, 92, 0.55);
}
.rh-track {
  position: relative; height: 18px; border-radius: 999px; overflow: hidden;
  background: linear-gradient(90deg, rgba(160, 72, 24, 0.25), rgba(255, 200, 84, 0.35), rgba(160, 72, 24, 0.25));
  border: 1px solid rgba(234, 184, 92, 0.35);
}
.rh-pip {
  position: absolute; top: 2px; width: 12px; height: 12px; border-radius: 50%;
  background: radial-gradient(circle, #fff8d6, #ff962e); box-shadow: 0 0 10px #ffaa33;
  transform: translateX(-50%);
}
.rh-pip.right { transform: translateX(50%); }
.rh-diamond {
  position: absolute; left: 50%; top: 50%; width: 14px; height: 14px;
  transform: translate(-50%, -50%) rotate(45deg);
  border: 2px solid #ffe48f; background: rgba(40, 24, 10, 0.85); transition: transform 0.06s;
}
.rh-diamond.sweet {
  background: #fff4b8; border-color: #ffffff; box-shadow: 0 0 16px #ffe066;
  transform: translate(-50%, -50%) rotate(45deg) scale(1.25);
}
.rh-caption { display: flex; justify-content: space-between; align-items: center; margin-top: 5px; font-size: 11px; color: #e8cfa0; }
.rh-combo { color: #ffe470; text-shadow: 0 0 8px rgba(255, 196, 56, 0.7); }

/* 擊打浮條 */
.sm-hit-toast {
  position: absolute; left: 14px; right: 14px; bottom: 12px; padding: 9px 14px; border-radius: 10px;
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  background: rgba(20, 12, 8, 0.9); border: 1.5px solid rgba(232, 180, 86, 0.65);
  font-size: 13px; font-weight: 700; pointer-events: none; animation: sm-pop 0.2s ease-out;
}
.sm-hit-toast.q-perfect { border-color: #ffe36e; color: #fff6c2; box-shadow: 0 0 22px rgba(255, 186, 46, 0.35); }
.sm-hit-toast.q-good { border-color: #f29a3c; color: #ffdba8; }
.sm-hit-toast.q-weak { border-color: #a87b56; color: #d8c0a2; }
.sm-hit-toast.q-cold { border-color: #6b88ad; color: #bfd6f2; }
.ht-spark { font-size: 11.5px; opacity: 0.9; white-space: nowrap; }
@keyframes sm-pop { from { transform: translateY(6px); opacity: 0.5; } to { transform: translateY(0); opacity: 1; } }

.sm-stage-tip {
  position: absolute; left: 14px; right: 14px; bottom: 12px; padding: 8px 13px; border-radius: 9px;
  background: rgba(18, 11, 7, 0.88); border: 1px solid rgba(232, 178, 88, 0.52);
  font-size: 12px; color: #f6dfb0; line-height: 1.45; pointer-events: none;
}

/* 底部 5 段溫控塑形條 */
.sm-seg-strip {
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px;
  padding: 9px 10px; border-top: 1px solid rgba(214, 170, 96, 0.28); background: rgba(22, 14, 9, 0.96);
}
.seg-card {
  padding: 6px 7px; border-radius: 8px; cursor: pointer; text-align: left;
  background: rgba(34, 22, 14, 0.9); border: 1px solid rgba(190, 148, 86, 0.3); color: #f1dec0;
  display: flex; flex-direction: column; gap: 4px; transition: border-color 0.12s, transform 0.12s;
}
.seg-card.hotcore { border-color: #ff8e38; background: rgba(94, 38, 14, 0.55); }
.seg-card.ideal { border-color: rgba(255, 206, 94, 0.72); }
.seg-card.over { border-color: #ff5c5c; background: rgba(128, 28, 24, 0.52); }
.seg-card.selected { border-color: #fff08a; box-shadow: 0 0 0 2px rgba(255, 226, 112, 0.38); transform: translateY(-2px); }
.sc-top { display: flex; justify-content: space-between; font-size: 11px; }
.sc-band { font-size: 10px; color: #e2c693; }
.sc-temp-track {
  position: relative; height: 7px; border-radius: 999px; overflow: hidden; background: rgba(10, 7, 5, 0.85);
}
.sc-temp-fill { height: 100%; border-radius: 999px; transition: width 0.08s linear; }
.sc-ideal-zone {
  position: absolute; top: 0; bottom: 0; left: 58%; width: 20%;
  border-left: 1px dashed rgba(255, 255, 255, 0.65); border-right: 1px dashed rgba(255, 255, 255, 0.65);
  pointer-events: none;
}
.sc-forge-dual { display: flex; justify-content: space-between; font-size: 10.5px; color: #ad9776; }
.sc-forge-dual .cur { color: #ffe49c; font-weight: 700; }

/* 右側控制欄 */
.sm-ctrl-col { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.ctrl-card {
  display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-radius: 11px;
  background: rgba(28, 18, 12, 0.94); border: 1px solid rgba(214, 170, 96, 0.36);
}
.center-card { align-items: center; text-align: center; padding: 40px 16px; }
.big-ico { font-size: 46px; }
.cc-hd h3 { margin: 0 0 3px; font-size: 14.5px; color: #fce3ae; }
.cc-tip { font-size: 11.5px; color: #bfa882; line-height: 1.45; }

.mode-toggle { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.mt-btn {
  padding: 8px 10px; border-radius: 9px; cursor: pointer; text-align: left;
  background: rgba(20, 13, 9, 0.9); border: 1px solid rgba(190, 150, 90, 0.3); color: #d8c29d;
  display: flex; flex-direction: column; gap: 2px;
}
.mt-btn.on { border-color: #f4c668; background: linear-gradient(180deg, rgba(132, 68, 18, 0.62), rgba(74, 36, 10, 0.62)); color: #fff4d6; }
.mt-btn small { font-size: 11px; opacity: 0.85; }

.pick-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pick-row label, .wish-field { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: #d4bc92; }
.sm-select, .sm-input {
  width: 100%; box-sizing: border-box; padding: 7px 9px; border-radius: 8px;
  background: rgba(16, 10, 7, 0.94); border: 1px solid rgba(206, 162, 92, 0.42); color: #f8ebd2; font-size: 12.5px;
}

.plan-box {
  padding: 9px 11px; border-radius: 9px; font-size: 12px; display: flex; flex-direction: column; gap: 4px;
  background: rgba(20, 14, 10, 0.9); border: 1px solid rgba(126, 206, 138, 0.45);
}
.plan-box.blocked { border-color: rgba(232, 102, 92, 0.6); }
.plan-box.ok-practice { border-color: rgba(232, 184, 92, 0.5); }
.pb-row { display: flex; justify-content: space-between; gap: 8px; }
.pb-row.small { font-size: 11.5px; color: #cbb58e; }
.pb-err { margin: 2px 0 0; color: #ff9a92; font-size: 11.5px; }
.pb-ok { margin: 2px 0 0; color: #b9ecc4; font-size: 11.5px; line-height: 1.4; }

/* 燒鐵儀表 */
.heat-gauge {
  padding: 10px 12px; border-radius: 9px; background: rgba(18, 11, 8, 0.92);
  border: 1px solid rgba(232, 140, 56, 0.42); display: flex; flex-direction: column; gap: 6px;
}
.hg-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 12.5px; }
.hg-top b { font-size: 20px; color: #ffae42; }
.hg-top b.ready { color: #ffe878; text-shadow: 0 0 12px rgba(255, 208, 72, 0.65); }
.hg-bar { height: 10px; border-radius: 999px; background: rgba(45, 25, 16, 0.9); overflow: hidden; }
.hg-fill { height: 100%; background: linear-gradient(90deg, #b82c12, #f57c1f, #ffe26a); transition: width 0.08s; }
.hg-meta { display: flex; justify-content: space-between; font-size: 11px; color: #cfb68d; }
.hg-alert { padding: 5px 8px; border-radius: 6px; background: rgba(154, 28, 24, 0.55); color: #ffd0c9; font-size: 11.5px; font-weight: 700; }

.offset-ctrl { display: flex; flex-direction: column; gap: 6px; }
.oc-label { display: flex; justify-content: space-between; font-size: 11.5px; color: #d4bd95; }
.oc-row { display: flex; align-items: center; gap: 8px; }
.oc-slider { flex: 1; accent-color: #f29d38; }

.bellows-meter { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: #cbb288; }
.bm-track { flex: 1; height: 7px; border-radius: 999px; background: rgba(34, 20, 12, 0.9); overflow: hidden; }
.bm-fill { height: 100%; background: linear-gradient(90deg, #e25a18, #ffd65c); transition: width 0.06s; }

/* 鐵砧統計與操作 */
.anvil-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.as-box {
  padding: 7px 8px; border-radius: 8px; background: rgba(18, 12, 8, 0.9);
  border: 1px solid rgba(206, 160, 92, 0.3); display: flex; flex-direction: column; gap: 2px;
}
.as-box span { font-size: 10.5px; color: #b8a07c; }
.as-box b { font-size: 16px; color: #ffe4a0; }
.as-box small { font-size: 10.5px; color: #ccb48c; }

.forge-progress { height: 9px; border-radius: 999px; background: rgba(16, 11, 8, 0.95); overflow: hidden; border: 1px solid rgba(224, 174, 88, 0.35); }
.fp-fill { height: 100%; background: linear-gradient(90deg, #c97222, #ffd966); transition: width 0.14s; }
.anvil-actions-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }

/* 評級＆骰子效果預覽 */
.grade-hero {
  display: flex; align-items: center; gap: 11px; padding: 10px 12px; border-radius: 10px;
  border: 1.5px solid rgba(232, 184, 92, 0.55); background: rgba(42, 24, 12, 0.72);
}
.grade-hero.g-S { border-color: #ffe270; background: linear-gradient(135deg, rgba(160, 82, 14, 0.62), rgba(64, 28, 8, 0.78)); }
.grade-hero.g-A { border-color: #f2b462; }
.grade-hero.g-D { border-color: #d65a62; background: rgba(78, 22, 26, 0.65); }
.gh-badge {
  width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center;
  font-size: 26px; font-weight: 900; background: rgba(16, 10, 6, 0.85); color: #ffe682; border: 1.5px solid #f2c462;
}
.grade-hero h3 { margin: 0 0 2px; font-size: 15px; color: #fff0c2; }
.grade-hero p { margin: 0; font-size: 11.5px; color: #dec69e; }
.gh-score { margin-left: auto; font-size: 24px; font-weight: 900; color: #ffe582; white-space: nowrap; }
.gh-score span { font-size: 12px; font-weight: 600; margin-left: 2px; }

.score-breakdown {
  display: flex; flex-direction: column; gap: 5px; padding: 8px 10px; border-radius: 8px;
  background: rgba(18, 12, 8, 0.88); font-size: 12px;
}
.sb-row { display: flex; justify-content: space-between; color: #dbc39c; }
.sb-row b { color: #ffe8a8; }

.dice-effect-box {
  padding: 10px 12px; border-radius: 9px; background: rgba(24, 16, 10, 0.92);
  border: 1px solid rgba(232, 180, 88, 0.5); font-size: 12px;
}
.deb-title { font-weight: 800; color: #ffe294; margin-bottom: 6px; }
.dice-effect-box ul { margin: 0 0 8px; padding-left: 16px; display: flex; flex-direction: column; gap: 3px; color: #f4e2c2; }
.deb-formula {
  padding: 6px 8px; border-radius: 6px; background: rgba(14, 9, 6, 0.9);
  font-size: 11.5px; color: #f6cf7a; font-weight: 700;
}

/* 結果卡 */
.res-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.res-deg { padding: 4px 10px; border-radius: 999px; font-weight: 800; font-size: 12.5px; }
.res-deg.deg-crit { background: rgba(182, 106, 18, 0.78); color: #fff6c2; border: 1px solid #ffe066; }
.res-deg.deg-ok { background: rgba(46, 122, 68, 0.7); color: #cbffd6; border: 1px solid #7fe09a; }
.res-deg.deg-part { background: rgba(124, 92, 34, 0.65); color: #ffeab8; border: 1px solid #d9b25f; }
.res-deg.deg-fail, .res-deg.deg-fumble { background: rgba(132, 34, 38, 0.72); color: #ffc8ce; border: 1px solid #e66c78; }
.res-grade { font-size: 12px; color: #e2c590; font-weight: 700; }

.res-dice-row {
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  padding: 9px 11px; border-radius: 9px; background: rgba(16, 10, 7, 0.92); border: 1px solid rgba(224, 174, 88, 0.4);
}
.rd-vals { display: flex; gap: 6px; }
.rd-die {
  padding: 4px 9px; border-radius: 7px; font-weight: 800; font-size: 13px;
  background: rgba(60, 42, 24, 0.85); color: #f4dfb4; border: 1px solid rgba(214, 168, 88, 0.45);
}
.rd-die.chosen { background: linear-gradient(180deg, #cc7c1c, #7e400a); border-color: #ffe270; color: #fff9de; }
.rd-die.dropped { opacity: 0.42; text-decoration: line-through; }
.rd-calc { display: flex; flex-direction: column; align-items: flex-end; font-size: 12.5px; color: #f4dfba; }
.rd-calc b { font-size: 16px; color: #ffe478; }
.rd-calc small { font-size: 11px; color: #c7ae82; }

.res-summary { margin: 0; font-size: 12.5px; line-height: 1.55; color: #f4e6ca; }
.res-items { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-radius: 8px; background: rgba(42, 28, 14, 0.65); }
.ri-title { font-size: 11.5px; color: #e6c68a; font-weight: 700; }
.ri-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ri-chip {
  padding: 4px 9px; border-radius: 999px; font-size: 12px; font-weight: 700;
  background: rgba(128, 72, 18, 0.72); border: 1px solid #f4c668; color: #fff4d2;
}
.res-btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

/* 通用按鈕 */
.sm-warn { margin: 0; padding: 7px 10px; border-radius: 8px; background: rgba(132, 34, 30, 0.5); border: 1px solid rgba(236, 108, 96, 0.55); color: #ffd2cc; font-size: 12px; }
.sm-btn {
  padding: 9px 13px; border-radius: 9px; cursor: pointer; font-weight: 800; font-size: 13px;
  border: 1px solid rgba(224, 174, 88, 0.5); color: #fff4d6; transition: transform 0.08s, filter 0.12s;
}
.sm-btn:active:not(:disabled) { transform: scale(0.98); }
.sm-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.sm-btn.big { padding: 12px 14px; font-size: 14px; }
.sm-btn.tiny { padding: 7px 9px; font-size: 11.5px; font-weight: 700; }
.sm-btn.gold { background: linear-gradient(180deg, #cb7c22, #8a440d); border-color: #f8ce72; }
.sm-btn.gold.pulse { box-shadow: 0 0 18px rgba(255, 198, 72, 0.55); }
.sm-btn.fire { background: linear-gradient(180deg, #d44a16, #872009); border-color: #ff9c54; }
.sm-btn.fire-out { background: rgba(112, 36, 16, 0.78); border-color: rgba(242, 128, 66, 0.62); color: #ffd4b2; }
.sm-btn.amber { background: rgba(118, 72, 18, 0.8); border-color: rgba(244, 194, 96, 0.65); }
.sm-btn.quench { background: linear-gradient(180deg, #286a88, #174056); border-color: #7ccbf0; color: #e8f8ff; }
.sm-btn.quench.ready { box-shadow: 0 0 18px rgba(116, 206, 248, 0.55); }
.sm-btn.sub { background: rgba(44, 30, 18, 0.92); border-color: rgba(206, 162, 92, 0.42); color: #ecd8b2; }

.tier-guide-card {
  padding: 10px 12px; border-radius: 10px; background: rgba(22, 14, 9, 0.88);
  border: 1px solid rgba(206, 162, 92, 0.28); display: flex; flex-direction: column; gap: 6px;
}
.tg-hd { font-size: 12px; font-weight: 800; color: #f4d694; }
.tg-list { display: flex; flex-direction: column; gap: 4px; font-size: 11px; }
.tg-row { display: flex; justify-content: space-between; gap: 8px; padding: 3px 6px; border-radius: 5px; background: rgba(14, 9, 6, 0.72); color: #d6c09a; }
.tg-row b { white-space: nowrap; }
.tg-row span { text-align: right; }
.tg-row.s b { color: #ffe36e; }
.tg-row.a b { color: #f6b766; }
.tg-row.b b { color: #a7e4b6; }
.tg-row.c b { color: #cbb694; }
.tg-row.d b { color: #f0868e; }

@media (max-width: 860px) {
  .sm-main { grid-template-columns: 1fr; }
  .sm-canvas-wrap { min-height: 230px; }
}
</style>

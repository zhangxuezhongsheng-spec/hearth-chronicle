<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { craftPlan, type AuxItem, type CraftOptions } from '@/engine/craft'
import { damageTypeName } from '@/engine/data'
import { gearName, gearRules, rarityName } from '@/engine/gear'
import { lifeSkillProgress } from '@/engine/lifeSkills'
import { formatMoney } from '@/engine/money'
import { pcOf } from '@/engine/party'
import {
  allHeatedSegmentsFull,
  checkSmithingVenue,
  computeEnchantCheck,
  computeFinalGearRarity,
  computeSmithingSkillProfile,
  createEnchantState,
  createSmithingSim,
  evaluateHeatingCaps,
  HIGH_RISK_ENCHANT_TIER,
  listEnchantAuxCandidates,
  listMetalCraftBases,
  listMetalMaterials,
  lockHeatingAndStartAnvil,
  MAX_CONSECUTIVE_ENCHANT_FAILS,
  MAX_ENCHANT_LEVEL,
  overallCapAverage,
  overallForgeProgress,
  PERFECT_CHARGE_THRESHOLD,
  pumpBellows,
  rollEnchantAttempt,
  shapeForBase,
  SMITHING_SEGMENTS,
  strikeAnvil,
  summarizeSmithingPerformance,
  tickHeatingStep,
  WEAK_CHARGE_THRESHOLD,
  type EnchantRollOutcome,
  type EnchantState,
  type HammerHitOutcome,
  type SmithingFinalResult,
  type SmithingPerformanceSummary,
  type SmithingSimState,
  type SmithingWorkpieceTarget,
} from '@/engine/smithingMinigame'
import { useGame } from '@/stores/game'
import {
  createSmithingForge3D,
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
let isUnmounted = false
onBeforeUnmount(() => {
  isUnmounted = true
})

const game = useGame()
const state = computed(() => game.state)
const pc = computed(() => (state.value ? pcOf(state.value) : undefined))

type ModalPhase =
  | 'opening'
  | 'setup'
  | 'heating'
  | 'hammering'
  | 'quenching'
  | 'enchanting'
  | 'enchant_rolling'
  | 'result'
  | 'closing'

const phase = ref<ModalPhase>('opening')
const webglFallback = ref(false)

// 目標裝備配置
const mode = ref<'real' | 'practice'>('practice')
const crafterId = ref('pc')
const baseId = ref('longsword')
const materialId = ref('iron')
const craftOpts = ref<CraftOptions>({})
const wishText = ref('')

// 階段 ① & ② 模擬狀態
const sim = ref<SmithingSimState>(createSmithingSim('longsword'))
const targetSeg = ref(2)
const isCharging = ref(false)
const chargePower = ref(0) // [0, 1] 長按起錘蓄力進度
const lastHit = ref<HammerHitOutcome | null>(null)
const hitBannerKey = ref(0)
const statusWarn = ref('')

// 階段 ③ 附魔擲骰狀態
const perfSummary = ref<SmithingPerformanceSummary | null>(null)
const enchantState = ref<EnchantState>(createEnchantState())
const selectedAuxMap = ref<Record<string, number>>({})
const lastEnchantRoll = ref<EnchantRollOutcome | null>(null)
const enchantBannerKey = ref(0)
const finalResult = ref<SmithingFinalResult | null>(null)

// 3D 舞台句柄與計時器
const stageHost = ref<HTMLElement | null>(null)
let forge3D: SmithingForge3DController | null = null
let resizeObs: ResizeObserver | null = null
let simRafId = 0
let lastSimTs = 0
let chargeStartTs = 0
const heldKeys = new Set<string>()

const SEG_LABELS = ['胚根 #1', '中後 #2', '中段 #3', '前段 #4', '胚尖 #5']
const metalBases = computed(() => listMetalCraftBases())
const metalMaterials = computed(() => listMetalMaterials())
const venue = computed(() =>
  state.value
    ? checkSmithingVenue(state.value)
    : { ok: true, venue: 'portable' as const, label: '鍛造爐', feeCc: 0, heatBonus: 1 },
)
const crafter = computed(() => {
  if (!state.value) return undefined
  return state.value.party.find((m) => m.id === crafterId.value) ?? pc.value
})
const forgeProg = computed(() =>
  crafter.value ? lifeSkillProgress(crafter.value, 'forging') : { level: 0, xp: 0, focus: 0, perks: {} },
)
const skillProfile = computed(() => computeSmithingSkillProfile(crafter.value))
const sameSpotLimit = computed(() => 3 + skillProfile.value.extraSameSpotTolerance)

const currentPlan = computed(() => {
  void game.stepTick
  if (!state.value || !crafter.value) return undefined
  if (!gearRules.bases[baseId.value] || !gearRules.materials[materialId.value]) return undefined
  try {
    return craftPlan(state.value, baseId.value, materialId.value, [], crafter.value, craftOpts.value)
  } catch {
    return undefined
  }
})

const realCraftReady = computed(() => !!currentPlan.value && !currentPlan.value.blocked)
const targetName = computed(() => {
  if (!gearRules.bases[baseId.value] || !gearRules.materials[materialId.value]) return '鐵器坯料'
  return gearName({ base: baseId.value, material: materialId.value })
})

// 階段 ① 實時上限預覽
const heatPreview = computed(() => evaluateHeatingCaps(sim.value))
// 階段 ② 實時進度與上限
const totalForgePct = computed(() => overallForgeProgress(sim.value))
const totalCapPct = computed(() => overallCapAverage(sim.value))
const allSegmentsDone = computed(() => allHeatedSegmentsFull(sim.value))

// 階段 ③ 可選輔料與實時 DC 預覽
const auxCandidates = computed(() => {
  void game.stepTick
  if (!state.value) return []
  return listEnchantAuxCandidates(state.value, mode.value, currentPlan.value, enchantState.value.usedAux)
})

const selectedAuxList = computed<AuxItem[]>(() =>
  Object.entries(selectedAuxMap.value)
    .filter(([, qty]) => qty > 0)
    .map(([name, qty]) => ({ name, qty })),
)

const selectedAuxKindCount = computed(() => selectedAuxList.value.length)

const enchantPreview = computed(() => {
  if (!crafter.value || !perfSummary.value) return null
  return computeEnchantCheck(
    crafter.value,
    { material: materialId.value },
    perfSummary.value,
    enchantState.value,
    selectedAuxList.value,
    mode.value === 'real' ? currentPlan.value : undefined,
  )
})

const currentEstimatedRarity = computed(() => {
  if (!perfSummary.value) return ''
  return rarityName(computeFinalGearRarity(materialId.value, perfSummary.value, enchantState.value.enchantLevel))
})

function heatBarColor(pct: number, overburning = false): string {
  if (overburning) return '#fff2d6'
  if (pct < 5) return '#556070'
  if (pct < 45) return '#b93818'
  if (pct < 85) return '#f08220'
  return '#ffd65c'
}

const chargeBandLabel = computed(() => {
  if (!isCharging.value) return '長按起錘蓄力，蓄滿後再鬆開落錘（按太短沒力氣會扣上限）'
  if (chargePower.value >= PERFECT_CHARGE_THRESHOLD) return '⚡ 蓄力已滿！現在鬆開 → 全力重錘！'
  if (chargePower.value >= WEAK_CHARGE_THRESHOLD) return '🔥 力道紮實！再多蓄一點就是全力重錘～'
  return '⏳ 正在緩緩起錘…（太早鬆開會沒力氣並掉上限！）'
})

function buildTarget(): SmithingWorkpieceTarget {
  return {
    mode: mode.value,
    crafterId: crafterId.value,
    base: baseId.value,
    material: materialId.value,
    aux: [],
    opts: craftOpts.value,
    wish: wishText.value,
  }
}

function applyPreset() {
  const p = props.preset
  crafterId.value = p?.crafterId ?? 'pc'
  const validBase =
    p?.base && gearRules.bases[p.base]?.kind === 'metal'
      ? p.base
      : (metalBases.value[0]?.id ?? 'longsword')
  const validMat =
    p?.material && gearRules.materials[p.material]?.kind === 'metal'
      ? p.material
      : (metalMaterials.value[0]?.id ?? 'iron')
  baseId.value = validBase
  materialId.value = validMat
  craftOpts.value = p?.opts ? { ...p.opts } : {}
  wishText.value = p?.wish ?? ''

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
  isCharging.value = false
  chargePower.value = 0
  chargeStartTs = 0
  lastHit.value = null
  perfSummary.value = null
  enchantState.value = createEnchantState(crafter.value)
  selectedAuxMap.value = {}
  lastEnchantRoll.value = null
  finalResult.value = null
  statusWarn.value = ''
  forge3D?.clearDice()
  forge3D?.setWorkpieceShape(shapeForBase(baseId.value))
}

function startHeatingPhase() {
  if (mode.value === 'real' && !realCraftReady.value) {
    statusWarn.value =
      currentPlan.value?.blocked ?? '目前條件尚不足以進行真實鍛造，可切換「火候演練」免費體驗打鐵！'
    return
  }
  resetForgeRun()
  phase.value = 'heating'
  forge3D?.setCameraMode('heating')
}

function doPumpBellows() {
  if (phase.value !== 'heating') return
  pumpBellows(sim.value, 0.62)
  forge3D?.triggerBellowsPulse()
}

function shiftForgeOffset(delta: number) {
  if (phase.value !== 'heating') return
  sim.value.forgeOffset = Math.max(-2, Math.min(2, Number((sim.value.forgeOffset + delta).toFixed(2))))
}

function confirmHeatingAndMoveToAnvil() {
  if (phase.value !== 'heating') return
  const preview = heatPreview.value
  if (preview.avgPct < 10) {
    statusWarn.value = '至少把幾段先拉風箱燒熱再上鐵砧哦（沒燒的段打鐵完全沒效果）！'
    return
  }
  statusWarn.value = ''
  lockHeatingAndStartAnvil(sim.value)
  // 自動把初始落點放在第一個有上限的區段，省去多餘移動
  const firstHeated = sim.value.segCaps.findIndex((c) => c > 0)
  targetSeg.value = firstHeated >= 0 ? firstHeated : 2
  isCharging.value = false
  chargePower.value = 0
  chargeStartTs = 0
  phase.value = 'hammering'
  forge3D?.setCameraMode('hammering')
}

function settleNowAndShowResult() {
  if (!state.value) return
  try {
    const res = game.settleSmithingMinigame(buildTarget(), sim.value, enchantState.value)
    finalResult.value = res
    phase.value = 'result'
  } catch (err) {
    statusWarn.value = err instanceof Error ? err.message : String(err)
  }
}

function beginCharge(segIndex?: number) {
  if (phase.value !== 'hammering' || sim.value.broken || isCharging.value) return
  if (segIndex !== undefined && segIndex >= 0) {
    targetSeg.value = Math.max(0, Math.min(SMITHING_SEGMENTS - 1, segIndex))
  }
  isCharging.value = true
  chargeStartTs = performance.now()
  chargePower.value = 0
}

function cancelCharge() {
  isCharging.value = false
  chargePower.value = 0
  chargeStartTs = 0
}

function releaseCharge() {
  if (!isCharging.value) return
  const elapsedSec = Math.max(0, (performance.now() - chargeStartTs) / 1000)
  const power = Math.min(1, elapsedSec / skillProfile.value.chargeFullSec)
  isCharging.value = false
  chargePower.value = 0
  chargeStartTs = 0
  if (phase.value !== 'hammering' || sim.value.broken) return

  const out = strikeAnvil(sim.value, targetSeg.value, power, skillProfile.value)
  lastHit.value = out
  hitBannerKey.value++
  statusWarn.value = ''
  forge3D?.playHammerStrike(out.segment, out.quality, out.sparkCount)

  // 斷刃：播放劇烈裂開特效並立即結算本次打鐵失敗！
  if (out.broken) {
    forge3D?.playBreakOrExplodeFx('broken')
    perfSummary.value = summarizeSmithingPerformance(sim.value)
    window.setTimeout(() => {
      if (phase.value === 'hammering' && sim.value.broken) {
        settleNowAndShowResult()
      }
    }, 680)
  }
}

function onGlobalPointerUp() {
  if (isCharging.value) releaseCharge()
}

async function enterQuenchAndEnchant() {
  if (phase.value !== 'hammering' || sim.value.broken) return
  if (sim.value.totalHits < 1) {
    statusWarn.value = '至少先在鐵砧上敲打幾錘塑形，再淬火進入附魔吧！'
    return
  }
  statusWarn.value = ''
  perfSummary.value = summarizeSmithingPerformance(sim.value)
  enchantState.value = createEnchantState(crafter.value)
  selectedAuxMap.value = {}
  lastEnchantRoll.value = null
  phase.value = 'quenching'
  forge3D?.setCameraMode('quench')
  if (forge3D) {
    await forge3D.playQuench()
  } else {
    await new Promise((r) => setTimeout(r, 700))
  }
  if (phase.value !== 'quenching') return
  phase.value = 'enchanting'
  forge3D?.setCameraMode('dice')
}

function adjustAuxQty(name: string, delta: number, maxHave: number) {
  if (phase.value !== 'enchanting') return
  const cur = selectedAuxMap.value[name] ?? 0
  if (delta > 0 && cur === 0 && selectedAuxKindCount.value >= 3) {
    statusWarn.value = '單次附魔最多同時投入 3 種輔料，先取消一種再換吧！'
    return
  }
  statusWarn.value = ''
  const next = Math.max(0, Math.min(Math.min(3, maxHave), cur + delta))
  if (next <= 0) {
    const copy = { ...selectedAuxMap.value }
    delete copy[name]
    selectedAuxMap.value = copy
  } else {
    selectedAuxMap.value = { ...selectedAuxMap.value, [name]: next }
  }
}

function clearSelectedAux() {
  selectedAuxMap.value = {}
}

async function doRollEnchantDice() {
  if (
    phase.value !== 'enchanting' ||
    !state.value ||
    !crafter.value ||
    !perfSummary.value ||
    enchantState.value.exploded ||
    enchantState.value.enchantLevel >= MAX_ENCHANT_LEVEL
  ) {
    return
  }
  statusWarn.value = ''
  phase.value = 'enchant_rolling'

  const chosenAux = selectedAuxList.value.map((a) => ({ ...a }))
  const outcome = rollEnchantAttempt(
    state.value,
    crafter.value,
    { base: baseId.value, material: materialId.value },
    perfSummary.value,
    enchantState.value,
    chosenAux,
    mode.value === 'real' ? currentPlan.value : undefined,
  )

  // 依照高危層級挑選更華麗的 3D d20 皮膚
  const skin =
    outcome.tier >= 5
      ? 'ach_molten_amber'
      : outcome.tier >= 3
        ? 'ach_rosegold_enamel'
        : perfSummary.value.diceSkin

  if (forge3D) {
    await forge3D.rollOutcomeDice([outcome.natural], skin, 0)
  } else {
    await new Promise((r) => setTimeout(r, 650))
  }
  if (phase.value !== 'enchant_rolling') return

  lastEnchantRoll.value = outcome
  enchantBannerKey.value++
  // 本次投入的輔料已經消耗，清空選擇器方便下一次重新調配
  selectedAuxMap.value = {}

  if (outcome.exploded) {
    forge3D?.playBreakOrExplodeFx('exploded')
    window.setTimeout(() => {
      if (phase.value === 'enchant_rolling' || phase.value === 'enchanting') {
        settleNowAndShowResult()
      }
    }, 780)
    return
  }

  phase.value = 'enchanting'
}

function finishAndCollectWeapon() {
  if (phase.value !== 'enchanting') return
  settleNowAndShowResult()
}

function restartAnother() {
  resetForgeRun()
  phase.value = 'setup'
  forge3D?.setCameraMode('heating')
}

async function handleClose() {
  if (phase.value === 'closing') return
  // 若真實模式已經開始投過附魔骰且還沒收劍，先自動安全收劍避免白耗流程
  if (
    mode.value === 'real' &&
    phase.value === 'enchanting' &&
    !enchantState.value.exploded &&
    enchantState.value.totalAttempts > 0 &&
    !finalResult.value
  ) {
    settleNowAndShowResult()
  }
  phase.value = 'closing'
  stopSimLoop()
  if (forge3D) {
    await forge3D.closeShutters()
  }
  dispose3D()
  if (isUnmounted) return
  emit('close')
}

// ---------- 模擬主循環（30Hz 獨立物理時鐘：燒鐵推進 ＋ 節拍器 ＋ 3D 同步） ----------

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
        if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) {
          sim.value.forgeOffset = Math.max(-2, sim.value.forgeOffset - dt * 2.65)
        }
        if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) {
          sim.value.forgeOffset = Math.min(2, sim.value.forgeOffset + dt * 2.65)
        }
        tickHeatingStep(sim.value, dt, venue.value.heatBonus, skillProfile.value)
      }
    } else if (phase.value === 'hammering' && !sim.value.broken) {
      if (isCharging.value) {
        const heldSec = Math.max(0, (now - chargeStartTs) / 1000)
        chargePower.value = Math.min(1, heldSec / skillProfile.value.chargeFullSec)
      }
    }

    forge3D?.syncWorkpieceState({
      temps: sim.value.temps,
      segForge: sim.value.segForge,
      forgeOffset: sim.value.forgeOffset,
      bellowsPower: sim.value.bellowsPower,
      targetSeg: targetSeg.value,
      chargePower: chargePower.value,
      isCharging: isCharging.value,
      inFurnace: phase.value === 'opening' || phase.value === 'setup' || phase.value === 'heating',
      broken: sim.value.broken,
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
      confirmHeatingAndMoveToAnvil()
    }
  } else if (phase.value === 'hammering') {
    if (ev.code === 'Space') {
      ev.preventDefault()
      if (!ev.repeat) beginCharge()
    } else if (ev.code === 'KeyA' || ev.code === 'ArrowLeft') {
      ev.preventDefault()
      if (!isCharging.value) targetSeg.value = Math.max(0, targetSeg.value - 1)
    } else if (ev.code === 'KeyD' || ev.code === 'ArrowRight') {
      ev.preventDefault()
      if (!isCharging.value) targetSeg.value = Math.min(SMITHING_SEGMENTS - 1, targetSeg.value + 1)
    } else if (ev.code === 'Enter' && allSegmentsDone.value) {
      ev.preventDefault()
      void enterQuenchAndEnchant()
    }
  } else if (phase.value === 'enchanting') {
    if (ev.code === 'Space') {
      ev.preventDefault()
      if (!ev.repeat) void doRollEnchantDice()
    }
  }
}

function onKeyUp(ev: KeyboardEvent) {
  heldKeys.delete(ev.code)
  if (ev.code === 'Space' && isCharging.value) {
    ev.preventDefault()
    releaseCharge()
  }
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
          if (phase.value === 'hammering' && !isCharging.value) targetSeg.value = seg
        },
        onChargeStart: (seg) => {
          if (phase.value === 'hammering') beginCharge(seg >= 0 ? seg : undefined)
        },
        onChargeRelease: () => {
          if (phase.value === 'hammering') releaseCharge()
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
      window.addEventListener('pointerup', onGlobalPointerUp)
      window.addEventListener('blur', cancelCharge)
      void mount3DStage()
    } else {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerup', onGlobalPointerUp)
      window.removeEventListener('blur', cancelCharge)
      heldKeys.clear()
      cancelCharge()
      stopSimLoop()
      dispose3D()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('pointerup', onGlobalPointerUp)
  window.removeEventListener('blur', cancelCharge)
  stopSimLoop()
  dispose3D()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open && state" class="sm-backdrop" @click.self="handleClose">
      <div class="sm-shell" role="dialog" aria-label="爐火打鐵工坊">
        <!-- 頂欄：工坊資訊 + 精簡三階段進度條 -->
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
                <span v-if="skillProfile.activePerks.length" class="sm-pill perk-pill">
                  ✨ 專精生效 {{ skillProfile.activePerks.length }} 項
                </span>
              </div>
            </div>
          </div>

          <div class="sm-steps">
            <span
              class="sm-step"
              :class="{
                active: phase === 'setup' || phase === 'heating',
                done: phase === 'hammering' || phase === 'quenching' || phase === 'enchanting' || phase === 'enchant_rolling' || phase === 'result',
              }"
            >
              ① 燒鐵定上限
            </span>
            <span
              class="sm-step"
              :class="{
                active: phase === 'hammering',
                done: !sim.broken && (phase === 'quenching' || phase === 'enchanting' || phase === 'enchant_rolling' || phase === 'result'),
              }"
            >
              ② 五段均勻打鐵
            </span>
            <span
              class="sm-step"
              :class="{
                active: phase === 'quenching' || phase === 'enchanting' || phase === 'enchant_rolling',
                done: phase === 'result' && !sim.broken && !enchantState.exploded,
              }"
            >
              ③ 輔料擲骰附魔
            </span>
          </div>

          <div class="sm-head-actions">
            <button type="button" class="sm-close" title="離開打鐵工坊" @click="handleClose">✕</button>
          </div>
        </header>

        <!-- 主體雙欄：左 3D 舞台 ＋ 右操作面板 -->
        <div class="sm-main">
          <!-- 左側：3D 熔爐＆鐵砧＆骰盤舞台 + 底部 5 段儀表 -->
          <section class="sm-stage-col">
            <div class="sm-canvas-wrap">
              <div ref="stageHost" class="sm-canvas-host" />

              <!-- WebGL 不可用時的 2D 互動兜底畫布 -->
              <div v-if="webglFallback" class="sm-fallback">
                <div class="fb-badge">
                  {{
                    phase === 'heating'
                      ? '🔥 ① 熔爐燒鐵定上限'
                      : phase === 'hammering'
                        ? '🔨 ② 鐵砧五段打鐵'
                        : '🎲 ③ 輔料擲骰附魔'
                  }}
                </div>
                <div class="fb-bar-visual">
                  <button
                    v-for="idx in SMITHING_SEGMENTS"
                    :key="idx"
                    type="button"
                    class="fb-seg"
                    :class="{ active: phase === 'hammering' && targetSeg === idx - 1 }"
                    :style="{
                      background: heatBarColor(
                        sim.heatingLocked ? sim.segCaps[idx - 1]! : sim.heatPct[idx - 1]!,
                        !sim.heatingLocked && sim.heatOverburning[idx - 1],
                      ),
                    }"
                    @pointerdown.prevent="phase === 'hammering' ? beginCharge(idx - 1) : (sim.forgeOffset = 2 - (idx - 1))"
                    @pointerup="phase === 'hammering' ? releaseCharge() : undefined"
                  >
                    <span>#{{ idx }}</span>
                    <small v-if="!sim.heatingLocked">{{ Math.round(sim.heatPct[idx - 1]!) }}%</small>
                    <small v-else>{{ sim.segForge[idx - 1] }}/{{ sim.segCaps[idx - 1] }}</small>
                  </button>
                </div>
              </div>

              <!-- 打鐵階段頂部「長按起錘蓄力槽」（《天國拯救 2》式慢慢起錘落錘） -->
              <div v-if="phase === 'hammering' && !sim.broken" class="sm-charge-hud" :class="{ charging: isCharging, full: chargePower >= PERFECT_CHARGE_THRESHOLD }">
                <div class="ch-track">
                  <div
                    class="ch-fill"
                    :class="{
                      weak: chargePower < WEAK_CHARGE_THRESHOLD,
                      good: chargePower >= WEAK_CHARGE_THRESHOLD && chargePower < PERFECT_CHARGE_THRESHOLD,
                      full: chargePower >= PERFECT_CHARGE_THRESHOLD,
                    }"
                    :style="{ width: `${Math.round(chargePower * 100)}%` }"
                  />
                  <span class="ch-mark weak-mark" :style="{ left: `${Math.round(WEAK_CHARGE_THRESHOLD * 100)}%` }" />
                  <span class="ch-mark full-mark" :style="{ left: `${Math.round(PERFECT_CHARGE_THRESHOLD * 100)}%` }" />
                </div>
                <div class="ch-caption">
                  <span>{{ chargeBandLabel }}</span>
                  <b v-if="isCharging" class="ch-pct">{{ Math.round(chargePower * 100) }}%</b>
                  <b v-else-if="sim.combo >= 2" class="rh-combo">⚡ {{ sim.combo }} 連擊</b>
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
                <span class="ht-spark">
                  {{ lastHit.broken ? '💥 武器斷裂' : lastHit.capDelta < 0 ? `上限 ${lastHit.capDelta}%` : `+${lastHit.progressGain}%` }}
                </span>
              </div>

              <!-- 附魔即時結果浮條 -->
              <div
                v-else-if="(phase === 'enchanting' || phase === 'enchant_rolling') && lastEnchantRoll"
                :key="enchantBannerKey"
                class="sm-hit-toast"
                :class="lastEnchantRoll.exploded ? 'q-broken' : lastEnchantRoll.success ? 'q-perfect' : 'q-weak'"
              >
                <span class="ht-msg">{{ lastEnchantRoll.feedback }}</span>
                <span class="ht-spark">
                  d20: {{ lastEnchantRoll.natural }} {{ lastEnchantRoll.modifier >= 0 ? `+${lastEnchantRoll.modifier}` : lastEnchantRoll.modifier }} = {{ lastEnchantRoll.total }} / DC {{ lastEnchantRoll.dc }}
                </span>
              </div>

              <!-- 階段氛圍提示 -->
              <div v-else-if="phase === 'heating'" class="sm-stage-tip">
                <b>🔥 ① 燒鐵定上限：</b>按 <b>A / D</b> 輪流把 5 段燒到 <b>100%</b>；<b>燒滿 100% 後別繼續烤</b>，否則該段上限會慢慢往下掉！鎖定後直接上鐵砧不再回爐。
              </div>
              <div v-else-if="phase === 'quenching'" class="sm-stage-tip">
                <b>💧 浸水淬火定型中……</b>白霧蒸騰收緊鋼骨，馬上進入輔料附魔擲骰！
              </div>
              <div v-else-if="phase === 'enchant_rolling'" class="sm-stage-tip">
                <b>🎲 附魔 d20 翻滾落地中……</b>祈禱魔紋穩穩烙印在刃身之上！
              </div>
            </div>

            <!-- 底部 5 格儀表帶：燒鐵／打鐵顯示 5 段進度，附魔階段顯示 5 層附魔符文槽 -->
            <div v-if="phase === 'enchanting' || phase === 'enchant_rolling' || (phase === 'result' && !sim.broken)" class="sm-seg-strip enchant-strip">
              <div
                v-for="tier in MAX_ENCHANT_LEVEL"
                :key="tier"
                class="seg-card enc-slot"
                :class="{
                  lit: enchantState.enchantLevel >= tier,
                  next: !enchantState.exploded && enchantState.enchantLevel + 1 === tier,
                  danger: tier >= HIGH_RISK_ENCHANT_TIER,
                  exploded: enchantState.exploded && enchantState.enchantLevel + 1 === tier,
                }"
              >
                <div class="sc-top">
                  <b>附魔 #{{ tier }}</b>
                  <span class="sc-band" :class="{ warn: tier >= HIGH_RISK_ENCHANT_TIER }">
                    {{
                      enchantState.enchantLevel >= tier
                        ? '✨ 已成'
                        : tier >= HIGH_RISK_ENCHANT_TIER
                          ? '☠️ 敗即炸'
                          : '🛡️ 安全層'
                    }}
                  </span>
                </div>
                <div class="enc-slot-desc">
                  {{
                    enchantState.appliedLayers[tier - 1]?.label
                      ?? (enchantState.exploded && enchantState.enchantLevel + 1 === tier ? '💥 魔力過載炸毀' : '待投入輔料擲骰')
                  }}
                </div>
              </div>
            </div>

            <div v-else class="sm-seg-strip">
              <button
                v-for="i in SMITHING_SEGMENTS"
                :key="i"
                type="button"
                class="seg-card"
                :class="{
                  selected: phase === 'hammering' && targetSeg === i - 1,
                  hotcore: phase === 'heating' && Math.abs((i - 1) - (2 - sim.forgeOffset)) < 0.75,
                  ideal: !sim.heatingLocked ? (sim.heatPct[i - 1]! >= 99 && !sim.heatOverburning[i - 1]) : (sim.segCaps[i - 1]! > 0 && sim.segForge[i - 1]! >= sim.segCaps[i - 1]!),
                  over: (!sim.heatingLocked && (sim.heatOverburning[i - 1] || sim.heatMaxCap[i - 1]! < 99.5)) || (sim.heatingLocked && (sim.segOverHits[i - 1]! > 0 || (sim.lastHitSeg === i - 1 && sim.consecutiveSameSpot >= sameSpotLimit))),
                  coldseg: sim.heatingLocked && sim.segCaps[i - 1]! <= 0,
                }"
                @click="phase === 'hammering' ? (targetSeg = i - 1) : (sim.forgeOffset = 2 - (i - 1))"
              >
                <div class="sc-top">
                  <b>{{ SEG_LABELS[i - 1] }}</b>
                  <span v-if="!sim.heatingLocked" class="sc-band" :class="{ warn: sim.heatOverburning[i - 1] || sim.heatMaxCap[i - 1]! < 99.5 }">
                    {{
                      sim.heatOverburning[i - 1]
                        ? '⚠️ 過燒中!'
                        : sim.heatMaxCap[i - 1]! < 99.5
                          ? `燒損 ${Math.round(sim.heatMaxCap[i - 1]!)}%`
                          : sim.heatPct[i - 1]! >= 99
                            ? '🔥 滿火'
                            : sim.heatPct[i - 1]! < 5
                              ? '未燒'
                              : `${Math.round(sim.heatPct[i - 1]!)}%`
                    }}
                  </span>
                  <span v-else class="sc-band">
                    {{
                      sim.segCaps[i - 1]! <= 0
                        ? '❄️ 無效'
                        : sim.segForge[i - 1]! >= sim.segCaps[i - 1]!
                          ? '✓ 已滿'
                          : `${sim.segForge[i - 1]}/${sim.segCaps[i - 1]}%`
                    }}
                  </span>
                </div>

                <!-- 雙層進度條：燒鐵顯示受熱與剩餘上限，打鐵顯示上限底影與已鍛打進度 -->
                <div class="sc-temp-track">
                  <template v-if="!sim.heatingLocked">
                    <div
                      v-if="sim.heatMaxCap[i - 1]! < 99.5"
                      class="sc-cap-shadow"
                      :style="{ width: `${Math.round(sim.heatMaxCap[i - 1]!)}%` }"
                    />
                    <div
                      class="sc-temp-fill"
                      :style="{
                        width: `${Math.round(Math.min(sim.heatPct[i - 1]!, sim.heatMaxCap[i - 1]!))}%`,
                        background: heatBarColor(sim.heatPct[i - 1]!, sim.heatOverburning[i - 1]),
                      }"
                    />
                  </template>
                  <template v-else>
                    <div
                      class="sc-cap-shadow"
                      :style="{ width: `${sim.segCaps[i - 1]}%` }"
                    />
                    <div
                      class="sc-temp-fill"
                      :style="{
                        width: `${sim.segForge[i - 1]}%`,
                        background: sim.segOverHits[i - 1]! > 0 ? '#f06458' : sim.segForge[i - 1]! >= sim.segCaps[i - 1]! ? '#7be69c' : '#ffd25a',
                      }"
                    />
                  </template>
                </div>

                <div class="sc-forge-dual">
                  <template v-if="!sim.heatingLocked">
                    <span>可打 {{ Math.round(Math.min(sim.heatPct[i - 1]!, sim.heatMaxCap[i - 1]!)) }}%</span>
                    <span v-if="sim.heatMaxCap[i - 1]! < 99.5" class="cur">頂 {{ Math.round(sim.heatMaxCap[i - 1]!) }}%</span>
                    <span v-else-if="sim.heatPct[i - 1]! >= 99" class="ok-txt">100% 滿</span>
                  </template>
                  <template v-else>
                    <span>已打 {{ sim.segForge[i - 1] }}%</span>
                    <span :class="{ cur: sim.segOverHits[i - 1]! > 0 }">上限 {{ sim.segCaps[i - 1] }}%</span>
                  </template>
                </div>
              </button>
            </div>
          </section>

          <!-- 右側：精簡三階段控制台 -->
          <aside class="sm-ctrl-col">
            <!-- 階段 0：挑選坯料與模式 -->
            <template v-if="phase === 'opening' || phase === 'setup'">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>🔥 準備開爐鍛造</h3>
                  <span class="cc-tip">① 一次燒鐵定 5 段上限 → ② 鐵砧均勻打滿（勿過打／死敲同點）→ ③ 選輔料降 DC 投骰附魔（最高 5 次）！</span>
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
                    <small>零耗材體驗・贈試煉輔料</small>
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
                    maxlength="20"
                    placeholder="例如：破曉、龍脊重劍…"
                  />
                </label>

                <div v-if="mode === 'real' && currentPlan" class="plan-box" :class="{ blocked: !realCraftReady }">
                  <div class="pb-row">
                    <span>目標成品：<b>{{ targetName }}</b></span>
                    <span>第 {{ currentPlan.tier }} 階金屬</span>
                  </div>
                  <div class="pb-row small">
                    <span>主材：{{ currentPlan.units }} 份（持有 {{ currentPlan.have }} 份）</span>
                    <span v-if="currentPlan.fee + currentPlan.buyCost > 0">工坊費：{{ formatMoney(currentPlan.fee + currentPlan.buyCost) }}</span>
                  </div>
                  <p v-if="currentPlan.blocked" class="pb-err">⚠️ {{ currentPlan.blocked }}</p>
                  <p v-else class="pb-ok">✓ 條件齊備！階段 ③ 可從行囊自由投入輔料降 DC，最多衝刺 5 層附魔！</p>
                </div>

                <div v-else class="plan-box ok-practice">
                  <div class="pb-row">
                    <span>演練坯料：<b>{{ targetName }}</b></span>
                    <span>附帶免費試煉輔料</span>
                  </div>
                  <p class="pb-ok">✨ 演練模式零耗材，完整體驗一次性燒鐵 → 五段打鐵 → 輔料附魔賭 5 層（附帶炸爐風險演示）！</p>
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

            <!-- 階段 ①：一次性燒鐵定上限 -->
            <template v-else-if="phase === 'heating'">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>① 燒鐵定上限（燒滿別過烤・不再回爐）</h3>
                  <span class="cc-tip">每段燒到多少%，打鐵就能打到多少%！但燒滿 100% 後如果繼續對著火烤，該段上限會開始慢慢往下掉，燒滿就快挪去下一段！</span>
                </div>

                <div class="heat-gauge">
                  <div class="hg-top">
                    <span>5 段平均鎖定上限</span>
                    <b :class="{ ready: heatPreview.fullCount === SMITHING_SEGMENTS }">{{ heatPreview.avgPct }}%</b>
                  </div>
                  <div class="hg-bar">
                    <div class="hg-fill" :style="{ width: `${heatPreview.avgPct}%` }" />
                  </div>
                  <div class="hg-meta">
                    <span>已燒滿 100%：<b>{{ heatPreview.fullCount }} / {{ SMITHING_SEGMENTS }}</b> 段</span>
                    <span v-if="heatPreview.overburnedCount > 0" class="warn-txt">過燒掉上限：{{ heatPreview.overburnedCount }} 段</span>
                    <span v-else-if="heatPreview.unheatedCount > 0" class="warn-txt">未燒段：{{ heatPreview.unheatedCount }} 段（留瑕疵）</span>
                    <span v-else class="ok-txt">✓ 全段完好受熱</span>
                  </div>
                  <div v-if="heatPreview.overburningNow" class="danger-banner">
                    🔥 警告：正對爐火的區段已經滿火還在過燒，上限正在慢慢減少！快按 A / D 挪開！
                  </div>
                </div>

                <div class="offset-ctrl">
                  <div class="oc-label">
                    <span>移動鐵胚對準爐心（A / D 或點擊左下方區段）</span>
                    <small>爐心正對：{{ SEG_LABELS[Math.max(0, Math.min(4, Math.round(2 - sim.forgeOffset)))] }}</small>
                  </div>
                  <div class="oc-row">
                    <button type="button" class="sm-btn sub tiny" @click="shiftForgeOffset(-0.75)">⬅ 往左抽 [A]</button>
                    <input
                      v-model.number="sim.forgeOffset"
                      type="range"
                      min="-2"
                      max="2"
                      step="0.05"
                      class="oc-slider"
                    />
                    <button type="button" class="sm-btn sub tiny" @click="shiftForgeOffset(0.75)">往右推 [D] ➡</button>
                  </div>
                </div>

                <button type="button" class="sm-btn fire big" @click="doPumpBellows">
                  💨 拉風箱猛火加溫（空白鍵 / 連點）
                </button>
                <div class="bellows-meter">
                  <span>風箱火力</span>
                  <div class="bm-track"><div class="bm-fill" :style="{ width: `${Math.round(sim.bellowsPower * 100)}%` }" /></div>
                </div>

                <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                <button
                  type="button"
                  class="sm-btn gold big"
                  :class="{ pulse: heatPreview.fullCount === SMITHING_SEGMENTS }"
                  @click="confirmHeatingAndMoveToAnvil"
                >
                  🔨 {{
                    heatPreview.fullCount === SMITHING_SEGMENTS
                      ? '五段全部 100%！鎖定上限 → 開始打鐵！'
                      : `鎖定當前上限（均 ${heatPreview.avgPct}%）→ 開始打鐵`
                  }}
                </button>
              </div>
            </template>

            <!-- 階段 ②：五段獨立打鐵（無翻面、無回爐、過打掉上限、死敲同點斷刃） -->
            <template v-else-if="phase === 'hammering'">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>② 五段慢錘均勻打鐵（長按起錘・鬆開落錘）</h3>
                  <span class="cc-tip">慢慢敲！長按蓄力高舉鐵錘再鬆開才能打出全力重錘；按太短沒力氣反而會扣該段上限！打滿立刻換段，原地死敲會斷！</span>
                </div>

                <div class="anvil-stats">
                  <div class="as-box">
                    <span>總鍛打 / 總上限</span>
                    <b>{{ totalForgePct }}%</b>
                    <small>剩餘總上限 {{ totalCapPct }}%</small>
                  </div>
                  <div class="as-box">
                    <span>當前落點</span>
                    <b>{{ SEG_LABELS[targetSeg] }}</b>
                    <small>
                      {{ sim.segForge[targetSeg] }}% / {{ sim.segCaps[targetSeg] }}%
                    </small>
                  </div>
                  <div class="as-box" :class="{ danger: sim.consecutiveSameSpot >= sameSpotLimit || sim.totalOverHits >= 1 }">
                    <span>同點連敲風險</span>
                    <b>{{ sim.consecutiveSameSpot }} / {{ sameSpotLimit }}</b>
                    <small>{{ sim.consecutiveSameSpot >= sameSpotLimit ? '⚠️ 再敲必斷！' : sim.totalOverHits > 0 ? `已過打 ${sim.totalOverHits} 次` : skillProfile.extraSameSpotTolerance > 0 ? '千錘靈光 +1 容錯' : '狀態安全' }}</small>
                  </div>
                </div>

                <!-- 當前選中段單獨警示 -->
                <div v-if="sim.broken" class="danger-banner">
                  💥 {{ sim.breakReason ?? '武器已斷裂！正在結算失敗……' }}
                </div>
                <div v-else-if="sim.segCaps[targetSeg]! <= 0" class="warn-banner">
                  ❄️ {{ SEG_LABELS[targetSeg] }} 在燒鐵階段沒燒到（上限 0%），敲它無效，請切去其他已燒區段！
                </div>
                <div v-else-if="sim.segForge[targetSeg]! >= sim.segCaps[targetSeg]!" class="danger-banner">
                  ⚠️ {{ SEG_LABELS[targetSeg] }} 已打滿上限（{{ sim.segCaps[targetSeg] }}%）！再敲會扣上限甚至直接敲斷，請立刻換段！
                </div>

                <!-- 超大長按蓄力起錘按鈕 -->
                <button
                  type="button"
                  class="sm-btn big strike-btn"
                  :class="isCharging ? (chargePower >= PERFECT_CHARGE_THRESHOLD ? 'gold pulse' : 'fire') : 'gold'"
                  :disabled="sim.broken"
                  @pointerdown.prevent="beginCharge()"
                  @pointerup="releaseCharge()"
                  @pointercancel="cancelCharge()"
                >
                  🔨 {{
                    isCharging
                      ? (chargePower >= PERFECT_CHARGE_THRESHOLD
                          ? `⚡ 蓄力滿載（${Math.round(chargePower * 100)}%）！立刻鬆開落錘！`
                          : `⏳ 正在起錘蓄力（${Math.round(chargePower * 100)}%）… 別太早放手`)
                      : `長按起錘・鬆開敲擊【${SEG_LABELS[targetSeg]}】（按住空白鍵 / 鐵胚）`
                  }}
                </button>

                <div class="anvil-actions-grid">
                  <button
                    type="button"
                    class="sm-btn sub tiny"
                    :disabled="targetSeg <= 0 || sim.broken"
                    @click="targetSeg = Math.max(0, targetSeg - 1)"
                  >
                    ⬅ 左移一段 [A]
                  </button>
                  <button
                    type="button"
                    class="sm-btn sub tiny"
                    :disabled="targetSeg >= SMITHING_SEGMENTS - 1 || sim.broken"
                    @click="targetSeg = Math.min(SMITHING_SEGMENTS - 1, targetSeg + 1)"
                  >
                    右移一段 [D] ➡
                  </button>
                </div>

                <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                <button
                  type="button"
                  class="sm-btn quench big"
                  :class="{ ready: allSegmentsDone }"
                  :disabled="sim.totalHits < 1 || sim.broken"
                  @click="enterQuenchAndEnchant"
                >
                  💧 {{
                    allSegmentsDone
                      ? '五段全部打滿！立即淬火 → 進入輔料附魔擲骰！'
                      : `結束打鐵並淬火（目前 ${totalForgePct}% / 上限 ${totalCapPct}%）`
                  }}
                </button>
              </div>
            </template>

            <!-- 階段 2.5：淬火動畫 -->
            <template v-else-if="phase === 'quenching'">
              <div class="ctrl-card center-card">
                <div class="big-ico">💧</div>
                <h3>熾熱鐵胚浸入冷水淬火……</h3>
                <p class="muted">滋啦——！白霧騰起定型刃骨，即將開啟輔料附魔骰盤！</p>
              </div>
            </template>

            <!-- 階段 ③：選輔料調 DC → 投骰附魔（最多 5 次 / 連敗 3 次炸 / 第 3~5 次敗即炸） -->
            <template v-else-if="(phase === 'enchanting' || phase === 'enchant_rolling') && perfSummary">
              <div class="ctrl-card enchant-card">
                <!-- 胚體品質＋附魔層數總覽 -->
                <div class="grade-hero" :class="`g-${perfSummary.grade}`">
                  <div class="gh-badge">{{ perfSummary.grade }}</div>
                  <div>
                    <h3>{{ perfSummary.title }}</h3>
                    <p>目前品階預估：<b>{{ currentEstimatedRarity }}</b> · 已附魔 <b>{{ enchantState.enchantLevel }} / {{ MAX_ENCHANT_LEVEL }}</b> 次</p>
                  </div>
                  <div class="gh-score">
                    {{ perfSummary.enchantModBonus >= 0 ? `+${perfSummary.enchantModBonus}` : perfSummary.enchantModBonus }}<span>附魔加值</span>
                  </div>
                </div>

                <!-- 連敗計數燈 ＋ 炸爐風險橫幅 -->
                <div class="fail-strip">
                  <span class="fs-label">連續失敗（滿 {{ MAX_CONSECUTIVE_ENCHANT_FAILS }} 次炸爐）：</span>
                  <div class="fs-pips">
                    <span
                      v-for="k in MAX_CONSECUTIVE_ENCHANT_FAILS"
                      :key="k"
                      class="fs-pip"
                      :class="{ on: enchantState.consecutiveFails >= k }"
                    />
                    <b>{{ enchantState.consecutiveFails }} / {{ MAX_CONSECUTIVE_ENCHANT_FAILS }}</b>
                  </div>
                </div>

                <!-- 已成功附魔的明細清單 -->
                <div v-if="enchantState.appliedLayers.length" class="applied-box">
                  <div class="ab-hd">✨ 已烙印附魔（{{ enchantState.appliedLayers.length }}/{{ MAX_ENCHANT_LEVEL }}）：</div>
                  <div class="ab-list">
                    <span v-for="layer in enchantState.appliedLayers" :key="layer.tier" class="ab-chip">
                      #{{ layer.tier }} {{ layer.label }}
                    </span>
                  </div>
                </div>

                <!-- 尚未滿 5 層且未炸爐：顯示輔料選擇器與實時 DC 預覽 -->
                <template v-if="!enchantState.exploded && enchantState.enchantLevel < MAX_ENCHANT_LEVEL && enchantPreview">
                  <div v-if="enchantPreview.hasExplodeShield" class="shield-banner">
                    🛡️ 神匠護爐就緒：本局首次觸發附魔炸爐時將自動護住武器免於損毀！
                  </div>
                  <div v-else-if="enchantState.explodeShieldTriggered" class="warn-banner">
                    🛡️ 神匠護爐已發動過，後續若再觸發炸爐將無法抵擋！
                  </div>
                  <div v-if="enchantPreview.highRiskExplode" class="danger-banner">
                    ☠️ 第 {{ enchantPreview.nextTier }} 次高階附魔極高風險：本次只要失敗，武器會直接炸毀{{ enchantPreview.hasExplodeShield ? '（神匠護爐可擋 1 次）' : '' }}！
                  </div>
                  <div v-else-if="enchantPreview.lastChanceExplode" class="danger-banner">
                    ⚠️ 已連續失敗 {{ enchantState.consecutiveFails }} 次：本次再失敗將滿 3 連敗炸爐{{ enchantPreview.hasExplodeShield ? '（神匠護爐可擋 1 次）' : '' }}！
                  </div>
                  <div v-else class="safe-banner">
                    🛡️ 第 {{ enchantPreview.nextTier }} 次附魔（安全層）：失敗不立刻炸爐，可繼續補輔料再投（連敗滿 3 次才炸）。
                  </div>

                  <!-- 輔料選擇面板 -->
                  <div class="aux-picker">
                    <div class="ap-hd">
                      <span>💎 選擇輔料降低 DC（最多選 3 種，不選也可裸投）</span>
                      <button
                        v-if="selectedAuxKindCount > 0"
                        type="button"
                        class="ap-clear"
                        @click="clearSelectedAux"
                      >
                        清空
                      </button>
                    </div>
                    <div v-if="auxCandidates.length" class="ap-list">
                      <div v-for="cand in auxCandidates.slice(0, 8)" :key="cand.name" class="ap-row">
                        <div class="ap-info">
                          <b>{{ cand.name }}</b>
                          <small>
                            餘 {{ cand.have }} · 降DC權重 -{{ cand.dcPower }}
                            <template v-if="cand.elements.length">
                              · {{ cand.elements.map((e) => damageTypeName(e)).join('/') }}
                            </template>
                          </small>
                        </div>
                        <div class="ap-qty">
                          <button
                            type="button"
                            class="qty-btn"
                            :disabled="!(selectedAuxMap[cand.name] > 0) || phase === 'enchant_rolling'"
                            @click="adjustAuxQty(cand.name, -1, cand.have)"
                          >
                            −
                          </button>
                          <span>{{ selectedAuxMap[cand.name] ?? 0 }}</span>
                          <button
                            type="button"
                            class="qty-btn"
                            :disabled="(selectedAuxMap[cand.name] ?? 0) >= Math.min(3, cand.have) || phase === 'enchant_rolling'"
                            @click="adjustAuxQty(cand.name, 1, cand.have)"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                    <div v-else class="ap-empty">
                      行囊中暫無多餘材料可作輔料，可直接裸投碰運氣，或直接見好就收！
                    </div>
                  </div>

                  <!-- 實時 DC 公式與成功率預覽 -->
                  <div class="dc-preview-box">
                    <div class="dc-row">
                      <span>第 {{ enchantPreview.nextTier }} 層基礎 DC {{ enchantPreview.baseDc }}</span>
                      <span class="dc-minus">輔料降 DC {{ enchantPreview.auxDcReduction > 0 ? `-${enchantPreview.auxDcReduction}` : '0' }}</span>
                      <b class="dc-final">目標 DC {{ enchantPreview.finalDc }}</b>
                    </div>
                    <div v-if="enchantPreview.perkDcReduction > 0" class="dc-row sub">
                      <span class="dc-perk">✨ 鍛造專精加碼：{{ enchantPreview.perkDcLabels.join('、') }}</span>
                      <span class="dc-minus">額外 -{{ enchantPreview.perkDcReduction }} DC</span>
                    </div>
                    <div class="dc-row sub">
                      <span>
                        1d20 {{ enchantPreview.totalModifier >= 0 ? `+ ${enchantPreview.totalModifier}` : `- ${Math.abs(enchantPreview.totalModifier)}` }}
                        （工藝 {{ enchantPreview.baseModifier >= 0 ? `+${enchantPreview.baseModifier}` : enchantPreview.baseModifier }} / 打鐵 {{ enchantPreview.forgingBonus >= 0 ? `+${enchantPreview.forgingBonus}` : enchantPreview.forgingBonus }}）
                      </span>
                      <b class="dc-rate" :class="{ high: enchantPreview.successChancePct >= 65, low: enchantPreview.successChancePct < 40 }">
                        成功率 {{ enchantPreview.successChancePct }}%
                      </b>
                    </div>
                  </div>

                  <p v-if="statusWarn" class="sm-warn">{{ statusWarn }}</p>

                  <div class="enchant-btn-stack">
                    <button
                      type="button"
                      class="sm-btn big"
                      :class="enchantPreview.highRiskExplode || enchantPreview.lastChanceExplode ? 'fire' : 'gold'"
                      :disabled="phase === 'enchant_rolling'"
                      @click="doRollEnchantDice"
                    >
                      🎲 {{
                        phase === 'enchant_rolling'
                          ? '附魔 d20 翻滾落地中……'
                          : `投骰挑戰第 ${enchantPreview.nextTier}/${MAX_ENCHANT_LEVEL} 次附魔（DC ${enchantPreview.finalDc}）`
                      }}
                    </button>
                    <button
                      type="button"
                      class="sm-btn quench"
                      :disabled="phase === 'enchant_rolling'"
                      @click="finishAndCollectWeapon"
                    >
                      ✨ {{
                        enchantState.enchantLevel > 0
                          ? `見好就收・帶走 ${enchantState.enchantLevel} 層附魔成品！`
                          : '不附魔・直接收劍入囊'
                      }}
                    </button>
                  </div>
                </template>

                <!-- 已達 5/5 滿附魔：直接凱旋收劍！ -->
                <template v-else-if="!enchantState.exploded && enchantState.enchantLevel >= MAX_ENCHANT_LEVEL">
                  <div class="safe-banner max-banner">
                    🏆 已達成極限 {{ MAX_ENCHANT_LEVEL }}/{{ MAX_ENCHANT_LEVEL }} 層傳說滿附魔！立刻收劍入囊！
                  </div>
                  <button
                    type="button"
                    class="sm-btn gold big pulse"
                    @click="finishAndCollectWeapon"
                  >
                    ⚔️ 凱旋收劍・完成鍛造！
                  </button>
                </template>

                <!-- 剛觸發炸爐時的短暫演出狀態 -->
                <template v-else>
                  <div class="danger-banner">
                    💥 {{ enchantState.explodeReason ?? '附魔失控，武器炸毀！正在結算……' }}
                  </div>
                </template>
              </div>
            </template>

            <!-- 最終結算卡 -->
            <template v-else-if="phase === 'result' && finalResult">
              <div class="ctrl-card result-card">
                <div class="res-top">
                  <span
                    class="res-deg"
                    :class="
                      finalResult.outcomeStatus === 'forged'
                        ? (finalResult.enchantState.enchantLevel >= 3 ? 'deg-crit' : 'deg-ok')
                        : 'deg-fumble'
                    "
                  >
                    {{
                      finalResult.outcomeStatus === 'broken'
                        ? '💔 鐵砧斷刃・鍛造失敗'
                        : finalResult.outcomeStatus === 'exploded'
                          ? '💥 附魔炸爐・武器損毀'
                          : finalResult.enchantState.enchantLevel >= 3
                            ? `🌟 傳世神兵・${finalResult.enchantState.enchantLevel} 層附魔`
                            : '⚔️ 鍛造成器・收入行囊'
                    }}
                  </span>
                  <span class="res-grade">胚體評級 {{ finalResult.performance.grade }}（{{ finalResult.performance.totalScore }} 分）</span>
                </div>

                <p class="res-summary">{{ finalResult.summaryText }}</p>

                <!-- 鍛造熟練經驗／升級／新解鎖專精里程碑反饋 -->
                <div v-if="finalResult.lifeXpGained > 0 || finalResult.lifeLeveledUp" class="res-xp-box" :class="{ levelup: finalResult.lifeLeveledUp }">
                  <div class="rx-row">
                    <span>🔥 鍛造熟練 +{{ finalResult.lifeXpGained }} XP</span>
                    <b v-if="finalResult.lifeLeveledUp">🎉 升級至 Lv.{{ finalResult.lifeAfterLevel }}！</b>
                    <span v-else-if="finalResult.lifeAfterLevel !== undefined">目前 Lv.{{ finalResult.lifeAfterLevel }}</span>
                  </div>
                  <div v-if="finalResult.lifeUnlockedMilestones?.length" class="rx-milestone">
                    🌟 已解鎖鍛造 Lv.{{ finalResult.lifeUnlockedMilestones.join(' / ') }} 里程碑！請前往「生活技能」領悟新鍛造專精！
                  </div>
                </div>

                <!-- 本局觸發的鍛造專精 -->
                <div v-if="finalResult.perkTriggers?.length" class="perk-trigger-box">
                  <div class="ab-hd">⚒️ 本局觸發鍛造專精：</div>
                  <div class="ab-list">
                    <span v-for="(pt, idx) in finalResult.perkTriggers" :key="idx" class="pt-chip">
                      {{ pt }}
                    </span>
                  </div>
                </div>

                <div v-if="finalResult.outcomeStatus === 'forged' && finalResult.enchantState.appliedLayers.length" class="applied-box">
                  <div class="ab-hd">✨ 成品附魔一覽（共 {{ finalResult.enchantState.enchantLevel }} 層）：</div>
                  <div class="ab-list">
                    <span v-for="layer in finalResult.enchantState.appliedLayers" :key="layer.tier" class="ab-chip">
                      #{{ layer.tier }} {{ layer.label }}
                    </span>
                  </div>
                </div>

                <div v-if="finalResult.itemsGained.length" class="res-items">
                  <div class="ri-title">🎁 已收入行囊：</div>
                  <div class="ri-chips">
                    <span v-for="it in finalResult.itemsGained" :key="it.name" class="ri-chip">
                      ⚔️ {{ it.name }} ×{{ it.qty }}
                    </span>
                  </div>
                </div>
                <div v-else-if="finalResult.mode === 'practice' && finalResult.simulatedRarityName" class="res-items">
                  <div class="ri-title">🎯 演練模擬成品預估：</div>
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

            <!-- 已啟用鍛造專精總覽（讓玩家直觀看見所有鍛造生活技能都在工坊生效） -->
            <div v-if="skillProfile.activePerks.length && (phase === 'setup' || phase === 'heating' || phase === 'hammering')" class="perk-guide-card">
              <div class="tg-hd">✨ 已啟用鍛造專精（Lv.{{ skillProfile.forgingLevel }}）</div>
              <div class="pg-chips">
                <span v-for="pk in skillProfile.activePerks" :key="pk.id" class="pg-chip" :title="pk.effect">
                  <b>{{ pk.name }}</b>
                  <small>{{ pk.effect }}</small>
                </span>
              </div>
            </div>

            <!-- 規則速查卡（準備／燒鐵／打鐵階段常駐，簡潔 3 行一目瞭然） -->
            <div v-if="phase === 'setup' || phase === 'heating' || phase === 'hammering'" class="tier-guide-card">
              <div class="tg-hd">📜 鍛造三步速覽</div>
              <div class="tg-list">
                <div class="tg-row s"><b>① 一次燒鐵</b><span>5 段燒滿 100% 鎖定上限，滿火還繼續烤會慢慢掉上限</span></div>
                <div class="tg-row a"><b>② 長按慢敲</b><span>長按起錘鬆開落錘；按太短沒力掉上限；過打／死敲會斷</span></div>
                <div class="tg-row b"><b>③ 輔料附魔</b><span>輔料降 DC，最多 5 次；3 連敗或第 3 次起失敗炸爐</span></div>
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
  width: min(1220px, 98vw); height: min(820px, 95vh);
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
.sm-pill.perk-pill { border-color: rgba(142, 232, 168, 0.62); color: #c8f9d6; background: rgba(28, 76, 44, 0.52); }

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

.sm-main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.15fr 0.85fr; }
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
  width: 70px; height: 78px; border-radius: 8px; border: 2px solid #2b1d12; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; justify-content: center; font-weight: 800; color: #1d120a;
}
.fb-seg.active { border-color: #fff2a6; transform: translateY(-4px); }

/* 長按起錘蓄力槽 */
.sm-charge-hud {
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); width: min(470px, 92%);
  padding: 8px 14px; border-radius: 10px; pointer-events: none;
  background: rgba(18, 11, 7, 0.88); border: 1.5px solid rgba(224, 174, 88, 0.45);
  transition: border-color 0.12s, box-shadow 0.12s;
}
.sm-charge-hud.charging { border-color: #f49b38; }
.sm-charge-hud.full { border-color: #fff084; box-shadow: 0 0 22px rgba(255, 210, 76, 0.48); }
.ch-track {
  position: relative; height: 18px; border-radius: 999px; overflow: hidden;
  background: linear-gradient(90deg, rgba(164, 42, 34, 0.34) 0%, rgba(164, 42, 34, 0.34) 45%, rgba(224, 134, 38, 0.28) 45%, rgba(224, 134, 38, 0.28) 82%, rgba(255, 224, 102, 0.36) 82%, rgba(255, 224, 102, 0.36) 100%);
  border: 1px solid rgba(234, 184, 92, 0.38);
}
.ch-fill {
  height: 100%; border-radius: 999px; transition: width 0.03s linear;
}
.ch-fill.weak { background: linear-gradient(90deg, #b83226, #e65838); }
.ch-fill.good { background: linear-gradient(90deg, #d87a1c, #ffb842); }
.ch-fill.full { background: linear-gradient(90deg, #f5a623, #fff4a3); box-shadow: 0 0 14px rgba(255, 224, 96, 0.85); }
.ch-mark {
  position: absolute; top: 0; bottom: 0; width: 2px; background: rgba(255, 255, 255, 0.55);
}
.ch-mark.full-mark { background: rgba(255, 244, 154, 0.9); }
.ch-caption { display: flex; justify-content: space-between; align-items: center; margin-top: 5px; font-size: 11px; color: #edd7ad; gap: 8px; }
.ch-pct { color: #ffe678; font-size: 12px; white-space: nowrap; }
.rh-combo { color: #ffe470; text-shadow: 0 0 8px rgba(255, 196, 56, 0.7); white-space: nowrap; }

/* 即時浮條 */
.sm-hit-toast {
  position: absolute; left: 14px; right: 14px; bottom: 12px; padding: 9px 14px; border-radius: 10px;
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  background: rgba(20, 12, 8, 0.92); border: 1.5px solid rgba(232, 180, 86, 0.65);
  font-size: 12.5px; font-weight: 700; pointer-events: none; animation: sm-pop 0.2s ease-out;
}
.sm-hit-toast.q-perfect { border-color: #ffe36e; color: #fff6c2; box-shadow: 0 0 22px rgba(255, 186, 46, 0.35); }
.sm-hit-toast.q-good { border-color: #f29a3c; color: #ffdba8; }
.sm-hit-toast.q-weak { border-color: #a87b56; color: #d8c0a2; }
.sm-hit-toast.q-cold { border-color: #6b88ad; color: #bfd6f2; }
.sm-hit-toast.q-overstrike { border-color: #ff6e54; color: #ffd2c8; background: rgba(92, 22, 18, 0.94); }
.sm-hit-toast.q-broken { border-color: #ff4747; color: #ffe0e0; background: rgba(124, 16, 16, 0.96); box-shadow: 0 0 24px rgba(255, 56, 56, 0.55); }
.ht-spark { font-size: 11.5px; opacity: 0.95; white-space: nowrap; }
@keyframes sm-pop { from { transform: translateY(6px); opacity: 0.5; } to { transform: translateY(0); opacity: 1; } }

.sm-stage-tip {
  position: absolute; left: 14px; right: 14px; bottom: 12px; padding: 8px 13px; border-radius: 9px;
  background: rgba(18, 11, 7, 0.88); border: 1px solid rgba(232, 178, 88, 0.52);
  font-size: 12px; color: #f6dfb0; line-height: 1.45; pointer-events: none;
}

/* 底部 5 段儀表 */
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
.seg-card.ideal { border-color: rgba(128, 228, 152, 0.78); background: rgba(32, 64, 38, 0.42); }
.seg-card.over { border-color: #ff5c5c; background: rgba(128, 28, 24, 0.55); }
.seg-card.coldseg { opacity: 0.65; border-color: rgba(114, 134, 160, 0.45); }
.seg-card.selected { border-color: #fff08a; box-shadow: 0 0 0 2px rgba(255, 226, 112, 0.4); transform: translateY(-2px); }

.enc-slot { cursor: default; min-height: 58px; }
.enc-slot.danger { border-color: rgba(236, 98, 82, 0.45); }
.enc-slot.next { border-color: #ffd86b; box-shadow: 0 0 0 1.5px rgba(255, 214, 92, 0.35); }
.enc-slot.lit { border-color: #ffe270; background: linear-gradient(180deg, rgba(132, 76, 18, 0.65), rgba(66, 36, 10, 0.72)); }
.enc-slot.exploded { border-color: #ff4747; background: rgba(128, 22, 22, 0.75); }
.enc-slot-desc { font-size: 10.5px; color: #e8cfa4; line-height: 1.3; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

.sc-top { display: flex; justify-content: space-between; font-size: 11px; gap: 4px; }
.sc-band { font-size: 10px; color: #e2c693; white-space: nowrap; }
.sc-band.warn { color: #ff9c94; font-weight: 700; }
.sc-temp-track {
  position: relative; height: 8px; border-radius: 999px; overflow: hidden; background: rgba(10, 7, 5, 0.85);
}
.sc-cap-shadow {
  position: absolute; top: 0; bottom: 0; left: 0;
  background: rgba(255, 198, 92, 0.25); border-right: 1.5px solid rgba(255, 224, 130, 0.75);
}
.sc-temp-fill { position: relative; z-index: 1; height: 100%; border-radius: 999px; transition: width 0.08s linear; }
.sc-forge-dual { display: flex; justify-content: space-between; font-size: 10px; color: #ad9776; }
.sc-forge-dual .cur { color: #ff9a8a; font-weight: 700; }

/* 右側控制欄 */
.sm-ctrl-col { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.ctrl-card {
  display: flex; flex-direction: column; gap: 9px; padding: 12px 14px; border-radius: 11px;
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

.heat-gauge {
  padding: 10px 12px; border-radius: 9px; background: rgba(18, 11, 8, 0.92);
  border: 1px solid rgba(232, 140, 56, 0.42); display: flex; flex-direction: column; gap: 6px;
}
.hg-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 12.5px; }
.hg-top b { font-size: 20px; color: #ffae42; }
.hg-top b.ready { color: #9cf5b0; text-shadow: 0 0 12px rgba(126, 240, 152, 0.55); }
.hg-bar { height: 10px; border-radius: 999px; background: rgba(45, 25, 16, 0.9); overflow: hidden; }
.hg-fill { height: 100%; background: linear-gradient(90deg, #b82c12, #f57c1f, #ffe26a); transition: width 0.08s; }
.hg-meta { display: flex; justify-content: space-between; font-size: 11px; color: #cfb68d; }
.warn-txt { color: #ff9e92; font-weight: 700; }
.ok-txt { color: #9cf0b2; font-weight: 700; }

.offset-ctrl { display: flex; flex-direction: column; gap: 6px; }
.oc-label { display: flex; justify-content: space-between; font-size: 11.5px; color: #d4bd95; }
.oc-row { display: flex; align-items: center; gap: 8px; }
.oc-slider { flex: 1; accent-color: #f29d38; }

.bellows-meter { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: #cbb288; }
.bm-track { flex: 1; height: 7px; border-radius: 999px; background: rgba(34, 20, 12, 0.9); overflow: hidden; }
.bm-fill { height: 100%; background: linear-gradient(90deg, #e25a18, #ffd65c); transition: width 0.06s; }

/* 鐵砧統計 */
.anvil-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.as-box {
  padding: 7px 8px; border-radius: 8px; background: rgba(18, 12, 8, 0.9);
  border: 1px solid rgba(206, 160, 92, 0.3); display: flex; flex-direction: column; gap: 2px;
}
.as-box.danger { border-color: #ff645c; background: rgba(108, 22, 20, 0.55); }
.as-box span { font-size: 10.5px; color: #b8a07c; }
.as-box b { font-size: 15.5px; color: #ffe4a0; }
.as-box small { font-size: 10.5px; color: #ccb48c; }
.anvil-actions-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }

/* 警示條 */
.danger-banner {
  padding: 8px 10px; border-radius: 8px; font-size: 12px; font-weight: 800; line-height: 1.4;
  background: rgba(146, 26, 22, 0.72); border: 1.5px solid #ff645c; color: #ffe2de;
}
.warn-banner {
  padding: 7px 10px; border-radius: 8px; font-size: 11.5px; font-weight: 700; line-height: 1.4;
  background: rgba(128, 74, 18, 0.55); border: 1px solid #f0b24c; color: #ffebc4;
}
.safe-banner {
  padding: 7px 10px; border-radius: 8px; font-size: 11.5px; font-weight: 700; line-height: 1.4;
  background: rgba(34, 86, 52, 0.45); border: 1px solid rgba(114, 214, 142, 0.55); color: #c8f7d4;
}
.max-banner { background: rgba(146, 92, 18, 0.6); border-color: #ffe270; color: #fff5c8; text-align: center; }
.shield-banner {
  padding: 7px 10px; border-radius: 8px; font-size: 11.5px; font-weight: 800; line-height: 1.4;
  background: linear-gradient(90deg, rgba(132, 86, 18, 0.58), rgba(62, 42, 14, 0.65));
  border: 1.5px solid #ffd866; color: #fff2be;
}
.dc-perk { color: #ffe28a; font-weight: 700; }
.res-xp-box {
  padding: 7px 10px; border-radius: 8px; font-size: 11.5px; display: flex; flex-direction: column; gap: 4px;
  background: rgba(34, 24, 14, 0.85); border: 1px solid rgba(214, 170, 96, 0.42); color: #ebd5ab;
}
.res-xp-box.levelup { border-color: #ffe270; background: rgba(112, 68, 14, 0.48); color: #fff4c6; }
.rx-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.rx-milestone { color: #9df5b6; font-weight: 800; font-size: 11.5px; }
.perk-trigger-box {
  padding: 7px 10px; border-radius: 8px; background: rgba(26, 46, 32, 0.52);
  border: 1px solid rgba(118, 214, 148, 0.45); display: flex; flex-direction: column; gap: 5px;
}
.pt-chip {
  padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
  background: rgba(34, 82, 48, 0.72); border: 1px solid rgba(128, 224, 158, 0.6); color: #d4ffe0;
}
.perk-guide-card {
  padding: 8px 11px; border-radius: 10px; background: rgba(22, 30, 22, 0.72);
  border: 1px solid rgba(126, 212, 152, 0.36); display: flex; flex-direction: column; gap: 6px;
}
.pg-chips { display: flex; flex-direction: column; gap: 4px; }
.pg-chip {
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  padding: 3px 7px; border-radius: 6px; background: rgba(14, 22, 16, 0.75);
  font-size: 11px; color: #cdecd6;
}
.pg-chip b { color: #ffe588; white-space: nowrap; }
.pg-chip small { color: #b7d8c2; text-align: right; font-size: 10.5px; }

/* 階段 ③ 附魔面板 */
.grade-hero {
  display: flex; align-items: center; gap: 10px; padding: 9px 11px; border-radius: 10px;
  border: 1.5px solid rgba(232, 184, 92, 0.55); background: rgba(42, 24, 12, 0.72);
}
.grade-hero.g-S { border-color: #ffe270; background: linear-gradient(135deg, rgba(160, 82, 14, 0.62), rgba(64, 28, 8, 0.78)); }
.grade-hero.g-D { border-color: #d65a62; background: rgba(78, 22, 26, 0.65); }
.gh-badge {
  width: 40px; height: 40px; border-radius: 9px; display: grid; place-items: center;
  font-size: 22px; font-weight: 900; background: rgba(16, 10, 6, 0.85); color: #ffe682; border: 1.5px solid #f2c462;
}
.grade-hero h3 { margin: 0 0 2px; font-size: 14px; color: #fff0c2; }
.grade-hero p { margin: 0; font-size: 11.5px; color: #dec69e; }
.gh-score { margin-left: auto; font-size: 19px; font-weight: 900; color: #ffe582; white-space: nowrap; text-align: right; }
.gh-score span { display: block; font-size: 10px; font-weight: 600; color: #d6bd92; }

.fail-strip {
  display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-radius: 8px;
  background: rgba(18, 12, 8, 0.9); border: 1px solid rgba(214, 168, 92, 0.28); font-size: 11.5px;
}
.fs-label { color: #d8c29b; }
.fs-pips { display: flex; align-items: center; gap: 5px; }
.fs-pip {
  width: 11px; height: 11px; border-radius: 50%;
  background: rgba(68, 46, 32, 0.85); border: 1px solid rgba(214, 168, 92, 0.45);
}
.fs-pip.on { background: #ff4e42; border-color: #ffb8b0; box-shadow: 0 0 8px rgba(255, 78, 66, 0.85); }

.applied-box {
  padding: 7px 10px; border-radius: 8px; background: rgba(46, 30, 14, 0.65);
  border: 1px solid rgba(242, 198, 102, 0.42); display: flex; flex-direction: column; gap: 5px;
}
.ab-hd { font-size: 11.5px; font-weight: 800; color: #ffe294; }
.ab-list { display: flex; flex-wrap: wrap; gap: 5px; }
.ab-chip {
  padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
  background: rgba(128, 72, 18, 0.72); border: 1px solid rgba(244, 198, 104, 0.68); color: #fff5d4;
}

.aux-picker {
  display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-radius: 9px;
  background: rgba(18, 11, 8, 0.92); border: 1px solid rgba(214, 170, 96, 0.34);
}
.ap-hd { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; font-weight: 700; color: #f2d49a; }
.ap-clear {
  background: none; border: 1px solid rgba(214, 170, 96, 0.45); border-radius: 5px;
  color: #e8cfa0; font-size: 10.5px; padding: 1px 7px; cursor: pointer;
}
.ap-list { display: flex; flex-direction: column; gap: 5px; max-height: 158px; overflow-y: auto; padding-right: 2px; }
.ap-row {
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  padding: 5px 7px; border-radius: 7px; background: rgba(34, 22, 14, 0.88); border: 1px solid rgba(190, 148, 86, 0.24);
}
.ap-info { display: flex; flex-direction: column; min-width: 0; }
.ap-info b { font-size: 12px; color: #fae7c2; }
.ap-info small { font-size: 10.5px; color: #bba37d; }
.ap-qty { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.ap-qty span { min-width: 16px; text-align: center; font-weight: 800; color: #ffe488; font-size: 12.5px; }
.qty-btn {
  width: 24px; height: 24px; border-radius: 6px; cursor: pointer; font-weight: 900;
  background: rgba(66, 40, 20, 0.92); border: 1px solid rgba(226, 178, 92, 0.55); color: #fff0c8;
}
.qty-btn:disabled { opacity: 0.38; cursor: not-allowed; }
.ap-empty { font-size: 11.5px; color: #b59d78; padding: 6px 2px; }

.dc-preview-box {
  padding: 8px 10px; border-radius: 8px; background: rgba(24, 15, 10, 0.94);
  border: 1px solid rgba(234, 184, 92, 0.5); display: flex; flex-direction: column; gap: 4px;
}
.dc-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 12px; color: #e8cfa4; flex-wrap: wrap; }
.dc-row.sub { font-size: 11px; color: #bfa882; }
.dc-minus { color: #8be8a4; font-weight: 700; }
.dc-final { font-size: 14px; color: #ffe47a; }
.dc-rate { font-size: 12.5px; color: #ffd978; }
.dc-rate.high { color: #8af0a6; }
.dc-rate.low { color: #ff8e82; }

.enchant-btn-stack { display: flex; flex-direction: column; gap: 7px; }

/* 結果卡 */
.res-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.res-deg { padding: 4px 10px; border-radius: 999px; font-weight: 800; font-size: 12.5px; }
.res-deg.deg-crit { background: rgba(182, 106, 18, 0.78); color: #fff6c2; border: 1px solid #ffe066; }
.res-deg.deg-ok { background: rgba(46, 122, 68, 0.7); color: #cbffd6; border: 1px solid #7fe09a; }
.res-deg.deg-fumble { background: rgba(132, 34, 38, 0.78); color: #ffc8ce; border: 1px solid #e66c78; }
.res-grade { font-size: 12px; color: #e2c590; font-weight: 700; }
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
.sm-btn.big { padding: 11px 14px; font-size: 13.5px; }
.sm-btn.tiny { padding: 7px 9px; font-size: 11.5px; font-weight: 700; }
.sm-btn.gold { background: linear-gradient(180deg, #cb7c22, #8a440d); border-color: #f8ce72; }
.sm-btn.gold.pulse { box-shadow: 0 0 18px rgba(255, 198, 72, 0.55); }
.sm-btn.fire { background: linear-gradient(180deg, #d44a16, #872009); border-color: #ff9c54; }
.sm-btn.quench { background: linear-gradient(180deg, #286a88, #174056); border-color: #7ccbf0; color: #e8f8ff; }
.sm-btn.quench.ready { box-shadow: 0 0 18px rgba(116, 206, 248, 0.55); }
.sm-btn.sub { background: rgba(44, 30, 18, 0.92); border-color: rgba(206, 162, 92, 0.42); color: #ecd8b2; }

.tier-guide-card {
  padding: 9px 11px; border-radius: 10px; background: rgba(22, 14, 9, 0.88);
  border: 1px solid rgba(206, 162, 92, 0.28); display: flex; flex-direction: column; gap: 5px;
}
.tg-hd { font-size: 12px; font-weight: 800; color: #f4d694; }
.tg-list { display: flex; flex-direction: column; gap: 4px; font-size: 11px; }
.tg-row { display: flex; justify-content: space-between; gap: 8px; padding: 3px 6px; border-radius: 5px; background: rgba(14, 9, 6, 0.72); color: #d6c09a; }
.tg-row b { white-space: nowrap; }
.tg-row span { text-align: right; }
.tg-row.s b { color: #ffe36e; }
.tg-row.a b { color: #f6b766; }
.tg-row.b b { color: #a7e4b6; }

@media (max-width: 860px) {
  .sm-main { grid-template-columns: 1fr; }
  .sm-canvas-wrap { min-height: 230px; }
}
</style>

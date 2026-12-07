<script setup lang="ts">
// 20 面骰（D20）投擲動畫疊層：
// 1) 攻擊對抗（命中 vs 迴避）：左右雙大骰分步對決（左側固定我方、右側固定敵方），先投命中骰定格，再投閃避骰定格揭曉勝負。
// 2) 非對抗檢定（豁免／普通 DC）：單顆大 D20 滾動定格。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { playDiceLand, playDiceRoll, playDiceStepLand } from '@/fx/combatSfx'

export interface DiceRollCue {
  id: number
  actorName: string
  /** 行動者所屬陣營：我方永遠在左側、敵方永遠在右側 */
  actorSide?: 'party' | 'enemy'
  actionName: string
  /** 真實自然骰面（1~20） */
  natural: number
  /** 加值後總點數 */
  total: number
  /** 對抗目標值（迴避／DC） */
  dc?: number
  dcName?: string
  /** 防守方閃避骰的真實自然骰面（1~20）；有值時啟用雙大骰分步對決 */
  evadeNatural?: number
  /** 防守方因暈眩無法擲閃避骰（迴避固定為 0） */
  evadeStunned?: boolean
  result: 'critical' | 'success' | 'partial' | 'fail' | 'fumble' | 'none'
  save?: boolean
  /** 是否為友方誤傷檢定 */
  friendlyFire?: boolean
  targetName?: string
}

type OpposedPhase = 'idle' | 'rolling_hit' | 'hit_landed' | 'rolling_evade' | 'landed'
type DieSlotState = 'waiting' | 'rolling' | 'landed' | 'stunned'

interface OpposedDieSlot {
  role: 'hit' | 'evade'
  sideTag: string
  whoName: string
  natural: number
  modDelta: number
  total: number
  state: DieSlotState
  shownNum: string
  winner: boolean
  loser: boolean
  stunned: boolean
}

const props = withDefaults(defineProps<{
  cue: DiceRollCue | null
  speed?: 1 | 2
}>(), { speed: 1 })

const emit = defineEmits<{
  landed: [id: number]
  done: [id: number]
}>()

const shownHitNum = ref(20)
const shownEvadeNum = ref(10)
const phase = ref<OpposedPhase>('idle')
let timers: ReturnType<typeof setTimeout>[] = []
let rollIv: ReturnType<typeof setInterval> | null = null

const isOpposed = computed(() => {
  const c = props.cue
  if (!c || c.save || c.dc === undefined || c.dcName !== '迴避') return false
  return c.evadeNatural !== undefined || !!c.evadeStunned
})

const attackOnLeft = computed(() => props.cue?.actorSide !== 'enemy')

function clearAll() {
  for (const t of timers) clearTimeout(t)
  timers = []
  if (rollIv) { clearInterval(rollIv); rollIv = null }
}

onBeforeUnmount(clearAll)

watch(
  () => props.cue?.id,
  () => {
    clearAll()
    const c = props.cue
    if (!c) {
      phase.value = 'idle'
      return
    }
    const spd: 1 | 2 = props.speed === 2 ? 2 : 1
    const tickMs = spd === 1 ? 68 : 48
    const opposed = !c.save && c.dc !== undefined && c.dcName === '迴避' && (c.evadeNatural !== undefined || !!c.evadeStunned)

    if (!opposed) {
      // 單骰檢定（豁免／普通 DC）
      const rollMs = spd === 1 ? 780 : 390
      const holdMs = spd === 1
        ? (c.result === 'critical' || c.result === 'fumble' ? 1280 : 1020)
        : (c.result === 'critical' || c.result === 'fumble' ? 620 : 480)

      phase.value = 'rolling_hit'
      shownHitNum.value = Math.floor(Math.random() * 20) + 1
      playDiceRoll(spd, 'hit')

      rollIv = setInterval(() => {
        shownHitNum.value = Math.floor(Math.random() * 20) + 1
      }, tickMs)

      timers.push(setTimeout(() => {
        if (rollIv) { clearInterval(rollIv); rollIv = null }
        shownHitNum.value = c.natural
        phase.value = 'landed'
        playDiceLand(c.result)
        emit('landed', c.id)
      }, rollMs))

      timers.push(setTimeout(() => {
        emit('done', c.id)
      }, rollMs + holdMs))
      return
    }

    // 雙大骰分步對決：先投命中骰 → 定格停頓 → 再投閃避骰 → 定格揭曉勝負
    const hitRollMs = spd === 1 ? 580 : 300
    const gapMs = spd === 1 ? 240 : 120
    const evadeRollMs = c.evadeStunned ? 0 : (spd === 1 ? 560 : 290)
    const holdMs = spd === 1
      ? (c.result === 'critical' || c.result === 'fumble' ? 1250 : 1020)
      : (c.result === 'critical' || c.result === 'fumble' ? 620 : 500)

    phase.value = 'rolling_hit'
    shownHitNum.value = Math.floor(Math.random() * 20) + 1
    shownEvadeNum.value = c.evadeStunned ? 0 : Math.floor(Math.random() * 20) + 1
    playDiceRoll(spd, 'hit')

    rollIv = setInterval(() => {
      shownHitNum.value = Math.floor(Math.random() * 20) + 1
    }, tickMs)

    if (c.evadeStunned) {
      // 目標暈眩（無閃避骰）：命中骰落定後直接揭曉結果
      timers.push(setTimeout(() => {
        if (rollIv) { clearInterval(rollIv); rollIv = null }
        shownHitNum.value = c.natural
        shownEvadeNum.value = 0
        phase.value = 'landed'
        playDiceLand(c.result)
        emit('landed', c.id)
      }, hitRollMs))

      timers.push(setTimeout(() => {
        emit('done', c.id)
      }, hitRollMs + holdMs))
      return
    }

    // 階段 1 結束：命中骰定格
    timers.push(setTimeout(() => {
      if (rollIv) { clearInterval(rollIv); rollIv = null }
      shownHitNum.value = c.natural
      phase.value = 'hit_landed'
      playDiceStepLand(c.result === 'critical' ? 'critical' : c.result === 'fumble' ? 'fumble' : 'hit')
    }, hitRollMs))

    // 階段 2 開始：輪到防守方投擲閃避骰
    const evadeStartAt = hitRollMs + gapMs
    timers.push(setTimeout(() => {
      phase.value = 'rolling_evade'
      shownEvadeNum.value = Math.floor(Math.random() * 20) + 1
      playDiceRoll(spd, 'evade')
      rollIv = setInterval(() => {
        shownEvadeNum.value = Math.floor(Math.random() * 20) + 1
      }, tickMs)
    }, evadeStartAt))

    // 階段 3：閃避骰定格並揭曉勝負
    const finalLandAt = evadeStartAt + evadeRollMs
    timers.push(setTimeout(() => {
      if (rollIv) { clearInterval(rollIv); rollIv = null }
      shownEvadeNum.value = c.evadeNatural ?? 0
      phase.value = 'landed'
      playDiceLand(c.result)
      emit('landed', c.id)
    }, finalLandAt))

    timers.push(setTimeout(() => {
      emit('done', c.id)
    }, finalLandAt + holdMs))
  },
  { immediate: true },
)

const modDelta = computed(() => (props.cue ? props.cue.total - props.cue.natural : 0))

const hitWon = computed(() => {
  const r = props.cue?.result
  return r === 'critical' || r === 'success'
})

function buildHitSlot(c: DiceRollCue): OpposedDieSlot {
  const isLanded = phase.value === 'hit_landed' || phase.value === 'rolling_evade' || phase.value === 'landed'
  const state: DieSlotState = phase.value === 'rolling_hit' ? 'rolling' : isLanded ? 'landed' : 'waiting'
  const sidePrefix = c.actorSide === 'enemy' ? '敵方' : '我方'
  return {
    role: 'hit',
    sideTag: `${sidePrefix}・命中骰`,
    whoName: c.actorName,
    natural: c.natural,
    modDelta: c.total - c.natural,
    total: c.total,
    state,
    shownNum: state === 'rolling' ? String(shownHitNum.value) : state === 'landed' ? String(c.natural) : '?',
    winner: phase.value === 'landed' && hitWon.value,
    loser: phase.value === 'landed' && !hitWon.value,
    stunned: false,
  }
}

function buildEvadeSlot(c: DiceRollCue): OpposedDieSlot {
  const defSidePrefix = c.friendlyFire ? '隊友' : c.actorSide === 'enemy' ? '我方' : '敵方'
  const whoName = c.targetName || (c.actorSide === 'enemy' ? '我方目標' : '敵方目標')
  if (c.evadeStunned) {
    return {
      role: 'evade',
      sideTag: `${defSidePrefix}・閃避骰`,
      whoName,
      natural: 0,
      modDelta: 0,
      total: 0,
      state: 'stunned',
      shownNum: '0',
      winner: false,
      loser: phase.value === 'landed',
      stunned: true,
    }
  }
  const nat = c.evadeNatural ?? 0
  const total = c.dc ?? nat
  const state: DieSlotState = phase.value === 'rolling_evade'
    ? 'rolling'
    : phase.value === 'landed'
      ? 'landed'
      : 'waiting'
  return {
    role: 'evade',
    sideTag: `${defSidePrefix}・閃避骰`,
    whoName,
    natural: nat,
    modDelta: total - nat,
    total,
    state,
    shownNum: state === 'rolling' ? String(shownEvadeNum.value) : state === 'landed' ? String(nat) : '?',
    winner: phase.value === 'landed' && !hitWon.value,
    loser: phase.value === 'landed' && hitWon.value,
    stunned: false,
  }
}

const opposedSlots = computed<{ left: OpposedDieSlot; right: OpposedDieSlot } | null>(() => {
  const c = props.cue
  if (!c || !isOpposed.value) return null
  const hit = buildHitSlot(c)
  const evade = buildEvadeSlot(c)
  return attackOnLeft.value ? { left: hit, right: evade } : { left: evade, right: hit }
})

const resultLabel = computed(() => {
  const c = props.cue
  if (!c) return ''
  if (c.friendlyFire) {
    if (c.save) return c.result === 'fail' ? '閃避誤傷！' : '⚠ 友方傷害！'
    return c.result === 'fail' || c.result === 'fumble' ? '閃避誤傷！' : '⚠ 友方傷害！'
  }
  if (c.result === 'critical') return '幸運一擊！'
  if (c.result === 'fumble') return '大失誤！'
  if (c.save) return c.result === 'fail' ? '豁免成功' : '豁免失敗'
  if (c.result === 'success') return '命中！'
  return isOpposed.value ? '閃避成功！' : '失手'
})

const phaseHint = computed(() => {
  if (phase.value === 'rolling_hit') return '擲出命中骰…'
  if (phase.value === 'hit_landed') return '命中定格・即將擲閃避'
  if (phase.value === 'rolling_evade') return '擲出閃避骰…'
  return resultLabel.value
})
</script>

<template>
  <Transition name="d20-pop">
    <div
      v-if="cue"
      class="d20-stage"
      :class="[
        phase === 'landed' ? 'landed' : 'rolling',
        `phase-${phase}`,
        `res-${cue.result}`,
        { ff: cue.friendlyFire, opposed: isOpposed },
      ]"
      :style="{ '--roll-dur': speed === 2 ? '0.30s' : '0.58s' }"
      aria-live="polite"
    >
      <!-- 雙大骰分步對決面板（左：我方 ｜ 右：敵方） -->
      <div v-if="isOpposed && opposedSlots" class="d20-card opposed-card">
        <div v-if="cue.friendlyFire" class="ff-banner">⚠ 友方傷害檢定<template v-if="cue.targetName">（隊友：{{ cue.targetName }}）</template></div>
        <div class="d20-caption">
          <span class="who">{{ cue.actorName }}</span>
          <span class="sep">·</span>
          <span class="act">{{ cue.actionName }}</span>
          <template v-if="cue.targetName">
            <span class="sep">→</span>
            <span class="tgt">{{ cue.targetName }}</span>
          </template>
        </div>

        <div class="opposed-arena">
          <!-- 左側：我方大骰（我方進攻=命中骰；敵方進攻=我方閃避骰） -->
          <div
            v-for="(slot, posKey) in { left: opposedSlots.left, right: opposedSlots.right }"
            :key="posKey"
            class="die-col"
            :class="[
              `col-${posKey}`,
              `role-${slot.role}`,
              `state-${slot.state}`,
              { winner: slot.winner, loser: slot.loser },
            ]"
          >
            <div class="slot-head">
              <span class="role-badge" :class="`is-${slot.role}`">{{ slot.sideTag }}</span>
              <span class="slot-who">{{ slot.whoName }}</span>
            </div>

            <div class="die-wrap big" :class="[`state-${slot.state}`, `role-${slot.role}`]">
              <svg class="d20-svg big" viewBox="0 0 120 120" aria-hidden="true">
                <defs>
                  <linearGradient :id="`d20Top-${posKey}-${slot.role}`" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" :stop-color="slot.role === 'hit' ? '#683024' : '#264964'" />
                    <stop offset="100%" :stop-color="slot.role === 'hit' ? '#2c1512' : '#132130'" />
                  </linearGradient>
                  <linearGradient :id="`d20Main-${posKey}-${slot.role}`" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" :stop-color="slot.role === 'hit' ? '#4a211a' : '#1d364d'" />
                    <stop offset="100%" :stop-color="slot.role === 'hit' ? '#210f0d' : '#0e1924'" />
                  </linearGradient>
                  <linearGradient :id="`d20Edge-${posKey}-${slot.role}`" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" :stop-color="slot.role === 'hit' ? '#ffe89c' : '#c6ecff'" />
                    <stop offset="50%" :stop-color="slot.role === 'hit' ? '#d99a38' : '#6cb4de'" />
                    <stop offset="100%" :stop-color="slot.role === 'hit' ? '#8a5514' : '#35668c'" />
                  </linearGradient>
                </defs>
                <polygon
                  class="outer"
                  points="60,6 108,33 108,87 60,114 12,87 12,33"
                  :fill="`url(#d20Top-${posKey}-${slot.role})`"
                  :stroke="`url(#d20Edge-${posKey}-${slot.role})`"
                  stroke-width="3"
                />
                <polygon
                  points="60,22 94,79 26,79"
                  :fill="`url(#d20Main-${posKey}-${slot.role})`"
                  :stroke="`url(#d20Edge-${posKey}-${slot.role})`"
                  stroke-width="2"
                />
                <line x1="60" y1="6" x2="60" y2="22" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.8" />
                <line x1="108" y1="33" x2="60" y2="22" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.5" opacity="0.85" />
                <line x1="12" y1="33" x2="60" y2="22" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.5" opacity="0.85" />
                <line x1="108" y1="33" x2="94" y2="79" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.5" opacity="0.85" />
                <line x1="12" y1="33" x2="26" y2="79" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.5" opacity="0.85" />
                <line x1="108" y1="87" x2="94" y2="79" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.8" />
                <line x1="12" y1="87" x2="26" y2="79" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.8" />
                <line x1="60" y1="114" x2="94" y2="79" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.5" opacity="0.85" />
                <line x1="60" y1="114" x2="26" y2="79" :stroke="`url(#d20Edge-${posKey}-${slot.role})`" stroke-width="1.5" opacity="0.85" />
              </svg>
              <span class="die-num big" :class="{ muted: slot.state === 'waiting' || slot.stunned }">{{ slot.shownNum }}</span>
            </div>

            <div class="slot-math">
              <template v-if="slot.stunned">
                <span class="slot-status">暈眩・無法閃避 (0)</span>
              </template>
              <template v-else-if="slot.state === 'landed'">
                <span class="nat">{{ slot.natural }}</span>
                <span v-if="slot.modDelta !== 0" class="mod">{{ slot.modDelta > 0 ? `+${slot.modDelta}` : slot.modDelta }}</span>
                <span class="eq">= <strong>{{ slot.total }}</strong></span>
              </template>
              <template v-else-if="slot.state === 'rolling'">
                <span class="slot-status rolling-txt">滾動中…</span>
              </template>
              <template v-else>
                <span class="slot-status">待擲閃避</span>
              </template>
            </div>
          </div>

          <!-- 中間對決分隔（VS + 階段提示／最終勝負結果） -->
          <div class="vs-center">
            <span class="vs-emblem" :class="{ active: phase === 'landed' }">VS</span>
            <div v-if="phase === 'landed'" class="verdict opposed-verdict">{{ resultLabel }}</div>
            <div v-else class="phase-step">{{ phaseHint }}</div>
          </div>
        </div>
      </div>

      <!-- 單骰檢定面板（法術豁免／一般 DC） -->
      <div v-else class="d20-card">
        <div v-if="cue.friendlyFire" class="ff-banner">⚠ 友方傷害檢定<template v-if="cue.targetName">（隊友：{{ cue.targetName }}）</template></div>
        <div class="d20-caption">
          <span class="who">{{ cue.actorName }}</span>
          <span class="sep">·</span>
          <span class="act">{{ cue.actionName }}</span>
        </div>

        <div class="d20-body">
          <div class="die-wrap">
            <svg class="d20-svg" viewBox="0 0 120 120" aria-hidden="true">
              <defs>
                <linearGradient id="d20FaceTop" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#544438" />
                  <stop offset="100%" stop-color="#291f1a" />
                </linearGradient>
                <linearGradient id="d20FaceMain" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#3c2f26" />
                  <stop offset="100%" stop-color="#1d1512" />
                </linearGradient>
                <linearGradient id="d20Gold" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#ffe799" />
                  <stop offset="50%" stop-color="#d49d3b" />
                  <stop offset="100%" stop-color="#8a5c18" />
                </linearGradient>
              </defs>
              <polygon class="outer" points="60,6 108,33 108,87 60,114 12,87 12,33" fill="url(#d20FaceTop)" stroke="url(#d20Gold)" stroke-width="3" />
              <polygon points="60,22 94,79 26,79" fill="url(#d20FaceMain)" stroke="url(#d20Gold)" stroke-width="2" />
              <line x1="60" y1="6" x2="60" y2="22" stroke="url(#d20Gold)" stroke-width="1.8" />
              <line x1="108" y1="33" x2="60" y2="22" stroke="url(#d20Gold)" stroke-width="1.5" opacity="0.85" />
              <line x1="12" y1="33" x2="60" y2="22" stroke="url(#d20Gold)" stroke-width="1.5" opacity="0.85" />
              <line x1="108" y1="33" x2="94" y2="79" stroke="url(#d20Gold)" stroke-width="1.5" opacity="0.85" />
              <line x1="12" y1="33" x2="26" y2="79" stroke="url(#d20Gold)" stroke-width="1.5" opacity="0.85" />
              <line x1="108" y1="87" x2="94" y2="79" stroke="url(#d20Gold)" stroke-width="1.8" />
              <line x1="12" y1="87" x2="26" y2="79" stroke="url(#d20Gold)" stroke-width="1.8" />
              <line x1="60" y1="114" x2="94" y2="79" stroke="url(#d20Gold)" stroke-width="1.5" opacity="0.85" />
              <line x1="60" y1="114" x2="26" y2="79" stroke="url(#d20Gold)" stroke-width="1.5" opacity="0.85" />
            </svg>
            <span class="die-num">{{ shownHitNum }}</span>
          </div>

          <div class="d20-math" :class="{ show: phase === 'landed' }">
            <div class="formula">
              <span class="nat">{{ cue.natural }}</span>
              <span v-if="modDelta !== 0" class="mod">{{ modDelta > 0 ? `+${modDelta}` : modDelta }}</span>
              <span class="eq">= <strong>{{ cue.total }}</strong></span>
              <span v-if="cue.dc !== undefined" class="vs">vs {{ cue.dcName || 'DC' }} {{ cue.dc }}</span>
            </div>
            <div class="verdict">{{ resultLabel }}</div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.d20-stage {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.d20-card {
  display: grid;
  gap: 8px;
  padding: 12px 20px 14px;
  border-radius: 12px;
  background: radial-gradient(circle at 50% 35%, #2b211bf4, #120d0bec);
  border: 1.5px solid #e0b35c88;
  box-shadow: 0 14px 36px #000c, inset 0 0 20px #f0c25922;
  backdrop-filter: blur(4px);
}

.opposed-card {
  min-width: 392px;
  padding: 12px 22px 15px;
}

.d20-stage.ff .d20-card {
  border-color: #ff6e42;
  box-shadow: 0 0 24px #ff552288, 0 12px 34px #000c;
}
.ff-banner {
  text-align: center;
  padding: 2px 8px;
  border-radius: 4px;
  background: linear-gradient(90deg, #5e170e, #7c2414, #5e170e);
  border: 1px solid #ff7a52;
  color: #ffe08a;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.04em;
}
.d20-stage.ff.res-success .verdict,
.d20-stage.ff.res-critical .verdict {
  color: #ff8266;
  text-shadow: 0 0 10px #ff442299;
}
.d20-stage.ff.res-fail .verdict {
  color: #8cf2a8;
}

.d20-stage.landed.res-critical .d20-card {
  border-color: #ffe066;
  box-shadow: 0 0 30px #ffd23faa, 0 12px 32px #000c;
}
.d20-stage.landed.res-fumble .d20-card {
  border-color: #e65045;
  box-shadow: 0 0 26px #e6504599, 0 12px 32px #000c;
}

.d20-caption {
  text-align: center;
  font-size: 13px;
  color: #e7d8be;
  letter-spacing: 0.04em;
}
.d20-caption .who { color: #ffd983; font-weight: 700; }
.d20-caption .tgt { color: #a7dbff; font-weight: 700; }
.d20-caption .sep { margin: 0 5px; opacity: 0.52; }

/* 雙大骰分步對決區（左：我方 ｜ 中：VS ｜ 右：敵方） */
.opposed-arena {
  display: grid;
  grid-template-columns: minmax(126px, 1fr) minmax(94px, auto) minmax(126px, 1fr);
  align-items: center;
  gap: 10px;
}
.col-left { grid-column: 1; grid-row: 1; }
.vs-center { grid-column: 2; grid-row: 1; }
.col-right { grid-column: 3; grid-row: 1; }

.die-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 4px;
  border-radius: 10px;
  transition: opacity 0.22s ease, transform 0.22s ease, background 0.22s ease;
}
.die-col.state-waiting {
  opacity: 0.52;
}
.die-col.state-stunned {
  opacity: 0.56;
  filter: grayscale(0.7);
}
.die-col.loser {
  opacity: 0.58;
  transform: scale(0.95);
}
.die-col.winner.role-hit {
  background: radial-gradient(circle at 50% 48%, rgba(242, 184, 72, 0.22), transparent 72%);
}
.die-col.winner.role-evade {
  background: radial-gradient(circle at 50% 48%, rgba(108, 198, 255, 0.22), transparent 72%);
}

.slot-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.role-badge {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.06em;
  padding: 1px 7px;
  border-radius: 999px;
  white-space: nowrap;
}
.role-badge.is-hit {
  background: rgba(186, 56, 36, 0.28);
  border: 1px solid rgba(244, 178, 84, 0.55);
  color: #ffd988;
}
.role-badge.is-evade {
  background: rgba(36, 98, 152, 0.32);
  border: 1px solid rgba(118, 196, 242, 0.55);
  color: #bce6ff;
}
.slot-who {
  font-size: 12px;
  font-weight: 700;
  color: #efe2c8;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot-math {
  min-height: 22px;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 4px;
  font-size: 13px;
  color: #dfd3bc;
  white-space: nowrap;
}
.slot-math .nat { color: #ffd980; font-weight: 800; }
.die-col.role-evade .slot-math .nat { color: #9cd9ff; }
.slot-math .mod { color: #9cd4ff; font-weight: 600; }
.slot-math strong { font-size: 18px; color: #fff6e5; }
.slot-status {
  font-size: 11px;
  color: #aa9b84;
  letter-spacing: 0.04em;
}
.slot-status.rolling-txt {
  color: #f6d37e;
  font-weight: 700;
}

.vs-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 90px;
}
.vs-emblem {
  font-family: "Georgia", "Noto Serif TC", serif;
  font-size: 17px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.12em;
  color: #b79c70;
  text-shadow: 0 2px 6px #000;
  transition: transform 0.2s ease, color 0.2s ease;
}
.vs-emblem.active {
  color: #ffd97a;
  transform: scale(1.12);
}
.phase-step {
  font-size: 11px;
  color: #cab99b;
  text-align: center;
  white-space: nowrap;
}
.opposed-verdict {
  margin-top: 0;
  text-align: center;
  font-size: 16px;
  white-space: nowrap;
}

/* 單骰與雙骰共用多面體造型 */
.d20-body {
  display: flex;
  align-items: center;
  gap: 14px;
}

.die-wrap {
  position: relative;
  width: 74px;
  height: 74px;
  display: grid;
  place-items: center;
}
.die-wrap.big {
  width: 86px;
  height: 86px;
}

.d20-svg {
  width: 74px;
  height: 74px;
  filter: drop-shadow(0 4px 8px #000a);
}
.d20-svg.big {
  width: 86px;
  height: 86px;
}

.die-col.winner.role-hit .d20-svg {
  filter: drop-shadow(0 0 12px rgba(255, 208, 86, 0.85)) drop-shadow(0 4px 8px #000a);
}
.die-col.winner.role-evade .d20-svg {
  filter: drop-shadow(0 0 12px rgba(108, 202, 255, 0.85)) drop-shadow(0 4px 8px #000a);
}

/* 單骰滾動／定格 */
.d20-stage:not(.opposed).rolling .die-wrap {
  animation: d20-tumble var(--roll-dur, 0.78s) cubic-bezier(0.22, 0.85, 0.36, 1) forwards;
}
.d20-stage:not(.opposed).landed .die-wrap {
  animation: d20-settle 0.24s cubic-bezier(0.2, 1.4, 0.4, 1) forwards;
}

/* 雙骰獨立滾動／定格（先投命中，再投閃避） */
.die-wrap.big.state-rolling {
  animation: d20-tumble-inplace var(--roll-dur, 0.58s) cubic-bezier(0.22, 0.85, 0.36, 1) forwards;
}
.die-wrap.big.state-landed {
  animation: d20-settle 0.24s cubic-bezier(0.2, 1.4, 0.4, 1) forwards;
}

.die-num {
  position: absolute;
  font-size: 24px;
  font-weight: 900;
  color: #fff6dc;
  text-shadow: 0 2px 5px #000d, 0 0 8px #e8b54c55;
  transform: translateY(4px);
}
.die-num.big {
  font-size: 28px;
  transform: translateY(5px);
}
.die-num.muted {
  opacity: 0.48;
}
.d20-stage.landed.res-critical .role-hit .die-num,
.d20-stage:not(.opposed).landed.res-critical .die-num {
  color: #ffe36e;
  text-shadow: 0 0 12px #ffcf33, 0 2px 4px #000;
}
.d20-stage.landed.res-fumble .role-hit .die-num,
.d20-stage:not(.opposed).landed.res-fumble .die-num {
  color: #ff7a70;
}
.die-col.winner.role-evade .die-num {
  color: #bdf0ff;
  text-shadow: 0 0 12px rgba(108, 210, 255, 0.9), 0 2px 4px #000;
}

.d20-math {
  min-width: 130px;
  opacity: 0;
  transform: translateX(-6px);
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.d20-math.show {
  opacity: 1;
  transform: translateX(0);
}
.formula {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 13px;
  color: #dfd3bc;
  flex-wrap: wrap;
}
.formula .nat { color: #ffd980; font-weight: 700; }
.formula .mod { color: #9cd4ff; }
.formula strong { font-size: 17px; color: #fff6e5; }
.formula .vs { font-size: 12px; color: #b8aa94; margin-left: 2px; }

.verdict {
  margin-top: 4px;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #89f0a4;
}
.d20-stage.res-critical .verdict { color: #ffe066; text-shadow: 0 0 10px #ffd03888; }
.d20-stage.res-fail .verdict { color: #9cd9ff; text-shadow: 0 0 8px rgba(108, 198, 255, 0.45); }
.d20-stage.res-fumble .verdict { color: #ff776b; }

@keyframes d20-tumble {
  0%   { transform: translate(-42px, -24px) rotate(-320deg) scale(0.55); }
  45%  { transform: translate(12px, 6px) rotate(-110deg) scale(1.12); }
  78%  { transform: translate(-4px, -3px) rotate(18deg) scale(0.96); }
  100% { transform: translate(0, 0) rotate(0deg) scale(1); }
}

@keyframes d20-tumble-inplace {
  0%   { transform: translateY(-18px) rotate(-300deg) scale(0.62); }
  50%  { transform: translateY(5px) rotate(-95deg) scale(1.1); }
  80%  { transform: translateY(-2px) rotate(14deg) scale(0.97); }
  100% { transform: translateY(0) rotate(0deg) scale(1); }
}

@keyframes d20-settle {
  0%   { transform: scale(1.24); }
  100% { transform: scale(1); }
}

.d20-pop-enter-active { transition: opacity 0.14s ease, transform 0.16s ease; }
.d20-pop-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.d20-pop-enter-from { opacity: 0; transform: scale(0.88); }
.d20-pop-leave-to { opacity: 0; transform: scale(0.92) translateY(-8px); }
</style>

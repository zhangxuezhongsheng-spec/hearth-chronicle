<script setup lang="ts">
import { computed } from 'vue'
import { MODE_NAME } from '@/engine/travel'
import type { RoadJourneySnapshot } from '@/engine/road'

const props = defineProps<{
  journey: RoadJourneySnapshot | null
  speedMode: 1 | 2
  paused: boolean
  slowingForEvent: boolean
  followingCamera: boolean
  ambientActivity?: string
  ambientKey?: number
}>()

const emit = defineEmits<{
  toggleSpeed: []
  togglePause: []
  refocus: []
}>()

const elapsedDays = computed(() => Math.floor((props.journey?.elapsedHours ?? 0) / 24))
const elapsedRemHours = computed(() => Math.floor((props.journey?.elapsedHours ?? 0) % 24))
const progressRatio = computed(() => Math.max(0, Math.min(1, props.journey?.overallRatio ?? 0)))
const progressPct = computed(() => Math.round(progressRatio.value * 100))

/** 24 小時制刻度盤指針旋轉角（0 點在正下方 180°，12 點正午在正上方 0°，符合《天國：拯救》日晷直覺！） */
const handDeg = computed(() => {
  const h = props.journey?.currentWorldHour ?? 12
  return ((h - 12) / 24) * 360
})

const dayPartLabel = computed(() => {
  const h = props.journey?.currentWorldHour ?? 12
  if (h >= 5 && h < 8) return '晨曦'
  if (h >= 8 && h < 16) return '白晝'
  if (h >= 16 && h < 19.5) return '黃昏'
  return '深夜'
})

const clockTimeText = computed(() => {
  const raw = props.journey?.currentWorldHour ?? 12
  const hh = Math.floor(raw) % 24
  const mm = Math.floor((raw - Math.floor(raw)) * 60)
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
})

const modeLabel = computed(() => {
  if (!props.journey) return ''
  return MODE_NAME[props.journey.legMode] ?? '旅途'
})

const ticks = Array.from({ length: 24 }, (_, i) => ({
  idx: i,
  deg: i * 15,
  major: i % 6 === 0,
}))
</script>

<template>
  <Transition name="wc3-top-drop">
    <div
      v-if="journey && journey.onWorldMap"
      class="wc3-clock-anchor wc3-travel-panel"
      role="status"
      aria-live="polite"
      @pointerdown.stop
      @mousedown.stop
      @wheel.stop
    >
      <!-- 頂部兩側短鍛鐵吊耳（《魔獸爭霸3》機械滑降落鎖結構） -->
      <div class="wc3-hangers" aria-hidden="true">
        <span class="hanger left" />
        <span class="hanger right" />
      </div>

      <div class="wc3-clock-plaquette" :class="{ 'is-alert': slowingForEvent }">
        <span class="rivet tl" aria-hidden="true" />
        <span class="rivet tr" aria-hidden="true" />
        <span class="rivet bl" aria-hidden="true" />
        <span class="rivet br" aria-hidden="true" />

        <!-- 左側：24 小時機械日晷刻度鐘 -->
        <div class="dial-wrap" :title="`當前時刻 ${clockTimeText}（${dayPartLabel}）`">
          <svg viewBox="0 0 84 84" class="clock-svg">
            <!-- 白晝上半弧與黑夜下半弧 -->
            <circle cx="42" cy="42" r="38" fill="#17130f" stroke="#7d633a" stroke-width="2" />
            <path d="M 8 42 A 34 34 0 0 1 76 42" fill="none" stroke="rgba(216, 178, 104, 0.24)" stroke-width="5" />
            <path d="M 76 42 A 34 34 0 0 1 8 42" fill="none" stroke="rgba(76, 108, 148, 0.26)" stroke-width="5" />

            <!-- 正午太陽與子夜弦月微標 -->
            <circle cx="42" cy="13" r="2.8" fill="#d9b166" />
            <path d="M 43.5 68.5 A 3.2 3.2 0 1 1 40.2 72.8 A 2.6 2.6 0 1 0 43.5 68.5 Z" fill="#89a8cc" />

            <!-- 24 道精細銅刻度 -->
            <g v-for="t in ticks" :key="t.idx" :transform="`rotate(${t.deg} 42 42)`">
              <line
                x1="42"
                :y1="t.major ? 5.5 : 6.5"
                x2="42"
                :y2="t.major ? 11.5 : 9.5"
                :stroke="t.major ? '#cbb07a' : '#786649'"
                :stroke-width="t.major ? 1.6 : 1"
              />
            </g>

            <!-- 轉動古銅指針 -->
            <g :transform="`rotate(${handDeg} 42 42)`">
              <line x1="42" y1="47" x2="42" y2="14" stroke="#e5c47f" stroke-width="2.1" stroke-linecap="round" />
              <polygon points="42,10 39.4,17 44.6,17" fill="#efd292" />
            </g>
            <circle cx="42" cy="42" r="4.2" fill="#9c7b46" stroke="#231b13" stroke-width="1.4" />
          </svg>
          <span class="dial-time">{{ clockTimeText }}</span>
        </div>

        <!-- 中間：行軍時長、起訖地、刻度進度槽與見聞 -->
        <div class="journey-body">
          <div class="route-head">
            <span class="route-names">{{ journey.fromName }} <i class="arr">▸</i> {{ journey.toName }}</span>
            <span class="status-tag" :class="{ warn: slowingForEvent }">
              {{ slowingForEvent ? '察覺異狀・減速靠近' : paused ? '駐足觀察' : `${dayPartLabel}・${modeLabel}` }}
            </span>
          </div>

          <div class="duration-row">
            <span class="elapsed-label">
              已行進 <strong>{{ elapsedDays }}</strong> 天 <strong>{{ elapsedRemHours }}</strong> 小時
            </span>
            <span class="pct-label">{{ progressPct }}%</span>
          </div>

          <div class="tick-bar" aria-hidden="true">
            <div class="tick-fill" :style="{ transform: `scaleX(${progressRatio})` }" />
            <span v-for="k in 9" :key="k" class="bar-notch" :style="{ left: `${k * 10}%` }" />
          </div>

          <div class="recent-line" :class="{ alert: slowingForEvent }">
            <span class="activity-dot" :class="{ pulse: !paused && !slowingForEvent }" aria-hidden="true" />
            <Transition name="activity-roll" mode="out-in">
              <span :key="slowingForEvent ? 'alert' : `${ambientKey ?? 0}-${ambientActivity || journey.recentNote}`" class="activity-text">
                {{ slowingForEvent ? '前方出現異狀・減速偵察中…' : (ambientActivity || journey.recentNote) }}
              </span>
            </Transition>
          </div>
        </div>

        <!-- 右側：克制緊湊的行軍控制銅鈕 -->
        <div class="clock-actions">
          <button
            type="button"
            class="wc3-mini-btn"
            :class="{ active: speedMode === 2 }"
            title="切換行軍速度（1x / 2x）"
            @click="emit('toggleSpeed')"
          >
            {{ speedMode === 2 ? '2× 急行' : '1× 常速' }}
          </button>
          <button
            type="button"
            class="wc3-mini-btn"
            :disabled="slowingForEvent"
            :title="paused ? '繼續行進' : '暫停行進觀察地圖'"
            @click="emit('togglePause')"
          >
            {{ paused ? '繼續' : '暫停' }}
          </button>
          <button
            v-if="!followingCamera"
            type="button"
            class="wc3-mini-btn focus-btn"
            title="鏡頭回到主角位置"
            @click="emit('refocus')"
          >
            聚焦主角
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.wc3-clock-anchor {
  position: fixed;
  top: 0;
  left: 50%;
  transform: translate3d(-50%, 0, 0);
  z-index: 48;
  padding-top: 12px;
  pointer-events: auto;
  user-select: none;
}

.wc3-hangers {
  position: absolute;
  top: 0;
  left: 54px;
  right: 54px;
  height: 14px;
  pointer-events: none;
}
.hanger {
  position: absolute;
  top: 0;
  width: 10px;
  height: 15px;
  background: linear-gradient(90deg, #27221d, #564c41 48%, #1f1b17);
  border-left: 1px solid #6b5e4f;
  border-right: 1px solid #15120f;
  box-shadow: 0 3px 6px rgba(0, 0, 0, 0.7);
}
.hanger.left { left: 0; }
.hanger.right { right: 0; }

.wc3-clock-plaquette {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 470px;
  max-width: 580px;
  padding: 10px 16px 10px 14px;
  background: linear-gradient(180deg, #262019 0%, #1a1511 100%);
  border: 1.5px solid #7d643d;
  outline: 1px solid #0e0b08;
  border-radius: 4px;
  box-shadow:
    inset 0 1px 0 rgba(232, 204, 148, 0.16),
    inset 0 0 18px rgba(0, 0, 0, 0.55),
    0 10px 26px rgba(0, 0, 0, 0.78);
  color: #e8dec8;
  font-family: "Noto Serif SC", "Source Han Serif SC", "Microsoft YaHei", serif;
}
.wc3-clock-plaquette.is-alert {
  border-color: #b58338;
}

.rivet {
  position: absolute;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #bba070, #4d3d24);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
}
.rivet.tl { top: 5px; left: 5px; }
.rivet.tr { top: 5px; right: 5px; }
.rivet.bl { bottom: 5px; left: 5px; }
.rivet.br { bottom: 5px; right: 5px; }

.dial-wrap {
  position: relative;
  flex-shrink: 0;
  width: 68px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.clock-svg {
  width: 64px;
  height: 64px;
  display: block;
}
.dial-time {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #cbb58a;
  font-variant-numeric: tabular-nums;
}

.journey-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.route-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.route-names {
  font-size: 14px;
  font-weight: 800;
  color: #f0e4ca;
  letter-spacing: 0.03em;
}
.route-names .arr {
  font-style: normal;
  color: #b5955c;
  margin: 0 3px;
}
.status-tag {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 2px;
  background: #14110e;
  border: 1px solid #534531;
  color: #bfa980;
  white-space: nowrap;
}
.status-tag.warn {
  border-color: #b88236;
  color: #f2c572;
  background: #2b1e10;
}

.duration-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 12.5px;
  color: #cfc2a8;
  font-variant-numeric: tabular-nums;
}
.elapsed-label strong {
  color: #efd49a;
  font-size: 14px;
  margin: 0 1px;
}
.pct-label {
  font-size: 11.5px;
  color: #a99776;
}

.tick-bar {
  position: relative;
  height: 7px;
  background: #110e0b;
  border: 1px solid #4d3f2b;
  border-radius: 2px;
  overflow: hidden;
}
.tick-fill {
  width: 100%;
  height: 100%;
  transform-origin: left center;
  background: linear-gradient(90deg, #7d5d2e, #c89f56);
  transition: transform 0.1s linear;
  will-change: transform;
}
.bar-notch {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: rgba(18, 14, 10, 0.65);
}

.recent-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 18px;
  font-size: 12px;
  color: #b7a88c;
  white-space: nowrap;
  overflow: hidden;
}
.recent-line.alert {
  color: #e9c074;
}
.activity-dot {
  flex-shrink: 0;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #a4854d;
  opacity: 0.72;
}
.recent-line.alert .activity-dot {
  background: #e3a749;
  opacity: 1;
}
.activity-dot.pulse {
  animation: activity-dot-breathe 1.8s ease-in-out infinite;
}
.activity-text {
  display: inline-block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.activity-roll-enter-active,
.activity-roll-leave-active {
  transition: opacity 0.24s ease, transform 0.24s ease;
}
.activity-roll-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
.activity-roll-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
@keyframes activity-dot-breathe {
  0%, 100% { opacity: 0.45; transform: scale(0.92); }
  50% { opacity: 1; transform: scale(1.15); }
}

.clock-actions {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex-shrink: 0;
}
.wc3-mini-btn {
  padding: 4px 10px;
  font-size: 11.5px;
  font-weight: 700;
  color: #dfd2b7;
  background: linear-gradient(180deg, #352b20, #211a13);
  border: 1px solid #6e5838;
  border-radius: 2px;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: inset 0 1px 0 rgba(255, 235, 190, 0.12);
}
.wc3-mini-btn:hover:not(:disabled) {
  background: linear-gradient(180deg, #463829, #2b2219);
  border-color: #997a4d;
}
.wc3-mini-btn.active {
  border-color: #bd9553;
  color: #f6dca0;
}
.wc3-mini-btn.focus-btn {
  border-color: #8f7b4c;
  color: #f0d79a;
}
.wc3-mini-btn:disabled {
  opacity: 0.48;
  cursor: default;
}

/* 《魔獸爭霸 3》機械垂降落鎖與上提收回動畫 */
.wc3-top-drop-enter-active {
  animation: wc3-clock-drop-in 0.56s cubic-bezier(0.22, 0.88, 0.34, 1) forwards;
}
.wc3-top-drop-leave-active {
  animation: wc3-clock-pull-up 0.38s cubic-bezier(0.58, 0.04, 0.82, 0.26) forwards;
}

@keyframes wc3-clock-drop-in {
  0% {
    transform: translate3d(-50%, -135%, 0);
  }
  70% {
    transform: translate3d(-50%, 9px, 0);
  }
  86% {
    transform: translate3d(-50%, -3px, 0);
  }
  100% {
    transform: translate3d(-50%, 0, 0);
  }
}

@keyframes wc3-clock-pull-up {
  0% {
    transform: translate3d(-50%, 0, 0);
  }
  18% {
    transform: translate3d(-50%, 6px, 0);
  }
  100% {
    transform: translate3d(-50%, -135%, 0);
  }
}
</style>

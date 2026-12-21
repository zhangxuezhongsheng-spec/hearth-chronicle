<script setup lang="ts">
import { computed } from 'vue'
import type { RoadScoutInfo } from '@/engine/road'

const props = defineProps<{
  encounter: RoadScoutInfo | null
  docked?: boolean
  /** 自動略過倒計時進度（1 → 0），時間歸零後自動默認不參與並繼續趕路 */
  countdownRatio?: number
  /** 自動略過剩餘秒數 */
  countdownSeconds?: number
}>()

const showCountdown = computed(
  () => typeof props.countdownRatio === 'number' && Number.isFinite(props.countdownRatio),
)
const countdownScale = computed(() => Math.max(0, Math.min(1, props.countdownRatio ?? 0)))
const countdownPct = computed(() => Math.round(countdownScale.value * 100))
const countdownSecLabel = computed(() => Math.max(0, Math.ceil(props.countdownSeconds ?? 0)))
const isUrgent = computed(() => (props.countdownSeconds ?? 99) <= 3)

const emit = defineEmits<{
  engage: []
  bypass: []
}>()
</script>

<template>
  <Transition :name="docked ? 'wc3-right-dock-latch' : 'wc3-right-latch'">
    <aside
      v-if="encounter"
      class="wc3-event-dock wc3-travel-panel"
      :class="{ docked }"
      role="dialog"
      aria-modal="false"
      :aria-label="`旅途遭遇：${encounter.title}`"
      @pointerdown.stop
      @mousedown.stop
      @wheel.stop
    >
      <!-- 右側連接螢幕邊框的《魔獸爭霸3》鍛鐵滑軌卡扣 -->
      <div class="wc3-rail-brackets" aria-hidden="true">
        <span class="bracket top" />
        <span class="bracket bottom" />
      </div>

      <div class="wc3-event-frame" :class="`cat-${encounter.category}`">
        <span class="rivet tl" aria-hidden="true" />
        <span class="rivet tr" aria-hidden="true" />
        <span class="rivet bl" aria-hidden="true" />
        <span class="rivet br" aria-hidden="true" />

        <header class="event-header">
          <span class="event-badge">{{ encounter.badge }}</span>
          <span class="event-terrain">{{ encounter.modeName }}</span>
        </header>

        <h3 class="event-title">{{ encounter.title }}</h3>

        <div class="event-scroll-box">
          <p class="event-desc">{{ encounter.description }}</p>

          <div v-if="encounter.npcMeeting" class="npc-meeting-meta">
            <span class="npc-chip">{{ encounter.npcMeeting.known ? '★ 熟識對象' : '🚶 跨城旅人' }}</span>
            <span class="npc-chip">Lv.{{ encounter.npcMeeting.level }} {{ encounter.npcMeeting.title }}</span>
            <span class="npc-chip">📍 {{ encounter.npcMeeting.originName }} → {{ encounter.npcMeeting.destinationName }}</span>
          </div>

          <div v-if="encounter.enemyPreview?.length" class="enemy-scout-list">
            <span class="scout-caption">偵察動向：</span>
            <div class="enemy-tags">
              <span v-for="(item, idx) in encounter.enemyPreview" :key="idx" class="enemy-chip">
                ⚔ {{ item }}
              </span>
            </div>
          </div>
        </div>

        <p class="event-footnote">
          {{
            encounter.category === 'npc'
              ? '停步將進入林間官道局部地圖與對方碰面交流；離開出口即回到大世界繼續趕路。'
              : '參與將進入隨機生成的現場局部地圖；完成後回到大世界繼續移動。'
          }}
        </p>

        <!-- 自動略過倒計時條：時間屆滿後默認不參與事件，主角繼續趕路 -->
        <div v-if="showCountdown" class="countdown-box" :class="{ urgent: isUrgent }">
          <div class="countdown-head">
            <span class="countdown-label">抉擇倒計時・逾時默認繼續趕路</span>
            <span class="countdown-sec">{{ countdownSecLabel }} 秒</span>
          </div>
          <div class="countdown-track" role="progressbar" :aria-valuenow="countdownPct" aria-valuemin="0" aria-valuemax="100">
            <div class="countdown-fill" :style="{ transform: `scaleX(${countdownScale})` }" />
          </div>
        </div>

        <footer class="event-actions">
          <button type="button" class="wc3-btn engage" @click="emit('engage')">
            {{ encounter.category === 'npc' ? '🤝 上前攀談' : '參與事件' }}
          </button>
          <button type="button" class="wc3-btn bypass" @click="emit('bypass')">
            {{ encounter.category === 'npc' ? '👋 揮手致意・繼續趕路' : '不參與・繼續趕路' }}
          </button>
        </footer>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
.wc3-event-dock {
  position: fixed;
  right: 0;
  top: 50%;
  transform: translate3d(0, -50%, 0);
  z-index: 52;
  padding-right: 18px;
  pointer-events: auto;
  user-select: none;
}

.wc3-event-dock.docked {
  position: relative;
  right: auto;
  top: auto;
  transform: none;
  flex: 0 0 auto;
}

.wc3-rail-brackets {
  position: absolute;
  top: 34px;
  bottom: 34px;
  right: 0;
  width: 20px;
  pointer-events: none;
}
.bracket {
  position: absolute;
  right: 0;
  width: 20px;
  height: 12px;
  background: linear-gradient(180deg, #52473b, #231d17);
  border-top: 1px solid #756552;
  border-bottom: 1px solid #120e0b;
  box-shadow: -2px 3px 8px rgba(0, 0, 0, 0.75);
}
.bracket.top { top: 0; }
.bracket.bottom { bottom: 0; }

.wc3-event-frame {
  position: relative;
  width: 388px;
  box-sizing: border-box;
  padding: 16px 18px;
  background: linear-gradient(180deg, #272019 0%, #191410 100%);
  border: 1.5px solid #7d643d;
  outline: 1px solid #0e0b08;
  border-radius: 4px;
  box-shadow:
    inset 0 1px 0 rgba(232, 206, 152, 0.15),
    inset 0 0 22px rgba(0, 0, 0, 0.6),
    -10px 14px 32px rgba(0, 0, 0, 0.82);
  color: #e8dec8;
  font-family: "Noto Serif SC", "Source Han Serif SC", "Microsoft YaHei", serif;
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.wc3-event-frame.cat-combat {
  border-color: #96503f;
}
.wc3-event-frame.cat-special {
  border-color: #a98544;
}
.wc3-event-frame.cat-npc {
  border-color: #c89d4e;
}
.cat-npc .event-badge {
  background: #362814;
  border-color: #d7ab56;
  color: #ffe7a8;
}
.npc-meeting-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 8px;
}
.npc-chip {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 3px;
  background: rgba(212, 168, 84, 0.14);
  border: 1px solid rgba(212, 168, 84, 0.42);
  color: #f3dfb1;
}

.rivet {
  position: absolute;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #bba070, #4d3d24);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
}
.rivet.tl { top: 6px; left: 6px; }
.rivet.tr { top: 6px; right: 6px; }
.rivet.bl { bottom: 6px; left: 6px; }
.rivet.br { bottom: 6px; right: 6px; }

.event-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 7px;
  border-bottom: 1px solid rgba(138, 112, 72, 0.32);
}
.event-badge {
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 2px 8px;
  border-radius: 2px;
  background: #302418;
  border: 1px solid #8a6c40;
  color: #ecd093;
}
.cat-combat .event-badge {
  background: #361c18;
  border-color: #a65242;
  color: #f2b4a4;
}
.event-terrain {
  font-size: 12px;
  color: #a8987b;
}

.event-title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  color: #f4ead4;
  line-height: 1.35;
}

.event-scroll-box {
  padding: 11px 12px;
  background: #14100d;
  border: 1px solid #3f3324;
  border-radius: 3px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.event-desc {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.65;
  color: #d9ceb6;
}

.enemy-scout-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 7px;
  border-top: 1px dashed rgba(138, 112, 72, 0.28);
}
.scout-caption {
  font-size: 11.5px;
  color: #b09c7a;
}
.enemy-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.enemy-chip {
  font-size: 12px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 2px;
  background: #291916;
  border: 1px solid #753e34;
  color: #eab3a4;
}

.event-footnote {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: #94866e;
}

.countdown-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 9px 7px;
  background: #14100c;
  border: 1px solid #443625;
  border-radius: 3px;
}
.countdown-box.urgent {
  border-color: #8c4c3a;
  background: #1b110e;
}
.countdown-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: #b7a688;
}
.countdown-sec {
  font-weight: 800;
  color: #e8c987;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.countdown-box.urgent .countdown-sec {
  color: #f09c82;
}
.countdown-track {
  height: 6px;
  background: #0d0a08;
  border: 1px solid #3c3021;
  border-radius: 2px;
  overflow: hidden;
}
.countdown-fill {
  width: 100%;
  height: 100%;
  transform-origin: left center;
  background: linear-gradient(90deg, #7f5d2c, #cfa557);
  transition: transform 0.1s linear;
  will-change: transform;
}
.countdown-box.urgent .countdown-fill {
  background: linear-gradient(90deg, #8b3b2d, #d46d51);
}

.event-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  padding-top: 2px;
}
.wc3-btn {
  padding: 9px 10px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.04em;
  border-radius: 3px;
  cursor: pointer;
  font-family: inherit;
  transition: filter 0.12s ease, transform 0.08s ease;
}
.wc3-btn:active {
  transform: translateY(1px);
}
.wc3-btn.engage {
  color: #fdf2d6;
  background: linear-gradient(180deg, #6e4e26 0%, #452f15 100%);
  border: 1.5px solid #b58946;
  box-shadow: inset 0 1px 0 rgba(255, 232, 182, 0.26), 0 2px 6px rgba(0, 0, 0, 0.65);
}
.wc3-btn.engage:hover {
  filter: brightness(1.12);
}
.wc3-btn.bypass {
  color: #cfc4ae;
  background: linear-gradient(180deg, #332c25 0%, #1f1a15 100%);
  border: 1.5px solid #5c5042;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 2px 6px rgba(0, 0, 0, 0.65);
}
.wc3-btn.bypass:hover {
  filter: brightness(1.12);
  border-color: #7c6c58;
}

/* 《魔獸爭霸 3》右側機械滑槽推出與微回彈落鎖動畫 */
.wc3-right-latch-enter-active {
  animation: wc3-slide-right-in 0.38s cubic-bezier(0.2, 0.88, 0.32, 1) forwards;
}
.wc3-right-latch-leave-active {
  animation: wc3-slide-right-out 0.30s cubic-bezier(0.6, 0.05, 0.84, 0.28) forwards;
}
.wc3-right-dock-latch-enter-active {
  animation: wc3-dock-slide-right-in 0.38s cubic-bezier(0.2, 0.88, 0.32, 1) forwards;
}
.wc3-right-dock-latch-leave-active {
  animation: wc3-dock-slide-right-out 0.30s cubic-bezier(0.6, 0.05, 0.84, 0.28) forwards;
}

@keyframes wc3-slide-right-in {
  0% {
    transform: translate3d(115%, -50%, 0);
  }
  72% {
    transform: translate3d(-11px, -50%, 0);
  }
  88% {
    transform: translate3d(3px, -50%, 0);
  }
  100% {
    transform: translate3d(0, -50%, 0);
  }
}

@keyframes wc3-slide-right-out {
  0% {
    transform: translate3d(0, -50%, 0);
  }
  18% {
    transform: translate3d(-7px, -50%, 0);
  }
  100% {
    transform: translate3d(115%, -50%, 0);
  }
}

@keyframes wc3-dock-slide-right-in {
  0% {
    transform: translate3d(115%, 0, 0);
  }
  72% {
    transform: translate3d(-11px, 0, 0);
  }
  88% {
    transform: translate3d(3px, 0, 0);
  }
  100% {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes wc3-dock-slide-right-out {
  0% {
    transform: translate3d(0, 0, 0);
  }
  18% {
    transform: translate3d(-7px, 0, 0);
  }
  100% {
    transform: translate3d(115%, 0, 0);
  }
}
</style>

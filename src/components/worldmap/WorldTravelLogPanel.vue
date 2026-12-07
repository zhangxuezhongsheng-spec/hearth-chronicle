<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { RoadJourneySnapshot } from '@/engine/road'
import type { GameTime, RoadLogCategory } from '@/engine/types'

const props = defineProps<{
  journey: RoadJourneySnapshot | null
  docked?: boolean
}>()

const collapsed = ref(false)
const listRef = ref<HTMLElement | null>(null)

const visible = computed(() => !!props.journey?.onWorldMap)
const entries = computed(() => props.journey?.log ?? [])
const encounterCount = computed(
  () => entries.value.filter((item) => item.category !== 'depart' && item.category !== 'return').length,
)

function formatStamp(t: GameTime): string {
  const hh = String(Math.floor(t.hour ?? 0) % 24).padStart(2, '0')
  const mm = String(Math.floor(t.minute ?? 0) % 60).padStart(2, '0')
  return `第 ${t.day} 天 ${hh}:${mm}`
}

function toneClass(cat: RoadLogCategory): string {
  switch (cat) {
    case 'combat':
      return 'tone-combat'
    case 'engage':
    case 'event':
      return 'tone-event'
    case 'explore':
      return 'tone-explore'
    case 'bypass':
      return 'tone-bypass'
    case 'weather':
      return 'tone-weather'
    default:
      return 'tone-route'
  }
}

watch(
  () => entries.value.length,
  async () => {
    if (collapsed.value) return
    await nextTick()
    const el = listRef.value
    if (el) el.scrollTop = el.scrollHeight
  },
  { immediate: true },
)
</script>

<template>
  <Transition :name="docked ? 'wc3-right-dock-latch' : 'wc3-right-fixed-latch'">
    <aside
      v-if="visible"
      class="wc3-log-dock wc3-travel-panel"
      :class="{ docked, collapsed }"
      role="region"
      aria-label="旅途紀事"
      @pointerdown.stop
      @mousedown.stop
      @wheel.stop
    >
      <!-- 右側連接螢幕邊框的《魔獸爭霸3》鍛鐵滑軌卡扣 -->
      <div class="wc3-rail-brackets" aria-hidden="true">
        <span class="bracket top" />
        <span class="bracket bottom" />
      </div>

      <div class="wc3-log-frame">
        <span class="rivet tl" aria-hidden="true" />
        <span class="rivet tr" aria-hidden="true" />
        <span class="rivet bl" aria-hidden="true" />
        <span class="rivet br" aria-hidden="true" />

        <header class="log-header">
          <div class="log-head-left">
            <span class="log-badge">旅途紀事</span>
            <span class="log-count">
              {{ encounterCount > 0 ? `已記 ${encounterCount} 樁遭遇` : '尚未遭遇異狀' }}
            </span>
          </div>
          <button
            type="button"
            class="log-toggle-btn"
            :aria-expanded="!collapsed"
            @click="collapsed = !collapsed"
          >
            {{ collapsed ? '展開' : '收起' }}
          </button>
        </header>

        <div v-show="!collapsed" ref="listRef" class="log-scroll-ledger">
          <div v-if="entries.length === 0" class="log-empty">
            啟程之後，一路上遭遇的奇遇、戰鬥、探索與繞行皆會記於此處。
          </div>

          <article
            v-for="item in entries"
            :key="item.id"
            class="log-entry"
            :class="toneClass(item.category)"
          >
            <div class="entry-meta">
              <span class="entry-tag">{{ item.badge }}</span>
              <span class="entry-time">{{ formatStamp(item.time) }}</span>
            </div>
            <div class="entry-title">{{ item.title }}</div>
            <p v-if="item.summary && item.summary !== item.title" class="entry-summary">
              {{ item.summary }}
            </p>
            <p v-if="item.detail" class="entry-detail">{{ item.detail }}</p>
          </article>
        </div>

        <footer v-show="!collapsed" class="log-footer">
          <span class="footer-note">旅行結束後統一發給 AI 撰寫正文</span>
          <span class="footer-total">{{ entries.length }} 筆紀錄</span>
        </footer>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
.wc3-log-dock {
  position: fixed;
  right: 0;
  bottom: 106px;
  z-index: 51;
  padding-right: 18px;
  pointer-events: auto;
  user-select: none;
}

.wc3-log-dock.docked {
  position: relative;
  right: auto;
  bottom: auto;
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.wc3-rail-brackets {
  position: absolute;
  top: 22px;
  bottom: 22px;
  right: 0;
  width: 20px;
  pointer-events: none;
}
.wc3-log-dock.collapsed .wc3-rail-brackets {
  top: 12px;
  bottom: 12px;
}
.bracket {
  position: absolute;
  right: 0;
  width: 20px;
  height: 11px;
  background: linear-gradient(180deg, #52473b, #231d17);
  border-top: 1px solid #756552;
  border-bottom: 1px solid #120e0b;
  box-shadow: -2px 3px 8px rgba(0, 0, 0, 0.75);
}
.bracket.top { top: 0; }
.bracket.bottom { bottom: 0; }

.wc3-log-frame {
  position: relative;
  width: 388px;
  box-sizing: border-box;
  padding: 12px 15px 11px;
  background: linear-gradient(180deg, #251f18 0%, #17130f 100%);
  border: 1.5px solid #745d3a;
  outline: 1px solid #0e0b08;
  border-radius: 4px;
  box-shadow:
    inset 0 1px 0 rgba(232, 206, 152, 0.14),
    inset 0 0 20px rgba(0, 0, 0, 0.62),
    -10px 14px 30px rgba(0, 0, 0, 0.8);
  color: #e6dcc6;
  font-family: "Noto Serif SC", "Source Han Serif SC", "Microsoft YaHei", serif;
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-height: 0;
  max-height: 100%;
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

.log-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(138, 112, 72, 0.3);
}
.wc3-log-dock.collapsed .log-header {
  padding-bottom: 0;
  border-bottom: none;
}

.log-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.log-badge {
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 2px 8px;
  border-radius: 2px;
  background: #2c2217;
  border: 1px solid #82663d;
  color: #e9cd90;
  white-space: nowrap;
}

.log-count {
  font-size: 12px;
  color: #b5a587;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.log-toggle-btn {
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
  color: #cfc3ab;
  background: linear-gradient(180deg, #332a21, #1f1913);
  border: 1px solid #5f4e39;
  border-radius: 2px;
  cursor: pointer;
  font-family: inherit;
  flex-shrink: 0;
}
.log-toggle-btn:hover {
  border-color: #8c7249;
  color: #f3e4c3;
}

.log-scroll-ledger {
  flex: 1 1 auto;
  min-height: 76px;
  max-height: clamp(132px, 24vh, 236px);
  overflow-y: auto;
  padding: 8px 9px;
  background: #130f0c;
  border: 1px solid #3c3022;
  border-radius: 3px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  user-select: text;
}
.log-scroll-ledger::-webkit-scrollbar {
  width: 6px;
}
.log-scroll-ledger::-webkit-scrollbar-track {
  background: #100d0a;
}
.log-scroll-ledger::-webkit-scrollbar-thumb {
  background: #4e3f2c;
  border-radius: 2px;
}
.log-scroll-ledger::-webkit-scrollbar-thumb:hover {
  background: #735c3d;
}

.log-empty {
  padding: 12px 6px;
  font-size: 12px;
  line-height: 1.55;
  color: #8f826c;
  text-align: center;
}

.log-entry {
  padding: 6px 8px 6px 10px;
  background: rgba(34, 27, 20, 0.72);
  border: 1px solid rgba(110, 90, 60, 0.24);
  border-left: 3px solid #7d643d;
  border-radius: 2px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.log-entry.tone-combat {
  border-left-color: #9e4d3e;
  background: rgba(42, 24, 20, 0.72);
}
.log-entry.tone-event {
  border-left-color: #b48540;
  background: rgba(41, 31, 19, 0.72);
}
.log-entry.tone-explore {
  border-left-color: #557e72;
  background: rgba(24, 34, 30, 0.72);
}
.log-entry.tone-bypass {
  border-left-color: #6b6257;
  background: rgba(29, 25, 21, 0.68);
}
.log-entry.tone-weather {
  border-left-color: #60745f;
}

.entry-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.entry-tag {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: #dfc389;
}
.tone-combat .entry-tag { color: #ebaa9b; }
.tone-explore .entry-tag { color: #9bc8b8; }
.tone-bypass .entry-tag { color: #afa492; }

.entry-time {
  font-size: 10.5px;
  color: #8f816a;
  font-variant-numeric: tabular-nums;
}

.entry-title {
  font-size: 13px;
  font-weight: 800;
  color: #f3e7cf;
  line-height: 1.35;
}

.entry-summary {
  margin: 0;
  font-size: 12px;
  line-height: 1.52;
  color: #cfc3ab;
  word-break: break-word;
}

.entry-detail {
  margin: 1px 0 0;
  font-size: 11px;
  line-height: 1.45;
  color: #a69577;
  padding-top: 3px;
  border-top: 1px dashed rgba(138, 112, 72, 0.2);
}

.log-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: #998a70;
}
.footer-total {
  color: #c2ae88;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 《魔獸爭霸 3》右側機械滑槽推出與微回彈落鎖動畫 */
.wc3-right-dock-latch-enter-active,
.wc3-right-fixed-latch-enter-active {
  animation: wc3-log-slide-in 0.5s cubic-bezier(0.2, 0.88, 0.32, 1) forwards;
}
.wc3-right-dock-latch-leave-active,
.wc3-right-fixed-latch-leave-active {
  animation: wc3-log-slide-out 0.32s cubic-bezier(0.6, 0.05, 0.84, 0.28) forwards;
}

@keyframes wc3-log-slide-in {
  0% { transform: translate3d(115%, 0, 0); }
  72% { transform: translate3d(-10px, 0, 0); }
  88% { transform: translate3d(3px, 0, 0); }
  100% { transform: translate3d(0, 0, 0); }
}

@keyframes wc3-log-slide-out {
  0% { transform: translate3d(0, 0, 0); }
  18% { transform: translate3d(-6px, 0, 0); }
  100% { transform: translate3d(115%, 0, 0); }
}
</style>

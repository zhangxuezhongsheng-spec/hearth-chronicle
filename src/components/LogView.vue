<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Report } from '@/engine/types'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { formatTokens } from '@/narrator/describe'
import { ARCHIVE_USAGE, OTHER_USAGE, usageFeatureName, usageSourceLabel } from '@/stores/game'
import { formatTime } from '@/engine/state'
import { undoConfirmText, UNDO_STEPS } from '@/stores/undo'
import ActionPanel from './ActionPanel.vue'
import PendingActionCard from './PendingActionCard.vue'
import ReportCard from './ReportCard.vue'
import FavoriteLogsDialog from './FavoriteLogsDialog.vue'
import GameIcon from './ui/GameIcon.vue'
import Hint from './ui/Hint.vue'
import JudgeToggle from './JudgeToggle.vue'

// 冒險頁中間的日誌：舊的在上、新的在下，有新紀錄時捲到最下面。
// 最下面是等待判定的行動（判定完換成它的日誌），日誌底部是主動行動的輸入列。
const PAGE = 30
const game = useGame()
const settings = useSettings()
/** 開著 AI 細節描述，但「敘事正文」的模型來源還沒設定：提醒去設定 */
const needsSource = computed(() => settings.aiNarration && !settings.ready('narration'))
const emit = defineEmits<{ settings: [] }>()
function undoLast() {
  if (confirm(undoConfirmText(1))) game.undo()
}
const hideTrade = ref(false)
const favoritesOpen = ref(false)
const favoriteCount = computed(() => game.favoriteLogs.length)

// 冒險日誌正文字體大小自由調節（12px ～ 24px，預設 15px，記在瀏覽器 localStorage）
const LOG_FONT_KEY = 'elondia.logFontSize'
const LOG_FONT_DEFAULT = 15
const LOG_FONT_MIN = 12
const LOG_FONT_MAX = 24
function readLogFontSize(): number {
  try {
    const v = Number(localStorage.getItem(LOG_FONT_KEY))
    if (Number.isFinite(v) && v >= LOG_FONT_MIN && v <= LOG_FONT_MAX) return Math.round(v)
  } catch {
    // 讀不到就用預設
  }
  return LOG_FONT_DEFAULT
}
const logFontSize = ref<number>(readLogFontSize())
function stepLogFont(delta: number) {
  logFontSize.value = Math.max(LOG_FONT_MIN, Math.min(LOG_FONT_MAX, logFontSize.value + delta))
}
function resetLogFont() {
  logFontSize.value = LOG_FONT_DEFAULT
}
watch(logFontSize, (v) => {
  try {
    localStorage.setItem(LOG_FONT_KEY, String(v))
  } catch {
    // 記不住也沒關係
  }
})
const shown = ref(PAGE)
const feed = ref<HTMLElement | null>(null)
// token 用量分三份：目前的日誌、已封存的日誌、不屬於任何日誌的呼叫（酒館候選人、商店清單、談判方式等）
const usageSplit = computed(() => {
  let log = 0
  let archive = 0
  let other = 0
  for (const [k, e] of Object.entries(game.usage)) {
    const total = e.input + e.output
    if (k === ARCHIVE_USAGE) archive += total
    else if (k === OTHER_USAGE) other += total
    else log += total
  }
  return { log, archive, other }
})
// 用量明細預設收起；展開與否記在這個瀏覽器（elondia.folds）
const FOLDS = 'elondia.folds'
function readFolds(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(FOLDS) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}
const usageOpen = ref(readFolds()['log.usage'] === false)
function onUsageToggle(e: Event) {
  usageOpen.value = (e.target as HTMLDetailsElement).open
  try {
    const folds = readFolds()
    if (usageOpen.value) folds['log.usage'] = false
    else delete folds['log.usage']
    localStorage.setItem(FOLDS, JSON.stringify(folds))
  } catch {
    // 記不住也沒關係
  }
}

// 封存的舊日誌（只留簡述與 AI 寫的經過）：載入完目前的日誌之後才能展開
const archive = computed(() => (game.state?.logArchive ?? []).filter((e) => !(hideTrade.value && e.kind === 'trade')))
const showArchive = ref(false)
const archiveShown = ref(PAGE)
const archived = computed(() => archive.value.slice(-archiveShown.value))

const all = computed(() => (game.state?.reports ?? []).filter((r: Report) => !(hideTrade.value && r.kind === 'trade')))
const reports = computed(() => all.value.slice(-shown.value))
const latest = computed(() => game.state?.reports.at(-1)?.report_id)
const streamingText = computed(() => (latest.value ? game.narrations[latest.value]?.text.length ?? 0 : 0))

let scrollThrottleTimer: ReturnType<typeof setTimeout> | undefined

function nearBottom(): boolean {
  const el = feed.value
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 160
}

async function toBottom(force = false) {
  if (!force && !nearBottom()) return
  await nextTick()
  feed.value?.scrollTo({ top: feed.value.scrollHeight, behavior: force ? 'auto' : 'smooth' })
}

function scheduleStreamScroll() {
  if (scrollThrottleTimer !== undefined) return
  scrollThrottleTimer = setTimeout(() => {
    scrollThrottleTimer = undefined
    void toBottom()
  }, 120)
}

watch(latest, () => toBottom(true))
// 擲完骰、等待判定的行動出現在最下面
watch(() => !!game.state?.pendingAction || !!game.state?.pendingMark, (on) => { if (on) void toBottom(true) })
// 串流敘事時節流跟隨捲動，避免每個 SSE chunk 都強制讀取 scrollHeight 造成連續排版重排
watch(streamingText, () => scheduleStreamScroll())
onMounted(() => toBottom(true))
onBeforeUnmount(() => {
  if (scrollThrottleTimer !== undefined) clearTimeout(scrollThrottleTimer)
})
</script>

<template>
  <section class="panel log" :style="{ '--log-font-size': `${logFontSize}px` }">
    <header class="row log-head">
      <h2><GameIcon name="book" :size="20" />冒險日誌</h2>
      <span class="spacer" />
      <div class="font-size-ctrl" role="group" aria-label="調整冒險日誌字體大小" title="自由調整冒險日誌正文字體大小（點中間數字恢復預設）">
        <button
          type="button"
          class="small ghost fs-btn"
          :disabled="logFontSize <= LOG_FONT_MIN"
          title="縮小正文字體"
          aria-label="縮小正文字體"
          @click="stepLogFont(-1)"
        >A−</button>
        <button
          type="button"
          class="small ghost fs-val"
          :title="`目前字號 ${logFontSize}px（點擊恢復預設 ${LOG_FONT_DEFAULT}px）`"
          @click="resetLogFont"
        >{{ logFontSize }}</button>
        <button
          type="button"
          class="small ghost fs-btn"
          :disabled="logFontSize >= LOG_FONT_MAX"
          title="放大正文字體"
          aria-label="放大正文字體"
          @click="stepLogFont(1)"
        >A+</button>
      </div>
      <button
        type="button"
        class="small ghost fav-entry"
        :class="{ has: favoriteCount > 0 }"
        title="查看已收藏的冒險日誌正文"
        @click="favoritesOpen = true"
      ><GameIcon :name="favoriteCount ? 'starFilled' : 'star'" :size="14" /><span>收藏</span><span v-if="favoriteCount" class="fav-count">{{ favoriteCount }}</span></button>
      <button v-if="game.undoReports.length" class="small ghost undo" aria-label="回退" :disabled="game.judging" :title="`回退最近一輪（還可以回退 ${game.undoReports.length} 步，最多 ${UNDO_STEPS} 步；重新整理或讀檔後就不能回退）`" @click="undoLast"><GameIcon name="undo" :size="14" /><span class="long">回退</span></button>
      <JudgeToggle show="narration" />
      <label class="small kind-toggle" :class="{ dim: !settings.aiNarration }" title="AI 細節描述・⚔️ 戰鬥（戰報，不含 BOSS 戰）：與設定頁即時同步">
        <input v-model="settings.narrateKinds.combat" type="checkbox" /> 戰鬥戰報
      </label>
      <label class="small kind-toggle" :class="{ dim: !settings.aiNarration }" title="AI 細節描述・👑 BOSS 戰（地下城層主、世界 Boss、洞窟與劇情頭目）：與設定頁即時同步">
        <input v-model="settings.narrateKinds.boss" type="checkbox" /> BOSS 戰<span class="long">報</span>
      </label>
      <label class="small kind-toggle" :class="{ dim: !settings.aiNarration }" title="AI 細節描述・📜 事件與委託（陷阱、採集、對峙、委託、旅途與城鎮事件）：與設定頁即時同步">
        <input v-model="settings.narrateKinds.event" type="checkbox" /> 事件與委託
      </label>
      <label class="small"><input v-model="hideTrade" type="checkbox" /> 隱藏交易<span class="long">紀錄</span></label>
    </header>
    <p v-if="game.redoInput" class="redo small row">
      <span>已回退。要用同樣的行動重擲嗎？<span class="muted">「{{ game.redoInput.text || '（沒有描述）' }}」</span></span>
      <button class="small primary" :disabled="game.judging" @click="game.redo()"><GameIcon name="d20" :size="14" /> 重擲</button>
      <button class="small ghost" title="不用了" @click="game.dismissRedo()"><GameIcon name="close" :size="14" /></button>
    </p>
    <p v-if="needsSource" class="ai-missing small row">
      <GameIcon name="warning" :size="15" />
      <span>已開啟「AI 細節描述」，但還沒設定 AI 的模型來源：日誌只會顯示戰報與簡述。</span>
      <button class="small" @click="emit('settings')">設定模型來源</button>
      <button class="small ghost" title="不用 AI，只看戰報與簡述" @click="settings.aiNarration = false">關閉 AI 細節描述</button>
    </p>
    <!-- token 用量：平常只顯示總數，點開看明細（展開與否記在這個瀏覽器） -->
    <details v-if="game.totalUsage.calls" class="small muted usage" :open="usageOpen" @toggle="onUsageToggle">
      <summary>本局共用 {{ formatTokens(game.totalUsage.input + game.totalUsage.output) }} tokens・{{ game.totalUsage.calls }} 次呼叫</summary>
      <p class="detail">
        輸入 {{ formatTokens(game.totalUsage.input) }}<template v-if="game.totalUsage.cached">，其中快取 {{ formatTokens(game.totalUsage.cached) }}</template>・輸出 {{ formatTokens(game.totalUsage.output) }}
        <br />其中 日誌 {{ formatTokens(usageSplit.log) }}<template v-if="usageSplit.archive">・已封存的日誌 {{ formatTokens(usageSplit.archive) }}</template><template v-if="usageSplit.other">・其他 <Hint text="酒館候選人、商店清單、談判方式、回退掉的日誌等。" /> {{ formatTokens(usageSplit.other) }}</template>
      </p>
      <ul v-if="game.usageBySource.length" class="sources" title="依模型來源（服務與模型）分開的用量">
        <li v-for="(u, i) in game.usageBySource" :key="i">
          {{ usageSourceLabel(u) }}：{{ formatTokens(u.input + u.output) }} tokens
          （輸入 {{ formatTokens(u.input) }}<template v-if="u.cached">，快取 {{ formatTokens(u.cached) }}</template>・輸出 {{ formatTokens(u.output) }}・{{ u.calls }} 次<template v-if="u.features.length">・{{ u.features.map(usageFeatureName).join('、') }}</template>）
        </li>
      </ul>
    </details>
    <div ref="feed" class="feed">
      <button v-if="all.length > reports.length" class="small more" @click="shown += PAGE">載入更早的紀錄（還有 {{ all.length - reports.length }} 筆）</button>
      <template v-else-if="archive.length">
        <button v-if="!showArchive" class="small more" @click="showArchive = true">顯示封存的舊紀錄（{{ archive.length }} 筆，只留簡述與經過）</button>
        <template v-else>
          <button v-if="archive.length > archived.length" class="small more" @click="archiveShown += PAGE">載入更早的封存紀錄（還有 {{ archive.length - archived.length }} 筆）</button>
          <article v-for="e in archived" :key="e.id" class="archived small">
            <div class="muted">{{ formatTime(e.time) }}<template v-if="e.scene">・{{ e.scene }}</template><template v-if="e.tokens">・{{ formatTokens(e.tokens) }} tokens</template></div>
            <div>{{ e.summary }}</div>
            <details v-if="e.story"><summary class="muted">經過</summary><p class="story">{{ e.story }}</p></details>
          </article>
          <button class="small more" @click="showArchive = false">收起封存的紀錄</button>
        </template>
      </template>
      <p v-if="reports.length === 0" class="muted empty">還沒有任何紀錄。從地圖上走到酒館、公會或城門，開始你的冒險吧。</p>
      <ReportCard v-for="r in reports" :key="r.report_id" :report="r" />
      <PendingActionCard />
    </div>
    <ActionPanel />
    <FavoriteLogsDialog :open="favoritesOpen" @close="favoritesOpen = false" />
  </section>
</template>

<style scoped>
.log { display: flex; flex-direction: column; padding-bottom: 6px; min-width: 0; max-width: 100%; box-sizing: border-box; overflow-x: hidden; }
.usage summary { color: var(--muted); }
.log-head { gap: 10px 14px; flex-wrap: wrap; border-bottom: 1px solid var(--border); padding-bottom: 8px; min-width: 0; max-width: 100%; }
.log-head h2 { margin: 0; display: flex; align-items: center; gap: 8px; }
.log-head h2 :deep(.game-icon) { color: var(--accent); }
.ai-missing { gap: 8px; margin: 8px 0 0; padding: 6px 10px; border: 1px solid var(--gold-lo, var(--border)); border-radius: 4px; background: #3a2a1033; color: var(--accent); flex-wrap: wrap; }
.ai-missing span { flex: 1; min-width: 0; color: var(--text); }
.undo { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.fav-entry { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.fav-entry.has { color: var(--gold-hi); border-color: color-mix(in srgb, var(--gold-lo) 70%, transparent); }
.fav-count { font-size: var(--fs-xs); font-weight: 700; padding: 0 4px; border-radius: 999px; background: color-mix(in srgb, var(--gold-lo) 28%, transparent); color: var(--gold-hi); line-height: 1.4; }
.font-size-ctrl {
  display: inline-flex;
  align-items: center;
  border: 1px solid color-mix(in srgb, var(--gold-lo, var(--border)) 65%, transparent);
  border-radius: 999px;
  padding: 1px 2px;
  gap: 1px;
  background: color-mix(in srgb, var(--panel, #221a14) 55%, transparent);
}
.font-size-ctrl .fs-btn {
  padding: 1px 6px;
  min-width: 24px;
  font-size: 11px;
  font-weight: 800;
  line-height: 1.3;
  border: none;
  border-radius: 999px;
}
.font-size-ctrl .fs-val {
  padding: 1px 4px;
  min-width: 24px;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  border: none;
  opacity: 0.9;
}
.feed :deep(.report .story.story-paper),
.feed :deep(.report .story.story-paper .narration),
.feed :deep(.report .story.story-paper p),
.feed :deep(.report .summary),
.feed :deep(.report .reason),
.feed :deep(.report .findings),
.feed :deep(.archived .story) {
  font-size: var(--log-font-size, 15px);
  line-height: 1.72;
}
.redo { gap: 8px; margin: 8px 0 0; padding: 6px 10px; border: 1px solid var(--gold-lo, var(--border)); border-radius: 4px; background: #3a2a1033; flex-wrap: wrap; }
.redo > span { flex: 1; min-width: 0; }
.log-head label { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); white-space: nowrap; }
.log-head label.kind-toggle.dim { opacity: 0.65; }
.usage { margin: 6px 0 0; min-width: 0; max-width: 100%; }
.usage summary { cursor: pointer; }
.usage .detail { margin: 2px 0 0 18px; }
.sources { margin: 2px 0 0; padding-left: 36px; }
.spacer { flex: 1; min-width: 0; }
.feed {
  overflow-y: auto;
  overflow-x: hidden;
  min-width: 0;
  height: calc(100vh - 300px);
  min-height: 420px;
  padding: 10px 4px 0 0;
  display: flex;
  flex-direction: column;
  gap: 0;
}
.more { align-self: center; margin-bottom: 10px; }
.archived { display: grid; gap: 2px; padding: 6px 8px; margin-bottom: 6px; border-left: 2px solid var(--border); }
.archived .story { white-space: pre-wrap; margin: 4px 0 0; }
.empty { text-align: center; margin-top: 40px; }
/* 手機：頂欄自動折行排版，避免多開關撐出螢幕寬度造成整頁偏左裁切 */
@media (max-width: 720px) {
  .log-head { gap: 5px 8px; flex-wrap: wrap; align-items: center; padding-bottom: 6px; }
  .log-head h2 { font-size: var(--fs-md); white-space: nowrap; }
  .log-head label { white-space: nowrap; font-size: var(--fs-xs); }
  .log-head .spacer { flex: 1 0 0; }
  .log-head:has(.undo) { gap: 4px 8px; }
  .undo { padding: 2px 6px; }
  .long { display: none; }
}
@media (max-width: 900px) {
  .feed { height: auto; max-height: 80vh; }
}
</style>

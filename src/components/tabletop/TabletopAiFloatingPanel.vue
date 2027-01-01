<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { AI_DESIGNS, AI_JUDGED_PLACES, NARRATE_KINDS, NPC_LIFE_AI, useSettings } from '@/stores/settings'
import GameIcon from '@/components/ui/GameIcon.vue'
import Hint from '@/components/ui/Hint.vue'

defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  openSettings: [section?: string]
}>()

const settings = useSettings()

const JUDGE_HINT = `開啟：先擲骰，再把骰值與完整資料交給 AI，由 AI 決定成敗（可能出乎預料）與後果，數值由程式夾在上限內；經過交給「敘事正文」寫出。
關閉：依規則判定（預設屬性與參考 DC）。
影響：${AI_JUDGED_PLACES}。`

const NARRATION_HINT = `開啟：勾選種類的日誌產生後，自動請「敘事正文」的模型寫出詳細經過。
關閉：不自動呼叫 AI，戰鬥直接顯示戰報，其他事件顯示簡述；每則日誌仍可手動補寫經過。`

const CAMP_NIGHT_HINT = `獨立控制點擊底部「長休」進入的博德之門風格營地 Galgame 劇場與自由續聊。
開啟：交給 AI 編排三幕劇本大綱並寫出交替旁白與角色對話（不受上方總開關限制）。
關閉：直接使用內建三幕規則劇本與離線回應流暢演繹。`

const DESIGN_HINT: Record<string, string> = {
  roster: '開啟：第一次到一個地點時，請 AI 設計居民的名字、外貌、性格與背景。',
  shop: '開啟：每間店每天第一次進店時，請 AI 設計今日特別商品與收購。',
  negotiation: '開啟：開始談判時，請 AI 依對象與情境設計可採取的做法。',
}

const SEX_HINT = '開啟：親密場景的日誌結束後，自動請「性經歷記錄」的模型更新角色的性經歷紀錄。'

const NPC_LIFE_AI_HINT = `控制不在身邊的熟人每隔幾天擲出近況時，何時請「NPC 近況」模型潤飾成故事：
・重逢時（推薦）：見到他或他回到隊上時才請 AI 寫，省呼叫且不在旅途進城時背景偷跑。
・每次擲骰時：跨天結算時一次寫完所有有變化的人。
・不用 AI：只保留規則生成的簡短近況。`

const enabledKindCount = computed(() =>
  NARRATE_KINDS.filter((k) => !!settings.narrateKinds[k.id]).length,
)

function setAllNarrateKinds(mode: 'all' | 'core' | 'none') {
  // 核心＝最少也要有的幾類：主動行動、故事、社交，外加 BOSS 戰（頭目戰是最值得寫的一段）
  const coreIds = new Set(['action', 'quest', 'story', 'social', 'boss'])
  if (mode === 'none') {
    settings.aiNarration = false
    for (const k of NARRATE_KINDS) settings.narrateKinds[k.id] = false
    return
  }
  settings.aiNarration = true
  for (const k of NARRATE_KINDS) {
    settings.narrateKinds[k.id] = mode === 'all' ? true : coreIds.has(k.id)
  }
}

// 支援按住標題列自由拖曳懸浮窗位置
const dragOffset = ref({ x: 0, y: 0 })
let dragging = false
let startClientX = 0
let startClientY = 0
let startOffX = 0
let startOffY = 0

function onHeaderPointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement | null)?.closest('button')) return
  dragging = true
  startClientX = e.clientX
  startClientY = e.clientY
  startOffX = dragOffset.value.x
  startOffY = dragOffset.value.y
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}

function onPointerMove(e: PointerEvent) {
  if (!dragging) return
  dragOffset.value = {
    x: startOffX + (e.clientX - startClientX),
    y: startOffY + (e.clientY - startClientY),
  }
}

function onPointerUp() {
  dragging = false
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
}

onBeforeUnmount(() => {
  onPointerUp()
})
</script>

<template>
  <Transition name="ai-float-pop">
    <section
      v-if="open"
      class="ai-float-window parchment"
      :style="{ transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` }"
      role="dialog"
      aria-label="AI 判定與敘事懸浮開關"
    >
      <header class="af-head" title="按住標題列可自由拖曳位置" @pointerdown="onHeaderPointerDown">
        <div class="af-title">
          <span class="af-ico"><GameIcon name="sparkles" :size="18" /></span>
          <div>
            <h3>AI 判定與敘事總控</h3>
            <small>即時勾選哪些情節交給 AI 寫出經過・可拖曳移動</small>
          </div>
        </div>
        <button type="button" class="af-close" aria-label="收起 AI 敘事懸浮窗" @click="emit('close')">✕</button>
      </header>

      <div class="af-body">
        <p v-if="!settings.ready()" class="af-warn-banner">
          <GameIcon name="warning" :size="15" />
          <span>尚未設定 AI 模型來源，目前不會呼叫 AI。</span>
          <button type="button" class="af-link-btn" @click="emit('openSettings', 'models')">前往設定</button>
        </p>

        <!-- 1. 判定 -->
        <div class="af-section">
          <div class="af-sec-head">
            <span class="af-sec-title">🎲 行動判定</span>
          </div>
          <label class="af-toggle-card major" :class="{ active: settings.aiJudge }">
            <input v-model="settings.aiJudge" type="checkbox" />
            <span class="af-tc-text">
              <b>擲骰的行動交給 AI 判定</b>
              <small>由 AI 依情境與骰值決定成敗與後果</small>
            </span>
            <Hint :text="JUDGE_HINT" :width="320" />
          </label>
        </div>

        <!-- 2. 寫出經過（主控＋8 大日誌分類大字勾選卡＋營地 Galgame） -->
        <div class="af-section">
          <div class="af-sec-head">
            <span class="af-sec-title">✍️ AI 細節敘事（已開 {{ enabledKindCount }}/{{ NARRATE_KINDS.length }}）</span>
            <div class="af-quick-group">
              <button type="button" class="af-chip" @click="setAllNarrateKinds('all')">全開</button>
              <button type="button" class="af-chip" @click="setAllNarrateKinds('core')">僅核心</button>
              <button type="button" class="af-chip" @click="setAllNarrateKinds('none')">全關</button>
            </div>
          </div>

          <label class="af-toggle-card major" :class="{ active: settings.aiNarration }">
            <input v-model="settings.aiNarration" type="checkbox" />
            <span class="af-tc-text">
              <b>AI 細節描述：自動寫出經過</b>
              <small>總開關，勾選下方需要的分類即可自動展開生動敘事</small>
            </span>
            <Hint :text="NARRATION_HINT" :width="320" />
          </label>

          <div class="af-kinds-grid" :class="{ dimmed: !settings.aiNarration }">
            <div
              v-for="k in NARRATE_KINDS"
              :key="k.id"
              class="af-kind-card"
              :class="{ active: !!settings.narrateKinds[k.id] }"
              :title="k.desc"
            >
              <label class="af-kc-main">
                <input v-model="settings.narrateKinds[k.id]" type="checkbox" />
                <span class="af-kc-body">
                  <b>{{ k.name }}</b>
                  <small>{{ k.desc }}</small>
                </span>
              </label>
              <label
                v-if="k.id === 'combat' || k.id === 'boss'"
                class="af-kc-sub"
                :class="{ active: settings.narrateDefeatNsfw[k.id] }"
                title="開啟後，戰敗時提示詞會提示 AI 在輸出戰敗正文時直接輸出 NSFW 劇情"
              >
                <input v-model="settings.narrateDefeatNsfw[k.id]" type="checkbox" />
                <span>戰敗nsfw</span>
              </label>
            </div>
          </div>

          <label class="af-toggle-card major camp-card" :class="{ active: settings.campNightAi }">
            <input v-model="settings.campNightAi" type="checkbox" />
            <span class="af-tc-text">
              <b>🌙 長休營地 Galgame 敘事：交給 AI 編劇與潤飾</b>
              <small>獨立控制長休營地三幕夜話與自由互動（不受總開關限制）</small>
            </span>
            <Hint :text="CAMP_NIGHT_HINT" :width="320" />
          </label>
        </div>

        <!-- 3. AI 設計 -->
        <div class="af-section">
          <div class="af-sec-head">
            <span class="af-sec-title">🏛️ AI 世界設計</span>
          </div>
          <div class="af-design-list">
            <label
              v-for="d in AI_DESIGNS"
              :key="d.id"
              class="af-toggle-card"
              :class="{ active: !!settings.aiDesign[d.id] }"
            >
              <input v-model="settings.aiDesign[d.id]" type="checkbox" />
              <span class="af-tc-text">
                <b>{{ d.name }}</b>
              </span>
              <Hint :text="DESIGN_HINT[d.id]" :width="300" />
            </label>
            <div v-if="settings.npcLife" class="af-toggle-card af-select-card" :class="{ active: settings.npcLifeAi !== 'off' }">
              <span class="af-tc-text">
                <b>NPC 近況潤飾</b>
                <small v-if="settings.npcLifeAi !== 'off' && !settings.ready('life')" class="warn-txt">尚未設定「NPC 近況」模型來源</small>
              </span>
              <select v-model="settings.npcLifeAi" class="af-select" aria-label="NPC 近況交給 AI 寫的時機">
                <option v-for="o in NPC_LIFE_AI" :key="o.id" :value="o.id">{{ o.name }}</option>
              </select>
              <Hint :text="NPC_LIFE_AI_HINT" :width="300" />
            </div>
          </div>
        </div>

        <!-- 4. 性經歷（成人向，僅開啟性經歷系統時顯示） -->
        <div v-if="settings.sexRecords" class="af-section">
          <div class="af-sec-head">
            <span class="af-sec-title">❤️ 性經歷（成人向）</span>
          </div>
          <label class="af-toggle-card" :class="{ active: settings.sexRecordAi }">
            <input v-model="settings.sexRecordAi" type="checkbox" />
            <span class="af-tc-text">
              <b>親密場景之後自動請 AI 記下</b>
              <small v-if="!settings.ready('sexlog')" class="warn-txt">尚未設定「性經歷記錄」模型來源</small>
            </span>
            <Hint :text="SEX_HINT" :width="320" />
          </label>
        </div>
      </div>

      <footer class="af-foot">
        <span class="af-status">
          {{ settings.ready() ? `目前判定：${settings.judgesWithAi() ? settings.sourceFor('judge').name : '本地規則'}` : '尚未連線 AI 模型' }}
        </span>
        <button type="button" class="af-foot-btn" @click="emit('openSettings', 'models')">
          <GameIcon name="settings" :size="14" /> 模型與進階設定
        </button>
      </footer>
    </section>
  </Transition>
</template>

<style scoped>
.ai-float-window {
  position: fixed;
  top: 64px;
  right: min(84px, 4vw);
  width: min(468px, calc(100vw - 32px));
  max-height: calc(100vh - 80px);
  z-index: 42;
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  background:
    var(--paper-noise),
    linear-gradient(175deg, #f8eed6 0%, #ead8b0 60%, #dec491 100%);
  border: 2.5px solid #9e7332;
  box-shadow:
    0 24px 56px rgba(0, 0, 0, 0.78),
    0 0 0 1px #241406,
    inset 0 0 0 1px rgba(255, 248, 224, 0.72);
  color: #2f1d0d;
  overflow: hidden;
  pointer-events: auto;
}

.af-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  background: linear-gradient(180deg, #4f1f18 0%, #32110c 100%);
  border-bottom: 2px solid #c99a45;
  color: #f8dfa0;
  cursor: grab;
  user-select: none;
  flex: none;
}
.af-head:active { cursor: grabbing; }
.af-title {
  display: flex;
  align-items: center;
  gap: 10px;
}
.af-ico {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 35% 30%, #f0ca72, #9b681d);
  border: 1.5px solid #fff0be;
  color: #2c1506;
  flex: none;
}
.af-title h3 {
  margin: 0;
  font-size: 1.04rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #ffe7a8;
}
.af-title small {
  display: block;
  font-size: 0.75rem;
  color: #dcc38c;
  margin-top: 1px;
}
.af-close {
  width: 32px;
  height: 32px;
  min-height: 0;
  padding: 0;
  border-radius: 6px;
  border: 1px solid rgba(240, 204, 128, 0.55);
  background: rgba(0, 0, 0, 0.28);
  color: #ffe6a8;
  font-size: 1rem;
  font-weight: 800;
  cursor: pointer;
}
.af-close:hover {
  background: rgba(212, 82, 54, 0.55);
  color: #fff;
}

.af-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scrollbar-color: #9e7332 transparent;
}

.af-warn-banner {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(168, 52, 28, 0.14);
  border: 1.5px solid rgba(168, 52, 28, 0.45);
  color: #7c1f10;
  font-size: 0.84rem;
  font-weight: 700;
}
.af-link-btn {
  margin-left: auto;
  padding: 3px 9px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid #963622;
  background: #963622;
  color: #fff6e0;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.af-section {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.af-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.af-sec-title {
  font-size: 0.88rem;
  font-weight: 800;
  color: #5a3414;
  letter-spacing: 0.04em;
}
.af-quick-group {
  display: inline-flex;
  gap: 5px;
}
.af-chip {
  padding: 3px 9px;
  min-height: 0;
  border-radius: 999px;
  border: 1px solid #9c7234;
  background: rgba(255, 250, 236, 0.88);
  color: #4d2e12;
  font-size: 0.76rem;
  font-weight: 800;
  cursor: pointer;
}
.af-chip:hover {
  background: #8c4d18;
  border-color: #8c4d18;
  color: #fff6df;
}

.af-toggle-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 11px;
  border-radius: 7px;
  background: rgba(255, 251, 240, 0.78);
  border: 1.5px solid rgba(154, 114, 54, 0.45);
  cursor: pointer;
  transition: border-color 0.14s, background 0.14s, box-shadow 0.14s;
}
.af-toggle-card.major {
  padding: 10px 12px;
}
.af-toggle-card.active {
  background: linear-gradient(180deg, rgba(255, 249, 224, 0.98), rgba(246, 226, 172, 0.94));
  border-color: #b87e22;
  box-shadow: 0 2px 8px rgba(154, 102, 22, 0.22);
}
.af-toggle-card.camp-card.active {
  background: linear-gradient(180deg, rgba(255, 245, 228, 0.98), rgba(242, 214, 168, 0.95));
  border-color: #9e5226;
}
.af-toggle-card input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: #8f4e16;
  flex: none;
  cursor: pointer;
}
.af-tc-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.af-tc-text b {
  font-size: 0.92rem;
  font-weight: 800;
  color: #2b1808;
  line-height: 1.25;
}
.af-tc-text small {
  font-size: 0.76rem;
  color: #6b4b28;
  line-height: 1.25;
}
.warn-txt {
  color: #a12c1a !important;
  font-weight: 700;
}

.af-kinds-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
  transition: opacity 0.16s;
}
.af-kinds-grid.dimmed {
  opacity: 0.6;
}
.af-kind-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 7px;
  background: rgba(255, 252, 242, 0.75);
  border: 1.5px solid rgba(150, 112, 54, 0.38);
  transition: border-color 0.14s, background 0.14s, transform 0.12s;
}
.af-kind-card:hover {
  border-color: #a66c1c;
  transform: translateY(-1px);
}
.af-kind-card.active {
  background: linear-gradient(180deg, #fff9e4, #f5df9f);
  border-color: #b87e20;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 2px 6px rgba(138, 92, 20, 0.18);
}
.af-kc-main {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  width: 100%;
}
.af-kc-main input[type='checkbox'] {
  width: 17px;
  height: 17px;
  margin-top: 2px;
  accent-color: #8f4e16;
  flex: none;
  cursor: pointer;
}
.af-kc-sub {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 25px;
  align-self: flex-start;
  padding: 2px 8px;
  border-radius: 5px;
  background: rgba(162, 58, 42, 0.08);
  border: 1px solid rgba(162, 58, 42, 0.35);
  color: #6e2418;
  font-size: 0.74rem;
  font-weight: 800;
  line-height: 1.2;
  cursor: pointer;
  user-select: none;
  transition: background 0.14s, border-color 0.14s, color 0.14s;
}
.af-kc-sub:hover {
  border-color: #b53f2a;
  background: rgba(162, 58, 42, 0.15);
}
.af-kc-sub.active {
  background: linear-gradient(180deg, #fae2dc, #f1c3b8);
  border-color: #b53f2a;
  color: #7a1c0d;
}
.af-kc-sub input[type='checkbox'] {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: #a12c1a;
  flex: none;
  cursor: pointer;
}
.af-kc-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.af-kc-body b {
  font-size: 0.88rem;
  font-weight: 800;
  color: #2f1b0a;
  line-height: 1.2;
}
.af-kc-body small {
  font-size: 0.72rem;
  color: #6b4e2d;
  line-height: 1.25;
}

.af-design-list {
  display: grid;
  grid-template-columns: repeat(1, minmax(0, 1fr));
  gap: 6px;
}
.af-select-card {
  cursor: default;
}
.af-select {
  padding: 4px 8px;
  min-height: 0;
  border-radius: 6px;
  border: 1.5px solid #9c7234;
  background: rgba(255, 252, 244, 0.96);
  color: #2f1b0a;
  font-size: 0.82rem;
  font-weight: 800;
  cursor: pointer;
}

.af-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 14px;
  background: rgba(98, 66, 28, 0.14);
  border-top: 1px solid rgba(146, 108, 48, 0.38);
  flex: none;
}
.af-status {
  font-size: 0.78rem;
  font-weight: 700;
  color: #5b3b1a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.af-foot-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  min-height: 0;
  border-radius: 6px;
  border: 1.5px solid #8f6326;
  background: linear-gradient(180deg, #fff6dc, #e5c686);
  color: #3a200b;
  font-size: 0.8rem;
  font-weight: 800;
  cursor: pointer;
  flex: none;
}
.af-foot-btn:hover {
  filter: brightness(1.06);
}

.ai-float-pop-enter-active,
.ai-float-pop-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.ai-float-pop-enter-from,
.ai-float-pop-leave-to {
  opacity: 0;
}
</style>

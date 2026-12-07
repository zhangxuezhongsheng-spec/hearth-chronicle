<script setup lang="ts">
import { computed, ref } from 'vue'
import { attrName, locationById } from '@/engine/data'
import { cellName, effectiveKind, linkTargetName, position } from '@/engine/grid'
import { sceneSpots } from '@/engine/landmarks'
import { formatTime } from '@/engine/state'
import { DAY_PHASE_LABEL, resolveDayPhase } from '@/engine/atmosphere'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import GameIcon from '@/components/ui/GameIcon.vue'
import LogView from '@/components/LogView.vue'

defineProps<{
  pendingSkills: boolean
  suggestionCount: number
  readyQuests: number
  enslaved: boolean
  canAskMaster: boolean
  ownsSlaves: boolean
}>()

const emit = defineEmits<{
  openParty: []
  openInventory: []
  openRelations: []
  openNotebook: []
  openCraft: []
  openContract: []
  openSlaves: []
  openSaves: []
  openSettings: [section?: string]
  openPlace: []
  openRest: []
  openWorldMap: []
  switchTab: [tab: 'prompts' | 'content']
  quickSave: []
  quickLoad: []
  goHome: []
}>()

const game = useGame()
const settings = useSettings()
const s = computed(() => game.state!)
const loc = computed(() => locationById(s.value.location))
const moreOpen = ref(false)

const clock = computed(() => formatTime(s.value.time).split(' ').at(-1) ?? '08:00')
const hour = computed(() => s.value.time.hour ?? 8)
const periodLabel = computed(() => DAY_PHASE_LABEL[resolveDayPhase(hour.value)])

/** 最近一條日誌的檢定或摘要，用在墨綠黑板展示（仿參考圖右上角黑板＋火漆印章） */
const latestReport = computed(() => s.value.reports.at(-1))
const latestCheck = computed(() => latestReport.value?.check)

const sealGlyph = computed(() => {
  const c = latestCheck.value
  if (c) {
    if (c.degree === 'critical') return { text: '大成', tone: 'good' }
    if (c.degree === 'success' || c.degree === 'partial') return { text: '成', tone: 'good' }
    return { text: '敗', tone: 'bad' }
  }
  const res = latestReport.value?.outcome?.result
  if (res === 'victory' || res === 'success') return { text: '成', tone: 'good' }
  if (res === 'defeat' || res === 'fail') return { text: '敗', tone: 'bad' }
  return null
})

const spotLabel = computed(() => {
  const c = game.cell
  if (c.kind === 'link') return linkTargetName(s.value) ?? '通道'
  const p = position(s.value)
  const spotName = sceneSpots(s.value).get(`${p.x},${p.y}`)
  if (spotName) return spotName
  return c.name || cellName(effectiveKind(c)) || game.area.name
})

function closeAnd(fn: () => void) {
  moreOpen.value = false
  fn()
}
</script>

<template>
  <aside class="log-tome">
    <!-- 左側立體暗棕星紋書脊 -->
    <div class="tome-spine" aria-hidden="true">
      <span class="spine-cap top" />
      <div class="spine-ornaments">
        <span v-for="n in 8" :key="n" class="star-mark">✦</span>
      </div>
      <span class="spine-cap bot" />
    </div>

    <!-- 右側羊皮紙書頁主體 -->
    <div class="tome-page parchment">
      <!-- 卷軸頂部一體化精簡工具列（取代舊版頂欄與多餘按鈕） -->
      <header class="tome-toolbar">
        <div class="tool-left">
          <button type="button" class="medallion-btn" title="隊伍與角色檔案" @click="emit('openParty')">
            <span class="med-ring"><GameIcon name="users" :size="14" /></span>
            <span>隊伍</span>
            <b v-if="pendingSkills" class="pip gold">!</b>
          </button>
          <button type="button" class="medallion-btn" title="行囊與裝備" @click="emit('openInventory')">
            <span class="med-ring"><GameIcon name="backpack" :size="14" /></span>
            <span>行囊</span>
          </button>
          <button type="button" class="medallion-btn" title="冒險筆記與委託" @click="emit('openNotebook')">
            <span class="med-ring"><GameIcon name="notebook" :size="14" /></span>
            <span>手冊</span>
            <b v-if="readyQuests" class="pip gold">{{ readyQuests }}</b>
          </button>
          <button type="button" class="medallion-btn" title="工藝製作" @click="emit('openCraft')">
            <span class="med-ring"><GameIcon name="tools" :size="14" /></span>
            <span>工藝</span>
          </button>
        </div>

        <div class="tool-right">
          <button type="button" class="medallion-btn slim" title="存檔與讀檔" @click="emit('openSaves')">
            <span class="med-ring"><GameIcon name="saves" :size="13" /></span>
            <span>存檔</span>
          </button>
          <button type="button" class="medallion-btn slim" title="系統設定" @click="emit('openSettings')">
            <span class="med-ring"><GameIcon name="settings" :size="13" /></span>
            <span>設定</span>
          </button>
          <div class="more-wrap">
            <button type="button" class="medallion-btn slim" :class="{ on: moreOpen }" title="更多功能（世界、關係、快存、語言、首頁）" @click="moreOpen = !moreOpen">
              <span class="med-ring"><GameIcon name="more" :size="14" /></span>
            </button>
            <div v-if="moreOpen" class="more-pop">
              <button type="button" @click="closeAnd(() => emit('openRelations'))">
                <GameIcon name="heart" :size="13" /><span>人際關係</span><b v-if="suggestionCount" class="m-badge">{{ suggestionCount }}</b>
              </button>
              <button type="button" @click="closeAnd(() => emit('openWorldMap'))">
                <GameIcon name="map" :size="13" /><span>世界地圖</span>
              </button>
              <button v-if="enslaved" type="button" @click="closeAnd(() => emit('openContract'))">
                <GameIcon name="lock" :size="13" /><span>奴隸契約</span><b v-if="canAskMaster" class="m-badge">!</b>
              </button>
              <button v-if="ownsSlaves" type="button" @click="closeAnd(() => emit('openSlaves'))">
                <GameIcon name="link" :size="13" /><span>我的奴隸</span>
              </button>
              <hr />
              <button type="button" @click="closeAnd(() => emit('quickSave'))">
                <GameIcon name="save" :size="13" /><span>快速存檔 (F8)</span>
              </button>
              <button type="button" @click="closeAnd(() => emit('quickLoad'))">
                <GameIcon name="load" :size="13" /><span>快速讀檔 (F9)</span>
              </button>
              <button type="button" @click="closeAnd(() => emit('switchTab', 'prompts'))">
                <GameIcon name="script" :size="13" /><span>提示詞與正則</span>
              </button>
              <button type="button" @click="closeAnd(() => emit('switchTab', 'content'))">
                <GameIcon name="world" :size="13" /><span>世界編輯器</span>
              </button>
              <hr />
              <div class="lang-row">
                <GameIcon name="globe" :size="13" />
                <span>介面語言</span>
                <select v-model="settings.uiLanguage" data-no-convert aria-label="介面語言">
                  <option value="zh-Hant">繁體</option>
                  <option value="zh-Hans">简体</option>
                </select>
              </div>
              <button type="button" class="danger-item" @click="closeAnd(() => emit('goHome'))">
                <GameIcon name="home" :size="13" /><span>保存並返回首頁</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <!-- 墨綠黑板風格：當前場景與最新檢定速覽板 -->
      <section class="slate-card">
        <div class="slate-banner">
          <span class="banner-loc"><b>{{ game.area.name }}</b><small>{{ loc.name }}</small></span>
          <span class="banner-time">{{ clock }}・{{ periodLabel }}</span>
        </div>

        <div class="slate-body">
          <template v-if="latestCheck">
            <div class="check-grid">
              <div class="chk-row"><span>屬性</span><b>{{ latestCheck.attr ? attrName(latestCheck.attr) : '檢定' }}</b></div>
              <div class="chk-row"><span>難度</span><b>DC {{ latestCheck.dc }}</b></div>
              <div class="chk-row"><span>擲骰</span><b>{{ latestCheck.roll ?? '-' }}</b></div>
              <div class="chk-row total"><span>合計</span><b>{{ latestCheck.total }}</b></div>
            </div>
          </template>
          <template v-else>
            <div class="slate-quick">
              <div class="quick-spot">
                <small>當前駐足</small>
                <b>{{ spotLabel }}</b>
              </div>
              <div class="quick-btns">
                <button type="button" class="slate-btn" @click="emit('openPlace')">
                  <GameIcon name="door" :size="12" />場所互動
                </button>
                <button type="button" class="slate-btn" @click="emit('openRest')">
                  <GameIcon name="bed" :size="12" />休整 / 施法
                </button>
              </div>
            </div>
          </template>
        </div>

        <!-- 復古紅火漆印章 -->
        <div v-if="sealGlyph" class="wax-stamp" :class="sealGlyph.tone" aria-hidden="true">
          <span>{{ sealGlyph.text }}</span>
        </div>
      </section>

      <!-- 羊皮紙冒險日誌正文＋底部主動行動欄 -->
      <div class="tome-log-host">
        <LogView @settings="emit('openSettings', 'models')" />
      </div>
    </div>
  </aside>
</template>

<style scoped>
.log-tome {
  position: relative;
  display: flex;
  height: 100%;
  min-height: 0;
  width: 100%;
  border-radius: 10px;
  box-shadow:
    0 22px 54px rgba(0, 0, 0, 0.82),
    0 6px 18px rgba(0, 0, 0, 0.55),
    0 0 0 1px rgba(196, 152, 74, 0.45);
  z-index: 12;
}

/* 左側立體暗棕星紋書脊（懸浮古籍圓角包邊） */
.tome-spine {
  position: relative;
  width: 22px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-radius: 10px 0 0 10px;
  background:
    linear-gradient(90deg, #1b1109 0%, #4b321d 28%, #6d4b2a 48%, #3c2615 76%, #1c1109 100%);
  border: 1px solid #a67f40;
  border-right: 1px solid #2b1a0c;
  box-shadow: inset 0 0 8px rgba(0, 0, 0, 0.65);
}
.spine-cap {
  width: 18px;
  height: 12px;
  border-radius: 3px;
  background: linear-gradient(180deg, #f0cf80, #a87b30 60%, #6b4915);
  border: 1px solid #3c260a;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.55);
}
.spine-ornaments {
  display: flex;
  flex-direction: column;
  gap: 24px;
  color: rgba(235, 194, 112, 0.62);
  font-size: 10px;
  text-shadow: 0 1px 2px #000;
}

/* 懸浮羊皮紙書頁（帶右緣厚度與柔和光暈，留出滿滿呼吸感） */
.tome-page {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 16px 12px 15px;
  border-radius: 0 10px 10px 0;
  background:
    var(--paper-noise),
    radial-gradient(circle at 80% 10%, rgba(255, 250, 232, 0.62), transparent 55%),
    linear-gradient(90deg, #cfb584 0%, #ead9b4 3%, #f5ead1 14%, #f2e4c6 88%, #e0c99a 100%);
  border: 1.5px solid #96723c;
  border-left: 1px solid rgba(114, 78, 34, 0.45);
  box-shadow: inset -4px 0 10px rgba(108, 72, 28, 0.16), inset 0 1px 0 rgba(255, 250, 232, 0.65);
  overflow: hidden;
}

/* 頂部燙金工具列 */
.tome-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding-bottom: 7px;
  margin-bottom: 8px;
  border-bottom: 1.5px solid rgba(142, 102, 46, 0.45);
  flex: none;
}
.tool-left, .tool-right {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-wrap: nowrap;
}

.medallion-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px 2px 2px;
  min-height: 0;
  border: none;
  background: transparent;
  box-shadow: none;
  color: #462e18;
  font-size: 0.74rem;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  border-radius: 999px;
  transition: background 0.14s, color 0.14s;
}
.medallion-btn:hover, .medallion-btn.on {
  background: rgba(154, 112, 48, 0.16);
  color: #823618;
}
.medallion-btn.slim {
  padding-right: 4px;
  font-size: 0.72rem;
}
.med-ring {
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 35% 30%, #4d3824, #261a10);
  border: 1.5px solid #c99b48;
  color: #f3d284;
  box-shadow: 0 2px 5px rgba(40, 24, 10, 0.35);
}
.pip {
  position: absolute;
  top: -2px;
  left: 16px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 999px;
  background: #c83e2b;
  color: #fff;
  font: 800 10px/14px system-ui, sans-serif;
  text-align: center;
}
.pip.gold {
  background: #c9861f;
  color: #fff8e2;
}

.more-wrap {
  position: relative;
}
.more-pop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 184px;
  padding: 6px;
  border-radius: 6px;
  background: linear-gradient(180deg, #f8edd4, #e6d1a4);
  border: 1.5px solid #8f6934;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.more-pop button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  min-height: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  box-shadow: none;
  color: #3a2514;
  font-size: 0.78rem;
  text-align: left;
  cursor: pointer;
}
.more-pop button:hover {
  background: rgba(154, 112, 48, 0.2);
  color: #7c2c16;
}
.more-pop button.danger-item { color: #8c2c1c; }
.more-pop hr {
  border: none;
  border-top: 1px solid rgba(132, 94, 42, 0.3);
  margin: 3px 0;
}
.m-badge {
  margin-left: auto;
  padding: 0 5px;
  border-radius: 8px;
  background: #b83a24;
  color: #fff;
  font-size: 0.68rem;
}
.lang-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  font-size: 0.78rem;
  color: #4f351e;
}
.lang-row select {
  margin-left: auto;
  padding: 2px 4px;
  min-height: 0;
  font-size: 0.74rem;
  background: #fff9ec;
  border: 1px solid #a68248;
  color: #332010;
}

/* 墨綠黑板場景／檢定卡 */
.slate-card {
  position: relative;
  flex: none;
  margin-bottom: 10px;
  border-radius: 5px;
  background:
    radial-gradient(circle at 20% 20%, rgba(56, 98, 76, 0.35), transparent 65%),
    linear-gradient(180deg, #16332a 0%, #10261f 100%);
  border: 2px solid #8c6a34;
  box-shadow: 0 4px 12px rgba(45, 30, 12, 0.32), inset 0 0 0 1px rgba(242, 208, 132, 0.22);
  color: #e6ead8;
}
.slate-banner {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px;
  background: linear-gradient(180deg, #d8ba7c, #b59252);
  color: #2d1c0c;
  border-bottom: 1px solid #6c4c1e;
}
.banner-loc {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.banner-loc b {
  font-size: 0.88rem;
  font-weight: 900;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.banner-loc small {
  font-size: 0.72rem;
  color: #54391a;
  white-space: nowrap;
}
.banner-time {
  font-size: 0.72rem;
  font-weight: 700;
  color: #4a3114;
  white-space: nowrap;
}

.slate-body {
  padding: 8px 12px;
}
.check-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding-right: 42px;
}
.chk-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.chk-row span {
  font-size: 0.68rem;
  color: #9ab8a8;
}
.chk-row b {
  font-size: 0.96rem;
  color: #f4e6c2;
  font-variant-numeric: tabular-nums;
}
.chk-row.total b {
  color: #ffd778;
  font-size: 1.06rem;
}

.slate-quick {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-right: 40px;
}
.quick-spot {
  min-width: 0;
}
.quick-spot small {
  display: block;
  font-size: 0.66rem;
  color: #8eb09e;
}
.quick-spot b {
  display: block;
  font-size: 0.86rem;
  color: #f3e8cc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.quick-btns {
  display: flex;
  gap: 6px;
  flex: none;
}
.slate-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid #967740;
  background: rgba(240, 212, 146, 0.12);
  color: #f3dc9e;
  font-size: 0.74rem;
  cursor: pointer;
}
.slate-btn:hover {
  background: rgba(240, 212, 146, 0.25);
  border-color: #f0cf80;
}

.wax-stamp {
  position: absolute;
  right: 8px;
  bottom: -14px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 32% 28%, #d64632, #8e1e13 65%, #5c1009 100%);
  border: 2px solid #b83424;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.45), inset 0 0 0 2px rgba(255, 198, 170, 0.35);
  color: #fae3c2;
  font-weight: 900;
  font-size: 0.88rem;
  transform: rotate(-10deg);
  pointer-events: none;
  z-index: 3;
}
.wax-stamp.bad {
  background: radial-gradient(circle at 32% 28%, #6d4848, #3d2124 65%, #231114 100%);
  border-color: #825656;
}

/* 讓內嵌的 LogView 無縫融入羊皮紙書頁、撐滿剩餘高度 */
.tome-log-host {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.tome-log-host :deep(.panel.log) {
  flex: 1;
  min-height: 0;
  margin-bottom: 0;
  padding: 4px 0 0;
  background: transparent;
  border: none;
  box-shadow: none;
}
.tome-log-host :deep(.log-head) {
  padding-bottom: 5px;
  border-bottom-color: rgba(132, 96, 44, 0.32);
}
.tome-log-host :deep(.log-head h2) {
  font-size: 0.92rem;
  color: #543418;
}
.tome-log-host :deep(.feed) {
  flex: 1;
  height: auto !important;
  min-height: 0 !important;
  padding: 8px 6px 4px 2px;
  scrollbar-color: #a68248 transparent;
}
.tome-log-host :deep(.report) {
  background: rgba(255, 251, 240, 0.66) !important;
  border: 1px solid rgba(154, 118, 62, 0.36) !important;
  box-shadow: 0 2px 8px rgba(68, 44, 18, 0.07) !important;
  margin-bottom: 10px;
  padding: 10px 12px;
}
.tome-log-host :deep(.battle-report),
.tome-log-host :deep(.steps),
.tome-log-host :deep(.timeline) {
  background: rgba(246, 234, 206, 0.72) !important;
  border-color: rgba(154, 118, 62, 0.34) !important;
  color: #3a2614 !important;
}
.tome-log-host :deep(.battle-report) {
  padding: 8px 10px;
  border-radius: 5px;
  border: 1px solid rgba(154, 118, 62, 0.34);
}
.tome-log-host :deep(.timeline > div) {
  border-bottom: 1px dashed rgba(142, 102, 46, 0.22);
  padding: 3px 0;
}
.tome-log-host :deep(.action-bar) {
  border-top: 1.5px solid rgba(142, 102, 46, 0.42);
  padding-top: 7px;
  margin-top: 4px;
}
.tome-log-host :deep(.action-row) {
  gap: 5px;
}
.tome-log-host :deep(.action-row h3) {
  font-size: 0.82rem;
  color: #543418;
}
.tome-log-host :deep(.action-row select) {
  font-size: 0.76rem;
  padding: 3px 6px;
  min-height: 28px;
}
.tome-log-host :deep(.send) {
  flex: 1 1 100%;
}
.tome-log-host :deep(.send textarea.free) {
  background: rgba(255, 252, 242, 0.88);
  border-color: #a88346;
  color: #2f1d0e;
  font-size: 0.84rem;
}
.tome-log-host :deep(.send button.primary) {
  background: linear-gradient(180deg, #f0d284, #be8a2e);
  color: #2b1808;
  border: 1.5px solid #7c5216;
  font-weight: 900;
  letter-spacing: 0.14em;
  padding: 6px 16px;
  box-shadow: 0 2px 6px rgba(96, 62, 16, 0.3);
}
</style>

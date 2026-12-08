<script setup lang="ts">
import { ref } from 'vue'
import { useSettings } from '@/stores/settings'
import GameIcon from '@/components/ui/GameIcon.vue'
import LogView from '@/components/LogView.vue'

defineProps<{
  pendingSkills?: boolean
  suggestionCount?: number
  readyQuests?: number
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

const settings = useSettings()
const moreOpen = ref(false)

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
      <!-- 卷軸頂部精簡大字工具列（工藝｜快存・快讀・存檔・設定・更多） -->
      <header class="tome-toolbar">
        <div class="tool-left">
          <button type="button" class="medallion-btn craft-btn" title="工藝製作" @click="emit('openCraft')">
            <span class="med-ring"><GameIcon name="tools" :size="15" /></span>
            <span>工藝</span>
          </button>
        </div>

        <div class="tool-right">
          <button type="button" class="medallion-btn save-quick" title="快速存檔 (F8)" @click="emit('quickSave')">
            <span class="med-ring"><GameIcon name="save" :size="14" /></span>
            <span>快存</span>
          </button>
          <button type="button" class="medallion-btn load-quick" title="快速讀檔 (F9)" @click="emit('quickLoad')">
            <span class="med-ring"><GameIcon name="load" :size="14" /></span>
            <span>快讀</span>
          </button>
          <button type="button" class="medallion-btn" title="存檔與讀檔管理" @click="emit('openSaves')">
            <span class="med-ring"><GameIcon name="saves" :size="14" /></span>
            <span>存檔</span>
          </button>
          <button type="button" class="medallion-btn" title="系統設定" @click="emit('openSettings')">
            <span class="med-ring"><GameIcon name="settings" :size="14" /></span>
            <span>設定</span>
          </button>
          <div class="more-wrap">
            <button type="button" class="medallion-btn icon-only" :class="{ on: moreOpen }" title="更多功能（世界地圖、提示詞、世界編輯器、語言、首頁）" @click="moreOpen = !moreOpen">
              <span class="med-ring"><GameIcon name="more" :size="15" /></span>
            </button>
            <div v-if="moreOpen" class="more-pop">
              <button type="button" @click="closeAnd(() => emit('openWorldMap'))">
                <GameIcon name="map" :size="14" /><span>世界地圖</span>
              </button>
              <button v-if="enslaved" type="button" @click="closeAnd(() => emit('openContract'))">
                <GameIcon name="lock" :size="14" /><span>奴隸契約</span><b v-if="canAskMaster" class="m-badge">!</b>
              </button>
              <button v-if="ownsSlaves" type="button" @click="closeAnd(() => emit('openSlaves'))">
                <GameIcon name="link" :size="14" /><span>我的奴隸</span>
              </button>
              <hr />
              <button type="button" @click="closeAnd(() => emit('switchTab', 'prompts'))">
                <GameIcon name="script" :size="14" /><span>提示詞與正則</span>
              </button>
              <button type="button" @click="closeAnd(() => emit('switchTab', 'content'))">
                <GameIcon name="world" :size="14" /><span>世界編輯器</span>
              </button>
              <hr />
              <div class="lang-row">
                <GameIcon name="globe" :size="14" />
                <span>介面語言</span>
                <select v-model="settings.uiLanguage" data-no-convert aria-label="介面語言">
                  <option value="zh-Hant">繁體</option>
                  <option value="zh-Hans">简体</option>
                </select>
              </div>
              <button type="button" class="danger-item" @click="closeAnd(() => emit('goHome'))">
                <GameIcon name="home" :size="14" /><span>保存並返回首頁</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <!-- 羊皮紙冒險日誌正文＋底部主動行動欄（檢定黑板已全量移至地圖板底部，閱讀區更寬敞！） -->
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

/* 頂部燙金大字工具列 */
.tome-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 9px;
  margin-bottom: 8px;
  border-bottom: 1.5px solid rgba(142, 102, 46, 0.48);
  flex: none;
}
.tool-left, .tool-right {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}

.medallion-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px 3px 3px;
  min-height: 30px;
  border: 1.5px solid rgba(154, 112, 48, 0.65);
  background: linear-gradient(180deg, rgba(255, 250, 236, 0.92), rgba(235, 214, 170, 0.92));
  box-shadow: 0 2px 6px rgba(58, 36, 12, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  color: #3a220e;
  font-size: 0.84rem;
  font-weight: 800;
  letter-spacing: 0.03em;
  white-space: nowrap;
  cursor: pointer;
  border-radius: 999px;
  transition: transform 0.12s, background 0.14s, border-color 0.14s, color 0.14s, box-shadow 0.14s;
}
.medallion-btn:hover, .medallion-btn.on {
  background: linear-gradient(180deg, #fff8e2, #edd294);
  border-color: #a86b1a;
  color: #7c2c12;
  box-shadow: 0 3px 10px rgba(130, 74, 18, 0.28);
  transform: translateY(-1px);
}
.medallion-btn.craft-btn {
  border-color: #b47824;
  background: linear-gradient(180deg, #fff4d2, #e9c983);
  color: #4f2508;
}
.medallion-btn.save-quick .med-ring {
  background: radial-gradient(circle at 35% 30%, #2d6649, #153826);
  border-color: #7cd49c;
  color: #dcffe8;
}
.medallion-btn.load-quick .med-ring {
  background: radial-gradient(circle at 35% 30%, #2b547a, #142c44);
  border-color: #82c8f4;
  color: #e0f5ff;
}
.medallion-btn.icon-only {
  padding: 3px;
}
.med-ring {
  width: 24px;
  height: 24px;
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

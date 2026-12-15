<script setup lang="ts">
import { ref } from 'vue'
import { useSettings } from '@/stores/settings'
import { useAchievements } from '@/stores/achievements'
import GameIcon from '@/components/ui/GameIcon.vue'
import LogView from '@/components/LogView.vue'

const achievements = useAchievements()

defineProps<{
  compact?: boolean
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
  hideTome: []
}>()

const settings = useSettings()
const moreOpen = ref(false)

function closeAnd(fn: () => void) {
  moreOpen.value = false
  fn()
}
</script>

<template>
  <aside class="log-tome" :class="{ compact }">
    <!-- 左側立體暗棕星紋書脊 -->
    <div class="tome-spine" aria-hidden="true">
      <span class="spine-cap top" />
      <div class="spine-ornaments">
        <span v-for="n in 4" :key="n" class="star-mark">{{ ['✥','☼','⚜','✥'][n-1] }}</span>
      </div>
      <span class="spine-cap bot" />
    </div>

    <!-- 右側羊皮紙書頁主體（compact 模式下切為半透明琉璃暗金底，保留高對比淺字色） -->
    <div class="tome-page" :class="{ parchment: !compact, 'glass-sheet': compact }">
      <!-- 卷軸頂部精簡大字工具列（工藝｜快存・快讀・存檔・設定・更多） -->
      <header class="tome-toolbar">
        <div class="tool-left">
          <button type="button" class="medallion-btn craft-btn" title="工藝製作" @click="emit('openCraft')">
            <span class="med-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 5L8 2l5 5-2 2-2-1-4 4-3-3 4-3z M10 10l10 10 M4 21l6-6 M14 10l5-7 2 2-4 7"/></svg></span>
            <span>工藝</span>
          </button>
        </div>

        <div class="tool-right">
          <button type="button" class="medallion-btn save-quick" title="快速存檔 (F8)" @click="emit('quickSave')">
            <span class="med-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 3h16v17H4z M7 3v17 M11 11l3 3 3-3 M14 6v8 M11 17h6"/></svg></span>
            <span>快存</span>
          </button>
          <button type="button" class="medallion-btn load-quick" title="快速讀檔 (F9)" @click="emit('quickLoad')">
            <span class="med-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 3h16v17H4z M7 3v17 M11 10l3-3 3 3 M14 7v8 M11 17h6"/></svg></span>
            <span>快讀</span>
          </button>
          <button type="button" class="medallion-btn" title="存檔與讀檔管理" @click="emit('openSaves')">
            <span class="med-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 11V8Q2 4 6 4h12q4 0 4 4v3z M3 11v9h18v-9 M7 4v16 M17 4v16 M11 11v4h2v-4"/></svg></span>
            <span>存檔</span>
          </button>
          <button type="button" class="medallion-btn" title="系統設定" @click="emit('openSettings')">
            <span class="med-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 8a4 4 0 1 1 3 3L6 21l-3-3z M7 15l3 3 M5 17l2 2 M16 6h1"/></svg></span>
            <span>設定</span>
          </button>
          <div class="more-wrap">
            <button type="button" class="medallion-btn icon-only" aria-label="更多功能" :class="{ on: moreOpen }" title="更多功能（世界地圖、提示詞、世界編輯器、語言、首頁）" @click="moreOpen = !moreOpen">
              <span class="med-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z M5 5l2 2 M19 5l-2 2 M5 19l2-2 M19 19l-2-2"/></svg></span>
            </button>
            <div v-if="moreOpen" class="more-pop">
              <button type="button" @click="closeAnd(() => achievements.openDialog('dice'))">
                <span>🎲</span><span>骰子工坊</span>
              </button>
              <button type="button" @click="closeAnd(() => achievements.openDialog('achievements'))">
                <span>🏆</span><span>成就殿堂</span><b v-if="achievements.unreadCount > 0" class="m-badge">{{ achievements.unreadCount }}</b>
              </button>
              <hr />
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
          <button
            v-if="compact"
            type="button"
            class="compact-min-btn"
            aria-label="收起日誌視窗"
            title="收起冒險日誌"
            @click="emit('hideTome')"
          >−</button>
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
  position:relative; display:flex; width:100%; height:100%; min-height:0;
  border-radius:5px; isolation:isolate;
  background:#41271b;
  box-shadow:0 17px 34px #100703c9, -4px 5px 9px #11080399, 0 0 0 1px #1e100b;
  --cast:linear-gradient(90deg,#38200f,#956334 11%,#f2cf89 29%,#ac783b 49%,#73461e 78%,#cd9c51 91%,#36200f);
}
.log-tome::before,.log-tome::after {
  content:""; position:absolute; left:24px; right:0; height:10px; z-index:1; pointer-events:none;
  background:repeating-linear-gradient(125deg,transparent 0 3px,#24110d99 3px 4px,#e0aa643b 4px 5px),
    linear-gradient(#1b100d,#91654b 22%,#57392a 45%,#352016 76%,#ae7545 88%,#20100a);
  box-shadow:0 2px 4px #32190a88;
}
.log-tome::before {top:0}
.log-tome::after {bottom:0;transform:scaleY(-1)}
.tome-spine {
  position:relative; flex:0 0 39px; z-index:2; border-radius:5px;
  background:var(--paper-noise),linear-gradient(90deg,#21120e,#503426 13%,#76503b 31%,#59372b 51%,#392118 80%,#21110a 95%,#734e36);
  box-shadow:inset 0 0 0 1px #261307, inset 2px 0 #daa97466,4px 0 9px #31150570;
}
.spine-cap {
  position:absolute; left:3px; width:33px; height:24px; border-radius:48% 48% 12% 12%;
  background:linear-gradient(#fad88f99,transparent 22%,#2d180c 27%,transparent 34% 68%,#422408 72%,#efc978 78%,#492915 88%,#ba8843),
    repeating-linear-gradient(90deg,transparent 0 3px,#32190777 3px 4px),var(--cast);
  box-shadow:0 2px 3px #160902, inset 0 0 0 1px #46290f;
}
.spine-cap.top {top:-15px}
.spine-cap.bot {bottom:-15px;transform:rotate(180deg)}
.spine-ornaments {position:absolute;inset:20px 4px;display:grid;grid-template-rows:repeat(4,1fr)}
.star-mark {
  display:grid;place-items:center;position:relative;color:#dcaf62;text-shadow:0 2px 2px #160904;
  font:18px Georgia,serif;border-block:3px double #200f09a8;box-shadow:inset 0 1px #e0b87d5c,0 1px #d9a56666;
}
.star-mark::before {content:"";position:absolute;inset:6% 1px;background:linear-gradient(90deg,#bd8e5555,#e6c28c99,#96664466);
 clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%,50% 0,50% 4%,4% 50%,50% 96%,96% 50%,50% 4%)}
.tome-page.parchment {
  flex:1; min-width:0; display:flex; flex-direction:column; padding:18px 19px 21px 21px;
  border:0; border-right:12px solid transparent;border-radius:0; overflow:hidden;
  background:var(--paper-noise) padding-box,
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='420' height='460'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.035 .062' numOctaves='5' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .21 0 0 0 0 .094 0 0 0 0 .01 0 0 0 .16 -.054'/%3E%3C/filter%3E%3Cpath filter='url(%23p)' d='M0 0h420v460H0z'/%3E%3C/svg%3E") padding-box,
    radial-gradient(ellipse at 35% 23%,#fff9e599,transparent 68%) padding-box,
    radial-gradient(ellipse at 95% 90%,#a47b4a33,transparent 54%) padding-box,
    linear-gradient(90deg,#a78a62,#dfc8a2 3%,#ecdcbd 12%,#e6d4b4 94%,#d2b891 99%,#9c794e) padding-box,
    linear-gradient(90deg,#382419 97%,#80573d 98%,#351e15) border-box;
  box-shadow:inset 0 0 22px #66320e55,inset -3px 0 #fff0cb66;
}
.tome-toolbar,.tool-left,.tool-right,.medallion-btn {display:flex;align-items:center}
.tome-toolbar {justify-content:space-between;gap:6px;margin:0 1px 5px;flex:none}
.tool-right {flex:1;justify-content:space-between;gap:4px}
.medallion-btn {
  gap:6px;padding:2px;min-height:36px;white-space:nowrap;cursor:pointer;
  color:#51351f;font-size:.86rem;font-weight:700;letter-spacing:.06em;
  border:none;background:none;box-shadow:none;text-shadow:0 1px #fff4cf;transition:transform .16s;
}
.medallion-btn:hover,.medallion-btn.on {transform:translateY(-2px);color:#842f18;background:none;box-shadow:none}
.med-ring {
  display:grid;place-items:center;box-sizing:border-box;width:32px;height:32px;border-radius:50%;border:3px solid transparent;
  background:radial-gradient(circle at 40% 28%,#344059,#101a29 55%,#060a11) padding-box,
    conic-gradient(#ffd98d,#674221,#d6a660,#593311,#e1b977,#ffdf98) border-box;
  box-shadow:0 0 0 1px #5c3a1c,0 2px 4px #382009aa,inset 0 0 0 1px #140b08,inset 0 2px 3px #000;
}
.med-ring svg {width:19px;height:19px;fill:#b982344d;stroke:#eac481;stroke-width:1.65;stroke-linejoin:round;stroke-linecap:round;filter:drop-shadow(0 1px 1px black)}
.medallion-btn:hover .med-ring {filter:brightness(1.22)}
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
  font-weight: 800;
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
  font-weight: 800;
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
  font-weight: 800;
  letter-spacing: 0.14em;
  padding: 6px 16px;
  box-shadow: 0 2px 6px rgba(96, 62, 16, 0.3);
}

.tome-log-host :deep(.log-head) {gap:7px 10px;justify-content:center;padding:0 0 8px}
.tome-log-host :deep(.log-head .spacer) {order:1;flex:0 0 100%;height:0;margin-top:-7px}
.tome-log-host :deep(.log-head label) {order:2}
.tome-log-host :deep(.log-head h2) {
  position:relative;box-sizing:border-box;flex:1 0 100%;justify-content:center;letter-spacing:.25em;
  padding:6px 22px;color:#41270e;font-size:1.04rem;text-shadow:0 1px #f8dfa5;
  border:3px double #694222;border-radius:18px 4px;
  background:var(--paper-noise),linear-gradient(#ebcd8e,#ba9156 18%,#d9b677 48%,#bd9358 87%,#89612f);
  box-shadow:inset 0 0 0 1px #ffe2a7,inset 0 0 8px #5d361a77,0 2px 4px #381f0d70;
}
.tome-log-host :deep(.log-head h2::before),.tome-log-host :deep(.log-head h2::after) {
  content:"";position:absolute;left:10px;width:10px;height:10px;border-radius:50%;
  background:radial-gradient(circle at 34% 26%,#ffecb3,#b58341 38%,#40230e 76%);box-shadow:0 1px 2px #351a08;
}
.tome-log-host :deep(.log-head h2::after) {left:auto;right:10px}
.tome-log-host :deep(.log-head label) {font-size:.76rem;gap:1px;color:#563a24}
.tome-log-host :deep(.log-head input) {accent-color:#77502b}
.tome-log-host :deep(.feed) {scrollbar-width:thin;scrollbar-color:#384455 #97704424;padding:12px 10px 6px}
.tome-log-host :deep(.empty) {margin:12% auto 0;max-width:22em;line-height:2;color:#705134}
.tome-log-host :deep(.empty::before) {
  content:"✧ ─── ✵ ─── ✧";display:block;color:#986b36;letter-spacing:3px;margin-bottom:14px;font:20px Georgia,serif;
}
.tome-log-host :deep(.action-bar) {border-top:3px double #8e673e77;padding-top:10px}
.tome-log-host :deep(.action-row select) {background:#fff7dc55;border:1px solid #986d3f88;color:#56371d;max-width:145px}
.tome-log-host :deep(.action-row) {column-gap:4px;container-type:inline-size}
.tome-log-host :deep(select.target) {width:145px}
.tome-log-host :deep(select.ability) {max-width:115px}
.tome-log-host :deep(.send) {align-items:center;margin-top:6px}
.tome-log-host :deep(.send textarea.free) {
  background:#fff4ce26;border:0;border-bottom:1px solid #866139;border-radius:0;
  box-shadow:inset 0 -1px #fff3cf;font-size:.93rem;padding-inline:6px;
}
.tome-log-host :deep(.send button.primary) {
  border:3px double #65431d;border-radius:6px;color:#792610;text-shadow:0 1px #fff6ce;
  background:linear-gradient(90deg,#81511e,#f1d08d 4%,transparent 8% 92%,#f1d08d 96%,#81511e),
    linear-gradient(#99612a,#e2bd7d 12%,#fff6d7 39%,#f4deb1 65%,#b68443 94%,#714717);
  box-shadow:0 2px 4px #4b2a1077,inset 0 0 0 1px #fff0b9;
}
.tome-log-host :deep(.send button.primary:disabled) {opacity:.68}
@container (max-width: 490px) {
  .tome-log-host :deep(.action-row select.target),
  .tome-log-host :deep(.action-row select.ability) {flex:1 1 44%;max-width:none}
  .tome-log-host :deep(.action-row h3) {margin-right:12%}
}

/* 僅新手村 3D 街道右下角半透明玻璃模式（compact=true），高對比暖白字色，不影響其他沙盒地區完整羊皮紙古籍排版 */
.log-tome.compact {
  border-radius: 12px;
  background: rgba(16, 12, 9, 0.64);
  backdrop-filter: blur(13px) saturate(1.14);
  -webkit-backdrop-filter: blur(13px) saturate(1.14);
  border: 1.5px solid rgba(214, 174, 102, 0.52);
  box-shadow:
    0 12px 32px rgba(0, 0, 0, 0.5),
    inset 0 1px 0 rgba(255, 232, 176, 0.16);
}
.log-tome.compact::before,
.log-tome.compact::after,
.log-tome.compact .tome-spine {
  display: none;
}
.log-tome.compact .tome-page.glass-sheet {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 10px 12px 10px 13px;
  border: 0;
  border-radius: 11px;
  overflow: hidden;
  background: linear-gradient(180deg, rgba(30, 22, 16, 0.22), rgba(14, 10, 8, 0.18));
  color: #f6eedb;
  --text: #f6eedb;
  --muted: #cab896;
  --accent: #f3c86b;
  --accent-2: #e8b85a;
  --gold-hi: #ffe08a;
  --gold-lo: #b88b42;
  --border: rgba(214, 174, 102, 0.28);
  --input-bg: rgba(12, 9, 7, 0.54);
  --panel: rgba(26, 19, 14, 0.94);
  --bg: rgba(12, 9, 7, 0.6);
}
.log-tome.compact .tome-toolbar {
  gap: 4px;
  margin: 0 0 6px;
  padding-bottom: 5px;
  border-bottom: 1px solid rgba(214, 174, 102, 0.22);
}
.log-tome.compact .tool-right {
  gap: 2px;
  justify-content: flex-end;
}
.log-tome.compact .medallion-btn {
  gap: 4px;
  padding: 2px 4px;
  min-height: 26px;
  font-size: 0.75rem;
  letter-spacing: 0.02em;
  color: #f3e4c2;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
}
.log-tome.compact .medallion-btn:hover,
.log-tome.compact .medallion-btn.on {
  color: #ffe29a;
}
.log-tome.compact .med-ring {
  width: 22px;
  height: 22px;
  border-width: 1.5px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.65);
}
.log-tome.compact .med-ring svg {
  width: 12px;
  height: 12px;
}
.log-tome.compact .compact-min-btn {
  width: 24px;
  height: 24px;
  min-height: 0;
  padding: 0;
  margin-left: 2px;
  border-radius: 6px;
  border: 1px solid rgba(214, 174, 102, 0.36);
  background: rgba(18, 13, 10, 0.55);
  color: #ebd6ab;
  font: 700 15px/1 system-ui, sans-serif;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex: none;
  transition: background 0.14s, color 0.14s, border-color 0.14s;
}
.log-tome.compact .compact-min-btn:hover {
  background: rgba(186, 138, 62, 0.28);
  border-color: #f0cf80;
  color: #fff4d2;
}
.log-tome.compact .more-pop {
  background: rgba(24, 18, 13, 0.94);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(214, 174, 102, 0.5);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
}
.log-tome.compact .more-pop button {
  color: #f2e5c9;
}
.log-tome.compact .more-pop button:hover {
  background: rgba(214, 174, 102, 0.2);
  color: #ffe4a1;
}
.log-tome.compact .more-pop .lang-row {
  color: #e4d3b1;
}
.log-tome.compact .more-pop .lang-row select {
  background: #20160f;
  border-color: rgba(214, 174, 102, 0.45);
  color: #f6ead0;
}
.log-tome.compact .tome-log-host :deep(.log-head) {
  gap: 4px 8px;
  padding: 0 0 6px;
  border-bottom-color: rgba(214, 174, 102, 0.22);
}
.log-tome.compact .tome-log-host :deep(.log-head h2) {
  padding: 3px 14px;
  font-size: 0.84rem;
  letter-spacing: 0.18em;
  color: #f7dfa6;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
  border: 1px solid rgba(214, 174, 102, 0.42);
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(140, 98, 42, 0.24), rgba(196, 148, 72, 0.22), rgba(140, 98, 42, 0.24));
  box-shadow: inset 0 1px 0 rgba(255, 232, 176, 0.14);
}
.log-tome.compact .tome-log-host :deep(.log-head h2::before),
.log-tome.compact .tome-log-host :deep(.log-head h2::after) {
  display: none;
}
.log-tome.compact .tome-log-host :deep(.log-head label) {
  font-size: 0.7rem;
  color: #d8c7a6;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
}
.log-tome.compact .tome-log-host :deep(.log-head input) {
  accent-color: #e5b75a;
}
.log-tome.compact .tome-log-host :deep(.log-head button) {
  font-size: 0.72rem;
  padding: 2px 7px;
  min-height: 0;
  color: #efe1c2;
  border-color: rgba(214, 174, 102, 0.32);
  background: rgba(20, 14, 10, 0.42);
}
.log-tome.compact .tome-log-host :deep(.log-head button:hover) {
  color: #ffe39c;
  border-color: rgba(242, 204, 122, 0.65);
  background: rgba(186, 138, 62, 0.22);
}
.log-tome.compact .tome-log-host :deep(.usage),
.log-tome.compact .tome-log-host :deep(.usage summary) {
  color: #cbb893;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
}
.log-tome.compact .tome-log-host :deep(.feed) {
  padding: 6px 6px 4px 2px;
  scrollbar-color: rgba(214, 174, 102, 0.5) transparent;
}
.log-tome.compact .tome-log-host :deep(.empty) {
  color: #d7c5a2;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
}
.log-tome.compact .tome-log-host :deep(.empty::before) {
  color: #d9ac59;
  margin-bottom: 8px;
  font-size: 16px;
}
.log-tome.compact .tome-log-host :deep(.report) {
  margin-bottom: 7px;
  padding: 8px 10px 8px 13px;
  font-size: var(--log-font-size, 15px);
  line-height: 1.66;
  color: #f6eedb;
  background: rgba(14, 10, 8, 0.46) !important;
  border: 1px solid rgba(214, 174, 102, 0.22) !important;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.28) !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.68);
}
.log-tome.compact .tome-log-host :deep(.report .summary),
.log-tome.compact .tome-log-host :deep(.report .reason),
.log-tome.compact .tome-log-host :deep(.report > p) {
  color: #f6eedb;
  font-size: var(--log-font-size, 15px);
}
/* 沙盒地圖冒險日誌欄內的羊皮紙正文區塊（.story-paper）：淺米黃紙面必須配清晰純黑墨字，並跟隨使用者自訂字號 */
.log-tome.compact .tome-log-host :deep(.report .story.story-paper),
.log-tome.compact .tome-log-host :deep(.report .story.story-paper .narration),
.log-tome.compact .tome-log-host :deep(.report .story.story-paper p) {
  color: #16110c !important;
  text-shadow: none !important;
  font-size: var(--log-font-size, 15px) !important;
  line-height: 1.72 !important;
}
.log-tome.compact .tome-log-host :deep(.report .story.story-paper .err) {
  color: #a8281c !important;
  text-shadow: none !important;
}
.log-tome.compact .tome-log-host :deep(.report .when),
.log-tome.compact .tome-log-host :deep(.report .muted),
.log-tome.compact .tome-log-host :deep(.report .tokens summary) {
  color: #c8b694;
}
.log-tome.compact .tome-log-host :deep(.battle-report),
.log-tome.compact .tome-log-host :deep(.steps),
.log-tome.compact .tome-log-host :deep(.timeline) {
  background: rgba(10, 8, 6, 0.48) !important;
  border-color: rgba(214, 174, 102, 0.24) !important;
  color: #ede0c4 !important;
}
.log-tome.compact .tome-log-host :deep(.changes .tag) {
  background: rgba(34, 24, 16, 0.7);
  border-color: rgba(214, 174, 102, 0.42);
  color: #ffe094;
}
.log-tome.compact .tome-log-host :deep(.tool) {
  color: #cbb793;
}
.log-tome.compact .tome-log-host :deep(.tool:hover:not(:disabled)) {
  color: #ffe193;
}
.log-tome.compact .tome-log-host :deep(.action-bar) {
  border-top: 1px solid rgba(214, 174, 102, 0.3);
  padding-top: 6px;
  margin-top: 3px;
}
.log-tome.compact .tome-log-host :deep(.action-row h3) {
  font-size: 0.75rem;
  color: #f3d796;
  margin-right: 4px;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
}
.log-tome.compact .tome-log-host :deep(.action-row select) {
  font-size: 0.72rem;
  padding: 2px 6px;
  min-height: 25px;
  background: rgba(14, 10, 8, 0.62);
  border: 1px solid rgba(214, 174, 102, 0.36);
  color: #f5e8cc;
  border-radius: 5px;
}
.log-tome.compact .tome-log-host :deep(.action-row select option),
.log-tome.compact .tome-log-host :deep(.action-row select optgroup) {
  background: #201610;
  color: #f6ead0;
}
.log-tome.compact .tome-log-host :deep(.action-row button) {
  color: #f0e1c0;
}
.log-tome.compact .tome-log-host :deep(.send) {
  margin-top: 5px;
}
.log-tome.compact .tome-log-host :deep(.send textarea.free) {
  background: rgba(12, 9, 7, 0.58);
  border: 1px solid rgba(214, 174, 102, 0.38);
  border-radius: 6px;
  box-shadow: none;
  color: #fff6e0;
  font-size: 0.82rem;
  min-height: 30px;
  padding: 4px 8px;
}
.log-tome.compact .tome-log-host :deep(.send textarea.free::placeholder) {
  color: rgba(212, 194, 160, 0.72);
}
.log-tome.compact .tome-log-host :deep(.send button.primary) {
  padding: 4px 12px;
  font-size: 0.78rem;
  letter-spacing: 0.1em;
  border-radius: 6px;
  border: 1px solid #d4a64e;
  color: #261607;
  background: linear-gradient(180deg, #f3d487, #c79336);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
}
</style>

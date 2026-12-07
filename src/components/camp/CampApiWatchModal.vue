<script setup lang="ts">
// 長休夜話與劇場對話的 API 慢回應／異常診斷彈窗：
// 當等待超過門檻（對話 18s／長休夜話 25s）或 API 逾時報錯時自動彈出，
// 顯示當前階段、模型、送出字數、已收首字／思考狀態，讓玩家可選擇繼續等、一鍵中斷改用規則或重試。
import { computed } from 'vue'
import { useGame } from '@/stores/game'

const game = useGame()
const alert = computed(() => game.campApiAlert)
</script>

<template>
  <Transition name="api-alert-fade">
    <div v-if="alert" class="camp-api-backdrop" role="dialog" aria-modal="true" :aria-label="alert.title">
      <div class="camp-api-card" :class="alert.kind">
        <header class="card-head">
          <span class="head-ico" aria-hidden="true">{{ alert.kind === 'slow' ? '⏳' : '⚠️' }}</span>
          <b>{{ alert.title }}</b>
          <button type="button" class="close-x" aria-label="關閉提示" @click="game.dismissCampApiAlert()">✕</button>
        </header>

        <p class="card-msg">{{ alert.message }}</p>

        <div class="diag-grid">
          <div><span>當前階段</span><b>{{ alert.stageLabel }}</b></div>
          <div><span>使用模型</span><b>{{ alert.provider }} / {{ alert.model }}</b></div>
          <div><span>已等待</span><b>{{ alert.elapsedSec }} 秒{{ alert.firstTokenMs === null ? '（尚無首字）' : `（首字 ${(alert.firstTokenMs / 1000).toFixed(1)}s）` }}</b></div>
          <div>
            <span>輸入／接收</span>
            <b>約 {{ alert.inputChars }} 字 → 正文 {{ alert.receivedChars }} 字{{ alert.thinkingChars ? `（思考 ${alert.thinkingChars} 字）` : '' }}</b>
          </div>
        </div>

        <footer class="card-actions">
          <template v-if="alert.kind === 'slow'">
            <button type="button" class="btn primary" @click="game.abortCampApiToRules()">
              ⚡ 改用規則立刻繼續
            </button>
            <button v-if="alert.scope === 'drama'" type="button" class="btn" @click="game.retryCampDramaAi()">
              🔄 重試 API
            </button>
            <button type="button" class="btn ghost" @click="game.dismissCampApiAlert()">
              再等一會
            </button>
          </template>
          <template v-else>
            <button v-if="alert.scope === 'drama'" type="button" class="btn primary" @click="game.retryCampDramaAi()">
              🔄 重試 API
            </button>
            <button type="button" class="btn" @click="game.dismissCampApiAlert()">
              知道了，繼續遊玩
            </button>
          </template>
        </footer>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.camp-api-backdrop {
  position: fixed;
  inset: 0;
  z-index: 520;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(8, 6, 4, 0.62);
  backdrop-filter: blur(4px);
  pointer-events: auto;
}

.camp-api-card {
  width: min(460px, 100%);
  padding: 16px 18px;
  border-radius: 12px;
  background: linear-gradient(180deg, #271c12, #18110b);
  border: 1.5px solid #e2b35c;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72);
  color: #f2e4c6;
  display: grid;
  gap: 12px;
}

.camp-api-card.error {
  border-color: #d97c65;
}

.card-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.head-ico {
  font-size: 18px;
  line-height: 1;
}

.card-head b {
  flex: 1;
  font-size: 15px;
  color: #ffe29a;
}

.camp-api-card.error .card-head b {
  color: #ffb8a3;
}

.close-x {
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid rgba(212, 165, 86, 0.35);
  background: rgba(255, 255, 255, 0.05);
  color: #d8c49b;
  cursor: pointer;
}

.card-msg {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: #decba5;
  word-break: break-word;
}

.diag-grid {
  padding: 9px 11px;
  border-radius: 8px;
  background: rgba(12, 8, 5, 0.72);
  border: 1px solid rgba(212, 165, 86, 0.24);
  display: grid;
  gap: 5px;
  font-size: 11.5px;
}

.diag-grid > div {
  display: flex;
  justify-content: space-between;
  gap: 10px;
}

.diag-grid span {
  color: #9e8a67;
  flex: none;
}

.diag-grid b {
  color: #edd8ad;
  text-align: right;
  font-weight: 600;
  word-break: break-all;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.btn {
  padding: 8px 13px;
  border-radius: 8px;
  border: 1px solid rgba(212, 165, 86, 0.45);
  background: rgba(56, 39, 22, 0.9);
  color: #f4e2bc;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.btn.primary {
  background: linear-gradient(180deg, #e0ad4f, #b57d24);
  border-color: #ffe39d;
  color: #1d1206;
  font-weight: 800;
}

.btn.ghost {
  background: rgba(255, 255, 255, 0.05);
  color: #c9b58e;
}

.api-alert-fade-enter-active,
.api-alert-fade-leave-active {
  transition: opacity 0.18s ease;
}

.api-alert-fade-enter-from,
.api-alert-fade-leave-to {
  opacity: 0;
}
</style>

<script setup lang="ts">
// 長休夜話與劇場對話的 API 慢回應／異常診斷彈窗：
// 當等待超過門檻（劇情對話 30s／對話 18s／長休夜話 25s）或 API 逾時報錯時自動彈出，
// 顯示當前階段、模型、送出字數、已收首字／思考狀態，讓玩家可選擇繼續等、一鍵中斷改用規則或重試。
// 掛在 App.vue 最上層（z-index 高於全屏過場），劇情對話（galgame）也共用這個彈窗。
import { computed, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { testConnection } from '@/narrator/providers'

const game = useGame()
const settings = useSettings()
const alert = computed(() => game.campApiAlert)

// 直接測一次這條來源的 API：判斷到底是「模型還在想」還是「API 根本連不上」
const testing = ref(false)
const testResult = ref('')

watch(alert, () => {
  testResult.value = ''
  testing.value = false
})

/** 把供應商的原生報錯翻成一句人話，老大不用自己讀英文堆疊 */
function explainApiError(raw: string): string {
  const t = raw.toLowerCase()
  if (/authentication|api ?key|unauthorized|401/.test(t)) return '金鑰沒填、填錯，或中轉站不認這把鑰匙'
  if (/timed? ?out|etimedout|timeout/.test(t)) return '連線逾時，中轉站沒回應或網路不穩'
  if (/enotfound|econnrefused|econnreset|network|fetch failed|socket/.test(t)) return '連不上伺服器，檢查網址、代理或網路'
  if (/\b429\b|rate.?limit|quota|insufficient/.test(t)) return '被限流或額度用完了'
  if (/\b404\b|not found|no such model/.test(t)) return '模型名稱或 API 路徑不存在'
  if (/\b5\d\d\b|internal|bad gateway|overload/.test(t)) return '服務端故障（5xx），等一會或換中轉站'
  if (/context|too long|max.?token/.test(t)) return '上下文超長，這段對話可能塞太滿'
  return '多半是中轉站、金鑰或額度問題'
}

async function probe() {
  const a = alert.value
  if (!a || testing.value) return
  testing.value = true
  testResult.value = ''
  try {
    const src = settings.sourceFor(a.testFeature ?? 'narration')
    const reply = await testConnection(src.provider, src.config)
    testResult.value = `✅ API 連線正常（${src.name}）：${reply.slice(0, 120)}`
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    testResult.value = `❌ API 測試失敗：${explainApiError(msg)}（原始報錯：${msg.slice(0, 180)}）`
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <!-- 傳送到 body：不管掛在 App 哪一層、外層有沒有 transform/overflow，都能穩定蓋在全屏過場之上 -->
  <Teleport to="body">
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

        <p v-if="testResult" class="card-msg probe">{{ testResult }}</p>

        <footer class="card-actions">
          <button type="button" class="btn ghost" :disabled="testing" @click="probe">
            {{ testing ? '🧪 測試中…' : '🧪 測 API 連線' }}
          </button>
          <template v-if="alert.kind === 'slow'">
            <button type="button" class="btn primary" @click="game.abortCampApiToRules()">
              {{ alert.scope === 'galgame' ? '⏭ 直接跳過（改用備援台詞）' : '⚡ 改用規則立刻繼續' }}
            </button>
            <button v-if="alert.scope === 'drama' || alert.scope === 'galgame'" type="button" class="btn" @click="game.retryCampDramaAi()">
              {{ alert.scope === 'galgame' ? '🔄 重新生成' : '🔄 重試 API' }}
            </button>
            <button type="button" class="btn ghost" @click="game.dismissCampApiAlert()">
              再等一會
            </button>
          </template>
          <template v-else>
            <button v-if="alert.scope === 'drama' || alert.scope === 'galgame'" type="button" class="btn primary" @click="game.retryCampDramaAi()">
              {{ alert.scope === 'galgame' ? '🔄 重新生成' : '🔄 重試 API' }}
            </button>
            <button type="button" class="btn" @click="game.dismissCampApiAlert()">
              知道了，繼續遊玩
            </button>
          </template>
        </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.camp-api-backdrop {
  position: fixed;
  inset: 0;
  /* 要蓋過全屏劇情過場（.leia-cutscene 使用 z-index 950） */
  z-index: 1200;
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

.card-msg.probe {
  padding: 7px 10px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(212, 165, 86, 0.2);
  color: #ffe1a8;
  font-size: 12px;
  /* 供應商原始報錯常常又長又英文，限高滾動，別把卡片撐爆 */
  max-height: 132px;
  overflow-y: auto;
  overscroll-behavior: contain;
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

.btn:disabled {
  opacity: 0.6;
  cursor: default;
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

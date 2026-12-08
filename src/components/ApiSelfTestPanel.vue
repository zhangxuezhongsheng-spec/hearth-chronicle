<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  API_TEST_CASES,
  formatApiSelfTestReport,
  runAllApiTests,
  runSingleApiTest,
  type ApiSelfTestEnv,
  type ApiTestId,
  type ApiTestResult,
} from '@/narrator/apiSelfTest'
import { useImageSettings } from '@/stores/image'
import { usePrompts } from '@/stores/prompts'
import { useSettings, type AiFeature } from '@/stores/settings'
import { copyText } from '@/utils/clipboard'
import GameIcon from './ui/GameIcon.vue'
import Hint from './ui/Hint.vue'

const settings = useSettings()
const prompts = usePrompts()
const image = useImageSettings()

const includeImage = ref(false)
const running = ref(false)
const progressText = ref('')
const copied = ref(false)
const results = ref<Partial<Record<ApiTestId, ApiTestResult>>>({})
let abortCtrl: AbortController | null = null

function buildEnv(): ApiSelfTestEnv {
  return {
    language: settings.language,
    sourceFor: (feature: AiFeature) => {
      const s = settings.sourceFor(feature)
      return { ...s, ready: settings.sourceReady(s.index) }
    },
    composeOptions: () => prompts.composeOptions(),
    image: {
      service: image.service,
      ready: image.ready(image.service),
      config: image.configs[image.service],
      ...(image.service === 'comfyui' ? { comfy: image.preset() } : {}),
    },
  }
}

const activeCases = computed(() =>
  API_TEST_CASES.filter((c) => c.defaultEnabled || (includeImage.value && c.id === 'image_render')),
)

const stats = computed(() => {
  const list = Object.values(results.value).filter((r): r is ApiTestResult => !!r)
  return {
    total: list.length,
    pass: list.filter((r) => r.status === 'pass').length,
    fail: list.filter((r) => r.status === 'fail').length,
    skipped: list.filter((r) => r.status === 'skipped').length,
  }
})

async function runAll() {
  if (running.value) return
  running.value = true
  copied.value = false
  results.value = {}
  abortCtrl = new AbortController()
  const ids = activeCases.value.map((c) => c.id)
  try {
    await runAllApiTests(buildEnv(), {
      ids,
      signal: abortCtrl.signal,
      onUpdate: (res, idx, total) => {
        results.value = { ...results.value, [res.id]: res }
        progressText.value = res.status === 'running'
          ? `正在測試 (${idx + 1}/${total})：${res.name}`
          : `已完成 (${idx + 1}/${total})：${res.name}`
      },
    })
  } finally {
    running.value = false
    abortCtrl = null
    progressText.value = `測試完成：通過 ${stats.value.pass}、失敗 ${stats.value.fail}、跳過 ${stats.value.skipped}`
  }
}

async function runOne(id: ApiTestId) {
  if (running.value) return
  running.value = true
  copied.value = false
  abortCtrl = new AbortController()
  const meta = API_TEST_CASES.find((c) => c.id === id)!
  results.value = {
    ...results.value,
    [id]: { id, name: meta.name, status: 'running', sourceLabel: '測試中…', durationMs: 0, summary: '正在送出請求…' },
  }
  progressText.value = `正在單測：${meta.name}`
  try {
    const res = await runSingleApiTest(id, buildEnv(), abortCtrl.signal)
    results.value = { ...results.value, [id]: res }
    progressText.value = `單測結束：${meta.name}（${res.status === 'pass' ? '通過' : res.status === 'fail' ? '失敗' : '跳過'}）`
  } finally {
    running.value = false
    abortCtrl = null
  }
}

function stop() {
  abortCtrl?.abort()
}

async function copyReport() {
  const ordered = API_TEST_CASES
    .map((c) => results.value[c.id])
    .filter((r): r is ApiTestResult => !!r && r.status !== 'running')
  if (!ordered.length) return
  const text = formatApiSelfTestReport(ordered)
  const ok = await copyText(text)
  if (ok) {
    copied.value = true
    window.setTimeout(() => { copied.value = false }, 2200)
  } else {
    window.prompt('無法直接寫入剪貼簿，請手動複製下方報告：', text)
  }
}

function statusBadge(id: ApiTestId): { icon: string; cls: string; text: string } {
  const r = results.value[id]
  if (!r) return { icon: '⚪', cls: 'idle', text: '未測' }
  if (r.status === 'running') return { icon: '⏳', cls: 'running', text: '測試中' }
  if (r.status === 'pass') return { icon: '✅', cls: 'pass', text: `通過 ${r.durationMs}ms` }
  if (r.status === 'fail') return { icon: '❌', cls: 'fail', text: `失敗 ${r.durationMs}ms` }
  return { icon: '⏭️', cls: 'skip', text: '跳過' }
}
</script>

<template>
  <section class="panel api-self-test">
    <h2 class="head">
      <GameIcon name="sparkles" :size="20" />全接口 API 連通性自測
      <Hint text="使用獨立的記憶體沙盒狀態，依序真實呼叫全遊戲 19 個 AI 文字／JSON／劇情／長休接口（可選加測生圖），絕不會修改你的真實存檔或設定。方便一次驗收剛接入的 API 是否每個功能都暢通。" />
    </h2>

    <div class="row controls">
      <button class="primary" :disabled="running" @click="runAll">
        {{ running ? '測試進行中…' : `🧪 一鍵測試全部接口（${activeCases.length} 項）` }}
      </button>
      <button v-if="running" class="ghost danger" @click="stop">⏹ 停止</button>
      <button v-if="stats.total > 0 && !running" class="ghost" @click="copyReport">
        {{ copied ? '✅ 已複製診斷報告' : '📋 複製診斷報告' }}
      </button>
      <label class="check small">
        <input v-model="includeImage" type="checkbox" :disabled="running" />
        同時實測插圖生圖 API（會實際請求一次小圖）
      </label>
    </div>

    <p v-if="progressText" class="small progress-line">
      {{ progressText }}
      <span v-if="stats.total" class="pills">
        <span class="pill pass">✅ {{ stats.pass }}</span>
        <span class="pill fail">❌ {{ stats.fail }}</span>
        <span class="pill skip">⏭️ {{ stats.skipped }}</span>
      </span>
    </p>

    <div class="test-table-wrap">
      <table class="test-table small">
        <thead>
          <tr>
            <th>接口項目</th>
            <th>狀態</th>
            <th>來源與結果</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in API_TEST_CASES" :key="c.id" :class="{ muted: c.id === 'image_render' && !includeImage && !results[c.id] }">
            <td class="col-name">
              <div class="case-title">{{ c.name }}</div>
              <div class="case-route muted">路由：{{ c.featureLabel }}</div>
            </td>
            <td class="col-status">
              <span class="badge-st" :class="statusBadge(c.id).cls">
                {{ statusBadge(c.id).icon }} {{ statusBadge(c.id).text }}
              </span>
            </td>
            <td class="col-detail">
              <template v-if="results[c.id]">
                <div class="src-line muted">{{ results[c.id]!.sourceLabel }}</div>
                <div class="sum-line">{{ results[c.id]!.summary }}</div>
                <div v-if="results[c.id]!.error" class="err-line">{{ results[c.id]!.error }}</div>
              </template>
              <span v-else class="muted">等待測試</span>
            </td>
            <td class="col-act">
              <button class="ghost small" :disabled="running" @click="runOne(c.id)">單測</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.controls {
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}
.progress-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin: 6px 0 10px;
}
.pills {
  display: inline-flex;
  gap: 6px;
}
.pill {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 12px;
  border: 1px solid var(--border);
}
.pill.pass { color: var(--good); border-color: var(--good); }
.pill.fail { color: var(--danger, #c64545); border-color: var(--danger, #c64545); }
.pill.skip { color: var(--muted); }

.test-table-wrap {
  overflow-x: auto;
  margin-top: 8px;
}
.test-table {
  width: 100%;
  border-collapse: collapse;
}
.test-table th,
.test-table td {
  text-align: left;
  padding: 6px 8px;
  border-top: 1px solid var(--border);
  vertical-align: top;
}
.test-table thead th {
  border-top: none;
  color: var(--muted);
  font-weight: 600;
}
.col-name { min-width: 185px; }
.case-title { font-weight: 600; }
.case-route { font-size: 11px; margin-top: 2px; }
.col-status { white-space: nowrap; }
.badge-st {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 12px;
  border: 1px solid var(--border);
}
.badge-st.pass { color: var(--good); border-color: var(--good); }
.badge-st.fail { color: var(--danger, #c64545); border-color: var(--danger, #c64545); }
.badge-st.running { color: var(--accent, #b57b2a); border-color: var(--accent, #b57b2a); }
.badge-st.skip, .badge-st.idle { color: var(--muted); }
.col-detail { max-width: 460px; word-break: break-word; }
.src-line { font-size: 11px; }
.sum-line { margin-top: 2px; }
.err-line {
  margin-top: 4px;
  color: var(--danger, #c64545);
  white-space: pre-wrap;
  font-size: 12px;
}
.col-act { white-space: nowrap; }
</style>

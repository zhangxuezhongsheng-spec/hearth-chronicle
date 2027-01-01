<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatTime } from '@/engine/state'
import { locationById } from '@/engine/data'
import { slotTitle, type SlotMeta } from '@/stores/saves'
import { useSettings } from '@/stores/settings'
import { useGame, type ImportPreview } from '@/stores/game'
import NameTag from './NameTag.vue'
import { copyTextToClipboard, download, hasAndroidNativeShare, shareFile, shareText } from './download'
import { collectSaveParts, decodeCompactSave, encodeCompactSave } from '@/engine/saveCodec'
import GameIcon from './ui/GameIcon.vue'
import Hint from './ui/Hint.vue'

const emit = defineEmits<{ loaded: [] }>()
let isUnmounted = false
onBeforeUnmount(() => {
  isUnmounted = true
})
const game = useGame()
const settings = useSettings()
const newName = ref('')
const renaming = ref<string | null>(null)
const renameText = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

onMounted(() => game.refreshSlots())

const KIND: Record<SlotMeta['kind'], string> = { manual: '手動', quick: '快速', auto: '自動' }
const groups = computed(() => [
  { title: '手動存檔', items: game.slots.filter((m) => m.kind === 'manual') },
  { title: '快速存檔與自動存檔', items: game.slots.filter((m) => m.kind !== 'manual') },
])

function placeName(id: string): string {
  try {
    return locationById(id).name
  } catch {
    return id
  }
}

function when(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function saveNew() {
  await game.saveToSlot(newName.value)
  newName.value = ''
}

async function overwrite(m: SlotMeta) {
  if (confirm(`用目前的進度覆寫「${m.name}」？`)) await game.saveToSlot(m.name, m.id)
}

async function load(m: SlotMeta) {
  if (game.state && !confirm(`讀取「${m.name}」？${settings.backupBeforeSwitch ? '目前的進度會先自動存一份。' : '目前的進度沒有存的部分會不見（設定裡關掉了讀檔前的備份）。'}`)) return
  // 首頁：還沒繼續的遊戲會被蓋掉
  const cur = game.resumeMeta
  if (!game.state && cur && !confirm(`讀取「${m.name}」會蓋掉進行中的遊戲（${slotTitle(cur)}）。\n${settings.backupBeforeSwitch ? '它會先備份到自動存檔欄位，之後可以再讀回來。' : '設定裡關掉了備份，蓋掉之後就找不回來。'}確定讀取？`)) return
  await game.loadSlot(m.id)
  if (isUnmounted) return
  if (game.state) emit('loaded')
}

async function remove(m: SlotMeta) {
  if (confirm(`刪除「${m.name}」？這個動作無法復原。`)) await game.deleteSlot(m.id)
}

function startRename(m: SlotMeta) {
  renaming.value = m.id
  renameText.value = m.name
}

async function saveRename(id: string) {
  if (renameText.value.trim()) await game.renameSlot(id, renameText.value)
  renaming.value = null
}

// 匯出的選項：自訂內容（預設附上，通常很小）、這一局的形象圖（圖片很大，預設不附）
const withContent = ref(true)
const withPortraitsOut = ref(false)
/** 手動壓縮備份碼／分片匯出兜底框（自動壓縮 ~84% 並依 160 KB 安全分片，徹底避開安卓 1 MB 剪貼簿上限） */
interface ManualExportState {
  name: string
  code: string
  chunks: string[]
  rawKB: number
  compactKB: number
  compressed: boolean
  copiedIdx: number[]
  note: string
  showRawBox: boolean
  rawBoxIdx: number
}
const manualExport = ref<ManualExportState | null>(null)
/** 貼上純文本／壓縮碼匯入面板（支援分片逐段累加收集） */
const pasteImportOpen = ref(false)
const pasteImportText = ref('')
const pastePartState = ref<{ tag?: string; total?: number; received: number[]; missing: number[]; parts: Map<number, string> } | null>(null)

const canNativeShare = computed(() => {
  if (hasAndroidNativeShare()) return true
  return typeof navigator !== 'undefined' && typeof (navigator as Navigator & { share?: unknown }).share === 'function'
})

const canWebShareText = computed(() =>
  typeof navigator !== 'undefined' && typeof (navigator as Navigator & { share?: unknown }).share === 'function',
)

async function openManualExportBox(fileName: string, rawJson: string, note: string) {
  const encoded = await encodeCompactSave(rawJson)
  manualExport.value = {
    name: fileName,
    code: encoded.code,
    chunks: encoded.chunks,
    rawKB: Math.max(1, Math.round(encoded.rawBytes / 1024)),
    compactKB: Math.max(1, Math.round(encoded.compactBytes / 1024)),
    compressed: encoded.compressed,
    copiedIdx: [],
    note,
    showRawBox: false,
    rawBoxIdx: 0,
  }
}

async function exportSlot(id?: string) {
  try {
    const file = await game.exportFile(id, { content: withContent.value, portraits: withPortraitsOut.value })
    if (!file) return
    const res = download(file.name, file.text)
    if (res.method === 'android-native' && res.ok) {
      manualExport.value = null
      game.flash(`✅ 已匯出存檔至手機：${res.location ?? file.name}`, 4200)
    } else if (res.method === 'web-share' && res.ok) {
      manualExport.value = null
      game.flash(`📤 已開啟系統分享以儲存存檔：${file.name}`, 3600)
    } else if (res.needsManualFallback) {
      await openManualExportBox(
        file.name,
        file.text,
        res.error
          ? `裝置未能直接寫入檔案（${res.error}），已自動壓縮為短備份碼，請點下方按鈕複製到備忘錄或微信「檔案傳輸助手」。`
          : '目前手機外殼不支援直接下載檔案，已自動壓縮並依安卓剪貼簿安全上限分片，請點下方按鈕依序複製備份。',
      )
      game.flash('✅ 已壓縮備妥存檔備份碼，請點下方按鈕複製', 3800)
    } else if (res.ok) {
      manualExport.value = null
      game.flash(`💾 已開始下載存檔：${file.name}`, 3200)
    } else {
      game.error = `匯出失敗：${res.error || '未知錯誤'}`
    }
  } catch (e) {
    game.error = `匯出失敗：${e instanceof Error ? e.message : String(e)}`
  }
}

async function shareSlot(id?: string) {
  try {
    const file = await game.exportFile(id, { content: withContent.value, portraits: withPortraitsOut.value })
    if (!file) return
    const res = await shareFile(file.name, file.text)
    if (res.ok) {
      game.flash(`📤 已分享存檔：${file.name}`, 3200)
    } else if (res.needsManualFallback) {
      await openManualExportBox(file.name, file.text, '系統檔案分享未就緒，已壓縮為緊湊備份碼，請點下方按鈕複製或分享純文本。')
    }
  } catch (e) {
    game.error = `分享失敗：${e instanceof Error ? e.message : String(e)}`
  }
}

async function copySlotText(id?: string) {
  try {
    const file = await game.exportFile(id, { content: withContent.value, portraits: withPortraitsOut.value })
    if (!file) return
    const encoded = await encodeCompactSave(file.text)
    const rawKB = Math.max(1, Math.round(encoded.rawBytes / 1024))
    const compactKB = Math.max(1, Math.round(encoded.compactBytes / 1024))
    if (encoded.chunks.length === 1) {
      const copied = await copyTextToClipboard(encoded.chunks[0]!)
      if (copied) {
        manualExport.value = null
        game.flash(
          encoded.compressed
            ? `📋 已複製壓縮存檔碼（原 ${rawKB} KB → ${compactKB} KB），可貼到備忘錄或「貼上文本匯入」`
            : `📋 已複製存檔文本（${compactKB} KB），可貼到備忘錄或「貼上文本匯入」`,
          4200,
        )
        return
      }
    }
    manualExport.value = {
      name: file.name,
      code: encoded.code,
      chunks: encoded.chunks,
      rawKB,
      compactKB,
      compressed: encoded.compressed,
      copiedIdx: [],
      note: encoded.chunks.length > 1
        ? `為避免超過安卓手機剪貼簿上限，已壓縮並安全切分為 ${encoded.chunks.length} 段（每段 ≤ 160 KB）。請依序點下方按鈕逐段複製並貼到備忘錄／檔案傳輸助手。`
        : '剪貼簿權限受限，請點下方按鈕重試複製，或展開文本框手動全選複製。',
      showRawBox: false,
      rawBoxIdx: 0,
    }
  } catch (e) {
    game.error = `複製失敗：${e instanceof Error ? e.message : String(e)}`
  }
}

async function copyManualChunk(idx: number) {
  const m = manualExport.value
  if (!m || !m.chunks[idx]) return
  const chunk = m.chunks[idx]!
  const ok = await copyTextToClipboard(chunk)
  if (ok) {
    if (!m.copiedIdx.includes(idx)) m.copiedIdx = [...m.copiedIdx, idx]
    if (m.chunks.length === 1) {
      game.flash(`✅ 已複製壓縮存檔碼（${m.compactKB} KB）！可直接貼到備忘錄或檔案傳輸助手`, 3600)
    } else {
      const next = idx + 2
      game.flash(
        next <= m.chunks.length
          ? `✅ 已複製第 ${idx + 1}/${m.chunks.length} 段，貼到備忘錄後再回來複製第 ${next} 段！`
          : `✅ 最後一段（第 ${idx + 1}/${m.chunks.length} 段）已複製完成！`,
        3800,
      )
    }
  } else {
    m.showRawBox = true
    m.rawBoxIdx = idx
    game.flash('裝置剪貼簿受限，已展開下方文本框，請長按全選複製', 3800)
  }
}

async function shareManualCode() {
  const m = manualExport.value
  if (!m) return
  const res = await shareText(m.name, m.code)
  if (res.ok) game.flash('📤 已開啟系統分享傳送壓縮存檔碼！', 3200)
  else if (res.error !== '已取消分享') game.flash('目前外殼不支援純文本系統分享，請直接用上方「複製」按鈕', 3400)
}

function clearPasteParts() {
  pastePartState.value = null
  pasteImportText.value = ''
}

async function importFromPastedText() {
  const raw = pasteImportText.value.trim()
  if (!raw) {
    game.error = '請先貼上壓縮存檔碼、分片或 JSON 文本'
    return
  }
  const pseudoName = `貼上匯入-${new Date().toISOString().slice(0, 10)}.json`
  try {
    let payloadToDecode = raw
    if (raw.includes('<<<ELONDIA1-PART') || pastePartState.value) {
      const bucket = pastePartState.value
        ? { tag: pastePartState.value.tag, total: pastePartState.value.total, parts: new Map(pastePartState.value.parts) }
        : { parts: new Map<number, string>() }
      const status = collectSaveParts(raw, bucket)
      if (status.kind === 'partial') {
        pastePartState.value = {
          tag: status.tag,
          total: status.total,
          received: status.received ?? [],
          missing: status.missing ?? [],
          parts: bucket.parts,
        }
        pasteImportText.value = ''
        game.flash(
          `📦 已收錄第 ${status.received?.join('、')} 段（共 ${status.total} 段），請繼續貼上第 ${status.missing?.join('、')} 段！`,
          4200,
        )
        return
      }
      if (status.kind === 'complete' && status.assembled) {
        payloadToDecode = status.assembled
      }
    }
    const decodedJson = await decodeCompactSave(payloadToDecode)
    const preview = game.previewImport(decodedJson, pseudoName)
    if (preview.blocked) {
      game.error = `匯入失敗：${preview.blocked}`
      return
    }
    if (preview.newWorld || preview.portraits) {
      queue.value.push({ text: decodedJson, name: pseudoName, preview })
    } else {
      await game.importFile(decodedJson, pseudoName)
    }
    pastePartState.value = null
    pasteImportText.value = ''
    pasteImportOpen.value = false
  } catch (err) {
    game.error = `匯入失敗：${err instanceof Error ? err.message : String(err)}`
  }
}

// 匯入：遊戲中只能匯入同一個世界的存檔；附帶形象圖或會建立新的世界時先讓玩家確認（多個檔案時一個一個來）
interface PendingImport { text: string; name: string; preview: ImportPreview }
const queue = ref<PendingImport[]>([])
const pending = computed(() => queue.value[0])
const withPortraitsIn = ref(true)

function resetChoices() {
  withPortraitsIn.value = true
}

async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  for (const f of Array.from(input.files ?? [])) {
    const raw = await f.text()
    try {
      const text = await decodeCompactSave(raw)
      const preview = game.previewImport(text, f.name)
      if (preview.blocked) game.error = `匯入失敗：${preview.blocked}`
      else if (preview.newWorld || preview.portraits) queue.value.push({ text, name: f.name, preview })
      else await game.importFile(text, f.name)
    } catch (err) {
      game.error = `匯入失敗：${err instanceof Error ? err.message : String(err)}`
    }
  }
  input.value = ''
  resetChoices()
}

async function confirmImport() {
  const p = pending.value
  if (!p) return
  await game.importFile(p.text, p.name, { portraits: withPortraitsIn.value })
  queue.value.shift()
  resetChoices()
}

function skipImport() {
  queue.value.shift()
  resetChoices()
}

</script>

<template>
  <div class="saves">
    <section v-if="game.state" class="panel new">
      <div class="row">
        <input v-model="newName" placeholder="存檔名稱（選填，例如：進入蛇溪洞窟前）" maxlength="40" @keydown.enter="saveNew" />
        <button class="primary" @click="saveNew"><GameIcon name="save" :size="15" /> 新增存檔</button>
        <button @click="game.quickSave()"><GameIcon name="zap" :size="15" /> 快速存檔</button>
        <button @click="exportSlot()"><GameIcon name="upload" :size="15" /> 匯出目前進度</button>
        <button @click="copySlotText()" title="把目前進度複製成 JSON 純文本，方便手機與電腦跨裝置備份"><GameIcon name="book" :size="14" /> 複製文本</button>
        <Hint text="快捷鍵：F8 或 Ctrl+S 快速存檔，F9 快速讀檔。長休、抵達目的地與讀檔前會自動存檔（保留最近 3 份；讀檔前的那份可以在設定的「存檔」頁關掉）。" />
      </div>
    </section>

    <div class="row tools">
      <button class="small" @click="fileInput?.click()"><GameIcon name="download" :size="13" /> 匯入存檔檔案</button>
      <button class="small" @click="pasteImportOpen = !pasteImportOpen"><GameIcon name="book" :size="13" /> {{ pasteImportOpen ? '收起文本匯入' : '貼上文本匯入' }}</button>
      <input ref="fileInput" type="file" accept=".json,.txt,application/json,text/plain" multiple hidden @change="onFile" />
      <Hint text="匯入的存檔會加到列表，不會直接讀取。遊戲中只能匯入同一個世界的存檔，其他世界的請回首頁匯入。" />
    </div>
    <div class="row tools small">
      <span class="muted">匯出時附上：</span>
      <label class="check"><input v-model="withContent" type="checkbox" /> 自訂內容</label>
      <label class="check" title="這一局所有角色目前的形象圖與日誌插圖（不含舊版）；圖片很大，檔案會變大很多"><input v-model="withPortraitsOut" type="checkbox" /> 形象圖與插圖</label>
    </div>

    <section v-if="pasteImportOpen" class="panel importing">
      <h3 class="head"><GameIcon name="download" :size="16" />貼上存檔碼／文本匯入</h3>
      <p class="small muted">支援新版緊湊壓縮碼（<code>ELONDIA1:...</code>）、安全分片（可逐段貼入或一次全貼）以及舊版明文 JSON。</p>
      <p v-if="pastePartState" class="small part-progress">
        📦 已收錄第 <strong>{{ pastePartState.received.join('、') }}</strong> 段（共 {{ pastePartState.total }} 段），請繼續貼上第 <strong>{{ pastePartState.missing.join('、') }}</strong> 段後點「解析並匯入」。
        <button type="button" class="small" @click="clearPasteParts">重設分片</button>
      </p>
      <textarea
        v-model="pasteImportText"
        class="save-text-box"
        rows="4"
        :placeholder="pastePartState ? `請貼上第 ${pastePartState.missing[0]}／${pastePartState.total} 段備份碼…` : '請貼上壓縮存檔碼（ELONDIA1:...）、分片備份碼或完整 JSON…'"
      />
      <div class="row">
        <button class="primary small" @click="importFromPastedText"><GameIcon name="download" :size="14" /> 解析並匯入</button>
        <button class="small" @click="pasteImportOpen = false; clearPasteParts()">取消</button>
      </div>
    </section>

    <section v-if="manualExport" class="panel importing">
      <h3 class="head"><GameIcon name="upload" :size="16" />壓縮存檔備份碼（{{ manualExport.name }}）</h3>
      <p class="small">{{ manualExport.note }}</p>
      <p class="small muted">
        <template v-if="manualExport.compressed">
          已壓縮：原 <strong>{{ manualExport.rawKB }} KB</strong> → <strong>{{ manualExport.compactKB }} KB</strong>（減少 {{ Math.max(1, Math.round((1 - manualExport.compactKB / Math.max(1, manualExport.rawKB)) * 100)) }}%<template v-if="manualExport.chunks.length > 1">，已安全拆為 <strong>{{ manualExport.chunks.length }} 段</strong>每段 ≤ 160 KB</template>）
        </template>
        <template v-else>
          已備妥純文本（約 {{ manualExport.compactKB }} KB<template v-if="manualExport.chunks.length > 1">，已拆為 {{ manualExport.chunks.length }} 段</template>）
        </template>
      </p>
      <div class="row chunk-btns">
        <button
          v-for="(chunk, idx) in manualExport.chunks"
          :key="idx"
          :class="[manualExport.copiedIdx.includes(idx) ? 'done-chunk' : 'primary', 'small']"
          @click="copyManualChunk(idx)"
        >
          <template v-if="manualExport.chunks.length === 1">
            {{ manualExport.copiedIdx.includes(idx) ? '✅ 已複製壓縮存檔碼' : `📋 一鍵複製壓縮存檔碼（${Math.max(1, Math.round(chunk.length / 1024))} KB）` }}
          </template>
          <template v-else>
            {{ manualExport.copiedIdx.includes(idx) ? `✅ 已複製第 ${idx + 1}/${manualExport.chunks.length} 段` : `📋 複製第 ${idx + 1}/${manualExport.chunks.length} 段（${Math.max(1, Math.round(chunk.length / 1024))} KB）` }}
          </template>
        </button>
        <button v-if="canWebShareText" class="small" @click="shareManualCode">📤 系統分享存檔碼</button>
        <button class="small" @click="manualExport.showRawBox = !manualExport.showRawBox">{{ manualExport.showRawBox ? '收起文本框' : '手動展開複製' }}</button>
        <button class="small" @click="manualExport = null">關閉</button>
      </div>
      <div v-if="manualExport.showRawBox" class="raw-fallback">
        <div v-if="manualExport.chunks.length > 1" class="row small">
          <span class="muted">選擇要手動全選複製的段落：</span>
          <button
            v-for="(_, idx) in manualExport.chunks"
            :key="idx"
            class="small"
            :class="{ primary: manualExport.rawBoxIdx === idx }"
            @click="manualExport.rawBoxIdx = idx"
          >第 {{ idx + 1 }} 段</button>
        </div>
        <textarea
          :value="manualExport.chunks[manualExport.rawBoxIdx] ?? ''"
          readonly
          rows="4"
          class="save-text-box"
          @focus="($event.target as HTMLTextAreaElement)?.select?.()"
        />
      </div>
    </section>

    <section v-if="pending" class="panel importing">
      <h3 class="head"><GameIcon name="download" :size="16" />匯入「{{ pending.name }}」</h3>
      <p class="small muted">{{ slotTitle(pending.preview.meta) }}<span v-if="queue.length > 1">（還有 {{ queue.length - 1 }} 個檔案）</span></p>
      <p v-if="pending.preview.newWorld" class="small">
        <GameIcon name="world" :size="13" /> 這個存檔用的世界「{{ pending.preview.world?.name ?? '沒有記錄' }}」和這個瀏覽器的不同（或不存在）：會用存檔附帶的自訂內容建立新的世界「{{ pending.preview.newWorld }}」，存檔改用它。目前的世界不會變動。
      </p>
      <label v-if="pending.preview.portraits" class="check">
        <input v-model="withPortraitsIn" type="checkbox" /> 還原形象圖與插圖（{{ pending.preview.portraits }} 張）
      </label>
      <div class="row">
        <button class="primary" @click="confirmImport"><GameIcon name="download" :size="15" /> 匯入</button>
        <button @click="skipImport">取消</button>
      </div>
    </section>

    <p v-if="!game.slots.length" class="muted">還沒有任何存檔。</p>

    <section v-for="g in groups" v-show="g.items.length" :key="g.title">
      <h3 class="small muted">{{ g.title }}</h3>
      <ul class="plain">
        <li v-for="m in g.items" :key="m.id" class="slot">
          <div class="info">
            <div class="row">
              <span class="tag">{{ KIND[m.kind] }}</span>
              <template v-if="renaming === m.id">
                <input v-model="renameText" maxlength="40" @keydown.enter="saveRename(m.id)" />
                <button class="small" @click="saveRename(m.id)">確定</button>
              </template>
              <strong v-else>{{ m.name }}</strong>
            </div>
            <div class="small">
              <NameTag :name="m.pcName" :race="m.race" :cls="m.cls" />
              <span class="muted"> Lv.{{ m.level }}・{{ placeName(m.location) }}・{{ formatTime(m.time) }}・{{ m.party }} 人・{{ m.reports }} 則日誌<template v-if="m.world">・世界：{{ m.world }}</template></span>
            </div>
            <div class="small muted">存於 {{ when(m.savedAt) }}</div>
          </div>
          <div class="actions">
            <button class="small primary" @click="load(m)"><GameIcon name="folder" :size="13" /> 讀取</button>
            <button v-if="game.state && m.kind === 'manual'" class="small" @click="overwrite(m)">覆寫</button>
            <button v-if="m.kind === 'manual'" class="small" @click="startRename(m)">改名</button>
            <button class="small" @click="exportSlot(m.id)">匯出</button>
            <button v-if="canNativeShare" class="small" title="透過系統分享傳送存檔檔案（微信／QQ／雲端／檔案管理）" @click="shareSlot(m.id)">分享</button>
            <button class="small" title="複製為純文本備份" @click="copySlotText(m.id)">複製</button>
            <button class="small danger" @click="remove(m)">刪除</button>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: center; gap: 6px; }
.head :deep(.game-icon) { color: var(--accent); }
button :deep(.game-icon) { vertical-align: -0.2em; }
/* 存讀檔清單用系統字體：清單字多、字形雜，襯線體會一次拉幾十片字型切片 */
.saves { display: grid; gap: 10px; font-family: var(--font-ui); min-width: 0; max-width: 100%; }
.saves > * { min-width: 0; }
.importing code { word-break: break-all; overflow-wrap: anywhere; }
.new input { flex: 1; min-width: 200px; }
.new p { margin: 6px 0 0; }
.slot { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.info { display: grid; gap: 2px; }
.actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
h3 { margin: 6px 0 2px; }
.check { display: inline-flex; gap: 4px; align-items: center; }
.importing { display: grid; gap: 6px; border-color: var(--accent); }
.importing h3 { margin: 0; }
.importing p { margin: 0; }
.warn-text { color: var(--danger); }
.chunk-btns { flex-wrap: wrap; gap: 6px; }
.done-chunk { border-color: #4f8c54; color: #2f6b35; background: rgba(79, 140, 84, 0.14); }
.part-progress {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  background: rgba(180, 134, 62, 0.14);
  border: 1px solid rgba(180, 134, 62, 0.45);
}
.raw-fallback { display: grid; gap: 6px; margin-top: 4px; }
.save-text-box {
  width: 100%;
  box-sizing: border-box;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.4;
  resize: vertical;
  word-break: break-all;
}
</style>

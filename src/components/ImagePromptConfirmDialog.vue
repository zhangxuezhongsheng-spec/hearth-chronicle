<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useImageSettings, type PromptReviewItem } from '@/stores/image'
import AppDialog from './AppDialog.vue'
import GameIcon from './ui/GameIcon.vue'

const image = useImageSettings()
const draft = computed(() => image.pendingPromptReview)
const editableItems = ref<PromptReviewItem[]>([])
const originalItems = ref<PromptReviewItem[]>([])

function cloneItems(items: PromptReviewItem[]): PromptReviewItem[] {
  return items.map((item) => ({
    ...item,
    ...(item.characters ? { characters: item.characters.map((c) => ({ ...c })) } : {}),
  }))
}

watch(draft, (next) => {
  if (next) {
    originalItems.value = cloneItems(next.items)
    editableItems.value = cloneItems(next.items)
  } else {
    originalItems.value = []
    editableItems.value = []
  }
}, { immediate: true })

const canConfirm = computed(() =>
  editableItems.value.length > 0 && editableItems.value.every((item) => item.prompt.trim().length > 0),
)

function isDirty(idx: number): boolean {
  const cur = editableItems.value[idx]
  const orig = originalItems.value[idx]
  if (!cur || !orig) return false
  if (cur.prompt !== orig.prompt) return true
  if ((cur.negative ?? '') !== (orig.negative ?? '')) return true
  const curChars = cur.characters ?? []
  const origChars = orig.characters ?? []
  if (curChars.length !== origChars.length) return true
  return curChars.some((c, i) => c.prompt !== origChars[i]?.prompt)
}

function resetItem(idx: number) {
  const orig = originalItems.value[idx]
  if (!orig) return
  editableItems.value[idx] = cloneItems([orig])[0]!
}

function onCancel() {
  if (!draft.value) return
  image.cancelPromptReview()
}

function onConfirm() {
  if (!draft.value || !canConfirm.value) return
  image.confirmPromptReview({
    items: editableItems.value.map((item) => ({
      id: item.id,
      prompt: item.prompt,
      ...(item.supportsNegative ? { negative: item.negative ?? '' } : {}),
      ...(item.characters ? { characters: item.characters.map((c) => ({ ...c })) } : {}),
    })),
  })
}

function onKeydown(e: KeyboardEvent) {
  if (!draft.value) return
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canConfirm.value) {
    e.preventDefault()
    onConfirm()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <AppDialog
    :open="!!draft"
    :title="draft?.title ?? '確認生圖提示詞'"
    icon="wand"
    width="760px"
    stay
    @close="onCancel"
  >
    <template #head>
      <span v-if="draft" class="pr-service">{{ draft.serviceName }}</span>
    </template>

    <div v-if="draft" class="prompt-review-body">
      <p v-if="draft.subtitle" class="pr-subtitle small">目標：{{ draft.subtitle }}</p>
      <p class="small pr-hint">
        以下為即將送給生圖 AI 的提示詞，你可以先檢視與微調後再送出；不需要調整的話直接點「確認並開始生圖」即可。
      </p>

      <div class="pr-list">
        <section v-for="(item, idx) in editableItems" :key="item.id" class="pr-card">
          <div class="pr-card-head">
            <strong>{{ item.label }}</strong>
            <span v-if="item.meta" class="pr-meta small">{{ item.meta }}</span>
            <button
              type="button"
              class="small ghost pr-reset"
              :disabled="!isDirty(idx)"
              title="還原為原本生成的提示詞"
              @click="resetItem(idx)"
            >
              <GameIcon name="undo" :size="13" /> 還原
            </button>
          </div>

          <label class="pr-field">
            <span class="pr-label">正向提示詞（Prompt）</span>
            <textarea
              v-model="item.prompt"
              rows="5"
              class="mono"
              spellcheck="false"
              placeholder="輸入正向提示詞…"
            />
          </label>

          <div v-if="item.characters?.length" class="pr-chars">
            <label v-for="(char, ci) in item.characters" :key="ci" class="pr-field">
              <span class="pr-label">角色提示詞：{{ char.name || `#${ci + 1}` }}</span>
              <textarea
                v-model="char.prompt"
                rows="2"
                class="mono"
                spellcheck="false"
                placeholder="輸入此角色的描述…"
              />
            </label>
          </div>

          <label v-if="item.supportsNegative" class="pr-field">
            <span class="pr-label">負面提示詞（Negative Prompt）</span>
            <textarea
              v-model="item.negative"
              rows="2"
              class="mono"
              spellcheck="false"
              placeholder="可留空"
            />
          </label>
        </section>
      </div>

      <footer class="pr-foot">
        <label class="pr-remember small">
          <input v-model="image.confirmPromptBeforeGenerate" type="checkbox" />
          <span>下次手動生圖前仍先詢問是否調整提示詞</span>
        </label>
        <div class="pr-actions">
          <button type="button" class="ghost pr-cancel" @click="onCancel">取消</button>
          <button
            type="button"
            class="primary pr-confirm"
            :disabled="!canConfirm"
            title="Ctrl+Enter 快速確認"
            @click="onConfirm"
          >
            <GameIcon name="sparkles" :size="15" /> 確認並開始生圖
          </button>
        </div>
      </footer>
    </div>
  </AppDialog>
</template>

<style scoped>
.pr-service {
  flex: none;
  padding: 2px 10px;
  font-size: var(--fs-xs, 12px);
  font-weight: 700;
  letter-spacing: 0.04em;
  border: 1px solid #8a6428;
  border-radius: 999px;
  color: #5b3610;
  background: rgba(201, 154, 69, 0.2);
}
.prompt-review-body {
  display: grid;
  gap: 12px;
  color: #2c1e12;
}
.pr-subtitle {
  margin: 0;
  font-weight: 700;
  color: #5b3a1e;
}
.pr-hint {
  margin: 0;
  line-height: 1.55;
  color: #5c432b;
}
.pr-list {
  display: grid;
  gap: 12px;
}
.pr-card {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid #b89866;
  border-radius: 6px;
  background: rgba(255, 250, 238, 0.62);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.pr-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.pr-card-head strong {
  color: #362210;
}
.pr-meta {
  padding: 1px 7px;
  border-radius: 4px;
  color: #5b3a1e;
  background: rgba(138, 100, 40, 0.14);
}
.pr-reset {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #5b3a1e;
  border-color: #a98956;
}
.pr-field {
  display: grid;
  gap: 4px;
}
.pr-label {
  font-size: var(--fs-xs, 12px);
  color: #6b4316;
  font-weight: 700;
}
.pr-field textarea {
  width: 100%;
  resize: vertical;
  min-height: 58px;
  padding: 8px 10px;
  line-height: 1.5;
  box-sizing: border-box;
  color: #24180d;
  background: #fffdf7;
  border: 1px solid #a98a5b;
  border-radius: 4px;
}
.pr-field textarea:focus {
  outline: 2px solid #c99a45;
  border-color: #8a6428;
}
.pr-chars {
  display: grid;
  gap: 8px;
  padding-left: 10px;
  border-left: 2px solid #c99a45;
}
.pr-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  padding-top: 10px;
  border-top: 1px solid rgba(138, 106, 58, 0.4);
}
.pr-remember {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  color: #4d3620;
}
.pr-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.pr-cancel {
  color: #4d3620;
  border-color: #8a6a3a;
}
.pr-confirm {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.85rem;
}
@media (max-width: 600px) {
  .pr-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>

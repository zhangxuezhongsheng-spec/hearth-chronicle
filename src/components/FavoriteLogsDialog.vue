<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { FavoriteLogEntry, Report } from '@/engine/types'
import { formatTime } from '@/engine/state'
import { narrationParagraphs } from '@/narrator/paragraphs'
import { useGame } from '@/stores/game'
import { copyText } from '@/utils/clipboard'
import AppDialog from './AppDialog.vue'
import GameIcon from './ui/GameIcon.vue'
import type { IconName } from './ui/iconPaths'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const game = useGame()
const query = ref('')
const copiedId = ref<string | null>(null)

const KIND: Record<Report['kind'], { name: string; icon: IconName }> = {
  travel: { name: '旅行', icon: 'road' },
  combat: { name: '戰鬥', icon: 'sword' },
  action: { name: '行動', icon: 'd20' },
  event: { name: '事件', icon: 'sparkles' },
  quest: { name: '委託', icon: 'scroll' },
  rest: { name: '休息', icon: 'bed' },
  trade: { name: '交易', icon: 'coins' },
  social: { name: '交流', icon: 'message' },
}

const list = computed(() => game.favoriteLogs)
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return list.value
  return list.value.filter((item) =>
    item.summary.toLowerCase().includes(q)
    || item.scene.toLowerCase().includes(q)
    || item.story.toLowerCase().includes(q),
  )
})

watch(() => props.open, (on) => {
  if (!on) query.value = ''
})

async function copyStory(item: FavoriteLogEntry) {
  const ok = await copyText(item.story)
  if (ok) {
    copiedId.value = item.id
    setTimeout(() => {
      if (copiedId.value === item.id) copiedId.value = null
    }, 1500)
  }
}

function removeItem(item: FavoriteLogEntry) {
  game.removeFavoriteLog(item.id)
}
</script>

<template>
  <AppDialog :open="open" title="收藏的冒險日誌" icon="starFilled" width="760px" @close="emit('close')">
    <div class="fav-dialog">
      <div v-if="list.length" class="fav-toolbar">
        <span class="small muted">共收藏 {{ list.length }} 段正文（隨存檔保存）</span>
        <input
          v-if="list.length > 1"
          v-model="query"
          type="search"
          class="fav-search"
          placeholder="搜尋地點、摘要或正文內容…"
          aria-label="搜尋收藏的正文"
        />
      </div>

      <p v-if="!list.length" class="muted fav-empty">
        還沒有收藏任何冒險日誌正文。在含有 AI 正文的日誌右下角點擊 ☆ 圖示，就能把喜歡的內容收藏到這裡隨時查看。
      </p>
      <p v-else-if="!filtered.length" class="muted fav-empty">
        沒有符合「{{ query }}」的收藏內容。
      </p>

      <div v-else class="fav-list">
        <article v-for="item in filtered" :key="item.id" class="fav-card">
          <header class="fav-card-head">
            <span class="fav-kind">
              <GameIcon :name="KIND[item.kind]?.icon ?? 'book'" :size="13" />
              {{ KIND[item.kind]?.name ?? '日誌' }}
            </span>
            <strong class="fav-scene">{{ item.scene }}</strong>
            <span class="fav-when">{{ formatTime(item.time) }}</span>
            <div class="fav-actions">
              <button
                type="button"
                class="small ghost"
                title="複製這段正文"
                @click="copyStory(item)"
              ><GameIcon :name="copiedId === item.id ? 'check' : 'copy'" :size="13" /><span>{{ copiedId === item.id ? '已複製' : '複製' }}</span></button>
              <button
                type="button"
                class="small ghost fav-remove"
                title="取消收藏"
                @click="removeItem(item)"
              ><GameIcon name="starFilled" :size="13" /><span>取消收藏</span></button>
            </div>
          </header>
          <p class="fav-summary">{{ item.summary }}</p>
          <div class="fav-story story-paper" data-no-convert>
            <p v-for="(para, i) in narrationParagraphs(item.story)" :key="i">{{ para }}</p>
          </div>
        </article>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
.fav-dialog {
  display: grid;
  gap: 12px;
}
.fav-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.fav-search {
  flex: 1 1 220px;
  max-width: 320px;
  min-width: 0;
}
.fav-empty {
  text-align: center;
  padding: 28px 12px;
  margin: 0;
  line-height: 1.7;
}
.fav-list {
  display: grid;
  gap: 14px;
}
.fav-card {
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--gold-lo);
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.22);
}
.fav-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-bottom: 6px;
}
.fav-kind {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-xs);
  color: var(--accent);
}
.fav-scene {
  font-size: var(--fs-sm);
  color: var(--text);
}
.fav-when {
  font-size: var(--fs-xs);
  color: var(--muted);
}
.fav-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.fav-actions button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.fav-remove {
  color: var(--gold-hi);
}
.fav-summary {
  margin: 0 0 8px;
  font-size: var(--fs-sm);
  color: var(--text);
}
.fav-story {
  margin: 0;
}
@media (max-width: 600px) {
  .fav-card {
    padding: 10px;
  }
  .fav-actions {
    width: 100%;
    justify-content: flex-end;
    margin-left: 0;
  }
}
</style>

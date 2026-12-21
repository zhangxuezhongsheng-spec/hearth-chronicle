<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { FavoriteLogEntry, FavoriteLogImage, Report } from '@/engine/types'
import { formatTime } from '@/engine/state'
import { anchorMatches, narrationParagraphs } from '@/narrator/paragraphs'
import { useGame } from '@/stores/game'
import { useScenes } from '@/stores/scenes'
import { copyText } from '@/utils/clipboard'
import AppDialog from './AppDialog.vue'
import GameIcon from './ui/GameIcon.vue'
import type { IconName } from './ui/iconPaths'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const game = useGame()
const scenes = useScenes()
const query = ref('')
const copiedId = ref<string | null>(null)
const zoomedImage = ref<{ url: string; caption?: string } | null>(null)
const lightboxEl = ref<HTMLDialogElement | null>(null)

function syncLightbox() {
  const d = lightboxEl.value
  if (!d) return
  const hasNative = typeof d.showModal === 'function' && typeof d.close === 'function'
  if (zoomedImage.value) {
    if (hasNative) {
      if (!d.open && d.isConnected) {
        try {
          d.showModal()
        } catch {
          d.setAttribute('open', '')
        }
      }
    } else {
      d.setAttribute('open', '')
    }
  } else if (d.open || d.hasAttribute('open')) {
    if (hasNative) {
      try {
        d.close()
      } catch {
        d.removeAttribute('open')
      }
    } else {
      d.removeAttribute('open')
    }
  }
}

function onLightboxClick(e: MouseEvent) {
  if (e.target === lightboxEl.value) zoomedImage.value = null
}

watch(zoomedImage, () => void nextTick(syncLightbox))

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

function cgUrl(src: string): string {
  return /^(https?:|data:|\/)/.test(src) ? src : `${BASE}${src}`
}

function favImageUrl(img: FavoriteLogImage): string | undefined {
  const seed = game.state?.seed
  if (seed === undefined) return undefined
  return scenes.favUrls[`${seed}:${img.key}`]
}

function imageCount(item: FavoriteLogEntry): number {
  return (item.images?.length ?? 0) + (item.cg?.length ?? 0)
}

interface EntryLayout {
  paragraphs: string[]
  inline: Record<number, FavoriteLogImage[]>
  tail: FavoriteLogImage[]
}

function entryLayout(item: FavoriteLogEntry): EntryLayout {
  const paragraphs = item.story.trim() ? narrationParagraphs(item.story) : []
  const inline: Record<number, FavoriteLogImage[]> = {}
  const tail: FavoriteLogImage[] = []
  for (const img of item.images ?? []) {
    if (
      paragraphs.length > 0
      && img.after !== undefined
      && img.anchor !== undefined
      && anchorMatches(paragraphs, img.after, img.anchor)
    ) {
      ;(inline[img.after] ??= []).push(img)
    } else {
      tail.push(img)
    }
  }
  return { paragraphs, inline, tail }
}

async function ensureImagesLoaded() {
  if (!props.open || !game.state) return
  const all = list.value.flatMap((entry) => entry.images ?? [])
  if (all.length) await scenes.loadFavoriteImages(game.state.seed, all)
}

watch([() => props.open, list], ([on]) => {
  if (!on) {
    query.value = ''
    zoomedImage.value = null
  } else {
    void ensureImagesLoaded()
  }
}, { immediate: true, deep: true })

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && zoomedImage.value) {
    e.stopPropagation()
    zoomedImage.value = null
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  syncLightbox()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  const d = lightboxEl.value
  if (d?.open) {
    try {
      d.close()
    } catch {
      d.removeAttribute('open')
    }
  }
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
        <span class="small muted">共收藏 {{ list.length }} 篇日誌（含當時的圖片，隨存檔保存）</span>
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
        還沒有收藏任何冒險日誌。在含有 AI 正文或插圖／CG 的日誌右下角點擊 ☆ 圖示，就能把喜歡的內容與當時的圖片一起收藏到這裡隨時查看。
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
            <span v-if="imageCount(item)" class="fav-img-badge" title="收藏時同步保存的圖片數量">
              <GameIcon name="image" :size="12" /> {{ imageCount(item) }} 張圖
            </span>
            <div class="fav-actions">
              <button
                v-if="item.story.trim()"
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

          <!-- 內建劇情 CG -->
          <div v-if="item.cg?.length" class="fav-cg-list">
            <figure
              v-for="(cg, ci) in item.cg"
              :key="`${cg.src}-${ci}`"
              class="fav-img-card"
              role="button"
              tabindex="0"
              title="點擊放大欣賞"
              @click="zoomedImage = { url: cgUrl(cg.src), caption: cg.caption }"
              @keydown.enter.prevent="zoomedImage = { url: cgUrl(cg.src), caption: cg.caption }"
            >
              <img :src="cgUrl(cg.src)" :alt="cg.caption ?? '劇情 CG'" loading="lazy" />
              <figcaption v-if="cg.caption">{{ cg.caption }}</figcaption>
            </figure>
          </div>

          <template v-for="lay in [entryLayout(item)]" :key="item.id + '-layout'">
            <div v-if="lay.paragraphs.length" class="fav-story story-paper" data-no-convert>
              <template v-for="(para, i) in lay.paragraphs" :key="i">
                <p>{{ para }}</p>
                <div v-if="lay.inline[i]?.length" class="fav-inline-imgs">
                  <figure
                    v-for="img in lay.inline[i]"
                    :key="img.key"
                    class="fav-img-card fav-scene-card"
                    :class="{ missing: !favImageUrl(img) }"
                  >
                    <img
                      v-if="favImageUrl(img)"
                      :src="favImageUrl(img)"
                      alt="收藏的日誌插圖"
                      loading="lazy"
                      title="點擊放大欣賞"
                      @click="zoomedImage = { url: favImageUrl(img)! }"
                    />
                    <span v-else class="small muted fav-img-missing">圖片載入中或遺失</span>
                  </figure>
                </div>
              </template>
            </div>

            <div v-if="lay.tail.length" class="fav-tail-imgs">
              <figure
                v-for="img in lay.tail"
                :key="img.key"
                class="fav-img-card fav-scene-card"
                :class="{ missing: !favImageUrl(img) }"
              >
                <img
                  v-if="favImageUrl(img)"
                  :src="favImageUrl(img)"
                  alt="收藏的日誌插圖"
                  loading="lazy"
                  title="點擊放大欣賞"
                  @click="zoomedImage = { url: favImageUrl(img)! }"
                />
                <span v-else class="small muted fav-img-missing">圖片載入中或遺失</span>
              </figure>
            </div>
          </template>
        </article>
      </div>
    </div>

    <Teleport to="body">
      <dialog
        ref="lightboxEl"
        class="fav-lightbox"
        aria-label="放大檢視收藏的圖片"
        @close="zoomedImage = null"
        @click="onLightboxClick"
      >
        <div v-if="zoomedImage" class="fav-lightbox-inner">
          <img :src="zoomedImage.url" :alt="zoomedImage.caption ?? '收藏的圖片'" />
          <p v-if="zoomedImage.caption">{{ zoomedImage.caption }}</p>
          <button type="button" class="fav-lightbox-close" @click="zoomedImage = null">關閉</button>
        </div>
      </dialog>
    </Teleport>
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
.fav-img-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: var(--fs-xs);
  color: var(--gold-hi);
  border: 1px solid rgba(217, 168, 79, 0.35);
  background: rgba(217, 168, 79, 0.1);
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
.fav-cg-list,
.fav-tail-imgs {
  display: grid;
  gap: 8px;
  margin: 8px 0;
}
.fav-inline-imgs {
  display: grid;
  gap: 8px;
  margin: 8px 0 12px;
}
.fav-img-card {
  margin: 0;
  border: 1px solid rgba(212, 168, 96, 0.32);
  border-radius: 6px;
  overflow: hidden;
  background: rgba(10, 8, 6, 0.72);
  max-width: 640px;
}
.fav-img-card img {
  display: block;
  width: 100%;
  max-height: 440px;
  object-fit: cover;
  cursor: zoom-in;
}
.fav-img-card figcaption {
  padding: 6px 10px;
  font-size: var(--fs-xs);
  color: #e6d5b8;
  border-top: 1px solid rgba(212, 168, 96, 0.2);
}
.fav-img-card.missing {
  padding: 12px;
  text-align: center;
  border-style: dashed;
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

<style>
.fav-lightbox {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  max-width: none;
  max-height: none;
  margin: 0;
  border: none;
  padding: 24px;
  box-sizing: border-box;
  background: transparent;
  overflow: auto;
}
.fav-lightbox:not([open]) {
  display: none;
}
.fav-lightbox[open] {
  display: grid;
  place-items: center;
}
.fav-lightbox::backdrop {
  background: rgba(5, 4, 3, 0.88);
  backdrop-filter: blur(6px);
}
.fav-lightbox-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: min(94vw, 1280px);
  max-height: 92vh;
}
.fav-lightbox-inner img {
  max-width: 100%;
  max-height: 80vh;
  object-fit: contain;
  border-radius: 10px;
  border: 1px solid rgba(232, 196, 126, 0.45);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8);
}
.fav-lightbox-inner p {
  margin: 0;
  color: #f3e6cc;
  font-size: 13px;
  text-align: center;
}
.fav-lightbox-close {
  padding: 6px 18px;
  border-radius: 999px;
  border: 1px solid rgba(232, 196, 126, 0.42);
  background: rgba(24, 18, 13, 0.92);
  color: #f2dfc0;
  font-size: 13px;
  cursor: pointer;
}
.fav-lightbox-close:hover {
  border-color: rgba(245, 214, 148, 0.75);
  color: #fff5e0;
}
</style>

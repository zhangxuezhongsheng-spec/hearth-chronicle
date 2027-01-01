<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import HearthDebateCard from './HearthDebateCard.vue'
import {
  DEBATE_DECK_MAX,
  DEBATE_DECK_MIN,
  ensureDebateProfile,
} from '@/engine/debate'
import {
  DEBATE_BUILD_META,
  DEBATE_CARDS,
  resolveCardStats,
  type DebateBuildArchetype,
  type DebateCardRarity,
  type DebatePresetId,
  type DebateStyle,
} from '@/engine/debateCards'
import { useGame } from '@/stores/game'

const game = useGame()
const filterStyle = ref<'all' | DebateStyle>('all')
const filterBuild = ref<'all' | DebateBuildArchetype>('all')
const BUILD_LIST = Object.values(DEBATE_BUILD_META)
const draftDeck = ref<string[]>([])
const deckError = ref('')
const page = ref(0)
const flipAnim = ref<'next' | 'prev' | null>(null)
const PAGE_SIZE = 6
const activeTimers = new Set<number>()
let isUnmounted = false

function trackTimeout(fn: () => void, ms: number): number {
  const id = window.setTimeout(() => {
    activeTimers.delete(id)
    if (isUnmounted) return
    fn()
  }, ms)
  activeTimers.add(id)
  return id
}

function clearTimers(): void {
  for (const id of activeTimers) {
    window.clearTimeout(id)
  }
  activeTimers.clear()
}

onBeforeUnmount(() => {
  isUnmounted = true
  clearTimers()
})

const profile = computed(() => (game.state ? ensureDebateProfile(game.state) : null))

function triggerBookFlipSfx() {
  void import('@/fx/debateSfx').then((m) => m.playDebateBookFlip?.()).catch(() => {})
}
function triggerHoverSfx() {
  void import('@/fx/debateSfx').then((m) => m.playDebateCardHover?.()).catch(() => {})
}

watch(
  () => game.debateDeckDialogOpen,
  (open) => {
    if (open && profile.value) {
      draftDeck.value = [...profile.value.activeDeck]
      deckError.value = ''
      page.value = 0
      triggerBookFlipSfx()
    } else if (!open) {
      clearTimers()
      flipAnim.value = null
    }
  },
  { immediate: true },
)

const allPoolCards = computed(() =>
  Object.values(DEBATE_CARDS).filter(
    (c) =>
      c.source === 'starter' ||
      c.source === 'pool' ||
      c.source === 'class' ||
      c.source === 'heritage' ||
      c.source === 'content',
  ),
)

const RARITY_RANK: Record<DebateCardRarity, number> = {
  epic: 4,
  rare: 3,
  uncommon: 2,
  common: 1,
}

const filteredCards = computed(() => {
  const col = profile.value?.collection ?? {}
  return allPoolCards.value
    .filter((c) => filterStyle.value === 'all' || c.style === filterStyle.value)
    .filter((c) => filterBuild.value === 'all' || c.buildTag === filterBuild.value)
    .sort((a, b) => {
      const aHas = a.id in col ? 1 : 0
      const bHas = b.id in col ? 1 : 0
      if (aHas !== bHas) return bHas - aHas
      if (a.cost !== b.cost) return a.cost - b.cost
      if (RARITY_RANK[a.rarity] !== RARITY_RANK[b.rarity]) return RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity]
      return a.name.localeCompare(b.name, 'zh-Hant')
    })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredCards.value.length / PAGE_SIZE)))

const pageCards = computed(() => {
  const safePage = Math.min(page.value, totalPages.value - 1)
  const start = safePage * PAGE_SIZE
  return filteredCards.value.slice(start, start + PAGE_SIZE)
})

const unlockedCount = computed(() => {
  const col = profile.value?.collection ?? {}
  return allPoolCards.value.filter((c) => c.id in col).length
})

/** 右頁牌組條目（按費用由低到高合併排序，致敬爐石右側牌組列表！） */
const deckSummaryRows = computed(() => {
  const col = profile.value?.collection ?? {}
  const map = new Map<string, number>()
  for (const id of draftDeck.value) {
    map.set(id, (map.get(id) ?? 0) + 1)
  }
  return [...map.entries()]
    .map(([cardId, count]) => {
      const def = DEBATE_CARDS[cardId] ?? DEBATE_CARDS.lg_reason!
      const lv = col[cardId] ?? 0
      const stats = resolveCardStats(cardId, lv)
      return {
        cardId,
        name: stats.displayName,
        cost: stats.cost,
        style: def.style,
        rarity: def.rarity,
        count,
      }
    })
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'zh-Hant'))
})

/** 法力費用曲線分佈（0 / 1 / 2+ 費） */
const manaCurve = computed(() => {
  const col = profile.value?.collection ?? {}
  const bins = [0, 0, 0]
  for (const id of draftDeck.value) {
    const c = resolveCardStats(id, col[id] ?? 0).cost
    const idx = Math.min(2, Math.max(0, c))
    bins[idx] = (bins[idx] ?? 0) + 1
  }
  const peak = Math.max(1, ...bins)
  return [
    { label: '0費', count: bins[0]!, pct: Math.round((bins[0]! / peak) * 100) },
    { label: '1費', count: bins[1]!, pct: Math.round((bins[1]! / peak) * 100) },
    { label: '2費+', count: bins[2]!, pct: Math.round((bins[2]! / peak) * 100) },
  ]
})

function switchTab(tab: 'all' | DebateStyle) {
  if (filterStyle.value === tab) return
  filterStyle.value = tab
  page.value = 0
  triggerBookFlipSfx()
}

function switchBuildFilter(b: 'all' | DebateBuildArchetype) {
  if (filterBuild.value === b) return
  filterBuild.value = b
  page.value = 0
  triggerBookFlipSfx()
}

function goPage(delta: -1 | 1) {
  const next = page.value + delta
  if (next < 0 || next >= totalPages.value) return
  flipAnim.value = delta > 0 ? 'next' : 'prev'
  page.value = next
  triggerBookFlipSfx()
  trackTimeout(() => { flipAnim.value = null }, 260)
}

function copiesInDraft(cardId: string): number {
  return draftDeck.value.filter((id) => id === cardId).length
}

function maxCopiesOf(cardId: string): number {
  const def = DEBATE_CARDS[cardId]
  return def?.source === 'starter' ? 2 : 1
}

function addCardToDraft(cardId: string) {
  deckError.value = ''
  if (!profile.value || !(cardId in profile.value.collection)) return
  if (draftDeck.value.length >= DEBATE_DECK_MAX) {
    deckError.value = `牌組最多攜帶 ${DEBATE_DECK_MAX} 張牌`
    return
  }
  if (copiesInDraft(cardId) >= maxCopiesOf(cardId)) {
    deckError.value = `此卡最多攜帶 ${maxCopiesOf(cardId)} 張`
    return
  }
  draftDeck.value.push(cardId)
  triggerHoverSfx()
}

function removeCardFromDraft(cardId: string) {
  deckError.value = ''
  const idx = draftDeck.value.lastIndexOf(cardId)
  if (idx >= 0) {
    draftDeck.value.splice(idx, 1)
    triggerHoverSfx()
  }
}

function applyPreset(preset: DebatePresetId) {
  deckError.value = ''
  game.switchDebatePreset(preset)
  if (profile.value) {
    draftDeck.value = [...profile.value.activeDeck]
  }
  triggerBookFlipSfx()
}

function saveDraft() {
  deckError.value = ''
  const res = game.saveDebateDeck(draftDeck.value)
  if (!res.ok) {
    deckError.value = res.error ?? '儲存失敗'
    return
  }
  triggerBookFlipSfx()
  game.closeDebateDeckDialog()
}
</script>

<template>
  <Teleport to="body">
    <div v-if="game.debateDeckDialogOpen && profile" class="tome-backdrop" @click.self="game.closeDebateDeckDialog()">
      <!-- 攤開的中世紀精裝雙頁古書《話術典籍》 -->
      <div class="grimoire-shell">
        <!-- 頂部絲綢分類書籤頁籤 -->
        <nav class="silk-bookmarks" aria-label="話術典籍流派書籤">
          <button type="button" class="bm-tab" :class="{ on: filterStyle === 'all' }" @click="switchTab('all')">📖 全部典藏</button>
          <button type="button" class="bm-tab bm-logic" :class="{ on: filterStyle === 'logic' }" @click="switchTab('logic')">📘 邏輯</button>
          <button type="button" class="bm-tab bm-intimidate" :class="{ on: filterStyle === 'intimidate' }" @click="switchTab('intimidate')">🔥 威懾</button>
          <button type="button" class="bm-tab bm-charm" :class="{ on: filterStyle === 'charm' }" @click="switchTab('charm')">💖 魅惑</button>
          <button type="button" class="bm-tab bm-neutral" :class="{ on: filterStyle === 'neutral' }" @click="switchTab('neutral')">⚖️ 通用</button>
          <button type="button" class="bm-close" title="闔上典籍" @click="game.closeDebateDeckDialog()">✕ 闔上書卷</button>
        </nav>

        <!-- 皮革燙金精裝封面外殼 -->
        <div class="leather-cover">
          <span class="brass-corner tl" /><span class="brass-corner tr" />
          <span class="brass-corner bl" /><span class="brass-corner br" />

          <!-- 雙頁羊皮紙內頁 -->
          <div class="open-spread">
            <!-- ═══ 左書頁：爐石級實體卡牌典藏陳列 ═══ -->
            <section class="book-page left-page" :class="flipAnim ? `flip-${flipAnim}` : ''">
              <header class="page-head">
                <div class="page-title">
                  <h2>📜 話術典籍・萬象構築收藏</h2>
                  <small>已收錄 {{ unlockedCount }}/{{ allPoolCards.length }} 張・八大體系 × 大世界職業／種族／爵位／莊園／生活連動</small>
                </div>
                <div class="record-seal">{{ profile.wins }} 勝 / {{ profile.losses }} 負</div>
              </header>

              <!-- 8 大構築體系篩選晶片列＋當前體系核心機制說明 -->
              <div class="build-filter-bar">
                <button
                  type="button"
                  class="bf-chip"
                  :class="{ on: filterBuild === 'all' }"
                  @click="switchBuildFilter('all')"
                >
                  ✨ 全部體系
                </button>
                <button
                  v-for="bm in BUILD_LIST"
                  :key="bm.id"
                  type="button"
                  class="bf-chip"
                  :class="{ on: filterBuild === bm.id }"
                  :title="bm.summary"
                  @click="switchBuildFilter(bm.id)"
                >
                  {{ bm.icon }} {{ bm.short }}
                </button>
              </div>
              <p v-if="filterBuild !== 'all'" class="build-summary-banner">
                <strong>{{ DEBATE_BUILD_META[filterBuild].icon }} {{ DEBATE_BUILD_META[filterBuild].name }}：</strong>
                {{ DEBATE_BUILD_META[filterBuild].summary }}
              </p>

              <div class="cards-showcase">
                <div
                  v-for="c in pageCards"
                  :key="c.id"
                  class="card-pedestal"
                  :class="{ unlocked: c.id in profile.collection }"
                  @mouseenter="triggerHoverSfx"
                >
                  <div class="card-click-area" @click="c.id in profile.collection ? addCardToDraft(c.id) : undefined">
                    <HearthDebateCard
                      :card-id="c.id"
                      :upgrade-level="profile.collection[c.id] ?? 0"
                      :locked="!(c.id in profile.collection)"
                      :deck-badge="c.id in profile.collection ? `${copiesInDraft(c.id)}/${maxCopiesOf(c.id)}` : undefined"
                      size="book"
                    />
                  </div>
                  <div class="pedestal-ctrl">
                    <template v-if="c.id in profile.collection">
                      <button type="button" class="p-act" :disabled="copiesInDraft(c.id) <= 0" @click="removeCardFromDraft(c.id)">−</button>
                      <span class="p-cnt">已編 {{ copiesInDraft(c.id) }}/{{ maxCopiesOf(c.id) }}</span>
                      <button type="button" class="p-act" :disabled="copiesInDraft(c.id) >= maxCopiesOf(c.id) || draftDeck.length >= DEBATE_DECK_MAX" @click="addCardToDraft(c.id)">＋</button>
                    </template>
                    <span v-else class="p-lock" :title="c.unlockHint || '舌戰戰後頓悟收錄'">
                      🔒 {{ c.unlockHint || '戰後頓悟解鎖' }}
                    </span>
                  </div>
                </div>
              </div>

              <footer class="page-pager">
                <button type="button" class="pager-btn" :disabled="page <= 0" @click="goPage(-1)">‹ 上一頁</button>
                <span class="page-num">— 第 {{ page + 1 }} / {{ totalPages }} 頁 —</span>
                <button type="button" class="pager-btn" :disabled="page >= totalPages - 1" @click="goPage(1)">下一頁 ›</button>
              </footer>
            </section>

            <!-- 中央立體書脊裝訂折痕 -->
            <div class="book-spine" aria-hidden="true" />

            <!-- ═══ 右書頁：爐石風格出戰牌組名錄＋法力曲線＋快速流派預設 ═══ -->
            <aside class="book-page right-page">
              <header class="page-head">
                <div class="page-title">
                  <h2>🖋️ 出戰牌組名錄</h2>
                  <small>需攜帶 {{ DEBATE_DECK_MIN }}～{{ DEBATE_DECK_MAX }} 張（推薦 12～16 張）</small>
                </div>
                <span class="deck-counter" :class="{ warn: draftDeck.length < DEBATE_DECK_MIN || draftDeck.length > DEBATE_DECK_MAX }">
                  {{ draftDeck.length }} / {{ DEBATE_DECK_MAX }}
                </span>
              </header>

              <!-- 快速流派預設 + 8 大體系一鍵組牌 -->
              <div class="preset-strip">
                <button type="button" class="pre-btn" :class="{ on: profile.activePreset === 'balanced' }" @click="applyPreset('balanced')">⚖️ 均衡</button>
                <button type="button" class="pre-btn" :class="{ on: profile.activePreset === 'logic' }" @click="applyPreset('logic')">📘 邏輯</button>
                <button type="button" class="pre-btn" :class="{ on: profile.activePreset === 'intimidate' }" @click="applyPreset('intimidate')">🔥 威懾</button>
                <button type="button" class="pre-btn" :class="{ on: profile.activePreset === 'charm' }" @click="applyPreset('charm')">💖 魅惑</button>
              </div>
              <div class="preset-strip build-preset-strip">
                <button
                  v-for="bm in BUILD_LIST"
                  :key="`pre-${bm.id}`"
                  type="button"
                  class="pre-btn pre-build"
                  :class="{ on: profile.activePreset === bm.id }"
                  :title="`一鍵按【${bm.name}】體系組牌：${bm.summary}`"
                  @click="applyPreset(bm.id)"
                >
                  {{ bm.icon }}{{ bm.short }}
                </button>
              </div>

              <!-- 法力費用曲線 -->
              <div class="curve-box">
                <div v-for="b in manaCurve" :key="b.label" class="curve-col">
                  <span class="c-num">{{ b.count }}</span>
                  <div class="c-track"><div class="c-bar" :style="{ height: `${Math.max(10, b.pct)}%` }" /></div>
                  <span class="c-lbl">{{ b.label }}</span>
                </div>
              </div>

              <!-- 爐石經典長條牌組條目（點擊即可移出 1 張） -->
              <div class="deck-ribbon-list">
                <button
                  v-for="row in deckSummaryRows"
                  :key="row.cardId"
                  type="button"
                  class="deck-ribbon"
                  :class="[`st-${row.style}`, `rar-${row.rarity}`]"
                  title="點擊移出一張"
                  @click="removeCardFromDraft(row.cardId)"
                >
                  <span class="dr-cost">{{ row.cost }}</span>
                  <span class="dr-gem" :class="`g-${row.rarity}`" />
                  <span class="dr-name">{{ row.name }}</span>
                  <span v-if="row.count > 1" class="dr-qty">×{{ row.count }}</span>
                </button>
              </div>

              <div class="right-foot">
                <p v-if="deckError" class="deck-err">{{ deckError }}</p>
                <p v-else class="deck-tip">點擊左頁卡牌即可編入，重複獲得同張牌自動升階至 ++。</p>
                <div class="save-row">
                  <button type="button" class="btn-wax-sec" @click="game.closeDebateDeckDialog()">取消</button>
                  <button
                    type="button"
                    class="btn-wax-seal"
                    :disabled="draftDeck.length < DEBATE_DECK_MIN || draftDeck.length > DEBATE_DECK_MAX"
                    @click="saveDraft"
                  >
                    🕯️ 火漆封印・儲存牌組
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.tome-backdrop {
  position: fixed; inset: 0; z-index: 9992;
  background: radial-gradient(circle at 50% 45%, rgba(30, 18, 10, 0.72), rgba(10, 6, 3, 0.9));
  backdrop-filter: blur(5px);
  display: grid; place-items: center; padding: 14px;
  font-family: 'Noto Serif TC', 'LXGW WenKai TC', Georgia, serif;
}

.grimoire-shell {
  width: min(1240px, 98vw);
  max-height: 94vh;
  display: flex; flex-direction: column;
}

/* 頂部絲綢書籤頁籤 */
.silk-bookmarks {
  display: flex; align-items: flex-end; gap: 6px; padding: 0 26px;
}
.bm-tab {
  padding: 7px 16px 8px; border-radius: 10px 10px 0 0;
  border: 1.5px solid #8a6434; border-bottom: none;
  background: linear-gradient(180deg, #5c3b20, #3b2412);
  color: #e9d2a8; font-size: 13px; font-weight: 800; cursor: pointer;
  transform: translateY(2px); transition: transform 0.16s, filter 0.15s;
}
.bm-tab.on {
  transform: translateY(0);
  background: linear-gradient(180deg, #f3e0b8, #d8b578);
  color: #2e1c0c; border-color: #f4d284;
  box-shadow: 0 -4px 14px rgba(244, 210, 132, 0.35);
}
.bm-tab.bm-logic.on { background: linear-gradient(180deg, #cce4ff, #7eb0eb); color: #102b52; }
.bm-tab.bm-intimidate.on { background: linear-gradient(180deg, #ffd4ca, #e37e68); color: #4f120b; }
.bm-tab.bm-charm.on { background: linear-gradient(180deg, #ffd4eb, #e382b6); color: #4d1032; }
.bm-close {
  margin-left: auto; padding: 6px 14px; border-radius: 9px 9px 0 0;
  border: 1.5px solid rgba(212, 161, 77, 0.55); border-bottom: none;
  background: rgba(45, 22, 14, 0.92); color: #f6d8a8; font-size: 12.5px; font-weight: 800; cursor: pointer;
}
.bm-close:hover { background: #6b2919; color: #fff; }

/* 皮革燙金精裝封面 */
.leather-cover {
  position: relative;
  padding: 14px; border-radius: 16px;
  background: linear-gradient(135deg, #4f2518 0%, #2f140c 52%, #472014 100%);
  border: 3px solid #c99748;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.78), inset 0 0 0 2px rgba(255, 224, 152, 0.22);
}
.brass-corner {
  position: absolute; width: 24px; height: 24px; pointer-events: none; z-index: 5;
  border: 3px solid #e3b55a;
}
.brass-corner.tl { top: 5px; left: 5px; border-right: none; border-bottom: none; border-radius: 10px 0 0 0; }
.brass-corner.tr { top: 5px; right: 5px; border-left: none; border-bottom: none; border-radius: 0 10px 0 0; }
.brass-corner.bl { bottom: 5px; left: 5px; border-right: none; border-top: none; border-radius: 0 0 0 10px; }
.brass-corner.br { bottom: 5px; right: 5px; border-left: none; border-top: none; border-radius: 0 0 10px 0; }

/* 雙頁攤開羊皮紙書頁 */
.open-spread {
  display: grid; grid-template-columns: 1fr 18px 340px;
  min-height: min(76vh, 690px); max-height: 82vh;
  border-radius: 10px; overflow: hidden;
  background: #e6d2aa;
  box-shadow: inset 0 0 24px rgba(72, 44, 16, 0.45);
}

.book-page {
  display: flex; flex-direction: column; padding: 14px 18px 12px;
  color: #2c1d0f; min-height: 0;
}
.left-page {
  background:
    linear-gradient(90deg, #ead7b0 0%, #f5e9cc 14%, #f8eed5 84%, #dbc294 100%);
  transition: transform 0.24s ease, opacity 0.24s ease;
}
.left-page.flip-next { animation: pageFlipNext 0.26s ease; }
.left-page.flip-prev { animation: pageFlipPrev 0.26s ease; }
@keyframes pageFlipNext { 0% { opacity: 0.45; transform: translateX(18px); } 100% { opacity: 1; transform: translateX(0); } }
@keyframes pageFlipPrev { 0% { opacity: 0.45; transform: translateX(-18px); } 100% { opacity: 1; transform: translateX(0); } }

.right-page {
  background:
    linear-gradient(90deg, #d7be8f 0%, #f5e8ca 12%, #f1e0bb 88%, #e1ca9c 100%);
}

/* 中央立體書脊折痕 */
.book-spine {
  background: linear-gradient(90deg, rgba(64, 38, 14, 0.52) 0%, rgba(28, 15, 6, 0.78) 48%, rgba(64, 38, 14, 0.48) 100%);
  box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.65);
}

.page-head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
  padding-bottom: 8px; border-bottom: 2px double rgba(122, 82, 36, 0.42);
}
.page-title h2 { margin: 0; font-size: 17px; font-weight: 900; color: #36200d; }
.page-title small { display: block; margin-top: 2px; font-size: 11px; color: #6e5030; }
.record-seal {
  padding: 3px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 800;
  background: rgba(122, 76, 30, 0.14); border: 1px solid rgba(122, 76, 30, 0.4); color: #5c3714;
  white-space: nowrap;
}
.deck-counter {
  padding: 3px 10px; border-radius: 999px; font-size: 13px; font-weight: 900;
  background: #3d2612; color: #ffe49c; border: 1.5px solid #c99442;
}
.deck-counter.warn { background: #8f1d1d; color: #fff; border-color: #ff9c9c; }

/* 左頁 6 卡爐石展示網格 */
.cards-showcase {
  flex: 1; overflow-y: auto;
  display: grid; grid-template-columns: repeat(3, minmax(176px, 1fr));
  gap: 16px 12px; padding: 18px 8px 10px;
  justify-items: center; align-content: start;
}
.card-pedestal {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
}
.card-click-area {
  cursor: pointer; transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.card-pedestal.unlocked .card-click-area:hover { transform: translateY(-6px) scale(1.04); }
.pedestal-ctrl {
  display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: #4d341c;
}
.p-act {
  width: 24px; height: 22px; border-radius: 6px; border: 1px solid #8a6234;
  background: #fdf5e4; color: #3a2410; font-weight: 900; cursor: pointer;
}
.p-act:disabled { opacity: 0.35; cursor: not-allowed; }
.p-cnt { font-weight: 800; }
.p-lock {
  font-size: 10.5px; color: #705232; font-weight: 700; text-align: center;
  max-width: 176px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

.build-filter-bar {
  display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px;
}
.bf-chip {
  padding: 3px 9px; border-radius: 999px; border: 1px solid rgba(138, 98, 52, 0.55);
  background: rgba(255, 248, 232, 0.75); color: #4a2f16; font-size: 11px; font-weight: 800; cursor: pointer;
  transition: background 0.14s, transform 0.12s;
}
.bf-chip:hover { background: #fff4da; transform: translateY(-1px); }
.bf-chip.on {
  background: linear-gradient(180deg, #6e3f19, #46250c); color: #fff4d8; border-color: #d9a44e;
}
.build-summary-banner {
  margin: 6px 0 0; padding: 5px 10px; border-radius: 7px;
  background: rgba(110, 68, 28, 0.11); border-left: 3px solid #b57b32;
  font-size: 11.5px; color: #3d2510; line-height: 1.38;
}
.build-preset-strip { margin-top: 5px; }
.pre-build { font-size: 10.5px; padding: 3px 2px; }

.page-pager {
  display: flex; align-items: center; justify-content: space-between;
  padding-top: 8px; border-top: 1.5px solid rgba(122, 82, 36, 0.3);
}
.pager-btn {
  padding: 5px 14px; border-radius: 8px; border: 1.5px solid #8c6230;
  background: linear-gradient(180deg, #fbf0d6, #e2c792); color: #36210d;
  font-size: 12.5px; font-weight: 800; cursor: pointer;
}
.pager-btn:disabled { opacity: 0.38; cursor: not-allowed; }
.page-num { font-size: 12.5px; font-weight: 800; color: #634424; letter-spacing: 1px; }

/* 右頁：預設＋費用曲線＋爐石長條卡單 */
.preset-strip { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; margin-top: 9px; }
.pre-btn {
  padding: 4px 4px; border-radius: 7px; border: 1px solid #966d3b;
  background: #f9edd3; color: #3e2712; font-size: 11.5px; font-weight: 800; cursor: pointer;
}
.pre-btn.on { background: #7a4618; color: #fff8e8; border-color: #4a280a; }

.curve-box {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;
  margin-top: 9px; padding: 7px 14px; border-radius: 9px;
  background: rgba(94, 60, 26, 0.1); border: 1px solid rgba(122, 82, 36, 0.25);
}
.curve-col { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.c-num { font-size: 11px; font-weight: 900; color: #543416; }
.c-track { width: 22px; height: 32px; border-radius: 4px; background: rgba(66, 40, 16, 0.16); display: flex; align-items: flex-end; overflow: hidden; }
.c-bar { width: 100%; background: linear-gradient(180deg, #59a8ff, #1f5ea8); border-radius: 3px 3px 0 0; transition: height 0.22s; }
.c-lbl { font-size: 10.5px; color: #6b4d2c; font-weight: 700; }

.deck-ribbon-list {
  flex: 1; overflow-y: auto; margin-top: 9px;
  display: flex; flex-direction: column; gap: 4px; padding-right: 3px;
}
.deck-ribbon {
  display: flex; align-items: center; gap: 7px; padding: 5px 8px; border-radius: 7px;
  border: 1.5px solid #7d592e; background: linear-gradient(90deg, #3a2614, #593b20);
  color: #fff6e2; font-size: 12px; font-weight: 800; cursor: pointer; text-align: left;
  transition: transform 0.12s, filter 0.12s;
}
.deck-ribbon:hover { transform: translateX(3px); filter: brightness(1.12); }
.deck-ribbon.st-logic { background: linear-gradient(90deg, #1b385e, #2b548a); border-color: #559ce6; }
.deck-ribbon.st-intimidate { background: linear-gradient(90deg, #591c14, #872b1e); border-color: #e05a42; }
.deck-ribbon.st-charm { background: linear-gradient(90deg, #571b3b, #852b5b); border-color: #e062a0; }
.dr-cost {
  width: 22px; height: 22px; border-radius: 5px; display: grid; place-items: center; flex: none;
  background: linear-gradient(180deg, #4ba3ff, #164994); color: #fff; font-weight: 900; font-size: 12px;
  border: 1px solid #cce6ff;
}
.dr-gem { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.dr-gem.g-common { background: #e8ecf2; }
.dr-gem.g-uncommon { background: #46a3ff; box-shadow: 0 0 6px #46a3ff; }
.dr-gem.g-rare { background: #c06bff; box-shadow: 0 0 6px #c06bff; }
.dr-gem.g-epic { background: #ffa624; box-shadow: 0 0 8px #ffa624; }
.dr-name { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dr-qty { padding: 0 6px; border-radius: 4px; background: rgba(0, 0, 0, 0.45); color: #ffe38e; font-size: 11px; }

.right-foot { margin-top: 8px; padding-top: 8px; border-top: 1.5px solid rgba(122, 82, 36, 0.3); display: flex; flex-direction: column; gap: 7px; }
.deck-tip { margin: 0; font-size: 11px; color: #694c2c; }
.deck-err { margin: 0; font-size: 11.5px; color: #a81d1d; font-weight: 800; }
.save-row { display: flex; gap: 8px; }
.btn-wax-sec {
  padding: 7px 12px; border-radius: 8px; border: 1.5px solid #8a6232;
  background: #f5e6c8; color: #3a2410; font-size: 12.5px; font-weight: 800; cursor: pointer;
}
.btn-wax-seal {
  flex: 1; padding: 8px 12px; border-radius: 8px; border: 1.5px solid #f7cf78;
  background: linear-gradient(180deg, #b53022, #781810); color: #fff9eb;
  font-size: 13px; font-weight: 900; cursor: pointer;
  box-shadow: 0 4px 12px rgba(120, 24, 16, 0.42);
}
.btn-wax-seal:disabled { opacity: 0.45; cursor: not-allowed; }

@media (max-width: 980px) {
  .open-spread { grid-template-columns: 1fr; overflow-y: auto; }
  .book-spine { display: none; }
  .cards-showcase { grid-template-columns: repeat(2, 1fr); }
}
</style>

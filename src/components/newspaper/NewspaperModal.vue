<script setup lang="ts">
// 《白鸛月報》全屏 3D 物理讀報舞台 ＋ 復古活字精排全覽 ＋ 往期合訂本 ＋ 個人剪報簿
// - 桌面端預設進入 Three.js 真·物理油燈報桌（Newspaper3DStage），無 WebGL 或行動端自動平順降級至活字精排全覽
// - 右側滑出「復古剪報精讀與行動卡」：完整閱讀、隱語暗號展示、一鍵追蹤線索（蓋紅戳）、地圖飛躍定位、剪報收藏

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { findLocation } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { NEWSPAPER_SUBSCRIPTION_COST_CC } from '@/engine/newspaperActions'
import type {
  NewspaperArticle,
  NewspaperArticleStatus,
  NewspaperIssue,
  SavedClipping,
} from '@/engine/worldNewsTypes'
import { Newspaper3DStage } from '@/components/newspaper/newspaperPhysics3D'
import {
  playClippingSnip,
  playPageTurn,
  playPaperRustleLight,
  playStampThud,
} from '@/fx/newspaperSfx'
import { useGame } from '@/stores/game'

type ViewMode = '3d' | 'print' | 'archive' | 'clippings'
type PrintPageFilter = 'all' | 1 | 2 | 3 | 4

const BASE_URL = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'
const NEWSPAPER_ASSET_DIR = `${BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`}assets/newspaper/`
const NEWSPRINT_ALBEDO_URL = `${NEWSPAPER_ASSET_DIR}newsprint_albedo.jpg`
const STORK_WOODCUT_URL = `${NEWSPAPER_ASSET_DIR}stork_masthead_woodcut.jpg`

const MIN_ZOOM = 1.0
const MAX_ZOOM = 1.75
const MOBILE_BREAKPOINT = 768

const game = useGame()

// ── 響應式視窗與 WebGL 能力狀態 ───────────────────────────────────────────────
const viewportWidth = ref<number>(typeof window !== 'undefined' ? window.innerWidth : 1280)
const isMobile = computed(() => viewportWidth.value < MOBILE_BREAKPOINT)
const webglUnavailable = ref(false)

const viewMode = ref<ViewMode>('3d')
const printPageFilter = ref<PrintPageFilter>('all')

// ── 報紙資料派生（嚴格依賴 game.stepTick 追蹤即時狀態） ───────────────────────
const worldNews = computed(() => {
  void game.stepTick
  return game.state?.worldNews
})

/** 按期號由新到舊排列的完整期數列表 */
const issuesDesc = computed<NewspaperIssue[]>(() => {
  void game.stepTick
  const list = worldNews.value?.issues ?? []
  return [...list].sort((a, b) => b.issueNo - a.issueNo)
})

const activeIssueId = ref<string | null>(null)

const activeIssue = computed<NewspaperIssue | null>(() => {
  void game.stepTick
  const list = issuesDesc.value
  if (!list.length) return null
  if (activeIssueId.value) {
    const found = list.find((i) => i.id === activeIssueId.value)
    if (found) return found
  }
  return list[0] ?? null
})

const activeIssueIndexDesc = computed(() => {
  if (!activeIssue.value) return -1
  return issuesDesc.value.findIndex((i) => i.id === activeIssue.value!.id)
})

// 上期＝更舊（desc 索引 +1），下期＝更新（desc 索引 -1）
const prevIssue = computed<NewspaperIssue | null>(() => {
  const idx = activeIssueIndexDesc.value
  return idx >= 0 && idx + 1 < issuesDesc.value.length ? issuesDesc.value[idx + 1] ?? null : null
})

const nextIssue = computed<NewspaperIssue | null>(() => {
  const idx = activeIssueIndexDesc.value
  return idx > 0 ? issuesDesc.value[idx - 1] ?? null : null
})

const clippings = computed<SavedClipping[]>(() => {
  void game.stepTick
  return worldNews.value?.clippings ?? []
})

const isSubscribed = computed(() => {
  void game.stepTick
  const wn = worldNews.value
  const day = game.state?.time.day ?? 0
  return !!wn?.subscribed && (wn.subscribedUntilDay ?? 0) >= day
})

const subscribedDaysLeft = computed(() => {
  void game.stepTick
  const wn = worldNews.value
  const day = game.state?.time.day ?? 0
  if (!wn?.subscribed || wn.subscribedUntilDay === undefined) return 0
  return Math.max(0, wn.subscribedUntilDay - day + 1)
})

// ── 3D 舞台互動與右側精讀卡狀態 ───────────────────────────────────────────────
const canvasRef = ref<HTMLCanvasElement | null>(null)
let stage: Newspaper3DStage | null = null

const currentSpread = ref<0 | 1>(0)
const zoomLevel = ref<number>(1.0)
const hoveredArticle = ref<NewspaperArticle | null>(null)
const selectedArticleId = ref<string | null>(null)
const quickListOpen = ref(false)
const polishingRetryBusy = ref(false)

/** 輕量浮動回饋（訂閱結果、追蹤確認、剪報提示等） */
const noticeText = ref<string | null>(null)
const noticeTone = ref<'gold' | 'good' | 'warn'>('gold')
let noticeTimer: ReturnType<typeof setTimeout> | null = null

function showNotice(text: string, tone: 'gold' | 'good' | 'warn' = 'gold'): void {
  noticeText.value = text
  noticeTone.value = tone
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    noticeText.value = null
    noticeTimer = null
  }, 3200)
}

const selectedArticle = computed<NewspaperArticle | null>(() => {
  void game.stepTick
  const issue = activeIssue.value
  if (!issue || !selectedArticleId.value) return null
  return issue.articles.find((a) => a.id === selectedArticleId.value) ?? null
})

// ── 文章文案與綁定資訊輔助函式 ────────────────────────────────────────────────
function headlineOf(article: NewspaperArticle): string {
  return (article.aiHeadline?.trim() || article.headline || '無題簡訊').trim()
}

function bodyOf(article: NewspaperArticle): string {
  return (article.aiBody?.trim() || article.body || '').trim()
}

function bodyParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean)
}

function splitDropCap(paragraph: string): { first: string; rest: string } {
  const chars = Array.from(paragraph)
  return {
    first: chars[0] ?? '',
    rest: chars.slice(1).join(''),
  }
}

function resolveLocationId(article: NewspaperArticle): string | undefined {
  return article.locationId ?? article.binding?.locationId
}

function resolveLocationName(article: NewspaperArticle): string | undefined {
  if (article.locationName) return article.locationName
  const locId = resolveLocationId(article)
  if (!locId) return undefined
  return findLocation(locId)?.name
}

function knownCodePhraseOf(article: NewspaperArticle, issue: NewspaperIssue | null): string | null {
  const b = article.binding
  if (b?.kind !== 'npc_commission' || !b.codePhrase) return null
  const known = worldNews.value?.knownCodePhrases?.[b.commissionId]
  if (known) return known
  return issue?.read ? b.codePhrase : null
}

function isClipped(issueId: string, articleId: string): boolean {
  void game.stepTick
  const clipId = `clip:${issueId}:${articleId}`
  return clippings.value.some((c) => c.id === clipId)
}

function statusMetaOf(article: NewspaperArticle): {
  label: string
  tone: 'done' | 'active' | 'open' | 'expired' | 'invalidated'
} | null {
  const st: NewspaperArticleStatus | undefined = article.status
  if (!st && !article.binding) return null
  switch (st) {
    case 'done':
      return { label: '✓ 已辦妥', tone: 'done' }
    case 'active':
      return { label: '進行中', tone: 'active' }
    case 'expired':
      return { label: '已過期', tone: 'expired' }
    case 'invalidated':
      return { label: '事主失聯', tone: 'invalidated' }
    case 'open':
    default:
      return article.binding ? { label: '進行中', tone: 'open' } : null
  }
}

function canTrackArticle(article: NewspaperArticle): boolean {
  if (!article.binding) return false
  return article.status !== 'done' && article.status !== 'expired' && article.status !== 'invalidated'
}

function frontHeadlineOf(issue: NewspaperIssue): string {
  const lead = issue.articles.find((a) => a.section === 'front_headline') ?? issue.articles[0]
  return lead ? headlineOf(lead) : '埃隆迪亞大陸時局簡報'
}

function hasPlayerSpotlight(issue: NewspaperIssue): boolean {
  return issue.articles.some((a) => a.section === 'player_spotlight')
}

function countIssueDone(issue: NewspaperIssue): number {
  return issue.articles.filter((a) => a.status === 'done').length
}

function countIssuePlayable(issue: NewspaperIssue): number {
  return issue.articles.filter((a) => !!a.binding).length
}

function issueExistsInArchive(issueId: string): boolean {
  return issuesDesc.value.some((i) => i.id === issueId)
}

function articlesByPage(issue: NewspaperIssue, page: 1 | 2 | 3 | 4): NewspaperArticle[] {
  return issue.articles.filter((a) => a.page === page)
}

const spreadGroups = computed(() => {
  const issue = activeIssue.value
  if (!issue) return []
  return [
    {
      spread: 0 as const,
      title: '第 1–2 版（頭條・懸賞）',
      articles: issue.articles.filter((a) => a.page === 1 || a.page === 2),
    },
    {
      spread: 1 as const,
      title: '第 3–4 版（商情・副刊）',
      articles: issue.articles.filter((a) => a.page === 3 || a.page === 4),
    },
  ]
})

const PAGE_TITLES: Record<1 | 2 | 3 | 4, { title: string; subtitle: string }> = {
  1: { title: '第一版・頭條與世態餘波', subtitle: 'FRONT PAGE · CONTINENTAL CHRONICLE' },
  2: { title: '第二版・公會紅榜與隱語急聘', subtitle: 'BOUNTY BOARD & CLASSIFIEDS' },
  3: { title: '第三版・白鸛商情與吃瓜特報', subtitle: 'MARKET LEDGER & GOSSIP' },
  4: { title: '第四版・埃隆迪亞市井副刊與連載', subtitle: 'FEUILLETON & SERIAL DRAMA' },
}

const visiblePrintPages = computed<(1 | 2 | 3 | 4)[]>(() => {
  if (printPageFilter.value === 'all') return [1, 2, 3, 4]
  return [printPageFilter.value]
})

// ── 3D 報紙實時刷新指紋（AI 潤色、紅戳、追蹤、選中變化時精準重繪貼圖） ────────
const issueRenderFingerprint = computed(() => {
  void game.stepTick
  const issue = activeIssue.value
  if (!issue) return ''
  const parts = issue.articles.map(
    (a) =>
      `${a.id}:${a.status ?? ''}:${a.tracked ? 1 : 0}:${a.aiHeadline?.length ?? 0}:${a.aiBody?.length ?? 0}`,
  )
  return `${issue.id}|${issue.polishStatus}|${selectedArticleId.value ?? ''}|${parts.join(',')}`
})

// ── WebGL 檢測與 Newspaper3DStage 生命週期 ────────────────────────────────────
function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const c = document.createElement('canvas')
    const gl =
      c.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      c.getContext('webgl', { failIfMajorPerformanceCaveat: false })
    return !!gl
  } catch {
    return false
  }
}

function disposeStage(): void {
  if (stage) {
    stage.dispose()
    stage = null
  }
  hoveredArticle.value = null
}

async function ensureStageMounted(): Promise<void> {
  if (!game.newspaperModalOpen || viewMode.value !== '3d' || !activeIssue.value) {
    disposeStage()
    return
  }
  await nextTick()
  if (!game.newspaperModalOpen || viewMode.value !== '3d' || !activeIssue.value) {
    disposeStage()
    return
  }
  const canvas = canvasRef.value
  if (!canvas) return

  if (!stage) {
    if (!detectWebGLSupport()) {
      webglUnavailable.value = true
      viewMode.value = 'print'
      showNotice('偵測不到 WebGL 加速，已自動切換為「精排全覽」復古印刷版面。', 'gold')
      return
    }
    try {
      stage = new Newspaper3DStage(canvas, {
        onSpreadChange: (sp) => {
          currentSpread.value = sp
        },
        onHoverArticle: (art) => {
          hoveredArticle.value = art
        },
        onSelectArticle: (art) => {
          selectedArticleId.value = art.id
          quickListOpen.value = false
          playPaperRustleLight()
        },
        onClickOutside: () => {
          if (selectedArticleId.value) {
            selectedArticleId.value = null
          } else {
            handleClose()
          }
        },
      })
      currentSpread.value = stage.getSpread()
      zoomLevel.value = 1.0
    } catch {
      webglUnavailable.value = true
      disposeStage()
      viewMode.value = 'print'
      showNotice('3D 讀報桌初始化失敗，已平順切換為「精排全覽」模式。', 'gold')
      return
    }
  }

  stage.setIssue(activeIssue.value, selectedArticleId.value)
  stage.resize()
}

// ── 監聽開關、目標期號、模式與內容刷新 ────────────────────────────────────────
watch(
  () => game.newspaperModalOpen,
  (open) => {
    if (typeof document !== 'undefined') {
      document.body.style.overflow = open ? 'hidden' : ''
    }
    if (open) {
      viewportWidth.value = typeof window !== 'undefined' ? window.innerWidth : 1280
      const targetId = game.newspaperTargetIssueId
      if (targetId && issuesDesc.value.some((i) => i.id === targetId)) {
        activeIssueId.value = targetId
      } else {
        activeIssueId.value = issuesDesc.value[0]?.id ?? null
      }
      selectedArticleId.value = null
      quickListOpen.value = false
      currentSpread.value = 0
      zoomLevel.value = 1.0
      viewMode.value = isMobile.value || webglUnavailable.value ? 'print' : '3d'
      printPageFilter.value = isMobile.value ? 1 : 'all'
      void ensureStageMounted()
    } else {
      disposeStage()
      selectedArticleId.value = null
      quickListOpen.value = false
    }
  },
  { immediate: true },
)

watch(
  () => game.newspaperTargetIssueId,
  (targetId) => {
    if (!game.newspaperModalOpen || !targetId) return
    if (targetId !== activeIssueId.value && issuesDesc.value.some((i) => i.id === targetId)) {
      activeIssueId.value = targetId
      selectedArticleId.value = null
      currentSpread.value = 0
      zoomLevel.value = 1.0
      if (stage) {
        if (stage.getSpread() !== 0) stage.flipToSpread(0)
        stage.setZoom(1.0)
      }
      void ensureStageMounted()
    }
  },
)

watch(viewMode, (mode) => {
  if (!game.newspaperModalOpen) return
  if (mode === '3d') {
    void ensureStageMounted()
  } else {
    disposeStage()
    quickListOpen.value = false
  }
})

watch(issueRenderFingerprint, () => {
  if (!game.newspaperModalOpen || viewMode.value !== '3d' || !activeIssue.value) return
  if (stage) {
    stage.setIssue(activeIssue.value, selectedArticleId.value)
  } else {
    void ensureStageMounted()
  }
})

// ── 玩家互動動作 ──────────────────────────────────────────────────────────────
function handleClose(): void {
  disposeStage()
  game.closeNewspaper()
}

function switchViewMode(mode: ViewMode): void {
  if (mode === viewMode.value) return
  if (mode === '3d' && webglUnavailable.value) {
    showNotice('當前環境不支援 WebGL 3D 繪製，請使用「精排全覽」閱讀。', 'warn')
    return
  }
  playPaperRustleLight()
  viewMode.value = mode
}

function selectIssue(issueId: string, openReader = false): void {
  if (!issueId) return
  const changed = issueId !== activeIssue.value?.id
  activeIssueId.value = issueId
  selectedArticleId.value = null
  currentSpread.value = 0
  zoomLevel.value = 1.0
  quickListOpen.value = false
  if (changed) {
    playPageTurn(0.84)
  }
  // 透過 store 開啟目標期號以同步標記已讀並解鎖隱語暗號
  game.openNewspaper(issueId)
  if (openReader && (viewMode.value === 'archive' || viewMode.value === 'clippings')) {
    viewMode.value = isMobile.value || webglUnavailable.value ? 'print' : '3d'
  } else if (stage && activeIssue.value) {
    if (stage.getSpread() !== 0) stage.flipToSpread(0)
    stage.setZoom(1.0)
    stage.setIssue(activeIssue.value, null)
  }
}

function onIssueSelectChange(e: Event): void {
  const val = (e.target as HTMLSelectElement | null)?.value
  if (val) selectIssue(val)
}

function flipSpread(spread: 0 | 1): void {
  currentSpread.value = spread
  if (stage) {
    stage.flipToSpread(spread)
  } else {
    playPageTurn(0.75)
  }
}

function applyZoom(next: number): void {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(next * 100) / 100))
  zoomLevel.value = clamped
  stage?.setZoom(clamped)
}

function onStageWheelSync(e: WheelEvent): void {
  const delta = -Math.sign(e.deltaY) * 0.14
  const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomLevel.value + delta))
  zoomLevel.value = Math.round(next * 100) / 100
}

function pickArticleFromQuickList(article: NewspaperArticle): void {
  selectedArticleId.value = article.id
  quickListOpen.value = false
  const targetSpread: 0 | 1 = article.page <= 2 ? 0 : 1
  if (stage && stage.getSpread() !== targetSpread) {
    stage.flipToSpread(targetSpread)
    currentSpread.value = targetSpread
  } else {
    playPaperRustleLight()
  }
  if (stage && activeIssue.value) {
    stage.setIssue(activeIssue.value, article.id)
  }
}

function onTrackArticle(issueId: string, article: NewspaperArticle): void {
  if (!canTrackArticle(article)) return
  const res = game.trackNewspaperArticle(issueId, article.id)
  if (res.ok) {
    playStampThud()
    if (res.tracked) {
      showNotice(
        article.binding?.kind === 'intel_lead'
          ? '📌 已追蹤線索，並同步點亮大地圖秘境事件點！'
          : `📌 已追蹤【${article.tag}】線索，頂部追蹤列將為你指引方向。`,
        'good',
      )
    } else {
      showNotice('已取消追蹤此條報導線索。', 'gold')
    }
  } else if (res.reason) {
    showNotice(res.reason, 'warn')
  }
}

function onToggleClipping(issueId: string, articleId: string): void {
  const res = game.toggleNewspaperClipping(issueId, articleId)
  if (res.ok) {
    playClippingSnip()
    showNotice(res.saved ? '✂️ 已俐落剪下並收進「我的剪報簿」！' : '已從剪報簿移除該條剪報。', 'gold')
  } else {
    // 若原期數已因歷史上限輪替而無法由引擎重查，仍允許玩家從剪報簿中移除該條目
    const wn = worldNews.value
    const clipId = `clip:${issueId}:${articleId}`
    if (wn) {
      const idx = wn.clippings.findIndex((c) => c.id === clipId)
      if (idx >= 0) {
        wn.clippings.splice(idx, 1)
        playClippingSnip()
        showNotice('已從剪報簿移除該條舊刊剪報。', 'gold')
      }
    }
  }
}

function onFlyToLocation(article: NewspaperArticle): void {
  const locId = resolveLocationId(article)
  if (!locId) return
  playPaperRustleLight()
  handleClose()
  game.flyToWorldLocation(locId)
}

function onSubscribe(): void {
  const res = game.subscribeNewspaper()
  if (res.ok) {
    playStampThud()
    showNotice('🕊️ 已開通白鸛信鷹年度訂閱！每月 1 日新刊將準時飛送至案前。', 'good')
  } else {
    showNotice(
      res.reason === 'insufficient_funds'
        ? `白鸛幣不足，年度信鷹訂閱需 ${formatMoney(NEWSPAPER_SUBSCRIPTION_COST_CC)}。`
        : res.reason || '目前無法辦理信鷹訂閱。',
      'warn',
    )
  }
}

async function onRetryPolish(): Promise<void> {
  const issue = activeIssue.value
  if (!issue || polishingRetryBusy.value) return
  polishingRetryBusy.value = true
  try {
    await game.polishNewspaperIssueWithAi(issue.id)
  } finally {
    polishingRetryBusy.value = false
  }
}

function jumpFromClipping(clip: SavedClipping): void {
  if (!issueExistsInArchive(clip.issueId)) return
  selectIssue(clip.issueId, true)
  nextTick(() => {
    const issue = activeIssue.value
    if (!issue) return
    const art = issue.articles.find((a) => a.id === clip.articleId)
    if (art) {
      selectedArticleId.value = art.id
      const targetSpread: 0 | 1 = art.page <= 2 ? 0 : 1
      if (stage && stage.getSpread() !== targetSpread) {
        stage.flipToSpread(targetSpread)
      }
    }
  })
}

// ── 鍵盤快捷鍵與視窗尺寸監聽 ──────────────────────────────────────────────────
function onKeyDown(e: KeyboardEvent): void {
  if (!game.newspaperModalOpen) return
  if (e.key === 'Escape') {
    e.preventDefault()
    handleClose()
    return
  }
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
  if (viewMode.value === '3d') {
    if (e.key === 'ArrowRight' && currentSpread.value === 0) {
      e.preventDefault()
      flipSpread(1)
    } else if (e.key === 'ArrowLeft' && currentSpread.value === 1) {
      e.preventDefault()
      flipSpread(0)
    }
  }
}

function onWindowResize(): void {
  viewportWidth.value = window.innerWidth
  stage?.resize()
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', onWindowResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('resize', onWindowResize)
  if (noticeTimer) clearTimeout(noticeTimer)
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
  }
  disposeStage()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="stork-modal">
      <div
        v-if="game.newspaperModalOpen"
        class="stork-backdrop"
        :class="{ 'is-floating-3d': viewMode === '3d' }"
        role="dialog"
        aria-modal="true"
        aria-label="《白鸛月報》懸浮讀報台"
        @click.self="handleClose"
      >
        <div class="stork-shell" :class="{ 'is-floating-3d': viewMode === '3d' }" @click.stop>
          <!-- ═══ 頂部復古報館控制欄（深胡桃木＋鎏金細線） ═══ -->
          <header class="gazette-bar">
            <!-- 左側：報頭徽標 ＋ 期號選擇器 ＋ AI 潤色微光膠囊 -->
            <div class="bar-left">
              <div class="brand-seal">
                <span class="brand-icon" aria-hidden="true">📰</span>
                <span class="brand-name">《白鸛月報》</span>
              </div>

              <div v-if="activeIssue" class="issue-nav">
                <button
                  type="button"
                  class="walnut-btn icon-step"
                  :disabled="!prevIssue"
                  title="翻閱上一期舊報"
                  @click="prevIssue && selectIssue(prevIssue.id)"
                >
                  ◀ 上期
                </button>

                <label class="issue-select-wrap">
                  <select
                    class="issue-select"
                    :value="activeIssue.id"
                    aria-label="選擇月報期號"
                    @change="onIssueSelectChange"
                  >
                    <option v-for="iss in issuesDesc" :key="iss.id" :value="iss.id">
                      {{ !iss.read ? '● ' : '' }}第 {{ iss.issueNo }} 期 · {{ iss.dateLabel }}
                    </option>
                  </select>
                </label>

                <button
                  type="button"
                  class="walnut-btn icon-step"
                  :disabled="!nextIssue"
                  title="翻閱下一期新報"
                  @click="nextIssue && selectIssue(nextIssue.id)"
                >
                  下期 ▶
                </button>
              </div>

              <span
                v-if="activeIssue?.polishStatus === 'pending'"
                class="polish-pill"
                title="報社編輯部正以活字特稿語氣潤色本期報導，完成後將無縫更新版面"
              >
                ✦ 報社特稿潤色中…
              </span>
              <button
                v-else-if="activeIssue?.polishStatus === 'failed'"
                type="button"
                class="polish-retry-btn"
                :disabled="polishingRetryBusy"
                title="重試報社 AI 特稿潤色"
                @click="onRetryPolish"
              >
                ↻ 重試特稿潤色
              </button>
            </div>

            <!-- 中間：四大視窗模式切換組 -->
            <nav class="bar-modes" role="tablist" aria-label="讀報檢視模式">
              <button
                type="button"
                role="tab"
                class="mode-tab"
                :class="{ active: viewMode === '3d', muted: webglUnavailable }"
                :aria-selected="viewMode === '3d'"
                @click="switchViewMode('3d')"
              >
                🕯️ 3D 實物桌讀
              </button>
              <button
                type="button"
                role="tab"
                class="mode-tab"
                :class="{ active: viewMode === 'print' }"
                :aria-selected="viewMode === 'print'"
                @click="switchViewMode('print')"
              >
                📄 精排全覽
              </button>
              <button
                type="button"
                role="tab"
                class="mode-tab"
                :class="{ active: viewMode === 'archive' }"
                :aria-selected="viewMode === 'archive'"
                @click="switchViewMode('archive')"
              >
                📚 往期合訂本
                <span v-if="issuesDesc.length" class="tab-count">{{ issuesDesc.length }}</span>
              </button>
              <button
                type="button"
                role="tab"
                class="mode-tab"
                :class="{ active: viewMode === 'clippings' }"
                :aria-selected="viewMode === 'clippings'"
                @click="switchViewMode('clippings')"
              >
                ✂️ 我的剪報簿
                <span v-if="clippings.length" class="tab-count gold">{{ clippings.length }}</span>
              </button>
            </nav>

            <!-- 右側：信鷹年訂 ＋ 3D 翻頁與縮放快捷鈕 ＋ 關閉 -->
            <div class="bar-right">
              <button
                type="button"
                class="sub-btn"
                :class="{ subscribed: isSubscribed }"
                :title="
                  isSubscribed
                    ? `白鸛信鷹年訂有效中（尚餘 ${subscribedDaysLeft} 天），點擊可續訂一年`
                    : `支付 ${formatMoney(NEWSPAPER_SUBSCRIPTION_COST_CC)} 開通全年白鸛信鷹自動遞報`
                "
                @click="onSubscribe"
              >
                <template v-if="isSubscribed">🕊️ 白鸛信鷹年訂中</template>
                <template v-else>🕊️ 年訂 {{ NEWSPAPER_SUBSCRIPTION_COST_CC }} 白鸛</template>
              </button>

              <div v-if="viewMode === '3d' && activeIssue" class="stage-quick-controls">
                <div class="spread-switch" role="group" aria-label="快捷翻頁">
                  <button
                    type="button"
                    class="walnut-btn mini"
                    :class="{ active: currentSpread === 0 }"
                    @click="flipSpread(0)"
                  >
                    第 1–2 版<span class="spread-sub">（頭條・懸賞）</span>
                  </button>
                  <button
                    type="button"
                    class="walnut-btn mini"
                    :class="{ active: currentSpread === 1 }"
                    @click="flipSpread(1)"
                  >
                    第 3–4 版<span class="spread-sub">（商情・副刊）</span>
                  </button>
                </div>

                <div class="zoom-group" role="group" aria-label="報紙縮放">
                  <button
                    type="button"
                    class="walnut-btn zoom-btn"
                    :disabled="zoomLevel <= MIN_ZOOM + 0.01"
                    title="拉遠視角"
                    @click="applyZoom(zoomLevel - 0.25)"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    class="walnut-btn zoom-val"
                    title="重置縮放至 100%"
                    @click="applyZoom(1.0)"
                  >
                    {{ Math.round(zoomLevel * 100) }}%
                  </button>
                  <button
                    type="button"
                    class="walnut-btn zoom-btn"
                    :disabled="zoomLevel >= MAX_ZOOM - 0.01"
                    title="湊近細看鉛字"
                    @click="applyZoom(zoomLevel + 0.25)"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                class="close-btn"
                title="收起報紙 (Esc)"
                aria-label="關閉《白鸛月報》"
                @click="handleClose"
              >
                ✕
              </button>
            </div>
          </header>

          <!-- 浮動輕量操作回饋條 -->
          <Transition name="notice-fade">
            <div v-if="noticeText" class="modal-notice" :class="noticeTone" role="status">
              {{ noticeText }}
            </div>
          </Transition>

          <!-- ═══ 主舞台視口 ═══ -->
          <main class="stork-viewport">
            <!-- 無報紙兜底 -->
            <section v-if="!activeIssue && viewMode !== 'clippings'" class="empty-press">
              <div class="empty-emblem">🗞️</div>
              <h3>白鸛報社正排字鑄印中…</h3>
              <p>目前尚無已發行的《白鸛月報》。每逢新月一日清晨，白鸛信鷹將為你銜來最新一期大陸時報。</p>
            </section>

            <!-- ══ 模式 1：🕯️ 3D 實物桌讀 ══ -->
            <section
              v-else-if="viewMode === '3d' && activeIssue"
              class="stage-3d-wrap"
              @wheel.passive="onStageWheelSync"
            >
              <canvas ref="canvasRef" class="stage-canvas" />
              <div class="stage-vignette" aria-hidden="true" />

              <!-- 底部浮層：懸停文章預覽膠囊 / 溫柔操作輕提示 -->
              <div class="stage-bottom-bar" aria-live="polite">
                <Transition name="capsule-fade" mode="out-in">
                  <div v-if="hoveredArticle" :key="hoveredArticle.id" class="hover-capsule">
                    <span class="hc-verb">點擊查看：</span>
                    <span class="hc-tag">【{{ hoveredArticle.tag }}】</span>
                    <strong class="hc-title">{{ headlineOf(hoveredArticle) }}</strong>
                    <span v-if="resolveLocationName(hoveredArticle)" class="hc-loc">
                      📍 {{ resolveLocationName(hoveredArticle) }}
                    </span>
                    <span v-if="hoveredArticle.status === 'done'" class="hc-stamp done">✓ 已辦妥</span>
                    <span v-else-if="hoveredArticle.tracked" class="hc-stamp track">📌 追蹤中</span>
                  </div>
                  <div v-else key="hint" class="hint-capsule">
                    拖拽右／左頁角翻頁・滾輪湊近細看鉛字・點擊任一報導展開精讀與追蹤
                  </div>
                </Transition>
              </div>

              <!-- 右下角浮動「📋 本期實事清單」快速跳選器 -->
              <div class="quick-list-anchor" :class="{ shifted: !!selectedArticle }">
                <Transition name="pop-up">
                  <div v-if="quickListOpen" class="quick-list-popover">
                    <div class="ql-head">
                      <strong>📋 第 {{ activeIssue.issueNo }} 期・實事目錄</strong>
                      <button type="button" class="ql-close" @click="quickListOpen = false">✕</button>
                    </div>
                    <div class="ql-scroll">
                      <div v-for="grp in spreadGroups" :key="grp.spread" class="ql-group">
                        <div class="ql-group-title">{{ grp.title }}</div>
                        <button
                          v-for="art in grp.articles"
                          :key="art.id"
                          type="button"
                          class="ql-item"
                          :class="{ selected: selectedArticleId === art.id, done: art.status === 'done' }"
                          @click="pickArticleFromQuickList(art)"
                        >
                          <div class="ql-item-top">
                            <span class="ql-tag">{{ art.tag }}</span>
                            <span v-if="resolveLocationName(art)" class="ql-loc">📍 {{ resolveLocationName(art) }}</span>
                            <span v-if="art.status === 'done'" class="ql-badge done">✓ 已辦妥</span>
                            <span v-else-if="art.tracked" class="ql-badge track">📌 追蹤</span>
                            <span v-else-if="knownCodePhraseOf(art, activeIssue)" class="ql-badge code">🗝️ 暗號</span>
                          </div>
                          <div class="ql-item-title">{{ headlineOf(art) }}</div>
                        </button>
                      </div>
                    </div>
                  </div>
                </Transition>

                <button
                  type="button"
                  class="quick-list-fab"
                  :class="{ open: quickListOpen }"
                  @click="quickListOpen = !quickListOpen"
                >
                  📋 本期實事清單
                  <span class="fab-count">{{ activeIssue.articles.length }}</span>
                </button>
              </div>

              <!-- 右側滑出「復古剪報精讀與行動卡」（絕不遮擋主體 3D 報紙） -->
              <Transition name="reader-slide">
                <aside
                  v-if="selectedArticle"
                  class="reader-drawer"
                  aria-label="報導精讀與行動卡"
                >
                  <div class="reader-frame">
                    <div class="reader-parchment">
                      <!-- 頂部版次、標籤與關閉 -->
                      <div class="rd-head">
                        <div class="rd-chips">
                          <span class="rd-page">第 {{ selectedArticle.page }} 版</span>
                          <span class="rd-tag">【{{ selectedArticle.tag }}】</span>
                          <span v-if="resolveLocationName(selectedArticle)" class="rd-loc">
                            📍 {{ resolveLocationName(selectedArticle) }}
                          </span>
                        </div>
                        <button
                          type="button"
                          class="rd-close"
                          title="收起精讀卡"
                          @click="selectedArticleId = null"
                        >
                          ✕
                        </button>
                      </div>

                      <!-- 標題與副標 -->
                      <div class="rd-title-block">
                        <h2 class="rd-headline">{{ headlineOf(selectedArticle) }}</h2>
                        <p v-if="selectedArticle.subhead" class="rd-subhead">{{ selectedArticle.subhead }}</p>
                        <div v-if="selectedArticle.aiHeadline || selectedArticle.aiBody" class="rd-ai-mark">
                          ✦ 報社編輯部特稿精修版
                        </div>
                      </div>

                      <!-- 世態影響速覽條 -->
                      <div v-if="selectedArticle.modifierBadges?.length" class="rd-modifiers">
                        <div class="rd-mod-kicker">⚖️ 世態影響速覽</div>
                        <div class="rd-mod-list">
                          <span
                            v-for="(badge, bi) in selectedArticle.modifierBadges"
                            :key="bi"
                            class="rd-mod-pill"
                          >
                            {{ badge }}
                          </span>
                        </div>
                      </div>

                      <!-- 實景新聞狀態印戳條 -->
                      <div v-if="statusMetaOf(selectedArticle)" class="rd-status-strip" :class="statusMetaOf(selectedArticle)!.tone">
                        <span class="rd-stamp-pill" :class="statusMetaOf(selectedArticle)!.tone">
                          {{ statusMetaOf(selectedArticle)!.label }}
                        </span>
                        <span v-if="selectedArticle.statusNote" class="rd-status-note">
                          {{ selectedArticle.statusNote }}
                        </span>
                      </div>

                      <!-- 實景綁定速覽細節（公會賞金 / 隱語暗號 / 商情倍率 / 秘境線索） -->
                      <div v-if="selectedArticle.binding" class="rd-binding-box">
                        <template v-if="selectedArticle.binding.kind === 'guild_quest'">
                          <div class="rd-bind-row">
                            <span>⚔️ <b>{{ selectedArticle.binding.rank }}</b> 級公會紅榜</span>
                            <span>賞金 <b>{{ formatMoney(selectedArticle.binding.rewardCc) }}</b></span>
                          </div>
                          <div class="rd-bind-sub">
                            掛榜至第 {{ selectedArticle.binding.pinnedUntilDay }} 天・前往當地冒險者公會即可承接
                          </div>
                        </template>

                        <template v-else-if="selectedArticle.binding.kind === 'npc_commission'">
                          <div class="rd-bind-row">
                            <span>✉️ 事主：<b>{{ selectedArticle.binding.giverName }}</b></span>
                            <span>期限：第 {{ selectedArticle.binding.pinnedUntilDay }} 天</span>
                          </div>
                          <div v-if="knownCodePhraseOf(selectedArticle, activeIssue)" class="code-phrase-box">
                            <div class="cp-title">
                              🗝️ 暗號：「{{ knownCodePhraseOf(selectedArticle, activeIssue) }}」
                            </div>
                            <div class="cp-hint">
                              已透過讀報牢記此隱語，尋訪事主交談時報出可顯著降低探問檢定 DC！
                            </div>
                          </div>
                        </template>

                        <template v-else-if="selectedArticle.binding.kind === 'market_opportunity'">
                          <div class="rd-bind-row">
                            <span>📈 特約高價收購：<b>+{{ Math.round((selectedArticle.binding.mult - 1) * 100) }}%</b></span>
                            <span>至第 {{ selectedArticle.binding.endDay }} 天</span>
                          </div>
                          <div v-if="selectedArticle.binding.itemName" class="rd-bind-sub">
                            指定貨品：<b>{{ selectedArticle.binding.itemName }}</b>
                          </div>
                        </template>

                        <template v-else-if="selectedArticle.binding.kind === 'intel_lead'">
                          <div class="rd-bind-row">
                            <span>🧭 秘境傳聞線索</span>
                            <span v-if="resolveLocationName(selectedArticle)">鄰近 {{ resolveLocationName(selectedArticle) }}</span>
                          </div>
                          <div class="rd-bind-sub">
                            點擊下方「📌 追蹤此線索」即可寫入冒險筆記並於大地圖點亮事件座標。
                          </div>
                        </template>

                        <template v-else-if="selectedArticle.binding.kind === 'major_event'">
                          <div class="rd-bind-row">
                            <span>🌍 大陸月度大事件核心焦點</span>
                            <span v-if="resolveLocationName(selectedArticle)">核心地：{{ resolveLocationName(selectedArticle) }}</span>
                          </div>
                        </template>
                      </div>

                      <!-- 正文精讀區（復古活字首字下沉） -->
                      <div class="rd-body-scroll">
                        <p
                          v-for="(para, pIdx) in bodyParagraphs(bodyOf(selectedArticle))"
                          :key="pIdx"
                          class="rd-para"
                        >
                          <template v-if="pIdx === 0 && para.length > 1">
                            <span class="drop-cap">{{ splitDropCap(para).first }}</span>{{ splitDropCap(para).rest }}
                          </template>
                          <template v-else>{{ para }}</template>
                        </p>
                      </div>

                      <!-- 底部互動按鈕組 -->
                      <div class="rd-actions">
                        <button
                          v-if="selectedArticle.binding"
                          type="button"
                          class="act-btn primary"
                          :class="{ tracked: selectedArticle.tracked }"
                          :disabled="!canTrackArticle(selectedArticle)"
                          @click="onTrackArticle(activeIssue.id, selectedArticle)"
                        >
                          <template v-if="selectedArticle.tracked">✓ 追蹤中</template>
                          <template v-else>📌 追蹤此線索</template>
                        </button>

                        <button
                          v-if="resolveLocationId(selectedArticle)"
                          type="button"
                          class="act-btn map"
                          @click="onFlyToLocation(selectedArticle)"
                        >
                          🗺️ 地圖定位
                        </button>

                        <button
                          type="button"
                          class="act-btn clip"
                          :class="{ saved: isClipped(activeIssue.id, selectedArticle.id) }"
                          @click="onToggleClipping(activeIssue.id, selectedArticle.id)"
                        >
                          <template v-if="isClipped(activeIssue.id, selectedArticle.id)">✓ 已收進剪報簿</template>
                          <template v-else>✂️ 剪報收藏</template>
                        </button>
                      </div>
                    </div>
                  </div>
                </aside>
              </Transition>
            </section>

            <!-- ══ 模式 2：📄 精排全覽（復古多欄活字印刷高清 HTML 版面） ══ -->
            <section v-else-if="viewMode === 'print' && activeIssue" class="print-scroll-wrap">
              <!-- 版面頁籤條（支援全四版雙欄對開或單版專讀，行動端流暢單欄） -->
              <div class="print-page-tabs" role="tablist" aria-label="報紙版次選擇">
                <button
                  type="button"
                  class="ptab"
                  :class="{ active: printPageFilter === 'all' }"
                  @click="printPageFilter = 'all'"
                >
                  全四版總覽
                </button>
                <button
                  v-for="pg in ([1, 2, 3, 4] as const)"
                  :key="pg"
                  type="button"
                  class="ptab"
                  :class="{ active: printPageFilter === pg }"
                  @click="printPageFilter = pg"
                >
                  第 {{ pg }} 版
                </button>
              </div>

              <!-- 泛黃新聞紙主頁張 -->
              <article
                class="broadsheet"
                :style="{ backgroundImage: `linear-gradient(rgba(239, 229, 204, 0.84), rgba(228, 212, 177, 0.88)), url('${NEWSPRINT_ALBEDO_URL}')` }"
              >
                <!-- 復古雙細黑線報頭 ＋ 左右耳框 ＋ 正片疊底白鸛木刻徽章 -->
                <header class="masthead">
                  <div class="masthead-rule double-top" />
                  <div class="masthead-grid">
                    <div class="ear-box left">
                      <div class="ear-kicker">世態風向</div>
                      <div class="ear-val">{{ activeIssue.moodTag }}</div>
                      <div class="ear-meta">總第 {{ activeIssue.issueNo }} 期</div>
                    </div>

                    <div class="masthead-center">
                      <img
                        :src="STORK_WOODCUT_URL"
                        alt="白鸛報社木刻紋章"
                        class="masthead-woodcut"
                      />
                      <h1 class="masthead-title">白 鸛 月 報</h1>
                      <div class="masthead-sub">THE STORK GAZETTE · 埃隆迪亞大陸權威時報</div>
                    </div>

                    <div class="ear-box right">
                      <div class="ear-kicker">曆法天時</div>
                      <div class="ear-val">{{ activeIssue.dateLabel }}</div>
                      <div class="ear-meta">{{ activeIssue.weatherNote }}</div>
                    </div>
                  </div>
                  <div class="masthead-rule double-bottom" />
                </header>

                <!-- 各版內容區 -->
                <div class="broadsheet-pages" :class="{ 'multi-spread': printPageFilter === 'all' }">
                  <section
                    v-for="pg in visiblePrintPages"
                    :key="pg"
                    class="sheet-page"
                    :class="`page-${pg}`"
                  >
                    <div class="sheet-page-head">
                      <span class="sp-title">{{ PAGE_TITLES[pg].title }}</span>
                      <span class="sp-en">{{ PAGE_TITLES[pg].subtitle }}</span>
                    </div>

                    <div
                      class="sheet-columns"
                      :class="{
                        'cols-front': pg === 1,
                        'cols-classified': pg === 2,
                        'cols-mixed': pg === 3 || pg === 4,
                      }"
                    >
                      <article
                        v-for="(art, aIdx) in articlesByPage(activeIssue, pg)"
                        :key="art.id"
                        class="print-article"
                        :class="{
                          'is-lead': art.section === 'front_headline' || (pg === 1 && aIdx === 0),
                          'is-classified': art.section === 'bounty_board' || art.binding?.kind === 'npc_commission',
                          'is-spotlight': art.section === 'player_spotlight',
                          'is-done': art.status === 'done',
                          'is-expired': art.status === 'expired' || art.status === 'invalidated',
                        }"
                      >
                        <!-- 傾斜朱紅／灰墨木刻印戳 -->
                        <div
                          v-if="art.status === 'done' || art.status === 'expired' || art.status === 'invalidated'"
                          class="print-seal-stamp"
                          :class="art.status"
                        >
                          <template v-if="art.status === 'done'">✓ 已辦妥</template>
                          <template v-else-if="art.status === 'invalidated'">事主失聯</template>
                          <template v-else>已過期</template>
                        </div>

                        <div class="pa-meta-row">
                          <span class="pa-tag">{{ art.tag }}</span>
                          <span v-if="resolveLocationName(art)" class="pa-loc">📍 {{ resolveLocationName(art) }}</span>
                          <span v-if="art.status === 'active'" class="pa-active-dot">● 進行中</span>
                        </div>

                        <h3 class="pa-headline">{{ headlineOf(art) }}</h3>
                        <p v-if="art.subhead" class="pa-subhead">{{ art.subhead }}</p>

                        <!-- 世態影響標籤 -->
                        <div v-if="art.modifierBadges?.length" class="pa-mod-row">
                          <span v-for="(mb, mi) in art.modifierBadges" :key="mi" class="pa-mod-chip">
                            ⚖️ {{ mb }}
                          </span>
                        </div>

                        <!-- 隱語暗號醒目展示 -->
                        <div v-if="knownCodePhraseOf(art, activeIssue)" class="pa-code-strip">
                          🗝️ 暗號：「{{ knownCodePhraseOf(art, activeIssue) }}」
                        </div>

                        <!-- 正文（頭條與首篇帶首字下沉） -->
                        <div class="pa-body">
                          <p v-for="(para, pIdx) in bodyParagraphs(bodyOf(art))" :key="pIdx">
                            <template v-if="pIdx === 0 && (art.section === 'front_headline' || aIdx === 0) && para.length > 1">
                              <span class="print-drop-cap">{{ splitDropCap(para).first }}</span>{{ splitDropCap(para).rest }}
                            </template>
                            <template v-else>{{ para }}</template>
                          </p>
                        </div>

                        <!-- 狀態註記 -->
                        <div v-if="art.statusNote" class="pa-status-note">
                          {{ art.statusNote }}
                        </div>

                        <!-- 內嵌復古行動按鈕 -->
                        <div class="pa-actions">
                          <button
                            v-if="art.binding"
                            type="button"
                            class="pa-btn track"
                            :class="{ on: art.tracked }"
                            :disabled="!canTrackArticle(art)"
                            @click="onTrackArticle(activeIssue.id, art)"
                          >
                            {{ art.tracked ? '✓ 追蹤中' : '📌 追蹤' }}
                          </button>

                          <button
                            v-if="resolveLocationId(art)"
                            type="button"
                            class="pa-btn loc"
                            @click="onFlyToLocation(art)"
                          >
                            🗺️ 定位
                          </button>

                          <button
                            type="button"
                            class="pa-btn clip"
                            :class="{ on: isClipped(activeIssue.id, art.id) }"
                            @click="onToggleClipping(activeIssue.id, art.id)"
                          >
                            {{ isClipped(activeIssue.id, art.id) ? '✓ 已剪報' : '✂️ 剪報' }}
                          </button>
                        </div>
                      </article>
                    </div>
                  </section>
                </div>
              </article>
            </section>

            <!-- ══ 模式 3：📚 往期合訂本（書架網格展示全部歷史期數） ══ -->
            <section v-else-if="viewMode === 'archive'" class="archive-wrap">
              <div class="shelf-header">
                <div>
                  <h2>📚 《白鸛月報》往期合訂本</h2>
                  <p>已收錄 {{ issuesDesc.length }} 期歷史月報・點擊任一期封面即可攤開展讀</p>
                </div>
              </div>

              <div class="archive-grid">
                <button
                  v-for="iss in issuesDesc"
                  :key="iss.id"
                  type="button"
                  class="issue-cover-card"
                  :class="{
                    current: activeIssue?.id === iss.id,
                    unread: !iss.read,
                    spotlight: hasPlayerSpotlight(iss),
                  }"
                  @click="selectIssue(iss.id, true)"
                >
                  <div class="ic-top">
                    <span class="ic-no">第 {{ iss.issueNo }} 期</span>
                    <span class="ic-date">{{ iss.dateLabel }}</span>
                    <span v-if="!iss.read" class="ic-badge unread">● 未讀</span>
                    <span v-else-if="activeIssue?.id === iss.id" class="ic-badge cur">閱覽中</span>
                    <span v-else class="ic-badge read">已閱</span>
                  </div>

                  <div class="ic-masthead-mini">白 鸛 月 報</div>
                  <h3 class="ic-headline">{{ frontHeadlineOf(iss) }}</h3>

                  <div class="ic-tags">
                    <span class="ic-mood">{{ iss.moodTag }}</span>
                    <span v-if="hasPlayerSpotlight(iss)" class="ic-gossip">🍉 含主角吃瓜特報</span>
                  </div>

                  <div class="ic-foot">
                    <span>共 {{ iss.articles.length }} 篇報導</span>
                    <span v-if="countIssuePlayable(iss) > 0">
                      實景線索 {{ countIssueDone(iss) }}/{{ countIssuePlayable(iss) }} 辦妥
                    </span>
                  </div>
                </button>
              </div>
            </section>

            <!-- ══ 模式 4：✂️ 我的剪報簿（復古撕紙鋸齒邊緣＋永久珍藏） ══ -->
            <section v-else-if="viewMode === 'clippings'" class="clippings-wrap">
              <div class="shelf-header">
                <div>
                  <h2>✂️ 我的私房剪報簿</h2>
                  <p>
                    永久收藏的頭條、吃瓜名場面與奇聞軼事（共 {{ clippings.length }} 條・不隨往期合訂本上限流失）
                  </p>
                </div>
              </div>

              <div v-if="clippings.length" class="clippings-masonry">
                <article
                  v-for="(clip, idx) in clippings"
                  :key="clip.id"
                  class="torn-clipping"
                  :class="idx % 2 === 0 ? 'tilt-l' : 'tilt-r'"
                >
                  <div class="clip-tape" aria-hidden="true" />
                  <div class="clip-source">
                    <span>《白鸛月報》第 {{ clip.issueNo }} 期 · {{ clip.dateLabel }}</span>
                    <span class="clip-saved-day">第 {{ clip.savedDay }} 天剪藏</span>
                  </div>

                  <div class="clip-tag-row">
                    <span class="clip-tag">【{{ clip.tag }}】</span>
                  </div>

                  <h3 class="clip-headline">{{ clip.headline }}</h3>
                  <div class="clip-body">
                    <p v-for="(p, pi) in bodyParagraphs(clip.body)" :key="pi">{{ p }}</p>
                  </div>

                  <div class="clip-foot">
                    <button
                      v-if="issueExistsInArchive(clip.issueId)"
                      type="button"
                      class="clip-btn jump"
                      @click="jumpFromClipping(clip)"
                    >
                      📰 翻回原期
                    </button>
                    <button
                      type="button"
                      class="clip-btn remove"
                      @click="onToggleClipping(clip.issueId, clip.articleId)"
                    >
                      🗑️ 移除剪報
                    </button>
                  </div>
                </article>
              </div>

              <div v-else class="empty-press clippings-empty">
                <div class="empty-emblem">✂️</div>
                <h3>剪報簿還是空白的</h3>
                <p>
                  在讀報時點擊任一報導的「✂️ 剪報收藏」，就能將主角吃瓜特報、歷史大事件或沙雕奇聞永久剪貼收藏在這裡！
                </p>
              </div>
            </section>
          </main>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ═══ 懸浮讀報層：透出底層遊戲實景 ＋ 自右向左翻出轉場 ═══ */
.stork-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: radial-gradient(ellipse at 50% 48%, rgba(12, 8, 5, 0.28), rgba(6, 4, 2, 0.56));
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  perspective: 1600px;
  font-family: var(--font-body, 'Noto Serif TC', 'Noto Serif SC', Georgia, serif);
}
.stork-backdrop.is-floating-3d {
  background: radial-gradient(ellipse at 50% 50%, rgba(12, 8, 5, 0.14), rgba(6, 4, 2, 0.36));
  backdrop-filter: blur(1px);
  padding: 10px 14px;
}

.stork-shell {
  position: relative;
  width: min(1320px, 100%);
  height: min(92vh, 940px);
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  overflow: hidden;
  background: rgba(20, 13, 8, 0.92);
  border: 1.5px solid rgba(214, 173, 94, 0.52);
  box-shadow:
    0 24px 72px rgba(0, 0, 0, 0.68),
    inset 0 0 0 1px rgba(255, 224, 152, 0.14);
  transform-origin: right center;
}
.stork-shell.is-floating-3d {
  width: 100%;
  height: 100%;
  background: transparent;
  border: none;
  box-shadow: none;
  border-radius: 0;
  overflow: visible;
}

.stork-modal-enter-active {
  transition: opacity 0.32s ease;
}
.stork-modal-leave-active {
  transition: opacity 0.24s ease;
}
.stork-modal-enter-active .stork-shell {
  transition: transform 0.52s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.32s ease;
}
.stork-modal-leave-active .stork-shell {
  transition: transform 0.28s cubic-bezier(0.4, 0, 0.85, 0.4), opacity 0.24s ease;
}
.stork-modal-enter-from,
.stork-modal-leave-to {
  opacity: 0;
}
.stork-modal-enter-from .stork-shell {
  opacity: 0;
  transform: translateX(30vw) rotateY(-18deg) scale(0.92);
}
.stork-modal-leave-to .stork-shell {
  opacity: 0;
  transform: translateX(22vw) rotateY(-12deg) scale(0.95);
}

/* ═══ 頂部輕量懸浮鎏金報館控制膠囊 ═══ */
.gazette-bar {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 7px 14px;
  background: linear-gradient(180deg, rgba(43, 27, 17, 0.92) 0%, rgba(25, 16, 10, 0.94) 100%);
  border-bottom: 1.5px solid rgba(214, 173, 94, 0.42);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.48);
  z-index: 20;
  font-family: var(--font-ui, 'Microsoft JhengHei', sans-serif);
}
.stork-shell.is-floating-3d .gazette-bar {
  margin: 0 auto;
  max-width: min(1320px, calc(100vw - 28px));
  border-radius: 999px;
  border: 1.5px solid rgba(226, 182, 98, 0.52);
  padding: 6px 16px;
  backdrop-filter: blur(10px);
}

.bar-left,
.bar-modes,
.bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.brand-seal {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-right: 4px;
}
.brand-icon {
  font-size: 18px;
  filter: drop-shadow(0 1px 4px rgba(245, 200, 100, 0.35));
}
.brand-name {
  font-family: var(--font-body, 'Noto Serif TC', serif);
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.08em;
  color: #f4d690;
  text-shadow: 0 1px 8px rgba(240, 184, 76, 0.25);
  white-space: nowrap;
}

.issue-nav {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.issue-select-wrap {
  display: inline-flex;
}
.issue-select {
  appearance: none;
  background: linear-gradient(180deg, #1b110a, #120b06);
  color: #f3e2be;
  border: 1px solid rgba(214, 173, 94, 0.45);
  border-radius: 5px;
  padding: 4px 24px 4px 9px;
  font-size: 12px;
  font-family: var(--font-ui, sans-serif);
  cursor: pointer;
  max-width: 235px;
  background-image: linear-gradient(45deg, transparent 50%, #d9b266 50%),
    linear-gradient(135deg, #d9b266 50%, transparent 50%);
  background-position: calc(100% - 12px) 50%, calc(100% - 7px) 50%;
  background-size: 5px 5px, 5px 5px;
  background-repeat: no-repeat;
}
.issue-select:focus {
  outline: none;
  border-color: #f0d083;
}
.issue-select option {
  background: #1f140d;
  color: #f3e2be;
}

.polish-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  letter-spacing: 0.04em;
  color: #f5d892;
  background: rgba(218, 172, 72, 0.14);
  border: 1px solid rgba(235, 192, 98, 0.4);
  animation: polish-glow 2.4s ease-in-out infinite;
  white-space: nowrap;
}
@keyframes polish-glow {
  0%, 100% {
    opacity: 0.72;
    box-shadow: 0 0 6px rgba(242, 198, 100, 0.15);
  }
  50% {
    opacity: 1;
    box-shadow: 0 0 12px rgba(242, 198, 100, 0.36);
  }
}

.polish-retry-btn {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  color: #e2c088;
  background: rgba(154, 106, 46, 0.18);
  border: 1px solid rgba(214, 168, 86, 0.38);
  cursor: pointer;
}
.polish-retry-btn:hover:not(:disabled) {
  border-color: #f0d083;
  color: #fff0c8;
}

.walnut-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 5px;
  border: 1px solid rgba(202, 158, 82, 0.38);
  background: linear-gradient(180deg, #3a2617, #26180e);
  color: #efe0bf;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.16s, background 0.16s, color 0.16s;
  white-space: nowrap;
}
.walnut-btn:hover:not(:disabled) {
  border-color: #f0d083;
  color: #fff6dc;
  background: linear-gradient(180deg, #4a311e, #312013);
}
.walnut-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.walnut-btn.active {
  background: linear-gradient(180deg, #c99234, #946319);
  border-color: #f7da92;
  color: #1f1308;
  font-weight: 700;
}

.bar-modes {
  background: rgba(12, 7, 4, 0.55);
  padding: 3px;
  border-radius: 7px;
  border: 1px solid rgba(196, 154, 80, 0.28);
  gap: 3px;
}

.mode-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: #cbb690;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s ease;
  white-space: nowrap;
}
.mode-tab:hover {
  color: #f7e4bc;
  background: rgba(214, 173, 94, 0.1);
}
.mode-tab.active {
  background: linear-gradient(180deg, #4b321d, #311f11);
  color: #ffe39e;
  border-color: rgba(232, 190, 102, 0.6);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
}
.mode-tab.muted {
  opacity: 0.55;
}
.tab-count {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(255, 238, 196, 0.14);
  color: #e9d2a2;
}
.tab-count.gold {
  background: rgba(226, 174, 62, 0.24);
  color: #ffd97d;
}

.sub-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid rgba(228, 184, 92, 0.55);
  background: linear-gradient(180deg, #493118, #2f1e0e);
  color: #f9df9d;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.16s ease;
  white-space: nowrap;
}
.sub-btn:hover {
  border-color: #ffe49c;
  box-shadow: 0 0 12px rgba(235, 188, 88, 0.25);
}
.sub-btn.subscribed {
  background: linear-gradient(180deg, #1d3c2b, #14291d);
  border-color: rgba(126, 206, 152, 0.55);
  color: #baf0c8;
}

.stage-quick-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.spread-switch,
.zoom-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.walnut-btn.mini {
  padding: 4px 8px;
  font-size: 11.5px;
}
.spread-sub {
  opacity: 0.82;
}
.zoom-btn {
  width: 26px;
  padding: 4px 0;
  font-weight: 800;
}
.zoom-val {
  min-width: 46px;
  padding: 4px 6px;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.close-btn {
  width: 30px;
  height: 30px;
  border-radius: 6px;
  border: 1px solid rgba(206, 162, 86, 0.4);
  background: rgba(56, 30, 18, 0.85);
  color: #f3ddb0;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  display: grid;
  place-items: center;
  transition: all 0.16s ease;
}
.close-btn:hover {
  background: #8b2a1e;
  border-color: #f3a683;
  color: #fff5e6;
}

/* 浮動回饋條 */
.modal-notice {
  position: absolute;
  top: 62px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 45;
  padding: 7px 16px;
  border-radius: 999px;
  font-family: var(--font-ui, sans-serif);
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
  pointer-events: none;
  border: 1px solid rgba(235, 195, 106, 0.55);
  background: rgba(32, 20, 12, 0.94);
  color: #fae3af;
}
.modal-notice.good {
  border-color: rgba(126, 206, 146, 0.65);
  background: rgba(20, 38, 26, 0.95);
  color: #ccf6d6;
}
.modal-notice.warn {
  border-color: rgba(232, 120, 96, 0.7);
  background: rgba(54, 20, 16, 0.95);
  color: #ffd2c8;
}
.notice-fade-enter-active,
.notice-fade-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.notice-fade-enter-from,
.notice-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}

/* ═══ 主視口容器 ═══ */
.stork-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* ═══ 1. 3D 物理懸浮讀報舞台（全透明底，真實透出遊戲世界畫面） ═══ */
.stage-3d-wrap {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: visible;
  background: transparent;
}

.stage-canvas {
  display: block;
  width: 100%;
  height: 100%;
  background: transparent;
}

.stage-vignette {
  display: none;
}

/* 底部懸停膠囊與操作輕提示 */
.stage-bottom-bar {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  z-index: 15;
  pointer-events: none;
  max-width: min(92vw, 720px);
}

.hint-capsule,
.hover-capsule {
  padding: 7px 16px;
  border-radius: 999px;
  font-family: var(--font-ui, sans-serif);
  font-size: 12.5px;
  backdrop-filter: blur(8px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hint-capsule {
  background: rgba(20, 12, 7, 0.72);
  border: 1px solid rgba(204, 164, 92, 0.3);
  color: #d7c39c;
  letter-spacing: 0.03em;
}

.hover-capsule {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: rgba(34, 21, 12, 0.92);
  border: 1.5px solid rgba(235, 190, 98, 0.68);
  color: #f9e8c3;
}
.hc-verb {
  color: #d6b67c;
  font-size: 12px;
}
.hc-tag {
  color: #f7c768;
  font-weight: 700;
}
.hc-title {
  color: #fff6e0;
  max-width: 340px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hc-loc {
  font-size: 11.5px;
  color: #c8d6b8;
  margin-left: 4px;
}
.hc-stamp {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  margin-left: 4px;
}
.hc-stamp.done {
  background: rgba(182, 38, 28, 0.3);
  border: 1px solid rgba(226, 98, 82, 0.6);
  color: #ffb8ac;
}
.hc-stamp.track {
  background: rgba(54, 132, 78, 0.3);
  border: 1px solid rgba(118, 206, 142, 0.6);
  color: #c6f7d2;
}

.capsule-fade-enter-active,
.capsule-fade-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.capsule-fade-enter-from,
.capsule-fade-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

/* 右下角浮動「📋 本期實事清單」 */
.quick-list-anchor {
  position: absolute;
  right: 18px;
  bottom: 16px;
  z-index: 22;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  transition: right 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
.quick-list-anchor.shifted {
  right: 404px;
}

.quick-list-fab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1.5px solid rgba(222, 178, 94, 0.58);
  background: linear-gradient(180deg, rgba(46, 30, 18, 0.94), rgba(26, 16, 10, 0.96));
  color: #f6e0ae;
  font-family: var(--font-ui, sans-serif);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
  transition: all 0.18s ease;
}
.quick-list-fab:hover,
.quick-list-fab.open {
  border-color: #ffe298;
  color: #fff6dc;
  transform: translateY(-1px);
}
.fab-count {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  background: rgba(235, 188, 86, 0.22);
  color: #ffde8c;
}

.quick-list-popover {
  width: 315px;
  max-height: min(62vh, 460px);
  display: flex;
  flex-direction: column;
  border-radius: 9px;
  overflow: hidden;
  background: linear-gradient(180deg, #271a11 0%, #1a110b 100%);
  border: 1.5px solid rgba(218, 174, 92, 0.55);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.72);
  font-family: var(--font-ui, sans-serif);
}
.ql-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border-bottom: 1px solid rgba(218, 174, 92, 0.25);
  color: #f5d896;
  font-size: 12.5px;
}
.ql-close {
  background: transparent;
  border: none;
  color: #c8b28c;
  cursor: pointer;
  font-size: 14px;
}
.ql-close:hover {
  color: #fff2cf;
}
.ql-scroll {
  overflow-y: auto;
  padding: 8px;
  display: grid;
  gap: 10px;
}
.ql-group {
  display: grid;
  gap: 5px;
}
.ql-group-title {
  font-size: 11px;
  font-weight: 700;
  color: #b79b6c;
  padding: 0 4px;
  letter-spacing: 0.04em;
}
.ql-item {
  text-align: left;
  padding: 7px 9px;
  border-radius: 6px;
  border: 1px solid rgba(202, 160, 86, 0.2);
  background: rgba(255, 244, 214, 0.04);
  color: #efe0c0;
  cursor: pointer;
  display: grid;
  gap: 3px;
  transition: all 0.14s ease;
}
.ql-item:hover {
  background: rgba(226, 182, 92, 0.12);
  border-color: rgba(235, 190, 96, 0.52);
}
.ql-item.selected {
  background: rgba(226, 182, 92, 0.2);
  border-color: #f3ce78;
}
.ql-item.done {
  opacity: 0.76;
}
.ql-item-top {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 11px;
}
.ql-tag {
  color: #f6c96c;
  font-weight: 700;
}
.ql-loc {
  color: #b8c6a6;
}
.ql-badge {
  margin-left: auto;
  font-size: 10.5px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 4px;
}
.ql-badge.done {
  color: #ffada0;
  background: rgba(176, 36, 26, 0.28);
}
.ql-badge.track {
  color: #a9f0bc;
  background: rgba(34, 128, 66, 0.28);
}
.ql-badge.code {
  color: #ffe294;
  background: rgba(188, 134, 28, 0.28);
}
.ql-item-title {
  font-family: var(--font-body, serif);
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.35;
}

.pop-up-enter-active,
.pop-up-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.pop-up-enter-from,
.pop-up-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.97);
}

/* ═══ 右側滑出「復古剪報精讀與行動卡」 ═══ */
.reader-drawer {
  position: absolute;
  top: 14px;
  right: 14px;
  bottom: 14px;
  width: min(380px, calc(100% - 28px));
  z-index: 30;
  display: flex;
}

.reader-frame {
  flex: 1 1 auto;
  display: flex;
  padding: 6px;
  border-radius: 10px;
  background: linear-gradient(155deg, rgba(58, 37, 22, 0.94), rgba(29, 18, 11, 0.96));
  border: 1.5px solid rgba(226, 184, 98, 0.65);
  box-shadow:
    -12px 10px 40px rgba(0, 0, 0, 0.68),
    inset 0 0 0 1px rgba(255, 224, 150, 0.18);
  backdrop-filter: blur(8px);
}

.reader-parchment {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-radius: 6px;
  padding: 14px 15px;
  background:
    radial-gradient(ellipse at top right, rgba(255, 248, 224, 0.65), transparent 55%),
    linear-gradient(180deg, #f7ecd2 0%, #ead8b2 100%);
  border: 1px solid rgba(132, 92, 42, 0.45);
  color: #2d1e12;
  gap: 10px;
}

.rd-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1.5px double rgba(68, 44, 22, 0.36);
}
.rd-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-family: var(--font-ui, sans-serif);
  font-size: 11.5px;
}
.rd-page {
  padding: 1px 6px;
  border-radius: 3px;
  background: #312013;
  color: #f4d898;
  font-weight: 700;
}
.rd-tag {
  font-weight: 800;
  color: #8b2419;
}
.rd-loc {
  color: #4b5d3a;
  font-weight: 700;
}
.rd-close {
  width: 24px;
  height: 24px;
  border-radius: 5px;
  border: 1px solid rgba(112, 76, 38, 0.35);
  background: rgba(112, 76, 38, 0.1);
  color: #4f341b;
  cursor: pointer;
  flex-shrink: 0;
  display: grid;
  place-items: center;
}
.rd-close:hover {
  background: #8b2419;
  color: #fff6e6;
}

.rd-title-block {
  display: grid;
  gap: 4px;
}
.rd-headline {
  margin: 0;
  font-size: 19px;
  line-height: 1.32;
  font-weight: 900;
  color: #22140a;
}
.rd-subhead {
  margin: 0;
  font-size: 12.5px;
  color: #62462b;
  font-style: italic;
}
.rd-ai-mark {
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
  color: #8a5b18;
  font-weight: 700;
}

.rd-modifiers {
  padding: 7px 9px;
  border-radius: 5px;
  background: rgba(146, 98, 34, 0.1);
  border: 1px solid rgba(146, 98, 34, 0.32);
  display: grid;
  gap: 5px;
}
.rd-mod-kicker {
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
  font-weight: 800;
  color: #6b4314;
}
.rd-mod-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.rd-mod-pill {
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(45, 28, 14, 0.88);
  color: #f6dc9b;
}

.rd-status-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 9px;
  border-radius: 5px;
  font-family: var(--font-ui, sans-serif);
  font-size: 12px;
  background: rgba(88, 60, 28, 0.08);
  border: 1px solid rgba(120, 82, 38, 0.25);
}
.rd-stamp-pill {
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11.5px;
  border: 1.5px solid currentColor;
}
.rd-stamp-pill.done {
  color: #a61e16;
  background: rgba(166, 30, 22, 0.1);
  transform: rotate(-3deg);
}
.rd-stamp-pill.active {
  color: #166534;
  background: rgba(22, 101, 52, 0.1);
}
.rd-stamp-pill.open {
  color: #8a5310;
  background: rgba(186, 126, 26, 0.12);
}
.rd-stamp-pill.expired {
  color: #645546;
  background: rgba(100, 85, 70, 0.12);
}
.rd-stamp-pill.invalidated {
  color: #7c2d12;
  background: rgba(124, 45, 18, 0.12);
  text-decoration: line-through;
}
.rd-status-note {
  color: #543b22;
  font-size: 11.5px;
  font-weight: 600;
}

.rd-binding-box {
  padding: 8px 10px;
  border-radius: 5px;
  background: rgba(255, 250, 236, 0.65);
  border: 1px dashed rgba(112, 74, 34, 0.45);
  font-family: var(--font-ui, sans-serif);
  font-size: 12px;
  display: grid;
  gap: 5px;
}
.rd-bind-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  color: #3a2412;
}
.rd-bind-sub {
  font-size: 11.5px;
  color: #66492d;
}

.code-phrase-box {
  margin-top: 2px;
  padding: 7px 9px;
  border-radius: 5px;
  background: linear-gradient(135deg, #2d1c10, #1f130a);
  border: 1px solid #d9a848;
  color: #ffe49c;
  display: grid;
  gap: 3px;
}
.cp-title {
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.03em;
}
.cp-hint {
  font-size: 11px;
  color: #d7c090;
  line-height: 1.4;
}

.rd-body-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
  border-top: 1px solid rgba(110, 76, 38, 0.22);
  border-bottom: 1px solid rgba(110, 76, 38, 0.22);
  padding-top: 10px;
  padding-bottom: 10px;
}
.rd-para {
  margin: 0 0 10px;
  font-size: 14px;
  line-height: 1.82;
  color: #2b1d12;
  text-align: justify;
}
.rd-para:last-child {
  margin-bottom: 0;
}
.drop-cap {
  float: left;
  font-size: 36px;
  line-height: 0.92;
  padding: 3px 6px 0 0;
  font-weight: 900;
  color: #7c1f16;
}

.rd-actions {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  font-family: var(--font-ui, sans-serif);
}
.act-btn {
  flex: 1 1 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 8px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.16s ease;
  white-space: nowrap;
}
.act-btn.primary {
  background: linear-gradient(180deg, #9d2b1f, #721c13);
  border: 1px solid #4d120c;
  color: #fff3d6;
  box-shadow: 0 3px 10px rgba(114, 28, 19, 0.28);
}
.act-btn.primary:hover:not(:disabled) {
  background: linear-gradient(180deg, #b53425, #842117);
}
.act-btn.primary.tracked {
  background: linear-gradient(180deg, #27683e, #1a4b2b);
  border-color: #133820;
}
.act-btn.primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.act-btn.map {
  background: linear-gradient(180deg, #3b5842, #263c2c);
  border: 1px solid #1d2f22;
  color: #edf9ee;
}
.act-btn.map:hover {
  background: linear-gradient(180deg, #486b51, #314b38);
}
.act-btn.clip {
  background: linear-gradient(180deg, #fdf3d8, #e6cf9b);
  border: 1px solid #9f793e;
  color: #3d2712;
}
.act-btn.clip:hover {
  background: linear-gradient(180deg, #fff8e6, #ebd6a4);
  border-color: #7c5822;
}
.act-btn.clip.saved {
  background: linear-gradient(180deg, #4b3118, #321f0e);
  border-color: #c8983d;
  color: #ffe39c;
}

.reader-slide-enter-active,
.reader-slide-leave-active {
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease;
}
.reader-slide-enter-from,
.reader-slide-leave-to {
  transform: translateX(36px);
  opacity: 0;
}

/* ═══ 2. 📄 精排全覽（復古多欄活字印刷版面） ═══ */
.print-scroll-wrap {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 16px 20px 32px;
  background:
    radial-gradient(ellipse at top, rgba(66, 40, 22, 0.38), transparent 65%),
    #18100a;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.print-page-tabs {
  position: sticky;
  top: 0;
  z-index: 12;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(24, 15, 9, 0.88);
  border: 1px solid rgba(214, 173, 94, 0.38);
  backdrop-filter: blur(8px);
  font-family: var(--font-ui, sans-serif);
}
.ptab {
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: #d6c198;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.ptab:hover {
  color: #fff2cf;
}
.ptab.active {
  background: #d8a748;
  color: #1f1208;
}

.broadsheet {
  width: min(1140px, 100%);
  padding: 26px 32px 34px;
  background-color: #ebe0c4;
  background-size: 480px 480px;
  color: #21160d;
  border-radius: 3px;
  border: 1px solid #967c52;
  box-shadow:
    0 18px 50px rgba(0, 0, 0, 0.65),
    inset 0 0 60px rgba(108, 78, 38, 0.24);
}

.masthead {
  margin-bottom: 20px;
}
.masthead-rule.double-top {
  border-top: 3px solid #22160c;
  border-bottom: 1px solid #22160c;
  height: 5px;
  margin-bottom: 12px;
}
.masthead-rule.double-bottom {
  border-top: 1px solid #22160c;
  border-bottom: 3px solid #22160c;
  height: 5px;
  margin-top: 12px;
}

.masthead-grid {
  display: grid;
  grid-template-columns: 1fr 2fr 1fr;
  align-items: center;
  gap: 16px;
}

.ear-box {
  padding: 8px 10px;
  border: 1.5px solid #2b1d11;
  outline: 1px solid rgba(43, 29, 17, 0.4);
  outline-offset: -4px;
  text-align: center;
  background: rgba(255, 249, 232, 0.28);
}
.ear-kicker {
  font-family: var(--font-ui, sans-serif);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: #6b4b2a;
}
.ear-val {
  font-size: 14px;
  font-weight: 900;
  color: #22150b;
  margin: 3px 0;
}
.ear-meta {
  font-size: 11.5px;
  color: #4f3924;
}

.masthead-center {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.masthead-woodcut {
  height: 68px;
  width: auto;
  object-fit: contain;
  mix-blend-mode: multiply;
  filter: contrast(1.12) sepia(0.25);
  opacity: 0.92;
}
.masthead-title {
  margin: 0;
  font-size: clamp(28px, 4vw, 44px);
  font-weight: 900;
  letter-spacing: 0.24em;
  text-indent: 0.24em;
  line-height: 1.1;
  color: #1c120a;
}
.masthead-sub {
  font-size: 11px;
  letter-spacing: 0.18em;
  color: #543d26;
  font-weight: 700;
}

.broadsheet-pages {
  display: grid;
  gap: 26px;
}
.broadsheet-pages.multi-spread {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 28px 30px;
}

.sheet-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sheet-page-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 5px;
  border-bottom: 2px solid #2a1d11;
}
.sp-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.06em;
}
.sp-en {
  font-size: 10px;
  letter-spacing: 0.12em;
  color: #6b5236;
  font-weight: 700;
}

.sheet-columns {
  display: grid;
  gap: 14px;
}
.sheet-columns.cols-front {
  grid-template-columns: 1fr;
}
.sheet-columns.cols-classified {
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}
.sheet-columns.cols-mixed {
  grid-template-columns: 1fr;
}

.print-article {
  position: relative;
  padding: 12px 14px;
  border-bottom: 1px solid rgba(46, 32, 18, 0.28);
  background: rgba(255, 249, 234, 0.26);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.print-article.is-lead {
  background: rgba(255, 249, 232, 0.42);
  border: 1.5px solid rgba(46, 32, 18, 0.45);
}
.print-article.is-classified {
  border: 1.5px dashed #4a3520;
  background: rgba(246, 235, 206, 0.45);
}
.print-article.is-spotlight {
  border: 1.5px solid #8c5a18;
  background: linear-gradient(180deg, rgba(255, 245, 210, 0.62), rgba(245, 229, 186, 0.42));
}
.print-article.is-done {
  background: rgba(244, 236, 216, 0.35);
}
.print-article.is-expired {
  opacity: 0.72;
}

/* 朱紅傾斜木刻印戳 */
.print-seal-stamp {
  position: absolute;
  top: 10px;
  right: 12px;
  padding: 3px 9px;
  border: 2.5px solid #a81e16;
  border-radius: 4px;
  color: #a81e16;
  font-family: var(--font-body, serif);
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.08em;
  transform: rotate(-12deg);
  background: rgba(245, 232, 206, 0.75);
  box-shadow: inset 0 0 0 1px rgba(168, 30, 22, 0.35);
  pointer-events: none;
  z-index: 2;
}
.print-seal-stamp.expired,
.print-seal-stamp.invalidated {
  border-color: #6b5a4a;
  color: #5f4f40;
}

.pa-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
}
.pa-tag {
  padding: 1px 6px;
  background: #2b1d11;
  color: #f4dfb2;
  font-weight: 700;
  letter-spacing: 0.05em;
}
.pa-loc {
  color: #4a5a36;
  font-weight: 700;
}
.pa-active-dot {
  color: #166534;
  font-weight: 700;
}

.pa-headline {
  margin: 0;
  font-size: 17px;
  line-height: 1.32;
  font-weight: 900;
  color: #1c120a;
  padding-right: 64px;
}
.print-article.is-lead .pa-headline {
  font-size: 22px;
}
.pa-subhead {
  margin: 0;
  font-size: 12.5px;
  color: #5a4128;
  font-style: italic;
}

.pa-mod-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.pa-mod-chip {
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 3px;
  background: rgba(46, 30, 16, 0.12);
  border: 1px solid rgba(64, 42, 20, 0.32);
  color: #3a2410;
}

.pa-code-strip {
  padding: 5px 9px;
  border-radius: 4px;
  background: #2a1a0e;
  color: #ffe294;
  font-family: var(--font-ui, sans-serif);
  font-size: 12px;
  font-weight: 800;
  border: 1px solid #b98932;
}

.pa-body p {
  margin: 0 0 8px;
  font-size: 13.5px;
  line-height: 1.75;
  color: #281b10;
  text-align: justify;
}
.pa-body p:last-child {
  margin-bottom: 0;
}
.print-drop-cap {
  float: left;
  font-size: 34px;
  line-height: 0.9;
  padding: 3px 6px 0 0;
  font-weight: 900;
  color: #7c1f16;
}

.pa-status-note {
  font-family: var(--font-ui, sans-serif);
  font-size: 11.5px;
  font-weight: 700;
  color: #704922;
}

.pa-actions {
  margin-top: auto;
  padding-top: 6px;
  border-top: 1px dotted rgba(62, 42, 20, 0.28);
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-family: var(--font-ui, sans-serif);
}
.pa-btn {
  padding: 4px 9px;
  border-radius: 4px;
  border: 1px solid rgba(72, 48, 24, 0.45);
  background: rgba(255, 249, 232, 0.7);
  color: #2f1e10;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.14s ease;
}
.pa-btn:hover:not(:disabled) {
  background: #2f1e10;
  color: #fae3af;
}
.pa-btn.track.on {
  background: #1f5c35;
  border-color: #144024;
  color: #e6fae9;
}
.pa-btn.clip.on {
  background: #6c4616;
  border-color: #4f310c;
  color: #ffebba;
}
.pa-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

/* ═══ 3. 📚 往期合訂本 ═══ */
.archive-wrap,
.clippings-wrap {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 20px 26px 36px;
  background:
    radial-gradient(ellipse at 50% 0%, rgba(78, 48, 24, 0.32), transparent 60%),
    #160f09;
  color: #f2e2be;
}

.shelf-header {
  max-width: 1120px;
  margin: 0 auto 18px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(214, 173, 94, 0.3);
}
.shelf-header h2 {
  margin: 0 0 4px;
  font-size: 20px;
  color: #f6d992;
  letter-spacing: 0.06em;
}
.shelf-header p {
  margin: 0;
  font-family: var(--font-ui, sans-serif);
  font-size: 12.5px;
  color: #bda884;
}

.archive-grid {
  max-width: 1120px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
  gap: 16px;
}

.issue-cover-card {
  text-align: left;
  padding: 15px 16px;
  border-radius: 7px;
  border: 1.5px solid rgba(196, 154, 82, 0.38);
  background: linear-gradient(165deg, #f3e5c3 0%, #dfcb9c 100%);
  color: #24170c;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}
.issue-cover-card:hover {
  transform: translateY(-4px);
  border-color: #f4cf7a;
  box-shadow: 0 16px 34px rgba(0, 0, 0, 0.6);
}
.issue-cover-card.current {
  border-color: #f5c65b;
  box-shadow: 0 0 0 2px rgba(245, 198, 91, 0.45), 0 14px 30px rgba(0, 0, 0, 0.55);
}
.issue-cover-card.spotlight {
  background: linear-gradient(165deg, #fbf0cf 0%, #e9d29a 100%);
}

.ic-top {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-ui, sans-serif);
  font-size: 11.5px;
}
.ic-no {
  font-weight: 800;
  color: #7c1f16;
}
.ic-date {
  color: #5b4228;
}
.ic-badge {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 800;
}
.ic-badge.unread {
  background: #a42018;
  color: #fff3db;
}
.ic-badge.cur {
  background: #2f1e10;
  color: #f8da8c;
}
.ic-badge.read {
  background: rgba(68, 48, 24, 0.14);
  color: #644b30;
}

.ic-masthead-mini {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.35em;
  text-align: center;
  padding: 3px 0;
  border-top: 2px solid #2b1d11;
  border-bottom: 1px solid #2b1d11;
  color: #2b1d11;
}
.ic-headline {
  margin: 0;
  font-size: 16px;
  line-height: 1.38;
  font-weight: 900;
  color: #1d120a;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ic-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
}
.ic-mood {
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(56, 38, 18, 0.1);
  color: #4f371e;
  font-weight: 600;
}
.ic-gossip {
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(186, 108, 16, 0.18);
  border: 1px solid rgba(186, 108, 16, 0.45);
  color: #7c3a0a;
  font-weight: 800;
}
.ic-foot {
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px dotted rgba(62, 42, 20, 0.35);
  display: flex;
  justify-content: space-between;
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
  color: #5f472c;
  font-weight: 600;
}

/* ═══ 4. ✂️ 我的剪報簿（復古撕紙鋸齒邊緣） ═══ */
.clippings-masonry {
  max-width: 1120px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 24px 20px;
  align-items: start;
}

.torn-clipping {
  position: relative;
  padding: 20px 18px 18px;
  background: linear-gradient(180deg, #f5ead0 0%, #e7d5ac 100%);
  color: #24170d;
  filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.52));
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: transform 0.18s ease;
}
.torn-clipping.tilt-l {
  transform: rotate(-0.6deg);
}
.torn-clipping.tilt-r {
  transform: rotate(0.55deg);
}
.torn-clipping:hover {
  transform: rotate(0deg) translateY(-2px);
}

/* 上下復古撕紙鋸齒邊緣 */
.torn-clipping::before,
.torn-clipping::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 8px;
  background-size: 14px 8px;
  background-repeat: repeat-x;
}
.torn-clipping::before {
  top: -8px;
  background-image: linear-gradient(135deg, transparent 50%, #f5ead0 50%),
    linear-gradient(225deg, transparent 50%, #f5ead0 50%);
}
.torn-clipping::after {
  bottom: -8px;
  background-image: linear-gradient(315deg, transparent 50%, #e7d5ac 50%),
    linear-gradient(45deg, transparent 50%, #e7d5ac 50%);
}

.clip-tape {
  position: absolute;
  top: -12px;
  left: 50%;
  transform: translateX(-50%) rotate(-2deg);
  width: 68px;
  height: 18px;
  background: rgba(235, 212, 152, 0.58);
  border: 1px solid rgba(154, 122, 62, 0.35);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.18);
}

.clip-source {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-family: var(--font-ui, sans-serif);
  font-size: 11px;
  color: #6b4f31;
  border-bottom: 1px dashed rgba(82, 56, 28, 0.35);
  padding-bottom: 6px;
}
.clip-saved-day {
  font-weight: 700;
}
.clip-tag {
  font-family: var(--font-ui, sans-serif);
  font-size: 11.5px;
  font-weight: 800;
  color: #8f2218;
}
.clip-headline {
  margin: 0;
  font-size: 17px;
  line-height: 1.35;
  font-weight: 900;
  color: #1f130a;
}
.clip-body p {
  margin: 0 0 8px;
  font-size: 13.5px;
  line-height: 1.72;
  color: #2f2014;
  text-align: justify;
}
.clip-body p:last-child {
  margin-bottom: 0;
}

.clip-foot {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px dotted rgba(82, 56, 28, 0.3);
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  font-family: var(--font-ui, sans-serif);
}
.clip-btn {
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.clip-btn.jump {
  background: rgba(56, 38, 18, 0.1);
  border: 1px solid rgba(82, 56, 28, 0.4);
  color: #3a2512;
}
.clip-btn.jump:hover {
  background: #2f1e10;
  color: #f9e2af;
}
.clip-btn.remove {
  background: rgba(162, 36, 26, 0.1);
  border: 1px solid rgba(162, 36, 26, 0.38);
  color: #8c2017;
}
.clip-btn.remove:hover {
  background: #8c2017;
  color: #fff4e4;
}

/* 空態 */
.empty-press {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 40px 24px;
  color: #d6c29b;
  gap: 8px;
}
.empty-emblem {
  font-size: 46px;
  opacity: 0.85;
}
.empty-press h3 {
  margin: 0;
  font-size: 19px;
  color: #f5d892;
}
.empty-press p {
  margin: 0;
  max-width: 440px;
  font-family: var(--font-ui, sans-serif);
  font-size: 13px;
  line-height: 1.65;
  color: #b7a27d;
}

/* ═══ 響應式適配（中螢幕 & 行動端 < 768px） ═══ */
@media (max-width: 1180px) {
  .spread-sub {
    display: none;
  }
}

@media (max-width: 960px) {
  .broadsheet-pages.multi-spread {
    grid-template-columns: 1fr;
  }
  .masthead-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .ear-box {
    display: flex;
    justify-content: space-between;
    align-items: center;
    text-align: left;
  }
  .quick-list-anchor.shifted {
    right: 18px;
    bottom: 66px;
  }
}

@media (max-width: 767px) {
  .stork-backdrop {
    padding: 0;
  }
  .stork-shell {
    border-radius: 0;
    border: none;
  }
  .gazette-bar {
    padding: 8px 10px;
    gap: 6px;
  }
  .bar-modes {
    width: 100%;
    overflow-x: auto;
    flex-wrap: nowrap;
  }
  .mode-tab {
    padding: 5px 9px;
    font-size: 12px;
  }
  .stage-quick-controls {
    display: none;
  }
  .print-scroll-wrap {
    padding: 10px 10px 24px;
  }
  .broadsheet {
    padding: 16px 14px 22px;
  }
  .pa-headline {
    padding-right: 0;
    font-size: 16px;
  }
  .archive-wrap,
  .clippings-wrap {
    padding: 14px 12px 28px;
  }
}
</style>

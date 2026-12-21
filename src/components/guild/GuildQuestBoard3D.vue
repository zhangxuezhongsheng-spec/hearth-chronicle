<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { canonicalReputationFaction, geography, landmarkDef, locationById } from '@/engine/data'
import { reputationOf } from '@/engine/security'
import { deadlineText, questDeadlineDays } from '@/engine/deadlines'
import { cellName, type CellKind } from '@/engine/grid'
import {
  examOffer,
  examQuest,
  examsFirst,
  isExam,
  promotionStatus,
  questMerit,
} from '@/engine/guild'
import {
  canTurnIn,
  deliverable,
  isCollectQuest,
  isMaterialQuest,
  layerName,
  questHave,
  questMax,
  questProgressText,
  RANK_ORDER,
  rewardFor,
} from '@/engine/materialQuests'
import { formatMoney } from '@/engine/money'
import { canNegotiate } from '@/engine/negotiation'
import {
  arrangeBoard,
  BOARD_SORT_NAME,
  parseBoardView,
  QUEST_GROUP_NAME,
  questGroup,
  rankTooLow,
  type BoardSort,
  type BoardView,
  type QuestGroup,
} from '@/engine/questBoard'
import {
  MONSTER_RANK_META,
  QUEST_CATEGORY_STYLE,
  questBonusSummary,
  questExtraGoldBonus,
  resolveQuestCategory,
  type QuestRewardCategory,
} from '@/engine/questBoardMeta'
import { canAcceptRank, guildQuests, questSpot } from '@/engine/town'
import type { GuildRank, Quest } from '@/engine/types'
import { isWorldBossQuest } from '@/engine/worldBoss'
import {
  playBoardOpen,
  playPaperRustle,
  playPaperTear,
  playPinHammer,
  playPinPull,
  playQuestTurnIn,
} from '@/fx/questBoardSfx'
import { useGame } from '@/stores/game'
import {
  createQuestBoard3D,
  type BoardNoticeInput,
  type QuestBoard3DController,
} from './questBoard3D'

const game = useGame()

const AREA_NAME: Record<Quest['area'], string> = {
  town: '城內',
  outskirts: '近郊',
  dungeon: '冒險區域',
}

const BOARD_AREAS = Object.entries(AREA_NAME) as [Quest['area'], string][]
const BOARD_GROUPS = Object.entries(QUEST_GROUP_NAME) as [QuestGroup, string][]
const BOARD_SORTS = Object.entries(BOARD_SORT_NAME) as [BoardSort, string][]
const CATEGORY_ORDER: readonly QuestRewardCategory[] = [
  'realm_reputation',
  'guild_merit',
  'bounty_gold',
  'supply_craft',
  'special_curio',
]

const BOARD_VIEW_KEY = 'elondia.questBoard'

function recallBoardView(): BoardView {
  try {
    return parseBoardView(JSON.parse(localStorage.getItem(BOARD_VIEW_KEY) ?? '{}'))
  } catch {
    return parseBoardView({})
  }
}

const isOpen = computed(() => !!game.state && game.guildDialog === 'board')
const s = computed(() => game.state)
const here = computed(() => (s.value ? locationById(s.value.location) : null))

// 檢視模式：預設 3D 物理公告欄，可一鍵切換為經典清單視圖
const viewMode = ref<'3d' | 'list'>('3d')
const showCodex = ref(false)
const showLowRank = ref(false)
const selectedId = ref<string | null>(null)
const hoveredId = ref<string | null>(null)
const busy = ref(false)
const busyAction = ref<'accept' | 'turnin' | null>(null)
const abandonConfirmId = ref<string | null>(null)
const turnInQty = ref<Record<string, number>>({})
const activeCategory = ref<QuestRewardCategory | ''>('')

// 沿用原委託板的篩選與排序持久化鍵
const boardView = ref<BoardView>(recallBoardView())
watch(
  boardView,
  (v) => {
    try {
      localStorage.setItem(BOARD_VIEW_KEY, JSON.stringify(v))
    } catch {
      // 瀏覽器停用 localStorage 時靜默略過
    }
  },
  { deep: true },
)

// 城邦勢力與聲望資訊
const factionInfo = computed(() => {
  if (!s.value || !here.value?.faction) return null
  const fid = canonicalReputationFaction(here.value.faction) ?? here.value.faction
  const name = geography.factions.find((f) => f.id === fid)?.name ?? fid
  const rep = reputationOf(s.value, fid)
  return { id: fid, name, rep }
})

// 公會階級與晉升考核狀態
const promo = computed(() => (s.value ? promotionStatus(s.value) : null))
const exam = computed(() => (s.value ? examQuest(s.value) : undefined))
const quests = ref<Quest[]>([])

const offer = computed(() => {
  void quests.value
  return s.value ? examOffer(s.value) : undefined
})

const examChipTarget = computed<Quest | null>(() => exam.value ?? offer.value ?? null)

function examTaken(q: Quest): boolean {
  return isExam(q) && !!exam.value && exam.value.id !== q.id
}

function refreshQuests(): void {
  if (!game.state) {
    quests.value = []
    return
  }
  quests.value = examsFirst(guildQuests(game.state))
}

function openBoardRefresh(): void {
  if (!game.state) {
    quests.value = []
    return
  }
  // 打開時確保當日城邦委託、晉升考核與世界 Boss 委託已生成並同步存檔
  quests.value = examsFirst(game.visitGuild())
}

// 基礎整理（未套用五色類別過濾，供 3D 公告欄與類別張數統計共用）
const baseBoard = computed(() => {
  if (!s.value) return { shown: [] as Quest[], hidden: [] as Quest[] }
  return arrangeBoard(s.value, quests.value, { ...boardView.value, category: '' })
})

// 3D 公告欄上實際釘掛的委託（展開階級不足時一併掛上並以灰霧印戳標示）
const visibleQuests3D = computed<Quest[]>(() => [
  ...baseBoard.value.shown,
  ...(showLowRank.value ? baseBoard.value.hidden : []),
])

// 經典列表視圖：支援同步按五色獎勵分類篩選
const listBoard = computed(() => {
  if (!s.value) return { shown: [] as Quest[], hidden: [] as Quest[] }
  return arrangeBoard(s.value, quests.value, {
    ...boardView.value,
    category: activeCategory.value,
  })
})

type BoardRow = { q: Quest; low?: boolean } | { toggle: number }
const listRows = computed<BoardRow[]>(() => [
  ...listBoard.value.shown.map((q) => ({ q })),
  ...(listBoard.value.hidden.length ? [{ toggle: listBoard.value.hidden.length }] : []),
  ...(showLowRank.value ? listBoard.value.hidden.map((q) => ({ q, low: true })) : []),
])

// 各獎勵分類在當前公告欄上的張數（即時顯示於 5 色膠囊芯片）
const categoryCounts = computed<Record<QuestRewardCategory, number>>(() => {
  const counts: Record<QuestRewardCategory, number> = {
    realm_reputation: 0,
    guild_merit: 0,
    bounty_gold: 0,
    supply_craft: 0,
    special_curio: 0,
  }
  if (!s.value) return counts
  for (const q of visibleQuests3D.value) {
    const cat = resolveQuestCategory(s.value, q)
    counts[cat] = (counts[cat] ?? 0) + 1
  }
  return counts
})

const hasAnyFilter = computed(
  () => !!boardView.value.area || !!boardView.value.group || !!activeCategory.value,
)

function clearAllFilters(): void {
  boardView.value.area = ''
  boardView.value.group = ''
  activeCategory.value = ''
}

function toggleCategory(cat: QuestRewardCategory | ''): void {
  if (cat === '' || activeCategory.value === cat) {
    activeCategory.value = ''
  } else {
    activeCategory.value = cat
  }
}

// 當前選中委託與相關衍生資訊
const selectedQuest = computed<Quest | null>(() => {
  if (!selectedId.value) return null
  return quests.value.find((q) => q.id === selectedId.value) ?? null
})

const selectedCategory = computed<QuestRewardCategory>(() => {
  if (!s.value || !selectedQuest.value) return 'bounty_gold'
  return resolveQuestCategory(s.value, selectedQuest.value)
})

const selectedCatStyle = computed(() => QUEST_CATEGORY_STYLE[selectedCategory.value])

const selectedRankMeta = computed(() => {
  const r: GuildRank = selectedQuest.value?.rank ?? 'F'
  return MONSTER_RANK_META[r] ?? MONSTER_RANK_META.F
})

const selectedBonus = computed(() => {
  if (!s.value || !selectedQuest.value) {
    return { category: 'bounty_gold' as QuestRewardCategory, chips: [] as Array<{ icon: string; text: string; tone: string }> }
  }
  return questBonusSummary(s.value, selectedQuest.value)
})

const selectedDrawerVars = computed<Record<string, string>>(() => {
  const st = selectedCatStyle.value
  return {
    '--cat-tint': st.paperTint,
    '--cat-border': st.borderHex,
    '--cat-wax': st.waxHex,
    '--cat-ink': st.inkHex,
    '--cat-badge': st.badgeBg,
  }
})

// 委託執行地點說明（與 PlacePanel.vue 100% 保持一致）
function questWhere(q: Quest): string {
  if (!s.value) return ''
  if (canTurnIn(s.value, q)) {
    return `可以交付了！${isExam(q) ? '到任何一座城鎮的冒險者公會' : `回到${locationById(q.giver).name}的冒險者公會`}${isMaterialQuest(q) ? '（可以多交，報酬依數量增加）' : ''}`
  }
  if (q.area === 'dungeon') {
    return `目標：${locationById(q.target).name}${q.layer ? `・${layerName(q.layer)}` : ''}`
  }
  if (isMaterialQuest(q)) {
    return `地點：${locationById(q.target).name}近郊（${isCollectQuest(q) && q.monster ? '打倒牠們' : '採集點'}）`
  }
  if (q.area === 'outskirts') {
    return `地點：${locationById(q.target).name}近郊（地圖上的 ❗）`
  }
  const sp = questSpot(q)
  const lm = q.landmark ? landmarkDef(q.landmark)?.name : undefined
  const spotLabel = lm || cellName(sp as CellKind) || sp
  return `地點：${locationById(q.target).name}的${spotLabel}`
}

function questProgressRatio(q: Quest): number {
  if (!s.value) return 0
  if (q.status === 'ready' || canTurnIn(s.value, q)) return 100
  const cur = isCollectQuest(q) ? questHave(s.value, q) : q.progress
  return Math.max(0, Math.min(100, Math.round((cur / Math.max(1, q.goal)) * 100)))
}

function effectiveTurnInQty(q: Quest): number {
  if (!s.value) return q.goal
  const maxDeliv = deliverable(s.value, q)
  if (maxDeliv <= 0) return q.goal
  const raw = turnInQty.value[q.id]
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return maxDeliv
  return Math.max(q.goal, Math.min(maxDeliv, Math.round(raw)))
}

function adjustTurnInQty(q: Quest, delta: number): void {
  if (!s.value) return
  const maxDeliv = deliverable(s.value, q)
  const next = Math.max(q.goal, Math.min(maxDeliv, effectiveTurnInQty(q) + delta))
  turnInQty.value[q.id] = next
}

function setMaxTurnInQty(q: Quest): void {
  if (!s.value) return
  turnInQty.value[q.id] = deliverable(s.value, q)
}

function effectiveRewardCc(q: Quest): number {
  if (!s.value) return q.reward_cc
  if (isMaterialQuest(q) && canTurnIn(s.value, q)) {
    return rewardFor(q, effectiveTurnInQty(q))
  }
  return q.reward_cc
}

function acceptDisableReason(q: Quest): string {
  if (!s.value) return ''
  if (examTaken(q)) {
    return `同時只能接一個晉升考核；若要改接這個，請先放棄「${exam.value?.title ?? '目前考核'}」`
  }
  if (!canAcceptRank(s.value, q.rank, q)) {
    return `公會階級不足（你目前為 ${promo.value?.rank ?? 'F'} 級，無法接取 ${q.rank} 級委託）`
  }
  return ''
}

function canAcceptThis(q: Quest): boolean {
  if (!s.value || q.status !== 'available') return false
  return canAcceptRank(s.value, q.rank, q) && !examTaken(q)
}

function canNegotiateThis(q: Quest): boolean {
  if (!s.value) return false
  return !canNegotiate(s.value, 'quest_reward', { quest: q.id })
}

function questStars(rank: GuildRank): string {
  const count = MONSTER_RANK_META[rank]?.stars ?? 1
  return '★'.repeat(Math.max(1, Math.min(7, count)))
}

function toBoardNoticeInput(q: Quest): BoardNoticeInput {
  const state = s.value!
  const cat = resolveQuestCategory(state, q)
  const ready = canTurnIn(state, q)
  const bonus = questBonusSummary(state, q)
  const bonusText = bonus.chips.length ? bonus.chips.map((c) => c.text).join('・') : undefined
  const availDays = q.status === 'available' ? questDeadlineDays(q, state) : undefined
  const dlText =
    q.status === 'available'
      ? availDays !== undefined
        ? `期限 ${availDays} 天`
        : undefined
      : q.status === 'accepted' && q.deadline
        ? deadlineText(state, q.deadline)
        : undefined
  const areaLabel =
    isExam(q) && q.giver !== state.location
      ? `${locationById(q.giver).name}公會`
      : AREA_NAME[q.area]

  return {
    id: q.id,
    title: q.title,
    rank: q.rank,
    category: cat,
    status: ready ? 'ready' : q.status,
    areaLabel,
    rewardText: formatMoney(q.reward_cc),
    bonusText,
    deadlineText: dlText,
    progressText: q.status !== 'available' ? questProgressText(state, q) : undefined,
    isExam: isExam(q),
    isWorldBoss: isWorldBossQuest(q),
    rankTooLow: rankTooLow(state, q),
    highlighted: !activeCategory.value || cat === activeCategory.value,
  }
}

const boardNoticeInputs = computed<BoardNoticeInput[]>(() => {
  if (!s.value) return []
  return visibleQuests3D.value.map(toBoardNoticeInput)
})

// ── 3D 物理公告欄生命週期管理 ──
const canvasHostRef = ref<HTMLElement | null>(null)
let boardCtrl: QuestBoard3DController | null = null
let mountToken = 0

function dispose3DBoard(): void {
  mountToken++
  if (boardCtrl) {
    boardCtrl.dispose()
    boardCtrl = null
  }
}

function syncBoardTitle(): void {
  if (!boardCtrl || !here.value) return
  boardCtrl.setLocationTitle(
    here.value.name,
    factionInfo.value?.name ?? '',
    factionInfo.value?.rep ?? 0,
  )
}

function syncBoardNotices(): void {
  if (!boardCtrl) return
  boardCtrl.setNotices(boardNoticeInputs.value)
}

async function mount3DBoard(withIntro: boolean): Promise<void> {
  dispose3DBoard()
  const token = ++mountToken
  await nextTick()
  if (token !== mountToken || !isOpen.value || viewMode.value !== '3d' || !canvasHostRef.value) {
    return
  }
  const ctrl = createQuestBoard3D(canvasHostRef.value, {
    onSelect: (id) => {
      if (busy.value) return
      selectedId.value = id
      abandonConfirmId.value = null
    },
    onHover: (id) => {
      hoveredId.value = id
    },
    onPinPull: () => playPinPull(),
    onPaperRustle: () => playPaperRustle(),
    onTear: () => playPaperTear(),
    onPinHammer: () => playPinHammer(),
  })
  boardCtrl = ctrl
  syncBoardTitle()
  syncBoardNotices()

  if (withIntro) {
    playBoardOpen()
    ctrl.playIntroSweep()
  }

  if (selectedId.value && visibleQuests3D.value.some((q) => q.id === selectedId.value)) {
    ctrl.selectNotice(selectedId.value)
  }
}

// ── 互動動作（全部銜接真實 3D 物理動畫與音效） ──
function pinBackSelected(): void {
  if (busy.value || !selectedId.value) return
  abandonConfirmId.value = null
  selectedId.value = null
  if (viewMode.value === '3d' && boardCtrl) {
    boardCtrl.selectNotice(null)
  } else {
    playPinHammer()
  }
}

async function focusQuestNotice(q: Quest): Promise<void> {
  if (busy.value || !s.value) return
  // 若此委託被目前篩選藏起，先清除篩選確保它出現在木板上
  if (!visibleQuests3D.value.some((item) => item.id === q.id)) {
    clearAllFilters()
    if (rankTooLow(s.value, q)) showLowRank.value = true
  }
  selectedId.value = q.id
  abandonConfirmId.value = null
  if (viewMode.value === 'list') {
    // 切換為 3D 視圖後由 watch(viewMode) 呼叫 mount3DBoard(false)，並自動聚焦 selectedId
    viewMode.value = '3d'
    return
  }
  await nextTick()
  syncBoardNotices()
  boardCtrl?.selectNotice(q.id)
}

async function handleAccept(q: Quest): Promise<void> {
  if (busy.value || !canAcceptThis(q)) return
  busy.value = true
  busyAction.value = 'accept'
  abandonConfirmId.value = null
  try {
    if (viewMode.value === '3d' && boardCtrl) {
      await boardCtrl.playAcceptTear(q.id)
    } else {
      playPaperTear()
    }
    game.acceptQuest(q.id)
    selectedId.value = null
    refreshQuests()
  } finally {
    busy.value = false
    busyAction.value = null
    syncBoardNotices()
  }
}

async function handleTurnIn(q: Quest): Promise<void> {
  if (busy.value || !s.value || !canTurnIn(s.value, q)) return
  const qty = isMaterialQuest(q) ? effectiveTurnInQty(q) : undefined
  busy.value = true
  busyAction.value = 'turnin'
  abandonConfirmId.value = null
  try {
    playQuestTurnIn()
    if (viewMode.value === '3d' && boardCtrl) {
      await boardCtrl.playTurnInStamp(q.id)
    }
    game.turnInQuest(q.id, qty)
    delete turnInQty.value[q.id]
    selectedId.value = null
    refreshQuests()
  } finally {
    busy.value = false
    busyAction.value = null
    syncBoardNotices()
    syncBoardTitle()
  }
}

function handleNegotiate(q: Quest): void {
  if (busy.value || !canNegotiateThis(q)) return
  selectedId.value = null
  showCodex.value = false
  game.guildDialog = null
  void game.startNegotiation('quest_reward', { quest: q.id })
}

function requestAbandon(q: Quest): void {
  if (busy.value) return
  if (abandonConfirmId.value !== q.id) {
    abandonConfirmId.value = q.id
    return
  }
  abandonConfirmId.value = null
  game.abandonQuest(q.id)
  if (selectedId.value === q.id) {
    selectedId.value = null
    boardCtrl?.selectNotice(null)
  }
  refreshQuests()
  syncBoardNotices()
}

function resetCamera(): void {
  boardCtrl?.resetCamera()
}

function toggleViewMode(): void {
  if (busy.value) return
  viewMode.value = viewMode.value === '3d' ? 'list' : '3d'
}

function closeBoard(): void {
  if (busy.value) return
  showCodex.value = false
  abandonConfirmId.value = null
  selectedId.value = null
  game.guildDialog = null
}

function onAfterLeave(): void {
  if (!isOpen.value) {
    dispose3DBoard()
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (!isOpen.value || e.key !== 'Escape') return
  e.preventDefault()
  e.stopPropagation()
  if (busy.value) return
  if (showCodex.value) {
    showCodex.value = false
    return
  }
  if (selectedId.value) {
    pinBackSelected()
    return
  }
  closeBoard()
}

// ── 響應式監聽：開關、切換視圖、遊戲狀態／聲望／地點變動 ──
watch(
  isOpen,
  (open) => {
    if (open) {
      showLowRank.value = false
      showCodex.value = false
      selectedId.value = null
      hoveredId.value = null
      abandonConfirmId.value = null
      openBoardRefresh()
      window.addEventListener('keydown', onKeyDown, true)
      if (viewMode.value === '3d') {
        void mount3DBoard(true)
      }
    } else {
      window.removeEventListener('keydown', onKeyDown, true)
      selectedId.value = null
      hoveredId.value = null
      showCodex.value = false
      abandonConfirmId.value = null
    }
  },
  { immediate: true },
)

watch(viewMode, (mode) => {
  if (!isOpen.value) return
  if (mode === '3d') {
    void mount3DBoard(false)
  } else {
    dispose3DBoard()
  }
})

// 監聽 state 物件、地點、聲望、時間、委託陣列與行囊變化，即時刷新委託板與 3D 告示
watch(
  () =>
    s.value
      ? `${s.value.location}|${s.value.time.day}|${JSON.stringify(s.value.reputation)}|${s.value.guild?.rank ?? ''}|${s.value.guild?.merit ?? 0}|${s.value.quests.length}|${s.value.inventory.length}`
      : '',
  () => {
    if (!isOpen.value || busy.value) return
    refreshQuests()
  },
)

watch(
  () => game.state,
  () => {
    if (!isOpen.value || busy.value) return
    refreshQuests()
  },
)

watch(
  () => [here.value?.name ?? '', factionInfo.value?.name ?? '', factionInfo.value?.rep ?? 0] as const,
  () => {
    if (!isOpen.value) return
    syncBoardTitle()
  },
)

watch(
  boardNoticeInputs,
  () => {
    if (!isOpen.value || viewMode.value !== '3d' || busy.value) return
    syncBoardNotices()
    if (selectedId.value && !visibleQuests3D.value.some((q) => q.id === selectedId.value)) {
      selectedId.value = null
      boardCtrl?.selectNotice(null)
    }
  },
  { deep: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  dispose3DBoard()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="board-enter" @after-leave="onAfterLeave">
      <div
        v-if="isOpen && s && here"
        class="qboard-overlay"
        role="dialog"
        aria-modal="true"
        :aria-label="`${here.name}冒險者公會委託公告欄`"
      >
        <!-- 1. 主體 3D 物理公告欄舞台（鋪滿全視口） -->
        <div v-if="viewMode === '3d'" class="qboard-stage">
          <div ref="canvasHostRef" class="qboard-canvas-host" />
        </div>

        <!-- 2. 極簡復古木框頂欄（懸浮於上方，絕不遮擋中央 3D 公告欄主體） -->
        <header class="qboard-topbar">
          <!-- 左側：城邦標題 + 勢力聲望膠囊 + 階級徽章 + 晉升考核芯片 -->
          <div class="tb-left">
            <div class="tb-brand">
              <span class="tb-crest" aria-hidden="true">📜</span>
              <span class="tb-city">{{ here.name }}・冒險者公會</span>
            </div>

            <div
              v-if="factionInfo"
              class="tb-faction-pill"
              :title="`${factionInfo.name}勢力聲望：交付藍色「王國聲望」與紫色「秘境懸賞」委託可快速累積`"
            >
              <span>👑 {{ factionInfo.name }}聲望：</span>
              <strong>{{ factionInfo.rep }}</strong>
            </div>

            <div
              v-if="promo"
              class="tb-rank-pill"
              :title="
                promo.next
                  ? `${promo.rank} 級冒險者・功績 ${promo.merit}（升 ${promo.next} 級需功績 ${promo.needMerit}、等級 ${promo.needLevel}）`
                  : `${promo.rank} 級傳奇冒險者・功績 ${promo.merit}`
              "
            >
              <span
                class="tb-rank-dot"
                :style="{ background: MONSTER_RANK_META[promo.rank].inkColor }"
              >{{ promo.rank }}</span>
              <span class="tb-rank-text">
                {{ promo.rank }} 級
                <small>功績 {{ promo.merit }}<template v-if="promo.next">/{{ promo.needMerit }}</template></small>
              </span>
            </div>

            <button
              v-if="examChipTarget"
              type="button"
              class="tb-exam-chip"
              :title="`點擊立刻查看：${examChipTarget.title}`"
              @click="focusQuestNotice(examChipTarget)"
            >
              <template v-if="exam">
                🎖️ {{ exam.status === 'ready' ? `晉升 ${exam.rank} 級可交付！` : `晉升 ${exam.rank} 級考核中` }}
              </template>
              <template v-else-if="offer">
                ✨ 可接 {{ offer.rank }} 級晉升考核
              </template>
            </button>
          </div>

          <!-- 中間：5 色獎勵類別一鍵聚焦篩選條 + 緊湊篩選下拉框 -->
          <div class="tb-center">
            <div class="cat-strip" role="group" aria-label="獎勵類別篩選與高亮">
              <button
                type="button"
                class="cat-chip cat-all"
                :class="{ active: activeCategory === '' }"
                title="高亮顯示所有獎勵類別的委託告示"
                @click="toggleCategory('')"
              >
                <span>全部</span>
                <span class="cat-count">{{ visibleQuests3D.length }}</span>
              </button>

              <button
                v-for="catId in CATEGORY_ORDER"
                :key="catId"
                type="button"
                class="cat-chip"
                :class="{
                  active: activeCategory === catId,
                  empty: categoryCounts[catId] === 0,
                }"
                :style="{
                  '--chip-tint': QUEST_CATEGORY_STYLE[catId].paperTint,
                  '--chip-border': QUEST_CATEGORY_STYLE[catId].borderHex,
                  '--chip-wax': QUEST_CATEGORY_STYLE[catId].waxHex,
                  '--chip-bg': QUEST_CATEGORY_STYLE[catId].badgeBg,
                }"
                :title="`${QUEST_CATEGORY_STYLE[catId].label}：${QUEST_CATEGORY_STYLE[catId].desc}`"
                @click="toggleCategory(catId)"
              >
                <span class="cat-swatch" aria-hidden="true" />
                <span class="cat-icon">{{ QUEST_CATEGORY_STYLE[catId].icon }}</span>
                <span class="cat-label">{{ QUEST_CATEGORY_STYLE[catId].shortLabel }}</span>
                <span class="cat-count">{{ categoryCounts[catId] }}</span>
              </button>
            </div>

            <div class="tb-filters">
              <select v-model="boardView.onlyOpen" class="tb-select" aria-label="是否只看可接">
                <option :value="true">只看可接</option>
                <option :value="false">全部階級</option>
              </select>
              <select v-model="boardView.area" class="tb-select" aria-label="篩選地點">
                <option value="">所有地點</option>
                <option v-for="[id, name] in BOARD_AREAS" :key="id" :value="id">{{ name }}</option>
              </select>
              <select v-model="boardView.group" class="tb-select tb-select-group" aria-label="篩選類型">
                <option value="">全部類型</option>
                <option v-for="[id, name] in BOARD_GROUPS" :key="id" :value="id">{{ name }}</option>
              </select>
              <select v-model="boardView.sort" class="tb-select" aria-label="排序方式">
                <option v-for="[id, name] in BOARD_SORTS" :key="id" :value="id">{{ name }}</option>
              </select>
            </div>
          </div>

          <!-- 右側：難度圖鑑 / 復位視角 / 列表切換 / 離開 -->
          <div class="tb-right">
            <button
              type="button"
              class="tb-action-btn"
              :class="{ active: showCodex }"
              title="查看 F～S 七階怪物輪廓難度圖鑑與五色委託說明"
              @click="showCodex = !showCodex"
            >
              👹 難度圖鑑
            </button>
            <button
              v-if="viewMode === '3d'"
              type="button"
              class="tb-action-btn"
              title="重設公告欄鏡頭視角與縮放"
              @click="resetCamera"
            >
              🔄 復位視角
            </button>
            <button
              type="button"
              class="tb-action-btn"
              :title="viewMode === '3d' ? '切換為經典高效委託清單' : '切換回 3D 物理羊皮紙公告欄'"
              @click="toggleViewMode"
            >
              {{ viewMode === '3d' ? '📋 列表' : '🪵 3D 木板' }}
            </button>
            <button
              type="button"
              class="tb-action-btn tb-close-btn"
              title="離開委託公告欄（Esc）"
              @click="closeBoard"
            >
              ✕ 離開
            </button>
          </div>
        </header>

        <!-- 3. 主區域：3D 互動疊層（精準避開頂欄高度，事件穿透至 3D 畫布）或經典清單視圖 -->
        <div v-if="viewMode === '3d'" class="qboard-hud-layer">
          <!-- 錯誤回饋浮條 -->
          <Transition name="fade-pop">
            <div v-if="game.error" class="qboard-error-toast" role="alert">
              <span>⚠️ {{ game.error }}</span>
              <button type="button" class="toast-close" aria-label="關閉提示" @click="game.error = null">✕</button>
            </div>
          </Transition>

          <!-- 空木板提示（篩選後無匹配委託） -->
          <div v-if="visibleQuests3D.length === 0" class="stage-empty-note parchment paper">
            <div class="empty-icon">📜</div>
            <div class="empty-title">
              {{ quests.length === 0 ? '目前這座公會暫無待辦委託' : '木板上沒有符合目前篩選條件的委託' }}
            </div>
            <div class="empty-sub">
              {{
                quests.length === 0
                  ? '委託公告欄會隨日更替補發新差事，不妨稍後再來瞧瞧。'
                  : '試著切換地點、類型或顯示階級不足的委託。'
              }}
            </div>
            <div class="empty-actions">
              <button v-if="hasAnyFilter" type="button" class="qb-btn qb-btn-gold" @click="clearAllFilters">
                清除所有篩選
              </button>
              <button
                v-if="baseBoard.hidden.length > 0 && !showLowRank"
                type="button"
                class="qb-btn"
                @click="showLowRank = true"
              >
                展開 {{ baseBoard.hidden.length }} 張階級不足委託
              </button>
            </div>
          </div>

          <!-- 左下角操作提示條 + 階級不足展開切換 -->
          <div class="stage-bottom-left">
            <div class="stage-hint">
              🖱️ 拂過紙面吹動告示 · 點擊拔釘詳閱 · 滾輪縮放 · 拖拽微移視角
            </div>
            <button
              v-if="baseBoard.hidden.length > 0"
              type="button"
              class="low-rank-pill"
              :class="{ active: showLowRank }"
              @click="showLowRank = !showLowRank"
            >
              <span>{{ showLowRank ? '🔓 收起階級不足' : '🔒 展開階級不足' }}</span>
              <span class="pill-count">{{ baseBoard.hidden.length }}</span>
            </button>
          </div>

          <!-- 4. 選中告示後的右側復古羊皮紙操作抽屜浮卡（絕不擋住中央 3D 飄浮羊皮紙！） -->
          <Transition name="drawer-slide">
            <aside
              v-if="selectedQuest"
              class="qboard-drawer parchment"
              :style="selectedDrawerVars"
              aria-label="委託詳情與操作"
            >
              <!-- 立體火漆蠟印頂飾（位於滾動容器之外，完整呈現不裁切） -->
              <div class="drawer-wax-seal" aria-hidden="true">
                <span class="wax-inner">{{ selectedCatStyle.icon }}</span>
              </div>

              <div class="drawer-scroll">
                <!-- 頂部標籤與釘回按鈕 -->
                <div class="drawer-head">
                  <div class="drawer-head-tags">
                    <span class="drawer-cat-badge">
                      {{ selectedCatStyle.icon }} {{ selectedCatStyle.label }}
                    </span>
                    <span v-if="isExam(selectedQuest)" class="drawer-special-tag tag-exam">🎖️ 晉升考核</span>
                    <span v-if="isWorldBossQuest(selectedQuest)" class="drawer-special-tag tag-wb">☠ 世界 Boss</span>
                  </div>
                  <button
                    type="button"
                    class="pin-back-mini"
                    :disabled="busy"
                    title="取消選中並釘回木板（Esc）"
                    @click="pinBackSelected"
                  >
                    📌 釘回木板
                  </button>
                </div>

                <!-- 標題 + 大號怪物輪廓 SVG 難度徽章 -->
                <div class="drawer-hero">
                  <div class="hero-monster-stamp">
                    <div class="stamp-ring" :style="{ borderColor: selectedRankMeta.inkColor }">
                      <svg viewBox="0 0 64 64" class="monster-svg" aria-hidden="true">
                        <path
                          :d="selectedRankMeta.svgPath"
                          :fill="selectedRankMeta.inkColor"
                          fill-rule="evenodd"
                        />
                      </svg>
                    </div>
                    <span
                      class="stamp-rank-orb"
                      :style="{ background: selectedRankMeta.inkColor }"
                    >{{ selectedQuest.rank }}</span>
                    <div class="stamp-caption" :style="{ color: selectedRankMeta.inkColor }">
                      <div class="stamp-monster-name">{{ selectedRankMeta.monsterName }}</div>
                      <div class="stamp-stars">{{ questStars(selectedQuest.rank) }}</div>
                      <div class="stamp-danger">{{ selectedRankMeta.dangerLabel }}</div>
                    </div>
                  </div>

                  <div class="hero-info">
                    <h2 class="drawer-title">{{ selectedQuest.title }}</h2>
                    <div class="drawer-tags">
                      <span class="d-tag">{{ AREA_NAME[selectedQuest.area] }}</span>
                      <span class="d-tag">{{ QUEST_GROUP_NAME[questGroup(selectedQuest.kind)] }}</span>
                      <span v-if="isExam(selectedQuest) && selectedQuest.giver !== s.location" class="d-tag">
                        {{ locationById(selectedQuest.giver).name }}公會
                      </span>
                      <span v-if="selectedQuest.flags?.lead" class="d-tag d-tag-gold">🔎 有線索 +5</span>
                      <span v-if="selectedQuest.flags?.negotiated" class="d-tag d-tag-gold">🤝 已談報酬</span>
                    </div>

                    <!-- 委託狀態與期限 -->
                    <div class="drawer-status-line">
                      <span v-if="canTurnIn(s, selectedQuest)" class="st-pill st-ready">✦ 已達成・可交付</span>
                      <span v-else-if="selectedQuest.status === 'accepted'" class="st-pill st-active">✦ 進行中</span>
                      <span v-else-if="rankTooLow(s, selectedQuest)" class="st-pill st-low">🔒 階級不足</span>
                      <span v-else class="st-pill st-open">✦ 開放承接</span>

                      <span
                        v-if="selectedQuest.status === 'available' && questDeadlineDays(selectedQuest, s) !== undefined"
                        class="deadline-note"
                      >
                        ⏳ 期限 {{ questDeadlineDays(selectedQuest, s) }} 天
                      </span>
                      <span
                        v-else-if="selectedQuest.status === 'accepted' && selectedQuest.deadline"
                        class="deadline-note"
                      >
                        ⏳ {{ deadlineText(s, selectedQuest.deadline) }}
                      </span>
                      <span v-else-if="isWorldBossQuest(selectedQuest)" class="deadline-note">
                        ♾️ 無限期懸賞
                      </span>
                    </div>
                  </div>
                </div>

                <!-- 委託執行地點與進度條 -->
                <div class="drawer-section">
                  <div class="section-label">📍 目標與進度</div>
                  <div class="where-text">{{ questWhere(selectedQuest) }}</div>

                  <div v-if="isWorldBossQuest(selectedQuest)" class="extra-hint">
                    憑戰利信物「{{ selectedQuest.item }}」交付（即使提前討伐頭目，亦可承接後立即領賞）。
                  </div>
                  <div
                    v-else-if="isMaterialQuest(selectedQuest) && questMax(selectedQuest) > selectedQuest.goal"
                    class="extra-hint"
                  >
                    可過量交付至 {{ questMax(selectedQuest) }} {{ isCollectQuest(selectedQuest) ? '份' : '次' }}，報酬將依實際交付量等比例提高。
                  </div>

                  <div v-if="selectedQuest.status !== 'available'" class="progress-wrap">
                    <div class="progress-head">
                      <span>目前進度</span>
                      <strong>{{ questProgressText(s, selectedQuest) }}</strong>
                    </div>
                    <div class="progress-track">
                      <div
                        class="progress-fill"
                        :class="{ ready: canTurnIn(s, selectedQuest) }"
                        :style="{ width: `${questProgressRatio(selectedQuest)}%` }"
                      />
                    </div>
                  </div>
                </div>

                <!-- 獎勵清單卡片 -->
                <div class="drawer-section reward-card">
                  <div class="section-label">⚜ 委託賞格與加成</div>

                  <div class="reward-main-row">
                    <span class="reward-k">基礎賞金</span>
                    <span class="reward-v">
                      🪙 {{ formatMoney(effectiveRewardCc(selectedQuest)) }}
                      <small
                        v-if="selectedCategory === 'bounty_gold'"
                        class="reward-bonus-inline"
                      >
                        +{{ formatMoney(questExtraGoldBonus(selectedQuest, effectiveRewardCc(selectedQuest))) }} 加碼
                      </small>
                    </span>
                  </div>

                  <div v-if="!isExam(selectedQuest)" class="reward-sub-row">
                    <span class="reward-k">公會功績</span>
                    <span class="reward-v-sub">📜 +{{ questMerit(selectedQuest.rank) }}</span>
                  </div>

                  <div v-if="selectedBonus.chips.length" class="drawer-bonus-chips">
                    <span
                      v-for="(chip, idx) in selectedBonus.chips"
                      :key="idx"
                      class="bonus-chip"
                      :class="`tone-${chip.tone}`"
                    >
                      {{ chip.icon }} {{ chip.text }}
                    </span>
                  </div>

                  <div class="cat-desc-note">{{ selectedCatStyle.desc }}</div>
                </div>

                <!-- 互動操作按鈕區 -->
                <div class="drawer-actions">
                  <!-- A. 可承接狀態 -->
                  <template v-if="selectedQuest.status === 'available'">
                    <div v-if="acceptDisableReason(selectedQuest)" class="disable-reason">
                      ⚠️ {{ acceptDisableReason(selectedQuest) }}
                    </div>

                    <button
                      type="button"
                      class="action-primary action-tear"
                      :disabled="busy || !canAcceptThis(selectedQuest)"
                      @click="handleAccept(selectedQuest)"
                    >
                      {{
                        busyAction === 'accept'
                          ? '🖐️ 正在撕下委託並收入行囊…'
                          : '🖐️ 撕下接取委託'
                      }}
                    </button>

                    <button
                      v-if="canNegotiateThis(selectedQuest)"
                      type="button"
                      class="action-secondary"
                      :disabled="busy"
                      @click="handleNegotiate(selectedQuest)"
                    >
                      💬 談判報酬
                    </button>
                    <div v-else-if="selectedQuest.flags?.negotiated" class="negotiated-done">
                      ✓ 已與公會接待員談妥本案報酬
                    </div>
                  </template>

                  <!-- B. 可交付狀態 -->
                  <template v-else-if="canTurnIn(s, selectedQuest)">
                    <div
                      v-if="isMaterialQuest(selectedQuest) && deliverable(s, selectedQuest) > selectedQuest.goal"
                      class="overdeliver-box"
                    >
                      <div class="od-head">
                        <span>📦 選擇交付數量</span>
                        <span class="od-range">
                          最低 {{ selectedQuest.goal }} ／ 最多可交 {{ deliverable(s, selectedQuest) }}
                          {{ isCollectQuest(selectedQuest) ? '份' : '次' }}
                        </span>
                      </div>
                      <div class="od-controls">
                        <button type="button" class="qty-step" @click="adjustTurnInQty(selectedQuest, -1)">−</button>
                        <input
                          v-model.number="turnInQty[selectedQuest.id]"
                          type="number"
                          class="qty-input qty-input-lg"
                          :min="selectedQuest.goal"
                          :max="deliverable(s, selectedQuest)"
                          :placeholder="String(deliverable(s, selectedQuest))"
                          aria-label="交付數量"
                        />
                        <button type="button" class="qty-step" @click="adjustTurnInQty(selectedQuest, 1)">+</button>
                        <button type="button" class="qb-btn qb-btn-parchment qb-btn-xs" @click="setMaxTurnInQty(selectedQuest)">
                          全部（{{ deliverable(s, selectedQuest) }}）
                        </button>
                      </div>
                      <div class="od-preview">
                        預估賞金：<strong>{{ formatMoney(effectiveRewardCc(selectedQuest)) }}</strong>
                        <template v-if="selectedCategory === 'bounty_gold'">
                          （含重金加碼另贈 +{{ formatMoney(questExtraGoldBonus(selectedQuest, effectiveRewardCc(selectedQuest))) }}）
                        </template>
                      </div>
                    </div>

                    <button
                      type="button"
                      class="action-primary action-turnin"
                      :disabled="busy"
                      @click="handleTurnIn(selectedQuest)"
                    >
                      <template v-if="busyAction === 'turnin'">
                        ✅ 正在蓋印火漆並結算賞金…
                      </template>
                      <template v-else>
                        ✅ 蓋章交付領賞<template v-if="isMaterialQuest(selectedQuest)">（{{ formatMoney(effectiveRewardCc(selectedQuest)) }}）</template>
                      </template>
                    </button>

                    <button
                      v-if="canNegotiateThis(selectedQuest)"
                      type="button"
                      class="action-secondary"
                      :disabled="busy"
                      @click="handleNegotiate(selectedQuest)"
                    >
                      💬 談判報酬
                    </button>
                  </template>

                  <!-- C. 進行中（尚未達交付條件） -->
                  <template v-else>
                    <div class="in-progress-banner">
                      🧭 委託進行中——完成目標後返回公會蓋章領賞。
                    </div>

                    <button
                      v-if="canNegotiateThis(selectedQuest)"
                      type="button"
                      class="action-secondary"
                      :disabled="busy"
                      @click="handleNegotiate(selectedQuest)"
                    >
                      💬 談判報酬
                    </button>

                    <div class="abandon-zone">
                      <button
                        v-if="abandonConfirmId !== selectedQuest.id"
                        type="button"
                        class="action-abandon"
                        :disabled="busy"
                        @click="requestAbandon(selectedQuest)"
                      >
                        🗑️ 放棄委託
                      </button>
                      <div v-else class="abandon-confirm-box">
                        <div class="abandon-warn">確定放棄此委託？放棄會讓公會聲望 -1。</div>
                        <div class="abandon-confirm-btns">
                          <button
                            type="button"
                            class="qb-btn qb-btn-danger"
                            :disabled="busy"
                            @click="requestAbandon(selectedQuest)"
                          >
                            ⚠️ 確認放棄
                          </button>
                          <button
                            type="button"
                            class="qb-btn qb-btn-parchment"
                            @click="abandonConfirmId = null"
                          >
                            保留委託
                          </button>
                        </div>
                      </div>
                    </div>
                  </template>

                  <!-- 底部釘回木板按鈕 -->
                  <button
                    type="button"
                    class="action-pinback"
                    :disabled="busy"
                    @click="pinBackSelected"
                  >
                    📌 釘回木板
                  </button>
                </div>
              </div>
            </aside>
          </Transition>
        </div>

        <!-- 經典高效清單視圖（保留五色紙條、怪物剪影與完整篩選／交付／談判功能） -->
        <div v-else class="qboard-list-stage">
          <!-- 列表視圖中的錯誤提示 -->
          <Transition name="fade-pop">
            <div v-if="game.error" class="list-error-banner" role="alert">
              <span>⚠️ {{ game.error }}</span>
              <button type="button" class="toast-close" aria-label="關閉提示" @click="game.error = null">✕</button>
            </div>
          </Transition>

          <div class="list-inner">
            <div class="list-subbar">
              <div class="list-subbar-left">
                <span class="list-note">📜 委託板每日更替，無人承接的舊委託會撤下換新（談過報酬、晉升考核與世界 Boss 懸賞保留）。</span>
              </div>
              <div class="list-subbar-right">
                <span class="list-count">共顯示 {{ listBoard.shown.length + (showLowRank ? listBoard.hidden.length : 0) }} 件</span>
                <button v-if="hasAnyFilter" type="button" class="qb-btn qb-btn-sm" @click="clearAllFilters">
                  清除篩選
                </button>
              </div>
            </div>

            <div v-if="quests.length === 0" class="list-empty parchment paper">
              目前這座公會沒有委託。
            </div>
            <div v-else-if="listRows.length === 0" class="list-empty parchment paper">
              沒有符合目前篩選條件的委託。
              <button v-if="hasAnyFilter" type="button" class="qb-btn qb-btn-gold qb-btn-sm" @click="clearAllFilters">
                清除篩選
              </button>
            </div>

            <ul v-else class="list-cards">
              <template v-for="row in listRows" :key="'toggle' in row ? 'low-toggle' : row.q.id">
                <li v-if="'toggle' in row" class="list-low-toggle">
                  <button
                    type="button"
                    class="qb-btn qb-btn-sm"
                    :aria-expanded="showLowRank"
                    @click="showLowRank = !showLowRank"
                  >
                    {{ showLowRank ? '▾ 收起' : '▸ 展開' }} {{ row.toggle }} 件階級不足的委託
                  </button>
                </li>
                <li
                  v-else
                  class="list-card parchment"
                  :class="{
                    'is-low': row.low,
                    'is-ready': canTurnIn(s, row.q),
                    'is-exam': isExam(row.q),
                    'is-wb': isWorldBossQuest(row.q),
                  }"
                  :style="{
                    '--cat-tint': QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].paperTint,
                    '--cat-border': QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].borderHex,
                    '--cat-wax': QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].waxHex,
                    '--cat-ink': QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].inkHex,
                    '--cat-badge': QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].badgeBg,
                  }"
                >
                  <!-- 左側怪物剪影難度小徽章 -->
                  <div class="lc-stamp" :title="`${row.q.rank} 級・${MONSTER_RANK_META[row.q.rank].monsterName}（${MONSTER_RANK_META[row.q.rank].dangerLabel}）`">
                    <svg viewBox="0 0 64 64" class="lc-monster-svg" aria-hidden="true">
                      <path
                        :d="MONSTER_RANK_META[row.q.rank].svgPath"
                        :fill="MONSTER_RANK_META[row.q.rank].inkColor"
                        fill-rule="evenodd"
                      />
                    </svg>
                    <span
                      class="lc-rank-badge"
                      :style="{ background: MONSTER_RANK_META[row.q.rank].inkColor }"
                    >{{ row.q.rank }}</span>
                  </div>

                  <!-- 中間資訊主體 -->
                  <div class="lc-body">
                    <div class="lc-head">
                      <span class="lc-cat-pill">
                        {{ QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].icon }}
                        {{ QUEST_CATEGORY_STYLE[resolveQuestCategory(s, row.q)].label }}
                      </span>
                      <span v-if="isWorldBossQuest(row.q)" class="lc-tag lc-tag-wb">☠ 世界 Boss</span>
                      <span v-if="isExam(row.q)" class="lc-tag lc-tag-exam">🎖️ 晉升 {{ row.q.rank }} 級</span>
                      <span class="lc-tag">{{ AREA_NAME[row.q.area] }}</span>
                      <span class="lc-tag">{{ QUEST_GROUP_NAME[questGroup(row.q.kind)] }}</span>
                      <span v-if="canTurnIn(s, row.q)" class="lc-status-ready">可交付！</span>
                      <span v-else-if="row.q.status === 'accepted'" class="lc-status-active">進行中</span>
                      <span v-else-if="row.low" class="lc-status-low">階級不足</span>
                    </div>

                    <div class="lc-title">
                      {{ row.q.title }}
                      <span v-if="isExam(row.q) && row.q.giver !== s.location" class="lc-giver-note">
                        （{{ locationById(row.q.giver).name }}公會）
                      </span>
                    </div>

                    <div class="lc-meta">
                      <span>🪙 基礎賞金 <strong>{{ formatMoney(row.q.reward_cc) }}</strong></span>
                      <span v-if="!isExam(row.q)">・📜 功績 +{{ questMerit(row.q.rank) }}</span>
                      <span v-if="row.q.status === 'available' && questDeadlineDays(row.q, s) !== undefined">
                        ・⏳ 期限 {{ questDeadlineDays(row.q, s) }} 天
                      </span>
                      <span v-if="row.q.status !== 'available'">
                        ・📊 {{ questProgressText(s, row.q) }}
                      </span>
                      <span v-if="row.q.status === 'accepted' && row.q.deadline">
                        ・⏳ {{ deadlineText(s, row.q.deadline) }}
                      </span>
                      <span v-if="row.q.flags?.negotiated">・🤝 已談過報酬</span>
                    </div>

                    <div class="lc-where">
                      {{ questWhere(row.q) }}
                      <template v-if="isWorldBossQuest(row.q)">
                        ｜憑信物「{{ row.q.item }}」交付（提前討伐亦可直接領賞）
                      </template>
                      <template v-else-if="isMaterialQuest(row.q) && questMax(row.q) > row.q.goal">
                        ｜可過量交付至 {{ questMax(row.q) }} {{ isCollectQuest(row.q) ? '份' : '次' }}
                      </template>
                    </div>

                    <div v-if="questBonusSummary(s, row.q).chips.length" class="lc-chips">
                      <span
                        v-for="(chip, ci) in questBonusSummary(s, row.q).chips"
                        :key="ci"
                        class="bonus-chip"
                        :class="`tone-${chip.tone}`"
                      >
                        {{ chip.icon }} {{ chip.text }}
                      </span>
                    </div>
                  </div>

                  <!-- 右側操作區 -->
                  <div class="lc-actions">
                    <template v-if="row.q.status === 'available'">
                      <button
                        type="button"
                        class="qb-btn qb-btn-crimson"
                        :disabled="busy || !canAcceptThis(row.q)"
                        :title="acceptDisableReason(row.q)"
                        @click="handleAccept(row.q)"
                      >
                        {{
                          examTaken(row.q)
                            ? '已接別處考核'
                            : canAcceptRank(s, row.q.rank, row.q)
                              ? '🖐️ 接取委託'
                              : '階級不足'
                        }}
                      </button>
                    </template>

                    <template v-else-if="canTurnIn(s, row.q)">
                      <div v-if="isMaterialQuest(row.q) && deliverable(s, row.q) > row.q.goal" class="lc-qty-box">
                        <button type="button" class="qty-step" @click="adjustTurnInQty(row.q, -1)">−</button>
                        <input
                          v-model.number="turnInQty[row.q.id]"
                          type="number"
                          class="qty-input"
                          :min="row.q.goal"
                          :max="deliverable(s, row.q)"
                          :placeholder="String(deliverable(s, row.q))"
                          aria-label="交付數量"
                        />
                        <button type="button" class="qty-step" @click="adjustTurnInQty(row.q, 1)">+</button>
                      </div>
                      <button
                        type="button"
                        class="qb-btn qb-btn-gold"
                        :disabled="busy"
                        @click="handleTurnIn(row.q)"
                      >
                        ✅ 交付領賞<template v-if="isMaterialQuest(row.q)">（{{ formatMoney(effectiveRewardCc(row.q)) }}）</template>
                      </button>
                    </template>

                    <template v-else>
                      <button
                        v-if="abandonConfirmId !== row.q.id"
                        type="button"
                        class="qb-btn qb-btn-ghost-dark"
                        :disabled="busy"
                        @click="requestAbandon(row.q)"
                      >
                        🗑️ 放棄委託
                      </button>
                      <div v-else class="abandon-confirm-row">
                        <button
                          type="button"
                          class="qb-btn qb-btn-danger"
                          :disabled="busy"
                          @click="requestAbandon(row.q)"
                        >
                          ⚠️ 確認放棄
                        </button>
                        <button
                          type="button"
                          class="qb-btn qb-btn-ghost-dark qb-btn-xs"
                          @click="abandonConfirmId = null"
                        >
                          取消
                        </button>
                      </div>
                    </template>

                    <button
                      v-if="canNegotiateThis(row.q)"
                      type="button"
                      class="qb-btn qb-btn-parchment"
                      :disabled="busy"
                      @click="handleNegotiate(row.q)"
                    >
                      💬 談判報酬
                    </button>

                    <button
                      type="button"
                      class="qb-btn qb-btn-ghost-dark qb-btn-xs"
                      title="切換回 3D 木板並聚焦此告示"
                      @click="focusQuestNotice(row.q)"
                    >
                      🪵 木板詳閱
                    </button>
                  </div>
                </li>
              </template>
            </ul>
          </div>
        </div>

        <!-- 5. 七階 F～S 怪物輪廓難度圖鑑浮卡 -->
        <Transition name="fade-pop">
          <div v-if="showCodex" class="codex-backdrop" @click.self="showCodex = false">
            <div class="codex-card parchment paper" role="dialog" aria-label="七階怪物難度圖鑑">
              <div class="codex-head">
                <div>
                  <h3 class="codex-title">👹 公會七階魔物難度圖鑑（F ～ S）</h3>
                  <p class="codex-sub">
                    每張委託告示皆蓋有對應危險等級之木刻怪物油墨印章；你目前為 <strong>{{ promo?.rank ?? 'F' }} 級</strong>冒險者。
                  </p>
                </div>
                <button type="button" class="codex-close" aria-label="關閉圖鑑" @click="showCodex = false">✕</button>
              </div>

              <div class="codex-grid">
                <div
                  v-for="r in RANK_ORDER"
                  :key="r"
                  class="codex-item"
                  :class="{
                    'is-current': promo?.rank === r,
                    'is-locked': !canAcceptRank(s, r),
                  }"
                >
                  <div class="codex-svg-wrap" :style="{ borderColor: MONSTER_RANK_META[r].inkColor }">
                    <svg viewBox="0 0 64 64" class="codex-svg" aria-hidden="true">
                      <path
                        :d="MONSTER_RANK_META[r].svgPath"
                        :fill="MONSTER_RANK_META[r].inkColor"
                        fill-rule="evenodd"
                      />
                    </svg>
                    <span
                      class="codex-rank-badge"
                      :style="{ background: MONSTER_RANK_META[r].inkColor }"
                    >{{ r }}</span>
                  </div>
                  <div class="codex-name" :style="{ color: MONSTER_RANK_META[r].inkColor }">
                    {{ MONSTER_RANK_META[r].monsterName }}
                  </div>
                  <div class="codex-stars" :style="{ color: MONSTER_RANK_META[r].inkColor }">
                    {{ questStars(r) }}
                  </div>
                  <div class="codex-meta-row">
                    <span class="codex-danger">{{ MONSTER_RANK_META[r].dangerLabel }}</span>
                    <span v-if="promo?.rank === r" class="codex-mine">你的階級</span>
                    <span v-else-if="canAcceptRank(s, r)" class="codex-ok">可承接</span>
                    <span v-else class="codex-lock">階級未達</span>
                  </div>
                </div>
              </div>

              <div class="codex-legend">
                <div class="legend-title">🎨 五色委託紙張與火漆印分類說明</div>
                <div class="legend-grid">
                  <div
                    v-for="catId in CATEGORY_ORDER"
                    :key="catId"
                    class="legend-item"
                    :style="{
                      borderColor: QUEST_CATEGORY_STYLE[catId].borderHex,
                      background: QUEST_CATEGORY_STYLE[catId].paperTint,
                      color: QUEST_CATEGORY_STYLE[catId].inkHex,
                    }"
                  >
                    <div class="legend-head">
                      <span>{{ QUEST_CATEGORY_STYLE[catId].icon }} {{ QUEST_CATEGORY_STYLE[catId].label }}</span>
                    </div>
                    <div class="legend-desc">{{ QUEST_CATEGORY_STYLE[catId].desc }}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── 全螢幕進退場過渡（~340ms 柔和木影漸入 + 輕微景深縮放） ── */
.board-enter-enter-active,
.board-enter-leave-active {
  transition:
    opacity 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    filter 0.34s ease;
}
.board-enter-enter-from,
.board-enter-leave-to {
  opacity: 0;
  transform: scale(1.03);
  filter: brightness(0.72);
}

.drawer-slide-enter-active,
.drawer-slide-leave-active {
  transition:
    opacity 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
.drawer-slide-enter-from,
.drawer-slide-leave-to {
  opacity: 0;
  transform: translateX(34px) scale(0.985);
}

.fade-pop-enter-active,
.fade-pop-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.fade-pop-enter-from,
.fade-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}

/* ── 主遮罩容器 ── */
.qboard-overlay {
  position: fixed;
  inset: 0;
  z-index: 245;
  overflow: hidden;
  background: radial-gradient(ellipse at 50% 40%, #2a1b11 0%, #140c07 72%, #0b0704 100%);
  color: #f3e6cc;
  font-family: var(--font-body);
  display: flex;
  flex-direction: column;
}

/* ── 3D 物理公告欄主舞台 ── */
.qboard-stage {
  position: absolute;
  inset: 0;
  z-index: 1;
}

.qboard-canvas-host {
  width: 100%;
  height: 100%;
  position: relative;
}

.qboard-hud-layer {
  position: relative;
  z-index: 12;
  flex: 1;
  min-height: 0;
  pointer-events: none;
}

.stage-empty-note {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 4;
  pointer-events: auto;
  max-width: 420px;
  padding: 22px 26px;
  border-radius: 8px;
  border: 2px solid #9f793d;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.62);
  text-align: center;
  display: grid;
  gap: 8px;
}

.empty-icon {
  font-size: 28px;
}
.empty-title {
  font-weight: 700;
  font-size: 1.02rem;
  color: #3d2410;
}
.empty-sub {
  font-size: 0.85rem;
  color: #6a4c2f;
}
.empty-actions {
  margin-top: 6px;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

/* 左下角操作提示條 */
.stage-bottom-left {
  position: absolute;
  left: 16px;
  bottom: 14px;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 32px);
  pointer-events: none;
}

.stage-hint {
  pointer-events: auto;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(24, 15, 9, 0.78);
  border: 1px solid rgba(208, 164, 86, 0.36);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(6px);
  font-size: 0.78rem;
  color: #e9d7b5;
  letter-spacing: 0.02em;
}

.low-rank-pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(34, 23, 15, 0.86);
  border: 1px solid rgba(201, 154, 69, 0.44);
  color: #e6cf9f;
  font-size: 0.78rem;
  font-family: var(--font-ui);
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease, transform 0.15s ease;
}
.low-rank-pill:hover,
.low-rank-pill.active {
  border-color: #f0d083;
  background: rgba(64, 42, 22, 0.94);
  color: #fff0c7;
}
.pill-count {
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(240, 208, 131, 0.2);
  color: #f4d88c;
  font-weight: 700;
  font-size: 0.72rem;
}

/* ── 極簡復古木框頂欄 ── */
.qboard-topbar {
  position: relative;
  z-index: 14;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 14px;
  background:
    linear-gradient(180deg, rgba(44, 29, 17, 0.93) 0%, rgba(28, 18, 11, 0.88) 100%);
  border-bottom: 1px solid rgba(208, 162, 78, 0.45);
  box-shadow:
    inset 0 1px 0 rgba(255, 228, 172, 0.12),
    0 6px 20px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(8px);
}

.tb-left,
.tb-center,
.tb-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}

.tb-brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-right: 4px;
}

.tb-crest {
  font-size: 1.05rem;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.7));
}

.tb-city {
  font-weight: 700;
  font-size: 0.96rem;
  color: #f4d58d;
  letter-spacing: 0.04em;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.75);
  white-space: nowrap;
}

/* 國家勢力聲望高光膠囊（為爵位系統鋪路） */
.tb-faction-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 10px;
  border-radius: 999px;
  background: linear-gradient(135deg, rgba(24, 56, 120, 0.92), rgba(16, 36, 78, 0.94));
  border: 1px solid rgba(235, 198, 110, 0.65);
  box-shadow:
    inset 0 1px 0 rgba(255, 240, 200, 0.22),
    0 2px 8px rgba(10, 24, 60, 0.45);
  color: #e6f0ff;
  font-size: 0.78rem;
  font-family: var(--font-ui);
  white-space: nowrap;
}
.tb-faction-pill strong {
  color: #ffe08a;
  font-weight: 800;
}

.tb-rank-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px 2px 3px;
  border-radius: 999px;
  background: rgba(20, 13, 8, 0.78);
  border: 1px solid rgba(196, 152, 76, 0.48);
  font-size: 0.77rem;
  font-family: var(--font-ui);
  color: #f0dfb9;
  white-space: nowrap;
}

.tb-rank-dot {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  font-family: var(--font-body);
  font-weight: 800;
  font-size: 0.74rem;
  color: #fff2d2;
  border: 1px solid rgba(255, 232, 175, 0.7);
}

.tb-rank-text small {
  color: #bfa57a;
  margin-left: 3px;
}

.tb-exam-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  background: linear-gradient(135deg, #c98d24, #8f560e);
  border: 1px solid #ffe299;
  color: #fff8e2;
  font-size: 0.77rem;
  font-weight: 700;
  font-family: var(--font-ui);
  cursor: pointer;
  box-shadow: 0 0 12px rgba(242, 196, 86, 0.36);
  white-space: nowrap;
  transition: transform 0.15s ease, filter 0.15s ease;
}
.tb-exam-chip:hover {
  transform: translateY(-1px);
  filter: brightness(1.12);
}

/* 5 色獎勵類別一鍵高亮條 */
.cat-strip {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px 4px;
  border-radius: 8px;
  background: rgba(14, 9, 5, 0.54);
  border: 1px solid rgba(186, 142, 68, 0.28);
}

.cat-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid rgba(190, 148, 76, 0.25);
  background: rgba(42, 29, 18, 0.72);
  color: #e8d8b7;
  font-size: 0.76rem;
  font-family: var(--font-ui);
  cursor: pointer;
  transition:
    background 0.16s ease,
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    opacity 0.16s ease,
    transform 0.14s ease;
}
.cat-chip:hover {
  border-color: var(--chip-border, #f0d083);
  background: rgba(66, 46, 28, 0.88);
}
.cat-chip.empty:not(.active) {
  opacity: 0.56;
}
.cat-chip.active {
  background: var(--chip-bg, linear-gradient(180deg, #6d4b20, #4e3415));
  border-color: #f4d68c;
  color: #fff8e6;
  box-shadow: 0 0 10px rgba(240, 204, 118, 0.35);
  transform: translateY(-0.5px);
}
.cat-all.active {
  background: linear-gradient(180deg, #745125, #4e3416);
}

.cat-swatch {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--chip-wax);
  border: 1px solid var(--chip-tint);
  flex-shrink: 0;
}

.cat-icon {
  font-size: 0.78rem;
  line-height: 1;
}

.cat-count {
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.34);
  font-size: 0.7rem;
  font-weight: 700;
  color: #f5dfb0;
}

/* 緊湊篩選下拉框 */
.tb-filters {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.tb-select {
  height: 28px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid rgba(190, 146, 72, 0.42);
  background: rgba(20, 13, 8, 0.88);
  color: #f0dfc0;
  font-size: 0.76rem;
  font-family: var(--font-ui);
  cursor: pointer;
}
.tb-select:hover,
.tb-select:focus {
  border-color: #f0d083;
  outline: none;
}

/* 右側工具鈕 */
.tb-action-btn {
  height: 29px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid rgba(196, 152, 76, 0.48);
  background: linear-gradient(180deg, rgba(64, 45, 28, 0.9), rgba(38, 26, 16, 0.92));
  color: #f3e2c0;
  font-size: 0.78rem;
  font-family: var(--font-ui);
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.16s ease, background 0.16s ease, transform 0.12s ease;
}
.tb-action-btn:hover,
.tb-action-btn.active {
  border-color: #f4d58d;
  background: linear-gradient(180deg, rgba(96, 66, 36, 0.95), rgba(58, 39, 22, 0.96));
  color: #fff6dc;
}
.tb-close-btn {
  border-color: rgba(212, 108, 86, 0.56);
  background: linear-gradient(180deg, rgba(92, 34, 26, 0.9), rgba(58, 20, 16, 0.92));
  color: #ffe2d8;
}
.tb-close-btn:hover {
  border-color: #f6a08d;
  background: linear-gradient(180deg, rgba(128, 44, 34, 0.96), rgba(82, 26, 20, 0.96));
}

/* 錯誤提示條 */
.qboard-error-toast {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 30;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 8px;
  background: linear-gradient(180deg, rgba(120, 28, 22, 0.96), rgba(82, 18, 14, 0.96));
  border: 1px solid #f09e86;
  color: #fff1e8;
  font-size: 0.84rem;
  font-family: var(--font-ui);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.55);
}
.list-error-banner {
  max-width: 1120px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 8px;
  background: linear-gradient(180deg, rgba(120, 28, 22, 0.96), rgba(82, 18, 14, 0.96));
  border: 1px solid #f09e86;
  color: #fff1e8;
  font-size: 0.84rem;
  font-family: var(--font-ui);
}
.toast-close {
  border: none;
  background: transparent;
  color: #ffd8ca;
  cursor: pointer;
  font-size: 0.9rem;
  padding: 0 2px;
}

/* ── 選中告示後的右側復古羊皮紙抽屜浮卡 ── */
.qboard-drawer {
  position: absolute;
  top: 18px;
  right: 18px;
  bottom: 18px;
  z-index: 16;
  pointer-events: auto;
  width: min(396px, calc(100vw - 32px));
  max-height: calc(100% - 36px);
  overflow: visible;
  border-radius: 10px;
  border: 2px solid var(--cat-border, #8a5a26);
  background:
    radial-gradient(ellipse at 18% 10%, rgba(255, 250, 236, 0.62) 0%, transparent 55%),
    radial-gradient(ellipse at 85% 95%, color-mix(in srgb, var(--cat-border, #8a5a26) 22%, transparent) 0%, transparent 60%),
    var(--paper-noise),
    linear-gradient(175deg, color-mix(in srgb, var(--cat-tint, #f2e4c4) 68%, #f8efda) 0%, color-mix(in srgb, var(--cat-tint, #e8d4a6) 82%, #dec592) 100%);
  box-shadow:
    inset 0 0 0 4px rgba(255, 248, 230, 0.42),
    inset 0 0 0 5.5px color-mix(in srgb, var(--cat-border, #8a5a26) 40%, transparent),
    0 20px 48px rgba(0, 0, 0, 0.68);
  color: var(--cat-ink, #2d1d10);
  display: flex;
  flex-direction: column;
}

.drawer-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 20px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.drawer-scroll::-webkit-scrollbar {
  width: 6px;
}
.drawer-scroll::-webkit-scrollbar-thumb {
  background: rgba(110, 74, 36, 0.45);
  border-radius: 999px;
}

/* 立體火漆蠟印 */
.drawer-wax-seal {
  position: absolute;
  top: -16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: radial-gradient(circle at 34% 30%, color-mix(in srgb, var(--cat-wax, #b91c1c) 72%, #fff0d8), var(--cat-wax, #b91c1c) 62%, rgba(28, 10, 6, 0.92) 100%);
  border: 2px solid rgba(255, 230, 185, 0.58);
  box-shadow:
    inset 0 2px 5px rgba(255, 240, 210, 0.42),
    0 5px 14px rgba(0, 0, 0, 0.52);
  display: grid;
  place-items: center;
  pointer-events: none;
}
.wax-inner {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px dashed rgba(255, 235, 195, 0.58);
  display: grid;
  place-items: center;
  font-size: 0.9rem;
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
}

.drawer-head-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.drawer-cat-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--cat-badge, #7c3f12);
  color: #fff6e0;
  font-size: 0.76rem;
  font-weight: 700;
  font-family: var(--font-ui);
}

.drawer-special-tag {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.73rem;
  font-weight: 700;
  font-family: var(--font-ui);
}
.tag-exam {
  background: #8c5a10;
  color: #fff3cc;
}
.tag-wb {
  background: #7c1622;
  color: #ffe3d8;
}

.pin-back-mini {
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--cat-border, #8a5a26) 60%, transparent);
  background: rgba(255, 248, 232, 0.72);
  color: var(--cat-ink, #332010);
  font-size: 0.75rem;
  font-weight: 700;
  font-family: var(--font-ui);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease;
}
.pin-back-mini:hover:not(:disabled) {
  background: rgba(255, 252, 242, 0.96);
}

/* 抽屜頂部：怪物剪影難度章 + 任務標題 */
.drawer-hero {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 12px;
  align-items: start;
  padding-bottom: 10px;
  border-bottom: 1px dashed color-mix(in srgb, var(--cat-border, #8a5a26) 45%, transparent);
}

.hero-monster-stamp {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.stamp-ring {
  width: 82px;
  height: 82px;
  border-radius: 50%;
  border: 2.5px solid #5c3a1e;
  background: radial-gradient(circle, rgba(255, 250, 236, 0.78), rgba(242, 226, 192, 0.45));
  box-shadow: inset 0 0 0 3px rgba(255, 248, 228, 0.55);
  display: grid;
  place-items: center;
  padding: 7px;
}

.monster-svg {
  width: 64px;
  height: 64px;
  display: block;
}

.stamp-rank-orb {
  position: absolute;
  top: -3px;
  right: 2px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  color: #fff4d6;
  font-weight: 800;
  font-size: 0.94rem;
  border: 2px solid #f8ecd0;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  display: grid;
  place-items: center;
}

.stamp-caption {
  text-align: center;
  line-height: 1.25;
}
.stamp-monster-name {
  font-weight: 700;
  font-size: 0.75rem;
}
.stamp-stars {
  font-size: 0.66rem;
  letter-spacing: -0.5px;
}
.stamp-danger {
  font-size: 0.7rem;
  font-family: var(--font-ui);
  opacity: 0.85;
}

.hero-info {
  min-width: 0;
  display: grid;
  gap: 6px;
}

.drawer-title {
  margin: 0;
  font-family: var(--font-story);
  font-size: 1.14rem;
  line-height: 1.35;
  color: var(--cat-ink, #2a180c);
}

.drawer-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.d-tag {
  padding: 1px 7px;
  border-radius: 4px;
  font-size: 0.72rem;
  font-family: var(--font-ui);
  background: rgba(88, 56, 26, 0.11);
  border: 1px solid rgba(88, 56, 26, 0.25);
  color: #462e19;
}
.d-tag-gold {
  background: rgba(188, 126, 22, 0.16);
  border-color: rgba(162, 102, 14, 0.45);
  color: #704108;
  font-weight: 700;
}

.drawer-status-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 0.77rem;
  font-family: var(--font-ui);
}

.st-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 0.73rem;
}
.st-open {
  background: rgba(34, 118, 62, 0.16);
  color: #1c5e32;
}
.st-active {
  background: rgba(29, 78, 216, 0.15);
  color: #1d448c;
}
.st-ready {
  background: rgba(185, 28, 28, 0.16);
  color: #9e1b1b;
}
.st-low {
  background: rgba(90, 74, 62, 0.18);
  color: #524237;
}

.deadline-note {
  color: #6f391f;
  font-weight: 700;
}

/* 內容分塊 */
.drawer-section {
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(255, 249, 236, 0.56);
  border: 1px solid color-mix(in srgb, var(--cat-border, #8a5a26) 32%, transparent);
  display: grid;
  gap: 6px;
}

.section-label {
  font-size: 0.77rem;
  font-weight: 700;
  font-family: var(--font-ui);
  color: var(--cat-border, #7a4b1e);
  letter-spacing: 0.04em;
}

.where-text {
  font-size: 0.86rem;
  line-height: 1.5;
  color: #362212;
}

.extra-hint {
  font-size: 0.76rem;
  line-height: 1.45;
  color: #6b4a2b;
  font-family: var(--font-ui);
}

.progress-wrap {
  margin-top: 2px;
  display: grid;
  gap: 4px;
}
.progress-head {
  display: flex;
  justify-content: space-between;
  font-size: 0.78rem;
  font-family: var(--font-ui);
  color: #4c331c;
}
.progress-track {
  height: 8px;
  border-radius: 999px;
  background: rgba(74, 48, 24, 0.16);
  overflow: hidden;
  border: 1px solid rgba(74, 48, 24, 0.22);
}
.progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #2b6cb0, #4a90d9);
  transition: width 0.28s ease;
}
.progress-fill.ready {
  background: linear-gradient(90deg, #c6861c, #e5b74a);
}

/* 獎勵清單卡 */
.reward-card {
  background:
    linear-gradient(180deg, rgba(255, 251, 239, 0.78), rgba(246, 234, 204, 0.64));
}

.reward-main-row,
.reward-sub-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}

.reward-k {
  font-size: 0.8rem;
  color: #614429;
  font-family: var(--font-ui);
}

.reward-v {
  font-size: 1rem;
  font-weight: 800;
  color: #7c4408;
}

.reward-bonus-inline {
  margin-left: 4px;
  font-size: 0.76rem;
  color: #a15206;
}

.reward-v-sub {
  font-size: 0.84rem;
  font-weight: 700;
  color: #5b3719;
}

.drawer-bonus-chips,
.lc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.bonus-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.74rem;
  font-weight: 700;
  font-family: var(--font-ui);
  border: 1px solid transparent;
}
.bonus-chip.tone-realm {
  background: rgba(30, 75, 143, 0.14);
  border-color: rgba(30, 75, 143, 0.45);
  color: #14366b;
}
.bonus-chip.tone-gold {
  background: rgba(161, 98, 7, 0.16);
  border-color: rgba(161, 98, 7, 0.48);
  color: #7a4504;
}
.bonus-chip.tone-merit {
  background: rgba(155, 34, 38, 0.14);
  border-color: rgba(155, 34, 38, 0.44);
  color: #7d191c;
}
.bonus-chip.tone-supply {
  background: rgba(47, 107, 60, 0.15);
  border-color: rgba(47, 107, 60, 0.44);
  color: #1c5228;
}
.bonus-chip.tone-curio {
  background: rgba(107, 33, 168, 0.14);
  border-color: rgba(107, 33, 168, 0.44);
  color: #511582;
}

.cat-desc-note {
  font-size: 0.74rem;
  color: #6b4e30;
  line-height: 1.4;
  border-top: 1px dotted rgba(108, 74, 38, 0.28);
  padding-top: 5px;
  font-family: var(--font-ui);
}

/* 抽屜操作區 */
.drawer-actions {
  margin-top: auto;
  display: grid;
  gap: 8px;
}

.disable-reason {
  padding: 7px 10px;
  border-radius: 6px;
  background: rgba(152, 42, 30, 0.12);
  border: 1px solid rgba(152, 42, 30, 0.36);
  color: #821d14;
  font-size: 0.78rem;
  font-family: var(--font-ui);
  line-height: 1.4;
}

.action-primary {
  width: 100%;
  padding: 11px 14px;
  border-radius: 8px;
  font-size: 0.95rem;
  font-weight: 800;
  font-family: var(--font-body);
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: transform 0.14s ease, filter 0.16s ease, box-shadow 0.16s ease;
}
.action-primary:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.07);
}
.action-primary:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.action-tear {
  background: linear-gradient(180deg, #b33824 0%, #7d1f14 100%);
  border: 1.5px solid #4c1109;
  color: #fff2d6;
  box-shadow: inset 0 1px 0 rgba(255, 224, 180, 0.32), 0 6px 14px rgba(84, 18, 10, 0.36);
}

.action-turnin {
  background: linear-gradient(180deg, #e0aa3e 0%, #a56c16 100%);
  border: 1.5px solid #6b4108;
  color: #241304;
  box-shadow: inset 0 1px 0 rgba(255, 245, 210, 0.58), 0 6px 16px rgba(132, 82, 12, 0.36);
}

.action-secondary {
  width: 100%;
  padding: 9px 12px;
  border-radius: 7px;
  background: linear-gradient(180deg, #fff8e6, #ebd6a6);
  border: 1px solid #9f793e;
  color: #3a230e;
  font-size: 0.86rem;
  font-weight: 700;
  font-family: var(--font-ui);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.action-secondary:hover:not(:disabled) {
  background: linear-gradient(180deg, #fffdf4, #f2e0b4);
  border-color: #7c5218;
}

.negotiated-done {
  text-align: center;
  font-size: 0.76rem;
  color: #5b432a;
  font-family: var(--font-ui);
}

.overdeliver-box {
  padding: 9px 10px;
  border-radius: 7px;
  background: rgba(255, 249, 232, 0.78);
  border: 1px solid rgba(176, 122, 36, 0.48);
  display: grid;
  gap: 6px;
}
.od-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.77rem;
  font-weight: 700;
  font-family: var(--font-ui);
  color: #5c3a14;
}
.od-range {
  font-weight: 500;
  color: #7a562d;
  font-size: 0.72rem;
}
.od-controls {
  display: flex;
  align-items: center;
  gap: 5px;
}
.od-preview {
  font-size: 0.77rem;
  font-family: var(--font-ui);
  color: #6c3e08;
}

.qty-step {
  width: 26px;
  height: 26px;
  border-radius: 5px;
  border: 1px solid #9f7a42;
  background: #fbf1d8;
  color: #3a2410;
  font-weight: 800;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.qty-step:hover {
  background: #f2dfa9;
}
.qty-input {
  width: 54px;
  height: 26px;
  text-align: center;
  border-radius: 5px;
  border: 1px solid #9f7a42;
  background: #fffcf4;
  color: #2b1a0c;
  font-weight: 700;
  font-size: 0.82rem;
}
.qty-input-lg {
  width: 66px;
}

.in-progress-banner {
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(30, 75, 143, 0.11);
  border: 1px solid rgba(30, 75, 143, 0.3);
  color: #193b6e;
  font-size: 0.8rem;
  font-family: var(--font-ui);
}

.abandon-zone {
  display: grid;
  gap: 6px;
}
.action-abandon {
  width: 100%;
  padding: 8px 12px;
  border-radius: 7px;
  border: 1px dashed rgba(155, 42, 30, 0.5);
  background: rgba(168, 52, 38, 0.08);
  color: #8c2418;
  font-size: 0.82rem;
  font-weight: 700;
  font-family: var(--font-ui);
  cursor: pointer;
}
.action-abandon:hover:not(:disabled) {
  background: rgba(168, 52, 38, 0.16);
}
.abandon-confirm-box {
  padding: 8px 10px;
  border-radius: 7px;
  background: rgba(168, 42, 30, 0.13);
  border: 1px solid rgba(168, 42, 30, 0.45);
  display: grid;
  gap: 7px;
}
.abandon-warn {
  font-size: 0.77rem;
  font-family: var(--font-ui);
  color: #7d1912;
  font-weight: 700;
}
.abandon-confirm-btns {
  display: flex;
  gap: 6px;
}
.abandon-confirm-btns > button {
  flex: 1;
}

.action-pinback {
  width: 100%;
  padding: 8px 12px;
  border-radius: 7px;
  border: 1px solid rgba(108, 76, 40, 0.42);
  background: rgba(78, 52, 26, 0.12);
  color: #422b16;
  font-size: 0.82rem;
  font-weight: 700;
  font-family: var(--font-ui);
  cursor: pointer;
}
.action-pinback:hover:not(:disabled) {
  background: rgba(78, 52, 26, 0.22);
}

/* ── 經典列表視圖 ── */
.qboard-list-stage {
  position: relative;
  z-index: 2;
  flex: 1;
  overflow-y: auto;
  padding: 16px 18px 28px;
  background:
    radial-gradient(ellipse at 50% 0%, rgba(124, 78, 34, 0.24) 0%, transparent 60%),
    repeating-linear-gradient(
      0deg,
      rgba(255, 224, 172, 0.015) 0px,
      rgba(255, 224, 172, 0.015) 2px,
      transparent 2px,
      transparent 44px
    ),
    linear-gradient(180deg, #21150d 0%, #150d08 100%);
}

.list-inner {
  max-width: 1120px;
  margin: 0 auto;
  display: grid;
  gap: 12px;
}

.list-subbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(34, 22, 14, 0.78);
  border: 1px solid rgba(196, 152, 76, 0.32);
  font-size: 0.8rem;
  font-family: var(--font-ui);
  color: #d6c19b;
}

.list-subbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.list-count {
  color: #f0d083;
  font-weight: 700;
}

.list-empty {
  padding: 28px 20px;
  border-radius: 8px;
  border: 1.5px solid #9f793e;
  text-align: center;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  font-size: 0.92rem;
}

.list-cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}

.list-low-toggle {
  display: flex;
  justify-content: center;
  padding: 4px 0;
}

.list-card {
  display: grid;
  grid-template-columns: 64px 1fr auto;
  gap: 14px;
  align-items: center;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1.5px solid color-mix(in srgb, var(--cat-border, #8a5a26) 65%, transparent);
  border-left: 7px solid var(--cat-border, #8a5a26);
  background:
    var(--paper-noise),
    linear-gradient(120deg, color-mix(in srgb, var(--cat-tint, #f2e4c4) 76%, #faf2df), color-mix(in srgb, var(--cat-tint, #e8d4a6) 86%, #e3cd9e));
  color: var(--cat-ink, #2d1d10);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.36);
}
.list-card.is-low {
  opacity: 0.72;
  filter: saturate(0.75);
}
.list-card.is-ready {
  box-shadow: 0 0 0 1.5px #d49a2a, 0 8px 22px rgba(0, 0, 0, 0.42);
}

.lc-stamp {
  position: relative;
  width: 58px;
  height: 58px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--cat-border, #8a5a26) 72%, transparent);
  background: rgba(255, 250, 238, 0.72);
  display: grid;
  place-items: center;
  padding: 5px;
}
.lc-monster-svg {
  width: 44px;
  height: 44px;
}
.lc-rank-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: #fff4d6;
  font-weight: 800;
  font-size: 0.75rem;
  border: 1.5px solid #f8ecd0;
  display: grid;
  place-items: center;
}

.lc-body {
  min-width: 0;
  display: grid;
  gap: 4px;
}

.lc-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.lc-cat-pill {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--cat-badge, #7c3f12);
  color: #fff6e0;
  font-size: 0.72rem;
  font-weight: 700;
  font-family: var(--font-ui);
}

.lc-tag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 0.72rem;
  font-family: var(--font-ui);
  background: rgba(74, 48, 22, 0.11);
  border: 1px solid rgba(74, 48, 22, 0.24);
  color: #472e18;
}
.lc-tag-wb {
  background: #7c1622;
  border-color: #4f0c14;
  color: #ffe3d8;
  font-weight: 700;
}
.lc-tag-exam {
  background: #8c5a10;
  border-color: #5d3807;
  color: #fff2cb;
  font-weight: 700;
}

.lc-status-ready {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(185, 28, 28, 0.16);
  color: #9e1b1b;
  font-size: 0.72rem;
  font-weight: 800;
  font-family: var(--font-ui);
}
.lc-status-active {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(29, 78, 216, 0.14);
  color: #1c448a;
  font-size: 0.72rem;
  font-weight: 700;
  font-family: var(--font-ui);
}
.lc-status-low {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(88, 74, 62, 0.18);
  color: #544337;
  font-size: 0.72rem;
  font-weight: 700;
  font-family: var(--font-ui);
}

.lc-title {
  font-family: var(--font-story);
  font-size: 1.02rem;
  font-weight: 700;
  color: var(--cat-ink, #2a180c);
}
.lc-giver-note {
  font-size: 0.8rem;
  font-family: var(--font-ui);
  font-weight: 500;
  color: #6b4e30;
}

.lc-meta {
  font-size: 0.8rem;
  font-family: var(--font-ui);
  color: #4f351e;
}
.lc-where {
  font-size: 0.76rem;
  font-family: var(--font-ui);
  color: #6b4d30;
}

.lc-actions {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  min-width: 146px;
}

.lc-qty-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.abandon-confirm-row {
  display: flex;
  gap: 4px;
}

/* ── 共用復古按鈕 ── */
.qb-btn {
  padding: 6px 11px;
  border-radius: 6px;
  border: 1px solid #9f793e;
  background: linear-gradient(180deg, #4b3622, #2f2114);
  color: #f4e4c4;
  font-size: 0.8rem;
  font-weight: 700;
  font-family: var(--font-ui);
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.15s ease, transform 0.12s ease;
}
.qb-btn:hover:not(:disabled) {
  filter: brightness(1.1);
}
.qb-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.qb-btn-sm {
  padding: 4px 9px;
  font-size: 0.76rem;
}
.qb-btn-xs {
  padding: 3px 8px;
  font-size: 0.73rem;
}
.qb-btn-gold {
  background: linear-gradient(180deg, #e5b75a, #ad771f);
  border-color: #70470b;
  color: #241405;
}
.qb-btn-crimson {
  background: linear-gradient(180deg, #b33824, #7d1f14);
  border-color: #4c1109;
  color: #fff2d6;
}
.qb-btn-danger {
  background: linear-gradient(180deg, #c53030, #8a1919);
  border-color: #5c0d0d;
  color: #fff1ed;
}
.qb-btn-parchment {
  background: linear-gradient(180deg, #fff8e6, #ebd6a6);
  border-color: #9f793e;
  color: #3a230e;
}
.qb-btn-ghost-dark {
  background: rgba(68, 46, 24, 0.12);
  border-color: rgba(102, 70, 36, 0.42);
  color: #462c14;
}

/* ── 七階 F～S 怪物輪廓難度圖鑑浮卡 ── */
.codex-backdrop {
  position: absolute;
  inset: 0;
  z-index: 26;
  background: rgba(10, 6, 3, 0.64);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 68px 18px 20px;
  overflow-y: auto;
}

.codex-card {
  width: min(880px, 100%);
  max-height: calc(100vh - 96px);
  overflow-y: auto;
  padding: 18px 20px 20px;
  border-radius: 10px;
  border: 2px solid #966e32;
  box-shadow:
    inset 0 0 0 4px rgba(255, 248, 228, 0.45),
    0 24px 60px rgba(0, 0, 0, 0.72);
  display: grid;
  gap: 14px;
}

.codex-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  border-bottom: 1px dashed rgba(126, 86, 40, 0.4);
  padding-bottom: 10px;
}

.codex-title {
  margin: 0;
  font-size: 1.12rem;
  color: #3a200c;
}
.codex-sub {
  margin: 4px 0 0;
  font-size: 0.82rem;
  font-family: var(--font-ui);
  color: #65472a;
}

.codex-close {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1.5px solid #8a3524;
  background: radial-gradient(circle at 35% 30%, #c84b36, #8f2216);
  color: #fff2db;
  font-weight: 800;
  cursor: pointer;
  flex-shrink: 0;
}

.codex-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}

.codex-item {
  padding: 10px 6px;
  border-radius: 8px;
  background: rgba(255, 249, 236, 0.72);
  border: 1px solid rgba(138, 96, 46, 0.34);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  text-align: center;
}
.codex-item.is-current {
  border: 2px solid #c6861c;
  background: rgba(255, 244, 210, 0.92);
  box-shadow: 0 0 12px rgba(214, 152, 42, 0.32);
}
.codex-item.is-locked {
  opacity: 0.72;
}

.codex-svg-wrap {
  position: relative;
  width: 68px;
  height: 68px;
  border-radius: 50%;
  border: 2px solid #5c3a1e;
  background: rgba(255, 252, 244, 0.82);
  display: grid;
  place-items: center;
  padding: 6px;
}

.codex-svg {
  width: 52px;
  height: 52px;
}

.codex-rank-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: #fff4d6;
  font-weight: 800;
  font-size: 0.8rem;
  border: 2px solid #f8ecd0;
  display: grid;
  place-items: center;
}

.codex-name {
  font-weight: 700;
  font-size: 0.8rem;
  margin-top: 2px;
}
.codex-stars {
  font-size: 0.65rem;
  letter-spacing: -0.5px;
}
.codex-meta-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 0.7rem;
  font-family: var(--font-ui);
}
.codex-danger {
  color: #5e4328;
  font-weight: 700;
}
.codex-mine {
  padding: 0 6px;
  border-radius: 999px;
  background: #b67616;
  color: #fff6dc;
  font-weight: 700;
}
.codex-ok {
  color: #266b38;
}
.codex-lock {
  color: #7c5848;
}

.codex-legend {
  border-top: 1px dashed rgba(126, 86, 40, 0.4);
  padding-top: 12px;
  display: grid;
  gap: 8px;
}
.legend-title {
  font-size: 0.86rem;
  font-weight: 700;
  color: #462810;
}
.legend-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
.legend-item {
  padding: 8px 9px;
  border-radius: 7px;
  border: 1.5px solid;
  display: grid;
  gap: 4px;
  align-content: start;
}
.legend-head {
  font-weight: 700;
  font-size: 0.8rem;
}
.legend-desc {
  font-size: 0.72rem;
  font-family: var(--font-ui);
  line-height: 1.4;
  opacity: 0.9;
}

/* ── 響應式適配（筆電窄屏與行動裝置） ── */
@media (max-width: 1180px) {
  .tb-select-group {
    display: none;
  }
}

@media (max-width: 920px) {
  .codex-grid {
    grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  }
  .legend-grid {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
  .qboard-drawer {
    top: auto;
    right: 12px;
    left: 12px;
    bottom: 12px;
    width: auto;
    max-height: 62vh;
  }
}

@media (max-width: 680px) {
  .qboard-topbar {
    padding: 6px 10px;
    gap: 6px;
  }
  .tb-city {
    font-size: 0.88rem;
  }
  .cat-label {
    display: none;
  }
  .list-card {
    grid-template-columns: 52px 1fr;
  }
  .lc-actions {
    grid-column: 1 / -1;
    flex-direction: row;
    flex-wrap: wrap;
    min-width: 0;
  }
  .stage-hint {
    font-size: 0.72rem;
    padding: 5px 9px;
  }
}
</style>

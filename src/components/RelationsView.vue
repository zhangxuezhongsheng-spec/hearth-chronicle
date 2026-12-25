<script setup lang="ts">
// 人際關係與冒險記憶總覽：
// 1. 🕸️ 羈絆星圖（預設主視圖）：左 1fr 互動羊皮紙星軌畫布 ＋ 右 360px 可展開「羈絆檔案卷軸」
// 2. 📜 羈絆名冊：精緻中古羊皮紙人物卡片網格（依圈層、堅硬程度、轉變優先排序，支援一鍵星圖定位）
// 3. 📖 冒險記憶：完整記憶篩選（含記憶標籤、永不磨滅、已淡忘切換）與手動補記
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import {
  BOND_MEMORY_TAG_META,
  BOND_TIER_META,
  BOND_TYPE_META,
  buildBondGraphData,
  classifyMemoryTag,
  ensureAllBondStates,
  ensureBondState,
  listNpcBondMemories,
  solidityTier,
  type BondMemoryTag,
  type BondTypeMeta,
  type RelationshipBondState,
} from '@/engine/bondWeb'
import type { CharOutfitContext } from '@/engine/charOutfits'
import { isLover, isSpouse } from '@/engine/campEvents'
import { hasStoryConfession } from '@/engine/storyRomance'
import { locationById, locationName } from '@/engine/data'
import { awayCompanions, awayLabel } from '@/engine/away'
import { isFollowed, newsOf } from '@/engine/npcLife'
import { NOBLE_RANK_LABEL } from '@/engine/npcProfessions'
import { npcRecord, npcTitle } from '@/engine/npcs'
import { resolvePoolPortrait } from '@/engine/portraitPool'
import { whereaboutsOf } from '@/engine/population'
import { textHas } from '@/engine/script'
import { nameOf as npcName, type Memory, type Relationship } from '@/engine/social'
import { formatTime } from '@/engine/state'
import { allyPlacements } from '@/engine/story'
import { playBondSelect, playBondSever, playBondTransitionChime } from '@/fx/bondWebSfx'
import { useGame } from '@/stores/game'
import { portraitKey, resolveBuiltinPortrait, usePortraits } from '@/stores/portraits'
import { useSettings } from '@/stores/settings'
import MemoryList from './MemoryList.vue'
import NameTag from './NameTag.vue'
import RelationDetail, { type DetailTab } from './RelationDetail.vue'
import RelationshipWebCanvas, {
  type BondWebGroup,
  type WebNodeInput,
  type WebPeerEdgeInput,
} from './social/RelationshipWebCanvas.vue'
import { isMobile } from './mobile/mobile'
import Avatar from './ui/Avatar.vue'
import GameIcon from './ui/GameIcon.vue'
import Hint from './ui/Hint.vue'

type MainView = 'web' | 'roster' | 'memories'
type RosterGroup = BondWebGroup | 'casual'
type RosterSort = 'recent' | 'solidity' | 'transition' | 'name'

const game = useGame()
const settings = useSettings()
const portraits = usePortraits()

const s = computed(() => game.state!)
const activeView = ref<MainView>('web')

// 進入視圖與認識人數變化時，確保所有羈絆狀態已同步
function syncBondsNow() {
  if (game.state) ensureAllBondStates(game.state)
}
onMounted(() => {
  if (game.state) game.syncAllBonds()
})
watch(() => Object.keys(game.state?.relationships ?? {}).length, syncBondsNow, { immediate: true })

// 所在位置（與地圖擺人同一套邏輯）
const awayById = computed(() => new Map(awayCompanions(s.value).map((a) => [a.id, a])))
const allies = computed(() => allyPlacements(s.value))
function whereNow(id: string): string {
  if (s.value.party.some((m) => m.id === id)) return '在隊伍裡'
  const a = awayById.value.get(id)
  if (a) {
    return `${a.master ? '主人留在' : a.place.kind === 'home' ? '留在' : '寄放在'}${awayLabel(a.place)}${a.days ? `（${a.days} 天）` : ''}`
  }
  return whereaboutsOf(s.value, id, allies.value)
}

const rels = computed(() => Object.values(s.value.relationships ?? {}))
const pcMember = computed(() => s.value.party.find((m) => m.isPlayer))
const pcId = computed(() => pcMember.value?.id ?? 'pc')
const pcName = computed(() => pcMember.value?.name ?? '主角')
const nameOf = (id: string) => npcName(s.value, id)

// 預載入主角與所有認識 NPC 的自訂頭像（供星圖 SVG 顯示）
watch(
  () => [pcId.value, ...rels.value.map((r) => r.id)],
  (ids) => {
    if (!game.state) return
    for (const id of ids) {
      const k = portraitKey(game.state, id)
      if (k && !portraits.urls[k]) void portraits.load(k)
    }
  },
  { immediate: true },
)

function avatarUrlOf(id: string): string | undefined {
  const state = s.value
  const k = portraitKey(state, id)
  const customOrBuiltin = portraits.records[k]
    ? portraits.urls[k] ?? undefined
    : resolveBuiltinPortrait(id, {
        state: state as unknown as CharOutfitContext['state'],
        area: game.area,
      }) ?? portraits.urls[k] ?? undefined
  if (customOrBuiltin) return customOrBuiltin
  return resolvePoolPortrait(state, id)?.avatar
}

const pcAvatarUrl = computed(() => avatarUrlOf(pcId.value))

function titleOf(id: string): string {
  const m = s.value.party.find((x) => x.id === id)
  if (m) return `Lv.${m.level}`
  const rec = npcRecord(s.value, id)
  return rec ? `${npcTitle(rec)}${rec.kind === 'adventurer' ? ` Lv.${rec.level}` : ''}` : ''
}

function nobleInfoOf(id: string): { isNoble: boolean; label?: string } {
  const rec = npcRecord(s.value, id)
  if (!rec) return { isNoble: false }
  if (rec.nobleRank) return { isNoble: true, label: NOBLE_RANK_LABEL[rec.nobleRank] }
  if (rec.profession === 'noble' || rec.tags?.some((t) => t === 'noble' || t === 'royal')) {
    return { isNoble: true, label: '貴族' }
  }
  return { isNoble: false }
}

const inParty = (id: string) => s.value.party.some((m) => m.id === id)
const followed = (id: string) => isFollowed(s.value, id)
const pairable = (id: string) => !!s.value.npcLife?.pairs?.includes(id)
function newNews(id: string): number {
  const seen = s.value.relationships?.[id]?.lastSeen?.time.day ?? 0
  return newsOf(s.value, id).filter((n) => n.day >= seen).length
}
const suggestions = computed(() => s.value.suggestions ?? [])
const suggestionFor = (id: string) => suggestions.value.some((x) => x.npc === id)

function bondOf(r: Relationship): RelationshipBondState {
  return r.bond ?? ensureBondState(s.value, r.id)!
}

// ---- 二級完整人物檔案彈窗 ----
const openId = ref<string | null>(null)
const openTab = ref<DetailTab>('info')

function openDetail(id: string, tab: DetailTab = 'info') {
  openTab.value = tab
  openId.value = id
}

function openFirstSuggestion() {
  const first = suggestions.value[0]
  if (!first) return
  openDetail(first.npc, 'info')
}

// ---- 視圖 A：🕸️ 羈絆星圖 ----
const activeGroup = ref<BondWebGroup>('all')
const selectedWebId = ref<string | null>(null)
const webQuery = ref('')
const drawerRef = ref<HTMLElement | null>(null)

const graphData = computed(() => buildBondGraphData(s.value))

const webNodes = computed<WebNodeInput[]>(() =>
  graphData.value.nodes.map((n) => {
    const noble = nobleInfoOf(n.id)
    const bond = n.relationship.bond ?? ensureBondState(s.value, n.id)!
    return {
      id: n.id,
      name: n.name,
      title: titleOf(n.id),
      where: whereNow(n.id),
      avatarUrl: avatarUrlOf(n.id),
      initial: [...n.name][0] ?? '?',
      bond,
      inParty: n.inParty,
      isNoble: noble.isNoble,
      nobleLabel: noble.label,
      hasAiSuggestion: suggestionFor(n.id),
      memoryCount: n.memoryCount,
      indelibleCount: n.indelibleCount,
    }
  }),
)

const webPeerEdges = computed<WebPeerEdgeInput[]>(() =>
  graphData.value.secondaryEdges.map((e) => ({
    from: e.from,
    to: e.to,
    label: e.label,
  })),
)

function matchesGroup(node: WebNodeInput, group: BondWebGroup): boolean {
  if (group === 'all') return true
  if (group === 'transitioning') return !!node.bond.transition
  const meta = BOND_TYPE_META[node.bond.type]
  if (group === 'noble') return meta.group === 'noble' || !!node.isNoble
  return meta.group === group
}

const WEB_GROUP_FILTERS: ReadonlyArray<{
  id: BondWebGroup
  label: string
  tone?: 'gold' | 'rose' | 'danger'
}> = [
  { id: 'all', label: '全部' },
  { id: 'intimate', label: '💕 親密與摯友' },
  { id: 'comrade', label: '⚔️ 並肩戰友' },
  { id: 'noble', label: '👑 貴族與賞識' },
  { id: 'commerce', label: '🪙 商業與家務' },
  { id: 'hostile', label: '⚡ 宿怨與仇敵', tone: 'danger' },
  { id: 'transitioning', label: '🔄 轉變進行中', tone: 'gold' },
]

const webGroupCounts = computed<Record<BondWebGroup, number>>(() => {
  const counts: Record<BondWebGroup, number> = {
    all: webNodes.value.length,
    intimate: 0,
    comrade: 0,
    noble: 0,
    commerce: 0,
    hostile: 0,
    transitioning: 0,
  }
  for (const n of webNodes.value) {
    if (matchesGroup(n, 'intimate')) counts.intimate++
    if (matchesGroup(n, 'comrade')) counts.comrade++
    if (matchesGroup(n, 'noble')) counts.noble++
    if (matchesGroup(n, 'commerce')) counts.commerce++
    if (matchesGroup(n, 'hostile')) counts.hostile++
    if (matchesGroup(n, 'transitioning')) counts.transitioning++
  }
  return counts
})

const awaitingCeremonyCount = computed(() => graphData.value.awaitingCeremonyIds.length)

// 星圖快速檢索：依名字或別名匹配
const webSearchMatches = computed(() => {
  const q = webQuery.value.trim()
  if (!q) return []
  return webNodes.value
    .filter((n) => {
      const rel = s.value.relationships?.[n.id]
      return textHas(n.name, q) || (rel?.aliases ?? []).some((a) => textHas(a, q))
    })
    .slice(0, 6)
})

function focusNodeOnWeb(id: string) {
  activeView.value = 'web'
  const target = webNodes.value.find((n) => n.id === id)
  if (target && activeGroup.value !== 'all' && !matchesGroup(target, activeGroup.value)) {
    activeGroup.value = 'all'
  }
  selectedWebId.value = id
  webQuery.value = ''
  playBondSelect(0)
  if (isMobile.value) {
    void nextTick(() => drawerRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
}

function pickFirstWebMatch() {
  const first = webSearchMatches.value[0]
  if (first) focusNodeOnWeb(first.id)
}

function onWebSelect(id: string | null) {
  selectedWebId.value = id
  if (id && isMobile.value) {
    void nextTick(() => drawerRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
}

// 右側「羈絆檔案卷軸」選中對象資料
const selectedRel = computed(() => (selectedWebId.value ? s.value.relationships?.[selectedWebId.value] ?? null : null))
const selectedBond = computed(() => (selectedRel.value ? bondOf(selectedRel.value) : null))
const selectedMeta = computed<BondTypeMeta | null>(() =>
  selectedBond.value ? BOND_TYPE_META[selectedBond.value.type] : null,
)
const selectedTier = computed(() => (selectedBond.value ? solidityTier(selectedBond.value.solidity) : null))
const selectedNoble = computed(() => (selectedRel.value ? nobleInfoOf(selectedRel.value.id) : { isNoble: false }))
const selectedPastBonds = computed<BondTypeMeta[]>(() => {
  if (!selectedBond.value) return []
  return selectedBond.value.pastBonds
    .filter((bt) => bt !== selectedBond.value!.type)
    .map((bt) => BOND_TYPE_META[bt])
})

const selectedTransition = computed(() => {
  const b = selectedBond.value
  const tr = b?.transition
  if (!b || !tr) return null
  const fromMeta = BOND_TYPE_META[tr.from] ?? BOND_TYPE_META[b.type]
  const toMeta = BOND_TYPE_META[tr.to]
  const pct = tr.awaitingCeremony
    ? 100
    : Math.max(0, Math.min(100, Math.round((tr.progress / Math.max(1, tr.required)) * 100)))
  return {
    tr,
    fromMeta,
    toMeta,
    pct,
    awaitingCeremony: !!tr.awaitingCeremony,
  }
})

const selectedTimelineAll = computed(() =>
  selectedRel.value ? listNpcBondMemories(s.value, selectedRel.value.id) : [],
)
const selectedTimelinePreview = computed(() => selectedTimelineAll.value.slice(0, 8))

function shieldNote(b: RelationshipBondState): string {
  const lv = solidityTier(b.solidity).level
  if (b.type === 'enemy' || b.type === 'rival') {
    if (lv >= 5) return '積怨極深，非尋常言語與小恩小惠所能動搖'
    if (lv >= 4) return '芥蒂深植心底，逢面必起鋒芒'
    if (lv >= 3) return '怨隙已然成形，須防對方伺機報復'
    if (lv >= 2) return '裂痕初現，若再度冒犯將徹底反目'
    return '初生嫌隙，誠心彌補尚有轉圜餘地'
  }
  if (lv >= 5) return '抗磨滅護盾極強：日常磕絆大幅減免，重度背叛亦留最後餘地'
  if (lv >= 4) return '抗磨滅護盾強固：日常摩擦幾乎難以撼動彼此信賴'
  if (lv >= 3) return '具穩定護持：偶有磕絆不致輕易失和，共同記憶永不淡化'
  if (lv >= 2) return '初具韌性：持續並肩與交心將逐步鍛鑄為牢不可破的羈絆'
  return '尚屬初萌：久不往來時，淺層日常記憶容易隨時間流逝而淡化'
}

function canConfessTo(id: string): boolean {
  if (hasStoryConfession(id)) return false
  const rel = s.value.relationships?.[id]
  const b = rel ? bondOf(rel) : null
  if (!b?.transition?.awaitingCeremony || b.transition.to !== 'lover') return false
  if (isLover(s.value, id) || isSpouse(s.value, id)) return false
  const stored = s.value.npcs?.[id]
  if (stored?.dead || stored?.hostile) return false
  if (b.type === 'enemy' || b.type === 'rival') return false
  const mem = s.value.party.find((m) => m.id === id && !m.isPlayer)
  if (mem && (mem.bond === 'slave' || mem.bond === 'captive' || mem.bond === 'guest')) return false
  return true
}

const aiRefiningId = ref<string | null>(null)
async function refineSelectedWithAi(id: string) {
  if (aiRefiningId.value) return
  aiRefiningId.value = id
  try {
    const res = await game.refineBondWithAi(id)
    if (res.ok) playBondTransitionChime(0)
  } finally {
    aiRefiningId.value = null
  }
}

function confirmConfession(id: string, name: string) {
  if (!canConfessTo(id)) return
  if (!confirm(`要向「${name}」當面表白心意、正式定情成為戀人嗎？`)) return
  if (game.confirmBondConfession(id)) {
    playBondTransitionChime(0)
  }
}

function cancelTransition(id: string, name: string, toLabel: string) {
  if (
    !confirm(
      `確定要與「${name}」保持現有分寸，中止正走向「${toLabel}」的關係轉變嗎？\n（已累積的此次轉變進度將歸零，日後仍可透過新的共同經歷重新萌生羈絆）`,
    )
  ) {
    return
  }
  game.cancelBondTransition(id)
  playBondSever(0)
}

function togglePinMemory(m: Memory) {
  if (m.faded) {
    game.editMemory(m.id, { pinned: true, faded: false })
  } else {
    game.editMemory(m.id, { pinned: !m.pinned })
  }
}

// ---- 視圖 B：📜 羈絆名冊 ----
const rosterQuery = ref('')
const rosterGroup = ref<RosterGroup>('all')
const rosterSort = ref<RosterSort>('recent')

const seenAt = (r: Relationship) => {
  const t = r.lastSeen?.time ?? r.firstMet?.time
  return t ? t.day * 1440 + (t.hour ?? 0) * 60 + (t.minute ?? 0) : 0
}

function matchesRosterGroup(r: Relationship, group: RosterGroup): boolean {
  if (group === 'all') return true
  const b = bondOf(r)
  if (group === 'transitioning') return !!b.transition
  const meta = BOND_TYPE_META[b.type]
  if (group === 'noble') return meta.group === 'noble' || nobleInfoOf(r.id).isNoble
  return meta.group === group
}

function transitionPriority(r: Relationship): number {
  const tr = bondOf(r).transition
  if (!tr) return 0
  if (tr.awaitingCeremony) return 200
  return 50 + Math.round((tr.progress / Math.max(1, tr.required)) * 100)
}

const rosterRels = computed(() => {
  const q = rosterQuery.value.trim()
  const list = rels.value.filter(
    (r) =>
      (!q || textHas(r.name, q) || (r.aliases ?? []).some((a) => textHas(a, q))) &&
      matchesRosterGroup(r, rosterGroup.value),
  )
  const cmp =
    rosterSort.value === 'solidity'
      ? (a: Relationship, b: Relationship) => bondOf(b).solidity - bondOf(a).solidity || seenAt(b) - seenAt(a)
      : rosterSort.value === 'transition'
        ? (a: Relationship, b: Relationship) =>
            transitionPriority(b) - transitionPriority(a) || bondOf(b).solidity - bondOf(a).solidity
        : rosterSort.value === 'name'
          ? (a: Relationship, b: Relationship) => a.name.localeCompare(b.name, 'zh-Hant')
          : (a: Relationship, b: Relationship) => seenAt(b) - seenAt(a)

  // 有 AI 提議或等待定情儀式者適度靠前
  return list.sort((a, b) => Number(suggestionFor(b.id)) - Number(suggestionFor(a.id)) || cmp(a, b))
})

function rosterTransitionMeta(r: Relationship) {
  const b = bondOf(r)
  const tr = b.transition
  if (!tr) return null
  const fromMeta = BOND_TYPE_META[tr.from] ?? BOND_TYPE_META[b.type]
  const toMeta = BOND_TYPE_META[tr.to]
  const pct = tr.awaitingCeremony
    ? 100
    : Math.max(0, Math.min(100, Math.round((tr.progress / Math.max(1, tr.required)) * 100)))
  return { fromMeta, toMeta, pct, awaitingCeremony: !!tr.awaitingCeremony }
}

// 供 RelationDetail ‹ › 切換的人物順序
const detailIds = computed(() =>
  activeView.value === 'roster' ? rosterRels.value.map((r) => r.id) : webNodes.value.map((n) => n.id),
)

// ---- 視圖 C：📖 冒險記憶 ----
const filterPerson = ref('')
const filterLocation = ref('')
const filterLevel = ref<'all' | 'important' | 'unforgettable' | 'pinned'>('all')
const filterBondTag = ref<'' | BondMemoryTag>('')
const onlyIndelible = ref(false)
const showFaded = ref(true)
const memQuery = ref('')

const allMemories = computed(() => s.value.memories ?? [])
const mergedCount = computed(() => allMemories.value.reduce((n, m) => n + (m.merged ?? 0), 0))
const pinnedCount = computed(() => allMemories.value.filter((m) => m.pinned).length)
const indelibleCount = computed(
  () => allMemories.value.filter((m) => !m.faded && (m.indelible || m.importance >= 3 || m.pinned)).length,
)
const fadedCount = computed(() => allMemories.value.filter((m) => !!m.faded).length)

const BOND_TAG_OPTIONS = Object.entries(BOND_MEMORY_TAG_META) as Array<
  [BondMemoryTag, (typeof BOND_MEMORY_TAG_META)[BondMemoryTag]]
>

const filterKey = computed(() =>
  [
    filterPerson.value,
    filterLocation.value,
    filterLevel.value,
    filterBondTag.value,
    onlyIndelible.value ? 'ind' : '',
    showFaded.value ? 'fade' : '',
    memQuery.value,
  ].join('|'),
)

const memories = computed(() => {
  const q = memQuery.value.trim()
  return [...allMemories.value]
    .filter((m) => (showFaded.value ? true : !m.faded))
    .filter((m) => (!onlyIndelible.value ? true : !m.faded && (!!m.indelible || m.importance >= 3 || !!m.pinned)))
    .filter((m) => !filterBondTag.value || (m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag) === filterBondTag.value)
    .filter((m) => !filterPerson.value || m.participants.includes(filterPerson.value))
    .filter((m) => !filterLocation.value || m.location === filterLocation.value)
    .filter(
      (m) =>
        filterLevel.value === 'all' ||
        (filterLevel.value === 'important'
          ? m.importance >= 2
          : filterLevel.value === 'unforgettable'
            ? m.importance === 3
            : !!m.pinned),
    )
    .filter(
      (m) =>
        !q ||
        textHas(m.summary, q) ||
        textHas(m.scene, q) ||
        m.participants.some((id) => textHas(nameOf(id), q)),
    )
    .reverse()
})

const memoryLocations = computed(() => [...new Set(allMemories.value.map((m) => m.location))])

const newMemory = reactive({
  summary: '',
  participants: [] as string[],
  importance: 2 as Memory['importance'],
})
function addMemory() {
  if (!newMemory.summary.trim()) return
  game.addMemory(
    {
      time: { ...s.value.time },
      location: s.value.location,
      participants: ['pc', ...newMemory.participants],
      summary: newMemory.summary.trim(),
      importance: newMemory.importance,
    },
    { allowBetrayal: false },
  )
  newMemory.summary = ''
  newMemory.participants = []
}
</script>

<template>
  <div class="rel-shell" :class="{ mobile: isMobile }">
    <!-- 頂部精緻燙金三視圖切換欄 -->
    <header class="gilded-topbar">
      <nav class="view-tabs" role="tablist" aria-label="羈絆與記憶視圖">
        <button
          role="tab"
          :aria-selected="activeView === 'web'"
          class="view-tab"
          :class="{ active: activeView === 'web' }"
          @click="activeView = 'web'"
        >
          <span class="vt-ic">🕸️</span>
          <span class="vt-lbl">羈絆星圖</span>
          <span class="vt-count">{{ rels.length }}</span>
          <span v-if="awaitingCeremonyCount" class="vt-ceremony-dot" :title="`${awaitingCeremonyCount} 位心意已滿待定情`" />
        </button>

        <button
          role="tab"
          :aria-selected="activeView === 'roster'"
          class="view-tab"
          :class="{ active: activeView === 'roster' }"
          @click="activeView = 'roster'"
        >
          <span class="vt-ic">📜</span>
          <span class="vt-lbl">羈絆名冊</span>
          <span class="vt-count">{{ rels.length }}</span>
        </button>

        <button
          role="tab"
          :aria-selected="activeView === 'memories'"
          class="view-tab"
          :class="{ active: activeView === 'memories' }"
          @click="activeView = 'memories'"
        >
          <span class="vt-ic">📖</span>
          <span class="vt-lbl">冒險記憶</span>
          <span class="vt-count">{{ allMemories.length }}</span>
          <span v-if="!isMobile && indelibleCount" class="vt-sub-pill gold" title="永不磨滅記憶數">
            🔒 {{ indelibleCount }}
          </span>
          <span v-if="!isMobile && fadedCount" class="vt-sub-pill muted" title="已淡忘記憶數">
            🌫️ {{ fadedCount }}
          </span>
        </button>
      </nav>

      <!-- 若有待採用的 AI 關係提議：優雅的金色小鈴鐺提示條 -->
      <button
        v-if="suggestions.length"
        class="ai-bell-strip"
        :title="`AI 提議更新 ${suggestions.length} 位的「與${pcName}的關係」，點此立即檢視採用`"
        @click="openFirstSuggestion"
      >
        <span class="bell-ic" aria-hidden="true">🔔</span>
        <span>AI 提議更新 <b>{{ suggestions.length }}</b> 位關係</span>
        <span class="bell-go">檢視 ›</span>
      </button>
    </header>

    <!-- ====================================================== -->
    <!-- 視圖 A：🕸️ 羈絆星圖（左 1fr 沉浸星圖 ＋ 右 360px 檔案卷軸） -->
    <!-- ====================================================== -->
    <section v-if="activeView === 'web'" class="view-web">
      <!-- 關係圈層聚光篩選膠囊 ＋ 名字快速檢索 -->
      <div class="web-filter-bar">
        <div class="capsule-row" role="group" aria-label="關係圈層聚光篩選">
          <button
            v-for="g in WEB_GROUP_FILTERS"
            :key="g.id"
            class="capsule-btn"
            :class="[
              { active: activeGroup === g.id, empty: g.id !== 'all' && webGroupCounts[g.id] === 0 },
              g.tone ? `tone-${g.tone}` : '',
            ]"
            @click="activeGroup = g.id"
          >
            <span>{{ g.label }}</span>
            <span
              class="cap-badge"
              :class="{
                crimson: g.id === 'hostile' && webGroupCounts.hostile > 0,
                golden: g.id === 'transitioning' && webGroupCounts.transitioning > 0,
              }"
            >{{ webGroupCounts[g.id] }}</span>
          </button>
        </div>

        <div class="web-search-wrap">
          <div class="search-box">
            <GameIcon name="search" :size="13" class="search-ic" />
            <input
              v-model="webQuery"
              type="search"
              class="small web-search-input"
              placeholder="快速定位人物…"
              aria-label="在星圖中快速檢索名字"
              @keydown.enter.prevent="pickFirstWebMatch"
            />
          </div>
          <div v-if="webQuery.trim() && webSearchMatches.length" class="search-popover">
            <button
              v-for="m in webSearchMatches"
              :key="m.id"
              class="search-hit"
              @click="focusNodeOnWeb(m.id)"
            >
              <Avatar :id="m.id" :size="24" />
              <span class="hit-name">{{ m.name }}</span>
              <span class="hit-bond" :style="{ '--hc': BOND_TYPE_META[m.bond.type].color }">
                {{ BOND_TYPE_META[m.bond.type].icon }} {{ BOND_TYPE_META[m.bond.type].shortLabel }}
              </span>
            </button>
          </div>
          <div v-else-if="webQuery.trim()" class="search-popover empty-hit small muted">
            星圖中找不到符合「{{ webQuery.trim() }}」的人物
          </div>
        </div>
      </div>

      <!-- 主體：左星圖 ＋ 右可展開羈絆檔案卷軸 -->
      <div class="web-stage-grid" :class="{ 'has-drawer': !!selectedRel }">
        <div class="web-canvas-wrap">
          <RelationshipWebCanvas
            :pc-name="pcName"
            :pc-avatar-url="pcAvatarUrl"
            :nodes="webNodes"
            :peer-edges="webPeerEdges"
            :selected-id="selectedWebId"
            :active-group="activeGroup"
            :show-peer-edges="true"
            @select="onWebSelect"
            @double-click-node="(id) => openDetail(id, 'info')"
          />
        </div>

        <!-- 右側 360px 羈絆檔案卷軸 -->
        <transition name="scroll-drawer">
          <aside
            v-if="selectedRel && selectedBond && selectedMeta && selectedTier"
            ref="drawerRef"
            class="bond-drawer"
            aria-label="羈絆檔案卷軸"
          >
            <div class="scroll-ornament top" aria-hidden="true">
              <span>✦</span><i /><span>羈絆檔案卷軸</span><i /><span>✦</span>
            </div>

            <!-- 卷軸頭部：頭像 ＋ 名字 ＋ 身分/貴族 ＋ 所在 ＋ 打開完整檔案 -->
            <div class="drawer-head">
              <Avatar :id="selectedRel.id" :size="54" />
              <div class="drawer-ident">
                <div class="drawer-name-row">
                  <NameTag :id="selectedRel.id" />
                  <span v-if="selectedNoble.isNoble" class="mini-noble">👑 {{ selectedNoble.label }}</span>
                </div>
                <div v-if="titleOf(selectedRel.id)" class="drawer-sub small muted">
                  {{ titleOf(selectedRel.id) }}
                </div>
                <div class="drawer-where small muted" :title="whereNow(selectedRel.id)">
                  <GameIcon name="pin" :size="11" /> {{ whereNow(selectedRel.id) }}
                </div>
                <div class="drawer-flags">
                  <span v-if="inParty(selectedRel.id)" class="flag-chip party">⚔️ 隨隊</span>
                  <span v-if="settings.npcLife && followed(selectedRel.id)" class="flag-chip">⭐ 已關注</span>
                  <span v-if="settings.npcLife && newNews(selectedRel.id)" class="flag-chip">
                    近況 {{ newNews(selectedRel.id) }}
                  </span>
                  <span v-if="suggestionFor(selectedRel.id)" class="flag-chip ai">✨ AI 提議</span>
                </div>
              </div>
              <button
                class="drawer-close ghost"
                title="收合卷軸"
                aria-label="收合羈絆檔案卷軸"
                @click="selectedWebId = null"
              >✕</button>
            </div>

            <button class="open-profile-btn" @click="openDetail(selectedRel.id, 'info')">
              📖 打開完整人物檔案
            </button>

            <!-- 對方眼中的你：關係大徽章卡片 -->
            <section
              class="drawer-bond-card"
              :style="{ '--bond-c': selectedMeta.color, '--bond-glow': selectedMeta.glowColor }"
            >
              <div class="dbc-label">對方眼中的你</div>
              <div class="dbc-hero">
                <span class="bond-medallion" :title="`${selectedMeta.tier >= 0 ? `${BOND_TIER_META[selectedMeta.tier].label}｜` : ''}${selectedMeta.desc}`">
                  <span class="bm-ic">{{ selectedMeta.icon }}</span>
                  <span>{{ selectedMeta.label }}<template v-if="selectedMeta.tier >= 0"> · {{ BOND_TIER_META[selectedMeta.tier].shortLabel }}</template></span>
                </span>
                <span v-if="selectedBond.causeTag" class="dbc-cause">「{{ selectedBond.causeTag }}」</span>
              </div>
              <p class="dbc-desc">{{ selectedMeta.desc }}</p>

              <!-- 堅硬程度 5 格銘刻條 -->
              <div class="dbc-solidity" :title="`${selectedTier.label}：${selectedTier.desc}`">
                <div class="dbc-sol-head">
                  <span class="sol-k">堅硬程度</span>
                  <b class="sol-v">{{ selectedTier.label }}</b>
                </div>
                <div
                  class="engraved-bar"
                  role="img"
                  :aria-label="`堅硬程度：${selectedTier.label}（5 格中佔 ${selectedTier.level} 格）`"
                >
                  <i v-for="n in 5" :key="n" class="seg" :class="{ on: n <= selectedTier.level }" />
                </div>
                <div class="dbc-shield">🛡️ {{ shieldNote(selectedBond) }}</div>
              </div>

              <!-- 過往淵源印記 -->
              <div v-if="selectedPastBonds.length" class="dbc-past">
                <span class="past-k">過往淵源</span>
                <span
                  v-for="pm in selectedPastBonds"
                  :key="pm.id"
                  class="past-chip"
                  :style="{ '--pm-c': pm.color }"
                >{{ pm.icon }} {{ pm.label }}</span>
              </div>
            </section>

            <!-- 關係轉變鎖定卡 -->
            <section
              v-if="selectedTransition"
              class="drawer-tr-card"
              :class="{ ceremony: selectedTransition.awaitingCeremony }"
              :style="{
                '--from-c': selectedTransition.fromMeta.color,
                '--to-c': selectedTransition.toMeta.color,
              }"
            >
              <div class="dtr-head">
                <span class="dtr-route">
                  <span class="dtr-pill">{{ selectedTransition.fromMeta.icon }} {{ selectedTransition.fromMeta.shortLabel }}</span>
                  <span class="dtr-arr">──▶</span>
                  <span class="dtr-pill to">{{ selectedTransition.toMeta.icon }} {{ selectedTransition.toMeta.shortLabel }}</span>
                </span>
                <span class="dtr-pct">{{ selectedTransition.pct }}%</span>
              </div>

              <div class="dtr-bar" role="progressbar" :aria-valuenow="selectedTransition.pct" aria-valuemin="0" aria-valuemax="100">
                <div class="dtr-fill fx-loop" :style="{ width: `${selectedTransition.pct}%` }" />
              </div>

              <p class="dtr-lock">
                🔒 轉變方向已鎖定（完成前不會分叉至其他正面關係；若遭遇重大背叛則直接崩斷）
              </p>
              <p class="dtr-hint">✦ {{ selectedTransition.toMeta.advanceHint }}</p>

              <!-- 戀人 100% 等待儀式：浪漫玫瑰金橫幅 -->
              <div v-if="selectedTransition.awaitingCeremony" class="dtr-ceremony">
                <div class="dtr-ceremony-msg">
                  <template v-if="hasStoryConfession(selectedRel.id)">
                    📖 該角色擁有專屬個人劇情表白，請透過其角色劇情完成定情。
                  </template>
                  <template v-else-if="inParty(selectedRel.id)">
                    🌙 今晚營地長休夜話將觸發心意表白！
                  </template>
                  <template v-else>
                    🌹 心意已滿溢至頂點，隨時可當面許下定情之約！
                  </template>
                </div>
                <button
                  v-if="canConfessTo(selectedRel.id)"
                  class="small dtr-confess-btn"
                  @click="confirmConfession(selectedRel.id, selectedRel.name)"
                >
                  💍 當面表白定情
                </button>
              </div>

              <div class="dtr-cancel-row">
                <button
                  class="small dtr-cancel-btn"
                  @click="cancelTransition(selectedRel.id, selectedRel.name, selectedTransition.toMeta.label)"
                >
                  保持距離（中止此次轉變）
                </button>
              </div>
            </section>

            <!-- 對方內心獨白卡 -->
            <section class="drawer-inner-card">
              <div class="dic-head">
                <span class="dic-title">
                  <span>🕯️ 對方內心獨白</span>
                  <span v-if="selectedBond.aiRefinedDay" class="ai-mini-tag">✦ AI</span>
                </span>
                <button
                  class="small ai-refine-btn"
                  :disabled="aiRefiningId === selectedRel.id"
                  title="讓 AI 結合所有共同記憶提煉專屬成因金句與細膩內心獨白"
                  @click="refineSelectedWithAi(selectedRel.id)"
                >
                  {{ aiRefiningId === selectedRel.id ? '⏳ 解讀中…' : '✨ AI 深度解讀羈絆' }}
                </button>
              </div>
              <blockquote class="dic-quote">{{ selectedBond.innerView }}</blockquote>
              <p v-if="selectedRel.toPlayer && selectedRel.toPlayer !== '初次見面。'" class="dic-rel-note">
                <span>對{{ pcName }}的印象：</span>{{ selectedRel.toPlayer }}
              </p>
            </section>

            <!-- 成因記憶時間軸（精簡前 8 條） -->
            <section class="drawer-timeline">
              <div class="dtl-head">
                <span class="dtl-title">📜 成因記憶時間軸 <span class="muted">({{ selectedTimelineAll.length }})</span></span>
                <button
                  v-if="selectedTimelineAll.length > 0"
                  class="link small"
                  @click="openDetail(selectedRel.id, 'memories')"
                >查看全部 ›</button>
              </div>

              <p v-if="selectedTimelinePreview.length === 0" class="small muted dtl-empty">
                尚無共同記憶，一同歷險、商貿或談心後便會銘刻於此。
              </p>

              <ul v-else class="plain dtl-list">
                <li
                  v-for="item in selectedTimelinePreview"
                  :key="item.memory.id"
                  class="dtl-item"
                  :class="[`role-${item.role}`, { faded: item.role === 'faded' }]"
                >
                  <div class="dtl-top">
                    <span class="dtl-day">第 {{ item.memory.time.day }} 天</span>
                    <span class="dtl-tag" :style="{ '--tc': BOND_MEMORY_TAG_META[item.tag].color }">
                      {{ BOND_MEMORY_TAG_META[item.tag].icon }} {{ BOND_MEMORY_TAG_META[item.tag].label }}
                    </span>
                    <span v-if="item.role === 'catalyst'" class="dtl-role catalyst">🔄 推動轉變</span>
                    <span
                      v-if="item.role !== 'faded' && (item.role === 'indelible' || item.memory.indelible || item.memory.pinned || item.memory.importance >= 3)"
                      class="dtl-role indelible"
                    >🔒 永不磨滅</span>
                    <span v-if="item.role === 'core'" class="dtl-role core">✦ 核心成因</span>
                    <span v-if="item.role === 'faded'" class="dtl-role faded">🌫️ 已淡忘</span>

                    <button
                      class="dtl-pin small"
                      :class="{ pinned: item.memory.pinned, revive: item.role === 'faded' }"
                      :title="
                        item.role === 'faded'
                          ? '點一下釘選即可立即喚回珍藏並永不消退！'
                          : item.memory.pinned
                            ? '已釘選珍藏（點一下取消）'
                            : '釘選珍藏（永不消退）'
                      "
                      @click="togglePinMemory(item.memory)"
                    >
                      <GameIcon name="bookmark" :size="11" />
                      <span v-if="item.role === 'faded'">喚回</span>
                    </button>
                  </div>
                  <div class="dtl-summary">{{ item.memory.summary }}</div>
                </li>
              </ul>

              <button
                v-if="selectedTimelineAll.length > 8"
                class="small dtl-more-btn"
                @click="openDetail(selectedRel.id, 'memories')"
              >
                展開其餘 {{ selectedTimelineAll.length - 8 }} 段共同記憶 →
              </button>
            </section>
          </aside>
        </transition>
      </div>
    </section>

    <!-- ====================================================== -->
    <!-- 視圖 B：📜 羈絆名冊（全新羊皮紙卡片網格） -->
    <!-- ====================================================== -->
    <section v-else-if="activeView === 'roster'" class="view-roster">
      <div class="roster-toolbar">
        <div class="search-box roster-search">
          <GameIcon name="search" :size="13" class="search-ic" />
          <input v-model="rosterQuery" class="small" type="search" placeholder="搜尋名字或別名…" />
        </div>

        <select v-model="rosterGroup" class="small" aria-label="按關係圈層篩選">
          <option value="all">全部圈層</option>
          <option value="intimate">💕 親密與摯友</option>
          <option value="comrade">⚔️ 並肩戰友</option>
          <option value="noble">👑 貴族與賞識</option>
          <option value="commerce">🪙 商業與家務</option>
          <option value="hostile">⚡ 宿怨與仇敵</option>
          <option value="casual">🌫️ 萍水相逢</option>
          <option value="transitioning">🔄 轉變進行中</option>
        </select>

        <select v-model="rosterSort" class="small" aria-label="排序方式">
          <option value="recent">排序：最近見面</option>
          <option value="solidity">排序：羈絆堅硬程度</option>
          <option value="transition">排序：轉變優先</option>
          <option value="name">排序：名字</option>
        </select>

        <span class="small muted roster-count">{{ rosterRels.length }} / {{ rels.length }} 人</span>
      </div>

      <p v-if="rels.length === 0" class="muted small empty-roster">
        還沒有認識任何人。到酒館結識旅伴或踏上旅途吧。
      </p>
      <p v-else-if="!rosterRels.length" class="muted small empty-roster">
        沒有符合當前篩選條件的角色。
      </p>

      <div v-else class="roster-grid">
        <article
          v-for="r in rosterRels"
          :key="r.id"
          class="roster-card"
          :class="{ selected: openId === r.id, ceremony: !!bondOf(r).transition?.awaitingCeremony }"
          :style="{
            '--bond-c': BOND_TYPE_META[bondOf(r).type].color,
            '--bond-glow': BOND_TYPE_META[bondOf(r).type].glowColor,
          }"
          tabindex="0"
          role="button"
          @click="openDetail(r.id, 'info')"
          @keydown.enter.prevent="openDetail(r.id, 'info')"
        >
          <!-- 頂部關係色帶 -->
          <div class="rc-ribbon" aria-hidden="true" />

          <div class="rc-head">
            <Avatar :id="r.id" :size="48" />
            <div class="rc-ident">
              <div class="rc-name-row">
                <NameTag :id="r.id" />
                <span v-if="nobleInfoOf(r.id).isNoble" class="mini-noble">👑 {{ nobleInfoOf(r.id).label }}</span>
                <span v-if="titleOf(r.id)" class="rc-title small muted">{{ titleOf(r.id) }}</span>
              </div>
              <div class="rc-where small muted" :title="whereNow(r.id)">
                <GameIcon name="pin" :size="11" /> {{ whereNow(r.id) }}
              </div>
            </div>
          </div>

          <!-- 關係色帶徽章 ＋ 成因短簽 -->
          <div class="rc-bond-line">
            <span class="bond-medallion sm" :title="BOND_TYPE_META[bondOf(r).type].tier >= 0 ? BOND_TIER_META[BOND_TYPE_META[bondOf(r).type].tier].label : BOND_TYPE_META[bondOf(r).type].label">
              <span>{{ BOND_TYPE_META[bondOf(r).type].icon }}</span>
              <span>{{ BOND_TYPE_META[bondOf(r).type].label }}<template v-if="BOND_TYPE_META[bondOf(r).type].tier >= 0"> · {{ BOND_TIER_META[BOND_TYPE_META[bondOf(r).type].tier].shortLabel }}</template></span>
            </span>
            <span v-if="bondOf(r).causeTag" class="rc-cause" :title="bondOf(r).causeTag">
              「{{ bondOf(r).causeTag }}」
            </span>
          </div>

          <!-- 堅硬程度 5 菱格 -->
          <div class="rc-solidity">
            <span class="rc-sol-lbl">{{ solidityTier(bondOf(r).solidity).label }}</span>
            <span
              class="diamond-meter"
              :title="`堅硬程度：${solidityTier(bondOf(r).solidity).label} — ${solidityTier(bondOf(r).solidity).desc}`"
            >
              <i
                v-for="n in 5"
                :key="n"
                class="dia"
                :class="{ on: n <= solidityTier(bondOf(r).solidity).level }"
              />
            </span>
          </div>

          <!-- 迷你雙色轉變條（若有進行中轉變） -->
          <div
            v-if="rosterTransitionMeta(r)"
            class="rc-mini-tr"
            :class="{ ceremony: rosterTransitionMeta(r)!.awaitingCeremony }"
            :style="{
              '--from-c': rosterTransitionMeta(r)!.fromMeta.color,
              '--to-c': rosterTransitionMeta(r)!.toMeta.color,
            }"
          >
            <div class="rmt-row">
              <span>
                🔄 {{ rosterTransitionMeta(r)!.fromMeta.shortLabel }} → {{ rosterTransitionMeta(r)!.toMeta.shortLabel }}
              </span>
              <span v-if="rosterTransitionMeta(r)!.awaitingCeremony" class="rmt-cer">🌙 待定情！</span>
              <span v-else class="rmt-pct">{{ rosterTransitionMeta(r)!.pct }}% 🔒</span>
            </div>
            <div class="rmt-track">
              <div class="rmt-fill" :style="{ width: `${rosterTransitionMeta(r)!.pct}%` }" />
            </div>
          </div>

          <!-- 底部狀態微標 ＋ 星圖定位按鈕 -->
          <div class="rc-foot">
            <div class="rc-badges">
              <span v-if="inParty(r.id)" class="rc-tag party">隨隊</span>
              <span v-if="settings.npcLife && followed(r.id)" title="已關注">⭐</span>
              <span v-if="settings.npcLife && settings.npcPairs && pairable(r.id)" title="私生活可以和別人發生關係">💞</span>
              <span v-if="settings.npcLife && newNews(r.id)" class="rc-tag news" title="上次見面之後的近況">
                近況 {{ newNews(r.id) }}
              </span>
              <span v-if="suggestionFor(r.id)" class="rc-tag ai" title="AI 提議更新與主角的關係">
                AI 提議
              </span>
            </div>

            <button
              class="small locate-btn"
              title="切換至羈絆星圖並高亮此角色"
              @click.stop="focusNodeOnWeb(r.id)"
            >
              🕸️ 在星圖中定位
            </button>
          </div>
        </article>
      </div>
    </section>

    <!-- ====================================================== -->
    <!-- 視圖 C：📖 冒險記憶 -->
    <!-- ====================================================== -->
    <section v-else class="view-memories panel">
      <div class="mem-head-row">
        <h2 class="head">
          <GameIcon name="notes" :size="20" />冒險記憶
          <Hint text="主角經歷過的事件。每段記憶皆會驅動對應角色的羈絆演化；重要誓言與釘選記憶永不磨滅，未確立正式關係前的淺層日常則會隨時間淡忘。" />
        </h2>
        <div class="mem-stats small">
          <span>共 <b>{{ allMemories.length }}</b> 筆</span>
          <span class="ms-gold">🔒 永不磨滅 <b>{{ indelibleCount }}</b></span>
          <span v-if="fadedCount" class="ms-fade">🌫️ 已淡忘 <b>{{ fadedCount }}</b></span>
          <span v-if="mergedCount" class="muted">（舊日常合併過 {{ mergedCount }} 筆）</span>
          <span v-if="memories.length !== allMemories.length" class="ms-match">・符合 {{ memories.length }} 筆</span>
        </div>
      </div>

      <div class="row filters small">
        <input v-model="memQuery" class="q" type="search" placeholder="搜尋記憶的內容或人名" />
        <select v-model="filterPerson" aria-label="參與人物">
          <option value="">所有人</option>
          <option v-for="r in rels" :key="r.id" :value="r.id">{{ r.name }}</option>
        </select>
        <select v-model="filterLocation" aria-label="發生地點">
          <option value="">所有地點</option>
          <option v-for="id in memoryLocations" :key="id" :value="id">{{ locationName(id) }}</option>
        </select>
        <select v-model="filterBondTag" aria-label="記憶標籤">
          <option value="">全部標籤</option>
          <option v-for="[tagId, meta] in BOND_TAG_OPTIONS" :key="tagId" :value="tagId">
            {{ meta.icon }} {{ meta.label }}
          </option>
        </select>
      </div>

      <nav class="row chips small">
        <button class="small" :class="{ active: filterLevel === 'all' }" @click="filterLevel = 'all'">全部</button>
        <button
          class="small"
          :class="{ active: filterLevel === 'important' }"
          title="重要（★★）與難忘（★★★）"
          @click="filterLevel = 'important'"
        >★★ 重要以上</button>
        <button
          class="small"
          :class="{ active: filterLevel === 'unforgettable' }"
          @click="filterLevel = 'unforgettable'"
        >★★★ 難忘</button>
        <button
          class="small"
          :class="{ active: filterLevel === 'pinned' }"
          title="釘選的記憶：交給 AI 時一定找得到並永不消退"
          @click="filterLevel = 'pinned'"
        ><GameIcon name="bookmark" :size="12" /> 釘選 {{ pinnedCount }}</button>

        <span class="chip-sep" aria-hidden="true" />

        <button
          class="small toggle-chip gold"
          :class="{ active: onlyIndelible }"
          title="僅顯示永不磨滅的重要誓言、釘選與刻骨記憶"
          @click="onlyIndelible = !onlyIndelible"
        >🔒 僅看永不磨滅</button>
        <button
          class="small toggle-chip fade"
          :class="{ active: showFaded }"
          title="切換是否顯示已自然淡忘的淺層日常記憶（展開釘選可隨時喚回）"
          @click="showFaded = !showFaded"
        >🌫️ 顯示已淡忘記憶 <span v-if="fadedCount">({{ fadedCount }})</span></button>
      </nav>

      <details class="add small">
        <summary>手動新增記憶</summary>
        <textarea
          v-model="newMemory.summary"
          rows="2"
          placeholder="例如：在河谷鎮的舊石橋上，莉娜第一次說出自己怕水的原因。"
        />
        <div class="row">
          <label v-for="r in rels" :key="r.id">
            <input v-model="newMemory.participants" type="checkbox" :value="r.id" /> {{ r.name }}
          </label>
        </div>
        <div class="row">
          <select v-model.number="newMemory.importance">
            <option :value="1">日常</option>
            <option :value="2">重要</option>
            <option :value="3">難忘（永不磨滅）</option>
          </select>
          <button class="small primary" :disabled="!newMemory.summary.trim()" @click="addMemory">
            新增（{{ formatTime(s.time) }}・{{ locationById(s.location).name }}）
          </button>
        </div>
      </details>

      <p v-if="memories.length === 0" class="muted small">沒有符合條件的記憶。</p>
      <MemoryList :items="memories" :reset-key="filterKey" />
    </section>

    <!-- 二級完整人物檔案彈窗（點星圖卷軸「打開完整人物檔案」／雙擊星圖節點／點名冊卡片開啟） -->
    <RelationDetail
      :id="openId"
      :where="openId ? whereNow(openId) : ''"
      :ids="detailIds"
      :initial-tab="openTab"
      @open="(id) => (openId = id)"
      @close="openId = null"
    />
  </div>
</template>

<style scoped>
.rel-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}
.rel-shell.mobile {
  height: auto;
}

/* ---- 頂部燙金三視圖切換欄 ---- */
.gilded-topbar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 5px 8px;
  border-radius: 6px;
  background: linear-gradient(180deg, #f8ecd0, #ead5a7);
  border: 1px solid #b58d4b;
  box-shadow:
    inset 0 1px 0 rgba(255, 252, 240, 0.78),
    0 2px 6px rgba(74, 48, 18, 0.14);
}
.view-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.view-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 13px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: #5d4021;
  font-weight: 700;
  font-size: 0.92rem;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
.view-tab:hover {
  background: rgba(201, 154, 69, 0.16);
  color: #3d240f;
  border-color: rgba(181, 141, 75, 0.45);
}
.view-tab.active {
  background: linear-gradient(180deg, #3b2a19, #24190e);
  border-color: #d4a34a;
  color: #f6dc9b;
  box-shadow:
    inset 0 1px 0 rgba(255, 232, 173, 0.25),
    0 2px 8px rgba(45, 28, 10, 0.35);
}
.vt-ic {
  font-size: 1rem;
  line-height: 1;
}
.vt-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  background: rgba(110, 76, 36, 0.14);
  color: #6b451c;
}
.view-tab.active .vt-count {
  background: rgba(240, 200, 110, 0.22);
  color: #fae1a0;
}
.vt-sub-pill {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 999px;
  font-weight: 600;
}
.vt-sub-pill.gold {
  background: rgba(217, 165, 74, 0.22);
  color: #7c4b0e;
}
.view-tab.active .vt-sub-pill.gold {
  background: rgba(245, 196, 81, 0.22);
  color: #f6d580;
}
.vt-sub-pill.muted {
  background: rgba(120, 110, 95, 0.15);
  color: #695f54;
}
.view-tab.active .vt-sub-pill.muted {
  background: rgba(255, 255, 255, 0.1);
  color: #c5b49b;
}
.vt-ceremony-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f43f5e;
  box-shadow: 0 0 8px rgba(244, 63, 94, 0.85);
}

/* AI 關係提議金色小鈴鐺條 */
.ai-bell-strip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 700;
  color: #5f3406;
  background: linear-gradient(180deg, #fff4cb, #edd082);
  border: 1px solid #c39030;
  box-shadow: 0 1px 6px rgba(189, 138, 42, 0.3);
}
.ai-bell-strip:hover {
  filter: brightness(1.04);
  border-color: #8a4a1e;
  color: #422103;
}
.bell-ic {
  display: inline-block;
  animation: bellSwing 3.2s ease-in-out infinite;
}
.bell-go {
  color: #8a4a1e;
}
@keyframes bellSwing {
  0%, 75%, 100% { transform: rotate(0deg); }
  80% { transform: rotate(14deg); }
  86% { transform: rotate(-12deg); }
  92% { transform: rotate(8deg); }
}

/* ---- 視圖 A：🕸️ 羈絆星圖 ---- */
.view-web {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.web-filter-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.capsule-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.capsule-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.81rem;
  font-weight: 600;
  color: #4f351b;
  background: rgba(255, 248, 232, 0.72);
  border: 1px solid rgba(168, 134, 82, 0.65);
  transition: all 0.15s ease;
}
.capsule-btn:hover {
  border-color: #9e6a26;
  background: #fff6df;
  color: #3a220d;
}
.capsule-btn.empty {
  opacity: 0.56;
}
.capsule-btn.active {
  background: linear-gradient(180deg, #3c2a19, #24180d);
  border-color: #d8a94e;
  color: #f8e2aa;
  box-shadow: 0 2px 6px rgba(56, 34, 12, 0.28);
  opacity: 1;
}
.capsule-btn.tone-danger.active {
  background: linear-gradient(180deg, #521a16, #320e0b);
  border-color: #e46353;
  color: #ffd3cc;
}
.capsule-btn.tone-gold.active {
  background: linear-gradient(180deg, #593a14, #36220a);
  border-color: #f2c45a;
  color: #ffebba;
}
.cap-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  background: rgba(122, 86, 40, 0.16);
  color: #6b461e;
}
.capsule-btn.active .cap-badge {
  background: rgba(255, 224, 150, 0.22);
  color: #ffeaad;
}
.cap-badge.crimson {
  background: #b92c24;
  color: #fff3f0;
}
.cap-badge.golden {
  background: linear-gradient(180deg, #d89b32, #a86c14);
  color: #fff8e2;
}

.web-search-wrap {
  position: relative;
  min-width: 170px;
  flex: 0 1 210px;
}
.search-box {
  position: relative;
  display: flex;
  align-items: center;
}
.search-ic {
  position: absolute;
  left: 8px;
  color: var(--muted);
  pointer-events: none;
}
.search-box input {
  width: 100%;
  padding-left: 26px;
}
.search-popover {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 20;
  width: 240px;
  max-width: calc(100vw - 32px);
  padding: 4px;
  display: grid;
  gap: 2px;
  border-radius: 6px;
  background: linear-gradient(180deg, #faf0d8, #ead6aa);
  border: 1px solid #b58d4b;
  box-shadow: 0 10px 26px rgba(34, 20, 8, 0.35);
}
.search-hit {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border: none;
  background: transparent;
  border-radius: 4px;
  text-align: left;
}
.search-hit:hover {
  background: rgba(201, 154, 69, 0.22);
}
.hit-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 700;
  font-size: 0.85rem;
}
.hit-bond {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: #23180f;
  color: var(--hc);
  border: 1px solid var(--hc);
  white-space: nowrap;
}
.empty-hit {
  padding: 8px 10px;
  text-align: center;
}

/* 星圖 ＋ 右側 360px 檔案卷軸佈局 */
.web-stage-grid {
  flex: 1;
  min-height: 460px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-items: stretch;
}
.web-stage-grid.has-drawer {
  grid-template-columns: minmax(0, 1fr) 360px;
}
.web-canvas-wrap {
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
}
.web-canvas-wrap > * {
  flex: 1;
}

/* 右側「羈絆檔案卷軸」 */
.bond-drawer {
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px 14px;
  border-radius: 6px;
  background:
    radial-gradient(ellipse at top right, rgba(226, 179, 86, 0.18), transparent 58%),
    linear-gradient(180deg, #fbf1d8, #efe0ba 56%, #e7d19f);
  border: 1px solid #b18846;
  box-shadow:
    inset 0 0 0 2px rgba(255, 248, 224, 0.55),
    0 4px 16px rgba(56, 36, 14, 0.18);
}

.scroll-ornament {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.16em;
  color: #8a5c22;
}
.scroll-ornament i {
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, transparent, #b88c44, transparent);
}

.drawer-head {
  display: grid;
  grid-template-columns: 54px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: start;
}
.drawer-ident {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.drawer-name-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 1.04rem;
}
.drawer-sub,
.drawer-where {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drawer-where :deep(.game-icon) {
  vertical-align: -0.14em;
}
.drawer-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}
.flag-chip {
  font-size: 10.5px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(138, 102, 48, 0.14);
  border: 1px solid rgba(154, 114, 52, 0.4);
  color: #5b3e1b;
  font-weight: 600;
}
.flag-chip.party {
  background: rgba(46, 138, 86, 0.15);
  border-color: rgba(46, 138, 86, 0.45);
  color: #1f5c35;
}
.flag-chip.ai {
  background: linear-gradient(180deg, #fff3c7, #edd082);
  border-color: #c28e2c;
  color: #6b3f08;
}
.drawer-close {
  width: 26px;
  height: 26px;
  padding: 0;
  display: grid;
  place-items: center;
  border-radius: 4px;
  font-size: 13px;
}

.mini-noble {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  color: #5e2c82;
  background: linear-gradient(180deg, #f9efff, #ead6fc);
  border: 1px solid #b584dc;
  white-space: nowrap;
}

.open-profile-btn {
  width: 100%;
  padding: 6px 10px;
  border-radius: 5px;
  background: linear-gradient(180deg, #43301c, #2a1d11);
  border: 1px solid #c99842;
  color: #f6dc9b;
  font-size: 0.86rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  box-shadow: 0 2px 6px rgba(48, 28, 10, 0.25);
}
.open-profile-btn:hover {
  color: #fff2cc;
  border-color: #f0cf82;
  filter: brightness(1.08);
}

/* 卷軸：對方眼中的你大徽章卡 */
.drawer-bond-card {
  display: grid;
  gap: 6px;
  padding: 10px 11px;
  border-radius: 6px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--bond-c) 12%, #fffaf0), #f4e5c3);
  border: 1px solid color-mix(in srgb, var(--bond-c) 48%, #a17a3f);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72);
}
.dbc-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #7c582b;
}
.dbc-hero {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.bond-medallion {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  background: linear-gradient(180deg, #2d2116, #1b130c);
  border: 1.5px solid var(--bond-c);
  box-shadow: 0 0 10px var(--bond-glow), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  color: var(--bond-c);
  font-size: 0.88rem;
  font-weight: 800;
  white-space: nowrap;
}
.bond-medallion.sm {
  padding: 2px 8px;
  font-size: 0.78rem;
  border-width: 1px;
}
.dbc-cause {
  font-family: var(--font-story);
  font-size: 0.92rem;
  font-weight: 700;
  color: #462a12;
}
.dbc-desc {
  margin: 0;
  font-size: 0.79rem;
  color: #63482c;
  line-height: 1.45;
}
.dbc-solidity {
  display: grid;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px dashed rgba(138, 102, 50, 0.35);
}
.dbc-sol-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 0.8rem;
}
.sol-k {
  color: var(--muted);
}
.sol-v {
  color: #6f3c0f;
}
.engraved-bar {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
}
.engraved-bar .seg {
  display: block;
  height: 7px;
  border-radius: 2px;
  background: rgba(98, 72, 38, 0.16);
  border: 1px solid rgba(132, 98, 48, 0.45);
}
.engraved-bar .seg.on {
  background: linear-gradient(180deg, #f3ce77, #c2882b);
  border-color: #8b5a14;
  box-shadow: 0 0 6px rgba(217, 165, 74, 0.55);
}
.dbc-shield {
  font-size: 0.76rem;
  color: #5e4429;
  line-height: 1.42;
}
.dbc-past {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding-top: 5px;
  border-top: 1px dashed rgba(138, 102, 50, 0.3);
  font-size: 0.76rem;
}
.past-k {
  color: var(--muted);
}
.past-chip {
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(255, 250, 236, 0.8);
  border: 1px solid color-mix(in srgb, var(--pm-c) 45%, #a88a5a);
  color: color-mix(in srgb, var(--pm-c) 42%, #3a2310);
  font-weight: 600;
}

/* 卷軸：關係轉變鎖定卡 */
.drawer-tr-card {
  display: grid;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 6px;
  background: linear-gradient(180deg, #fff8e7, #f1dfb7);
  border: 1px solid #c39649;
}
.drawer-tr-card.ceremony {
  background: linear-gradient(160deg, #fff4f7, #f8e0e8 54%, #f6e2c0);
  border-color: #d97794;
  box-shadow: 0 0 12px rgba(244, 63, 94, 0.18);
}
.dtr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dtr-route {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.dtr-pill {
  font-size: 0.77rem;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  background: #23180f;
  color: var(--from-c);
  border: 1px solid var(--from-c);
}
.dtr-pill.to {
  color: var(--to-c);
  border-color: var(--to-c);
}
.dtr-arr {
  font-size: 0.75rem;
  color: #9e6b29;
  font-weight: 800;
}
.dtr-pct {
  font-size: 0.82rem;
  font-weight: 800;
  color: #8a4a1e;
  font-variant-numeric: tabular-nums;
}
.dtr-bar {
  height: 8px;
  border-radius: 999px;
  background: #2b1e14;
  border: 1px solid #7d5b2d;
  overflow: hidden;
}
.dtr-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--from-c), #f4d284, var(--to-c));
  background-size: 200% 100%;
  animation: bondFlow 3.2s linear infinite;
  transition: width 0.35s ease;
}
@keyframes bondFlow {
  0% { background-position: 0% 50%; }
  100% { background-position: 200% 50%; }
}
.dtr-lock {
  margin: 0;
  font-size: 0.74rem;
  color: #6b481f;
  line-height: 1.42;
}
.dtr-hint {
  margin: 0;
  font-size: 0.77rem;
  color: #4f3720;
  line-height: 1.42;
}
.dtr-ceremony {
  display: grid;
  gap: 6px;
  padding: 7px 9px;
  border-radius: 5px;
  background: linear-gradient(135deg, rgba(244, 63, 94, 0.14), rgba(245, 196, 81, 0.24));
  border: 1px solid rgba(214, 92, 126, 0.65);
}
.dtr-ceremony-msg {
  font-size: 0.8rem;
  font-weight: 700;
  color: #8b2042;
  line-height: 1.4;
}
.dtr-confess-btn {
  width: 100%;
  background: linear-gradient(180deg, #db5478, #a82e52);
  border-color: #7c1c39;
  color: #fff6f8;
  font-weight: 700;
}
.dtr-confess-btn:hover {
  color: #fff;
  filter: brightness(1.08);
  border-color: #f7b6c8;
}
.dtr-cancel-row {
  display: flex;
  justify-content: flex-end;
}
.dtr-cancel-btn {
  font-size: 0.75rem;
  color: #73543a;
  border-color: rgba(140, 106, 68, 0.55);
  background: rgba(255, 250, 238, 0.6);
}
.dtr-cancel-btn:hover {
  color: #8c2f23;
  border-color: #b45a4a;
}

/* 卷軸：對方內心獨白卡 */
.drawer-inner-card {
  display: grid;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 6px;
  background: rgba(255, 250, 236, 0.75);
  border: 1px solid rgba(181, 141, 75, 0.68);
  border-left: 3px solid #b88435;
}
.dic-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.dic-title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.8rem;
  font-weight: 700;
  color: #6b4118;
}
.ai-mini-tag {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 999px;
  background: #f5d68a;
  color: #683c07;
  border: 1px solid #bd8b2d;
}
.ai-refine-btn {
  font-size: 0.75rem;
  padding: 2px 8px;
  border-color: #b88435;
  color: #6e3d0f;
  background: linear-gradient(180deg, #fff5d6, #ecd296);
  font-weight: 700;
}
.ai-refine-btn:hover:not(:disabled) {
  border-color: #8a4a1e;
  color: #4d2608;
}
.dic-quote {
  margin: 0;
  font-family: var(--font-story);
  font-size: 0.9rem;
  line-height: 1.58;
  color: #3d2817;
}
.dic-rel-note {
  margin: 0;
  padding-top: 5px;
  border-top: 1px dashed rgba(138, 102, 50, 0.3);
  font-size: 0.77rem;
  color: #5e452b;
  line-height: 1.45;
}
.dic-rel-note span {
  color: var(--muted);
}

/* 卷軸：成因記憶時間軸（前 8 條） */
.drawer-timeline {
  display: grid;
  gap: 6px;
}
.dtl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dtl-title {
  font-size: 0.82rem;
  font-weight: 800;
  color: #5d3816;
}
.dtl-empty {
  margin: 2px 0;
}
.dtl-list {
  display: grid;
  gap: 5px;
}
.dtl-list > li.dtl-item {
  display: grid;
  gap: 3px;
  padding: 6px 8px;
  border-radius: 5px;
  border: 1px solid rgba(176, 140, 82, 0.45);
  border-left: 3px solid #b58d4b;
  background: rgba(255, 250, 238, 0.62);
}
.dtl-list > li.dtl-item.role-indelible {
  border-left-color: #c9963b;
  background: linear-gradient(90deg, rgba(217, 165, 74, 0.14), rgba(255, 250, 238, 0.72));
}
.dtl-list > li.dtl-item.role-catalyst {
  border-left-color: #cc5c84;
  background: linear-gradient(90deg, rgba(224, 108, 148, 0.14), rgba(255, 250, 238, 0.72));
}
.dtl-list > li.dtl-item.role-core {
  border-left-color: #368868;
}
.dtl-list > li.dtl-item.faded {
  border-style: dashed;
  border-left-color: #8f8578;
  background: rgba(110, 100, 88, 0.08);
  opacity: 0.78;
}
.dtl-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.dtl-day {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--muted);
}
.dtl-tag {
  font-size: 10.5px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 999px;
  color: color-mix(in srgb, var(--tc) 45%, #2b180b);
  background: color-mix(in srgb, var(--tc) 16%, #fff9eb);
  border: 1px solid color-mix(in srgb, var(--tc) 50%, #8a6838);
}
.dtl-role {
  font-size: 10.5px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 999px;
}
.dtl-role.indelible {
  background: linear-gradient(180deg, #fff3c9, #efd48b);
  border: 1px solid #c39235;
  color: #6b3f08;
}
.dtl-role.catalyst {
  background: #ffe5ee;
  border: 1px solid #cf6b90;
  color: #8a2348;
}
.dtl-role.core {
  background: rgba(52, 168, 128, 0.14);
  border: 1px solid rgba(46, 125, 96, 0.45);
  color: #245642;
}
.dtl-role.faded {
  background: rgba(120, 112, 102, 0.15);
  border: 1px dashed rgba(120, 112, 102, 0.55);
  color: #675e54;
}
.dtl-pin {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 5px;
  font-size: 10.5px;
  min-height: 0;
  height: 20px;
}
.dtl-pin.pinned {
  border-color: #b57b24;
  background: linear-gradient(180deg, #fff0c4, #e7c985);
  color: #7c4412;
}
.dtl-pin.revive {
  border-style: dashed;
  border-color: #a67b35;
  color: #754614;
}
.dtl-summary {
  font-size: 0.79rem;
  line-height: 1.48;
  color: #3a2717;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dtl-item.faded .dtl-summary {
  color: #6e655a;
  font-style: italic;
}
.dtl-more-btn {
  width: 100%;
  font-size: 0.78rem;
}

.scroll-drawer-enter-active,
.scroll-drawer-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.scroll-drawer-enter-from,
.scroll-drawer-leave-to {
  opacity: 0;
  transform: translateX(14px);
}

/* ---- 視圖 B：📜 羈絆名冊（羊皮紙卡片網格） ---- */
.view-roster {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-right: 4px;
}
.roster-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(255, 248, 230, 0.55);
  border: 1px solid rgba(181, 141, 75, 0.65);
}
.roster-search {
  flex: 1 1 180px;
  min-width: 150px;
}
.roster-count {
  margin-left: auto;
  white-space: nowrap;
}
.empty-roster {
  padding: 20px;
  text-align: center;
}

.roster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(292px, 1fr));
  gap: 12px;
  align-content: start;
}
.roster-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 13px 10px;
  border-radius: 6px;
  background:
    radial-gradient(ellipse at top right, color-mix(in srgb, var(--bond-c) 11%, transparent), transparent 62%),
    linear-gradient(180deg, #fcf4df, #efe0bc);
  border: 1px solid color-mix(in srgb, var(--bond-c) 38%, #ad874c);
  box-shadow:
    inset 0 1px 0 rgba(255, 252, 242, 0.78),
    0 2px 8px rgba(68, 44, 18, 0.1);
  cursor: pointer;
  overflow: hidden;
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
}
.roster-card:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--bond-c) 72%, #8a561a);
  box-shadow:
    0 6px 16px rgba(68, 44, 18, 0.18),
    0 0 0 1px color-mix(in srgb, var(--bond-c) 35%, transparent);
}
.roster-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.roster-card.selected {
  border-color: #b57b24;
  box-shadow: 0 0 0 2px rgba(217, 165, 74, 0.45);
}
.roster-card.ceremony {
  border-color: #d6688a;
  box-shadow: 0 2px 12px rgba(244, 63, 94, 0.16);
}
.rc-ribbon {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, var(--bond-c), color-mix(in srgb, var(--bond-c) 35%, #e5be6c));
}
.rc-head {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  gap: 10px;
  align-items: center;
}
.rc-ident {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.rc-name-row {
  display: flex;
  align-items: baseline;
  gap: 5px;
  flex-wrap: wrap;
}
.rc-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rc-where {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rc-where :deep(.game-icon) {
  vertical-align: -0.14em;
}
.rc-bond-line {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.rc-cause {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-story);
  font-size: 0.86rem;
  font-weight: 600;
  color: #4f3217;
}
.rc-solidity {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 4px;
  background: rgba(122, 86, 38, 0.08);
  border: 1px solid rgba(176, 138, 78, 0.35);
}
.rc-sol-lbl {
  font-size: 0.77rem;
  font-weight: 700;
  color: #6b4118;
}
.diamond-meter {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.diamond-meter .dia {
  display: inline-block;
  width: 8px;
  height: 8px;
  transform: rotate(45deg);
  border-radius: 1px;
  background: rgba(110, 82, 42, 0.16);
  border: 1px solid rgba(145, 106, 52, 0.5);
}
.diamond-meter .dia.on {
  background: linear-gradient(135deg, #f7d983, #c4882a);
  border-color: #845210;
  box-shadow: 0 0 5px rgba(217, 165, 74, 0.55);
}

.rc-mini-tr {
  display: grid;
  gap: 3px;
  padding: 5px 8px;
  border-radius: 4px;
  background: rgba(255, 249, 232, 0.75);
  border: 1px solid rgba(196, 148, 68, 0.55);
}
.rc-mini-tr.ceremony {
  background: linear-gradient(135deg, rgba(244, 63, 94, 0.1), rgba(245, 196, 81, 0.2));
  border-color: rgba(214, 92, 126, 0.6);
}
.rmt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.74rem;
  font-weight: 700;
  color: #5e3a16;
}
.rmt-cer {
  color: #9e2047;
}
.rmt-pct {
  color: #8a4a1e;
  font-variant-numeric: tabular-nums;
}
.rmt-track {
  height: 5px;
  border-radius: 999px;
  background: #2b1e14;
  overflow: hidden;
}
.rmt-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--from-c), #f3ce77, var(--to-c));
}

.rc-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(154, 118, 62, 0.35);
}
.rc-badges {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  font-size: 12px;
}
.rc-tag {
  font-size: 10.5px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--border);
}
.rc-tag.party {
  color: #1f5c35;
  border-color: rgba(46, 138, 86, 0.45);
  background: rgba(46, 138, 86, 0.12);
}
.rc-tag.news {
  color: #7c4a16;
  border-color: #c29248;
  background: rgba(217, 165, 74, 0.15);
}
.rc-tag.ai {
  color: #6b3f08;
  border-color: #c28e2c;
  background: linear-gradient(180deg, #fff3c7, #edd082);
}
.locate-btn {
  font-size: 0.75rem;
  padding: 2px 8px;
  white-space: nowrap;
  border-color: #a97f3e;
  color: #5b3714;
}
.locate-btn:hover {
  background: linear-gradient(180deg, #3c2a19, #24180d);
  color: #f6dc9b;
  border-color: #d8a94e;
}

/* ---- 視圖 C：📖 冒險記憶 ---- */
.view-memories {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  margin-bottom: 0;
}
.mem-head-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}
.head :deep(.game-icon) {
  color: var(--accent);
}
.mem-stats {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  color: var(--muted);
}
.ms-gold {
  color: #7c4b0c;
}
.ms-fade {
  color: #6c6358;
}
.ms-match {
  color: var(--accent);
  font-weight: 700;
}
.filters {
  margin-bottom: 7px;
  gap: 6px;
}
.filters .q {
  flex: 1 1 12em;
  min-width: 0;
}
.chips {
  gap: 5px;
  margin-bottom: 10px;
}
.chips button.active {
  border-color: var(--accent);
  color: var(--accent);
  background: rgba(138, 74, 30, 0.1);
  font-weight: 700;
}
.chip-sep {
  width: 1px;
  height: 18px;
  background: rgba(168, 134, 82, 0.55);
  margin: 0 2px;
}
.toggle-chip.gold.active {
  border-color: #c28e2c;
  color: #6b3f08;
  background: linear-gradient(180deg, #fff3c9, #efd48b);
}
.toggle-chip.fade.active {
  border-color: #8f8474;
  color: #4f463c;
  background: rgba(120, 112, 102, 0.16);
}
.add {
  margin-bottom: 10px;
  display: grid;
  gap: 6px;
}
.add textarea {
  width: 100%;
  margin-top: 6px;
}

/* ---- 響應式：窄螢幕與手機端 ---- */
@media (max-width: 960px) {
  .rel-shell {
    height: auto;
  }
  .view-web {
    flex: none;
  }
  .web-stage-grid,
  .web-stage-grid.has-drawer {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
  }
  .web-canvas-wrap {
    height: 54vh;
    min-height: 360px;
  }
  .bond-drawer {
    height: auto;
    overflow-y: visible;
  }
  .view-roster,
  .view-memories {
    overflow-y: visible;
    padding-right: 0;
  }
}

@media (max-width: 640px) {
  .gilded-topbar {
    padding: 5px 6px;
  }
  .view-tabs {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .view-tab {
    justify-content: center;
    padding: 6px 4px;
    font-size: 0.82rem;
    gap: 3px;
  }
  .ai-bell-strip {
    width: 100%;
    justify-content: center;
  }
  .capsule-row {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 2px;
    width: 100%;
  }
  .capsule-btn {
    flex: none;
    white-space: nowrap;
  }
  .web-search-wrap {
    flex: 1 1 100%;
    width: 100%;
  }
  .web-canvas-wrap {
    height: 48vh;
    min-height: 320px;
  }
  .roster-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

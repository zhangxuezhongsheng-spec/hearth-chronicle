<script setup lang="ts">
// 人際關係的人物詳情（二級視窗）：左半邊是形象圖，右半邊是對方眼中的羈絆銘牌、所在、按鈕，
// 下面分成「概況」「共同記憶」「近況與性經歷」三個分頁。由星圖卷軸／名冊卡片點開。
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  BOND_TIER_META,
  BOND_TYPE_META,
  ensureBondState,
  solidityTier,
  type BondTypeMeta,
  type RelationshipBondState,
} from '@/engine/bondWeb'
import { evaluateNpcAge, MAX_EDITABLE_AGE, MIN_EDITABLE_AGE, npcAgeTooltip } from '@/engine/age'
import { isLover, isSpouse } from '@/engine/campEvents'
import { hasStoryConfession } from '@/engine/storyRomance'
import { genderName, GENDER_IDS, locationName, raceName } from '@/engine/data'
import { formatTime } from '@/engine/state'
import { nameOf as npcName } from '@/engine/social'
import { npcRecord, npcTitle } from '@/engine/npcs'
import { NOBLE_RANK_LABEL } from '@/engine/npcProfessions'
import { canPromote } from '@/engine/promoteNpc'
import { canLive, isFollowed, livingNpcs, newsOf, newsText } from '@/engine/npcLife'
import { formatTraceSentence, tracesOf, visitedPlacesOf } from '@/engine/npcTrace'
import { genderSwapBlock } from '@/engine/genderSwap'
import { encounterText, sexRecordItems, sexRecordOf } from '@/engine/sexRecord'
import { npcLine } from '@/engine/storyBoard'
import { playBondSever, playBondTransitionChime } from '@/fx/bondWebSfx'
import { useGame } from '@/stores/game'
import { useContent, VANILLA_NAME } from '@/stores/content'
import { useSettings } from '@/stores/settings'
import { portraitKey, usePortraits } from '@/stores/portraits'
import AppDialog from './AppDialog.vue'
import NameTag from './NameTag.vue'
import PortraitBox from './PortraitBox.vue'
import MemoryList from './MemoryList.vue'
import GameIcon from './ui/GameIcon.vue'

export type DetailTab = 'info' | 'memories' | 'life'

/** ids：人際關係目前順序，‹ › 與左右鍵照這個順序換人 */
const props = defineProps<{
  id: string | null
  where: string
  ids: string[]
  initialTab?: DetailTab
}>()
const emit = defineEmits<{ close: []; open: [id: string] }>()

const game = useGame()
const settings = useSettings()
const content = useContent()

// 角色線（engine/storyBoard.ts）：這個人開頭的特殊任務走到哪裡；還沒解鎖的只算數量
const line = computed(() => (props.id && game.state ? npcLine(game.state, props.id, settings.storyBoard) : undefined))
const lineCount = (k: string) => line.value?.filter((x) => x.status === k).length ?? 0
const LINE_MARK: Record<string, string> = { done: '✓ 完成', failed: '✗ 失敗', active: '▶ 進行中', now: '● 可以接', soon: '○ 快要' }

const s = computed(() => game.state!)
const r = computed(() => (props.id ? s.value.relationships?.[props.id] : undefined))
const rec = computed(() => (props.id ? npcRecord(s.value, props.id) : undefined))
const member = computed(() => (props.id ? s.value.party.find((m) => m.id === props.id) : undefined))
const pcName = computed(() => s.value.party.find((m) => m.isPlayer)?.name ?? '主角')
const nameOf = (id: string) => npcName(s.value, id)

// 開啟或換人時確保羈絆狀態已同步
watch(
  () => props.id,
  (nextId) => {
    if (nextId && game.state) ensureBondState(game.state, nextId)
  },
  { immediate: true },
)

const bond = computed<RelationshipBondState | null>(() => {
  if (!props.id || !r.value) return null
  return r.value.bond ?? ensureBondState(s.value, props.id)
})
const bondMeta = computed<BondTypeMeta | null>(() => (bond.value ? (BOND_TYPE_META[bond.value.type] ?? BOND_TYPE_META.acquaintance) : null))
const bondTier = computed(() => (bond.value ? solidityTier(bond.value.solidity) : null))
const pastBondMetas = computed<BondTypeMeta[]>(() => {
  if (!bond.value) return []
  return bond.value.pastBonds
    .filter((bt) => bt !== bond.value!.type)
    .map((bt) => BOND_TYPE_META[bt])
    .filter((m): m is BondTypeMeta => !!m)
})

const transitionInfo = computed(() => {
  const b = bond.value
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

const nobleBadge = computed(() => {
  const rank = rec.value?.nobleRank
  if (rank) return `👑 ${NOBLE_RANK_LABEL[rank]}`
  if (rec.value?.profession === 'noble' || rec.value?.tags?.some((t) => t === 'noble' || t === 'royal')) return '👑 貴族'
  return ''
})

const ageEval = computed(() => {
  void game.stepTick
  if (!props.id) return null
  return evaluateNpcAge(s.value, props.id, rec.value)
})
const ageTip = computed(() => (ageEval.value ? npcAgeTooltip(ageEval.value) : ''))

/** 名字旁邊的一行：職業或身分、等級、性別、年齡、種族 */
const identity = computed(() => {
  const m = member.value
  const x = rec.value
  const parts = [
    m ? `Lv.${m.level}` : x ? `${npcTitle(x)}${x.kind === 'adventurer' || x.level ? ` Lv.${x.level}` : ''}` : '',
    gender.value ? genderName(gender.value) : '',
    m?.race ? raceName(m.race) : x?.race ? raceName(x.race) : '',
  ]
  return parts.filter(Boolean).join('・')
})
const gender = computed(() => rec.value?.gender ?? '')
const swapped = computed(() => !!(props.id && s.value.npcs?.[props.id]?.genderSwap))
/** 性格：人際關係記的，沒有時看隊伍裡的角色或 NPC 自己的資料 */
const personality = computed(() => r.value?.personality || member.value?.personality || rec.value?.personality || '')

const tab = ref<DetailTab>(props.initialTab ?? 'info')
watch(
  () => [props.id, props.initialTab] as const,
  ([, initTab]) => {
    tab.value = initTab ?? 'info'
    editing.value = false
    swapping.value = false
    moreOpen.value = false
  },
)

// ---- 羈絆操作：AI 深度解讀、當面表白定情、保持距離中止轉變 ----
const refiningAiId = ref<string | null>(null)
const refiningAi = computed(() => !!props.id && refiningAiId.value === props.id)
async function onRefineBondWithAi() {
  const targetId = props.id
  if (!targetId || refiningAiId.value) return
  refiningAiId.value = targetId
  try {
    const res = await game.refineBondWithAi(targetId)
    if (res.ok) playBondTransitionChime(0)
  } finally {
    if (refiningAiId.value === targetId) refiningAiId.value = null
  }
}

const canConfess = computed(() => {
  if (!props.id || !transitionInfo.value?.awaitingCeremony) return false
  if (transitionInfo.value.tr.to !== 'lover') return false
  if (hasStoryConfession(props.id)) return false
  if (isLover(s.value, props.id) || isSpouse(s.value, props.id)) return false
  const stored = s.value.npcs?.[props.id]
  if (stored?.dead || stored?.hostile) return false
  if (bond.value?.type === 'enemy' || bond.value?.type === 'rival') return false
  const mem = member.value
  if (mem && (mem.bond === 'slave' || mem.bond === 'captive' || mem.bond === 'guest')) return false
  return true
})

function onConfirmConfession() {
  if (!props.id || !r.value || !canConfess.value) return
  if (!confirm(`要向「${r.value.name}」當面表白心意、正式定情成為戀人嗎？`)) return
  if (game.confirmBondConfession(props.id)) {
    playBondTransitionChime(0)
  }
}

function onCancelTransition() {
  if (!props.id || !r.value || !transitionInfo.value) return
  const toLabel = transitionInfo.value.toMeta.label
  if (
    !confirm(
      `確定要與「${r.value.name}」保持現有分寸，中止正走向「${toLabel}」的關係轉變嗎？\n（已累積的此次轉變進度將歸零，日後仍可透過新的共同經歷重新萌生羈絆）`,
    )
  ) {
    return
  }
  game.cancelBondTransition(props.id)
  playBondSever(0)
}

// ---- ‹ › 換上一個／下一個人（鍵盤左右鍵也可以） ----
const pos = computed(() => (props.id ? props.ids.indexOf(props.id) : -1))
function step(d: number) {
  const next = props.ids[pos.value + d]
  if (pos.value >= 0 && next) emit('open', next)
}
const root = ref<HTMLElement | null>(null)
function onKey(e: KeyboardEvent) {
  if (!props.id || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey) return
  const t = e.target as HTMLElement | null
  if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return
  // 只在人物詳情是最上層的視窗時換人（形象圖放大、工作台開著時不要）
  const top = [...document.querySelectorAll('dialog[open]')].at(-1)
  if (!root.value || !top?.contains(root.value)) return
  e.preventDefault()
  step(e.key === 'ArrowLeft' ? -1 : 1)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// 沒有形象圖時左欄縮成窄欄，右邊吃滿
const portraits = usePortraits()
const hasPic = computed(() => {
  if (!props.id) return false
  const k = portraitKey(s.value, props.id)
  return !!portraits.urls[k] || !!portraits.jobs[k]
})

// ---- 按鈕與勾選 ----
const inParty = computed(() => !!props.id && s.value.party.some((m) => m.id === props.id))
const followable = computed(() => !!rec.value && !rec.value.dead && canLive(rec.value))
const followed = computed(() => !!props.id && isFollowed(s.value, props.id))
const living = computed(() => {
  void s.value.time.day
  void s.value.npcLife
  return !!props.id && livingNpcs(s.value).some((x) => x.id === props.id)
})
const pairable = computed(() => !!props.id && !!s.value.npcLife?.pairs?.includes(props.id))
const news = computed(() => (props.id ? [...newsOf(s.value, props.id)].reverse() : []))
const recentTraces = computed(() => (props.id ? [...tracesOf(s.value, props.id)].reverse().slice(0, 8) : []))
const visitedPlaces = computed(() =>
  props.id ? visitedPlacesOf(s.value, props.id, rec.value).filter((v) => v.lastDay > 0).slice(0, 10) : [],
)
const newsSourceTag = (src?: string) => (src === 'recorded' ? '真實行動' : src === 'visited' ? '曾訪地雜事' : src === 'schedule' ? '日程實況' : '')
const unpolished = computed(() => news.value.slice(0, 3).some((n) => !n.story))
// 有成人向私生活的近況交給「性經歷記錄」的來源寫
const newsFeature = computed(() => (news.value.some((n) => !n.story && n.adult) ? 'sexlog' : 'life'))
const promotable = computed(() => {
  void content.version
  return !!props.id && canPromote(s.value, props.id)
})
function promote() {
  if (!props.id || !r.value) return
  if (!confirm(`把「${r.value.name}」存成目前世界的固定 NPC？之後可以在內容頁籤的「固定 NPC」編輯。`)) return
  game.promoteNpc(props.id)
  if (!game.error) game.flash(`已把「${r.value.name}」存成固定 NPC`)
}
const moreOpen = ref(false)

// 歡愉的惡作劇：改隨機 NPC 的性別（固定 NPC 不開放，見 engine/genderSwap.ts）
const swappable = computed(() => !!props.id && !genderSwapBlock(s.value, props.id))
const swapping = ref(false)
const swapTo = ref('')
function startSwap() {
  moreOpen.value = false
  swapping.value = true
  swapTo.value = GENDER_IDS.find((g) => g !== gender.value) ?? ''
}
function doSwap() {
  if (!props.id || !r.value || !swapTo.value) return
  if (
    !confirm(
      `歡愉的惡作劇：把「${r.value.name}」變成${genderName(swapTo.value)}？\n外貌會照新的性別重新寫一份（之後可以再編輯），預設的內衣跟著換，身上其他的衣服不會換；目前的形象圖會退成舊版。以前的日誌與記憶不會改，交給 AI 時會說明性別改過了。`,
    )
  ) {
    return
  }
  game.swapNpcGender(props.id, swapTo.value)
  swapping.value = false
}

// ---- 編輯關係 ----
const editing = ref(false)
const draft = reactive({
  age: 20 as number | string,
  appearance: '',
  personality: '',
  toPlayer: '',
  aliases: '',
  others: [] as { id: string; text: string }[],
})
const others = computed(() => Object.values(s.value.relationships ?? {}).filter((x) => x.id !== props.id))
function startEdit() {
  if (!r.value) return
  tab.value = 'info'
  editing.value = true
  draft.age = ageEval.value?.age ?? 20
  draft.appearance = r.value.appearance
  draft.personality = personality.value
  draft.toPlayer = r.value.toPlayer
  draft.aliases = (r.value.aliases ?? []).join('、')
  draft.others = Object.entries(r.value.toOthers ?? {}).map(([id, text]) => ({ id, text }))
}
const nextAvailableOtherId = computed(() => {
  const used = new Set(draft.others.map((o) => o.id))
  return others.value.find((x) => !used.has(x.id))?.id ?? null
})
function addOtherRelation() {
  if (!nextAvailableOtherId.value) return
  draft.others.push({ id: nextAvailableOtherId.value, text: '' })
}
function saveEdit() {
  if (!props.id) return
  const parsedAge = Number(draft.age)
  if (Number.isFinite(parsedAge) && parsedAge >= MIN_EDITABLE_AGE && parsedAge <= MAX_EDITABLE_AGE) {
    const rounded = Math.round(parsedAge)
    if (ageEval.value && rounded !== ageEval.value.age) {
      game.editNpcAge(props.id, rounded)
    }
  }
  game.editRelationship(props.id, {
    appearance: draft.appearance.trim(),
    ...(draft.personality.trim() && draft.personality.trim() !== personality.value ? { personality: draft.personality.trim() } : {}),
    toPlayer: draft.toPlayer.trim(),
    aliases: draft.aliases.split(/[、,，]/).map((x) => x.trim()),
    toOthers: Object.fromEntries(draft.others.map((o) => [o.id, o.text.trim()])),
  })
  editing.value = false
}

// ---- AI 提議的關係更新（這個人的） ----
const suggestions = computed(() => (s.value.suggestions ?? []).filter((x) => x.npc === props.id))
const suggestionDraft = reactive<Record<string, string>>({})

// ---- 共同記憶（只列有這個人的，新的在前；清單與主畫面的冒險記憶共用 MemoryList.vue） ----
const memories = computed(() =>
  (s.value.memories ?? []).filter((m) => props.id && m.participants.includes(props.id)).slice().reverse(),
)
const indelibleMemCount = computed(
  () => memories.value.filter((m) => !m.faded && (m.indelible || m.importance >= 3 || m.pinned)).length,
)
const fadedMemCount = computed(() => memories.value.filter((m) => !!m.faded).length)

const showLife = computed(
  () => settings.sexRecords || news.value.length > 0 || recentTraces.value.length > 0 || visitedPlaces.value.length > 0,
)
</script>

<template>
  <AppDialog :open="!!id && !!r" :title="r?.name ?? ''" icon="heart" width="1060px" @close="emit('close')">
    <template #head>
      <span v-if="pos >= 0 && ids.length > 1" class="nav">
        <button class="small" :disabled="pos <= 0" title="上一個人（←）" aria-label="上一個人" @click="step(-1)">‹</button>
        <span class="small muted">{{ pos + 1 }} / {{ ids.length }}</span>
        <button class="small" :disabled="pos >= ids.length - 1" title="下一個人（→）" aria-label="下一個人" @click="step(1)">›</button>
      </span>
    </template>

    <div v-if="id && r" ref="root" class="detail" :class="{ nopic: !hasPic }">
      <!-- 左半邊：形象圖 -->
      <div class="pic">
        <PortraitBox :id="id" size="fill" />
      </div>

      <!-- 右半邊 -->
      <div class="info">
        <div class="name-line">
          <NameTag :id="id" />
          <span v-if="nobleBadge" class="noble-chip">{{ nobleBadge }}</span>
          <span v-if="inParty" class="party-chip">⚔️ 隨隊同伴</span>
          <span class="small muted">{{ identity }}</span>
          <span v-if="ageEval" class="age-chip" :title="ageTip">{{ ageEval.age }}歲</span>
          <span v-if="swapped" class="small muted">（歡愉的惡作劇改過性別）</span>
        </div>

        <!-- 對方眼中的你：12 類關係徽章 ＋ 連線成因短簽 ＋ 堅硬程度 5 格銘刻條 ＋ 過往淵源 -->
        <div
          v-if="bond && bondMeta && bondTier"
          class="bond-hero"
          :style="{ '--bond-c': bondMeta.color, '--bond-glow': bondMeta.glowColor }"
        >
          <div class="bond-hero-top">
            <span class="bond-medallion" :title="`${bondMeta.tier >= 0 ? `${BOND_TIER_META[bondMeta.tier].label}｜` : ''}${bondMeta.desc}`">
              <span class="bm-ic">{{ bondMeta.icon }}</span>
              <span class="bm-lbl">{{ bondMeta.label }}<template v-if="bondMeta.tier >= 0"> · {{ BOND_TIER_META[bondMeta.tier].shortLabel }}</template></span>
            </span>
            <span v-if="bond.causeTag" class="bond-cause" :title="`羈絆成因：${bond.causeTag}`">
              「{{ bond.causeTag }}」
            </span>
          </div>

          <div class="solidity-block" :title="`${bondTier.label}：${bondTier.desc}`">
            <div class="solidity-head">
              <span class="solidity-title">
                <span class="sol-k">堅硬程度</span>
                <b class="sol-tier">{{ bondTier.label }}</b>
              </span>
              <span class="engraved-bar" role="img" :aria-label="`堅硬程度：${bondTier.label}（5 格中佔 ${bondTier.level} 格）`">
                <i v-for="n in 5" :key="n" class="seg" :class="{ on: n <= bondTier.level }" />
              </span>
            </div>
            <div class="shield-note">🛡️ {{ shieldNote(bond) }}</div>
          </div>

          <div v-if="pastBondMetas.length" class="past-row">
            <span class="past-k">過往淵源</span>
            <span
              v-for="pm in pastBondMetas"
              :key="pm.id"
              class="past-badge"
              :style="{ '--pm-c': pm.color }"
              :title="`昔日曾為「${pm.label}」`"
            >{{ pm.icon }} {{ pm.label }}</span>
          </div>
        </div>

        <div class="small muted facts">
          <span><GameIcon name="pin" :size="12" /> {{ where }}</span>
          <span v-if="r.firstMet">初次見面：{{ formatTime(r.firstMet.time) }}・{{ locationName(r.firstMet.location) }}</span>
        </div>

        <!-- 按鈕一排；勾選另外一排放在下面 -->
        <div class="acts">
          <button class="small" :class="{ primary: editing }" @click="editing ? (editing = false) : startEdit()">
            <GameIcon name="edit" :size="13" /> {{ editing ? '取消編輯' : '編輯' }}
          </button>
          <button
            v-if="settings.npcLife && followable"
            class="small"
            :class="{ primary: followed }"
            :title="
              followed
                ? '取消關注（羈絆夠深、留在家裡或離隊的夥伴照樣會自己成長）'
                : living
                  ? '關注：每隔幾天有一則近況（這個人不用關注也會自己成長：升級、換裝、受傷休養）'
                  : '關注：不在你身邊時也會自己成長（升級、換裝、受傷休養），每隔幾天有一則近況'
            "
            @click="game.setFollowed(id, !followed)"
          ><GameIcon name="star" :size="13" /> {{ followed ? '已關注' : '關注' }}</button>
          <button
            v-if="settings.npcLife && unpolished && settings.ready(newsFeature)"
            class="small"
            title="請 AI 依他的性格與和你的記憶，把近況寫成一段"
            @click="game.polishNews([id])"
          ><GameIcon name="feather" :size="13" /> 近況寫成一段</button>
          <div v-if="promotable || (swappable && !swapping)" class="more">
            <button
              class="small"
              :class="{ on: moreOpen }"
              aria-label="更多"
              title="存成固定 NPC、歡愉的惡作劇"
              @click="moreOpen = !moreOpen"
            ><GameIcon name="more" :size="15" /> 更多</button>
            <div v-if="moreOpen" class="menu" @click="moreOpen = false">
              <button
                v-if="promotable"
                class="small ghost"
                :title="
                  (content.readOnly ? `${VANILLA_NAME}不能直接修改：會自動建立自己的世界，這場遊戲也改用它。` : '') +
                  '把這個人目前的樣子（能力值、技能、特質、裝備、出沒的地方）存進目前的世界，之後可以在內容頁籤編輯；羈絆與記憶延續'
                "
                @click="promote"
              ><GameIcon name="bookmark" :size="13" /> 存成固定 NPC</button>
              <button
                v-if="swappable && !swapping"
                class="small ghost"
                title="歡愉的惡作劇：改變這個人的性別（只有隨機產生的人可以；固定 NPC 的劇情照原本的性別寫）"
                @click.stop="startSwap"
              >🎭 歡愉的惡作劇</button>
            </div>
          </div>
        </div>

        <div v-if="settings.npcLife && settings.npcPairs && !inParty" class="checks small">
          <label
            class="check"
            title="成人向：這個人的私生活會不會和別人發生關係——一夜情、替人性侍奉、娼妓接客，以及和其他認識的 NPC（兩個人都打開、住在同一座城才會）。預設關閉，關著時只會自慰。羈絆深厚達門檻以上的人也只會自慰（設定 → 遊戲規則 → NPC）"
          >
            <input
              type="checkbox"
              :checked="pairable"
              @change="game.setNpcPairs(id, ($event.target as HTMLInputElement).checked)"
            /> 可以和別人發生關係（成人向）
          </label>
        </div>

        <div v-if="swapping" class="row small swap">
          把{{ r.name }}變成
          <select v-model="swapTo">
            <option v-for="g in GENDER_IDS" :key="g" :value="g" :disabled="g === gender">{{ genderName(g) }}</option>
          </select>
          <button class="small primary" :disabled="!swapTo" @click="doSwap">施展</button>
          <button class="small ghost" @click="swapping = false">取消</button>
        </div>

        <nav class="tabs">
          <button :class="{ on: tab === 'info' }" @click="tab = 'info'">概況</button>
          <button :class="{ on: tab === 'memories' }" @click="tab = 'memories'; editing = false">
            共同記憶 <span class="muted">{{ memories.length }}</span>
          </button>
          <button v-if="showLife" :class="{ on: tab === 'life' }" @click="tab = 'life'; editing = false">
            近況與性經歷
          </button>
        </nav>

        <!-- 分頁內容：自己捲動，上面的名字、羈絆銘牌、按鈕、分頁列不動 -->
        <div class="tabbody">
          <!-- 概況 -->
          <template v-if="tab === 'info'">
            <!-- 關係轉變鎖定狀態卡 -->
            <section
              v-if="transitionInfo"
              class="transition-card"
              :class="{ ceremony: transitionInfo.awaitingCeremony }"
              :style="{
                '--from-c': transitionInfo.fromMeta.color,
                '--to-c': transitionInfo.toMeta.color,
              }"
            >
              <div class="tr-head">
                <span class="tr-route">
                  <span class="tr-node">{{ transitionInfo.fromMeta.icon }} {{ transitionInfo.fromMeta.label }}</span>
                  <span class="tr-arrow" aria-hidden="true">──▶</span>
                  <span class="tr-node to">{{ transitionInfo.toMeta.icon }} {{ transitionInfo.toMeta.label }}</span>
                </span>
                <span class="tr-pct">{{ transitionInfo.pct }}%</span>
              </div>

              <div class="tr-track" role="progressbar" :aria-valuenow="transitionInfo.pct" aria-valuemin="0" aria-valuemax="100">
                <div class="tr-fill fx-loop" :style="{ width: `${transitionInfo.pct}%` }" />
              </div>

              <p class="tr-lock-note">
                🔒 轉變方向已鎖定（完成前不會分叉至其他正面關係；若遭遇重大背叛則直接崩斷）
              </p>
              <p class="tr-hint">✦ 推進指引：{{ transitionInfo.toMeta.advanceHint }}</p>

              <!-- 戀人進度滿 100%：浪漫玫瑰金橫幅 -->
              <div v-if="transitionInfo.awaitingCeremony" class="ceremony-banner">
                <div class="ceremony-text">
                  <template v-if="id && hasStoryConfession(id)">
                    📖 該角色擁有專屬個人劇情表白，請透過其角色劇情完成定情。
                  </template>
                  <template v-else-if="inParty">
                    🌙 今晚營地長休夜話將觸發心意表白！
                  </template>
                  <template v-else>
                    🌹 彼此情意已然滿溢，只待你親口許下定情之約！
                  </template>
                </div>
                <div v-if="canConfess" class="ceremony-acts">
                  <button class="small ceremony-btn" @click="onConfirmConfession">
                    💍 當面表白定情
                  </button>
                </div>
              </div>

              <div class="tr-footer">
                <button class="small keep-dist-btn" @click="onCancelTransition">
                  保持距離（中止此次轉變）
                </button>
              </div>
            </section>

            <!-- 對方內心獨白卡 ＋ AI 深度解讀羈絆 -->
            <section v-if="bond" class="inner-card">
              <div class="inner-head">
                <span class="inner-title">
                  <span>🕯️ 對方內心獨白</span>
                  <span v-if="bond.aiRefinedDay" class="ai-tag" :title="`於第 ${bond.aiRefinedDay} 天完成 AI 深度解讀`">
                    ✦ AI 解讀
                  </span>
                </span>
                <button
                  class="small ai-refine-btn"
                  :disabled="refiningAi"
                  title="請 AI 結合所有共同記憶與性格，提煉專屬連線成因金句與細膩內心獨白"
                  @click="onRefineBondWithAi"
                >
                  {{ refiningAi ? '⏳ 正在解讀羈絆…' : '✨ AI 深度解讀羈絆' }}
                </button>
              </div>
              <blockquote class="inner-quote">{{ bond.innerView }}</blockquote>
            </section>

            <div v-for="sg in suggestions" :key="sg.id" class="suggestion small">
              <div class="muted">AI 提議更新「與{{ pcName }}的關係」（目前：{{ r.toPlayer || '—' }}）</div>
              <textarea v-model="suggestionDraft[sg.id]" rows="2" :placeholder="sg.text" />
              <div class="row">
                <button class="small primary" @click="game.acceptSuggestion(sg.id, suggestionDraft[sg.id] || sg.text)">採用</button>
                <button class="small" @click="game.rejectSuggestion(sg.id)">不採用</button>
              </div>
            </div>

            <div v-if="line" class="line-box small">
              <div class="row line-head">
                <b>角色線</b>
                <span>
                  <span class="st-done">完成 {{ lineCount('done') }} 段</span>
                  <template v-if="lineCount('active')">・<span class="st-active">進行中 {{ lineCount('active') }} 段</span></template>
                  <template v-if="lineCount('now')">・<span class="st-now">可以接 {{ lineCount('now') }} 段</span></template>
                  <template v-if="lineCount('soon')">・<span class="st-soon">快要能接 {{ lineCount('soon') }} 段</span></template>
                </span>
              </div>
              <div class="steps" :aria-label="`角色線：${line.length} 段裡完成 ${lineCount('done')} 段`">
                <span v-for="x in line" :key="x.def.id" :class="x.status" :title="x.status === 'locked' ? '之後' : x.def.title" />
              </div>
              <ul class="plain line-list">
                <li v-for="x in line.filter((y) => y.status !== 'locked')" :key="x.def.id" :class="`st-${x.status}`">
                  <span>{{ LINE_MARK[x.status] }}</span>
                  <span>
                    {{ x.def.title }}
                    <span v-if="x.status === 'now'" class="muted">（找{{ r.name }}就會出現）</span>
                    <span v-if="x.status === 'soon'" class="muted">
                      ：{{ x.needs.filter((n) => !n.ok).map((n) => `${n.label}（${n.have}）`).join('、') }}
                    </span>
                  </span>
                </li>
                <li v-if="lineCount('locked')" class="st-locked">
                  <span>・ 之後</span>
                  <span>還有 {{ lineCount('locked') }} 段，完成前面的劇情之後才知道</span>
                </li>
              </ul>
            </div>

            <dl v-if="!editing" class="small">
              <dt>外貌</dt><dd>{{ r.appearance || '—' }}</dd>
              <dt>性格</dt><dd>{{ personality || '—' }}</dd>
              <dt>與{{ pcName }}</dt><dd>{{ r.toPlayer || '—' }}</dd>
              <template v-if="Object.keys(r.toOthers ?? {}).length">
                <dt>與他人</dt>
                <dd>
                  <div v-for="(text, oid) in (r.toOthers ?? {})" :key="oid">{{ nameOf(String(oid)) }}：{{ text }}</div>
                </dd>
              </template>
              <template v-if="r.aliases?.length"><dt>別名</dt><dd>{{ r.aliases.join('、') }}</dd></template>
            </dl>

            <form v-else class="edit small" @submit.prevent="saveEdit">
              <label>
                年齡（歲） <span class="muted">（{{ ageTip || `${MIN_EDITABLE_AGE}～${MAX_EDITABLE_AGE} 歲` }}）</span>
                <input
                  v-model.number="draft.age"
                  type="number"
                  :min="MIN_EDITABLE_AGE"
                  :max="MAX_EDITABLE_AGE"
                  step="1"
                  class="age-input"
                />
              </label>
              <label>外貌<textarea v-model="draft.appearance" rows="3" /></label>
              <label>性格 <span class="muted">（AI 照這個演；空白時不改）</span><textarea v-model="draft.personality" rows="2" maxlength="200" /></label>
              <label>與{{ pcName }}的關係<textarea v-model="draft.toPlayer" rows="2" /></label>
              <label>別名（以頓號分隔）<input v-model="draft.aliases" /></label>
              <div>與他人的關係</div>
              <div v-for="(o, i) in draft.others" :key="i" class="row">
                <select v-model="o.id">
                  <option
                    v-for="other in others"
                    :key="other.id"
                    :value="other.id"
                    :disabled="other.id !== o.id && draft.others.some((x) => x.id === other.id)"
                  >{{ other.name }}</option>
                  <option v-if="!others.some((x) => x.id === o.id)" :value="o.id">{{ nameOf(o.id) }}</option>
                </select>
                <input v-model="o.text" style="flex: 1" />
                <button type="button" class="small" @click="draft.others.splice(i, 1)">刪除</button>
              </div>
              <button v-if="nextAvailableOtherId" type="button" class="small" @click="addOtherRelation">
                ＋ 新增關係
              </button>
              <div class="row">
                <button class="small primary" type="submit">儲存</button>
                <button class="small" type="button" @click="editing = false">取消</button>
              </div>
            </form>
          </template>

          <!-- 共同記憶 -->
          <template v-else-if="tab === 'memories'">
            <div v-if="memories.length" class="mem-summary small">
              <span>共 {{ memories.length }} 段記憶</span>
              <span v-if="indelibleMemCount" class="ms-gold">🔒 永不磨滅 {{ indelibleMemCount }}</span>
              <span v-if="fadedMemCount" class="ms-fade">🌫️ 已淡忘 {{ fadedMemCount }}</span>
            </div>
            <p v-if="!memories.length" class="small muted">還沒有和{{ r.name }}一起的記憶。</p>
            <MemoryList
              :items="memories"
              :reset-key="id"
              :catalyst-ids="bond?.transition?.catalystMemoryIds"
              :core-bond-type="bond?.type"
            />
          </template>

          <!-- 近況與性經歷 -->
          <template v-else>
            <template v-if="news.length">
              <h4>近況</h4>
              <div v-for="n in news.slice(0, 10)" :key="`${n.day}-${n.text}`" class="small news">
                <span class="news-head">
                  第 {{ n.day }} 天
                  <span v-if="n.place" class="place-chip">📍 {{ n.place }}</span>
                  <span v-if="newsSourceTag(n.source)" class="src-chip">{{ newsSourceTag(n.source) }}</span>
                </span>
                <div>{{ newsText(n) }}</div>
              </div>
            </template>
            <template v-if="recentTraces.length">
              <h4>近期真實行動足跡</h4>
              <div
                v-for="(t, idx) in recentTraces"
                :key="`${t.day}-${t.hour ?? 0}-${t.placeName}-${idx}`"
                class="small news trace-row"
              >
                <span class="muted">
                  第 {{ t.day }} 天<template v-if="t.hour !== undefined"> {{ String(t.hour).padStart(2, '0') }}:00</template>
                </span>
                <span class="place-chip">📍 {{ t.placeName }}</span>
                <span>{{ formatTraceSentence(t) }}</span>
              </div>
            </template>
            <template v-if="visitedPlaces.length">
              <h4>去過的地方</h4>
              <div class="visited-tags small">
                <span v-for="v in visitedPlaces" :key="v.placeName" class="place-chip">
                  {{ v.placeName }}（第 {{ v.lastDay }} 天）
                </span>
              </div>
            </template>
            <template v-if="settings.sexRecords">
              <h4>性經歷</h4>
              <dl class="small">
                <template v-for="x in sexRecordItems(s, id)" :key="x.label">
                  <dt>{{ x.label }}</dt><dd>{{ x.value }}</dd>
                </template>
              </dl>
              <div v-for="e in sexRecordOf(s, id).recent" :key="`${e.day}-${e.report}`" class="small news">
                {{ encounterText(e) }}
              </div>
            </template>
          </template>
        </div>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
/* 左半邊是形象圖，右半邊是資料；窄的時候（手機）上下排 */
.detail {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.15fr);
  gap: 18px;
  align-items: start;
}
/* 沒有形象圖：左欄縮成窄欄（生成／上傳），右邊吃滿 */
.detail.nopic {
  grid-template-columns: 190px minmax(0, 1fr);
}
/* 電腦版：左右兩欄都不超過視窗高度；形象圖不動，右邊只有分頁內容捲動 */
.pic {
  position: sticky;
  top: 0;
  max-height: calc(100vh - 140px);
  overflow-y: auto;
}
.info {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  max-height: calc(100vh - 140px);
}
.info > * {
  flex: none;
}
.info > .tabbody {
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  gap: 10px;
  align-content: start;
  padding-right: 4px;
}
.nav {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.nav button {
  min-width: 30px;
  padding: 0 8px;
}
.nav + :deep(.close) {
  margin-left: 8px;
}
@media (max-width: 760px) {
  .detail,
  .detail.nopic {
    grid-template-columns: minmax(0, 1fr);
  }
  .pic {
    max-width: 220px;
    justify-self: center;
    width: 100%;
    position: static;
    max-height: none;
    overflow: visible;
  }
  .info {
    max-height: none;
  }
  .info > .tabbody {
    overflow: visible;
  }
}

.name-line {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: var(--fs-lg);
}
.noble-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #5e2c82;
  background: linear-gradient(180deg, #f9efff, #ead6fc);
  border: 1px solid #b584dc;
}
.party-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #1f5c35;
  background: rgba(52, 168, 108, 0.14);
  border: 1px solid rgba(46, 138, 86, 0.48);
}
.age-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #6b461f;
  background: rgba(180, 128, 56, 0.14);
  border: 1px solid rgba(164, 114, 48, 0.42);
  cursor: help;
}
.age-input {
  max-width: 140px;
}

/* 對方眼中的你：燙金羊皮紙羈絆銘牌卡 */
.bond-hero {
  display: grid;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 6px;
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--bond-c) 12%, #fff9ea), #f3e4bf 62%, #e9d3a3);
  border: 1px solid color-mix(in srgb, var(--bond-c) 50%, #9b7740);
  box-shadow:
    inset 0 1px 0 rgba(255, 252, 240, 0.72),
    0 2px 8px rgba(68, 44, 18, 0.12);
}
.bond-hero-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.bond-medallion {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 11px;
  border-radius: 999px;
  background: linear-gradient(180deg, #2d2116, #1b130c);
  border: 1.5px solid var(--bond-c);
  box-shadow: 0 0 10px var(--bond-glow), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  color: var(--bond-c);
  font-size: 0.9rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.bm-ic {
  font-size: 0.95em;
  line-height: 1;
}
.bond-cause {
  font-family: var(--font-story);
  font-size: 0.96rem;
  font-weight: 700;
  color: #462a13;
  line-height: 1.35;
}

.solidity-block {
  display: grid;
  gap: 4px;
  padding-top: 4px;
  border-top: 1px dashed rgba(138, 102, 50, 0.36);
}
.solidity-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.solidity-title {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 0.84rem;
}
.sol-k {
  color: var(--muted);
}
.sol-tier {
  color: #6f3c0f;
  letter-spacing: 0.04em;
}
.engraved-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.engraved-bar .seg {
  display: inline-block;
  width: 22px;
  height: 7px;
  border-radius: 2px;
  background: rgba(98, 72, 38, 0.16);
  border: 1px solid rgba(132, 98, 48, 0.45);
  transition: background 0.2s ease, box-shadow 0.2s ease;
}
.engraved-bar .seg.on {
  background: linear-gradient(180deg, #f3ce77, #c2882b);
  border-color: #8b5a14;
  box-shadow: 0 0 6px rgba(217, 165, 74, 0.55);
}
.shield-note {
  font-size: 0.78rem;
  color: #5e4429;
  line-height: 1.4;
}

.past-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  padding-top: 4px;
  border-top: 1px dashed rgba(138, 102, 50, 0.3);
  font-size: 0.78rem;
}
.past-k {
  color: var(--muted);
}
.past-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(255, 250, 236, 0.75);
  border: 1px solid color-mix(in srgb, var(--pm-c) 45%, #a88a5a);
  color: color-mix(in srgb, var(--pm-c) 42%, #3a2310);
  font-weight: 600;
}

/* 關係轉變鎖定狀態卡 */
.transition-card {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 6px;
  background: linear-gradient(180deg, #fff9ea, #f2e2bc);
  border: 1px solid #c39649;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 2px 8px rgba(92, 60, 22, 0.1);
}
.transition-card.ceremony {
  background: linear-gradient(160deg, #fff5f7, #f9e3e9 52%, #f7e4c5);
  border-color: #d97794;
  box-shadow: 0 0 14px rgba(244, 63, 94, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.tr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.tr-route {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 0.86rem;
  font-weight: 700;
}
.tr-node {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(34, 24, 15, 0.9);
  color: var(--from-c);
  border: 1px solid var(--from-c);
  font-size: 0.82rem;
}
.tr-node.to {
  color: var(--to-c);
  border-color: var(--to-c);
}
.tr-arrow {
  color: #9e6b29;
  font-weight: 800;
}
.tr-pct {
  font-size: 0.84rem;
  font-weight: 800;
  color: #8a4a1e;
  font-variant-numeric: tabular-nums;
}
.tr-track {
  position: relative;
  height: 9px;
  border-radius: 999px;
  background: #2b1e14;
  border: 1px solid #7d5b2d;
  overflow: hidden;
}
.tr-fill {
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
.tr-lock-note {
  margin: 0;
  font-size: 0.77rem;
  color: #6b481f;
  line-height: 1.45;
}
.tr-hint {
  margin: 0;
  font-size: 0.8rem;
  color: #4f3720;
  line-height: 1.45;
}
.ceremony-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 5px;
  background: linear-gradient(135deg, rgba(244, 63, 94, 0.13), rgba(245, 196, 81, 0.22));
  border: 1px solid rgba(214, 92, 126, 0.62);
}
.ceremony-text {
  font-size: 0.84rem;
  font-weight: 700;
  color: #8b2042;
}
.ceremony-btn {
  background: linear-gradient(180deg, #db5478, #a82e52);
  border-color: #7c1c39;
  color: #fff5f8;
  font-weight: 700;
  box-shadow: 0 2px 8px rgba(168, 46, 82, 0.3);
}
.ceremony-btn:hover:not(:disabled) {
  color: #fff;
  filter: brightness(1.08);
  border-color: #f7b6c8;
}
.tr-footer {
  display: flex;
  justify-content: flex-end;
}
.keep-dist-btn {
  font-size: 0.78rem;
  color: #73543a;
  border-color: rgba(140, 106, 68, 0.55);
  background: rgba(255, 250, 238, 0.55);
}
.keep-dist-btn:hover:not(:disabled) {
  color: #8c2f23;
  border-color: #b45a4a;
}

/* 對方內心獨白卡 */
.inner-card {
  display: grid;
  gap: 6px;
  padding: 9px 12px;
  border-radius: 6px;
  background: linear-gradient(180deg, #fdf6e3, #f3e4c2);
  border: 1px solid color-mix(in srgb, var(--border) 88%, transparent);
  border-left: 3px solid #b88435;
}
.inner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.inner-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82rem;
  font-weight: 700;
  color: #6b4118;
}
.ai-tag {
  font-size: 11px;
  padding: 0 6px;
  border-radius: 999px;
  background: linear-gradient(180deg, #fff2c2, #e9c97a);
  border: 1px solid #bd8b2d;
  color: #6b3f08;
}
.ai-refine-btn {
  font-size: 0.78rem;
  border-color: #b88435;
  color: #6e3d0f;
  background: linear-gradient(180deg, #fff5d6, #ecd296);
  font-weight: 700;
}
.ai-refine-btn:hover:not(:disabled) {
  border-color: #8a4a1e;
  color: #4d2608;
  filter: brightness(1.04);
}
.inner-quote {
  margin: 0;
  font-family: var(--font-story);
  font-size: 0.95rem;
  line-height: 1.65;
  color: #3d2817;
}

/* 共同記憶頂部統計 */
.mem-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 4px;
  background: rgba(122, 90, 42, 0.08);
  border: 1px solid rgba(184, 149, 90, 0.4);
  color: var(--muted);
}
.ms-gold {
  color: #7c4b0c;
  font-weight: 700;
}
.ms-fade {
  color: #6e6458;
}

/* 保留原有結構樣式 */
.line-box {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 6px 10px;
  display: grid;
  gap: 5px;
}
.line-head {
  justify-content: space-between;
  gap: 4px 10px;
}
.steps {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}
.steps span {
  width: 18px;
  height: 7px;
  border-radius: 2px;
  border: 1px solid var(--border);
  background: color-mix(in srgb, currentColor 6%, transparent);
}
.steps .done {
  background: var(--good);
  border-color: var(--good);
}
.steps .failed {
  background: var(--danger);
  border-color: var(--danger);
}
.steps .active,
.steps .now {
  background: var(--accent);
  border-color: var(--accent);
}
.steps .soon {
  background: repeating-linear-gradient(45deg, var(--accent) 0 3px, transparent 3px 6px);
  border-color: var(--accent);
}
.line-list {
  display: grid;
  gap: 2px;
}
.line-list li {
  border: none;
  padding: 0;
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 6px;
}
.st-done {
  color: var(--good);
}
.st-failed {
  color: var(--danger);
}
.st-active,
.st-now {
  color: var(--accent);
}
.st-soon {
  color: var(--accent);
  opacity: 0.85;
}
.st-locked {
  color: var(--muted);
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}
.facts :deep(.game-icon) {
  vertical-align: -0.15em;
}
.acts {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.acts button,
.menu button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.more {
  position: relative;
  margin-left: auto;
}
.more > button.on {
  border-color: var(--accent);
  color: var(--accent);
}
.menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 5;
  display: grid;
  gap: 2px;
  padding: 4px;
  min-width: 180px;
  background: linear-gradient(180deg, #f4e7c6, #e6d2a4);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 6px 18px #0005;
}
.menu button {
  justify-content: flex-start;
  width: 100%;
}
.checks {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  align-items: center;
}
.check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.swap {
  gap: 6px;
  align-items: center;
}
.tabs {
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--border);
  margin-top: 2px;
}
.tabs button {
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: none;
  padding: 5px 12px;
}
.tabs button.on {
  border-bottom-color: var(--accent);
  color: var(--accent);
  font-weight: bold;
}
dl {
  display: grid;
  grid-template-columns: 5em minmax(0, 1fr);
  gap: 4px 10px;
  margin: 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
h4 {
  margin: 4px 0 2px;
  font-size: var(--fs-sm, 0.9rem);
  color: var(--accent);
}
.news {
  margin-bottom: 4px;
  display: grid;
  gap: 2px;
}
.news-head {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-weight: 700;
}
.trace-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.visited-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.place-chip {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 99px;
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  font-size: 0.85em;
  font-weight: normal;
}
.src-chip {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 99px;
  border: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.8em;
  font-weight: normal;
}
.edit {
  display: grid;
  gap: 6px;
}
.edit label {
  display: grid;
  gap: 2px;
}
.edit textarea {
  width: 100%;
}
.suggestion {
  display: grid;
  gap: 4px;
  padding: 6px 8px;
  border: 1px dashed var(--accent);
  border-radius: var(--radius);
}
.suggestion textarea {
  width: 100%;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
</style>

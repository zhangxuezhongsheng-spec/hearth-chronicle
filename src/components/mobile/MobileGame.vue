<script setup lang="ts">
import {stateCalendar} from '@/engine/calendar'
import DungeonBook from '../tabletop/DungeonBook.vue'
import VillageStreet from '../tabletop/VillageStreet.vue'
import Dungeon3DStage from '../dungeon3d/Dungeon3DStage.vue'
import { is3DDungeonArea, pendingDungeonModeChoice } from '@/engine/dungeonMeta'
import TravelDialog from '../TravelDialog.vue'
import AppDialog from '../AppDialog.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cellName, linkTargetName } from '@/engine/grid'
import { TALK_RANGE } from '@/engine/population'
import { shopTitle } from '@/engine/shopNames'
import { shopPlace, shopTypeForCell } from '@/engine/trade'
import { tavernAudio, type TavernAudioState } from '@/engine/tavernAudio'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { useAchievements } from '@/stores/achievements'
import CombatView from '../CombatView.vue'
import IntentPanel from '../IntentPanel.vue'
import LogView from '../LogView.vue'
import MapPanel from '../MapPanel.vue'
import NegotiationPanel from '../NegotiationPanel.vue'
import PeoplePanel from '../PeoplePanel.vue'
import PlacePanel from '../PlacePanel.vue'
import RestPanel from '../RestPanel.vue'
import RoadPanel from '../RoadPanel.vue'
import CampActivityOverlay from '../camp/CampActivityOverlay.vue'
import CampRestTheatre from '../camp/CampRestTheatre.vue'
import GuildQuestBoard3D from '../guild/GuildQuestBoard3D.vue'
import DebateDeckDialog from '../debate/DebateDeckDialog.vue'
import DebateStageOverlay from '../debate/DebateStageOverlay.vue'
import TabletopNpcLocator from '../tabletop/TabletopNpcLocator.vue'
import { eventDialogOpen, openEvents } from '../events/eventQueue'
import GameIcon from '../ui/GameIcon.vue'
import type { IconName } from '../ui/iconPaths'
import BottomSheet from './BottomSheet.vue'
import { OPEN_ACTION_EVENT, guardExit } from './mobile'

// 手機版的冒險畫面（寬度 720px 以下，見 docs/MOBILE_UI.md）：
// 上：狀態列（只看）→ 地圖（探索時大、閱讀時縮成一條）→ 日誌與主動行動列 → 情境按鈕 → 底部分頁列。
// 這裡、休息、設施、更多用半屏面板；隊伍與更多裡的功能是全螢幕頁面（App 的對話框，手機上自動全螢幕）。
export type MobileOpen = 'party' | 'relations' | 'notebook' | 'craft' | 'contract' | 'slaves' | 'saves' | 'settings' | 'prompts' | 'content' | 'home' | 'quickload' | 'logsettings'
const props = defineProps<{
  hud: { day: number; clock: string; daytime: boolean; place: string; money: string; crime: { text: string; title: string } | null }
  events: number
  blockingEvent: boolean
  badges: { party: boolean; relations: number; notebook: number; contract: boolean }
  enslaved: boolean
  /** 主角擁有奴隸：「更多」裡多一項「奴隸」 */
  ownsSlaves?: boolean
}>()
const emit = defineEmits<{ open: [what: MobileOpen] }>()

const game = useGame()
const settings = useSettings()
const achievements = useAchievements()
const s = computed(() => game.state!)
const storyTravel=ref(false)
const storyVisible=computed(()=>!!s.value?.dungeonStory && s.value.dungeonStory.id===s.value.location && !s.value.road && !s.value.special && !s.value.side && !s.value.combat && !pendingDungeonModeChoice(s.value))
watch(storyVisible,on=>{
  if(on)game.acquireWorldPause('mobile-story')
  else {storyTravel.value=false;game.releaseWorldPause('mobile-story')}
},{immediate:true})
onBeforeUnmount(()=>game.releaseWorldPause('mobile-story'))
const inCombat = computed(() => !!s.value.combat)
const inCampMap = computed(() => game.inCampMap)

// ── 冒險日誌懸浮氣泡球與抽屜：地圖佔滿整個主視口，日誌收進可隨意拖動的氣泡球，有新正文回饋時發亮提示
const logOpen = ref(false)
const logGlow = ref(false)
const logUnread = ref(0)
const area = computed(() => game.area)
const cell = computed(() => game.cell)

function openLogDrawer() {
  logOpen.value = true
  logGlow.value = false
  logUnread.value = 0
}
function closeLogDrawer() {
  logOpen.value = false
}
function toggleLogDrawer() {
  if (logOpen.value) closeLogDrawer()
  else openLogDrawer()
}

// ── 氣泡球位置與自由拖動（支援任意移動與記憶位置，旋轉螢幕自動防越界）
const LOG_ORB_POS_KEY = 'elondia.mobileLogOrbPos'
const ORB_SIZE = 54
function clampOrbPos(x: number, y: number) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844
  return {
    x: Math.max(8, Math.min(vw - ORB_SIZE - 8, x)),
    y: Math.max(48, Math.min(vh - ORB_SIZE - 68, y)),
  }
}
function loadOrbPos() {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844
  const fallback = clampOrbPos(vw - ORB_SIZE - 12, vh - ORB_SIZE - 132)
  try {
    const raw = localStorage.getItem(LOG_ORB_POS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as { x?: number; y?: number }
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return clampOrbPos(parsed.x, parsed.y)
    }
  } catch {
    // 忽略儲存讀取失敗
  }
  return fallback
}
const orbPos = ref(loadOrbPos())
const orbDragging = ref(false)
const ORB_DRAG_THRESHOLD = 14
let orbDragState: { pointerId: number; startX: number; startY: number; origX: number; origY: number; moved: boolean } | null = null
let skipNextClick = false
let skipClickTimer: ReturnType<typeof setTimeout> | null = null

function clearSkipNextClick() {
  skipNextClick = false
  if (skipClickTimer !== null) {
    clearTimeout(skipClickTimer)
    skipClickTimer = null
  }
}
function armSkipNextClick() {
  clearSkipNextClick()
  skipNextClick = true
  skipClickTimer = setTimeout(() => {
    skipNextClick = false
    skipClickTimer = null
  }, 400)
}
function releaseOrbCapture(el: EventTarget | null, pointerId: number) {
  try {
    (el as HTMLElement | null)?.releasePointerCapture?.(pointerId)
  } catch {
    // 忽略 WebView 釋放指標捕獲時的例外
  }
}

function onOrbPointerDown(e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  clearSkipNextClick()
  orbDragState = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    origX: orbPos.value.x,
    origY: orbPos.value.y,
    moved: false,
  }
  const el = e.currentTarget as HTMLElement | null
  try {
    el?.setPointerCapture?.(e.pointerId)
  } catch {
    // 忽略部分 Android WebView setPointerCapture 例外，避免阻斷後續點擊
  }
}
function onOrbPointerMove(e: PointerEvent) {
  if (!orbDragState || orbDragState.pointerId !== e.pointerId) return
  const dx = e.clientX - orbDragState.startX
  const dy = e.clientY - orbDragState.startY
  if (!orbDragState.moved && Math.hypot(dx, dy) >= ORB_DRAG_THRESHOLD) {
    orbDragState.moved = true
    orbDragging.value = true
  }
  if (orbDragState.moved) {
    orbPos.value = clampOrbPos(orbDragState.origX + dx, orbDragState.origY + dy)
  }
}
function onOrbPointerUp(e: PointerEvent) {
  if (!orbDragState || orbDragState.pointerId !== e.pointerId) return
  const wasMoved = orbDragState.moved
  releaseOrbCapture(e.currentTarget, e.pointerId)
  orbDragState = null
  orbDragging.value = false
  armSkipNextClick()
  if (wasMoved) {
    try {
      localStorage.setItem(LOG_ORB_POS_KEY, JSON.stringify(orbPos.value))
    } catch {
      // 忽略寫入失敗
    }
  } else {
    toggleLogDrawer()
  }
}
function onOrbPointerCancel(e?: PointerEvent) {
  if (e) releaseOrbCapture(e.currentTarget, e.pointerId)
  orbDragState = null
  orbDragging.value = false
}
function onOrbClick() {
  if (skipNextClick) {
    clearSkipNextClick()
    return
  }
  toggleLogDrawer()
}
function onViewportResize() {
  orbPos.value = clampOrbPos(orbPos.value.x, orbPos.value.y)
}

// ── 情境按鈕：旅途中往前走；站在設施（或有事可做的格子）上時打開設施面板
// 郊外與各生態區的純行走地磚一律視為普通平地，避免野外每跨一格就在底部反覆彈出／收起「查看林地／高草叢」導致地圖視口頻繁重排卡頓
const PLAIN = new Set([
  'floor', 'wall', 'water', 'road',
  'grass', 'tallgrass', 'trail', 'alley', 'plaza', 'bridge', 'carpet', 'yard',
  'sand', 'snow', 'grave_ground', 'castle_floor', 'ash_ground', 'swamp_ground',
  'encounter', 'elite',
])
const place = computed(() => {
  // 房子裡站在大門或樓梯上：直接過去（以前一律是「查看房屋」，手機出不了門）
  if (area.value.kind === 'home' && cell.value?.kind === 'link') return { verb: '前往', name: linkTargetName(s.value) ?? '別處', go: true }
  if (area.value.kind === 'home') return { verb: '查看', name: '房屋' }
  const k = cell.value?.kind
  if (cell.value?.storyNode) return { verb: '查看', name: '任務點' }
  if (!k || PLAIN.has(k)) return null
  const shop = k === 'inn' ? 'inn' : shopTypeForCell(k)
  const name = (shop && shopTitle(shopPlace(s.value).id, shop)?.name) || cellName(k) || '這裡'
  const building = !!shop || ['guild', 'tavern', 'temple', 'gate', 'brothel', 'lot', 'manor'].includes(k) || k.startsWith('lm_')
  return { verb: building ? '進入' : '查看', name }
})
const onRoad = computed(() => !!s.value.road && area.value.kind === 'road')
const roadBusy = computed(() => !!s.value.roadEvent || !!s.value.combat || !!s.value.pendingMasterEvent || !!s.value.standoff || !!s.value.pendingAction || game.judging)
const roadEnd = computed(() => (s.value.position?.x ?? 0) >= area.value.width - 1)

// ── 手機端 3D 街道（新手村三橋街與室內、河谷鎮河岸區／議事區）：支援陀螺儀傾斜移動、虛擬搖桿、點擊尋路、雙指縮放與 2D 平面自由切換
const villageArea = computed(() =>
  area.value.kind==='wild'||(area.value.key.startsWith('dawnlight/') && (area.value.indoor || area.value.key==='dawnlight/gate' || area.value.key==='dawnlight/palace')) || /^rhineburg\/(gate|avenue|lower|noble|palace)(_|$)/.test(area.value.key) || /^soriel\/(pilgrim|market|sanctum|harbor)(_|$)/.test(area.value.key) || /^rivervale\/(bank|upper)(_|$)/.test(area.value.key)
  || (area.value.key.startsWith('novice_village/') && (area.value.indoor || area.value.key === 'novice_village/square')),
)
const villageFlat = ref(false)
const villageExpand = ref(false)
const villageTravel = ref(false)
const dungeonFlat = ref(false)
const dungeon3dArea = computed(() => is3DDungeonArea(area.value) && !onRoad.value)
const dungeon3dView = computed(() => !inCombat.value && !storyVisible.value && ((dungeon3dArea.value && !dungeonFlat.value) || pendingDungeonModeChoice(s.value)))
watch(() => s.value?.location, () => { dungeonFlat.value = false })
const villageView = computed(() =>
  villageArea.value && !villageFlat.value && !onRoad.value && !inCampMap.value && !inCombat.value && !storyVisible.value,
)
watch(villageArea, (on) => {
  if (!on) {
    villageExpand.value = false
    villageTravel.value = false
  }
})
function onVillageTalk(npcId: string) {
  game.focusedNpcId = npcId
  sheet.value = 'here'
}

// ── 半屏面板
type Sheet = 'here' | 'rest' | 'place' | 'locate' | 'more'
const sheet = ref<Sheet | null>(null)
// 休息、設施面板自己有標題（與說明），面板上不再寫一次
const SHEET_TITLE: Record<Sheet, string> = { here: '這裡', rest: '', place: '', locate: '查找 NPC / 建築', more: '更多' }
const sheetTitle = computed(() => (sheet.value ? SHEET_TITLE[sheet.value] : ''))
function toggleSheet(k: Sheet) {
  sheet.value = sheet.value === k ? null : k
}
function onLocated() {
  sheet.value = null
  logOpen.value = false
}
// 手機版展開「這裡」（身邊的人）或「查找」面板時自動暫停世界時間與周邊人物移動，避免清單不斷跳動無法選取；關閉面板後若原本未手動暫停則自動恢復
const PEOPLE_PAUSE_TOKEN = 'mobile-people-sheet'
watch(
  () => !inCombat.value && (sheet.value === 'here' || sheet.value === 'locate'),
  (viewingPeople) => {
    if (viewingPeople) game.acquireWorldPause(PEOPLE_PAUSE_TOKEN)
    else game.releaseWorldPause(PEOPLE_PAUSE_TOKEN)
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => {
  game.releaseWorldPause(PEOPLE_PAUSE_TOKEN)
  if (game.dialogueNpcId) game.closeNpcDialogue(false)
})
watch(sheet, (next, prev) => {
  if (prev === 'here' && next !== 'here' && (game.dialogueNpcId || game.focusedNpcId)) {
    game.closeNpcDialogue(false)
  }
})
// 「這裡的人」的「主動行動」：關掉底部面板，展開懸浮日誌抽屜讓主動行動列直接出現
const onOpenAction = () => {
  sheet.value = null
  openLogDrawer()
}
// 冒險畫面上沒有面板時按返回鍵：先提示，兩秒內再按一次才離開遊戲
guardExit(() => game.flash('再按一次返回鍵離開遊戲'))
onBeforeUnmount(() => guardExit(null))
// 換區（出城／進城／進出建築／上下樓／旅行等）：自動收起場所、此處與休整半屏面板
watch(() => (game.state ? `${area.value.key}|${game.state.location}|${game.state.road ? 'road' : ''}` : ''), () => {
  if (sheet.value && sheet.value !== 'more') sheet.value = null
})
// 換了格子、開始戰鬥：設施面板關掉（內容已經不是同一個地方）
watch(() => `${area.value.key}|${s.value.position?.x},${s.value.position?.y}`, () => { if (sheet.value === 'place') sheet.value = null })
watch(inCombat, (on) => {
  if (on) {
    sheet.value = null
    logOpen.value = false
  }
})
watch(storyVisible, (on) => {
  if (on) logOpen.value = false
})
watch(
  () => !!game.activeDebate || game.debateLoading,
  (on) => {
    if (on) {
      sheet.value = null
      logOpen.value = false
    }
  },
)
// 3D 街道點擊公會櫃檯時展開設施抽屜；委託公告欄走全螢幕 3D 物理木板（GuildQuestBoard3D），不拉出底部抽屜
watch(() => game.guildDialog, (v) => { if (v === 'desk' && !sheet.value) sheet.value = 'place' })
watch(sheet, (v) => { if (!v && game.guildDialog === 'desk') game.guildDialog = null })

const nearby = computed(() => {
  const px = s.value.position?.x ?? 0
  const py = s.value.position?.y ?? 0
  let count = 0
  for (const p of game.hereBase) {
    if (Math.max(Math.abs(p.x - px), Math.abs(p.y - py)) <= TALK_RANGE) count++
  }
  return count
})
/** 談判進行中：「這裡」按鈕上一個紅點（進行中的事在「這裡」面板） */
const negotiating = computed(() => (s.value.negotiations?.length ?? 0) > 0)
const moreBadge = computed(() => props.badges.relations + props.badges.notebook + (props.badges.contract ? 1 : 0))
type MoreItem = { icon: IconName; label: string; open?: MobileOpen; run?: () => void; badge?: number | string }
const moreItems = computed<MoreItem[]>(() => [
  { icon: 'search', label: '查找', run: () => { sheet.value = 'locate' } },
  { icon: 'heart', label: '關係', open: 'relations', badge: props.badges.relations },
  { icon: 'crown', label: '爵位與名聲', run: () => game.openNobilityPanel() },
  { icon: 'book', label: '白鸛月報', run: () => game.openNewspaper(), badge: game.unreadNewspaperCount || undefined },
  { icon: 'notebook', label: '筆記', open: 'notebook', badge: props.badges.notebook },
  { icon: 'tools', label: '工藝', open: 'craft' },
  { icon: 'sparkle', label: '生活技藝', run: () => game.openLifeSkillsDialog('skills') },
  { icon: 'fire', label: '自由烹飪', run: () => { if (!game.openCookingMinigame()) game.openLifeSkillsDialog('cooking') } },
  { icon: 'compass', label: '垂釣', run: () => game.openLifeSkillsDialog('fishing') },
  { icon: 'star', label: '骰子與成就', run: () => achievements.openDialog('dice'), badge: achievements.unreadCount || undefined },
  ...(props.enslaved ? [{ icon: 'lock' as IconName, label: '契約', open: 'contract' as MobileOpen, badge: props.badges.contract ? '!' : undefined }] : []),
  ...(props.ownsSlaves ? [{ icon: 'link' as IconName, label: '奴隸', open: 'slaves' as MobileOpen }] : []),
  { icon: 'saves', label: '存讀檔', open: 'saves' },
  { icon: 'save', label: '快存', run: () => void game.quickSave() },
  { icon: 'load', label: '快讀', open: 'quickload' },
  { icon: 'settings', label: '設定', open: 'settings' },
  { icon: 'globe', label: settings.uiLanguage === 'zh-Hans' ? '繁體' : '简体', run: () => { settings.uiLanguage = settings.uiLanguage === 'zh-Hans' ? 'zh-Hant' : 'zh-Hans' } },
  { icon: 'script', label: '提示詞與正則', open: 'prompts' },
  { icon: 'world', label: '世界', open: 'content' },
  { icon: 'home', label: '首頁', open: 'home' },
])
function pickMore(m: MoreItem) {
  // 頁面蓋在「更多」上面，返回後面板還在；直接執行的動作、離開冒險頁的項目關掉面板
  if (m.run) {
    sheet.value = null
    m.run()
    return
  }
  if (m.open === 'prompts' || m.open === 'content' || m.open === 'home' || m.open === 'quickload') sheet.value = null
  if (m.open) emit('open', m.open)
}

// ── 有新的冒險日誌或 AI 正文回饋時，若日誌氣泡球處於收起狀態則點亮發光提示
const latest = computed(() => s.value.reports.at(-1)?.report_id)
const reportCount = computed(() => s.value.reports.length)
const latestNarration = computed(() => (latest.value ? game.narrations[latest.value] : undefined))
const latestNarrationLen = computed(() => latestNarration.value?.text.length ?? 0)
const isNarratingNow = computed(() => latestNarration.value?.status === 'streaming')

watch([reportCount, latest], ([cnt, id], [oldCnt, oldId]) => {
  if (oldId === undefined) return
  if ((cnt > (oldCnt ?? 0) || (id && id !== oldId)) && !logOpen.value) {
    logUnread.value = Math.min(99, logUnread.value + Math.max(1, cnt - (oldCnt ?? cnt - 1)))
    logGlow.value = true
  }
})
watch(latestNarrationLen, (len, oldLen) => {
  if (len > (oldLen ?? 0) && !logOpen.value) {
    logGlow.value = true
    if (logUnread.value === 0) logUnread.value = 1
  }
})
watch(() => !!s.value.pendingAction || !!s.value.pendingMark, (pending) => {
  if (pending && !logOpen.value) {
    logGlow.value = true
    if (logUnread.value === 0) logUnread.value = 1
  }
})

// ── 軟鍵盤打開（文字框拿到焦點）時把底部情境列與分頁列藏起來，把空間全讓給日誌抽屜與輸入框
const root = ref<HTMLElement | null>(null)
const typing = (el: Element | null) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'search', ''].includes(el.type))
const kbOpen = ref(false)
function onFocusIn(e: FocusEvent) {
  if (!typing(e.target as Element)) return
  kbOpen.value = true
}
function onFocusOut(e: FocusEvent) {
  if (!typing(e.target as Element)) return
  setTimeout(() => {
    const now = document.activeElement
    if (!typing(now)) kbOpen.value = false
  }, 200)
}

// ── 手機版背景音樂一鍵靜音控制（與 App.vue 的地區／情境自動切歌同步）
const audioState = ref<TavernAudioState>(tavernAudio.getState())
let unsubAudio: (() => void) | null = null
onMounted(() => {
  unsubAudio = tavernAudio.subscribe((st) => {
    audioState.value = st
  })
  window.addEventListener(OPEN_ACTION_EVENT, onOpenAction)
  window.addEventListener('resize', onViewportResize)
})
onBeforeUnmount(() => {
  clearSkipNextClick()
  unsubAudio?.()
  unsubAudio = null
  window.removeEventListener(OPEN_ACTION_EVENT, onOpenAction)
  window.removeEventListener('resize', onViewportResize)
})
</script>

<template>
  <div ref="root" class="mobile-game" :class="{ typing: kbOpen }" @focusin="onFocusIn" @focusout="onFocusOut">
    <!-- 狀態列：點擊時間可暫停／繼續世界時鐘；右側提供快捷查找與待處理鈴鐺 -->
    <header v-if="!inCombat" class="status">
      <button
        type="button"
        class="cell time-btn"
        :class="{ paused: game.worldPaused }"
        :title="game.worldPaused ? '世界時間已暫停（點擊繼續）' : '點擊暫停／繼續世界時間'"
        @click="game.toggleWorldPause()"
      >
        <GameIcon :name="hud.daytime ? 'sun' : 'moon'" :size="14" :class="hud.daytime ? 'sun' : 'night'" />
        <b>第{{ hud.day }}天 {{ hud.clock }}</b>
        <span v-if="game.worldPaused" class="pause-pill">暫停</span>
      </button>
      <span class="cell place"><GameIcon name="pin" :size="14" /><b>{{ hud.place }}</b></span>
      <span class="cell money"><GameIcon name="coins" :size="14" /><b>{{ hud.money }}</b></span>
      <span v-if="hud.crime" class="cell crime" :title="hud.crime.title"><GameIcon name="siren" :size="14" /><b>{{ hud.crime.text }}</b></span>
      <div class="status-acts">
        <button
          type="button"
          class="status-ico ghost"
          :class="{ on: !audioState.muted }"
          :aria-label="audioState.muted ? '取消靜音' : `靜音（${audioState.trackName}）`"
          :title="audioState.muted ? '點擊取消靜音' : `正在播放：${audioState.trackName}（點擊靜音）`"
          @click="tavernAudio.toggleMute()"
        >
          <span style="font-size:15px;line-height:1" aria-hidden="true">{{ audioState.muted ? '🔇' : '🔊' }}</span>
        </button>
        <button type="button" class="status-ico ghost" :class="{ on: sheet === 'locate' }" aria-label="查找 NPC 與建築" @click="toggleSheet('locate')">
          <GameIcon name="search" :size="18" />
        </button>
        <button v-if="events" type="button" class="bell ghost" :class="{ hot: blockingEvent }" aria-label="待處理" @click="openEvents()">
          <GameIcon name="bell" :size="20" /><span class="badge">{{ events }}</span>
        </button>
      </div>
    </header>
    <div v-if="game.saveWarning" class="error banner">
      <GameIcon name="warning" :size="14" /> {{ game.saveWarning }}
      <button class="small" @click="emit('open', 'saves')">存讀檔</button>
    </div>

    <template v-if="inCombat">
      <!-- 戰鬥：CombatView 的手機版（上方列、戰場、行動區），不顯示狀態列與底部分頁列（計畫 6 節） -->
      <main class="combat"><CombatView @open="emit('open', $event)" /></main>
    </template>
    <template v-else-if="storyVisible">
      <DungeonBook :key="game.sessionRev"
        @settings="emit('open','logsettings')"
        @open-party="emit('open','party')"
        @open-inventory="emit('open','party')"
        @open-character="emit('open','party')"
        @leave="game.suspendDungeonStoryToGate(); storyTravel=true"/>
      <AppDialog :open="storyTravel" title="離開地牢" @close="storyTravel=false">
        <TravelDialog v-if="storyTravel" @close="storyTravel=false"/>
      </AppDialog>
    </template>
    <template v-else>
      <div class="m-body">
        <!-- 地圖：佔滿整個手機主視口；新手村／河谷鎮於手機端自動啟用 3D 街道＋陀螺儀與搖桿操控 -->
        <section class="map" :class="{ 'village-3d': villageView || dungeon3dView, 'village-expanded': (villageView && villageExpand) || dungeon3dView }">
          <div v-if="dungeon3dView" class="village-stage">
            <Dungeon3DStage
              :key="`m-d3d:${area.key}`"
              :blocked="!!sheet || logOpen || villageTravel || storyTravel"
              mobile-mode
              @flat="dungeonFlat = true"
              @leave="storyTravel = true"
              @open-inventory="emit('open', 'party')"
              @open-party="emit('open', 'party')"
              @rest="sheet = 'rest'"
              @place="sheet = 'place'"
              @talk="onVillageTalk"
            />
            <AppDialog :open="storyTravel" title="離開地牢" @close="storyTravel = false">
              <TravelDialog v-if="storyTravel" @close="storyTravel = false" />
            </AppDialog>
          </div>
          <div v-else-if="villageView" class="village-stage">
            <VillageStreet
              :key="area.indoor || area.key.startsWith('camp/') || area.key==='dawnlight/palace' ? area.key : area.key+'-'+stateCalendar(game.state).season"
              :blocked="!!sheet || logOpen || villageTravel || storyTravel"
              :suspended="!!game.activeDebate || game.debateLoading || !!game.campTheatre"
              mobile-mode
              :expanded="villageExpand"
              @atlas="villageTravel = true"
              @flat="villageFlat = true"
              @place="sheet = 'place'"
              @toggle-expand="villageExpand = !villageExpand"
              @talk="onVillageTalk"
            />
          </div>
          <div v-else class="map-body">
            <div v-if="villageArea && villageFlat && !onRoad && !inCampMap" class="village-return-bar">
              <span>目前為 2D 平面視角</span>
              <button type="button" class="small primary" @click="villageFlat = false">🏘 切回 3D 街道</button>
            </div>
            <div v-else-if="dungeon3dArea && dungeonFlat && !onRoad" class="village-return-bar">
              <span>目前為 2D 戰術視角</span>
              <button type="button" class="small primary" @click="dungeonFlat = false">🗡️ 切回 3D 越肩探索</button>
            </div>
            <MapPanel />
            <RoadPanel v-if="s.road && !inCampMap" :compact="area.kind !== 'road'" />
          </div>
        </section>
      </div>

      <!-- 懸浮可隨意拖動的冒險日誌氣泡球：有新正文回饋時發亮提示（3D 地牢模式時隱藏以免遮擋右側觸控按鈕） -->
      <button
        v-if="!dungeon3dView"
        type="button"
        class="log-fab"
        :class="{ glowing: logGlow || isNarratingNow, open: logOpen, dragging: orbDragging }"
        :style="{ left: `${orbPos.x}px`, top: `${orbPos.y}px` }"
        :aria-expanded="logOpen"
        aria-label="冒險日誌（可拖動移動位置）"
        @pointerdown="onOrbPointerDown"
        @pointermove="onOrbPointerMove"
        @pointerup="onOrbPointerUp"
        @pointercancel="onOrbPointerCancel"
        @click="onOrbClick"
      >
        <span v-if="logGlow || isNarratingNow" class="log-fab-halo" aria-hidden="true" />
        <GameIcon name="book" :size="20" />
        <span class="log-fab-txt">日誌</span>
        <i v-if="logUnread > 0 && !logOpen" class="log-fab-badge">{{ logUnread > 9 ? '9+' : logUnread }}</i>
        <i v-else-if="isNarratingNow && !logOpen" class="log-fab-badge pulse">✦</i>
      </button>

      <!-- 懸浮冒險日誌抽屜（保留 v-show 維持捲動位置與輸入焦點） -->
      <div v-show="logOpen" class="log-overlay" @click.self="closeLogDrawer">
        <div class="log-drawer">
          <div class="log-drawer-bar">
            <span class="log-drawer-title"><GameIcon name="book" :size="16" />冒險日誌</span>
            <button type="button" class="ghost small log-drawer-close" @click="closeLogDrawer">收起 ✕</button>
          </div>
          <main class="log-area"><LogView @settings="emit('open', 'logsettings')" /></main>
        </div>
      </div>

      <AppDialog :open="villageTravel" title="世界地圖與啟程" @close="villageTravel = false">
        <TravelDialog v-if="villageTravel" @close="villageTravel = false" />
      </AppDialog>

      <!-- 情境按鈕固定槽位：無論目前是否站在城門／建築上都固定預留此區域高度，避免沙盒地圖搶佔按鈕位置或進出門口時畫面跳動 -->
      <div v-if="inCampMap" class="ctx camp-ctx">
        <button class="primary" @click="game.finishCampAndSleep()"><GameIcon name="moon" :size="16" />安然入睡・迎接新的一天</button>
      </div>
      <div v-else-if="onRoad && s.roadEvent" class="ctx">
        <button class="primary" @click="eventDialogOpen = true"><GameIcon name="bell" :size="16" />決定怎麼應付</button>
      </div>
      <div v-else-if="onRoad" class="ctx two">
        <button class="primary" :disabled="roadBusy || roadEnd" @click="game.move(1, 0)">往前走一天 <GameIcon name="arrowRight" :size="16" /></button>
        <button :disabled="roadBusy || roadEnd" title="遇到事件、戰鬥或抵達時停下" @click="game.walkRoad()">一路走下去</button>
      </div>
      <div v-else-if="place" class="ctx">
        <button v-if="place.go" class="primary" @click="game.crossLink()"><GameIcon name="right" :size="16" />{{ place.verb }}{{ place.name }}</button>
        <button v-else class="primary" @click="toggleSheet('place')">{{ place.verb }}{{ place.name }}</button>
      </div>
      <div v-else class="ctx ctx-empty" aria-hidden="true" />
    </template>

    <nav v-if="!inCombat && !storyVisible" class="tabbar">
      <button :class="{ on: !logOpen && !sheet && !inCombat }" @click="sheet = null; logOpen = false"><GameIcon name="map" :size="22" /><span>地圖</span></button>
      <button @click="sheet = null; emit('open', 'party')"><GameIcon name="users" :size="22" /><span>隊伍</span><i v-if="badges.party" class="dot" /></button>
      <button :class="{ on: sheet === 'rest' }" :disabled="inCombat" @click="toggleSheet('rest')"><GameIcon name="bed" :size="22" /><span>休息</span></button>
      <button :class="{ on: sheet === 'here' }" :disabled="inCombat" @click="toggleSheet('here')"><GameIcon name="message" :size="22" /><span>這裡</span><i v-if="nearby" class="badge gold">{{ nearby }}</i><i v-else-if="negotiating" class="dot" /></button>
      <button :class="{ on: sheet === 'more' }" @click="toggleSheet('more')"><GameIcon name="more" :size="22" /><span>更多</span><i v-if="moreBadge" class="badge gold">{{ moreBadge }}</i></button>
    </nav>

    <!-- 談判的對話框：談判可能從設施面板、這裡的人或酒館開始，對話框掛在這裡才都打得開（列在「這裡」面板） -->
    <NegotiationPanel mode="dialog" />

    <!-- 長休營地非阻塞背景 AI 徽章、就緒提醒與營地整備活動面板 -->
    <CampActivityOverlay mobile @open-party="emit('open', 'party')" />

    <!-- 長休營地夜話 Galgame 劇場與安然入睡過場（與電腦版完全同步） -->
    <CampRestTheatre />

    <!-- 全螢幕 3D 物理木製冒險者公會委託公告欄 -->
    <GuildQuestBoard3D />

    <!-- 全螢幕 3D 爐火舌戰舞台與話術牌組典籍 -->
    <DebateStageOverlay />
    <DebateDeckDialog />

    <BottomSheet :open="!!sheet" :title="sheetTitle" @close="sheet = null">
      <!-- 這裡：身邊的人、進行中的事（談判、特殊任務、委託）、行動備註；走在街上也看得到 -->
      <template v-if="sheet === 'here'">
        <div v-if="game.worldPaused" class="sheet-pause-note">⏸ 查看身邊人物時已暫停周圍移動與時間，關閉後恢復</div>
        <PeoplePanel />
        <PlacePanel part="ongoing" />
        <IntentPanel />
      </template>
      <RestPanel v-else-if="sheet === 'rest'" />
      <PlacePanel v-else-if="sheet === 'place'" part="place" />
      <TabletopNpcLocator v-else-if="sheet === 'locate'" embedded @located="onLocated" />
      <div v-else-if="sheet === 'more'" class="more-grid">
        <button v-for="m in moreItems" :key="m.label" type="button" @click="pickMore(m)">
          <GameIcon :name="m.icon" :size="22" />{{ m.label }}<i v-if="m.badge" class="badge gold">{{ m.badge }}</i>
        </button>
      </div>
    </BottomSheet>
  </div>
</template>

<style scoped>
/* 佔滿整個畫面；頁面本身不捲動，日誌自己捲 */
.mobile-game {
  position: fixed; inset: 0; z-index: 5; display: flex; flex-direction: column;
  width: 100%; max-width: 100vw; overflow: hidden; box-sizing: border-box;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  background: #0f0b08d9;
}
.status {
  flex: none; display: flex; align-items: center; gap: 8px; padding: 5px 10px; min-height: 40px; box-sizing: border-box;
  background: linear-gradient(180deg, #2a2017, #1d1611); border-bottom: 1px solid var(--gold-lo);
  font-size: var(--fs-sm); white-space: nowrap; font-variant-numeric: tabular-nums;
}
.status .cell { display: inline-flex; align-items: center; gap: 4px; color: var(--accent); min-width: 0; }
.status .cell b { color: var(--text); font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.status .time-btn {
  padding: 2px 6px; min-height: 30px; border-radius: 6px; border: 1px solid transparent; background: transparent;
  box-shadow: none; flex: none;
}
.status .time-btn.paused { border-color: rgba(232, 184, 92, 0.6); background: rgba(232, 184, 92, 0.14); }
.status .pause-pill {
  font-size: 10px; padding: 0 4px; border-radius: 4px; background: var(--accent); color: #1b1106; font-weight: 800; line-height: 15px;
}
.status .place { flex: 0 1 auto; }
.status .money b { color: var(--gold-hi); }
.status .night { color: #8ab6ef; }
.status .crime, .status .crime b { color: var(--danger); }
.status-acts { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; flex: none; }
.status-ico { width: 34px; height: 34px; padding: 0; min-height: 0; display: grid; place-items: center; color: var(--gold-hi); border: none; }
.status-ico.on { color: #fff4d2; background: rgba(217, 165, 74, 0.2); border-radius: 6px; }
.status .bell { position: relative; width: 36px; height: 34px; padding: 0; min-height: 0; display: grid; place-items: center; color: var(--gold-hi); border: none; }
.status .bell.hot { color: var(--danger); animation: pulse 1.6s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.55; } }
.banner { flex: none; display: flex; align-items: center; gap: 6px; margin: 0; padding: 6px 12px; font-size: var(--fs-sm); }
.banner button { margin-left: auto; }

.m-body { flex: 1; min-height: 0; min-width: 0; width: 100%; max-width: 100%; display: flex; flex-direction: column; overflow: hidden; box-sizing: border-box; }
.map { flex: 1 1 auto; min-height: 0; min-width: 0; width: 100%; max-width: 100%; height: 100%; max-height: none; border-bottom: none; background: #1a140fe6; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; box-sizing: border-box; }
.map.village-3d { flex: 1 1 auto; height: 100%; max-height: none; overflow: hidden; }
.map.village-3d.village-expanded { flex: 1 1 auto; height: 100%; max-height: none; border-bottom: none; }
.village-stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #1a140f; }
.village-return-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-bottom: 6px; padding: 5px 10px; border-radius: 8px;
  background: rgba(34, 24, 15, 0.9); border: 1px solid rgba(214, 174, 102, 0.45);
  color: #ecd6a8; font-size: var(--fs-xs);
}
.village-return-bar button { min-height: 28px; padding: 2px 10px; font-size: var(--fs-xs); }
.map-body { padding: 6px 6px 8px; min-height: 100%; box-sizing: border-box; display: flex; flex-direction: column; }
/* 地圖區塊裡的面板：手機上不需要外框的邊距，盡可能貼滿畫面 */
.map-body :deep(.panel) { margin-bottom: 0; padding: 8px 8px; flex: 1 1 auto; display: flex; flex-direction: column; }

/* ── 懸浮可拖動冒險日誌氣泡球 ── */
.log-fab {
  position: fixed;
  z-index: 42;
  width: 54px;
  height: 54px;
  min-height: 0;
  padding: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(226, 180, 92, 0.72);
  background: radial-gradient(circle at 32% 28%, rgba(56, 40, 24, 0.95), rgba(24, 17, 11, 0.96));
  color: #f4dfae;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 238, 190, 0.25);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
  transition: transform 0.14s ease, box-shadow 0.25s ease, border-color 0.25s ease;
}
.log-fab.dragging {
  cursor: grabbing;
  transform: scale(1.08);
  transition: none;
}
.log-fab.open {
  border-color: #ffe29a;
  background: radial-gradient(circle at 32% 28%, rgba(92, 62, 26, 0.98), rgba(44, 28, 12, 0.98));
  color: #fff3cf;
}
.log-fab.glowing {
  border-color: #ffe38f;
  color: #fff6d4;
  background: radial-gradient(circle at 32% 28%, rgba(124, 82, 26, 0.98), rgba(56, 35, 13, 0.98));
  animation: log-orb-glow 1.6s ease-in-out infinite;
}
.log-fab-halo {
  position: absolute;
  inset: -6px;
  border-radius: 50%;
  border: 2px solid rgba(255, 224, 130, 0.75);
  pointer-events: none;
  animation: log-orb-ring 1.6s ease-out infinite;
}
.log-fab-txt {
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.04em;
}
.log-fab-badge {
  position: absolute;
  top: -3px;
  right: -3px;
  min-width: 19px;
  height: 19px;
  padding: 0 4px;
  border-radius: 999px;
  box-sizing: border-box;
  background: linear-gradient(180deg, #ffcf62, #e08d1e);
  border: 1.5px solid #2b1808;
  color: #221204;
  font: 800 10.5px/16px system-ui, sans-serif;
  font-style: normal;
  text-align: center;
  box-shadow: 0 2px 8px rgba(255, 200, 74, 0.75);
}
.log-fab-badge.pulse {
  animation: pulse 1.1s ease-in-out infinite;
}
@keyframes log-orb-glow {
  0%, 100% {
    box-shadow: 0 0 10px rgba(255, 208, 92, 0.65), 0 0 22px rgba(246, 174, 52, 0.45), 0 6px 18px rgba(0, 0, 0, 0.6);
  }
  50% {
    box-shadow: 0 0 18px rgba(255, 228, 136, 0.95), 0 0 34px rgba(255, 186, 56, 0.72), 0 6px 20px rgba(0, 0, 0, 0.65);
  }
}
@keyframes log-orb-ring {
  0% { transform: scale(0.92); opacity: 0.85; }
  100% { transform: scale(1.34); opacity: 0; }
}

/* ── 懸浮冒險日誌抽屜 ── */
.log-overlay {
  position: fixed;
  inset: 0;
  z-index: 46;
  background: rgba(8, 5, 3, 0.58);
  backdrop-filter: blur(2px);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  box-sizing: border-box;
}
.log-drawer {
  width: 100%;
  height: 80dvh;
  max-height: calc(100dvh - 36px);
  background: #17120e;
  border-top: 1.5px solid var(--gold-lo);
  border-radius: 14px 14px 0 0;
  box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
}
.log-drawer-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background: linear-gradient(180deg, #2a2017, #1c1510);
  border-bottom: 1px solid rgba(212, 166, 86, 0.35);
}
.log-drawer-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--gold-hi);
  font-size: var(--fs-sm);
  font-weight: 800;
  letter-spacing: 0.06em;
}
.log-drawer-close {
  min-height: 28px;
  padding: 2px 10px;
  font-size: var(--fs-xs);
  color: var(--gold-hi);
  border-color: rgba(212, 166, 86, 0.45);
}
.log-area { flex: 1; min-height: 0; min-width: 0; width: 100%; max-width: 100%; display: flex; flex-direction: column; padding: 6px 6px 4px; box-sizing: border-box; overflow: hidden; }
.log-area :deep(.log) { flex: 1; min-height: 0; min-width: 0; width: 100%; max-width: 100%; margin: 0; padding: 8px 8px 4px; box-sizing: border-box; overflow: hidden; }
.log-area :deep(.log .feed) { flex: 1; height: auto; min-height: 0; min-width: 0; max-height: none; overflow-x: hidden; }
.combat { flex: 1; min-height: 0; min-width: 0; width: 100%; max-width: 100%; display: flex; flex-direction: column; overflow: hidden; }
.combat :deep(.field) { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; border-left: none; border-right: none; border-radius: 0; }

.ctx { flex: none; display: flex; gap: 6px; padding: 8px 10px; min-height: 62px; box-sizing: border-box; border-top: 1px solid var(--border); background: #221a13; }
.ctx.ctx-empty { background: #18120d; border-top-color: rgba(212, 166, 86, 0.16); }
.ctx button { flex: 1; min-height: 46px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-weight: 700; letter-spacing: 0.06em; }
.ctx.two button:last-child { flex: 0 0 auto; font-weight: 400; }

.typing .ctx, .typing .tabbar, .typing .log-fab { display: none; }
.typing .log-drawer { height: 100%; max-height: 100%; border-radius: 0; }
.tabbar { flex: none; display: grid; grid-template-columns: repeat(5, 1fr); background: linear-gradient(180deg, #2a2017, #17110c); border-top: 1px solid var(--gold-lo); }
.tabbar button {
  position: relative; min-height: 56px; padding: 0; display: grid; justify-items: center; align-content: center; gap: 2px;
  background: none; border: none; border-radius: 0; box-shadow: none; color: var(--muted); font-size: var(--fs-xs);
}
.tabbar button :deep(.game-icon) { color: var(--accent); }
.tabbar button.on { color: var(--gold-hi); }
.tabbar button.on::before { content: ''; position: absolute; top: 0; left: 22%; right: 22%; height: 2px; background: var(--accent); }
.badge {
  position: absolute; top: 4px; right: calc(50% - 24px); min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; box-sizing: border-box;
  background: var(--danger); color: #fff; font: 700 11px/17px system-ui, sans-serif; font-style: normal; text-align: center;
}
.badge.gold { background: var(--accent); color: #1a1008; }
.status .bell .badge { top: 0; right: 0; }
.dot { position: absolute; top: 8px; right: calc(50% - 16px); width: 9px; height: 9px; border-radius: 50%; background: var(--danger); }

.sheet-pause-note {
  margin-bottom: 8px; padding: 5px 9px; border-radius: 6px;
  background: rgba(212, 165, 86, 0.14); border: 1px solid rgba(212, 165, 86, 0.36);
  color: var(--gold-hi); font-size: var(--fs-xs); line-height: 1.4;
}
.more-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.more-grid button {
  position: relative; min-height: 72px; display: grid; justify-items: center; align-content: center; gap: 6px; padding: 4px;
  font-size: var(--fs-xs);
}
.more-grid button :deep(.game-icon) { color: var(--accent); }
.more-grid .badge { top: 4px; right: 6px; }

/* 極窄屏（360px 以下）：狀態列與更多網格自動收緊 */
@media (max-width: 380px) {
  .status { gap: 5px; padding: 4px 8px; font-size: var(--fs-xs); }
  .more-grid { grid-template-columns: repeat(3, 1fr); }
}

/* 觸控手機橫屏（例如 844×390、932×430）：地圖全屏展開，日誌改由懸浮氣泡球喚出，底欄與狀態列壓緊 */
@media (max-height: 500px) and (pointer: coarse) and (min-width: 560px) {
  .status { min-height: 34px; padding: 3px 10px; font-size: var(--fs-xs); }
  .map { width: 100%; max-width: none; height: 100%; max-height: none; border-right: none; }
  .map.village-3d { width: 100%; max-width: none; height: 100%; max-height: none; }
  .log-drawer { height: 92dvh; max-height: 96dvh; }
  .log-area { flex: 1; min-width: 0; padding: 4px 6px 2px; }
  .ctx { padding: 5px 10px; min-height: 48px; }
  .ctx button { min-height: 38px; font-size: var(--fs-sm); }
  .tabbar button { min-height: 44px; display: flex; flex-direction: row; justify-content: center; align-items: center; gap: 5px; }
  .badge { top: 2px; right: 12%; }
}
</style>

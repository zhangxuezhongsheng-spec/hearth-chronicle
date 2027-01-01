<script setup lang="ts">
import { computed, defineAsyncComponent, h, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { locationById } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { formatTime } from '@/engine/state'
import { alertLevel, factionName } from '@/engine/security'
import { currentArea } from '@/engine/grid'
import { atMasterHome, houseRefusedToday, mayExtend, mayLeaveHouse } from '@/engine/masterHome'
import { isBound, isEnslaved } from '@/engine/party'
import { masterAllows, masterRefusedToday } from '@/engine/slavery'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { useContent } from '@/stores/content'
import { useAchievements } from '@/stores/achievements'
import AchievementToast from '@/components/AchievementToast.vue'
import OpeningGate from '@/components/opening/OpeningGate.vue'
import type { StoryOriginId } from '@/engine/storyOrigins'
import AppDialog from '@/components/AppDialog.vue'
import ToastHost from '@/components/ToastHost.vue'
import ImagePromptConfirmDialog from '@/components/ImagePromptConfirmDialog.vue'
import CampApiWatchModal from '@/components/camp/CampApiWatchModal.vue'
import { canTurnIn } from '@/engine/materialQuests'
import PartyCards from '@/components/party/PartyCards.vue'
import { ownedSlaves } from '@/engine/ownedSlaves'
import type { CharTab } from '@/components/party/memberInfo'
import EventCenter from '@/components/events/EventCenter.vue'
import UnsavedDialog from '@/components/content/UnsavedDialog.vue'
import type { MobileOpen } from '@/components/mobile/MobileGame.vue'
import { isMobile } from '@/components/mobile/mobile'
import SwipeTabs from '@/components/mobile/SwipeTabs.vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import AmbientLayer from '@/components/fx/AmbientLayer.vue'
import BackgroundLayer from '@/components/fx/BackgroundLayer.vue'
import { edgePulse, floatText, placeCard, tween } from '@/fx/fx'
import { stateKey } from '@/fx/seen'
import type { IconName } from '@/components/ui/iconPaths'
import { eventDialogOpen, openEvents } from '@/components/events/eventQueue'
import { needsSubclassChoice } from '@/engine/subclasses'
import { confirmDiscard, unsavedEdits } from '@/components/content/unsaved'
import { tavernAudio } from '@/engine/tavernAudio'

// 重型頁面與按需視窗（含 3D 桌面舞台、手機舞台、對話框、過場動畫）延遲載入：
// 手機端進入遊戲完全不會下載 Three.js 與 3D 桌面模組，首屏啟動更輕快；並附失敗重試兜底避免斷線白屏
function asyncView(loader: () => Promise<any>, name: string) {
  return defineAsyncComponent({
    loader,
    delay: 120,
    timeout: 25000,
    loadingComponent: {
      render: () => h('div', { class: 'panel', style: 'max-width:480px;margin:48px auto;text-align:center;padding:24px;' }, `正在載入${name}…`),
    },
    errorComponent: {
      render: () => h('div', { class: 'panel error', style: 'max-width:520px;margin:48px auto;text-align:center;padding:24px;display:grid;gap:12px;' }, [
        h('div', `${name}載入失敗（可能是本機開發伺服器剛重啟或網路波動）`),
        h('button', { type: 'button', onClick: () => window.location.reload() }, '重新整理頁面'),
      ]),
    },
    onError(_err, retry, fail, attempts) {
      if (attempts <= 2) setTimeout(retry, 400)
      else fail()
    },
  })
}
function asyncModal(loader: () => Promise<any>, name: string) {
  return defineAsyncComponent({
    loader,
    delay: 150,
    timeout: 25000,
    loadingComponent: {
      render: () => h('div', { style: 'padding:28px 16px;text-align:center;color:var(--muted);' }, `正在載入${name}…`),
    },
    onError(_err, retry, fail, attempts) {
      if (attempts <= 2) setTimeout(retry, 400)
      else fail()
    },
  })
}
const PromptsView = asyncView(() => import('@/components/PromptsView.vue'), '提示詞與世界書')
const ContentView = asyncView(() => import('@/components/ContentView.vue'), '世界管理與編輯器')
const TabletopStage = asyncView(() => import('@/components/tabletop/TabletopStage.vue'), '3D 跑團桌面')
const MobileGame = asyncView(() => import('@/components/mobile/MobileGame.vue'), '冒險介面')
const StoryOriginSelect = asyncView(() => import('@/components/opening/StoryOriginSelect.vue'), '起源選擇')
const NewGameView = asyncView(() => import('@/components/NewGameView.vue'), '建立角色')
const DeprivedCartCutscene = asyncModal(() => import('@/components/opening/DeprivedCartCutscene.vue'), '序章過場')
const DeprivedAssemblyCutscene = asyncModal(() => import('@/components/opening/DeprivedAssemblyCutscene.vue'), '奴隸集合')
const DeprivedBarracksCutscene = asyncModal(() => import('@/components/opening/DeprivedBarracksCutscene.vue'), '營房查房')
const DragonStrikeFx = asyncModal(() => import('@/components/opening/DragonStrikeFx.vue'), '劇情特效')
const DeprivedWeaponCutscene = asyncModal(() => import('@/components/opening/DeprivedWeaponCutscene.vue'), '緊急武裝')
const DeprivedDungeonTorchCutscene = asyncModal(() => import('@/components/opening/DeprivedDungeonTorchCutscene.vue'), '地牢火把')
const LeiaDefeatCutscene = asyncModal(() => import('@/components/opening/LeiaDefeatCutscene.vue'), '劇情過場')
const CaveBossIntroCutscene = asyncModal(() => import('@/components/opening/CaveBossIntroCutscene.vue'), '洞窟過場')
const CaveExitFarewellCutscene = asyncModal(() => import('@/components/opening/CaveExitFarewellCutscene.vue'), '洞窟過場')
const InventoryView = asyncModal(() => import('@/components/items/InventoryView.vue'), '行囊')
const RelationsView = asyncModal(() => import('@/components/RelationsView.vue'), '人際關係')
const NobilityPanel = asyncModal(() => import('@/components/nobility/NobilityPanel.vue'), '爵位與世界名聲')
const NotebookView = asyncModal(() => import('@/components/NotebookView.vue'), '冒險筆記')
const CraftDialog = asyncModal(() => import('@/components/CraftDialog.vue'), '工藝')
const ContractDialog = asyncModal(() => import('@/components/ContractDialog.vue'), '奴隸契約')
const OwnedSlavesDialog = asyncModal(() => import('@/components/OwnedSlavesDialog.vue'), '我的奴隸')
const SaveDialog = asyncModal(() => import('@/components/SaveDialog.vue'), '存檔與讀檔')
const SettingsView = asyncModal(() => import('@/components/SettingsView.vue'), '設定')
const CharacterDialog = asyncModal(() => import('@/components/party/CharacterDialog.vue'), '角色詳情')
const SubClassPanel = asyncModal(() => import('@/components/SubClassPanel.vue'), '職業分支・子職業覺醒')
const CaptiveCompanionDialog = asyncModal(() => import('@/components/party/CaptiveCompanionDialog.vue'), '同行詳情')
const MakeRoomDialog = asyncModal(() => import('@/components/party/MakeRoomDialog.vue'), '隊伍調整')
const DiceAchievementDialog = asyncModal(() => import('@/components/DiceAchievementDialog.vue'), '骰子工坊與成就')
const LifeSkillsDialog = asyncModal(() => import('@/components/LifeSkillsDialog.vue'), '生活技藝與小遊戲')
const CookingMinigameModal = asyncModal(() => import('@/components/cooking/CookingMinigameModal.vue'), '平底鐵鍋自由烹飪')
const SmithingMinigameModal = asyncModal(() => import('@/components/smithing/SmithingMinigameModal.vue'), '爐火打鐵工坊')
const NewspaperModal = asyncModal(() => import('@/components/newspaper/NewspaperModal.vue'), '白鸛月報')
const NewspaperToast = asyncModal(() => import('@/components/newspaper/NewspaperToast.vue'), '白鸛月報送達通知')

const game = useGame()
// 成人向開關變更時重畫遊戲畫面（娼館／按摩店等名稱）
const settings = useSettings()
const achievements = useAchievements()

if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__achievements = achievements
}

// 監聽戰鬥勝利與冒險進度，自動結算成就並解鎖限定 3D 骰子
let lastCombatStatus: string | null = null
watch(
  () => game.state?.combat?.status ?? null,
  (status) => {
    if (status === 'victory' && lastCombatStatus !== 'victory') {
      achievements.recordBattleVictory(game.state)
    }
    lastCombatStatus = status
  },
)
let pendingAchievementEval = false
watch(
  () => [
    stateKey(game.state),
    game.state?.party.length ?? 0,
    game.state?.party[0]?.level ?? 1,
    game.state?.money_cc ?? 0,
    game.state?.time?.day ?? 1,
    game.state?.quests?.length ?? 0,
    Boolean(game.state?.road),
  ] as const,
  ([, , , , , , onRoad], prev) => {
    if (!game.state) {
      pendingAchievementEval = false
      return
    }
    if (onRoad) {
      pendingAchievementEval = true
      return
    }
    const wasOnRoad = prev?.[6] ?? false
    if (wasOnRoad && !pendingAchievementEval) return
    pendingAchievementEval = false
    achievements.evaluateAll(game.state)
  },
  { immediate: true },
)
const inCombat = computed(() => !!game.state?.combat)
const pendingSkills = computed(() => game.state?.party.some((m) => m.pendingAbilityChoices?.length || m.attrPoints > 0 || needsSubclassChoice(m)) ?? false)
const suggestionCount = computed(() => game.state?.suggestions?.length ?? 0)
// 需要回應的事件（事件視窗關著時在上方提醒）
const eventCount = computed(() => game.pendingEventsList.length)
const blockingEvent = computed(() => game.activeEventsList.some((e) => e.blocking))
// 通緝與這裡的衛兵警戒
const crime = computed(() => {
  const s = game.state
  if (!s) return null
  const wanted = Object.keys(s.wanted ?? {})
  if (wanted.length) return { text: '通緝中', title: `被${wanted.map(factionName).join('、')}通緝` }
  const level = alertLevel(s)
  return level ? { text: `警戒 ${level}`, title: `${locationById(s.location).name}的衛兵警戒 ${level}` } : null
})

// ── 特效：金錢滾動與飄字、通緝或警戒升高時畫面邊緣紅一下、換區域時的地名卡（讀檔不算）
const moneyEl = ref<HTMLElement | null>(null)
const moneyShown = ref(game.state?.money_cc ?? 0)
let stopMoney = () => {}
watch(() => [stateKey(game.state), game.state?.money_cc ?? 0] as const, ([key, v], old) => {
  stopMoney()
  const delta = old && old[0] === key ? v - old[1] : 0
  if (!delta) { moneyShown.value = v; return }
  floatText(moneyEl.value, `${delta > 0 ? '+' : '−'}${formatMoney(Math.abs(delta))}`, { color: delta > 0 ? '#ffd34d' : '#ff7a66' })
  stopMoney = tween(moneyShown.value, v, 600, (x) => (moneyShown.value = x))
})
const crimeLevel = computed(() => (game.state ? Object.keys(game.state.wanted ?? {}).length * 10 + alertLevel(game.state) : 0))
watch(() => [stateKey(game.state), crimeLevel.value] as const, ([key, v], old) => {
  if (old && old[0] === key && v > old[1]) edgePulse()
})
const areaInfo = computed(() => {
  const s = game.state
  if (!s) return null
  try {
    const a = currentArea(s)
    return { key: a.key, name: a.name, town: locationById(s.location).name }
  } catch {
    return null
  }
})
// 監看的是字串：陣列每次都是新的，走一步也會觸發，所以只看 key 有沒有變
watch(() => `${stateKey(game.state)}|${areaInfo.value?.key ?? ''}`, (now, old) => {
  const a = areaInfo.value
  const [save, area] = now.split('|')
  const [oldSave, oldArea] = (old ?? '').split('|')
  if (!a || !old || save !== oldSave || !oldArea || area === oldArea) return
  placeCard(a.name, a.name.includes(a.town) ? '' : a.town)
})

type Tab = 'adventure' | 'prompts' | 'content'
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'adventure', label: '冒險', icon: 'map' },
  { id: 'prompts', label: '提示詞與正則', icon: 'script' },
  { id: 'content', label: '世界', icon: 'world' },
]
const tab = ref<Tab>('adventure')
/** 換頁籤：離開世界頁時，世界編輯器有未儲存的修改先問一次 */
async function setTab(t: Tab) {
  if (tab.value === 'content' && t !== 'content' && !(await confirmDiscard())) return
  tab.value = t
}

// 沒有載入遊戲時：首頁、過場後故事／模式選擇、開新遊戲、世界管理、提示詞管理
type Screen = 'home' | 'origin' | 'new' | 'worlds' | 'prompts'
const screen = ref<Screen>('home')
const selectedOrigin = ref<StoryOriginId>('deprived')
async function setScreen(s: Screen) {
  if (screen.value === 'worlds' && s !== 'worlds' && !(await confirmDiscard())) return
  screen.value = s
}
const content = useContent()
// 進入遊戲時切到冒險頁；回到首頁時從首頁開始
watch(() => !!game.state, (inGame) => {
  if (inGame) {
    tab.value = 'adventure'
    showSaves.value = false
  } else screen.value = 'home'
})
// 開場大門黑屏轉場後淡出露出「故事與模式選擇」的柔順黑幕
const openingReveal = ref<'none' | 'solid' | 'fading'>('none')
let revealTimer = 0
let revealRaf1 = 0
let revealRaf2 = 0
function cancelRevealAnim() {
  window.clearTimeout(revealTimer)
  revealTimer = 0
  window.cancelAnimationFrame(revealRaf1)
  revealRaf1 = 0
  window.cancelAnimationFrame(revealRaf2)
  revealRaf2 = 0
}
function enterCreateFromOpening() {
  cancelRevealAnim()
  openingReveal.value = 'solid'
  screen.value = 'origin'
  revealRaf1 = window.requestAnimationFrame(() => {
    revealRaf1 = 0
    revealRaf2 = window.requestAnimationFrame(() => {
      revealRaf2 = 0
      openingReveal.value = 'fading'
      revealTimer = window.setTimeout(() => { openingReveal.value = 'none' }, 780)
    })
  })
}
function chooseOrigin(id: StoryOriginId) {
  selectedOrigin.value = id
  screen.value = 'new'
}

async function goHome() {
  if (!(await confirmDiscard())) return
  closeDialogs()
  await game.toHome()
}
function closeDialogs() {
  charOpen.value = showParty.value = showInventory.value = showRelations.value = showNotebook.value = showCraft.value = showContract.value = showSlaves.value = showSaves.value = showSettings.value = false
  game.closeNobilityPanel()
  game.closeSubclassDialog()
  game.closeNewspaper()
}

const showSettings = ref(false)
/** 打開設定並切到指定的分頁（設定對話框每次打開時讀這一頁） */
function openSettings(page: string) {
  try {
    localStorage.setItem('elondia.settingsPage', page)
  } catch {
    // 記不住分頁時從上次的分頁開始
  }
  showSettings.value = true
}
// 冒險頁面的「AI」泡泡視窗按「完整設定」：打開設定的那一頁
const onOpenSettings = (e: Event) => openSettings(String((e as CustomEvent).detail ?? 'narration'))
const showParty = ref(false)
const showInventory = ref(false)
const showRelations = ref(false)
const showNotebook = ref(false)
const showCraft = ref(false)
/** 奴隸契約（主角身上有契約印記時才有這個按鈕） */
const showContract = ref(false)
const enslaved = computed(() => (game.state ? isEnslaved(game.state) : false))
/** 我的奴隸（主角擁有奴隸時才有這個按鈕；角色詳情可以指定先看哪一位） */
const showSlaves = ref(false)
const slaveFocus = ref('')
const ownsSlaves = computed(() => (game.state ? ownedSlaves(game.state).length > 0 : false))
function openSlaves(id = '') {
  slaveFocus.value = id
  showSlaves.value = true
}
const onOpenSlaves = (e: Event) => openSlaves(String((e as CustomEvent).detail ?? ''))
/** 現在可以請求主人讓你出門、出城或延長許可（按鈕上提示一下） */
const canAskMaster = computed(() => {
  const s = game.state
  if (!s || !isBound(s)) return false
  if (mayExtend(s)) return true
  if (atMasterHome(s)) return !mayLeaveHouse(s) && !houseRefusedToday(s)
  return currentArea(s).kind === 'settlement' && !masterAllows(s) && !masterRefusedToday(s)
})
/** 可以回公會交付的委託 */
const readyQuests = computed(() => (game.state ? game.state.quests.filter((q) => canTurnIn(game.state!, q)).length : 0))
const showSaves = ref(false)
// 角色詳情（分頁）：從角色卡或地圖下方的隊伍卡打開
const charOpen = ref(false)
const charMember = ref('')
const captiveDialogMember = ref<string | null>(null)
const charTab = ref<CharTab>('stats')
const anyAppModalOpen = computed(
  () =>
    showParty.value
    || showInventory.value
    || showRelations.value
    || showNotebook.value
    || showCraft.value
    || (showContract.value && enslaved.value)
    || (showSlaves.value && ownsSlaves.value)
    || showSaves.value
    || showSettings.value
    || charOpen.value
    || !!captiveDialogMember.value
    || !!game.subclassDialogMemberId
    || !!game.makeRoom
    || achievements.dialogOpen
    || game.nobilityPanelOpen
    || game.newspaperModalOpen
    || game.lifeSkillsDialogOpen
    || game.cookingMinigameOpen
    || game.smithingMinigameOpen
    || eventDialogOpen.value,
)
function openCharacter(member: string, tab: CharTab) {
  if (tab === 'stats' && game.state?.party.some((m) => m.id === member && m.bond === 'captive')) {
    charOpen.value = false
    captiveDialogMember.value = member
    return
  }
  charMember.value = member
  charTab.value = tab
  charOpen.value = true
}
/** 事件視窗要打開隊伍：指定了人（升級）就直接開他的角色詳情，有能力要選時開能力分頁 */
function onOpenParty(id?: string) {
  tab.value = 'adventure'
  const m = id ? game.state?.party.find((x) => x.id === id) : undefined
  if (m) openCharacter(m.id, m.pendingAbilityChoices?.length ? 'abilities' : 'stats')
  else showParty.value = true
}
// 白天（6～18 點）顯示太陽，晚上顯示月亮
const daytime = computed(() => { const h = game.state?.time.hour ?? 12; return h >= 6 && h < 18 })
const clock = computed(() => (game.state ? formatTime(game.state.time).split(' ').at(-1) : ''))

// 960～1180 寬：只放得下兩欄，右欄（這裡的人、地點）改成左欄的第二個分頁
const NARROW = '(min-width: 961px) and (max-width: 1180px)'
const narrow = ref(window.matchMedia(NARROW).matches)
let narrowMql: MediaQueryList | null = null
const sideTab = ref<'map' | 'here'>('map')
const showLeft = computed(() => !narrow.value || inCombat.value || sideTab.value === 'map')
const showRight = computed(() => !inCombat.value && (!narrow.value || sideTab.value === 'here'))
const onNarrow = (e: MediaQueryListEvent) => { narrow.value = e.matches }

// ── 手機版（720px 以下）：冒險頁換成 MobileGame，對話框變成全螢幕頁面（AppDialog）
const mobileGame = computed(() => isMobile.value && !!game.state && tab.value === 'adventure')
const desktopTabletop = computed(() => !isMobile.value && !!game.state && tab.value === 'adventure')
watchEffect(() => {
  if (typeof document === 'undefined') return
  if (desktopTabletop.value) document.documentElement.dataset.tabletop = 'on'
  else delete document.documentElement.dataset.tabletop
})
const mobileDim = computed(() => isMobile.value && (game.state ? tab.value !== 'adventure' : screen.value === 'worlds' || screen.value === 'prompts'))
const mobileHud = computed(() => {
  const st = game.state!
  return { day: st.time.day, clock: clock.value ?? '', daytime: daytime.value, place: locationById(st.location).name, money: formatMoney(moneyShown.value), crime: crime.value }
})
const mobileBadges = computed(() => ({ party: pendingSkills.value, relations: suggestionCount.value, notebook: readyQuests.value, contract: canAskMaster.value }))
// 隊伍頁：手機上隊伍與行囊是同一頁的兩個分頁
const partyPage = ref('party')
const PARTY_PAGES = [{ id: 'party', label: '隊伍' }, { id: 'bag', label: '行囊' }]
function onMobileOpen(what: MobileOpen) {
  switch (what) {
    case 'party': partyPage.value = 'party'; showParty.value = true; break
    case 'relations': showRelations.value = true; break
    case 'notebook': showNotebook.value = true; break
    case 'craft': showCraft.value = true; break
    case 'contract': showContract.value = true; break
    case 'slaves': openSlaves(); break
    case 'saves': showSaves.value = true; break
    case 'settings': showSettings.value = true; break
    case 'logsettings': openSettings('models'); break
    case 'prompts': setTab('prompts'); break
    case 'content': tab.value = 'content'; break
    case 'home': void goHome(); break
    case 'quickload': askQuickLoad(); break
  }
}

function askQuickLoad() {
  if (!game.state || confirm('讀取快速存檔？目前的進度會先自動存一份。')) void game.quickLoad()
}

// 快捷鍵：F8 / Ctrl+S 快速存檔，F9 快速讀檔
function onKey(e: KeyboardEvent) {
  const typing = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
  if (e.key === 'F8' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) {
    e.preventDefault()
    if (game.state) void game.quickSave()
  } else if (e.key === 'F9' && !typing && game.state) {
    e.preventDefault()
    askQuickLoad()
  }
}
// 自動保存失敗時，離開頁面前提醒一下
function onLeave(e: BeforeUnloadEvent) {
  // 世界編輯器有未儲存的修改時也提醒
  if (!game.saveWarning && !unsavedEdits.value) return
  e.preventDefault()
  e.returnValue = ''
}
// ── 背景音樂自動路由：依戰鬥／首領戰／長休營地／旅途行軍／8 大地區自動平滑漸變切歌（桌面與手機端共用）
const bgmScene = computed(() => {
  const s = game.state
  if (!s) {
    return { inCombat: false, isBoss: false, isResting: false, isTraveling: false, region: 'central' }
  }
  const combat = s.combat
  const isBoss = !!combat?.combatants.some((c) => c.side === 'enemy' && (c.boss || c.headliner))
  const isResting = !!s.campSession || game.inCampMap
  let areaKind = ''
  try {
    areaKind = currentArea(s).kind
  } catch {
    areaKind = ''
  }
  const isTraveling = !!s.road || areaKind === 'road'
  let region = 'central'
  try {
    region = locationById(s.location)?.region || 'central'
  } catch {
    region = 'central'
  }
  return {
    inCombat: !!combat,
    isBoss,
    isResting,
    isTraveling,
    region,
  }
})
watch(
  () => {
    const b = bgmScene.value
    return `${b.inCombat ? 1 : 0}|${b.isBoss ? 1 : 0}|${b.isResting ? 1 : 0}|${b.isTraveling ? 1 : 0}|${b.region}`
  },
  () => {
    tavernAudio.setScene(bgmScene.value)
  },
  { immediate: true },
)

function onAppFirstGesture() {
  if (!tavernAudio.getState().muted) {
    tavernAudio.ensureStarted()
  }
}

onMounted(() => {
  narrowMql = window.matchMedia(NARROW)
  narrow.value = narrowMql.matches
  narrowMql.addEventListener('change', onNarrow)
  window.addEventListener('elondia:open-settings', onOpenSettings)
  window.addEventListener('elondia:open-slaves', onOpenSlaves)
  window.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', onLeave)
  window.addEventListener('pointerdown', onAppFirstGesture, { once: true, passive: true })
  window.addEventListener('keydown', onAppFirstGesture, { once: true, passive: true })
  window.addEventListener('touchend', onAppFirstGesture, { once: true, passive: true })
  void game.purgeDemoSaves()
})
onBeforeUnmount(() => {
  cancelRevealAnim()
  stopMoney?.()
  narrowMql?.removeEventListener('change', onNarrow)
  narrowMql = null
  window.removeEventListener('elondia:open-settings', onOpenSettings)
  window.removeEventListener('elondia:open-slaves', onOpenSlaves)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('beforeunload', onLeave)
  window.removeEventListener('pointerdown', onAppFirstGesture)
  window.removeEventListener('keydown', onAppFirstGesture)
  window.removeEventListener('touchend', onAppFirstGesture)
})
</script>

<template>
  <header v-if="!(isMobile && game.state) && !desktopTabletop && !(!game.state && (screen === 'home' || screen === 'origin'))" class="top">
    <div class="logo"><GameIcon name="sword" :size="24" /><h1>爐火傳說</h1></div>
    <nav v-if="game.state" class="tabs">
      <button v-for="t in TABS" :key="t.id" :class="{ active: tab === t.id }" @click="setTab(t.id)"><GameIcon :name="t.icon" :size="15" />{{ t.label }}</button>
    </nav>
    <nav v-else-if="screen !== 'home'" class="tabs">
      <button @click="setScreen('home')"><GameIcon name="home" :size="15" />首頁</button>
    </nav>
    <div v-if="game.state" class="hud">
      <span class="cell" title="遊戲時間"><GameIcon name="calendar" :size="15" /><span class="label">第</span><b>{{ game.state.time.day }}</b><span class="label">天</span><b>{{ clock }}</b><GameIcon :name="daytime ? 'sun' : 'moon'" :size="15" :class="daytime ? 'sun' : 'night'" /></span>
      <span class="cell" title="所在地點"><GameIcon name="pin" :size="15" /><b>{{ locationById(game.state.location).name }}</b></span>
      <span ref="moneyEl" class="cell money" title="持有金錢"><GameIcon name="coins" :size="15" /><b>{{ formatMoney(moneyShown) }}</b></span>
      <span v-if="crime" :key="crime.text" class="cell crime" :title="crime.title"><GameIcon name="siren" :size="15" /><b>{{ crime.text }}</b></span>
    </div>
    <div class="top-buttons">
      <button v-if="eventCount" class="small events" :class="{ hot: blockingEvent }" title="需要你處理的事" @click="openEvents()"><GameIcon :key="eventCount" name="bell" :size="14" class="bell" />待處理<span class="badge">{{ eventCount }}</span></button>
      <!-- 介面語言：選項名稱各用自己的寫法，不轉換 -->
      <label class="ghost icon lang" title="介面語言（AI 寫的正文用哪一種，在設定的「AI 的輸出語言」）">
        <GameIcon name="globe" :size="24" />
        <select v-model="settings.uiLanguage" data-no-convert aria-label="介面語言">
          <option value="zh-Hant">繁體</option>
          <option value="zh-Hans">简体</option>
        </select>
      </label>
      <button v-if="game.state" class="ghost icon" title="快速存檔（F8 / Ctrl+S）" @click="game.quickSave()"><GameIcon name="save" :size="24" /><span>快存</span></button>
      <button v-if="game.state" class="ghost icon" title="快速讀檔（F9）" @click="askQuickLoad"><GameIcon name="load" :size="24" /><span>快讀</span></button>
      <button v-if="game.state" class="ghost icon" title="存檔與讀檔：存檔欄位、匯出與匯入" @click="showSaves = true"><GameIcon name="saves" :size="24" /><span>存讀檔</span></button>
      <button class="ghost icon" title="設定" @click="showSettings = true"><GameIcon name="settings" :size="24" /><span>設定</span></button>
      <button v-if="game.state" class="ghost icon" title="存好進度，回到首頁" @click="goHome"><GameIcon name="home" :size="24" /><span>首頁</span></button>
    </div>
  </header>
  <BackgroundLayer />
  <!-- 手機版的提示詞、世界頁：說明文字直接壓在背景圖上，背景亮的地方讀不清楚，蓋一層暗色 -->
  <div v-if="mobileDim" class="m-dim" aria-hidden="true" />
  <!-- 桌面端已由 3D 跑團桌面與區域天氣層完整承接光影氛圍，僅手機 2D 模式掛載全屏粒子層，避免灰石堡／地牢於底層空轉 60fps 粒子 -->
  <AmbientLayer v-if="game.state && isMobile" />
  <Transition name="notice">
    <div v-if="game.notice" class="notice">{{ game.notice }}</div>
  </Transition>

  <div v-if="game.saveWarning" class="error row save-warning">
    <span><GameIcon name="warning" :size="15" /> {{ game.saveWarning }}</span>
    <button class="small" style="margin-left: auto" @click="showSaves = true">存讀檔</button>
  </div>

  <!-- 錯誤訊息：右上角的泡泡（ToastHost），不插在畫面中間 -->
  <ToastHost />

  <!-- AI 慢回應／異常診斷彈窗：掛在最上層，長休夜話、營地對話與劇情對話（galgame）共用 -->
  <CampApiWatchModal />

  <!-- 一無所有者序章過場動畫（囚車甦醒與魯恩 AI 對話 → 抵達灰石堡；以及找隊長時的天降龍焰特效） -->
  <DeprivedCartCutscene
    v-if="game.state?.pendingCutscene === 'deprived_cart'"
    @done="game.dismissCutscene()"
  />
  <DeprivedAssemblyCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_assembly'"
    @done="game.dismissCutscene()"
  />
  <DeprivedBarracksCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_barracks_visit'"
    @done="game.dismissCutscene()"
  />
  <DragonStrikeFx
    v-else-if="game.state?.pendingCutscene === 'deprived_dragon_strike'"
    @done="game.dismissCutscene()"
  />
  <DeprivedWeaponCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_grab_weapon'"
    @done="game.dismissCutscene()"
  />
  <DeprivedDungeonTorchCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_dungeon_torch'"
    @done="game.dismissCutscene()"
  />
  <LeiaDefeatCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_leia_defeat'"
    @done="game.dismissCutscene()"
  />
  <CaveBossIntroCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_cave_boss_intro'"
    @done="game.dismissCutscene()"
  />
  <CaveExitFarewellCutscene
    v-else-if="game.state?.pendingCutscene === 'deprived_cave_exit_farewell'"
    @done="game.dismissCutscene()"
  />

  <template v-if="!game.state">
    <OpeningGate
      v-if="screen === 'home'"
      @new="enterCreateFromOpening" @load="showSaves = true" @worlds="screen = 'worlds'" @prompts="screen = 'prompts'" @settings="showSettings = true"
    />
    <StoryOriginSelect
      v-else-if="screen === 'origin'"
      :initial-origin="selectedOrigin"
      @choose="chooseOrigin"
      @back="screen = 'home'"
      @load="showSaves = true"
      @settings="showSettings = true"
    />
    <!-- 換世界時重畫，自訂的種族、能力、NPC 才會跟著變 -->
    <NewGameView
      v-else-if="screen === 'new'"
      :key="`${content.active}:${selectedOrigin}`"
      :origin="selectedOrigin"
      @settings="showSettings = true"
      @home="screen = 'home'"
      @back-origin="screen = 'origin'"
    />
    <ContentView v-else-if="screen === 'worlds'" />
    <PromptsView v-else-if="screen === 'prompts'" />
  </template>

  <!-- 手機版：提示詞、世界頁的上方只有一條「回到冒險」 -->
  <nav v-if="isMobile && game.state && tab !== 'adventure'" class="m-back">
    <button class="ghost" @click="setTab('adventure')"><GameIcon name="right" :size="16" class="flip" />回到冒險</button>
  </nav>
  <MobileGame
    v-if="mobileGame"
    :hud="mobileHud" :events="eventCount" :blocking-event="blockingEvent" :badges="mobileBadges" :enslaved="enslaved" :owns-slaves="ownsSlaves"
    @open="onMobileOpen"
  />
  <PromptsView v-if="game.state && tab === 'prompts'" />
  <ContentView v-if="game.state && tab === 'content'" />

  <TabletopStage
    v-if="game.state && !isMobile"
    v-show="tab === 'adventure'"
    :cutscene-active="!!game.state?.pendingCutscene"
    :app-modal-open="anyAppModalOpen"
    :money-shown="moneyShown"
    :crime="crime"
    :event-count="eventCount"
    :blocking-event="blockingEvent"
    :pending-skills="pendingSkills"
    :suggestion-count="suggestionCount"
    :ready-quests="readyQuests"
    :enslaved="enslaved"
    :can-ask-master="canAskMaster"
    :owns-slaves="ownsSlaves"
    @open-party="showParty = true"
    @open-inventory="showInventory = true"
    @open-relations="showRelations = true"
    @open-notebook="showNotebook = true"
    @open-craft="showCraft = true"
    @open-contract="showContract = true"
    @open-slaves="openSlaves()"
    @open-saves="showSaves = true"
    @open-settings="(sec) => sec ? openSettings(sec) : (showSettings = true)"
    @open-events="openEvents()"
    @open-character="openCharacter"
    @switch-tab="(t) => setTab(t)"
    @quick-save="game.quickSave()"
    @quick-load="askQuickLoad()"
    @go-home="goHome()"
  />

  <AppDialog :open="showParty" title="隊伍" icon="users" width="1200px" @close="showParty = false">
    <!-- 手機版：隊伍與行囊是同一頁的兩個分頁，可以左右滑 -->
    <SwipeTabs v-if="isMobile" v-model="partyPage" :tabs="PARTY_PAGES" swipe bar>
      <template #default="{ id }">
        <InventoryView v-if="id === 'bag'" />
        <PartyCards v-else @detail="openCharacter" />
      </template>
    </SwipeTabs>
    <PartyCards v-else @detail="openCharacter" />
  </AppDialog>
  <CharacterDialog v-if="game.state" v-model:member="charMember" v-model:tab="charTab" :open="charOpen" @close="charOpen = false" />
  <AppDialog
    :open="!!game.subclassDialogMemberId"
    title="🌟 職業分支 · 子職業覺醒"
    icon="sparkles"
    width="920px"
    @close="game.closeSubclassDialog()"
  >
    <SubClassPanel :initial-member-id="game.subclassDialogMemberId ?? undefined" @close="game.closeSubclassDialog()" />
  </AppDialog>
  <CaptiveCompanionDialog :member-id="captiveDialogMember" @close="captiveDialogMember = null" />
  <AppDialog :open="showInventory" title="行囊" icon="backpack" width="1000px" @close="showInventory = false">
    <InventoryView />
  </AppDialog>
  <AppDialog :open="showRelations" title="人際關係網與冒險記憶" icon="heart" width="1320px" fixed @close="showRelations = false">
    <RelationsView />
  </AppDialog>
  <NobilityPanel v-if="game.state && game.nobilityPanelOpen" />
  <AppDialog :open="showNotebook" title="冒險筆記" icon="notebook" width="900px" @close="showNotebook = false">
    <NotebookView />
  </AppDialog>
  <AppDialog :open="showCraft" title="工藝" icon="tools" width="760px" @close="showCraft = false">
    <CraftDialog @close="showCraft = false" />
  </AppDialog>
  <AppDialog :open="showContract && enslaved" title="奴隸契約" icon="lock" width="640px" @close="showContract = false">
    <ContractDialog @close="showContract = false" />
  </AppDialog>
  <AppDialog :open="showSlaves && ownsSlaves" title="我的奴隸" icon="link" width="680px" @close="showSlaves = false">
    <OwnedSlavesDialog :focus="slaveFocus" @close="showSlaves = false" @detail="(id) => { showSlaves = false; openCharacter(id, 'stats') }" />
  </AppDialog>
  <AppDialog :open="showSaves" title="存檔與讀檔" icon="saves" width="860px" @close="showSaves = false">
    <SaveDialog @loaded="showSaves = false" />
  </AppDialog>
  <AppDialog :open="showSettings" title="設定" icon="settings" width="760px" fixed @close="showSettings = false">
    <SettingsView />
  </AppDialog>

  <MakeRoomDialog />
  <UnsavedDialog />
  <DiceAchievementDialog />
  <LifeSkillsDialog v-if="game.lifeSkillsDialogOpen" />
  <CookingMinigameModal v-if="game.cookingMinigameOpen" :open="game.cookingMinigameOpen" @close="game.closeCookingMinigame()" />
  <SmithingMinigameModal v-if="game.smithingMinigameOpen" :open="game.smithingMinigameOpen" :preset="game.smithingMinigamePreset" @close="game.closeSmithingMinigame()" />
  <AchievementToast />
  <NewspaperModal v-if="game.state && game.newspaperModalOpen" />
  <NewspaperToast v-if="game.state" />
  <EventCenter v-if="game.state" @open-party="onOpenParty" @open-relations="tab = 'adventure'; showRelations = true" />
  <ImagePromptConfirmDialog />
  <div v-if="openingReveal !== 'none'" class="opening-fade-in-veil" :class="openingReveal" aria-hidden="true" />
</template>

<style scoped>
.top { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 22px; padding: 4px 4px 12px; margin-bottom: 14px; position: relative; }
.top::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px;
  background: linear-gradient(90deg, transparent, var(--gold-lo), var(--accent), var(--gold-lo), transparent);
}
.logo { display: flex; align-items: center; gap: 10px; color: var(--accent); }
.logo h1 {
  margin: 0; font-size: 1.4rem; font-weight: 800; letter-spacing: 0.22em;
  background: linear-gradient(180deg, #fff1c6, #e2b45a 55%, #a87528); -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 1px 0 #000);
}
.tabs { display: flex; gap: 2px; }
.tabs button { display: inline-flex; align-items: center; gap: 6px; background: none; border: none; border-bottom: 2px solid transparent; border-radius: 0; color: var(--muted); padding: 6px 12px; }
.tabs button:hover:not(:disabled) { color: var(--text); border-color: transparent; }
.tabs button.active { color: var(--gold-hi); border-bottom-color: var(--accent); }
.hud { display: flex; gap: 4px; flex-wrap: wrap; }
.hud .cell { display: inline-flex; align-items: center; gap: 6px; padding: 3px 12px; background: #0006; border: 1px solid #ffffff12; border-radius: 2px; color: var(--accent); }
.hud .cell b { color: var(--text); font-weight: 700; font-variant-numeric: tabular-nums; }
.hud .cell .label { letter-spacing: 0.04em; }
.hud .money b { color: var(--gold-hi); }
.hud .night { color: #8ab6ef; }
.hud .crime, .hud .crime b { color: var(--danger); }
.top-buttons { margin-left: auto; display: flex; gap: 2px; align-items: center; }
.top-buttons .icon { min-width: 48px; padding: 4px 6px 2px; display: grid; justify-items: center; gap: 2px; color: var(--muted); }
.top-buttons .icon span { font-size: 11px; line-height: 1.2; white-space: nowrap; }
/* 語言：圖示下面是小小的下拉選單，和其他按鈕的文字同一排 */
.top-buttons .lang { cursor: pointer; }
.top-buttons .lang select { font-size: 11px; line-height: 1.2; padding: 0 2px; min-height: 0; height: auto; border: none; background: transparent; color: inherit; cursor: pointer; text-align: center; }
.top-buttons .lang select option { background: var(--panel, #1a130d); color: var(--text); }
.events { display: inline-flex; align-items: center; gap: 4px; border-color: var(--accent); color: var(--gold-hi); margin-right: 6px; }
.events.hot { border-color: var(--danger); color: var(--danger); animation: pulse 1.6s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.55; } }
.badge {
  display: inline-block; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--danger); color: #fff;
  font: 700 11px/17px system-ui, sans-serif; text-align: center;
}
.badge.gold { background: var(--accent); color: #1a1008; }
.notice {
  position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 60;
  background: var(--panel); border: 1px solid var(--accent); border-radius: var(--radius);
  padding: 6px 14px; box-shadow: 0 6px 20px #000a;
}
.save-warning { position: sticky; top: 0; z-index: 50; }
.fade-enter-active, .fade-leave-active { transition: opacity 0.2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
/* 上方通知：淡入並往下滑 */
.notice-enter-active, .notice-leave-active { transition: opacity 0.2s, transform 0.2s steps(4, end); }
.notice-enter-from, .notice-leave-to { opacity: 0; transform: translate(-50%, -10px); }
/* 「待處理」多了一件：鈴鐺搖兩下 */
.events .bell { animation: bell 0.6s steps(6, end); transform-origin: 50% 10%; }
@keyframes bell { 15% { transform: rotate(18deg); } 35% { transform: rotate(-16deg); } 55% { transform: rotate(10deg); } 75% { transform: rotate(-6deg); } }
/* 通緝、警戒出現或升級：標籤閃一下 */
.hud .crime { animation: crime-in 0.5s steps(5, end); }
@keyframes crime-in { from { box-shadow: 0 0 0 2px var(--danger), 0 0 14px var(--danger); } }

.game {
  display: grid;
  grid-template-columns: 400px minmax(0, 1fr) 380px;
  grid-template-areas: 'left center right';
  gap: 16px;
  align-items: start;
}
.left { grid-area: left; }
.center { grid-area: center; min-width: 0; }
/* 右欄固定在畫面上、自己捲動：捲右欄不會把地圖和日誌捲走。
   高度扣掉上方的標題列（約 94px），底部和中間欄對齊（LogView 的 100vh - 300px），內容再多也不會把整頁撐高 */
.right {
  grid-area: right; position: sticky; top: 12px; max-height: calc(100vh - 118px); overflow-y: auto;
  overscroll-behavior: contain; scrollbar-width: thin; padding-right: 2px;
}
.game.combat {
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: 'center';
}
.game.combat .toolbar { margin-bottom: 6px; }
.game.combat .toolbar button { padding: 6px 14px; font-size: var(--fs-sm); }
.side-tabs { grid-area: tabs; display: flex; padding: 0; margin: 0; }
.side-tabs button {
  flex: 1; display: inline-flex; justify-content: center; align-items: center; gap: 6px; padding: 8px; border: none; border-radius: 0;
  border-bottom: 2px solid transparent; color: var(--muted);
}
.side-tabs button.active { color: var(--gold-hi); border-bottom-color: var(--accent); }
.side-tabs button :deep(.game-icon) { color: var(--accent); }

/* 日誌上方的工具列 */
.toolbar { display: flex; flex-wrap: wrap; padding: 0; margin-bottom: 12px; }
.toolbar button {
  display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; border: none; border-right: 1px solid #ffffff10; border-radius: 0;
  color: var(--text); font-size: var(--fs-md);
}
.toolbar button :deep(.game-icon) { color: var(--accent); }
.toolbar button:hover:not(:disabled) { background: #c99a4512; color: var(--gold-hi); }
.toolbar .note { font-size: var(--fs-xs); line-height: 16px; padding: 0 4px; border-radius: 2px; background: var(--accent); color: #1a1008; font-weight: 700; }

/* 手機版 */
.m-dim { position: fixed; inset: 0; z-index: -1; background: #0f0b08d9; pointer-events: none; }
/* 上方列擠成一排：標題縮小，右邊的按鈕只留圖示（語言的下拉選單照舊） */
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .top { flex-wrap: nowrap; gap: 8px; padding-bottom: 8px; margin-bottom: 10px; }
  .logo { gap: 6px; min-width: 0; }
  .logo h1 { font-size: 1.1rem; letter-spacing: 0.12em; white-space: nowrap; }
  .tabs button { padding: 6px 8px; white-space: nowrap; }
  .top-buttons .icon { min-width: 40px; }
  .top-buttons .icon > span { display: none; }
}
.m-back { display: flex; margin: -6px -10px 8px; }
.m-back button { display: inline-flex; align-items: center; gap: 4px; color: var(--accent); }
.m-back .flip, .m-back :deep(.flip) { transform: scaleX(-1); }

@media (max-width: 1380px) {
  .game { grid-template-columns: 320px minmax(0, 1fr) 320px; }
}
@media (max-width: 1180px) {
  .game { grid-template-columns: 340px minmax(0, 1fr); grid-template-areas: 'tabs center' 'left center'; row-gap: 0; }
  .game.combat { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'center'; row-gap: 0; }
  .side-tabs { margin-bottom: 12px; }
  .right { grid-area: left; position: static; max-height: none; overflow: visible; }
}
@media (max-width: 960px) {
  .game { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'left' 'center' 'right'; }
  .game.combat { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'center'; }
  .right { grid-area: right; }
}

.opening-fade-in-veil {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: #040302;
  pointer-events: none;
  opacity: 1;
  transition: opacity 0.72s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.opening-fade-in-veil.fading {
  opacity: 0;
}
</style>

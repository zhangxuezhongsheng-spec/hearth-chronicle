<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { combatProjectionKey, type CombatProjection } from './combatProjection'
import { computeTabletopHudScale } from './hudScale'
import mapUrl from '../../../assets/map/elondia-map.webp'
import eastMapUrl from '../../../assets/map/yanhua-map.webp'
import worldOverviewUrl from '../../../assets/map/world-overview.webp'
import { attrName, geography, listReputationFactions, locationById } from '@/engine/data'
import { cellName, effectiveKind, findTriggerCellInRange, GATE_TRIGGER_RADIUS, linkTargetName, position, questRunnableHere, type CellKind } from '@/engine/grid'
import { questSpot } from '@/engine/town'
import { sceneSpots } from '@/engine/landmarks'
import { formatTime } from '@/engine/state'
import { DAY_PHASE_LABEL, resolveDayPhase } from '@/engine/atmosphere'
import { stateCalendar } from '@/engine/calendar'
import { TALK_RANGE } from '@/engine/population'
import { tavernAudio, type TavernAudioState } from '@/engine/tavernAudio'
import { useGame } from '@/stores/game'
import { NARRATE_KINDS, useSettings } from '@/stores/settings'
import { usePartyControl } from '@/stores/partyControl'
import { useAchievements } from '@/stores/achievements'
import { totalPendingLifePerks } from '@/engine/lifeSkills'
import AppDialog from '@/components/AppDialog.vue'
import VillageStreet from './VillageStreet.vue'
import ManorEstatePanel from '@/components/home/ManorEstatePanel.vue'
import { evaluateManorPurchase, isManorAreaKey, parseManorAreaKey } from '@/engine/manor'
import Dungeon3DStage from '@/components/dungeon3d/Dungeon3DStage.vue'
import { is3DDungeonArea, pendingDungeonModeChoice } from '@/engine/dungeonMeta'
import AreaMap from '@/components/AreaMap.vue'
import CombatView from '@/components/CombatView.vue'
import ExpeditionBar from '@/components/ExpeditionBar.vue'
import PeoplePanel from '@/components/PeoplePanel.vue'
import PlacePanel from '@/components/PlacePanel.vue'
import RestPanel from '@/components/RestPanel.vue'
import RoadPanel from '@/components/RoadPanel.vue'
import WorldOverviewMap from '@/components/WorldOverviewMap.vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import Tabletop3DScene, { type AtlasFramePayload, type AtlasPhasePublic, type AtlasTravelerInput } from './Tabletop3DScene.vue'
import TabletopDmScreen from './TabletopDmScreen.vue'
import TabletopNpcDialogue from './TabletopNpcDialogue.vue'
import DebateStageOverlay from '@/components/debate/DebateStageOverlay.vue'
import DebateDeckDialog from '@/components/debate/DebateDeckDialog.vue'
import GuildQuestBoard3D from '@/components/guild/GuildQuestBoard3D.vue'
import TabletopHeroCard from './TabletopHeroCard.vue'
import DungeonBook from './DungeonBook.vue'
import TabletopLogTome from './TabletopLogTome.vue'
import TabletopTopHud from './TabletopTopHud.vue'
import TabletopNpcLocator from './TabletopNpcLocator.vue'
import TabletopAiFloatingPanel from './TabletopAiFloatingPanel.vue'
import CampActivityOverlay from '@/components/camp/CampActivityOverlay.vue'
import CampRestTheatre from '@/components/camp/CampRestTheatre.vue'
import CampRosterDialog from '@/components/camp/CampRosterDialog.vue'
import { CAMP_EVENT_LABEL } from '@/engine/campEvents'
import { canCampHere, innCost, isAtInn, isBarracksBed, isDungeonCampfire, longRestBlocked, type RestPlace } from '@/engine/rest'
import { formatMoney } from '@/engine/money'
import WorldMapHud from '@/components/worldmap/WorldMapHud.vue'
import { extractPartyVisualMembers } from '@/components/worldmap/partyCartoonModels'
import { useFastTravelController } from '@/components/worldmap/useFastTravelController'
import { prewarmWorldAtlasCache } from '@/components/worldmap/worldAtlas3D'
import { seedWorldNpcJourneys, worldNpcTravelers, type WorldNpcTraveler } from '@/engine/worldNpcTravel'
import { storyMarks } from '@/engine/story'
import { checkNobilityPromotion, supportsNobilityFaction } from '@/engine/nobility'
import { activeWorldEvents } from '@/engine/worldModifiers'
import { getTrackedNewspaperArticle } from '@/engine/newspaperActions'
import { eventDialogOpen } from '@/components/events/eventQueue'
import type { CharTab } from '@/components/party/memberInfo'
import { worldBossByMap } from '@/engine/worldBoss'
import { worldCity } from './worldCities.js'

const VILLAGE_FLIGHT_LOCATIONS = new Set(['novice_village', 'rivervale', 'soriel', 'dawnlight', 'rhineburg'])
const PASSIVE_SPOT_KINDS = new Set([
  'floor', 'grass', 'tallgrass', 'trail', 'alley', 'plaza', 'bridge', 'carpet',
  'sand', 'snow', 'grave_ground', 'castle_floor', 'ash_ground', 'swamp_ground', 'road',
])
const EMPTY_STR_ARR: string[] = []
const EMPTY_NEWS_ARR: { id: string; tag: string; headline: string; major: boolean }[] = []
const EMPTY_TRAVELERS: WorldNpcTraveler[] = []

const props = defineProps<{
  cutsceneActive?: boolean
  appModalOpen?: boolean
  moneyShown: number
  crime: { text: string; title: string } | null
  eventCount: number
  blockingEvent: boolean
  pendingSkills: boolean
  suggestionCount: number
  readyQuests: number
  enslaved: boolean
  canAskMaster: boolean
  ownsSlaves: boolean
}>()

const emit = defineEmits<{
  openParty: []
  openInventory: []
  openRelations: []
  openNotebook: []
  openCraft: []
  openContract: []
  openSlaves: []
  openSaves: []
  openSettings: [section?: string]
  openEvents: []
  openCharacter: [memberId: string, tab: CharTab]
  switchTab: [tab: 'prompts' | 'content']
  quickSave: []
  quickLoad: []
  goHome: []
}>()

const game = useGame()
const nobilityCanPromote = computed(() => {
  const st = game.state
  if (!st) return false
  void st.reputation
  void st.nobility
  void st.money_cc
  void st.worldFame
  return listReputationFactions().some((f) => supportsNobilityFaction(f.id) && checkNobilityPromotion(st, f.id)?.canPromote)
})
const pendingLifePerks = computed(() => totalPendingLifePerks(game.pc))
const villageFlat = ref(false)
const dungeonFlat = ref(false)
const streetKey = computed(() => {
  if (game.area.key.startsWith('camp/')) return `${game.area.key}-${game.state?.campSession?.layoutSeed ?? 0}`
  const seasonSuffix = !game.area.indoor && game.area.key!=='dawnlight/palace' && game.area.key!=='sm/sm_idol_backstage'
    ? `-${stateCalendar(game.state).season}`
    : ''
  const base = game.area.key === 'rivervale/bank' && game.area.cells.some(c => String(c.kind) === 'lm_idol_backstage')
    ? game.area.key + '-backstage'
    : game.area.key
  return `${base}${seasonSuffix}`
})
const villageArea = computed(()=>game.area.kind==='wild'||(game.area.key.startsWith('sm/') && !!worldBossByMap(game.area.key.slice(3)))||worldCity(game.area.key) || game.area.key.startsWith('camp/') || game.area.key.startsWith('manor/') || game.area.key==="sm/sm_idol_backstage" || (game.area.key.startsWith('dawnlight/') && (game.area.indoor || game.area.key==='dawnlight/gate' || game.area.key==='dawnlight/palace')) || /^rhineburg\/(gate|avenue|lower|noble|palace)(_|$)/.test(game.area.key) || /^soriel\/(pilgrim|market|sanctum|harbor)(_|$)/.test(game.area.key) || /^rivervale\/(bank|upper)(_|$)/.test(game.area.key) || game.area.key.startsWith('novice_village/') && (game.area.indoor || game.area.key==='novice_village/square'))
const streetWrapRef = ref<HTMLElement | null>(null)
let streetOpacityRaw = 1
const flightStreetVisible = ref(true)
function applyStreetFlightStyle(opacity: number) {
  const el = streetWrapRef.value
  if (!el) return
  if (opacity >= 0.999) {
    el.style.opacity = ''
    el.style.transform = ''
  } else {
    const clamped = Math.max(0, Math.min(1, opacity))
    el.style.opacity = String(clamped)
    el.style.transform = `scale(${(0.83 + clamped * 0.17).toFixed(4)})`
  }
}
function onVillageFlight(opacity: number) {
  streetOpacityRaw = opacity
  const visible = opacity > 0.01
  if (flightStreetVisible.value !== visible) {
    flightStreetVisible.value = visible
  }
  applyStreetFlightStyle(opacity)
}
const canUseVillageFlight = computed(
  () =>
    VILLAGE_FLIGHT_LOCATIONS.has(loc.value.id)
    && villageArea.value
    && !villageFlat.value
    && !inCombat.value
    && !storyHere.value
    && !dungeon3dView.value
    && mapBoardOpen.value,
)
const villageFlightMounted = computed(
  () =>
    canUseVillageFlight.value
    && flightStreetVisible.value
    && (atlasPhase.value === 'transition' || (worldMapMode.value && atlasPhase.value === 'idle')),
)
const villageView = computed(
  () => (villageArea.value && !villageFlat.value && !boardHoisted.value) || villageFlightMounted.value,
)
const dungeon3dArea = computed(() => is3DDungeonArea(game.area) && !game.state?.road)
watch(() => game.state?.location, () => { dungeonFlat.value = false })
const settings = useSettings()
const achievements = useAchievements()
const s = computed(() => game.state!)
const aiFloatOpen = ref(false)
const aiEnabledCount = computed(() =>
  settings.aiNarration ? NARRATE_KINDS.filter((k) => !!settings.narrateKinds[k.id]).length : 0,
)
const clock = computed(() => formatTime(s.value.time).split(' ').at(-1) ?? '08:00')
const periodLabel = computed(() => DAY_PHASE_LABEL[resolveDayPhase(s.value.time.hour ?? 8)])
const latestReport = computed(() => s.value.reports.at(-1))
const latestCheck = computed(() => latestReport.value?.check)
const sealGlyph = computed(() => {
  const c = latestCheck.value
  if (c) {
    if (c.degree === 'critical') return { text: '大成', tone: 'good' }
    if (c.degree === 'success' || c.degree === 'partial') return { text: '成', tone: 'good' }
    return { text: '敗', tone: 'bad' }
  }
  const res = latestReport.value?.outcome?.result
  if (res === 'victory' || res === 'success') return { text: '成', tone: 'good' }
  if (res === 'defeat' || res === 'fail') return { text: '敗', tone: 'bad' }
  return null
})
const currentSceneSpots = computed(() => sceneSpots(s.value))
const slateSpotLabel = computed(() => {
  const c = game.cell
  if (c.kind === 'link') return linkTargetName(s.value) ?? '通道'
  const p = position(s.value)
  const spotName = currentSceneSpots.value.get(`${p.x},${p.y}`)
  if (spotName) return spotName
  return c.name || cellName(effectiveKind(c)) || game.area.name
})
const inCombat = computed(() => !!s.value?.combat)
const combatProjection = shallowRef<CombatProjection | null>(null)
provide(combatProjectionKey, combatProjection)
const loc = computed(() => locationById(s.value.location))
/** 有任務點在地點牌上的地點（近郊／地下城／官道／特殊地圖）：世界地圖的地點牌會亮 ★ */
const storyLocations = computed(() => {
  if (!inWorldMapView.value || !s.value) return EMPTY_STR_ARR
  return [...storyMarks(s.value).locations]
})
/** 當前活躍月度大事件事發城邦與已追蹤《白鸛月報》實景新聞目標城邦（世界輿圖節點旁渲染暗紅火漆 📰 標） */
const newsLocations = computed<{ id: string; tag: string; headline: string; major: boolean }[]>(() => {
  if (!inWorldMapView.value) return EMPTY_NEWS_ARR
  void game.stepTick
  const st = s.value
  if (!st?.worldNews) return EMPTY_NEWS_ARR
  const byId = new Map<string, { id: string; tag: string; headline: string; major: boolean }>()
  for (const ev of activeWorldEvents(st)) {
    const tag = ev.tier === 'black_swan' ? '特大異變' : ev.tier === 'unexpected' ? '突發變局' : '大陸時局'
    for (const lid of ev.locationIds) {
      if (!byId.has(lid)) {
        byId.set(lid, { id: lid, tag, headline: ev.title, major: true })
      }
    }
  }
  const tracked = getTrackedNewspaperArticle(st)
  if (tracked) {
    const art = tracked.article
    const lid = art.locationId ?? (art.binding && 'locationId' in art.binding ? art.binding.locationId : undefined)
    if (lid) {
      const headline = art.aiHeadline?.trim() || art.headline
      const prev = byId.get(lid)
      byId.set(lid, {
        id: lid,
        tag: prev ? `${prev.tag}・追蹤中` : `追蹤・${art.tag}`,
        headline: prev ? `${headline}（${prev.headline}）` : headline,
        major: prev?.major ?? false,
      })
    }
  }
  return [...byId.values()]
})
const regionName = computed(() => geography.regions.find((r) => r.id === loc.value.region)?.name ?? '')
const pos = computed(() => position(s.value))

/** 3D 桌心鋪設的世界地圖（可自由切換西大陸／東大陸／世界總覽） */
const tableMapMode = ref<'auto' | 'west' | 'east' | 'world'>('auto')
const tableBgUrl = computed(() => {
  if (tableMapMode.value === 'west') return mapUrl
  if (tableMapMode.value === 'east') return eastMapUrl
  if (tableMapMode.value === 'world') return worldOverviewUrl
  return loc.value.region.startsWith('yanhua') ? eastMapUrl : mapUrl
})

/** 中間區域地圖是否展開（關閉後由鐵鏈向上吊起，切為第一人稱 3D 桌面自由拖拽賞圖模式！） */
const mapBoardOpen = ref(true)
/** 3D 大木桌世界輿圖機關模式（點擊「開啟世界地圖」或長途旅行啟程時啟動！） */
const onWorldRoad = computed(() => !!s.value.road && game.area.kind === 'road' && !inCombat.value)
const worldMapMode = ref(onWorldRoad.value)
const atlasPhase = ref<AtlasPhasePublic>('idle')
const inWorldMapView = computed(() => worldMapMode.value || atlasPhase.value !== 'idle')
const manorPanelCityId = ref<string | null>(null)
const inManorArea = computed(() => isManorAreaKey(game.area.key))
const currentManorParsed = computed(() => parseManorAreaKey(game.area.key))
const currentManorCityName = computed(() => {
  const cid = currentManorParsed.value?.cityId
  if (!cid) return '本城'
  try {
    return locationById(cid).name
  } catch {
    return '本城'
  }
})
const manorPanelEval = computed(() => {
  void game.stepTick
  if (!manorPanelCityId.value || !game.state) return null
  return evaluateManorPurchase(game.state, manorPanelCityId.value)
})
function openManorPanel(cityId: string) {
  manorPanelCityId.value = cityId
}
function visitManorFromPanel(cityId: string) {
  manorPanelCityId.value = null
  worldMapMode.value = false
  villageFlat.value = false
  game.enterManor(cityId, 'grounds')
}
function buyManorFromPanel(cityId: string) {
  game.purchaseManor(cityId)
}
function enterManorHallFromPanel() {
  const cityId = manorPanelCityId.value || currentManorParsed.value?.cityId || 'dawnlight'
  manorPanelCityId.value = null
  worldMapMode.value = false
  villageFlat.value = false
  game.enterManor(cityId, 'hall_1f')
}
function leaveManorFromPanel() {
  manorPanelCityId.value = null
  openWorldMap()
}
function leaveManorToHostCity(cityId?: string) {
  manorPanelCityId.value = null
  worldMapMode.value = false
  villageFlat.value = false
  game.leaveManorToCity(cityId || currentManorParsed.value?.cityId)
}

const atlasFrame = shallowRef<AtlasFramePayload>({
  screenLabels: [],
  regionLabels: [],
  realmLabels: [],
  npcTravelerLabels: [],
  manorLabels: [],
  activeDioramaNode: null,
  camDist: 390,
  camYaw: 0,
})

const fastTravel = useFastTravelController({
  onFocusTraveler(cue) {
    scene3dRef.value?.atlasFocusPoint(cue.wx, cue.wz, cue.dist, cue.pitch)
  },
  onArrived() {
    worldMapMode.value = false
    mapBoardOpen.value = true
    tomeHidden.value = false
  },
})

const partyCtrl = usePartyControl()
const partyVisuals = computed(() =>
  extractPartyVisualMembers(game.state?.party, {
    leaderId: partyCtrl.leaderId,
    followEnabled: partyCtrl.followEnabled,
    outfitContext: {
      state: game.state,
      area: game.area,
      ...(fastTravel.isOnWorldMap.value ? { outskirts: true } : {}),
    },
  }),
)

const atlasTravelerState = computed<AtlasTravelerInput | null>(() => {
  const j = fastTravel.journey.value
  if (!j || !j.onWorldMap) return null
  return {
    active: true,
    fromId: j.legFromId,
    toId: j.legToId,
    progress: j.legProgress,
    mode: j.legMode,
    moving: !fastTravel.pausedByUser.value && !fastTravel.activeEncounter.value && !fastTravel.slowingForEvent.value,
    alert: fastTravel.slowingForEvent.value || !!fastTravel.activeEncounter.value,
    followCamera: fastTravel.followTraveler.value,
    party: partyVisuals.value,
  }
})

/** 打開 3D 大世界地圖時，確保非當前城的跨城旅人也在官道上活躍旅行 */
watch(
  () => worldMapMode.value,
  (open) => {
    if (open && game.state) seedWorldNpcJourneys(game.state)
  },
  { immediate: true },
)

const atlasNpcTravelers = computed<WorldNpcTraveler[]>(() => {
  if (!inWorldMapView.value && !fastTravel.isFastTravelling.value) return EMPTY_TRAVELERS
  const st = game.state
  if (!st) return EMPTY_TRAVELERS
  void st.time.day
  void st.time.hour
  void st.time.minute
  void st.position?.x
  void st.location
  void st.road?.from
  void st.road?.to
  void st.npcJourneys?.length
  // 基礎旅人名單僅在離散遊戲時間／格位／行程變動時重算；60fps 連續平滑插值由 setAtlasTravelExtraDays 直接傳入 3D 場景
  return worldNpcTravelers(st, 0)
})

let lastAtlasUiUpdateAt = 0
let lastTravelerWorld: { wx: number; wz: number } | undefined

function atlasFrameMeaningfullyChanged(prev: AtlasFramePayload, next: AtlasFramePayload): boolean {
  if (prev.activeDioramaNode !== next.activeDioramaNode) return true
  if (Math.abs(prev.camDist - next.camDist) > 0.25) return true
  if (Math.abs(prev.camYaw - next.camYaw) > 0.004) return true
  if (
    prev.screenLabels.length !== next.screenLabels.length
    || prev.regionLabels.length !== next.regionLabels.length
    || prev.realmLabels.length !== next.realmLabels.length
    || prev.npcTravelerLabels.length !== next.npcTravelerLabels.length
    || prev.manorLabels.length !== next.manorLabels.length
  ) {
    return true
  }
  for (let i = 0; i < next.screenLabels.length; i++) {
    const a = prev.screenLabels[i]
    const b = next.screenLabels[i]
    if (
      a.id !== b.id
      || a.visible !== b.visible
      || a.isHere !== b.isHere
      || a.isSelected !== b.isSelected
      || Math.abs(a.x - b.x) > 0.5
      || Math.abs(a.y - b.y) > 0.5
      || Math.abs(a.scale - b.scale) > 0.01
    ) {
      return true
    }
  }
  for (let i = 0; i < next.npcTravelerLabels.length; i++) {
    const a = prev.npcTravelerLabels[i]
    const b = next.npcTravelerLabels[i]
    if (a.npcId !== b.npcId || a.visible !== b.visible || Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5) {
      return true
    }
  }
  for (let i = 0; i < next.manorLabels.length; i++) {
    const a = prev.manorLabels[i]
    const b = next.manorLabels[i]
    if (
      a.cityId !== b.cityId
      || a.visible !== b.visible
      || a.owned !== b.owned
      || Math.abs(a.x - b.x) > 0.5
      || Math.abs(a.y - b.y) > 0.5
    ) {
      return true
    }
  }
  for (let i = 0; i < next.regionLabels.length; i++) {
    const a = prev.regionLabels[i]
    const b = next.regionLabels[i]
    if (a.id !== b.id || a.visible !== b.visible || Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5) {
      return true
    }
  }
  for (let i = 0; i < next.realmLabels.length; i++) {
    const a = prev.realmLabels[i]
    const b = next.realmLabels[i]
    if (a.id !== b.id || a.visible !== b.visible || Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5) {
      return true
    }
  }
  return false
}

function onAtlasFrame(payload: AtlasFramePayload) {
  if (payload.travelerWorld) lastTravelerWorld = payload.travelerWorld
  else if (!fastTravel.isOnWorldMap.value) lastTravelerWorld = undefined

  if (atlasPhase.value === 'open') {
    fastTravel.tickFastTravel(payload.dt ?? 0.016, payload.travelerWorld)
    scene3dRef.value?.setAtlasTravelExtraDays(fastTravel.getSubElapsedDays())
  }
  // 僅在 3D 場景實際重新投影標籤且畫面標籤／鏡頭有實質變化時才更新響應式 ref，靜止時零 Vue 重繪
  if (payload.labelsUpdated === false) return
  const now = performance.now()
  const prev = atlasFrame.value
  const forced = payload.activeDioramaNode !== prev.activeDioramaNode
    || payload.screenLabels.length !== prev.screenLabels.length
    || payload.npcTravelerLabels.length !== prev.npcTravelerLabels.length
  if (!forced && now - lastAtlasUiUpdateAt < 32) return
  if (!atlasFrameMeaningfullyChanged(prev, payload)) return
  lastAtlasUiUpdateAt = now
  atlasFrame.value = payload
}

/** 大世界快速旅行期間若觸發了需玩家操作的事件（路途事件／主人／寄生／懷孕／對峙／俘虜／待入隊），自動打開事件面板避免旅途默默停住 */
const roadBlockingEvent = computed(() => {
  if (!onWorldRoad.value) return false
  const st = game.state
  if (!st) return false
  return !!(
    st.roadEvent
    || st.pendingMasterEvent
    || st.parasiteEvent
    || st.pregnancyEvent
    || st.pendingBirth
    || st.pendingChildNaming
    || st.pendingBroodBirth
    || st.pendingMark
    || st.pendingDefeat
    || st.pendingCutscene
    || st.trapLure
    || st.leadEvent
    || st.dungeonEvent
    || st.standoff
    || st.captives?.npcs.length
    || st.pendingJoins?.length
  )
})
watch([roadBlockingEvent, worldMapMode], ([blocked, inWorld]) => {
  if (blocked && inWorld) {
    emit('openEvents')
  }
}, { immediate: true })

function onEngageEncounter() {
  fastTravel.chooseEngage()
  if (game.state?.roadEvent) {
    emit('openEvents')
  }
}

function onRefocusTraveler() {
  fastTravel.resumeCameraFollow()
  const tw = lastTravelerWorld ?? atlasFrame.value.travelerWorld
  if (tw) {
    scene3dRef.value?.atlasFocusPoint(tw.wx, tw.wz, 56, 0.88)
  }
}

/** 是否處於「鐵鏈向上拉走」狀態：點 3D 賞桌、進入戰鬥、或打開 3D 桌面世界地圖時，DM 頂欄三卡＋沙盒地圖整體由鐵鏈由下往上拉出畫面 */
const storyHere=computed(()=> {
  const st=s.value
  return !!st?.dungeonStory && st.dungeonStory.id===st.location && !st.road && !st.side && !st.special && !pendingDungeonModeChoice(st)
})
const dungeon3dView = computed(() =>
  !storyHere.value
  && !inCombat.value
  && !inWorldMapView.value
  && ((dungeon3dArea.value && !dungeonFlat.value) || pendingDungeonModeChoice(s.value)),
)
const reading=computed(()=>storyHere.value && !inCombat.value && !inWorldMapView.value)
watch(reading,on=>{
  if(on){
    drawerTab.value=null
    game.stopWalk()
    game.acquireWorldPause('story-book')
  }else game.releaseWorldPause('story-book')
})
onMounted(()=>{if(reading.value)game.acquireWorldPause('story-book')})
onBeforeUnmount(()=>game.releaseWorldPause('story-book'))
const boardHoisted = computed(() => storyHere.value || dungeon3dView.value || inCombat.value || !mapBoardOpen.value || inWorldMapView.value)
/** 記錄是否發生過收放切換，讓初次進遊戲靜態落位、之後每次開關／戰鬥都播放完整《魔獸爭霸3》鐵鏈升降動畫與音效 */
const hoistToggled = ref(false)
watch(boardHoisted, (hoisted) => {
  hoistToggled.value = true
  tavernAudio.playChainHoist(hoisted)
})
/** 立體桌面微傾視角 vs 平面俯視切換 */
const tiltMode = ref(true)
/** DM 桌屏收合切換 */
const dmCollapsed = ref(false)
const sorielCollapsed = ref(true)
const dmPanelCollapsed = computed({
  get: () => villageView.value && /^(soriel|dawnlight|rhineburg|camp)\//.test(game.area.key) ? sorielCollapsed.value : dmCollapsed.value,
  set: (value: boolean) => {
    if (villageView.value && /^(soriel|dawnlight|rhineburg|camp)\//.test(game.area.key)) sorielCollapsed.value = value
    else dmCollapsed.value = value
  },
})
/** 右側懸浮古籍日誌一鍵收合（賞桌或全屏戰棋時更開闊） */
const tomeHidden = ref(false)
const scene3dRef = ref<InstanceType<typeof Tabletop3DScene> | null>(null)
const villageStreetRef = ref<InstanceType<typeof VillageStreet> | null>(null)

/** 僅新手村 3D 街道模式：右下角半透明日誌窗可由滑鼠自由拖動調大小，並記憶於瀏覽器 */
const VILLAGE_TOME_STORAGE_KEY = 'elondia.villageTomeSize'
const VILLAGE_TOME_DEFAULT_W = 446
const VILLAGE_TOME_DEFAULT_H = 420
function loadVillageTomeSize(): { w: number; h: number } {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(VILLAGE_TOME_STORAGE_KEY) : null
    if (raw) {
      const parsed = JSON.parse(raw) as { w?: number; h?: number }
      if (typeof parsed.w === 'number' && typeof parsed.h === 'number' && Number.isFinite(parsed.w) && Number.isFinite(parsed.h)) {
        return {
          w: Math.max(320, Math.min(760, Math.round(parsed.w))),
          h: Math.max(240, Math.min(800, Math.round(parsed.h))),
        }
      }
    }
  } catch { /* ignore storage errors */ }
  return { w: VILLAGE_TOME_DEFAULT_W, h: VILLAGE_TOME_DEFAULT_H }
}
const initTomeSize = loadVillageTomeSize()
const villageTomeW = ref(initTomeSize.w)
const villageTomeH = ref(initTomeSize.h)
const villageTomeResizing = ref(false)

const villageTomeClamped = computed(() => {
  const scale = Math.max(0.5, hudScale.value || 1)
  const maxW = Math.max(340, Math.min(760, Math.floor((vpW.value - 120) / scale)))
  const maxH = Math.max(260, Math.min(800, Math.floor((vpH.value - 110) / scale)))
  const w = Math.max(320, Math.min(maxW, villageTomeW.value))
  const h = Math.max(240, Math.min(maxH, villageTomeH.value))
  return { w, h }
})

const villageTomeStyle = computed(() => {
  if (!villageView.value) return undefined
  const { w, h } = villageTomeClamped.value
  return { width: `${w}px`, height: `${h}px` }
})

function resetVillageTomeSize() {
  villageTomeW.value = VILLAGE_TOME_DEFAULT_W
  villageTomeH.value = VILLAGE_TOME_DEFAULT_H
  try {
    localStorage.removeItem(VILLAGE_TOME_STORAGE_KEY)
  } catch { /* ignore */ }
}

let stopTomeResize: (() => void) | null = null

function startVillageTomeResize(edge: 'left' | 'top' | 'corner', ev: PointerEvent) {
  if (!villageView.value) return
  stopTomeResize?.()
  ev.preventDefault()
  ev.stopPropagation()
  const target = ev.currentTarget as HTMLElement | null
  try { target?.setPointerCapture(ev.pointerId) } catch { /* ignore */ }
  const startX = ev.clientX
  const startY = ev.clientY
  const startW = villageTomeW.value
  const startH = villageTomeH.value
  const scale = Math.max(0.5, hudScale.value || 1)
  const maxW = Math.max(340, Math.min(760, Math.floor((vpW.value - 120) / scale)))
  const maxH = Math.max(260, Math.min(800, Math.floor((vpH.value - 110) / scale)))
  villageTomeResizing.value = true

  const onMove = (e: PointerEvent) => {
    if (edge === 'left' || edge === 'corner') {
      const nextW = Math.round(startW + (startX - e.clientX) / scale)
      villageTomeW.value = Math.max(320, Math.min(maxW, nextW))
    }
    if (edge === 'top' || edge === 'corner') {
      const nextH = Math.round(startH + (startY - e.clientY) / scale)
      villageTomeH.value = Math.max(240, Math.min(maxH, nextH))
    }
  }
  const cleanup = () => {
    villageTomeResizing.value = false
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    if (stopTomeResize === cleanup) stopTomeResize = null
  }
  const onUp = () => {
    cleanup()
    try {
      localStorage.setItem(VILLAGE_TOME_STORAGE_KEY, JSON.stringify({ w: villageTomeW.value, h: villageTomeH.value }))
    } catch { /* ignore */ }
  }
  stopTomeResize = cleanup
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}
/** 懸浮互動卷宗（場所 / 此處人物；休整與意向已移至頂部桌屏右卡） */
const drawerTab = ref<'place' | 'people' | null>(null)
const showRestDialog = ref(false)
const showWorldMap = ref(false)
const showCampNotebook = ref(false)
function openDrawer(tab: 'place' | 'people') {
  if (game.dialogueNpcId) game.closeNpcDialogue(false)
  if (tab === 'place') game.focusedFacilityKind = null
  drawerTab.value = drawerTab.value === tab ? null : tab
}

function openFacilityFromNpc(kind: CellKind) {
  if (game.dialogueNpcId) game.closeNpcDialogue(false)
  game.focusedFacilityKind = kind
  drawerTab.value = 'place'
}

watch(drawerTab, (tab) => {
  if (tab !== 'place') game.focusedFacilityKind = null
})
const DESKTOP_PEOPLE_PAUSE_TOKEN = 'desktop-people-drawer'
watch(
  () => !inCombat.value && drawerTab.value === 'people',
  (viewingPeople) => {
    if (viewingPeople) game.acquireWorldPause(DESKTOP_PEOPLE_PAUSE_TOKEN)
    else game.releaseWorldPause(DESKTOP_PEOPLE_PAUSE_TOKEN)
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => game.releaseWorldPause(DESKTOP_PEOPLE_PAUSE_TOKEN))

const inCampMap = computed(() => game.inCampMap)
const campDockEl = ref<HTMLElement | null>(null)
const campDockReady = computed(
  () => !!campDockEl.value && inCampMap.value && !storyHere.value && !inCombat.value && !inWorldMapView.value && mapBoardOpen.value && !boardHoisted.value,
)
const campLogList = computed(() => game.campLogEntries)
const campPlace = computed<RestPlace | null>(() => {
  const c = game.cell
  const a = game.area
  if (isBarracksBed(s.value)) return 'barracks'
  if (isAtInn(s.value)) return 'inn'
  if (c.kind === 'safe' && !isDungeonCampfire(s.value)) return 'safe'
  if (a.kind === 'home') return 'home'
  if (canCampHere(s.value)) return 'camp'
  if (a.kind === 'settlement') return 'inn'
  return null
})
const campBlockedReason = computed(() => {
  if (inCampMap.value) return null
  if (isDungeonCampfire(s.value)) return '地下城的篝火只能短休（安全不會被襲擊），長休請返回城鎮旅店、自家或在城外紮營'
  if (!campPlace.value) return '此處無法紮營長休（需旅店、私宅或【星夜露宿】）'
  const b = longRestBlocked(s.value, campPlace.value)
  if (b) return b
  if (campPlace.value === 'inn' && s.value.money_cc < innCost(s.value)) {
    return `旅費不足（需 ${formatMoney(innCost(s.value))}）`
  }
  const rations = s.value.inventory.find((i) => i.name === '乾糧')?.qty ?? 0
  if ((campPlace.value === 'safe' || campPlace.value === 'camp') && rations < s.value.party.length) {
    return `乾糧不足（需 ${s.value.party.length} 份）`
  }
  return null
})

function onBigCampButtonClick() {
  if (inCampMap.value) {
    void game.finishCampAndSleep()
    return
  }
  if (campBlockedReason.value || !campPlace.value) {
    showRestDialog.value = true
    return
  }
  void game.startCampLongRest(campPlace.value)
}

watch(() => game.guildDialog, (v) => {
  // AppDialog 已 Teleport 至 body，直接開啟委託公告欄／公會櫃檯，不再於地圖上強行拉出 place 抽屜遮罩，避免連點公告欄造成競態與殘留
  if (v && drawerTab.value === 'people') drawerTab.value = null
})

watch(inCombat, (on) => {
  if (on) {
    drawerTab.value = null
    showRestDialog.value = false
    worldMapMode.value = false
  }
})

/** 出城／進城／進出建築／上下樓／換層／離開特殊圖／啟程旅行／傳送時自動收起懸浮卷宗與地圖彈窗，並同步大世界快速旅行與局部遭遇地圖切換！ */
const areaTransitionKey = computed(() => (game.state ? `${game.area.key}|${game.state.location}|${game.state.road ? 'road' : ''}` : ''))
watch(areaTransitionKey, () => {
  drawerTab.value = null
  showWorldMap.value = false
  showRestDialog.value = false
  if (onWorldRoad.value) {
    worldMapMode.value = true
  } else {
    worldMapMode.value = false
    mapBoardOpen.value = true
  }
  if (game.guildDialog) game.guildDialog = null
})

watch(
  onWorldRoad,
  (active) => {
    if (active) {
      drawerTab.value = null
      showWorldMap.value = false
      showRestDialog.value = false
      worldMapMode.value = true
    } else if (!inCombat.value) {
      worldMapMode.value = false
      mapBoardOpen.value = true
    }
  },
  { immediate: true },
)

watch(
  () => fastTravel.activeRoutePath.value,
  (path) => {
    const j = fastTravel.journey.value
    if (path && j) {
      scene3dRef.value?.atlasSetSelection(j.toId, path)
    }
  },
)

/** 同區移動到其他格子時，自動收起原本針對舊格子的場所卷宗 */
watch(() => (game.state ? `${pos.value.x},${pos.value.y}` : ''), () => {
  if (drawerTab.value === 'place') drawerTab.value = null
})

/** 2D 平面詳圖彈窗（西大陸／東大陸平面圖） */

const mapTab = ref<'overview' | 'continent' | 'east'>('continent')
const pendingWorldFocusNode = ref<string | null>(null)
function openWorldMap() {
  drawerTab.value = null
  showRestDialog.value = false
  if (atlasPhase.value === 'idle') {
    streetOpacityRaw = 1
    flightStreetVisible.value = true
  }
  worldMapMode.value = true
}
function focusNpcOnWorldMap(locationId: string) {
  pendingWorldFocusNode.value = locationId
  openWorldMap()
  if (atlasPhase.value === 'open') {
    scene3dRef.value?.atlasFlyToNode(locationId, true)
    pendingWorldFocusNode.value = null
  }
}
watch(atlasPhase, (phase) => {
  if (phase === 'idle' && !worldMapMode.value) {
    streetOpacityRaw = 1
    flightStreetVisible.value = true
    applyStreetFlightStyle(1)
  }
  if (phase === 'open' && pendingWorldFocusNode.value) {
    const id = pendingWorldFocusNode.value
    pendingWorldFocusNode.value = null
    scene3dRef.value?.atlasFlyToNode(id, true)
  }
})
watch(streetWrapRef, (el) => {
  if (!el) return
  applyStreetFlightStyle(atlasPhase.value === 'transition' ? streetOpacityRaw : 1)
}, { flush: 'post' })
watch(
  () => game.pendingWorldMapFocusLoc,
  async (locId) => {
    if (!locId) return
    game.pendingWorldMapFocusLoc = null
    pendingWorldFocusNode.value = locId
    openWorldMap()
    await nextTick()
    if (atlasPhase.value === 'open') {
      scene3dRef.value?.atlasFlyToNode(locId, true)
      pendingWorldFocusNode.value = null
    }
  },
)
function onWorldMapTravelled() {
  // 啟程後保持在 3D 大世界地圖，直接啟動類《天國：拯救》角色自動移動！
  worldMapMode.value = true
  fastTravel.resumeCameraFollow()
}
function open2dWorldMaps() {
  mapTab.value = loc.value.region.startsWith('yanhua') ? 'east' : 'continent'
  showWorldMap.value = true
}

/** 當前腳下格是否有可互動場所或通道 */
const spotInfo = computed(() => {
  const c = game.cell
  const k = effectiveKind(c)
  if (c.kind === 'link') {
    return { label: `前往・${linkTargetName(s.value) ?? '別處'}`, action: 'link' as const, hot: true }
  }
  const p = position(s.value)
  const runnableQ = (s.value.quests ?? []).find(
    (q) => q.status === 'accepted' && q.area !== 'dungeon' && questRunnableHere(s.value, { ...q, spot: questSpot(q) }),
  )
  if (runnableQ) {
    return { label: `⚡ 執行・${runnableQ.title}`, action: 'place' as const, hot: true }
  }
  const spotName = currentSceneSpots.value.get(`${p.x},${p.y}`)
  if (spotName) {
    return { label: `打開・${spotName}`, action: 'place' as const, hot: true }
  }
  if (PASSIVE_SPOT_KINDS.has(k)) {
    const nearGate = findTriggerCellInRange(s.value, (x) => x.kind === 'gate' || x.kind === 'exit', GATE_TRIGGER_RADIUS)
    if (nearGate) {
      const gName = nearGate.cell.name || cellName(nearGate.cell.kind) || '城門'
      return { label: `打開・${gName}`, action: 'place' as const, hot: true }
    }
  }
  const name = c.name || cellName(k) || '此處'
  return {
    label: PASSIVE_SPOT_KINDS.has(k) ? `場所卷宗` : `打開・${name}`,
    action: 'place' as const,
    hot: !PASSIVE_SPOT_KINDS.has(k),
  }
})

const nearCount = computed(() => game.here.filter((p) => p.dist <= TALK_RANGE).length)

function onSpotClick() {
  if (inCampMap.value && (game.cell.kind === 'bed' || game.cell.kind === 'exit')) {
    void game.finishCampAndSleep()
    return
  }
  if (spotInfo.value.action === 'link') {
    drawerTab.value = null
    game.crossLink()
  } else {
    openDrawer('place')
  }
}

function onStageKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
  if (aiFloatOpen.value) {
    aiFloatOpen.value = false
    return
  }
  if (worldMapMode.value && !onWorldRoad.value) {
    worldMapMode.value = false
    return
  }
  if (drawerTab.value !== null) {
    drawerTab.value = null
  }
}

const isFreeTableView = computed(() => !inCombat.value && !inWorldMapView.value && !mapBoardOpen.value && drawerTab.value === null)
const scene3dSuspended = computed(() => !!props.cutsceneActive || ((villageView.value || dungeon3dView.value) && !inWorldMapView.value && atlasPhase.value === 'idle'))
const isModalBlockingScene = computed(() => !!(
  props.appModalOpen
  || eventDialogOpen.value
  || s.value?.roadEvent
  || game.newspaperModalOpen
  || game.nobilityPanelOpen
  || game.lifeSkillsDialogOpen
  || game.campRosterDialogOpen
  || game.cookingMinigameOpen
  || game.smithingMinigameOpen
  || game.guildDialog
  || !!game.activeDebate
  || game.debateLoading
  || showWorldMap.value
  || showRestDialog.value
  || showCampNotebook.value
  || manorPanelCityId.value
  || drawerTab.value !== null
))

/** 中世紀酒館原聲與環境音狀態（點擊頁面任意處自動解鎖，支援一鍵靜音與分軌開關） */
const audioState = ref<TavernAudioState>(tavernAudio.getState())
let unsubAudio: (() => void) | null = null

// 打開 3D 世界輿圖沙盤時平滑切入旅行行軍配樂；關閉回到桌面日常時平滑漸變回所屬地區原聲
watch(inWorldMapView, (open) => {
  const combat = s.value?.combat
  const isBoss = !!combat?.combatants.some((c) => c.side === 'enemy' && (c.boss || c.headliner))
  tavernAudio.setScene({
    inCombat: !!combat,
    isBoss,
    isResting: !!s.value.campSession || game.inCampMap,
    isTraveling: open || onWorldRoad.value,
    region: loc.value?.region || 'central',
  })
})

/** 視窗化自適應等比例縮放：視窗變窄或變矮時同比例縮小桌面懸浮 HUD，確保所有卡片、按鈕與沙盒地圖互不重疊 */
const vpW = ref(typeof window !== 'undefined' ? window.innerWidth : 1920)
const vpH = ref(typeof window !== 'undefined' ? window.innerHeight : 1080)
const hudScale = computed(() => computeTabletopHudScale(vpW.value, vpH.value, !tomeHidden.value))
const dmInnerRef = ref<HTMLElement | null>(null)
const dmRawH = ref(182)
let dmResizeObs: ResizeObserver | null = null

function syncViewportSize() {
  if (typeof window === 'undefined') return
  vpW.value = window.innerWidth
  vpH.value = window.innerHeight
}

watch(dmInnerRef,(el,old)=>{
  if(old)dmResizeObs?.unobserve(old)
  if(!el||typeof ResizeObserver==='undefined')return
  dmResizeObs??=new ResizeObserver(measureDmHeight)
  dmResizeObs.observe(el)
  measureDmHeight()
},{flush:'post'})
function measureDmHeight() {
  const el = dmInnerRef.value
  if (!el) return
  const h = el.offsetHeight
  if (Number.isFinite(h) && h > 0) dmRawH.value = Math.ceil(h)
}

function onFirstUserGesture() {
  if (!audioState.value.muted) {
    tavernAudio.ensureStarted()
  }
}

let atlasPrewarmHandle: number | null = null
let atlasPrewarmUsedIdle = false

onMounted(() => {
  syncViewportSize()
  window.addEventListener('resize', syncViewportSize, { passive: true })
  measureDmHeight()
  if (typeof ResizeObserver !== 'undefined' && dmInnerRef.value) {
    dmResizeObs ??= new ResizeObserver(measureDmHeight)
    dmResizeObs.observe(dmInnerRef.value)
  }
  unsubAudio = tavernAudio.subscribe((st) => {
    audioState.value = st
  })
  window.addEventListener('pointerdown', onFirstUserGesture, { once: true })
  window.addEventListener('keydown', onFirstUserGesture, { once: true })
  window.addEventListener('keydown', onStageKeyDown)
  if (typeof window !== 'undefined') {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      atlasPrewarmUsedIdle = true
      atlasPrewarmHandle = win.requestIdleCallback(() => {
        atlasPrewarmHandle = null
        prewarmWorldAtlasCache()
      }, { timeout: 2500 })
    } else {
      atlasPrewarmUsedIdle = false
      atlasPrewarmHandle = window.setTimeout(() => {
        atlasPrewarmHandle = null
        prewarmWorldAtlasCache()
      }, 1500)
    }
  }
})

onBeforeUnmount(() => {
  stopTomeResize?.()
  if (atlasPrewarmHandle !== null && typeof window !== 'undefined') {
    const win = window as Window & { cancelIdleCallback?: (id: number) => void }
    if (atlasPrewarmUsedIdle && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(atlasPrewarmHandle)
    } else {
      window.clearTimeout(atlasPrewarmHandle)
    }
    atlasPrewarmHandle = null
  }
  window.removeEventListener('resize', syncViewportSize)
  dmResizeObs?.disconnect()
  dmResizeObs = null
  unsubAudio?.()
  unsubAudio = null
  window.removeEventListener('pointerdown', onFirstUserGesture)
  window.removeEventListener('keydown', onFirstUserGesture)
  window.removeEventListener('keydown', onStageKeyDown)
})
</script>

<template>
  <div
    class="tabletop-root"
    :class="{ combat: inCombat, 'free-view': isFreeTableView, 'hud-scaled': hudScale < 0.999 }"
    :style="{ '--hud-scale': String(hudScale), '--dm-raw-h': `${dmRawH}px`, '--village-tome-w': `${villageTomeClamped.w}px` }"
  >
    <!-- 底層真正 3D 建模跑團大木桌（涵蓋全屏底層，支援 3D 賞桌、戰典展開、以及左右推拉隔斷轉場揭示的真 3D 沙盤世界地圖！） -->
    <Tabletop3DScene
      ref="scene3dRef"
      :map-url="tableBgUrl"
      :interactive="isFreeTableView"
      :suspended="scene3dSuspended"
      :modal-paused="isModalBlockingScene"
      :atlas-popup-open="!!fastTravel.activeEncounter.value || !!s.roadEvent"
      :combat-active="inCombat || reading"
      :story-active="reading"
      :world-map-active="worldMapMode"
      :here-location="loc.id"
      :atlas-traveler="atlasTravelerState"
      :atlas-npc-travelers="atlasNpcTravelers"
      @projection-ready="combatProjection = $event"
      @webgl-lost="combatProjection = null"
      @atlas-phase="atlasPhase = $event"
      @village-flight="onVillageFlight"
      @atlas-frame="onAtlasFrame"
      @open-world-map="openWorldMap"
      @atlas-user-pan="fastTravel.detachCameraFollow()"
    />

    <!-- 3D 大木桌世界輿圖全屏懸浮 HUD（隔斷門拉開後淡入） -->
    <Dungeon3DStage
      v-if="dungeon3dView"
      :key="`d3d:${game.area.key}:${game.sessionRev}`"
      :blocked="!!drawerTab || showRestDialog || inWorldMapView || game.campRosterDialogOpen"
      @flat="dungeonFlat = true"
      @leave="openWorldMap"
      @open-inventory="emit('openInventory')"
      @open-party="emit('openParty')"
      @rest="showRestDialog = true"
      @place="openDrawer('place')"
    />
    <div v-if="dungeon3dView && game.dialogueNpcId" class="d3d-npc-dialogue-overlay">
      <TabletopNpcDialogue
        @open-facility="openFacilityFromNpc"
        @open-rest="showRestDialog = true"
        @open-travel="openWorldMap"
      />
    </div>
    <div v-if="!dungeon3dView && villageView" ref="streetWrapRef" class="village-street-wrap" :class="{ 'flight-passive': inWorldMapView }">
      <VillageStreet
        ref="villageStreetRef"
        :key="streetKey"
        :blocked="!!drawerTab || showRestDialog || inWorldMapView || game.campRosterDialogOpen || !!manorPanelCityId"
        :suspended="inWorldMapView || !!game.activeDebate || game.debateLoading || !!game.campTheatre"
        @flat="villageFlat=true" @atlas="openWorldMap" @place="openDrawer('place')" @bag="emit('openInventory')" @rest="showRestDialog=true" @sleep="onBigCampButtonClick" @manor="openManorPanel"
      />
    </div>
    <ManorEstatePanel
      v-if="manorPanelEval"
      :open="!!manorPanelCityId"
      :city-id="manorPanelEval.def.cityId"
      :city-name="manorPanelEval.def.cityName"
      :manor-name="manorPanelEval.def.name"
      :manor-title="manorPanelEval.def.title"
      :subtitle="manorPanelEval.def.subtitle"
      :owned="manorPanelEval.owned"
      :acquired-via="manorPanelEval.ownedRecord?.acquiredVia"
      :acquired-day="manorPanelEval.ownedRecord?.acquiredDay"
      :can-buy="manorPanelEval.canBuy"
      :meets-rank="manorPanelEval.meetsRank"
      :current-rank-label="manorPanelEval.currentRankLabel"
      :price-cc="manorPanelEval.priceCc"
      :player-money-cc="game.state?.money_cc ?? 0"
      :has-enough-money="manorPanelEval.hasEnoughMoney"
      :block-reason="manorPanelEval.reason"
      :quest-hint="manorPanelEval.questHint"
      :has-custom3-d="manorPanelEval.def.hasCustom3D"
      :in-manor-now="inManorArea && currentManorParsed?.cityId === manorPanelEval.def.cityId"
      @close="manorPanelCityId = null"
      @visit="visitManorFromPanel"
      @buy="buyManorFromPanel"
      @enter-hall="enterManorHallFromPanel"
      @enter-city="leaveManorToHostCity"
      @leave-manor="leaveManorFromPanel"
    />
    <WorldMapHud
      :here="loc.id"
      :in-manor-city-id="inManorArea ? currentManorParsed?.cityId : undefined"
      :visible="atlasPhase === 'open'"
      :screen-labels="atlasFrame.screenLabels"
      :region-labels="atlasFrame.regionLabels"
      :realm-labels="atlasFrame.realmLabels"
      :npc-traveler-labels="atlasFrame.npcTravelerLabels"
      :manor-labels="atlasFrame.manorLabels"
      :story-locations="storyLocations"
      :news-locations="newsLocations"
      :active-diorama-node="atlasFrame.activeDioramaNode"
      :cam-dist="atlasFrame.camDist"
      :cam-yaw="atlasFrame.camYaw"
      :journey="fastTravel.journey.value"
      :speed-mode="fastTravel.speedMode.value"
      :paused="fastTravel.pausedByUser.value"
      :slowing-for-event="fastTravel.slowingForEvent.value"
      :following-camera="fastTravel.followTraveler.value"
      :active-encounter="fastTravel.activeEncounter.value"
      :encounter-countdown-ratio="fastTravel.encounterCountdownRatio.value"
      :encounter-countdown-seconds="fastTravel.encounterCountdownLeft.value"
      :ambient-activity="fastTravel.currentAmbientActivity.value"
      :ambient-key="fastTravel.ambientActivitySeq.value"
      @close="worldMapMode = false"
      @travelled="onWorldMapTravelled"
      @open2d-maps="open2dWorldMaps"
      @fly-overview="scene3dRef?.atlasFlyToOverview()"
      @fly-node="(id, closeUp) => scene3dRef?.atlasFlyToNode(id, closeUp)"
      @focus-point="(wx, wz) => scene3dRef?.atlasFocusPoint(wx, wz, 42, 0.86)"
      @zoom="(f) => scene3dRef?.atlasZoom(f)"
      @reset-north="scene3dRef?.atlasResetNorth()"
      @set-top-down="(on) => scene3dRef?.atlasSetTopDown(on)"
      @set-light-mood="(m) => scene3dRef?.atlasSetLightMood(m)"
      @set-routes-visible="(on) => scene3dRef?.atlasSetRoutesVisible(on)"
      @set-borders-visible="(on) => scene3dRef?.atlasSetBordersVisible(on)"
      @set-filters="(f) => scene3dRef?.atlasSetFilters(f)"
      @set-selection="(id, p) => scene3dRef?.atlasSetSelection(id, p)"
      @toggle-speed="fastTravel.toggleSpeed()"
      @toggle-pause="fastTravel.togglePause()"
      @refocus-traveler="onRefocusTraveler"
      @engage-encounter="onEngageEncounter"
      @bypass-encounter="fastTravel.chooseBypass()"
      @open-manor="openManorPanel"
      @return-to-city="leaveManorToHostCity"
    />
    <DungeonBook v-if="reading" :key="game.sessionRev" :surface="combatProjection?.surface"
      @settings="emit('openSettings','models')"
      @open-party="emit('openParty')"
      @open-inventory="emit('openInventory')"
      @open-character="(id) => emit('openCharacter', id, 'stats')"
      @leave="game.suspendDungeonStoryToGate(); openWorldMap()" />
    <div v-if="inCombat && combatProjection" class="combat-orbit-controls" role="group" aria-label="戰典視角控制">
      <span class="orbit-hint">中鍵拖動旋轉・滾輪縮放</span>
      <button type="button" title="向左旋轉" aria-label="向左旋轉戰典視角" @click="combatProjection?.orbit(-0.24, 0)">↶</button>
      <button type="button" title="抬高視角" aria-label="抬高戰典視角" @click="combatProjection?.orbit(0, 0.14)">↑</button>
      <button type="button" title="降低視角" aria-label="降低戰典視角" @click="combatProjection?.orbit(0, -0.14)">↓</button>
      <button type="button" title="向右旋轉" aria-label="向右旋轉戰典視角" @click="combatProjection?.orbit(0.24, 0)">↷</button>
      <button type="button" class="orbit-reset" title="重置視角" aria-label="重置戰典視角" @click="combatProjection?.resetOrbit()">重置</button>
    </div>
    <!-- Only the ground grid is projected when 3D projection is active; otherwise fall back cleanly to full 2D battlefield. -->
    <div v-if="inCombat" class="combat-floating-hud" :class="{ 'fallback-2d': !combatProjection }">
      <CombatView :tabletop-surface="!!combatProjection" />
    </div>

    <!-- 魔獸爭霸 3 風格鐵鏈吊裝總成：頂部 DM 三欄位＋沙盒世界地圖作為整體，點擊 3D 賞桌或進入戰鬥時由雙鐵鏈垂直拉出畫面，結束／重開時原位垂降歸位 -->
    <div
      v-if="!storyHere && !dungeon3dView" class="table-center wc3-hoist-stage"
      :class="{ 'tome-open': !tomeHidden, 'board-closed': boardHoisted, 'village-centered': villageView, 'camp-centered': inCampMap, 'has-dialogue': !!game.dialogueNpcId }"
    >
      <div
        class="wc3-hoist-rig"
        :class="{ streets: villageView, hoisted: boardHoisted, 'has-toggled': hoistToggled }"
        :inert="boardHoisted"
        :aria-hidden="boardHoisted"
      >
        <!-- 兩條自螢幕頂部垂下的中世紀重鍛鐵鏈，勾住 DM 頂欄三卡與下方沙盒地圖板 -->
        <div class="wc3-chain left" aria-hidden="true">
          <span class="chain-links" />
          <span class="chain-shackle" />
        </div>
        <div class="wc3-chain right" aria-hidden="true">
          <span class="chain-links" />
          <span class="chain-shackle" />
        </div>

        <div class="dm-top-slot">
          <div ref="dmInnerRef" class="dm-top-inner">
            <TabletopDmScreen
              :collapsed="dmPanelCollapsed"
              @toggle="dmPanelCollapsed = !dmPanelCollapsed"
              @open-world-map="openWorldMap"
              @open-notebook="emit('openNotebook')"
              @open-rest-more="showRestDialog = true"
              @open-place="openDrawer('place')"
              @focus-world-node="focusNpcOnWorldMap"
            />
            <TabletopNpcDialogue
              v-if="game.dialogueNpcId"
              @open-facility="openFacilityFromNpc"
              @open-rest="showRestDialog = true"
              @open-travel="openWorldMap"
            />
          </div>
        </div>

        <div v-if="inManorArea && !inWorldMapView && !inCombat && !game.dialogueNpcId" class="manor-quick-bar">
          <button type="button" class="manor-qbtn primary" @click="openManorPanel(currentManorParsed?.cityId || 'dawnlight')">🏛️ 莊園地契</button>
          <button type="button" class="manor-qbtn primary" @click="leaveManorToHostCity()">🏘️ 返回{{ currentManorCityName }}</button>
          <button v-if="currentManorParsed?.zone !== 'grounds'" type="button" class="manor-qbtn" @click="game.enterManor(currentManorParsed?.cityId || 'dawnlight', 'grounds')">🌳 室外庭院</button>
          <button v-if="currentManorParsed?.zone !== 'hall_1f'" type="button" class="manor-qbtn" @click="game.enterManor(currentManorParsed?.cityId || 'dawnlight', 'hall_1f')">🚪 主宅 1F</button>
          <button v-if="currentManorParsed?.zone !== 'hall_2f'" type="button" class="manor-qbtn" @click="game.enterManor(currentManorParsed?.cityId || 'dawnlight', 'hall_2f')">🛏️ 主宅 2F</button>
          <button type="button" class="manor-qbtn" @click="openWorldMap()">🗺️ 世界地圖</button>
        </div>

        <!-- 連接頂部三欄與沙盒地圖板的短鐵鏈吊環，確保視覺與運動完全一體 -->
        <div v-if="!villageView" class="wc3-bridge-chains" aria-hidden="true">
          <span class="bridge-chain left" />
          <span class="bridge-chain right" />
        </div>

        <div v-if="s.road && game.area.kind !== 'road' && !inCampMap" class="road-float">
          <RoadPanel compact />
        </div>

        <!-- 寬敞長方形羊皮紙測繪地圖板 -->
        <div v-if="!villageArea || villageFlat" class="board-perspective" :class="{ tilted: tiltMode }">
          <div class="parchment-board">
            <div class="board-pins" aria-hidden="true">
              <span class="pin tl" /><span class="pin tr" />
              <span class="pin bl" /><span class="pin br" />
            </div>

            <div class="board-head">
              <ExpeditionBar />
              <div class="board-head-acts">
                <button
                  type="button"
                  class="tilt-toggle bag-board-btn"
                  title="開啟行囊與裝備"
                  @click="emit('openInventory')"
                >
                  <GameIcon name="backpack" :size="15" />
                  <span>行囊</span>
                </button>
                <button
                  type="button"
                  class="tilt-toggle"
                  :title="tiltMode ? '切換為平面俯視角' : '切換為立體跑團桌面視角'"
                  @click="tiltMode = !tiltMode"
                >
                  <GameIcon name="compass" :size="13" />
                  <span>{{ tiltMode ? '立體視角' : '平視' }}</span>
                </button>
                <button
                  type="button"
                  class="tilt-toggle close-board"
                  title="收起區域地圖，以第一人稱拖拽、旋轉、縮放自由瀏覽 3D 跑團木桌與世界地圖！"
                  @click="mapBoardOpen = false"
                >
                  <span>✕ 收起賞桌</span>
                </button>
              </div>
            </div>

            <div class="board-map-shell">
              <button v-if="villageArea" @click="villageFlat=false">返回 2.5D 街景</button>
              <button v-else-if="dungeon3dArea" @click="dungeonFlat=false">🗡️ 返回 3D 越肩探索</button>
              <AreaMap />
            </div>

            <!-- 長休營地快捷活動列專屬槽位：流內排在羊皮紙地圖與底部墨綠卡之間，徹底避免按鈕與底欄重疊 -->
            <div v-if="inCampMap" id="camp-board-dock" ref="campDockEl" class="camp-board-dock" />

            <!-- 墨綠黑板場景與檢定速覽卡（自右側古籍全量移至羊皮紙地圖板底部，整合地點、天數與火漆印章） -->
            <footer class="board-slate-card">
              <div class="slate-banner">
                <span class="banner-loc">
                  <b>{{ game.area.name }}</b>
                  <small>{{ loc.name }}・{{ regionName }}・第 {{ s.time.day }} 天</small>
                </span>
                <span class="banner-right">
                  <span class="banner-time">{{ clock }}・{{ periodLabel }}</span>
                  <span class="banner-compass" aria-hidden="true">北 ↑</span>
                </span>
              </div>

              <div class="slate-body">
                <template v-if="latestCheck">
                  <div class="check-grid">
                    <div class="chk-row"><span>屬性</span><b>{{ latestCheck.attr ? attrName(latestCheck.attr) : '檢定' }}</b></div>
                    <div class="chk-row"><span>難度</span><b>DC {{ latestCheck.dc }}</b></div>
                    <div class="chk-row"><span>擲骰</span><b>{{ latestCheck.roll ?? '-' }}</b></div>
                    <div class="chk-row total"><span>合計</span><b>{{ latestCheck.total }}</b></div>
                  </div>
                </template>
                <template v-else>
                  <div class="slate-quick">
                    <div class="quick-spot">
                      <small>當前駐足・座標 ({{ pos.x }}, {{ pos.y }})</small>
                      <b>{{ slateSpotLabel }}</b>
                    </div>
                    <div class="quick-btns">
                      <button type="button" class="slate-btn" @click="openDrawer('place')">
                        <GameIcon name="door" :size="13" />場所互動
                      </button>
                      <button type="button" class="slate-btn" @click="showRestDialog = true">
                        <GameIcon name="bed" :size="13" />休整 / 施法
                      </button>
                    </div>
                  </div>
                </template>
              </div>

              <!-- 復古立體紅火漆印章 -->
              <div v-if="sealGlyph" class="wax-stamp" :class="sealGlyph.tone" aria-hidden="true">
                <span>{{ sealGlyph.text }}</span>
              </div>
            </footer>
          </div>
        </div>
      </div>

      <!-- 探索模式底部快捷動作條（左右嚴格 3-1-3 對稱鎏金托盤，正中嵌大圓形「長休／入睡」按鈕） -->
      <template v-if="!storyHere && !inCombat && !inWorldMapView">
        <div v-if="mapBoardOpen" class="dock-bar">
          <div class="dock-wing dock-left">
            <button
              type="button"
              class="dock-btn"
              :class="{ hot: spotInfo.hot, on: drawerTab === 'place' }"
              :title="inCampMap && game.cell.kind === 'bed' ? '就寢入睡' : inCampMap ? '營地設施' : spotInfo.label"
              @click="onSpotClick"
            >
              <GameIcon :name="inCampMap && game.cell.kind === 'bed' ? 'moon' : spotInfo.action === 'link' ? 'right' : 'door'" :size="14" />
              <span>{{ inCampMap && game.cell.kind === 'bed' ? '就寢入睡' : inCampMap ? '營地設施' : spotInfo.label }}</span>
            </button>
            <button type="button" class="dock-btn" :class="{ on: drawerTab === 'people' || game.campRosterDialogOpen }" @click="inCampMap ? game.openCampRosterDialog() : openDrawer('people')">
              <GameIcon name="users" :size="14" />
              <span>{{ inCampMap ? '營地編隊' : '此處人物' }}</span>
              <small v-if="inCampMap" class="dock-num">{{ (s.party.length + (s.campReserve?.length ?? 0)) }}/8</small>
              <small v-else-if="nearCount" class="dock-num">{{ nearCount }}</small>
            </button>
            <button
              type="button"
              class="dock-btn"
              title="打開生活技藝熟練度軌道（0～300 騎砍式專精）、AI 自由烹飪小遊戲與營地後勤加成"
              @click="game.openLifeSkillsDialog('skills')"
            >
              <span>⚒️ 生活技藝</span>
              <small v-if="pendingLifePerks > 0" class="dock-num">{{ pendingLifePerks }}</small>
            </button>
          </div>

          <!-- 底部正中醒目大圓形「長休／安然入睡」主按鈕 -->
          <button
            type="button"
            class="camp-orb-btn"
            :class="{ sleeping: inCampMap, disabled: !inCampMap && !!campBlockedReason, pulsing: inCampMap || (!campBlockedReason && campLogList.length > 0), 'tutorial-rest': !inCampMap && campPlace === 'barracks' && !campBlockedReason }"
            :aria-label="!inCampMap && campPlace === 'barracks' && !campBlockedReason ? '教學：開始營房長休，進入營地' : undefined"
            :title="!inCampMap && campPlace === 'barracks' && !campBlockedReason ? '教學：點此進入營地，與魯恩完成骰局後入睡' : inCampMap ? '結束長休營地自由交流，安然入睡迎接新的一天' : (campBlockedReason || `開啟長休夜話與營地休整${campLogList.length ? `（長休記事本有 ${campLogList.length} 件待演大事）` : ''}`)"
            @click="onBigCampButtonClick"
          >
            <span class="orb-ring" aria-hidden="true" />
            <GameIcon :name="inCampMap ? 'bed' : 'moon'" :size="21" />
            <span class="orb-label">{{ inCampMap ? '入睡' : campPlace === 'barracks' && !campBlockedReason ? '教學長休' : '長休' }}</span>
            <span v-if="!inCampMap && campLogList.length > 0" class="orb-badge">{{ campLogList.length }}</span>
          </button>

          <div class="dock-wing dock-right">
            <button type="button" class="dock-btn" title="查看長休記事本（下次長休預定演繹的事件佇列）" @click="showCampNotebook = true">
              <GameIcon name="book" :size="14" />
              <span>長休記事</span>
              <small v-if="campLogList.length" class="dock-num">{{ campLogList.length }}</small>
            </button>
            <button
              type="button"
              class="dock-btn"
              title="打開骰子工坊與成就殿堂：自由配置武器／技能／附傷 3D 骰子外觀，查看成就解鎖進度"
              @click="achievements.openDialog('dice')"
            >
              <span>🎲 骰子／成就</span>
              <small v-if="achievements.unreadCount > 0" class="dock-num">{{ achievements.unreadCount }}</small>
            </button>
            <button type="button" class="dock-btn" :title="inCampMap ? '切回平面地圖或第一人稱賞桌' : '收起區域地圖，第一人稱拖拽瀏覽 3D 雕花木桌與世界地圖'" @click="mapBoardOpen = false">
              <GameIcon name="compass" :size="14" />
              <span>3D 賞桌</span>
            </button>
          </div>
        </div>

        <!-- 收起中間地圖後的「第一人稱坐姿原位 360° 環顧酒館與賞桌」浮動控制條 -->
        <div v-else class="free-table-bar">
          <span class="free-hint">🖱️ 拖動 360° 轉頭環顧酒館 · 滾輪拉近 · 點擊桌心世界地圖進入 3D 沙盤 · 雙擊回看桌面</span>
          <div class="free-acts">
            <button type="button" class="dock-btn hot" @click="mapBoardOpen = true">
              <GameIcon name="map" :size="14" />
              <span>展開區域地圖</span>
            </button>
            <button
              type="button"
              class="dock-btn"
              title="啟動桌面推拉隔斷機關，進入 3D 立體世界輿圖（也可直接點擊桌心世界地圖）"
              @click="openWorldMap"
            >
              <GameIcon name="compass" :size="14" />
              <span>3D 世界地圖</span>
            </button>
            <div class="look-presets" role="group" aria-label="快捷轉頭視角">
              <button type="button" class="preset-btn" title="回看正前方跑團桌面" @click="scene3dRef?.lookAtPreset('table')">桌面</button>
              <button type="button" class="preset-btn" title="抬頭看正前方熊熊燃燒的酒館大壁爐" @click="scene3dRef?.lookAtPreset('hearth')">壁爐</button>
              <button type="button" class="preset-btn" title="向左轉頭看酒館橡木吧台與酒架" @click="scene3dRef?.lookAtPreset('bar')">吧台</button>
              <button type="button" class="preset-btn" title="轉身環顧酒館大門、懸賞欄與二樓階梯" @click="scene3dRef?.lookAtPreset('room')">後廳</button>
              <button type="button" class="preset-btn" title="低頭細看車削雕花桌腳與織毯" @click="scene3dRef?.lookAtPreset('legs')">桌腳</button>
            </div>
            <select v-model="tableMapMode" class="map-switch" aria-label="切換桌面世界地圖">
              <option value="auto">桌圖：隨所在地</option>
              <option value="west">桌圖：埃隆迪亞大陸</option>
              <option value="east">桌圖：炎華之地</option>
              <option value="world">桌圖：雙大陸總覽</option>
            </select>
            <button type="button" class="dock-btn" @click="tomeHidden = !tomeHidden">
              <GameIcon name="book" :size="14" />
              <span>{{ tomeHidden ? '顯示日誌卷軸' : '隱藏日誌全屏賞桌' }}</span>
            </button>
            <button
              type="button"
              class="dock-btn"
              :class="{ on: !audioState.muted }"
              :title="audioState.muted ? '點擊取消靜音' : `正在播放：${audioState.trackName}（點擊靜音）`"
              @click="tavernAudio.toggleMute()"
            >
              <span>{{ audioState.muted ? '🔇 靜音中' : `🔊 ${audioState.trackName}` }}</span>
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- 探索模式：左右懸浮 HUD 與卷宗抽屜 -->
    <template v-if="!storyHere && !inCombat && !inWorldMapView">
      <!-- 左上角懸浮 HUD（時鐘星盤 + 追蹤任務 + 隊伍成員名牌；3D 越肩地下城模式使用專屬概念圖極簡 HUD） -->
      <div v-if="!dungeon3dView" class="float-tl">
        <TabletopTopHud
          :crime="crime"
          :event-count="eventCount"
          :blocking-event="blockingEvent"
          @open-people="openDrawer('people')"
          @open-notebook="emit('openNotebook')"
          @open-relations="emit('openRelations')"
          @open-events="emit('openEvents')"
          @open-member="(id) => emit('openCharacter', id, 'stats')"
        />

        <!-- 酒館背景音樂 & 喧鬧氛圍音一鍵靜音控制條 -->
        <div class="tavern-audio-bar" role="group" aria-label="酒館音樂與環境音控制">
          <button
            type="button"
            class="audio-btn main"
            :class="{ muted: audioState.muted }"
            :title="audioState.muted ? '點擊取消靜音，開啟多地區爐火原聲與酒館環境音' : `正在播放：${audioState.trackName}（點擊一鍵靜音）`"
            @click="tavernAudio.toggleMute()"
          >
            <span class="audio-ico" aria-hidden="true">{{ audioState.muted ? '🔇' : '🔊' }}</span>
            <span>{{ audioState.muted ? '已靜音' : audioState.trackName }}</span>
          </button>
          <button
            type="button"
            class="audio-chip"
            :class="{ on: !audioState.muted && audioState.musicEnabled }"
            title="開關背景配樂（依地區、旅行、戰鬥與長休自動平滑漸變切換）"
            @click="tavernAudio.toggleMusic()"
          >樂</button>
          <button
            type="button"
            class="audio-chip"
            :class="{ on: !audioState.muted && audioState.ambienceEnabled }"
            title="開關酒館環境氛圍音（壁爐柴火／酒客喧鬧／碰杯喝酒；戰鬥與旅途中自動隱去）"
            @click="tavernAudio.toggleAmbience()"
          >喧</button>
        </div>

        <!-- 左側 NPC 位置查找器（預設收合零開銷，展開後可即時搜尋全世界／本城／同區 NPC 精確位置與一鍵尋路） -->
        <TabletopNpcLocator @focus-world-node="focusNpcOnWorldMap" />
      </div>

      <!-- 左下角懸浮主角檔案卡 -->
      <div v-if="!dungeon3dView" class="float-bl">
        <TabletopHeroCard
          :money-shown="moneyShown"
          @open-character="(id, tab) => emit('openCharacter', id, tab)"
          @open-party="emit('openParty')"
        />
      </div>

      <!-- 懸浮「場所／人物」羊皮紙卷宗抽屜 -->
      <div v-if="drawerTab !== null" class="drawer-backdrop" @click.self="drawerTab = null">
        <section class="drawer-sheet parchment">
          <header class="drawer-head">
            <nav class="drawer-tabs">
              <button type="button" :class="{ on: drawerTab === 'place' }" @click="drawerTab = 'place'">
                <GameIcon name="door" :size="14" />場所功能
              </button>
              <button type="button" :class="{ on: drawerTab === 'people' }" @click="drawerTab = 'people'">
                <GameIcon name="users" :size="14" />此處人物（{{ game.here.length }}）
              </button>
            </nav>
            <button type="button" class="drawer-close" aria-label="關閉卷宗" @click="drawerTab = null">✕</button>
          </header>
          <div class="drawer-body">
            <div v-if="drawerTab === 'place'"><PlacePanel /></div>
            <div v-else-if="drawerTab === 'people'"><PeoplePanel /></div>
          </div>
        </section>
      </div>
    </template>

    <!-- 右側「帶呼吸感的懸浮羊皮紙古籍窗口」（四邊離屏懸浮，透出 3D 星空與雕花木桌！新手村 3D 街道模式下自動縮為右下角半透明可拖曳縮放日誌窗） -->
    <div
      v-if="!storyHere && !dungeon3dView && !inCombat && !inWorldMapView && !tomeHidden"
      class="floating-tome"
      :class="{ 'village-compact': villageView, resizing: villageTomeResizing }"
      :style="villageTomeStyle"
    >
      <template v-if="villageView">
        <div
          class="tome-resize-left"
          title="左右拖動調整日誌寬度"
          @pointerdown="startVillageTomeResize('left', $event)"
        />
        <div
          class="tome-resize-top"
          title="上下拖動調整日誌高度"
          @pointerdown="startVillageTomeResize('top', $event)"
        />
        <div
          class="tome-resize-corner"
          title="拖動調整日誌大小（雙擊還原預設大小）"
          @pointerdown="startVillageTomeResize('corner', $event)"
          @dblclick.stop="resetVillageTomeSize"
        >
          <span class="corner-grip" aria-hidden="true" />
        </div>
      </template>
      <TabletopLogTome
        :compact="villageView"
        :pending-skills="pendingSkills"
        :suggestion-count="suggestionCount"
        :ready-quests="readyQuests"
        :enslaved="enslaved"
        :can-ask-master="canAskMaster"
        :owns-slaves="ownsSlaves"
        @open-party="emit('openParty')"
        @open-inventory="emit('openInventory')"
        @open-relations="emit('openRelations')"
        @open-notebook="emit('openNotebook')"
        @open-craft="emit('openCraft')"
        @open-contract="emit('openContract')"
        @open-slaves="emit('openSlaves')"
        @open-saves="emit('openSaves')"
        @open-settings="(sec) => emit('openSettings', sec)"
        @open-place="openDrawer('place')"
        @open-rest="showRestDialog = true"
        @open-world-map="openWorldMap"
        @switch-tab="(t) => emit('switchTab', t)"
        @quick-save="emit('quickSave')"
        @quick-load="emit('quickLoad')"
        @go-home="emit('goHome')"
        @hide-tome="tomeHidden = true"
      />
    </div>
    <button
      v-else-if="!storyHere && !dungeon3dView && !inCombat && !inWorldMapView"
      type="button"
      class="tome-restore-tab"
      :class="{ 'village-compact': villageView }"
      title="展開右側冒險日誌古籍"
      @click="tomeHidden = false"
    >
      <GameIcon name="book" :size="15" />
      <span>展開日誌</span>
    </button>

    <!-- 僅新手村 3D 街道模式：右上角統一極簡半透明暗金膠囊功能列（整合行囊／世界／平面／人際／AI敘事／復位，與左上角時鐘水平對齊，徹底消除頂部黑條與右側紅綠豎塊） -->
    <nav v-if="!storyHere && !inCombat && !inWorldMapView && villageView" class="village-top-right-bar" aria-label="城镇快捷功能列">
      <button type="button" class="vtr-btn" title="開啟行囊裝備" @click="emit('openInventory')">
        <GameIcon name="backpack" :size="14" /><span>行囊</span>
      </button>
      <button type="button" class="vtr-btn" title="開啟 3D 世界地圖" @click="openWorldMap">
        <GameIcon name="map" :size="14" /><span>世界</span>
      </button>
      <button type="button" class="vtr-btn" title="切換至 2D 平面沙盒地圖" @click="villageFlat = true">
        <GameIcon name="compass" :size="14" /><span>平面</span>
      </button>
      <button
        type="button"
        class="vtr-btn"
        :class="{ active: game.worldPaused }"
        :title="game.worldPaused ? '恢復世界時間與居民活動（Space）' : '暫停世界時間與居民活動（Space）'"
        @click="game.toggleWorldPause()"
      >
        <GameIcon :name="game.worldPaused ? 'play' : 'pause'" :size="14" /><span>{{ game.worldPaused ? '繼續' : '暫停' }}</span>
      </button>
      <span class="vtr-sep" aria-hidden="true" />
      <button type="button" class="vtr-btn" title="開啟人際關係與相識錄" @click="emit('openRelations')">
        <GameIcon name="heart" :size="14" /><span>人際</span>
        <b v-if="suggestionCount" class="vtr-badge">{{ suggestionCount }}</b>
      </button>
      <button
        type="button"
        class="vtr-btn nob"
        :class="{ 'can-promote': nobilityCanPromote }"
        :title="nobilityCanPromote ? '爵位可晉升！點擊開啟爵位與世界名聲面板' : '開啟爵位與世界名聲面板'"
        @click="game.openNobilityPanel()"
      >
        <GameIcon name="crown" :size="14" /><span>爵位</span>
        <b v-if="nobilityCanPromote" class="vtr-badge nob-dot">升</b>
      </button>
      <button
        type="button"
        class="vtr-btn news"
        :class="{ 'has-unread': game.unreadNewspaperCount > 0 }"
        :title="game.unreadNewspaperCount > 0 ? `有 ${game.unreadNewspaperCount} 期未讀《白鸛月報》！點擊翻閱` : '點擊翻閱本月《白鸛月報》'"
        @click="game.openNewspaper()"
      >
        <span aria-hidden="true">📰</span><span>月報</span>
        <b v-if="game.unreadNewspaperCount > 0" class="vtr-badge news-dot">新</b>
      </button>
      <button
        type="button"
        class="vtr-btn ai"
        :class="{ on: aiFloatOpen, active: settings.aiNarration || settings.aiJudge }"
        title="展開／收起 AI 判定與敘事懸浮開關"
        @click="aiFloatOpen = !aiFloatOpen"
      >
        <GameIcon name="sparkles" :size="14" /><span>AI</span>
        <em class="vtr-sub">{{ settings.aiNarration ? `${aiEnabledCount}/${NARRATE_KINDS.length}` : '關' }}</em>
      </button>
      <button type="button" class="vtr-btn icon-only" aria-label="脫困復位" title="脫困復位（卡住時傳回安全位置）" @click="villageStreetRef?.reset()">
        <GameIcon name="undo" :size="14" />
      </button>
    </nav>

    <!-- 主介面最右側專屬醒目大按鈕耳欄：「人際關係」＋「AI 敘事」懸浮視窗總控（其他沙盒地區維持原樣） -->
    <nav v-if="!storyHere && !dungeon3dView && !inCombat && !inWorldMapView && !villageView" class="right-edge-dock" aria-label="主介面右側快捷功能">
      <button
        type="button"
        class="edge-dock-btn rel-btn"
        title="開啟人際關係與相識錄"
        @click="emit('openRelations')"
      >
        <span class="edge-ico"><GameIcon name="heart" :size="20" /></span>
        <span class="edge-label">人際<br />關係</span>
        <b v-if="suggestionCount" class="edge-badge">{{ suggestionCount }}</b>
      </button>

      <button
        type="button"
        class="edge-dock-btn nob-btn"
        :class="{ 'can-promote': nobilityCanPromote }"
        :title="nobilityCanPromote ? '爵位條件已齊備！點擊舉行授勳典禮' : '開啟爵位與世界名聲面板'"
        @click="game.openNobilityPanel()"
      >
        <span class="edge-ico"><GameIcon name="crown" :size="20" /></span>
        <span class="edge-label">爵位<br />名聲</span>
        <b v-if="nobilityCanPromote" class="edge-badge nob-badge">升</b>
      </button>

      <button
        type="button"
        class="edge-dock-btn news-btn"
        :class="{ 'has-unread': game.unreadNewspaperCount > 0 }"
        :title="game.unreadNewspaperCount > 0 ? `有 ${game.unreadNewspaperCount} 期未讀《白鸛月報》！點擊翻閱` : '點擊翻閱本月《白鸛月報》'"
        @click="game.openNewspaper()"
      >
        <span class="edge-ico" aria-hidden="true">📰</span>
        <span class="edge-label">白鸛<br />月報</span>
        <b v-if="game.unreadNewspaperCount > 0" class="edge-badge news-badge">新</b>
      </button>

      <button
        type="button"
        class="edge-dock-btn ai-btn"
        :class="{ on: aiFloatOpen, active: settings.aiNarration || settings.aiJudge }"
        title="展開／收起主介面 AI 判定與敘事懸浮開關視窗"
        @click="aiFloatOpen = !aiFloatOpen"
      >
        <span class="edge-ico"><GameIcon name="sparkles" :size="20" /></span>
        <span class="edge-label">AI<br />敘事</span>
        <span class="edge-sub">{{ settings.aiNarration ? `${aiEnabledCount}/${NARRATE_KINDS.length}` : '已關' }}</span>
      </button>
    </nav>

    <!-- 主頁面獨立懸浮視窗：AI 判定與描述全開關（可拖曳移動、即時勾選） -->
    <TabletopAiFloatingPanel
      v-if="!storyHere && !inCombat && !inWorldMapView"
      :open="aiFloatOpen"
      @close="aiFloatOpen = false"
      @open-settings="(sec) => { aiFloatOpen = false; emit('openSettings', sec) }"
    />

    <!-- 世界地圖彈窗（寬銀幕 3D 立體輿圖＋雙大陸 2D 詳圖） -->
    <AppDialog :open="showWorldMap" title="世界輿圖" icon="map" width="1440px" @close="showWorldMap = false">
      <nav class="wm-tabs" role="tablist">
        <button role="tab" :aria-selected="mapTab === 'overview'" :class="{ on: mapTab === 'overview' }" @click="mapTab = 'overview'">3D 世界總覽</button>
        <button role="tab" :aria-selected="mapTab === 'continent'" :class="{ on: mapTab === 'continent' }" @click="mapTab = 'continent'">埃隆迪亞大陸（平面）</button>
        <button role="tab" :aria-selected="mapTab === 'east'" :class="{ on: mapTab === 'east' }" @click="mapTab = 'east'">炎華之地（平面）</button>
      </nav>
      <WorldOverviewMap v-if="mapTab === 'overview'" :here="loc.id" @close="showWorldMap = false" />
      <img v-else-if="mapTab === 'continent'" :src="mapUrl" alt="埃隆迪亞大陸地圖" class="wm-img" />
      <img v-else :src="eastMapUrl" alt="炎華之地（東大陸）地圖" class="wm-img" />
      <p class="small muted">目前位置：{{ loc.name }}（{{ regionName }}）</p>
    </AppDialog>

    <!-- 進階休整與戰外施法彈窗（由頂部桌屏右卡「施法/更多」或右側日誌入口打開） -->
    <AppDialog :open="showRestDialog" title="休整與戰外施法" icon="bed" width="620px" @close="showRestDialog = false">
      <RestPanel />
    </AppDialog>

    <!-- 長休記事本預覽彈窗 -->
    <AppDialog :open="showCampNotebook" title="長休記事本・待演夜話佇列" icon="book" width="560px" @close="showCampNotebook = false">
      <div class="camp-notebook-body">
        <p class="small muted">冒險期間發生的好感轉折（雇傭 40 轉正夥伴／80 好感表白）、首領慶功、瀕死救命與故鄉見聞都會記在這裡；按下正中大圓「長休」按鈕時，將依優先級串聯成專屬夜話劇本。</p>
        <ul v-if="campLogList.length" class="camp-note-list">
          <li v-for="(item, idx) in campLogList" :key="item.id" class="camp-note-item" :class="{ lead: idx === 0 }">
            <div class="note-head">
              <span class="note-kind">{{ CAMP_EVENT_LABEL[item.kind] }}</span>
              <strong>{{ item.title }}</strong>
              <span v-if="idx === 0" class="note-next">下次長休主戲</span>
            </div>
            <p class="note-desc">{{ item.summary }}</p>
          </li>
        </ul>
        <p v-else class="small muted">目前記事本尚無待演大事，下次長休將呈現一段溫馨平靜的營地夜話。</p>
      </div>
    </AppDialog>

    <!-- 長休營地非阻塞背景 AI 徽章、就緒提醒與營地整備活動面板 -->
    <CampActivityOverlay
      :dock-target="campDockReady ? '#camp-board-dock' : null"
      :sandbox-mode="villageView"
      @open-party="emit('openParty')"
      @open-bag="emit('openInventory')"
    />

    <!-- 8 人營地編隊與後勤整備彈窗 -->
    <CampRosterDialog v-if="game.campRosterDialogOpen" />

    <!-- 長休準備轉圈＋Galgame 雙框夜話＋入睡漸變過場 -->
    <CampRestTheatre />

    <!-- 2.5D 就地實景舌戰 HUD 與話術典籍彈窗 -->
    <DebateStageOverlay />
    <DebateDeckDialog />

    <!-- 全螢幕 3D 物理木製冒險者公會委託公告欄 -->
    <GuildQuestBoard3D />
  </div>
</template>

<style scoped>
.camp-orb-btn.tutorial-rest { outline: 3px solid #f4c65e; outline-offset: 4px; box-shadow: 0 0 18px #e6aa4bbb; }
.camp-orb-btn.tutorial-rest .orb-label { color: #f4c65e; font-weight: 800; }
.tabletop-root {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #050814;
  z-index: 10;
}
.village-street-wrap {
  position: absolute;
  inset: 0;
  z-index: 5;
  overflow: hidden;
}
.village-street-wrap.flight-passive {
  pointer-events: none;
  will-change: opacity, transform;
}

.combat-orbit-controls {
  position: absolute;
  z-index: 18;
  top: 180px;
  left: calc((100% - 340px) / 2);
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border: 1px solid #bc975c88;
  border-radius: 8px;
  background: rgba(18, 15, 13, .9);
  box-shadow: 0 4px 16px #0008, inset 0 1px 0 #ffefcd18;
  color: #ead7b5;
  pointer-events: auto;
}
.combat-orbit-controls .orbit-hint {
  padding: 0 7px 0 3px;
  color: #c6b18c;
  font-size: 11px;
  white-space: nowrap;
}
.combat-orbit-controls button {
  min-width: 30px;
  height: 28px;
  border: 1px solid #a47d45;
  border-radius: 5px;
  background: linear-gradient(#463624, #211a14);
  color: #f1d18a;
  font-size: 15px;
  cursor: pointer;
}
.combat-orbit-controls button:hover { background: #70552f; }
.combat-orbit-controls .orbit-reset { padding: 0 8px; font-size: 11px; }

/* 左上角 & 左下角懸浮 HUD（視窗化時依 --hud-scale 等比例縮小，永不互相碰頭或遮擋地圖） */
.float-tl {
  position: absolute;
  top: calc(16px * var(--hud-scale, 1));
  left: calc(18px * var(--hud-scale, 1));
  z-index: 21;
  pointer-events: none;
  transform-origin: top left;
}
.tabletop-root.hud-scaled .float-tl {
  transform: scale(var(--hud-scale, 1));
}
.float-bl {
  position: absolute;
  left: calc(18px * var(--hud-scale, 1));
  bottom: calc(16px * var(--hud-scale, 1));
  z-index: 15;
  pointer-events: none;
  transform-origin: bottom left;
}
.tabletop-root.hud-scaled .float-bl {
  transform: scale(var(--hud-scale, 1));
}

/* 右側懸浮羊皮紙古籍窗口（緊鄰最右側「人際關係／AI 敘事」專屬耳欄，絕不重疊） */
.tabletop-root {
  --journal-width: clamp(544px, calc(100vw / var(--hud-scale, 1) - 1052px), 640px);
}
.floating-tome {
  position: absolute;
  top: calc(20px * var(--hud-scale, 1));
  right: calc(82px * var(--hud-scale, 1));
  height: calc((100% - 40px * var(--hud-scale, 1)) / var(--hud-scale, 1));
  width: var(--journal-width);
  z-index: 22;
  display: flex;
  pointer-events: auto;
  transform-origin: top right;
}
.tabletop-root.hud-scaled .floating-tome {
  transform: scale(var(--hud-scale, 1));
}
/* 僅新手村 3D 街道模式：日誌窗縮為右下角半透明可拖曳縮放小窗，讓出中上方大片 3D 村景視野 */
.floating-tome.village-compact {
  top: auto;
  bottom: calc(16px * var(--hud-scale, 1));
  right: calc(16px * var(--hud-scale, 1));
  transform-origin: bottom right;
}
.floating-tome.village-compact.resizing {
  user-select: none;
}
.floating-tome.village-compact.resizing :deep(.log-tome.compact) {
  border-color: rgba(246, 206, 122, 0.88);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.58), 0 0 18px rgba(235, 188, 92, 0.25);
}
.tome-resize-left {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: -7px;
  width: 9px;
  cursor: ew-resize;
  z-index: 12;
}
.tome-resize-top {
  position: absolute;
  top: -7px;
  left: 12px;
  right: 12px;
  height: 9px;
  cursor: ns-resize;
  z-index: 12;
}
.tome-resize-corner {
  position: absolute;
  top: -6px;
  left: -6px;
  width: 15px;
  height: 15px;
  cursor: nwse-resize;
  z-index: 14;
  display: flex;
  align-items: flex-start;
  justify-content: flex-start;
  padding: 3px;
}
.tome-resize-corner .corner-grip {
  width: 9px;
  height: 9px;
  border-top: 2px solid rgba(234, 194, 114, 0.62);
  border-left: 2px solid rgba(234, 194, 114, 0.62);
  border-top-left-radius: 3px;
  transition: border-color 0.14s, transform 0.14s;
}
.tome-resize-corner:hover .corner-grip,
.floating-tome.resizing .corner-grip {
  border-color: #ffe294;
  transform: scale(1.12);
}

.tome-restore-tab {
  position: absolute;
  top: calc(18px * var(--hud-scale, 1));
  right: calc(82px * var(--hud-scale, 1));
  z-index: 23;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 999px;
  background: linear-gradient(180deg, #f3e4c2, #dcc28c);
  border: 1.5px solid #966e32;
  color: #2d1b0c;
  font-size: 0.84rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.7);
  transform-origin: top right;
}
.tome-restore-tab.village-compact {
  top: auto;
  bottom: calc(16px * var(--hud-scale, 1));
  right: calc(16px * var(--hud-scale, 1));
  transform-origin: bottom right;
  background: rgba(20, 14, 10, 0.9);
  border: 1.5px solid rgba(214, 174, 102, 0.56);
  color: #f6e4bc;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.52);
}

/* 僅新手村 3D 街道模式：右上角極簡暗金膠囊快捷列（與左上角時間卡對稱齊平） */
.village-top-right-bar {
  position: absolute;
  top: calc(16px * var(--hud-scale, 1));
  right: calc(16px * var(--hud-scale, 1));
  z-index: 18;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 999px;
  background: rgba(20, 14, 10, 0.88);
  border: 1.5px solid rgba(210, 170, 98, 0.45);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 232, 176, 0.14);
  pointer-events: auto;
  transform-origin: top right;
  white-space: nowrap;
}
.tabletop-root.hud-scaled .village-top-right-bar {
  transform: scale(var(--hud-scale, 1));
}
.vtr-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  min-height: 0;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: #efe1c0;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, border-color 0.14s;
}
.vtr-btn:hover {
  background: rgba(214, 174, 102, 0.2);
  border-color: rgba(226, 188, 112, 0.42);
  color: #fff3d2;
}
.vtr-btn.icon-only {
  width: 28px;
  padding: 0;
  justify-content: center;
  color: #d6c198;
}
.vtr-btn.ai.active {
  background: rgba(54, 92, 72, 0.48);
  border-color: rgba(218, 178, 96, 0.56);
  color: #ffe9aa;
}
.vtr-btn.ai.on {
  border-color: #ffe08a;
  box-shadow: 0 0 10px rgba(240, 196, 92, 0.35);
}
.vtr-sub {
  font-style: normal;
  font-size: 0.68rem;
  font-variant-numeric: tabular-nums;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(12, 9, 7, 0.46);
  color: #f2d58b;
}
.vtr-badge {
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  background: #d13f2e;
  color: #fff;
  font: 800 10px/15px system-ui, sans-serif;
  text-align: center;
}
.vtr-sep {
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: rgba(214, 174, 102, 0.28);
}
.tabletop-root.hud-scaled .tome-restore-tab {
  transform: scale(var(--hud-scale, 1));
}
.tome-restore-tab:hover { filter: brightness(1.06); }

/* 主介面最右側專屬大號耳欄：「人際關係」＋「AI 敘事」懸浮視窗按鈕 */
.right-edge-dock {
  position: absolute;
  top: calc(24px * var(--hud-scale, 1));
  right: calc(12px * var(--hud-scale, 1));
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 12px;
  pointer-events: auto;
  transform-origin: top right;
}
.tabletop-root.hud-scaled .right-edge-dock {
  transform: scale(var(--hud-scale, 1));
}
.edge-dock-btn {
  position: relative;
  width: 60px;
  padding: 12px 6px 10px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 10px;
  border: 2px solid #c99a45;
  background:
    repeating-linear-gradient(45deg, rgba(255, 206, 118, 0.04) 0 4px, transparent 4px 10px),
    linear-gradient(180deg, #5a1f18 0%, #3a120d 65%, #240a07 100%);
  color: #ffe6a8;
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.72),
    inset 0 0 0 1px rgba(255, 224, 152, 0.35);
  cursor: pointer;
  transition: transform 0.14s, border-color 0.14s, filter 0.14s, box-shadow 0.14s;
}
.edge-dock-btn:hover {
  transform: translateX(-2px) scale(1.03);
  border-color: #ffe08a;
  filter: brightness(1.12);
  box-shadow:
    0 12px 30px rgba(0, 0, 0, 0.8),
    0 0 16px rgba(240, 192, 88, 0.42);
}
.edge-dock-btn.ai-btn {
  border-color: #d8a94e;
  background: linear-gradient(180deg, #273e34 0%, #172822 65%, #0e1a16 100%);
}
.edge-dock-btn.ai-btn.active {
  border-color: #ffd866;
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.72),
    0 0 14px rgba(255, 212, 92, 0.36),
    inset 0 0 0 1px rgba(255, 232, 160, 0.38);
}
.edge-dock-btn.ai-btn.on {
  border-color: #fff0a8;
  background: linear-gradient(180deg, #355e4c 0%, #1e3d30 100%);
  box-shadow: 0 0 20px rgba(255, 222, 108, 0.65);
}
.edge-ico {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 35% 30%, #f3cf7c, #99661a);
  border: 1.5px solid #fff2c2;
  color: #2b1406;
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.45);
}
.edge-dock-btn.rel-btn .edge-ico {
  background: radial-gradient(circle at 35% 30%, #ff9ea6, #b83344);
  border-color: #ffd8dc;
  color: #fff5f6;
}
.edge-dock-btn.nob-btn {
  border-color: #d9a742;
  background:
    repeating-linear-gradient(45deg, rgba(255, 224, 130, 0.05) 0 4px, transparent 4px 10px),
    linear-gradient(180deg, #4b3112 0%, #2f1d09 65%, #1d1105 100%);
}
.edge-dock-btn.nob-btn.can-promote {
  border-color: #ffe27a;
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.72),
    0 0 18px rgba(255, 214, 92, 0.56),
    inset 0 0 0 1px rgba(255, 240, 180, 0.5);
}
.edge-dock-btn.nob-btn .edge-ico {
  background: radial-gradient(circle at 35% 30%, #ffe699, #b57c16);
  border-color: #fff6d2;
  color: #2b1604;
}
.vtr-btn.nob.can-promote {
  border-color: rgba(255, 216, 102, 0.85);
  color: #ffe69a;
  box-shadow: 0 0 12px rgba(245, 198, 86, 0.4);
}
.vtr-badge.nob-dot,
.edge-badge.nob-badge {
  background: linear-gradient(180deg, #ffd866, #d99116);
  color: #261404;
}
.vtr-btn.news.has-unread {
  border-color: rgba(236, 112, 88, 0.8);
  color: #ffe8d6;
  box-shadow: 0 0 10px rgba(208, 66, 48, 0.36);
}
.vtr-badge.news-dot,
.edge-badge.news-badge {
  background: linear-gradient(180deg, #e04a38, #9c1f16);
  color: #fff6ee;
  box-shadow: 0 0 8px rgba(224, 74, 56, 0.55);
}
.edge-dock-btn.news-btn {
  border-color: #c88d52;
  background:
    repeating-linear-gradient(45deg, rgba(255, 224, 178, 0.05) 0 4px, transparent 4px 10px),
    linear-gradient(180deg, #4b241c 0%, #30140f 65%, #1d0b08 100%);
}
.edge-dock-btn.news-btn.has-unread {
  border-color: #f08a6a;
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.72),
    0 0 16px rgba(214, 72, 50, 0.48),
    inset 0 0 0 1px rgba(255, 214, 186, 0.45);
}
.edge-dock-btn.news-btn .edge-ico {
  background: radial-gradient(circle at 35% 30%, #f8e5c4, #b87e42);
  border-color: #fff2d8;
  font-size: 1.05rem;
}
.edge-label {
  font-size: 0.88rem;
  font-weight: 800;
  line-height: 1.18;
  letter-spacing: 0.08em;
  text-align: center;
  text-shadow: 0 1px 3px #000;
}
.edge-sub {
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(255, 224, 138, 0.48);
  color: #ffe99e;
  font-size: 0.7rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.edge-badge {
  position: absolute;
  top: -6px;
  left: -6px;
  min-width: 22px;
  height: 22px;
  padding: 0 5px;
  border-radius: 999px;
  background: linear-gradient(180deg, #ff5b4a, #b81f16);
  border: 2px solid #fff2cc;
  color: #fff;
  font: 900 11px/18px system-ui, sans-serif;
  text-align: center;
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.65);
}

/* 中央桌面焦點區：右側日誌書本收起（含長休營地）時左右嚴格對稱，確保 DM 桌屏、羊皮紙板與底欄精準居中不向右歪斜；打開右側日誌本時再依左右安全邊距居中 */
.table-center {
  position: absolute;
  inset: 0;
  z-index: 8;
  padding:
    calc(16px * var(--hud-scale, 1))
    calc(86px * var(--hud-scale, 1))
    calc(76px * var(--hud-scale, 1))
    calc(86px * var(--hud-scale, 1));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: calc(6px * var(--hud-scale, 1));
  box-sizing: border-box;
  overflow: hidden;
  pointer-events: none;
}
.table-center.tome-open {
  padding-left: calc(324px * var(--hud-scale, 1));
  padding-right: calc((var(--journal-width) + 100px) * var(--hud-scale, 1));
}
/* 3D 街道模式：中央安全區左右完全對稱，頂部預留給右上角功能膠囊列，確保 DM 欄與對話框永不與其碰撞或擋住關閉鈕 */
.table-center.village-centered,
.table-center.tome-open.village-centered {
  padding-top: calc(62px * var(--hud-scale, 1));
  padding-left: calc(86px * var(--hud-scale, 1));
  padding-right: calc(86px * var(--hud-scale, 1));
}
.table-center.has-dialogue {
  z-index: 20;
}
/* 長休營地開啟 NPC 對話時讓出頂部營地操作列（top: 46px），確保對話面板與長休 HUD 絕不重疊 */
.table-center.camp-centered.has-dialogue,
.table-center.tome-open.camp-centered.has-dialogue {
  padding-top: calc(96px * var(--hud-scale, 1));
}

.table-center.board-closed {
  justify-content: flex-start;
}

/* ===== 《魔獸爭霸 3》風格重鍛鐵鏈吊裝總成（頂部三欄 DM 屏風＋長方形沙盒地圖純垂直對稱升降） ===== */
.wc3-hoist-rig {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 100%;
  max-height: 100%;
  min-height: 0;
  justify-content: flex-start;
  transform: translate3d(0, 0, 0);
  will-change: transform;
  pointer-events: none;
}
.wc3-hoist-rig.streets {margin:0 auto auto}.wc3-hoist-rig.streets .wc3-chain{display:none}
.wc3-hoist-rig.hoisted {
  transform: translate3d(0, calc(-100vh - 220px), 0);
  pointer-events: none;
}
.wc3-hoist-rig.has-toggled.hoisted {
  animation: wc3-hoist-up 0.58s cubic-bezier(0.58, 0.04, 0.8, 0.24) forwards;
}
.wc3-hoist-rig.has-toggled:not(.hoisted) {
  animation: wc3-hoist-down 0.78s cubic-bezier(0.2, 0.86, 0.34, 1) forwards;
}

@keyframes wc3-hoist-up {
  0% {
    transform: translate3d(0, 0, 0);
  }
  12% {
    transform: translate3d(0, 8px, 0);
  }
  100% {
    transform: translate3d(0, calc(-100vh - 220px), 0);
  }
}

@keyframes wc3-hoist-down {
  0% {
    transform: translate3d(0, calc(-100vh - 220px), 0);
  }
  68% {
    transform: translate3d(0, 15px, 0);
  }
  82% {
    transform: translate3d(0, -6px, 0);
  }
  92% {
    transform: translate3d(0, 2px, 0);
  }
  100% {
    transform: translate3d(0, 0, 0);
  }
}

/* 自畫面頂部垂下勾住頂欄兩側的中世紀重鍛鐵鏈（左右嚴格鏡像對稱 ±176px） */
.wc3-chain {
  position: absolute;
  bottom: calc(100% - 14px);
  width: 24px;
  height: 120vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  pointer-events: none;
  z-index: 3;
  transform: translateX(-50%);
  filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.85));
}
.wc3-chain.left {
  left: calc(50% - 176px);
}
.wc3-chain.right {
  left: calc(50% + 176px);
}
.chain-links {
  width: 22px;
  flex: 1 1 auto;
  background-repeat: repeat-y;
  background-position: center bottom;
  background-size: 22px 34px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='34' viewBox='0 0 22 34'%3E%3Cdefs%3E%3ClinearGradient id='g1' x1='0' y1='0' x2='1' y2='0'%3E%3Cstop offset='0' stop-color='%23231f1d'/%3E%3Cstop offset='0.35' stop-color='%236c665f'/%3E%3Cstop offset='0.65' stop-color='%233d3834'/%3E%3Cstop offset='1' stop-color='%23181412'/%3E%3C/linearGradient%3E%3ClinearGradient id='g2' x1='0' y1='0' x2='1' y2='0'%3E%3Cstop offset='0' stop-color='%231c1816'/%3E%3Cstop offset='0.5' stop-color='%237b7369'/%3E%3Cstop offset='1' stop-color='%23161311'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='3.5' y='1.5' width='15' height='21' rx='7.5' fill='none' stroke='url(%23g1)' stroke-width='4.2'/%3E%3Crect x='3.5' y='1.5' width='15' height='21' rx='7.5' fill='none' stroke='%230d0b0a' stroke-width='0.9'/%3E%3Crect x='8.5' y='15' width='5' height='18' rx='2.5' fill='url(%23g2)' stroke='%23120f0d' stroke-width='1.1'/%3E%3C/svg%3E");
}
.chain-shackle {
  width: 22px;
  height: 18px;
  margin-top: -5px;
  border-radius: 9px 9px 5px 5px;
  background: radial-gradient(circle at 38% 32%, #8a7f70, #3a332d 58%, #1a1512 100%);
  border: 2px solid #16110e;
  box-shadow:
    inset 0 1px 2px rgba(255, 232, 185, 0.35),
    0 2px 5px rgba(0, 0, 0, 0.85);
}
.chain-shackle::after {
  content: '';
  display: block;
  width: 8px;
  height: 8px;
  margin: 3px auto 0;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #e4be73, #6d4d1d 70%, #2d1e09);
  border: 1px solid #1b1207;
}

/* 銜接頂部三欄與下方沙盒地圖板的短鐵鏈吊環（與上方主鏈嚴格對齊 ±176px） */
.wc3-bridge-chains {
  position: relative;
  width: 352px;
  max-width: 90%;
  height: 10px;
  margin: -10px 0 -8px;
  pointer-events: none;
  z-index: 3;
}
.bridge-chain {
  position: absolute;
  top: -6px;
  width: 16px;
  height: 24px;
  background-repeat: repeat-y;
  background-position: center;
  background-size: 16px 24px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='24' viewBox='0 0 16 24'%3E%3Crect x='3' y='1.5' width='10' height='14' rx='5' fill='none' stroke='%2359524a' stroke-width='3.2'/%3E%3Crect x='3' y='1.5' width='10' height='14' rx='5' fill='none' stroke='%23120f0d' stroke-width='0.8'/%3E%3Crect x='6.2' y='10' width='3.6' height='13' rx='1.8' fill='%236d655b' stroke='%23120f0d' stroke-width='0.9'/%3E%3C/svg%3E");
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.8));
}
.bridge-chain.left { left: 0; transform: translateX(-50%); }
.bridge-chain.right { right: 0; transform: translateX(50%); }

@media (prefers-reduced-motion: reduce) {
  .wc3-hoist-rig.has-toggled.hoisted,
  .wc3-hoist-rig.has-toggled:not(.hoisted) {
    animation: none;
    transition: transform 0.2s ease;
  }
}

.dm-top-slot {
  position: relative;
  flex: 0 0 auto;
  width: 100%;
  display: flex;
  justify-content: center;
  /* 不要把被测元素拉伸到缩放后的插槽高度，否则 ResizeObserver 会反复缩小测量值。 */
  align-items: flex-start;
  z-index: 12;
}
.tabletop-root.hud-scaled .dm-top-slot {
  height: calc(var(--dm-raw-h, 182px) * var(--hud-scale, 1));
  overflow: visible;
}
.dm-top-inner {
  position: relative;
  flex-shrink: 0;
  display: flex;
  justify-content: center;
  transform-origin: top center;
}
.tabletop-root.hud-scaled .dm-top-inner {
  transform: scale(var(--hud-scale, 1));
}
.road-float {
  flex: 0 1 auto;
  width: min(740px, 100%);
  max-height: 22vh;
  overflow-y: auto;
  z-index: 6;
  pointer-events: auto;
}
.road-float :deep(.panel) {
  margin-bottom: 0;
  padding: 6px 10px;
}

/* 鋪在 3D 桌上的寬敞長方形立體羊皮紙地圖板（11×7 寬闊視口；視窗化與切換介面時嚴格受限於剩餘高度，絕不將頂部三卡頂出視窗，亦絕不被上方旅途條擠扁成細縫） */
.board-perspective {
  position: relative;
  flex: 0 1 auto;
  min-height: 0;
  max-height: calc(100% - var(--dm-raw-h, 182px) * var(--hud-scale, 1) - 10px);
  width: min(calc(740px * var(--hud-scale, 1)), calc((100vh - (var(--dm-raw-h, 182px) + 264px) * var(--hud-scale, 1)) * 1.52), 100%);
  min-width: min(260px, 100%);
  perspective: 1200px;
  display: flex;
  justify-content: center;
  pointer-events: auto;
}
.table-center.camp-centered .board-perspective {
  width: min(calc(740px * var(--hud-scale, 1)), calc((100vh - (var(--dm-raw-h, 182px) + 312px) * var(--hud-scale, 1)) * 1.52), 100%);
}
.parchment-board {
  position: relative;
  width: 100%;
  max-height: 100%;
  display: flex;
  flex-direction: column;
  padding: calc(10px * var(--hud-scale, 1)) calc(14px * var(--hud-scale, 1)) calc(10px * var(--hud-scale, 1));
  box-sizing: border-box;
  border-radius: 5px;
  background:
    var(--paper-noise),
    radial-gradient(circle at 25% 15%, rgba(255, 250, 234, 0.65), transparent 60%),
    linear-gradient(172deg, #f3e6c8 0%, #e4cfa0 62%, #d4b982 100%);
  border: 2px solid #96723c;
  box-shadow:
    0 5px 0 #7b5a2c,
    0 7px 0 #463116,
    0 24px 44px rgba(0, 0, 0, 0.8),
    inset 0 0 0 2px rgba(255, 246, 224, 0.55);
  color: #312114;
  transition: transform 0.28s ease, box-shadow 0.28s ease;
}
.board-perspective.tilted .parchment-board {
  transform: rotateX(11deg);
  transform-origin: 50% 62%;
  box-shadow:
    0 8px 0 #7b5a2c,
    0 11px 0 #3f2b12,
    0 32px 54px rgba(0, 0, 0, 0.86),
    inset 0 0 0 2px rgba(255, 246, 224, 0.55);
}

.board-pins .pin {
  position: absolute;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #f5d892, #825b22);
  border: 1px solid #4a3210;
  pointer-events: none;
}
.pin.tl { top: 5px; left: 5px; }
.pin.tr { top: 5px; right: 5px; }
.pin.bl { bottom: 5px; left: 5px; }
.pin.br { bottom: 5px; right: 5px; }

.board-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.board-head > :first-child {
  min-width: 0;
  flex: 1 1 auto;
}
.board-head :deep(.exp) {
  margin-top: 0;
  gap: 2px;
  font-size: 0.76rem;
  line-height: 1.25;
}
.board-head :deep(.exp .row) {
  gap: 4px 8px;
  flex-wrap: wrap;
}
.board-head :deep(.exp button.small) {
  padding: 2px 7px;
  min-height: 22px;
  font-size: 0.74rem;
}
.board-head-acts {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  flex: none;
  flex-shrink: 0;
}
.tilt-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 11px;
  min-height: 28px;
  border-radius: 999px;
  border: 1.5px solid #9e773c;
  background: rgba(255, 249, 232, 0.9);
  color: #4f3112;
  font-size: 0.8rem;
  font-weight: 800;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: transform 0.12s, border-color 0.14s, background 0.14s, color 0.14s, box-shadow 0.14s;
}
.tilt-toggle:hover {
  border-color: #7c2d16;
  color: #7c2d16;
  transform: translateY(-1px);
}
.tilt-toggle.bag-board-btn {
  padding: 5px 15px;
  min-height: 31px;
  border: 2px solid #c9922c;
  background: linear-gradient(180deg, #622819 0%, #3d160d 100%);
  color: #ffe8a6;
  font-size: 0.88rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  box-shadow:
    0 3px 10px rgba(48, 22, 6, 0.45),
    inset 0 1px 0 rgba(255, 232, 168, 0.35);
}
.tilt-toggle.bag-board-btn:hover {
  border-color: #ffe182;
  background: linear-gradient(180deg, #7a3320 0%, #4e1c11 100%);
  color: #fff6d0;
  box-shadow: 0 5px 14px rgba(138, 86, 14, 0.52);
}
.tilt-toggle.close-board {
  background: rgba(154, 44, 28, 0.14);
  border-color: #9e4832;
  color: #7c2514;
}
.tilt-toggle.close-board:hover {
  background: #8e2718;
  color: #fff2d6;
}

.board-map-shell {
  flex: 1 1 auto;
  min-height: min(190px, 34vh);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.camp-board-dock {
  flex: none;
  margin-top: 6px;
  display: flex;
  justify-content: center;
}
.camp-board-dock:empty {
  display: none;
  margin-top: 0;
}
.board-map-shell :deep(.map-wrap) { margin-top: 0; gap: 4px; max-height: 100%; }
.board-map-shell :deep(.cam-bar) { background: rgba(54, 36, 18, 0.85); border-color: #8c6632; color: #f3e4c4; }
.board-map-shell :deep(.legend) { margin-top: 2px; color: #5b4024; }
.board-map-shell :deep(.legend summary) { color: #6b4c2a; }

/* 移至羊皮紙地圖板底部的墨綠黑板場景＋檢定速覽卡（含復古紅火漆印章） */
.board-slate-card {
  position: relative;
  flex: none;
  margin-top: 8px;
  border-radius: 6px;
  background:
    radial-gradient(circle at 20% 20%, rgba(56, 98, 76, 0.35), transparent 65%),
    linear-gradient(180deg, #16332a 0%, #10261f 100%);
  border: 2px solid #8c6a34;
  box-shadow: 0 4px 12px rgba(45, 30, 12, 0.35), inset 0 0 0 1px rgba(242, 208, 132, 0.24);
  color: #e6ead8;
}
.board-slate-card .slate-banner {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 5px 12px;
  background: linear-gradient(180deg, #dcbf82, #b59252);
  color: #2b1a0a;
  border-bottom: 1px solid #6c4c1e;
  border-radius: 4px 4px 0 0;
}
.board-slate-card .banner-loc {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.board-slate-card .banner-loc b {
  font-size: 0.96rem;
  font-weight: 800;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-slate-card .banner-loc small {
  font-size: 0.76rem;
  color: #54391a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-slate-card .banner-right {
  display: inline-flex;
  align-items: baseline;
  gap: 10px;
  flex: none;
}
.board-slate-card .banner-time {
  font-size: 0.78rem;
  font-weight: 800;
  color: #462d10;
  white-space: nowrap;
}
.board-slate-card .banner-compass {
  font-size: 0.72rem;
  font-weight: 800;
  color: #5a3c1a;
  white-space: nowrap;
}
.board-slate-card .slate-body {
  padding: 7px 14px;
}
.board-slate-card .check-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  padding-right: 48px;
}
.board-slate-card .chk-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.board-slate-card .chk-row span {
  font-size: 0.72rem;
  color: #9ec0ae;
}
.board-slate-card .chk-row b {
  font-size: 1.02rem;
  color: #f6ead0;
  font-variant-numeric: tabular-nums;
}
.board-slate-card .chk-row.total b {
  color: #ffdc7e;
  font-size: 1.12rem;
}
.board-slate-card .slate-quick {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-right: 46px;
}
.board-slate-card .quick-spot {
  min-width: 0;
}
.board-slate-card .quick-spot small {
  display: block;
  font-size: 0.7rem;
  color: #92b6a4;
}
.board-slate-card .quick-spot b {
  display: block;
  font-size: 0.94rem;
  color: #f5ebd2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-slate-card .quick-btns {
  display: flex;
  gap: 8px;
  flex: none;
}
.board-slate-card .slate-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  min-height: 0;
  border-radius: 5px;
  border: 1.5px solid #a88648;
  background: rgba(240, 212, 146, 0.14);
  color: #f6e1a8;
  font-size: 0.8rem;
  font-weight: 800;
  cursor: pointer;
}
.board-slate-card .slate-btn:hover {
  background: rgba(240, 212, 146, 0.28);
  border-color: #f3d485;
}
.board-slate-card .wax-stamp {
  position: absolute;
  right: 10px;
  bottom: -12px;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 32% 28%, #d64632, #8e1e13 65%, #5c1009 100%);
  border: 2px solid #b83424;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5), inset 0 0 0 2px rgba(255, 198, 170, 0.35);
  color: #fae3c2;
  font-weight: 800;
  font-size: 0.92rem;
  transform: rotate(-10deg);
  pointer-events: none;
  z-index: 4;
}
.board-slate-card .wax-stamp.bad {
  background: radial-gradient(circle at 32% 28%, #6d4848, #3d2124 65%, #231114 100%);
  border-color: #825656;
}
.compass-n { font-weight: 800; letter-spacing: 0.08em; }
.scale-bar { display: inline-flex; justify-content: space-between; width: 68px; border-top: 2px solid #5b3e1f; padding-top: 1px; }
.scale-bar i { font-style: normal; }

.alea-card {
  position: absolute;
  right: -108px;
  bottom: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  background: linear-gradient(180deg, #f6e8c8, #dfc693);
  border: 1.5px solid #966e32;
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.65);
  color: #362210;
  pointer-events: auto;
  z-index: 8;
}
@media (max-width: 1700px) {
  .alea-card { display: none; }
}
.alea-dice {
  width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
  background: #2b1d12; color: #f3ce7c; border: 1px solid #c99b46;
}
.alea-text { display: flex; flex-direction: column; line-height: 1.1; }
.alea-text small { font-size: 0.6rem; color: #77562e; letter-spacing: 0.06em; }
.alea-text b { font-size: 0.78rem; font-variant-numeric: tabular-nums; }

/* 桌面底部情境快捷動作條（左右嚴格 3-1-3 對稱鎏金托盤，正中圓球不溢出底邊、與上方操作提示拉開留白） */
.dock-bar {
  position: absolute;
  bottom: calc(16px * var(--hud-scale, 1));
  left: 50%;
  transform: translateX(-50%);
  transform-origin: bottom center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: nowrap;
  white-space: nowrap;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(28, 20, 14, 0.93), rgba(16, 11, 8, 0.96));
  border: 1px solid rgba(196, 152, 76, 0.45);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 232, 174, 0.16);
  z-index: 9;
  pointer-events: auto;
}
.dock-wing {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.table-center.tome-open .dock-bar {
  left: calc(50% - (var(--journal-width) - 224px) * .5 * var(--hud-scale, 1));
}
.table-center.village-centered .dock-bar {
  left: 50%;
}
.table-center.tome-open.village-centered .dock-bar {
  left: calc(50% - (var(--village-tome-w, 446px) - 288px) * 0.5 * var(--hud-scale, 1));
}
.tabletop-root.hud-scaled .dock-bar {
  transform: translateX(-50%) scale(var(--hud-scale, 1));
}
.dock-btn > span {
  max-width: 152px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dock-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  min-height: 32px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(44, 32, 22, 0.94), rgba(24, 17, 12, 0.96));
  border: 1px solid rgba(166, 126, 62, 0.72);
  color: #eedcb8;
  font-size: 0.79rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
  transition: transform 0.14s, border-color 0.14s, box-shadow 0.14s, background 0.14s;
}
.dock-btn:hover, .dock-btn.on {
  border-color: #f3d284;
  color: #fff5d8;
  background: linear-gradient(180deg, rgba(64, 46, 30, 0.96), rgba(34, 24, 16, 0.98));
  transform: translateY(-1px);
}
.dock-btn.hot {
  background: linear-gradient(180deg, #b83d29, #7d2215);
  border-color: #f0c272;
  color: #fff2d4;
  box-shadow: 0 0 16px rgba(214, 78, 48, 0.45), 0 4px 12px rgba(0, 0, 0, 0.55);
}
.dock-num {
  padding: 0 6px;
  border-radius: 999px;
  background: #d9a54a;
  color: #211408;
  font-size: 0.68rem;
  font-weight: 800;
}

/* 底部正中醒目大圓形「長休／入睡」鎏金按鈕（上浮微凸、底緣嚴絲合縫不裁切） */
.camp-orb-btn {
  position: relative;
  width: 60px;
  height: 60px;
  margin: -16px 4px 0;
  padding: 0;
  border-radius: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  border: 2px solid #f4cd72;
  background:
    radial-gradient(circle at 32% 28%, #5e3f24 0%, #2d1c13 58%, #160e0a 100%);
  color: #ffe8a8;
  cursor: pointer;
  box-shadow:
    0 0 0 3px rgba(24, 15, 10, 0.9),
    0 8px 22px rgba(0, 0, 0, 0.72),
    0 0 18px rgba(240, 190, 82, 0.34),
    inset 0 2px 6px rgba(255, 240, 194, 0.35);
  transition: transform 0.18s cubic-bezier(0.2, 1.4, 0.4, 1), box-shadow 0.18s ease, border-color 0.18s ease;
}
.camp-orb-btn:hover {
  transform: translateY(-3px) scale(1.06);
  border-color: #fff0b8;
  box-shadow:
    0 0 0 3px rgba(24, 15, 10, 0.92),
    0 12px 26px rgba(0, 0, 0, 0.8),
    0 0 24px rgba(255, 210, 96, 0.58),
    inset 0 2px 8px rgba(255, 245, 208, 0.5);
}
.camp-orb-btn.sleeping {
  background:
    radial-gradient(circle at 32% 28%, #7a3e28 0%, #421c18 62%, #1d0c0b 100%);
  border-color: #ffd982;
}
.camp-orb-btn.disabled {
  opacity: 0.62;
  filter: saturate(0.5);
}
.camp-orb-btn.pulsing .orb-ring {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 1.5px solid rgba(248, 208, 114, 0.52);
  animation: orb-pulse 2.2s ease-out infinite;
  pointer-events: none;
}
@keyframes orb-pulse {
  0% { transform: scale(0.98); opacity: 0.72; }
  100% { transform: scale(1.16); opacity: 0; }
}
.orb-label {
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  line-height: 1;
  text-shadow: 0 1px 3px #000;
}
.orb-badge {
  position: absolute;
  top: -3px;
  right: -3px;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: linear-gradient(180deg, #e5513c, #a42318);
  border: 1.5px solid #ffe49c;
  color: #fff6e0;
  font-size: 0.68rem;
  font-weight: 800;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.65);
}

.camp-notebook-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 520px;
}
.camp-note-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.camp-note-item {
  padding: 9px 12px;
  border-radius: 8px;
  background: rgba(24, 18, 13, 0.65);
  border: 1px solid rgba(196, 156, 86, 0.35);
}
.camp-note-item.lead {
  border-color: rgba(244, 198, 96, 0.75);
  background: rgba(54, 34, 18, 0.62);
}
.note-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.note-kind {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(226, 178, 86, 0.2);
  border: 1px solid rgba(226, 178, 86, 0.45);
  color: #f6d78e;
}
.note-next {
  margin-left: auto;
  font-size: 0.68rem;
  font-weight: 800;
  color: #ffcf72;
}
.note-desc {
  margin: 5px 0 0;
  font-size: 0.8rem;
  line-height: 1.5;
  color: #d7c7aa;
}

/* 第一人稱 3D 賞桌模式底部控制條 */
.free-table-bar {
  position: absolute;
  bottom: 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(22, 17, 14, 0.86), rgba(12, 10, 10, 0.92));
  border: 1.5px solid #96723c;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.75);
  z-index: 9;
  pointer-events: auto;
  animation: free-bar-in 0.28s ease-out both;
}
@keyframes free-bar-in {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}
.free-hint {
  font-size: 0.76rem;
  color: #e6d2a4;
  letter-spacing: 0.04em;
}
.free-acts {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.map-switch {
  padding: 5px 10px;
  min-height: 0;
  border-radius: 999px;
  border: 1.5px solid #8c6a34;
  background: rgba(26, 20, 16, 0.95);
  color: #f0ddb8;
  font-size: 0.78rem;
  cursor: pointer;
}

/* 酒館原聲 & 氛圍音常駐靜音條 */
.tavern-audio-bar {
  margin-top: 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(28, 21, 16, 0.9), rgba(16, 12, 10, 0.94));
  border: 1.5px solid #8c6a34;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.55);
  pointer-events: auto;
}
.audio-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  min-height: 0;
  border: none;
  border-radius: 999px;
  background: rgba(217, 165, 74, 0.16);
  color: #f4dfb0;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s, color 0.14s;
}
.audio-btn:hover { background: rgba(217, 165, 74, 0.3); color: #fff6dc; }
.audio-btn.muted { background: rgba(120, 90, 75, 0.22); color: #a89984; }
.audio-chip {
  width: 24px;
  height: 22px;
  padding: 0;
  min-height: 0;
  border-radius: 999px;
  border: 1px solid rgba(176, 134, 68, 0.45);
  background: rgba(20, 15, 12, 0.7);
  color: #8f806c;
  font-size: 0.68rem;
  font-weight: 800;
  cursor: pointer;
}
.audio-chip.on {
  border-color: #e6ba64;
  background: rgba(214, 158, 56, 0.26);
  color: #ffe8b0;
}

/* 快捷轉頭視角切換組 */
.look-presets {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 4px;
  border-radius: 999px;
  background: rgba(14, 10, 8, 0.75);
  border: 1px solid rgba(154, 118, 60, 0.65);
}
.preset-btn {
  padding: 4px 9px;
  min-height: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: #e2cfa4;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s, color 0.14s;
}
.preset-btn:hover {
  background: rgba(217, 165, 74, 0.28);
  color: #fff3cf;
}

/* 懸浮「場所／人物／休整」羊皮紙卷宗浮窗 */
.drawer-backdrop {
  position: absolute;
  inset: 0;
  z-index: 28;
  background: rgba(6, 7, 12, 0.62);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.drawer-sheet {
  width: min(640px, 94%);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  background:
    var(--paper-noise),
    linear-gradient(175deg, #f5e8cc 0%, #e7d3a8 100%);
  border: 2px solid #8c6530;
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.8), inset 0 0 0 2px rgba(255, 248, 226, 0.55);
  overflow: hidden;
}
.drawer-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px;
  background: linear-gradient(180deg, #3c2616, #28190e); border-bottom: 2px solid #b58a42;
}
.drawer-tabs { display: flex; gap: 6px; }
.drawer-tabs button {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; min-height: 0; border-radius: 4px;
  border: 1px solid transparent; background: transparent; box-shadow: none; color: #c8b08a; font-size: 0.82rem; cursor: pointer;
}
.drawer-tabs button:hover { color: #f6e4bc; }
.drawer-tabs button.on {
  background: linear-gradient(180deg, #f3e4c2, #dcc28c); border-color: #a67e3e; color: #2d1b0c; font-weight: 800;
}
.drawer-close {
  width: 28px; height: 28px; padding: 0; min-height: 0; border-radius: 4px;
  border: 1px solid #8c6a34; background: rgba(255, 232, 180, 0.12); color: #f0d28c; cursor: pointer;
}
.drawer-close:hover { background: rgba(214, 72, 48, 0.45); color: #fff; }
.drawer-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 14px; }
.drawer-body :deep(.panel) { background: rgba(255, 250, 236, 0.62); border-color: rgba(146, 108, 52, 0.45); box-shadow: none; }
.rest-stack { display: grid; gap: 10px; }

/* Transparent HUD gaps let native input reach the projected battle grid. */
.combat-floating-hud {
  position: absolute;
  inset: 0;
  z-index: 12;
  padding: 12px;
  box-sizing: border-box;
  color: var(--text);
  pointer-events: none;
}
.combat-floating-hud.fallback-2d {
  pointer-events: auto;
  background: radial-gradient(ellipse at 50% 42%, rgba(34, 24, 18, 0.94), rgba(14, 11, 9, 0.97));
  display: flex;
  flex-direction: column;
}
.combat-floating-hud.fallback-2d :deep(.combat-desk) {
  height: 100%;
  flex: 1;
  min-height: 0;
}

.wm-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.wm-tabs button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
.wm-img { width: 100%; border-radius: var(--radius); }
.d3d-npc-dialogue-overlay {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 26;
  width: min(760px, 94vw);
  pointer-events: auto;
}
.manor-quick-bar {
  position: relative;
  flex: none;
  z-index: 10;
  transform-origin: top center;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 999px;
  background: rgba(20, 14, 10, 0.92);
  border: 1px solid rgba(212, 168, 83, 0.62);
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.55);
  pointer-events: auto;
}
.tabletop-root.hud-scaled .manor-quick-bar {
  transform: scale(var(--hud-scale, 1));
}
.manor-qbtn {
  padding: 4px 11px;
  border-radius: 999px;
  border: 1px solid rgba(212, 168, 83, 0.42);
  background: rgba(42, 29, 18, 0.9);
  color: #f6e4bc;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.1s ease;
}
.manor-qbtn:hover {
  border-color: #f4d382;
  background: rgba(68, 46, 24, 0.96);
}
.manor-qbtn.primary {
  border-color: rgba(192, 132, 252, 0.78);
  background: linear-gradient(180deg, rgba(78, 44, 96, 0.92), rgba(46, 24, 62, 0.94));
  color: #f3e8ff;
}
</style>



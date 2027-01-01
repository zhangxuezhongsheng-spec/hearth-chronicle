import { eligible, enterStory, settleStory } from '@/engine/dungeonStory'
import { defineStore } from 'pinia'
import { afterDeprivedAssemblyBrawl, avoidCaveBoss, grantDeprivedDungeonTorch, initDeprivedPrologue, judgeDeprivedAssemblyAddress, startCaveBossCombat, startDeprivedAssemblyBrawl } from '@/engine/deprivedPrologue'
import { toggleStoryPin } from '@/engine/storyPins'
import { favoriteLogsOf, isFavoriteLog as isFavoriteLogInState, removeFavoriteLog as removeFavoriteLogInState, toggleFavoriteLog as toggleFavoriteLogInState } from '@/engine/favoriteLogs'
import { activeTrackableTasks, cycleTrackedTask, setTrackedTask, toggleTrackedTask, type TrackedTaskRef, type TrackedTaskView } from '@/engine/taskTracker'
import { toSimplifiedText } from '@/engine/script'
import { consign, placeBid } from '@/engine/auction'
import { fuseGear, splitGear } from '@/engine/fusion'
import { startArena } from '@/engine/arena'
import { leavePark } from '@/engine/park'
import { charmGatePass } from '@/engine/charm'
import { customFrom, DIFFICULTY_DEFS, difficultyOf, RULE_DEFS, sanitizeCustomDifficulty, sanitizeRules, type NumericRule } from '@/engine/gameRules'
import { enterLandmark, playLandmarkScene, visitLandmark } from '@/engine/landmarks'
import { enterUnderworld } from '@/engine/underworld'
import * as perkActions from '@/engine/perkActions'
import * as townEvents from '@/engine/townEvents'
import { setPcTags } from '@/engine/pcTags'
import * as dungeonEvents from '@/engine/dungeonEvents'
import * as leadEvents from '@/engine/leadEvents'
import * as parasiteEvents from '@/engine/parasiteEvents'
import * as pregnancy from '@/engine/pregnancy'
import * as brood from '@/engine/brood'
import * as lactation from '@/engine/lactation'
import * as pregnancyEvents from '@/engine/pregnancyEvents'
import * as children from '@/engine/children'
import * as marriage from '@/engine/marriage'
import * as deadlines from '@/engine/deadlines'
import * as restraints from '@/engine/restraints'
import { perkPitch, pitchTarget } from '@/engine/perks'
import { noteBystanders } from '@/engine/activities'
import { computed, markRaw, ref, toRaw, watch } from 'vue'
import * as actions from '@/engine/actions'
import * as combat from '@/engine/combat'
import * as companions from '@/engine/companions'
import * as rest from '@/engine/rest'
import * as campEvents from '@/engine/campEvents'
import * as campActivities from '@/engine/campActivities'
import * as campMaps from '@/engine/campMaps'
import * as campRoster from '@/engine/campRoster'
import { npcRecord } from '@/engine/npcs'
import * as campNightAi from '@/engine/campNightAi'
import { playCampNightStart, playCampSleepTransition } from '@/fx/combatSfx'
import * as questChain from '@/engine/questChain'
import { playerRank } from '@/engine/guild'
import { buildQuestChainPrompt, repairQuestChainPrompt } from '@/narrator/questChainPrompt'
import * as trade from '@/engine/trade'
import * as lifeSkills from '@/engine/lifeSkills'
import * as freeCooking from '@/engine/freeCooking'
import * as cookingDice from '@/engine/cookingDice'
import * as smithingMinigame from '@/engine/smithingMinigame'
import * as fishing from '@/engine/fishing'
import { salvageGear } from '@/engine/craft'
import { learnCraft } from '@/engine/craftLessons'
import * as negotiation from '@/engine/negotiation'
import * as inventory from '@/engine/inventory'
import * as gearSets from '@/engine/gearSets'
import * as masterTool from '@/engine/masterTool'
import * as bondStyle from '@/engine/bondStyle'
import * as bondWeb from '@/engine/bondWeb'
import * as nobility from '@/engine/nobility'
import * as newspaper from '@/engine/newspaper'
import * as newspaperActions from '@/engine/newspaperActions'
import * as newspaperAi from '@/narrator/newspaperAi'
import * as bondAi from '@/narrator/bondAi'
import * as slaveEvents from '@/engine/slaveEvents'
import * as ownerTraining from '@/engine/ownerTraining'
import * as brothelLife from '@/engine/brothelLife'
import * as meals from '@/engine/meals'
import { attrName, classDef, classes, conditionName, locationById, locationName, shopRules, slaveryRules, statuses, type CraftId, type LewdKey, type ShopType } from '@/engine/data'
import { templePurify } from '@/engine/purify'
import { templeRespec } from '@/engine/respec'
import * as subclasses from '@/engine/subclasses'
import * as skillTracks from '@/engine/skillTracks'
import * as skillEvolution from '@/engine/skillEvolution'
import { refundSpareAttrPoints, spendXp, type XpSink } from '@/engine/xpSinks'
import { takeVoluntarySlave } from '@/engine/voluntarySlave'
import { pledgeSelf } from '@/engine/selfPledge'
import { syncGear } from '@/engine/gear'
import { advanceTime, commitReport, migrate, newGame, newReportId, player, withRng } from '@/engine/state'
import { hasFlag, setFlag } from '@/engine/storyFlags'
import { takeLocationNotice } from '@/engine/pruneLocations'
import { askAround } from '@/engine/askAround'
import { swapNpcGender } from '@/engine/genderSwap'
import { takeParasiteNotice } from '@/engine/parasites'
import * as grid from '@/engine/grid'
import { migrateMarketWards } from '@/engine/marketWards'
import { ACTOR_RADIUS, nearestWalkablePoint, syncWorldNewsBubblePool } from '@/engine/freeMove'
import { followsLeader } from '@/engine/squads'
import { worldBossByMap } from '@/engine/worldBoss'
import { specialMapOfKey } from '@/engine/data'
import * as specialMaps from '@/engine/specialMaps'
import * as masterHome from '@/engine/masterHome'
import * as population from '@/engine/population'
import * as classRebalance from '@/engine/classRebalance'
import * as encounters from '@/engine/encounters'
import * as captives from '@/engine/captives'
import * as security from '@/engine/security'
import * as slavery from '@/engine/slavery'
import * as debate from '@/engine/debate'
import * as debateGoals from '@/engine/debateGoals'
import * as debateAi from '@/narrator/debateAi'
import * as defeat from '@/engine/defeat'
import * as social from '@/engine/social'
import * as story from '@/engine/story'
import * as commissions from '@/engine/commissions'
import * as storyRomance from '@/engine/storyRomance'
import * as npcLife from '@/engine/npcLife'
import * as sexRecord from '@/engine/sexRecord'
import { editProfile, snapshot as actorSnapshot, spendAttrPoint, type ProfilePatch } from '@/engine/character'
import type { Attrs, AttrId, BondStyle, StaffJob } from '@/engine/data'
import type { NewGameOptions } from '@/engine/state'
import * as town from '@/engine/town'
import * as tattooShop from '@/engine/tattooShop'
import { markPromoted } from '@/engine/promoteNpc'
import * as road from '@/engine/road'
import * as homes from '@/engine/homes'
import * as manor from '@/engine/manor'
import * as away from '@/engine/away'
import * as partyEngine from '@/engine/party'
import * as garden from '@/engine/garden'
import * as storage from '@/engine/storage'
import * as teleport from '@/engine/teleport'
import * as cohabit from '@/engine/cohabit'
import * as staff from '@/engine/staff'
import * as aging from '@/engine/aging'
import { setNpcAge, syncWorldAges } from '@/engine/age'
import { normalizeYearLength, type YearLengthDays } from '@/engine/calendar'
import * as homeExpand from '@/engine/homeExpand'
import * as rooms from '@/engine/rooms'
import * as invention from '@/engine/invention'
import * as fieldCast from '@/engine/fieldCast'
import type { BuildingRouteStep } from '@/engine/buildingLocator'
import type { CustomDifficulty, DefeatLoot, Difficulty, GameState, GearSlot, LewdStat, NpcNews, Report, TattooPlace } from '@/engine/types'
import {
  buildNegotiationPrompt, buildNewsPrompt, buildRosterPrompt, buildShopPrompt, extractJson, splitSuggestions,
} from '@/narrator/judge'
import { buildGalgameContext, type GalgameContextBundle } from '@/narrator/galgameContext'
import type { Prompt } from '@/narrator/prompt'
import { applyRegex, type RegexScope } from '@/narrator/regex'
import { providerInfo, type ProviderId, type TokenUsage } from '@/narrator/providerInfo'
import type { ContentMods } from '@/engine/mods'
import { useContent, VANILLA, VANILLA_NAME, type WorldRef } from './content'
import { usePortraits } from './portraits'
import { usePrompts } from './prompts'
import { useScenes } from './scenes'
import { useImageSettings } from './image'
import { AI_FEATURES, judgeTimeout, useSettings, type AiFeature } from './settings'
import { archiveOldReports, mergeUsage } from './logArchive'
import { actionInputOf, firstNewReport, midTurn, restoreTurn, UNDO_STEPS, type UndoStep } from './undo'
import { withoutIcons } from '@/engine/itemIcons'
import { isProgramError, joinError, programErrorText, splitError, type ErrorParts } from '@/narrator/errorText'
import { narrationParagraphs } from '@/narrator/paragraphs'
import {
  AUTO_SLOTS, currentStore, parseSaveFile, QUICK_SLOT, saveFileName, slotMeta, slotStore, slotTitle, takePreloaded,
  type CurrentData, type SaveData, type SlotMeta,
} from './saves'
import { pendingEvents, snoozed, type GameEvent } from '@/components/events/eventQueue'

export { ARCHIVE_USAGE } from './logArchive'

/** 不屬於任何一則日誌的 AI 呼叫（酒館候選人、商店清單、談判方式、失敗的判定、回退掉的日誌） */
export const OTHER_USAGE = '_other'

export interface UsageEntry {
  input: number
  output: number
  calls: number
  /** 輸入中讀取提示詞快取的部分 */
  cached?: number
  /** 依來源分開的用量（哪個功能、哪個模型來源、服務與模型）；舊紀錄沒有 */
  by?: UsagePart[]
}

/** 一次 AI 呼叫的來源：功能、模型來源的名稱、服務與模型 */
export interface UsageOrigin {
  feature: AiFeature
  source: string
  provider: ProviderId
  model: string
}

export interface UsagePart extends UsageOrigin {
  input: number
  output: number
  calls: number
  cached?: number
}

function sameOrigin(a: UsageOrigin, b: UsageOrigin): boolean {
  return a.feature === b.feature && a.source === b.source && a.provider === b.provider && a.model === b.model
}

/** 來源的顯示文字：「來源名（服務 模型）」；舊紀錄沒有記下來源 */
export function usageSourceLabel(o: Pick<UsageOrigin, 'source' | 'provider' | 'model'>): string {
  if (!o.provider) return '未記錄來源'
  const service = [providerInfo(o.provider)?.name, o.model].filter(Boolean).join(' ')
  return o.source ? `${o.source}（${service}）` : service
}

export function usageFeatureName(f: AiFeature): string {
  return AI_FEATURES.find((x) => x.id === f)?.name ?? f
}

function parseJson<T>(raw: string | undefined): T | null {
  try {
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

/** 儲存失敗的原因（給玩家看） */
function saveFailure(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'QuotaExceededError') return '瀏覽器的儲存空間不足'
  return e instanceof Error ? e.message : String(e)
}

export interface NarrationState {
  text: string
  status: 'streaming' | 'done' | 'error'
  /** 玩家手動要求的（AI 細節描述關閉時也顯示） */
  manual?: boolean
  error?: string
  /** 寫敘事時模型的思考過程（服務有回傳時） */
  thinking?: string
  /** AI 判定時模型的思考過程 */
  judgeThinking?: string
  /** 只是為了存判定的思考過程，還沒有敘事 */
  placeholder?: boolean
  /** 續寫過幾次（重新寫出經過時歸零） */
  continued?: number
}

export interface ImportPreview {
  meta: SlotMeta
  /** 存檔用的世界 */
  world?: WorldRef
  /** 首頁匯入時會用附帶的內容建立的新世界名稱 */
  newWorld?: string
  /** 遊戲中匯入、世界不同：不能匯入的原因 */
  blocked?: string
  portraits: number
}

export interface DebateLoadingMeta {
  npcId: string
  npcName: string
  npcTitle: string
  npcLevel: number
  archetype: debate.DebateEnemyArchetype
  socialTier: debate.DebateSocialTier
  socialTierLabel: string
  playerName: string
  playerLevel: number
  playerClassName: string
  playerGoal: string
  venueKind: debate.DebateVenueKind
  venueName: string
  /** 過場階段：'analyzing'（審視立場籌碼中）| 'ready'（準備完成，播放帷幕拉開退場） */
  stage: 'analyzing' | 'ready'
}

/** 自訂內容的項目數 */
function modCount(m: ContentMods): number {
  return Object.values(m).reduce((n, v) => n + (v && typeof v === 'object' ? Object.keys(v).length : 0), 0)
}

/** 移動之後：附近有敵對的冒險者時開始對峙 */
function afterMove(s: GameState, r: grid.StepResult): grid.StepResult {
  // 進入或移動在聚落（含室外街區與室內大廳）時，確保區塊內所有功能性建築都有駐守 NPC（內建 WeakMap 快取，每區僅掃一次）
  try {
    const curArea = grid.currentArea(s)
    if (curArea.kind === 'settlement' || curArea.indoor) trade.ensureAreaKeepers(s, curArea)
  } catch {
    // 略過尚未建立的區域
  }
  if (r.combat || r.report) return r
  // 地下城故事模式中不觸發任何待決隨機事件（奴隸／城鎮／寄生物／懷孕／敵對遭遇）
  if (s.dungeonStory && s.dungeonStory.id === s.location && !s.road && !s.side && !s.special) return r
  // 敵對的冒險者對峙（保留）
  const report = encounters.checkHostiles(s)
  if (report) return { report }
  // 戰敗時逃開的同伴：回到聚落或安全房時歸隊（保留）
  const back = companions.rejoinAway(s)
  if (back) return { report: back }
  // 僅取消城鎮日常路人突跳隨機臨時事件（townEvents.maybeTownEvent，改由長休刷新「臨時委託」讓玩家主動觸發）；
  // 主角自身特殊狀態事件（懷孕／孕吐／產期、寄生物／苗床、奴隸與主人契約）以及大世界跨城旅途事件全部完整保留！
  if (!s.road || s.side) slavery.maybeMasterEvent(s, slaveryRules.master_events.step_chance)
  if (!s.road || s.side) slaveEvents.maybeSlaveEvent(s, slaveryRules.slave_events.step_chance)
  parasiteEvents.maybeParasiteEvent(s, s.road && !s.side ? 'travel' : 'step')
  pregnancyEvents.maybePregnancyEvent(s, s.road && !s.side ? 'travel' : 'step')
  return r
}

/** 讀入存檔：補上新欄位，舊存檔沒有格子位置時放到目前地點的入口。 */
/** 讀檔時修好的壞檔（repairStrandedRoad）：給玩家的說明，enter 拿了就清掉 */
let repairNotice: string | null = null

function load(s: GameState): GameState {
  migrate(s)
  migrateMarketWards(s)
  // 壞檔救濟：被帶回主人的家時沒有結束的旅途（v0.5.1 以前）
  repairNotice = [road.repairStrandedRoad(s), ...inventory.enforceClassWeapons(s).map((x) => `${x}。`), ...inventory.enforceExtraSlots(s).map((x) => `${x}。`)].filter(Boolean).join(' ') || null
  // 自訂內容刪掉的特殊任務：中斷，任務同行的夥伴離隊
  story.pruneStories(s)
  // 自訂內容刪掉的事件：等待中的作廢
  road.pruneRoadEvent(s)
  townEvents.pruneTownEvent(s)
  dungeonEvents.pruneDungeonEvent(s)
  parasiteEvents.pruneParasiteEvent(s)
  pregnancyEvents.prunePregnancyEvent(s)
  leadEvents.pruneLeadEvent(s)
  // 武器與防具類型由裝備決定（自訂內容可能改過底材）
  for (const m of s.party) {
    if (m.abilities?.includes('holy_charge')) m.abilities = m.abilities.map((id) => (id === 'holy_charge' ? 'radiant_charge' : id))
    if (m.gear) syncGear(m, classes[m.class]?.weapon)
  }
  // 壞檔救濟：已經在隊伍裡的人不該還掛著「敵對」（舊存檔的蕾婭被說服入隊後長休仍被當敵人開打）
  population.clearPartyHostility(s)
  if (s.combat) {
    for (const c of s.combat.combatants) {
      if (c.abilities?.includes('holy_charge')) c.abilities = c.abilities.map((id) => (id === 'holy_charge' ? 'radiant_charge' : id))
      // 壞檔救濟：清掉戰鬥單位身上殘留的任何無效／已被移除的未知狀態，避免讀檔進入戰鬥畫面報錯變白書
      if (Array.isArray(c.statuses)) {
        c.statuses = c.statuses.filter((st) => !!st && typeof st.id === 'string' && !!statuses[st.id])
      } else {
        c.statuses = []
      }
    }
  }
  // 主人的家：先對齊格局（舊格局的樓層、超出範圍的座標改到一樓出口），再檢查位置
  masterHome.syncMasterHome(s)
  // 長休營地防護：若存檔停在長休營地但 areas[campAreaKey] 缺失，即時重建該營地地圖，避免被踢回城門造成 campSession 狀態分裂
  campMaps.ensureCampAreaPresent(s)
  // 地圖改版後舊的區塊可能不存在了：回到這個地點的城門
  if (s.position) {
    try {
      grid.getArea(s, s.position.area)
    } catch {
      delete s.position
    }
  }
  if (!s.position) grid.enterLocation(s)
  // Migrate only an idle entrance save; never interrupt an existing crawl or explicit 3D exploration choice.
  if (!s.dungeonStory && !s.road && !s.combat && !s.special && !s.side && !s.pendingDefeat &&
      s.dungeonExploreChoice !== s.location &&
      eligible(s.location) && !s.expedition?.deepest && grid.currentCell(s).kind==='exit') enterStory(s)
  population.ensureRoster(s, s.location)
  population.refreshRosters(s)
  population.syncWorldNpcMovement(s)
  if (s.npcMovement) s.npcMovement = markRaw(toRaw(s.npcMovement))
  if (s.npcJourneys) s.npcJourneys = markRaw(toRaw(s.npcJourneys))
  // 新職業（武夫、仙術師）之前的存檔：炎華之地的職業比例不對時，記下提議，事件視窗會問玩家（只問一次）
  classRebalance.checkClassRebalance(s)
  // 讀檔時同步補掃長休記事本里程碑（40 好感雇傭轉正／80 好感表白等）
  campEvents.syncCampLogMilestones(s)
  // 「條件成立時自動開始」的特殊任務：舊存檔讀進來時條件已經成立的（例如史詩的指引）
  if (!s.combat) story.startAutoStories(s)
  syncWorldNewsBubblePool(s)
  return s
}

export const useGame = defineStore('game', () => {
  // 寫說法爭取特質要 AI 判定：不能用時，引擎不建立沒有可選特質的機會（perks.ts 的 perkPitch）
  watch(() => useSettings().judgesWithAi(), (on) => { perkPitch.ai = on }, { immediate: true })
  // 進行中的遊戲（自動保存的那一份）：啟動時只讀出來放著，在首頁按「繼續」才載入
  const boot = takePreloaded()
  const resume = ref<CurrentData | null>(boot.state ? boot : null)
  /** 「繼續」按鈕上的摘要（讀不了時 null） */
  const resumeMeta = computed<SlotMeta | null>(() => {
    if (!resume.value?.state) return null
    try {
      return slotMeta('current', '進行中的遊戲', 'auto', { state: JSON.parse(resume.value.state) as GameState })
    } catch {
      return null
    }
  })
  const state = ref<GameState | null>(null)
  const EMPTY_EVENTS: GameEvent[] = []
  const pendingEventsList = computed<GameEvent[]>(() => (state.value ? pendingEvents(state.value) : EMPTY_EVENTS))
  const activeEventsList = computed<GameEvent[]>(() => {
    const list = pendingEventsList.value
    const snz = snoozed.value
    if (!list.length) return EMPTY_EVENTS
    if (!snz.size) return list
    return list.filter((e) => e.blocking || !snz.has(e.id))
  })
  /** 僅在真正開新局／讀檔／回首頁／重置／回退時遞增；run() 規則報錯回滾 state.value = before 時絕不遞增，避免地圖誤重置全隊與 NPC */
  const sessionRev = ref(0)
  const campTheatre = ref<{
    phase: 'prep' | 'drama' | 'sleep'
    tutorial?: 'rune_dice' | 'rune_result'
    place: rest.RestPlace
    plan?: campEvents.CampNightPlan
    drama?: campNightAi.CampNightDrama
    lastTurn?: { mode: 'reply' | 'chat'; playerText: string; prevBeatCount: number }
    outcomeBanner?: string
    outcomeDetail?: string
    sleepDay?: number
  } | null>(null)
  /** 長休後台非同步 AI 夜話醞釀狀態：進入長休立即秒進營地地圖，AI 在後台靜默生成，完成後輕彈窗提醒玩家隨時進入演出 */
  let campDramaSeq = 0
  let campDramaAbortCtrl: AbortController | null = null
  let campChatAbortCtrl: AbortController | null = null
  let campWatchTimer = 0
  let campWatchNextSlowAtMs = 0
  let campWatchLastScope: 'drama' | 'reply' | 'chat' | 'galgame' | null = null

  const campDramaBg = ref<{
    status: 'loading' | 'ready' | 'played' | 'error'
    place: rest.RestPlace
    plan?: campEvents.CampNightPlan
    drama?: campNightAi.CampNightDrama
    errorMsg?: string
    notifyOpen: boolean
    seq: number
    elapsedSec?: number
    progress?: campNightAi.CampAiProgress
  } | null>(null)

  /** 長休／營地對話 API 慢回應或異常診斷彈窗狀態（超過門檻自動彈窗提醒玩家，可選繼續等、改用規則或重試） */
  const campApiAlert = ref<{
    kind: 'slow' | 'error'
    scope: 'drama' | 'reply' | 'chat' | 'galgame'
    title: string
    message: string
    stageLabel: string
    provider: string
    model: string
    elapsedSec: number
    inputChars: number
    receivedChars: number
    thinkingChars: number
    firstTokenMs: number | null
    /** 「測 API」要測哪一條來源設定（不填時用 narration） */
    testFeature?: 'narration' | 'judge' | 'cutscene'
  } | null>(null)

  /** 劇情對話（galgame）卡住時，由過場組件註冊「重新生成／直接跳過」的動作，彈窗按鈕會呼叫這裡 */
  const galgameAiHooks = ref<{ retry: (() => void) | null; skip: (() => void) | null }>({ retry: null, skip: null })

  /**
   * 劇情對話（galgame）這類「單次請求、沒有後台監控」的 AI 呼叫，由組件自己計時後把診斷結果丟進同一個彈窗；
   * 傳 null 可以關掉彈窗。
   */
  function raiseAiAlert(alert: typeof campApiAlert.value) {
    campApiAlert.value = alert
  }

  /** 註冊／解除劇情對話卡住時彈窗的「重新生成」「直接跳過」動作（解除時傳 null） */
  function setGalgameAiHooks(hooks: { retry: (() => void) | null; skip: (() => void) | null } | null) {
    galgameAiHooks.value = hooks ?? { retry: null, skip: null }
  }

  function stopCampApiWatch(clearAlert = false) {
    if (campWatchTimer) {
      window.clearInterval(campWatchTimer)
      campWatchTimer = 0
    }
    campWatchLastScope = null
    if (clearAlert && campApiAlert.value?.kind === 'slow') {
      campApiAlert.value = null
    }
  }

  function describeSlowReason(p: campNightAi.CampAiProgress, elapsedSec: number): string {
    if (p.firstTokenMs === null) {
      return `已等待 ${elapsedSec} 秒且尚未收到任何首字回傳——極可能是 API 服務擁堵、中轉站連線卡住、被限流或金鑰／網址異常。`
    }
    if (p.thinkingChars > 0 && p.receivedChars === 0) {
      return `已等待 ${elapsedSec} 秒，模型正處於深度思考階段（已思考 ${p.thinkingChars} 字、尚未開始輸出正文）。若使用思考模型，可在設定調低思考預算或改用非思考模型。`
    }
    return `已等待 ${elapsedSec} 秒（已串流接收 ${p.receivedChars} 字），模型生成較長或網路偏慢，你可以再等一會或直接切換規則版立刻繼續。`
  }

  function startCampApiWatch(
    scope: 'drama' | 'reply' | 'chat' | 'galgame',
    slowThresholdMs: number,
    initial: { stageLabel: string; provider: string; model: string },
  ) {
    stopCampApiWatch(true)
    const startedAt = Date.now()
    campWatchLastScope = scope
    campWatchNextSlowAtMs = slowThresholdMs
    let latest: campNightAi.CampAiProgress = {
      stage: scope === 'drama' ? 'script' : scope === 'reply' ? 'judge' : 'free_chat',
      stageLabel: initial.stageLabel,
      provider: initial.provider as campNightAi.CampAiProgress['provider'],
      model: initial.model,
      inputChars: 0,
      receivedChars: 0,
      thinkingChars: 0,
      elapsedMs: 0,
      firstTokenMs: null,
    }

    const refresh = () => {
      const totalElapsedMs = Date.now() - startedAt
      const elapsedSec = Math.floor(totalElapsedMs / 1000)
      if (scope === 'drama' && campDramaBg.value?.status === 'loading') {
        campDramaBg.value.elapsedSec = elapsedSec
        campDramaBg.value.progress = { ...latest, elapsedMs: totalElapsedMs }
      }
      const noFirstTokenTooLong = latest.firstTokenMs === null && totalElapsedMs >= Math.min(slowThresholdMs, 18_000)
      const shouldPopup = totalElapsedMs >= campWatchNextSlowAtMs || (noFirstTokenTooLong && campWatchNextSlowAtMs <= slowThresholdMs)
      if (shouldPopup) {
        const alreadyShowingSlow = campApiAlert.value?.kind === 'slow' && campApiAlert.value.scope === scope
        if (!alreadyShowingSlow || elapsedSec !== campApiAlert.value?.elapsedSec) {
          campApiAlert.value = {
            kind: 'slow',
            scope,
            title: scope === 'drama' ? '長休夜話 API 回應較慢' : '營地對話 API 回應較慢',
            message: describeSlowReason(latest, elapsedSec),
            stageLabel: latest.stageLabel,
            provider: String(latest.provider),
            model: latest.model,
            elapsedSec,
            inputChars: latest.inputChars,
            receivedChars: latest.receivedChars,
            thinkingChars: latest.thinkingChars,
            firstTokenMs: latest.firstTokenMs,
          }
        }
      }
    }

    if (typeof window !== 'undefined') {
      campWatchTimer = window.setInterval(refresh, 1000)
    }

    return {
      onProgress: (p: campNightAi.CampAiProgress) => {
        latest = p
        if (scope === 'drama' && campDramaBg.value?.status === 'loading') {
          campDramaBg.value.progress = p
        }
        if (campApiAlert.value?.kind === 'slow' && campApiAlert.value.scope === scope) {
          const elapsedSec = Math.floor((Date.now() - startedAt) / 1000)
          campApiAlert.value = {
            ...campApiAlert.value,
            stageLabel: p.stageLabel,
            provider: String(p.provider),
            model: p.model,
            elapsedSec,
            inputChars: p.inputChars,
            receivedChars: p.receivedChars,
            thinkingChars: p.thinkingChars,
            firstTokenMs: p.firstTokenMs,
            message: describeSlowReason(p, elapsedSec),
          }
        }
      },
      getLatest: () => ({ ...latest, totalElapsedSec: Math.floor((Date.now() - startedAt) / 1000) }),
    }
  }

  let campSleeping = false
  function resetCampUiTransient() {
    campSleeping = false
    campDramaSeq++
    campDramaAbortCtrl?.abort()
    campChatAbortCtrl?.abort()
    campDramaAbortCtrl = null
    campChatAbortCtrl = null
    stopCampApiWatch(true)
    campApiAlert.value = null
    campDramaBg.value = null
    campTheatre.value = null
  }

  const galgameReportIds = new Map<string, string>()

  function formatCampBeatsToText(beats: readonly campNightAi.CampBeat[], playerLine?: string): string {
    const lines: string[] = []
    if (playerLine?.trim()) {
      const pcName = state.value?.party.find((m) => m.isPlayer)?.name ?? '你'
      lines.push(`${pcName}：「${playerLine.trim()}」`)
    }
    for (const b of beats) {
      if (b.kind === 'dialogue' && b.dialogue?.trim()) {
        const who = b.speakerName?.trim() || '隊友'
        const raw = b.dialogue.trim()
        const quoted = /^[「『“"]/.test(raw) ? raw : `「${raw}」`
        lines.push(`${who}：${quoted}`)
      } else if (b.narration?.trim()) {
        lines.push(b.narration.trim())
      }
    }
    return lines.join('\n\n')
  }

  /** 組裝 Galgame 過場／長休夜話共用的記憶、近期正文、夜話重要事件與玩家提示詞組 */
  function buildGalgameContextFor(opts: {
    participants: string[]
    includeContinuity?: boolean
    continuityCount?: number
    includeCampHistory?: boolean
    campHistoryLimit?: number
    includeLifeSkills?: boolean
    compactContinuity?: boolean
    includeRelationshipUpdates?: boolean
    includeIntimateFlag?: boolean
    jsonMode?: boolean
    adult?: boolean
  }): GalgameContextBundle {
    const settings = useSettings()
    const promptCfg = usePrompts().config
    const allowIntimate = settings.sexRecords && (settings.sexRecordAi || settings.ready('sexlog'))
    // 只要玩家未關閉成人內容篩選（或已開啟記錄性經歷），Galgame 即完整注入已勾選的通用＋成人向破甲條目
    const adultEnabled = opts.adult ?? (settings.sexRecords || !!settings.contentFilters?.adult)
    return buildGalgameContext({
      state: state.value ? toRaw(state.value) : null,
      participants: opts.participants,
      narrations: narrations.value,
      promptConfig: promptCfg,
      includeContinuity: opts.includeContinuity ?? false,
      continuityCount: opts.continuityCount ?? 3,
      includeCampHistory: opts.includeCampHistory ?? false,
      campHistoryLimit: opts.campHistoryLimit ?? 5,
      includeLifeSkills: opts.includeLifeSkills ?? true,
      compactContinuity: opts.compactContinuity ?? false,
      includeRelationshipUpdates: opts.includeRelationshipUpdates ?? true,
      includeIntimateFlag: opts.includeIntimateFlag ?? allowIntimate,
      jsonMode: opts.jsonMode ?? false,
      adult: adultEnabled,
    })
  }

  function trackGalgameUsage(feature: AiFeature, src: { index: number; name: string; provider: ProviderId; config: { model: string } }, u: TokenUsage) {
    addUsage(OTHER_USAGE, u, originOf(feature, src as ReturnType<ReturnType<typeof useSettings>['sourceFor']>))
  }

  /**
   * 將 Galgame 過場對話或長休夜話的正文，比照「常規冒險日誌正文」的完整管線回寫至遊戲程式碼：
   * 1) 寫入／追加至對應冒險日誌（state.reports + narrations），套用玩家自訂正則；
   * 2) 寫入 NPC 關係與記憶更新提議（social.addSuggestions）；
   * 3) 若標記了親密／性行為場景（<intimate_scene>），標記並觸發 recordSex 寫入性經歷帳本；
   * 4) 背景執行 checkNarrativeRomance 檢查是否推進戀人關係。
   */
  function commitGalgameNarrative(opts: {
    sceneKey: string
    sceneTitle: string
    summary: string
    text: string
    kind?: Report['kind']
    tags?: string[]
    participants?: { id: string; name: string }[]
    updates?: { id: string; to_player: string }[]
    intimate?: string
  }): Report | null {
    const s = state.value
    if (!s) return null
    const split = splitSuggestions(opts.text)
    const cleaned = cleanText(split.text, 'narration').trim()
    if (!cleaned && !opts.updates?.length && !split.updates.length && !opts.intimate && !split.intimate) return null

    const existingId = galgameReportIds.get(opts.sceneKey)
    let report = existingId ? s.reports.find((r) => r.report_id === existingId) : undefined
    if (!report) {
      const loc = locationById(s.location)
      const now = { ...s.time }
      const pc = partyEngine.pcOf(s)
      const participantIds = new Set((opts.participants ?? []).map((p) => p.id).filter(Boolean))
      // 帶入主角與本次過場實際在場的隊友快照，避免 Galgame 與長休夜話寫成無參與者的孤兒記憶
      const activeParty = s.party
        .filter((m) => m.isPlayer || participantIds.size === 0 || participantIds.has(m.id))
        .map((m) => actorSnapshot(m, undefined, pc))
      const others = (opts.participants ?? [])
        .filter((p) => p.id && p.id !== 'pc' && !s.party.some((m) => m.id === p.id))
        .map((p) => ({
          id: p.id,
          name: p.name,
          role: 'npc' as const,
        }))
      const fresh: Report = {
        schema_version: '0.1',
        report_id: newReportId(s),
        kind: opts.kind ?? 'social',
        time: { start: now, end: now },
        location: { at: s.location, region: loc.region, scene: opts.sceneTitle },
        party: activeParty,
        ...(others.length ? { others } : {}),
        timeline: [
          {
            seq: 1,
            time: now,
            actor: 'pc',
            action: opts.sceneTitle,
            result: 'none',
          },
        ],
        outcome: {
          result: 'neutral',
          summary: opts.summary,
          tags: opts.tags ?? ['Galgame劇情'],
        },
        changes: {},
      }
      report = commitReport(s, fresh)
      galgameReportIds.set(opts.sceneKey, report.report_id)
    } else {
      // 若後續多輪互動補進了新在場 NPC，合併到 others 供性經歷／戀人檢查辨識
      for (const p of opts.participants ?? []) {
        if (!p.id || p.id === 'pc' || s.party.some((m) => m.id === p.id)) continue
        report.others ??= []
        if (!report.others.some((o) => o.id === p.id)) {
          report.others.push({ id: p.id, name: p.name, role: 'npc' })
        }
      }
      report.time.end = { ...s.time }
      if (opts.summary) report.outcome.summary = opts.summary
    }

    if (cleaned) {
      const prev = narrations.value[report.report_id]
      const mergedText = prev?.text?.trim() ? `${prev.text.trimEnd()}\n\n${cleaned}` : cleaned
      narrations.value[report.report_id] = { text: mergedText, status: 'done' }
      markNarrationsDirty()
    }

    const mergedUpdates = [...(opts.updates ?? []), ...split.updates]
    if (mergedUpdates.length) {
      for (const u of mergedUpdates) {
        const part = opts.participants?.find((p) => p.id === u.id)
        const partyMember = s.party.find((m) => m.id === u.id)
        if (!s.relationships?.[u.id] && (part || partyMember)) {
          social.ensureRelationship(s, { id: u.id, name: part?.name || partyMember?.name || u.id })
        }
      }
      social.addSuggestions(s, mergedUpdates, report.report_id)
    }

    const intimateNote = opts.intimate || split.intimate
    const fullText = narrations.value[report.report_id]?.text ?? cleaned
    const target = noteIntimate(report, intimateNote)
    save()

    if (intimateNote && fullText.trim()) {
      void recordSex(target, fullText)
    }
    if (fullText.trim()) {
      void checkNarrativeRomance(target, fullText)
    }
    return target
  }

  function launchCampDramaBackground(
    s: GameState,
    place: rest.RestPlace,
    plan: campEvents.CampNightPlan,
    opts?: { autoOpenTheatre?: boolean },
  ) {
    campDramaAbortCtrl?.abort()
    campDramaAbortCtrl = new AbortController()
    const myCtrl = campDramaAbortCtrl
    const mySeq = ++campDramaSeq
    const autoOpen = !!opts?.autoOpenTheatre
    const settings = useSettings()
    const scriptSrc = settings.sourceFor('judge')
    const proseSrc = settings.sourceFor('cutscene')
    const scriptReady = settings.campNightAi && settings.ready('judge')
    const proseReady = settings.campNightAi && settings.ready('cutscene')
    const anyAiReady = scriptReady || proseReady

    campDramaBg.value = {
      status: 'loading',
      place,
      plan,
      notifyOpen: false,
      seq: mySeq,
      elapsedSec: 0,
    }
    if (autoOpen) {
      campTheatre.value = { phase: 'prep', place, plan }
    }
    const watch = anyAiReady
      ? startCampApiWatch('drama', 25_000, {
          stageLabel: '階段 1/2：劇本大綱規劃',
          provider: scriptReady ? scriptSrc.provider : proseSrc.provider,
          model: (scriptReady ? scriptSrc.config.model : proseSrc.config.model) || '未指定模型',
        })
      : null

    const campParticipants = ['pc', ...s.party.filter((m) => !m.isPlayer).map((m) => m.id)]
    const campCtx = buildGalgameContextFor({
      participants: campParticipants,
      includeContinuity: true,
      continuityCount: 1,
      compactContinuity: true,
      includeCampHistory: true,
      campHistoryLimit: 3,
      includeLifeSkills: false,
      jsonMode: true,
    })

    void campNightAi.generateCampNightDrama({
      state: toRaw(s),
      place,
      plan,
      language: settings.language,
      contextBundle: campCtx,
      signal: myCtrl.signal,
      monitor: watch ? { stageTimeoutMs: 90_000, onProgress: watch.onProgress } : undefined,
      scriptAi: {
        ready: scriptReady,
        provider: scriptSrc.provider,
        config: scriptSrc.config,
        onUsage: (u) => addUsage(OTHER_USAGE, u, originOf('judge', scriptSrc)),
      },
      proseAi: {
        ready: proseReady,
        provider: proseSrc.provider,
        config: proseSrc.config,
        onUsage: (u) => addUsage(OTHER_USAGE, u, originOf('cutscene', proseSrc)),
      },
    }).then((drama) => {
      if (campDramaSeq !== mySeq || !campMaps.isInCampMap(state.value)) return
      stopCampApiWatch(true)
      const manualAborted = myCtrl.signal.aborted
      if (drama.source === 'rules' && drama.aiErrors?.length && !manualAborted) {
        const lastErr = drama.aiErrors[drama.aiErrors.length - 1]!
        error.value = `長休營地 AI 暫時失敗，已切換規則劇本：${lastErr}`
        const snap = watch?.getLatest()
        campApiAlert.value = {
          kind: 'error',
          scope: 'drama',
          title: '長休夜話 API 異常（已自動切換規則劇本）',
          message: `${lastErr}。已為你無縫切回本地三幕規則劇本，你仍可直接進入夜話演出，或點擊下方重試 API。`,
          stageLabel: snap?.stageLabel || '長休夜話生成',
          provider: String(snap?.provider || proseSrc.provider),
          model: snap?.model || proseSrc.config.model || '未指定模型',
          elapsedSec: snap?.totalElapsedSec ?? 0,
          inputChars: snap?.inputChars ?? 0,
          receivedChars: snap?.receivedChars ?? 0,
          thinkingChars: snap?.thinkingChars ?? 0,
          firstTokenMs: snap?.firstTokenMs ?? null,
        }
      }
      // 將本晚夜話正文、記憶關係提議與親密事件回寫至冒險日誌與遊戲狀態
      const dramaText = formatCampBeatsToText(drama.beats)
      if (dramaText) {
        commitGalgameNarrative({
          sceneKey: `camp_night_${s.time.day}_${place}`,
          sceneTitle: `長休夜話・${drama.title}`,
          summary: `${drama.title}（${drama.linkedSummaries.length ? `串聯：${drama.linkedSummaries.join('、')}` : '營地夜話'}）`,
          text: dramaText,
          kind: 'rest',
          tags: ['長休夜話', '營地劇情'],
          participants: s.party.filter((m) => !m.isPlayer).map((m) => ({ id: m.id, name: m.name })),
          updates: drama.relationshipUpdates,
          intimate: drama.intimateScene,
        })
      }
      const shouldOpenNow = autoOpen || campTheatre.value?.phase === 'prep'
      campDramaBg.value = {
        status: 'ready',
        place,
        plan,
        drama,
        notifyOpen: !shouldOpenNow,
        seq: mySeq,
      }
      if (shouldOpenNow) {
        campTheatre.value = {
          phase: 'drama',
          place,
          plan,
          drama,
        }
      }
      playCampNightStart()
    }).catch((e) => {
      if (campDramaSeq !== mySeq || !campMaps.isInCampMap(state.value)) return
      stopCampApiWatch(true)
      if (campTheatre.value?.phase === 'prep') campTheatre.value = null
      const msg = e instanceof Error ? e.message : String(e)
      campDramaBg.value = {
        status: 'error',
        place,
        plan,
        errorMsg: msg,
        notifyOpen: false,
        seq: mySeq,
      }
      const snap = watch?.getLatest()
      campApiAlert.value = {
        kind: 'error',
        scope: 'drama',
        title: '長休夜話 API 請求中斷',
        message: msg,
        stageLabel: snap?.stageLabel || '長休夜話生成',
        provider: String(snap?.provider || proseSrc.provider),
        model: snap?.model || proseSrc.config.model || '未指定模型',
        elapsedSec: snap?.totalElapsedSec ?? 0,
        inputChars: snap?.inputChars ?? 0,
        receivedChars: snap?.receivedChars ?? 0,
        thinkingChars: snap?.thinkingChars ?? 0,
        firstTokenMs: snap?.firstTokenMs ?? null,
      }
    })
  }
  const inCampMap = computed(() => campMaps.isInCampMap(state.value))
  const campLogEntries = computed(() => {
    const s = state.value
    if (!s) return []
    void s.time.day
    void s.campLog?.length
    return campEvents.campLogActive(s)
  })
  // 改內容篩選：被關掉的特殊任務暫停或繼續，地圖上的任務點（⭐）跟著拿掉或放回（在設定套用之後）
  watch(() => useSettings().contentFilters, () => {
    if (state.value) story.refreshStoryMarkers(state.value)
  }, { flush: 'post', deep: true })
  const narrations = ref<Record<string, NarrationState>>({})
  /** token 用量：日誌 id（或 OTHER_USAGE）→ 累計 */
  const usage = ref<Record<string, UsageEntry>>({})
  const error = ref<string | null>(null)
  /**
   * 錯誤泡泡（右上角，components/ToastHost.vue）：error 一變成新的訊息就跳一則，先只顯示摘要、細節收在摺疊裡。
   * error 本身照舊保留（有些地方用它判斷動作有沒有成功）；關掉泡泡時，error 還是同一則就清掉
   */
  interface Toast extends ErrorParts { id: number; text: string; count: number }
  const toasts = ref<Toast[]>([])
  let toastSeq = 0
  // 同步（flush: 'sync'）：run() 一開始把 error 清成 null、出錯時又設回同一則訊息，都在同一個 tick 裡；
  // 預設的 watch 只看到「沒變」，連續發生同一個錯誤就不會計次
  watch(error, (text) => {
    if (!text) return
    const same = toasts.value.find((t) => t.text === text)
    if (same) {
      same.count++
      toasts.value = [...toasts.value.filter((t) => t !== same), same]
      return
    }
    toasts.value = [...toasts.value, { id: ++toastSeq, text, count: 1, ...splitError(text) }].slice(-4)
  }, { flush: 'sync' })
  function dismissToast(id: number) {
    const t = toasts.value.find((x) => x.id === id)
    toasts.value = toasts.value.filter((x) => x.id !== id)
    if (t && error.value === t.text) error.value = null
  }
  /** 有進行中的遊戲（已經載入，或還沒按「繼續」） */
  const hasProgress = computed(() => !!state.value || !!resume.value)
  /** 自動保存失敗：一直顯示到下一次保存成功 */
  const saveWarning = ref<string | null>(null)
  /** AI 正在判定主動行動 */
  const judging = ref(false)
  /** 行動備註：下一次委託或旅行時交給 AI 的玩家意圖 */
  const intent = ref('')
  /** 主動行動的對象：第一位是主要對象，其他是同行的對象（「這裡的人」可以直接帶入） */
  const actionTargets = ref<string[]>([])
  /** 存檔欄位列表（新的在前） */
  const slots = ref<SlotMeta[]>([])
  /** 畫面上方短暫顯示的提示（例如「已快速存檔」） */
  const notice = ref<string | null>(null)
  /** 往過不去的方向移動的次數（地圖用來播放撞牆的動畫） */
  const bump = ref(0)
  /** 騰出位子的對話框（MakeRoomDialog.vue）：隊伍放不下時先讓同伴留守、寄放或離隊，騰出 need 個位子後執行 then */
  const makeRoom = ref<{ need: number; title: string; follow?: boolean; then: () => unknown } | null>(null)
  /** 有 need 個空位就直接執行，不夠時打開騰出位子的對話框（follow：以跟著別人隊伍的上限計） */
  function requireRoom(need: number, title: string, then: () => unknown, follow = false) {
    const s = state.value
    if (!s) return
    const room = follow ? partyEngine.followRoom(s) : partyEngine.partyRoom(s)
    if (room >= need) {
      then()
      return
    }
    makeRoom.value = { need, title, then, ...(follow ? { follow } : {}) }
  }
  /** 撞牆或規則不讓走時的提示（「那邊走不過去」「旅途只能往前走」「要出門，先請求主人同意」……） */
  const bumpText = ref('')
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  const controllers = new Map<string, AbortController>()

  const pc = computed(() => (state.value ? player(state.value) : null))
  // hereTick：非純平地步行（或累計滿 10 分鐘）時遞增，觸發整區名單重算；stepTick：每步遞增供 freeMoveAllowed 快速追蹤
  const hereTick = ref(0)
  let lastHereSyncMin = -999999
  const stepTick = ref(0)
  // 兩階段 here 計算：不訂閱 s.time.minute，同區域內連續走路或每秒時鐘推進僅在 NPC 進出本區或滿 10 分鐘同步時重算整區名單，
  // 同區步行只對本區 ~25 位 NPC 重算距離與排序（<0.05ms），徹底避免每秒重掃整座大城 170+ 人造成掉幀！
  const hereBase = computed(() => {
    const s = state.value!
    void hereTick.value
    void s.location
    void s.position?.area
    void s.time.day
    void s.time.hour
    void s.party.length
    void s.captives?.npcs.length
    return population.peopleHere(toRaw(s))
  })
  const here = computed(() => {
    const s = state.value!
    const base = hereBase.value
    const px = s.position?.x ?? 0
    const py = s.position?.y ?? 0
    return base
      .map((item) => {
        const dist = Math.max(Math.abs(item.x - px), Math.abs(item.y - py))
        return dist === item.dist ? item : { ...item, dist }
      })
      .sort((a, b) => a.dist - b.dist || Number(b.staff) - Number(a.staff) || a.rec.name.localeCompare(b.rec.name))
  })
  const area = computed(() => grid.currentArea(state.value!))
  const cell = computed(() => grid.currentCell(state.value!))

  /** 共用任務追蹤清單（不訂閱 s.time.minute，由頂部 HUD 與桌屏共用一次計算，避免每秒重複掃描 3 次） */
  const trackableTasks = computed<TrackedTaskView[]>(() => {
    const s = state.value
    if (!s) return []
    void s.time.day
    void s.time.hour
    void s.location
    void s.position?.area
    void s.trackedTask?.kind
    void s.trackedTask?.id
    for (const q of s.quests ?? []) {
      void q.id
      void q.status
      void q.progress
    }
    for (const p of Object.values(s.stories ?? {})) {
      void p.status
      void p.done?.length
    }
    for (const k in s.flags) void s.flags[k]
    for (const id of s.pinnedStories ?? []) void id
    for (const it of s.inventory ?? []) {
      void it.name
      void it.qty
    }
    for (const issue of s.worldNews?.issues ?? []) {
      for (const a of issue.articles) {
        void a.tracked
        void a.status
        void a.statusNote
      }
    }
    return activeTrackableTasks(toRaw(s))
  })
  const activeTrackedTask = computed<TrackedTaskView | null>(() => {
    const s = state.value
    const list = trackableTasks.value
    if (!s || !list.length) return null
    const tracked = s.trackedTask
    if (tracked) {
      const hit = list.find((t) => t.ref.kind === tracked.kind && t.ref.id === tracked.id)
      if (hit) return hit
    }
    return list[0]!
  })

  // 自動保存：每次動作後把整份遊戲寫進 IndexedDB。寫入是非同步的，寫到一半又有新的動作時，
  // 只保留最新的一份，等這次寫完再寫
  let pendingWrite: CurrentData | null = null
  let writing: Promise<void> | null = null
  let cachedNarrationsJson: string | null = null
  let cachedUsageJson: string | null = null
  let narrationsDirty = true
  let usageDirty = true
  let lastNarrationsRaw: Record<string, NarrationState> | null = null
  let lastNarrationsCount = -1
  let lastUsageRaw: Record<string, UsageEntry> | null = null
  let lastUsageCount = -1
  let lastWrittenNarrationsJson: string | null = null
  let lastWrittenUsageJson: string | null = null
  let lastRoadHeavySyncDay = -999999

  function markNarrationsDirty() {
    narrationsDirty = true
  }

  function markUsageDirty() {
    usageDirty = true
  }

  function resetSaveCaches() {
    cachedNarrationsJson = null
    cachedUsageJson = null
    narrationsDirty = true
    usageDirty = true
    lastNarrationsRaw = null
    lastNarrationsCount = -1
    lastUsageRaw = null
    lastUsageCount = -1
    lastWrittenNarrationsJson = null
    lastWrittenUsageJson = null
    lastRoadHeavySyncDay = -999999
  }

  function getNarrationsJson(): string {
    const raw = toRaw(narrations.value)
    const keys = Object.keys(raw)
    if (!narrationsDirty && cachedNarrationsJson !== null && raw === lastNarrationsRaw && keys.length === lastNarrationsCount) {
      return cachedNarrationsJson
    }
    const finished: Record<string, NarrationState> = {}
    for (const k of keys) {
      const n = toRaw(raw[k]!)
      if (n && n.status === 'done') finished[k] = n
    }
    cachedNarrationsJson = JSON.stringify(finished)
    lastNarrationsRaw = raw
    lastNarrationsCount = keys.length
    narrationsDirty = false
    return cachedNarrationsJson
  }

  function getUsageJson(): string {
    const raw = toRaw(usage.value)
    const keys = Object.keys(raw)
    if (!usageDirty && cachedUsageJson !== null && raw === lastUsageRaw && keys.length === lastUsageCount) {
      return cachedUsageJson
    }
    cachedUsageJson = JSON.stringify(raw)
    lastUsageRaw = raw
    lastUsageCount = keys.length
    usageDirty = false
    return cachedUsageJson
  }

  function serializeStateForSave(s: GameState): string {
    const raw = toRaw(s)
    const movement = raw.npcMovement
    if (!movement) return JSON.stringify(raw)
    // 淺拷貝並剝離可重建的 pathCache，避免對 JSON.stringify 傳入 replacer 回呼導致 V8 退化慢路徑
    const cleanMovement: Record<string, unknown> = {}
    for (const [id, m] of Object.entries(toRaw(movement))) {
      const rm = toRaw(m)
      if (rm && typeof rm === 'object' && 'pathCache' in rm && rm.pathCache !== undefined) {
        const { pathCache: _drop, ...rest } = rm
        cleanMovement[id] = rest
      } else {
        cleanMovement[id] = rm
      }
    }
    return JSON.stringify({ ...raw, npcMovement: cleanMovement })
  }

  function save(): CurrentData | null {
    cancelSaveSoon()
    // 沒有進行中的遊戲（例如啟動時讀不了）：不要拿空的資料蓋掉原本的存檔
    if (!state.value) return null
    // 用原始物件序列化，並對未變動的 narrations／usage 重用快取 JSON，避免走路與即時時鐘每次重複序列化
    const stateJson = serializeStateForSave(state.value)
    const narrationsJson = getNarrationsJson()
    const usageJson = getUsageJson()
    const delta: CurrentData = { state: stateJson }
    if (narrationsJson !== lastWrittenNarrationsJson) delta.narrations = narrationsJson
    if (usageJson !== lastWrittenUsageJson) delta.usage = usageJson
    pendingWrite = pendingWrite ? { ...pendingWrite, ...delta } : delta
    writing ??= flushSave()
    return { state: stateJson, narrations: narrationsJson, usage: usageJson }
  }

  // 一般動作之後的自動保存延到畫面更新之後（先讓玩家看到結果，再花時間序列化）；
  // 連續走步時以防抖合併，避免每秒多次序列化整份世界存檔造成卡頓；離開頁面或切到背景時馬上存
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let saveFrame: number | undefined
  let saveIdle: number | undefined
  function scheduleSaveIdle() {
    const ric = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback : undefined
    if (ric) {
      saveIdle = ric(() => {
        saveIdle = undefined
        save()
      }, { timeout: 1500 })
    } else {
      save()
    }
  }
  function saveSoon(delayMs = 0) {
    if (delayMs > 0) {
      cancelSaveSoon()
      saveTimer = setTimeout(() => {
        saveTimer = undefined
        scheduleSaveIdle()
      }, delayMs)
      return
    }
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    if (saveFrame !== undefined) return
    const later = () => {
      saveFrame = undefined
      saveTimer = setTimeout(() => {
        saveTimer = undefined
        scheduleSaveIdle()
      }, 0)
    }
    if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && document.visibilityState === 'visible') saveFrame = requestAnimationFrame(later)
    else later()
  }
  function cancelSaveSoon() {
    if (saveFrame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(saveFrame)
    if (saveTimer !== undefined) clearTimeout(saveTimer)
    if (saveIdle !== undefined && typeof window !== 'undefined') {
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback
      if (cic) cic(saveIdle)
    }
    saveFrame = undefined
    saveTimer = undefined
    saveIdle = undefined
  }
  /** 還沒寫出的自動保存馬上寫（離開頁面、切到背景、讀檔前） */
  function saveNow() {
    if (saveTimer !== undefined || saveFrame !== undefined || saveIdle !== undefined) save()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', saveNow)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') saveNow()
    })
  }

  async function flushSave() {
    try {
      while (pendingWrite) {
        const data = pendingWrite
        pendingWrite = null
        try {
          await currentStore().write(data)
          if (data.narrations !== undefined) lastWrittenNarrationsJson = data.narrations
          if (data.usage !== undefined) lastWrittenUsageJson = data.usage
          saveWarning.value = null
        } catch (e) {
          lastWrittenNarrationsJson = null
          lastWrittenUsageJson = null
          saveWarning.value = `自動保存失敗（${saveFailure(e)}）：重新整理或關掉頁面會失去最近的進度。請先用「💾 存讀檔」匯出存檔，或刪掉用不到的存檔欄位與形象圖再繼續。`
        }
      }
    } finally {
      writing = null
    }
  }

  /** 等目前的自動保存寫完（測試與讀檔前用） */
  async function flushed(): Promise<void> {
    saveNow()
    while (writing) await writing
  }

  /** 執行引擎動作；錯誤訊息顯示在畫面上而不是丟出。 */
  /** onMap：移動類的動作做不到時（主人不讓你出門、奴隸不能出城……），提示顯示在地圖上，不跳出錯誤訊息 */
  /** fastWalk：大世界連續步行跨過普通平地格時，略過每格重複深複製整份世界與即時寫盤，改由防抖批次自動保存 */
  /** fastRoadStep：3D 大世界官道行軍時，若無戰鬥／阻塞事件／抵達，延後繁重的全界 NPC 人生、封存與重逢掃描至抵達或每 5 天一次 */
  function run<T>(fn: (s: GameState) => T, opts: { narrate?: boolean; onMap?: boolean; fastWalk?: boolean; fastRoadStep?: boolean; skipSnapshot?: boolean; keepError?: boolean; saveDelayMs?: number } = {}): T | undefined {
    if (!state.value) return undefined
    if (!opts.keepError) error.value = null
    // 動作中途出錯時還原成動作之前的狀態（不會留下改到一半的存檔）；連續平地步行只在沒有 turnStart 時拍一次快照；實時時鐘脈衝略過 2MB 深複製
    const takeSnapshot = !opts.skipSnapshot && (!opts.fastWalk || !turnStart)
    const before = takeSnapshot ? snapshotState(state.value) : null
    const beforeRelCount = before ? Object.keys(before.relationships ?? {}).length : Object.keys(state.value.relationships ?? {}).length
    const beforeDay = state.value.time.day
    const beforeHour = beforeDay * 24 + state.value.time.hour
    const beforeMin = beforeHour * 60 + (state.value.time.minute ?? 0)
    const beforeArea = state.value.position?.area
    const lastReport = state.value.reports.at(-1)?.report_id
    const hadRoad = !!state.value.road
    try {
      if (state.value.npcMovement) state.value.npcMovement = markRaw(toRaw(state.value.npcMovement))
      if (state.value.npcJourneys) state.value.npcJourneys = markRaw(toRaw(state.value.npcJourneys))
      const result = fn(state.value)
      if (state.value.npcMovement) state.value.npcMovement = markRaw(toRaw(state.value.npcMovement))
      if (state.value.npcJourneys) state.value.npcJourneys = markRaw(toRaw(state.value.npcJourneys))
      const curDay = state.value.time.day
      const curHour = curDay * 24 + state.value.time.hour
      const curMin = curHour * 60 + (state.value.time.minute ?? 0)
      const hasNewReport = state.value.reports.at(-1)?.report_id !== lastReport
      const arrivedFromRoad = hadRoad && !state.value.road
      const roadInterrupted = arrivedFromRoad
        || !!state.value.combat
        || !!state.value.side
        || !!state.value.roadEvent
        || !!state.value.pendingMasterEvent
        || !!state.value.parasiteEvent
        || !!state.value.pregnancyEvent
        || !!state.value.pendingBirth
        || !!state.value.pendingChildNaming
        || !!state.value.pendingBroodBirth
        || !!state.value.pendingDefeat
        || !!state.value.pendingMark
        || !!state.value.pendingCutscene
        || !!state.value.standoff
        || !!state.value.pendingAction
      if (opts.fastRoadStep && (lastRoadHeavySyncDay < 0 || beforeDay < lastRoadHeavySyncDay)) {
        lastRoadHeavySyncDay = beforeDay
      }
      const deferHeavyRoadMaintenance = !!opts.fastRoadStep
        && !roadInterrupted
        && !hasNewReport
        && (curDay - lastRoadHeavySyncDay < 5)
      // 純平地連續步行（未跨小時、無新報告、未進戰鬥、未換區）：略過全量劇情／期限／NPC 人生巡檢，把跨格開銷降到最低
      const lightWalkStep = !!opts.fastWalk && !state.value.combat && !hasNewReport && curHour === beforeHour && state.value.position?.area === beforeArea
      let lived: string[] = []
      if (!lightWalkStep) {
        if (!state.value.combat) story.startAutoStories(state.value)
        deadlines.expireDeadlines(state.value)
        const newlyReadyCommissions = commissions.syncCommissionPhysicalProgress(state.value)
        if (newlyReadyCommissions.length) {
          flash(`📌 臨時委託「${newlyReadyCommissions[0]!.title}」已滿足條件，可以回去向${newlyReadyCommissions[0]!.giverName}交付！`, 4200)
        }
        if (!deferHeavyRoadMaintenance) {
          lived = npcLife.tickNpcLife(state.value)
          story.forgetStoryWaits(state.value)
          newspaperActions.syncNewspaperBindingsStatus(state.value)
          syncWorldNewsBubblePool(state.value)
          if (archiveOldReports(state.value, useSettings().logKeepLimit(), narrations.value, usage.value) > 0) {
            markNarrationsDirty()
            markUsageDirty()
          }
          lastRoadHeavySyncDay = curDay
        }
      }
      stepTick.value++
      const rawAfter = toRaw(state.value)
      const areaMembershipChanged = population.consumeAreaMembershipChanged(rawAfter)
        || (rawAfter !== state.value && population.consumeAreaMembershipChanged(state.value))
      if ((!lightWalkStep && !deferHeavyRoadMaintenance) || areaMembershipChanged || (!state.value.road && Math.abs(curMin - lastHereSyncMin) >= 10)) {
        lastHereSyncMin = curMin
        hereTick.value++
      }
      if (before) recordTurn(before, lastReport)
      else if (firstNewReport(state.value, lastReport) && turnStart) recordTurn(turnStart, lastReport)
      const effectiveSaveDelay = (opts.fastRoadStep && (roadInterrupted || hasNewReport)) || arrivedFromRoad
        ? 400
        : (opts.saveDelayMs ?? (opts.fastWalk ? 2800 : 0))
      saveSoon(effectiveSaveDelay)
      const settings = useSettings()
      if (!lightWalkStep && !deferHeavyRoadMaintenance) {
        const latestIssue = state.value.worldNews?.issues.at(-1)
        if (latestIssue && (latestIssue.polishStatus === 'offline' || latestIssue.polishStatus === 'pending') && settings.ready('life')) {
          void polishNewspaperIssueWithAi(latestIssue.id)
        }
      }
      // 第一次產生關係的人：插圖設定開了自動畫時，排隊畫他的形象圖（已經有的不畫）
      const relKeys = Object.keys(state.value.relationships ?? {})
      if (relKeys.length > beforeRelCount) {
        const prevRels = before?.relationships
        const met = prevRels ? relKeys.filter((id) => !prevRels[id]) : relKeys
        if (met.length) usePortraits().autoPortraits(state.value, met)
      }
      // 近況交給 AI 寫：純平地步行與官道行軍略過重逢全掃，避免每秒多次遍歷全體 NPC
      if (settings.npcLife && settings.npcLifeAi === 'roll' && lived.length) void polishNews(lived)
      else if (!lightWalkStep && !deferHeavyRoadMaintenance && settings.npcLife && settings.npcLifeAi === 'reunion') polishReunions()
      const directReport = isReport(result) ? result : hasReport(result) ? result.report : undefined
      // 若這一步剛好結束旅途（含透過事件改道觸發 finishJourney），改以剛剛結算的整趟旅行總報告統一發給 AI 寫正文
      let arrivedTravelReport: Report | undefined
      if (hadRoad && !state.value.road) {
        const lastIdx = lastReport ? state.value.reports.findIndex((r) => r.report_id === lastReport) : -1
        const added = lastIdx >= 0 ? state.value.reports.slice(lastIdx + 1) : state.value.reports
        arrivedTravelReport = [...added].reverse().find((r) => r.kind === 'travel' && r.outcome.result === 'arrived')
      }
      const report =
        directReport?.kind === 'travel' && directReport.outcome.result === 'arrived'
          ? directReport
          : arrivedTravelReport ?? directReport
      // 旁邊的人在做什麼：交給敘事當背景（不用 AI，見 activities.ts）
      if (report) noteBystanders(state.value, report)
      // 自動存檔：長休、抵達目的地
      if (report?.kind === 'rest' && report.outcome.tags?.includes('長休')) void autoSave('長休')
      if (report?.kind === 'travel' && report.outcome.result === 'arrived') void autoSave('抵達')
      // 旅途中遭遇的事件、戰鬥、分步趕路與探索先全部收進旅途紀事懸浮框，暫不逐一呼叫 AI 阻塞行進，待旅行結束抵達（state.road 已清除）時統一彙整交給 AI 寫正文
      const isInteractiveDefeat = report?.narration?.mode === 'defeat_cliffhanger' || report?.narration?.mode === 'defeat_event'
      const deferForJourneyEnd = !!state.value.road && !isInteractiveDefeat
      const inDungeonStory = !!state.value.dungeonStory && state.value.dungeonStory.id === state.value.location && !state.value.road && !state.value.side && !state.value.special
      if (opts.narrate !== false && report && !deferForJourneyEnd && !inDungeonStory && settings.autoNarrates(report) && settings.ready(settings.narrationFeature(report))) {
        void narrate(report)
      } else if (opts.narrate !== false && report) {
        // 不寫經過的親密場景：照報告記下性經歷（寫經過的，寫完之後才記）
        void recordSex(report)
      }
      return result
    } catch (e) {
      if (before) state.value = before
      // 程式本身的錯（不是規則擋下來的）：細節附上版本、在哪裡與出錯的位置，方便玩家整段回報
      if (e instanceof Error && isProgramError(e)) {
        console.error(e)
        error.value = programErrorText(e, { version: __APP_VERSION__, doing: '遊戲動作', where: bugWhere(before ?? state.value) })
        return undefined
      }
      const msg = e instanceof Error ? e.message : String(e)
      if (opts.onMap) blockedOnMap(msg)
      else error.value = msg
      return undefined
    }
  }

  /** 程式錯誤回報用：當時在哪裡（地點・區域 key 座標；戰鬥中另外寫） */
  function bugWhere(s: GameState | null | undefined): string | undefined {
    if (!s) return undefined
    try {
      const p = s.position
      const area = p ? grid.getArea(s, p.area) : undefined
      const cell = area && p ? area.cells[p.y * area.width + p.x]?.kind : undefined
      return [s.location, area ? `${area.name}（${area.key}，${area.kind}）` : p?.area, p ? `${p.x},${p.y}${cell ? ` ${cell}` : ''}` : '', s.combat ? '戰鬥中' : '']
        .filter(Boolean).join('・')
    } catch {
      return s.location
    }
  }

  // ---- 回退（undo.ts）：最近 UNDO_STEPS 輪開始前的狀態，只放在記憶體 ----
  let undoStack: UndoStep[] = []
  /** 進行中這一輪開始前的狀態（產生日誌時記進 undoStack） */
  let turnStart: GameState | null = null
  /** 畫面用：可以回退到哪幾則日誌之前（舊的在前） */
  const undoReports = ref<string[]>([])
  /** 剛回退掉的是主動行動：可以用同樣的行動重擲 */
  const redoInput = ref<actions.ActionInput | null>(null)

  function syncUndo() {
    undoReports.value = undoStack.map((u) => u.report)
  }

  function clearUndo() {
    undoStack = []
    turnStart = null
    redoInput.value = null
    syncUndo()
  }

  /** 動作成功之後：記下這一輪開始前的狀態；產生了新的日誌就算一輪 */
  function recordTurn(before: GameState, lastReport: string | undefined) {
    if (!turnStart || !midTurn(before)) turnStart = before
    const report = firstNewReport(state.value!, lastReport)
    if (!report) return
    undoStack.push({ state: turnStart, report, ...(before.pendingAction ? { redo: actionInputOf(before.pendingAction) } : {}) })
    if (undoStack.length > UNDO_STEPS) undoStack.shift()
    turnStart = null
    redoInput.value = null
    syncUndo()
  }

  /** 回退：撤銷到 report 那一則日誌之前（不給時撤銷最近一輪）。被撤銷的日誌的敘事一起刪掉，token 用量算在「其他」 */
  function undo(report?: string): boolean {
    const s = state.value
    if (!s || judging.value || !undoStack.length) return false
    const i = report ? undoStack.findIndex((u) => u.report === report) : undoStack.length - 1
    if (i < 0) return false
    const step = undoStack[i]!
    const steps = undoStack.length - i
    undoStack = undoStack.slice(0, i)
    turnStart = null
    const { state: restored, removed } = restoreTurn(toRaw(s), step.state)
    for (const id of removed) {
      controllers.get(id)?.abort()
      if (id in narrations.value) {
        delete narrations.value[id]
        markNarrationsDirty()
      }
      const u = usage.value[id]
      if (u) {
        mergeUsage((usage.value[OTHER_USAGE] ??= { input: 0, output: 0, calls: 0 }), u)
        delete usage.value[id]
        markUsageDirty()
      }
    }
    if (restored.npcMovement) restored.npcMovement = markRaw(toRaw(restored.npcMovement))
    if (restored.npcJourneys) restored.npcJourneys = markRaw(toRaw(restored.npcJourneys))
    state.value = restored
    sessionRev.value++
    error.value = null
    redoInput.value = step.redo ?? null
    syncUndo()
    save()
    flash(`↶ 已回退 ${steps} 步`)
    return true
  }

  /** 回退之後用同樣的行動重擲 */
  async function redo() {
    const input = redoInput.value
    if (!input) return
    redoInput.value = null
    await perform(input)
  }

  // ---- NPC 自己的日子（npcLife.ts）：近況交給 AI 寫 ----
  const polishing = new Set<string>()

  /**
   * 請 AI 把這些人還沒寫的近況寫成一段（失敗時保留規則寫的短句）。
   * 帶成人向私生活的人另外一批，交給「性經歷記錄」的來源（要願意處理成人內容）
   */
  async function polishNews(ids: string[]) {
    const s = state.value
    if (!s) return
    const items = ids.filter((id) => !polishing.has(id))
      .map((id) => ({ id, news: npcLife.newsOf(s, id).filter((n) => !n.story) }))
      .filter((x) => x.news.length)
    const adult = items.filter((x) => x.news.some((n) => n.adult))
    const plain = items.filter((x) => !adult.includes(x))
    await Promise.all([polishBatch(plain, 'life'), polishBatch(adult, 'sexlog')])
  }

  async function polishBatch(items: { id: string; news: NpcNews[] }[], feature: 'life' | 'sexlog') {
    const s = state.value
    const settings = useSettings()
    if (!s || !items.length || !settings.ready(feature)) return
    const built = buildNewsPrompt(s, items, feature === 'sexlog')
    if (!built) return
    // 近況是給玩家看的正文：輸出簡體時整份提示詞轉成簡體（和敘事一樣，docs/I18N.md 第 4 節）
    const prompt = settings.language === 'zh-Hans' ? { system: toSimplifiedText(built.system), user: toSimplifiedText(built.user) } : built
    for (const x of items) polishing.add(x.id)
    const src = settings.sourceFor(feature)
    try {
      const { completeText } = await import('@/narrator/providers')
      const raw = extractJson(await completeText(src.provider, src.config, prompt, undefined, (u) => addUsage(OTHER_USAGE, u, originOf(feature, src)))) as { news?: { id: string; day: number; story: string }[] }
      // 等 AI 的時候讀了別的檔：不要寫進去
      if (state.value !== s) return
      npcLife.applyNewsStories(s, Array.isArray(raw.news) ? raw.news : [])
      save()
    } catch (e) {
      const { summary, detail } = splitError(e instanceof Error ? e.message : String(e))
      error.value = joinError(`AI 寫 NPC 近況失敗，先用簡短的近況：${summary}`, detail)
    } finally {
      for (const x of items) polishing.delete(x.id)
    }
  }

  // ---- 性經歷（成人向，sexRecord.ts）：親密場景之後另外請 AI 記下 ----
  const recordingSex = ref(new Set<string>())
  const checkingRomance = new Set<string>()

  /**
   * 正文寫出後交給 AI 判斷是否有角色在本次劇情／事件中正式表白成為戀人；
   * 若判定已成為戀人，立刻透過 promoteNpcToLover 正式調整個人關係並跳出提示。
   */
  async function checkNarrativeRomance(report: Report, narrativeText: string) {
    const s = state.value
    if (!s || !narrativeText.trim() || checkingRomance.has(report.report_id)) return
    // 先確保任何剛達成的故事戀人旗標已經落盤（避免重複送 AI）
    const flagPromoted = storyRomance.syncStoryLoversFromFlags(s)
    if (flagPromoted.length) {
      for (const p of flagPromoted) bondWeb.confirmRomanceBond(s, p.id, false)
      save()
      for (const p of flagPromoted) flash(p.banner, 5000)
    }
    const candidates = storyRomance.romanceCheckCandidates(s, report, narrativeText)
    if (!candidates.length) return
    const settings = useSettings()
    const feature: AiFeature | null = settings.ready('judge') ? 'judge' : settings.ready('narration') ? 'narration' : null
    if (!feature) return

    checkingRomance.add(report.report_id)
    const src = settings.sourceFor(feature)
    const controller = new AbortController()
    const idleMs = judgeTimeout(settings.judgeTimeoutMin) * 60_000
    let idle: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(idle)
      if (idleMs) idle = setTimeout(() => controller.abort(), idleMs)
    }
    try {
      const [{ buildRomanceCheckPrompt, parseRomanceCheckResponse }, { completeText }] = await Promise.all([
        import('@/narrator/romanceJudge'),
        import('@/narrator/providers'),
      ])
      const built = buildRomanceCheckPrompt(s, report, narrativeText, candidates)
      const prompt = settings.language === 'zh-Hans'
        ? { system: toSimplifiedText(built.system), user: toSimplifiedText(built.user) }
        : built
      alive()
      const raw = await completeText(
        src.provider,
        src.config,
        prompt,
        controller.signal,
        (u) => addUsage(report.report_id, u, originOf(feature, src)),
        alive,
        alive,
      )
      clearTimeout(idle)
      if (state.value !== s) return
      const matches = parseRomanceCheckResponse(raw, candidates)
      const banners: string[] = []
      for (const m of matches) {
        const res = storyRomance.promoteNpcToLover(s, m.id, {
          toPlayer: m.toPlayer,
          reason: m.reason,
          source: 'ai',
        })
        if (res.changed) {
          bondWeb.confirmRomanceBond(s, m.id, false)
          if (res.banner) banners.push(res.banner)
        }
      }
      if (banners.length) {
        save()
        flash(`${banners.join(' ')}（個人關係已更新為戀人）`, 5500)
      }
    } catch {
      // 戀人判定為背景增強，連線失敗時不打斷玩家正常遊玩
    } finally {
      clearTimeout(idle)
      checkingRomance.delete(report.report_id)
    }
  }

  /**
   * 請「性經歷記錄」的模型讀這則親密場景（報告與寫好的經過），記下誰和誰做了什麼。
   * 自動：設定開啟、來源設定好、這則還沒記過時才送；manual：玩家在日誌上按的（不看開關，記過的不再記）
   */
  async function recordSex(report: Report, narrative?: string, opts: { manual?: boolean; rerecord?: boolean } = {}) {
    const s = state.value
    const settings = useSettings()
    // 重新記錄（手動）：記過、有帳本的日誌，依現在的正文重記，取代這則之前記下的（sexRecord.ts 的 undoSexRecord）
    const rerecord = !!opts.rerecord && !!opts.manual && !!s && sexRecord.canRerecord(s, report.report_id)
    // 自動：只記親密場景（判定或寫手標出的）；手動：玩家在任何日誌上按都送（規則判定、沒標到的漏網之魚）
    if (!s || (!opts.manual && !sexRecord.intimateReport(report)) || (sexRecord.sexLogged(s, report.report_id) && !rerecord) || recordingSex.value.has(report.report_id)) return
    if (!settings.sexRecords || !settings.ready('sexlog') || (!opts.manual && !settings.sexRecordAi)) return
    const text = narrative ?? narrations.value[report.report_id]?.text ?? ''
    const { buildSexLogPrompt } = await import('@/narrator/sexLog')
    const built = buildSexLogPrompt(s, report, text)
    if (!built) return
    // 記錄的文字給玩家看：輸出簡體時整份提示詞轉成簡體（和 NPC 近況一樣）
    const prompt = settings.language === 'zh-Hans' ? { system: toSimplifiedText(built.prompt.system), user: toSimplifiedText(built.prompt.user) } : built.prompt
    recordingSex.value.add(report.report_id)
    const src = settings.sourceFor('sexlog')
    // 和 AI 判定共用「AI 判定逾時」：太久沒有任何回應就放棄（每收到一段文字或思考重新計時），按鈕才不會一直停用
    const controller = new AbortController()
    const idleMs = judgeTimeout(settings.judgeTimeoutMin) * 60_000
    let timedOut = false
    let idle: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(idle)
      if (idleMs) idle = setTimeout(() => { timedOut = true; controller.abort() }, idleMs)
    }
    try {
      const { completeText } = await import('@/narrator/providers')
      alive()
      const raw = extractJson(await completeText(src.provider, src.config, prompt, controller.signal, (u) => addUsage(report.report_id, u, originOf('sexlog', src)), alive, alive)) as { records?: unknown }
      clearTimeout(idle)
      // 等 AI 的時候讀了別的檔、或回退掉這則日誌：不要寫進去
      if (state.value !== s || !s.reports.some((r) => r.report_id === report.report_id)) return
      if (rerecord ? !sexRecord.canRerecord(s, report.report_id) : sexRecord.sexLogged(s, report.report_id)) return
      // 重新記錄：AI 回來了才把這則之前記下的扣掉（失敗時舊的記錄不動），受孕不重擲
      // 其他日誌也有的經驗（處子、記住的對象）不扣，改算在那則；那幾則的粉紅色記錄跟著換
      const touched = new Set(rerecord ? sexRecord.undoSexRecord(s, report.report_id) : [])
      const updated = sexRecord.applySexUpdates(s, raw.records, { report, candidates: built.candidates, ...(rerecord ? { noConceive: true } : {}) })
      if (rerecord) for (const id of sexRecord.reclaimFirst(s, report.report_id)) touched.add(id)
      sexRecord.markSexLogged(s, report.report_id, settings.logKeepLimit())
      // 記在日誌上（日誌卡的粉紅色記錄；重新記錄時換掉）
      for (const id of [report.report_id, ...touched]) {
        const target = s.reports.find((r) => r.report_id === id)
        if (target && s.sexLedger?.[id]) target.sex_log = sexRecord.sexRecordLines(s, s.sexLedger[id]!)
      }
      save()
      // 每個人這次加了什麼：字比較多，停久一點
      if (updated.length) flash(sexRecord.sexRecordToast(s, s.sexLedger?.[report.report_id] ?? [], rerecord), 5000)
      else if (rerecord) flash('📒 重新記錄：這段經過沒有需要記下的性經歷（已拿掉這則之前的記錄）')
      else if (opts.manual) flash('📒 這段經過沒有需要記下的性經歷')
    } catch (e) {
      error.value = timedOut
        ? `AI 記下性經歷逾時：${judgeTimeout(settings.judgeTimeoutMin)} 分鐘沒有回應（可以在日誌上再按一次心形；逾時在設定的「AI 判定逾時」調）`
        : `AI 記下性經歷失敗：${e instanceof Error ? e.message : String(e)}（可以在日誌上再按一次）`
    } finally {
      clearTimeout(idle)
      recordingSex.value.delete(report.report_id)
    }
  }

  /** 玩家改性經歷（角色詳情）；null 是回到初始值 */
  function editSexRecord(id: string, patch: Parameters<typeof sexRecord.editSexRecord>[2]) {
    if (!state.value) return
    sexRecord.editSexRecord(state.value, id, patch)
    save()
  }

  /** 這次重逢已經請 AI 寫過的人（失敗或漏寫也不再送）：離開身邊之後再見面才會再寫 */
  const reunited = new Set<string>()

  /** 重逢時才寫：身邊（含隊上）有還沒寫近況的人，同一個人這次重逢只送一次 */
  function polishReunions() {
    const s = state.value
    if (!s?.npcLife) return
    const near = new Set([...s.party.map((m) => m.id), ...population.nearbyPeople(toRaw(s)).map((p) => p.rec.id)])
    for (const id of reunited) if (!near.has(id)) reunited.delete(id)
    if (!Object.values(s.npcLife.news).some((list) => list.some((n) => !n.story))) return
    const ids = Object.keys(s.npcLife.news).filter((id) => near.has(id) && !reunited.has(id) && npcLife.newsOf(s, id).some((n) => !n.story))
    for (const id of ids) reunited.add(id)
    if (ids.length) void polishNews(ids)
  }

  function safeDeepClone<T>(value: T): T {
    try {
      return structuredClone(value)
    } catch {
      return JSON.parse(JSON.stringify(value)) as T
    }
  }

  /** 動作前的一份複本：剝離可重建的 npcMovement.pathCache，並對未觸及的 40+ 離屏區塊共用唯讀參照，只深複製目前所在與官道區塊 */
  function snapshotState(s: GameState): GameState {
    // 日誌與封存只會在動作中加在後面（不改舊的），複製陣列就夠了
    const raw = toRaw(s)
    const { reports, logArchive, areas, npcMovement, ...rest } = raw
    const copy = safeDeepClone(rest) as GameState
    copy.reports = [...reports]
    if (logArchive) copy.logArchive = [...logArchive]
    if (npcMovement) {
      const cleanMovement: Record<string, unknown> = {}
      for (const [id, m] of Object.entries(toRaw(npcMovement))) {
        const rm = toRaw(m)
        if (rm && typeof rm === 'object' && 'pathCache' in rm && rm.pathCache !== undefined) {
          const { pathCache: _drop, ...mRest } = rm
          cleanMovement[id] = mRest
        } else {
          cleanMovement[id] = rm
        }
      }
      copy.npcMovement = markRaw(safeDeepClone(cleanMovement) as NonNullable<GameState['npcMovement']>)
    }
    if (copy.npcJourneys) copy.npcJourneys = markRaw(copy.npcJourneys)
    if (areas) {
      const rawAreas = toRaw(areas)
      const clonedAreas: NonNullable<GameState['areas']> = {}
      const hotKeys = new Set<string>()
      if (raw.position?.area) hotKeys.add(raw.position.area)
      if (raw.side?.back?.area) hotKeys.add(raw.side.back.area)
      if ('road' in rawAreas) hotKeys.add('road')
      for (const [k, areaVal] of Object.entries(rawAreas)) {
        const rawArea = toRaw(areaVal)
        clonedAreas[k] = hotKeys.has(k) ? safeDeepClone(rawArea) : rawArea
      }
      copy.areas = clonedAreas
    }
    return copy
  }

  type MoveOpts = { fastWalk?: boolean; fastRoadStep?: boolean; saveDelayMs?: number }

  /** 走一格（方向鍵、點旁邊的格子、點遠處時一格一格走）。撞牆不算錯誤：地圖上輕輕晃一下就好；規則不讓走的也一樣 */
  function move(dx: number, dy: number, opts?: MoveOpts) {
    const blocked = state.value && !state.value.combat ? grid.blockedMove(state.value, dx, dy) : null
    if (blocked) {
      blockedOnMap(blocked)
      return undefined
    }
    const fastRoadStep = !!opts?.fastRoadStep
    const fastWalk = fastRoadStep || !!opts?.fastWalk
    return run((s) => afterMove(s, grid.move(s, dx, dy)), {
      onMap: true,
      ...(fastWalk ? { fastWalk: true } : {}),
      ...(fastRoadStep ? { fastRoadStep: true, skipSnapshot: true } : {}),
      ...(opts?.saveDelayMs !== undefined ? { saveDelayMs: opts.saveDelayMs } : fastRoadStep ? { saveDelayMs: 5500 } : {}),
    })
  }

  // ---- 點地圖上的格子走過去（grid.pathTo）：一格一格走（和方向鍵一樣的規則），路上有事就停 ----
  /** 正在走去的格子（地圖標出來） */
  const walkTarget = ref<{ x: number; y: number } | null>(null)
  let walkTimer: ReturnType<typeof setTimeout> | undefined
  /** 每一步的間隔：和地圖上角色滑過一格的動畫差不多 */
  const WALK_STEP_MS = 140

  function stopWalk() {
    clearTimeout(walkTimer)
    walkTimer = undefined
    walkTarget.value = null
  }

  /** 走完這一步之後有要先處理的事（戰鬥、事件、等待判定、擋路的任務點……）：停下來（供離散自動尋路 walkTo 與旅途 road 使用） */
  function mustStop(s: GameState, people?: population.PresentNpc[]): boolean {
    if (s.combat || s.standoff || s.pendingAction || s.pendingDefeat || s.pendingMark || s.pendingMasterEvent || s.townEvent || s.roadEvent || s.dungeonEvent || s.parasiteEvent || s.leadEvent || s.trapLure || s.pendingBirth || s.pendingChildNaming || s.pendingBroodBirth || s.pregnancyEvent || s.pendingCutscene) return true
    return !!story.blockingNode(s, people)
  }

  /** 連續自由移動（3D 街道／室內外跨門／2.5D 地圖）專用阻斷判定：城鎮與室內外遇到任務 NPC 重疊時絕不鎖死移動操控，僅在彈出式事件、戰鬥或跨城旅途 road 阻塞節點時暫停 */
  function mustStopFreeMove(s: GameState, people?: population.PresentNpc[]): boolean {
    if (s.combat || s.standoff || s.pendingAction || s.pendingDefeat || s.pendingMark || s.pendingMasterEvent || s.townEvent || s.roadEvent || s.dungeonEvent || s.parasiteEvent || s.leadEvent || s.trapLure || s.pendingBirth || s.pendingChildNaming || s.pendingBroodBirth || s.pregnancyEvent || s.pendingCutscene) return true
    return Boolean(s.road && story.blockingNode(s, people))
  }

  /** 快取版自由移動檢查：隨 stepTick / state 變動重算，避免 60fps 幀循環每幀全量掃描劇情與 NPC；城鎮／地下城步行時絕不觸發 hereBase 重算 */
  const freeMoveAllowed = computed(() => {
    const s = state.value
    if (!s) return false
    void stepTick.value
    if (s.road) void hereTick.value
    return !mustStopFreeMove(s, s.road ? here.value : undefined)
  })

  const NON_PLAIN_WALK_KINDS = new Set<string>([
    'link', 'trap', 'chest', 'boss', 'exit', 'stairs_up', 'stairs_down', 'encounter', 'event',
  ])

  function isPlainWalkCell(targetCell: grid.Cell | undefined): boolean {
    if (!targetCell) return false
    return !NON_PLAIN_WALK_KINDS.has(targetCell.kind)
      && !targetCell.link
      && !targetCell.storyNode
      && !targetCell.event
      && !targetCell.questId
      && !targetCell.intel
      && !targetCell.home
  }

  /** 大世界連續自由移動跨越底層邏輯格時同步狀態、時間、迷霧與遭遇／事件觸發；回傳 true 表示觸發事件需立刻停步 */
  // Recovery is not a walking step: it must not consume stamina or roll a street encounter.
  function resetVillagePosition() {
    const s = state.value
    if (!s || mustStopFreeMove(s, s.road ? here.value : undefined)) return
    const a = grid.currentArea(s)
    const bossGround = a.key.startsWith('sm/') && worldBossByMap(a.key.slice(3))
    const entry = bossGround && specialMapOfKey(a.key)?.entry
    if (!bossGround && a.kind !== 'wild' && !['novice_village','rivervale','soriel','dawnlight','rhineburg'].includes(s.location)) return
    const i = entry && grid.walkable(grid.cellAt(a, entry.x, entry.y))
      ? entry.y * a.width + entry.x
      : bossGround ? a.cells.findIndex(c => c.kind === 'exit' || c.kind === 'link')
      : a.cells.findIndex(c => a.kind === 'wild' ? c.kind === 'exit' : a.key.startsWith('rhineburg/') && a.key!=='rhineburg/gate' ? c.kind==='link' && (a.indoor ? c.dir!=='up' : !c.bldg) : a.key==='dawnlight/palace' ? c.kind==='link' : a.key==='sm/sm_idol_backstage' ? c.kind==='exit' : a.key.startsWith('soriel/') && !a.indoor && a.key!=='soriel/pilgrim' ? c.link?.area==='soriel/pilgrim' : a.key==='rivervale/upper' ? c.link?.area==='rivervale/bank' : c.kind===(a.indoor?'link':'gate'))
    if (i < 0) return
    stopWalk()
    run(st => grid.placeAt(st, a, i % a.width, Math.floor(i / a.width)), { onMap: true, fastWalk: true })
    return s.position
  }

  function syncFreeCell(nx: number, ny: number, distUnits = 1): boolean {
    const s = state.value
    if (!s || mustStopFreeMove(s, s.road ? here.value : undefined)) return true
    const curArea = grid.currentArea(s)
    const targetCell = grid.cellAt(curArea, nx, ny)
    const isPlainStep = isPlainWalkCell(targetCell)
    const r = run((st) => afterMove(st, grid.stepFreeCell(st, nx, ny, distUnits)), { onMap: true, fastWalk: isPlainStep })
    const after = state.value
    return !r || !!r.combat || !!r.report || !after || mustStopFreeMove(after, after.road ? here.value : undefined)
  }

  /** 查詢地下城目標格周邊聚集的其他怪物格（用於戰前提示突襲或正面開戰） */
  function inspectDungeonCluster(cellX: number, cellY: number) {
    const s = state.value
    if (!s) return []
    return grid.nearbyDungeonEncounterCells(s, cellX, cellY)
  }

  /** 戰前查詢是否滿足等級碾壓條件（我方最高等級高於敵方最高等級 ≥ 5 級，Boss 除外） */
  function inspectPreCombatCrush(cellX: number, cellY: number, extraCells?: { x: number; y: number }[]) {
    const s = state.value
    if (!s) return { canCrush: false, partyMax: 0, enemyMax: 0, diff: 0, isBoss: false, targetName: '', totalCount: 0 }
    return grid.preCombatCrushInfo(s, cellX, cellY, extraCells)
  }

  /** 戰前直接碾壓怪物：不進入戰鬥介面，直接拿取完整經驗／金幣／戰利品並清場 */
  function crushLiveMonster(
    cellX: number,
    cellY: number,
    allies?: string[],
    support?: boolean,
    opts?: { mode?: 'ambush' | 'direct'; extraCells?: { x: number; y: number }[] },
  ): boolean {
    const s = state.value
    if (!s || mustStop(s)) return false
    const r = run(
      (st) => afterMove(st, grid.crushCellEncounter(st, cellX, cellY, { allies, support, ...opts })),
      { onMap: true },
    )
    return !!r?.report
  }

  /** 玩家主動接觸或點擊地圖上的活體怪物卡牌／支援標籤時開戰 */
  function engageLiveMonster(
    cellX: number,
    cellY: number,
    allies?: string[],
    support?: boolean,
    opts?: { mode?: 'ambush' | 'direct'; extraCells?: { x: number; y: number }[] },
  ): boolean {
    const s = state.value
    if (!s || mustStop(s)) return false
    const r = run(
      (st) => {
        const res = grid.engageCellEncounter(st, cellX, cellY, { allies, support, ...opts })
        if (res.blocked) blockedOnMap(res.blocked)
        return afterMove(st, res)
      },
      { onMap: true },
    )
    return !!r?.combat
  }

  /** 全局大世界即時時鐘暫停旗標（空白鍵／時鐘旁按鈕切換，或展開「身邊的人」等互動面板時自動加鎖；暫停後時鐘與所有角色／NPC／怪物皆凍結不動） */
  const manualWorldPaused = ref(false)
  const worldPauseLocks = ref<string[]>([])
  const worldPaused = computed(() => manualWorldPaused.value || worldPauseLocks.value.length > 0)
  function setWorldPaused(paused: boolean) {
    manualWorldPaused.value = paused
    if (paused) stopWalk()
    else if (worldPauseLocks.value.length) worldPauseLocks.value = []
  }
  function toggleWorldPause(): boolean {
    setWorldPaused(!worldPaused.value)
    return worldPaused.value
  }
  function acquireWorldPause(token: string) {
    if (!worldPauseLocks.value.includes(token)) {
      worldPauseLocks.value = [...worldPauseLocks.value, token]
    }
    stopWalk()
  }
  function releaseWorldPause(token: string) {
    if (worldPauseLocks.value.includes(token)) {
      worldPauseLocks.value = worldPauseLocks.value.filter((t) => t !== token)
    }
  }

  /** 地圖選中／對話中的 NPC（選中後 NPC 停步面向主角，頭頂顯示名字＋「對話」氣泡；點擊氣泡展開頂部魔獸3鐵鏈垂降行動框） */
  const focusedNpcId = ref<string | null>(null)
  const dialogueNpcId = ref<string | null>(null)
  const activeDebate = ref<debate.DebateSession | null>(null)
  const debateLoading = ref(false)
  const debateLoadingMeta = ref<DebateLoadingMeta | null>(null)
  const debateInterjecting = ref(false)
  const debateDeckDialogOpen = ref(false)
  const nobilityPanelOpen = ref(false)
  const subclassDialogMemberId = ref<string | null>(null)
  const newspaperModalOpen = ref(false)
  const newspaperTargetIssueId = ref<string | null>(null)
  const pendingWorldMapFocusLoc = ref<string | null>(null)
  const polishingNewspaperIds = new Set<string>()
  const unreadNewspaperCount = computed(() => {
    void stepTick.value
    const issues = state.value?.worldNews?.issues
    if (!issues?.length) return 0
    return issues.filter((i) => !i.read).length
  })
  const debatePlayerBubble = ref<string | null>(null)
  const debateEnemyBubble = ref<string | null>(null)
  /** 從功能性建築駐守 NPC 對話面板點進場所服務時指定的設施格型（避免玩家離建築 1~2 格時場所面板只顯示空地） */
  const focusedFacilityKind = ref<grid.CellKind | null>(null)
  const lifeSkillsDialogOpen = ref(false)
  const campDiceRequest = ref<{ seq: number; opponentId: string | null } | null>(null)
  const campRosterDialogOpen = ref(false)
  const lifeSkillsDialogTab = ref<'skills' | 'cooking' | 'fishing'>('skills')
  const cookingMinigameOpen = ref(false)
  const smithingMinigameOpen = ref(false)
  const smithingMinigamePreset = ref<{
    mode?: 'real' | 'practice'
    crafterId?: string
    base?: string
    material?: string
    aux?: { name: string; qty: number }[]
    opts?: craft.CraftOptions
    wish?: string
    autoStart?: boolean
  } | null>(null)
  // 讀檔、換城或切換區塊時自動為聚落所有功能性建築補齊駐守商人並校準職業與禁離城狀態（相容舊存檔，絕不新造人）
  const reconciledTradeStates = new WeakSet<GameState>()
  watch(
    () => [state.value?.location, state.value?.position?.area] as const,
    () => {
      const s = state.value
      if (!s) return
      syncWorldNewsBubblePool(s)
      if (!reconciledTradeStates.has(s) && s.npcs && Object.keys(s.npcs).length > 0) {
        reconciledTradeStates.add(s)
        try {
          trade.prebuildTradeStaff(s)
        } catch {
          // 略過未就緒存檔
        }
      }
      try {
        const curArea = grid.currentArea(s)
        if (curArea.kind === 'settlement' || curArea.indoor) trade.ensureAreaKeepers(s, curArea)
      } catch {
        // 區域尚未初始化時忽略
      }
    },
    { immediate: true },
  )
  /** 左側查找器發給大地圖的指令：pan=把鏡頭直接移到該 NPC 所在處；walk=用大世界自由連續步行正常走過去 */
  let npcMapCmdSeq = 0
  const npcMapCommand = ref<{ kind: 'pan' | 'walk'; npcId: string; seq: number } | null>(null)
  function panCameraToNpc(id: string) {
    npcMapCommand.value = { kind: 'pan', npcId: id, seq: ++npcMapCmdSeq }
  }
  function walkSmoothToNpc(id: string) {
    activeAutoRoute.value = null
    npcMapCommand.value = { kind: 'walk', npcId: id, seq: ++npcMapCmdSeq }
  }
  /** 左側查找器發給大地圖的建築導航指令：pan=把鏡頭移到建築位置；walk=平滑步行自動尋路（支援同城跨門／跨區塊連續步行） */
  let placeMapCmdSeq = 0
  const placeMapCommand = ref<{
    kind: 'pan' | 'walk'
    label: string
    x: number
    y: number
    route?: BuildingRouteStep[]
    seq: number
  } | null>(null)
  const activeAutoRoute = ref<{
    label: string
    steps: BuildingRouteStep[]
    index: number
  } | null>(null)
  function panCameraToSpot(x: number, y: number, label: string) {
    placeMapCommand.value = { kind: 'pan', label, x, y, seq: ++placeMapCmdSeq }
  }
  function walkSmoothToBuilding(label: string, route: BuildingRouteStep[]) {
    if (!route.length) return
    const first = route[0]!
    activeAutoRoute.value = { label, steps: route.map((s) => ({ ...s })), index: 0 }
    placeMapCommand.value = { kind: 'walk', label, x: first.x, y: first.y, route: route.map((s) => ({ ...s })), seq: ++placeMapCmdSeq }
  }
  function cancelAutoRoute() {
    if (activeAutoRoute.value) activeAutoRoute.value = null
  }
  function focusNpc(id: string | null) {
    if (id !== dialogueNpcId.value) dialogueNpcId.value = null
    focusedNpcId.value = id
  }
  function openNpcDialogue(id: string) {
    focusedNpcId.value = id
    dialogueNpcId.value = id
    if (state.value) population.setActiveDialogueNpc(toRaw(state.value), id)
    void flavorRoster({ reason: 'focus', targetId: id })
  }
  function closeNpcDialogue(keepFocus = false) {
    dialogueNpcId.value = null
    if (state.value) population.setActiveDialogueNpc(toRaw(state.value), null)
    if (!keepFocus) {
      focusedNpcId.value = null
      if (state.value) population.clearLiveNpcCells(toRaw(state.value))
    }
  }
  /** 對話／選中時把大世界 NPC 當前停步的浮點座標對齊回權威位置與即時互動格，確保面對面聊天／送禮／雇用 100% 通過距離判定；
   * 同時涵蓋小隊隊員、固定格 NPC、暫駐／野外訪客等沒有 npcMovement 的角色；
   * 僅對齊嚴格可通行的 position（不覆寫 target、不強設 status='arrived'），防止夜間室內誤觸發秒睡蒸發或貼牆卡死 blocked。 */
  function pinNpcPosition(id: string, areaKey: string, fx: number, fy: number, withinTalkRange = false) {
    const s = state.value
    if (!s) return
    let safeX = fx
    let safeY = fy
    let area: grid.Area | undefined
    try {
      area = grid.getArea(s, areaKey)
      const safe = nearestWalkablePoint(area, { x: fx, y: fy }, ACTOR_RADIUS)
      safeX = safe.x
      safeY = safe.y
    } catch {
      return
    }
    const mv = s.npcMovement?.[id]
    if (mv && mv.position.area === areaKey) {
      mv.position = { area: areaKey, x: safeX, y: safeY }
      mv.pathCache = undefined
    }
    let gx = Math.max(0, Math.min(area.width - 1, Math.floor(safeX)))
    let gy = Math.max(0, Math.min(area.height - 1, Math.floor(safeY)))
    // 若畫面上玩家已實際走到面對面互動距離內，消除浮點取整造成 2.1 格變 3 格的邊界錯位
    if (withinTalkRange && s.position?.area === areaKey) {
      const px = s.position.x
      const py = s.position.y
      if (Math.abs(gx - px) > population.TALK_RANGE) {
        gx = px + Math.sign(gx - px) * population.TALK_RANGE
      }
      if (Math.abs(gy - py) > population.TALK_RANGE) {
        gy = py + Math.sign(gy - py) * population.TALK_RANGE
      }
      gx = Math.max(0, Math.min(area.width - 1, gx))
      gy = Math.max(0, Math.min(area.height - 1, gy))
    }
    population.setLiveNpcCell(toRaw(s), id, areaKey, gx, gy)
    hereTick.value++
  }
  watch(() => [state.value?.position?.area, !!state.value?.combat] as const, ([nextArea, inCombat], prev) => {
    if (inCombat) activeAutoRoute.value = null
    if (inCombat || (prev?.[0] && nextArea !== prev[0])) {
      focusedNpcId.value = null
      dialogueNpcId.value = null
      activeDebate.value = null
      debatePlayerBubble.value = null
      debateEnemyBubble.value = null
      if (state.value) population.clearLiveNpcCells(toRaw(state.value))
    }
  })

  /** 即時時間流速倍率（1×＝每秒推進 1 分鐘；支援點擊加速至 2×／4×／8×） */
  const TIME_SPEEDS = [1, 2, 4, 8] as const
  type TimeSpeed = (typeof TIME_SPEEDS)[number]
  const timeSpeed = ref<TimeSpeed>(1)
  function setTimeSpeed(speed: TimeSpeed) {
    timeSpeed.value = speed
    if (worldPaused.value && speed > 1) setWorldPaused(false)
  }
  function cycleTimeSpeed(): TimeSpeed {
    const idx = TIME_SPEEDS.indexOf(timeSpeed.value)
    const next = TIME_SPEEDS[(idx + 1) % TIME_SPEEDS.length]!
    timeSpeed.value = next
    if (worldPaused.value) setWorldPaused(false)
    return next
  }

  /** 即時世界時鐘推進（基礎 1 秒跳一次、推進 1 分鐘；加速倍率由呼叫端傳入 minutes = timeSpeed） */
  function tickRealtimeClock(minutes = 1): boolean {
    const s = state.value
    if (
      !s
      || worldPaused.value
      || dialogueNpcId.value
      || activeDebate.value
      || debateLoading.value
      || campTheatre.value
      || s.combat
      || s.road
      || !freeMoveAllowed.value
    ) return false
    const curArea = grid.currentArea(s)
    if (curArea.kind === 'road') return false
    let frozenIds: Set<string> | undefined
    const activeId = focusedNpcId.value
    const debateNpcId = activeDebate.value?.npcId ?? null
    if (activeId || debateNpcId) {
      frozenIds = new Set<string>()
      if (activeId) frozenIds.add(activeId)
      if (debateNpcId) frozenIds.add(debateNpcId)
      const anchorId = activeId ?? debateNpcId!
      const lead = followsLeader(s, { id: anchorId })
      if (lead) frozenIds.add(lead.id)
      const rec = s.npcs?.[anchorId]
      if (rec?.tags?.includes('slave')) {
        const master = population.resolveSlaveMaster(toRaw(s), toRaw(rec))
        if (master) frozenIds.add(master.id)
      }
    }
    run((st) => {
      advanceTime(st, minutes / 60, frozenIds)
      if (population.expireAllSkirmishes(toRaw(st)) > 0) hereTick.value++
    }, { onMap: true, fastWalk: true, skipSnapshot: true, keepError: true, saveDelayMs: 15000 })
    return true
  }

  /** 目前大世界是否因戰鬥、事件或劇情對話而應暫停自由移動（讀取快取，60fps 零開銷） */
  function canFreeMove(): boolean {
    return freeMoveAllowed.value && !worldPaused.value
  }

  function walkTo(x: number, y: number) {
    stopWalk()
    const s = state.value
    if (!s || s.combat) return
    const path = grid.pathTo(s, x, y)
    if (!path) {
      blockedOnMap('到不了那裡：路上有東西擋著，或那一格本來就走不過去')
      return
    }
    walkTarget.value = { x, y }
    const areaKey = grid.currentArea(s).key
    const stepAt = (i: number) => {
      walkTimer = undefined
      const now = state.value
      const t = path[i]
      if (!now || !t || grid.currentArea(now).key !== areaKey) return stopWalk()
      const p = grid.position(now)
      const isIntermediate = i + 1 < path.length
      const r = move(t.x - p.x, t.y - p.y, isIntermediate ? { fastWalk: true, saveDelayMs: 2500 } : undefined)
      const after = state.value
      const there = after && grid.position(after)
      // 沒走成、發生了事、或到了終點：停
      if (!r || r.combat || r.report || !after || mustStop(after) || there?.x !== t.x || there.y !== t.y || i + 1 >= path.length) return stopWalk()
      walkTimer = setTimeout(() => stepAt(i + 1), WALK_STEP_MS)
    }
    stepAt(0)
  }

  /** 地圖上的提示：主角那一格晃一下，地圖角落顯示原因 */
  function blockedOnMap(text: string) {
    bumpText.value = text
    bump.value++
  }

  function isReport(x: unknown): x is Report {
    return typeof x === 'object' && x !== null && 'report_id' in x
  }

  /** 記下一次呼叫的用量：日誌（或「其他」）的合計，以及依來源分開的明細 */
  function addUsage(key: string, u: TokenUsage, origin: UsageOrigin) {
    const e = (usage.value[key] ??= { input: 0, output: 0, calls: 0 })
    e.input += u.input
    e.output += u.output
    e.calls += 1
    if (u.cached) e.cached = (e.cached ?? 0) + u.cached
    const by = (e.by ??= [])
    let part = by.find((x) => sameOrigin(x, origin))
    if (!part) by.push((part = { ...origin, input: 0, output: 0, calls: 0 }))
    part.input += u.input
    part.output += u.output
    part.calls += 1
    if (u.cached) part.cached = (part.cached ?? 0) + u.cached
    markUsageDirty()
  }

  /** 這個功能現在用的來源（記在用量明細上） */
  function originOf(feature: AiFeature, src: { name: string; provider: ProviderId; config: { model: string } }): UsageOrigin {
    return { feature, source: src.name, provider: src.provider, model: src.config.model || providerInfo(src.provider).defaultModel || '' }
  }

  /** 收集一次呼叫的用量；呼叫結束後再決定記在哪一則日誌 */
  function usageCollector(origin: UsageOrigin) {
    const got: TokenUsage[] = []
    return { onUsage: (u: TokenUsage) => got.push(u), flush: (key: string) => { for (const u of got.splice(0)) addUsage(key, u, origin) } }
  }

  /** 本局依來源（模型來源、服務與模型）合計的用量，舊紀錄沒有明細的歸在「未記錄來源」 */
  const usageBySource = computed(() => {
    const out: (Omit<UsagePart, 'feature'> & { features: AiFeature[] })[] = []
    for (const e of Object.values(usage.value)) {
      const parts: UsagePart[] = e.by?.length ? e.by : [{ feature: 'narration', source: '', provider: '' as ProviderId, model: '', input: e.input, output: e.output, calls: e.calls, ...(e.cached ? { cached: e.cached } : {}) }]
      for (const p of parts) {
        let t = out.find((x) => x.source === p.source && x.provider === p.provider && x.model === p.model)
        if (!t) out.push((t = { source: p.source, provider: p.provider, model: p.model, input: 0, output: 0, calls: 0, cached: 0, features: [] }))
        t.input += p.input
        t.output += p.output
        t.calls += p.calls
        t.cached = (t.cached ?? 0) + (p.cached ?? 0)
        if (e.by?.length && !t.features.includes(p.feature)) t.features.push(p.feature)
      }
    }
    return out.sort((a, b) => b.input + b.output - (a.input + a.output))
  })

  const totalUsage = computed(() =>
    Object.values(usage.value).reduce<Required<Omit<UsageEntry, 'by'>>>(
      (t, e) => ({ input: t.input + e.input, output: t.output + e.output, calls: t.calls + e.calls, cached: t.cached + (e.cached ?? 0) }),
      { input: 0, output: 0, calls: 0, cached: 0 },
    ),
  )

  // ---- 存檔欄位 ----

  function flash(text: string, ms = 2500) {
    notice.value = text
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => (notice.value = null), ms)
  }

  /** 目前的遊戲；存檔欄位與匯出的檔案也附上當時的自訂內容（沒有自訂內容時不附；上傳的圖示不附） */
  function snapshot(): SaveData | null {
    if (!state.value) return null
    const content = currentContent()
    return {
      state: JSON.parse(serializeStateForSave(state.value)) as GameState,
      narrations: JSON.parse(getNarrationsJson()) as Record<string, unknown>,
      usage: JSON.parse(getUsageJson()) as Record<string, unknown>,
      ...(content ? { content: JSON.parse(JSON.stringify(toRaw(content))) as ContentMods } : {}),
    }
  }

  function currentContent(): ContentMods | undefined {
    const mods = withoutIcons(useContent().mods)
    return modCount(mods) ? mods : undefined
  }

  /** 清掉沒有任何存檔（含進行中的遊戲）用到的形象圖；讀不到存檔列表時不清 */
  async function prunePortraits(): Promise<number> {
    try {
      const seeds = new Set<number>()
      if (state.value) seeds.add(state.value.seed)
      for (const m of await slotStore().list()) {
        const seed = m.seed ?? (await slotStore().get(m.id))?.state.seed
        if (seed !== undefined) seeds.add(seed)
      }
      return await usePortraits().pruneExcept(seeds)
    } catch {
      return 0
    }
  }

  async function refreshSlots() {
    try {
      slots.value = (await slotStore().list()).sort((a, b) => b.savedAt - a.savedAt)
    } catch (e) {
      error.value = `讀取存檔列表失敗：${e instanceof Error ? e.message : String(e)}`
    }
  }

  async function writeSlot(id: string, name: string, kind: SlotMeta['kind'], given?: SaveData) {
    const data = given ?? snapshot()
    if (!data) throw new Error('沒有進行中的遊戲')
    await slotStore().put(slotMeta(id, name, kind, data), data)
    await refreshSlots()
    // 覆寫掉的欄位可能是某一局唯一的存檔
    void prunePortraits()
  }

  /** 手動存檔：給 id 時覆寫那個欄位 */
  async function saveToSlot(name: string, id?: string) {
    try {
      const data = snapshot()
      if (!data) return
      const meta = slots.value.find((m) => m.id === id)
      await writeSlot(id ?? `m-${Date.now().toString(36)}`, name.trim() || meta?.name || slotTitle(slotMeta('', '', 'manual', data)), 'manual', data)
      flash('💾 已存檔')
    } catch (e) {
      error.value = `存檔失敗：${e instanceof Error ? e.message : String(e)}`
    }
  }

  async function quickSave() {
    try {
      await writeSlot(QUICK_SLOT, '快速存檔', 'quick')
      flash('⚡ 已快速存檔')
    } catch (e) {
      error.value = `快速存檔失敗：${e instanceof Error ? e.message : String(e)}`
    }
  }

  /** 自動存檔：在長休、抵達目的地、讀檔前保存，循環使用 AUTO_SLOTS 個欄位 */
  async function autoSave(reason: string, given?: SaveData) {
    if (!state.value && !given) return
    let n = 0
    try {
      n = (Number(localStorage.getItem('elondia.autoIndex') ?? 0) + 1) % AUTO_SLOTS
      localStorage.setItem('elondia.autoIndex', String(n))
    } catch {
      // 無痕模式等情況下照樣存在第 0 格
    }
    try {
      await writeSlot(`auto-${n}`, `自動存檔（${reason}）`, 'auto', given)
    } catch {
      // 自動存檔失敗不打斷遊戲
    }
  }

  /** 還沒按「繼續」的遊戲要被蓋掉前：先存進自動存檔欄位（不用載入）；設定關掉備份時直接放掉 */
  async function backupResume(reason: string) {
    const r = resume.value
    resume.value = null
    if (!r?.state || !useSettings().backupBeforeSwitch) return
    try {
      await autoSave(reason, { state: JSON.parse(r.state) as GameState, narrations: parseJson(r.narrations) ?? {}, usage: parseJson(r.usage) ?? {} })
    } catch {
      // 備份失敗不擋住開新遊戲或讀檔
    }
  }

  /** 載入一份遊戲：先切到它的世界，再補上新欄位 */
  /** 載入存檔；回傳跳出來的提示（世界切換、被送回聚落），讀檔的「已讀取存檔」接在後面 */
  function enter(data: SaveData): string {
    for (const c of controllers.values()) c.abort()
    dropJudge()
    clearUndo()
    stopWalk()
    resetCampUiTransient()
    const world = useContent().enterWorld(data.state.world, data.content)
    takeLocationNotice()
    takeParasiteNotice()
    state.value = load(data.state)
    sessionRev.value++
    state.value.world = { id: world.id, name: world.name }
    narrations.value = (data.narrations ?? {}) as Record<string, NarrationState>
    usage.value = (data.usage ?? {}) as Record<string, UsageEntry>
    resetSaveCaches()
    error.value = null
    // 存檔所在的自建地下城已經不在這個世界：送回聚落時說明（pruneLocations.ts）
    // 存檔裡的寄生物已經不在這個世界：拿掉時說明（parasites.ts 的 pruneParasites）
    // 修好的壞檔（還留著中斷的旅途）也說明
    const moved = [takeLocationNotice(), takeParasiteNotice(), repairNotice].filter(Boolean).join(' ') || null
    repairNotice = null
    const note = [world.note, moved].filter(Boolean).join(' ')
    if (note) flash(note, moved ? 8000 : 2500)
    save()
    return moved ?? ''
  }

  function applySnapshot(data: SaveData): string {
    return enter(data)
  }

  /** 首頁的「繼續」：載入進行中的遊戲 */
  function continueGame(): boolean {
    const r = resume.value
    if (!r?.state) return false
    try {
      enter({ state: JSON.parse(r.state) as GameState, narrations: parseJson(r.narrations) ?? {}, usage: parseJson(r.usage) ?? {} })
      resume.value = null
      return true
    } catch (e) {
      // 讀不了（例如來自比較新的版本）：不要蓋掉它，說明原因
      state.value = null
      error.value = `讀取進行中的遊戲失敗：${e instanceof Error ? e.message : String(e)}（開新遊戲或讀取存檔會蓋掉它，蓋掉前會先存一份到自動存檔）`
      return false
    }
  }

  /** 回到首頁：存好進度，之後按「繼續」再載入 */
  async function toHome() {
    if (!state.value) return
    for (const c of controllers.values()) c.abort()
    dropJudge()
    clearUndo()
    stopWalk()
    resetCampUiTransient()
    newspaperModalOpen.value = false
    newspaperTargetIssueId.value = null
    pendingWorldMapFocusLoc.value = null
    const saved = save()
    await flushed()
    resume.value = saved
    state.value = null
    sessionRev.value++
    narrations.value = {}
    usage.value = {}
    resetSaveCaches()
    error.value = null
  }

  /** 讀檔：先把目前的進度自動存一份，免得誤讀（設定可以關掉） */
  async function loadSlot(id: string) {
    try {
      const data = await slotStore().get(id)
      if (!data) throw new Error('找不到這個存檔')
      if (state.value && useSettings().backupBeforeSwitch) await autoSave('讀檔前')
      await backupResume('讀檔前')
      const moved = applySnapshot(data)
      flash(moved ? `📂 已讀取存檔。${moved}` : '📂 已讀取存檔', moved ? 8000 : 2500)
    } catch (e) {
      error.value = `讀檔失敗：${e instanceof Error ? e.message : String(e)}`
    }
  }

  async function quickLoad() {
    if (!slots.value.length) await refreshSlots()
    if (!slots.value.some((m) => m.id === QUICK_SLOT)) {
      flash('還沒有快速存檔')
      return
    }
    await loadSlot(QUICK_SLOT)
  }

  async function deleteSlot(id: string) {
    await slotStore().remove(id)
    await refreshSlots()
    const n = await prunePortraits()
    if (n) flash(`🗑️ 已刪除存檔，並清掉 ${n} 張沒有存檔用到的形象圖`)
  }

  async function renameSlot(id: string, name: string) {
    await slotStore().rename(id, name.trim())
    await refreshSlots()
  }

  /**
   * 匯出成檔案：回傳檔名與內容（目前的遊戲或某個欄位）。
   * 記下存檔用的世界（id 與名字）；附上那個世界的自訂內容（欄位存檔時的；舊的欄位沒有時用這個瀏覽器裡那個世界的），
   * 原版世界的存檔不附內容。可以選擇附上這一局的形象圖
   */
  async function exportFile(id?: string, opts: { content?: boolean; portraits?: boolean } = {}): Promise<{ name: string; text: string } | null> {
    const data = id ? await slotStore().get(id) : snapshot()
    if (!data) return null
    const content = useContent()
    const world = data.state.world
    if (world?.id === VANILLA) {
      // 原版世界：標明是原版，不附任何自訂內容
      data.state.world = { id: VANILLA, name: VANILLA_NAME }
      delete data.content
    } else if (opts.content === false) delete data.content
    else if (!data.content && world) {
      const w = content.worlds.find((x) => x.id === world.id)
      if (w && modCount(withoutIcons(w.mods))) data.content = withoutIcons(w.mods)
    } else if (data.content) data.content = withoutIcons(data.content)
    if (world && world.id !== VANILLA) data.state.world = { id: world.id, name: content.worlds.find((x) => x.id === world.id)?.name ?? world.name }
    delete data.portraits
    if (opts.portraits) {
      const portraits = await usePortraits().exportFor(data.state.seed)
      if (Object.keys(portraits).length) data.portraits = portraits
    }
    return { name: saveFileName(slotMeta('', '', 'manual', data)), text: JSON.stringify(data, (k, v) => (k === 'pathCache' ? undefined : v), 2) }
  }

  /** 遊戲中只能匯入同一個世界的存檔（不同的世界要回首頁匯入）；可以時回傳 undefined */
  function importBlocked(data: SaveData): string | undefined {
    if (!state.value) return undefined
    const content = useContent()
    const want = data.state.world?.id ?? content.active
    if (want === content.active) return undefined
    return `這個存檔用的世界「${data.state.world?.name ?? want}」和目前的世界「${content.activeName}」不同，請回首頁匯入`
  }

  /** 匯入前的檢查：存檔摘要、用的世界（首頁匯入時會不會建立新的世界）、遊戲中能不能匯入、附上幾張形象圖 */
  function previewImport(text: string, fileName = '匯入的存檔'): ImportPreview {
    const data = parseSaveFile(text)
    const blocked = importBlocked(data)
    const plan = state.value ? {} : useContent().worldForImport(data.state.world, data.content, true)
    return {
      meta: slotMeta('', fileName.replace(/\.json$/i, ''), 'manual', data),
      ...(data.state.world ? { world: data.state.world } : {}),
      ...(plan.created ? { newWorld: plan.created } : {}),
      ...(blocked ? { blocked } : {}),
      portraits: Object.keys(data.portraits ?? {}).length,
    }
  }

  /**
   * 匯入檔案：存成一個新的手動存檔欄位（不會直接讀取）。
   * 遊戲中只能匯入同一個世界的存檔；首頁匯入時，附了自訂內容而且世界不同（或不存在）時，用附帶的內容建立新的世界。
   * portraits：還原附上的形象圖
   */
  async function importFile(text: string, fileName = '匯入的存檔', opts: { portraits?: boolean } = {}) {
    try {
      const data = parseSaveFile(text)
      const blocked = importBlocked(data)
      if (blocked) throw new Error(blocked)
      const portraits = data.portraits
      delete data.portraits
      const notes: string[] = []
      if (!state.value) {
        const plan = useContent().worldForImport(data.state.world, data.content)
        if (plan.ref && (plan.created || plan.reused)) {
          data.state.world = plan.ref
          notes.push(plan.created ? `用存檔附帶的自訂內容建立了世界「${plan.created}」` : `存檔附帶的自訂內容和世界「${plan.reused}」相同，改用這個世界`)
        }
      }
      const meta = slotMeta(`m-${Date.now().toString(36)}`, fileName.replace(/\.json$/i, ''), 'manual', data)
      await slotStore().put(meta, data)
      // 先有存檔欄位再還原圖片，清理孤兒圖片時才不會被刪掉
      if (opts.portraits && portraits) {
        const n = await usePortraits().importFor(data.state.seed, portraits)
        if (n) notes.push(`還原 ${n} 張形象圖`)
      }
      await refreshSlots()
      flash(`📥 已匯入${notes.length ? `（${notes.join('，')}）` : ''}，可以在存檔列表讀取`)
    } catch (e) {
      error.value = `匯入失敗：${e instanceof Error ? e.message : String(e)}`
    }
  }

  function hasReport(x: unknown): x is { report: Report } {
    return typeof x === 'object' && x !== null && 'report' in x && isReport((x as { report: unknown }).report)
  }

  /** 開新遊戲；world：用哪個世界（不給時用目前的） */
  function start(name: string, race: string, classId: string, bonus?: Partial<Attrs>, profile: Omit<NewGameOptions, 'name' | 'race' | 'classId' | 'bonus' | 'seed'> = {}, world?: string) {
    const content = useContent()
    if (world !== undefined && world !== content.active) content.switchWorld(world)
    // 還沒繼續的遊戲會被蓋掉：先備份（設定關掉時不備份）
    void backupResume('開新遊戲前')
    dropJudge()
    clearUndo()
    stopWalk()
    manualWorldPaused.value = false
    worldPauseLocks.value = []
    campDramaSeq++
    campDramaAbortCtrl?.abort()
    campChatAbortCtrl?.abort()
    campDramaAbortCtrl = null
    campChatAbortCtrl = null
    stopCampApiWatch(true)
    campApiAlert.value = null
    campDramaBg.value = null
    campTheatre.value = null
    focusedNpcId.value = null
    dialogueNpcId.value = null
    state.value = newGame({ name, race, classId, ...(bonus ? { bonus } : {}), ...profile })
    sessionRev.value++
    inventory.enforceExtraSlots(state.value)
    state.value.world = { id: content.active, name: content.activeName }
    population.initializeWorldPopulation(state.value)
    trade.prebuildTradeStaff(state.value)
    companions.initializeMarketPopulation(state.value, 22)
    grid.enterLocation(state.value)
    population.syncWorldNpcMovement(toRaw(state.value))
    if (state.value.npcMovement) state.value.npcMovement = markRaw(toRaw(state.value.npcMovement))
    if (state.value.npcJourneys) state.value.npcJourneys = markRaw(toRaw(state.value.npcJourneys))
    if (profile.slave) slavery.startAsSlave(state.value, profile.slave)
    if (profile.origin === 'deprived') {
      initDeprivedPrologue(state.value)
      if (state.value.worldNews) state.value.worldNews.unnotifiedIssueId = undefined
    } else {
      // 開新檔在城鎮起步時先產出首日臨時委託，讓玩家踏進河谷鎮即可見到 NPC 右上角的白色「！」氣泡
      const initLoc = state.value.location
      commissions.refreshCityCommissions(state.value, initLoc)
      void flavorCityCommissions(initLoc)
    }
    syncWorldNewsBubblePool(state.value)
    narrations.value = {}
    usage.value = {}
    resetSaveCaches()
    error.value = null
    save()
    // 上一局沒有存檔的話，它的形象圖就用不到了
    void prunePortraits()
  }

  /** 清除舊版殘留的測試體驗存檔欄位（絕不影響玩家自己的正式存檔） */
  const LEGACY_DEMO_SLOTS = [
    'demo_dawnlight_sandbox',
    'demo_combat_showcase',
    'demo_world_boss_forest',
    'demo_world_boss_gallery',
    'demo_quest_chain_test',
  ]
  async function purgeDemoSaves() {
    try {
      const store = slotStore()
      const slots = await store.list()
      for (const meta of slots) {
        if (LEGACY_DEMO_SLOTS.includes(meta.id) || meta.id.startsWith('demo_')) {
          await store.remove(meta.id)
        }
      }
    } catch {
      // 忽略清理異常
    }
  }

  // ---- 動態 AI 任務鏈生成與控制 ----
  const generatingChain = ref(false)
  const chainStatus = ref('')
  const chainError = ref<string | null>(null)
  let chainController: AbortController | null = null
  const lastGeneratedChainCot = ref<{
    id: string
    title: string
    cot: string
    generatedBy: 'ai' | 'fallback'
    nodeCount: number
    themeName: string
    maxFailures: number
    nodes: { id: string; title: string; kind: string; where: string; optionsSummary: string }[]
    tiers: { gold: string; silver: string; bronze: string }
  } | null>(null)

  function clearGeneratedChainCot() {
    lastGeneratedChainCot.value = null
  }

  function maybeOfferChainAfterEvent(st: GameState, source: 'road' | 'town' | 'dungeon' | 'lead', title: string, report: Report | undefined) {
    if (!report || st.combat || st.pendingDefeat) return
    const summary = report.outcome?.summary ?? ''
    if (!summary || summary.includes('各自離去')) return
    questChain.offerQuestChain(st, {
      source,
      title,
      summary,
      location: st.location,
      area: st.position?.area ?? '',
      ...(st.flags.__quest_chain_debug_cot ? { debugCot: true } : {}),
    })
  }

  function cancelQuestChainGeneration() {
    chainController?.abort()
    chainController = null
    generatingChain.value = false
    chainStatus.value = ''
  }

  function declineQuestChain() {
    cancelQuestChainGeneration()
    chainError.value = null
    run((st) => { questChain.dismissQuestChainOffer(st) })
  }

  async function acceptQuestChain(opts: { fallback?: boolean } = {}) {
    const st = state.value
    const offer = st?.pendingChainOffer
    if (!st || !offer || generatingChain.value) return
    const settings = useSettings()
    chainError.value = null
    generatingChain.value = true
    chainStatus.value = opts.fallback ? '正在組裝本地測試任務鏈…' : '正在連線外部 AI API 生成 3～5 環任務鏈…'
    const controller = new AbortController()
    chainController = controller
    try {
      let def
      if (opts.fallback) {
        def = questChain.buildFallbackQuestChain(st, offer)
      } else {
        const chainFeature = settings.ready('judge') ? 'judge' : settings.ready('designer') ? 'designer' : null
        if (!chainFeature) {
          throw new Error('尚未設定外部 AI API 金鑰或模型（請先到「設定」填入 API，或點擊「用本地測試範本生成」直接體驗）')
        }
        const { streamNarration } = await import('@/narrator/providers')
        const src = settings.sourceFor(chainFeature)
        const onUsage = (u: TokenUsage) => addUsage(OTHER_USAGE, u, originOf(chainFeature, src))
        const rawPrompt = buildQuestChainPrompt(st, offer)
        const basePrompt = settings.language === 'zh-Hans'
          ? { system: toSimplifiedText(rawPrompt.system), user: toSimplifiedText(rawPrompt.user) }
          : rawPrompt
        let rawText = ''
        let thinkingText = ''
        for await (const chunk of streamNarration(src.provider, src.config, basePrompt, controller.signal, onUsage, (t) => { thinkingText += t })) {
          rawText += chunk
        }
        try {
          const parsed = questChain.extractJsonObject(rawText)
          def = questChain.sanitizeDynamicQuestChain(st, parsed, offer, 'ai')
        } catch (firstErr) {
          chainStatus.value = '正在請 AI 修正任務鏈 JSON 結構…'
          const repair = repairQuestChainPrompt(basePrompt, rawText, firstErr instanceof Error ? firstErr.message : String(firstErr))
          let repairedText = ''
          for await (const chunk of streamNarration(src.provider, src.config, repair, controller.signal, onUsage, (t) => { thinkingText += t })) {
            repairedText += chunk
          }
          const parsed2 = questChain.extractJsonObject(repairedText)
          def = questChain.sanitizeDynamicQuestChain(st, parsed2, offer, 'ai')
        }
        if (thinkingText.trim() && !def.dynamic.chainOfThought) {
          def.dynamic.chainOfThought = thinkingText.trim().slice(0, 2500)
        }
      }

      const report = run((cur) => story.registerAndStartDynamicStory(cur, def))
      if (report && 'report_id' in report) {
        const rank = def.rank ?? playerRank(st)
        const tiers = questChain.rewardPreviewTiers(rank, def.dynamic.nodeCount, def.dynamic.theme)
        const kindLabel: Record<string, string> = { choice: '選擇題', combat: '戰鬥', check: '檢定', story: '劇情' }
        // 僅在測試存檔（debugCot=true）下向測試者顯示 AI 思維鏈；正常遊玩不展示
        if (def.dynamic.debugCot) {
          lastGeneratedChainCot.value = {
            id: def.id,
            title: def.title,
            cot: def.dynamic.chainOfThought || '（模型未單獨輸出思考段落，已依事件脈絡生成完整多分支任務結構）',
            generatedBy: def.dynamic.generatedBy,
            nodeCount: def.dynamic.nodeCount,
            themeName: questChain.CHAIN_THEMES[def.dynamic.theme],
            maxFailures: def.dynamic.maxFailures,
            nodes: def.nodes.map((n) => ({
              id: n.id,
              title: n.title,
              kind: kindLabel[n.kind] ?? n.kind,
              where: story.placeText(n, state.value ?? undefined),
              optionsSummary: (n.options ?? []).map((o) => {
                if (o.combat) return `${o.label}[⚔️開戰]`
                if (o.check) {
                  const a = o.check.attrs?.length ? o.check.attrs.map((x) => attrName(x)).join('+') : attrName(o.check.attr)
                  return `${o.label}[${a} DC${o.check.dc}${o.fail?.combat ? '/敗則開戰' : ''}]`
                }
                return o.label
              }).join('｜'),
            })),
            tiers: {
              gold: tiers.gold.summaryText,
              silver: tiers.silver.summaryText,
              bronze: tiers.bronze.summaryText,
            },
          }
        }
        flash(`已生成動態任務鏈「${def.title}」（${def.dynamic.nodeCount} 環）！可在冒險筆記或地圖 ⭐ 追蹤。`, 5000)
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        chainError.value = e instanceof Error ? e.message : String(e)
      }
    } finally {
      if (chainController === controller) chainController = null
      generatingChain.value = false
      chainStatus.value = ''
    }
  }

  function reset() {
    for (const c of controllers.values()) c.abort()
    dropJudge()
    clearUndo()
    stopWalk()
    state.value = null
    sessionRev.value++
    resume.value = null
    narrations.value = {}
    usage.value = {}
    resetSaveCaches()
    galgameReportIds.clear()
    pendingWrite = null
    void (async () => {
      await flushed()
      try {
        await currentStore().clear()
        saveWarning.value = null
      } catch (e) {
        saveWarning.value = `清除進行中的遊戲失敗（${saveFailure(e)}）`
      }
    })()
  }



  // 世界書、繁簡轉換字典與各家 SDK 都很大，用到時才載入
  async function composeFor(report: Report) {
    const [{ composeNarration }, opts] = await Promise.all([import('@/narrator/compose'), usePrompts().composeOptions()])
    return composeNarration(state.value, report, opts, narrations.value, flagIntimate(report) ? { flagIntimate: true } : {})
  }

  /**
   * 寫經過時要不要請寫手標出親密場景（<intimate_scene>）：這則日誌還不是已知的親密場景、也還沒記過，而且
   * 標了有用處：自動記性經歷開著、來源設定好（休息、移動、規則判定的行動……寫出了性愛場景時才記得到），
   * 或日誌插圖設定好了（一般或成人場景用的生圖服務；標出來才畫得了成人插圖，sceneInfo.ts 的 adultScene）。
   * 記性經歷照舊只在自動記錄開著時做（recordSex）
   */
  function flagIntimate(report: Report): boolean {
    const settings = useSettings()
    const image = useImageSettings()
    const s = state.value
    const records = settings.sexRecords && settings.sexRecordAi && settings.ready('sexlog')
    const scenes = image.ready(image.sceneService(false)) || image.ready(image.sceneService(true))
    return !!s && (records || scenes) && !sexRecord.intimateReport(report) && !sexRecord.sexLogged(s, report.report_id)
  }

  /** 寫手標出了親密場景：記在日誌上（之後就算親密場景、可以記性經歷），回傳更新後的日誌 */
  function noteIntimate(report: Report, note: string | undefined): Report {
    const target = state.value?.reports.find((r) => r.report_id === report.report_id) ?? report
    if (!note || sexRecord.intimateReport(target)) return target
    target.narration = { ...(target.narration ?? {}), intimate_note: note }
    return target
  }

  async function promptFor(report: Report): Promise<Prompt> {
    return (await composeFor(report)).prompt
  }

  /** 判定請求的提示詞；沒有等待中的行動時用一個範例行動（在複製的狀態上擲骰，不影響遊戲） */
  async function composeJudgePreview(text = '（預覽用的範例行動）') {
    const s = state.value
    if (!s) return null
    let st = s
    let pending = s.pendingAction
    if (!pending) {
      if (s.combat) return null
      st = JSON.parse(JSON.stringify(s)) as GameState
      try {
        pending = actions.prepareAction(st, { kind: 'free', text })
      } catch {
        return null
      }
    }
    const [{ composeJudge }, opts] = await Promise.all([import('@/narrator/compose'), usePrompts().composeOptions()])
    return { ...composeJudge(st, pending, opts, narrations.value), sample: !s.pendingAction }
  }

  /** 正文正則（提示詞組的 regex，narrator/regex.ts）：收完整段時套用一次，存下處理過的文字 */
  function cleanText(text: string, scope: RegexScope): string {
    return applyRegex(text, usePrompts().config.regex, scope)
  }

  /** 請「敘事正文」（帶親密場景時是「成人場景正文」）的模型寫出這則日誌的經過。manual：玩家在日誌上手動要求（AI 細節描述關閉時也顯示） */
  async function narrate(report: Report, opts: { manual?: boolean } = {}) {
    const settings = useSettings()
    controllers.get(report.report_id)?.abort()
    const controller = new AbortController()
    controllers.set(report.report_id, controller)
    // 判定時的思考過程留著
    const before = narrations.value[report.report_id]
    const judgeThinking = before?.judgeThinking
    // 重寫已經寫好的經過：不自動重畫插圖（要重畫用日誌底下的按鈕）
    const rewrite = before?.status === 'done' && !before.placeholder && !!before.text.trim()
    narrations.value[report.report_id] = { text: '', status: 'streaming', ...(opts.manual ? { manual: true } : {}), ...(judgeThinking ? { judgeThinking } : {}) }
    markNarrationsDirty()
    const entry = narrations.value[report.report_id]!
    try {
      const prompt = await promptFor(report)
      const { streamNarration } = await import('@/narrator/providers')
      const feature = settings.narrationFeature(report)
      const src = settings.sourceFor(feature)
      const onUsage = (u: TokenUsage) => addUsage(report.report_id, u, originOf(feature, src))
      const onThinking = (t: string) => { entry.thinking = (entry.thinking ?? '') + t }
      for await (const chunk of streamNarration(src.provider, src.config, prompt, controller.signal, onUsage, onThinking)) {
        entry.text += chunk
      }
      // 正文後面的人際關係更新提議：取出來等玩家確認
      const split = splitSuggestions(entry.text)
      const text = cleanText(split.text, 'narration')
      entry.text = text
      if (state.value && split.updates.length) social.addSuggestions(state.value, split.updates, report.report_id)
      // 寫手標出了親密場景（沒經過判定的日誌）：記在日誌上，接著記性經歷
      const target = noteIntimate(report, split.intimate)
      entry.status = 'done'
      markNarrationsDirty()
      save()
      if (!rewrite && text.trim() && state.value) void useScenes().auto(state.value, report)
      // 親密場景：寫完經過之後另外請 AI 記下性經歷（重寫時已經記過，不再記）
      void recordSex(target, text)
      // 事件／特殊任務正文寫出後：交給 AI 判斷是否有角色剛剛表白成為戀人並自動調整個人關係
      void checkNarrativeRomance(target, text)
    } catch (e) {
      // 停止或出錯時留下的半段也照正則清理
      entry.text = cleanText(splitSuggestions(entry.text).text, 'narration')
      entry.status = 'error'
      entry.error = controller.signal.aborted ? '已取消' : e instanceof Error ? e.message : String(e)
      markNarrationsDirty()
    } finally {
      controllers.delete(report.report_id)
    }
  }

  /**
   * 帶著玩家的行動與要求重寫經過：改這則日誌的「玩家意圖」（report.narration.player_intent，寫經過時當成這次的玩家行動），
   * 存回日誌，再整段重寫。只是文字：不擲骰、不改結果。空字串時拿掉原本的玩家意圖
   */
  function narrateWith(report: Report, intent: string) {
    const target = state.value?.reports.find((r) => r.report_id === report.report_id) ?? report
    const text = intent.trim().slice(0, 600)
    const n = { ...(target.narration ?? {}) }
    if (text) n.player_intent = text
    else delete n.player_intent
    target.narration = n
    save()
    return narrate(target, { manual: !useSettings().aiNarration })
  }

  /**
   * 續寫：請 AI 從這則日誌已經寫好的正文最後一句接著往下寫，接在同一則日誌後面（只是文字：不擲骰、不改結果、不過時間）。
   * 只能續寫最新一則有正文的日誌（較舊的續寫會和之後已經寫好的經過對不起來）。hint 是玩家希望多寫的方向
   */
  async function continueNarration(report: Report, hint = '') {
    const why = continueBlock(report)
    if (why) {
      error.value = why
      return
    }
    const settings = useSettings()
    const entry = narrations.value[report.report_id]!
    const base = entry.text.trimEnd()
    const controller = new AbortController()
    controllers.set(report.report_id, controller)
    entry.status = 'streaming'
    markNarrationsDirty()
    delete entry.error
    let added = ''
    let drawAfter: Report | undefined
    try {
      const [{ composeNarration }, opts] = await Promise.all([import('@/narrator/compose'), usePrompts().composeOptions()])
      const prompt = composeNarration(state.value, report, opts, narrations.value, { continuation: { written: base, hint }, ...(flagIntimate(report) ? { flagIntimate: true } : {}) }).prompt
      const { streamNarration } = await import('@/narrator/providers')
      const feature = settings.narrationFeature(report)
      const src = settings.sourceFor(feature)
      const onUsage = (u: TokenUsage) => addUsage(report.report_id, u, originOf(feature, src))
      const onThinking = (t: string) => { entry.thinking = (entry.thinking ?? '') + t }
      for await (const chunk of streamNarration(src.provider, src.config, prompt, controller.signal, onUsage, onThinking)) {
        added += chunk
        entry.text = `${base}\n\n${added.trimStart()}`
      }
      const split = splitSuggestions(added)
      const text = cleanText(split.text, 'narration')
      if (state.value && split.updates.length) social.addSuggestions(state.value, split.updates, report.report_id)
      entry.text = text.trim() ? `${base}\n\n${text.trim()}` : base
      if (text.trim()) entry.continued = (entry.continued ?? 0) + 1
      // 續寫寫出了親密場景：記在日誌上，記性經歷（讀整段正文）
      let target = report
      if (split.intimate) {
        target = noteIntimate(report, split.intimate)
        save()
        void recordSex(target, entry.text)
      }
      if (text.trim() && !controller.signal.aborted) {
        void checkNarrativeRomance(target, entry.text)
      }
      // 自動生成插圖：替續寫的段落畫一張（寫完、存好之後；親密場景要用標過的日誌判斷成人場景）
      // 按了停止：OpenAI 的 SDK 被中止時串流直接結束、不丟錯，會走到這裡，不自動畫
      if (text.trim() && !controller.signal.aborted) drawAfter = target
    } catch (e) {
      // 按了停止：留下已經寫出來的；其他錯誤：恢復成續寫前的正文
      const kept = cleanText(splitSuggestions(added).text, 'narration').trim()
      if (controller.signal.aborted && kept) {
        entry.text = `${base}\n\n${kept}`
        entry.continued = (entry.continued ?? 0) + 1
      } else {
        entry.text = base
        if (!controller.signal.aborted) error.value = `續寫失敗：${e instanceof Error ? e.message : String(e)}`
      }
    } finally {
      entry.status = 'done'
      markNarrationsDirty()
      controllers.delete(report.report_id)
      save()
    }
    if (drawAfter && state.value) void useScenes().autoContinued(state.value, drawAfter, narrationParagraphs(base).length)
  }

  /** 最新一則已有經過（或正在串流寫經過）的日誌 id（倒序掃描且串流時短路不讀 text，讓每張 ReportCard 以 O(1) 判斷續寫資格） */
  const lastNarratedReportId = computed<string | null>(() => {
    const s = state.value
    if (!s) return null
    const reports = s.reports
    const map = narrations.value
    for (let i = reports.length - 1; i >= 0; i--) {
      const id = reports[i]!.report_id
      const n = map[id]
      if (n && !n.placeholder && (n.status === 'streaming' || !!n.text.trim())) {
        return id
      }
    }
    return null
  })

  /** 這則日誌現在不能續寫的原因（可以時是空字串） */
  function continueBlock(report: Report): string {
    const s = state.value
    const entry = narrations.value[report.report_id]
    if (!s || !entry || entry.placeholder || entry.status !== 'done' || !entry.text.trim()) return '這則日誌還沒有寫好的經過'
    if (judging.value) return '等判定完成再續寫'
    if (lastNarratedReportId.value === report.report_id) return ''
    if (!s.reports.some((r) => r.report_id === report.report_id)) return '這則日誌已經封存'
    return '只能續寫最新一則有經過的日誌'
  }

  function cancelNarration(reportId: string) {
    controllers.get(reportId)?.abort()
  }

  // ---- 主動行動：程式擲骰，AI 看骰值判定（或依規則） ----

  const NPC_ONLY_INTERACTIONS = new Set<string>(['chat', 'inquire', 'flatter', 'gift', 'seduce', 'persuade', 'steal', 'attack'])
  async function perform(input: actions.ActionInput) {
    if (
      state.value
      && input.target
      && NPC_ONLY_INTERACTIONS.has(input.kind)
      && state.value.party.some((m) => m.id === input.target)
    ) {
      error.value = '隊友不需要這樣互動，可以用自由行動'
      return undefined
    }
    const pending = run((s) => actions.prepareAction(s, input))
    if (pending) await judge()
  }

  /** 進行中的 AI 判定：玩家可以取消；太久沒有任何回應（連一個字或思考都沒有）時自動放棄 */
  let judgeController: AbortController | null = null
  let judgeTimedOut = false
  function cancelJudge() {
    judgeController?.abort()
  }
  /** 換了一局（回首頁、讀檔、開新遊戲）：進行中的判定作廢，結果回來也不套用，不顯示錯誤 */
  let gameEpoch = 0
  function dropJudge() {
    gameEpoch++
    judgeController?.abort()
    judgeController = null
    judging.value = false
  }

  /** 判定等待中的行動。useAI 未指定時依設定。AI 失敗時保留行動，可以重試或改用規則。 */
  async function judge(useAI?: boolean) {
    const s = state.value
    const pending = s?.pendingAction
    if (!s || !pending || judging.value) return
    const settings = useSettings()
    const ai = useAI ?? settings.judgesWithAi()
    if (!ai) {
      run((st) => actions.resolveAction(st, null))
      return
    }
    judging.value = true
    error.value = null
    const src = settings.sourceFor('judge')
    const collector = usageCollector(originOf('judge', src))
    const controller = new AbortController()
    judgeController = controller
    judgeTimedOut = false
    const epoch = gameEpoch
    // 判定回來時：還是同一局、等待中的還是這個行動才套用（行動的 id 每局從頭編，所以兩個都要看）
    const stillPending = () => epoch === gameEpoch && !!state.value && state.value.pendingAction?.id === pending.id
    // 設定的「AI 判定逾時」（分鐘，0 = 不限）
    const idleMs = judgeTimeout(settings.judgeTimeoutMin) * 60_000
    // 太久沒有任何回應就放棄（每收到一段文字或思考就重新計時）
    let idle: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(idle)
      if (idleMs) idle = setTimeout(() => { judgeTimedOut = true; controller.abort() }, idleMs)
    }
    try {
      const { completeText } = await import('@/narrator/providers')
      const [{ composeJudge }, opts] = await Promise.all([import('@/narrator/compose'), usePrompts().composeOptions()])
      let thinking = ''
      alive()
      const text = await completeText(src.provider, src.config, composeJudge(s, pending, opts, narrations.value).prompt, controller.signal, collector.onUsage, (t) => { thinking += t; alive() }, alive)
      clearTimeout(idle)
      if (!stillPending()) {
        collector.flush(OTHER_USAGE)
        return
      }
      const judgment = actions.sanitizeJudgment(state.value!, state.value!.pendingAction!, extractJson(text))
      // 分開時就算判定的模型寫了經過也不採用，交給寫作的模型；
      // 數值被程式截掉時也不採用（判定寫的是截掉前的數字），交給寫手照實際結算的數字重寫
      if (opts.splitNarrative || judgment.adjusted?.length) delete judgment.narrative
      // 預設：判定只回傳 JSON，經過交給「敘事正文」依報告撰寫（和其他日誌一樣）。
      // 勾選「判定時順便寫出經過」而且同一個來源時，直接採用判定寫的經過，省一次呼叫。
      const report = run((st) => actions.resolveAction(st, judgment), { narrate: !judgment.narrative })
      collector.flush(report?.report_id ?? OTHER_USAGE)
      // 判定寫了經過，結果卻是親密場景、而「成人場景正文」用另一個來源：不採用，交給那個來源重寫
      const rewrite = !!report && !!judgment.narrative && settings.narrationFeature(report) === 'adult' && settings.sourceIndex('adult') !== settings.sourceIndex('judge')
      if (report && rewrite) {
        if (settings.autoNarrates(report) && settings.ready('adult')) void narrate(report)
        else void recordSex(report)
      } else if (report && judgment.narrative) {
        narrations.value[report.report_id] = { text: cleanText(judgment.narrative, 'judge'), status: 'done' }
        markNarrationsDirty()
        if (narrations.value[report.report_id]!.text.trim()) void useScenes().auto(state.value!, report)
        void recordSex(report, narrations.value[report.report_id]!.text)
        void checkNarrativeRomance(report, narrations.value[report.report_id]!.text)
      }
      // 判定的思考過程：記在這則日誌（還沒有敘事時先放一個空的）
      if (report && thinking.trim()) {
        const entry = narrations.value[report.report_id]
        if (entry) entry.judgeThinking = thinking.trim()
        else narrations.value[report.report_id] = { text: '', status: 'done', placeholder: true, judgeThinking: thinking.trim() }
        markNarrationsDirty()
      }
      save()
    } catch (e) {
      collector.flush(OTHER_USAGE)
      // 已經換了一局：舊的判定靜靜作廢
      if (epoch !== gameEpoch) return
      error.value = controller.signal.aborted
        ? judgeTimedOut
          ? `AI 判定逾時：${idleMs / 60000} 分鐘沒有任何回應，已經放棄（可以重試，或改用規則判定）`
          : '已取消 AI 判定（可以重試，或改用規則判定）'
        : `AI 判定失敗：${e instanceof Error ? e.message : String(e)}（可以重試，或改用規則判定）`
    } finally {
      clearTimeout(idle)
      if (judgeController === controller) judgeController = null
      if (epoch === gameEpoch) judging.value = false
    }
  }

  /**
   * 地點的名單潤飾：
   * - reason = 'enter'：踏入某座城鎮時的自動首波潤飾（同一局同一地點自動只發 1 次首波，優先涵蓋身邊人、全城生成店主職員、酒館候選與附近街坊；絕不在同城走路、即時時鐘推進或進出房間時連環補發零碎請求）
   * - reason = 'tavern'：打開酒館招募面板時，僅當今日酒館招募候選人（或酒館職員）仍有未潤飾生成角色時才按需補 1 次
   * - reason = 'focus'：玩家主動點開某位未潤飾生成 NPC 的對話或詳情時，按需為該角色（並順帶捎上當前可見未潤飾角色）補 1 次
   * - reason = 'manual'（預設，無參數呼叫）：潤飾一批當前在場／酒館未潤飾居民（保持既有程式介面與測試相容）
   */
  async function flavorRoster(opts?: { reason?: 'enter' | 'tavern' | 'focus' | 'manual'; targetId?: string }) {
    const s = state.value
    const settings = useSettings()
    if (!s || !settings.designs('roster')) return
    const loc = s.location
    const roster = s.rosters?.[loc]
    if (!roster || flavoring.has(loc)) return
    const reason = opts?.reason ?? 'manual'
    const epoch = gameEpoch
    const autoLocKey = `${epoch}|${loc}`
    if (reason === 'enter' && autoFlavoredLocations.has(autoLocKey)) return

    const src = settings.sourceFor('roster')
    const srcSig = `${src.provider}|${src.config.model}|${src.config.baseURL ?? ''}`
    const sessionFailKey = `${epoch}|${srcSig}`
    if (rosterFailedKeys.has(sessionFailKey)) return

    const excluded = new Set<string>(flavoringIds)
    if (reason === 'focus') {
      const tid = opts?.targetId
      const rec = tid ? s.npcs?.[tid] : undefined
      if (!tid || !rec || !rec.generated || rec.flavored || !!s.relationships?.[tid] || excluded.has(tid)) return
    }

    const tavernCandidateIds = s.taverns?.[loc]?.candidates.map((c) => c.npc) ?? []
    const hereList = here.value
    const nearIds = hereList.filter((p) => p.dist <= population.TALK_RANGE).map((p) => p.rec.id)
    const hereIds = hereList.map((p) => p.rec.id)

    if (reason === 'tavern') {
      const tavernCheckSet = new Set<string>([
        ...tavernCandidateIds,
        ...hereList.filter((p) => p.staff).map((p) => p.rec.id),
      ])
      const needTavern = population.unflavored(toRaw(s), loc).some((r) => tavernCheckSet.has(r.id) && !excluded.has(r.id))
      if (!needTavern) return
    }

    let priorityIds: string[]
    if (reason === 'focus' && opts?.targetId) {
      priorityIds = [opts.targetId, ...nearIds, ...tavernCandidateIds, ...hereIds]
    } else if (reason === 'tavern') {
      priorityIds = [...tavernCandidateIds, ...nearIds, ...hereIds]
    } else if (reason === 'enter') {
      const staffIds = population.unflavoredFacilityStaffIds(toRaw(s), loc)
      priorityIds = [...nearIds, ...staffIds, ...tavernCandidateIds, ...hereIds]
    } else {
      priorityIds = [...hereIds, ...tavernCandidateIds]
    }

    const batch = population.selectRosterFlavorBatch(toRaw(s), loc, {
      priorityIds,
      onlyPriority: true,
      excludeIds: excluded,
      limit: population.ROSTER_FLAVOR_BATCH_LIMIT,
    })
    if (!batch.length) {
      if (reason === 'enter') {
        if (autoFlavoredLocations.size > 200) autoFlavoredLocations.clear()
        autoFlavoredLocations.add(autoLocKey)
      }
      return
    }
    const sent = batch.map((r) => r.id)
    const prompt = buildRosterPrompt(s, loc, { ids: sent })
    if (!prompt) return
    flavoring.add(loc)
    for (const id of sent) flavoringIds.add(id)
    try {
      const { completeText } = await import('@/narrator/providers')
      const raw = extractJson(await completeText(src.provider, src.config, prompt, undefined, (u) => addUsage(OTHER_USAGE, u, originOf('roster', src)))) as { npcs?: population.NpcFlavor[] }
      if (epoch !== gameEpoch) return
      run((st) => population.applyRosterFlavor(st, loc, Array.isArray(raw.npcs) ? raw.npcs : [], sent))
      if (reason === 'enter') {
        if (autoFlavoredLocations.size > 200) autoFlavoredLocations.clear()
        autoFlavoredLocations.add(autoLocKey)
      }
    } catch (e) {
      if (epoch === gameEpoch) {
        if (rosterFailedKeys.size > 200) rosterFailedKeys.clear()
        rosterFailedKeys.add(sessionFailKey)
        error.value = `AI 潤飾居民失敗：${e instanceof Error ? e.message : String(e)}（先用預設的名字與設定）`
      }
    } finally {
      for (const id of sent) flavoringIds.delete(id)
      flavoring.delete(loc)
    }
  }
  const flavoring = new Set<string>()
  const flavoringIds = new Set<string>()
  const rosterFailedKeys = new Set<string>()
  const autoFlavoredLocations = new Set<string>()

  // 踏入新地點（或剛開啟居民 AI 潤飾開關）時自動執行一次首波居民潤飾（從 PeoplePanel 遷移至全域 store，確保未展開側欄時也會執行）；
  // 以純字串作為 watch 來源，杜絕返回新陣列實例在每次走步／時鐘跳動時誤觸發連環請求
  watch(
    () => {
      const s = state.value
      const settings = useSettings()
      return s ? `${sessionRev.value}|${s.location}|${settings.designs('roster') ? '1' : '0'}` : ''
    },
    (key) => {
      if (key && state.value && useSettings().designs('roster')) {
        void flavorRoster({ reason: 'enter' })
      }
    },
    { immediate: true },
  )

  const flavoringCommissions = new Set<string>()
  /** 臨時委託後台批次 AI 出題（單次輕量請求覆蓋本城新刷出的規則草稿，靜默失敗保留規則版） */
  async function flavorCityCommissions(locId?: string) {
    const s = state.value
    const settings = useSettings()
    if (!s || !settings.judgesWithAi()) return
    const targetLoc = locId || grid.currentArea(s).location || s.location
    if (!targetLoc) return
    const key = `${targetLoc}:${s.time.day}`
    if (flavoringCommissions.has(key)) return
    const drafts = (s.commissions ?? []).filter(
      (c) => c.location === targetLoc && c.status === 'offered' && !c.aiGenerated && c.createdDay === s.time.day,
    )
    if (!drafts.length) return
    const prompt = commissions.buildCommissionBatchPrompt(s, targetLoc, drafts)
    if (!prompt) return
    flavoringCommissions.add(key)
    const epoch = gameEpoch
    try {
      const { completeText } = await import('@/narrator/providers')
      const src = settings.sourceFor('judge')
      const text = await completeText(src.provider, src.config, prompt, undefined, (u) => addUsage(OTHER_USAGE, u, originOf('judge', src)))
      if (epoch !== gameEpoch || !state.value) return
      const applied = commissions.applyCommissionBatchAi(state.value, targetLoc, text)
      if (applied > 0) {
        stepTick.value++
        hereTick.value++
        save()
      }
    } catch {
      // 靜默保留規則產出的臨時委託，不打斷玩家體驗
    } finally {
      flavoringCommissions.delete(key)
    }
  }

  /** 商店：AI 開啟時請 AI 生成今天的交易清單（每間店每天一次，失敗時保留規則清單） */
  async function flavorShop(type: ShopType) {
    const s = state.value
    const settings = useSettings()
    if (!s || !settings.designs('shop') || shopRules.types[type]?.ai === false) return
    const shop = trade.shopState(s, type)
    if (shop.aiTried || shop.source === 'ai') return
    shop.aiTried = true
    save()
    try {
      const { completeText } = await import('@/narrator/providers')
      const src = settings.sourceFor('shop')
      const raw = extractJson(await completeText(src.provider, src.config, buildShopPrompt(s, type), undefined, (u) => addUsage(OTHER_USAGE, u, originOf('shop', src))))
      run((st) => trade.applyAiDeals(st, type, raw))
    } catch (e) {
      error.value = `AI 生成交易清單失敗：${e instanceof Error ? e.message : String(e)}（先用一般的商品清單）`
    }
  }

  /** 要打開哪一場談判的對話框（開始或繼續談判時設定，見 NegotiationPanel） */
  const negotiationFocus = ref<string | null>(null)
  /** 開始談判；AI 開啟時請 AI 依對象與情境生成談判方式 */
  async function startNegotiation(template: string, ctx: negotiation.NegotiationContext) {
    const n = run((s) => negotiation.startNegotiation(s, template, ctx))
    if (n) negotiationFocus.value = n.id
    const s = state.value
    const settings = useSettings()
    if (!n || !s || n.ai || !settings.designs('negotiation')) return n
    n.ai = true
    try {
      const { completeText } = await import('@/narrator/providers')
      const src = settings.sourceFor('negotiation')
      const raw = extractJson(await completeText(src.provider, src.config, buildNegotiationPrompt(s, n), undefined, (u) => addUsage(OTHER_USAGE, u, originOf('negotiation', src))))
      // 等 AI 的時候玩家可能已經放棄了（還沒談過的會從清單拿掉）
      if (state.value?.negotiations?.some((x) => x.id === n.id && x.status === 'open')) run((st) => negotiation.applyAiOptions(st, n.id, raw))
    } catch (e) {
      error.value = `AI 生成談判方式失敗：${e instanceof Error ? e.message : String(e)}（先用預設的談判方式）`
    }
    return n
  }

  function hire(npcId: string, offer: number, text: string) {
    const s = state.value
    if (!s) return
    const c = s.taverns?.[s.location]?.candidates.find((x) => x.npc === npcId)
    if (c && offer >= companions.askingFor(c)) return run((st) => companions.hireAtAsking(st, npcId, offer))
    return perform({ kind: 'hire', target: npcId, offer_cc: offer, text })
  }

  let debateStartAbort: AbortController | null = null
  let debateStartSeq = 0

  function cancelDebateLoading() {
    debateStartSeq += 1
    debateStartAbort?.abort()
    debateStartAbort = null
    debateLoading.value = false
    debateLoadingMeta.value = null
  }

  async function requestDebateAiText(
    prompt: { system: string; user: string },
    timeoutMs = 12000,
    externalSignal?: AbortSignal,
  ): Promise<string | null> {
    const settings = useSettings()
    if (!settings.ready('judge')) return null
    if (externalSignal?.aborted) return null
    const src = settings.sourceFor('judge')
    const session = sessionRev.value
    const ac = new AbortController()
    const onExternalAbort = () => ac.abort()
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
    const timer = window.setTimeout(() => ac.abort(), timeoutMs)
    let hardTimer: number | undefined
    try {
      const [{ completeText }, { compactReasoningConfig }] = await Promise.all([
        import('@/narrator/providers'),
        import('@/narrator/providerInfo'),
      ])
      if (ac.signal.aborted) return null
      const cfg = compactReasoningConfig(src.config, 'judge')
      const onUsage = (u: import('@/narrator/providerInfo').TokenUsage) => {
        if (session === sessionRev.value) addUsage(OTHER_USAGE, u, originOf('judge', src))
      }
      const hardTimeout = new Promise<null>((resolve) => {
        hardTimer = window.setTimeout(() => {
          ac.abort()
          resolve(null)
        }, timeoutMs + 800)
      })
      return await Promise.race([
        completeText(src.provider, cfg, prompt, ac.signal, onUsage),
        hardTimeout,
      ])
    } catch {
      return null
    } finally {
      window.clearTimeout(timer)
      if (hardTimer !== undefined) window.clearTimeout(hardTimer)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  }

  /** 輕量級 JSON 文本請求輔助（優先 judge，其次 narration；未設定或逾時安全回傳 null） */
  async function requestUtilityAiText(
    prompt: { system: string; user: string },
    timeoutMs = 20000,
  ): Promise<{ text: string | null; error?: string }> {
    const settings = useSettings()
    const feature: AiFeature | null = settings.ready('judge')
      ? 'judge'
      : settings.ready('narration')
        ? 'narration'
        : null
    if (!feature) return { text: null }
    if (feature === 'judge') {
      const raw = await requestDebateAiText(prompt, timeoutMs)
      if (raw !== null) return { text: raw }
      return { text: null, error: 'AI 請求暫時無回應，已改用離線記憶規則側寫' }
    }
    const src = settings.sourceFor(feature)
    const session = sessionRev.value
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const [{ completeText }, { compactReasoningConfig }] = await Promise.all([
        import('@/narrator/providers'),
        import('@/narrator/providerInfo'),
      ])
      const cfg = compactReasoningConfig(src.config, feature)
      const onUsage = (u: import('@/narrator/providerInfo').TokenUsage) => {
        if (session === sessionRev.value) addUsage(OTHER_USAGE, u, originOf(feature, src))
      }
      const text = await completeText(src.provider, cfg, prompt, ac.signal, onUsage)
      return { text }
    } catch (e) {
      return { text: null, error: e instanceof Error ? e.message : String(e) }
    } finally {
      clearTimeout(timer)
    }
  }

  /** 呼叫 AI 深度解讀指定 NPC 羈絆（含 100% 離線規則兜底）並寫回存檔 */
  async function refineBondWithAi(
    npcId: string,
  ): Promise<{ ok: boolean; insight?: bondAi.BondAiInsight; error?: string }> {
    const s = state.value
    if (!s) return { ok: false, error: '尚未開始遊戲' }
    const rel = s.relationships?.[npcId]
    if (!rel) return { ok: false, error: '找不到這位角色的人際關係紀錄' }
    bondWeb.ensureBondState(s, npcId)

    const session = sessionRev.value
    const prompt = bondAi.buildBondInsightPrompt(toRaw(s), npcId)
    const { text: raw, error: aiErr } = await requestUtilityAiText(prompt, 20000)

    if (session !== sessionRev.value || !state.value || !state.value.relationships?.[npcId]) {
      return { ok: false, error: '存檔狀態已變更，已略過寫入' }
    }

    const cur = state.value
    const curRel = cur.relationships![npcId]!
    const insight = raw
      ? bondAi.parseBondInsightResponse(raw, cur, npcId)
      : bondAi.buildRuleBondInsight(cur, npcId)
    bondAi.applyBondAiInsight(cur, npcId, insight)
    stepTick.value++
    save()
    flash(
      insight.source === 'ai'
        ? `✦ AI 已深度解讀你與${curRel.name}的羈絆心聲`
        : `已依共同記憶更新你與${curRel.name}的羈絆側寫`,
      2800,
    )
    return { ok: true, insight, ...(aiErr && insight.source === 'rules' ? { error: aiErr } : {}) }
  }

  /** 保持距離：中止該 NPC 當前進行中的關係轉變軌道並保存 */
  function cancelBondTransition(npcId: string): void {
    const s = state.value
    if (!s) return
    const rel = s.relationships?.[npcId]
    const prevTo = rel?.bond?.transition?.to
    const changed = bondWeb.cancelBondTransition(s, npcId)
    if (!changed) return
    stepTick.value++
    save()
    const toLabel = prevTo ? bondWeb.BOND_TYPE_META[prevTo].label : ''
    flash(
      rel
        ? `已選擇與${rel.name}保持現有分寸${toLabel ? `（中止往「${toLabel}」的轉變）` : ''}`
        : '已中止當前關係轉變',
      3000,
    )
  }

  /** 定情確立戀人：支援在隊同伴當面告白，以及非隨隊但戀人轉變進度已滿（awaitingCeremony）的 NPC 定情 */
  function confirmBondConfession(npcId: string): boolean {
    const s = state.value
    if (!s || !npcId || npcId === 'pc') return false
    if (s.combat) {
      flash('戰鬥中無法進行定情表白，請先結束戰鬥。', 3200)
      return false
    }
    if (storyRomance.hasStoryConfession(npcId)) {
      flash('該角色擁有專屬個人劇情表白事件，請透過其角色劇情完成定情。', 3600)
      return false
    }

    const stored = s.npcs?.[npcId]
    if (stored?.dead || stored?.hostile) return false

    const member = s.party.find((m) => m.id === npcId && !m.isPlayer)
    if (member) {
      if (member.bond === 'slave' || member.bond === 'captive' || member.bond === 'guest') return false
      const bond = bondWeb.ensureBondState(s, npcId)
      if (bond && (bond.type === 'enemy' || bond.type === 'rival')) return false
      if (campEvents.isLover(s, npcId)) {
        bondWeb.confirmRomanceBond(s, npcId, campEvents.isSpouse(s, npcId))
        stepTick.value++
        save()
        return true
      }
      const outcome = campEvents.resolveConfession(s, npcId, true, 'player')
      if (outcome.changed) {
        stepTick.value++
        hereTick.value++
        save()
        flash(outcome.banner, 4800)
        return true
      }
      return false
    }

    const rec = npcRecord(s, npcId)
    const rel = s.relationships?.[npcId] ?? (rec ? social.ensureRelationship(s, rec) : null)
    if (!rel) return false
    const bond = bondWeb.ensureBondState(s, npcId)
    if (!bond || bond.type === 'enemy' || bond.type === 'rival') return false
    if (!(bond.transition?.to === 'lover' && bond.transition.awaitingCeremony)) return false

    const reserveMember = (s.campReserve ?? []).find((m) => m.id === npcId && !m.isPlayer)
    if (reserveMember && reserveMember.bond === 'hired') reserveMember.bond = 'voluntary'

    const flags = (s.flags ??= {})
    const alreadySpouse = campEvents.isSpouse(s, npcId)
    delete flags[`camp:confess_declined:${npcId}`]
    if (!rel.toPlayer || !/戀人|恋人|情侶|情侣|伴侶|伴侣|配偶/.test(rel.toPlayer)) {
      rel.toPlayer = '彼此心意相通的戀人，已在長久的相伴與傾訴中互許深情。'
    }
    social.setAffinity(s, npcId, Math.min(100, (rel.affinity ?? 0) + 6))
    for (const e of s.campLog ?? []) {
      if (!e.consumed && e.npcId === npcId && (e.kind === 'confession' || e.kind === 'hired_to_partner')) {
        e.consumed = true
      }
    }
    const mem = social.addMemory(
      s,
      {
        time: { ...s.time },
        location: s.location,
        participants: ['pc', npcId],
        summary: `${partyEngine.pcOf(s).name}與${rel.name}敞開心扉互訴衷腸，正式定情確立戀人關係。`,
        importance: 3,
        bondTag: 'romance',
        indelible: true,
      },
      { allowBetrayal: false, targetNpcIds: [npcId] },
    )
    bondWeb.confirmRomanceBond(s, npcId, alreadySpouse, mem.id)
    stepTick.value++
    hereTick.value++
    save()
    flash(`♥ 你與 ${rel.name} 正式定情成為戀人！`, 4800)
    return true
  }

  /** 刷新全量 NPC 羈絆狀態（供關係網 UI 開啟或手動重算時呼叫） */
  function syncAllBonds(): void {
    const s = state.value
    if (!s) return
    bondWeb.ensureAllBondStates(s)
    stepTick.value++
    saveSoon(120)
  }

  /** 開啟／關閉「爵位與世界名聲」總覽面板 */
  function openNobilityPanel(): void {
    nobilityPanelOpen.value = true
  }
  function closeNobilityPanel(): void {
    nobilityPanelOpen.value = false
  }

  /** 開啟／關閉全局 5E「職業分支・子職業覺醒」面板（預設優先聚焦隊內首位可覺醒成員，否則聚焦主角） */
  function openSubclassDialog(memberId?: string): void {
    const s = state.value
    if (!s) return
    if (memberId && s.party.some((m) => m.id === memberId)) {
      subclassDialogMemberId.value = memberId
      return
    }
    const awakenable = s.party.find((m) => subclasses.needsSubclassChoice(m))
    const fallback = s.party.find((m) => m.isPlayer) ?? s.party[0]
    subclassDialogMemberId.value = awakenable?.id ?? fallback?.id ?? 'pc'
  }
  function closeSubclassDialog(): void {
    subclassDialogMemberId.value = null
  }

  /** 開啟《白鸛月報》報紙彈窗（確保當期已出刊並同步所有實景紅戳狀態、標記已讀與解鎖隱語暗號） */
  function openNewspaper(issueId?: string): void {
    const s = state.value
    if (!s) return
    const latest = newspaper.ensureCurrentNewspaperIssue(s)
    newspaperActions.syncNewspaperBindingsStatus(s)
    const target = (issueId ? s.worldNews?.issues.find((i) => i.id === issueId) : undefined) ?? latest
    newspaperTargetIssueId.value = target.id
    newspaperModalOpen.value = true
    const readRes = newspaperActions.markIssueRead(s, target.id)
    if (readRes.unlockedCodes.length > 0) {
      flash(`🗝️ 已記下《白鸛月報》隱語暗號（找事主套話 DC −3）！`, 3600)
    }
    syncWorldNewsBubblePool(s)
    stepTick.value++
    saveSoon(300)
    if ((target.polishStatus === 'offline' || target.polishStatus === 'pending') && useSettings().ready('life')) {
      void polishNewspaperIssueWithAi(target.id)
    }
  }

  function closeNewspaper(): void {
    newspaperModalOpen.value = false
  }

  /** 關閉左下角「新刊送達」輕提示（標記該期已通知，不重複彈出） */
  function dismissNewspaperToast(): void {
    const s = state.value
    if (!s?.worldNews) return
    s.worldNews.unnotifiedIssueId = undefined
    stepTick.value++
    saveSoon(300)
  }

  /** 一鍵追蹤／取消追蹤《白鸛月報》實景新聞（秘境線索同步寫入冒險筆記與地圖） */
  function trackNewspaperArticle(issueId: string, articleId: string): ReturnType<typeof newspaperActions.trackNewspaperArticle> {
    const s = state.value
    if (!s) return { ok: false, tracked: false, intelAdded: false }
    const res = newspaperActions.trackNewspaperArticle(s, issueId, articleId)
    if (res.ok) {
      stepTick.value++
      save()
      if (res.tracked) {
        flash(res.intelAdded ? '📌 已追蹤月報線索並標記至冒險筆記與地圖！' : '📌 已追蹤《白鸛月報》線索！', 2800)
      } else {
        flash('已取消追蹤該則月報線索。', 2200)
      }
    }
    return res
  }

  /** 一鍵剪報收藏／取消收藏至永久剪報簿 */
  function toggleNewspaperClipping(issueId: string, articleId: string): ReturnType<typeof newspaperActions.toggleClipping> {
    const s = state.value
    if (!s) return { ok: false, saved: false }
    const res = newspaperActions.toggleClipping(s, issueId, articleId)
    if (res.ok) {
      stepTick.value++
      save()
      flash(res.saved ? '✂️ 已剪報收藏至永久剪報簿！' : '已從剪報簿移除該則剪報。', 2400)
    }
    return res
  }

  /** 開通或續訂白鸛信鷹年度自動訂閱 */
  function subscribeNewspaper(): ReturnType<typeof newspaperActions.subscribeNewspaper> {
    const s = state.value
    if (!s) {
      return {
        ok: false,
        costCc: newspaperActions.NEWSPAPER_SUBSCRIPTION_COST_CC,
        message: '尚未開始遊戲',
      }
    }
    const res = newspaperActions.subscribeNewspaper(s)
    if (res.ok) {
      stepTick.value++
      save()
    }
    flash(res.ok ? `🦅 ${res.message}` : res.message, 3600)
    return res
  }

  /** 關閉《白鸛月報》並切入 3D 世界輿圖飛躍至指定城邦 */
  function flyToWorldLocation(locationId: string): void {
    newspaperModalOpen.value = false
    pendingWorldMapFocusLoc.value = locationId
  }

  /** 非阻塞背景 AI 自由原創導演與《白鸛月報》潤色（同步安全回寫動態大事件、時局摘要與街邊氣泡池，失敗靜默回退離線原文） */
  async function polishNewspaperIssueWithAi(issueId: string): Promise<boolean> {
    const capturedState = state.value
    if (!capturedState?.worldNews) return false
    const issue = capturedState.worldNews.issues.find((i) => i.id === issueId)
    if (!issue || issue.polishStatus === 'done') return false
    const guardKey = `${capturedState.seed}:${issue.id}`
    if (polishingNewspaperIds.has(guardKey)) return false
    const settings = useSettings()
    if (!settings.ready('life')) return false

    polishingNewspaperIds.add(guardKey)
    issue.polishStatus = 'pending'
    try {
      const src = settings.sourceFor('life')
      const prompt = newspaperAi.buildNewspaperPolishPrompt(capturedState, issue, settings.uiLanguage)
      const { completeText } = await import('@/narrator/providers')
      const raw = await completeText(
        src.provider,
        src.config,
        prompt,
        undefined,
        (u) => addUsage(OTHER_USAGE, u, originOf('life', src)),
      )
      if (state.value !== capturedState) return false
      const parsed = newspaperAi.parseNewspaperPolishResponse(raw)
      const applied = newspaperAi.applyNewspaperAiPolish(issue, parsed, capturedState)
      if (applied) {
        syncWorldNewsBubblePool(capturedState)
        stepTick.value++
        saveSoon(800)
      }
      return applied
    } catch {
      if (state.value === capturedState) {
        issue.polishStatus = 'failed'
      }
      return false
    } finally {
      polishingNewspaperIds.delete(guardKey)
    }
  }

  /** 向當前對話中的高階貴族 NPC 懇請簽發爵位引薦信 */
  function requestNobleEndorsement(npcId: string): { ok: boolean; reason?: string; endorsement?: import('@/engine/types').NobleEndorsement } {
    const s = state.value
    if (!s) return { ok: false, reason: '尚未開始遊戲' }
    const npc = npcRecord(s, npcId)
    if (!npc) return { ok: false, reason: '找不到這位人物' }
    const check = nobility.evaluateSponsorRequest(s, npc)
    if (!check.canRequest) {
      const msg = check.reason ?? '對方暫時不願為你具名引薦。'
      flash(`📜 ${msg}`, 3400)
      return { ok: false, reason: msg }
    }
    const granted = nobility.grantNobleEndorsement(s, npc, check.factionId, 'relation')
    if (!granted.ok || !granted.endorsement) {
      const msg = granted.reason ?? '簽發引薦信失敗。'
      flash(`📜 ${msg}`, 3200)
      return { ok: false, reason: msg }
    }
    const fid = check.factionId ?? granted.endorsement.factionId
    const fidLabel = nobility.factionLabelOf(fid)
    social.addMemory(
      s,
      {
        time: { ...s.time },
        location: s.location,
        participants: ['pc', npcId],
        summary: `${npc.name}為${partyEngine.pcOf(s).name}親筆簽發了${fidLabel}爵位引薦信，蓋下家族火漆印章。`,
        importance: 3,
        indelible: true,
      },
      { allowBetrayal: false, targetNpcIds: [npcId] },
    )
    stepTick.value++
    hereTick.value++
    save()
    flash(`📜 ${npc.name} 親筆簽發了【${fidLabel}】貴族引薦信！（保舉效力 T${granted.endorsement.sponsorTier}）`, 4800)
    return { ok: true, endorsement: granted.endorsement }
  }

  /** 在指定勢力正式舉行授勳儀式，晉升至下一爵階 */
  function promoteNobility(factionId: string): nobility.InvestitureResult {
    const s = state.value
    if (!s) return { ok: false, error: '尚未開始遊戲' }
    const res = nobility.performInvestiture(s, factionId)
    if (res.ok && res.rank) {
      stepTick.value++
      hereTick.value++
      save()
      const fname = res.factionName ?? nobility.factionLabelOf(factionId)
      flash(`👑 授勳大典禮成！你受封為【${fname}・${res.rank.label}】（世界名聲 +${res.fameGained ?? 0}）`, 5600)
    } else if (res.error) {
      flash(`👑 ${res.error}`, 3400)
    }
    return res
  }

  /** 領取指定勢力每 30 天的貴族領地俸祿 */
  function claimNobilityStipend(factionId: string): ReturnType<typeof nobility.claimNobilityStipend> {
    const s = state.value
    if (!s) return { ok: false, error: '尚未開始遊戲' }
    const res = nobility.claimNobilityStipend(s, factionId)
    if (res.ok) {
      stepTick.value++
      save()
      const fname = nobility.factionLabelOf(factionId)
      flash(`💰 已領取【${fname}】貴族領地俸祿 ${formatMoney(res.amountCc ?? 0)}！`, 3600)
    } else if (res.error) {
      flash(`💰 ${res.error}`, 3000)
    }
    return res
  }

  function finalizeDebateIfEnded() {
    const s = state.value
    const sess = activeDebate.value
    if (!s || !sess || sess.status === 'ongoing' || sess.settled) return null
    const res = debate.settleDebateSession(s, sess)
    stepTick.value++
    hereTick.value++
    save()

    // 若是「自由自訂目的」勝出且已連上 AI：追加一次安全白名單兌現裁定，讓自由目的也能產生真實遊戲收穫！
    const npc = debate.resolveDebateNpcRecord(s, sess.npcId)
    if (res.goalExecution?.needsFreeAiFulfill && npc && useSettings().ready('judge')) {
      sess.freeFulfillPending = true
      void (async () => {
        try {
          const raw = await requestDebateAiText(
            debateAi.buildDebateFreeFulfillPrompt(s, sess, npc),
            10000,
          )
          if (raw) {
            const verdict = debateAi.parseDebateFreeFulfillResponse(raw)
            if (verdict) {
              const notes = debateGoals.applyFreeDebateFulfillment(
                s,
                npc,
                sess.socialTier,
                sess.winType ?? 'logic',
                verdict,
                res.report,
              )
              if (verdict.fulfillSummary) {
                notes.unshift(verdict.fulfillSummary)
              }
              if (notes.length) {
                sess.freeFulfillNotes = notes
                const extraLine = `✨ 自由約定兌現：${notes.join('；')}`
                sess.summaryText = `${sess.summaryText ?? ''}\n${extraLine}`
                res.report.outcome.summary = sess.summaryText
                res.report.narration.focus = [...(res.report.narration.focus ?? []), extraLine]
                stepTick.value++
                hereTick.value++
                save()
              }
            }
          }
        } finally {
          sess.freeFulfillPending = false
          if (useSettings().ready('narration')) {
            void narrate(res.report)
          }
        }
      })()
      return res
    }

    if (useSettings().ready('narration')) {
      void narrate(res.report)
    }
    return res
  }

  function openDebateDeckDialog() {
    const s = state.value
    if (s) debate.ensureDebateProfile(s)
    debateDeckDialogOpen.value = true
  }

  function closeDebateDeckDialog() {
    debateDeckDialogOpen.value = false
  }

  async function startDebate(
    npcId: string,
    opts: {
      playerGoal: string
      goalKind?: debateGoals.DebateGoalKind
      commissionId?: string
      enemyGoal?: string
      contextKind?: debate.DebateSession['contextKind']
      hasLeverage?: boolean
      ignoreCooldown?: boolean
    },
  ): Promise<{ ok: true; session: debate.DebateSession } | { ok: false; error: string }> {
    const s = state.value
    if (!s) return { ok: false, error: '尚未開始遊戲' }
    if (activeDebate.value) return { ok: false, error: '目前已在進行一場舌戰' }
    if (debateLoading.value) return { ok: false, error: '正在準備舌戰對峙中' }
    if (s.combat) return { ok: false, error: '戰鬥中無法發起舌戰' }
    const npc = debate.resolveDebateNpcRecord(s, npcId)
    if (!npc) return { ok: false, error: '找不到交涉對象' }
    const blockedMsg = !opts.ignoreCooldown ? debate.debateCooldownBlocked(s, npcId) : null
    if (blockedMsg) {
      flash(blockedMsg, 3000)
      return { ok: false, error: blockedMsg }
    }
    const playerGoal = (opts.playerGoal || '').trim() || `說服${npc.name}同意你的請求`
    closeNpcDialogue(false)
    const archetype = debate.inferDebateArchetype(npc)
    const socialTier = debate.inferDebateSocialTier(npc)
    const socialTierLabel = debate.SOCIAL_TIER_META[socialTier].label
    const venue = debate.inferDebateVenue(s)
    const pc = partyEngine.pcOf(s)
    const playerClassName = classes[pc.class] ? classDef(pc.class).name : pc.class
    debateLoading.value = true
    debateLoadingMeta.value = {
      npcId: npc.id,
      npcName: npc.name,
      npcTitle: npc.occupation || socialTierLabel,
      npcLevel: Math.max(1, npc.level || 1),
      archetype,
      socialTier,
      socialTierLabel,
      playerName: pc.name,
      playerLevel: Math.max(1, pc.level || 1),
      playerClassName,
      playerGoal,
      venueKind: venue.venueKind,
      venueName: venue.venueName,
      stage: 'analyzing',
    }
    debatePlayerBubble.value = null
    debateEnemyBubble.value = null
    const introStartedAt = performance.now()
    const startToken = ++debateStartSeq
    const startAc = new AbortController()
    debateStartAbort = startAc
    try {
      const fallback = debate.buildRuleDebateOpening(s, npc, playerGoal)
      let opening = fallback
      const raw = await requestDebateAiText(
        debateAi.buildDebateOpeningPrompt(s, npc, playerGoal),
        11000,
        startAc.signal,
      )
      if (startToken !== debateStartSeq) return { ok: false, error: '已取消舌戰準備' }
      if (raw) {
        opening = debateAi.parseDebateOpeningResponse(raw, s, npc, playerGoal)
      }
      const sess = debate.createDebateSession(s, npcId, {
        playerGoal,
        goalKind: opts.goalKind,
        commissionId: opts.commissionId,
        enemyGoal: opts.enemyGoal,
        contextKind: opts.contextKind ?? 'npc_talk',
        hasLeverage: opts.hasLeverage,
        opening,
      })
      const elapsed = performance.now() - introStartedAt
      if (elapsed < 1350) {
        await new Promise((r) => window.setTimeout(r, 1350 - elapsed))
      }
      if (startToken !== debateStartSeq) return { ok: false, error: '已取消舌戰準備' }
      activeDebate.value = sess
      debateEnemyBubble.value = opening.openingLine
      save()
      if (debateLoadingMeta.value) {
        debateLoadingMeta.value = { ...debateLoadingMeta.value, stage: 'ready' }
      }
      await new Promise((r) => window.setTimeout(r, 520))
      return { ok: true, session: sess }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '舌戰啟動失敗'
      console.error('[debate] startDebate failed:', e)
      flash(`舌戰未能開啟：${msg}`, 3400)
      return { ok: false, error: msg }
    } finally {
      if (startToken === debateStartSeq) {
        debateStartAbort = null
        debateLoading.value = false
        debateLoadingMeta.value = null
      }
    }
  }

  function switchDebatePreset(preset: debate.DebatePresetId) {
    const s = state.value
    if (!s) return
    const profile = debate.ensureDebateProfile(s)
    const deck = debate.buildPresetDebateDeck(s, preset)
    try {
      debate.setActiveDebateDeck(s, deck)
      profile.activePreset = preset
      if (activeDebate.value && activeDebate.value.phase === 'opening') {
        debate.syncSessionDeckBeforeStart(s, activeDebate.value)
      }
      save()
    } catch (e) {
      flash(e instanceof Error ? e.message : '切換牌組預設失敗', 2400)
    }
  }

  function saveDebateDeck(cardIds: string[]): { ok: boolean; error?: string } {
    const s = state.value
    if (!s) return { ok: false, error: '尚未開始遊戲' }
    try {
      debate.setActiveDebateDeck(s, cardIds)
      if (activeDebate.value && activeDebate.value.phase === 'opening') {
        debate.syncSessionDeckBeforeStart(s, activeDebate.value)
      }
      save()
      flash('話術牌組已儲存！', 2200)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : '儲存牌組失敗' }
    }
  }

  function flipDebateCoin(): { winner: 'player' | 'enemy'; note: string } | null {
    const sess = activeDebate.value
    if (!sess || sess.phase !== 'opening') return null
    const res = debate.resolveCoinFlipAndBegin(sess)
    debatePlayerBubble.value = res.winner === 'player' ? '先聲奪人，請聽我說！' : '不急，先聽聽你的論點。'
    if (res.winner === 'enemy') {
      debateEnemyBubble.value = '哼，那就先讓你見識我的道理！'
    }
    finalizeDebateIfEnded()
    return res
  }

  function playDebateCardAction(cardUid: string, targetArgUid?: string): { ok: boolean; error?: string } {
    const sess = activeDebate.value
    if (!sess) return { ok: false, error: '沒有進行中的舌戰' }
    const res = debate.playDebateCard(sess, cardUid, targetArgUid)
    if (!res.ok) {
      if (res.feedback) flash(res.feedback, 2200)
      return { ok: false, error: res.feedback }
    }
    if (sess.lastPlayerBubble) {
      debatePlayerBubble.value = sess.lastPlayerBubble
    }
    if (sess.lastEnemyBubble) {
      debateEnemyBubble.value = sess.lastEnemyBubble
    }
    finalizeDebateIfEnded()
    return { ok: true }
  }

  async function submitDebateInterjection(rawText: string): Promise<{ ok: boolean; error?: string }> {
    const s = state.value
    const sess = activeDebate.value
    if (!s || !sess) return { ok: false, error: '沒有進行中的舌戰' }
    if (sess.phase !== 'player_turn' || sess.status !== 'ongoing') return { ok: false, error: '目前不是你的回合' }
    if (sess.freeInterjectionsLeft <= 0) return { ok: false, error: '本場舌戰自由插嘴次數已用完' }
    const text = rawText.trim()
    if (text.length < 2) return { ok: false, error: '請至少輸入一句話術' }
    if (debateInterjecting.value) return { ok: false, error: '正在判定上一句插嘴…' }
    debateInterjecting.value = true
    debatePlayerBubble.value = text.slice(0, 32)
    try {
      let verdict = debateAi.buildRuleDebateInterjection(sess, text)
      const raw = await requestDebateAiText(debateAi.buildDebateInterjectionPrompt(s, sess, text), 10000)
      if (raw) {
        verdict = debateAi.parseDebateInterjectionResponse(raw, sess, text)
      }
      const res = debate.applyDebateInterjection(sess, text, verdict)
      if (!res.ok) return { ok: false, error: res.feedback }
      debateEnemyBubble.value = verdict.npcReply.slice(0, 32)
      finalizeDebateIfEnded()
      return { ok: true }
    } finally {
      debateInterjecting.value = false
    }
  }

  function endDebateTurn() {
    const sess = activeDebate.value
    if (!sess || sess.phase !== 'player_turn' || sess.status !== 'ongoing') return
    const beforeLogLen = sess.logs.length
    try {
      debate.endPlayerTurnAndResolveEnemy(sess)
    } catch (e) {
      console.error('[debate] endDebateTurn failed:', e)
      flash('敵方回合結算異常，已自動切回你的回合', 2800)
    } finally {
      if (sess.status === 'ongoing' && sess.phase !== 'player_turn') {
        debate.startPlayerTurn(sess)
      }
    }
    if (sess.lastEnemyBubble) {
      debateEnemyBubble.value = sess.lastEnemyBubble
    } else {
      const enemyLogs = sess.logs.slice(beforeLogLen).filter((l) => l.actor === 'enemy')
      if (enemyLogs.length > 0) {
        debateEnemyBubble.value = enemyLogs[enemyLogs.length - 1]!.quote || enemyLogs[enemyLogs.length - 1]!.text.slice(0, 44)
      }
    }
    finalizeDebateIfEnded()
  }

  function forfeitDebateAction() {
    const sess = activeDebate.value
    if (!sess || sess.status !== 'ongoing') return
    debate.forfeitDebate(sess)
    debatePlayerBubble.value = '今日先到此為止，告辭！'
    finalizeDebateIfEnded()
  }

  function claimDebateInsightAction(cardId: string | null) {
    const s = state.value
    const sess = activeDebate.value
    if (!s || !sess || sess.insightClaimed) return
    const res = debate.claimDebateInsight(s, sess, cardId)
    save()
    flash(res.summary, 3600)
  }

  function closeDebate() {
    debateStartSeq++
    debateStartAbort?.abort()
    debateStartAbort = null
    debateLoading.value = false
    debateLoadingMeta.value = null
    debateDeckDialogOpen.value = false
    finalizeDebateIfEnded()
    activeDebate.value = null
    debatePlayerBubble.value = null
    debateEnemyBubble.value = null
    if (dialogueNpcId.value) closeNpcDialogue(false)
  }

  function syncDebateSpectators(names: string[]) {
    const sess = activeDebate.value
    if (!sess) return
    const unique = Array.from(new Set([...sess.spectatorNames, ...names])).slice(0, 20)
    sess.spectatorNames = unique
    sess.spectatorCount = Math.max(names.length, unique.length)
  }

  /** 畫面（元件）裡出的程式錯誤：也用錯誤泡泡顯示（main.ts 的 app.config.errorHandler） */
  let reportingBug = false
  function reportBug(e: unknown, doing: string) {
    if (reportingBug || !(e instanceof Error)) return
    reportingBug = true
    try {
      error.value = isProgramError(e) ? programErrorText(e, { version: __APP_VERSION__, doing, where: bugWhere(state.value) }) : e.message
    } finally {
      reportingBug = false
    }
  }

  return {
    toasts,
    dismissToast,
    reportBug,
    /** 在動作的保護下改狀態：出錯時還原、顯示訊息（測試與少數元件用） */
    runAction: run,
    async storyRequest(
      feature: 'judge'|'narration',
      prompt: {system:string;user:string},
      signal:AbortSignal,
      hooks?: { onChunk?: (chunk: string) => void; onThinking?: (chunk: string) => void },
    ){
      const settings=useSettings()
      if(!settings.ready(feature)) throw Error('請先設定判定及敘事模型來源')
      const src=settings.sourceFor(feature)
      const session=sessionRev.value
      const [{completeText}, {compactReasoningConfig}]=await Promise.all([
        import('@/narrator/providers'),
        import('@/narrator/providerInfo'),
      ])
      const cfg = compactReasoningConfig(src.config, feature === 'judge' ? 'judge' : 'prose')
      const onUsage = (u: import('@/narrator/providerInfo').TokenUsage) => {
        if(session===sessionRev.value)addUsage(OTHER_USAGE,u,originOf(feature,src))
      }
      try {
        return await completeText(src.provider, cfg, prompt, signal, onUsage, hooks?.onThinking, hooks?.onChunk)
      } catch (e) {
        // 若精簡思考參數觸發特定中轉站／模型 400 不相容或思考耗盡額度，回退以玩家原始來源配置（且去掉思考開關覆寫）再重試一次
        const msg = e instanceof Error ? e.message : String(e)
        const shouldRetryRaw = !signal.aborted && (
          /思考耗盡|thinking|reasoning|budget|400|invalid|unsupported|unknown.*param/i.test(msg)
        )
        if (shouldRetryRaw && (cfg.reasoning !== src.config.reasoning || cfg.maxTokens !== src.config.maxTokens)) {
          const fallbackCfg = { ...src.config, showThinking: false }
          return completeText(src.provider, fallbackCfg, prompt, signal, onUsage, hooks?.onThinking, hooks?.onChunk)
        }
        throw e
      }
    },
    undoReports, redoInput, undo, redo, dismissRedo: () => (redoInput.value = null),
    state, pendingEventsList, activeEventsList, sessionRev, narrations, error, saveWarning, flushed, pc, here, hereBase, area, cell, trackableTasks, activeTrackedTask, resumeMeta, hasProgress, continueGame, toHome, judging, intent, actionTargets, usage, totalUsage, usageBySource, slots, notice, flash, bump, bumpText, makeRoom, requireRoom,
    usageCollector, originOf,
    refreshSlots, saveToSlot, quickSave, quickLoad, loadSlot, deleteSlot, renameSlot, exportFile, previewImport, importFile, prunePortraits,
    start, purgeDemoSaves, generatingChain, chainStatus, chainError, lastGeneratedChainCot, acceptQuestChain, cancelQuestChainGeneration, declineQuestChain, clearGeneratedChainCot, reset, promptFor, composeFor, composeJudgePreview, narrate, narrateWith, continueNarration, continueBlock, lastNarratedReportId, cancelNarration,
    perform, judge, cancelJudge, flavorRoster, hire, flavorShop, startNegotiation, negotiationFocus,
    // 商店、談判、行囊
    shopState: (type: ShopType) => run((s) => trade.shopState(s, type)),
    buyDeal: (type: ShopType, id: string, qty = 1) => run((s) => trade.buyDeal(s, type, id, qty)),
    sellItem: (type: ShopType, name: string, qty: number) => run((s) => trade.sellItem(s, type, name, qty)),
    bargain: (type: ShopType, dealId: string, text: string) => perform({ kind: 'bargain', target: trade.bargainTarget(type, dealId), text }),
    /** 購物車：結帳（一次買賣）、整車交涉（offer：想付多少，負數是想收多少；不填照倍率） */
    checkout: (type: ShopType, cart: trade.Cart) => run((s) => trade.checkoutCart(s, type, cart)),
    bargainCart: (type: ShopType, cart: trade.Cart, text: string, offer?: number) => perform({ kind: 'bargain', target: trade.cartBargainTarget(type, cart), text, ...(offer !== undefined ? { offer_cc: offer } : {}) }),
    chooseOption: (id: string, option: string) => run((s) => negotiation.chooseOption(s, id, option)),
    negotiateFreely: (id: string, text: string, use?: { member: string; ability: string }) =>
      perform({ kind: 'negotiation', target: id, text, ...(use ? { use } : {}) }),
    abandonNegotiation: (id: string) => run((s) => negotiation.abandonNegotiation(s, id)),
    useItem: (name: string, member: string) => run((s) => inventory.useItem(s, name, member)),
    /** 戰鬥外施放治療、護盾類的能力（fieldCast.ts）：只記一行，不交給 AI 描寫 */
    castOutsideCombat: (caster: string, ability: string, target?: string) => run((s) => fieldCast.castOutsideCombat(s, caster, ability, target), { narrate: false }),
    readIntel: (name: string) => run((s) => inventory.readIntelItem(s, name)),
    eatMeal: (id: string) => run((s) => meals.eatMeal(s, id)),
    /** 在酒館打聽（線索池的隱藏線索） */
    askAround: () => run((s) => askAround(s)),
    equipItem: (name: string, member: string, slot?: GearSlot) => run((s) => inventory.equipItem(s, name, member, slot)),
    unequipItem: (member: string, slot: GearSlot) => run((s) => inventory.unequipItem(s, member, slot)),
    // 套裝（gearSets.ts）：存、覆蓋、改名、刪除、改一格、換上
    saveGearSet: (member: string, name?: string) => run((s) => gearSets.saveGearSet(s, member, name)),
    overwriteGearSet: (member: string, index: number) => run((s) => gearSets.overwriteGearSet(s, member, index)),
    renameGearSet: (member: string, index: number, name: string) => run((s) => gearSets.renameGearSet(s, member, index, name)),
    deleteGearSet: (member: string, index: number) => run((s) => gearSets.deleteGearSet(s, member, index)),
    setGearSetSlot: (member: string, index: number, slot: GearSlot, mode: gearSets.GearSetMode) => run((s) => gearSets.setGearSetSlot(s, member, index, slot, mode)),
    applyGearSet: (member: string, index: number) => run((s) => gearSets.applyGearSet(s, member, index)),
    // 拘束具的鎖（雙面效應）
    lockGear: (member: string, slot: GearSlot, lock: string) => run((s) => inventory.lockGear(s, member, slot, lock)),
    unlockGear: (member: string, slot: GearSlot) => run((s) => inventory.unlockGear(s, member, slot)),
    // 自己鎖上的拘束具的鑰匙：交給同伴或主人保管、請對方還回來、丟掉
    giveKey: (member: string, slot: GearSlot, holder: string) => run((s) => inventory.giveKey(s, member, slot, holder)),
    takeKeyBack: (member: string, slot: GearSlot) => run((s) => inventory.takeKeyBack(s, member, slot)),
    discardKey: (member: string, slot: GearSlot) => run((s) => inventory.discardKey(s, member, slot)),
    // 鑰匙與脫縛（別人鎖上的拘束具）
    useKey: (member: string, slot: GearSlot, key: string) => run((s) => inventory.useKey(s, member, slot, key)),
    tryUnbind: (member: string, slot: GearSlot) => perform({ kind: 'unbind', target: `${member}:${slot}`, text: '' }),
    // 陷阱鎖：在鐵匠鋪花錢剪掉
    cutLock: (member: string, slot: GearSlot) => run((s) => restraints.cutLock(s, member, slot)),
    uncurse: (member: string, slot: GearSlot) => run((s) => restraints.uncurse(s, member, slot)),
    // 主人是工具人：親密度夠高時直接解約、換主人
    masterRelease: () => run((s) => masterTool.masterRelease(s)),
    masterTransfer: (npc: string) => run((s) => masterTool.masterTransfer(s, npc)),
    // 主僕關係：主角和主人、或和自己的奴隸說開兩人之間真正的關係（bondStyle.ts）
    setBond: (npc: string, style: BondStyle) => run((s) => bondStyle.setBond(s, npc, style)),
    /** 自願為奴：在刻印師那裡，同伴答應成為主角的奴隸（voluntarySlave.ts） */
    takeVoluntarySlave: (npc: string, mark: slavery.MarkChoice, style: BondStyle) => run((s) => takeVoluntarySlave(s, npc, mark, style)),
    /** 主動認主：請信任自己的人收下自己（selfPledge.ts） */
    pledgeSelf: (npc: string, mark: slavery.MarkChoice, style: BondStyle) => run((s) => pledgeSelf(s, npc, mark, style)),
    editProfile: (patch: ProfilePatch) => run((s) => editProfile(player(s), patch)),
    // 旅行：畫出旅途的單行道，一格一天往前走（road.ts）
    travel: (to: string, intent?: string) => run((s) => road.startJourney(s, to, intent), { onMap: true }),
    /** 大世界快速旅行：偵察下一段路是否有事件／伏擊（類《天國：拯救》減速聚焦預覽） */
    peekRoadEncounter: () => (state.value ? road.peekNextRoadEncounter(state.value) : null),
    /** 大世界快速旅行：選擇「不參與」或倒計時結束後默認繞過眼前事件，繼續向終點行動 */
    bypassRoadEncounter: (reason: 'manual' | 'timeout' = 'manual') => run((s) => afterMove(s, road.bypassRoadEncounter(s, reason)), { onMap: true, skipSnapshot: true, saveDelayMs: 2500 }),
    /** 大世界快速旅行：記錄頂欄滾動過的旅途日常片段（不影響數值，抵達後統一發給 AI 寫正文） */
    noteTravelAmbient: (text: string) => {
      if (state.value?.road) road.recordAmbientActivity(state.value, text)
    },
    /** 大世界快速旅行：選擇「參與」進入隨機生成的局部遭遇地圖 */
    engageRoadEncounter: () => run((s) => afterMove(s, road.engageRoadEncounter(s)), { onMap: true, saveDelayMs: 1200 }),
    /** 大世界快速旅行兜底：位置已經推到終點卻還沒結算（例如繞過終點格的事件）時，強制結算抵達，避免進度條卡死 */
    arriveJourney: () => run((s) => (s.road ? afterMove(s, { report: road.finishJourney(s) }) : {}), { onMap: true }),
    /** 一路往前走，遇到事件、戰鬥或抵達時停下 */
    walkRoad: () => run((s) => {
      for (let i = 0; i < 80; i++) {
        if (!s.road || s.side || s.roadEvent || s.parasiteEvent || s.pregnancyEvent || s.pendingBirth || s.pendingBroodBirth || s.combat || s.pendingMasterEvent || s.standoff || s.pendingAction || story.blockingNode(s)) return {}
        const r = afterMove(s, grid.move(s, 1, 0))
        if (r.report || r.combat || s.roadEvent || s.pendingMasterEvent || s.parasiteEvent || s.pregnancyEvent || s.pendingBirth || s.pendingBroodBirth) return r
      }
      return {}
    }),
    answerRoadEvent: (i: number) => run((s) => {
      const title = s.roadEvent ? (road.roadTemplate(s.roadEvent.template)?.title ?? '旅途事件') : '旅途事件'
      const r = road.answerRoadEvent(s, i)
      if (r && 'report_id' in r) maybeOfferChainAfterEvent(s, 'road', title, r)
      return r
    }, { saveDelayMs: 1200 }),
    answerTownEvent: (i: number) => run((s) => {
      const title = townEvents.pendingTownEvent(s)?.title ?? '城鎮事件'
      const r = townEvents.answerTownEvent(s, i)
      if (r && 'report_id' in r) maybeOfferChainAfterEvent(s, 'town', title, r)
      return r
    }),
    answerDungeonEvent: (i: number) => run((s) => {
      const title = dungeonEvents.pendingDungeonEvent(s)?.title ?? '地下城事件'
      const r = dungeonEvents.answerDungeonEvent(s, i)
      maybeOfferChainAfterEvent(s, 'dungeon', title, r)
      return r
    }),
    answerLeadEvent: (i: number) => run((s) => {
      const title = leadEvents.pendingLeadEvent(s)?.title ?? '線索事件'
      const r = leadEvents.answerLeadEvent(s, i)
      if (r && 'report_id' in r) maybeOfferChainAfterEvent(s, 'lead', title, r)
      return r
    }),
    /** 察覺到的陷阱：主動觸發或繞過（存檔規則 trapLure） */
    acceptTrapLure: () => run((s) => dungeonEvents.acceptTrapLure(s)),
    acceptClassRebalance: () => run((s) => flash(classRebalance.applyClassRebalance(s), 6000)),
    declineClassRebalance: () => run((s) => classRebalance.declineClassRebalance(s)),
    declineTrapLure: () => run((s) => dungeonEvents.declineTrapLure(s)),
    answerParasiteEvent: (i: number) => run((s) => parasiteEvents.answerParasiteEvent(s, i)),
    /** 懷孕與嬰兒（docs/FAMILY.md）：生產、通知、神殿的診察、育幼院、把孩子送到別的地方 */
    answerPregnancyEvent: (i: number) => run((s) => pregnancyEvents.answerPregnancyEvent(s, i)),
    answerBirth: (how: 'temple' | 'self', name?: string, place?: string) => run((s) => pregnancy.answerBirth(s, how, name, place)),
    deliverBirth: (how: 'temple' | 'self') => run((s) => pregnancy.deliverBirth(s, how)),
    confirmBabyNaming: (name?: string, placeId?: string) => run((s) => pregnancy.confirmBabyNaming(s, name, placeId)),
    milk: (id: string) => run((s) => lactation.milk(s, id)),
    answerBroodBirth: (how: brood.BroodHow, fate?: brood.OffspringFate) => run((s) => brood.answerBroodBirth(s, how, fate)),
    extractBrood: (id: string) => run((s) => brood.extractBrood(s, id)),
    acknowledgeFamilyNotices: () => run((s) => pregnancy.acknowledgeFamilyNotices(s)),
    templeCheckup: () => run((s) => pregnancy.templeCheckup(s)),
    payNursery: (days = 0) => run((s) => children.payNursery(s, days)),
    visitChild: (id: string) => run((s) => children.visitChild(s, id)),
    moveChild: (id: string, to: Parameters<typeof children.moveChild>[2]) => run((s) => children.moveChild(s, id, to)),
    carryChild: (id: string, carrierId?: string) => run((s) => children.carryChild(s, id, carrierId)),
    renameChild: (id: string, name: string) => run((s) => { children.renameChild(s, id, name) }),
    marryCompanion: (npcId: string, venue: marriage.WeddingVenue, vow?: string) => run((s) => {
      const res = marriage.marryCompanion(s, npcId, { venue, vow })
      bondWeb.confirmRomanceBond(s, npcId, true)
      return res.report
    }),
    triggerParasite: (id: string) => run((s) => parasiteEvents.triggerTamed(s, id)),
    cureParasite: (id: string) => run((s) => parasiteEvents.cureParasite(s, id)),
    reinkParasite: (id: string, kind: 'curse' | 'covered') => run((s) => parasiteEvents.reinkAtCarver(s, id, kind)),
    leaveSide: () => run((s) => road.leaveSide(s)),
    leaveSpecial: () => run((s) => specialMaps.leaveSpecial(s), { onMap: true }),
    leavePark: () => run((s) => leavePark(s), { onMap: true }),
    charmGatePass: () => run((s) => charmGatePass(s)),
    startArena: (ring: string, opts: { restraint?: string; wager?: boolean }) => run((s) => startArena(s, ring, opts)),
    fuseGear: (weapon: string, restraint: string) => run((s) => fuseGear(s, weapon, restraint)),
    splitGear: (name: string) => run((s) => splitGear(s, name)),
    placeBid: (index: number, amount: number) => run((s) => placeBid(s, index, amount)),
    consign: (name: string) => run((s) => consign(s, name)),
    rest: () => run(town.rest),
    shortRest: (spend?: Record<string, number>) => run((s) => rest.shortRest(s, spend)),
    /** 長休；有寫互動內容時，長休後接著進行「長休時的互動」（主動行動） */
    longRest: async (place: rest.RestPlace, talk?: { text: string; target?: string }) => {
      const withTalk = !!talk?.text.trim()
      // 有互動時，長休本身不另外寫敘事：和互動合成一段（互動的報告會帶上長休的經過）
      // 野外紮營可能被襲擊（回傳戰鬥）：被襲擊時不做長休時的互動
      const report = run((s) => (place === 'camp' ? rest.campRest(s) : rest.longRest(s, place)), { narrate: !withTalk })
      if (report && 'report_id' in report && state.value) {
        const locId = grid.currentArea(state.value).location || state.value.location
        void flavorCityCommissions(locId)
      }
      if (report && 'report_id' in report && withTalk) await perform({ kind: 'rest_talk', text: talk!.text, ...(talk!.target ? { target: talk!.target } : {}) })
      return report
    },
    campTheatre,
    campDramaBg,
    campApiAlert,
    raiseAiAlert,
    setGalgameAiHooks,
    buildGalgameContextFor,
    trackGalgameUsage,
    commitGalgameNarrative,
    inCampMap,
    campLogEntries,
    /** 啟動非阻塞長休全流程：立刻秒進該地點專屬營地地圖讓玩家自由整備互動，同時在後台靜默醞釀 AI 夜話，就緒後彈出輕提醒隨時進入 Galgame 動畫 */
    startCampLongRest: async (preferredPlace?: rest.RestPlace, opts?: { fromInnNpc?: boolean }): Promise<boolean> => {
      const s = state.value
      if (!s || s.combat) return false
      if (campMaps.isInCampMap(s)) {
        return false
      }
      // 推斷本次長休地點（旅店／安全房／自家／紮營；在聚落內即使未剛好踩在旅店格也允許就近回旅店長休）
      const c = grid.currentCell(s)
      const a = grid.currentArea(s)
      const place: rest.RestPlace = preferredPlace
        ?? (rest.isAtInn(s)
          ? 'inn'
          : c.kind === 'safe'
            ? 'safe'
            : a.kind === 'home'
              ? 'home'
              : rest.canCampHere(s)
                ? 'camp'
                : a.kind === 'settlement'
                  ? 'inn'
                  : 'camp')
      const blocked = rest.longRestBlocked(s, place, opts)
      if (blocked) {
        error.value = blocked
        flash(blocked, 3500)
        return false
      }
      if (place === 'inn' && s.money_cc < rest.innCost(s)) {
        error.value = `旅費不足（需要 ${rest.innCost(s)} 銅幣）`
        flash(error.value, 3500)
        return false
      }
      if ((place === 'safe' || place === 'camp') && (s.inventory.find((i) => i.name === '乾糧')?.qty ?? 0) < s.party.length) {
        error.value = `乾糧不足（需要 ${s.party.length} 份）`
        flash(error.value, 3500)
        return false
      }

      campEvents.syncCampLogMilestones(s)
      const plan = campEvents.planCampNight(s)
      playCampNightStart()

      // 不再鎖死全屏進度條：立刻秒進該地點專屬營地地圖，讓玩家可邊逛、邊煮夜宵／磨刀／擲骰／找隊友聊天！
      campMaps.enterCampMap(s, place, [])
      campTheatre.value = null
      campApiAlert.value = null
      save()
      // 營房教程使用固定夜話，避免背景夜話及 API 提示搶佔演出。
      const runeTutorial = place === 'barracks' && s.origin === 'deprived' && hasFlag(s, 'deprived_tutorial_camp_started') && !hasFlag(s, 'deprived_tutorial_dice_done')
      if (!runeTutorial) {
        flash('已進入長休營地——可自由與隊友交流或進行營地整備；今夜夜話正在後台醞釀，就緒後會提醒你！', 5000)
        launchCampDramaBackground(s, place, plan)
      }
      return true
    },
    /** 玩家在長休／對話慢回應彈窗點「繼續等待」或「知道了」：暫時關閉彈窗，若仍在等待中則延後 30 秒再檢視 */
    dismissCampApiAlert: () => {
      if (campApiAlert.value?.kind === 'slow' && campWatchLastScope) {
        campWatchNextSlowAtMs = (campApiAlert.value.elapsedSec + 30) * 1000
      }
      campApiAlert.value = null
    },
    /** 玩家在慢回應彈窗選擇「中斷並改用規則」：立即 abort 卡住的 API 請求，無縫切規則劇本或規則回應 */
    abortCampApiToRules: () => {
      const scope = campApiAlert.value?.scope ?? campWatchLastScope
      stopCampApiWatch(true)
      campApiAlert.value = null
      if (scope === 'galgame') {
        galgameAiHooks.value.skip?.()
      } else if (scope === 'drama') {
        campDramaAbortCtrl?.abort()
      } else {
        campChatAbortCtrl?.abort()
      }
    },
    /** 在長休營地重新發送一次 AI 夜話生成請求（適合中轉站偶發丟包或逾時後重試） */
    retryCampDramaAi: () => {
      // 劇情對話（galgame）卡住時的重試：交回過場組件自己重跑同一段請求
      if (campApiAlert.value?.scope === 'galgame') {
        campApiAlert.value = null
        galgameAiHooks.value.retry?.()
        return
      }
      const s = state.value
      const bg = campDramaBg.value
      if (!s || !campMaps.isInCampMap(s)) return
      const place = bg?.place ?? s.campSession?.place ?? 'inn'
      const plan = bg?.plan ?? campEvents.planCampNight(s)
      campApiAlert.value = null
      launchCampDramaBackground(s, place, plan)
      flash('已重新向 AI 發送今夜營地夜話請求…', 3000)
    },
    /** 玩家在夜話結尾對目前內容不滿意：一鍵原地重新生成全新的今夜夜話，無需退出重進 */
    regenerateCampDrama: () => {
      const s = state.value
      const cur = campTheatre.value
      if (!s || !campMaps.isInCampMap(s)) return
      const place = cur?.place ?? campDramaBg.value?.place ?? s.campSession?.place ?? 'inn'
      const plan = cur?.plan ?? campDramaBg.value?.plan ?? campEvents.planCampNight(s)
      campApiAlert.value = null
      launchCampDramaBackground(s, place, plan, { autoOpenTheatre: true })
      flash('正在為你重新生成今夜的營地夜話…', 3200)
    },
    /** 在夜話重新生成載入中暫時先返回營地逛逛（後台仍繼續生成，就緒後自動提醒） */
    minimizeCampPrepToCamp: () => {
      if (campTheatre.value?.phase === 'prep') {
        campTheatre.value = null
        flash('夜話仍在後台生成中，就緒後會提醒你回來觀看！', 3200)
      }
    },
    /** 玩家在營地收到夜話就緒提醒（或點擊角落徽章）時，隨時打開 Galgame 夜話動畫 */
    openRuneTutorialDrama: () => {
      const s = state.value
      if (!s || !campMaps.isInCampMap(s) || s.campSession?.place !== 'barracks' || s.origin !== 'deprived'
        || !hasFlag(s, 'deprived_tutorial_camp_started') || hasFlag(s, 'deprived_tutorial_dice_done')
        || hasFlag(s, 'deprived_tutorial_sleep_done') || hasFlag(s, 'deprived_tutorial_intro_done') || campTheatre.value) return
      campTheatre.value = {
        phase: 'drama', place: 'barracks', tutorial: 'rune_dice',
        drama: {
          title: '營房夜話', place: 'barracks', backgroundUrl: campNightAi.campBgFor('barracks').url,
          source: 'rules', linkedSummaries: [], decisionKind: 'none', decisionNpcId: 'npc_rune', decisionNpcName: '魯恩',
          beats: [
            { kind: 'narration', narration: '今早顛簸的囚車彷彿還在耳邊。營房裡燭火搖曳，魯恩悄悄在你身旁坐下。', speakerId: 'npc_rune', speakerName: '魯恩' },
            { kind: 'dialogue', narration: '', dialogue: '別聲張。我知道一條能離開灰石堡的路：校場右邊的守望塔底下有通往地牢的暗道。等時機到了，我帶你走。', speakerId: 'npc_rune', speakerName: '魯恩', mood: 'serious' },
            { kind: 'narration', narration: '他拿出六顆骰子，輕輕放在桌上。', speakerId: 'npc_rune', speakerName: '魯恩' },
            { kind: 'dialogue', narration: '', dialogue: '先來一局？不用押錢，正好教你規矩。擲骰後選取發光的計分骰；可以見好就收，也能重擲剩下的骰子。', speakerId: 'npc_rune', speakerName: '魯恩', mood: 'warm' },
          ],
        },
      }
    },
    openRuneTutorialResult: () => {
      const s = state.value
      if (!s || !campMaps.isInCampMap(s) || s.campSession?.place !== 'barracks' || campTheatre.value
        || !hasFlag(s, 'deprived_tutorial_intro_done') || !hasFlag(s, 'deprived_tutorial_dice_done')
        || hasFlag(s, 'deprived_tutorial_result_done') || hasFlag(s, 'deprived_tutorial_sleep_done')) return
      const won = s.flags['story:deprived_tutorial_dice_outcome'] === 'win'
      campTheatre.value = {
        phase: 'drama', place: 'barracks', tutorial: 'rune_result',
        drama: {
          title: '營房夜話', place: 'barracks', backgroundUrl: campNightAi.campBgFor('barracks').url,
          source: 'rules', linkedSummaries: [], decisionKind: 'none', decisionNpcId: 'npc_rune', decisionNpcName: '魯恩',
          beats: [
            { kind: 'narration', narration: '骰子在桌面停下，魯恩笑著收起剩下的骰子。', speakerId: 'npc_rune', speakerName: '魯恩' },
            { kind: 'dialogue', narration: '', dialogue: won ? '願賭服輸。收好這顆黃銅骰，也許將來能替你帶來好運。' : '這回算我贏了。別放在心上，下次再來一局。', speakerId: 'npc_rune', speakerName: '魯恩', mood: 'warm' },
            { kind: 'dialogue', narration: '', dialogue: '早點休息吧，明早還要去找隊長。', speakerId: 'npc_rune', speakerName: '魯恩', mood: 'warm' },
          ],
        },
      }
    },
    finishRuneTutorialDrama: () => {
      const s = state.value
      const tutorial = campTheatre.value?.tutorial
      if (!s || !tutorial || !campMaps.isInCampMap(s)) return
      setFlag(s, tutorial === 'rune_dice' ? 'deprived_tutorial_intro_done' : 'deprived_tutorial_result_done', true)
      campTheatre.value = null
      save()
    },
    openReadyCampDrama: () => {
      if (campTheatre.value) return
      const bg = campDramaBg.value
      if (!bg || !bg.drama || (bg.status !== 'ready' && bg.status !== 'played')) return
      bg.notifyOpen = false
      campTheatre.value = {
        phase: 'drama',
        place: bg.place,
        plan: bg.plan,
        drama: bg.drama,
      }
    },
    /** 暫時收起夜話就緒提醒彈窗（保留角落發光徽章，玩家隨時可點進去看） */
    dismissCampDramaNotify: () => {
      if (campDramaBg.value) campDramaBg.value.notifyOpen = false
    },
    /** 在長休營地執行一項純本地即時活動（煮夜宵／磨刀保養／燈下冥想／爐火擲骰局／排班守夜） */
    runCampActivity: (kind: campActivities.CampActivityKind, opts?: { targetMemberId?: string | null; useIngredient?: boolean }) => {
      const s = state.value
      if (!s) return null
      const res = campActivities.performCampActivity(s, kind, opts)
      if (!res.ok) {
        if (res.error) flash(res.error, 3500)
        return res
      }
      save()
      flash(res.summary, 4200)
      return res
    },
    /** 結算長休《天國：拯救》風格木桌六面骰（Farkle）完整對局並接入冒險日誌正文敘事 */
    settleCampFarkle: (opts: campActivities.CampFarkleSettlementInput) => {
      const s = state.value
      if (!s) return null
      const res = campActivities.settleCampFarkleMatch(s, opts)
      save()
      flash(res.summary, 4800)
      const settings = useSettings()
      if (res.report && settings.autoNarrates(res.report) && settings.ready(settings.narrationFeature(res.report))) {
        void narrate(res.report)
      }
      return res
    },
    /** 玩家在長休 Galgame 關係轉折節點自由打字回應：裁判判定意圖 → 正文潤飾 → 程式碼精確落盤關係 */
    submitCampReply: async (playerText: string) => {
      const s = state.value
      const cur = campTheatre.value
      if (!s || !cur?.drama) return
      const settings = useSettings()
      const judgeSrc = settings.sourceFor('judge')
      const proseSrc = settings.sourceFor('cutscene')
      const judgeReady = settings.campNightAi && settings.ready('judge')
      const proseReady = settings.campNightAi && settings.ready('cutscene')
      campChatAbortCtrl?.abort()
      campChatAbortCtrl = new AbortController()
      const myCtrl = campChatAbortCtrl
      const watch = (judgeReady || proseReady)
        ? startCampApiWatch('reply', 18_000, {
            stageLabel: '階段 1/2：回覆意圖裁判',
            provider: judgeReady ? judgeSrc.provider : proseSrc.provider,
            model: (judgeReady ? judgeSrc.config.model : proseSrc.config.model) || '未指定模型',
          })
        : null
      const campParticipants = ['pc', ...s.party.filter((m) => !m.isPlayer).map((m) => m.id)]
      const replyCtx = buildGalgameContextFor({
        participants: campParticipants,
        includeContinuity: false,
        includeCampHistory: false,
        includeLifeSkills: false,
        jsonMode: true,
      })
      let evalRes: campNightAi.CampReplyEvaluation
      try {
        evalRes = await campNightAi.evaluateCampPlayerReply({
          state: toRaw(s),
          drama: cur.drama,
          playerText,
          language: settings.language,
          contextBundle: replyCtx,
          signal: myCtrl.signal,
          monitor: watch ? { stageTimeoutMs: 65_000, onProgress: watch.onProgress } : undefined,
          judgeAi: {
            ready: judgeReady,
            provider: judgeSrc.provider,
            config: judgeSrc.config,
            onUsage: (u) => addUsage(OTHER_USAGE, u, originOf('judge', judgeSrc)),
          },
          proseAi: {
            ready: proseReady,
            provider: proseSrc.provider,
            config: proseSrc.config,
            onUsage: (u) => addUsage(OTHER_USAGE, u, originOf('cutscene', proseSrc)),
          },
        })
      } finally {
        stopCampApiWatch(true)
      }
      if (evalRes.source === 'rules' && evalRes.aiErrors?.length && !myCtrl.signal.aborted) {
        const lastErr = evalRes.aiErrors[evalRes.aiErrors.length - 1]!
        error.value = `長休回覆 AI 暫時失敗，已切換規則收尾：${lastErr}`
        const snap = watch?.getLatest()
        campApiAlert.value = {
          kind: 'error',
          scope: 'reply',
          title: '營地回覆 API 異常（已切換規則回應）',
          message: `${lastErr}。已自動由本地規則引擎接手並完成角色回應，不影響進度。`,
          stageLabel: snap?.stageLabel || '營地回覆演繹',
          provider: String(snap?.provider || proseSrc.provider),
          model: snap?.model || proseSrc.config.model || '未指定模型',
          elapsedSec: snap?.totalElapsedSec ?? 0,
          inputChars: snap?.inputChars ?? 0,
          receivedChars: snap?.receivedChars ?? 0,
          thinkingChars: snap?.thinkingChars ?? 0,
          firstTokenMs: snap?.firstTokenMs ?? null,
        }
      }

      if (myCtrl.signal.aborted || state.value !== s || campTheatre.value !== cur) return
      let outcome: campEvents.CampRelationOutcome | null = null
      const npcId = cur.drama.decisionNpcId
      if (npcId) {
        if (cur.drama.decisionKind === 'hired_to_partner') {
          outcome = campEvents.promoteHiredToPartner(s, npcId, evalRes.intent === 'accept')
        } else if (cur.drama.decisionKind === 'confession') {
          outcome = campEvents.resolveConfession(s, npcId, evalRes.intent === 'accept', 'npc')
        } else if (cur.drama.decisionKind === 'trust_crisis') {
          outcome = campEvents.resolveTrustCrisis(s, npcId, evalRes.intent === 'split' ? 'split' : 'reconcile')
        } else if (cur.drama.decisionKind === 'companion_conflict') {
          const verdict = evalRes.intent === 'side_a' || evalRes.intent === 'side_b' || evalRes.intent === 'scold' ? evalRes.intent : 'mediate'
          outcome = campEvents.resolveCompanionConflict(s, npcId, cur.drama.decisionSecondaryNpcId, verdict)
        } else if (cur.drama.decisionKind === 'friendly_fire') {
          outcome = campEvents.resolveFriendlyFire(s, npcId, evalRes.intent === 'blame' ? 'blame' : 'reconcile')
        }
      }

      // 把玩家回應後的交替收尾幀（旁白與對話輪流推進）追加至 Galgame 演出並落盤保存
      const prevBeatCount = cur.drama.beats.length
      const appended = evalRes.replyBeats?.length ? evalRes.replyBeats : [evalRes.replyBeat]
      cur.lastTurn = { mode: 'reply', playerText, prevBeatCount }
      cur.drama = {
        ...cur.drama,
        beats: [...cur.drama.beats, ...appended],
      }
      if (outcome?.banner) {
        cur.outcomeBanner = outcome.banner
        cur.outcomeDetail = outcome.detail
      }
      const replyLogText = formatCampBeatsToText(appended, playerText)
      commitGalgameNarrative({
        sceneKey: `camp_night_${s.time.day}_${cur.place}`,
        sceneTitle: `長休夜話・${cur.drama.title}`,
        summary: `${cur.drama.title}${outcome?.banner ? `（${outcome.banner}）` : ''}`,
        text: replyLogText,
        kind: 'rest',
        tags: ['長休夜話', '營地劇情'],
        participants: s.party.filter((m) => !m.isPlayer).map((m) => ({ id: m.id, name: m.name })),
        updates: evalRes.relationshipUpdates,
        intimate: evalRes.intimateScene,
      })
      save()
    },
    /** 關係轉折完成後（或日常夜話末尾），繼續在長休 Galgame 劇場裡自由聊天／自由行動，不強迫立刻切換到營地地圖 */
    continueCampChat: async (playerText: string) => {
      const s = state.value
      const cur = campTheatre.value
      if (!s || !cur?.drama) return
      const settings = useSettings()
      const chatFeature = settings.ready('cutscene') ? 'cutscene' : 'judge'
      const proseSrc = settings.sourceFor(chatFeature)
      const chatReady = settings.campNightAi && settings.ready(chatFeature)
      campChatAbortCtrl?.abort()
      campChatAbortCtrl = new AbortController()
      const myCtrl = campChatAbortCtrl
      const watch = chatReady
        ? startCampApiWatch('chat', 18_000, {
            stageLabel: '營地自由對話續寫',
            provider: proseSrc.provider,
            model: proseSrc.config.model || '未指定模型',
          })
        : null
      const chatParticipants = ['pc', ...s.party.filter((m) => !m.isPlayer).map((m) => m.id)]
      const chatCtx = buildGalgameContextFor({
        participants: chatParticipants,
        includeContinuity: false,
        includeCampHistory: false,
        includeLifeSkills: false,
        jsonMode: true,
      })
      let res: {
        beats: campNightAi.CampBeat[]
        source: 'ai' | 'rules'
        aiErrors?: string[]
        relationshipUpdates?: { id: string; to_player: string }[]
        intimateScene?: string
      }
      try {
        res = await campNightAi.continueCampFreeChat({
          state: toRaw(s),
          drama: cur.drama,
          playerText,
          language: settings.language,
          contextBundle: chatCtx,
          signal: myCtrl.signal,
          monitor: watch ? { stageTimeoutMs: 65_000, onProgress: watch.onProgress } : undefined,
          proseAi: {
            ready: chatReady,
            provider: proseSrc.provider,
            config: proseSrc.config,
            onUsage: (u) => addUsage(OTHER_USAGE, u, originOf(chatFeature, proseSrc)),
          },
        })
      } finally {
        stopCampApiWatch(true)
      }
      if (res.source === 'rules' && res.aiErrors?.length && !myCtrl.signal.aborted) {
        const lastErr = res.aiErrors[res.aiErrors.length - 1]!
        error.value = `長休續聊 AI 暫時失敗，已切換規則回應：${lastErr}`
        const snap = watch?.getLatest()
        campApiAlert.value = {
          kind: 'error',
          scope: 'chat',
          title: '營地對話 API 異常（已切換規則回應）',
          message: `${lastErr}。已自動切回規則回應，你可以繼續對話或稍後檢查 API 設定。`,
          stageLabel: snap?.stageLabel || '營地自由對話續寫',
          provider: String(snap?.provider || proseSrc.provider),
          model: snap?.model || proseSrc.config.model || '未指定模型',
          elapsedSec: snap?.totalElapsedSec ?? 0,
          inputChars: snap?.inputChars ?? 0,
          receivedChars: snap?.receivedChars ?? 0,
          thinkingChars: snap?.thinkingChars ?? 0,
          firstTokenMs: snap?.firstTokenMs ?? null,
        }
      }
      if (myCtrl.signal.aborted || state.value !== s || campTheatre.value !== cur) return
      // 玩家主動展開後續自由互動時，收起先前結算橫幅讓畫面更清爽
      cur.outcomeBanner = undefined
      cur.outcomeDetail = undefined
      const prevBeatCount = cur.drama.beats.length
      cur.lastTurn = { mode: 'chat', playerText, prevBeatCount }
      cur.drama = {
        ...cur.drama,
        beats: [...cur.drama.beats, ...res.beats],
      }
      const chatLogText = formatCampBeatsToText(res.beats, playerText)
      commitGalgameNarrative({
        sceneKey: `camp_night_${s.time.day}_${cur.place}`,
        sceneTitle: `長休夜話・${cur.drama.title}`,
        summary: `${cur.drama.title}（營地自由互動）`,
        text: chatLogText,
        kind: 'rest',
        tags: ['長休夜話', '營地劇情'],
        participants: s.party.filter((m) => !m.isPlayer).map((m) => ({ id: m.id, name: m.name })),
        updates: res.relationshipUpdates,
        intimate: res.intimateScene,
      })
      save()
    },
    /** 原地撤回長休 Galgame 剛生成的上一輪回覆，並帶入最新完整破甲與提示詞重新生成（若尚未自由回覆則重新生成整場今夜夜話） */
    regenerateCampLastTurn: async () => {
      const s = state.value
      const cur = campTheatre.value
      if (!s || !cur?.drama) return
      const last = cur.lastTurn
      if (!last) {
        const place = cur.place ?? campDramaBg.value?.place ?? s.campSession?.place ?? 'inn'
        const plan = cur.plan ?? campDramaBg.value?.plan ?? campEvents.planCampNight(s)
        campApiAlert.value = null
        launchCampDramaBackground(s, place, plan, { autoOpenTheatre: true })
        flash('正在帶入最新破甲提示詞重新生成今夜夜話…', 3200)
        return
      }
      // 先把劇情幀數回退至本輪發送前，再以最新提示詞與完整前／後段破甲重跑本輪自由續聊（不重複扣關係轉折）
      const trimmedBeats = cur.drama.beats.slice(0, Math.max(1, last.prevBeatCount))
      cur.drama = { ...cur.drama, beats: trimmedBeats }
      cur.lastTurn = undefined
      campApiAlert.value = null
      const settings = useSettings()
      const chatFeature = settings.ready('cutscene') ? 'cutscene' : 'judge'
      const proseSrc = settings.sourceFor(chatFeature)
      const chatReady = settings.campNightAi && settings.ready(chatFeature)
      campChatAbortCtrl?.abort()
      campChatAbortCtrl = new AbortController()
      const myCtrl = campChatAbortCtrl
      const watch = chatReady
        ? startCampApiWatch('chat', 18_000, {
            stageLabel: '重新生成本輪夜話回覆',
            provider: proseSrc.provider,
            model: proseSrc.config.model || '未指定模型',
          })
        : null
      const chatParticipants = ['pc', ...s.party.filter((m) => !m.isPlayer).map((m) => m.id)]
      const chatCtx = buildGalgameContextFor({
        participants: chatParticipants,
        includeContinuity: false,
        includeCampHistory: false,
        includeLifeSkills: false,
        jsonMode: true,
      })
      let res: {
        beats: campNightAi.CampBeat[]
        source: 'ai' | 'rules'
        aiErrors?: string[]
        relationshipUpdates?: { id: string; to_player: string }[]
        intimateScene?: string
      }
      try {
        res = await campNightAi.continueCampFreeChat({
          state: toRaw(s),
          drama: cur.drama,
          playerText: last.playerText,
          language: settings.language,
          contextBundle: chatCtx,
          signal: myCtrl.signal,
          monitor: watch ? { stageTimeoutMs: 65_000, onProgress: watch.onProgress } : undefined,
          proseAi: {
            ready: chatReady,
            provider: proseSrc.provider,
            config: proseSrc.config,
            onUsage: (u) => addUsage(OTHER_USAGE, u, originOf(chatFeature, proseSrc)),
          },
        })
      } finally {
        stopCampApiWatch(true)
      }
      if (myCtrl.signal.aborted || state.value !== s || campTheatre.value !== cur) return
      cur.lastTurn = { mode: last.mode, playerText: last.playerText, prevBeatCount: trimmedBeats.length }
      cur.drama = {
        ...cur.drama,
        beats: [...trimmedBeats, ...res.beats],
      }
      const chatLogText = formatCampBeatsToText(res.beats, last.playerText)
      commitGalgameNarrative({
        sceneKey: `camp_night_${s.time.day}_${cur.place}`,
        sceneTitle: `長休夜話・${cur.drama.title}`,
        summary: `${cur.drama.title}（重新生成回覆）`,
        text: chatLogText,
        kind: 'rest',
        tags: ['長休夜話', '營地劇情'],
        participants: s.party.filter((m) => !m.isPlayer).map((m) => ({ id: m.id, name: m.name })),
        updates: res.relationshipUpdates,
        intimate: res.intimateScene,
      })
      save()
      flash('已帶入最新提示詞重新生成本輪回覆！', 2600)
    },
    /** 結束長休 Galgame 正文演繹，返回長休營地地圖繼續自由整備或直接入睡 */
    enterCampAfterDrama: () => {
      campChatAbortCtrl?.abort()
      stopCampApiWatch(true)
      const s = state.value
      const cur = campTheatre.value
      if (!s || !cur) {
        campTheatre.value = null
        return
      }
      const playedIds: string[] = []
      if (cur.plan?.primary) playedIds.push(cur.plan.primary.id)
      for (const l of cur.plan?.linked ?? []) playedIds.push(l.id)
      campEvents.markCampEventsConsumed(s, playedIds)
      campMaps.enterCampMap(s, cur.place, playedIds)
      if (campDramaBg.value) {
        campDramaBg.value = { ...campDramaBg.value, status: 'played', notifyOpen: false }
      }
      campTheatre.value = null
      save()
      flash('已返回長休營地——可繼續與隊友聊天或進行營地整備，隨時點擊「入睡」迎接新的一天！', 4500)
    },
    /** 在長休營地選擇入睡：播放入眠＋黎明音效與黑金漸變過場，結算真正長休恢復、守夜減襲與次日營地增益並回到原地圖 */
    finishCampAndSleep: async () => {
      const s = state.value
      if (!s || campSleeping) return
      const place: rest.RestPlace = s.campSession?.place ?? 'inn'
      const tutorial = s.origin === 'deprived' && place === 'barracks'
        && hasFlag(s, 'deprived_tutorial_camp_started') && !hasFlag(s, 'deprived_tutorial_sleep_done')
      if (tutorial && !hasFlag(s, 'deprived_tutorial_dice_done')) {
        flash('先完成一局營房骰子，再安心入睡。', 3500)
        return
      }
      // 只有新版看過開場的存檔才要求結局，舊存檔不會被新增旗標卡住。
      if (tutorial && hasFlag(s, 'deprived_tutorial_intro_done') && !hasFlag(s, 'deprived_tutorial_result_done')) {
        flash('先聽完魯恩的話，再安心入睡。', 3500)
        return
      }
      campSleeping = true
      const pendingBuffs = [...(s.campSession?.pendingBuffs ?? [])]
      const watchMember = s.campSession?.watchMemberId
        ? s.party.find((m) => m.id === s.campSession?.watchMemberId)
        : undefined
      const watchReduction = campActivities.computeWatchAmbushReduction(watchMember)

      // 玩家決定直接入睡：作廢任何仍在背景跑的舊夜話請求，避免睡醒後彈出
      campDramaSeq++
      campDramaAbortCtrl?.abort()
      campChatAbortCtrl?.abort()
      campDramaAbortCtrl = null
      campChatAbortCtrl = null
      stopCampApiWatch(true)
      campApiAlert.value = null
      campDramaBg.value = null

      playCampSleepTransition()
      const nextDayEstimate = place === 'inn' || place === 'home' ? s.time.day + (s.time.hour >= 8 ? 1 : 0) : s.time.day
      campTheatre.value = { phase: 'sleep', place, sleepDay: nextDayEstimate }

      let appliedBuffs: string[] = []
      let sleepSucceeded = false
      try {
        // 在黑幕中段完成座標還原與真正長休數值恢復（原子執行於 run() 事務內，避免退出營地後長休失敗留下壞狀態）
        await new Promise((r) => window.setTimeout(r, 900))
        if (state.value) {
          const report = run(
            (st) => {
              campMaps.exitCampMap(st)
              // 確認還原後的區域存在，避免退出重進或臨時地圖失效時 currentArea 拋 unknown area
              if (st.position) {
                try {
                  grid.getArea(st, st.position.area)
                } catch {
                  delete st.position
                  grid.enterLocation(st)
                }
              } else {
                grid.enterLocation(st)
              }
              return place === 'camp'
                ? rest.campRest(st, { watchReduction, fromCampSession: true })
                : rest.longRest(st, place, { fromCampSession: true })
            },
            { narrate: false },
          )
          if (campTheatre.value && state.value) {
            campTheatre.value.sleepDay = state.value.time.day
          }
          if (report && 'combat' in report) {
            // 野外紮營遭夜襲開戰：立即關閉過場進入戰鬥
            campTheatre.value = null
            return
          }
          if (report && 'report_id' in report && state.value) {
            sleepSucceeded = true
            if (tutorial) {
              setFlag(state.value, 'deprived_tutorial_sleep_done', true)
              story.refreshStoryMarkers(state.value)
            }
            if (pendingBuffs.length) appliedBuffs = campActivities.applyCampMorningBuffs(state.value, pendingBuffs)
            // 自動結算長休營地後勤／普通人夥伴的生活技能產出（菜品、食材、藥水、白鶴、歌詠夜話與次日實戰 Buff）
            const reserveRes = campRoster.settleCampReserveOnWake(state.value)
            if (reserveRes.appliedBuffs.length) {
              for (const bId of reserveRes.appliedBuffs) {
                const name = conditionName(bId)
                if (!appliedBuffs.includes(name)) appliedBuffs.push(name)
              }
            }
            if (tutorial || pendingBuffs.length || reserveRes.entries.length || reserveRes.minstrelLine) save()
          } else {
            // 若長休結算因異常未產出報告，立即收起睡醒過場避免假裝睡醒
            campTheatre.value = null
            return
          }
        }
        await new Promise((r) => window.setTimeout(r, 1250))
        campTheatre.value = null
        if (sleepSucceeded && state.value) {
          const locId = grid.currentArea(state.value).location || state.value.location
          void flavorCityCommissions(locId)
          const buffNote = appliedBuffs.length ? ` 昨夜營地整備生效：${appliedBuffs.join('、')}！` : ''
          flash(`第 ${state.value.time.day} 天黎明——全隊已完成長休，生命、體力與法術環已全面恢復！${buffNote}`, 5200)
        }
      } finally {
        campSleeping = false
      }
    },
    /** 白天或在長休營地裡，玩家向好感 ≥ 80 的隊內 NPC 主動告白成為情侶 */
    confessToCompanion: (npcId: string, playerWords: string) => {
      const s = state.value
      if (!s || !campEvents.canPlayerConfess(s, npcId)) return null
      const outcome = campEvents.resolveConfession(s, npcId, true, 'player')
      if (outcome.changed) {
        stepTick.value++
        hereTick.value++
        save()
        flash(`${outcome.banner}（「${playerWords.slice(0, 28)}」）`, 5200)
      }
      return outcome
    },
    /** 邀請普通人加入長休營地後勤隊（佔用 4 席營地備戰／後勤位，不進戰鬥隊列） */
    recruitCommonerToCamp: (npcId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未開始遊戲' }
      const rec = npcRecord(s, npcId)
      if (!rec) return { ok: false, error: '找不到這位居民' }
      const res = campRoster.recruitCommonerToCamp(s, rec)
      if (!res.ok) {
        error.value = res.error ?? '邀請失敗'
        return res
      }
      stepTick.value += 1
      hereTick.value += 1
      save()
      flash(`⛺ ${rec.name} 已加入長休營地後勤隊！（長休時將現身營地並提供專屬生活技藝加成）`, 4200)
      return res
    },
    /** 營地換班：將戰鬥隊友調入營地備戰席 */
    moveCombatToReserve: (memberId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未開始遊戲' }
      const res = campRoster.moveCombatMemberToReserve(s, memberId)
      if (!res.ok) {
        error.value = res.error ?? '調動失敗'
        return res
      }
      stepTick.value += 1
      hereTick.value += 1
      save()
      return res
    },
    /** 營地換班：將營地備戰冒險者調上戰鬥主力（普通人自動攔截） */
    moveReserveToCombat: (memberId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未開始遊戲' }
      const res = campRoster.moveReserveMemberToCombat(s, memberId)
      if (!res.ok) {
        error.value = res.error ?? '調動失敗'
        return res
      }
      stepTick.value += 1
      hereTick.value += 1
      save()
      return res
    },
    /** 營地換班：一鍵對調戰鬥隊友與備戰冒險者 */
    swapCombatAndReserve: (combatId: string, reserveId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未開始遊戲' }
      const res = campRoster.swapCombatAndReserve(s, combatId, reserveId)
      if (!res.ok) {
        error.value = res.error ?? '對調失敗'
        return res
      }
      stepTick.value += 1
      hereTick.value += 1
      save()
      return res
    },
    /** 遣散營地備戰／後勤夥伴 */
    dismissReserveMember: (memberId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未開始遊戲' }
      const res = campRoster.dismissReserveMember(s, memberId)
      if (!res.ok) {
        error.value = res.error ?? '遣散失敗'
        return res
      }
      stepTick.value += 1
      hereTick.value += 1
      save()
      return res
    },
    abandonQuest: (id: string) => run((s) => town.abandonQuest(s, id)),
    buyRations: (qty: number) => run((s) => town.buyRations(s, qty)),
    recruit: (id: string) => run((s) => town.recruit(s, id)),
    dismiss: (id: string) => run((s) => town.dismiss(s, id)),
    visitGuild: () => run(town.guildQuests) ?? [],
    acceptQuest: (id: string) => run((s) => town.acceptQuest(s, id)),
    turnInQuest: (id: string, count?: number) => run((s) => town.turnInQuest(s, id, count)),
    templeHeal: () => run(town.templeHeal),
    /** 神殿的淨身：降一位隊員的一項慾望指標（purify.ts） */
    templePurify: (memberId: string, key: LewdKey, points: number) => run((s) => templePurify(s, memberId, key, points)),
    /** 神殿的洗點：主角的屬性退回基本值，點數重新分配（respec.ts） */
    templeRespec: (memberId?: string) => run((s) => templeRespec(s, memberId)),
    /** 參訪站著的地標 */
    visitLandmark: () => run(visitLandmark),
    /** 走進站著的地標的內部（特殊地圖） */
    enterLandmark: () => run(enterLandmark, { onMap: true }),
    enterUnderworld: () => run(enterUnderworld, { onMap: true }),
    /** 選站著的地標上的場景 */
    playLandmarkScene: (index: number) => run((s) => playLandmarkScene(s, index)),
    /** 把生成的人存成固定 NPC（存進目前的世界） */
    promoteNpc: (id: string) => run((s) => {
      useContent().promoteNpc(s, id)
      markPromoted(s, id)
    }),
    inkTattoo: (order: tattooShop.InkOrder, who?: string) => run((s) => tattooShop.inkTattoo(s, order, who)),
    washTattoo: (place: TattooPlace, who?: string) => run((s) => tattooShop.washTattoo(s, place, who)),
    chooseAbility: (member: string, ability: string) => run((s) => town.chooseAbility(s, member, ability)),
    rerollAbility: (member: string) => run((s) => town.rerollAbility(s, member, useSettings().rerollLimit())),
    // 技能攜帶上限：把學會的技能帶上或放回技能庫
    setAbilityCarried: (member: string, ability: string, on: boolean) => run((s) => town.setAbilityCarried(s, member, ability, on)),
    setAbilityHidden: (member: string, ability: string, hidden: boolean) => run((s) => town.setAbilityHidden(s, member, ability, hidden)),
    /** 5E 衍生子職業：Lv.3 免費覺醒進階分支與城鎮安全區付費轉修 */
    chooseSubclass: (memberId: string, subclassId: string, opts?: { ignoreLevel?: boolean; source?: string }) =>
      run((s) => subclasses.chooseSubclass(s, memberId, subclassId, opts)),
    retrainSubclass: (memberId: string, newSubclassId: string, opts?: { free?: boolean; ignoreTown?: boolean }) =>
      run((s) => subclasses.retrainSubclass(s, memberId, newSubclassId, opts)),
    /** 技能三軌分流：導師傳授中高階能力 */
    learnFromMentor: (memberId: string, abilityId: string, schoolName?: string) =>
      run((s) => skillTracks.learnFromMentor(s, memberId, abilityId, schoolName)),
    /** 實戰熟練度滿值：玩家自定義技能進化 */
    evolveSkill: (memberId: string, abilityId: string, affixes: string[], customName?: string) =>
      run((s) => skillEvolution.evolveSkill(s, memberId, abilityId, affixes, customName)),
    /** 多出來的經驗換特質的機會、屬性點或技能三選一（xpSinks.ts） */
    spendXp: (member: string, kind: XpSink) =>
      run((s) => withRng(s, (rng) => spendXp(s.party.find((m) => m.id === member)!, kind, rng, s))),
    spendAttr: (member: string, attr: AttrId) =>
      run((s) => {
        const c = s.party.find((m) => m.id === member)!
        spendAttrPoint(c, attr)
        // 屬性都加滿了還剩點數：用經驗換來的退回經驗，其餘收回
        const back = refundSpareAttrPoints(c, s)
        if (back) flash(`${c.name}的屬性都加滿了，多的屬性點退回 ${back} 經驗`)
      }),
    doTownQuest: (id: string, intent?: string) => run((s) => town.doTownQuest(s, id, intent)),
    // 特殊任務：接下、進行沒有檢定的任務點（劇情、選項、戰鬥）、放棄；有檢定的走 perform({ kind: 'story' })
    startStory: (id: string) => run((s) => story.startStory(s, id)),
    playStoryNode: (ref: string, option?: number, intent?: string) => {
      if (ref === 'deprived_prologue:grab_weapon' && state.value && !state.value.flags?.['story:deprived_armed']) {
        state.value.pendingCutscene = 'deprived_grab_weapon'
        stepTick.value++
        save()
        return undefined
      }
      return run((s) => story.playNode(s, ref, option, intent))
    },
    pickPrologueWeapon: (option: number) => run((s) => {
      if (s.position?.area === 'sm/sm_deprived_keep') {
        s.position = { area: 'sm/sm_deprived_keep', x: 18, y: 10 }
      }
      story.refreshStoryMarkers(s)
      return story.playNode(s, 'deprived_prologue:grab_weapon', option)
    }),
    // 特殊任務的檢定：好感不到門檻時不擲骰，直接套用失敗的結果
    attemptStory: (target: string, text: string, use?: actions.ActionInput['use']) => {
      const s = state.value
      const gate = s ? (() => { try { return story.storyCheckGate(s, target) } catch { return undefined } })() : undefined
      if (gate) return run((st) => story.failStoryCheck(st, target))
      return perform({ kind: 'story', target, text, ...(use ? { use } : {}) })
    },
    abandonStory: (id: string) => run((s) => story.abandonStory(s, id)),
    /** 冒險筆記收藏特殊任務（不推進時間、不產生日誌） */
    toggleStoryPin: (id: string) => run((s) => toggleStoryPin(s, id)),
    favoriteLogs: computed(() => favoriteLogsOf(state.value)),
    isFavoriteLog: (reportId: string) => isFavoriteLogInState(state.value, reportId),
    toggleFavoriteLog: (report: Report) => {
      if (!state.value) return false
      const already = isFavoriteLogInState(state.value, report.report_id)
      const entry = narrations.value[report.report_id]
      const story = (!entry?.placeholder && entry?.status === 'done' ? entry.text : '').trim()
      const scenes = useScenes()
      if (already) {
        const existing = state.value.favoriteLogs?.find((item) => item.id === report.report_id)
        const saved = toggleFavoriteLogInState(state.value, {
          id: report.report_id,
          kind: report.kind,
          time: report.time.start,
          scene: existing?.scene ?? `${locationName(report.location.at)}${report.location.to ? ` → ${locationName(report.location.to)}` : ''}`,
          summary: existing?.summary ?? report.outcome.summary,
          story: existing?.story ?? story,
        }, false)
        void scenes.removeFavoriteImages(state.value.seed, existing?.images, report.report_id)
        save()
        flash('已取消收藏')
        return saved
      }
      const prep = scenes.prepareFavoriteImages(state.value, report.report_id)
      const hasCg = Boolean(report.cg?.length)
      if (!story && !prep.items.length && !hasCg) return false
      const scene = `${locationName(report.location.at)}${report.location.to ? ` → ${locationName(report.location.to)}` : ''}`
      const saved = toggleFavoriteLogInState(state.value, {
        id: report.report_id,
        kind: report.kind,
        time: report.time.start,
        scene,
        summary: report.outcome.summary,
        story,
        ...(prep.items.length ? { images: prep.items } : {}),
        ...(hasCg ? { cg: report.cg } : {}),
      }, true)
      if (saved && prep.copies.length) void scenes.snapshotFavoriteImages(prep.copies)
      save()
      const imgCount = prep.items.length + (report.cg?.length ?? 0)
      flash(imgCount ? `⭐ 已收藏這篇冒險日誌（含 ${imgCount} 張圖片）` : '⭐ 已收藏這段 AI 正文')
      return saved
    },
    removeFavoriteLog: (reportId: string) => {
      if (!state.value) return false
      const existing = state.value.favoriteLogs?.find((item) => item.id === reportId)
      const removed = removeFavoriteLogInState(state.value, reportId)
      if (removed) {
        void useScenes().removeFavoriteImages(state.value.seed, existing?.images, reportId)
        save()
        flash('已從收藏移除')
      }
      return removed
    },
    /** 主動追蹤／取消追蹤某一條委託或特殊任務（顯示於頂部桌屏與 HUD，隨存檔保存） */
    trackTask: (ref: TrackedTaskRef | null) => run((s) => setTrackedTask(s, ref), { narrate: false }),
    toggleTrackedTask: (ref: TrackedTaskRef) => run((s) => toggleTrackedTask(s, ref), { narrate: false }),
    cycleTrackedTask: (step: 1 | -1 = 1) => run((s) => { cycleTrackedTask(s, step) }, { narrate: false }),
    // 走到不緊急的任務點：這次先略過（不記事件），離開這裡之後再來還會觸發
    waitStory: (ref: string) => run((s) => story.waitStory(s, ref)),
    // 只在白天或夜裡的任務點：在原地等到那個時段
    waitForStoryNode: (ref: string) => run((s) => story.waitForNode(s, ref)),
    probePlayerAttack: (action: combat.CombatAction) => (state.value ? combat.probePlayerAttack(state.value, action) : null),
    evaluateAttackDiceOutcome: (action: combat.CombatAction, rolls: readonly number[]) =>
      (state.value ? combat.evaluateAttackDiceOutcome(state.value, action, rolls) : null),
    act: (action: combat.CombatAction, opts?: { attackDiceRolls?: number[] }) => run((s) => combat.act(s, action, opts)),
    finishCombat: () =>
      run((s) => {
        const report = combat.finishCombat(s)
        settleStory(s,report.outcome.result,report.outcome.summary??'',report)
        grid.afterCombat(s, report)
        afterDeprivedAssemblyBrawl(s, report)
        return report
      }, {narrate:state.value?.dungeonStory?.phase!=='battle'}),
    // 序章校場：回答蕾婭的質問（魅力檢定），最壞會被衛兵圍上來
    addressLeiaAtAssembly: (answer: string, dcDelta: number) =>
      run((s) => judgeDeprivedAssemblyAddress(s, answer, dcDelta)),
    startAssemblyBrawl: () => run((s) => startDeprivedAssemblyBrawl(s)),
    // 走格子
    moveTo: (x: number, y: number) => run((s) => afterMove(s, grid.moveTo(s, x, y)), { onMap: true }),
    pickLock: (method: grid.LockMethod) => run((s) => grid.pickLock(s, method)),
    // 走過自身或周邊 1 格內的出入口（城鎮各區、房子的門、特殊地圖的通道）：點擊門格、按 E 或格子資訊的按鈕
    crossLink: (targetPos?: { x: number; y: number }) => run((s) => afterMove(s, grid.crossLink(s, targetPos)), { onMap: true }),
    move: (dx: number, dy: number, opts?: MoveOpts) => {
      stopWalk()
      return move(dx, dy, opts)
    },
    walkTo, stopWalk, walkTarget, resetVillagePosition, syncFreeCell, engageLiveMonster, inspectDungeonCluster, inspectPreCombatCrush, crushLiveMonster, freeMoveAllowed, canFreeMove, blockedOnMap,
    worldPaused, setWorldPaused, toggleWorldPause, acquireWorldPause, releaseWorldPause, tickRealtimeClock,
    timeSpeed, setTimeSpeed, cycleTimeSpeed,
    focusedNpcId, dialogueNpcId, npcMapCommand, panCameraToNpc, walkSmoothToNpc, placeMapCommand, activeAutoRoute, panCameraToSpot, walkSmoothToBuilding, cancelAutoRoute, focusNpc, openNpcDialogue, closeNpcDialogue, pinNpcPosition,
    // NPC 自己的日子：關注、手動請 AI 寫近況
    setFollowed: (id: string, on: boolean) => run((s) => npcLife.setFollowed(s, id, on)),
    // 這個人可不可以和其他 NPC 發生關係（人際關係裡的開關）
    setNpcPairs: (id: string, on: boolean) => run((s) => npcLife.setPairs(s, id, on)),
    polishNews,
    // 性經歷（sexRecord.ts）：手動請 AI 記下、玩家修改
    recordSex, recordingSex, editSexRecord,
    goOutskirts: () => run((s) => grid.goOutskirts(s) ?? encounters.checkHostiles(s), { onMap: true }),
    returnToTown: () => run(grid.returnToTown, { onMap: true }),
    // 房子（homes.ts）
    buyHome: (lotId: string, name?: string) => run((s) => homes.buyHome(s, lotId, name)),
    // 城外附屬莊園系統（manor.ts）：子爵購置／特殊任務賜予／直接前往 2.5D 莊園地圖
    enterManor: (cityId: string, zone: manor.ManorZone = 'grounds') => {
      stopWalk()
      const s = state.value
      if (!s) return false
      try {
        manor.enterManorArea(s, cityId, zone)
        stepTick.value++
        save()
        return true
      } catch (e) {
        error.value = e instanceof Error ? e.message : String(e)
        return false
      }
    },
    purchaseManor: (cityId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未載入遊戲存檔', message: '尚未載入遊戲存檔' }
      const res = manor.purchaseManor(s, cityId)
      if (!res.ok) {
        error.value = res.error ?? res.message
      } else {
        error.value = ''
        stepTick.value++
        save()
      }
      return res
    },
    grantManorByQuest: (cityId: string, questId: string) => {
      const s = state.value
      if (!s) return { ok: false, error: '尚未載入遊戲存檔', message: '尚未載入遊戲存檔' }
      const res = manor.grantManorByQuest(s, cityId, questId)
      if (res.ok) {
        stepTick.value++
        save()
      }
      return res
    },
    leaveManorToCity: (cityId?: string) => {
      stopWalk()
      const s = state.value
      if (!s) return false
      const parsed = manor.parseManorAreaKey(s.position?.area)
      const targetCity = cityId || parsed?.cityId || s.location || 'dawnlight'
      s.location = targetCity
      grid.enterLocation(s)
      stepTick.value++
      save()
      return true
    },
    renameHome: (id: string, name: string) => run((s) => homes.renameHome(s, id, name)),
    placeFurniture: (name: string, dir?: grid.FurnitureDir) => run((s) => {
      const p = grid.position(s)
      homes.placeFurniture(s, grid.currentArea(s), p.x, p.y, name, dir)
    }),
    rotateFurniture: (dir?: grid.FurnitureDir) => run((s) => {
      const p = grid.position(s)
      homes.rotateFurniture(s, grid.currentArea(s), p.x, p.y, dir)
    }),
    rotateFurnitureAt: (x: number, y: number, dir?: grid.FurnitureDir) => run((s) => {
      homes.rotateFurniture(s, grid.currentArea(s), x, y, dir)
    }),
    takeFurniture: () => run((s) => {
      const p = grid.position(s)
      homes.takeFurniture(s, grid.currentArea(s), p.x, p.y)
    }),
    stayHome: (id: string) => run((s) => homes.stayHome(s, grid.currentArea(s), id)),
    takeResident: (id: string) => run((s) => homes.leaveWithResident(s, grid.currentArea(s), id)),
    // 不在隊上的夥伴與騰出位子（away.ts）
    sendHome: (homeId: string, id: string) => run((s) => away.sendHome(s, homeId, id)),
    lodgeAtTavern: (id: string) => run((s) => away.lodgeAtTavern(s, id)),
    takeLodger: (id: string) => run((s) => away.takeLodger(s, id)),
    acceptPendingJoin: (id: string) => run((s) => away.acceptPendingJoin(s, id)),
    declinePendingJoin: (id: string) => run((s) => away.declinePendingJoin(s, id)),
    /** 忘記自創的配方（invention.ts） */
    // 特質：從機會選一個、放棄、寫說法交給 AI、受訓（docs/PERKS.md）
    learnPerk: (member: string, offer: string, perk: string) => run((s) => perkActions.learnFromOffer(s, member, offer, perk)),
    declinePerk: (member: string, offer: string) => run((s) => perkActions.declineOffer(s, member, offer)),
    pitchPerk: (member: string, offer: string, text: string) => perform({ kind: 'perk_pitch', target: pitchTarget(member, offer), text }),
    train: (perk: string, text: string) => perform({ kind: 'train', target: perk, text }),
    /** 學工藝（R21）：付學費、花時間，工藝升一級（店裡最多教到 Lv.2） */
    learnCraft: (id: CraftId, member?: string) => run((s) => learnCraft(s, id, member)),
    forgetInvention: (name: string) => run((s) => invention.forgetInvention(s, name)),
    /** 自創物品改名（回傳新的名字） */
    renameInvention: (from: string, to: string) => run((s) => invention.renameInvention(s, from, to)),
    // 苗圃（garden.ts）：站在苗圃上播種、收成、拔掉
    plant: (seed: string) => run((s) => {
      const p = grid.position(s)
      garden.plant(s, grid.currentArea(s), p.x, p.y, seed)
    }),
    harvest: () => run((s) => {
      const p = grid.position(s)
      return garden.harvest(s, grid.currentArea(s), p.x, p.y)
    }, { narrate: false }),
    uproot: () => run((s) => {
      const p = grid.position(s)
      garden.uproot(s, grid.currentArea(s), p.x, p.y)
    }),
    // 家僕（staff.ts）：在自己的房子裡雇用、付工錢、解雇，看主角不在時家裡發生的事
    hireStaff: (id: string) => run((s) => staff.hireStaff(s, id), { narrate: false }),
    fireStaff: (id: string) => run((s) => staff.fireStaff(s, id), { narrate: false }),
    payWages: () => run((s) => staff.payWages(s), { narrate: false }),
    ackStaffNotes: () => run((s) => staff.ackStaffNotes(s), { narrate: false }),
    // 傳送陣（teleport.ts）：站在傳送陣上傳送到另一棟房子
    teleport: (homeId: string) => run((s) => teleport.teleport(s, homeId)),
    // 同居（cohabit.ts）：請他搬出去、帶上同居的冒險者、隊上的同居者回家住下
    askCohabitantToLeave: (id: string) => run((s) => cohabit.askToLeave(s, id)),
    takeCohabitant: (id: string) => run((s) => cohabit.takeCohabitant(s, id), { narrate: false }),
    settleCohabitant: (id: string) => run((s) => cohabit.settleCohabitant(s, id), { narrate: false }),
    assignChore: (id: string, job: StaffJob | null) => run((s) => staff.assignChore(s, id, job)),
    // 房間用途（rooms.ts）：替站的這間房間標上用途（null 拿掉）
    setRoomUse: (use: rooms.RoomUse | null) => run((s) => rooms.setRoomUse(s, use)),
    // 擴建（homeExpand.ts）：加蓋一層、挖地下室、擴院子
    startExpansion: (kind: homeExpand.ExpandKind) => run((s) => homeExpand.startExpansion(s, kind), { narrate: false }),
    // 熟成桶（aging.ts）：放進去、取出、倒掉
    startAging: (product: string) => run((s) => {
      const p = grid.position(s)
      aging.startAging(s, grid.currentArea(s), p.x, p.y, product)
    }),
    takeAged: () => run((s) => {
      const p = grid.position(s)
      return aging.takeAged(s, grid.currentArea(s), p.x, p.y)
    }, { narrate: false }),
    dumpAging: () => run((s) => {
      const p = grid.position(s)
      aging.dumpAging(s, grid.currentArea(s), p.x, p.y)
    }),
    // 儲物箱（storage.ts）：站在箱子上存取，不花時間
    deposit: (name: string, qty?: number) => run((s) => {
      const p = grid.position(s)
      storage.depositItem(s, grid.currentArea(s), p.x, p.y, name, qty)
    }),
    withdraw: (name: string, qty?: number) => run((s) => {
      const p = grid.position(s)
      storage.withdrawItem(s, grid.currentArea(s), p.x, p.y, name, qty)
    }),
    depositMany: (by: { same: true } | { category: string }) => run((s) => {
      const p = grid.position(s)
      storage.depositMany(s, grid.currentArea(s), p.x, p.y, by)
    }),
    depositMoney: (amount: number) => run((s) => {
      const p = grid.position(s)
      storage.depositMoney(s, grid.currentArea(s), p.x, p.y, amount)
    }),
    withdrawMoney: (amount: number) => run((s) => {
      const p = grid.position(s)
      storage.withdrawMoney(s, grid.currentArea(s), p.x, p.y, amount)
    }),
    /** 地下城的緊急撤退（失敗會被追上打一場） */
    retreat: () => run(grid.retreat),
    /** 這個存檔的規則 */
    setDefeatLoot: (rule: DefeatLoot) => {
      if (!state.value) return
      state.value.options = { ...(state.value.options ?? { defeatLoot: 'half' }), defeatLoot: rule }
      save()
    },
    /** 這個存檔的難度（combat.json 的 difficulty）：只影響之後開打的戰鬥 */
    setDifficulty: (difficulty: Difficulty) => {
      if (!state.value || !DIFFICULTY_DEFS[difficulty]) return
      const opts = state.value.options ?? { defeatLoot: 'half' }
      // 第一次選自訂：從原本的難度複製一份係數再改
      const custom = difficulty === 'custom' && !opts.customDifficulty ? { customDifficulty: customFrom(difficultyOf(state.value)) } : {}
      state.value.options = { ...opts, difficulty, ...custom }
      save()
    },
    /** 自訂難度的係數（每一格夾在範圍內） */
    setCustomDifficulty: (c: CustomDifficulty) => {
      if (!state.value) return
      state.value.options = { ...(state.value.options ?? { defeatLoot: 'half' }), customDifficulty: sanitizeCustomDifficulty(c) }
      save()
    },
    /** 這個存檔的數值規則（gameRules.ts）：和預設一樣的不存 */
    setRules: (rules: Partial<Record<NumericRule, unknown>>) => {
      if (!state.value) return
      // 數值規則整組換掉；其他的規則（難度、自訂難度、勾選的規則）照留
      const rest = Object.fromEntries(Object.entries(state.value.options ?? {}).filter(([k]) => !(k in RULE_DEFS)))
      state.value.options = { defeatLoot: 'half', ...rest, ...sanitizeRules(rules) }
      // 若正在戰鬥中，立刻同步戰鬥倍率與全局命中規則至場上單位
      combat.syncCombatBalanceRules(state.value)
      // 額外飾品欄調少時，超出的格子裡的裝備收進行囊（寫一筆日誌）
      if (inventory.extraOverflow(state.value)) {
        run((s) => inventory.stowedReport(s, inventory.enforceExtraSlots(s)), { narrate: false })
        return
      }
      save()
    },
    /** 這個存檔允不允許在遊戲中更換主角的身分標籤 */
    setTagChange: (on: boolean) => {
      if (!state.value) return
      const { tagChange: _, ...rest } = state.value.options ?? { defeatLoot: 'half' }
      state.value.options = { ...rest, ...(on ? { tagChange: true } : {}) }
      save()
    },
    /** 這個存檔察覺陷阱時能不能主動觸發（遇到陷阱的地下城事件） */
    setTrapLure: (on: boolean) => {
      if (!state.value) return
      const { trapLure: _, ...rest } = state.value.options ?? { defeatLoot: 'half' }
      state.value.options = { ...rest, ...(on ? { trapLure: true } : {}) }
      if (!on) delete state.value.trapLure
      save()
    },
    /** 這個存檔的黑市賣不賣寄生物的引子（預設賣；關掉時記成 false） */
    setParasiteLures: (on: boolean) => {
      if (!state.value) return
      const { parasiteLures: _, ...rest } = state.value.options ?? { defeatLoot: 'half' }
      state.value.options = { ...rest, ...(on ? {} : { parasiteLures: false }) }
      save()
    },
    /** 這個存檔的職業武器限制（打開時，主手拿著職業不能用的武器的人卸下武器，見 inventory.ts 的 enforceClassWeapons） */
    setClassWeapons: (on: boolean) => run((s) => inventory.setClassWeapons(s, on), { narrate: false }),
    /** 這個存檔的大成功、大失敗只看骰面（20 與 1，見 engine/checks.ts） */
    setNaturalCrit: (on: boolean) => {
      if (!state.value) return
      const { naturalCrit: _, ...rest } = state.value.options ?? { defeatLoot: 'half' }
      state.value.options = { ...rest, ...(on ? { naturalCrit: true } : {}) }
      save()
    },
    /** 切換這個存檔的曆法一年天數（120 / 240 / 360 天；月份與季節天數自動按量調整並重算年齡） */
    setYearLengthDays: (days: YearLengthDays) => {
      if (!state.value) return
      const val = normalizeYearLength(days)
      const { yearLengthDays: _, ...rest } = state.value.options ?? { defeatLoot: 'half' }
      state.value.options = { ...rest, ...(val === 120 ? {} : { yearLengthDays: val }) }
      syncWorldAges(state.value)
      stepTick.value++
      save()
    },
    /** 切換這個存檔的「人物隨時間增長年齡」總開關（關閉時全員年齡保持不變） */
    setCharacterAging: (on: boolean) => {
      if (!state.value) return
      const { characterAging: _, ...rest } = state.value.options ?? { defeatLoot: 'half' }
      state.value.options = { ...rest, ...(on ? {} : { characterAging: false }) }
      syncWorldAges(state.value)
      stepTick.value++
      save()
    },
    /** 更換主角的身分標籤（存檔規則要允許，見 pcTags.ts） */
    setPcTags: (tags: string[]) => run((s) => setPcTags(s, tags)),
    descend: () => run((s) => (grid.descend(s), encounters.checkHostiles(s)), { onMap: true }),
    ascend: () => run((s) => (grid.ascend(s), encounters.checkHostiles(s)), { onMap: true }),
    guildDialog: ref<'board' | 'desk' | null>(null),
    searchProp: (x: number, y: number) => run((s) => grid.searchProp(s, x, y)),
    openNearbyChest: (x: number, y: number) => run((s) => grid.openNearbyChest(s, x, y)),
    // 對峙：避開、現身、偷襲或開戰、付過路費（蒙混與威嚇是主動行動）
    avoidFoes: () => run(encounters.avoidFoes),
    revealSelf: () => run(encounters.revealSelf),
    fightFoes: () => run((s) => encounters.fightFoes(s)),
    payToll: () => run(encounters.payToll),
    /** 灰石堡外幽暗洞窟支線 Boss 過場：選擇迎戰或聽魯恩勸告悄悄躲開 */
    startCaveBossCombat: () => run((s) => startCaveBossCombat(s)),
    avoidCaveBoss: () => run((s) => avoidCaveBoss(s)),
    grantDeprivedDungeonTorch: () => run((s) => grantDeprivedDungeonTorch(s), { narrate: false }),
    // 戰後處置被制伏的人：處決、放過、收為奴隸，連同順便做的劫財、劫色寫成一篇（主動行動走 perform）
    resolveCaptive: (id: string, choice: captives.CaptiveChoice, text?: string, deeds?: captives.CaptiveDeed[]) => run((s) => captives.resolveCaptive(s, id, choice, text, deeds)),
    recruitDefeatedCaptive: (id: string, opts?: { text?: string; dcDelta?: number; rationale?: string }) => run((s) => captives.recruitDefeatedCaptive(s, id, opts)),
    persuadeCaptive: (id: string) => run((s) => captives.persuadeAbductedCompanion(s, id)),
    enslaveCaptive: (id: string) => run((s) => captives.enslaveAbductedCompanion(s, id)),
    violateCaptive: (id: string, text?: string) => run((s) => captives.violateAbductedCompanion(s, id, text)),
    payFine: () => run(security.payFine),
    restAtSafeRoom: () => run((s) => rest.longRest(s, 'safe')),
    chooseDungeonExploreMode: () => run((s) => {
      s.dungeonExploreChoice = s.location
      delete s.dungeonModeConfirmed
      delete s.dungeonStory
      if (!s.position || grid.currentArea(s).location !== s.location) {
        grid.enterLocation(s)
      }
    }, { narrate: false, onMap: true }),
    chooseDungeonStoryMode: () => run((s) => {
      delete s.dungeonExploreChoice
      if (!s.dungeonStory || s.dungeonStory.id !== s.location) {
        enterStory(s)
      }
      s.dungeonModeConfirmed = true
    }, { narrate: false }),
    suspendDungeonStoryToGate: () => run((s) => {
      if (s.dungeonStory && s.dungeonStory.phase === 'opening' && s.dungeonStory.pages.length === 0 && !s.dungeonStory.readBattle && !s.dungeonStory.aftermath) {
        delete s.dungeonModeConfirmed
      }
    }, { narrate: false }),
    // 夥伴
    tavernCandidates: () => run(companions.tavernCandidates) ?? [],
    waitForParty: () => run(companions.waitForParty),
    acceptPartyOffer: (id: string) => run((s) => companions.acceptPartyOffer(s, id)),
    declinePartyOffer: (id: string) => run((s) => companions.declinePartyOffer(s, id)),
    requestLeave: (mode: 'sneak' | 'formal' | null) => run((s) => companions.requestLeave(s, mode)),
    marketStock: (kind: companions.MarketKind) => run((s) => companions.marketStock(s, kind)) ?? [],
    buySlave: (kind: companions.MarketKind, id: string, mark?: slavery.MarkChoice) => run((s) => companions.buySlave(s, kind, id, mark)),
    curioStock: () => run((s) => companions.curioStock(s)) ?? [],
    buyCurio: (item: string) => run((s) => companions.buyCurio(s, item)),
    chooseMark: (choice: slavery.MarkChoice) => run((s) => slavery.chooseMark(s, choice)),
    answerMasterEvent: (index: number) => run((s) => slavery.answerMasterEvent(s, index)),
    // 主動找主人（每天一次；slavery.ts 的 askMaster）
    askMaster: (id: string) => run((s) => { slavery.askMaster(s, id); return {} }),
    // 調教（主角對自己的奴隸）、娼館受訓、提議夥伴去接客（docs/LEWD_STATS.md 第 9、10 節）
    startTraining: (slave: string, course: string) => run((s) => { ownerTraining.startTraining(s, slave, course); return {} }),
    startBrothelTraining: (who?: string) => run((s) => brothelLife.startBrothelTraining(s, who)),
    proposeWork: (who: string) => run((s) => brothelLife.proposeWork(s, who)),
    // 等待回應的主人事件在內容編輯器被刪掉了：作廢
    dropMissingMasterEvent: () => run((s) => slavery.dropMissingMasterEvent(s)),
    // 成人向的戰敗事件：設定改成不發生（主角非自願、戰敗事件）時直接離開
    skipDefeatEvent: () => run(defeat.skipDefeatEvent),
    offerSelf: (kind: companions.MarketKind) => run((s) => companions.offerSelf(s, kind)),
    releaseSlave: (id: string) => run((s) => companions.releaseSlave(s, id)),
    acceptSuggestion: (id: string, text?: string) => run((s) => social.acceptSuggestion(s, id, text)),
    rejectSuggestion: (id: string) => run((s) => social.rejectSuggestion(s, id)),
    // 人際關係與共同記憶
    editRelationship: (id: string, patch: social.RelationshipPatch) => run((s) => social.editRelationship(s, id, patch)),
    /** 玩家手動修改指定 NPC 的年齡（僅影響當前存檔，不改動靜態 NPC 定義） */
    editNpcAge: (id: string, age: number) => run((s) => setNpcAge(s, id, age)),
    /** 歡愉的惡作劇：改隨機 NPC 的性別（寫成一則日誌） */
    swapNpcGender: (id: string, gender: string) => {
      const report = run((s) => swapNpcGender(s, id, gender))
      // 形象圖是舊性別的：退成舊版、清掉記住的描述（開了自動畫時重畫一張）
      if (report && state.value) void usePortraits().retire(state.value, id).catch(() => undefined)
      return report
    },
    addMemory: (m: Omit<social.Memory, 'id'>, opts?: bondWeb.ApplyMemoryBondOptions) =>
      run((s) => social.addMemory(s, m, opts)),
    editMemory: (id: string, patch: social.MemoryPatch) => run((s) => social.editMemory(s, id, patch)),
    deleteMemory: (id: string) => run((s) => social.deleteMemory(s, id)),
    dismissCutscene: () => { if (state.value) { state.value.pendingCutscene = null; stepTick.value++; save() } },
    focusedFacilityKind,
    // ---- 生活技藝熟練度、AI 自由烹飪與垂釣小遊戲 ----
    lifeSkillsDialogOpen,
    campDiceRequest,
    campRosterDialogOpen,
    openCampDice: (opponentId?: string | null) => {
      campDiceRequest.value = { seq: (campDiceRequest.value?.seq ?? 0) + 1, opponentId: opponentId ?? null }
    },
    openCampRosterDialog: () => { campRosterDialogOpen.value = true },
    closeCampRosterDialog: () => { campRosterDialogOpen.value = false },
    lifeSkillsDialogTab,
    cookingMinigameOpen,
    smithingMinigameOpen,
    smithingMinigamePreset,
    openLifeSkillsDialog: (tab: 'skills' | 'cooking' | 'fishing' = 'skills') => {
      lifeSkillsDialogTab.value = tab
      lifeSkillsDialogOpen.value = true
    },
    closeLifeSkillsDialog: () => { lifeSkillsDialogOpen.value = false },
    openSmithingMinigame: (preset?: {
      mode?: 'real' | 'practice'
      crafterId?: string
      base?: string
      material?: string
      aux?: { name: string; qty: number }[]
      opts?: craft.CraftOptions
      wish?: string
      autoStart?: boolean
    }) => {
      if (!state.value) return false
      lifeSkillsDialogOpen.value = false
      smithingMinigamePreset.value = preset ?? null
      smithingMinigameOpen.value = true
      return true
    },
    closeSmithingMinigame: () => { smithingMinigameOpen.value = false },
    settleSmithingMinigame: (
      target: smithingMinigame.SmithingWorkpieceTarget,
      sim: smithingMinigame.SmithingSimState,
      enchantState?: smithingMinigame.EnchantState,
    ): smithingMinigame.SmithingFinalResult => {
      const s = state.value
      if (!s) throw new Error('尚未開始遊戲')
      const res = smithingMinigame.settleSmithingSession(s, target, sim, enchantState)
      stepTick.value++
      save()
      return res
    },
    openCookingMinigame: () => {
      const s = state.value
      if (!s) return false
      const check = cookingDice.checkCookingVenue(s)
      if (!check.ok) {
        flash(check.reason ?? '目前此處無法生火烹飪', 3600)
        return false
      }
      if (check.feeCc > 0 && s.money_cc < check.feeCc) {
        flash(`借用${check.label}需要 ${check.feeCc} 白鸛柴火費，目前白鸛不足`, 3200)
        return false
      }
      lifeSkillsDialogOpen.value = false
      cookingMinigameOpen.value = true
      return true
    },
    closeCookingMinigame: () => { cookingMinigameOpen.value = false },
    addLifeFocus: (skillId: lifeSkills.LifeSkillId, charId?: string) => {
      const s = state.value
      if (!s) return false
      const c = s.party.find((m) => m.id === (charId ?? 'pc')) ?? s.party[0]
      if (!c) return false
      const ok = lifeSkills.addFocusStar(c, skillId)
      if (ok) {
        stepTick.value++
        save()
        flash(`★ 已為「${lifeSkills.lifeSkillDef(skillId).name}」投入 1 顆專注星`, 2400)
      }
      return ok
    },
    chooseLifePerk: (skillId: lifeSkills.LifeSkillId, perkId: string, charId?: string) => {
      const s = state.value
      if (!s) return { ok: false as const, reason: '尚未開始遊戲' }
      const c = s.party.find((m) => m.id === (charId ?? 'pc')) ?? s.party[0]
      if (!c) return { ok: false as const, reason: '找不到角色' }
      const res = lifeSkills.chooseLifePerk(c, skillId, perkId)
      if (res.ok) {
        stepTick.value++
        save()
        flash(`✦ 已領悟生活專精【${res.perk.name}】！`, 3200)
      } else {
        flash(res.reason, 2600)
      }
      return res
    },
    respecLifeSkill: (skillId: lifeSkills.LifeSkillId, charId?: string) => {
      const s = state.value
      if (!s) return { ok: false as const, reason: '尚未開始遊戲' }
      const c = s.party.find((m) => m.id === (charId ?? 'pc')) ?? s.party[0]
      if (!c) return { ok: false as const, reason: '找不到角色' }
      const res = lifeSkills.respecLifeSkill(s, c, skillId)
      if (res.ok) {
        stepTick.value++
        save()
        flash(`已花費 ${res.cost} 白鸛重置「${lifeSkills.lifeSkillDef(skillId).name}」全部專精`, 2800)
      } else {
        flash(res.reason, 2600)
      }
      return res
    },
    salvageGear: (itemName: string, crafterId?: string) => run((s) => salvageGear(s, itemName, crafterId), { narrate: false }),
    evalFreeCooking: async (
      mains: freeCooking.CookingIngredientPick[],
      seasonings: freeCooking.CookingIngredientPick[],
      method = '',
    ): Promise<freeCooking.CookingEvalResult> => {
      const settings = useSettings()
      if (!settings.ready('judge')) {
        return freeCooking.fallbackCookingEval(mains, seasonings, method)
      }
      try {
        const src = settings.sourceFor('judge')
        const ac = new AbortController()
        const timer = setTimeout(() => ac.abort(), 35000)
        const { completeText } = await import('@/narrator/providers')
        const raw = await completeText(
          src.provider,
          { ...src.config, showThinking: false },
          freeCooking.buildCookingEvalPrompt(mains, seasonings, method),
          ac.signal,
          (u) => addUsage(OTHER_USAGE, u, originOf('judge', src)),
        ).finally(() => clearTimeout(timer))
        return freeCooking.parseCookingEval(raw, mains, seasonings, method)
      } catch {
        return freeCooking.fallbackCookingEval(mains, seasonings, method)
      }
    },
    executeFreeCooking: async (
      mains: freeCooking.CookingIngredientPick[],
      seasonings: freeCooking.CookingIngredientPick[],
      method: string,
      evalInfo: freeCooking.CookingEvalResult,
      opts: { fromPrivateRecipe?: boolean; panSummary?: cookingDice.PanCookingSummary; venueFeeCc?: number } = {},
    ): Promise<freeCooking.CookingFinalResult | undefined> => {
      const s = state.value
      if (!s) return undefined
      const cook = s.party.find((m) => m.isPlayer) ?? s.party[0]!
      const adj = freeCooking.adjustedCookingDc(cook, evalInfo, mains, seasonings, !!opts.fromPrivateRecipe)
      const rollInfo = freeCooking.rollCookingCheck(s, cook, adj.dc, {
        fromPrivateRecipe: !!opts.fromPrivateRecipe,
        panSummary: opts.panSummary,
      })
      const allowSecond = lifeSkills.hasLifePerk(cook, 'cook_250_boost') || lifeSkills.hasLifePerk(cook, 'cook_300_master')
      const settings = useSettings()
      let aiRawOrPick: string | freeCooking.CookingAiEffectPick = freeCooking.fallbackCookingResult(
        mains,
        seasonings,
        evalInfo,
        rollInfo,
        opts.panSummary,
      )
      if (settings.ready('judge')) {
        try {
          const src = settings.sourceFor('judge')
          const ac = new AbortController()
          const timer = setTimeout(() => ac.abort(), 40000)
          const { completeText } = await import('@/narrator/providers')
          aiRawOrPick = await completeText(
            src.provider,
            { ...src.config, showThinking: false },
            freeCooking.buildCookingResultPrompt(mains, seasonings, method, evalInfo, rollInfo, allowSecond, opts.panSummary),
            ac.signal,
            (u) => addUsage(OTHER_USAGE, u, originOf('judge', src)),
          ).finally(() => clearTimeout(timer))
        } catch {
          aiRawOrPick = freeCooking.fallbackCookingResult(mains, seasonings, evalInfo, rollInfo, opts.panSummary)
        }
      }
      const res = freeCooking.finalizeFreeCooking(s, cook, mains, seasonings, evalInfo, rollInfo, aiRawOrPick, {
        panSummary: opts.panSummary,
        venueFeeCc: opts.venueFeeCc,
      })
      if (rollInfo.degree === 'fail' || rollInfo.degree === 'fumble') {
        newspaperActions.recordPlayerAntic(s, {
          kind: 'cook_fail',
          detail: `在灶台料理「${res.dishName}」時失手翻車`,
          locationId: s.location,
          targetName: res.dishName,
        })
      }
      if (adj.notes.length) res.extraNotes.unshift(...adj.notes)
      stepTick.value++
      save()
      flash(`🍳 做出【${res.dishName}】×${res.qty}！`, 3600)
      if (res.report && settings.autoNarrates(res.report) && settings.ready(settings.narrationFeature(res.report))) {
        void narrate(res.report)
      }
      return res
    },
    savePrivateCookingRecipe: (recipe: { name: string; mains: freeCooking.CookingIngredientPick[]; seasonings: freeCooking.CookingIngredientPick[]; method?: string; desc?: string; sampleConditionId?: string }) => {
      const s = state.value
      if (!s) return { ok: false as const, reason: '尚未開始遊戲' }
      const cook = s.party.find((m) => m.isPlayer) ?? s.party[0]!
      const res = freeCooking.savePrivateCookingRecipe(s, cook, recipe)
      if (res.ok) {
        stepTick.value++
        save()
        flash(`📖 已收錄私房食譜「${recipe.name}」`, 2600)
      } else {
        flash(res.reason, 2600)
      }
      return res
    },
    eatMealItem: (itemName: string, targetId?: string) => {
      const s = state.value
      if (!s) return { ok: false as const, reason: '尚未開始遊戲' }
      const res = freeCooking.eatMealItem(s, itemName, targetId)
      if (res.ok) {
        stepTick.value++
        save()
        flash(res.text, 3400)
      } else {
        flash(res.reason, 2600)
      }
      return res
    },
    castFishingLine: (opts: { bait?: string; timingBonus?: 0 | 1 | 2 } = {}) => {
      const s = state.value
      if (!s) return undefined
      try {
        const res = fishing.castFishingLine(s, opts)
        if (!res.caughtName) {
          const alreadyLoggedToday = (s.worldNews?.playerAntics ?? []).some(
            (a) => a.kind === 'fishing_fail' && a.day === s.time.day,
          )
          if (!alreadyLoggedToday) {
            newspaperActions.recordPlayerAntic(s, {
              kind: 'fishing_fail',
              detail: '在水畔苦等半晌連半條魚都沒釣著',
              locationId: s.location,
            })
          }
        }
        const readyAfterFish = commissions.syncCommissionPhysicalProgress(s)
        stepTick.value++
        save()
        const extra = readyAfterFish.length ? `（📌 臨時委託「${readyAfterFish[0]!.title}」已達成條件！）` : ''
        flash((res.caughtName ? `🎣 釣起【${res.caughtName}】${res.coinsGained ? `（+${res.coinsGained} 白鸛）` : `×${res.caughtQty}`}` : '🎣 這回沒咬鉤，再接再厲！') + extra, 3400)
        return res
      } catch (e) {
        flash(e instanceof Error ? e.message : String(e), 2800)
        return undefined
      }
    },
    /** 接下某位 NPC 的臨時委託（公開型或已套話揭露型） */
    acceptCommission: (commissionId: string) => {
      const s = state.value
      if (!s) return { ok: false as const, reason: '尚未開始遊戲' }
      const res = commissions.acceptCommission(s, commissionId)
      if (res.ok) {
        commissions.syncCommissionPhysicalProgress(s)
        stepTick.value++
        hereTick.value++
        save()
        flash(`📌 已接下臨時委託「${res.commission.title}」（委託人：${res.commission.giverName}）`, 3600)
      } else {
        flash(res.error, 2800)
      }
      return res
    },
    /** 放棄進行中的臨時委託 */
    abandonCommission: (commissionId: string) => {
      const s = state.value
      if (!s) return false
      const c = commissions.failCommission(s, commissionId, '你主動放棄了這份臨時委託', false)
      if (c) {
        stepTick.value++
        hereTick.value++
        save()
        flash(`已放棄臨時委託「${c.title}」`, 2600)
        return true
      }
      return false
    },
    /** 向委託人正式交付已滿足條件的臨時委託，結算報酬並寫入冒險日誌觸發 AI 交付對話正文 */
    turnInCommission: (commissionId: string, playerSay?: string) => {
      const s = state.value
      if (!s) return { ok: false as const, error: '尚未開始遊戲' }
      let outcome: ReturnType<typeof commissions.turnInCommissionWithReport> | undefined
      run((st) => {
        outcome = commissions.turnInCommissionWithReport(st, commissionId, playerSay)
        return outcome.ok ? outcome.report : undefined
      }, { narrate: true })
      const res = outcome ?? { ok: false as const, error: '交付失敗' }
      if (res.ok) {
        const parts: string[] = []
        if (res.money > 0) parts.push(`+${res.money} 白鸛`)
        if (res.xp > 0) parts.push(`經驗 +${res.xp}`)
        if (res.affinity > 0) parts.push(`好感 +${res.affinity}`)
        flash(`🎉 已向${res.commission.giverName}交付「${res.commission.title}」！${parts.length ? `（${parts.join('、')}）` : ''}`, 4200)
      } else {
        flash(res.error, 2800)
      }
      return res
    },
    /** 對持有「隱秘型」臨時委託的 NPC 主動發起試探套話檢定（透過主動行動與開放世界指令總線判定揭露） */
    inquireCommission: async (npcId: string, customText?: string) => {
      const s = state.value
      if (!s) return
      const c = commissions.npcGiverCommission(s, npcId)
      if (!c || c.visibility !== 'hidden' || c.status !== 'offered') return
      const knownCode = s.worldNews?.knownCodePhrases?.[c.id]
      const defaultProbe = knownCode
        ? `你壓低聲音靠近${c.giverName}，順口報出《白鸛月報》夾縫廣告上的暗號「${knownCode}」，試探對方究竟想暗中託付什麼事。`
        : `你壓低聲音靠近${c.giverName}，點破對方方才欲言又止的神態，試探他究竟想暗中託付什麼事。`
      const probeText = (customText ?? '').trim() || defaultProbe
      await perform({
        kind: 'free',
        target: npcId,
        text: probeText,
        overrideAttr: c.revealCheck?.attr ?? 'cha',
        overrideDc: commissions.effectiveRevealDc(s, c),
      })
    },
    /** 手動刷新指定城鎮臨時委託（並觸發 AI 批次潤色） */
    refreshCommissionsNow: (locId?: string) => {
      const s = state.value
      if (!s) return
      const targetLoc = locId || grid.currentArea(s).location || s.location
      if (!targetLoc) return
      commissions.refreshCityCommissions(s, targetLoc, { force: true })
      stepTick.value++
      hereTick.value++
      save()
      void flavorCityCommissions(targetLoc)
    },
    // 記憶驅動羈絆關係網
    refineBondWithAi,
    cancelBondTransition,
    confirmBondConfession,
    syncAllBonds,
    // 爵位與世界名聲系統
    nobilityPanelOpen,
    openNobilityPanel,
    closeNobilityPanel,
    // 5E 職業分支・子職業覺醒全局彈窗
    subclassDialogMemberId,
    openSubclassDialog,
    closeSubclassDialog,
    requestNobleEndorsement,
    promoteNobility,
    claimNobilityStipend,
    // 月度大事件與《白鸛月報》
    newspaperModalOpen,
    newspaperTargetIssueId,
    pendingWorldMapFocusLoc,
    unreadNewspaperCount,
    openNewspaper,
    closeNewspaper,
    dismissNewspaperToast,
    trackNewspaperArticle,
    toggleNewspaperClipping,
    subscribeNewspaper,
    flyToWorldLocation,
    polishNewspaperIssueWithAi,
    // 嘴炮系統（爐火舌戰）
    activeDebate,
    debateLoading,
    debateLoadingMeta,
    debateInterjecting,
    debateDeckDialogOpen,
    debatePlayerBubble,
    debateEnemyBubble,
    openDebateDeckDialog,
    closeDebateDeckDialog,
    startDebate,
    cancelDebateLoading,
    switchDebatePreset,
    saveDebateDeck,
    flipDebateCoin,
    playDebateCardAction,
    submitDebateInterjection,
    endDebateTurn,
    forfeitDebateAction,
    claimDebateInsightAction,
    closeDebate,
    syncDebateSpectators,
  }
})

/** AbilityPicker 的值（"成員|能力"）轉成主動行動的 use */
export function parseUse(value: string): { member: string; ability: string } | undefined {
  const [member, ability] = value.split('|')
  return member && ability ? { member, ability } : undefined
}

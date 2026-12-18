// 月度大事件模擬引擎（Layer 2：嚴禁 import state.ts；僅單向 import ./newspaper，零循環依賴）
// 負責：六維約束器、黑天鵝機率曲線與冷卻、反主角性生活漣漪雷達、三階段跨月演化、自主世界演算與防雪崩同步。

import {
  MONTHLY_EVENT_BY_ID,
  MONTHLY_EVENT_TEMPLATES,
  type WorldEventTemplate,
} from '../data/world/monthlyEvents'
import { DAYS_PER_MONTH, resolveCalendar } from './calendar'
import { findLocation, geography, locationName, namedNpcById } from './data'
import { publishMonthlyNewspaper } from './newspaper'
import {
  PROCEDURAL_CORE_COOLDOWN_PREFIX,
  buildProceduralSurvivorLine,
  evolveProceduralModifiers,
  extractProceduralCoreId,
  isNegativeWorldEvent,
  synthesizeProceduralWorldEvent,
} from './proceduralEvents'
import { Rng } from './rng'
import { hasFlag, locationOpen } from './storyFlags'
import type { GameState, NpcNews, PlayerNobleRankId } from './types'
import { routeMatchesKey } from './worldModifiers'
import type {
  PlayerAnticKind,
  WorldEventChronicleEntry,
  WorldEventRipple,
  WorldEventSeason,
  WorldEventStage,
  WorldEventTier,
  WorldMajorEvent,
  WorldNewsState,
} from './worldNewsTypes'

type StateWithWorldNews = GameState & { worldNews?: WorldNewsState }
type MonthlyNewspaperPublisher = (state: GameState, absMonth: number, rng: Rng) => unknown

/** 世界壓力預算上限（常規 1 / 意外 2 / 黑天鵝 4） */
export const WORLD_STRESS_BUDGET = 6
/** 同時活躍的月度大事件上限 */
export const MAX_ACTIVE_WORLD_EVENTS = 3
/** 程序化動態合成大事件預設占比（85% 動態合成，15% 經典手工事件彩蛋） */
export const PROCEDURAL_EVENT_RATIO = 0.85
/** 大陸編年史最大留存條目數 */
export const MAX_CHRONICLE_ENTRIES = 60
/** 近期題材紀錄上限（取近 3 筆做 ×0.35 衰減） */
const MAX_RECENT_CATEGORIES = 6
/** 玩家近期離譜事蹟上限 */
const MAX_PLAYER_ANTICS = 12
/** 每位 NPC 近況留存上限（與 npcLife.ts 的 NEWS_KEEP 一致） */
const NPC_NEWS_KEEP = 6

const NOBLE_RANK_LABEL: Record<PlayerNobleRankId, string> = {
  knight: '騎士',
  baron: '男爵',
  viscount: '子爵',
  earl: '伯爵',
  duke: '公爵',
}

let customPublisher: MonthlyNewspaperPublisher | undefined

/** 可選覆寫月報發行器（供測試或自訂編排使用；未設定時直接呼叫 ./newspaper 的 publishMonthlyNewspaper） */
export function setMonthlyNewspaperPublisher(fn: MonthlyNewspaperPublisher | undefined): void {
  customPublisher = fn
}

/** 將遊戲天數（1-based）換算為絕對月份索引（0-based，每 30 天為一月） */
export function absMonthOfDay(day: number): number {
  const safeDay = Number.isFinite(day) ? Math.max(1, Math.floor(day)) : 1
  return Math.floor((safeDay - 1) / DAYS_PER_MONTH)
}

function monthDateLabel(state: GameState, absMonth: number): string {
  const day = absMonth * DAYS_PER_MONTH + 1
  const cal = resolveCalendar(day, state.flags?.seasonOverride, state.options?.yearLengthDays)
  return `第 ${cal.year} 年 ${cal.month} 月・${cal.monthName}`
}

function factionNameOf(factionId: string | undefined): string {
  if (!factionId) return '當地勢力'
  return geography.factions.find((f) => f.id === factionId)?.name ?? factionId
}

function regionDominantFaction(regionId: string): string | undefined {
  return geography.regions.find((r) => r.id === regionId)?.dominant
}

/** 確保 state.worldNews 已初始化且所有欄位結構完整（相容舊存檔） */
export function ensureWorldNewsState(state: GameState): WorldNewsState {
  const s = state as StateWithWorldNews
  const curMonth = absMonthOfDay(state.time?.day ?? 1)
  if (!s.worldNews) {
    s.worldNews = {
      lastSettledMonth: curMonth,
      activeEvents: [],
      chronicle: [],
      issues: [],
      activeMarketPins: [],
      clippings: [],
      eventCooldowns: {},
      recentCategories: [],
      monthsSinceBlackSwan: 0,
      blackSwanCooldownUntilMonth: 2,
      triggeredUniqueEvents: [],
      fluffCooldowns: {},
      errataQueue: [],
      knownCodePhrases: {},
      playerAntics: [],
    }
    return s.worldNews
  }

  const wn = s.worldNews
  if (!Number.isFinite(wn.lastSettledMonth)) wn.lastSettledMonth = curMonth
  wn.activeEvents ??= []
  wn.chronicle ??= []
  wn.issues ??= []
  wn.activeMarketPins ??= []
  wn.clippings ??= []
  wn.eventCooldowns ??= {}
  wn.recentCategories ??= []
  if (!Number.isFinite(wn.monthsSinceBlackSwan)) wn.monthsSinceBlackSwan = 0
  if (!Number.isFinite(wn.blackSwanCooldownUntilMonth)) wn.blackSwanCooldownUntilMonth = 2
  wn.triggeredUniqueEvents ??= []
  wn.fluffCooldowns ??= {}
  wn.errataQueue ??= []
  wn.knownCodePhrases ??= {}
  wn.playerAntics ??= []
  return wn
}

/**
 * 計算當月黑天鵝觸發機率：
 * - 前 2 個月（absMonth < 2）強制 0%；
 * - 冷卻期內強制 0%；
 * - 第 3 月起由 4% 隨未觸發月數遞增，最高封頂 22%。
 */
export function computeBlackSwanChance(wn: WorldNewsState, absMonth: number): number {
  if (absMonth < 2) return 0
  if (absMonth < wn.blackSwanCooldownUntilMonth) return 0
  const eligibleMonths = Math.max(0, absMonth - Math.max(2, wn.blackSwanCooldownUntilMonth))
  const pressureMonths = Math.max(0, wn.monthsSinceBlackSwan - 2)
  const step = Math.min(eligibleMonths, pressureMonths)
  return Math.min(0.22, Math.round((0.04 + step * 0.03) * 1000) / 1000)
}

function currentStressOf(events: readonly WorldMajorEvent[]): number {
  let sum = 0
  for (const ev of events) {
    if (!ev.resolved) sum += ev.stress
  }
  return sum
}

/** 六維約束檢驗：判斷某模板於當月是否允許觸發 */
function isTemplateEligible(
  state: GameState,
  wn: WorldNewsState,
  tpl: WorldEventTemplate,
  absMonth: number,
  season: WorldEventSeason,
  activeEvents: readonly WorldMajorEvent[],
): boolean {
  const c = tpl.constraints

  // 維度 1：季節約束（黑天鵝無視季節）
  if (tpl.tier !== 'black_swan') {
    if (c.seasons?.length && !c.seasons.includes(season)) return false
    if (c.forbidSeasons?.length && c.forbidSeasons.includes(season)) return false
  }

  // 維度 2：地理與開放度約束（排除未開放城邦與主題園區）
  const requiredLocs = new Set<string>([...tpl.locationIds, ...(c.requireOpenLocations ?? [])])
  for (const locId of requiredLocs) {
    const loc = findLocation(locId)
    if (!loc) return false
    if (loc.park) return false
    if (!locationOpen(state, locId)) return false
  }

  // 維度 3：勢力／世界態與唯一性約束
  if (c.minMonth !== undefined && absMonth < c.minMonth) return false
  if (c.unique && wn.triggeredUniqueEvents.includes(tpl.id)) return false
  if (c.requireFlags?.some((flag) => !hasFlag(state, flag))) return false
  if (c.forbidFlags?.some((flag) => hasFlag(state, flag))) return false

  // 維度 4：互斥組、禁止重複活躍模板、單大區負面併發 ≤ 1
  for (const ev of activeEvents) {
    if (ev.resolved) continue
    if (ev.templateId === tpl.id) return false
    const activeTpl = MONTHLY_EVENT_BY_ID[ev.templateId]
    if (c.mutexGroup && activeTpl?.constraints.mutexGroup === c.mutexGroup) return false
    if (c.negative && ev.regionId === tpl.regionId && isNegativeWorldEvent(ev)) return false
  }

  // 維度 5：模板冷卻
  const lastMonth = wn.eventCooldowns[tpl.id]
  if (lastMonth !== undefined && absMonth - lastMonth < c.cooldownMonths) return false

  // 維度 6：世界壓力預算（WorldStressBudget ≤ 6）
  if (currentStressOf(activeEvents) + tpl.stress > WORLD_STRESS_BUDGET) return false

  return true
}

/** 維度 6（權重衰減）：近 3 個月每出現 1 次同題材，權重乘以 0.35 */
function effectiveTemplateWeight(wn: WorldNewsState, tpl: WorldEventTemplate): number {
  const recent3 = wn.recentCategories.slice(-3)
  let hits = 0
  for (const cat of recent3) {
    if (cat === tpl.category) hits++
  }
  return Math.max(0.05, tpl.weight * Math.pow(0.35, hits))
}

function pickWeightedTemplate(
  rng: Rng,
  candidates: readonly WorldEventTemplate[],
  wn: WorldNewsState,
): WorldEventTemplate | undefined {
  if (!candidates.length) return undefined
  const weights = candidates.map((tpl) => effectiveTemplateWeight(wn, tpl))
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return candidates[0]
  let r = rng.next() * total
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i]!
    if (r < 0) return candidates[i]
  }
  return candidates[candidates.length - 1]
}

/** 推斷不在隊伍內的 NPC 當前所在城鎮 ID（僅唯讀查詢，不改動狀態） */
function inferNpcLocationId(state: GameState, npcId: string): string | undefined {
  const rec = state.npcs?.[npcId]
  if (rec?.dead) return undefined
  if (rec?.cohabit?.home) {
    const home = state.homes?.[rec.cohabit.home]
    if (home?.location) return home.location
  }
  if (rec?.staying) {
    if (rec.staying.startsWith('tavern:')) return rec.staying.slice('tavern:'.length)
    const home = state.homes?.[rec.staying]
    if (home?.location) return home.location
  }
  const move = state.npcMovement?.[npcId]
  if (move && typeof move === 'object' && 'location' in move && typeof (move as { location?: unknown }).location === 'string') {
    return (move as { location: string }).location
  }
  if (rec?.location) return rec.location
  return namedNpcById(npcId)?.location
}

/**
 * 反主角性「生活漣漪雷達」：
 * 事件選址完全不偏向主角，但在事件落地後掃描 P1→P5 主角真實人際／房產／爵位／商路／在途熟人；
 * 每則事件最多回傳 2 條漣漪，零命中則回傳空陣列（絕不強行硬湊）。
 */
export function scanPlayerRipples(state: GameState, event: WorldMajorEvent): WorldEventRipple[] {
  const ripples: WorldEventRipple[] = []
  const seenKey = new Set<string>()
  const eventLocSet = new Set(event.locationIds)
  const eventFactionSet = new Set(event.factionIds ?? [])
  const domFaction = regionDominantFaction(event.regionId)
  if (domFaction) eventFactionSet.add(domFaction)
  const inPartyIds = new Set(state.party.map((m) => m.id))
  const recruitedSet = new Set(state.recruited ?? [])
  const tpl = MONTHLY_EVENT_BY_ID[event.templateId]

  const pushRipple = (r: WorldEventRipple) => {
    if (ripples.length >= 2) return
    const key = `${r.kind}:${r.npcId ?? ''}:${r.locationId ?? ''}`
    if (seenKey.has(key)) return
    seenKey.add(key)
    ripples.push(r)
  }

  // P1：摯愛／配偶／高好感熟人（affinity >= 30）或前隊友身處事件地點或同大區
  const relEntries = Object.entries(state.relationships ?? {})
    .filter(([id, rel]) => {
      if (inPartyIds.has(id)) return false
      if (state.npcs?.[id]?.dead) return false
      return (
        rel.romance === 'spouse' ||
        rel.romance === 'lover' ||
        rel.affinity >= 30 ||
        recruitedSet.has(id)
      )
    })
    .sort(([, a], [, b]) => {
      const aRom = a.romance === 'spouse' ? 3 : a.romance === 'lover' ? 2 : 0
      const bRom = b.romance === 'spouse' ? 3 : b.romance === 'lover' ? 2 : 0
      return (bRom - aRom) || (b.affinity - a.affinity)
    })

  for (const [npcId, rel] of relEntries) {
    if (ripples.length >= 2) break
    // 若該 NPC 正在跨城旅途中，留給 P5 處理更精準
    if (state.npcJourneys?.[npcId]?.status === 'travelling') continue
    const npcLoc = inferNpcLocationId(state, npcId)
    if (!npcLoc) continue
    const npcRegion = findLocation(npcLoc)?.region
    const directHit = eventLocSet.has(npcLoc)
    const regionHit = npcRegion === event.regionId
    if (!directHit && !regionHit) continue

    const place = locationName(npcLoc)
    const relationTag =
      rel.romance === 'spouse'
        ? '你的伴侶'
        : rel.romance === 'lover'
          ? '你的戀人'
          : recruitedSet.has(npcId)
            ? '曾並肩同行的舊友'
            : '你的熟人'
    if (!event.involvedNpcIds.includes(npcId)) {
      event.involvedNpcIds.push(npcId)
    }
    pushRipple({
      id: `${event.uid}:p1:${npcId}`,
      priority: 1,
      kind: 'friend_involved',
      npcId,
      npcName: rel.name,
      locationId: npcLoc,
      headline: `${rel.name}正身處${place}風波中`,
      detail: `${relationTag}${rel.name}近來常駐${place}，正好碰上「${event.title}」的浪潮，若順路不妨前去探望照應。`,
    })
  }

  // P2：玩家置產（homes）位於事件城鎮或同大區
  if (ripples.length < 2 && state.homes) {
    for (const home of Object.values(state.homes)) {
      if (ripples.length >= 2) break
      const homeRegion = findLocation(home.location)?.region
      const directHit = eventLocSet.has(home.location)
      const regionHit = homeRegion === event.regionId
      if (!directHit && !regionHit) continue
      const place = locationName(home.location)
      pushRipple({
        id: `${event.uid}:p2:${home.id}`,
        priority: 2,
        kind: 'home_affected',
        locationId: home.location,
        headline: `${place}私宅「${home.name}」受世局波及`,
        detail: `你名下位於${place}的宅邸「${home.name}」正處此次事件輻射區內，周邊市價與治安皆有波動。`,
      })
    }
  }

  // P3：玩家受封爵位所屬王國／勢力捲入事件
  if (ripples.length < 2 && state.nobility?.byFaction) {
    for (const [factionId, rec] of Object.entries(state.nobility.byFaction)) {
      if (ripples.length >= 2) break
      if (!eventFactionSet.has(factionId)) continue
      const fName = factionNameOf(factionId)
      const rankLabel = NOBLE_RANK_LABEL[rec.rank] ?? rec.rank
      const targetLoc = event.locationIds[0]
      pushRipple({
        id: `${event.uid}:p3:${factionId}`,
        priority: 3,
        kind: 'nobility_summons',
        locationId: targetLoc,
        headline: `${fName}向轄下${rankLabel}發布世局通報`,
        detail: `身為${fName}${rankLabel}，你收到議事廳轉發的緊急局勢簡報，此時馳援當地公會或可倍增聲望與功績。`,
      })
    }
  }

  // P4：玩家曾造訪的城鎮或熟悉大區浮現商機
  if (ripples.length < 2 && state.visitedTowns?.length) {
    const visitedSet = new Set(state.visitedTowns)
    const hasPriceMod = event.modifiers.some((m) => m.kind === 'price_mult')
    const hitLoc = event.locationIds.find((id) => visitedSet.has(id))
      ?? (hasPriceMod ? state.visitedTowns.find((id) => findLocation(id)?.region === event.regionId) : undefined)
    if (hitLoc && (hasPriceMod || event.category === 'trade')) {
      const place = locationName(hitLoc)
      const hint = tpl?.tradeHookHint
        ?? event.modifiers.find((m) => m.kind === 'price_mult')?.badgeText
        ?? '當地大宗物資價格出現明顯價差'
      pushRipple({
        id: `${event.uid}:p4:${hitLoc}`,
        priority: 4,
        kind: 'trade_opportunity',
        locationId: hitLoc,
        headline: `${place}行情異動，浮現套利窗口`,
        detail: `你曾踏足的${place}因本月變局出現顯著行情波動：${hint}。`,
      })
    }
  }

  // P5：認識的 NPC 正走在受事件波及的跨城路線上
  if (ripples.length < 2 && state.npcJourneys) {
    for (const journey of Object.values(state.npcJourneys)) {
      if (ripples.length >= 2) break
      const rel = state.relationships?.[journey.npcId]
      if (!rel || inPartyIds.has(journey.npcId) || state.npcs?.[journey.npcId]?.dead) continue
      const curLeg = journey.legs[journey.legIndex]
      const touchesRoute =
        !!curLeg &&
        !!event.routeKeys?.some((rk) => routeMatchesKey(curLeg.from, curLeg.to, rk))
      const touchesLoc =
        eventLocSet.has(journey.origin) ||
        eventLocSet.has(journey.destination) ||
        (!!curLeg && (eventLocSet.has(curLeg.from) || eventLocSet.has(curLeg.to)))
      const touchesRegion =
        findLocation(journey.destination)?.region === event.regionId ||
        (!!curLeg && findLocation(curLeg.to)?.region === event.regionId)
      if (!touchesRoute && !touchesLoc && !touchesRegion) continue

      const destName = locationName(journey.destination)
      if (!event.involvedNpcIds.includes(journey.npcId)) {
        event.involvedNpcIds.push(journey.npcId)
      }
      pushRipple({
        id: `${event.uid}:p5:${journey.npcId}`,
        priority: 5,
        kind: 'acquaintance_stranded',
        npcId: journey.npcId,
        npcName: rel.name,
        locationId: journey.destination,
        headline: `在途熟人${rel.name}行程或受阻`,
        detail: `${rel.name}正趕往${destName}，沿途恰逢本月異變導致路況波折，行旅恐有延誤。`,
      })
    }
  }

  return ripples.sort((a, b) => a.priority - b.priority).slice(0, 2)
}

/** 寫入熟人劫後餘生近況到 state.npcLife.news（絕不強制賜死任何熟人） */
function appendSurvivorNews(
  state: GameState,
  ev: WorldMajorEvent,
  tpl: WorldEventTemplate | undefined,
  curDay: number,
): void {
  if (!ev.involvedNpcIds.length) return
  const life = (state.npcLife ??= { last: curDay, news: {} })
  const place = locationName(ev.locationIds[0])
  for (const npcId of ev.involvedNpcIds) {
    if (state.npcs?.[npcId]?.dead) continue
    const rel = state.relationships?.[npcId]
    const npcName = rel?.name ?? state.npcs?.[npcId]?.name ?? namedNpcById(npcId)?.name
    if (!npcName) continue
    const templateLine =
      tpl?.npcSurvivorLine ?? buildProceduralSurvivorLine(ev, place)
    const text = templateLine.replace(/\{name\}/g, npcName).replace(/\{place\}/g, place)
    const entry: NpcNews = {
      day: curDay,
      text,
      place,
      source: 'recorded',
      facts: [`於${place}經歷「${ev.title}」並平安脫險`],
    }
    const list = (life.news[npcId] ??= [])
    if (!list.some((item) => item.text === text && Math.abs(item.day - curDay) <= 30)) {
      list.push(entry)
      if (list.length > NPC_NEWS_KEEP) list.splice(0, list.length - NPC_NEWS_KEEP)
    }
  }
}

/** 執行第 2 月末自主世界演算（玩家未介入時：65% NPC 英雄／勢力平定，35% 慘勝留餘波） */
function resolveAutonomousOutcome(
  state: GameState,
  ev: WorldMajorEvent,
  tpl: WorldEventTemplate | undefined,
  curDay: number,
  rng: Rng,
): void {
  if (ev.resolvedBy) return
  const dynRes = ev.resolutionScripts
  if (ev.playerContributed) {
    ev.resolvedBy = 'player'
    ev.resolutionNote =
      ev.resolutionNote ||
      dynRes?.player ||
      tpl?.resolutions.player ||
      '在你的積極介入下，這場風波順利平息。'
  } else if (rng.chance(0.65)) {
    const byHeroes = rng.chance(0.55)
    ev.resolvedBy = byHeroes ? 'npc_heroes' : 'faction'
    ev.resolutionNote = byHeroes
      ? (dynRes?.npc_heroes ?? tpl?.resolutions.npc_heroes ?? '數支知名冒險者小隊挺身而出，將危機成功壓制。')
      : (dynRes?.faction ?? tpl?.resolutions.faction ?? '當地主要勢力聯手調度兵力與物資，穩住了失控局勢。')
  } else {
    ev.resolvedBy = 'natural'
    ev.resolutionNote =
      dynRes?.natural ?? tpl?.resolutions.natural ?? '局勢在歷經艱辛耗損後逐漸平息，留下一片待整的餘波。'
  }
  appendSurvivorNews(state, ev, tpl, curDay)
}

function applyStageToEvent(
  state: GameState,
  ev: WorldMajorEvent,
  tpl: WorldEventTemplate | undefined,
  nextStage: WorldEventStage,
  curAbsMonth: number,
): void {
  ev.stage = nextStage
  ev.stageStartedMonth = curAbsMonth
  const dynamicStage = ev.stageScripts?.[nextStage]
  const tplStage = tpl?.stages[nextStage]
  if (dynamicStage) {
    ev.title = dynamicStage.title
    ev.factSummary = dynamicStage.factSummary
    ev.articleBody = dynamicStage.articleBody
    ev.modifiers = tplStage?.modifiers
      ? tplStage.modifiers.map((m) => ({ ...m }))
      : evolveProceduralModifiers(ev, nextStage)
  } else if (tplStage) {
    ev.title = tplStage.title
    ev.factSummary = tplStage.factSummary
    ev.articleBody = tplStage.articleBody
    ev.modifiers = tplStage.modifiers.map((m) => ({ ...m }))
  }
  if (nextStage === 3) {
    // 餘波期釋放部分世界壓力，避免卡死次月新事件
    ev.stress = Math.max(1, Math.min(ev.stress, ev.tier === 'black_swan' ? 2 : 1))
  }
  ev.ripples = scanPlayerRipples(state, ev)
}

function archiveEventToChronicle(
  state: GameState,
  wn: WorldNewsState,
  ev: WorldMajorEvent,
  endedMonth: number,
): WorldEventChronicleEntry {
  ev.resolved = true
  const entry: WorldEventChronicleEntry = {
    uid: ev.uid,
    templateId: ev.templateId,
    tier: ev.tier,
    category: ev.category,
    title: ev.title,
    startedMonth: ev.startedMonth,
    endedMonth,
    dateLabel: monthDateLabel(state, ev.startedMonth),
    regionId: ev.regionId,
    resolvedBy: ev.resolvedBy ?? 'natural',
    summary: ev.resolutionNote || ev.factSummary,
  }
  if (!wn.chronicle.some((c) => c.uid === entry.uid)) {
    wn.chronicle.push(entry)
    if (wn.chronicle.length > MAX_CHRONICLE_ENTRIES) {
      wn.chronicle.splice(0, wn.chronicle.length - MAX_CHRONICLE_ENTRIES)
    }
  }
  return entry
}

/**
 * 推進當前活躍大事件的跨月三階段演化：
 * - Stage 1（初發）→ Stage 2（發酵高潮）→ Stage 3（自主演算結局＋餘波）→ 自動歸檔至 chronicle。
 * - 若遇大跨度跳天（如一次跳數百天），直接將過期事件完成自主演算並歸檔，不產生中間雪崩。
 */
export function advanceActiveEventsForMonth(
  state: GameState,
  curAbsMonth: number,
  curDay: number,
  rng: Rng,
): { advanced: WorldMajorEvent[]; archived: WorldEventChronicleEntry[] } {
  const wn = ensureWorldNewsState(state)
  const remaining: WorldMajorEvent[] = []
  const advanced: WorldMajorEvent[] = []
  const archived: WorldEventChronicleEntry[] = []

  for (const ev of wn.activeEvents) {
    const tpl = MONTHLY_EVENT_BY_ID[ev.templateId]
    const elapsedMonths = curAbsMonth - ev.startedMonth

    // 已超過三個月壽命、或原處於 Stage 3 跨入新月、或已過 endDay → 歸檔
    if (ev.resolved || elapsedMonths >= 3 || ev.stage >= 3 || curDay > ev.endDay) {
      resolveAutonomousOutcome(state, ev, tpl, curDay, rng)
      const endedMonth = Math.min(curAbsMonth, ev.startedMonth + 3)
      archived.push(archiveEventToChronicle(state, wn, ev, endedMonth))
      continue
    }

    const targetStage: WorldEventStage = elapsedMonths >= 2 ? 3 : elapsedMonths >= 1 ? 2 : 1
    if (targetStage > ev.stage) {
      if (targetStage === 3) {
        resolveAutonomousOutcome(state, ev, tpl, curDay, rng)
      }
      applyStageToEvent(state, ev, tpl, targetStage, curAbsMonth)
      advanced.push(ev)
    }
    remaining.push(ev)
  }

  wn.activeEvents = remaining
  return { advanced, archived }
}

function instantiateEvent(
  state: GameState,
  tpl: WorldEventTemplate,
  curAbsMonth: number,
  rng: Rng,
): WorldMajorEvent {
  const stage1 = tpl.stages[1]
  const startDay = curAbsMonth * DAYS_PER_MONTH + 1
  const endDay = (curAbsMonth + 3) * DAYS_PER_MONTH
  const uid = `we_${curAbsMonth}_${tpl.id}_${rng.int(100, 999)}`

  const ev: WorldMajorEvent = {
    uid,
    templateId: tpl.id,
    tier: tpl.tier,
    category: tpl.category,
    title: stage1.title,
    factSummary: stage1.factSummary,
    articleBody: stage1.articleBody,
    stage: 1,
    startedMonth: curAbsMonth,
    stageStartedMonth: curAbsMonth,
    startDay,
    endDay,
    regionId: tpl.regionId,
    locationIds: [...tpl.locationIds],
    routeKeys: tpl.routeKeys ? [...tpl.routeKeys] : undefined,
    factionIds: tpl.factionIds ? [...tpl.factionIds] : undefined,
    stress: tpl.stress,
    involvedNpcIds: [],
    ripples: [],
    modifiers: stage1.modifiers.map((m) => ({ ...m })),
  }
  ev.ripples = scanPlayerRipples(state, ev)
  return ev
}

function registerSpawnedEvent(
  wn: WorldNewsState,
  tpl: WorldEventTemplate | undefined,
  ev: WorldMajorEvent,
  curAbsMonth: number,
  rng: Rng,
): void {
  wn.activeEvents.push(ev)
  wn.eventCooldowns[ev.templateId] = curAbsMonth
  const coreId = extractProceduralCoreId(ev.templateId)
  if (coreId) {
    wn.eventCooldowns[`${PROCEDURAL_CORE_COOLDOWN_PREFIX}${coreId}`] = curAbsMonth
  }
  wn.recentCategories.push(ev.category)
  if (wn.recentCategories.length > MAX_RECENT_CATEGORIES) {
    wn.recentCategories.splice(0, wn.recentCategories.length - MAX_RECENT_CATEGORIES)
  }
  if (ev.tier === 'black_swan') {
    wn.monthsSinceBlackSwan = 0
    wn.blackSwanCooldownUntilMonth = curAbsMonth + rng.int(6, 10)
    if (tpl?.constraints.unique && !wn.triggeredUniqueEvents.includes(tpl.id)) {
      wn.triggeredUniqueEvents.push(tpl.id)
    }
  }
}

function eligibleByTier(
  state: GameState,
  wn: WorldNewsState,
  tier: WorldEventTier,
  curAbsMonth: number,
  season: WorldEventSeason,
): WorldEventTemplate[] {
  return MONTHLY_EVENT_TEMPLATES.filter(
    (tpl) =>
      tpl.tier === tier &&
      isTemplateEligible(state, wn, tpl, curAbsMonth, season, wn.activeEvents),
  )
}

/**
 * 依層級生成一則大事件：
 * - 預設 85% 機率走 `synthesizeProceduralWorldEvent` 全動態多維組合合成；
 * - 15% 機率穿插經典手工事件作為彩蛋；
 * - 若優先管線因六維約束無候選，自動無縫回退另一管線，確保世界不空轉。
 */
function spawnEventForTier(
  state: GameState,
  wn: WorldNewsState,
  tier: WorldEventTier,
  curAbsMonth: number,
  season: WorldEventSeason,
  rng: Rng,
): WorldMajorEvent | undefined {
  const preferProcedural = rng.chance(PROCEDURAL_EVENT_RATIO)

  const tryProcedural = (): WorldMajorEvent | undefined => {
    const ev = synthesizeProceduralWorldEvent(state, {
      tier,
      absMonth: curAbsMonth,
      season,
      activeEvents: wn.activeEvents,
      rng,
    })
    if (!ev) return undefined
    ev.ripples = scanPlayerRipples(state, ev)
    registerSpawnedEvent(wn, undefined, ev, curAbsMonth, rng)
    return ev
  }

  const tryTemplate = (): WorldMajorEvent | undefined => {
    const pool = eligibleByTier(state, wn, tier, curAbsMonth, season)
    const picked = pickWeightedTemplate(rng, pool, wn)
    if (!picked) return undefined
    const ev = instantiateEvent(state, picked, curAbsMonth, rng)
    registerSpawnedEvent(wn, picked, ev, curAbsMonth, rng)
    return ev
  }

  return preferProcedural ? (tryProcedural() ?? tryTemplate()) : (tryTemplate() ?? tryProcedural())
}

/**
 * 依據六維約束器與黑天鵝曲線，為新抵達的 curAbsMonth 生成當月新大事件。
 * 主管線採 85% 程序化動態合成 + 15% 經典手工彩蛋，嚴格保持反主角性（完全不讀取 state.location）。
 */
export function generateMonthlyEvents(
  state: GameState,
  curAbsMonth: number,
  curDay: number,
  rng: Rng,
  monthsElapsed = 1,
): WorldMajorEvent[] {
  const wn = ensureWorldNewsState(state)
  const cal = resolveCalendar(curDay, state.flags?.seasonOverride, state.options?.yearLengthDays)
  const season: WorldEventSeason = cal.season
  const spawned: WorldMajorEvent[] = []

  // 1. 黑天鵝檢定（前 2 月強制 0%，第 3 月起 4%→22%，觸發後硬冷卻 6~10 月；同樣支援動態隨機合成！）
  const bsChance = computeBlackSwanChance(wn, curAbsMonth)
  let spawnedBlackSwan = false
  if (
    bsChance > 0 &&
    wn.activeEvents.length < MAX_ACTIVE_WORLD_EVENTS &&
    rng.chance(bsChance)
  ) {
    const ev = spawnEventForTier(state, wn, 'black_swan', curAbsMonth, season, rng)
    if (ev) {
      spawned.push(ev)
      spawnedBlackSwan = true
    }
  }

  if (!spawnedBlackSwan) {
    wn.monthsSinceBlackSwan += Math.max(1, monthsElapsed)
  }

  // 2. 常規／意外變局補充（遵守 WorldStressBudget ≤ 6 與 MAX_ACTIVE_WORLD_EVENTS）
  if (spawnedBlackSwan) {
    // 黑天鵝當月最多再補 1 則輕鬆常規動態（50% 機率）以豐富報面
    if (wn.activeEvents.length < MAX_ACTIVE_WORLD_EVENTS && rng.chance(0.5)) {
      const ev = spawnEventForTier(state, wn, 'common', curAbsMonth, season, rng)
      if (ev) spawned.push(ev)
    }
    return spawned
  }

  // 非黑天鵝月：優先嘗試生成 1 則主事件（意外 38%／常規 62%），若世界偏冷清再補 1 則常規事件
  if (wn.activeEvents.length < MAX_ACTIVE_WORLD_EVENTS) {
    const wantUnexpected = curAbsMonth >= 1 && rng.chance(0.38)
    const ev = wantUnexpected
      ? (spawnEventForTier(state, wn, 'unexpected', curAbsMonth, season, rng) ??
        spawnEventForTier(state, wn, 'common', curAbsMonth, season, rng))
      : spawnEventForTier(state, wn, 'common', curAbsMonth, season, rng)
    if (ev) spawned.push(ev)
  }

  // 若當前活躍事件仍不足 2 則，65% 機率再補 1 則不同區域／題材的常規動態
  if (wn.activeEvents.length < 2 && rng.chance(0.65)) {
    const ev = spawnEventForTier(state, wn, 'common', curAbsMonth, season, rng)
    if (ev) spawned.push(ev)
  }

  return spawned
}

export interface MonthlyWorldSyncResult {
  monthChanged: boolean
  settledMonth: number
  newEvents: WorldMajorEvent[]
  advancedEvents: WorldMajorEvent[]
  archivedEvents: WorldEventChronicleEntry[]
}

/**
 * 跨月世界模擬總入口（由時間推進層於換日後呼叫）：
 * - 同月內 O(1) 立即返回，零額外開銷；
 * - 跨多月大跳躍（如跳過 500 天）防雪崩：一次結算過期事件，僅對最新抵達的 curAbsMonth 生成當月事件與 1 期《白鸛月報》；
 * - 全程使用 new Rng(state.rngState) 並在結束時回寫 state.rngState。
 */
export function syncMonthlyWorld(
  state: GameState,
  prevDay: number,
  curDay: number,
  onPublishIssue?: (state: GameState, absMonth: number, rng: Rng) => void,
): MonthlyWorldSyncResult {
  const prevAbsMonth = absMonthOfDay(prevDay)
  const curAbsMonth = absMonthOfDay(curDay)
  const existing = (state as StateWithWorldNews).worldNews

  // 同月快速路徑：O(1) 返回
  if (curAbsMonth <= prevAbsMonth && (!existing || existing.lastSettledMonth >= curAbsMonth)) {
    return {
      monthChanged: false,
      settledMonth: curAbsMonth,
      newEvents: [],
      advancedEvents: [],
      archivedEvents: [],
    }
  }

  const wn = ensureWorldNewsState(state)
  if (curAbsMonth <= wn.lastSettledMonth) {
    return {
      monthChanged: false,
      settledMonth: curAbsMonth,
      newEvents: [],
      advancedEvents: [],
      archivedEvents: [],
    }
  }

  const monthsElapsed = Math.max(1, curAbsMonth - wn.lastSettledMonth)
  const initialRngSeed =
    Number.isFinite(state.rngState) && state.rngState !== 0
      ? state.rngState
      : (((state.seed || 1) ^ Math.imul(curAbsMonth + 1, 2654435761)) >>> 0) || 1
  const rng = new Rng(initialRngSeed)

  let advancedEvents: WorldMajorEvent[] = []
  let archivedEvents: WorldEventChronicleEntry[] = []
  let newEvents: WorldMajorEvent[] = []

  try {
    // 1. 清理過期的特約高價收購令
    if (wn.activeMarketPins.length) {
      wn.activeMarketPins = wn.activeMarketPins.filter((pin) => pin.endDay >= curDay)
    }

    // 2. 推進既有的活躍大事件（跨大段跳天自動收尾歸檔，絕不雪崩）
    const adv = advanceActiveEventsForMonth(state, curAbsMonth, curDay, rng)
    advancedEvents = adv.advanced
    archivedEvents = adv.archived

    // 3. 僅對最新抵達的 curAbsMonth 生成當月大事件
    newEvents = generateMonthlyEvents(state, curAbsMonth, curDay, rng, monthsElapsed)

    // 4. 更新結算月份戳記
    wn.lastSettledMonth = curAbsMonth

    // 5. 單向發行最新一期《白鸛月報》（防雪崩：跳多月只發最新 1 期）
    const publisher = onPublishIssue ?? customPublisher ?? publishMonthlyNewspaper
    publisher(state, curAbsMonth, rng)
  } finally {
    state.rngState = rng.state
  }

  return {
    monthChanged: true,
    settledMonth: curAbsMonth,
    newEvents,
    advancedEvents,
    archivedEvents,
  }
}

/** 便捷寫入玩家近期真實經歷（含打 Boss 打輸、翻車、逃跑、舌戰等），供下期《白鸛月報》「據傳某冒險者在 XX 的時候…」匿名趣聞取材 */
export function recordPlayerAntic(
  state: GameState,
  kind: PlayerAnticKind,
  detail: string,
  locationId?: string,
  targetName?: string,
): void {
  const clean = detail.trim()
  if (!clean) return
  const wn = ensureWorldNewsState(state)
  const list = (wn.playerAntics ??= [])
  list.push({
    day: state.time?.day ?? 1,
    kind,
    detail: clean.slice(0, 120),
    locationId: locationId ?? state.location,
    ...(targetName?.trim() ? { targetName: targetName.trim().slice(0, 32) } : {}),
  })
  if (list.length > MAX_PLAYER_ANTICS) {
    list.splice(0, list.length - MAX_PLAYER_ANTICS)
  }
}

/** 標記玩家已對指定月度大事件做出實質介入（將影響第 3 階段結局與編年史署名） */
export function markWorldEventPlayerContribution(
  state: GameState,
  eventUid: string,
  note?: string,
): boolean {
  const wn = (state as StateWithWorldNews).worldNews
  if (!wn?.activeEvents?.length) return false
  const ev = wn.activeEvents.find((e) => e.uid === eventUid && !e.resolved)
  if (!ev) return false
  ev.playerContributed = true
  if (note?.trim()) {
    ev.resolutionNote = note.trim()
  }
  return true
}

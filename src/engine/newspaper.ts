// 《白鸛月報》四版出版與 100% 虛實咬合引擎
// 嚴格零循環依賴鐵律：本模組禁止 import state.ts 或 worldEvents.ts！

import {
  BOSS_LAYER_IDS,
  DUNGEON_LAYER_IDS,
  DUNGEON_LAYER_NAME,
  dungeonEncounters,
  enemies,
  findLocation,
  geography,
  itemDef,
  itemRules,
  landmarksIn,
  locationById,
  namedNpcById,
  npcs as namedNpcs,
  parkPlaza,
  regionById,
  townQuestTemplates,
  wildEncounters,
  type AttrId,
  type BossLayerId,
  type DungeonLayerId,
  type EncounterGroup,
  type ItemDef,
  type Location,
} from './data'
import mapsJson from '@data/world/maps.json'
import { DAYS_PER_MONTH, SEASON_META, resolveCalendar, yearLengthOf } from './calendar'
import { tagsAllowed } from './content'
import { playerRank } from './guild'
import { TRADE_CATEGORIES, categoryMult, pctText, townStates, tradeCategoryName, type TradeCategory } from './market'
import { RANK_ORDER, layerRanks, rankForLevel, rewardRange } from './materialQuests'
import { formatMoney } from './money'
import { NOBLE_TIER_MAP, factionLabelOf } from './nobility'
import { hashString, npcRecord } from './npcs'
import { ensureRoster, isGuarded } from './population'
import {
  synthesizeAnonymousPlayerRumor,
  synthesizeDynamicSerialDrama,
  synthesizeProceduralClassified,
  synthesizeProceduralFluff,
  synthesizeUnderworldCodePhrase,
  type FluffGrammarKind,
} from './proceduralGossip'
import { Rng } from './rng'
import { shopTitle, type NamedShop } from './shopNames'
import { condMet, locationOpen } from './storyFlags'
import {
  CLASSIFIEDS_AND_LETTERS,
  GOSSIP_TEMPLATES,
  HIDDEN_AD_CODE_PHRASES,
  MOOD_TAGS,
  PLAYER_SPOTLIGHT_TEMPLATES,
  SERIAL_DRAMAS,
  TWIST_ENDINGS,
  WEATHER_NOTES_BY_SEASON,
  type GossipTemplate,
  type PlayerAnticKind,
} from '../data/world/newspaperGossip'
import type {
  CommissionCategory,
  CommissionRisk,
  GameState,
  GuildRank,
  Lead,
  NpcRecord,
  Quest,
  TemporaryCommission,
} from './types'
import type {
  NewspaperArticle,
  NewspaperBinding,
  NewspaperIssue,
  NewspaperMarketPin,
  PlayerAnticKind as WorldPlayerAnticKind,
  PlayerAnticRecord,
  WorldEventSeason,
  WorldMajorEvent,
  WorldNewsState,
} from './worldNewsTypes'

/** 相容擴充型別：即使 types.ts 尚未合入 worldNews／source 欄位仍可零錯編譯 */
type StateWithWorldNews = GameState & { worldNews?: WorldNewsState }
type NewspaperCommission = TemporaryCommission & {
  source?: 'city' | 'newspaper'
  codePhrase?: string
}

const mapsResourceConfig = mapsJson as unknown as {
  generation: { wild: { resource_items: string[] }; dungeon: { resource_items: string[] } }
}

const SAFE_ADULT_ITEM_TAGS = new Set(['adult', 'lewd', 'bdsm', 'slave', 'erotic', 'nsfw'])

function isSafePubItem(it: ItemDef): boolean {
  if (it.charm_min && it.charm_min > 0) return false
  return !it.tags?.some((t) => SAFE_ADULT_ITEM_TAGS.has(t))
}

const MAX_STORED_ISSUES = 24
const FLUFF_COOLDOWN_MONTHS = 6

/** 確保 GameState.worldNews 子狀態完整存在（相容舊存檔懶初始化） */
export function ensureWorldNewsState(state: GameState): WorldNewsState {
  const host = state as StateWithWorldNews
  if (!host.worldNews) {
    host.worldNews = {
      lastSettledMonth: Math.floor((Math.max(1, state.time.day) - 1) / DAYS_PER_MONTH),
      activeEvents: [],
      chronicle: [],
      issues: [],
      activeMarketPins: [],
      clippings: [],
      eventCooldowns: {},
      recentCategories: [],
      monthsSinceBlackSwan: 0,
      blackSwanCooldownUntilMonth: 0,
      triggeredUniqueEvents: [],
      fluffCooldowns: {},
      errataQueue: [],
      knownCodePhrases: {},
      playerAntics: [],
    }
  }
  const wn = host.worldNews
  wn.activeEvents ??= []
  wn.chronicle ??= []
  wn.issues ??= []
  wn.activeMarketPins ??= []
  wn.clippings ??= []
  wn.eventCooldowns ??= {}
  wn.recentCategories ??= []
  wn.triggeredUniqueEvents ??= []
  wn.fluffCooldowns ??= {}
  wn.errataQueue ??= []
  wn.knownCodePhrases ??= {}
  wn.playerAntics ??= []
  return wn
}

/** 取得玩家主角物件（不依賴 state.ts） */
function getPlayerChar(state: GameState) {
  return state.party.find((m) => m.isPlayer) ?? state.party[0]
}

/** 取得全大陸已開放的正式城鎮（排除地下城與新手村） */
function openSettlements(state: GameState): Location[] {
  const list = geography.locations.filter(
    (l) => l.type !== 'dungeon' && l.id !== 'novice_village' && locationOpen(state, l.id),
  )
  if (list.length) return list
  return geography.locations.filter((l) => l.type !== 'dungeon')
}

/** 依「已訪問優先＋同地區優先」排序並抽樣若干座不重複城鎮 */
function pickFeaturedTowns(
  state: GameState,
  rng: Rng,
  count: number,
  exclude = new Set<string>(),
): Location[] {
  const all = openSettlements(state).filter((l) => !exclude.has(l.id))
  if (!all.length) return []
  const visited = new Set([state.location, ...(state.visitedTowns ?? [])])
  const curRegion = findLocation(state.location)?.region
  const weighted = all.map((loc) => {
    let w = 1
    if (visited.has(loc.id)) w += 3.2
    if (loc.region === curRegion) w += 1.6
    if (loc.type === 'capital' || loc.type === 'city') w += 0.8
    return { loc, w }
  })
  const picked: Location[] = []
  const pool = [...weighted]
  while (picked.length < count && pool.length > 0) {
    const total = pool.reduce((s, x) => s + x.w, 0)
    let r = rng.next() * total
    let idx = pool.length - 1
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i]!.w
      if (r <= 0) {
        idx = i
        break
      }
    }
    picked.push(pool.splice(idx, 1)[0]!.loc)
  }
  return picked
}

/** 取得某城鎮存活、未入隊、未在俘虜中、未暫離的活人 NPC 清單 */
function aliveTownNpcs(state: GameState, locId: string, allowEnsureRoster: boolean): NpcRecord[] {
  const partyIds = new Set(state.party.map((m) => m.id))
  const captiveIds = new Set(state.captives?.npcs ?? [])
  const day = state.time.day
  const visited = new Set([state.location, ...(state.visitedTowns ?? [])])

  if (allowEnsureRoster && !state.rosters?.[locId] && (visited.has(locId) || Object.keys(state.rosters ?? {}).length < 8)) {
    try {
      ensureRoster(state, locId)
    } catch {
      // 安全降級：若個別特殊地點不支援 roster，改取具名 NPC
    }
  }

  const seen = new Set<string>()
  const out: NpcRecord[] = []
  const consider = (rec: NpcRecord | undefined) => {
    if (!rec || seen.has(rec.id)) return
    if (rec.dead || partyIds.has(rec.id) || captiveIds.has(rec.id)) return
    if (rec.awayUntilDay && day <= rec.awayUntilDay) return
    if (rec.tags?.includes('slave') && !rec.stationed && !rec.keeper) return
    const inTown = rec.location === locId
      || state.rosters?.[locId]?.members.includes(rec.id)
      || rec.fixed?.area.startsWith(`${locId}/`)
      || rec.stationAnchor?.area.startsWith(`${locId}/`)
      || rec.haunts?.some((h) => h.location === locId && h.zone !== 'dungeon')
    if (!inTown) return
    seen.add(rec.id)
    out.push(rec)
  }

  for (const id of state.rosters?.[locId]?.members ?? []) consider(npcRecord(state, id))
  for (const rec of Object.values(state.npcs ?? {})) consider(rec)
  for (const def of namedNpcs) {
    if (def.location === locId && !def.adult) consider(npcRecord(state, def.id))
  }
  return out
}

function isProtectedNpc(state: GameState, rec: NpcRecord | undefined): boolean {
  if (!rec) return true
  if (namedNpcById(rec.id)) return true
  if (isGuarded(rec.id, 'attack')) return true
  if (rec.keeper || rec.facilityStaff || rec.stationed || rec.fixed) return true
  if (state.party.some((m) => m.id === rec.id)) return true
  if (state.captives?.npcs.includes(rec.id)) return true
  return false
}

function computeCommissionBudget(level: number, risk: CommissionRisk): TemporaryCommission['rewardBudget'] {
  const lv = Math.max(1, level)
  if (risk === 'trivial') return { moneyMax: 30 + lv * 16, xpMax: 24 + lv * 10, affinityMax: 12 }
  if (risk === 'normal') return { moneyMax: 65 + lv * 30, xpMax: 40 + lv * 18, affinityMax: 18 }
  if (risk === 'shady') return { moneyMax: 120 + lv * 48, xpMax: 60 + lv * 26, affinityMax: 22 }
  return { moneyMax: 200 + lv * 72, xpMax: 90 + lv * 38, affinityMax: 26 }
}

function pickRealItemByCategory(rng: Rng, preferred: readonly string[], fallbackCategory: 'food' | 'material'): string {
  const found = preferred.filter((n) => !!itemDef(n))
  if (found.length) return rng.pick(found)
  const pool = itemRules.items.filter((i) => i.category === fallbackCategory)
  if (pool.length) return rng.pick(pool).name
  return fallbackCategory === 'food' ? '黑麵包' : '藥草'
}

function replaceTokens(text: string, vars: Record<string, string>): string {
  let out = text
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v)
  }
  return out
}

function clampBubble(text: string, maxLen = 16): string {
  const clean = text.replace(/[「」『』【】\s]+/g, '').trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, maxLen)
}

function addLocBubble(byLocation: Record<string, string[]>, locId: string | undefined, line: string) {
  if (!locId) return
  const clean = clampBubble(line)
  if (clean.length < 5) return
  const arr = (byLocation[locId] ??= [])
  if (!arr.includes(clean) && arr.length < 5) arr.push(clean)
}

// ---- 第一版：頭版頭條與上月餘波 ----

function buildPage1Articles(
  state: GameState,
  wn: WorldNewsState,
  absMonth: number,
  issueNo: number,
  season: WorldEventSeason,
  dateLabel: string,
  rumorsGeneral: string[],
  rumorsByLoc: Record<string, string[]>,
): NewspaperArticle[] {
  const out: NewspaperArticle[] = []
  const tierWeight: Record<WorldMajorEvent['tier'], number> = {
    black_swan: 3,
    unexpected: 2,
    common: 1,
  }
  const active = [...wn.activeEvents]
    .filter((e) => !e.resolved)
    .sort(
      (a, b) =>
        tierWeight[b.tier] - tierWeight[a.tier]
        || b.stress - a.stress
        || b.startedMonth - a.startedMonth,
    )

  const formatEventBody = (ev: WorldMajorEvent): { body: string; subhead: string; topRippleNpcId?: string } => {
    const sortedRipples = [...(ev.ripples ?? [])].sort((a, b) => a.priority - b.priority)
    const topRipple = sortedRipples[0]
    let body = ev.articleBody?.trim() || ev.factSummary
    let subhead = ev.factSummary
    if (topRipple) {
      const prefix = topRipple.kind === 'acquaintance_stranded' || topRipple.kind === 'friend_involved'
        ? '【編者私註・尋人急訊】'
        : '【編者私註・關聯急報】'
      body += `\n\n${prefix}${topRipple.headline}——${topRipple.detail}`
      subhead = `${ev.factSummary}（${topRipple.headline}）`
    }
    return { body, subhead, topRippleNpcId: topRipple?.npcId }
  }

  if (active.length > 0) {
    const main = active[0]!
    const mainLocId = main.locationIds[0] ?? state.location
    const mainLocName = findLocation(mainLocId)?.name ?? regionById(main.regionId)?.name ?? '埃隆迪亞'
    const { body, subhead, topRippleNpcId } = formatEventBody(main)
    const badges = main.modifiers.map((m) => m.badgeText).filter(Boolean)
    const tag = main.tier === 'black_swan' ? '特大號外' : main.stage > 1 ? '事態升級' : '頭版頭條'

    out.push({
      id: `p1-headline-${issueNo}-0`,
      page: 1,
      section: 'front_headline',
      tag,
      headline: main.title,
      subhead,
      body,
      locationId: mainLocId,
      locationName: mainLocName,
      modifierBadges: badges.length ? badges : undefined,
      binding: {
        kind: 'major_event',
        eventUid: main.uid,
        locationId: mainLocId,
        regionId: main.regionId,
        ...(topRippleNpcId ? { npcId: topRippleNpcId } : {}),
      },
      status: 'open',
    })

    const shortTitle = clampBubble(`${mainLocName}：${main.title}`, 16)
    rumorsGeneral.push(shortTitle)
    for (const lid of main.locationIds.slice(0, 3)) {
      addLocBubble(rumorsByLoc, lid, main.title)
    }

    // 第二條同時進行中的大事件（若有）
    if (active.length > 1) {
      const sec = active[1]!
      const secLocId = sec.locationIds[0] ?? state.location
      const secLocName = findLocation(secLocId)?.name ?? regionById(sec.regionId)?.name ?? '埃隆迪亞'
      const secFmt = formatEventBody(sec)
      const secBadges = sec.modifiers.map((m) => m.badgeText).filter(Boolean)
      out.push({
        id: `p1-headline-${issueNo}-1`,
        page: 1,
        section: 'front_headline',
        tag: sec.stage > 1 ? '持續追蹤' : '大陸要聞',
        headline: sec.title,
        subhead: secFmt.subhead,
        body: secFmt.body,
        locationId: secLocId,
        locationName: secLocName,
        modifierBadges: secBadges.length ? secBadges : undefined,
        binding: {
          kind: 'major_event',
          eventUid: sec.uid,
          locationId: secLocId,
          regionId: sec.regionId,
          ...(secFmt.topRippleNpcId ? { npcId: secFmt.topRippleNpcId } : {}),
        },
        status: 'open',
      })
      rumorsGeneral.push(clampBubble(sec.title, 16))
      addLocBubble(rumorsByLoc, secLocId, sec.title)
    }
  } else {
    // 創刊號或極平靜月份：撰寫實景大陸巡禮頭條
    const here = findLocation(state.location)
    const hereName = here?.name ?? '索里耶爾'
    const sMeta = SEASON_META[season]
    const isInaugural = issueNo === 1
    const headline = isInaugural
      ? `《白鸛月報》創刊號面世：${sMeta.monthName}諸國安泰，冒險與商路正興`
      : `${dateLabel}大陸平穩如常：商隊暢行官道，各城公會重賞求賢`
    const body = isInaugural
      ? `由奧德聯邦白鸛郵局聯手各地通訊員編印之《白鸛月報》正式創刊！時值${sMeta.name}（${sMeta.monthName}），${sMeta.desc}目前自${hereName}至諸國重鎮商道暢通，冒險者公會與各地行商均於本期第二、三版刊出實打實的紅榜懸賞與特約高價收購令，歡迎各方旅人按圖索驥。`
      : `本月埃隆迪亞大陸未見重大戰亂與天災異象，各國關卡盤查如常。${sMeta.desc}趁此難得太平光景，各地商行與冒險者公會正加緊盤點庫存並拋出大批紅榜賞單，欲趁早囤貨或刷功績的旅人切莫錯失良機。`

    out.push({
      id: `p1-headline-${issueNo}-0`,
      page: 1,
      section: 'front_headline',
      tag: isInaugural ? '創刊頭條' : '大陸要聞',
      headline,
      subhead: isInaugural ? '全大陸首份聯動商情、懸賞與市井奇聞的月度小報' : `${sMeta.name}風平浪靜，正宜行商與探險`,
      body,
      locationId: here?.id,
      locationName: hereName,
      modifierBadges: [`${sMeta.icon} ${sMeta.monthName}・官道平順`],
    })
    rumorsGeneral.push(isInaugural ? '聽說白鸛月報創刊了' : `${sMeta.monthName}商道難得太平`)
  }

  // 上月大事件餘波簡訊（自 chronicle 或多階段 activeEvents 提取）
  const recentChronicle = [...wn.chronicle]
    .filter((c) => c.endedMonth >= absMonth - 1)
    .slice(-2)
    .reverse()

  if (recentChronicle.length > 0) {
    for (let i = 0; i < recentChronicle.length; i++) {
      const ch = recentChronicle[i]!
      const regionName = regionById(ch.regionId)?.name ?? ch.regionId
      const byText = ch.resolvedBy === 'player'
        ? '（本報盛讚：據傳此番化險為夷全賴某位活躍冒險者力挽狂瀾！）'
        : ch.resolvedBy === 'npc_heroes'
          ? '（據悉多位知名冒險者小隊合力平息了餘患。）'
          : ch.resolvedBy === 'faction'
            ? '（各國官署與勢力已聯合出面善後。）'
            : '（隨著時令更替，事態已自然平復。）'
      out.push({
        id: `p1-aftermath-${issueNo}-${i}`,
        page: 1,
        section: 'front_aftermath',
        tag: '餘波簡訊',
        headline: `【上月回顧】${ch.title}落幕，${regionName}秩序逐步恢復`,
        body: `${ch.summary}${byText}`,
        locationName: regionName,
      })
    }
  } else {
    const ongoing = active.filter((e) => e.startedMonth < absMonth).slice(0, 1)
    for (let i = 0; i < ongoing.length; i++) {
      const ev = ongoing[i]!
      const locName = findLocation(ev.locationIds[0] ?? '')?.name ?? regionById(ev.regionId)?.name ?? '各地'
      out.push({
        id: `p1-aftermath-${issueNo}-cont-${i}`,
        page: 1,
        section: 'front_aftermath',
        tag: '局勢延續',
        headline: `【跨月追蹤】${ev.title}已進入第 ${ev.stage} 階段`,
        body: `${locName}一帶的風波尚未完全平息：${ev.factSummary}。本報記者將繼續盯緊前線動向，請往來商旅隨時留意公會佈告。`,
        locationId: ev.locationIds[0],
        locationName: locName,
      })
    }
  }

  return out
}

// ---- 第二版：100% 虛實咬合（2 公會紅榜 + 1~2 活人委託 + 1 秘境線索） ----

function maxAcceptableRankIndex(state: GameState): number {
  const mine = RANK_ORDER.indexOf(playerRank(state))
  return Math.min(RANK_ORDER.length - 1, mine + (state.party.length > 1 ? 1 : 0))
}

function findLocalActiveEvent(wn: WorldNewsState, loc: Location): WorldMajorEvent | undefined {
  return wn.activeEvents.find(
    (e) => !e.resolved && (e.locationIds.includes(loc.id) || e.regionId === loc.region),
  )
}

function monstersFromGroups(groups: EncounterGroup[]): string[] {
  return [...new Set(groups.flat().map(([id]) => id))].filter((id) => !!enemies[id])
}

function materialDropsOfEnemy(enemyId: string): string[] {
  return (enemies[enemyId]?.loot ?? [])
    .map((l) => l.item)
    .filter((name) => {
      const def = itemDef(name)
      return !!def && def.category === 'material' && isSafePubItem(def)
    })
}

function wildResourceItems(): string[] {
  const list = mapsResourceConfig.generation.wild.resource_items.filter((n) => {
    const def = itemDef(n)
    return !!def && def.category === 'material' && isSafePubItem(def)
  })
  return list.length ? list : ['藥草', '木材', '野莓']
}

function dungeonResourceItems(): string[] {
  const list = mapsResourceConfig.generation.dungeon.resource_items.filter((n) => {
    const def = itemDef(n)
    return !!def && def.category === 'material' && isSafePubItem(def)
  })
  return list.length ? list : wildResourceItems()
}

type GuildBountyBucket =
  | 'clear_dungeon'
  | 'boss_hunt'
  | 'drop_dungeon'
  | 'gather_dungeon'
  | 'drop_wild'
  | 'town_template'
  | 'gather_wild'

const BOUNTY_EMPLOYERS: readonly string[] = [
  '商幫聯席會',
  '神殿外務司',
  '城防軍需官',
  '近郊農莊主聯會',
  '煉金工坊行會',
  '旅店與酒館聯盟',
  '市政工務處',
  '領主幕僚處',
  '驛站航運公所',
  '藥師與草藥公會',
]

const BOUNTY_BONUS_REASONS: readonly string[] = [
  '含《白鸛月報》聯名紅榜加碼津貼',
  '商會特撥急難懸紅額外加碼',
  '城防署批出本月機動賞金加成',
  '由多位酒館掌櫃合資追加彩頭',
  '附帶紅榜限期清淤激勵獎金',
  '神殿與公會聯名提高結算倍率',
  '行會為趕工期特批加急酬金',
  '公會執事拍板列為本月重點加價單',
]

function buildGuildBountyNarrative(
  loc: Location,
  q: Quest,
  activeEv: WorldMajorEvent | undefined,
  season: WorldEventSeason,
  rng: Rng,
): { tag: string; headline: string; subhead: string; body: string } {
  const employer = rng.pick(BOUNTY_EMPLOYERS)
  const bonusReason = rng.pick(BOUNTY_BONUS_REASONS)
  const cleanTitle = q.title.replace(/^【月報紅榜】/, '')
  const targetName = findLocation(q.target)?.name ?? loc.name
  const placeDesc = q.target === loc.id
    ? `${loc.name}本地及近郊`
    : `${targetName}${q.layer ? `（${DUNGEON_LAYER_NAME[q.layer]}）` : ''}`
  const sName = SEASON_META[season].name

  let causeLine: string
  if (activeEv) {
    causeLine = rng.pick([
      `受本月「${activeEv.title}」餘波牽連，${loc.name}${employer}急需人手穩住局勢，特委託公會掛出紅榜。`,
      `眼下「${activeEv.title}」風聲正緊，${employer}唯恐事態蔓延至${placeDesc}，緊急砸下重金向全大陸求援。`,
      `鑑於「${activeEv.title}」導致商旅與工坊物資吃緊，${loc.name}${employer}已與公會聯署加急懸賞。`,
      `趁「${activeEv.title}」引發的動盪尚未演變成更大麻煩，${employer}決定先手出資招募精幹旅人處理隱患。`,
    ])
  } else if (q.kind === 'boss_hunt' || q.kind === 'clear_dungeon') {
    causeLine = rng.pick([
      `近來${placeDesc}魔物活動異常頻繁，已逼退兩支前去採樣的商隊，${employer}遂重金請公會調集強者清場。`,
      `時值${sName}魔力潮汐微動，${placeDesc}深處蠢蠢欲動，${loc.name}${employer}為確保周邊商道安全特批急單。`,
      `數名巡林斥候回報${placeDesc}巢穴擴張迅速，${employer}已將此案列為本月頭號威脅，急徵硬手出征。`,
    ])
  } else if (q.kind === 'drop_wild' || q.kind === 'drop_dungeon') {
    causeLine = rng.pick([
      `${loc.name}${employer}近來接下大筆急單，急缺一批源自${placeDesc}的魔物素材，願以高於市價的實金收購。`,
      `為趕在${sName}慶典與商隊開拔前補齊戰備與藥劑原料，${employer}特透過公會紅榜廣發狩獵採料令。`,
      `由於官道周邊貨源吃緊，${employer}開出破格紅包，歡迎身手俐落的冒險者前往${placeDesc}狩獵取料。`,
    ])
  } else if (q.kind === 'gather_wild' || q.kind === 'gather_dungeon') {
    causeLine = rng.pick([
      `時逢${sName}原料青黃不接，${loc.name}${employer}庫房告急，特聯手冒險者公會懸賞採集新鮮貨源。`,
      `${employer}新近籌建的工坊正缺一批上好材料，因本地腳夫抽不開身，乾脆直接掛上月報紅榜加價徵集。`,
      `為提前儲備下月物資，${loc.name}${employer}承諾凡交足份量者皆可現結高酬，多交還能按比例多拿！`,
    ])
  } else {
    causeLine = rng.pick([
      `近來${loc.name}街市往來客商激增，${employer}人手嚴重捉襟見肘，特向冒險者公會緊急借調可靠旅人。`,
      `${sName}城內外瑣務繁雜，${employer}連軸轉了半個月實在騰不出空，索性開出紅榜高價求幫手分憂。`,
      `據稱${loc.name}近日頻現小股擾民風波，${employer}為讓街坊安心做生意，特出資掛出這張整月保底賞單。`,
    ])
  }

  const tag = q.kind === 'boss_hunt'
    ? '重賞討伐'
    : q.kind === 'clear_dungeon'
      ? '地城紅榜'
      : q.kind === 'gather_wild' || q.kind === 'gather_dungeon' || q.kind === 'drop_wild' || q.kind === 'drop_dungeon'
        ? '急徵採辦'
        : '紅榜懸賞'

  const headline = rng.pick([
    `${loc.name}紅榜（${q.rank} 級）：${employer}急徵「${cleanTitle}」`,
    `【${q.rank} 級急單】${loc.name}公會重賞：${cleanTitle}`,
    `${loc.name}公會紅榜（${q.rank} 級）：${cleanTitle}`,
  ])

  const subhead = `${employer}出資・賞金 ${formatMoney(q.reward_cc)}（${bonusReason}）・鎖定留板至月底`

  const closing = rng.pick([
    `此單僅需公會階級達 ${q.rank} 級即可承接，結算實發 ${formatMoney(q.reward_cc)}（${bonusReason}）並照常計入功績。本懸賞已鎖定於${loc.name}公會公告欄至月底，不隨日更撤板！`,
    `公會執事證實，該紅榜對 ${q.rank} 級以上冒險者全月開放，目標地為${placeDesc}，辦妥即可現領 ${formatMoney(q.reward_cc)}（${bonusReason}），童叟無欺！`,
    `凡達 ${q.rank} 級之旅人皆可隨時赴${loc.name}公會接單，完事交付立得 ${formatMoney(q.reward_cc)}（${bonusReason}）。本報擔保該單全月留板，免去白跑一趟之苦。`,
  ])

  return {
    tag,
    headline,
    subhead,
    body: `${causeLine}${closing}`,
  }
}

function buildNewspaperGuildQuest(
  state: GameState,
  loc: Location,
  issueNo: number,
  endDay: number,
  seq: number,
  rng: Rng,
  excludeBuckets: Set<GuildBountyBucket>,
): { quest: Quest; bucket: GuildBountyBucket } {
  const maxRankIdx = maxAcceptableRankIndex(state)
  const qId = `q-news-${issueNo}-${loc.id}-${seq}`
  const rewardCats: Quest['rewardCategory'][] = ['bounty_gold', 'guild_merit', 'realm_reputation']
  const rewardCategory = loc.faction ? rng.pick(rewardCats) : rng.pick(['bounty_gold', 'guild_merit'] as const)

  const regionDungeons = Object.keys(dungeonEncounters).filter((did) => {
    if (parkPlaza(did) || !locationOpen(state, did)) return false
    const dLoc = findLocation(did)
    return dLoc && dLoc.region === loc.region
  })

  const tryBucket = (bucket: GuildBountyBucket): Quest | null => {
    if (bucket === 'clear_dungeon' && maxRankIdx >= 1 && regionDungeons.length > 0) {
      const candidates: { dungeonId: string; layer: DungeonLayerId; rank: GuildRank }[] = []
      for (const did of regionDungeons) {
        for (const lr of layerRanks(did)) {
          if (RANK_ORDER.indexOf(lr.rank) <= maxRankIdx) {
            candidates.push({ dungeonId: did, layer: lr.layer, rank: lr.rank })
          }
        }
      }
      if (!candidates.length) return null
      const chosen = rng.pick(candidates)
      const dName = locationById(chosen.dungeonId).name
      const goal = rng.int(1, 2)
      const [lo, hi] = rewardRange(chosen.rank)
      const rewardCc = Math.round(rng.int(lo, hi) * (1 + (goal - 1) * 0.45) * 1.3)
      return {
        id: qId,
        title: `【月報紅榜】清剿${dName}${DUNGEON_LAYER_NAME[chosen.layer]}魔物（${goal} 次）`,
        rank: chosen.rank,
        kind: 'clear_dungeon',
        area: 'dungeon',
        layer: chosen.layer,
        giver: loc.id,
        target: chosen.dungeonId,
        goal,
        progress: 0,
        reward_cc: rewardCc,
        status: 'available',
        rewardCategory,
        flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
      }
    }

    if (bucket === 'boss_hunt' && maxRankIdx >= 2 && regionDungeons.length > 0) {
      const candidates: { dungeonId: string; layer: BossLayerId; bossId: string; rank: GuildRank }[] = []
      for (const did of regionDungeons) {
        const enc = dungeonEncounters[did]
        if (!enc) continue
        for (const layer of BOSS_LAYER_IDS) {
          const bossId = (enc.bosses?.[layer] ?? (layer === 'deep' ? enc.boss : undefined))?.[0]?.[0]
          if (!bossId || !enemies[bossId]) continue
          const rank = rankForLevel(enemies[bossId]!.level, ['E', 'S'])
          if (RANK_ORDER.indexOf(rank) <= maxRankIdx) {
            candidates.push({ dungeonId: did, layer, bossId, rank })
          }
        }
      }
      if (!candidates.length) return null
      const chosen = rng.pick(candidates)
      const dName = locationById(chosen.dungeonId).name
      const bName = enemies[chosen.bossId]!.name
      const [lo, hi] = rewardRange(chosen.rank)
      const rewardCc = Math.round(rng.int(lo, hi) * 1.45)
      return {
        id: qId,
        title: `【月報紅榜】討伐${dName}${DUNGEON_LAYER_NAME[chosen.layer]}層主「${bName}」`,
        rank: chosen.rank,
        kind: 'boss_hunt',
        area: 'dungeon',
        layer: chosen.layer,
        monster: chosen.bossId,
        giver: loc.id,
        target: chosen.dungeonId,
        goal: 1,
        progress: 0,
        max: 1,
        reward_cc: rewardCc,
        status: 'available',
        rewardCategory: 'bounty_gold',
        flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
      }
    }

    if (bucket === 'drop_dungeon' && maxRankIdx >= 1 && regionDungeons.length > 0) {
      const candidates: { dungeonId: string; layer: DungeonLayerId; monsterId: string; item: string; rank: GuildRank }[] = []
      for (const did of regionDungeons) {
        const enc = dungeonEncounters[did]
        if (!enc) continue
        for (const layer of DUNGEON_LAYER_IDS) {
          for (const mid of monstersFromGroups(enc[layer] ?? [])) {
            const rank = rankForLevel(enemies[mid]!.level, ['F', 'A'])
            if (RANK_ORDER.indexOf(rank) > maxRankIdx) continue
            for (const item of materialDropsOfEnemy(mid)) {
              candidates.push({ dungeonId: did, layer, monsterId: mid, item, rank })
            }
          }
        }
      }
      if (!candidates.length) return null
      const chosen = rng.pick(candidates)
      const dName = locationById(chosen.dungeonId).name
      const mName = enemies[chosen.monsterId]!.name
      const goal = rng.int(2, 3)
      const [lo, hi] = rewardRange(chosen.rank)
      const itemVal = (itemDef(chosen.item)?.price_cc ?? 12) * goal * 1.65
      const rewardCc = Math.round((rng.int(lo, hi) + itemVal) * 1.3)
      return {
        id: qId,
        title: `【月報紅榜】收集${dName}${DUNGEON_LAYER_NAME[chosen.layer]}${mName}的${chosen.item}（${goal} 份）`,
        rank: chosen.rank,
        kind: 'drop_dungeon',
        area: 'dungeon',
        layer: chosen.layer,
        monster: chosen.monsterId,
        item: chosen.item,
        giver: loc.id,
        target: chosen.dungeonId,
        goal,
        progress: 0,
        max: goal * 3,
        reward_cc: rewardCc,
        status: 'available',
        rewardCategory: 'supply_craft',
        flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
      }
    }

    if (bucket === 'gather_dungeon' && maxRankIdx >= 1 && regionDungeons.length > 0) {
      const validDungeons = regionDungeons.filter((did) => (dungeonEncounters[did]?.outskirts?.length ?? 0) > 0)
      if (!validDungeons.length) return null
      const did = rng.pick(validDungeons)
      const dName = locationById(did).name
      const item = rng.pick(dungeonResourceItems())
      const goal = rng.int(2, 3)
      const [lo, hi] = rewardRange('E')
      const itemVal = (itemDef(item)?.price_cc ?? 10) * goal * 1.6
      const rewardCc = Math.round((rng.int(lo, hi) + itemVal) * 1.3)
      return {
        id: qId,
        title: `【月報紅榜】採集${dName}周邊的${item}（${goal} 份）`,
        rank: 'E',
        kind: 'gather_dungeon',
        area: 'dungeon',
        layer: 'outskirts',
        item,
        giver: loc.id,
        target: did,
        goal,
        progress: 0,
        max: goal * 3,
        reward_cc: rewardCc,
        status: 'available',
        rewardCategory: 'supply_craft',
        flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
      }
    }

    if (bucket === 'drop_wild') {
      const wildPairs: { monsterId: string; item: string; rank: GuildRank }[] = []
      for (const mid of monstersFromGroups(wildEncounters(loc.region))) {
        const rank = rankForLevel(enemies[mid]!.level, ['F', 'E'])
        if (RANK_ORDER.indexOf(rank) > maxRankIdx) continue
        for (const item of materialDropsOfEnemy(mid)) {
          wildPairs.push({ monsterId: mid, item, rank })
        }
      }
      if (!wildPairs.length) return null
      const chosen = rng.pick(wildPairs)
      const mName = enemies[chosen.monsterId]!.name
      const goal = rng.int(2, 3)
      const [lo, hi] = rewardRange(chosen.rank)
      const itemVal = (itemDef(chosen.item)?.price_cc ?? 10) * goal * 1.6
      const rewardCc = Math.round((rng.int(lo, hi) + itemVal) * 1.3)
      return {
        id: qId,
        title: `【月報紅榜】收集${loc.name}近郊${mName}的${chosen.item}（${goal} 份）`,
        rank: chosen.rank,
        kind: 'drop_wild',
        area: 'outskirts',
        monster: chosen.monsterId,
        item: chosen.item,
        giver: loc.id,
        target: loc.id,
        goal,
        progress: 0,
        max: goal * 3,
        reward_cc: rewardCc,
        status: 'available',
        rewardCategory: 'supply_craft',
        flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
      }
    }

    if (bucket === 'town_template') {
      const localLandmarks = landmarksIn(loc.id).filter((l) => !l.open?.adult && !l.at.area.startsWith('sm/'))
      const tplPool = Object.values(townQuestTemplates).filter((t) => {
        if (t.tags?.includes('adult')) return false
        if (!condMet(state, t.requires) || !tagsAllowed(t.tags)) return false
        if (t.landmark) {
          return localLandmarks.some((l) => l.types.some((lt) => t.landmark!.includes(lt)))
        }
        if (t.area === 'outskirts') return true
        return t.spot === 'gate'
      })
      if (!tplPool.length) return null
      const tpl = rng.pick(tplPool)
      const lm = tpl.landmark
        ? rng.pick(localLandmarks.filter((l) => l.types.some((lt) => tpl.landmark!.includes(lt))))
        : undefined
      const title = `【月報紅榜】${tpl.title
        .split('{town}').join(loc.name)
        .split('{landmark}').join(lm?.name ?? '')
        .split('{spot_name}').join('集市')}`
      const rewardCc = Math.round(rng.int(tpl.reward_cc[0], tpl.reward_cc[1]) * 1.35)
      return {
        id: qId,
        title,
        rank: 'F',
        kind: tpl.kind,
        area: tpl.area,
        template: tpl.id,
        ...(lm ? { landmark: lm.id } : {}),
        giver: loc.id,
        target: loc.id,
        goal: 1,
        progress: 0,
        reward_cc: rewardCc,
        status: 'available',
        rewardCategory,
        flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
      }
    }

    // gather_wild
    const item = rng.pick(wildResourceItems())
    const goal = rng.int(2, 4)
    const [lo, hi] = rewardRange('F')
    const itemVal = (itemDef(item)?.price_cc ?? 8) * goal * 1.6
    const rewardCc = Math.round((rng.int(lo, hi) + itemVal) * 1.25)
    return {
      id: qId,
      title: `【月報紅榜】緊急採集${loc.name}近郊的${item}（${goal} 份）`,
      rank: 'F',
      kind: 'gather_wild',
      area: 'outskirts',
      giver: loc.id,
      target: loc.id,
      goal,
      progress: 0,
      max: goal * 3,
      item,
      reward_cc: rewardCc,
      status: 'available',
      rewardCategory: 'supply_craft',
      flags: { newspaperIssue: issueNo, pinnedUntilDay: endDay },
    }
  }

  // 隨機洗牌候選桶（優先避開同刊另一條已選桶，徹底告別單一模板）
  const weightedBuckets: { bucket: GuildBountyBucket; w: number }[] = [
    { bucket: 'clear_dungeon', w: maxRankIdx >= 1 ? 2.4 : 0 },
    { bucket: 'boss_hunt', w: maxRankIdx >= 2 ? 1.4 : 0 },
    { bucket: 'drop_dungeon', w: maxRankIdx >= 1 ? 1.9 : 0 },
    { bucket: 'gather_dungeon', w: maxRankIdx >= 1 ? 1.3 : 0 },
    { bucket: 'drop_wild', w: 2.3 },
    { bucket: 'town_template', w: 2.5 },
    { bucket: 'gather_wild', w: 1.5 },
  ]
  const pool = weightedBuckets.filter((x) => x.w > 0).map((x) => ({
    bucket: x.bucket,
    w: excludeBuckets.has(x.bucket) ? x.w * 0.15 : x.w,
  }))
  const order: GuildBountyBucket[] = []
  while (pool.length > 0) {
    const total = pool.reduce((s, x) => s + x.w, 0)
    let r = rng.next() * total
    let idx = pool.length - 1
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i]!.w
      if (r <= 0) { idx = i; break }
    }
    order.push(pool.splice(idx, 1)[0]!.bucket)
  }

  for (const bucket of order) {
    const q = tryBucket(bucket)
    if (q) return { quest: q, bucket }
  }
  const fallback = tryBucket('gather_wild')!
  return { quest: fallback, bucket: 'gather_wild' }
}

type CommissionVariant =
  | 'deliver_item'
  | 'talk_npc'
  | 'investigate'
  | 'hidden_underworld'
  | 'quirky_favor'

function pickSeasonalCommissionItem(rng: Rng, season: WorldEventSeason, allowEquipment: boolean): { name: string; qty: number } {
  const seasonalPrefs: Record<WorldEventSeason, readonly string[]> = {
    spring: ['藥草', '野莓', '樹蛛絲', '麥酒', '清心茶', '乾糧', '治療藥水'],
    summer: ['清心茶', '野莓', '銀鱗河鱒', '鮮活河魚', '麥酒', '解毒藥', '藥草'],
    autumn: ['野豬肉', '燻肉', '黑麵包', '鐵礦石', '木材', '蜂蜜', '燉肉套餐'],
    winter: ['燉肉套餐', '燻肉', '麥酒', '獸皮', '木材', '治療藥水', '乾糧'],
  }
  if (allowEquipment && rng.chance(0.22)) {
    const cheapGear = itemRules.items.filter(
      (i) => i.category === 'equipment' && isSafePubItem(i) && i.price_cc > 0 && i.price_cc <= 140,
    )
    if (cheapGear.length) return { name: rng.pick(cheapGear).name, qty: 1 }
  }
  const prefs = seasonalPrefs[season].filter((n) => {
    const d = itemDef(n)
    return !!d && isSafePubItem(d)
  })
  if (prefs.length && rng.chance(0.65)) {
    const picked = rng.pick(prefs)
    const price = itemDef(picked)?.price_cc ?? 12
    return { name: picked, qty: price >= 40 ? 1 : rng.int(2, 3) }
  }
  const generalPool = itemRules.items.filter(
    (i) => (i.category === 'food' || i.category === 'material' || i.category === 'consumable') && isSafePubItem(i) && i.price_cc <= 90,
  )
  if (generalPool.length) {
    const picked = rng.pick(generalPool)
    return { name: picked.name, qty: picked.price_cc >= 35 ? 1 : rng.int(2, 3) }
  }
  return { name: pickRealItemByCategory(rng, ['藥草', '麥酒', '乾糧'], 'food'), qty: 2 }
}

function buildNewspaperCommission(
  state: GameState,
  wn: WorldNewsState,
  loc: Location,
  giver: NpcRecord,
  neighbors: NpcRecord[],
  issueNo: number,
  publishedDay: number,
  endDay: number,
  season: WorldEventSeason,
  seq: number,
  rng: Rng,
  forceHidden: boolean,
  usedVariants: Set<CommissionVariant>,
): {
  commission: NewspaperCommission
  variant: CommissionVariant
  tag: string
  codePhrase?: string
  adHeadline: string
  adSubhead: string
  adBody: string
  rumorLine: string
} {
  const pcLv = getPlayerChar(state)?.level ?? 1
  const id = `comm_news_${issueNo}_${loc.id}_${seq}_${hashString(`${giver.id}@${issueNo}#${seq}`).toString(36).slice(0, 5)}`
  const sameTownOthers = neighbors.filter((n) => n.id !== giver.id && !n.dead)
  const localTarget = sameTownOthers.length ? rng.pick(sameTownOthers) : undefined
  const localEv = findLocalActiveEvent(wn, loc)
  const lms = landmarksIn(loc.id).filter((l) => !l.open?.adult && !l.at.area.startsWith('sm/'))
  const landmarkName = lms.length ? rng.pick(lms).name : `${loc.name}中央廣場`
  const shopName = shopTitle(loc.id, rng.pick(['tavern', 'general', 'smithy', 'inn'] as NamedShop[])).name

  // 若需要跨城帶話候選，找同區另一開放城鎮的存活 NPC
  let crossTownTarget: { npc: NpcRecord; town: Location } | undefined
  if (rng.chance(0.35)) {
    const peerTowns = openSettlements(state).filter((l) => l.id !== loc.id && l.region === loc.region)
    if (peerTowns.length) {
      const peer = rng.pick(peerTowns)
      const peerNpcs = aliveTownNpcs(state, peer.id, false).filter((n) => n.id !== giver.id && !n.dead)
      if (peerNpcs.length) crossTownTarget = { npc: rng.pick(peerNpcs), town: peer }
    }
  }

  const allVariants: CommissionVariant[] = ['deliver_item', 'talk_npc', 'investigate', 'hidden_underworld', 'quirky_favor']
  const eligible = allVariants.filter((v) => {
    if (usedVariants.has(v)) return false
    if (v === 'talk_npc' && !localTarget && !crossTownTarget) return false
    return true
  })

  const variant: CommissionVariant = forceHidden
    ? 'hidden_underworld'
    : rng.pick(eligible.length ? eligible : ['deliver_item', 'investigate', 'quirky_favor'] as CommissionVariant[])

  // ---- 變體 4：隱語黑活／密託（visibility: 'hidden'，讀報解鎖暗號減 DC -3） ----
  if (variant === 'hidden_underworld') {
    const codePhrase = rng.chance(0.4)
      ? rng.pick(HIDDEN_AD_CODE_PHRASES)
      : synthesizeUnderworldCodePhrase(rng)
    const risk: CommissionRisk = rng.chance(0.65) ? 'shady' : 'normal'
    const useTarget = !!localTarget && !isProtectedNpc(state, localTarget) && rng.chance(0.55)
    const hiddenModes = useTarget
      ? [
          {
            category: 'steal' as CommissionCategory,
            questItem: rng.pick(['被扣押的私密契紙', '蓋有紅蠟印的舊借據', '刻著家徽的銀質懷錶', '寫著暗帳的牛皮小冊']),
            title: `隱秘請託：向${localTarget!.name}取回私物`,
            brief: `設法從「${localTarget!.name}」處取回關鍵私物（說服、交換、花錢或暗中得手皆可），交回給「${giver.name}」。`,
            pitch: `噓……看來你真帶著報上的暗號來了。城裡「${localTarget!.name}」攥著我一份要命的東西不肯撒手，幫我弄回來，價碼絕不虧待！`,
          },
          {
            category: 'intimidate' as CommissionCategory,
            questItem: rng.pick(['悔過書與退押字據', '私下和解印信', '對方交出的密函副本']),
            title: `暗中施壓：讓${localTarget!.name}吐出實情`,
            brief: `找「${localTarget!.name}」私下交涉或施壓，令其交出憑證並停止散播流言，再向「${giver.name}」覆命。`,
            pitch: `既然對得上暗號，我就直說了。「${localTarget!.name}」近來抓著我一點舊事不放，麻煩你替我去敲打敲打，拿回憑證就算完事！`,
          },
        ]
      : [
          {
            category: 'investigate' as CommissionCategory,
            questItem: rng.pick(['封蠟密函', '暗市流水抄本', '可疑商隊通行牌', '被撕掉半頁的貨單']),
            title: `暗中追查：${giver.name}的私密線索`,
            brief: `在${loc.name}暗中查探一樁不便公開的風聲並取得憑證，悄悄帶回向「${giver.name}」覆命。`,
            pitch: `太好了，懂暗號的人果然好說話。最近有份要命的東西在${loc.name}走漏了風聲，我不好親自出面，幫我把底細摸清，重金酬謝。`,
          },
          {
            category: 'persuade' as CommissionCategory,
            questItem: rng.pick(['口風緊的保證字據', '暗門鑰匙印模', '舊合夥人的私印']),
            title: `私下說合：替${giver.name}擺平舊帳`,
            brief: `在${loc.name}替「${giver.name}」暗中打點一樁陳年舊事並取回憑據，辦妥後低調覆命。`,
            pitch: `幸好你讀懂了那則夾縫啟事。這事要是鬧去官府大家都沒臉，你幫我暗地裡跑一趟把憑證拿回來，白鸛現結！`,
          },
        ]
    const mode = rng.pick(hiddenModes)
    const disguise = rng.pick([
      { headline: `【尋舊友】${loc.name}高價收購舊銅鎖與夜雨茶葉，懂行者面議`, intro: '近來欲覓得「夜雨前採的粗茶」或無鎖孔舊銅鎖，尋常商販莫擾。' },
      { headline: `【徵孤本】${loc.name}急尋殘缺古棋譜與無字羊皮紙，誠意厚酬`, intro: '本人收藏癖發作，急徵「少了黑子的棋譜」一套，外行請勿打聽。' },
      { headline: `【修舊鐘】${loc.name}誠尋能讓壞懷錶倒著走的巧匠，夜間洽談`, intro: '家傳舊懷錶走時古怪，尋手腳俐落、嘴嚴心細的能人私下診治。' },
      { headline: `【覓故親】${loc.name}打聽失散表親近況，知「舊靴藏銀」者請敘`, intro: '多年未見遠房親戚，聽聞其近日曾在城內落腳，盼有緣人帶個信兒。' },
      { headline: `【收舊墨】${loc.name}私下收購十年陳松煙墨與冷門樂譜，價格從優`, intro: '不問來路、只看成色，凡自認膽大心細之旅人皆可登門細談。' },
      { headline: `【問秘方】${loc.name}高價請教「無火溫酒」古法，閒雜人等免進`, intro: '欲尋懂規矩、守秘密之同道共商雅事，一經核對便見誠意。' },
    ])
    const attr: AttrId = rng.chance(0.5) ? 'cha' : 'int'
    const dc = rng.int(11, 13)
    const budget = computeCommissionBudget(pcLv, risk)

    const commission: NewspaperCommission = {
      id,
      location: loc.id,
      giverId: giver.id,
      giverName: giver.name,
      createdDay: publishedDay,
      expireDay: endDay,
      category: mode.category,
      risk,
      status: 'offered',
      visibility: 'hidden',
      revealCheck: {
        attr,
        dc,
        tell: rng.pick([
          `${giver.name}警覺地掃視四周，手指在衣袖裡反覆摩挲著一張折起來的《白鸛月報》邊角。`,
          `${giver.name}壓低聲音假裝在清點銅幣，眼角餘光卻悄悄打量你是否看懂了報上玄機。`,
          `${giver.name}不動聲色地把桌上的茶杯轉了半圈，似乎在等來人報出那句特定行話。`,
        ]),
        surfaceLine: rng.pick([
          '嗯？我只是隨口打聽點市價罷了……除非你知道該說哪句行話。',
          '找我買舊貨？那你可得先說出報上寫的那句暗語，不然我可不認帳。',
          '這年頭風聲緊，沒對上暗號前，我什麼都不會承認的。',
        ]),
        attempts: 0,
      },
      mood: '壓低帽簷、神色謹慎地等人對暗號',
      title: mode.title,
      brief: mode.brief,
      currentObjective: `前往${loc.name}尋找「${giver.name}」並亮出報紙暗號「${codePhrase}」探明真意。`,
      pitch: mode.pitch,
      ...(useTarget ? { targetNpcId: localTarget!.id, targetNpcName: localTarget!.name } : {}),
      questItemName: mode.questItem,
      rewardBudget: budget,
      progressNotes: [`【白鸛月報第 ${issueNo} 期隱語廣告】暗號：「${codePhrase}」`],
      source: 'newspaper',
      codePhrase,
    }

    return {
      commission,
      variant,
      tag: '隱語密託',
      codePhrase,
      adHeadline: disguise.headline,
      adSubhead: `暗號對接・${loc.name}「${giver.name}」・讀報自動減套話難度`,
      adBody: `致有緣旅人：${disguise.intro}若閣下身手俐落且守口如瓶，請於本月內親赴${loc.name}尋「${giver.name}」，見面時低聲道出暗號：「${codePhrase}」。對上即議，酬金預算最高可達 ${formatMoney(budget.moneyMax)}。（讀過本期月報將自動記下暗號，當面套話 DC -3！）`,
      rumorLine: `${giver.name}登了條古怪暗號廣告`,
    }
  }

  // ---- 變體 2：同城／鄰城尋人帶話／催債／送口信／調解（talk_npc） ----
  if (variant === 'talk_npc' && (localTarget || crossTownTarget)) {
    const useCross = !localTarget || (!!crossTownTarget && rng.chance(0.32))
    const targetRec = useCross ? crossTownTarget!.npc : localTarget!
    const targetTownName = useCross ? crossTownTarget!.town.name : loc.name
    const isCrossText = useCross ? `鄰城${targetTownName}` : `城內`
    const budget = computeCommissionBudget(pcLv, 'normal')

    const scenario = rng.pick([
      {
        cat: 'persuade' as CommissionCategory,
        tag: '委託催債',
        title: `替${giver.name}向${targetRec.name}追討舊帳`,
        mood: '看著陳年欠條直嘆氣',
        headline: `【誠徵說客】${loc.name}「${giver.name}」重酬請人赴${targetTownName}催討陳年欠款`,
        brief: `前往${targetTownName}找到「${targetRec.name}」，設法勸說或交涉令其了結拖欠「${giver.name}」多時的酒水與貨款舊帳。`,
        pitch: `你就是看《白鸛月報》來的吧？${isCrossText}的「${targetRec.name}」欠了我一筆貨款拖了整整兩季，我親自去怕吵翻天，能麻煩你替我跑一趟敲定這筆帳嗎？`,
        body: `${loc.name}居民「${giver.name}」近日為一筆陳年欠款焦頭爛額，欠主正是${isCrossText}的「${targetRec.name}」。事主自承嘴笨怕傷和氣，特刊登啟事誠徵口才出眾的旅人代為登門說項，事成酬金最高 ${formatMoney(budget.moneyMax)}，全月有效。`,
      },
      {
        cat: 'mediate' as CommissionCategory,
        tag: '急徵調解',
        title: `替${giver.name}向${targetRec.name}傳話求和`,
        mood: '滿臉憋屈又拉不下臉道歉',
        headline: `【尋和事佬】${loc.name}「${giver.name}」願付厚酬，求幫手替自己向故友遞話解圍`,
        brief: `找到${targetTownName}的「${targetRec.name}」，替「${giver.name}」帶去誠懇口信並化解兩人日前鬧僵的誤會。`,
        pitch: `實在不好意思……我前幾天因為一句氣話跟${isCrossText}的「${targetRec.name}」徹底鬧僵了，現在抹不開面子自己去敲門，能請你替我當回傳話筒兼和事佬嗎？`,
        body: `${loc.name}的「${giver.name}」與${isCrossText}熟人「${targetRec.name}」因瑣事陷入冷戰多日，雙方皆硬著脖子不肯先開口。特透過本報重酬誠徵一位懂進退的熱心旅人從中轉圜帶話，最高酬勞 ${formatMoney(budget.moneyMax)}。`,
      },
      {
        cat: 'persuade' as CommissionCategory,
        tag: '急送口信',
        title: `替${giver.name}向${targetRec.name}帶去急訊`,
        mood: '急著聯絡熟人卻脫不開身',
        headline: `【急託口信】${loc.name}「${giver.name}」重金尋人往${targetTownName}親交重要口信`,
        brief: `先會見「${giver.name}」聽取要事，再趕赴${targetTownName}當面通知「${targetRec.name}」並確認對方回覆。`,
        pitch: `太好了！我這頭走不開身，又信不過粗心的信鷹——有件商路合夥要事必須親口告知${isCrossText}的「${targetRec.name}」，拜託你替我跑一趟並帶回個準話！`,
        body: `因手頭瑣務纏身且事關私密不便寫進普通信箋，${loc.name}居民「${giver.name}」特於本報急徵一名可靠旅人，代為親赴${targetTownName}向「${targetRec.name}」當面轉達要訊。路費與跑腿酬金合計最高 ${formatMoney(budget.moneyMax)}。`,
      },
      {
        cat: 'persuade' as CommissionCategory,
        tag: '催交物件',
        title: `替${giver.name}催促${targetRec.name}歸還借物`,
        mood: '惦記著借出去半年的家當',
        headline: `【代催借物】${loc.name}「${giver.name}」誠徵幫手向「${targetRec.name}」討回久借工具`,
        brief: `前往${targetTownName}找到「${targetRec.name}」，好言勸說或交涉讓對方把借走許久的工具與帳冊交還給「${giver.name}」。`,
        pitch: `哎，${isCrossText}的「${targetRec.name}」借走我那套看家傢伙已經快半年了，每次碰面都裝糊塗！你面子大又會說話，幫我出面要回來吧，跑腿費絕不小氣！`,
        body: `${loc.name}居民「${giver.name}」無奈投書本報：借予${isCrossText}「${targetRec.name}」的緊要器物遲遲不見歸還，自己催得嘴皮都破了。凡本月內能出面幫忙說妥並辦成的旅人，事主願奉上最高 ${formatMoney(budget.moneyMax)} 謝禮！`,
      },
    ])

    const commission: NewspaperCommission = {
      id,
      location: loc.id,
      giverId: giver.id,
      giverName: giver.name,
      createdDay: publishedDay,
      expireDay: endDay,
      category: scenario.cat,
      risk: 'normal',
      status: 'offered',
      visibility: 'direct',
      mood: scenario.mood,
      title: scenario.title,
      brief: scenario.brief,
      currentObjective: `前往${loc.name}先會見「${giver.name}」接下請託，再赴${targetTownName}找「${targetRec.name}」當面交涉。`,
      pitch: scenario.pitch,
      targetNpcId: targetRec.id,
      targetNpcName: targetRec.name,
      rewardBudget: budget,
      progressNotes: [`【白鸛月報第 ${issueNo} 期人物託付】目標對象：${targetTownName}「${targetRec.name}」。`],
      source: 'newspaper',
    }

    return {
      commission,
      variant,
      tag: scenario.tag,
      adHeadline: scenario.headline,
      adSubhead: `${loc.name}「${giver.name}」親託 → 對象：${targetTownName}「${targetRec.name}」`,
      adBody: scenario.body,
      rumorLine: `${giver.name}出錢請人找${targetRec.name}帶話`,
    }
  }

  // ---- 變體 3：城內異常調查／打聽線索（investigate，優先連動活躍大事件） ----
  if (variant === 'investigate') {
    const budget = computeCommissionBudget(pcLv, 'normal')
    const clueItem = rng.pick(['現場查訪筆錄', '目擊者證詞紙條', '異常現場採樣憑證', '核實後的風聲回執'])
    const mystery = localEv
      ? {
          headline: `【重酬查訪】受「${localEv.title}」影響，${loc.name}「${giver.name}」急徵線索探查員`,
          title: `替${giver.name}查探「${localEv.title}」本地內情`,
          brief: `在${loc.name}四處打聽與「${localEv.title}」相關的真實內幕與貨源變動，整理「${clueItem}」回報給「${giver.name}」。`,
          pitch: `最近「${localEv.title}」鬧得滿城風雨，各種假消息滿天飛，我根本不敢輕舉妄動！你見多識廣，能不能幫我走訪${landmarkName}與${shopName}把實情查清楚？`,
          body: `受本月頭版大事「${localEv.title}」波及，${loc.name}居民「${giver.name}」對市面流言真假難辨，特透過《白鸛月報》誠聘一名頭腦靈活的旅人在城內走訪查證，核實風聲並帶回「${clueItem}」。酬金預算最高 ${formatMoney(budget.moneyMax)}。`,
          rumor: `${giver.name}重金打聽${localEv.title}內幕`,
        }
      : rng.pick([
          {
            headline: `【異常查訪】${landmarkName}近來屢傳深夜怪響，${loc.name}「${giver.name}」懸賞查明真相`,
            title: `替${giver.name}調查${landmarkName}深夜異響`,
            brief: `前往${loc.name}的${landmarkName}及周邊打聽近期午夜怪聲與可疑腳印的來歷，帶回「${clueItem}」向「${giver.name}」覆命。`,
            pitch: `這幾天每到三更，${landmarkName}附近就傳來咕嚕咕嚕的怪動靜，搞得整條街人心惶惶！我膽子小不敢自己去瞧，幫我查明是人是鬼還是魔物，酬勞少不了你的！`,
            body: `${loc.name}居民「${giver.name}」投書急尋膽大心細之士：連日來${landmarkName}一帶入夜便異響頻仍，街坊猜測紛紜。凡本月內查清源頭並攜回「${clueItem}」者，可獲最高 ${formatMoney(budget.moneyMax)} 酬金。`,
            rumor: `${giver.name}懸賞調查${landmarkName}怪響`,
          },
          {
            headline: `【尋線急聘】${shopName}一帶疑有假貨流竄，${loc.name}「${giver.name}」求明眼人暗查源頭`,
            title: `替${giver.name}暗查${shopName}周邊可疑風聲`,
            brief: `在${loc.name}的${shopName}與集市打聽近期流竄的古怪傳聞或可疑外來客動向，帶回「${clueItem}」交給「${giver.name}」。`,
            pitch: `最近有人在${shopName}附近偷偷兜售來路不明的貨色，還扯到我的名頭上！麻煩你幫我四下打聽是哪路神仙在搗鬼，查到實情我現結重賞！`,
            body: `鑑於近日${loc.name}集市與${shopName}周邊頻現可疑流言，「${giver.name}」特委託本報招募善於觀察與打聽的冒險者協助釐清脈絡。核實並交回「${clueItem}」即按價結算最高 ${formatMoney(budget.moneyMax)}。`,
            rumor: `${giver.name}請人暗查${shopName}可疑傳聞`,
          },
          {
            headline: `【線索懸賞】多隻白鸛信鴿離奇繞道，${loc.name}「${giver.name}」急尋旅人追查原委`,
            title: `替${giver.name}追查城內怪異傳聞`,
            brief: `於${loc.name}街巷與${landmarkName}周邊向路人探聽近來古怪異象的蛛絲馬跡，彙整「${clueItem}」向「${giver.name}」覆命。`,
            pitch: `怪事年年有，這個月特別多！我等了半個月的信件莫名斷了音訊，聽說城裡還有幾處怪兆頭，你路子野，幫我去探個虛實回來吧！`,
            body: `${loc.name}的「${giver.name}」近來屢遇蹊蹺怪事，自覺單靠一人難辨真偽，特登報懸賞熟悉江湖門道的旅人幫忙四處查訪。凡能查出端倪並帶回「${clueItem}」者，最高奉酬 ${formatMoney(budget.moneyMax)}。`,
            rumor: `${giver.name}出錢請人查訪城中怪事`,
          },
        ])

    const commission: NewspaperCommission = {
      id,
      location: loc.id,
      giverId: giver.id,
      giverName: giver.name,
      createdDay: publishedDay,
      expireDay: endDay,
      category: 'investigate',
      risk: 'normal',
      status: 'offered',
      visibility: 'direct',
      mood: '皺著眉頭想弄清城裡這樁怪事的底細',
      title: mystery.title,
      brief: mystery.brief,
      currentObjective: `前往${loc.name}會見「${giver.name}」了解案情，查訪取得「${clueItem}」後回去覆命。`,
      pitch: mystery.pitch,
      ...(localTarget ? { targetNpcId: localTarget.id, targetNpcName: localTarget.name } : {}),
      questItemName: clueItem,
      rewardBudget: budget,
      progressNotes: [`【白鸛月報第 ${issueNo} 期調查急聘】地點：${loc.name}（${landmarkName}周邊）。`],
      source: 'newspaper',
    }

    return {
      commission,
      variant,
      tag: '調查急聘',
      adHeadline: mystery.headline,
      adSubhead: `${loc.name}居民「${giver.name}」親託・需實地打聽查證`,
      adBody: mystery.body,
      rumorLine: mystery.rumor,
    }
  }

  // ---- 變體 5：奇葩私人小忙（quirky_favor，100% 綁定真實物品可自動交付） ----
  if (variant === 'quirky_favor') {
    const budget = computeCommissionBudget(pcLv, 'trivial')
    const pickedFood = pickRealItemByCategory(rng, ['燉肉套餐', '黑麵包', '野莓', '麥酒', '燻肉', '蜂蜜', '清心茶'], 'food')
    const pickedMat = pickRealItemByCategory(rng, ['史萊姆凝膠', '夜光蘑菇', '野豬獠牙', '樹蛛絲', '藥草', '鐵礦石', '獸皮'], 'material')
    const quirky = rng.pick([
      {
        cat: 'gather' as CommissionCategory,
        item: pickedMat,
        qty: rng.int(1, 2),
        tag: '古怪研究',
        mood: '兩眼放光地抱著一疊怪異筆記',
        headline: `【怪奇徵料】${loc.name}「${giver.name}」研究偏門課題，急徵「${pickedMat}」`,
        title: `替${giver.name}籌集古怪研究素材「${pickedMat}」`,
        pitch: `別笑！我正在驗證一個連學院長老都搖頭的大膽猜想，現在就差「${pickedMat}」就能做下一組實驗了——只要幫我弄來，工錢與封口費一併現結！`,
        body: `${loc.name}居民「${giver.name}」近來迷上一項頗具爭議的民間實驗，急需新鮮「${pickedMat}」作為核心樣本，並聲明「謝絕追問實驗最終會不會冒紫煙」。凡本月內送貨上門者，酬謝最高 ${formatMoney(budget.moneyMax)}。`,
      },
      {
        cat: 'buy' as CommissionCategory,
        item: pickedFood,
        qty: rng.int(2, 3),
        tag: '私密採買',
        mood: '壓低聲音、臉頰微紅地四下張望',
        headline: `【低調代購】${loc.name}「${giver.name}」不方便親自露面，重酬代買「${pickedFood}」`,
        title: `替${giver.name}低調跑腿買「${pickedFood}」`,
        pitch: `咳咳……我前陣子才在街坊面前發誓要清心寡欲，現在自己去買「${pickedFood}」實在太丟臉了！麻煩你幫我悄悄帶幾份過來，跑腿費絕不虧待！`,
        body: `${loc.name}的「${giver.name}」因某種不便明說的個人面子問題，暫時無法親自走進集市採買「${pickedFood}」，特透過本報誠徵一位嘴嚴腿快的旅人代勞。貨到現付最高 ${formatMoney(budget.moneyMax)}，並附贈感激眼神一枚。`,
      },
      {
        cat: 'custom' as CommissionCategory,
        item: pickedFood,
        qty: 2,
        tag: '酒館試菜',
        mood: '手拿木勺、一臉狂熱地構思暗黑新菜',
        headline: `【新菜備料】${loc.name}「${giver.name}」籌備季節限定料理，急求「${pickedFood}」`,
        title: `替${giver.name}備齊試菜原料「${pickedFood}」`,
        pitch: `我剛夢見一道絕世新菜配方，就缺兩份上好的「${pickedFood}」來試火候！你幫我找來，除了現結白鸛，等你回來我還保證不強迫你當第一個試吃員！`,
        body: `為趕在${SEASON_META[season].name}尾聲推出震撼${shopName}的獨家新菜，${loc.name}「${giver.name}」急需「${pickedFood}」兩份入鍋試味。本月內親送即可領取最高 ${formatMoney(budget.moneyMax)} 採買酬金。`,
      },
      {
        cat: 'craft' as CommissionCategory,
        item: pickedMat,
        qty: rng.int(2, 3),
        tag: '奇門急單',
        mood: '正對著半成品敲敲打打傷透腦筋',
        headline: `【急徵偏料】${loc.name}「${giver.name}」趕製神秘禮品，高價徵求「${pickedMat}」`,
        title: `替${giver.name}找齊手作材料「${pickedMat}」`,
        pitch: `唉，答應送人的驚喜禮物眼看就要到期，偏偏少了最關鍵的「${pickedMat}」！你幫我買也好、採也好，湊齊送過來我直接給你高出市價的酬金！`,
        body: `${loc.name}的「${giver.name}」正在趕工製作一件神秘手作，臨門一腳卻短缺「${pickedMat}」。凡於本月內幫忙湊齊送達者，事主願支付最高 ${formatMoney(budget.moneyMax)} 酬金並結個善緣。`,
      },
    ])

    const commission: NewspaperCommission = {
      id,
      location: loc.id,
      giverId: giver.id,
      giverName: giver.name,
      createdDay: publishedDay,
      expireDay: endDay,
      category: quirky.cat,
      risk: 'trivial',
      status: 'offered',
      visibility: 'direct',
      mood: quirky.mood,
      title: `${quirky.title}×${quirky.qty}`,
      brief: `替${loc.name}的「${giver.name}」籌集「${quirky.item}」× ${quirky.qty}（採買、採集或交換皆可）並當面交付。`,
      currentObjective: `籌集「${quirky.item}」× ${quirky.qty}，前往${loc.name}交付給「${giver.name}」。`,
      pitch: quirky.pitch,
      targetItem: quirky.item,
      targetQty: quirky.qty,
      rewardBudget: budget,
      progressNotes: [`【白鸛月報第 ${issueNo} 期私人小忙】需交付「${quirky.item}」× ${quirky.qty}。`],
      source: 'newspaper',
    }

    return {
      commission,
      variant,
      tag: quirky.tag,
      adHeadline: quirky.headline,
      adSubhead: `${loc.name}「${giver.name}」私人小忙・需「${quirky.item}」× ${quirky.qty}`,
      adBody: quirky.body,
      rumorLine: `${giver.name}登報急徵${quirky.item}`,
    }
  }

  // ---- 變體 1：急購稀材／食材／裝備（deliver_item，結合季節與地方實物） ----
  const picked = pickSeasonalCommissionItem(rng, season, pcLv >= 2)
  const wantItem = picked.name
  const qty = picked.qty
  const cat: CommissionCategory = rng.chance(0.55) ? 'buy' : 'gather'
  const budget = computeCommissionBudget(pcLv, qty === 1 && (itemDef(wantItem)?.price_cc ?? 0) >= 50 ? 'normal' : 'trivial')
  const sName = SEASON_META[season].name
  const buyStyle = rng.pick([
    {
      headline: `【${sName}急購】${loc.name}「${giver.name}」現款高價收購「${wantItem}」× ${qty}`,
      body: `時值${sName}貨流緊俏，${loc.name}居民「${giver.name}」急缺「${wantItem}」共 ${qty} 份，因分身乏術特向《白鸛月報》刊登急購啟事。凡本月內送貨上門者，現結最高 ${formatMoney(budget.moneyMax)} 貨款兼跑腿賞金！`,
      pitch: `總算盼來讀報的幫手了！這個${sName}手頭緊缺 ${qty} 份「${wantItem}」，只要你本月內帶過來，貨錢加跑腿賞我當場現結！`,
    },
    {
      headline: `【現結採辦】${loc.name}「${giver.name}」徵求可靠旅人代籌「${wantItem}」× ${qty}`,
      body: `${loc.name}的「${giver.name}」${localEv ? `受近日「${localEv.title}」影響囤貨吃緊，` : '近日趕工在即，'}急需「${wantItem}」× ${qty}。無論您是跑商順路、野外採集或翻箱倒櫃湊齊，親赴交付皆可領取最高 ${formatMoney(budget.moneyMax)} 酬勞。`,
      pitch: `你就是看到報紙來的吧？我這兒急等著用「${wantItem}」（${qty} 份），店裡老買不到合適的，麻煩你幫我籌集一下，酬金絕對讓你滿意！`,
    },
    {
      headline: `【有償求物】${loc.name}「${giver.name}」誠徵「${wantItem}」× ${qty}，全月有效`,
      body: `致往來商旅與冒險者：${loc.name}「${giver.name}」急求「${wantItem}」共 ${qty} 份，承諾絕不壓價、不拖欠。交付時按品質與效率最高結付 ${formatMoney(budget.moneyMax)}，並樂意與閣下結交深誼。`,
      pitch: `太好了！我在《白鸛月報》登的求物啟事還真管用！幫我弄來 ${qty} 份「${wantItem}」，價錢與謝禮一分不會少你的！`,
    },
  ])

  const commission: NewspaperCommission = {
    id,
    location: loc.id,
    giverId: giver.id,
    giverName: giver.name,
    createdDay: publishedDay,
    expireDay: endDay,
    category: cat,
    risk: qty === 1 && (itemDef(wantItem)?.price_cc ?? 0) >= 50 ? 'normal' : 'trivial',
    status: 'offered',
    visibility: 'direct',
    mood: '滿懷期待地等著讀報而來的熱心旅人',
    title: `替${giver.name}急籌「${wantItem}」× ${qty}`,
    brief: `為${loc.name}的「${giver.name}」籌集「${wantItem}」× ${qty}（採買、採集或交換皆可）並當面交付。`,
    currentObjective: `籌集「${wantItem}」× ${qty}，前往${loc.name}交付給「${giver.name}」。`,
    pitch: buyStyle.pitch,
    targetItem: wantItem,
    targetQty: qty,
    rewardBudget: budget,
    progressNotes: [`【白鸛月報第 ${issueNo} 期急購】本月內皆可前往${loc.name}找${giver.name}交付。`],
    source: 'newspaper',
  }

  return {
    commission,
    variant: 'deliver_item',
    tag: '急購委託',
    adHeadline: buyStyle.headline,
    adSubhead: `${loc.name}居民「${giver.name}」親託・需「${wantItem}」× ${qty}`,
    adBody: buyStyle.body,
    rumorLine: `${giver.name}出高價急購${wantItem}`,
  }
}

const LEAD_INTEL_SOURCES: readonly string[] = [
  '一支狼狽逃回城門的商隊夥計向本報氣喘吁吁口述',
  '一名喝得半醉的退役老兵在酒單背面畫下草圖後神秘離去',
  '早起進山的採藥人慌忙往報社門縫塞進一張沾滿露水的字條',
  '酒館小二打掃角落時撿到半頁邊角焦黑的冒險日記',
  '白鸛郵局一隻迷路信鷹誤投進總編窗台的無名封蠟密函顯示',
  '城郊老獵戶私下拿三枚白鸛向通訊員換酒時吐露並附上炭筆殘圖',
  '一名剛甩掉魔物追擊的腳夫在茶棚驚魂未定地向街坊講述',
  '考古學徒落荒而逃時遺落在驛站長凳上的拓片與眉批指出',
  '流浪吟遊詩人為了抵扣半壺麥酒錢，向酒保抖出一條最新見聞',
  '夜班驛站馬夫偷聽到兩名蒙面旅人低聲交談並記下精確方位',
  '河畔漁夫今晨在礁石縫撈起一只塞著防水羊皮卷的封蠟漂流瓶',
  '修道院老抄經員整理舊冊時，意外抖出一張近期有人補畫的路標備忘',
]

const LEAD_EDITORIAL_FOOTNOTES: readonly string[] = [
  '本報情報欄特別提醒：該線索尚未被城中情報販子買斷，點擊下方「追蹤線索」即可錄入冒險筆記，親赴現場將觸發真實秘境遭遇！',
  '總編已核實地形方位並非醉話：點選「追蹤線索」即可自動標註於地圖與筆記，捷足先登者方能搶先收割！',
  '經本報比對近期旅人回報，該處確實暗藏異動；按下「追蹤線索」寫入筆記後，前往當地即可親身一探究竟！',
]

function buildNewspaperLead(
  state: GameState,
  issueNo: number,
  endDay: number,
  rng: Rng,
): { lead: Lead; locationName: string; regionName: string; headline: string; body: string } | null {
  const sourceIntro = rng.pick(LEAD_INTEL_SOURCES)
  const editorialNote = rng.pick(LEAD_EDITORIAL_FOOTNOTES)

  // 1) 優先從既有 state.leadPools 抓取一條尚未被玩家知道的有效線索（避免重複造池）
  const openLocIds = new Set(geography.locations.filter((l) => locationOpen(state, l.id)).map((l) => l.id))
  const existingLeads: Lead[] = []
  for (const pool of Object.values(state.leadPools ?? {})) {
    for (const l of pool.leads) {
      if (l.status === 'active' && !l.known && l.location && openLocIds.has(l.location) && !parkPlaza(l.location)) {
        existingLeads.push(l)
      }
    }
  }
  if (existingLeads.length > 0) {
    const picked = rng.pick(existingLeads)
    if (!picked.until || picked.until < endDay) picked.until = endDay
    const loc = findLocation(picked.location ?? '')
    const locName = loc?.name ?? '未知地帶'
    const regName = regionById(picked.region)?.name ?? picked.region
    const headline = rng.pick([
      `【秘境考證】${picked.title}`,
      `【失蹤與秘聞】${locName}突現新線索：${picked.title}`,
      `【獨家情報】${picked.title}（${regName}）`,
    ])
    return {
      lead: picked,
      locationName: locName,
      regionName: regName,
      headline,
      body: `${sourceIntro}：${picked.text}${editorialNote}`,
    }
  }

  // 2) 若目前無現成未揭露線索，動態構造一條真實合法的 Lead（點追蹤時才寫入 state.intel）
  const pcLv = getPlayerChar(state)?.level ?? 1
  const towns = pickFeaturedTowns(state, rng, 3)
  const targetTown = towns[0] ?? openSettlements(state)[0]
  if (!targetTown) return null
  const region = targetTown.region
  const regionName = regionById(region)?.name ?? region

  const openDungeons = Object.keys(dungeonEncounters).filter((did) => {
    if (parkPlaza(did) || !locationOpen(state, did)) return false
    const dLoc = findLocation(did)
    return dLoc && dLoc.region === region
  })
  const useDungeon = openDungeons.length > 0 && pcLv >= 2 && rng.chance(0.45)

  let locId = targetTown.id
  let locName = targetTown.name
  let layer: DungeonLayerId | undefined
  let tier = 0
  let table: EncounterGroup[] = wildEncounters(region)

  if (useDungeon) {
    locId = rng.pick(openDungeons)
    locName = locationById(locId).name
    layer = dungeonEncounters[locId]?.shallow?.length ? 'shallow' : 'outskirts'
    tier = layer === 'shallow' ? 2 : 1
    table = dungeonEncounters[locId]?.[layer] ?? wildEncounters(region)
  }

  const eventKind = rng.pick(['chest', 'relic', 'combat', 'merchant'] as const)
  const level = Math.max(1, Math.min(pcLv + 2, 10))
  const group: [string, number][] | undefined = eventKind === 'combat' && table.length > 0
    ? rng.pick(table)
    : undefined
  const monsterName = group?.[0]?.[0] ? (enemies[group[0][0]]?.name ?? '兇悍魔物') : '盤踞強敵'
  const placeLabel = layer ? `${locName}・${DUNGEON_LAYER_NAME[layer]}` : `${locName}近郊`
  const terrainHint = rng.pick(['覆滿青苔的斷崖石隙', '枯樹環繞的隱蔽窪地', '霧氣繚繞的舊石碑後側', '被藤蔓半掩的廢棄營火旁', '枯水河床轉彎處的岩洞'])

  const specByEvent: Record<typeof eventKind, { title: string; text: string }> = {
    chest: {
      title: rng.pick([
        `${placeLabel}的隱秘藏寶地`,
        `${placeLabel}疑似商隊遺落暗箱`,
        `${placeLabel}古舊鎖箱秘藏`,
      ]),
      text: `近日於${placeLabel}${terrainHint}發現一隻刻有舊商會徽記的包鐵鎖箱，周圍並無近期踩踏痕跡，疑似昔年遇險商隊倉促掩埋的財物。`,
    },
    relic: {
      title: rng.pick([
        `${placeLabel}的失蹤勘探隊遺物`,
        `${placeLabel}無主行囊與失聯銘牌`,
        `${placeLabel}遇險旅人遺落營地`,
      ]),
      text: `一支失聯數日的勘探小隊疑似在${placeLabel}${terrainHint}留下了完整行囊、筆記與公會銘牌，方位極為隱蔽，尚未遭野獸翻動。`,
    },
    combat: {
      title: rng.pick([
        `${placeLabel}盤踞的狡猾${monsterName}`,
        `${placeLabel}${monsterName}巢穴與散落戰利品`,
        `${placeLabel}突現兇悍${monsterName}伏擊點`,
      ]),
      text: `近來多支經過${placeLabel}${terrainHint}的隊伍均遭一頭異常兇悍的${monsterName}突襲，據稱其巢穴周邊散落著前人遺落的豐厚戰利品，公會鼓勵強者前往清剿。`,
    },
    merchant: {
      title: rng.pick([
        `${placeLabel}出沒的神祕黑車流浪商`,
        `${placeLabel}霧中怪商與稀罕私貨`,
        `${placeLabel}行蹤不定的獨行奇貨商`,
      ]),
      text: `有目擊者稱在${placeLabel}${terrainHint}撞見一名推著漆黑貨車的怪異行商，對方不進城繳稅，卻據說帶著城裡買不到的稀罕珍品。`,
    },
  }

  const chosenSpec = specByEvent[eventKind]
  const lead: Lead = {
    id: `lead-news-${issueNo}-${locId}-${layer ?? 'wild'}`,
    region,
    location: locId,
    ...(layer ? { layer } : {}),
    tier,
    event: eventKind,
    ...(group ? { group } : {}),
    level,
    title: chosenSpec.title,
    text: chosenSpec.text,
    until: endDay,
    visibility: 'hidden',
    known: false,
    status: 'active',
  }

  const headline = rng.pick([
    `【秘境傳聞】${chosenSpec.title}`,
    `【實地線索】${locName}異動：${chosenSpec.title}`,
    `【失蹤與尋寶】${chosenSpec.title}`,
  ])

  return {
    lead,
    locationName: locName,
    regionName,
    headline,
    body: `${sourceIntro}：${chosenSpec.text}${editorialNote}`,
  }
}

function buildPage2Articles(
  state: GameState,
  wn: WorldNewsState,
  issueNo: number,
  publishedDay: number,
  endDay: number,
  season: WorldEventSeason,
  rng: Rng,
  rumorsGeneral: string[],
  rumorsChat: string[],
  rumorsByLoc: Record<string, string[]>,
): NewspaperArticle[] {
  const out: NewspaperArticle[] = []

  // 1) 2 條公會紅榜懸賞（真實寫入 state.quests，跨多種可完成 QuestKind 且動態聯動活躍大事件）
  const questTowns = pickFeaturedTowns(state, rng, 2)
  const usedQuestBuckets = new Set<GuildBountyBucket>()
  for (let i = 0; i < questTowns.length; i++) {
    const loc = questTowns[i]!
    const { quest: q, bucket } = buildNewspaperGuildQuest(state, loc, issueNo, endDay, i + 1, rng, usedQuestBuckets)
    usedQuestBuckets.add(bucket)
    if (!state.quests.some((x) => x.id === q.id)) {
      state.quests.push(q)
    }
    const activeEv = findLocalActiveEvent(wn, loc)
    const narrative = buildGuildBountyNarrative(loc, q, activeEv, season, rng)
    const binding: NewspaperBinding = {
      kind: 'guild_quest',
      locationId: loc.id,
      questId: q.id,
      pinnedUntilDay: endDay,
      rank: q.rank,
      questKind: q.kind,
      rewardCategory: q.rewardCategory ?? 'bounty_gold',
      rewardCc: q.reward_cc,
    }

    out.push({
      id: `p2-bounty-${issueNo}-${i}`,
      page: 2,
      section: 'bounty_board',
      tag: narrative.tag,
      headline: narrative.headline,
      subhead: narrative.subhead,
      body: narrative.body,
      locationId: loc.id,
      locationName: loc.name,
      binding,
      status: 'open',
    })
    rumorsChat.push(clampBubble(`${loc.name}公會掛出${q.rank}級紅榜重賞`, 16))
    addLocBubble(rumorsByLoc, loc.id, `公會紅榜開價${formatMoney(q.reward_cc)}`)
  }

  // 2) 1~2 條活人 NPC 臨時委託（真實寫入 state.commissions，5 種可玩變體永不重樣）
  const commCount = rng.chance(0.78) ? 2 : 1
  const commTowns = pickFeaturedTowns(state, rng, commCount + 2)
  const existingActiveGivers = new Set(
    (state.commissions ?? [])
      .filter((c) => c.status === 'offered' || c.status === 'revealed' || c.status === 'accepted' || c.status === 'ready')
      .map((c) => c.giverId),
  )
  let builtComms = 0
  let spawnedHidden = false
  const usedVariants = new Set<CommissionVariant>()

  for (const loc of commTowns) {
    if (builtComms >= commCount) break
    const pool = aliveTownNpcs(state, loc.id, true).filter((n) => !existingActiveGivers.has(n.id))
    if (!pool.length) continue
    const giver = rng.pick(pool)
    existingActiveGivers.add(giver.id)
    const forceHidden = !spawnedHidden && builtComms === commCount - 1 && rng.chance(0.45)
    const res = buildNewspaperCommission(
      state,
      wn,
      loc,
      giver,
      pool,
      issueNo,
      publishedDay,
      endDay,
      season,
      builtComms + 1,
      rng,
      forceHidden,
      usedVariants,
    )
    usedVariants.add(res.variant)
    if (res.commission.visibility === 'hidden') spawnedHidden = true
    ;(state.commissions ??= []).push(res.commission)

    const binding: NewspaperBinding = {
      kind: 'npc_commission',
      locationId: loc.id,
      commissionId: res.commission.id,
      giverId: giver.id,
      giverName: giver.name,
      pinnedUntilDay: endDay,
      visibility: res.commission.visibility,
      ...(res.codePhrase ? { codePhrase: res.codePhrase } : {}),
    }

    out.push({
      id: `p2-comm-${issueNo}-${builtComms}`,
      page: 2,
      section: 'bounty_board',
      tag: res.tag,
      headline: res.adHeadline,
      subhead: res.adSubhead,
      body: res.adBody,
      locationId: loc.id,
      locationName: loc.name,
      binding,
      status: 'open',
    })

    addLocBubble(rumorsByLoc, loc.id, res.rumorLine)
    builtComms++
  }

  // 3) 1 條秘境／失蹤線索（點擊追蹤時才寫入 state.intel 亮地圖點，12+ 動態情報來源）
  const leadRes = buildNewspaperLead(state, issueNo, endDay, rng)
  if (leadRes) {
    const { lead, locationName, regionName, headline, body } = leadRes
    const binding: NewspaperBinding = {
      kind: 'intel_lead',
      regionId: lead.region,
      locationId: lead.location ?? state.location,
      leadId: lead.id,
      leadSpec: lead,
    }
    out.push({
      id: `p2-lead-${issueNo}-0`,
      page: 2,
      section: 'bounty_board',
      tag: '秘境線索',
      headline,
      subhead: `${regionName}・${locationName}・點「追蹤線索」即可標記進冒險筆記與地圖`,
      body,
      locationId: lead.location,
      locationName,
      binding,
      status: 'open',
    })
    rumorsGeneral.push(clampBubble(`聽說${locationName}冒出新秘境線索`, 16))
    addLocBubble(rumorsByLoc, lead.location, `郊外最近有秘境異動傳聞`)
  }

  return out
}

// ---- 第三版：白鸛商情 + 江湖故人近況 + 主角吃瓜特報 ----

function buildPage3Articles(
  state: GameState,
  wn: WorldNewsState,
  issueNo: number,
  publishedDay: number,
  endDay: number,
  rng: Rng,
  rumorsGeneral: string[],
  rumorsChat: string[],
  rumorsByLoc: Record<string, string[]>,
): NewspaperArticle[] {
  const out: NewspaperArticle[] = []
  const yearLen = yearLengthOf(state)
  const endCal = resolveCalendar(endDay, state.flags?.seasonOverride, yearLen)

  // 1) 新簽發 1~2 條整月生效的 NewspaperMarketPin 特約高價收購令（+30% ~ +45%）
  const pinCount = rng.chance(0.65) ? 2 : 1
  const pinTowns = pickFeaturedTowns(state, rng, pinCount)
  const usedCats = new Set<TradeCategory>()
  const preferredCats: TradeCategory[] = ['herb', 'metal', 'grain', 'liquor', 'leather', 'cloth', 'monster', 'wood', 'luxury', 'goods']

  for (let i = 0; i < pinTowns.length; i++) {
    const loc = pinTowns[i]!
    const catPool = preferredCats.filter((c) => !usedCats.has(c) && TRADE_CATEGORIES.includes(c))
    const cat = rng.pick(catPool.length ? catPool : TRADE_CATEGORIES)
    usedCats.add(cat)
    const mult = Number((1.3 + rng.int(0, 15) * 0.01).toFixed(2)) // 1.30 ~ 1.45
    const catName = tradeCategoryName(cat)
    const pct = pctText(mult)
    const pin: NewspaperMarketPin = {
      id: `mpin-${issueNo}-${loc.id}-${cat}`,
      issueNo,
      locationId: loc.id,
      locationName: loc.name,
      tradeCategory: cat,
      mult,
      startDay: publishedDay,
      endDay,
      label: `月報特約收購：${catName} ${pct}`,
    }
    wn.activeMarketPins.push(pin)

    const binding: NewspaperBinding = {
      kind: 'market_opportunity',
      locationId: loc.id,
      pinId: pin.id,
      tradeCategory: cat,
      mult,
      endDay,
    }

    out.push({
      id: `p3-pin-${issueNo}-${i}`,
      page: 3,
      section: 'market_gossip',
      tag: '特約收購',
      headline: `${loc.name}商行發佈整月特約收購令：「${catName}」收購價直漲 ${pct}！`,
      subhead: `生效至第 ${endCal.year} 年 ${endCal.month} 月 ${endCal.dayOfMonth} 日・全城商鋪實盤生效`,
      body: `據本報商情記者核實，${loc.name}各主要商號因庫存告急，已聯合簽署第 ${issueNo} 期《白鸛月報》特約採購令：凡即日起至本月 ${endCal.dayOfMonth} 日止，向${loc.name}出售任何「${catName}」類貨品，收購價一律於現行市價基礎上額外疊加 ${pct}！手頭有存貨的行商與冒險者切莫錯過這波橫財。`,
      locationId: loc.id,
      locationName: loc.name,
      binding,
      status: 'open',
    })

    rumorsChat.push(clampBubble(`${loc.name}高價收${catName}${pct}`, 16))
    addLocBubble(rumorsByLoc, loc.id, `城裡正加價${pct}收${catName}`)
  }

  // 2) 掃描全大陸已開放城鎮 townStates 真實極端行情
  interface LiveQuote {
    loc: Location
    stateName: string
    desc: string
    cat: TradeCategory
    mult: number
    endDay: number
    isDynamic: boolean
  }
  const quotes: LiveQuote[] = []
  for (const loc of openSettlements(state)) {
    const dynStates = townStates(state, loc.id)
    for (const st of dynStates) {
      for (const [catKey, mult] of Object.entries(st.def.mult)) {
        if (mult === undefined || Math.abs(mult - 1) < 0.14) continue
        quotes.push({
          loc,
          stateName: st.def.name,
          desc: st.def.desc,
          cat: catKey as TradeCategory,
          mult,
          endDay: st.end - 1,
          isDynamic: true,
        })
      }
    }
  }
  quotes.sort((a, b) => Math.abs(b.mult - 1) - Math.abs(a.mult - 1))

  if (quotes.length > 0) {
    const top = quotes.slice(0, 3)
    const lines = top.map((q) => {
      const qCal = resolveCalendar(Math.max(publishedDay, q.endDay), state.flags?.seasonOverride, yearLen)
      const dir = q.mult > 1 ? '緊俏大漲' : '貨源充裕暴跌'
      return `・【${q.loc.name}】受「${q.stateName}」影響，「${tradeCategoryName(q.cat)}」${dir} ${pctText(q.mult)}（預計持續至第 ${qCal.month} 月 ${qCal.dayOfMonth} 日）。`
    })
    const leadQ = top[0]!
    out.push({
      id: `p3-market-scan-${issueNo}`,
      page: 3,
      section: 'market_gossip',
      tag: '白鸛商情',
      headline: `大陸實盤速遞：${leadQ.loc.name}「${tradeCategoryName(leadQ.cat)}」報價異動 ${pctText(leadQ.mult)}`,
      subhead: `精準校驗全大陸各城動態行情，低買高賣正當時`,
      body: `本報商情組實地核對各地商棧牌價，整理本月最值得跑商套利的即時波動：\n${lines.join('\n')}\n總編點評：行商最忌聽風就是雨，請務必看準牌價截止日期再雇馬車出發！`,
      locationId: leadQ.loc.id,
      locationName: leadQ.loc.name,
      binding: {
        kind: 'market_opportunity',
        locationId: leadQ.loc.id,
        tradeCategory: leadQ.cat,
        mult: leadQ.mult,
        endDay: leadQ.endDay,
      },
      status: 'open',
    })
    rumorsChat.push(clampBubble(`${leadQ.loc.name}${tradeCategoryName(leadQ.cat)}${pctText(leadQ.mult)}`, 16))
  } else {
    // 若當日各城動態狀態較平穩，掃描固定特產價差（categoryMult）給出真實跑商線索
    const spreads: { loc: Location; cat: TradeCategory; mult: number }[] = []
    for (const loc of openSettlements(state)) {
      for (const cat of TRADE_CATEGORIES) {
        const m = categoryMult(state, loc.id, cat)
        if (Math.abs(m.x - 1) >= 0.2) spreads.push({ loc, cat, mult: m.x })
      }
    }
    spreads.sort((a, b) => Math.abs(b.mult - 1) - Math.abs(a.mult - 1))
    const picks = spreads.slice(0, 3)
    if (picks.length > 0) {
      const lines = picks.map((p) => `・【${p.loc.name}】「${tradeCategoryName(p.cat)}」當前行情 ${pctText(p.mult)}。`)
      out.push({
        id: `p3-market-scan-${issueNo}`,
        page: 3,
        section: 'market_gossip',
        tag: '白鸛商情',
        headline: `各地常態行市一覽：${picks[0]!.loc.name}「${tradeCategoryName(picks[0]!.cat)}」價差顯著`,
        body: `本月各地商道行情平穩，但區域特產價差依舊誘人：\n${lines.join('\n')}\n善用各地產地低價進貨、轉運至特約收購城鎮出貨，仍是穩賺白鸛的不二法門。`,
        locationId: picks[0]!.loc.id,
        locationName: picks[0]!.loc.name,
      })
    }
  }

  // 3) 江湖故人近況（抓取 state.npcLife.news 與熟人動態，嚴格排除 adult 私密條目）
  const acquaintanceLines: string[] = []
  let featuredFriendLoc: Location | undefined
  const newsMap = state.npcLife?.news ?? {}
  const partyIds = new Set(state.party.map((m) => m.id))

  const friendEntries: { npcId: string; name: string; day: number; text: string; place?: string; locId?: string }[] = []
  for (const [npcId, items] of Object.entries(newsMap)) {
    if (partyIds.has(npcId)) continue
    const rec = npcRecord(state, npcId)
    if (!rec || rec.dead) continue
    const safeNews = [...items].filter((n) => !n.adult).reverse()
    const latest = safeNews[0]
    if (!latest) continue
    friendEntries.push({
      npcId,
      name: rec.name,
      day: latest.day,
      text: latest.story?.trim() || latest.text,
      place: latest.place,
      locId: rec.location,
    })
  }
  friendEntries.sort((a, b) => b.day - a.day)

  for (const fe of friendEntries.slice(0, 3)) {
    const placeTag = fe.place ? `（${fe.place}）` : ''
    acquaintanceLines.push(`・${fe.name}${placeTag}：${fe.text}`)
    if (!featuredFriendLoc && fe.locId) featuredFriendLoc = findLocation(fe.locId)
  }

  if (acquaintanceLines.length > 0) {
    out.push({
      id: `p3-friends-${issueNo}`,
      page: 3,
      section: 'market_gossip',
      tag: '人物風聞',
      headline: `江湖故人近況：${friendEntries.slice(0, 2).map((x) => x.name).join('、')}等人行蹤見報`,
      subhead: '山高水長，故友皆有新故事',
      body: `本報駐外通訊員近日整理了幾位與城中旅人頗有淵源的活躍人士近況：\n${acquaintanceLines.join('\n')}\n若有舊識正好路過當地，不妨去酒館碰一杯敘敘舊！`,
      locationId: featuredFriendLoc?.id,
      locationName: featuredFriendLoc?.name,
    })
    rumorsChat.push(clampBubble(`聽說${friendEntries[0]!.name}最近有了新動向`, 16))
  } else {
    // 開局尚未累積 npcLife.news 時，改抓 2 位已開放城鎮真實具名 NPC 的近況風聞
    const notable = namedNpcs
      .filter((n) => !n.adult && !partyIds.has(n.id) && n.location && locationOpen(state, n.location) && !npcRecord(state, n.id)?.dead)
      .slice(0, 12)
    if (notable.length >= 2) {
      const a = rng.pick(notable)
      const rest = notable.filter((x) => x.id !== a.id)
      const b = rng.pick(rest)
      const locA = findLocation(a.location)
      const locB = findLocation(b.location)
      out.push({
        id: `p3-friends-${issueNo}`,
        page: 3,
        section: 'market_gossip',
        tag: '人物風聞',
        headline: `大陸名士動態：${a.name}與${b.name}近來各自忙碌`,
        subhead: '名流百態，皆在白鸛眼底',
        body: `・【${locA?.name ?? '各地'}】${a.name}（${a.occupation || '知名人士'}）近來常在當地現身，不少仰慕者與旅人專程前去拜會。\n・【${locB?.name ?? '各地'}】${b.name}（${b.occupation || '知名人士'}）亦照常坐鎮城中處理要務，據稱偶爾也會與有眼緣的冒險者攀談切磋。`,
        locationId: locA?.id,
        locationName: locA?.name,
      })
    }
  }

  // 4) 吃瓜特報：主角上頭條（抓取 playerAntics / wanted / worldFame.deeds / nobility）
  const spotlightArticle = buildPlayerSpotlightArticle(state, wn, issueNo, publishedDay, rng, rumorsGeneral, rumorsByLoc)
  if (spotlightArticle) {
    out.push(spotlightArticle)
  }

  return out
}

function buildPlayerSpotlightArticle(
  state: GameState,
  wn: WorldNewsState,
  issueNo: number,
  publishedDay: number,
  rng: Rng,
  rumorsGeneral: string[],
  rumorsByLoc: Record<string, string[]>,
): NewspaperArticle | null {
  const pc = getPlayerChar(state)
  const playerName = pc?.name ?? '無名旅人'
  const here = findLocation(state.location)
  const defaultTown = here?.name ?? '索里耶爾'

  interface SpotlightSeed {
    kind: PlayerAnticKind
    detail: string
    townId?: string
    townName: string
    factionName?: string
    rankLabel?: string
  }

  const seeds: SpotlightSeed[] = []

  // A. 近期適合第三版實名焦點的事蹟（高光／通緝／封爵；吃癟與翻車留給第四版匿名傳聞！）
  const SPOTLIGHT_ANTIC_MAP: Partial<Record<WorldPlayerAnticKind, PlayerAnticKind>> = {
    nobility: 'nobility',
    boss_victory: 'boss',
    wanted: 'wanted',
    debate_win: 'debate_win',
    sell_glut: 'sell_glut',
  }
  const recentAntics = (wn.playerAntics ?? []).filter((a) => publishedDay - a.day <= 35)
  for (const a of recentAntics.slice(-3).reverse()) {
    const mappedKind = SPOTLIGHT_ANTIC_MAP[a.kind]
    if (!mappedKind) continue
    const loc = a.locationId ? findLocation(a.locationId) : here
    seeds.push({
      kind: mappedKind,
      detail: a.detail,
      townId: loc?.id,
      townName: loc?.name ?? defaultTown,
      factionName: loc?.faction ? factionLabelOf(loc.faction) : '當地官署',
    })
  }

  // B. 當前被通緝勢力（靈魂畫手通緝令）
  const wantedEntries = Object.entries(state.wanted ?? {})
  if (wantedEntries.length > 0) {
    const [fid] = wantedEntries[0]!
    seeds.push({
      kind: 'wanted',
      detail: `名列${factionLabelOf(fid)}通緝榜首，衛兵已加派城門盤查`,
      townId: here?.id,
      townName: defaultTown,
      factionName: factionLabelOf(fid),
    })
  }

  // C. 近期世界名聲事蹟（worldFame.deeds）
  const recentDeeds = (state.worldFame?.deeds ?? [])
    .filter((d) => publishedDay - d.day <= 35)
    .sort((a, b) => b.delta - a.delta || b.day - a.day)
  if (recentDeeds.length > 0) {
    const top = recentDeeds[0]!
    const loc = findLocation(top.location)
    const kind: PlayerAnticKind =
      top.category === 'boss' ? 'boss'
        : top.category === 'nobility' ? 'nobility'
          : top.category === 'debate' ? 'debate_win'
            : 'fame_general'
    const nobleRec = loc?.faction ? state.nobility?.byFaction?.[loc.faction] : undefined
    seeds.push({
      kind,
      detail: top.title,
      townId: loc?.id ?? here?.id,
      townName: loc?.name ?? defaultTown,
      factionName: loc?.faction ? factionLabelOf(loc.faction) : '諸國聯盟',
      rankLabel: nobleRec ? NOBLE_TIER_MAP[nobleRec.rank]?.label : '貴族',
    })
  }

  // D. 近期受封爵位（nobility.byFaction）
  for (const [fid, rec] of Object.entries(state.nobility?.byFaction ?? {})) {
    if (publishedDay - rec.grantedDay <= 35) {
      const loc = findLocation(rec.grantedAt)
      const rankLabel = NOBLE_TIER_MAP[rec.rank]?.label ?? rec.rank
      seeds.push({
        kind: 'nobility',
        detail: `${playerName}因功獲頒${factionLabelOf(fid)}「${rankLabel}」爵位與紋章`,
        townId: loc?.id ?? here?.id,
        townName: loc?.name ?? defaultTown,
        factionName: factionLabelOf(fid),
        rankLabel,
      })
    }
  }

  if (seeds.length === 0) return null

  const chosen = seeds[0]!
  const tpls = PLAYER_SPOTLIGHT_TEMPLATES.filter((t) => t.kind === chosen.kind)
  const tpl = rng.pick(tpls.length ? tpls : PLAYER_SPOTLIGHT_TEMPLATES)
  const shopName = chosen.townId ? shopTitle(chosen.townId, 'tavern').name : '酒館'
  const vars: Record<string, string> = {
    player: playerName,
    town: chosen.townName,
    detail: chosen.detail,
    rank: chosen.rankLabel ?? '新晉爵士',
    faction: chosen.factionName ?? '諸國聯盟',
    shop: shopName,
  }

  const rumor = clampBubble(replaceTokens(tpl.rumor, vars), 16)
  rumorsGeneral.push(rumor)
  addLocBubble(rumorsByLoc, chosen.townId, rumor)

  return {
    id: `p3-spotlight-${issueNo}`,
    page: 3,
    section: 'player_spotlight',
    tag: tpl.tag,
    headline: replaceTokens(tpl.headline, vars),
    subhead: replaceTokens(tpl.subhead, vars),
    body: replaceTokens(tpl.body, vars),
    locationId: chosen.townId,
    locationName: chosen.townName,
  }
}

// ---- 第四版：爐火副刊（3~4 奇聞 + 1~2 荒誕廣告／讀者來信 + 1 跨期連續劇 + 勘誤與致歉） ----

function buildEntityVarsForTown(
  state: GameState,
  loc: Location,
  season: WorldEventSeason,
  rng: Rng,
): Record<string, string> {
  const lms = landmarksIn(loc.id).filter((l) => !l.open?.adult && !l.at.area.startsWith('sm/'))
  const landmark = lms.length ? rng.pick(lms).name : `${loc.name}中央廣場`
  const shopKinds: NamedShop[] = ['tavern', 'general', 'smithy', 'inn', 'tailor']
  const shop = shopTitle(loc.id, rng.pick(shopKinds)).name
  const townPeople = aliveTownNpcs(state, loc.id, false)
  const npc = townPeople.length
    ? rng.pick(townPeople).name
    : rng.pick(['老巴倫', '霍克大叔', '梅莉大嬸', '小湯姆', '格林師傅', '莎拉小姐'])
  const food = pickRealItemByCategory(rng, ['黑麵包', '燉肉套餐', '野莓派', '蘑菇濃湯', '麥酒', '燻肉', '羊肉湯餅', '蟹黃包'], 'food')
  const item = pickRealItemByCategory(rng, ['藥草', '鐵礦石', '木材', '史萊姆凝膠', '夜光蘑菇', '野豬獠牙', '樹蛛絲'], 'material')
  const wild = wildEncounters(loc.region)
  const monsterId = wild.length ? rng.pick(wild)[0]?.[0] : undefined
  const monster = (monsterId && enemies[monsterId]?.name) || '史萊姆'

  return {
    town: loc.name,
    landmark,
    shop,
    npc,
    food,
    item,
    monster,
    season: SEASON_META[season].name,
  }
}

function pickEligibleGossip(
  wn: WorldNewsState,
  absMonth: number,
  season: WorldEventSeason,
  towns: Location[],
  count: number,
  rng: Rng,
): { tpl: GossipTemplate; loc: Location }[] {
  const regionSet = new Set(towns.map((t) => t.region))
  const isReady = (t: GossipTemplate) => {
    const last = wn.fluffCooldowns[t.id]
    return last === undefined || absMonth - last >= FLUFF_COOLDOWN_MONTHS
  }

  let pool = GOSSIP_TEMPLATES.filter((t) => {
    if (!isReady(t)) return false
    if (t.seasons?.length && !t.seasons.includes(season)) return false
    if (t.regions?.length && !t.regions.some((r) => regionSet.has(r))) return false
    return true
  })

  // 萬一玩了幾十年冷卻全滿，放寬冷卻保留季節與地區約束
  if (pool.length < count) {
    pool = GOSSIP_TEMPLATES.filter(
      (t) => (!t.seasons?.length || t.seasons.includes(season)) && (!t.regions?.length || t.regions.some((r) => regionSet.has(r))),
    )
  }

  const mutable = [...pool]
  const picked: { tpl: GossipTemplate; loc: Location }[] = []

  while (picked.length < count && mutable.length > 0) {
    const idx = rng.int(0, mutable.length - 1)
    const tpl = mutable.splice(idx, 1)[0]!
    const matchingTowns = towns.filter((loc) => {
      if (tpl.regions?.length && !tpl.regions.includes(loc.region)) return false
      if (tpl.races?.length && loc.races) {
        const dominant = Object.entries(loc.races).sort((a, b) => b[1] - a[1])[0]?.[0]
        if (dominant && tpl.races.includes(dominant)) return true
      }
      return !tpl.races?.length
    })
    const loc = rng.pick(matchingTowns.length ? matchingTowns : towns)
    picked.push({ tpl, loc })
    wn.fluffCooldowns[tpl.id] = absMonth
  }

  return picked
}

function buildPage4Articles(
  state: GameState,
  wn: WorldNewsState,
  absMonth: number,
  issueNo: number,
  publishedDay: number,
  season: WorldEventSeason,
  rng: Rng,
  rumorsGeneral: string[],
  rumorsChat: string[],
  rumorsByLoc: Record<string, string[]>,
): NewspaperArticle[] {
  const out: NewspaperArticle[] = []
  const towns = openSettlements(state)
  const fallbackTown = findLocation(state.location) ?? towns[0]!

  // 1) 消費 errataQueue 刊登《本報勘誤與致歉》（置於副刊顯眼處）
  const hadErrata = wn.errataQueue.length > 0
  if (hadErrata) {
    const batch = wn.errataQueue.splice(0, 4)
    const lines = batch.map((e, i) => `${i + 1}. 關於總第 ${e.issueNo} 期：${e.text}`)
    out.push({
      id: `p4-errata-${issueNo}`,
      page: 4,
      section: 'elona_fluff',
      tag: '勘誤致歉',
      headline: '《本報勘誤與致歉》：向受影響的讀者與當事人致以誠摯（且尷尬的）歉意',
      subhead: '白鸛編輯部鄭重聲明：印刷機已罰抄檢討三遍',
      body: `茲就往期刊載事項之變動與烏龍更正如下：\n${lines.join('\n')}\n總編按：本報一貫秉持「寧可寫錯也不漏瓜」的敬業精神，日後必將加倍核實當事人是否還活蹦亂跳留在城裡。`,
    })
    rumorsChat.push('白鸛月報又登勘誤致歉了')
  }

  // 1.5) 玩家近期親歷趣事 → 「據傳某冒險者在 XX 的時候……」匿名酒館傳聞（絕不洩露主角真名！）
  const ANON_RUMOR_PRIORITY: Record<WorldPlayerAnticKind, number> = {
    boss_defeat: 4,
    combat_fled: 4,
    debate_loss: 4,
    cook_fail: 4,
    combat_defeat: 3,
    fishing_fail: 3,
    smith_fail: 3,
    wanted: 3,
    sell_glut: 3,
    boss_victory: 2,
    debate_win: 2,
    nobility: 1,
  }
  const recentPlayerAntics = (wn.playerAntics ?? [])
    .filter((a) => publishedDay - a.day <= 35)
    .sort((a, b) => (ANON_RUMOR_PRIORITY[b.kind] - ANON_RUMOR_PRIORITY[a.kind]) || (b.day - a.day))

  const pickedAnonAntics: PlayerAnticRecord[] = []
  const seenAnonKey = new Set<string>()
  const seenAnonKind = new Set<WorldPlayerAnticKind>()
  const maxAnonRumors = hadErrata ? 1 : 2
  // 優先挑不同類型的趣事，其次才補同類不同目標
  for (const a of recentPlayerAntics) {
    if (pickedAnonAntics.length >= maxAnonRumors) break
    const key = `${a.kind}:${(a.targetName ?? '').trim()}`
    if (seenAnonKey.has(key) || seenAnonKind.has(a.kind)) continue
    seenAnonKey.add(key)
    seenAnonKind.add(a.kind)
    pickedAnonAntics.push(a)
  }
  if (pickedAnonAntics.length < maxAnonRumors) {
    for (const a of recentPlayerAntics) {
      if (pickedAnonAntics.length >= maxAnonRumors) break
      const key = `${a.kind}:${(a.targetName ?? '').trim()}`
      if (seenAnonKey.has(key)) continue
      seenAnonKey.add(key)
      pickedAnonAntics.push(a)
    }
  }

  const usedFluffTowns = new Set<string>()
  for (let i = 0; i < pickedAnonAntics.length; i++) {
    const antic = pickedAnonAntics[i]!
    const synthAnon = synthesizeAnonymousPlayerRumor(state, rng, antic)
    usedFluffTowns.add(synthAnon.locationId)
    out.push({
      id: `p4-player-rumor-${issueNo}-${i}`,
      page: 4,
      section: 'elona_fluff',
      tag: synthAnon.tag,
      headline: synthAnon.headline,
      body: synthAnon.body,
      locationId: synthAnon.locationId,
      locationName: synthAnon.locationName,
    })
    if (synthAnon.rumor) {
      const r = clampBubble(synthAnon.rumor, 16)
      if (i % 2 === 0) rumorsGeneral.push(r)
      else rumorsChat.push(r)
      addLocBubble(rumorsByLoc, synthAnon.locationId, r)
    }
  }

  // 2) 動態實景 Elona 搞笑奇聞（補足本版 3~4 條總量）：80% 程序化無限合成器現場生成，20% 穿插經典彩蛋
  const baseFluffTarget = hadErrata ? 3 : rng.int(3, 4)
  const fluffCount = Math.max(1, baseFluffTarget - pickedAnonAntics.length)
  const usedGrammars = new Set<FluffGrammarKind>()
  let classicQuota = rng.chance(0.55) ? 1 : 0 // 控制約 20% 經典彩蛋比例，其餘 80%+ 全由程序化隨機合成

  for (let i = 0; i < fluffCount; i++) {
    const useClassic = classicQuota > 0 && i === fluffCount - 1 && rng.chance(0.85)
    if (useClassic) {
      const pickedClassic = pickEligibleGossip(wn, absMonth, season, towns, 1, rng)[0]
      if (pickedClassic) {
        classicQuota--
        const { tpl, loc } = pickedClassic
        const vars = buildEntityVarsForTown(state, loc, season, rng)
        const groupKey = tpl.twistGroup ?? rng.pick(['A', 'B', 'C'] as const)
        const twist = rng.pick(TWIST_ENDINGS[groupKey])
        const headline = replaceTokens(tpl.headline, vars)
        const body = `${replaceTokens(tpl.body, vars)}${replaceTokens(twist, vars)}`

        out.push({
          id: `p4-fluff-${issueNo}-${i}`,
          page: 4,
          section: 'elona_fluff',
          tag: tpl.tag,
          headline,
          body,
          locationId: loc.id,
          locationName: loc.name,
        })
        usedFluffTowns.add(loc.id)
        if (tpl.rumor) {
          const r = clampBubble(replaceTokens(tpl.rumor, vars), 16)
          if (i % 2 === 0) rumorsGeneral.push(r)
          else rumorsChat.push(r)
          addLocBubble(rumorsByLoc, loc.id, r)
        }
        continue
      }
    }

    const synth = synthesizeProceduralFluff(state, rng, {
      season,
      absMonth,
      issueNo,
      excludeTownIds: usedFluffTowns,
      excludeGrammarKeys: usedGrammars,
      activeEvents: wn.activeEvents,
    })
    usedFluffTowns.add(synth.locationId)
    usedGrammars.add(synth.grammarKey)

    out.push({
      id: `p4-fluff-${issueNo}-${i}`,
      page: 4,
      section: 'elona_fluff',
      tag: synth.tag,
      headline: synth.headline,
      body: synth.body,
      locationId: synth.locationId,
      locationName: synth.locationName,
    })

    if (synth.rumor) {
      const r = clampBubble(synth.rumor, 16)
      if (i % 2 === 0) rumorsGeneral.push(r)
      else rumorsChat.push(r)
      addLocBubble(rumorsByLoc, synth.locationId, r)
    }
  }

  // 3) 1~2 條荒誕分類廣告／毒舌讀者來信：80% 程序化現場合成，20% 經典彩蛋
  const slotKinds: ('classified' | 'letter')[] = rng.chance(0.8) ? ['classified', 'letter'] : ['classified']
  const usedAdTowns = new Set<string>()

  for (let i = 0; i < slotKinds.length; i++) {
    const wantKind = slotKinds[i]!
    if (rng.chance(0.8)) {
      const synthAd = synthesizeProceduralClassified(state, rng, {
        season,
        preferKind: wantKind,
        excludeTownIds: usedAdTowns,
      })
      usedAdTowns.add(synthAd.locationId)
      out.push({
        id: `p4-ad-${issueNo}-${i}`,
        page: 4,
        section: 'elona_fluff',
        tag: synthAd.tag,
        headline: synthAd.headline,
        body: synthAd.body,
        locationId: synthAd.locationId,
        locationName: synthAd.locationName,
      })
      if (synthAd.rumor) {
        const r = clampBubble(synthAd.rumor, 16)
        rumorsChat.push(r)
        addLocBubble(rumorsByLoc, synthAd.locationId, r)
      }
    } else {
      const adPool = CLASSIFIEDS_AND_LETTERS.filter((x) => {
        if (x.kind !== wantKind) return false
        const last = wn.fluffCooldowns[x.id]
        return last === undefined || absMonth - last >= FLUFF_COOLDOWN_MONTHS
      })
      const fallbackPool = CLASSIFIEDS_AND_LETTERS.filter((x) => x.kind === wantKind)
      const tpl = rng.pick(adPool.length ? adPool : fallbackPool)
      wn.fluffCooldowns[tpl.id] = absMonth
      const loc = rng.pick(towns.length ? towns : [fallbackTown])
      usedAdTowns.add(loc.id)
      const vars = buildEntityVarsForTown(state, loc, season, rng)
      out.push({
        id: `p4-ad-${issueNo}-${i}`,
        page: 4,
        section: 'elona_fluff',
        tag: tpl.tag,
        headline: replaceTokens(tpl.headline, vars),
        body: replaceTokens(tpl.body, vars),
        locationId: loc.id,
        locationName: loc.name,
      })
    }
  }

  // 4) 1 回跨期沙雕連續劇（80% 動態現編 4 回新劇，20% 穿插經典彩蛋，跨月追更永不重樣）
  const dramaArticle = advanceSerialDrama(state, wn, issueNo, rng, rumorsGeneral, rumorsByLoc)
  if (dramaArticle) {
    out.push(dramaArticle)
  }

  return out
}

function advanceSerialDrama(
  state: GameState,
  wn: WorldNewsState,
  issueNo: number,
  rng: Rng,
  rumorsGeneral: string[],
  rumorsByLoc: Record<string, string[]>,
): NewspaperArticle | null {
  const startNextSeries = (finished: string[]) => {
    const trimmedFinished = finished.slice(-18)
    const unfinishedClassics = SERIAL_DRAMAS.filter((s) => !trimmedFinished.includes(s.id))

    // 80% 現場動態合成全新 4 回連續劇（或經典已播完時 100% 動態合成）
    if (unfinishedClassics.length === 0 || rng.chance(0.8)) {
      const dyn = synthesizeDynamicSerialDrama(state, rng, trimmedFinished)
      wn.serialDrama = {
        seriesId: dyn.seriesId,
        nextEpisode: 0,
        townId: dyn.townId,
        npcName: dyn.npcName,
        finishedSeriesIds: trimmedFinished,
        dynamicTitle: dyn.seriesTitle,
        dynamicEpisodes: dyn.episodes,
      }
      return
    }

    const openClassics = unfinishedClassics.filter((s) => locationOpen(state, s.defaultTownId))
    const chosen = rng.pick(openClassics.length ? openClassics : unfinishedClassics)
    wn.serialDrama = {
      seriesId: chosen.id,
      nextEpisode: 0,
      townId: chosen.defaultTownId,
      finishedSeriesIds: trimmedFinished,
    }
  }

  if (!wn.serialDrama) {
    startNextSeries([])
  }

  let prog = wn.serialDrama!

  // 檢查既有連載是否仍有效（支援動態劇本與經典彩蛋雙軌並存）
  const hasValidDynamic = Array.isArray(prog.dynamicEpisodes)
    && prog.dynamicEpisodes.length > 0
    && prog.nextEpisode < prog.dynamicEpisodes.length
  const classicSeries = !hasValidDynamic
    ? SERIAL_DRAMAS.find((s) => s.id === prog.seriesId)
    : undefined
  const hasValidClassic = !!classicSeries && prog.nextEpisode < classicSeries.episodes.length

  if (!hasValidDynamic && !hasValidClassic) {
    startNextSeries(prog.finishedSeriesIds ?? [])
    prog = wn.serialDrama!
  }

  const epIdx = prog.nextEpisode

  // 軌道 A：動態隨機跨期連續劇
  if (prog.dynamicEpisodes && prog.dynamicEpisodes.length > 0 && epIdx < prog.dynamicEpisodes.length) {
    const totalEps = prog.dynamicEpisodes.length
    const ep = prog.dynamicEpisodes[epIdx]!
    const isFinale = epIdx >= totalEps - 1
    const seriesId = prog.seriesId
    const seriesTitle = prog.dynamicTitle || '大陸奇聞連載'
    const townId = prog.townId
    const loc = findLocation(townId)

    if (isFinale) {
      const finished = [...new Set([...(prog.finishedSeriesIds ?? []), seriesId])]
      startNextSeries(finished)
    } else {
      prog.nextEpisode = epIdx + 1
    }

    const r = clampBubble(ep.rumor, 16)
    rumorsGeneral.push(r)
    addLocBubble(rumorsByLoc, townId, r)

    return {
      id: `p4-drama-${issueNo}-${seriesId}-ep${epIdx + 1}`,
      page: 4,
      section: 'serial_drama',
      tag: isFinale ? '連載完結' : '月報連載',
      headline: `《${seriesTitle}》${ep.title}`,
      subhead: isFinale ? '本期迎來荒唐大結局，下月將啟全新劇組新篇！' : `第 ${epIdx + 1}／${totalEps} 回・欲知後事，下月再見分曉`,
      body: ep.body,
      locationId: loc?.id ?? townId,
      locationName: loc?.name ?? '埃隆迪亞',
    }
  }

  // 軌道 B：經典連載彩蛋
  const series = SERIAL_DRAMAS.find((s) => s.id === prog.seriesId)
  if (!series || epIdx >= series.episodes.length) return null

  const ep = series.episodes[epIdx]!
  const isFinale = epIdx >= series.episodes.length - 1
  const loc = findLocation(series.defaultTownId)

  if (isFinale) {
    const finished = [...new Set([...(prog.finishedSeriesIds ?? []), series.id])]
    startNextSeries(finished)
  } else {
    prog.nextEpisode = epIdx + 1
  }

  const r = clampBubble(ep.rumor, 16)
  rumorsGeneral.push(r)
  addLocBubble(rumorsByLoc, series.defaultTownId, r)

  return {
    id: `p4-drama-${issueNo}-${series.id}-ep${ep.epNo}`,
    page: 4,
    section: 'serial_drama',
    tag: isFinale ? '連載完結' : '月報連載',
    headline: `《${series.seriesTitle}》${ep.title}`,
    subhead: isFinale ? '本期迎來荒唐大結局，下月將啟新篇！' : `第 ${ep.epNo}／${series.episodes.length} 回・欲知後事，下月再見分曉`,
    body: ep.body,
    locationId: loc?.id ?? series.defaultTownId,
    locationName: loc?.name ?? series.defaultTownName,
  }
}

// ---- 預烘焙 promptDigest（≤120 字）與街邊議論氣泡池 ----

function buildPromptDigest(dateLabel: string, articles: NewspaperArticle[]): string {
  const parts: string[] = [`【${dateLabel}白鸛月報】`]
  const headline = articles.find((a) => a.section === 'front_headline')
  if (headline) parts.push(`頭條：${headline.headline.slice(0, 26)}。`)
  const pin = articles.find((a) => a.binding?.kind === 'market_opportunity' && a.binding.pinId)
  if (pin && pin.locationName) {
    parts.push(`商情：${pin.locationName}${pin.binding?.kind === 'market_opportunity' && pin.binding.tradeCategory ? tradeCategoryName(pin.binding.tradeCategory) : '貨品'}${pctText(pin.binding?.kind === 'market_opportunity' ? pin.binding.mult : 1.35)}。`)
  }
  const spotlight = articles.find((a) => a.section === 'player_spotlight')
  if (spotlight) parts.push(`焦點：${spotlight.headline.slice(0, 22)}。`)
  const drama = articles.find((a) => a.section === 'serial_drama')
  if (drama) parts.push(`趣聞：${drama.headline.slice(0, 22)}。`)

  const joined = parts.join('')
  return joined.length <= 120 ? joined : `${joined.slice(0, 117)}...`
}

function finalizeRumorBubbles(
  rawGeneral: string[],
  rawChat: string[],
  byLocation: Record<string, string[]>,
  season: WorldEventSeason,
): NewspaperIssue['rumorBubbles'] {
  const dedup = (arr: string[]) => [...new Set(arr.map((s) => clampBubble(s, 16)).filter((s) => s.length >= 6))]
  const general = dedup(rawGeneral)
  const chat = dedup(rawChat)

  const fallbackGeneral = [
    `這期《白鸛月報》你看過沒？`,
    `${SEASON_META[season].monthName}商路消息真不少`,
    `公會紅榜這個月給得真闊氣`,
    `聽說副刊連載這回超好笑`,
    `城裡物價又開始上下翻騰了`,
    `報童剛送來最新一期月報`,
  ]
  const fallbackChat = [
    `剛看報紙，好幾個城在大收貨`,
    `最近江湖上的瓜一波接一波`,
    `聽說郊外冒出不少新秘境傳聞`,
    `報上寫的荒唐事比酒館段子還絕`,
    `你要是有空，快去公會看看紅榜`,
  ]

  for (const s of fallbackGeneral) {
    if (general.length >= 7) break
    if (!general.includes(s)) general.push(s)
  }
  for (const s of fallbackChat) {
    if (chat.length >= 6) break
    if (!chat.includes(s)) chat.push(s)
  }

  return {
    general: general.slice(0, 8),
    chat: chat.slice(0, 6),
    ...(Object.keys(byLocation).length ? { byLocation } : {}),
  }
}

// ---- 主出版函式 ----

/**
 * 出版指定絕對月份（Math.floor((day - 1) / 30)）的《白鸛月報》完整四版，
 * 並同步將紅榜懸賞、活人 NPC 委託與特約高價收購令寫入遊戲世界真實實體（100% 虛實咬合）。
 */
export function publishMonthlyNewspaper(
  state: GameState,
  absMonth: number,
  rng: Rng,
): NewspaperIssue {
  const wn = ensureWorldNewsState(state)

  // 若當月已出刊，直接返回既有報紙（冪等保護）
  const existing = wn.issues.find((i) => i.absMonth === absMonth)
  if (existing) return existing

  const startDay = absMonth * DAYS_PER_MONTH + 1
  const endDay = startDay + DAYS_PER_MONTH - 1
  const publishedDay = Math.max(startDay, state.time.day)
  const cal = resolveCalendar(publishedDay, state.flags?.seasonOverride, yearLengthOf(state))
  const season: WorldEventSeason = cal.season

  // 清理已過期的特約收購令
  wn.activeMarketPins = wn.activeMarketPins.filter((p) => p.endDay >= publishedDay)

  const issueNo = wn.issues.reduce((max, i) => Math.max(max, i.issueNo), 0) + 1
  const id = `stork-${String(issueNo).padStart(4, '0')}`
  const dateLabel = `第 ${cal.year} 年 ${cal.month} 月・${cal.monthName}`

  const totalStress = wn.activeEvents.filter((e) => !e.resolved).reduce((s, e) => s + e.stress, 0)
  const moodPool = totalStress >= 4 ? MOOD_TAGS.crisis : totalStress >= 2 ? MOOD_TAGS.tense : MOOD_TAGS.calm
  const moodTag = rng.pick(moodPool)
  const weatherNote = rng.pick(WEATHER_NOTES_BY_SEASON[season])

  const rumorsGeneral: string[] = []
  const rumorsChat: string[] = []
  const rumorsByLoc: Record<string, string[]> = {}

  const p1 = buildPage1Articles(state, wn, absMonth, issueNo, season, dateLabel, rumorsGeneral, rumorsByLoc)
  const p2 = buildPage2Articles(state, wn, issueNo, publishedDay, endDay, season, rng, rumorsGeneral, rumorsChat, rumorsByLoc)
  const p3 = buildPage3Articles(state, wn, issueNo, publishedDay, endDay, rng, rumorsGeneral, rumorsChat, rumorsByLoc)
  const p4 = buildPage4Articles(state, wn, absMonth, issueNo, publishedDay, season, rng, rumorsGeneral, rumorsChat, rumorsByLoc)

  const articles: NewspaperArticle[] = [...p1, ...p2, ...p3, ...p4]
  const promptDigest = buildPromptDigest(dateLabel, articles)
  const rumorBubbles = finalizeRumorBubbles(rumorsGeneral, rumorsChat, rumorsByLoc, season)

  const issue: NewspaperIssue = {
    id,
    issueNo,
    absMonth,
    publishedDay,
    dateLabel,
    season,
    moodTag,
    weatherNote,
    articles,
    promptDigest,
    rumorBubbles,
    read: false,
    polishStatus: 'offline',
  }

  wn.issues.push(issue)
  if (wn.issues.length > MAX_STORED_ISSUES) {
    wn.issues = wn.issues.slice(wn.issues.length - MAX_STORED_ISSUES)
  }
  wn.unnotifiedIssueId = issue.id

  return issue
}

/**
 * 供舊存檔首次打開報攤／報紙介面時懶初始化當期創刊號：
 * 嚴格不 import state.ts，直接以 state.rngState 建立 Rng 並回寫。
 */
export function ensureCurrentNewspaperIssue(state: GameState): NewspaperIssue {
  const wn = ensureWorldNewsState(state)
  const absMonth = Math.floor((Math.max(1, state.time.day) - 1) / DAYS_PER_MONTH)
  const found = wn.issues.find((i) => i.absMonth === absMonth)
  if (found) return found
  const rng = new Rng(state.rngState)
  const issue = publishMonthlyNewspaper(state, absMonth, rng)
  state.rngState = rng.state
  return issue
}

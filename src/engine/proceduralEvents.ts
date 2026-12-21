// 程序化多維組合大事件合成器（Layer 1.5：嚴禁 import state.ts / newspaper.ts / worldEvents.ts，零循環依賴）
// 透過「六維合理性約束器 × 實時真實地理／商品／怪物資料 × 多維積木動態拼裝」生成全大陸獨一無二的月度大事件。

import { MONTHLY_EVENT_BY_ID } from '../data/world/monthlyEvents'
import { DAYS_PER_MONTH } from './calendar'
import {
  dungeonEncounters,
  enemies,
  findLocation,
  geography,
  regionById,
  wildEncounters,
  type EnemyDef,
  type Location,
  type Region,
  type Route,
  listReputationFactions,
} from './data'
import { TRADE_CATEGORIES, marketRules, tradeCategoryName, type TradeCategory } from './market'
import type { Rng } from './rng'
import { locationOpen } from './storyFlags'
import type { GameState } from './types'
import { canonicalRouteKey } from './worldModifiers'
import type {
  EventWorldModifier,
  WorldEventCategory,
  WorldEventSeason,
  WorldEventStage,
  WorldEventTier,
  WorldMajorEvent,
  WorldNewsState,
} from './worldNewsTypes'

export const PROCEDURAL_CORE_COOLDOWN_PREFIX = 'proc_core:'
const WORLD_STRESS_BUDGET = 6

const TIER_STRESS: Record<WorldEventTier, number> = {
  common: 1,
  unexpected: 2,
  black_swan: 4,
}

const SEASON_LABEL: Record<WorldEventSeason, string> = {
  spring: '春季',
  summer: '盛夏',
  autumn: '秋令',
  winter: '寒冬',
}

type StateWithWorldNews = GameState & { worldNews?: WorldNewsState }

// ============================================================================
// 通用數值與字串安全工具
// ============================================================================

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function signedPct(mult: number): string {
  const p = Math.round((mult - 1) * 100)
  return `${p >= 0 ? '+' : '-'}${Math.abs(p)}%`
}

function pickFrom<T>(rng: Rng, list: readonly T[]): T {
  return list[rng.int(0, list.length - 1)]!
}

function rollFloat(rng: Rng, lo: number, hi: number): number {
  return round2(lo + rng.next() * (hi - lo))
}

/** 嚴格保證事實摘要 ≤ 50 字且結尾自然 */
function clampFactSummary(raw: string): string {
  const clean = raw.replace(/\s+/g, '').trim()
  if (clean.length <= 50) return clean
  const slice = clean.slice(0, 49)
  const cut = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('，'), slice.lastIndexOf('；'))
  if (cut >= 32) {
    const head = slice.slice(0, cut)
    return head.endsWith('。') ? head : `${head}。`
  }
  return `${slice}。`
}

/** 嚴格保證街邊 NPC 議論氣泡為 6~16 字 */
function normalizeBubble(raw: string): string | null {
  const clean = raw.replace(/[「」『』【】\s]+/g, '').trim()
  if (clean.length < 6) return null
  if (clean.length <= 16) return clean
  const trimmed = clean.slice(0, 16).replace(/[，、；：]+$/, '')
  return trimmed.length >= 6 ? trimmed : clean.slice(0, 16)
}

function buildBubbles(raws: readonly string[], fallbackPlace: string): string[] {
  const out: string[] = []
  for (const r of raws) {
    const norm = normalizeBubble(r)
    if (norm && !out.includes(norm)) out.push(norm)
    if (out.length >= 4) break
  }
  const fallbacks = [
    `${fallbackPlace}最近風聲可不小`,
    `聽說${fallbackPlace}那邊出了大事`,
    `${fallbackPlace}的行情這月變化真大`,
  ]
  for (const fb of fallbacks) {
    if (out.length >= 3) break
    const norm = normalizeBubble(fb)
    if (norm && !out.includes(norm)) out.push(norm)
  }
  return out
}

/** 提取程序化事件的事件核 ID（供冷卻系統使用） */
export function extractProceduralCoreId(templateId: string): string | undefined {
  if (!templateId.startsWith('proc:')) return undefined
  const parts = templateId.split(':')
  return parts[1] || undefined
}

/** 判斷一則大事件是否屬於該大區的「負面／動盪事件」（同時相容手工模板與程序化／AI 事件） */
export function isNegativeWorldEvent(ev: WorldMajorEvent): boolean {
  const tpl = MONTHLY_EVENT_BY_ID[ev.templateId]
  if (tpl) return Boolean(tpl.constraints.negative)
  if (ev.templateId.includes(':neg:')) return true
  if (ev.templateId.includes(':pos:')) return false
  if (ev.tier === 'black_swan' || ev.category === 'war' || ev.category === 'disaster') return true
  return ev.modifiers.some(
    (m) =>
      (m.kind === 'travel_danger' && m.value > 0) ||
      (m.kind === 'encounter_rate' && m.value > 1.08) ||
      (m.kind === 'route_days_delta' && m.value > 0) ||
      (m.kind === 'alert_mod' && m.value > 0) ||
      (m.kind === 'dungeon_state' &&
        (m.subKey === 'collapsed' || m.subKey === 'quarantine' || m.subKey === 'surge')),
  )
}

function factionNameOf(factionId: string | null | undefined): string {
  if (!factionId) return '當地自治商盟'
  return geography.factions.find((f) => f.id === factionId)?.name ?? factionId
}

// ============================================================================
// 動態埃隆迪亞原創組織／商行／傭兵團名積木（絕不與官方大勢力重名）
// ============================================================================

const ORG_PREFIXES = [
  '金鳶', '赤鐵', '白羽', '青潮', '霜牙', '星紋', '蒼鱗', '琥珀',
  '風笛', '黑曜', '銀鐘', '沉香', '暮鴉', '晨錨', '碧藤', '赤輪',
] as const

const ORG_SUFFIXES: Record<'merchant' | 'merc' | 'arcane' | 'fleet' | 'clique', readonly string[]> = {
  merchant: ['商行', '行會', '貨棧聯盟', '錢莊', '駝隊', '馬幫'],
  merc: ['傭兵團', '劍旅', '巡獵團', '護衛營', '鐵衛隊', '先遣團'],
  arcane: ['秘術社', '觀星會', '符文坊', '煉金閣', '地脈學會', '靈藥齋'],
  fleet: ['海運社', '船幫', '帆商會', '引水行', '遠航隊', '護航艦隊'],
  clique: ['世家聯席', '長老派', '稅務監院', '邊防派', '議事同盟', '城防督辦'],
}

function makeOrgName(rng: Rng, kind: keyof typeof ORG_SUFFIXES): string {
  return `${pickFrom(rng, ORG_PREFIXES)}${pickFrom(rng, ORG_SUFFIXES[kind])}`
}

// ============================================================================
// 真實地理拓撲、氣候特徵、商品與怪物實時快照（完全無主角偏置！）
// ============================================================================

interface StageCandidate {
  locA: Location
  region: Region
  neighborLocs: Location[]
  landRoutes: { route: Route; peer: Location; key: string }[]
  seaRoutes: { route: Route; peer: Location; key: string }[]
  dungeons: Location[]
  factionId: string
  factionName: string
  rivalFactionId: string
  rivalFactionName: string
  isCoastal: boolean
  isPolar: boolean
  isColdSteppe: boolean
  isColdCapable: boolean
  isVolcanic: boolean
  isDesert: boolean
  isWetRiver: boolean
  isForest: boolean
}

function isEligibleRealLocation(state: GameState, loc: Location): boolean {
  if (loc.park) return false
  if (loc.id === 'novice_village') return false
  return locationOpen(state, loc.id)
}

function buildStagePool(state: GameState): StageCandidate[] {
  const openLocs = geography.locations.filter((l) => isEligibleRealLocation(state, l))
  const openById = new Map(openLocs.map((l) => [l.id, l]))
  const settlements = openLocs.filter((l) => l.type !== 'dungeon')
  const dungeonsByRegion = new Map<string, Location[]>()
  for (const loc of openLocs) {
    if (loc.type === 'dungeon') {
      const arr = dungeonsByRegion.get(loc.region) ?? []
      arr.push(loc)
      dungeonsByRegion.set(loc.region, arr)
    }
  }

  const openRoutes = geography.routes.filter((r) => openById.has(r.a) && openById.has(r.b))

  const out: StageCandidate[] = []
  for (const locA of settlements) {
    const region = regionById(locA.region)
    if (!region) continue

    const climate = region.climate ?? ''
    const landRoutes: { route: Route; peer: Location; key: string }[] = []
    const seaRoutes: { route: Route; peer: Location; key: string }[] = []
    const neighborLocs: Location[] = []
    const directDungeons: Location[] = []

    for (const r of openRoutes) {
      if (r.a !== locA.id && r.b !== locA.id) continue
      const peerId = r.a === locA.id ? r.b : r.a
      const peer = openById.get(peerId)
      if (!peer) continue
      if (peer.type === 'dungeon') {
        directDungeons.push(peer)
        continue
      }
      if (!neighborLocs.some((n) => n.id === peer.id)) neighborLocs.push(peer)
      const key = canonicalRouteKey(locA.id, peer.id)
      if (r.mode === 'sea' || r.mode === 'dive') {
        seaRoutes.push({ route: r, peer, key })
      } else if (r.mode === 'road' || r.mode === 'trail' || r.mode === 'wild') {
        landRoutes.push({ route: r, peer, key })
      }
    }

    // 若無直連鄰城，則以同大區其他已開放城邦補位
    if (!neighborLocs.length) {
      for (const other of settlements) {
        if (other.id !== locA.id && other.region === locA.region) neighborLocs.push(other)
      }
    }

    const regionDungeons = dungeonsByRegion.get(locA.region) ?? []
    const dungeons = directDungeons.length ? directDungeons : regionDungeons

    const isCoastal =
      locA.type === 'port' ||
      locA.region === 'east_sea' ||
      Boolean(locA.trade_tags?.includes('port')) ||
      seaRoutes.length > 0
    const isPolar = climate.includes('終年積雪') || climate.includes('嚴寒')
    const isColdSteppe = !isPolar && climate.includes('寒冷')
    const isVolcanic = climate.includes('硫磺') || climate.includes('岩漿') || climate.includes('灰燼')
    const isDesert = climate.includes('沙漠') || climate.includes('戈壁')
    const isColdCapable = isPolar || isColdSteppe || climate.includes('下雪') || locA.region === 'central' || locA.region === 'forest'
    const isWetRiver =
      !isVolcanic &&
      !isDesert &&
      !isPolar &&
      (climate.includes('河流') ||
        climate.includes('運河') ||
        climate.includes('濕潤') ||
        climate.includes('常綠') ||
        climate.includes('溫和') ||
        locA.region === 'central' ||
        locA.region === 'yanhua_south' ||
        locA.region === 'forest')
    const isForest = locA.region === 'forest' || Boolean(locA.trade_tags?.includes('forestry'))

    const factionId = locA.faction || region.dominant || 'guild'
    const factionName = factionNameOf(factionId)

    // 尋找真實的鄰接／對應勢力
    const diffPeer = neighborLocs.find((n) => (n.faction || regionById(n.region)?.dominant) && (n.faction || regionById(n.region)?.dominant) !== factionId)
    let rivalFactionId = diffPeer?.faction || (diffPeer ? regionById(diffPeer.region)?.dominant : undefined)
    if (!rivalFactionId || rivalFactionId === factionId) {
      const otherFactions = listReputationFactions().filter((f) => f.id !== factionId && f.id !== 'guild')
      rivalFactionId = otherFactions[0]?.id ?? 'guild'
    }

    out.push({
      locA,
      region,
      neighborLocs,
      landRoutes,
      seaRoutes,
      dungeons,
      factionId,
      factionName,
      rivalFactionId,
      rivalFactionName: factionNameOf(rivalFactionId),
      isCoastal,
      isPolar,
      isColdSteppe,
      isColdCapable,
      isVolcanic,
      isDesert,
      isWetRiver,
      isForest,
    })
  }

  return out
}

interface CommodityPair {
  primary: TradeCategory
  primaryName: string
  secondary: TradeCategory
  secondaryName: string
  surplus: TradeCategory
  surplusName: string
}

function pickCommoditiesForStage(
  stage: StageCandidate,
  rng: Rng,
  preferredDemand: readonly TradeCategory[],
  preferredSurplus?: readonly TradeCategory[],
): CommodityPair {
  const tags = stage.locA.trade_tags ?? []
  const produced: TradeCategory[] = []
  const needed: TradeCategory[] = []

  for (const tagId of tags) {
    const def = marketRules.tags[tagId]
    if (!def) continue
    for (const [cat, mult] of Object.entries(def.mult) as [TradeCategory, number][]) {
      if (mult < 1 && !produced.includes(cat)) produced.push(cat)
      if (mult > 1 && !needed.includes(cat)) needed.push(cat)
    }
  }

  const validDemand = preferredDemand.filter((c) => c in marketRules.categories)
  const demandPool = [
    ...validDemand.filter((c) => needed.includes(c)),
    ...validDemand,
    ...needed,
  ]
  const primary: TradeCategory = demandPool.length ? pickFrom(rng, demandPool) : pickFrom(rng, TRADE_CATEGORIES)

  const secondaryPool = [...validDemand, ...TRADE_CATEGORIES].filter((c) => c !== primary)
  const secondary: TradeCategory = pickFrom(rng, secondaryPool.slice(0, Math.max(3, validDemand.length)))

  const surplusBase = [
    ...(preferredSurplus ?? []).filter((c) => c in marketRules.categories && c !== primary),
    ...produced.filter((c) => c !== primary),
    ...TRADE_CATEGORIES.filter((c) => c !== primary && c !== secondary),
  ]
  const surplus: TradeCategory = surplusBase.length ? pickFrom(rng, surplusBase.slice(0, 6)) : secondary

  return {
    primary,
    primaryName: tradeCategoryName(primary),
    secondary,
    secondaryName: tradeCategoryName(secondary),
    surplus,
    surplusName: tradeCategoryName(surplus),
  }
}

interface RealMonsterPick {
  id: string
  name: string
  bossName: string
}

function pickRealMonsterForStage(stage: StageCandidate, dungeon: Location | undefined, rng: Rng): RealMonsterPick {
  const ids = new Set<string>()
  const bossIds = new Set<string>()

  if (dungeon && dungeonEncounters[dungeon.id]) {
    const tbl = dungeonEncounters[dungeon.id]!
    for (const group of [...(tbl.outskirts ?? []), ...(tbl.shallow ?? []), ...(tbl.middle ?? []), ...(tbl.deep ?? [])]) {
      for (const [id] of group) ids.add(id)
    }
    for (const [id] of tbl.boss ?? []) bossIds.add(id)
    for (const grp of Object.values(tbl.bosses ?? {})) {
      for (const [id] of grp ?? []) bossIds.add(id)
    }
  }

  for (const group of wildEncounters(stage.region.id)) {
    for (const [id] of group) ids.add(id)
  }

  const validEnemy = (id: string): EnemyDef | undefined => {
    if (id.startsWith('park_')) return undefined
    const def = enemies[id]
    if (!def || !def.name) return undefined
    return def
  }

  const normalPool = [...ids].map(validEnemy).filter((e): e is EnemyDef => Boolean(e))
  const bossPool = [...bossIds].map(validEnemy).filter((e): e is EnemyDef => Boolean(e))

  const chosen = normalPool.length ? pickFrom(rng, normalPool) : Object.values(enemies)[0]
  const chosenBoss = bossPool.length ? pickFrom(rng, bossPool) : chosen

  return {
    id: chosen?.id ?? 'wolf',
    name: chosen?.name ?? '荒野魔狼',
    bossName: chosenBoss?.name ?? (chosen?.name ? `巨型${chosen.name}` : '異化魔物首領'),
  }
}

// ============================================================================
// 數值修正建構與跨階段演化器（嚴格鉗制安全區間、永不死鎖主線通道）
// ============================================================================

function tierMultUp(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rollFloat(rng, 1.15, 1.3)
  if (tier === 'unexpected') return rollFloat(rng, 1.3, 1.48)
  return rollFloat(rng, 1.45, 1.62)
}

function tierMultDown(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rollFloat(rng, 0.72, 0.85)
  if (tier === 'unexpected') return rollFloat(rng, 0.58, 0.72)
  return rollFloat(rng, 0.55, 0.65)
}

function tierQuestMult(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rollFloat(rng, 1.15, 1.28)
  if (tier === 'unexpected') return rollFloat(rng, 1.28, 1.45)
  return rollFloat(rng, 1.45, 1.62)
}

function tierEncounterUp(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rollFloat(rng, 1.18, 1.3)
  if (tier === 'unexpected') return rollFloat(rng, 1.32, 1.48)
  return rollFloat(rng, 1.48, 1.65)
}

function tierDanger(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rng.int(1, 2)
  if (tier === 'unexpected') return rng.int(2, 3)
  return rng.int(3, 4)
}

function tierDungeonDrop(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rollFloat(rng, 1.2, 1.32)
  if (tier === 'unexpected') return rollFloat(rng, 1.35, 1.52)
  return rollFloat(rng, 1.55, 1.75)
}

function tierDaysDelta(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return 1
  if (tier === 'unexpected') return rng.int(1, 2)
  return 2
}

function tierFareUp(tier: WorldEventTier, rng: Rng): number {
  if (tier === 'common') return rollFloat(rng, 1.15, 1.28)
  if (tier === 'unexpected') return rollFloat(rng, 1.28, 1.45)
  return rollFloat(rng, 1.42, 1.58)
}

function refreshBadgeValue(badge: string, newVal: number, kind: EventWorldModifier['kind']): string {
  if (kind === 'travel_danger' || kind === 'alert_mod') {
    const sign = newVal >= 0 ? `+${Math.round(newVal)}` : `${Math.round(newVal)}`
    return badge.replace(/[+-−]\d+/, sign)
  }
  if (kind === 'route_days_delta') {
    return badge.replace(/[+-−]\d+\s*天/, `+${Math.round(newVal)} 天`)
  }
  const pct = signedPct(newVal)
  return badge.replace(/[+-−]\d+%/, pct)
}

/**
 * 動態演化程序化大事件在 Stage 2（發酵高潮）與 Stage 3（餘波收束）的世界規則修正：
 * - Stage 2 適度升溫並嚴格鉗制於安全上限；
 * - Stage 3 釋放嚴苛路障／警戒，僅保留溫和餘波價差或善後懸賞，永不死鎖任何通道。
 */
export function evolveProceduralModifiers(
  ev: WorldMajorEvent,
  nextStage: WorldEventStage,
): EventWorldModifier[] {
  if (nextStage === 1) return ev.modifiers.map((m) => ({ ...m }))

  if (nextStage === 2) {
    return ev.modifiers.map((m) => {
      const next = { ...m }
      if (m.kind === 'price_mult') {
        const delta = m.value >= 1 ? Math.min(0.12, (m.value - 1) * 0.28 + 0.04) : -Math.min(0.1, (1 - m.value) * 0.25 + 0.03)
        next.value = round2(clamp(m.value + delta, 0.52, 1.75))
      } else if (m.kind === 'quest_reward_mult') {
        next.value = round2(clamp(m.value + 0.1, 1.05, 1.72))
      } else if (m.kind === 'encounter_rate') {
        next.value = round2(m.value >= 1 ? clamp(m.value + 0.1, 1.05, 1.85) : clamp(m.value - 0.05, 0.65, 0.95))
      } else if (m.kind === 'travel_danger') {
        next.value = Math.round(clamp(m.value + 1, -2, 4))
      } else if (m.kind === 'route_fare_mult') {
        next.value = round2(clamp(m.value + 0.08, 0.7, 1.7))
      } else if (m.kind === 'route_days_delta') {
        next.value = Math.round(clamp(m.value + (ev.tier === 'common' ? 0 : 1), 0, 2))
      } else if (m.kind === 'alert_mod') {
        next.value = Math.round(clamp(m.value + 1, -1, 2))
      } else if (m.kind === 'dungeon_state') {
        next.value = round2(clamp(m.value + 0.12, 1.15, 1.85))
      }
      next.badgeText = refreshBadgeValue(m.badgeText, next.value, m.kind)
      return next
    })
  }

  // Stage 3：餘波收束（卸下道路封鎖／高危／警戒，留下回補價差與溫和善後賞金）
  const stage3: EventWorldModifier[] = []
  for (const m of ev.modifiers) {
    if (m.kind === 'price_mult') {
      const softened =
        m.value > 1.15
          ? round2(clamp(0.88 + (m.value > 1.45 ? -0.04 : 0), 0.82, 0.94))
          : m.value < 0.9
            ? round2(clamp(0.92, 0.88, 0.95))
            : round2(clamp(m.value, 0.9, 1.1))
      const locLabel = m.scope === 'global'
        ? '全大陸'
        : m.scope === 'region'
          ? (regionById(m.targetId ?? '')?.name ?? '當地大區')
          : (findLocation(m.targetId ?? '')?.name ?? '當地')
      const catLabel = m.subKey ? tradeCategoryName(m.subKey) : '物資'
      stage3.push({
        ...m,
        id: `${m.id}_s3`,
        value: softened,
        badgeText: `${locLabel}${catLabel}餘波回穩 ${signedPct(softened)}`,
      })
      if (stage3.length >= 2) break
    } else if (m.kind === 'quest_reward_mult') {
      const bonus = ev.tier === 'black_swan' ? 1.15 : 1.1
      stage3.push({
        ...m,
        id: `${m.id}_s3`,
        value: bonus,
        badgeText: `${findLocation(m.targetId ?? '')?.name ?? regionById(m.targetId ?? '')?.name ?? '當地'}善後委託 ${signedPct(bonus)}`,
      })
    } else if (m.kind === 'route_fare_mult' && m.value > 1.15) {
      stage3.push({
        ...m,
        id: `${m.id}_s3`,
        value: 0.92,
        badgeText: '航商復常優惠 -8%',
      })
    }
  }

  if (!stage3.length) {
    const locId = ev.locationIds[0]
    stage3.push({
      id: `${ev.uid}_s3_cleanup`,
      kind: 'quest_reward_mult',
      scope: locId ? 'location' : 'region',
      targetId: locId ?? ev.regionId,
      value: 1.1,
      badgeText: `${findLocation(locId ?? '')?.name ?? regionById(ev.regionId)?.name ?? '當地'}善後委託 +10%`,
    })
  }
  return stage3.slice(0, 3)
}

/** 依動態事件為熟人生成貼合情境的劫後餘生近況句 */
export function buildProceduralSurvivorLine(ev: WorldMajorEvent, place: string): string {
  switch (ev.category) {
    case 'war':
      return `在${place}恰逢「${ev.title}」的軍情戒備，靠著機敏繞開巡邏盤查平安脫身，順道打聽了不少前線風聲。`
    case 'disaster':
      return `於${place}親歷「${ev.title}」的天候異變，躲在商棧地窖熬過風頭後安然無恙，還幫鄰舍搶救了幾箱物資。`
    case 'mana_anomaly':
      return `在${place}目睹「${ev.title}」的魔力奇景，雖衣角沾滿微光塵屑卻毫髮無傷，直呼大開眼界。`
    case 'trade':
      return `趁著${place}「${ev.title}」行情翻湧時小做了一筆買賣，沒吃虧反倒多掙出幾頓酒錢。`
    case 'adventurer':
      return `在${place}捲入「${ev.title}」的冒險熱潮，雖灰頭土臉卻全身而退，正在酒館裡眉飛色舞地吹噓經過。`
    case 'politics':
      return `在${place}見證「${ev.title}」引發的政局風聲，謹言慎行未受牽連，如今安穩照常度日。`
  }
}

// ============================================================================
// 多維事件核藍圖定義（6 大題材 × 3 層級 × 32 種核心骨架，100% 埃隆迪亞原創）
// ============================================================================

interface CoreContext {
  state: GameState
  stage: StageCandidate
  locA: Location
  locB: Location | undefined
  route: { route: Route; peer: Location; key: string } | undefined
  dungeon: Location | undefined
  tier: WorldEventTier
  absMonth: number
  season: WorldEventSeason
  rng: Rng
  uidBase: string
}

interface CoreDraft {
  locationIds: string[]
  routeKeys?: string[]
  factionIds: string[]
  modifiers: EventWorldModifier[]
  stageScripts: Record<
    WorldEventStage,
    {
      title: string
      factSummary: string
      articleBody: string
      rumorBubbles: string[]
    }
  >
  resolutionScripts: Record<'player' | 'npc_heroes' | 'faction' | 'natural', string>
}

interface ProceduralEventCore {
  id: string
  category: WorldEventCategory
  tiers: readonly WorldEventTier[]
  negative: boolean
  cooldownMonths: number
  weight: number
  allowSeasons?: readonly WorldEventSeason[]
  forbidSeasons?: readonly WorldEventSeason[]
  requireCoastal?: boolean
  forbidCoastalOnly?: boolean
  requireDungeon?: boolean
  requireLandRoute?: boolean
  requireWetRiver?: boolean
  requireVolcanic?: boolean
  requireDesert?: boolean
  requireCold?: boolean
  /** 嚴格夏季極寒校驗：盛夏僅允許終年積雪極寒區；春秋僅允許極寒／寒原區（絕不在溫帶非冬生暴雪） */
  polarOnlyInSummer?: boolean
  requireForest?: boolean
  forbidDesertVolcanic?: boolean
  build: (ctx: CoreContext) => CoreDraft
}

function makeTitlePrefix(tier: WorldEventTier, stage: WorldEventStage): string {
  if (tier !== 'black_swan') return ''
  if (stage === 1) return '【黑天鵝】'
  if (stage === 2) return '【黑天鵝高潮】'
  return '【黑天鵝餘波】'
}

function makeStageScripts(
  tier: WorldEventTier,
  placeLabel: string,
  s1: { title: string; fact: string; body: string; bubbles: string[] },
  s2: { title: string; fact: string; body: string; bubbles: string[] },
  s3: { title: string; fact: string; body: string; bubbles: string[] },
): CoreDraft['stageScripts'] {
  return {
    1: {
      title: `${makeTitlePrefix(tier, 1)}${s1.title}`,
      factSummary: clampFactSummary(s1.fact),
      articleBody: s1.body,
      rumorBubbles: buildBubbles(s1.bubbles, placeLabel),
    },
    2: {
      title: `${makeTitlePrefix(tier, 2)}${s2.title}`,
      factSummary: clampFactSummary(s2.fact),
      articleBody: s2.body,
      rumorBubbles: buildBubbles(s2.bubbles, placeLabel),
    },
    3: {
      title: `${makeTitlePrefix(tier, 3)}${s3.title}`,
      factSummary: clampFactSummary(s3.fact),
      articleBody: s3.body,
      rumorBubbles: buildBubbles(s3.bubbles, placeLabel),
    },
  }
}

const PROCEDURAL_EVENT_CORES: readonly ProceduralEventCore[] = [
  // ==========================================================================
  // 一、戰事與邊境摩擦（war）
  // ==========================================================================
  {
    id: 'war_border_skirmish',
    category: 'war',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 10,
    requireLandRoute: true,
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const peerName = peer.name
      const org = makeOrgName(rng, 'merc')
      const trigger = pickFrom(rng, [
        '界碑重繪爭議擦槍走火',
        '越界追捕逃犯引發哨卡對峙',
        '商稅徵收權糾紛升級為武裝摩擦',
        '巡邊斥候在迷霧山隘誤判敵情',
        '邊境哨塔失火引燃雙方猜忌',
      ])
      const twist = pickFrom(rng, [
        `${org}受雇進駐前哨並加築拒馬`,
        `雙方增派輕騎沿${locA.name}至${peerName}官道反覆巡查`,
        '軍需官緊急徵購全城鐵料與箭矢以備不測',
        '鄰近商隊改道避鋒，令前沿哨鎮物資吃緊',
      ])
      const wMult = tierMultUp(tier, rng)
      const gMult = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const danger = tierDanger(tier, rng)
      const routeKey = route?.key ?? canonicalRouteKey(locA.id, peer.id)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_wpn`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'weapon',
          value: wMult,
          badgeText: `${locA.name}兵器軍備 ${signedPct(wMult)}`,
        },
        {
          id: `${uidBase}_grain`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'grain',
          value: gMult,
          badgeText: `${locA.name}軍糧徵調 ${signedPct(gMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: 'route',
          targetId: routeKey,
          value: danger,
          badgeText: `${locA.name}—${peerName}邊道戒備 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}公會護衛賞格 ${signedPct(qMult)}`,
        },
      ]

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: [routeKey],
        factionIds: [stage.factionId, stage.rivalFactionId],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}與${peerName}邊道爆摩擦，${stage.factionName}緊急徵備`,
            fact: `${locA.name}往${peerName}邊道因${trigger}起衝突，當地兵器糧食看漲、商旅警戒升高。`,
            body: `本月初，${stage.region.name}的${locA.name}至${peerName}一帶傳出緊張軍情。據稱因${trigger}，${stage.factionName}與${stage.rivalFactionName}的邊防哨隊在岔道發生短促交火，幸未釀成全面大戰。\n\n消息傳開後，${locA.name}軍需庫隨即高價收購兵器與乾糧，並委託冒險者公會協防商道。往返兩城的旅人須留意盤查與零星伏哨，但主幹道仍維持正常通行。`,
            bubbles: [
              `${locA.name}邊道又起摩擦了`,
              `${locA.name}的兵器跟乾糧全漲價`,
              `去${peerName}路上哨兵盯得可緊`,
              `聽說${org}正高薪招護衛呢`,
            ],
          },
          {
            title: `${locA.name}邊境對峙升溫，${org}奉調壓境戒備`,
            fact: `${locA.name}至${peerName}摩擦加劇，${org}進駐要衝，軍資價位與公會護衛懸賞同步攀頂。`,
            body: `邊境摩擦歷經一月仍未降溫，${twist}。${locA.name}城頭晝夜燃起警戒烽煙，往來${peerName}的商旅紛紛結隊僱請護衛，不敢單身涉險。\n\n雖然兩方主將均克制未越底線，市場卻已先行反應：${locA.name}的兵器、護具與糧秣溢價高企，冒險者公會更是把巡邏與押運懸賞調至近月新高。`,
            bubbles: [
              `${org}開進${locA.name}外圍了`,
              `現在去${locA.name}賣兵甲能賺一筆`,
              `${peerName}那邊的商隊全請了保鏢`,
            ],
          },
          {
            title: `${stage.factionName}簽署停火照會，${locA.name}邊道重歸安寧`,
            fact: `${locA.name}與${peerName}邊境對峙在調停下緩和，撤防後多餘軍資回流坊市。`,
            body: `經過多輪閉門斡旋，${stage.factionName}與${stage.rivalFactionName}終於互派使節簽下邊防降溫照會，各自撤回加派的巡哨與${org}前鋒。\n\n隨著商隊恢復日常班次，${locA.name}囤積的兵器與糧食陸續釋出平價拋售，公會僅保留少量善後巡檢委託。`,
            bubbles: [
              `${locA.name}邊境總算握手言和了`,
              `撤防後${locA.name}軍資便宜不少`,
              `往${peerName}的大道又能安心走了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `在你奔走護送商隊並協助消弭前線隱患後，${locA.name}與${peerName}邊道迅速重歸平靜。`,
          npc_heroes: `數支活躍於${stage.region.name}的資深冒險團聯手擊退趁火打劫的亂兵，穩住了邊境商路。`,
          faction: `${stage.factionName}與${stage.rivalFactionName}達成邊防巡界新約，雙方哨隊如期退回原防。`,
          natural: `連月對峙令雙方後勤吃重，在時令轉換前各自鳴金收兵，邊道逐步恢復通暢。`,
        },
      }
    },
  },

  {
    id: 'war_supply_convoy_ambush',
    category: 'war',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 10,
    requireLandRoute: true,
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const org = makeOrgName(rng, 'merchant')
      const monster = pickRealMonsterForStage(stage, ctx.dungeon, rng)
      const comm = pickCommoditiesForStage(stage, rng, ['armor', 'weapon', 'grain', 'herb'])
      const trigger = pickFrom(rng, [
        `流竄悍匪勾結${monster.name}伏擊輜重車隊`,
        `偽裝行商的劫道武裝在峽口連劫三批貨車`,
        `潰散傭兵盤踞舊驛站向過路商隊強索買路財`,
        `暗夜襲營燒毀${org}押運的軍需補給車`,
      ])
      const pMult = tierMultUp(tier, rng)
      const encMult = tierEncounterUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const routeKey = route?.key ?? canonicalRouteKey(locA.id, peer.id)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: [routeKey],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_enc`,
            kind: 'encounter_rate',
            scope: 'route',
            targetId: routeKey,
            value: encMult,
            badgeText: `${locA.name}—${peer.name}劫道遇敵 ${signedPct(encMult)}`,
          },
          {
            id: `${uidBase}_price`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: comm.primary,
            value: pMult,
            badgeText: `${locA.name}${comm.primaryName}斷供 ${signedPct(pMult)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}剿匪護商賞金 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}外道補給隊遇襲，${org}重金懸賞清道`,
            fact: `${locA.name}至${peer.name}商道因${trigger}受擾，${comm.primaryName}看漲、公會懸賞提升。`,
            body: `${stage.region.name}官道驚傳劫案！由${org}承運的一支大型補給車隊在${locA.name}通往${peer.name}的半途遭遇突襲，起因竟是${trigger}，十餘車貨物散落林野。\n\n受斷供恐慌影響，${locA.name}市面上的${comm.primaryName}迅速漲價，${stage.factionName}衛戍營已聯合冒險者公會掛出清剿懸賞，高薪徵召身手俐落的護商隊伍。`,
            bubbles: [
              `${locA.name}到${peer.name}官道鬧悍匪`,
              `${org}的貨車被搶得精光`,
              `${locA.name}的${comm.primaryName}突然好貴`,
              `公會正花大錢請人護送商隊`,
            ],
          },
          {
            title: `悍匪據險築寨截商，${locA.name}與${peer.name}聯手圍剿`,
            fact: `劫道武裝在${locA.name}—${peer.name}沿線擴張並驅使${monster.name}滋擾，護商賞金再創新高。`,
            body: `這股膽大包天的劫道匪幫不但未遁入深山，反而趁著風聲未歇在舊林道築起臨時木寨，甚至以血食誘來${monster.name}攪亂追兵視線。\n\n眼見${comm.primaryName}庫存見底，${locA.name}商會與${stage.factionName}緊急追加賞格，號召大陸各路冒險者聯手拔除匪巢、奪回失落貨箱。`,
            bubbles: [
              `劫匪連${monster.name}都引出來了`,
              `${locA.name}商會又把剿匪賞金加碼`,
              `走${peer.name}這條路千萬要結伴`,
            ],
          },
          {
            title: `${locA.name}沿道匪患肅清，追回貨箱低價拍售`,
            fact: `${locA.name}至${peer.name}劫匪據點已被掃蕩，追回的${comm.primaryName}回流市場平抑物價。`,
            body: `歷經月餘清剿，盤踞於${locA.name}與${peer.name}之間的匪寨終於被連根拔起，餘黨四散逃遁。${org}在清點追回的物資後，決定將部分略有磕碰的${comm.primaryName}折價釋放給市民，商道就此恢復往日暢通。`,
            bubbles: [
              `${locA.name}那幫劫匪總算被端了`,
              `商行正低價清倉追回的好貨`,
              `官道安全了，車隊又跑起來囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `在你果斷出手掃清沿道伏兵後，${org}的失物順利追回，${locA.name}商旅交口稱讚。`,
          npc_heroes: `數支常駐${stage.region.name}的冒險者小隊奇襲匪寨，將悍匪首領押送回${locA.name}受審。`,
          faction: `${stage.factionName}派出精銳騎巡封山清道，徹底清除了商道沿線的武裝威脅。`,
          natural: `隨著天候轉冷與補給斷絕，劫匪內訌瓦解，官道在經歷一番波折後重新暢行。`,
        },
      }
    },
  },

  {
    id: 'war_corsair_blockade',
    category: 'war',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 11,
    requireCoastal: true,
    build(ctx) {
      const { stage, locA, rng, tier, uidBase } = ctx
      const seaHop = stage.seaRoutes.length ? pickFrom(rng, stage.seaRoutes) : undefined
      const peer = seaHop?.peer ?? stage.neighborLocs[0] ?? locA
      const fleet = makeOrgName(rng, 'fleet')
      const comm = pickCommoditiesForStage(stage, rng, ['luxury', 'cloth', 'liquor', 'goods'])
      const trigger = pickFrom(rng, [
        '掛著黑鯊旗的遠洋海盜艦隊闖入外海航道',
        '失業私掠船團在暗礁帶截留商船索要保護費',
        '走私武裝快帆與港務巡船爆發砲戰',
        '海盜趁霧劫走滿載香料與絲匹的領航大船',
      ])
      const fareMult = tierFareUp(tier, rng)
      const pMult = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const danger = tierDanger(tier, rng)
      const routeKey = seaHop?.key

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_fare`,
          kind: 'route_fare_mult',
          scope: routeKey ? 'route' : 'location',
          targetId: routeKey ?? locA.id,
          value: fareMult,
          badgeText: `${locA.name}海運護航船資 ${signedPct(fareMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: routeKey ? 'route' : 'location',
          targetId: routeKey ?? locA.id,
          value: danger,
          badgeText: `${locA.name}外海海盜威脅 +${danger}`,
        },
        {
          id: `${uidBase}_price`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: comm.primary,
          value: pMult,
          badgeText: `${locA.name}${comm.primaryName}看漲 ${signedPct(pMult)}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}海上清剿懸賞 ${signedPct(qMult)}`,
        },
      ]

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: routeKey ? [routeKey] : undefined,
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}外海驚現海盜劫航，${fleet}急招海上護衛`,
            fact: `${locA.name}外海因${trigger}動盪，船資與${comm.primaryName}上漲、海港懸賞提升。`,
            body: `沿海碼頭連日警報頻傳！${locA.name}外海航道突現武裝快船出沒，據報因${trigger}，致使數艘往返${peer.name}的商船被迫降帆折返。\n\n受海面風險攀升影響，${fleet}與各家船東隨即上調船資以籌措水手護甲，${locA.name}市集的${comm.primaryName}應聲看漲，港務署亦開出高額海上清剿榜。`,
            bubbles: [
              `${locA.name}外海鬧海盜，船票貴了`,
              `海盜搶了${fleet}的遠洋貨船`,
              `${locA.name}的${comm.primaryName}快斷貨啦`,
              `敢出海剿匪的能領雙倍賞金`,
            ],
          },
          {
            title: `海盜快帆夜襲礁堡，${stage.factionName}調艦合圍${locA.name}航線`,
            fact: `海盜集團企圖勒索${locA.name}過港商船，${stage.factionName}集結戰船與冒險者展開海上圍剿。`,
            body: `猖狂的海盜船幫竟在外海無人礁島設起瞭望哨，專挑落單客貨船勒索過路銀，令${locA.name}與${peer.name}之間的航運成本攀上高峰。\n\n忍無可忍的${stage.factionName}已調集武裝戰艦會同${fleet}發起合圍，港口冒險者公會同步加碼懸賞，廣邀擅長水戰與登船作戰的猛士參戰。`,
            bubbles: [
              `${stage.factionName}派戰船去剿海盜了`,
              `${locA.name}碼頭全是招水手護衛的`,
              `趁這時候帶${comm.primaryName}進港肯定大賺`,
            ],
          },
          {
            title: `${locA.name}外海賊船潰散，商港降費歡慶通航`,
            fact: `外海海盜艦隊在合圍下潰逃，${locA.name}海運船資回落、積壓海貨陸續進港。`,
            body: `隨著數艘海盜主力快帆在礁海被擊沉俘獲，威脅${locA.name}近兩月的海上陰霾終於散盡。各家船東紛紛推出復航優惠攬客，大量外地${comm.primaryName}湧入碼頭貨棧，港市重現帆檣林立的繁華盛景。`,
            bubbles: [
              `${locA.name}海盜被打跑，船票降價啦`,
              `碼頭卸滿了剛靠岸的遠洋新貨`,
              `水手們正在酒館裡慶祝平海呢`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你登船迎擊海盜並重創其旗艦，${locA.name}港務署特頒海航功勳記銘。`,
          npc_heroes: `數隊海獵手冒險團借夜潮突襲海盜礁巢，一舉替${locA.name}清平外海航道。`,
          faction: `${stage.factionName}水師聯合${fleet}設伏合圍，將海盜船幫徹底逐出近海。`,
          natural: `一場突如其來的外海暴風吹散了海盜艦隊，商船趁勢恢復正常往返。`,
        },
      }
    },
  },

  {
    id: 'war_bs_frontier_mobilization',
    category: 'war',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 14,
    weight: 9,
    build(ctx) {
      const { stage, locA, locB, route, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const merc = makeOrgName(rng, 'merc')
      const trigger = pickFrom(rng, [
        '古條約劃界重鎮突發夜襲與軍旗被焚事件',
        '邊境要塞軍庫離奇爆炸引發雙方互相指責',
        '兩國主戰派同時宣布沿邊集結大軍演訓',
        '流亡貴族攜密約投靠鄰邦點燃外交火藥桶',
      ])
      const wMult = tierMultUp('black_swan', rng)
      const aMult = tierMultUp('black_swan', rng)
      const gMult = rollFloat(rng, 1.35, 1.52)
      const qMult = tierQuestMult('black_swan', rng)
      const danger = tierDanger('black_swan', rng)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId, stage.rivalFactionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_wpn`,
            kind: 'price_mult',
            scope: 'global',
            subKey: 'weapon',
            value: wMult,
            badgeText: `全大陸軍備急徵・武器 ${signedPct(wMult)}`,
          },
          {
            id: `${uidBase}_arm`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: 'armor',
            value: aMult,
            badgeText: `${stage.region.name}防具暴漲 ${signedPct(aMult)}`,
          },
          {
            id: `${uidBase}_grain`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: 'grain',
            value: gMult,
            badgeText: `${stage.region.name}戰備糧草 ${signedPct(gMult)}`,
          },
          {
            id: `${uidBase}_danger`,
            kind: 'travel_danger',
            scope: 'region',
            targetId: stage.region.id,
            value: danger,
            badgeText: `${stage.region.name}戰雲密布・危險 +${danger}`,
          },
          {
            id: `${uidBase}_alert`,
            kind: 'alert_mod',
            scope: 'location',
            targetId: locA.id,
            value: 2,
            badgeText: `${locA.name}城門戒備盤查 +2`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: stage.region.id,
            value: qMult,
            badgeText: `${stage.region.name}緊急軍務懸賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          'black_swan',
          locA.name,
          {
            title: `${stage.region.name}戰雲驟起！${stage.factionName}與${stage.rivalFactionName}全面動員`,
            fact: `因${trigger}，${stage.region.name}拉響軍情鐘，全大陸武器與當地糧甲暴漲、公會懸賞飆升。`,
            body: `震動埃隆迪亞大陸的突發軍情傳遍四方！位於${stage.region.name}核心要道上的${locA.name}與${peer.name}一線，因${trigger}瞬間引爆全面危機，${stage.factionName}與${stage.rivalFactionName}相繼點燃烽火並動員${merc}在內的十餘支傭兵軍團。\n\n雖然各國仍維持中立商旅與冒險者通行，但全大陸兵器市場瞬間沸騰，${stage.region.name}境內的甲冑與軍糧價格節節暴漲，冒險者公會更發布最高等級的跨區緊急徵召榜。`,
            bubbles: [
              `${stage.region.name}快打起來了！全大陸搶武器`,
              `${locA.name}城門盤查得水洩不通`,
              `${stage.factionName}跟${stage.rivalFactionName}全面對峙`,
              `公會軍務賞金漲到讓人眼紅`,
            ],
          },
          {
            title: `${locA.name}前線鐵騎雲集，諸國特使急赴戰雲焦點斡旋`,
            fact: `${stage.region.name}對峙達到臨界點，糧甲軍需價攀極值，公會高價重募護糧與斥候。`,
            body: `戰備動員邁入最緊繃的第二個月。${locA.name}外野帳篷綿延十里，夜裡鍛爐火光映紅半邊天際，前線斥候屢有零星交鋒。各大中立商行與諸國特使正馬不停蹄奔走談判桌前，力阻大陸陷入全面戰火。\n\n市場震盪此刻抵達極峰：全大陸精良武器與${stage.region.name}的防具糧秣一貨難求，凡願深入前線護送醫藥與軍糧的冒險者皆可收穫天價報酬。`,
            bubbles: [
              `${locA.name}城外紮了十里軍帳！`,
              `賣一套好甲去${stage.region.name}能發財`,
              `聽說諸國使節正連夜搶簽停戰書`,
            ],
          },
          {
            title: `${stage.region.name}險避全面大戰，解甲裁軍釋出海量軍資`,
            fact: `高層秘密會談簽署停戰和約，${stage.region.name}解除戒嚴，多餘兵甲糧秣湧回平價市集。`,
            body: `在最後關頭，${stage.factionName}與${stage.rivalFactionName}的代表終於在秘密和談中簽署停戰緩衝條約，劍拔弩張的大軍分批撤離${locA.name}與${peer.name}防線。\n\n全大陸鬆了一口長氣。隨著軍庫釋放過剩備品，武器與防具市價自雲端滑落，公會則轉而懸賞清理戰備期間遺留的荒野隱患。`,
            bubbles: [
              `謝天謝地，${stage.region.name}沒真打起來`,
              `軍庫清倉，兵器價錢總算跌回來了`,
              `${locA.name}解除戒嚴，酒館今晚全滿座`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在戰雲壓頂之際奔走前線、化解多起足以點燃大戰的危機，名號傳遍諸國議庭。`,
          npc_heroes: `數支跨族傳奇冒險團查明幕後挑釁黑手並公諸於眾，硬生生按下了戰火扳機。`,
          faction: `${stage.factionName}與${stage.rivalFactionName}在中立調停團見證下簽訂互不侵犯新約，化干戈為玉帛。`,
          natural: `龐大的軍費耗損令雙方無力久持，戰雲在連月對峙後終於隨著和談緩緩消散。`,
        },
      }
    },
  },

  // ==========================================================================
  // 二、天災與氣候異變（disaster）—— 嚴格六維地理／季節校驗！
  // ==========================================================================
  {
    id: 'disaster_river_flood',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 10,
    forbidSeasons: ['winter'], // 嚴禁冬天生成洪澇／梅雨！
    requireWetRiver: true,
    build(ctx) {
      const { stage, locA, locB, route, tier, season, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const trigger = pickFrom(rng, [
        `${SEASON_LABEL[season]}連旬霪雨導致上游堤壩漫水`,
        '罕見梅雨氣團滯留流域沖垮兩座木石古橋',
        '山洪暴漲挾帶泥木淹沒低窪農田與官道驛站',
        '潮訊疊加暴雨致使運河與支流同時倒灌',
      ])
      const gMult = tierMultUp(tier, rng)
      const wMult = rollFloat(rng, tier === 'common' ? 1.16 : 1.28, tier === 'common' ? 1.26 : 1.42)
      const days = tierDaysDelta(tier, rng)
      const danger = tierDanger(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const routeKey = route?.key

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_grain`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'grain',
          value: gMult,
          badgeText: `${stage.region.name}澇災糧價 ${signedPct(gMult)}`,
        },
        {
          id: `${uidBase}_wood`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'wood',
          value: wMult,
          badgeText: `${locA.name}修堤木材 ${signedPct(wMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: routeKey ? 'route' : 'region',
          targetId: routeKey ?? stage.region.id,
          value: danger,
          badgeText: `${locA.name}周邊水患行旅 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}搶險救災懸賞 ${signedPct(qMult)}`,
        },
      ]
      if (routeKey) {
        modifiers.push({
          id: `${uidBase}_days`,
          kind: 'route_days_delta',
          scope: 'route',
          targetId: routeKey,
          value: days,
          badgeText: `${locA.name}—${peer.name}繞行延誤 +${days} 天`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: routeKey ? [routeKey] : undefined,
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}流域暴雨成澇，堤壩搶險糧木雙漲`,
            fact: `${locA.name}一帶因${trigger}，官道泥濘延誤、當地糧食與修堤木材齊漲。`,
            body: `受異常水氣盤桓影響，${stage.region.name}的${locA.name}周邊連日大雨傾盆。由於${trigger}，城郊多處渡口與低窪官道積水難行，往返${peer.name}的商旅不得不改道高坡繞行。\n\n${stage.factionName}已緊急徵集木料加固河堤，城中糧價與木材價格應聲上浮，冒險者公會亦貼出護送賑災糧隊與搜救受困村落的紅榜。`,
            bubbles: [
              `${locA.name}雨下個沒完，河水漫堤了`,
              `去${peer.name}的橋被沖斷，得多走幾天`,
              `${locA.name}現在最缺糧食跟好木料`,
              `公會正招人幫忙搶修堤壩呢`,
            ],
          },
          {
            title: `${locA.name}水勢高漲引濕林魔物出沒，諸城急運賑糧`,
            fact: `積水未退驅使水岸魔物逼近官道，${locA.name}搶險賞金與糧木收購價攀上頂峰。`,
            body: `洪水進入最棘手的拉鋸期。雖主城城牆無虞，但低窪田地浸水過久令市集糧倉告急，且被洪水衝離巢穴的水棲魔物頻頻在積水橋頭伏擊旅人。\n\n鄰近城鎮與商行正加緊調撥平底木船運糧入${locA.name}，當地木材與乾糧開出罕見高價，公會清剿與護運報酬亦隨之上調。`,
            bubbles: [
              `大水把沼澤裡的魔物都沖上官道了`,
              `往${locA.name}運糧的商隊這回賺大了`,
              `${stage.factionName}發了好多救災賞單`,
            ],
          },
          {
            title: `${locA.name}天晴水退重修橋道，肥沃淤泥帶來農商復甦`,
            fact: `連日放晴令${locA.name}積水退盡，工匠搶通官道橋梁，當地糧木行情逐步回落。`,
            body: `隨著陽光重回${stage.region.name}，肆虐多時的澇水終於退回主河道。${locA.name}與${peer.name}的工匠正忙著架設新橋，外地運抵的糧船靠岸卸貨，連月緊張的物價得以紓緩。`,
            bubbles: [
              `${locA.name}終於放晴，大水退光啦`,
              `新木橋架好了，商車又通了`,
              `災後${locA.name}的糧價跌回正常囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在水勢最急之際帶隊搶護堤防並疏通賑災糧道，${locA.name}百姓至今銘記。`,
          npc_heroes: `數支冒險小隊日夜清退趁水作亂的魔物，護住工匠順利合龍決口。`,
          faction: `${stage.factionName}開倉放糧並調派水利工師築起新石堤，順利渡過水患。`,
          natural: `季風轉乾後雨雲散去，積水自然退入下游，受損農田與道路正有序重建。`,
        },
      }
    },
  },

  {
    id: 'disaster_alpine_blizzard',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 10,
    allowSeasons: ['winter', 'autumn', 'spring', 'summer'],
    requireCold: true,
    polarOnlyInSummer: true, // 嚴格約束：盛夏絕不在非極寒區生成暴雪！
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const trigger = pickFrom(rng, [
        '極北強寒流挾帶白毛風驟降群嶺',
        '高空冰晶氣團翻越雪峰封鎖隘口',
        '連夜凍雨疊加暴雪壓塌數座山道暖驛',
        '罕見冰雹寒潮突襲牧場與山間村鎮',
      ])
      const leaMult = tierMultUp(tier, rng)
      const liqMult = rollFloat(rng, tier === 'common' ? 1.18 : 1.3, tier === 'common' ? 1.28 : 1.44)
      const days = tierDaysDelta(tier, rng)
      const danger = tierDanger(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const routeKey = route?.key

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_lea`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'leather',
          value: leaMult,
          badgeText: `${stage.region.name}禦寒毛皮 ${signedPct(leaMult)}`,
        },
        {
          id: `${uidBase}_liq`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'liquor',
          value: liqMult,
          badgeText: `${locA.name}暖身烈酒 ${signedPct(liqMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: 'region',
          targetId: stage.region.id,
          value: danger,
          badgeText: `${stage.region.name}暴雪嚴寒・危險 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}雪地救援賞格 ${signedPct(qMult)}`,
        },
      ]
      if (routeKey) {
        modifiers.push({
          id: `${uidBase}_days`,
          kind: 'route_days_delta',
          scope: 'route',
          targetId: routeKey,
          value: days,
          badgeText: `${locA.name}—${peer.name}雪道延誤 +${days} 天`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: routeKey ? [routeKey] : undefined,
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}突遭強寒潮暴雪，毛皮烈酒一夕搶空`,
            fact: `${stage.region.name}因${trigger}氣溫暴跌，${locA.name}山道延誤、禦寒毛皮與烈酒大漲。`,
            body: `刺骨北風捲著漫天雪霧席捲${stage.region.name}！由於${trigger}，${locA.name}至${peer.name}沿線積雪沒膝，商隊不得不減速結繩前行，行旅耗時顯著拉長。\n\n城中壁爐徹夜不熄，毛皮大氅、暖身烈酒與木炭被搶購一空。${stage.factionName}已委由冒險者公會增派雪地巡邏隊，接應滯留驛棚的商旅。`,
            bubbles: [
              `${locA.name}暴雪下得連門都推不開`,
              `皮毛跟烈酒在${locA.name}貴翻天`,
              `往${peer.name}的山道積雪厚得嚇人`,
              `公會高薪找嚮導去雪裡救商隊`,
            ],
          },
          {
            title: `暴雪引飢餓霜獸逼近${locA.name}，雪地破冰補給成頭號商機`,
            fact: `酷寒未減令飢餓野獸沿雪道覓食，${locA.name}禦寒物資與公會救援懸賞同步觸頂。`,
            body: `大雪連綿不絕，山林覓食困難令飢餓雪狼與冰原魔物大膽迫近${locA.name}外圍哨站。雖然清雪工隊日夜鏟雪保住幹線不致中斷，但行旅風險已升至高點。\n\n此刻任何冒雪運抵${locA.name}的毛皮、烈酒與糧食皆能賣出驚人溢價，公會亦為護送燃料車隊的勇者開出豐厚紅利。`,
            bubbles: [
              `餓瘋了的雪狼都跑到${locA.name}城外了`,
              `誰能送皮毛進${locA.name}就發大財`,
              `酒館的麥酒都快賣斷貨啦`,
            ],
          },
          {
            title: `寒潮過境雪霧初霽，${locA.name}開道清雪市價回溫`,
            fact: `強寒潮逐漸北撤，${stage.region.name}清雪開道完成，毛皮與烈酒行情回穩。`,
            body: `隨著刺骨寒風轉為和緩高空晴風，困擾${locA.name}多時的暴雪終於停歇。各地除雪隊與商隊協力壓實雪路，新一批補給陸續進城，緊俏的毛皮與酒價亦隨之回落。`,
            bubbles: [
              `${locA.name}終於停雪放晴了`,
              `大路鏟通，外地商車進城啦`,
              `暖酒和毛皮總算不用搶著買了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你頂著白毛風帶領受困商旅平安抵城，${locA.name}的酒館至今仍為你留著暖爐邊的頭座。`,
          npc_heroes: `幾隊經驗老到的雪地巡林客與冒險者輪班破冰開路，擊退了趁雪襲人的霜獸群。`,
          faction: `${stage.factionName}啟用儲備薪炭庫並組織除雪民夫，成功穩住全區越冬防線。`,
          natural: `暖濕氣流終於推散寒潮，積雪緩緩融壓成堅實雪道，城鎮生活重回正軌。`,
        },
      }
    },
  },

  {
    id: 'disaster_desert_sandstorm',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 12,
    requireDesert: true, // 嚴格限定西部戈壁沙漠！
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const trigger = pickFrom(rng, [
        '赤熱氣旋捲起百丈黃沙牆橫掃戈壁',
        '乾旱季熱浪引發罕見黑沙暴掩埋駝隊路標',
        '綠洲泉眼水位驟降疊加狂風砂礫',
        '荒漠地熱翻騰吹出遮天紅砂雲幕',
      ])
      const gMult = tierMultUp(tier, rng)
      const cMult = rollFloat(rng, tier === 'common' ? 1.16 : 1.28, tier === 'common' ? 1.28 : 1.44)
      const danger = tierDanger(tier, rng)
      const days = tierDaysDelta(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const routeKey = route?.key

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_grain`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'grain',
          value: gMult,
          badgeText: `${stage.region.name}淨水糧食 ${signedPct(gMult)}`,
        },
        {
          id: `${uidBase}_cloth`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'cloth',
          value: cMult,
          badgeText: `${locA.name}防沙布料 ${signedPct(cMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: 'region',
          targetId: stage.region.id,
          value: danger,
          badgeText: `${stage.region.name}沙暴迷途・危險 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}荒漠護隊賞格 ${signedPct(qMult)}`,
        },
      ]
      if (routeKey) {
        modifiers.push({
          id: `${uidBase}_days`,
          kind: 'route_days_delta',
          scope: 'route',
          targetId: routeKey,
          value: days,
          badgeText: `${locA.name}—${peer.name}沙道延誤 +${days} 天`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: routeKey ? [routeKey] : undefined,
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}戈壁狂沙蔽日，駝道受阻糧布齊漲`,
            fact: `${stage.region.name}因${trigger}，${locA.name}商道延誤、淨水糧食與防沙布匹大漲。`,
            body: `西部荒野天色驟暗！${locA.name}至${peer.name}之間的商道突遇${trigger}，狂風捲起礫石拍打帳篷，經驗老到的駝夫也不得不緊裹面紗縮短每日行程。\n\n隨著外運駝隊班次銳減，${locA.name}的乾糧、水囊與遮沙細布價格應聲飆升，${stage.factionName}與公會聯絡站正重金聘請熟悉星象的嚮導領路。`,
            bubbles: [
              `${locA.name}刮大沙暴，連太陽都看不見`,
              `西部荒野的糧食跟頭巾布貴翻了`,
              `駝隊迷在沙丘裡，公會正招人搜救`,
            ],
          },
          {
            title: `沙暴捲露古遺跡斷碑，沙蟲群騷動威脅${locA.name}商旅`,
            fact: `漫天黃沙吹出古埋石柱並驚擾荒漠魔物，${locA.name}護商與勘探懸賞俱登高峰。`,
            body: `狂沙吹襲整月不止，竟將荒漠深處幾段被掩埋百年的石柱吹出沙面，引得大批尋寶客躍躍欲試；但同時亦驚醒了潛伏沙下的魔物群，令${locA.name}至${peer.name}一線更加危機四伏。\n\n眼下糧水與防沙布匹溢價達到頂點，聯絡站亦大幅提高荒漠搜救與清道報酬。`,
            bubbles: [
              `大風把沙漠底下的古石碑吹出來了`,
              `沙暴裡藏著魔物，沒嚮導別亂闖`,
              `運糧進${locA.name}一趟夠吃半年`,
            ],
          },
          {
            title: `荒野風沙歇息露藍天，駝隊重整旗鼓湧入${locA.name}`,
            fact: `西部沙暴漸歇，各部落重立路標，${locA.name}糧布補給陸續到位、行情回穩。`,
            body: `狂飆數旬的沙牆終於化作輕煙散入地平線。部落斥候沿途重新釘下彩旗路標，積壓多日的駝隊滿載糧水與日用品緩緩入城，荒野物價隨之回復平穩。`,
            bubbles: [
              `西部沙暴終於停了，天藍得很`,
              `新駝隊進${locA.name}，糧價降回來囉`,
              `有人在風蝕沙坡撿到古幣呢`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在能見度不及十步的沙幕中找回失散駝隊，贏得西部荒野部落的一致敬重。`,
          npc_heroes: `幾隊貓人遊俠與荒野獵手憑星象帶領商旅走出迷沙區，並驅散了沿途沙獸。`,
          faction: `${stage.factionName}調動各綠洲備用水袋與經驗嚮導，保住了西部商道命脈。`,
          natural: `季節風向轉穩後沙暴自然止息，受風蝕裸露的新岩脈反倒引來不少採石客。`,
        },
      }
    },
  },

  {
    id: 'disaster_ash_vent_eruption',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 12,
    requireVolcanic: true, // 嚴格限定南境火山硫磺荒原！
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const trigger = pickFrom(rng, [
        '地底熔岩氣室失壓噴出赤紅硫煙柱',
        '黑曜石裂谷震裂湧出灼熱火山灰浪',
        '數口沉寂十年的硫磺噴泉同時劇烈沸騰',
        '荒原赤熱風暴捲起帶火火星與嗆鼻灰雨',
      ])
      const hMult = tierMultUp(tier, rng)
      const mMult = tierMultDown(tier, rng)
      const danger = tierDanger(tier, rng)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_herb`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: 'herb',
            value: hMult,
            badgeText: `${stage.region.name}清肺耐火藥劑 ${signedPct(hMult)}`,
          },
          {
            id: `${uidBase}_metal`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'metal',
            value: mMult,
            badgeText: `${locA.name}噴出火硫礦石 ${signedPct(mMult)}`,
          },
          {
            id: `${uidBase}_danger`,
            kind: 'travel_danger',
            scope: 'region',
            targetId: stage.region.id,
            value: danger,
            badgeText: `${stage.region.name}硫灰熱浪・危險 +${danger}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}荒原護送賞格 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}近郊硫磺氣孔噴湧，藥劑急缺原礦反跌`,
            fact: `${locA.name}周邊因${trigger}籠罩赤灰，清肺藥劑飆升，噴出地表的新礦令金屬降價。`,
            body: `南境枯萎荒原再現熾烈異動！${locA.name}外圍岩地突因${trigger}，漫空落灰令商隊行進備感窒息，往來${peer.name}的旅人皆須以濕布遮面。\n\n雖然地熱震裂翻出大批含金火硫原礦、令當地金屬價意外走低，但城中抗灼與濾毒草藥卻迅速被搶購一空。`,
            bubbles: [
              `${locA.name}那邊又下赤紅火山灰了`,
              `南境清肺藥水漲得離譜`,
              `裂口邊翻出好多便宜火硫礦石`,
            ],
          },
          {
            title: `熔岩灰雲引熾熱魔群聚集，${locA.name}重賞招募護藥隊`,
            fact: `硫磺噴發未歇並引來嗜熱魔物滋擾，${locA.name}藥水溢價與護送賞金雙雙創高。`,
            body: `持續噴湧的灼熱煙柱成了荒原魔物的天然燈塔，數群嗜熱魔獸正沿商道游蕩覓食。${stage.factionName}雖派法師以護罩擋住城頭落灰，卻急缺外來草藥與淨水，只得透過公會大幅加碼護送賞金。`,
            bubbles: [
              `熱灰把火屬性魔物全引來了`,
              `帶草藥進${locA.name}根本穩賺不賠`,
              `${locA.name}的礦石便宜得像石頭`,
            ],
          },
          {
            title: `南境硫磺裂口漸歸沉寂，採礦與商隊重返${locA.name}`,
            fact: `地熱氣壓釋放完畢，${locA.name}天色轉清，火山灰下的富礦吸引各地鍛商前來採購。`,
            body: `隨著地底轟鳴逐漸低歇，籠罩${locA.name}的赤灰雲幕終告消散。商隊清理出被灰覆蓋的舊路標，大批鍛匠行商正趕來收購冷卻後的火硫原礦，草藥行情亦回落至常態。`,
            bubbles: [
              `${locA.name}的硫磺煙終於散了`,
              `鍛匠們搶著收冷卻後的火山原礦`,
              `南境藥水價錢總算消停囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在赤灰漫天之時送進急需藥劑並驅退嗜熱魔群，贏得${locA.name}上下讚譽。`,
          npc_heroes: `幾支無懼酷熱的荒原老牌冒險團聯手清道，護送多批醫療物資安全抵城。`,
          faction: `${stage.factionName}調派黑曜術士築起引流風陣，將毒煙導離主幹商道。`,
          natural: `地熱裂口釋盡餘壓後自然冷卻封合，荒原商旅逐步恢復往日節奏。`,
        },
      }
    },
  },

  {
    id: 'disaster_sea_squall_fog',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 11,
    requireCoastal: true, // 嚴格限定沿海港口／東海！內陸絕不生成海霧／海嘯！
    build(ctx) {
      const { stage, locA, rng, tier, uidBase } = ctx
      const seaHop = stage.seaRoutes.length ? pickFrom(rng, stage.seaRoutes) : undefined
      const peer = seaHop?.peer ?? stage.neighborLocs[0] ?? locA
      const comm = pickCommoditiesForStage(stage, rng, ['cloth', 'luxury', 'goods', 'grain'])
      const trigger = pickFrom(rng, [
        '冷暖洋流在礁海劇烈對撞捲起白牆濃霧',
        '罕見狂潮湧浪拍毀外港浮標與燈塔油槽',
        '連綿強陣風疊加暗湧令帆船頻頻偏航',
        '海溝氣泡湧升掀起詭異低霧籠罩航線',
      ])
      const pUp = tierMultUp(tier, rng)
      const pDown = tierMultDown(tier, rng)
      const fare = tierFareUp(tier, rng)
      const days = tierDaysDelta(tier, rng)
      const routeKey = seaHop?.key

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_up`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: comm.primary,
          value: pUp,
          badgeText: `${locA.name}${comm.primaryName}缺貨 ${signedPct(pUp)}`,
        },
        {
          id: `${uidBase}_fare`,
          kind: 'route_fare_mult',
          scope: routeKey ? 'route' : 'location',
          targetId: routeKey ?? locA.id,
          value: fare,
          badgeText: `${locA.name}霧航船資 ${signedPct(fare)}`,
        },
      ]
      if (peer.id !== locA.id) {
        modifiers.push({
          id: `${uidBase}_down`,
          kind: 'price_mult',
          scope: 'location',
          targetId: peer.id,
          subKey: comm.primary,
          value: pDown,
          badgeText: `${peer.name}${comm.primaryName}壓港 ${signedPct(pDown)}`,
        })
      }
      if (routeKey) {
        modifiers.push({
          id: `${uidBase}_days`,
          kind: 'route_days_delta',
          scope: 'route',
          targetId: routeKey,
          value: days,
          badgeText: `${locA.name}—${peer.name}海航延誤 +${days} 天`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: routeKey ? [routeKey] : undefined,
        factionIds: [stage.factionId],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}海霧狂潮鎖航，與${peer.name}拉開驚人價差`,
            fact: `${locA.name}航線因${trigger}延誤，本港${comm.primaryName}大漲而${peer.name}壓貨降價。`,
            body: `海務鐘聲響徹${locA.name}碼頭！因${trigger}，往返${peer.name}的商船班次大亂，船東紛紛減載緩行並調高船資以備領航開銷。\n\n受航運卡頓影響，${locA.name}貨棧的${comm.primaryName}迅速告急看漲，而對岸${peer.name}碼頭則積壓大批同類貨物降價求現，精明海商正躍躍欲試。`,
            bubbles: [
              `${locA.name}海上濃霧三天沒散開`,
              `${locA.name}的${comm.primaryName}價錢翻著跟斗漲`,
              `聽說${peer.name}碼頭壓滿了便宜貨`,
            ],
          },
          {
            title: `迷霧暗流驚險頻傳，領航船隊開闢${locA.name}急運航道`,
            fact: `海霧狂潮持續發威，兩港${comm.primaryName}套利窗口擴至頂峰，老牌引水師身價倍增。`,
            body: `惡劣海象延宕至次月未消，數艘貪快私帆險些觸上暗礁。為維持民生與貿易命脈，${stage.factionName}急聘資深引水師結隊領航，往返船班雖延誤且價高，但只要敢冒風浪完成跨港倒貨，回報足以令人瞠目。`,
            bubbles: [
              `老水手靠領航這月賺得盆滿缽滿`,
              `從${peer.name}倒貨去${locA.name}暴利啊`,
              `海霧裡開船得靠銅鐘聽方位`,
            ],
          },
          {
            title: `海風吹散${locA.name}連月濃霧，百帆入港平抑市價`,
            fact: `季風轉向驅散海霧，${locA.name}積壓商船陸續靠岸，船資與${comm.primaryName}價位回歸常態。`,
            body: `一場清冽東南風一夜之間吹淨海面迷霧，${locA.name}與${peer.name}同時升起放行旗。數十艘貨船排隊進港卸貨，先前暴漲的${comm.primaryName}迅速回穩，船東也調回平價船票。`,
            bubbles: [
              `${locA.name}海面終於放晴見藍天`,
              `囤貨沒跑掉的商販這回虧大啦`,
              `船票回價，碼頭又熱鬧起來了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你協助護航並護送首批緊缺物資穿透濃霧，成為兩港水手口中的傳奇。`,
          npc_heroes: `數位經驗豐富的航海冒險者聯手修復外港燈標，引導商隊安然破霧入港。`,
          faction: `${stage.factionName}海務司調派引航燈船日夜值守，順利撐過最惡劣的海象期。`,
          natural: `強勁洋流季風吹散濃霧與暗湧，兩港航運迅速重返繁忙秩序。`,
        },
      }
    },
  },

  {
    id: 'disaster_blight_fever',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 9,
    forbidSeasons: ['winter'], // 嚴禁冬天生成瘴癘菌霧！
    forbidDesertVolcanic: true,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const guild = makeOrgName(rng, 'arcane')
      const trigger = pickFrom(rng, [
        '濕熱山谷飄來罕見螢光孢子菌霧引發咳熱',
        '外地商船帶來不明牲口熱疫波及城郊牧欄',
        '連綿悶熱令舊水渠滋生瘴氣導致藥鋪大排長龍',
        '林間異變花絮隨風飄入城坊引發過敏熱症',
      ])
      const hMult = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const alert = tier === 'common' ? 1 : 2

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_herb`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'herb',
            value: hMult,
            badgeText: `${locA.name}清瘴藥草 ${signedPct(hMult)}`,
          },
          {
            id: `${uidBase}_alert`,
            kind: 'alert_mod',
            scope: 'location',
            targetId: locA.id,
            value: alert,
            badgeText: `${locA.name}入城檢疫盤查 +${alert}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}採藥濟世懸賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}飄來瘴癘熱症，藥鋪斷貨城門啟動檢疫`,
            fact: `${locA.name}因${trigger}，城門加強檢疫盤查、草藥藥水看漲、採藥懸賞提高。`,
            body: `${locA.name}城坊近來氣氛緊繃。起因在於${trigger}，雖病症不致致命，卻令大批居民與苦力昏沉乏力、難以勞作。\n\n城主府已在各城門設起薰香檢疫站（不阻攔健康旅人），${guild}的煉藥師正日夜熬製解瘴湯劑，急需大量新鮮藥草並委託冒險者公會高價徵集原料。`,
            bubbles: [
              `${locA.name}進城要領一包薰香草呢`,
              `${locA.name}的藥鋪排隊排到街尾啦`,
              `${guild}正出高價收新鮮草藥`,
            ],
          },
          {
            title: `${guild}研出特效清瘴散，${locA.name}重賞急尋稀有藥引`,
            fact: `瘴熱進入防治關鍵期，${locA.name}藥材溢價達峰、採藥與護藥委託報酬再升。`,
            body: `經過反覆試藥，${guild}總算調配出見效甚速的「清瘴定神散」，惟配方消耗草藥極巨。${locA.name}市集上的藥材與治癒藥水一時供不應求，冒險者公會再度調高採藥與押運藥車的賞金。`,
            bubbles: [
              `${guild}的新藥方管用，就是缺藥草`,
              `這時候運草藥進${locA.name}最賺錢`,
              `城門口的薰香煙味半里外都聞得到`,
            ],
          },
          {
            title: `${locA.name}瘴氣消散檢疫撤除，坊市重展笑顏`,
            fact: `特效湯劑奏效加上氣流轉清，${locA.name}解除城門檢疫，藥價與市面回復日常。`,
            body: `隨著染病居民陸續康復、山谷氣流亦恢復乾爽，${locA.name}正式撤下城門檢疫香爐。藥鋪備貨充裕後價格漸次平復，茶館與酒坊再度傳出久違的喧鬧笑聲。`,
            bubbles: [
              `${locA.name}的熱症總算徹底清乾淨了`,
              `城門檢疫撤了，進出輕鬆多了`,
              `藥水價錢總算回落到平常水準`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你奔走採回急缺藥引並協助分發湯劑，讓${locA.name}提早擺脫瘴熱困擾。`,
          npc_heroes: `幾支熟悉山野草木的冒險小隊深入險谷採足藥材，及時補上了${guild}的缺口。`,
          faction: `${stage.factionName}出資收購全城藥草免費派湯，迅速將瘴熱壓制在萌芽之內。`,
          natural: `一場乾爽大風吹散了積鬱濕瘴，居民體力逐步恢復，城鎮安然渡過小疫。`,
        },
      }
    },
  },

  {
    id: 'disaster_bs_cataclysm_quake',
    category: 'disaster',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 14,
    weight: 9,
    build(ctx) {
      const { stage, locA, locB, dungeon, rng, uidBase } = ctx
      const peer = locB ?? locA
      const dName = dungeon?.name
      const trigger = pickFrom(rng, [
        '深層古地脈斷層劇烈錯動掀起連環地鳴',
        '沉睡千年的地底熔核釋能震裂半個大區岩層',
        '高空異象伴隨罕見強震令山谷河床改道',
        '遠古地脈承重柱崩折引發跨城級地動山搖',
      ])
      const hMult = tierMultUp('black_swan', rng)
      const wMult = rollFloat(rng, 1.42, 1.56)
      const mMult = tierMultDown('black_swan', rng)
      const qMult = tierQuestMult('black_swan', rng)
      const danger = tierDanger('black_swan', rng)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_herb`,
          kind: 'price_mult',
          scope: 'global',
          subKey: 'herb',
          value: hMult,
          badgeText: `全大陸救災藥劑 ${signedPct(hMult)}`,
        },
        {
          id: `${uidBase}_wood`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'wood',
          value: wMult,
          badgeText: `${stage.region.name}重建木料 ${signedPct(wMult)}`,
        },
        {
          id: `${uidBase}_metal`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'metal',
          value: mMult,
          badgeText: `${stage.region.name}震露古礦脈 ${signedPct(mMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: 'region',
          targetId: stage.region.id,
          value: danger,
          badgeText: `${stage.region.name}餘震落石・危險 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'region',
          targetId: stage.region.id,
          value: qMult,
          badgeText: `${stage.region.name}特大救災懸賞 ${signedPct(qMult)}`,
        },
      ]
      if (dungeon) {
        const drop = tierDungeonDrop('black_swan', rng)
        modifiers.push({
          id: `${uidBase}_dung`,
          kind: 'dungeon_state',
          scope: 'location',
          targetId: dungeon.id,
          subKey: 'collapsed',
          value: drop,
          badgeText: `${dungeon.name}震裂露秘層・戰利品 ${signedPct(drop)}`,
        })
      }

      const locIds = [locA.id]
      if (peer.id !== locA.id) locIds.push(peer.id)
      if (dungeon) locIds.push(dungeon.id)

      return {
        locationIds: locIds,
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          'black_swan',
          locA.name,
          {
            title: `${stage.region.name}驚傳大地震！岩層裂開古礦脈，全大陸急調藥木馳援`,
            fact: `${stage.region.name}因${trigger}重震，全大陸藥劑與當地木料暴漲，新露古礦令金屬驟跌。`,
            body: `黎明前的轟然巨響驚醒了整片${stage.region.name}！以${locA.name}為震央、波及${peer.name}的罕見強震由${trigger}所引爆，城中鐘樓齊鳴、多條山道滾落碎岩${dName ? `，連${dName}亦震塌出深埋千年的古礦壁` : ''}。\n\n雖然各座主城防陣及時啟用守住了城廓主體，但全大陸救傷藥劑與${stage.region.name}重建木材瞬間暴漲；與此同時，地層翻露出的大批富礦反而令當地原礦價大幅下探，冒險者公會已拉響跨區馳援警報！`,
            bubbles: [
              `${stage.region.name}發生百年一遇的大地震！`,
              `全大陸的治療藥水都漲瘋了`,
              `${locA.name}震出了一條古礦脈！`,
              `公會救災賞金開到天價啦`,
            ],
          },
          {
            title: `餘震喚醒地底魔潮，諸國工師與冒險團齊聚${locA.name}搶建`,
            fact: `連綿餘震引來地底魔物外湧，${stage.region.name}重建與清剿賞格雙雙攀上史高。`,
            body: `強震餘波在第二個月仍不時震顫大地，裂隙中鑽出的地下魔物更令${locA.name}至${peer.name}沿途風險大增${dName ? `，${dName}深處則湧現驚人的珍稀異寶與兇險強敵` : ''}。\n\n來自大陸各地的建築工師與商隊正源源運入木料與藥劑，冒險者公會與${stage.factionName}聯手開出罕見高額懸賞，號召英雄守護重建家園。`,
            bubbles: [
              `${locA.name}還在餘震，運木頭過去超賺`,
              `${dName ? `${dName}震開了新秘道！` : '地縫裡鑽出好多古怪魔物'}`,
              `諸國都在派工匠去幫${stage.region.name}修城`,
            ],
          },
          {
            title: `${stage.region.name}地脈歸穩重建告捷，震露富礦掀起鍛造新潮`,
            fact: `餘震徹底平息，${stage.region.name}重建步入正軌，震後露出的古礦帶動長遠繁榮。`,
            body: `歷經兩個月齊心搶險，${stage.region.name}的大地終於重歸沉靜。${locA.name}新修的石橋與商棧煥然一新，全大陸藥水價位逐漸回穩，而這場大震意外翻出的古礦脈正為當地帶來嶄新生機。`,
            bubbles: [
              `${stage.region.name}終於不震了，新屋都蓋起來了`,
              `這場大震反倒讓${locA.name}挖出富礦`,
              `藥水跟木料價錢慢慢回常態啦`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在強震餘波中逆行搜救、鎮壓裂隙魔物，事蹟被刻上${locA.name}重建紀念碑。`,
          npc_heroes: `數支跨區王牌冒險團聯手清剿震裂地隙中的魔群，護住了萬千重建工匠。`,
          faction: `${stage.factionName}聯合諸國工匠行會調度巨量木石與藥劑，以驚人效率完成災後復原。`,
          natural: `深層地脈釋放壓力後自行重歸平衡，飽經震盪的${stage.region.name}迎來了新生。`,
        },
      }
    },
  },

  {
    id: 'disaster_bs_abyssal_tide',
    category: 'disaster',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 14,
    weight: 10,
    requireCoastal: true, // 嚴格限定沿海港口／東海！
    build(ctx) {
      const { stage, locA, dungeon, rng, uidBase } = ctx
      const seaHop = stage.seaRoutes.length ? pickFrom(rng, stage.seaRoutes) : undefined
      const peer = seaHop?.peer ?? stage.neighborLocs[0] ?? locA
      const trigger = pickFrom(rng, [
        '海底古斷層噴發掀起十丈異象怒潮',
        '深海引力潮汐異常捲出沉睡百年的古船墓群',
        '外海巨型魔力氣旋撼動沿岸所有燈塔與棧橋',
        '深海寒流倒灌引發罕見沸騰白浪與海獸狂躁',
      ])
      const luxMult = tierMultUp('black_swan', rng)
      const clothMult = rollFloat(rng, 1.4, 1.54)
      const fare = tierFareUp('black_swan', rng)
      const danger = tierDanger('black_swan', rng)
      const qMult = tierQuestMult('black_swan', rng)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_lux`,
          kind: 'price_mult',
          scope: 'global',
          subKey: 'luxury',
          value: luxMult,
          badgeText: `遠洋震盪・全大陸奢侈品 ${signedPct(luxMult)}`,
        },
        {
          id: `${uidBase}_cloth`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'cloth',
          value: clothMult,
          badgeText: `${stage.region.name}布匹海貨 ${signedPct(clothMult)}`,
        },
        {
          id: `${uidBase}_fare`,
          kind: 'route_fare_mult',
          scope: 'region',
          targetId: stage.region.id,
          value: fare,
          badgeText: `${stage.region.name}危海船資 ${signedPct(fare)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: 'region',
          targetId: stage.region.id,
          value: danger,
          badgeText: `${stage.region.name}怒海巨浪・危險 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'region',
          targetId: stage.region.id,
          value: qMult,
          badgeText: `${stage.region.name}鎮海護港懸賞 ${signedPct(qMult)}`,
        },
      ]
      if (seaHop) {
        modifiers.push({
          id: `${uidBase}_days`,
          kind: 'route_days_delta',
          scope: 'route',
          targetId: seaHop.key,
          value: 2,
          badgeText: `${locA.name}—${peer.name}航線延誤 +2 天`,
        })
      }
      if (dungeon) {
        const drop = tierDungeonDrop('black_swan', rng)
        modifiers.push({
          id: `${uidBase}_dung`,
          kind: 'dungeon_state',
          scope: 'location',
          targetId: dungeon.id,
          subKey: 'anomaly',
          value: drop,
          badgeText: `${dungeon.name}海潮倒灌・戰利品 ${signedPct(drop)}`,
        })
      }

      const locIds = [locA.id]
      if (peer.id !== locA.id) locIds.push(peer.id)
      if (dungeon) locIds.push(dungeon.id)

      return {
        locationIds: locIds,
        routeKeys: seaHop ? [seaHop.key] : undefined,
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          'black_swan',
          locA.name,
          {
            title: `${locA.name}外海爆發遠古怒潮！遠洋航線劇震、全大陸珍貨翻湧`,
            fact: `${locA.name}海域因${trigger}陷入巨浪，船資飆升、全大陸奢侈品暴漲，諸港急募鎮海強者。`,
            body: `駭人海訊震驚沿海諸城！${locA.name}至${peer.name}的碧藍海域突因${trigger}，十丈白浪連番拍打外港防波堤，各家大船被迫啟用緊急避風纜繩。\n\n雖然引水船隊仍勉力維持基本通航，但海運成本驟增令全大陸遠洋奢侈品與布匹價格全面飆升；同時被巨浪捲上淺灘的沉船古寶與異化海獸亦引爆了史上罕見的鎮海懸賞潮！`,
            bubbles: [
              `${locA.name}外海掀起十丈大浪啦！`,
              `遠洋船票翻天，奢侈品全大陸暴漲`,
              `海灘居然沖上來古沉船的寶箱！`,
              `${stage.factionName}開出天價找人鎮海`,
            ],
          },
          {
            title: `深海巨獸隨怒潮逼近${locA.name}，諸港水師與英雄聯軍護航`,
            fact: `巨潮引出深海魔獸威脅港灣，遠洋貿易價差登頂，護航與清剿賞格空前豐厚。`,
            body: `怒潮湧動邁入最高潮，迷失方向的深海巨獸竟循暗流迫近${locA.name}外港燈塔。${stage.factionName}緊急召集沿岸水師與冒險者聯軍架起護港法陣，雖海路極險，但此刻成功護航或帶貨靠岸者皆能一夜暴富。`,
            bubbles: [
              `深海大怪獸差點撞上${locA.name}燈塔！`,
              `現在跑一趟海運比挖金礦還賺`,
              `公會海港紅榜賞金高得離譜`,
            ],
          },
          {
            title: `怒海歸平再現碧波，沉船珍寶引爆${locA.name}戰後淘金潮`,
            fact: `海底斷層回穩令怒潮平息，大批沖岸古寶令港口奢侈品回落，航運復常優惠開跑。`,
            body: `黎明退潮時分，肆虐兩月的怒海終於重歸萬頃平波。${locA.name}與${peer.name}碼頭鞭炮齊鳴，大批沖上淺灘的古商隊珍玩被漁民與尋寶客低價出手，航運船資亦順勢推出復常折扣。`,
            bubbles: [
              `怒海終於平息，${locA.name}海灘滿地沉船寶`,
              `奢侈品總算從天價回落囉`,
              `海船復航還打折，碼頭擠滿旅客`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你頂著狂濤穩住外港防陣並擊退深海巨獸，沿海諸港為你立起航海英雄像。`,
          npc_heroes: `數支頂尖海獵手與法師小隊聯手斬斷怒潮亂流，替${locA.name}保住了千船泊位。`,
          faction: `${stage.factionName}傾力啟動古鎮海石柱，將狂暴暗湧導向外海深溝化解危局。`,
          natural: `海底地殼在徹底釋能後歸於沉寂，怒海退去後留下一片滿載沉船遺珍的金色淺灘。`,
        },
      }
    },
  },

  // ==========================================================================
  // 三、魔力異象（mana_anomaly）
  // ==========================================================================
  {
    id: 'mana_leyline_overflow',
    category: 'mana_anomaly',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 5,
    weight: 10,
    build(ctx) {
      const { stage, locA, dungeon, tier, rng, uidBase } = ctx
      const circle = makeOrgName(rng, 'arcane')
      const trigger = pickFrom(rng, [
        '雙月交輝牽引城底古老地脈泉眼湧流',
        '遠古方尖碑自發共鳴釋放溫和以太微光',
        `${circle}在城郊布設的觀星法陣意外打通靈氣節點`,
        '高空星塵雨悄然飄落令水井與草木泛起淡藍魔輝',
      ])
      const magDown = tierMultDown(tier, rng)
      const herbUp = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_magic`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'magic',
          value: magDown,
          badgeText: `${locA.name}魔導卷軸豐產 ${signedPct(magDown)}`,
        },
        {
          id: `${uidBase}_herb`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: 'herb',
          value: herbUp,
          badgeText: `${locA.name}煉金藥草急購 ${signedPct(herbUp)}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}魔力採樣委託 ${signedPct(qMult)}`,
        },
      ]
      if (dungeon) {
        const drop = tierDungeonDrop(tier, rng)
        modifiers.push({
          id: `${uidBase}_dung`,
          kind: 'dungeon_state',
          scope: 'location',
          targetId: dungeon.id,
          subKey: 'anomaly',
          value: drop,
          badgeText: `${dungeon.name}靈脈充盈・戰利品 ${signedPct(drop)}`,
        })
      }

      return {
        locationIds: dungeon ? [locA.id, dungeon.id] : [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}地脈靈光溢流，附魔卷軸大減價藥草反遭搶購`,
            fact: `${locA.name}因${trigger}魔力充盈，魔法物品大降、煉金藥草看漲、採樣賞格提高。`,
            body: `入夜後的${locA.name}街巷近來飄浮著點點淡藍螢光！據${circle}測算，這是因${trigger}所致，令整座城邦的施法與附魔成功率平白高出一截。\n\n法師工坊連夜趕製的大批基礎卷軸與魔導器湧入市面，令魔法物品價格顯著親民；反倒是各家煉金工坊瘋狂囤積草藥作媒材，引爆草藥搶購熱潮。`,
            bubbles: [
              `${locA.name}夜裡到處飄著發光魔塵`,
              `現在去${locA.name}買卷軸便宜得很`,
              `${circle}把全城藥草都快買空啦`,
              `法師們正花重金請人採地脈樣本`,
            ],
          },
          {
            title: `靈脈潮峰引百名術士雲集${locA.name}，魔導論壇與尋晶潮並起`,
            fact: `${locA.name}魔力溢流達至峰值，各地法師湧入採購草藥，周邊地城靈晶產量倍增。`,
            body: `地脈溢流步入最璀璨的高峰期，來自四方的術士與煉金學者擠滿了${locA.name}旅棧。${dungeon ? `鄰近的${dungeon.name}更因靈氣灌注析出大量高純度魔晶，吸引冒險者蜂擁探索。` : '城郊林野間亦處處可見發光魔石。'}\n\n當地魔法物品折扣誘人、草藥與公會採樣懸賞則居高不下，堪稱法師與商販的雙重盛宴。`,
            bubbles: [
              `${locA.name}旅棧全住滿了戴尖帽的法師`,
              `${dungeon ? `${dungeon.name}裡到處是發光寶材` : '城郊石頭都在發藍光'}`,
              `這時候倒賣草藥跟卷軸簡直穩賺`,
            ],
          },
          {
            title: `${locA.name}地脈靈光緩緩歸藏，法師工坊滿載成果散會`,
            fact: `地脈潮汐自然回落，${locA.name}魔力歸復平穩，法材與草藥價格漸次恢復常態。`,
            body: `隨著星象推移，持續兩月的靈脈溢流如潮水般優雅退去。${circle}宣告採樣圓滿收官，外地術士帶著滿滿筆記與附魔成品陸續返程，${locA.name}街頭的魔導與草藥行情隨之回穩。`,
            bubbles: [
              `${locA.name}街上的藍光慢慢淡下去囉`,
              `外地法師退房，酒館終於有空位了`,
              `這波魔潮讓不少學徒直接出師了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你協助${circle}完成關鍵地脈節點校準，令這場靈光潮化作造福一方的豐收。`,
          npc_heroes: `幾隊精明冒險者替學者護送了珍稀靈晶樣本，成就一樁學界美談。`,
          faction: `${stage.factionName}順勢將溢流魔力引入城防結界充能，可保數年無虞。`,
          natural: `地脈靈泉隨著月相更迭自然回歸常軌，留下一批價廉物美的附魔精品。`,
        },
      }
    },
  },

  {
    id: 'mana_dungeon_surge',
    category: 'mana_anomaly',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 11,
    requireDungeon: true, // 嚴格要求該大區存在開放的非園區地城！
    build(ctx) {
      const { stage, locA, dungeon, tier, rng, uidBase } = ctx
      const dung = dungeon!
      const monster = pickRealMonsterForStage(stage, dung, rng)
      const trigger = pickFrom(rng, [
        `深層封印紋章磨損令狂躁魔能外洩`,
        `地下暗流沖破古祭壇喚醒沉眠魔素`,
        `地脈逆流貫穿${dung.name}激化巢穴魔物`,
        `不明秘能結晶在深層劇烈增殖引發共振`,
      ])
      const drop = tierDungeonDrop(tier, rng)
      const enc = tierEncounterUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const monMult = tierMultUp(tier, rng)

      return {
        locationIds: [dung.id, locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_dung`,
            kind: 'dungeon_state',
            scope: 'location',
            targetId: dung.id,
            subKey: 'surge',
            value: drop,
            badgeText: `${dung.name}魔能湧動・掉落 ${signedPct(drop)}`,
          },
          {
            id: `${uidBase}_enc`,
            kind: 'encounter_rate',
            scope: 'region',
            targetId: stage.region.id,
            value: enc,
            badgeText: `${stage.region.name}外溢魔物 ${signedPct(enc)}`,
          },
          {
            id: `${uidBase}_mon`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'monster',
            value: monMult,
            badgeText: `${locA.name}異化素材急購 ${signedPct(monMult)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}清剿地城懸賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          dung.name,
          {
            title: `${dung.name}深層魔潮翻湧，${monster.name}異化躁動、賞金大漲`,
            fact: `${dung.name}因${trigger}爆魔潮，${monster.name}活躍外溢，戰利品與${locA.name}清剿賞金齊漲。`,
            body: `冒險者公會拉響警鈴！位於${stage.region.name}的${dung.name}突發異常魔能噴湧，據勘查係因${trigger}，洞窟內的${monster.name}群受狂躁魔素刺激變得格外兇悍，甚至有零星個體游出洞口。\n\n危中伴隨厚利——異化魔物體內凝結出高價魔核，${locA.name}商行與公會同步調高怪物素材收購價與清剿報酬，吸引無數硬漢整裝待發。`,
            bubbles: [
              `${dung.name}裡頭魔力暴走啦！`,
              `異化的${monster.name}掉的素材超值錢`,
              `${locA.name}公會清剿賞金漲了一大截`,
            ],
          },
          {
            title: `${dung.name}魔潮湧至淺層，${locA.name}急組百人聯隊壓制`,
            fact: `${dung.name}魔能共振邁入高潮，${monster.bossName}頻現深層，清剿懸賞與素材價雙雙觸頂。`,
            body: `狂躁魔潮沿著坑道湧上淺層，甚至傳出${monster.bossName}在深處嘶鳴震石的駭人目擊。${locA.name}公會執事緊急加碼懸賞並廣發緊急通告，呼籲高階冒險隊聯手入洞壓制，趁勢收割豐厚異變掉落。`,
            bubbles: [
              `聽說${monster.bossName}在${dung.name}鬧翻天`,
              `${locA.name}收異化素材收得眼睛都紅了`,
              `沒備齊藥水可別硬闖${dung.name}`,
            ],
          },
          {
            title: `${dung.name}魔潮退散重歸平靜，戰利品湧入${locA.name}坊市`,
            fact: `${dung.name}魔能潮汐終於消退，外溢${monster.name}被逐一清空，當地素材市價回落。`,
            body: `經過月餘高強度清剿，${dung.name}的異常魔素終於耗盡回落，洞口警戒線正式解除。滿載而歸的冒險團紛紛在${locA.name}慶功變現，大量怪物素材流入市面使價格趨於實惠。`,
            bubbles: [
              `${dung.name}的魔潮總算壓下去了`,
              `${locA.name}坊市裡怪物素材便宜不少`,
              `這回進${dung.name}的冒險隊全都發了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你深入${dung.name}直擊異動源頭，親手終結這場魔潮並收穫公會滿堂喝采。`,
          npc_heroes: `多支來自${locA.name}的精銳小隊輪番清層，成功將暴走魔群壓回深處。`,
          faction: `${stage.factionName}派來符文工師修補封印，配合衛隊徹底清退了外溢魔物。`,
          natural: `狂躁魔素在劇烈燃燒兩月後自行衰退，${dung.name}重歸往日幽靜。`,
        },
      }
    },
  },

  {
    id: 'mana_aurora_resonance',
    category: 'mana_anomaly',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 6,
    weight: 9,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const circle = makeOrgName(rng, 'arcane')
      const trigger = pickFrom(rng, [
        '罕見七彩高空極光懸掛夜幕七日不散',
        '雙星連珠映照大地析出微光元素晶砂',
        '高天風暴帶下無害星輝微粒覆蓋山原',
        '古天文台預言的「銀冕星雨」如期劃過天穹',
      ])
      const magUp = tierMultUp(tier, rng)
      const metDown = tierMultDown(tier, rng)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_magic`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: 'magic',
            value: magUp,
            badgeText: `${stage.region.name}星象法材熱銷 ${signedPct(magUp)}`,
          },
          {
            id: `${uidBase}_metal`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'metal',
            value: metDown,
            badgeText: `${locA.name}析出晶礦金屬 ${signedPct(metDown)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}星象採集賞金 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${stage.region.name}夜空現罕見星輝極光，${circle}高價收購魔導法器`,
            fact: `${stage.region.name}因${trigger}掀觀星熱潮，魔法物品看漲、${locA.name}星砂礦石走低。`,
            body: `這幾夜若抬頭望向${stage.region.name}天際，必將被壯麗絕倫的奇景震撼——因${trigger}，整片夜空如流淌著銀紫紗幔，令旅人紛紛駐足仰望。\n\n${circle}等學派趁此百年難遇的星象窗口大開實驗爐，瘋狂收購魔導法器與施法卷軸；與此同時，山坡岩面析出的大量微光礦砂讓${locA.name}原礦供應大增、價格親民。`,
            bubbles: [
              `昨晚${locA.name}頭頂的極光美呆了`,
              `${circle}高價收魔導卷軸跟水晶呢`,
              `${locA.name}山坡撿到好多發亮礦砂`,
            ],
          },
          {
            title: `星輝共振引發大陸學界盛會，${locA.name}夜市徹夜不眠`,
            fact: `星象奇景進入極盛期，各國學者與商賈湧入${locA.name}，法材溢價與採集委託雙雙攀高。`,
            body: `奇幻天象吸引了半個大陸的觀星客、吟遊詩人與鍛造學徒雲集${locA.name}。城中廣場每晚自發辦起星光夜市，法師們不惜重金搶購魔法物品，公會亦張貼大批護送觀星隊的輕鬆高薪委託。`,
            bubbles: [
              `${locA.name}星光夜市熱鬧得像過節`,
              `帶魔法物品來${locA.name}賣賺翻了`,
              `吟遊詩人全在搶著寫極光新歌`,
            ],
          },
          {
            title: `銀紫星幕漸次隱入長夜，${locA.name}留下滿城奇聞佳話`,
            fact: `極光星象圓滿謝幕，觀星人潮散去，${stage.region.name}魔導與金屬市價回歸平穩。`,
            body: `隨著星軌緩緩錯開，懸掛${stage.region.name}兩月之久的璀璨天幕終於悄然隱沒。旅棧客商帶著星砂紀念品滿意離去，法材與礦石行情也逐步回到日常軌跡。`,
            bubbles: [
              `極光散了，真叫人捨不得`,
              `${locA.name}的法師們都收穫滿滿`,
              `聽說這回極光會被畫進史書裡`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在極光盛會期間完成多筆關鍵採樣與護送委託，名字被寫進${circle}的觀星紀要。`,
          npc_heroes: `幾隊冒險者在城郊險峰採回最純淨的星砂標本，賣出令人稱羨的天價。`,
          faction: `${stage.factionName}順勢舉辦星光慶典大收商稅，賓主盡歡。`,
          natural: `星象依循古老天律自然落幕，留給${locA.name}一季難忘的銀紫夜色。`,
        },
      }
    },
  },

  {
    id: 'mana_bs_astral_convergence',
    category: 'mana_anomaly',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 15,
    weight: 10,
    build(ctx) {
      const { stage, locA, dungeon, rng, uidBase } = ctx
      const monster = pickRealMonsterForStage(stage, dungeon, rng)
      const trigger = pickFrom(rng, [
        '蒼穹星軌交錯降下千丈紫金星柱貫入大地',
        '太古秘能潮汐自地底深層倒捲蒼穹',
        '一顆泛著星銀尾焰的古紀元隕晶墜落荒原',
        '七重魔力環帶在天頂重疊掀起全大陸靈能共振',
      ])
      const magMult = tierMultUp('black_swan', rng)
      const monMult = rollFloat(rng, 1.4, 1.56)
      const encMult = tierEncounterUp('black_swan', rng)
      const qMult = tierQuestMult('black_swan', rng)
      const danger = tierDanger('black_swan', rng)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_magic`,
          kind: 'price_mult',
          scope: 'global',
          subKey: 'magic',
          value: magMult,
          badgeText: `星能潮汐・全大陸魔法物品 ${signedPct(magMult)}`,
        },
        {
          id: `${uidBase}_mon`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'monster',
          value: monMult,
          badgeText: `${stage.region.name}星化素材暴漲 ${signedPct(monMult)}`,
        },
        {
          id: `${uidBase}_enc`,
          kind: 'encounter_rate',
          scope: 'region',
          targetId: stage.region.id,
          value: encMult,
          badgeText: `${stage.region.name}星輝魔物暴增 ${signedPct(encMult)}`,
        },
        {
          id: `${uidBase}_danger`,
          kind: 'travel_danger',
          scope: 'region',
          targetId: stage.region.id,
          value: danger,
          badgeText: `${stage.region.name}魔能風暴・危險 +${danger}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'region',
          targetId: stage.region.id,
          value: qMult,
          badgeText: `${stage.region.name}星潮急募懸賞 ${signedPct(qMult)}`,
        },
      ]
      if (dungeon) {
        const drop = tierDungeonDrop('black_swan', rng)
        modifiers.push({
          id: `${uidBase}_dung`,
          kind: 'dungeon_state',
          scope: 'location',
          targetId: dungeon.id,
          subKey: 'anomaly',
          value: drop,
          badgeText: `${dungeon.name}星核異變・戰利品 ${signedPct(drop)}`,
        })
      }

      return {
        locationIds: dungeon ? [locA.id, dungeon.id] : [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          'black_swan',
          locA.name,
          {
            title: `蒼穹星軌交錯！${stage.region.name}捲起狂暴魔力潮汐，全大陸法材沸騰`,
            fact: `${stage.region.name}因${trigger}爆魔力大潮，全大陸魔法物品暴漲、${monster.name}受激星化。`,
            body: `昨夜子時，埃隆迪亞全境皆目睹了足以載入史冊的天地奇變！位於${stage.region.name}的${locA.name}上空因${trigger}，磅礴的秘能餘波瞬間震盪大陸每一座法師塔與公會水晶球。\n\n受濃烈星輝浸染，當地${monster.name}群迅速出現狂躁星化異變${dungeon ? `，${dungeon.name}更成為全大陸尋星客趨之若鶩的險絕寶窟` : ''}。全大陸魔法物品與當地星化素材價格一夜狂飆，跨國冒險團正火速集結！`,
            bubbles: [
              `昨晚天上那道紫金光柱你看見沒！`,
              `全大陸的法杖跟卷軸價錢都炸了`,
              `${stage.region.name}的${monster.name}全發光變異啦`,
              `${locA.name}公會賞金開到史無前例！`,
            ],
          },
          {
            title: `星能脈衝席捲${locA.name}全境，萬名術士與豪傑競逐異化魔核`,
            fact: `魔力潮汐邁入巔峰脈動，${stage.region.name}險象環生而財富驚人，法材與懸賞雙雙登頂。`,
            body: `狂暴星能未見衰退，反而在第二個月迸發節律脈衝。諸國大法師與矮人鍛師齊聚${locA.name}競價收購星化魔核與高階法材，官道與荒野間異化魔物四處遊蕩，公會紅榜報酬已攀升至前所未有的高度。`,
            bubbles: [
              `一塊星化魔核在${locA.name}能換一座宅子`,
              `法師跟鐵匠為搶星塵差點在街上打起來`,
              `這月敢闖${stage.region.name}的都是狠角色`,
            ],
          },
          {
            title: `星軌錯離魔潮漸息，星鍛法器流入大陸開啟新風尚`,
            fact: `狂暴星能被聯手導流收束，${stage.region.name}重歸安穩，大批新製法材帶動市價溫和回落。`,
            body: `在諸國法師團築起導流晶陣後，撼動大陸兩個月的星能潮汐終於緩緩退去。受此橫財滋養，一批融合星塵的精緻魔導器陸續問世，全大陸魔法物品行情亦隨供應增加漸次平復。`,
            bubbles: [
              `星潮終於退了，總算能睡個安穩覺`,
              `市集出現好多帶星光的便宜新卷軸`,
              `這場星能大潮夠說書人講十年了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在星能脈衝最狂烈之際冒險穩住核心節點，威名被載入大陸編年史首頁。`,
          npc_heroes: `來自諸國的傳奇小隊聯手清退星化魔潮，護送學者團完成最後一道收束儀式。`,
          faction: `${stage.factionName}與大陸法師行會締約共築導流陣，將狂暴星能轉為長遠寶藏。`,
          natural: `星軌緩緩錯開後狂潮自行平息，留給${stage.region.name}一片璀璨的星塵礦床。`,
        },
      }
    },
  },

  // ==========================================================================
  // 四、商貿與產業波瀾（trade）
  // ==========================================================================
  {
    id: 'trade_guild_fair',
    category: 'trade',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 4,
    weight: 11,
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const org = makeOrgName(rng, 'merchant')
      const comm = pickCommoditiesForStage(stage, rng, ['liquor', 'luxury', 'clothing', 'goods'], ['metal', 'cloth', 'leather', 'wood', 'grain'])
      const trigger = pickFrom(rng, [
        `${org}牽頭舉辦三年一度的跨區百貨大展`,
        `${stage.factionName}宣布限時免除入市交易稅一月`,
        `南北大商隊不約而同擇吉日齊聚城中開棚拍賣`,
        `名匠展會與美食佳釀節同月盛大揭幕`,
      ])
      const up = tierMultUp(tier, rng)
      const down = tierMultDown(tier, rng)
      const safeEnc = tier === 'common' ? 0.8 : 0.72
      const qMult = rollFloat(rng, 1.12, tier === 'common' ? 1.22 : 1.32)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_surplus`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: comm.surplus,
          value: down,
          badgeText: `${locA.name}展會特惠・${comm.surplusName} ${signedPct(down)}`,
        },
        {
          id: `${uidBase}_demand`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: comm.primary,
          value: up,
          badgeText: `${locA.name}會期熱銷・${comm.primaryName} ${signedPct(up)}`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'location',
          targetId: locA.id,
          value: qMult,
          badgeText: `${locA.name}商會護衛酬勞 ${signedPct(qMult)}`,
        },
      ]
      if (route) {
        modifiers.push({
          id: `${uidBase}_road`,
          kind: 'encounter_rate',
          scope: 'route',
          targetId: route.key,
          value: safeEnc,
          badgeText: `${locA.name}—${peer.name}巡護加強・遇敵 ${signedPct(safeEnc)}`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}盛大啟幕跨區博覽市集，${comm.surplusName}大跌${comm.primaryName}熱賣`,
            fact: `${locA.name}因${trigger}商賈雲集，${comm.surplusName}特惠、${comm.primaryName}看漲、官道巡護增強。`,
            body: `彩旗高懸、車馬如龍！${stage.region.name}重鎮${locA.name}本月迎來盛況空前的商貿盛會，起因係${trigger}。來自四面八方的行商支起連綿數里的彩布大棚，叫賣聲徹夜不息。\n\n大量產地直供的${comm.surplusName}以極具誘惑力的批發價傾銷，而湧入城中的富商客旅卻把酒館與坊市裡的${comm.primaryName}買到節節上漲，正是精明行商雙向套利的黃金檔期！`,
            bubbles: [
              `${locA.name}辦大市集，整條街張燈結綵`,
              `${locA.name}的${comm.surplusName}便宜到像白送`,
              `帶${comm.primaryName}去${locA.name}能賣個好價`,
              `通往${locA.name}的大道巡兵特別多`,
            ],
          },
          {
            title: `${locA.name}商會拍賣會掀高潮，異域豪客一擲千金搶購${comm.primaryName}`,
            fact: `大展步入壓軸競拍月，${locA.name}${comm.primaryName}價再走高，${org}增聘護商隊伍。`,
            body: `博覽市集邁入最熱鬧的壓軸拍賣期，多家老牌行會亮出壓箱底的珍稀樣貨，連鄰近${peer.name}的豪紳也紛至沓來。${comm.primaryName}行情水漲船高，${comm.surplusName}的批發折讓依然誘人，${org}同時向公會加碼招募高薪押運護衛。`,
            bubbles: [
              `${org}在${locA.name}辦的拍賣會擠爆了`,
              `${locA.name}旅店連柴房都租出去啦`,
              `這趟商會讓${peer.name}商隊賺翻了`,
            ],
          },
          {
            title: `${locA.name}百貨大展圓滿收攤，清倉尾貨惠及街坊`,
            fact: `跨區商會順利落幕，行商分批啟程返鄉，${locA.name}市價溫和回歸平日水位。`,
            body: `伴隨閉幕鐘聲敲響，持續兩月的${locA.name}博覽大展圓滿收官。各路客商趁離城前將零散尾貨小幅折價出清，街坊百姓歡喜撿漏，商道與物價重新歸於從容。`,
            bubbles: [
              `${locA.name}大集散場了，街上清靜不少`,
              `撤攤前撿了幾件超便宜的尾貨`,
              `大家都盼著明年${org}再辦一場`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在博覽會期間大展商才並協助維持秩序，成為${org}座上賓。`,
          npc_heroes: `幾隊精明冒險者護送壓軸拍品平安進城，拿下一筆豐厚分紅。`,
          faction: `${stage.factionName}靠這場盛會充盈了庫銀，並與鄰邦簽下長期通商約。`,
          natural: `繁華市集隨著季節更替自然收官，為${locA.name}留下滿滿口碑與人氣。`,
        },
      }
    },
  },

  {
    id: 'trade_merchant_price_war',
    category: 'trade',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 5,
    weight: 10,
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const org1 = makeOrgName(rng, 'merchant')
      let org2 = makeOrgName(rng, 'merchant')
      if (org2 === org1) org2 = '金秤商盟'
      const comm = pickCommoditiesForStage(stage, rng, ['cloth', 'metal', 'leather', 'liquor', 'luxury', 'goods', 'herb'])
      const trigger = pickFrom(rng, [
        `${org1}與${org2}為爭奪主街獨營權爆發割喉削價戰`,
        `兩大商號因一筆期貨毀約反目、互相傾銷庫存`,
        `新興商幫高調進駐${locA.name}直接腰斬老牌貨棧報價`,
        `商會會長改選落幕引發兩派商號惡性搶貨`,
      ])
      const down = tierMultDown(tier, rng)
      const up = tierMultUp(tier, rng)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_a`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: comm.primary,
          value: down,
          badgeText: `${locA.name}商戰傾銷・${comm.primaryName} ${signedPct(down)}`,
        },
        {
          id: `${uidBase}_b`,
          kind: 'price_mult',
          scope: peer.id !== locA.id ? 'location' : 'region',
          targetId: peer.id !== locA.id ? peer.id : stage.region.id,
          subKey: comm.primary,
          value: up,
          badgeText: `${peer.id !== locA.id ? peer.name : stage.region.name}${comm.primaryName}搶貨 ${signedPct(up)}`,
        },
      ]

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${org1}與${org2}在${locA.name}開打價格戰！${comm.primaryName}驚現誇張價差`,
            fact: `${locA.name}因${trigger}，本城${comm.primaryName}跳水甩賣，${peer.name}卻高價搶收。`,
            body: `全城商賈都在看這場好戲！${locA.name}坊市近來硝煙味十足，起因係${trigger}。兩家財大氣粗的商行你降一成、我砍兩成，把${locA.name}的${comm.primaryName}硬生生打成跳樓白菜價。\n\n更妙的是，兩方為了補倉竟同時派買手赴${peer.name}高價掃貨，硬是在兩城間撕開一道令跑商客喜出望外的黃金價差！`,
            bubbles: [
              `${org1}跟${org2}打價格戰打紅眼了`,
              `${locA.name}的${comm.primaryName}便宜得離譜`,
              `倒一車${comm.primaryName}去${peer.name}穩發財`,
            ],
          },
          {
            title: `兩大商行白熱化對賭，${locA.name}與${peer.name}間跑商馬車晝夜不停`,
            fact: `價格戰進入決戰月，${locA.name}${comm.primaryName}跌破底價而${peer.name}溢價再攀新高。`,
            body: `${org1}與${org2}誰也不肯先低頭，甚至在城門外掛出巨幅降價布幡互相叫陣。機靈的流浪商旅與冒險者早已嗅到商機，晝夜往返${locA.name}與${peer.name}之間搬運${comm.primaryName}，反倒成了這場商戰最大贏家。`,
            bubbles: [
              `兩家商行賠本賺吆喝，便宜了跑商客`,
              `從${locA.name}拉貨去${peer.name}趟趟爆賺`,
              `聽說行會長老氣得鬍子都歪了`,
            ],
          },
          {
            title: `${org1}與${org2}元氣大傷握手停戰，${comm.primaryName}價差收斂`,
            fact: `兩大商行在行會調停下協議劃分市場，${locA.name}與${peer.name}行情漸趨一致。`,
            body: `燒光兩月現銀後，${org1}與${org2}終於在商會長老撮合下簽署停戰協議，各自收起虧本價牌。瘋狂的雙向價差隨之合攏，留下坊間津津樂道的商戰段子。`,
            bubbles: [
              `${org1}跟${org2}燒錢燒不動，和解啦`,
              `白撿便宜的好日子到頭囉`,
              `前兩個月跑這趟線的人都買大宅了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你巧妙遊走於兩大商行之間促成貨源分流，既賺得荷包滿滿又贏盡人情。`,
          npc_heroes: `一批眼明手快的自由行商趁亂把兩城庫存搬空，逼得兩大商號不得不停手議和。`,
          faction: `${stage.factionName}商務署出面制定最低指導價，一紙公文叫停了惡性削價。`,
          natural: `兩方帳房見銀庫見底，默契十足地在同一天悄悄撤下特價招牌。`,
        },
      }
    },
  },

  {
    id: 'trade_raw_material_boom',
    category: 'trade',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 5,
    weight: 10,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const comm = pickCommoditiesForStage(stage, rng, ['grain', 'liquor', 'goods'], ['metal', 'wood', 'leather', 'herb', 'cloth'])
      const trigger = pickFrom(rng, [
        `工匠與採集隊在${locA.name}周邊意外尋獲超大型富產帶`,
        `氣候絕佳令本季${comm.surplusName}產量暴增逾倍`,
        `新改良的冶煉與加工工法大幅提高出貨效率`,
        `沉積多年的官辦倉棧一次清庫釋出大量存貨`,
      ])
      const down = tierMultDown(tier, rng)
      const up = tierMultUp(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_boom`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: comm.surplus,
            value: down,
            badgeText: `${locA.name}${comm.surplusName}豐產大跌 ${signedPct(down)}`,
          },
          {
            id: `${uidBase}_need`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: comm.primary,
            value: up,
            badgeText: `${locA.name}工潮急缺${comm.primaryName} ${signedPct(up)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}${comm.surplusName}迎來罕見大豐產，商客雲集催高${comm.primaryName}`,
            fact: `${locA.name}因${trigger}，${comm.surplusName}價格大幅下探，湧入的勞工推升${comm.primaryName}行情。`,
            body: `${locA.name}近來喜訊頻傳！由於${trigger}，滿載${comm.surplusName}的貨車接連湧入交易廣場，令此類物資價格顯著走低，吸引無數批發商前來抄底。\n\n然而數千名加班苦力與外地收貨客同時湧入，亦讓城中的${comm.primaryName}頓時供不應求，形成了「出城便宜、進城搶手」的罕見雙面行情。`,
            bubbles: [
              `${locA.name}今年${comm.surplusName}多到堆成山`,
              `去${locA.name}抄底${comm.surplusName}正合適`,
              `工匠加班把${locA.name}的${comm.primaryName}都買光了`,
            ],
          },
          {
            title: `${locA.name}豐產熱潮席捲鄰區，貨棧通宵裝車轉運四方`,
            fact: `${locA.name}${comm.surplusName}出貨達峰、價位最甜，同時高價收購外地運入的${comm.primaryName}。`,
            body: `這波產能熱潮持續發酵，${locA.name}各大貨棧幾乎晝夜不息地打包裝箱。精明商隊紛紛裝滿${comm.primaryName}進城高賣，回程再裝滿超低價的${comm.surplusName}外銷，一去一回賺得盆滿缽滿。`,
            bubbles: [
              `${locA.name}城門外貨車排了半里長`,
              `一來一回跑${locA.name}能賺雙重差價`,
              `工人們口袋鼓了，酒館天天爆滿`,
            ],
          },
          {
            title: `${locA.name}轉入配額穩產，豐收季圓滿落幕`,
            fact: `${locA.name}行會宣布啟動配額管理，${comm.surplusName}與${comm.primaryName}價位平穩回常。`,
            body: `為避免市價過度波動，${stage.factionName}會同當地行會正式頒布穩產配額。連月忙碌的工匠迎來輪休慶功，${locA.name}各類商品價格緩步回歸平日平衡。`,
            bubbles: [
              `${locA.name}設了配額，價錢回穩啦`,
              `這季大豐產讓全城人都肥了一圈`,
              `行會擺了三日慶功席請大家吃喝`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你協助疏通多批外運貨車並補上城內急需物資，贏得${locA.name}商會高規格禮遇。`,
          npc_heroes: `大批冒險者受雇押送超額貨車安抵鄰邦，讓這場豐收季圓滿收成。`,
          faction: `${stage.factionName}妥善規劃稅收與配額，將一時豐產轉化為長遠基業。`,
          natural: `隨著高產期自然結束，貨棧庫存漸次消化，城鎮重歸井然有序。`,
        },
      }
    },
  },

  {
    id: 'trade_tariff_smuggling',
    category: 'trade',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 9,
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const comm = pickCommoditiesForStage(stage, rng, ['luxury', 'liquor', 'cloth', 'magic'])
      const trigger = pickFrom(rng, [
        '稅務督辦突然頒布三成臨時過境重稅',
        '海關查獲巨額逃稅私貨遂全面升級抽檢',
        '兩城因商稅互惠條款破裂互徵報復關稅',
        '官府急籌修城軍費向高價商貨加收特別釐金',
      ])
      const up = tierMultUp(tier, rng)
      const fare = tierFareUp(tier, rng)
      const alert = tier === 'common' ? 1 : 2

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_tax`,
          kind: 'price_mult',
          scope: 'location',
          targetId: locA.id,
          subKey: comm.primary,
          value: up,
          badgeText: `${locA.name}重稅推高${comm.primaryName} ${signedPct(up)}`,
        },
        {
          id: `${uidBase}_alert`,
          kind: 'alert_mod',
          scope: 'location',
          targetId: locA.id,
          value: alert,
          badgeText: `${locA.name}關卡緝私盤查 +${alert}`,
        },
      ]
      if (route) {
        modifiers.push({
          id: `${uidBase}_fare`,
          kind: 'route_fare_mult',
          scope: 'route',
          targetId: route.key,
          value: fare,
          badgeText: `${locA.name}—${peer.name}過關旅費 ${signedPct(fare)}`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId],
        modifiers,
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}突祭重稅嚴查私貨，${comm.primaryName}應聲看漲`,
            fact: `${locA.name}因${trigger}，城門緝私警戒上升、${comm.primaryName}價漲、旅費微增。`,
            body: `一紙蓋滿火漆的稅令貼上${locA.name}城門，引得滿城商販叫苦連天！起因係${trigger}，稅吏隨即在入城關卡逐車翻查帳簿，連帶令往返${peer.name}的車船資費水漲船高。\n\n商行無奈將稅負轉嫁至零售價，城內${comm.primaryName}價格立時上揚，暗巷裡的私貨傳聞也隨之甚囂塵上。`,
            bubbles: [
              `${locA.name}城門查稅查到連草鞋都翻`,
              `${locA.name}的${comm.primaryName}一夜貴了好多`,
              `這回稅吏可把行商們惹毛啦`,
            ],
          },
          {
            title: `商會罷市抗議疊加暗巷走私，${locA.name}稅務風波白熱化`,
            fact: `重稅爭議持續發酵，${locA.name}關卡嚴查未鬆、${comm.primaryName}溢價達頂。`,
            body: `面對居高不下的過境稅，多家商號聯名遞交抗議書並縮減進貨量，令${locA.name}市面的${comm.primaryName}愈發緊俏。城防衛兵則夜夜巡查城牆暗渠嚴防走私，街頭氣氛頗為微妙。`,
            bubbles: [
              `大商會聯名上書要砍掉新稅令`,
              `最近${locA.name}入城盤查特別嚴格`,
              `${comm.primaryName}價錢都快衝破屋頂了`,
            ],
          },
          {
            title: `${stage.factionName}折衷下調商稅，${locA.name}關卡放寬貨物重流`,
            fact: `官商達成妥協撤銷臨時重稅，${locA.name}關卡恢復常態、${comm.primaryName}價位回落。`,
            body: `在商會與議事廳多番拉鋸後，${stage.factionName}宣布取消臨時加徵的重稅，改以溫和定額牌照費替代。城門盤查隨即放寬，積壓在城外的商車魚貫入市，價位迅速降溫。`,
            bubbles: [
              `${locA.name}那道苛稅總算撤銷啦`,
              `城門不嚴查了，車隊全開進城了`,
              `${comm.primaryName}終於恢復公道價`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你居中斡旋並揭發趁機苛扣的貪吏，促成官商提前達成減稅協議。`,
          npc_heroes: `幾位熟諳律法與江湖規矩的冒險者協助商會拿出關鍵帳證，逼退了失當稅令。`,
          faction: `${stage.factionName}高層審時度勢收回重稅成命，迅速安撫了商界怨氣。`,
          natural: `稅收不增反減的事實讓稅務署自知理虧，臨時稅令期滿後悄然作廢。`,
        },
      }
    },
  },

  {
    id: 'trade_bs_continental_shock',
    category: 'trade',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 14,
    weight: 9,
    build(ctx) {
      const { stage, locA, locB, route, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const org = makeOrgName(rng, 'merchant')
      const comm = pickCommoditiesForStage(stage, rng, ['luxury', 'cloth', 'metal'], ['metal', 'cloth', 'grain'])
      const trigger = pickFrom(rng, [
        `掌控半數跨區匯票的「${org}」突傳銀庫擠兌停兌`,
        '多國同時宣布重鑄銀幣成色引發大陸匯率劇震',
        '三大跨海商盟在談判桌決裂並互相凍結信用票據',
        '巨額遠洋商隊假票案東窗事發震撼大陸金融界',
      ])
      const upGlobal = tierMultUp('black_swan', rng)
      const downRegion = tierMultDown('black_swan', rng)
      const qMult = tierQuestMult('black_swan', rng)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId, stage.rivalFactionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_glux`,
            kind: 'price_mult',
            scope: 'global',
            subKey: comm.primary,
            value: upGlobal,
            badgeText: `匯兌震盪・全大陸${comm.primaryName} ${signedPct(upGlobal)}`,
          },
          {
            id: `${uidBase}_rdown`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: comm.surplus,
            value: downRegion,
            badgeText: `${stage.region.name}拋貨變現・${comm.surplusName} ${signedPct(downRegion)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: stage.region.id,
            value: qMult,
            badgeText: `${stage.region.name}現銀押運懸賞 ${signedPct(qMult)}`,
          },
          {
            id: `${uidBase}_alert`,
            kind: 'alert_mod',
            scope: 'location',
            targetId: locA.id,
            value: 1,
            badgeText: `${locA.name}防擠兌治安戒備 +1`,
          },
        ],
        stageScripts: makeStageScripts(
          'black_swan',
          locA.name,
          {
            title: `大陸匯兌風暴爆發！${locA.name}商盟重組引發全境超級價差`,
            fact: `因${trigger}，全大陸${comm.primaryName}暴漲保值，${stage.region.name}${comm.surplusName}急拋跳水！`,
            body: `一則足以讓全大陸帳房失眠的特大商訊自${locA.name}炸開！起因竟是${trigger}，短短三日便令多國錢莊暫停跨城匯票承兌，行商人人改認實打實的現銀與硬通貨。\n\n恐慌之下，全大陸${comm.primaryName}遭瘋狂搶購保值而暴漲；反觀風暴中心的${stage.region.name}商行急需籌措現銀，被迫將大批${comm.surplusName}折價大甩賣，同時重金透過公會招募現銀押運護衛！`,
            bubbles: [
              `${org}出大事，全大陸商界炸鍋了！`,
              `大家瘋搶${comm.primaryName}保值，漲瘋啦`,
              `${stage.region.name}的${comm.surplusName}急著變現大跳水`,
              `公會押運現銀的賞金高得嚇人`,
            ],
          },
          {
            title: `諸國錢莊緊急注資接盤，大陸迎來十年一遇超級套利潮`,
            fact: `匯兌重組邁入高潮，${comm.primaryName}與${comm.surplusName}雙向價差擴至極限，押運委託爆棚。`,
            body: `在最初的慌亂過後，各國大錢莊開始聯手清點壞帳並重組商盟。這段新舊票據交替的空窗期催生出大陸十年難遇的超級套利窗口：懂得在${stage.region.name}低收${comm.surplusName}、高出${comm.primaryName}的冒險商旅日進斗金，而押運現銀車隊的公會委託報酬更是節節攀高。`,
            bubbles: [
              `有本金的跑商這月都賺成豪紳了`,
              `${locA.name}錢莊門口全排著換白鸛的人`,
              `押一趟現銀車比打巨龍還賺錢`,
            ],
          },
          {
            title: `新大陸聯保商盟掛牌運作，匯兌風暴平息市價回穩`,
            fact: `諸國共保的新匯票體系啟用，商界信心重聚，全大陸物價與貿易秩序逐步回穩。`,
            body: `隨著${stage.factionName}與多國財署共同背書的聯保商盟正式掛牌，席捲全境的匯兌風暴終於畫下句點。各城商行恢復正常進銷，先前劇烈拉開的商品價差亦溫和回歸理性。`,
            bubbles: [
              `新商盟成立，匯票又能照常換錢了`,
              `這場金融大震盪總算熬過去啦`,
              `市場回穩，物價不再一天三變囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在匯兌最混亂之際護送關鍵清帳現銀安抵${locA.name}，助新商盟一舉立信天下。`,
          npc_heroes: `數支信譽卓著的冒險團充當現銀信使，為諸國錢莊搭起了救命橋梁。`,
          faction: `${stage.factionName}聯合${stage.rivalFactionName}財署緊急擔保承兌，迅速穩住全大陸商脈。`,
          natural: `經歷一輪殘酷的兼併洗牌後，倖存商行重新建立起更謹慎的信用秩序。`,
        },
      }
    },
  },

  // ==========================================================================
  // 五、冒險、地城與魔物動態（adventurer）
  // ==========================================================================
  {
    id: 'adv_dungeon_cave_in',
    category: 'adventurer',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 11,
    requireDungeon: true, // 嚴格要求存在真實開放地城！
    build(ctx) {
      const { stage, locA, dungeon, tier, rng, uidBase } = ctx
      const dung = dungeon!
      const monster = pickRealMonsterForStage(stage, dung, rng)
      const merc = makeOrgName(rng, 'merc')
      const trigger = pickFrom(rng, [
        `地下暗河淘空支撐岩柱引發中段塌方`,
        `尋寶爆破意外震裂古舊坑道石頂`,
        `深層岩層滑移封住舊岔道並露出未知暗穴`,
        `連日滲水軟化拱門導致主通道大片落石`,
      ])
      const drop = tierDungeonDrop(tier, rng)
      const qMult = tierQuestMult(tier, rng)
      const hMult = tierMultUp(tier, rng)

      return {
        locationIds: [dung.id, locA.id],
        factionIds: ['guild', stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_dung`,
            kind: 'dungeon_state',
            scope: 'location',
            targetId: dung.id,
            subKey: 'collapsed',
            value: drop,
            badgeText: `${dung.name}塌方露暗道・戰利品 ${signedPct(drop)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}地城搜救賞格 ${signedPct(qMult)}`,
          },
          {
            id: `${uidBase}_herb`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'herb',
            value: hMult,
            badgeText: `${locA.name}傷藥緊俏 ${signedPct(hMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          dung.name,
          {
            title: `${dung.name}中段岩層塌方，${locA.name}公會急募搜救聯隊`,
            fact: `${dung.name}因${trigger}困住探險隊，${locA.name}公會加碼搜救賞金、傷藥看漲。`,
            body: `本月初，${stage.region.name}的${dung.name}傳來緊急求援信號！據先行撤出的斥候回報，因${trigger}，正深入勘探的「${merc}」兩支分隊與地面失聯。\n\n${locA.name}冒險者公會第一時間掛出加急搜救紅榜，除大幅調高當地委託報酬外，亦高價收購療傷藥水與解毒草藥。據悉塌方處亦露出了前所未見的古礦脈與密室，風險與機緣並存。`,
            bubbles: [
              `${dung.name}塌方了，公會急招搜救隊`,
              `${merc}有兩隊人困在${dung.name}裡`,
              `${locA.name}的療傷藥水貴了一大截`,
            ],
          },
          {
            title: `${dung.name}鑿開暗道驚醒${monster.name}巢群，清剿與搜救白熱化`,
            fact: `搜救鑿通副道卻驚動${dung.name}深處${monster.name}群，${locA.name}賞格與掉落報酬齊飆。`,
            body: `在工兵與冒險隊徹夜掘進下，總算鑿開一條直通受困岩棚的狹窄副道，確認多數成員仍有生還跡象。然而開鑿震動同時驚動了盤踞暗穴的${monster.name}大群，令救援戰線陡然升溫，${locA.name}公會緊急再度上調清剿與救人賞金！`,
            bubbles: [
              `${dung.name}炸開缺口把${monster.name}全吵醒了`,
              `${locA.name}公會又把搜救賞格調高了`,
              `聽說新暗道裡藏著不少古戰利品`,
            ],
          },
          {
            title: `${dung.name}受困者全數脫險，新加固坑道重新開放探索`,
            fact: `${dung.name}搜救圓滿落幕，工匠架好支撐木梁，${locA.name}藥價與委託逐步回穩。`,
            body: `伴隨最後一名受困隊員在歡呼聲中被拉出洞口，持續多日的${dung.name}搜救行動圓滿收官。矮人與當地工匠已加固新坑道，${locA.name}酒館今晚滿是劫後餘生請客暢飲的歡笑聲。`,
            bubbles: [
              `謝天謝地，${dung.name}受困的人都救出來了`,
              `${merc}在酒館請全場喝慶功酒呢`,
              `${locA.name}的傷藥總算回價了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你親赴${dung.name}打通關鍵岩壁並殺退圍攻魔物，將受困同僚平安帶回${locA.name}。`,
          npc_heroes: `數支銀級冒險隊與${merc}外援晝夜接力鑿道，順利救回全部受困探險者。`,
          faction: `${stage.factionName}調派工兵架起鋼木支撐架，一舉穩住坍塌段並封清魔巢。`,
          natural: `落石塵埃落定後，機敏的受困隊員憑藉剩餘火把自行尋得暗隙逃出生天。`,
        },
      }
    },
  },

  {
    id: 'adv_monster_migration',
    category: 'adventurer',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 10,
    build(ctx) {
      const { stage, locA, locB, route, dungeon, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const monster = pickRealMonsterForStage(stage, dungeon, rng)
      const trigger = pickFrom(rng, [
        `反常氣候驅使大批${monster.name}沿著水源與商道異常遷徙`,
        `荒野領地爭奪失敗令成群${monster.name}流竄至城郊官道`,
        `豐沛獵物與氣味引來罕見規模的${monster.name}族群聚集`,
        `深山震動嚇散了原本棲息遠野的${monster.name}巢穴`,
      ])
      const enc = tierEncounterUp(tier, rng)
      const monDown = tierMultDown(tier, rng)
      const wpnUp = rollFloat(rng, tier === 'common' ? 1.15 : 1.28, tier === 'common' ? 1.25 : 1.4)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: ['guild', stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_enc`,
            kind: 'encounter_rate',
            scope: route ? 'route' : 'region',
            targetId: route?.key ?? stage.region.id,
            value: enc,
            badgeText: `${stage.region.name}${monster.name}出沒 ${signedPct(enc)}`,
          },
          {
            id: `${uidBase}_mon`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'monster',
            value: monDown,
            badgeText: `${locA.name}獵獲湧入・素材 ${signedPct(monDown)}`,
          },
          {
            id: `${uidBase}_wpn`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'weapon',
            value: wpnUp,
            badgeText: `${locA.name}狩獵兵器需求 ${signedPct(wpnUp)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}狩獵清剿懸賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${stage.region.name}現罕見${monster.name}大遷徙，公會懸賞清道兵器熱銷`,
            fact: `${locA.name}周邊因${trigger}，遇敵率上升、兵器看漲、大量獵獲令怪物素材走低。`,
            body: `近期行經${locA.name}與${peer.name}一線的商旅皆面帶驚色——因${trigger}，往常鮮少成群露面的${monster.name}如今頻頻在官道兩側林野現蹤。\n\n${locA.name}冒險者公會已掛出大批清剿賞單，城中鐵匠鋪的兵器應聲熱賣；而隨著獵手們成車拖回戰利品，當地怪物素材價格反倒變得十分親民。`,
            bubbles: [
              `${locA.name}城外到處都是遷徙的${monster.name}`,
              `現在去${locA.name}收怪物素材超便宜`,
              `公會貼滿了清剿${monster.name}的紅榜`,
            ],
          },
          {
            title: `遷徙${monster.name}群逼近驛站，獵手大軍齊聚${locA.name}大展身手`,
            fact: `${monster.name}遷徙潮達至頂峰，${locA.name}清剿賞格再漲，狩獵行當熱火朝天。`,
            body: `遷徙獸群規模持續擴大，甚至有頭領級個體在驛站外嚎叫示威。來自鄰區的賞金獵人聞風而至，將${locA.name}擠得水洩不通，鐵匠鋪徹夜磨刀補箭，公會懸賞報酬亦攀上新高。`,
            bubbles: [
              `賞金獵人全擠到${locA.name}打${monster.name}啦`,
              `鐵匠鋪連舊短劍都賣脫銷了`,
              `這陣子走官道可得擦亮兵器`,
            ],
          },
          {
            title: `${monster.name}群北撤遠野，${stage.region.name}商道恢復安寧`,
            fact: `遷徙季告終加上連月驅離，${monster.name}群退回深野，${locA.name}行情回歸常態。`,
            body: `在獵手們連番驅趕與季節推移雙重作用下，成群的${monster.name}終於改道退入人跡罕至的深荒。官道恢復太平，酒館牆上多出不少誇張的狩獵紀念品。`,
            bubbles: [
              `${monster.name}群總算撤回老窩了`,
              `${locA.name}的商路又安全如常囉`,
              `這波狩獵潮讓不少新人賺到第一桶金`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你精準擊潰領頭魔獸，讓原本躁動的${monster.name}群迅速改道遠離${locA.name}。`,
          npc_heroes: `數支賞金狩獵團沿官道布下驅獸陣，順利將遷徙獸群導離商道。`,
          faction: `${stage.factionName}城衛軍聯合公會巡獵營沿線掃蕩，保住了農莊與驛站安全。`,
          natural: `隨著覓食季結束，${monster.name}群遵循本能自行遷離，城鎮重歸寧靜。`,
        },
      }
    },
  },

  {
    id: 'adv_grand_tournament',
    category: 'adventurer',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 6,
    weight: 10,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const merc = makeOrgName(rng, 'merc')
      const trigger = pickFrom(rng, [
        `${locA.name}冒險者公會承辦年度跨城演武大擂`,
        `${stage.factionName}慶祝建城紀念日廣邀四方豪傑比武奪魁`,
        `${merc}出資千枚金幣設下「無限制狩獵與格鬥大賽」`,
        '各國武館與冒險團齊聚舉辦友誼競技與名器鑑賞會',
      ])
      const wMult = tierMultUp(tier, rng)
      const liqMult = rollFloat(rng, tier === 'common' ? 1.18 : 1.3, tier === 'common' ? 1.28 : 1.42)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: ['guild', stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_wpn`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'weapon',
            value: wMult,
            badgeText: `${locA.name}大賽兵器熱銷 ${signedPct(wMult)}`,
          },
          {
            id: `${uidBase}_liq`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'liquor',
            value: liqMult,
            badgeText: `${locA.name}慶典美酒看漲 ${signedPct(liqMult)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}賽會特賞委託 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}跨城演武大擂揭幕！豪傑雲集、良兵美酒一夕熱銷`,
            fact: `${locA.name}因${trigger}萬人空巷，兵器與美酒價漲，公會同步加發賽會紅利。`,
            body: `鼓樂震天、旗幟蔽空！${stage.region.name}的${locA.name}中心廣場已搭起巍峨擂台，起因係${trigger}。無論是成名已久的金銀級老手，還是初出茅廬的熱血新秀，皆摩拳擦掌爭相報名。\n\n受觀賽人潮與選手備戰帶動，城內兵器、金瘡草藥與佳釀美酒銷量暴增，冒險者公會亦順勢推出高額賽會助興委託。`,
            bubbles: [
              `${locA.name}的跨城武擂開打啦！`,
              `各路高手全擠進${locA.name}搶頭彩`,
              `${locA.name}酒樓連站腳的位子都沒了`,
            ],
          },
          {
            title: `${locA.name}武擂決出八強！賭盤火熱、神兵利器炒上天價`,
            fact: `演武大賽進入白熱化決戰期，${locA.name}兵器美酒溢價登頂，觀賽商旅絡繹不絕。`,
            body: `連場精彩對決點燃全城熱情，八強名單出爐後街頭茶坊議論沸騰。選手們為求在決賽佔得先機不惜重金換裝，酒館則夜夜流水席不斷，將${locA.name}的兵器與美酒市價推上本季頂峰。`,
            bubbles: [
              `昨天那場八強賽刀光劍影太帥了`,
              `${locA.name}鍛匠鋪訂單排到下個月去`,
              `酒館老闆笑得合不攏嘴啦`,
            ],
          },
          {
            title: `${locA.name}武擂鳴金頒賞，返鄉選手清出備用兵甲`,
            fact: `演武大賽圓滿落幕，大批外地選手低價出手備用裝備，${locA.name}坊市重歸寧靜。`,
            body: `伴隨冠軍捧起象徵榮耀的銀環獎盃，本屆${locA.name}演武大擂在歡呼聲中畫下圓滿句點。陸續啟程返鄉的選手順手在坊市平價出手餘下裝備，給本地冒險者留下不少撿漏好機會。`,
            bubbles: [
              `${locA.name}武擂分出勝負，冠軍真猛`,
              `賽後坊市裡能淘到便宜好兵器`,
              `說書先生這下有新段子能講一整年`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在大賽期間展現不凡身手與風度，成為${locA.name}茶樓酒館傳頌的焦點人物。`,
          npc_heroes: `兩位來自不同大區的無名好手在決賽激戰百招後把酒言歡，成就今歲武林佳話。`,
          faction: `${stage.factionName}藉演武盛會大振聲威，順利與多支強大冒險團簽下合作盟約。`,
          natural: `喧騰兩月的武擂圓滿散場，豪傑各自踏上旅途，城鎮重新歸於從容。`,
        },
      }
    },
  },

  {
    id: 'adv_ancient_relic_rumor',
    category: 'adventurer',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 5,
    weight: 10,
    requireDungeon: true, // 嚴格要求存在真實開放地城！
    build(ctx) {
      const { stage, locA, dungeon, tier, rng, uidBase } = ctx
      const dung = dungeon!
      const trigger = pickFrom(rng, [
        `一名老旅人在酒館醉後洩漏${dung.name}藏有古紀元密庫的殘圖`,
        `退潮與岩裂讓${dung.name}深處一座封印石門重見天日`,
        `古籍學者破譯碑文指認${dung.name}留有失落秘寶`,
        `有新人小隊從${dung.name}帶出罕見古金徽章引爆全城熱議`,
      ])
      const drop = tierDungeonDrop(tier, rng)
      const goodsUp = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [dung.id, locA.id],
        factionIds: ['guild', stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_dung`,
            kind: 'dungeon_state',
            scope: 'location',
            targetId: dung.id,
            subKey: 'anomaly',
            value: drop,
            badgeText: `${dung.name}古秘室現蹤・掉落 ${signedPct(drop)}`,
          },
          {
            id: `${uidBase}_goods`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'goods',
            value: goodsUp,
            badgeText: `${locA.name}探險日用品 ${signedPct(goodsUp)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}勘探賞金 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          dung.name,
          {
            title: `${dung.name}驚傳現出古紀元秘室，尋寶客蜂擁湧入${locA.name}`,
            fact: `因${trigger}，${dung.name}掀尋寶熱潮、戰利品增幅，${locA.name}探險補給大漲。`,
            body: `${locA.name}的大小酒館近日全被同一個傳聞點燃——起因竟是${trigger}！消息像野火般傳遍周邊城鎮，短短數日便有數十支冒險隊背著行囊湧向${dung.name}。\n\n雖然真偽尚待驗證，但已有不少隊伍在深層撿獲意外珍品；${locA.name}雜貨鋪的繩索、乾糧與探險日用品瞬間被掃購一空，公會亦順勢推出測繪與勘探賞單。`,
            bubbles: [
              `聽說${dung.name}藏著古紀元秘庫！`,
              `${locA.name}的火把跟繩索全都賣斷貨`,
              `已經有人在${dung.name}摸出古金幣啦`,
            ],
          },
          {
            title: `尋寶熱潮席捲${dung.name}，各路強團角逐深層秘寶`,
            fact: `${dung.name}秘室線索愈發明朗，戰利品回報攀高，${locA.name}日用品與測繪賞格達峰。`,
            body: `第二個月的尋寶潮愈發火熱，連遠方大城的收藏家都派代理人進駐${locA.name}高價收購古物。${dung.name}內步步機緣亦步步驚心，補給商販與公會櫃檯忙得不可開交。`,
            bubbles: [
              `大城收藏家全跑來${locA.name}蹲古董`,
              `${dung.name}門口搭起一整排補給帳篷`,
              `想發橫財的這月全往${dung.name}鑽`,
            ],
          },
          {
            title: `${dung.name}古秘室寶藏易主，尋寶客漸散物價平復`,
            fact: `${dung.name}主要遺寶已被探明收走，尋寶人潮陸續退去，${locA.name}雜貨恢復平價。`,
            body: `隨著秘室核心遺物據傳已被神秘強隊取走，沸騰兩月的${dung.name}淘金熱終於降溫。外地尋寶客紛紛退房踏上新程，${locA.name}市集再度回復從容步調。`,
            bubbles: [
              `${dung.name}的大寶貝聽說被人挖走了`,
              `尋寶隊散了，${locA.name}終於不擠了`,
              `雜貨鋪清倉，探險用品便宜回正常`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你搶先一步破解${dung.name}古秘室機關並完好帶出珍貴典籍，聲名大噪。`,
          npc_heroes: `一支行事低調的資深考古冒險團成功揭開秘室面紗，將多數古物捐予學館。`,
          faction: `${stage.factionName}派駐學者完成碑文拓印並規範開採，順利平息了淘金混亂。`,
          natural: `秘室珍藏被各方瓜分殆盡後熱潮自然退燒，留下一段津津樂道的尋寶傳奇。`,
        },
      }
    },
  },

  {
    id: 'adv_bs_apex_awakening',
    category: 'adventurer',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 15,
    weight: 10,
    requireDungeon: true, // 嚴格要求該大區存在真實開放地城！
    build(ctx) {
      const { stage, locA, dungeon, rng, uidBase } = ctx
      const dung = dungeon!
      const monster = pickRealMonsterForStage(stage, dung, rng)
      const trigger = pickFrom(rng, [
        `沉眠於${dung.name}最深層的遠古異化霸主「${monster.bossName}」破封甦醒`,
        `百年血月異象喚醒${dung.name}底層的巨型${monster.bossName}與麾下魔群`,
        `地脈狂潮滋養出罕見冠名級${monster.bossName}統御整座${dung.name}`,
        `遠古獵神遺留的角笛在${dung.name}響起激醒深層魔物霸主`,
      ])
      const drop = tierDungeonDrop('black_swan', rng)
      const enc = tierEncounterUp('black_swan', rng)
      const qMult = tierQuestMult('black_swan', rng)
      const wpnUp = tierMultUp('black_swan', rng)
      const herbUp = rollFloat(rng, 1.38, 1.54)
      const danger = tierDanger('black_swan', rng)

      return {
        locationIds: [dung.id, locA.id],
        factionIds: ['guild', stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_dung`,
            kind: 'dungeon_state',
            scope: 'location',
            targetId: dung.id,
            subKey: 'surge',
            value: drop,
            badgeText: `${dung.name}霸主現世・掉落 ${signedPct(drop)}`,
          },
          {
            id: `${uidBase}_enc`,
            kind: 'encounter_rate',
            scope: 'region',
            targetId: stage.region.id,
            value: enc,
            badgeText: `${stage.region.name}魔群震懾外湧 ${signedPct(enc)}`,
          },
          {
            id: `${uidBase}_danger`,
            kind: 'travel_danger',
            scope: 'region',
            targetId: stage.region.id,
            value: danger,
            badgeText: `${stage.region.name}魔潮威壓・危險 +${danger}`,
          },
          {
            id: `${uidBase}_wpn`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: 'weapon',
            value: wpnUp,
            badgeText: `${stage.region.name}討伐兵器暴漲 ${signedPct(wpnUp)}`,
          },
          {
            id: `${uidBase}_herb`,
            kind: 'price_mult',
            scope: 'global',
            subKey: 'herb',
            value: herbUp,
            badgeText: `全大陸討伐藥劑 ${signedPct(herbUp)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: stage.region.id,
            value: qMult,
            badgeText: `${stage.region.name}討伐霸主特賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          'black_swan',
          dung.name,
          {
            title: `${dung.name}遠古霸主甦醒！${monster.bossName}威壓震懾${stage.region.name}`,
            fact: `${trigger}，全區遇敵暴增、討伐賞格與兵藥價格飆升，${dung.name}掉落倍增。`,
            body: `冒險者公會總部罕見發出赤金級特大討伐令！位於${stage.region.name}的${dung.name}深處驚傳${trigger}，低沉咆哮震得十里山林鳥獸絕跡，周邊${monster.name}族群紛紛躁動外湧。\n\n雖然各城主幹道仍在衛隊護持下維持暢通，但${stage.region.name}全區兵器與全大陸療傷藥水價格已應聲暴漲。公會與${stage.factionName}聯合懸下天價紅榜，徵召全大陸無畏豪傑奔赴${locA.name}共商討伐大計！`,
            bubbles: [
              `${dung.name}裡的遠古${monster.bossName}醒啦！`,
              `公會掛出罕見赤金級討伐紅榜！`,
              `${stage.region.name}兵器跟藥水全都漲瘋`,
              `全大陸高階冒險團正火速趕往${locA.name}`,
            ],
          },
          {
            title: `群雄血戰${dung.name}外圍！討伐賞金登頂、魔潮進入最終決戰`,
            fact: `多路討伐聯軍推進至${dung.name}中深層，${monster.bossName}反撲猛烈，公會報酬與裝備需求達峰。`,
            body: `討伐戰役邁入驚心動魄的決戰月！來自諸國的數十支高階冒險團在${locA.name}集結整補，輪番突入${dung.name}削弱魔群。眼下${dung.name}異變戰利品豐厚得令人難以置信，全區懸賞報酬與討伐軍需皆達史無前例的高點。`,
            bubbles: [
              `幾大王牌冒險團聯手殺進${dung.name}了`,
              `${locA.name}每天都有英雄帶回稀世魔核`,
              `這場霸主討伐戰必將載入公會史冊`,
            ],
          },
          {
            title: `${dung.name}霸主伏誅魔潮潰散，${locA.name}大擺凱旋慶功宴`,
            fact: `異化${monster.bossName}終於被討平，外湧魔群迅速清零，${stage.region.name}物價回穩、戰利品入市。`,
            body: `捷報傳遍大陸！肆虐${stage.region.name}兩月的遠古霸主${monster.bossName}終在聯合討伐中倒下，失控魔潮如退潮般迅速潰散。${locA.name}全城張燈慶賀，大批討伐戰利品與過剩軍備回流市面，物價欣然回落。`,
            bubbles: [
              `${dung.name}的大魔物終於被放倒啦！`,
              `${locA.name}全城免單慶祝凱旋呢`,
              `藥水跟兵器總算降回平價了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在決戰時刻直面遠古${monster.bossName}並給予致命一擊，榮耀永載埃隆迪亞英雄譜。`,
          npc_heroes: `跨區聯軍數支傳奇小隊浴血合擊，終於在${dung.name}最深層斬落霸主頭顱。`,
          faction: `${stage.factionName}精銳騎士團與公會聯手布下封魔大陣，成功鎮殺遠古巨患。`,
          natural: `霸主在劇烈消耗地脈魔力後重傷遁回深淵沉眠，聯軍趁勢肅清了外溢魔群。`,
        },
      }
    },
  },

  // ==========================================================================
  // 六、政局、外交與法令風波（politics）
  // ==========================================================================
  {
    id: 'pol_noble_summit',
    category: 'politics',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 5,
    weight: 10,
    build(ctx) {
      const { stage, locA, locB, tier, rng, uidBase } = ctx
      const peer = locB ?? locA
      const trigger = pickFrom(rng, [
        `${stage.factionName}與${stage.rivalFactionName}擇定於${locA.name}舉行高層外交會盟`,
        `大公千金盛大訂婚宴廣邀諸國使節與豪門蒞臨`,
        `新任執政官就職大典連辦七日花車巡遊與國宴`,
        `諸城長老齊聚簽署年度通商互助盟約`,
      ])
      const luxUp = tierMultUp(tier, rng)
      const clothUp = rollFloat(rng, tier === 'common' ? 1.16 : 1.28, tier === 'common' ? 1.26 : 1.42)
      const safeEnc = tier === 'common' ? 0.82 : 0.74
      const qMult = rollFloat(rng, 1.12, tier === 'common' ? 1.22 : 1.32)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        factionIds: [stage.factionId, stage.rivalFactionId],
        modifiers: [
          {
            id: `${uidBase}_lux`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'luxury',
            value: luxUp,
            badgeText: `${locA.name}慶宴奢侈品 ${signedPct(luxUp)}`,
          },
          {
            id: `${uidBase}_cloth`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'clothing',
            value: clothUp,
            badgeText: `${locA.name}禮服服飾 ${signedPct(clothUp)}`,
          },
          {
            id: `${uidBase}_safe`,
            kind: 'encounter_rate',
            scope: 'region',
            targetId: stage.region.id,
            value: safeEnc,
            badgeText: `${stage.region.name}使團巡防・遇敵 ${signedPct(safeEnc)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}禮賓護衛委託 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}迎諸國外交會盟，華服珠寶搶空、官道戒護嚴密`,
            fact: `${locA.name}因${trigger}賓客雲集，奢侈品與服飾看漲，全區巡防加強遇敵下降。`,
            body: `金徽馬車絡繹不絕駛入${locA.name}大道！起因係${trigger}，整座城邦提前換上節慶彩幔，裁縫鋪與珠寶行夜以繼日趕工仍供不應求。\n\n為保使團體面與安全，${stage.factionName}增派大批儀仗騎兵沿${stage.region.name}官道巡邏，行旅格外安穩，而奢侈品、高檔服飾與禮賓護衛報酬則全面看漲。`,
            bubbles: [
              `${locA.name}來了好多坐金馬車的大人物`,
              `全城珠寶跟華服都被貴族訂空啦`,
              `使團出巡，官道上治安好得很`,
            ],
          },
          {
            title: `${locA.name}國宴與密談同步推向高潮，商機與流言滿城飛舞`,
            fact: `外交盛會進入簽約壓軸期，${locA.name}奢侈品與服飾溢價達峰，公會禮賓賞單搶手。`,
            body: `白日裡議事廳文牘往來不斷，入夜後城頭煙花綻放如晝。各方豪紳競相擺宴結交人脈，把${locA.name}的珠寶珍玩與名酒華服推向高價巔峰，冒險者公會亦分到不少體面又多金的使團護衛活計。`,
            bubbles: [
              `昨晚${locA.name}放的慶典煙花半個區都看得見`,
              `賣奢侈品給外地使團根本暴利`,
              `聽說桌上談和、桌下暗流也不少`,
            ],
          },
          {
            title: `${locA.name}會盟圓滿簽約散席，使團滿載土產踏上歸途`,
            fact: `諸國會盟簽署友好公報後圓滿收尾，${locA.name}華服珠寶行情平穩回落。`,
            body: `伴隨禮砲鳴響與羊皮盟約蓋印生效，${locA.name}的外交盛會畫下圓滿句點。各國使團採購完伴手禮後陸續返程，高漲兩月的奢侈品與服飾價位隨之回復平實。`,
            bubbles: [
              `使團簽完盟約回家啦，街上清靜多了`,
              `裁縫老闆們忙完這月能休大假了`,
              `兩國交好，商隊來往更方便囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在會盟期間圓滿護送外賓並化解暗中搗亂者，獲得兩方高層一致嘉許。`,
          npc_heroes: `幾隊精明冒險者在暗處清除了企圖破壞慶典的宵小，確保簽約順利完成。`,
          faction: `${stage.factionName}與${stage.rivalFactionName}順利簽署五年互利通商公報，賓主盡歡。`,
          natural: `盛大慶典在禮樂聲中圓滿落幕，為${locA.name}贏來滿滿讚譽與商氣。`,
        },
      }
    },
  },

  {
    id: 'pol_succession_intrigue',
    category: 'politics',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 9,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const clique = makeOrgName(rng, 'clique')
      const comm = pickCommoditiesForStage(stage, rng, ['weapon', 'armor', 'liquor', 'luxury'])
      const trigger = pickFrom(rng, [
        `城邦大議長突患重疾引發「${clique}」等多派激烈奪權`,
        `一封指控重臣私通外敵的匿名密信在議事廣場流出`,
        `領主繼承順位突生變故致使城防衛隊分派戒備`,
        `元老院彈劾案激化令貴族宅邸紛紛增聘私兵護院`,
      ])
      const alert = tier === 'common' ? 1 : 2
      const pMult = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_alert`,
            kind: 'alert_mod',
            scope: 'location',
            targetId: locA.id,
            value: alert,
            badgeText: `${locA.name}政局戒嚴盤查 +${alert}`,
          },
          {
            id: `${uidBase}_price`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: comm.primary,
            value: pMult,
            badgeText: `${locA.name}派系搶備${comm.primaryName} ${signedPct(pMult)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}機密護送賞格 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}政壇暗流洶湧！${clique}捲入權力風波、城門戒備升級`,
            fact: `${locA.name}因${trigger}氣氛緊繃，城門盤查加嚴、${comm.primaryName}看漲、護送委託升溫。`,
            body: `${locA.name}的茶館近日人人壓低嗓門說話！起因係${trigger}，雖城內坊市照常開門營業，但各派勢力已暗中調兵遣將，城門衛兵對陌生面孔的盤查明顯嚴格許多。\n\n隨著貴族與大商號各自囤積備品，城中${comm.primaryName}應聲漲價，而冒險者公會也接到大批匿名發布的高薪護衛與信使委託。`,
            bubbles: [
              `${locA.name}上頭斗得厲害，少打聽為妙`,
              `最近進${locA.name}城門要查兩遍路引`,
              `各家豪門都在偷偷買${comm.primaryName}`,
            ],
          },
          {
            title: `匿名揭弊引爆議事廳大辯論，${locA.name}秘密護送賞金水漲船高`,
            fact: `權力風波邁入攤牌階段，${locA.name}戒備更嚴，情報與護衛類公會酬勞躍居高峰。`,
            body: `風波在第二個月愈演愈烈，一份又一份陳年舊帳被拋上議事廳桌面，令${clique}進退維谷。城中衛戍警戒維持高檔，但凡願為中立商行或使者押送信件的冒險者皆可獲極厚酬金。`,
            bubbles: [
              `議事廳昨天吵得差點掀翻屋頂`,
              `${clique}這回好像踢到鐵板啦`,
              `替人跑一趟密信的賞金翻了一倍`,
            ],
          },
          {
            title: `${locA.name}政壇塵埃落定新班子履新，城門解除特別盤查`,
            fact: `權力交接達成妥協落幕，${locA.name}撤除額外戒備，市面與物價迅速恢復日常。`,
            body: `伴隨新任主事者宣誓就職並大赦輕過，持續兩月的政壇風暴終於畫下休止符。城門加派的查驗哨全數撤回，酒館茶樓再度恢復暢所欲言的熱鬧光景。`,
            bubbles: [
              `${locA.name}新長官上任，總算消停了`,
              `城門查得沒那麼嚴了，做生意方便多囉`,
              `貴族們退掉多余私兵，貨價也降回來了`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在明爭暗鬥間守住關鍵證據並護住無辜市民，成為各方都不敢輕慢的關鍵人物。`,
          npc_heroes: `幾位精明的自由冒險者揭破了企圖趁亂暗殺的刺客陰謀，讓政局和平過渡。`,
          faction: `${stage.factionName}最高長老團果斷介入仲裁，迅速確立新秩序穩住民心。`,
          natural: `幾大派系在勢均力敵下達成利益均分協議，一場暗戰無聲化解於無形。`,
        },
      }
    },
  },

  {
    id: 'pol_bs_treaty_upheaval',
    category: 'politics',
    tiers: ['black_swan'],
    negative: true,
    cooldownMonths: 15,
    weight: 9,
    build(ctx) {
      const { stage, locA, locB, route, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const trigger = pickFrom(rng, [
        `維繫大陸二十年的《${locA.name}互市大憲章》突遭單方面宣告作廢`,
        `一場震驚諸國的密約洩密案令${stage.factionName}與${stage.rivalFactionName}外交斷裂`,
        `百年中立盟約重簽破局引發跨國關稅與邊防大洗牌`,
        `兩大強權因古代領土繼承文書各執一詞、召回全數駐使`,
      ])
      const luxMult = tierMultUp('black_swan', rng)
      const wpnMult = rollFloat(rng, 1.4, 1.54)
      const qMult = tierQuestMult('black_swan', rng)
      const fare = tierFareUp('black_swan', rng)

      const modifiers: EventWorldModifier[] = [
        {
          id: `${uidBase}_lux`,
          kind: 'price_mult',
          scope: 'global',
          subKey: 'luxury',
          value: luxMult,
          badgeText: `外交大洗牌・全大陸奢侈品 ${signedPct(luxMult)}`,
        },
        {
          id: `${uidBase}_wpn`,
          kind: 'price_mult',
          scope: 'region',
          targetId: stage.region.id,
          subKey: 'weapon',
          value: wpnMult,
          badgeText: `${stage.region.name}戒備軍備 ${signedPct(wpnMult)}`,
        },
        {
          id: `${uidBase}_alert`,
          kind: 'alert_mod',
          scope: 'region',
          targetId: stage.region.id,
          value: 2,
          badgeText: `${stage.region.name}跨城盤查戒備 +2`,
        },
        {
          id: `${uidBase}_quest`,
          kind: 'quest_reward_mult',
          scope: 'region',
          targetId: stage.region.id,
          value: qMult,
          badgeText: `${stage.region.name}調停與護商特賞 ${signedPct(qMult)}`,
        },
      ]
      if (route) {
        modifiers.push({
          id: `${uidBase}_fare`,
          kind: 'route_fare_mult',
          scope: 'route',
          targetId: route.key,
          value: fare,
          badgeText: `${locA.name}—${peer.name}通關旅費 ${signedPct(fare)}`,
        })
      }

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId, stage.rivalFactionId, 'guild'],
        modifiers,
        stageScripts: makeStageScripts(
          'black_swan',
          locA.name,
          {
            title: `大陸外交大地震！${stage.factionName}與${stage.rivalFactionName}盟約破裂`,
            fact: `因${trigger}，全大陸奢侈品與當地武器暴漲，${stage.region.name}盤查升溫、護送懸賞大增。`,
            body: `一紙震驚埃隆迪亞的外交照會席捲諸城！起因竟是${trigger}，兩大強權隨即互相撤回常駐特使，令${locA.name}與${peer.name}一帶的商行與領事館亂成一團。\n\n所幸冒險者公會與中立商道條款並未被廢，旅人仍可照常往來；但全大陸跨國珍貨與當地兵器已應聲飆漲，各方勢力更透過公會重金尋求中立信使與護商高手。`,
            bubbles: [
              `大新聞！${stage.factionName}撕毀舊盟約啦`,
              `跨國奢侈品全大陸一夜漲翻天`,
              `${stage.region.name}各城門查路引查得好嚴`,
              `當這回的中立信使賞金高得離譜`,
            ],
          },
          {
            title: `大陸諸邦站隊重組，秘密特使穿梭${locA.name}力挽狂瀾`,
            fact: `外交僵局牽動整個大陸商路版圖，${stage.region.name}戒備與護商懸賞雙雙登頂。`,
            body: `盟約震裂的連鎖反應在第二個月全面浮現，多國商幫忙著重簽過境保證書，${locA.name}與${peer.name}之間旅費與檢驗門檻齊升。檯面下，主張和平通商的密使正高薪聘請值得信賴的冒險者護送新約草案。`,
            bubbles: [
              `整個大陸的商幫都在忙著重新站隊`,
              `誰能護送特使進${locA.name}就能拿天價賞`,
              `兵器跟珍寶的價錢還沒見頂呢`,
            ],
          },
          {
            title: `新跨區互市公約破冰簽署，大陸外交重見曙光`,
            fact: `歷經兩月博弈，諸勢力簽妥新版通商條約，警戒撤除、全大陸行情逐步回穩。`,
            body: `在商界與中立公會的共同推動下，${stage.factionName}與${stage.rivalFactionName}終於以一份更務實的新互市條約取代了舊憲章。各城盤查迅速放寬，受壓抑的跨國貿易重新奔流，物價隨之漸次平息。`,
            bubbles: [
              `新互市條約簽成啦，商路大松一口氣`,
              `兩邊特使總算又坐回同一張酒桌了`,
              `奢侈品跟兵器的瘋狂漲勢止住囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你冒險護送關鍵和約密信穿越重重關卡，助諸國化危為機，聲望直達議事廳高層。`,
          npc_heroes: `一批德高望重的傳奇冒險者以中立身分擔保談判安全，促成歷史性破冰。`,
          faction: `${stage.factionName}與${stage.rivalFactionName}務實派聯手主導談判，以嶄新盟約穩定了大陸格局。`,
          natural: `經濟互賴終究勝過口舌爭鋒，兩方在兩月僵持後各自退步重啟通商。`,
        },
      }
    },
  },

  {
    id: 'war_mercenary_rally',
    category: 'war',
    tiers: ['common', 'unexpected'],
    negative: false,
    cooldownMonths: 5,
    weight: 9,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const merc = makeOrgName(rng, 'merc')
      const trigger = pickFrom(rng, [
        `${stage.factionName}宣布換裝整軍並外包邊防巡哨`,
        `名聲顯赫的「${merc}」擇定${locA.name}設立年度招募總營`,
        `多支自由傭兵團會師進行聯合實戰演練`,
        `城防軍開放外籍武士考選引發全區募兵熱`,
      ])
      const armUp = tierMultUp(tier, rng)
      const liqUp = rollFloat(rng, tier === 'common' ? 1.15 : 1.26, tier === 'common' ? 1.26 : 1.38)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_arm`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'armor',
            value: armUp,
            badgeText: `${locA.name}募兵護具熱銷 ${signedPct(armUp)}`,
          },
          {
            id: `${uidBase}_liq`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'liquor',
            value: liqUp,
            badgeText: `${locA.name}軍營酒水看漲 ${signedPct(liqUp)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}教官與演訓委託 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${merc}在${locA.name}大舉招兵演訓，護具與酒館一夜爆滿`,
            fact: `${locA.name}因${trigger}匯聚各地武人，防具與烈酒價漲、演訓委託賞金看升。`,
            body: `${locA.name}校場近日塵土飛揚、口號震天！起因係${trigger}，城內大小酒館擠滿試穿皮甲與擦拭長槍的新老傭兵。\n\n大量新兵急需添購護具，令城中防具與烈酒行情應聲上漲；公會亦承接了不少陪練、清點靶場與護送軍械的肥差。`,
            bubbles: [
              `${merc}在${locA.name}校場大招新兵呢`,
              `${locA.name}的甲冑跟烈酒全賣爆了`,
              `校場陪練委託的報酬給得可真大方`,
            ],
          },
          {
            title: `${locA.name}聯合軍演高潮迭起，鐵匠與酒坊日進斗金`,
            fact: `募兵演訓邁入實戰考核月，${locA.name}護具酒水溢價達峰，公會懸賞持續走高。`,
            body: `聯合演訓進入真刀實槍的野戰考核階段，圍觀群眾在城外山坡排起長隊。裝備損耗令防具需求居高不下，每晚散操後湧入酒館的傭兵更是把各家酒窖喝得見底。`,
            bubbles: [
              `今天校場演練打得像真戰場一樣`,
              `賣批好甲去${locA.name}準能大賺一筆`,
              `酒館老闆笑著連夜補貨呢`,
            ],
          },
          {
            title: `${merc}拔營開赴防區，${locA.name}重回平靜坊市回溫`,
            fact: `年度演訓與招募圓滿收兵，${locA.name}護具與酒水價格隨大軍拔營漸次回落。`,
            body: `隨著旌旗緩緩開出城門，${merc}率領整編完畢的新銳隊伍開赴駐地。校場重歸空曠，城中商鋪趁機清倉餘下操練護具，物價平穩回落。`,
            bubbles: [
              `${merc}拔營出發，${locA.name}安靜不少`,
              `校場演完，剩餘護具便宜出手啦`,
              `這兩個月酒館賺得盆滿缽滿`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在聯合演訓中擔任客座教頭大顯身手，贏得${merc}與城防官一致敬重。`,
          npc_heroes: `數名資深冒險者應邀示範實戰陣型，為這場招募盛事添上精彩一筆。`,
          faction: `${stage.factionName}順利完成兵員換防與軍紀整飭，邊防實力大增。`,
          natural: `演訓依期圓滿落幕，城鎮在收穫豐厚軍市商機後回歸日常。`,
        },
      }
    },
  },

  {
    id: 'disaster_drought_heatwave',
    category: 'disaster',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 9,
    allowSeasons: ['summer', 'autumn'], // 僅限夏秋，嚴禁寒冬！
    forbidDesertVolcanic: true,
    build(ctx) {
      const { stage, locA, tier, rng, uidBase } = ctx
      const trigger = pickFrom(rng, [
        '連旬酷暑無雨導致溪流見底、農田龜裂',
        '高空乾熱氣流滯留令山林草木焦黃易燃',
        '水井水位急降迫使城郊灌溉渠輪流放水',
        '炎旱疊加蝗群過境啃食城郊麥穗與藥圃',
      ])
      const gMult = tierMultUp(tier, rng)
      const hMult = rollFloat(rng, tier === 'common' ? 1.16 : 1.28, tier === 'common' ? 1.26 : 1.42)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_grain`,
            kind: 'price_mult',
            scope: 'region',
            targetId: stage.region.id,
            subKey: 'grain',
            value: gMult,
            badgeText: `${stage.region.name}旱象糧價 ${signedPct(gMult)}`,
          },
          {
            id: `${uidBase}_herb`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'herb',
            value: hMult,
            badgeText: `${locA.name}解暑藥草 ${signedPct(hMult)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}抗旱尋泉懸賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${stage.region.name}連旬酷旱缺水，${locA.name}糧價看漲急募尋泉隊`,
            fact: `${locA.name}一帶因${trigger}，全區糧食與當地解暑藥草看漲、尋泉懸賞提升。`,
            body: `烈日高懸烤得大地發燙！${stage.region.name}的${locA.name}近來因${trigger}，城郊麥田與藥圃齊聲告急。\n\n${stage.factionName}已下令嚴防林火並節水配給，同時透過公會懸賞熟諳水脈與地質的冒險者入山探勘新暗泉，外地運糧商隊正紛紛把車頭調向此地。`,
            bubbles: [
              `${locA.name}快一個月沒掉過一滴雨了`,
              `${stage.region.name}的糧食跟清涼藥草都貴了`,
              `公會出高價找人進山尋新泉眼`,
            ],
          },
          {
            title: `旱象未解引發山林零星火警，外地糧隊馳援${locA.name}`,
            fact: `酷旱進入最吃緊時期，糧食與解暑藥草溢價達頂，防林火與護糧賞格再上調。`,
            body: `乾熱天氣持續發威，城郊林坡兩度險些起火，全靠巡林隊及時撲滅。眼見倉糧消耗迅速，${locA.name}商盟加價收購外地糧食與藥草，公會亦擴大防火巡山與押糧懸賞。`,
            bubbles: [
              `林子乾得一碰火星就能著起來`,
              `拉糧食來${locA.name}賣根本不愁銷路`,
              `家家戶戶都在等老天爺下一場大雨`,
            ],
          },
          {
            title: `一場透雨滋潤${stage.region.name}焦土，旱象解除糧價回穩`,
            fact: `久違甘霖傾盆而下，${locA.name}水渠重滿、危機解除，糧藥行情漸次平復。`,
            body: `伴隨轟隆雷聲，一場暢快淋漓的及時雨連下兩晝夜，徹底澆熄了盤桓${stage.region.name}的酷旱陰霾。田野重現生機，囤糧商販紛紛降價出貨，全城歡呼慶賀。`,
            bubbles: [
              `終於下雨了！大家都在街上淋雨歡呼`,
              `${locA.name}的糧價總算回落下來囉`,
              `林火警報解除，山道又能安心走啦`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你在深山勘出穩定暗泉並協助開渠引水，替${locA.name}撐過最難熬的旱季。`,
          npc_heroes: `幾隊冒險者與水系法師聯手撲滅多起山火，護住了周邊林場與糧倉。`,
          faction: `${stage.factionName}緊急從鄰區調糧平抑市價，成功穩住了民生秩序。`,
          natural: `時令雨帶終於抵達${stage.region.name}，連綿甘霖讓乾涸大地重煥生機。`,
        },
      }
    },
  },

  {
    id: 'mana_arcane_mist',
    category: 'mana_anomaly',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 6,
    weight: 9,
    forbidSeasons: ['winter'], // 嚴禁寒冬生成菌霧／瘴霧類異象！
    build(ctx) {
      const { stage, locA, dungeon, tier, rng, uidBase } = ctx
      const monster = pickRealMonsterForStage(stage, dungeon, rng)
      const circle = makeOrgName(rng, 'arcane')
      const trigger = pickFrom(rng, [
        '城郊古法陣殘碑滲出紫銀色迷幻魔霧',
        '潮濕地脈裂隙逸出令指南針失靈的以太輕霧',
        '異變螢光魔苔大量釋放浮空秘能孢塵',
        `${circle}實驗失控洩出一團徘徊城郊不散的變幻霧潮`,
      ])
      const danger = tierDanger(tier, rng)
      const enc = tierEncounterUp(tier, rng)
      const magUp = tierMultUp(tier, rng)
      const qMult = tierQuestMult(tier, rng)

      return {
        locationIds: [locA.id],
        factionIds: [stage.factionId, 'guild'],
        modifiers: [
          {
            id: `${uidBase}_enc`,
            kind: 'encounter_rate',
            scope: 'region',
            targetId: stage.region.id,
            value: enc,
            badgeText: `${stage.region.name}迷霧魔物活躍 ${signedPct(enc)}`,
          },
          {
            id: `${uidBase}_danger`,
            kind: 'travel_danger',
            scope: 'location',
            targetId: locA.id,
            value: danger,
            badgeText: `${locA.name}秘能迷霧・行旅 +${danger}`,
          },
          {
            id: `${uidBase}_magic`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: 'magic',
            value: magUp,
            badgeText: `${locA.name}驅霧法具搶購 ${signedPct(magUp)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}破霧驅魔懸賞 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${locA.name}城郊瀰漫秘能迷霧，驅霧法具熱銷、${monster.name}藉霧出沒`,
            fact: `${locA.name}因${trigger}，郊外迷途風險上升、${monster.name}活躍、魔法物品看漲。`,
            body: `清晨本該散去的薄霧如今卻在${locA.name}城外久聚不散！據${circle}檢驗，起因係${trigger}，雖不傷及城內百姓，卻常令城郊行旅迷失方向，並誘得成群${monster.name}藏身霧中伏擊。\n\n城內驅霧提燈與探測卷軸應聲熱銷，公會亦張貼出大批護送與清理霧源的懸賞。`,
            bubbles: [
              `${locA.name}城外那層紫霧真邪門`,
              `霧裡躲著好多${monster.name}專偷襲旅人`,
              `${locA.name}的驅霧卷軸漲得可快了`,
            ],
          },
          {
            title: `迷霧濃稠映現海市幻影，${circle}重金急徵冒險者直搗霧核`,
            fact: `秘能迷霧達至最濃，郊野遇敵與迷途風險攀峰，${locA.name}法材與破霧賞金創新高。`,
            body: `奇異的迷霧甚至開始折射出古戰場與遠方城郭的虛影，引得好奇路人頻頻誤入險地。${circle}終於鎖定霧氣湧出的核心位置，隨即與公會聯手追加高額賞金，廣邀勇者攜法具入霧封印。`,
            bubbles: [
              `有人在霧裡看見百年前的古城影子`,
              `帶魔法物品去${locA.name}賣價錢絕佳`,
              `${circle}開重賞找人進去封住霧眼`,
            ],
          },
          {
            title: `${locA.name}秘能霧眼封堵告捷，晨風吹散最後一縷紫煙`,
            fact: `城郊秘能迷霧源頭已被封印，${monster.name}退散、驅霧法具行情回落常態。`,
            body: `隨著封印符文在霧眼處逐一點亮，盤桓${locA.name}城郊兩月的紫銀迷霧終於化作無害星點消散。田野重現明朗天色，商旅恢復單車通行。`,
            bubbles: [
              `${locA.name}城外的怪霧總算散乾淨了`,
              `這下出城不用再攥著驅霧燈籠囉`,
              `法材價錢也跟著降回平常啦`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你頂著迷幻霧障直搗核心並完成封印，令${locA.name}提前重見晴空。`,
          npc_heroes: `數隊冒險者與法師學徒攜手點亮導流火盆，一舉驅散了城郊怪霧。`,
          faction: `${stage.factionName}委請${circle}築起淨化風碑，徹底堵死了秘能洩漏口。`,
          natural: `秘能潮氣耗盡後隨季風吹散，城郊迅速回復昔日清朗景致。`,
        },
      }
    },
  },

  {
    id: 'pol_edict_inspection',
    category: 'politics',
    tiers: ['common', 'unexpected'],
    negative: true,
    cooldownMonths: 5,
    weight: 9,
    build(ctx) {
      const { stage, locA, locB, route, tier, rng, uidBase } = ctx
      const peer = route?.peer ?? locB ?? locA
      const comm = pickCommoditiesForStage(stage, rng, ['metal', 'weapon', 'grain', 'leather', 'wood'])
      const trigger = pickFrom(rng, [
        `${stage.factionName}突頒「戰略物資盤點與官倉回補令」`,
        `特派欽差巡視${locA.name}下令全面核查商行庫存與路引`,
        `城防總署發布防滲透清查令並徵收定額公用物資`,
        `官署整頓市集計量標準導致大宗貨運審批變慢`,
      ])
      const up = tierMultUp(tier, rng)
      const alert = tier === 'common' ? 1 : 2
      const qMult = rollFloat(rng, 1.15, tier === 'common' ? 1.25 : 1.38)

      return {
        locationIds: locA.id === peer.id ? [locA.id] : [locA.id, peer.id],
        routeKeys: route ? [route.key] : undefined,
        factionIds: [stage.factionId],
        modifiers: [
          {
            id: `${uidBase}_alert`,
            kind: 'alert_mod',
            scope: 'location',
            targetId: locA.id,
            value: alert,
            badgeText: `${locA.name}欽差巡檢盤查 +${alert}`,
          },
          {
            id: `${uidBase}_price`,
            kind: 'price_mult',
            scope: 'location',
            targetId: locA.id,
            subKey: comm.primary,
            value: up,
            badgeText: `${locA.name}官倉徵購・${comm.primaryName} ${signedPct(up)}`,
          },
          {
            id: `${uidBase}_quest`,
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: locA.id,
            value: qMult,
            badgeText: `${locA.name}官署採辦委託 ${signedPct(qMult)}`,
          },
        ],
        stageScripts: makeStageScripts(
          tier,
          locA.name,
          {
            title: `${stage.factionName}欽差駕臨${locA.name}核倉，${comm.primaryName}官購看漲`,
            fact: `${locA.name}因${trigger}，城門核驗加嚴、${comm.primaryName}看漲、採辦懸賞提高。`,
            body: `一隊打著${stage.factionName}官徽的巡察車駕於本月初開進${locA.name}，隨即宣布因${trigger}，即日起強化城門名冊核對並由官倉按市價優先採購${comm.primaryName}。\n\n大量官辦訂單瞬間抽乾市集現貨，令${comm.primaryName}價格節節上揚，城主府亦委託公會協助押運外地補貨。`,
            bubbles: [
              `上頭派欽差來${locA.name}查帳核倉了`,
              `官倉把全城${comm.primaryName}都買得差不多啦`,
              `最近進${locA.name}城門得乖乖排隊核對`,
            ],
          },
          {
            title: `核倉盤點揭出舊虧空，${locA.name}緊急向${peer.name}高價調貨補庫`,
            fact: `官倉回補進入衝刺期，${locA.name}${comm.primaryName}溢價登頂，跨城採辦賞金可觀。`,
            body: `巡察核帳竟翻出前任主簿留下的庫存缺口，嚇得官署連夜向周邊城鎮與自由商客開出優渥回補價，急購${comm.primaryName}填補官倉。此刻從${peer.name}拉貨進城交割的商販無不眉開眼笑。`,
            bubbles: [
              `欽差查出官倉虧空，主簿臉都綠了`,
              `現在賣${comm.primaryName}給${locA.name}官倉最划算`,
              `巡察衛隊把城門管得滴水不漏`,
            ],
          },
          {
            title: `巡察圓滿封冊啟程，${locA.name}盤查鬆綁坊市回歸常態`,
            fact: `官倉回補驗收過關，欽差車駕離城，${locA.name}警戒與${comm.primaryName}行情回穩。`,
            body: `隨著官倉驗收印章蓋下，巡察團滿意啟程返回中樞。${locA.name}城門恢復寬鬆通行，連月緊俏的${comm.primaryName}亦隨外地新貨補齊而回到公道價位。`,
            bubbles: [
              `欽差走了，${locA.name}商販都鬆了口氣`,
              `城門不嚴查了，進出順暢得很`,
              `${comm.primaryName}價錢總算消停下來囉`,
            ],
          },
        ),
        resolutionScripts: {
          player: `你及時運抵合規補庫物資並協助釐清帳目，贏得巡察欽差親筆嘉獎。`,
          npc_heroes: `數支可靠冒險隊日夜兼程從${peer.name}押運物資入倉，順利補齊了缺口。`,
          faction: `${stage.factionName}迅速懲處失職吏員並補實庫儲，整場巡檢和平收場。`,
          natural: `隨著採購定額完成與巡期屆滿，城鎮很快恢復往日從容節奏。`,
        },
      }
    },
  },
]

// ============================================================================
// 六維合理性約束檢驗與主合成入口
// ============================================================================

function currentStressOf(events: readonly WorldMajorEvent[]): number {
  let sum = 0
  for (const ev of events) {
    if (!ev.resolved) sum += ev.stress
  }
  return sum
}

function coreFitsStageAndSeason(
  core: ProceduralEventCore,
  stage: StageCandidate,
  tier: WorldEventTier,
  season: WorldEventSeason,
  negativeRegions: ReadonlySet<string>,
): boolean {
  if (!core.tiers.includes(tier)) return false

  // 維度 1：單大區負面併發 ≤ 1
  if (core.negative && negativeRegions.has(stage.region.id)) return false

  // 維度 2：季節合理性（嚴格禁止冬天洪澇／梅雨／菌霧、夏天非極寒區暴雪）
  if (core.forbidSeasons?.includes(season)) return false
  if (core.allowSeasons?.length && !core.allowSeasons.includes(season)) return false
  if (core.polarOnlyInSummer) {
    if (season === 'summer' && !stage.isPolar) return false
    if ((season === 'spring' || season === 'autumn') && !stage.isPolar && !stage.isColdSteppe) return false
  }

  // 維度 3：地理與氣候合理性（嚴格禁止內陸海霧／海嘯／海盜、無地城區地城事件）
  if (core.requireCoastal && !stage.isCoastal) return false
  if (core.forbidCoastalOnly && stage.isCoastal && !stage.landRoutes.length) return false
  if (core.requireDungeon && !stage.dungeons.length) return false
  if (core.requireLandRoute && !stage.landRoutes.length) return false
  if (core.requireWetRiver && !stage.isWetRiver) return false
  if (core.requireVolcanic && !stage.isVolcanic) return false
  if (core.requireDesert && !stage.isDesert) return false
  if (core.requireCold && !stage.isColdCapable) return false
  if (core.forbidDesertVolcanic && (stage.isDesert || stage.isVolcanic)) return false
  if (core.requireForest && !stage.isForest) return false

  return true
}

function categoryDecayMultiplier(wn: WorldNewsState | undefined, category: WorldEventCategory): number {
  if (!wn?.recentCategories?.length) return 1
  const recent3 = wn.recentCategories.slice(-3)
  let hits = 0
  for (const c of recent3) {
    if (c === category) hits++
  }
  return Math.pow(0.35, hits)
}

function pickWeighted<T>(rng: Rng, items: readonly { item: T; weight: number }[]): T | undefined {
  if (!items.length) return undefined
  const total = items.reduce((s, x) => s + Math.max(0.01, x.weight), 0)
  if (total <= 0) return items[0]!.item
  let r = rng.next() * total
  for (const entry of items) {
    r -= Math.max(0.01, entry.weight)
    if (r < 0) return entry.item
  }
  return items[items.length - 1]!.item
}

/**
 * 程序化動態大事件合成器主入口：
 * - 嚴格遵守六維合理性約束（季節、氣候、內陸/沿海、真實開放地城、單大區負面 ≤ 1、世界壓力 ≤ 6）；
 * - 嚴格遵守反主角性：選址完全不讀取 state.location，全大陸合法大區與舞台均等隨機分佈；
 * - 輸出內建完整三階段演進腳本 `stageScripts` 與四類結案語 `resolutionScripts` 的 `WorldMajorEvent`。
 */
export function synthesizeProceduralWorldEvent(
  state: GameState,
  opts: {
    tier: WorldEventTier
    absMonth: number
    season: WorldEventSeason
    activeEvents: readonly WorldMajorEvent[]
    rng: Rng
  },
): WorldMajorEvent | null {
  const { tier, absMonth, season, activeEvents, rng } = opts
  const stressCost = TIER_STRESS[tier]

  // 維度 6：世界壓力預算校驗（≤ 6）
  if (currentStressOf(activeEvents) + stressCost > WORLD_STRESS_BUDGET) {
    return null
  }

  const stages = buildStagePool(state)
  if (!stages.length) return null

  const wn = (state as StateWithWorldNews).worldNews
  const cooldowns = wn?.eventCooldowns ?? {}

  // 維度 4：單大區負面併發 ≤ 1 與活躍去重
  const negativeRegions = new Set<string>()
  const activeRegions = new Set<string>()
  const activeCoreIds = new Set<string>()
  const activeRegionCategories = new Set<string>()

  for (const ev of activeEvents) {
    if (ev.resolved) continue
    activeRegions.add(ev.regionId)
    activeRegionCategories.add(`${ev.regionId}|${ev.category}`)
    if (isNegativeWorldEvent(ev)) negativeRegions.add(ev.regionId)
    const cid = extractProceduralCoreId(ev.templateId)
    if (cid) activeCoreIds.add(cid)
  }

  // 反主角性：以「大區均等」為第一層權重，避免城邦數多的大區過度壟斷（絕不讀取 state.location！）
  const stagesByRegion = new Map<string, StageCandidate[]>()
  for (const st of stages) {
    const arr = stagesByRegion.get(st.region.id) ?? []
    arr.push(st)
    stagesByRegion.set(st.region.id, arr)
  }

  const pairCandidates: { item: { core: ProceduralEventCore; stage: StageCandidate }; weight: number }[] = []

  for (const core of PROCEDURAL_EVENT_CORES) {
    if (!core.tiers.includes(tier)) continue
    if (activeCoreIds.has(core.id)) continue

    // 維度 5：事件核冷卻（相隔冷卻月數內不重複同一核心）
    const lastCoreMonth = cooldowns[`${PROCEDURAL_CORE_COOLDOWN_PREFIX}${core.id}`]
    const effectiveCooldown = tier === 'black_swan' ? core.cooldownMonths : Math.max(2, Math.floor(core.cooldownMonths * 0.6))
    if (lastCoreMonth !== undefined && absMonth - lastCoreMonth < effectiveCooldown) continue

    const catDecay = categoryDecayMultiplier(wn, core.category)

    for (const st of stages) {
      if (!coreFitsStageAndSeason(core, st, tier, season, negativeRegions)) continue

      // 防止同一事件核於同一地點短期重複
      const pairKey = `proc:${core.id}:${core.negative ? 'neg' : 'pos'}:${st.locA.id}`
      const lastPairMonth = cooldowns[pairKey]
      if (lastPairMonth !== undefined && absMonth - lastPairMonth < core.cooldownMonths + 2) continue

      // 大區均等歸一化（每座大區總權重平衡，且略偏好當前尚無活躍事件的大區以鋪開大陸格局）
      const regionCount = Math.max(1, stagesByRegion.get(st.region.id)?.length ?? 1)
      let w = (core.weight / regionCount) * catDecay
      if (activeRegions.has(st.region.id)) w *= 0.4
      if (activeRegionCategories.has(`${st.region.id}|${core.category}`)) w *= 0.25

      pairCandidates.push({
        item: { core, stage: st },
        weight: Math.max(0.02, w),
      })
    }
  }

  const picked = pickWeighted(rng, pairCandidates)
  if (!picked) return null

  const { core, stage } = picked
  const locA = stage.locA
  const routePool = core.requireCoastal && stage.seaRoutes.length
    ? stage.seaRoutes
    : stage.landRoutes.length
      ? stage.landRoutes
      : stage.seaRoutes
  const route = routePool.length ? pickFrom(rng, routePool) : undefined
  const locB = route?.peer ?? (stage.neighborLocs.length ? pickFrom(rng, stage.neighborLocs) : undefined)
  const dungeon = stage.dungeons.length ? pickFrom(rng, stage.dungeons) : undefined

  const startDay = absMonth * DAYS_PER_MONTH + 1
  const endDay = (absMonth + 3) * DAYS_PER_MONTH
  const negTag = core.negative ? 'neg' : 'pos'
  const templateId = `proc:${core.id}:${negTag}:${locA.id}`
  const uid = `we_${absMonth}_proc_${core.id}_${locA.id}_${rng.int(100, 999)}`

  const draft = core.build({
    state,
    stage,
    locA,
    locB,
    route,
    dungeon,
    tier,
    absMonth,
    season,
    rng,
    uidBase: uid,
  })

  const uniqueLocIds = Array.from(new Set(draft.locationIds.filter((id) => Boolean(findLocation(id)))))
  const uniqueFactionIds = Array.from(new Set(draft.factionIds.filter(Boolean)))
  const stage1 = draft.stageScripts[1]

  return {
    uid,
    templateId,
    tier,
    category: core.category,
    title: stage1.title,
    factSummary: stage1.factSummary,
    articleBody: stage1.articleBody,
    stage: 1,
    startedMonth: absMonth,
    stageStartedMonth: absMonth,
    startDay,
    endDay,
    regionId: stage.region.id,
    locationIds: uniqueLocIds.length ? uniqueLocIds : [locA.id],
    routeKeys: draft.routeKeys?.length ? Array.from(new Set(draft.routeKeys)) : undefined,
    factionIds: uniqueFactionIds.length ? uniqueFactionIds : undefined,
    stress: stressCost,
    involvedNpcIds: [],
    ripples: [],
    modifiers: draft.modifiers.map((m) => ({ ...m })),
    procedural: true,
    stageScripts: draft.stageScripts,
    resolutionScripts: draft.resolutionScripts,
  }
}

// 世界大事件與《白鸛月報》規則修正唯讀聚合器（Layer 1：零循環依賴）
// 嚴禁 import state.ts / social.ts / market.ts / trade.ts / worldEvents.ts / newspaper.ts。

import { MONTHLY_EVENT_BY_ID } from '../data/world/monthlyEvents'
import { stateCalendar } from './calendar'
import { findLocation } from './data'
import type { GameState } from './types'
import type {
  EventWorldModifier,
  WorldEventTier,
  WorldMajorEvent,
  WorldNewsState,
} from './worldNewsTypes'

type WorldNewsReadableState = Partial<Pick<GameState, 'time' | 'location' | 'flags' | 'options'>> & {
  worldNews?: WorldNewsState
}

const TIER_PRIORITY: Record<WorldEventTier, number> = {
  black_swan: 3,
  unexpected: 2,
  common: 1,
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000
}

function pctLabel(mult: number): string {
  const p = Math.round((mult - 1) * 100)
  return `${p >= 0 ? '+' : '−'}${Math.abs(p)}%`
}

/** 產生無向路線的正規化鍵值（a|b，與起終點順序無關） */
export function canonicalRouteKey(a: string, b: string): string {
  return a <= b ? `${a}|${b}` : `${b}|${a}`
}

/** 判斷兩端點 (fromId, toId) 是否命中路線鍵（相容 "a|b" 任意方向） */
export function routeMatchesKey(fromId: string, toId: string, routeKey: string | undefined): boolean {
  if (!routeKey) return false
  const sep = routeKey.indexOf('|')
  if (sep < 0) return false
  const a = routeKey.slice(0, sep)
  const b = routeKey.slice(sep + 1)
  return (a === fromId && b === toId) || (a === toId && b === fromId)
}

function modifierMatchesLocation(mod: EventWorldModifier, locationId: string | undefined, regionId: string | undefined): boolean {
  if (mod.scope === 'global') return true
  if (mod.scope === 'location') return !!locationId && mod.targetId === locationId
  if (mod.scope === 'region') return !!regionId && mod.targetId === regionId
  return false
}

function modifierMatchesRoute(
  mod: EventWorldModifier,
  fromId: string,
  toId: string,
  fromRegion: string | undefined,
  toRegion: string | undefined,
): boolean {
  if (mod.scope === 'global') return true
  if (mod.scope === 'route') return routeMatchesKey(fromId, toId, mod.targetId)
  if (mod.scope === 'location') return mod.targetId === fromId || mod.targetId === toId
  if (mod.scope === 'region') return (!!fromRegion && mod.targetId === fromRegion) || (!!toRegion && mod.targetId === toRegion)
  return false
}

/** 取得目前生效中（未結算且在有效日內）的月度大事件清單，依層級（黑天鵝優先）排序 */
export function activeWorldEvents(state: WorldNewsReadableState | undefined | null): WorldMajorEvent[] {
  const list = state?.worldNews?.activeEvents
  if (!list?.length) return []
  const day = state?.time?.day
  const active = list.filter((ev) => {
    if (ev.resolved) return false
    if (day !== undefined && (day < ev.startDay || day > ev.endDay)) return false
    return true
  })
  return active.sort((a, b) => (TIER_PRIORITY[b.tier] - TIER_PRIORITY[a.tier]) || (b.stage - a.stage))
}

/**
 * 計算指定城鎮與貿易分類／單品受「活躍大事件」與「《白鸛月報》特約收購令」影響的價格倍率與原因。
 * 對接 market.ts；所有倍率累乘後夾在 [0.45, 2.4] 之間以防極端溢出。
 */
export function getWorldEventPriceMult(
  state: WorldNewsReadableState | undefined | null,
  locationId: string | undefined,
  category: string | undefined,
  itemName?: string,
): { mult: number; reasons: string[] } {
  if (!state?.worldNews || !locationId) return { mult: 1, reasons: [] }
  const loc = findLocation(locationId)
  const regionId = loc?.region
  const day = state.time?.day ?? 1
  let mult = 1
  const reasons: string[] = []

  // 1. 活躍月度大事件 price_mult
  for (const ev of activeWorldEvents(state)) {
    for (const mod of ev.modifiers) {
      if (mod.kind !== 'price_mult') continue
      if (!modifierMatchesLocation(mod, locationId, regionId)) continue
      const sub = mod.subKey
      const matched =
        !sub ||
        sub === 'all' ||
        (!!category && sub === category) ||
        (!!itemName && sub === itemName)
      if (!matched) continue
      if (Number.isFinite(mod.value) && mod.value > 0 && mod.value !== 1) {
        mult *= mod.value
        const text = mod.badgeText || `${ev.title} (${pctLabel(mod.value)})`
        if (!reasons.includes(text)) reasons.push(text)
      }
    }
  }

  // 2. 本月見報特約高價收購令（activeMarketPins）
  const pins = state.worldNews.activeMarketPins
  if (pins?.length) {
    for (const pin of pins) {
      if (pin.locationId !== locationId) continue
      if (day < pin.startDay || day > pin.endDay) continue
      const matchItem = !!pin.itemName && !!itemName && pin.itemName === itemName
      const matchCat = !pin.itemName && !!pin.tradeCategory && !!category && pin.tradeCategory === category
      const matchAny = !pin.itemName && !pin.tradeCategory
      if (!matchItem && !matchCat && !matchAny) continue
      if (Number.isFinite(pin.mult) && pin.mult > 0 && pin.mult !== 1) {
        mult *= pin.mult
        const text = `《白鸛特約》${pin.label} (${pctLabel(pin.mult)})`
        if (!reasons.includes(text)) reasons.push(text)
      }
    }
  }

  return {
    mult: round3(clamp(mult, 0.45, 2.4)),
    reasons,
  }
}

/**
 * 計算兩地間旅途受活躍世界大事件影響的危險度、遇敵倍率、船資／旅費倍率與延誤天數。
 * 對接 road.ts / travel.ts。
 */
export function getWorldEventRoadMod(
  state: WorldNewsReadableState | undefined | null,
  fromId: string,
  toId: string,
): { dangerDelta: number; encounterMult: number; fareMult: number; daysDelta: number; notes: string[] } {
  const base = { dangerDelta: 0, encounterMult: 1, fareMult: 1, daysDelta: 0, notes: [] as string[] }
  if (!state?.worldNews || !fromId || !toId) return base
  const fromRegion = findLocation(fromId)?.region
  const toRegion = findLocation(toId)?.region

  let dangerDelta = 0
  let encounterMult = 1
  let fareMult = 1
  let daysDelta = 0
  const notes: string[] = []

  for (const ev of activeWorldEvents(state)) {
    for (const mod of ev.modifiers) {
      if (
        mod.kind !== 'travel_danger' &&
        mod.kind !== 'encounter_rate' &&
        mod.kind !== 'route_fare_mult' &&
        mod.kind !== 'route_days_delta'
      ) {
        continue
      }
      if (!modifierMatchesRoute(mod, fromId, toId, fromRegion, toRegion)) continue
      if (!Number.isFinite(mod.value)) continue

      if (mod.kind === 'travel_danger') dangerDelta += mod.value
      else if (mod.kind === 'encounter_rate' && mod.value > 0) encounterMult *= mod.value
      else if (mod.kind === 'route_fare_mult' && mod.value > 0) fareMult *= mod.value
      else if (mod.kind === 'route_days_delta') daysDelta += mod.value

      if (mod.badgeText && !notes.includes(mod.badgeText)) {
        notes.push(mod.badgeText)
      }
    }
  }

  return {
    dangerDelta: Math.round(clamp(dangerDelta, -3, 6)),
    encounterMult: round3(clamp(encounterMult, 0.5, 2.5)),
    fareMult: round3(clamp(fareMult, 0.6, 2.2)),
    daysDelta: Math.round(clamp(daysDelta, -1, 4)),
    notes,
  }
}

/**
 * 取得城鎮城門盤查臨時警戒修正（不污染玩家個人 wanted／犯罪紀錄）。
 */
export function getWorldEventAlertMod(
  state: WorldNewsReadableState | undefined | null,
  locationId: string | undefined,
): { delta: number; reason?: string } {
  if (!state?.worldNews || !locationId) return { delta: 0 }
  const regionId = findLocation(locationId)?.region
  let delta = 0
  const reasons: string[] = []

  for (const ev of activeWorldEvents(state)) {
    for (const mod of ev.modifiers) {
      if (mod.kind !== 'alert_mod') continue
      if (!modifierMatchesLocation(mod, locationId, regionId)) continue
      if (!Number.isFinite(mod.value)) continue
      delta += mod.value
      if (mod.badgeText && !reasons.includes(mod.badgeText)) reasons.push(mod.badgeText)
    }
  }

  const clamped = Math.round(clamp(delta, -2, 3))
  return {
    delta: clamped,
    reason: reasons.length ? reasons.join('；') : undefined,
  }
}

/**
 * 取得指定地下城目前是否處於世界大事件異變態（塌方／魔潮／異象／檢疫）與掉落倍率。
 */
export function getWorldEventDungeonState(
  state: WorldNewsReadableState | undefined | null,
  locationId: string | undefined,
): { state: string; eventTitle: string; dropMult: number } | null {
  if (!state?.worldNews || !locationId) return null
  const loc = findLocation(locationId)
  const regionId = loc?.region

  for (const ev of activeWorldEvents(state)) {
    for (const mod of ev.modifiers) {
      if (mod.kind !== 'dungeon_state') continue
      const matchDirect = mod.scope === 'location' && mod.targetId === locationId
      const matchRegion = mod.scope === 'region' && loc?.type === 'dungeon' && !!regionId && mod.targetId === regionId
      const matchGlobal = mod.scope === 'global' && loc?.type === 'dungeon'
      if (!matchDirect && !matchRegion && !matchGlobal) continue
      const dropMult = Number.isFinite(mod.value) && mod.value > 0 ? round3(clamp(mod.value, 0.75, 2.2)) : 1
      return {
        state: mod.subKey || 'anomaly',
        eventTitle: ev.title,
        dropMult,
      }
    }
  }

  return null
}

/**
 * 取得指定地點公會委託報酬的世界事件倍率（預設 1，範圍 [0.75, 2.0]）。
 */
export function getWorldEventQuestRewardMult(
  state: WorldNewsReadableState | undefined | null,
  locationId: string | undefined,
): number {
  if (!state?.worldNews || !locationId) return 1
  const regionId = findLocation(locationId)?.region
  let mult = 1

  for (const ev of activeWorldEvents(state)) {
    for (const mod of ev.modifiers) {
      if (mod.kind !== 'quest_reward_mult') continue
      if (!modifierMatchesLocation(mod, locationId, regionId)) continue
      if (Number.isFinite(mod.value) && mod.value > 0) {
        mult *= mod.value
      }
    }
  }

  return round3(clamp(mult, 0.75, 2.0))
}

/**
 * 取得當前城鎮街頭與酒館 NPC 可引用的時事議論短句池（6~16 字）。
 * 優先取最新一期《白鸛月報》的專屬短句，再補入當前活躍大事件本階段的議論句。
 */
export function getActiveNewsBubbles(
  state: WorldNewsReadableState | undefined | null,
  locationId?: string,
): { general: string[]; chat: string[] } {
  const general: string[] = []
  const chat: string[] = []
  const wn = state?.worldNews
  if (!wn) return { general, chat }

  const pushUnique = (arr: string[], text: string | undefined, cap: number) => {
    const clean = text?.trim()
    if (!clean || arr.length >= cap || arr.includes(clean)) return
    arr.push(clean)
  }

  const latestIssue = wn.issues?.[wn.issues.length - 1]
  if (latestIssue?.rumorBubbles) {
    if (locationId && latestIssue.rumorBubbles.byLocation?.[locationId]) {
      for (const line of latestIssue.rumorBubbles.byLocation[locationId]!) {
        pushUnique(general, line, 12)
        pushUnique(chat, line, 12)
      }
    }
    for (const line of latestIssue.rumorBubbles.general ?? []) pushUnique(general, line, 12)
    for (const line of latestIssue.rumorBubbles.chat ?? []) pushUnique(chat, line, 12)
  }

  // 補入活躍大事件本階段議論句（當地／同大區優先）
  const regionId = locationId ? findLocation(locationId)?.region : undefined
  const events = activeWorldEvents(state).sort((a, b) => {
    const aLocal = (locationId && a.locationIds.includes(locationId)) ? 2 : (regionId && a.regionId === regionId ? 1 : 0)
    const bLocal = (locationId && b.locationIds.includes(locationId)) ? 2 : (regionId && b.regionId === regionId ? 1 : 0)
    return (bLocal - aLocal) || (TIER_PRIORITY[b.tier] - TIER_PRIORITY[a.tier])
  })

  for (const ev of events) {
    const stageContent = MONTHLY_EVENT_BY_ID[ev.templateId]?.stages[ev.stage]
    if (!stageContent) continue
    for (const line of stageContent.rumorBubbles.general) pushUnique(general, line, 12)
    for (const line of stageContent.rumorBubbles.chat) pushUnique(chat, line, 12)
  }

  return { general, chat }
}

function truncateDigest(text: string, maxChars: number): string {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  if (maxChars <= 2) return text.slice(0, maxChars)
  const slice = text.slice(0, maxChars - 1)
  const lastPunct = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('；'), slice.lastIndexOf('、'))
  if (lastPunct >= Math.floor(maxChars * 0.6)) {
    return `${slice.slice(0, lastPunct + 1)}`
  }
  return `${slice}…`
}

/**
 * 生成嚴控 ≤ 120 字的精煉中文時局摘要，供 formatContext / debateAi 零成本直取。
 */
export function formatWorldNewsPromptContext(
  state: WorldNewsReadableState | undefined | null,
  opts?: { locationId?: string; maxChars?: number },
): string {
  const wn = state?.worldNews
  if (!wn) return ''
  const maxChars = Math.max(20, Math.min(120, Math.floor(opts?.maxChars ?? 120)))
  const locId = opts?.locationId ?? state?.location
  const regionId = locId ? findLocation(locId)?.region : undefined
  const day = state?.time?.day ?? 1

  const events = activeWorldEvents(state)
  const latestIssue = wn.issues?.[wn.issues.length - 1]

  if (!events.length && !latestIssue?.promptDigest) return ''

  // 若無需地點特別優先且已有預烘焙摘要且無活躍事件，直取並嚴格裁切
  if (!events.length && latestIssue?.promptDigest) {
    return truncateDigest(latestIssue.promptDigest.trim(), maxChars)
  }

  // 排序：當前所在城鎮／大區優先，其次黑天鵝 > 意外 > 常規
  const ranked = [...events].sort((a, b) => {
    const aLocal = (locId && a.locationIds.includes(locId)) ? 2 : (regionId && a.regionId === regionId ? 1 : 0)
    const bLocal = (locId && b.locationIds.includes(locId)) ? 2 : (regionId && b.regionId === regionId ? 1 : 0)
    return (bLocal - aLocal) || (TIER_PRIORITY[b.tier] - TIER_PRIORITY[a.tier])
  })

  const cal = state?.time ? stateCalendar(state as Pick<GameState, 'time' | 'flags' | 'options'>) : undefined
  const header = cal ? `【${cal.monthName}時局】` : '【大陸時局】'
  const parts: string[] = []

  for (const ev of ranked.slice(0, 2)) {
    const cleanFact = ev.factSummary.replace(/[。；\s]+$/, '')
    const tag = ev.tier === 'black_swan' ? '異變：' : ''
    parts.push(`${tag}${cleanFact}`)
  }

  // 若當地有生效中的特約收購令且字數有餘裕，附上一句商情
  if (locId && wn.activeMarketPins?.length) {
    const pin = wn.activeMarketPins.find((p) => p.locationId === locId && day >= p.startDay && day <= p.endDay)
    if (pin) {
      parts.push(`本城特約：${pin.label}`)
    }
  }

  const combined = `${header}${parts.join('；')}。`
  return truncateDigest(combined, maxChars)
}

// 統一只讀 NPC 位置查找引擎（與地圖 peopleHere / areaOf / npcJourneys / whereaboutsText 完全同源，不寫入未登場角色至存檔）。

import { findLocation, geography, locationById, namedNpcById, npcs as namedNpcs, specialMaps, tagDef } from './data'
import { areaKeyName, currentArea } from './grid'
import { npcJourneyPosition } from './npcJourney'
import { effectiveNpcRecord, npcKind, npcTitle } from './npcs'
import { resolveNpcSchedule } from './npcSchedule'
import { areaOf, fixedCell, isStaffNpc, peopleHere, whereaboutsText, type PresentNpc } from './population'
import { toSimplifiedText } from './script'
import { followsLeader, inActiveSquad } from './squads'
import { allyPlacements } from './story'
import type { GameState, NpcRecord } from './types'

export type NpcLocatorScope = 'all' | 'named' | 'town' | 'area' | 'known'

export type NpcLocatorStatus =
  | 'party'
  | 'here'
  | 'same_town'
  | 'journey'
  | 'other_town'
  | 'sleeping'
  | 'captive'
  | 'hidden'
  | 'dead'

export interface NpcLocatorEntry {
  id: string
  name: string
  named: boolean
  known: boolean
  title: string
  level: number
  status: NpcLocatorStatus
  statusLabel: string
  locationId?: string
  locationName: string
  areaKey?: string
  areaName: string
  whereText: string
  coords?: { x: number; y: number }
  dist?: number
  activity?: string
  squadName?: string
}

export interface NpcLocatorResult {
  total: number
  items: NpcLocatorEntry[]
}

const normCache = new Map<string, string>()
function norm(text: string): string {
  if (!text) return ''
  if (text.length > 200) return toSimplifiedText(text).toLowerCase()
  let v = normCache.get(text)
  if (v === undefined) {
    v = toSimplifiedText(text).toLowerCase()
    if (normCache.size > 16000) normCache.clear()
    normCache.set(text, v)
  }
  return v
}

function resolveLocationIdFromArea(state: GameState, areaKey: string | undefined, fallback?: string): string | undefined {
  if (!areaKey) return fallback
  if (areaKey.startsWith('sm/')) return specialMaps[areaKey.slice(3)]?.location ?? fallback
  if (areaKey.startsWith('home/')) {
    const homeId = areaKey.slice(5).split('/')[0] ?? ''
    return state.homes?.[homeId]?.location ?? fallback
  }
  const slash = areaKey.indexOf('/')
  if (slash > 0) {
    const prefix = areaKey.slice(0, slash)
    if (findLocation(prefix)) return prefix
  }
  return fallback
}

function locationNameSafe(locId: string | undefined): string {
  if (!locId) return ''
  return findLocation(locId)?.name ?? locId
}

const STATUS_RANK: Record<NpcLocatorStatus, number> = {
  here: 0,
  party: 1,
  same_town: 2,
  captive: 3,
  journey: 4,
  other_town: 5,
  sleeping: 6,
  hidden: 7,
  dead: 8,
}

function buildEntry(
  state: GameState,
  rec: NpcRecord,
  curAreaKey: string,
  curAreaName: string,
  inParty: ReadonlySet<string>,
  hereMap: ReadonlyMap<string, PresentNpc>,
  allies: ReturnType<typeof allyPlacements>,
): NpcLocatorEntry {
  const named = !!namedNpcById(rec.id)
  const known = inParty.has(rec.id) || !!state.relationships?.[rec.id]
  const rawTitle = npcTitle(rec)
  const level = rec.character?.level ?? rec.level ?? 1
  const title = npcKind(rec) === 'adventurer' ? `${rawTitle} Lv.${level}` : rawTitle
  const sq = inActiveSquad(state, rec.id)
  const squadName = sq?.name

  if (rec.dead) {
    return {
      id: rec.id,
      name: rec.name,
      named,
      known,
      title,
      level,
      status: 'dead',
      statusLabel: '已故',
      locationId: rec.location,
      locationName: locationNameSafe(rec.location),
      areaName: '不在人世',
      whereText: '已經不在人世',
      ...(squadName ? { squadName } : {}),
    }
  }

  if (inParty.has(rec.id)) {
    const locName = locationNameSafe(state.location)
    return {
      id: rec.id,
      name: rec.name,
      named,
      known: true,
      title,
      level,
      status: 'party',
      statusLabel: '在隊中',
      locationId: state.location,
      locationName: locName,
      areaKey: curAreaKey,
      areaName: curAreaName,
      whereText: `隨你同行（${curAreaName}）`,
      ...(squadName ? { squadName } : {}),
    }
  }

  if (state.captives?.npcs.includes(rec.id)) {
    const capArea = state.captives.area
    const capLoc = resolveLocationIdFromArea(state, capArea, state.location)
    const capName = capArea ? areaKeyName(capArea) : curAreaName
    return {
      id: rec.id,
      name: rec.name,
      named,
      known,
      title,
      level,
      status: 'captive',
      statusLabel: '被制伏',
      locationId: capLoc,
      locationName: locationNameSafe(capLoc),
      areaKey: capArea,
      areaName: capName,
      whereText: capArea === curAreaKey ? `被你制伏，就在身邊（${capName}）` : `被你制伏，在${capName}`,
      ...(squadName ? { squadName } : {}),
    }
  }

  const present = hereMap.get(rec.id)
  if (present) {
    const locId = resolveLocationIdFromArea(state, curAreaKey, state.location)
    return {
      id: rec.id,
      name: rec.name,
      named,
      known,
      title,
      level,
      status: 'here',
      statusLabel: `同區 ${present.dist}格`,
      locationId: locId,
      locationName: locationNameSafe(locId),
      areaKey: curAreaKey,
      areaName: curAreaName,
      whereText: `${curAreaName} (${present.x}, ${present.y})`,
      coords: { x: present.x, y: present.y },
      dist: present.dist,
      ...(present.scheduleActivity ? { activity: present.scheduleActivity } : {}),
      ...(squadName ? { squadName } : {}),
    }
  }

  // 跨城旅途中（含跟隨在途隊長）
  const ownJourney = state.npcJourneys?.[rec.id]
  const followLead = !(fixedCell(rec) && rec.stage !== undefined) ? followsLeader(state, rec) : undefined
  const activeJourney = ownJourney ?? (followLead ? state.npcJourneys?.[followLead.id] : undefined)
  if (activeJourney && Array.isArray(activeJourney.legs) && activeJourney.legs.length > 0) {
    const jp = npcJourneyPosition(activeJourney)
    const targetLocId = jp.kind === 'gate' ? jp.location : jp.to
    const where = whereaboutsText(state, rec, allies)
    return {
      id: rec.id,
      name: rec.name,
      named,
      known,
      title,
      level,
      status: 'journey',
      statusLabel: '旅途中',
      locationId: targetLocId,
      locationName: locationNameSafe(targetLocId),
      areaName: where,
      whereText: where,
      ...(squadName ? { squadName } : {}),
    }
  }

  const areaKey = areaOf(state, rec, state.time.day, allies)
  const staff = isStaffNpc(rec)
  const sched = !staff ? resolveNpcSchedule(rec, state.time) : undefined

  if (areaKey) {
    const locId = resolveLocationIdFromArea(state, areaKey, rec.location)
    const locName = locationNameSafe(locId)
    const aName = areaKeyName(areaKey)
    const sameTown = locId === state.location
    let coords: { x: number; y: number } | undefined
    const mv = state.npcMovement?.[rec.id]
    if (mv && mv.position.area === areaKey) {
      coords = { x: Math.floor(mv.position.x), y: Math.floor(mv.position.y) }
    } else if (rec.at && rec.at.area === areaKey && state.time.day <= rec.at.until) {
      coords = { x: rec.at.x, y: rec.at.y }
    } else {
      const fix = fixedCell(rec)
      if (fix && fix.area === areaKey) coords = { x: fix.x, y: fix.y }
    }
    const where = coords ? `${aName} (${coords.x}, ${coords.y})` : aName
    return {
      id: rec.id,
      name: rec.name,
      named,
      known,
      title,
      level,
      status: sameTown ? 'same_town' : 'other_town',
      statusLabel: sameTown ? '本城' : (locName || '他城'),
      locationId: locId,
      locationName: locName,
      areaKey,
      areaName: aName,
      whereText: where,
      ...(coords ? { coords } : {}),
      ...(sched?.activity ? { activity: sched.activity } : {}),
      ...(squadName ? { squadName } : {}),
    }
  }

  // 不在地圖上：可能是夜間入睡、隨侍宅邸或條件尚未滿足未登場
  const where = whereaboutsText(state, rec, allies)
  const isSleeping = where.includes('歇息') || where.includes('宅邸')
  const homeLoc = rec.location && findLocation(rec.location) ? rec.location : undefined
  return {
    id: rec.id,
    name: rec.name,
    named,
    known,
    title,
    level,
    status: isSleeping ? 'sleeping' : 'hidden',
    statusLabel: isSleeping ? '歇息中' : '未現身',
    locationId: homeLoc,
    locationName: locationNameSafe(homeLoc),
    areaName: where,
    whereText: where,
    ...(sched?.activity && isSleeping ? { activity: sched.activity } : {}),
    ...(squadName ? { squadName } : {}),
  }
}

function collectCandidates(state: GameState, scope: NpcLocatorScope, hereMap: ReadonlyMap<string, PresentNpc>): NpcRecord[] {
  const seen = new Set<string>()
  const out: NpcRecord[] = []
  const pushId = (id: string) => {
    if (seen.has(id)) return
    const rec = effectiveNpcRecord(state, id) ?? state.npcs?.[id]
    if (!rec) return
    seen.add(id)
    out.push(rec)
  }

  if (scope === 'area') {
    for (const p of hereMap.values()) {
      seen.add(p.rec.id)
      out.push(p.rec)
    }
    for (const m of state.party) {
      if (!m.isPlayer) pushId(m.id)
    }
    return out
  }

  if (scope === 'named') {
    for (const n of namedNpcs) pushId(n.id)
    return out
  }

  if (scope === 'known') {
    for (const m of state.party) {
      if (!m.isPlayer) pushId(m.id)
    }
    for (const id of Object.keys(state.relationships ?? {})) pushId(id)
    return out
  }

  // 'town' 與 'all'：涵蓋所有已登錄 NPC 與尚未登場的具名 NPC（純只讀）
  for (const id of Object.keys(state.npcs ?? {})) pushId(id)
  for (const n of namedNpcs) pushId(n.id)
  return out
}

function matchesQuery(entry: NpcLocatorEntry, rec: NpcRecord, tokens: readonly string[]): boolean {
  if (!tokens.length) return true
  const tagText = rec.tags?.length ? rec.tags.map((t) => tagDef(t)?.name ?? t).join(' ') : ''
  const homeLocName = rec.location ? locationNameSafe(rec.location) : ''
  const haystack = norm(
    `${entry.name} ${entry.id} ${entry.title} ${entry.locationName} ${homeLocName} ${entry.areaName} ${entry.whereText} ${entry.statusLabel} ${entry.activity ?? ''} ${entry.squadName ?? ''} ${tagText}`,
  )
  for (let i = 0; i < tokens.length; i++) {
    if (!haystack.includes(tokens[i]!)) return false
  }
  return true
}

/**
 * 查詢 NPC 實時位置（支援名字／城市／區域／職業／ID／標籤多關鍵詞繁簡無關模糊搜尋）。
 * 純只讀操作：不會將尚未登場的具名 NPC 寫入 state.npcs。
 */
export function searchNpcLocations(
  state: GameState,
  options: { query?: string; scope?: NpcLocatorScope; limit?: number } = {},
): NpcLocatorResult {
  const scope = options.scope ?? 'all'
  const limit = Math.max(1, options.limit ?? 60)
  const rawQuery = (options.query ?? '').trim()
  const tokens = rawQuery ? norm(rawQuery).split(/\s+/).filter(Boolean) : []
  const primaryQuery = tokens[0] ?? ''

  const area = currentArea(state)
  const allies = allyPlacements(state)
  const presentList = peopleHere(state)
  const hereMap = new Map<string, PresentNpc>(presentList.map((p) => [p.rec.id, p]))
  const inParty = new Set(state.party.filter((m) => !m.isPlayer).map((m) => m.id))

  const candidates = collectCandidates(state, scope, hereMap)
  const matched: { entry: NpcLocatorEntry; nameMatch: number }[] = []

  for (let i = 0; i < candidates.length; i++) {
    const rec = candidates[i]!
    const entry = buildEntry(state, rec, area.key, area.name, inParty, hereMap, allies)
    if (scope === 'town') {
      const inCurrentTown = entry.status === 'here' || entry.status === 'same_town' || entry.status === 'party'
        || (entry.status === 'sleeping' && entry.locationId === state.location)
      if (!inCurrentTown) continue
    }
    if (!matchesQuery(entry, rec, tokens)) continue
    let nameMatch = 2
    if (primaryQuery) {
      const nName = norm(entry.name)
      const nId = norm(entry.id)
      if (nName === primaryQuery || nId === primaryQuery) nameMatch = 0
      else if (nName.startsWith(primaryQuery) || nId.startsWith(primaryQuery)) nameMatch = 1
    }
    matched.push({ entry, nameMatch })
  }

  matched.sort((a, b) => {
    if (a.nameMatch !== b.nameMatch) return a.nameMatch - b.nameMatch
    const ra = STATUS_RANK[a.entry.status]
    const rb = STATUS_RANK[b.entry.status]
    if (ra !== rb) return ra - rb
    if (a.entry.status === 'here' && b.entry.status === 'here') {
      const da = a.entry.dist ?? 999
      const db = b.entry.dist ?? 999
      if (da !== db) return da - db
    }
    if (a.entry.named !== b.entry.named) return a.entry.named ? -1 : 1
    if (a.entry.known !== b.entry.known) return a.entry.known ? -1 : 1
    return a.entry.name.localeCompare(b.entry.name, 'zh-Hant')
  })

  return {
    total: matched.length,
    items: matched.slice(0, limit).map((m) => m.entry),
  }
}

/** 快捷查詢所有已知地點名稱清單（供介面提示與測試用） */
export function knownSettlementName(locId: string): string {
  return geography.locations.find((l) => l.id === locId)?.name ?? locationById(locId).name
}

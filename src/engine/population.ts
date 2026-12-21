// NPC 名單與每日位置（見 docs/NPC_SYSTEM.md）。
//
// - 每個聚落第一次進入時建立一份名單：冒險者與普通人約各半（data/rules/npc_population.json）。
//   名單用「存檔種子＋地點」的固定亂數生成，不影響遊戲的亂數。
// - NPC 有標籤與活躍地點（地點＋地區＋權重）。每天在哪裡由「NPC id＋日期」的固定亂數決定，
//   不需要另外存檔，重新整理也不會變。
// - 店主、公會職員等職員沒有活躍地點，固定待在自己的設施；舊資料（沒有活躍地點）沿用同樣的規則。

import { contentRevision, COSTUME_SHOPS, dungeonDepth, dungeonFirstLayer, enemies, findLocation, geography, npcClassWeight, landmarkDef, landmarkTypes, locationById, namedNpcById, npcs as namedNpcs, npcTags, population, shopRules, specialMaps, tagsExclusive, type EncounterGroup, type Haunt, type Location, type NpcKind, type ShopType } from './data'
import {
  areaKeyName, currentArea, currentCell, DUNGEON_LAYERS, effectiveKind, findKind, getArea, gridLayoutRevision, layerKey, outskirtsKey, outskirtsLayoutArea, position, settlementArea, settlementBlocks, zonesOf, type Area, type CellKind, type SettlementBlockInfo, type Zone,
} from './grid'
import { effectiveNpcRecord, flagsSignature, generateNpc, hashString, inLeadEvent, npcKind, npcRecord, npcRecordFast, npcSpot, occupationFor, pickNpcClass, weightedPick } from './npcs'
import { buildNpcHaunts, createNpcGenBatch, generateWorldNpc, nearbyDungeonsFor, nearbySettlementsForDungeon, pickNpcTags, type NpcGenBatch } from './npcGenerator'
import {
  enforceSingleProfession, isStationedNpc, merchantProfessionForSpot, pickGeneratedCivilianProfession,
  PROFESSION_DEFS, resolveNpcProfession, STREET_STALL_META, streetStallKindForIndex, type StreetStallKind,
} from './npcProfessions'
import { lineageJobs } from './traits'
import { Rng } from './rng'
import { condMet } from './storyFlags'
import { isNight } from './light'
import { allyPlacement, allyPlacements, type AllyPlacements } from './story'
import { followsLeader, inActiveSquad, squadIds } from './squads'
import { classifyScheduleArchetype, npcScheduleBoundariesBetween, resolveNpcSchedule, resolveShopkeeperPhase, type ScheduleVenue } from './npcSchedule'
import type { GameState, NpcRecord, Roster } from './types'
import { isWorldBossDefeated, WORLD_BOSSES, worldBossAt, worldBossByMap, type WorldBossDef } from './worldBoss'
import type { GameTime } from './types'
import { addHours } from './state'
import { collectAreaPurposeSpots, isPointWalkable } from './freeMove'
import { advanceNpcMovement, createNpcMovement, createNpcMovementContext, setNpcMovementTarget, type NpcMovementContext, type NpcMovementState } from './npcMovement'
import { advanceNpcJourney, npcJourneyPosition, planNpcJourney, startNpcJourney, type NpcJourney } from './npcJourney'
import type { NpcTransitEdge, NpcTransitPosition } from './npcTransit'
import { campPeopleHere, isCampAreaKey } from './campMaps'
import { formatTracePlace, recordNpcActivity, recordNpcVisitedPlace } from './npcTrace'

function validNpcMovement(value: NpcMovementState | undefined): value is NpcMovementState {
  return !!value && !!value.position && !!value.target
    && typeof value.position.area === 'string' && typeof value.target.area === 'string'
    && Number.isFinite(value.position.x) && Number.isFinite(value.position.y)
    && Number.isFinite(value.target.x) && Number.isFinite(value.target.y)
    && Number.isFinite(value.updatedAt)
    && ['moving', 'arrived', 'blocked'].includes(value.status)
}

function validNpcJourney(value: NpcJourney | undefined): value is NpcJourney {
  return !!value
    && typeof value.npcId === 'string' && value.npcId.length > 0
    && typeof value.origin === 'string' && value.origin.length > 0
    && typeof value.destination === 'string' && value.destination.length > 0
    && typeof value.destinationGate === 'string' && value.destinationGate.length > 0
    && Array.isArray(value.legs) && value.legs.length > 0
    && Number.isInteger(value.legIndex) && value.legIndex >= 0 && value.legIndex <= value.legs.length
    && Number.isFinite(value.remainingDays) && value.remainingDays >= 0
    && Number.isFinite(value.lastDay)
    && ((value.status === 'travelling' && value.legIndex < value.legs.length) || value.status === 'waiting_at_gate')
}

const sameTransitPos = (a: NpcTransitPosition, b: NpcTransitPosition) =>
  a.area === b.area && Math.hypot(a.x - b.x, a.y - b.y) < 1e-7

function absoluteGameMinute(time: GameTime): number {
  return time.day * 1440 + (time.hour ?? 9) * 60 + (time.minute ?? 0)
}

function absoluteGameDayFromMinute(absMinute: number): number {
  return (absMinute - 1440) / 1440
}

/** 安全剝除 Vue reactive Proxy（不依賴 vue 模組；與 Vue toRaw 一樣直接讀 __v_raw get trap），統一所有 WeakMap 快取與參考比對 */
function unwrapRaw<T>(obj: T): T {
  let cur: unknown = obj
  while (cur && typeof cur === 'object') {
    const raw = (cur as { __v_raw?: unknown }).__v_raw
    if (!raw || raw === cur) break
    cur = raw
  }
  return cur as T
}

function buildPartyIdSet(state: GameState): Set<string> {
  const set = new Set<string>()
  for (let i = 0; i < state.party.length; i++) set.add(state.party[i]!.id)
  const reserve = state.campReserve
  if (reserve) {
    for (let i = 0; i < reserve.length; i++) set.add(reserve[i]!.id)
  }
  return set
}

interface NpcBatchContext {
  flagsSig: number
  night: boolean
  contentRev: number
  partyIds: ReadonlySet<string>
  wbTable: Map<string, WbFlowEntry>
  wbDay: number
  wbSlot: number
  npcsCount?: number
  slaveMasterMemo?: Map<string, NpcRecord | undefined>
}

function createNpcBatchContext(state: GameState, day = state.time.day): NpcBatchContext {
  const raw = unwrapRaw(state)
  const flagsSig = flagsSignature(raw.flags)
  const night = isNight(state.time)
  const contentRev = contentRevision()
  const partyIds = buildPartyIdSet(state)
  const wbSlot = Math.floor((state.time.hour ?? 0) / 4)
  const wbTable = worldBossFlowTable(state, day, wbSlot, flagsSig, night, contentRev, partyIds)
  return { flagsSig, night, contentRev, partyIds, wbTable, wbDay: day, wbSlot }
}

/** 查詢聚落真實存在的城門格心座標；缺圖、缺城門或不可走時回傳 null，絕不臆造座標。 */
export function settlementGatePosition(state: GameState, locId: string): NpcTransitPosition | null {
  const loc = findLocation(locId)
  if (!loc || loc.type === 'dungeon') return null
  const gateBlockKey = getSettlementBuckets(loc).gateBlockKey
  if (!gateBlockKey) return null
  let area: Area
  try { area = getArea(state, gateBlockKey) } catch { return null }
  const gate = findKind(area, 'gate')
  if (!gate) return null
  const pos: NpcTransitPosition = { area: area.key, x: gate.x + 0.5, y: gate.y + 0.5 }
  return isPointWalkable(area, pos.x, pos.y) ? pos : null
}

function transferRosterMembership(state: GameState, npcId: string, fromLoc: string, toLoc: string): void {
  const rosters = state.rosters
  if (!rosters) return
  const src = rosters[fromLoc]
  if (src) {
    const idx = src.members.indexOf(npcId)
    if (idx >= 0) src.members.splice(idx, 1)
  }
  const dst = rosters[toLoc]
  if (dst && !dst.members.includes(npcId)) dst.members.push(npcId)
}

// ---- 生成（統一委託給隨機人物生成引擎 npcGenerator.ts） ----

export const pickTags = pickNpcTags
export const buildHaunts = buildNpcHaunts

/** 沿道路相連的地點（一步） */
function neighbors(locId: string): string[] {
  return geography.routes.flatMap((r) => (r.a === locId ? [r.b] : r.b === locId ? [r.a] : []))
}

function isSettlement(locId: string): boolean {
  return locationById(locId).type !== 'dungeon'
}

/** 生成一位名單上的居民 */
export function generateResident(state: GameState, rng: Rng, loc: Location, kind: NpcKind, prefix?: string, batch?: NpcGenBatch): NpcRecord {
  return generateWorldNpc(state, rng, {
    location: loc,
    kind,
    ...(prefix ? { prefix } : {}),
    ...(batch ? { batch } : {}),
    joinRoster: false,
  })
}

/** 地點的名單人數：地點類型的人數，個別地點可以另外指定（npc_population.json 的 roster_by_location） */
export function rosterSize(loc: Location): { adventurer: number; commoner: number } | undefined {
  return population.roster_by_location?.[loc.id] ?? population.roster[loc.type]
}

/** 不佔名單名額的固定 NPC：不受雇用的（統治者、機構首長……）與成人向角色 */
export function outsideQuota(id: string): boolean {
  return isUnhireable(id) || !!namedNpcById(id)?.adult
}

function takesSlot(rec: NpcRecord, kind: NpcKind): boolean {
  return npcKind(rec) === kind && !outsideQuota(rec.id)
}

/** 新局一次建立所有有名單的地點（O(N) 共用命名與編號池）；不應在讀取舊存檔時呼叫。 */
export function initializeWorldPopulation(state: GameState): void {
  const batch = createNpcGenBatch(state)
  for (const loc of geography.locations) createRoster(state, loc.id, batch)
}

/**
 * 進入聚落、讀取存檔時確保這座城的名單存在。
 * 原版（state-D72YlfcK.js 的 createRoster，呼叫點在進城與查冒險者的地方）就是「沒有就建一份」：
 * 名單是「聚落第一次進入時建立」（見本檔開頭）。舊存檔已經有這座城的居民時先拿他們補名單，不另外生人。
 */
export function ensureRoster(state: GameState, locId: string): Roster | undefined {
  const loc = locationById(locId)
  if (!rosterSize(loc)) return undefined
  const rosters = (state.rosters ??= {})
  if (rosters[locId]) return rosters[locId]
  const assigned = new Set(Object.values(rosters).flatMap((r) => r.members))
  // 既有居民＝已經實際生成、存在 state.npcs 的人（具名 NPC 是資料、不算這座城已經有人住）
  const existing = Object.values(state.npcs ?? {}).filter((r) => r.location === locId && !assigned.has(r.id)).map((r) => r.id)
  // 舊存檔已經有這座城的居民時只拿他們補名單，不另外生人（fixedWorldPopulation.spec 要求存檔內容不變）
  if (existing.length) {
    const members = [...existing]
    for (const n of namedNpcs.filter((x) => x.location === locId)) if (!members.includes(n.id)) members.push(n.id)
    return (rosters[locId] = { members, day: state.time.day })
  }
  // 沒有任何居民（新局）才依原版名額建一份，含老鴇與娼妓
  return createRoster(state, locId, createNpcGenBatch(state))
}

function createRoster(state: GameState, locId: string, batch?: NpcGenBatch): Roster | undefined {
  const loc = locationById(locId)
  const size = rosterSize(loc)
  if (!size) return undefined
  const rosters = (state.rosters ??= {})
  if (rosters[locId]) return rosters[locId]
  ensureMadam(state, loc, batch)
  ensureStationedStaffForSettlement(state, loc, batch)
  // 具名 NPC：所屬地點是這裡的算進冒險者或普通人的名額（不受雇用的統治者、機構首長不佔名額）
  const named = namedNpcs.filter((n) => n.location === locId)
  const rng = new Rng(hashString(`${state.seed}:roster:${locId}`))
  const members = named.map((n) => n.id)
  const namedCount = (k: NpcKind) => named.filter((n) => takesSlot(n as NpcRecord, k)).length
  const generatedAdvs: NpcRecord[] = []
  for (let i = namedCount('adventurer'); i < size.adventurer; i++) {
    const adv = generateResident(state, rng, loc, 'adventurer', undefined, batch)
    // 嚴格職業互斥：隨機生成的冒險者不再混帶貴族／皇族標籤，避免稀釋「貴族人數最少」的生態分佈
    if (adv.tags?.length) {
      adv.tags = adv.tags.filter((t) => t !== 'noble' && t !== 'royal')
    }
    members.push(adv.id)
    generatedAdvs.push(adv)
  }
  // 開局即把約 45% 的一般冒險者編成持久 2–4 人小隊（共享 haunts 與日程，同進同出、結伴在野外圍攻精英怪；不額外生人）
  const squadTarget = Math.floor(generatedAdvs.length * 0.45)
  let sqIdx = 0
  let cursor = 0
  while (cursor + 1 < squadTarget) {
    const remain = squadTarget - cursor
    const groupSize = remain <= 4 ? remain : rng.int(2, Math.min(4, remain))
    const squadId = `sq_${locId}_${++sqIdx}`
    const leader = generatedAdvs[cursor]!
    for (let k = 0; k < groupSize; k++) {
      const mate = generatedAdvs[cursor + k]!
      mate.group = squadId
      if (k > 0 && leader.haunts?.length) mate.haunts = leader.haunts.map((h) => ({ ...h }))
    }
    cursor += groupSize
  }
  let nobleCount = named.filter((n) => n.kind === 'commoner' && (n.tags?.includes('noble') || n.tags?.includes('royal') || n.profession === 'noble')).length
  let slaveCount = named.filter((n) => n.tags?.includes('slave') || n.profession === 'slave').length
  // 為河谷鎮等聚落確保核心平民職能（漁夫／獵人／水手／農民／士兵／藝人／侍女／廚師／傭兵）與至少 1 位受上限封頂的貴族均衡登場
  const seededCommonerProfs: Array<{ profession: 'fisher' | 'hunter' | 'sailor' | 'soldier' | 'performer' | 'maid' | 'cook' | 'mercenary' | 'noble' | 'slave'; forceNoble?: boolean }> =
    loc.id === 'rivervale'
      ? [
        { profession: 'fisher' },
        { profession: 'fisher' },
        { profession: 'hunter' },
        { profession: 'hunter' },
        { profession: 'sailor' },
        { profession: 'soldier' },
        { profession: 'performer' },
        { profession: 'maid' },
        { profession: 'cook' },
        { profession: 'mercenary' },
        { profession: 'noble', forceNoble: true },
        { profession: 'slave' },
      ]
      : []
  let seededIdx = 0
  for (let i = namedCount('commoner'); i < size.commoner; i++) {
    const cmn = generateResident(state, rng, loc, 'commoner', undefined, batch)
    // 保留非河谷鎮大城的隨機孩童（維持晨光沙盒孩童立繪規則），其餘所有非冒險者一律套用嚴格單一互斥職業
    const keepChild = loc.id !== 'rivervale' && !!cmn.tags?.includes('child')
    if (!keepChild) {
      let prof: ReturnType<typeof pickGeneratedCivilianProfession>
      if (seededIdx < seededCommonerProfs.length) {
        const s = seededCommonerProfs[seededIdx++]!
        prof = s.forceNoble
          ? { profession: 'noble', nobleRank: 'baron' }
          : { profession: s.profession }
      } else {
        prof = pickGeneratedCivilianProfession(rng, loc, nobleCount, slaveCount)
        if (prof.profession === 'slave' && nobleCount === 0) {
          prof = { profession: 'farmer' }
        }
      }
      enforceSingleProfession(cmn, prof.profession, { nobleRank: prof.nobleRank })
      if (prof.profession === 'noble') nobleCount++
      if (prof.profession === 'slave') slaveCount++
      const allowOut = prof.profession === 'fisher' || prof.profession === 'hunter' || prof.profession === 'farmer' || prof.profession === 'mercenary'
      cmn.haunts = allowOut
        ? [{ location: loc.id, zone: 'town', weight: 1 }, { location: loc.id, zone: 'outskirts', weight: 0.45 }]
        : [{ location: loc.id, zone: 'town', weight: 1 }]
    }
    members.push(cmn.id)
  }
  // 有娼館的城鎮：至少有幾位娼妓（單一互斥職業 prostitute）
  if (zonesOf(loc).includes('brothel')) {
    const have = members.filter((id) => npcRecord(state, id)?.tags?.includes('prostitute')).length
    for (let i = have; i < population.brothel_workers; i++) {
      const worker = generateWorker(state, rng, loc, batch)
      enforceSingleProfession(worker, 'prostitute')
      worker.haunts = [{ location: loc.id, zone: 'town', weight: 1 }]
      members.push(worker.id)
    }
  }
  rosters[locId] = { members, day: state.time.day }
  return rosters[locId]
}

/** 娼妓：普通人，主要待在娼館 */
function generateWorker(state: GameState, rng: Rng, loc: Location, batch?: NpcGenBatch): NpcRecord {
  return generateWorldNpc(state, rng, {
    location: loc,
    kind: 'commoner',
    brothelWorker: true,
    prefix: 'cmn',
    ...(batch ? { batch } : {}),
    joinRoster: false,
  })
}

/** 娼館的老鴇：固定駐守商人（單一職業 madam），固定待在娼館 */
export function madamId(locId: string): string {
  return `keeper_${locId}_brothel`
}

function ensureMadam(state: GameState, loc: Location, batch?: NpcGenBatch) {
  if (!zonesOf(loc).includes('brothel') || npcRecord(state, madamId(loc.id))) return
  const rng = new Rng(hashString(`${state.seed}:madam:${loc.id}`))
  const brothelBlock = settlementBlocks(loc).find((b) => b.indoor && b.kinds.has('brothel')) ?? settlementBlocks(loc).find((b) => b.kinds.has('brothel'))
  const rec = generateNpc(state, rng, {
    id: madamId(loc.id), kind: 'commoner', tags: ['merchant'], occupation: '老鴇', level: rng.int(2, 5),
    location: loc.id, spot: 'brothel', facilityStaff: true, ...(brothelBlock ? { homeArea: brothelBlock.key } : {}), ...(loc.faction ? { faction: loc.faction } : {}),
  }, 'gen', batch)
  enforceSingleProfession(rec, 'madam', { spot: 'brothel', homeArea: brothelBlock?.key, occupation: '老鴇' })
}

const POP_CELL_SHOP: Record<string, ShopType> = {
  shop: 'general', temple: 'temple', tavern: 'tavern', smithy: 'smithy', tailor: 'tailor',
  jeweler: 'jeweler', magic: 'magic', informant: 'informant', adult_shop: 'adult_shop',
  ...Object.fromEntries(COSTUME_SHOPS.map((k) => [k, k])),
}
const POP_EXTRA_FACILITIES = new Set<string>([
  'inn', 'brothel', 'bathhouse', 'bank', 'stable', 'tattoo', 'carver',
  'apothecary', 'bakery', 'butcher', 'cobbler', 'stall',
])
const FACILITY_OCC_LABEL: Record<string, string> = {
  guild: '公會接待員',
  tavern: '酒館掌櫃',
  inn: '旅店掌櫃',
  shop: '雜貨掌櫃',
  temple: '神殿看守',
  informant: '密信情報商',
  bank: '錢莊掌櫃',
  stable: '馬廄看管人',
  gate: '城門看守',
  bakery: '麵包房店主',
  butcher: '肉鋪老闆',
  bathhouse: '浴場掌櫃',
  tattoo: '紋身師',
  carver: '刻印師',
  apothecary: '草藥藥劑師',
  cobbler: '鞋匠',
}

/**
 * 為聚落內每一座功能建築與街邊小攤預先生成專屬「駐守類商人 NPC」（獨立於流動名單，不搶佔平民名額）：
 * - 已有具名固定駐守者（如銀鱗旅店的格蕾塔）直接略過，絕不重複造人；
 * - 街邊攤位（stall）依攤位數配齊 3 位獨立駐守攤主（鮮菜蔬果／河鮮乾貨／香草調料），各自配專屬像素差分與攤位建模。
 */
function ensureStationedStaffForSettlement(state: GameState, loc: Location, batch?: NpcGenBatch): void {
  const blocks = settlementBlocks(loc)
  if (!blocks.length) return
  const rng = new Rng(hashString(`${state.seed}:stationed:${loc.id}`))
  const isFuncKind = (k: string): boolean => k === 'guild' || POP_EXTRA_FACILITIES.has(k) || !!POP_CELL_SHOP[k] || !!shopRules.types[k as ShopType]
  const hasNamedFixed = (kind: string, shopType: ShopType | undefined, areaKey?: string): boolean =>
    namedNpcs.some((n) => {
      if (n.location !== loc.id) return false
      if (n.keeper !== kind && (!shopType || n.keeper !== shopType)) return false
      return !areaKey || !n.fixed?.area || n.fixed.area === areaKey
    })

  const spawnStaff = (
    id: string,
    kind: string,
    homeArea: string,
    shopType?: ShopType,
    stallKind?: StreetStallKind,
  ) => {
    if (npcRecord(state, id)) return
    const spot = shopType === 'general' ? 'shop' : kind
    const prof = stallKind ? 'stall_vendor' : merchantProfessionForSpot(spot, shopType)
    const occ = stallKind
      ? STREET_STALL_META[stallKind].vendorTitle
      : (FACILITY_OCC_LABEL[spot] ?? (prof === 'keeper' ? '駐守掌櫃' : PROFESSION_DEFS[prof].label))
    const rec = generateNpc(state, rng, {
      id,
      kind: 'commoner',
      tags: ['merchant'],
      occupation: occ,
      level: rng.int(2, 5),
      location: loc.id,
      spot,
      ...(loc.faction ? { faction: loc.faction } : {}),
    }, 'mch', batch)
    enforceSingleProfession(rec, prof, { spot, shopType, homeArea, stallKind, occupation: occ })
    rec.stationed = true
    rec.facilityStaff = true
  }

  for (const b of blocks) {
    if (!b.indoor) continue
    const roomKinds = [...b.kinds].filter(isFuncKind).sort()
    for (const kind of roomKinds) {
      if (kind === 'brothel') {
        const mid = madamId(loc.id)
        const existingMadam = npcRecord(state, mid)
        if (!existingMadam) {
          const rec = generateNpc(state, rng, {
            id: mid,
            kind: 'commoner',
            tags: ['merchant'],
            occupation: '老鴇',
            level: rng.int(2, 5),
            location: loc.id,
            spot: 'brothel',
            facilityStaff: true,
            homeArea: b.key,
            ...(loc.faction ? { faction: loc.faction } : {}),
          }, 'gen', batch)
          enforceSingleProfession(rec, 'madam', { spot: 'brothel', homeArea: b.key, occupation: '老鴇' })
        } else if (!existingMadam.homeArea) {
          existingMadam.homeArea = b.key
          existingMadam.stationed = true
          existingMadam.facilityStaff = true
        }
        continue
      }
      const shopType = POP_CELL_SHOP[kind] ?? (shopRules.types[kind as ShopType] ? (kind as ShopType) : undefined)
      if (hasNamedFixed(kind, shopType, b.key)) continue
      const safeBlock = b.key.replace(/[^a-z0-9]/gi, '_')
      const id = kind === 'guild' ? `clerk_${loc.id}_${safeBlock}` : `mch_${loc.id}_${safeBlock}_${kind}`
      spawnStaff(id, kind, b.key, shopType)
    }
  }

  const outdoorBlocksByKind = new Map<string, string[]>()
  for (const b of blocks) {
    if (b.indoor) continue
    for (const k of b.kinds) {
      if (!isFuncKind(k)) continue
      const list = outdoorBlocksByKind.get(k) ?? []
      if (!list.includes(b.key)) list.push(b.key)
      outdoorBlocksByKind.set(k, list)
    }
  }
  for (const [kind, blockKeys] of [...outdoorBlocksByKind.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (kind === 'brothel') continue
    if (kind === 'stall') {
      for (let bi = 0; bi < blockKeys.length; bi++) {
        const blockKey = blockKeys[bi]!
        const safeBlock = blockKey.replace(/[^a-z0-9]/gi, '_')
        const area = settlementArea(blockKey)
        // 1) 所有獨立露天街邊小攤（!c.bldg）：與 3D 小攤建模 1:1 對齊，按室外城區分別配專屬駐守攤主（日出而作、日落而息）
        const stallCoords = area ? freestandingStallCells(area) : []
        const vendorCount = bi === 0 ? Math.max(1, Math.min(8, stallCoords.length || 3)) : Math.min(8, stallCoords.length)
        for (let i = 0; i < vendorCount; i++) {
          const sk = streetStallKindForIndex(i)
          const coord = stallCoords[i]
          const id = bi === 0
            ? (i < 3 ? `mch_${loc.id}_stall_${sk}` : `mch_${loc.id}_stall_${i}_${sk}`)
            : `mch_${loc.id}_${safeBlock}_stall_${i}_${sk}`
          spawnStaff(id, 'stall', blockKey, undefined, sk)
          const spawned = npcRecord(state, id)
          if (spawned && coord) {
            spawned.stationAnchor = { area: blockKey, x: coord.x, y: coord.y }
          }
        }
        // 2) 街邊商鋪廊店（如河谷鎮的穀倉西棧、穀倉麥行、穀倉布行、穀倉果行、穀倉東棧）：各自配 1 位專屬駐守掌櫃（同樣日出而作日落而息）
        const arcades = area ? arcadeStallCells(area) : []
        for (const g of arcades) {
          const safeId = g.bldgId.replace(/[^a-z0-9]/gi, '_')
          const id = bi === 0 ? `mch_${loc.id}_arcade_${safeId}` : `mch_${loc.id}_${safeBlock}_arcade_${safeId}`
          const isCloth = g.bldgName.includes('布')
          const isGrainOrFruit = g.bldgName.includes('麥') || g.bldgName.includes('麦') || g.bldgName.includes('果')
          if (isCloth) {
            spawnStaff(id, 'tailor', blockKey, 'tailor')
            const rec = npcRecord(state, id)
            if (rec) {
              rec.occupation = `${g.bldgName}掌櫃`
              rec.stationAnchor = { area: blockKey, x: g.x, y: g.y }
            }
          } else if (isGrainOrFruit) {
            spawnStaff(id, 'stall', blockKey, undefined, 'produce')
            const rec = npcRecord(state, id)
            if (rec) {
              rec.occupation = `${g.bldgName}掌櫃`
              rec.stationAnchor = { area: blockKey, x: g.x, y: g.y }
            }
          } else {
            spawnStaff(id, 'shop', blockKey, 'general')
            const rec = npcRecord(state, id)
            if (rec) {
              rec.occupation = `${g.bldgName}掌櫃`
              rec.stationAnchor = { area: blockKey, x: g.x, y: g.y }
            }
          }
        }
      }
      continue
    }
    const shopType = POP_CELL_SHOP[kind] ?? (shopRules.types[kind as ShopType] ? (kind as ShopType) : undefined)
    for (let bi = 0; bi < blockKeys.length; bi++) {
      const blockKey = blockKeys[bi]!
      if (hasNamedFixed(kind, shopType, blockKey)) {
        const namedDef = namedNpcs.find((n) =>
          n.location === loc.id
          && (n.keeper === kind || (shopType && n.keeper === shopType))
          && (!n.fixed?.area || n.fixed.area === blockKey),
        )
        if (namedDef) {
          const area = settlementArea(blockKey)
          const anchor = area ? findKind(area, kind as CellKind) : null
          const rec = npcRecord(state, namedDef.id)
          if (rec) {
            rec.spot = kind
            rec.stationed = true
            rec.facilityStaff = true
            rec.homeArea = blockKey
            if (anchor) rec.stationAnchor = { area: blockKey, x: anchor.x, y: anchor.y }
          }
        }
        continue
      }
      const safeBlock = blockKey.replace(/[^a-z0-9]/gi, '_')
      const id =
        bi === 0
          ? (kind === 'guild' ? `clerk_${loc.id}_guild` : `mch_${loc.id}_out_${kind}`)
          : (kind === 'guild' ? `clerk_${loc.id}_${safeBlock}_guild` : `mch_${loc.id}_${safeBlock}_out_${kind}`)
      spawnStaff(id, kind, blockKey, shopType)
      const spawned = npcRecord(state, id)
      const area = settlementArea(blockKey)
      const anchor = area ? findKind(area, kind as CellKind) : null
      if (spawned && anchor) {
        spawned.stationAnchor = { area: blockKey, x: anchor.x, y: anchor.y }
      }
    }
  }
}

// ---- 每天在哪裡 ----

/** 劇情旗標不符合時不出現（固定 NPC 的 requires） */
export function visibleNpc(state: GameState, rec: Pick<NpcRecord, 'id' | 'requires'>): boolean {
  return condMet(state, rec.requires)
}

/** NPC 今天在哪裡（依活躍地點的權重，用 NPC id 或小隊 id＋日期的固定亂數）；沒有活躍地點時為 undefined */
export function whereToday(rec: Pick<NpcRecord, 'id' | 'haunts' | 'group'>, day: number): Haunt | undefined {
  const haunts = rec.haunts ?? []
  if (!haunts.length) return undefined
  const rng = new Rng(hashString(`${rec.group ?? rec.id}@${day}`))
  const i = Number(weightedPick(rng, Object.fromEntries(haunts.map((h, idx) => [String(idx), h.weight]))))
  return haunts[i]
}

/** 所有登錄過的 NPC（遊戲中的紀錄優先，加上還沒登場的具名 NPC） */
export function allNpcs(
  state: GameState,
  flagsSig = flagsSignature(unwrapRaw(state).flags),
  night = isNight(state.time),
  contentRev = contentRevision(),
): NpcRecord[] {
  const seen = new Set<string>()
  const out: NpcRecord[] = []
  const npcs = state.npcs
  if (npcs) {
    for (const id in npcs) {
      const rawRec = npcs[id]
      if (!rawRec || seen.has(rawRec.id)) continue
      const rec = namedNpcById(rawRec.id)
        ? (npcRecordFast(state, rawRec.id, flagsSig, night, contentRev) ?? rawRec)
        : rawRec
      seen.add(rec.id)
      out.push(rec)
    }
  }
  for (let i = 0; i < namedNpcs.length; i++) {
    const id = namedNpcs[i]!.id
    if (seen.has(id)) continue
    const rec = npcRecordFast(state, id, flagsSig, night, contentRev)
    if (!rec || seen.has(rec.id)) continue
    seen.add(rec.id)
    out.push(rec)
  }
  return out
}

/** 地下城的活躍地點：今天在第幾層（依地下城起始層與深度，從表層到深層；保留最深 Boss 層給高階冒險） */
function layerOf(rec: Pick<NpcRecord, 'id' | 'group'>, day: number, locId?: string): number {
  const first = locId ? dungeonFirstLayer(locId) : 0
  const depth = locId ? dungeonDepth(locId) : DUNGEON_LAYERS.length
  const maxIdx = Math.max(first, Math.min(first + 3, depth - 1))
  const span = Math.max(1, maxIdx - first + 1)
  return first + (hashString(`${rec.group ?? rec.id}@${day}:layer`) % span)
}

/** 該冒險者是否允許外出探索地下城：配有地下城 haunts 的角色皆可；生成的各大城市一般冒險者（相容舊存檔僅配 outskirts 者）亦可；固定具名 NPC 若作者未配地下城 haunts 則尊重其原本的城鎮／近郊活動範圍 */
function allowsDungeon(rec: Pick<NpcRecord, 'haunts' | 'generated'>): boolean {
  const haunts = rec.haunts
  if (!haunts?.length) return !!rec.generated
  if (haunts.some((h) => h.zone === 'dungeon')) return true
  return !!rec.generated && haunts.some((h) => h.zone === 'outskirts')
}

/** 幫冒險者決定今天外出地下城時要前往哪一座已解鎖的鄰近地下城（優先常去的 haunts 地下城，也會輪換周邊其他鄰近地下城） */
function resolveDungeonTargetFor(state: GameState, rec: NpcRecord, day: number): string | undefined {
  if (!allowsDungeon(rec)) return undefined
  const isAllowed = (loc: Location) => !loc.park && (!loc.requires || condMet(state, loc.requires))
  const homeId = isSettlement(rec.location) ? rec.location : (whereToday(rec, day)?.location ?? rec.location)
  const nearby = nearbyDungeonsFor(homeId, isAllowed)
  const pool: string[] = []
  for (const h of rec.haunts ?? []) {
    const loc = findLocation(h.location)
    if (loc && loc.type === 'dungeon' && isAllowed(loc)) {
      // 熟悉的主場地下城權重更高（放兩份），同時納入周邊所有可達地下城輪換探索
      pool.push(loc.id, loc.id)
    }
  }
  if (rec.generated) {
    for (const id of nearby) {
      if (!pool.includes(id)) pool.push(id)
    }
  }
  if (!pool.length) return undefined
  return pool[hashString(`${rec.group ?? rec.id}@${day}:dungeon_dest`) % pool.length]
}

/** 檢查非職員冒險者在指定日期與時段是否正外出前往地下城，若命中則回傳目標地下城層的 areaKey */
function activeDungeonAreaFor(
  state: GameState,
  rec: NpcRecord,
  day: number,
  time: { day: number; hour: number; minute: number } = { day, hour: state.time.hour ?? 9, minute: state.time.minute ?? 0 },
): { dungeonId: string; areaKey: string; activity: string } | undefined {
  if (npcKind(rec) !== 'adventurer' || isStaffNpc(rec) || rec.tags?.includes('slave')) return undefined
  if (classifyScheduleArchetype(rec) === 'bard' || !allowsDungeon(rec)) return undefined
  const schedule = resolveNpcSchedule(rec, time)
  if (schedule.venue !== 'dungeon' && schedule.venue !== 'outskirts') return undefined
  const today = whereToday(rec, day)
  if (today) {
    const todayLoc = findLocation(today.location)
    if (todayLoc?.type === 'dungeon' && (!todayLoc.requires || condMet(state, todayLoc.requires))) {
      // 今日偏好地下城的冒險者：在地下城時段直接前往；郊外時段也額外抽 1/4 前往地下城（其餘照常去本城近郊，避免掏空近郊生態）
      const extraDungeon = schedule.venue === 'outskirts' && (hashString(`${rec.group ?? rec.id}@${day}:${Math.floor(time.hour / 2)}:dng`) % 4 === 0)
      if (schedule.venue === 'dungeon' || extraDungeon) {
        return {
          dungeonId: todayLoc.id,
          areaKey: layerKey(todayLoc.id, layerOf(rec, day, todayLoc.id)),
          activity: schedule.venue === 'dungeon' ? schedule.activity : '前往鄰近地下城探險',
        }
      }
    }
  }
  if (schedule.venue !== 'dungeon') return undefined
  const destId = resolveDungeonTargetFor(state, rec, day)
  if (!destId) return undefined
  return {
    dungeonId: destId,
    areaKey: layerKey(destId, layerOf(rec, day, destId)),
    activity: schedule.activity,
  }
}

/** 若冒險者當前已到地下城外出時段、且玩家並不在其先前殘留的城內 movement 所在聚落，則視為該冒險者已出城抵達地下城 */
function dungeonOverrideForStaleMovement(
  state: GameState,
  rec: NpcRecord,
  movement: NpcMovementState,
  day: number,
): string | undefined {
  const movLocId = movement.position.area.split('/')[0]
  if (!movLocId || movLocId === state.location) return undefined
  const movLoc = findLocation(movLocId)
  if (!movLoc || movLoc.type === 'dungeon') return undefined
  return activeDungeonAreaFor(state, rec, day)?.areaKey
}

function pickBlock(rec: Pick<NpcRecord, 'id' | 'kind' | 'tags'>, day: number, blocks: readonly { key: string; indoor?: boolean; kinds: Set<CellKind> }[]): string | undefined {
  if (!blocks.length) return undefined
  // 有室內區塊的城市：大型主城街區、酒館一樓與公會大廳有高人氣，其餘室內點綴訪客
  if (blocks.some((b) => b.indoor)) {
    const isAdv = rec.kind === 'adventurer'
    const rng = new Rng(hashString(`${rec.id}@${day}:block`))
    const weights: Record<string, number> = {}
    for (const b of blocks) {
      let w = b.indoor ? 0.36 : (isAdv ? 8.5 : 12.5)
      if (b.indoor && b.kinds.has('tavern')) w = isAdv ? 3.8 : 2.6
      else if (b.indoor && b.kinds.has('bed')) w = isAdv ? 0.35 : 0.2
      else if (b.indoor && b.kinds.has('guild')) w = isAdv ? 2.2 : 0.4
      else if (b.indoor && (b.kinds.has('shop') || b.kinds.has('inn'))) w = isAdv ? 0.55 : 0.85
      else if (b.indoor && b.kinds.has('temple')) w = (rec.tags?.includes('priest') || rec.tags?.includes('bishop')) ? 5.5 : 0.45
      weights[b.key] = w
    }
    return weightedPick(rng, weights)
  }
  return blocks[hashString(`${rec.id}@${day}:block`) % blocks.length]!.key
}

const SHOP_VENUE_KINDS: readonly CellKind[] = ['shop', 'magic', 'jeweler', 'smithy', 'tailor', 'carver', 'adult_shop']

interface PreferredZoneVenueBuckets {
  readonly all: readonly SettlementBlockInfo[]
  readonly temple: readonly SettlementBlockInfo[]
  readonly tavern: readonly SettlementBlockInfo[]
  readonly shop: readonly SettlementBlockInfo[]
  readonly outdoorOrAll: readonly SettlementBlockInfo[]
}

interface SettlementBlockBuckets {
  readonly rev: number
  readonly all: readonly SettlementBlockInfo[]
  readonly keySet: ReadonlySet<string>
  readonly gateBlockKey: string | undefined
  readonly preferredSpotBlockKey: ReadonlyMap<string, string>
  readonly sleepInns: readonly SettlementBlockInfo[]
  readonly sleepBeds: readonly SettlementBlockInfo[]
  readonly sleepRestAreaKeys: ReadonlySet<string>
  readonly townZone: readonly SettlementBlockInfo[]
  readonly outdoorTown: readonly SettlementBlockInfo[]
  readonly outdoorAll: readonly SettlementBlockInfo[]
  readonly outdoorNoblePalace: readonly SettlementBlockInfo[]
  readonly strollOutdoorBlocks: readonly SettlementBlockInfo[]
  readonly preferredZone: Record<'noble' | 'palace', PreferredZoneVenueBuckets>
  readonly guildIndoor: readonly SettlementBlockInfo[]
  readonly guildOutdoorPrefer: readonly SettlementBlockInfo[]
  readonly indoorTavern: readonly SettlementBlockInfo[]
  readonly tavernOutdoorFallback: readonly SettlementBlockInfo[]
  readonly innIndoor: readonly SettlementBlockInfo[]
  readonly brothelIndoor: readonly SettlementBlockInfo[]
  readonly brothelAny: readonly SettlementBlockInfo[]
  readonly brothelFallback: readonly SettlementBlockInfo[]
  readonly shopIndoor: readonly SettlementBlockInfo[]
  readonly shopOutdoorPrefer: readonly SettlementBlockInfo[]
  readonly templeIndoor: readonly SettlementBlockInfo[]
  readonly templeOutdoorPrefer: readonly SettlementBlockInfo[]
  readonly noblePool: readonly SettlementBlockInfo[]
  readonly nobleFallback: readonly SettlementBlockInfo[]
  readonly defaultPool: readonly SettlementBlockInfo[]
}

const settlementBucketsCache = new Map<string, SettlementBlockBuckets>()

function buildPreferredZoneBuckets(blocks: readonly SettlementBlockInfo[], zone: 'noble' | 'palace'): PreferredZoneVenueBuckets {
  const all = blocks.filter((b) => b.zone === zone)
  const zOut = all.filter((b) => !b.indoor)
  return {
    all,
    temple: all.filter((b) => b.kinds.has('temple')),
    tavern: all.filter((b) => b.kinds.has('tavern')),
    shop: all.filter((b) => SHOP_VENUE_KINDS.some((k) => b.kinds.has(k))),
    outdoorOrAll: zOut.length ? zOut : all,
  }
}

function getSettlementBuckets(loc: Location): SettlementBlockBuckets {
  const rev = gridLayoutRevision()
  const cacheKey = `${loc.id}:${loc.type}`
  const hit = settlementBucketsCache.get(cacheKey)
  if (hit && hit.rev === rev) return hit

  const blocks = settlementBlocks(loc)
  const keySet = new Set<string>()
  const preferredSpotBlockKey = new Map<string, string>()
  const firstAnyByKind = new Map<string, string>()
  const sleepRestAreaKeys = new Set<string>()
  let gateBlockKey: string | undefined

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!
    keySet.add(b.key)
    if (!gateBlockKey && b.kinds.has('gate')) gateBlockKey = b.key
    if (b.indoor && (b.kinds.has('inn') || (b.kinds.has('bed') && !b.kinds.has('brothel')) || b.kinds.has('tavern'))) {
      sleepRestAreaKeys.add(b.key)
    }
    for (const k of b.kinds) {
      if (b.indoor && !preferredSpotBlockKey.has(k)) preferredSpotBlockKey.set(k, b.key)
      if (!firstAnyByKind.has(k)) firstAnyByKind.set(k, b.key)
    }
  }
  for (const [k, areaKey] of firstAnyByKind) {
    if (!preferredSpotBlockKey.has(k)) preferredSpotBlockKey.set(k, areaKey)
  }

  const townZone = blocks.filter((b) => b.zone === 'town')
  const outdoorTown = blocks.filter((b) => !b.indoor && b.zone === 'town')
  const outdoorAll = blocks.filter((b) => !b.indoor)
  const outdoorNoblePalace = blocks.filter((b) => !b.indoor && (b.zone === 'noble' || b.zone === 'palace'))
  const anyNoblePalace = blocks.filter((b) => b.zone === 'noble' || b.zone === 'palace')
  const strollOutdoorBlocks = blocks.filter((b) => !b.indoor && b.zone !== 'outskirts' && b.zone !== 'dungeon')

  const sleepInns = blocks.filter((b) => b.indoor && b.kinds.has('inn'))
  const sleepBeds = blocks.filter((b) => b.indoor && b.kinds.has('bed') && !b.kinds.has('brothel'))
  const indoorTavern = blocks.filter((b) => b.indoor && b.kinds.has('tavern'))
  const tavernOutPrefer = outdoorAll.filter((b) => b.kinds.has('tavern') || b.zone === 'town')
  const brothelFallbackRaw = blocks.filter((b) => b.kinds.has('tavern') || (!b.indoor && b.zone === 'town'))
  const outMarkets = outdoorAll.filter((b) => b.key.endsWith('/market') || b.key.endsWith('/docks') || b.key.endsWith('/ferry') || b.key.endsWith('/gate') || b.key.endsWith('/bank'))
  const outSacred = outdoorAll.filter((b) => b.key.endsWith('/sanctum') || b.key.endsWith('/palace') || b.key.endsWith('/town') || b.key.endsWith('/village'))

  const buckets: SettlementBlockBuckets = {
    rev,
    all: blocks,
    keySet,
    gateBlockKey,
    preferredSpotBlockKey,
    sleepInns,
    sleepBeds,
    sleepRestAreaKeys,
    townZone,
    outdoorTown,
    outdoorAll,
    outdoorNoblePalace,
    strollOutdoorBlocks,
    preferredZone: {
      noble: buildPreferredZoneBuckets(blocks, 'noble'),
      palace: buildPreferredZoneBuckets(blocks, 'palace'),
    },
    guildIndoor: blocks.filter((b) => b.indoor && b.kinds.has('guild')),
    guildOutdoorPrefer: outdoorAll.filter((b) => b.kinds.has('guild') || b.key.endsWith('/gate') || b.key.endsWith('/docks') || b.key.endsWith('/ferry')),
    indoorTavern,
    tavernOutdoorFallback: tavernOutPrefer.length ? tavernOutPrefer : outdoorAll,
    innIndoor: blocks.filter((b) => b.indoor && (b.kinds.has('inn') || b.kinds.has('bed'))),
    brothelIndoor: blocks.filter((b) => b.indoor && b.kinds.has('brothel')),
    brothelAny: blocks.filter((b) => b.kinds.has('brothel')),
    brothelFallback: brothelFallbackRaw.length ? brothelFallbackRaw : blocks,
    shopIndoor: blocks.filter((b) => b.indoor && SHOP_VENUE_KINDS.some((k) => b.kinds.has(k))),
    shopOutdoorPrefer: outMarkets.length ? outMarkets : outdoorTown,
    templeIndoor: blocks.filter((b) => b.indoor && b.kinds.has('temple')),
    templeOutdoorPrefer: outSacred.length ? outSacred : outdoorAll,
    noblePool: outdoorNoblePalace.length ? outdoorNoblePalace : anyNoblePalace,
    nobleFallback: outdoorTown.length ? outdoorTown : blocks,
    defaultPool: outdoorAll.length ? outdoorAll : townZone,
  }
  settlementBucketsCache.set(cacheKey, buckets)
  return buckets
}

/** 該 NPC 的 haunts 是否允許外出至近郊／地下城（刻意只配 zone:'town' 的城內角色如密探商人、偶像不亂跑去郊外打怪） */
function allowsOutskirts(rec: Pick<NpcRecord, 'haunts'>): boolean {
  const haunts = rec.haunts
  if (!haunts?.length) return false
  return haunts.some((h) => h.zone === 'outskirts' || h.zone === 'dungeon')
}

/** 夜間歸寢（sleep）時該城鎮對應的真實室內休息區塊（優先旅店室內，次選非娼館床鋪或酒館室內），讓 NPC 實際走進屋裡睡覺而非停在街頭或野外 */
function sleepRestAreaKey(rec: Pick<NpcRecord, 'id'>, day: number, loc: Location): string | undefined {
  const buckets = getSettlementBuckets(loc)
  if (buckets.sleepInns.length) return buckets.sleepInns[hashString(`${rec.id}@${day}:sleep_inn`) % buckets.sleepInns.length]!.key
  if (buckets.sleepBeds.length) return buckets.sleepBeds[hashString(`${rec.id}@${day}:sleep_bed`) % buckets.sleepBeds.length]!.key
  if (buckets.indoorTavern.length) return buckets.indoorTavern[hashString(`${rec.id}@${day}:sleep_tavern`) % buckets.indoorTavern.length]!.key
  return undefined
}

/** 判斷已被 npcMovement 接管的 NPC 是否已真實走進室內休息區並處於當前夜間入睡時段（防止跨城多日後白天仍睡死舊城、或夜間點擊對話時當場秒睡蒸發） */
function isSleepingInRestArea(
  state: Pick<GameState, 'time'>,
  movement: NpcMovementState,
  rec: Pick<NpcRecord, 'id' | 'location' | 'kind' | 'class' | 'tags' | 'occupation' | 'group'>,
): boolean {
  if (movement.status !== 'arrived' || !movement.scheduleKey?.endsWith(':sleep')) return false
  if (resolveNpcSchedule(rec, state.time).venue !== 'sleep') return false
  const locId = areaLocationId(movement.position.area) ?? rec.location
  const loc = findLocation(locId)
  if (!loc || loc.type === 'dungeon') return false
  return getSettlementBuckets(loc).sleepRestAreaKeys.has(movement.position.area)
}

/** 依 24 小時活人日程的目標場所，挑出最契合的城鎮區塊（預分桶 O(1) 查表＋取模，零臨時陣列配置；兼顧室內設施與室外大街／市集／聖坪／王宮活力） */
function pickScheduledBlock(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'tags'>,
  day: number,
  loc: Location,
  venue: ScheduleVenue,
  preferredZone?: Zone,
): string | undefined {
  const buckets = getSettlementBuckets(loc)
  if (!buckets.all.length) return undefined
  const pickOne = (pool: readonly SettlementBlockInfo[], salt: string) =>
    pool[hashString(`${rec.id}@${day}:${salt}`) % pool.length]?.key
  const rollPct = (salt: string) => hashString(`${rec.id}@${day}:${salt}:io`) % 100
  const { outdoorTown, outdoorAll, outdoorNoblePalace } = buckets

  // 貴族／皇族等僅在 noble／palace 活動的角色：限制在所屬高端區內，不跑去平民街區或雜貨鋪
  if (preferredZone === 'noble' || preferredZone === 'palace') {
    const zb = buckets.preferredZone[preferredZone]
    if (zb.all.length) {
      if (venue === 'temple' && zb.temple.length) return pickOne(zb.temple, 'zone_temple')
      if (venue === 'tavern' && zb.tavern.length) return pickOne(zb.tavern, 'zone_tavern')
      if (venue === 'shop' && zb.shop.length) return pickOne(zb.shop, 'zone_shop')
      return pickOne(zb.outdoorOrAll, `zone_${preferredZone}`)
    }
  }

  // 依照比例在「室內設施」與「對應室外主街／露天市集」之間分流，讓室內外都充滿煙火氣
  const pickIndoorOrOutdoor = (
    indoorPool: readonly SettlementBlockInfo[],
    outdoorPrefer: readonly SettlementBlockInfo[],
    indoorPct: number,
    salt: string,
  ): string | undefined => {
    const outPool = outdoorPrefer.length ? outdoorPrefer : (outdoorTown.length ? outdoorTown : outdoorAll)
    if (indoorPool.length && outPool.length) {
      return rollPct(salt) < indoorPct ? pickOne(indoorPool, `${salt}_in`) : pickOne(outPool, `${salt}_out`)
    }
    if (indoorPool.length) return pickOne(indoorPool, `${salt}_in`)
    if (outPool.length) return pickOne(outPool, `${salt}_out`)
    return pickBlock(rec, day, buckets.townZone)
  }

  switch (venue) {
    case 'guild':
      return pickIndoorOrOutdoor(buckets.guildIndoor, buckets.guildOutdoorPrefer, 50, 'guild')
    case 'tavern':
      if (buckets.indoorTavern.length) return pickOne(buckets.indoorTavern, 'tavern_in')
      return pickOne(buckets.tavernOutdoorFallback, 'tavern_out')
    case 'inn':
      return pickIndoorOrOutdoor(buckets.innIndoor, outdoorTown, 50, 'inn')
    case 'brothel':
      if (buckets.brothelIndoor.length) return pickOne(buckets.brothelIndoor, 'brothel')
      if (buckets.brothelAny.length) return pickOne(buckets.brothelAny, 'brothel')
      // 城鎮沒有娼館時，優雅退回酒館或城內主街
      return pickOne(buckets.brothelFallback, 'brothel_fb')
    case 'shop':
      // 露天魚市、珍珠沙灘攤與大集市皆為熱門採買點：65% 留在室外逛市集，35% 進店內挑選
      return pickIndoorOrOutdoor(buckets.shopIndoor, buckets.shopOutdoorPrefer, 35, 'shop')
    case 'temple':
      // 大聖堂聖坪、海靈祠廣場與神殿外庭同樣吸引大量香客與朝聖者
      return pickIndoorOrOutdoor(buckets.templeIndoor, buckets.templeOutdoorPrefer, 40, 'temple')
    case 'noble':
      if (buckets.noblePool.length) return pickOne(buckets.noblePool, 'noble')
      return pickOne(buckets.nobleFallback, 'noble_fb')
    case 'street':
      // 讓王宮廣場、大聖堂聖坪與貴族大道也有巡衛、訪客、商旅與朝聖者自然漫步，徹底告別 0 人空區
      if (outdoorNoblePalace.length && outdoorTown.length) {
        return rollPct('street_zone') < 22
          ? pickOne(outdoorNoblePalace, 'street_np')
          : pickOne(outdoorTown, 'street')
      }
      if (outdoorAll.length) return pickOne(outdoorAll, 'street')
      return pickBlock(rec, day, buckets.townZone)
    default:
      return pickBlock(rec, day, buckets.defaultPool)
  }
}

function countRecordKeys(obj: Record<string, unknown> | undefined): number {
  if (!obj) return 0
  let n = 0
  for (const _ in obj) n++
  return n
}

interface SlaveMasterCache {
  day: number
  npcsRef: GameState['npcs']
  count: number
  byLoc: Map<string, NpcRecord[]>
}
const slaveMasterCache = new WeakMap<GameState, SlaveMasterCache>()

/**
 * 奴隸（tags 含 'slave'）絕對無法獨立出現在地圖上：
 * 確定性綁定同城一位存活、未入主角隊且此刻在場的貴族或皇族主人；若目前無在場的貴族／皇族則回傳 undefined。
 */
export function resolveSlaveMaster(
  state: GameState,
  slave: NpcRecord,
  day = state.time.day,
  allies?: AllyPlacements,
  batch?: NpcBatchContext,
): NpcRecord | undefined {
  if (!slave.tags?.includes('slave')) return undefined
  const memoKey = batch ? `${slave.id}@${day}` : ''
  if (batch?.slaveMasterMemo?.has(memoKey)) {
    return batch.slaveMasterMemo.get(memoKey)
  }
  const todayLoc = whereToday(slave, day)?.location ?? slave.location
  const rawState = unwrapRaw(state)
  const rawNpcs = unwrapRaw(state.npcs)
  const count = batch ? (batch.npcsCount ??= countRecordKeys(rawNpcs)) : countRecordKeys(rawNpcs)
  let entry = slaveMasterCache.get(rawState)
  if (!entry || entry.day !== day || entry.npcsRef !== rawNpcs || entry.count !== count) {
    entry = { day, npcsRef: rawNpcs, count, byLoc: new Map() }
    slaveMasterCache.set(rawState, entry)
  }
  let nobles = entry.byLoc.get(todayLoc)
  if (!nobles) {
    nobles = localCandidatesFor(state, todayLoc, undefined, allies, batch)
      .filter((r) =>
        !r.tags?.includes('slave')
        && (r.tags?.includes('noble') || r.tags?.includes('royal'))
        && (r.location === todayLoc || whereToday(r, day)?.location === todayLoc),
      )
      .sort((a, b) => a.id.localeCompare(b.id))
    entry.byLoc.set(todayLoc, nobles)
  }
  const inParty = batch?.partyIds ?? buildPartyIdSet(state)
  const candidates = nobles.filter((r) => r.id !== slave.id && !r.dead && !inParty.has(r.id))
  let resolved: NpcRecord | undefined
  if (candidates.length) {
    // 依奴隸 id＋日期做確定性起點輪詢，挑出一位此刻真正在場（非歸寢）的貴族／皇族主人
    const start = hashString(`${slave.id}@${day}:master`) % candidates.length
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[(start + i) % candidates.length]!
      const area = areaOf(state, cand, day, allies, batch)
      if (area) {
        resolved = cand
        break
      }
    }
  }
  if (batch) {
    ;(batch.slaveMasterMemo ??= new Map()).set(memoKey, resolved)
  }
  return resolved
}

/** 解析功能性建築駐守商人／店主所屬的專屬店面建築區塊（保證永遠歸屬本城） */
function resolveStaffHomeArea(
  rec: NpcRecord,
  buckets: SettlementBlockBuckets,
  staffSpot?: string,
): string | undefined {
  if (rec.homeArea && buckets.keySet.has(rec.homeArea)) {
    return rec.homeArea
  }
  if (staffSpot) {
    const matched = buckets.preferredSpotBlockKey.get(staffSpot)
    if (matched) return matched
  }
  return buckets.all[0]?.key
}

/** NPC 此刻在哪個區域（區域 key）；若此刻歸寢休息或不在地圖上時為 undefined */
export function areaOf(state: GameState, rec: NpcRecord, day = state.time.day, allies?: AllyPlacements, batch?: NpcBatchContext): string | undefined {
  if (rec.dead) return undefined
  if (rec.awayUntilDay && day <= rec.awayUntilDay) return undefined
  // 特殊任務在場的友方：站在任務點旁邊（不看自己的出現條件）；allies 是一次算好的整批（peopleHere）
  const ally = allyPlacement(state, rec.id, allies)
  if (ally) return ally.area
  // 暫時停駐／寄放酒館／留守看家／同居者（如收編離隊後的蕾婭）：優先於原始劇情出場條件 requires，避免收編後被 requires 攔截蒸發
  if (rec.at && day <= rec.at.until) return rec.at.area
  if (!rec.staying && !rec.cohabit && !visibleNpc(state, rec)) return undefined
  // 在線索事件裡登場、等主角去的人：不在城裡
  if (inLeadEvent(state, rec.id)) return undefined
  // 劇情階段覆寫的固定站位（如星屑三重奏夜間回專屬後台）優先於小隊跟隨，避免隊員被拽去擠在隊長格旁
  const fixed = fixedCell(rec)
  if (fixed && rec.stage !== undefined) return fixed.area
  // 小隊的隊員：今天跟著隊長
  const lead = followsLeader(state, rec, day)
  if (lead) return areaOf(state, lead, day, allies, batch)
  // 固定 NPC：站在指定的格子
  if (fixed) return fixed.area
  // 舊存檔遺留的城門駐守商人（出城不需商人看守）：直接隱藏不再佔位
  if (rec.spot === 'gate' && /^(mch|staff)_/.test(rec.id)) return undefined
  // 功能性建築駐守商人／店主／街邊攤主／穀倉掌櫃（日出而作、日落而息，絕不離開所屬城市）：
  if (isFixedFacilityStaff(rec) && !(batch ? batch.partyIds.has(rec.id) : state.party.some((m) => m.id === rec.id))) {
    const loc = locationById(rec.location)
    const buckets = getSettlementBuckets(loc)
    const staffSpot = npcSpot(rec)
    const homeArea = rec.stationAnchor?.area ?? resolveStaffHomeArea(rec, buckets, staffSpot)
    if (homeArea) {
      const phase = resolveShopkeeperPhase(rec.id, day, { hour: state.time.hour ?? 9, minute: state.time.minute ?? 0 }, undefined, staffSpot)
      if (phase.mode === 'sleep') return undefined
      if (phase.mode === 'off_duty_tavern') {
        const tavernKey = buckets.preferredSpotBlockKey.get('tavern')
        if (tavernKey) return tavernKey
      }
      if (phase.mode === 'city_stroll') {
        const outdoorBlocks = buckets.strollOutdoorBlocks
        if (outdoorBlocks.length > 0) {
          return outdoorBlocks[phase.strollIndex % outdoorBlocks.length]!.key
        }
      }
      return homeArea
    }
  }
  // 跨城旅途中的固定 NPC 不出現在任何城內區塊
  if (day === state.time.day && validNpcJourney(state.npcJourneys?.[rec.id])) return undefined
  // 已接管的居民只以持久化的實際位置為準；日程與 Boss 流動不再重置位置。
  // 若已真實走回室內旅店／休息點且當前確屬夜間歸寢時段，則回客房歇息（從大廳與街頭消失，天亮再出門）。
  const movement = state.npcMovement?.[rec.id]
  if (day === state.time.day && validNpcMovement(movement) && !rec.tags?.includes('slave')) {
    const dungeonArea = dungeonOverrideForStaleMovement(state, rec, movement, day)
    if (dungeonArea) return dungeonArea
    return isSleepingInRestArea(state, movement, rec) ? undefined : movement.position.area
  }
  // 世界 Boss 專屬大圖跨地圖動態流動：按每 4 小時時段從城鎮真實冒險者中輪換進林攻略 Boss 或打小怪，時段結束自動回城或去其他地點，絕不固定焊死！
  const wbDest = batch && batch.wbDay === day
    ? (batch.wbTable.get(rec.id) ? `sm/${batch.wbTable.get(rec.id)!.wb.specialMapId}` : undefined)
    : worldBossFlowAreaFor(state, rec.id, day)
  if (wbDest) return wbDest

  // 奴隸絕對規則（除非是固定駐點職員）：完全無法獨立出現，必定緊跟綁定的貴族或皇族
  if (rec.tags?.includes('slave') && !isStaffNpc(rec)) {
    const master = resolveSlaveMaster(state, rec, day, allies, batch)
    return master ? areaOf(state, master, day, allies, batch) : undefined
  }

  const today = whereToday(rec, day)
  if (today) {
    const loc = locationById(today.location)
    const schedule = resolveNpcSchedule(rec, { day, hour: state.time.hour ?? 9, minute: state.time.minute ?? 0 })

    const preferredZone = today.zone === 'noble' || today.zone === 'palace' ? today.zone : undefined

    // 夜晚已進入房間歸寢休息：從室外／大廳消失
    if (schedule.venue === 'sleep') return undefined

    // 歸屬地下城時：在地下城時段（或部分外出時段）前往地下城，其餘時間在相鄰城鎮（含近郊與城內場所）照作息活動
    if (loc.type === 'dungeon') {
      const dungeonTrip = activeDungeonAreaFor(state, rec, day)
      if (dungeonTrip) return dungeonTrip.areaKey
      const homeSettlement = isSettlement(rec.location)
        ? locationById(rec.location)
        : locationById(neighbors(loc.id).find(isSettlement) ?? rec.location)
      if (!isSettlement(homeSettlement.id)) return undefined
      if (schedule.venue === 'outskirts') {
        return allowsOutskirts(rec)
          ? outskirtsKey(homeSettlement.id)
          : pickScheduledBlock(rec, day, homeSettlement, rec.tags?.includes('merchant') ? 'shop' : 'street', preferredZone)
      }
      return pickScheduledBlock(rec, day, homeSettlement, schedule.venue === 'dungeon' ? 'guild' : schedule.venue, preferredZone)
    }

    // 地下城外出活動：各大城市冒險者（非吟遊詩人）外出探險時，前往周邊已解鎖的地下城
    if (schedule.venue === 'dungeon') {
      const destId = npcKind(rec) === 'adventurer' && !isStaffNpc(rec) ? resolveDungeonTargetFor(state, rec, day) : undefined
      if (destId) return layerKey(destId, layerOf(rec, day, destId))
      return allowsOutskirts(rec)
        ? outskirtsKey(loc.id)
        : pickScheduledBlock(rec, day, loc, 'guild', preferredZone)
    }

    // 郊外活動：貴族／皇族／娼妓／商人／孩童在日程引擎裡已排除 outskirts；只設 zone:'town' 的城內角色亦留在城內
    if (schedule.venue === 'outskirts') {
      if (allowsOutskirts(rec)) return outskirtsKey(loc.id)
      const fallbackVenue: ScheduleVenue = rec.tags?.includes('merchant') ? 'shop' : 'street'
      return pickScheduledBlock(rec, day, loc, fallbackVenue, preferredZone)
    }

    // 城內各場所（冒險者公會、酒館、旅店、商店、娼館、神殿、貴族街區、城市街道）
    return pickScheduledBlock(rec, day, loc, schedule.venue, preferredZone)
  }

  // 沒有活躍地點：職員在自己的設施所在的區塊；其他人（舊資料、入住旅館時認識的人……）要認識才找得到
  const loc = locationById(rec.location)
  const buckets = getSettlementBuckets(loc)
  const spot = npcSpot(rec)
  if (spot) {
    if (state.position?.area?.startsWith(`${rec.location}/`)) {
      const cur = currentArea(state)
      if (cur.kind === 'settlement' && (effectiveKind(currentCell(state)) === spot || cur.cells.some((c) => c.kind === spot))) {
        return cur.key
      }
    }
    return buckets.preferredSpotBlockKey.get(spot)
  }
  if (!state.relationships?.[rec.id]) return undefined
  return pickBlock(rec, day, buckets.townZone)
}

/** 東大陸（炎華之地）的地區：「今天在哪」跨大陸時另外註明 */
const EAST = new Set(['yanhua_south', 'yanhua_north'])
const continentOf = (region: string | undefined) => (region && EAST.has(region) ? '炎華之地' : '中央大陸')
function regionOfArea(key: string): string | undefined {
  const locId = key.startsWith('sm/') ? specialMaps[key.slice(3)]?.location : key.split('/')[0]
  return locId ? geography.locations.find((l) => l.id === locId)?.region : undefined
}

/**
 * 認識的人此刻在哪（人際關係頁的「所在」；docs/NPC_SYSTEM.md 第 5 節）：和地圖上擺人用同一套（areaOf），
 * 只算名字、不建地圖。在另一片大陸時另外註明。allies 是一次算好的任務友方（整批查的時候傳進來）。
 */
export function whereaboutsText(state: GameState, rec: NpcRecord, allies?: AllyPlacements): string {
  if (rec.dead) return '已經不在人世'
  // 被制伏、倒在地上等你處置的人：在你手上（處置完之前不能離開，通常就在身邊）
  const held = state.captives?.npcs.includes(rec.id) ? state.captives.area : undefined
  if (held) return held === currentArea(state).key ? '被你制伏，在身邊' : `被你制伏，在${areaKeyName(held)}`
  const journey = state.npcJourneys?.[rec.id]
  if (validNpcJourney(journey)) {
    const jp = npcJourneyPosition(journey)
    if (jp.kind === 'gate') {
      const destName = geography.locations.find((l) => l.id === jp.location)?.name ?? jp.location
      return `剛抵達${destName}城門外`
    }
    const fromName = geography.locations.find((l) => l.id === jp.from)?.name ?? jp.from
    const toName = geography.locations.find((l) => l.id === jp.to)?.name ?? jp.to
    return `正從${fromName}前往${toName}的途中`
  }
  const followLead = !(fixedCell(rec) && rec.stage !== undefined) ? followsLeader(state, rec) : undefined
  const leadJourney = followLead ? state.npcJourneys?.[followLead.id] : undefined
  if (followLead && validNpcJourney(leadJourney)) {
    const jp = npcJourneyPosition(leadJourney)
    if (jp.kind === 'gate') {
      const destName = geography.locations.find((l) => l.id === jp.location)?.name ?? jp.location
      return `隨${followLead.name}剛抵達${destName}城門外`
    }
    const fromName = geography.locations.find((l) => l.id === jp.from)?.name ?? jp.from
    const toName = geography.locations.find((l) => l.id === jp.to)?.name ?? jp.to
    return `隨${followLead.name}正從${fromName}前往${toName}的途中`
  }
  const key = areaOf(state, rec, state.time.day, allies)
  if (!key) {
    const sleepOwner = followLead ?? rec
    if (sleepOwner.haunts?.length) {
      const sched = resolveNpcSchedule(sleepOwner, state.time)
      if (sched.venue === 'sleep') {
        const homeName = isSettlement(sleepOwner.location) ? locationById(sleepOwner.location).name : ''
        return homeName ? `正在${homeName}的房內歇息` : '正在房內歇息'
      }
      if (sched.venue === 'follow_master') return '隨侍在主人宅邸中'
    }
    return '行蹤不明'
  }
  const here = currentArea(state).key === key
  const name = areaKeyName(key)
  const there = continentOf(regionOfArea(key))
  const mine = continentOf(locationById(state.location).region)
  return `${here ? '就在這一帶：' : ''}${name}${there !== mine ? `（在${there}，不在這片大陸）` : ''}`
}

/** 認識的人今天在哪：用 id 查（不會把還沒登場的固定 NPC 寫進存檔，但會正確套用當前劇情階段與晝夜） */
export function whereaboutsOf(state: GameState, id: string, allies?: AllyPlacements): string {
  const rec = effectiveNpcRecord(state, id)
  return rec ? whereaboutsText(state, rec, allies) : '行蹤不明'
}

/** 地標的格子：依地標的類型（landmarks.json 的 types）決定生成的人站在這裡的權重，取各類型裡最高的 */
function landmarkWeight(kind: string, who: NpcKind, tags: string[]): number {
  const l = landmarkDef(kind)
  if (!l) return 0
  let w = 0
  for (const t of l.types) {
    const npc = landmarkTypes[t]?.npc
    if (!npc) continue
    w = Math.max(w, npc[who] ?? 0, ...tags.map((g) => npc.tags?.[g] ?? 0))
  }
  return w
}

/** 固定站的格子：有明確 fixed 座標優先；否則待在地標且未透過階段搬離原城／改走 haunts 的人維持站在地標上 */
export function fixedCell(rec: NpcRecord): { area: string; x: number; y: number } | undefined {
  if (rec.fixed) return rec.fixed
  if (rec.landmark) {
    if (rec.stage === undefined || (!rec.haunts?.length && rec.location === namedNpcById(rec.id)?.location)) {
      const l = landmarkDef(rec.landmark)
      if (l) return l.at
    }
  }
  return undefined
}

// 隨機的人在格子上的分佈：城內優先聚集在廣場、主幹道、碼頭棧橋與石橋，避免散落到地圖邊角草坪；野外維持草地與林徑
const CELL_WEIGHTS: Record<NpcKind, Partial<Record<CellKind, number>>> = {
  adventurer: { tavern: 6, guild: 5, inn: 2.2, plaza: 5.2, floor: 3.8, bridge: 3.2, alley: 1.8, carpet: 2.2, sand: 2.0, shop: 1.5, temple: 0.8, resource: 1, quest: 1, safe: 2, grass: 0.25, tallgrass: 0.6, trail: 1.8 },
  commoner: { plaza: 5.8, floor: 4.5, bridge: 3.5, alley: 2.4, sand: 2.2, carpet: 1.8, shop: 2.5, tavern: 1.4, inn: 1.2, temple: 1.4, resource: 1, quest: 1, grass: 0.12 },
}
const TAG_CELLS: Record<string, Partial<Record<CellKind, number>>> = {
  priest: { temple: 8 },
  bishop: { temple: 10 },
  merchant: { shop: 4, plaza: 3 },
  prostitute: { brothel: 10 },
}

/** 畫面上 NPC 自主散步離開原始格、但玩家實際走到其身邊點擊對話時，暫時記錄其在當前區域的真實停步格（切區／結束對話即清除，不寫入存檔） */
const liveNpcCells = new WeakMap<GameState, Map<string, { area: string; x: number; y: number }>>()

export function setLiveNpcCell(state: GameState, id: string, area: string, x: number, y: number): void {
  const raw = unwrapRaw(state)
  let map = liveNpcCells.get(raw)
  if (!map) {
    map = new Map()
    liveNpcCells.set(raw, map)
  }
  map.set(id, { area, x, y })
}

export function clearLiveNpcCells(state: GameState, id?: string): void {
  const map = liveNpcCells.get(unwrapRaw(state))
  if (!map) return
  if (id) map.delete(id)
  else map.clear()
}

/** 玩家已主動點擊並展開對話框的同區 NPC（開啟對話框後可直接交談／互動，不需再貼近） */
const activeDialogueNpcs = new WeakMap<GameState, string | null>()

export function setActiveDialogueNpc(state: GameState, id: string | null): void {
  activeDialogueNpcs.set(unwrapRaw(state), id)
}

export function activeDialogueNpcOf(state: GameState): string | null {
  return activeDialogueNpcs.get(unwrapRaw(state)) ?? null
}

/** NPC 在區域裡的格子：職員在自己的設施，暫時待著的人在指定的格子，其他人依日期與時段（每 6 小時）分佈 */
export function npcCell(state: GameState, rec: NpcRecord, area: Area, allies?: AllyPlacements, batch?: NpcBatchContext): { x: number; y: number } | null {
  if (area.kind === 'settlement') {
    try { area = getArea(state, area.key) } catch { /* 特殊或無對應區塊時保留傳入地圖 */ }
  }
  const pinned = liveNpcCells.get(unwrapRaw(state))?.get(rec.id)
  if (pinned && pinned.area === area.key && pinned.x >= 0 && pinned.y >= 0 && pinned.x < area.width && pinned.y < area.height) {
    return { x: pinned.x, y: pinned.y }
  }
  const ally = allyPlacement(state, rec.id, allies)
  if (ally?.area === area.key) return { x: ally.x, y: ally.y }
  if (rec.at && rec.at.area === area.key && state.time.day <= rec.at.until) return { x: rec.at.x, y: rec.at.y }
  // 劇情階段覆寫的固定站位優先於小隊跟隨
  const fixed = fixedCell(rec)
  if (fixed && rec.stage !== undefined) {
    return fixed.area === area.key && fixed.x < area.width && fixed.y < area.height ? { x: fixed.x, y: fixed.y } : null
  }
  // 小隊的隊員：站在隊長旁邊
  const lead = followsLeader(state, rec)
  if (lead) {
    const at = npcCell(state, lead, area, allies, batch)
    return at ? besideCell(area, at, rec.id) : null
  }
  if (fixed?.area === area.key && fixed.x < area.width && fixed.y < area.height) return { x: fixed.x, y: fixed.y }
  // 奴隸（非職員）：強制站在綁定的貴族／皇族主人身邊，絕不獨自遊蕩
  if (rec.tags?.includes('slave') && !isStaffNpc(rec)) {
    const master = resolveSlaveMaster(state, rec, state.time.day, allies, batch)
    if (!master) return null
    const at = npcCell(state, master, area, allies, batch)
    return at ? besideCell(area, at, rec.id) : null
  }
  // 功能性建築駐守商人／店主／街邊攤主／穀倉掌櫃：日間營業時段穩守各自店面或攤位正面；傍晚下班去酒館或散步時自然落位
  const spot = (rec.facilityStaff || rec.keeper || rec.stationed || !rec.haunts?.length) ? npcSpot(rec) : undefined
  if (isFixedFacilityStaff(rec)) {
    const phase = resolveShopkeeperPhase(rec.id, state.time.day, state.time, undefined, spot)
    if (phase.mode === 'sleep') return null
    if (phase.mode === 'in_shop') {
      if (rec.stationAnchor && rec.stationAnchor.area === area.key && rec.stationAnchor.x < area.width && rec.stationAnchor.y < area.height) {
        return { x: rec.stationAnchor.x, y: rec.stationAnchor.y }
      }
      const isStallStaff = rec.profession === 'stall_vendor' || !!rec.stallKind || spot === 'stall'
      if (isStallStaff) {
        const coords = freestandingStallCells(area)
        if (coords.length > 0) {
          const order: StreetStallKind[] = ['produce', 'fish_dried', 'spice_herb']
          const idx = Math.max(0, order.indexOf(rec.stallKind ?? 'produce')) % coords.length
          return coords[idx]!
        }
      }
      if (spot) {
        const pos = findKind(area, spot as CellKind)
        if (pos) return pos
      }
    }
  } else {
    if (validNpcJourney(state.npcJourneys?.[rec.id])) return null
    const movement = state.npcMovement?.[rec.id]
    if (validNpcMovement(movement) && !rec.tags?.includes('slave')) {
      const dungeonOverride = dungeonOverrideForStaleMovement(state, rec, movement, state.time.day)
      if (!dungeonOverride) {
        if (isSleepingInRestArea(state, movement, rec)) return null
        return movement.position.area === area.key
          ? { x: Math.floor(movement.position.x), y: Math.floor(movement.position.y) }
          : null
      }
      if (dungeonOverride !== area.key) return null
    }
    if (spot) return findKind(area, spot as CellKind)
  }
  if (area.kind === 'special' && worldBossByMap(area.special)) {
    const wbPos = worldBossFlowCell(state, rec, area, batch)
    if (wbPos) return wbPos
  }
  // 漁夫垂釣／水手靠岸作業時，優先站立於臨河可走格，讓地圖上真的能看到漁夫在河邊甩竿釣魚
  if (!area.indoor && area.kind === 'settlement') {
    const schedWater = resolveNpcSchedule(rec, state.time)
    if (schedWater.preferWaterEdge) {
      const edgeCells = areaWaterEdgeCells(area)
      if (edgeCells.length > 0) {
        const slot = Math.floor((state.time.hour ?? 0) / 3)
        const pickIdx = hashString(`${rec.id}@${state.time.day}#${slot}:water`) % edgeCells.length
        return edgeCells[pickIdx]!
      }
    }
  }
  // 室內區塊：一般客人與冒險者優先落位在木桌旁、吧台前、委託公告欄前、貨架前或壁爐旁（把櫃檯後方與床鋪留給店主與住宿使用）
  if (area.indoor) {
    const spots = collectAreaPurposeSpots(area).filter((sp) =>
      sp.kind === 'table' || sp.kind === 'counter' || sp.kind === 'board' || sp.kind === 'shelf' || sp.kind === 'fireplace' || sp.kind === 'temple',
    )
    if (spots.length > 0) {
      const slot = Math.floor((state.time.hour ?? 0) / 4)
      const h = hashString(`${rec.id}@${state.time.day}#${slot}@${area.key}:indoorPoi`)
      // 酒館／旅店／公會的桌前與吧台權重最高
      const preferred = spots.filter((sp) => sp.kind === 'table' || sp.kind === 'counter' || sp.kind === 'board' || sp.kind === 'temple')
      const pool = preferred.length > 0 && (h % 10) < 8 ? preferred : spots
      const picked = pool[h % pool.length]!
      return { x: Math.floor(picked.standX), y: Math.floor(picked.standY) }
    }
  } else if (area.kind === 'settlement') {
    // 室外城鎮街區：讓多數冒險者與市民一進場就站在攤位前買菜、公告欄前看懸賞、商鋪門前挑貨或噴泉／橋邊歇腳，而非無目的地散在空地上
    const hour = state.time.hour ?? 9
    const marketOpen = hour >= 6 && hour < 19
    const spots = collectAreaPurposeSpots(area).filter((sp) => {
      if (sp.kind === 'stall') return marketOpen
      return sp.kind === 'board' || sp.kind === 'shopfront' || sp.kind === 'fountain' || sp.kind === 'well' || sp.kind === 'bridge'
    })
    if (spots.length > 0) {
      const slot = Math.floor(hour / 4)
      const h = hashString(`${rec.id}@${state.time.day}#${slot}@${area.key}:streetPoi`)
      if ((h % 10) < 6) {
        const isAdv = npcKind(rec) === 'adventurer'
        const advPref = isAdv
          ? spots.filter((sp) => sp.kind === 'stall' || sp.kind === 'board' || sp.kind === 'shopfront')
          : spots.filter((sp) => sp.kind === 'stall' || sp.kind === 'shopfront' || sp.kind === 'fountain' || sp.kind === 'well')
        const pool = advPref.length > 0 ? advPref : spots
        const picked = pool[Math.floor(h / 10) % pool.length]!
        return { x: Math.floor(picked.standX), y: Math.floor(picked.standY) }
      }
    }
  }
  const weights: Partial<Record<CellKind, number>> = area.indoor ? { floor: 5, carpet: 3 } : { ...CELL_WEIGHTS[npcKind(rec)] }
  if (!area.indoor) {
    for (const t of rec.tags ?? []) Object.assign(weights, TAG_CELLS[t] ?? {})
    // 依當前 24 小時日程的目標場所大幅提高對應設施地格權重（讓來公會接委託的站在公會旁、逛娼館的在娼館旁）
    if (area.kind === 'settlement') {
      const sched = resolveNpcSchedule(rec, state.time)
      for (const ck of sched.preferredCells) {
        weights[ck] = Math.max(weights[ck] ?? 0, 12)
      }
    }
  }
  const slot = Math.floor((state.time.hour ?? 0) / 6)
  const rng = new Rng(hashString(`${rec.id}@${state.time.day}#${slot}@${area.key}`))
  const kind = npcKind(rec)
  const tags = rec.tags ?? []
  const buckets = areaKindBuckets(area)
  const entries: { indices: number[]; w: number }[] = []
  let totalWeight = 0
  for (const [ck, indices] of buckets) {
    const w = weights[ck] ?? (area.indoor ? 0 : landmarkWeight(ck, kind, tags))
    if (w > 0 && indices.length > 0) {
      totalWeight += w * indices.length
      entries.push({ indices, w })
    }
  }
  if (totalWeight <= 0) return null
  let roll = rng.next() * totalWeight
  let picked = entries[0]!.indices[0]!
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const bucketW = e.w * e.indices.length
    if (roll < bucketW || i === entries.length - 1) {
      const idx = Math.min(e.indices.length - 1, Math.max(0, Math.floor(roll / e.w)))
      picked = e.indices[idx]!
      break
    }
    roll -= bucketW
  }
  return { x: picked % area.width, y: Math.floor(picked / area.width) }
}

const areaKindBucketCache = new WeakMap<Area, { len: number; buckets: Map<CellKind, number[]> }>()
function areaKindBuckets(area: Area): Map<CellKind, number[]> {
  const rawArea = unwrapRaw(area)
  const cells = rawArea.cells
  const hit = areaKindBucketCache.get(rawArea)
  if (hit && hit.len === cells.length) return hit.buckets
  const buckets = new Map<CellKind, number[]>()
  for (let i = 0; i < cells.length; i++) {
    const ck = cells[i]!.kind
    let list = buckets.get(ck)
    if (!list) buckets.set(ck, list = [])
    list.push(i)
  }
  areaKindBucketCache.set(rawArea, { len: cells.length, buckets })
  return buckets
}

const areaFreestandingStallCache = new WeakMap<Area, { x: number; y: number }[]>()
/**
 * 取得區域內「獨立街邊露天小攤」（k === 'stall' && !c.bldg）的行列順序座標，
 * 與 3D 場景 riverQuarter.js 的 stall(x, z, ['produce','fish_dried','spice_herb'][stallSeq++ % 3]) 嚴格 1:1 對齊！
 * 若該城鎮沒有獨立露天小攤，則退回全部 stall 格。
 */
export function freestandingStallCells(area: Area): { x: number; y: number }[] {
  const rawArea = unwrapRaw(area)
  const hit = areaFreestandingStallCache.get(rawArea)
  if (hit) return hit
  const free: { x: number; y: number }[] = []
  const all: { x: number; y: number }[] = []
  const { width, height, cells } = rawArea
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = cells[y * width + x]!
      if (c.kind !== 'stall') continue
      const pt = { x, y }
      all.push(pt)
      if (!c.bldg) free.push(pt)
    }
  }
  const res = free.length > 0 ? free : all
  areaFreestandingStallCache.set(rawArea, res)
  return res
}

const areaArcadeStallCache = new WeakMap<Area, { x: number; y: number; bldgId: string; bldgName: string }[]>()
/** 取得區域內帶有商鋪門面的廊店攤位（如穀倉西棧、穀倉麥行、穀倉布行、穀倉果行、穀倉東棧） */
export function arcadeStallCells(area: Area): { x: number; y: number; bldgId: string; bldgName: string }[] {
  const rawArea = unwrapRaw(area)
  const hit = areaArcadeStallCache.get(rawArea)
  if (hit) return hit
  const out: { x: number; y: number; bldgId: string; bldgName: string }[] = []
  const seen = new Set<string>()
  const { width, height, cells } = rawArea
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = cells[y * width + x]!
      if (c.kind !== 'stall' || !c.bldg) continue
      if (seen.has(c.bldg.id)) continue
      seen.add(c.bldg.id)
      out.push({ x, y, bldgId: c.bldg.id, bldgName: c.bldg.name })
    }
  }
  areaArcadeStallCache.set(rawArea, out)
  return out
}

const WATER_EDGE_BLOCKED = new Set<CellKind>(['wall', 'water', 'tree', 'bush', 'fence', 'counter'])
const areaWaterEdgeCache = new WeakMap<Area, { x: number; y: number }[]>()
/** 取得區域內緊鄰水岸（4 鄰接含 water）且可站立的地格清單，供漁夫垂釣與水手靠岸作業使用 */
function areaWaterEdgeCells(area: Area): { x: number; y: number }[] {
  const rawArea = unwrapRaw(area)
  const hit = areaWaterEdgeCache.get(rawArea)
  if (hit) return hit
  const out: { x: number; y: number }[] = []
  const { width, height, cells } = rawArea
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = cells[y * width + x]!.kind
      if (WATER_EDGE_BLOCKED.has(k)) continue
      const touchesWater =
        (x > 0 && cells[y * width + (x - 1)]!.kind === 'water')
        || (x + 1 < width && cells[y * width + (x + 1)]!.kind === 'water')
        || (y > 0 && cells[(y - 1) * width + x]!.kind === 'water')
        || (y + 1 < height && cells[(y + 1) * width + x]!.kind === 'water')
      if (touchesWater) out.push({ x, y })
    }
  }
  areaWaterEdgeCache.set(rawArea, out)
  return out
}

const NPC_WALK_SPEED = 0.42

interface LocalNpcIndex {
  npcsRef: GameState['npcs']
  count: number
  flagsSig: number
  night: boolean
  contentRev: number
  byLoc: Map<string, Set<string>>
  byArea: Map<string, Set<string>>
  byGroup: Map<string, Set<string>>
  slavesByLoc: Map<string, Set<string>>
  homeNpcIds: Set<string>
}
const localIndexCache = new WeakMap<GameState, LocalNpcIndex>()

/** 顯式失效本存檔的區域 NPC 與奴隸主人索引快取（離隊、寄放、同居、階段搬家等原地改位時呼叫） */
export function invalidateLocalNpcIndex(state: GameState): void {
  const raw = unwrapRaw(state)
  localIndexCache.delete(raw)
  slaveMasterCache.delete(raw)
}

function areaLocationId(areaKey: string): string | undefined {
  if (areaKey.startsWith('sm/')) return specialMaps[areaKey.slice(3)]?.location
  const slash = areaKey.indexOf('/')
  return slash > 0 ? areaKey.slice(0, slash) : undefined
}

function getLocalNpcIndex(state: GameState, batch?: NpcBatchContext): LocalNpcIndex {
  const raw = unwrapRaw(state)
  const rawNpcs = unwrapRaw(state.npcs)
  const count = batch ? (batch.npcsCount ??= countRecordKeys(rawNpcs)) : countRecordKeys(rawNpcs)
  const flagsSig = batch ? batch.flagsSig : flagsSignature(raw.flags)
  const night = batch ? batch.night : isNight(state.time)
  const contentRev = batch ? batch.contentRev : contentRevision()
  let entry = localIndexCache.get(raw)
  if (!entry || entry.npcsRef !== rawNpcs || entry.count !== count || entry.flagsSig !== flagsSig || entry.night !== night || entry.contentRev !== contentRev) {
    const byLoc = new Map<string, Set<string>>()
    const byArea = new Map<string, Set<string>>()
    const byGroup = new Map<string, Set<string>>()
    const slavesByLoc = new Map<string, Set<string>>()
    const homeNpcIds = new Set<string>()
    const addTo = (map: Map<string, Set<string>>, key: string | undefined, id: string) => {
      if (!key) return
      let set = map.get(key)
      if (!set) map.set(key, set = new Set())
      set.add(id)
    }
    for (const rec of allNpcs(state, flagsSig, night, contentRev)) {
      addTo(byLoc, rec.location, rec.id)
      for (const h of rec.haunts ?? []) addTo(byLoc, h.location, rec.id)
      const fix = fixedCell(rec)
      if (fix) {
        addTo(byArea, fix.area, rec.id)
        addTo(byLoc, areaLocationId(fix.area), rec.id)
      }
      if (rec.at) {
        addTo(byArea, rec.at.area, rec.id)
        addTo(byLoc, areaLocationId(rec.at.area), rec.id)
      }
      if (rec.group) addTo(byGroup, rec.group, rec.id)
      if (rec.tags?.includes('slave') && !isStaffNpc(rec)) {
        addTo(slavesByLoc, rec.location, rec.id)
        for (const h of rec.haunts ?? []) addTo(slavesByLoc, h.location, rec.id)
      }
      if (rec.staying || rec.cohabit || rec.at?.area.startsWith('home/')) {
        homeNpcIds.add(rec.id)
      }
    }
    entry = { npcsRef: rawNpcs, count, flagsSig, night, contentRev, byLoc, byArea, byGroup, slavesByLoc, homeNpcIds }
    localIndexCache.set(raw, entry)
  }
  return entry
}

function expandGroupAndSlaveIds(state: GameState, entry: LocalNpcIndex, ids: Set<string>, locId: string): void {
  const groups = new Set<string>()
  const squadMembersToAdd: string[] = []
  let hasNoble = false
  for (const id of ids) {
    const rec = state.npcs?.[id] ?? (namedNpcById(id) as NpcRecord | undefined)
    if (!rec) continue
    if (rec.group) groups.add(rec.group)
    // 同步展開固定劇情小隊（曙光勇者團、星屑三重奏、旅歌隊等），防止隊長跨城或進世界 Boss 圖時隊員從候選集漏掉而隱身
    const sq = inActiveSquad(state, id)
    if (sq) {
      for (const mid of squadIds(sq)) {
        if (!ids.has(mid)) squadMembersToAdd.push(mid)
      }
    }
    if (!hasNoble && !rec.tags?.includes('slave') && (rec.tags?.includes('noble') || rec.tags?.includes('royal'))) {
      hasNoble = true
    }
  }
  for (const mid of squadMembersToAdd) ids.add(mid)
  for (const g of groups) {
    for (const mid of entry.byGroup.get(g) ?? []) ids.add(mid)
  }
  if (hasNoble) {
    for (const sid of entry.slavesByLoc.get(locId) ?? []) ids.add(sid)
  }
}

function resolveCandidateRecords(
  state: GameState,
  ids: Set<string>,
  entry: LocalNpcIndex,
): NpcRecord[] {
  const out: NpcRecord[] = []
  const { flagsSig, night, contentRev } = entry
  for (const id of ids) {
    // 具名角色一律經由 npcRecordFast() 確保晝夜／旗標 stage 與 syncPlacement 永遠最新，且同批零重複雜湊 flags
    const rec = namedNpcById(id) ? npcRecordFast(state, id, flagsSig, night, contentRev) : state.npcs?.[id]
    if (rec) out.push(rec)
  }
  return out
}

function localCandidatesFor(state: GameState, locId: string, areaKey?: string, allies?: AllyPlacements, batch?: NpcBatchContext): NpcRecord[] {
  const entry = getLocalNpcIndex(state, batch)
  const ids = new Set<string>(entry.byLoc.get(locId) ?? [])
  if (areaKey) {
    for (const id of entry.byArea.get(areaKey) ?? []) ids.add(id)
  }
  for (const id of state.rosters?.[locId]?.members ?? []) ids.add(id)
  // 地下城：主動納入周邊各大城市名冊裡的冒險者作為候選人，確保各城冒險者前往地下城時能正確出現在現場
  if (findLocation(locId)?.type === 'dungeon') {
    for (const sid of nearbySettlementsForDungeon(locId)) {
      for (const id of state.rosters?.[sid]?.members ?? []) ids.add(id)
      for (const id of entry.byLoc.get(sid) ?? []) ids.add(id)
    }
  }
  const mov = state.npcMovement
  if (mov) {
    const prefix = `${locId}/`
    for (const id in mov) {
      const areaStr = mov[id]?.position?.area
      if (areaStr && (areaStr.startsWith(prefix) || (areaKey && areaStr === areaKey))) ids.add(id)
    }
  }
  if (allies && areaKey) {
    for (const [id, pos] of allies.entries()) {
      if (pos.area === areaKey) ids.add(id)
    }
  }
  expandGroupAndSlaveIds(state, entry, ids, locId)
  return resolveCandidateRecords(state, ids, entry)
}

function candidatesForArea(state: GameState, area: Area, allies?: AllyPlacements, batch?: NpcBatchContext): NpcRecord[] {
  if (area.kind === 'settlement' || area.kind === 'wild' || area.kind === 'dungeon') {
    return localCandidatesFor(state, area.location, area.key, allies, batch)
  }
  const entry = getLocalNpcIndex(state, batch)
  if (area.kind === 'special') {
    const ids = new Set<string>(entry.byArea.get(area.key) ?? [])
    if (allies) {
      for (const [id, pos] of allies.entries()) {
        if (pos.area === area.key) ids.add(id)
      }
    }
    if (state.npcMovement) {
      for (const [id, m] of Object.entries(state.npcMovement)) {
        if (m?.position?.area === area.key) ids.add(id)
      }
    }
    if (area.special && worldBossByMap(area.special)) {
      const wbTable = batch && batch.wbDay === state.time.day
        ? batch.wbTable
        : worldBossFlowTable(state, state.time.day, Math.floor((state.time.hour ?? 0) / 4))
      for (const [id, hit] of wbTable.entries()) {
        if (hit.wb.specialMapId === area.special) ids.add(id)
      }
    }
    expandGroupAndSlaveIds(state, entry, ids, area.location)
    return resolveCandidateRecords(state, ids, entry)
  }
  if (area.kind === 'home' || area.kind === 'side') {
    const ids = new Set<string>(entry.byArea.get(area.key) ?? [])
    if (area.kind === 'home') {
      for (const id of entry.homeNpcIds) ids.add(id)
      for (const id of Object.keys(state.relationships ?? {})) ids.add(id)
    }
    if (allies) {
      for (const [id, pos] of allies.entries()) {
        if (pos.area === area.key) ids.add(id)
      }
    }
    if (state.npcMovement) {
      for (const [id, m] of Object.entries(state.npcMovement)) {
        if (m?.position?.area === area.key) ids.add(id)
      }
    }
    expandGroupAndSlaveIds(state, entry, ids, area.location)
    return resolveCandidateRecords(state, ids, entry)
  }
  return allNpcs(state, batch?.flagsSig, batch?.night, batch?.contentRev)
}

const areaMembershipChanged = new WeakMap<GameState, boolean>()

/** 回傳自上次查詢以來，syncTownNpcMovement / syncWorldNpcJourneysOnly 是否有 NPC 進出玩家當前區域，並重設旗標。 */
export function consumeAreaMembershipChanged(state: GameState): boolean {
  const raw = unwrapRaw(state)
  const changed = areaMembershipChanged.get(raw) === true
  if (changed) areaMembershipChanged.set(raw, false)
  return changed
}

function advanceAndLandJourney(state: GameState, id: string, journey: NpcJourney, nowDay: number, nowMin: number): string | undefined {
  if (nowDay < journey.lastDay) return undefined
  const next = advanceNpcJourney(journey, nowDay)
  ;(state.npcJourneys ??= {})[id] = next
  if (next.status !== 'waiting_at_gate') return undefined
  const destGate = settlementGatePosition(state, next.destination)
  if (!destGate || destGate.area !== next.destinationGate) return undefined
  // 原子切換：離開旅途並站到目的地真實城門（絕不直接落地室內或重複計入）
  let rec = state.npcs?.[id]
  if (!rec) {
    const named = namedNpcById(id)
    if (named) rec = ((state.npcs ??= {})[id] = { ...(named as NpcRecord) })
  }
  if (rec) rec.location = next.destination
  transferRosterMembership(state, id, next.origin, next.destination)
  ;(state.npcMovement ??= {})[id] = createNpcMovement(destGate, nowMin)
  delete state.npcJourneys[id]
  const raw = unwrapRaw(state)
  localIndexCache.delete(raw)
  slaveMasterCache.delete(raw)
  const originName = geography.locations.find((l) => l.id === next.origin)?.name ?? next.origin
  const destName = geography.locations.find((l) => l.id === next.destination)?.name ?? next.destination
  recordNpcActivity(state, id, {
    day: Math.floor(nowDay),
    hour: Math.floor((nowMin % 1440) / 60),
    locationId: next.destination,
    placeName: destName,
    venue: 'arrival',
    action: `從${originName}一路趕路抵達了${destName}`,
    areaKey: destGate.area,
  })
  return destGate.area
}

function tryDepartAtGate(
  state: GameState,
  rec: NpcRecord,
  motion: NpcMovementState,
  locId: string,
  destLoc: string,
  localGate: NpcTransitPosition,
  destGate: NpcTransitPosition,
  departMin: number,
  nowDay: number,
  nowMin: number,
): boolean {
  if (motion.status !== 'arrived' || !sameTransitPos(motion.position, localGate)) return false
  const journey = startNpcJourney({
    npcId: rec.id,
    origin: locId,
    destination: destLoc,
    atGate: { location: locId, gate: localGate.area },
    destinationGate: destGate.area,
    day: absoluteGameDayFromMinute(departMin),
  })
  if (!journey) return false
  if (state.npcMovement) delete state.npcMovement[rec.id]
  ;(state.npcJourneys ??= {})[rec.id] = journey
  const originName = geography.locations.find((l) => l.id === locId)?.name ?? locId
  const destName = geography.locations.find((l) => l.id === destLoc)?.name ?? destLoc
  const departDay = Math.floor(departMin / 1440)
  recordNpcVisitedPlace(state, rec.id, { locationId: locId, placeName: originName, venue: 'town', lastDay: departDay })
  recordNpcActivity(state, rec.id, {
    day: departDay,
    hour: Math.floor((departMin % 1440) / 60),
    locationId: locId,
    placeName: `${originName}往${destName}的官道`,
    venue: 'journey',
    action: `從${originName}出發前往${destName}`,
  })
  advanceAndLandJourney(state, rec.id, journey, nowDay, nowMin)
  return true
}

const outskirtsSafeCache = new WeakMap<Area, { src: NpcTransitPosition[]; safe: NpcTransitPosition[] }>()

/** 僅推進全世界跨城旅程（state.npcJourneys，約 12–28 筆，<0.05ms），完全略過城內街道尋路。 */
export function syncWorldNpcJourneysOnly(state: GameState): void {
  if (!state?.time || !Number.isFinite(state.time.day)) return
  const journeys = state.npcJourneys
  if (!journeys) return
  const journeyIds = Object.keys(journeys)
  if (journeyIds.length === 0) return
  const now = absoluteGameMinute(state.time)
  if (!Number.isFinite(now)) return
  const nowDay = absoluteGameDayFromMinute(now)
  const inParty = buildPartyIdSet(state)
  const playerArea = state.position?.area
  let playerAreaChanged = false

  for (let i = 0; i < journeyIds.length; i++) {
    const id = journeyIds[i]!
    const journey = journeys[id]
    if (!validNpcJourney(journey)) continue
    const rec = state.npcs?.[id]
    if (rec?.dead || inParty.has(id) || (rec && isFixedFacilityStaff(rec))) {
      delete journeys[id]
      continue
    }
    const landedArea = advanceAndLandJourney(state, id, journey, nowDay, now)
    if (landedArea && playerArea && landedArea === playerArea) {
      playerAreaChanged = true
    }
  }
  if (playerAreaChanged) {
    areaMembershipChanged.set(unwrapRaw(state), true)
  }
}

/** 推進全世界跨城旅程與目前聚落（含近郊城門聯通）的實體步行；使用遊戲絕對分鐘與共用拓撲快取。
 * 冒險者與居民前往近郊時必須真實走過城門進出；跨城須先實際走到本城城門並沿官道推進，抵達目的城門才接入城內。 */
export function syncTownNpcMovement(state: GameState, frozenIds?: ReadonlySet<string>): void {
  if (!state?.time || !Number.isFinite(state.time.day)) return
  const now = absoluteGameMinute(state.time)
  if (!Number.isFinite(now)) return
  const nowDay = absoluteGameDayFromMinute(now)

  // 1) 全世界在途 NPC（不限玩家當前城鎮）依遊戲絕對日推進，抵門驗證後原子接入；自動清掉已死亡或在隊中的無效旅程
  syncWorldNpcJourneysOnly(state)

  // 2) 玩家當前聚落的固定地圖＋近郊步行（僅在世界人口或移動紀錄存在時運行）
  const hasWorldData = (state.rosters && Object.keys(state.rosters).length > 0)
    || (state.npcMovement && Object.keys(state.npcMovement).length > 0)
    || (state.npcs && Object.keys(state.npcs).length > 0)
  if (!hasWorldData) return
  const loc = findLocation(state.location)
  if (!loc || loc.type === 'dungeon') return
  const blocks = settlementBlocks(loc)
  const areas: Area[] = []
  for (const b of blocks) {
    try { areas.push(getArea(state, b.key)) } catch { /* 地圖缺失時不可補造位置 */ }
  }
  const localGate = settlementGatePosition(state, loc.id)
  const outskirtsArea = state.areas?.[outskirtsKey(loc.id)] ?? outskirtsLayoutArea(loc)
  const extraEdges: NpcTransitEdge[] = []
  if (outskirtsArea) {
    areas.push(outskirtsArea)
    const outExit = findKind(outskirtsArea, 'exit')
    if (localGate && outExit) {
      const exitPos: NpcTransitPosition = { area: outskirtsArea.key, x: outExit.x + 0.5, y: outExit.y + 0.5 }
      if (isPointWalkable(outskirtsArea, exitPos.x, exitPos.y)) {
        extraEdges.push({ from: localGate, to: exitPos }, { from: exitPos, to: localGate })
      }
    }
  }
  if (!areas.length) return
  const ctx: NpcMovementContext = createNpcMovementContext(areas, extraEdges)
  const byKey = ctx.graph.byKey
  let outskirtsSafePoints: NpcTransitPosition[] = []
  if (outskirtsArea) {
    const rawOutskirts = unwrapRaw(outskirtsArea)
    const rawPts = ctx.walkablePoints.get(outskirtsArea.key) ?? []
    const cachedSafe = outskirtsSafeCache.get(rawOutskirts)
    if (cachedSafe && cachedSafe.src === rawPts) {
      outskirtsSafePoints = cachedSafe.safe
    } else {
      outskirtsSafePoints = rawPts.filter((pt) => {
        const c = outskirtsArea.cells[Math.floor(pt.y) * outskirtsArea.width + Math.floor(pt.x)]
        return c && c.kind !== 'exit' && c.kind !== 'trap' && c.kind !== 'boss' && c.kind !== 'link'
      })
      outskirtsSafeCache.set(rawOutskirts, { src: rawPts, safe: outskirtsSafePoints })
    }
  }
  const destGateCache = new Map<string, NpcTransitPosition | null>()
  const roadCache = new Map<string, boolean>()
  const getDestGate = (destId: string): NpcTransitPosition | null => {
    if (!destGateCache.has(destId)) destGateCache.set(destId, settlementGatePosition(state, destId))
    return destGateCache.get(destId)!
  }
  const hasRoadTo = (destId: string): boolean => {
    if (!roadCache.has(destId)) roadCache.set(destId, !!planNpcJourney(loc.id, destId))
    return roadCache.get(destId)!
  }
  const batch = createNpcBatchContext(state, state.time.day)
  const inParty = batch.partyIds
  const allies = allyPlacements(state)
  const leadCast = new Set<string>()
  for (const pool of Object.values(state.leadPools ?? {})) {
    for (const l of pool.leads) {
      if (l.status === 'active' && (l.until === undefined || state.time.day <= l.until) && l.cast) {
        for (const cid of l.cast) leadCast.add(cid)
      }
    }
  }
  const playerArea = state.position?.area
  let playerAreaChanged = false

  for (const rec of localCandidatesFor(state, loc.id, undefined, allies, batch)) {
    if (isFixedFacilityStaff(rec)) {
      const prevMov = state.npcMovement?.[rec.id]
      if (prevMov) {
        if (playerArea && prevMov.position?.area === playerArea) playerAreaChanged = true
        delete state.npcMovement![rec.id]
      }
      if (state.npcJourneys?.[rec.id]) delete state.npcJourneys[rec.id]
      continue
    }
    if (rec.dead || inParty.has(rec.id) || !rec.haunts?.length || fixedCell(rec) || rec.tags?.includes('slave') || leadCast.has(rec.id)) continue
    if (frozenIds?.has(rec.id)) continue
    if (rec.at) {
      if (state.time.day <= rec.at.until) continue
      // 離隊酒館暫駐等過期 rec.at 順手清掉，避免永久阻止同步喚醒
      if (state.npcs?.[rec.id]?.at) delete state.npcs[rec.id]!.at
    }
    if (validNpcJourney(state.npcJourneys?.[rec.id])) continue
    let motion = state.npcMovement?.[rec.id]
    if (motion && !validNpcMovement(motion)) continue
    if (motion && !byKey.has(motion.position.area)) continue
    if (motion && motion.updatedAt === now) continue
    if (!motion) {
      const todayHere = whereToday(rec, state.time.day)
      if (!todayHere || (todayHere.location !== loc.id && rec.location !== loc.id)) continue
    }
    if (followsLeader(state, rec)) {
      // 隊員重新跟隨隊長時清掉先前脫隊日遺留的獨立移動紀錄，避免陳舊座標污染
      if (state.npcMovement?.[rec.id]) {
        if (playerArea && state.npcMovement[rec.id]?.position?.area === playerArea) playerAreaChanged = true
        delete state.npcMovement[rec.id]
      }
      continue
    }
    if (allyPlacement(state, rec.id, allies) || !visibleNpc(state, rec)) continue
    if (!motion) {
      const initialArea = areaOf(state, rec, state.time.day, allies, batch)
      const a = initialArea && byKey.get(initialArea)
      if (!a) continue
      const cell = npcCell(state, rec, a, allies, batch)
      const reachablePts = ctx.walkablePoints.get(a.key)
      const reachableKeys = ctx.walkablePointKeys.get(a.key)
      let initPos: NpcTransitPosition | undefined
      if (cell && isPointWalkable(a, cell.x + 0.5, cell.y + 0.5)) {
        const candidate: NpcTransitPosition = { area: a.key, x: cell.x + 0.5, y: cell.y + 0.5 }
        // 避免初始化落入櫃檯後／圍欄內的孤立可走格而永久 blocked（O(1) 集合查表）
        if (!reachablePts?.length || reachableKeys?.has(cell.y * a.width + cell.x)) {
          initPos = candidate
        } else {
          let best = reachablePts[0]!
          let bestD = Infinity
          for (const pt of reachablePts) {
            const d = Math.hypot(pt.x - candidate.x, pt.y - candidate.y)
            if (d < bestD) { bestD = d; best = pt }
          }
          initPos = best
        }
      } else if (reachablePts?.length) {
        initPos = reachablePts[hashString(`${rec.id}@${state.time.day}:init`) % reachablePts.length]!
      }
      if (!initPos) continue
      motion = createNpcMovement(initPos, now)
      ;(state.npcMovement ??= {})[rec.id] = motion
      continue
    }
    if (now < motion.updatedAt) continue
    const prevArea = motion.position.area
    const prevSleepArrived = motion.status === 'arrived' && !!motion.scheduleKey?.endsWith(':sleep')
    const start = Math.max(motion.updatedAt, now - 1440)
    if (start > motion.updatedAt) motion = { ...motion, updatedAt: start }

    const boundaries = npcScheduleBoundariesBetween(rec, start, now)
    // 快速路徑：兩次同步之間無任何日程邊界且已有當前目標簽章
    if (boundaries.length === 0 && motion.scheduleKey) {
      if (motion.scheduleKey.startsWith('depart:')) {
        const destId = motion.scheduleKey.slice('depart:'.length)
        motion = advanceNpcMovement(motion, now, NPC_WALK_SPEED, areas, extraEdges, ctx)
        const destGate = localGate ? getDestGate(destId) : null
        if (localGate && destGate && tryDepartAtGate(state, rec, motion, loc.id, destId, localGate, destGate, now, nowDay, now)) {
          if (playerArea && prevArea === playerArea) playerAreaChanged = true
          continue
        }
      } else if (motion.status === 'arrived' && sameTransitPos(motion.position, motion.target)) {
        const curArea = byKey.get(motion.position.area)
        motion = curArea && isPointWalkable(curArea, motion.position.x, motion.position.y)
          ? { ...motion, updatedAt: now }
          : advanceNpcMovement(motion, now, NPC_WALK_SPEED, areas, extraEdges, ctx)
      } else {
        motion = advanceNpcMovement(motion, now, NPC_WALK_SPEED, areas, extraEdges, ctx)
      }
      ;(state.npcMovement ??= {})[rec.id] = motion
      if (playerArea) {
        const nextArea = motion.position.area
        const nextSleepArrived = motion.status === 'arrived' && !!motion.scheduleKey?.endsWith(':sleep')
        if ((prevArea === playerArea) !== (nextArea === playerArea) || (nextArea === playerArea && prevSleepArrived !== nextSleepArrived)) {
          playerAreaChanged = true
        }
      }
      continue
    }

    let signature = motion.scheduleKey ?? ''
    const times = motion.scheduleKey ? boundaries : [start, ...boundaries]
    let departed = false
    let cachedDay = -1
    let cachedToday: Haunt | undefined
    for (const t of times) {
      const day = Math.floor(t / 1440)
      const minute = t - day * 1440
      if (day !== cachedDay) {
        cachedDay = day
        cachedToday = whereToday(rec, day)
      }
      const today = cachedToday
      const schedule = resolveNpcSchedule(rec, { day, hour: Math.floor(minute / 60), minute: minute % 60 })

      // 冒險者外出前往地下城：先真實走到本城城門，抵達城門後離城赴地下城探險（絕不卡死原地）
      const dungeonTrip = activeDungeonAreaFor(state, rec, day, { day, hour: Math.floor(minute / 60), minute: minute % 60 })
      if (dungeonTrip && localGate) {
        const key = `depart_dungeon:${dungeonTrip.dungeonId}`
        motion = advanceNpcMovement(motion, t, NPC_WALK_SPEED, areas, extraEdges, ctx)
        if (motion.status === 'arrived' && sameTransitPos(motion.position, localGate)) {
          if (state.npcMovement) delete state.npcMovement[rec.id]
          if (playerArea && prevArea === playerArea) playerAreaChanged = true
          const dName = findLocation(dungeonTrip.dungeonId)?.name ?? dungeonTrip.dungeonId
          recordNpcActivity(state, rec.id, {
            day,
            hour: Math.floor(minute / 60),
            locationId: dungeonTrip.dungeonId,
            placeName: dName,
            venue: 'dungeon',
            action: dungeonTrip.activity,
            areaKey: dungeonTrip.areaKey,
          })
          departed = true
          break
        }
        if (key !== signature) {
          signature = key
          motion = { ...setNpcMovementTarget(motion, localGate), scheduleKey: key }
        }
        continue
      }

      // 跨城意圖：先確認本城門、目的城門與官道路線，並實際走到本城城門後才啟程
      let effectiveLoc = today?.location
      if (today && today.location !== loc.id) {
        const destGate = localGate ? getDestGate(today.location) : null
        if (localGate && destGate && hasRoadTo(today.location)) {
          const key = `depart:${today.location}`
          motion = advanceNpcMovement(motion, t, NPC_WALK_SPEED, areas, extraEdges, ctx)
          if (signature === key && tryDepartAtGate(state, rec, motion, loc.id, today.location, localGate, destGate, t, nowDay, now)) {
            if (playerArea && prevArea === playerArea) playerAreaChanged = true
            departed = true
            break
          }
          if (key !== signature) {
            signature = key
            motion = { ...setNpcMovementTarget(motion, localGate), scheduleKey: key }
            if (tryDepartAtGate(state, rec, motion, loc.id, today.location, localGate, destGate, t, nowDay, now)) {
              if (playerArea && prevArea === playerArea) playerAreaChanged = true
              departed = true
              break
            }
          }
          continue
        }
        // 無官道可達（如雪嶺鎮僅有山路）或目標為地下城但未達出城時段時：留在本城照正常作息活動，不整天僵死原地
        if (rec.haunts.some((h) => h.location === loc.id) || findLocation(today.location)?.type === 'dungeon') {
          effectiveLoc = loc.id
        }
      }

      const key = `${day}:${effectiveLoc ?? ''}:${schedule.venue}`
      if (key === signature) continue
      signature = key
      motion = advanceNpcMovement(motion, t, NPC_WALK_SPEED, areas, extraEdges, ctx)
      let targetKey: string | undefined
      if (effectiveLoc === loc.id && schedule.venue !== 'follow_master') {
        if (schedule.venue === 'sleep') {
          targetKey = sleepRestAreaKey(rec, day, loc)
        } else if (schedule.venue === 'outskirts' || schedule.venue === 'dungeon') {
          targetKey = allowsOutskirts(rec)
            ? outskirtsArea?.key
            : pickScheduledBlock(rec, day, loc, schedule.venue === 'dungeon' ? 'guild' : (rec.tags?.includes('merchant') ? 'shop' : 'street'))
        } else {
          targetKey = pickScheduledBlock(rec, day, loc, schedule.venue)
        }
      }
      const choices = targetKey
        ? (targetKey === outskirtsArea?.key && outskirtsSafePoints.length ? outskirtsSafePoints : ctx.walkablePoints.get(targetKey))
        : undefined
      if (!choices?.length) {
        motion = { ...setNpcMovementTarget(motion, motion.position), scheduleKey: key }
        continue
      }
      const target = choices[hashString(`${rec.id}@${day}:${schedule.venue}:movement`) % choices.length]!
      motion = { ...setNpcMovementTarget(motion, target), scheduleKey: key }
      if (effectiveLoc === loc.id && schedule.venue !== 'sleep' && schedule.venue !== 'follow_master') {
        recordNpcActivity(state, rec.id, {
          day,
          hour: Math.floor(minute / 60),
          locationId: loc.id,
          placeName: formatTracePlace(loc.id, schedule.venue),
          venue: schedule.venue,
          action: schedule.activity,
          areaKey: target.area,
        })
      }
    }
    if (departed) continue
    motion = advanceNpcMovement(motion, now, NPC_WALK_SPEED, areas, extraEdges, ctx)
    if (signature.startsWith('depart_dungeon:') && localGate) {
      if (motion.status === 'arrived' && sameTransitPos(motion.position, localGate)) {
        const destId = signature.slice('depart_dungeon:'.length)
        if (state.npcMovement) delete state.npcMovement[rec.id]
        if (playerArea && prevArea === playerArea) playerAreaChanged = true
        const dName = findLocation(destId)?.name ?? destId
        const sched = resolveNpcSchedule(rec, state.time)
        recordNpcActivity(state, rec.id, {
          day: state.time.day,
          hour: state.time.hour ?? 9,
          locationId: destId,
          placeName: dName,
          venue: 'dungeon',
          action: sched.activity,
          areaKey: layerKey(destId, layerOf(rec, state.time.day, destId)),
        })
        continue
      }
    }
    if (signature.startsWith('depart:') && localGate) {
      const destId = signature.slice('depart:'.length)
      const destGate = getDestGate(destId)
      if (destGate && tryDepartAtGate(state, rec, motion, loc.id, destId, localGate, destGate, now, nowDay, now)) {
        if (playerArea && prevArea === playerArea) playerAreaChanged = true
        continue
      }
    }
    ;(state.npcMovement ??= {})[rec.id] = motion
    if (playerArea) {
      const nextArea = motion.position.area
      const nextSleepArrived = motion.status === 'arrived' && !!motion.scheduleKey?.endsWith(':sleep')
      if ((prevArea === playerArea) !== (nextArea === playerArea) || (nextArea === playerArea && prevSleepArrived !== nextSleepArrived)) {
        playerAreaChanged = true
      }
    }
  }
  if (playerAreaChanged) {
    areaMembershipChanged.set(unwrapRaw(state), true)
  }
}

/** 語意別名：同步全世界跨城旅程與當前聚落 NPC 步行。 */
export const syncWorldNpcMovement = syncTownNpcMovement

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const
const BESIDE_BLOCKED = new Set<string>([
  'wall', 'water', 'manor', 'rampart', 'tree', 'fountain', 'house', 'bldg', 'well', 'cart', 'fence', 'crate', 'plant',
  'board', 'archery_target', 'scarecrow', 'weapon_rack', 'watch_tower', 'cell_bars', 'torch_wall', 'counter', 'table',
  'barrel', 'fireplace', 'shelf', 'nightstand',
])

/** 隊長旁邊走得到的一格（依隊員 id 固定挑；四周都走不到時和隊長同一格） */
function besideCell(area: Area, at: { x: number; y: number }, id: string): { x: number; y: number } {
  const open = AROUND.map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }))
    .filter((p) => p.x >= 0 && p.y >= 0 && p.x < area.width && p.y < area.height && !BESIDE_BLOCKED.has(area.cells[p.y * area.width + p.x]!.kind))
  return open.length ? open[hashString(`${id}:beside`) % open.length]! : at
}

/** 人物對話與交易互動距離：2 格（讓主角可隔著一格吧台／櫃檯與店主、公會接待員或桌對面的客人對話） */
export const TALK_RANGE = 2

export interface PresentNpc {
  rec: NpcRecord
  kind: NpcKind
  /** 職員：店主、公會職員等，固定待在自己的設施 */
  staff: boolean
  /** 店主／駐守商人此刻正處於少數「城內逛街」時段（允許在同城街道自然漫步，但仍保有店主不可雇用／不離城規則） */
  strollingOutdoors?: boolean
  x: number
  y: number
  /** 和主角的距離（格；斜角也算一格） */
  dist: number
  /** 所屬冒險者小隊識別鍵（隨機 2–4 人小隊或固定劇情小隊；單人冒險者為 undefined） */
  squadKey?: string
  /** 同隊目前在此區域的在場人數（>= 2 表示成隊行動） */
  squadSize?: number
  /** 奴隸綁定跟隨的貴族／皇族主人 id（存在時地圖上寸步不離貼身隨行） */
  followMasterId?: string
  /** 固定冒險者小隊（如曙光勇者團、星屑三重奏）今天跟隨的隊長 id（存在時地圖上結伴平滑跟走） */
  followLeaderId?: string
  /** 當前 24 小時日程活動描述（例如「在冒險者公會接取委託」「在酒館吃晚飯喝酒」） */
  scheduleActivity?: string
  /** 是否為吟遊詩人（留駐酒館與街道傳唱） */
  isBard?: boolean
  /** 是否為固定駐守類 NPC（所有功能建築／街邊攤主／格蕾塔均為 true，頭頂懸浮翠綠寶石） */
  stationed?: boolean
  /** 此時段是否正在進行該職業專屬工作（驅動像素小人 work_1 / work_2 動畫幀） */
  working?: boolean
}

/** 取得 NPC 所屬的小隊識別鍵（隨機組隊 rec.group 優先，其次為固定劇情小隊） */
export function npcSquadKey(state: GameState, rec: Pick<NpcRecord, 'id' | 'group'>): string | undefined {
  if (rec.group) return rec.group
  const fixed = inActiveSquad(state, rec.id)
  if (fixed) return `fixed:${fixed.leader}`
  return undefined
}

export interface SkirmishDisparity {
  /** 是否實力懸殊巨大（只有為 true 時才允許玩家出手助戰） */
  overwhelming: boolean
  allyMaxLevel: number
  allyAvgLevel: number
  allyCount: number
  enemyMaxLevel: number
  enemyCount: number
  levelGap: number
  powerRatio: number
  reason: string
}

/**
 * 評估交戰中的 NPC（或其小隊）與怪物群之間的實力差距：
 * - 常規勢均力敵交戰（overwhelming=false）：不允許助戰。
 * - 實力懸殊巨大（overwhelming=true）：敵方最高等級壓制 ≥4 級，或平均等級壓制 ≥3 級且綜合戰力 ≥1.85 倍，或 Boss 級強敵壓制 ≥3 級，才允許玩家出手助戰。
 */
export function evaluateSkirmishDisparity(
  state: Pick<GameState, 'npcs'>,
  allyIds: readonly string[],
  group: readonly [string, number][],
  opts?: { isElite?: boolean; isBoss?: boolean },
): SkirmishDisparity {
  const allyLevels: number[] = []
  for (const id of allyIds) {
    const rec = state.npcs?.[id]
    if (rec && !rec.dead) allyLevels.push(Math.max(1, rec.level ?? 1))
  }
  const allyCount = allyLevels.length
  const allyMaxLevel = allyCount ? Math.max(...allyLevels) : 1
  const allyAvgLevel = allyCount ? allyLevels.reduce((s, lv) => s + lv, 0) / allyCount : 1
  const allyPower = allyCount ? allyLevels.reduce((s, lv) => s + lv, 0) : 1

  let enemyMaxLevel = 1
  let enemyCount = 0
  let enemyPower = 0
  const tierBonus = opts?.isBoss ? 3.5 : opts?.isElite ? 2.0 : 0
  for (const [eid, qty] of group) {
    const n = Math.max(1, qty)
    const lv = Math.max(1, enemies[eid]?.level ?? 1)
    if (lv > enemyMaxLevel) enemyMaxLevel = lv
    enemyCount += n
    enemyPower += n * (lv * 1.15 + tierBonus)
  }

  const levelGap = enemyMaxLevel - allyMaxLevel
  const powerRatio = enemyPower / Math.max(1, allyPower)
  const overwhelming = allyCount > 0 && enemyCount > 0 && (
    (!!opts?.isBoss && levelGap >= 3)
    || levelGap >= 4
    || (enemyMaxLevel >= allyAvgLevel + 3 && powerRatio >= 1.85)
  )

  const reason = overwhelming
    ? `敵方最高 Lv.${enemyMaxLevel} 遠超交戰冒險者（Lv.${allyMaxLevel}），實力懸殊巨大，急需助戰`
    : `交戰冒險者（Lv.${allyMaxLevel}）與魔物（Lv.${enemyMaxLevel}）勢均力敵，常規交戰無需助戰`

  return {
    overwhelming,
    allyMaxLevel,
    allyAvgLevel,
    allyCount,
    enemyMaxLevel,
    enemyCount,
    levelGap,
    powerRatio,
    reason,
  }
}

/**
 * 嚴格過濾交戰友軍：僅保留首位發起者及其同小隊（同 squadKey）成員，絕不混入無關路人 NPC。
 */
export function filterSameSquadAllies(state: GameState, allyIds: readonly string[]): string[] {
  const unique = [...new Set(allyIds)].filter((id) => {
    const rec = state.npcs?.[id]
    return !!rec && !rec.dead && !state.party.some((m) => m.id === id)
  })
  if (unique.length <= 1) return unique
  const leadRec = state.npcs?.[unique[0]!]
  if (!leadRec) return unique.slice(0, 1)
  const leadSquad = npcSquadKey(state, leadRec)
  if (!leadSquad) return [unique[0]!]
  return unique.filter((id) => {
    if (id === unique[0]) return true
    const rec = state.npcs?.[id]
    return !!rec && npcSquadKey(state, rec) === leadSquad
  })
}

/**
 * 查詢指定格子周圍 radius 格內可參與合戰的非敵對冒險者 NPC id：
 * - 嚴格規則：常規交戰時，非同隊路人 NPC 絕不會主動加入他人戰鬥。
 * - 僅當傳入 squadKey（只拉同小隊隊友）、或 allowStrangers=true、或該格正為世界 Boss 本體討伐點時才搜尋周邊冒險者。
 */
export function nearbyJointAllies(
  state: GameState,
  area: Area,
  x: number,
  y: number,
  radius = 1,
  maxAllies = 2,
  opts?: { squadKey?: string; allowStrangers?: boolean },
): string[] {
  const isWorldBossCell = !!worldBossAt(area.key, x, y)
  if (!opts?.squadKey && !opts?.allowStrangers && !isWorldBossCell) return []
  const batch = createNpcBatchContext(state, state.time.day)
  const inParty = batch.partyIds
  const allies = allyPlacements(state)
  const found: { id: string; dist: number; level: number }[] = []
  for (const rec of allNpcs(state, batch.flagsSig, batch.night, batch.contentRev)) {
    if (rec.dead || inParty.has(rec.id)) continue
    if (npcKind(rec) !== 'adventurer' || isStaffNpc(rec)) continue
    if (isHostile(state, rec, area.kind)) continue
    if (opts?.squadKey && npcSquadKey(state, rec) !== opts.squadKey) continue
    if (areaOf(state, rec, state.time.day, allies, batch) !== area.key) continue
    const cell = npcCell(state, rec, area, allies, batch)
    if (!cell) continue
    const dist = Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y))
    if (dist <= radius) {
      found.push({ id: rec.id, dist, level: rec.level ?? 1 })
    }
  }
  found.sort((a, b) => a.dist - b.dist || b.level - a.level)
  return found.slice(0, maxAllies).map((f) => f.id)
}

function timeHours(t: GameTime): number {
  return t.day * 24 + (t.hour ?? 0) + (t.minute ?? 0) / 60
}

function skirmishTimeMin(t: GameTime): number {
  return t.day * 1440 + (t.hour ?? 0) * 60 + (t.minute ?? 0)
}

interface SkirmishExpiryTrack {
  areasRef: GameState['areas']
  areasCount: number
  nextExpiryMin: number
}
const skirmishExpiryCache = new WeakMap<GameState, SkirmishExpiryTrack>()

function noteSkirmishExpiry(state: GameState, expiryMin: number): void {
  const raw = unwrapRaw(state)
  const cached = skirmishExpiryCache.get(raw)
  if (!cached) return
  const rawAreas = unwrapRaw(state.areas)
  if (cached.areasRef !== rawAreas) {
    skirmishExpiryCache.delete(raw)
    return
  }
  if (expiryMin < cached.nextExpiryMin) cached.nextExpiryMin = expiryMin
}

/** 支援戰鬥剩餘時間（小時）；已逾期回傳 0 */
export function skirmishHoursLeft(state: Pick<GameState, 'time'>, sk: { expiresAt?: GameTime } | undefined): number {
  if (!sk?.expiresAt) return 0
  return Math.max(0, timeHours(sk.expiresAt) - timeHours(state.time))
}

function expireAreaSkirmishesInternal(state: GameState, area: Area, nowMin: number): { expired: number; nextExpiryMin: number } {
  if (area.kind === 'settlement' || area.kind === 'home' || area.kind === 'road') {
    return { expired: 0, nextExpiryMin: Infinity }
  }
  if (area.kind === 'special' && specialMaps[area.special ?? '']?.peaceful) {
    return { expired: 0, nextExpiryMin: Infinity }
  }
  let expired = 0
  let nextExpiryMin = Infinity
  for (let i = 0; i < area.cells.length; i++) {
    const c = area.cells[i]!
    if (!c.skirmish) continue
    const expMin = c.skirmish.expiresAt
      ? skirmishTimeMin(c.skirmish.expiresAt)
      : (area.day !== undefined ? (area.day + 1) * 1440 : Infinity)
    if (nowMin >= expMin) {
      for (const aid of c.skirmish.allies) {
        const rec = state.npcs?.[aid]
        if (rec?.at && rec.at.area === area.key) delete rec.at
      }
      delete c.skirmish
      if (!c.done) c.done = true
      expired++
    } else if (expMin < nextExpiryMin) {
      nextExpiryMin = expMin
    }
  }
  return { expired, nextExpiryMin }
}

/** 清理區域內已逾時的支援激戰：時間到了玩家沒去支援，戰鬥會自動結束並釋放參戰冒險者 */
export function expireAreaSkirmishes(state: GameState, area: Area): number {
  const res = expireAreaSkirmishesInternal(state, area, skirmishTimeMin(state.time))
  if (res.nextExpiryMin < Infinity) noteSkirmishExpiry(state, res.nextExpiryMin)
  return res.expired
}

/** 清理存檔中所有區域已逾時的支援激戰（O(1) 最早到期快取，無到期支援點時零格掃描） */
export function expireAllSkirmishes(state: GameState): number {
  const raw = unwrapRaw(state)
  const rawAreas = unwrapRaw(state.areas)
  if (!rawAreas) {
    skirmishExpiryCache.delete(raw)
    return 0
  }
  const curMin = skirmishTimeMin(state.time)
  const areasCount = countRecordKeys(rawAreas)
  const cached = skirmishExpiryCache.get(raw)
  if (cached && cached.areasRef === rawAreas && cached.areasCount === areasCount && curMin < cached.nextExpiryMin) {
    return 0
  }
  let total = 0
  let nextExpiryMin = Infinity
  for (const key in rawAreas) {
    const area = state.areas![key]
    if (!area) continue
    const res = expireAreaSkirmishesInternal(state, area, curMin)
    total += res.expired
    if (res.nextExpiryMin < nextExpiryMin) nextExpiryMin = res.nextExpiryMin
  }
  skirmishExpiryCache.set(raw, { areasRef: rawAreas, areasCount, nextExpiryMin })
  return total
}

/**
 * 為野外、地下城與世界 Boss 大圖生成限時「危急助戰」支援點：
 * 1. 同一支援點只允許單名冒險者或其同小隊（同 squadKey）成員參戰，絕不拉入無關路人 NPC。
 * 2. 嚴格檢查實力差距（evaluateSkirmishDisparity）：只有實力懸殊巨大時才產生可助戰的支援點（低級郊外常規對陣不會生成）。
 */
export function ensureAreaSkirmishes(state: GameState, area: Area) {
  expireAreaSkirmishes(state, area)
  const isWbMap = area.kind === 'special' && !!worldBossByMap(area.special)
  if (area.kind !== 'wild' && area.kind !== 'dungeon' && !isWbMap) return
  const target = isWbMap ? 2 : 1
  const occupied = new Set(area.cells.flatMap((c) => c.skirmish?.allies ?? []))
  let remaining = target - area.cells.filter((c) => !c.done && c.skirmish?.allies.length).length
  if (remaining <= 0) return
  const batch = createNpcBatchContext(state, state.time.day)
  const inParty = batch.partyIds
  const allies = allyPlacements(state)
  const candidates = allNpcs(state, batch.flagsSig, batch.night, batch.contentRev).filter((r) => !r.dead && !inParty.has(r.id) && !occupied.has(r.id)
    && npcKind(r) === 'adventurer' && !isStaffNpc(r) && !fixedCell(r)
    && !r.tags?.includes('villain') && !r.hostile && !r.staying && !r.cohabit && !r.at
    && !inLeadEvent(state, r.id) && visibleNpc(state, r)
    && areaOf(state, r, state.time.day, allies, batch) === area.key)
  const protectedMonsters = new Set(
    (state.quests ?? [])
      .filter((q) => q.status === 'accepted' && q.target === area.location && !!q.monster)
      .map((q) => q.monster!),
  )
  for (let i = 0; i < area.cells.length && remaining > 0; i++) {
    const cell = area.cells[i]!
    if (cell.done || cell.skirmish || (cell.kind !== 'encounter' && cell.kind !== 'elite') || !cell.group?.length) continue
    if (protectedMonsters.size && cell.group.some(([id]) => protectedMonsters.has(id))) continue
    const x = i % area.width, y = Math.floor(i / area.width)
    const nearby = candidates.filter((r) => {
      if (occupied.has(r.id)) return false
      const at = npcCell(state, r, area, allies, batch)
      return at && Math.max(Math.abs(at.x - x), Math.abs(at.y - y)) <= (isWbMap ? 3 : 1)
    })
    if (!nearby.length) continue
    // 優先選最可能陷入實力懸殊危局的冒險者（及其同小隊成員，絕不混入無關路人）
    let pickedIds: string[] = []
    for (const lead of nearby) {
      const sq = npcSquadKey(state, lead)
      const team = sq
        ? nearby.filter((r) => r.id === lead.id || npcSquadKey(state, r) === sq).slice(0, 3)
        : [lead]
      const ids = team.map((r) => r.id)
      const disparity = evaluateSkirmishDisparity(state, ids, cell.group as EncounterGroup, {
        isElite: cell.kind === 'elite',
      })
      if (disparity.overwhelming) {
        pickedIds = ids
        break
      }
    }
    if (!pickedIds.length) continue
    pickedIds.forEach((id) => occupied.add(id))
    const expiresAt = addHours(state.time, 4)
    cell.skirmish = { allies: pickedIds, rewardCc: isWbMap ? 180 : area.kind === 'dungeon' ? 160 : 120, expiresAt }
    noteSkirmishExpiry(state, skirmishTimeMin(expiresAt))
    remaining--
  }
}

type WorldBossFlowIntent = 'boss' | 'camp' | 'hunt'

interface WbFlowEntry {
  wb: WorldBossDef
  intent: WorldBossFlowIntent
}

/**
 * 世界 Boss 流動名單（npcId → 在哪張專屬大圖、什麼意圖）的整批快取。
 * 這份名單一個 4 小時時段內固定不變，但以前每問一個 NPC 就把 32 個世界 Boss 全部重算一次、
 * 每個 Boss 內部又把全部 NPC 重掃一遍，走一格要重複幾千次（玩家回報：城裡走一步卡兩三秒）。
 * 現在整批算一次、整段時段共用，走格子只做 O(1) 查表。
 */
let wbFlowCacheKey = ''
let wbFlowTableCache = new Map<string, WbFlowEntry>()
let wbFlowFastState: GameState | null = null
let wbFlowFastDay = -1
let wbFlowFastSlot = -1
let wbFlowFastFlagsSig = -1
let wbFlowFastPartyKey = ''
let wbFlowFastRosterCount = -1

/** 清掉流動名單快取（世界 Boss 被討伐、換日、跨時段等名單會變的時候呼叫） */
export function invalidateWorldBossFlow() {
  wbFlowCacheKey = ''
  wbFlowTableCache = new Map()
  wbFlowFastState = null
  wbFlowFastFlagsSig = -1
  wbFlowFastPartyKey = ''
}

function worldBossFlowTable(
  state: GameState,
  day: number,
  slot: number,
  preFlagsSig?: number,
  preNight?: boolean,
  preContentRev?: number,
  prePartyIds?: ReadonlySet<string>,
): Map<string, WbFlowEntry> {
  const raw = unwrapRaw(state)
  const flagsSig = preFlagsSig ?? flagsSignature(raw.flags)
  const rosterCount = countRecordKeys(unwrapRaw(state.rosters))
  let partyKey = ''
  for (let i = 0; i < state.party.length; i++) partyKey += `${state.party[i]!.id},`
  if (
    wbFlowFastState === raw
    && wbFlowFastDay === day
    && wbFlowFastSlot === slot
    && wbFlowFastFlagsSig === flagsSig
    && wbFlowFastPartyKey === partyKey
    && wbFlowFastRosterCount === rosterCount
  ) {
    return wbFlowTableCache
  }
  let defeatedBits = ''
  for (let i = 0; i < WORLD_BOSSES.length; i++) {
    defeatedBits += isWorldBossDefeated(state, WORLD_BOSSES[i]!.id) ? '1' : '0'
  }
  const key = `${state.seed}|${day}|${slot}|${rosterCount}|${partyKey}|${defeatedBits}`
  if (wbFlowCacheKey === key) {
    wbFlowFastState = raw
    wbFlowFastDay = day
    wbFlowFastSlot = slot
    wbFlowFastFlagsSig = flagsSig
    wbFlowFastPartyKey = partyKey
    wbFlowFastRosterCount = rosterCount
    return wbFlowTableCache
  }
  const night = preNight ?? isNight(state.time)
  const contentRev = preContentRev ?? contentRevision()
  const partyIds = prePartyIds ?? buildPartyIdSet(state)
  const table = new Map<string, WbFlowEntry>()
  for (const wb of WORLD_BOSSES) {
    for (const [npcId, intent] of worldBossFlowFor(state, wb, day, slot, flagsSig, night, contentRev, partyIds)) {
      table.set(npcId, { wb, intent })
    }
  }
  wbFlowCacheKey = key
  wbFlowTableCache = table
  wbFlowFastState = raw
  wbFlowFastDay = day
  wbFlowFastSlot = slot
  wbFlowFastFlagsSig = flagsSig
  wbFlowFastPartyKey = partyKey
  wbFlowFastRosterCount = rosterCount
  return table
}

/**
 * 計算指定時段（每 4 小時輪換一波）正在某張世界 Boss 專屬大圖活動的真實冒險者與意圖：
 * - 直接從歸屬城鎮（及鄰近城鎮）的真實冒險者名單中隨機輪流抽選，不寫死 rec.at。
 * - 時段更替時，這批冒險者自動離開森林回到城市酒館／公會／近郊，換上另一批不同面孔進林！
 */
function worldBossFlowFor(
  state: GameState,
  wb: WorldBossDef,
  day: number,
  slot: number,
  flagsSig: number,
  night: boolean,
  contentRev: number,
  inParty: ReadonlySet<string>,
): Map<string, WorldBossFlowIntent> {
  const out = new Map<string, WorldBossFlowIntent>()
  const roster = state.rosters?.[wb.townId]
  if (!roster?.members.length) return out

  const pool: NpcRecord[] = []
  const seen = new Set<string>()
  const collectFrom = (ids: string[]) => {
    for (const id of ids) {
      if (seen.has(id) || inParty.has(id)) continue
      const rec = namedNpcById(id)
        ? npcRecordFast(state, id, flagsSig, night, contentRev)
        : state.npcs?.[id]
      if (!rec || rec.dead || npcKind(rec) !== 'adventurer') continue
      if (isStaffNpc(rec) || fixedCell(rec) || rec.tags?.includes('villain')) continue
      if (rec.at && day <= rec.at.until) continue
      if (inLeadEvent(state, rec.id) || !visibleNpc(state, rec) || validNpcJourney(state.npcJourneys?.[rec.id])) continue
      seen.add(id)
      pool.push(rec)
    }
  }
  collectFrom(roster.members)
  // 若鄰近聚落也已經建立名單，偶爾也有外城冒險者慕名前來討伐
  for (const nb of neighbors(wb.townId)) {
    const nr = state.rosters?.[nb]
    if (nr?.members.length) collectFrom(nr.members.slice(0, 6))
  }
  if (!pool.length) return out

  const rng = new Rng(hashString(`${state.seed}:wb_flow:${wb.id}:${day}:${slot}`))
  const defeated = isWorldBossDefeated(state, wb.id)

  // 洗牌挑選本時段進林的冒險者（世界 Boss 存活時 5～7 人高機率雲集；討伐後回落為 1～2 名巡林客）
  const shuffled = [...pool]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
  }
  const want = defeated ? Math.min(shuffled.length, rng.int(1, 2)) : Math.min(shuffled.length, rng.int(5, 7))
  const chosen = shuffled.slice(0, want)

  if (defeated) {
    for (const rec of chosen) out.set(rec.id, rng.chance(0.5) ? 'camp' : 'hunt')
    return out
  }

  // 等級偏高的 2～3 位去古壇周邊攻略世界 Boss，其餘去前線營地或林中打小怪
  const byLv = [...chosen].sort((a, b) => (b.level ?? 1) - (a.level ?? 1))
  const bossHunters = Math.min(byLv.length, rng.chance(0.7) ? 3 : 2)
  for (let i = 0; i < byLv.length; i++) {
    const rec = byLv[i]!
    if (i < bossHunters) out.set(rec.id, 'boss')
    else out.set(rec.id, i % 2 === 0 ? 'camp' : 'hunt')
  }
  return out
}

function worldBossFlowAreaFor(state: GameState, npcId: string, day: number): string | undefined {
  const slot = Math.floor((state.time.hour ?? 0) / 4)
  const hit = worldBossFlowTable(state, day, slot).get(npcId)
  return hit ? `sm/${hit.wb.specialMapId}` : undefined
}

const WB_FLOW_BLOCKED = new Set<CellKind>([
  'wall', 'water', 'rock', 'bush', 'snow_tree', 'tombstone', 'dead_tree', 'battlement', 'obsidian_rock', 'rot_stump',
  'boss', 'encounter', 'elite', 'trap', 'chest', 'link', 'exit',
])

const wbFlowRingsCache = new WeakMap<Area, {
  wbId: string
  bossRing: { x: number; y: number }[]
  campRing: { x: number; y: number }[]
  huntRing: { x: number; y: number }[]
}>()

function worldBossFlowCell(state: GameState, rec: NpcRecord, area: Area, batch?: NpcBatchContext): { x: number; y: number } | null {
  const wb = worldBossByMap(area.special)
  if (!wb) return null
  const day = state.time.day
  const slot = Math.floor((state.time.hour ?? 0) / 4)
  const wbTable = batch && batch.wbDay === day && batch.wbSlot === slot
    ? batch.wbTable
    : worldBossFlowTable(state, day, slot)
  const intent = wbTable.get(rec.id)?.intent ?? 'hunt'
  const rawArea = unwrapRaw(area)
  let rings = wbFlowRingsCache.get(rawArea)
  if (!rings || rings.wbId !== wb.id) {
    const bossRing: { x: number; y: number }[] = []
    const campRing: { x: number; y: number }[] = []
    const huntRing: { x: number; y: number }[] = []
    for (let y = 0; y < rawArea.height; y++) {
      for (let x = 0; x < rawArea.width; x++) {
        const c = rawArea.cells[y * rawArea.width + x]!
        if (WB_FLOW_BLOCKED.has(c.kind)) continue
        const dBoss = Math.max(Math.abs(x - wb.at.x), Math.abs(y - wb.at.y))
        if (dBoss >= 2 && dBoss <= 3) bossRing.push({ x, y })
        else if (c.kind === 'safe' || (y >= 10 && y <= 14 && x >= 8 && x <= 25)) campRing.push({ x, y })
        else if (dBoss > 3) huntRing.push({ x, y })
      }
    }
    rings = { wbId: wb.id, bossRing, campRing, huntRing }
    wbFlowRingsCache.set(rawArea, rings)
  }
  const { bossRing, campRing, huntRing } = rings
  const bucket = intent === 'boss' && bossRing.length
    ? bossRing
    : intent === 'camp' && campRing.length
      ? campRing
      : huntRing.length
        ? huntRing
        : [...campRing, ...bossRing]
  if (!bucket.length) return null
  const idx = hashString(`${rec.id}@${day}#${slot}@${area.key}`) % bucket.length
  return bucket[idx]!
}

/**
 * 確保世界 Boss 所屬城鎮擁有足夠多不同面孔且含精銳戰力的真實城鎮冒險者池（用於每 4 小時在城市與世界 Boss 大圖間自由流動，絕不把任何人焊死在 Boss 地圖上！）
 */
export function spawnWorldBossAdventurers(_state: GameState, _area: Area) {
  // 世界 Boss 流動名單直接使用現有名單，不再補生成員。
}

/** 這個區域裡的人（不含隊友；但進入長休營地專屬特殊地圖時會把全體隊友擺出來讓主角自由聊天），依距離排序 */
export function peopleHere(state: GameState): PresentNpc[] {
  const area = currentArea(state)
  const p = position(state)
  if (isCampAreaKey(area.key)) {
    return campPeopleHere(state, area, p)
  }
  const out: PresentNpc[] = []
  if (area.kind === 'dungeon') {
    for (const sid of nearbySettlementsForDungeon(area.location)) {
      if (!state.rosters?.[sid]) ensureRoster(state, sid)
    }
  }
  const batch = createNpcBatchContext(state, state.time.day)
  const inParty = batch.partyIds
  // 任務在場的友方：整批算一次，不要每個 NPC 各把任務點掃一遍
  const allies = allyPlacements(state)
  const candidates = candidatesForArea(state, area, allies, batch)
  for (const rec of candidates) {
    if (inParty.has(rec.id) || areaOf(state, rec, state.time.day, allies, batch) !== area.key) continue
    const cell = npcCell(state, rec, area, allies, batch)
    if (!cell) continue
    const fixedStaff = isFixedFacilityStaff(rec)
    const sched = resolveNpcSchedule(rec, state.time)
    const staffPhase = fixedStaff ? resolveShopkeeperPhase(rec.id, state.time.day, state.time, sched.activity, npcSpot(rec)) : undefined
    const isStrollingOutdoors = fixedStaff && (staffPhase?.mode === 'city_stroll' || staffPhase?.mode === 'off_duty_tavern')
    const staff = isStaffNpc(rec)
    const stationed = isStationedNpc(rec)
    const working = fixedStaff ? !!staffPhase?.isWorking : !!sched.isWorking
    const squadKey = npcSquadKey(state, rec)
    const scheduleActivity = staffPhase?.activity ?? sched.activity
    const followMaster = !staff && rec.tags?.includes('slave')
      ? resolveSlaveMaster(state, rec, state.time.day, allies, batch)?.id
      : undefined
    const followLeader = !(fixedCell(rec) && rec.stage !== undefined)
      ? followsLeader(state, rec)?.id
      : undefined
    const isBard = classifyScheduleArchetype(rec) === 'bard'
    out.push({
      rec,
      kind: npcKind(rec),
      staff,
      ...(stationed ? { stationed: true } : {}),
      ...(working ? { working: true } : {}),
      ...(isStrollingOutdoors ? { strollingOutdoors: true } : {}),
      ...cell,
      dist: Math.max(Math.abs(cell.x - p.x), Math.abs(cell.y - p.y)),
      ...(squadKey ? { squadKey } : {}),
      ...(followMaster ? { followMasterId: followMaster } : {}),
      ...(followLeader ? { followLeaderId: followLeader } : {}),
      ...(scheduleActivity ? { scheduleActivity } : {}),
      ...(isBard ? { isBard: true } : {}),
    })
  }
  const squadCounts = new Map<string, number>()
  for (const item of out) {
    if (item.squadKey) squadCounts.set(item.squadKey, (squadCounts.get(item.squadKey) ?? 0) + 1)
  }
  for (const item of out) {
    if (item.squadKey) item.squadSize = squadCounts.get(item.squadKey) ?? 1
  }
  // 大世界官道偶遇進入局部臨時地圖（state.side.roadNpc）：把偶遇的跨城旅人真實擺進現場，支援對話、送禮、交易與招募
  if (area.kind === 'side' && state.side?.area === area.key && state.side.roadNpc) {
    const rn = state.side.roadNpc
    if (!inParty.has(rn.id) && !out.some((x) => x.rec.id === rn.id)) {
      const rec = namedNpcById(rn.id)
        ? npcRecordFast(state, rn.id, batch.flagsSig, batch.night, batch.contentRev)
        : state.npcs?.[rn.id]
      if (rec && !rec.dead) {
        out.push({
          rec,
          kind: npcKind(rec),
          staff: false,
          x: rn.x,
          y: rn.y,
          dist: Math.max(Math.abs(rn.x - p.x), Math.abs(rn.y - p.y)),
          scheduleActivity: rn.activity,
        })
      }
    }
  }
  return out.sort((a, b) => a.dist - b.dist || Number(b.staff) - Number(a.staff) || a.rec.name.localeCompare(b.rec.name))
}

/**
 * 職員：店主、公會職員這類固定待在自己設施的人（不能雇用、偷襲，名單上列在「店主與職員」）。
 * 沒有活躍地點的固定 NPC 預設待在酒館（npcSpot），但待在地標或固定格子的冒險者不是職員：
 * 和其他冒險者一樣可以雇用、偷襲（玩家回報：待在地標的角色明明能雇用，卻沒有雇用與偷襲的按鈕）
 */
function isFixedFacilityStaff(rec: NpcRecord): boolean {
  if (rec.facilityStaff || rec.keeper || rec.stationed) return true
  if (rec.id.startsWith('keeper_') || rec.id.startsWith('clerk_') || rec.id.startsWith('staff_') || rec.id.startsWith('mch_')) return true
  if (rec.haunts?.length) return false
  // AI 偶遇（如旅店同住旅客）生成的非職員冒險者不鎖定為固定駐守職員，保留其偶遇位置與可招募性
  if (rec.generated && npcKind(rec) === 'adventurer') return false
  return !!rec.spot
}

/** 真正綁定於特定設施崗位駐守（店主／公會接待／設施管理／明確指定 spot）的職員，供 areaOf 鎖定崗位用 */
function isFacilityStaffNpc(rec: NpcRecord): boolean {
  return isFixedFacilityStaff(rec)
}

/**
 * 職員：店主、公會職員這類固定待在自己設施的人（不能雇用、偷襲，名單上列在「店主與職員」）。
 * 沒有活躍地點的固定 NPC 預設待在酒館（npcSpot），但待在地標或固定格子的冒險者不是職員：
 * 和其他冒險者一樣可以雇用、偷襲（玩家回報：待在地標的角色明明能雇用，卻沒有雇用與偷襲的按鈕）
 */
export function isStaffNpc(rec: NpcRecord): boolean {
  if (rec.facilityStaff || rec.keeper || rec.stationed || rec.id.startsWith('mch_')) return true
  if (rec.haunts?.length) return false
  if (npcKind(rec) === 'adventurer' && !rec.keeper && (fixedCell(rec) || rec.generated)) return false
  return !!npcSpot(rec)
}

/** 身邊的人：互動距離（2 格內，含隔著吧台／櫃檯）的 NPC */
export function nearbyPeople(state: GameState): PresentNpc[] {
  return peopleHere(state).filter((p) => p.dist <= TALK_RANGE)
}

/** 角色現在是否在主角身邊：隊友永遠在；其他人要在同一個區域、互動距離內（2 格，可隔著吧台／櫃檯對話） */
export function presentHere(state: GameState, id: string): boolean {
  if (state.party.some((m) => m.id === id)) return true
  // 被制伏、倒在地上等你處置的人：一直在你手上
  if (state.captives?.npcs.includes(id) && state.captives.area === currentArea(state).key) return true
  const area = currentArea(state)
  const isActiveDialogue = activeDialogueNpcs.get(unwrapRaw(state)) === id
  // 大世界官道偶遇進入臨時地圖的跨城旅人
  if (area.kind === 'side' && state.side?.area === area.key && state.side.roadNpc?.id === id) {
    if (isActiveDialogue) return true
    const rn = state.side.roadNpc
    const p = position(state)
    return Math.max(Math.abs(rn.x - p.x), Math.abs(rn.y - p.y)) <= TALK_RANGE
  }
  // 只算這一個人今天在哪一格（和 peopleHere 同樣的規則），不必把全部 NPC 的位置都排一遍：
  // 後期存檔登錄的 NPC 很多，受訓、邀請這類清單對每個人各問一次時會變成很慢（玩家回報：城裡每個操作都卡）
  const rec = npcRecord(state, id)
  if (!rec) return false
  const allies = allyPlacements(state)
  if (areaOf(state, rec, state.time.day, allies) !== area.key) return false
  if (isActiveDialogue) return true
  const cell = npcCell(state, rec, area, allies)
  if (!cell) return false
  const p = position(state)
  return Math.max(Math.abs(cell.x - p.x), Math.abs(cell.y - p.y)) <= TALK_RANGE
}

/** 區域 key 是聚落裡的區塊（不是近郊、地下城、房子） */
function inTownArea(key: string): boolean {
  const [loc, block] = key.split('/')
  return !!loc && !!block && geography.locations.some((l) => l.id === loc && l.type !== 'dungeon') && block !== 'outskirts'
}

/** 今天在這座城裡（任何區塊）、可以雇用的冒險者 */
export function adventurersInTown(state: GameState): NpcRecord[] {
  const inParty = new Set([...state.party.map((m) => m.id), ...(state.campReserve ?? []).map((m) => m.id)])
  ensureRoster(state, state.location)
  return allNpcs(state).filter((rec) => {
    // 留在你家看家的夥伴、和你同居的人（cohabit.ts）不算
    if (inParty.has(rec.id) || npcKind(rec) !== 'adventurer' || rec.hostile || rec.staying || rec.cohabit) return false
    if (rec.dead || !visibleNpc(state, rec) || inLeadEvent(state, rec.id)) return false
    // 暫時待在城裡某一格的人（例如剛離隊、在酒館待幾天）
    if (rec.at && state.time.day <= rec.at.until && inTownArea(rec.at.area)) return rec.at.area.split('/')[0] === state.location
    const fixed = fixedCell(rec)
    if (fixed) return fixed.area.split('/')[0] === state.location
    const today = whereToday(rec, state.time.day)
    if (today) return today.location === state.location && today.zone !== 'outskirts' && today.zone !== 'dungeon'
    // 舊資料：離隊後回到酒館的人
    return rec.location === state.location && npcSpot(rec) === 'tavern' && !/^(slv|pty|mst)_/.test(rec.id)
  })
}

/** 今天在城裡、或就在身邊（野外、地下城）的冒險者都可以雇用 */
export function hireable(state: GameState): NpcRecord[] {
  const list = adventurersInTown(state)
  for (const p of nearbyPeople(state)) {
    if (p.kind === 'adventurer' && !p.staff && !p.rec.hostile && !p.rec.staying && !p.rec.cohabit && !isHostile(state, p.rec) && !list.includes(p.rec)) list.push(p.rec)
  }
  // 不受雇用的固定 NPC（統治者……）不列入；小隊不拆開雇用（只能整隊邀請）
  return list.filter((r) => !isUnhireable(r.id) && !inActiveSquad(state, r.id))
}

/** 這位固定 NPC 不能偷襲、不能偷竊（看內容頁籤的設定） */
export function isGuarded(id: string, kind: 'attack' | 'steal'): boolean {
  const def = namedNpcById(id)
  return !!(kind === 'attack' ? def?.no_attack : def?.no_steal)
}

/** 這位固定 NPC 不受雇用 */
export function isUnhireable(id: string): boolean {
  return !!namedNpcById(id)?.unhireable
}

/**
 * 壞檔救濟：已經在隊伍裡的人不該還掛著「敵對」。
 * 舊存檔把被說服入隊的蕾婭留在 npcs 裡的 hostile: true，長休營地走近她就開打。
 */
export function clearPartyHostility(state: GameState): void {
  for (const m of state.party) {
    if (m.isPlayer) continue
    const rec = state.npcs?.[m.id]
    if (rec?.hostile) delete rec.hostile
  }
}

/**
 * 敵對：被攻擊過、或在野外與地下城遇到「惡人」或關係很差的冒險者。
 * 在城裡，惡人與關係差的人不會動手（只有被攻擊過的人保持敵對）。
 */
export function isHostile(state: GameState, rec: NpcRecord | undefined, areaKind = currentArea(state).kind): boolean {
  if (!rec) return false
  // 隊伍裡的人（自願隊友、被說服的俘虜、奴隸）不可能敵對：
  // 蕾婭被說服入隊後仍因 rec.hostile 或惡人標籤被當成敵人，長休靠近就開打
  if (state.party.some((m) => m.id === rec.id && !m.isPlayer)) return false
  // 留在自己房子裡、寄放在酒館的夥伴與奴隸是主角的人：惡人、親密度低、以前打過都不算敵對
  // （房子的地圖不是聚落，以前戰後收為奴隸的惡人送回家就一直顯示敵對）
  if (rec.staying && rec.character) return false
  if (rec.hostile) return true
  if (areaKind === 'settlement' || npcKind(rec) !== 'adventurer') return false
  // 好人：被攻擊過才會動手
  if (rec.tags?.some((t) => npcTags.tags[t]?.never_hostile)) return false
  const affinity = state.relationships?.[rec.id]?.affinity
  return !!rec.tags?.includes('villain') || (affinity !== undefined && affinity <= population.hostility.affinity)
}

// ---- 名單變動 ----

/** 每 period_days 天，每份名單有機率發生一件事：有人搬來、冒險者搬家、旅人離開（見 npc_population.json） */
export function refreshRosters(_state: GameState) {
  // 固定人口：保留名單及死亡紀錄，不補人、不刪人。
}

// ---- 野外與地下城遇到的人 ----

export function spawnVisitors(state: GameState, area: Area, _from: { x: number; y: number } | null) {
  // 固定人口下不額外憑空產生新訪客；但進入地下城時，確保周邊各大城市名冊都已建立，
  // 讓原本就歸屬各城、此刻依日程前來探險的真實冒險者能自然出現在地下城中。
  if (area.kind === 'dungeon') {
    for (const sid of nearbySettlementsForDungeon(area.location)) {
      ensureRoster(state, sid)
    }
  }
}

export function ensureRandomAdventurerSquads(
  _state: GameState,
  _area: Area,
  _from: { x: number; y: number } | null = null,
): string[][] {
  // 不重寫既有角色的 group，避免破壞舊存檔與劇情隊伍。
  return []
}

/** 保留舊檔的所有人物，不因缺少名單或關係而刪除。 */
export function pruneNpcs(_state: GameState) {}

// ---- AI 潤飾 ----

/** AI 潤飾的文字（名字、外貌、性格、背景，普通人還有職業描述）；數值不變 */
export interface NpcFlavor { id: string; name?: string; appearance?: string; personality?: string; background?: string; occupation?: string }

/** AI 潤飾單次最多送出幾名居民（避免大城上百人一次塞入造成超高 token 消耗與 JSON 截斷） */
export const ROSTER_FLAVOR_BATCH_LIMIT = 20

/** 名單上還沒潤飾過的人：生成的、還不認識的（名單變動搬來的新居民也算，到這裡時再潤飾一次） */
export function unflavored(state: GameState, locId: string): NpcRecord[] {
  const roster = state.rosters?.[locId]
  if (!roster) return []
  return roster.members
    .map((id) => state.npcs?.[id])
    .filter((r): r is NpcRecord => !!r?.generated && !r.flavored && !state.relationships?.[r.id])
}

/** 這座城名單裡還沒潤飾過的生成店主與設施職員（首波進城一併潤飾，避免推門進每間店各打一次請求） */
export function unflavoredFacilityStaffIds(state: GameState, locId: string): string[] {
  return unflavored(state, locId)
    .filter((r) => isStaffNpc(r))
    .map((r) => r.id)
}

/**
 * 挑出這批要交給 AI 潤飾的居民：
 * - 優先挑選玩家當前在場（here）或酒館可見名單裡的居民（priorityIds）；
 * - onlyPriority = true 時只潤飾當前可見的人，不主動把整座大城未謀面的居民一次送給 AI；
 * - excludeIds 可排除正在請求中或本局已失敗過的居民；
 * - 單批上限預設為 ROSTER_FLAVOR_BATCH_LIMIT（15 人）。
 */
export function selectRosterFlavorBatch(
  state: GameState,
  locId: string,
  opts?: { priorityIds?: readonly string[]; onlyPriority?: boolean; excludeIds?: ReadonlySet<string>; limit?: number },
): NpcRecord[] {
  const candidates = unflavored(state, locId).filter((r) => !opts?.excludeIds?.has(r.id))
  if (!candidates.length) return []
  const priorityOrder = new Map<string, number>()
  for (const id of opts?.priorityIds ?? []) {
    if (!priorityOrder.has(id)) priorityOrder.set(id, priorityOrder.size)
  }
  const prioritized = candidates
    .filter((r) => priorityOrder.has(r.id))
    .sort((a, b) => priorityOrder.get(a.id)! - priorityOrder.get(b.id)!)
  const picked = opts?.onlyPriority
    ? prioritized
    : [...prioritized, ...candidates.filter((r) => !priorityOrder.has(r.id))]
  const limit = opts?.limit ?? ROSTER_FLAVOR_BATCH_LIMIT
  return limit > 0 ? picked.slice(0, limit) : picked
}

/**
 * 套用 AI 潤飾的文字。sent：送給 AI 的人（buildRosterPrompt 當時的 unflavored）；
 * 等 AI 回應的這段時間名單可能變了，只標記真的送出去的人，新搬來的人留到下次。
 */
export function applyRosterFlavor(state: GameState, locId: string, flavors: NpcFlavor[], sent?: string[]) {
  const roster = state.rosters?.[locId]
  if (!roster) return
  const list = unflavored(state, locId).filter((r) => !sent || sent.includes(r.id))
  const ids = new Set(list.map((r) => r.id))
  const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.trim().slice(0, n) : '')
  const usedNames = new Set([...Object.values(state.npcs ?? {}).map((n) => n.name), ...namedNpcs.map((n) => n.name), ...state.party.map((m) => m.name)])
  for (const f of flavors) {
    const rec = state.npcs?.[f.id]
    if (!rec || !ids.has(f.id)) continue
    const name = clip(f.name, 12)
    if (name && !usedNames.has(name)) {
      usedNames.add(name)
      rec.name = name
    }
    rec.appearance = clip(f.appearance, 160) || rec.appearance
    rec.personality = clip(f.personality, 120) || rec.personality
    const bg = clip(f.background, 160)
    if (bg) rec.background = bg
    const occupation = clip(f.occupation, 12)
    if (occupation && npcKind(rec) === 'commoner') rec.occupation = occupation
  }
  // 交給 AI 的人都算潤飾過（AI 漏掉的人保留原本的文字，不再重問）
  for (const rec of list) rec.flavored = true
}

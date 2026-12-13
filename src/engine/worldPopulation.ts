// 持久化全大陸固定總人口與跨城自由流動引擎（Persistent World Population）
//
// 核心設計原則：
// 1. 開局建世即固定全大陸總人口（32 座城鎮基礎合計約 1000 人，含全部具名角色與開局即編組好的 2–4 人冒險者小隊）；
//    遊戲開始後不再憑空隨機生成新 NPC（野外訪客、冒險者小隊、激戰支援、世界 Boss 討伐隊一律從這批真實存在的人口池調度）。
// 2. 跨城真實流動：冒險者（含整支 2–4 人小隊同進同退）、行商、旅人與吟遊詩人會沿著真實地理道路在 32 座城鎮之間
//    「停留數日 → 沿路趕路 1–2 天 → 抵達他城停留數日 → 再啟程」，使每座城鎮（如晨光城 ~200 人）的人口每天自然浮動，
//    而全大陸總人口嚴格守恆。
// 3. O(1) 按日索引快取：每次查詢某座城鎮今天有哪些人，直接命中快取，完全不卡頓。

import { geography, locationById } from './data'
import { hashString, npcKind } from './npcs'
import { neighbors } from './world'
import type { GameState, NpcRecord } from './types'

export type CrossCityStatus =
  | { kind: 'stay'; location: string; visiting: boolean; home: string }
  | { kind: 'traveling'; from: string; to: string; home: string }

/** 所有可定居城鎮 id（排除地下城與主題園區） */
let cachedSettlementIds: string[] | undefined
export function allSettlementIds(): readonly string[] {
  if (!cachedSettlementIds) {
    cachedSettlementIds = geography.locations
      .filter((l) => l.type !== 'dungeon' && !l.park)
      .map((l) => l.id)
  }
  return cachedSettlementIds
}

const nearbySettlementCache = new Map<string, string[]>()

/** 查詢從某座城鎮沿道路 1–2 跳可達的同大陸鄰近城鎮（快取 O(1)） */
export function reachableNearbySettlements(fromId: string): readonly string[] {
  const hit = nearbySettlementCache.get(fromId)
  if (hit) return hit
  const isSettle = (id: string) => {
    const l = geography.locations.find((x) => x.id === id)
    return !!l && l.type !== 'dungeon' && !l.park
  }
  const hop1 = neighbors(fromId).map((e) => e.to).filter((id) => id !== fromId && isSettle(id))
  const seen = new Set<string>([fromId, ...hop1])
  const hop2: string[] = []
  for (const midEdge of neighbors(fromId)) {
    for (const nextEdge of neighbors(midEdge.to)) {
      const next = nextEdge.to
      if (!seen.has(next) && isSettle(next)) {
        seen.add(next)
        hop2.push(next)
      }
    }
  }
  const list = [...hop1, ...hop2]
  nearbySettlementCache.set(fromId, list)
  return list
}

/** 判斷一位 NPC 是否會參與跨城流動（冒險者、小隊、行商、旅人、吟遊詩人；店主與所有功能建築駐守商人、皇族、孩童、娼妓、奴隸與固定劇情角色絕對不離城） */
export function canTravelCrossCity(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'tags' | 'spot' | 'fixed' | 'landmark' | 'unhireable' | 'keeper' | 'facilityStaff' | 'group'>,
): boolean {
  if (rec.spot || rec.fixed || rec.landmark || rec.keeper || rec.facilityStaff || rec.unhireable) return false
  if (/^(keeper|clerk|staff)_/.test(rec.id)) return false
  const tags = rec.tags ?? []
  if (tags.includes('slave') || tags.includes('royal') || tags.includes('child') || tags.includes('prostitute') || tags.includes('bishop')) {
    return false
  }
  const kind = npcKind(rec)
  const travelSeed = (hashString(`${rec.group ?? rec.id}:crossCityMob`) % 1000) / 1000
  if (kind === 'adventurer') {
    if (rec.class === 'bard') return travelSeed < 0.65
    // 成隊冒險者與自由冒險者高頻跨城遠征
    return travelSeed < (rec.group ? 0.62 : 0.50)
  }
  if (tags.includes('traveler')) return travelSeed < 0.78
  if (tags.includes('merchant')) return travelSeed < 0.36
  return false
}

/**
 * 計算某位持久化 NPC（或其整支 2–4 人固定小隊）在第 day 天的跨城所在位置：
 * - 同隊成員共用 travelKey = rec.group，確保全隊同日出發、同行趕路、同日抵達鄰城。
 * - 絕不憑空造人，也不會同時出現在兩座城。
 */
export function worldTravelStatus(
  state: Pick<GameState, 'seed'>,
  rec: Pick<NpcRecord, 'id' | 'location' | 'kind' | 'class' | 'tags' | 'spot' | 'fixed' | 'landmark' | 'unhireable' | 'keeper' | 'facilityStaff' | 'group'>,
  day: number,
): CrossCityStatus {
  const home = rec.location
  if (!canTravelCrossCity(rec)) {
    return { kind: 'stay', location: home, visiting: false, home }
  }
  const dests = reachableNearbySettlements(home)
  if (!dests.length) {
    return { kind: 'stay', location: home, visiting: false, home }
  }

  const key = rec.group ?? rec.id
  const baseH = hashString(`${state.seed}:travel:${key}`)
  const stayDays = 4 + (baseH % 4)          // 在母城停留 4–7 天
  const transitDays = 1 + ((baseH >>> 4) % 2) // 單程趕路 1–2 天
  const visitDays = 3 + ((baseH >>> 8) % 3)   // 在造訪城鎮停留 3–5 天
  const cycleLen = stayDays + transitDays + visitDays + transitDays
  // 錯開每個人／小隊的週期相位，確保每天都有人出發、有人抵達，城鎮人數平滑浮動
  const phaseOffset = (baseH >>> 12) % cycleLen
  const shiftedDay = Math.max(0, day - 1 + phaseOffset)
  const cycleIdx = Math.floor(shiftedDay / cycleLen)
  const dayInCycle = shiftedDay % cycleLen

  const destIdx = hashString(`${state.seed}:dest:${key}:${cycleIdx}`) % dests.length
  const target = dests[destIdx]!

  if (dayInCycle < stayDays) {
    return { kind: 'stay', location: home, visiting: false, home }
  }
  if (dayInCycle < stayDays + transitDays) {
    return { kind: 'traveling', from: home, to: target, home }
  }
  if (dayInCycle < stayDays + transitDays + visitDays) {
    return { kind: 'stay', location: target, visiting: true, home }
  }
  return { kind: 'traveling', from: target, to: home, home }
}

/**
 * 開局建世時，為某座城鎮名單中的自由冒險者預先編組固定的 2–4 人冒險者小隊（共享 rec.group）：
 * 約 40% 的自由冒險者結成固定 2–4 人小隊，其餘為單人獨行冒險者。
 * 從此遊戲裡的小隊皆源自開局真實居民，不再於遊戲中途憑空捏造新隊員。
 */
export function assignInitialSquadsForLocation(
  state: GameState,
  locId: string,
  memberIds: readonly string[],
): string[][] {
  const freeAdvs: NpcRecord[] = []
  for (const id of memberIds) {
    const rec = state.npcs?.[id]
    if (!rec || rec.dead || rec.group || rec.unhireable || rec.keeper || rec.facilityStaff || rec.spot || rec.fixed || rec.landmark || /^(keeper|clerk|staff)_/.test(rec.id)) continue
    if (npcKind(rec) !== 'adventurer') continue
    const tags = rec.tags ?? []
    if (tags.includes('villain') || tags.includes('slave') || tags.includes('royal')) continue
    freeAdvs.push(rec)
  }
  if (freeAdvs.length < 2) return []

  const h0 = hashString(`${state.seed}:world_squads:${locId}`)
  // 確定性洗牌，讓各職業混編進 2–4 人小隊
  const pool = [...freeAdvs].sort((a, b) => hashString(`${a.id}:${h0}`) - hashString(`${b.id}:${h0}`))
  const targetMembers = Math.min(pool.length, Math.max(2, Math.round(pool.length * 0.42)))
  const squads: string[][] = []
  let cursor = 0
  let sqIdx = 0
  while (cursor + 2 <= targetMembers) {
    const remain = targetMembers - cursor
    const want = remain <= 4 ? remain : 2 + (hashString(`${locId}:sqsz:${sqIdx}:${state.seed}`) % 3) // 2, 3, or 4
    const size = Math.min(want, remain)
    if (size < 2) break
    const groupId = `wsq_${locId}_${sqIdx}`
    const members: string[] = []
    for (let i = 0; i < size; i++) {
      const m = pool[cursor++]!
      m.group = groupId
      members.push(m.id)
    }
    squads.push(members)
    sqIdx++
  }
  return squads
}

/** 檢視某個日期下全大陸持久人口的統計快照（總人數、各城在城人數、跨城趕路人數） */
export function worldPopulationSnapshot(
  state: GameState,
  allLivingNpcs: readonly NpcRecord[],
  day = state.time.day,
): { total: number; bySettlement: Record<string, number>; traveling: number; squads: number } {
  const bySettlement: Record<string, number> = {}
  for (const id of allSettlementIds()) bySettlement[id] = 0
  let traveling = 0
  const squadCounts = new Map<string, number>()

  for (const rec of allLivingNpcs) {
    if (rec.dead) continue
    if (rec.group) squadCounts.set(rec.group, (squadCounts.get(rec.group) ?? 0) + 1)
    const st = worldTravelStatus(state, rec, day)
    if (st.kind === 'traveling') {
      traveling++
    } else {
      const loc = locationById(st.location)
      if (loc.type !== 'dungeon') {
        bySettlement[st.location] = (bySettlement[st.location] ?? 0) + 1
      }
    }
  }
  let squads = 0
  for (const cnt of squadCounts.values()) if (cnt >= 2) squads++
  return { total: allLivingNpcs.filter((r) => !r.dead).length, bySettlement, traveling, squads }
}

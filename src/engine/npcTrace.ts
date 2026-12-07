// NPC 真實行動足跡帳本（連接「系統 A：24 小時日程／實體移動／跨城旅途／留守」與「系統 B：近況與經歷」）。
// 純引擎模組、零循環依賴：
// - 當被追蹤的 NPC 在世界中實際跨城、抵達、切換場所活動、留守或離隊時，將真實發生的「地點＋行為」寫入 state.npcLife.traces，
//   並自動維護他曾經到訪過的地點清單 state.npcLife.visitedPlaces。
// - 近況系統（npcLife.ts）與 AI 近況潤飾（narrator/judge.ts）嚴格以這些真實足跡為準；
//   若某段時間沒有重大行動，才允許結合「他之前去過的地方」補寫貼合當地的日常雜事。

import { geography, locationById, npcs as namedNpcs } from './data'
import type { Rng } from './rng'
import type { GameState, NpcActivityTrace, NpcLifeState, NpcRecord, NpcVisitedPlace } from './types'

export const TRACE_KEEP = 24
export const VISITED_KEEP = 16

const NAMED_ID_SET = new Set(namedNpcs.map((n) => n.id))

const VENUE_LABEL: Record<string, string> = {
  guild: '冒險者公會',
  tavern: '酒館',
  inn: '旅店',
  shop: '商鋪',
  brothel: '娼館',
  temple: '神殿',
  street: '街市',
  noble: '貴族區',
  outskirts: '近郊',
  dungeon: '地下城',
  world_boss: '強敵出沒地',
  home: '住所',
}

/** 場所對近況敘述的優先級：越高越代表有記憶點的真實行動 */
const VENUE_PRIORITY: Record<string, number> = {
  world_boss: 100,
  dungeon: 95,
  arrival: 92,
  journey: 90,
  outskirts: 82,
  guild: 78,
  home: 74,
  brothel: 72,
  temple: 68,
  shop: 62,
  tavern: 58,
  inn: 52,
  noble: 50,
  street: 42,
}

function safeLocationName(locId: string): string {
  if (!locId) return ''
  const found = geography.locations.find((l) => l.id === locId)
  if (found) return found.name
  try {
    return locationById(locId).name
  } catch {
    return locId
  }
}

export function formatTracePlace(locationId: string, venue: string): string {
  const loc = geography.locations.find((l) => l.id === locationId)
  const locName = loc?.name ?? safeLocationName(locationId)
  if (!locName) return VENUE_LABEL[venue] ?? '附近'
  if (loc?.type === 'dungeon') return locName
  if (venue === 'outskirts') return `${locName}近郊`
  if (venue === 'arrival' || venue === 'town') return locName
  const label = VENUE_LABEL[venue]
  return label ? `${locName}的${label}` : locName
}

function ensureLife(state: GameState): NpcLifeState {
  return (state.npcLife ??= { last: state.time.day, unseeded: true, news: {} })
}

/** 是否為需要持久化追蹤足跡的 NPC（有關係、被關注、曾為隊友或固定具名 NPC，避免存檔膨脹） */
export function isTrackedNpc(state: GameState, npcId: string): boolean {
  if (!npcId || npcId === 'pc') return false
  if (state.relationships?.[npcId]) return true
  if (state.npcLife?.followed?.includes(npcId)) return true
  if (state.npcs?.[npcId]?.character) return true
  if (state.npcs?.[npcId]?.staying) return true
  if (NAMED_ID_SET.has(npcId)) return true
  return false
}

/** 記錄 NPC 曾經到訪過的地方（依 placeName 去重並刷新最近天數） */
export function recordNpcVisitedPlace(
  state: GameState,
  npcId: string,
  place: NpcVisitedPlace,
  opts: { force?: boolean } = {},
): void {
  if (!npcId || !place.placeName) return
  if (!opts.force && !isTrackedNpc(state, npcId)) return
  const life = ensureLife(state)
  const map = (life.visitedPlaces ??= {})
  const list = (map[npcId] ??= [])
  const existing = list.find((p) => p.placeName === place.placeName)
  if (existing) {
    existing.lastDay = Math.max(existing.lastDay, place.lastDay)
    if (place.venue && !existing.venue) existing.venue = place.venue
    if (place.locationId && !existing.locationId) existing.locationId = place.locationId
    return
  }
  list.push({ ...place })
  if (list.length > VISITED_KEEP) {
    list.sort((a, b) => a.lastDay - b.lastDay)
    list.splice(0, list.length - VISITED_KEEP)
  }
}

/** 記錄一條 NPC 在世界中的真實行動足跡（自動去重並同步登記曾去過的地方） */
export function recordNpcActivity(
  state: GameState,
  npcId: string,
  entry: NpcActivityTrace,
  opts: { force?: boolean } = {},
): boolean {
  if (!npcId || !entry.placeName || !entry.action) return false
  if (entry.venue === 'sleep' || entry.venue === 'follow_master') return false
  if (!opts.force && !isTrackedNpc(state, npcId)) return false

  const life = ensureLife(state)
  const tracesMap = (life.traces ??= {})
  const list = (tracesMap[npcId] ??= [])

  // 同一天同地點同動作不重複刷屏；連續兩條完全相同（跨天但動作重複）亦避免洗版
  const dupSameDay = list.some(
    (t) => t.day === entry.day && t.placeName === entry.placeName && t.action === entry.action,
  )
  if (!dupSameDay) {
    list.push({ ...entry })
    if (list.length > TRACE_KEEP) {
      list.splice(0, list.length - TRACE_KEEP)
    }
  }

  // 除了純趕路官道之外，同步登記到「曾經去過的地方」
  if (entry.venue !== 'journey' && entry.locationId) {
    recordNpcVisitedPlace(
      state,
      npcId,
      {
        locationId: entry.locationId,
        placeName: entry.placeName,
        venue: entry.venue,
        lastDay: entry.day,
      },
      { force: true },
    )
    // 同步記錄該城鎮本身，讓「曾去過的城鎮」總是有據可查
    const locName = safeLocationName(entry.locationId)
    if (locName && locName !== entry.placeName) {
      recordNpcVisitedPlace(
        state,
        npcId,
        {
          locationId: entry.locationId,
          placeName: locName,
          venue: 'town',
          lastDay: entry.day,
        },
        { force: true },
      )
    }
  }
  return !dupSameDay
}

/** 取得某位 NPC 所有的真實行動足跡（時間升序） */
export function tracesOf(state: GameState, npcId: string): NpcActivityTrace[] {
  return state.npcLife?.traces?.[npcId] ?? []
}

/** 取得某位 NPC 在 (fromDay, toDay] 期間的真實行動足跡（去重並依重要度排序供近況選取） */
export function tracesForWindow(
  state: GameState,
  npcId: string,
  fromDay: number,
  toDay: number,
): NpcActivityTrace[] {
  return tracesOf(state, npcId).filter((t) => t.day > fromDay && t.day <= toDay)
}

/** 挑出窗口內最具代表性的 1～2 條真實行動，避免只剩「在街上閒逛」 */
export function selectHighlightTraces(traces: NpcActivityTrace[], max = 2): NpcActivityTrace[] {
  if (traces.length <= max) return [...traces]
  const scored = traces.map((t, idx) => ({
    t,
    idx,
    score: (VENUE_PRIORITY[t.venue] ?? 45) + (idx / Math.max(1, traces.length)) * 8,
  }))
  scored.sort((a, b) => b.score - a.score)
  const picked: { t: NpcActivityTrace; idx: number }[] = []
  const usedPlaces = new Set<string>()
  for (const item of scored) {
    if (picked.length >= max) break
    if (usedPlaces.has(item.t.placeName) && picked.length > 0) continue
    usedPlaces.add(item.t.placeName)
    picked.push(item)
  }
  // 依時間順序還原
  return picked.sort((a, b) => a.idx - b.idx).map((x) => x.t)
}

/** 將一條真實足跡寫成自然通順的一句話（避免重複地點前綴） */
export function formatTraceSentence(trace: NpcActivityTrace): string {
  const action = trace.action.replace(/[。！!]+$/, '').trim()
  if (!action) return `去了${trace.placeName}`
  if (trace.venue === 'journey' || trace.venue === 'arrival') return action
  // 若動作本身已經包含地點名稱（如「在冒險者公會接取委託」），補上城鎮名即可
  const locName = safeLocationName(trace.locationId)
  if (locName && action.includes(locName)) return action
  const venueLabel = VENUE_LABEL[trace.venue]
  if (venueLabel && action.includes(venueLabel)) {
    return locName ? `在${locName}${action.startsWith('在') ? action.slice(1) : action}` : action
  }
  return `在${trace.placeName}${action}`
}

/** 匯總某位 NPC 曾經去過的地方（依最近到訪倒序去重） */
export function visitedPlacesOf(
  state: GameState,
  npcId: string,
  rec?: Pick<NpcRecord, 'location' | 'staying'>,
): NpcVisitedPlace[] {
  const byName = new Map<string, NpcVisitedPlace>()
  const add = (p: NpcVisitedPlace) => {
    if (!p.placeName) return
    const prev = byName.get(p.placeName)
    if (!prev || p.lastDay > prev.lastDay) byName.set(p.placeName, p)
  }

  for (const p of state.npcLife?.visitedPlaces?.[npcId] ?? []) add(p)
  for (const t of state.npcLife?.traces?.[npcId] ?? []) {
    if (t.venue === 'journey') continue
    add({ locationId: t.locationId, placeName: t.placeName, venue: t.venue, lastDay: t.day })
  }
  for (const n of state.npcLife?.news?.[npcId] ?? []) {
    if (n.place) {
      add({ locationId: rec?.location ?? '', placeName: n.place, lastDay: n.day })
    }
  }
  if (rec?.staying?.startsWith('home:')) {
    const home = state.homes?.[rec.staying.slice(5)]
    if (home) {
      add({
        locationId: home.location,
        placeName: `${safeLocationName(home.location)}的「${home.name}」`,
        venue: 'home',
        lastDay: state.time.day,
      })
    }
  } else if (rec?.staying?.startsWith('tavern:')) {
    const locId = rec.staying.slice(7)
    add({
      locationId: locId,
      placeName: `${safeLocationName(locId)}的酒館`,
      venue: 'tavern',
      lastDay: state.time.day,
    })
  }
  if (rec?.location) {
    const locName = safeLocationName(rec.location)
    if (locName) add({ locationId: rec.location, placeName: locName, venue: 'town', lastDay: 0 })
  }

  return [...byName.values()].sort((a, b) => b.lastDay - a.lastDay)
}

/**
 * 沒發生特別大事時，結合「之前去過的地方」生成一條合情合理的日常雜事（不憑空編造未去過的地圖或誇張戰果）。
 */
export function pickVisitedChore(rng: Rng, place: NpcVisitedPlace): string {
  const name = place.placeName
  const venue = place.venue ?? ''
  if (venue === 'home') {
    return rng.pick([
      `留在${name}打理屋裡雜務、晾曬衣物與清點物資`,
      `待在${name}整理行囊、保養裝備，順便在附近買了些日用品`,
      `在${name}安靜歇息，順手修補了些隨身用具`,
    ])
  }
  if (venue === 'tavern' || name.includes('酒館')) {
    return rng.pick([
      `去了一趟之前常去的${name}，喝了杯小酒、向熟客打聽近來的傳聞`,
      `在${name}歇腳吃飯，順便和酒保聊了些城裡的瑣事`,
      `到${name}坐了一會兒，整理這幾天的筆記與零碎物件`,
    ])
  }
  if (venue === 'guild' || name.includes('公會')) {
    return rng.pick([
      `去${name}翻看委託板，順手辦了些登記與雜務`,
      `在${name}和相熟的冒險者聊了幾句，打聽附近路況`,
      `去${name}打轉了一圈，把先前接的小差事收尾結清`,
    ])
  }
  if (venue === 'shop' || name.includes('商鋪')) {
    return rng.pick([
      `繞去之前逛過的${name}採買乾糧、磨刀石與雜物`,
      `在${name}挑了些旅途日用品，順便替裝備做了點保養`,
    ])
  }
  if (venue === 'temple' || name.includes('神殿')) {
    return rng.pick([
      `去了一趟${name}靜坐祈福，順便備了幾瓶常用藥膏`,
      `在${name}稍作停留，整理心情並補了些療傷草藥`,
    ])
  }
  if (venue === 'outskirts' || name.includes('近郊')) {
    return rng.pick([
      `趁天氣不錯去了以前走過的${name}巡了一圈，順手採了點草藥活動筋骨`,
      `重訪了${name}一帶熟悉的小路，清點路標並練了練手腳`,
    ])
  }
  if (venue === 'dungeon') {
    return rng.pick([
      `在外圍巡查了一趟曾去過的${name}入口，確認沒什麼異動便返程整理物資`,
      `重回${name}周邊打探消息，撿了些零碎材料便收隊了`,
    ])
  }
  return rng.pick([
    `在先前去過的${name}辦了點雜事、採買補給並保養裝備`,
    `順路又去了趟${name}，逛逛市集、向熟人打聽消息，平靜地度過這幾天`,
    `留在${name}處理日常瑣事，擦拭武器、補齊乾糧與日用品`,
  ])
}

// 特殊地圖（docs/SPECIAL_MAPS.md）：人工設計的固定地圖或隨機地圖，屬於某個地點。
// - 進入：特殊任務、旅途事件的結果傳送進來（special_map），或從城鎮區塊、別張特殊地圖的通道走進來。
// - 通道（connections）：兩端都變成 link 格，旗標條件成立時才打開；城鎮那一端要是牆或水。
// - 離開：出口回到從外面進來前的位置；從通道走出去就在那一頭；倒下時被送回所屬地點。
// - 內容：refresh 的地圖離開這片特殊地圖後作廢，下次進來重新生成；其他的一直留在存檔裡。

import { contentRevision, specialKey, specialMapLegend, specialMapOfKey, specialMaps, type SpecialConnection, type SpecialMapDef } from './data'
import { walkable, enterLocation, findKind, generateSpecial, placeAt, position, reveal, sight, specialTable, specialVersion, storeArea, type Area, type Cell, type CellKind } from './grid'
import { ensureRandomAdventurerSquads, spawnWorldBossAdventurers } from './population'
import { leaveSide } from './road'
import { withRng } from './state'
import { condMet, hasFlag } from './storyFlags'
import { ensureStoryMarkers } from './story'
import { DEPRIVED_CAVE_MAP_ID, DEPRIVED_DUNGEON_MAP_ID, DEPRIVED_KEEP_MAP_ID, ensureCaveBossCell } from './deprivedPrologue'
import { isWorldBossDefeated, worldBossByMap } from './worldBoss'
import type { GameState } from './types'

/** 存檔裡的特殊地圖（還沒生成、或定義改過時重新生成） */
export function specialArea(state: GameState, id: string): Area {
  const def = specialMaps[id]
  if (!def) throw new Error(`unknown area: ${specialKey(id)}`)
  const key = specialKey(id)
  let area = state.areas?.[key]
  if (!area || area.version !== specialVersion(def)) {
    area = withRng(state, (rng) => {
      const built = generateSpecial(state, def, rng)
      ensureStoryMarkers(state, built, rng)
      return built
    })
    storeArea(state, area)
    // 灰石堡若已歷經黑龍降臨，地圖改版重建時保留北側點將台焦土痕跡
    if (id === 'sm_deprived_keep' && state.flags?.['story:deprived_dragon_arrived']) {
      for (let y = 1; y <= 3; y++) {
        for (let x = 10; x <= 14; x++) {
          const c = area.cells[y * area.width + x]
          if (c && (c.kind === 'castle_floor' || c.kind === 'floor')) c.kind = 'ash_ground'
        }
      }
    }
    // 地圖改過、主角正站在裡面：站的格子不在了或變成牆時，移到入口
    const p = state.position
    if (p?.area === key) {
      const cell = area.cells[p.y * area.width + p.x]
      if (p.x >= area.width || p.y >= area.height || !cell || (worldBossByMap(id) ? !walkable(cell) : cell.kind === 'wall' || cell.kind === 'water')) {
        const e = entryOf(area, def)
        state.position = { area: key, x: e.x, y: e.y }
      }
    }
  }
  // 名稱、地點、光線改了不用重新生成（僅在實際變動時寫入，避免無謂觸發 Vue Proxy set）
  const prevLighting = area.lighting
  const nextLighting = def.lighting ?? 'dark'
  if (area.name !== def.name) area.name = def.name
  if (area.location !== def.location) area.location = def.location
  if (area.lighting !== nextLighting) {
    area.lighting = nextLighting
    // 若地圖從漆黑更新為有光源照明且玩家正站在裡面，立即照亮腳下視野
    if (prevLighting === 'dark' && nextLighting !== 'dark' && state.position?.area === key) {
      reveal(area, state.position.x, state.position.y, sight(state, area))
    }
  }
  // 世界 Boss 專屬大圖：同步永久擊殺鎖定（永不再刷新）、跨日隨機補刷小怪與高機率冒險者
  const wb = worldBossByMap(id)
  if (wb) {
    const bossIdx = wb.at.y * area.width + wb.at.x
    const bossCell = area.cells[bossIdx]
    if (bossCell && !bossCell.done && isWorldBossDefeated(state, wb.id)) bossCell.done = true
    if (area.day !== state.time.day) {
      respawnWorldBossArea(state, area, def, true)
      area.day = state.time.day
    }
    ensureRandomAdventurerSquads(state, area, findKind(area, 'exit'))
    spawnWorldBossAdventurers(state, area)
  } else if (
    id !== DEPRIVED_KEEP_MAP_ID
    && id !== DEPRIVED_DUNGEON_MAP_ID
    && id !== DEPRIVED_CAVE_MAP_ID
    && !def.peaceful
    && area.cells.some((c) => !c.done && (c.kind === 'encounter' || c.kind === 'elite'))
  ) {
    ensureRandomAdventurerSquads(state, area, findKind(area, 'exit'))
  }
  // 灰石堡外幽暗洞窟：同步中央溪島支線 Boss 或擊敗後掉落的遇難冒險者寶箱，並確保出口任務點已投放
  if (id === DEPRIVED_CAVE_MAP_ID) {
    ensureCaveBossCell(state, area)
    if (hasFlag(state, 'deprived_leia_resolved') && !hasFlag(state, 'deprived_reached_rivervale')
      && !area.cells.some((c) => c.storyNode === 'deprived_prologue:cave_to_rivervale')) {
      withRng(state, (rng) => ensureStoryMarkers(state, area, rng))
    }
  }
  return area
}

/** 世界 Boss 專屬大圖的小怪刷新：普通小怪隨機補刷（永不刷新世界 Boss 與已開啟寶箱） */
export function respawnWorldBossArea(state: GameState, area: Area, def: SpecialMapDef, newDay: boolean) {
  const table = specialTable(def)
  const items = def.resource_items?.length ? def.resource_items : []
  const pos = state.position?.area === area.key ? state.position : null
  withRng(state, (rng) => {
    for (let i = 0; i < area.cells.length; i++) {
      const c = area.cells[i]!
      const x = i % area.width
      const y = Math.floor(i / area.width)
      if (pos && pos.x === x && pos.y === y) continue
      if (c.kind === 'encounter' && c.done && table.length) {
        if (newDay || rng.chance(0.7)) {
          c.done = false
          c.group = rng.pick(table)
          delete c.skirmish
        }
      } else if (newDay && c.kind === 'elite' && c.done && table.length && rng.chance(0.4)) {
        c.done = false
      } else if (newDay && c.kind === 'resource' && c.done && items.length) {
        c.done = false
        c.item = rng.pick(items)
      } else if (newDay && c.kind === 'trap' && c.done) {
        c.done = false
      }
    }
  })
}

/** 通道現在有沒有打開 */
export function connectionOpen(state: GameState, c: SpecialConnection): boolean {
  return condMet(state, c.requires)
}

type EndpointEntry = { x: number; y: number; link: { area: string; x: number; y: number }; c: SpecialConnection; own: boolean }
let endpointsCache: { rev: number; map: Map<string, EndpointEntry[]> } | undefined
const EMPTY_ENDPOINTS: EndpointEntry[] = []

/** 這個區域上的通道端點：自己的（特殊地圖的 at）與別張特殊地圖接過來的（to） */
export function endpointsIn(areaKey: string): EndpointEntry[] {
  const rev = contentRevision()
  if (endpointsCache?.rev !== rev) {
    const map = new Map<string, EndpointEntry[]>()
    const push = (k: string, e: EndpointEntry) => {
      let arr = map.get(k)
      if (!arr) map.set(k, arr = [])
      arr.push(e)
    }
    for (const def of Object.values(specialMaps)) {
      const selfKey = specialKey(def.id)
      for (const c of def.connections ?? []) {
        push(selfKey, { ...c.at, link: c.to, c, own: true })
        push(c.to.area, { x: c.to.x, y: c.to.y, link: { area: selfKey, ...c.at }, c, own: false })
      }
    }
    endpointsCache = { rev, map }
  }
  return endpointsCache.map.get(areaKey) ?? EMPTY_ENDPOINTS
}

/** 固定地圖這一格原本的種類（通道關起來時還原） */
function baseKind(def: SpecialMapDef | undefined, x: number, y: number): CellKind {
  const ch = def?.grid?.[y]?.[x]
  if (ch === undefined) return 'wall'
  return ({ ...specialMapLegend, ...(def?.legend ?? {}) }[ch] ?? 'wall') as CellKind
}

const sameLink = (cell: Cell | undefined, link: { area: string; x: number; y: number }) =>
  cell?.kind === 'link' && cell.link?.area === link.area && cell.link.x === link.x && cell.link.y === link.y

/** 城鎮區塊上可安全開啟特殊地圖通道的地形（城牆、水域與無功能空地；不覆蓋建築門、設施或既有傳送門） */
export const SETTLEMENT_LINKABLE_KINDS = new Set<string>([
  'wall', 'water', 'rampart', 'floor', 'grass', 'alley', 'path', 'road', 'square', 'plaza', 'sand', 'snow', 'tree', 'rock', 'bush', 'ruins', 'dock',
])

/**
 * 依旗標套上通道：打開的端點變成 link 格；關著的還原成原本的格子。
 * 城鎮區塊每次都重新組出來，只有城牆／水域／無功能空地會被打開；特殊地圖存在存檔裡，關起來時還原成地圖上畫的格子。
 */
export function overlayConnections(state: GameState, area: Area): Area {
  const special = area.kind === 'special' ? specialMaps[area.special ?? ''] : undefined
  for (const e of endpointsIn(area.key)) {
    if (e.x < 0 || e.y < 0 || e.x >= area.width || e.y >= area.height) continue
    const i = e.y * area.width + e.x
    const cell = area.cells[i]
    if (connectionOpen(state, e.c)) {
      if (sameLink(cell, e.link)) continue
      if (area.kind === 'settlement' && (!cell || !SETTLEMENT_LINKABLE_KINDS.has(cell.kind) || cell.doorKind)) continue
      area.cells[i] = { kind: 'link', link: { ...e.link } }
    } else if (sameLink(cell, e.link) && special) {
      area.cells[i] = { kind: baseKind(special, e.x, e.y) }
    }
  }
  return area
}

/** 特殊地圖被事件傳送進來時站的位置：入口、出口、第一格空地 */
export function entryOf(area: Area, def: SpecialMapDef): { x: number; y: number } {
  if (def.entry && def.entry.x < area.width && def.entry.y < area.height) return def.entry
  const exit = findKind(area, 'exit')
  if (exit) return exit
  const i = area.cells.findIndex((c) => c.kind === 'floor')
  return i >= 0 ? { x: i % area.width, y: Math.floor(i / area.width) } : { x: 0, y: 0 }
}

/** 走進一張特殊地圖：地點改成它的所屬地點，需要刷新的記下來 */
function arriveIn(state: GameState, def: SpecialMapDef) {
  state.location = def.location
  const sp = state.special!
  if (def.refresh && !sp.visited.includes(def.id)) sp.visited.push(def.id)
}

/** 離開這片特殊地圖（走出去、被傳送走）：需要刷新的地圖作廢 */
export function closeOut(state: GameState) {
  for (const id of state.special?.visited ?? []) delete state.areas?.[specialKey(id)]
  delete state.special
}

/** 走過通道換了區域（grid.ts 的 link 格）：進出特殊地圖時記下回程與地點 */
export function onAreaChange(state: GameState, from: Area, to: Area, at: { x: number; y: number }) {
  const inFrom = from.kind === 'special'
  const inTo = to.kind === 'special'
  if (!inFrom && inTo) state.special = { back: { area: from.key, x: at.x, y: at.y }, location: state.location, visited: [] }
  if (inTo) {
    state.special ??= { location: state.location, visited: [] }
    const def = specialMaps[to.special ?? '']!
    arriveIn(state, def)
    if (!inFrom && worldBossByMap(def.id)) {
      respawnWorldBossArea(state, to, def, to.day !== state.time.day)
      to.day = state.time.day
      ensureRandomAdventurerSquads(state, to, findKind(to, 'exit'))
      spawnWorldBossAdventurers(state, to)
    } else if (!inFrom && to.cells.some((c) => !c.done && (c.kind === 'encounter' || c.kind === 'elite'))) {
      ensureRandomAdventurerSquads(state, to, findKind(to, 'exit'))
    }
  } else if (inFrom) {
    closeOut(state)
    state.location = to.location
  }
}

/** 被傳送到特殊地圖（事件的結果）：站在那張地圖的入口 */
export function enterSpecial(state: GameState, id: string) {
  if (id === DEPRIVED_CAVE_MAP_ID && hasFlag(state, 'deprived_cave_sealed')) {
    throw new Error('灰石堡外幽暗洞窟的出口已經坍塌封死，無法再次進入')
  }
  const def = specialMaps[id]
  if (!def) throw new Error('沒有這個地方')
  if (state.side) leaveSide(state)
  if (!state.special) {
    const p = position(state)
    state.special = { back: { area: p.area, x: p.x, y: p.y }, location: state.location, visited: [] }
  }
  const area = specialArea(state, id)
  const pos = entryOf(area, def)
  arriveIn(state, def)
  placeAt(state, area, pos.x, pos.y)
}

/** 自訂內容拿掉的特殊地圖：存檔裡的地圖作廢；正站在裡面時送回現在的地點（讀檔時，以及自訂內容改變之後） */
export function pruneSpecialMaps(state: GameState) {
  for (const key of Object.keys(state.areas ?? {})) {
    if (key.startsWith('sm/') && !specialMaps[key.slice(3)]) delete state.areas![key]
  }
  if (state.special) state.special.visited = state.special.visited.filter((id) => !!specialMaps[id])
  const at = state.position?.area
  if (at?.startsWith('sm/') && !specialMaps[at.slice(3)]) {
    const back = state.special?.back
    const backOk = back && (!back.area.startsWith('sm/') || !!specialMaps[back.area.slice(3)])
    const location = state.special?.location
    delete state.special
    if (backOk) {
      state.location = location ?? state.location
      state.position = { ...back }
    } else enterLocation(state)
  }
}

/** 從出口離開：回到從外面進來前的位置；沒有時到所屬地點 */
export function leaveSpecial(state: GameState) {
  const def = specialMapOfKey(state.position?.area)
  const sp = state.special
  // 從特殊地圖裡的地標走進來的內部：回到那個地標格（還在外面那張特殊地圖裡）
  const inner = sp?.inner?.pop()
  if (sp && inner && specialMapOfKey(inner.area)) {
    if (!sp.inner!.length) delete sp.inner
    state.location = specialMapOfKey(inner.area)!.location
    state.position = { ...inner }
    return
  }
  closeOut(state)
  if (sp?.back) {
    state.location = sp.location
    state.position = { ...sp.back }
    return
  }
  state.location = def?.location ?? state.location
  enterLocation(state)
}

/** 在特殊地圖裡倒下：被送回所屬地點（旅途就此中斷） */
export function specialDefeat(state: GameState) {
  const def = specialMapOfKey(state.position?.area)
  closeOut(state)
  delete state.road
  delete state.roadEvent
  delete state.side
  if (def) state.location = def.location
  enterLocation(state)
}

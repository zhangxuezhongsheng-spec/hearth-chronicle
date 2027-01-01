// 貴族莊園核心引擎（ElondiaRPG Manor Engine）
//
// 設計原則：
// 1. 全大陸每一座非地下城聚落，城郊皆可對應一座概念性「領主／子爵莊園」，
//    區域鍵格式固定為 `manor/<cityId>/grounds`、`manor/<cityId>/hall_1f`、`manor/<cityId>/hall_2f`。
// 2. 購置門檻為該城所屬王國勢力的「子爵（viscount, tier ≥ 3）」及以上爵位；
//    若該城無王國封爵勢力，則取玩家全大陸最高爵位判定。
// 3. 晨光城「晨曦白石莊園（manor/dawnlight/*）」具備專屬高精度 2.5D 藍圖與世界座標互動點
//    （世界座標換算固定為 x = gx - 16, z = gy - 10），其餘聚落則沿用標準莊園格局動態套用。
// 4. 零循環依賴：僅引入 data.ts、nobility.ts、money.ts 與純型別（grid.ts / types.ts），
//    可供 grid.ts、世界地圖與 3D 場景安全引用。

import { geography, type Location, type LocationType } from './data'
import type { Area, Cell, CellKind } from './grid'
import { formatMoney } from './money'
import {
  NOBLE_TIER_MAP,
  factionLabelOf,
  highestPlayerNobility,
  nobleTierNumber,
  playerNobleRank,
  supportsNobilityFaction,
  type PlayerNobleRankId,
} from './nobility'
import type { GameState } from './types'

// ---- 常數與區域鍵工具 ----

export const MANOR_AREA_PREFIX = 'manor/'

export type ManorZone = 'grounds' | 'hall_1f' | 'hall_2f'

export const MANOR_ZONES: readonly ManorZone[] = ['grounds', 'hall_1f', 'hall_2f'] as const

const MANOR_ZONE_SET = new Set<string>(MANOR_ZONES)

/** 莊園 2.5D 世界座標原點（世界 x = gx - 16, z = gy - 10） */
export const MANOR_WORLD_ORIGIN = { gx: 16, gy: 10 } as const

/** 踏入莊園庭院時的預設落地格：立於門前鄉村大道中央，正面迎向太陽紋章大門 */
export const MANOR_ENTRY_POS = { x: 24, y: 32 } as const

/** 主宅一樓大廳預設入口格（正門內側地毯） */
export const MANOR_HALL_1F_ENTRY_POS = { x: 14, y: 16 } as const

/** 主宅二樓起居室預設入口格（西側旋轉樓梯口） */
export const MANOR_HALL_2F_ENTRY_POS = { x: 10, y: 6 } as const

/** 未來特殊封地任務線預留文案 */
export const MANOR_QUEST_HINT = '特殊封地任務線（規劃中，敬請期待）'

export function gridToManorWorld(gx: number, gy: number): { x: number; z: number } {
  return { x: gx - MANOR_WORLD_ORIGIN.gx, z: gy - MANOR_WORLD_ORIGIN.gy }
}

export function manorAreaKey(cityId: string, zone: ManorZone = 'grounds'): string {
  return `${MANOR_AREA_PREFIX}${cityId}/${zone}`
}

export function parseManorAreaKey(key?: string | null): { cityId: string; zone: ManorZone } | null {
  if (typeof key !== 'string' || !key.startsWith(MANOR_AREA_PREFIX)) return null
  const rest = key.slice(MANOR_AREA_PREFIX.length)
  const parts = rest.split('/')
  if (parts.length !== 2) return null
  const [cityId, zone] = parts
  if (!cityId || !zone || !MANOR_ZONE_SET.has(zone)) return null
  return { cityId, zone: zone as ManorZone }
}

export function isManorAreaKey(key?: string | null): boolean {
  return parseManorAreaKey(key) !== null
}

// ---- 莊園目錄與動態定義 ----

export interface ManorDef {
  cityId: string
  name: string
  title: string
  priceCc: number
  requiredRank: PlayerNobleRankId
  hasCustom3D: boolean
  subtitle: string
  worldOffset: { dpx: number; dpy: number }
}

export const MANOR_CATALOG: Record<string, ManorDef> = {
  dawnlight: {
    cityId: 'dawnlight',
    name: '晨光城・子爵莊園',
    title: '晨曦白石莊園',
    priceCc: 80000,
    requiredRank: 'viscount',
    hasCustom3D: true,
    subtitle: '坐落於晨光城外金麥丘陵間的貴族莊園，設有太陽紋章大門、三層噴泉中庭、樹籬花園、馬廄工坊、錦鯉池塘與雙層主宅。',
    worldOffset: { dpx: 26, dpy: 18 },
  },
}

function priceForLocationType(type: LocationType | string): number {
  switch (type) {
    case 'capital':
      return 80000
    case 'city':
    case 'port':
      return 55000
    case 'town':
      return 38000
    case 'fort':
    case 'fortress':
    case 'outpost':
    case 'village':
    default:
      return 30000
  }
}

function findSettlement(cityId: string): Location | undefined {
  const loc = geography.locations.find((l) => l.id === cityId)
  if (!loc || loc.type === 'dungeon') return undefined
  return loc
}

/** 取得指定聚落的莊園規格；地下城或未知地點回傳 null */
export function manorDefForCity(cityId: string): ManorDef | null {
  if (MANOR_CATALOG[cityId]) return MANOR_CATALOG[cityId]
  const loc = findSettlement(cityId)
  if (!loc) return null
  return {
    cityId: loc.id,
    name: `${loc.name}・子爵莊園`,
    title: `${loc.name}領主莊園`,
    priceCc: priceForLocationType(loc.type),
    requiredRank: 'viscount',
    hasCustom3D: loc.id === 'dawnlight',
    subtitle: `坐落於${loc.name}城郊的貴族封地莊園，附設中庭噴泉、花園與雙層石砌主宅，專供子爵及以上貴族置產立府。`,
    worldOffset: { dpx: 22, dpy: 16 },
  }
}

/** 列出全大陸所有可配置莊園的非地下城聚落規格 */
export function listManorDefs(): ManorDef[] {
  const list: ManorDef[] = []
  for (const loc of geography.locations) {
    if (loc.type === 'dungeon') continue
    const def = manorDefForCity(loc.id)
    if (def) list.push(def)
  }
  return list
}

// ---- 玩家持有莊園狀態（存檔持久化） ----

export type ManorAcquireMethod = 'purchase' | 'quest'

export interface OwnedManorRecord {
  cityId: string
  name: string
  acquiredVia: ManorAcquireMethod
  acquiredDay: number
  questId?: string
  gateOpen?: boolean
}

type GameStateWithManors = GameState & {
  manors?: Record<string, OwnedManorRecord>
}

function manorStore(state: GameState): Record<string, OwnedManorRecord> | undefined {
  return (state as GameStateWithManors).manors
}

function ensureManorStore(state: GameState): Record<string, OwnedManorRecord> {
  const host = state as GameStateWithManors
  if (!host.manors) host.manors = {}
  return host.manors
}

export function getOwnedManor(state: GameState, cityId: string): OwnedManorRecord | undefined {
  return manorStore(state)?.[cityId]
}

export function hasOwnedManor(state: GameState, cityId: string): boolean {
  return Boolean(getOwnedManor(state, cityId))
}

export function listOwnedManors(state: GameState): OwnedManorRecord[] {
  const store = manorStore(state)
  if (!store) return []
  return Object.values(store)
}

export function setManorGateOpen(state: GameState, cityId: string, open: boolean): boolean {
  const rec = getOwnedManor(state, cityId)
  if (!rec) return false
  rec.gateOpen = open
  return true
}

// ---- 解鎖條件、購置評估與任務授予 ----

export interface ManorPurchaseEvaluation {
  owned: boolean
  ownedRecord?: OwnedManorRecord
  def: ManorDef
  canBuy: boolean
  reason?: string
  currentRankLabel: string
  meetsRank: boolean
  priceCc: number
  hasEnoughMoney: boolean
  questAvailable: boolean
  questHint: string
}

export interface ManorPurchaseResult {
  ok: boolean
  error?: string
  record?: OwnedManorRecord
  message: string
}

function resolveEffectiveRank(state: GameState, cityId: string): {
  rank: PlayerNobleRankId | null
  factionId?: string
  factionName?: string
  usesFactionRank: boolean
} {
  const loc = findSettlement(cityId)
  const fid = loc?.faction ?? undefined
  if (supportsNobilityFaction(fid)) {
    return {
      rank: playerNobleRank(state, fid),
      factionId: fid,
      factionName: factionLabelOf(fid!),
      usesFactionRank: true,
    }
  }
  const highest = highestPlayerNobility(state)
  return {
    rank: highest?.rank ?? null,
    factionId: highest?.factionId,
    factionName: highest?.factionName,
    usesFactionRank: false,
  }
}

export function evaluateManorPurchase(state: GameState, cityId: string): ManorPurchaseEvaluation {
  const def = manorDefForCity(cityId)
  const rankInfo = resolveEffectiveRank(state, cityId)
  const currentRankLabel = rankInfo.rank ? NOBLE_TIER_MAP[rankInfo.rank].label : '平民'
  const requiredTier = nobleTierNumber(def?.requiredRank ?? 'viscount')
  const meetsRank = nobleTierNumber(rankInfo.rank) >= requiredTier

  if (!def) {
    const fallbackDef: ManorDef = {
      cityId,
      name: '未知地點・莊園',
      title: '未開放莊園',
      priceCc: 0,
      requiredRank: 'viscount',
      hasCustom3D: false,
      subtitle: '此地點不開放貴族莊園購置。',
      worldOffset: { dpx: 0, dpy: 0 },
    }
    return {
      owned: false,
      def: fallbackDef,
      canBuy: false,
      reason: '此地點無法購置貴族莊園。',
      currentRankLabel,
      meetsRank,
      priceCc: 0,
      hasEnoughMoney: false,
      questAvailable: false,
      questHint: MANOR_QUEST_HINT,
    }
  }

  const ownedRecord = getOwnedManor(state, cityId)
  const owned = Boolean(ownedRecord)
  const priceCc = def.priceCc
  const hasEnoughMoney = state.money_cc >= priceCc
  const canBuy = !owned && meetsRank && hasEnoughMoney

  let reason: string | undefined
  if (owned) {
    reason = `你已擁有【${ownedRecord!.name}】，無需重複購置。`
  } else if (!meetsRank) {
    const reqLabel = NOBLE_TIER_MAP[def.requiredRank].label
    reason = rankInfo.usesFactionRank && rankInfo.factionName
      ? `須擁有【${rankInfo.factionName}・${reqLabel}】及以上爵位方可購置莊園（目前為${currentRankLabel}）。`
      : `須擁有【${reqLabel}】及以上貴族爵位方可購置莊園（目前為${currentRankLabel}）。`
  } else if (!hasEnoughMoney) {
    reason = `資金不足，購置【${def.name}】需 ${formatMoney(priceCc)}（目前持有 ${formatMoney(state.money_cc)}）。`
  }

  return {
    owned,
    ...(ownedRecord ? { ownedRecord } : {}),
    def,
    canBuy,
    ...(reason ? { reason } : {}),
    currentRankLabel,
    meetsRank,
    priceCc,
    hasEnoughMoney,
    questAvailable: false,
    questHint: MANOR_QUEST_HINT,
  }
}

export function purchaseManor(state: GameState, cityId: string): ManorPurchaseResult {
  const def = manorDefForCity(cityId)
  if (!def) {
    const msg = '此地點無法購置貴族莊園。'
    return { ok: false, error: msg, message: msg }
  }

  const evaluation = evaluateManorPurchase(state, cityId)
  if (evaluation.owned) {
    const msg = evaluation.reason ?? `你已擁有【${def.name}】。`
    return { ok: false, error: msg, record: evaluation.ownedRecord, message: msg }
  }
  if (!evaluation.meetsRank || !evaluation.hasEnoughMoney || !evaluation.canBuy) {
    const msg = evaluation.reason ?? '尚未滿足購置莊園的條件。'
    return { ok: false, error: msg, message: msg }
  }

  state.money_cc -= evaluation.priceCc
  const record: OwnedManorRecord = {
    cityId,
    name: def.name,
    acquiredVia: 'purchase',
    acquiredDay: state.time.day,
    gateOpen: true,
  }
  ensureManorStore(state)[cityId] = record

  return {
    ok: true,
    record,
    message: `已斥資 ${formatMoney(evaluation.priceCc)} 正式購置【${def.name}】（${def.title}），莊園地契已登錄名錄！`,
  }
}

export function grantManorByQuest(state: GameState, cityId: string, questId: string): ManorPurchaseResult {
  const def = manorDefForCity(cityId)
  if (!def) {
    const msg = '此地點無法授予貴族莊園。'
    return { ok: false, error: msg, message: msg }
  }

  const existing = getOwnedManor(state, cityId)
  if (existing) {
    return {
      ok: true,
      record: existing,
      message: `你已擁有【${existing.name}】，此次封賞維持既有地契紀錄。`,
    }
  }

  const record: OwnedManorRecord = {
    cityId,
    name: def.name,
    acquiredVia: 'quest',
    acquiredDay: state.time.day,
    questId,
    gateOpen: true,
  }
  ensureManorStore(state)[cityId] = record

  return {
    ok: true,
    record,
    message: `因完成封地任務，你無償獲賜【${def.name}】（${def.title}）！`,
  }
}

// ---- 2.5D 莊園區域網格建構器（嚴格對齊晨光城莊園藍圖） ----

interface GridCanvas {
  width: number
  height: number
  cells: Cell[]
}

function createCanvas(width: number, height: number, fillKind: CellKind): GridCanvas {
  const cells: Cell[] = new Array(width * height)
  for (let i = 0; i < cells.length; i++) cells[i] = { kind: fillKind }
  return { width, height, cells }
}

function setCell(c: GridCanvas, gx: number, gy: number, cell: Cell): void {
  if (gx < 0 || gy < 0 || gx >= c.width || gy >= c.height) return
  c.cells[gy * c.width + gx] = cell
}

function fillRect(
  c: GridCanvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  kind: CellKind,
  extra?: Partial<Omit<Cell, 'kind'>>,
): void {
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      setCell(c, gx, gy, extra ? { kind, ...extra } : { kind })
    }
  }
}

function fillBuildingRect(
  c: GridCanvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  id: string,
  name: string,
  roof: NonNullable<Cell['bldg']>['roof'],
): void {
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      const isTop = gy === y0
      const isBottom = gy === y1
      const isLeft = gx === x0
      const isRight = gx === x1
      let part: NonNullable<Cell['bldg']>['part']
      if (isBottom) {
        part = isLeft ? 'wall_l' : isRight ? 'wall_r' : 'wall_c'
      } else if (isTop) {
        part = isLeft ? 'roof_tl' : isRight ? 'roof_tr' : 'roof_t'
      } else {
        part = isLeft ? 'roof_l' : isRight ? 'roof_r' : 'roof_c'
      }
      setCell(c, gx, gy, {
        kind: 'bldg',
        name,
        bldg: { id, name, roof, part },
      })
    }
  }
}

function areaTitle(cityId: string, zone: ManorZone): string {
  const def = manorDefForCity(cityId)
  const loc = findSettlement(cityId)
  const cityLabel = loc?.name ?? cityId
  if (zone === 'grounds') {
    return def?.name ?? `${cityLabel}・子爵莊園`
  }
  if (zone === 'hall_1f') {
    return `${cityLabel}莊園・主宅一樓大廳`
  }
  return `${cityLabel}莊園・主宅二樓起居室`
}

function buildManorGrounds(cityId: string): Area {
  const width = 48
  const height = 38
  const c = createCanvas(width, height, 'grass')

  // 1. 外圍樹籬／莊園圍牆（gy = 0..1 北界、gx = 0..1 / 46..47 東西牆至 gy = 27、南牆 gy = 27）
  fillRect(c, 0, 0, 47, 0, 'tree')
  fillRect(c, 0, 1, 47, 1, 'rampart')
  fillRect(c, 0, 2, 0, 27, 'tree')
  fillRect(c, 1, 2, 1, 27, 'rampart')
  fillRect(c, 47, 2, 47, 27, 'tree')
  fillRect(c, 46, 2, 46, 27, 'rampart')

  // 南側莊園圍牆：保留正中太陽紋章大門開口 gx = 22..26, gy = 27 可通行
  fillRect(c, 2, 27, 21, 27, 'rampart')
  fillRect(c, 27, 27, 45, 27, 'rampart')
  fillRect(c, 22, 27, 26, 27, 'plaza')
  setCell(c, 24, 27, { kind: 'plaza', name: '太陽紋章大門' })

  // 2. 莊園門外（gy = 28..37）：鄉村石磚大道、南北迎賓路、金麥農田與停泊馬車
  // 東西向鄉村大道（gy = 31..33）
  fillRect(c, 0, 31, 47, 33, 'road')
  // 南北迎賓大道（gx = 22..26, gy = 28..36）
  fillRect(c, 22, 28, 26, 36, 'road')

  // 東西外圍金麥農田與樹籬（gy = 28..30 與 gy = 34..36）
  fillRect(c, 0, 28, 1, 30, 'tree')
  fillRect(c, 46, 28, 47, 30, 'tree')
  fillRect(c, 0, 34, 1, 37, 'tree')
  fillRect(c, 46, 34, 47, 37, 'tree')

  // 北側外圍金麥田
  fillRect(c, 4, 28, 18, 29, 'yard')
  fillRect(c, 4, 30, 18, 30, 'fence')
  fillRect(c, 30, 28, 43, 29, 'yard')
  fillRect(c, 34, 30, 43, 30, 'fence')

  // 南側外圍金麥田與林帶
  fillRect(c, 4, 34, 19, 36, 'yard')
  fillRect(c, 29, 34, 43, 36, 'yard')
  fillRect(c, 2, 37, 21, 37, 'tree')
  fillRect(c, 27, 37, 45, 37, 'tree')

  // 停泊於大道北側的貴族馬車（gx = 29..32, gy = 31..32 不可通行；下方 gy = 33 保持暢通）
  fillRect(c, 29, 31, 32, 32, 'cart', { name: '停泊中的貴族馬車' })

  // 三向返回世界地圖出口
  setCell(c, 24, 35, { kind: 'exit', name: '離開莊園・返回世界地圖' })
  setCell(c, 2, 32, { kind: 'exit', name: '離開莊園・返回世界地圖' })
  setCell(c, 45, 32, { kind: 'exit', name: '離開莊園・返回世界地圖' })

  // 3. 主宅建築本體（gx = 14..34, gy = 2..10）與正面大理石台階前廊（gx = 21..27, gy = 11..13）
  fillBuildingRect(c, 14, 2, 34, 10, 'manor_villa', '晨曦白石主宅', 'blue')
  fillRect(c, 21, 11, 27, 13, 'plaza')
  setCell(c, 20, 11, { kind: 'plant', name: '白石花甕' })
  setCell(c, 28, 11, { kind: 'plant', name: '白石花甕' })
  setCell(c, 24, 11, {
    kind: 'link',
    dir: 'in',
    link: { area: manorAreaKey(cityId, 'hall_1f'), x: MANOR_HALL_1F_ENTRY_POS.x, y: MANOR_HALL_1F_ENTRY_POS.y },
    name: '莊園主宅正門（進入室內）',
  })

  // 4. 中央三層噴泉中庭廣場（gx = 17..31, gy = 14..26）
  fillRect(c, 17, 14, 31, 26, 'plaza')
  fillRect(c, 23, 19, 25, 21, 'fountain', { name: '三層大理石噴泉' })

  // 5. 西翼花園（gx = 2..16, gy = 4..26）
  // 東西向與南北向花園步道，銜接中央廣場、玫瑰拱門、白石涼亭、藥草圃、果園與樹籬迷宮
  fillRect(c, 2, 16, 16, 17, 'trail')
  fillRect(c, 6, 8, 7, 16, 'trail')
  fillRect(c, 14, 12, 16, 17, 'trail')
  // 廣場西側玫瑰拱門入口（(16, 20) 暢通）
  fillRect(c, 15, 19, 16, 21, 'plaza')
  setCell(c, 16, 18, { kind: 'bush', name: '玫瑰拱門北柱' })
  setCell(c, 16, 22, { kind: 'bush', name: '玫瑰拱門南柱' })
  setCell(c, 16, 20, { kind: 'plaza', name: '玫瑰花拱門' })

  // 樹籬迷宮（gx = 7..15, gy = 18..25）：外框灌木＋內部蜿蜒小徑，東／北／西三口貫通
  const mazeRows = [
    '####.####', // gy = 18: (11,18) 北口
    '#.......#', // gy = 19: gx = 8..14 貫通
    '#.#.###..', // gy = 20: (15,20) 東口接玫瑰拱門
    '..#.....#', // gy = 21: (7,21) 西口接西側藥草畦
    '#.#.###.#', // gy = 22
    '#...#...#', // gy = 23
    '###...#.#', // gy = 24
    '#########', // gy = 25
  ]
  for (let row = 0; row < mazeRows.length; row++) {
    const line = mazeRows[row]!
    for (let col = 0; col < line.length; col++) {
      const gx = 7 + col
      const gy = 18 + row
      setCell(c, gx, gy, { kind: line[col] === '#' ? 'bush' : 'trail' })
    }
  }

  // 白石花園涼亭（gx = 4..8, gy = 11..15）：僅四角石柱為 fence 阻擋，內部全為可通行廣場
  fillRect(c, 4, 11, 8, 15, 'plaza')
  setCell(c, 4, 11, { kind: 'fence', name: '涼亭石柱' })
  setCell(c, 8, 11, { kind: 'fence', name: '涼亭石柱' })
  setCell(c, 4, 15, { kind: 'fence', name: '涼亭石柱' })
  setCell(c, 8, 15, { kind: 'fence', name: '涼亭石柱' })
  setCell(c, 6, 13, { kind: 'plaza', name: '白石花園涼亭' })

  // 藥草／香草苗圃（gx = 9..13, gy = 10..15 與 gx = 3..6, gy = 18..24，花床與過道交錯）
  for (let gy = 10; gy <= 15; gy++) {
    fillRect(c, 9, gy, 13, gy, gy % 2 === 0 ? 'yard' : 'trail')
  }
  for (let gy = 18; gy <= 24; gy++) {
    fillRect(c, 3, gy, 6, gy, gy % 2 === 0 ? 'yard' : 'trail')
  }

  // 西北果園（gx = 3..12, gy = 4..9）：疏朗果樹與可通行草徑
  const orchardTrees: [number, number][] = [
    [4, 4], [7, 4], [10, 4],
    [3, 7], [6, 7], [9, 7], [12, 7],
  ]
  for (const [tx, ty] of orchardTrees) {
    setCell(c, tx, ty, { kind: 'tree', name: '莊園果樹' })
  }

  // 6. 東翼馬廄、鍛造工坊與錦鯉池塘（gx = 32..45, gy = 4..26）
  // 東翼聯外步道
  fillRect(c, 32, 11, 35, 19, 'trail')
  // 馬廄前院（gy = 11..13，(40, 11) 可直接站立互動）
  fillRect(c, 35, 11, 44, 13, 'plaza')
  setCell(c, 40, 11, { kind: 'plaza', name: '莊園馬廄前院' })
  // 馬廄主體（gx = 38..44, gy = 6..10，不可通行連體建築）
  fillBuildingRect(c, 38, 6, 44, 10, 'manor_stable', '莊園馬廄', 'brown')
  // 馬廄北側遮蔭綠樹
  for (const [tx, ty] of [[35, 4], [38, 4], [43, 4]] as const) {
    setCell(c, tx, ty, { kind: 'tree', name: '庭院橡樹' })
  }

  // 鍛造工坊前院（gx = 36..39, gy = 14..18，(38, 16) 可直接站立互動）
  fillRect(c, 36, 14, 39, 18, 'plaza')
  setCell(c, 38, 16, { kind: 'plaza', name: '莊園鍛造工坊前院' })
  // 開放式鍛造工坊建築（gx = 40..44, gy = 14..17，不可通行連體建築）
  fillBuildingRect(c, 40, 14, 44, 17, 'manor_forge', '莊園鍛造工坊', 'slate')

  // 錦鯉池塘（gx = 33..44, gy = 20..25）與南北貫通拱形木橋（gx = 37..39, gy = 20..25）
  fillRect(c, 37, 19, 39, 19, 'trail')
  fillRect(c, 33, 20, 44, 25, 'water', { name: '錦鯉池塘' })
  fillRect(c, 37, 20, 39, 25, 'bridge', { name: '錦鯉池拱橋' })
  // 拱橋南端步道銜接回中央廣場
  fillRect(c, 32, 26, 44, 26, 'trail')

  return {
    key: manorAreaKey(cityId, 'grounds'),
    location: cityId,
    name: areaTitle(cityId, 'grounds'),
    kind: 'home',
    indoor: false,
    homeFloor: 'ground',
    width,
    height,
    cells: c.cells,
  }
}

function buildManorHall1F(cityId: string): Area {
  const width = 29
  const height = 19
  const c = createCanvas(width, height, 'floor')

  // 外牆（gx = 0, 28; gy = 0, 18）
  fillRect(c, 0, 0, width - 1, 0, 'wall')
  fillRect(c, 0, height - 1, width - 1, height - 1, 'wall')
  fillRect(c, 0, 0, 0, height - 1, 'wall')
  fillRect(c, width - 1, 0, width - 1, height - 1, 'wall')

  // 中央緋金大地毯（gx = 12..16, gy = 4..16）
  fillRect(c, 12, 4, 16, 16, 'carpet')

  // 北牆大理石壁爐（gx = 13..15, gy = 1）
  fillRect(c, 13, 1, 15, 1, 'fireplace', { name: '大理石大壁爐' })

  // 雙側旋轉樓梯（gx = 9..10, gy = 2..4 與 gx = 18..19, gy = 2..4 為樓梯背景牆體，(10,5) 與 (18,5) 為可通行上樓通道）
  fillRect(c, 9, 2, 10, 4, 'wall', { name: '西側旋轉樓梯扶手' })
  fillRect(c, 18, 2, 19, 4, 'wall', { name: '東側旋轉樓梯扶手' })
  setCell(c, 10, 5, {
    kind: 'link',
    dir: 'up',
    link: { area: manorAreaKey(cityId, 'hall_2f'), x: 10, y: 6 },
    name: '西側旋轉樓梯（往二樓）',
  })
  setCell(c, 18, 5, {
    kind: 'link',
    dir: 'up',
    link: { area: manorAreaKey(cityId, 'hall_2f'), x: 18, y: 6 },
    name: '東側旋轉樓梯（往二樓）',
  })

  // 東側宴會廳：橡木長桌、藏書架、餐邊櫃
  fillRect(c, 21, 10, 25, 11, 'table', { name: '橡木宴會長桌' })
  fillRect(c, 27, 3, 27, 14, 'shelf', { name: '古典藏書架' })
  fillRect(c, 21, 1, 26, 1, 'shelf', { name: '珍藏酒櫃書架' })
  fillRect(c, 22, 16, 24, 16, 'counter', { name: '橡木餐邊櫃' })

  // 西側會客室與書房：沙發茶几、書桌、儲物箱、盆栽
  fillRect(c, 5, 11, 7, 11, 'table', { name: '會客茶几' })
  fillRect(c, 3, 4, 4, 4, 'table', { name: '領主書桌' })
  setCell(c, 2, 14, { kind: 'crate', name: '莊園儲物箱' })
  for (const [px, py] of [[2, 2], [26, 2], [11, 16], [17, 16]] as const) {
    setCell(c, px, py, { kind: 'plant', name: '大廳觀葉盆栽' })
  }

  // 主宅南大門（返回庭院）
  const exitLink = { area: manorAreaKey(cityId, 'grounds'), x: 24, y: 12 }
  for (const gx of [13, 14, 15] as const) {
    setCell(c, gx, 17, {
      kind: 'link',
      dir: 'out',
      link: { ...exitLink },
      name: '主宅大門（返回庭院）',
    })
  }

  return {
    key: manorAreaKey(cityId, 'hall_1f'),
    location: cityId,
    name: areaTitle(cityId, 'hall_1f'),
    kind: 'home',
    indoor: true,
    homeFloor: 'ground',
    width,
    height,
    cells: c.cells,
  }
}

function buildManorHall2F(cityId: string): Area {
  const width = 29
  const height = 19
  const c = createCanvas(width, height, 'floor')

  // 外牆（gx = 0, 28; gy = 0, 18）
  fillRect(c, 0, 0, width - 1, 0, 'wall')
  fillRect(c, 0, height - 1, width - 1, height - 1, 'wall')
  fillRect(c, 0, 0, 0, height - 1, 'wall')
  fillRect(c, width - 1, 0, width - 1, height - 1, 'wall')

  // 內部分隔牆：gx = 8 分隔西側主臥套房（gx = 1..7）與中央藝廊（gx = 9..19）；
  // gx = 20 分隔中央藝廊與東側貴賓廂房（gx = 21..27）；均保留 gy = 8..11 寬敞門洞！
  fillRect(c, 8, 1, 8, 7, 'wall')
  fillRect(c, 8, 12, 8, 17, 'wall')
  fillRect(c, 20, 1, 20, 7, 'wall')
  fillRect(c, 20, 12, 20, 17, 'wall')

  // 中央藝廊（gx = 9..19）：緋金長地毯、雙側下樓旋轉樓梯、觀葉盆栽
  fillRect(c, 12, 3, 16, 15, 'carpet')
  fillRect(c, 9, 2, 10, 4, 'wall', { name: '西側旋轉樓梯扶手' })
  fillRect(c, 18, 2, 19, 4, 'wall', { name: '東側旋轉樓梯扶手' })
  setCell(c, 10, 5, {
    kind: 'link',
    dir: 'down',
    link: { area: manorAreaKey(cityId, 'hall_1f'), x: 10, y: 6 },
    name: '西側旋轉樓梯（往一樓）',
  })
  setCell(c, 18, 5, {
    kind: 'link',
    dir: 'down',
    link: { area: manorAreaKey(cityId, 'hall_1f'), x: 18, y: 6 },
    name: '東側旋轉樓梯（往一樓）',
  })
  setCell(c, 11, 16, { kind: 'plant', name: '藝廊盆栽' })
  setCell(c, 17, 16, { kind: 'plant', name: '藝廊盆栽' })

  // 西側主臥套房（gx = 1..7）：四柱帷幔大床、床頭櫃、衣櫥、書桌、地毯
  fillRect(c, 3, 4, 5, 5, 'bed', { name: '子爵四柱帷幔大床' })
  setCell(c, 2, 4, { kind: 'nightstand', name: '胡桃木床頭櫃' })
  setCell(c, 6, 4, { kind: 'nightstand', name: '胡桃木床頭櫃' })
  fillRect(c, 1, 11, 1, 13, 'shelf', { name: '雕花衣櫥' })
  fillRect(c, 3, 15, 4, 15, 'table', { name: '主臥書桌' })
  fillRect(c, 3, 6, 5, 8, 'carpet')

  // 東側貴賓廂房（gx = 21..27）：兩張貴賓木床、書架、圓茶几
  fillRect(c, 24, 4, 25, 5, 'bed', { name: '貴賓木床（北）' })
  fillRect(c, 24, 13, 25, 14, 'bed', { name: '貴賓木床（南）' })
  fillRect(c, 27, 7, 27, 10, 'shelf', { name: '客房書架' })
  setCell(c, 22, 9, { kind: 'table', name: '圓形茶几' })

  return {
    key: manorAreaKey(cityId, 'hall_2f'),
    location: cityId,
    name: areaTitle(cityId, 'hall_2f'),
    kind: 'home',
    indoor: true,
    homeFloor: 'upper',
    width,
    height,
    cells: c.cells,
  }
}

/** 依區域鍵動態建構莊園 2.5D 區域（`manor/<cityId>/grounds | hall_1f | hall_2f`） */
export function manorArea(key: string): Area | undefined {
  const parsed = parseManorAreaKey(key)
  if (!parsed) return undefined
  if (!manorDefForCity(parsed.cityId)) return undefined
  switch (parsed.zone) {
    case 'grounds':
      return buildManorGrounds(parsed.cityId)
    case 'hall_1f':
      return buildManorHall1F(parsed.cityId)
    case 'hall_2f':
      return buildManorHall2F(parsed.cityId)
  }
}

// ---- 3D／2.5D 可互動地標清冊（世界座標 x = gx - 16, z = gy - 10） ----

export type ManorActionKind =
  | 'gate'
  | 'enter_villa'
  | 'exit_villa'
  | 'stairs_up'
  | 'stairs_down'
  | 'fountain'
  | 'pergola'
  | 'stables'
  | 'forge'
  | 'koi_bridge'
  | 'exit_world'
  | 'fireplace'
  | 'banquet_table'
  | 'master_bed'
  | 'guest_bed'
  | 'storage'

export interface ManorSite {
  x: number
  z: number
  gx: number
  gy: number
  kind: CellKind
  name: string
  hint: string
  interactable: true
  manorAction: ManorActionKind
  targetArea?: string
  targetPos?: { x: number; y: number }
}

function makeSite(
  gx: number,
  gy: number,
  kind: CellKind,
  name: string,
  hint: string,
  manorAction: ManorActionKind,
  target?: { area: string; x: number; y: number },
): ManorSite {
  const { x, z } = gridToManorWorld(gx, gy)
  return {
    x,
    z,
    gx,
    gy,
    kind,
    name,
    hint,
    interactable: true,
    manorAction,
    ...(target ? { targetArea: target.area, targetPos: { x: target.x, y: target.y } } : {}),
  }
}

export function manorSitesForArea(key: string): ManorSite[] {
  const parsed = parseManorAreaKey(key)
  if (!parsed || !manorDefForCity(parsed.cityId)) return []
  const { cityId, zone } = parsed

  if (zone === 'grounds') {
    return [
      makeSite(24, 27, 'gate', '太陽紋章大門', '啟閉莊園鍛鐵大門，檢視訪客與門禁。', 'gate'),
      makeSite(
        24,
        11,
        'link',
        '莊園主宅正門',
        '推開胡桃木雙開大門，步入主宅一樓大廳。',
        'enter_villa',
        { area: manorAreaKey(cityId, 'hall_1f'), x: MANOR_HALL_1F_ENTRY_POS.x, y: MANOR_HALL_1F_ENTRY_POS.y },
      ),
      makeSite(24, 21, 'fountain', '三層大理石噴泉', '在日輪噴泉旁小憩，洗去旅途風塵。', 'fountain'),
      makeSite(6, 13, 'plaza', '白石花園涼亭', '於藤蔓涼亭中品茶賞景，放鬆心神。', 'pergola'),
      makeSite(40, 11, 'stable', '莊園馬廄', '照料坐騎與整備遠行馬車。', 'stables'),
      makeSite(38, 16, 'smithy', '莊園鍛造工坊', '使用私家鍛爐修整武器與打造裝備。', 'forge'),
      makeSite(38, 22, 'bridge', '錦鯉池拱橋', '佇立拱橋觀賞紅白錦鯉悠游。', 'koi_bridge'),
      makeSite(24, 35, 'exit', '莊園大道出口', '離開莊園領地，返回埃隆迪亞世界地圖。', 'exit_world'),
      makeSite(2, 32, 'exit', '西側鄉道出口', '沿西側麥田鄉道離開莊園。', 'exit_world'),
      makeSite(45, 32, 'exit', '東側鄉道出口', '沿東側麥田鄉道離開莊園。', 'exit_world'),
    ]
  }

  if (zone === 'hall_1f') {
    return [
      makeSite(
        14,
        17,
        'link',
        '主宅大門（返回庭院）',
        '走出主宅正門，回到噴泉中庭廣場。',
        'exit_villa',
        { area: manorAreaKey(cityId, 'grounds'), x: 24, y: 12 },
      ),
      makeSite(14, 1, 'fireplace', '大理石壁爐', '在熊熊壁爐前取暖歇息，與夥伴閒話家常。', 'fireplace'),
      makeSite(23, 10, 'table', '橡木宴會長桌', '設宴款待隊友與賓客，享用莊園佳餚。', 'banquet_table'),
      makeSite(
        10,
        5,
        'link',
        '西側旋轉樓梯（往二樓）',
        '沿白石旋轉階梯登上二樓起居室。',
        'stairs_up',
        { area: manorAreaKey(cityId, 'hall_2f'), x: 10, y: 6 },
      ),
      makeSite(
        18,
        5,
        'link',
        '東側旋轉樓梯（往二樓）',
        '沿東側旋轉階梯登上二樓貴賓廂房。',
        'stairs_up',
        { area: manorAreaKey(cityId, 'hall_2f'), x: 18, y: 6 },
      ),
      makeSite(2, 14, 'crate', '莊園儲物箱', '存取莊園庫存物資、裝備與珍藏品。', 'storage'),
    ]
  }

  // hall_2f
  return [
    makeSite(4, 4, 'bed', '子爵四柱帷幔大床', '於主臥四柱大床安眠長休，恢復最佳狀態。', 'master_bed'),
    makeSite(24, 4, 'bed', '貴賓木床（北）', '檢視或安排夥伴下榻北側貴賓廂房。', 'guest_bed'),
    makeSite(24, 13, 'bed', '貴賓木床（南）', '檢視或安排夥伴下榻南側貴賓廂房。', 'guest_bed'),
    makeSite(
      10,
      5,
      'link',
      '西側旋轉樓梯（往一樓）',
      '沿西側旋轉階梯下至一樓大廳。',
      'stairs_down',
      { area: manorAreaKey(cityId, 'hall_1f'), x: 10, y: 6 },
    ),
    makeSite(
      18,
      5,
      'link',
      '東側旋轉樓梯（往一樓）',
      '沿東側旋轉階梯下至一樓大廳。',
      'stairs_down',
      { area: manorAreaKey(cityId, 'hall_1f'), x: 18, y: 6 },
    ),
  ]
}

// ---- 進入莊園狀態切換 ----

function defaultEntryPosForZone(zone: ManorZone): { x: number; y: number } {
  switch (zone) {
    case 'grounds':
      return { x: MANOR_ENTRY_POS.x, y: MANOR_ENTRY_POS.y }
    case 'hall_1f':
      return { x: MANOR_HALL_1F_ENTRY_POS.x, y: MANOR_HALL_1F_ENTRY_POS.y }
    case 'hall_2f':
      return { x: MANOR_HALL_2F_ENTRY_POS.x, y: MANOR_HALL_2F_ENTRY_POS.y }
  }
}

/** 預覽指定聚落的莊園區域（唯讀檢視，不更動 state.location、旅途／戰鬥狀態或玩家座標） */
export function previewManorArea(state: GameState, cityId: string, zone: ManorZone = 'grounds'): Area {
  return enterManorArea(state, cityId, zone, { preview: true })
}

/** 進入指定聚落的莊園區域：更新所在聚落、清除旅途／地下城／殘留戰鬥狀態並將主角置於入口格；preview=true 時僅唯讀建構區域而不改動 state.location */
export function enterManorArea(
  state: GameState,
  cityId: string,
  zone: ManorZone = 'grounds',
  opts?: { preview?: boolean },
): Area {
  const loc = findSettlement(cityId)
  if (!loc) {
    throw new Error(`無法進入莊園：找不到非地下城聚落「${cityId}」`)
  }
  const key = manorAreaKey(cityId, zone)
  const area = manorArea(key)
  if (!area) {
    throw new Error(`無法建構莊園區域：${key}`)
  }

  // 唯讀預覽未購置莊園：不更動 state.location／旅途／戰鬥狀態，避免跨大陸免費瞬移
  if (opts?.preview) {
    return area
  }

  state.location = loc.id
  delete state.road
  delete state.roadEvent
  delete state.expedition
  delete state.combat
  delete state.retreating
  delete state.side
  delete state.special

  // 緩存三層莊園區域至 state.areas，確保門／樓梯通道與 currentArea() 立即無縫銜接
  state.areas ??= {}
  for (const z of MANOR_ZONES) {
    const zKey = manorAreaKey(cityId, z)
    if (z === zone) {
      state.areas[zKey] = area
    } else if (!state.areas[zKey]) {
      const built = manorArea(zKey)
      if (built) state.areas[zKey] = built
    }
  }

  const entry = defaultEntryPosForZone(zone)
  state.position = { area: area.key, x: entry.x, y: entry.y }
  return area
}

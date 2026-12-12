// 統一只讀城市功能性建築／關鍵設施查找與同城跨區自動尋路引擎。
// - 支援聚落所有室外街區與室內建築（自動去重、繁簡與別名搜尋）。
// - 內建同城多區塊／室內外 BFS 路線規劃，點選「自動尋路」後可連續平滑步行跨門抵達目標建築。
// - 非聚落（野外／地下城／特殊地圖／營地）也會列出目前區域已揭露的關鍵點（出口、樓梯、安全房、商人、床鋪、地標）。

import {
  COSTUME_SHOPS,
  isSettlement,
  landmarkDef,
  locationById,
  shopRules,
  specialMaps,
  townQuestTemplates,
  type ShopType,
} from './data'
import {
  blocksFor,
  CELL_ICON,
  cellName,
  currentArea,
  effectiveKind,
  getArea,
  inSettlementArea,
  isRevealed,
  landmarkHidden,
  position,
  questRunnableHere,
  settlementKey,
  townPestTargetAreaKey,
  walkable,
  type Area,
  type Cell,
  type CellKind,
} from './grid'
import { canTurnIn } from './materialQuests'
import { homeById } from './homes'
import { toSimplifiedText } from './script'
import { zoneEntryBlock } from './security'
import { shopTitle, type NamedShop } from './shopNames'
import type { GameState, Quest } from './types'

export type BuildingCategory = 'all' | 'service' | 'shop' | 'landmark'

export interface BuildingRouteStep {
  areaKey: string
  areaName: string
  x: number
  y: number
  /** 到達此格後是否自動觸發 crossLink() 跨門／換區 */
  crossAfter: boolean
}

export interface BuildingLocatorEntry {
  id: string
  name: string
  subtitle: string
  kind: CellKind
  category: Exclude<BuildingCategory, 'all'>
  icon: string
  areaKey: string
  areaName: string
  coords: { x: number; y: number }
  inCurrentArea: boolean
  /** 從目前所在區塊到目標建築的跨區步驟（同區時僅 1 步；無可用路徑時為空陣列） */
  route: BuildingRouteStep[]
  /** 路徑上若被衛兵／區域權限阻擋的原因 */
  blockedReason?: string
  /** 估算距離（供排序與顯示：同區為曼哈頓格數，跨區加權） */
  dist: number
  whereText: string
}

export interface BuildingLocatorResult {
  total: number
  items: BuildingLocatorEntry[]
}

const SERVICE_KINDS = new Set<string>([
  'inn',
  'guild',
  'tavern',
  'temple',
  'brothel',
  'gate',
  'bathhouse',
  'bank',
  'stable',
])

const SHOP_KINDS = new Set<string>([
  'shop',
  'smithy',
  'tailor',
  'jeweler',
  'magic',
  'informant',
  'tattoo',
  'carver',
  'adult_shop',
  ...COSTUME_SHOPS,
  'apothecary',
  'bakery',
  'butcher',
  'cobbler',
  'stall',
])

const FIELD_KINDS = new Set<string>([
  'safe',
  'exit',
  'stairs_down',
  'stairs_up',
  'merchant',
  'bed',
])

const SHOP_NAME_MAP: Partial<Record<string, NamedShop>> = {
  inn: 'inn',
  tavern: 'tavern',
  shop: 'general',
  temple: 'temple',
  smithy: 'smithy',
  tailor: 'tailor',
  jeweler: 'jeweler',
  magic: 'magic',
  informant: 'informant',
  adult_shop: 'adult_shop',
  ...Object.fromEntries(COSTUME_SHOPS.map((k) => [k, k as NamedShop])),
}

const KIND_ROLE_DESC: Partial<Record<string, string>> = {
  inn: '住宿・長休',
  guild: '委託・冒險公會',
  tavern: '酒食・招募・打聽',
  temple: '祈禱・治療・淨化',
  brothel: '娛樂・休閒場所',
  gate: '出城・近郊・遠行',
  bathhouse: '沐浴・放鬆休整',
  bank: '錢莊・金幣存取',
  stable: '馬廄・旅途整備',
  shop: '日用雜貨・補給',
  smithy: '武器防具・鍛造',
  tailor: '服裝防具・裁縫',
  jeweler: '飾品寶石・珠寶',
  magic: '卷軸法器・魔法店',
  informant: '線索・黑市情報',
  tattoo: '紋身・刺青店',
  carver: '契約刻印・刻印師',
  adult_shop: '特殊道具・用品店',
  apothecary: '藥草・治療藥劑',
  bakery: '烘焙・乾糧點心',
  butcher: '肉品・生鮮食材',
  cobbler: '靴履・鞋匠鋪',
  stall: '市集攤位',
  lot: '待售空地・購房',
  manor: '宅邸入口',
  safe: '安全休整點',
  exit: '離開此區域',
  stairs_down: '前往更深層',
  stairs_up: '返回上一層',
  merchant: '行商交易',
  bed: '入睡進入新的一天',
}

/** 常用口語別名（繁簡皆透過 norm() 比對，方便玩家按用途搜建築） */
const KIND_ALIASES: Partial<Record<string, string>> = {
  inn: '睡觉 休息 住宿 旅馆 客栈 客房 长休',
  guild: '任务 委托 赏金 升阶 工会 冒险者',
  tavern: '喝酒 吃饭 招募 雇佣 佣兵 打听 消息 酒保',
  temple: '治疗 教堂 祈祷 祝福 复活 净化 牧师 神父',
  brothel: '按摩 放松 妓院 青楼 娱乐',
  gate: '出城 离开 郊外 近郊 旅行 大地图 城外 门口',
  bathhouse: '洗澡 泡澡 温泉 浴场 澡堂',
  bank: '银行 存钱 取钱 钱庄 铸币',
  stable: '马厩 骑马 驿站 马匹',
  shop: '杂货 商店 买东西 补给 道具 卖东西 药水',
  smithy: '打铁 铁匠 武器 护甲 锻造 打造 装备 强化',
  tailor: '衣服 裁缝 服装 换装 布甲 轻甲',
  jeweler: '首饰 戒指 项链 宝石 珠宝',
  magic: '魔法 卷轴 法杖 法术 奥术 药水 魔导',
  informant: '情报 线索 打探 地下 黑市 秘密',
  tattoo: '纹身 刺青',
  carver: '刻印 奴印 印记',
  adult_shop: '成人 拘束 情趣',
  apothecary: '买药 药店 药剂 草药 炼金 治疗',
  bakery: '面包 食物 干粮 买吃的',
  butcher: '肉铺 买肉 食材',
  cobbler: '买鞋 鞋匠 靴子',
  stall: '摊位 集市 市场',
  lot: '买房 地产 空地 房子',
  safe: '营火 休息 存盘 安全',
  exit: '出口 出去 离开 返回',
  stairs_down: '下楼 下一层 深入',
  stairs_up: '上楼 上一层 返回',
  merchant: '商人 买卖 交易',
  bed: '睡觉 过夜 休息 床',
}

const CATEGORY_ORDER: Record<Exclude<BuildingCategory, 'all'>, number> = {
  service: 0,
  shop: 1,
  landmark: 2,
}

const normCache = new Map<string, string>()
function norm(text: string): string {
  if (!text) return ''
  if (text.length > 200) return toSimplifiedText(text).toLowerCase()
  let v = normCache.get(text)
  if (v === undefined) {
    v = toSimplifiedText(text).toLowerCase()
    if (normCache.size > 4000) normCache.clear()
    normCache.set(text, v)
  }
  return v
}

function classifyCell(
  state: GameState,
  area: Area,
  cell: Cell,
  adultContent: boolean,
  isFieldArea: boolean,
): { category: Exclude<BuildingCategory, 'all'>; kind: CellKind } | null {
  // 多格建築的不可通行牆體格不單獨當成入口目標（以正門 link+doorKind 或室內服務格為準，避免貼牆誤判已抵達）
  if (cell.kind === 'bldg') return null
  const kind = effectiveKind(cell)

  if (!adultContent && kind === 'adult_shop') return null

  // 玩家已購房產
  if (cell.home) return { category: 'landmark', kind }

  // 通往特殊地圖的入口（例如已解鎖的地下通道／園區）
  if (cell.kind === 'link' && cell.link?.area.startsWith('sm/')) {
    return { category: 'landmark', kind }
  }

  // 特色地標（需過濾隱藏地標）
  const lm = landmarkDef(kind)
  if (lm) {
    if (landmarkHidden(state, lm)) return null
    return { category: 'landmark', kind }
  }

  // 自建商店（shop_*）
  if (shopRules.types[kind as ShopType]?.custom) {
    return { category: 'shop', kind }
  }

  if (SERVICE_KINDS.has(kind)) return { category: 'service', kind }
  if (SHOP_KINDS.has(kind)) return { category: 'shop', kind }
  if (kind === 'lot') return { category: 'landmark', kind }

  // 主人宅邸（只有在該格真的可進入時才列）
  if (kind === 'manor' && cell.link) return { category: 'landmark', kind }

  if (isFieldArea) {
    if (FIELD_KINDS.has(kind)) {
      const cat: Exclude<BuildingCategory, 'all'> = kind === 'merchant' ? 'shop' : 'service'
      return { category: cat, kind }
    }
    if (cell.kind === 'link' && cell.link && area.kind !== 'settlement') {
      return { category: 'landmark', kind }
    }
  }

  return null
}

function resolveDisplayInfo(
  state: GameState,
  area: Area,
  cell: Cell,
  kind: CellKind,
  adultContent: boolean,
): { name: string; subtitle: string; icon: string; extraSearch: string } {
  // 玩家自己的家
  if (cell.home) {
    const h = homeById(state, cell.home)
    const name = h?.name || '我的家'
    return {
      name,
      subtitle: '玩家住宅・可休息儲物',
      icon: '🏡',
      extraSearch: '家 房子 住宅 回家 睡觉 休息 储物',
    }
  }

  // 特殊地圖入口
  if (cell.kind === 'link' && cell.link?.area.startsWith('sm/')) {
    const smId = cell.link.area.slice(3)
    const sm = specialMaps[smId]
    const name = sm?.name || cell.name || '特殊地點入口'
    return {
      name,
      subtitle: '特殊地點入口',
      icon: '🗺️',
      extraSearch: `${cell.name ?? ''} 特殊 入口 通道`,
    }
  }

  // 特色地標
  const lm = landmarkDef(kind)
  if (lm) {
    return {
      name: lm.name,
      subtitle: '城鎮特色地標',
      icon: lm.emoji || '⭐',
      extraSearch: `地标 景点 ${lm.name}`,
    }
  }

  // 非聚落通道
  if (kind === 'link' && cell.link) {
    const label = cell.name || (cell.dir === 'out' ? '離開此處' : '區域通道')
    return {
      name: label,
      subtitle: cell.dir === 'out' ? '出口通道' : '通道',
      icon: '🚪',
      extraSearch: '出口 离开 通道 门',
    }
  }

  // 娼館在非成人模式下顯示為按摩店
  const baseLabel = !adultContent && kind === 'brothel'
    ? '按摩店'
    : (cellName(kind) || kind)

  const namedShop = SHOP_NAME_MAP[kind]
  const properShopName = namedShop && area.location
    ? shopTitle(area.location, namedShop).name
    : ''
  const bldgName = cell.bldg?.name?.trim() || ''

  // 優先使用專屬店名或建築名，若沒有或與類別名相同則直接用類別名
  let name = bldgName || properShopName || baseLabel
  if (!adultContent && kind === 'brothel') {
    name = '按摩店'
  }

  const roleDesc = !adultContent && kind === 'brothel'
    ? '舒壓按摩・休整'
    : (KIND_ROLE_DESC[kind] ?? '')

  const subtitle = name !== baseLabel
    ? (roleDesc ? `${baseLabel} · ${roleDesc}` : baseLabel)
    : (roleDesc || area.name)

  const icon = !adultContent && kind === 'brothel'
    ? '💆'
    : (CELL_ICON[kind] || '🏛️')

  const aliases = KIND_ALIASES[kind] ?? ''
  const extraSearch = `${baseLabel} ${properShopName} ${bldgName} ${roleDesc} ${aliases}`
  return { name, subtitle, icon, extraSearch }
}

interface AreaRouteInfo {
  steps: BuildingRouteStep[]
  blockedReason?: string
  hops: number
}

/**
 * 在同城（含室內與玩家住宅）區塊圖上做 BFS，算出從目前區塊走到各目標區塊的換區門序列。
 * 優先走沒有權限阻擋的合法通道；若只有受限通道也會記錄 blockedReason 方便介面告知原因。
 */
function buildTownRouteMap(state: GameState, curArea: Area, pcPos: { x: number; y: number }): Map<string, AreaRouteInfo> {
  const result = new Map<string, AreaRouteInfo>()
  result.set(curArea.key, { steps: [], hops: 0 })

  const areaCache = new Map<string, Area>([[curArea.key, curArea]])
  const safeGetArea = (key: string): Area | null => {
    const cached = areaCache.get(key)
    if (cached) return cached
    try {
      const a = getArea(state, key)
      areaCache.set(key, a)
      return a
    } catch {
      return null
    }
  }

  const sameSettlementTarget = (targetKey: string): boolean => {
    if (targetKey.startsWith(`${state.location}/`)) return true
    if (targetKey.startsWith('home/')) {
      const hid = targetKey.slice(5).split('/')[0] ?? ''
      return state.homes?.[hid]?.location === state.location
    }
    return false
  }

  interface QueueNode {
    areaKey: string
    entryX: number
    entryY: number
    steps: BuildingRouteStep[]
    blockedReason?: string
    hops: number
  }

  const queue: QueueNode[] = [{
    areaKey: curArea.key,
    entryX: pcPos.x,
    entryY: pcPos.y,
    steps: [],
    hops: 0,
  }]

  while (queue.length) {
    const cur = queue.shift()!
    const area = safeGetArea(cur.areaKey)
    if (!area) continue

    // 同一組 (area -> nextArea) 可能有多個相鄰通道格（例如寬 2~3 格的街口），選離本區落腳點最近的
    const bestDoorByTarget = new Map<string, { x: number; y: number; dist: number; nextAreaKey: string; nextX: number; nextY: number }>()

    for (let y = 0; y < area.height; y++) {
      for (let x = 0; x < area.width; x++) {
        const cell = area.cells[y * area.width + x]
        if (!cell || cell.kind !== 'link' || !cell.link) continue
        const nextKey = cell.link.area
        if (!sameSettlementTarget(nextKey)) continue
        const d = Math.abs(x - cur.entryX) + Math.abs(y - cur.entryY)
        const prev = bestDoorByTarget.get(nextKey)
        if (!prev || d < prev.dist) {
          bestDoorByTarget.set(nextKey, {
            x,
            y,
            dist: d,
            nextAreaKey: nextKey,
            nextX: cell.link.x,
            nextY: cell.link.y,
          })
        }
      }
    }

    for (const edge of bestDoorByTarget.values()) {
      const nextArea = safeGetArea(edge.nextAreaKey)
      if (!nextArea) continue
      const stepBlock = cur.blockedReason ?? (zoneEntryBlock(state, nextArea.zone) ?? undefined)
      const nextHops = cur.hops + 1
      const existing = result.get(edge.nextAreaKey)

      // 允許用無阻擋路徑覆蓋先前有阻擋的路徑，或以更少跳數覆蓋
      const better = !existing
        || (!!existing.blockedReason && !stepBlock)
        || (!!existing.blockedReason === !!stepBlock && nextHops < existing.hops)

      if (!better) continue

      const nextSteps: BuildingRouteStep[] = [
        ...cur.steps,
        {
          areaKey: area.key,
          areaName: area.name,
          x: edge.x,
          y: edge.y,
          crossAfter: true,
        },
      ]

      result.set(edge.nextAreaKey, {
        steps: nextSteps,
        ...(stepBlock ? { blockedReason: stepBlock } : {}),
        hops: nextHops,
      })

      queue.push({
        areaKey: edge.nextAreaKey,
        entryX: edge.nextX,
        entryY: edge.nextY,
        steps: nextSteps,
        ...(stepBlock ? { blockedReason: stepBlock } : {}),
        hops: nextHops,
      })
    }
  }

  return result
}

/** 找出最靠近 (x, y) 且可通行的落腳格（若該格本身可走則直接返回原座標） */
function resolveStandableCoords(area: Area, x: number, y: number, refX: number, refY: number): { x: number; y: number } {
  const c = area.cells[y * area.width + x]
  if (walkable(c)) return { x, y }
  const dirs = [
    [0, 1], [0, -1], [1, 0], [-1, 0],
    [1, 1], [-1, 1], [1, -1], [-1, -1],
  ] as const
  let best: { x: number; y: number; dist: number } | null = null
  for (const [dx, dy] of dirs) {
    const nx = x + dx
    const ny = y + dy
    if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height) continue
    if (!walkable(area.cells[ny * area.width + nx])) continue
    const d = Math.abs(nx - refX) + Math.abs(ny - refY)
    if (!best || d < best.dist) best = { x: nx, y: ny, dist: d }
  }
  return best ? { x: best.x, y: best.y } : { x, y }
}

export function searchBuildings(
  state: GameState,
  opts: {
    query?: string
    category?: BuildingCategory
    adultContent?: boolean
    limit?: number
  } = {},
): BuildingLocatorResult {
  const query = norm(opts.query?.trim() ?? '')
  const category = opts.category ?? 'all'
  const adultContent = opts.adultContent ?? true
  const limit = opts.limit ?? 80

  const curArea = currentArea(state)
  if (curArea.kind === 'road') {
    return { total: 0, items: [] }
  }

  const p = position(state)
  const inTown = inSettlementArea(state)
  const loc = locationById(state.location)

  const routeMap = inTown
    ? buildTownRouteMap(state, curArea, p)
    : new Map<string, AreaRouteInfo>([[curArea.key, { steps: [], hops: 0 }]])

  // 收集要掃描的區塊清單
  const areasToScan: { area: Area; isField: boolean }[] = []
  const seenAreaKeys = new Set<string>()
  const pushArea = (area: Area, isField: boolean) => {
    if (seenAreaKeys.has(area.key)) return
    seenAreaKeys.add(area.key)
    areasToScan.push({ area, isField })
  }

  if (inTown && isSettlement(loc)) {
    // 優先掃描所有室外街區，確保每棟建築以街道正門（doorKind）為第一入口
    for (const blk of blocksFor(loc)) {
      if (blk.indoor) continue
      const key = settlementKey(loc.id, blk.id)
      try {
        pushArea(getArea(state, key), false)
      } catch {
        // ignore
      }
    }
    // 再掃描玩家目前所在的區塊（若玩家正身處室內或家中，也能列出該處設施）
    pushArea(curArea, curArea.kind !== 'settlement')
  } else {
    pushArea(curArea, true)
  }

  // 記錄室外大門已覆蓋的室內（避免同時列出街上酒館大門與室內酒館吧台）
  const coveredInteriors = new Set<string>()
  for (const { area } of areasToScan) {
    if (area.indoor) continue
    for (const c of area.cells) {
      if (c.kind === 'link' && c.doorKind && c.link?.area) {
        coveredInteriors.add(c.link.area)
      }
    }
  }

  // 若某些建築只在室內掛功能格、室外門沒寫 doorKind，補掃那些沒被覆蓋的室內區塊
  if (inTown && isSettlement(loc)) {
    for (const blk of blocksFor(loc)) {
      if (!blk.indoor) continue
      const key = settlementKey(loc.id, blk.id)
      if (coveredInteriors.has(key)) continue
      try {
        pushArea(getArea(state, key), false)
      } catch {
        // ignore
      }
    }
  }

  interface RawCandidate {
    entry: BuildingLocatorEntry
    searchHaystack: string
    dedupeKey: string
  }

  const rawCandidates: RawCandidate[] = []

  for (const { area, isField } of areasToScan) {
    const routeInfo = routeMap.get(area.key)
    const inCurrentArea = area.key === curArea.key
    // 不可達的跨區區塊略過（除了當前區外）
    if (!inCurrentArea && !routeInfo) continue

    for (let y = 0; y < area.height; y++) {
      for (let x = 0; x < area.width; x++) {
        const cell = area.cells[y * area.width + x]
        if (!cell) continue
        if (isField && !isRevealed(area, x, y)) continue

        const classified = classifyCell(state, area, cell, adultContent, isField)
        if (!classified) continue

        // 玩家目前正在某室內時，若室外大門已覆蓋此室內，則室內本身的同類核心設施格不再重複列
        if (area.indoor && coveredInteriors.has(area.key) && classified.kind !== 'bed') continue

        const stand = resolveStandableCoords(area, x, y, p.x, p.y)
        const disp = resolveDisplayInfo(state, area, cell, classified.kind, adultContent)

        const hops = routeInfo?.hops ?? 0
        const localDist = inCurrentArea
          ? Math.abs(stand.x - p.x) + Math.abs(stand.y - p.y)
          : Math.abs(stand.x - Math.floor(area.width / 2)) + Math.abs(stand.y - Math.floor(area.height / 2))
        const dist = inCurrentArea ? localDist : hops * 28 + localDist

        const route: BuildingRouteStep[] = [
          ...(routeInfo?.steps ?? []),
          {
            areaKey: area.key,
            areaName: area.name,
            x: stand.x,
            y: stand.y,
            crossAfter: false,
          },
        ]

        const whereText = inCurrentArea
          ? `${area.name}（${stand.x}, ${stand.y}）· 約 ${localDist} 步`
          : routeInfo?.blockedReason
            ? `${area.name}（需通行條件）`
            : `${area.name} · 跨 ${hops} 個出入口可達`

        // 合併同一區域內緊鄰多格同類設施（例如寬 2~3 格的城門、同 bldg.id、同 home、同特殊地圖入口）
        const dedupeKey = cell.bldg?.id
          ? `${area.key}:bldg:${cell.bldg.id}`
          : cell.home
            ? `${area.key}:home:${cell.home}`
            : cell.kind === 'link' && cell.link?.area
              ? `${area.key}:link:${cell.link.area}:${classified.kind}`
              : classified.kind === 'gate'
                ? `${area.key}:gate:${Math.floor(x / 4)}:${Math.floor(y / 4)}`
                : `${area.key}:${classified.kind}:${Math.floor(x / 3)}:${Math.floor(y / 3)}`

        const entry: BuildingLocatorEntry = {
          id: `${area.key}:${stand.x},${stand.y}:${classified.kind}`,
          name: disp.name,
          subtitle: disp.subtitle,
          kind: classified.kind,
          category: classified.category,
          icon: disp.icon,
          areaKey: area.key,
          areaName: area.name,
          coords: stand,
          inCurrentArea,
          route,
          ...(routeInfo?.blockedReason ? { blockedReason: routeInfo.blockedReason } : {}),
          dist,
          whereText,
        }

        const searchHaystack = norm(`${disp.name} ${disp.subtitle} ${area.name} ${classified.kind} ${disp.extraSearch}`)
        rawCandidates.push({ entry, searchHaystack, dedupeKey })
      }
    }
  }

  // 去重：同一個 dedupeKey 只留距離最近的一格
  const deduped = new Map<string, RawCandidate>()
  for (const cand of rawCandidates) {
    const prev = deduped.get(cand.dedupeKey)
    if (!prev || cand.entry.dist < prev.entry.dist) {
      deduped.set(cand.dedupeKey, cand)
    }
  }

  const tokens = query ? query.split(/\s+/).filter(Boolean) : []
  const filtered: BuildingLocatorEntry[] = []

  for (const { entry, searchHaystack } of deduped.values()) {
    if (category !== 'all' && entry.category !== category) continue
    if (tokens.length && !tokens.every((tk) => searchHaystack.includes(tk))) continue
    filtered.push(entry)
  }

  // 排序：同區優先 → 無阻擋優先 → 距離近優先 → 類別序 → 名稱
  filtered.sort((a, b) => {
    if (a.inCurrentArea !== b.inCurrentArea) return a.inCurrentArea ? -1 : 1
    const aBlk = a.blockedReason ? 1 : 0
    const bBlk = b.blockedReason ? 1 : 0
    if (aBlk !== bBlk) return aBlk - bBlk
    if (a.dist !== b.dist) return a.dist - b.dist
    if (CATEGORY_ORDER[a.category] !== CATEGORY_ORDER[b.category]) {
      return CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category]
    }
    return a.name.localeCompare(b.name, 'zh-Hant')
  })

  return {
    total: filtered.length,
    items: filtered.slice(0, limit),
  }
}

export type QuestNavPlan =
  | { kind: 'here'; label: string; runnable: boolean; turnIn?: boolean; questId: string }
  | { kind: 'walk'; label: string; route: BuildingRouteStep[]; hint?: string }
  | { kind: 'world_map'; locationId: string; locationName: string; label: string }
  | { kind: 'blocked'; reason: string }

function questSpotId(quest: Quest): string {
  if (quest.landmark && landmarkDef(quest.landmark)) return quest.landmark
  const directSpot = (quest as { spot?: string }).spot
  if (directSpot) return directSpot
  return (quest.template ? townQuestTemplates[quest.template]?.spot : undefined) ?? 'guild'
}

/** 幫任何進行中或可交付的委託規劃精確導航（同城跨區／進門／近郊目標格／城門／跨城世界地圖） */
export function planQuestNavigation(state: GameState, quest: Quest): QuestNavPlan {
  const curArea = currentArea(state)
  const p = position(state)
  const ready = canTurnIn(state, quest)
  const targetLocId = (ready ? quest.giver : quest.target) || quest.giver || state.location
  const targetLoc = locationById(targetLocId)

  if (curArea.kind === 'road') {
    return { kind: 'blocked', reason: '目前正在旅途中，抵達目的地後再自動尋路' }
  }

  // 目標不在目前所在城鎮 → 導向世界地圖聚焦目標點
  if (state.location !== targetLocId) {
    return {
      kind: 'world_map',
      locationId: targetLocId,
      locationName: targetLoc.name,
      label: ready ? `${targetLoc.name}・冒險者公會（交付）` : `${targetLoc.name}・${quest.title}`,
    }
  }

  // 輔助：在同城所有區塊尋找符合條件的最近目標格並生成跨區步進路線
  const planTownSpot = (match: (c: Cell) => boolean, label: string): QuestNavPlan | null => {
    const loc = locationById(state.location)
    if (!inSettlementArea(state) || !isSettlement(loc)) return null
    const routeMap = buildTownRouteMap(state, curArea, p)
    const areas: Area[] = []
    const seen = new Set<string>()
    const addArea = (a: Area) => {
      if (seen.has(a.key)) return
      seen.add(a.key)
      areas.push(a)
    }
    // 優先室外正門與同區，再掃室內區塊
    for (const blk of blocksFor(loc)) {
      if (blk.indoor) continue
      try { addArea(getArea(state, settlementKey(loc.id, blk.id))) } catch { /* ignore */ }
    }
    addArea(curArea)
    for (const blk of blocksFor(loc)) {
      if (!blk.indoor) continue
      try { addArea(getArea(state, settlementKey(loc.id, blk.id))) } catch { /* ignore */ }
    }

    let best: { route: BuildingRouteStep[]; dist: number; blocked?: string } | null = null
    for (const area of areas) {
      const rInfo = routeMap.get(area.key)
      if (!rInfo) continue
      const inCurrent = area.key === curArea.key
      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const c = area.cells[y * area.width + x]
          if (!c || !match(c)) continue
          const stand = resolveStandableCoords(area, x, y, inCurrent ? p.x : Math.floor(area.width / 2), inCurrent ? p.y : Math.floor(area.height / 2))
          const dist = inCurrent
            ? Math.abs(stand.x - p.x) + Math.abs(stand.y - p.y)
            : rInfo.hops * 24 + Math.abs(stand.x - Math.floor(area.width / 2)) + Math.abs(stand.y - Math.floor(area.height / 2))
          const route: BuildingRouteStep[] = [
            ...rInfo.steps,
            { areaKey: area.key, areaName: area.name, x: stand.x, y: stand.y, crossAfter: false },
          ]
          if (!best || dist < best.dist) {
            best = { route, dist, blocked: rInfo.blockedReason }
          }
        }
      }
    }
    if (!best) return null
    if (best.blocked) return { kind: 'blocked', reason: best.blocked }
    return { kind: 'walk', label, route: best.route }
  }

  // 1. 可交付委託：已在公會 → 直接提示交付；否則尋路到公會（若在近郊則先回城）
  if (ready) {
    if (curArea.kind === 'settlement' && (effectiveKind(curArea.cells[p.y * curArea.width + p.x]!) === 'guild' || (curArea.indoor && curArea.cells.some((c) => effectiveKind(c) === 'guild')))) {
      return { kind: 'here', label: '冒險者公會（可交付委託）', runnable: false, turnIn: true, questId: quest.id }
    }
    if (inSettlementArea(state)) {
      const plan = planTownSpot((c) => c.kind !== 'bldg' && effectiveKind(c) === 'guild', `${targetLoc.name}・冒險者公會`)
      if (plan) return plan
    } else if (curArea.kind === 'wild') {
      // 在近郊時找返回城鎮的入口
      for (let y = 0; y < curArea.height; y++) {
        for (let x = 0; x < curArea.width; x++) {
          const c = curArea.cells[y * curArea.width + x]
          if (c && (c.kind === 'exit' || c.kind === 'gate')) {
            return {
              kind: 'walk',
              label: `返回${targetLoc.name}交付委託`,
              route: [{ areaKey: curArea.key, areaName: curArea.name, x, y, crossAfter: false }],
            }
          }
        }
      }
    }
    return { kind: 'blocked', reason: `請返回${targetLoc.name}的冒險者公會交付委託` }
  }

  // 2. 城內委託（例如酒館地窖的巨鼠）
  if (quest.area === 'town') {
    const sp = questSpotId(quest)
    if (questRunnableHere(state, { ...quest, spot: sp })) {
      return { kind: 'here', label: quest.title, runnable: true, questId: quest.id }
    }
    const spotLabel = (quest.landmark ? landmarkDef(quest.landmark)?.name : undefined) || cellName(sp as CellKind) || sp
    if (inSettlementArea(state)) {
      // 若為城內除害／討伐委託（如酒館地窖巨鼠），優先跨門直達刷出活體目標怪的室內區塊（酒館大廳）巨鼠格旁
      const pestAreaKey = townPestTargetAreaKey(state, { ...quest, spot: sp })
      if (pestAreaKey && !pestAreaKey.startsWith('sm/')) {
        const routeMap = buildTownRouteMap(state, curArea, p)
        const rInfo = routeMap.get(pestAreaKey)
        if (rInfo && !rInfo.blockedReason) {
          try {
            const targetArea = getArea(state, pestAreaKey)
            const qIdx = targetArea.cells.findIndex((c) => !c.done && c.kind === 'quest' && c.questId === quest.id)
            if (qIdx >= 0) {
              const qx = qIdx % targetArea.width
              const qy = Math.floor(qIdx / targetArea.width)
              const stand = resolveStandableCoords(
                targetArea,
                qx,
                qy,
                pestAreaKey === curArea.key ? p.x : Math.floor(targetArea.width / 2),
                pestAreaKey === curArea.key ? p.y : Math.floor(targetArea.height / 2),
              )
              return {
                kind: 'walk',
                label: `${spotLabel}（${quest.title}）`,
                route: [
                  ...rInfo.steps,
                  { areaKey: targetArea.key, areaName: targetArea.name, x: stand.x, y: stand.y, crossAfter: false },
                ],
              }
            }
          } catch { /* fallback to planTownSpot */ }
        }
      }
      const plan = planTownSpot((c) => c.kind !== 'bldg' && effectiveKind(c) === sp, `${spotLabel}（${quest.title}）`)
      if (plan) return plan
    } else if (curArea.kind === 'wild') {
      for (let y = 0; y < curArea.height; y++) {
        for (let x = 0; x < curArea.width; x++) {
          const c = curArea.cells[y * curArea.width + x]
          if (c && (c.kind === 'exit' || c.kind === 'gate')) {
            return {
              kind: 'walk',
              label: `回城前往${spotLabel}`,
              route: [{ areaKey: curArea.key, areaName: curArea.name, x, y, crossAfter: false }],
            }
          }
        }
      }
    }
    return { kind: 'blocked', reason: `請前往${targetLoc.name}的${spotLabel}` }
  }

  // 3. 近郊委託（清剿巨鼠、採集等）
  if (quest.area === 'outskirts') {
    if (curArea.kind === 'wild') {
      if (questRunnableHere(state, { ...quest, spot: questSpotId(quest) })) {
        return { kind: 'here', label: quest.title, runnable: true, questId: quest.id }
      }
      // 優先找該委託的 quest 格，其次找採集資源格或目標怪物格
      let targetPt: { x: number; y: number; dist: number } | null = null
      for (let y = 0; y < curArea.height; y++) {
        for (let x = 0; x < curArea.width; x++) {
          const c = curArea.cells[y * curArea.width + x]
          if (!c || c.done) continue
          const isQuestCell = c.kind === 'quest' && c.questId === quest.id
          const isItemCell = !!quest.item && c.kind === 'resource' && c.item === quest.item
          const isMonCell = !!quest.monster && (c.kind === 'encounter' || c.kind === 'elite') && c.group?.some(([id]) => id === quest.monster)
          if (!isQuestCell && !isItemCell && !isMonCell) continue
          const stand = resolveStandableCoords(curArea, x, y, p.x, p.y)
          const d = Math.abs(stand.x - p.x) + Math.abs(stand.y - p.y) - (isQuestCell ? 1000 : 0)
          if (!targetPt || d < targetPt.dist) targetPt = { x: stand.x, y: stand.y, dist: d }
        }
      }
      if (targetPt) {
        return {
          kind: 'walk',
          label: `${quest.title}（近郊目標）`,
          route: [{ areaKey: curArea.key, areaName: curArea.name, x: targetPt.x, y: targetPt.y, crossAfter: false }],
        }
      }
      return { kind: 'blocked', reason: '請在近郊探索尋找委託目標（地圖上的黃色菱形標記）' }
    }
    // 還在城內 → 先尋路去城門（gate）出城到近郊
    const gatePlan = planTownSpot((c) => effectiveKind(c) === 'gate', `${targetLoc.name}城門（出城往近郊）`)
    if (gatePlan && gatePlan.kind === 'walk') {
      return { ...gatePlan, hint: '抵達城門後點擊「前往近郊」即可看到委託目標' }
    }
    return { kind: 'blocked', reason: `請從${targetLoc.name}城門出城前往近郊` }
  }

  // 4. 地下城／其他區域委託
  return {
    kind: 'world_map',
    locationId: targetLocId,
    locationName: targetLoc.name,
    label: `${targetLoc.name}（${quest.title}）`,
  }
}

/** 找出當前城鎮區塊中，通往包含目標設施／地標／特殊通道的其他區塊的第一道跨區出入口座標（供地圖亮起委託／特殊任務指引水晶） */
export function questPortalCoordsInArea(
  state: GameState,
  targetSpots: Set<string>,
  needOutskirtsGate: boolean,
  targetLinks?: Set<string>,
  targetAreaKeys?: Set<string>,
): Set<string> {
  const out = new Set<string>()
  const curArea = currentArea(state)
  const loc = locationById(state.location)
  if (!inSettlementArea(state) || !isSettlement(loc)) return out

  // 若需要前往近郊，且本區已有城門，城門本身會亮；若本區沒城門，指引通往有城門區塊的路口
  const wantedSpots = new Set<string>(targetSpots)
  if (needOutskirtsGate) wantedSpots.add('gate')
  const wantedLinks = targetLinks ? new Set<string>(targetLinks) : new Set<string>()
  const wantedAreas = targetAreaKeys ? new Set<string>(targetAreaKeys) : new Set<string>()
  if (!wantedSpots.size && !wantedLinks.size && !wantedAreas.size) return out

  const hasSpotDirectly = (a: Area, sp: string) => a.cells.some((c) => c.kind !== 'bldg' && effectiveKind(c) === sp)
  const hasLinkDirectly = (a: Area, lk: string) => a.cells.some((c) => c.link?.area === lk)
  const missingSpots = [...wantedSpots].filter((sp) => !hasSpotDirectly(curArea, sp))
  const missingLinks = [...wantedLinks].filter((lk) => !hasLinkDirectly(curArea, lk))
  const missingAreas = [...wantedAreas].filter((ak) => ak !== curArea.key)
  if (!missingSpots.length && !missingLinks.length && !missingAreas.length) return out

  const routeMap = buildTownRouteMap(state, curArea, position(state))
  for (const blk of blocksFor(loc)) {
    const key = settlementKey(loc.id, blk.id)
    if (key === curArea.key) continue
    const rInfo = routeMap.get(key)
    if (!rInfo?.steps.length) continue
    let area: Area
    try {
      area = getArea(state, key)
    } catch {
      continue
    }
    const matched =
      missingAreas.includes(key) ||
      missingSpots.some((sp) => hasSpotDirectly(area, sp)) ||
      missingLinks.some((lk) => hasLinkDirectly(area, lk))
    if (matched) {
      const first = rInfo.steps[0]!
      if (first.areaKey === curArea.key) out.add(`${first.x},${first.y}`)
    }
  }
  return out
}

import { interiorGrid } from './interiorGrid'
import { carveDungeonRoomsAndCorridors, clampDungeonPacingCounts } from './dungeonRooms'
// 走格子系統。
//
// 每個地點由區塊組成，區塊由格子組成：
// - 城市與城鎮的區塊是固定地圖（data/world/maps.json），可在區塊間通行，城門可出城或啟程旅行。
// - 城鎮近郊（荒野）與冒險區域（周邊 → 淺層 → 中層 → 深層）是隨機生成的格子，存在 GameState.areas，
//   有戰爭迷霧；離開後重新進入會重新生成（近郊每天換一次）。
// 走進格子會觸發內容：遭遇（戰鬥）、陷阱（檢定）、資源（採集）等；設施與樓梯等需要在格子上選擇動作。

import { checkModifiers, modifierNote } from './perks'
import { recordNpcVisitedPlace } from './npcTrace'
import { condMet } from './storyFlags'
import { sceneShown, summonedInto } from './landmarks'
import mapsJson from '@data/world/maps.json'
import { attrOf, snapshot } from './character'
import { act, finishCombat, OVERLEVEL_SKIP_DIFF, startCombat, type CombatState } from './combat'
import { COSTUME_SHOPS, COSTUME_SHOP_NAMES, forCostumeShops, type CostumeShop,
  attrName, contentRevision, isLayerBoss, isSettlement, dungeonEncounters, npcs as namedNpcs, enemies, geography, itemDef, itemRules, locationById, regionById, shopRules, wildEncounters, landmarkDef, landmarks, dungeonDepth, dungeonFirstLayer, parkPlaza, type BossLayerId, type LandmarkDef,
  type DungeonLayerId, type EncounterGroup, type Location, type ShopType, specialKey, specialMapLegend, specialMapOfKey, specialMaps, type SpecialMapDef,
  outskirtsDef, outskirtsLegend, type OutskirtsMapDef, townQuestTemplates,
} from './data'
import { endpointsIn, enterSpecial, onAreaChange, overlayConnections, specialArea, specialDefeat } from './specialMaps'
import { DEPRIVED_CAVE_BOSS_CHEST_LOOT, DEPRIVED_CAVE_BOSS_POS, DEPRIVED_CAVE_MAP_ID, DEPRIVED_PROLOGUE_STORY_ID, advanceDeprivedAssemblyGuide, maybeTriggerBarracksVisitCutscene, maybeTriggerCaveBossCutscene, maybeTriggerDeprivedAssembly, maybeTriggerDungeonTorchCutscene, maybeTriggerWeaponRackCutscene, onCaveBossDefeated, openCaveBossChest } from './deprivedPrologue'
import { chestForgeCandidates, chestForgeTable, gearRules, localLootItems, MATERIAL_KINDS, randomGear, registerGear } from './gear'
import { blueprintName, blueprintRules, grantBlueprint, randomBlueprint } from './blueprints'
import { gainPerkMastery } from './perkMastery'
import { rollChestCantripTome } from './skillTracks'
import { isMaterialQuest, questTargets } from './materialQuests'
import { blockingNode, ensureStoryMarkers, sideNodesOpen, storyNeedsLandmark } from './story'
import { applyPendingMove, leaveSide, roadMove } from './road'
import { ensureIntelPoints, finishIntel, intelById } from './intel'
import { leadById, stumbleOnLead } from './leads'
import { formatMoney } from './money'
import { ensureAreaSkirmishes, ensureRandomAdventurerSquads, evaluateSkirmishDisparity, expireAllSkirmishes, filterSameSquadAllies, nearbyJointAllies, spawnVisitors, spawnWorldBossAdventurers, syncWorldNpcMovement } from './population'
import { isWorldBossDefeated, worldBossAt, worldBossByMap } from './worldBoss'
import { gateCheck, persuadePalaceGuard as persuadeGuard, zoneEntryBlock } from './security'
import { assertMasterAllows } from './slavery'
import { assertMayLeaveHouse, atMasterHome } from './masterHome'
import { constructionBlock } from './homeExpand'
import { roll, withBonus, type Rng } from './rng'
import { maybeDungeonEvent, offerTrapLure, pendingDungeonEvent } from './dungeonEvents'
import { startLeadEvent } from './leadEvents'
import { enterPark, mimicFor, parkOfLink, parkRules, parkTrap, returnToPlaza, stepParkLust } from './park'
import { attemptRetreat, reachLayer, startExpedition } from './expedition'
import { homeById, overlayLots } from './homes'
import { isManorAreaKey, manorArea } from './manor'
import { burnStep, inDarkness, layerLighting, lightingRules, sightIn, type Lighting } from './light'
import { bestTool } from './tools'
import { restrainPc } from './forcedGear'
import { pcOf, removeCondition } from './party'
import { addHours, advanceTime, commitReport, newReportId, player, withRng } from './state'
import type { Character, GameState, GameTime, GearSpec, InventoryItem, Quest, Report } from './types'
import { gameRule, rewardMoney } from './gameRules'
import { attrParts, checkParts, rollBreakdown, sumParts } from './rollParts'

export type CellKind =
  | 'floor' | 'wall' | 'water'
  /** 野外地貌（森林／沙漠／雪原／墓地／古堡／火山／沼澤） */
  | 'grass' | 'tallgrass' | 'bush' | 'rock' | 'trail'
  | 'sand' | 'snow' | 'snow_tree'
  | 'grave_ground' | 'tombstone' | 'dead_tree'
  | 'castle_floor' | 'battlement'
  | 'ash_ground' | 'lava_pool' | 'obsidian_rock'
  | 'swamp_ground' | 'bog_mire' | 'rot_stump'
  | 'rampart' | 'alley' | 'bridge' | 'plaza' | 'tree' | 'fountain' | 'house' | 'bldg'
  | 'well' | 'cart' | 'fence' | 'crate' | 'plant' | 'board'
  | 'archery_target' | 'scarecrow' | 'weapon_rack'
  | 'watch_tower' | 'tower_door' | 'cell_bars' | 'cell_gate' | 'torch_wall'
  | 'stall' | 'stable' | 'cobbler' | 'bakery' | 'butcher' | 'apothecary' | 'bathhouse' | 'bank'
  | 'carpet' | 'counter' | 'table' | 'barrel' | 'fireplace' | 'shelf' | 'bed' | 'nightstand'
  | 'inn' | 'guild' | 'tavern' | 'shop' | 'temple' | 'gate' | 'link' | 'brothel'
  | 'smithy' | 'tailor' | 'jeweler' | 'magic' | 'informant' | 'tattoo' | 'carver' | 'adult_shop' | CostumeShop
  | 'encounter' | 'elite' | 'boss' | 'trap' | 'resource' | 'safe' | 'chest'
  | 'stairs_down' | 'stairs_up' | 'exit' | 'quest'
  | 'road' | 'waypoint' | 'arrive' | 'event' | 'merchant'
  | 'lot' | 'yard' | 'manor'
  /** 自建的商店：格子的種類就是商店的 id（shop_ 開頭） */
  | `shop_${string}`
  /** 城鎮的特色地標：格子的種類就是地標的 id（lm_ 開頭） */
  | `lm_${string}`

export type FurnitureDir = 'down' | 'left' | 'up' | 'right'

export interface Cell {
  kind: CellKind
  /** 已清除的遭遇、已觸發的陷阱、已採集的資源、已使用的安全房 */
  done?: boolean
  group?: EncounterGroup
  item?: string
  questId?: string
  /** 特殊任務的任務點：任務 id:任務點 id */
  storyNode?: string
  /** 通道：通往的區域與座標 */
  link?: { area: string; x: number; y: number }
  /** 寶箱：這一層怪物的最高等級（決定內容） */
  level?: number
  /** 園區的擬態寶箱：打開時變成和這隻怪物的戰鬥 */
  mimic?: string
  /** 上鎖的寶箱：開鎖的 DC（打開之後拿掉） */
  lock?: number
  /** 劇情專屬自訂戰利品標記（例如幽暗洞窟支線 Boss 掉落的遇難冒險者寶箱） */
  specialLoot?: string
  /** 打倒守在這裡的層主後，格子變成這種設施（淺層、中層的層主守著往下的階梯） */
  then?: CellKind
  /** 特殊地圖的 BOSS 格：地圖上與戰鬥場景顯示的名字 */
  name?: string
  /** 旅途的一格：第幾段路、走這一格花幾小時 */
  road?: { leg: number; hours: number; paid?: boolean }
  /** 旅途的事件（出發時就擲好） */
  event?: RoadEvent
  /** 途經或抵達的地點 */
  town?: string
  /** 情報的事件點（冒險筆記的情報 id） */
  intel?: string
  /** 待售的空地（lot）的 id；買下之後是房子的門（link），記房子的 id */
  lot?: string
  home?: string
  /** 房子或建築的通道：樓梯往上、往下，或進門、出門 */
  dir?: 'up' | 'down' | 'out' | 'in'
  /** 建築大門原本代表的設施類型（街道上保留屋頂與設施圖示，例如酒館大門顯示 🍺 與紅屋頂） */
  doorKind?: CellKind
  /** 多格連體建築的視覺與所屬資訊（只有正門或功能格可踩上進入，其餘格子不可通行） */
  bldg?: {
    id: string
    name: string
    roof: 'red' | 'blue' | 'brown' | 'purple' | 'green' | 'gold' | 'slate'
    part: 'roof_tl' | 'roof_t' | 'roof_tr' | 'roof_l' | 'roof_c' | 'roof_r' | 'wall_l' | 'wall_c' | 'wall_r' | 'door'
    hasDoor?: boolean
  }
  /** 房子裡擺的家具（物品名稱） */
  furniture?: string
  /** 家具朝向（星露谷式正交四方向：down 朝下/橫放、left 朝左、up 朝上/背面、right 朝右/豎放；省略等同 down） */
  furnitureDir?: FurnitureDir
  /** 多格家具的附屬占位格指向主格座標（主格才存放 furniture／storage／crop／aging，避免重複計數） */
  furnitureAnchor?: { x: number; y: number }
  /** 苗圃上種的東西：種子與播種的時間（見 garden.ts） */
  crop?: { seed: string; planted: GameTime }
  /** 熟成桶裡正在熟成的東西：做出什麼、從什麼時候開始、要幾小時（見 aging.ts） */
  aging?: { item: string; started: GameTime; hours: number }
  /** 儲物箱裡放的東西與錢（見 storage.ts） */
  storage?: { items: InventoryItem[]; money_cc?: number }
  /** 野外／地下城其他冒險者正在進行中的激戰：地圖上以動態交叉雙劍標示，可趕去合戰支援並獲獎勵與好感度 */
  skirmish?: { allies: string[]; rewardCc?: number; expiresAt?: GameTime }
  /** 近郊固定地圖的刷怪點：fixed 每次進圖按 spawn_rate 重生，random 換天重生 */
  spawn?: 'fixed' | 'random'
}

/** 旅途格子上的事件：auto 原本的旅途事件、normal 普通事件、advanced 高階事件、special 特殊任務的開頭、master 主人的事件 */
export interface RoadEvent {
  tier: 'auto' | 'normal' | 'advanced' | 'special' | 'master' | 'slave'
  /** auto：原本的旅途事件（travel.ts 的 EVENTS） */
  hazard?: { mode: string; index: number }
  /** normal / advanced：travel_events.json 的範本 */
  template?: string
  /** special：特殊任務的 id */
  story?: string
  /** 出發時擲好的自然骰 */
  roll?: number
}

export interface Area {
  key: string
  location: string
  name: string
  /** road：旅途（單行道）；side：旅途或事件帶進去的臨時地圖（洞窟、遺跡、驛站）；home：玩家的房子；special：特殊地圖 */
  kind: 'settlement' | 'wild' | 'dungeon' | 'road' | 'side' | 'home' | 'special'
  /** 特殊地圖的 id（special_maps.json） */
  special?: string
  /** 特殊地圖生成時的版本（地圖的定義改過時重新生成） */
  version?: string
  /** 臨時地圖的範本（travel_events.json 的 side_maps） */
  template?: string
  /** 聚落區塊所屬的地區（貴族區、王城）；沒有時為一般區域 */
  zone?: Zone
  /** 冒險區域的層數（0 = 周邊） */
  layer?: number
  width: number
  height: number
  cells: Cell[]
  /** 已探索的格子索引；城鎮固定地圖全部可見，不需要記錄 */
  revealed?: number[]
  /** 生成的日期（近郊每天重新生成） */
  day?: number
  /** 光線（見 light.ts）；沒有時依區域種類推算 */
  lighting?: Lighting
  /** 房子的哪一層：basement 地下室、ground 一樓（含院子）、upper 樓上 */
  homeFloor?: 'basement' | 'ground' | 'upper'
  /** 聚落建築的獨立室內區塊（例如酒館大廳、鐵匠鋪工坊） */
  indoor?: boolean
}

export interface Position {
  area: string
  x: number
  y: number
  /** 上一格，戰鬥撤退時退回這裡 */
  prev?: { x: number; y: number }
}

export interface DoorDef { target: string; kind?: CellKind; dir?: 'in' | 'out' | 'up' | 'down'; label?: string }
export interface BuildingDef {
  id: string
  name: string
  roof: 'red' | 'blue' | 'brown' | 'purple' | 'green' | 'gold' | 'slate'
  /** 矩形範圍（未提供 cells 時使用） */
  x?: number
  y?: number
  w?: number
  h?: number
  /** 異形連體建築座標清單（例如 L 型酒館、凸字形聖堂、帶側翼的工坊） */
  cells?: [number, number][]
  /** 唯一正門座標（保留原本的設施或 doors 通道，其餘格子設為不可通行的連體建築） */
  door?: { x: number; y: number }
}
export interface LotDef { x: number; y: number; street: { x: number; y: number }; district?: 'cottage' | 'townhouse' | 'house' | 'manor' }
export interface BlockDef { id: string; name: string; grid: string[]; links?: Record<string, string>; doors?: Record<string, DoorDef>; buildings?: BuildingDef[]; lots?: LotDef[]; zone?: Zone; indoor?: boolean }

/** 地區：決定 NPC 出現在哪裡（見 docs/NPC_SYSTEM.md 第 5 節） */
export type Zone = 'town' | 'noble' | 'palace' | 'temple' | 'brothel' | 'outskirts' | 'dungeon'
export const ZONES: Zone[] = ['town', 'noble', 'palace', 'temple', 'brothel', 'outskirts', 'dungeon']
interface LayerGen {
  id: DungeonLayerId
  name: string
  encounters: [number, number]
  traps: [number, number]
  resources: [number, number]
  /** 寶箱數量 */
  chests?: [number, number]
  elites?: number
  boss?: boolean
  /** 層主守著往下的階梯（打倒後變成階梯） */
  guard?: boolean
  trap_dc: number
  trap_damage: string
  /** 寶箱上鎖的機率與開鎖的 DC */
  chest_lock?: [number, number]
}
const maps = mapsJson as unknown as {
  legend: Record<string, { kind: CellKind; name: string }>
  maps: Record<string, { blocks: BlockDef[] }>
  palace_names: Record<string, string>
  templates: Record<string, { blocks: BlockDef[] }>
  template_by_type: Record<string, string>
  generation: {
    step_minutes: { settlement: number; wild: number; dungeon: number }
    wild: { size: [number, number]; obstacles: number; encounters: [number, number]; resources: [number, number]; resource_items: string[] }
    dungeon: { size: [number, number]; carve_steps: number; layers: LayerGen[]; resource_items: string[] }
  }
}

export const CELL_NAME: Record<CellKind, string> = {
  floor: '道路', wall: '牆', water: '水道',
  grass: '林地', tallgrass: '高草叢', bush: '灌木叢', rock: '岩石', trail: '林間小徑',
  sand: '沙地', snow: '雪地', snow_tree: '雪松',
  grave_ground: '墓地荒土', tombstone: '古墓石碑', dead_tree: '扭曲枯木',
  castle_floor: '古堡石磚', battlement: '堡壘垛牆',
  ash_ground: '焦土灰地', lava_pool: '岩漿池', obsidian_rock: '黑曜熔柱',
  swamp_ground: '沼澤泥地', bog_mire: '毒沼泥潭', rot_stump: '腐朽菌樁',
  rampart: '城牆', alley: '小巷', bridge: '石橋', plaza: '日輪廣場', tree: '綠樹', fountain: '噴泉', house: '民宅', bldg: '建築',
  well: '水井', cart: '貨車', fence: '院牆', crate: '木貨箱', plant: '盆栽', board: '委託公告欄',
  archery_target: '演武箭靶', scarecrow: '練武稻草人', weapon_rack: '守軍武器架',
  watch_tower: '守望石塔', tower_door: '塔樓地下門', cell_bars: '地牢鐵柵欄', cell_gate: '敞開的牢門', torch_wall: '火把石壁',
  stall: '市集攤位', stable: '城市馬廄', cobbler: '鞋匠鋪', bakery: '麵包房', butcher: '肉鋪', apothecary: '藥劑鋪', bathhouse: '公共澡堂', bank: '鑄幣所與錢莊',
  carpet: '地毯', counter: '吧台', table: '木桌', barrel: '酒桶', fireplace: '壁爐', shelf: '貨架', bed: '客房木床', nightstand: '床頭櫃',
  inn: '旅店', guild: '冒險者公會', tavern: '酒館', shop: '雜貨店', temple: '神殿', gate: '城門', link: '通道', brothel: '娼館',
  smithy: '鐵匠鋪', tailor: '裁縫店', jeweler: '珠寶店', magic: '魔法物品店', informant: '情報商', tattoo: '刺青店', carver: '刻印師', adult_shop: '成人用品店', ...COSTUME_SHOP_NAMES,
  encounter: '遭遇', elite: '強敵', boss: '層主', trap: '陷阱', resource: '資源', safe: '安全房', chest: '寶箱',
  stairs_down: '往下一層', stairs_up: '往上一層', exit: '出口', quest: '委託地點',
  road: '路', waypoint: '途經', arrive: '目的地', event: '事件', merchant: '流浪商人',
  lot: '待售的房子', yard: '院子', manor: '民宅',
}

/** 地圖與場所標題用的圖示：每一種設施都要有 */
export const CELL_ICON: Partial<Record<CellKind, string>> = {
  inn: '🛏️', guild: '🏛️', tavern: '🍺', shop: '🛒', temple: '⛪', gate: '🚪', link: '➡️', brothel: '🏮',
  smithy: '⚒️', tailor: '🧵', jeweler: '💍', magic: '🔮', informant: '🕵️', tattoo: '🖋️', carver: '🔏', adult_shop: '💋', ...forCostumeShops('👗'),
  stall: '⛺', stable: '🐎', cobbler: '🥾', bakery: '🥖', butcher: '🥩', apothecary: '🧪', bathhouse: '♨️', bank: '🏦',
  bed: '🛏️', board: '📋',
  encounter: '⚔️', elite: '💀', boss: '👑', resource: '🌿', safe: '🔥', chest: '🎁',
  stairs_down: '⬇️', stairs_up: '⬆️', exit: '🚪', quest: '❗', water: '〰️',
  waypoint: '🏘️', arrive: '🏁', event: '❔', merchant: '🧳',
  lot: '🪧', manor: '🏚️',
}
// 地標的圖示（內容編輯器改了會重設）
for (const l of Object.values(landmarks)) CELL_ICON[l.id as CellKind] = l.emoji

/** 格子的名稱 */
export function cellName(kind: CellKind): string {
  return CELL_NAME[kind] ?? shopRules.types[kind as ShopType]?.name ?? landmarkDef(kind)?.name ?? ''
}

// ---- 世界設定擺的商店 ----
// 內容編輯器可以移動內建商店的位置、擺自建的商店：套用內容時算好每個區塊要改的格子，建立聚落區塊時疊上去

/** 區塊 key → 格子的 index → 改成的種類 */
let cellOverrides: Record<string, Record<number, CellKind>> = {}

export function setCellOverrides(map: Record<string, Record<number, CellKind>>) {
  cellOverrides = map
  invalidateBlocks()
}
let blocksInvalidateSeq = 0

/** 供外部快取（如 population 區塊分桶、npcMovement 拓撲快取）同步感知 contentRevision 與地標／商店覆寫變更 */
export function gridLayoutRevision(): number {
  return contentRevision() * 1048576 + blocksInvalidateSeq
}

/** 地標改了位置或增減時：清掉各區塊設施與基底地圖的快取 */
export function invalidateBlocks() {
  blocksInvalidateSeq++
  blockKinds.clear()
  baseBlocks.clear()
  spotNamesCache.clear()
  settlementBlocksCache.clear()
}
/** 各聚落區塊有哪些設施（settlementBlocks 用；換位置時清掉） */
const blockKinds = new Map<string, Set<CellKind>>()
const spotNamesCache = new Map<string, Map<CellKind, string>>()

export interface SettlementBlockInfo {
  key: string
  zone: Zone
  kinds: Set<CellKind>
  indoor?: boolean
}
const EMPTY_SETTLEMENT_BLOCKS: SettlementBlockInfo[] = []
const settlementBlocksCache = new Map<string, { rev: number; blocks: SettlementBlockInfo[] }>()

// 民宅、連體建築、城牆、樹木、噴泉、水井、貨車、院牆、桌椅等裝飾格不可通行（櫃檯／吧台 counter 無碰撞體積，可直接跨過）
const WALKABLE_BLOCKERS: CellKind[] = [
  'wall', 'water', 'manor',
  'rampart', 'tree', 'fountain', 'house', 'bldg', 'well', 'cart', 'fence', 'crate', 'plant', 'board',
  'archery_target', 'scarecrow', 'weapon_rack',
  'watch_tower', 'cell_bars', 'torch_wall',
  'table', 'barrel', 'fireplace', 'shelf', 'nightstand',
  'bush', 'rock', 'snow_tree', 'tombstone', 'dead_tree', 'battlement', 'obsidian_rock', 'rot_stump',
  'lava_pool', 'bog_mire',
]
export const WALKABLE_BLOCKER_SET = new Set<CellKind>(WALKABLE_BLOCKERS)
export const DUNGEON_LAYERS = maps.generation.dungeon.layers

// ---- 區域 ----

export function blocksFor(loc: Location): BlockDef[] {
  const custom = maps.maps[loc.id]
  if (custom) return custom.blocks
  const template = maps.templates[maps.template_by_type[loc.type] ?? 'town'] ?? maps.templates.town!
  return template.blocks
}

export function settlementKey(locationId: string, blockId: string) {
  return `${locationId}/${blockId}`
}

export function palaceName(loc: Location): string {
  return (loc.faction && maps.palace_names[loc.faction]) || '王城'
}

/** 一個地點有哪些地區（依地圖的區塊與設施） */
export function zonesOf(loc: Location): Zone[] {
  const zones = new Set<Zone>(loc.id === 'novice_village' ? ['town'] : ['town', 'outskirts'])
  for (const b of blocksFor(loc)) {
    if (b.zone) zones.add(b.zone)
    if (b.grid.some((row) => row.includes('C'))) zones.add('temple')
    if (b.grid.some((row) => row.includes('B'))) zones.add('brothel')
  }
  return [...zones]
}

/** 聚落的各區塊：區域 key、地區、有哪些設施（依 loc.id + layoutRevision 快取唯讀結構，避免每幀重複配置） */
export function settlementBlocks(loc: Location): SettlementBlockInfo[] {
  if (loc.type === 'dungeon') return EMPTY_SETTLEMENT_BLOCKS
  const rev = gridLayoutRevision()
  const cacheKey = `${loc.id}:${loc.type}`
  const hit = settlementBlocksCache.get(cacheKey)
  if (hit && hit.rev === rev) return hit.blocks
  const blocks: SettlementBlockInfo[] = blocksFor(loc).map((b) => ({
    key: settlementKey(loc.id, b.id),
    zone: b.zone ?? 'town',
    // 包含世界設定移動或擺上的商店
    kinds: kindsOfBlock(loc, b),
    ...(b.indoor ? { indoor: true } : {}),
  }))
  settlementBlocksCache.set(cacheKey, { rev, blocks })
  return blocks
}

function kindsOfBlock(loc: Location, b: BlockDef): Set<CellKind> {
  const key = settlementKey(loc.id, b.id)
  let kinds = blockKinds.get(key)
  if (!kinds) {
    kinds = new Set(buildBlock(loc, b).cells.map((c) => c.kind))
    blockKinds.set(key, kinds)
  }
  return kinds
}

/** 取得聚落裡「實際存在」的設施種類與其顯示名稱（含建築正門 doorKind 與室內格子，供自動委託精準配對） */
export function settlementSpotNames(loc: Location): Map<CellKind, string> {
  if (loc.type === 'dungeon') return new Map()
  const cached = spotNamesCache.get(loc.id)
  if (cached) return cached
  const map = new Map<CellKind, string>()
  for (const b of blocksFor(loc)) {
    const area = buildBlock(loc, b)
    for (const c of area.cells) {
      const k = effectiveKind(c)
      if (!k) continue
      const candidate = (c.name && c.name.trim()) || (c.bldg?.name && c.bldg.name.trim()) || ''
      if (!map.has(k)) {
        map.set(k, candidate || cellName(k))
      } else if (candidate && map.get(k) === cellName(k)) {
        map.set(k, candidate)
      }
    }
  }
  spotNamesCache.set(loc.id, map)
  return map
}

/** 主角現在所在的地區：站在神殿格上是神殿，其餘依區域 */
export function currentZone(state: GameState): Zone {
  const area = currentArea(state)
  if (area.kind === 'dungeon') return 'dungeon'
  if (area.kind === 'wild' || area.kind === 'road' || area.kind === 'side' || area.kind === 'special') return 'outskirts'
  if (effectiveKind(currentCell(state)) === 'temple') return 'temple'
  if (effectiveKind(currentCell(state)) === 'brothel') return 'brothel'
  return area.zone ?? 'town'
}

export function outskirtsKey(locationId: string) {
  return `${locationId}/outskirts`
}

export function layerKey(locationId: string, layer: number) {
  return `${locationId}/L${layer}`
}

/** 區域 key 的名字（不建立地圖，給「今天在哪」這類只要名字的地方用） */
export function areaKeyName(key: string): string {
  if (key.startsWith('sm/')) {
    const sm = specialMaps[key.slice(3)]
    if (!sm) return '某個特別的地方'
    const loc = sm.location ? geography.locations.find((l) => l.id === sm.location) : undefined
    return loc && !sm.name.includes(loc.name) ? `${loc.name}・${sm.name}` : sm.name
  }
  if (key.startsWith('home/')) return '某處的房子'
  const [locationId, blockId = ''] = key.split('/')
  const loc = geography.locations.find((l) => l.id === locationId)
  if (!loc) return '某個地方'
  if (blockId === 'outskirts') return `${loc.name}近郊`
  const layer = /^L(\d+)$/.exec(blockId)
  if (layer) return `${loc.name}・${maps.generation.dungeon.layers[Number(layer[1])]?.name ?? '地下城'}`
  const block = blocksFor(loc).find((b) => b.id === blockId)
  if (!block) return loc.name
  const name = block.name.split('{town}').join(loc.name).split('{palace}').join(palaceName(loc))
  return name.includes(loc.name) ? name : `${loc.name}・${name}`
}

/**
 * 聚落區塊的基底地圖：只依遊戲資料（地圖、世界設定擺的商店與地標），不依存檔，建一次就記住。
 * 房子、通道、隱藏的地標每次另外疊上去（都是換掉整格），所以每次給一份新的格子陣列，快取不會被改到。
 * 內容改了（contentRevision）或地標、商店換位置（invalidateBlocks）時重建。
 */
const baseBlocks = new Map<string, Area>()
let baseBlocksRev = -1
function baseBlock(loc: Location, block: BlockDef): Area {
  if (baseBlocksRev !== contentRevision()) {
    baseBlocks.clear()
    baseBlocksRev = contentRevision()
  }
  const key = settlementKey(loc.id, block.id)
  let base = baseBlocks.get(key)
  if (!base) baseBlocks.set(key, (base = buildBlock(loc, block)))
  return { ...base, cells: base.cells.slice() }
}

/** 固定地圖的區塊（由資料建立，不存檔）；overlay 為 false 時不疊世界設定擺的商店 */
function buildBlock(loc: Location, block: BlockDef, overlay = true): Area {
  if (block.indoor) block = { ...block, grid: interiorGrid(loc.id, loc.region, block.id, block.grid) }
  const width = block.grid[0]!.length
  const height = block.grid.length
  const cells: Cell[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ch = block.grid[y]![x] ?? '#'
      if (/[1-9]/.test(ch)) {
        const target = block.links?.[ch]
        const targetBlock = blocksFor(loc).find((b) => b.id === target)
        const pos = targetBlock ? findChar(targetBlock, ch) : null
        cells.push(pos && target ? { kind: 'link', link: { area: settlementKey(loc.id, target), ...pos } } : { kind: 'wall' })
      } else if (block.doors?.[ch]) {
        const door = block.doors[ch]!
        const targetBlock = blocksFor(loc).find((b) => b.id === door.target)
        const pos = targetBlock ? findChar(targetBlock, ch) : null
        cells.push(pos ? {
          kind: 'link',
          link: { area: settlementKey(loc.id, door.target), ...pos },
          dir: door.dir ?? (block.indoor ? 'out' : 'in'),
          ...(door.kind ? { doorKind: door.kind } : {}),
          ...(door.label ? { name: door.label } : {}),
        } : { kind: 'wall' })
      } else {
        const kind = maps.legend[ch]?.kind ?? 'wall'
        cells.push(kind === 'chest' ? { kind: 'chest', level: 1 } : { kind })
      }
    }
  }
  // 多格連體建築（支援任意 L 型、凸字形或矩形）：以四向鄰接自動拼接屋脊／側簷／外牆，只有唯一正門可進入
  for (const bd of block.buildings ?? []) {
    const coords: [number, number][] = bd.cells
      ? bd.cells
      : (() => {
          const out: [number, number][] = []
          const x0 = bd.x ?? 0, y0 = bd.y ?? 0, w = bd.w ?? 0, h = bd.h ?? 0
          for (let ry = 0; ry < h; ry++) for (let rx = 0; rx < w; rx++) out.push([x0 + rx, y0 + ry])
          return out
        })()
    const set = new Set(coords.map(([bx, by]) => `${bx},${by}`))
    for (const [bx, by] of coords) {
      if (bx < 0 || by < 0 || bx >= width || by >= height) continue
      const i = by * width + bx
      const isDoor = !!bd.door && bd.door.x === bx && bd.door.y === by
      const hasN = set.has(`${bx},${by - 1}`)
      const hasS = set.has(`${bx},${by + 1}`)
      const hasW = set.has(`${bx - 1},${by}`)
      const hasE = set.has(`${bx + 1},${by}`)
      const part: NonNullable<Cell['bldg']>['part'] = isDoor
        ? 'door'
        : !hasS
          ? (!hasW ? 'wall_l' : !hasE ? 'wall_r' : 'wall_c')
          : !hasN
            ? (!hasW ? 'roof_tl' : !hasE ? 'roof_tr' : 'roof_t')
            : (!hasW ? 'roof_l' : !hasE ? 'roof_r' : 'roof_c')
      const meta: NonNullable<Cell['bldg']> = { id: bd.id, name: bd.name, roof: bd.roof, part, ...(bd.door ? { hasDoor: true } : {}) }
      if (isDoor) {
        cells[i] = { ...cells[i]!, bldg: meta }
      } else {
        cells[i] = { kind: 'bldg', name: bd.name, bldg: meta }
      }
    }
  }
  // 晨光城藥劑鋪北側原木箱堵住唯一不經寶箱的巷口；留出路面，不改動室內或其他城市。
  if (loc.id === 'dawnlight' && block.id === 'gate' && cells[17 * width + 20]?.kind === 'crate') {
    cells[17 * width + 20] = { kind: 'floor' }
  }
  const key = settlementKey(loc.id, block.id)
  const over = overlay ? cellOverrides[key] : undefined
  for (const [i, kind] of Object.entries(over ?? {})) if (cells[Number(i)]) cells[Number(i)] = { kind }
  // 城鎮的特色地標：擺在道路上（被別的東西佔住時不顯示）
  for (const l of Object.values(landmarks)) {
    if (l.at.area !== key || l.at.x >= width || l.at.y >= height) continue
    const i = l.at.y * width + l.at.x
    if (cells[i]?.kind === 'floor') cells[i] = { kind: l.id as CellKind }
  }
  // 每個城市／城鎮的城門口都擺放一座公會委託公告欄（不堵路、不重複）
  // Keep the central walkway clear and align the board with the street model.
  if (key === 'novice_village/square' && cells[21*width+12]?.kind === 'floor') cells[21*width+12] = {kind:'board'}
  if (!block.indoor) placeGateNoticeBoard(cells, width, height, block.lots)
  return {
    key: settlementKey(loc.id, block.id),
    location: loc.id,
    name: block.name.split('{town}').join(loc.name).split('{palace}').join(palaceName(loc)),
    kind: 'settlement',
    ...(block.zone && block.zone !== 'town' ? { zone: block.zone } : {}),
    ...(block.indoor ? { indoor: true } : {}),
    width, height, cells,
  }
}

/**
 * 每個城市／城鎮的城門區（含 gate 格且非室內）在城門旁自動擺設一座公會委託公告欄（board）：
 * - 若城門附近 4 格內已經有 board，不重複擺放；
 * - 僅挑純平地（kind === 'floor' 且無建築／特殊屬性），並透過 BFS 確保放置後不切斷任何原本可達格子的連通性；
 * - 優先貼近城門（1–2 格內，進城即可互動）且靠牆／靠邊，避免擋在正中道路上。
 */
function placeGateNoticeBoard(cells: Cell[], width: number, height: number, lots: LotDef[] = []): void {
  // Lots become walkable after the notice board has been placed. Keep their exits open.
  const reserved = new Set(lots.map(({ street }) => street.y * width + street.x))
  const gates: { x: number; y: number }[] = []
  const boards: { x: number; y: number }[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = cells[y * width + x]?.kind
      if (k === 'gate') gates.push({ x, y })
      else if (k === 'board') boards.push({ x, y })
    }
  }
  if (!gates.length) return
  if (boards.some((b) => gates.some((g) => Math.max(Math.abs(b.x - g.x), Math.abs(b.y - g.y)) <= 4))) return

  const reachableFromGate = (blockedIdx: number): Set<number> => {
    const startIdx = gates[0]!.y * width + gates[0]!.x
    const seen = new Set<number>([startIdx])
    const q = [startIdx]
    for (let head = 0; head < q.length; head++) {
      const cur = q[head]!
      const cx = cur % width
      const cy = (cur - cx) / width
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
        const ni = ny * width + nx
        if (ni === blockedIdx || seen.has(ni)) continue
        if (!walkable(cells[ni])) continue
        seen.add(ni)
        q.push(ni)
      }
    }
    return seen
  }

  const baseReach = reachableFromGate(-1)
  const candidates: { idx: number; x: number; y: number; dist: number; isFloor: number; wallAdj: number; sideBias: number }[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      const c = cells[idx]
      if (reserved.has(idx) || !c || (c.kind !== 'floor' && c.kind !== 'alley') || c.bldg || c.link || c.storyNode || c.name) continue
      let minDist = Infinity
      let nearestGate = gates[0]!
      for (const g of gates) {
        const d = Math.max(Math.abs(x - g.x), Math.abs(y - g.y))
        if (d < minDist) {
          minDist = d
          nearestGate = g
        }
      }
      if (minDist < 1 || minDist > 6) continue
      // Reserve the full approach, including both lanes of a double gate.
      if (gates.some(g => Math.min(g.x, width-1-g.x) < Math.min(g.y, height-1-g.y)
        ? g.y === y : g.x === x)) continue
      let wallAdj = 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= width || ny < 0 || ny >= height || !walkable(cells[ny * width + nx])) wallAdj++
      }
      const sideBias = Math.abs(y - nearestGate.y)
      candidates.push({ idx, x, y, dist: minDist, isFloor: c.kind === 'floor' ? 1 : 0, wallAdj, sideBias })
    }
  }
  candidates.sort((a, b) => Number(a.dist > 4) - Number(b.dist > 4) || b.isFloor - a.isFloor || a.dist - b.dist || b.wallAdj - a.wallAdj || a.sideBias - b.sideBias || a.y - b.y || a.x - b.x)

  for (const cand of candidates) {
    const after = reachableFromGate(cand.idx)
    const expectedSize = baseReach.has(cand.idx) ? baseReach.size - 1 : baseReach.size
    if (after.size === expectedSize) {
      cells[cand.idx] = { kind: 'board' }
      return
    }
  }
}

function findChar(block: BlockDef, ch: string): { x: number; y: number } | null {
  for (let y = 0; y < block.grid.length; y++) {
    const x = block.grid[y]!.indexOf(ch)
    if (x >= 0) return { x, y }
  }
  return null
}

/** 取得區域：固定地圖即時建立，隨機區域從存檔讀取。 */
export function getArea(state: GameState, key: string): Area {
  // 特殊地圖：存在存檔裡（定義改過時重新生成），每次都依旗標套上通道與城內除害委託目標怪
  if (key.startsWith('sm/')) return overlayTownPestQuests(state, placeLandmarks(state, overlayConnections(state, specialArea(state, key.slice(3)))))
  const stored = state.areas?.[key]
  if (stored) {
    expireAllSkirmishes(state)
    return stored.kind === 'wild' ? overlayConnections(state, stored) : stored
  }
  // 近郊尚未生成但從世界 Boss 特殊地圖等相連區域返回時自動補建
  if (key.endsWith('/outskirts')) {
    const loc = locationById(key.slice(0, -'/outskirts'.length))
    const area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
    storeArea(state, area)
    return overlayConnections(state, area)
  }
  // 玩家的房子：存在房子的資料裡
  if (key.startsWith('home/')) {
    const area = homeById(state, key.split('/')[1]!)?.areas[key]
    if (!area) throw new Error(`unknown area: ${key}`)
    return area
  }
  // 城外附屬莊園（獨立 2.5D 室外／主宅多層室內地圖，見 engine/manor.ts）
  if (isManorAreaKey(key)) {
    const area = manorArea(key)
    if (!area) throw new Error(`unknown area: ${key}`)
    storeArea(state, area)
    return area
  }
  // 緋夢樂園入口廣場通往各主題園區的虛擬連結鍵（dungeon/<parkId>）
  const park = parkOfLink(key)
  if (park) {
    const loc = locationById(park)
    const first = dungeonFirstLayer(loc.id)
    const lk = layerKey(loc.id, first)
    const existing = state.areas?.[lk]
    if (existing) return existing
    return withRng(state, (rng) => generateLayer(state, loc, first, rng))
  }
  const [locationId, blockId] = key.split('/') as [string, string]
  const loc = locationById(locationId)
  const block = blocksFor(loc).find((b) => b.id === blockId)
  if (!block) throw new Error(`unknown area: ${key}`)
  // 待售的空地與買下的房子（依存檔，疊在固定地圖上）；特殊地圖的通道（依旗標）；酒館地窖巨鼠等城內討伐委託怪
  return overlayTownPestQuests(state, hideOpenedChests(state, hideLandmarks(state, overlayConnections(state, overlayLots(state, baseBlock(loc, block))))))
}

/**
 * 地標還沒出現：開放條件勾了「條件成立前不顯示」，劇情旗標又不符合；
 * 只有場景的地標（沒有參訪、探索、打工），一個場景都不出現時也不出現（內容篩選關掉、體型不符、一定在場的人死了）；
 * 沒勾「條件成立前不顯示」的（例如打工線的委託人所在），還有接得到或進行中的特殊任務要用到時照常出現，任務點才走得到
 */
export function landmarkHidden(state: GameState, l: LandmarkDef): boolean {
  const o = l.open
  if (o?.hidden && !condMet(state, { ...(o.flags ? { flags: o.flags } : {}), ...(o.flags_none ? { flags_none: o.flags_none } : {}) })) return true
  if (!l.scenes?.length || l.visit || l.explore || l.work || l.scenes.some((sc) => sceneShown(state, sc))) return false
  // 有老師（固定 NPC 的 mentor）待在這裡：照常出現，找得到人受訓（docs/LEWD_STATS.md 第 6.1 節）
  if (namedNpcs.some((n) => n.landmark === l.id && n.mentor?.perks.length)) return false
  // 沒勾的（打工線的委託人所在、完成之後才有場景的地標）：還有接得到或進行中的任務要用到時留著，任務點才走得到
  return !!o?.hidden || !storyNeedsLandmark(state, l.id)
}

let landmarksByAreaCache: { rev: number; map: Map<string, LandmarkDef[]>; clean: WeakSet<Area> } | undefined
function getLandmarksIndex() {
  const rev = contentRevision()
  if (landmarksByAreaCache?.rev !== rev) {
    const map = new Map<string, LandmarkDef[]>()
    for (const l of Object.values(landmarks)) {
      let arr = map.get(l.at.area)
      if (!arr) map.set(l.at.area, arr = [])
      arr.push(l)
    }
    landmarksByAreaCache = { rev, map, clean: new WeakSet() }
  }
  return landmarksByAreaCache
}

/**
 * 特殊地圖裡的地標（例如地下街的黑市）：特殊地圖存在存檔裡，每次讀取時依現在的設定擺上或拿掉；
 * 只擺在空地上，還沒出現的還原成空地（地標搬走、刪掉時也還原）
 */
function placeLandmarks(state: GameState, area: Area): Area {
  const idx = getLandmarksIndex()
  const list = idx.map.get(area.key)
  if (!list?.length && idx.clean.has(area)) return area
  let hasLmCell = false
  for (let i = 0; i < area.cells.length; i++) {
    const kind = area.cells[i]!.kind
    if (!kind.startsWith('lm_')) continue
    const l = landmarkDef(kind)
    if (!l || l.at.area !== area.key || l.at.y * area.width + l.at.x !== i) area.cells[i] = { kind: 'floor' }
    else hasLmCell = true
  }
  if (list?.length) {
    for (const l of list) {
      if (l.at.x >= area.width || l.at.y >= area.height) continue
      const i = l.at.y * area.width + l.at.x
      const kind = area.cells[i]?.kind
      if (kind === 'floor' && !landmarkHidden(state, l)) area.cells[i] = { kind: l.id as CellKind }
      else if (kind === l.id && landmarkHidden(state, l)) area.cells[i] = { kind: 'floor' }
    }
  } else if (!hasLmCell) {
    idx.clean.add(area)
  }
  return area
}

/** 聚落與室內地圖已開啟的寶箱直接消失（還原成普通地板／街道） */
export function openedChestFlag(areaKey: string, x: number, y: number): string {
  return `opened:${areaKey}:${x},${y}`
}

export function searchedPropFlag(areaKey: string, x: number, y: number): string {
  return `searched:${areaKey}:${x},${y}`
}

function hideOpenedChests(state: GameState, area: Area): Area {
  const flags = state.flags
  if (!flags) return area
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const i = y * area.width + x
      if (area.cells[i]?.kind === 'chest' && flags[openedChestFlag(area.key, x, y)]) {
        area.cells[i] = { kind: 'floor' }
      }
    }
  }
  return area
}

/** 還沒出現的地標還原成道路 */
function hideLandmarks(state: GameState, area: Area): Area {
  for (const l of Object.values(landmarks)) {
    if (l.at.area !== area.key || !landmarkHidden(state, l)) continue
    const i = l.at.y * area.width + l.at.x
    if (area.cells[i]?.kind === l.id) area.cells[i] = { kind: 'floor' }
  }
  return area
}

export function cellAt(area: Area, x: number, y: number): Cell | undefined {
  if (x < 0 || y < 0 || x >= area.width || y >= area.height) return undefined
  return area.cells[y * area.width + x]
}

export function findKind(area: Area, kind: CellKind): { x: number; y: number } | null {
  let i = area.cells.findIndex((c) => c.kind === kind)
  if (i < 0) i = area.cells.findIndex((c) => c.doorKind === kind)
  return i < 0 ? null : { x: i % area.width, y: Math.floor(i / area.width) }
}

/** 若存檔座標因地圖擴建／改版落入建築牆體或不可通行格，自動 BFS 挪至最近的可通行開放街道格，防止主角被建築活埋消失 */
function rescueBlockedPosition(state: GameState, area: Area) {
  const p = state.position
  if (!p || p.area !== area.key || area.kind === 'road') return
  const cur = cellAt(area, p.x, p.y)
  if (cur && walkable(cur)) return
  const sx = Math.max(0, Math.min(area.width - 1, p.x))
  const sy = Math.max(0, Math.min(area.height - 1, p.y))
  const q: [number, number][] = [[sx, sy]]
  const seen = new Set<number>([sy * area.width + sx])
  while (q.length) {
    const [cx, cy] = q.shift()!
    const c = cellAt(area, cx, cy)
    if (c && walkable(c) && !c.bldg) {
      p.x = cx
      p.y = cy
      return
    }
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height) continue
      const idx = ny * area.width + nx
      if (seen.has(idx)) continue
      seen.add(idx)
      q.push([nx, ny])
    }
  }
  const gate = findKind(area, 'gate') ?? findKind(area, 'floor')
  if (gate) {
    p.x = gate.x
    p.y = gate.y
  }
}

export function currentArea(state: GameState): Area {
  const area = getArea(state, position(state).area)
  rescueBlockedPosition(state, area)
  return area
}

export function position(state: GameState): Position {
  if (!state.position) enterLocation(state)
  return state.position!
}

export function currentCell(state: GameState): Cell {
  const p = position(state)
  return cellAt(currentArea(state), p.x, p.y) ?? { kind: 'floor' }
}

/** 該格代表的實質設施種類：站在建築正門（link + doorKind）時直接視為對應設施，方便免進室內快捷辦事 */
export function effectiveKind(cell: Cell): CellKind {
  return cell.doorKind ?? cell.kind
}

export function currentFacilityKind(state: GameState): CellKind {
  return effectiveKind(currentCell(state))
}

/** O(1) 迷霧索引快取：按 area.revealed 陣列同步增量維護 Set，避開野外 60fps 與每步 O(N) includes() 掃描 */
const revealedSetCache = new WeakMap<number[], { len: number; set: Set<number> }>()

function getRevealedSet(arr: number[]): Set<number> {
  const len = arr.length
  let entry = revealedSetCache.get(arr)
  if (!entry || entry.len > len) {
    entry = { len, set: new Set(arr) }
    revealedSetCache.set(arr, entry)
    return entry.set
  }
  if (entry.len < len) {
    for (let i = entry.len; i < len; i++) {
      entry.set.add(arr[i]!)
    }
    entry.len = len
  }
  return entry.set
}

export function isRevealed(area: Area, x: number, y: number): boolean {
  // 聚落與旅途整張看得到（旅途的事件出發時就擲好了）；安全的室內（地標的內部）也是
  if (area.kind === 'settlement' || area.kind === 'home' || area.kind === 'road' || area.key.startsWith('camp/') || isManorAreaKey(area.key) || isRoom(area)) {
    return true
  }
  const arr = area.revealed
  if (!arr || !arr.length) return false
  return getRevealedSet(arr).has(y * area.width + x)
}

/** 安全的室內（特殊地圖勾了 peaceful，例如地標的內部）：一進去就看得到整間 */
function isRoom(area: Area): boolean {
  return area.kind === 'special' && !!specialMaps[area.special ?? '']?.peaceful
}

/**
 * 人在聚落裡嗎（懷孕的生產、苗床的產仔、只在聚落裡的事件）：在聚落的地點，而且站在城裡、自己的房子或城裡的室內，
 * 近郊、地下城、旅途都不算
 */
export function inSettlementArea(state: GameState): boolean {
  if (state.road || state.expedition) return false
  if (!isSettlement(locationById(state.location))) return false
  if (!state.position) return true
  const area = currentArea(state)
  return area.kind === 'settlement' || area.kind === 'home' || isRoom(area)
}

export function reveal(area: Area, x: number, y: number, radius = 1) {
  if (area.kind === 'settlement' || area.kind === 'home' || area.key.startsWith('camp/') || isManorAreaKey(area.key) || isRoom(area)) return
  let arr = area.revealed
  if (!arr) {
    arr = []
    area.revealed = arr
  }
  const set = getRevealedSet(arr)
  const added: number[] = []
  const w = area.width
  const h = area.height
  const minY = Math.max(0, y - radius)
  const maxY = Math.min(h - 1, y + radius)
  const minX = Math.max(0, x - radius)
  const maxX = Math.min(w - 1, x + radius)
  for (let cy = minY; cy <= maxY; cy++) {
    const rowOff = cy * w
    for (let cx = minX; cx <= maxX; cx++) {
      const idx = rowOff + cx
      if (!set.has(idx)) {
        set.add(idx)
        added.push(idx)
      }
    }
  }
  // 走過已探索的舊路時零寫入、零響應式失效；僅在揭開新迷霧時增量追加
  if (!added.length) return
  arr.push(...added)
  const entry = revealedSetCache.get(arr)
  if (entry) entry.len = arr.length
}

/** 拿掉生成的區域（離開地點、出發旅行）；特殊地圖保留在存檔裡 */
export function clearAreas(state: GameState) {
  // 走過的野外：把揭開過的格子記進存檔，固定地圖下次進來不用重新摸黑認路
  for (const area of Object.values(state.areas ?? {})) {
    if (area.kind !== 'wild' || !outskirtsDef(area.location) || !area.revealed?.length) continue
    state.explored ??= {}
    const prev = new Set(state.explored[area.key] ?? [])
    for (const i of area.revealed) prev.add(i)
    state.explored[area.key] = [...prev]
  }
  state.areas = Object.fromEntries(Object.entries(state.areas ?? {}).filter(([k]) => k.startsWith('sm/')))
}

export function storeArea(state: GameState, area: Area) {
  state.areas ??= {}
  state.areas[area.key] = area
}

/** 聚落的固定區塊（不需要存檔；不是聚落區塊時為 undefined） */
export function settlementArea(key: string, overlay = true): Area | undefined {
  const [locationId, blockId] = key.split('/') as [string, string]
  const loc = geography.locations.find((l) => l.id === locationId)
  if (!loc || loc.type === 'dungeon') return undefined
  const block = blocksFor(loc).find((b) => b.id === blockId)
  return block ? buildBlock(loc, block, overlay) : undefined
}

/** 這座聚落的酒館格子（寄放夥伴、離隊的人等在這裡）；沒有酒館或不是聚落時為 undefined */
export function tavernSpot(locationId: string): { area: string; x: number; y: number } | undefined {
  const loc = geography.locations.find((l) => l.id === locationId)
  if (!loc || loc.type === 'dungeon') return undefined
  for (const b of settlementBlocks(loc)) {
    if (!b.kinds.has('tavern')) continue
    const area = settlementArea(b.key)
    const at = area && findKind(area, 'tavern')
    if (at) return { area: b.key, ...at }
  }
  return undefined
}

/** 聚落所有區塊的 key */
export function blockKeys(locationId: string): string[] {
  return blocksFor(locationById(locationId)).map((b) => settlementKey(locationId, b.id))
}

/** 站到聚落裡第一個指定種類的設施上（測試與事件用） */
export function standOn(state: GameState, kind: CellKind): boolean {
  const keys = locationById(state.location).type === 'dungeon' ? [currentArea(state).key] : blockKeys(state.location)
  for (const key of keys) {
    const area = getArea(state, key)
    const i = area.cells.findIndex((c) => c.kind === kind)
    if (i >= 0) {
      placeAt(state, area, i % area.width, Math.floor(i / area.width))
      return true
    }
  }
  // 擺在特殊地圖裡的地標（例如地下街的黑市）：走進那張地圖、站上去
  const l = landmarkDef(kind)
  if (l && l.location === state.location && l.at.area.startsWith('sm/')) {
    const area = getArea(state, l.at.area)
    if (cellAt(area, l.at.x, l.at.y)?.kind !== kind) return false
    enterSpecial(state, l.at.area.slice(3))
    placeAt(state, getArea(state, l.at.area), l.at.x, l.at.y)
    return true
  }
  // 擺在這座城的特殊地圖裡的商店（例如地下街的拘束具店）
  for (const [id, def] of Object.entries(specialMaps)) {
    if (def.location !== state.location) continue
    const s = def.shops?.find((x) => (shopRules.types[x.shop as ShopType]?.custom ? x.shop : shopRules.types[x.shop as ShopType]?.cell) === kind)
    if (!s) continue
    enterSpecial(state, id)
    placeAt(state, getArea(state, specialKey(id)), s.x, s.y)
    return true
  }
  return false
}

export function placeAt(state: GameState, area: Area, x: number, y: number) {
  state.position = { area: area.key, x, y }
  reveal(area, x, y, sight(state, area))
  noteSpot(state, area, cellAt(area, x, y))
}

// ---- 走過的地方（交給 AI 的前後銜接，見 narrator/continuity.ts） ----

const SPOT_KINDS = new Set<string>(['inn', 'guild', 'tavern', 'shop', 'temple', 'gate', 'brothel', 'smithy', 'tailor', 'jeweler', 'magic', 'informant', 'tattoo', 'carver', 'adult_shop', ...COSTUME_SHOPS, 'lot', 'manor', 'merchant'])
const TRAIL_MAX = 12

/** 站的地方叫什麼：區域名稱，站在設施或地標上時加上它的名字 */
export function spotName(area: Area, cell?: Cell): string {
  const kind = cell?.kind
  const named = kind && (SPOT_KINDS.has(kind) || shopRules.types[kind as ShopType]?.custom || landmarkDef(kind)) ? cellName(kind) : ''
  return named ? `${area.name}・${named}` : area.name
}

/** 換了地方時記一筆（只留最近幾筆） */
function noteSpot(state: GameState, area: Area, cell?: Cell) {
  if (area.kind === 'road') return
  const spot = spotName(area, cell)
  const trail = (state.trail ??= [])
  if (trail.at(-1)?.spot === spot) return
  trail.push({ time: { ...state.time }, location: area.location, spot })
  if (trail.length > TRAIL_MAX) trail.splice(0, trail.length - TRAIL_MAX)
}

/** 寶箱有沒有上鎖（依這一層的 chest_lock） */
function chestLock(rng: Rng, spec: LayerGen): { lock?: number } {
  return spec.chest_lock && rng.chance(spec.chest_lock[0]) ? { lock: spec.chest_lock[1] } : {}
}

/** 看得到幾格：地下城與臨時地圖帶著照明類的工具看得更遠 */
export function sight(state: GameState, area: Area): number {
  return sightIn(state, area)
}

/** 抵達地點（旅行後或開新遊戲）：城鎮站在城門，冒險區域站在周邊的入口。 */
export function enterLocation(state: GameState) {
  const loc = locationById(state.location)
  // 隊伍中同行的夥伴也實際到訪過這座城鎮／地下城：記錄到其曾去過的地方，日後離隊寫近況有據可查
  for (const m of state.party) {
    if (m.isPlayer || m.status.includes('away')) continue
    recordNpcVisitedPlace(state, m.id, {
      locationId: loc.id,
      placeName: loc.name,
      venue: loc.type === 'dungeon' ? 'dungeon' : 'town',
      lastDay: state.time.day,
    }, { force: true })
  }
  // 隨機區域在離開後作廢，下次進入重新生成（特殊地圖保留）
  clearAreas(state)
  if (loc.type === 'dungeon') {
    // 進入地下城：開始一趟新的探索
    startExpedition(state, loc.id)
    const first = dungeonFirstLayer(loc.id)
    const area = withRng(state, (rng) => generateLayer(state, loc, first, rng))
    storeArea(state, area)
    reachLayer(state, first)
    const entry = findKind(area, 'exit')!
    spawnVisitors(state, area, entry)
    ensureRandomAdventurerSquads(state, area, entry)
    placeAt(state, area, entry.x, entry.y)
    return
  }
  delete state.expedition
  // 去過的城鎮（冒險筆記「可以接」只列去過的城的公會與情報商；engine/storyBoard.ts）
  if (!(state.visitedTowns ??= []).includes(loc.id)) state.visitedTowns.push(loc.id)
  const blocks = blocksFor(loc)
  const gateBlock = blocks.find((b) => b.grid.some((row) => row.includes('E'))) ?? blocks[0]!
  const area = buildBlock(loc, gateBlock)
  const gate = findKind(area, 'gate') ?? { x: 1, y: 1 }
  placeAt(state, area, gate.x, gate.y)
}

// ---- 隨機生成 ----

/** 可安全投放委託點、怪物、採集點與事件的可通行空地種類（涵蓋隨機圖 floor 與所有手繪近郊／地形空地） */
export const OPEN_GROUND_KINDS = new Set<CellKind>([
  'floor', 'grass', 'tallgrass', 'trail', 'sand', 'snow',
  'grave_ground', 'castle_floor', 'ash_ground', 'swamp_ground',
])

/** 從指定起點格出發，經由可通行格與出入口可到達的所有格子索引（供近郊／地下城／特殊地圖投放目標點避開孤島死角） */
export function reachableCellIndices(area: Area, starts: number[]): Set<number> {
  const vis = new Set<number>()
  const queue: number[] = []
  const total = area.width * area.height
  for (const s of starts) {
    if (s < 0 || s >= total || vis.has(s)) continue
    vis.add(s)
    queue.push(s)
  }
  while (queue.length) {
    const cur = queue.shift()!
    const cx = cur % area.width
    const cy = Math.floor(cur / area.width)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height) continue
      const ni = ny * area.width + nx
      if (vis.has(ni)) continue
      const c = area.cells[ni]
      if (!c) continue
      if (
        c.kind === 'quest' ||
        walkable(c) ||
        c.kind === 'link' ||
        c.kind === 'exit' ||
        c.kind === 'gate' ||
        c.kind === 'stairs_up' ||
        c.kind === 'stairs_down'
      ) {
        vis.add(ni)
        queue.push(ni)
      }
    }
  }
  return vis
}

function randomCells(rng: Rng, area: Area, count: number, exclude: Set<number>): number[] {
  let reachable: Set<number> | undefined
  if (area.kind === 'wild') {
    const exits = area.cells.map((c, i) => (c.kind === 'exit' ? i : -1)).filter((i) => i >= 0)
    if (exits.length) reachable = reachableCellIndices(area, exits)
  }
  const free = area.cells
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => OPEN_GROUND_KINDS.has(c.kind) && !c.questId && !c.storyNode && !exclude.has(i) && (!reachable || reachable.has(i)))
    .map(({ i }) => i)
  const picked: number[] = []
  while (picked.length < count && free.length > 0) picked.push(free.splice(rng.int(0, free.length - 1), 1)[0]!)
  return picked
}

function between(rng: Rng, [lo, hi]: [number, number]) {
  return rng.int(lo, hi)
}

/** 城鎮近郊：開闊的荒野，散落遭遇與資源，下方中央是回城的城門。 */
export function generateOutskirts(state: GameState, loc: Location, rng: Rng): Area {
  const def = outskirtsDef(loc.id)
  if (def) return generateFixedOutskirts(state, loc, def, rng)
  const g = maps.generation.wild
  const [width, height] = g.size
  const cells: Cell[] = Array.from({ length: width * height }, () => ({ kind: rng.chance(g.obstacles) ? 'wall' : 'floor' }) as Cell)
  const area: Area = {
    key: outskirtsKey(loc.id), location: loc.id, name: `${loc.name}近郊`, kind: 'wild',
    width, height, cells, revealed: [], day: state.time.day,
  }
  const gateIndex = (height - 1) * width + Math.floor(width / 2)
  cells[gateIndex] = { kind: 'exit' }
  // 從城門往上開一條路到地圖中央，避免城門被隨機障礙物圍住、整張圖只剩幾格能走
  for (let y = height - 2; y >= Math.floor(height / 2); y--) cells[y * width + Math.floor(width / 2)] = { kind: 'floor' }
  ensureConnected(area, gateIndex)
  const used = new Set([gateIndex, gateIndex - width])
  const table = wildEncounters(loc.region)
  for (const i of randomCells(rng, area, between(rng, g.encounters), used)) {
    cells[i] = { kind: 'encounter', group: rng.pick(table) }
    used.add(i)
  }
  // 野外也會隨機刷新 1–2 隻精英怪（在地圖上以帶精英標記的怪物立繪卡牌漫遊）
  if (table.length) {
    const eliteCount = rng.int(1, 2)
    for (const i of randomCells(rng, area, eliteCount, used)) {
      cells[i] = { kind: 'elite', group: strongestPlusOne(table) }
      used.add(i)
    }
  }
  for (const i of randomCells(rng, area, between(rng, g.resources), used)) {
    cells[i] = { kind: 'resource', item: rng.pick(g.resource_items) }
    used.add(i)
  }
  ensureQuestMarkers(state, area, rng)
  ensureQuestTargets(state, area, rng, table)
  ensureStoryMarkers(state, area, rng)
  ensureIntelPoints(state, area, rng)
  ensureRandomAdventurerSquads(state, area, { x: Math.floor(width / 2), y: height - 1 })
  return area
}

const outskirtsLayoutCache = new Map<string, Area | null>()

/** 純唯讀建立固定近郊地形（不消耗亂數、不寫入 state.areas），供 NPC 實體出城／回城尋路使用。 */
export function outskirtsLayoutArea(loc: Location): Area | null {
  if (outskirtsLayoutCache.has(loc.id)) return outskirtsLayoutCache.get(loc.id)!
  const def = outskirtsDef(loc.id)
  if (!def) {
    outskirtsLayoutCache.set(loc.id, null)
    return null
  }
  const legend = { ...outskirtsLegend, ...(def.legend ?? {}) }
  const width = Math.max(...def.grid.map((r) => r.length))
  const height = def.grid.length
  const cells = def.grid.flatMap((row) =>
    Array.from({ length: width }, (_, x): Cell => {
      const ch = row[x] ?? '#'
      if (ch === 'M' || ch === 'S' || ch === 'X' || ch === 'R' || ch === 'C' || ch === 'T') return { kind: 'grass' }
      return { kind: (legend[ch] ?? 'wall') as CellKind }
    }),
  )
  const area: Area = {
    key: outskirtsKey(loc.id),
    location: loc.id,
    name: `${loc.name}・${def.name}`,
    kind: 'wild',
    width,
    height,
    cells,
    revealed: [],
    lighting: def.lighting ?? 'daylight',
  }
  outskirtsLayoutCache.set(loc.id, area)
  return area
}

/**
 * 固定地形的近郊（data/world/outskirts.json）：整張圖手繪，每次進來長得一樣。
 * M／S 是刷怪點（M 每次進圖按 spawn_rate 重生、S 換天重生）、X 強敵、T 陷阱、R 採集點、C 寶箱。
 */
function generateFixedOutskirts(state: GameState, loc: Location, def: OutskirtsMapDef, rng: Rng): Area {
  const legend = { ...outskirtsLegend, ...(def.legend ?? {}) }
  const spec = DUNGEON_LAYERS[0]!
  const table = wildEncounters(loc.region)
  const items = def.resource_items?.length ? def.resource_items : maps.generation.wild.resource_items
  const chestLevel = Math.max(1, ...table.flat().map(([id]) => enemies[id]?.level ?? 1))
  const content = (ch: string): Cell => {
    switch (ch) {
      case 'M': return table.length ? { kind: 'encounter', group: rng.pick(table), spawn: 'fixed' } : { kind: 'grass' }
      case 'S': return table.length ? { kind: 'encounter', group: rng.pick(table), spawn: 'random' } : { kind: 'grass' }
      case 'X': return table.length ? { kind: 'elite', group: strongestPlusOne(table) } : { kind: 'grass' }
      case 'T': return { kind: 'trap' }
      case 'R': return { kind: 'resource', item: rng.pick(items) }
      case 'C': return { kind: 'chest', level: chestLevel, ...chestLock(rng, spec) }
      default: return { kind: (legend[ch] ?? 'wall') as CellKind }
    }
  }
  const width = Math.max(...def.grid.map((r) => r.length))
  const height = def.grid.length
  const cells = def.grid.flatMap((row) => Array.from({ length: width }, (_, x) => content(row[x] ?? '#')))
  const key = outskirtsKey(loc.id)
  const area: Area = {
    key, location: loc.id, name: `${loc.name}・${def.name}`, kind: 'wild',
    width, height, cells, revealed: [...(state.explored?.[key] ?? [])],
    day: state.time.day, lighting: def.lighting ?? 'daylight',
  }
  ensureQuestMarkers(state, area, rng)
  ensureQuestTargets(state, area, rng, table)
  ensureStoryMarkers(state, area, rng)
  ensureIntelPoints(state, area, rng)
  ensureRandomAdventurerSquads(state, area, findKind(area, 'exit'))
  return area
}

/**
 * 近郊固定地圖的怪物刷新：固定刷怪點每次進圖按 spawn_rate 重生，隨機刷怪點與採集點換天恢復、陷阱重新裝好。
 * 寶箱不重生（避免反覆刷錢）。
 */
export function respawnOutskirts(state: GameState, area: Area, rng: Rng, newDay: boolean) {
  const def = outskirtsDef(area.location)
  if (area.kind !== 'wild' || !def) return
  const table = wildEncounters(locationById(area.location).region)
  const items = def.resource_items?.length ? def.resource_items : maps.generation.wild.resource_items
  const rate = def.spawn_rate ?? 0.8
  for (const c of area.cells) {
    if (c.kind === 'encounter' && c.spawn === 'fixed') {
      if (c.done && table.length && rng.chance(rate)) {
        c.done = false
        c.group = rng.pick(table)
      }
    } else if (!newDay) continue
    else if (c.kind === 'encounter' && c.spawn === 'random') {
      if (table.length) { c.done = false; c.group = rng.pick(table) }
    } else if (c.kind === 'resource') {
      c.done = false
      c.item = rng.pick(items)
    } else if (c.kind === 'trap') {
      c.done = false
    }
  }
}

/**
 * 帶著材料或掉落委託進入這一區時，確保有足量的採集點與戰鬥點：
 * 已有的（還沒採、還沒打的）先算進去，不夠時把空地改成採集點或遭遇（遭遇用遭遇表裡有這隻怪物的一組）。
 */
export function ensureQuestTargets(state: GameState, area: Area, rng: Rng, table: EncounterGroup[]) {
  const layer = area.kind === 'dungeon' ? DUNGEON_LAYERS[area.layer ?? 0]?.id : undefined
  if (area.kind === 'settlement' || area.kind === 'home') return
  const exit = area.cells.findIndex((c) => c.kind === 'exit' || c.kind === 'stairs_up')
  const keep = new Set([exit, exit - area.width])
  for (const t of questTargets(state, area.location, layer)) {
    const has = area.cells.filter((c) => !c.done && (t.item
      ? c.kind === 'resource' && c.item === t.item
      : (c.kind === 'encounter' || c.kind === 'elite') && c.group?.some(([id]) => id === t.monster))).length
    const group = table.find((g) => g.some(([id]) => id === t.monster)) ?? [[t.monster!, 1]] as EncounterGroup
    for (const i of randomCells(rng, area, Math.max(0, t.cells - has), keep)) {
      area.cells[i] = t.item ? { kind: 'resource', item: t.item } : { kind: 'encounter', group }
    }
  }
}

/** 要站在 ❗ 上執行的近郊委託（城鎮委託範本的近郊委託）。材料委託也在近郊，但是靠採集點與戰鬥點（ensureQuestTargets），沒有 ❗ */
function hasQuestMarker(q: Pick<Quest, 'area' | 'kind' | 'status'>): boolean {
  return q.area === 'outskirts' && q.status === 'accepted' && !isMaterialQuest(q)
}

/** 取得討伐／驅除類委託的怪物遭遇群組（非戰鬥類回傳 undefined） */
function huntQuestEncounter(q: Pick<Quest, 'kind' | 'template'>): EncounterGroup | undefined {
  if (q.kind !== 'hunt' && q.kind !== 'pest') return undefined
  const tpl = q.template ? townQuestTemplates[q.template] : undefined
  if (!tpl?.encounter?.length) return undefined
  return tpl.encounter.map(([id, n]) => [id, n] as [string, number])
}

function stableQuestHash(text: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function townPestSpotId(q: { spot?: string; landmark?: string; template?: string }): string {
  if (q.landmark && landmarkDef(q.landmark)) return q.landmark
  return q.spot ?? (q.template ? townQuestTemplates[q.template]?.spot : undefined) ?? 'guild'
}

/**
 * 城內除害／討伐委託（例如「驅趕酒館地窖的巨鼠」「清除地標地下的巨鼠」）實際刷新活體目標怪的區域 key：
 * - 地標有獨立 interior 特殊地圖時刷在該特殊地圖內，否則刷在地標所在的城鎮區塊；
 * - 設施（如 tavern）優先刷在該城鎮包含該設施的室內區塊（如酒館一樓大廳），無室內區塊時回退至室外區塊。
 */
export function townPestTargetAreaKey(
  state: GameState,
  quest: Pick<Quest, 'area' | 'giver' | 'kind' | 'landmark' | 'template'> & { spot?: string },
): string | undefined {
  if (quest.area !== 'town' || !huntQuestEncounter(quest)) return undefined
  const sp = townPestSpotId(quest)
  const lm = landmarkDef(sp)
  if (lm) {
    if (lm.interior && specialMaps[lm.interior]) return specialKey(lm.interior)
    return landmarkHidden(state, lm) ? undefined : lm.at.area
  }
  let loc: Location
  try {
    loc = locationById(quest.giver)
  } catch {
    return undefined
  }
  const blocks = settlementBlocks(loc)
  return (blocks.find((b) => b.indoor && b.kinds.has(sp as CellKind)) ?? blocks.find((b) => b.kinds.has(sp as CellKind)))?.key
}

const cleanSpecialPestAreas = new WeakSet<Area>()

/** 在酒館室內或地標處動態疊加城內除害委託的活體怪物格（如酒館地窖竄出的巨鼠），完成後自動消失、戰敗可重打 */
function overlayTownPestQuests(state: GameState, area: Area): Area {
  const matching = (state.quests ?? []).filter(
    (q) => q.status === 'accepted' && q.area === 'town' && q.giver === area.location && townPestTargetAreaKey(state, q) === area.key,
  )
  // 特殊地圖（如灰石堡校場／地牢）若已確認場內無任何城內除害任務格且此刻也沒有接取相關任務，直接 O(1) 返回，避免每步觸發數萬次 Vue Proxy 遍歷造成步行頓挫
  if (!matching.length && (area.kind !== 'special' || cleanSpecialPestAreas.has(area))) return area
  const matchingIds = new Set(matching.map((q) => q.id))
  if (area.kind === 'special') {
    let hasPestCell = false
    for (let i = 0; i < area.cells.length; i++) {
      const c = area.cells[i]!
      if (c.kind !== 'quest' || c.storyNode || !c.questId) continue
      if (matchingIds.has(c.questId)) {
        if (c.done) area.cells[i] = { kind: 'floor' }
        else hasPestCell = true
      } else {
        const q = state.quests.find((sq) => sq.id === c.questId)
        if (!q || (q.area === 'town' && q.status !== 'accepted')) area.cells[i] = { kind: 'floor' }
        else hasPestCell = true
      }
    }
    if (!hasPestCell && !matching.length) cleanSpecialPestAreas.add(area)
  }
  if (!matching.length) return area

  const starts = area.cells
    .map((c, i) => (c.kind === 'link' || c.kind === 'exit' || c.kind === 'gate' ? i : -1))
    .filter((i) => i >= 0)
  const reachable = starts.length ? reachableCellIndices(area, starts) : undefined

  for (const q of matching) {
    const enc = huntQuestEncounter(q)
    if (!enc?.length) continue
    const existing = area.cells.find((c) => c.kind === 'quest' && !c.storyNode && c.questId === q.id && !c.done)
    if (existing) {
      existing.group = enc
      continue
    }
    const sp = townPestSpotId(q)
    const spotIdx = area.cells.findIndex((c) => c.kind !== 'bldg' && effectiveKind(c) === sp)
    const sx = spotIdx >= 0 ? spotIdx % area.width : -1
    const sy = spotIdx >= 0 ? Math.floor(spotIdx / area.width) : -1

    let bestIdx = -1
    let bestScore = -Infinity
    let bestHash = 0
    for (let i = 0; i < area.cells.length; i++) {
      const c = area.cells[i]!
      if (!OPEN_GROUND_KINDS.has(c.kind) || c.questId || c.storyNode) continue
      if (reachable && !reachable.has(i)) continue
      const x = i % area.width
      const y = Math.floor(i / area.width)
      let score = 0
      let nearDoor = false
      let nearStorage = false
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nb = cellAt(area, x + dx, y + dy)
        if (!nb) continue
        if (nb.kind === 'link' || nb.kind === 'exit' || nb.kind === 'gate') nearDoor = true
        if (nb.kind === 'barrel' || nb.kind === 'crate' || nb.kind === 'shelf') nearStorage = true
      }
      if (nearDoor) score -= 100
      if (nearStorage) score += 30
      if (!area.indoor && sx >= 0) {
        score += Math.max(0, 20 - (Math.abs(x - sx) + Math.abs(y - sy)))
      }
      const h = stableQuestHash(`${q.id}:${i}`)
      if (score > bestScore || (score === bestScore && h > bestHash)) {
        bestScore = score
        bestHash = h
        bestIdx = i
      }
    }
    if (bestIdx >= 0) {
      area.cells[bestIdx] = { kind: 'quest', questId: q.id, group: enc }
      cleanSpecialPestAreas.delete(area)
    }
  }
  return area
}

/** 在近郊標出已接取的近郊委託地點（接委託時近郊已經生成過也會補上；討伐類委託同步生成對應活體怪物群組）。 */
function ensureQuestMarkers(state: GameState, area: Area, rng: Rng) {
  // 舊版會替材料委託放 ❗，站上去按「執行委託」會出現「找不到這個委託」：順便拿掉
  const material = new Set(state.quests.filter(isMaterialQuest).map((q) => q.id))
  const questById = new Map(state.quests.map((q) => [q.id, q]))
  area.cells.forEach((c, i) => {
    if (c.kind === 'quest' && !c.storyNode && c.questId && material.has(c.questId)) {
      area.cells[i] = { kind: 'floor' }
      return
    }
    // 若委託仍處於 accepted 但格子意外被標成 done，清回空地以便立即補刷目標怪，防止委託死檔
    if (c.kind === 'quest' && !c.storyNode && c.questId && c.done) {
      const q = questById.get(c.questId)
      if (!q || q.status === 'accepted' || !hasQuestMarker(q)) {
        area.cells[i] = { kind: 'floor' }
        return
      }
    }
    // 既有存檔的近郊討伐格若缺少怪物群組，立即補上，讓哥布林／巨鼠等目標怪立刻現身！
    if (c.kind === 'quest' && !c.storyNode && c.questId && !c.group?.length) {
      const q = questById.get(c.questId)
      const enc = q && hasQuestMarker(q) ? huntQuestEncounter(q) : undefined
      if (enc) c.group = enc
    }
  })
  const marked = new Set(area.cells.filter((c) => !c.done).map((c) => c.questId).filter(Boolean))
  const exitIdx = area.cells.findIndex((c) => c.kind === 'exit')
  const exclude = new Set(exitIdx >= 0 ? [exitIdx] : [])
  let reachable: Set<number> | undefined
  for (const q of state.quests) {
    if (q.giver !== area.location || !hasQuestMarker(q) || marked.has(q.id)) continue
    let [i] = randomCells(rng, area, 1, exclude)
    if (i === undefined) {
      if (!reachable && exitIdx >= 0) reachable = reachableCellIndices(area, [exitIdx])
      const fallback = area.cells
        .map((c, idx) => ({ c, idx }))
        .filter(({ c, idx }) => c.done && (c.kind === 'encounter' || c.kind === 'resource') && !exclude.has(idx) && (!reachable || reachable.has(idx)))
      if (fallback.length) i = rng.pick(fallback).idx
    }
    if (i === undefined) continue
    const enc = huntQuestEncounter(q)
    area.cells[i] = enc ? { kind: 'quest', questId: q.id, group: enc } : { kind: 'quest', questId: q.id }
    marked.add(q.id)
  }
}

/** 若對應城鎮的近郊已經快取在 state.areas，接取委託時立刻把目標怪與標記補進近郊 */
export function syncOutskirtsQuestMarkers(state: GameState, locationId = state.location) {
  const existing = state.areas?.[outskirtsKey(locationId)]
  if (!existing) return
  withRng(state, (rng) => {
    ensureQuestMarkers(state, existing, rng)
    ensureQuestTargets(state, existing, rng, wildEncounters(locationById(locationId).region))
  })
}

/** 已完成（或不再進行中）的委託，把近郊的委託地點標記拿掉。 */
export function clearQuestMarkers(state: GameState) {
  const active = new Set(state.quests.filter(hasQuestMarker).map((q) => q.id))
  for (const area of Object.values(state.areas ?? {})) {
    area.cells.forEach((c, i) => {
      // 特殊任務的任務點由 story.ts 管理
      if (c.kind === 'quest' && !c.storyNode && (!c.questId || !active.has(c.questId))) area.cells[i] = { kind: 'floor' }
    })
  }
}

/** 城內委託要站在指定設施／地標／委託怪格上（或緊鄰 1 格，或已身處該設施室內區塊），近郊委託要站在委託地點上或緊鄰 1 格。 */
export function questRunnableHere(
  state: GameState,
  quest: { id: string; area: string; giver: string; spot?: string; landmark?: string; template?: string },
): boolean {
  if (quest.giver !== state.location) return false
  const area = currentArea(state)
  const cell = currentCell(state)
  if (quest.area === 'town') {
    if (cell.kind === 'quest' && cell.questId === quest.id) return true
    if (findAdjacentTriggerCell(state, (c) => c.kind === 'quest' && c.questId === quest.id && !c.done)) return true
    const sp = quest.spot
      ?? (quest.landmark && landmarkDef(quest.landmark) ? quest.landmark : undefined)
      ?? (quest.template ? townQuestTemplates[quest.template]?.spot : undefined)
      ?? 'guild'
    if (area.kind === 'special' && landmarkDef(sp)?.interior === area.special) return true
    if (area.kind !== 'settlement') return false
    if (cell.kind !== 'bldg' && effectiveKind(cell) === sp) return true
    // 已走進該設施對應的室內區塊（例如已進酒館室內做酒館地窖委託）即可執行
    if (area.indoor && area.cells.some((c) => c.kind !== 'bldg' && effectiveKind(c) === sp)) return true
    // 緊鄰目標設施／地標格 1 格即可執行
    if (findAdjacentTriggerCell(state, (c) => c.kind !== 'bldg' && effectiveKind(c) === sp)) return true
    return false
  }
  if (quest.area === 'outskirts') {
    if (area.kind !== 'wild') return false
    if (cell.kind === 'quest' && cell.questId === quest.id) return true
    return !!findAdjacentTriggerCell(state, (c) => c.kind === 'quest' && c.questId === quest.id && !c.done)
  }
  return false
}

/** 冒險區域的一層：從入口隨機挖出通道，最遠處放下行階梯（深層放層主），入口旁是安全房。 */
/** 強敵：這一層最強的一組，再多一隻 */
function strongestPlusOne(table: EncounterGroup[]): EncounterGroup {
  const groupMaxLv = (g: EncounterGroup) => Math.max(1, ...g.map(([id]) => enemies[id]?.level ?? 1))
  const groupWeight = (g: EncounterGroup) => g.reduce((s, [id, n]) => s + n * (enemies[id]?.level ?? 1), 0)
  const strongest = [...table].sort((a, b) => groupMaxLv(b) - groupMaxLv(a) || groupWeight(b) - groupWeight(a))[0] ?? []
  return strongest.map(([id, n], idx) => [id, idx === 0 ? n + 1 : n] as [string, number])
}

/** 這一層上面幾層的遭遇表（沒有怪物的層算寶箱等級用） */
function shallowerTables(location: string, layer: number): EncounterGroup[] {
  const enc = dungeonEncounters[location]
  return maps.generation.dungeon.layers.slice(0, layer).flatMap((l) => enc?.[l.id as DungeonLayerId] ?? [])
}

/** 地下城這一層的遭遇表：沒寫的層用地區的城郊遭遇表；寫了但是空的（自建地下城沒放怪物的層）就不生怪物，可以當作休息或獎勵的樓層 */
export function layerEncounters(loc: Location, layer: number): EncounterGroup[] {
  const spec = maps.generation.dungeon.layers[layer]
  return (spec && dungeonEncounters[loc.id]?.[spec.id as keyof (typeof dungeonEncounters)[string]] as EncounterGroup[] | undefined) ?? wildEncounters(loc.region)
}

export function generateLayer(state: GameState, loc: Location, layer: number, rng: Rng): Area {
  const g = maps.generation.dungeon
  const spec = g.layers[layer]!
  const carved = carveDungeonRoomsAndCorridors(layer, rng)
  const { width, height, cells, startIdx: start, safeIdx, farIdx: far, treasuryIdx, interiorPool } = carved
  const area: Area = {
    key: layerKey(loc.id, layer), location: loc.id, name: `${loc.name}・${spec.name}`, kind: 'dungeon', layer,
    width, height, cells, revealed: [], lighting: layerLighting(loc.id, layer),
  }
  cells[start] = { kind: layer === dungeonFirstLayer(loc.id) ? 'exit' : 'stairs_up' }
  const used = new Set([start])
  if (cells[safeIdx]?.kind === 'floor') {
    cells[safeIdx] = { kind: 'safe' }
    used.add(safeIdx)
  }
  const enc = dungeonEncounters[loc.id]
  const last = layer >= dungeonDepth(loc.id) - 1
  const table = layerEncounters(loc, layer)
  const bossGroup = enc?.bosses?.[spec.id as BossLayerId] ?? (spec.id === 'deep' && enc?.boss?.length ? enc.boss : undefined) ?? (table.length ? strongestPlusOne(table) : undefined)
  const hasBossHere = Boolean(bossGroup?.length && (last || spec.guard))
  cells[far] = last
    ? bossGroup?.length ? { kind: 'boss', group: bossGroup } : { kind: 'floor' }
    : spec.guard && bossGroup?.length
      ? { kind: 'boss', group: bossGroup, then: 'stairs_down' }
      : { kind: 'stairs_down' }
  used.add(far)

  const paced = clampDungeonPacingCounts({
    hasBoss: hasBossHere,
    encounters: table.length ? between(rng, spec.encounters) : 0,
    elites: table.length ? spec.elites ?? 0 : 0,
    chests: spec.chests ? between(rng, spec.chests) : 0,
    traps: between(rng, spec.traps),
    resources: between(rng, spec.resources),
  })
  const takeRoomCells = (count: number): number[] => {
    const picked: number[] = []
    while (picked.length < count && interiorPool.length > 0) {
      const cand = interiorPool.pop()!
      if (!used.has(cand) && cells[cand]?.kind === 'floor') { picked.push(cand); used.add(cand) }
    }
    if (picked.length < count) {
      for (const fb of randomCells(rng, area, count - picked.length, used)) { picked.push(fb); used.add(fb) }
    }
    return picked
  }

  for (const i of takeRoomCells(paced.encounters)) cells[i] = { kind: 'encounter', group: rng.pick(table) }
  for (const i of takeRoomCells(paced.elites)) cells[i] = { kind: 'elite', group: strongestPlusOne(table) }
  for (const i of takeRoomCells(paced.traps)) cells[i] = { kind: 'trap' }
  for (const i of takeRoomCells(paced.resources)) cells[i] = { kind: 'resource', item: rng.pick(g.resource_items) }

  const level = Math.max(1, ...(table.length ? table : shallowerTables(loc.id, layer)).flat().map(([id]) => enemies[id]?.level ?? 1))
  const mimic = parkPlaza(loc.id) ? mimicFor(area) : undefined
  let chestQuota = paced.chests
  if (chestQuota > 0 && treasuryIdx !== null && !used.has(treasuryIdx) && cells[treasuryIdx]?.kind === 'floor') {
    cells[treasuryIdx] = mimic && enemies[mimic] && rng.chance(parkRules().mimic_chance) ? { kind: 'chest', level, mimic } : { kind: 'chest', level, ...chestLock(rng, spec) }
    used.add(treasuryIdx)
    chestQuota--
  }
  for (const i of takeRoomCells(chestQuota)) {
    cells[i] = mimic && enemies[mimic] && rng.chance(parkRules().mimic_chance) ? { kind: 'chest', level, mimic } : { kind: 'chest', level, ...chestLock(rng, spec) }
  }
  ensureQuestTargets(state, area, rng, table)
  ensureStoryMarkers(state, area, rng)
  ensureIntelPoints(state, area, rng)
  ensureAreaSkirmishes(state, area)
  return area
}

// ---- 臨時地圖（旅途事件帶進去的洞窟、遺跡、驛站） ----

export interface SideMapDef {
  name: string
  size?: [number, number]
  carve_steps?: number
  encounters?: [number, number]
  elites?: number
  traps?: [number, number]
  resources?: [number, number]
  chests?: [number, number]
  /** 寶箱與陷阱比照地下城的哪一層 */
  chest_layer?: DungeonLayerId
  /** 固定的地圖（驛站）：每個字元依 legend 對應格子種類 */
  grid?: string[]
  legend?: Record<string, CellKind>
  /** 可能遇到冒險者 */
  visitors?: boolean
  /** 光線（沒寫時固定地圖有光、其他黑暗） */
  lighting?: Lighting
}

/**
 * 生成臨時地圖：固定地圖照著畫；洞窟、遺跡從出口隨機挖出通道，放遭遇（用 table，強一點）、陷阱、資源與寶箱。
 * location 是這張地圖算在哪個地點（地名、地區、店家）。
 */
export function generateSide(state: GameState, key: string, template: string, def: SideMapDef, location: string, table: EncounterGroup[], rng: Rng, dungeonLayer?: number): Area {
  if (def.grid) {
    const width = def.grid[0]!.length
    const cells = def.grid.join('').split('').map((ch) => ({ kind: def.legend?.[ch] ?? 'floor' }) as Cell)
    return { key, location, name: def.name, kind: 'side', template, width, height: def.grid.length, cells, revealed: [], lighting: def.lighting ?? 'lit' }
  }
  const [width, height] = def.size ?? [7, 7]
  // 從地下城裡帶進來的：寶箱與陷阱照那一層
  const layer = dungeonLayer ?? Math.max(0, DUNGEON_LAYERS.findIndex((l) => l.id === (def.chest_layer ?? 'outskirts')))
  const cells: Cell[] = Array.from({ length: width * height }, () => ({ kind: 'wall' }) as Cell)
  const area: Area = { key, location, name: def.name, kind: 'side', template, layer, width, height, cells, revealed: [], lighting: def.lighting ?? 'dark' }
  let x = Math.floor(width / 2)
  let y = height - 1
  const start = y * width + x
  cells[start] = { kind: 'floor' }
  for (let step = 0; step < (def.carve_steps ?? 25); step++) {
    const [dx, dy] = rng.pick([[1, 0], [-1, 0], [0, -1], [0, -1], [0, 1]] as const)
    x = Math.max(0, Math.min(width - 1, x + dx))
    y = Math.max(0, Math.min(height - 1, y + dy))
    cells[y * width + x] = { kind: 'floor' }
  }
  cells[start] = { kind: 'exit' }
  const used = new Set([start])
  const groupMaxLv = (g: EncounterGroup) => Math.max(1, ...g.map(([id]) => enemies[id]?.level ?? 1))
  const groupWeight = (g: EncounterGroup) => g.reduce((s, [id, n]) => s + n * (enemies[id]?.level ?? 1), 0)
  const strongest = [...table].sort((a, b) => groupMaxLv(b) - groupMaxLv(a) || groupWeight(b) - groupWeight(a))[0] ?? []
  for (const i of randomCells(rng, area, between(rng, def.encounters ?? [1, 2]), used)) {
    cells[i] = { kind: 'encounter', group: rng.pick(table) }
    used.add(i)
  }
  for (const i of randomCells(rng, area, def.elites ?? 0, used)) {
    cells[i] = { kind: 'elite', group: strongest.map(([id, n], idx) => [id, idx === 0 ? n + 1 : n] as [string, number]) }
    used.add(i)
  }
  for (const i of randomCells(rng, area, between(rng, def.traps ?? [0, 0]), used)) {
    cells[i] = { kind: 'trap' }
    used.add(i)
  }
  for (const i of randomCells(rng, area, between(rng, def.resources ?? [0, 0]), used)) {
    cells[i] = { kind: 'resource', item: rng.pick(maps.generation.dungeon.resource_items) }
    used.add(i)
  }
  const level = Math.max(1, ...table.flat().map(([id]) => enemies[id]?.level ?? 1)) + 1
  for (const i of randomCells(rng, area, between(rng, def.chests ?? [1, 1]), used)) {
    cells[i] = { kind: 'chest', level, ...chestLock(rng, DUNGEON_LAYERS[layer]!) }
    used.add(i)
  }
  return area
}

// ---- 特殊地圖（special_maps.json，docs/SPECIAL_MAPS.md） ----

/**
 * 地圖定義的版本：版面與內容的設定改過時，存檔裡的地圖重新生成。
 * 站在特殊地圖裡時每次取得區域都要比一次，整份定義轉成文字很花時間：同一份定義在內容沒改過（contentRevision）時記住結果
 */
let versionCache: { rev: number; map: WeakMap<SpecialMapDef, string> } | undefined
export function specialVersion(def: SpecialMapDef): string {
  if (versionCache?.rev !== contentRevision()) versionCache = { rev: contentRevision(), map: new WeakMap() }
  const known = versionCache.map.get(def)
  if (known !== undefined) return known
  const v = computeSpecialVersion(def)
  versionCache.map.set(def, v)
  return v
}

function computeSpecialVersion(def: SpecialMapDef): string {
  const { name: _n, desc: _d, location: _l, connections: _c, entry: _e, refresh: _r, ...layout } = def
  const text = JSON.stringify(layout)
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** 特殊地圖的遭遇表：自己寫的，或所屬地點的（地下城用 layer 那一層，其他用地區的城郊遭遇表） */
export function specialTable(def: SpecialMapDef): EncounterGroup[] {
  const valid = (g: EncounterGroup) => g.length > 0 && g.every(([id]) => !!enemies[id])
  const own = (def.table ?? []).filter(valid)
  if (own.length) return own
  const loc = locationById(def.location)
  const layer = def.layer ?? 'shallow'
  return ((loc.type === 'dungeon' ? dungeonEncounters[loc.id]?.[layer] : undefined) ?? wildEncounters(loc.region)).filter(valid)
}

/** 生成特殊地圖：固定地圖照著畫（M、X、R、C、T 是固定位置的內容），隨機地圖從出口挖出通道；再隨機撒上額外的內容 */
export function generateSpecial(state: GameState, def: SpecialMapDef, rng: Rng): Area {
  const legend = { ...specialMapLegend, ...(def.legend ?? {}) }
  const layer = Math.max(0, DUNGEON_LAYERS.findIndex((l) => l.id === (def.layer ?? 'shallow')))
  const spec = DUNGEON_LAYERS[layer]!
  const table = specialTable(def)
  const groupMaxLv = (g: EncounterGroup) => Math.max(1, ...g.map(([id]) => enemies[id]?.level ?? 1))
  const groupWeight = (g: EncounterGroup) => g.reduce((s, [id, n]) => s + n * (enemies[id]?.level ?? 1), 0)
  const strongest = [...table].sort((a, b) => groupMaxLv(b) - groupMaxLv(a) || groupWeight(b) - groupWeight(a))[0] ?? []
  const level = Math.max(1, ...table.flat().map(([id]) => (typeof id === 'string' ? enemies[id]?.level ?? 1 : 1)))
  const items = def.resource_items?.length ? def.resource_items : maps.generation.dungeon.resource_items
  const elite = (): Cell => (strongest.length ? { kind: 'elite', group: strongest.map(([id, n], i) => [id, i === 0 ? n + 1 : n] as [string, number]) } : { kind: 'floor' })
  const content = (kind: string, x = -1, y = -1): Cell => {
    switch (kind) {
      case 'encounter': return table.length ? { kind: 'encounter', group: rng.pick(table) } : { kind: 'floor' }
      case 'elite': return elite()
      case 'boss': {
        // BOSS 格：照設定的怪物；沒設定（或怪物都被刪了）時照強敵的規則
        const wb = worldBossAt(specialKey(def.id), x, y)
        const b = def.bosses?.find((x2) => x2.x === x && x2.y === y)
        const group = b?.group.filter(([id]) => !!enemies[id]) ?? wb?.group.filter(([id]) => !!enemies[id]) ?? []
        const defeated = !!wb && isWorldBossDefeated(state, wb.id)
        if (!group.length) {
          const e = elite()
          return e.group ? { ...e, kind: 'boss', name: b?.name || wb?.name || 'BOSS', ...(defeated ? { done: true } : {}) } : e
        }
        return { kind: 'boss', group, name: b?.name || wb?.name || 'BOSS', ...(defeated ? { done: true } : {}) }
      }
      case 'resource': return { kind: 'resource', item: rng.pick(items) }
      case 'chest': return (def.id === 'sm_deprived_dungeon' || def.id === 'sm_deprived_cave')
        ? { kind: 'chest', level: 1 }
        : { kind: 'chest', level, ...chestLock(rng, spec) }
      default: return { kind: kind as CellKind }
    }
  }
  let width: number
  let height: number
  let cells: Cell[]
  if (def.grid?.length) {
    width = Math.max(...def.grid.map((r) => r.length))
    height = def.grid.length
    cells = def.grid.flatMap((row, y) => Array.from({ length: width }, (_, x) => content(legend[row[x] ?? '#'] ?? 'wall', x, y)))
  } else {
    ;[width, height] = def.size ?? [9, 7]
    cells = Array.from({ length: width * height }, () => ({ kind: 'wall' }) as Cell)
    let x = Math.floor(width / 2)
    let y = height - 1
    const start = y * width + x
    cells[start] = { kind: 'floor' }
    for (let step = 0; step < (def.carve_steps ?? width * height); step++) {
      const [dx, dy] = rng.pick([[1, 0], [-1, 0], [0, -1], [0, -1], [0, 1]] as const)
      x = Math.max(0, Math.min(width - 1, x + dx))
      y = Math.max(0, Math.min(height - 1, y + dy))
      cells[y * width + x] = { kind: 'floor' }
    }
    cells[start] = { kind: 'exit' }
  }
  const area: Area = {
    key: specialKey(def.id), location: def.location, name: def.name, kind: 'special', special: def.id, layer,
    width, height, cells, revealed: [], day: state.time.day, lighting: def.lighting ?? 'dark', version: specialVersion(def),
  }
  // 商店：店種的格子（自建商店的格子就是它的 id）
  for (const s of def.shops ?? []) {
    const kind = (shopRules.types[s.shop as ShopType]?.custom ? s.shop : shopRules.types[s.shop as ShopType]?.cell) as CellKind | undefined
    if (kind && s.x < width && s.y < height) cells[s.y * width + s.x] = { kind }
  }
  // 通道（自己的與別張地圖接過來的）、入口與商店的格子不放隨機內容
  const used = new Set<number>([
    ...(def.shops ?? []).map((s) => s.y * width + s.x),
    ...endpointsIn(area.key).map((e) => e.y * width + e.x),
    ...(def.entry ? [def.entry.y * width + def.entry.x] : []),
    ...cells.map((c, i) => (c.kind === 'exit' ? i : -1)).filter((i) => i >= 0),
    // 擺在這張地圖上的地標（讀取時才擺上去，見 placeLandmarks）
    ...Object.values(landmarks).filter((l) => l.at.area === area.key).map((l) => l.at.y * width + l.at.x),
  ])
  const scatter = (count: number, kind: string) => {
    for (const i of randomCells(rng, area, count, used)) {
      cells[i] = content(kind)
      used.add(i)
    }
  }
  scatter(def.encounters ? between(rng, def.encounters) : 0, 'encounter')
  scatter(def.elites ?? 0, 'elite')
  scatter(def.traps ? between(rng, def.traps) : 0, 'trap')
  scatter(def.resources ? between(rng, def.resources) : 0, 'resource')
  scatter(def.chests ? between(rng, def.chests) : 0, 'chest')
  ensureStoryMarkers(state, area, rng)
  if (worldBossByMap(def.id)) {
    ensureAreaSkirmishes(state, area)
    spawnWorldBossAdventurers(state, area)
  }
  return area
}

function neighborsOf(area: Area, i: number): number[] {
  const x = i % area.width
  const y = Math.floor(i / area.width)
  return [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => [x + dx!, y + dy!] as const)
    .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < area.width && ny < area.height)
    .map(([nx, ny]) => ny * area.width + nx)
}

export function walkable(c: Cell | undefined) {
  return !!c && !WALKABLE_BLOCKER_SET.has(c.kind)
}

/** 從起點出發無法到達的空地改成障礙物，確保整張圖連通。 */
function ensureConnected(area: Area, from: number) {
  const seen = new Set([from])
  const queue = [from]
  while (queue.length) {
    for (const n of neighborsOf(area, queue.shift()!)) {
      if (!seen.has(n) && walkable(area.cells[n])) {
        seen.add(n)
        queue.push(n)
      }
    }
  }
  area.cells.forEach((c, i) => {
    if (walkable(c) && !seen.has(i)) area.cells[i] = { kind: 'wall' }
  })
}

function farthest(area: Area, from: number): number {
  const dist = new Map([[from, 0]])
  const queue = [from]
  let best = from
  while (queue.length) {
    const cur = queue.shift()!
    for (const n of neighborsOf(area, cur)) {
      if (!dist.has(n) && walkable(area.cells[n])) {
        dist.set(n, dist.get(cur)! + 1)
        if (dist.get(n)! > dist.get(best)!) best = n
        queue.push(n)
      }
    }
  }
  return best
}

// ---- 移動 ----

export type StepResult = { report?: Report; combat?: CombatState; blocked?: string }

/** 走一格花的時間（分鐘）分三種地方：城鎮（含房子）、近郊、冒險區域（含特殊地圖）。 */
export type StepPlace = keyof typeof maps.generation.step_minutes

// 每走一格的分鐘數：預設 maps.json 的 step_minutes，設定的「遊戲規則」可以改（引擎不讀設定，由畫面呼叫）
let stepOverride: Partial<Record<StepPlace, number>> = {}

/** 設定走一格的分鐘數（0～60；空的或不是數字的用預設） */
export function setStepMinutes(m: Partial<Record<StepPlace, number | string | null>> | undefined) {
  stepOverride = {}
  for (const k of Object.keys(maps.generation.step_minutes) as StepPlace[]) {
    const raw = m?.[k]
    const v = raw === '' || raw === null || raw === undefined ? NaN : Number(raw)
    if (Number.isFinite(v)) stepOverride[k] = Math.max(0, Math.min(60, Math.round(v)))
  }
}

/** 各種地方走一格的分鐘數（套用設定之後） */
export function stepMinutesFor(place: StepPlace): number {
  return stepOverride[place] ?? maps.generation.step_minutes[place]
}

function stepMinutes(area: Area): number {
  if (area.indoor) return Math.min(1, stepMinutesFor('settlement'))
  return stepMinutesFor(area.kind === 'settlement' || area.kind === 'home' ? 'settlement' : area.kind === 'wild' ? 'wild' : 'dungeon')
}

/** 往上下左右移動一格，觸發走進格子的內容。 */
export function move(state: GameState, dx: number, dy: number): StepResult {
  if (state.combat) throw new Error('戰鬥進行中')
  assertNoStandoff(state)
  if (Math.abs(dx) + Math.abs(dy) !== 1) throw new Error('一次只能移動一格')
  if (state.townEvent) throw new Error('先決定怎麼應付眼前的事')
  const p = position(state)
  const area = currentArea(state)
  // 旅途：單行道，一格一天
  if (area.kind === 'road') return roadMove(state, dx, dy)
  const nx = p.x + dx
  const ny = p.y + dy
  const cell = cellAt(area, nx, ny)
  if (!walkable(cell)) throw new Error('那裡過不去')
  advanceTime(state, stepMinutes(area) / 60)
  expireAllSkirmishes(state)
  state.position = { area: area.key, x: nx, y: ny, prev: { x: p.x, y: p.y } }
  // 黑暗的地方：每走一格燒掉一點光源
  burnStep(state, area)
  // 園區：魅氣慢慢增加
  stepParkLust(state, area)
  reveal(area, nx, ny, sight(state, area))
  noteSpot(state, area, cell)
  advanceDeprivedAssemblyGuide(state, nx, ny)
  if (
    maybeTriggerDeprivedAssembly(state, area, nx, ny)
    || maybeTriggerWeaponRackCutscene(state, area, nx, ny)
    || maybeTriggerDungeonTorchCutscene(state, area, nx, ny)
    || maybeTriggerCaveBossCutscene(state, area, nx, ny)
  ) {
    return {}
  }
  return enterCell(state, area, nx, ny, cell!)
}

/**
 * 大世界連續自由移動跨格同步（不限於上下左右直角，支援斜向平滑越格並依實際行走距離折算時間）：
 * - 僅供非 road 地圖使用；跨城旅途（road）維持原本 move(dx, dy) 不動。
 * - 若 nx, ny 超過相鄰範圍或不可通行則靜默回傳空結果，避免連續移動中拋錯中斷動畫。
 */
export function stepFreeCell(state: GameState, nx: number, ny: number, distUnits = 1): StepResult {
  if (state.combat || state.townEvent) return {}
  try {
    assertNoStandoff(state)
  } catch {
    return {}
  }
  const p = position(state)
  const area = currentArea(state)
  if (area.kind === 'road') return {}
  if (nx === p.x && ny === p.y) {
    // 大世界時間改由全局即時時鐘（每秒自動推進 2 分鐘，可隨時空白鍵暫停）驅動，玩家走步不再跳動時間
    return {}
  }
  const cell = cellAt(area, nx, ny)
  if (!walkable(cell)) return {}
  state.position = { area: area.key, x: nx, y: ny, prev: { x: p.x, y: p.y } }
  burnStep(state, area)
  stepParkLust(state, area)
  reveal(area, nx, ny, sight(state, area))
  noteSpot(state, area, cell)
  advanceDeprivedAssemblyGuide(state, nx, ny)
  if (
    maybeTriggerDeprivedAssembly(state, area, nx, ny)
    || maybeTriggerWeaponRackCutscene(state, area, nx, ny)
    || maybeTriggerDungeonTorchCutscene(state, area, nx, ny)
    || maybeTriggerCaveBossCutscene(state, area, nx, ny)
  ) {
    return {}
  }
  // 大世界自由漫遊已刪除靜態紅劍（encounter）與紅骷髏（elite）踩格觸發：
  // 改由地圖上的活體怪物立繪卡牌實體接觸或點擊觸發（engageCellEncounter）
  if (cell && (cell.kind === 'encounter' || cell.kind === 'elite')) {
    return {}
  }
  return enterCell(state, area, nx, ny, cell!)
}

export interface NearbyDungeonEncounter {
  x: number
  y: number
  kind: 'encounter' | 'elite' | 'quest'
  isElite: boolean
  name: string
  totalCount: number
  group: [string, number][]
}

/** 找出地下城內聚集在目標格 (x, y) 周圍（連通步行距離 ≤ radius 格、且未穿牆）的其他活體怪物格 */
export function nearbyDungeonEncounterCells(
  state: GameState,
  x: number,
  y: number,
  radius = 2,
): NearbyDungeonEncounter[] {
  const area = currentArea(state)
  if (area.kind !== 'dungeon') return []
  const origin = cellAt(area, x, y)
  if (!origin || origin.done) return []
  // 劇情／層主 Boss 格走專屬流程，不與周圍普通小怪混拉
  if (origin.kind === 'boss') return []

  const visited = new Set<string>([`${x},${y}`])
  const queue: { x: number; y: number; d: number }[] = [{ x, y, d: 0 }]
  const found: (NearbyDungeonEncounter & { dist: number })[] = []
  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ] as const

  while (queue.length > 0) {
    const cur = queue.shift()!
    if (cur.d >= radius) continue
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const key = `${nx},${ny}`
      if (visited.has(key)) continue
      const next = cellAt(area, nx, ny)
      if (!walkable(next)) continue
      // 斜向移動需至少一側正交格可走，避免隔牆穿縫拉到隔壁房間的怪
      if (dx !== 0 && dy !== 0) {
        if (!walkable(cellAt(area, cur.x + dx, cur.y)) && !walkable(cellAt(area, cur.x, cur.y + dy))) continue
      }
      visited.add(key)
      queue.push({ x: nx, y: ny, d: cur.d + 1 })

      if (!next || next.done) continue
      const activeQuest = next.kind === 'quest' && next.questId
        ? state.quests.find((q) => q.id === next.questId && q.status === 'accepted')
        : undefined
      let rawGroup = next.group
      if (activeQuest && !rawGroup?.length) {
        rawGroup = huntQuestEncounter(activeQuest) ?? undefined
      }
      const isQuestCombat = !!activeQuest && !!rawGroup?.length
      if (!isQuestCombat && next.kind !== 'encounter' && next.kind !== 'elite') continue
      const validGroup = (rawGroup ?? []).filter(([id]) => !!enemies[id])
      if (!validGroup.length) continue

      const head = enemies[validGroup[0]![0]]
      const totalCount = validGroup.reduce((sum, [, n]) => sum + n, 0)
      found.push({
        x: nx,
        y: ny,
        kind: isQuestCombat ? 'quest' : (next.kind as 'encounter' | 'elite'),
        isElite: next.kind === 'elite',
        name: head?.name ?? next.name ?? '未知怪物',
        totalCount,
        group: validGroup.map(([id, n]) => [id, n]),
        dist: cur.d + 1,
      })
    }
  }

  found.sort((a, b) => a.dist - b.dist || Number(b.isElite) - Number(a.isElite))
  return found.map(({ dist: _d, ...rest }) => rest)
}

/**
 * 玩家主動接觸或點擊地圖上的活體怪物卡牌／交戰支援標籤時開戰：
 * - 普通怪與精英怪絕不會主動追擊玩家，必須由玩家主動走近或點擊才會進入戰鬥。
 * - 若怪物正與冒險者（或冒險者小隊）交戰，會自動帶入這些友軍與支援賞金。
 * - 地下城多怪聚集時，支援 mode='ambush'（突襲僅打此怪並獲先手）與 mode='direct'（正面開戰將周邊怪物一併拉入戰場）。
 */
export function engageCellEncounter(
  state: GameState,
  x: number,
  y: number,
  opts?: {
    allies?: string[]
    support?: boolean
    mode?: 'ambush' | 'direct'
    extraCells?: { x: number; y: number }[]
  },
): StepResult {
  if (state.combat || state.townEvent) return {}
  try {
    assertNoStandoff(state)
  } catch {
    return {}
  }
  const area = currentArea(state)
  const cell = cellAt(area, x, y)
  if (!cell || cell.done) return {}
  const activeQuest = cell.kind === 'quest' && cell.questId
    ? state.quests.find((q) => q.id === cell.questId && q.status === 'accepted')
    : undefined
  if (activeQuest && !cell.group?.length) {
    const enc = huntQuestEncounter(activeQuest)
    if (enc) cell.group = enc
  }
  const isQuestCombat = !!activeQuest && !!cell.group?.length
  if (!isQuestCombat && cell.kind !== 'encounter' && cell.kind !== 'elite' && cell.kind !== 'boss') return {}
  if (!cell.group?.length) return {}

  let group = cell.group.filter(([id]) => !!enemies[id])
  if (!group.length && !isQuestCombat) group = substituteGroup(state, area, cell.kind)
  if (!group.length) {
    cell.done = true
    if (cell.intel) finishIntel(state, cell.intel)
    return {}
  }
  cell.group = group

  // 地下城「直接開戰」：合併周邊聚集的怪物群並記錄額外清理格
  const pulledCells: { area: string; x: number; y: number }[] = []
  const extraSkirmishAllies: string[] = []
  let combinedGroup: [string, number][] = group.map(([id, n]) => [id, n])
  if (opts?.mode === 'direct' && area.kind === 'dungeon') {
    const candidates = nearbyDungeonEncounterCells(state, x, y)
    const allowedSet = opts.extraCells?.length
      ? new Set(opts.extraCells.map((p) => `${p.x},${p.y}`))
      : null
    const merged = new Map<string, number>()
    for (const [id, n] of combinedGroup) merged.set(id, (merged.get(id) ?? 0) + n)
    for (const nb of candidates) {
      if (allowedSet && !allowedSet.has(`${nb.x},${nb.y}`)) continue
      const nbCell = cellAt(area, nb.x, nb.y)
      if (!nbCell || nbCell.done) continue
      pulledCells.push({ area: area.key, x: nb.x, y: nb.y })
      if (nbCell.skirmish?.allies?.length) extraSkirmishAllies.push(...nbCell.skirmish.allies)
      for (const [id, n] of nb.group) merged.set(id, (merged.get(id) ?? 0) + n)
    }
    combinedGroup = [...merged.entries()]
  }

  const questTpl = activeQuest?.template ? townQuestTemplates[activeQuest.template] : undefined
  const wb = cell.kind === 'boss' ? worldBossAt(area.key, x, y) : undefined
  const dynamicAllies = (opts?.allies ?? []).filter((id) => {
    const rec = state.npcs?.[id]
    return !!rec && !rec.dead && !state.party.some((m) => m.id === id)
  })
  const rawEngaged = [...dynamicAllies, ...(cell.skirmish?.allies ?? []), ...extraSkirmishAllies]
  const engagedAllies = filterSameSquadAllies(state, rawEngaged)
  let isSupport = false
  let jointAllies: string[] = []
  if (engagedAllies.length > 0) {
    // 助戰苛刻規則：NPC 正在與魔物交戰時，僅在雙方實力懸殊巨大時才允許玩家助戰；常規勢均力敵交戰禁止介入
    const disparity = evaluateSkirmishDisparity(state, engagedAllies, combinedGroup, {
      isElite: cell.kind === 'elite',
      isBoss: cell.kind === 'boss',
    })
    if (!disparity.overwhelming) {
      const allyNames = engagedAllies.map((id) => state.npcs?.[id]?.name ?? '冒險者').join('、')
      const leadEnemyName = enemies[combinedGroup[0]?.[0] ?? '']?.name ?? '魔物'
      return {
        blocked: `${allyNames}（Lv.${disparity.allyMaxLevel}）正與 ${leadEnemyName}（Lv.${disparity.enemyMaxLevel}）勢均力敵交戰中，常規交戰不可助戰（僅實力懸殊巨大時開放支援）`,
      }
    }
    isSupport = true
    // 僅攜同正在交戰的該 NPC 及其同小隊成員，絕不拉入路過無關 NPC
    jointAllies = engagedAllies
  } else {
    const isTownQuestCombat = isQuestCombat && activeQuest?.area === 'town'
    // 常規開戰不拉路過無關 NPC；僅世界 Boss 本體討伐點允許周邊討伐冒險者合戰
    jointAllies = (area.kind === 'settlement' || isTownQuestCombat || !wb)
      ? []
      : nearbyJointAllies(state, area, x, y, 3, 4, { allowStrangers: true })
  }
  const scene = isQuestCombat && activeQuest
    ? (questTpl?.scene
      ? questTpl.scene
          .split('{town}').join(locationById(activeQuest.target || activeQuest.giver).name)
          .split('{landmark}').join((activeQuest.landmark && landmarkDef(activeQuest.landmark)?.name) || '城裡')
          .split('{spot_name}').join(settlementSpotNames(locationById(activeQuest.target || activeQuest.giver)).get((questTpl.spot ?? 'guild') as CellKind) ?? cellName((questTpl.spot ?? 'guild') as CellKind))
      : `${area.name}・委託：${activeQuest.title}`)
    : pulledCells.length > 0
      ? `${area.name}・正面開戰（${1 + pulledCells.length} 組敵軍合流）`
      : opts?.mode === 'ambush'
        ? `${area.name}・突襲單組敵軍`
        : isSupport
          ? `${area.name}・危急助戰（實力懸殊）`
          : wb
            ? `${area.name}・世界 Boss・${wb.name}`
            : cell.kind === 'elite'
              ? `${area.name}・精英強敵`
              : cell.kind === 'boss' && cell.name
                ? `${area.name}・${cell.name}`
                : area.name
  const rewardCc = cell.kind === 'elite'
    ? (area.kind === 'dungeon' ? 200 : 160)
    : (area.kind === 'dungeon' ? 140 : 100)
  return {
    combat: startCombat(state, combinedGroup, {
      scene,
      cell: { area: area.key, x, y },
      ...(pulledCells.length ? { extraCells: pulledCells } : {}),
      ...(opts?.mode === 'ambush' ? { surprise: 'party' as const } : {}),
      dark: inDarkness(state, area),
      deploy: true,
      ...(isQuestCombat && activeQuest ? { questId: activeQuest.id, ...(questTpl?.capture ? { capture: true } : {}) } : {}),
      ...(jointAllies.length ? { jointAllies, jointBattle: isSupport ? 'support' : 'nearby' } : {}),
      ...(isSupport ? { supportRewardCc: cell.skirmish?.rewardCc ?? rewardCc } : {}),
    }),
  }
}

export interface PreCombatCrushInfo {
  canCrush: boolean
  partyMax: number
  enemyMax: number
  diff: number
  isBoss: boolean
  targetName: string
  totalCount: number
}

/** 戰前判斷：是否滿足「我方最高等級比敵方最高等級高 ≥ 5 級（Boss 與活捉委託除外），可不進戰場直接碾壓領獎」 */
export function preCombatCrushInfo(
  state: GameState,
  x: number,
  y: number,
  extraCells?: { x: number; y: number }[],
): PreCombatCrushInfo {
  const empty: PreCombatCrushInfo = { canCrush: false, partyMax: 0, enemyMax: 0, diff: 0, isBoss: false, targetName: '', totalCount: 0 }
  if (state.combat || state.townEvent) return empty
  const area = currentArea(state)
  const mainCell = cellAt(area, x, y)
  if (!mainCell || mainCell.done) return empty

  const activeParty = state.party.filter((m) => !m.nonCombatant)
  const partyPool = activeParty.length ? activeParty : state.party
  if (!partyPool.length) return empty
  const partyMax = Math.max(...partyPool.map((m) => m.level))

  const coords: { x: number; y: number }[] = [{ x, y }]
  if (extraCells?.length) {
    for (const ec of extraCells) {
      if (ec.x === x && ec.y === y) continue
      coords.push(ec)
    }
  }

  let isBoss = false
  let isCapture = false
  let enemyMax = 0
  let totalCount = 0
  let targetName = ''

  for (const pt of coords) {
    const c = cellAt(area, pt.x, pt.y)
    if (!c || c.done) continue
    if (c.kind === 'boss' || !!worldBossAt(area.key, pt.x, pt.y)) {
      isBoss = true
    }
    const activeQuest = c.kind === 'quest' && c.questId
      ? state.quests.find((q) => q.id === c.questId && q.status === 'accepted')
      : undefined
    if (activeQuest?.template && townQuestTemplates[activeQuest.template]?.capture) {
      isCapture = true
    }
    let grp = c.group
    if (activeQuest && !grp?.length) grp = huntQuestEncounter(activeQuest) ?? undefined
    const valid = (grp ?? []).filter(([id]) => !!enemies[id])
    for (const [id, n] of valid) {
      const def = enemies[id]!
      if (!targetName) targetName = def.name
      if (isLayerBoss(id)) isBoss = true
      enemyMax = Math.max(enemyMax, def.level)
      totalCount += n
    }
  }

  if (totalCount === 0 || enemyMax === 0) return empty
  const diff = partyMax - enemyMax
  const canCrush = !isBoss && !isCapture && diff >= OVERLEVEL_SKIP_DIFF
  return {
    canCrush,
    partyMax,
    enemyMax,
    diff,
    isBoss,
    targetName: targetName || mainCell.name || '敵軍',
    totalCount,
  }
}

/** 戰前直接碾壓：不進入戰鬥介面，直接結算勝利、清格並發放全部經驗／金幣／掉落獎勵 */
export function crushCellEncounter(
  state: GameState,
  x: number,
  y: number,
  opts?: {
    allies?: string[]
    support?: boolean
    mode?: 'ambush' | 'direct'
    extraCells?: { x: number; y: number }[]
  },
): StepResult {
  const info = preCombatCrushInfo(state, x, y, opts?.mode === 'direct' ? opts.extraCells : undefined)
  if (!info.canCrush) return {}
  const res = engageCellEncounter(state, x, y, opts)
  if (!res.combat) return {}
  state.combat = res.combat
  try {
    act(state, { type: 'skip_overlevel' })
    const report = finishCombat(state)
    afterCombat(state, report)
    delete state.combat
    return { report }
  } catch {
    delete state.combat
    return {}
  }
}

/**
 * 不算錯誤的「走不了」：撞牆、旅途往回走或走到底、眼前有事要先處理。回傳給玩家的簡短提示（null 表示可以走）；
 * 地圖輕輕晃一下並顯示提示，不跳出錯誤訊息
 */
export function blockedMove(state: GameState, dx: number, dy: number): string | null {
  if (Math.abs(dx) + Math.abs(dy) !== 1) return null
  // 眼前有要先處理的事（面板已經顯示了）
  try {
    assertNoStandoff(state)
  } catch (e) {
    return (e as Error).message
  }
  if (state.townEvent) return '先決定怎麼應付眼前的事'
  const area = currentArea(state)
  const p = position(state)
  if (area.kind === 'road') {
    if (dx !== 1 || dy !== 0) return '旅途只能往前走'
    if (state.roadEvent) return '先決定怎麼應付眼前的事'
    if (!area.cells[p.x + 1]) return '已經走到底了'
    return null
  }
  return walkable(cellAt(area, p.x + dx, p.y + dy)) ? null : '那邊走不過去'
}

/** 城門／進城出城範圍觸發半徑（切比雪夫距離 ≤ 2，到達城門門口範圍即可出城／回城／旅行，無需精準踩死單格） */
export const GATE_TRIGGER_RADIUS = 2

/** 在自身與指定半徑（切比雪夫距離 ≤ radius）內，依距離由近到遠尋找符合條件的可觸發地格 */
export function findTriggerCellInRange(
  state: GameState,
  pred: (cell: Cell, x: number, y: number) => boolean,
  radius = 1,
  preferredPos?: { x: number; y: number },
): { cell: Cell; x: number; y: number } | null {
  const area = currentArea(state)
  const p = position(state)
  const r = Math.max(0, Math.floor(radius))
  if (preferredPos && Math.max(Math.abs(preferredPos.x - p.x), Math.abs(preferredPos.y - p.y)) <= r) {
    const c = cellAt(area, preferredPos.x, preferredPos.y)
    if (c && pred(c, preferredPos.x, preferredPos.y)) return { cell: c, x: preferredPos.x, y: preferredPos.y }
  }
  let best: { cell: Cell; x: number; y: number; d2: number } | null = null
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const x = p.x + dx
      const y = p.y + dy
      const c = cellAt(area, x, y)
      if (!c || !pred(c, x, y)) continue
      const d2 = dx * dx + dy * dy
      if (!best || d2 < best.d2) best = { cell: c, x, y, d2 }
    }
  }
  return best ? { cell: best.cell, x: best.x, y: best.y } : null
}

/** 在自身與周邊 1 格（切比雪夫距離 ≤ 1，依「指定格 → 腳下 → 上下左右 → 四斜角」優先順序）尋找符合條件的可觸發地格 */
export function findAdjacentTriggerCell(
  state: GameState,
  pred: (cell: Cell, x: number, y: number) => boolean,
  preferredPos?: { x: number; y: number },
): { cell: Cell; x: number; y: number } | null {
  return findTriggerCellInRange(state, pred, 1, preferredPos)
}

/** 自身或周邊 1 格內的出入口（link）通往哪一區（沒有時 null）；只讀名字，不生成地圖 */
export function linkTargetName(state: GameState): string | null {
  const hit = findAdjacentTriggerCell(state, (c) => c.kind === 'link' && !!c.link)
  if (!hit?.cell.link) return null
  const key = hit.cell.link.area
  const park = parkOfLink(key)
  if (park) return locationById(park).name
  try {
    return key.startsWith('sm/') ? specialMapOfKey(key)?.name ?? '別處' : getArea(state, key).name
  } catch {
    return '別處'
  }
}

/** 輕量讀取任一 link.area 目標的簡短路標名（不觸發新地圖生成，用於地圖出入口醒目標示） */
export function linkAreaShortName(state: GameState, key: string): string {
  const park = parkOfLink(key)
  if (park) return locationById(park).name
  if (key.startsWith('sm/')) return specialMapOfKey(key)?.name ?? '別處'
  const cached = state.areas?.[key]?.name
  const stripTown = (full: string) => {
    const parts = full.split('・')
    return (parts[parts.length - 1] ?? full).trim()
  }
  if (cached) return stripTown(cached)
  const slash = key.indexOf('/')
  if (slash > 0) {
    const locId = key.slice(0, slash)
    const blockId = key.slice(slash + 1)
    try {
      const loc = locationById(locId)
      const blk = blocksFor(loc).find((b) => b.id === blockId)
      if (blk?.name) return stripTown(blk.name.split('{town}').join(loc.name).split('{palace}').join(palaceName(loc)))
    } catch {
      // ignore unknown location
    }
  }
  return '別處'
}

/** 腳下的路口通往的區域（不是路口或找不到時是 undefined） */
function linkTarget(state: GameState): Area | undefined {
  const cell = currentCell(state)
  if (cell.kind !== 'link' || !cell.link || cell.link.area.startsWith('sm/') || parkOfLink(cell.link.area)) return undefined
  try {
    return getArea(state, cell.link.area)
  } catch {
    return undefined
  }
}

function leavingMoonHall(state:GameState,target:Area) {
  return state.position?.area==='silvermoon/moon_hall' && target.key==='silvermoon/palace'
}

/** 腳下的路口通往的區域被衛兵擋著時的原因（貴族區、王城；畫面顯示用） */
export function linkEntryBlock(state: GameState): { reason: string; zone: string } | null {
  const target = linkTarget(state)
  const reason = target && !leavingMoonHall(state,target) && zoneEntryBlock(state, target.zone, !!summonedInto(state, target.key))
  return reason ? { reason, zone: target.zone! } : null
}

/** 站在通往王城的路口時，回傳王城的名字（例如「皇宮」）；不是時丟出錯誤 */
export function palaceGateName(state: GameState): string {
  if (linkTarget(state)?.zone !== 'palace') throw new Error('這裡不是王城的大門')
  return palaceName(locationById(state.location))
}

/** 在通往王城的路口說服衛兵放行（只擲骰，不經過行動判定） */
export function persuadePalaceGuard(state: GameState): Report {
  return persuadeGuard(state, palaceGateName(state))
}

/**
 * 走過腳下的出入口，換到相連的區域（城鎮的各區、房子的門、特殊地圖的通道）。
 * 走到出入口上不會自動換區：玩家按 E 或格子資訊的按鈕才過去。不另外花時間（走上來那一步已經算了）。
 */
export function crossLink(state: GameState, targetPos?: { x: number; y: number }): StepResult {
  if (state.combat) throw new Error('戰鬥進行中')
  assertNoStandoff(state)
  if (state.townEvent) throw new Error('先決定怎麼應付眼前的事')
  const area = currentArea(state)
  const hit = findAdjacentTriggerCell(state, (c) => c.kind === 'link' && !!c.link, targetPos)
  if (!hit?.cell.link) throw new Error('這裡沒有通往別處的路')
  const { cell, x, y } = hit
  // 入口廣場通往園區：從入口進那座地下城
  const park = parkOfLink(cell.link.area)
  if (park) {
    enterPark(state, park, { area: area.key, x, y })
    return {}
  }
  const target = getArea(state, cell.link.area)
  // 貴族區與王城有衛兵把守
  const blocked = !leavingMoonHall(state,target) && zoneEntryBlock(state, target.zone, !!summonedInto(state, target.key))
  if (blocked) throw new Error(blocked)
  // 自己的房子：還在施工的樓層走不過去（homeExpand.ts）
  const building = constructionBlock(state, target)
  if (building) throw new Error(building)
  // 主人的家：走出大門前要主人同意
  if (cell.dir === 'out' && atMasterHome(state, area)) assertMayLeaveHouse(state)
  // 進出特殊地圖：記下回程與地點
  if (area.kind === 'special' || target.kind === 'special') onAreaChange(state, area, target, { x, y })
  placeAt(state, target, cell.link.x, cell.link.y)
  maybeTriggerBarracksVisitCutscene(state, target.key)
  if (area.kind !== 'settlement' && area.kind !== 'wild' && (target.kind === 'settlement' || target.kind === 'wild')) {
    syncWorldNpcMovement(state)
  }
  return {}
}

/** 移動到指定格子（只能是相鄰格）。 */
// ---- 點地圖上的格子走過去（畫面一格一格走，路上有事就停；game.ts 的 walkTo） ----

/** 走在路上不會發生事情的格子：空地、安全房，以及處理過的（打過的遭遇、採過的、開過的、觸發過的）。沒發現的陷阱在玩家看來就是空地 */
const QUIET_DONE: CellKind[] = ['encounter', 'elite', 'boss', 'resource', 'chest', 'trap']
function quietCell(c: Cell): boolean {
  const walkway: CellKind[] = ['floor', 'alley', 'bridge', 'plaza', 'carpet', 'bed', 'safe', 'yard', 'grass', 'tallgrass', 'trail']
  return walkway.includes(c.kind) || (c.kind === 'trap' && !c.done) || (QUIET_DONE.includes(c.kind) && !!c.done)
}
/** 找不到安靜的路時，聚落裡可以穿過設施（可能遇到城鎮事件）；遭遇、寶箱、任務點、出入口、樓梯照樣不經過 */
const NEVER_THROUGH: CellKind[] = ['encounter', 'elite', 'boss', 'resource', 'chest', 'quest', 'link', 'exit', 'stairs_down', 'stairs_up', 'event']

/**
 * 從現在的位置走到 (x, y) 的路（不含起點；終點可以是任何走得過去的格子）。只要路上走得過去就算到得了：
 * 還沒揭開的地方也直接走（走過去就揭開了），免得站在黑暗裡點哪都「到不了」。
 * 路上先只走安靜的格子，走不到時聚落裡才穿過設施。旅途上（一格一天）、走不到、或就在原地時回傳 null
 */
export function pathTo(state: GameState, x: number, y: number): { x: number; y: number }[] | null {
  if (state.combat) return null
  const area = currentArea(state)
  if (area.kind === 'road') return null
  const from = position(state)
  const goal = cellAt(area, x, y)
  if ((from.x === x && from.y === y) || !walkable(goal)) return null
  const search = (through: (c: Cell) => boolean) => {
    const key = (cx: number, cy: number) => cy * area.width + cx
    const prev = new Map<number, number>([[key(from.x, from.y), -1]])
    const queue = [key(from.x, from.y)]
    for (let qi = 0; qi < queue.length; qi++) {
      const k = queue[qi]!
      const cx = k % area.width
      const cy = Math.floor(k / area.width)
      if (cx === x && cy === y) {
        const out: { x: number; y: number }[] = []
        for (let c = k; c !== key(from.x, from.y); c = prev.get(c)!) out.unshift({ x: c % area.width, y: Math.floor(c / area.width) })
        return out
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx
        const ny = cy + dy
        const nk = key(nx, ny)
        const c = cellAt(area, nx, ny)
        if (!c || prev.has(nk) || !walkable(c)) continue
        if (!(nx === x && ny === y) && !through(c)) continue
        prev.set(nk, k)
        queue.push(nk)
      }
    }
    return null
  }
  return search(quietCell) ?? search((c) => !NEVER_THROUGH.includes(c.kind))
}

export function moveTo(state: GameState, x: number, y: number): StepResult {
  const p = position(state)
  return move(state, x - p.x, y - p.y)
}

/**
 * 遭遇格上的怪物整組都被刪掉時的替代：這個地方現在的遭遇表。
 * 層主換成這一層現在的層主，強敵換成最強的一組再多一隻，一般遭遇隨機挑一組。找不到時回傳空的。
 */
export function substituteGroup(state: GameState, area: Area, kind: 'encounter' | 'elite' | 'boss', region?: string): EncounterGroup {
  const loc = locationById(area.location)
  const valid = (g: EncounterGroup | undefined): g is EncounterGroup => !!g?.length && g.every(([id]) => !!enemies[id])
  const layer = area.kind === 'dungeon' ? DUNGEON_LAYERS[area.layer ?? 0]?.id as DungeonLayerId : undefined
  if (kind === 'boss' && layer && layer !== 'outskirts') {
    const boss = dungeonEncounters[loc.id]?.bosses?.[layer] ?? dungeonEncounters[loc.id]?.boss
    if (valid(boss)) return boss
  }
  const table = ((layer ? dungeonEncounters[loc.id]?.[layer] : undefined) ?? wildEncounters(region ?? loc.region)).filter(valid)
  if (!table.length) return []
  if (kind === 'encounter') return withRng(state, (rng) => rng.pick(table))
  const strongest = [...table].sort((a, b) => b.reduce((s, [, n]) => s + n, 0) - a.reduce((s, [, n]) => s + n, 0))[0]!
  return strongest.map(([id, n], i) => [id, i === 0 ? n + 1 : n] as [string, number])
}

function enterCell(state: GameState, area: Area, x: number, y: number, cell: Cell): StepResult {
  const loc = locationById(area.location)
  // 線索池裡沒人知道的事件點：走到了就記進冒險筆記（自己遇到的）
  if (cell.intel && !cell.done) stumbleOnLead(state, cell.intel)
  switch (cell.kind) {
    case 'encounter':
    case 'elite':
    case 'boss': {
      if (cell.done || !cell.group?.length) return {}
      // 玩家刪掉的自建怪物：拿掉不存在的；整組都沒了就換成這裡現在的遭遇（層主、強敵照原本的強度）
      let group = cell.group.filter(([id]) => !!enemies[id])
      if (!group.length) group = substituteGroup(state, area, cell.kind)
      if (!group.length) {
        cell.done = true
        if (cell.intel) finishIntel(state, cell.intel)
        return {}
      }
      cell.group = group
      // 特殊地圖的 BOSS 格：場景帶上 BOSS 的名字；僅世界 Boss 本體討伐格允許周邊冒險者合戰，常規交戰絕不拉路人
      const wb = cell.kind === 'boss' ? worldBossAt(area.key, x, y) : undefined
      const engagedAllies = filterSameSquadAllies(state, cell.skirmish?.allies ?? [])
      let isSupport = false
      let jointAllies: string[] = []
      if (engagedAllies.length > 0) {
        const disparity = evaluateSkirmishDisparity(state, engagedAllies, group, {
          isElite: cell.kind === 'elite',
          isBoss: cell.kind === 'boss',
        })
        if (!disparity.overwhelming) {
          const allyNames = engagedAllies.map((id) => state.npcs?.[id]?.name ?? '冒險者').join('、')
          const leadEnemyName = enemies[group[0]?.[0] ?? '']?.name ?? '魔物'
          return {
            blocked: `${allyNames}（Lv.${disparity.allyMaxLevel}）正與 ${leadEnemyName}（Lv.${disparity.enemyMaxLevel}）勢均力敵交戰中，常規交戰不可助戰（僅實力懸殊巨大時開放支援）`,
          }
        }
        isSupport = true
        jointAllies = engagedAllies
      } else if (wb) {
        jointAllies = nearbyJointAllies(state, area, x, y, 3, 4, { allowStrangers: true })
      }
      const scene = isSupport
        ? `${area.name}・危急助戰（實力懸殊）`
        : wb
          ? `${area.name}・世界 Boss・${wb.name}`
          : cell.kind === 'boss' && cell.name
            ? `${area.name}・${cell.name}`
            : area.name
      return {
        combat: startCombat(state, group, {
          scene,
          cell: { area: area.key, x, y },
          dark: inDarkness(state, area),
          deploy: true,
          ...(jointAllies.length ? { jointAllies, jointBattle: isSupport ? 'support' : 'nearby' } : {}),
          ...(isSupport ? { supportRewardCc: cell.skirmish?.rewardCc ?? 100 } : {}),
        }),
      }
    }
    case 'trap': {
      if (cell.done) return {}
      cell.done = true
      return { report: springTrap(state, area, loc) }
    }
    case 'resource': {
      if (cell.done || !cell.item) return {}
      cell.done = true
      const report = gather(state, area, cell.item)
      // 採集時的地下城事件（花粉、觸手植物……）：採到之後才發生
      maybeDungeonEvent(state, 'gather')
      return { report }
    }
    case 'chest': {
      if (cell.done) return {}
      // 園區的擬態寶箱：打開時跳起來，變成一格遭遇（打贏就清除）
      if (cell.mimic && enemies[cell.mimic]) {
        const group: EncounterGroup = [[cell.mimic, 1]]
        Object.assign(cell, { kind: 'encounter', group })
        delete cell.mimic
        delete cell.level
        return { combat: startCombat(state, group, { scene: `${area.name}・擬態寶箱`, cell: { area: area.key, x, y }, dark: inDarkness(state, area), surprise: 'enemy', deploy: true }) }
      }
      // 上鎖的寶箱：站在上面選開鎖的方式（靈巧、力量或智力）
      if (cell.lock) return {}
      if (cell.specialLoot === DEPRIVED_CAVE_BOSS_CHEST_LOOT) {
        cell.done = true
        return { report: openCaveBossChest(state, area) }
      }
      if (area.kind === 'settlement' && !cell.intel) {
        ;(state.flags ??= {})[openedChestFlag(area.key, x, y)] = true
        area.cells[y * area.width + x] = { kind: 'floor' }
        return { report: openSettlementChest(state, area) }
      }
      cell.done = true
      // 情報的藏寶處：結束這則情報
      if (cell.intel) finishIntel(state, cell.intel)
      // 寶箱的地下城事件：成人向的（擬態寶箱）取代寶箱，裡面的東西看回應；普通的在寶箱照常打開之後發生
      if (!cell.intel && maybeDungeonEvent(state, 'chest') && pendingDungeonEvent(state)?.tags?.includes('adult')) return {}
      return { report: openChest(state, area, cell.level ?? 1, isRelic(state, cell.intel)) }
    }
    case 'event': {
      // 線索事件（leadEvents.ts）：等主角回應；旅途上的事件格在 road.ts
      if (area.kind !== 'road') startLeadEvent(state, area, x, y, cell)
      return {}
    }
    default:
      return {}
  }
}

function eventReport(state: GameState, area: Area, minutes: number): Report {
  const pc = player(state)
  const loc = locationById(area.location)
  const start = { ...state.time }
  return {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start, end: addHours(start, minutes / 60) },
    location: { at: area.location, region: loc.region, scene: area.name },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    outcome: { result: 'neutral' },
    changes: {},
    narration: { pov: 'second_person', length: 'short' },
    lore_keys: [loc.name, regionById(loc.region).name],
  }
}

function springTrap(state: GameState, area: Area, loc: Location): Report {
  const spec = DUNGEON_LAYERS[area.layer ?? 0]!
  const report = eventReport(state, area, 5)
  // 隊伍中靈巧最高的人負責察覺陷阱；陷阱類的工具（探路長竿）有加值
  const scout = [...state.party].filter((m) => m.hp > 0).sort((a, b) => attrOf(b, 'dex') - attrOf(a, 'dex'))[0] ?? player(state)
  const before = state.party.map((m) => ({ ...m }))
  const tool = bestTool(state, 'trap')
  const parts = [...checkParts(scout, { context: 'trap', attr: 'dex' }), ...(tool ? [{ label: tool.name, value: tool.bonus }] : [])]
  const dice = withBonus('1d20', sumParts(parts))
  const r = withRng(state, (rng) => roll(rng, dice))
  // 黑暗又沒有光：更難察覺
  const dark = inDarkness(state, area)
  const dc = spec.trap_dc + (dark ? lightingRules.dark.trap_dc : 0)
  const success = r.total >= dc
  const effects: NonNullable<Report['timeline']>[number]['effects'] = []
  // 沒察覺：可能遇到陷阱的地下城事件，事件取代陷阱的傷害；察覺了：存檔規則開著時問要不要主動觸發
  const event = !success && maybeDungeonEvent(state, 'trap')
  const lure = success && offerTrapLure(state)
  // 園區：沒察覺的陷阱是媚藥機關，不扣生命、魅氣大增（下一場戰鬥帶著慾望開場）
  const lewdTrap = !success && !event && parkPlaza(area.location) ? parkTrap(state, scout.id) : 0
  if (!success && !event && !lewdTrap) {
    const dmg = withRng(state, (rng) => roll(rng, spec.trap_damage).total)
    scout.hp = Math.max(1, scout.hp - dmg)
    effects.push({ type: 'damage', target: scout.id, amount: dmg })
  }
  report.kind = 'event'
  report.timeline = [{
    seq: 1, actor: scout.id, action: `靈巧檢定・察覺陷阱${tool ? `（${tool.name} +${tool.bonus}）` : ''}${dark ? '（一片漆黑）' : ''}`,
    roll: {
      dice, value: r.total, dc,
      ...rollBreakdown(r.rolls[0]!, parts, dark ? { dcParts: [{ label: '陷阱', value: spec.trap_dc }, { label: '一片漆黑', value: lightingRules.dark.trap_dc }] } : {}),
    },
    result: success ? 'success' : 'fail', effects,
  }]
  report.party = state.party.map((m, i) => snapshot(m, before[i], player(state)))
  report.outcome = {
    result: success ? 'success' : 'failure',
    summary: success ? `${scout.name}及時察覺${area.name}的陷阱。${lure ? '要不要主動觸發它？' : ''}` : event ? `${scout.name}沒有察覺${area.name}的陷阱——機關對準的是你。`
      : lewdTrap ? `${scout.name}觸發了${area.name}的媚藥機關，甜膩的霧噴了一身（魅氣 +${Math.round(lewdTrap * 100)}%）。` : `${scout.name}觸發了${area.name}的陷阱。`,
    tags: ['陷阱', ...(dark ? ['黑暗'] : [])],
  }
  report.lore_keys!.push(loc.name)
  return commitReport(state, report)
}

/** 一個採集點採到幾份：存檔規則的採集量，小數的部分是機率 */
export function gatherQty(state: GameState): number {
  const mult = gameRule(state, 'gatherMult')
  const base = Math.floor(mult)
  const extra = mult - base
  return Math.max(1, base + (extra > 0 && withRng(state, (rng) => rng.chance(extra)) ? 1 : 0))
}

function gather(state: GameState, area: Area, item: string): Report {
  const report = eventReport(state, area, 10)
  report.kind = 'action'
  if (item === '古錢') {
    const money = rewardMoney(state, withRng(state, (rng) => rng.int(10, 60)))
    report.changes.money_cc = money
    report.outcome = { result: 'success', summary: `在${area.name}找到一些古錢。`, tags: ['採集'] }
  } else {
    const qty = gatherQty(state)
    report.changes.items_gained = [{ name: item, qty, owner: 'pc' }]
    report.outcome = { result: 'success', summary: `在${area.name}採集到${item}${qty > 1 ? ` ×${qty}` : ''}。`, tags: ['採集'] }
  }
  return commitReport(state, report)
}

/** 打開上鎖寶箱的方式：靈巧開鎖（開鎖類的工具有加值）、力量硬撬、智力研究機關 */
export type LockMethod = 'dex' | 'str' | 'int'
export const LOCK_METHODS: Record<LockMethod, { name: string; success: string; fail: string }> = {
  dex: { name: '開鎖', success: '撬開了鎖', fail: '對著鎖頭搗鼓了一陣，還是打不開' },
  str: { name: '硬撬', success: '把鎖硬生生扳斷了', fail: '使盡了力氣，寶箱還是紋風不動' },
  int: { name: '研究機關', success: '看穿了鎖的機關，輕輕一按就開了', fail: '研究了半天，還是看不出機關的門道' },
}

/** 這種方式由誰來做：隊伍中這項屬性最高、還站得起來的人 */
export function lockPicker(state: GameState, method: LockMethod): Character {
  return [...state.party].filter((m) => m.hp > 0).sort((a, b) => attrOf(b, method) - attrOf(a, method))[0] ?? player(state)
}

/**
 * 上鎖的寶箱：用選的方式檢定（DC 是寶箱的鎖）。
 * 成功就打開；失敗時寶箱還在，可以再試或換一種方式（每次 10 分鐘）。
 */
function pickLockAt(state: GameState, area: Area, cell: Cell, method: LockMethod): Report {
  const loc = locationById(area.location)
  const report = eventReport(state, area, 10)
  const how = LOCK_METHODS[method]
  const picker = lockPicker(state, method)
  const tool = method === 'dex' ? bestTool(state, 'lockpick') : undefined
  const dc = cell.lock!
  const extra = checkModifiers(picker, { context: 'lock', attr: method })
  const parts = [...attrParts(picker, method), ...(tool ? [{ label: tool.name, value: tool.bonus }] : []), ...extra]
  const dice = withBonus('1d20', sumParts(parts))
  const r = withRng(state, (rng) => roll(rng, dice))
  const natural = r.rolls[0] ?? 10
  const success = natural === 20 || (natural !== 1 && r.total >= dc)
  const entry = {
    seq: 1, actor: picker.id, action: `${attrName(method)}檢定・${how.name}${tool ? `（${tool.name} +${tool.bonus}）` : ''}${modifierNote(extra)}`,
    roll: { dice, value: r.total, dc, ...rollBreakdown(natural, parts) }, result: success ? 'success' as const : 'fail' as const,
  }
  if (!success) {
    report.timeline = [entry]
    report.outcome = {
      result: 'failure',
      summary: `${picker.name}${how.fail}。可以再試一次，或換一種方式。`,
      tags: ['寶箱', '上鎖'],
    }
    if (method === 'dex') {
      const mRes = gainPerkMastery(picker, 'light_fingers', 10, report, '嘗試撬開上鎖寶箱')
      if (mRes?.summaryText) report.outcome.summary += ` ${mRes.summaryText}`
    }
    report.lore_keys!.push(loc.name)
    return commitReport(state, report)
  }
  delete cell.lock
  cell.done = true
  if (cell.intel) finishIntel(state, cell.intel)
  advanceTime(state, 10 / 60)
  // 寶箱的地下城事件：和沒上鎖的寶箱一樣（原本開鎖之後不會發生，深層的寶箱大多上鎖）；成人向的取代寶箱
  if (!cell.intel && maybeDungeonEvent(state, 'chest') && pendingDungeonEvent(state)?.tags?.includes('adult')) {
    report.timeline = [entry]
    report.outcome = { result: 'success', summary: `${picker.name}${how.success}。`, tags: ['寶箱', '上鎖'] }
    if (method === 'dex') {
      const mRes = gainPerkMastery(picker, 'light_fingers', 25, report, '成功撬開上鎖寶箱')
      if (mRes?.summaryText) report.outcome.summary += ` ${mRes.summaryText}`
    }
    report.lore_keys!.push(loc.name)
    return commitReport(state, report)
  }
  const opened =
    area.kind === 'settlement' && !cell.intel
      ? openSettlementChest(state, area)
      : openChest(state, area, cell.level ?? 1, isRelic(state, cell.intel))
  opened.timeline = [entry, ...(opened.timeline ?? [])]
  opened.outcome.summary = `${picker.name}${how.success}。${opened.outcome.summary ?? ''}`
  opened.outcome.tags = [...(opened.outcome.tags ?? []), '上鎖']
  if (method === 'dex') {
    const mRes = gainPerkMastery(picker, 'light_fingers', 25, opened, '成功撬開上鎖寶箱')
    if (mRes?.summaryText) opened.outcome.summary += ` ${mRes.summaryText}`
  }
  return opened
}

/** 站在上鎖的寶箱上：選一種方式試著打開 */
export function pickLock(state: GameState, method: LockMethod = 'dex'): Report {
  if (state.combat) throw new Error('戰鬥中不能這麼做')
  assertNoStandoff(state)
  if (!LOCK_METHODS[method]) throw new Error('沒有這種開法')
  const area = currentArea(state)
  const cell = currentCell(state)
  if (cell.kind !== 'chest' || cell.done || !cell.lock) throw new Error('這裡沒有上鎖的寶箱')
  return pickLockAt(state, area, cell, method)
}

/** 打開寶箱：錢、消耗品、裝備與打造材料（gear.json 的 chests） */
/** 情報、線索的寶箱是冒險者的遺物 */
function isRelic(state: GameState, id: string | undefined): boolean {
  return !!id && (leadById(state, id) ?? intelById(state, id))?.event === 'relic'
}

function openChest(state: GameState, area: Area, level: number, relic = false, clean = false): Report {
  const report = eventReport(state, area, 5)
  report.kind = 'event'
  const layer = DUNGEON_LAYERS[area.layer ?? 0]!.id
  const t = gearRules.chests[layer] ?? gearRules.chests.outskirts!
  const items: { name: string; qty: number; owner: 'pc' }[] = []
  const add = (name: string) => {
    const x = items.find((i) => i.name === name)
    if (x) x.qty++
    else items.push({ name, qty: 1, owner: 'pc' })
  }
  const extra = parkPlaza(area.location) ? parkRules().chest_items : []
  // 地點指定的材料系列（緋夢樂園底下的遺跡開歡愉系列）
  const series = geography.locations.find((l) => l.id === area.location)?.material_series
  let foundBlueprint: string | undefined
  const money = withRng(state, (rng) => {
    for (const [name, p] of [...t.items, ...extra]) if (itemDef(name) && rng.chance(p)) add(name)
    if (rng.chance(t.gear)) add(registerGear(state, randomGear(rng, level, undefined, series)))
    if (t.gear_extra && rng.chance(t.gear_extra)) add(registerGear(state, randomGear(rng, level, undefined, series)))
    // 打造材料：那一級的通用材料加上這裡的怪物會掉的，平均抽一種
    let local: Set<string> | undefined
    for (const [tier, p] of chestForgeTable(layer, level)) {
      if (!rng.chance(p)) continue
      const pool = chestForgeCandidates(rng.pick(MATERIAL_KINDS), tier, series, (local ??= localLootItems(area.location)))
      if (pool.length) add(rng.pick(pool))
    }
    // 圖紙（R21）：照層數的機率多一張還沒有的
    const bp = rng.chance(blueprintRules().chest[layer] ?? 0) ? randomBlueprint(state, rng) : undefined
    if (bp) foundBlueprint = bp
    // 戲法秘籍（Phase 3 軌 3）：寶箱依層級機率額外開出 1 本戲法秘籍
    const tome = rollChestCantripTome(state, rng, layer)
    if (tome) add(tome)
    return rng.int(t.money[0], t.money[1]) * level
  })
  if (foundBlueprint) grantBlueprint(state, foundBlueprint)
  report.changes.money_cc = rewardMoney(state, money)
  // 寶箱裡的詛咒具（docs/LEWD_STATS.md 第 7.2 節）：一碰就自己扣到主角身上；內容篩選關掉「主角非自願」時照常放進行囊
  const cursed: string[] = []
  if (!relic && !clean) {
    for (const i of [...items]) {
      if (!itemDef(i.name)?.gear?.curse) continue
      const note = restrainPc(state, report, i.name)
      if (!note || !pcOf(state).gear || !Object.values(pcOf(state).gear!).some((g) => g?.name === i.name)) continue
      cursed.push(note)
      if (--i.qty <= 0) items.splice(items.indexOf(i), 1)
    }
  }
  // 詛咒具扣上時換下來的裝備（restrainPc 已經放進 items_gained）要留著
  if (items.length) report.changes.items_gained = [...items, ...(report.changes.items_gained ?? [])]
  report.outcome = {
    result: 'success',
    summary: `${relic ? `在${area.name}找到冒險者的遺物，從他們留下的行囊裡翻出` : `在${area.name}打開一個寶箱：`}${[formatMoney(money), ...items.map((i) => (i.qty > 1 ? `${i.name}×${i.qty}` : i.name)), ...(foundBlueprint ? [blueprintName(foundBlueprint)] : [])].join('、')}。`,
    tags: [relic ? '遺物' : '寶箱', ...(cursed.length ? ['詛咒'] : [])],
  }
  if (cursed.length) report.outcome.summary += `寶箱底下的東西一碰就自己扣了上來：${cursed.join('；')}。`
  return commitReport(state, report)
}

// ---- 地圖小物件翻找與相鄰寶箱開啟 ----

export const SEARCHABLE_PROPS = new Set<CellKind>([
  'barrel', 'shelf', 'crate', 'nightstand', 'cart', 'well', 'table',
])

export interface NearbyInteractable {
  kind: CellKind
  x: number
  y: number
  name: string
  action: 'chest' | 'search' | 'board'
  done: boolean
}

/** 掃描主角周邊（含腳下與周圍 8 格）可開啟的寶箱與可翻找的小物件 */
export function nearbyInteractables(state: GameState): NearbyInteractable[] {
  const area = currentArea(state)
  const p = position(state)
  const out: NearbyInteractable[] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = p.x + dx
      const y = p.y + dy
      const c = cellAt(area, x, y)
      if (!c) continue
      if (c.kind === 'board') {
        out.push({ kind: 'board', x, y, name: cellName('board'), action: 'board', done: false })
      } else if (c.kind === 'chest' && !c.done && !c.lock && !c.mimic && !state.flags?.[openedChestFlag(area.key, x, y)]) {
        out.push({ kind: 'chest', x, y, name: cellName('chest'), action: 'chest', done: false })
      } else if (SEARCHABLE_PROPS.has(c.kind)) {
        out.push({
          kind: c.kind,
          x,
          y,
          name: cellName(c.kind),
          action: 'search',
          done: !!state.flags?.[searchedPropFlag(area.key, x, y)],
        })
      }
    }
  }
  const rank = (a: NearbyInteractable) => (a.action === 'board' ? 0 : a.action === 'chest' ? 1 : 2)
  return out.sort((a, b) => rank(a) - rank(b) || Number(a.done) - Number(b.done))
}

const PROP_EMPTY_FLAVOR: Partial<Record<CellKind, string[]>> = {
  barrel: ['你在橡木酒桶縫隙裡摸索了一陣，只沾了點酒漬與木屑，裡面空空如也。', '掀開酒桶蓋瞧了一眼，裡頭只剩些許乾涸的酒渣。'],
  crate: ['你撬開木貨箱的木條往裡翻看，裡面塞滿了防撞稻草，沒有值錢物事。', '貨箱裡只堆著幾塊破麻布與空瓶，什麼也沒翻出來。'],
  shelf: ['你逐層翻找了木架角落，除了積灰與雜碎零星物件外別無收穫。', '木架上排著尋常瓶罐，沒發現遺落的東西。'],
  nightstand: ['你拉開床頭櫃抽屜仔細看了看，裡面只有幾滴凝結的蠟油，空無一物。', '床頭櫃上下兩層都翻過了，並沒找到忘下的東西。'],
  cart: ['你掀開貨車苫布翻了翻麻袋縫隙，裡頭全是普通的麥糠與捆繩。', '貨車車斗裡空蕩蕩的，只留著幾根乾草。'],
  well: ['你探頭往水井沿與石縫摸了一圈，只摸到冰涼濕滑的青苔。', '井口邊除了幾顆圓潤小石子外，什麼也沒有。'],
  table: ['你彎腰看了看木桌底下與凳縫，只看到幾片麵包屑，沒有遺失物。', '桌上桌下都檢查過了，空空如也。'],
}

/** 城內翻找小物件／城內普通箱子的固定極罕見出好貨機率（完全不與主角等級掛鉤，固定 1%） */
export const TOWN_PROP_JACKPOT_CHANCE = 0.01
export const TOWN_CHEST_JACKPOT_CHANCE = 0.01
const TOWN_JACKPOT_EQUIV_LEVEL = 7

function rollTownJackpotGear(rng: Rng): GearSpec | undefined {
  // 固定等效品質抽一件無詛咒好貨（與主角等級完全無關：1 級和 30 級機率與品質完全一致）
  for (let i = 0; i < 6; i++) {
    const g = randomGear(rng, TOWN_JACKPOT_EQUIV_LEVEL)
    if (!g.curse) return g
  }
  return undefined
}

function rummagePoolFor(kind: CellKind): string[] {
  const candidates = itemRules.items.filter((it) => {
    if (it.adult || it.gear?.curse || it.furniture || it.black_market || it.intel || it.seed || it.aging) return false
    // 城鎮日常翻找只會出尋常低價雜物／乾糧／基礎耗材（絕不出高價極品）
    if (it.price_cc <= 0 || it.price_cc > 55) return false
    return it.category === 'food' || it.category === 'material' || it.category === 'scroll'
  })
  const preferred = candidates.filter((it) => {
    if (kind === 'barrel' || kind === 'table') return it.category === 'food'
    if (kind === 'shelf' || kind === 'nightstand') return it.category === 'food' || it.category === 'scroll'
    if (kind === 'crate' || kind === 'cart') return it.category === 'material' || it.category === 'food'
    return true
  })
  const list = (preferred.length ? preferred : candidates).map((i) => i.name)
  return list.length ? list : ['乾糧', '小型治療藥水']
}

/** 城鎮內普通箱子開啟（固定爆率，完全不跟主角等級掛鉤：平時僅出零星銅幣與尋常物，僅固定 1% 機率摸出罕見好貨） */
function openSettlementChest(state: GameState, area: Area): Report {
  const report = eventReport(state, area, 5)
  report.kind = 'event'
  const items: { name: string; qty: number; owner: 'pc' }[] = []
  let jackpotName: string | undefined
  const money = withRng(state, (rng) => {
    const coins = rng.int(12, 45)
    // 固定 1% 極罕見好貨（不看等級）
    if (rng.chance(TOWN_CHEST_JACKPOT_CHANCE)) {
      const g = rollTownJackpotGear(rng)
      if (g) {
        jackpotName = registerGear(state, g)
        items.push({ name: jackpotName, qty: 1, owner: 'pc' })
      }
    } else if (rng.chance(0.45)) {
      // 平時 45% 附帶一件尋常廉價雜物／乾糧／基礎材料
      items.push({ name: rng.pick(rummagePoolFor('crate')), qty: 1, owner: 'pc' })
    }
    return coins
  })
  report.changes.money_cc = rewardMoney(state, money)
  if (items.length) report.changes.items_gained = items
  const parts = [formatMoney(money), ...items.map((i) => i.name)]
  report.outcome = {
    result: 'success',
    summary: jackpotName
      ? `在${area.name}打開一個箱子，竟在夾層暗格裡意外摸出塵封已久的好貨——${parts.join('、')}！`
      : `在${area.name}打開一個箱子，裡面收著些尋常物事：${parts.join('、')}。`,
    tags: jackpotName ? ['寶箱', '稀世驚喜'] : ['寶箱'],
  }
  return commitReport(state, report)
}

/** 翻找身邊的小物件（酒桶、木貨箱、貨架、床頭櫃、貨車、水井、木桌）：固定爆率、不與主角等級掛鉤，僅 1% 機率出好貨 */
export function searchProp(state: GameState, x: number, y: number): Report {
  assertNoStandoff(state)
  const area = currentArea(state)
  const p = position(state)
  if (Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) > 2) throw new Error('走近一點才能翻找')
  const cell = cellAt(area, x, y)
  if (!cell || !SEARCHABLE_PROPS.has(cell.kind)) throw new Error('這裡沒有可以翻找的物件')
  const flag = searchedPropFlag(area.key, x, y)
  if (state.flags?.[flag]) throw new Error(`這個${cellName(cell.kind)}已經翻找過了`)
  ;(state.flags ??= {})[flag] = true
  const report = eventReport(state, area, 2)
  const propName = cellName(cell.kind)
  const rollOutcome = withRng(state, (rng) => {
    const r = rng.next()
    // 固定 1% 極罕見好貨（不與主角等級掛鉤）
    if (r < TOWN_PROP_JACKPOT_CHANCE) {
      const g = rollTownJackpotGear(rng)
      if (g) return { kind: 'jackpot' as const, item: registerGear(state, g) }
      return { kind: 'item' as const, item: rng.pick(rummagePoolFor(cell.kind)) }
    }
    if (r < 0.45) {
      const lines = PROP_EMPTY_FLAVOR[cell.kind] ?? [`你仔細翻找了${propName}，但什麼也沒找到。`]
      return { kind: 'empty' as const, line: rng.pick(lines) }
    }
    if (r < 0.77) {
      const coins = cell.kind === 'well' ? rng.int(3, 16) : rng.int(5, 28)
      return { kind: 'money' as const, coins }
    }
    const pool = rummagePoolFor(cell.kind)
    return { kind: 'item' as const, item: rng.pick(pool) }
  })
  if (rollOutcome.kind === 'empty') {
    report.outcome = { result: 'success', summary: rollOutcome.line, tags: ['翻找', propName] }
  } else if (rollOutcome.kind === 'money') {
    report.changes.money_cc = rewardMoney(state, rollOutcome.coins)
    report.outcome = {
      result: 'success',
      summary: `你仔細翻找了${propName}，在角落摸出別人遺落的 ${formatMoney(rollOutcome.coins)}！`,
      tags: ['翻找', propName],
    }
  } else if (rollOutcome.kind === 'jackpot') {
    report.changes.items_gained = [{ name: rollOutcome.item, qty: 1, owner: 'pc' }]
    report.outcome = {
      result: 'success',
      summary: `你仔細翻找了${propName}，竟在暗層角落意外摸出一件難得的好貨：${rollOutcome.item}！`,
      tags: ['翻找', propName, '稀世驚喜'],
    }
  } else {
    report.changes.items_gained = [{ name: rollOutcome.item, qty: 1, owner: 'pc' }]
    report.outcome = {
      result: 'success',
      summary: `你仔細翻找了${propName}，翻出了一份尋常的 ${rollOutcome.item}。`,
      tags: ['翻找', propName],
    }
  }
  return commitReport(state, report)
}

/** 開啟身邊（或腳下）的寶箱：發放戰利品並讓寶箱永久從地圖上消失 */
export function openNearbyChest(state: GameState, x: number, y: number): Report {
  assertNoStandoff(state)
  const area = currentArea(state)
  const p = position(state)
  if (Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) > 2) throw new Error('走近一點才能開啟寶箱')
  const cell = cellAt(area, x, y)
  if (!cell || cell.kind !== 'chest' || cell.done) throw new Error('這裡沒有可開啟的寶箱')
  if (cell.lock) throw new Error('這個寶箱上了鎖，需要站上去開鎖')
  if (cell.mimic) throw new Error('這個寶箱透著詭異氣息，走上去靠近看看吧')
  const flag = openedChestFlag(area.key, x, y)
  if (state.flags?.[flag]) throw new Error('這個寶箱已經打開過了')
  ;(state.flags ??= {})[flag] = true
  if (cell.specialLoot === DEPRIVED_CAVE_BOSS_CHEST_LOOT) {
    cell.done = true
    return openCaveBossChest(state, area)
  }
  if (area.kind === 'settlement' && !cell.intel) {
    area.cells[y * area.width + x] = { kind: 'floor' }
    return openSettlementChest(state, area)
  }
  cell.done = true
  const level = Math.max(1, cell.level ?? 1)
  return openChest(state, area, level, false, false)
}

// ---- 格子上的動作 ----

/** 和敵對的人對峙時，不能離開 */
export function assertNoStandoff(state: GameState) {
  if (state.standoff) throw new Error('先處理眼前的對峙')
  if (state.pendingMark) throw new Error('先完成契約印記的刻印')
  if (state.pendingMasterEvent) throw new Error('先回應主人的要求')
  if (state.dungeonEvent || state.parasiteEvent || state.leadEvent || state.pregnancyEvent) throw new Error('先應付眼前的處境')
  if (state.pendingBirth || state.pendingChildNaming) throw new Error('先處理生產與為寶寶取名')
  if (state.pendingBroodBirth) throw new Error('先處理體內的苗床')
  if (state.trapLure) throw new Error('先決定要不要觸發察覺到的陷阱')
  if (state.pendingDefeat) throw new Error('先應付眼前的處境')
  if (state.captives?.npcs.length) throw new Error('先決定怎麼處置被制伏的人')
  if (state.pendingJoins?.length) throw new Error('先決定要不要讓想入隊的人加入（騰出位子或放棄）')
  const story = blockingNode(state)
  if (story) throw new Error(`先處理特殊任務「${story.def.title}」：${story.node.title}`)
}

/** 城門盤查：沒過時回傳盤查的紀錄（沒有擲骰時直接說明原因） */
function passGate(state: GameState): Report | undefined {
  const g = gateCheck(state)
  if (g.ok) return undefined
  if (g.report) return g.report
  throw new Error(g.reason)
}

/** 從城門門口範圍前往近郊（每天重新生成一次）。被衛兵攔下時回傳盤查的紀錄，不會出城。 */
export function goOutskirts(state: GameState): Report | undefined {
  if (state.location === 'novice_village') throw new Error('新手村没有近郊，请打开世界地图旅行')
  if (!findTriggerCellInRange(state, (c) => c.kind === 'gate', GATE_TRIGGER_RADIUS)) throw new Error('要在城門門口範圍內才能出城')
  assertNoStandoff(state)
  assertMasterAllows(state)
  const blocked = passGate(state)
  if (blocked) return blocked
  placeOutside(state)
  return undefined
}

/** 直接站到近郊的出口（不經過城門盤查，例如被擋在城外） */
export function placeOutside(state: GameState) {
  const loc = locationById(state.location)
  const key = outskirtsKey(loc.id)
  const fixed = !!outskirtsDef(loc.id)
  let area = state.areas?.[key]
  if (!area) {
    area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
    storeArea(state, area)
    spawnVisitors(state, area, findKind(area, 'exit'))
  } else if (fixed && area.kind === 'wild') {
    // 固定地形：地圖不重建，只刷新怪物與採集點、補上委託與情報點
    const newDay = (area.day ?? state.time.day) !== state.time.day
    area.day = state.time.day
    const existing = area
    withRng(state, (rng) => {
      respawnOutskirts(state, existing, rng, newDay)
      ensureQuestMarkers(state, existing, rng)
      ensureQuestTargets(state, existing, rng, wildEncounters(loc.region))
      ensureStoryMarkers(state, existing, rng)
      ensureIntelPoints(state, existing, rng)
    })
    ensureRandomAdventurerSquads(state, existing, findKind(existing, 'exit'))
  } else if (area.day !== state.time.day) {
    area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
    storeArea(state, area)
    spawnVisitors(state, area, findKind(area, 'exit'))
    ensureRandomAdventurerSquads(state, area, findKind(area, 'exit'))
  } else {
    const existing = area
    ensureRandomAdventurerSquads(state, existing, findKind(existing, 'exit'))
    withRng(state, (rng) => {
      ensureQuestMarkers(state, existing, rng)
      ensureQuestTargets(state, existing, rng, wildEncounters(loc.region))
      ensureStoryMarkers(state, existing, rng)
      ensureIntelPoints(state, existing, rng)
    })
  }
  const exit = findKind(area, 'exit')!
  placeAt(state, area, exit.x, exit.y)
  syncWorldNpcMovement(state)
}

/** 從近郊出口範圍回到城門。被衛兵攔下時回傳盤查的紀錄，不會進城。 */
export function returnToTown(state: GameState): Report | undefined {
  if (currentArea(state).kind !== 'wild' || !findTriggerCellInRange(state, (c) => c.kind === 'exit', GATE_TRIGGER_RADIUS)) throw new Error('要在近郊的出口範圍內才能回城')
  assertNoStandoff(state)
  const blocked = passGate(state)
  if (blocked) return blocked
  enterTownGate(state)
  return undefined
}

function enterTownGate(state: GameState) {
  const loc = locationById(state.location)
  const blocks = blocksFor(loc)
  const gateBlock = blocks.find((b) => b.grid.some((row) => row.includes('E'))) ?? blocks[0]!
  const area = buildBlock(loc, gateBlock)
  const gate = findKind(area, 'gate')!
  placeAt(state, area, gate.x, gate.y)
  syncWorldNpcMovement(state)
}

/** 走下行階梯：生成下一層並站在它的上行階梯。 */
export function descend(state: GameState) {
  assertNoStandoff(state)
  const area = currentArea(state)
  if (!findAdjacentTriggerCell(state, (c) => c.kind === 'stairs_down') || area.layer === undefined) throw new Error('這裡沒有往下的階梯')
  const loc = locationById(area.location)
  const next = area.layer + 1
  let target = state.areas?.[layerKey(loc.id, next)]
  if (!target) {
    target = withRng(state, (rng) => generateLayer(state, loc, next, rng))
    storeArea(state, target)
    spawnVisitors(state, target, findKind(target, 'stairs_up'))
  }
  const up = findKind(target, 'stairs_up')!
  placeAt(state, target, up.x, up.y)
  reachLayer(state, next)
}

/** 走上行階梯回到上一層的下行階梯。 */
export function ascend(state: GameState) {
  assertNoStandoff(state)
  const area = currentArea(state)
  if (!findAdjacentTriggerCell(state, (c) => c.kind === 'stairs_up') || !area.layer) throw new Error('這裡沒有往上的階梯')
  const prev = getArea(state, layerKey(area.location, area.layer - 1))
  const down = findKind(prev, 'stairs_down')!
  placeAt(state, prev, down.x, down.y)
}

/** 戰鬥結束後：獲勝清除格子；撤退退回上一格；戰敗被送回城鎮或地下城入口外。 */
export function afterCombat(state: GameState, report: Report) {
  clearQuestMarkers(state)
  const result = report.outcome.result
  const p = state.position
  // 緊急撤退被追上：打贏就撤出地下城
  const retreating = state.retreating
  delete state.retreating
  if (retreating && result === 'victory' && p) {
    applyPendingMove(state)
    placeAtEntrance(state)
    return
  }
  if (!p) return
  const area = state.areas?.[p.area]
  if (result === 'victory') {
    const clearedKeys = Object.keys(report.changes.flags ?? {}).filter((k) => k.startsWith('cleared:'))
    for (const key of clearedKeys) {
      const rest = key.slice('cleared:'.length)
      const sep = rest.lastIndexOf(':')
      if (sep > 0) {
        const areaKey = rest.slice(0, sep)
        const coords = rest.slice(sep + 1)
        const [cx, cy] = coords.split(',').map(Number)
        const target = state.areas?.[areaKey]
        const cell = target && cellAt(target, cx!, cy!)
        if (cell) {
          if (cell.skirmish?.allies?.length) {
            for (const aid of cell.skirmish.allies) {
              const rec = state.npcs?.[aid]
              if (rec?.at && rec.at.area === areaKey && rec.at.x === cx && rec.at.y === cy) delete rec.at
            }
            delete cell.skirmish
          }
          cell.done = true
        }
        // 守著階梯的層主倒下：格子變成往下的階梯
        if (cell?.then) {
          cell.kind = cell.then
          delete cell.then
          delete cell.done
        }
      }
      delete state.flags[key]
    }
    if (area) {
      // 近郊或地下城打完場上目標怪但掉落材料尚未湊齊時，自動在空地補刷目標怪，防止無怪可打
      if (area.kind === 'wild' || area.kind === 'dungeon') {
        const loc = locationById(area.location)
        const table = area.kind === 'dungeon' ? layerEncounters(loc, area.layer ?? 0) : wildEncounters(loc.region)
        withRng(state, (rng) => ensureQuestTargets(state, area, rng, table))
      }
      // 灰石堡外幽暗洞窟支線 Boss 倒下：於沙盒地圖原地掉落遇難冒險者的遺物寶箱
      onCaveBossDefeated(state, report)
    }
  } else if (result === 'fled' && p.prev) {
    state.position = { area: p.area, x: p.prev.x, y: p.prev.y }
  } else if (
    result === 'defeat'
    && !(state.dungeonStory && state.dungeonStory.id === state.location && !state.road && !state.side && !state.special)
    && !state.pendingDefeat
    && !report.outcome.tags?.includes('劇情必敗')
    && !report.outcome.tags?.includes('劇情撤退')
  ) {
    // 成人向的戰敗事件等玩家回應之後才離開（defeat.ts）；劇情必敗則留在原事件地圖推進後續劇情
    afterDefeat(state, report)
  }
  // 特殊任務的戰鬥結果要求的移動（進入臨時地圖、改道）
  applyPendingMove(state)
}

/** 戰敗之後：地下城回到入口（重新生成），近郊回到城門，城裡留在原地 */
export function afterDefeat(state: GameState, report?: Report) {
  const p = state.position
  if (!p) return
  const area = state.areas?.[p.area]
  // 序章洞窟：被晶甲洞窟巨魔打倒不算滅團，過一會自己在牠附近爬起來（不踢回灰石堡、不掉東西）
  if (isPrologueCaveFight(state) && respawnNearCaveBoss(state)) {
    reviveAfterPrologueCaveDefeat(state, report)
    if (report) {
      report.outcome.summary = `${report.outcome.summary ?? ''}你在巨魔腳邊昏了過去，醒來時已經被拖到洞窟一角——東西沒掉，巨魔也還在原地。序章結束後就不會再有這種優待了。`
    }
    return
  }
  const loc = locationById(state.location)
  if (area?.kind === 'side') {
    if (state.side?.story && sideNodesOpen(state, state.side.story)) {
      // 特殊任務的臨時地圖：被拖回地圖入口，任務還在（任務點沒寫失敗結果時可以再挑戰）
      const exit = findKind(area, 'exit') ?? { x: 0, y: 0 }
      placeAt(state, area, exit.x, exit.y)
    } else {
      // 臨時地圖裡倒下：被帶回原本的地方（旅途或地圖上）
      leaveSide(state)
    }
  } else if (area?.kind === 'special') {
    // 特殊地圖裡倒下：被送回所屬地點
    specialDefeat(state)
  } else if (area?.kind === 'road') {
    // 旅途上倒下：留在原地，醒來繼續趕路
  } else if (loc.type === 'dungeon' && parkPlaza(loc.id)) {
    // 園區：被送回入口廣場
    returnToPlaza(state)
  } else if (loc.type === 'dungeon') {
    // 被救出地下城：這趟探索結束（撿到的東西在戰報裡已經依規則失去），重新進入
    enterLocation(state)
  } else if (area?.kind === 'wild') {
    enterTownGate(state)
  }
}

/** 現在是不是「序章洞窟打巨魔」這一場（離開序章就恢復正常規則） */
function isPrologueCaveFight(state: GameState): boolean {
  if (state.origin !== 'deprived') return false
  if (state.stories?.[DEPRIVED_PROLOGUE_STORY_ID]?.status !== 'active') return false
  return state.position?.area === `sm/${DEPRIVED_CAVE_MAP_ID}`
}

/** 在巨魔附近（距離 2～3 格）找一格空地站起來；找不到回 false，照舊走滅團流程 */
function respawnNearCaveBoss(state: GameState): boolean {
  const p = state.position
  const area = p ? state.areas?.[p.area] : undefined
  if (!p || !area) return false
  const boss = DEPRIVED_CAVE_BOSS_POS
  const spots: { x: number; y: number; d: number }[] = []
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const d = Math.abs(dx) + Math.abs(dy)
      if (d < 2 || d > 3) continue
      const x = boss.x + dx
      const y = boss.y + dy
      if (x < 0 || y < 0 || x >= area.width || y >= area.height) continue
      const cell = cellAt(area, x, y)
      if (!walkable(cell) || cell?.done || cell?.then || cell.kind === 'boss' || cell.kind === 'exit') continue
      spots.push({ x, y, d })
    }
  }
  if (!spots.length) return false
  spots.sort((a, b) => a.d - b.d)
  const spot = spots[0]!
  placeAt(state, area, spot.x, spot.y)
  return true
}

/** 爬起來時把隊伍拉回一口氣的量：不解重傷就會立刻再倒一次 */
function reviveAfterPrologueCaveDefeat(state: GameState, report?: Report) {
  for (const m of state.party) {
    m.hp = Math.max(1, Math.round(m.maxHp * 0.35))
    removeCondition(m, 'grievous_wound', report)
    removeCondition(m, 'downed', report)
  }
}

/** 回到地下城周邊的入口（撤退成功） */
function placeAtEntrance(state: GameState) {
  const area = getArea(state, layerKey(state.location, dungeonFirstLayer(state.location)))
  const exit = findKind(area, 'exit')!
  placeAt(state, area, exit.x, exit.y)
}

/**
 * 緊急撤退：在地下城任何地方撤回周邊的入口。站在安全房不用檢定；
 * 否則檢定，失敗被追上打一場（打贏就撤出，見 afterCombat）
 */
export function retreat(state: GameState): StepResult {
  if (state.combat) throw new Error('戰鬥進行中')
  assertNoStandoff(state)
  const area = currentArea(state)
  if (area.kind !== 'dungeon') throw new Error('只有在地下城裡才能撤退')
  if ((area.layer ?? 0) === dungeonFirstLayer(area.location) && currentCell(state).kind === 'exit') throw new Error('已經在入口了')
  const r = attemptRetreat(state, area, currentCell(state).kind === 'safe')
  if (r.escaped) {
    placeAtEntrance(state)
    return { report: r.report }
  }
  if (!r.pursuit) {
    // 這一層沒有遭遇表：甩掉了
    placeAtEntrance(state)
    return { report: r.report }
  }
  state.retreating = true
  return { report: r.report, combat: startCombat(state, r.pursuit.group, { scene: r.pursuit.scene, surprise: 'enemy', dark: inDarkness(state, area), deploy: true }) }
}

/** 可以啟程旅行的位置：城門門口範圍或冒險區域周邊出口範圍。 */
export function canTravelHere(state: GameState): boolean {
  const area = currentArea(state)
  if (area.kind === 'settlement') {
    return !!findTriggerCellInRange(state, (c) => c.kind === 'gate', GATE_TRIGGER_RADIUS)
  }
  if (isManorAreaKey(area.key)) {
    return !!findTriggerCellInRange(state, (c) => c.kind === 'exit', GATE_TRIGGER_RADIUS)
  }
  if (area.kind === 'dungeon' && !parkPlaza(area.location)) {
    return !!findTriggerCellInRange(state, (c) => c.kind === 'exit', GATE_TRIGGER_RADIUS)
  }
  return false
}

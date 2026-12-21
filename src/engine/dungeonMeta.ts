// 3D 越肩地下城探索元資料、八大生態美學色盤、詩意層級副標題與網格轉 3D 建築拓撲解析器。

import { DUNGEON_LAYER_NAME, DUNGEON_LAYER_IDS, dungeonDepth, dungeonFirstLayer, locationById } from './data'
import { walkable, type Area, type Cell, type CellKind } from './grid'
import type { GameState } from './types'

export const DUNGEON_CELL_SIZE = 3.8
export const DUNGEON_WALL_HEIGHT = 4.6

export type DungeonBiomeId =
  | 'abbey'
  | 'crypt'
  | 'cavern'
  | 'frost'
  | 'magma'
  | 'forest'
  | 'sand_sea'
  | 'velvet_arcane'

export type VaultProfile =
  | 'gothic_rib'
  | 'coffered_arch'
  | 'stalactite_vault'
  | 'crystal_arch'
  | 'basalt_rib'
  | 'root_canopy'
  | 'sandstone_lintel'
  | 'cusped_arcade'

export interface DungeonBiomePalette {
  id: DungeonBiomeId
  stoneBase: string
  stoneAlt: string
  floorBase: string
  floorAlt: string
  trim: string
  carpetMain: string
  carpetBorder: string
  fog: string
  fogNear: number
  fogFar: number
  ambient: string
  ambientIntensity: number
  sconceLight: string
  flameCore: string
  sporeColor: string
  dustColor: string
  emberColor: string
  alcoveMist: string
  roseGlow: string
  vaultProfile: VaultProfile
}

export const BIOME_PALETTES: Record<DungeonBiomeId, DungeonBiomePalette> = {
  abbey: {
    id: 'abbey',
    stoneBase: '#687996',
    stoneAlt: '#3b465c',
    floorBase: '#61728f',
    floorAlt: '#374257',
    trim: '#95a9ca',
    carpetMain: '#a62d40',
    carpetBorder: '#f7cc65',
    fog: '#182436',
    fogNear: 16,
    fogFar: 64,
    ambient: '#52688a',
    ambientIntensity: 1.65,
    sconceLight: '#ffaa47',
    flameCore: '#ffec9e',
    sporeColor: '#63fae0',
    dustColor: '#ffe099',
    emberColor: '#ff8533',
    alcoveMist: '#269b9e',
    roseGlow: '#ffd87d',
    vaultProfile: 'gothic_rib',
  },
  crypt: {
    id: 'crypt',
    stoneBase: '#5d657c',
    stoneAlt: '#343a4a',
    floorBase: '#555d73',
    floorAlt: '#303645',
    trim: '#8791ab',
    carpetMain: '#5f557a',
    carpetBorder: '#c2cee6',
    fog: '#151c2b',
    fogNear: 15,
    fogFar: 60,
    ambient: '#465470',
    ambientIntensity: 1.58,
    sconceLight: '#7af2d4',
    flameCore: '#e6fff8',
    sporeColor: '#5ef0cc',
    dustColor: '#c8daf2',
    emberColor: '#66f7dc',
    alcoveMist: '#248783',
    roseGlow: '#a6fae6',
    vaultProfile: 'coffered_arch',
  },
  cavern: {
    id: 'cavern',
    stoneBase: '#64697d',
    stoneAlt: '#393d4d',
    floorBase: '#5b6173',
    floorAlt: '#333846',
    trim: '#8c93ab',
    carpetMain: '#426475',
    carpetBorder: '#8dc2d4',
    fog: '#162230',
    fogNear: 15,
    fogFar: 60,
    ambient: '#485f78',
    ambientIntensity: 1.6,
    sconceLight: '#ffb559',
    flameCore: '#ffe699',
    sporeColor: '#5bf2fc',
    dustColor: '#d8f0f5',
    emberColor: '#ff8f3d',
    alcoveMist: '#258ca1',
    roseGlow: '#9ef2ff',
    vaultProfile: 'stalactite_vault',
  },
  frost: {
    id: 'frost',
    stoneBase: '#7591b8',
    stoneAlt: '#435a7a',
    floorBase: '#6b86ab',
    floorAlt: '#3d5370',
    trim: '#b2d0f5',
    carpetMain: '#466a99',
    carpetBorder: '#dcf0ff',
    fog: '#1a2f47',
    fogNear: 16,
    fogFar: 65,
    ambient: '#5c82ad',
    ambientIntensity: 1.72,
    sconceLight: '#94deff',
    flameCore: '#f2fcff',
    sporeColor: '#a8ecff',
    dustColor: '#e8f7ff',
    emberColor: '#75c8ff',
    alcoveMist: '#399ac7',
    roseGlow: '#c9f2ff',
    vaultProfile: 'crystal_arch',
  },
  magma: {
    id: 'magma',
    stoneBase: '#6e5256',
    stoneAlt: '#3b292d',
    floorBase: '#63494d',
    floorAlt: '#362428',
    trim: '#9e6b65',
    carpetMain: '#8a342a',
    carpetBorder: '#fa8b4b',
    fog: '#291518',
    fogNear: 15,
    fogFar: 60,
    ambient: '#6e3d3a',
    ambientIntensity: 1.62,
    sconceLight: '#ff7d38',
    flameCore: '#ffe082',
    sporeColor: '#ffad4d',
    dustColor: '#ffd099',
    emberColor: '#ff5724',
    alcoveMist: '#b04323',
    roseGlow: '#ffa654',
    vaultProfile: 'basalt_rib',
  },
  forest: {
    id: 'forest',
    stoneBase: '#577063',
    stoneAlt: '#31443a',
    floorBase: '#4f665a',
    floorAlt: '#2d3d34',
    trim: '#8c755e',
    carpetMain: '#496e4e',
    carpetBorder: '#a8eb83',
    fog: '#162922',
    fogNear: 15,
    fogFar: 62,
    ambient: '#466e5b',
    ambientIntensity: 1.64,
    sconceLight: '#ffda78',
    flameCore: '#fff8c7',
    sporeColor: '#7dffbf',
    dustColor: '#f0faad',
    emberColor: '#ffc45e',
    alcoveMist: '#2d9c76',
    roseGlow: '#b9fa9e',
    vaultProfile: 'root_canopy',
  },
  sand_sea: {
    id: 'sand_sea',
    stoneBase: '#9c8260',
    stoneAlt: '#5e4b36',
    floorBase: '#8f7657',
    floorAlt: '#54422f',
    trim: '#c9a675',
    carpetMain: '#a63c3c',
    carpetBorder: '#f7d274',
    fog: '#2e251d',
    fogNear: 16,
    fogFar: 64,
    ambient: '#756047',
    ambientIntensity: 1.68,
    sconceLight: '#ffb857',
    flameCore: '#ffedab',
    sporeColor: '#66f7e0',
    dustColor: '#fae2aa',
    emberColor: '#ff9942',
    alcoveMist: '#309e9a',
    roseGlow: '#ffe08a',
    vaultProfile: 'sandstone_lintel',
  },
  velvet_arcane: {
    id: 'velvet_arcane',
    stoneBase: '#675082',
    stoneAlt: '#3a2b4d',
    floorBase: '#5d4778',
    floorAlt: '#332445',
    trim: '#a47ec7',
    carpetMain: '#8f2976',
    carpetBorder: '#fad678',
    fog: '#1f1433',
    fogNear: 15,
    fogFar: 62,
    ambient: '#5c4085',
    ambientIntensity: 1.64,
    sconceLight: '#e6adff',
    flameCore: '#fff0ff',
    sporeColor: '#87faf0',
    dustColor: '#f7d4ff',
    emberColor: '#ff8ce6',
    alcoveMist: '#783db5',
    roseGlow: '#f0b8ff',
    vaultProfile: 'cusped_arcade',
  },
}

export function resolveDungeonBiomeId(locationId: string): DungeonBiomeId {
  if (locationId.startsWith('park_')) return 'velvet_arcane'
  switch (locationId) {
    case 'mist_abbey':
    case 'history_corridor':
      return 'abbey'
    case 'whisper_crypt':
    case 'yongzhao_tomb':
    case 'skull_isle':
      return 'crypt'
    case 'snake_creek':
    case 'redemption_pit':
    case 'echo_rift':
    case 'echo_canyon':
      return 'cavern'
    case 'giants_spine':
    case 'whitewolf_cave':
      return 'frost'
    case 'ember_rift':
    case 'bloodrock_cave':
    case 'qianyao_valley':
    case 'gunpowder_ruins':
      return 'magma'
    case 'moonshadow_roots':
    case 'thorn_corridor':
    case 'verdant_hollow':
    case 'hell_greenhouse':
      return 'forest'
    case 'tidefall_cave':
    case 'quicksand_temple':
    case 'mingdi_field':
      return 'sand_sea'
    case 'forbidden_garden':
    case 'pleasure_palace':
    case 'history_rift':
      return 'velvet_arcane'
    default:
      return 'abbey'
  }
}

export function resolveDungeonBiome(locationId: string): DungeonBiomePalette {
  return BIOME_PALETTES[resolveDungeonBiomeId(locationId)]
}

/** 各座地下城 0..4 層的詩意副標題（0=周邊前庭，1=淺層，2=中層，3=深層，4=底層） */
const POETIC_SUBTITLES: Record<string, readonly [string, string, string, string, string]> = {
  mist_abbey: ['暮鐘前庭', '失聲迴廊', '異端禮拜堂', '院長密室', '禁聖地窟'],
  whisper_crypt: ['荒草墓道', '低語骨廊', '守墓冥廳', '王族石槨', '無光深塚'],
  snake_creek: ['碎石溪口', '濕滑蛇道', '鐘乳暗河', '蛻鱗巢穴', '深淵龍潭'],
  redemption_pit: ['斷鏈礦口', '苦役坑道', '鏽鐵刑堂', '贖罪豎井', '永罰地心'],
  echo_rift: ['風嘯裂口', '回音石廊', '斷崖吊橋', '震鳴晶窟', '虛空裂底'],
  giants_spine: ['霜雪山階', '巨岩肋道', '冰封殿堂', '古神脊樑', '永凍王座'],
  ember_rift: ['焦土裂口', '餘燼石道', '熔火拱廊', '炎脈核心', '焚世深淵'],
  bloodrock_cave: ['赤岩洞口', '血晶礦道', '猩紅祭壇', '暗血溶洞', '魔血淵藪'],
  hell_greenhouse: ['枯藤外苑', '毒蕊花廊', '腐殖溫床', '魔花中樞', '血棘母巢'],
  moonshadow_roots: ['月露林隙', '盤根暗道', '螢光樹窟', '古木心脈', '永夜根淵'],
  thorn_corridor: ['迷霧荊門', '刺藤迴廊', '幻影花徑', '荊棘王庭', '噬夢深林'],
  verdant_hollow: ['翠苔洞口', '綠影石徑', '靈泉樹廳', '古靈秘窟', '森羅地脈'],
  tidefall_cave: ['浪蝕礁口', '潮音水廊', '沉船暗灣', '漩渦石殿', '深海淵洞'],
  skull_isle: ['骸骨灘頭', '海盜秘道', '亡魂船塢', '怨靈寶庫', '冥海祭壇'],
  echo_canyon: ['黃沙谷口', '風蝕岩廊', '夜爪暗哨', '回音石窟', '裂谷深淵'],
  quicksand_temple: ['風沙斷柱', '流沙甬道', '黃金壁廊', '法老秘殿', '沉沙聖所'],
  history_rift: ['時隙邊緣', '殘影迴廊', '斷代戰場', '逆流聖殿', '編年裂核'],
  history_corridor: ['紀元門扉', '古王長廊', '誓約議廳', '終焉書庫', '阿契隆之眸'],
  mingdi_field: ['折戟荒原', '鳴鏑戰壕', '英魂營壘', '狼煙將台', '古戰血淵'],
  whitewolf_cave: ['風雪狼徑', '冰牙洞道', '霜骨獸穴', '白狼祭壇', '極北冰淵'],
  yongzhao_tomb: ['神道石闕', '玄宮甬道', '陪葬兵廊', '帝陵寢殿', '九泉玄室'],
  qianyao_valley: ['碎瓷坡口', '冷窯煙道', '釉火迴廊', '秘色龍窯', '窯變地宮'],
  gunpowder_ruins: ['焦黑坊門', '硝煙暗巷', '煉丹殘室', '火器庫房', '地火丹爐'],
  park_beast: ['絨爪前廳', '馴獸長廊', '狂野檻區', '獸影舞台', '慾獸深巢'],
  park_insect: ['蜜露門廊', '琥珀溫室', '羽翅花徑', '蟲母繭房', '甜夢蜂巢'],
  park_aquarium: ['波光門廳', '琉璃水廊', '珊瑚暗槽', '深水觀景台', '觸手渦心'],
  park_garden: ['芬芳拱門', '迷香花徑', '藤蔓涼亭', '夜綻溫室', '魔蕊花心'],
  park_theater: ['絲絨門廳', '假面迴廊', '幻光後台', '魅影歌劇院', '終幕主舞台'],
  forbidden_garden: ['禁果門扉', '薔薇迴廊', '蜜泉秘苑', '墮樂涼亭', '莉薇婭花庭'],
  pleasure_palace: ['鎏金門廳', '絲絨長廊', '歡愉鏡廳', '沉淪寢宮', '歡愉神座'],
}

const ROMAN_NUMERALS = ['序', 'I', 'II', 'III', 'IV', 'V'] as const

export interface DungeonHudHeader {
  title: string
  roman: string
  subTitle: string
  visitTag: string
  layerLabel: string
  progressCurrent: string
  progressTotal: string
}

export function formatDungeonHudHeader(state: GameState, area: Area): DungeonHudHeader {
  const loc = locationById(area.location)
  const cleanTitle = loc.name.replace(/遺址$/, '') || loc.name
  const layer = Math.max(0, area.layer ?? 0)
  const firstLayer = dungeonFirstLayer(loc.id)
  const totalDepth = dungeonDepth(loc.id)
  // 擁有周邊(0)與淺~底層(1..4)的標準 5 層地牢：層進度以 01/04 顯示地下正層，周邊顯示為 00/04；無周邊的園區(1..4)亦對齊 01/04
  const maxMainLayers = Math.max(1, totalDepth - (firstLayer === 0 ? 1 : 0))
  const displayIdx = firstLayer === 0 ? layer : layer
  const roman = ROMAN_NUMERALS[Math.min(displayIdx, ROMAN_NUMERALS.length - 1)] ?? String(displayIdx)
  const poetic = POETIC_SUBTITLES[loc.id]?.[Math.min(4, layer)]
    ?? (area.kind === 'special' || area.kind === 'side' ? area.name : DUNGEON_LAYER_NAME[DUNGEON_LAYER_IDS[layer] ?? 'shallow'])
  const layerId = DUNGEON_LAYER_IDS[layer] ?? 'shallow'
  const layerLabel = area.kind === 'dungeon' ? (DUNGEON_LAYER_NAME[layerId] ?? '淺層') : '秘境'
  const clears = state.storyClears?.[loc.id] ?? 0
  const visitTag = clears === 0 && (state.expedition?.deepest ?? 0) <= Math.max(1, firstLayer) ? '初探' : '探索中'
  return {
    title: cleanTitle,
    roman,
    subTitle: poetic,
    visitTag,
    layerLabel,
    progressCurrent: String(displayIdx).padStart(2, '0'),
    progressTotal: String(maxMainLayers).padStart(2, '0'),
  }
}

/**
 * 是否在進入地下城時展示「故事模式 vs 3D 越肩實景探索」雙模式選擇門扉：
 * - 保持底層 arrive() 照常建立 opening 階段的 dungeonStory（確保既有單元測試 100% 通過且不改動故事模式內部邏輯）
 * - 只要玩家剛抵達入口、尚未翻開第 1 頁、且尚未確認本次模式，就在 3D 實景拱廊背景上展示選擇卡（首次初探亦可自由選擇！）
 */
export function pendingDungeonModeChoice(state: GameState | null | undefined): boolean {
  if (!state?.dungeonStory) return false
  if (state.road || state.combat || state.side || state.special) return false
  const ds = state.dungeonStory
  if (ds.id !== state.location) return false
  if (state.dungeonModeConfirmed) return false
  return ds.phase === 'opening' && ds.pages.length === 0 && !ds.readBattle && !ds.aftermath
}

/** 判斷當前區域是否應以 3D 越肩地下城舞台渲染 */
export function is3DDungeonArea(area: Area | null | undefined): boolean {
  if (!area) return false
  return area.kind === 'dungeon' || area.kind === 'side' || (area.kind === 'special' && (area.special === 'sm_deprived_dungeon' || area.special === 'sm_deprived_cave'))
}

// ── 網格轉 3D 建築拓撲解析器 ──

export type BayRole =
  | 'spine_nave'
  | 'spine_crossing'
  | 'chamber'
  | 'crossing'
  | 't_junction'
  | 'straight_corridor'
  | 'corner'
  | 'alcove'

export type CardinalDir = 'N' | 'S' | 'E' | 'W'

export interface WallFaceSpec {
  gx: number
  gy: number
  dir: CardinalDir
  wx: number
  wz: number
  rotY: number
  hasAlcoveArch: boolean
  hasWindow?: boolean
  hasSconce: boolean
  hasPilaster: boolean
}

export interface ArchRibSpec {
  gx: number
  gy: number
  wx: number
  wz: number
  axis: 'NS' | 'EW'
  isSpine: boolean
}

export interface CarpetSegmentSpec {
  gx: number
  gy: number
  wx: number
  wz: number
  connectN: boolean
  connectS: boolean
  connectE: boolean
  connectW: boolean
}

export interface BreakablePropSpec {
  id: string
  kind: 'crate' | 'barrel' | 'urn'
  gx: number
  gy: number
  wx: number
  wz: number
  rotY: number
}

export interface ChandelierSpec {
  id: string
  gx: number
  gy: number
  wx: number
  wy: number
  wz: number
}

export interface DungeonCellTopology {
  gx: number
  gy: number
  wx: number
  wz: number
  cell: Cell
  role: BayRole
  isSpine: boolean
  inChamber: boolean
  openN: boolean
  openS: boolean
  openE: boolean
  openW: boolean
}

export interface DungeonTopology {
  width: number
  height: number
  openSky: boolean
  entrance: { x: number; y: number }
  primaryGoal: { x: number; y: number }
  initialYaw: number
  spinePath: { x: number; y: number }[]
  walkableCells: DungeonCellTopology[]
  cellMap: Map<string, DungeonCellTopology>
  walls: WallFaceSpec[]
  arches: ArchRibSpec[]
  carpets: CarpetSegmentSpec[]
  sconces: { wx: number; wy: number; wz: number; normalX: number; normalZ: number }[]
  breakables: BreakablePropSpec[]
  chandeliers: ChandelierSpec[]
  roseWindow: { wx: number; wy: number; wz: number; rotY: number } | null
}

export function hashCoord(key: string, x: number, y: number, salt = 0): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= x * 374761393 + y * 668265263
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

export function gridToWorld(gx: number, gy: number): { wx: number; wz: number } {
  return {
    wx: gx * DUNGEON_CELL_SIZE,
    wz: gy * DUNGEON_CELL_SIZE,
  }
}

export function worldToGrid(wx: number, wz: number): { gx: number; gy: number } {
  return {
    gx: Math.round(wx / DUNGEON_CELL_SIZE),
    gy: Math.round(wz / DUNGEON_CELL_SIZE),
  }
}

export function analyzeDungeonTopology(area: Area): DungeonTopology {
  const { width, height, cells } = area
  const isWalk = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false
    return walkable(cells[y * width + x])
  }

  let entrance: { x: number; y: number } | null = null
  let bossCell: { x: number; y: number } | null = null
  let stairsDownCell: { x: number; y: number } | null = null
  let questCell: { x: number; y: number } | null = null
  let firstWalk: { x: number; y: number } | null = null

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = cells[y * width + x]
      if (!walkable(c)) continue
      if (!firstWalk) firstWalk = { x, y }
      if (!entrance && (c.kind === 'exit' || c.kind === 'stairs_up')) entrance = { x, y }
      if (!bossCell && c.kind === 'boss') bossCell = { x, y }
      if (!stairsDownCell && c.kind === 'stairs_down') stairsDownCell = { x, y }
      if (!questCell && c.kind === 'quest') questCell = { x, y }
    }
  }

  const start = entrance ?? firstWalk ?? { x: Math.floor(width / 2), y: height - 1 }

  // BFS 計算所有可通行格距離與最短父節點，找出最遠點與主軸聖殿長廊（Spine）
  const keyOf = (x: number, y: number) => `${x},${y}`
  const dist = new Map<string, number>([[keyOf(start.x, start.y), 0]])
  const parent = new Map<string, { x: number; y: number }>()
  const queue: { x: number; y: number }[] = [start]
  let farthest = start

  while (queue.length > 0) {
    const cur = queue.shift()!
    const d = dist.get(keyOf(cur.x, cur.y))!
    if (d > (dist.get(keyOf(farthest.x, farthest.y)) ?? 0)) farthest = cur
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const k = keyOf(nx, ny)
      if (!isWalk(nx, ny) || dist.has(k)) continue
      dist.set(k, d + 1)
      parent.set(k, cur)
      queue.push({ x: nx, y: ny })
    }
  }

  const goalCand = bossCell ?? stairsDownCell ?? questCell ?? farthest
  const primaryGoal = dist.has(keyOf(goalCand.x, goalCand.y)) ? goalCand : farthest

  const spinePath: { x: number; y: number }[] = []
  const spineSet = new Set<string>()
  let cur: { x: number; y: number } | undefined = primaryGoal
  while (cur) {
    spinePath.unshift(cur)
    spineSet.add(keyOf(cur.x, cur.y))
    cur = parent.get(keyOf(cur.x, cur.y))
  }

  // 計算初始越肩鏡頭朝向：從入口望向主軸長廊第 2 格（若無則望向可通行鄰格，預設朝北 yaw = 0）
  let initialYaw = 0
  const second = spinePath[1]
  if (second) {
    const dx = second.x - start.x
    const dz = second.y - start.y
    // Three.js 右手座標：fwd = (-sin(yaw), 0, -cos(yaw))
    initialYaw = Math.atan2(-dx, -dz)
  } else {
    for (const [dx, dz] of [[0, -1], [1, 0], [-1, 0], [0, 1]] as const) {
      if (isWalk(start.x + dx, start.y + dz)) {
        initialYaw = Math.atan2(-dx, -dz)
        break
      }
    }
  }

  // 3x3 寬敞大廳核心檢測（避免隨機漫步 2x2 過度吞噬拱廊節奏）
  const chamberSet = new Set<string>()
  for (let y = 0; y <= height - 3; y++) {
    for (let x = 0; x <= width - 3; x++) {
      let allOpen = true
      for (let dy = 0; dy < 3 && allOpen; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          if (!isWalk(x + dx, y + dy)) {
            allOpen = false
            break
          }
        }
      }
      if (allOpen) {
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            chamberSet.add(keyOf(x + dx, y + dy))
          }
        }
      }
    }
  }

  const walkableCells: DungeonCellTopology[] = []
  const cellMap = new Map<string, DungeonCellTopology>()

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = cells[y * width + x]
      if (!walkable(cell)) continue
      const k = keyOf(x, y)
      const isSpine = spineSet.has(k)
      const inChamber = chamberSet.has(k)
      const openN = isWalk(x, y - 1)
      const openS = isWalk(x, y + 1)
      const openW = isWalk(x - 1, y)
      const openE = isWalk(x + 1, y)
      const openCount = Number(openN) + Number(openS) + Number(openW) + Number(openE)

      let role: BayRole
      if (isSpine) {
        role = openCount <= 2 ? 'spine_nave' : 'spine_crossing'
      } else if (inChamber) {
        role = 'chamber'
      } else if (openCount >= 4) {
        role = 'crossing'
      } else if (openCount === 3) {
        role = 't_junction'
      } else if (openCount === 2) {
        role = (openN && openS) || (openE && openW) ? 'straight_corridor' : 'corner'
      } else {
        role = 'alcove'
      }

      const { wx, wz } = gridToWorld(x, y)
      const topo: DungeonCellTopology = {
        gx: x,
        gy: y,
        wx,
        wz,
        cell,
        role,
        isSpine,
        inChamber,
        openN,
        openS,
        openE,
        openW,
      }
      walkableCells.push(topo)
      cellMap.set(k, topo)
    }
  }

  const walls: WallFaceSpec[] = []
  const arches: ArchRibSpec[] = []
  const carpets: CarpetSegmentSpec[] = []
  const sconces: { wx: number; wy: number; wz: number; normalX: number; normalZ: number }[] = []
  const breakables: BreakablePropSpec[] = []
  const chandeliers: ChandelierSpec[] = []
  const half = DUNGEON_CELL_SIZE * 0.5

  const SPECIAL_BUSY_KINDS = new Set<CellKind>([
    'exit', 'stairs_up', 'stairs_down', 'safe', 'boss', 'chest', 'resource', 'trap', 'quest', 'event', 'encounter', 'elite',
  ])

  for (const t of walkableCells) {
    const { gx, gy, wx, wz, isSpine, openN, openS, openE, openW } = t

    // 主軸紅金禮拜堂長毯：自動連通相鄰 Spine 格，轉角無縫拼接
    if (isSpine) {
      carpets.push({
        gx,
        gy,
        wx,
        wz,
        connectN: spineSet.has(keyOf(gx, gy - 1)),
        connectS: spineSet.has(keyOf(gx, gy + 1)),
        connectW: spineSet.has(keyOf(gx - 1, gy)),
        connectE: spineSet.has(keyOf(gx + 1, gy)),
      })
    }

    // 拱頂石肋：僅限「左右雙側皆有實牆夾持」的純正直走廊格生成頂部拱頂橫肋，大廳／轉角／岔口絕不懸空插拱門！
    if (openN && openS && !openE && !openW) {
      arches.push({ gx, gy, wx, wz, axis: 'NS', isSpine })
    } else if (openE && openW && !openN && !openS) {
      arches.push({ gx, gy, wx, wz, axis: 'EW', isSpine })
    }

    // 吊燈／鐵鏈香爐：在十字路口或大廳中心拱頂懸掛可物理擺動的鐵藝吊燈
    if ((t.role === 'crossing' || t.role === 'spine_crossing' || (t.inChamber && (gx + gy) % 2 === 0)) && hashCoord(area.key, gx, gy, 31) < 0.42) {
      chandeliers.push({
        id: `chand:${gx},${gy}`,
        gx,
        gy,
        wx,
        wy: DUNGEON_WALL_HEIGHT * 1.15,
        wz,
      })
    }

    // 暴露牆面、壁柱、哥德彩繪玻璃高窗與壁掛燭台（花窗與燭台交錯排布，移除突兀的青色方門洞）
    const edges: { open: boolean; dir: CardinalDir; ox: number; oz: number; rotY: number; nx: number; nz: number }[] = [
      { open: openN, dir: 'N', ox: 0, oz: -half, rotY: 0, nx: 0, nz: 1 },
      { open: openS, dir: 'S', ox: 0, oz: half, rotY: Math.PI, nx: 0, nz: -1 },
      { open: openW, dir: 'W', ox: -half, oz: 0, rotY: Math.PI * 0.5, nx: 1, nz: 0 },
      { open: openE, dir: 'E', ox: half, oz: 0, rotY: -Math.PI * 0.5, nx: -1, nz: 0 },
    ]

    let placedBreakableHere = false
    for (const e of edges) {
      if (e.open) continue
      const h = hashCoord(area.key, gx * 4 + (e.dir === 'N' ? 0 : e.dir === 'S' ? 1 : e.dir === 'W' ? 2 : 3), gy, 7)
      const isGoalBackWall = gx === primaryGoal.x && gy === primaryGoal.y && (t.cell.kind === 'boss' || t.cell.kind === 'stairs_down')
      const hasAlcoveArch = false
      const hasWindow = !isGoalBackWall && ((gx + gy) % 2 === 1 ? h > 0.28 : h > 0.76)
      const hasSconce = !hasWindow && !isGoalBackWall && (isSpine || ((gx + gy) % 2 === 0 && h > 0.22))

      walls.push({
        gx,
        gy,
        dir: e.dir,
        wx: wx + e.ox,
        wz: wz + e.oz,
        rotY: e.rotY,
        hasAlcoveArch,
        hasWindow,
        hasSconce,
        hasPilaster: true,
      })

      if (hasSconce) {
        sconces.push({
          wx: wx + e.ox + e.nx * 0.34,
          wy: 2.18,
          wz: wz + e.oz + e.nz * 0.34,
          normalX: e.nx,
          normalZ: e.nz,
        })
      }

      // 牆邊可物理擊碎的木箱、酒桶、古陶罐（僅限純 floor 空地格且無劇情節點）
      if (
        !placedBreakableHere
        && !hasAlcoveArch
        && t.cell.kind === 'floor'
        && !t.cell.storyNode
        && !SPECIAL_BUSY_KINDS.has(t.cell.kind)
        && hashCoord(area.key, gx, gy, 53 + e.rotY * 10) < 0.24
      ) {
        placedBreakableHere = true
        const rKind = hashCoord(area.key, gx, gy, 99)
        const jitter = (hashCoord(area.key, gx, gy, 107) - 0.5) * 1.1
        const tangentX = e.nz
        const tangentZ = -e.nx
        breakables.push({
          id: `brk:${gx},${gy}:${e.dir}`,
          kind: rKind < 0.38 ? 'crate' : rKind < 0.72 ? 'urn' : 'barrel',
          gx,
          gy,
          wx: wx + e.ox + e.nx * 0.52 + tangentX * jitter,
          wz: wz + e.oz + e.nz * 0.52 + tangentZ * jitter,
          rotY: h * Math.PI * 2,
        })
      }
    }
  }

  // 主軸終點（層主聖殿或下行階梯背牆）鑲嵌概念圖同款發光玫瑰花窗與祭壇石階
  let roseWindow: { wx: number; wy: number; wz: number; rotY: number } | null = null
  const goalTopo = cellMap.get(keyOf(primaryGoal.x, primaryGoal.y))
  if (goalTopo) {
    const goalWalls = walls.filter((w) => w.gx === goalTopo.gx && w.gy === goalTopo.gy)
    if (goalWalls.length > 0) {
      // 優先選正對來向走廊的背牆
      const prev = spinePath.length >= 2 ? spinePath[spinePath.length - 2]! : start
      const approachDx = goalTopo.gx - prev.x
      const approachDy = goalTopo.gy - prev.y
      const preferredDir: CardinalDir =
        Math.abs(approachDy) >= Math.abs(approachDx)
          ? (approachDy <= 0 ? 'N' : 'S')
          : (approachDx >= 0 ? 'E' : 'W')
      const chosen = goalWalls.find((w) => w.dir === preferredDir) ?? goalWalls[0]!
      chosen.hasAlcoveArch = false
      chosen.hasWindow = false
      chosen.hasSconce = false
      roseWindow = {
        wx: chosen.wx,
        wy: 3.15,
        wz: chosen.wz,
        rotY: chosen.rotY,
      }
    }
  }

  // 所有 3D 地下城樓層（含序章／第 0 層前庭）一律配備完整封閉的哥德肋架石拱頂天花板，絕不露天懸空
  const openSky = false

  return {
    width,
    height,
    openSky,
    entrance: start,
    primaryGoal,
    initialYaw,
    spinePath,
    walkableCells,
    cellMap,
    walls,
    arches,
    carpets,
    sconces,
    breakables,
    chandeliers,
    roseWindow,
  }
}

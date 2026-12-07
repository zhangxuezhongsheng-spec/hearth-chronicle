import { locationById } from '@/engine/data'
import type { Area, Cell, CellKind } from '@/engine/grid'

/**
 * 全大陸 345 棟城鎮室內建築的「城市風貌 × 建築職能」雙維度星露谷精裝系統：
 * 1) 8 大文化風貌區（中原／精靈／東方／草原／北境矮人／沙漠／魔域／東海港 + 聖堂大理石）：
 *    自動匹配該城市的地板、3/4 正立面護牆板／石磚牆、牆頂切面、以及文化特色地毯。
 * 2) 20 種建築職能（酒館、旅店、冒險者公會、神殿、鐵匠鋪、雜貨店、裁縫店、珠寶店、魔法屋、
 *    會館、錢莊、藥房、麵包房、肉鋪、鞋店、澡堂、刺青坊、刻印室、情報屋）：
 *    把同一類格子依建築職能換成專屬高清星露谷正交透明 PNG，做到「一城一風貌、一店一裝潢」，
 *    且完全保留既有通行拓撲（零擋路）。
 */

export type InteriorThemeId =
  | 'central'
  | 'elf'
  | 'east'
  | 'steppe'
  | 'north'
  | 'sanctum'
  | 'desert'
  | 'demon'
  | 'maritime'

export type BuildingRole =
  | 'tavern'
  | 'tavern_2f'
  | 'inn'
  | 'guild'
  | 'temple'
  | 'smithy'
  | 'shop'
  | 'tailor'
  | 'jeweler'
  | 'magic'
  | 'brothel'
  | 'informant'
  | 'tattoo'
  | 'carver'
  | 'bank'
  | 'apothecary'
  | 'bakery'
  | 'butcher'
  | 'cobbler'
  | 'bathhouse'
  | 'generic'

const BASE = (import.meta.env.BASE_URL ?? '/').replace(/\/?$/, '/')
const tile = (name: string) => `${BASE}assets/interior_tiles/${name}`
const prop = (name: string) => `${BASE}assets/interior_props/${name}.png`
const furn = (name: string) => `${BASE}assets/furniture/${name}.png`

/** 依區域內的功能格與 area.key 判斷建築職能 */
export function resolveBuildingRole(area: Area): BuildingRole {
  const key = area.key.toLowerCase()
  if (key.includes('tavern_2f')) return 'tavern_2f'
  if (key.includes('bathhouse') || area.name.includes('浴館') || area.name.includes('澡堂')) return 'bathhouse'

  const kinds = new Set(area.cells.map((c) => c.kind))
  if (kinds.has('bank')) return 'bank'
  if (kinds.has('apothecary')) return 'apothecary'
  if (kinds.has('bakery')) return 'bakery'
  if (kinds.has('butcher')) return 'butcher'
  if (kinds.has('cobbler')) return 'cobbler'
  if (kinds.has('bathhouse')) return 'bathhouse'
  if (kinds.has('tavern')) return 'tavern'
  if (kinds.has('guild')) return 'guild'
  if (kinds.has('temple')) return 'temple'
  if (kinds.has('smithy')) return 'smithy'
  if (kinds.has('tailor')) return 'tailor'
  if (kinds.has('jeweler')) return 'jeweler'
  if (kinds.has('magic')) return 'magic'
  if (kinds.has('brothel')) return 'brothel'
  if (kinds.has('informant')) return 'informant'
  if (kinds.has('tattoo')) return 'tattoo'
  if (kinds.has('carver')) return 'carver'
  if (kinds.has('inn')) return 'inn'
  if (kinds.has('shop')) return 'shop'

  if (key.endsWith('_t_in')) return 'tavern'
  if (key.endsWith('_i_in')) return 'inn'
  if (key.endsWith('_g_in')) return 'guild'
  if (key.endsWith('_c_in')) return 'temple'
  if (key.endsWith('_f_in')) return 'smithy'
  if (key.endsWith('_s_in')) return 'shop'
  if (key.endsWith('_d_in')) return 'tailor'
  if (key.endsWith('_j_in')) return 'jeweler'
  if (key.endsWith('_m_in')) return 'magic'
  if (key.endsWith('_b_in')) return 'brothel'
  if (key.endsWith('_n_in')) return 'informant'
  if (key.endsWith('_k_in')) return 'tattoo'
  if (key.endsWith('_x_in')) return 'carver'
  return 'generic'
}

/** 依城市地理／陣營與建築職能解析室內文化風貌主題 */
export function resolveInteriorTheme(area: Area): InteriorThemeId {
  let region = 'central'
  let faction = ''
  try {
    const loc = locationById(area.location)
    region = loc.region
    faction = loc.faction ?? ''
  } catch {
    // 未知地點預設中央大陸風格
  }

  let base: InteriorThemeId = 'central'
  if (region === 'forest' || faction === 'elf_court') base = 'elf'
  else if (region === 'yanhua_south' || faction === 'yanye_court') base = 'east'
  else if (region === 'yanhua_north' || faction === 'tidan_khanate') base = 'steppe'
  else if (region === 'north' || faction === 'dwarf_clans') base = 'north'
  else if (region === 'west' || faction === 'wild_tribes') base = 'desert'
  else if (region === 'south' || faction === 'demon_council') base = 'demon'
  else if (region === 'east_sea' || area.location === 'coast_ferry') base = 'maritime'

  const role = resolveBuildingRole(area)
  // 中原／東海／精靈區的光明神殿、皇家錢莊、大型浴館採用莊嚴暖白大理石聖堂風貌；
  // 東方大燁、北方草原、魔域與矮人仍保留自身民族宗教建築風貌！
  if (
    (role === 'temple' || role === 'bank' || role === 'bathhouse') &&
    (base === 'central' || base === 'maritime')
  ) {
    return 'sanctum'
  }
  return base
}

/** 城鎮室內建築的地磚／立面牆／牆頂／地毯／浴池底圖 URL */
export function indoorTileUrl(area: Area, x: number, y: number): string | undefined {
  if (!area.indoor || area.kind === 'home') return undefined
  const cell = area.cells[y * area.width + x]
  if (!cell) return undefined

  const theme = resolveInteriorTheme(area)
  const role = resolveBuildingRole(area)

  // 牆體：正下方為可通行室內空間時自動呈現立面護牆板／石磚牆，否則呈現牆頂切面
  if (cell.kind === 'wall') {
    const below = y + 1 < area.height ? area.cells[(y + 1) * area.width + x] : undefined
    const showFacade = !!below && below.kind !== 'wall'
    return tile(`${theme}_${showFacade ? 'wall_face' : 'wall_top'}.png`)
  }

  // 溫泉澡堂與光明神殿聖水池
  if (cell.kind === 'water') {
    return tile('bath_water.png')
  }

  // 文化特色地毯
  if (cell.kind === 'carpet') {
    return tile(`${theme}_carpet.png`)
  }

  // 出口門廊微做視覺過渡：仍鋪該風貌地板（無突兀邊框）
  if (role === 'bathhouse' && cell.kind === 'floor') {
    return tile(`${theme}_floor.png`)
  }
  return tile(`${theme}_floor.png`)
}

export interface IndoorPropVisual {
  url: string
  scale: number
  /** 貼地或不浮空的小件（如聖水、地毯類） */
  flat?: boolean
}

const PROP_CELL_KINDS = new Set<CellKind>([
  'counter', 'table', 'barrel', 'fireplace', 'shelf', 'bed', 'nightstand',
  'crate', 'plant', 'board', 'chest',
  // 建築核心互動格中適合呈現實體器物的（神殿祭壇、嵌在吧台／接待台中的連段格）
  'temple', 'tavern', 'guild',
])

/** 檢查這個室內格是否改由高清星露谷正交透明 PNG 呈現（取代舊版 32×32 色塊） */
export function resolveIndoorPropSprite(
  area: Area,
  cell: Cell,
  x: number,
  y: number,
): IndoorPropVisual | undefined {
  if (!area.indoor || area.kind === 'home') return undefined
  if (!PROP_CELL_KINDS.has(cell.kind)) return undefined
  // 已開過的空寶箱不再疊蓋
  if (cell.kind === 'chest' && cell.done) return undefined

  const role = resolveBuildingRole(area)
  const theme = resolveInteriorTheme(area)
  const alt = (x + y) % 2 === 0

  // --- 核心互動格：僅在特定建築給予實體主景（不蓋住 NPC 腳下，且零擋路） ---
  if (cell.kind === 'temple') {
    return { url: theme === 'east' ? prop('east_altar') : prop('temple_altar'), scale: 1.06 }
  }
  if (cell.kind === 'tavern') {
    // 僅當左右緊鄰 counter（如 dawnlight 的 uuTuu）時補齊中段吧台；若獨立在 uuuuuuu 後方則留空給酒保站位
    const leftC = x > 0 && area.cells[y * area.width + x - 1]?.kind === 'counter'
    const rightC = x + 1 < area.width && area.cells[y * area.width + x + 1]?.kind === 'counter'
    return leftC || rightC ? { url: prop('bar_counter'), scale: 1.04 } : undefined
  }
  if (cell.kind === 'guild') {
    const leftC = x > 0 && area.cells[y * area.width + x - 1]?.kind === 'counter'
    const rightC = x + 1 < area.width && area.cells[y * area.width + x + 1]?.kind === 'counter'
    return leftC || rightC ? { url: prop('guild_counter'), scale: 1.04 } : undefined
  }

  // --- 懸賞委託板 ---
  if (cell.kind === 'board') {
    return { url: prop('quest_board'), scale: 1.06 }
  }

  // --- 寶箱／金庫 ---
  if (cell.kind === 'chest') {
    if (role === 'bank') return { url: prop('gold_vault_pile'), scale: 0.96 }
    if (role === 'jeweler') return { url: furn('safe_box'), scale: 0.92 }
    return { url: furn('wood_chest'), scale: 0.92 }
  }

  // --- 壁爐／鍛造爐／大灶 ---
  if (cell.kind === 'fireplace') {
    if (role === 'smithy') return { url: furn('forge'), scale: 1.28 }
    if (role === 'bakery') return { url: furn('stone_hearth'), scale: 1.28 }
    return { url: furn('fireplace'), scale: 1.08 }
  }

  // --- 床 ---
  if (cell.kind === 'bed') {
    if (role === 'brothel') return { url: furn('bed_canopy'), scale: 1.12 }
    if (theme === 'east' || theme === 'elf' || area.location === 'soriel' || area.location === 'rhineburg' || area.location === 'dawnlight') {
      return { url: furn('bed_feather'), scale: 1.28 }
    }
    return { url: furn('bed_plank'), scale: 1.26 }
  }

  // --- 床頭櫃／梳妝台 ---
  if (cell.kind === 'nightstand') {
    if (role === 'brothel') return { url: prop('jewel_display'), scale: 0.84 }
    return { url: furn('wood_chest'), scale: 0.76 }
  }

  // --- 盆栽／東方石燈籠／魔菇 ---
  if (cell.kind === 'plant') {
    if (role === 'magic') return { url: alt ? furn('mushroom_bed') : furn('globe'), scale: 0.86 }
    if (theme === 'east' && alt) return { url: furn('stone_lantern'), scale: 0.84 }
    return { url: furn('potted_plant'), scale: 0.82 }
  }

  // --- 吧台與各店專屬接待櫃台 ---
  if (cell.kind === 'counter') {
    switch (role) {
      case 'tavern': return { url: prop('bar_counter'), scale: 1.02 }
      case 'inn': return { url: prop('inn_counter'), scale: 1.0 }
      case 'guild': return { url: prop('guild_counter'), scale: 1.0 }
      case 'bank': return { url: prop('bank_counter'), scale: 1.02 }
      case 'smithy': return { url: furn('woodwork_bench'), scale: 1.0 }
      case 'jeweler': return { url: furn('jeweler_bench'), scale: 1.0 }
      case 'magic':
      case 'apothecary': return { url: furn('alchemy_lab'), scale: 1.0 }
      case 'bakery': return { url: prop('shop_counter'), scale: 1.0 }
      case 'butcher': return { url: furn('woodwork_bench'), scale: 0.98 }
      case 'cobbler': return { url: furn('tanning_station'), scale: 0.98 }
      case 'carver': return { url: furn('jeweler_bench'), scale: 0.98 }
      case 'informant': return { url: furn('study_desk'), scale: 0.98 }
      default: return { url: prop('shop_counter'), scale: 1.0 }
    }
  }

  // --- 桌子（依職能與文化分化：酒桌／東方茶几／戰略書桌／聖堂長椅／絲絨沙發／水晶球台／切肉墩） ---
  if (cell.kind === 'table') {
    switch (role) {
      case 'tavern':
        return theme === 'east'
          ? { url: furn('tea_table'), scale: 1.32 }
          : { url: prop('tavern_table'), scale: 1.08 }
      case 'temple': return { url: prop('church_pew'), scale: 1.06 }
      case 'guild': return { url: furn('study_desk'), scale: 1.32 }
      case 'magic': return { url: prop('crystal_ball_table'), scale: 1.04 }
      case 'tailor': return { url: alt ? prop('tailor_mannequin') : furn('loom'), scale: 1.06 }
      case 'jeweler': return { url: prop('jewel_display'), scale: 1.04 }
      case 'brothel': return { url: prop('velvet_sofa'), scale: 1.08 }
      case 'smithy': return { url: furn('woodwork_bench'), scale: 1.26 }
      case 'apothecary': return { url: furn('alchemy_lab'), scale: 1.26 }
      case 'bakery': return { url: prop('tavern_table'), scale: 1.04 }
      case 'butcher': return { url: furn('smoking_rack'), scale: 1.26 }
      case 'cobbler': return { url: furn('woodwork_bench'), scale: 1.26 }
      case 'tattoo':
      case 'carver': return { url: furn('jeweler_bench'), scale: 1.26 }
      case 'informant': return { url: furn('study_desk'), scale: 1.32 }
      default:
        return theme === 'east'
          ? { url: furn('tea_table'), scale: 1.30 }
          : { url: prop('tavern_table'), scale: 1.04 }
    }
  }

  // --- 貨架（一店一專屬陳列架！） ---
  if (cell.kind === 'shelf') {
    switch (role) {
      case 'tavern':
        return theme === 'east' && !alt
          ? { url: furn('folding_screen'), scale: 1.28 }
          : { url: prop('wine_rack'), scale: 1.06 }
      case 'inn':
      case 'tavern_2f':
        return { url: alt ? furn('wardrobe') : furn('bookshelf'), scale: 1.02 }
      case 'guild':
        return { url: alt ? prop('weapon_display') : furn('bookshelf'), scale: 1.04 }
      case 'temple':
        return { url: alt ? furn('stone_statue') : furn('bookshelf'), scale: 1.02 }
      case 'smithy':
        return { url: alt ? prop('weapon_display') : furn('iron_cabinet'), scale: 1.04 }
      case 'tailor':
        return { url: alt ? prop('fabric_shelf') : prop('tailor_mannequin'), scale: 1.04 }
      case 'jeweler':
        return { url: prop('jewel_display'), scale: 1.02 }
      case 'magic':
        return { url: alt ? prop('potion_shelf') : furn('bookshelf'), scale: 1.04 }
      case 'brothel':
        return { url: alt ? furn('folding_screen') : prop('wine_rack'), scale: 1.04 }
      case 'bank':
        return { url: alt ? furn('safe_box') : furn('iron_cabinet'), scale: 1.02 }
      case 'apothecary':
        return { url: alt ? prop('potion_shelf') : prop('goods_shelf'), scale: 1.04 }
      case 'bakery':
        return { url: alt ? furn('stone_hearth') : prop('goods_shelf'), scale: 1.04 }
      case 'butcher':
        return { url: furn('smoking_rack'), scale: 1.04 }
      case 'cobbler':
        return { url: alt ? furn('tanning_station') : prop('goods_shelf'), scale: 1.04 }
      case 'bathhouse':
        return { url: alt ? furn('wardrobe') : furn('potted_plant'), scale: 0.96 }
      case 'tattoo':
      case 'carver':
        return { url: alt ? prop('potion_shelf') : furn('bookshelf'), scale: 1.02 }
      case 'informant':
        return { url: alt ? furn('bookshelf') : furn('iron_cabinet'), scale: 1.02 }
      default:
        return { url: alt ? prop('goods_shelf') : furn('cellar_rack'), scale: 1.04 }
    }
  }

  // --- 木桶 ---
  if (cell.kind === 'barrel') {
    if (role === 'bathhouse') return { url: furn('oak_cask'), scale: 0.88 }
    if (role === 'apothecary' || role === 'butcher' || (role === 'shop' && !alt)) {
      return { url: furn('pickling_jar'), scale: 0.84 }
    }
    return { url: furn('oak_cask'), scale: 0.92 }
  }

  // --- 木貨箱 ---
  if (cell.kind === 'crate') {
    if (role === 'bank') return { url: prop('gold_vault_pile'), scale: 0.96 }
    if (role === 'tailor') return { url: prop('fabric_shelf'), scale: 0.94 }
    return { url: furn('wood_chest'), scale: 0.88 }
  }

  return undefined
}

export const ALL_INTERIOR_TILE_THEMES: readonly InteriorThemeId[] = [
  'central', 'elf', 'east', 'steppe', 'north', 'sanctum', 'desert', 'demon', 'maritime',
]

// 晨光城（dawnlight/gate）100% 模組化像素建築、地磚與室外景觀道具精靈對映表
// 全面切換至 public/sprites/modular/medieval/ 統一中世紀溫暖像素素材庫與拼裝管線，淘汰舊混搭素材。

import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const srBldg = (name: string) => `${BASE}sprites/soriel/buildings/${name}.webp`
const dlBldg = (name: string) => `${BASE}sprites/dawnlight_mod/buildings/${name}.webp`
const modProp = (name: string) => `${BASE}sprites/soriel/props/${name}.webp`
const dlProp = (name: string) => `${BASE}sprites/dawnlight/props/${name}.webp`
const modTile = (name: string) => `${BASE}sprites/soriel/tiles/${name}.webp`

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  // 主幹道石板：明亮規整的暖象牙白石大方磚（與索里耶爾／河谷鎮同畫風）
  stone: [modTile('stone_0'), modTile('stone_1'), modTile('stone_2'), modTile('stone_3')],
  castle_floor: [modTile('stone_0'), modTile('stone_1'), modTile('stone_2'), modTile('stone_3')],
  // 街坊小巷與建築基底：錯縫暖褐鵝卵石板
  cobble: [modTile('cobble_0'), modTile('cobble_1'), modTile('cobble_2')],
  alley: [modTile('cobble_0'), modTile('cobble_1'), modTile('cobble_2')],
  // 中央日輪廣場：暖白拼花石磚
  plaza: [modTile('plaza_0'), modTile('plaza_1'), modTile('plaza_2')],
  // 花園草坪、護城河、漢白玉城牆、石拱橋
  grass: [modTile('grass_0'), modTile('grass_1'), modTile('grass_2'), modTile('grass_3')],
  water: [modTile('water_0'), modTile('water_1'), modTile('water_2')],
  rampart: [modTile('rampart')],
  wall_town: [modTile('rampart')],
  bridge: [modTile('bridge_ns')],
}

/** 晨光城（dawnlight/gate）統一模組化像素地磚（含南北／東西雙車道無縫石橋） */
export function dawnlightTerrainTileUrl(kind: string, x = 0, y = 0): string | undefined {
  if (kind === 'bridge') {
    if (x === 0 || x === 31) return y === 14 ? modTile('bridge_ew_t') : modTile('bridge_ew_b')
    if (x === 15) return modTile('bridge_ns_l')
    if (x === 16) return modTile('bridge_ns_r')
    return modTile('bridge_ns')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 7 + y * 13 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 晨光城全部 36 棟建築 → 100% 模組化中世紀像素建築精靈 */
export const DAWNLIGHT_BUILDING_SPRITES: Record<string, string> = {
  b_temple: srBldg('bldg_temple'), // 光明神殿（白石藍瓦中世紀大教堂）
  b_bank: dlBldg('bldg_bank'), // 晨光鑄幣所（雙石柱錢袋招牌藍瓦公署）
  b_guild: srBldg('bldg_guild'), // 冒險者公會（交叉雙劍紅旗藍瓦公會）
  b_tavern: dlBldg('bldg_tavern_left'), // 紅橡木酒館（左開門對齊 (17,20)，絕不探入中央大道）
  b_inn: dlBldg('bldg_inn_right'), // 晨曦旅店（右開門對齊 (14,20)，絕不探入中央大道）
  b_butcher: dlBldg('bldg_butcher'), // 城南肉鋪（右開門對齊 (14,22)，香腸櫥窗＋砧板菜刀木牌）
  b_smithy: srBldg('bldg_smithy'), // 鍛造鐵匠鋪（鐵砧招牌＋開放式熔爐）
  b_shop: srBldg('bldg_shop'), // 晨光雜貨商會（錢袋招牌＋滿架雜貨）
  b_bakery: dlBldg('bldg_bakery'), // 晨光麵包房（左開門對齊 (17,22)，條紋雨棚＋冒煙烤爐）
  b_tattoo: srBldg('bldg_tattoo'), // 刺青工坊（酒紅尖頂紋章畫坊）
  b_brothel: dlBldg('bldg_brothel_left'), // 夜櫻會館（左開門對齊 (26,18)，絕不探入東縱道）
  b_magic: srBldg('bldg_magic'), // 奧術魔法屋（藍紫觀星尖塔＋水晶藥瓶櫥窗）
  b_jeweler: srBldg('bldg_jeweler'), // 珠寶工坊（青藍金頂＋寶石櫥窗）
  b_carver: srBldg('bldg_carver'), // 刻印師工坊（符文石碑＋刻刀木牌）
  b_tailor: srBldg('bldg_tailor'), // 裁縫工坊（布匹櫥窗＋剪刀招牌）
  b_cobbler: dlBldg('bldg_cobbler'), // 老皮靴鞋匠鋪（左開門對齊 (17,25)，皮靴櫥窗＋木長凳）
  b_bathhouse: dlBldg('bldg_bathhouse_right'), // 晨曦公共澡堂（右開門對齊 (14,25)，絕不探入中央大道）
  b_apothecary: dlBldg('bldg_apothecary'), // 草藥藥劑鋪（左開門對齊 (21,19)，苔綠瓦頂＋藥水瓶招牌）
  b_informant: srBldg('bldg_informant'), // 暗巷情報屋（藤蔓石屋＋密信招牌）
  b_stable_e: srBldg('bldg_stable'), // 南門城市馬廄（雙馬欄木棚馬廄）
  b_west_study: dlBldg('bldg_scholar'), // 學者院落（待售・左開門雙層白石石柱書院）
  b_ne_1: srBldg('house_noble_villa'), // 北道貴族公館（待售・藍瓦金脊貴族莊園）
  b_ne_2: srBldg('house_courtyard_villa'), // 白石花園別邸
  b_ne_3: srBldg('house_row_blue'), // 東園聯排宅院
  b_ne_4: srBldg('house_pilgrim_red'), // 集市北民宅
  b_odd_tower: dlBldg('bldg_odd_tower'), // 怪人之塔（晨曦門邊歪斜細塔與招人木牌）
  b_healers_academy: dlBldg('bldg_healers_academy'), // 治癒者學院（白石藍瓦金日輪拱廊學院）
  b_nw_1: srBldg('house_pilgrim_blue'), // 北街民宅甲
  b_nw_2: srBldg('house_gold_cottage'), // 北街民宅乙（暖金黃瓦）
  b_nw_3: srBldg('house_pilgrim_purple'), // 西巷連排屋
  b_nw_4: srBldg('house_row_gold'), // 鐘樓旁民宅（金瓦窄聯排）
  b_craft_sw1: srBldg('house_townhouse_red'), // 城南陽光宅邸（待售・雙層紅瓦商宅）
  b_craft_sw2: srBldg('house_harbor_timber'), // 木匠作坊民宅
  b_craft_sw3: srBldg('house_pilgrim_red'), // 西南巷民宅
  b_east_row1: srBldg('house_townhouse_stone'), // 東坊連排商宅（待售・雙層白石商宅）
  b_maid_cafe: dlBldg('bldg_maid_cafe'), // 會員制女僕咖啡廳（米米紅茶館・粉白條紋雨棚＋茶杯招牌）
  b_east_row2: srBldg('house_gold_townhouse'), // 東街連排民宅（雙層金瓦）
  b_east_row3: srBldg('house_pilgrim_purple'), // 東南巷民宅
  b_east_row4: srBldg('house_pilgrim_blue'), // 城角工匠民宅
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const SPRITE_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [srBldg('bldg_temple')]: anchor(0.5, 0.92, 380, 235),
  [dlBldg('bldg_bank')]: anchor(0.498, 0.942, 281, 243),
  [srBldg('bldg_guild')]: anchor(0.5, 0.92, 380, 175),
  [dlBldg('bldg_tavern_left')]: anchor(0.289, 0.95, 277, 278),
  [dlBldg('bldg_inn_right')]: anchor(0.708, 0.95, 271, 278),
  [dlBldg('bldg_butcher')]: anchor(0.63, 0.955, 360, 377),
  [srBldg('bldg_smithy')]: anchor(0.35, 0.92, 380, 257),
  [srBldg('bldg_shop')]: anchor(0.55, 0.92, 380, 190),
  [dlBldg('bldg_bakery')]: anchor(0.298, 0.934, 262, 211),
  [srBldg('bldg_tattoo')]: anchor(0.575, 0.955, 340, 442),
  [dlBldg('bldg_brothel_left')]: anchor(0.304, 0.942, 260, 243),
  [srBldg('bldg_magic')]: anchor(0.435, 0.955, 380, 445),
  [srBldg('bldg_jeweler')]: anchor(0.56, 0.955, 380, 362),
  [srBldg('bldg_carver')]: anchor(0.63, 0.955, 360, 373),
  [srBldg('bldg_tailor')]: anchor(0.51, 0.91, 380, 352),
  [dlBldg('bldg_cobbler')]: anchor(0.385, 0.955, 360, 413),
  [dlBldg('bldg_bathhouse_right')]: anchor(0.696, 0.95, 260, 278),
  [dlBldg('bldg_apothecary')]: anchor(0.231, 0.934, 247, 211),
  [srBldg('bldg_informant')]: anchor(0.48, 0.91, 380, 387),
  [srBldg('bldg_stable')]: anchor(0.5, 0.92, 380, 178),
  [dlBldg('bldg_scholar')]: anchor(0.195, 0.95, 307, 278),
  [dlBldg('bldg_odd_tower')]: anchor(0.44, 0.945, 270, 501),
  [dlBldg('bldg_healers_academy')]: anchor(0.5, 0.935, 400, 401),
  [dlBldg('bldg_maid_cafe')]: anchor(0.45, 0.945, 340, 414),
  [srBldg('house_noble_villa')]: anchor(0.5, 0.945, 420, 427),
  [srBldg('house_courtyard_villa')]: anchor(0.5, 0.949, 324, 275),
  [srBldg('house_row_blue')]: anchor(0.497, 0.948, 153, 270),
  [srBldg('house_pilgrim_red')]: anchor(0.555, 0.933, 245, 208),
  [srBldg('house_pilgrim_blue')]: anchor(0.458, 0.933, 236, 208),
  [srBldg('house_gold_cottage')]: anchor(0.466, 0.933, 232, 208),
  [srBldg('house_pilgrim_purple')]: anchor(0.498, 0.92, 217, 176),
  [srBldg('house_row_gold')]: anchor(0.497, 0.942, 153, 243),
  [srBldg('house_townhouse_red')]: anchor(0.455, 0.949, 308, 275),
  [srBldg('house_harbor_timber')]: anchor(0.491, 0.933, 267, 208),
  [srBldg('house_townhouse_stone')]: anchor(0.498, 0.949, 281, 275),
  [srBldg('house_gold_townhouse')]: anchor(0.498, 0.949, 217, 275),
}

export function dawnlightSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = DAWNLIGHT_BUILDING_SPRITES[id]
  return sprite ? SPRITE_DOOR_ANCHORS[sprite] : undefined
}

const TREE_POOL = [modProp('tree_0'), modProp('tree_1'), modProp('tree_2')]
const PLANT_POOL = [modProp('plant_0'), modProp('plant_1'), modProp('plant_2')]
const FENCE_POOL = [modProp('fence_0'), modProp('fence_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(Math.floor(x / 2) + x * 5 + y * 13 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 晨光城（dawnlight/gate）統一模組化室外景觀道具精靈解析 */
export function dawnlightPropSpriteUrl(kind: string, x: number, y: number, done = false): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(TREE_POOL, x, y)
    case 'fountain': return modProp('fountain')
    case 'stall': return modProp('stall_0')
    case 'well': return dlProp('well')
    case 'cart': return modProp('cart_0')
    case 'crate': return modProp('crate_0')
    case 'barrel': return modProp('barrel_0')
    case 'plant': return pickHash(PLANT_POOL, x, y)
    case 'chest': return done ? dlProp('chest_open') : dlProp('chest_closed')
    case 'fence': return pickHash(FENCE_POOL, x, y)
    case 'board': return modProp('board_0')
    case 'stable': return srBldg('bldg_stable')
    case 'manor': return srBldg('house_courtyard_villa')
    default: return undefined
  }
}

export interface DawnlightOverlayPropSpec {
  wScale: number
  hScale: number
  footDrop: number
}

/** 晨光城需要以 Y 軸景深獨立浮層呈現的大型室外道具 */
export const DAWNLIGHT_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  fountain: { wScale: 1.5,  hScale: 1.5,  footDrop: 0.12 },
  tree:     { wScale: 1.38, hScale: 1.48, footDrop: 0.08 },
  stall:    { wScale: 1.28, hScale: 1.24, footDrop: 0.08 },
  well:     { wScale: 1.08, hScale: 1.18, footDrop: 0.08 },
  cart:     { wScale: 1.28, hScale: 1.14, footDrop: 0.06 },
  board:    { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
}

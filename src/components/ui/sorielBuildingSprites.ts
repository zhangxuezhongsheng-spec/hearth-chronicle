// 索里耶爾王都（soriel/pilgrim, market, sanctum, harbor）專屬模組化像素建築、地磚與景觀道具對映表
// 全部 158 棟高密度王都建築（含全部功能設施、王都地標、連片紅/金/藍/紫民宅與 4 棟完整建模待售房）均源自 public/sprites/modular/ 模組化像素庫與拼裝管線。

import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/soriel/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/soriel/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/soriel/tiles/${name}.webp`

const SORIEL_OUTDOOR_KEYS = new Set([
  'soriel/pilgrim',
  'soriel/market',
  'soriel/sanctum',
  'soriel/harbor',
])

export function isSorielOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && SORIEL_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2'), terrain('stone_3')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2'), terrain('stone_3')],
  cobble: [terrain('cobble_0'), terrain('cobble_1'), terrain('cobble_2')],
  alley: [terrain('cobble_0'), terrain('cobble_1'), terrain('cobble_2')],
  plaza: [terrain('plaza_0'), terrain('plaza_1'), terrain('plaza_2')],
  grass: [terrain('grass_0'), terrain('grass_1'), terrain('grass_2'), terrain('grass_3')],
  water: [terrain('water_0'), terrain('water_1'), terrain('water_2')],
  wood: [terrain('wood_0'), terrain('wood_1')],
  rampart: [terrain('rampart')],
  battlement: [terrain('battlement')],
  bridge: [terrain('bridge_ns')],
}

export type SorielBridgeSide = 'left' | 'right' | 'top' | 'bottom' | 'single' | 'ew'

/** 索里耶爾王都專屬像素地磚（含南北／東西雙車道無縫石拱橋與漢白玉城牆） */
export function sorielTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  bridgeSide?: SorielBridgeSide,
): string | undefined {
  if (kind === 'bridge') {
    if (bridgeSide === 'left') return terrain('bridge_ns_l')
    if (bridgeSide === 'right') return terrain('bridge_ns_r')
    if (bridgeSide === 'top') return terrain('bridge_ew_t')
    if (bridgeSide === 'bottom') return terrain('bridge_ew_b')
    if (bridgeSide === 'ew') return terrain('bridge_ew')
    return terrain('bridge_ns')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 7 + y * 13 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 索里耶爾四大城區全部 158 棟建築（含 4 棟實體建模待售民宅／貴族莊園豪宅）→ 模組化像素建築精靈 */
export const SORIEL_BUILDING_SPRITES: Record<string, string> = {
  b_pilgrim_i: bldg('bldg_inn'),
  b_pilgrim_s: bldg('bldg_shop'),
  b_pilgrim_e: bldg('bldg_informant'),
  b_pilgrim_t: bldg('bldg_tavern'),
  b_pilgrim_x: bldg('bldg_carver'),
  b_pilgrim_manor: bldg('house_townhouse_stone'),
  b_pilgrim_bath: bldg('bldg_bathhouse'),
  b_pilgrim_lot_0: bldg('house_courtyard_villa'),
  b_pilgrim_res_0: bldg('house_pilgrim_red'),
  b_pilgrim_res_1: bldg('house_row_red'),
  b_pilgrim_res_2: bldg('house_row_purple'),
  b_pilgrim_res_3: bldg('house_row_purple'),
  b_pilgrim_res_4: bldg('house_pilgrim_red'),
  b_pilgrim_res_5: bldg('house_row_blue'),
  b_pilgrim_res_6: bldg('house_row_purple'),
  b_pilgrim_res_7: bldg('house_pilgrim_red'),
  b_pilgrim_res_8: bldg('house_row_red'),
  b_pilgrim_res_9: bldg('house_row_blue'),
  b_pilgrim_res_10: bldg('house_row_purple'),
  b_pilgrim_res_11: bldg('house_pilgrim_purple'),
  b_pilgrim_res_12: bldg('house_pilgrim_purple'),
  b_pilgrim_res_13: bldg('house_row_blue'),
  b_pilgrim_res_14: bldg('house_row_gold'),
  b_pilgrim_res_15: bldg('house_row_purple'),
  b_pilgrim_res_16: bldg('house_pilgrim_red'),
  b_pilgrim_res_17: bldg('house_row_purple'),
  b_pilgrim_res_18: bldg('house_pilgrim_blue'),
  b_pilgrim_res_19: bldg('house_pilgrim_purple'),
  b_pilgrim_res_20: bldg('house_row_gold'),
  b_pilgrim_res_21: bldg('house_row_red'),
  b_pilgrim_res_22: bldg('house_row_gold'),
  b_pilgrim_res_23: bldg('house_pilgrim_blue'),
  b_pilgrim_res_24: bldg('house_gold_cottage'),
  b_pilgrim_res_25: bldg('house_row_blue'),
  b_pilgrim_res_26: bldg('house_row_gold'),
  b_pilgrim_res_27: bldg('house_row_purple'),
  b_pilgrim_res_28: bldg('house_pilgrim_red'),
  b_pilgrim_res_29: bldg('house_row_blue'),
  b_pilgrim_res_30: bldg('house_row_purple'),
  b_pilgrim_res_31: bldg('house_pilgrim_red'),
  b_pilgrim_res_32: bldg('house_row_red'),
  b_pilgrim_res_33: bldg('house_row_purple'),
  b_pilgrim_res_34: bldg('house_row_purple'),
  b_pilgrim_res_35: bldg('house_pilgrim_red'),
  b_pilgrim_res_36: bldg('house_row_blue'),
  b_market_d: bldg('bldg_tailor'),
  b_market_g: bldg('bldg_guild'),
  b_market_m: bldg('bldg_magic'),
  b_market_f: bldg('bldg_smithy'),
  b_market_j: bldg('bldg_jeweler'),
  b_market_k: bldg('bldg_tattoo'),
  b_market_lot_0: bldg('house_townhouse_red'),
  b_market_t: bldg('bldg_tavern'),
  b_market_a: bldg('bldg_brothel'),
  b_market_res_0: bldg('house_townhouse_red'),
  b_market_res_1: bldg('house_pilgrim_red'),
  b_market_res_2: bldg('house_gold_townhouse'),
  b_market_res_3: bldg('house_row_blue'),
  b_market_res_4: bldg('house_pilgrim_red'),
  b_market_res_5: bldg('house_pilgrim_red'),
  b_market_res_6: bldg('house_row_blue'),
  b_market_res_7: bldg('house_pilgrim_blue'),
  b_market_res_8: bldg('house_row_purple'),
  b_market_res_9: bldg('house_row_purple'),
  b_market_res_10: bldg('house_pilgrim_red'),
  b_market_res_11: bldg('house_row_gold'),
  b_market_res_12: bldg('house_pilgrim_red'),
  b_market_res_13: bldg('house_row_red'),
  b_market_res_14: bldg('house_townhouse_red'),
  b_market_res_15: bldg('house_gold_townhouse'),
  b_market_res_16: bldg('house_row_gold'),
  b_market_res_17: bldg('house_row_red'),
  b_market_res_18: bldg('house_row_gold'),
  b_market_res_19: bldg('house_row_red'),
  b_market_res_20: bldg('house_gold_townhouse'),
  b_market_res_21: bldg('house_row_purple'),
  b_market_res_22: bldg('house_pilgrim_blue'),
  b_market_res_23: bldg('house_row_blue'),
  b_market_res_24: bldg('house_row_purple'),
  b_market_res_25: bldg('house_townhouse_stone'),
  b_market_res_26: bldg('house_row_purple'),
  b_market_res_27: bldg('house_row_red'),
  b_market_res_28: bldg('house_pilgrim_blue'),
  b_market_res_29: bldg('house_row_red'),
  b_market_res_30: bldg('house_pilgrim_red'),
  b_market_res_31: bldg('house_gold_townhouse'),
  b_market_res_32: bldg('house_row_blue'),
  b_market_res_33: bldg('house_row_red'),
  b_sanctum_c: bldg('bldg_grand_cathedral'),
  b_sanctum_cloister: bldg('house_cloister_hall'),
  b_sanctum_i: bldg('bldg_inn'),
  b_sanctum_lot_0: bldg('house_noble_villa'),
  b_sanctum_res_0: bldg('house_gold_townhouse'),
  b_sanctum_res_1: bldg('house_row_gold'),
  b_sanctum_res_2: bldg('house_row_blue'),
  b_sanctum_res_3: bldg('house_row_blue'),
  b_sanctum_res_4: bldg('house_row_gold'),
  b_sanctum_res_5: bldg('house_cloister_hall'),
  b_sanctum_res_6: bldg('house_gold_townhouse'),
  b_sanctum_res_7: bldg('house_townhouse_stone'),
  b_sanctum_res_8: bldg('house_row_blue'),
  b_sanctum_res_9: bldg('house_row_gold'),
  b_sanctum_res_10: bldg('house_courtyard_villa'),
  b_sanctum_res_11: bldg('house_townhouse_stone'),
  b_sanctum_res_12: bldg('house_courtyard_villa'),
  b_sanctum_res_13: bldg('house_cloister_hall'),
  b_sanctum_res_14: bldg('house_row_blue'),
  b_sanctum_res_15: bldg('house_row_gold'),
  b_sanctum_res_16: bldg('house_row_blue'),
  b_sanctum_res_17: bldg('house_noble_villa'),
  b_sanctum_res_18: bldg('house_courtyard_villa'),
  b_sanctum_res_19: bldg('house_townhouse_stone'),
  b_sanctum_res_20: bldg('house_townhouse_stone'),
  b_sanctum_res_21: bldg('house_row_gold'),
  b_sanctum_res_22: bldg('house_gold_townhouse'),
  b_sanctum_res_23: bldg('house_row_gold'),
  b_sanctum_res_24: bldg('house_gold_townhouse'),
  b_sanctum_res_25: bldg('house_row_gold'),
  b_sanctum_res_26: bldg('house_row_blue'),
  b_sanctum_res_27: bldg('house_courtyard_villa'),
  b_sanctum_res_28: bldg('house_townhouse_stone'),
  b_sanctum_res_29: bldg('house_gold_townhouse'),
  b_sanctum_res_30: bldg('house_gold_townhouse'),
  b_sanctum_res_31: bldg('house_row_blue'),
  b_sanctum_res_32: bldg('house_row_gold'),
  b_sanctum_res_33: bldg('house_townhouse_stone'),
  b_harbor_stable: bldg('bldg_stable'),
  b_harbor_c: bldg('bldg_temple'),
  b_harbor_d: bldg('bldg_tailor'),
  b_harbor_s: bldg('bldg_shop'),
  b_harbor_t: bldg('bldg_tavern'),
  b_harbor_lot_0: bldg('house_townhouse_stone'),
  b_harbor_res_0: bldg('house_pilgrim_blue'),
  b_harbor_res_1: bldg('house_row_blue'),
  b_harbor_res_2: bldg('house_gold_townhouse'),
  b_harbor_res_3: bldg('house_row_gold'),
  b_harbor_res_4: bldg('house_row_blue'),
  b_harbor_res_5: bldg('house_row_red'),
  b_harbor_res_6: bldg('house_row_gold'),
  b_harbor_res_7: bldg('house_gold_cottage'),
  b_harbor_res_8: bldg('house_pilgrim_red'),
  b_harbor_res_9: bldg('house_row_gold'),
  b_harbor_res_10: bldg('house_row_gold'),
  b_harbor_res_11: bldg('house_pilgrim_blue'),
  b_harbor_res_12: bldg('house_row_blue'),
  b_harbor_res_13: bldg('house_row_red'),
  b_harbor_res_14: bldg('house_gold_townhouse'),
  b_harbor_res_15: bldg('house_row_gold'),
  b_harbor_res_16: bldg('house_harbor_timber'),
  b_harbor_res_17: bldg('house_row_blue'),
  b_harbor_res_18: bldg('house_row_red'),
  b_harbor_res_19: bldg('house_row_gold'),
  b_harbor_res_20: bldg('house_pilgrim_purple'),
  b_harbor_res_21: bldg('house_pilgrim_red'),
  b_harbor_res_22: bldg('house_row_gold'),
  b_harbor_res_23: bldg('house_row_blue'),
  b_harbor_res_24: bldg('house_gold_townhouse'),
  b_harbor_res_25: bldg('house_row_gold'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const SORIEL_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('bldg_grand_cathedral')]: anchor(0.5, 0.94, 480, 754),
  [bldg('house_noble_villa')]: anchor(0.5, 0.945, 420, 427),
  [bldg('bldg_magic')]: anchor(0.435, 0.955, 380, 445),
  [bldg('bldg_jeweler')]: anchor(0.56, 0.955, 380, 362),
  [bldg('bldg_carver')]: anchor(0.63, 0.955, 360, 373),
  [bldg('bldg_tattoo')]: anchor(0.575, 0.955, 340, 442),
  [bldg('bldg_bathhouse')]: anchor(0.43, 0.955, 380, 483),
  [bldg('bldg_guild')]: anchor(0.5, 0.92, 380, 175),
  [bldg('bldg_tavern')]: anchor(0.47, 0.92, 380, 246),
  [bldg('bldg_inn')]: anchor(0.52, 0.92, 380, 184),
  [bldg('bldg_smithy')]: anchor(0.35, 0.92, 380, 257),
  [bldg('bldg_shop')]: anchor(0.55, 0.92, 380, 190),
  [bldg('bldg_temple')]: anchor(0.5, 0.92, 380, 235),
  [bldg('bldg_brothel')]: anchor(0.5, 0.92, 380, 185),
  [bldg('bldg_stable')]: anchor(0.5, 0.92, 380, 178),
  [bldg('bldg_tailor')]: anchor(0.51, 0.91, 380, 352),
  [bldg('bldg_informant')]: anchor(0.48, 0.91, 380, 387),
  [bldg('house_pilgrim_red')]: anchor(0.555, 0.933, 245, 208),
  [bldg('house_pilgrim_blue')]: anchor(0.458, 0.933, 236, 208),
  [bldg('house_pilgrim_purple')]: anchor(0.498, 0.92, 217, 176),
  [bldg('house_harbor_timber')]: anchor(0.491, 0.933, 267, 208),
  [bldg('house_townhouse_stone')]: anchor(0.498, 0.949, 281, 275),
  [bldg('house_townhouse_red')]: anchor(0.455, 0.949, 308, 275),
  [bldg('house_courtyard_villa')]: anchor(0.5, 0.949, 324, 275),
  [bldg('house_cloister_hall')]: anchor(0.5, 0.942, 284, 243),
  [bldg('house_gold_cottage')]: anchor(0.466, 0.933, 232, 208),
  [bldg('house_gold_townhouse')]: anchor(0.498, 0.949, 217, 275),
  [bldg('house_row_red')]: anchor(0.497, 0.948, 153, 270),
  [bldg('house_row_gold')]: anchor(0.497, 0.942, 153, 243),
  [bldg('house_row_blue')]: anchor(0.497, 0.948, 153, 270),
  [bldg('house_row_purple')]: anchor(0.497, 0.942, 153, 243),
}

export function sorielSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = SORIEL_BUILDING_SPRITES[id]
  return sprite ? SORIEL_DOOR_ANCHORS[sprite] : undefined
}

const TREE_POOL = [prop('tree_0'), prop('tree_1'), prop('tree_2')]
const PLANT_POOL = [prop('plant_0'), prop('plant_1'), prop('plant_2')]
const BUSH_POOL = [prop('bush_0'), prop('bush_1')]
const FENCE_POOL = [prop('fence_0'), prop('fence_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(Math.floor(x / 2) + x * 5 + y * 13 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 索里耶爾室外景觀道具與王都城門／角樓精靈解析 */
export function sorielPropSpriteUrl(kind: string, x: number, y: number): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(TREE_POOL, x, y)
    case 'bush': return pickHash(BUSH_POOL, x, y)
    case 'fountain': return prop('fountain')
    case 'stall': return prop('stall_0')
    case 'cart': return prop('cart_0')
    case 'crate': return prop('crate_0')
    case 'barrel': return prop('barrel_0')
    case 'plant': return pickHash(PLANT_POOL, x, y)
    case 'fence': return pickHash(FENCE_POOL, x, y)
    case 'board': return prop('board_0')
    case 'battlement': return prop('rampart_tower')
    case 'gate': return prop('city_gate')
    default: return undefined
  }
}

/** 索里耶爾需要以 Y 軸景深獨立浮層呈現的大型室外建築構件與景觀道具 */
export const SORIEL_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  fountain:   { wScale: 1.5,  hScale: 1.5,  footDrop: 0.12 },
  tree:       { wScale: 1.38, hScale: 1.48, footDrop: 0.08 },
  stall:      { wScale: 1.28, hScale: 1.24, footDrop: 0.08 },
  cart:       { wScale: 1.28, hScale: 1.14, footDrop: 0.06 },
  board:      { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
  battlement: { wScale: 1.06, hScale: 1.88, footDrop: 0.06 },
  gate:       { wScale: 2.55, hScale: 2.65, footDrop: 0.14 },
}

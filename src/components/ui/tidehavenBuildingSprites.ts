// 潮汐港（tidehaven/docks, market, lower, noble, palace）專屬半月巨港建築、27 艘泊港商船、長原木棧橋與海港道具對映表
// 全部 128 座實體（101 棟海港建築 + 27 艘遠洋商船／紅帆快船／寶藍官艦／駁貨漁船）均已完成像素對齊與錨點標定。

import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/tidehaven/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/tidehaven/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/tidehaven/tiles/${name}.webp`

const TIDEHAVEN_OUTDOOR_KEYS = new Set([
  'tidehaven/docks',
  'tidehaven/market',
  'tidehaven/lower',
  'tidehaven/noble',
  'tidehaven/palace',
])

export function isTidehavenOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && TIDEHAVEN_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  plaza: [terrain('plaza_0'), terrain('plaza_1'), terrain('plaza_2')],
  alley: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  cobble: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  grass: [terrain('grass_0'), terrain('grass_1')],
  sand: [terrain('sand_0')],
  water: [terrain('water_0'), terrain('water_1'), terrain('water_2')],
  rampart: [terrain('seawall_0')],
  battlement: [terrain('seawall_pillar')],
  carpet: [terrain('carpet_0')],
  bridge: [terrain('pier_ns')],
}

export type TidehavenPierSide = 'ns_l' | 'ns_r' | 'ew_t' | 'ew_b' | 'mid' | 'ns'

/** 潮汐港專屬湛藍深海、浸海長原木棧橋、白石防波海堤與貝殼大道地磚 */
export function tidehavenTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  pierSide?: TidehavenPierSide,
): string | undefined {
  if (kind === 'bridge') {
    if (pierSide === 'ns_l') return terrain('pier_ns_l')
    if (pierSide === 'ns_r') return terrain('pier_ns_r')
    if (pierSide === 'ew_t') return terrain('pier_ew_t')
    if (pierSide === 'ew_b') return terrain('pier_ew_b')
    if (pierSide === 'mid') return terrain('pier_mid')
    return terrain('pier_ns')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 37 + y * 17 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 潮汐港五大城區全部 101 棟海港建築 + 27 艘泊港遠洋商船 → 高清像素精靈 */
export const TIDEHAVEN_BUILDING_SPRITES: Record<string, string> = {
  // --- tidehaven/docks ---
  b_ship_docks_0: bldg('ship_galleon_r'),
  b_ship_docks_1: bldg('ship_galleon_l'),
  b_ship_docks_2: bldg('ship_brig_r'),
  b_ship_docks_3: bldg('ship_brig_l'),
  b_ship_docks_4: bldg('ship_sloop_r'),
  b_ship_docks_5: bldg('ship_sloop_l'),
  b_ship_docks_6: bldg('ship_caravel_s'),
  b_ship_docks_7: bldg('ship_caravel_s'),
  b_ship_docks_8: bldg('ship_sloop_r'),
  b_ship_docks_9: bldg('ship_galleon_l'),
  b_ship_docks_10: bldg('ship_brig_r'),
  b_docks_lighthouse: bldg('bldg_th_lighthouse'),
  b_docks_t: bldg('bldg_th_tavern'),
  b_docks_i: bldg('bldg_th_inn'),
  b_docks_s: bldg('bldg_th_shop'),
  b_docks_f: bldg('bldg_th_smithy'),
  b_docks_x: bldg('bldg_th_carver'),
  b_docks_wh_0: bldg('bldg_th_warehouse'),
  b_docks_wh_1: bldg('bldg_th_warehouse'),
  b_docks_manor: bldg('bldg_th_villa_sea'),
  b_docks_house_0: bldg('bldg_th_house_2f_blue'),
  b_docks_house_1: bldg('bldg_th_house_sailor'),
  b_docks_house_2: bldg('bldg_th_villa_coral'),
  b_docks_house_3: bldg('bldg_th_villa_sea'),
  b_docks_house_4: bldg('bldg_th_house_coral'),
  b_docks_house_5: bldg('bldg_th_house_sailor'),
  b_docks_house_6: bldg('bldg_th_row_blue'),
  b_docks_house_7: bldg('bldg_th_row_coral'),
  b_docks_house_8: bldg('bldg_th_row_gold'),
  b_docks_house_9: bldg('bldg_th_row_gold'),
  b_docks_house_10: bldg('bldg_th_row_coral'),
  b_docks_house_11: bldg('bldg_th_row_gold'),
  b_docks_house_12: bldg('bldg_th_row_coral'),
  b_docks_house_13: bldg('bldg_th_row_coral'),
  b_docks_house_14: bldg('bldg_th_row_gold'),
  b_docks_house_15: bldg('bldg_th_house_coral'),
  b_docks_house_16: bldg('bldg_th_row_coral'),
  b_docks_house_17: bldg('bldg_th_row_gold'),
  b_docks_house_18: bldg('bldg_th_house_coral'),
  // --- tidehaven/market ---
  b_ship_mkt_0: bldg('ship_sloop_r'),
  b_ship_mkt_1: bldg('ship_sloop_l'),
  b_ship_mkt_2: bldg('ship_brig_r'),
  b_ship_mkt_3: bldg('ship_brig_l'),
  b_market_g: bldg('bldg_th_guild'),
  b_market_c: bldg('bldg_th_temple'),
  b_market_m: bldg('bldg_th_magic'),
  b_market_j: bldg('bldg_th_jeweler'),
  b_market_d: bldg('bldg_th_tailor'),
  b_market_k: bldg('bldg_th_tattoo'),
  b_market_e: bldg('bldg_th_informant'),
  b_market_house_0: bldg('bldg_th_lot_cottage'),
  b_market_house_1: bldg('bldg_th_house_sailor'),
  b_market_house_2: bldg('bldg_th_villa_coral'),
  b_market_house_4: bldg('bldg_th_house_coral'),
  b_market_house_5: bldg('bldg_th_house_coral'),
  b_market_house_6: bldg('bldg_th_row_coral'),
  b_market_house_7: bldg('bldg_th_row_gold'),
  b_market_house_8: bldg('bldg_th_row_gold'),
  b_market_house_9: bldg('bldg_th_row_coral'),
  b_market_house_10: bldg('bldg_th_row_gold'),
  b_market_house_11: bldg('bldg_th_house_coral'),
  b_market_house_12: bldg('bldg_th_row_coral'),
  b_market_house_13: bldg('bldg_th_row_gold'),
  b_market_house_14: bldg('bldg_th_house_coral'),
  b_market_house_15: bldg('bldg_th_row_coral'),
  b_market_house_16: bldg('bldg_th_row_gold'),
  b_market_house_17: bldg('bldg_th_house_coral'),
  b_market_house_18: bldg('bldg_th_row_coral'),
  b_market_house_19: bldg('bldg_th_row_gold'),
  b_market_house_20: bldg('bldg_th_house_coral'),
  // --- tidehaven/lower ---
  b_ship_low_0: bldg('ship_brig_r'),
  b_ship_low_1: bldg('ship_brig_l'),
  b_ship_low_2: bldg('ship_galleon_r'),
  b_ship_low_3: bldg('ship_sloop_r'),
  b_ship_low_4: bldg('ship_sloop_l'),
  b_ship_low_5: bldg('ship_sloop_r'),
  b_lower_pearl_bath: bldg('bldg_th_pearl_bath'),
  b_lower_a: bldg('bldg_th_brothel'),
  b_lower_t: bldg('bldg_th_tavern'),
  b_lower_i: bldg('bldg_th_inn'),
  b_lower_house_0: bldg('bldg_th_lot_cottage'),
  b_lower_house_1: bldg('bldg_th_house_sailor'),
  b_lower_house_2: bldg('bldg_th_house_coral'),
  b_lower_house_3: bldg('bldg_th_house_2f_blue'),
  b_lower_house_4: bldg('bldg_th_house_coral'),
  b_lower_house_5: bldg('bldg_th_row_blue'),
  b_lower_house_6: bldg('bldg_th_row_teal'),
  b_lower_house_7: bldg('bldg_th_row_blue'),
  b_lower_house_8: bldg('bldg_th_row_teal'),
  b_lower_house_9: bldg('bldg_th_row_blue'),
  b_lower_house_10: bldg('bldg_th_row_teal'),
  b_lower_house_11: bldg('bldg_th_row_blue'),
  b_lower_house_12: bldg('bldg_th_row_teal'),
  b_lower_house_13: bldg('bldg_th_row_blue'),
  b_lower_house_14: bldg('bldg_th_row_teal'),
  b_lower_house_15: bldg('bldg_th_row_blue'),
  b_lower_house_16: bldg('bldg_th_row_teal'),
  // --- tidehaven/noble ---
  b_ship_nob_0: bldg('ship_caravel_s'),
  b_ship_nob_1: bldg('ship_caravel_s'),
  b_noble_c: bldg('bldg_th_temple'),
  b_noble_house_0: bldg('bldg_th_villa_sea'),
  b_noble_house_1: bldg('bldg_th_villa_coral'),
  b_noble_house_2: bldg('bldg_th_villa_coral'),
  b_noble_house_6: bldg('bldg_th_villa_sea'),
  b_noble_house_7: bldg('bldg_th_villa_coral'),
  b_noble_house_8: bldg('bldg_th_row_teal'),
  b_noble_house_9: bldg('bldg_th_row_teal'),
  b_noble_house_10: bldg('bldg_th_house_2f_blue'),
  b_noble_house_11: bldg('bldg_th_row_teal'),
  b_noble_house_12: bldg('bldg_th_row_teal'),
  b_noble_house_13: bldg('bldg_th_row_teal'),
  b_noble_house_14: bldg('bldg_th_house_2f_blue'),
  b_noble_house_15: bldg('bldg_th_row_teal'),
  b_noble_house_16: bldg('bldg_th_house_2f_blue'),
  b_noble_house_17: bldg('bldg_th_row_teal'),
  // --- tidehaven/palace ---
  b_ship_pal_0: bldg('ship_galleon_r'),
  b_ship_pal_1: bldg('ship_galleon_l'),
  b_ship_pal_2: bldg('ship_caravel_s'),
  b_ship_pal_3: bldg('ship_caravel_s'),
  b_palace_main: bldg('bldg_th_council_hall'),
  b_palace_wing_0: bldg('bldg_th_palace_wing'),
  b_palace_wing_1: bldg('bldg_th_palace_wing'),
  b_palace_house_0: bldg('bldg_th_villa_sea'),
  b_palace_house_1: bldg('bldg_th_villa_coral'),
  b_palace_house_2: bldg('bldg_th_house_2f_blue'),
  b_palace_house_3: bldg('bldg_th_house_coral'),
  b_palace_house_4: bldg('bldg_th_row_blue'),
  b_palace_house_5: bldg('bldg_th_row_teal'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const TIDEHAVEN_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('ship_galleon_r')]: anchor(0.5, 0.9, 420, 363),
  [bldg('ship_galleon_l')]: anchor(0.5, 0.9, 420, 363),
  [bldg('ship_brig_l')]: anchor(0.5, 0.9, 420, 329),
  [bldg('ship_brig_r')]: anchor(0.5, 0.9, 420, 329),
  [bldg('ship_caravel_s')]: anchor(0.5, 0.9, 204, 462),
  [bldg('ship_sloop_l')]: anchor(0.5, 0.9, 340, 319),
  [bldg('ship_sloop_r')]: anchor(0.5, 0.9, 340, 319),
  [bldg('bldg_th_lighthouse')]: anchor(0.5, 0.95, 202, 485),
  [bldg('bldg_th_council_hall')]: anchor(0.5, 0.95, 440, 408),
  [bldg('bldg_th_pearl_bath')]: anchor(0.5, 0.94, 380, 374),
  [bldg('bldg_th_tavern')]: anchor(0.5, 0.9091, 314, 165),
  [bldg('bldg_th_inn')]: anchor(0.5, 0.9351, 324, 231),
  [bldg('bldg_th_shop')]: anchor(0.5, 0.9091, 302, 165),
  [bldg('bldg_th_smithy')]: anchor(0.4877, 0.9091, 244, 165),
  [bldg('bldg_th_carver')]: anchor(0.5219, 0.9091, 228, 165),
  [bldg('bldg_th_guild')]: anchor(0.5, 0.9351, 388, 231),
  [bldg('bldg_th_temple')]: anchor(0.5, 0.9351, 388, 231),
  [bldg('bldg_th_magic')]: anchor(0.4977, 0.9351, 217, 231),
  [bldg('bldg_th_jeweler')]: anchor(0.4977, 0.9351, 217, 231),
  [bldg('bldg_th_tailor')]: anchor(0.4977, 0.9091, 217, 165),
  [bldg('bldg_th_tattoo')]: anchor(0.5342, 0.9091, 234, 165),
  [bldg('bldg_th_informant')]: anchor(0.5123, 0.9091, 244, 165),
  [bldg('bldg_th_brothel')]: anchor(0.5, 0.9351, 324, 231),
  [bldg('bldg_th_warehouse')]: anchor(0.4903, 0.9351, 308, 231),
  [bldg('bldg_th_palace_wing')]: anchor(0.5, 0.9351, 324, 231),
  [bldg('bldg_th_row_blue')]: anchor(0.4967, 0.9091, 153, 165),
  [bldg('bldg_th_row_coral')]: anchor(0.4967, 0.9091, 153, 165),
  [bldg('bldg_th_row_teal')]: anchor(0.4967, 0.9091, 153, 165),
  [bldg('bldg_th_row_gold')]: anchor(0.4967, 0.9091, 153, 165),
  [bldg('bldg_th_house_sailor')]: anchor(0.4977, 0.9091, 217, 165),
  [bldg('bldg_th_house_coral')]: anchor(0.4977, 0.9091, 217, 165),
  [bldg('bldg_th_house_2f_blue')]: anchor(0.4977, 0.9351, 217, 231),
  [bldg('bldg_th_lot_cottage')]: anchor(0.4977, 0.9351, 217, 231),
  [bldg('bldg_th_villa_sea')]: anchor(0.5, 0.9351, 324, 231),
  [bldg('bldg_th_villa_coral')]: anchor(0.5, 0.9351, 324, 231),
}

export function tidehavenSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = TIDEHAVEN_BUILDING_SPRITES[id]
  return sprite ? TIDEHAVEN_DOOR_ANCHORS[sprite] : undefined
}

const SEA_TREE_POOL = [prop('palm_0'), prop('palm_1'), prop('pine_sea')]
const SEA_STALL_POOL = [prop('stall_sea_0'), prop('stall_sea_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(x * 53 + y * 29) % pool.length
  return pool[idx]!
}

/** 潮汐港熱帶椰樹、海鮮雙色集市篷、噴泉與港務道具精靈解析 */
export function tidehavenPropSpriteUrl(kind: string, x: number, y: number): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(SEA_TREE_POOL, x, y)
    case 'bush': return prop('bush_sea')
    case 'stall': return SEA_STALL_POOL[Math.abs(Math.floor(x / 2) + y) % 2]
    case 'fountain': return prop('fountain_sea')
    case 'gate': return prop('port_gate')
    case 'cart': return prop('cart_port')
    case 'barrel': return prop('barrel_rum')
    case 'crate': return prop('crate_port')
    case 'plant': return prop('flowerbox_0')
    case 'fence': return prop('fence_port')
    case 'board': return prop('notice_board')
    default: return undefined
  }
}

/** 潮汐港需要以 Y 軸景深獨立浮層呈現的椰樹、海鮮市集篷、海神噴泉與港門 */
export const TIDEHAVEN_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  tree:     { wScale: 1.42, hScale: 1.56, footDrop: 0.10 },
  fountain: { wScale: 1.55, hScale: 1.55, footDrop: 0.12 },
  stall:    { wScale: 1.25, hScale: 1.22, footDrop: 0.08 },
  cart:     { wScale: 1.26, hScale: 1.14, footDrop: 0.06 },
  board:    { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
}

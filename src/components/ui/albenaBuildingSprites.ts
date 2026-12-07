// 阿爾貝納（albena/gate, market, river）專屬文藝復興階梯山城建築、拱券擋土牆、立體石階與景觀道具對映表
// 全部 96 棟三層階梯山城建築（含風誓塔、黃金骰子賭場、聯邦釀酒交易所、河畔畫室與 3 棟全建模待售雅宅）均已完成像素對齊與門錨標定。

import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/albena/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/albena/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/albena/tiles/${name}.webp`

const ALBENA_OUTDOOR_KEYS = new Set([
  'albena/gate',
  'albena/market',
  'albena/river',
])

export function isAlbenaOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && ALBENA_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  plaza: [terrain('plaza_0'), terrain('plaza_1'), terrain('plaza_2')],
  alley: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  cobble: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  grass: [terrain('grass_0'), terrain('grass_1'), terrain('grass_2')],
  water: [terrain('water_0'), terrain('water_1')],
  carpet: [terrain('carpet_0')],
  rampart: [terrain('terrace_wall_0'), terrain('terrace_wall_1')],
  battlement: [terrain('terrace_pillar')],
  bridge: [terrain('stairs_ns')],
}

export type AlbenaBridgeMode = 'stairs_l' | 'stairs_r' | 'stairs_s' | 'bridge_l' | 'bridge_r'

/** 阿爾貝納專屬地磚（暖蜜石灰岩大道、七議席花磚廣場、紫藤拱券擋土牆、觀景石墩、立體 7 級上坡石階與河畔暖金石拱橋） */
export function albenaTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  bridgeMode?: AlbenaBridgeMode,
): string | undefined {
  if (kind === 'bridge') {
    if (bridgeMode === 'bridge_l') return terrain('bridge_ns_l')
    if (bridgeMode === 'bridge_r') return terrain('bridge_ns_r')
    if (bridgeMode === 'stairs_l') return terrain('stairs_ns_l')
    if (bridgeMode === 'stairs_r') return terrain('stairs_ns_r')
    return terrain('stairs_ns')
  }
  if (kind === 'rampart') {
    return x % 2 === 0 ? terrain('terrace_wall_0') : terrain('terrace_wall_1')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 37 + y * 17 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 阿爾貝納三大階梯城區全部 96 棟建築 → 像素建築精靈 */
export const ALBENA_BUILDING_SPRITES: Record<string, string> = {
  // --- albena/gate ---
  b_gate_g: bldg('bldg_al_guild'),
  b_gate_house_0: bldg('bldg_al_lot_house'),
  b_gate_d: bldg('bldg_al_tailor'),
  b_gate_manor: bldg('bldg_al_villa_patina'),
  b_gate_f: bldg('bldg_al_smithy'),
  b_gate_i: bldg('bldg_al_inn'),
  b_gate_t: bldg('bldg_al_tavern'),
  b_gate_x: bldg('bldg_al_carver'),
  b_gate_house_1: bldg('bldg_al_villa_terra'),
  b_gate_house_2: bldg('bldg_al_row_patina_2'),
  b_gate_house_3: bldg('bldg_al_row_terra_2'),
  b_gate_house_4: bldg('bldg_al_house_winery'),
  b_gate_house_5: bldg('bldg_al_house_cobalt'),
  b_gate_house_6: bldg('bldg_al_row_patina_1'),
  b_gate_house_7: bldg('bldg_al_row_terra_1'),
  b_gate_house_8: bldg('bldg_al_row_cobalt_1'),
  b_gate_house_9: bldg('bldg_al_row_amber_1'),
  b_gate_house_10: bldg('bldg_al_row_patina_2'),
  b_gate_house_11: bldg('bldg_al_row_terra_2'),
  b_gate_house_12: bldg('bldg_al_house_winery'),
  b_gate_house_13: bldg('bldg_al_house_patina'),
  b_gate_house_14: bldg('bldg_al_house_terra'),
  b_gate_house_15: bldg('bldg_al_row_terra_1'),
  b_gate_house_16: bldg('bldg_al_row_amber_1'),
  b_gate_house_17: bldg('bldg_al_house_terra'),
  b_gate_house_18: bldg('bldg_al_row_patina_1'),
  b_gate_house_19: bldg('bldg_al_row_cobalt_1'),
  b_gate_house_20: bldg('bldg_al_row_terra_1'),
  b_gate_house_21: bldg('bldg_al_row_amber_1'),
  b_gate_house_22: bldg('bldg_al_row_terra_1'),
  b_gate_house_23: bldg('bldg_al_row_amber_1'),
  b_gate_house_24: bldg('bldg_al_house_terra'),
  b_gate_house_25: bldg('bldg_al_row_patina_1'),
  b_gate_house_26: bldg('bldg_al_row_cobalt_1'),
  b_gate_house_27: bldg('bldg_al_house_patina'),
  b_gate_house_28: bldg('bldg_al_house_winery'),
  b_gate_house_29: bldg('bldg_al_row_terra_1'),
  b_gate_house_30: bldg('bldg_al_row_amber_1'),
  // --- albena/market ---
  b_market_dice: bldg('bldg_golden_dice'),
  b_market_s: bldg('bldg_al_shop'),
  b_market_winery: bldg('bldg_winery_exchange'),
  b_market_a: bldg('bldg_al_brothel'),
  b_market_m: bldg('bldg_al_magic'),
  b_market_j: bldg('bldg_al_jeweler'),
  b_market_house_0: bldg('bldg_al_lot_house'),
  b_market_e: bldg('bldg_al_informant'),
  b_market_k: bldg('bldg_al_tattoo'),
  b_market_house_1: bldg('bldg_al_row_patina_2'),
  b_market_house_2: bldg('bldg_al_row_terra_2'),
  b_market_house_3: bldg('bldg_al_house_winery'),
  b_market_house_4: bldg('bldg_al_row_patina_1'),
  b_market_house_5: bldg('bldg_al_row_terra_1'),
  b_market_house_6: bldg('bldg_al_villa_patina'),
  b_market_house_7: bldg('bldg_al_villa_terra'),
  b_market_house_8: bldg('bldg_al_row_patina_1'),
  b_market_house_9: bldg('bldg_al_row_terra_1'),
  b_market_house_10: bldg('bldg_al_row_cobalt_1'),
  b_market_house_11: bldg('bldg_al_row_amber_1'),
  b_market_house_12: bldg('bldg_al_row_patina_1'),
  b_market_house_13: bldg('bldg_al_row_cobalt_1'),
  b_market_house_14: bldg('bldg_al_house_patina'),
  b_market_house_15: bldg('bldg_al_row_patina_1'),
  b_market_house_16: bldg('bldg_al_row_cobalt_1'),
  b_market_house_17: bldg('bldg_al_house_patina'),
  b_market_house_18: bldg('bldg_al_row_patina_1'),
  b_market_house_19: bldg('bldg_al_row_cobalt_1'),
  b_market_house_20: bldg('bldg_al_row_patina_1'),
  b_market_house_21: bldg('bldg_al_row_patina_1'),
  b_market_house_22: bldg('bldg_al_row_cobalt_1'),
  b_market_house_23: bldg('bldg_al_row_cobalt_1'),
  b_market_house_24: bldg('bldg_al_row_patina_1'),
  b_market_house_25: bldg('bldg_al_row_cobalt_1'),
  b_market_house_26: bldg('bldg_al_row_patina_1'),
  b_market_house_27: bldg('bldg_al_row_patina_1'),
  // --- albena/river ---
  b_river_windoath: bldg('bldg_windoath_tower'),
  b_river_c: bldg('bldg_al_temple'),
  b_river_house_0: bldg('bldg_al_lot_house'),
  b_river_atelier: bldg('bldg_atelier'),
  b_river_house_1: bldg('bldg_al_villa_patina'),
  b_river_house_2: bldg('bldg_al_villa_terra'),
  b_river_house_3: bldg('bldg_al_row_patina_2'),
  b_river_house_4: bldg('bldg_al_row_terra_2'),
  b_river_house_5: bldg('bldg_al_house_patina'),
  b_river_house_6: bldg('bldg_al_house_winery'),
  b_river_house_9: bldg('bldg_al_house_terra'),
  b_river_house_10: bldg('bldg_al_house_cobalt'),
  b_river_house_11: bldg('bldg_al_row_amber_1'),
  b_river_house_12: bldg('bldg_al_row_terra_1'),
  b_river_house_13: bldg('bldg_al_row_amber_1'),
  b_river_house_14: bldg('bldg_al_row_terra_1'),
  b_river_house_15: bldg('bldg_al_row_amber_1'),
  b_river_house_16: bldg('bldg_al_row_terra_1'),
  b_river_house_17: bldg('bldg_al_row_amber_1'),
  b_river_house_18: bldg('bldg_al_row_terra_1'),
  b_river_house_19: bldg('bldg_al_row_amber_1'),
  b_river_house_20: bldg('bldg_al_row_terra_1'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const ALBENA_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('bldg_windoath_tower')]: anchor(0.5, 0.96, 240, 505),
  [bldg('bldg_golden_dice')]: anchor(0.5, 0.95, 279, 480),
  [bldg('bldg_atelier')]: anchor(0.5, 0.93, 380, 414),
  [bldg('bldg_winery_exchange')]: anchor(0.49, 0.95, 380, 400),
  [bldg('bldg_al_guild')]: anchor(0.5154, 0.9356, 357, 233),
  [bldg('bldg_al_inn')]: anchor(0.5081, 0.9356, 309, 233),
  [bldg('bldg_al_tavern')]: anchor(0.5148, 0.9074, 305, 162),
  [bldg('bldg_al_smithy')]: anchor(0.4898, 0.9074, 245, 162),
  [bldg('bldg_al_tailor')]: anchor(0.4977, 0.9074, 217, 162),
  [bldg('bldg_al_carver')]: anchor(0.524, 0.9074, 229, 162),
  [bldg('bldg_al_shop')]: anchor(0.4919, 0.9356, 309, 233),
  [bldg('bldg_al_brothel')]: anchor(0.4982, 0.9356, 281, 233),
  [bldg('bldg_al_magic')]: anchor(0.4977, 0.9356, 217, 233),
  [bldg('bldg_al_jeweler')]: anchor(0.4977, 0.9356, 217, 233),
  [bldg('bldg_al_tattoo')]: anchor(0.4977, 0.9074, 217, 162),
  [bldg('bldg_al_informant')]: anchor(0.5342, 0.9074, 234, 162),
  [bldg('bldg_al_temple')]: anchor(0.5, 0.9356, 380, 233),
  [bldg('bldg_al_row_patina_1')]: anchor(0.4967, 0.9074, 153, 162),
  [bldg('bldg_al_row_terra_1')]: anchor(0.4967, 0.9074, 153, 162),
  [bldg('bldg_al_row_cobalt_1')]: anchor(0.4967, 0.9074, 153, 162),
  [bldg('bldg_al_row_amber_1')]: anchor(0.4967, 0.9074, 153, 162),
  [bldg('bldg_al_row_patina_2')]: anchor(0.4967, 0.9356, 153, 233),
  [bldg('bldg_al_row_terra_2')]: anchor(0.4967, 0.9356, 153, 233),
  [bldg('bldg_al_house_patina')]: anchor(0.4977, 0.9074, 217, 162),
  [bldg('bldg_al_house_terra')]: anchor(0.4977, 0.9074, 217, 162),
  [bldg('bldg_al_house_winery')]: anchor(0.5187, 0.9356, 241, 233),
  [bldg('bldg_al_house_cobalt')]: anchor(0.4977, 0.9356, 217, 233),
  [bldg('bldg_al_villa_patina')]: anchor(0.5, 0.9356, 316, 233),
  [bldg('bldg_al_villa_terra')]: anchor(0.5, 0.9356, 316, 233),
  [bldg('bldg_al_lot_house')]: anchor(0.4977, 0.9356, 217, 233),
}

export function albenaSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = ALBENA_BUILDING_SPRITES[id]
  return sprite ? ALBENA_DOOR_ANCHORS[sprite] : undefined
}

const ALBENA_TREE_POOL = [prop('cypress_0'), prop('cypress_1'), prop('tree_olive')]
const ALBENA_BUSH_POOL = [prop('vine_trellis'), prop('vine_trellis'), prop('bush_wisteria')]
const ALBENA_TENT_POOL = [prop('stall_tent_0'), prop('stall_tent_1')]
const ALBENA_PLANT_POOL = [prop('flowerbox_0'), prop('flowerbox_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(x * 53 + y * 29) % pool.length
  return pool[idx]!
}

/** 阿爾貝納地中海柏樹、山腰葡萄藤架、自由集市雙色遮陽篷與山城景觀道具解析 */
export function albenaPropSpriteUrl(kind: string, x: number, y: number): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(ALBENA_TREE_POOL, x, y)
    case 'bush': return pickHash(ALBENA_BUSH_POOL, x, y)
    case 'stall': return ALBENA_TENT_POOL[Math.abs(Math.floor(x / 2) + y) % 2]
    case 'fountain': return prop('fountain_albena')
    case 'gate': return prop('city_gate_albena')
    case 'cart': return prop('cart_wine')
    case 'barrel': return prop('barrel_wine')
    case 'crate': return prop('crate_trade')
    case 'plant': return pickHash(ALBENA_PLANT_POOL, x, y)
    case 'fence': return prop('fence_stone')
    case 'board': return prop('notice_board')
    default: return undefined
  }
}

/** 阿爾貝納需要以 Y 軸景深獨立浮層呈現的大型柏樹、自由集市遮陽篷、暖金城門與噴泉 */
export const ALBENA_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  tree:     { wScale: 1.15, hScale: 1.75, footDrop: 0.10 },
  fountain: { wScale: 1.55, hScale: 1.55, footDrop: 0.12 },
  stall:    { wScale: 1.28, hScale: 1.24, footDrop: 0.08 },
  cart:     { wScale: 1.26, hScale: 1.14, footDrop: 0.06 },
  board:    { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
  gate:     { wScale: 2.80, hScale: 2.65, footDrop: 0.18 },
}

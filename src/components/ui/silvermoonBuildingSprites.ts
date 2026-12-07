// 銀月城（silvermoon/gate, market, noble, palace）專屬精靈林冠建築、地磚與自然景觀道具對映表
// 全部 101 棟非矩形林冠與斜道階梯排布建築（含全設施、王殿偏殿、4 棟完整建模待售住宅／樹冠貴族莊園）均源自 public/sprites/modular/elf/。

import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/silvermoon/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/silvermoon/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/silvermoon/tiles/${name}.webp`

const SILVERMOON_OUTDOOR_KEYS = new Set([
  'silvermoon/gate',
  'silvermoon/market',
  'silvermoon/noble',
  'silvermoon/palace',
])

export function isSilvermoonOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && SILVERMOON_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  plaza: [terrain('plaza_0'), terrain('plaza_1'), terrain('plaza_2')],
  alley: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  cobble: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  grass: [terrain('grass_0'), terrain('grass_1'), terrain('grass_2'), terrain('grass_3')],
  dirt: [terrain('soil_0')],
  water: [terrain('water_0'), terrain('water_1')],
  carpet: [terrain('carpet_0')],
  bridge: [terrain('bridge_ns_l')],
}

export type SilvermoonBridgeSide = 'left' | 'right' | 'top' | 'bottom'

/** 銀月城專屬精靈地磚（象牙金邊石道、葉紋廣場、苔蘚步石、野花草坪、發光月泉水、翡翠金紋長毯、雙向無縫精靈木橋） */
export function silvermoonTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  bridgeSide?: SilvermoonBridgeSide,
): string | undefined {
  if (kind === 'bridge') {
    if (bridgeSide === 'left') return terrain('bridge_ns_l')
    if (bridgeSide === 'right') return terrain('bridge_ns_r')
    if (bridgeSide === 'top') return terrain('bridge_ew_t')
    if (bridgeSide === 'bottom') return terrain('bridge_ew_b')
    return terrain('bridge_ns_l')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 37 + y * 17 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 銀月城四大城區全部 101 棟精靈建築 → 模組化精靈建築精靈圖 */
export const SILVERMOON_BUILDING_SPRITES: Record<string, string> = {
  // --- silvermoon/gate ---
  b_gate_g: bldg('bldg_elf_guild'),
  b_gate_manor: bldg('bldg_elf_villa_em'),
  b_gate_house_0: bldg('bldg_elf_cottage_lot'),
  b_gate_s: bldg('bldg_elf_shop'),
  b_gate_f: bldg('bldg_elf_bowyer'),
  b_gate_i: bldg('bldg_elf_inn'),
  b_gate_t: bldg('bldg_elf_tavern'),
  b_gate_d: bldg('bldg_elf_tailor'),
  b_gate_stable: bldg('bldg_elf_stable'),
  b_gate_house_1: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_5: bldg('bldg_elf_house_au_sm'),
  b_gate_house_6: bldg('bldg_elf_house_em_sm'),
  b_gate_house_10: bldg('bldg_elf_house_em_sm'),
  b_gate_house_11: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_12: bldg('bldg_elf_house_au_sm'),
  b_gate_house_14: bldg('bldg_elf_house_em_sm'),
  b_gate_house_15: bldg('bldg_elf_house_au_md'),
  b_gate_house_16: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_17: bldg('bldg_elf_house_au_sm'),
  b_gate_house_18: bldg('bldg_elf_house_mo_md'),
  b_gate_house_19: bldg('bldg_elf_house_au_sm'),
  b_gate_house_20: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_21: bldg('bldg_elf_house_au_sm'),
  b_gate_house_22: bldg('bldg_elf_house_mo_md'),
  b_gate_house_23: bldg('bldg_elf_house_au_sm'),
  b_gate_house_24: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_25: bldg('bldg_elf_house_au_sm'),
  b_gate_house_26: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_27: bldg('bldg_elf_house_au_sm'),
  b_gate_house_28: bldg('bldg_elf_house_mo_sm'),
  b_gate_house_29: bldg('bldg_elf_house_au_sm'),
  b_gate_house_30: bldg('bldg_elf_house_mo_md'),
  // --- silvermoon/market ---
  b_market_c: bldg('bldg_elf_temple'),
  b_market_a: bldg('bldg_elf_brothel'),
  b_market_m: bldg('bldg_elf_magic'),
  b_market_j: bldg('bldg_elf_jeweler'),
  b_market_e: bldg('bldg_elf_informant'),
  b_market_house_0: bldg('bldg_elf_cottage_lot'),
  b_market_house_3: bldg('bldg_elf_house_em_sm'),
  b_market_house_4: bldg('bldg_elf_house_au_sm'),
  b_market_house_5: bldg('bldg_elf_house_au_md'),
  b_market_house_6: bldg('bldg_elf_house_mo_md'),
  b_market_house_7: bldg('bldg_elf_house_wi_sm'),
  b_market_house_8: bldg('bldg_elf_house_em_sm'),
  b_market_house_9: bldg('bldg_elf_house_mo_sm'),
  b_market_house_10: bldg('bldg_elf_house_au_sm'),
  b_market_house_11: bldg('bldg_elf_house_mo_md'),
  b_market_house_12: bldg('bldg_elf_house_au_md'),
  b_market_house_13: bldg('bldg_elf_house_mo_sm'),
  b_market_house_14: bldg('bldg_elf_house_au_sm'),
  b_market_house_15: bldg('bldg_elf_house_mo_md'),
  b_market_house_16: bldg('bldg_elf_house_au_sm'),
  b_market_house_17: bldg('bldg_elf_house_mo_sm'),
  b_market_house_18: bldg('bldg_elf_house_au_sm'),
  b_market_house_19: bldg('bldg_elf_house_mo_sm'),
  b_market_house_20: bldg('bldg_elf_house_au_sm'),
  b_market_house_21: bldg('bldg_elf_house_mo_sm'),
  b_market_house_22: bldg('bldg_elf_house_au_sm'),
  b_market_house_23: bldg('bldg_elf_house_mo_sm'),
  b_market_house_24: bldg('bldg_elf_house_au_sm'),
  b_market_house_25: bldg('bldg_elf_house_mo_sm'),
  b_market_house_26: bldg('bldg_elf_house_au_sm'),
  // --- silvermoon/noble ---
  b_noble_c: bldg('bldg_elf_temple'),
  b_noble_k: bldg('bldg_elf_tattoo'),
  b_noble_x: bldg('bldg_elf_carver'),
  b_noble_house_0: bldg('bldg_elf_villa_mo'),
  b_noble_house_1: bldg('bldg_elf_villa_wi'),
  b_noble_house_2: bldg('bldg_elf_villa_em'),
  b_noble_house_3: bldg('bldg_elf_villa_mo'),
  b_noble_house_4: bldg('bldg_elf_villa_wi'),
  b_noble_house_5: bldg('bldg_elf_villa_em'),
  b_noble_house_8: bldg('bldg_elf_house_em_md'),
  b_noble_house_9: bldg('bldg_elf_house_au_md'),
  b_noble_house_10: bldg('bldg_elf_house_mo_sm'),
  b_noble_house_12: bldg('bldg_elf_house_em_sm'),
  b_noble_house_13: bldg('bldg_elf_house_au_sm'),
  b_noble_house_14: bldg('bldg_elf_house_au_sm'),
  b_noble_house_15: bldg('bldg_elf_house_wi_sm'),
  b_noble_house_16: bldg('bldg_elf_house_mo_sm'),
  b_noble_house_17: bldg('bldg_elf_house_au_sm'),
  b_noble_house_18: bldg('bldg_elf_house_wi_sm'),
  b_noble_house_19: bldg('bldg_elf_house_mo_sm'),
  b_noble_house_20: bldg('bldg_elf_house_au_sm'),
  b_noble_house_21: bldg('bldg_elf_house_wi_sm'),
  b_noble_house_22: bldg('bldg_elf_house_mo_sm'),
  b_noble_house_23: bldg('bldg_elf_house_au_sm'),
  b_noble_house_24: bldg('bldg_elf_house_wi_sm'),
  b_noble_house_25: bldg('bldg_elf_house_mo_md'),
  b_noble_house_26: bldg('bldg_elf_house_au_sm'),
  b_noble_house_27: bldg('bldg_elf_house_wi_sm'),
  // --- silvermoon/palace ---
  b_palace_main: bldg('bldg_elf_palace_main'),
  b_palace_wing_0: bldg('bldg_elf_palace_wing'),
  b_palace_wing_1: bldg('bldg_elf_palace_wing'),
  b_palace_house_0: bldg('bldg_elf_villa_wi'),
  b_palace_house_1: bldg('bldg_elf_villa_mo'),
  b_palace_house_2: bldg('bldg_elf_house_em_md'),
  b_palace_house_3: bldg('bldg_elf_house_wi_md'),
  b_palace_house_4: bldg('bldg_elf_house_mo_sm'),
  b_palace_house_5: bldg('bldg_elf_house_wi_sm'),
  b_palace_house_10: bldg('bldg_elf_house_em_sm'),
  b_palace_house_11: bldg('bldg_elf_house_mo_sm'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const SILVERMOON_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('bldg_elf_guild')]: anchor(0.495, 0.96, 470, 212),
  [bldg('bldg_elf_inn')]: anchor(0.505, 0.96, 474, 218),
  [bldg('bldg_elf_shop')]: anchor(0.5, 0.96, 470, 218),
  [bldg('bldg_elf_brothel')]: anchor(0.498, 0.96, 461, 226),
  [bldg('bldg_elf_temple')]: anchor(0.498, 0.96, 452, 244),
  [bldg('bldg_elf_stable')]: anchor(0.5, 0.96, 462, 206),
  [bldg('bldg_elf_tavern')]: anchor(0.4887, 0.9118, 311, 170),
  [bldg('bldg_elf_bowyer')]: anchor(0.4814, 0.9118, 295, 170),
  [bldg('bldg_elf_tailor')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_magic')]: anchor(0.4934, 0.9409, 304, 254),
  [bldg('bldg_elf_jeweler')]: anchor(0.5041, 0.9118, 246, 170),
  [bldg('bldg_elf_informant')]: anchor(0.5127, 0.9118, 236, 170),
  [bldg('bldg_elf_tattoo')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_carver')]: anchor(0.5063, 0.9409, 239, 254),
  [bldg('bldg_elf_palace_main')]: anchor(0.4976, 0.9409, 410, 254),
  [bldg('bldg_elf_palace_wing')]: anchor(0.4982, 0.9409, 281, 254),
  [bldg('bldg_elf_house_em_sm')]: anchor(0.4967, 0.9118, 153, 170),
  [bldg('bldg_elf_house_mo_sm')]: anchor(0.4967, 0.9118, 153, 170),
  [bldg('bldg_elf_house_wi_sm')]: anchor(0.4967, 0.9118, 153, 170),
  [bldg('bldg_elf_house_au_sm')]: anchor(0.4967, 0.9118, 153, 170),
  [bldg('bldg_elf_house_em_md')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_house_mo_md')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_house_wi_md')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_house_au_md')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_cottage_lot')]: anchor(0.4977, 0.9118, 217, 170),
  [bldg('bldg_elf_villa_em')]: anchor(0.4982, 0.9409, 281, 254),
  [bldg('bldg_elf_villa_mo')]: anchor(0.4982, 0.9409, 281, 254),
  [bldg('bldg_elf_villa_wi')]: anchor(0.4982, 0.9409, 281, 254),
}

export function silvermoonSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = SILVERMOON_BUILDING_SPRITES[id]
  return sprite ? SILVERMOON_DOOR_ANCHORS[sprite] : undefined
}

const ELF_TREE_POOL = [
  prop('tree_emerald_0'),
  prop('tree_emerald_1'),
  prop('tree_wisteria'),
  prop('tree_moon_pine'),
]
const ELF_BUSH_POOL = [
  prop('bush_flower'),
  prop('bush_flower'),
  prop('bush_flower'),
  prop('bush_flower'),
  prop('mushroom_glow'),
]
const ELF_PLANT_POOL = [prop('flowerbox_0'), prop('flowerbox_1'), prop('planter_elf')]
const ELF_FENCE_POOL = [prop('fence_vine_0'), prop('fence_vine_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(x * 53 + y * 29) % pool.length
  return pool[idx]!
}

/** 銀月城精靈自然古樹、紫藤花樹、月輝之母聖樹、花藤拱門與路邊精靈道具精靈解析 */
export function silvermoonPropSpriteUrl(kind: string, x: number, y: number, areaKey?: string): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(ELF_TREE_POOL, x, y)
    case 'bush': return pickHash(ELF_BUSH_POOL, x, y)
    case 'fountain': return areaKey === 'silvermoon/noble' ? prop('mother_tree') : prop('fountain_moon')
    case 'gate': return prop('archway_vine')
    case 'stall': return prop('stall_elf')
    case 'crate': return prop('crate_elf')
    case 'barrel': return prop('barrel_elf')
    case 'plant': return pickHash(ELF_PLANT_POOL, x, y)
    case 'fence': return pickHash(ELF_FENCE_POOL, x, y)
    case 'board': return prop('notice_board')
    default: return undefined
  }
}

/** 銀月城需要以 Y 軸景深獨立浮層呈現的大型林冠古樹、花藤拱門、月泉與精靈攤位 */
export const SILVERMOON_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  tree:     { wScale: 1.48, hScale: 1.56, footDrop: 0.10 },
  fountain: { wScale: 1.65, hScale: 1.65, footDrop: 0.14 },
  stall:    { wScale: 1.22, hScale: 1.18, footDrop: 0.08 },
  board:    { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
  gate:     { wScale: 2.85, hScale: 2.10, footDrop: 0.18 },
}

// 珊瑚灣鎮（coral_bay/docks, town）南岸翡翠珊瑚淺海、金白沙灘、海靈祠、採珠帆船與彩布珍珠市集精靈對映表
import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/coral_bay/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/coral_bay/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/coral_bay/tiles/${name}.webp`

const CORAL_BAY_OUTDOOR_KEYS = new Set([
  'coral_bay/docks',
  'coral_bay/town',
])

export function isCoralBayOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && CORAL_BAY_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1')],
  castle_floor: [terrain('stone_0'), terrain('stone_1')],
  plaza: [terrain('plaza_0'), terrain('plaza_1')],
  alley: [terrain('alley_0'), terrain('alley_1')],
  cobble: [terrain('alley_0'), terrain('alley_1')],
  grass: [terrain('grass_0'), terrain('grass_1')],
  sand: [terrain('sand_0'), terrain('sand_1')],
  water: [terrain('water_0'), terrain('water_1'), terrain('water_2')],
  bridge: [terrain('pier_ns')],
}

export type CoralBayPierSide = 'ns_l' | 'ns_r' | 'ew_t' | 'ew_b' | 'mid' | 'ns'

export function coralBayTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  pierSide?: CoralBayPierSide,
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

export const CORAL_BAY_BUILDING_SPRITES: Record<string, string> = {
  // --- docks ---
  b_ship_cb_0: bldg('ship_cb_sloop_r'),
  b_ship_cb_1: bldg('ship_cb_sloop_l'),
  b_ship_cb_2: bldg('ship_cb_sloop_r'),
  b_ship_cb_3: bldg('ship_cb_rowboat_r'),
  b_ship_cb_4: bldg('ship_cb_rowboat_l'),
  b_ship_cb_5: bldg('ship_cb_rowboat_r'),
  b_docks_g: bldg('bldg_cb_guild'),
  b_docks_s: bldg('bldg_cb_shop'),
  b_docks_t: bldg('bldg_cb_tavern'),
  b_docks_i: bldg('bldg_cb_inn'),
  b_docks_f: bldg('bldg_cb_smithy'),
  b_docks_d: bldg('bldg_cb_tailor'),
  b_docks_manor: bldg('bldg_cb_manor'),
  b_docks_house_0: bldg('bldg_cb_lot_house'),
  b_docks_house_1: bldg('bldg_cb_house_turq_2'),
  b_docks_house_2: bldg('bldg_cb_house_pink_3'),
  b_docks_house_3: bldg('bldg_cb_house_pink_2'),
  b_docks_house_4: bldg('bldg_cb_house_gold_2'),
  b_docks_house_5: bldg('bldg_cb_house_pink_2'),
  b_docks_house_6: bldg('bldg_cb_house_turq_2'),
  b_docks_house_7: bldg('bldg_cb_house_pink_3'),
  b_docks_house_8: bldg('bldg_cb_house_pink_2'),
  b_docks_house_9: bldg('bldg_cb_house_gold_2'),
  b_docks_house_10: bldg('bldg_cb_house_pink_2'),
  // --- town ---
  b_ship_cbt_0: bldg('ship_cb_rowboat_r'),
  b_ship_cbt_1: bldg('ship_cb_rowboat_l'),
  b_town_c: bldg('bldg_cb_shrine'),
  b_town_a: bldg('bldg_cb_brothel'),
  b_town_e: bldg('bldg_cb_informant'),
  b_town_house_0: bldg('bldg_cb_lot_house'),
  b_town_house_1: bldg('bldg_cb_house_turq_2'),
  b_town_house_2: bldg('bldg_cb_house_pink_2'),
  b_town_house_3: bldg('bldg_cb_house_pink_2'),
  b_town_house_4: bldg('bldg_cb_house_gold_2'),
  b_town_house_5: bldg('bldg_cb_house_pink_2'),
  b_town_house_6: bldg('bldg_cb_house_turq_2'),
  b_town_house_7: bldg('bldg_cb_house_pink_3'),
  b_town_house_8: bldg('bldg_cb_house_pink_2'),
  b_town_house_9: bldg('bldg_cb_house_gold_2'),
  b_town_house_10: bldg('bldg_cb_house_turq_3'),
  b_town_house_11: bldg('bldg_cb_house_turq_2'),
  b_town_house_12: bldg('bldg_cb_house_pink_3'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const CORAL_BAY_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('bldg_cb_shrine')]: anchor(0.5, 0.94, 380, 372),
  [bldg('ship_cb_rowboat_r')]: anchor(0.5, 0.85, 146, 77),
  [bldg('ship_cb_rowboat_l')]: anchor(0.5, 0.85, 146, 77),
  [bldg('ship_cb_sloop_r')]: anchor(0.5, 0.88, 340, 319),
  [bldg('ship_cb_sloop_l')]: anchor(0.5, 0.88, 340, 319),
  [bldg('bldg_cb_tavern')]: anchor(0.5166, 0.9136, 302, 162),
  [bldg('bldg_cb_inn')]: anchor(0.4817, 0.9383, 301, 227),
  [bldg('bldg_cb_guild')]: anchor(0.5156, 0.9383, 289, 227),
  [bldg('bldg_cb_shop')]: anchor(0.5065, 0.9136, 231, 162),
  [bldg('bldg_cb_smithy')]: anchor(0.4855, 0.9136, 241, 162),
  [bldg('bldg_cb_tailor')]: anchor(0.4978, 0.9136, 227, 162),
  [bldg('bldg_cb_brothel')]: anchor(0.4983, 0.9383, 291, 227),
  [bldg('bldg_cb_informant')]: anchor(0.5124, 0.9136, 242, 162),
  [bldg('bldg_cb_house_pink_2')]: anchor(0.5159, 0.9136, 157, 162),
  [bldg('bldg_cb_house_turq_2')]: anchor(0.4744, 0.9136, 156, 162),
  [bldg('bldg_cb_house_gold_2')]: anchor(0.4933, 0.9136, 150, 162),
  [bldg('bldg_cb_house_pink_3')]: anchor(0.5136, 0.9136, 220, 162),
  [bldg('bldg_cb_house_turq_3')]: anchor(0.4609, 0.9136, 230, 162),
  [bldg('bldg_cb_manor')]: anchor(0.4983, 0.9383, 291, 227),
  [bldg('bldg_cb_lot_house')]: anchor(0.5136, 0.9383, 220, 227),
}

export function coralBaySpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = CORAL_BAY_BUILDING_SPRITES[id]
  return sprite ? CORAL_BAY_DOOR_ANCHORS[sprite] : undefined
}

const CB_TREE_POOL = [prop('palm_0'), prop('palm_1')]
const CB_CORAL_POOL = [prop('coral_bush_0'), prop('coral_bush_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(x * 53 + y * 29) % pool.length
  return pool[idx]!
}

/** 珊瑚灣鎮熱帶椰林、彩布珍珠海螺水果攤、粉藍珊瑚叢與貝殼噴泉精靈解析 */
export function coralBayPropSpriteUrl(kind: string, x: number, y: number): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(CB_TREE_POOL, x, y)
    case 'bush': return pickHash(CB_CORAL_POOL, x, y)
    case 'stall': return prop('pearl_stall')
    case 'fountain': return prop('fountain_coral')
    case 'well': return prop('fountain_coral')
    case 'barrel': return prop('barrel_coral')
    case 'crate': return prop('crate_pearl')
    case 'board': return prop('board_coral')
    default: return undefined
  }
}

export const CORAL_BAY_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  tree: { wScale: 1.44, hScale: 1.58, footDrop: 0.10 },
  fountain: { wScale: 1.48, hScale: 1.48, footDrop: 0.10 },
  stall: { wScale: 1.38, hScale: 1.34, footDrop: 0.10 },
  board: { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
}

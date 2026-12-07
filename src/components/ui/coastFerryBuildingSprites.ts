// 沿海渡口（coast_ferry/ferry, village）溫帶迷霧漁港、孤礁老燈塔、焦油舊木棧橋、漁船與晾網魚市精靈對映表
import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/coast_ferry/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/coast_ferry/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/coast_ferry/tiles/${name}.webp`

const COAST_FERRY_OUTDOOR_KEYS = new Set([
  'coast_ferry/ferry',
  'coast_ferry/village',
])

export function isCoastFerryOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && COAST_FERRY_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  plaza: [terrain('plaza_0')],
  alley: [terrain('alley_0'), terrain('alley_1')],
  cobble: [terrain('alley_0'), terrain('alley_1')],
  grass: [terrain('grass_0'), terrain('grass_1')],
  sand: [terrain('sand_0')],
  water: [terrain('water_0'), terrain('water_1'), terrain('water_2')],
  rampart: [terrain('seawall_0')],
  battlement: [terrain('seawall_0')],
  bridge: [terrain('pier_ns')],
}

export type CoastFerryPierSide = 'ns_l' | 'ns_r' | 'ew_t' | 'ew_b' | 'mid' | 'ns'

export function coastFerryTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  pierSide?: CoastFerryPierSide,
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

export const COAST_FERRY_BUILDING_SPRITES: Record<string, string> = {
  // --- ferry ---
  b_ship_cf_0: bldg('ship_cf_ferry_boat'),
  b_ship_cf_1: bldg('ship_cf_sloop_l'),
  b_ship_cf_2: bldg('ship_cf_sloop_r'),
  b_ship_cf_3: bldg('ship_cf_rowboat_r'),
  b_ship_cf_4: bldg('ship_cf_rowboat_l'),
  b_ferry_lighthouse: bldg('bldg_cf_lighthouse'),
  b_ferry_g: bldg('bldg_cf_guild'),
  b_ferry_i: bldg('bldg_cf_inn'),
  b_ferry_t: bldg('bldg_cf_tavern'),
  b_ferry_s: bldg('bldg_cf_shop'),
  b_ferry_f: bldg('bldg_cf_smithy'),
  b_ferry_d: bldg('bldg_cf_tailor'),
  b_ferry_k: bldg('bldg_cf_tattoo'),
  b_ferry_house_0: bldg('bldg_cf_lot_house'),
  b_ferry_house_1: bldg('bldg_cf_house_slate_2'),
  b_ferry_house_2: bldg('bldg_cf_house_moss_2'),
  b_ferry_house_3: bldg('bldg_cf_house_moss_2'),
  b_ferry_house_4: bldg('bldg_cf_house_rust_2'),
  b_ferry_house_5: bldg('bldg_cf_house_slate_3'),
  b_ferry_house_6: bldg('bldg_cf_house_slate_2'),
  b_ferry_house_7: bldg('bldg_cf_house_moss_3'),
  b_ferry_house_8: bldg('bldg_cf_house_moss_2'),
  b_ferry_house_9: bldg('bldg_cf_house_rust_2'),
  // --- village ---
  b_ship_cfv_0: bldg('ship_cf_sloop_l'),
  b_ship_cfv_1: bldg('ship_cf_rowboat_r'),
  b_ship_cfv_2: bldg('ship_cf_rowboat_l'),
  b_village_c: bldg('bldg_cf_chapel'),
  b_village_a: bldg('bldg_cf_brothel'),
  b_village_e: bldg('bldg_cf_informant'),
  b_village_manor: bldg('bldg_cf_house_moss_3'),
  b_village_house_0: bldg('bldg_cf_lot_house'),
  b_village_house_1: bldg('bldg_cf_house_slate_2'),
  b_village_house_2: bldg('bldg_cf_house_moss_2'),
  b_village_house_3: bldg('bldg_cf_house_slate_2'),
  b_village_house_4: bldg('bldg_cf_house_moss_3'),
  b_village_house_5: bldg('bldg_cf_house_slate_2'),
  b_village_house_6: bldg('bldg_cf_house_moss_2'),
  b_village_house_7: bldg('bldg_cf_house_slate_2'),
  b_village_house_8: bldg('bldg_cf_house_moss_2'),
  b_village_house_9: bldg('bldg_cf_house_slate_2'),
  b_village_house_10: bldg('bldg_cf_house_moss_2'),
  b_village_house_11: bldg('bldg_cf_house_slate_2'),
  b_village_house_12: bldg('bldg_cf_house_moss_2'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const COAST_FERRY_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('bldg_cf_lighthouse')]: anchor(0.62, 0.94, 360, 410),
  [bldg('ship_cf_rowboat_r')]: anchor(0.5, 0.85, 146, 77),
  [bldg('ship_cf_rowboat_l')]: anchor(0.5, 0.85, 146, 77),
  [bldg('ship_cf_sloop_r')]: anchor(0.5, 0.88, 340, 319),
  [bldg('ship_cf_sloop_l')]: anchor(0.5, 0.88, 340, 319),
  [bldg('ship_cf_ferry_boat')]: anchor(0.5, 0.9, 420, 329),
  [bldg('bldg_cf_tavern')]: anchor(0.5, 0.9176, 312, 170),
  [bldg('bldg_cf_inn')]: anchor(0.4885, 0.9404, 305, 235),
  [bldg('bldg_cf_guild')]: anchor(0.5156, 0.9404, 289, 235),
  [bldg('bldg_cf_smithy')]: anchor(0.4855, 0.9176, 241, 170),
  [bldg('bldg_cf_shop')]: anchor(0.4979, 0.9136, 235, 162),
  [bldg('bldg_cf_tailor')]: anchor(0.4977, 0.9136, 213, 162),
  [bldg('bldg_cf_tattoo')]: anchor(0.5368, 0.9136, 231, 162),
  [bldg('bldg_cf_chapel')]: anchor(0.4964, 0.9383, 278, 227),
  [bldg('bldg_cf_brothel')]: anchor(0.4964, 0.9404, 278, 235),
  [bldg('bldg_cf_informant')]: anchor(0.5124, 0.9136, 242, 162),
  [bldg('bldg_cf_house_moss_2')]: anchor(0.5476, 0.9176, 168, 170),
  [bldg('bldg_cf_house_slate_2')]: anchor(0.4625, 0.9136, 160, 162),
  [bldg('bldg_cf_house_rust_2')]: anchor(0.4933, 0.9176, 150, 170),
  [bldg('bldg_cf_house_moss_3')]: anchor(0.5124, 0.9176, 242, 170),
  [bldg('bldg_cf_house_slate_3')]: anchor(0.4977, 0.9176, 213, 170),
  [bldg('bldg_cf_lot_house')]: anchor(0.5368, 0.9404, 231, 235),
}

export function coastFerrySpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = COAST_FERRY_BUILDING_SPRITES[id]
  return sprite ? COAST_FERRY_DOOR_ANCHORS[sprite] : undefined
}

const CF_TREE_POOL = [prop('pine_0'), prop('pine_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(x * 53 + y * 29) % pool.length
  return pool[idx]!
}

/** 沿海渡口溫帶海松、漁民曬網鹹魚架、露天魚市木攤與水井精靈解析 */
export function coastFerryPropSpriteUrl(kind: string, x: number, y: number): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(CF_TREE_POOL, x, y)
    case 'bush': return (x >= 18 || (x * 7 + y * 13) % 3 === 0) ? prop('net_rack') : prop('bush_moss')
    case 'stall': return prop('stall_fish')
    case 'fountain': return prop('well_ferry')
    case 'well': return prop('well_ferry')
    case 'cart': return prop('cart_fish')
    case 'barrel': return prop('barrel_salt')
    case 'crate': return prop('crate_fish')
    case 'board': return prop('board_ferry')
    default: return undefined
  }
}

export const COAST_FERRY_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  tree: { wScale: 1.40, hScale: 1.54, footDrop: 0.10 },
  fountain: { wScale: 1.45, hScale: 1.45, footDrop: 0.10 },
  stall: { wScale: 1.24, hScale: 1.20, footDrop: 0.08 },
  bush: { wScale: 1.26, hScale: 1.24, footDrop: 0.08 },
  cart: { wScale: 1.22, hScale: 1.12, footDrop: 0.06 },
  board: { wScale: 1.05, hScale: 1.16, footDrop: 0.06 },
}

// 河谷鎮（rivervale/bank 與 rivervale/upper）專屬模組化像素建築、地磚與景觀道具對映表
// 全部素材均源自 public/sprites/modular/ 獨立模組化像素素材庫與拼裝管線。

import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/rivervale/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/rivervale/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/rivervale/tiles/${name}.webp`

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2'), terrain('stone_3')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2'), terrain('stone_3')],
  cobble: [terrain('cobble_0'), terrain('cobble_1')],
  alley: [terrain('cobble_0'), terrain('cobble_1')],
  plaza: [terrain('plaza_0'), terrain('plaza_1'), terrain('plaza_2')],
  dirt: [terrain('dirt_0'), terrain('dirt_1')],
  grass: [terrain('grass_0'), terrain('grass_1'), terrain('grass_2'), terrain('grass_3')],
  water: [terrain('water_0'), terrain('water_1'), terrain('water_2')],
  wood: [terrain('wood_0'), terrain('wood_1')],
  bridge: [terrain('bridge_ns')],
}

export function isRivervaleOutdoorArea(areaKey: string | undefined): boolean {
  return areaKey === 'rivervale/bank' || areaKey === 'rivervale/upper'
}

/** 河谷鎮專屬中世紀像素地磚（含雙車道無縫石拱橋左右半橋自適應） */
export function rivervaleTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  bridgeSide?: 'left' | 'right' | 'single' | 'ew',
): string | undefined {
  if (kind === 'bridge') {
    if (bridgeSide === 'left') return terrain('bridge_ns_l')
    if (bridgeSide === 'right') return terrain('bridge_ns_r')
    if (bridgeSide === 'ew') return terrain('bridge_ew')
    return terrain('bridge_ns')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 7 + y * 13 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 河谷鎮河岸區與議事區全部建築 → 模組化拼裝像素建築精靈 */
export const RIVERVALE_BUILDING_SPRITES: Record<string, string> = {
  // 俯视地图沿用原有图集，露天铺面的三维结构由 riverWorkshops 绘制。
  ...Object.fromEntries([17,18,21,22,23,26,27,28,30,31,32,33].map((n,i) =>
    ['b_bank_'+n,bldg(['house_blue_cottage','house_garden_cottage','house_red_cottage'][i%3]!)])),
  b_upper_6:bldg('house_blue_cottage'),
  b_upper_7:bldg('house_garden_cottage'),
  b_upper_8:bldg('house_red_cottage'),
  b_bank_P:bldg('bldg_stable'),
  b_bank_Z:bldg('bldg_guild'),
  b_bank_A:bldg('house_granary'),
  b_bank_U:bldg('house_garden_cottage'),
  b_bank_R:bldg('bldg_shop'),
  b_bank_2:bldg('house_granary'),
  b_bank_4:bldg('house_granary'),
  b_bank_6:bldg('bldg_tailor'),
  b_bank_8:bldg('bldg_shop'),
  b_bank_10:bldg('house_granary'),
  // 河岸區（bank）核心設施
  b_bank_g: bldg('bldg_guild'),
  b_bank_t: bldg('bldg_tavern'),
  b_bank_i: bldg('bldg_inn'),
  b_bank_f: bldg('bldg_smithy'),
  b_bank_d: bldg('bldg_tailor'),
  b_bank_s: bldg('bldg_shop'),
  b_bank_idol_stage: bldg('bldg_idol_stage'),
  b_bank_manor: bldg('house_granary'),
  b_bank_house_0: bldg('house_blue_cottage'),
  b_bank_house_1: bldg('house_red_cottage'),
  b_bank_house_2: bldg('house_garden_cottage'),
  b_bank_house_3: bldg('house_blue_cottage'),

  // 議事區（upper）核心設施
  b_upper_c: bldg('bldg_temple'),
  b_upper_e: bldg('bldg_informant'),
  b_upper_a: bldg('bldg_brothel'),
  b_upper_stable: bldg('bldg_stable'),
  b_upper_house_0: bldg('house_blue_cottage'),
  b_upper_house_1: bldg('house_red_cottage'),
}

const anchor = (x: number, y: number, w: number, h: number): SpriteDoorAnchor => ({ x, y, aspect: w / h })

const RIVERVALE_DOOR_ANCHORS: Record<string, SpriteDoorAnchor> = {
  [bldg('bldg_guild')]: anchor(0.50, 0.92, 380, 165),
  [bldg('bldg_tavern')]: anchor(0.47, 0.92, 380, 242),
  [bldg('bldg_inn')]: anchor(0.52, 0.92, 380, 177),
  [bldg('bldg_smithy')]: anchor(0.35, 0.92, 380, 264),
  [bldg('bldg_shop')]: anchor(0.55, 0.92, 380, 182),
  [bldg('bldg_temple')]: anchor(0.50, 0.92, 380, 212),
  [bldg('bldg_brothel')]: anchor(0.50, 0.92, 380, 180),
  [bldg('bldg_stable')]: anchor(0.50, 0.92, 380, 173),
  [bldg('bldg_tailor')]: anchor(0.51, 0.91, 380, 351),
  [bldg('bldg_informant')]: anchor(0.48, 0.91, 380, 387),
  [bldg('bldg_idol_stage')]: anchor(0.48, 0.93, 400, 400),
  [bldg('house_granary')]: anchor(0.50, 0.928, 340, 208),
  [bldg('house_red_cottage')]: anchor(0.483, 0.928, 267, 208),
  [bldg('house_blue_cottage')]: anchor(0.491, 0.928, 271, 208),
  [bldg('house_garden_cottage')]: anchor(0.50, 0.918, 276, 182),
}

export function rivervaleSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const sprite = RIVERVALE_BUILDING_SPRITES[id]
  return sprite ? RIVERVALE_DOOR_ANCHORS[sprite] : undefined
}

const TREE_POOL = [prop('tree_0'), prop('tree_1'), prop('tree_2')]
const PLANT_POOL = [prop('plant_0'), prop('plant_1'), prop('plant_2')]
const BUSH_POOL = [prop('bush_0'), prop('bush_1')]
const FENCE_POOL = [prop('fence_0'), prop('fence_1')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(Math.floor(x / 2) + x * 5 + y * 13 + x * y * 3) % pool.length
  return pool[idx]!
}

/** 河谷鎮室外景觀道具精靈解析 */
export function rivervalePropSpriteUrl(kind: string, x: number, y: number): string | undefined {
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
    case 'stable': return bldg('bldg_stable')
    case 'manor': return bldg('house_granary')
    default: return undefined
  }
}

/** 河谷鎮需要以 Y 軸景深獨立浮層呈現的大型室外道具 */
export const RIVERVALE_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  fountain: { wScale: 1.5, hScale: 1.5, footDrop: 0.12 },
  tree:     { wScale: 1.38, hScale: 1.48, footDrop: 0.08 },
  stall:    { wScale: 1.28, hScale: 1.24, footDrop: 0.08 },
  cart:     { wScale: 1.28, hScale: 1.14, footDrop: 0.06 },
  board:    { wScale: 1.02, hScale: 1.12, footDrop: 0.06 },
}

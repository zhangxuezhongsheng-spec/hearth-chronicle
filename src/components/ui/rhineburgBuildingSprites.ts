// 萊茵堡（rhineburg/gate, avenue, lower, noble, palace）帝國軍事王都專屬像素建築、冷青岩地磚與軍事景物對映表
// 涵蓋六角星形石造稜堡城牆、甕城雙門關、騎士學院演武校場、帝國軍械院（龍息鍛爐）、帝國法師學院、
// 帝國議會皇宮主殿與四大軍團（霜盾／金獅／灰狼／白棋）參謀偏殿。

import rhineData from '@/data/rhineburgAssets.json'
import type { SpriteDoorAnchor } from './dawnlightDoorAlignment'
import type { DawnlightOverlayPropSpec } from './dawnlightBuildingSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const bldg = (name: string) => `${BASE}sprites/rhineburg/buildings/${name}.webp`
const prop = (name: string) => `${BASE}sprites/rhineburg/props/${name}.webp`
const terrain = (name: string) => `${BASE}sprites/rhineburg/tiles/${name}.webp`

const RHINEBURG_OUTDOOR_KEYS = new Set([
  'rhineburg/gate',
  'rhineburg/avenue',
  'rhineburg/lower',
  'rhineburg/noble',
  'rhineburg/palace',
])

export function isRhineburgOutdoorArea(areaKey: string | undefined): boolean {
  return !!areaKey && RHINEBURG_OUTDOOR_KEYS.has(areaKey)
}

const TERRAIN_VARIANTS: Record<string, readonly string[]> = {
  stone: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  castle_floor: [terrain('stone_0'), terrain('stone_1'), terrain('stone_2')],
  plaza: [terrain('plaza_0'), terrain('plaza_1'), terrain('plaza_2')],
  alley: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  cobble: [terrain('alley_0'), terrain('alley_1'), terrain('alley_2')],
  dirt: [terrain('parade_dirt_0'), terrain('parade_dirt_1')],
  grass: [terrain('grass_0'), terrain('grass_1'), terrain('grass_2')],
  water: [terrain('water_0'), terrain('water_1'), terrain('water_2')],
  carpet: [terrain('carpet_0')],
  rampart: [terrain('rampart_0'), terrain('rampart_1')],
  battlement: [terrain('battlement')],
  bridge: [terrain('bridge_ns_l')],
}

export type RhineBridgeSide = 'left' | 'right' | 'top' | 'bottom' | 'single' | 'ew'

export function rhineburgTerrainTileUrl(
  kind: string,
  x = 0,
  y = 0,
  bridgeSide?: RhineBridgeSide,
): string | undefined {
  if (kind === 'bridge') {
    if (bridgeSide === 'left') return terrain('bridge_ns_l')
    if (bridgeSide === 'right') return terrain('bridge_ns_r')
    if (bridgeSide === 'top') return terrain('bridge_ew_t')
    if (bridgeSide === 'bottom') return terrain('bridge_ew_b')
    if (bridgeSide === 'ew') return y % 2 === 0 ? terrain('bridge_ew_t') : terrain('bridge_ew_b')
    return x % 2 === 0 ? terrain('bridge_ns_l') : terrain('bridge_ns_r')
  }
  if (kind === 'rampart') {
    return (x + y) % 3 === 0 ? terrain('rampart_1') : terrain('rampart_0')
  }
  const pool = TERRAIN_VARIANTS[kind]
  if (!pool) return undefined
  const idx = Math.abs(x * 37 + y * 17 + x * y * 3) % pool.length
  return pool[idx]!
}

const rawBuildingMap = rhineData.buildingMap as Record<string, string>
const rawAnchors = rhineData.anchors as Record<string, { doorX: number; doorY: number; aspect: number }>

export const RHINEBURG_BUILDING_SPRITES: Record<string, string> = Object.fromEntries(
  Object.entries(rawBuildingMap).map(([bid, spriteName]) => [bid, bldg(spriteName)]),
)

export function rhineburgSpriteDoorAnchor(id: string): SpriteDoorAnchor | undefined {
  const spriteName = rawBuildingMap[id]
  if (!spriteName) return undefined
  const a = rawAnchors[spriteName]
  if (!a) return undefined
  return { x: a.doorX, y: a.doorY, aspect: a.aspect }
}

const RHINE_TREE_POOL = [prop('cypress_0'), prop('cypress_1'), prop('tree_pine_0')]

function pickHash(pool: readonly string[], x: number, y: number): string {
  const idx = Math.abs(x * 53 + y * 29) % pool.length
  return pool[idx]!
}

export function rhineburgPropSpriteUrl(kind: string, x: number, y: number): string | undefined {
  switch (kind) {
    case 'tree': return pickHash(RHINE_TREE_POOL, x, y)
    case 'bush': return prop('bush_hedge')
    case 'fountain': return prop('fountain_eagle')
    case 'battlement': return prop('bastion_tower')
    case 'stall': return prop('stall_supply')
    case 'cart': return prop('supply_cart')
    case 'crate': return prop('munitions_crate')
    case 'barrel': return prop('iron_barrel')
    case 'fence': return prop('iron_fence')
    case 'board': return prop('notice_board')
    default: return undefined
  }
}

export const RHINEBURG_LARGE_PROP_SPECS: Record<string, DawnlightOverlayPropSpec> = {
  tree:       { wScale: 1.16, hScale: 1.72, footDrop: 0.10 },
  fountain:   { wScale: 1.56, hScale: 1.56, footDrop: 0.12 },
  battlement: { wScale: 1.85, hScale: 2.15, footDrop: 0.16 },
  stall:      { wScale: 1.28, hScale: 1.22, footDrop: 0.08 },
  cart:       { wScale: 1.32, hScale: 1.16, footDrop: 0.06 },
  board:      { wScale: 1.08, hScale: 1.18, footDrop: 0.06 },
}

export interface RhineCustomPropSpec {
  key: string
  src: string
  left: number
  top: number
  width: number
  height: number
  zBias: number
}

const rawPropLayout = rhineData.propLayout as Record<string, {
  sprite: string
  left: number
  top: number
  width: number
  height: number
  zBias?: number
}[]>

/** 取得萊茵堡五大城區專屬大型軍事景物清單（甕城門樓、雙頭鷹檢閱台、演武木樁、箭靶、武器架、戰旗、火盆、暗渠鐵柵） */
export function rhineburgCustomMilitaryProps(areaKey: string): RhineCustomPropSpec[] {
  const list = rawPropLayout[areaKey]
  if (!list?.length) return []
  return list.map((item, idx) => ({
    key: `rh-mil-${areaKey}-${idx}-${item.sprite}`,
    src: prop(item.sprite),
    left: item.left,
    top: item.top,
    width: item.width,
    height: item.height,
    zBias: item.zBias ?? 0,
  }))
}

import type { Area } from '@/engine/grid'

/**
 * 玩家房屋（area.kind === 'home'）星露谷風格正交房間材質路由表。
 * - 地上樓層（ground / upper）：蜂蜜橡木地板 + 米暖護牆板正立面牆（牆下方為室內地板時自動切換）+ 深胡桃木牆頂 + 人字紋玄關地磚
 * - 地下室（basement）：暖灰石板地磚 + 木梁石磚立面牆 + 深色牆頂
 * - 陽光院子（yard）：明快星露谷草坪 + 連通屋門與大門的砂岩石板小徑
 */

const BASE = (import.meta.env.BASE_URL ?? '/').replace(/\/?$/, '/')

export const HOME_TILE_FILES = [
  'wood_floor.png',
  'wall_face.png',
  'wall_top.png',
  'threshold_floor.png',
  'cellar_floor.png',
  'cellar_wall_face.png',
  'yard_grass.png',
  'yard_path.png',
] as const

export type HomeTileFile = (typeof HOME_TILE_FILES)[number]

function tile(name: HomeTileFile): string {
  return `${BASE}assets/home_tiles/${name}`
}

export function homeTileUrl(area: Area, x: number, y: number): string | undefined {
  if (area.kind !== 'home') return undefined
  const cell = area.cells[y * area.width + x]
  if (!cell) return undefined

  const isBasement = area.homeFloor === 'basement'

  // 牆體：若正下方為可通行室內地板或門洞（玩家能看到這面牆的正面立面），切換成有踢腳線與牆面紋理的立面牆；
  // 否則（外框左右／南牆、豎隔牆頂端等）鋪設俐落深胡桃木牆頂切面，做出真・星露谷 3/4 立體感！
  if (cell.kind === 'wall') {
    const below = y + 1 < area.height ? area.cells[(y + 1) * area.width + x] : undefined
    const showFacade = below && (below.kind === 'floor' || below.kind === 'link' || below.kind === 'yard')
    if (showFacade) {
      return tile(isBasement ? 'cellar_wall_face.png' : 'wall_face.png')
    }
    return tile('wall_top.png')
  }

  // 陽光院子：門口到出口通道列自動鋪成溫潤砂岩石板小徑，其餘鋪明亮星露谷草坪
  if (cell.kind === 'yard') {
    const outIdx = area.cells.findIndex((c) => c.dir === 'out')
    const outX = outIdx >= 0 ? outIdx % area.width : Math.floor(area.width / 2)
    if (x === outX) {
      return tile('yard_path.png')
    }
    return tile('yard_grass.png')
  }

  // 地下室地面與樓梯
  if (isBasement) {
    return tile('cellar_floor.png')
  }

  // 地上樓層門洞與樓梯玄關：人字紋橡木玄關地磚
  if (cell.kind === 'link') {
    if (cell.dir === 'out') return tile('yard_path.png')
    return tile('threshold_floor.png')
  }

  // 地上樓層主要地板：暖蜂蜜橡木寬板地板
  return tile('wood_floor.png')
}

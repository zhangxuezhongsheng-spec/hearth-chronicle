import type { FurnitureDir } from '@/engine/grid'

/**
 * 房屋內部裝潢與庭院家具・星露谷式正交（橫平豎直 0°/90°）像素精靈映射表。
 * - mode: 'four' → 四方向獨立朝向（朝下／朝左／朝上／朝右）
 * - mode: 'hv'   → 橫擺／豎擺 雙方向正交切換
 * - mode: 'sym'  → 正交正面對稱件（單向即完美對齊）
 */

export type FurnitureRotateMode = 'four' | 'hv' | 'sym'

export interface FurnitureSpriteMeta {
  slug: string
  mode: FurnitureRotateMode
  flat?: boolean
}

export const FURNITURE_SPRITES: Record<string, FurnitureSpriteMeta> = {
  // 臥室與地毯
  木板床: { slug: 'bed_plank', mode: 'four' },
  羽毛床: { slug: 'bed_feather', mode: 'four' },
  四柱大床: { slug: 'bed_canopy', mode: 'four' },
  羊毛地毯: { slug: 'rug_wool', mode: 'hv', flat: true },

  // 客廳與飾品
  織錦掛毯: { slug: 'tapestry', mode: 'sym' },
  盆栽: { slug: 'potted_plant', mode: 'sym' },
  書架: { slug: 'bookshelf', mode: 'four' },
  壁爐: { slug: 'fireplace', mode: 'four' },

  // 庭院、育嬰與農耕
  石雕像: { slug: 'stone_statue', mode: 'four' },
  噴水池: { slug: 'fountain', mode: 'sym' },
  搖籃: { slug: 'crib', mode: 'hv' },
  菜圃: { slug: 'garden_bed', mode: 'hv' },
  菇床: { slug: 'mushroom_bed', mode: 'hv' },

  // 七大高階工坊
  鍛造爐: { slug: 'forge', mode: 'four' },
  木工坊: { slug: 'woodwork_bench', mode: 'four' },
  鞣皮工坊: { slug: 'tanning_station', mode: 'four' },
  大型織布機: { slug: 'loom', mode: 'four' },
  珠寶工作台: { slug: 'jeweler_bench', mode: 'four' },
  煉金實驗室: { slug: 'alchemy_lab', mode: 'four' },
  石砌大灶: { slug: 'stone_hearth', mode: 'four' },

  // 儲物與保險箱
  木箱: { slug: 'wood_chest', mode: 'four' },
  衣櫃: { slug: 'wardrobe', mode: 'four' },
  鐵皮櫃: { slug: 'iron_cabinet', mode: 'four' },
  地窖貨架: { slug: 'cellar_rack', mode: 'four' },
  保險箱: { slug: 'safe_box', mode: 'four' },

  // 學者書齋與傳送陣
  書桌: { slug: 'study_desk', mode: 'four' },
  地球儀: { slug: 'globe', mode: 'sym' },
  傳送陣: { slug: 'teleport_circle', mode: 'sym', flat: true },

  // 東方庭院套組
  屏風: { slug: 'folding_screen', mode: 'hv' },
  茶几: { slug: 'tea_table', mode: 'hv' },
  竹簾: { slug: 'bamboo_curtain', mode: 'sym' },
  石燈籠: { slug: 'stone_lantern', mode: 'sym' },

  // 釀酒與熟成
  橡木桶: { slug: 'oak_cask', mode: 'four' },
  燻製架: { slug: 'smoking_rack', mode: 'hv' },
  醃缸: { slug: 'pickling_jar', mode: 'sym' },

  // 特殊道具物件（正交中世紀暗木鐵件像素風）
  調教台: { slug: 'training_bench', mode: 'hv' },
  刑架: { slug: 'x_frame', mode: 'hv' },
  拘束台: { slug: 'restraint_table', mode: 'hv' },
  三角木馬: { slug: 'wooden_horse', mode: 'hv' },
  犬籠: { slug: 'iron_cage', mode: 'four' },
  罰跪板: { slug: 'kneeling_board', mode: 'hv', flat: true },
  真空拘束床: { slug: 'latex_bed', mode: 'four' },
}

/** 保持向後相容：所有家具名稱 → 基礎檔案 slug */
export const FURNITURE_SPRITE_SLUGS: Record<string, string> = Object.fromEntries(
  Object.entries(FURNITURE_SPRITES).map(([k, v]) => [k, v.slug]),
)

const BASE = (import.meta.env.BASE_URL ?? '/').replace(/\/?$/, '/')

export function furnitureRotateMode(name: string | undefined | null): FurnitureRotateMode {
  if (!name) return 'sym'
  return FURNITURE_SPRITES[name]?.mode ?? 'sym'
}

export function furnitureAllowedDirs(name: string | undefined | null): readonly FurnitureDir[] {
  const mode = furnitureRotateMode(name)
  if (mode === 'four') return ['down', 'left', 'up', 'right']
  if (mode === 'hv') return ['down', 'right']
  return ['down']
}

export function nextFurnitureAllowedDir(name: string | undefined | null, cur?: FurnitureDir): FurnitureDir {
  const dirs = furnitureAllowedDirs(name)
  if (dirs.length <= 1) return 'down'
  const idx = dirs.indexOf(cur ?? 'down')
  return dirs[(idx + 1) % dirs.length]!
}

export function furnitureDirLabel(name: string | undefined | null, dir?: FurnitureDir): string {
  const d = dir ?? 'down'
  const mode = furnitureRotateMode(name)
  if (mode === 'hv') return d === 'right' || d === 'left' ? '豎擺' : '橫擺'
  if (mode === 'four') {
    return ({ down: '朝下', left: '朝左', up: '朝上', right: '朝右' } as Record<FurnitureDir, string>)[d]
  }
  return '正面'
}

/** 根據家具名稱與正交朝向，回傳對應方向的高清透明像素精靈網址 */
export function furnitureSpriteUrl(name: string | undefined | null, dir?: FurnitureDir): string | undefined {
  if (!name) return undefined
  const meta = FURNITURE_SPRITES[name]
  if (!meta) return undefined
  const d = dir ?? 'down'
  if (meta.mode === 'sym' || d === 'down') {
    return `${BASE}assets/furniture/${meta.slug}.png`
  }
  if (meta.mode === 'hv') {
    const suffix = d === 'right' || d === 'left' ? '_right' : ''
    return `${BASE}assets/furniture/${meta.slug}${suffix}.png`
  }
  // mode === 'four': down / left / up / right 四方向皆有獨立實檔 PNG
  return `${BASE}assets/furniture/${meta.slug}_${d}.png`
}

export function isFlatFurniture(name: string | undefined | null): boolean {
  return !!name && !!FURNITURE_SPRITES[name]?.flat
}

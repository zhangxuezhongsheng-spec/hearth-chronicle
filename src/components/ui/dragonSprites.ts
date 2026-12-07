// 黑翼災龍・沃爾卡斯（deprived_black_dragon）專屬高精像素精靈拆分與動畫控制器
// 資源路徑：public/sprites/bosses/deprived_black_dragon/*.webp（無損透明去背）

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const DIR = `${BASE}sprites/bosses/deprived_black_dragon`

export type DragonAnimKind = 'idle' | 'move' | 'attack' | 'breath' | 'hit' | 'down'
export type DragonDir8 = 'left' | 'up_left' | 'up' | 'up_right' | 'right' | 'down_right' | 'down' | 'down_left'
export type DragonFxKind = 'spark' | 'flame' | 'crack' | 'rocks' | 'smoke'

export const DRAGON_FRAME_COUNTS: Record<DragonAnimKind, number> = {
  idle: 4,
  move: 4,
  attack: 4,
  breath: 4,
  hit: 3,
  down: 3,
}

const PIXEL_DRAGON_IDS = new Set(['deprived_black_dragon'])

/** 這個怪物／Boss 是否啟用專屬大型像素精靈動畫（取代傳統立繪卡片） */
export function hasPixelDragonSprite(defId: string | undefined): boolean {
  return !!defId && PIXEL_DRAGON_IDS.has(defId)
}

export function dragonPortraitUrl(): string {
  return `${DIR}/portrait.webp`
}

export function dragonFrameUrl(anim: DragonAnimKind, frameIdx: number): string {
  const count = DRAGON_FRAME_COUNTS[anim]
  const safe = ((Math.floor(frameIdx) % count) + count) % count
  return `${DIR}/${anim}_${safe}.webp`
}

export function dragonDirUrl(dir: DragonDir8): string {
  return `${DIR}/dir_${dir}.webp`
}

export function dragonFxUrl(kind: DragonFxKind): string {
  return `${DIR}/fx_${kind}.webp`
}

let preloaded = false
/** 預載全部黑龍像素動畫幀與特效，避免戰鬥／過場切幀閃爍 */
export function preloadDragonSprites(): void {
  if (preloaded || typeof Image === 'undefined') return
  preloaded = true
  const urls: string[] = [dragonPortraitUrl()]
  for (const [anim, count] of Object.entries(DRAGON_FRAME_COUNTS) as [DragonAnimKind, number][]) {
    for (let i = 0; i < count; i++) urls.push(dragonFrameUrl(anim, i))
  }
  for (const fx of ['spark', 'flame', 'crack', 'rocks', 'smoke'] as DragonFxKind[]) {
    urls.push(dragonFxUrl(fx))
  }
  for (const url of urls) {
    const img = new Image()
    img.src = url
  }
}

// 主角像素差分精靈（取自新版藍帽旅人勇者設定圖，128×128 透明 WebP，統一腳底基線對齊）
// 支援：
// - 地圖四向待機／走路：idle_down/up/left/right, walk_down/up/left/right
// - 戰鬥持劍待機：battle_right / battle_left
// - 戰鬥揮劍攻擊（含白色像素劍弧）：attack_right / attack_left
// - 戰鬥舉盾防禦（藍金十字小盾）：defend_right / defend_left
// - 戰鬥受擊後仰（暖紅閃光＋小汗珠）：hurt_right / hurt_left
// - 像素表情頭標：emote_normal / emote_happy / emote_surprise / emote_sleep / emote_sweat

export type HeroDirection = 'down' | 'up' | 'left' | 'right'

export type HeroPose =
  | 'idle_down'
  | 'idle_up'
  | 'idle_left'
  | 'idle_right'
  | 'walk_down'
  | 'walk_up'
  | 'walk_left'
  | 'walk_right'
  | 'battle_right'
  | 'battle_left'
  | 'attack_right'
  | 'attack_left'
  | 'defend_right'
  | 'defend_left'
  | 'hurt_right'
  | 'hurt_left'
  | 'down'
  | 'emote_normal'
  | 'emote_happy'
  | 'emote_surprise'
  | 'emote_sleep'
  | 'emote_sweat'

export const HERO_POSES: readonly HeroPose[] = [
  'idle_down', 'idle_up', 'idle_left', 'idle_right',
  'walk_down', 'walk_up', 'walk_left', 'walk_right',
  'battle_right', 'battle_left',
  'attack_right', 'attack_left',
  'defend_right', 'defend_left',
  'hurt_right', 'hurt_left',
  'down',
  'emote_normal', 'emote_happy', 'emote_surprise', 'emote_sleep', 'emote_sweat',
] as const

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

export function heroSpriteUrl(pose: HeroPose = 'idle_down'): string {
  return `${BASE}sprites/hero/${pose}.webp`
}

/** 依地圖朝向與是否走路回傳對應的主角像素差分 */
export function heroMapPose(dir: HeroDirection, walking: boolean): HeroPose {
  return `${walking ? 'walk' : 'idle'}_${dir}` as HeroPose
}

/** 依戰鬥朝向（N/S/E/W）決定水平面朝左或右（N/S 時依陣營預設：我方朝右、敵方朝左） */
export function heroSideFromFacing(
  facing?: 'N' | 'S' | 'E' | 'W',
  defaultSide: 'left' | 'right' = 'right',
): 'left' | 'right' {
  if (facing === 'W') return 'left'
  if (facing === 'E') return 'right'
  return defaultSide
}

/** 依戰鬥朝向（N/S/E/W）對應完整的四方向（上/下/左/右） */
export function heroDirFromFacing(
  facing?: 'N' | 'S' | 'E' | 'W',
  defaultFacing: 'N' | 'S' | 'E' | 'W' = 'E',
): HeroDirection {
  const f = facing ?? defaultFacing
  if (f === 'N') return 'up'
  if (f === 'S') return 'down'
  if (f === 'W') return 'left'
  return 'right'
}

/** 依戰鬥動作與狀態選擇主角差分（保留雙向相容介面） */
export function heroCombatPose(
  state: 'idle' | 'walk' | 'attack' | 'defend' | 'hurt',
  side: 'left' | 'right' = 'right',
): HeroPose {
  if (state === 'idle') return side === 'left' ? 'battle_left' : 'battle_right'
  return `${state}_${side}` as HeroPose
}

/** 依戰鬥動作與四方向（上/下/左/右）選擇角色像素差分 */
export function heroCombatPose4(
  state: 'idle' | 'walk' | 'attack' | 'defend' | 'hurt',
  dir: HeroDirection,
  fallbackSide: 'left' | 'right' = 'right',
): HeroPose {
  if (state === 'idle') {
    if (dir === 'up') return 'idle_up'
    if (dir === 'down') return 'idle_down'
    return dir === 'left' ? 'battle_left' : 'battle_right'
  }
  if (state === 'walk') {
    return `walk_${dir}` as HeroPose
  }
  const side: 'left' | 'right' = dir === 'left' || dir === 'right' ? dir : fallbackSide
  return `${state}_${side}` as HeroPose
}

let preloaded = false
/** 預先載入主角全部動作差分，確保戰鬥切攻擊／防禦／走路時零閃爍 */
export function preloadHeroSprites() {
  if (preloaded || typeof Image === 'undefined') return
  preloaded = true
  for (const pose of HERO_POSES) {
    const img = new Image()
    img.src = heroSpriteUrl(pose)
  }
}

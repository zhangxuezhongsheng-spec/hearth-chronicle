import { locationById } from './data'
import type { Area } from './grid'
import type { GameState, GameTime } from './types'

/**
 * 晝夜三段時辰（早上／傍晚／晚上）與動態天氣氛圍系統。
 * - morning（早上）：05:00 ~ 16:59（清透晨光與朗日）
 * - dusk（傍晚）：17:00 ~ 19:59（暖橘晚霞與斜陽餘暉）
 * - night（晚上）：20:00 ~ 04:59（月藍夜色、螢火微光與暖黃燈火點亮）
 */

export type DayPhase = 'morning' | 'dusk' | 'night'

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'mist' | 'sand'

export interface AtmosphereState {
  phase: DayPhase
  phaseLabel: string
  phaseIcon: string
  weather: WeatherKind
  weatherLabel: string
  weatherIcon: string
  /** 是否處於室內（聚落建築內部、自己的房子） */
  indoor: boolean
  /** 地下城／幽暗區域不受室外天色影響 */
  underground: boolean
  /** 露天（看得到天空）：只有露天才表現晝夜光影與天氣；室內、地牢內一律不表現 */
  outdoor: boolean
  /** 早上／傍晚／晚上三種天色的連續混合權重（相加為 1），用來做時段間的漸變 */
  mix: DayPhaseMix
}

export interface DayPhaseMix {
  morning: number
  dusk: number
  night: number
}

/**
 * 一天之中的天色關鍵影格（小時, 早上, 傍晚, 晚上）。關鍵影格之間線性插值，
 * 天色在時段交界前後慢慢過渡，不會整點一下子跳色：
 * - 04:00–06:30 黎明：夜色 → 淡粉曙光 → 晨光
 * - 15:30–17:30 午後轉黃昏：晨光 → 橘金晚霞
 * - 19:00–20:45 入夜：晚霞 → 月藍夜色
 */
const PHASE_KEYS: readonly [number, number, number, number][] = [
  [0, 0, 0, 1],
  [4, 0, 0, 1],
  [5.25, 0.2, 0.4, 0.4],
  [6.5, 1, 0, 0],
  [15.5, 1, 0, 0],
  [17.5, 0, 1, 0],
  [19, 0, 1, 0],
  [20.75, 0, 0, 1],
  [24, 0, 0, 1],
]

const smooth = (t: number) => t * t * (3 - 2 * t)

/** 依「時＋分」算出三種天色的連續混合權重（時段交界前後平滑漸變） */
export function dayPhaseMix(hour: number | undefined, minute = 0): DayPhaseMix {
  const t = ((((hour ?? 9) + (minute ?? 0) / 60) % 24) + 24) % 24
  for (let i = 1; i < PHASE_KEYS.length; i++) {
    const b = PHASE_KEYS[i]!
    if (t > b[0]) continue
    const a = PHASE_KEYS[i - 1]!
    const k = b[0] === a[0] ? 1 : smooth((t - a[0]) / (b[0] - a[0]))
    const m = a[1] + (b[1] - a[1]) * k
    const d = a[2] + (b[2] - a[2]) * k
    const n = a[3] + (b[3] - a[3]) * k
    const sum = m + d + n || 1
    return { morning: m / sum, dusk: d / sum, night: n / sum }
  }
  return { morning: 0, dusk: 0, night: 1 }
}

/** 這個區域是不是露天（看得到天空）：室內建築、自己的房子、地牢與幽暗的地方都不算 */
export function isOpenSky(area: Pick<Area, 'kind' | 'indoor' | 'lighting'> | undefined): boolean {
  if (!area) return true
  if (area.indoor) return false
  if (area.kind === 'home') return false
  if (area.lighting === 'dark') return false
  // 冒險區域、臨時地圖、特殊地圖：只有「白天有光」（daylight）的層是露天的（周邊森林、廢墟庭院……）
  if (area.kind === 'dungeon' || area.kind === 'side' || area.kind === 'special') return area.lighting === 'daylight'
  return true
}

export const DAY_PHASE_LABEL: Record<DayPhase, string> = {
  morning: '早上',
  dusk: '傍晚',
  night: '晚上',
}

export const DAY_PHASE_ICON: Record<DayPhase, string> = {
  morning: '☀️',
  dusk: '🌇',
  night: '🌙',
}

export const WEATHER_LABEL: Record<WeatherKind, string> = {
  clear: '晴朗',
  cloudy: '多雲',
  rain: '細雨',
  snow: '落雪',
  mist: '薄霧',
  sand: '風沙',
}

export const WEATHER_ICON: Record<WeatherKind, string> = {
  clear: '☀️',
  cloudy: '⛅',
  rain: '🌧️',
  snow: '❄️',
  mist: '🌫️',
  sand: '🏜️',
}

/** 依遊戲小時數切分三大時段：早上 (05–16)、傍晚 (17–19)、晚上 (20–04) */
export function resolveDayPhase(hour: number | undefined): DayPhase {
  const h = ((Math.floor(hour ?? 9) % 24) + 24) % 24
  if (h >= 5 && h < 17) return 'morning'
  if (h >= 17 && h < 20) return 'dusk'
  return 'night'
}

/** 確定性偽隨機雜湊（同存檔同日同地區天氣穩定，不隨幀閃爍） */
function hashInt(seed: number, day: number, salt: number): number {
  let x = (seed ^ (day * 2654435761) ^ (salt * 1597334677)) >>> 0
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

/** 依地區與日期、時段推算自然天氣（不同地區有獨特氣候傾向；可被 state.flags['weatherOverride'] 覆寫供預覽測試） */
export function resolveWeather(
  seed: number,
  time: Pick<GameTime, 'day' | 'hour'>,
  locationId: string,
  phase: DayPhase = resolveDayPhase(time.hour),
  override?: WeatherKind,
): WeatherKind {
  if (override && override in WEATHER_LABEL) return override
  let region = 'central'
  try {
    region = locationById(locationId).region
  } catch {
    // 預設中央大陸
  }

  // 每 6 小時微調一次氣候權重，讓一天之中也能感受到天色轉變
  const slot = Math.floor((((time.hour ?? 9) % 24) + 24) % 24 / 6)
  const r = hashInt(seed || 1, time.day || 1, slot + region.length * 31)

  switch (region) {
    case 'north':
      if (r < 0.42) return 'snow'
      if (r < 0.72) return 'clear'
      if (r < 0.88) return 'cloudy'
      return 'mist'
    case 'forest':
      if (phase === 'morning' && r < 0.34) return 'mist'
      if (r < 0.56) return 'clear'
      if (r < 0.80) return 'rain'
      return 'cloudy'
    case 'west':
      if (r < 0.62) return 'clear'
      if (r < 0.86) return 'sand'
      return 'cloudy'
    case 'east_sea':
    case 'yanhua_south':
      if (r < 0.50) return 'clear'
      if (r < 0.74) return 'rain'
      if (r < 0.90) return 'cloudy'
      return 'mist'
    case 'south':
      if (r < 0.52) return 'cloudy'
      if (r < 0.78) return 'mist'
      return 'clear'
    default:
      if (r < 0.58) return 'clear'
      if (r < 0.78) return 'cloudy'
      if (r < 0.92) return 'rain'
      return 'mist'
  }
}

export function resolveAtmosphere(
  state: Pick<GameState, 'seed' | 'time' | 'location' | 'flags'> | undefined,
  area?: Pick<Area, 'kind' | 'indoor' | 'lighting' | 'location'>,
): AtmosphereState {
  const hour = state?.time.hour ?? 9
  const minute = state?.time.minute ?? 0
  const day = state?.time.day ?? 1
  const seed = state?.seed ?? 1
  const locId = area?.location ?? state?.location ?? 'dawnlight'
  const phase = resolveDayPhase(hour)
  const rawOverride = state?.flags?.weatherOverride
  const override = typeof rawOverride === 'string' && rawOverride in WEATHER_LABEL ? (rawOverride as WeatherKind) : undefined
  const weather = resolveWeather(seed, { day, hour }, locId, phase, override)

  const outdoor = isOpenSky(area)
  const underground = !!area && !outdoor && (area.kind === 'dungeon' || area.kind === 'side' || area.kind === 'special' || area.lighting === 'dark')
  const indoor = !!area && !outdoor && !underground

  const weatherIcon = weather === 'clear'
    ? (phase === 'night' ? '✨' : phase === 'dusk' ? '🌇' : '☀️')
    : WEATHER_ICON[weather]
  const weatherLabel = weather === 'clear'
    ? (phase === 'night' ? '星夜' : phase === 'dusk' ? '晚霞' : '晴朗')
    : WEATHER_LABEL[weather]

  return {
    phase,
    phaseLabel: DAY_PHASE_LABEL[phase],
    phaseIcon: DAY_PHASE_ICON[phase],
    weather,
    weatherLabel,
    weatherIcon,
    indoor,
    underground,
    outdoor,
    mix: dayPhaseMix(hour, minute),
  }
}

import { resolveCalendar, type SeasonId } from './calendar'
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

export type WeatherKind =
  | 'clear'
  | 'cloudy'
  | 'rain'
  | 'light_rain'
  | 'heavy_rain'
  | 'thunderstorm'
  | 'snow'
  | 'mist'
  | 'sand'

/** 判斷是否屬於降雨類天氣（相容舊存檔 rain 與細分的小雨／大雨／雷雨） */
export function isRainWeather(weather: WeatherKind): boolean {
  return weather === 'rain' || weather === 'light_rain' || weather === 'heavy_rain' || weather === 'thunderstorm'
}

/** 判斷是否正在下雪 */
export function isSnowWeather(weather: WeatherKind): boolean {
  return weather === 'snow'
}

/** 將舊版 'rain' 正規化為 'light_rain'，其餘保持原值 */
export function normalizeWeather(weather: WeatherKind): Exclude<WeatherKind, 'rain'> {
  return weather === 'rain' ? 'light_rain' : weather
}

/** 四季天氣窗口（決定一次天氣持續幾小時，以及雨雪偏好說明） */
export const SEASON_WEATHER_WINDOW_HOURS: Record<SeasonId, number> = {
  spring: 6, // 春雨綿綿：單段天氣持續較長（6 小時）
  summer: 3, // 夏雨急驟：午後雷陣雨來得猛去得快（3 小時）
  autumn: 5, // 秋氣流暢：中段時長（5 小時）
  winter: 4, // 冬雪陣作：不會整天不停下雪，常與雪晴／多雲交替（4 小時）
}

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
  /** 正式四季曆法資訊（120 天/年、30 天/季） */
  season: SeasonId
  seasonLabel: string
  seasonIcon: string
  year: number
  dayOfSeason: number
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
  light_rain: '小雨',
  heavy_rain: '大雨',
  thunderstorm: '雷雨',
  snow: '下雪',
  mist: '薄霧',
  sand: '風沙',
}

export const WEATHER_ICON: Record<WeatherKind, string> = {
  clear: '☀️',
  cloudy: '⛅',
  rain: '🌦️',
  light_rain: '🌦️',
  heavy_rain: '🌧️',
  thunderstorm: '⛈️',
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

/**
 * 依地區、季節、日期與時段推算自然隨機天氣：
 * - 四季有不同的天氣持續時長（春 6h 綿長、夏 3h 短促陣雨、秋 5h、冬 4h 陣雪與晴冷交替）；
 * - 降雨細分為「小雨／大雨／雷雨」，不同季節有不同的降雨觸發機率與高發時段；
 * - 冬天不是隨時都在下雪：隨機下雪只佔部分時段，其餘時間為清冽雪晴、多雲或寒霧。
 */
export function resolveWeather(
  seed: number,
  time: Pick<GameTime, 'day' | 'hour'>,
  locationId: string,
  phase: DayPhase = resolveDayPhase(time.hour),
  override?: WeatherKind,
  seasonOverride?: SeasonId,
): WeatherKind {
  if (override && override in WEATHER_LABEL) return override
  let region = 'central'
  try {
    region = locationById(locationId).region
  } catch {
    // 預設中央大陸
  }

  const season = seasonOverride ?? resolveCalendar(time.day).season
  const day = Math.max(1, Math.floor(time.day || 1))
  const hour = ((Math.floor(time.hour ?? 9) % 24) + 24) % 24
  const totalHours = (day - 1) * 24 + hour
  const winHours = SEASON_WEATHER_WINDOW_HOURS[season]
  // 每個存檔與地區加入微妙偏移，避免所有城市在同一整點同時切換天氣
  const phaseOffset = hashInt(seed || 1, region.length * 17, 7) < 0.5 ? 0 : Math.floor(winHours / 2)
  const slotIndex = Math.floor((totalHours + phaseOffset) / winHours)
  const r = hashInt(seed || 1, slotIndex + 1, region.length * 41 + season.charCodeAt(0) * 13)
  const r2 = hashInt((seed || 1) ^ 0x5bd1e995, slotIndex + 97, region.length * 29 + hour)

  // 輔助：依季節與時段拆分「小雨 / 大雨 / 雷雨」權重
  const pickRainTier = (seasonId: SeasonId, h: number, roll: number): 'light_rain' | 'heavy_rain' | 'thunderstorm' => {
    if (seasonId === 'spring') {
      // 春季：以綿綿小雨為主，偶有中大雨與春雷
      if (roll < 0.64) return 'light_rain'
      if (roll < 0.88) return 'heavy_rain'
      return 'thunderstorm'
    }
    if (seasonId === 'summer') {
      // 夏季：午後～傍晚（13–21 時）對流劇烈，雷雨與傾盆大雨比例大幅拉升
      const convective = h >= 13 && h <= 21
      if (convective) {
        if (roll < 0.20) return 'light_rain'
        if (roll < 0.54) return 'heavy_rain'
        return 'thunderstorm'
      }
      if (roll < 0.45) return 'light_rain'
      if (roll < 0.78) return 'heavy_rain'
      return 'thunderstorm'
    }
    if (seasonId === 'autumn') {
      // 秋季：涼爽秋雨，小雨為主，偶有大雨與罕見秋雷
      if (roll < 0.60) return 'light_rain'
      if (roll < 0.88) return 'heavy_rain'
      return 'thunderstorm'
    }
    // 冬季若觸發降雨（如南方暖域或初冬冷雨），多為陰冷小雨
    return roll < 0.82 ? 'light_rain' : 'heavy_rain'
  }

  // 西部沙漠：全年乾燥少雨，晴朗與風沙為主（夏夜／春偶有極低機率急雨）
  if (region === 'west') {
    if (season === 'summer' && hour >= 16 && hour <= 20 && r < 0.06) return 'thunderstorm'
    if (r < 0.66) return 'clear'
    if (r < 0.88) return 'sand'
    return 'cloudy'
  }

  // 南境火山／焦土：常年雲霧灰霾，夏季偶有乾雷雨，冬天偶有灰雪
  if (region === 'south') {
    if (season === 'winter') {
      if (r < 0.14) return 'snow'
      if (r < 0.48) return 'cloudy'
      if (r < 0.76) return 'mist'
      return 'clear'
    }
    if (season === 'summer' && r < 0.14) return 'thunderstorm'
    if (r < 0.46) return 'cloudy'
    if (r < 0.74) return 'mist'
    if (r < 0.86) return 'light_rain'
    return 'clear'
  }

  // 冬季通用氣候：隨機陣雪（不是隨時都下雪！晴朗雪景、多雲與陣雪自然交替）
  if (season === 'winter') {
    if (region === 'north' || region === 'yanhua_north') {
      // 極北雪原：約 44% 下雪，其餘為雪晴／多雲／寒霧
      if (r < 0.44) return 'snow'
      if (r < 0.74) return 'clear'
      if (r < 0.91) return 'cloudy'
      return 'mist'
    }
    if (region === 'east_sea' || region === 'yanhua_south') {
      // 沿海／南域：冬日較暖，隨機下雪約 18%、冷雨約 14%，其餘晴朗多雲
      if (r < 0.18) return 'snow'
      if (r < 0.32) return pickRainTier('winter', hour, r2)
      if (r < 0.68) return 'clear'
      if (r < 0.88) return 'cloudy'
      return 'mist'
    }
    // 中央平原（河谷鎮／晨光城／萊茵堡）與森林：隨機下雪約 28%，傍晚與深夜略易飄雪（+6%），約七成時間為雪晴或多雲
    const snowChance = (phase === 'night' || phase === 'dusk') ? 0.34 : 0.26
    if (r < snowChance) return 'snow'
    if (r < snowChance + 0.04) return 'light_rain' // 偶發冬日冷雨
    if (r < 0.72) return 'clear'
    if (r < 0.90) return 'cloudy'
    return 'mist'
  }

  // 北境非冬季：春秋仍有隨機冷雪，夏季偶有夏雨
  if (region === 'north' || region === 'yanhua_north') {
    if (season === 'summer') {
      const rainChance = (hour >= 13 && hour <= 20) ? 0.26 : 0.14
      if (r < 0.08) return 'snow'
      if (r < 0.08 + rainChance) return pickRainTier('summer', hour, r2)
      if (r < 0.76) return 'clear'
      if (r < 0.92) return 'cloudy'
      return 'mist'
    }
    if (r < 0.24) return 'snow'
    if (r < 0.38) return pickRainTier(season, hour, r2)
    if (r < 0.72) return 'clear'
    if (r < 0.90) return 'cloudy'
    return 'mist'
  }

  // 計算春／夏／秋三季各地區的「季節＋時段」動態降雨機率
  const regionRainBonus = region === 'forest' ? 0.08 : (region === 'east_sea' || region === 'yanhua_south') ? 0.06 : 0
  let rainChance = 0.22
  let mistChance = 0.08
  if (season === 'spring') {
    // 春季：多雨，清晨與傍晚雨意更濃（總降雨約 38%～48%）
    const springTimeBoost = (hour >= 5 && hour <= 10) || (hour >= 17 && hour <= 21) ? 0.08 : 0
    rainChance = Math.min(0.56, 0.34 + springTimeBoost + regionRainBonus)
    mistChance = phase === 'morning' ? 0.14 : 0.07
  } else if (season === 'summer') {
    // 夏季：上午晴熱少雨（~14%），午後～傍晚（13–21）熱對流急雨高發（~38%）
    const convective = hour >= 13 && hour <= 21
    rainChance = Math.min(0.52, (convective ? 0.36 : 0.13) + regionRainBonus)
    mistChance = phase === 'morning' && region === 'forest' ? 0.12 : 0.04
  } else {
    // 秋季：秋高氣爽，清晨多薄霧，降雨機率中等偏低（~22%～30%）
    const autumnEveningBoost = hour >= 18 || hour <= 6 ? 0.06 : 0
    rainChance = Math.min(0.42, 0.20 + autumnEveningBoost + regionRainBonus)
    mistChance = phase === 'morning' ? 0.18 : 0.10
  }

  if (r < rainChance) return pickRainTier(season, hour, r2)
  if (r < rainChance + mistChance) return 'mist'
  const remain = 1 - rainChance - mistChance
  const clearShare = season === 'summer' ? 0.72 : season === 'autumn' ? 0.68 : 0.62
  if (r < rainChance + mistChance + remain * clearShare) return 'clear'
  return 'cloudy'
}

export function resolveAtmosphere(
  state: Pick<GameState, 'seed' | 'time' | 'location' | 'flags' | 'options'> | undefined,
  area?: Pick<Area, 'kind' | 'indoor' | 'lighting' | 'location'>,
): AtmosphereState {
  const outdoor = isOpenSky(area)
  const hour = state?.time.hour ?? 9
  const minute = outdoor ? (state?.time.minute ?? 0) : 0
  const day = state?.time.day ?? 1
  const seed = state?.seed ?? 1
  const locId = area?.location ?? state?.location ?? 'dawnlight'
  const cal = resolveCalendar(day, state?.flags?.seasonOverride, state?.options?.yearLengthDays)
  const phase = resolveDayPhase(hour)
  const rawOverride = state?.flags?.weatherOverride
  const override = typeof rawOverride === 'string' && rawOverride in WEATHER_LABEL ? (rawOverride as WeatherKind) : undefined
  const weather = resolveWeather(seed, { day, hour }, locId, phase, override, cal.season)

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
    season: cal.season,
    seasonLabel: cal.seasonName,
    seasonIcon: cal.seasonIcon,
    year: cal.year,
    dayOfSeason: cal.dayOfSeason,
  }
}

// 埃隆迪亞正式曆法與四季流動系統：
// - 可於「設定 → 遊戲規則 → 時間與休息」自由選擇一年天數：
//   * 120 天／年：4 個月（每季 1 個月・30 天）
//   * 240 天／年：8 個月（每季 2 個月・60 天）
//   * 360 天／年：12 個月（每季 3 個月・90 天）
// - 固定每月 30 天，月份數量與季節天數隨一年天數按量等比調整。
// - 支援 state.flags['seasonOverride'] 預覽／測試覆寫季節，不影響實際天數計算。

import type { GameState } from './types'

export const DAYS_PER_MONTH = 30
export const SEASONS_PER_YEAR = 4
export const YEAR_LENGTH_OPTIONS = [120, 240, 360] as const
export type YearLengthDays = (typeof YEAR_LENGTH_OPTIONS)[number]

/** 預設曆法常量（相容既有引用；動態計算請一律讀取 CalendarInfo 或 yearLengthOf(state)） */
export const DAYS_PER_SEASON = 30
export const DAYS_PER_YEAR: YearLengthDays = 120

export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter'

export const SEASON_ORDER: readonly SeasonId[] = ['spring', 'summer', 'autumn', 'winter'] as const

export interface SeasonMeta {
  id: SeasonId
  name: string
  shortName: string
  icon: string
  monthName: string
  desc: string
}

export const SEASON_META: Record<SeasonId, SeasonMeta> = {
  spring: {
    id: 'spring',
    name: '春季',
    shortName: '春',
    icon: '🌸',
    monthName: '花芽月',
    desc: '春風和煦、草木抽芽，河畔落櫻飛舞、偶有溫潤春雨。',
  },
  summer: {
    id: 'summer',
    name: '夏季',
    shortName: '夏',
    icon: '☀️',
    monthName: '熾陽月',
    desc: '日照朗澈、綠蔭濃密，午後易起急雨與雷陣雨。',
  },
  autumn: {
    id: 'autumn',
    name: '秋季',
    shortName: '秋',
    icon: '🍁',
    monthName: '金楓月',
    desc: '秋高氣爽、楓葉染金，暖琥珀斜陽灑滿河岸與石橋。',
  },
  winter: {
    id: 'winter',
    name: '冬季',
    shortName: '冬',
    icon: '❄️',
    monthName: '凜雪月',
    desc: '寒風捲雪、屋簷垂冰，雪晴與陣雪交替覆滿河谷。',
  },
}

/** 三種年制對應的各月雅稱（依春→夏→秋→冬順序排列，固定每月 30 天） */
export const MONTH_NAMES_BY_YEAR_LENGTH: Record<YearLengthDays, readonly string[]> = {
  120: ['花芽月', '熾陽月', '金楓月', '凜雪月'],
  240: ['新芽月', '繁花月', '初陽月', '盛炎月', '收穫月', '落楓月', '初霜月', '深雪月'],
  360: ['萌芽月', '花信月', '暮春月', '薰風月', '熾陽月', '流火月', '新涼月', '金穗月', '霜楓月', '寒露月', '凜雪月', '歲暮月'],
}

export function normalizeYearLength(raw: unknown): YearLengthDays {
  const n = Number(raw)
  if (n === 240) return 240
  if (n === 360) return 360
  return 120
}

export function yearLengthOf(state: Pick<GameState, 'options'> | undefined | null): YearLengthDays {
  return normalizeYearLength(state?.options?.yearLengthDays)
}

export interface CalendarInfo {
  /** 總第幾天（從 1 起算） */
  day: number
  /** 當前採用的一年天數（120 / 240 / 360） */
  daysPerYear: YearLengthDays
  /** 當前採用的每季天數（30 / 60 / 90） */
  daysPerSeason: number
  /** 當前採用的全年月份數（4 / 8 / 12） */
  monthsPerYear: number
  /** 當前採用的每季月份數（1 / 2 / 3） */
  monthsPerSeason: number
  /** 第幾年（從 1 起算） */
  year: number
  /** 當年第幾天（1..daysPerYear） */
  dayOfYear: number
  /** 當前第幾月（1..monthsPerYear） */
  month: number
  /** 本月第幾日（1..30） */
  dayOfMonth: number
  /** 季節索引（0..3） */
  seasonIndex: number
  /** 當前季節 ID */
  season: SeasonId
  /** 季節完整名（春季／夏季／秋季／冬季） */
  seasonName: string
  /** 季節簡稱（春／夏／秋／冬） */
  seasonShort: string
  /** 季節圖示 */
  seasonIcon: string
  /** 當月雅稱（如 花芽月 / 繁花月 / 流火月） */
  monthName: string
  /** 季節描述 */
  seasonDesc: string
  /** 本季第幾日（1..daysPerSeason） */
  dayOfSeason: number
  /** 緊湊顯示（如「第 1 年 1 月 15 日」） */
  shortLabel: string
  /** 完整顯示（如「第 1 年 1 月（花芽月・春季）第 15 日」） */
  fullLabel: string
}

export function isSeasonId(v: unknown): v is SeasonId {
  return v === 'spring' || v === 'summer' || v === 'autumn' || v === 'winter'
}

export function resolveCalendar(
  dayRaw: number | undefined,
  seasonOverride?: unknown,
  yearLengthRaw?: unknown,
): CalendarInfo {
  const daysPerYear = normalizeYearLength(yearLengthRaw)
  const monthsPerYear = daysPerYear / DAYS_PER_MONTH // 4 | 8 | 12
  const monthsPerSeason = monthsPerYear / SEASONS_PER_YEAR // 1 | 2 | 3
  const daysPerSeason = daysPerYear / SEASONS_PER_YEAR // 30 | 60 | 90

  const day = Math.max(1, Math.floor(dayRaw ?? 1))
  const zero = day - 1
  const year = Math.floor(zero / daysPerYear) + 1
  const dayOfYear = (zero % daysPerYear) + 1
  const naturalSeasonIndex = Math.floor((dayOfYear - 1) / daysPerSeason)
  const season: SeasonId = isSeasonId(seasonOverride) ? seasonOverride : SEASON_ORDER[naturalSeasonIndex]!
  const seasonIndex = SEASON_ORDER.indexOf(season)
  const dayOfSeason = ((dayOfYear - 1) % daysPerSeason) + 1
  const monthInSeason = Math.floor((dayOfSeason - 1) / DAYS_PER_MONTH)
  const month = seasonIndex * monthsPerSeason + monthInSeason + 1
  const dayOfMonth = ((dayOfSeason - 1) % DAYS_PER_MONTH) + 1

  const meta = SEASON_META[season]
  const monthNames = MONTH_NAMES_BY_YEAR_LENGTH[daysPerYear]
  const monthName = monthNames[month - 1] ?? meta.monthName

  return {
    day,
    daysPerYear,
    daysPerSeason,
    monthsPerYear,
    monthsPerSeason,
    year,
    dayOfYear,
    month,
    dayOfMonth,
    seasonIndex,
    season,
    seasonName: meta.name,
    seasonShort: meta.shortName,
    seasonIcon: meta.icon,
    monthName,
    seasonDesc: meta.desc,
    dayOfSeason,
    shortLabel: `第 ${year} 年 ${month} 月 ${dayOfMonth} 日`,
    fullLabel: `第 ${year} 年 ${month} 月（${monthName}・${meta.name}）第 ${dayOfMonth} 日`,
  }
}

export function stateCalendar(state: Pick<GameState, 'time' | 'flags' | 'options'> | undefined | null): CalendarInfo {
  return resolveCalendar(state?.time?.day, state?.flags?.seasonOverride, state?.options?.yearLengthDays)
}

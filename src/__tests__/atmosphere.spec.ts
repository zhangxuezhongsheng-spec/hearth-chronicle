import { describe, expect, it } from 'vitest'
import {
  DAY_PHASE_LABEL,
  dayPhaseMix,
  isOpenSky,
  resolveAtmosphere,
  resolveDayPhase,
  resolveWeather,
  type DayPhase,
} from '@/engine/atmosphere'

describe('atmosphere — 早上／傍晚／晚上三段晝夜與動態天氣', () => {
  it('按 05–16 早上、17–19 傍晚、20–04 晚上準確切分時段', () => {
    const cases: Array<[number, DayPhase]> = [
      [0, 'night'],
      [4, 'night'],
      [5, 'morning'],
      [9, 'morning'],
      [12, 'morning'],
      [16, 'morning'],
      [17, 'dusk'],
      [18, 'dusk'],
      [19, 'dusk'],
      [20, 'night'],
      [23, 'night'],
    ]
    for (const [h, expected] of cases) {
      expect(resolveDayPhase(h)).toBe(expected)
    }
    expect(DAY_PHASE_LABEL.morning).toBe('早上')
    expect(DAY_PHASE_LABEL.dusk).toBe('傍晚')
    expect(DAY_PHASE_LABEL.night).toBe('晚上')
  })

  it('同存檔、同日、同時段與同地區的天氣結果穩定確定，且支援 override', () => {
    const a = resolveWeather(42, { day: 3, hour: 9 }, 'dawnlight', 'morning')
    const b = resolveWeather(42, { day: 3, hour: 9 }, 'dawnlight', 'morning')
    expect(a).toBe(b)

    expect(resolveWeather(42, { day: 3, hour: 9 }, 'dawnlight', 'morning', 'rain')).toBe('rain')
    expect(resolveWeather(42, { day: 3, hour: 18 }, 'dawnlight', 'dusk', 'snow')).toBe('snow')
  })

  it('resolveAtmosphere 正確處理晴朗文案、室內與地下城旗標以及 weatherOverride', () => {
    const morning = resolveAtmosphere(
      { seed: 7, time: { day: 1, hour: 9 }, location: 'dawnlight', flags: { weatherOverride: 'clear' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'dawnlight' },
    )
    expect(morning.phase).toBe('morning')
    expect(morning.phaseLabel).toBe('早上')
    expect(morning.weather).toBe('clear')
    expect(morning.weatherLabel).toBe('晴朗')
    expect(morning.indoor).toBe(false)
    expect(morning.underground).toBe(false)

    const dusk = resolveAtmosphere(
      { seed: 7, time: { day: 1, hour: 18 }, location: 'dawnlight', flags: { weatherOverride: 'clear' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'dawnlight' },
    )
    expect(dusk.phase).toBe('dusk')
    expect(dusk.phaseLabel).toBe('傍晚')
    expect(dusk.weatherLabel).toBe('晚霞')

    const night = resolveAtmosphere(
      { seed: 7, time: { day: 1, hour: 22 }, location: 'dawnlight', flags: { weatherOverride: 'clear' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'dawnlight' },
    )
    expect(night.phase).toBe('night')
    expect(night.phaseLabel).toBe('晚上')
    expect(night.weatherLabel).toBe('星夜')

    const rainDusk = resolveAtmosphere(
      { seed: 7, time: { day: 1, hour: 18 }, location: 'dawnlight', flags: { weatherOverride: 'rain' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'dawnlight' },
    )
    expect(rainDusk.weather).toBe('rain')
    expect(rainDusk.weatherLabel).toBe('細雨')

    const dungeon = resolveAtmosphere(
      { seed: 7, time: { day: 1, hour: 22 }, location: 'dawnlight', flags: {} },
      { kind: 'dungeon', indoor: true, lighting: 'dark', location: 'dawnlight' },
    )
    expect(dungeon.underground).toBe(true)
    expect(dungeon.outdoor).toBe(false)
    expect(morning.outdoor).toBe(true)
  })

  it('早中晚切換是漸變：權重相加為 1，時段交界前後逐分鐘平滑過渡', () => {
    const sum = (m: { morning: number; dusk: number; night: number }) => m.morning + m.dusk + m.night
    for (let h = 0; h < 24; h++) for (const mi of [0, 15, 30, 45]) expect(sum(dayPhaseMix(h, mi))).toBeCloseTo(1, 6)

    expect(dayPhaseMix(12).morning).toBeCloseTo(1)
    expect(dayPhaseMix(18).dusk).toBeCloseTo(1)
    expect(dayPhaseMix(23).night).toBeCloseTo(1)

    // 午後轉黃昏：16:00 → 16:30 → 17:00 晨光逐漸變少、晚霞逐漸變多，沒有一下子跳變
    const a = dayPhaseMix(16, 0), b = dayPhaseMix(16, 30), c = dayPhaseMix(17, 0)
    expect(a.morning).toBeGreaterThan(b.morning)
    expect(b.morning).toBeGreaterThan(c.morning)
    expect(a.dusk).toBeLessThan(b.dusk)
    expect(b.dusk).toBeLessThan(c.dusk)
    // 入夜：19:30 時晚霞與夜色混在一起
    const dusk2night = dayPhaseMix(19, 50)
    expect(dusk2night.dusk).toBeGreaterThan(0.1)
    expect(dusk2night.night).toBeGreaterThan(0.1)
    // 黎明：05:00 夜色、曙光、晨光混合
    const dawn = dayPhaseMix(5, 0)
    expect(dawn.night).toBeGreaterThan(0.1)
    expect(dawn.night).toBeLessThan(0.9)

    // 每分鐘的變化量很小（不會跳色）
    let prev = dayPhaseMix(0, 0)
    for (let t = 1; t < 24 * 60; t++) {
      const cur = dayPhaseMix(Math.floor(t / 60), t % 60)
      const jump = Math.abs(cur.morning - prev.morning) + Math.abs(cur.dusk - prev.dusk) + Math.abs(cur.night - prev.night)
      expect(jump).toBeLessThan(0.05)
      prev = cur
    }
  })

  it('天氣與晝夜光影只在露天表現：室內、房子、地牢內不表現', () => {
    expect(isOpenSky({ kind: 'settlement' })).toBe(true)
    expect(isOpenSky({ kind: 'wild', lighting: 'daylight' })).toBe(true)
    expect(isOpenSky({ kind: 'road', lighting: 'daylight' })).toBe(true)
    expect(isOpenSky({ kind: 'dungeon', lighting: 'daylight' })).toBe(true) // 周邊森林

    expect(isOpenSky({ kind: 'settlement', indoor: true })).toBe(false) // 酒館、公會……
    expect(isOpenSky({ kind: 'home', lighting: 'lit' })).toBe(false)
    expect(isOpenSky({ kind: 'dungeon', lighting: 'dark' })).toBe(false)
    expect(isOpenSky({ kind: 'dungeon', lighting: 'lit' })).toBe(false)
    expect(isOpenSky({ kind: 'special', lighting: 'lit' })).toBe(false)
    expect(isOpenSky({ kind: 'side', lighting: 'dark' })).toBe(false)

    const tavern = resolveAtmosphere(
      { seed: 7, time: { day: 1, hour: 22 }, location: 'dawnlight', flags: { weatherOverride: 'rain' } },
      { kind: 'settlement', indoor: true, location: 'dawnlight' },
    )
    expect(tavern.outdoor).toBe(false)
    expect(tavern.indoor).toBe(true)
    expect(tavern.underground).toBe(false)
  })
})

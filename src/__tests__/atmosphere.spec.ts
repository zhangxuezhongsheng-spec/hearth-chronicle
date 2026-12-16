import { describe, expect, it } from 'vitest'
import {
  DAY_PHASE_LABEL,
  SEASON_WEATHER_WINDOW_HOURS,
  dayPhaseMix,
  isOpenSky,
  isRainWeather,
  isSnowWeather,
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
    expect(resolveWeather(42, { day: 3, hour: 9 }, 'dawnlight', 'morning', 'light_rain')).toBe('light_rain')
    expect(resolveWeather(42, { day: 3, hour: 9 }, 'dawnlight', 'morning', 'heavy_rain')).toBe('heavy_rain')
    expect(resolveWeather(42, { day: 3, hour: 15 }, 'dawnlight', 'morning', 'thunderstorm')).toBe('thunderstorm')
    expect(resolveWeather(42, { day: 3, hour: 18 }, 'dawnlight', 'dusk', 'snow')).toBe('snow')
    expect(isRainWeather('light_rain')).toBe(true)
    expect(isRainWeather('heavy_rain')).toBe(true)
    expect(isRainWeather('thunderstorm')).toBe(true)
    expect(isRainWeather('snow')).toBe(false)
    expect(isSnowWeather('snow')).toBe(true)
  })

  it('四季降雨機率、雷雨高發時段、持續時長與冬季隨機下雪符合設計規則', () => {
    // 1. 不同季節天氣窗口時長不同（春綿長 6h、夏短促 3h、秋 5h、冬 4h）
    expect(SEASON_WEATHER_WINDOW_HOURS.spring).toBeGreaterThan(SEASON_WEATHER_WINDOW_HOURS.summer)
    expect(SEASON_WEATHER_WINDOW_HOURS.winter).toBe(4)

    // 2. 冬季在河谷鎮不是隨時都下雪：既有下雪，也有充足雪晴／多雲
    let winterSnow = 0
    let winterDry = 0
    const winterTotal = 240
    for (let i = 0; i < winterTotal; i++) {
      const day = 91 + Math.floor(i / 8)
      const hour = (i % 8) * 3
      const w = resolveWeather(1000 + i * 7, { day, hour }, 'rivervale', resolveDayPhase(hour), undefined, 'winter')
      if (w === 'snow') winterSnow++
      if (w === 'clear' || w === 'cloudy') winterDry++
    }
    expect(winterSnow).toBeGreaterThan(winterTotal * 0.15)
    expect(winterSnow).toBeLessThan(winterTotal * 0.50)
    expect(winterDry).toBeGreaterThan(winterTotal * 0.40)

    // 3. 夏季午後～傍晚（15:00）比上午（09:00）降雨與雷雨機率明顯更高
    let summerMorningRain = 0
    let summerAfternoonRain = 0
    let summerAfternoonThunder = 0
    for (let i = 0; i < 300; i++) {
      const seed = 2000 + i * 13
      const day = 31 + (i % 30)
      const wm = resolveWeather(seed, { day, hour: 9 }, 'rivervale', 'morning', undefined, 'summer')
      const wa = resolveWeather(seed, { day, hour: 15 }, 'rivervale', 'morning', undefined, 'summer')
      if (isRainWeather(wm)) summerMorningRain++
      if (isRainWeather(wa)) summerAfternoonRain++
      if (wa === 'thunderstorm') summerAfternoonThunder++
    }
    expect(summerAfternoonRain).toBeGreaterThan(summerMorningRain * 1.6)
    expect(summerAfternoonThunder).toBeGreaterThan(15)

    // 4. 春季整體降雨機率高於秋季，且春季以小雨為主
    let springRain = 0
    let springLightRain = 0
    let autumnRain = 0
    for (let i = 0; i < 300; i++) {
      const seed = 5000 + i * 17
      const ws = resolveWeather(seed, { day: 1 + (i % 30), hour: 9 }, 'rivervale', 'morning', undefined, 'spring')
      const wa = resolveWeather(seed, { day: 61 + (i % 30), hour: 11 }, 'rivervale', 'morning', undefined, 'autumn')
      if (isRainWeather(ws)) {
        springRain++
        if (ws === 'light_rain') springLightRain++
      }
      if (isRainWeather(wa)) autumnRain++
    }
    expect(springRain).toBeGreaterThan(autumnRain)
    expect(springLightRain).toBeGreaterThan(springRain * 0.45)

    // 5. resolveAtmosphere 正確輸出小雨／大雨／雷雨／下雪文案與圖示
    const storm = resolveAtmosphere(
      { seed: 7, time: { day: 45, hour: 16 }, location: 'rivervale', flags: { weatherOverride: 'thunderstorm' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'rivervale' },
    )
    expect(storm.weather).toBe('thunderstorm')
    expect(storm.weatherLabel).toBe('雷雨')
    expect(storm.weatherIcon).toBe('⛈️')

    const heavy = resolveAtmosphere(
      { seed: 7, time: { day: 45, hour: 16 }, location: 'rivervale', flags: { weatherOverride: 'heavy_rain' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'rivervale' },
    )
    expect(heavy.weatherLabel).toBe('大雨')
    expect(heavy.weatherIcon).toBe('🌧️')

    const light = resolveAtmosphere(
      { seed: 7, time: { day: 12, hour: 9 }, location: 'rivervale', flags: { weatherOverride: 'light_rain' } },
      { kind: 'settlement', indoor: false, lighting: 'bright', location: 'rivervale' },
    )
    expect(light.weatherLabel).toBe('小雨')
    expect(light.weatherIcon).toBe('🌦️')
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

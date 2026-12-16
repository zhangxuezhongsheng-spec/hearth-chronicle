import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DAYS_PER_SEASON, DAYS_PER_YEAR, MONTH_NAMES_BY_YEAR_LENGTH, resolveCalendar, stateCalendar } from '@/engine/calendar'
import { resolveAtmosphere, resolveWeather } from '@/engine/atmosphere'
import { evaluateNpcAge, evaluatePlayerAge, isCharacterAgingEnabled, markNpcMetPlayer, specialStoriesForNpc, syncWorldAges } from '@/engine/age'
import { advanceTime, newGame } from '@/engine/state'
import { registerNpc } from '@/engine/npcs'
import { ensureRelationship } from '@/engine/social'
import { npcs, namedNpcById } from '@/engine/data'
import { useGame } from '@/stores/game'
import worldbook from '../../data/worldbook/elondia.worldbook.json'
import { loreItems, pickLore, type Worldbook } from '@/narrator/lore'

describe('正式曆法與四季系統（120 天/年、30 天/季）', () => {
  it('正確計算第幾年、季節與季內日數', () => {
    expect(DAYS_PER_SEASON).toBe(30)
    expect(DAYS_PER_YEAR).toBe(120)

    expect(resolveCalendar(1)).toMatchObject({ year: 1, season: 'spring', seasonIndex: 0, dayOfSeason: 1 })
    expect(resolveCalendar(30)).toMatchObject({ year: 1, season: 'spring', seasonIndex: 0, dayOfSeason: 30 })
    expect(resolveCalendar(31)).toMatchObject({ year: 1, season: 'summer', seasonIndex: 1, dayOfSeason: 1 })
    expect(resolveCalendar(61)).toMatchObject({ year: 1, season: 'autumn', seasonIndex: 2, dayOfSeason: 1 })
    expect(resolveCalendar(91)).toMatchObject({ year: 1, season: 'winter', seasonIndex: 3, dayOfSeason: 1 })
    expect(resolveCalendar(120)).toMatchObject({ year: 1, month: 4, dayOfMonth: 30, season: 'winter', seasonIndex: 3, dayOfSeason: 30 })
    expect(resolveCalendar(121)).toMatchObject({ year: 2, month: 1, dayOfMonth: 1, season: 'spring', seasonIndex: 0, dayOfSeason: 1 })
  })

  it('支援 120 / 240 / 360 天年制並自動按量調整月份數與季節天數，且已收錄於世界書 UID 73', () => {
    expect(MONTH_NAMES_BY_YEAR_LENGTH[120]).toHaveLength(4)
    expect(MONTH_NAMES_BY_YEAR_LENGTH[240]).toHaveLength(8)
    expect(MONTH_NAMES_BY_YEAR_LENGTH[360]).toHaveLength(12)

    // 240 天制（8 個月，每季 2 個月・60 天）
    expect(resolveCalendar(31, undefined, 240)).toMatchObject({ year: 1, month: 2, dayOfMonth: 1, season: 'spring', monthName: '繁花月', daysPerSeason: 60, monthsPerYear: 8 })
    expect(resolveCalendar(61, undefined, 240)).toMatchObject({ year: 1, month: 3, dayOfMonth: 1, season: 'summer', monthName: '初陽月' })
    expect(resolveCalendar(241, undefined, 240)).toMatchObject({ year: 2, month: 1, dayOfMonth: 1, season: 'spring' })

    // 360 天制（12 個月，每季 3 個月・90 天）
    expect(resolveCalendar(91, undefined, 360)).toMatchObject({ year: 1, month: 4, dayOfMonth: 1, season: 'summer', monthName: '薰風月', daysPerSeason: 90, monthsPerYear: 12 })
    expect(resolveCalendar(331, undefined, 360)).toMatchObject({ year: 1, month: 12, dayOfMonth: 1, season: 'winter', monthName: '歲暮月' })
    expect(resolveCalendar(361, undefined, 360)).toMatchObject({ year: 2, month: 1, dayOfMonth: 1, season: 'spring' })

    // 世界書 UID 73 收錄完整曆法條目並可被關鍵字觸發
    const items = loreItems(worldbook as unknown as Worldbook, {}, [])
    const calEntry = items.find((e) => e.uid === 73)
    expect(calEntry).toBeDefined()
    expect(calEntry!.content).toContain('120 天／年')
    expect(calEntry!.content).toContain('240 天／年')
    expect(calEntry!.content).toContain('360 天／年')
    const picked = pickLore(items, { text: '河谷鎮的歷法與冬季下雪' }, { adult: false, budgetChars: 20000, playerName: '林恩' })
    expect(picked.triggered.some((e) => e.uid === 73)).toBe(true)
  })

  it('支援 seasonOverride 且河谷鎮冬季會出現降雪天氣', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 12345 })
    s.flags.seasonOverride = 'winter'
    const cal = stateCalendar(s)
    expect(cal.season).toBe('winter')

    const atm = resolveAtmosphere(s)
    expect(atm.season).toBe('winter')
    expect(atm.seasonLabel).toBe('冬季')

    // 抽樣整個冬季 30 天（每日早晚各一次），河谷鎮冬季隨機下雪但不會隨時都下雪
    let snowSlots = 0
    let nonSnowSlots = 0
    for (let d = 91; d <= 120; d++) {
      for (const h of [10, 20]) {
        const w = resolveWeather(s.seed, { day: d, hour: h }, 'rivervale', h === 20 ? 'night' : 'morning', undefined, 'winter')
        if (w === 'snow') snowSlots++
        else nonSnowSlots++
      }
    }
    expect(snowSlots).toBeGreaterThan(5)
    expect(nonSnowSlots).toBeGreaterThan(20)
  })
})

describe('主角與 NPC 動態年齡成長（含特殊角色鎖定規則）', () => {
  it('主角與普通隨機 NPC 每 120 天自動長 1 歲', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 77 })
    const pc = s.party[0]!
    expect(pc.age).toBe(20)
    expect(pc.baseAge).toBe(20)

    // 註冊一名普通隨機 NPC
    s.npcs ??= {}
    s.npcs['gen_villager_1'] = {
      id: 'gen_villager_1',
      name: '小安',
      race: 'human',
      gender: 'female',
      class: 'fighter',
      level: 1,
      location: 'rivervale',
      generated: true,
      appearance: '二十歲左右的農家女孩。',
      personality: '開朗',
      tags: ['commoner'],
      baseAge: 18,
    }
    syncWorldAges(s)
    expect(evaluateNpcAge(s, 'gen_villager_1').age).toBe(18)

    // 推進 120 天（2880 小時）
    advanceTime(s, 120 * 24)
    expect(s.time.day).toBe(121)
    expect(evaluatePlayerAge(s, pc).age).toBe(21)
    expect(pc.age).toBe(21)
    expect(evaluateNpcAge(s, 'gen_villager_1').age).toBe(19)
    expect(s.npcs!['gen_villager_1']!.age).toBe(19)
  })

  it('特殊角色在接觸主角前年齡完全凍結；認識主角後若無專屬特殊任務則自相識日起開始長歲', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 88 })
    // 找一位沒有綁定專屬特殊任務的具名特殊角色
    const noQuestDef = npcs.find((n) => specialStoriesForNpc(n.id).length === 0)!
    expect(noQuestDef).toBeTruthy()
    const bound = specialStoriesForNpc(noQuestDef.id)
    expect(bound.length).toBe(0)

    const rec = registerNpc(s, noQuestDef)
    syncWorldAges(s)
    const initAge = rec.baseAge!
    expect(evaluateNpcAge(s, noQuestDef.id).status).toBe('locked_unmet')

    // 未接觸主角前，即使過了 2 年（240 天），年齡仍然完全不變！
    advanceTime(s, 240 * 24)
    expect(evaluateNpcAge(s, noQuestDef.id).age).toBe(initAge)
    expect(rec.age).toBe(initAge)

    // 在第 241 天初次結識主角
    ensureRelationship(s, rec)
    expect(rec.metPlayerDay).toBe(241)
    expect(rec.ageStartDay).toBe(241)
    expect(evaluateNpcAge(s, noQuestDef.id).status).toBe('aging')
    expect(rec.age).toBe(initAge)

    // 再過 120 天（第 361 天）：正式長大 1 歲！
    advanceTime(s, 120 * 24)
    expect(evaluateNpcAge(s, noQuestDef.id).age).toBe(initAge + 1)
    expect(rec.age).toBe(initAge + 1)
  })

  it('有專屬特殊任務的特殊角色：認識主角後仍保持凍結，直到完成其專屬特殊任務當日起才開始長歲', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 99 })
    // 賽琳娜（npc_selene）綁定了專屬特殊任務
    const seleneDef = namedNpcById('npc_selene')!
    expect(seleneDef).toBeTruthy()
    const bound = specialStoriesForNpc(seleneDef.id)
    expect(bound.length).toBeGreaterThan(0)

    const rec = registerNpc(s, seleneDef)
    syncWorldAges(s)
    const initAge = rec.baseAge!

    // 過 150 天仍未相識 → 年齡不變
    advanceTime(s, 150 * 24)
    expect(evaluateNpcAge(s, seleneDef.id)).toMatchObject({ age: initAge, status: 'locked_unmet' })

    // 第 151 天結識主角，但尚未完成她的專屬特殊任務 → 繼續保持凍結！
    markNpcMetPlayer(s, seleneDef.id)
    expect(evaluateNpcAge(s, seleneDef.id).status).toBe('locked_quest')
    advanceTime(s, 240 * 24) // 又過兩年，任務還沒做完
    expect(evaluateNpcAge(s, seleneDef.id).age).toBe(initAge)
    expect(rec.age).toBe(initAge)

    // 在第 391 天把她的專屬特殊任務全部標記完成並同步年齡 → 解鎖，且當日不暴增歲數
    s.stories ??= {}
    for (const sid of bound) {
      s.stories[sid] = { id: sid, status: 'completed', started: { day: 151, hour: 9, minute: 0 }, done: [], log: [] }
    }
    syncWorldAges(s)
    expect(evaluateNpcAge(s, seleneDef.id)).toMatchObject({ age: initAge, status: 'aging', ageStartDay: 391 })

    // 完成任務滿 120 天後 → 正式長 1 歲！
    advanceTime(s, 120 * 24)
    expect(evaluateNpcAge(s, seleneDef.id).age).toBe(initAge + 1)
    expect(rec.age).toBe(initAge + 1)
  })

  it('支援設定「人物隨時間增長年齡」開關：關閉後全員年齡保持不變，並隨 240/360 天年制調整成長週期', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 101 })
    const pc = s.party[0]!
    expect(isCharacterAgingEnabled(s)).toBe(true)

    // 關閉人物年齡增長
    s.options.characterAging = false
    syncWorldAges(s)
    expect(isCharacterAgingEnabled(s)).toBe(false)

    // 推進 500 天後主角與普通 NPC 年齡仍完全不變
    advanceTime(s, 500 * 24)
    expect(evaluatePlayerAge(s, pc)).toMatchObject({ age: 20, status: 'paused' })
    expect(pc.age).toBe(20)

    // 重新開啟年齡增長並改為 240 天／年：500 天 = 2 年（20 + 2 = 22 歲）
    delete s.options.characterAging
    s.options.yearLengthDays = 240
    syncWorldAges(s)
    expect(evaluatePlayerAge(s, pc)).toMatchObject({ age: 22, status: 'aging', yearLengthDays: 240 })
    expect(pc.age).toBe(22)

    // 切為 360 天／年：500 天 = 1 年（20 + 1 = 21 歲）
    s.options.yearLengthDays = 360
    syncWorldAges(s)
    expect(evaluatePlayerAge(s, pc)).toMatchObject({ age: 21, status: 'aging', yearLengthDays: 360 })
    expect(pc.age).toBe(21)
  })
})

describe('實時時鐘加速倍速控制', () => {
  it('支援 1× / 2× / 4× / 8× 循環切換並自動解除暫停', () => {
    setActivePinia(createPinia())
    const game = useGame()
    expect(game.timeSpeed).toBe(1)

    game.toggleWorldPause()
    expect(game.worldPaused).toBe(true)
    game.cycleTimeSpeed()
    expect(game.timeSpeed).toBe(2)
    expect(game.worldPaused).toBe(false)

    game.cycleTimeSpeed()
    expect(game.timeSpeed).toBe(4)
    game.cycleTimeSpeed()
    expect(game.timeSpeed).toBe(8)
    game.cycleTimeSpeed()
    expect(game.timeSpeed).toBe(1)
  })
})

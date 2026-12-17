import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DAYS_PER_SEASON, DAYS_PER_YEAR, MONTH_NAMES_BY_YEAR_LENGTH, resolveCalendar, stateCalendar } from '@/engine/calendar'
import { resolveAtmosphere, resolveWeather } from '@/engine/atmosphere'
import { evaluateNpcAge, evaluatePlayerAge, inferBaseAge, isCharacterAgingEnabled, markNpcMetPlayer, setNpcAge, specialStoriesForNpc, syncWorldAges } from '@/engine/age'
import { advanceTime, newGame } from '@/engine/state'
import { generateNpc, registerNpc } from '@/engine/npcs'
import { Rng } from '@/engine/rng'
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

  it('特殊 NPC 年齡審計：長壽種真實年齡、頓號區間、年近五十、孩童與高齡長輩均推導準確', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 102 })
    // 長壽種實際年齡優先於外表年齡
    expect(evaluateNpcAge(s, 'npc_eve').age).toBe(150)
    expect(evaluateNpcAge(s, 'npc_finia_silverleaf').age).toBe(120)
    expect(evaluateNpcAge(s, 'npc_ilania').age).toBe(320)
    expect(evaluateNpcAge(s, 'npc_sylvie').age).toBe(180)
    expect(evaluateNpcAge(s, 'npc_amber').age).toBe(33)
    // 頓號區間、年近五十、孩童、高齡與特殊頭銜
    expect(evaluateNpcAge(s, 'npc_sister_agathe').age).toBe(28)
    expect(evaluateNpcAge(s, 'npc_alexei').age).toBe(48)
    expect(evaluateNpcAge(s, 'npc_doudou_child').age).toBe(7)
    expect(evaluateNpcAge(s, 'npc_lily_child').age).toBe(6)
    expect(evaluateNpcAge(s, 'npc_thorin_ironforge').age).toBe(280)
    expect(evaluateNpcAge(s, 'npc_ithrandil').age).toBe(980)
    expect(evaluateNpcAge(s, 'npc_cedric_special').age).toBe(64)
    expect(evaluateNpcAge(s, 'npc_raden_granny').age).toBe(72)
    expect(evaluateNpcAge(s, 'npc_keep_slave_1').age).toBe(62)
    expect(evaluateNpcAge(s, 'npc_aurelia_special').age).toBe(34)

    // 全 264 位具名 NPC 年齡均應為有限正整數且在合理區間內
    for (const def of npcs) {
      const ev = evaluateNpcAge(s, def.id, def)
      expect(Number.isInteger(ev.age)).toBe(true)
      expect(ev.age).toBeGreaterThanOrEqual(5)
      expect(ev.age).toBeLessThanOrEqual(1500)
    }
  })

  it('普通冒險者生成即寫入 baseAge 與當日 ageStartDay（後期新生成不會暴增歲數，且尊重種族與等級）', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 103 })
    // 推進到第 5 年（第 481 天）後再生成新冒險者
    advanceTime(s, 480 * 24)
    expect(s.time.day).toBe(481)

    const rng = new Rng(2026)
    const humanNovice = generateNpc(s, rng, { race: 'human', level: 1, kind: 'adventurer' }, 'adv')
    const elfVeteran = generateNpc(s, rng, { race: 'elf', level: 12, kind: 'adventurer' }, 'adv')
    const dwarfSmith = generateNpc(s, rng, { race: 'dwarf', level: 5, kind: 'commoner', occupation: '鐵匠' }, 'cmn')

    // 起始日必須是生成當日（481），不是第 1 天，所以立刻評估不會憑空 +4 歲
    expect(humanNovice.ageStartDay).toBe(481)
    expect(evaluateNpcAge(s, humanNovice.id).age).toBe(humanNovice.baseAge)
    expect(humanNovice.age).toBeGreaterThanOrEqual(18)
    expect(humanNovice.age).toBeLessThanOrEqual(32)

    // 長壽種精靈高階冒險者與矮人鐵匠年齡合理高於人類菜鳥
    expect(elfVeteran.age!).toBeGreaterThanOrEqual(80)
    expect(dwarfSmith.age!).toBeGreaterThanOrEqual(50)

    // 再過 120 天才正式長 1 歲
    advanceTime(s, 120 * 24)
    expect(evaluateNpcAge(s, humanNovice.id).age).toBe(humanNovice.baseAge! + 1)
  })

  it('玩家手動修改 NPC 年齡：支援具名與隨機 NPC、不污染靜態定義、同步隊伍且跨年正常續長', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 104 })
    const origStaticAge = namedNpcById('npc_aurelia_special')!.age

    // 推進 240 天後，對尚未登錄 state.npcs 的特殊角色手動改年齡為 27 歲
    advanceTime(s, 240 * 24)
    const ev1 = setNpcAge(s, 'npc_aurelia_special', 27)
    expect(ev1.age).toBe(27)
    expect(evaluateNpcAge(s, 'npc_aurelia_special').age).toBe(27)
    // 靜態 namedNpcs 定義絕不被污染
    expect(namedNpcById('npc_aurelia_special')!.age).toBe(origStaticAge)

    // 測試正在長歲的隨機 NPC 修改年齡後，當下立即變為目標歲數，過 120 天後從新歲數 +1
    const rng = new Rng(999)
    const adv = generateNpc(s, rng, { race: 'human', level: 3, kind: 'adventurer' }, 'adv')
    // 先放進隊伍以驗證同步
    s.party.push({ ...s.party[0]!, id: adv.id, name: adv.name, isPlayer: false, baseAge: adv.baseAge, age: adv.age, ageStartDay: adv.ageStartDay })
    const ev2 = setNpcAge(s, adv.id, 35)
    expect(ev2.age).toBe(35)
    expect(s.npcs![adv.id]!.age).toBe(35)
    expect(s.party.find((m) => m.id === adv.id)!.age).toBe(35)

    advanceTime(s, 120 * 24)
    expect(evaluateNpcAge(s, adv.id).age).toBe(36)
    expect(s.party.find((m) => m.id === adv.id)!.age).toBe(36)

    // 邊界鉗制測試
    expect(setNpcAge(s, adv.id, 0).age).toBe(1)
    expect(setNpcAge(s, adv.id, 99999).age).toBe(9999)
    expect(inferBaseAge({ id: 'test_x', appearance: '十六、七歲的少年' })).toBe(16)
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

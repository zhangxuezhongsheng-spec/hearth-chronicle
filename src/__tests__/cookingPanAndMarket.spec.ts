import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { migrate, newGame } from '@/engine/state'
import { classes } from '@/engine/data'
import {
  checkCookingVenue,
  cookingDiceAbilities,
  evaluatePanRound,
  summarizePanSession,
} from '@/engine/cookingDice'
import {
  buildSanitizedDishCondition,
  fallbackCookingEval,
  fallbackCookingResult,
  finalizeFreeCooking,
  isRationOrPreparedDish,
  listCookableIngredients,
  rollCookingCheck,
} from '@/engine/freeCooking'
import { ALL_FARMER_MOODS } from '@/engine/farmerPortraits'
import {
  buyFromVegetableMarket,
  listMarketGoods,
  listSpecialtyFoodGoods,
  sellToVegetableMarket,
} from '@/engine/vegetableMarket'
import { chooseLifePerk, lifeSkillProgress } from '@/engine/lifeSkills'
import { itemDef, npcs, enemies, itemRules } from '@/engine/data'
import { eatMealItem, ingredientFlavorBadge } from '@/engine/freeCooking'
import { lewdOf } from '@/engine/lewd'

function makeState() {
  return newGame({
    name: '試菜旅人',
    gender: 'male',
    race: 'human',
    classId: 'fighter',
    origin: 'adventurer',
    seed: 20261214,
  })
}

describe('平底鐵鍋三輪九骰（取前三多配對）、乾糧排除與肉鋪麵包房系統', () => {
  it('三大開火場景嚴格限制：野外／街道禁止，長休營地／酒館允許', () => {
    const s = makeState()
    expect(checkCookingVenue(s).ok).toBe(false)

    s.campSession = {
      place: 'camp',
      actionsLeft: 2,
      doneActions: [],
      diceGamesPlayed: 0,
      pendingBuffs: [],
      pendingNotes: [],
      startedDay: 1,
    }
    const campCheck = checkCookingVenue(s)
    expect(campCheck.ok).toBe(true)
    expect(campCheck.venue).toBe('camp')

    delete s.campSession
    s.location = 'rivervale'
    s.area = 'rivervale/tavern_in'
    const tavernCheck = checkCookingVenue(s)
    expect(tavernCheck.ok).toBe(true)
    expect(tavernCheck.venue).toBe('tavern')
  })

  it('乾糧與成品菜（如煙燻火腿排、圓麵包）嚴格禁止進入生食材清單，只留生材料與調料', () => {
    const s = makeState()
    s.inventory.push(
      { name: '乾糧', qty: 5 },
      { name: '煙燻火腿排', qty: 2 },
      { name: '熱騰騰麥香圓麵包', qty: 2 },
      { name: '新鮮番茄', qty: 2 },
      { name: '粗海鹽', qty: 2 },
    )
    expect(isRationOrPreparedDish('乾糧')).toBe(true)
    expect(isRationOrPreparedDish('煙燻火腿排')).toBe(true)
    expect(isRationOrPreparedDish('熱騰騰麥香圓麵包')).toBe(true)
    expect(isRationOrPreparedDish('新鮮番茄')).toBe(false)

    const pool = listCookableIngredients(s)
    const mainNames = pool.mains.map((x) => x.name)
    expect(mainNames).toContain('新鮮番茄')
    expect(mainNames).not.toContain('乾糧')
    expect(mainNames).not.toContain('煙燻火腿排')
    expect(mainNames).not.toContain('熱騰騰麥香圓麵包')
    expect(pool.seasonings.map((x) => x.name)).toContain('粗海鹽')
  })

  it('九骰取前三多配對：第一多主導菜系（猛火最多=爆炒），糊鍋擠進前三必糊且同時帶正面Buff與負面DEBUFF', () => {
    const s = makeState()
    const pc = s.party[0]!

    // 1. 猛火第一多（4顆猛火 + 3顆鮮味 + 2顆提香，無糊鍋）
    const fierceSummary = summarizePanSession([
      evaluatePanRound(1, [1, 1, 4]),
      evaluatePanRound(2, [1, 4, 2]),
      evaluatePanRound(3, [1, 4, 2]),
    ], pc, 1, { mainKindsCount: 3, seasoningCount: 2 })
    expect(fierceSummary.totalDiceRolled).toBe(9)
    expect(fierceSummary.fullNineDice).toBe(true)
    expect(fierceSummary.primaryFace).toBe(1)
    expect(fierceSummary.isFierceDominant).toBe(true)
    expect(fierceSummary.isScorchedTop3).toBe(false)
    expect(fierceSummary.top3.map((x) => x.face)).toEqual([1, 4, 2])

    const mains = [{ name: '帶皮五花肉', qty: 1 }, { name: '新鮮番茄', qty: 1 }]
    const seas = [{ name: '粗海鹽', qty: 1 }]
    const ev = fallbackCookingEval(mains, seas)
    const rollGood = rollCookingCheck(s, pc, ev.dc, { forcedNatural: 16, panSummary: fierceSummary })
    const dishGood = fallbackCookingResult(mains, seas, ev, rollGood, fierceSummary)
    expect(dishGood.name).toContain('猛火爆炒')

    // 2. 糊鍋擠進前三多（3顆猛火 + 3顆鮮味 + 2顆糊鍋 + 1顆提香 → 前三是 [4, 1, 6]）
    const scorchedSummary = summarizePanSession([
      evaluatePanRound(1, [1, 4, 6]),
      evaluatePanRound(2, [1, 4, 6]),
      evaluatePanRound(3, [1, 4, 2]),
    ], pc, 1, { mainKindsCount: 2, seasoningCount: 1 })
    expect(scorchedSummary.isScorchedTop3).toBe(true)
    expect(scorchedSummary.top3.some((t) => t.face === 6)).toBe(true)

    const rollScorched = rollCookingCheck(s, pc, ev.dc, { forcedNatural: 18, panSummary: scorchedSummary })
    const dishScorched = fallbackCookingResult(mains, seas, ev, rollScorched, scorchedSummary)
    expect(dishScorched.name).toContain('糊')
    const cond = buildSanitizedDishCondition(pc, dishScorched, mains, seas, rollScorched.degree, scorchedSummary)
    // 必同時具備正面增益（臨時生命 + 戰鬥屬性）與負面糊鍋 DEBUFF（check_penalty > 0）！
    expect(cond.def).toBeDefined()
    expect(cond.def!.combat_temp_hp).toBeGreaterThan(0)
    expect(Object.keys(cond.def!.combat_mods ?? {}).length).toBeGreaterThan(0)
    expect(cond.def!.check_penalty).toBeGreaterThan(0)
    expect(cond.def!.desc).toContain('DEBUFF')

    // 3. 只留純粹的重投骰子專精（1 → 2 → 3 → 4 次）
    const prog = lifeSkillProgress(pc, 'cooking')
    prog.level = 300
    expect(chooseLifePerk(pc, 'cooking', 'cook_50_reroll').ok).toBe(true)
    expect(cookingDiceAbilities(pc).rerollMax).toBe(1)
    expect(chooseLifePerk(pc, 'cooking', 'cook_100_reroll2').ok).toBe(true)
    expect(cookingDiceAbilities(pc).rerollMax).toBe(2)
    expect(chooseLifePerk(pc, 'cooking', 'cook_200_reroll3').ok).toBe(true)
    expect(cookingDiceAbilities(pc).rerollMax).toBe(3)
    expect(chooseLifePerk(pc, 'cooking', 'cook_300_master').ok).toBe(true)
    expect(cookingDiceAbilities(pc).rerollMax).toBe(4)
  })

  it('菜市場、晨光城肉鋪（霍克）與麵包房（梅莉）NPC、立繪與成品菜／生食材交易閉環', () => {
    expect(npcs.some((n) => n.id === 'npc_farmer_mai')).toBe(true)
    expect(npcs.some((n) => n.id === 'npc_farmer_qinghe')).toBe(true)
    expect(npcs.some((n) => n.id === 'npc_butcher_hawk')).toBe(true)
    expect(npcs.some((n) => n.id === 'npc_bakery_meli')).toBe(true)

    const root = resolve(process.cwd())
    for (const mood of ALL_FARMER_MOODS) {
      expect(existsSync(resolve(root, 'public/portraits/farmer_mai', `${mood}.webp`))).toBe(true)
      expect(existsSync(resolve(root, 'public/portraits/farmer_qinghe', `${mood}.webp`))).toBe(true)
    }
    expect(existsSync(resolve(root, 'public/portraits/shop_keepers/butcher_hawk.webp'))).toBe(true)
    expect(existsSync(resolve(root, 'public/portraits/shop_keepers/bakery_meli.webp'))).toBe(true)
    expect(existsSync(resolve(root, 'src/assets/portraits/npc_butcher_hawk.webp'))).toBe(true)
    expect(existsSync(resolve(root, 'src/assets/portraits/npc_bakery_meli.webp'))).toBe(true)

    const s = makeState()
    s.money_cc = 300
    expect(listMarketGoods(s, 'npc_farmer_mai').length).toBeGreaterThanOrEqual(12)
    expect(listMarketGoods(s, 'npc_farmer_qinghe').length).toBeGreaterThanOrEqual(10)
    expect(listSpecialtyFoodGoods(s, 'butcher', 'prepared').length).toBeGreaterThanOrEqual(4)
    expect(listSpecialtyFoodGoods(s, 'bakery', 'prepared').length).toBeGreaterThanOrEqual(4)
    expect(itemDef('煙燻火腿排')?.use?.condition).toBe('fed_well')
    expect(itemDef('奶油蘑菇焗派')?.use?.condition).toBe('fed_fine')

    expect(buyFromVegetableMarket(s, 'npc_butcher_hawk', '煙燻火腿排', 1).ok).toBe(true)
    expect(buyFromVegetableMarket(s, 'npc_bakery_meli', '熱騰騰麥香圓麵包', 1).ok).toBe(true)
    expect(buyFromVegetableMarket(s, 'npc_farmer_mai', '新鮮番茄', 2).ok).toBe(true)
    expect(buyFromVegetableMarket(s, 'npc_farmer_qinghe', '粗海鹽', 1).ok).toBe(true)
    expect(sellToVegetableMarket(s, 'npc_farmer_mai', '新鮮番茄', 1).ok).toBe(true)

    const pc = s.party[0]!
    const mains = [{ name: '新鮮番茄', qty: 1 }]
    const seas = [{ name: '粗海鹽', qty: 1 }]
    const ev = fallbackCookingEval(mains, seas)
    const summary = summarizePanSession([
      evaluatePanRound(1, [1, 2, 3]),
      evaluatePanRound(3, [1, 4, 5]),
    ], pc, 1, { mainKindsCount: 1, seasoningCount: 1 })
    const rollOut = rollCookingCheck(s, pc, ev.dc, { forcedNatural: 15, panSummary: summary })
    const res = finalizeFreeCooking(s, pc, mains, seas, ev, rollOut, fallbackCookingResult(mains, seas, ev, rollOut, summary), {
      panSummary: summary,
      venueFeeCc: 3,
    })
    expect(res.conditionDef?.clears).toBe('long_rest')
  })

  it('怪物掉落魔物素材（烹飪×煉金兩用）、魔法店與成人用品店上架、慾望料理食用觸發原生慾望系統', () => {
    // 1. 怪物掉落表驗證
    const enemyDropExpects: [string, string][] = [
      ['slime', '彈牙史萊姆果凍核'],
      ['plains_boar', '油花野豬腩肉'],
      ['reef_crab', '飽滿岸礁蟹肉'],
      ['myconid', '熒光孢子傘肉'],
      ['ember_salamander', '熾熱火蜥尾肉'],
      ['frost_wyvern', '霜焰飛龍里脊'],
      ['abyssal_tentacle', '彈滑觸手吸盤段'],
      ['lp_aphro_slime', '粉紅媚膠蜜凍'],
      ['lp_succ_dancer', '魅魔歡愉糖霜'],
    ]
    for (const [eid, item] of enemyDropExpects) {
      const e = enemies[eid]
      expect(e, `enemy ${eid} should exist`).toBeDefined()
      expect(e!.loot?.some((l) => l.item === item), `${eid} should drop ${item}`).toBe(true)
      expect(itemDef(item), `item ${item} should exist`).toBeDefined()
    }

    // 2. 4 條魔物煉金配方驗證
    for (const recName of ['魔物凝膠回復膏', '夜光水母明目劑', '熔岩火蜥狂熱酒', '桃粉歡愉秘釀']) {
      expect(itemDef(recName)?.recipe?.craft).toBe('alchemy')
    }

    // 3. 特定商店上架標籤驗證（magic 奇幻食材／adult_shop 慾望食材）
    expect(itemRules.items.filter((i) => i.tags.includes('magic') && i.tags.includes('fantasy_cook')).length).toBeGreaterThanOrEqual(4)
    expect(itemRules.items.filter((i) => i.tags.includes('adult_shop') && (i.tags.includes('lust_cook_arouse') || i.tags.includes('lust_cook_stamina'))).length).toBeGreaterThanOrEqual(5)

    // 4. 魔物／奇幻／慾望徽章分類與實際炒菜→食用觸發原生 lewd 指標！
    const s = makeState()
    const pc = s.party[0]!
    s.inventory.push(
      { name: '彈滑觸手吸盤段', qty: 2 },
      { name: '春宵玫瑰媚蜜', qty: 2 },
      { name: '純白濃醇魔乳', qty: 2 },
      { name: '清心冰薄荷露', qty: 2 },
      { name: '油花野豬腩肉', qty: 2 },
      { name: '星輝魔法鹽晶', qty: 2 },
    )
    expect(ingredientFlavorBadge('油花野豬腩肉')).toBe('monster')
    expect(ingredientFlavorBadge('星輝魔法鹽晶')).toBe('fantasy')
    expect(ingredientFlavorBadge('春宵玫瑰媚蜜')).toBe('lust_arouse')
    expect(ingredientFlavorBadge('清心冰薄荷露')).toBe('lust_stamina')

    const pool = listCookableIngredients(s)
    expect(pool.mains.some((x) => x.name === '彈滑觸手吸盤段')).toBe(true)
    expect(pool.mains.some((x) => x.name === '純白濃醇魔乳')).toBe(true)
    expect(pool.seasonings.some((x) => x.name === '春宵玫瑰媚蜜')).toBe(true)
    expect(pool.seasonings.some((x) => x.name === '清心冰薄荷露')).toBe(true)

    // 炒一道催情料理並吃下：驗證淫亂／敏感上升且戰鬥慾望上限呈現負倍率催情效果
    const beforeLewd = { ...lewdOf(pc) }
    const mainsA = [{ name: '彈滑觸手吸盤段', qty: 1 }]
    const seasA = [{ name: '春宵玫瑰媚蜜', qty: 1 }]
    const evA = fallbackCookingEval(mainsA, seasA)
    const sumA = summarizePanSession([evaluatePanRound(1, [1, 1, 2]), evaluatePanRound(3, [1, 4, 2])], pc, 1)
    const rollA = rollCookingCheck(s, pc, evA.dc, { forcedNatural: 17, panSummary: sumA })
    const resA = finalizeFreeCooking(s, pc, mainsA, seasA, evA, rollA, fallbackCookingResult(mainsA, seasA, evA, rollA, sumA), { panSummary: sumA })
    expect(resA.conditionDef?.combat_lust_max).toBeLessThan(0)
    const eatA = eatMealItem(s, resA.dishName, pc.id)
    expect(eatA.ok).toBe(true)
    expect(lewdOf(pc).lewdness).toBeGreaterThan(beforeLewd.lewdness)
    expect(lewdOf(pc).sensitivity).toBeGreaterThan(beforeLewd.sensitivity)

    // 炒一道穩心抗慾料理並吃下：驗證戰鬥慾望上限為正倍率（+15%～+20%）且忍耐提升
    const beforeEnd = lewdOf(pc).endurance
    const mainsB = [{ name: '純白濃醇魔乳', qty: 1 }]
    const seasB = [{ name: '清心冰薄荷露', qty: 1 }]
    const evB = fallbackCookingEval(mainsB, seasB)
    const sumB = summarizePanSession([evaluatePanRound(1, [5, 5, 4]), evaluatePanRound(3, [5, 2, 4])], pc, 1)
    const rollB = rollCookingCheck(s, pc, evB.dc, { forcedNatural: 17, panSummary: sumB })
    const resB = finalizeFreeCooking(s, pc, mainsB, seasB, evB, rollB, fallbackCookingResult(mainsB, seasB, evB, rollB, sumB), { panSummary: sumB })
    expect(resB.conditionDef?.combat_lust_max).toBeGreaterThan(0)
    const eatB = eatMealItem(s, resB.dishName, pc.id)
    expect(eatB.ok).toBe(true)
    expect(lewdOf(pc).endurance).toBeGreaterThan(beforeEnd)
  })

  it('npcs.json 全部 NPC 不得含非法職業 commoner，且 migrate() 能自動自癒受污染舊存檔並正常讀檔', () => {
    const invalid = npcs.filter((n) => n.class && !classes[n.class])
    expect(invalid.map((n) => `${n.id}:${n.class}`)).toEqual([])

    // 模擬舊存檔內殘留老麥／青禾／霍克／梅莉 class: 'commoner' 的壞檔
    const legacy = newGame({ name: '老存檔', race: 'human', classId: 'fighter', seed: 99 })
    legacy.npcs = {
      npc_farmer_mai: { id: 'npc_farmer_mai', name: '老麥', race: 'human', gender: 'male', class: 'commoner', kind: 'commoner', level: 1, location: 'rivervale', hire_cc: 0, personality: '' },
      npc_farmer_qinghe: { id: 'npc_farmer_qinghe', name: '青禾', race: 'human', gender: 'female', class: 'commoner', kind: 'commoner', level: 1, location: 'dawnlight', hire_cc: 0, personality: '' },
      npc_butcher_hawk: { id: 'npc_butcher_hawk', name: '霍克', race: 'human', gender: 'male', class: 'commoner', kind: 'commoner', level: 2, location: 'dawnlight', hire_cc: 0, personality: '' },
      npc_bakery_meli: { id: 'npc_bakery_meli', name: '梅莉', race: 'human', gender: 'female', class: 'commoner', kind: 'commoner', level: 1, location: 'dawnlight', hire_cc: 0, personality: '' },
    }
    expect(() => migrate(legacy)).not.toThrow()
    for (const id of ['npc_farmer_mai', 'npc_farmer_qinghe', 'npc_butcher_hawk', 'npc_bakery_meli']) {
      expect(legacy.npcs[id]!.class).toBe('')
    }
  })
})

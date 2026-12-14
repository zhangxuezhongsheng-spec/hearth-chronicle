import { describe, expect, it } from 'vitest'
import { newGame, migrate } from '@/engine/state'
import { companionRules } from '@/engine/data'
import {
  addFocusStar,
  availableFocusStars,
  chooseLifePerk,
  ensureLifeSkills,
  gainLifeSkillXp,
  LIFE_MILESTONES,
  LIFE_SKILL_DEFS,
  LIFE_SKILL_IDS,
  lifeBuyDiscount,
  lifeCheckBonus,
  lifeCraftRarityBonus,
  lifeHasAdvantage,
  lifeSellBonus,
  lifeSkillLevel,
  lowTierXpMultiplier,
  respecLifeSkill,
  xpForNextLifeLevel,
} from '@/engine/lifeSkills'
import { craftPlan, salvageGear } from '@/engine/craft'
import {
  adjustedCookingDc,
  eatMealItem,
  fallbackCookingEval,
  finalizeFreeCooking,
  parseCookingEval,
  rollCookingCheck,
  savePrivateCookingRecipe,
} from '@/engine/freeCooking'
import { castFishingLine, fishingSpotOf } from '@/engine/fishing'
import { enterLocation } from '@/engine/grid'

function makeTestState(loc = 'rivervale') {
  const s = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: loc })
  enterLocation(s, loc)
  return s
}

describe('生活技能熟練度系統（0～300 騎砍2軌道）', () => {
  it('共 11 項技能且每項都有 50/100/150/200/250/300 六檔專精', () => {
    expect(LIFE_SKILL_IDS).toHaveLength(11)
    for (const id of LIFE_SKILL_IDS) {
      const def = LIFE_SKILL_DEFS[id]
      expect(def).toBeTruthy()
      for (const ms of LIFE_MILESTONES) {
        expect(def.perks.filter((p) => p.milestone === ms).length).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it('經驗曲線嚴格前快後慢，且低階動作有衰減、專注星可加速', () => {
    const sum = (a: number, b: number) => {
      let t = 0
      for (let i = a; i < b; i++) t += xpForNextLifeLevel(i)
      return t
    }
    const s0 = sum(0, 50)
    const s1 = sum(50, 100)
    const s2 = sum(100, 150)
    const s5 = sum(250, 300)
    expect(s0).toBeLessThan(s1)
    expect(s1).toBeLessThan(s2)
    expect(s2).toBeLessThan(s5)
    expect(s5 / s0).toBeGreaterThan(20)
    expect(lowTierXpMultiplier(10, 1)).toBe(1)
    expect(lowTierXpMultiplier(200, 1)).toBeLessThan(0.5)

    const s = makeTestState()
    const pc = s.party[0]!
    expect(availableFocusStars(pc)).toBeGreaterThanOrEqual(4)
    expect(addFocusStar(pc, 'forging')).toBe(true)
    const r = gainLifeSkillXp(pc, 'forging', 200, { actionTier: 1 })
    expect(r.gainedXp).toBe(300) // 1 星 = x1.5
    expect(r.afterLevel).toBeGreaterThan(r.beforeLevel)
  })

  it('數值保守：每 60 點檢定 +1、優勢嚴格分檔、交易價差不破經濟', () => {
    expect(lifeCheckBonus(0)).toBe(0)
    expect(lifeCheckBonus(60)).toBe(1)
    expect(lifeCheckBonus(300)).toBe(5)
    expect(lifeHasAdvantage(149, 10)).toBe(false)
    expect(lifeHasAdvantage(150, 10)).toBe(true)
    expect(lifeHasAdvantage(150, 12)).toBe(false)
    expect(lifeHasAdvantage(250, 14)).toBe(true)
    expect(lifeHasAdvantage(250, 15)).toBe(false)

    const s = makeTestState()
    const pc = s.party[0]!
    ensureLifeSkills(pc).skills.trading.level = 300
    expect(lifeBuyDiscount(s)).toBeCloseTo(0.09, 4)
    expect(lifeSellBonus(s)).toBeCloseTo(0.12, 4)
  })

  it('舊存檔工藝等級自動無損換算成熟練度', () => {
    const s = makeTestState()
    const pc = s.party[0]!
    delete pc.lifeSkills
    pc.crafts = { smithing: { level: 3, xp: 0 }, tailoring: { level: 5, xp: 0 } }
    migrate(s)
    expect(lifeSkillLevel(pc, 'forging')).toBe(100)
    expect(lifeSkillLevel(pc, 'tailoring_jewel')).toBe(200)
  })

  it('鍛造專精實測：輕便鐵砧免工具、精打細算省料、無圖盲打降 DC、輔料引紋與輔料進化、舊鐵回爐拆解與洗點', () => {
    const s = makeTestState()
    const pc = s.party[0]!
    const ls = ensureLifeSkills(pc)
    ls.skills.forging.level = 250
    // 先算未點精打細算前雙手巨劍的耗材
    const beforeFrugal = craftPlan(s, 'greatsword', 'steel', [], pc)
    // 領悟 50 輕便鐵砧、150 精打細算、200 輔料進化
    expect(chooseLifePerk(pc, 'forging', 'forge_50_anvil').ok).toBe(true)
    expect(chooseLifePerk(pc, 'forging', 'forge_150_frugal').ok).toBe(true)
    expect(chooseLifePerk(pc, 'forging', 'forge_200_aux_match').ok).toBe(true)

    // 即使行囊沒有工具組，也能製造 3 階材料（免隨身工具）
    const plan = craftPlan(s, 'greatsword', 'steel', [], pc)
    expect(plan.tool?.tier).toBeGreaterThanOrEqual(2)
    expect(plan.tool?.source).toContain('輕便鐵砧')
    // 雙手巨劍原耗材 ≥4，精打細算減免 1 份
    if (beforeFrugal.units >= 4) expect(plan.units).toBe(beforeFrugal.units - 1)

    // 輔料進化（同階 +15%）生效
    const bonusMatch = lifeCraftRarityBonus(pc, 'smithing', { hasAux: true, sameTierAux: true })
    const bonusDiff = lifeCraftRarityBonus(pc, 'smithing', { hasAux: true, sameTierAux: false })
    expect(bonusMatch - bonusDiff).toBeCloseTo(0.15, 4)

    // 洗點後改選 50 舊鐵回爐並拆解舊裝備
    s.money_cc = 500
    expect(respecLifeSkill(s, pc, 'forging').ok).toBe(true)
    expect(chooseLifePerk(pc, 'forging', 'forge_50_salvage').ok).toBe(true)
    s.inventory.push({ name: '鐵長劍', qty: 1 })
    const invBefore = s.inventory.length
    const rep = salvageGear(s, '鐵長劍')
    expect(rep.outcome.summary).toContain('拆解')
    expect(s.inventory.length).toBeGreaterThanOrEqual(invBefore - 1)
  })
})

describe('AI 自由烹飪小遊戲與垂釣小遊戲閉環', () => {
  it('缺鹽番茄炒蛋：AI 評審定 DC → 擲骰出菜 → 產生真實長休狀態 → 食用生效', () => {
    const s = makeTestState('rivervale')
    const pc = s.party[0]!
    s.inventory.push({ name: '生肉', qty: 3 })

    // 沒放鹽時缺調料 DC 升高
    const ev = fallbackCookingEval([{ name: '生肉', qty: 1 }], [], '大火快炒')
    expect(ev.missingSeasoning).toBe(true)
    expect(ev.dc).toBeGreaterThanOrEqual(12)

    // AI 回傳 JSON 解析正常
    const aiEv = parseCookingEval('{"dc":13,"verdict":"沒放鹽火候偏難","dishHint":"無鹽炒肉","missingSeasoning":true,"chaosStew":false}', [{ name: '生肉', qty: 1 }], [])
    expect(aiEv.dc).toBe(13)
    expect(aiEv.fromAi).toBe(true)

    // 選取烹飪專精（Lv.50 手疾眼快 + Lv.200 私房收錄）
    ensureLifeSkills(pc).skills.cooking.level = 200
    expect(chooseLifePerk(pc, 'cooking', 'cook_50_reroll').ok).toBe(true)
    expect(chooseLifePerk(pc, 'cooking', 'cook_200_book').ok).toBe(true)
    const adj = adjustedCookingDc(pc, aiEv, [{ name: '生肉', qty: 1 }], [])
    expect(adj.dc).toBe(13)

    const rolled = rollCookingCheck(s, pc, adj.dc, { forcedNatural: 15 })
    expect(rolled.degree).toBe('success')

    const dish = finalizeFreeCooking(
      s,
      pc,
      [{ name: '生肉', qty: 1 }],
      [],
      aiEv,
      rolled,
      JSON.stringify({
        name: '忘了加鹽的嫩煎肉排',
        desc: '焦香撲鼻，只是少了一撮鹽巴。',
        course: 'main',
        temp_hp: 999, // 測試程式安全上限鉗制！
        combat_mod: { key: 'hit', value: 99 }, // 測試戰鬥加值鉗制！
      }),
    )
    expect(dish.dishName).toBe('忘了加鹽的嫩煎肉排')
    expect(dish.conditionDef?.combat_temp_hp).toBeLessThanOrEqual(11)
    expect(dish.conditionDef?.combat_mods?.hit).toBe(1)
    expect(dish.conditionDef?.clears).toBe('long_rest')
    expect(dish.conditionId && companionRules.conditions[dish.conditionId]).toBeTruthy()

    // 收錄私房食譜
    expect(savePrivateCookingRecipe(s, pc, { name: dish.dishName, mains: [{ name: '生肉', qty: 1 }], seasonings: [] }).ok).toBe(true)

    // 食用料理掛載狀態
    const eaten = eatMealItem(s, dish.dishName)
    expect(eaten.ok).toBe(true)
    expect(pc.status).toContain(dish.conditionId)
  })

  it('河谷鎮垂釣小遊戲：釣起鮮魚入包並漲垂釣與狩獵熟練度', () => {
    const s = makeTestState('rivervale')
    const spot = fishingSpotOf(s)
    expect(spot).not.toBeNull()
    expect(spot!.biome).toBe('river')

    const res = castFishingLine(s, { timingBonus: 2, forcedNatural: 18 })
    expect(res.caughtName).toBeTruthy()
    expect(res.xpGained).toBeGreaterThan(0)
    expect(lifeSkillLevel(s.party[0]!, 'fishing_hunting')).toBeGreaterThan(0)
  })
})

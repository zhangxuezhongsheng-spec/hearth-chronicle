import { describe, expect, it } from 'vitest'
import { newGame, addItem } from '@/engine/state'
import {
  createSmithingSim,
  evaluateHeatUniformity,
  flipWorkpiece,
  overallForgeProgress,
  pumpBellows,
  rollSmithingOutcomeDice,
  settleSmithingSession,
  smithingDiceProfileFor,
  strikeAnvil,
  summarizeSmithingPerformance,
  TEMP_IDEAL_MAX,
  TEMP_IDEAL_MIN,
  TEMP_OVERHEAT,
  tickAnvilCooling,
  tickHeatingStep,
} from '@/engine/smithingMinigame'
import { enterLocation } from '@/engine/grid'

describe('天國拯救 2 風格打鐵小遊戲（燒鐵 → 鐵砧敲打 → 表現決定骰子特效）', () => {
  it('燒鐵階段：只燒一處會溫差過大，拉風箱並移動鐵胚輪流烤 5 段才能達成高均勻熾紅度', () => {
    const sim = createSmithingSim('longsword')
    // 1. 停在正中不動猛吹風，中段過熱而兩端仍涼
    for (let i = 0; i < 90; i++) {
      if (i % 15 === 0) pumpBellows(sim, 0.7)
      tickHeatingStep(sim, 0.08, 1.1)
    }
    const uneven = evaluateHeatUniformity(sim.temps)
    expect(uneven.spread).toBeGreaterThan(150)

    // 2. 新開一局，輪流把 5 段移過爐心並適度拉風箱
    const simEven = createSmithingSim('longsword')
    const offsets = [-2, -1, 0, 1, 2, 1, 0, -1, -2, 0]
    for (const off of offsets) {
      simEven.forgeOffset = off
      pumpBellows(simEven, 0.48)
      for (let k = 0; k < 14; k++) tickHeatingStep(simEven, 0.08, 1.1)
    }
    const evenEval = evaluateHeatUniformity(simEven.temps)
    expect(evenEval.avgTemp).toBeGreaterThanOrEqual(TEMP_IDEAL_MIN - 80)
    expect(evenEval.score).toBeGreaterThanOrEqual(75)
    expect(simEven.bestHeatScore).toBeGreaterThanOrEqual(75)
  })

  it('打鐵階段：熾紅踩準節拍爆發最大火花，原地連敲同一點或冷鐵敲擊火花大幅縮水且需翻面', () => {
    const sim = createSmithingSim('longsword')
    sim.temps = [860, 860, 860, 860, 860]
    sim.bestHeatScore = 96

    // 精準踩拍敲擊第 0 段：大火花、完美重錘
    const perfect = strikeAnvil(sim, 0, 0.98)
    expect(perfect.quality).toBe('perfect')
    expect(perfect.sparkIntensity).toBeGreaterThanOrEqual(85)
    expect(perfect.sparkCount).toBeGreaterThanOrEqual(45)

    // 故意在同一段原地連敲到第 3 次：觸發原地死敲懲罰，火花與品質顯著下降
    strikeAnvil(sim, 0, 0.95)
    const repeated = strikeAnvil(sim, 0, 0.95)
    expect(repeated.repeatedSpot).toBe(true)
    expect(repeated.sparkIntensity).toBeLessThan(perfect.sparkIntensity)

    // 翻面後敲反面並檢查冷鐵行為
    const nextSide = flipWorkpiece(sim)
    expect(nextSide).toBe('back')
    sim.temps = [220, 220, 220, 220, 220]
    const coldHit = strikeAnvil(sim, 2, 0.98)
    expect(coldHit.quality).toBe('cold')
    expect(coldHit.sparkCount).toBeLessThanOrEqual(6)

    // 確認自然降溫會隨時間冷卻（10 秒後從 880°C 降至 800°C 以下）
    sim.temps = [880, 880, 880, 880, 880]
    for (let i = 0; i < 100; i++) tickAnvilCooling(sim, 0.1)
    expect(sim.temps[0]!).toBeLessThan(800)
  })

  it('最終評級決定專屬骰子效果：S/A 級給雙骰優勢＋加值＋放寬大成功，D 級給雙骰劣勢＋減值', () => {
    // 打造一場 S 級完美表現
    const simS = createSmithingSim('longsword')
    simS.temps = [855, 860, 850, 858, 862]
    simS.bestHeatScore = 97
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        simS.temps[seg] = 860
        strikeAnvil(simS, seg, 0.96)
      }
    }
    flipWorkpiece(simS)
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        simS.temps[seg] = 860
        strikeAnvil(simS, seg, 0.96)
      }
    }
    expect(overallForgeProgress(simS)).toBe(100)
    const perfS = summarizeSmithingPerformance(simS)
    expect(perfS.grade).toBe('S')
    expect(perfS.profile.rollMode).toBe('advantage')
    expect(perfS.profile.diceCount).toBe(2)
    expect(perfS.profile.rollBonus).toBe(5)
    expect(perfS.profile.critThreshold).toBe(18)
    expect(perfS.profile.finishBonus.masterworkMod).toBe(true)

    // 打造一場 D 級災難表現（過燒 + 冷錘亂敲）
    const simD = createSmithingSim('longsword')
    simD.bestHeatScore = 30
    simD.overheatPenalty = 24
    simD.temps = [240, 240, 240, 240, 240]
    for (let i = 0; i < 4; i++) strikeAnvil(simD, 2, 0.15)
    const perfD = summarizeSmithingPerformance(simD)
    expect(perfD.grade).toBe('D')
    expect(perfD.profile.rollMode).toBe('disadvantage')
    expect(perfD.profile.diceCount).toBe(2)
    expect(perfD.profile.rollBonus).toBeLessThan(0)

    // 驗證擲骰結果與優劣勢取值正確
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 4242 })
    const rollS = rollSmithingOutcomeDice(s, smithingDiceProfileFor('S'), 2, 12)
    expect(rollS.naturals).toHaveLength(2)
    expect(rollS.chosenNatural).toBe(Math.max(...rollS.naturals))
    const rollD = rollSmithingOutcomeDice(s, smithingDiceProfileFor('D'), 2, 12)
    expect(rollD.naturals).toHaveLength(2)
    expect(rollD.chosenNatural).toBe(Math.min(...rollD.naturals))
  })

  it('真實鍛造與演練模式均可完整結算並寫入背包／熟練度，且與原有鍛造系統並存', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 7788 })
    enterLocation(s, 'rivervale')
    // 給足鍛造等級、隨身鍛造工具與 1 階鐵錠
    const pc = s.party[0]!
    ;(pc.crafts ??= {}).smithing = { level: 2, xp: 0 }
    addItem(s.inventory, '隨身鍛造工具', 1)
    addItem(s.inventory, '鐵礦石', 10)
    s.money_cc = 500

    // 1. 演練模式不耗鐵礦石與金錢，只漲鍛造熟練度
    const simPractice = createSmithingSim('dagger')
    simPractice.temps = [850, 850, 850, 850, 850]
    simPractice.bestHeatScore = 90
    for (let seg = 0; seg < 5; seg++) strikeAnvil(simPractice, seg, 0.92)
    const ironBefore = s.inventory.find((i) => i.name === '鐵礦石')?.qty ?? 0
    const pRes = settleSmithingSession(
      s,
      { mode: 'practice', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {} },
      simPractice,
    )
    expect(pRes.mode).toBe('practice')
    expect(pRes.lifeXpGained).toBeGreaterThan(0)
    expect(s.inventory.find((i) => i.name === '鐵礦石')?.qty).toBe(ironBefore)

    // 2. 真實鍛造模式（S 級強制給高骰大成功）：真正鍛出帶精工錘紋的匕首進背包！
    const simReal = createSmithingSim('dagger')
    simReal.temps = [860, 860, 860, 860, 860]
    simReal.bestHeatScore = 98
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        simReal.temps[seg] = 860
        strikeAnvil(simReal, seg, 0.97)
      }
    }
    flipWorkpiece(simReal)
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        simReal.temps[seg] = 860
        strikeAnvil(simReal, seg, 0.97)
      }
    }
    const rRes = settleSmithingSession(
      s,
      { mode: 'real', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {}, wish: '爐火試鋒刃' },
      simReal,
      {
        naturals: [18, 12],
        chosenNatural: 18,
        discardedNatural: 12,
        baseModifier: 4,
        minigameBonus: 5,
        totalModifier: 9,
        total: 27,
        dc: 12,
        degree: 'critical',
        expandedCritTriggered: true,
      },
    )
    expect(rRes.mode).toBe('real')
    expect(rRes.performance.grade).toBe('S')
    expect(rRes.itemsGained.length).toBeGreaterThanOrEqual(1)
    const forgedName = rRes.itemsGained[0]!.name
    expect(forgedName.startsWith('爐火試鋒刃')).toBe(true)
    const createdGear = s.customItems?.[forgedName]?.gear
    expect(createdGear).toBeDefined()
    // S 級精工錘紋武器傷害 +1 且品質躍升（自然 common → 大成功 uncommon → S 級再升至 rare！）
    expect(createdGear?.enchants?.mods?.damage).toBeGreaterThanOrEqual(1)
    expect(rRes.report?.outcome.tags).toContain('打鐵小遊戲')
    expect(TEMP_IDEAL_MAX).toBeLessThan(TEMP_OVERHEAT)
  })
})

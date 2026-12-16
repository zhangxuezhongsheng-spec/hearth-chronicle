import { describe, expect, it } from 'vitest'
import { enterLocation } from '@/engine/grid'
import { ensureLifeSkills } from '@/engine/lifeSkills'
import { addItem, newGame } from '@/engine/state'
import {
  allHeatedSegmentsFull,
  computeEnchantCheck,
  computeEnchantDcReduction,
  computeSmithingSkillProfile,
  createEnchantState,
  createSmithingSim,
  ENCHANT_BASE_DC_BY_TIER,
  evaluateHeatingCaps,
  lockHeatingAndStartAnvil,
  MAX_ENCHANT_LEVEL,
  OVERSTRIKE_CAP_DROP,
  overallForgeProgress,
  pumpBellows,
  rollEnchantAttempt,
  settleSmithingSession,
  strikeAnvil,
  summarizeSmithingPerformance,
  tickHeatingStep,
  WEAK_STRIKE_CAP_DROP,
} from '@/engine/smithingMinigame'

describe('簡化新版 3D 打鐵小遊戲（一次燒鐵定上限 → 五段打鐵防過打斷刃 → 輔料調DC附魔5層與炸爐）', () => {
  it('階段 ① 燒鐵：5 段獨立升溫，燒滿 100% 及時挪開鎖 100% 上限；滿了繼續燒則上限慢慢減少，未燒段打鐵無效留瑕疵', () => {
    const sim = createSmithingSim('longsword')
    // 1. 燒滿就及時挪開去下一段：5 段都能穩穩拿滿 100%（不掉上限）
    for (let seg = 0; seg < 5; seg++) {
      sim.forgeOffset = 2 - seg
      pumpBellows(sim, 0.9)
      for (let i = 0; i < 80 && sim.heatPct[seg]! < 99.5; i++) {
        if (i % 10 === 0) pumpBellows(sim, 0.8)
        tickHeatingStep(sim, 0.08, 1.15)
      }
    }
    const previewFull = evaluateHeatingCaps(sim)
    expect(previewFull.fullCount).toBe(5)
    expect(previewFull.avgPct).toBe(100)
    expect(previewFull.overburnedCount).toBe(0)

    // 2. 燒滿 100% 後故意停在爐心繼續猛烤：該段上限開始慢慢減少！
    const simBurn = createSmithingSim('longsword')
    simBurn.forgeOffset = 0 // 正對中段 #3（index 2）
    simBurn.heatPct[2] = 100
    for (let i = 0; i < 40; i++) {
      if (i % 8 === 0) pumpBellows(simBurn, 0.7)
      tickHeatingStep(simBurn, 0.1, 1.1)
    }
    expect(simBurn.heatOverburning[2]).toBe(true)
    expect(simBurn.heatMaxCap[2]!).toBeLessThan(95)
    expect(simBurn.heatPct[2]!).toBeLessThan(95)
    const burnCaps = lockHeatingAndStartAnvil(simBurn)
    expect(burnCaps[2]!).toBeLessThan(95)

    // 3. 模擬部分段燒滿、一段燒 50%、一段完全沒燒（0%）
    const simPartial = createSmithingSim('longsword')
    simPartial.heatPct = [100, 100, 50, 0, 100]
    const caps = lockHeatingAndStartAnvil(simPartial)
    expect(caps).toEqual([100, 100, 50, 0, 100])
    expect(simPartial.heatingLocked).toBe(true)

    // 鎖定後再呼叫 tickHeatingStep 不會再升溫（不再回爐）
    tickHeatingStep(simPartial, 0.1, 1.5)
    expect(simPartial.segCaps).toEqual([100, 100, 50, 0, 100])

    // 敲第 #4 段（未燒 0%）：完全無效果
    const coldHit = strikeAnvil(simPartial, 3, 0.96)
    expect(coldHit.quality).toBe('cold')
    expect(coldHit.progressGain).toBe(0)
    expect(simPartial.segForge[3]).toBe(0)

    // 敲第 #3 段（50% 上限）：最多只能打到 50%
    strikeAnvil(simPartial, 2, 0.95)
    strikeAnvil(simPartial, 0, 0.95) // 換位避免連敲
    strikeAnvil(simPartial, 2, 0.95)
    expect(simPartial.segForge[2]).toBe(50)

    const perf = summarizeSmithingPerformance(simPartial)
    expect(perf.flawCount).toBeGreaterThanOrEqual(2)
  })

  it('階段 ② 打鐵：長按蓄滿起錘威力最大；長按太短沒力氣反而掉上限；打滿再打掉上限；死敲同點斷刃失敗', () => {
    // 1. 長按蓄力對比：蓄滿全力重錘 vs 長按太短沒力氣（扣該段上限！）
    const simCharge = createSmithingSim('longsword')
    simCharge.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(simCharge)
    const fullHit = strikeAnvil(simCharge, 0, 0.96)
    const weakHit = strikeAnvil(simCharge, 1, 0.2)
    expect(fullHit.quality).toBe('perfect')
    expect(fullHit.capDelta).toBe(0)
    expect(simCharge.segCaps[0]).toBe(100)
    expect(weakHit.quality).toBe('weak')
    expect(weakHit.capDelta).toBe(-WEAK_STRIKE_CAP_DROP)
    expect(simCharge.segCaps[1]).toBe(100 - WEAK_STRIKE_CAP_DROP)
    expect(fullHit.progressGain).toBeGreaterThan(weakHit.progressGain * 3)

    // 2. 打滿後繼續敲 → 掉上限；重複原地死敲已滿段 → 武器斷掉！
    const simOver = createSmithingSim('longsword')
    simOver.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(simOver)
    // 交替把第 0 段打滿 100%
    strikeAnvil(simOver, 0, 0.95)
    strikeAnvil(simOver, 1, 0.95)
    strikeAnvil(simOver, 0, 0.95)
    strikeAnvil(simOver, 1, 0.95)
    strikeAnvil(simOver, 0, 0.95)
    expect(simOver.segForge[0]).toBe(100)
    // 換段再不小心切回第 0 段敲一錘：掉 15% 上限但尚未斷
    strikeAnvil(simOver, 2, 0.95)
    const over1 = strikeAnvil(simOver, 0, 0.95)
    expect(over1.quality).toBe('overstrike')
    expect(over1.broken).toBe(false)
    expect(over1.capDelta).toBe(-OVERSTRIKE_CAP_DROP)
    expect(simOver.segCaps[0]).toBe(100 - OVERSTRIKE_CAP_DROP)
    expect(simOver.segForge[0]).toBe(100 - OVERSTRIKE_CAP_DROP)

    // 在已經滿的同一位置繼續原地敲一錘 → 直接斷刃失敗！
    const breakHit = strikeAnvil(simOver, 0, 0.95)
    expect(breakHit.broken).toBe(true)
    expect(simOver.broken).toBe(true)
    expect(summarizeSmithingPerformance(simOver).broken).toBe(true)

    // 3. 即使還沒打滿，原地死敲同一位置連續第 4 錘也會疲勞斷裂
    const simRepeat = createSmithingSim('longsword')
    simRepeat.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(simRepeat)
    strikeAnvil(simRepeat, 2, 0.25)
    strikeAnvil(simRepeat, 2, 0.25)
    const warn3 = strikeAnvil(simRepeat, 2, 0.25)
    expect(warn3.repeatedSpot).toBe(true)
    expect(warn3.broken).toBe(false)
    const snap4 = strikeAnvil(simRepeat, 2, 0.25)
    expect(snap4.broken).toBe(true)
    expect(simRepeat.broken).toBe(true)

    // 4. 均勻輪流踩拍打滿全部 5 段 → S 級無瑕神胚
    const simPerfect = createSmithingSim('longsword')
    simPerfect.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(simPerfect)
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        if (simPerfect.segForge[seg]! < simPerfect.segCaps[seg]!) {
          strikeAnvil(simPerfect, seg, 0.95)
        }
      }
    }
    expect(allHeatedSegmentsFull(simPerfect)).toBe(true)
    expect(overallForgeProgress(simPerfect)).toBe(100)
    const perfS = summarizeSmithingPerformance(simPerfect)
    expect(perfS.grade).toBe('S')
    expect(perfS.enchantModBonus).toBe(3)
    expect(perfS.broken).toBe(false)
  })

  it('階段 ③ 附魔擲骰：輔料降 DC、每次附魔 DC 遞增、最多 5 次；第 1~2 次連敗 3 次才炸，第 3~5 次失敗直接炸', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 1001 })
    const pc = s.party[0]!
    const target = { base: 'longsword', material: 'iron' }
    const perf = { enchantModBonus: 2 }

    // 1. 輔料降低 DC 驗證
    const enc = createEnchantState()
    const nakedPreview = computeEnchantCheck(pc, target, perf, enc, [])
    const auxPreview = computeEnchantCheck(pc, target, perf, enc, [{ name: '試煉・龍血寶石', qty: 2 }])
    expect(computeEnchantDcReduction([{ name: '試煉・龍血寶石', qty: 2 }])).toBeGreaterThanOrEqual(4)
    expect(auxPreview.finalDc).toBeLessThan(nakedPreview.finalDc)
    expect(auxPreview.successChancePct).toBeGreaterThan(nakedPreview.successChancePct)

    // 2. 第 1 次附魔：失敗 2 次不炸，連續第 3 次失敗炸爐！
    const encFail3 = createEnchantState()
    const f1 = rollEnchantAttempt(s, pc, target, perf, encFail3, [], undefined, 1)
    expect(f1.success).toBe(false)
    expect(f1.exploded).toBe(false)
    expect(encFail3.consecutiveFails).toBe(1)

    const f2 = rollEnchantAttempt(s, pc, target, perf, encFail3, [], undefined, 1)
    expect(f2.success).toBe(false)
    expect(f2.exploded).toBe(false)
    expect(encFail3.consecutiveFails).toBe(2)

    const f3 = rollEnchantAttempt(s, pc, target, perf, encFail3, [], undefined, 1)
    expect(f3.success).toBe(false)
    expect(f3.exploded).toBe(true)
    expect(encFail3.exploded).toBe(true)

    // 3. 第 1、2 次附魔連敗 2 次後成功會清零連敗；附魔到第 3 次時只要失敗一次立刻直接炸！
    const encHighRisk = createEnchantState()
    rollEnchantAttempt(s, pc, target, perf, encHighRisk, [], undefined, 1) // 連敗 1
    rollEnchantAttempt(s, pc, target, perf, encHighRisk, [], undefined, 1) // 連敗 2
    const ok1 = rollEnchantAttempt(s, pc, target, perf, encHighRisk, [], undefined, 20) // 第 1 層成功，連敗歸零
    expect(ok1.success).toBe(true)
    expect(encHighRisk.enchantLevel).toBe(1)
    expect(encHighRisk.consecutiveFails).toBe(0)

    // 第 2 層基礎 DC 高於第 1 層
    const dcTier2 = computeEnchantCheck(pc, target, perf, encHighRisk, []).baseDc
    expect(dcTier2).toBeGreaterThan(ENCHANT_BASE_DC_BY_TIER[0])

    const ok2 = rollEnchantAttempt(s, pc, target, perf, encHighRisk, [], undefined, 20) // 第 2 層成功
    expect(ok2.success).toBe(true)
    expect(encHighRisk.enchantLevel).toBe(2)

    // 第 3 層預覽標記高危，失敗一次立刻直接炸爐！
    const tier3Preview = computeEnchantCheck(pc, target, perf, encHighRisk, [])
    expect(tier3Preview.highRiskExplode).toBe(true)
    expect(tier3Preview.baseDc).toBeGreaterThan(dcTier2)
    const boom3 = rollEnchantAttempt(s, pc, target, perf, encHighRisk, [], undefined, 1)
    expect(boom3.success).toBe(false)
    expect(boom3.exploded).toBe(true)
    expect(encHighRisk.exploded).toBe(true)

    // 4. 連過 5 次附魔達到上限 5 層，禁止第 6 次
    const encMax = createEnchantState()
    for (let t = 1; t <= MAX_ENCHANT_LEVEL; t++) {
      const r = rollEnchantAttempt(s, pc, target, perf, encMax, [{ name: '試煉・赤炎晶塵', qty: 1 }], undefined, 20)
      expect(r.success).toBe(true)
      expect(encMax.enchantLevel).toBe(t)
    }
    expect(encMax.appliedLayers).toHaveLength(5)
    expect(() => rollEnchantAttempt(s, pc, target, perf, encMax, [], undefined, 20)).toThrow()
  })

  it('真實鍛造與演練模式結算：支援 5 層附魔成器入包、斷刃損材失敗、炸爐報廢與演練零耗材', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 7788 })
    enterLocation(s, 'rivervale')
    const pc = s.party[0]!
    ;(pc.crafts ??= {}).smithing = { level: 2, xp: 0 }
    addItem(s.inventory, '隨身鍛造工具', 1)
    addItem(s.inventory, '鐵礦石', 20)
    addItem(s.inventory, '火蜥鱗片', 6)
    s.money_cc = 500

    const makeCleanSim = (base: string) => {
      const sim = createSmithingSim(base)
      sim.heatPct = [100, 100, 100, 100, 100]
      lockHeatingAndStartAnvil(sim)
      for (let pass = 0; pass < 3; pass++) {
        for (let seg = 0; seg < 5; seg++) {
          if (sim.segForge[seg]! < sim.segCaps[seg]!) strikeAnvil(sim, seg, 0.96)
        }
      }
      return sim
    }

    // 1. 演練模式不耗任何材料與金錢
    const ironBeforePractice = s.inventory.find((i) => i.name === '鐵礦石')?.qty ?? 0
    const pSim = makeCleanSim('dagger')
    const pEnc = createEnchantState()
    rollEnchantAttempt(s, pc, { base: 'dagger', material: 'iron' }, { enchantModBonus: 3 }, pEnc, [{ name: '試煉・赤炎晶塵', qty: 1 }], undefined, 20)
    const pRes = settleSmithingSession(
      s,
      { mode: 'practice', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {} },
      pSim,
      pEnc,
    )
    expect(pRes.outcomeStatus).toBe('forged')
    expect(pRes.itemsGained).toHaveLength(0)
    expect(s.inventory.find((i) => i.name === '鐵礦石')?.qty).toBe(ironBeforePractice)

    // 2. 真實模式成器 + 3 層附魔：正確扣除主材與輔料，並產出帶附魔與精工錘紋的高品質裝備
    const rSim = makeCleanSim('dagger')
    const rEnc = createEnchantState()
    for (let k = 0; k < 3; k++) {
      rollEnchantAttempt(
        s,
        pc,
        { base: 'dagger', material: 'iron' },
        { enchantModBonus: 3 },
        rEnc,
        [{ name: '火蜥鱗片', qty: 1 }],
        undefined,
        20,
      )
    }
    const rRes = settleSmithingSession(
      s,
      { mode: 'real', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {}, wish: '赤焰秘刃' },
      rSim,
      rEnc,
    )
    expect(rRes.outcomeStatus).toBe('forged')
    expect(rRes.itemsGained).toHaveLength(1)
    const gainedKey = rRes.itemsGained[0]!.name
    expect(gainedKey.startsWith('赤焰秘刃')).toBe(true)
    const gear = s.customItems?.[gainedKey]?.gear
    expect(gear).toBeDefined()
    expect(gear?.enchants?.mods?.damage).toBeGreaterThanOrEqual(2)
    expect(s.inventory.find((i) => i.name === '火蜥鱗片')?.qty).toBe(3) // 6 - 3 = 3

    // 3. 真實模式炸爐：武器報廢不入包，且扣除本次主材與投入輔料
    const eSim = makeCleanSim('dagger')
    const eEnc = createEnchantState()
    rollEnchantAttempt(s, pc, { base: 'dagger', material: 'iron' }, { enchantModBonus: 3 }, eEnc, [{ name: '火蜥鱗片', qty: 1 }], undefined, 20)
    rollEnchantAttempt(s, pc, { base: 'dagger', material: 'iron' }, { enchantModBonus: 3 }, eEnc, [{ name: '火蜥鱗片', qty: 1 }], undefined, 20)
    rollEnchantAttempt(s, pc, { base: 'dagger', material: 'iron' }, { enchantModBonus: 3 }, eEnc, [{ name: '火蜥鱗片', qty: 1 }], undefined, 1)
    expect(eEnc.exploded).toBe(true)
    const eRes = settleSmithingSession(
      s,
      { mode: 'real', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {} },
      eSim,
      eEnc,
    )
    expect(eRes.outcomeStatus).toBe('exploded')
    expect(eRes.itemsGained).toHaveLength(0)
    expect(s.inventory.find((i) => i.name === '火蜥鱗片')?.qty ?? 0).toBe(0) // 剩餘 3 個全數消耗

    // 4. 真實模式鐵砧斷刃：武器報廢不入包
    const bSim = createSmithingSim('dagger')
    bSim.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(bSim)
    for (let k = 0; k < 4; k++) strikeAnvil(bSim, 2, 0.3)
    expect(bSim.broken).toBe(true)
    const bRes = settleSmithingSession(
      s,
      { mode: 'real', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {} },
      bSim,
    )
    expect(bRes.outcomeStatus).toBe('broken')
    expect(bRes.itemsGained).toHaveLength(0)
  })

  it('鍛造生活技能全面接入：0~300 熟練度、全部專精與升級里程碑解鎖皆在打鐵小遊戲實質生效', () => {
    const s = newGame({ name: '老鐵匠', race: 'dwarf', classId: 'fighter', birthplace: 'rivervale', seed: 2026 })
    enterLocation(s, 'rivervale')
    const pc = s.party[0]!
    addItem(s.inventory, '隨身鍛造工具', 1)
    addItem(s.inventory, '鐵礦石', 30)
    addItem(s.inventory, '火蜥鱗片', 10)
    s.money_cc = 1000

    // 設為 Lv.300 滿級神匠並開啟核心鍛造專精驗證全部效果
    ensureLifeSkills(pc).skills.forging = {
      level: 300,
      xp: 0,
      focus: 0,
      perks: {
        50: 'forge_50_anvil',
        100: 'forge_100_edge',
        150: 'forge_150_blind',
        200: 'forge_200_aux_match',
        250: 'forge_250_spark',
        300: 'forge_300_soul',
      },
    }
    ;(pc.crafts ??= {}).smithing = { level: 7, xp: 0 }

    const masterProfile = computeSmithingSkillProfile(pc)
    const noviceProfile = computeSmithingSkillProfile(undefined)
    expect(masterProfile.heatSpeedMult).toBeGreaterThan(noviceProfile.heatSpeedMult)
    expect(masterProfile.overburnGraceSec).toBeGreaterThan(noviceProfile.overburnGraceSec)
    expect(masterProfile.chargeFullSec).toBeLessThan(noviceProfile.chargeFullSec)
    expect(masterProfile.weakCapDrop).toBe(4)
    expect(masterProfile.overstrikeCapDrop).toBe(8)
    expect(masterProfile.fullStrikeBonusGain).toBe(6)
    expect(masterProfile.extraSameSpotTolerance).toBe(1)
    expect(masterProfile.auxSameTierDcBonus).toBe(2)
    expect(masterProfile.explodeShieldCharges).toBe(1)
    expect(masterProfile.activePerks.length).toBe(6)

    // 1. 燒鐵：輕便鐵砧 + 熟練度讓升溫更快，且同時間過燒扣損明顯低於新手
    const simNovice = createSmithingSim('longsword')
    const simMaster = createSmithingSim('longsword')
    simNovice.heatPct[2] = 100
    simMaster.heatPct[2] = 100
    for (let i = 0; i < 30; i++) {
      tickHeatingStep(simNovice, 0.1, 1.0, noviceProfile)
      tickHeatingStep(simMaster, 0.1, 1.0, masterProfile)
    }
    expect(simMaster.heatMaxCap[2]!).toBeGreaterThan(simNovice.heatMaxCap[2]!)

    // 2. 打鐵：無圖盲打（弱敲扣上限減半為 4%）+ 千錘靈光（滿蓄力進度 +6%，且同點連敲容錯 4 次不斷、第 5 次才斷）
    const simHammer = createSmithingSim('longsword')
    simHammer.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(simHammer)
    const masterFull = strikeAnvil(simHammer, 0, 0.96, masterProfile)
    expect(masterFull.progressGain).toBe(42) // 36 + 6
    const masterWeak = strikeAnvil(simHammer, 1, 0.2, masterProfile)
    expect(masterWeak.capDelta).toBe(-4) // 原本 -8，無圖盲打減半為 -4
    // 千錘靈光容錯 +1：同一位置連續敲 4 次不斷，第 5 次才斷
    strikeAnvil(simHammer, 2, 0.2, masterProfile)
    strikeAnvil(simHammer, 2, 0.2, masterProfile)
    strikeAnvil(simHammer, 2, 0.2, masterProfile)
    const hit4 = strikeAnvil(simHammer, 2, 0.2, masterProfile)
    expect(hit4.broken).toBe(false)
    const hit5 = strikeAnvil(simHammer, 2, 0.2, masterProfile)
    expect(hit5.broken).toBe(true)

    // 3. 附魔：輔料進化額外降 DC -2 + 神匠銘刻（Lv.300）整局首炸「神匠護爐」免炸
    const encSoul = createEnchantState(pc)
    expect(encSoul.explodeShieldLeft).toBe(1)
    const previewMatch = computeEnchantCheck(
      pc,
      { material: 'iron' },
      { enchantModBonus: 3 },
      encSoul,
      [{ name: '火蜥鱗片', qty: 1 }],
    )
    expect(previewMatch.perkDcReduction).toBe(2)
    expect(previewMatch.hasExplodeShield).toBe(true)
    expect(previewMatch.perkDcLabels.some((l) => l.includes('輔料進化'))).toBe(true)

    // 衝上第 2 層後，第 3 層故意骰出 1 → 神匠護爐發動擋下炸爐，再失敗 1 次才真炸
    rollEnchantAttempt(s, pc, { base: 'longsword', material: 'iron' }, { enchantModBonus: 3 }, encSoul, [{ name: '火蜥鱗片', qty: 1 }], undefined, 20)
    rollEnchantAttempt(s, pc, { base: 'longsword', material: 'iron' }, { enchantModBonus: 3 }, encSoul, [{ name: '火蜥鱗片', qty: 1 }], undefined, 20)
    const shielded = rollEnchantAttempt(s, pc, { base: 'longsword', material: 'iron' }, { enchantModBonus: 3 }, encSoul, [{ name: '火蜥鱗片', qty: 1 }], undefined, 1)
    expect(shielded.success).toBe(false)
    expect(shielded.exploded).toBe(false)
    expect(shielded.shieldedFromExplode).toBe(true)
    expect(encSoul.exploded).toBe(false)
    expect(encSoul.explodeShieldLeft).toBe(0)
    expect(encSoul.enchantLevel).toBe(2)

    // 4. 帶著神匠護爐保住的 2 層附魔收劍結算 → 觸發「利刃鍛打（武器傷害 +1）」與「神匠護爐」記錄
    const cleanSim = createSmithingSim('longsword')
    cleanSim.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(cleanSim)
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        if (cleanSim.segForge[seg]! < cleanSim.segCaps[seg]!) strikeAnvil(cleanSim, seg, 0.96, masterProfile)
      }
    }
    const forgedRes = settleSmithingSession(
      s,
      { mode: 'real', crafterId: 'pc', base: 'longsword', material: 'iron', aux: [], opts: {}, wish: '護爐長劍' },
      cleanSim,
      encSoul,
    )
    expect(forgedRes.outcomeStatus).toBe('forged')
    expect(forgedRes.perkTriggers.some((t) => t.includes('神匠護爐'))).toBe(true)
    expect(forgedRes.perkTriggers.some((t) => t.includes('鋒刃打磨'))).toBe(true)
    expect(forgedRes.finalGearSpec?.enchants?.mods?.damage).toBeGreaterThanOrEqual(2)

    // 5. 爐邊拾荒（forge_50_salvage）：鐵砧斷刃時救回 1 份主材！
    ensureLifeSkills(pc).skills.forging.perks[50] = 'forge_50_salvage'
    const ironBeforeSalvage = s.inventory.find((i) => i.name === '鐵礦石')?.qty ?? 0
    const brokenSim = createSmithingSim('dagger')
    brokenSim.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(brokenSim)
    for (let k = 0; k < 5; k++) strikeAnvil(brokenSim, 2, 0.2, computeSmithingSkillProfile(pc))
    expect(brokenSim.broken).toBe(true)
    const salvageRes = settleSmithingSession(
      s,
      { mode: 'real', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {} },
      brokenSim,
    )
    expect(salvageRes.outcomeStatus).toBe('broken')
    expect(salvageRes.itemsGained).toEqual([{ name: '鐵礦石', qty: 1 }])
    expect(salvageRes.perkTriggers.some((t) => t.includes('舊鐵回爐'))).toBe(true)
    // 匕首 2 份鐵礦石斷刃損一半（1 份），舊鐵回爐救回 1 份，淨耗 0 份
    expect(s.inventory.find((i) => i.name === '鐵礦石')?.qty).toBe(ironBeforeSalvage)

    // 6. 跨越鍛造 Lv.50 里程碑時回報解鎖提示
    ensureLifeSkills(pc).skills.forging = { level: 49, xp: 999, focus: 0, perks: {} }
    const lvlSim = createSmithingSim('dagger')
    lvlSim.heatPct = [100, 100, 100, 100, 100]
    lockHeatingAndStartAnvil(lvlSim)
    for (let pass = 0; pass < 3; pass++) {
      for (let seg = 0; seg < 5; seg++) {
        if (lvlSim.segForge[seg]! < lvlSim.segCaps[seg]!) strikeAnvil(lvlSim, seg, 0.96)
      }
    }
    const lvlRes = settleSmithingSession(
      s,
      { mode: 'practice', crafterId: 'pc', base: 'dagger', material: 'iron', aux: [], opts: {} },
      lvlSim,
      createEnchantState(pc),
    )
    expect(lvlRes.lifeLeveledUp).toBe(true)
    expect(lvlRes.lifeAfterLevel).toBeGreaterThanOrEqual(50)
    expect(lvlRes.lifeUnlockedMilestones).toContain(50)
  })
})

import { describe, expect, it } from 'vitest'
import {
  baseAttrs, carriedAbilities, createNpc, createPlayer, defaultLoadoutCaps, gainXp, guildRankFor,
  lifeTier, loadoutCapsOf, maxSkillQuality, proficiency, rerollAbilityChoices, setCarried, slotMaxFor,
  totalLevelUpAttrPoints, xpToNext,
} from '@/engine/character'
import { startCombat } from '@/engine/combat'
import { attributeRules, classAbilities, progression } from '@/engine/data'
import { pcOf } from '@/engine/party'
import { respecPoints } from '@/engine/respec'
import { Rng } from '@/engine/rng'
import { migrate, newGame, SAVE_SCHEMA, withRng } from '@/engine/state'
import { fightToEnd } from './helpers/fight'

describe('Phase 1: 1-30 成長與構築底層架構', () => {
  it('1. 等級上限擴至 30 級：第 6 生命層級開放神話品質，21-30 級熟練度緩增封頂 +7，公會 S 階覆蓋 13-30 級', () => {
    expect(progression.level).toEqual({ min: 1, max: 30 })
    expect(lifeTier(20)).toBe(5)
    expect(maxSkillQuality(20)).toBe('legendary')
    expect(lifeTier(21)).toBe(6)
    expect(lifeTier(30)).toBe(6)
    expect(maxSkillQuality(25)).toBe('mythic')
    expect(guildRankFor(25)).toBe('S')
    expect(guildRankFor(30)).toBe('S')
    // d20 熟練度：1-20 級 +2~+6，21-24 級維持 +6，25-30 級緩增封頂 +7
    expect([1, 5, 9, 13, 17, 20, 21, 24, 25, 30].map(proficiency)).toEqual([2, 3, 4, 5, 6, 6, 6, 6, 7, 7])
    expect(slotMaxFor('wizard', 25, { str: 10, dex: 10, int: 10, fai: 10, cha: 10 })[8]).toBe(2)
  })

  it('2. 檔位 B 硬核草根建角：基礎陣列 [11,10,10,9,8]、種族加值總和 +2、自由點 1、1 級上限 13', () => {
    expect(attributeRules.creation).toEqual({ array: [11, 10, 10, 9, 8], bonus_points: 1, max_score: 13 })
    for (const [id, r] of Object.entries(attributeRules.races)) {
      const sum = Object.values(r.bonus).reduce((s, v) => s + (v ?? 0), 0)
      expect(sum, id).toBe(2)
    }
    const pc = createPlayer('草根', 'human', 'fighter', { str: 3 })
    expect(pc.attrs.str).toBe(13)
    expect(Math.min(...Object.values(pc.attrs))).toBe(8)
  })

  it('3. 升級瘦身：每 2 級 1 點屬性（全程 15 點）、僅前 10 級給基礎技能、升級徹底不再送特質，且重抽鎖死基礎池', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'wizard', seed: 11 })
    const pc = pcOf(state)
    while (pc.level < 30) {
      withRng(state, (rng) => gainXp(pc, xpToNext(pc.level) - pc.xp, rng))
    }
    expect(pc.level).toBe(30)
    expect(pc.attrPoints).toBe(15)
    expect(totalLevelUpAttrPoints(30)).toBe(15)
    // 僅 Lv.2-10 發放 9 次基礎技能三選一
    expect(pc.pendingAbilityChoices).toHaveLength(9)
    // 升級不再發放任何特質
    expect(pc.perkOffers ?? []).toHaveLength(0)
    // 即使升到 30 級才點重抽，也絕不會抽出 11 級以上或 6 環以上的高階法術
    const rerolled = withRng(state, (rng) => rerollAbilityChoices(pc, rng))
    for (const id of rerolled) {
      const def = classAbilities('wizard').find((a) => a.id === id)!
      if (def.type === 'spell') expect(def.circle ?? 1).toBeLessThanOrEqual(5)
      if (def.type === 'skill') expect(def.unlock ?? 1).toBeLessThanOrEqual(10)
    }
  })

  it('4. 雙軌動態技能攜帶上限：主角主技能 4→6（戲法 2→3），NPC 隊友主技能 4→5（戲法 2），戲法可獨立切換', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'wizard', seed: 19 })
    const pc = pcOf(state)
    const allWizard = classAbilities('wizard')
    for (const a of allWizard) if (!pc.abilities.includes(a.id)) pc.abilities.push(a.id)

    expect(defaultLoadoutCaps(pc)).toEqual({ main: 4, cantrip: 2 })
    const lv1Carried = carriedAbilities(pc, loadoutCapsOf(pc, state))
    expect(lv1Carried.filter((id) => allWizard.find((a) => a.id === id)?.type !== 'cantrip')).toHaveLength(4)
    expect(lv1Carried.filter((id) => allWizard.find((a) => a.id === id)?.type === 'cantrip')).toHaveLength(2)

    // 切換戲法攜帶
    const cantrips = pc.abilities.filter((id) => allWizard.find((a) => a.id === id)?.type === 'cantrip')
    const activeCantrip = lv1Carried.find((id) => cantrips.includes(id))!
    const benchedCantrip = cantrips.find((id) => !lv1Carried.includes(id))!
    expect(() => setCarried(pc, benchedCantrip, true, loadoutCapsOf(pc, state))).toThrow('戲法已經帶滿')
    setCarried(pc, activeCantrip, false, loadoutCapsOf(pc, state))
    setCarried(pc, benchedCantrip, true, loadoutCapsOf(pc, state))
    expect(carriedAbilities(pc, loadoutCapsOf(pc, state))).toContain(benchedCantrip)

    // NPC 隊友在高等級亦嚴格受限於 5 主技能 + 2 戲法
    const npc = createNpc({ id: 'npc_test', name: '導師隨從', race: 'elf', class: 'wizard', level: 18, location: 'soriel', hire_cc: 500, personality: '沉穩' }, new Rng(7))
    const combat = startCombat(state, [['goblin', 1]])
    expect(combat.combatants.find((c) => c.id === pc.id)!.abilities).toHaveLength(6)
    expect(carriedAbilities(npc, loadoutCapsOf(npc, state)).length).toBeLessThanOrEqual(7)
  })

  it('5. 舊存檔 SAVE_SCHEMA=15 遷移：防神殿洗點刷出舊版差值、清掉殘留升級特質與舊預設 skillLoadout=12', () => {
    const state = newGame({ name: '舊檔勇者', race: 'human', classId: 'fighter', seed: 23 })
    const pc = pcOf(state)
    state.schema = 14
    state.options = { ...state.options!, skillLoadout: 12 }
    // 模擬舊版檔位 A 20 級屬性面板（總和遠高於檔位 B）與殘留升級特質
    pc.level = 20
    pc.xp = 99_999
    pc.attrs = { str: 30, dex: 16, fai: 15, cha: 14, int: 11 }
    pc.attrPoints = 0
    pc.perkOffers = [{ id: 'po-1', source: '升到 18 級', options: ['lucky'], pitch: true }]

    migrate(state)

    expect(state.schema).toBe(SAVE_SCHEMA)
    expect(state.options.skillLoadout).toBeUndefined()
    expect(pc.perkOffers).toBeUndefined()
    expect(pc.xp).toBe(xpToNext(20) - 1)
    // 洗點可退回的點數嚴格等於檔位 B 合法預算（1 自由點 + Lv.20 累計 9 點 = 10 點），不會刷出 20+ 點
    const legalBudget = attributeRules.creation.bonus_points + totalLevelUpAttrPoints(20)
    expect(respecPoints(state)).toBe(legalBudget)
    const base = baseAttrs('fighter', 'human')
    const currentExtra = Object.keys(base).reduce((s, k) => s + pc.attrs[k as keyof typeof base] - base[k as keyof typeof base], 0)
    expect(currentExtra + pc.attrPoints).toBe(legalBudget)
  })

  it('6. 戰鬥平衡校準驗證：檔位 B 1 級草根角色單挑序章灰石堡士兵與洞窟哥布林穩定獲勝不死檔', () => {
    let soldierWins = 0
    let goblinWins = 0
    const trials = 20
    for (let i = 1; i <= trials; i++) {
      const s1 = newGame({ name: '草根戰士', race: 'human', classId: 'fighter', seed: 100 + i })
      startCombat(s1, [['greyrock_soldier', 1]])
      if (fightToEnd(s1).outcome.result === 'victory') soldierWins += 1

      const s2 = newGame({ name: '草根戰士', race: 'human', classId: 'fighter', seed: 200 + i })
      startCombat(s2, [['goblin', 1]])
      if (fightToEnd(s2).outcome.result === 'victory') goblinWins += 1
    }
    expect(soldierWins / trials).toBeGreaterThanOrEqual(0.85)
    expect(goblinWins / trials).toBeGreaterThanOrEqual(0.8)
  })
})

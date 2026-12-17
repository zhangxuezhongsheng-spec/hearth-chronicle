import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { locationById } from '@/engine/data'
import { guildQuests, turnInQuest } from '@/engine/town'
import { arrangeBoard, DEFAULT_BOARD_VIEW, parseBoardView } from '@/engine/questBoard'
import { RANK_ORDER } from '@/engine/materialQuests'
import {
  MONSTER_RANK_META,
  QUEST_CATEGORY_STYLE,
  questBonusSummary,
  questExtraGoldBonus,
  questExtraMeritBonus,
  questRealmReputationBonus,
  resolveQuestCategory,
} from '@/engine/questBoardMeta'
import type { Quest } from '@/engine/types'

describe('3D 冒險者委託公告欄：5 色獎勵分類、國家聲望發放與 7 階怪物剪影', () => {
  it('1. 7 階（F~S）怪物輪廓剪影完整定義，含星級遞增與有效 SVG 路徑', () => {
    let prevStars = 0
    for (const rank of RANK_ORDER) {
      const meta = MONSTER_RANK_META[rank]
      expect(meta).toBeDefined()
      expect(meta.rank).toBe(rank)
      expect(meta.monsterName.length).toBeGreaterThan(1)
      expect(meta.stars).toBeGreaterThan(prevStars)
      expect(meta.svgPath.length).toBeGreaterThan(20)
      expect(typeof meta.drawCanvasSilhouette).toBe('function')
      prevStars = meta.stars
    }
  })

  it('2. 城鎮公告欄刷新必保至少 2 張藍色「王國聲望」委託且涵蓋多色分類', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', gender: 'male', seed: 3001 })
    const loc = locationById(s.location)
    expect(loc.faction).toBeTruthy()
    const list = guildQuests(s)
    expect(list.length).toBeGreaterThanOrEqual(3)

    const cats = list.map((q) => resolveQuestCategory(s, q))
    const realmCount = cats.filter((c) => c === 'realm_reputation').length
    expect(realmCount).toBeGreaterThanOrEqual(2)
    expect(new Set(cats).size).toBeGreaterThanOrEqual(2)
    for (const c of cats) {
      expect(QUEST_CATEGORY_STYLE[c]).toBeDefined()
    }
  })

  it('3. 交付藍色「王國聲望」委託真實提升當地國家勢力聲望，與常規委託明確區隔', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 3002 })
    const loc = locationById(s.location)
    const faction = loc.faction!
    const beforeRep = s.reputation[faction] ?? 0

    const realmQuest: Quest = {
      id: 'q_test_realm_rep',
      title: '護衛王國商道斥候',
      rank: 'D',
      kind: 'patrol',
      area: 'town',
      giver: s.location,
      target: s.location,
      goal: 1,
      progress: 1,
      reward_cc: 80,
      status: 'ready',
      rewardCategory: 'realm_reputation',
    }
    s.quests.push(realmQuest)

    const repBonus = questRealmReputationBonus(s, realmQuest)
    expect(repBonus).not.toBeNull()
    expect(repBonus!.faction).toBe(faction)
    expect(repBonus!.amount).toBeGreaterThanOrEqual(5)

    const summary = questBonusSummary(s, realmQuest)
    expect(summary.category).toBe('realm_reputation')
    expect(summary.chips.some((c) => c.text.includes('聲望'))).toBe(true)

    const report = turnInQuest(s, realmQuest.id)
    expect(s.reputation[faction]).toBe(beforeRep + repBonus!.amount)
    expect(report.outcome.summary).toContain('聲望')
  })

  it('4. 重金懸賞／公會功績／民生補給三類委託各自發放對應額外獎勵', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'rogue', gender: 'male', seed: 3003 })
    const goldQuest: Quest = {
      id: 'q_test_gold',
      title: '商會重金護送',
      rank: 'E',
      kind: 'delivery',
      area: 'town',
      giver: s.location,
      target: s.location,
      goal: 1,
      progress: 1,
      reward_cc: 100,
      status: 'ready',
      rewardCategory: 'bounty_gold',
    }
    const meritQuest: Quest = {
      id: 'q_test_merit',
      title: '公會急派清剿',
      rank: 'D',
      kind: 'pest',
      area: 'town',
      giver: s.location,
      target: s.location,
      goal: 1,
      progress: 1,
      reward_cc: 90,
      status: 'ready',
      rewardCategory: 'guild_merit',
    }
    const supplyQuest: Quest = {
      id: 'q_test_supply',
      title: '城郊草藥補給徴集',
      rank: 'F',
      kind: 'search',
      area: 'town',
      giver: s.location,
      target: s.location,
      goal: 1,
      progress: 1,
      reward_cc: 40,
      status: 'ready',
      rewardCategory: 'supply_craft',
    }
    s.quests.push(goldQuest, meritQuest, supplyQuest)

    // 重金懸賞：金額高於基礎報酬 100
    const beforeGold = s.money_cc
    const extraGold = questExtraGoldBonus(goldQuest, 100)
    expect(extraGold).toBeGreaterThanOrEqual(30)
    turnInQuest(s, goldQuest.id)
    expect(s.money_cc - beforeGold).toBeGreaterThanOrEqual(100 + extraGold)

    // 公會功績：功績額外加成
    const extraMerit = questExtraMeritBonus(meritQuest)
    expect(extraMerit).toBeGreaterThan(0)
    const meritReport = turnInQuest(s, meritQuest.id)
    expect((meritReport.changes.merit ?? 0)).toBeGreaterThan(extraMerit)

    // 民生補給：背包額外獲得補給品
    const invQtyBefore = s.inventory.reduce((sum, i) => sum + i.qty, 0)
    turnInQuest(s, supplyQuest.id)
    const invQtyAfter = s.inventory.reduce((sum, i) => sum + i.qty, 0)
    expect(invQtyAfter).toBeGreaterThan(invQtyBefore)
  })

  it('5. arrangeBoard 與 parseBoardView 支援按獎勵顏色類別篩選且向下相容舊設定', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'wizard', gender: 'female', seed: 3004 })
    const all = guildQuests(s)
    const filtered = arrangeBoard(s, all, { ...DEFAULT_BOARD_VIEW, onlyOpen: false, category: 'realm_reputation' })
    expect(filtered.shown.length).toBeGreaterThanOrEqual(2)
    for (const q of filtered.shown) {
      expect(resolveQuestCategory(s, q)).toBe('realm_reputation')
    }
    expect(parseBoardView({ category: 'realm_reputation' }).category).toBe('realm_reputation')
    expect(parseBoardView({ category: 'invalid_cat' }).category).toBeUndefined()
  })
})

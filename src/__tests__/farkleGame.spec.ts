import { describe, expect, it } from 'vitest'
import { itemDef } from '@/engine/data'
import {
  buildDiceLoadout,
  FARKLE_MAX_SPECIAL_DICE,
  FARKLE_TOTAL_DICE,
  ownedSpecialDice,
  pickNpcSpecialDice,
  rollDieFace,
  SPECIAL_DICE,
} from '@/engine/farkleDice'
import {
  analyzeActiveDice,
  decideNpcFarkleMove,
  evaluateFarkleSelection,
  resolveNpcFarklePersonality,
  type FarklePersonality,
} from '@/engine/farkleEngine'
import { countPersonalityLines, FARKLE_DIALOGUE, pickFarkleLine } from '@/engine/farkleDialogue'
import { settleCampFarkleMatch } from '@/engine/campActivities'
import { newGame } from '@/engine/state'
import { enterCampMap } from '@/engine/campMaps'
import { hasFlag, setFlag } from '@/engine/storyFlags'
import { BGM_TRACK_LABELS } from '@/engine/tavernAudio'
import {
  playFarkleBank,
  playFarkleBust,
  playFarkleHotDice,
  playFarklePick,
  playFarkleResult,
} from '@/fx/combatSfx'

describe('《天國：拯救》風格長休木桌六面骰（Farkle）全系統驗證', () => {
  it('嚴格符合 KCD Farkle 計分規則與鬼面百搭最優解', () => {
    // 單顆 1 / 5 與非法廢骰
    expect(evaluateFarkleSelection([{ value: 1 }]).score).toBe(100)
    expect(evaluateFarkleSelection([{ value: 5 }]).score).toBe(50)
    expect(evaluateFarkleSelection([{ value: 2 }]).valid).toBe(false)
    expect(evaluateFarkleSelection([{ value: 1 }, { value: 3 }]).valid).toBe(false)

    // 三～六同號翻倍規則
    expect(evaluateFarkleSelection([{ value: 1 }, { value: 1 }, { value: 1 }]).score).toBe(1000)
    expect(evaluateFarkleSelection([{ value: 4 }, { value: 4 }, { value: 4 }]).score).toBe(400)
    expect(evaluateFarkleSelection([{ value: 2 }, { value: 2 }, { value: 2 }, { value: 2 }]).score).toBe(400)
    expect(evaluateFarkleSelection([{ value: 5 }, { value: 5 }, { value: 5 }, { value: 5 }, { value: 5 }]).score).toBe(2000)
    expect(evaluateFarkleSelection([{ value: 1 }, { value: 1 }, { value: 1 }, { value: 1 }, { value: 1 }, { value: 1 }]).score).toBe(8000)

    // 大小順子
    expect(evaluateFarkleSelection([1, 2, 3, 4, 5, 6].map((v) => ({ value: v as 1 }))).score).toBe(1500)
    expect(evaluateFarkleSelection([1, 2, 3, 4, 5].map((v) => ({ value: v as 1 }))).score).toBe(500)
    expect(evaluateFarkleSelection([2, 3, 4, 5, 6].map((v) => ({ value: v as 1 }))).score).toBe(750)
    expect(evaluateFarkleSelection([1, 2, 3, 4, 5, 1].map((v) => ({ value: v as 1 }))).score).toBe(600)

    // 黑曜惡魔骰鬼面百搭：兩個 6 + 一個鬼面 → 自動湊三條 6（600）
    const wildTriple = evaluateFarkleSelection([{ value: 6 }, { value: 6 }, { value: 1, wild: true }])
    expect(wildTriple.valid).toBe(true)
    expect(wildTriple.score).toBe(600)
    expect(wildTriple.usedWild).toBe(true)

    // 1,2,3,4,6 + 鬼面 → 自動替補 5 湊完整大順子 1500！
    const wildStraight = evaluateFarkleSelection([
      { value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }, { value: 6 }, { value: 1, wild: true },
    ])
    expect(wildStraight.valid).toBe(true)
    expect(wildStraight.score).toBe(1500)

    // 啞火爆掉檢測
    const bust = analyzeActiveDice([{ value: 2 }, { value: 3 }, { value: 4 }, { value: 6 }])
    expect(bust.isBust).toBe(true)
    expect(bust.scorableIndices.size).toBe(0)
  })

  it('4 種隱藏 NPC 性格各含精確 50 句不重複台詞（共 200 句），包含豐富的玩家長考催促／嘲諷', () => {
    const personalities: FarklePersonality[] = ['steady', 'gambler', 'cunning', 'playful']
    let grandTotal = 0
    for (const p of personalities) {
      const cnt = countPersonalityLines(p)
      expect(cnt).toBe(50)
      expect(FARKLE_DIALOGUE[p].idle.length).toBeGreaterThanOrEqual(10)
      const allLines = Object.values(FARKLE_DIALOGUE[p]).flat()
      expect(new Set(allLines).size).toBe(50)
      grandTotal += cnt
    }
    expect(grandTotal).toBe(200)

    const recent: string[] = []
    const l1 = pickFarkleLine('gambler', 'idle', recent, () => 0)
    const l2 = pickFarkleLine('gambler', 'idle', recent, () => 0)
    expect(l1).not.toBe(l2)
  })

  it('8 種特殊骰子皆已登錄雜貨鋪、簡介不洩露機率數值、桌上替換上限 3 顆且 NPC 攜帶 0～3 顆', () => {
    expect(SPECIAL_DICE.length).toBe(8)
    for (const d of SPECIAL_DICE) {
      expect(d.itemName).toBeTruthy()
      const def = itemDef(d.itemName!)
      expect(def, `items.json should contain ${d.itemName}`).toBeTruthy()
      expect(def!.tags).toContain('general')
      expect(def!.tags).toContain('farkle_dice')
      // 嚴格不向玩家透露機率百分比或隱藏權重數字
      expect(d.blurb).not.toMatch(/\d+%/)
      expect(def!.desc ?? '').not.toMatch(/\d+%/)
      const rolled = rollDieFace(d.id, () => 0.42)
      expect(rolled).toBeGreaterThanOrEqual(1)
      expect(rolled).toBeLessThanOrEqual(6)
    }

    // 桌上替換嚴格上限 3 顆、補滿 6 顆
    const loadout = buildDiceLoadout(['odd_bone', 'lucky_brass', 'obsidian_devil', 'weighted_six', 'saint_ivory'])
    expect(loadout.length).toBe(FARKLE_TOTAL_DICE)
    expect(loadout.filter((x) => x !== 'plain').length).toBe(FARKLE_MAX_SPECIAL_DICE)

    // NPC 特殊骰 0～3 顆
    for (const tier of ['casual', 'tavern', 'high'] as const) {
      for (const p of ['steady', 'gambler', 'cunning', 'playful'] as const) {
        const npcDice = pickNpcSpecialDice(`npc_test_${p}_${tier}`, p, tier)
        expect(npcDice.length).toBeGreaterThanOrEqual(0)
        expect(npcDice.length).toBeLessThanOrEqual(FARKLE_MAX_SPECIAL_DICE)
      }
    }
  })

  it('營房教學勝負只結算一次固定骰獎勵，一般營地不觸發', () => {
    const opts = { opponentId: null, opponentName: '魯恩', outcome: 'win' as const, playerScore: 1500, opponentScore: 500, targetScore: 1500, stakeCc: 0, freePlay: true }
    const make = () => {
      const s = newGame({ name: '林恩', gender: 'male', race: 'human', classId: 'fighter', seed: 99 })
      s.origin = 'deprived'
      setFlag(s, 'deprived_tutorial_camp_started')
      enterCampMap(s, 'barracks')
      return s
    }
    const win = make()
    expect(settleCampFarkleMatch(win, opts).tutorialOutcome).toBe('win')
    expect(hasFlag(win, 'deprived_tutorial_dice_done')).toBe(true)
    expect(win.inventory.find((i) => i.name === '幸運黃銅骰')?.qty).toBe(1)
    const reloaded = JSON.parse(JSON.stringify(win)) as typeof win
    expect(settleCampFarkleMatch(reloaded, opts).tutorialOutcome).toBeUndefined()
    expect(reloaded.inventory.find((i) => i.name === '幸運黃銅骰')?.qty).toBe(1)
    const lose = make()
    expect(settleCampFarkleMatch(lose, { ...opts, outcome: 'lose' }).tutorialOutcome).toBe('lose')
    expect(hasFlag(lose, 'deprived_tutorial_dice_done')).toBe(true)
    expect(lose.inventory.some((i) => i.name === '幸運黃銅骰')).toBe(false)
    const normal = make()
    normal.origin = 'rookie_adventurer'
    expect(settleCampFarkleMatch(normal, opts).tutorialOutcome).toBeUndefined()
    expect(hasFlag(normal, 'deprived_tutorial_dice_done')).toBe(false)
  })

  it('NPC 隱藏性格 AI 絕殺時必收手，且行囊掃描與營地結算正常更新白鸛與好感', () => {
    const moveWin = decideNpcFarkleMove({
      personality: 'gambler',
      activeDice: [{ value: 1 }, { value: 1 }, { value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }],
      turnPoints: 200,
      npcScore: 1000,
      playerScore: 1500,
      targetScore: 2000,
    })
    expect(moveWin?.winsImmediately).toBe(true)
    expect(moveWin?.continueRolling).toBe(false)

    expect(resolveNpcFarklePersonality('npc_amber', '琥珀')).toBe('cunning')
    expect(resolveNpcFarklePersonality('npc_lina', '莉娜')).toBe('steady')

    const s = newGame({ name: '林恩', gender: 'male', race: 'human', classId: 'fighter', seed: 99 })
    s.money_cc = 200
    s.inventory.push({ name: '奇數骨骰', qty: 2 }, { name: '黑曜惡魔骰', qty: 1 })
    const owned = ownedSpecialDice(s)
    expect(owned.map((o) => o.die.id)).toEqual(['odd_bone', 'obsidian_devil'])

    const res = settleCampFarkleMatch(s, {
      opponentId: null,
      opponentName: '旅店老夥計',
      outcome: 'win',
      playerScore: 2150,
      opponentScore: 1700,
      targetScore: 2000,
      stakeCc: 40,
    })
    expect(res.moneyDeltaCc).toBe(40)
    expect(s.money_cc).toBe(240)
    expect(BGM_TRACK_LABELS.dice_tavern).toBeTruthy()
    expect(() => {
      playFarklePick(true)
      playFarklePick(false)
      playFarkleBank(true)
      playFarkleHotDice()
      playFarkleBust()
      playFarkleResult(true)
    }).not.toThrow()
  })
})

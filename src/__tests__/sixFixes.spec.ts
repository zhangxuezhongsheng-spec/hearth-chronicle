import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { itemRules, locationById, statusDef, statuses } from '@/engine/data'
import { useSummary } from '@/engine/inventory'
import { acceptQuest, guildQuests, questSpot } from '@/engine/town'
import {
  currentArea, engageCellEncounter, enterLocation, findKind, goOutskirts, placeAt, settlementSpotNames, type CellKind,
} from '@/engine/grid'
import { syncMonsterAgents } from '@/engine/freeMove'
import { shortRest } from '@/engine/rest'
import { currentStamina, maxStamina, setStamina } from '@/engine/stamina'
import { prepareAction, resolveAction, sanitizeJudgment } from '@/engine/actions'

describe('老大六項實測修復回歸測試', () => {
  it('河谷鎮自動生成的委託只使用實際存在的建築與店名，不再出現無中生有的藥鋪送貨', () => {
    const state = newGame({ name: '檢驗者', race: 'human', classId: 'fighter', seed: 101, birthplace: 'rivervale' })
    enterLocation(state)
    const spots = settlementSpotNames(locationById('rivervale'))
    expect(spots.has('shop')).toBe(true)

    let sawDelivery = false
    for (let day = 1; day <= 25; day++) {
      state.time.day = day
      state.quests = []
      delete state.flags['guild_board:rivervale']
      const list = guildQuests(state)
      for (const q of list) {
        if (q.area === 'town' && !q.landmark && q.template) {
          const sp = questSpot(q) as CellKind
          expect(spots.has(sp)).toBe(true)
        }
        if (q.template === 'apothecary_delivery') {
          sawDelivery = true
          expect(q.title).not.toContain('藥鋪')
          expect(q.title).toContain(spots.get('shop')!)
        }
      }
    }
    expect(sawDelivery).toBe(true)
  })

  it('河谷鎮接取「討伐在河谷鎮近郊出沒的哥布林」後，進手繪近郊必定生成活體哥布林並可直接開戰', () => {
    const state = newGame({ name: '哥布林獵手', race: 'human', classId: 'fighter', seed: 202, birthplace: 'rivervale' })
    enterLocation(state)

    let goblinQuest = guildQuests(state).find((q) => q.template === 'goblin_scouts')
    for (let day = 2; !goblinQuest && day <= 40; day++) {
      state.time.day = day
      state.quests = []
      delete state.flags['guild_board:rivervale']
      goblinQuest = guildQuests(state).find((q) => q.template === 'goblin_scouts')
    }
    expect(goblinQuest).toBeDefined()
    acceptQuest(state, goblinQuest!.id)

    // 站上河谷鎮城門並進入手繪近郊
    const gate = findKind(currentArea(state), 'gate')!
    placeAt(state, currentArea(state), gate.x, gate.y)
    goOutskirts(state)

    const wild = currentArea(state)
    const idx = wild.cells.findIndex((c) => c.kind === 'quest' && c.questId === goblinQuest!.id)
    expect(idx).toBeGreaterThanOrEqual(0)
    const qCell = wild.cells[idx]!
    expect(qCell.group).toEqual([['goblin', 1]])

    // 活體怪物同步器必須把這隻委託哥布林生成成地圖活體實體（附帶 questId 供明黃水晶標記）
    const agents = syncMonsterAgents(wild, new Map(), (qid) => (qid === goblinQuest!.id ? [['goblin', 1]] : undefined))
    const gobAgent = [...agents.values()].find((m) => m.questId === goblinQuest!.id)
    expect(gobAgent).toBeDefined()
    expect(gobAgent!.leadEnemyId).toBe('goblin')

    // 點擊／靠近這隻活體哥布林可直接進入對應的討伐委託戰鬥
    const stepRes = engageCellEncounter(state, gobAgent!.cellX, gobAgent!.cellY)
    expect(stepRes.combat).toBeDefined()
    expect(stepRes.combat!.questId).toBe(goblinQuest!.id)
    expect(stepRes.combat!.combatants.some((u) => u.side === 'enemy' && u.name.includes('哥布林'))).toBe(true)
  })

  it('短休固定回復 50% 體力，工藝消耗體力調整為每小時 1 點', () => {
    const state = newGame({ name: '工匠冒險者', race: 'human', classId: 'fighter', seed: 303, birthplace: 'rhineburg' })
    enterLocation(state)
    const pc = state.party[0]!
    const maxS = maxStamina(pc)

    // 短休回復 50%
    setStamina(pc, 0)
    const restRes = shortRest(state)
    expect('report_id' in restRes).toBe(true)
    expect(currentStamina(pc)).toBe(Math.round(maxS * 0.5))

    // 工藝 3 小時只扣 3 點體力（每小時 1 點）
    setStamina(pc, 80)
    prepareAction(state, { kind: 'free', text: '打造鐵匕首' })
    expect(state.pendingAction).toBeDefined()
    state.pendingAction!.craftCheck = 'self'
    const craftReport = resolveAction(state, sanitizeJudgment(state, state.pendingAction!, { hours: 3, summary: '完成打造' }))
    expect(currentStamina(pc)).toBe(77)
    expect(craftReport.changes.stamina?.some((c) => c.actor === pc.id && c.before === 80 && c.after === 77)).toBe(true)
  })

  it('補齊 charm_glow 與 calm_draught 狀態定義，且全物品狀態與未知舊狀態均不崩潰戰鬥介面', () => {
    expect(statuses.charm_glow).toBeDefined()
    expect(statuses.charm_glow!.lust_tick).toBe(5)
    expect(statuses.calm_draught).toBeDefined()
    expect(statuses.calm_draught!.resist?.lust).toBe(-0.5)

    // 確認整個 items.json 裡所有消耗品引用的狀態都真實存在且能正常描述
    for (const item of itemRules.items) {
      if (!item.use) continue
      if (item.use.status) expect(statuses[item.use.status.id], `${item.name} -> ${item.use.status.id}`).toBeDefined()
      if (item.use.apply) expect(statuses[item.use.apply.status], `${item.name} -> ${item.use.apply.status}`).toBeDefined()
      if (item.use.cleanse) {
        for (const cid of item.use.cleanse) expect(statuses[cid], `${item.name} cleanse -> ${cid}`).toBeDefined()
      }
      expect(() => useSummary(item.use!)).not.toThrow()
    }

    // 即使殘檔或移除自訂包留下未知狀態 id，statusDef 也安全降級絕不拋錯炸掉戰鬥畫面
    expect(() => statusDef('nonexistent_legacy_status')).not.toThrow()
    expect(statusDef('nonexistent_legacy_status').name).toBe('nonexistent_legacy_status')
  })
})

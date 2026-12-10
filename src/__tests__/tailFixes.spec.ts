import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { initializeWorldPopulation, isStaffNpc, peopleHere } from '@/engine/population'
import { npcRecord } from '@/engine/npcs'
import { ensureAreaKeepers, facilityKindOfNpc, prebuildTradeStaff } from '@/engine/trade'
import { currentArea, enterLocation, getArea, outskirtsKey, questRunnableHere, settlementSpotNames, syncOutskirtsQuestMarkers } from '@/engine/grid'
import { planQuestNavigation } from '@/engine/buildingLocator'
import type { Quest } from '@/engine/types'

function createBootedGame(seed = 42, birthplace = 'dawnlight') {
  const state = newGame({ name: '測試勇者', race: 'human', classId: 'fighter', seed, birthplace })
  initializeWorldPopulation(state)
  prebuildTradeStaff(state)
  enterLocation(state, birthplace)
  return state
}

describe('tail fixes & optimizations verification', () => {
  it('assigns dedicated facility staff without residual haunts so guild & functional buildings have stationed NPCs', () => {
    const state = createBootedGame(42, 'dawnlight')
    const assigned = Object.values(state.npcs ?? {}).filter((r) => r.location === 'dawnlight' && r.facilityStaff)
    expect(assigned.length).toBeGreaterThan(0)
    for (const staff of assigned) {
      expect(staff.haunts).toBeUndefined()
      expect(isStaffNpc(staff)).toBe(true)
      expect(facilityKindOfNpc(staff)).toBeTruthy()
    }

    // 進入冒險者公會室內，確認公會接待員駐守在場
    getArea(state, 'dawnlight/guild_in')
    state.position = { area: 'dawnlight/guild_in', x: 2, y: 2 }
    ensureAreaKeepers(state, currentArea(state))
    const inGuild = peopleHere(state)
    expect(inGuild.some((p) => facilityKindOfNpc(p.rec) === 'guild')).toBe(true)
  })

  it('resolves full town quest spot names and navigates to tavern door/interior instead of stopping at outer wall', () => {
    const state = createBootedGame(101, 'dawnlight')
    const spotMap = settlementSpotNames('dawnlight')
    expect(spotMap.get('tavern')).toBeTruthy()
    expect(spotMap.get('guild')).toBeTruthy()

    // 模擬「酒館地窖除鼠」城內委託
    const cellarQuest: Quest = {
      id: 'q_test_cellar_rats',
      title: '清理酒館地窖的巨鼠',
      giver: 'dawnlight',
      target: 'dawnlight',
      area: 'town',
      rank: 'F',
      template: 'cellar_rats',
      monster: 'giant_rat',
      goal: 1,
      progress: 0,
      reward_cc: 35,
      status: 'accepted',
    }
    state.quests.push(cellarQuest)

    // 站在城門入口的一般街道格時，不可誤報「已抵達」，必須給出走向酒館正門或室內的 walk 路線
    expect(questRunnableHere(state, cellarQuest)).toBe(false)
    const plan = planQuestNavigation(state, cellarQuest)
    expect(plan.kind).toBe('walk')
    if (plan.kind === 'walk') {
      expect(plan.route.length).toBeGreaterThan(0)
      const last = plan.route[plan.route.length - 1]!
      getArea(state, last.areaKey)
      state.position = { area: last.areaKey, x: last.x, y: last.y }
      expect(questRunnableHere(state, cellarQuest)).toBe(true)
    }
  })

  it('navigates from town to outskirts quest marker for giant_rat clear quests', () => {
    const state = createBootedGame(202, 'dawnlight')
    const ratQuest: Quest = {
      id: 'q_test_outskirts_rats',
      title: '清剿巨鼠',
      giver: 'dawnlight',
      target: 'dawnlight',
      area: 'outskirts',
      rank: 'F',
      monster: 'giant_rat',
      goal: 1,
      progress: 0,
      reward_cc: 40,
      status: 'accepted',
    }
    state.quests.push(ratQuest)

    // 在城內點擊郊外清剿巨鼠尋路：應規劃前往郊外入口
    const fromTown = planQuestNavigation(state, ratQuest)
    expect(fromTown.kind).toBe('walk')

    // 進入郊外後：應生成 ❗ 委託怪物格並能精準導航至該格
    getArea(state, outskirtsKey('dawnlight'))
    state.position = { area: outskirtsKey('dawnlight'), x: 1, y: 1 }
    syncOutskirtsQuestMarkers(state)
    const inOutskirts = planQuestNavigation(state, ratQuest)
    expect(['walk', 'here']).toContain(inOutskirts.kind)
  })
})

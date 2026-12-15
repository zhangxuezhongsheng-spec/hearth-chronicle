import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { initializeWorldPopulation, isStaffNpc, peopleHere } from '@/engine/population'
import { npcRecord } from '@/engine/npcs'
import { ensureAreaKeepers, facilityKindOfNpc, prebuildTradeStaff } from '@/engine/trade'
import { afterCombat, currentArea, engageCellEncounter, enterLocation, getArea, outskirtsKey, pathTo, questRunnableHere, settlementSpotNames, syncOutskirtsQuestMarkers, walkable } from '@/engine/grid'
import { findSmoothPath, syncMonsterAgents } from '@/engine/freeMove'
import { planQuestNavigation } from '@/engine/buildingLocator'
import type { Quest } from '@/engine/types'
import { fightToEnd } from './helpers/fight'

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

  it('allows crossing building counters without collision so targets behind full-width counters are reachable', () => {
    expect(walkable({ kind: 'counter' })).toBe(true)
    const state = createBootedGame(303, 'rhineburg')
    const bank = getArea(state, 'rhineburg/avenue_j_in')
    expect(bank.cells.some((c) => c.kind === 'counter')).toBe(true)
    // 從門口 (4,6) 跨越 y=2 的整排櫃檯直達後方 (4,1)
    state.position = { area: 'rhineburg/avenue_j_in', x: 4, y: 6 }
    const gridPath = pathTo(state, 4, 1)
    expect(gridPath).not.toBeNull()
    const smooth = findSmoothPath(bank, { x: 4.5, y: 6.5 }, { x: 4.5, y: 1.5 })
    expect(smooth).not.toBeNull()
  })

  it('always spawns live giant_rat in tavern interior for cellar_rats quest even if tavern was visited earlier', () => {
    const state = createBootedGame(404, 'dawnlight')
    // 先進過一次酒館（模擬玩家接任務前已逛過酒館並快取了地圖）
    const visitedBefore = getArea(state, 'dawnlight/tavern_in')
    expect(visitedBefore.cells.some((c) => c.kind === 'quest')).toBe(false)

    const cellarQuest: Quest = {
      id: 'q_live_cellar_rats',
      title: '驅趕晨光城酒館地窖的巨鼠',
      giver: 'dawnlight',
      target: 'dawnlight',
      area: 'town',
      rank: 'F',
      kind: 'pest',
      template: 'cellar_rats',
      goal: 1,
      progress: 0,
      reward_cc: 35,
      status: 'accepted',
    }
    state.quests.push(cellarQuest)

    // 尋路應直達酒館室內 dawnlight/tavern_in
    const nav = planQuestNavigation(state, cellarQuest)
    expect(nav.kind).toBe('walk')
    if (nav.kind === 'walk') {
      expect(nav.route[nav.route.length - 1]?.areaKey).toBe('dawnlight/tavern_in')
    }

    const tavern = getArea(state, 'dawnlight/tavern_in')
    const qIdx = tavern.cells.findIndex((c) => !c.done && c.kind === 'quest' && c.questId === cellarQuest.id)
    expect(qIdx).toBeGreaterThanOrEqual(0)
    const qx = qIdx % tavern.width
    const qy = Math.floor(qIdx / tavern.width)

    // 同步活體怪物實體：酒館室內必須刷出 giant_rat
    const agents = syncMonsterAgents(tavern, new Map(), () => [['giant_rat', 2]])
    expect(agents.size).toBe(1)
    const ratAgent = [...agents.values()][0]!
    expect(ratAgent.leadEnemyId).toBe('giant_rat')
    expect(ratAgent.questId).toBe(cellarQuest.id)

    // 點擊／接觸該巨鼠觸發戰鬥，場景為「晨光城的酒館地窖」且綁定 questId
    state.position = { area: 'dawnlight/tavern_in', x: qx, y: qy }
    const res = engageCellEncounter(state, qx, qy)
    expect(res.combat).toBeTruthy()
    expect(state.combat?.questId).toBe(cellarQuest.id)
    expect(state.combat?.scene).toContain('酒館地窖')

    // 打贏巨鼠後，委託應自動轉為 ready（可交付），且酒館內的巨鼠消失
    state.party[0]!.hp = 999
    state.combat!.combatants.find((c) => c.id === 'pc')!.hp = 999
    const report = fightToEnd(state)
    afterCombat(state, report)
    expect(cellarQuest.status).toBe('ready')
    const tavernAfter = getArea(state, 'dawnlight/tavern_in')
    expect(tavernAfter.cells.some((c) => !c.done && c.kind === 'quest' && c.questId === cellarQuest.id)).toBe(false)
  })
})

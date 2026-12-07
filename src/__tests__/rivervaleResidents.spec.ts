import { describe, expect, it } from 'vitest'
import { enterLocation, getArea } from '@/engine/grid'
import { npcRecord } from '@/engine/npcs'
import {
  areaOf,
  initializeWorldPopulation,
  npcCell,
  peopleHere,
  syncTownNpcMovement,
  whereToday,
  whereaboutsText,
} from '@/engine/population'
import { advanceTime, newGame } from '@/engine/state'
import { setFlag } from '@/engine/storyFlags'
import { startNpcJourney } from '@/engine/npcJourney'
import { syncNpcAgents, tickNpcAgents } from '@/engine/freeMove'

describe('Rivervale 11 resident NPC behavior & movement fixes', () => {
  it('walks sleeping adventurers indoors to rest and hides them overnight instead of freezing outdoors', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 21, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.time = { day: 1, hour: 15, minute: 0 }
    syncTownNpcMovement(state)

    // 推進到凌晨 03:00（絕大多數冒險者都進入 sleep 狀態）
    for (let h = 0; h < 12; h++) advanceTime(state, 1) // Day 2 03:00

    // 沒有任何已入睡的常駐冒險者滯留在河谷鎮郊外或室外街道罰站
    const checked = ['npc_borin', 'npc_kaspar_nord', 'npc_rein', 'npc_gero', 'npc_stella']
    let sleptIndoors = 0
    for (const id of checked) {
      const rec = npcRecord(state, id)!
      const mv = state.npcMovement?.[id]
      if (!mv) continue
      if (mv.scheduleKey?.endsWith(':sleep') && mv.status === 'arrived') {
        expect(mv.position.area).toBe('rivervale/bank_i_in')
        expect(areaOf(state, rec)).toBeUndefined()
        expect(whereaboutsText(state, rec)).toContain('歇息')
        sleptIndoors++
      }
      // 凌晨 03:00 絕不可有任何人還停在河谷鎮郊外
      expect(areaOf(state, rec)).not.toBe('rivervale/outskirts')
    }
    expect(sleptIndoors).toBeGreaterThanOrEqual(2)

    // 推進到白天 09:00：昨天入睡的常駐角色順利從旅店起床走出來參加白天活動
    for (let h = 0; h < 6; h++) advanceTime(state, 1) // Day 2 09:00
    let awakeCount = 0
    for (const id of checked) {
      const rec = npcRecord(state, id)!
      if (areaOf(state, rec)?.startsWith('rivervale/')) awakeCount++
    }
    expect(awakeCount).toBeGreaterThanOrEqual(2)
  })

  it('keeps npc_borin active in Rivervale when his haunt rolls unreachable trail-only snowridge', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 7, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    const borin = npcRecord(state, 'npc_borin')!
    const snowDay = Array.from({ length: 40 }, (_, i) => i + 2).find(
      (d) => whereToday(borin, d)?.location === 'snowridge' && whereToday(borin, d - 1)?.location === 'rivervale',
    )!
    expect(snowDay).toBeDefined()

    // 先在無世界 Boss 分流的白天於河谷鎮接管波林（若某時段剛好被抽進世界 Boss 墓地，改挑該日其他清醒時段）
    const initHour = [8, 9, 13, 17].find((h) => {
      state.time = { day: snowDay - 1, hour: h, minute: 0 }
      return areaOf(state, borin)?.startsWith('rivervale/')
    })!
    expect(initHour).toBeDefined()
    state.time = { day: snowDay - 1, hour: initHour, minute: 0 }
    syncTownNpcMovement(state)
    expect(state.npcMovement?.npc_borin).toBeDefined()

    // 切到抽中 snowridge 的那一天，推進到白天 09:00 → 15:00
    state.time = { day: snowDay, hour: 8, minute: 0 }
    syncTownNpcMovement(state)
    const startPos = structuredClone(state.npcMovement!.npc_borin!.position)
    for (let h = 0; h < 7; h++) advanceTime(state, 1) // 15:00

    // 不會進入無效跨城旅程，也不會僵死原地不動
    expect(state.npcJourneys?.npc_borin).toBeUndefined()
    const endMv = state.npcMovement!.npc_borin!
    expect(endMv.scheduleKey).toContain(`${snowDay}:rivervale:`)
    const moved = endMv.position.area !== startPos.area
      || Math.hypot(endMv.position.x - startPos.x, endMv.position.y - startPos.y) > 0.5
    expect(moved).toBe(true)
  })

  it('keeps town-only residents (Kaspar & Starlight Trio) inside town instead of wandering into outskirts', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 13, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.time = { day: 1, hour: 8, minute: 0 }
    syncTownNpcMovement(state)

    for (let h = 0; h < 12; h++) {
      advanceTime(state, 1)
      for (const id of ['npc_kaspar_nord', 'npc_stella', 'npc_noir', 'npc_pom']) {
        const rec = npcRecord(state, id)!
        expect(areaOf(state, rec), `${id} at hour ${state.time.hour}`).not.toBe('rivervale/outskirts')
      }
    }
  })

  it('respects Starlight Trio lover backstage fixed cells over squad following, reports leader journey in whereabouts, and smoothly follows leader on map', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 5, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)

    // 1) 隊長出差趕路時，隊員 whereaboutsText 正確顯示隨隊長趕路，不再「行蹤不明」
    state.time = { day: 2, hour: 10, minute: 0 }
    const journey = startNpcJourney({
      npcId: 'npc_stella',
      origin: 'rivervale',
      destination: 'dawnlight',
      atGate: { location: 'rivervale', gate: 'rivervale/bank' },
      destinationGate: 'dawnlight/gate',
      day: 1,
    })!
    expect(journey).not.toBeNull()
    state.npcJourneys = { npc_stella: journey }
    expect(whereaboutsText(state, npcRecord(state, 'npc_noir')!)).toContain('隨史黛拉')
    expect(whereaboutsText(state, npcRecord(state, 'npc_pom')!)).toContain('隨史黛拉')
    delete state.npcJourneys.npc_stella

    // 2) 觸發戀人夜間後台 stage 時，諾瓦 (3,1) 與波姆 (1,2) 保留自己的專屬固定座標，不被拉去擠在史黛拉 (1,1) 旁
    setFlag(state, 'stella_lover', true)
    setFlag(state, 'noir_lover', true)
    setFlag(state, 'pom_lover', true)
    setFlag(state, 'group_idols_done', true)
    state.time = { day: 2, hour: 21, minute: 0 }
    const backstage = getArea(state, 'sm/sm_idol_backstage')
    expect(npcCell(state, npcRecord(state, 'npc_stella')!, backstage)).toEqual({ x: 1, y: 1 })
    expect(npcCell(state, npcRecord(state, 'npc_noir')!, backstage)).toEqual({ x: 3, y: 1 })
    expect(npcCell(state, npcRecord(state, 'npc_pom')!, backstage)).toEqual({ x: 1, y: 2 })

    // 3) 地圖即時仿真中，固定小隊隊員會平滑跟隨隊長移動
    const bank = getArea(state, 'rivervale/bank')
    const agents = syncNpcAgents(new Map(), [
      { id: 'npc_rein', x: 14, y: 8, role: 'adventurer', isAdventurer: true },
      { id: 'npc_lulu', x: 10, y: 8, role: 'adventurer', isAdventurer: true, followLeaderId: 'npc_rein' },
    ])
    const rein = agents.get('npc_rein')!
    const lulu = agents.get('npc_lulu')!
    rein.timer = 99
    for (let i = 0; i < 80; i++) tickNpcAgents(bank, agents, 0.05, { x: 2, y: 2 }, false)
    expect(Math.hypot(rein.fx - lulu.fx, rein.fy - lulu.fy)).toBeLessThanOrEqual(1.5)
  })
})

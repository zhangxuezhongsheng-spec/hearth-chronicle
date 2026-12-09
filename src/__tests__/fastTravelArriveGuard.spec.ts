// 大世界快速旅行「繞過終點格偶遇／抵達卡死」的回歸測試
import { describe, expect, it } from 'vitest'
import { finishCombat } from '@/engine/combat'
import { afterCombat, enterLocation, move, standOn } from '@/engine/grid'
import {
  answerRoadEvent,
  bypassRoadEncounter,
  engageRoadEncounter,
  leaveSide,
  peekNextRoadEncounter,
  ROAD_KEY,
  startJourney,
} from '@/engine/road'
import { newGame } from '@/engine/state'
import type { GameState } from '@/engine/types'

function game(seed = 3): GameState {
  const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed, birthplace: 'soriel' })
  enterLocation(state)
  standOn(state, 'gate')
  state.money_cc = 5000
  state.inventory.push({ name: '乾糧', qty: 30 })
  state.guild!.rank = 'E'
  return state
}

/** 直接把旅途推到「終點前一格」，中間格全部標成已處理 */
function parkBeforeArrive(state: GameState) {
  const area = state.areas![ROAD_KEY]!
  const arriveIdx = area.cells.findIndex((c) => c.kind === 'arrive')
  expect(arriveIdx).toBeGreaterThan(0)
  for (let i = 0; i < arriveIdx; i++) area.cells[i]!.done = true
  state.position = { area: ROAD_KEY, x: arriveIdx - 1, y: 0, prev: { x: arriveIdx - 1, y: 0 } }
  return arriveIdx
}

/** 終點格上掛著一個 NPC 偶遇（舊版本會在這格彈「參與／不參與」） */
function pendingMeeting(state: GameState) {
  state.road!.pendingNpcMeeting = {
    cellIndex: 0,
    npcId: 'npc_test',
    npcName: '旅人',
    originId: 'soriel',
    originName: '索里耶爾',
    destinationId: 'rivervale',
    destinationName: '河谷鎮',
    known: false,
  } as never
}

describe('fast travel at the last cell', () => {
  it('never offers an encounter on the arrive cell (even with a pending NPC meeting)', () => {
    const state = game()
    startJourney(state, 'rivervale')
    parkBeforeArrive(state)
    pendingMeeting(state)
    expect(peekNextRoadEncounter(state)).toBeNull()
  })

  it('bypassing on the cell before arrive settles the journey instead of stalling', () => {
    const state = game()
    startJourney(state, 'rivervale')
    parkBeforeArrive(state)
    pendingMeeting(state)
    bypassRoadEncounter(state)
    expect(state.road).toBeUndefined()
    expect(state.location).toBe('rivervale')
  })

  it('engaging on the cell before arrive settles the journey instead of stalling', () => {
    const state = game()
    startJourney(state, 'rivervale')
    parkBeforeArrive(state)
    engageRoadEncounter(state)
    expect(state.road).toBeUndefined()
    expect(state.location).toBe('rivervale')
  })

  it('a full journey that skips every road encounter still arrives without stalling', () => {
    for (const seed of [5, 11, 23]) {
      const state = game(seed)
      startJourney(state, 'albena')
      for (let i = 0; i < 400 && state.road; i++) {
        if (state.roadEvent) {
          answerRoadEvent(state, 0)
          if (state.side) leaveSide(state)
          continue
        }
        if (state.pendingMasterEvent) delete state.pendingMasterEvent
        if (state.combat) {
          for (const c of state.combat.combatants) if (c.side === 'enemy') c.hp = 0
          state.combat.status = 'victory'
          afterCombat(state, finishCombat(state))
          continue
        }
        if (peekNextRoadEncounter(state)) {
          bypassRoadEncounter(state)
          if (state.side) leaveSide(state)
          continue
        }
        const r = move(state, 1, 0)
        if (r.combat) {
          for (const c of state.combat!.combatants) if (c.side === 'enemy') c.hp = 0
          state.combat!.status = 'victory'
          afterCombat(state, finishCombat(state))
        }
      }
      expect(state.road, `seed ${seed} 應該抵達終點`).toBeUndefined()
      expect(state.location).toBe('albena')
    }
  })
})

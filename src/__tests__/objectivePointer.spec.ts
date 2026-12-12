import { describe, expect, it } from 'vitest'
import { enterCampMap } from '@/engine/campMaps'
import { initDeprivedPrologue } from '@/engine/deprivedPrologue'
import { currentArea, enterLocation } from '@/engine/grid'
import { isPointerCell, objectivePointer } from '@/engine/objectivePointer'
import { newGame } from '@/engine/state'
import { setFlag } from '@/engine/storyFlags'
import { setTrackedTask } from '@/engine/taskTracker'
import type { GameState } from '@/engine/types'

/** 剛從校場回到奴隸營房（還沒睡）：任務是「回奴隸營房休息」 */
function atBarracks(): GameState {
  const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 3, birthplace: 'dawnlight' })
  initDeprivedPrologue(state)
  state.pendingCutscene = null
  setFlag(state, 'deprived_tutorial_camp_started')
  setTrackedTask(state, { kind: 'story', id: 'deprived_prologue' })
  enterCampMap(state, 'barracks')
  return state
}

describe('objective pointer', () => {
  it('points at the bed when sleeping in the slave barracks', () => {
    const state = atBarracks()
    const pointer = objectivePointer(state)
    expect(pointer?.cell).toBeDefined()
    const area = currentArea(state)
    const { x, y } = pointer!.cell!
    // 黃寶石掛在可以睡的床上：這正是「在床上休息沒有高亮」要補的那一格
    expect(area.cells[y * area.width + x]?.kind).toBe('bed')
    expect(isPointerCell(pointer, x, y)).toBe(true)
    expect(isPointerCell(pointer, x + 1, y)).toBe(false)
  })

  it('points the arrow at an exit when the target is elsewhere', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 3, birthplace: 'dawnlight' })
    initDeprivedPrologue(state)
    state.pendingCutscene = null
    setFlag(state, 'deprived_tutorial_camp_started')
    setTrackedTask(state, { kind: 'story', id: 'deprived_prologue' })
    enterLocation(state)
    const pointer = objectivePointer(state)
    expect(pointer?.cell).toBeUndefined()
    expect(pointer?.arrow).toBeDefined()
    expect(Number.isFinite(pointer!.arrow!.angle)).toBe(true)
    expect(pointer!.arrow!.text.length).toBeGreaterThan(0)
  })

  it('stays quiet when nothing is tracked', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 3, birthplace: 'dawnlight' })
    initDeprivedPrologue(state)
    state.pendingCutscene = null
    delete (state as { trackedTask?: unknown }).trackedTask
    delete (state as { stories?: unknown }).stories
    expect(objectivePointer(state)).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { stories } from '@/engine/data'
import { newGame } from '@/engine/state'
import { activeTrackableTasks, cycleTrackedTask, isTaskTracked, resolveTrackedTask, setTrackedTask, toggleTrackedTask } from '@/engine/taskTracker'
import type { Quest } from '@/engine/types'

function makeQuest(id: string, title: string, overrides: Partial<Quest> = {}): Quest {
  return {
    id,
    title,
    rank: 'E',
    area: 'outskirts',
    target: 'dawnlight',
    giver: 'dawnlight',
    kind: 'hunt',
    goal: 3,
    progress: 0,
    reward_cc: 120,
    status: 'accepted',
    ...overrides,
  }
}

describe('taskTracker', () => {
  it('returns null when there are no active quests or stories', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 42 })
    state.quests = []
    state.stories = {}
    expect(activeTrackableTasks(state)).toEqual([])
    expect(resolveTrackedTask(state)).toBeNull()
  })

  it('prefers ready-to-turn-in quests automatically and respects manual pin + toggle + cycling', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 42 })
    const q1 = makeQuest('q_alpha', '清剿史萊姆', { progress: 1, goal: 3 })
    const q2 = makeQuest('q_beta', '採集晨霧草', { progress: 3, goal: 3, status: 'ready' })
    const stDef = stories[0]!
    state.quests = [q1, q2]
    state.stories = {
      [stDef.id]: { id: stDef.id, status: 'active', done: [], log: [] } as never,
    }

    // 自動優先選擇可交付的委託
    const auto = resolveTrackedTask(state)
    expect(auto?.ref).toEqual({ kind: 'quest', id: 'q_beta' })
    expect(auto?.ready).toBe(true)
    expect(auto?.manual).toBe(false)

    // 手動指定追蹤 q_alpha
    setTrackedTask(state, { kind: 'quest', id: 'q_alpha' })
    expect(isTaskTracked(state, { kind: 'quest', id: 'q_alpha' })).toBe(true)
    const pinned = resolveTrackedTask(state)
    expect(pinned?.ref).toEqual({ kind: 'quest', id: 'q_alpha' })
    expect(pinned?.manual).toBe(true)

    // 手動指定追蹤特殊任務
    setTrackedTask(state, { kind: 'story', id: stDef.id })
    expect(resolveTrackedTask(state)?.ref).toEqual({ kind: 'story', id: stDef.id })

    // 循環切換到下一條（繞回 q_beta）
    const cycled = cycleTrackedTask(state, 1)
    expect(cycled?.ref).toEqual({ kind: 'quest', id: 'q_beta' })
    expect(state.trackedTask).toEqual({ kind: 'quest', id: 'q_beta' })

    // 再次切換同一條會取消手動釘選
    toggleTrackedTask(state, { kind: 'quest', id: 'q_beta' })
    expect(state.trackedTask).toBeUndefined()

    // 若手動追蹤的委託已完成，自動回退到其他進行中委託
    setTrackedTask(state, { kind: 'quest', id: 'q_alpha' })
    q1.status = 'completed'
    const fallback = resolveTrackedTask(state)
    expect(fallback?.ref).toEqual({ kind: 'quest', id: 'q_beta' })
    expect(fallback?.manual).toBe(false)
  })
})

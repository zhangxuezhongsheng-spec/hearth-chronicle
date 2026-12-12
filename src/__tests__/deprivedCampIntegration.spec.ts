import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { finishDeprivedAssembly } from '@/engine/deprivedPrologue'
import { currentArea, move, pathTo } from '@/engine/grid'
import { enterSpecial } from '@/engine/specialMaps'
import { isBarracksBed, longRestBlocked } from '@/engine/rest'
import { activeNodes } from '@/engine/story'
import { hasFlag } from '@/engine/storyFlags'
import { useGame } from '@/stores/game'

afterEach(() => vi.useRealTimers())

describe('灰石堡序章營房完整流程', () => {
  it('集合後在真正的營房床邊進營地，骰局勝出後睡到次日並解鎖隊長', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('測試', 'human', 'fighter', undefined, { birthplace: 'dawnlight', origin: 'deprived' })
    const s = game.state!
    s.pendingCutscene = null
    const route = pathTo(s, 12, 10)!
    expect(route.length).toBeGreaterThan(0)
    for (const point of route) {
      const previous = s.position!
      move(s, point.x - previous.x, point.y - previous.y)
    }
    expect(s.pendingCutscene).toBe('deprived_assembly')
    finishDeprivedAssembly(s)
    s.pendingCutscene = null // 過場組件關閉
    expect(s.party.some(m => m.id === 'npc_rune')).toBe(true)
    expect(activeNodes(s).some(n => n.ref === 'deprived_prologue:find_captain')).toBe(false)

    // 使用真正的營房定義和床鋪，而不是在旅店格上偽造床。
    enterSpecial(s, 'sm_deprived_barracks')
    expect(currentArea(s).key).toBe('sm/sm_deprived_barracks')
    const bedRoute = pathTo(s, 2, 1)!
    expect(bedRoute.length).toBeGreaterThan(0)
    for (const point of bedRoute) {
      const previous = s.position!
      move(s, point.x - previous.x, point.y - previous.y)
    }
    expect(isBarracksBed(s)).toBe(true)
    expect(longRestBlocked(s, 'barracks')).toBeNull()
    await game.startCampLongRest('barracks')
    expect(game.inCampMap).toBe(true)
    await game.finishCampAndSleep()
    expect(game.inCampMap).toBe(true)
    expect(hasFlag(s, 'deprived_tutorial_sleep_done')).toBe(false)
    const result = game.settleCampFarkle({ opponentId: 'npc_rune', opponentName: '魯恩', outcome: 'win', playerScore: 1500, opponentScore: 500, targetScore: 1500, stakeCc: 0, freePlay: true })
    expect(result?.tutorialOutcome).toBe('win')
    expect(hasFlag(s, 'deprived_tutorial_dice_done')).toBe(true)
    expect(s.inventory.find(i => i.name === '幸運黃銅骰')?.qty).toBe(1)
    const day = s.time.day
    vi.useFakeTimers()
    const sleep = game.finishCampAndSleep()
    await vi.advanceTimersByTimeAsync(2200)
    await sleep
    expect(game.inCampMap).toBe(false)
    expect(s.position?.area).toBe('sm/sm_deprived_barracks')
    expect(s.time).toMatchObject({ day: day + 1, hour: 8, minute: 0 })
    expect(hasFlag(s, 'deprived_tutorial_sleep_done')).toBe(true)
    expect(activeNodes(s).some(n => n.ref === 'deprived_prologue:find_captain')).toBe(true)
    const keep = s.areas!['sm/sm_deprived_keep']!
    expect(keep.cells[3 * keep.width + 12]?.storyNode).toBe('deprived_prologue:find_captain')
  })
})

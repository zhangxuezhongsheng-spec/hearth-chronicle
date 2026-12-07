// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import D20Overlay, { type DiceRollCue } from '@/components/D20Overlay.vue'
import { act, probePlayerAttack, startCombat } from '@/engine/combat'
import { newGame } from '@/engine/state'

const playDiceRoll = vi.fn()
const playDiceStepLand = vi.fn()
const playDiceLand = vi.fn()

vi.mock('@/fx/combatSfx', () => ({
  playDiceRoll: (...args: unknown[]) => playDiceRoll(...args),
  playDiceStepLand: (...args: unknown[]) => playDiceStepLand(...args),
  playDiceLand: (...args: unknown[]) => playDiceLand(...args),
}))

afterEach(() => {
  playDiceRoll.mockReset()
  playDiceStepLand.mockReset()
  playDiceLand.mockReset()
  vi.useRealTimers()
})

describe('D20Overlay dual opposed dice (hit first, evade second)', () => {
  it('places party attack on left / enemy evade on right and rolls hit then evade with staged SFX', async () => {
    vi.useFakeTimers()
    const cue: DiceRollCue = {
      id: 1,
      actorName: '林恩',
      actorSide: 'party',
      targetName: '巨鼠 A',
      actionName: '戰鬥節奏',
      natural: 15,
      total: 19,
      dc: 15,
      dcName: '迴避',
      evadeNatural: 12,
      result: 'success',
    }
    const wrapper = mount(D20Overlay, { props: { cue, speed: 1 } })
    await nextTick()

    // 左側我方命中、右側敵方閃避
    const leftCol = wrapper.find('.col-left')
    const rightCol = wrapper.find('.col-right')
    expect(leftCol.text()).toContain('我方・命中骰')
    expect(leftCol.text()).toContain('林恩')
    expect(rightCol.text()).toContain('敵方・閃避骰')
    expect(rightCol.text()).toContain('巨鼠 A')

    // 階段 1：先擲命中骰（左滾動、右待命）
    expect(leftCol.classes()).toContain('state-rolling')
    expect(rightCol.classes()).toContain('state-waiting')
    expect(playDiceRoll).toHaveBeenCalledWith(1, 'hit')
    expect(playDiceStepLand).not.toHaveBeenCalled()

    // 命中骰定格（580ms）
    vi.advanceTimersByTime(580)
    await nextTick()
    expect(leftCol.classes()).toContain('state-landed')
    expect(leftCol.text()).toContain('15')
    expect(leftCol.text()).toContain('= 19')
    expect(rightCol.classes()).toContain('state-waiting')
    expect(playDiceStepLand).toHaveBeenCalledWith('hit')

    // 階段 2：停頓 240ms 後輪到右側敵方擲閃避骰
    vi.advanceTimersByTime(240)
    await nextTick()
    expect(rightCol.classes()).toContain('state-rolling')
    expect(playDiceRoll).toHaveBeenCalledWith(1, 'evade')

    // 階段 3：閃避骰定格（再過 560ms），揭曉勝負並發出 landed
    vi.advanceTimersByTime(560)
    await nextTick()
    expect(rightCol.classes()).toContain('state-landed')
    expect(rightCol.text()).toContain('12')
    expect(rightCol.text()).toContain('= 15')
    expect(wrapper.text()).toContain('命中！')
    expect(leftCol.classes()).toContain('winner')
    expect(rightCol.classes()).toContain('loser')
    expect(playDiceLand).toHaveBeenCalledWith('success')
    expect(wrapper.emitted('landed')?.[0]).toEqual([1])

    // 展示結束發出 done
    vi.advanceTimersByTime(1020)
    await nextTick()
    expect(wrapper.emitted('done')?.[0]).toEqual([1])
    wrapper.unmount()
  })

  it('places enemy attack on right / party evade on left, still rolling hit first then party evade', async () => {
    vi.useFakeTimers()
    const cue: DiceRollCue = {
      id: 2,
      actorName: '哥布林',
      actorSide: 'enemy',
      targetName: '林恩',
      actionName: '短劍',
      natural: 8,
      total: 11,
      dc: 16,
      dcName: '迴避',
      evadeNatural: 14,
      result: 'fail',
    }
    const wrapper = mount(D20Overlay, { props: { cue, speed: 2 } })
    await nextTick()

    const leftCol = wrapper.find('.col-left')
    const rightCol = wrapper.find('.col-right')
    // 敵方進攻時：左邊顯示我方閃避骰、右邊顯示敵方命中骰
    expect(leftCol.text()).toContain('我方・閃避骰')
    expect(leftCol.text()).toContain('林恩')
    expect(rightCol.text()).toContain('敵方・命中骰')
    expect(rightCol.text()).toContain('哥布林')

    // 依然先滾右側的命中骰，左側閃避待命
    expect(rightCol.classes()).toContain('state-rolling')
    expect(leftCol.classes()).toContain('state-waiting')
    expect(playDiceRoll).toHaveBeenCalledWith(2, 'hit')

    vi.advanceTimersByTime(300 + 120)
    await nextTick()
    expect(rightCol.classes()).toContain('state-landed')
    expect(leftCol.classes()).toContain('state-rolling')
    expect(playDiceRoll).toHaveBeenCalledWith(2, 'evade')

    vi.advanceTimersByTime(290)
    await nextTick()
    expect(leftCol.classes()).toContain('state-landed')
    expect(leftCol.classes()).toContain('winner')
    expect(rightCol.classes()).toContain('loser')
    expect(wrapper.text()).toContain('閃避成功！')
    expect(playDiceLand).toHaveBeenCalledWith('fail')
    wrapper.unmount()
  })

  it('records dc_natural in combat engine attackRoll and exposes evadeNatural via probePlayerAttack', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 303 })
    const combat = startCombat(state, [['goblin', 1]], { deploy: false, tactical: true })
    combat.phase = 'active'
    const pc = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    pc.pos = { x: 2, y: 3 }
    foe.pos = { x: 3, y: 3 }
    combat.grid!.tiles[3 * combat.grid!.width + 2] = 'ground'
    combat.grid!.tiles[3 * combat.grid!.width + 3] = 'ground'
    combat.order = [pc.id, foe.id]
    combat.turn = 0
    pc.ap = 6

    const probe = probePlayerAttack(state, { type: 'attack', target: foe.id })
    expect(probe?.hitRoll?.actorSide).toBe('party')
    expect(probe?.hitRoll?.evadeNatural).toBeGreaterThanOrEqual(1)
    expect(probe?.hitRoll?.evadeNatural).toBeLessThanOrEqual(20)

    act(state, { type: 'attack', target: foe.id })
    const attackEntry = combat.timeline.find((t) => t.actor === pc.id && t.roll?.dc_name === '迴避')
    expect(attackEntry?.roll?.dc_natural).toBeGreaterThanOrEqual(1)
    expect(attackEntry?.roll?.dc_natural).toBeLessThanOrEqual(20)
  })
})

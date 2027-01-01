import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import CombatGrid from '@/components/CombatGrid.vue'
import CombatView from '@/components/CombatView.vue'
import { entryPlaybackMs, moveStepMs } from '@/components/combatPlayback'
import { useGame } from '@/stores/game'
import { createCombatShowcaseSave } from '@/engine/demoSave'
import type { TimelineEntry } from '@/engine/types'

vi.mock('@/fx/combatSfx', () => ({
  playCombatSfx: vi.fn(),
  playDiceRoll: vi.fn(),
  playDiceStepLand: vi.fn(),
  playDiceLand: vi.fn(),
  sfxKindForElement: () => 'physical',
}))

let wrapper: VueWrapper | undefined
let frames: Map<number, FrameRequestCallback>
let frameId: number
const entry = (value: Partial<TimelineEntry>): TimelineEntry => ({ seq: 1, actor: 'pc', action: '攻擊', result: 'success', ...value })

beforeEach(() => {
  setActivePinia(createPinia())
  frames = new Map()
  frameId = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

function setup() {
  const combat = createCombatShowcaseSave().combat!
  combat.phase = 'active'
  const pc = combat.combatants.find(c => c.id === 'pc')!
  pc.pos = { x: 2, y: 3 }
  const foe = combat.combatants.find(c => c.side === 'enemy')!
  foe.pos = { x: 5, y: 3 }
  combat.combatants = [pc, foe]
  combat.order = [pc.id, foe.id]
  wrapper = mount(CombatGrid, { props: {
    combat, pending: null, targets: [], diceCue: null, shownHp: c => c.hp,
    shownDown: () => false, speed: 1,
  } })
  return { combat, pc, foe, grid: wrapper.vm as unknown as { playEntryFx(t: TimelineEntry): void } }
}

describe('戰棋動畫回歸', () => {
  it.each([1, 2] as const)('%sx 長移動不被 1250ms 上限截斷', speed => {
    const path = Array.from({ length: 15 }, (_, x) => ({ x, y: 0 }))
    expect(entryPlaybackMs(entry({ action: '移動至', movePath: path }), speed, 10)).toBeGreaterThan(14 * moveStepMs(speed))
  })

  it.each([1, 2] as const)('%sx 積壓攻擊仍等受擊動畫完成', speed => {
    expect(entryPlaybackMs(entry({ target: 'e1' }), speed, 10)).toBeGreaterThan(490 * (speed === 1 ? 1.32 : 1))
  })

  it('瞬移不計步行等待，多單位移動取最長路徑', () => {
    const long = Array.from({ length: 15 }, (_, x) => ({ x, y: 0 }))
    const short = long.slice(0, 3)
    const value = entry({ moves: [{ id: 'pc', path: short }, { id: 'e1', path: long, teleport: true }] })
    expect(entryPlaybackMs(value, 1, 0)).toBe(2 * moveStepMs(1) + 140)
  })

  it('移動仍在播放時追加攻擊不會清掉移動的等待', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    localStorage.setItem('elondia.combatDiceAnim', '0')
    localStorage.setItem('elondia.combatSpeed', '1')
    const game = useGame()
    game.state = createCombatShowcaseSave()
    const combat = game.state.combat!
    combat.phase = 'active'
    const pcIdx = combat.order.indexOf('pc')
    if (pcIdx > 0) {
      combat.order.splice(pcIdx, 1)
      combat.order.unshift('pc')
    }
    combat.turn = 0
    wrapper = mount(CombatView)
    const base = wrapper.vm.$.setupState.played as number
    const child = wrapper.findComponent(CombatGrid)
    const played = () => wrapper!.vm.$.setupState.played as number
    const path = Array.from({ length: 9 }, (_, x) => ({ x, y: 3 }))
    combat.timeline.push(entry({ action: '移動至', movePath: path }))
    await nextTick()
    expect(played()).toBe(base + 1)
    expect(child.props('replaying')).toBe(true)
    vi.spyOn(game, 'act').mockImplementation(() => {
      combat.timeline.push(entry({ seq: 2, target: 'e1' }))
    })
    const setupState = wrapper.vm.$.setupState as { send: (action: { type: 'attack'; target: string }) => void }
    setupState.send({ type: 'attack', target: 'e1' })
    await nextTick()
    expect(played()).toBe(base + 1)
    await vi.advanceTimersByTimeAsync(entryPlaybackMs(combat.timeline.at(-2)!, 1, 0) - 1)
    expect(played()).toBe(base + 1)
    await vi.advanceTimersByTimeAsync(1)
    expect(played()).toBe(base + 2)
    localStorage.clear()
  })

  it('最後一條演出結束前不提前顯示戰鬥結算按鈕', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    localStorage.setItem('elondia.combatDiceAnim', '0')
    localStorage.setItem('elondia.combatSpeed', '1')
    const game = useGame()
    game.state = createCombatShowcaseSave()
    const combat = game.state.combat!
    combat.phase = 'active'
    const pcIdx = combat.order.indexOf('pc')
    if (pcIdx > 0) {
      combat.order.splice(pcIdx, 1)
      combat.order.unshift('pc')
    }
    combat.turn = 0
    wrapper = mount(CombatView)
    const hit = entry({ target: 'e1', effects: [{ type: 'damage', target: 'e1', amount: 1 }] })
    combat.timeline.push(hit)
    combat.status = 'victory'
    await nextTick()
    expect(wrapper.vm.$.setupState.showResult).toBe(false)
    await vi.advanceTimersByTimeAsync(entryPlaybackMs(hit, 1, 0))
    expect(wrapper.vm.$.setupState.showResult).toBe(true)
    localStorage.clear()
  })

  it('首個 rAF 時間戳早於 performance.now 時不讀取負數路徑索引', async () => {
    const { grid } = setup()
    vi.spyOn(performance, 'now').mockReturnValue(100)
    grid.playEntryFx(entry({ action: '移動至 (3,3)', movePath: [{ x: 2, y: 3 }, { x: 3, y: 3 }] }))
    const tick = [...frames.values()][0]!
    expect(() => tick(99)).not.toThrow()
    await nextTick()
    expect(wrapper!.find('.moving-actor').attributes('style')).not.toContain('NaN')
  })

  it('單位移到 DOM 順序更早的格子後仍能找到卡牌並播放攻擊', async () => {
    const { grid, pc, foe } = setup()
    const animate = vi.fn(() => ({ onfinish: null, oncancel: null }))
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
    try {
      await wrapper!.setProps({ shownPos: c => c.id === pc.id ? { x: 1, y: 3 } : c.pos })
      grid.playEntryFx(entry({ target: foe.id, effects: [{ type: 'damage', target: foe.id, amount: 1 }] }))
      expect(animate).toHaveBeenCalled()
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    }
  })
})

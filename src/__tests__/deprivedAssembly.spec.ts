import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import DeprivedAssemblyCutscene from '@/components/opening/DeprivedAssemblyCutscene.vue'
import LeiaDefeatCutscene from '@/components/opening/LeiaDefeatCutscene.vue'
import { useGame } from '@/stores/game'
import { newGame } from '@/engine/state'
import { currentArea, move, pathTo, stepFreeCell } from '@/engine/grid'
import { deprivedAssemblyGuide, finishDeprivedAssembly, initDeprivedPrologue } from '@/engine/deprivedPrologue'
import { activeNodes, blockingNode, refreshStoryMarkers } from '@/engine/story'
import { enterSpecial } from '@/engine/specialMaps'
import { restEventBlock } from '@/engine/rest'
import { hasFlag, setFlag } from '@/engine/storyFlags'
import { askLeiaAtAssembly, buildLeiaAssemblyPrompt } from '@/engine/leiaAssemblyChat'
import type { GameState } from '@/engine/types'

function makeState() {
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed: 8 })
  initDeprivedPrologue(state)
  state.pendingCutscene = null
  return state
}
function refs(state: GameState) { return activeNodes(state).map((n) => n.ref) }

describe('灰石堡集合教程', () => {
  it.each(['step', 'free'] as const)('走入集合點自動過場 (%s)，結束後才加入並保存狀態', (mode) => {
    const state = makeState()
    const area = currentArea(state)
    expect(refs(state)).toContain('deprived_prologue:slave_assembly')
    expect(refs(state)).not.toContain('deprived_prologue:find_captain')
    const path = pathTo(state, 12, 10)
    expect(path?.length).toBeGreaterThan(0)
    expect(state.position?.area).toBe(area.key)
    for (const point of path!) {
      const previous = state.position!
      if (mode === 'step') move(state, point.x - previous.x, point.y - previous.y)
      else stepFreeCell(state, point.x, point.y)
    }
    expect(state.pendingCutscene).toBe('deprived_assembly')
    expect(state.party.some((m) => m.id === 'npc_rune')).toBe(false)
    expect(state.time.hour).toBe(20)
    // 過場中的存檔仍保存待播放狀態；讀取後結束訓話才算完成。
    const restored = JSON.parse(JSON.stringify(state)) as GameState
    expect(restored.pendingCutscene).toBe('deprived_assembly')
    finishDeprivedAssembly(restored)
    finishDeprivedAssembly(restored)
    expect(restored.party.filter((m) => m.id === 'npc_rune')).toHaveLength(1)
    expect(hasFlag(restored, 'deprived_tutorial_camp_started')).toBe(true)
    expect(restored.time).toMatchObject({ hour: 20, minute: 0 })
    expect(refs(restored)).not.toContain('deprived_prologue:find_captain')
    setFlag(restored, 'deprived_tutorial_sleep_done')
    refreshStoryMarkers(restored)
    expect(refs(restored)).toContain('deprived_prologue:find_captain')
  })
  it('押解士兵在主角跟上後向集合點前進，存檔恢復進度且不阻擋走格', () => {
    const state = makeState()
    expect(deprivedAssemblyGuide(state)).toEqual({ x: 12, y: 12 })
    move(state, 0, -1)
    expect(deprivedAssemblyGuide(state)).toEqual({ x: 12, y: 11 })
    const loaded = JSON.parse(JSON.stringify(state)) as GameState
    expect(deprivedAssemblyGuide(loaded)).toEqual({ x: 12, y: 11 })
    move(loaded, 0, 1)
    expect(deprivedAssemblyGuide(loaded)).toEqual({ x: 12, y: 11 })
    move(loaded, 0, -1)
    move(loaded, 0, -1)
    expect(deprivedAssemblyGuide(loaded)).toEqual({ x: 12, y: 10 })
    move(loaded, 0, -1)
    expect(loaded.pendingCutscene).toBe('deprived_assembly')
    expect(deprivedAssemblyGuide(loaded)).toBeNull()
    finishDeprivedAssembly(loaded)
    loaded.pendingCutscene = null
    expect(deprivedAssemblyGuide(loaded)).toBeNull()
  })
  it('營房指引不阻擋在任務點休息', () => {
    const state = makeState()
    setFlag(state, 'deprived_tutorial_camp_started')
    enterSpecial(state, 'sm_deprived_barracks')
    refreshStoryMarkers(state)
    state.position = { area: currentArea(state).key, x: 6, y: 4 }
    expect(refs(state)).toContain('deprived_prologue:return_barracks')
    expect(blockingNode(state)).toBeUndefined()
    expect(restEventBlock(state)).toBeFalsy()
  })
  it('舊存檔沒有教程 required 旗標時仍能找隊長', () => {
    const state = makeState()
    delete state.flags['story:deprived_tutorial_required']
    refreshStoryMarkers(state)
    expect(refs(state)).toContain('deprived_prologue:find_captain')
    expect(refs(state)).not.toContain('deprived_prologue:slave_assembly')
  })
  it('過場支援多輪發言，結束才入隊並清除待播', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    const state = makeState()
    state.pendingCutscene = 'deprived_assembly'
    game.state = state
    const wrapper = mount(DeprivedAssemblyCutscene, { attrs: { onDone: () => game.dismissCutscene() } })
    expect(wrapper.find('.leia-cutscene .gal-stage').exists()).toBe(true)
    expect(wrapper.find('.assembly-bg').exists()).toBe(true)
    expect(wrapper.find('.stone-arch').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('綁架她')
    expect(wrapper.text()).not.toContain('說服她加入隊伍')
    const input = wrapper.get('input')
    await input.setValue('妳是誰？')
    await wrapper.get('form').trigger('submit')
    await input.setValue('為什麼？')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.text()).toContain('妳是誰？')
    expect(wrapper.text()).toContain('為什麼？')
    expect(game.state?.party.some((m) => m.id === 'npc_rune')).toBe(false)
    await wrapper.get('button.finish').trigger('click')
    expect(game.state?.pendingCutscene).toBeNull()
    expect(game.state?.party.some((m) => m.id === 'npc_rune')).toBe(true)
    expect(hasFlag(game.state!, 'deprived_tutorial_camp_started')).toBe(true)
    wrapper.unmount()
  })
  it('原戰敗模式仍顯示地牢與戰後處置選項', () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.state = makeState()
    const wrapper = mount(LeiaDefeatCutscene)
    expect(wrapper.find('.stone-arch').exists()).toBe(true)
    expect(wrapper.find('.moon-bars').exists()).toBe(true)
    expect(wrapper.find('.assembly-bg').exists()).toBe(false)
    expect(wrapper.text()).toContain('綁架她')
    expect(wrapper.text()).toContain('放她走')
    wrapper.unmount()
  })
  it('自由對話保留多輪且無 API 時安全備援', async () => {
    const history = [{ role: 'player' as const, text: '妳是誰？' }, { role: 'leia' as const, text: '百夫長蕾婭。' }]
    const prompt = buildLeiaAssemblyPrompt('玩家', history, '為什麼要聽妳的？')
    expect(prompt.user).toContain('妳是誰？')
    expect(prompt.user).toContain('百夫長蕾婭')
    expect(prompt.system).toContain('黑龍襲擊之前')
    const result = await askLeiaAtAssembly({ playerName: '玩家', history, message: '為什麼？' })
    expect(result.source).toBe('fallback')
    expect(result.text).toContain('灰石堡')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { enterLocation, standOn } from '@/engine/grid'
import { ROAD_KEY } from '@/engine/road'
import { newGame } from '@/engine/state'
import { useGame } from '@/stores/game'

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>()
  return { ...actual, WebGLRenderer: class {
    domElement = document.createElement('canvas')
    capabilities = { getMaxAnisotropy: () => 1 }
    setPixelRatio() {} setSize() {} render() {} dispose() {}
  } }
})
vi.mock('@/components/worldmap/worldAtlas3D', async () => {
  const { Group } = await import('three')
  const { buildWorldGraph } = await import('@/components/worldmap/worldMapData')
  return { WorldAtlas3D: class {
    root = new Group()
    graph = buildWorldGraph()
    nodes = this.graph.nodes
    nodeMap = this.graph.nodeMap
    routes = this.graph.routes
    constructor(_anisotropy: number, ready: () => void) { queueMicrotask(ready) }
    isReady() { return true }
    sampleHeight() { return 1 }
    sampleRoad() { return null }
    update() { return { screenLabels: [], regionLabels: [], activeDioramaNode: null } }
    setRoutesVisible() {} setHighlightPath() {} syncNpcTravelers() {} dispose() {}
  } }
})
import WorldMap3D from '@/components/worldmap/WorldMap3D.vue'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})
afterEach(() => vi.unstubAllGlobals())

async function openOnRoad() {
  const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 3, birthplace: 'soriel' })
  enterLocation(state)
  standOn(state, 'gate')
  state.money_cc = 2000
  state.guild!.rank = 'E'
  const game = useGame()
  game.state = state
  game.travel('albena')
  const wrapper = mount(WorldMap3D, { props: { here: 'soriel' }, attachTo: document.body })
  await flushPromises()
  const resume = wrapper.findAll('button').find((b) => b.text().includes('恢復旅途地圖'))!
  expect(resume.attributes('disabled')).toBeUndefined()
  await resume.trigger('click')
  return { game, wrapper }
}

describe('world map road controls', () => {
  it('holding a key continues only after animation and stops immediately at an event', async () => {
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1 }))
    const { game, wrapper } = await openOnRoad()
    const area = game.state!.areas![ROAD_KEY]!
    area.cells[1] = { ...area.cells[1]!, kind: 'road', event: undefined, group: undefined }
    area.cells[2] = { ...area.cells[2]!, kind: 'event', event: { tier: 'special', story: 'overturned_wagon' } }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    expect(game.state!.position!.x).toBe(1)
    let now = performance.now()
    for (let i = 0; i < 30 && !wrapper.emitted('close'); i++) {
      now += 50
      expect(frame).toBeDefined()
      frame!(now)
    }
    await nextTick()
    expect(game.state!.position!.x).toBe(2)
    expect(game.canFreeMove()).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
    for (let i = 0; i < 20; i++) { now += 50; frame!(now) }
    expect(game.state!.position!.x).toBe(2)
    wrapper.unmount()
  })
  it.each(['blur', 'visibilitychange'])('%s cancels held movement', async (kind) => {
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1 }))
    const { game, wrapper } = await openOnRoad()
    const area = game.state!.areas![ROAD_KEY]!
    area.cells[1] = { ...area.cells[1]!, kind: 'road', event: undefined, group: undefined }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    if (kind === 'blur') window.dispatchEvent(new Event('blur'))
    else document.dispatchEvent(new Event('visibilitychange'))
    let now = performance.now()
    for (let i = 0; i < 30; i++) { now += 50; frame!(now) }
    expect(game.state!.position!.x).toBe(1)
    wrapper.unmount()
  })
  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('%s stops pointer-held walking', async (endEvent) => {
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1 }))
    const { game, wrapper } = await openOnRoad()
    const area = game.state!.areas![ROAD_KEY]!
    for (const index of [1, 2]) area.cells[index] = { ...area.cells[index]!, kind: 'road', event: undefined, group: undefined }
    const button = wrapper.findAll('button').find((b) => b.text().includes('按住持續前進'))!
    Object.defineProperty(button.element, 'setPointerCapture', { value: vi.fn(), configurable: true })
    const pointer = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'pointerId', { value: 17 })
      button.element.dispatchEvent(event)
    }
    pointer('pointerdown')
    expect(game.state!.position!.x).toBe(1)
    let now = performance.now()
    for (let i = 0; i < 30 && game.state!.position!.x === 1; i++) { now += 50; frame!(now) }
    expect(game.state!.position!.x).toBe(2)
    pointer(endEvent)
    for (let i = 0; i < 30; i++) { now += 50; frame!(now) }
    expect(game.state!.position!.x).toBe(2)
    wrapper.unmount()
  })
  it('releasing a held key prevents another step after animation', async () => {
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1 }))
    const { game, wrapper } = await openOnRoad()
    const area = game.state!.areas![ROAD_KEY]!
    area.cells[1] = { ...area.cells[1]!, kind: 'road', event: undefined, group: undefined }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }))
    let now = performance.now()
    for (let i = 0; i < 30; i++) { now += 50; frame!(now) }
    expect(game.state!.position!.x).toBe(1)
    wrapper.unmount()
  })
  it('advances one cell on one W keydown and ignores repeating keydown', async () => {
    const { game, wrapper } = await openOnRoad()
    const area = game.state!.areas![ROAD_KEY]!
    area.cells[1] = { ...area.cells[1]!, kind: 'road', event: undefined, group: undefined }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    await nextTick()
    expect(game.state!.position!.x).toBe(1)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', repeat: true }))
    expect(game.state!.position!.x).toBe(1)
    wrapper.unmount()
  })
  it('closes to hand a blocking event to the existing UI', async () => {
    const { game, wrapper } = await openOnRoad()
    const area = game.state!.areas![ROAD_KEY]!
    area.cells[1] = { ...area.cells[1]!, kind: 'event', event: { tier: 'special', story: 'overturned_wagon' } }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    await nextTick()
    expect(game.state!.position!.x).toBe(1)
    expect(game.canFreeMove()).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()
    const reopened = mount(WorldMap3D, { props: { here: 'soriel' }, attachTo: document.body })
    await flushPromises()
    const resume = reopened.findAll('button').find((b) => b.text().includes('恢復旅途地圖'))!
    expect(resume.attributes('disabled')).toBeDefined()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    expect(game.state!.position!.x).toBe(1)
    reopened.unmount()
  })
})

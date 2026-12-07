import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, shallowRef } from 'vue'
import BoardStandee from '@/components/tabletop/BoardStandee.vue'
import { combatProjectionKey, type CombatProjection } from '@/components/tabletop/combatProjection'

let wrapper: VueWrapper | undefined
const hosts: HTMLElement[] = []
afterEach(() => { wrapper?.unmount(); wrapper = undefined; hosts.splice(0).forEach(e => e.remove()) })
function projection() {
  const element = document.createElement('div')
  document.body.appendChild(element)
  hosts.push(element)
  const update = vi.fn(), dispose = vi.fn(() => element.remove())
  const createStandee = vi.fn(() => ({ element, update, dispose }))
  const api: CombatProjection = {
    surface: element,
    createStandee,
    lunge: vi.fn(() => true),
    orbit: vi.fn(),
    resetOrbit: vi.fn(),
  }
  return { api, element, createStandee, update, dispose }
}
function setup(enabled = true) {
  const first = projection()
  const ref = shallowRef<CombatProjection | null>(first.api)
  wrapper = mount(BoardStandee, {
    props: { enabled, kind: 'unit', x: 200, y: 300, width: 80, height: 120 },
    slots: { default: '<button class="card">actor</button>' },
    global: { provide: { [combatProjectionKey as symbol]: ref } },
  })
  return { ...first, ref }
}
describe('獨立棋盤立牌', () => {
  it('把卡面傳送到獨立圖層，保留底邊錨點', async () => {
    const p = setup()
    await nextTick()
    expect(p.element.querySelector('.card')?.textContent).toBe('actor')
    expect(p.createStandee).toHaveBeenCalledWith('unit')
    expect(p.update).toHaveBeenLastCalledWith({ x: 200, y: 300, width: 80, height: 120 })
    await wrapper!.setProps({ x: 450, height: 140 })
    expect(p.update).toHaveBeenLastCalledWith({ x: 450, y: 300, width: 80, height: 140 })
  })
  it('普通模式保留原位卡面，不建立投影物件', () => {
    const p = setup(false)
    expect(wrapper!.find('.card').exists()).toBe(true)
    expect(p.createStandee).not.toHaveBeenCalled()
  })
  it('更換投影時釋放舊卡座，卸載時釋放新卡座', async () => {
    const p = setup()
    await nextTick()
    const second = projection()
    p.ref.value = second.api
    await nextTick()
    expect(p.dispose).toHaveBeenCalledOnce()
    expect(second.element.querySelector('.card')).not.toBeNull()
    wrapper!.unmount(); wrapper = undefined
    expect(second.dispose).toHaveBeenCalledOnce()
  })
  it('關閉或遺失投影時不遺留可點擊的卡面', async () => {
    const p = setup()
    await nextTick()
    p.ref.value = null
    await nextTick()
    expect(p.dispose).toHaveBeenCalledOnce()
    expect(wrapper!.find('.card').exists()).toBe(false)
    await wrapper!.setProps({ enabled: false })
    expect(wrapper!.find('.card').exists()).toBe(true)
  })
})

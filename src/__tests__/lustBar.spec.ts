import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LustBar from '@/components/combat/LustBar.vue'
import type { Combatant } from '@/engine/combat'

const fighter = (lustMax?: number, lust?: number, statuses: Combatant['statuses'] = []): Combatant =>
  ({ level: 1, statuses, lustMax, lust } as Combatant)

const width = (wrapper: ReturnType<typeof mount>) =>
  (wrapper.get('.track > span').element as HTMLElement).style.width

describe('戰鬥慾望條', () => {
  it('未初始化上限或上限為零時不顯示', () => {
    for (const max of [undefined, 0]) {
      const w = mount(LustBar, { props: { combatant: fighter(max, 10) } })
      expect(w.find('.lust-row').exists()).toBe(false)
      w.unmount()
    }
  })

  it('有上限但沒有當前值時顯示零；有值時顯示數字及比例', async () => {
    const w = mount(LustBar, { props: { combatant: fighter(100) } })
    expect(w.get('.lust-row').attributes('title')).toBe('慾望 0/100')
    expect(width(w)).toBe('0%')
    await w.setProps({ combatant: fighter(100, 25) })
    expect(w.text()).toContain('25/100')
    expect(width(w)).toBe('25%')
    w.unmount()
  })

  it('進度限制在 0% 至 100%，數字保留實際值', async () => {
    const w = mount(LustBar, { props: { combatant: fighter(100, -5) } })
    expect(width(w)).toBe('0%')
    expect(w.text()).toContain('-5/100')
    await w.setProps({ combatant: fighter(100, 100) })
    expect(width(w)).toBe('100%')
    await w.setProps({ combatant: fighter(100, 150) })
    expect(width(w)).toBe('100%')
    expect(w.text()).toContain('150/100')
    w.unmount()
  })

  it('採用狀態修正後的有效上限並隨屬性變化更新', async () => {
    const w = mount(LustBar, { props: { combatant: fighter(100, 75) } })
    expect(width(w)).toBe('75%')
    await w.setProps({ combatant: fighter(100, 75, [{ id: 'enduring', turns: 1 }]) })
    expect(w.get('.lust-row').attributes('title')).toBe('慾望 75/150')
    expect(width(w)).toBe('50%')
    w.unmount()
  })
})

// @vitest-environment happy-dom
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import OpeningGate from '@/components/opening/OpeningGate.vue'

describe('開場大門動畫（OpeningGate）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('寫實石拱門圖層與爐火傳說透明去底 Logo 皆存在於 public/opening/', () => {
    expect(existsSync(resolve(process.cwd(), 'public/opening/hearthfire-logo.webp'))).toBe(true)
    expect(existsSync(resolve(process.cwd(), 'public/opening/gate-frame.webp'))).toBe(true)
    expect(existsSync(resolve(process.cwd(), 'public/opening/gate-door-left.webp'))).toBe(true)
    expect(existsSync(resolve(process.cwd(), 'public/opening/gate-door-right.webp'))).toBe(true)
  })

  it('預設大門緊閉、無測試存檔按鈕；點擊開始遊戲後依序開門、展現爐火傳說標題、黑屏轉場進入創建角色', async () => {
    const w = mount(OpeningGate)
    expect(w.find('.opening-stage.stage-closed').exists()).toBe(true)
    expect(w.text()).toContain('點擊開始遊戲')
    expect(w.text()).not.toContain('測試存檔')
    expect(w.text()).not.toContain('沙盒存檔')

    await w.find('.start-trigger').trigger('click')
    expect(w.find('.stage-unlocking').exists()).toBe(true)

    vi.advanceTimersByTime(300)
    await w.vm.$nextTick()
    expect(w.find('.stage-opening').exists()).toBe(true)

    vi.advanceTimersByTime(2700)
    await w.vm.$nextTick()
    expect(w.find('.stage-reveal').exists()).toBe(true)
    expect(w.find('.logo-img').attributes('src')).toContain('opening/hearthfire-logo.webp')

    vi.advanceTimersByTime(3100)
    await w.vm.$nextTick()
    expect(w.find('.stage-blackout').exists()).toBe(true)

    vi.advanceTimersByTime(1100)
    await w.vm.$nextTick()
    expect(w.emitted('new')).toHaveLength(1)
    w.unmount()
  })
})

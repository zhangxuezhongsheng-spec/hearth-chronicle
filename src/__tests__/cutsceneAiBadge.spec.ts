import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CutsceneAiBadge from '@/components/opening/CutsceneAiBadge.vue'

describe('CutsceneAiBadge', () => {
  it('stays hidden while the AI replies fast enough', () => {
    const w = mount(CutsceneAiBadge, { props: { visible: false, elapsedMs: 5000 } })
    expect(w.find('.cutscene-ai-badge').exists()).toBe(false)
  })

  it('shows the waited seconds and offers both ways out', () => {
    const w = mount(CutsceneAiBadge, { props: { visible: true, elapsedMs: 34_200 } })
    expect(w.text()).toContain('已等 34 秒')
    expect(w.text()).toContain('重新生成')
    expect(w.text()).toContain('改用預設台詞')
  })

  it('emits retry and skip', async () => {
    const w = mount(CutsceneAiBadge, { props: { visible: true, elapsedMs: 31_000 } })
    await w.findAll('button')[0]!.trigger('click')
    await w.findAll('button')[1]!.trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
    expect(w.emitted('skip')).toHaveLength(1)
  })
})

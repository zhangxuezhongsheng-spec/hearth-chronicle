import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import CampActivityOverlay from '@/components/camp/CampActivityOverlay.vue'
import CampRestTheatre from '@/components/camp/CampRestTheatre.vue'
import { enterCampMap } from '@/engine/campMaps'
import { hasFlag, setFlag } from '@/engine/storyFlags'
import { useGame } from '@/stores/game'

describe('營房夜話劇場與骰局銜接', () => {
  it('逐幀完成後開骰局，結算後播放結局，重新掛載能恢復', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    state.origin = 'deprived'
    setFlag(state, 'deprived_tutorial_camp_started')
    enterCampMap(state, 'barracks')
    const overlay = mount(CampActivityOverlay, { global: { stubs: { CampFarkleModal: { props: ['open'], template: '<div class="fake-dice" v-if="open" />' } } } })
    const theatre = mount(CampRestTheatre, { global: { stubs: { teleport: true } } })
    await nextTick()
    expect(game.campTheatre?.tutorial).toBe('rune_dice')
    expect(theatre.text()).toContain('營房夜話')
    expect(theatre.text()).toContain('灰石堡營房')
    for (let i = 0; i < 3; i++) await theatre.get('.ctrl-btn.primary').trigger('click')
    await theatre.get('.ctrl-btn.camp-enter').trigger('click')
    await nextTick()
    expect(hasFlag(state, 'deprived_tutorial_intro_done')).toBe(true)
    await vi.waitFor(() => expect(overlay.text()).toContain('拉開木櫃'))
    setFlag(state, 'deprived_tutorial_dice_done')
    setFlag(state, 'deprived_tutorial_dice_outcome', 'lose')
    await nextTick()
    expect(game.campTheatre).toBeNull()
    overlay.findComponent({ name: 'CampFarkleModal' }).vm.$emit('close')
    await nextTick()
    expect(game.campTheatre?.tutorial).toBe('rune_result')
    expect(game.campTheatre?.drama?.beats.some((b) => b.dialogue?.includes('這回算我贏'))).toBe(true)
    theatre.unmount()
    overlay.unmount()
    // 過場尚未完成即讀檔：暫存劇場清除後，旗標會重新拉起結果。
    game.campTheatre = null
    const resumed = mount(CampActivityOverlay, { global: { stubs: { CampFarkleModal: true } } })
    await nextTick()
    expect(game.campTheatre?.tutorial).toBe('rune_result')
    resumed.unmount()
  })
})

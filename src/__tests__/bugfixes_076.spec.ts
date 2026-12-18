import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { editProfile, PROFILE_APPEARANCE_MAX, PROFILE_BACKGROUND_MAX } from '@/engine/character'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import CampRestTheatre from '@/components/camp/CampRestTheatre.vue'

describe('0.7.6 bugfix regressions', () => {
  beforeEach(() => localStorage.clear())

  it('1. 角色背景與外貌支援放寬後的字數上限（背景 3000 字／外貌 1000 字）', () => {
    setActivePinia(createPinia())
    const game = useGame()
    const longBg = '這是一段非常詳細的角色背景設定。'.repeat(150) // 2250 字 > 舊 800 字上限
    const longApp = '銀色長髮配著淡淡傷疤與舊旅行斗篷。'.repeat(50) // 850 字 > 舊 600 字上限
    game.start('曲中', 'human', 'fighter', undefined, { background: longBg, appearance: longApp })
    const pc = game.state!.party.find((m) => m.isPlayer)!
    expect(pc.background!.length).toBe(longBg.length)
    expect(pc.appearance!.length).toBe(longApp.length)

    // 超過上限才截斷
    const overBg = '背'.repeat(PROFILE_BACKGROUND_MAX + 200)
    const overApp = '貌'.repeat(PROFILE_APPEARANCE_MAX + 200)
    editProfile(pc, { background: overBg, appearance: overApp })
    expect(pc.background!.length).toBe(PROFILE_BACKGROUND_MAX)
    expect(pc.appearance!.length).toBe(PROFILE_APPEARANCE_MAX)
  })

  it('2. 長休之夜 submitCampReply／continueCampChat 不再觸發 campNightSession is not defined，且等待表態時必有跳過按鈕可脫身', async () => {
    setActivePinia(createPinia())
    const settings = useSettings()
    settings.campNightAi = false
    const game = useGame()
    game.start('曲中', 'human', 'fighter')
    const s = game.state!
    const companion = s.party[0]!

    game.campTheatre = {
      phase: 'drama',
      place: 'inn',
      plan: { primary: null, linked: [], partyIds: [companion.id] },
      drama: {
        title: '爐火告白與談心',
        source: 'rules',
        backgroundUrl: '',
        linkedSummaries: [],
        decisionKind: 'confession',
        decisionNpcId: companion.id,
        decisionNpcName: '琥珀',
        beats: [
          { kind: 'dialogue', speakerId: companion.id, speakerName: '琥珀', dialogue: '曲中，我等你一句話。' },
        ],
      },
    }

    // 確認等待玩家表態（needsFreeReply = true）時，介面同時提供頂部與底部「跳過」按鈕
    const wrapper = mount(CampRestTheatre, {
      global: { stubs: { Teleport: true, Transition: false } },
    })
    expect(wrapper.text()).toContain('跳過此夜話')
    expect(wrapper.text()).toContain('跳過並回營地')

    // 發送回應：不得拋出 ReferenceError: campNightSession is not defined
    await expect(game.submitCampReply('不重要，你還在就好')).resolves.toBeUndefined()
    expect(game.campTheatre?.drama?.beats.length).toBeGreaterThan(1)

    // 續聊同樣正常
    await expect(game.continueCampChat('早點休息吧')).resolves.toBeUndefined()

    // 點擊跳過按鈕可立刻安全關閉劇場、不卡死
    const skipBtn = wrapper.findAll('button').find((b) => b.text().includes('跳過'))
    if (skipBtn) {
      await skipBtn.trigger('click')
      expect(game.campTheatre).toBeNull()
    }
    wrapper.unmount()
  })
})

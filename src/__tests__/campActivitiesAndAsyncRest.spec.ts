import { describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  CAMP_MAX_DICE_GAMES,
  CAMP_MAX_PREP_ACTIONS,
  applyCampMorningBuffs,
  campActivityForCell,
  computeWatchAmbushReduction,
  performCampActivity,
} from '@/engine/campActivities'
import { planCampNight } from '@/engine/campEvents'
import { enterCampMap, exitCampMap, isInCampMap } from '@/engine/campMaps'
import { generateCampNightDrama, type CampAiProgress } from '@/engine/campNightAi'
import { companionRules } from '@/engine/data'
import { currentCell } from '@/engine/grid'
import { pcOf } from '@/engine/party'
import { longRest } from '@/engine/rest'
import { hasFlag, setFlag } from '@/engine/storyFlags'
import * as providers from '@/narrator/providers'
import { useGame } from '@/stores/game'

describe('Camp night activities & non-blocking async long rest', () => {
  it('營房固定夜話走同一劇場並以旗標恢復，勝負演出不重複結算', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    state.origin = 'deprived'
    setFlag(state, 'deprived_tutorial_camp_started')
    enterCampMap(state, 'barracks')
    game.openRuneTutorialDrama()
    expect(game.campTheatre?.tutorial).toBe('rune_dice')
    expect(game.campTheatre?.drama?.beats.some((b) => b.speakerId === 'npc_rune')).toBe(true)
    game.openReadyCampDrama()
    expect(game.campTheatre?.tutorial).toBe('rune_dice')
    game.finishRuneTutorialDrama()
    expect(hasFlag(state, 'deprived_tutorial_intro_done')).toBe(true)
    game.openRuneTutorialDrama()
    expect(game.campTheatre).toBeNull()
    setFlag(state, 'deprived_tutorial_dice_done')
    setFlag(state, 'deprived_tutorial_dice_outcome', 'win')
    await game.finishCampAndSleep()
    expect(isInCampMap(state)).toBe(true)
    expect(hasFlag(state, 'deprived_tutorial_sleep_done')).toBe(false)
    game.openRuneTutorialResult()
    expect(game.campTheatre?.tutorial).toBe('rune_result')
    expect(game.campTheatre?.drama?.beats.some((b) => b.dialogue?.includes('黃銅骰'))).toBe(true)
    game.finishRuneTutorialDrama()
    game.openRuneTutorialResult()
    expect(game.campTheatre).toBeNull()
    expect(hasFlag(state, 'deprived_tutorial_result_done')).toBe(true)
  })
  it('營房教學未完成骰局不可入睡且不會寫入次日旗標', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    state.origin = 'deprived'
    setFlag(state, 'deprived_tutorial_camp_started')
    enterCampMap(state, 'barracks')
    await game.finishCampAndSleep()
    expect(isInCampMap(state)).toBe(true)
    expect(hasFlag(state, 'deprived_tutorial_sleep_done')).toBe(false)
  })
  it('executes cook, sharpen, meditate, dice, and watch activities with proper budgets and morning buff persistence', () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    state.money_cc = 500
    state.inventory.push({ name: '烤肉串', qty: 1 })
    currentCell(state).kind = 'inn'

    // 進入野外營地：驗證家具格對應與初始精力
    enterCampMap(state, 'camp')
    expect(isInCampMap(state)).toBe(true)
    expect(state.campSession?.actionsLeft).toBe(CAMP_MAX_PREP_ACTIONS)
    expect(campActivityForCell('fireplace')).toBe('cook')
    expect(campActivityForCell('safe')).toBe('cook')
    expect(campActivityForCell('weapon_rack')).toBe('sharpen')
    expect(campActivityForCell('shelf')).toBe('meditate')
    expect(campActivityForCell('table')).toBe('dice')

    // 1. 有食材時煮夜宵消耗食材並預定「豐盛營火大餐」
    const cookRes = performCampActivity(state, 'cook')
    expect(cookRes.ok).toBe(true)
    expect(cookRes.buffId).toBe('camp_feast')
    expect(state.inventory.some((i) => i.name === '烤肉串')).toBe(false)
    expect(state.campSession?.actionsLeft).toBe(1)

    // 2. 磨刀保養消耗第 2 點精力，預定「磨刀保養」
    const sharpenRes = performCampActivity(state, 'sharpen')
    expect(sharpenRes.ok).toBe(true)
    expect(sharpenRes.buffId).toBe('camp_sharpen')
    expect(state.campSession?.actionsLeft).toBe(0)

    // 3. 精力耗盡後不可再做第 3 項整備（冥想被擋）
    const medBlocked = performCampActivity(state, 'meditate')
    expect(medBlocked.ok).toBe(false)

    // 4. 擲骰局不耗整備精力，每晚最多 2 局
    const d1 = performCampActivity(state, 'dice')
    expect(d1.ok).toBe(true)
    expect(d1.dice?.playerTotal).toBeGreaterThanOrEqual(2)
    expect(d1.dice?.playerTotal).toBeLessThanOrEqual(12)
    const d2 = performCampActivity(state, 'dice')
    expect(d2.ok).toBe(true)
    const d3 = performCampActivity(state, 'dice')
    expect(d3.ok).toBe(false)
    expect(state.campSession?.diceGamesPlayed).toBe(CAMP_MAX_DICE_GAMES)

    // 5. 野外排班守夜不耗整備精力，降低夜襲風險並預定「警戒守夜」
    const pc = pcOf(state)
    const watchRes = performCampActivity(state, 'watch', { targetMemberId: pc.id })
    expect(watchRes.ok).toBe(true)
    expect(watchRes.buffId).toBe('camp_watch')
    expect(computeWatchAmbushReduction(pc)).toBeGreaterThanOrEqual(0.45)

    // 重入同一營地（例如看完夜話回來）不得重置整備進度
    enterCampMap(state, 'camp', ['evt_test'])
    expect(state.campSession?.actionsLeft).toBe(0)
    expect(state.campSession?.pendingBuffs).toEqual(['camp_feast', 'camp_sharpen', 'camp_watch'])

    // 模擬黎明：先離開營地並執行 longRest，再套用昨晚預定的次日 Buff，確保不會被 longRest 清除
    const pending = [...(state.campSession?.pendingBuffs ?? [])]
    exitCampMap(state)
    longRest(state, 'inn')
    const applied = applyCampMorningBuffs(state, pending)
    expect(applied.length).toBe(3)
    for (const id of ['camp_feast', 'camp_sharpen', 'camp_watch']) {
      expect(companionRules.conditions[id]).toBeTruthy()
      expect(pc.status).toContain(id)
    }
  })

  it('enters camp map immediately without blocking prep screen, then notifies when background night drama is ready', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    state.money_cc = 500
    currentCell(state).kind = 'inn'

    // 啟動長休：應立刻秒進營地地圖，不鎖死在全屏 prep 進度條
    await game.startCampLongRest('inn')
    expect(game.inCampMap).toBe(true)
    expect(game.campTheatre).toBeNull()
    expect(game.campDramaBg).not.toBeNull()

    // 在營地直接做冥想活動（無須等 AI）
    const medRes = game.runCampActivity('meditate')
    expect(medRes?.ok).toBe(true)
    expect(state.campSession?.pendingBuffs).toContain('camp_meditate')

    // 等待後台規則劇本 Promise 解析完成
    await vi.waitFor(() => {
      expect(game.campDramaBg?.status).toBe('ready')
      expect(game.campDramaBg?.notifyOpen).toBe(true)
    })

    // 玩家可先「稍後再看」，之後再從角落徽章打開夜話動畫
    game.dismissCampDramaNotify()
    expect(game.campDramaBg?.notifyOpen).toBe(false)

    game.openReadyCampDrama()
    expect(game.campTheatre?.phase).toBe('drama')
    expect(game.campTheatre?.drama?.beats.length).toBeGreaterThan(0)

    // 演完返回營地，先前做的冥想與次日 Buff 完好保留
    game.enterCampAfterDrama()
    expect(game.campTheatre).toBeNull()
    expect(game.inCampMap).toBe(true)
    expect(game.campDramaBg?.status).toBe('played')
    expect(state.campSession?.pendingBuffs).toContain('camp_meditate')
  })

  it('aborts hung camp AI streams cleanly on user cancel and reports input/progress telemetry', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    const plan = planCampNight(state)

    // 模擬 API 掛死永不吐字（直到收到 AbortSignal）
    let calls = 0
    const spy = vi.spyOn(providers, 'streamNarration').mockImplementation(async function* (_p, _c, _pr, sig) {
      calls++
      await new Promise<void>((_, reject) => {
        if (sig?.aborted) {
          reject(new Error('aborted'))
          return
        }
        sig?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
      yield ''
    })

    try {
      const ctrl = new AbortController()
      const seenProgress: CampAiProgress[] = []
      const dramaPromise = generateCampNightDrama({
        state,
        place: 'inn',
        plan,
        language: 'zh-Hant',
        signal: ctrl.signal,
        monitor: {
          stageTimeoutMs: 60_000,
          onProgress: (p) => seenProgress.push(p),
        },
        scriptAi: { ready: true, provider: 'openai', config: { apiKey: 'k', model: 'gpt-test', baseUrl: '' } as never },
        proseAi: { ready: true, provider: 'openai', config: { apiKey: 'k', model: 'gpt-test', baseUrl: '' } as never },
      })

      // 等待第 1 段啟動並回報進度，接著模擬玩家點擊「改用規則立刻繼續」
      await vi.waitFor(() => expect(seenProgress.length).toBeGreaterThan(0))
      expect(seenProgress[0]!.stage).toBe('script')
      expect(seenProgress[0]!.inputChars).toBeGreaterThan(200)
      ctrl.abort()

      const drama = await dramaPromise
      // 玩家主動中斷第 1 段後應直接跳過第 2 段並立即回落規則劇本，絕不浪費第二次 API 呼叫
      expect(calls).toBe(1)
      expect(drama.source).toBe('rules')
      expect(drama.beats.length).toBeGreaterThan(0)
    } finally {
      spy.mockRestore()
    }
  })

  it('regenerates night talk in place and survives reload/re-enter before sleeping without errors', async () => {
    vi.useFakeTimers()
    try {
      setActivePinia(createPinia())
      const game = useGame()
      game.start('艾倫', 'human', 'fighter')
      const state = game.state!
      state.money_cc = 500
      currentCell(state).kind = 'inn'

      await game.startCampLongRest('inn')
      await vi.waitFor(() => expect(game.campDramaBg?.status).toBe('ready'))

      // 打開夜話後於結尾點「重新生成夜話」：先切 prep，生成後自動重新進入 drama
      game.openReadyCampDrama()
      expect(game.campTheatre?.phase).toBe('drama')
      game.regenerateCampDrama()
      expect(game.campTheatre?.phase).toBe('prep')
      await vi.waitFor(() => expect(game.campTheatre?.phase).toBe('drama'))
      expect(game.campTheatre?.drama?.beats.length).toBeGreaterThan(0)

      // 演完回營地後模擬「退出回首頁再繼續重進」，且模擬原位格子不再是 inn（或 camp 區域需重建）
      game.enterCampAfterDrama()
      expect(game.inCampMap).toBe(true)
      await game.toHome()
      expect(game.campTheatre).toBeNull()
      expect(game.continueGame()).toBe(true)
      expect(game.inCampMap).toBe(true)

      // 一覺睡醒應完全無報錯，正確結算長休並恢復回原地點
      const sleepPromise = game.finishCampAndSleep()
      await vi.advanceTimersByTimeAsync(2500)
      await sleepPromise

      expect(game.error).toBeNull()
      expect(game.inCampMap).toBe(false)
      expect(game.campTheatre).toBeNull()
      expect(game.state?.campSession).toBeNull()
      expect(game.state?.reports.some((r) => r.kind === 'rest')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('caps reasoning and trims stage-1 outline input while enforcing 1000-1500 char trailing rule in stage-2 camp night prose', async () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('艾倫', 'human', 'fighter')
    const state = game.state!
    const plan = planCampNight(state)
    const calls: { config: Record<string, unknown>; prompt: { system: string; user: string } }[] = []

    const spy = vi.spyOn(providers, 'streamNarration').mockImplementation(async function* (_p, config, prompt) {
      calls.push({ config: { ...config } as Record<string, unknown>, prompt })
      if (calls.length === 1) {
        yield JSON.stringify({
          title: '爐火夜話',
          sceneMood: '旅店的暖燈',
          linkedBridge: '聊起今日收穫',
          beats: [
            { kind: 'narration', mood: 'warm', narrationOutline: '爐火噼啪作響，眾人卸下行囊圍坐取暖。' },
            { kind: 'dialogue', speakerId: 'npc_test', speakerName: '艾倫', mood: 'warm', dialogueOutline: '詢問明日行程安排。' },
            { kind: 'narration', mood: 'warm', narrationOutline: '窗外星河低垂，酒杯輕碰。' },
          ],
        })
      } else {
        yield JSON.stringify({
          title: '爐火夜話',
          beats: [
            { kind: 'narration', mood: 'warm', narration: '壁爐裡的松木燒得噼啪作響，暖黃火光在木牆上緩緩搖曳。' },
            { kind: 'dialogue', speakerId: 'npc_test', speakerName: '艾倫', mood: 'warm', dialogue: '今夜總算能安穩歇口氣了，明天我們早點啟程吧。' },
          ],
        })
      }
    })

    try {
      const drama = await generateCampNightDrama({
        state,
        place: 'inn',
        plan,
        language: 'zh-Hant',
        contextBundle: {
          systemAddendum: '【玩家文風偏好】喜歡細膩描寫並盡可能多寫。',
          userContextBlock: '<recent_story_continuity>很長的前情摘要內容</recent_story_continuity>\n<relationships>艾倫與夥伴們</relationships>',
        },
        scriptAi: { ready: true, provider: 'openai', config: { apiKey: 'k', model: 'gpt-test', reasoning: 'high', showThinking: true, maxTokens: 16000 } },
        proseAi: { ready: true, provider: 'openai', config: { apiKey: 'k', model: 'gpt-test', reasoning: 'high', showThinking: true, maxTokens: 16000 } },
      })

      expect(drama.source).toBe('dual_ai')
      expect(calls).toHaveLength(2)

      // 第 1 段（大綱）：關閉思考、安全上限 2400、不重複灌入重型 userContextBlock
      expect(calls[0]!.config.reasoning).toBe('off')
      expect(calls[0]!.config.showThinking).toBe(false)
      expect(calls[0]!.config.maxTokens).toBe(2400)
      expect(calls[0]!.prompt.user).not.toContain('<recent_story_continuity>')

      // 第 2 段（正文）：思考收斂至 low、安全上限 6400（防截斷 JSON 尾端）、保留完整記憶、硬約束 1000～1500 壓尾在玩家文風之後
      expect(calls[1]!.config.reasoning).toBe('low')
      expect(calls[1]!.config.showThinking).toBe(false)
      expect(calls[1]!.config.maxTokens).toBe(6400)
      expect(calls[1]!.prompt.user).toContain('<recent_story_continuity>')
      expect(calls[1]!.prompt.system).toContain('1000～1500 字')
      expect(calls[1]!.prompt.system.indexOf('1000～1500 字')).toBeGreaterThan(
        calls[1]!.prompt.system.indexOf('【玩家文風偏好】'),
      )
    } finally {
      spy.mockRestore()
    }
  })
})

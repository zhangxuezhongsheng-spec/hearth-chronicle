import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { isFavoriteLog, removeFavoriteLog, toggleFavoriteLog } from '@/engine/favoriteLogs'
import { newGame } from '@/engine/state'
import { parseSaveFile } from '@/stores/saves'
import { useGame } from '@/stores/game'

describe('favorite adventure logs', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('toggles and removes favorite log snapshots cleanly on GameState', () => {
    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 1 })
    expect(isFavoriteLog(state, 'r1')).toBe(false)

    const on = toggleFavoriteLog(state, {
      id: 'r1',
      kind: 'social',
      time: { day: 5, hour: 0, minute: 38 },
      scene: '晨光城',
      summary: '聊天（塔爾）：失敗。你說：「1」',
      story: '塔爾皺了皺眉，搖頭拒絕了這句沒頭沒尾的搭話。',
      savedAt: 1000,
    })
    expect(on).toBe(true)
    expect(isFavoriteLog(state, 'r1')).toBe(true)
    expect(state.favoriteLogs).toHaveLength(1)

    const second = toggleFavoriteLog(state, {
      id: 'r2',
      kind: 'event',
      time: { day: 5, hour: 1, minute: 10 },
      scene: '晨光城',
      summary: '街角偶遇',
      story: '夜風掠過廣場石階。',
      savedAt: 2000,
    })
    expect(second).toBe(true)
    // Latest favorite is placed first
    expect(state.favoriteLogs?.map((x) => x.id)).toEqual(['r2', 'r1'])

    expect(removeFavoriteLog(state, 'r1')).toBe(true)
    expect(state.favoriteLogs?.map((x) => x.id)).toEqual(['r2'])

    const off = toggleFavoriteLog(state, {
      id: 'r2',
      kind: 'event',
      time: { day: 5, hour: 1, minute: 10 },
      scene: '晨光城',
      summary: '街角偶遇',
      story: '夜風掠過廣場石階。',
    })
    expect(off).toBe(false)
    expect(state.favoriteLogs).toBeUndefined()
  })

  it('persists AI narration favorites in game store and ignores empty/incomplete narrations', () => {
    const game = useGame()
    game.start('旅人', 'human', 'fighter', 'dawnlight', 77)
    game.shortRest()
    const report = game.state!.reports[0]!

    // No AI narration yet -> cannot favorite
    expect(game.toggleFavoriteLog(report)).toBe(false)
    expect(game.favoriteLogs).toHaveLength(0)

    // Streaming narration -> cannot favorite until done
    game.narrations[report.report_id] = { text: '寫到一半…', status: 'streaming' }
    expect(game.toggleFavoriteLog(report)).toBe(false)

    // Completed AI narration -> favorites snapshot
    game.narrations[report.report_id] = { text: '晨光照進石牆間，旅人推開了冒險者酒館的木門。', status: 'done' }
    expect(game.toggleFavoriteLog(report)).toBe(true)
    expect(game.isFavoriteLog(report.report_id)).toBe(true)
    expect(game.favoriteLogs).toHaveLength(1)
    expect(game.favoriteLogs[0]!.story).toBe('晨光照進石牆間，旅人推開了冒險者酒館的木門。')

    // Even if the original narration is removed or report is archived later, snapshot stays intact
    delete game.narrations[report.report_id]
    expect(game.favoriteLogs[0]!.story).toBe('晨光照進石牆間，旅人推開了冒險者酒館的木門。')

    // Save file roundtrip preserves favorites
    const parsed = parseSaveFile(JSON.stringify({ state: game.state, narrations: game.narrations, usage: game.usage }))
    expect(parsed.state.favoriteLogs).toHaveLength(1)
    expect(parsed.state.favoriteLogs![0]!.story).toBe('晨光照進石牆間，旅人推開了冒險者酒館的木門。')

    expect(game.removeFavoriteLog(report.report_id)).toBe(true)
    expect(game.favoriteLogs).toHaveLength(0)
  })
})

import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Report } from '@/engine/types'
import { useGame } from '@/stores/game'
import { useImageSettings } from '@/stores/image'
import { idbGet, idbKeys, idbPut, portraitKey, usePortraits } from '@/stores/portraits'
import { sceneKey, useScenes } from '@/stores/scenes'
import { useSettings } from '@/stores/settings'
import { renderImage, type ImageRequest } from '@/narrator/imageProviders'

globalThis.Blob = NodeBlob as unknown as typeof Blob

let replies: string[] = []
vi.mock('@/narrator/providers', () => ({
  completeText: vi.fn(async () => replies.shift() ?? '{}'),
  streamNarration: vi.fn(async function* () { yield '' }),
}))

let capturedRequests: ImageRequest[] = []
let renders = 0
vi.mock('@/narrator/imageProviders', async (orig) => ({
  ...(await orig<typeof import('@/narrator/imageProviders')>()),
  renderImage: vi.fn(async (_service: unknown, _cfg: unknown, req: ImageRequest) => {
    capturedRequests.push(req)
    return { blob: new Blob([`img${++renders}`], { type: 'image/png' }), seed: renders }
  }),
}))

function flushMicrotasks() {
  return new Promise((r) => setTimeout(r, 20))
}

function setup() {
  setActivePinia(createPinia())
  const settings = useSettings()
  settings.sources[0]!.configs.anthropic = { apiKey: 'x', model: 'claude-opus-5-5' }
  const image = useImageSettings()
  image.service = 'novelai'
  image.configs.novelai.apiKey = 'k'
  image.configs.novelai.negative = 'bad anatomy'
  const game = useGame()
  game.start('艾倫', 'human', 'fighter', 'dawnlight', 42)
  const report: Report = {
    schema_version: '0.1',
    report_id: `r-fav-${Math.random().toString(36).slice(2)}`,
    kind: 'event',
    time: { start: { ...game.state!.time }, end: { ...game.state!.time } },
    location: { at: game.state!.location },
    party: [],
    outcome: { result: 'success', summary: '酒館夜談' },
    changes: {},
    cg: [{ src: 'cg/sample.webp', caption: '測試 CG' }],
  }
  game.state!.reports.push(report)
  game.narrations[report.report_id] = { text: '推開酒館的木門。\n\n爐火照亮了桌上的地圖。', status: 'done' }
  const scenes = useScenes()
  const portraits = usePortraits()
  return { game, image, scenes, portraits, report, base: sceneKey(game.state!, report.report_id) }
}

describe('favorite adventure logs with images', () => {
  beforeEach(() => {
    localStorage.clear()
    replies = []
    capturedRequests = []
    renders = 0
  })

  it('snapshots scene images and cg on favorite, survives original deletion, exports with save, and cleans up on remove', async () => {
    const t = setup()
    replies.push(JSON.stringify({
      images: [{ after: 2, rating: 'general', scene: 'fireplace map', characters: [] }],
    }))
    await t.scenes.generate(t.game.state!, t.report)
    const srcKeys = t.scenes.keysOf(t.base)
    expect(srcKeys).toHaveLength(1)

    // Favorite log synchronously captures both metadata & cg
    const added = t.game.toggleFavoriteLog(t.report)
    expect(added).toBe(true)
    const fav = t.game.favoriteLogs[0]!
    expect(fav.cg).toEqual([{ src: 'cg/sample.webp', caption: '測試 CG' }])
    expect(fav.images).toHaveLength(1)
    expect(fav.images![0]!.key).toBe(`@fav:${t.report.report_id}#0`)
    expect(fav.images![0]!.after).toBe(1)

    // Wait for async IDB copy
    await flushMicrotasks()
    const favIdbKey = `${t.game.state!.seed}:${fav.images![0]!.key}`
    const favRec = await idbGet<{ blob: Blob }>(favIdbKey)
    expect(favRec?.blob).toBeDefined()
    expect(await favRec!.blob.text()).toBe('img1')

    // Export includes @fav: snapshot automatically
    const exported = await t.portraits.exportFor(t.game.state!.seed)
    expect(exported[fav.images![0]!.key]).toBeDefined()

    // Deleting original @scene: image does NOT affect @fav: snapshot
    await t.scenes.remove(srcKeys[0]!)
    expect(t.scenes.keysOf(t.base)).toHaveLength(0)
    const stillThere = await idbGet<{ blob: Blob }>(favIdbKey)
    expect(stillThere?.blob).toBeDefined()

    // Removing favorite deletes @fav: entry from IndexedDB
    expect(t.game.removeFavoriteLog(t.report.report_id)).toBe(true)
    await flushMicrotasks()
    expect(await idbGet(favIdbKey)).toBeUndefined()
    expect((await idbKeys()).filter((k) => k.includes(`@fav:${t.report.report_id}#`))).toHaveLength(0)
  })

  it('allows favoriting a report with CG even without AI narration', () => {
    const t = setup()
    delete t.game.narrations[t.report.report_id]
    expect(t.game.toggleFavoriteLog(t.report)).toBe(true)
    expect(t.game.favoriteLogs[0]!.story).toBe('')
    expect(t.game.favoriteLogs[0]!.cg).toEqual([{ src: 'cg/sample.webp', caption: '測試 CG' }])
  })
})

describe('image generation prompt review before sending to AI', () => {
  beforeEach(() => {
    localStorage.clear()
    replies = []
    capturedRequests = []
    renders = 0
    vi.mocked(renderImage).mockClear()
  })

  it('defaults confirmPromptBeforeGenerate to true and pauses scenes.generate so user edits are sent', async () => {
    const t = setup()
    expect(t.image.confirmPromptBeforeGenerate).toBe(true)
    replies.push(JSON.stringify({
      images: [{ after: 1, rating: 'general', scene: 'initial tavern door', characters: [] }],
    }))

    const genPromise = t.scenes.generate(t.game.state!, t.report, { confirmPrompt: true })
    await flushMicrotasks()

    expect(t.scenes.jobs[t.base]?.stage).toBe('confirm')
    expect(t.image.pendingPromptReview).not.toBeNull()
    expect(t.image.pendingPromptReview!.items[0]!.prompt).toContain('initial tavern door')

    t.image.confirmPromptReview({
      items: [{
        id: 'seg-0',
        prompt: 'edited golden hour tavern door, masterpiece',
        negative: 'blurry, extra fingers',
      }],
    })
    await genPromise

    expect(t.image.pendingPromptReview).toBeNull()
    expect(t.scenes.jobs[t.base]).toBeUndefined()
    expect(capturedRequests).toHaveLength(1)
    expect(capturedRequests[0]!.prompt).toBe('edited golden hour tavern door, masterpiece')
    expect(capturedRequests[0]!.negative).toBe('blurry, extra fingers')

    // Redraw starts from the previously saved edited prompt & negative
    const segKey = t.scenes.keysOf(t.base)[0]!
    const redrawPromise = t.scenes.redraw(t.game.state!, segKey, { confirmPrompt: true })
    await flushMicrotasks()
    expect(t.scenes.jobs[segKey]?.stage).toBe('confirm')
    expect(t.image.pendingPromptReview!.items[0]!.prompt).toBe('edited golden hour tavern door, masterpiece')
    expect(t.image.pendingPromptReview!.items[0]!.negative).toBe('blurry, extra fingers')

    t.image.confirmPromptReview({
      items: [{
        id: segKey,
        prompt: 'redrawn moonlight tavern door',
        negative: '',
      }],
    })
    await redrawPromise

    expect(capturedRequests[1]!.prompt).toBe('redrawn moonlight tavern door')
    expect(capturedRequests[1]!.negative).toBe('')
  })

  it('keeps existing scene images untouched when user cancels prompt review', async () => {
    const t = setup()
    replies.push(JSON.stringify({
      images: [{ after: 1, rating: 'general', scene: 'keep me', characters: [] }],
    }))
    await t.scenes.generate(t.game.state!, t.report)
    const beforeKeys = t.scenes.keysOf(t.base)
    expect(beforeKeys).toHaveLength(1)

    replies.push(JSON.stringify({
      images: [{ after: 2, rating: 'general', scene: 'replace attempt', characters: [] }],
    }))
    const p = t.scenes.generate(t.game.state!, t.report, { confirmPrompt: true })
    await flushMicrotasks()
    expect(t.image.pendingPromptReview).not.toBeNull()

    t.image.cancelPromptReview()
    await p

    expect(t.scenes.jobs[t.base]).toBeUndefined()
    expect(t.scenes.keysOf(t.base)).toEqual(beforeKeys)
    expect(renders).toBe(1)
  })

  it('pauses portraits.generate and uses edited prompt, while autoPortraits & scenes.auto bypass prompt review', async () => {
    const t = setup()
    const pcId = t.game.state!.party[0]!.id
    // Disable preprocessor so prompt comes straight from template
    t.image.preprocess.novelai = ''

    const pKey = portraitKey(t.game.state!, pcId)
    const genPromise = t.portraits.generate(t.game.state!, pcId, { confirmPrompt: true })
    await flushMicrotasks()

    expect(t.portraits.jobs[pKey]?.stage).toBe('confirm')
    expect(t.image.pendingPromptReview).not.toBeNull()

    t.image.confirmPromptReview({
      items: [{
        id: pKey,
        prompt: 'custom hero portrait prompt',
        negative: 'lowres',
      }],
    })
    await genPromise

    expect(capturedRequests).toHaveLength(1)
    expect(capturedRequests[0]!.prompt).toBe('custom hero portrait prompt')
    expect(capturedRequests[0]!.negative).toBe('lowres')

    // Cancelling tweak skips render
    await idbPut(pKey, { blob: new Blob(['base'], { type: 'image/png' }), prompt: 'base', service: 'novelai', time: Date.now() })
    const tweakPromise = t.portraits.tweak(t.game.state!, pcId, 'variation', '', { confirmPrompt: true })
    await flushMicrotasks()
    expect(t.image.pendingPromptReview).not.toBeNull()
    t.image.cancelPromptReview()
    const tweakDone = await tweakPromise
    expect(tweakDone).toBe(false)
    expect(capturedRequests).toHaveLength(1)

    // Auto scene generation never prompts
    t.image.sceneAuto = 'all'
    replies.push(JSON.stringify({
      images: [{ after: 1, rating: 'general', scene: 'auto scene', characters: [] }],
    }))
    await t.scenes.auto(t.game.state!, t.report)
    expect(t.image.pendingPromptReview).toBeNull()
    expect(capturedRequests).toHaveLength(2)
  })
})

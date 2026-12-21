// 日誌插圖：日誌底下的插圖按鈕一鍵完成，或在正文第一次寫完時自動生成（設定的「自動生成」）。
// 分段插圖：請「插圖提示詞預處理」的模型一次整理好幾張分鏡，每張插在正文的某一段之後 → 依分級選服務（成人場景可以另外指定）→ 依序生圖。
//   自動分段：交給 AI 挑段落，張數照設定（1 張／依長度／最多 N 張）；手動分段：玩家在對話框選位置，每個位置一張。
// 圖片和形象圖存在同一個 IndexedDB：分段插圖的 key 是 `種子:@scene:日誌id#n`，以前的整則插圖是 `種子:@scene:日誌id`（顯示在最後）。
// 每張記著插在第幾段之後與那一段開頭的字；正文重寫過、對不上的收到最後，標「舊的經過畫的」。匯出存檔時跟著形象圖一起帶。見 docs/PORTRAITS.md 第 7 節。

import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { FavoriteLogImage, GameState, Report } from '@/engine/types'
import type { SceneCharacter } from '@/narrator/imageProviders'
import { anchorMatches, narrationParagraphs, paragraphAnchor } from '@/narrator/paragraphs'
import {
  adultScene, autoSceneCount, composeScene, extractSceneJson, GIRL_SCENE_NEGATIVE, parseScenePlan, parseScenePlans, sceneCast, sceneHasGirls, sceneMulti, scenePrompt,
  type ScenePlan, type SceneSegments, type SegmentPlan,
} from '@/narrator/sceneInfo'
import { useGame } from './game'
import { useImageSettings, type PromptReviewCharItem } from './image'
import { currentPortraitBlob, idbDelete, idbGet, idbKeys, idbPut, portraitKey, usePortraits, type PortraitRecord } from './portraits'
import { useSettings } from './settings'
import { imageServiceInfo, type ImageServiceId } from '@/narrator/imageInfo'

export interface SceneRecord extends PortraitRecord {
  plan?: ScenePlan
  /** 分段插圖：插在第幾段之後（從 0 起算）與那一段開頭的字（paragraphAnchor）；以前的整則插圖沒有 */
  after?: number
  anchor?: string
  /** NovelAI 的多角色提示（重畫這一張時照用） */
  characters?: SceneCharacter[]
  /** 有魔物娘登場：負面提示詞補上 GIRL_SCENE_NEGATIVE（重畫這一張時照用） */
  girls?: boolean
}

export interface SceneJob {
  stage: 'plan' | 'confirm' | 'image' | 'error'
  error?: string
  /** stage 是 error 時：只是提醒（例如手動分段有位置沒畫出來），不是失敗 */
  notice?: boolean
  /** 生圖的進度：畫好幾張、共幾張 */
  done?: number
  total?: number
}

const RATING_LABEL: Record<ScenePlan['rating'], string> = {
  general: '一般',
  suggestive: '暗示',
  explicit: '成人',
}

function makeObjectUrl(blob: Blob): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(blob)
  }
  return ''
}

function revokeObjectUrl(url: string | undefined) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url)
  }
}

/** 一則日誌的插圖的 key（以前的整則插圖就是這個；分段插圖在後面加 #n） */
export const sceneKey = (state: Pick<GameState, 'seed'>, reportId: string) => `${state.seed}:@scene:${reportId}`
export const segmentKey = (state: Pick<GameState, 'seed'>, reportId: string, n: number) => `${sceneKey(state, reportId)}#${n}`

/** 插圖在正文裡的位置：inline[段落索引] 是插在那一段之後的插圖；tail 是放在最後的（以前的整則插圖、正文改過對不上的） */
export interface SceneLayout {
  inline: Record<number, string[]>
  tail: { key: string; stale: boolean }[]
}

export const useScenes = defineStore('scenes', () => {
  /** key → 圖片網址 */
  const urls = ref<Record<string, string>>({})
  /** 收藏的冒險日誌圖片快照：full IDB key（`種子:@fav:日誌id#n`）→ object URL */
  const favUrls = ref<Record<string, string>>({})
  const plans = ref<Record<string, ScenePlan | undefined>>({})
  /** key → 位置（分段插圖才有） */
  const spots = ref<Record<string, { after: number; anchor: string } | undefined>>({})
  /** 一則日誌的工作（key 是 sceneKey）與重畫單張（key 是那一張） */
  const jobs = ref<Record<string, SceneJob>>({})
  /** 已經查過有哪些插圖的局（種子；匯入存檔還原圖片後重新查） */
  let scanned = ''
  const controllers = new Map<string, AbortController>()
  const pendingFavCopies = new Map<string, Promise<void>>()

  function clearFavUrls() {
    for (const url of Object.values(favUrls.value)) revokeObjectUrl(url)
    favUrls.value = {}
  }

  function show(key: string, rec: SceneRecord | undefined) {
    revokeObjectUrl(urls.value[key])
    if (rec?.blob) {
      urls.value[key] = makeObjectUrl(rec.blob)
      plans.value[key] = rec.plan
      spots.value[key] = rec.after !== undefined && rec.anchor !== undefined ? { after: rec.after, anchor: rec.anchor } : undefined
    } else {
      delete urls.value[key]
      delete plans.value[key]
      delete spots.value[key]
    }
  }

  /** 讀出這一局所有的日誌插圖（每一局只讀一次） */
  async function scan(seed: number) {
    const stamp = `${seed}#${usePortraits().imported}`
    if (scanned === stamp) return
    scanned = stamp
    for (const k of Object.keys(urls.value)) show(k, undefined)
    clearFavUrls()
    try {
      for (const key of (await idbKeys()).filter((k) => k.startsWith(`${seed}:@scene:`))) show(key, await idbGet<SceneRecord>(key))
    } catch {
      // 讀不到就當作沒有
    }
  }

  /** 同步整理收藏時要保存的插圖快照清單與 IndexedDB 複製工作 */
  function prepareFavoriteImages(state: Pick<GameState, 'seed'>, reportId: string): {
    items: FavoriteLogImage[]
    copies: { srcKey: string; destKey: string }[]
  } {
    const base = sceneKey(state, reportId)
    const srcKeys = keysOf(base).sort((a, b) => {
      const sa = spots.value[a]?.after ?? Number.MAX_SAFE_INTEGER
      const sb = spots.value[b]?.after ?? Number.MAX_SAFE_INTEGER
      if (sa !== sb) return sa - sb
      return a.localeCompare(b)
    })
    const items: FavoriteLogImage[] = []
    const copies: { srcKey: string; destKey: string }[] = []
    srcKeys.forEach((srcKey, idx) => {
      const suffix = `@fav:${reportId}#${idx}`
      const destKey = `${state.seed}:${suffix}`
      const spot = spots.value[srcKey]
      items.push({
        key: suffix,
        ...(spot ? { after: spot.after, anchor: spot.anchor } : {}),
      })
      copies.push({ srcKey, destKey })
    })
    return { items, copies }
  }

  /** 非同步將目前日誌插圖的 Blob 複製到獨立的 `@fav:` 命名空間（原圖日後刪除／重畫也不影響收藏） */
  async function snapshotFavoriteImages(copies: { srcKey: string; destKey: string }[]): Promise<void> {
    await Promise.all(copies.map(({ srcKey, destKey }) => {
      const p = (async () => {
        try {
          const rec = await idbGet<SceneRecord>(srcKey)
          if (!rec?.blob) return
          await idbPut(destKey, { blob: rec.blob, time: Date.now() })
          revokeObjectUrl(favUrls.value[destKey])
          const nextUrl = makeObjectUrl(rec.blob)
          if (nextUrl) favUrls.value[destKey] = nextUrl
        } catch {
          // 單張複製失敗不中斷其他圖片
        } finally {
          pendingFavCopies.delete(destKey)
        }
      })()
      pendingFavCopies.set(destKey, p)
      return p
    }))
  }

  /** 載入收藏日誌的圖片 URL（供 FavoriteLogsDialog 開啟時按需讀取） */
  async function loadFavoriteImages(seed: number, items: FavoriteLogImage[]): Promise<void> {
    await Promise.all(items.map(async (item) => {
      const fullKey = `${seed}:${item.key}`
      const pending = pendingFavCopies.get(fullKey)
      if (pending) await pending
      if (favUrls.value[fullKey]) return
      try {
        const rec = await idbGet<{ blob?: Blob }>(fullKey)
        if (!rec?.blob) return
        const nextUrl = makeObjectUrl(rec.blob)
        if (nextUrl) favUrls.value[fullKey] = nextUrl
      } catch {
        // 讀不到就略過
      }
    }))
  }

  /** 移除某則收藏日誌對應的 `@fav:` 圖片快照與 object URL */
  async function removeFavoriteImages(seed: number, items?: FavoriteLogImage[], reportId?: string): Promise<void> {
    const keys = new Set<string>()
    for (const item of items ?? []) keys.add(`${seed}:${item.key}`)
    if (reportId) {
      const prefix = `${seed}:@fav:${reportId}#`
      try {
        for (const k of await idbKeys()) {
          if (k.startsWith(prefix)) keys.add(k)
        }
      } catch {
        // 忽略 IndexedDB 讀取失敗
      }
    }
    await Promise.all([...keys].map(async (k) => {
      const pending = pendingFavCopies.get(k)
      if (pending) await pending
      await idbDelete(k).catch(() => undefined)
      revokeObjectUrl(favUrls.value[k])
      delete favUrls.value[k]
    }))
  }

  /** 這則日誌現有的插圖（以前的整則插圖在前，分段的照編號） */
  function keysOf(base: string): string[] {
    const n = (k: string) => (k === base ? 0 : Number(k.slice(base.length + 1)) || 0)
    return Object.keys(urls.value).filter((k) => k === base || k.startsWith(`${base}#`)).sort((a, b) => n(a) - n(b))
  }

  /** 插圖放在哪裡：對得上的插在那一段之後，其他的放最後（showInline 關掉時全部放最後，例如沒有顯示正文） */
  function layout(base: string, paragraphs: string[], showInline = true): SceneLayout {
    const out: SceneLayout = { inline: {}, tail: [] }
    for (const key of keysOf(base)) {
      const s = spots.value[key]
      if (!s) out.tail.push({ key, stale: false })
      else if (showInline && anchorMatches(paragraphs, s.after, s.anchor)) (out.inline[s.after] ??= []).push(key)
      else out.tail.push({ key, stale: showInline })
    }
    return out
  }

  /** 對得上現在正文的分段插圖：段落索引 → key */
  function validSpots(base: string, paragraphs: string[]): Map<number, string> {
    const m = new Map<number, string>()
    for (const key of keysOf(base)) {
      const s = spots.value[key]
      if (s && anchorMatches(paragraphs, s.after, s.anchor) && !m.has(s.after)) m.set(s.after, key)
    }
    return m
  }

  async function remove(key: string) {
    await idbDelete(key)
    show(key, undefined)
  }

  function cancel(key: string) {
    controllers.get(key)?.abort()
  }

  function clearError(key: string) {
    if (jobs.value[key]?.stage === 'error') delete jobs.value[key]
  }

  /** ChatGPT：登場角色有形象圖時當參考圖，人物長得比較一致 */
  async function referencesFor(state: GameState, service: ImageServiceId, plan: ScenePlan): Promise<Blob[]> {
    if (service !== 'openai') return []
    const out: Blob[] = []
    for (const c of plan.characters) {
      const blob = await currentPortraitBlob(portraitKey(state, c.id)).catch(() => undefined)
      if (blob) out.push(blob)
    }
    return out.slice(0, 4)
  }

  interface RenderDraft {
    prompt: string
    negative?: string
    characters?: SceneCharacter[]
    references: Blob[]
  }

  /** 組合這張插圖即將送給生圖服務的提示詞、負面提示詞與參考圖 */
  async function buildRenderDraft(
    state: GameState,
    service: ImageServiceId,
    plan: ScenePlan,
    girls: boolean,
    override?: { prompt?: string; negative?: string; characters?: SceneCharacter[] },
  ): Promise<RenderDraft> {
    const image = useImageSettings()
    const format = image.preprocessorFor(service)?.output
    const composed = composeScene(plan, service, format === 'tags', sceneMulti(service, image.configs[service].model), image.style, format === 'layout')
    const references = await referencesFor(state, service, plan)
    // 有魔物娘登場時，負面提示詞補上血腥、屍體（分鏡不寫否定句）
    const defaultNegative = service === 'openai'
      ? undefined
      : girls
        ? [image.negativeFor(service), GIRL_SCENE_NEGATIVE].filter((x) => x?.trim()).join(', ')
        : undefined
    const defaultPrompt = references.length
      ? `${composed.prompt}\n\nUse the reference images for the characters' faces, hair and outfits, in this order: ${plan.characters.map((c) => c.position).join(', ')}.`
      : composed.prompt
    return {
      prompt: override?.prompt ?? defaultPrompt,
      negative: override?.negative !== undefined ? override.negative : defaultNegative,
      characters: override?.characters ?? composed.characters,
      references,
    }
  }

  /** 畫一張、存起來 */
  async function renderOne(
    state: GameState,
    key: string,
    service: ImageServiceId,
    plan: ScenePlan,
    spot: { after: number; anchor: string } | undefined,
    girls: boolean,
    signal: AbortSignal,
    prepared?: RenderDraft,
  ) {
    const image = useImageSettings()
    const portraits = usePortraits()
    const draft = prepared ?? await buildRenderDraft(state, service, plan, girls)
    const out = await portraits.render(service, {
      prompt: draft.prompt,
      signal,
      ...image.sizeFor(service, true),
      ...(draft.negative !== undefined ? { negative: draft.negative } : {}),
      ...(draft.characters ? { characters: draft.characters } : {}),
      ...(draft.references.length ? { references: draft.references } : {}),
    })
    const rec: SceneRecord = {
      blob: out.blob,
      prompt: draft.prompt,
      service,
      plan,
      ...(spot ?? {}),
      ...(draft.negative !== undefined && draft.negative !== '' ? { negative: draft.negative } : {}),
      ...(draft.characters ? { characters: draft.characters } : {}),
      ...(girls ? { girls } : {}),
      ...(out.seed !== undefined ? { seed: out.seed } : {}),
      from: 'generate',
      time: Date.now(),
    }
    await idbPut(key, rec)
    show(key, rec)
  }

  /**
   * 生成這則日誌的插圖。
   *   不給 after：自動分段（AI 挑段落，張數照設定），換掉這則全部的插圖
   *   after：手動分段（段落索引）：已經在那些位置、對得上的插圖留著，只畫新的位置；取消勾選的位置的插圖刪掉
   * 沒有正文時照以前畫一張整則插圖。
   */
  /** 這則日誌（或其中一張）有插圖工作在跑 */
  function busy(base: string): boolean {
    return [base, ...keysOf(base)].some((k) => !!jobs.value[k] && jobs.value[k]!.stage !== 'error')
  }

  async function generate(state: GameState, report: Report, opts: { after?: number[]; from?: number; confirmPrompt?: boolean } = {}) {
    const base = sceneKey(state, report.report_id)
    if (busy(base)) return
    const image = useImageSettings()
    const settings = useSettings()
    const game = useGame()
    const controller = new AbortController()
    controllers.set(base, controller)
    jobs.value[base] = { stage: 'plan' }
    try {
      // 分流：帶親密場景的日誌才是成人場景（插圖服務、分級）
      const adult = adultScene(report)
      const cast = sceneCast(state, report)
      const narration = game.narrations[report.report_id]?.text
      const paragraphs = narration ? narrationParagraphs(narration) : []
      const src = settings.sourceFor('tags')
      if (!settings.sourceReady(src.index)) throw new Error(`整理插圖的分鏡要用「插圖提示詞預處理」的模型來源（${src.name}），還沒設定好`)
      const { completeText } = await import('@/narrator/providers')

      // 要畫的位置：手動分段時扣掉已經有、對得上的
      const keep = validSpots(base, paragraphs)
      const manual = opts.after ? [...new Set(opts.after)].filter((a) => Number.isInteger(a) && a >= 0 && a < paragraphs.length).sort((a, b) => a - b) : undefined
      const todo = manual?.filter((a) => !keep.has(a))
      const segments: SceneSegments | undefined = !paragraphs.length
        ? undefined
        : manual ? {
          paragraphs, after: todo!, kept: [...keep.keys()].filter((a) => manual.includes(a)).sort((a, b) => a - b),
          ...(opts.from && opts.from > 0 && opts.from < paragraphs.length ? { from: opts.from } : {}),
        } : { paragraphs, count: autoSceneCount(image.sceneCount, paragraphs) }

      /** 用這個服務的寫法請 AI 整理分鏡；用量記在這則日誌 */
      const plan = async (service: typeof image.service): Promise<SegmentPlan[]> => {
        const format = image.preprocessorFor(service)
        const collector = game.usageCollector(game.originOf('tags', src))
        const text = await completeText(src.provider, src.config, scenePrompt(state, report, cast, {
          ...(format ? { format } : {}), multi: sceneMulti(service, image.configs[service].model), ...(narration ? { narration } : {}), style: image.style,
          ...(segments ? { segments } : {}),
        }), controller.signal, collector.onUsage)
        collector.flush(report.report_id)
        const raw = extractSceneJson(text)
        // 沒有正文：以前的整則插圖（after 用 -1 表示放最後）
        return segments ? parseScenePlans(raw, cast, adult, segments) : [{ after: -1, plan: parseScenePlan(raw, cast, adult) }]
      }

      let plans: SegmentPlan[] = []
      let service = image.sceneService(adult)
      if (!segments || !segments.after || segments.after.length) {
        // 先猜是不是成人場景（日誌標了成人場景）來選服務；分鏡判定有成人場景、但服務是 ChatGPT 時換成成人場景用的服務再整理一次
        plans = await plan(service)
        if (plans.some((p) => p.plan.rating === 'explicit') && service === 'openai') {
          const alt = image.sceneService(true)
          if (alt === 'openai') throw new Error('這段是成人場景，ChatGPT 畫不出來：到「⚙️ 設定 → 🎨 插圖生成 → 日誌插圖」指定成人場景用 NovelAI 或 ComfyUI')
          service = alt
          plans = await plan(service)
        }
        if (!image.ready(service)) throw new Error('插圖生成還沒設定好（⚙️ 設定 → 🎨 插圖生成）')
      }

      const girls = sceneHasGirls(state, report)
      const drafts: RenderDraft[] = []
      for (const p of plans) {
        drafts.push(await buildRenderDraft(state, service, p.plan, girls))
      }

      // 手動生圖且開啟「先確認提示詞」：在刪除舊圖前先彈窗讓玩家檢視／調整；取消時原圖完全保留
      if (opts.confirmPrompt && plans.length) {
        jobs.value[base] = { stage: 'confirm' }
        const reviewed = await image.requestPromptReview({
          title: plans.length > 1 ? `生圖前確認提示詞（共 ${plans.length} 張）` : '生圖前確認提示詞',
          subtitle: report.outcome.summary,
          service,
          serviceName: service === 'comfyui' ? `ComfyUI・${image.preset().name}` : imageServiceInfo(service).name,
          items: plans.map((p, i) => {
            const draft = drafts[i]!
            const where = p.after >= 0 ? `第 ${p.after + 1} 段後` : '整則插圖'
            const castNames = p.plan.characters.map((c) => c.name).join('、') || '沒有角色'
            const characters: PromptReviewCharItem[] | undefined = draft.characters?.map((c, ci) => ({
              name: p.plan.characters[ci]?.name,
              prompt: c.prompt,
              x: c.x,
              y: c.y,
            }))
            return {
              id: `seg-${i}`,
              label: `第 ${i + 1} 張（${where}）`,
              meta: `${castNames}・${RATING_LABEL[p.plan.rating]}`,
              prompt: draft.prompt,
              ...(service !== 'openai' ? { negative: draft.negative ?? image.negativeFor(service) } : {}),
              supportsNegative: service !== 'openai',
              ...(characters?.length ? { characters } : {}),
            }
          }),
        }, controller.signal)
        if (!reviewed) {
          delete jobs.value[base]
          return
        }
        reviewed.items.forEach((edited, i) => {
          const draft = drafts[i]
          if (!draft) return
          draft.prompt = edited.prompt
          if (service !== 'openai' && edited.negative !== undefined) draft.negative = edited.negative
          if (edited.characters) {
            draft.characters = edited.characters.map((c) => ({ prompt: c.prompt, x: c.x, y: c.y }))
          }
        })
      }

      // 換掉的插圖：自動分段是這則全部；手動分段是對得上、但這次沒勾的位置
      const drop = manual ? [...keep].filter(([a]) => !manual.includes(a)).map(([, k]) => k) : keysOf(base)
      for (const k of drop) await remove(k)

      // 依序畫（NovelAI 有頻率限制、ComfyUI 是排隊的）；畫好一張就先顯示一張
      let n = Math.max(0, ...keysOf(base).map((k) => (k === base ? 0 : Number(k.slice(base.length + 1)) || 0)))
      jobs.value[base] = { stage: 'image', done: 0, total: plans.length }
      for (let i = 0; i < plans.length; i++) {
        const p = plans[i]!
        const spot = p.after >= 0 ? { after: p.after, anchor: paragraphAnchor(paragraphs[p.after]!) } : undefined
        await renderOne(state, spot ? segmentKey(state, report.report_id, ++n) : base, service, p.plan, spot, girls, controller.signal, drafts[i])
        jobs.value[base] = { stage: 'image', done: (jobs.value[base]?.done ?? 0) + 1, total: plans.length }
      }
      // 手動分段：AI 漏掉的位置
      const missing = todo?.filter((a) => !plans.some((p) => p.after === a)) ?? []
      if (missing.length) jobs.value[base] = { stage: 'error', notice: true, error: `有 ${missing.length} 個位置 AI 沒有畫出來（${missing.map((a) => `第 ${a + 1} 段之後`).join('、')}），可以再用手動分段補畫` }
      else delete jobs.value[base]
    } catch (e) {
      if (controller.signal.aborted) delete jobs.value[base]
      else jobs.value[base] = { stage: 'error', error: e instanceof Error ? e.message : String(e) }
    } finally {
      controllers.delete(base)
    }
  }

  /** 重畫這一張：分鏡照舊（不再請 AI 整理），換一個種子 */
  async function redraw(state: GameState, key: string, opts: { confirmPrompt?: boolean } = {}) {
    if (jobs.value[key] && jobs.value[key]!.stage !== 'error') return
    // 整則的插圖正在生成時不重畫單張（整則的工作會換掉這些圖）
    const base = key.split('#')[0]!
    if (base !== key && jobs.value[base] && jobs.value[base]!.stage !== 'error') return
    const image = useImageSettings()
    const controller = new AbortController()
    controllers.set(key, controller)
    jobs.value[key] = { stage: opts.confirmPrompt ? 'confirm' : 'image' }
    try {
      const rec = await idbGet<SceneRecord>(key)
      if (!rec?.plan || !rec.service) throw new Error('這張插圖沒有記下分鏡，請用日誌底下的插圖按鈕重新生成')
      const service = rec.service as ImageServiceId
      if (!image.ready(service)) throw new Error('插圖生成還沒設定好（⚙️ 設定 → 🎨 插圖生成）')
      const spot = rec.after !== undefined && rec.anchor !== undefined ? { after: rec.after, anchor: rec.anchor } : undefined
      const draft = await buildRenderDraft(state, service, rec.plan, !!rec.girls, {
        ...(rec.prompt ? { prompt: rec.prompt } : {}),
        ...(rec.negative !== undefined ? { negative: rec.negative } : {}),
        ...(rec.characters ? { characters: rec.characters } : {}),
      })
      if (opts.confirmPrompt) {
        const castNames = rec.plan.characters.map((c) => c.name).join('、') || '沒有角色'
        const where = rec.after !== undefined ? `第 ${rec.after + 1} 段後` : '整則插圖'
        const characters: PromptReviewCharItem[] | undefined = draft.characters?.map((c, ci) => ({
          name: rec.plan!.characters[ci]?.name,
          prompt: c.prompt,
          x: c.x,
          y: c.y,
        }))
        const reviewed = await image.requestPromptReview({
          title: '重畫前確認與調整提示詞',
          subtitle: where,
          service,
          serviceName: service === 'comfyui' ? `ComfyUI・${image.preset().name}` : imageServiceInfo(service).name,
          items: [{
            id: key,
            label: `重畫插圖（${where}）`,
            meta: `${castNames}・${RATING_LABEL[rec.plan.rating]}`,
            prompt: draft.prompt,
            ...(service !== 'openai' ? { negative: draft.negative ?? image.negativeFor(service) } : {}),
            supportsNegative: service !== 'openai',
            ...(characters?.length ? { characters } : {}),
          }],
        }, controller.signal)
        if (!reviewed) {
          delete jobs.value[key]
          return
        }
        const edited = reviewed.items[0]!
        draft.prompt = edited.prompt
        if (service !== 'openai' && edited.negative !== undefined) draft.negative = edited.negative
        if (edited.characters) {
          draft.characters = edited.characters.map((c) => ({ prompt: c.prompt, x: c.x, y: c.y }))
        }
      }
      jobs.value[key] = { stage: 'image' }
      await renderOne(state, key, service, rec.plan, spot, !!rec.girls, controller.signal, draft)
      delete jobs.value[key]
    } catch (e) {
      if (controller.signal.aborted) delete jobs.value[key]
      else jobs.value[key] = { stage: 'error', error: e instanceof Error ? e.message : String(e) }
    } finally {
      controllers.delete(key)
    }
  }

  /**
   * 正文第一次寫完時自動生成（⚙️ 設定 → 圖像 → 日誌插圖的「自動生成」）：自動分段。
   * 沒有設定好、已經有圖或正在畫時什麼都不做，也不顯示錯誤；沒有正文的日誌不會走到這裡。
   */
  async function auto(state: GameState, report: Report) {
    if (!autoAllowed(report)) return
    const base = sceneKey(state, report.report_id)
    if (jobs.value[base]) return
    await scan(state.seed)
    if (keysOf(base).length) return
    await generate(state, report)
  }

  /**
   * 判斷這則日誌是否適合「自動生成插圖」：
   * - 成人／親密場景：只要開啟 adult 或 all 一律放行；
   * - 一般場景（all）：排除開箱／遺物、翻找、採集、買賣、釣魚、烹飪、鍛造、煉金、普通趕路與休息等瑣碎日誌，
   *   避免開個寶箱或買瓶藥就白白消耗分鏡 token 與生圖額度（但開出詛咒、寶箱怪、特殊任務或特質領悟時仍會放行；且任何日誌都可隨時手動點「生成插圖」）。
   */
  const AUTO_SCENE_SKIP_TAGS = new Set([
    '寶箱', '遺物', '翻找', '搜索', '採集', '釣魚', '烹飪', '料理',
    '鍛造', '煉金', '製作', '打鐵', '營地骰子', '賭骰', '報紙', '爵位俸祿', '罰金', '繳費',
  ])
  const AUTO_SCENE_FORCE_TAGS = new Set(['詛咒', '寶箱怪', '特質領悟', 'BOSS戰'])

  function isAutoSceneEligible(report: Report): boolean {
    if (adultScene(report)) return true
    if (report.story) return true
    const tags = report.outcome.tags ?? []
    if (tags.some((t) => AUTO_SCENE_FORCE_TAGS.has(t))) return true
    if (report.kind === 'trade' || report.kind === 'rest' || report.kind === 'travel') return false
    if (tags.some((t) => AUTO_SCENE_SKIP_TAGS.has(t))) return false
    return true
  }

  /** 自動生成的設定與服務都好了嗎（這則是不是成人場景會影響要不要畫、用哪個服務） */
  function autoAllowed(report: Report): boolean {
    const image = useImageSettings()
    const adult = adultScene(report)
    if (image.sceneAuto === 'off' || (image.sceneAuto === 'adult' && !adult)) return false
    if (!isAutoSceneEligible(report)) return false
    const service = image.sceneService(adult)
    // 成人場景 ChatGPT 畫不出來：沒指定成人場景用的服務時不自動畫，免得白花整理分鏡的 token
    if (adult && service === 'openai') return false
    const settings = useSettings()
    return image.ready(service) && settings.sourceReady(settings.sourceFor('tags').index)
  }

  /**
   * 續寫之後自動生成（玩家回報：續寫不會自動畫，想接著看就只能重新行動）：替續寫的段落畫一張，插在最後一段之後，
   * 原本的插圖照舊（照手動分段的做法：已經在的位置留著，畫「上一張之後到最後一段」）。
   * from 是續寫的段落從第幾段開始：只畫續寫的內容（這則還沒有插圖時也一樣，例如「只畫成人場景」時續寫成親密場景，
   * 不會畫到前面一般的段落）。設定沒開、服務沒設定好、正在畫、最後一段已經有圖時什麼都不做
   */
  async function autoContinued(state: GameState, report: Report, from?: number) {
    if (!autoAllowed(report)) return
    const base = sceneKey(state, report.report_id)
    if (jobs.value[base]) return
    await scan(state.seed)
    const text = useGame().narrations[report.report_id]?.text
    const paragraphs = text ? narrationParagraphs(text) : []
    if (!paragraphs.length) return
    const keep = validSpots(base, paragraphs)
    const last = paragraphs.length - 1
    if (keep.has(last)) return
    await generate(state, report, { after: [...keep.keys(), last], ...(from !== undefined ? { from } : {}) })
  }

  return {
    urls, favUrls, plans, spots, jobs, busy, scan, keysOf, layout, validSpots,
    prepareFavoriteImages, snapshotFavoriteImages, loadFavoriteImages, removeFavoriteImages,
    generate, redraw, auto, autoContinued, remove, cancel, clearError,
  }
})

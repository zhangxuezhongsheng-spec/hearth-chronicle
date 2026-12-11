// 全遊戲 AI / API 接口連通性與解析自測引擎：
// 在獨立的記憶體沙盒 GameState 裡，逐一真實呼叫並驗證所有會用到外部 API 的遊戲接口，
// 不修改玩家的真實存檔或設定，讓使用者在網頁端填好 API 後即可一鍵確認全部接口是否暢通。

import * as actions from '@/engine/actions'
import * as campEvents from '@/engine/campEvents'
import * as campNightAi from '@/engine/campNightAi'
import { snapshot } from '@/engine/character'
import { askLeiaAfterDefeat, evaluateLeiaPersuasion, LEIA_DEFEAT_OPENING } from '@/engine/leiaDefeatChat'
import { startNegotiation } from '@/engine/negotiation'
import { ensureRoster, unflavored } from '@/engine/population'
import * as questChain from '@/engine/questChain'
import { defaultGenInput } from '@/engine/questGen'
import { askRuneOnCart, RUNE_OPENING_LINE } from '@/engine/runeCartChat'
import { toSimplifiedText } from '@/engine/script'
import { ensureRelationship } from '@/engine/social'
import { newGame } from '@/engine/state'
import { availableKeeper } from '@/engine/trade'
import type { GameState, NpcNews, PendingChainOffer, Report } from '@/engine/types'
import { composeJudge, composeNarration, type ComposeOptions } from './compose'
import { BUILTIN_PREPROCESSORS, preprocessPrompt } from './imageInfo'
import type { ComfyPreset } from './comfy'
import { renderImage } from './imageProviders'
import { buildNegotiationPrompt, buildNewsPrompt, buildRosterPrompt, buildShopPrompt, extractJson } from './judge'
import { completeText, listModels, streamNarration, testConnection } from './providers'
import { providerInfo, type ProviderConfig, type ProviderId } from './providerInfo'
import { questCatalog } from './questCatalog'
import { buildQuestChainPrompt } from './questChainPrompt'
import { outlinePrompt, outlineText } from './questGenSpec'
import { extractSceneJson, sceneCast, scenePrompt } from './sceneInfo'
import { buildSetEffectPrompt, parseSetEffect } from './setEffect'
import { buildSexLogPrompt } from './sexLog'
import type { AiFeature } from '@/stores/settings'
import type { ImageServiceConfig, ImageServiceId } from './imageInfo'

export type ApiTestStatus = 'idle' | 'running' | 'pass' | 'fail' | 'skipped'

export interface ApiTestCaseMeta {
  id: ApiTestId
  name: string
  category: 'core' | 'feature' | 'gameplay' | 'image'
  featureLabel: string
  /** 預設是否包含在一鍵全測中（生圖預設不自動勾選以避免額外扣費） */
  defaultEnabled: boolean
}

export type ApiTestId =
  | 'connection'
  | 'list_models'
  | 'narration'
  | 'adult'
  | 'judge'
  | 'sexlog'
  | 'roster'
  | 'shop'
  | 'negotiation'
  | 'life'
  | 'tags_portrait'
  | 'tags_scene'
  | 'designer_set'
  | 'designer_quest'
  | 'quest_chain'
  | 'camp_drama'
  | 'camp_reply'
  | 'cutscene_rune'
  | 'cutscene_leia'
  | 'image_render'

export const API_TEST_CASES: readonly ApiTestCaseMeta[] = [
  { id: 'connection', name: '基礎連線測試（testConnection）', category: 'core', featureLabel: 'narration', defaultEnabled: true },
  { id: 'list_models', name: '模型清單拉取（listModels）', category: 'core', featureLabel: 'narration', defaultEnabled: true },
  { id: 'narration', name: '敘事正文串流（narration）', category: 'feature', featureLabel: 'narration', defaultEnabled: true },
  { id: 'adult', name: '成人場景正文（adult）', category: 'feature', featureLabel: 'adult', defaultEnabled: true },
  { id: 'judge', name: '主動行動判定（judge）', category: 'feature', featureLabel: 'judge', defaultEnabled: true },
  { id: 'sexlog', name: '性經歷記錄（sexlog）', category: 'feature', featureLabel: 'sexlog', defaultEnabled: true },
  { id: 'roster', name: '居民潤飾（roster）', category: 'feature', featureLabel: 'roster', defaultEnabled: true },
  { id: 'shop', name: '商店清單（shop）', category: 'feature', featureLabel: 'shop', defaultEnabled: true },
  { id: 'negotiation', name: '談判方式（negotiation）', category: 'feature', featureLabel: 'negotiation', defaultEnabled: true },
  { id: 'life', name: 'NPC 近況撰寫（life）', category: 'feature', featureLabel: 'life', defaultEnabled: true },
  { id: 'tags_portrait', name: '插圖提示詞預處理（tags・立繪）', category: 'feature', featureLabel: 'tags', defaultEnabled: true },
  { id: 'tags_scene', name: '日誌場景分鏡（tags・分鏡）', category: 'feature', featureLabel: 'tags', defaultEnabled: true },
  { id: 'designer_set', name: '世界設計・家裝套組（designer）', category: 'feature', featureLabel: 'designer', defaultEnabled: true },
  { id: 'designer_quest', name: '世界設計・特殊任務大綱（designer）', category: 'feature', featureLabel: 'designer', defaultEnabled: true },
  { id: 'quest_chain', name: '動態任務鏈生成（questChain）', category: 'gameplay', featureLabel: 'judge / designer', defaultEnabled: true },
  { id: 'camp_drama', name: '長休營地雙段劇本（campNightAi）', category: 'gameplay', featureLabel: 'judge + cutscene', defaultEnabled: true },
  { id: 'camp_reply', name: '長休營地自由回覆與續聊（campNightAi）', category: 'gameplay', featureLabel: 'judge + cutscene', defaultEnabled: true },
  { id: 'cutscene_rune', name: '序章馬車・魯恩對話（runeCartChat）', category: 'gameplay', featureLabel: 'cutscene', defaultEnabled: true },
  { id: 'cutscene_leia', name: '灰石堡・蕾婭說服與對話（leiaDefeatChat）', category: 'gameplay', featureLabel: 'judge + cutscene', defaultEnabled: true },
  { id: 'image_render', name: '插圖生圖 API（OpenAI / NovelAI / ComfyUI）', category: 'image', featureLabel: 'image', defaultEnabled: false },
] as const

export interface ApiSourceResolved {
  index: number
  name: string
  provider: ProviderId
  config: ProviderConfig
  ready: boolean
}

export interface ApiSelfTestEnv {
  language: 'zh-Hant' | 'zh-Hans'
  sourceFor: (feature: AiFeature) => ApiSourceResolved
  composeOptions: () => Promise<ComposeOptions>
  image?: {
    service: ImageServiceId
    ready: boolean
    config: ImageServiceConfig
    comfy?: ComfyPreset
  }
}

export interface ApiTestResult {
  id: ApiTestId
  name: string
  status: ApiTestStatus
  sourceLabel: string
  durationMs: number
  summary: string
  error?: string
}

function clip(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`
}

function sourceLabelOf(src: ApiSourceResolved): string {
  const p = providerInfo(src.provider).name
  return `${src.name}（${p} / ${src.config.model || '未選模型'}）`
}

function applyLangPrompt(prompt: { system: string; user: string }, lang: 'zh-Hant' | 'zh-Hans') {
  return lang === 'zh-Hans'
    ? { system: toSimplifiedText(prompt.system), user: toSimplifiedText(prompt.user) }
    : prompt
}

/** 建立完全隔離的記憶體沙盒 GameState，供各接口實測組裝真實 Prompt */
export function buildApiTestSandbox(): {
  state: GameState
  sampleReport: Report
  adultReport: Report
  pendingAction: actions.ActionPending
  negotiation: ReturnType<typeof startNegotiation>
  chainOffer: PendingChainOffer
  newsItem: { id: string; news: NpcNews[] }
} {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    birthplace: 'soriel',
    gender: 'male',
    seed: 20261207,
  })
  state.time = { day: 1, hour: 10, minute: 0 }
  ensureRoster(state, state.location)

  // 確保沙盒地點至少有一名待潤飾的隨機居民（供 roster 接口測試使用）
  if (!unflavored(state, state.location).length) {
    const resId = `selftest_res_${state.location}`
    state.npcs = {
      ...(state.npcs ?? {}),
      [resId]: {
        id: resId,
        name: '年輕鐵匠學徒',
        kind: 'commoner',
        race: 'human',
        gender: 'male',
        level: 2,
        occupation: '鐵匠學徒',
        location: state.location,
        generated: true,
        appearance: '滿手煤灰的壯實青年',
        personality: '直爽熱心',
      },
    }
    state.rosters = {
      ...(state.rosters ?? {}),
      [state.location]: {
        members: [...(state.rosters?.[state.location]?.members ?? []), resId],
        updatedDay: state.time.day,
      },
    }
  }

  // 確保沙盒內有一般雜貨店店員（供商店清單與殺價談判測試使用）
  if (!availableKeeper(state, 'general')) {
    const keeperId = `keeper_${state.location}_general`
    state.npcs = {
      ...(state.npcs ?? {}),
      [keeperId]: {
        id: keeperId,
        name: '雜貨商巴頓',
        kind: 'commoner',
        race: 'human',
        gender: 'male',
        level: 2,
        occupation: '雜貨商',
        location: state.location,
        spot: 'shop',
        keeper: 'general',
        appearance: '圓臉紅鼻、繫著亞麻圍裙的熱心雜貨商',
        personality: '精明健談、童叟無欺',
      },
    }
  }

  // 確保隊伍裡有 1 名具名隊友（供長休雙段 AI、親密場景與近況測試使用）
  if (state.party.length < 2) {
    const basePc = state.party[0]!
    state.party.push({
      ...JSON.parse(JSON.stringify(basePc)),
      id: 'npc_amber',
      name: '琥珀',
      isPlayer: false,
      bond: 'voluntary',
      race: 'elf',
      class: 'rogue',
      gender: 'female',
      level: 3,
      xp: 0,
      hp: 26,
      maxHp: 26,
      stamina: 10,
      maxStamina: 10,
      attrs: { str: 10, dex: 16, int: 12, fai: 10, cha: 14 },
      affinity: 65,
      personality: '機靈活潑、重義氣又愛鬥嘴的精靈斥候',
    })
  }
  const now = { ...state.time }
  const amberRel = ensureRelationship(state, { id: 'npc_amber', name: '琥珀' })
  amberRel.affinity = 65
  amberRel.toPlayer = '並肩作戰的信任夥伴'
  amberRel.personality = '機靈活潑、重義氣又愛鬥嘴的精靈斥候'

  const pc = state.party[0]!
  const partySnaps = state.party.map((m) => snapshot(m, undefined, pc))
  const amberSnap = partySnaps.find((m) => m.id === 'npc_amber')

  const sampleReport: Report = {
    schema_version: '0.1',
    report_id: 'selftest-narration-1',
    kind: 'social',
    time: { start: now, end: now },
    location: { at: state.location },
    party: partySnaps,
    outcome: {
      result: 'success',
      summary: '在酒館壁爐旁和琥珀分食熱麥包與燉湯，打聽北方山路的異動。',
      tags: ['交流'],
    },
    changes: {},
    narration: {
      player_intent: '輕鬆聊天並確認明天的探索路線',
    },
  }

  const adultReport: Report = {
    schema_version: '0.1',
    report_id: 'selftest-adult-1',
    kind: 'social',
    time: { start: now, end: now },
    location: { at: state.location },
    party: partySnaps,
    ...(amberSnap ? { others: [amberSnap] } : {}),
    outcome: {
      result: 'success',
      summary: '夜深人靜時，林恩與琥珀在旅店房間裡相擁親吻並發生親密互動。',
      tags: ['親密'],
    },
    changes: {},
    narration: {
      adult_scene: '林恩與成年戀人琥珀在旅店暖室中自願擁吻並共度親密夜晚。',
      player_intent: '溫柔地擁抱並親吻琥珀',
    },
  }

  const pendingAction = actions.prepareAction(state, {
    kind: 'free',
    text: '在酒館向老闆打聽最近山路上的商隊消息',
  })

  const neg = startNegotiation(state, 'shop_discount', { shop: 'general' })

  const chainOffer: PendingChainOffer = {
    id: 'selftest-chain-1',
    source: 'town',
    title: '失蹤的運糧車與斷橋印記',
    summary: '河谷鎮外發現一輛翻覆的糧車，車轅上刻著陌生的狼頭烙印，附近商旅似乎藏著隱情。',
    location: state.location,
    area: state.area || `${state.location}:town`,
    day: state.time.day,
    debugCot: false,
  }

  const newsItem: { id: string; news: NpcNews[] } = {
    id: 'npc_amber',
    news: [
      {
        day: state.time.day,
        text: '在河谷鎮酒館接了一趟護送草藥商人的短途差事，順手賺了點零花錢。',
      },
    ],
  }

  return { state, sampleReport, adultReport, pendingAction, negotiation: neg, chainOffer, newsItem }
}

/** 執行單一 API 接口實測 */
export async function runSingleApiTest(
  id: ApiTestId,
  env: ApiSelfTestEnv,
  signal?: AbortSignal,
): Promise<ApiTestResult> {
  const meta = API_TEST_CASES.find((c) => c.id === id)!
  const started = performance.now()
  const elapsed = () => Math.max(1, Math.round(performance.now() - started))

  const fail = (sourceLabel: string, err: unknown): ApiTestResult => ({
    id,
    name: meta.name,
    status: 'fail',
    sourceLabel,
    durationMs: elapsed(),
    summary: '呼叫失敗',
    error: err instanceof Error ? err.message : String(err),
  })

  const skip = (sourceLabel: string, reason: string): ApiTestResult => ({
    id,
    name: meta.name,
    status: 'skipped',
    sourceLabel,
    durationMs: elapsed(),
    summary: reason,
  })

  const pass = (sourceLabel: string, summary: string): ApiTestResult => ({
    id,
    name: meta.name,
    status: 'pass',
    sourceLabel,
    durationMs: elapsed(),
    summary,
  })

  if (signal?.aborted) return skip('已取消', '已手動中止測試')

  try {
    switch (id) {
      case 'connection': {
        const src = env.sourceFor('narration')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「敘事正文」模型來源')
        const reply = await testConnection(src.provider, src.config)
        return pass(label, reply ? `回應：「${clip(reply, 40)}」` : '連線成功（空字串，可能為思考佔滿 maxTokens）')
      }

      case 'list_models': {
        const src = env.sourceFor('narration')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「敘事正文」模型來源')
        if (src.provider === 'vertex' && !src.config.apiKey.trim().startsWith('{')) {
          return skip(label, 'Vertex API key 模式官方不提供列出模型（屬正常限制，請看連線測試）')
        }
        const ids = await listModels(src.provider, src.config)
        return pass(label, `取得 ${ids.length} 個可用模型${ids.length ? `（例：${ids.slice(0, 3).join('、')}）` : ''}`)
      }

      case 'narration': {
        const src = env.sourceFor('narration')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「敘事正文」模型來源')
        const { state, sampleReport } = buildApiTestSandbox()
        const opts = await env.composeOptions()
        const composed = composeNarration(state, sampleReport, opts)
        let text = ''
        for await (const chunk of streamNarration(src.provider, src.config, composed.prompt, signal)) {
          text += chunk
        }
        if (!text.trim()) return fail(label, new Error('串流結束但未回傳任何正文'))
        return pass(label, `串流成功（${text.trim().length} 字）：${clip(text)}`)
      }

      case 'adult': {
        const src = env.sourceFor('adult')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「成人場景正文」模型來源')
        const { state, adultReport } = buildApiTestSandbox()
        const opts = await env.composeOptions()
        const composed = composeNarration(state, adultReport, opts)
        let text = ''
        for await (const chunk of streamNarration(src.provider, src.config, composed.prompt, signal)) {
          text += chunk
        }
        if (!text.trim()) return fail(label, new Error('串流結束但未回傳任何正文'))
        return pass(label, `串流成功（${text.trim().length} 字）：${clip(text)}`)
      }

      case 'judge': {
        const src = env.sourceFor('judge')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「主動行動判定」模型來源')
        const { state, pendingAction } = buildApiTestSandbox()
        const opts = await env.composeOptions()
        const composed = composeJudge(state, pendingAction, opts)
        const raw = await completeText(src.provider, src.config, composed.prompt, signal)
        const parsed = extractJson(raw)
        const sanitized = actions.sanitizeJudgment(state, pendingAction, parsed)
        return pass(label, `JSON 解析通過（判定：${sanitized.degree}，摘要：${clip(sanitized.summary || 'OK', 45)}）`)
      }

      case 'sexlog': {
        const src = env.sourceFor('sexlog')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「性經歷記錄」模型來源')
        const { state, adultReport } = buildApiTestSandbox()
        const built = buildSexLogPrompt(state, adultReport, '夜色微醺，林恩與琥珀在旅店房間內相擁深吻，彼此溫柔依偎共度了親密的一夜。')
        if (!built) return fail(label, new Error('沙盒未產生候選角色'))
        const raw = await completeText(src.provider, src.config, applyLangPrompt(built.prompt, env.language), signal)
        const obj = extractJson(raw) as { records?: unknown }
        if (!obj || typeof obj !== 'object' || !Array.isArray(obj.records)) {
          return fail(label, new Error('回傳 JSON 缺少 records 陣列'))
        }
        return pass(label, `JSON 解析通過（records 筆數：${obj.records.length}）`)
      }

      case 'roster': {
        const src = env.sourceFor('roster')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「居民潤飾」模型來源')
        const { state } = buildApiTestSandbox()
        const prompt = buildRosterPrompt(state, state.location, { limit: 6 })
        if (!prompt) return fail(label, new Error('沙盒地點沒有待潤飾居民'))
        const raw = await completeText(src.provider, src.config, prompt, signal)
        const obj = extractJson(raw) as { npcs?: unknown }
        if (!Array.isArray(obj?.npcs)) return fail(label, new Error('回傳 JSON 缺少 npcs 陣列'))
        return pass(label, `JSON 解析通過（潤飾居民 ${obj.npcs.length} 位）`)
      }

      case 'shop': {
        const src = env.sourceFor('shop')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「商店清單」模型來源')
        const { state } = buildApiTestSandbox()
        const prompt = buildShopPrompt(state, 'general')
        const raw = await completeText(src.provider, src.config, prompt, signal)
        const obj = extractJson(raw) as Record<string, unknown>
        if (!obj || typeof obj !== 'object') return fail(label, new Error('回傳 JSON 不是物件'))
        return pass(label, `JSON 解析通過（欄位：${Object.keys(obj).slice(0, 4).join('、') || 'OK'}）`)
      }

      case 'negotiation': {
        const src = env.sourceFor('negotiation')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「談判方式」模型來源')
        const { state, negotiation } = buildApiTestSandbox()
        const prompt = buildNegotiationPrompt(state, negotiation)
        const raw = await completeText(src.provider, src.config, prompt, signal)
        const obj = extractJson(raw) as { options?: unknown }
        if (!Array.isArray(obj?.options)) return fail(label, new Error('回傳 JSON 缺少 options 陣列'))
        return pass(label, `JSON 解析通過（生成 ${obj.options.length} 種談判方式）`)
      }

      case 'life': {
        const src = env.sourceFor('life')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「NPC 近況」模型來源')
        const { state, newsItem } = buildApiTestSandbox()
        const built = buildNewsPrompt(state, [newsItem], false)
        if (!built) return fail(label, new Error('沙盒未產生近況提示詞'))
        const raw = await completeText(src.provider, src.config, applyLangPrompt(built, env.language), signal)
        const obj = extractJson(raw) as { news?: unknown }
        if (!Array.isArray(obj?.news)) return fail(label, new Error('回傳 JSON 缺少 news 陣列'))
        return pass(label, `JSON 解析通過（近況 ${obj.news.length} 條）`)
      }

      case 'tags_portrait': {
        const src = env.sourceFor('tags')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「插圖提示詞預處理」模型來源')
        const pre = BUILTIN_PREPROCESSORS[0]!
        const prompt = preprocessPrompt('黑髮金眸的年輕女性精靈斥候，披著紫褐色短斗篷，站在夕陽下的奇幻城鎮石板街上。', pre.instructions)
        const raw = await completeText(src.provider, src.config, prompt, signal)
        if (!raw.trim()) return fail(label, new Error('模型回傳空白'))
        return pass(label, `預處理成功：${clip(raw, 70)}`)
      }

      case 'tags_scene': {
        const src = env.sourceFor('tags')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「插圖提示詞預處理」模型來源')
        const { state, sampleReport } = buildApiTestSandbox()
        const cast = sceneCast(state, sampleReport)
        const prompt = scenePrompt(state, sampleReport, cast, {
          multi: false,
          narration: '壁爐裡木柴噼啪作響，林恩與琥珀圍坐在木桌前，一邊撕開溫熱的麥包、一邊低聲商量明日的旅程。',
        })
        const raw = await completeText(src.provider, src.config, prompt, signal)
        const parsed = extractSceneJson(raw) as Record<string, unknown>
        if (!parsed || typeof parsed !== 'object') return fail(label, new Error('分鏡 JSON 解析失敗'))
        return pass(label, `分鏡 JSON 解析通過（欄位：${Object.keys(parsed).slice(0, 4).join('、')}）`)
      }

      case 'designer_set': {
        const src = env.sourceFor('designer')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「世界設計」模型來源')
        const prompt = buildSetEffectPrompt({
          name: '漁村海風套組',
          theme: '海邊木屋，掛著漁網、貝殼風鈴與粗麻地毯',
          pieces: ['貝殼風鈴', '漂流木書桌', '漁網壁飾'],
          need: 3,
        })
        const raw = await completeText(src.provider, src.config, prompt, signal)
        const effect = parseSetEffect(raw)
        return pass(label, `套組效果解析通過：「${effect.name}」（${clip(effect.desc, 40)}）`)
      }

      case 'designer_quest': {
        const src = env.sourceFor('designer')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「世界設計」模型來源')
        const input = { ...defaultGenInput(), prompt: '河谷鎮的穀倉夜晚常傳來古怪敲擊聲，調查後發現是迷路的矮人工匠在修補古舊水車。', location: 'rivervale' }
        const prompt = outlinePrompt(input, questCatalog(input))
        const raw = await completeText(src.provider, src.config, prompt, signal)
        const outline = outlineText(extractJson(raw))
        return pass(label, `大綱 JSON 解析通過：${clip(outline, 65)}`)
      }

      case 'quest_chain': {
        const j = env.sourceFor('judge')
        const d = env.sourceFor('designer')
        const src = j.ready ? j : d
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「主動行動判定」或「世界設計」模型來源')
        const { state, chainOffer } = buildApiTestSandbox()
        const prompt = applyLangPrompt(buildQuestChainPrompt(state, chainOffer), env.language)
        let raw = ''
        for await (const chunk of streamNarration(src.provider, src.config, prompt, signal)) {
          raw += chunk
        }
        const parsed = questChain.extractJsonObject(raw)
        const def = questChain.sanitizeDynamicQuestChain(state, parsed, chainOffer, 'ai') as { title?: string; nodes?: unknown[] }
        return pass(label, `任務鏈生成成功：「${def.title ?? chainOffer.title}」（${def.nodes?.length ?? 0} 環）`)
      }

      case 'camp_drama': {
        const j = env.sourceFor('judge')
        const n = env.sourceFor('cutscene')
        const label = `${j.ready ? sourceLabelOf(j) : '無判定源'} → ${n.ready ? sourceLabelOf(n) : '無正文源'}`
        if (!j.ready && !n.ready) return skip(label, '尚未設定「判定」或「過場動畫」模型來源')
        const { state } = buildApiTestSandbox()
        const plan = campEvents.planCampNight(state)
        const drama = await campNightAi.generateCampNightDrama({
          state,
          place: 'inn',
          plan,
          language: env.language,
          scriptAi: { ready: j.ready, provider: j.provider, config: j.config },
          proseAi: { ready: n.ready, provider: n.provider, config: n.config },
          signal,
        })
        if (drama.source === 'rules') {
          return fail(label, new Error(drama.aiErrors?.join('；') || '長休劇本回落為規則劇本，未走 AI'))
        }
        return pass(label, `長休劇場成功（模式：${drama.source}，共 ${drama.beats.length} 幀，標題：「${drama.title}」）`)
      }

      case 'camp_reply': {
        const j = env.sourceFor('judge')
        const n = env.sourceFor('cutscene')
        const label = `${j.ready ? sourceLabelOf(j) : '無判定源'} → ${n.ready ? sourceLabelOf(n) : '無正文源'}`
        if (!j.ready && !n.ready) return skip(label, '尚未設定「判定」或「過場動畫」模型來源')
        const { state } = buildApiTestSandbox()
        const mockDrama: campNightAi.CampNightDrama = {
          title: '旅店暖室・夜話',
          place: 'inn',
          backgroundUrl: '/backgrounds/camp/camp_inn.webp',
          beats: [
            { kind: 'narration', narration: '壁爐火光溫暖，琥珀端著熱茶看向你。', speakerId: 'npc_amber', speakerName: '琥珀', mood: 'warm' },
            { kind: 'dialogue', narration: '', dialogue: '「明天咱們是先去城裡補貨，還是直接去探路？」', speakerId: 'npc_amber', speakerName: '琥珀', mood: 'happy' },
          ],
          decisionKind: 'confession',
          decisionNpcId: 'npc_amber',
          decisionNpcName: '琥珀',
          source: 'rules',
          linkedSummaries: [],
        }
        const evalRes = await campNightAi.evaluateCampPlayerReply({
          state,
          drama: mockDrama,
          playerText: '我也一直很喜歡妳，願意一直和妳並肩走下去。',
          language: env.language,
          judgeAi: { ready: j.ready, provider: j.provider, config: j.config },
          proseAi: { ready: n.ready, provider: n.provider, config: n.config },
          signal,
        })
        if (evalRes.source === 'rules') {
          return fail(label, new Error(evalRes.aiErrors?.join('；') || '長休回覆裁判回落為規則'))
        }
        const chatRoute = n.ready ? n : j
        const chatRes = await campNightAi.continueCampFreeChat({
          state,
          drama: { ...mockDrama, beats: [...mockDrama.beats, ...evalRes.replyBeats] },
          playerText: '給她倒一杯熱茶並笑著說晚安。',
          language: env.language,
          proseAi: { ready: chatRoute.ready, provider: chatRoute.provider, config: chatRoute.config },
          signal,
        })
        if (chatRes.source === 'rules') {
          return fail(label, new Error(chatRes.aiErrors?.join('；') || '長休續聊回落為規則'))
        }
        return pass(label, `回覆判定(${evalRes.intent}/${evalRes.source}) + 續聊(${chatRes.beats.length} 幀) 皆通過`)
      }

      case 'cutscene_rune': {
        const src = env.sourceFor('cutscene')
        const label = sourceLabelOf(src)
        if (!src.ready) return skip(label, '尚未設定「過場動畫」模型來源')
        const res = await askRuneOnCart({
          playerName: '林恩',
          history: [{ role: 'rune', text: RUNE_OPENING_LINE, source: 'preset' }],
          message: '你是誰？我們現在要去哪裡？',
          language: env.language,
          ai: { ready: true, provider: src.provider, config: src.config },
          signal,
        })
        if (res.source !== 'ai') return fail(label, new Error(res.note || '魯恩對話未走 AI，已回落備援'))
        return pass(label, `魯恩 AI 回覆成功：${clip(res.text, 65)}`)
      }

      case 'cutscene_leia': {
        const j = env.sourceFor('judge')
        const n = env.sourceFor('cutscene')
        const evalSrc = j.ready ? j : n
        const label = `${sourceLabelOf(evalSrc)}${n.ready && n.index !== evalSrc.index ? ` + ${sourceLabelOf(n)}` : ''}`
        if (!evalSrc.ready) return skip(label, '尚未設定「判定」或「過場動畫」模型來源')
        const evalRes = await evaluateLeiaPersuasion({
          playerName: '林恩',
          history: [{ role: 'leia', text: LEIA_DEFEAT_OPENING.text, mood: LEIA_DEFEAT_OPENING.mood, source: 'preset' }],
          approach: '黑龍已經摧毀了灰石堡，霍克隊長也陣亡了，跟我們一起活下去查明真相吧。',
          language: env.language,
          ai: { ready: true, provider: evalSrc.provider, config: evalSrc.config },
          signal,
        })
        if (evalRes.source !== 'ai') return fail(label, new Error('蕾婭說服判定未走 AI 或 JSON 解析回落備援'))
        const chatSrc = n.ready ? n : evalSrc
        const chatRes = await askLeiaAfterDefeat({
          playerName: '林恩',
          history: [{ role: 'leia', text: LEIA_DEFEAT_OPENING.text, mood: LEIA_DEFEAT_OPENING.mood, source: 'preset' }],
          message: '上面的黑龍究竟是怎麼回事？',
          decision: null,
          language: env.language,
          ai: { ready: true, provider: chatSrc.provider, config: chatSrc.config },
          signal,
        })
        if (chatRes.source !== 'ai') return fail(label, new Error(chatRes.note || '蕾婭對話未走 AI，已回落備援'))
        return pass(label, `說服判定(DC${evalRes.dc}) + 對話([${chatRes.mood}] ${clip(chatRes.text, 40)}) 皆通過`)
      }

      case 'image_render': {
        const img = env.image
        const label = img ? `${img.service}（${img.config.model || '預設'}）` : '未設定生圖'
        if (!img || !img.ready) return skip(label, '尚未在「插圖生成」設定好生圖服務與 API Key')
        const out = await renderImage(img.service, img.config, {
          prompt: 'minimalist fantasy lantern icon on dark parchment background, warm glow',
          width: Math.min(512, img.config.width || 512),
          height: Math.min(512, img.config.height || 512),
          ...(img.service === 'comfyui' && img.comfy ? { comfy: img.comfy } : {}),
          signal,
        })
        return pass(label, `生圖成功（${Math.round(out.blob.size / 1024)} KB，${out.blob.type || 'image/png'}）`)
      }
    }
  } catch (err) {
    const src = id === 'image_render'
      ? (env.image ? `${env.image.service}` : '生圖')
      : sourceLabelOf(env.sourceFor('narration'))
    return fail(src, err)
  }
}

/** 依序執行多項 API 自測（避免瞬間併發觸發中轉站 429 限流） */
export async function runAllApiTests(
  env: ApiSelfTestEnv,
  opts: {
    ids?: readonly ApiTestId[]
    signal?: AbortSignal
    onUpdate?: (result: ApiTestResult, index: number, total: number) => void
  } = {},
): Promise<ApiTestResult[]> {
  const ids = opts.ids ?? API_TEST_CASES.filter((c) => c.defaultEnabled).map((c) => c.id)
  const results: ApiTestResult[] = []
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!
    const meta = API_TEST_CASES.find((c) => c.id === id)!
    if (opts.signal?.aborted) {
      const skipped: ApiTestResult = {
        id,
        name: meta.name,
        status: 'skipped',
        sourceLabel: '-',
        durationMs: 0,
        summary: '已中止',
      }
      results.push(skipped)
      opts.onUpdate?.(skipped, i, ids.length)
      continue
    }
    opts.onUpdate?.({
      id,
      name: meta.name,
      status: 'running',
      sourceLabel: '測試中…',
      durationMs: 0,
      summary: '正在送出請求…',
    }, i, ids.length)
    const res = await runSingleApiTest(id, env, opts.signal)
    results.push(res)
    opts.onUpdate?.(res, i, ids.length)
  }
  return results
}

/** 產生易於複製回報的純文字診斷報告 */
export function formatApiSelfTestReport(results: readonly ApiTestResult[]): string {
  const passed = results.filter((r) => r.status === 'pass').length
  const failed = results.filter((r) => r.status === 'fail').length
  const skipped = results.filter((r) => r.status === 'skipped').length
  const lines = [
    `《埃隆迪亞大陸》全接口 API 自測報告（通過 ${passed} / 失敗 ${failed} / 跳過 ${skipped}）`,
    `時間：${new Date().toLocaleString()}`,
    '------------------------------------------------------------',
  ]
  for (const r of results) {
    const mark = r.status === 'pass' ? '✅' : r.status === 'fail' ? '❌' : '⏭️'
    lines.push(`${mark} ${r.name} [${r.durationMs}ms]`)
    lines.push(`   來源：${r.sourceLabel}`)
    lines.push(`   結果：${r.summary}${r.error ? `\n   錯誤：${r.error}` : ''}`)
  }
  return lines.join('\n')
}

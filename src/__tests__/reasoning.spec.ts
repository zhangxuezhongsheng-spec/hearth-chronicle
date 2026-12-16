import { describe, expect, it } from 'vitest'
import {
  anthropicThinking, cacheMarkFor, compactReasoningConfig, geminiThinking, guessReasoningFormat, openAIReasoningBody, type CacheMark, type ProviderConfig,
} from '@/narrator/providerInfo'
import { openAIMessages } from '@/narrator/providers'

const cfg = (patch: Partial<ProviderConfig>): ProviderConfig => ({ apiKey: 'k', model: 'm', ...patch })

describe('reasoning parameters', () => {
  it('guesses the thinking format of OpenAI-compatible services from the base URL', () => {
    expect(guessReasoningFormat('https://open.bigmodel.cn/api/paas/v4')).toBe('thinking')
    expect(guessReasoningFormat('https://api.z.ai/api/paas/v4')).toBe('thinking')
    expect(guessReasoningFormat('https://openrouter.ai/api/v1')).toBe('openrouter')
    expect(guessReasoningFormat('https://dashscope.aliyuncs.com/compatible-mode/v1')).toBe('enable_thinking')
    expect(guessReasoningFormat('http://localhost:11434/v1')).toBe('reasoning_effort')
  })

  it('builds the request fields for GLM, OpenRouter and custom JSON', () => {
    const glm = cfg({ baseURL: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.6' })
    expect(openAIReasoningBody('openai_compatible', glm)).toEqual({})
    expect(openAIReasoningBody('openai_compatible', { ...glm, reasoning: 'high' })).toEqual({ thinking: { type: 'enabled' } })
    expect(openAIReasoningBody('openai_compatible', { ...glm, reasoning: 'off' })).toEqual({ thinking: { type: 'disabled' } })
    const or = cfg({ baseURL: 'https://openrouter.ai/api/v1' })
    expect(openAIReasoningBody('openai_compatible', { ...or, reasoning: 'medium' })).toEqual({ reasoning: { effort: 'medium' } })
    expect(openAIReasoningBody('openai_compatible', { ...or, reasoning: 'off' })).toEqual({ reasoning: { enabled: false } })
    // 指定格式，加上自訂參數
    expect(openAIReasoningBody('openai_compatible', { ...or, reasoningFormat: 'reasoning_effort', reasoning: 'low', extraBody: '{"top_k": 20}' }))
      .toEqual({ reasoning_effort: 'low', top_k: 20 })
    expect(() => openAIReasoningBody('openai_compatible', { ...or, extraBody: '{oops' })).toThrow('JSON')
    expect(openAIReasoningBody('openai', cfg({ reasoning: 'high' }))).toEqual({ reasoning_effort: 'high' })
  })

  it('uses adaptive thinking with summaries on new Claude models and budgets on old ones', () => {
    expect(anthropicThinking(cfg({ model: 'claude-opus-5-5' }))).toEqual({ thinking: { type: 'adaptive', display: 'summarized' } })
    expect(anthropicThinking(cfg({ model: 'claude-opus-5-5', reasoning: 'high', showThinking: false })))
      .toEqual({ thinking: { type: 'adaptive', display: 'omitted' }, output_config: { effort: 'high' } })
    // Opus 5.5 不能關閉思考：不送 disabled
    expect(anthropicThinking(cfg({ model: 'claude-opus-5-5', reasoning: 'off' }))).toEqual({})
    expect(anthropicThinking(cfg({ model: 'claude-sonnet-5-5', reasoning: 'off' }))).toEqual({ thinking: { type: 'disabled' } })
    expect(anthropicThinking(cfg({ model: 'claude-opus-4-7' }))).toEqual({})
    expect(anthropicThinking(cfg({ model: 'claude-sonnet-4-5', reasoning: 'medium' }))).toEqual({ thinking: { type: 'enabled', budget_tokens: 8192 } })
  })

  it('asks Gemini for thought summaries and a budget or level', () => {
    expect(geminiThinking(cfg({ model: 'gemini-flash-latest' }))).toEqual({ includeThoughts: true })
    expect(geminiThinking(cfg({ model: 'gemini-2.5-flash', reasoning: 'off' }))).toEqual({ thinkingBudget: 0 })
    // Gemini 2.5 Pro 不支援 thinkingBudget: 0，off 時改用最低合法值 128 避免 400
    expect(geminiThinking(cfg({ model: 'gemini-2.5-pro', reasoning: 'off', showThinking: false }))).toEqual({ thinkingBudget: 128 })
    expect(geminiThinking(cfg({ model: 'gemini-3-pro', reasoning: 'high', showThinking: false }))).toEqual({ thinkingLevel: 'high' })
    expect(geminiThinking(cfg({ model: 'gemini-4-pro', reasoning: 'medium', showThinking: true }))).toEqual({ includeThoughts: true, thinkingLevel: 'medium' })
    expect(geminiThinking(cfg({ model: 'gemini4', reasoning: 'medium', showThinking: true }))).toEqual({ includeThoughts: true, thinkingLevel: 'medium' })
    expect(geminiThinking(cfg({ model: 'publishers/google/models/gemini-4.0-pro', reasoning: 'medium', showThinking: false }))).toEqual({ thinkingLevel: 'medium' })
    expect(geminiThinking(cfg({ model: 'gemini-4-flash', reasoning: 'low', showThinking: false }))).toEqual({ thinkingLevel: 'low' })
  })
})

describe('prompt cache marks', () => {
  const prompt = { system: '規則與常駐世界書', user: '這次的事件' }
  const or = (model: string, cacheMark?: CacheMark) => ({ apiKey: 'k', model, baseURL: 'https://openrouter.ai/api/v1', ...(cacheMark ? { cacheMark } : {}) })

  it('marks Gemini and Claude on OpenAI-compatible services automatically, not DeepSeek', () => {
    expect(cacheMarkFor('openai_compatible', or('google/gemini-2.5-flash'))).toEqual({})
    expect(cacheMarkFor('openai_compatible', or('anthropic/claude-sonnet-5-5'))).toEqual({})
    expect(cacheMarkFor('openai_compatible', or('deepseek/deepseek-chat'))).toBeNull()
    expect(cacheMarkFor('openai_compatible', { apiKey: 'k', model: 'qwen-plus', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1' })).toEqual({})
    // 手動設定蓋過自動判斷；OpenAI 與其他格式不標
    expect(cacheMarkFor('openai_compatible', or('deepseek/deepseek-chat', 'on'))).toEqual({})
    expect(cacheMarkFor('openai_compatible', or('google/gemini-2.5-pro', 'off'))).toBeNull()
    expect(cacheMarkFor('openai_compatible', or('anthropic/claude-opus-5', 'on_1h'))).toEqual({ ttl: '1h' })
    expect(cacheMarkFor('openai', { apiKey: 'k', model: 'gpt-5', cacheMark: 'on' })).toBeNull()
  })

  it('puts the breakpoint at the end of the system message', () => {
    const marked = openAIMessages('openai_compatible', or('google/gemini-2.5-flash'), prompt) as unknown as { role: string; content: unknown }[]
    expect(marked[0]).toEqual({ role: 'system', content: [{ type: 'text', text: '規則與常駐世界書', cache_control: { type: 'ephemeral' } }] })
    expect(marked[1]).toEqual({ role: 'user', content: '這次的事件' })
    const plain = openAIMessages('openai_compatible', or('deepseek/deepseek-chat'), prompt) as unknown as { role: string; content: unknown }[]
    expect(plain[0]).toEqual({ role: 'system', content: '規則與常駐世界書' })
    const hour = openAIMessages('openai_compatible', or('anthropic/claude-opus-5', 'on_1h'), prompt) as unknown as { content: { cache_control: unknown }[] }[]
    expect(hour[0]!.content[0]!.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' })
  })
})

describe('compactReasoningConfig', () => {
  it('turns off thinking for judge and outline on explicitly configured models and keeps safe token headroom', () => {
    const base = cfg({ model: 'gpt-5', reasoning: 'high', showThinking: true, maxTokens: 16000 })
    const judge = compactReasoningConfig(base, 'judge')
    expect(judge.reasoning).toBe('off')
    expect(judge.showThinking).toBe(false)
    expect(judge.maxTokens).toBe(1600)

    const outline = compactReasoningConfig(base, 'outline')
    expect(outline.reasoning).toBe('off')
    expect(outline.showThinking).toBe(false)
    expect(outline.maxTokens).toBe(2400)

    const prose = compactReasoningConfig(base, 'prose')
    expect(prose.reasoning).toBe('low')
    expect(prose.showThinking).toBe(false)
    expect(prose.maxTokens).toBe(6400)

    const shortProse = compactReasoningConfig(base, 'short_prose')
    expect(shortProse.reasoning).toBe('low')
    expect(shortProse.maxTokens).toBe(4096)
  })

  it('respects user off setting, avoids injecting reasoning_effort on unknown proxies, and guards always-thinking models', () => {
    const offBase = cfg({ model: 'gpt-5', reasoning: 'off', maxTokens: 2000 })
    const offProse = compactReasoningConfig(offBase, 'prose')
    expect(offProse.reasoning).toBe('off')
    expect(offProse.maxTokens).toBe(2000)

    // 未知中轉站且玩家未指定 reasoning 時，不硬塞 reasoning_effort，防止 400
    const relay = cfg({ model: 'deepseek-chat', baseURL: 'https://relay.example.com/v1' })
    expect(compactReasoningConfig(relay, 'judge').reasoning).toBeUndefined()
    expect(compactReasoningConfig(relay, 'prose').reasoning).toBeUndefined()
    expect(openAIReasoningBody('openai_compatible', compactReasoningConfig(relay, 'prose'))).toEqual({})

    const glm = cfg({ model: 'glm-4.6', baseURL: 'https://open.bigmodel.cn/api/paas/v4' })
    const glmProse = compactReasoningConfig(glm, 'prose')
    expect(glmProse.reasoning).toBe('off')
    expect(glmProse.maxTokens).toBe(4096)

    const opusAlways = cfg({ model: 'claude-opus-5-5', reasoning: 'high', maxTokens: 16000 })
    const opusJudge = compactReasoningConfig(opusAlways, 'judge')
    expect(opusJudge.reasoning).toBe('low')
    expect(opusJudge.maxTokens).toBe(4096)

    const gem25Pro = cfg({ model: 'gemini-2.5-pro', reasoning: 'high' })
    const gemJudge = compactReasoningConfig(gem25Pro, 'judge')
    expect(gemJudge.reasoning).toBe('low')
    expect(gemJudge.maxTokens).toBe(4096)

    const r1 = cfg({ model: 'deepseek-reasoner', reasoning: 'high' })
    const r1Outline = compactReasoningConfig(r1, 'outline')
    expect(r1Outline.reasoning).toBe('low')
    expect(r1Outline.maxTokens).toBe(4096)
  })
})

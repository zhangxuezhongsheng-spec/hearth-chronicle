import type { Prompt } from '@/narrator/prompt'
import type { ProviderConfig, ProviderId, TokenUsage } from '@/narrator/providerInfo'
import type { GalgameContextBundle } from '@/narrator/galgameContext'
import { stripThinkingTags } from '@/narrator/galgameContext'

/** 過場動畫裡的一條演出節拍（旁白或角色台詞）。各過場組件自己的 Beat 只要帶這三個欄位就能接。 */
export interface CutsceneScriptBeat {
  speaker: string
  name: string
  text: string
}

export interface CutsceneScriptProgress {
  stageLabel: string
  receivedChars: number
  thinkingChars: number
  firstTokenMs: number | null
  elapsedMs: number
}

export interface PolishCutsceneScriptOptions {
  /** 過場識別碼，例如 cave_boss_intro / cave_exit_farewell，只用在提示詞與診斷 */
  sceneId: string
  /** 這一幕的場景概要（時間、地點、在場人物、正在發生什麼），給模型當演出依據 */
  sceneContext: string
  beats: readonly CutsceneScriptBeat[]
  language?: 'zh-Hant' | 'zh-Hans'
  contextBundle?: GalgameContextBundle
  ai?: {
    ready: boolean
    provider: ProviderId
    config: ProviderConfig
    onUsage?: (usage: TokenUsage) => void
  }
  signal?: AbortSignal
  timeoutMs?: number
  onProgress?: (p: CutsceneScriptProgress) => void
}

export interface PolishCutsceneScriptResult {
  /** 與輸入 beats 等長；null 表示該條沿用原本的預設台詞 */
  texts: (string | null)[]
  source: 'ai' | 'fallback'
  note?: string
}

/** 把模型輸出裡常見的包裝（思考塊、程式碼圍欄）清掉。 */
function stripNoise(raw: string): string {
  return stripThinkingTags(raw)
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/```/g, '')
}

/**
 * 解析 `#1|台詞` / `1. 台詞` / `1、台詞` / `1：台詞` 等逐行格式，回傳與 count 等長的陣列。
 * 認不出來的行、超出範圍的序號一律丟棄；缺的條目是 null，呼叫端回退到預設台詞。
 */
export function parseCutsceneScriptLines(raw: string, count: number): (string | null)[] {
  const out: (string | null)[] = new Array(count).fill(null)
  const text = stripNoise(raw)
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*#?\s*(\d{1,3})\s*(?:[|｜:：.、)）])\s*(.+?)\s*$/)
    if (!m) continue
    const index = Number(m[1]) - 1
    if (index < 0 || index >= count) continue
    const body = (m[2] ?? '').replace(/^\s*[-*·]\s*/, '').trim()
    if (!body) continue
    out[index] = body
  }
  // 容錯：若模型以 JSON 陣列回傳（["...", "..."]），嘗試補救解析
  if (out.every((x) => !x)) {
    const trimmed = text.trim()
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const arr = JSON.parse(trimmed) as unknown
        if (Array.isArray(arr)) {
          for (let i = 0; i < Math.min(count, arr.length); i++) {
            const v = arr[i]
            if (typeof v === 'string' && v.trim()) out[i] = v.trim()
            else if (v && typeof v === 'object' && typeof (v as { text?: unknown }).text === 'string') {
              const t = ((v as { text: string }).text).trim()
              if (t) out[i] = t
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }
  return out
}

export function buildCutscenePolishPrompt(opts: {
  sceneContext: string
  beats: readonly CutsceneScriptBeat[]
  language?: 'zh-Hant' | 'zh-Hans'
  contextBundle?: GalgameContextBundle
}): Prompt {
  const langRule = opts.language === 'zh-Hans' ? '请全程使用简体中文输出。' : '請全程使用繁體中文輸出。'
  const total = opts.beats.length
  const system = [
    '你正在為奇幻 RPG《埃隆迪亞大陸》的 Galgame 風格過場動畫潤飾「旁白」與「角色台詞」。',
    '',
    '【這一幕】',
    opts.sceneContext,
    '',
    '【改寫規則】',
    `1. 下面會給你 ${total} 條原始演出節拍，請逐條改寫，輸出條數必須剛好 ${total} 條，序號不可增減或調換。`,
    '2. 說話人與歸屬不可改：旁白仍是旁白、魯恩仍是魯恩、蕾婭仍是蕾婭；也不可新增角色、不可讓角色說出劇本沒有的關鍵情報。',
    '3. 事實一律保留：人名、地名、怪物名、道具、數字、勝負判斷與行動選項的含義都不可變動，只改語句的節奏、畫面感與角色口吻。',
    '4. 保留原文標記：像【】包住的名詞、**粗體**強調、全形引號「」等原樣留著。',
    '5. 長度與原文相近（±30% 以內），不要膨脹成一大段，也不要縮到缺少畫面。',
    '6. 台詞要像人在說話：短句、有呼吸感、符合角色性格；旁白要像小說家的筆，能拍到畫面與聲音。',
    `7. ${langRule}`,
    '',
    '【輸出格式（嚴格）】',
    '每一條一行，格式固定為：序號|改寫後的文字',
    '範例：',
    '1|岩道深處傳來沉重的低吼，火堆的光在濕壁上抖了一下。',
    '2|「噓——停步！」魯恩抬手按住你的肩。',
    '除這些行之外不要輸出任何說明、標題或程式碼圍欄。',
    ...(opts.contextBundle?.systemAddendum ? ['', opts.contextBundle.systemAddendum] : []),
  ].join('\n')

  const user = [
    ...(opts.contextBundle?.userContextBlock ? [opts.contextBundle.userContextBlock, ''] : []),
    `【原始演出節拍（共 ${total} 條）】`,
    ...opts.beats.map((b, i) => `${i + 1}|${b.name}：${b.text}`),
    '',
    `請輸出 ${total} 行改寫結果：`,
    ...(opts.contextBundle?.userEndAddendum ? ['', opts.contextBundle.userEndAddendum] : []),
  ].join('\n')

  return { system, user }
}

/**
 * 一次性把整段過場的台詞交給 AI 潤色。
 * 任何失敗都不拋錯，改回 fallback（texts 全 null，各條沿用預設台詞），讓過場永遠能演下去。
 */
export async function polishCutsceneScript(opts: PolishCutsceneScriptOptions): Promise<PolishCutsceneScriptResult> {
  const count = opts.beats.length
  const empty = new Array(count).fill(null) as (string | null)[]
  if (!opts.ai?.ready || count === 0) {
    return { texts: empty, source: 'fallback', note: opts.ai?.ready ? undefined : '尚未設定 AI 敘事模型，這段過場改用預設台詞' }
  }

  const prompt = buildCutscenePolishPrompt({
    sceneContext: opts.sceneContext,
    beats: opts.beats,
    language: opts.language ?? 'zh-Hant',
    contextBundle: opts.contextBundle,
  })
  const startedAt = Date.now()
  let firstTokenMs: number | null = null
  let acc = ''
  let streamThinkingChars = 0
  let timedOut = false
  const timeoutMs = Math.max(10_000, opts.timeoutMs ?? 90_000)

  const ctrl = new AbortController()
  const onExternalAbort = () => ctrl.abort()
  if (opts.signal) {
    if (opts.signal.aborted) ctrl.abort()
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, timeoutMs)

  const report = () => {
    if (!opts.onProgress) return
    const plain = stripNoise(acc)
    opts.onProgress({
      stageLabel: '過場動畫的台詞生成',
      receivedChars: plain.trimStart().length,
      thinkingChars: streamThinkingChars + Math.max(0, acc.length - plain.length),
      firstTokenMs,
      elapsedMs: Date.now() - startedAt,
    })
  }

  try {
    const { streamNarration } = await import('@/narrator/providers')
    for await (const delta of streamNarration(
      opts.ai.provider,
      opts.ai.config,
      prompt,
      ctrl.signal,
      opts.ai.onUsage,
      (tChunk) => {
        if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt
        streamThinkingChars += tChunk.length
        report()
      },
    )) {
      acc += delta
      if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt
      report()
    }
    const texts = parseCutsceneScriptLines(acc, count)
    const filled = texts.filter((t) => !!t).length
    if (filled === 0) {
      return { texts: empty, source: 'fallback', note: 'AI 沒有回傳可用台詞，這段過場改用預設台詞' }
    }
    return {
      texts,
      source: 'ai',
      note: filled < count ? `AI 只回傳了 ${filled}/${count} 段，其餘沿用預設台詞` : undefined,
    }
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err
    const reason = timedOut
      ? `連線逾時（超過 ${Math.round(timeoutMs / 1000)} 秒未完成）`
      : err instanceof Error ? err.message : String(err)
    return { texts: empty, source: 'fallback', note: `AI 連線暫時失敗（${reason.slice(0, 60)}），這段過場改用預設台詞` }
  } finally {
    clearTimeout(timer)
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort)
  }
}

import type { ProviderConfig, ProviderId, TokenUsage } from '@/narrator/providerInfo'
import type { Prompt } from '@/narrator/prompt'
import { extractGalgameReturnMeta, stripThinkingTags, type GalgameContextBundle } from '@/narrator/galgameContext'
import { visibleNarration } from '@/narrator/judge'
import type { LeiaMood } from './leiaDefeatChat'
import { leiaWorldbookLore } from './leiaDefeatChat'

export interface AssemblyTurn { role: 'player' | 'leia'; text: string }

/** 訓話的一幀：旁白或蕾婭台詞（assembly 過場逐幀播放） */
export interface AssemblyBeat { role: 'narrator' | 'leia'; text: string; mood?: LeiaMood }

/** 集合訓話的開場：先狠狠罵完整個奴隸隊列，再點名主角問話 */
export const ASSEMBLY_SPEECH_BEATS: readonly AssemblyBeat[] = [
  {
    role: 'narrator',
    text: '校場四周插滿火把，熱油混著汗酸味飄在風裡。士兵用槍桿把最後幾個人趕進隊列，鐵鐐拖在石板上的聲音一直沒停。',
  },
  {
    role: 'leia',
    mood: 'angry',
    text: '「站好。誰再讓我聽見一聲腳步，今晚就在這兒跪到天亮。」蕾婭踏上點將台前的石階，深紅斗篷被夜風掀了一下，「我不管你們從哪來——路邊撿的、戰場上丟下的、欠了債還不上的。進了灰石堡，就只剩一種人：幹活的。」',
  },
  {
    role: 'narrator',
    text: '隊列裡有人低聲啜泣。她抬了抬下巴，衛兵的槍柄砸在那人背上，哭聲戛然而止。',
  },
  {
    role: 'leia',
    mood: 'angry',
    text: '「哭？」蕾婭慢慢走過隊列，聲音不大，卻壓得所有人都低著頭，「哭能把帳哭沒？哭能讓你們少扛兩袋石頭？在這裡，眼淚比尿還不值錢。哭一場，扣一天口糧；哭第二場，今晚就睡馬房。」',
  },
  {
    role: 'narrator',
    text: '她走到隊列中段忽然停住，靴跟一轉——目光落在你身上。周圍的人下意識往兩旁讓了半步。',
  },
  {
    role: 'leia',
    mood: 'neutral',
    text: '「你。」蕾婭居高臨下打量你，像在看一件來路不明的貨，「抬起頭。這道門進來過的每張臉我都記得——你不在裡面。」她用劍鞘挑起你的下巴，「叫什麼名字，從哪兒被撿來的？說清楚。我討厭隊列裡有張我算不出價錢的臉。」',
  },
]

/** 玩家回答後，蕾婭的三檔反應（檢定結果） */
export type AssemblyTone = 'cold' | 'snub' | 'hostile'

export const ASSEMBLY_ADDRESS_BASE_DC = 12

export interface AssemblyAddressEval {
  dcDelta: number
  rationale: string
  replies: Record<AssemblyTone, string>
  source: 'ai' | 'fallback'
}

const FALLBACK_REPLIES: Record<AssemblyTone, string> = {
  cold:
    '「嘴倒是比旁邊那些廢物利索。」蕾婭盯著你看了三息，才把劍鞘收回腰間，「行，我記下你了。灰石堡不留閒人——明天開始，你跟別人的活一樣多，飯一樣少。別讓我抓到你在偷懶。」',
  snub:
    '「哈？」蕾婭像是聽見了什麼笑話，慢條斯理地重複了一遍你的話，尾音上揚，「你這種貨色，也配用這種口氣？」她抬手，衛兵的槍柄狠狠撞在你肩上。你膝蓋一軟跪進泥水裡，隊列裡沒人敢出聲。「抬起頭。」她俯下身，聲音很輕，「記住這一下。在灰石堡，你的名字不值錢，你的臉也不值錢——值錢的只有你幹活的手。」',
  hostile:
    '「你——」蕾婭瞇起眼，紫眸裡那點不耐煩徹底冷了下去，「敢再用這種語氣跟我說一次試試。」她退了半步，朝衛兵抬了抬下巴，兩名士兵立刻把槍桿橫過來。',
}

/** 離線備援：依玩家回答的態度與內容調整 DC（-3 ～ +5），並給出對應台詞 */
export function evaluateAssemblyAddressFallback(answer: string): AssemblyAddressEval {
  const txt = answer.trim()
  const replies = { ...FALLBACK_REPLIES }
  if (!txt) {
    return {
      dcDelta: 1,
      rationale: '你一言不發，讓本就沒耐心的蕾婭更加不悅（+1 → DC 13）。',
      replies,
      source: 'fallback',
    }
  }

  let delta = 0
  const hits: string[] = []

  if (/賤|贱|婊|畜|去死|殺|杀|打你|閉嘴|闭嘴|滾|滚|操|幹你|干你/.test(txt)) {
    delta = 5
    hits.push('當眾辱罵百夫長，幾乎等於自己撞上槍口')
  } else if (/憑什麼|凭什么|憑你|凭你|也配|你算|算什麼|算什么|不過是個|不过是个|不過如此|不过如此|不配|輪不到|轮不到|我比你|你不過|你不过/.test(txt)) {
    delta = 3
    hits.push('當面頂撞、反問她的資格')
  } else if (/貴族|贵族|少爺|少爷|大人|身份|家族|血統|血统|我會讓|我会让|走著瞧|走着瞧/.test(txt)) {
    delta = 2
    hits.push('搬出身份壓人，在她眼裡只是虛張聲勢')
  } else if (/我叫|名字|出身|原本|本來|本来|只是|被|抓|賣|卖|欠債|欠债|求|不敢|認命|认命|幹活|干活|服從|服从|聽話|听话/.test(txt)) {
    delta = -2
    hits.push('老實報上名字與來歷，態度順從')
  } else if (txt.length < 5) {
    delta = 1
    hits.push('答得太短，像在敷衍')
  }

  const dcDelta = Math.max(-3, Math.min(5, delta))
  const dc = Math.max(9, Math.min(25, ASSEMBLY_ADDRESS_BASE_DC + dcDelta))
  const rationale = hits.length
    ? `${hits.join('，')}（難度 ${dcDelta > 0 ? `+${dcDelta}` : dcDelta} → DC ${dc}）`
    : `回答中規中矩，維持標準難度 DC ${dc}`

  return { dcDelta, rationale, replies, source: 'fallback' }
}

export function buildAssemblyAddressJudgePrompt(
  playerName: string,
  history: readonly AssemblyTurn[],
  answer: string,
  language: 'zh-Hant' | 'zh-Hans' = 'zh-Hant',
): Prompt {
  const langRule = language === 'zh-Hans' ? '所有中文内容请使用简体中文。' : '所有中文內容請使用繁體中文。'
  const transcript = history
    .slice(-8)
    .map((t) => (t.role === 'leia' ? `蕾婭：${t.text}` : `${playerName}：${t.text}`))
    .join('\n')
  const system = [
    '你是奇幻 RPG《埃隆迪亞大陸》的規則裁判兼劇情編劇。',
    '場景：黑龍來襲前的夜晚，灰石堡校場。女百夫長【蕾婭】剛訓完話，注意到隊列裡的主角，問「你叫什麼名字，從哪兒被撿來的」。主角正在回答。',
    '蕾婭的性格：高傲、嚴厲、看不起奴隸，對主角一律不屑；她不會被打動收編，只會判斷這人「能不能用、會不會惹麻煩」。',
    '以下是蕾婭的世界書設定（僅作背景）：',
    '<worldbook>',
    leiaWorldbookLore(),
    '</worldbook>',
    '',
    '【DC 調整規則（基礎 DC 12）】',
    '- dcDelta 必須是 -3 到 +5 之間的整數：',
    '  * 老實報上名字來歷、態度恭順討饒：-3 ～ -1',
    '  * 平鋪直敘、不卑不亢：0',
    '  * 答得太短敷衍、含糊其詞：+1 ～ +2',
    '  * 頂撞反問、搬身份壓人、自稱不凡：+2 ～ +3',
    '  * 辱罵、威脅、當眾挑釁她的權威：+4 ～ +5',
    '',
    '【嚴格輸出 JSON，不要多餘文字】',
    '{',
    '  "dcDelta": 1,',
    '  "rationale": "一句裁判理由（20~50字）",',
    '  "coldReply": "檢定成功時蕾婭的反應（60~120字，仍是不屑、居高臨下，只是暫時放過他）",',
    '  "snubReply": "檢定失敗時蕾婭當眾羞辱或懲罰主角的反應（70~130字，尖刻但不動手）",',
    '  "hostileReply": "挑釁過頭時蕾婭下令衛兵動手的台詞（40~80字，收在動手前一刻）"',
    '}',
    langRule,
  ].join('\n')
  const user = [
    '【訓話以來的對話】',
    transcript || '蕾婭：叫什麼名字，從哪兒被撿來的？',
    '',
    `【${playerName || '主角'}的回答】`,
    answer.trim(),
    '',
    '請輸出 JSON：',
  ].join('\n')
  return { system, user }
}

function clampDelta(v: unknown, fb: number): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return fb
  return Math.max(-3, Math.min(5, Math.round(n)))
}

export function parseAssemblyAddressJson(raw: string, answer: string): AssemblyAddressEval {
  const fb = evaluateAssemblyAddressFallback(answer)
  const stripped = raw.replace(/<(think[\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<(think[\w-]*)\b[^>]*>[\s\S]*$/i, '')
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(stripped)
  const candidate = fenced ? fenced[1]! : stripped
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end <= start) return fb
  try {
    const obj = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>
    const replies: Record<AssemblyTone, string> = {
      cold: typeof obj.coldReply === 'string' && obj.coldReply.trim() ? obj.coldReply.trim() : fb.replies.cold,
      snub: typeof obj.snubReply === 'string' && obj.snubReply.trim() ? obj.snubReply.trim() : fb.replies.snub,
      hostile: typeof obj.hostileReply === 'string' && obj.hostileReply.trim() ? obj.hostileReply.trim() : fb.replies.hostile,
    }
    return {
      dcDelta: clampDelta(obj.dcDelta, fb.dcDelta),
      rationale: typeof obj.rationale === 'string' && obj.rationale.trim() ? obj.rationale.trim() : fb.rationale,
      replies,
      source: 'ai',
    }
  } catch {
    return fb
  }
}

/** 呼叫 AI 評估玩家回答的 DC 難度並生成三檔反應台詞；未設定模型時走規則備援 */
export async function evaluateAssemblyAddress(opts: {
  playerName: string
  history: readonly AssemblyTurn[]
  answer: string
  language?: 'zh-Hant' | 'zh-Hans'
  contextBundle?: GalgameContextBundle
  ai?: { ready: boolean; provider: ProviderId; config: ProviderConfig; onUsage?: (usage: TokenUsage) => void }
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<AssemblyAddressEval & { note?: string }> {
  const answer = opts.answer.trim()
  if (!answer || !opts.ai?.ready) return evaluateAssemblyAddressFallback(answer)
  const timeoutMs = Math.max(10_000, opts.timeoutMs ?? 55_000)
  const ctrl = new AbortController()
  const onExternalAbort = () => ctrl.abort()
  if (opts.signal) {
    if (opts.signal.aborted) ctrl.abort()
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, timeoutMs)
  try {
    const { completeText } = await import('@/narrator/providers')
    const basePrompt = buildAssemblyAddressJudgePrompt(opts.playerName, opts.history, answer, opts.language ?? 'zh-Hant')
    const prompt: Prompt = {
      system: opts.contextBundle?.systemAddendum ? `${basePrompt.system}\n\n${opts.contextBundle.systemAddendum}` : basePrompt.system,
      user: [
        ...(opts.contextBundle?.userContextBlock ? [opts.contextBundle.userContextBlock] : []),
        basePrompt.user,
        ...(opts.contextBundle?.userEndAddendum ? [opts.contextBundle.userEndAddendum] : []),
      ].join('\n\n'),
    }
    const text = await completeText(
      opts.ai.provider,
      opts.ai.config,
      prompt,
      ctrl.signal,
      opts.ai.onUsage,
    )
    return parseAssemblyAddressJson(text, answer)
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err
    const reason = timedOut
      ? `連線逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`
      : err instanceof Error ? err.message : String(err)
    return { ...evaluateAssemblyAddressFallback(answer), note: `AI 評估暫時失敗（${reason.slice(0, 60)}），改用規則判定` }
  } finally {
    clearTimeout(timer)
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort)
  }
}

/** 集合訓話發生在龍襲之前，不能沿用戰後對峙的提示詞。 */
export function buildLeiaAssemblyPrompt(
  playerName: string,
  history: readonly AssemblyTurn[],
  message: string,
  language: 'zh-Hant' | 'zh-Hans' = 'zh-Hant',
  contextBundle?: GalgameContextBundle,
): Prompt {
  return {
    system: [
      `你是奇幻遊戲中的灰石堡女百夫長蕾婭。以下世界書僅作角色背景：${leiaWorldbookLore()}\n現在是黑龍襲擊之前的晚上，你正對剛押到校場的奴隸訓話，剛當眾問過主角「你叫什麼名字、從哪兒被撿來的」。你高傲、嚴厲，言語尖刻，對奴隸（包括主角）一律不屑，只關心他們能不能幹活、會不會惹麻煩。不要提及未來黑龍、戰敗或加入隊伍等尚未發生的事，不替玩家決定行動。根據對話直接回應玩家，可有簡短動作描寫。${language === 'zh-Hans' ? '使用简体中文。' : '使用繁體中文。'}`,
      ...(contextBundle?.systemAddendum ? [contextBundle.systemAddendum] : []),
    ].join('\n\n'),
    user: [
      ...(contextBundle?.userContextBlock ? [contextBundle.userContextBlock] : []),
      `對話紀錄：\n${history.map((t) => `${t.role === 'leia' ? '蕾婭' : playerName}：${t.text}`).join('\n')}\n${playerName}：${message}\n請只輸出蕾婭的回應。`,
      ...(contextBundle?.userEndAddendum ? [contextBundle.userEndAddendum] : []),
    ].join('\n\n'),
  }
}

export async function askLeiaAtAssembly(opts: {
  playerName: string
  history: readonly AssemblyTurn[]
  message: string
  language?: 'zh-Hant' | 'zh-Hans'
  contextBundle?: GalgameContextBundle
  ai?: { ready: boolean; provider: ProviderId; config: ProviderConfig; onUsage?: (usage: TokenUsage) => void }
  signal?: AbortSignal
  timeoutMs?: number
  onChunk?: (text: string) => void
  onThinking?: (chunk: string) => void
}): Promise<{
  text: string
  source: 'ai' | 'fallback'
  note?: string
  updates?: { id: string; to_player: string }[]
  intimate?: string
}> {
  const fallback = () => /名字|你是誰|你是谁/.test(opts.message)
    ? '「記住了，奴隸。我是灰石堡百夫長蕾婭，你只需聽令，不必打聽我的事。」'
    : /為什麼|为什么|憑什麼|凭什么/.test(opts.message)
      ? '「憑這裡是灰石堡，而你戴著鐵鐐。」蕾婭冷冷掃了你一眼，「想少受罪，就先學會守規矩。」'
      : '蕾婭皺起眉頭：「說夠了？你們來這裡不是享福的。站好，聽清楚命令，然後回營房休息。」'
  if (!opts.ai?.ready) return { text: fallback(), source: 'fallback', note: '未設定敘事模型，使用劇本備援回覆。' }

  const timeoutMs = Math.max(10_000, opts.timeoutMs ?? 65_000)
  const ctrl = new AbortController()
  const onExternalAbort = () => ctrl.abort()
  if (opts.signal) {
    if (opts.signal.aborted) ctrl.abort()
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, timeoutMs)

  try {
    const { streamNarration } = await import('@/narrator/providers')
    let text = ''
    for await (const delta of streamNarration(
      opts.ai.provider,
      opts.ai.config,
      buildLeiaAssemblyPrompt(opts.playerName, opts.history, opts.message, opts.language, opts.contextBundle),
      ctrl.signal,
      opts.ai.onUsage,
      opts.onThinking,
    )) {
      text += delta
      const visible = visibleNarration(stripThinkingTags(text)).replace(/^蕾[婭娅][：:]\s*/, '').trim()
      if (visible) opts.onChunk?.(visible)
    }
    const meta = extractGalgameReturnMeta(text)
    const clean = meta.text.replace(/^蕾[婭娅][：:]\s*/, '').trim()
    return clean
      ? {
          text: clean,
          source: 'ai',
          ...(meta.updates.length ? { updates: meta.updates } : {}),
          ...(meta.intimate ? { intimate: meta.intimate } : {}),
        }
      : { text: fallback(), source: 'fallback', note: 'AI 未回傳文字，使用劇本備援。' }
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err
    const reason = timedOut
      ? `連線逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`
      : err instanceof Error ? err.message : String(err)
    return { text: fallback(), source: 'fallback', note: `AI 連線失敗（${reason.slice(0, 60)}），使用劇本備援。` }
  } finally {
    clearTimeout(timer)
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort)
  }
}

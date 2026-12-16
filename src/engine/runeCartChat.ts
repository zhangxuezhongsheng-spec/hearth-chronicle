// 「一無所有者」序章・馬車囚車上的魯恩互動對話服務：
// - 內建兩套預設選項文案（「你是誰？」「這是哪兒？」）
// - 支援玩家自由打字交給專案現有的 AI 敘事介面（streamNarration），並載入魯恩專屬世界書（elondia.worldbook.json #63）
// - 無論玩家發什麼內容，系統提示詞均硬性要求魯恩自然接住對方的話，同時交代「自己是誰（得罪貴族淪為奴隸的冒險者）」與「正要前往灰石堡當苦力」

import worldbookJson from '@data/worldbook/elondia.worldbook.json'
import type { ProviderConfig, ProviderId, TokenUsage } from '@/narrator/providerInfo'
import type { Prompt } from '@/narrator/prompt'
import { extractGalgameReturnMeta, stripThinkingTags, type GalgameContextBundle } from '@/narrator/galgameContext'
import { visibleNarration } from '@/narrator/judge'

export interface CartChatTurn {
  role: 'rune' | 'player'
  text: string
  /** 標記是否為 AI 即時生成、預設文案或離線備援 */
  source?: 'preset' | 'ai' | 'fallback'
}

export type CartPresetKey = 'who' | 'where'

export interface CartPresetOption {
  key: CartPresetKey
  label: string
  playerLine: string
  runeReply: string
}

export const RUNE_OPENING_LINE = '「嘿，你終於醒了。」'

export const RUNE_CART_PRESETS: readonly CartPresetOption[] = [
  {
    key: 'who',
    label: '你是誰？',
    playerLine: '「……你是誰？」',
    runeReply:
      '「我？叫我魯恩就行。」對面那個眉骨帶疤的男人抬起戴著鐵鐐的手腕晃了晃，扯出個意味深長的苦笑，' +
      '「算是在邊境討生活的倒楣冒險者吧。你也知道如今晨曦王國這世道——上頭那位越發昏庸，皇族為了爭儲鬧得烏煙瘴氣，底下百姓快活不下去，貴族老爺倒是愈發肆無忌憚。' +
      '我前陣子多管了幾樁閒事、壞了某位大貴族的髒事，連解釋都省了，直接被收了佩劍、扣上奴籍塞進這輛囚車。' +
      '跟你還有車裡這幾個苦命人一樣，咱們現在正被押去北邊的『灰石堡』當苦力呢。先把命留著，回頭再想辦法翻身吧。」',
  },
  {
    key: 'where',
    label: '這是哪兒？',
    playerLine: '「這是哪兒……我們要去哪裡？」',
    runeReply:
      '魯恩朝晃動的木柵欄外努了努下巴，冷霧裡只見高聳的松林與顛簸的碎石山道向後飛退。' +
      '「押運奴隸的囚車，通往邊境要塞『灰石堡』的山路。」他壓低聲音，免得前頭趕車的押送兵抽鞭子，' +
      '「如今王室昏庸、皇族爭儲鬧得國內處處起事，官府抓壯丁和判奴籍比往年狠多了——這車裡坐的都是被扣上罪名抓去灰石堡築城搬石頭的苦力。' +
      '對了，我叫魯恩，在外頭跑單當冒險者時得罪了大貴族，才落得跟大夥擠同一輛囚車。等會兒下車先跟著押送兵去集合，別剛到就挨鞭子。」',
  },
] as const

/** 從世界書載入魯恩專屬設定（條目 #63） */
export function runeWorldbookLore(): string {
  const entries = (worldbookJson as unknown as { entries?: Record<string, { content?: string }> }).entries
  const raw = entries?.['63']?.content?.trim()
  if (raw) return raw
  return (
    '魯恩：三十歲出頭的人類男性，真實身分為晨曦王國北方「白銀堡」反抗軍領袖之一。' +
    '因現任國王越發昏庸、皇族爭儲摩擦不斷、國內底層處境嚴峻而率眾起義；在外隱姓埋名活動時被抓捕扣上奴籍，目前對外偽裝為得罪貴族的邊境冒險者，正與主角同乘囚車押往「灰石堡」充當苦力。'
  )
}

/** 建立車上對話給 LLM 的完整提示詞（強制包含魯恩世界書與雙核心交代方向，同時嚴守囚車偽裝不自爆反抗軍領袖身分） */
export function buildRuneCartPrompt(
  playerName: string,
  history: readonly CartChatTurn[],
  playerMessage: string,
  language: 'zh-Hant' | 'zh-Hans' = 'zh-Hant',
  contextBundle?: GalgameContextBundle,
): Prompt {
  const langRule = language === 'zh-Hans'
    ? '请全程使用简体中文回复。'
    : '請全程使用繁體中文回覆。'
  const lore = runeWorldbookLore()

  const system = [
    '你正在奇幻 RPG《埃隆迪亞大陸》的「一無所有者」序章過場中扮演 NPC【魯恩（Rune）】。',
    '以下是關於魯恩與當前場景的官方世界書（必須嚴格遵守，不可違背或出戲）：',
    '<worldbook>',
    lore,
    '</worldbook>',
    '',
    '【演出與劇情硬性要求】',
    '1. 場景：顛簸行駛在寒霧松林山道上的木製奴隸囚車內。車上有你（魯恩）、剛從昏迷中醒來的主角、以及另外幾名低頭發抖的同車奴隸；前方有拉車的馬與押送車夫，車旁有持矛的灰石堡押送兵。',
    '2. 身分偽裝紅線（極為重要）：雖然你內心清楚自己的真實身分是「晨曦王國北方白銀堡的反抗軍領袖」，但此刻車外全是押送兵、車內又是初次見面的陌生人，你【絕對不可主動自爆反抗軍領袖或白銀堡身分】！對外一律只以「在邊境討生活、得罪大貴族被扣上奴籍的倒楣冒險者」自居，只在言談間自然流露對昏庸國王、皇族爭儲與底層百姓疾苦的冷嘲與關切。',
    '3. 語氣：第一人稱扮演魯恩，自然口語，帶一點邊境老江湖的冷幽默、沉著與講義氣，可穿插一兩句簡短動作神態描寫（如晃晃手腕鐵鐐、朝窗外努嘴），禁止任何系統提示、括號旁白說明、數據面板或跳脫角色的話。',
    '4. 核心資訊必達：無論主角剛才問了什麼、說了什麼、發脾氣還是沉默，你都必須先自然接住主角的話，並且在這次回覆裡【明確且自然地交代兩件事】：',
    '   (a) 你對外報出的身分：你叫魯恩，自稱原本是一名冒險者，因為壞了大貴族的髒事才被構陷淪為奴隸；',
    '   (b) 現在處境與目的地：你和主角（以及同車其他人）都是奴隸，正被這輛囚車押送往邊境要塞「灰石堡」當苦力。',
    '5. 篇幅：約 90～180 字，節奏緊湊有畫面感，尾句可順口提醒主角車子快到灰石堡了、下車後先跟著押送兵前往奴隸集合點。',
    '6. 絕對不要提前劇透「黑龍襲城」——此刻魯恩對即將到來的龍災一無所知。',
    `7. ${langRule}`,
    ...(contextBundle?.systemAddendum ? ['', contextBundle.systemAddendum] : []),
  ].join('\n')

  const transcript = history
    .map((m) => (m.role === 'rune' ? `魯恩：${m.text}` : `${playerName || '主角'}：${m.text}`))
    .join('\n')

  const user = [
    ...(contextBundle?.userContextBlock ? [contextBundle.userContextBlock, ''] : []),
    '【目前囚車內的對話紀錄】',
    transcript || `魯恩：${RUNE_OPENING_LINE}`,
    '',
    `【${playerName || '主角'}剛剛對你說】`,
    playerMessage.trim(),
    '',
    '請直接以魯恩的口吻接續回覆（不要重複印出「魯恩：」前綴）：',
    ...(contextBundle?.userEndAddendum ? ['', contextBundle.userEndAddendum] : []),
  ].join('\n')

  return { system, user }
}

/** 尚未設定 AI API Key 或連線失敗時的擬真備援回覆（同樣自然接話並交代身分與灰石堡目的地） */
export function buildRuneFallbackReply(playerMessage: string): string {
  const clean = playerMessage.trim().replace(/[「」『』"]/g, '')
  const snippet = clean.length > 18 ? `${clean.slice(0, 18)}……` : clean
  const lead = snippet
    ? `「${snippet}？呵，看你腦袋還沒完全清醒啊。」`
    : '「醒了就好，別急著亂動，手腕上的鐵鐐磨得生疼呢。」'
  return (
    `${lead}魯恩靠著顛簸作響的木欄杆嘆了口氣，朝車廂裡其他縮著肩膀的奴隸瞥了一眼，` +
    '「我叫魯恩，以前是個在邊境跑單的冒險者——如今晨曦王國上頭昏庸、皇族爭儲鬧得底下苦不堪言，我不長眼多管閒事得罪了大貴族，直接被抄了裝備、扣上奴籍塞進這輛囚車。' +
    '你跟我一樣，現在都是奴隸，前頭那幫押送兵正把咱們一車人押去『灰石堡』當苦力。' +
    '前面就快進堡了，等會兒下車先低調點，先跟押送兵去集合，之後再見機行事吧。」'
  )
}

export interface AskRuneOptions {
  playerName: string
  history: readonly CartChatTurn[]
  message: string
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
  onChunk?: (accText: string) => void
  onThinking?: (chunk: string) => void
}

/** 向魯恩提問：已設定 AI 時串流呼叫 streamNarration，未設定或異常時平滑回退至擬真備援 */
export async function askRuneOnCart(opts: AskRuneOptions): Promise<{
  text: string
  source: 'ai' | 'fallback'
  note?: string
  updates?: { id: string; to_player: string }[]
  intimate?: string
}> {
  if (!opts.ai?.ready) {
    const fallback = buildRuneFallbackReply(opts.message)
    opts.onChunk?.(fallback)
    return {
      text: fallback,
      source: 'fallback',
      note: '尚未設定 AI 敘事模型，已由魯恩劇本備援接話（可在設定頁填入 API Key 啟用即時 AI 對話）',
    }
  }

  const prompt = buildRuneCartPrompt(opts.playerName, opts.history, opts.message, opts.language ?? 'zh-Hant', opts.contextBundle)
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

  let acc = ''
  try {
    const { streamNarration } = await import('@/narrator/providers')
    for await (const delta of streamNarration(
      opts.ai.provider,
      opts.ai.config,
      prompt,
      ctrl.signal,
      opts.ai.onUsage,
      opts.onThinking,
    )) {
      acc += delta
      const visible = visibleNarration(stripThinkingTags(acc)).trimStart().replace(/^[魯鲁]恩[：:]\s*/, '')
      if (visible) opts.onChunk?.(visible)
    }
    const meta = extractGalgameReturnMeta(acc)
    const cleaned = meta.text.replace(/^[魯鲁]恩[：:]\s*/, '').trim()
    if (!cleaned) {
      const fallback = buildRuneFallbackReply(opts.message)
      opts.onChunk?.(fallback)
      return { text: fallback, source: 'fallback', note: 'AI 未回傳文字，已切換備援台詞' }
    }
    return {
      text: cleaned,
      source: 'ai',
      ...(meta.updates.length ? { updates: meta.updates } : {}),
      ...(meta.intimate ? { intimate: meta.intimate } : {}),
    }
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err
    const fallback = buildRuneFallbackReply(opts.message)
    opts.onChunk?.(fallback)
    const reason = timedOut
      ? `連線逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`
      : err instanceof Error ? err.message : String(err)
    return {
      text: fallback,
      source: 'fallback',
      note: `AI 連線暫時失敗（${reason.slice(0, 60)}），已切換備援台詞`,
    }
  } finally {
    clearTimeout(timer)
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort)
  }
}

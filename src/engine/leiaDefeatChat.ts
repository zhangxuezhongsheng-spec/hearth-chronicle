// 擊敗灰石堡女百夫長・蕾婭後的 Galgame 風格過場對話引擎：
// - 內建「綁架她」「放她走」兩套預設完整劇情與立繪差分切換
// - 支援玩家自由輸入問題或主動行動交給 AI（streamNarration），載入蕾婭世界書（elondia.worldbook.json #65）
// - 自動解析 AI 回覆開頭的 [mood:...] 標記，即時切換 6 種上半身立繪差分（neutral / smile / angry / surprised / shy / combat）

import worldbookJson from '@data/worldbook/elondia.worldbook.json'
import type { ProviderConfig, ProviderId, TokenUsage } from '@/narrator/providerInfo'
import type { Prompt } from '@/narrator/prompt'
import { extractGalgameReturnMeta, stripThinkingTags, type GalgameContextBundle } from '@/narrator/galgameContext'
import { visibleNarration } from '@/narrator/judge'

export type LeiaMood = 'neutral' | 'smile' | 'angry' | 'surprised' | 'shy' | 'combat'

export const LEIA_MOOD_LABEL: Record<LeiaMood, string> = {
  neutral: '冷靜',
  smile: '微笑',
  angry: '怒視',
  surprised: '驚訝',
  shy: '羞憤',
  combat: '戒備',
}

export const ALL_LEIA_MOODS: readonly LeiaMood[] = ['neutral', 'smile', 'angry', 'surprised', 'shy', 'combat']

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

export function leiaPortraitUrl(mood: LeiaMood): string {
  return `${BASE}portraits/leia/${mood}.webp?v=3`
}

export const LEIA_CAPTIVE_CG_URL = `${BASE}cg/leia_captive.webp`

export interface LeiaChatTurn {
  role: 'leia' | 'player' | 'narrator' | 'check'
  text: string
  mood?: LeiaMood
  source?: 'preset' | 'ai' | 'fallback'
  checkMeta?: {
    baseDc: number
    dc: number
    dcDelta: number
    rationale: string
    natural: number
    modifier: number
    total: number
    success: boolean
  }
}

export type LeiaDecision = 'abduct' | 'release' | 'recruit'

export const RECRUIT_LEIA_BASE_DC = 18

export interface LeiaPersuasionEval {
  baseDc: number
  dcDelta: number
  dc: number
  rationale: string
  successMood: LeiaMood
  successReply: string
  failMood: LeiaMood
  failReply: string
  source: 'ai' | 'fallback'
}

export const LEIA_DEFEAT_OPENING: { text: string; mood: LeiaMood } = {
  mood: 'angry',
  text:
    '「唔……可惡的下賤逃奴，居然靠著這場混亂偷襲放倒本官與四名親衛……！」' +
    '蕾婭單膝重重跪在冰冷的地牢石磚上，金柄長劍已被震飛在不遠處。她深紅斗篷染著塵灰，卻仍傲慢地昂著頭、紫眸像看泥溝裡的蟲子般死死剜著你：' +
    '「別以為僥倖贏了一場就翻得了身！奴隸永遠只配在泥裡爬——要殺要剮隨你們便，別指望灰石堡的百夫長會向你這種下等貨色搖尾乞憐！」',
}

export const LEIA_PRESET_OUTCOMES: Record<
  'abduct' | 'release',
  {
    playerLine: string
    beats: { role: 'leia' | 'narrator'; text: string; mood: LeiaMood }[]
  }
> = {
  abduct: {
    playerLine: '「少廢話。既然妳這麼盡責，那就五花大綁跟我們一起走吧。」',
    beats: [
      {
        role: 'leia',
        mood: 'surprised',
        text: '「什——？！等等，你拿那條發臭的麻繩做什麼？！拿開你的髒手！區區低賤的逃奴竟敢碰灰石堡百夫長的身體？！」',
      },
      {
        role: 'leia',
        mood: 'shy',
        text:
          '麻繩一圈圈勒緊她的雙臂與胸甲，剛歷經苦戰的她無力掙脫，只能狼狽地跪坐在鐵門光影下，雙頰因極度屈辱燒得通紅、咬緊銀牙仰頭怒瞪著你：' +
          '「唔……下作卑劣的賤種……！你給我記住了，只要這條繩子鬆開半分，我一定親手挑斷你的手筋、把你碎屍萬段……！」',
      },
      {
        role: 'narrator',
        mood: 'shy',
        text: '你將女百夫長蕾婭五花大綁帶入隊伍隨行（俘虜狀態・不可參戰；戰敗被俘 CG 已收錄至冒險日誌）。',
      },
    ],
  },
  release: {
    playerLine: '「把武器收起來。我們只想活著離開灰石堡，不想平白添一條人命——妳走吧。」',
    beats: [
      {
        role: 'leia',
        mood: 'surprised',
        text: '「……什麼？」蕾婭明顯愣了一瞬，紫眸裡掠過難以置信的光，「你這種連草芥都不如的逃奴，打贏了本官居然不趁機洩憤、也不拿我當人質……就這麼放我走？」',
      },
      {
        role: 'leia',
        mood: 'smile',
        text:
          '她沉默片刻，望向頭頂仍在簌簌落灰的石拱，隨即冷哼一聲扶著石牆起身，將地牢出口的鐵門讓了出來，嘴角仍帶著幾分死不服軟的倨傲：' +
          '「哼……別以為施捨這點廉價的仁慈，我就會對逃奴感恩戴德。前面就是通往河谷鎮山外的幽暗洞窟，趁我還沒改主意前滾吧——下一次再見，我會連本帶利討回來。」',
      },
      {
        role: 'narrator',
        mood: 'neutral',
        text: '你放過了戰敗的蕾婭，她讓開了通往幽暗洞窟的逃生暗門（她暗中記下了這份人情，親密度上升）。',
      },
    ],
  },
}

/** 從世界書載入蕾婭專屬設定（條目 #65） */
export function leiaWorldbookLore(): string {
  const entries = (worldbookJson as unknown as { entries?: Record<string, { content?: string }> }).entries
  const raw = entries?.['65']?.content?.trim()
  if (raw) return raw
  return (
    '蕾婭（Leia）：二十出頭的灰石堡女百夫長，金色長捲髮、紫眸，身披深紅金紋斗篷與獅紋銀甲，' +
    '出身軍旅世家，性格高傲倔強、重紀律與榮譽，外冷內剛。方才在地牢出口率領四名士兵攔截越獄主角，已被擊倒制伏。'
  )
}

const MOOD_TAG_RE = /^\s*\[mood\s*:\s*(neutral|smile|angry|surprised|shy|combat)\s*\]\s*/i
const THINK_BLOCK_RE = /<(think[\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const OPEN_THINK_RE = /<(think[\w-]*)\b[^>]*>[\s\S]*$/i

function stripThinkBlocks(raw: string): string {
  return raw.replace(THINK_BLOCK_RE, '').replace(OPEN_THINK_RE, '')
}

/** 從 AI 回覆開頭解析 [mood:xxx] 表情標記並回傳純淨台詞 */
export function parseLeiaMoodReply(raw: string, fallback: LeiaMood = 'angry'): { mood: LeiaMood; text: string } {
  const cleanedRaw = stripThinkBlocks(raw).trim().replace(/^蕾[婭娅][：:]\s*/, '')
  const m = MOOD_TAG_RE.exec(cleanedRaw)
  if (m) {
    const mood = m[1]!.toLowerCase() as LeiaMood
    const text = cleanedRaw.slice(m[0].length).trim().replace(/^蕾[婭娅][：:]\s*/, '')
    return { mood, text }
  }
  // 若模型未按格式附帶標籤，依語意關鍵字自動推斷最適合的差分表情
  const text = cleanedRaw
  if (/驚|什麼|怎麼可能|居然|竟然|愣/.test(text)) return { mood: 'surprised', text }
  if (/臉紅|羞|混蛋|別碰|住手|無恥|可惡.*臉/.test(text)) return { mood: 'shy', text }
  if (/笑|有意思|算你|好吧|謝|佩服/.test(text)) return { mood: 'smile', text }
  if (/拔劍|試試|來戰|休想|殺/.test(text)) return { mood: 'combat', text }
  if (/哼|滾|閉嘴|放肆|可惡|逃奴|怒/.test(text)) return { mood: 'angry', text }
  return { mood: fallback, text }
}

export function buildLeiaDefeatPrompt(
  playerName: string,
  history: readonly LeiaChatTurn[],
  playerMessage: string,
  decision: LeiaDecision | null,
  language: 'zh-Hant' | 'zh-Hans' = 'zh-Hant',
  contextBundle?: GalgameContextBundle,
): Prompt {
  const langRule = language === 'zh-Hans'
    ? '请全程使用简体中文回复。'
    : '請全程使用繁體中文回覆。'
  const lore = leiaWorldbookLore()
  const stateLine =
    decision === 'abduct'
      ? '目前狀態：你已被主角用麻繩五花大綁制伏在地牢出口，成為對方的隨隊俘虜，正羞憤而倔強地回應。'
      : decision === 'release'
        ? '目前狀態：主角剛剛選擇放你一馬、不再為難你，你雖然嘴硬高傲，但內心對對方多了一絲複雜的認可與戒備。'
        : decision === 'recruit'
          ? '目前狀態：主角剛剛用極具說服力的誠意與遠見打動了你，你已決定放下灰石堡舊令，自願以同伴身分加入主角隊伍並肩逃生。語氣仍帶一點軍官的傲嬌與矜持，但已真正認可對方。'
          : '目前狀態：你剛在地牢出口被主角擊倒制伏，武器已被打落，主角還未決定要「說服你加入隊伍」、「綁架你」還是「放你走」，正開口和你交談或審問。'

  const system = [
    '你正在奇幻 RPG《埃隆迪亞大陸》的 Galgame 風格劇情過場中扮演女百夫長【蕾婭（Leia）】。',
    '以下是關於蕾婭的官方世界書（必須嚴格遵守，不可違背或出戲）：',
    '<worldbook>',
    lore,
    '</worldbook>',
    '',
    '【當前場景與演出規則】',
    '1. 場景：灰石堡地下地牢最深處的逃生鐵門前。上方灰石堡剛遭黑翼災龍・沃爾卡斯焚毀，霍克隊長戰死，地牢裡火把搖曳、石拱簌簌落灰。',
    `2. ${stateLine}`,
    '3. 表情標記（極重要）：回覆的最開頭必須先輸出一枚表情標籤，從以下六個裡選一個最符合當下情緒的：',
    '   [mood:angry]（憤怒斥責）／[mood:surprised]（震驚意外）／[mood:shy]（羞憤臉紅、被調戲或被綁縛）／[mood:smile]（淡笑、動容或讚許）／[mood:combat]（強撐威嚴、戒備挑釁）／[mood:neutral]（冷靜沉思）',
    '   範例：[mood:surprised]「你說什麼……霍克隊長真的已經陣亡了？」',
    '4. 語氣：高傲、倔強、軍人做派，帶一點外冷內剛的反差感。用第一人稱扮演，可穿插簡短神態動作描寫；嚴禁輸出系統提示、數值面板或跳戲說明。',
    `5. 篇幅：約 70～160 字，自然接住主角的問題或行動，節奏有 Galgame 對話感。`,
    `6. ${langRule}`,
    ...(contextBundle?.systemAddendum ? ['', contextBundle.systemAddendum] : []),
  ].join('\n')

  const transcript = history
    .map((m) => (m.role === 'leia' ? `蕾婭：${m.text}` : m.role === 'narrator' ? `（旁白：${m.text}）` : `${playerName || '主角'}：${m.text}`))
    .join('\n')

  const user = [
    ...(contextBundle?.userContextBlock ? [contextBundle.userContextBlock, ''] : []),
    '【目前地牢出口的對話紀錄】',
    transcript || `蕾婭：${LEIA_DEFEAT_OPENING.text}`,
    '',
    `【${playerName || '主角'}剛剛對你說／做了】`,
    playerMessage.trim(),
    '',
    '請先輸出 [mood:...] 標籤，緊接著直接以蕾婭的口吻回覆（不要印出「蕾婭：」前綴）：',
    ...(contextBundle?.userEndAddendum ? ['', contextBundle.userEndAddendum] : []),
  ].join('\n')

  return { system, user }
}

export function buildLeiaFallbackReply(playerMessage: string, decision: LeiaDecision | null): { mood: LeiaMood; text: string } {
  const msg = playerMessage.trim()
  if (/龍|龙|黑翼|霍克|灰石堡/.test(msg)) {
    return {
      mood: 'surprised',
      text: '「……那頭黑翼災龍來得太突然，連霍克隊長都在點將台上瞬間化為焦炭。」蕾婭咬住下唇，紫眸裡閃過一絲痛色，隨即又硬生生壓下去，「即便堡壘陷落，守住地牢出口仍是軍令——只是沒想到會敗在你們這兩個逃奴手裡。」',
    }
  }
  if (/名|誰|谁|出身|為什麼|为何|死守/.test(msg)) {
    return {
      mood: 'neutral',
      text: '「灰石堡百夫長，蕾婭。」她挺直了肩背，即便身處劣勢仍不失軍官的矜持，「軍人只認軍令與職責。這扇門後面連著通往河谷鎮山外的天然洞窟，我奉命守住最後一道關卡，僅此而已。」',
    }
  }
  if (/漂亮|美|喜歡|喜欢|乖|聽話|听话|綁|绑|親|亲|摸/.test(msg)) {
    return {
      mood: 'shy',
      text: '「住、住口！輕浮的混蛋，少用那種眼神打量本官！」蕾婭的耳尖瞬間染上一抹緋紅，紫眸又羞又怒地瞪著你，「別以為贏了一仗就能為所欲為……！」',
    }
  }
  if (decision === 'abduct') {
    return {
      mood: 'angry',
      text: '「唔……這麻繩勒得真緊……你到底想把我帶去哪裡？」蕾婭試著掙了掙反綁的雙腕，抬眼冷冷盯著你，「別指望我會乖乖聽命，逃奴。」',
    }
  }
  if (decision === 'release') {
    return {
      mood: 'smile',
      text: '「該說的話我都說完了，暗門就在我身後。」蕾婭抱起雙臂移開半步，語氣比方才緩和了幾分，「河谷鎮那邊可沒那麼太平，活著走出洞窟再說吧。」',
    }
  }
  if (decision === 'recruit') {
    return {
      mood: 'smile',
      text: '「既然答應與你並肩同行，我自然會履行軍人的諾言。」蕾婭將長劍重新佩回腰間，紫眸裡多了一分罕見的信任，「前面的洞窟裡有不少哥布林，跟緊我，別拖後腿。」',
    }
  }
  return {
    mood: 'combat',
    text: `「${msg.slice(0, 18)}${msg.length > 18 ? '……' : ''}？」蕾婭眉頭緊鎖，即便失去武器仍冷聲回道，「少跟我繞彎子。要拉攏、要抓要放痛快給個決定，別浪費時間——上面的黑龍隨時可能把整座地牢震塌！」`,
  }
}

const VALID_MOODS = new Set<string>(ALL_LEIA_MOODS)
function safeMood(v: unknown, fallback: LeiaMood): LeiaMood {
  return typeof v === 'string' && VALID_MOODS.has(v.toLowerCase()) ? (v.toLowerCase() as LeiaMood) : fallback
}

/** 離線／備援的說服難度評估：依玩家寫出的說服切入點是否擊中蕾婭痛點來調整 DC 18（-5 ～ +4） */
export function evaluateLeiaPersuasionFallback(approach: string): LeiaPersuasionEval {
  const txt = approach.trim()
  let delta = 0
  const hits: string[] = []
  const penalties: string[] = []

  if (!txt) {
    return {
      baseDc: RECRUIT_LEIA_BASE_DC,
      dcDelta: 0,
      dc: RECRUIT_LEIA_BASE_DC,
      rationale: '未補充具體說服方式，依標準高傲軍官難度（DC 18）直接進行魅力檢定。',
      successMood: 'smile',
      successReply:
        '「……哼，憑你這副毫不退縮的眼神，倒確實不像普通逃奴。」蕾婭沉默許久，終究撿起長劍收入鞘中，向你伸出一隻覆甲的手，「灰石堡已成焦土，死守空門毫無意義。我暫且與你同行——但若你敢行不義之事，這把劍第一個指向你。」',
      failMood: 'angry',
      failReply:
        '「少說空話！」蕾婭冷笑著偏開頭，紫眸裡滿是倔強與不屑，「想讓灰石堡百夫長向剛打倒自己的逃奴低頭入夥？未免把本官看得太輕了！」',
      source: 'fallback',
    }
  }

  if (/黑龍|黑龙|災龍|灾龙|龍焰|龙焰|毀|毁|陷落|焦土|霍克/.test(txt)) {
    delta -= 2
    hits.push('點出灰石堡遭黑龍毀滅與霍克陣亡的現實')
  }
  if (/領主|领主|貴族|贵族|棄城|弃城|賣命|卖命|逃跑/.test(txt)) {
    delta -= 2
    hits.push('戳破領主棄城不顧守軍的荒謬')
  }
  if (/活下去|逃生|出路|合作|並肩|并肩|同伴|夥伴|伙伴|河谷/.test(txt)) {
    delta -= 1
    hits.push('提出務實求生與平等合作')
  }
  if (/真相|查明|復仇|复仇|守護|守护|榮譽|荣誉|騎士|骑士|骨氣|骨气|劍術|剑术|敬重|尊重/.test(txt)) {
    delta -= 2
    hits.push('正中她珍視騎士榮譽與查明真相的信念')
  }
  if (/威脅|威胁|不從就殺|不从就杀|奴隸|奴隶|跪下|屈服|玩弄|脫|脱|強暴|强暴/.test(txt)) {
    delta += 4
    penalties.push('帶有羞辱或粗暴威脅，激起她強烈反感')
  } else if (/錢|钱|金幣|金币|賄賂|贿赂/.test(txt)) {
    delta += 2
    penalties.push('純用金錢收買令重榮譽的軍官反感')
  }

  const dcDelta = Math.max(-6, Math.min(6, delta))
  const dc = Math.max(8, Math.min(25, RECRUIT_LEIA_BASE_DC + dcDelta))
  const rationale =
    penalties.length
      ? `${penalties.join('、')}（難度 ${dcDelta > 0 ? `+${dcDelta}` : dcDelta} → DC ${dc}）`
      : hits.length
        ? `${hits.join('，')}（難度 ${dcDelta} → DC ${dc}）`
        : `說服言辭中規中矩，維持標準難度 DC ${dc}`

  return {
    baseDc: RECRUIT_LEIA_BASE_DC,
    dcDelta,
    dc,
    rationale,
    successMood: 'smile',
    successReply:
      '蕾婭聽完你的話明顯怔住，原本凌厲的紫眸慢慢褪去敵意，望向仍在落灰的地牢穹頂輕嘆一口氣：「……你說得沒錯。灰石堡已經沒了，死守一道空門救不回任何人。」她撐著膝蓋站起，收劍入鞘鄭重望向你，「好——我答應加入你們。往後的路，算我百夫長蕾婭一份！」',
    failMood: 'combat',
    failReply:
      '蕾婭冷哼一聲，眼中戒意不減反增：「別把軍人的尊嚴說得那麼輕巧！縱使灰石堡塌了，我也不會憑你三言兩語就跟逃奴同流合污——要綁要放，給個痛快！」',
    source: 'fallback',
  }
}

export function parseLeiaPersuasionJson(raw: string, approach: string): LeiaPersuasionEval {
  const fb = evaluateLeiaPersuasionFallback(approach)
  const stripped = stripThinkBlocks(raw)
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(stripped)
  const candidate = fenced ? fenced[1]! : stripped
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end <= start) return fb
  try {
    const slice = candidate.slice(start, end + 1)
    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(slice) as Record<string, unknown>
    } catch {
      obj = JSON.parse(slice.replace(/,(\s*[}\]])/g, '$1')) as Record<string, unknown>
    }
    const rawDelta = Number(obj.dcDelta)
    const dcDelta = Number.isFinite(rawDelta) ? Math.max(-6, Math.min(6, Math.round(rawDelta))) : fb.dcDelta
    const dc = Math.max(8, Math.min(25, RECRUIT_LEIA_BASE_DC + dcDelta))
    const rationale = typeof obj.rationale === 'string' && obj.rationale.trim() ? obj.rationale.trim() : fb.rationale
    const successReply = typeof obj.successReply === 'string' && obj.successReply.trim() ? obj.successReply.trim() : fb.successReply
    const failReply = typeof obj.failReply === 'string' && obj.failReply.trim() ? obj.failReply.trim() : fb.failReply
    return {
      baseDc: RECRUIT_LEIA_BASE_DC,
      dcDelta,
      dc,
      rationale,
      successMood: safeMood(obj.successMood, 'smile'),
      successReply,
      failMood: safeMood(obj.failMood, 'angry'),
      failReply,
      source: 'ai',
    }
  } catch {
    return fb
  }
}

export function buildLeiaPersuasionJudgePrompt(
  playerName: string,
  history: readonly LeiaChatTurn[],
  approach: string,
  language: 'zh-Hant' | 'zh-Hans' = 'zh-Hant',
): Prompt {
  const langRule = language === 'zh-Hans' ? '所有中文内容请使用简体中文。' : '所有中文內容請使用繁體中文。'
  const lore = leiaWorldbookLore()
  const transcript = history
    .slice(-8)
    .map((m) => (m.role === 'leia' ? `蕾婭：${m.text}` : m.role === 'player' ? `${playerName}：${m.text}` : `（${m.text}）`))
    .join('\n')

  const system = [
    '你是奇幻 RPG《埃隆迪亞大陸》的規則裁判兼劇情編劇。',
    '目前場景：主角剛在灰石堡地下地牢出口擊敗女百夫長【蕾婭（Leia）】，現在主角嘗試在 Galgame 過場中「說服蕾婭直接加入隊伍」（基礎魅力檢定 DC 為 18）。',
    '以下是蕾婭的世界書設定（#65）：',
    '<worldbook>',
    lore,
    '</worldbook>',
    '',
    '【DC 調整裁判規則（基礎 DC 18）】',
    '- dcDelta 範圍必須在 -6 到 +6 之間的整數：',
    '  * 極具說服力、直擊痛點（指出黑龍已毀灰石堡／霍克戰死／死守空門無意義／尊重她的騎士榮譽／邀她活下去查明真相或為部下復仇）：dcDelta = -4 ～ -6（最終 DC 12～14）',
    '  * 誠懇合理、有務實合作方案：dcDelta = -2 ～ -3（最終 DC 15～16）',
    '  * 普通泛泛之談：dcDelta = 0 ～ -1（最終 DC 17～18）',
    '  * 空洞敷衍、傲慢輕挑或用錢收買：dcDelta = +1 ～ +3（最終 DC 19～21）',
    '  * 粗暴威脅、羞辱尊嚴、提奴役或輕薄舉動：dcDelta = +4 ～ +6（最終 DC 22～24）',
    '',
    '【嚴格輸出格式】只輸出一組合法 JSON，不要附帶多餘文字或 Markdown 解說：',
    '{',
    '  "dcDelta": -3,',
    '  "rationale": "一句簡短明確的裁判理由（20~55字）",',
    '  "successMood": "smile",',
    '  "successReply": "檢定成功時蕾婭被打動並答應加入隊伍的第一人稱台詞（70~140字，符合高傲外冷內剛人設）",',
    '  "failMood": "angry",',
    '  "failReply": "檢定失敗時蕾婭冷然拒絕入隊的第一人稱台詞（60~120字，保留要綁要放的對峙張力）"',
    '}',
    '合法 mood 值僅限：neutral, smile, angry, surprised, shy, combat。',
    langRule,
  ].join('\n')

  const user = [
    '【近期對話背景】',
    transcript || `蕾婭：${LEIA_DEFEAT_OPENING.text}`,
    '',
    `【${playerName || '主角'}本次用來「說服蕾婭加入隊伍」的方式與台詞】`,
    approach.trim(),
    '',
    '請輸出 JSON 裁判結果與成敗台詞：',
  ].join('\n')

  return { system, user }
}

/** 根據玩家寫出的說服方式，呼叫 AI（未配置則自動走精準規則備援）計算 DC 調整值與成敗台詞 */
export async function evaluateLeiaPersuasion(opts: {
  playerName: string
  history: readonly LeiaChatTurn[]
  approach: string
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
}): Promise<LeiaPersuasionEval & { note?: string }> {
  const approach = opts.approach.trim()
  if (!approach || !opts.ai?.ready) {
    return evaluateLeiaPersuasionFallback(approach)
  }
  const basePrompt = buildLeiaPersuasionJudgePrompt(opts.playerName, opts.history, approach, opts.language ?? 'zh-Hant')
  const prompt: Prompt = {
    system: opts.contextBundle?.systemAddendum ? `${basePrompt.system}\n\n${opts.contextBundle.systemAddendum}` : basePrompt.system,
    user: [
      ...(opts.contextBundle?.userContextBlock ? [opts.contextBundle.userContextBlock] : []),
      basePrompt.user,
      ...(opts.contextBundle?.userEndAddendum ? [opts.contextBundle.userEndAddendum] : []),
    ].join('\n\n'),
  }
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

  let acc = ''
  try {
    const { streamNarration } = await import('@/narrator/providers')
    for await (const delta of streamNarration(opts.ai.provider, opts.ai.config, prompt, ctrl.signal, opts.ai.onUsage)) {
      acc += delta
    }
    return parseLeiaPersuasionJson(acc, approach)
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err
    const reason = timedOut
      ? `連線逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`
      : err instanceof Error ? err.message : String(err)
    return { ...evaluateLeiaPersuasionFallback(approach), note: `AI 評估暫時失敗（${reason.slice(0, 60)}），改用規則判定` }
  } finally {
    clearTimeout(timer)
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort)
  }
}

export interface AskLeiaOptions {
  playerName: string
  history: readonly LeiaChatTurn[]
  message: string
  decision: LeiaDecision | null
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
  onChunk?: (mood: LeiaMood, accText: string) => void
  /** 串流進度：給「太久沒有任何回應」的診斷彈窗用（首字時間、已收字數、思考字數） */
  onProgress?: (p: LeiaAiProgress) => void
}

export interface LeiaAiProgress {
  stageLabel: string
  receivedChars: number
  thinkingChars: number
  firstTokenMs: number | null
  elapsedMs: number
}

export async function askLeiaAfterDefeat(opts: AskLeiaOptions): Promise<{
  mood: LeiaMood
  text: string
  source: 'ai' | 'fallback'
  note?: string
  updates?: { id: string; to_player: string }[]
  intimate?: string
}> {
  const defaultMood: LeiaMood = opts.decision === 'release' ? 'neutral' : 'angry'
  if (!opts.ai?.ready) {
    const fb = buildLeiaFallbackReply(opts.message, opts.decision)
    opts.onChunk?.(fb.mood, fb.text)
    return {
      ...fb,
      source: 'fallback',
      note: '尚未設定 AI 敘事模型，已由蕾婭劇本備援接話（可在設定頁填入 API Key 啟用即時 AI 對話）',
    }
  }

  const prompt = buildLeiaDefeatPrompt(opts.playerName, opts.history, opts.message, opts.decision, opts.language ?? 'zh-Hant', opts.contextBundle)
  const startedAt = Date.now()
  let firstTokenMs: number | null = null
  let acc = ''
  let streamThinkingChars = 0
  let timedOut = false
  const timeoutMs = Math.max(10_000, opts.timeoutMs ?? 65_000)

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

  const reportProgress = () => {
    if (!opts.onProgress) return
    const plain = stripThinkingTags(acc)
    opts.onProgress({
      stageLabel: '蕾婭的台詞生成',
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
        reportProgress()
      },
    )) {
      acc += delta
      if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt
      reportProgress()
      const visible = visibleNarration(stripThinkingTags(acc)).trimStart()
      if (!visible) continue
      // 若開頭的 [mood:...] 還沒收完整，暫緩輸出前綴避免閃現標記文字
      if (visible.startsWith('[') && !visible.includes(']') && visible.length < 24) continue
      const parsed = parseLeiaMoodReply(visible, defaultMood)
      opts.onChunk?.(parsed.mood, parsed.text)
    }
    const meta = extractGalgameReturnMeta(acc)
    const parsed = parseLeiaMoodReply(meta.text, defaultMood)
    if (!parsed.text) {
      const fb = buildLeiaFallbackReply(opts.message, opts.decision)
      opts.onChunk?.(fb.mood, fb.text)
      return { ...fb, source: 'fallback', note: 'AI 未回傳文字，已切換備援台詞' }
    }
    return {
      ...parsed,
      source: 'ai',
      ...(meta.updates.length ? { updates: meta.updates } : {}),
      ...(meta.intimate ? { intimate: meta.intimate } : {}),
    }
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err
    const fb = buildLeiaFallbackReply(opts.message, opts.decision)
    opts.onChunk?.(fb.mood, fb.text)
    const reason = timedOut
      ? `連線逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`
      : err instanceof Error ? err.message : String(err)
    return {
      ...fb,
      source: 'fallback',
      note: `AI 連線暫時失敗（${reason.slice(0, 60)}），已切換備援台詞`,
    }
  } finally {
    clearTimeout(timer)
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort)
  }
}

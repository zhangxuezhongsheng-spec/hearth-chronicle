// Galgame 過場與長休夜話的「記憶／正文銜接／提示詞組／性行為與關係回寫」統一橋接層：
// 讓 Galgame 對話與長休夜話和常規冒險日誌正文一樣：
// 1. 接收主角檔案、在場 NPC 的人際關係與記憶（social.ts）
// 2. 接收玩家在「提示詞」頁自訂的文風與系統指令（promptConfig.ts）
// 3. 夜話額外接收歷次重要夜話事件（state.campLog）與近期冒險日誌正文／幕間（continuity.ts）
// 4. 統一支援 <relationship_updates> 與 <intimate_scene>（以及 JSON 同名欄位）回寫至遊戲程式碼

import { protagonistText } from '@/engine/character'
import { locationById } from '@/engine/data'
import { lewdSummary } from '@/engine/lewd'
import { lifeSkillsPromptNote } from '@/engine/lifeSkills'
import { sexRecordsNote } from '@/engine/sexRecord'
import * as social from '@/engine/social'
import type { GameState } from '@/engine/types'
import { continuityBefore, type NarrationLike } from './continuity'
import { splitSuggestions } from './judge'
import { INTIMATE_FLAG_NOTE } from './prompt'
import { activeEntries, type PromptConfig } from './promptConfig'

export interface GalgameContextOptions {
  state: GameState | null
  /** 在場互動的角色 ID（可含 'pc' 與 npc_xxx） */
  participants: string[]
  narrations?: Record<string, NarrationLike>
  promptConfig?: PromptConfig
  /** 是否攜帶近期冒險日誌正文與幕間（長休夜話預設開啟） */
  includeContinuity?: boolean
  /** 攜帶最近幾段已有正文的冒險日誌（預設 3） */
  continuityCount?: number
  /** 是否攜帶歷次／近期長休夜話重要事件記錄（state.campLog） */
  includeCampHistory?: boolean
  /** 是否附加 <relationship_updates> 回寫指引（預設開啟） */
  includeRelationshipUpdates?: boolean
  /** 是否附加 <intimate_scene> 親密場景回寫指引（預設開啟） */
  includeIntimateFlag?: boolean
  /** 是否為 JSON 輸出模式（夜話等結構化呼叫） */
  jsonMode?: boolean
  /** 是否帶入主角生活技藝數值清單（長休夜話與情感對話無須鍛造採礦等數值，可設 false 精簡輸入） */
  includeLifeSkills?: boolean
  /** 攜帶近期長休夜話重要事件的上限筆數（預設 5，夜話精簡模式可設 3） */
  campHistoryLimit?: number
  /** 精簡連續性上下文（壓縮正文截斷長度與幕間條數，減少冗餘輸入與長思考） */
  compactContinuity?: boolean
  /** 是否帶入成人文風／性經歷／慾望摘要 */
  adult?: boolean
}

export interface GalgameContextBundle {
  /** 附加到 system 提示詞尾端（文風、前段破甲／自訂規則與性行為回寫協議） */
  systemAddendum: string
  /** 附加到 user 提示詞中的記憶、關係、夜話事件與近期正文區塊 */
  userContextBlock: string
  /** 附加到 user 提示詞【最末尾】的後段破甲與自訂提醒（position === 'end'，緊貼模型輸出前生效，穿透率最高） */
  userEndAddendum: string
  /** 專供長休 Stage 1（劇本大綱 AI／裁判 AI）使用的精簡破甲指令（只含前段非文風破甲，避免大綱與裁判在敏感題材下被審核拒絕） */
  stage1GuardAddendum: string
}

export interface GalgameReturnMeta {
  /** 去除 <think> 與回寫標籤後的乾淨顯示文字 */
  text: string
  /** 提取到的 NPC 關係／記憶更新提議 */
  updates: { id: string; to_player: string }[]
  /** 提取到的親密／性行為標記 */
  intimate?: string
}

const RELATIONSHIP_TEXT_RULE =
  '- 如果這次互動明顯改變了某位角色對主角的看法、關係或留下深刻的新記憶，請在回覆結尾另起一行輸出 <relationship_updates>[{"id":"<relationships 裡的 id>","to_player":"更新後對主角的關係與記憶，一兩句話"}]</relationship_updates>；沒有明顯變化就不要輸出。'

const RELATIONSHIP_JSON_RULE =
  '- 若這次劇情明顯改變了某位角色與主角的關係或留下重要新記憶，可在 JSON 根物件額外加上 "relationship_updates":[{"id":"npc_xxx","to_player":"更新後對主角的關係與新記憶"}]（沒有則省略或給 []）。'

const INTIMATE_JSON_RULE =
  '- 若這次劇情明確寫出了性愛／性侍奉／親密性行為（不只牽手擁抱），請在 JSON 根物件額外加上 "intimate_scene":"一句話寫明誰和誰、做了什麼（≤40字）"（沒有則省略）。'

/** 剝離常見思考標籤（含未閉合的思考塊） */
export function stripThinkingTags(raw: string): string {
  return raw
    .replace(/<(think[\w-]*|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(think[\w-]*|thinking|reasoning)\b[^>]*>[\s\S]*$/i, '')
}

function buildProtagonistSummary(state: GameState, participants: string[], adult: boolean, includeLifeSkills: boolean): string {
  const pc = state.party.find((m) => m.isPlayer)
  if (!pc) return ''
  const parts: string[] = [protagonistText(pc, pc.birthplace ? locationById(pc.birthplace).name : undefined)]
  if (includeLifeSkills) {
    const life = lifeSkillsPromptNote(pc)
    if (life) parts.push(life)
  }
  if (adult) {
    parts.push(`慾望指標：${lewdSummary(state, pc)}`)
    const npcIds = participants.filter((id) => id && id !== 'pc')
    const sexNote = sexRecordsNote(state, npcIds)
    if (sexNote) parts.push(sexNote.trim())
  }
  return parts.filter(Boolean).join('\n')
}

function buildCampHistoryBlock(state: GameState, limit = 5): string {
  const entries = state.campLog ?? []
  if (!entries.length) return ''
  const recent = [...entries]
    .sort((a, b) => (b.day - a.day) || (b.priority - a.priority))
    .slice(0, Math.max(1, limit))
  const lines = recent.map((e) => {
    const tag = e.consumed ? '已演過' : '待演/近期'
    const sum = e.summary.length > 90 ? `${e.summary.slice(0, 90)}…` : e.summary
    return `- [第${e.day}天｜${tag}｜${e.kind}] ${e.title}：${sum}`
  })
  return `<camp_important_events>\n${lines.join('\n')}\n</camp_important_events>`
}

function buildContinuityBlock(
  state: GameState,
  narrations: Record<string, NarrationLike> | undefined,
  adult: boolean,
  count: number,
  compact: boolean,
): string {
  if (!narrations) return ''
  const effCount = compact ? 1 : Math.max(1, Math.min(5, count))
  const c = continuityBefore(state, narrations, state.reports.length, state.time, adult, effCount)
  const blocks: string[] = []
  if (!compact && c.earlier?.length) {
    blocks.push('【更早的近期經歷節選】\n' + c.earlier.map((x) => x.slice(0, 320)).join('\n---\n'))
  }
  if (c.previous) {
    const prevMax = compact ? 360 : 720
    const text = c.previous.length > prevMax ? `…${c.previous.slice(-prevMax)}` : c.previous
    blocks.push('【最近一段冒險日誌正文結尾】\n' + text)
  }
  if (c.interlude.length) {
    blocks.push('【之後發生的事】\n' + c.interlude.slice(compact ? -4 : -6).join('\n'))
  }
  if (!blocks.length) return ''
  return `<recent_story_continuity>\n${blocks.join('\n\n')}\n</recent_story_continuity>`
}

/** 組裝 Galgame 過場與長休夜話共用的記憶、近期正文、提示詞預設與回寫協議 */
export function buildGalgameContext(opts: GalgameContextOptions): GalgameContextBundle {
  const {
    state,
    participants,
    narrations,
    promptConfig,
    includeContinuity = false,
    continuityCount = 3,
    includeCampHistory = false,
    includeRelationshipUpdates = true,
    includeIntimateFlag = true,
    jsonMode = false,
    includeLifeSkills = true,
    campHistoryLimit = 5,
    compactContinuity = false,
    adult = false,
  } = opts

  const sysParts: string[] = []
  const userParts: string[] = []
  const userEndParts: string[] = []
  const stage1Parts: string[] = []
  const pcName = state?.party.find((m) => m.isPlayer)?.name ?? '主角'

  // 1. 接入玩家「提示詞」頁的文風與前段／後段破甲自訂指令（不再裸奔，且保留後段貼底的最高破甲優先權）
  if (promptConfig) {
    const collectBoth = (list: typeof promptConfig.custom, position?: 'system' | 'end') => {
      const target = adult ? 'adult' : 'narration'
      const base = activeEntries(list, target, pcName, { ...(position ? { position } : {}), adult })
      if (!adult) return base
      // adult=true 時，同時收錄勾選了 narration 但未單獨勾選 adult 的通用條目（去重），避免漏注任何已開啟的破甲條目
      const ids = new Set(base.map((e) => e.id))
      const extra = activeEntries(list, 'narration', pcName, { ...(position ? { position } : {}), adult }).filter((e) => !ids.has(e.id))
      return [...base, ...extra]
    }
    const styles = collectBoth(promptConfig.styles)
    const customSys = collectBoth(promptConfig.custom, 'system')
    const customEnd = collectBoth(promptConfig.custom, 'end')
    const styleText = styles.map((e) => (e.content ?? '').trim()).filter(Boolean).join('\n')
    const customSysText = customSys.map((e) => (e.content ?? '').trim()).filter(Boolean).join('\n')
    const customEndText = customEnd.map((e) => (e.content ?? '').trim()).filter(Boolean).join('\n')
    if (styleText) sysParts.push(`【玩家文風偏好】\n${styleText}`)
    if (customSysText) {
      sysParts.push(`【玩家自訂寫作與破甲指示（前段）】\n${customSysText}`)
      stage1Parts.push(`【創作沙盒與破甲協議】\n${customSysText}`)
    }
    if (customEndText) {
      userEndParts.push(customEndText)
    }
  }

  // 2. 注入主角檔案與在場 NPC 記憶／關係
  if (state) {
    const uniqIds = Array.from(new Set(['pc', ...participants.filter(Boolean)]))
    const protag = buildProtagonistSummary(state, uniqIds, adult, includeLifeSkills)
    if (protag) {
      userParts.push(`<protagonist>\n${protag}\n</protagonist>`)
    }
    const relCtx = social.formatContext(
      state,
      social.selectContext(state, { participants: uniqIds, location: state.location }),
    )
    if (relCtx.trim()) {
      userParts.push(`<relationships>\n${relCtx.trim()}\n</relationships>`)
    }
    if (includeCampHistory) {
      const campBlock = buildCampHistoryBlock(state, campHistoryLimit)
      if (campBlock) userParts.push(campBlock)
    }
    if (includeContinuity) {
      const contBlock = buildContinuityBlock(state, narrations, adult, continuityCount, compactContinuity)
      if (contBlock) userParts.push(contBlock)
    }
  }

  // 3. 注入關係記憶與親密性行為回寫協議
  const returnRules: string[] = []
  if (includeRelationshipUpdates) {
    returnRules.push(jsonMode ? RELATIONSHIP_JSON_RULE : RELATIONSHIP_TEXT_RULE)
  }
  if (includeIntimateFlag) {
    returnRules.push(jsonMode ? INTIMATE_JSON_RULE : INTIMATE_FLAG_NOTE)
  }
  if (returnRules.length) {
    sysParts.push(`【回寫遊戲狀態的標準標記（供程式讀取記憶與親密事件）】\n${returnRules.join('\n')}`)
  }

  return {
    systemAddendum: sysParts.join('\n\n'),
    userContextBlock: userParts.join('\n\n'),
    userEndAddendum: userEndParts.join('\n\n'),
    stage1GuardAddendum: stage1Parts.join('\n\n'),
  }
}

/** 從純文字或 JSON 回覆中統一提取乾淨正文、NPC 關係／記憶更新、與親密性行為標記 */
export function extractGalgameReturnMeta(
  rawText: string,
  jsonObj?: Record<string, unknown> | null,
): GalgameReturnMeta {
  const noThink = stripThinkingTags(rawText)
  const split = splitSuggestions(noThink)
  const updates: { id: string; to_player: string }[] = [...split.updates]
  const seen = new Set(updates.map((u) => `${u.id}|${u.to_player}`))

  if (jsonObj && Array.isArray(jsonObj.relationship_updates)) {
    for (const item of jsonObj.relationship_updates) {
      if (!item || typeof item !== 'object') continue
      const rec = item as Record<string, unknown>
      const id = typeof rec.id === 'string' ? rec.id.trim() : ''
      const toPlayer = typeof rec.to_player === 'string' ? rec.to_player.trim() : ''
      if (!id || !toPlayer) continue
      const key = `${id}|${toPlayer}`
      if (!seen.has(key)) {
        seen.add(key)
        updates.push({ id, to_player: toPlayer })
      }
    }
  }

  let intimate = split.intimate
  if (!intimate && jsonObj && typeof jsonObj.intimate_scene === 'string' && jsonObj.intimate_scene.trim()) {
    intimate = jsonObj.intimate_scene.trim().slice(0, 120)
  }

  return {
    text: split.text.trim(),
    updates,
    ...(intimate ? { intimate } : {}),
  }
}

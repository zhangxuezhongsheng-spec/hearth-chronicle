// 正文完成後的 AI 戀人關係判定器：
// 當事件／特殊任務／互動正文出現表白、告白、定情等戀愛轉折信號時，
// 將剛寫出的正文與尚未成為戀人的候選角色送交 AI 判斷是否已正式表白並成為戀人（只回傳極簡 JSON）。

import { npcRecord } from '@/engine/npcs'
import { extractJson } from './judge'
import type { GameState, Report } from '@/engine/types'
import type { Prompt } from './prompt'

const NARRATIVE_CLIP = 5000

function clipNarrative(text: string): string {
  const t = text.trim()
  if (t.length <= NARRATIVE_CLIP) return t
  const half = NARRATIVE_CLIP / 2
  return `${t.slice(0, half)}\n……（中略）……\n${t.slice(-half)}`
}

export interface RomanceCheckMatch {
  id: string
  toPlayer?: string
  reason?: string
}

export function buildRomanceCheckPrompt(
  state: GameState,
  report: Report,
  narrativeText: string,
  candidates: readonly string[],
): Prompt {
  const pc = state.party.find((m) => m.isPlayer)
  const pcName = pc?.name ?? '主角'

  const peopleLines = candidates.map((id) => {
    const member = state.party.find((m) => m.id === id)
    const rel = state.relationships?.[id]
    const rec = npcRecord(state, id)
    const name = member?.name ?? rel?.name ?? rec?.name ?? id
    const role = member ? (member.bond === 'hired' ? '雇傭同伴' : '冒險夥伴') : '認識的角色'
    const aff = rel?.affinity ?? member?.affinity ?? 0
    const curRel = rel?.toPlayer ? `目前對主角關係：${rel.toPlayer}` : '目前對主角關係：尚非戀人'
    return `- ${name}（id: ${id}，${role}，親密度 ${aff}，${curRel}）`
  }).join('\n')

  const system = [
    '你是奇幻 RPG《埃隆迪亞大陸》的人際關係記錄裁判。',
    '請閱讀下面這段剛發生的事件報告與正文，判斷主角與候選名單中的哪幾位角色，是否在【這一段劇情中】正式表白／告白成功並確立了「戀人／情侶／伴侶」關係。只輸出純 JSON，不要寫其他文字。',
    '',
    '判定紅線（必須嚴格遵守）：',
    '1. 只有雙方在文中明確互相表白心意、答應在一起、定情、私奔相守或正式結為戀人／情侶時，才列入 lovers。',
    '2. 單純的好感上升、曖昧調笑、害羞臉紅、普通並肩作戰、單方面試探或被婉拒／延後回答，一律不算成為戀人，不要列入！',
    '3. 只可填寫候選名單中給出的精確 id，不可捏造 id。',
    '4. 針對確認成為戀人的角色，請給出一句自然貼合劇情的 to_player（必須包含「戀人」或「伴侶」，≤ 45 字）與一句簡短 reason（≤ 25 字）。',
    '5. 若這段正文沒有人正式成為戀人，請直接輸出 {"lovers":[]}。',
    '',
    '輸出 JSON 格式：{"lovers":[{"id":"npc_xxx","to_player":"彼此心意相通的戀人，……","reason":"在……中互相表白在一起"}]}',
  ].join('\n')

  const user = [
    `主角：${pcName}`,
    report.story ? `特殊任務：${report.story.title}${report.story.node ? `（${report.story.node}）` : ''}` : '',
    `<candidates>\n${peopleLines}\n</candidates>`,
    `<summary>\n${report.outcome.summary ?? '（無摘要）'}\n</summary>`,
    `<narrative>\n${clipNarrative(narrativeText)}\n</narrative>`,
  ].filter(Boolean).join('\n\n')

  return { system, user }
}

/** 解析 AI 戀人判定 JSON，嚴格過濾到合法候選 id 內 */
export function parseRomanceCheckResponse(raw: string, allowedIds: readonly string[]): RomanceCheckMatch[] {
  const parsed = extractJson(raw) as { lovers?: unknown }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.lovers)) return []
  const allowed = new Set(allowedIds)
  const seen = new Set<string>()
  const out: RomanceCheckMatch[] = []
  for (const item of parsed.lovers) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    if (!id || !allowed.has(id) || seen.has(id)) continue
    seen.add(id)
    const toPlayer = typeof rec.to_player === 'string' && rec.to_player.trim()
      ? rec.to_player.trim().slice(0, 80)
      : typeof rec.toPlayer === 'string' && rec.toPlayer.trim()
        ? rec.toPlayer.trim().slice(0, 80)
        : undefined
    const reason = typeof rec.reason === 'string' && rec.reason.trim() ? rec.reason.trim().slice(0, 40) : undefined
    out.push({ id, ...(toPlayer ? { toPlayer } : {}), ...(reason ? { reason } : {}) })
  }
  return out
}

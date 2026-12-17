// 結婚與婚禮系統（神殿婚禮 / 自家溫馨家宴 / 旅途同伴求婚誓約）。
// 核心原則：純程式碼精確落盤配偶狀態、紀念日、新婚祝福 Buff 與長休新婚夜話記錄，零 AI 依賴也能完整遊玩。

import { isLover, isSpouse, noteCampEvent } from './campEvents'
import { locationName } from './data'
import { formatMoney } from './money'
import { npcRecord } from './npcs'
import { gainCondition, pcOf } from './party'
import { ensureRelationship, setAffinity } from './social'
import { commitReport } from './state'
import { baseReport } from './town'
import type { GameState, MarriageRecord, Report } from './types'

export const MARRIAGE_AFFINITY_THRESHOLD = 85
export const TEMPLE_WEDDING_FEE_CC = 200

export type WeddingVenue = 'temple' | 'home' | 'companion'

export { isSpouse }

export function marriagesOf(state: GameState): MarriageRecord[] {
  return state.marriages ?? []
}

export function marriageOf(state: GameState, npcId: string): MarriageRecord | undefined {
  return marriagesOf(state).find((m) => m.npcId === npcId)
}

export interface SpouseView {
  id: string
  name: string
  affinity: number
  record?: MarriageRecord
}

export function spousesOf(state: GameState): SpouseView[] {
  const seen = new Set<string>()
  const out: SpouseView[] = []
  for (const record of marriagesOf(state)) {
    if (seen.has(record.npcId)) continue
    seen.add(record.npcId)
    const rel = state.relationships?.[record.npcId]
    const member = state.party.find((m) => m.id === record.npcId)
    out.push({
      id: record.npcId,
      name: rel?.name || member?.name || record.npcName,
      affinity: rel?.affinity ?? member?.affinity ?? 85,
      record,
    })
  }
  for (const [id, rel] of Object.entries(state.relationships ?? {})) {
    if (rel.romance !== 'spouse' || seen.has(id)) continue
    seen.add(id)
    const member = state.party.find((m) => m.id === id)
    out.push({
      id,
      name: rel.name || member?.name || id,
      affinity: rel.affinity ?? member?.affinity ?? 85,
      record: marriageOf(state, id),
    })
  }
  return out
}

/** 檢查是否可以向某位 NPC 求婚／舉辦婚禮 */
export function canMarry(state: GameState, npcId: string): { ok: boolean; reason?: string } {
  if (!npcId || npcId === 'pc') return { ok: false, reason: '無效的對象' }
  if (isSpouse(state, npcId)) return { ok: false, reason: '你們已經結為配偶了' }
  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)
  const rec = npcRecord(state, npcId)
  if (!member && !rec) return { ok: false, reason: '找不到這位角色' }
  if (rec?.dead) return { ok: false, reason: '對方已不在人世' }
  if (rec?.hostile) return { ok: false, reason: '對方目前與你處於敵對狀態，無法求婚' }
  if (member && (member.bond === 'slave' || member.bond === 'captive' || member.bond === 'guest')) {
    return { ok: false, reason: '須先解除奴隸／俘虜身分才能求婚' }
  }
  if (!isLover(state, npcId)) {
    return { ok: false, reason: '須先告白成為戀人後才能求婚結婚' }
  }
  const rel = state.relationships?.[npcId]
  if (rel?.bond && (rel.bond.type === 'enemy' || rel.bond.type === 'rival')) {
    return { ok: false, reason: '彼此仍有深重裂痕，須先冰釋前嫌才能談婚論嫁' }
  }
  const aff = rel?.affinity ?? member?.affinity ?? 0
  if (aff < MARRIAGE_AFFINITY_THRESHOLD) {
    return { ok: false, reason: `親密度須達 ${MARRIAGE_AFFINITY_THRESHOLD} 以上（目前 ${aff}）` }
  }
  return { ok: true }
}

/** 列出目前隊伍或人際關係中符合結婚資格的戀人 */
export function marriageCandidates(state: GameState): { id: string; name: string; affinity: number; inParty: boolean }[] {
  const seen = new Set<string>()
  const out: { id: string; name: string; affinity: number; inParty: boolean }[] = []
  for (const m of state.party) {
    if (m.isPlayer || m.status.includes('away')) continue
    if (!canMarry(state, m.id).ok) continue
    seen.add(m.id)
    const aff = state.relationships?.[m.id]?.affinity ?? m.affinity ?? 0
    out.push({ id: m.id, name: m.name, affinity: aff, inParty: true })
  }
  for (const [id, rel] of Object.entries(state.relationships ?? {})) {
    if (seen.has(id) || !isLover(state, id)) continue
    if (!canMarry(state, id).ok) continue
    seen.add(id)
    out.push({ id, name: rel.name || id, affinity: rel.affinity ?? 0, inParty: false })
  }
  return out.sort((a, b) => Number(b.inParty) - Number(a.inParty) || b.affinity - a.affinity)
}

/** 正式締結婚姻：寫入配偶狀態、扣除神殿禮金（若有）、賦予新婚祝福 Buff 並排入長休新婚夜話 */
export function marryCompanion(
  state: GameState,
  npcId: string,
  opts: { venue: WeddingVenue; vow?: string } = { venue: 'companion' },
): { report: Report; record: MarriageRecord } {
  const check = canMarry(state, npcId)
  if (!check.ok) throw new Error(check.reason ?? '目前無法結婚')

  const venue = opts.venue ?? 'companion'
  const fee = venue === 'temple' ? TEMPLE_WEDDING_FEE_CC : 0
  if (fee > 0 && state.money_cc < fee) {
    throw new Error(`金錢不足（神殿婚禮需要 ${formatMoney(fee)}）`)
  }

  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)
  const rec = npcRecord(state, npcId)
  const name = member?.name ?? rec?.name ?? npcId
  const pc = pcOf(state)

  const rel = ensureRelationship(state, { id: npcId, name })
  rel.romance = 'spouse'
  rel.marriedDay = state.time.day
  rel.marriedAt = state.location
  rel.toPlayer = '攜手共度餘生的配偶'

  if (member && member.bond === 'hired') {
    member.bond = 'voluntary'
    delete member.daily_cc
  }

  const nextAff = (rel.affinity ?? member?.affinity ?? 85) + 10
  setAffinity(state, npcId, nextAff)

  const flags = (state.flags ??= {})
  flags[`camp:lover:${npcId}`] = true
  flags[`camp:spouse:${npcId}`] = true

  const vow = opts.vow?.trim().slice(0, 120) || undefined
  const record: MarriageRecord = {
    npcId,
    npcName: name,
    day: state.time.day,
    location: state.location,
    venue,
    ...(vow ? { vow } : {}),
  }
  ;(state.marriages ??= []).push(record)

  const locName = locationName(state.location)
  const sceneName = venue === 'temple'
    ? `${locName}的神殿大廳`
    : venue === 'home'
      ? `${locName}的溫馨私宅`
      : `${locName}`

  const report = baseReport(state, 'social', venue === 'temple' ? 3 : 1.5)
  report.location.scene = sceneName
  if (fee > 0) report.changes.money_cc = -fee

  // 主角與配偶雙雙獲得「新婚祝福」（下次長休前全檢定 +2）
  gainCondition(pc, 'newlywed_blessing', report)
  if (member) gainCondition(member, 'newlywed_blessing', report)

  const venueDesc = venue === 'temple'
    ? `在${locName}神殿的鐘聲與神職人員的見證下舉辦了隆重婚禮（花費 ${formatMoney(fee)}）`
    : venue === 'home'
      ? `在${locName}自己家裡點起燭火，舉辦了一場溫馨私密的家宴婚禮`
      : `在${locName}交換了誓言與信物，正式許下相守一生的約定`

  const vowLine = vow ? `你許下誓言：「${vow}」` : ''
  report.outcome = {
    result: 'success',
    tags: ['家人', '結婚'],
    summary: `你與${name}${venueDesc}，正式結為配偶！${vowLine}雙方獲得「新婚祝福」（全檢定 +2），親密度 +10。`,
  }
  report.narration = {
    pov: 'second_person',
    length: 'medium',
    focus: [`與${name}交換誓言結為配偶的動人婚禮時刻`],
  }

  // 自動排入長休記事本，下一次長休演繹甜蜜的新婚之夜！
  noteCampEvent(state, {
    kind: 'hometown_visit',
    priority: 96,
    npcId,
    npcName: name,
    title: `與配偶${name}的新婚之夜`,
    summary: `剛剛與${name}正式結為配偶（${locName}），${vow ? `彼此交換了「${vow}」的誓言，` : ''}今晚休整時空氣裡滿是新婚的甜蜜與溫柔。`,
    expiresDay: state.time.day + 4,
  })

  const committed = commitReport(state, report)
  return { report: committed, record }
}

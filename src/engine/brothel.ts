// 娼館：消費、老鴇。
// 被迫工作是主人的突發事件（slavery.json master_events 裡 cell 為 brothel 的事件），
// 無主的奴隸找老鴇當主人走「投靠新主人」（seek_master），成功後老鴇改刻娼妓契約。

import { adultScene } from './content'
import { locationById, workRules, type Degree } from './data'
import { applyEffects } from './effects'
import { currentArea, currentFacilityKind } from './grid'
import { formatMoney } from './money'
import { npcRecord } from './npcs'
import { addAffinity, addCondition, isBound, pcOf } from './party'
import { madamId, presentHere } from './population'
import { ensureRelationship } from './social'
import { patronTeach } from './brothelLife'
import type { GameState, NpcRecord, Report } from './types'

export function atBrothel(state: GameState): boolean {
  return currentFacilityKind(state) === 'brothel'
}

/** 這座城的老鴇（有娼館的話） */
export function madamHere(state: GameState): NpcRecord | undefined {
  return npcRecord(state, madamId(state.location))
}

/** 帶娼妓標籤的人是老鴇或娼妓 */
export function isMadam(rec: Pick<NpcRecord, 'tags' | 'profession'>): boolean {
  return rec.profession === 'madam' || (!!rec.tags?.includes('prostitute') && !!rec.tags?.includes('merchant'))
}

/** 消費的價格：依對象的種族（世界書的價格參考） */
export function patronPrice(state: GameState, target?: string): number {
  const r = workRules.brothel.patron
  const rec = target ? npcRecord(state, target) : undefined
  return Math.round(r.price_cc * (rec ? r.race_mult[rec.race] ?? 1 : 1))
}

function patronTarget(state: GameState, target?: string): NpcRecord | undefined {
  if (!target) return undefined
  const rec = npcRecord(state, target)
  if (!rec || !presentHere(state, rec.id)) throw new Error('對方不在這裡')
  if (!rec.tags?.includes('prostitute')) throw new Error(`${rec.name}不是這裡的娼妓`)
  return rec
}

export function setupPatron(state: GameState, target?: string) {
  if (!atBrothel(state)) throw new Error('要在娼館裡才能消費')
  if (isBound(state)) throw new Error('有主人的奴隸不能在娼館消費')
  const rec = patronTarget(state, target)
  if (rec) ensureRelationship(state, rec)
  const r = workRules.brothel.patron
  const price = patronPrice(state, target)
  if (state.money_cc < price) throw new Error(`錢不夠（要 ${formatMoney(price)}）`)
  return {
    ...adultScene(`在娼館與${rec?.name ?? '娼妓'}共度`),
    dc: r.dc, situational: [], hours: r.hours,
    targetName: rec?.name ?? '娼館',
    scene: `${locationById(state.location).name}的娼館`,
    outcomes: {
      critical: `賓主盡歡，只收 ${formatMoney(Math.round(price * (1 - r.discount)))}，身心放鬆（下次長休前檢定 +1）`,
      success: `付 ${formatMoney(price)}，身心放鬆（下次長休前檢定 +1）`,
      partial: `付 ${formatMoney(price)}，普通的一晚`,
      fail: `被多收了錢（${formatMoney(Math.round(price * (1 + r.overcharge)))}）`,
      fumble: `付 ${formatMoney(price)}，出門才發現錢袋被摸走了一些`,
    } as Partial<Record<Degree, string>>,
  }
}

export function applyPatron(state: GameState, report: Report, target: string | undefined, degree: Degree): string {
  const r = workRules.brothel.patron
  const rec = target ? npcRecord(state, target) : undefined
  const price = patronPrice(state, target)
  const cost = Math.min(state.money_cc, Math.round(price * (degree === 'critical' ? 1 - r.discount : degree === 'fail' ? 1 + r.overcharge : 1)))
  applyEffects(state, report, [{ type: 'money', amount: -cost, label: '消費' }])
  const lines = [`付了 ${formatMoney(cost)}。`]
  if (degree === 'critical' || degree === 'success') {
    addCondition(pcOf(state), 'relaxed', report)
    lines.push('身心都放鬆了下來。')
  }
  if (degree === 'fumble') {
    const lost = Math.min(state.money_cc - cost, Math.floor((state.money_cc - cost) * r.pickpocket_ratio))
    if (lost > 0) {
      applyEffects(state, report, [{ type: 'money', amount: -lost, label: '被扒走' }])
      lines.push(`出門才發現錢袋少了 ${formatMoney(lost)}。`)
    }
  }
  if (rec) addAffinity(state, report, rec.id, r.affinity[degree], '在娼館的一晚')
  // 親密度夠的娼婦有機會教主角一手（docs/LEWD_STATS.md 第 10 節）
  if (rec) {
    const taught = patronTeach(state, report, rec, degree)
    if (taught) lines.push(`${taught}。`)
  }
  return lines.join('')
}

/** 這個區域的娼館就在身邊（同一格或相鄰）：被主人帶著經過時可能被迫工作 */
export function nearBrothel(state: GameState): boolean {
  const area = currentArea(state)
  const pos = state.position
  if (!pos || area.kind !== 'settlement') return false
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = pos.x + dx
      const y = pos.y + dy
      if (x < 0 || y < 0 || x >= area.width || y >= area.height) continue
      if (area.cells[y * area.width + x]?.kind === 'brothel') return true
    }
  }
  return false
}

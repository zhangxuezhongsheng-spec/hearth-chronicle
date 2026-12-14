// 在酒館打聽（P2；docs/TRAVEL_EVENTS.md 第 5.1 節）：請一輪酒、擲魅力檢定，揭露這個地區線索池裡隱藏的線索。
// 成功 1 則、大成功（自然 20 或超過 DC 10 以上）2 則；失敗只花了酒錢。同一間酒館一天一次，花 1 小時。

import { snapshot } from './character'
import { naturalCritOnly } from './checks'
import { formatMoney } from './money'
import { currentArea, currentFacilityKind } from './grid'
import { activeLeads, discoverLead, ensureLeadPool, leadPoolOn } from './leads'
import { locationById, regionById } from './data'
import { pcOf } from './party'
import { checkModifiers, modifierNote } from './perks'
import { roll, withBonus } from './rng'
import { addHours, commitReport, newReportId, withRng } from './state'
import type { GameState, Report } from './types'
import { attrParts, rollBreakdown, sumParts } from './rollParts'
import { gainLifeSkillXp, hasLifePerk, lifeCheckParts, lifeSkillLevel } from './lifeSkills'

/** 請一輪酒的錢 */
export const ASK_COST = 15
/** 打聽的 DC */
export const ASK_DC = 13

/** 依主角「交涉與市井」熟練度與專精計算實際請酒花費 */
export function askCostFor(state: GameState): number {
  const pc = pcOf(state)
  if (hasLifePerk(pc, 'soc_300_tongue')) return 0
  const base = hasLifePerk(pc, 'soc_50_tavern') ? 10 : ASK_COST
  const lv = lifeSkillLevel(pc, 'social_street')
  const mult = Math.max(0.7, 1 - lv * 0.001)
  return Math.max(1, Math.round(base * mult))
}

/** 還沒被知道的隱藏線索（這個地區） */
function hiddenHere(state: GameState) {
  const region = locationById(state.location).region
  ensureLeadPool(state, region)
  return activeLeads(state, region).filter((l) => l.visibility === 'hidden' && !l.known)
}

/** 現在能不能打聽：不能時回傳原因 */
export function askAroundBlock(state: GameState): string | null {
  if (!leadPoolOn()) return '線索池關著（設定 → 遊戲規則）'
  if (currentArea(state).kind !== 'settlement' || currentFacilityKind(state) !== 'tavern') return '要在酒館才能打聽'
  const pc = pcOf(state)
  const dayKey = `asked:${state.location}`
  const countKey = `asked_n:${state.location}:${state.time.day}`
  const maxPerDay = hasLifePerk(pc, 'soc_150_leads') ? 2 : 1
  const usedToday = state.flags[dayKey] === state.time.day ? Math.max(1, Number(state.flags[countKey] ?? 1)) : 0
  if (usedToday >= maxPerDay) return '今天已經在這裡打聽過了'
  const cost = askCostFor(state)
  if (state.money_cc < cost) return `要 ${formatMoney(cost)} 請一輪酒`
  if (!hiddenHere(state).length) return '這一帶最近沒什麼新的消息'
  return null
}

/** 打聽：請一輪酒、魅力檢定，揭露隱藏的線索 */
export function askAround(state: GameState): Report {
  const block = askAroundBlock(state)
  if (block) throw new Error(block)
  const pc = pcOf(state)
  const loc = locationById(state.location)
  const start = { ...state.time }
  const cost = askCostFor(state)
  const extra = [...checkModifiers(pc, { context: 'action', attr: 'cha' }), ...lifeCheckParts(pc, { isAskAround: true })]
  const parts = [...attrParts(pc, 'cha'), ...extra]
  const dice = withBonus('1d20', sumParts(parts))
  const r = withRng(state, (rng) => roll(rng, dice))
  const natural = r.rolls[0] ?? r.total
  const ok = natural === 20 || (natural !== 1 && r.total >= ASK_DC)
  const critical = natural === 20 || (!naturalCritOnly(state) && r.total >= ASK_DC + 10)
  const countKey = `asked_n:${state.location}:${state.time.day}`
  const prevUsed = state.flags[`asked:${state.location}`] === state.time.day ? Math.max(1, Number(state.flags[countKey] ?? 1)) : 0
  state.flags[`asked:${state.location}`] = state.time.day
  state.flags[countKey] = prevUsed + 1
  const extraSecond = ok && !critical && hasLifePerk(pc, 'soc_150_leads') && withRng(state, (rng) => rng.chance(0.3))
  const takeN = critical || extraSecond ? 2 : 1
  const found = ok ? hiddenHere(state).slice(0, takeN).map((l) => discoverLead(state, l, `${loc.name}的酒館`)) : []
  const gained = gainLifeSkillXp(pc, 'social_street', ok ? (critical ? 55 : 40) : 18, { actionTier: 2 })
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'social',
    time: { start, end: addHours(start, 1) },
    location: { at: state.location, region: loc.region, scene: `${loc.name}的酒館` },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    timeline: [{ seq: 1, time: start, actor: pc.id, action: `魅力檢定・在酒館打聽消息${modifierNote(extra)}`, roll: { dice, value: r.total, dc: ASK_DC, ...rollBreakdown(r.rolls[0]!, parts) }, result: ok ? 'success' : 'fail' }],
    outcome: {
      result: ok ? 'success' : 'failure',
      summary: `你在${loc.name}的酒館${cost > 0 ? `請了一輪酒（${formatMoney(cost)}）` : '憑老道人脈免酒錢'}，向酒客們打聽最近的消息。${found.length
        ? `打聽到${found.map((it) => `「${it.title}」：${it.text}（第 ${it.until} 天前有效）`).join('；還有')}。記在冒險筆記。`
        : '大家喝得很開心，可是沒有人說出什麼有用的事。'}交涉與市井熟練度 +${gained.gainedXp} EXP${gained.leveledUp ? `（升至 ${gained.afterLevel}）` : ''}。`,
      tags: ['打聽', ...(found.length ? ['情報'] : [])],
    },
    changes: cost > 0 ? { money_cc: -cost } : {},
    narration: { pov: 'second_person', length: 'short', focus: found.length ? found.map((it) => `酒客說起：${it.title}（${it.text}）`) : ['酒客們東拉西扯，沒有什麼有用的消息'] },
    lore_keys: [loc.name, regionById(loc.region).name],
  }
  return commitReport(state, report)
}

// 打贏冒險者之後被制伏的人：等主角處置（見 docs/NPC_SYSTEM.md 第 8.2 節）。
//
// 戰鬥結束時（combat.ts 的 settleNpcFoes）倒下的人不再直接死亡，而是記在 state.captives，擋住移動與休息，直到每個人都處置完：
// - 處決：死亡（從名單移除）
// - 放過：留在原地、敵對，今天不會再打起來；對方先動手時，對方欠你一份情（親密度上升）
// - 收為奴隸：以奴隸身分加入隊伍（要有空位），打上預設的契約，以 1 HP 加入
// - 處置時可以順便劫財、劫色，和處置寫成同一篇日誌
// - 也可以先用主動行動對他做任何事（審問、勸降……），交給 AI 判定，之後再處置
// 處置時也可以寫下怎麼做（例如怎麼處決、放過時說了什麼），記在報告的 player_intent 交給 AI 寫經過；結果不變
// 劫財、劫色、處決與收為奴隸有後果：依誰先動手（security.json 的 captives），有衛兵的聚落加警戒、所屬勢力扣聲望；
// 主角偷襲時沒有人看到，就不加警戒。

import { leaveHousehold } from './staff'
import { checkModifiers } from './perks'
import { computeDegree, DEGREE_NAME, naturalCritOnly } from './checks'
import { roll } from './rng'
import { attrParts, rollBreakdown, sumParts } from './rollParts'
import { snapshot } from './character'
import { formatMoney } from './money'
import { bossMechanicsRules } from './bossMechanics'
import { enemies, isLayerBoss, locationById, npcTags, regionById, slaveryRules } from './data'
import { isWorldBossEnemy } from './worldBoss'
import { makeContract } from './slavery'
import { setContract } from './tattoos'
import { currentArea, getArea } from './grid'
import { clearNpcMotion, npcRecord, registerNpc } from './npcs'
import { addAffinity, isEnslaved, joinParty, partyRoom, pcOf } from './party'
import { alertLevel, consequences, isWanted, securityRules } from './security'
import { reconcileHostileBond } from './bondWeb'
import { ensureRelationship } from './social'
import { addHours, commitReport, newReportId, withRng } from './state'
import { failStoriesOnDeath, refreshStoryMarkers } from './story'
import type { Captives, GameState, NpcRecord, Report } from './types'

export type CaptiveChoice = 'execute' | 'release' | 'enslave' | 'abduct'
/** 處置時順便做的事：劫財、劫色 */
export type CaptiveDeed = 'rob' | 'violate'

type Cost = Record<Captives['aggressor'], { alert: number; reputation: number }>
interface CaptiveRules {
  enslave: Cost
  abduct: Cost
  execute: Cost
  rob: Cost
  violate: Cost
  rob_money_per_level: number
  affinity: Record<CaptiveDeed, number>
  release_affinity: number
}
const rules = (securityRules as unknown as { captives: CaptiveRules }).captives

/** 說服隨隊俘虜自願加入隊伍的最低好感度門檻 */
export const PERSUADE_CAPTIVE_MIN_AFFINITY = 0
/** 在戰後過場（如蕾婭 Galgame 過場）直接說服戰敗方加入隊伍的基礎 DC（可由 AI 依說服方式調整） */
export const RECRUIT_CAPTIVE_BASE_DC = 18
export const RECRUIT_CAPTIVE_MIN_DC = 8
export const RECRUIT_CAPTIVE_MAX_DC = 25
/** 強行將隨隊俘虜刻印為奴隸的親密度懲罰（無需好感，但大幅降低親密度） */
export const ENSLAVE_CAPTIVE_AFFINITY_DROP = -40
/** 對隨隊俘虜強行侵犯的親密度懲罰 */
export const VIOLATE_CAPTIVE_AFFINITY_DROP = rules.affinity.violate

export interface RecruitCaptiveResult {
  report: Report
  success: boolean
  degree: ReturnType<typeof computeDegree>
  natural: number
  modifier: number
  total: number
  baseDc: number
  dc: number
  dcDelta: number
  rationale: string
}

export const LEIA_CAPTIVE_CG = {
  src: 'cg/leia_captive.webp',
  caption: '地牢出口戰敗被俘、五花大綁的女百夫長・蕾婭',
} as const

/** 還在等處置的人（已經不在了的略過） */
export function captiveRecords(state: GameState): NpcRecord[] {
  return (state.captives?.npcs ?? []).map((id) => npcRecord(state, id)).filter((r): r is NpcRecord => !!r && !r.dead)
}

export function isCaptive(state: GameState, id: string): boolean {
  return !!state.captives?.npcs.includes(id)
}

/**
 * 處置（連同順便做的事）會有什麼後果（給畫面顯示）：警戒只在有衛兵的聚落裡、而且偷襲有人看到時才加；
 * wanted = 這樣做會讓警戒到頂、被通緝
 */
export function captiveConsequence(state: GameState, choice: CaptiveChoice, deeds: CaptiveDeed[] = []): { alert: number; reputation: number; wanted: boolean } {
  const c = state.captives
  if (!c) return { alert: 0, reputation: 0, wanted: false }
  const acts = [...deeds, ...(choice === 'release' ? [] : [choice])]
  const sum = acts.reduce((s, a) => ({ alert: s.alert + rules[a][c.aggressor].alert, reputation: s.reputation + rules[a][c.aggressor].reputation }), { alert: 0, reputation: 0 })
  const alert = guarded(state) && !c.unseen ? sum.alert : 0
  const loc = locationById(c.location)
  const wanted = alert > 0 && !!loc.faction && !isWanted(state, loc.faction) && alertLevel(state, c.location) + alert >= securityRules.alert.max
  return { alert, reputation: sum.reputation, wanted }
}

function guarded(state: GameState): boolean {
  const c = state.captives
  if (!c) return false
  try {
    return getArea(state, c.area).kind === 'settlement'
  } catch {
    return false
  }
}

function report(state: GameState, rec: NpcRecord, tags: string[]): Report {
  const area = currentArea(state)
  const loc = locationById(area.location)
  const pc = pcOf(state)
  const start = { ...state.time }
  return {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start, end: addHours(start, 10 / 60) },
    location: { at: area.location, region: loc.region, scene: area.name },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    others: [{ id: rec.id, name: rec.name, level: rec.level }],
    outcome: { result: 'neutral', summary: '', tags: ['戰後處置', ...tags] },
    changes: {},
    narration: { pov: 'second_person', length: 'short' },
    lore_keys: [loc.name, regionById(loc.region).name, rec.name],
  }
}

/** 綁走後以魅力說服俘虜自願同行；需好感度 ≥ 0 且魅力檢定 DC 15，成功才解除非戰鬥俘虜狀態。 */
export function persuadeAbductedCompanion(state: GameState, id: string): Report {
  if (state.combat) throw new Error('戰鬥中不能說服隊員')
  if (state.pendingAction) throw new Error('還有一個行動等待判定')
  const member = state.party.find((m) => m.id === id && !m.isPlayer)
  if (!member || member.bond !== 'captive') throw new Error('這個人不是隨隊俘虜')
  const rec = npcRecord(state, id)
  if (!rec) throw new Error('找不到這個人')
  const curAffinity = state.relationships?.[id]?.affinity ?? member.affinity ?? 0
  if (curAffinity < PERSUADE_CAPTIVE_MIN_AFFINITY) {
    throw new Error(`${rec.name}目前好感度為 ${curAffinity}，必須達到 ${PERSUADE_CAPTIVE_MIN_AFFINITY} 以上才能說服加入隊伍`)
  }
  if (partyRoom(state) < 1) throw new Error('隊伍戰鬥名額已滿，請先騰出位子再讓對方正式入隊')
  const pc = pcOf(state)
  const dc = 15
  const natural = withRng(state, (rng) => roll(rng, '1d20').total)
  const extra = checkModifiers(pc, { context: 'action', skill: 'persuade', attr: 'cha', vsTags: rec.tags ?? [] })
  const parts = [...attrParts(pc, 'cha'), ...extra]
  const modifier = sumParts(parts)
  const total = natural + modifier
  const degree = computeDegree(natural, total, dc, naturalCritOnly(state))
  const r = report(state, rec, ['說服俘虜'])
  r.check = { action: `說服${rec.name}自願同行`, attr: 'cha', skill: 'persuade', base_dc: dc, dc, natural, modifier, total, degree, source: 'rules' }
  r.timeline = [{ seq: 1, time: r.time.start, actor: 'pc', action: `說服${rec.name}自願同行`, target: rec.id, roll: { dice: `1d20${modifier >= 0 ? '+' : ''}${modifier}`, value: total, dc, ...rollBreakdown(natural, parts) }, result: degree }]
  const success = degree === 'critical' || degree === 'success'
  if (success) {
    member.bond = 'voluntary'
    delete member.nonCombatant
    // 被說服成夥伴之後就不再是敵人：清掉先前戰鬥留下的敵對標記（長休靠近才不會又開打）
    const storedNpc = state.npcs?.[id]
    if (storedNpc) delete storedNpc.hostile
    const rel = ensureRelationship(state, rec)
    rel.toPlayer = '從俘虜轉為自願同行的夥伴。'
    reconcileHostileBond(state, id, 'comrade', '放下芥蒂自願同行')
  }
  const delta = degree === 'critical' ? 5 : degree === 'success' ? 2 : degree === 'partial' ? 0 : degree === 'fumble' ? -5 : -2
  if (delta) addAffinity(state, r, rec.id, delta, success ? '被說服自願同行' : '說服俘虜同行')
  const afterAffinity = r.changes.affinity?.find((a) => a.npc === rec.id)?.after
  if (afterAffinity !== undefined) member.affinity = afterAffinity
  else member.affinity = state.relationships?.[rec.id]?.affinity ?? member.affinity
  const i = r.party.findIndex((x) => x.id === id)
  if (i >= 0) r.party[i] = snapshot(member, undefined, pc)
  r.outcome = { result: success ? 'success' : degree === 'partial' ? 'neutral' : 'failure', summary: `${rec.name}：${DEGREE_NAME[degree]}（${success ? '成為自願隊友，可參與戰鬥' : '仍是非戰鬥俘虜'}；親密度 ${delta >= 0 ? '+' : ''}${delta}）`, tags: ['說服', DEGREE_NAME[degree]] }
  r.narration = { ...r.narration, player_intent: '以魅力說服她自願加入隊伍' }
  const committed = commitReport(state, r)
  refreshStoryMarkers(state)
  return committed
}

/** 將隨隊俘虜強行刻印為奴隸（無需好感度，但會大幅降低親密度，沿用遊戲契約與標記機制）。 */
export function enslaveAbductedCompanion(state: GameState, id: string): Report {
  if (state.combat) throw new Error('戰鬥中不能處置隊員')
  if (state.pendingAction) throw new Error('還有一個行動等待判定')
  if (isEnslaved(state)) throw new Error('身上還有奴隸印記，不能擁有奴隸')
  if (partyRoom(state) < 1) throw new Error('隊伍戰鬥名額已滿，請先騰出位子再刻印為奴隸')
  const member = state.party.find((m) => m.id === id && !m.isPlayer)
  if (!member || member.bond !== 'captive') throw new Error('這個人不是隨隊俘虜')
  const rec = npcRecord(state, id)
  if (!rec) throw new Error('找不到這個人')
  const pc = pcOf(state)
  const r = report(state, rec, ['刻印奴隸'])
  member.bond = 'slave'
  delete member.nonCombatant
  member.status = [...new Set([...member.status, 'slave_mark'])]
  setContract(member, makeContract(slaveryRules.roles.default, 'pc', pc.name, state.time), state.time, pc.name)
  member.hp = 1
  const rel = ensureRelationship(state, rec)
  rel.toPlayer = '被主角強行刻上奴隸印記，心中充滿屈辱與怨恨。'
  addAffinity(state, r, rec.id, ENSLAVE_CAPTIVE_AFFINITY_DROP, '被強行刻印為奴隸')
  const afterAffinity = r.changes.affinity?.find((a) => a.npc === rec.id)?.after
  if (afterAffinity !== undefined) member.affinity = afterAffinity
  const i = r.party.findIndex((x) => x.id === id)
  if (i >= 0) r.party[i] = snapshot(member, undefined, pc)
  r.changes.companions = [{ npc: id, name: member.name, change: 'joined', bond: 'slave', reason: '被強行刻印為奴隸' }]
  r.outcome.summary = `將隨隊俘虜${member.name}強行刻印為奴隸（親密度 ${ENSLAVE_CAPTIVE_AFFINITY_DROP}）。`
  r.narration = { ...r.narration, player_intent: '將隨隊俘虜強行刻印為奴隸' }
  const committed = commitReport(state, r)
  refreshStoryMarkers(state)
  return committed
}

/** 對隨隊俘虜進行侵犯（無需好感度，大幅降低親密度並寫入成人場景日誌，俘虜仍留在隊伍中）。 */
export function violateAbductedCompanion(state: GameState, id: string, text = ''): Report {
  if (state.combat) throw new Error('戰鬥中不能這麼做')
  if (state.pendingAction) throw new Error('還有一個行動等待判定')
  const member = state.party.find((m) => m.id === id && !m.isPlayer)
  if (!member || member.bond !== 'captive') throw new Error('這個人不是隨隊俘虜')
  const rec = npcRecord(state, id)
  if (!rec) throw new Error('找不到這個人')
  const pc = pcOf(state)
  const r = report(state, rec, ['隨隊俘虜', '侵犯'])
  r.time = { start: r.time.start, end: addHours(r.time.start, 0.5) }
  const rel = ensureRelationship(state, rec)
  rel.toPlayer = '被俘虜在隊伍中遭到主角強行侵犯，神情屈辱而抗拒。'
  addAffinity(state, r, rec.id, VIOLATE_CAPTIVE_AFFINITY_DROP, '身為隨隊俘虜遭到侵犯')
  const afterAffinity = r.changes.affinity?.find((a) => a.npc === rec.id)?.after
  if (afterAffinity !== undefined) member.affinity = afterAffinity
  const i = r.party.findIndex((x) => x.id === id)
  if (i >= 0) r.party[i] = snapshot(member, undefined, pc)
  const how = text.trim().slice(0, 400)
  r.outcome = {
    result: 'neutral',
    summary: `${pc.name}趁隨隊俘虜${rec.name}被綁縛無力反抗時強行侵犯了對方（親密度 ${VIOLATE_CAPTIVE_AFFINITY_DROP}）。${how ? `（${how.length > 40 ? `${how.slice(0, 40)}…` : how}）` : ''}`,
    tags: ['隨隊俘虜', '侵犯'],
  }
  r.narration = {
    ...r.narration,
    length: 'medium',
    adult_scene: `${pc.name}趁隨隊俘虜${rec.name}被五花大綁無力反抗時強行侵犯了對方`,
    ...(how ? { player_intent: how } : {}),
  }
  if (id === 'npc_leia') {
    r.cg = [{ ...LEIA_CAPTIVE_CG }]
  }
  const committed = commitReport(state, r)
  refreshStoryMarkers(state)
  return committed
}

/**
 * 戰後對峙中直接說服被制伏的對手自願加入隊伍（預設基礎 DC 18，支援由 AI 依玩家的說服方式調整難度 -6 ～ +6）。
 * - 成功：立刻將其移出 state.captives 並以自願參戰隊友身分加入隊伍，提升親密度。
 * - 失敗：保留在 state.captives 中，讓玩家在過場中改選「綁架她」或「放她走」。
 */
export function recruitDefeatedCaptive(
  state: GameState,
  id: string,
  opts: { text?: string; dcDelta?: number; rationale?: string } = {},
): RecruitCaptiveResult {
  const c = state.captives
  if (!c?.npcs.includes(id)) throw new Error('這個人不在戰後處置對象中')
  if (state.combat) throw new Error('戰鬥中')
  if (state.pendingAction) throw new Error('還有一個行動等待判定')
  if (partyRoom(state) < 1) throw new Error('隊伍已滿，無法再接納新隊友')
  const rec = npcRecord(state, id)
  if (!rec) throw new Error('找不到這個人')

  const stored = state.npcs?.[rec.id] ?? registerNpc(state, { ...rec })
  const pc = pcOf(state)
  const baseDc = RECRUIT_CAPTIVE_BASE_DC
  const dcDelta = Math.max(-6, Math.min(6, Math.round(opts.dcDelta ?? 0)))
  const dc = Math.max(RECRUIT_CAPTIVE_MIN_DC, Math.min(RECRUIT_CAPTIVE_MAX_DC, baseDc + dcDelta))
  const rationale = (opts.rationale ?? '').trim()
  const how = (opts.text ?? '').trim().slice(0, 400)

  const natural = withRng(state, (rng) => roll(rng, '1d20').total)
  const extra = checkModifiers(pc, { context: 'action', skill: 'persuade', attr: 'cha', vsTags: rec.tags ?? [] })
  const parts = [...attrParts(pc, 'cha'), ...extra]
  const modifier = sumParts(parts)
  const total = natural + modifier
  const degree = computeDegree(natural, total, dc, naturalCritOnly(state))
  const success = degree === 'critical' || degree === 'success'

  const r = report(state, rec, ['說服入隊', DEGREE_NAME[degree]])
  r.check = {
    action: `說服戰敗的${rec.name}加入隊伍`,
    attr: 'cha',
    skill: 'persuade',
    base_dc: baseDc,
    dc,
    natural,
    modifier,
    total,
    degree,
    source: dcDelta !== 0 || rationale ? 'ai' : 'rules',
    ...(rationale ? { rationale } : {}),
  }
  r.timeline = [{
    seq: 1,
    time: r.time.start,
    actor: 'pc',
    action: `說服戰敗的${rec.name}加入隊伍`,
    target: rec.id,
    roll: { dice: `1d20${modifier >= 0 ? '+' : ''}${modifier}`, value: total, dc, ...rollBreakdown(natural, parts) },
    result: degree,
  }]

  if (success) {
    leaveHousehold(state, stored)
    delete stored.hostile
    delete stored.at
    const member = joinParty(state, rec, 'voluntary', r, {
      reason: '戰後被說服自願入隊',
      toPlayer: '戰敗後被主角的誠意與遠見打動，放下成見自願加入隊伍並肩同行。',
    })
    member.hp = Math.max(1, Math.ceil(member.maxHp * 0.55))
    const bonusAff = degree === 'critical' ? 20 : 12
    addAffinity(state, r, rec.id, bonusAff, '戰敗後被真誠說服加入隊伍')
    reconcileHostileBond(state, rec.id, 'comrade', '戰後冰釋並肩同行')
    const afterAff = r.changes.affinity?.find((a) => a.npc === rec.id)?.after
    if (afterAff !== undefined) member.affinity = afterAff
    else member.affinity = state.relationships?.[rec.id]?.affinity ?? member.affinity
    const idx = r.party.findIndex((x) => x.id === member.id)
    if (idx >= 0) r.party[idx] = snapshot(member, undefined, pc)
    c.npcs = c.npcs.filter((x) => x !== id)
    if (!captiveRecords(state).length) delete state.captives
    r.outcome = {
      result: 'success',
      summary: `說服${rec.name}加入隊伍：${DEGREE_NAME[degree]}（d20(${natural}) ${modifier >= 0 ? '+' : ''}${modifier} = ${total} 對 DC ${dc}${dcDelta !== 0 ? `，基礎 DC ${baseDc} ${dcDelta > 0 ? `+${dcDelta}` : dcDelta}` : ''}）。${rec.name}決定放下敵意，以自願參戰隊友身分加入隊伍！${how ? `（${how.length > 40 ? `${how.slice(0, 40)}…` : how}）` : ''}`,
      tags: ['說服入隊', DEGREE_NAME[degree]],
    }
  } else {
    const loss = degree === 'fumble' ? -6 : -2
    ensureRelationship(state, rec)
    addAffinity(state, r, rec.id, loss, '戰後嘗試說服入隊遭拒')
    r.outcome = {
      result: degree === 'partial' ? 'neutral' : 'failure',
      summary: `說服${rec.name}加入隊伍：${DEGREE_NAME[degree]}（d20(${natural}) ${modifier >= 0 ? '+' : ''}${modifier} = ${total} 對 DC ${dc}${dcDelta !== 0 ? `，基礎 DC ${baseDc} ${dcDelta > 0 ? `+${dcDelta}` : dcDelta}` : ''}）。${rec.name}冷然拒絕了你的招攬。${how ? `（${how.length > 40 ? `${how.slice(0, 40)}…` : how}）` : ''}`,
      tags: ['說服入隊', DEGREE_NAME[degree]],
    }
  }
  r.narration = {
    ...r.narration,
    length: 'medium',
    player_intent: how || `以魅力說服戰敗的${rec.name}加入隊伍`,
  }
  const committed = commitReport(state, r)
  refreshStoryMarkers(state)
  return { report: committed, success, degree, natural, modifier, total, baseDc, dc, dcDelta, rationale }
}

/** 對好人等的額外聲望（標籤的 crime_reputation）：只在主角先動手時算 */
function crimeReputation(state: GameState, rec: NpcRecord): number {
  if (state.captives?.aggressor !== 'party') return 0
  return (rec.tags ?? []).reduce((sum, t) => sum + (npcTags.tags[t]?.crime_reputation ?? 0), 0)
}

const DEED_TAG: Record<CaptiveDeed, string> = { rob: '劫財', violate: '劫色' }
const CHOICE_TAG: Record<CaptiveChoice, string> = { release: '放過', enslave: '奴隸', abduct: '綁走', execute: '處決' }

/**
 * 處置一位被制伏的人，連同處置前順便做的事（劫財、劫色）寫成同一篇日誌。
 * text 是玩家描述的做法（怎麼搜身、怎麼處決、放過時說了什麼……），交給 AI 寫經過。
 */
export function resolveCaptive(state: GameState, id: string, choice: CaptiveChoice, text = '', deeds: CaptiveDeed[] = []): Report {
  const c = state.captives
  if (!c?.npcs.includes(id)) throw new Error('這個人不在你手上')
  if (state.combat) throw new Error('戰鬥中')
  if (state.pendingAction) throw new Error('還有一個行動等待判定')
  const rec = npcRecord(state, id)
  if (!rec) throw new Error('找不到這個人')
  const todo = [...new Set(deeds)]
  if (choice === 'enslave' && partyRoom(state) < 1) throw new Error('隊伍已滿，帶不走更多人')
  if (choice === 'enslave' && isEnslaved(state)) throw new Error('身上還有奴隸印記，不能擁有奴隸')
  const stored = state.npcs?.[rec.id] ?? registerNpc(state, { ...rec })
  // 家裡的人（家僕、幫忙做家務、同居）被制伏：不管怎麼處置，都不再是家裡的人
  leaveHousehold(state, stored)
  const pc = pcOf(state)
  const firstHand = c.aggressor === 'npc' ? '對方先動的手' : '你先動的手'
  const r = report(state, rec, [...todo.map((d) => DEED_TAG[d]), CHOICE_TAG[choice]])
  const lines: string[] = []

  // 處置之前：劫財、劫色
  if (todo.includes('rob')) {
    const money = withRng(state, (rng) => Math.round(rules.rob_money_per_level * rec.level * (0.5 + rng.next())))
    lines.push(`把被制伏的${rec.name}從頭到腳又搜了一遍，連藏起來的錢也翻了出來，拿走 ${formatMoney(money)}。`)
    r.changes.money_cc = money
  }
  if (todo.includes('violate')) {
    lines.push(`${pc.name}趁${rec.name}被制伏時強行佔有了對方。`)
    r.narration = { ...r.narration, length: 'medium', adult_scene: `${pc.name}在戰鬥中制伏了${rec.name}，趁對方無力反抗時強行與對方發生關係` }
  }
  // 處置
  if (choice === 'release') {
    // 對方攔路在先且未遭劫財／劫色，主角仁慈放過一馬：清掉敵對並欠你一份情；否則標記敵對
    if (c.aggressor === 'npc' && todo.length === 0) {
      delete stored.hostile
      ;(state.avoided ??= {})[rec.id] = state.time.day
      lines.push(`放過了${rec.name}。`)
      ensureRelationship(state, rec)
      addAffinity(state, r, rec.id, rules.release_affinity, '戰敗後被放過一馬')
      reconcileHostileBond(state, rec.id, 'acquaintance', '戰後寬赦結下人情')
    } else {
      stored.hostile = true
      ;(state.avoided ??= {})[rec.id] = state.time.day
      lines.push(`${todo.length ? '最後' : ''}放過了${rec.name}。`)
      if (c.aggressor === 'npc') {
        ensureRelationship(state, rec)
        addAffinity(state, r, rec.id, rules.release_affinity, '戰敗後被放過一馬')
      }
    }
  } else if (choice === 'execute') {
    stored.dead = true
    delete stored.at
    clearNpcMotion(state, rec.id)
    for (const roster of Object.values(state.rosters ?? {})) roster.members = roster.members.filter((x) => x !== rec.id)
    lines.push(`處決了被制伏的${rec.name}（${firstHand}）。`)
    // 不該發生（被制伏的人不能入隊），保險起見：死人不留在隊伍裡
    state.party = state.party.filter((m) => m.id !== rec.id || m.isPlayer)
  } else if (choice === 'abduct') {
    delete stored.hostile
    delete stored.at
    lines.push(`把被制伏的${rec.name}五花大綁帶入隊伍隨行（俘虜狀態，不參與戰鬥；${firstHand}）。`)
    const member = joinParty(state, rec, 'captive', r, { reason: '戰後綁走隨行', toPlayer: '戰敗被制伏後，被主角五花大綁強行帶走，處於無法參戰的俘虜狀態。' })
    member.nonCombatant = true
    member.hp = Math.max(1, Math.ceil(member.maxHp * 0.25))
    const i = r.party.findIndex((x) => x.id === member.id)
    if (i >= 0) r.party[i] = snapshot(member, undefined, pc)
    if (rec.id === 'npc_leia') {
      r.cg = [{ ...LEIA_CAPTIVE_CG }]
    }
  } else {
    delete stored.hostile
    lines.push(`把被制伏的${rec.name}收為奴隸（${firstHand}）。`)
    const member = joinParty(state, rec, 'slave', r, { reason: '戰後收為奴隸', toPlayer: '戰敗被制伏後，被主角收為奴隸。' })
    // 剛被打倒：只剩一口氣
    member.hp = 1
    const i = r.party.findIndex((x) => x.id === member.id)
    if (i >= 0) r.party[i] = snapshot(member, undefined, pc)
  }

  // 劫財、劫色的親密度放在處置之後才算：收為奴隸時先照入隊方式給初始親密度；處決的人不留關係
  if (todo.length && choice !== 'execute') {
    ensureRelationship(state, rec)
    for (const d of todo) addAffinity(state, r, rec.id, rules.affinity[d], d === 'rob' ? '被制伏後遭到搜刮' : '被制伏後遭到侵犯')
  }

  const k = captiveConsequence(state, choice, todo)
  if (k.alert || k.reputation) {
    const notes = consequences(state, r, [{ location: c.location, alert: k.alert, reputation: k.reputation + crimeReputation(state, rec) }])
    lines.push(...notes)
  }
  r.outcome.summary = lines.join('')
  if (todo.length) r.narration = { ...r.narration, length: 'medium', focus: ['先後順序：先' + todo.map((d) => DEED_TAG[d]).join('、') + `，再${CHOICE_TAG[choice] === '奴隸' ? '收為奴隸' : CHOICE_TAG[choice]}`] }
  const how = text.trim().slice(0, 400)
  if (how) {
    r.narration = { ...r.narration, player_intent: how }
    r.outcome.summary += `（${how.length > 40 ? `${how.slice(0, 40)}…` : how}）`
  }
  c.npcs = c.npcs.filter((x) => x !== id)
  if (!captiveRecords(state).length) delete state.captives
  // 處決了任務需要的角色：那個任務失敗
  if (choice === 'execute') failStoriesOnDeath(state, r)
  const committed = commitReport(state, r)
  refreshStoryMarkers(state)
  return committed
}

/** 判斷某個怪物 ID 是否屬於層主／世界／神話 BOSS（禁止被抓捕為俘虜或奴隸） */
export function isBossMonsterId(monsterId?: string): boolean {
  if (!monsterId) return false
  return isLayerBoss(monsterId) || isWorldBossEnemy(monsterId) || !!bossMechanicsRules.mythic_bosses[monsterId]
}

/** 判斷某個故事模式戰敗的怪物是否允許被抓捕為隨隊俘虜（一切怪物圖鑑魔物與 BOSS 皆禁止抓捕，僅真正的 NPC 角色可抓） */
export function isCapturableStoryMonster(_monsterId?: string): boolean {
  return false
}

/** 依名稱反查是否為層主／世界／神話 BOSS（兜底攔截舊存檔未帶 monster ID 的戰後條目） */
export function isBossEnemyName(name?: string): boolean {
  const clean = name?.trim()
  if (!clean) return false
  for (const def of Object.values(enemies)) {
    if (!isBossMonsterId(def.id)) continue
    if (def.name === clean || def.girl?.name === clean) return true
  }
  return false
}

/**
 * 故事模式戰勝後抓捕擊敗的敵對 NPC 為隨隊俘虜（滿隊亦可抓捕，不佔戰鬥名額）：
 * - 嚴格僅限真正的 NPC 角色（必須對應有效的 npcId，例如戰敗的敵對冒險者、劇情敵人 NPC）
 * - 若對象仍在 state.captives 中，直接走 resolveCaptive(abduct)
 * - 嚴格禁止抓捕一切地下城普通怪物、魔物、層主、世界／神話 BOSS
 */
export function captureStoryFoeAsCaptive(
  state: GameState,
  foe: { npcId?: string; name: string; level: number; race?: string; monster?: string },
): Report {
  if (state.combat) throw new Error('戰鬥中')
  if (isBossMonsterId(foe.monster) || isBossEnemyName(foe.name)) {
    throw new Error('層主與 BOSS 無法被抓為俘虜或奴隸')
  }
  if (!foe.npcId || foe.monster) {
    throw new Error('地下城怪物無法被抓為俘虜或奴隸，僅可抓捕戰敗的 NPC 角色')
  }
  if (state.captives?.npcs.includes(foe.npcId)) {
    return resolveCaptive(state, foe.npcId, 'abduct', '在地下城故事模式中制伏並綁走為俘虜')
  }
  if (state.party.some((m) => m.id === foe.npcId)) {
    throw new Error(`${foe.name}已經在隊伍裡了`)
  }
  const pc = pcOf(state)
  const existing = state.npcs?.[foe.npcId] ?? npcRecord(state, foe.npcId)
  if (!existing || existing.dead) {
    throw new Error('找不到可抓捕的 NPC 對象')
  }
  const rec: NpcRecord = state.npcs?.[existing.id] ?? registerNpc(state, { ...existing })
  delete rec.dead
  delete rec.hostile
  delete rec.at
  const r = report(state, rec, ['俘虜'])
  const member = joinParty(state, rec, 'captive', r, {
    reason: '地下城戰後抓捕隨行',
    toPlayer: '在地下城戰鬥中被擊敗制伏後，被主角五花大綁抓為隨隊俘虜（不參與戰鬥）。',
  })
  member.nonCombatant = true
  member.hp = Math.max(1, Math.ceil(member.maxHp * 0.25))
  const i = r.party.findIndex((x) => x.id === member.id)
  if (i >= 0) r.party[i] = snapshot(member, undefined, pc)
  r.outcome.summary = `在地下城戰後把被擊敗的${rec.name}五花大綁抓為隨隊俘虜（不佔戰鬥名額，滿隊亦可攜帶）。`
  const committed = commitReport(state, r)
  refreshStoryMarkers(state)
  return committed
}

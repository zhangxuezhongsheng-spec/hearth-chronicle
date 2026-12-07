// 主／副職業骨架 A 引擎（Phase 2）：
// - 主職業（天生唯一）決定底層成長框架，並天生啟動本命核心機制被動；唯一可學傳說／神話技能。
// - 副職業（單槽生效）：透過導師／任務解鎖多個副職，非戰鬥狀態可隨時切換 1 個生效副職，
//   同時啟動該副職的核心機制被動、自動授予該副職基礎技能，並隨參戰獨立累積熟練度。
// - 副職業技能學習品質紅線：最高為 epic，嚴禁透過副職學習 legendary / mythic 技能。

import { abilityQuality, carryLearned, loadoutCapsOf, recalc } from './character'
import {
  abilities, classDef, className, classPassiveDef, combatClasses, subClassRules,
  type AbilityDef, type ClassPassiveDef,
} from './data'
import { formatMoney } from './money'
import { commitReport } from './state'
import { baseReport } from './town'
import type { Character, GameState, Report } from './types'

/** 取得角色當前生效的核心被動所屬職業 id 列表（主職 + 生效副職，去重且跳過非戰鬥職業） */
export function activePassiveClasses(c: Pick<Character, 'class' | 'activeSubClass'>): string[] {
  const list: string[] = []
  if (c.class && classPassiveDef(c.class)) list.push(c.class)
  if (c.activeSubClass && c.activeSubClass !== c.class && classPassiveDef(c.activeSubClass)) {
    list.push(c.activeSubClass)
  }
  return list
}

/** 取得角色當前生效的全部核心機制被動定義 */
export function activePassivesOf(c: Pick<Character, 'class' | 'activeSubClass'>): { classId: string; role: 'main' | 'sub'; passive: ClassPassiveDef }[] {
  const out: { classId: string; role: 'main' | 'sub'; passive: ClassPassiveDef }[] = []
  const main = classPassiveDef(c.class)
  if (main) out.push({ classId: c.class, role: 'main', passive: main })
  if (c.activeSubClass && c.activeSubClass !== c.class) {
    const sub = classPassiveDef(c.activeSubClass)
    if (sub) out.push({ classId: c.activeSubClass, role: 'sub', passive: sub })
  }
  return out
}

/** 副職業熟練度文字階梯 */
export function subClassMasteryLabel(mastery: number): string {
  const m = Math.max(0, Math.min(subClassRules.mastery_max, Math.floor(mastery)))
  if (m >= 100) return '圓滿'
  if (m >= 70) return '大成'
  if (m >= 30) return '小成'
  return '初窺'
}

/** 角色能否學習某個能力（同時校驗主職權限與副職品質紅線：副職最高僅限 epic，禁止 legendary / mythic） */
export function canLearnAbilityByClass(c: Character, a: AbilityDef): { ok: boolean; via?: 'main' | 'sub'; reason?: string } {
  if (a.classes.includes(c.class)) return { ok: true, via: 'main' }
  const unlocked = c.unlockedSubClasses ?? []
  const matchedSub = unlocked.find((sub) => sub !== c.class && a.classes.includes(sub))
  if (!matchedSub) {
    return { ok: false, reason: `【${a.name}】不屬於主職業或任何已解鎖的副職業` }
  }
  const quality = abilityQuality(a)
  if (subClassRules.forbidden_qualities.includes(quality)) {
    return {
      ok: false,
      reason: `副職業最高僅可學習史詩（epic）品質技能，【${a.name}】為${quality === 'mythic' ? '神話' : '傳說'}級主職業專屬技能`,
    }
  }
  return { ok: true, via: 'sub' }
}

/** 取得某位角色可拜師解鎖的所有候選副職業 id（排除主職業與已解鎖副職） */
export function unlockableSubClassesFor(c: Character): string[] {
  const unlocked = new Set(c.unlockedSubClasses ?? [])
  return Object.keys(combatClasses).filter((id) => id !== c.class && !unlocked.has(id) && !!classPassiveDef(id))
}

/** 檢查解鎖副職業是否受阻；回傳 null 表示可以解鎖 */
export function unlockSubClassBlocked(
  state: GameState,
  memberId: string,
  classId: string,
  opts: { free?: boolean; ignoreLevel?: boolean } = {},
): string | null {
  if (state.combat) return '戰鬥中無法拜師解鎖副職業'
  const member = state.party.find((m) => m.id === memberId)
  if (!member) return '隊伍裡找不到這位角色'
  if (!combatClasses[classId] || !classPassiveDef(classId)) return '無效的副職業'
  if (member.class === classId) return '副職業不能與主職業相同'
  if (member.unlockedSubClasses?.includes(classId)) return `已經解鎖過【${className(classId)}】副職業`
  if (!opts.ignoreLevel && member.level < subClassRules.min_level) {
    return `需達 Lv.${subClassRules.min_level} 才可拜師解鎖副職業`
  }
  if (!opts.free && state.money_cc < subClassRules.unlock_cost_cc) {
    return `拜師費用不足（需要 ${formatMoney(subClassRules.unlock_cost_cc)}）`
  }
  return null
}

/**
 * 解鎖一個副職業：
 * - 自動記錄至 unlockedSubClasses 與 subClassMastery；
 * - 自動授予該副職業的基礎初始能力（受副職品質紅線保護，不重複加入）；
 * - 若尚無生效副職（或 autoEquip=true），自動裝備為當前生效副職。
 */
export function unlockSubClass(
  state: GameState,
  memberId: string,
  classId: string,
  opts: { free?: boolean; ignoreLevel?: boolean; autoEquip?: boolean; source?: string } = {},
): Report {
  const blocked = unlockSubClassBlocked(state, memberId, classId, opts)
  if (blocked) throw new Error(blocked)
  const member = state.party.find((m) => m.id === memberId)!
  const cost = opts.free ? 0 : subClassRules.unlock_cost_cc

  const list = (member.unlockedSubClasses ??= [])
  list.push(classId)
  const mastery = (member.subClassMastery ??= {})
  mastery[classId] = mastery[classId] ?? 0

  const autoEquip = opts.autoEquip ?? !member.activeSubClass
  if (autoEquip) member.activeSubClass = classId

  // 自動授予該副職業的基礎起始技能（遵守副職品質紅線，不重複）
  const cls = classDef(classId)
  const gained: { id: string; name: string; quality: ReturnType<typeof abilityQuality> }[] = []
  for (const abId of cls.start ?? []) {
    const a = abilities[abId]
    if (!a || member.abilities.includes(abId)) continue
    const q = abilityQuality(a)
    if (subClassRules.forbidden_qualities.includes(q)) continue
    member.abilities.push(abId)
    carryLearned(member, abId, loadoutCapsOf(member, state))
    gained.push({ id: abId, name: a.name, quality: q })
  }

  recalc(member)
  const passive = classPassiveDef(classId)!
  const skillText = gained.length ? `，並習得基礎能力：${gained.map((g) => `【${g.name}】`).join('、')}` : ''
  const equipText = autoEquip ? '，已設為當前生效副職' : ''
  const report = baseReport(state, 'action', 0)
  report.outcome.summary = `${member.name}${opts.source ? `透過${opts.source}` : '在導師指導下'}解鎖副職業【${cls.name}】，開啟核心機制被動【${passive.name}】${skillText}${equipText}。`
  if (cost > 0) report.changes.money_cc = -cost
  if (gained.length) {
    report.changes.skills_gained = gained.map((g) => ({ actor: member.id, skill: g.name, quality: g.quality, source: 'study' }))
  }
  report.narration = { length: 'short' }
  return commitReport(state, report)
}

/** 非戰鬥狀態切換生效副職業（傳入 null 則卸下副職業） */
export function equipSubClass(state: GameState, memberId: string, classId: string | null): Report {
  if (state.combat) throw new Error('戰鬥中無法切換副職業')
  const member = state.party.find((m) => m.id === memberId)
  if (!member) throw new Error('隊伍裡找不到這位角色')

  if (classId === null) {
    const prev = member.activeSubClass
    delete member.activeSubClass
    recalc(member)
    const report = baseReport(state, 'action', 0)
    report.outcome.summary = prev ? `${member.name}卸下了副職業【${className(prev)}】。` : `${member.name}目前未裝備副職業。`
    report.narration = { length: 'short' }
    return commitReport(state, report)
  }

  if (classId === member.class) throw new Error('不能將主職業設為副職業')
  if (!member.unlockedSubClasses?.includes(classId)) throw new Error(`尚未解鎖副職業【${className(classId)}】`)

  member.activeSubClass = classId
  recalc(member)
  const passive = classPassiveDef(classId)
  const report = baseReport(state, 'action', 0)
  report.outcome.summary = `${member.name}將生效副職業切換為【${className(classId)}】${passive ? `，啟動核心機制被動【${passive.name}】` : ''}。`
  report.narration = { length: 'short' }
  return commitReport(state, report)
}

/** 戰後為角色當前生效的副職業累積獨立熟練度，回傳實際增加量 */
export function awardSubClassMastery(member: Character, amount: number): number {
  const sub = member.activeSubClass
  if (!sub || sub === member.class || amount <= 0) return 0
  const map = (member.subClassMastery ??= {})
  const before = map[sub] ?? 0
  const after = Math.min(subClassRules.mastery_max, before + Math.floor(amount))
  map[sub] = after
  return after - before
}

// 5E 衍生子職業引擎（Lv.3 免費擇一進階，Lv.3 / Lv.7 / Lv.11 / Lv.15 里程碑解鎖，城鎮神殿／公會可付費轉修）：
// - 12 戰鬥主職業各自綁定專屬衍生子職業（嚴禁跨主職業選擇或跨職偷學他職技能）；
// - 每個子職業於 Lv.3 / Lv.7 / Lv.11 / Lv.15 提供階梯式靜態面板加成、戰鬥觸發特性與專屬能力自動授予；
// - 屬性推薦僅作為軟性契合度引導（✨ 高度契合），絕不卡死或鎖死進階資格；
// - 轉修同主職業其他子職業時，精準回收舊子職業自動授予的 `sc_*` 能力並授予新子職業已達等級的能力。

import { abilityQuality, attrsOf, carriedAbilities, carryLearned, countsForLoadout, isCantrip, loadoutCapsOf, recalc, slotMaxFor, type LoadoutCaps } from './character'
import {
  abilities, attrName, classDef, className, classes, locationById, mulResist, specialMapOfKey,
  subclassDef as dataSubclassDef, subclassesForClass, subclassRules,
  type AbilityDef, type AffinityMap, type AttrId, type Mods, type SubclassDef, type SubclassMilestoneDef,
} from './data'
import { formatMoney } from './money'
import { hashString } from './npcs'
import { isNoncombatant } from './party'
import { Rng } from './rng'
import { commitReport } from './state'
import { baseReport } from './town'
import type { Character, GameState, Report, SkillQuality } from './types'

// ---- 查詢與規則判定（純函式） ----

/** 列出指定主職業下全部可選的 5E 衍生子職業 */
export function listSubclassesForClass(classId: string): SubclassDef[] {
  return subclassesForClass(classId)
}

/** 依 ID 取得子職業定義（未命中回傳 undefined） */
export function subclassDef(id?: string): SubclassDef | undefined {
  return dataSubclassDef(id)
}

/** 取得子職業中文名稱（無效時回傳空字串） */
export function subclassName(id?: string): string {
  return dataSubclassDef(id)?.name ?? ''
}

/** 組合顯示「主職業 · 子職業」（未選或非本職時僅顯示主職業名，如「戰士 · 戰鬥大師」或「戰士」） */
export function formatClassWithSubclass(c: Pick<Character, 'class' | 'subclass'>): string {
  const base = className(c.class)
  const def = dataSubclassDef(c.subclass)
  if (!def || def.parentClass !== c.class) return base
  return `${base} · ${def.name}`
}

/** 判斷角色是否已達 Lv.3 且尚未選擇 5E 衍生子職業（自動跳過非戰鬥／營地後勤／俘虜） */
export function needsSubclassChoice(
  c: Pick<Character, 'class' | 'level' | 'subclass'> & Partial<Pick<Character, 'nonCombatant' | 'campOnly' | 'bond'>>,
): boolean {
  if (isNoncombatant(c)) return false
  if (c.subclass) return false
  if (c.level < subclassRules.unlock_level) return false
  return listSubclassesForClass(c.class).length > 0
}

/** 取得角色當前已解鎖的全部子職業里程碑（依等級升序，並校驗子職業屬於角色主職業） */
export function unlockedSubclassMilestones(c: Pick<Character, 'class' | 'level' | 'subclass'>): SubclassMilestoneDef[] {
  const def = dataSubclassDef(c.subclass)
  if (!def || def.parentClass !== c.class) return []
  return def.milestones
    .filter((m) => m.level <= c.level)
    .sort((a, b) => a.level - b.level)
}

/** 取得角色當前生效的全部子職業里程碑被動（等同 unlockedSubclassMilestones） */
export function activeSubclassPassives(c: Pick<Character, 'class' | 'level' | 'subclass'>): SubclassMilestoneDef[] {
  return unlockedSubclassMilestones(c)
}

/** 判斷角色或戰鬥單位是否已解鎖指定子職業的某等級里程碑 */
export function hasSubclassMilestone(
  c: { classId?: string; class?: string; level: number; subclass?: string } | null | undefined,
  subclassId: string,
  minLevel: number,
): boolean {
  if (!c || !c.subclass || c.subclass !== subclassId) return false
  const def = dataSubclassDef(c.subclass)
  if (!def) return false
  const cid = c.classId ?? c.class
  if (cid && def.parentClass !== cid) return false
  return c.level >= minLevel
}

/** 彙總角色已解鎖子職業里程碑帶來的常駐面板加成（併入 character.ts 的 combatBonuses 與 gearAffinities） */
export function subclassStaticBonuses(
  c: Pick<Character, 'class' | 'level' | 'subclass'>,
): { mods: Partial<Mods>; resist: AffinityMap; offense: AffinityMap } {
  const mods: Partial<Mods> = {}
  const resist: AffinityMap = {}
  const offense: AffinityMap = {}
  for (const m of unlockedSubclassMilestones(c)) {
    if (m.staticMods) {
      for (const [k, v] of Object.entries(m.staticMods)) {
        if (v) mods[k as keyof Mods] = (mods[k as keyof Mods] ?? 0) + v
      }
    }
    if (m.staticResist) mulResist(resist, m.staticResist)
    if (m.staticOffense) {
      for (const [k, v] of Object.entries(m.staticOffense)) {
        if (v) offense[k] = (offense[k] ?? 0) + v
      }
    }
  }
  return { mods, resist, offense }
}

const APTITUDE_THRESHOLD = 10

/**
 * 軟性屬性契合度提示（僅作構築參考與 ✨ 高度契合 標記，絕不硬性卡死或禁止選擇子職業）。
 */
export function subclassAptitudeStatus(
  c: Character,
  subclassId: string,
): { recommended: boolean; metAttrs: AttrId[]; missingAttrs: AttrId[]; hint: string } {
  const def = dataSubclassDef(subclassId)
  const rec = def?.recommendedAttrs ?? []
  if (!rec.length) {
    return {
      recommended: true,
      metAttrs: [],
      missingAttrs: [],
      hint: def?.requirementHint || '✨ 高度契合',
    }
  }
  const attrs = attrsOf(c)
  const metAttrs: AttrId[] = []
  const missingAttrs: AttrId[] = []
  for (const a of rec) {
    if (attrs[a] >= APTITUDE_THRESHOLD) metAttrs.push(a)
    else missingAttrs.push(a)
  }
  const recommended = missingAttrs.length === 0
  const hint = recommended
    ? '✨ 高度契合'
    : (def?.requirementHint || `建議關注：${missingAttrs.map((a) => attrName(a)).join('、')} ≥ ${APTITUDE_THRESHOLD}（僅作推薦參考，不限制進階）`)
  return { recommended, metAttrs, missingAttrs, hint }
}

// ---- 能力學習權限校驗（純 5E 本職＋衍生子職業鎖定） ----

/**
 * 校驗角色能否學習某項能力：
 * - 若 a.subclasses 有定義：必須主職符合 a.classes，且已選擇對應子職業（via: 'subclass'）；
 * - 否則：必須主職符合 a.classes（via: 'main'）；
 * 嚴禁跨主職業學習其他職業技能。
 */
export function canLearnAbilityByClass(
  c: Pick<Character, 'class' | 'subclass'>,
  a: AbilityDef,
): { ok: boolean; via?: 'main' | 'subclass'; reason?: string } {
  if (a.subclasses?.length) {
    if (!a.classes.includes(c.class)) {
      return { ok: false, reason: `【${a.name}】不屬於主職業【${className(c.class)}】` }
    }
    const reqNames = a.subclasses.map((id) => subclassName(id) || id).join('／')
    if (!c.subclass) {
      return { ok: false, reason: `【${a.name}】為進階子職業【${reqNames}】專屬能力，請先選擇子職業` }
    }
    if (!a.subclasses.includes(c.subclass)) {
      return { ok: false, reason: `【${a.name}】屬於其他子職業（${reqNames}）的專屬能力` }
    }
    return { ok: true, via: 'subclass' }
  }
  if (a.classes.includes(c.class)) return { ok: true, via: 'main' }
  return { ok: false, reason: `【${a.name}】不屬於主職業【${className(c.class)}】` }
}

// ---- 里程碑專屬技能自動授予（冪等）與回收 ----

function isSubclassAbility(member: Character, id: string): boolean {
  return id.startsWith('sc_') || !!abilities[id]?.subclasses?.length || !!member.subclassGrantedAbilities?.includes(id)
}

/**
 * 優先將子職業專屬里程碑技能裝備至戰鬥攜帶槽：
 * - 若已在攜帶槽中：當總技能數超過上限且尚未顯式建立 loadout 時，鎖定目前攜帶槽避免後續新增技能將其擠出；
 * - 若攜帶槽未滿：直接放入；
 * - 若攜帶槽已滿：優先淘汰最舊的非子職業、非職業起始基礎技能；若其餘皆為起始技能則淘汰最舊的非子職業技能；絕不淘汰其他子職業專屬技能。
 */
function prioritizeSubclassAbilityInLoadout(member: Character, abId: string, caps: LoadoutCaps): void {
  const starters = new Set(classDef(member.class)?.start ?? [])
  if (isCantrip(abId)) {
    if (caps.cantrip <= 0) return
    const carried = carriedAbilities(member, caps).filter(isCantrip)
    if (carried.includes(abId)) {
      if (!member.cantripLoadout && member.abilities.filter(isCantrip).length > caps.cantrip) {
        member.cantripLoadout = carried
      }
      return
    }
    if (carried.length < caps.cantrip) {
      member.cantripLoadout = [...carried, abId]
      return
    }
    let evictIdx = carried.findIndex((id) => !isSubclassAbility(member, id) && !starters.has(id))
    if (evictIdx < 0) evictIdx = carried.findIndex((id) => !isSubclassAbility(member, id))
    if (evictIdx >= 0) {
      const next = [...carried]
      next.splice(evictIdx, 1)
      next.push(abId)
      member.cantripLoadout = next
    }
    return
  }

  if (caps.main <= 0) return
  const carried = carriedAbilities(member, caps).filter(countsForLoadout)
  if (carried.includes(abId)) {
    if (!member.loadout && member.abilities.filter(countsForLoadout).length > caps.main) {
      member.loadout = carried
    }
    return
  }
  if (carried.length < caps.main) {
    member.loadout = [...carried, abId]
    return
  }
  let evictIdx = carried.findIndex((id) => !isSubclassAbility(member, id) && !starters.has(id))
  if (evictIdx < 0) evictIdx = carried.findIndex((id) => !isSubclassAbility(member, id))
  if (evictIdx >= 0) {
    const next = [...carried]
    next.splice(evictIdx, 1)
    next.push(abId)
    member.loadout = next
  }
}

/**
 * 根據角色當前 subclass 與 level，自動補齊所有已解鎖里程碑的 grantAbilities：
 * - 不重複加入 member.abilities；
 * - 同步記錄至 member.subclassGrantedAbilities（供轉修時精準回收）；
 * - 透過 carryLearned 自動納入戰鬥攜帶槽；若攜帶已滿且 prioritizeLoadout 為 true，優先替換最舊的非子職業基礎技能以裝備專屬技能。
 */
export function grantSubclassMilestoneAbilities(
  member: Character,
  state?: Pick<GameState, 'options'> | null,
  opts?: { prioritizeLoadout?: boolean; ensureAll?: boolean },
): { id: string; name: string; quality: SkillQuality }[] {
  const milestones = unlockedSubclassMilestones(member)
  if (!milestones.length) return []
  const gained: { id: string; name: string; quality: SkillQuality }[] = []
  const caps = loadoutCapsOf(member, state)
  const prioritizeLoadout = opts?.prioritizeLoadout ?? true
  const ensureAll = opts?.ensureAll ?? !member.loadout

  for (const m of milestones) {
    for (const abId of m.grantAbilities ?? []) {
      const a = abilities[abId]
      if (!a) continue
      if (!member.abilities.includes(abId)) {
        member.abilities.push(abId)
        const granted = (member.subclassGrantedAbilities ??= [])
        if (!granted.includes(abId)) granted.push(abId)
        const carried = carryLearned(member, abId, caps)
        if (!carried && prioritizeLoadout) {
          prioritizeSubclassAbilityInLoadout(member, abId, caps)
        }
        gained.push({ id: abId, name: a.name, quality: abilityQuality(a) })
      } else {
        if (a.subclasses?.length && member.subclass && a.subclasses.includes(member.subclass)) {
          const granted = (member.subclassGrantedAbilities ??= [])
          if (!granted.includes(abId)) granted.push(abId)
        }
        if (prioritizeLoadout && ensureAll) {
          prioritizeSubclassAbilityInLoadout(member, abId, caps)
        }
      }
    }
  }
  return gained
}

/** 精準回收角色由子職業授予的能力（保留所有主職、秘籍、事件與色情能力），並同步清理攜帶槽與進化記錄 */
export function revokeSubclassAbilities(member: Character, nextSubclassId?: string): string[] {
  const toRemove = new Set<string>(member.subclassGrantedAbilities ?? [])
  // 若有明確標註為舊子職業專屬的能力（且不屬於新子職業），亦一併回收
  for (const abId of member.abilities) {
    const a = abilities[abId]
    if (a?.subclasses?.length && (!nextSubclassId || !a.subclasses.includes(nextSubclassId))) {
      toRemove.add(abId)
    }
  }
  if (toRemove.size > 0) {
    member.abilities = member.abilities.filter((id) => !toRemove.has(id))
    if (member.loadout) member.loadout = member.loadout.filter((id) => !toRemove.has(id))
    if (member.cantripLoadout) member.cantripLoadout = member.cantripLoadout.filter((id) => !toRemove.has(id))
    if (member.hiddenAbilities) member.hiddenAbilities = member.hiddenAbilities.filter((id) => !toRemove.has(id))
    if (member.evolvedSkills) {
      for (const id of toRemove) delete member.evolvedSkills[id]
      if (!Object.keys(member.evolvedSkills).length) delete member.evolvedSkills
    }
  }
  delete member.subclassGrantedAbilities
  return [...toRemove]
}

/** 清除角色當前子職業並精準回收其授予能力（供神殿洗點可選重置或遷移清理使用） */
export function clearSubclass(member: Character): string[] {
  const removed = revokeSubclassAbilities(member)
  delete member.subclass
  delete member.subclassChosenAt
  const maxSlots = slotMaxFor(member.class, member.level, attrsOf(member), undefined).length
  if (Array.isArray(member.slotsUsed) && member.slotsUsed.length > maxSlots) {
    member.slotsUsed = member.slotsUsed.slice(0, maxSlots)
  }
  recalc(member)
  return removed
}

// ---- 玩家行動：Lv.3 免費覺醒子職業 & 城鎮神殿／公會付費轉修 ----

/** 判斷目前是否處於城鎮／安全聚落區域（可進行子職業轉修） */
function isInSettlementSafeArea(state: GameState): boolean {
  if (state.road) return false
  const loc = locationById(state.location)
  if (loc.type === 'dungeon') return false
  const area = state.position?.area
  if (area) {
    if (area.startsWith('side/') || area.includes('/layer_') || area.endsWith('/outskirts')) return false
    if (area.startsWith('sm/') && !specialMapOfKey(area)?.peaceful) return false
  }
  return true
}

/** 檢查初次選擇進階子職業是否受阻；回傳 null 表示可免費覺醒（任何非戰鬥狀態皆可） */
export function subclassChoiceBlocked(
  state: GameState,
  memberId: string,
  subclassId: string,
  opts: { ignoreLevel?: boolean } = {},
): string | null {
  if (state.combat) return '戰鬥中無法選擇進階子職業'
  const member = state.party.find((m) => m.id === memberId)
  if (!member) return '隊伍裡找不到這位角色'
  if (isNoncombatant(member)) return '非戰鬥人員無法選擇進階子職業'
  const def = dataSubclassDef(subclassId)
  if (!def) return '無效的子職業'
  if (def.parentClass !== member.class) {
    return `【${def.name}】屬於【${className(def.parentClass)}】的衍生子職業，無法跨職選擇`
  }
  if (member.subclass) {
    return `已覺醒子職業【${subclassName(member.subclass) || member.subclass}】，如需更換請前往城鎮神殿或公會轉修`
  }
  if (!opts.ignoreLevel && member.level < subclassRules.unlock_level) {
    return `需達 Lv.${subclassRules.unlock_level} 才可覺醒進階子職業`
  }
  return null
}

/**
 * Lv.3 免費覺醒本命職業的 5E 衍生子職業：
 * - 初次覺醒完全免費（0 cc），任何非戰鬥狀態下皆可執行；
 * - 自動補齊角色目前等級已達標的全部里程碑專屬技能（例如 Lv.15 老角色一次領齊 Lv.3/7/11/15）；
 * - 呼叫 recalc(member) 並提交乾淨的冒險日誌 Report。
 */
export function chooseSubclass(
  state: GameState,
  memberId: string,
  subclassId: string,
  opts: { ignoreLevel?: boolean; source?: string } = {},
): Report {
  const blocked = subclassChoiceBlocked(state, memberId, subclassId, opts)
  if (blocked) throw new Error(blocked)
  const member = state.party.find((m) => m.id === memberId)!
  const def = dataSubclassDef(subclassId)!

  member.subclass = subclassId
  member.subclassChosenAt = { level: member.level, day: state.time.day }
  const gained = grantSubclassMilestoneAbilities(member, state, { prioritizeLoadout: true })
  recalc(member)

  const milestones = unlockedSubclassMilestones(member)
  const msText = milestones.length ? `，解鎖里程碑：${milestones.map((m) => `【${m.name}】`).join('、')}` : ''
  const skillText = gained.length ? `，並習得專屬能力：${gained.map((g) => `【${g.name}】`).join('、')}` : ''
  const srcText = opts.source ? `透過${opts.source}` : ''

  const report = baseReport(state, 'action', 0)
  report.outcome.summary = `${member.name}${srcText}以【${className(member.class)}】本命之道覺醒進階子職業【${def.name}】（${def.title}）${msText}${skillText}。`
  report.outcome.tags = ['子職業覺醒']
  if (gained.length) {
    report.changes.skills_gained = gained.map((g) => ({
      actor: member.id,
      skill: g.name,
      quality: g.quality,
      source: 'level_up',
    }))
  }
  report.narration = { length: 'short' }
  return commitReport(state, report)
}

/** 計算轉修子職業費用：依等級線性計算並夾在 [retrain_cost_min_cc, retrain_cost_max_cc]（預設 100..600 cc） */
export function retrainSubclassCost(member: Pick<Character, 'level'>): number {
  const minCc = subclassRules.retrain_cost_min_cc ?? 100
  const maxCc = subclassRules.retrain_cost_max_cc ?? 600
  const perLv = subclassRules.retrain_cost_per_level_cc ?? 40
  return Math.min(maxCc, Math.max(minCc, Math.max(1, member.level) * perLv))
}

/** 檢查轉修同主職業其他子職業是否受阻；回傳 null 表示可轉修 */
export function retrainSubclassBlocked(
  state: GameState,
  memberId: string,
  newSubclassId: string,
  opts: { free?: boolean; ignoreTown?: boolean } = {},
): string | null {
  if (state.combat) return '戰鬥中無法轉修子職業'
  if (!opts.ignoreTown && !isInSettlementSafeArea(state)) {
    return '需身處城鎮或安全聚落才能轉修子職業'
  }
  const member = state.party.find((m) => m.id === memberId)
  if (!member) return '隊伍裡找不到這位角色'
  if (isNoncombatant(member)) return '非戰鬥人員無法轉修子職業'
  if (!member.subclass) return '尚未選擇進階子職業，可直接免費覺醒'
  const def = dataSubclassDef(newSubclassId)
  if (!def) return '無效的目標子職業'
  if (def.parentClass !== member.class) {
    return `【${def.name}】屬於【${className(def.parentClass)}】，無法跨主職業轉修`
  }
  if (newSubclassId === member.subclass) {
    return `目前已修習子職業【${def.name}】`
  }
  const cost = opts.free ? 0 : retrainSubclassCost(member)
  if (cost > 0 && state.money_cc < cost) {
    return `轉修費用不足（需要 ${formatMoney(cost)}）`
  }
  return null
}

/**
 * 於城鎮神殿／公會付費轉修同主職業的另一個 5E 衍生子職業：
 * - 精準回收舊子職業自動授予的能力（保留所有主職／秘籍／事件能力）；
 * - 切換至新子職業並授予已達等級的里程碑能力；
 * - 截斷越界法術環 slotsUsed，推進 retrain_hours 小時並扣除轉修費用。
 */
export function retrainSubclass(
  state: GameState,
  memberId: string,
  newSubclassId: string,
  opts: { free?: boolean; ignoreTown?: boolean } = {},
): Report {
  const blocked = retrainSubclassBlocked(state, memberId, newSubclassId, opts)
  if (blocked) throw new Error(blocked)
  const member = state.party.find((m) => m.id === memberId)!
  const prevId = member.subclass!
  const prevName = subclassName(prevId) || prevId
  const nextDef = dataSubclassDef(newSubclassId)!
  const cost = opts.free ? 0 : retrainSubclassCost(member)
  const hours = subclassRules.retrain_hours ?? 4

  revokeSubclassAbilities(member, newSubclassId)
  member.subclass = newSubclassId
  member.subclassChosenAt = { level: member.level, day: state.time.day }
  const gained = grantSubclassMilestoneAbilities(member, state, { prioritizeLoadout: true })

  // 若舊子職業為 1/3 施法者而新子職業不是，安全截斷殘留法術環記錄
  const maxSlots = slotMaxFor(member.class, member.level, attrsOf(member), member.subclass).length
  if (Array.isArray(member.slotsUsed) && member.slotsUsed.length > maxSlots) {
    member.slotsUsed = member.slotsUsed.slice(0, maxSlots)
  }
  recalc(member)

  const milestones = unlockedSubclassMilestones(member)
  const msText = milestones.length ? `，解鎖里程碑：${milestones.map((m) => `【${m.name}】`).join('、')}` : ''
  const skillText = gained.length ? `，並習得專屬能力：${gained.map((g) => `【${g.name}】`).join('、')}` : ''
  const costText = cost > 0 ? `（花費 ${formatMoney(cost)}、歷時 ${hours} 小時）` : `（歷時 ${hours} 小時）`

  const report = baseReport(state, 'action', hours)
  report.outcome.summary = `${member.name}完成流派轉修，從【${prevName}】轉入【${nextDef.name}】（${nextDef.title}）${msText}${skillText}${costText}。`
  report.outcome.tags = ['子職業轉修']
  if (cost > 0) report.changes.money_cc = -cost
  if (gained.length) {
    report.changes.skills_gained = gained.map((g) => ({
      actor: member.id,
      skill: g.name,
      quality: g.quality,
      source: 'study',
    }))
  }
  report.narration = { length: 'short' }
  return commitReport(state, report)
}

// ---- NPC 確定性加權子職業分配 ----

/** 依 npcWeight 加權抽取一個衍生子職業（供 NPC 生成與舊檔遷移使用） */
export function pickWeightedSubclass(
  classId: string,
  rng?: { pick?: <T>(arr: T[]) => T; next?: () => number } | number,
  seedKey?: string,
): SubclassDef | undefined {
  const candidates = listSubclassesForClass(classId)
  if (!candidates.length) return undefined
  if (candidates.length === 1) return candidates[0]

  let rollVal: number
  if (typeof rng === 'number') {
    rollVal = new Rng(rng).next()
  } else if (rng && typeof rng.next === 'function') {
    rollVal = rng.next()
  } else if (rng && typeof rng.pick === 'function') {
    return rng.pick(candidates)
  } else {
    rollVal = new Rng(hashString(seedKey || classId)).next()
  }

  const weights = candidates.map((s) => Math.max(0.01, s.npcWeight ?? 1))
  const total = weights.reduce((sum, w) => sum + w, 0)
  let r = Math.max(0, Math.min(0.999999, rollVal)) * total
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i]!
    if (r <= 0) return candidates[i]
  }
  return candidates[candidates.length - 1]
}

/**
 * 為 Lv.3+ 戰鬥 NPC 穩定分配 5E 衍生子職業並自動授予已達標里程碑能力：
 * - 若角色已有合法本職子職業，保留並冪等補齊里程碑技能；
 * - 若傳入 preferred 且合法（parentClass === c.class），優先採用；
 * - 否則依 npcWeight 加權確定性抽取。
 */
export function assignNpcSubclass(
  c: Character,
  rng?: { pick?: <T>(arr: T[]) => T; next?: () => number } | number,
  preferred?: string,
): string | undefined {
  if (isNoncombatant(c) || classes[c.class]?.noncombat) return undefined
  if (c.subclass) {
    const cur = dataSubclassDef(c.subclass)
    if (cur && cur.parentClass === c.class) {
      grantSubclassMilestoneAbilities(c, undefined, { prioritizeLoadout: true, ensureAll: true })
      return c.subclass
    }
    delete c.subclass
    delete c.subclassChosenAt
    delete c.subclassGrantedAbilities
  }
  if (c.level < subclassRules.unlock_level) return undefined

  const prefDef = preferred ? dataSubclassDef(preferred) : undefined
  if (prefDef && prefDef.parentClass === c.class) {
    c.subclass = prefDef.id
    grantSubclassMilestoneAbilities(c, undefined, { prioritizeLoadout: true, ensureAll: true })
    return c.subclass
  }

  const chosen = pickWeightedSubclass(c.class, rng, c.id)
  if (!chosen) return undefined
  c.subclass = chosen.id
  grantSubclassMilestoneAbilities(c, undefined, { prioritizeLoadout: true, ensureAll: true })
  return c.subclass
}

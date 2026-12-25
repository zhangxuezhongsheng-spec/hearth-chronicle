// Phase 3：實戰熟練度累計 + 玩家自定義技能進化引擎
// - 基礎技能（unlock <= 10）、低中環法術（circle <= 5）與戲法在戰鬥中反覆施放累積熟練度；
// - 達 1 階（60）與 2 階（150）門檻後，玩家按嚴格詞條預算（每階 3 點、互斥組與疊加上限防超模）自主改造技能；
// - 進化紀錄僅保存輕量 JSON（tier / customName / affixes），戰鬥與 UI 透過純函式 resolveEvolvedAbility 即時合成標準 AbilityDef，絕不污染全域靜態技能表。

import {
  abilities, combatRules, evolutionAffixById, skillTrackRules,
  type AbilityDef, type ApplyDef, type EvolutionAffixDef,
} from './data'
import { commitReport } from './state'
import { baseReport } from './town'
import type { Character, EvolvedSkillRecord, GameState, Report } from './types'

const round2 = (n: number) => Math.round(n * 100) / 100

/** 判斷某項能力是否屬於可累積熟練度與自定義進化的基礎技能／戲法 */
export function isEvolvableAbility(a: AbilityDef | undefined): boolean {
  if (!a) return false
  const hasPlayerClass = a.classes.some((c) => c !== 'monster' && c !== 'lewd')
  if (!hasPlayerClass || a.classes.includes('lewd')) return false
  if (a.type === 'cantrip') return true
  const t = skillTrackRules.tracks
  if (a.type === 'skill') return (a.unlock ?? 1) <= t.base_max_level
  if (a.type === 'spell') return (a.circle ?? 1) <= t.base_max_circle
  return false
}

export interface SkillEvolutionStatus {
  evolvable: boolean
  mastery: number
  currentTier: 0 | 1 | 2
  nextTier: 1 | 2 | null
  nextThreshold: number | null
  ready: boolean
  budgetForNext: number
  totalBudgetCap: number
  record?: EvolvedSkillRecord
}

/** 判斷某技能在下一階是否仍存在至少 1 條可在預算內選取的合法詞條（避免僅能升級 1 次的技能在升級後仍誤跳提示） */
export function hasSelectableAffixForTier(
  base: AbilityDef | undefined,
  existingAffixes: string[],
  budget = skillTrackRules.evolution.budget_per_tier,
): boolean {
  if (!base) return false
  return candidateAffixesFor(base, existingAffixes).some((affix) => affix.cost <= budget)
}

/** 查詢角色某項能力的熟練度與進化狀態 */
export function evolutionStatusOf(c: Pick<Character, 'skillMastery' | 'evolvedSkills'>, abilityId: string): SkillEvolutionStatus {
  const base = abilities[abilityId]
  const evo = c.evolvedSkills?.[abilityId]
  const currentTier: 0 | 1 | 2 = evo ? evo.tier : 0
  const mastery = Math.max(0, Math.floor(c.skillMastery?.[abilityId] ?? 0))
  const cfg = skillTrackRules.evolution
  const existing = evo?.affixes ?? []
  const canPickMore = !!base && hasSelectableAffixForTier(base, existing, cfg.budget_per_tier)
  if (!isEvolvableAbility(base) || (currentTier === 0 && !canPickMore)) {
    return {
      evolvable: false, mastery, currentTier, nextTier: null, nextThreshold: null,
      ready: false, budgetForNext: 0, totalBudgetCap: currentTier * cfg.budget_per_tier, record: evo,
    }
  }
  const nextTier: 1 | 2 | null = currentTier < cfg.max_tier && canPickMore ? ((currentTier + 1) as 1 | 2) : null
  const nextThreshold = nextTier ? cfg.tier_thresholds[nextTier - 1]! : null
  const ready = nextTier !== null && nextThreshold !== null && mastery >= nextThreshold
  return {
    evolvable: true,
    mastery,
    currentTier,
    nextTier,
    nextThreshold,
    ready,
    budgetForNext: nextTier ? cfg.budget_per_tier : 0,
    totalBudgetCap: (nextTier ?? currentTier) * cfg.budget_per_tier,
    record: evo,
  }
}

/** 列出角色身上所有已達熟練度門檻、等待玩家自定義進化的技能 id */
export function pendingEvolutionsOf(c: Pick<Character, 'abilities' | 'skillMastery' | 'evolvedSkills'>): string[] {
  return c.abilities.filter((id) => evolutionStatusOf(c, id).ready)
}

/** 計算技能基礎 AP（供迅捷手法詞條校驗用） */
function baseApOf(a: AbilityDef): number {
  if (a.type === 'cantrip') return 0
  if (a.ap !== undefined) return a.ap
  if (a.type === 'spell') return combatRules.action_costs.spell_by_circle[(a.circle ?? 1) - 1] ?? 2
  return 2
}

/** 計算技能帶有的回 AP 總額（避免迅捷手法把回 AP 技壓成 0 淨耗無限連擊） */
function abilityApReturnOf(a: AbilityDef): number {
  return (a.ap_gain ?? 0) + (a.ap_gain_on_hit ?? 0)
}

/** 判斷某條改造詞條是否適用於此技能 */
export function affixFitsAbility(base: AbilityDef, affix: EvolutionAffixDef): boolean {
  if ((affix.ap_delta ?? 0) < 0 && abilityApReturnOf(base) > 0) return false
  const hasDamage = !!base.damage?.length
  const isOffensive = hasDamage || base.target === 'enemy' || base.target === 'all_enemies' || base.target === 'random_enemies'
  switch (affix.requires) {
    case 'any': return true
    case 'damage': return hasDamage
    case 'attack': return base.resolve === 'attack'
    case 'offensive': return isOffensive
    case 'single_attack_damage':
      return base.resolve === 'attack' && hasDamage && base.target === 'enemy' && !base.aoe && (base.hits ?? 1) <= 2
    case 'ap_ge_2':
      return base.type !== 'cantrip' && baseApOf(base) >= 2
    case 'ranged_or_melee':
      return (base.range ?? 1) >= 1 && base.target !== 'self'
    case 'heal':
      return !!base.heal
    case 'has_apply':
      return !!base.apply?.some((a) => (a.turns ?? 0) >= 1)
    default: return false
  }
}

/** 列出指定技能可選的全部詞條（含已選次數與互斥衝突判斷） */
export function candidateAffixesFor(base: AbilityDef, existingAffixes: string[] = []): EvolutionAffixDef[] {
  return skillTrackRules.evolution.affixes.filter((affix) => {
    if (!affixFitsAbility(base, affix)) return false
    const usedCount = existingAffixes.filter((id) => id === affix.id).length
    if (usedCount >= affix.max_stacks) return false
    if (affix.group) {
      const groupUsed = existingAffixes.some((id) => evolutionAffixById[id]?.group === affix.group)
      if (groupUsed) return false
    }
    return true
  })
}

/** 嚴格校驗玩家的詞條選擇（防超模預算、疊加上限、互斥組與技能相容性） */
export function validateEvolutionSelection(
  base: AbilityDef,
  existingAffixes: string[],
  newAffixes: string[],
  targetTier: 1 | 2,
): { ok: boolean; reason?: string; spentNew: number; spentTotal: number } {
  const cfg = skillTrackRules.evolution
  if (!newAffixes.length) {
    return { ok: false, reason: '請至少選擇 1 條改造詞條', spentNew: 0, spentTotal: 0 }
  }
  const budgetThisTier = cfg.budget_per_tier
  const totalBudget = targetTier * cfg.budget_per_tier
  const countMap = new Map<string, number>()
  const groupSet = new Set<string>()

  let spentExisting = 0
  for (const id of existingAffixes) {
    const def = evolutionAffixById[id]
    if (!def) continue
    spentExisting += def.cost
    countMap.set(id, (countMap.get(id) ?? 0) + 1)
    if (def.group) groupSet.add(def.group)
  }

  let spentNew = 0
  for (const id of newAffixes) {
    const def = evolutionAffixById[id]
    if (!def) return { ok: false, reason: `未知的進化詞條：${id}`, spentNew, spentTotal: spentExisting + spentNew }
    if (!affixFitsAbility(base, def)) {
      return { ok: false, reason: `詞條【${def.name}】不適用於【${base.name}】`, spentNew, spentTotal: spentExisting + spentNew }
    }
    const nextCount = (countMap.get(id) ?? 0) + 1
    if (nextCount > def.max_stacks) {
      return { ok: false, reason: `詞條【${def.name}】最多只能選擇 ${def.max_stacks} 次`, spentNew, spentTotal: spentExisting + spentNew }
    }
    if (def.group && groupSet.has(def.group)) {
      return { ok: false, reason: `詞條【${def.name}】與同類型詞條互斥，不能重複疊加`, spentNew, spentTotal: spentExisting + spentNew }
    }
    countMap.set(id, nextCount)
    if (def.group) groupSet.add(def.group)
    spentNew += def.cost
  }

  if (spentNew > budgetThisTier) {
    return { ok: false, reason: `本階改造預算上限為 ${budgetThisTier} 點（目前已選 ${spentNew} 點）`, spentNew, spentTotal: spentExisting + spentNew }
  }
  if (spentExisting + spentNew > totalBudget) {
    return { ok: false, reason: `累計改造總預算超過上限 ${totalBudget} 點`, spentNew, spentTotal: spentExisting + spentNew }
  }
  return { ok: true, spentNew, spentTotal: spentExisting + spentNew }
}

/** 依自定義進化紀錄純函式動態合成標準 AbilityDef（不改動全域 abilities） */
export function resolveEvolvedAbility(base: AbilityDef, evo?: EvolvedSkillRecord): AbilityDef {
  if (!evo || !evo.affixes.length) return base

  const out: AbilityDef = {
    ...base,
    ...(base.damage ? { damage: base.damage.map((d) => ({ ...d })) } : {}),
    ...(base.apply ? { apply: base.apply.map((a) => ({ ...a })) } : {}),
    ...(base.heal ? { heal: { ...base.heal } } : {}),
  }
  const baseApplyCount = out.apply?.length ?? 0

  const affixNames: string[] = []
  for (const id of evo.affixes) {
    const def = evolutionAffixById[id]
    if (!def) continue
    affixNames.push(def.name)

    if (def.extra_damage) {
      ;(out.damage ??= []).push({ dice: def.extra_damage.dice, type: def.extra_damage.type })
    }
    if (def.hits_delta) {
      out.hits = (out.hits ?? 1) + def.hits_delta
    }
    if (def.mult_factor) {
      out.mult = round2((out.mult ?? 1) * def.mult_factor)
    }
    if (def.mult_delta) {
      out.mult = round2((out.mult ?? 1) + def.mult_delta)
    }
    if (def.hit_delta) {
      out.hit = (out.hit ?? 0) + def.hit_delta
    }
    if (def.crit_delta) {
      out.crit = (out.crit ?? 0) + def.crit_delta
    }
    if (def.apply) {
      const mappedOn: ApplyDef['on'] =
        def.apply.on === 'always' ? 'always'
        : out.resolve === 'save' ? 'fail'
        : out.resolve === 'auto' ? 'always'
        : 'hit'
      ;(out.apply ??= []).push({ ...def.apply, on: mappedOn })
    }
    if (def.apply_turns_delta && out.apply && baseApplyCount > 0) {
      for (let i = 0; i < baseApplyCount; i++) {
        const entry = out.apply[i]
        if (entry && (entry.turns ?? 0) >= 1) {
          entry.turns = entry.turns + def.apply_turns_delta
        }
      }
    }
    if (def.lifesteal_delta) {
      out.lifesteal = round2((out.lifesteal ?? 0) + def.lifesteal_delta)
    }
    if (def.ap_delta && out.type !== 'cantrip') {
      const apReturn = abilityApReturnOf(base)
      const minAp = def.ap_delta < 0 && apReturn > 0 ? Math.max(2, apReturn + 1) : 1
      out.ap = Math.max(minAp, baseApOf(out) + def.ap_delta)
    }
    if (def.range_delta) {
      out.range = (out.range ?? 1) + def.range_delta
    }
    if (def.heal_flat_bonus && out.heal) {
      out.heal.flat = (out.heal.flat ?? 0) + def.heal_flat_bonus
    }
  }

  const defaultSuffix = evo.tier >= 2 ? '・極' : '・改'
  const cleanCustom = evo.customName?.trim().slice(0, 16)
  out.name = cleanCustom || `${base.name}${defaultSuffix}`
  if (affixNames.length) {
    out.desc = `${base.desc}【自定義進化 Lv.${evo.tier}：${affixNames.join('、')}】`
  }
  return out
}

/** 取得角色某項技能的最終定義（若已進化則回傳合成後的自定義技能） */
export function resolvedAbilityOf(c: Pick<Character, 'evolvedSkills'> | undefined, abilityId: string): AbilityDef {
  const base = abilities[abilityId]
  if (!base) throw new Error(`unknown ability: ${abilityId}`)
  const evo = c?.evolvedSkills?.[abilityId]
  return evo ? resolveEvolvedAbility(base, evo) : base
}

/** 玩家執行技能自定義進化：校驗熟練度與詞條預算，寫入存檔結構並提交戰報 */
export function evolveSkill(
  state: GameState,
  memberId: string,
  abilityId: string,
  newAffixes: string[],
  customName?: string,
): Report {
  if (state.combat) throw new Error('戰鬥中無法進行技能進化')
  const member = state.party.find((m) => m.id === memberId)
  if (!member) throw new Error('隊伍裡找不到這位角色')
  if (!member.abilities.includes(abilityId)) throw new Error('角色尚未習得此能力')
  const base = abilities[abilityId]
  if (!base) throw new Error(`未知的能力：${abilityId}`)

  const status = evolutionStatusOf(member, abilityId)
  if (!status.evolvable) throw new Error('此能力不支援自定義進化')
  if (!status.nextTier || !status.ready) {
    throw new Error(
      status.nextThreshold
        ? `熟練度不足（目前 ${status.mastery} / ${status.nextThreshold}）`
        : '此能力已達最高進化階數',
    )
  }

  const prev = member.evolvedSkills?.[abilityId]
  const existing = prev?.affixes ?? []
  const check = validateEvolutionSelection(base, existing, newAffixes, status.nextTier)
  if (!check.ok) throw new Error(check.reason)

  const trimmedName = customName?.trim().slice(0, 16) || prev?.customName
  const nextRecord: EvolvedSkillRecord = {
    tier: status.nextTier,
    ...(trimmedName ? { customName: trimmedName } : {}),
    affixes: [...existing, ...newAffixes],
  }
  ;(member.evolvedSkills ??= {})[abilityId] = nextRecord
  const evolved = resolveEvolvedAbility(base, nextRecord)
  const affixNames = newAffixes.map((id) => evolutionAffixById[id]?.name ?? id).join('、')

  const report = baseReport(state, 'action', 0)
  report.outcome.summary = `${member.name}將【${base.name}】自定義進化為【${evolved.name}】（第 ${nextRecord.tier} 階），注入詞條：${affixNames}！`
  report.narration = { length: 'short' }
  return commitReport(state, report)
}

/** 戰後寫回本場戰鬥累積的技能熟練度，回傳此次「新達成進化門檻」的能力 id 列表 */
export function awardSkillMastery(member: Character, gains: Record<string, number> | undefined): string[] {
  if (!gains) return []
  const newlyReady: string[] = []
  const map = (member.skillMastery ??= {})
  for (const [id, delta] of Object.entries(gains)) {
    if (delta <= 0 || !member.abilities.includes(id)) continue
    const base = abilities[id]
    if (!isEvolvableAbility(base)) continue
    const wasReady = evolutionStatusOf(member, id).ready
    map[id] = Math.min(999, (map[id] ?? 0) + Math.floor(delta))
    const nowReady = evolutionStatusOf(member, id).ready
    if (!wasReady && nowReady) newlyReady.push(id)
  }
  return newlyReady
}

/** 存檔讀取時清洗不合法的技能進化紀錄（防版本更迭或手改存檔） */
export function sanitizeEvolvedSkills(c: Character) {
  if (c.skillMastery) {
    const clean: Record<string, number> = {}
    for (const [id, v] of Object.entries(c.skillMastery)) {
      if (abilities[id] && Number.isFinite(v) && v > 0) clean[id] = Math.min(999, Math.floor(v))
    }
    if (Object.keys(clean).length) c.skillMastery = clean
    else delete c.skillMastery
  }
  if (c.evolvedSkills) {
    const clean: Record<string, EvolvedSkillRecord> = {}
    for (const [id, rec] of Object.entries(c.evolvedSkills)) {
      const base = abilities[id]
      if (!base || !isEvolvableAbility(base) || !rec || !Array.isArray(rec.affixes)) continue
      const tier: 1 | 2 = rec.tier >= 2 ? 2 : 1
      const validAffixes = rec.affixes.filter((aId) => !!evolutionAffixById[aId] && affixFitsAbility(base, evolutionAffixById[aId]!))
      if (!validAffixes.length) continue
      const name = typeof rec.customName === 'string' && rec.customName.trim() ? rec.customName.trim().slice(0, 16) : undefined
      clean[id] = { tier, ...(name ? { customName: name } : {}), affixes: validAffixes }
    }
    if (Object.keys(clean).length) c.evolvedSkills = clean
    else delete c.evolvedSkills
  }
}

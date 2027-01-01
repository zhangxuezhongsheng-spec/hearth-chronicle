// Phase 3：技能三軌分流引擎
// 1. 基礎入門池（1–10 級升級三選一）：非戲法、unlock <= 10 的戰技與 circle <= 5 的低環法術；
// 2. 導師高階傳授表（城鎮導師體系）：中高階戰技（unlock >= 6）與中高環法術（circle >= 3），同時受 5E 主職業與衍生子職業權限保護；
// 3. 秘籍戲法池（《XX秘籍》）：全部 18 種戲法透過商店、寶箱與怪物掉落取得，任何戰鬥職業皆可研讀習得。

import { abilityQuality, carryLearned, lifeTier, loadoutCapsOf, maxCircle } from './character'
import {
  abilities, cantripTomeDef, cantripTomeName, className, progression, skillTrackRules,
  type AbilityDef, type EnemyDef, type MentorSchoolDef, type ShopType,
} from './data'
import { formatMoney } from './money'
import { isNoncombatant } from './party'
import type { Rng } from './rng'
import { commitReport } from './state'
import { canLearnAbilityByClass, subclassDef, subclassName } from './subclasses'
import { baseReport } from './town'
import type { Character, Deal, GameState, Report, SkillQuality } from './types'

const QUALITY_ORDER: SkillQuality[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']

/** 判斷一項能力屬於「軌 1：1–10 級基礎入門池」 */
export function isBaseTrackAbility(a: AbilityDef): boolean {
  if (a.classes.includes('monster') || a.classes.includes('lewd')) return false
  if (a.type === 'cantrip') return false
  const t = skillTrackRules.tracks
  if (a.type === 'skill') return (a.unlock ?? 1) <= t.base_max_level
  if (a.type === 'spell') return (a.circle ?? 1) <= t.base_max_circle
  return false
}

/** 判斷一項能力屬於「軌 2：導師高階傳授表」 */
export function isMentorTrackAbility(a: AbilityDef): boolean {
  if (a.classes.includes('monster') || a.classes.includes('lewd')) return false
  if (a.type === 'cantrip') return false
  const t = skillTrackRules.tracks
  if (a.type === 'skill') return (a.unlock ?? 1) >= t.mentor_min_skill_unlock
  if (a.type === 'spell') return (a.circle ?? 1) >= t.mentor_min_spell_circle
  return false
}

/** 判斷一項能力屬於「軌 3：秘籍戲法池」 */
export function isTomeCantripAbility(a: AbilityDef): boolean {
  return a.type === 'cantrip' && !a.classes.includes('monster') && !a.classes.includes('lewd')
}

/** 全遊戲全部可透過秘籍學得的戲法清單 */
export function allTomeCantrips(): AbilityDef[] {
  return Object.values(abilities).filter(isTomeCantripAbility)
}

/** 取得某個城鎮設施駐守的導師流派清單（公會彙整全部導師，神殿／魔法店駐守對應流派） */
export function mentorsAtSpot(spot: string): MentorSchoolDef[] {
  return skillTrackRules.tracks.mentors.filter((m) => m.spots.includes(spot))
}

export interface MentorOffer {
  ability: AbilityDef
  quality: SkillQuality
  cost: number
  via: 'main' | 'subclass'
  learned: boolean
  blocked: string | null
  school: MentorSchoolDef
}

/** 導師傳授單項能力的費用（依技能品質） */
export function mentorCostFor(a: AbilityDef): number {
  return skillTrackRules.tracks.mentor_cost_by_quality[abilityQuality(a)] ?? 260
}

/** 判斷是否為子職業 Lv.3/7/11 里程碑自動免費授予的專屬能力 */
function isAutoGrantedSubclassSkill(c: Pick<Character, 'subclass'>, a: AbilityDef): boolean {
  if ((a as AbilityDef & { source?: string }).source === 'subclass') return true
  if (a.subclasses?.length && c.subclass) {
    const def = subclassDef(c.subclass)
    if (def?.milestones.some((m) => m.grantAbilities?.includes(a.id))) return true
  }
  return false
}

/** 檢查角色是否能向導師學習某項能力；回傳 null 表示可學 */
export function mentorLearnBlocked(state: GameState, c: Character, a: AbilityDef): string | null {
  if (state.combat) return '戰鬥中無法向導師求學'
  if (isNoncombatant(c)) return '非戰鬥人員無法學習戰鬥能力'
  if (c.abilities.includes(a.id)) return '已經學會此能力'
  if (!isMentorTrackAbility(a)) return '此能力不在導師高階傳授名錄內'

  const clsCheck = canLearnAbilityByClass(c, a)
  if (!clsCheck.ok) return clsCheck.reason ?? '不屬於本命職業或當前子職業'
  if (isAutoGrantedSubclassSkill(c, a)) {
    return '此能力將於子職業里程碑自動免費領悟，無需向導師付費學習'
  }

  const quality = abilityQuality(a)
  const capQuality = progression.life_tiers[lifeTier(c.level) - 1]!.max_skill_quality
  if (QUALITY_ORDER.indexOf(quality) > QUALITY_ORDER.indexOf(capQuality)) {
    return `生命層級不足（目前最高可學 ${capQuality} 品質）`
  }
  if (a.type === 'skill' && (a.unlock ?? 1) > c.level) {
    return `需達 Lv.${a.unlock} 才可領悟`
  }
  if (a.type === 'spell' && (a.circle ?? 1) > maxCircle(c)) {
    return `法術環階不足（需要 ${a.circle} 環法術環）`
  }
  const cost = mentorCostFor(a)
  if (state.money_cc < cost) {
    return `學費不足（需 ${formatMoney(cost)}）`
  }
  return null
}

/** 列出指定角色在某導師（或所有導師）處可見的高階能力傳授清單 */
export function mentorCatalogFor(state: GameState, c: Character, schoolId?: string): MentorOffer[] {
  const schools = schoolId
    ? skillTrackRules.tracks.mentors.filter((m) => m.id === schoolId)
    : skillTrackRules.tracks.mentors
  const charClasses = new Set([c.class])
  const out: MentorOffer[] = []
  const seen = new Set<string>()

  for (const school of schools) {
    const relevant = school.classes.filter((cid) => charClasses.has(cid))
    if (!relevant.length) continue
    for (const a of Object.values(abilities)) {
      if (seen.has(a.id) || !isMentorTrackAbility(a)) continue
      if (!a.classes.some((cid) => relevant.includes(cid))) continue
      const clsCheck = canLearnAbilityByClass(c, a)
      if (!clsCheck.ok) continue
      seen.add(a.id)
      const via: 'main' | 'subclass' = clsCheck.via ?? 'main'
      const learned = c.abilities.includes(a.id)
      // 子職業里程碑自動免費授予的專屬能力，未領悟前絕不以付費鎖定商品出現在導師目錄中
      if (!learned && isAutoGrantedSubclassSkill(c, a)) continue
      out.push({
        ability: a,
        quality: abilityQuality(a),
        cost: mentorCostFor(a),
        via,
        learned,
        blocked: learned ? null : mentorLearnBlocked(state, c, a),
        school,
      })
    }
  }
  return out.sort((x, y) => {
    const qDiff = QUALITY_ORDER.indexOf(x.quality) - QUALITY_ORDER.indexOf(y.quality)
    if (qDiff !== 0) return qDiff
    const lvX = x.ability.type === 'spell' ? (x.ability.circle ?? 1) * 2 : (x.ability.unlock ?? 1)
    const lvY = y.ability.type === 'spell' ? (y.ability.circle ?? 1) * 2 : (y.ability.unlock ?? 1)
    return lvX - lvY || x.ability.name.localeCompare(y.ability.name)
  })
}

/** 正式向導師拜師求學高階能力：扣學費、推進時間、寫入技能與攜帶槽 */
export function learnFromMentor(state: GameState, memberId: string, abilityId: string, schoolName?: string): Report {
  const member = state.party.find((m) => m.id === memberId)
  if (!member) throw new Error('隊伍裡找不到這位角色')
  const a = abilities[abilityId]
  if (!a) throw new Error(`未知的能力：${abilityId}`)
  const blocked = mentorLearnBlocked(state, member, a)
  if (blocked) throw new Error(blocked)

  const cost = mentorCostFor(a)
  member.abilities.push(a.id)
  const carried = carryLearned(member, a.id, loadoutCapsOf(member, state))
  const report = baseReport(state, 'action', skillTrackRules.tracks.mentor_hours)
  report.changes.money_cc = -cost
  report.changes.skills_gained = [{ actor: member.id, skill: a.name, quality: abilityQuality(a), source: 'study' }]
  const clsCheck = canLearnAbilityByClass(member, a)
  const viaText = clsCheck.via === 'subclass' && member.subclass
    ? `子職業【${subclassName(member.subclass) || member.subclass}】`
    : `主職【${className(member.class)}】`
  report.outcome.summary = `${member.name}向${schoolName ?? '高階導師'}支付 ${formatMoney(cost)} 潛心受教，習得${viaText}高階能力【${a.name}】${carried ? '' : '（攜帶已滿，已收入技能庫）'}。`
  report.narration = { length: 'short' }
  return commitReport(state, report)
}

// ---- 軌 3：戲法秘籍商店、寶箱與怪物掉落投放 ----

function pickCantripTomeName(state: GameState, rng: Rng): string | undefined {
  const all = allTomeCantrips()
  if (!all.length) return undefined
  const ownedOrKnown = new Set<string>()
  for (const m of state.party) for (const id of m.abilities) ownedOrKnown.add(id)
  for (const it of state.inventory) {
    const def = cantripTomeDef(it.name)
    if (def?.use?.abilities?.[0]) ownedOrKnown.add(def.use.abilities[0])
  }
  const fresh = all.filter((a) => !ownedOrKnown.has(a.id))
  const chosen = rng.pick(fresh.length ? fresh : all)
  return cantripTomeName(chosen.id)
}

/** 商店（魔法店／流浪商人／雜貨店）每日進貨戲法秘籍 */
export function cantripTomeDeals(state: GameState, rng: Rng, shopType: ShopType, locMult: number): Deal[] {
  const count = skillTrackRules.tracks.tome.shop_counts[shopType] ?? 0
  if (count <= 0) return []
  const pool = [...allTomeCantrips()]
  const deals: Deal[] = []
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = rng.int(0, pool.length - 1)
    const a = pool.splice(idx, 1)[0]!
    const name = cantripTomeName(a.id)
    const price = Math.max(50, Math.round(skillTrackRules.tracks.tome.base_price_cc * locMult))
    deals.push({
      id: `tome:${a.id}`,
      title: name,
      desc: `不限職業研讀習得戲法【${a.name}】：${a.desc}`,
      gives: [{ type: 'money', amount: price }],
      gets: [{ type: 'item', name, qty: 1 }],
      stock: 1,
    })
  }
  return deals
}

/** 寶箱依地下城層級機率額外開出 1 本戲法秘籍 */
export function rollChestCantripTome(state: GameState, rng: Rng, layer: string): string | undefined {
  const p = skillTrackRules.tracks.tome.chest_chance[layer] ?? 0
  if (p <= 0 || !rng.chance(p)) return undefined
  return pickCantripTomeName(state, rng)
}

/** 戰鬥戰利品依人形武裝怪／精英／層主機率掉落戲法秘籍 */
export function rollCombatCantripTome(
  state: GameState,
  rng: Rng,
  def: EnemyDef,
  isElite: boolean,
  isBoss: boolean,
): string | undefined {
  const d = skillTrackRules.tracks.tome.drop_chance
  const p = isBoss ? d.boss : isElite ? d.elite : def.armed ? d.armed : 0
  if (p <= 0 || !rng.chance(p)) return undefined
  return pickCantripTomeName(state, rng)
}

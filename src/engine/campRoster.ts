// 8 人大編制營地後勤系統（4 名戰鬥主力 + 4 名長休營地備戰／普通人後勤夥伴）：
// - 主力戰鬥隊（state.party）：維持 4 人上限，所有戰鬥、地圖跟隨、裝備系統 100% 穩定
// - 營地備戰／後勤隊（state.campReserve）：最多 4 人，合計 8 人總編制
//   1) 冒險者夥伴：可在每次長休營地與主力戰鬥隊（主角除外）一鍵換班上下場；主力滿 4 人時招募自動進備戰席
//   2) 普通人夥伴（campOnly: true）：可從城鎮邀請加入營地後勤，永遠駐紮長休營地、絕不進戰鬥隊列，
//      並在每次長休憑藉自身生活技能為全隊自動產出菜品／食材／藥劑／白鶴／營火歌詠與強效次日 Buff！

import { companionRules, conditionName, locationById, type Bond } from './data'
import { characterFor, clearNpcMotion, npcKind, npcRecord } from './npcs'
import {
  ensureLifeSkills,
  gainLifeSkillXp,
  LIFE_SKILL_DEFS,
  lifeSkillLevel,
  type LifeSkillId,
} from './lifeSkills'
import { npcLifeSkillProfile, resolveNpcProfession } from './npcProfessions'
import { gainCondition, joinParty, leaveParty, partyMax, partyRoom, pcOf } from './party'
import { ensureRelationship, setAffinity } from './social'
import { addItem, commitReport, newReportId } from './state'
import type { Character, GameState, NpcRecord, Report } from './types'

export const MAX_COMBAT_PARTY = 4
export const MAX_CAMP_RESERVE = 4
export const MAX_TOTAL_ROSTER = MAX_COMBAT_PARTY + MAX_CAMP_RESERVE

export interface CampRecruitPreview {
  allowed: boolean
  reason?: string
  feeCc: number
  skillId: LifeSkillId
  skillName: string
  skillIcon: string
  skillLevel: number
  campBenefitTitle: string
  campBenefitDesc: string
}

export interface CampReserveSettlementEntry {
  memberId: string
  memberName: string
  skillId: LifeSkillId
  skillName: string
  skillIcon: string
  skillLevel: number
  headline: string
  detail: string
  gainedItems: Array<{ name: string; qty: number }>
  gainedMoneyCc: number
  buffId?: string
  affinityDelta?: number
}

export interface CampReserveSettlementSummary {
  entries: CampReserveSettlementEntry[]
  appliedBuffs: string[]
  totalMoneyCc: number
  gainedItems: Array<{ name: string; qty: number }>
  minstrelLine?: string
}

export function campReserveList(state: GameState | null | undefined): Character[] {
  return state?.campReserve ?? []
}

export function campReserveRoom(state: GameState): number {
  return Math.max(0, MAX_CAMP_RESERVE - campReserveList(state).length)
}

export function totalRosterCount(state: GameState): number {
  return state.party.filter((m) => m.bond !== 'guest' && m.bond !== 'captive').length + campReserveList(state).length
}

/** 取得全編制 8 人名單（出戰戰鬥隊 + 營地備戰／後勤隊） */
export function allRosterMembers(state: GameState): Character[] {
  return [...state.party, ...campReserveList(state)]
}

/** 取得全部會在長休營地登場的非主角同伴（戰鬥隊友 + 營地備戰／普通人夥伴，最多 7 人） */
export function campCompanions(state: GameState): Character[] {
  return [
    ...state.party.filter((m) => !m.isPlayer),
    ...campReserveList(state),
  ]
}

export function isInAnyRoster(state: GameState, npcId: string): boolean {
  return state.party.some((m) => m.id === npcId) || campReserveList(state).some((m) => m.id === npcId)
}

/** 根據角色主修生活技能與熟練度，推演其在長休營地的專屬後勤產出說明 */
export function describeCampSkillBenefit(skillId: LifeSkillId, level: number): { title: string; desc: string } {
  const tier = level >= 210 ? 3 : level >= 120 ? 2 : 1
  switch (skillId) {
    case 'cooking':
      return {
        title: `營地私房主廚（Lv.${level}）`,
        desc: `每次長休自動烹製 ${tier} 份熱食菜品進背包，並賦予全隊「營地私房熱膳」（開戰臨時生命 +8、檢定 +1）。`,
      }
    case 'camp_minstrel':
      return {
        title: `營火吟遊歌者（Lv.${level}）`,
        desc: tier >= 2
          ? `長休夜話獻唱史詩，全隊獲「激昂詩篇」（命中 +1、傷害 +1、豁免 +1、檢定 +1）且全營地親密度 +${tier + 2}！`
          : `長休夜話彈唱民謠，全隊獲「營火歌詠」（命中 +1、檢定 +1）且全營地親密度 +2！`,
      }
    case 'fishing_hunting':
      return {
        title: `山野漁獵補給（Lv.${level}）`,
        desc: `每次長休帶回 ${tier + 1} 份鮮肉／鮮魚主材供 3D 平底鍋下廚，並賦予「山野耳目」（先攻 +3、迴避 +1）。`,
      }
    case 'gathering_gardening':
      return {
        title: `鮮蔬香草採集（Lv.${level}）`,
        desc: `每次長休清晨採回 ${tier + 1} 份新鮮蔬果、蘑菇與香料供烹飪，並賦予「山野耳目」（先攻 +3、迴避 +1）。`,
      }
    case 'forging':
    case 'tailoring_jewel':
      return {
        title: `營地軍備整備（Lv.${level}）`,
        desc: `每次長休替全隊打磨兵刃與修補護甲，次日全隊獲得「營地精鍛整備」（傷害 +1、迴避 +1、豁免 +1）。`,
      }
    case 'alchemy_brewing':
      return {
        title: `營地煉藥調理（Lv.${level}）`,
        desc: `每次長休配製 ${tier >= 2 ? 2 : 1} 瓶「治療藥水」進背包，並賦予全隊「藥草護體」（開戰臨時生命 +5、豁免 +2）。`,
      }
    case 'stewardship':
      return {
        title: `營帳管家照料（Lv.${level}）`,
        desc: `每次長休整理營帳、補發 ${tier >= 2 ? 2 : 1} 份「乾糧」，全隊獲「安適營帳」（開戰臨時生命 +6、檢定 +1）且好感 +2。`,
      }
    case 'trading':
    case 'social_street':
      return {
        title: `行商後勤分紅（Lv.${level}）`,
        desc: `每次長休打理貨路與戰利品折現，清晨為隊伍帶回 ${18 + tier * 14} 白鶴收益。`,
      }
    default:
      return {
        title: `營地協防斥候（Lv.${level}）`,
        desc: `每次長休巡查營地外圍並協助補給，次日全隊獲得「山野耳目」（先攻 +3、迴避 +1）與 1 份乾糧。`,
      }
  }
}

/** 判斷一位普通人 NPC 能否受邀加入「長休營地後勤隊」（不可進戰鬥隊列） */
export function previewCampCommonerRecruit(state: GameState, rec: NpcRecord): CampRecruitPreview {
  const profile = npcLifeSkillProfile(rec)
  const benefit = describeCampSkillBenefit(profile.skillId, profile.level)
  const aff = state.relationships?.[rec.id]?.affinity ?? 0
  // 好感 >= 35 免安家費，否則象徵性收少量路費／安家費（35～90 白鶴）
  const baseFee = Math.max(30, Math.min(90, Math.round(35 + profile.level * 0.25)))
  const feeCc = aff >= 35 ? 0 : baseFee

  if (isInAnyRoster(state, rec.id)) {
    return { allowed: false, reason: '對方已經在你的隊伍或營地編制中了', feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  if (rec.dead || rec.hostile) {
    return { allowed: false, reason: '對方目前無法接受邀請', feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  if (npcKind(rec) !== 'commoner') {
    return { allowed: false, reason: '冒險者請直接透過一般邀請或酒館雇傭入隊', feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  if (rec.tags?.includes('child') || rec.tags?.includes('royal') || rec.tags?.includes('noble') || rec.tags?.includes('guard') || rec.tags?.includes('bishop')) {
    return { allowed: false, reason: '對方身分特殊或年幼，不便隨行駐紮營地', feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  if (rec.stationed || rec.facilityStaff || rec.keeper || rec.unhireable || rec.fixed) {
    return { allowed: false, reason: '對方有固定店鋪或職責在身，無法離崗駐營', feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  if (campReserveRoom(state) < 1) {
    return { allowed: false, reason: `長休營地備戰／後勤席位已滿（${MAX_CAMP_RESERVE}/${MAX_CAMP_RESERVE}）`, feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  if (state.money_cc < feeCc) {
    return { allowed: false, reason: `安家路費不足（需 ${feeCc} 白鶴，好感達 35 可免安家費）`, feeCc, skillId: profile.skillId, skillName: profile.skillName, skillIcon: profile.skillIcon, skillLevel: profile.level, campBenefitTitle: benefit.title, campBenefitDesc: benefit.desc }
  }
  return {
    allowed: true,
    feeCc,
    skillId: profile.skillId,
    skillName: profile.skillName,
    skillIcon: profile.skillIcon,
    skillLevel: profile.level,
    campBenefitTitle: benefit.title,
    campBenefitDesc: benefit.desc,
  }
}

/** 正式邀請一位普通人加入「長休營地後勤隊」（僅於長休營地登場，絕不進入戰鬥隊列） */
export function recruitCommonerToCamp(state: GameState, rec: NpcRecord): { ok: boolean; member?: Character; report?: Report; error?: string } {
  const preview = previewCampCommonerRecruit(state, rec)
  if (!preview.allowed) return { ok: false, error: preview.reason ?? '無法邀請入營' }

  if (preview.feeCc > 0) state.money_cc -= preview.feeCc
  const rel = ensureRelationship(state, rec)
  const nextAff = Math.max(rel.affinity ?? 0, 20)
  setAffinity(state, rec.id, nextAff)
  if (!rel.toPlayer || rel.toPlayer === '初次見面。') {
    rel.toPlayer = `受邀駐紮於主角長休營地的後勤夥伴（專精 ${preview.skillIcon} ${preview.skillName}）。`
  }

  const member = characterFor(state, rec)
  member.bond = 'voluntary'
  member.nonCombatant = true
  member.campOnly = true
  member.campOccupation = rec.occupation || resolveNpcProfession(rec)
  member.campProfession = resolveNpcProfession(rec)
  member.affinity = nextAff
  member.joined = { ...state.time }
  // 寫入其專精的生活技能熟練度，供營地長休結算與成長使用
  const ls = ensureLifeSkills(member)
  ls.skills[preview.skillId].level = Math.max(ls.skills[preview.skillId].level, preview.skillLevel)

  ;(state.campReserve ??= []).push(member)
  clearNpcMotion(state, rec.id)

  const loc = locationById(state.location)
  const now = { ...state.time }
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・營地招募` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `邀請普通人「${member.name}」（${preview.skillIcon} ${preview.skillName} Lv.${preview.skillLevel}）加入長休營地後勤隊${preview.feeCc > 0 ? `（支付安家費 ${preview.feeCc} 白鶴）` : '（憑情誼欣然同行）'}。${preview.campBenefitDesc}`,
    },
    changes: {
      ...(preview.feeCc > 0 ? { money: -preview.feeCc } : {}),
    },
    story_hooks: [],
  }
  commitReport(state, report)
  return { ok: true, member, report }
}

/** 將冒險者隊友直接收入營地備戰席（主力 4 人已滿、備戰席有空位時使用） */
export function joinCampReserveAdventurer(state: GameState, rec: NpcRecord, bond: Bond = 'voluntary'): Character {
  if (isInAnyRoster(state, rec.id)) throw new Error(`${rec.name}已經在隊伍或營地裡了`)
  if (campReserveRoom(state) < 1) throw new Error(`營地備戰席已滿（最多 ${MAX_CAMP_RESERVE} 人）`)
  const rel = ensureRelationship(state, rec)
  const stored = state.npcs?.[rec.id]
  if (stored?.hostile) delete stored.hostile
  if ((rel.affinity ?? 0) < companionRules.initial_affinity[bond]) {
    setAffinity(state, rec.id, companionRules.initial_affinity[bond])
  }
  const member = characterFor(state, rec)
  member.bond = bond
  member.affinity = rel.affinity
  member.joined = { ...state.time }
  delete member.campOnly
  delete member.nonCombatant
  ;(state.campReserve ??= []).push(member)
  clearNpcMotion(state, rec.id)
  return member
}

/** 營地換班：把 1 名戰鬥隊友調入營地備戰席 */
export function moveCombatMemberToReserve(state: GameState, memberId: string): { ok: boolean; error?: string } {
  if (!state.campSession) return { ok: false, error: '僅能在長休營地內輪換出戰與備戰成員' }
  const idx = state.party.findIndex((m) => m.id === memberId)
  if (idx < 0) return { ok: false, error: '該隊友不在主力戰鬥隊中' }
  const m = state.party[idx]!
  if (m.isPlayer) return { ok: false, error: '主角必須留在出戰主力隊中' }
  if (m.bond === 'leader') return { ok: false, error: '不能將當前帶隊隊長移入備戰席' }
  if (campReserveRoom(state) < 1) return { ok: false, error: `營地備戰席已滿（${MAX_CAMP_RESERVE}/${MAX_CAMP_RESERVE}）` }
  state.party.splice(idx, 1)
  ;(state.campReserve ??= []).push(m)
  return { ok: true }
}

/** 營地換班：把 1 名營地備戰的冒險者調入主力戰鬥隊（普通人禁止進戰鬥隊！） */
export function moveReserveMemberToCombat(state: GameState, memberId: string): { ok: boolean; error?: string } {
  if (!state.campSession) return { ok: false, error: '僅能在長休營地內輪換出戰與備戰成員' }
  const reserve = state.campReserve ?? []
  const idx = reserve.findIndex((m) => m.id === memberId)
  if (idx < 0) return { ok: false, error: '該夥伴不在營地備戰席中' }
  const m = reserve[idx]!
  if (m.campOnly || m.nonCombatant) {
    return { ok: false, error: `${m.name}是普通人後勤夥伴，只能在長休營地發揮生活技藝，不能進入戰鬥隊列` }
  }
  if (partyRoom(state) < 1) {
    return { ok: false, error: `主力戰鬥隊已滿（${partyMax(state)}/${partyMax(state)}），請先將一位戰鬥隊友調入備戰席或直接對調` }
  }
  reserve.splice(idx, 1)
  state.party.push(m)
  return { ok: true }
}

/** 營地換班：一鍵對調 1 名戰鬥隊友與 1 名營地備戰冒險者 */
export function swapCombatAndReserve(state: GameState, combatId: string, reserveId: string): { ok: boolean; error?: string } {
  if (!state.campSession) return { ok: false, error: '僅能在長休營地內輪換出戰與備戰成員' }
  const cIdx = state.party.findIndex((m) => m.id === combatId)
  const reserve = state.campReserve ?? []
  const rIdx = reserve.findIndex((m) => m.id === reserveId)
  if (cIdx < 0 || rIdx < 0) return { ok: false, error: '找不到要對調的隊員' }
  const combatM = state.party[cIdx]!
  const reserveM = reserve[rIdx]!
  if (combatM.isPlayer || combatM.bond === 'leader') return { ok: false, error: '主角或帶隊隊長不可替換下場' }
  if (reserveM.campOnly || reserveM.nonCombatant) {
    return { ok: false, error: `${reserveM.name}是普通人後勤夥伴，不能替換進戰鬥隊列` }
  }
  state.party[cIdx] = reserveM
  reserve[rIdx] = combatM
  return { ok: true }
}

/** 遣散 1 名營地備戰／後勤夥伴（回到原城鎮，資料完整保留） */
export function dismissReserveMember(state: GameState, memberId: string): { ok: boolean; error?: string } {
  const reserve = state.campReserve ?? []
  const idx = reserve.findIndex((m) => m.id === memberId)
  if (idx < 0) return { ok: false, error: '找不到該營地夥伴' }
  const [m] = reserve.splice(idx, 1)
  if (m) {
    const existing = npcRecord(state, m.id)
    if (existing) {
      existing.location = state.location
      existing.character = m
    }
  }
  return { ok: true }
}

/** 智慧入隊幫手：主力 4 人有空位時走 joinParty，主力已滿但營地備戰 4 席有空位時自動編入備戰席 */
export function joinPartyOrReserve(state: GameState, rec: NpcRecord, bond: Bond, report?: Report): { member: Character; placedIn: 'combat' | 'reserve' } {
  if (partyRoom(state) >= 1) {
    return { member: joinParty(state, rec, bond, report), placedIn: 'combat' }
  }
  if (campReserveRoom(state) >= 1) {
    return { member: joinCampReserveAdventurer(state, rec, bond), placedIn: 'reserve' }
  }
  throw new Error(`隊伍已達 8 人總編制上限（戰鬥 ${partyMax(state)} 人 + 營地備戰 ${MAX_CAMP_RESERVE} 人）`)
}

/** 判斷角色的主修營地生活技能 ID 與等級 */
export function primaryCampSkillOf(member: Character): { skillId: LifeSkillId; level: number } {
  const ls = ensureLifeSkills(member)
  let bestId: LifeSkillId = 'cooking'
  let bestLv = -1
  for (const id of Object.keys(ls.skills) as LifeSkillId[]) {
    const lv = ls.skills[id]?.level ?? 0
    if (lv > bestLv) {
      bestLv = lv
      bestId = id
    }
  }
  if (bestLv <= 0) {
    const p = member.campProfession ?? ''
    if (p === 'performer' || member.class === 'bard') return { skillId: 'camp_minstrel', level: 75 }
    if (p === 'cook') return { skillId: 'cooking', level: 85 }
    if (p === 'fisher' || p === 'hunter') return { skillId: 'fishing_hunting', level: 75 }
    if (p === 'farmer') return { skillId: 'gathering_gardening', level: 75 }
    if (p === 'maid') return { skillId: 'stewardship', level: 75 }
    if (p === 'blacksmith' || p === 'carpenter') return { skillId: 'forging', level: 75 }
    if (p === 'tailor' || p === 'leatherworker' || p === 'jeweler') return { skillId: 'tailoring_jewel', level: 75 }
    if (p === 'alchemist') return { skillId: 'alchemy_brewing', level: 80 }
    return { skillId: 'stewardship', level: 60 }
  }
  return { skillId: bestId, level: bestLv }
}

const CHEF_DISHES_T1 = ['熱騰騰麥香圓麵包', '香料烤肉腸', '蜂蜜奶油厚吐司'] as const
const CHEF_DISHES_T2 = ['煙燻火腿排', '燉肉濃湯罐', '奶油蘑菇焗派'] as const
const CHEF_DISHES_T3 = ['炭烤嫩羊排', '焦糖蘋果甜派', '奶油蘑菇焗派'] as const
const HUNT_FISH_ITEMS = ['帶皮五花肉', '鮮切牛腩', '嫩雞胸肉', '肥美河蝦', '帶骨羊排'] as const
const FARM_GARDEN_ITEMS = ['新鮮番茄', '土雞蛋', '森林白蘑菇', '嫩綠青菜', '香草調味包', '野生蜂蜜'] as const
const MINSTREL_SONGS = [
  '撥起魯特琴弦，在爐火旁唱了一首關於晨光原野與遠行旅人的輕快民謠，眾人跟著拍手哼唱，笑聲迴盪整個營地。',
  '清了清嗓子，抑揚頓挫地吟唱起古老英雄斬龍的敘事長詩，令整支隊伍熱血沸騰、明日戰意滿滿。',
  '借著微暖火光哼起故鄉的搖籃與凱旋交織的曲調，把連日奔波的疲憊一掃而空，營地裡滿是安心與默契。',
] as const

/**
 * 每次長休安然入睡醒來時自動結算「營地備戰／普通人夥伴」的生活技能收益：
 * - 自動產出熱食菜品、新鮮烹飪食材、療傷藥水、白鶴分紅；
 * - 賦予全隊對應的次日長休 Buff（歌詠提振、私房熱膳、精鍛整備、藥草護體、山野耳目、安適營帳）；
 * - 提升營地夥伴自身生活技能熟練度與全隊親密度！
 */
export function settleCampReserveOnWake(state: GameState): CampReserveSettlementSummary {
  const reserve = campReserveList(state)
  const entries: CampReserveSettlementEntry[] = []
  const appliedBuffs: string[] = []
  const gainedItems: Array<{ name: string; qty: number }> = []
  let totalMoneyCc = 0
  let minstrelLine: string | undefined

  const addGained = (name: string, qty: number, target: Array<{ name: string; qty: number }>) => {
    addItem(state.inventory, name, qty)
    const ex = target.find((i) => i.name === name)
    if (ex) ex.qty += qty
    else target.push({ name, qty })
    const allEx = gainedItems.find((i) => i.name === name)
    if (allEx) allEx.qty += qty
    else gainedItems.push({ name, qty })
  }

  const applyPartyBuff = (buffId: string) => {
    if (!companionRules.conditions[buffId]) return
    for (const m of state.party) gainCondition(m, buffId)
    if (!appliedBuffs.includes(buffId)) appliedBuffs.push(buffId)
  }

  const boostAllAffinity = (delta: number) => {
    for (const m of campCompanions(state)) {
      const rel = ensureRelationship(state, { id: m.id, name: m.name })
      setAffinity(state, m.id, Math.max(-100, Math.min(100, (rel.affinity ?? m.affinity ?? 0) + delta)))
    }
  }

  const pc = pcOf(state)
  const pcMinstrelLv = lifeSkillLevel(pc, 'camp_minstrel')
  if (pcMinstrelLv >= 50 && !reserve.some((m) => primaryCampSkillOf(m).skillId === 'camp_minstrel')) {
    const buffId = pcMinstrelLv >= 150 ? 'camp_anthem' : 'camp_song'
    applyPartyBuff(buffId)
    boostAllAffinity(pcMinstrelLv >= 150 ? 3 : 2)
    minstrelLine = `${pc.name}在營地爐火邊即興撥弦清唱，為全隊帶來「${conditionName(buffId)}」提振！`
  }

  reserve.forEach((member, idx) => {
    const { skillId, level } = primaryCampSkillOf(member)
    const def = LIFE_SKILL_DEFS[skillId]
    const tier = level >= 210 ? 3 : level >= 120 ? 2 : 1
    const seed = (state.time.day * 37 + idx * 17 + member.name.charCodeAt(0)) % 997
    const memberItems: Array<{ name: string; qty: number }> = []
    let moneyCc = 0
    let buffId: string | undefined
    let affinityDelta = 0
    let headline = ''
    let detail = ''

    switch (skillId) {
      case 'cooking': {
        const pool = tier === 3 ? CHEF_DISHES_T3 : tier === 2 ? CHEF_DISHES_T2 : CHEF_DISHES_T1
        for (let k = 0; k < tier; k++) {
          const dish = pool[(seed + k) % pool.length]!
          addGained(dish, 1, memberItems)
        }
        buffId = 'camp_chef_meal'
        applyPartyBuff(buffId)
        headline = `${member.name}掌勺備好 ${tier} 份熱食菜品`
        detail = `放入行囊：${memberItems.map((i) => `【${i.name}】×${i.qty}`).join('、')}；全隊獲「${conditionName(buffId)}」。`
        break
      }
      case 'camp_minstrel': {
        buffId = tier >= 2 ? 'camp_anthem' : 'camp_song'
        applyPartyBuff(buffId)
        affinityDelta = tier >= 3 ? 5 : tier === 2 ? 3 : 2
        boostAllAffinity(affinityDelta)
        const song = MINSTREL_SONGS[seed % MINSTREL_SONGS.length]!
        minstrelLine = `${member.name}${song}`
        headline = `${member.name}於長休夜話獻唱提振士氣`
        detail = `${song} 全隊獲「${conditionName(buffId)}」，全營地夥伴親密度 +${affinityDelta}！`
        break
      }
      case 'fishing_hunting': {
        const count = tier + 1
        for (let k = 0; k < count; k++) {
          const item = HUNT_FISH_ITEMS[(seed + k) % HUNT_FISH_ITEMS.length]!
          addGained(item, 1, memberItems)
        }
        buffId = 'camp_scout_sense'
        applyPartyBuff(buffId)
        headline = `${member.name}清晨漁獵滿載而歸`
        detail = `帶回食材：${memberItems.map((i) => `【${i.name}】×${i.qty}`).join('、')}；全隊獲「${conditionName(buffId)}」。`
        break
      }
      case 'gathering_gardening': {
        const count = tier + 1
        for (let k = 0; k < count; k++) {
          const item = FARM_GARDEN_ITEMS[(seed + k) % FARM_GARDEN_ITEMS.length]!
          addGained(item, 1, memberItems)
        }
        buffId = 'camp_scout_sense'
        applyPartyBuff(buffId)
        headline = `${member.name}清晨採集新鮮蔬果香草`
        detail = `帶回食材：${memberItems.map((i) => `【${i.name}】×${i.qty}`).join('、')}；全隊獲「${conditionName(buffId)}」。`
        break
      }
      case 'forging':
      case 'tailoring_jewel': {
        buffId = 'camp_artisan_gear'
        applyPartyBuff(buffId)
        headline = `${member.name}連夜為全隊磨刃修甲`
        detail = `精心檢修武器與防具扣帶，全隊獲「${conditionName(buffId)}」（傷害 +1、迴避 +1、豁免 +1）。`
        break
      }
      case 'alchemy_brewing': {
        const qty = tier >= 2 ? 2 : 1
        addGained('治療藥水', qty, memberItems)
        buffId = 'camp_herbal_ward'
        applyPartyBuff(buffId)
        headline = `${member.name}在營地調製了 ${qty} 瓶療傷藥水`
        detail = `放入行囊：【治療藥水】×${qty}；全隊獲「${conditionName(buffId)}」（開戰臨時生命 +5、豁免 +2）。`
        break
      }
      case 'stewardship': {
        const qty = tier >= 2 ? 2 : 1
        addGained('乾糧', qty, memberItems)
        buffId = 'camp_steward_comfort'
        applyPartyBuff(buffId)
        affinityDelta = 2
        boostAllAffinity(affinityDelta)
        headline = `${member.name}將營帳打點得井井有條`
        detail = `整理補給【乾糧】×${qty}；全隊獲「${conditionName(buffId)}」，全營地夥伴好感 +${affinityDelta}。`
        break
      }
      case 'trading':
      case 'social_street': {
        moneyCc = 18 + tier * 14
        state.money_cc += moneyCc
        totalMoneyCc += moneyCc
        headline = `${member.name}打理後勤貨路分紅 +${moneyCc} 白鶴`
        detail = `替隊伍周轉物資與探聽行情，清晨交回 ${moneyCc} 白鶴零用收益。`
        break
      }
      default: {
        addGained('乾糧', 1, memberItems)
        buffId = 'camp_scout_sense'
        applyPartyBuff(buffId)
        headline = `${member.name}巡視營地並整理口糧`
        detail = `補上【乾糧】×1；全隊獲「${conditionName(buffId)}」。`
        break
      }
    }

    gainLifeSkillXp(member, skillId, 10 + tier * 2, { actionTier: tier })

    entries.push({
      memberId: member.id,
      memberName: member.name,
      skillId,
      skillName: def.name,
      skillIcon: def.icon,
      skillLevel: lifeSkillLevel(member, skillId),
      headline,
      detail,
      gainedItems: memberItems,
      gainedMoneyCc: moneyCc,
      buffId,
      affinityDelta: affinityDelta || undefined,
    })
  })

  if (entries.length > 0 || minstrelLine) {
    const loc = locationById(state.location)
    const now = { ...state.time }
    const summaryLines = entries.map((e) => `${e.skillIcon} ${e.headline}（${e.detail}）`)
    if (!entries.length && minstrelLine) summaryLines.push(`🎵 ${minstrelLine}`)
    const report: Report = {
      schema_version: '0.1',
      report_id: newReportId(state),
      kind: 'action',
      time: { start: now, end: now },
      location: { at: state.location, region: loc.region, scene: `${loc.name}・營地後勤晨報` },
      party: [],
      timeline: [],
      outcome: {
        result: 'success',
        summary: `【營地後勤晨報】${summaryLines.join('；')}`,
      },
      changes: {
        ...(totalMoneyCc > 0 ? { money: totalMoneyCc } : {}),
        ...(gainedItems.length > 0 ? { items: { gained: gainedItems.map((i) => ({ name: i.name, qty: i.qty, owner: 'pc' as const })) } } : {}),
      },
      story_hooks: [],
    }
    commitReport(state, report)
  }

  return { entries, appliedBuffs, totalMoneyCc, gainedItems, minstrelLine }
}

export { leaveParty }

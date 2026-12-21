// Phase 4 特質四大經歷產出 + 行為熟練度自然領悟系統：
// 1. 行為熟練度自然領悟：如星夜露宿（短休／長休累積）、打架好手、皮糙肉厚、妙手空空、巧手等；
//    熟練度滿 100 自動獲得特質，並寫入 narration focus 與「特質領悟」標籤，交給 AI 撰寫突破正文。
// 2. 公會 F→S 晉升大專精：每次通過晉升考核升段，提供 3 選 1 高含金量專精特質機會（支援 AI 說法）。
// 3. 世界 Boss 獵殺專屬特質：首次討伐世界 Boss 時授予獨一無二的獵殺者印記特質並觸發 AI 正文。
// 4. 勢力聲望門檻特質：各地勢力聲望達 25（友好）／ 60（崇敬）時自動授予對應特質與傳奇銘印並觸發 AI 正文。

import {
  behavioralMasteryByPerkId, canonicalReputationFaction, geography, perkDef, perkSourceRules,
  type BehavioralMasteryDef, type GuildRank, type PerkDef,
} from './data'
import { fillPerkOptions, grantPerk, hasPerk, offerPerks } from './perks'
import { pcOf } from './party'
import { Rng } from './rng'
import type { Character, GameState, Report } from './types'
import type { WorldBossDef } from './worldBoss'

export const PERK_AWAKEN_TAG = '特質領悟'

/** 在報告中掛載「特質領悟」標籤與 AI 正文寫作引導（確保 autoNarrates 放行並寫出突破橋段） */
export function attachPerkNarration(report: Report | undefined, focusText: string) {
  if (!report) return
  const tags = report.outcome.tags ?? []
  if (!tags.includes(PERK_AWAKEN_TAG)) {
    report.outcome.tags = [...tags, PERK_AWAKEN_TAG]
  }
  const prev = report.narration ?? {}
  const focus = [...(prev.focus ?? []), focusText]
  report.narration = {
    ...prev,
    pov: prev.pov ?? 'second_person',
    length: prev.length === 'long' ? 'long' : 'medium',
    focus,
  }
}

export interface MasteryGainResult {
  perkId: string
  before: number
  after: number
  threshold: number
  awakened?: PerkDef
  summaryText?: string
}

/**
 * 增加某位角色對特定行為特質的熟練度：
 * - 若已擁有該特質，或該特質不在行為熟練度表內，略過。
 * - 若累加後達到門檻（預設 100），立即自動學會該特質，並將領悟過程掛載到 report 以送交 AI 寫正文。
 */
export function gainPerkMastery(
  member: Character,
  perkId: string,
  amount: number,
  report?: Report,
  contextHint?: string,
): MasteryGainResult | null {
  if (amount <= 0) return null
  const def = behavioralMasteryByPerkId[perkId]
  if (!def) return null
  if (hasPerk(member, perkId)) return null
  const pDef = perkDef(perkId)
  if (!pDef) return null

  const map = (member.perkMastery ??= {})
  const before = Math.max(0, Math.floor(Number(map[perkId] ?? 0)))
  const after = Math.min(def.threshold, before + Math.round(amount))
  map[perkId] = after

  if (after < def.threshold) {
    return { perkId, before, after, threshold: def.threshold }
  }

  // 達門檻：自然領悟！
  const granted = grantPerk(member, perkId, report)
  if (!granted) {
    return { perkId, before, after, threshold: def.threshold }
  }
  const summaryText = `✨【特質領悟】${member.name}在反覆歷練中豁然開朗，自然領悟了特質【${granted.name}】！`
  const focus = `${member.name}自然領悟了特質【${granted.name}】（${granted.desc}）：${def.narration_hint}${contextHint ? `；觸發契機：${contextHint}` : ''}。請以細膩有張力的故事正文描寫這份長久積累後水到渠成的突破瞬間。`
  attachPerkNarration(report, focus)
  return { perkId, before, after, threshold: def.threshold, awakened: granted, summaryText }
}

/** 戰鬥結算時，將單場戰鬥累積的行為熟練度寫回各隊員並結算領悟 */
export function flushCombatPerkMastery(
  state: GameState,
  gainsByActor: Record<string, Record<string, number>>,
  report: Report,
): string[] {
  const notes: string[] = []
  for (const [actorId, gains] of Object.entries(gainsByActor)) {
    const member = state.party.find((m) => m.id === actorId)
    if (!member) continue
    for (const [perkId, rawAmt] of Object.entries(gains)) {
      // 單場戰鬥對同一行為特質設柔和上限（避免單場無限拖回合刷滿），防禦類 24，其餘 40
      const cap = perkId === 'thick_skin' ? 24 : 40
      const amt = Math.min(cap, Math.round(rawAmt))
      if (amt <= 0) continue
      const res = gainPerkMastery(member, perkId, amt, report, '方才那場實戰交鋒的切身體驗')
      if (res?.summaryText) notes.push(res.summaryText)
    }
  }
  return notes
}

/** 經歷產出 1：公會晉升考核（F→E→D→C→B→A→S）給予一次 3 選 1 大專精特質機會 */
export function grantGuildPromotionPerks(
  state: GameState,
  toRank: GuildRank,
  report?: Report,
): { offerId?: string; note?: string } {
  const cfg = perkSourceRules.guild_promotions[toRank]
  if (!cfg) return {}
  const flagKey = `guild_promo_perk:${toRank}`
  if (state.flags[flagKey]) return {}
  const pc = pcOf(state)
  const rng = new Rng(state.seed ^ (toRank.charCodeAt(0) * 131 + (state.reports?.length ?? 0) * 17))
  const options = fillPerkOptions(pc, cfg.options, rng)
  const offer = offerPerks(pc, cfg.label, options, true)
  if (!offer) return {}
  state.flags[flagKey] = true
  const optNames = options.map((id) => perkDef(id)?.name ?? id).join('、')
  const note = `✨【${cfg.label}】獲得晉升專精特質機會（可於角色詳情自選：${optNames || '或自擬說法交由 AI 審定'}）。`
  attachPerkNarration(
    report,
    `${pc.name}通過冒險者公會 ${toRank} 級晉升考核：${cfg.narration_hint}，並迎來了凝練新專精特質的契機。`,
  )
  return { offerId: offer.id, note }
}

/** 經歷產出 2：首次討伐世界 Boss 授予專屬獵殺者印記特質 */
export function grantWorldBossSlayerPerk(
  state: GameState,
  boss: WorldBossDef,
  report?: Report,
): { perk?: PerkDef; note?: string } {
  const pc = pcOf(state)
  const perkId = `wb_slayer_${boss.id}`
  if (hasPerk(pc, perkId)) return {}
  const boon = perkSourceRules.world_boss_region_boons[boss.region] ?? perkSourceRules.world_boss_region_boons.central!
  const customPerk: PerkDef = {
    id: perkId,
    name: `${boon.title_prefix}・${boss.name}`,
    desc: `親手討伐世界 Boss「${boss.name}」所銘刻的獵殺者特質。${boon.desc_suffix}`,
    category: 'combat',
    custom: true,
    effects: boon.effects,
  }
  const granted = grantPerk(pc, customPerk, report)
  if (!granted) return {}
  const note = `✨【世界 Boss 獵殺特質】${pc.name}因親手斬落「${boss.name}」，覺醒專屬特質【${granted.name}】！`
  attachPerkNarration(
    report,
    `${pc.name}成功討伐世界 Boss「${boss.name}」，在生死鏖戰的餘韻中領悟並銘刻了專屬獵殺特質【${granted.name}】（${granted.desc}）。`,
  )
  return { perk: granted, note }
}

/** 經歷產出 3：勢力聲望達門檻（友好 25 ／ 崇敬 60）時自動授予勢力特質 */
export function checkFactionReputationPerks(
  state: GameState,
  factionId: string,
  report?: Report,
): string[] {
  const fid = canonicalReputationFaction(factionId) ?? factionId
  const cfg = perkSourceRules.faction_perks[fid]
  if (!cfg) return []
  const rep = state.reputation[fid] ?? 0
  const pc = pcOf(state)
  const factionName = geography.factions.find((f) => f.id === fid)?.name ?? fid
  const notes: string[] = []

  if (cfg.friendly && rep >= cfg.friendly.threshold) {
    const flagKey = `faction_perk:${fid}:friendly`
    if (!state.flags[flagKey]) {
      state.flags[flagKey] = true
      const granted = grantPerk(pc, cfg.friendly.perk_id, report)
      if (granted) {
        notes.push(`✨【勢力特質・${factionName}】聲望達到 ${cfg.friendly.threshold}，獲授特質【${granted.name}】！`)
        attachPerkNarration(
          report,
          `${pc.name}在「${factionName}」的聲望達到友好門檻（${rep}），贏得當地勢力認可並領悟特質【${granted.name}】（${granted.desc}）。`,
        )
      }
    }
  }

  if (cfg.honored && rep >= cfg.honored.threshold) {
    const flagKey = `faction_perk:${fid}:honored`
    if (!state.flags[flagKey]) {
      state.flags[flagKey] = true
      const granted = grantPerk(pc, { ...cfg.honored.custom, custom: true }, report)
      if (granted) {
        notes.push(`✨【勢力崇敬特質・${factionName}】聲望達到 ${cfg.honored.threshold}，獲頒專屬特質【${granted.name}】！`)
        attachPerkNarration(
          report,
          `${pc.name}在「${factionName}」的聲望邁入崇敬（${rep}），獲該勢力鄭重授予專屬榮譽特質【${granted.name}】（${granted.desc}）。`,
        )
      }
    }
  }

  return notes
}

export interface BehavioralMasteryView {
  perkId: string
  name: string
  desc: string
  category: string
  how: string
  current: number
  threshold: number
  unlocked: boolean
}

/** 供角色詳情面板展示的行為熟練度特質進度清單 */
export function behavioralMasteryProgress(c: Character): BehavioralMasteryView[] {
  return perkSourceRules.behavioral_mastery.map((def: BehavioralMasteryDef) => {
    const p = perkDef(def.perk_id)
    const unlocked = hasPerk(c, def.perk_id)
    const current = unlocked ? def.threshold : Math.min(def.threshold, Math.max(0, Math.floor(Number(c.perkMastery?.[def.perk_id] ?? 0))))
    return {
      perkId: def.perk_id,
      name: p?.name ?? def.perk_id,
      desc: p?.desc ?? '',
      category: def.category,
      how: def.how,
      current,
      threshold: def.threshold,
      unlocked,
    }
  })
}

/** 存檔清洗：修正行為特質熟練度數值 */
export function sanitizePerkMastery(c: Character) {
  if (!c.perkMastery || typeof c.perkMastery !== 'object') {
    delete c.perkMastery
    return
  }
  const clean: Record<string, number> = {}
  let has = false
  for (const [k, raw] of Object.entries(c.perkMastery)) {
    const def = behavioralMasteryByPerkId[k]
    if (!def) continue
    const v = Math.max(0, Math.min(def.threshold, Math.floor(Number(raw) || 0)))
    if (v > 0) {
      clean[k] = v
      has = true
    }
  }
  if (has) c.perkMastery = clean
  else delete c.perkMastery
}

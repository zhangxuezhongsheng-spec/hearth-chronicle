// 爵位系統（5 階：騎士 → 男爵 → 子爵 → 伯爵 → 公爵）與「世界名聲（World Fame）」雙軌榮譽核心引擎。
//
// 設計原則：
// 1. 地區／陣營聲望受當前爵位封頂：平民封頂 20（騎士門檻）、騎士 55、男爵 110、子爵 190、伯爵 300、公爵 500。
//    不晉爵就無法繼續突破下一階聲望上限；非政權組織（如冒險者公會 guild）不受爵位封頂限制。
// 2. 晉爵三條件缺一不可：① 本國聲望達標、② 獲得「高於目標爵位一階以上」貴族的書面引薦信（可經人際關係懇請或 3D 舌戰折服）、③ 支付授勳禮金（高世界名聲享減免）。
// 3. 核心特權實裝：騎士解鎖本國王宮大門自由通行；子爵解鎖購置貴族區豪宅莊園（manor）；各階享每 30 天領地俸祿、AI 尊稱與社交威儀。
// 4. 世界名聲獨立於地區聲望，跨國通用，記錄玩家擊殺層主／世界首領、公會晉階、主線完章、受封爵位與高階舌戰的傳奇事蹟。
// 5. 本模組刻意不依賴 state.ts / security.ts / homes.ts / social.ts，確保零循環依賴，供全引擎安全引用。

import {
  canonicalReputationFaction,
  geography,
  HUMAN_ALLIANCE_ID,
  isMergedHumanSubFaction,
  locationById,
  namedNpcById,
  npcs as namedNpcs,
  type NpcDef,
} from './data'
import { formatMoney } from './money'
import type {
  FactionNobilityRecord,
  GameState,
  NobilityState,
  NobleEndorsement,
  NpcRecord,
  PlayerNobleRankId,
  WorldFameCategory,
  WorldFameDeed,
  WorldFameState,
} from './types'

export type { PlayerNobleRankId }

export interface NobleRankMeta {
  id: PlayerNobleRankId
  tier: 1 | 2 | 3 | 4 | 5
  label: string
  honorific: string
  icon: string
  crestName: string
  color: string
  glowColor: string
  /** 晉升至此爵位所需本國陣營聲望 */
  repRequired: number
  /** 受封此爵位後解鎖的本國陣營聲望上限 */
  repCapAfter: number
  /** 所需引薦人的最低貴族階位（嚴格高於目標爵位：騎士需男爵≥2、男爵需子爵≥3、子爵需伯爵≥4、伯爵需公爵≥5、公爵需王室／執政≥6） */
  minSponsorTier: number
  minSponsorLabel: string
  /** 基礎授勳禮金（白鶴），可由世界名聲減免最高 30% */
  feeCc: number
  /** 每 30 天可領取的領地俸祿／歲貢（白鶴） */
  stipendCc: number
  /** 受封此爵位時自動獲得的世界名聲 */
  fameReward: number
  /** 核心解鎖特權說明 */
  perks: string[]
  /** 授勳詔書短語 */
  decreeLine: string
}

export const COMMONER_REP_CAP = 20
export const STIPEND_INTERVAL_DAYS = 30
export const MAX_FAME_DEEDS = 40

/** 不參與王國封爵封頂的非政權組織（例如冒險者公會走 F~S 段位；人類諸國聯邦現已統一承擔人類封爵體系） */
export const NON_NOBILITY_FACTIONS = new Set<string>(['guild', 'jinmo_league'])

export const NOBLE_TIERS: readonly NobleRankMeta[] = [
  {
    id: 'knight',
    tier: 1,
    label: '騎士',
    honorific: '騎士大人',
    icon: '⚔️',
    crestName: '銀棘騎士紋章',
    color: '#93c5fd',
    glowColor: 'rgba(147, 197, 253, 0.45)',
    repRequired: 20,
    repCapAfter: 55,
    minSponsorTier: 2,
    minSponsorLabel: '男爵及以上貴族',
    feeCc: 500,
    stipendCc: 120,
    fameReward: 20,
    perks: [
      '永久解鎖本國王宮大門自由通行權，衛兵見徽放行',
      '本國陣營聲望上限由 20 提升至 55',
      '每 30 天可領取 120 白鶴騎士津貼',
    ],
    decreeLine: '授爾銀棘佩劍與騎士紋章，准許出入王庭宮闕，護佑邦域安寧。',
  },
  {
    id: 'baron',
    tier: 2,
    label: '男爵',
    honorific: '男爵大人',
    icon: '🛡️',
    crestName: '緋金男爵盾徽',
    color: '#f59e0b',
    glowColor: 'rgba(245, 158, 11, 0.45)',
    repRequired: 55,
    repCapAfter: 110,
    minSponsorTier: 3,
    minSponsorLabel: '子爵及以上貴族',
    feeCc: 2000,
    stipendCc: 350,
    fameReward: 35,
    perks: [
      '正式躋身領主貴族階層，城鎮衛兵與商會予以貴族禮遇',
      '本國陣營聲望上限由 55 提升至 110',
      '每 30 天可領取 350 白鶴男爵領地俸祿',
    ],
    decreeLine: '賜爾緋金盾徽與封邑名號，列席地方貴族議會，享領主禮遇。',
  },
  {
    id: 'viscount',
    tier: 3,
    label: '子爵',
    honorific: '子爵大人',
    icon: '⚜️',
    crestName: '紫鳶子爵冠徽',
    color: '#c084fc',
    glowColor: 'rgba(192, 132, 252, 0.48)',
    repRequired: 110,
    repCapAfter: 190,
    minSponsorTier: 4,
    minSponsorLabel: '伯爵及以上貴族',
    feeCc: 6000,
    stipendCc: 850,
    fameReward: 55,
    perks: [
      '正式解鎖「貴族區豪宅莊園（Manor）」購置資格',
      '本國陣營聲望上限由 110 提升至 190',
      '每 30 天可領取 850 白鶴子爵領地歲貢',
    ],
    decreeLine: '賜爾紫鳶冠徽與莊園地契特權，准於貴族區置產立府，開枝散葉。',
  },
  {
    id: 'earl',
    tier: 4,
    label: '伯爵',
    honorific: '伯爵大人',
    icon: '👑',
    crestName: '曜金伯爵冠徽',
    color: '#fbbf24',
    glowColor: 'rgba(251, 191, 36, 0.52)',
    repRequired: 190,
    repCapAfter: 300,
    minSponsorTier: 5,
    minSponsorLabel: '公爵或王室重臣',
    feeCc: 18000,
    stipendCc: 2000,
    fameReward: 85,
    perks: [
      '享有宮廷重臣議事威儀，各城權貴皆須以禮相待',
      '本國陣營聲望上限由 190 提升至 300',
      '每 30 天可領取 2,000 白鶴伯爵封地歲貢',
    ],
    decreeLine: '賜爾曜金伯爵寶冠，總理一隅封疆榮光，與王室同享社稷尊榮。',
  },
  {
    id: 'duke',
    tier: 5,
    label: '公爵',
    honorific: '公爵閣下',
    icon: '🦁',
    crestName: '聖獅公爵王冠',
    color: '#f43f5e',
    glowColor: 'rgba(244, 63, 94, 0.55)',
    repRequired: 300,
    repCapAfter: 500,
    minSponsorTier: 6,
    minSponsorLabel: '王室君主／執政女卿／大主教',
    feeCc: 50000,
    stipendCc: 5000,
    fameReward: 130,
    perks: [
      '一國頂階大貴族、王室座上賓，全大陸享最高爵位敬意',
      '本國陣營聲望上限解封至 500 巔峰榮耀',
      '每 30 天可領取 5,000 白鶴公國歲貢',
    ],
    decreeLine: '敕封爾為世襲大公，賜聖獅王冠與公國紋章，名垂青史、萬眾景仰！',
  },
] as const

export const NOBLE_TIER_MAP: Record<PlayerNobleRankId, NobleRankMeta> = Object.fromEntries(
  NOBLE_TIERS.map((t) => [t.id, t]),
) as Record<PlayerNobleRankId, NobleRankMeta>

export interface WorldFameRankMeta {
  level: number
  minScore: number
  title: string
  icon: string
  color: string
  desc: string
  /** 授勳禮金榮譽減免比例（0 ~ 0.30） */
  feeDiscount: number
  /** 貴族懇請引薦時的好感門檻減免 */
  sponsorAffinityBonus: number
}

export const WORLD_FAME_RANKS: readonly WorldFameRankMeta[] = [
  { level: 1, minScore: 0, title: '籍籍無名', icon: '🌱', color: '#a8a29e', desc: '初出茅廬的旅人，尚無人聽過你的名號。', feeDiscount: 0, sponsorAffinityBonus: 0 },
  { level: 2, minScore: 15, title: '小有名氣', icon: '🕯️', color: '#93c5fd', desc: '酒館與商隊間開始流傳你的冒險事蹟。', feeDiscount: 0.05, sponsorAffinityBonus: 3 },
  { level: 3, minScore: 45, title: '遠近聞名', icon: '⭐', color: '#34d399', desc: '周邊城鎮與冒險者公會無人不曉你的名聲。', feeDiscount: 0.1, sponsorAffinityBonus: 6 },
  { level: 4, minScore: 100, title: '聲名鵲起', icon: '🌟', color: '#fbbf24', desc: '各國貴族沙龍與王庭開始談論你的功績。', feeDiscount: 0.15, sponsorAffinityBonus: 10 },
  { level: 5, minScore: 180, title: '四海揚名', icon: '🔥', color: '#f97316', desc: '威名橫跨數國，尋常權貴見你亦須禮讓三分。', feeDiscount: 0.2, sponsorAffinityBonus: 14 },
  { level: 6, minScore: 300, title: '舉世矚目', icon: '🏆', color: '#c084fc', desc: '大陸皆知的傳奇英雄，名字已載入吟遊詩篇。', feeDiscount: 0.25, sponsorAffinityBonus: 18 },
  { level: 7, minScore: 480, title: '傳世不朽', icon: '👑', color: '#f43f5e', desc: '名留青史的活傳奇，各國君主與大貴族爭相結交。', feeDiscount: 0.3, sponsorAffinityBonus: 24 },
] as const

// ---- 狀態初始化 ----

export function ensureNobilityState(state: GameState): NobilityState {
  if (!state.nobility) {
    state.nobility = { byFaction: {}, endorsements: {} }
  }
  state.nobility.byFaction ??= {}
  state.nobility.endorsements ??= {}
  return state.nobility
}

export function ensureWorldFameState(state: GameState): WorldFameState {
  if (!state.worldFame) {
    state.worldFame = { score: 0, deeds: [] }
  }
  if (!Number.isFinite(state.worldFame.score)) state.worldFame.score = 0
  state.worldFame.deeds ??= []
  return state.worldFame
}

// ---- 勢力與爵位查詢 ----

export function supportsNobilityFaction(factionId?: string | null): boolean {
  const fid = canonicalReputationFaction(factionId)
  if (!fid) return false
  if (NON_NOBILITY_FACTIONS.has(fid)) return false
  return geography.factions.some((f) => f.id === fid)
}

export function currentLocationFaction(state: GameState): string | undefined {
  try {
    return canonicalReputationFaction(locationById(state.location).faction)
  } catch {
    return undefined
  }
}

export function factionLabelOf(factionId: string): string {
  const fid = canonicalReputationFaction(factionId) ?? factionId
  return geography.factions.find((f) => f.id === fid)?.name ?? fid
}

/** 合併舊存檔中分散在萊茵／晨曦／奧德／聖環的人類聲望、爵位、引薦信與通緝狀態至統一的「人類諸國聯邦（human_alliance）」 */
export function normalizeHumanAllianceState(state: GameState): void {
  if (state.reputation) {
    let added = 0
    let touched = false
    for (const key of Object.keys(state.reputation)) {
      if (!isMergedHumanSubFaction(key)) continue
      const val = state.reputation[key]
      if (typeof val === 'number' && Number.isFinite(val)) added += val
      delete state.reputation[key]
      touched = true
    }
    if (touched) {
      state.reputation[HUMAN_ALLIANCE_ID] = (state.reputation[HUMAN_ALLIANCE_ID] ?? 0) + added
    }
  }

  if (state.wanted) {
    let earliest: number | undefined
    for (const key of Object.keys(state.wanted)) {
      if (!isMergedHumanSubFaction(key)) continue
      const rec = state.wanted[key]
      if (rec && (earliest === undefined || rec.day < earliest)) earliest = rec.day
      delete state.wanted[key]
    }
    if (earliest !== undefined) {
      const cur = state.wanted[HUMAN_ALLIANCE_ID]
      if (!cur || earliest < cur.day) state.wanted[HUMAN_ALLIANCE_ID] = { day: earliest }
    }
  }

  if (state.nobility?.byFaction) {
    let best = state.nobility.byFaction[HUMAN_ALLIANCE_ID]
    let bestTier = nobleTierNumber(best?.rank)
    let touched = false
    for (const key of Object.keys(state.nobility.byFaction)) {
      if (!isMergedHumanSubFaction(key)) continue
      const rec = state.nobility.byFaction[key]
      const tier = nobleTierNumber(rec?.rank)
      if (rec && (!best || tier > bestTier)) {
        best = rec
        bestTier = tier
      }
      delete state.nobility.byFaction[key]
      touched = true
    }
    if (touched && best) {
      state.nobility.byFaction[HUMAN_ALLIANCE_ID] = best
    }
  }

  if (state.nobility?.endorsements) {
    const next: Record<string, NobleEndorsement> = {}
    for (const [k, e] of Object.entries(state.nobility.endorsements)) {
      const fid = canonicalReputationFaction(e.factionId) ?? e.factionId
      const merged: NobleEndorsement = fid === e.factionId ? e : { ...e, factionId: fid }
      const newKey = isMergedHumanSubFaction(e.factionId) ? `${HUMAN_ALLIANCE_ID}:${e.npcId}` : k
      const prev = next[newKey]
      if (!prev || merged.sponsorTier > prev.sponsorTier || merged.day > prev.day) {
        next[newKey] = merged
      }
    }
    state.nobility.endorsements = next
  }
}

export function playerNobleRecord(state: GameState, factionId?: string): FactionNobilityRecord | undefined {
  const fid = canonicalReputationFaction(factionId) ?? currentLocationFaction(state)
  if (!fid) return undefined
  const byFaction = state.nobility?.byFaction
  if (!byFaction) return undefined
  const direct = byFaction[fid]
  if (fid !== HUMAN_ALLIANCE_ID) return direct
  // 兼容尚未跑過遷移的記憶體狀態：取所有人類分國中的最高爵位
  let best = direct
  let bestTier = nobleTierNumber(direct?.rank)
  for (const [k, rec] of Object.entries(byFaction)) {
    if (!isMergedHumanSubFaction(k)) continue
    const t = nobleTierNumber(rec.rank)
    if (t > bestTier) {
      best = rec
      bestTier = t
    }
  }
  return best
}

export function playerNobleRank(state: GameState, factionId?: string): PlayerNobleRankId | null {
  return playerNobleRecord(state, factionId)?.rank ?? null
}

export function nobleTierNumber(rank: PlayerNobleRankId | null | undefined): number {
  if (!rank) return 0
  return NOBLE_TIER_MAP[rank]?.tier ?? 0
}

export function nextNobleTierFor(rank: PlayerNobleRankId | null | undefined): NobleRankMeta | null {
  const cur = nobleTierNumber(rank)
  return NOBLE_TIERS.find((t) => t.tier === cur + 1) ?? null
}

/** 取得玩家全大陸最高爵位（供 HUD 徽章與跨國禮遇顯示） */
export function highestPlayerNobility(state: GameState): {
  factionId: string
  factionName: string
  rank: PlayerNobleRankId
  meta: NobleRankMeta
  record: FactionNobilityRecord
} | null {
  const byFaction = state.nobility?.byFaction
  if (!byFaction) return null
  let best: { factionId: string; rank: PlayerNobleRankId; tier: number; record: FactionNobilityRecord } | null = null
  for (const [rawFid, rec] of Object.entries(byFaction)) {
    const fid = canonicalReputationFaction(rawFid) ?? rawFid
    const tier = nobleTierNumber(rec.rank)
    if (!best || tier > best.tier) {
      best = { factionId: fid, rank: rec.rank, tier, record: rec }
    }
  }
  if (!best) return null
  return {
    factionId: best.factionId,
    factionName: factionLabelOf(best.factionId),
    rank: best.rank,
    meta: NOBLE_TIER_MAP[best.rank],
    record: best.record,
  }
}

/** 當前勢力的聲望封頂上限（平民 20、騎士 55、男爵 110、子爵 190、伯爵 300、公爵 500；非政權組織無封頂） */
export function reputationCapForFaction(state: GameState, factionId?: string): number | null {
  const fid = canonicalReputationFaction(factionId)
  if (!supportsNobilityFaction(fid)) return null
  const rank = playerNobleRank(state, fid)
  if (!rank) return COMMONER_REP_CAP
  return NOBLE_TIER_MAP[rank].repCapAfter
}

/** 讀取已規範化的勢力聲望值（兼容未遷移的人類分國舊鍵） */
function readCanonicalRep(state: GameState, fid: string): number {
  let total = state.reputation[fid] ?? 0
  if (fid === HUMAN_ALLIANCE_ID) {
    for (const [k, v] of Object.entries(state.reputation)) {
      if (isMergedHumanSubFaction(k) && typeof v === 'number' && Number.isFinite(v)) {
        total += v
      }
    }
  }
  return total
}

/** 套用帶爵位封頂的陣營聲望變動（正向聲望不超過當前爵位上限；既有溢出不倒扣；負向不受封頂影響） */
export function applyCappedReputationDelta(
  state: GameState,
  factionId: string,
  delta: number,
): { before: number; after: number; applied: number; capped: boolean; cap: number | null; nextRank?: NobleRankMeta } {
  const fid = canonicalReputationFaction(factionId) ?? factionId
  if (fid === HUMAN_ALLIANCE_ID) normalizeHumanAllianceState(state)
  const before = state.reputation[fid] ?? 0
  if (delta === 0) return { before, after: before, applied: 0, capped: false, cap: reputationCapForFaction(state, fid) }

  const cap = reputationCapForFaction(state, fid)
  let after = before + delta
  let capped = false
  if (delta > 0 && cap !== null) {
    // 若舊存檔原本已高於上限，保留原值不倒扣；否則封頂於 cap
    const limit = Math.max(before, cap)
    if (after > limit) {
      after = limit
      capped = true
    }
  }
  state.reputation[fid] = after
  const nextRank = capped ? (nextNobleTierFor(playerNobleRank(state, fid)) ?? undefined) : undefined
  return { before, after, applied: after - before, capped, cap, ...(nextRank ? { nextRank } : {}) }
}

/** 騎士（tier ≥ 1）永久解鎖本國王宮大門自由通行 */
export function hasKnightPalaceAccess(state: GameState, factionId?: string): boolean {
  const fid = canonicalReputationFaction(factionId) ?? currentLocationFaction(state)
  if (!fid || !supportsNobilityFaction(fid)) return false
  return nobleTierNumber(playerNobleRank(state, fid)) >= 1
}

/** 子爵（tier ≥ 3）才具備購置本國貴族區豪宅莊園（manor）的資格 */
export function manorPurchaseBlockReason(state: GameState, locationId: string, district: string): string | null {
  if (district !== 'manor') return null
  let fid: string | undefined
  try {
    fid = canonicalReputationFaction(locationById(locationId).faction)
  } catch {
    fid = undefined
  }
  if (!supportsNobilityFaction(fid)) return null
  const rank = playerNobleRank(state, fid)
  if (nobleTierNumber(rank) >= 3) return null
  const fName = factionLabelOf(fid!)
  const curLabel = rank ? NOBLE_TIER_MAP[rank].label : '平民'
  return `貴族區豪宅莊園須擁有【${fName}・子爵】及以上爵位方可購置（目前為${curLabel}）。請先在「👑 爵位與名聲」面板累積聲望與貴族引薦並晉升子爵。`
}

// ---- NPC 貴族階位與引薦系統 ----

const TIER_TITLE_LABEL: Record<number, string> = {
  1: '騎士',
  2: '男爵',
  3: '子爵',
  4: '伯爵',
  5: '公爵',
  6: '王室／重臣',
}

/** 推導任意 NPC 作為「晉爵引薦人」的有效貴族階位（0=非貴族，1~5=五階貴族，6=王室／執政／大主教／教宗） */
export function resolveNpcSponsorTier(rec?: Partial<NpcRecord | NpcDef> | null): { tier: number; title: string } {
  if (!rec) return { tier: 0, title: '' }
  const tags = new Set(rec.tags ?? [])
  const nameOcc = `${rec.name ?? ''} ${rec.occupation ?? ''} ${rec.background ?? ''}`

  // 王室、執政女卿、大主教、教宗、君主、宰相 → Tier 6（可引薦全 5 階含公爵！）
  if (
    tags.has('royal') ||
    /執政女卿|大主教|教宗|皇帝|國王|女王|君主|宰相|汗王|赤翼之君|皇子|公主|親王|大將軍/.test(nameOcc)
  ) {
    const title = /執政女卿/.test(nameOcc)
      ? '執政女卿'
      : /大主教/.test(nameOcc)
        ? '大主教'
        : /教宗/.test(nameOcc)
          ? '教宗'
          : /皇帝|國王|女王|君主|汗王/.test(nameOcc)
            ? '王室君主'
            : '王室重臣'
    return { tier: 6, title }
  }

  // 顯式 nobleRank（如隨機生成的貴族 NPC）
  if (rec.nobleRank && NOBLE_TIER_MAP[rec.nobleRank]) {
    const meta = NOBLE_TIER_MAP[rec.nobleRank]
    return { tier: meta.tier, title: meta.label }
  }

  // 具名貴族依稱謂與背景推導階位
  if (tags.has('noble') || tags.has('bishop') || (rec as NpcRecord).profession === 'noble') {
    if (/公爵|大領主|首席領主|領主/.test(nameOcc)) return { tier: 5, title: '公爵級權貴' }
    if (/伯爵|總督|議長|主教|樞機|長老/.test(nameOcc)) return { tier: 4, title: '伯爵級權貴' }
    if (/子爵|將軍|議員|家主|侯爵|執政/.test(nameOcc)) return { tier: 3, title: '子爵級權貴' }
    if (/男爵|千金|少爺|百夫長|爵士|貴族/.test(nameOcc) || tags.has('noble')) return { tier: 2, title: '男爵級貴族' }
    return { tier: 1, title: '騎士' }
  }

  return { tier: 0, title: '' }
}

/** 推導 NPC 所屬的王國勢力（若 NPC 沒寫 faction，退回其所在聚落的勢力；人類分國統一歸口至人類諸國聯邦） */
export function resolveNpcFaction(rec?: Partial<NpcRecord | NpcDef> | null): string | undefined {
  if (!rec) return undefined
  if (rec.faction && supportsNobilityFaction(rec.faction)) return canonicalReputationFaction(rec.faction)
  if (rec.location) {
    try {
      const f = canonicalReputationFaction(locationById(rec.location).faction)
      if (supportsNobilityFaction(f)) return f
    } catch {
      return undefined
    }
  }
  return undefined
}

/** 收集玩家在指定勢力擁有的所有有效貴族引薦信（兼容既有 3D 舌戰 noble_endorsed:<npcId> 旗標） */
export function endorsementsForFaction(state: GameState, factionId: string): NobleEndorsement[] {
  const fid = canonicalReputationFaction(factionId) ?? factionId
  const out = new Map<string, NobleEndorsement>()
  const stored = state.nobility?.endorsements ?? {}
  for (const e of Object.values(stored)) {
    if (canonicalReputationFaction(e.factionId) === fid) {
      out.set(e.npcId, e.factionId === fid ? e : { ...e, factionId: fid })
    }
  }
  // 兼容既有 3D 舌戰 noble_endorsed:<npcId> 旗標
  for (const [k, v] of Object.entries(state.flags ?? {})) {
    if (!k.startsWith('noble_endorsed:') || !v) continue
    const npcId = k.slice('noble_endorsed:'.length)
    if (out.has(npcId)) continue
    const rec = state.npcs?.[npcId] ?? namedNpcById(npcId)
    if (!rec || rec.dead) continue
    const sp = resolveNpcSponsorTier(rec)
    const npcFac = resolveNpcFaction(rec)
    if (sp.tier >= 2 && (npcFac === fid || !npcFac)) {
      out.set(npcId, {
        npcId,
        npcName: rec.name,
        factionId: fid,
        sponsorTier: sp.tier,
        sponsorTitle: sp.title,
        day: typeof v === 'number' ? v : state.time.day,
        source: 'debate',
      })
    }
  }
  return [...out.values()].sort((a, b) => b.sponsorTier - a.sponsorTier || b.day - a.day)
}

/** 簽發一位高階貴族的晉爵書面引薦信 */
export function grantNobleEndorsement(
  state: GameState,
  npc: Pick<NpcRecord, 'id' | 'name' | 'tags' | 'nobleRank' | 'occupation' | 'background' | 'faction' | 'location' | 'profession'>,
  factionId?: string,
  source: NobleEndorsement['source'] = 'relation',
): { ok: boolean; endorsement?: NobleEndorsement; reason?: string } {
  const sp = resolveNpcSponsorTier(npc)
  if (sp.tier < 2) {
    return { ok: false, reason: `${npc.name}並非男爵及以上的高階貴族，無法簽發晉爵引薦信。` }
  }
  const fid = canonicalReputationFaction(factionId) ?? resolveNpcFaction(npc) ?? currentLocationFaction(state)
  if (!fid || !supportsNobilityFaction(fid)) {
    return { ok: false, reason: '此地無對應的王國爵位體系。' }
  }
  const nob = ensureNobilityState(state)
  const key = `${fid}:${npc.id}`
  const endorsement: NobleEndorsement = {
    npcId: npc.id,
    npcName: npc.name,
    factionId: fid,
    sponsorTier: sp.tier,
    sponsorTitle: sp.title,
    day: state.time.day,
    source,
  }
  nob.endorsements[key] = endorsement
  ;(state.flags ??= {})[`noble_endorsed:${npc.id}`] = state.time.day
  return { ok: true, endorsement }
}

/** 檢查與某位 NPC 對話時是否可「懇請貴族引薦」 */
export function evaluateSponsorRequest(
  state: GameState,
  npc: NpcRecord,
): {
  eligibleNpc: boolean
  alreadyEndorsed: boolean
  canRequest: boolean
  factionId?: string
  factionName?: string
  sponsorTier: number
  sponsorTitle: string
  needAffinity: number
  reason?: string
} {
  const sp = resolveNpcSponsorTier(npc)
  if (sp.tier < 2 || npc.dead) {
    return { eligibleNpc: false, alreadyEndorsed: false, canRequest: false, sponsorTier: sp.tier, sponsorTitle: sp.title, needAffinity: 35 }
  }
  const fid = resolveNpcFaction(npc) ?? currentLocationFaction(state)
  if (!fid || !supportsNobilityFaction(fid)) {
    return { eligibleNpc: false, alreadyEndorsed: false, canRequest: false, sponsorTier: sp.tier, sponsorTitle: sp.title, needAffinity: 35 }
  }
  const fName = factionLabelOf(fid)
  const existing = endorsementsForFaction(state, fid).find((e) => e.npcId === npc.id)
  const fameRank = worldFameRankOf(state)
  const baseNeed = Math.max(15, 35 - fameRank.sponsorAffinityBonus)

  if (existing) {
    return {
      eligibleNpc: true,
      alreadyEndorsed: true,
      canRequest: false,
      factionId: fid,
      factionName: fName,
      sponsorTier: sp.tier,
      sponsorTitle: sp.title,
      needAffinity: baseNeed,
      reason: `你已持有${npc.name}親筆簽署的【${fName}】晉爵引薦信。`,
    }
  }
  if (npc.hostile) {
    return {
      eligibleNpc: true,
      alreadyEndorsed: false,
      canRequest: false,
      factionId: fid,
      factionName: fName,
      sponsorTier: sp.tier,
      sponsorTitle: sp.title,
      needAffinity: baseNeed,
      reason: '對方與你處於敵對狀態，絕不會為你作保引薦。',
    }
  }
  const rel = state.relationships?.[npc.id]
  const bondType = rel?.bond?.type
  if (bondType === 'enemy' || bondType === 'rival') {
    return {
      eligibleNpc: true,
      alreadyEndorsed: false,
      canRequest: false,
      factionId: fid,
      factionName: fName,
      sponsorTier: sp.tier,
      sponsorTitle: sp.title,
      needAffinity: baseNeed,
      reason: '彼此仍有芥蒂或裂痕，對方不願替你具名擔保。',
    }
  }
  const hasStrongBond =
    bondType === 'patron' ||
    bondType === 'confidant' ||
    bondType === 'lover' ||
    bondType === 'spouse' ||
    bondType === 'benefactor' ||
    bondType === 'comrade'
  const aff = rel?.affinity ?? 0
  if (hasStrongBond || aff >= baseNeed) {
    return {
      eligibleNpc: true,
      alreadyEndorsed: false,
      canRequest: true,
      factionId: fid,
      factionName: fName,
      sponsorTier: sp.tier,
      sponsorTitle: sp.title,
      needAffinity: baseNeed,
    }
  }
  return {
    eligibleNpc: true,
    alreadyEndorsed: false,
    canRequest: false,
    factionId: fid,
    factionName: fName,
    sponsorTier: sp.tier,
    sponsorTitle: sp.title,
    needAffinity: baseNeed,
    reason: `須贏得對方賞識／摯友羈絆，或將好感培養達門檻（亦可透過「3D 舌戰・權貴背書」憑口才折服取信）。`,
  }
}

/** 列出某勢力可尋訪的具名／已登錄高階貴族引薦人（供「爵位與名聲」面板指引玩家） */
export function listPotentialSponsors(
  state: GameState,
  factionId: string,
  minTier: number,
): Array<{
  npcId: string
  name: string
  locationName: string
  sponsorTier: number
  sponsorTitle: string
  endorsed: boolean
  met: boolean
}> {
  const fid = canonicalReputationFaction(factionId) ?? factionId
  const endorsedIds = new Set(endorsementsForFaction(state, fid).map((e) => e.npcId))
  const seen = new Set<string>()
  const candidates: Array<{
    npcId: string
    name: string
    locationName: string
    sponsorTier: number
    sponsorTitle: string
    endorsed: boolean
    met: boolean
  }> = []

  const collect = (rec: NpcRecord | NpcDef) => {
    if (seen.has(rec.id)) return
    const live = state.npcs?.[rec.id]
    if (live?.dead) return
    const fac = resolveNpcFaction(live ?? rec)
    if (fac !== fid) return
    const sp = resolveNpcSponsorTier(live ?? rec)
    if (sp.tier < minTier) return
    seen.add(rec.id)
    let locName = rec.location
    try {
      locName = locationById((live ?? rec).location).name
    } catch {
      // ignore
    }
    candidates.push({
      npcId: rec.id,
      name: (live ?? rec).name,
      locationName: locName,
      sponsorTier: sp.tier,
      sponsorTitle: sp.title,
      endorsed: endorsedIds.has(rec.id),
      met: !!state.relationships?.[rec.id],
    })
  }

  for (const n of namedNpcs) collect(n)
  for (const n of Object.values(state.npcs ?? {})) {
    if (!seen.has(n.id)) collect(n)
  }

  return candidates
    .sort((a, b) => Number(b.endorsed) - Number(a.endorsed) || Number(b.met) - Number(a.met) || b.sponsorTier - a.sponsorTier)
    .slice(0, 8)
}

// ---- 晉爵檢核、授勳儀式與俸祿領取 ----

export interface PromotionCheckResult {
  factionId: string
  factionName: string
  currentRank: PlayerNobleRankId | null
  currentMeta: NobleRankMeta | null
  nextMeta: NobleRankMeta | null
  currentRep: number
  repCap: number | null
  repOk: boolean
  sponsors: NobleEndorsement[]
  qualifyingSponsor: NobleEndorsement | null
  sponsorOk: boolean
  baseFeeCc: number
  finalFeeCc: number
  feeDiscountPct: number
  moneyOk: boolean
  canPromote: boolean
  blockReasons: string[]
}

export function checkNobilityPromotion(state: GameState, factionId?: string): PromotionCheckResult | null {
  const fid = canonicalReputationFaction(factionId) ?? currentLocationFaction(state)
  if (!fid || !supportsNobilityFaction(fid)) return null

  const currentRank = playerNobleRank(state, fid)
  const currentMeta = currentRank ? NOBLE_TIER_MAP[currentRank] : null
  const nextMeta = nextNobleTierFor(currentRank)
  const currentRep = readCanonicalRep(state, fid)
  const repCap = reputationCapForFaction(state, fid)
  const sponsors = endorsementsForFaction(state, fid)

  if (!nextMeta) {
    return {
      factionId: fid,
      factionName: factionLabelOf(fid),
      currentRank,
      currentMeta,
      nextMeta: null,
      currentRep,
      repCap,
      repOk: true,
      sponsors,
      qualifyingSponsor: sponsors[0] ?? null,
      sponsorOk: true,
      baseFeeCc: 0,
      finalFeeCc: 0,
      feeDiscountPct: 0,
      moneyOk: true,
      canPromote: false,
      blockReasons: ['你已榮膺本國最高爵位【公爵】，無可再晉！'],
    }
  }

  const fameRank = worldFameRankOf(state)
  const finalFeeCc = Math.max(50, Math.round(nextMeta.feeCc * (1 - fameRank.feeDiscount)))
  const repOk = currentRep >= nextMeta.repRequired
  const qualifyingSponsor = sponsors.find((e) => e.sponsorTier >= nextMeta.minSponsorTier) ?? null
  const sponsorOk = !!qualifyingSponsor
  const moneyOk = state.money_cc >= finalFeeCc

  const blockReasons: string[] = []
  if (!repOk) blockReasons.push(`${factionLabelOf(fid)}聲望需達 ${nextMeta.repRequired}（目前 ${currentRep}）`)
  if (!sponsorOk) blockReasons.push(`需取得至少 1 位【${nextMeta.minSponsorLabel}】的書面引薦信`)
  if (!moneyOk) blockReasons.push(`授勳禮金不足（需 ${formatMoney(finalFeeCc)}，目前 ${formatMoney(state.money_cc)}）`)

  return {
    factionId: fid,
    factionName: factionLabelOf(fid),
    currentRank,
    currentMeta,
    nextMeta,
    currentRep,
    repCap,
    repOk,
    sponsors,
    qualifyingSponsor,
    sponsorOk,
    baseFeeCc: nextMeta.feeCc,
    finalFeeCc,
    feeDiscountPct: Math.round(fameRank.feeDiscount * 100),
    moneyOk,
    canPromote: repOk && sponsorOk && moneyOk,
    blockReasons,
  }
}

export interface InvestitureResult {
  ok: boolean
  error?: string
  factionId?: string
  factionName?: string
  rank?: NobleRankMeta
  sponsor?: NobleEndorsement
  feePaid?: number
  fameGained?: number
  summary?: string
}

/** 舉行正式授勳敕封儀式（扣除授勳禮金、寫入新爵位、解封聲望上限與特權、增加世界名聲） */
export function performInvestiture(state: GameState, factionId?: string): InvestitureResult {
  const chk = checkNobilityPromotion(state, factionId)
  if (!chk) return { ok: false, error: '目前所在勢力沒有王國封爵體系。' }
  if (!chk.nextMeta) return { ok: false, error: '你已達本國最高爵位【公爵】。' }
  if (!chk.canPromote) return { ok: false, error: chk.blockReasons.join('；') }

  const next = chk.nextMeta
  const sponsor = chk.qualifyingSponsor!
  state.money_cc = Math.max(0, state.money_cc - chk.finalFeeCc)

  const nob = ensureNobilityState(state)
  let grantedAt = state.location
  try {
    grantedAt = locationById(state.location).name
  } catch {
    // fallback
  }
  nob.byFaction[chk.factionId] = {
    rank: next.id,
    grantedDay: state.time.day,
    grantedAt,
    sponsorId: sponsor.npcId,
    sponsorName: sponsor.npcName,
    lastStipendDay: state.time.day,
  }

  // 騎士起自動標記該勢力（含人類諸國聯邦各成員國）都城王宮通行旗標，與 security.ts 雙重保險
  if (next.tier >= 1) {
    for (const f of geography.factions) {
      if (f.capital && canonicalReputationFaction(f.id) === chk.factionId) {
        ;(state.flags ??= {})[`palace_permit:${f.capital}`] = true
      }
    }
  }

  const fameRes = addWorldFame(state, {
    delta: next.fameReward,
    title: `在${chk.factionName}受封為「${next.label}」（${sponsor.npcName}引薦）`,
    category: 'nobility',
  })

  const summary = `經${sponsor.npcName}（${sponsor.sponsorTitle}）具名引薦，你正式受封為【${chk.factionName}・${next.label}】！聲望上限解鎖至 ${next.repCapAfter}，世界名聲 +${fameRes.applied}。`
  return {
    ok: true,
    factionId: chk.factionId,
    factionName: chk.factionName,
    rank: next,
    sponsor,
    feePaid: chk.finalFeeCc,
    fameGained: fameRes.applied,
    summary,
  }
}

/** 查詢某勢力是否可領取領地俸祿／歲貢 */
export function stipendStatusForFaction(state: GameState, factionId: string): {
  eligible: boolean
  amountCc: number
  daysLeft: number
  rankLabel: string
} {
  const rec = playerNobleRecord(state, factionId)
  if (!rec) return { eligible: false, amountCc: 0, daysLeft: STIPEND_INTERVAL_DAYS, rankLabel: '平民' }
  const meta = NOBLE_TIER_MAP[rec.rank]
  const lastDay = rec.lastStipendDay ?? rec.grantedDay
  const elapsed = Math.max(0, state.time.day - lastDay)
  const daysLeft = Math.max(0, STIPEND_INTERVAL_DAYS - elapsed)
  return {
    eligible: elapsed >= STIPEND_INTERVAL_DAYS,
    amountCc: meta.stipendCc,
    daysLeft,
    rankLabel: meta.label,
  }
}

/** 領取本國爵位領地俸祿 */
export function claimNobilityStipend(state: GameState, factionId: string): { ok: boolean; amountCc?: number; error?: string } {
  const st = stipendStatusForFaction(state, factionId)
  const rec = playerNobleRecord(state, factionId)
  if (!rec) return { ok: false, error: '尚未在此勢力受封爵位。' }
  if (!st.eligible) return { ok: false, error: `距離下次領取領地俸祿還差 ${st.daysLeft} 天。` }
  state.money_cc += st.amountCc
  rec.lastStipendDay = state.time.day
  return { ok: true, amountCc: st.amountCc }
}

// ---- 世界名聲（World Fame）----

export function worldFameScore(state: GameState): number {
  return Math.max(0, Math.round(state.worldFame?.score ?? 0))
}

export function worldFameRankOf(state: GameState): WorldFameRankMeta {
  const score = worldFameScore(state)
  let cur = WORLD_FAME_RANKS[0]!
  for (const r of WORLD_FAME_RANKS) {
    if (score >= r.minScore) cur = r
  }
  return cur
}

export function nextWorldFameRankOf(state: GameState): WorldFameRankMeta | null {
  const cur = worldFameRankOf(state)
  return WORLD_FAME_RANKS.find((r) => r.level === cur.level + 1) ?? null
}

/** 增加（或扣除）全大陸世界名聲，並將傳奇事蹟寫入編年史 */
export function addWorldFame(
  state: GameState,
  input: { delta: number; title: string; category: WorldFameCategory; location?: string },
): { before: number; after: number; applied: number; rankUp?: WorldFameRankMeta } {
  const wf = ensureWorldFameState(state)
  const before = wf.score
  const prevRank = worldFameRankOf(state)
  const delta = Math.round(input.delta)
  if (delta === 0) return { before, after: before, applied: 0 }

  wf.score = Math.max(0, before + delta)
  let locName = input.location ?? state.location
  try {
    locName = locationById(input.location ?? state.location).name
  } catch {
    // keep raw
  }
  const deed: WorldFameDeed = {
    id: `fame-${state.time.day}-${wf.deeds.length + 1}`,
    day: state.time.day,
    location: locName,
    title: input.title.trim().slice(0, 64),
    delta,
    category: input.category,
  }
  wf.deeds.unshift(deed)
  if (wf.deeds.length > MAX_FAME_DEEDS) wf.deeds.length = MAX_FAME_DEEDS

  const nextRank = worldFameRankOf(state)
  return {
    before,
    after: wf.score,
    applied: wf.score - before,
    ...(nextRank.level > prevRank.level ? { rankUp: nextRank } : {}),
  }
}

/** 供 AI 敘事、自由對話與 3D 舌戰讀取的主角爵位與世界名聲背景行 */
export function formatNobilityPromptContext(state: GameState): string {
  const wfScore = worldFameScore(state)
  const wfRank = worldFameRankOf(state)
  const localFid = currentLocationFaction(state)
  const localRank = localFid ? playerNobleRank(state, localFid) : null
  const top = highestPlayerNobility(state)

  const parts: string[] = [`世界名聲：${wfRank.title}（${wfScore} 點；${wfRank.desc}）`]
  if (localFid && localRank) {
    const meta = NOBLE_TIER_MAP[localRank]
    parts.push(`當地爵位：${factionLabelOf(localFid)}【${meta.label}】（請以「${meta.honorific}」尊稱或予以對應貴族禮遇）`)
  } else if (top) {
    parts.push(`他國爵位：${top.factionName}【${top.meta.label}】（遠來貴客）`)
  } else {
    parts.push('當地爵位：平民（尚未受封）')
  }
  return parts.join('；')
}

export function nobleSponsorTierLabel(tier: number): string {
  return TIER_TITLE_LABEL[tier] ?? (tier >= 6 ? '王室／重臣' : '平民')
}

// 《白鸛月報》AI 自由原創大事件與月報導演協議（非阻塞、安全邊界防幻覺、100% 離線回退）
// 鐵律：
// 1. 賦予 AI 真正的自由原創導演權：
//    - 對新爆發的 Stage 1 動態大事件（ev.procedural），可基於真實舞台（城邦／地城／勢力）＋季節＋規模層級徹底原創全新故事、三階段大綱與安全白名單規則修正；
//    - 對第四版搞笑奇聞／分類廣告／讀者來信（elona_fluff），鼓勵徹底拋開離線初稿，基於真實城邦與存活 NPC 名單自由現編前所未見的 Elona 風格荒誕笑話；
//    - 對吃瓜特報（player_spotlight）與連載（serial_drama），結合玩家近期真實記憶與離譜事蹟生動改寫；
//    - 對第二版實景懸賞／活人委託（bounty_board），僅透過 flavorLeads 溫和附加張貼人鮮活口吻／背景手記，絕不改動任何真實玩法目標；
//    - 額外產出 4～6 條地道街邊 NPC 八卦短句（extraBubbles，6～16 字）。
// 2. 100% 安全防篡改護欄：
//    - 凡帶有 guild_quest / npc_commission / market_opportunity / intel_lead 玩法綁定的稿件，其 aiHeadline / aiBody 嚴禁被覆寫，binding 與原文關鍵要素絕不破壞；
//    - eventRewrite 僅允許回寫活躍中、未結算且 procedural === true 且 stage === 1 的大事件，並 100% 鎖死真實 locationIds / regionId 與規則修正數值安全邊界；
// 3. 解析失敗一律安全回傳 null 並無痛回退離線版；
// 4. 嚴禁 import state.ts 或 worldEvents.ts！

import { SEASON_META } from '@/engine/calendar'
import { findLocation, geography, npcs as namedNpcs, regionById } from '@/engine/data'
import { TRADE_CATEGORIES, isTradeCategory, tradeCategoryName, type TradeCategory } from '@/engine/market'
import { hashString, npcRecord } from '@/engine/npcs'
import { locationOpen } from '@/engine/storyFlags'
import type { GameState, NpcRecord } from '@/engine/types'
import type {
  EventWorldModifier,
  NewspaperArticle,
  NewspaperIssue,
  NewspaperSection,
  WorldEventStage,
  WorldEventTier,
  WorldMajorEvent,
} from '@/engine/worldNewsTypes'
import type { Prompt } from './prompt'

/** 允許進入 AI 覆寫層（aiHeadline / aiBody）的版面分類（嚴格排除紅榜懸賞、活人委託與商情數值版） */
const POLISHABLE_SECTIONS = new Set<NewspaperSection>([
  'front_headline',
  'player_spotlight',
  'elona_fluff',
  'serial_drama',
])

/** 允許 AI 覆寫潤色的最大篇數（控制 token 與背景耗時） */
const MAX_POLISH_ARTICLES = 6
/** 允許 AI 補充鮮活張貼口吻（flavorLeads）的最大實景委託篇數 */
const MAX_FLAVOR_LEADS = 3
/** AI 每次最多額外產出的街邊八卦氣泡條數 */
const MAX_EXTRA_BUBBLES = 6

export type AllowedAiModifierKind =
  | 'price_mult'
  | 'travel_danger'
  | 'encounter_rate'
  | 'quest_reward_mult'
  | 'alert_mod'

const ALLOWED_AI_MODIFIER_KINDS = new Set<AllowedAiModifierKind>([
  'price_mult',
  'travel_danger',
  'encounter_rate',
  'quest_reward_mult',
  'alert_mod',
])

const TIER_LABEL: Record<WorldEventTier, string> = {
  common: '常規事件（局部民生／商貿／市井波瀾）',
  unexpected: '意外變局（區域級危機／異象／勢力衝突）',
  black_swan: '黑天鵝特大事件（震撼大陸的重大異變）',
}

const LOC_TYPE_LABEL: Record<string, string> = {
  capital: '首都',
  city: '大城',
  town: '城鎮',
  village: '村鎮',
  port: '港城',
  outpost: '前哨',
  fortress: '要塞',
  dungeon: '地城',
}

export interface PolishedArticlePatch {
  id: string
  aiHeadline: string
  aiBody: string
}

export interface SafeModifierSuggestion {
  kind: AllowedAiModifierKind
  scope: 'location' | 'region'
  /** 若 scope === 'location'，套用層強制校驗須屬於事件原本的真實 locationIds */
  targetId?: string
  /** 僅 price_mult 使用，強制校驗為合法 TradeCategory */
  subKey?: TradeCategory
  value: number
  badgeText: string
}

export interface EventRewritePatch {
  eventUid: string
  title: string
  factSummary: string
  body: string
  stage2Title?: string
  stage2FactSummary?: string
  stage2Body?: string
  stage3Title?: string
  stage3FactSummary?: string
  stage3Body?: string
  modifiers?: SafeModifierSuggestion[]
}

export interface BountyFlavorPatch {
  id: string
  flavorLead: string
}

export interface NewspaperPolishResult {
  articles: PolishedArticlePatch[]
  extraBubbles: string[]
  eventRewrite?: EventRewritePatch
  /** 若單期同時有 2 則新爆發動態大事件，亦可一次安全回寫 */
  eventRewrites?: EventRewritePatch[]
  /** 第二版實景懸賞／活人委託的純語氣張貼附言（絕不覆寫 aiHeadline / aiBody / binding） */
  flavorLeads?: BountyFlavorPatch[]
}

function isGameplayNumericBinding(article: NewspaperArticle): boolean {
  const kind = article.binding?.kind
  return kind === 'guild_quest' || kind === 'npc_commission' || kind === 'market_opportunity' || kind === 'intel_lead'
}

function isBountyFlavorEligible(article: NewspaperArticle): boolean {
  if (article.section !== 'bounty_board') return false
  const kind = article.binding?.kind
  return kind === 'guild_quest' || kind === 'npc_commission'
}

function selectPolishableArticles(issue: NewspaperIssue): NewspaperArticle[] {
  const eligible = issue.articles.filter(
    (a) => POLISHABLE_SECTIONS.has(a.section) && !isGameplayNumericBinding(a),
  )
  // 優先順序：頭條 → 主角吃瓜特報 → 跨期連載 → 搞笑奇聞
  const priority: Record<NewspaperSection, number> = {
    front_headline: 4,
    player_spotlight: 3,
    serial_drama: 2,
    elona_fluff: 1,
    front_aftermath: 0,
    bounty_board: 0,
    market_gossip: 0,
  }
  return [...eligible]
    .sort((a, b) => priority[b.section] - priority[a.section])
    .slice(0, MAX_POLISH_ARTICLES)
}

function selectBountyFlavorTargets(issue: NewspaperIssue): NewspaperArticle[] {
  return issue.articles.filter(isBountyFlavorEligible).slice(0, MAX_FLAVOR_LEADS)
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function pctLabel(mult: number): string {
  const p = Math.round((mult - 1) * 100)
  return `${p >= 0 ? '+' : '−'}${Math.abs(p)}%`
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const cleaned = raw
    .replace(/<think(?:_[a-z0-9_-]+)?>[\s\S]*?<\/think(?:_[a-z0-9_-]+)?>/gi, '')
    .replace(/<disclaimer>[\s\S]*?<\/disclaimer>/gi, '')
    .trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned)?.[1] ?? cleaned
  const start = fenced.indexOf('{')
  const end = fenced.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(fenced.slice(start, end + 1))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/[\r\t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function sanitizeBubble(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/[\r\n\t「」『』【】"'`]+/g, '')
    .trim()
    .slice(0, 16)
}

function truncateLine(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`
}

/** 輕量確定性亂序（不改動 state.rngState，每期換新名單） */
function seededShuffle<T>(items: readonly T[], seedKey: string): T[] {
  const scored = items.map((item, idx) => ({
    item,
    score: hashString(`${seedKey}:${idx}`),
  }))
  scored.sort((a, b) => a.score - b.score)
  return scored.map((s) => s.item)
}

/** 彙整近 3 期編年史與前刊頭條（防止題材重複） */
function buildRecentChronicleLines(state: GameState, issue: NewspaperIssue): string[] {
  const lines: string[] = []
  const wn = state.worldNews
  if (!wn) return lines

  const recentChron = [...(wn.chronicle ?? [])].slice(-3).reverse()
  for (const c of recentChron) {
    lines.push(`• ${c.dateLabel}「${truncateLine(c.title, 28)}」：${truncateLine(c.summary, 42)}`)
  }

  if (lines.length < 3) {
    const prevIssues = [...(wn.issues ?? [])]
      .filter((i) => i.id !== issue.id)
      .slice(-2)
      .reverse()
    for (const prev of prevIssues) {
      if (lines.length >= 3) break
      const lead = prev.articles.find((a) => a.section === 'front_headline')
      if (!lead) continue
      const title = lead.aiHeadline?.trim() || lead.headline
      lines.push(`• 第 ${prev.issueNo} 期頭條「${truncateLine(title, 32)}」`)
    }
  }

  return lines
}

/** 精選玩家近期最多 5 條真實重要記憶與離譜事蹟（供吃瓜特報與八卦取材） */
function buildPlayerMemoryLines(state: GameState): string[] {
  const lines: string[] = []
  const memories = (state.memories ?? []).filter((m) => !m.faded && !!m.summary?.trim())

  if (memories.length > 0) {
    const byRecency = [...memories].sort(
      (a, b) => (b.time.day - a.time.day) || ((b.time.hour ?? 0) - (a.time.hour ?? 0)),
    )
    const picked: typeof memories = []
    const seenIds = new Set<string>()

    // 優先取近期重要／不可磨滅／釘選記憶
    for (const m of byRecency) {
      if (picked.length >= 5) break
      if (m.importance >= 2 || m.indelible || m.pinned) {
        picked.push(m)
        seenIds.add(m.id)
      }
    }
    // 不足 5 條時補入最新日常記憶
    for (const m of byRecency) {
      if (picked.length >= 5) break
      if (!seenIds.has(m.id)) {
        picked.push(m)
        seenIds.add(m.id)
      }
    }

    for (const m of picked) {
      const locName = findLocation(m.location)?.name ?? m.location
      lines.push(`• 第${m.time.day}天・${locName}：${truncateLine(m.summary, 68)}`)
    }
  }

  const antics = [...(state.worldNews?.playerAntics ?? [])].slice(-4).reverse()
  for (const a of antics) {
    const locName = a.locationId ? (findLocation(a.locationId)?.name ?? a.locationId) : ''
    const targetTag = a.targetName ? `（對象：${a.targetName}）` : ''
    lines.push(`• 【近期江湖趣聞・第四版須匿名化】${locName ? `${locName}・` : ''}${truncateLine(a.detail, 64)}${targetTag}`)
  }

  return lines
}

/** 隨機抽樣 4～5 座真實開放城邦與 8～12 位真實存活 NPC 名單（零幻覺素材庫） */
function buildRealWorldCast(
  state: GameState,
  issue: NewspaperIssue,
): { townLines: string[]; npcLines: string[] } {
  const seedKey = `${state.seed}:${issue.issueNo}:${state.time.day}:cast`
  const openTowns = geography.locations.filter(
    (l) => l.type !== 'dungeon' && !l.park && l.id !== 'novice_village' && locationOpen(state, l.id),
  )
  const fallbackTowns = openTowns.length ? openTowns : geography.locations.filter((l) => l.type !== 'dungeon' && !l.park)
  const visited = new Set([state.location, ...(state.visitedTowns ?? [])])
  const visitedPool = seededShuffle(fallbackTowns.filter((l) => visited.has(l.id)), `${seedKey}:v`)
  const otherPool = seededShuffle(fallbackTowns.filter((l) => !visited.has(l.id)), `${seedKey}:o`)

  const pickedTowns = [...visitedPool.slice(0, 3), ...otherPool.slice(0, 2)].slice(0, 5)
  if (pickedTowns.length < 4) {
    for (const loc of seededShuffle(fallbackTowns, `${seedKey}:f`)) {
      if (pickedTowns.length >= 5) break
      if (!pickedTowns.some((t) => t.id === loc.id)) pickedTowns.push(loc)
    }
  }

  const townLines = pickedTowns.map((l) => {
    const regName = regionById(l.region)?.name ?? l.region
    const typeName = LOC_TYPE_LABEL[l.type] ?? l.type
    return `${l.name}（${regName}・${typeName}）`
  })

  // 收集真實存活、未入隊、未在俘虜中的 NPC
  const partyIds = new Set(state.party.map((m) => m.id))
  const captiveIds = new Set(state.captives?.npcs ?? [])
  const day = state.time.day
  const pickedTownIds = new Set(pickedTowns.map((t) => t.id))
  const candidates: Array<{ name: string; town: string; role: string; id: string }> = []
  const seenNpc = new Set<string>()

  const considerRecord = (rec: NpcRecord | undefined, preferTownId?: string) => {
    if (!rec || seenNpc.has(rec.id)) return
    if (rec.dead || partyIds.has(rec.id) || captiveIds.has(rec.id)) return
    if (rec.awayUntilDay && day <= rec.awayUntilDay) return
    const locId = preferTownId ?? rec.location
    if (!locId || !locationOpen(state, locId)) return
    const loc = findLocation(locId)
    if (!loc || loc.park || loc.type === 'dungeon') return
    seenNpc.add(rec.id)
    const role = (rec.occupation || rec.class || (rec.keeper ? '店主' : '') || '').trim()
    candidates.push({ id: rec.id, name: rec.name, town: loc.name, role })
  }

  for (const town of pickedTowns) {
    for (const id of state.rosters?.[town.id]?.members ?? []) {
      considerRecord(npcRecord(state, id), town.id)
    }
  }
  for (const rec of Object.values(state.npcs ?? {})) {
    if (rec.location && pickedTownIds.has(rec.location)) {
      considerRecord(rec, rec.location)
    }
  }
  for (const def of namedNpcs) {
    if (def.adult) continue
    if (pickedTownIds.has(def.location) || state.relationships?.[def.id]) {
      considerRecord(npcRecord(state, def.id), def.location)
    }
  }

  const pickedNpcs = seededShuffle(candidates, `${seedKey}:npcs`).slice(0, 10)
  const npcLines = pickedNpcs.map((n) => `「${n.name}」（${n.town}${n.role ? `・${n.role}` : ''}）`)

  return { townLines, npcLines }
}

interface ActiveEventPromptSpec {
  eventUid: string
  tier: WorldEventTier
  tierLabel: string
  category: WorldMajorEvent['category']
  stage: WorldEventStage
  canFreeRewrite: boolean
  regionId: string
  regionName: string
  locations: Array<{ id: string; name: string; type: string }>
  factions: string[]
  currentTitle: string
  currentFactSummary: string
  ripples: Array<{ headline: string; detail: string; npcName?: string }>
  linkedArticleId?: string
}

/** 整理活躍大事件的真實舞台資訊，標註哪些 Stage 1 動態事件開放徹底自由原創 */
function collectActiveEventStages(state: GameState, issue: NewspaperIssue): ActiveEventPromptSpec[] {
  const active = (state.worldNews?.activeEvents ?? []).filter((e) => !e.resolved)
  if (!active.length) return []

  const articleByEventUid = new Map<string, NewspaperArticle>()
  for (const art of issue.articles) {
    if (art.binding?.kind === 'major_event') {
      articleByEventUid.set(art.binding.eventUid, art)
    }
  }

  const ranked = [...active].sort((a, b) => {
    const aLinked = articleByEventUid.has(a.uid) ? 1 : 0
    const bLinked = articleByEventUid.has(b.uid) ? 1 : 0
    return (bLinked - aLinked) || (b.stress - a.stress) || (a.stage - b.stage)
  })

  return ranked.slice(0, 3).map((ev) => {
    const regName = regionById(ev.regionId)?.name ?? ev.regionId
    const locations = ev.locationIds
      .map((lid) => {
        const loc = findLocation(lid)
        if (!loc) return null
        return {
          id: loc.id,
          name: loc.name,
          type: LOC_TYPE_LABEL[loc.type] ?? loc.type,
        }
      })
      .filter((x): x is { id: string; name: string; type: string } => x !== null)

    const factions = (ev.factionIds ?? [])
      .map((fid) => geography.factions.find((f) => f.id === fid)?.name ?? fid)
      .filter(Boolean)

    return {
      eventUid: ev.uid,
      tier: ev.tier,
      tierLabel: TIER_LABEL[ev.tier],
      category: ev.category,
      stage: ev.stage,
      canFreeRewrite: Boolean(ev.procedural && ev.stage === 1),
      regionId: ev.regionId,
      regionName: regName,
      locations,
      factions,
      currentTitle: ev.title,
      currentFactSummary: ev.factSummary,
      ripples: (ev.ripples ?? []).slice(0, 2).map((r) => ({
        headline: r.headline,
        detail: r.detail,
        ...(r.npcName ? { npcName: r.npcName } : {}),
      })),
      linkedArticleId: articleByEventUid.get(ev.uid)?.id,
    }
  })
}

function parseModifierSuggestion(raw: unknown): SafeModifierSuggestion | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const kind = typeof rec.kind === 'string' ? rec.kind.trim() : ''
  if (!ALLOWED_AI_MODIFIER_KINDS.has(kind as AllowedAiModifierKind)) return null
  const typedKind = kind as AllowedAiModifierKind

  const rawVal = Number(rec.value)
  if (!Number.isFinite(rawVal)) return null

  const rawScope = typeof rec.scope === 'string' ? rec.scope.trim() : 'region'
  const scope: 'location' | 'region' = rawScope === 'location' ? 'location' : 'region'
  const targetId = typeof rec.targetId === 'string' && rec.targetId.trim() ? rec.targetId.trim() : undefined

  let value = rawVal
  let subKey: TradeCategory | undefined

  if (typedKind === 'price_mult') {
    const rawSub = typeof rec.subKey === 'string' ? rec.subKey.trim() : ''
    if (!isTradeCategory(rawSub)) return null
    subKey = rawSub
    value = round2(clampNum(rawVal, 0.78, 1.4))
    if (Math.abs(value - 1) < 0.05) return null
  } else if (typedKind === 'travel_danger') {
    value = Math.round(clampNum(rawVal, -1, 2))
    if (value === 0) return null
  } else if (typedKind === 'encounter_rate') {
    value = round2(clampNum(rawVal, 0.75, 1.35))
    if (Math.abs(value - 1) < 0.08) return null
  } else if (typedKind === 'quest_reward_mult') {
    value = round2(clampNum(rawVal, 1.05, 1.35))
  } else if (typedKind === 'alert_mod') {
    value = Math.round(clampNum(rawVal, -1, 2))
    if (value === 0) return null
  }

  const badgeText = sanitizeText(rec.badgeText, 24)
  return {
    kind: typedKind,
    scope,
    ...(targetId ? { targetId } : {}),
    ...(subKey ? { subKey } : {}),
    value,
    badgeText,
  }
}

function parseSingleEventRewrite(raw: unknown): EventRewritePatch | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const eventUid = typeof rec.eventUid === 'string' ? rec.eventUid.trim() : ''
  const title = sanitizeText(rec.title, 48)
  const body = sanitizeText(rec.body ?? rec.articleBody, 420)
  const rawFact = sanitizeText(rec.factSummary, 50)
  const factSummary = rawFact.length >= 6 ? rawFact : sanitizeText(title, 50)

  if (!eventUid || title.length < 4 || body.length < 28) return null

  const stage2Title = sanitizeText(rec.stage2Title, 48)
  const stage2Body = sanitizeText(rec.stage2Body, 360)
  const stage2FactSummary = sanitizeText(rec.stage2FactSummary, 50)

  const stage3Title = sanitizeText(rec.stage3Title, 48)
  const stage3Body = sanitizeText(rec.stage3Body, 360)
  const stage3FactSummary = sanitizeText(rec.stage3FactSummary, 50)

  const modifiers: SafeModifierSuggestion[] = []
  if (Array.isArray(rec.modifiers)) {
    const seenKey = new Set<string>()
    for (const m of rec.modifiers) {
      const parsed = parseModifierSuggestion(m)
      if (!parsed) continue
      const dedupKey = `${parsed.kind}:${parsed.subKey ?? ''}`
      if (seenKey.has(dedupKey)) continue
      seenKey.add(dedupKey)
      modifiers.push(parsed)
      if (modifiers.length >= 2) break
    }
  }

  return {
    eventUid,
    title,
    factSummary,
    body,
    ...(stage2Title.length >= 4 && stage2Body.length >= 20
      ? {
          stage2Title,
          stage2Body,
          ...(stage2FactSummary.length >= 6 ? { stage2FactSummary } : {}),
        }
      : {}),
    ...(stage3Title.length >= 4 && stage3Body.length >= 20
      ? {
          stage3Title,
          stage3Body,
          ...(stage3FactSummary.length >= 6 ? { stage3FactSummary } : {}),
        }
      : {}),
    ...(modifiers.length > 0 ? { modifiers } : {}),
  }
}

function buildAutoBadgeText(mod: SafeModifierSuggestion, targetLabel: string): string {
  if (mod.badgeText && mod.badgeText.length >= 4) return mod.badgeText
  if (mod.kind === 'price_mult') {
    const cat = tradeCategoryName(mod.subKey)
    return `${targetLabel}${cat}${pctLabel(mod.value)}`
  }
  if (mod.kind === 'travel_danger') {
    return mod.value > 0 ? `${targetLabel}官道險象+${mod.value}` : `${targetLabel}路途平順`
  }
  if (mod.kind === 'encounter_rate') {
    return `${targetLabel}野外遇敵${pctLabel(mod.value)}`
  }
  if (mod.kind === 'quest_reward_mult') {
    return `${targetLabel}懸賞加碼${pctLabel(mod.value)}`
  }
  return mod.value > 0 ? `${targetLabel}盤查升級` : `${targetLabel}盤查放寬`
}

function buildShortStageBubbles(title: string, locName: string, extraSeed?: string): string[] {
  const out: string[] = []
  const push = (s: string) => {
    const clean = sanitizeBubble(s)
    if (clean.length >= 6 && clean.length <= 16 && !out.includes(clean)) {
      out.push(clean)
    }
  }
  push(`${locName}：${title}`)
  push(title)
  if (extraSeed) push(extraSeed)
  return out.slice(0, 3)
}

function rebuildPromptDigest(issue: NewspaperIssue): string {
  const parts: string[] = [`【${issue.dateLabel}白鸛月報】`]
  const headline = issue.articles.find((a) => a.section === 'front_headline')
  if (headline) {
    const text = (headline.aiHeadline?.trim() || headline.headline).slice(0, 26)
    parts.push(`頭條：${text}。`)
  }
  const pin = issue.articles.find((a) => a.binding?.kind === 'market_opportunity' && a.binding.pinId)
  if (pin && pin.locationName && pin.binding?.kind === 'market_opportunity') {
    const cat = pin.binding.tradeCategory ? tradeCategoryName(pin.binding.tradeCategory) : '貨品'
    parts.push(`商情：${pin.locationName}${cat}${pctLabel(pin.binding.mult)}。`)
  }
  const spotlight = issue.articles.find((a) => a.section === 'player_spotlight')
  if (spotlight) {
    const text = (spotlight.aiHeadline?.trim() || spotlight.headline).slice(0, 22)
    parts.push(`焦點：${text}。`)
  }
  const drama = issue.articles.find((a) => a.section === 'serial_drama')
  if (drama) {
    const text = (drama.aiHeadline?.trim() || drama.headline).slice(0, 22)
    parts.push(`趣聞：${text}。`)
  }

  const joined = parts.join('')
  return joined.length <= 120 ? joined : `${joined.slice(0, 117)}...`
}

/**
 * 構造「AI 自由原創大事件與《白鸛月報》總導演」Prompt：
 * 注入季節、近 3 期編年史、玩家近期真實記憶、活躍大事件真實舞台與真實開放城邦／存活 NPC 名單，
 * 賦予 AI 徹底原創 Stage 1 動態大事件、自由現編第四版爆笑奇聞、鮮活點評第二版實景委託與街邊八卦的創作權。
 */
export function buildNewspaperPolishPrompt(
  state: GameState,
  issue: NewspaperIssue,
  language: 'zh-Hant' | 'zh-Hans' = 'zh-Hant',
): Prompt {
  const pc = state.party.find((m) => m.isPlayer) ?? state.party[0]
  const hereName = findLocation(state.location)?.name ?? state.location
  const langLabel = language === 'zh-Hans' ? '简体中文' : '繁體中文'
  const seasonMeta = SEASON_META[issue.season]
  const targets = selectPolishableArticles(issue)
  const bountyTargets = selectBountyFlavorTargets(issue)
  const chronicleLines = buildRecentChronicleLines(state, issue)
  const memoryLines = buildPlayerMemoryLines(state)
  const { townLines, npcLines } = buildRealWorldCast(state, issue)
  const eventStages = collectActiveEventStages(state, issue)
  const rewritableEvent = eventStages.find((e) => e.canFreeRewrite)
  const tradeCatGuide = TRADE_CATEGORIES.map((c) => `${c}(${tradeCategoryName(c)})`).join('、')

  const system = [
    `你是奇幻大陸「埃隆迪亞」的【月度大事件與《白鸛月報》自由原創總導演兼毒舌主編】，請一律使用${langLabel}輸出。`,
    '你的使命不只是潤色字句，而是在尊重真實地理與世界邏輯的前提下，釋放天馬行空的想像力，讓每一期月報都充滿不可預見的戲劇張力、市井煙火氣與 Elona 式冷幽默荒誕感！',
    '【五大創作權限與鐵律】',
    '1. 頭版大事件自由原創權（eventRewrite）：若「活躍大事件舞台」標記 canFreeRewrite=true（新爆發 Stage 1 動態事件），請勿照抄離線初稿改詞！請立足該事件給定的【真實城邦／地城／勢力舞台】＋【當前季節合理性】＋【事件規模層級】，徹底自由原創一個前所未見、令人拍案叫絕的大事件故事（全新 title、≤50 字 factSummary、90～240 字 body），並一併構思下月發酵（stage2Title / stage2Body）與第三月高潮餘波（stage3Title / stage3Body）；還可選擇性附上 1～2 條安全規則修正建議 modifiers（僅限 price_mult [0.78~1.40] 或 travel_danger [-1~2]，嚴禁捏造舞台以外的 targetId）。若事件有 ripples（生活漣漪），正文必須自然保留相關人物與核心訊號。',
    '2. 第四版搞笑奇聞／讀者來信徹底自由現編（elona_fluff）：對一般 section="elona_fluff" 稿件，請大膽拋開離線初稿，從下方「真實開放城邦與存活 NPC 名單」挑選真實城名與人名自由現編爆笑奇聞；但若稿件 mode 為 ANONYMOUS_PLAYER_RUMOR（id 以 p4-player-rumor- 開頭，取材自玩家近期打 Boss 翻車／臨陣逃跑／舌戰落敗／做飯炸鍋／釣魚空軍等真實經歷），請保留該次真實事件與對象名並寫得幽默傳神，但【必須使用「據傳某冒險者在 XX 的時候……」「傳聞一名不願透露姓名的旅人日前在 XX……」等匿名酒館傳聞口吻，絕對禁止在第四版奇聞中寫出主角真名】，讓玩家看報時會心一笑認出寫的是自己！',
    '3. 主角吃瓜特報與連載（player_spotlight / serial_drama）：請自然引用「主角近期真實記憶」，把主角最近真正做過的事誇張又活靈活現地寫成酒館八卦（嚴禁憑空捏造主角沒做過的事）；連載請承接回目劇情並把荒誕喜感拉滿。',
    '4. 第二版實景懸賞／活人委託的鮮活口吻（flavorLeads）：對傳入的實景懸賞與活人委託，【嚴禁放進 articles 覆寫原標題／正文】，也【嚴禁改動城名、委託人姓名、所需物品、數量、賞金、暗號或地點】！請改在 flavorLeads 裡寫一段 18～85 字、像活人親筆貼在佈告欄的急聘吐槽／背景故事或公會櫃檯側記。',
    '5. 街邊 NPC 八卦短句（extraBubbles）：原創 4～6 條地道口語短句，每條嚴格 6～16 字，讓全城路人頭頂都在議論本期原創頭條、玩家真實八卦與搞笑奇聞。',
    '【絕對防幻覺底線】',
    '- 嚴禁編造名單之外的不存在城邦或地名；不可輸出 HP、DC、好感度、等級等系統術語；不可丟失原稿中的【編者私註】核心人名地名。',
    '- articles 內每篇 aiHeadline 10～36 字、aiBody 70～260 字，僅使用傳入清單中的文章 id。',
    '- 僅輸出合法 JSON，不要附加任何解釋、前言或 Markdown 以外雜字。',
  ].join('\n')

  const articleBlocks = targets.map((a) => ({
    id: a.id,
    section: a.section,
    tag: a.tag,
    locationName: a.locationName ?? '',
    mode:
      a.id.startsWith('p4-player-rumor-')
        ? 'ANONYMOUS_PLAYER_RUMOR（玩家近期親歷趣事！請保留原事件與對象名並潤色得爆笑鮮活，但務必採用「據傳某冒險者在 XX 的時候……」「傳聞某位不願透露姓名的旅人……」匿名口吻，絕不可寫出主角真名！）'
        : a.section === 'elona_fluff'
          ? 'FREE_INVENT（請拋開初稿，用真實城邦與存活NPC徹底現編全新爆笑奇聞）'
          : a.section === 'front_headline' && rewritableEvent?.linkedArticleId === a.id
            ? 'USE_EVENT_REWRITE（此頭條對應可自由原創大事件，請在 eventRewrite 徹底重寫，並同步填寫或省略此條）'
            : a.section === 'player_spotlight'
              ? 'WEAVE_REAL_MEMORIES（結合主角近期真實記憶寫出活靈活現的八卦特報）'
              : 'ELEVATE_DRAMA（保留連載連續性並大幅提升荒誕喜感與文采）',
    headline: a.headline,
    body: a.body,
  }))

  const bountyBlocks = bountyTargets.map((a) => ({
    id: a.id,
    kind: a.binding?.kind ?? 'bounty',
    locationName: a.locationName ?? '',
    headline: a.headline,
    body: a.body,
  }))

  const userLines: string[] = [
    `【期刊與天時】總第 ${issue.issueNo} 期｜${issue.dateLabel}｜季節：${seasonMeta.name}（${seasonMeta.desc}）｜世態：${issue.moodTag}｜天時：${issue.weatherNote}`,
    `【主角背景】「${pc?.name ?? '無名旅人'}」目前身處「${hereName}」（第 ${state.time.day} 天）。`,
  ]

  if (chronicleLines.length > 0) {
    userLines.push('【近 3 期大陸編年史／前刊回顧（嚴禁重複雷同題材）】')
    userLines.push(...chronicleLines)
  }

  if (memoryLines.length > 0) {
    userLines.push('【主角近期真實記憶與事蹟（可巧妙寫進吃瓜特報與街頭八卦）】')
    userLines.push(...memoryLines)
  }

  if (eventStages.length > 0) {
    userLines.push('【本期活躍大事件真實舞台】')
    userLines.push(JSON.stringify(eventStages, null, 2))
  }

  userLines.push(`【真實開放城邦參考名單（供第四版奇聞取材）】${townLines.join('、')}`)
  if (npcLines.length > 0) {
    userLines.push(`【真實存活 NPC 參考名單（供第四版奇聞與八卦取材）】${npcLines.join('、')}`)
  }

  if (rewritableEvent) {
    userLines.push(`【可選規則修正白名單】price_mult 合法商品類別 subKey 僅限：${tradeCatGuide}；倍率範圍 0.78~1.40；travel_danger 範圍 -1~2；scope 僅限 "location" 或 "region"，且 location 的 targetId 必須取自該事件 locations[].id。`)
  }

  userLines.push('【待創作／潤色稿件清單 JSON】')
  userLines.push(JSON.stringify(articleBlocks, null, 2))

  if (bountyBlocks.length > 0) {
    userLines.push('【第二版實景懸賞／活人委託（僅寫 flavorLeads 鮮活附言，嚴禁改動原目標與數字）】')
    userLines.push(JSON.stringify(bountyBlocks, null, 2))
  }

  userLines.push('')
  userLines.push('請嚴格依照下列 JSON 格式回傳：')
  userLines.push('{')
  if (rewritableEvent) {
    userLines.push('  "eventRewrite": {')
    userLines.push(`    "eventUid": "${rewritableEvent.eventUid}",`)
    userLines.push('    "title": "徹底原創的大事件新標題（10~32字）",')
    userLines.push('    "factSummary": "精煉事實摘要（≤50字）",')
    userLines.push('    "body": "充滿畫面感與埃隆迪亞實感的頭版全文（90~240字）",')
    userLines.push('    "stage2Title": "次月事態發酵升級標題",')
    userLines.push('    "stage2Body": "次月事態發酵正文（60~180字）",')
    userLines.push('    "stage3Title": "第三月高潮收束／餘波標題",')
    userLines.push('    "stage3Body": "第三月餘波正文（60~180字）",')
    userLines.push('    "modifiers": [')
    userLines.push('      { "kind": "price_mult", "scope": "location", "targetId": "事件真實locationId", "subKey": "food", "value": 1.2, "badgeText": "城名糧價+20%" }')
    userLines.push('    ]')
    userLines.push('  },')
  }
  userLines.push('  "articles": [')
  userLines.push('    { "id": "原文章id", "aiHeadline": "全新原創或潤色標題", "aiBody": "全新原創或潤色正文" }')
  userLines.push('  ],')
  if (bountyBlocks.length > 0) {
    userLines.push('  "flavorLeads": [')
    userLines.push('    { "id": "第二版懸賞或委託id", "flavorLead": "18~85字像活人親筆貼條的鮮活背景或急聘口吻（不改任何目標數字）" }')
    userLines.push('  ],')
  }
  userLines.push('  "extraBubbles": ["6~16字街邊八卦1", "6~16字街邊八卦2", "6~16字街邊八卦3", "6~16字街邊八卦4", "6~16字街邊八卦5"]')
  userLines.push('}')

  return { system, user: userLines.join('\n') }
}

/**
 * 安全解析 AI 導演／潤色回傳 JSON；
 * 完全相容舊格式 { articles, extraBubbles }，並支援 eventRewrite / eventRewrites / flavorLeads；
 * 格式異常或無任何合法欄位時一律回傳 null（無痛回退離線版）。
 */
export function parseNewspaperPolishResponse(raw: string): NewspaperPolishResult | null {
  const obj = extractJsonObject(raw)
  if (!obj) return null

  const rawArticles = Array.isArray(obj.articles) ? obj.articles : []
  const articles: PolishedArticlePatch[] = []
  const seenIds = new Set<string>()

  for (const item of rawArticles) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const aiHeadline = sanitizeText(rec.aiHeadline ?? rec.headline, 60)
    const aiBody = sanitizeText(rec.aiBody ?? rec.body, 420)
    if (!id || seenIds.has(id) || aiHeadline.length < 4 || aiBody.length < 20) continue
    seenIds.add(id)
    articles.push({ id, aiHeadline, aiBody })
  }

  const rawBubbles = Array.isArray(obj.extraBubbles) ? obj.extraBubbles : []
  const extraBubbles: string[] = []
  for (const b of rawBubbles) {
    const clean = sanitizeBubble(b)
    if (clean.length >= 6 && clean.length <= 16 && !extraBubbles.includes(clean)) {
      extraBubbles.push(clean)
      if (extraBubbles.length >= MAX_EXTRA_BUBBLES) break
    }
  }

  // 解析單筆或多筆 eventRewrite（相容兩種鍵名）
  const eventRewrites: EventRewritePatch[] = []
  const seenEventUids = new Set<string>()
  const addRewrite = (candidate: unknown) => {
    const rw = parseSingleEventRewrite(candidate)
    if (!rw || seenEventUids.has(rw.eventUid)) return
    seenEventUids.add(rw.eventUid)
    eventRewrites.push(rw)
  }
  if (obj.eventRewrite) addRewrite(obj.eventRewrite)
  if (Array.isArray(obj.eventRewrites)) {
    for (const item of obj.eventRewrites) {
      addRewrite(item)
      if (eventRewrites.length >= 2) break
    }
  }

  // 解析第二版實景委託的純語氣背景附言 flavorLeads
  const flavorLeads: BountyFlavorPatch[] = []
  const seenFlavorIds = new Set<string>()
  const rawFlavors = Array.isArray(obj.flavorLeads) ? obj.flavorLeads : []
  for (const item of rawFlavors) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const flavorLead = sanitizeText(rec.flavorLead ?? rec.lead ?? rec.note, 110)
      .replace(/\b(?:HP|MP|DC|EXP|XP|LV|Lv)\b/gi, '')
      .trim()
    if (!id || seenFlavorIds.has(id) || flavorLead.length < 10) continue
    seenFlavorIds.add(id)
    flavorLeads.push({ id, flavorLead })
    if (flavorLeads.length >= MAX_FLAVOR_LEADS) break
  }

  if (
    articles.length === 0 &&
    extraBubbles.length === 0 &&
    eventRewrites.length === 0 &&
    flavorLeads.length === 0
  ) {
    return null
  }

  return {
    articles,
    extraBubbles,
    ...(eventRewrites[0] ? { eventRewrite: eventRewrites[0] } : {}),
    ...(eventRewrites.length > 0 ? { eventRewrites } : {}),
    ...(flavorLeads.length > 0 ? { flavorLeads } : {}),
  }
}

/** 嚴格鎖定真實舞台邊界，將 AI 建議的規則修正轉化為安全 EventWorldModifier */
function materializeSafeModifiers(
  ev: WorldMajorEvent,
  suggestions: readonly SafeModifierSuggestion[] | undefined,
): EventWorldModifier[] {
  if (!suggestions?.length) return []
  const allowedLocIds = new Set(ev.locationIds)
  const regionName = regionById(ev.regionId)?.name ?? ev.regionId
  const out: EventWorldModifier[] = []
  const seen = new Set<string>()

  for (let i = 0; i < suggestions.length; i++) {
    const s = suggestions[i]!
    if (!ALLOWED_AI_MODIFIER_KINDS.has(s.kind)) continue
    if (!Number.isFinite(s.value)) continue

    // 100% 鎖死 scope 與 targetId，絕不允許 global 或捏造不存在的城邦 ID
    let scope: 'location' | 'region' = s.scope === 'location' ? 'location' : 'region'
    let targetId = ev.regionId
    if (scope === 'location') {
      if (s.targetId && allowedLocIds.has(s.targetId)) {
        targetId = s.targetId
      } else if (ev.locationIds.length > 0) {
        targetId = ev.locationIds[0]!
      } else {
        scope = 'region'
        targetId = ev.regionId
      }
    }

    let value = s.value
    let subKey: TradeCategory | undefined
    if (s.kind === 'price_mult') {
      if (!s.subKey || !isTradeCategory(s.subKey)) continue
      subKey = s.subKey
      value = round2(clampNum(value, 0.78, 1.4))
      if (Math.abs(value - 1) < 0.05) continue
    } else if (s.kind === 'travel_danger') {
      value = Math.round(clampNum(value, -1, 2))
      if (value === 0) continue
    } else if (s.kind === 'encounter_rate') {
      value = round2(clampNum(value, 0.75, 1.35))
      if (Math.abs(value - 1) < 0.08) continue
    } else if (s.kind === 'quest_reward_mult') {
      value = round2(clampNum(value, 1.05, 1.35))
    } else if (s.kind === 'alert_mod') {
      value = Math.round(clampNum(value, -1, 2))
      if (value === 0) continue
    }

    const dedupKey = `${s.kind}:${subKey ?? ''}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)

    const targetLabel = scope === 'location' ? (findLocation(targetId)?.name ?? regionName) : regionName
    out.push({
      id: `ai_${ev.uid}_${i}`,
      kind: s.kind,
      scope,
      targetId,
      ...(subKey ? { subKey } : {}),
      value,
      badgeText: buildAutoBadgeText({ ...s, value, subKey }, targetLabel),
    })
    if (out.length >= 2) break
  }

  return out
}

function appendPreservedEditorNote(originalBody: string, nextBody: string): string {
  const hasEditorNote = originalBody.includes('【編者私註')
  if (!hasEditorNote || nextBody.includes('【編者私註')) return nextBody
  const idx = originalBody.indexOf('【編者私註')
  const noteSegment = originalBody.slice(idx).trim()
  return noteSegment ? `${nextBody}\n\n${noteSegment}` : nextBody
}

function addIssueBubble(issue: NewspaperIssue, text: string, locationIds?: readonly string[]): void {
  const clean = sanitizeBubble(text)
  if (clean.length < 6 || clean.length > 16) return
  const general = issue.rumorBubbles.general ?? []
  if (!general.includes(clean)) {
    general.unshift(clean)
    issue.rumorBubbles.general = general.slice(0, 12)
  }
  if (locationIds?.length) {
    const byLoc = (issue.rumorBubbles.byLocation ??= {})
    for (const lid of locationIds.slice(0, 2)) {
      const arr = (byLoc[lid] ??= [])
      if (!arr.includes(clean)) {
        arr.unshift(clean)
        byLoc[lid] = arr.slice(0, 8)
      }
    }
  }
}

/**
 * 將解析後的 AI 導演原創與潤色結果安全套用至指定期號《白鸛月報》（並可選同步回寫 state 中的動態大事件）：
 * - 絕不覆寫任何 guild_quest / npc_commission / market_opportunity / intel_lead 玩法綁定稿件的 aiHeadline / aiBody；
 * - eventRewrite 嚴格校驗僅套用於活躍中且 procedural === true 且 stage === 1 的大事件，100% 鎖定 locationIds / regionId / modifiers 邊界；
 * - flavorLeads 僅溫和附加張貼人手記，100% 保留原文與 binding；
 * - 若 parsed 為 null，則標記 polishStatus = 'failed' 並保持離線原文完好無缺。
 */
export function applyNewspaperAiPolish(
  issue: NewspaperIssue,
  parsed: NewspaperPolishResult | null,
  state?: GameState,
): boolean {
  if (!parsed) {
    issue.polishStatus = 'failed'
    return false
  }

  const byId = new Map(issue.articles.map((a) => [a.id, a]))
  const rewrittenHeadlineArticleIds = new Set<string>()
  let appliedCount = 0
  let digestNeedsRefresh = false

  // 1) 安全回寫 AI 徹底原創的 Stage 1 動態大事件（eventRewrite）
  const rewriteList: EventRewritePatch[] = parsed.eventRewrites?.length
    ? parsed.eventRewrites
    : parsed.eventRewrite
      ? [parsed.eventRewrite]
      : []

  if (state?.worldNews?.activeEvents?.length && rewriteList.length > 0) {
    for (const rw of rewriteList) {
      const ev = state.worldNews.activeEvents.find((e) => e.uid === rw.eventUid && !e.resolved)
      // 嚴格安全門檻：僅允許原創重寫「新爆發 Stage 1 動態生成大事件（ev.procedural）」
      if (!ev || !ev.procedural || ev.stage !== 1) continue

      const mainLocName =
        (ev.locationIds[0] ? findLocation(ev.locationIds[0])?.name : undefined) ??
        regionById(ev.regionId)?.name ??
        '埃隆迪亞'

      const nextTitle = sanitizeText(rw.title, 48)
      const nextBody = sanitizeText(rw.body, 420)
      const nextFact = sanitizeText(rw.factSummary || nextTitle, 50)
      if (nextTitle.length < 4 || nextBody.length < 28) continue

      ev.title = nextTitle
      ev.factSummary = nextFact
      ev.articleBody = nextBody

      // 同步三階段演進腳本快照（鎖定後續跨月無縫演進）
      const prevScripts = ev.stageScripts
      const s1Bubbles = buildShortStageBubbles(nextTitle, mainLocName, prevScripts?.[1]?.rumorBubbles?.[0])
      const s2Title = rw.stage2Title || prevScripts?.[2]?.title || `${nextTitle}（事態升溫）`
      const s2Body = rw.stage2Body || prevScripts?.[2]?.articleBody || `${nextBody}`
      const s2Fact = sanitizeText(rw.stage2FactSummary || s2Title, 50)
      const s2Bubbles = buildShortStageBubbles(s2Title, mainLocName, prevScripts?.[2]?.rumorBubbles?.[0])

      const s3Title = rw.stage3Title || prevScripts?.[3]?.title || `${nextTitle}（餘波漸平）`
      const s3Body = rw.stage3Body || prevScripts?.[3]?.articleBody || `${mainLocName}周邊的風波正逐步平息，各方勢力開始善後。`
      const s3Fact = sanitizeText(rw.stage3FactSummary || s3Title, 50)
      const s3Bubbles = buildShortStageBubbles(s3Title, mainLocName, prevScripts?.[3]?.rumorBubbles?.[0])

      const nextStageScripts: Record<
        WorldEventStage,
        { title: string; factSummary: string; articleBody: string; rumorBubbles: string[] }
      > = {
        1: { title: nextTitle, factSummary: nextFact, articleBody: nextBody, rumorBubbles: s1Bubbles },
        2: { title: s2Title, factSummary: s2Fact, articleBody: s2Body, rumorBubbles: s2Bubbles },
        3: { title: s3Title, factSummary: s3Fact, articleBody: s3Body, rumorBubbles: s3Bubbles },
      }
      ev.stageScripts = nextStageScripts

      // 選擇性套用經安全白名單校驗與邊界夾緊的規則修正（絕不覆蓋不存在的城邦或破壞經濟）
      const safeAiMods = materializeSafeModifiers(ev, rw.modifiers)
      if (safeAiMods.length > 0) {
        const aiKeys = new Set(safeAiMods.map((m) => `${m.kind}:${m.subKey ?? ''}`))
        const keptStructural = ev.modifiers
          .filter((m) => !aiKeys.has(`${m.kind}:${m.subKey ?? ''}`))
          .slice(0, Math.max(0, 3 - safeAiMods.length))
        ev.modifiers = [...safeAiMods, ...keptStructural].slice(0, 3)
      }

      // 同步對應的頭版頭條文章（保留【編者私註】與真實 binding）
      const headlineArt = issue.articles.find(
        (a) =>
          a.section === 'front_headline' &&
          a.binding?.kind === 'major_event' &&
          a.binding.eventUid === ev.uid,
      )
      if (headlineArt) {
        headlineArt.aiHeadline = ev.title
        headlineArt.aiBody = appendPreservedEditorNote(headlineArt.body, ev.articleBody)
        const topRipple = [...(ev.ripples ?? [])].sort((a, b) => a.priority - b.priority)[0]
        headlineArt.subhead = topRipple ? `${ev.factSummary}（${topRipple.headline}）` : ev.factSummary
        const badges = ev.modifiers.map((m) => m.badgeText).filter(Boolean)
        if (badges.length > 0) headlineArt.modifierBadges = badges
        rewrittenHeadlineArticleIds.add(headlineArt.id)
      }

      addIssueBubble(issue, `${mainLocName}：${ev.title}`, ev.locationIds)
      appliedCount++
      digestNeedsRefresh = true
    }
  }

  // 2) 套用一般版面潤色／原創奇聞覆寫層（嚴格擋下任何玩法數值綁定稿件）
  const playerRealName = state?.party?.find((m) => m.isPlayer)?.name?.trim()
  for (const patch of parsed.articles) {
    if (rewrittenHeadlineArticleIds.has(patch.id)) continue
    const target = byId.get(patch.id)
    if (!target) continue
    // 雙重安全鐵律：嚴禁覆寫任何與數值／懸賞／商情／委託／線索強綁定的稿件
    if (!POLISHABLE_SECTIONS.has(target.section) || isGameplayNumericBinding(target)) continue

    let nextHeadline = patch.aiHeadline
    let nextBody = patch.aiBody
    // 第四版匿名玩家趣聞硬護欄：若 AI 不慎寫出主角真名，強制匿名替換為「某冒險者」
    if (target.id.startsWith('p4-player-rumor-') && playerRealName && playerRealName.length >= 2) {
      nextHeadline = nextHeadline.split(playerRealName).join('某冒險者')
      nextBody = nextBody.split(playerRealName).join('某冒險者')
    }

    target.aiHeadline = nextHeadline
    target.aiBody = appendPreservedEditorNote(target.body, nextBody)
    appliedCount++
    if (
      target.section === 'front_headline' ||
      target.section === 'player_spotlight' ||
      target.section === 'serial_drama'
    ) {
      digestNeedsRefresh = true
    }
  }

  // 3) 溫和附加第二版實景懸賞／活人委託的鮮活口吻（絕不觸碰 aiHeadline / aiBody / headline / binding）
  for (const fl of parsed.flavorLeads ?? []) {
    const target = byId.get(fl.id)
    if (!target || !isBountyFlavorEligible(target)) continue
    const cleanLead = sanitizeText(fl.flavorLead, 110)
    if (cleanLead.length < 10) continue
    const marker = target.binding?.kind === 'npc_commission' ? '【張貼人手記】' : '【公會側記】'
    if (target.body.includes('【張貼人手記】') || target.body.includes('【公會側記】')) continue
    target.body = `${target.body}\n\n${marker}${cleanLead}`
    appliedCount++
  }

  // 4) 寫入 AI 原創街邊 NPC 八卦短句（4～6 條，優先展示於街頭氣泡池）
  if (parsed.extraBubbles.length > 0) {
    const general = issue.rumorBubbles.general ?? []
    const chat = issue.rumorBubbles.chat ?? []
    for (let i = 0; i < parsed.extraBubbles.length; i++) {
      const line = parsed.extraBubbles[i]!
      if (i % 2 === 0) {
        if (!general.includes(line)) general.unshift(line)
      } else {
        if (!chat.includes(line)) chat.unshift(line)
      }
    }
    issue.rumorBubbles.general = general.slice(0, 12)
    issue.rumorBubbles.chat = chat.slice(0, 10)
  }

  // 5) 同步更新預烘焙時局摘要 promptDigest（嚴控 ≤ 120 字）
  if (digestNeedsRefresh) {
    issue.promptDigest = rebuildPromptDigest(issue)
  }

  if (appliedCount > 0 || parsed.extraBubbles.length > 0) {
    issue.polishStatus = 'done'
    return true
  }

  issue.polishStatus = 'failed'
  return false
}

// 動態 AI 任務鏈引擎（單存檔隔離、預設三檔報酬、多次檢定失敗崩盤機制）
// - 隨機事件結束後可詢問玩家是否生成 3～5 環任務鏈，存於 state.dynamicStories（不污染全域 stories.json）。
// - 獎勵完全走 data/rules/quest_chain_rewards.json 的預設分檔表（金／銀／銅三檔），不走怪異隨機池。
// - 追蹤過程中的檢定成功／失敗與戰鬥勝負：累計多次檢定失敗直接宣告任務鏈失敗並承擔代價。

import rewardRulesJson from '@data/rules/quest_chain_rewards.json'
import {
  ATTR_IDS, enemies, geography, itemDef, locationById,
  type AttrId, type DungeonLayerId, type EncounterGroup, type GuildRank, type StoryCheck, type StoryCombatSpec, type StoryNode, type StoryOption, type StoryOutcome, type StoryPlace,
} from './data'
import type { RewardEffect } from './effects'
import { blockKeys, currentArea, DUNGEON_LAYERS, settlementArea, type CellKind } from './grid'
import { playerRank } from './guild'
import { RANK_ORDER } from './materialQuests'
import { formatMoney } from './money'
import { pcOf } from './party'
import type {
  DynamicStoryDef, GameState, PendingChainOffer, QuestChainTheme, QuestChainTier, StoryChainStats,
} from './types'

const STORY_CELLS: CellKind[] = ['inn', 'guild', 'tavern', 'shop', 'temple', 'gate', 'brothel', 'smithy', 'tailor', 'jeweler', 'magic', 'informant', 'tattoo', 'carver']
const hasFacility = (location: string, kind: CellKind): boolean =>
  blockKeys(location).some((k) => settlementArea(k)?.cells.some((c) => c.kind === kind))

export const MAX_ACTIVE_DYNAMIC_CHAINS = 2

interface RewardPackageBand {
  min_rank: GuildRank
  items: { name: string; qty: number }[]
}

interface RewardThemeRule {
  name: string
  money_weight: number
  xp_weight: number
  rep_weight: number
  packages: Record<'gold' | 'silver' | 'bronze', RewardPackageBand[]>
}

interface QuestChainRewardRules {
  length_multipliers: Record<string, number>
  max_failures_by_length: Record<string, number>
  tiers: Record<'gold' | 'silver' | 'bronze', {
    label: string
    short: string
    money_mult: number
    xp_mult: number
    merit_bonus: number
    rep_bonus: number
    max_failures: number
  }>
  failure_penalty: {
    reputation_delta: number
    stamina_delta: number
    label: string
  }
  ranks: Record<GuildRank, { money: number; xp: number; merit: number; reputation: number }>
  themes: Record<QuestChainTheme, RewardThemeRule>
}

export const questChainRewardRules = rewardRulesJson as unknown as QuestChainRewardRules

export const CHAIN_THEMES: Record<QuestChainTheme, string> = {
  combat: questChainRewardRules.themes.combat.name,
  mystery: questChainRewardRules.themes.mystery.name,
  diplomacy: questChainRewardRules.themes.diplomacy.name,
  treasure: questChainRewardRules.themes.treasure.name,
}

export function clampNodeCount(n: number): 3 | 4 | 5 {
  if (n <= 3) return 3
  if (n >= 5) return 5
  return 4
}

export function maxFailuresForLength(nodeCount: number): number {
  const key = String(clampNodeCount(nodeCount))
  return questChainRewardRules.max_failures_by_length[key] ?? 3
}

/** 依檢定失敗與戰鬥失利次數決定最終報酬檔位（金／銀／銅） */
export function evaluateChainTier(stats: StoryChainStats | undefined, maxFailures: number): 'gold' | 'silver' | 'bronze' {
  const fails = stats?.checksFailed ?? 0
  const losses = stats?.combatsLost ?? 0
  if (fails === 0 && losses === 0) return 'gold'
  if (fails <= 1 && losses === 0 && fails < maxFailures) return 'silver'
  return 'bronze'
}

export function chainTierInfo(tier: QuestChainTier): { label: string; short: string } {
  if (tier === 'failed') return { label: questChainRewardRules.failure_penalty.label, short: '失敗' }
  const t = questChainRewardRules.tiers[tier]
  return { label: t.label, short: t.short }
}

function pickPackageItems(bands: RewardPackageBand[], rank: GuildRank): { name: string; qty: number }[] {
  const idx = RANK_ORDER.indexOf(rank)
  let picked = bands[0]?.items ?? []
  for (const b of bands) {
    if (RANK_ORDER.indexOf(b.min_rank) <= idx) picked = b.items
  }
  return picked.filter((i) => !!itemDef(i.name))
}

export interface PresetRewardBundle {
  tier: 'gold' | 'silver' | 'bronze'
  label: string
  short: string
  money: number
  xp: number
  merit: number
  reputation: number
  items: { name: string; qty: number }[]
  effects: RewardEffect[]
  summaryText: string
}

/** 依公會階級 × 環數 × 主題 × 檢定表現檔位，算出 100% 預設確定的報酬包 */
export function buildPresetChainRewards(
  rank: GuildRank,
  nodeCount: number,
  theme: QuestChainTheme,
  tier: 'gold' | 'silver' | 'bronze',
  storyTitle?: string,
): PresetRewardBundle {
  const countKey = String(clampNodeCount(nodeCount))
  const lenMult = questChainRewardRules.length_multipliers[countKey] ?? 1
  const rankBase = questChainRewardRules.ranks[rank] ?? questChainRewardRules.ranks.E
  const themeRule = questChainRewardRules.themes[theme] ?? questChainRewardRules.themes.combat
  const tierRule = questChainRewardRules.tiers[tier]

  const money = Math.max(20, Math.round((rankBase.money * lenMult * themeRule.money_weight * tierRule.money_mult) / 5) * 5)
  const xp = Math.max(30, Math.round((rankBase.xp * lenMult * themeRule.xp_weight * tierRule.xp_mult) / 5) * 5)
  const merit = Math.max(2, Math.round(rankBase.merit * lenMult) + tierRule.merit_bonus)
  const reputation = Math.max(1, Math.round(rankBase.reputation * themeRule.rep_weight) + tierRule.rep_bonus)
  const items = pickPackageItems(themeRule.packages[tier], rank)

  const effects: RewardEffect[] = [
    { type: 'money', amount: money },
    { type: 'xp', amount: xp },
    { type: 'reputation', faction: 'local', delta: reputation },
    ...items.map((it): RewardEffect => ({ type: 'item', name: it.name, qty: it.qty })),
  ]
  if (storyTitle) {
    effects.push({
      type: 'memory',
      summary: `完成了動態任務鏈「${storyTitle}」（${tierRule.short}評價）。`,
      importance: tier === 'gold' ? 3 : 2,
    })
  }

  const itemText = items.map((i) => `${i.name}×${i.qty}`).join('、')
  const summaryText = `${formatMoney(money)}、經驗 +${xp}、功績 +${merit}、本地聲望 +${reputation}${itemText ? `、${itemText}` : ''}`
  return { tier, label: tierRule.label, short: tierRule.short, money, xp, merit, reputation, items, effects, summaryText }
}

/** 列出金／銀／銅三檔預覽（供 UI 展示讓玩家清楚知道檢定表現對最終報酬的影響） */
export function rewardPreviewTiers(rank: GuildRank, nodeCount: number, theme: QuestChainTheme) {
  return {
    gold: buildPresetChainRewards(rank, nodeCount, theme, 'gold'),
    silver: buildPresetChainRewards(rank, nodeCount, theme, 'silver'),
    bronze: buildPresetChainRewards(rank, nodeCount, theme, 'bronze'),
    maxFailures: maxFailuresForLength(nodeCount),
    failurePenalty: questChainRewardRules.failure_penalty,
  }
}

export function activeDynamicChains(state: GameState): DynamicStoryDef[] {
  const defs = state.dynamicStories ?? {}
  return Object.values(defs).filter((d) => state.stories?.[d.id]?.status === 'active')
}

/** 兩次動態任務鏈邀請之間的最小冷卻小時數（48 小時 / 2 天） */
export const QUEST_CHAIN_OFFER_COOLDOWN_HOURS = 48
/** 旅途事件結束後提出動態任務鏈延伸的機率（避免每次旅途事件後 100% 連環雙彈窗） */
export const ROAD_QUEST_CHAIN_OFFER_CHANCE = 0.2

function currentGameHours(state: GameState): number {
  return (state.time.day - 1) * 24 + (state.time.hour ?? 0) + (state.time.minute ?? 0) / 60
}

export function canOfferQuestChain(state: GameState, opts?: { ignoreCooldown?: boolean }): boolean {
  if (state.pendingChainOffer) return false
  if (activeDynamicChains(state).length >= MAX_ACTIVE_DYNAMIC_CHAINS) return false
  if (!opts?.ignoreCooldown && state.lastChainOfferHours !== undefined) {
    const elapsed = currentGameHours(state) - state.lastChainOfferHours
    if (elapsed >= 0 && elapsed < QUEST_CHAIN_OFFER_COOLDOWN_HOURS) return false
  }
  return true
}

/** 隨機事件結束後掛上一個「要不要延伸成 3～5 環任務鏈？」的提議 */
export function offerQuestChain(state: GameState, input: Omit<PendingChainOffer, 'id' | 'day'>): PendingChainOffer | undefined {
  const bypassThrottle = !!input.debugCot || input.source === 'custom'
  if (!canOfferQuestChain(state, { ignoreCooldown: bypassThrottle })) return undefined
  if (!bypassThrottle && input.source === 'road' && Math.random() >= ROAD_QUEST_CHAIN_OFFER_CHANCE) {
    return undefined
  }
  const offer: PendingChainOffer = {
    ...input,
    id: `chain_offer_${state.time.day}_${state.time.hour}_${state.time.minute ?? 0}_${Math.floor(Math.random() * 9000 + 1000)}`,
    day: state.time.day,
  }
  state.pendingChainOffer = offer
  state.lastChainOfferHours = currentGameHours(state)
  return offer
}

export function dismissQuestChainOffer(state: GameState) {
  delete state.pendingChainOffer
  state.lastChainOfferHours = currentGameHours(state)
}

/** 找離目前位置最近的聚落（若已在聚落就是原地，若在地下城則找同地區聚落） */
export function nearestSettlementId(state: GameState): string {
  const cur = locationById(state.location)
  if (cur.type !== 'dungeon') return cur.id
  const sameRegion = geography.locations.find((l) => l.region === cur.region && l.type !== 'dungeon')
  return sameRegion?.id ?? geography.locations.find((l) => l.type !== 'dungeon')?.id ?? 'dawnlight'
}

/** 合法的設施清單（該聚落真正有的設施） */
export function availableFacilitiesFor(locationId: string): CellKind[] {
  return STORY_CELLS.filter((c) => hasFacility(locationId, c))
}

/** 挑符合主角等級 ±2 的真實怪物 id */
export function pickBalancedEnemyId(level: number, hint?: string): string {
  if (hint && enemies[hint]) return hint
  const list = Object.values(enemies).filter((e) => !e.boss)
  const near = list.filter((e) => Math.abs(e.level - level) <= 2)
  const pool = near.length ? near : list
  pool.sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level))
  return pool[0]?.id ?? 'bandit'
}

// ---- AI 回覆清洗與防死鎖組裝 ----

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const trimStr = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) : fallback) || fallback

function sanitizeTheme(v: unknown): QuestChainTheme {
  if (v === 'combat' || v === 'mystery' || v === 'diplomacy' || v === 'treasure') return v
  return 'combat'
}

function sanitizeAttrs(rawAttr: unknown, rawAttrs: unknown): { attr: AttrId; attrs?: AttrId[] } {
  const valid = (x: unknown): x is AttrId => typeof x === 'string' && (ATTR_IDS as readonly string[]).includes(x)
  const arr = Array.isArray(rawAttrs) ? [...new Set(rawAttrs.filter(valid))] : []
  if (arr.length >= 2) return { attr: arr[0]!, attrs: [arr[0]!, arr[1]!] }
  if (arr.length === 1) return { attr: arr[0]! }
  if (valid(rawAttr)) return { attr: rawAttr }
  return { attr: 'cha' }
}

function clampDc(raw: unknown, pcLevel: number): number {
  const base = 11 + Math.min(6, Math.floor(pcLevel / 3))
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : base
  return Math.max(9, Math.min(20, n))
}

function sanitizeEncounter(raw: unknown, pcLevel: number): EncounterGroup {
  const out: EncounterGroup = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (Array.isArray(item) && typeof item[0] === 'string') {
        const id = pickBalancedEnemyId(pcLevel, item[0])
        const qty = Math.max(1, Math.min(3, Math.round(Number(item[1]) || 1)))
        out.push([id, qty])
      } else if (isObj(item) && typeof item.id === 'string') {
        const id = pickBalancedEnemyId(pcLevel, item.id)
        const qty = Math.max(1, Math.min(3, Math.round(Number(item.qty) || 1)))
        out.push([id, qty])
      }
      if (out.length >= 2) break
    }
  }
  if (!out.length) out.push([pickBalancedEnemyId(pcLevel, 'bandit'), 2])
  return out
}

function currentDungeonLayer(state: GameState): DungeonLayerId {
  try {
    const area = currentArea(state)
    if (area.kind === 'dungeon') {
      const id = DUNGEON_LAYERS[area.layer ?? 0]?.id as DungeonLayerId | undefined
      if (id) return id
    }
  } catch { /* ignore */ }
  return 'outskirts'
}

function sanitizePlace(raw: unknown, state: GameState, settlementId: string, idx: number): StoryPlace {
  const facilities = availableFacilitiesFor(settlementId)
  const fallbackCell: CellKind = facilities[idx % Math.max(1, facilities.length)] ?? 'tavern'
  const curLoc = locationById(state.location)
  const curLayer = currentDungeonLayer(state)
  if (!isObj(raw)) {
    if (idx === 0 && curLoc.type === 'dungeon') return { where: 'dungeon', location: curLoc.id, layer: curLayer }
    if (idx === 0) return { where: 'settlement', location: settlementId }
    return { where: 'cell', location: settlementId, cell: fallbackCell }
  }
  const where = raw.where
  const locId = typeof raw.location === 'string' && geography.locations.some((l) => l.id === raw.location)
    ? raw.location
    : (where === 'dungeon' && curLoc.type === 'dungeon' ? curLoc.id : settlementId)
  const loc = locationById(locId)

  if (where === 'dungeon' && loc.type === 'dungeon') {
    if (idx === 0 && loc.id === curLoc.id) return { where: 'dungeon', location: loc.id, layer: curLayer }
    const layer: DungeonLayerId = raw.layer === 'outskirts' || raw.layer === 'shallow' || raw.layer === 'middle' || raw.layer === 'deep'
      ? raw.layer
      : curLayer
    return { where: 'dungeon', location: loc.id, layer }
  }
  if (where === 'outskirts' && loc.type !== 'dungeon') {
    return { where: 'outskirts', location: loc.id }
  }
  if (where === 'cell' && loc.type !== 'dungeon') {
    const cell = typeof raw.cell === 'string' && hasFacility(loc.id, raw.cell as CellKind)
      ? (raw.cell as CellKind)
      : (availableFacilitiesFor(loc.id)[0] ?? fallbackCell)
    return { where: 'cell', location: loc.id, cell }
  }
  if (loc.type === 'dungeon') return { where: 'dungeon', location: loc.id, layer: curLayer }
  return { where: 'settlement', location: loc.id }
}

function sanitizeCostEffect(raw: unknown): RewardEffect[] | undefined {
  if (!isObj(raw)) return undefined
  const out: RewardEffect[] = []
  if (typeof raw.cost_cc === 'number' && Number.isFinite(raw.cost_cc) && raw.cost_cc > 0) {
    out.push({ type: 'money', amount: -Math.min(120, Math.max(5, Math.round(raw.cost_cc))) })
  }
  if (typeof raw.cost_item === 'string' && itemDef(raw.cost_item)) {
    out.push({ type: 'item', name: raw.cost_item, qty: -1 })
  }
  return out.length ? out : undefined
}

/**
 * 把 AI 回傳的任務鏈 JSON 清洗、校驗、防死鎖並組裝成可直接執行的 DynamicStoryDef。
 * 失敗（少於 3 環或結構不合法）時丟出明確錯誤文字（供自動重試修正）。
 */
export function sanitizeDynamicQuestChain(
  state: GameState,
  raw: unknown,
  offer: PendingChainOffer,
  generatedBy: 'ai' | 'fallback',
): DynamicStoryDef {
  if (!isObj(raw)) throw new Error('回覆不是合法的 JSON 物件')
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes.filter(isObj) : []
  if (rawNodes.length < 3) throw new Error(`任務節點至少需要 3 個，目前只有 ${rawNodes.length} 個`)
  const sliced = rawNodes.slice(0, 5)
  const nodeCount = clampNodeCount(sliced.length)
  const pc = pcOf(state)
  const rank = playerRank(state)
  const settlementId = nearestSettlementId(state)

  const id = `dyn_${Date.now().toString(36)}_${Math.floor(Math.random() * 900 + 100)}`
  const flagPrefix = `${id}_s`
  const theme = sanitizeTheme(raw.theme)
  const title = trimStr(raw.title, 28, `${offer.title}的後續`)
  const summary = trimStr(raw.summary, 220, `由「${offer.title}」延伸而來的 ${nodeCount} 環冒險任務鏈。`)
  const chainOfThought = trimStr(raw.chain_of_thought, 2500, '')
  const maxFailures = maxFailuresForLength(nodeCount)

  let combatNodesUsed = 0
  const nodes: StoryNode[] = sliced.map((rn, idx) => {
    const isLast = idx === sliced.length - 1
    const nodeId = `n${idx + 1}`
    const prevFlag = `${flagPrefix}${idx}`
    const nextFlag = `${flagPrefix}${idx + 1}`
    const rawKind = rn.kind
    let kind: StoryNode['kind'] = rawKind === 'combat' || rawKind === 'choice' || rawKind === 'check' || rawKind === 'story' ? rawKind : 'choice'
    if (kind === 'combat') {
      combatNodesUsed++
      if (combatNodesUsed > 2) kind = 'choice'
    }
    const at = sanitizePlace(rn.at, state, settlementId, idx)
    const nodeTitle = trimStr(rn.title, 26, `第 ${idx + 1} 環`)
    const nodeText = trimStr(rn.text, 360, '你抵達了目標地點，準備處理眼前的狀況。')

    const makeAdvanceOutcome = (text: string, extra?: { effects?: RewardEffect[]; combat?: StoryCombatSpec; complete?: boolean; fail_quest?: boolean }): StoryOutcome => ({
      text,
      ...(extra?.effects?.length ? { effects: extra.effects } : {}),
      ...(extra?.combat ? { combat: extra.combat } : {}),
      ...(isLast || extra?.complete ? { complete: true } : { set_flags: [nextFlag] }),
      ...(extra?.fail_quest ? { fail_quest: true, complete: undefined, set_flags: undefined } : {}),
    })

    if (kind === 'combat') {
      const enemiesGroup = sanitizeEncounter(rn.enemies, pc.level)
      return {
        id: nodeId,
        title: nodeTitle,
        text: nodeText,
        at,
        requires: { flags: [prevFlag] },
        kind: 'combat',
        enemies: enemiesGroup,
        success: makeAdvanceOutcome(trimStr(rn.win_text, 220, '你擊退了阻路的敵手，順利推進局勢。')),
        fail: {
          text: trimStr(rn.lose_text, 220, '你暫時不敵，先撤出戰場重整旗鼓，之後可以再來挑戰。'),
          retry: true,
        },
      }
    }

    if (kind === 'check') {
      const checkObj = isObj(rn.check) ? rn.check : rn
      const { attr, attrs } = sanitizeAttrs(checkObj.attr, checkObj.attrs)
      const check: StoryCheck = { attr, ...(attrs ? { attrs } : {}), dc: clampDc(checkObj.dc, pc.level) }
      return {
        id: nodeId,
        title: nodeTitle,
        text: nodeText,
        at,
        requires: { flags: [prevFlag] },
        kind: 'check',
        check,
        success: makeAdvanceOutcome(trimStr(rn.success_text, 220, '檢定順利過關，你掌握了主動權。')),
        fail: makeAdvanceOutcome(trimStr(rn.fail_text, 220, '行動出了岔子，你付出代價後勉強穩住線索繼續推進。'), {
          effects: [{ type: 'hp', target: 'pc', ratio: -0.08 }],
        }),
      }
    }

    if (kind === 'story') {
      return {
        id: nodeId,
        title: nodeTitle,
        text: nodeText,
        at,
        requires: { flags: [prevFlag] },
        kind: 'story',
        success: makeAdvanceOutcome(trimStr(rn.success_text, 220, '事情告一段落，新的線索指向下一站。')),
      }
    }

    // choice 節點：多策略選擇題（單/雙屬性檢定、花錢/物品免檢定、直接開戰、失敗轉開戰）
    const rawOpts = Array.isArray(rn.options) ? rn.options.filter(isObj) : []
    const options: StoryOption[] = rawOpts.slice(0, 4).map((ro, oi) => {
      const label = trimStr(ro.label, 34, `策略 ${oi + 1}`)
      const optType = ro.type
      // 1) 直接開戰選項
      if (optType === 'combat' || ro.combat === true || isObj(ro.combat)) {
        const cObj = isObj(ro.combat) ? ro.combat : ro
        const enemiesGroup = sanitizeEncounter(cObj.enemies ?? ro.enemies, pc.level)
        const combatSpec: StoryCombatSpec = {
          enemies: enemiesGroup,
          scene: `${nodeTitle}・${label}`,
          onWin: makeAdvanceOutcome(trimStr(ro.success_text ?? cObj.win_text, 220, '戰鬥告捷，你迫使局勢照你的步調推進。')),
          onLose: { text: trimStr(ro.fail_text ?? cObj.lose_text, 220, '這一仗沒佔到便宜，你先暫退重整再來。'), retry: true },
        }
        return { label, combat: combatSpec }
      }
      // 2) 有檢定的策略選項（單屬性或雙屬性）
      if (isObj(ro.check) || optType === 'check' || ro.attr || ro.attrs) {
        const checkSrc = isObj(ro.check) ? ro.check : ro
        const { attr, attrs } = sanitizeAttrs(checkSrc.attr, checkSrc.attrs)
        const check: StoryCheck = { attr, ...(attrs ? { attrs } : {}), dc: clampDc(checkSrc.dc, pc.level) }
        const failStartsCombat = ro.fail_combat === true || isObj(ro.fail_combat)
        let failCombat: StoryCombatSpec | undefined
        if (failStartsCombat) {
          const fcObj = isObj(ro.fail_combat) ? ro.fail_combat : ro
          failCombat = {
            enemies: sanitizeEncounter(fcObj.enemies, pc.level),
            scene: `${nodeTitle}・談判破裂`,
            onWin: makeAdvanceOutcome(trimStr(fcObj.win_text, 220, '雖然談判破裂，你靠武力壓制了對方並強行推進線索。')),
            onLose: { text: trimStr(fcObj.lose_text, 220, '情勢失控，你負傷退開，得先整頓再作打算。'), retry: true },
          }
        }
        return {
          label,
          check,
          success: makeAdvanceOutcome(trimStr(ro.success_text, 220, '你的應對奏效了，順利打開局面。')),
          fail: failCombat
            ? { text: trimStr(ro.fail_text, 220, '交涉徹底談崩，對方當場翻臉拔出武器！'), combat: failCombat }
            : makeAdvanceOutcome(trimStr(ro.fail_text, 220, '判斷失準讓你吃了點虧，但仍勉強摸到了下一步的線索。'), {
                effects: [{ type: 'hp', target: 'pc', ratio: -0.06 }],
              }),
        }
      }
      // 3) 付費／物品免檢定或直接推進選項
      const costEffects = sanitizeCostEffect(ro)
      return {
        label,
        success: makeAdvanceOutcome(trimStr(ro.success_text, 220, '你果斷付諸行動，順利推進到下一步。'), { effects: costEffects }),
      }
    })

    // 若 AI 沒給選項，保底補兩個合法選項避免空卡片
    if (!options.length) {
      options.push(
        {
          label: '冷靜分析並說服對方',
          check: { attr: 'cha', attrs: ['cha', 'int'], dc: clampDc(12, pc.level) },
          success: makeAdvanceOutcome('你的論述切中要害，對方鬆口透露了關鍵線索。'),
          fail: makeAdvanceOutcome('對方半信半疑，但你仍從隻言片語裡拼出了下一步去向。'),
        },
        {
          label: '強勢壓迫對方讓步',
          check: { attr: 'str', dc: clampDc(13, pc.level) },
          success: makeAdvanceOutcome('你的氣場壓制了局面，順利推進。'),
          fail: makeAdvanceOutcome('對方被激怒後匆忙逃竄，你只能循著痕跡繼續追查。'),
        },
      )
    }

    return {
      id: nodeId,
      title: nodeTitle,
      text: nodeText,
      at,
      requires: { flags: [prevFlag] },
      kind: 'choice',
      options,
    }
  })

  // 預先填入銀檔基準報酬做參考（實際完成時依金／銀／銅動態結算！）
  const silverPreview = buildPresetChainRewards(rank, nodeCount, theme, 'silver', title)

  return {
    id,
    title,
    summary,
    rank,
    start: { kind: 'manual', location: settlementId, text: summary },
    start_flags: [`${flagPrefix}0`],
    nodes,
    rewards: silverPreview.effects,
    merit: silverPreview.merit,
    dynamic: {
      theme,
      nodeCount,
      maxFailures,
      sourceEvent: {
        title: offer.title,
        summary: offer.summary,
        location: offer.location,
        source: offer.source,
      },
      ...(chainOfThought ? { chainOfThought } : {}),
      ...(offer.debugCot ? { debugCot: true } : {}),
      generatedBy,
    },
  }
}

/** 離線／無 API Key 測試時使用的結構化本地範本（與我們討論的「鐵籠少女」4 環沙盤完全一致，供測試或無網路時體驗） */
export function buildFallbackQuestChain(state: GameState, offer: PendingChainOffer): DynamicStoryDef {
  const pc = pcOf(state)
  const settlementId = nearestSettlementId(state)
  const settlementName = locationById(settlementId).name
  const curLoc = locationById(state.location)
  const facilities = availableFacilitiesFor(settlementId)
  const tavernCell: CellKind = facilities.includes('tavern') ? 'tavern' : (facilities[0] ?? 'guild')
  const templeCell: CellKind = facilities.includes('temple') ? 'temple' : (facilities.includes('guild') ? 'guild' : tavernCell)
  const dcEasy = clampDc(11, pc.level)
  const dcMid = clampDc(13, pc.level)
  const dcHard = clampDc(14, pc.level)
  const banditId = pickBalancedEnemyId(pc.level, 'bandit')
  const goblinId = pickBalancedEnemyId(pc.level, 'goblin')

  const isMaiden = offer.title.includes('少女') || offer.summary.includes('灰鴉') || offer.summary.includes('鐵籠')
  const raw = isMaiden
    ? {
        chain_of_thought: [
          `【1. 事件錨點拆解】觸發事件發生在「${curLoc.name}」：主角救出縮在鐵籠裡、手握斷裂灰鴉銅牌的少女。這是一個天然帶有懸疑與救援張力的開頭，適合收束成 4 環任務鏈，主題選 combat（討伐與救援）。`,
          `【2. 節奏與檢定設計】第 1 環留在原地，透過「魅力+智力安撫」「智力驗牌」「消耗乾糧免檢定」三條路徑開場；第 2 環引導玩家回「${settlementName}」酒館找灰鴉接頭人，把五維檢定（魅力+智力說服、力量威嚇失敗翻臉開打、靈巧偷聽、花錢買線索、直接拔劍）全部放進選擇題；第 3 環在近郊廢棄穀倉進入 3D 戰典清剿頭目；第 4 環回神殿交付收尾。`,
          `【3. 三檔報酬與失敗代價】全鏈設最大容錯 3 次檢定失敗：0 敗拿金檔（130% 預設禮包）、1 敗拿銀檔（100%）、2 敗拿銅檔（65%），累計滿 3 次檢定失敗則灰鴉團提前轉移人質、任務鏈直接失敗並承擔聲望與體力代價。`,
        ].join('\n'),
        title: '鐵籠裡的微光',
        summary: `你從${curLoc.name}的鐵籠救出瑟瑟發抖的藥草商學徒莉婭，順著她攥著的灰鴉銅牌，追查盤踞在${settlementName}暗處的拐賣團夥。`,
        theme: 'combat',
        nodes: [
          {
            title: '籠外的低語',
            kind: 'choice',
            at: curLoc.type === 'dungeon' ? { where: 'dungeon', location: curLoc.id, layer: 'shallow' } : { where: 'settlement', location: settlementId },
            text: '鐵籠打開後，少女莉婭仍抱膝發抖，手里緊緊攥著半枚刻著黑鳥的灰鴉銅牌。通道遠處隱約還有聲響，你得盡快安撫她並問清來龍去脈。',
            options: [
              {
                label: '輕聲安撫並引導她回憶細節',
                check: { attrs: ['cha', 'fai'], dc: dcEasy },
                success_text: '莉婭逐漸止住哭泣，說出灰鴉接頭人左臉帶疤、常在酒館陰影角落碰頭。',
                fail_text: '她驚魂未定語無倫次，只顫抖著把沾有黑麥酒味的銅牌塞進你手裡。',
              },
              {
                label: '端詳銅牌刻痕與鐵籠鎖具',
                check: { attr: 'int', dc: dcMid },
                success_text: '你一眼認出這是城內走私團夥「灰鴉」的暗記，鎖上還留著酒館特有的松油味。',
                fail_text: '銅牌磨損嚴重看不全銘文，但你仍從殘痕判斷線索指向附近聚落。',
              },
              {
                label: '塞給她一份乾糧先安撫情緒',
                cost_item: '乾糧',
                success_text: '吃下乾糧後她終於平靜下來，清楚說出灰鴉幫在酒館的接頭暗號。',
              },
            ],
          },
          {
            title: '酒館暗角的灰鴉',
            kind: 'choice',
            at: { where: 'cell', location: settlementId, cell: tavernCell },
            text: `來到${settlementName}熱鬧的酒館，角落一名左臉帶疤的漢子正摩挲著同款灰鴉銅牌，身旁坐著兩名虎視眈眈的打手。`,
            options: [
              {
                label: '亮出半枚銅牌假裝買家套話',
                check: { attrs: ['cha', 'int'], dc: dcMid },
                success_text: '疤臉信以為真，壓低聲音吐露出近郊廢棄穀倉的藏匿點與換班時辰。',
                fail_text: '他一眼看穿你的偽裝，怒罵著掀翻酒桌抽刀圍了上來！',
                fail_combat: {
                  enemies: [[banditId, 2]],
                  win_text: '你三兩下放倒了這群狂徒，從疤臉懷裡搜出一張標著近郊穀倉的草圖。',
                },
              },
              {
                label: '按住劍柄逼近桌前當場威嚇',
                check: { attr: 'str', dc: dcHard },
                success_text: '凌厲的殺氣鎮住了疤臉，他冷汗直流地交出近郊穀倉鑰匙求你放他一馬。',
                fail_text: '疤臉惱羞成怒，吹起口哨叫幫手拔刀相向！',
                fail_combat: {
                  enemies: [[banditId, 2]],
                  win_text: '制伏打手後，你逼問出了灰鴉團在近郊廢棄穀倉的據點。',
                },
              },
              {
                label: '躲進吧台陰影竊聽交易內容',
                check: { attr: 'dex', dc: dcMid },
                success_text: '你毫無聲息地聽清了他們今晚要在近郊廢棄穀倉轉移人質的計畫。',
                fail_text: '踩響木板驚動了對方，他們倉皇撤離時掉下一張寫著近郊穀倉的字條。',
              },
              {
                label: '直接拔劍掀桌，先打再問！',
                type: 'combat',
                enemies: [[banditId, 2]],
                success_text: '乾脆俐落擺平了酒館暗角的打手，你從對方身上搜出了近郊穀倉地圖。',
              },
              {
                label: '掏出 30 白鸛幣向熟客買下情報',
                cost_cc: 30,
                success_text: '拿了錢的線人悄悄把一張標明近郊廢棄穀倉位置的小紙條推到你杯底。',
              },
            ],
          },
          {
            title: '近郊穀倉清剿',
            kind: 'combat',
            at: { where: 'outskirts', location: settlementId },
            text: `循著線索摸到${settlementName}近郊的廢棄穀倉，灰鴉小頭目正帶著爪牙清點裝籠的貨物，看見你闖入立刻拔刃迎戰！`,
            enemies: [[banditId, 2], [goblinId, 1]],
            win_text: '灰鴉團餘黨被一網打盡，你撬開剩餘的囚籠並收走了記錄罪證的帳冊。',
            lose_text: '敵人配合刁鑽，你先護著隊友暫時退開，休整後再回來清剿。',
          },
          {
            title: '微光歸處',
            kind: 'choice',
            at: { where: 'cell', location: settlementId, cell: templeCell },
            text: `回到${settlementName}，滿頭白髮的藥草商流著淚抱住平安歸來的莉婭，城衛官也接過灰鴉帳冊向你致意。`,
            options: [
              {
                label: '欣然收下眾人湊齊的謝禮與賞金',
                success_text: '老藥草商與城衛官鄭重向你道謝，這段仗義相救的故事很快在城裡傳開。',
              },
              {
                label: '提醒衛隊嚴查餘黨，只願此城安寧',
                check: { attrs: ['cha', 'fai'], dc: dcEasy },
                success_text: '你的胸襟贏得了滿堂敬意，城衛官立誓徹底肅清灰鴉殘黨並獻上厚禮。',
                fail_text: '衛隊雖然動作拖沓，但仍按規矩替你記下了這份功勞。',
              },
            ],
          },
        ],
      }
    : {
        chain_of_thought: [
          `【1. 隨機事件銜接】由事件「${offer.title}」延伸，將玩家從「${curLoc.name}」引導至「${settlementName}」展開 3 環追查。`,
          `【2. 多樣化檢定與衝突】第 1 環提供五維多策略檢定與花費繞道；第 2 環進入近郊實戰清剿幕後阻礙；第 3 環回聚落交差領取依表現分檔的預設報酬。`,
          `【3. 風險與代價】累計 2 次檢定失敗會使局勢失控導致任務失敗。`,
        ].join('\n'),
        title: `${offer.title}・餘波追查`,
        summary: `順著「${offer.title}」留下的異狀追查下去，揭開${settlementName}周邊暗潮湧動的真相。`,
        theme: 'mystery',
        nodes: [
          {
            title: '追尋遺留線索',
            kind: 'choice',
            at: curLoc.type === 'dungeon' ? { where: 'dungeon', location: curLoc.id, layer: 'shallow' } : { where: 'cell', location: settlementId, cell: tavernCell },
            text: `剛經歷了「${offer.title}」，你隱約覺得此事背後另有文章，決定先從眼前的蛛絲馬跡查起。`,
            options: [
              {
                label: '細心推敲現場痕跡與目擊說詞',
                check: { attrs: ['int', 'cha'], dc: dcMid },
                success_text: '你迅速理清了矛盾之處，鎖定幕後主使就在近郊活動。',
                fail_text: '線索零散花了不少工夫，勉強拼湊出近郊的大致方位。',
              },
              {
                label: '憑直覺與敏銳身手追蹤腳印',
                check: { attr: 'dex', dc: dcMid },
                success_text: '你沿著隱蔽的足跡一路追到近郊邊緣，沒有打草驚蛇。',
                fail_text: '足跡在泥地斷了，只好繞遠路打聽近郊的異常動靜。',
              },
              {
                label: '花 25 白鸛幣找在地人帶路',
                cost_cc: 25,
                success_text: '熟門熟路的嚮導直接把你領向了近郊的關鍵地點。',
              },
            ],
          },
          {
            title: '近郊遭遇阻截',
            kind: 'combat',
            at: { where: 'outskirts', location: settlementId },
            text: `你剛逼近${settlementName}近郊的異常地點，潛伏在暗處的幕後爪牙便跳出來試圖滅口！`,
            enemies: [[banditId, 2]],
            win_text: '擊潰伏兵後，你從現場找到了足以結案的關鍵物證。',
            lose_text: '對方來勢洶洶，你決定先撤退整補再捲土重來。',
          },
          {
            title: '水落石出',
            kind: 'choice',
            at: { where: 'cell', location: settlementId, cell: templeCell },
            text: `帶著物證回到${settlementName}，各方終於正視這起由「${offer.title}」引發的風波。`,
            options: [
              {
                label: '將證據公諸於眾並結算報酬',
                success_text: '真相大白，相關人等對你的果斷與調查能力讚不絕口。',
              },
              {
                label: '低調交給當地主事者換取人情',
                check: { attr: 'cha', dc: dcEasy },
                success_text: '對方十分領情，承諾日後在城裡多加照拂並奉上謝禮。',
                fail_text: '對方神色略顯猶豫，最後仍按承諾支付了酬勞。',
              },
            ],
          },
        ],
      }

  return sanitizeDynamicQuestChain(state, raw, offer, 'fallback')
}

export function extractJsonObject(raw: string): unknown {
  const text = raw.replace(/<(think[\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const candidate = fence ? fence[1]!.trim() : text
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first < 0 || last <= first) throw new Error('回覆中找不到合法的 JSON 區段')
  const slice = candidate.slice(first, last + 1)
  try {
    return JSON.parse(slice)
  } catch {
    return JSON.parse(slice.replace(/,(\s*[}\]])/g, '$1'))
  }
}

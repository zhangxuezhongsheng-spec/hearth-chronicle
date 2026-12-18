// 嘴炮系統（爐火舌戰）核心戰鬥引擎：
// - 全 NPC 皆可舌戰（依角色等級 + 爵位／社會階層 T0~T4 + 6 大原型自動生成數值與行動池）
// - 三條心理防線：📘 邏輯條（打空勝）、🔥 威懾條（打空勝）、💖 心防條（打滿勝）
// - 雙方各最多 5 個外圍論點槽、開局 5 檔優劣勢、拋硬幣先攻、每回合 3 費抽 5 牌、3~6 回合精煉節奏
// - 屬性僅影響局外（初始定力血量與冷靜上限），不污染牌面數值
// - 完整記錄每回合過程，結束後產出冒險日誌 Report 寫一篇完整正文並寫入 NPC 長期記憶

import { attrOf, mod, snapshot } from './character'
import { abilities, locationById, regionById } from './data'
import { currentArea } from './grid'
import { gainLifeSkillXp, lifeSkillLevel } from './lifeSkills'
import { npcRecord } from './npcs'
import { addWorldFame } from './nobility'
import { recordPlayerAntic } from './newspaperActions'
import { NOBLE_RANK_ORDER, resolveNpcProfession } from './npcProfessions'
import { addAffinity, pcOf } from './party'
import { Rng } from './rng'
import { raiseAlert } from './security'
import { addMemory, ensureRelationship } from './social'
import { addHours, commitReport, newReportId, withRng } from './state'
import type { GameState, NpcRecord, Report } from './types'
import {
  DEBATE_ARGUMENTS,
  DEBATE_CARDS,
  resolveCardStats,
  STARTER_DEBATE_DECK,
  type DebateArgumentDef,
  type DebateAttackStyle,
  type DebateStyle,
} from './debateCards'
import {
  pickCrowdQuip,
  pickEnemyIntentQuote,
  pickEnemyReactionQuote,
  pickPlayerCardQuote,
  type DebateEnemyMood,
} from './debateDialogues'
import {
  executeDebateGoalOnVictory,
  resolveDebateGoalSpec,
  sanitizeBlockedStyles,
  type DebateGoalExecutionResult,
  type DebateGoalKind,
  type DebateGoalOption,
} from './debateGoals'

export const MAX_DEBATE_ARG_SLOTS = 5
export const DEBATE_BASE_AP = 3
export const DEBATE_BASE_DRAW = 5
export const DEBATE_DECK_MIN = 10
export const DEBATE_DECK_MAX = 20
export const DEBATE_MAX_UPGRADE = 2
export const MAX_FREE_INTERJECTIONS = 2

export type DebateAdvantage =
  | 'player_major_disadvantage'
  | 'player_disadvantage'
  | 'balanced'
  | 'player_advantage'
  | 'player_major_advantage'

export type DebateEnemyArchetype = 'merchant' | 'guard' | 'noble' | 'cleric' | 'thug' | 'keeper'
export type DebateSocialTier = 0 | 1 | 2 | 3 | 4
export type DebateWinType = 'logic' | 'intimidate' | 'charm'
export type DebateOutcomeStatus = 'ongoing' | 'victory' | 'defeat' | 'forfeit'
export type DebateVenueKind = 'plaza' | 'hall' | 'tavern' | 'market' | 'camp'
export type DebateEnemyIntentKind =
  | 'attack'
  | 'snipe_arg'
  | 'defend'
  | 'recover'
  | 'spawn_arg'
  | 'disrupt'
  | 'charge_ult'
  | 'release_ult'

export type DebateInterjectQuality = 'fumble' | 'weak' | 'normal' | 'strong' | 'crit'
export type DebateInterjectEffectTag =
  | 'direct_hit'
  | 'break_arg'
  | 'spawn_self_arg'
  | 'debuff_atk'
  | 'gain_composure'
  | 'backfire'

export interface DebateInterjectionVerdict {
  style: DebateAttackStyle
  quality: DebateInterjectQuality
  effectTag: DebateInterjectEffectTag
  reason: string
  npcReply: string
  argName?: string
}

export interface DebateOpeningAnalysis {
  topic: string
  playerCoreArgument: string
  enemyCoreArgument: string
  recommendedStyle: DebateAttackStyle
  advantage: DebateAdvantage
  advantageReason: string
  openingLine: string
  enemyStartArgId?: string
  playerStartArgId?: string
  /** AI／規則建議本場無效／上鎖的流派（例如威懾不可強迫自由冒險者入隊） */
  blockedStyles?: DebateAttackStyle[]
  blockedReasons?: Partial<Record<DebateAttackStyle, string>>
  source: 'ai' | 'rules'
}

export interface DebateProfile {
  /** 永久收藏的話術卡牌：cardId -> 精煉升階等級（0 | 1 | 2） */
  collection: Record<string, number>
  /** 當前出戰牌組（10~20 張，允許基礎卡最多攜帶 2 張重複） */
  activeDeck: string[]
  /** 當前選用的牌組預設名 */
  activePreset: 'balanced' | 'logic' | 'intimidate' | 'charm' | 'custom'
  /** 同日防刷冷卻：`${npcId}` -> 最後一次舌戰遊戲日 */
  cooldowns: Record<string, number>
  /** 累計舌戰勝場統計 */
  wins: number
  losses: number
}

export interface DebateCardInstance {
  uid: string
  cardId: string
  upgradeLevel: number
  isTemp?: boolean
  /** 若由角色主動技能動態轉化為卡牌，保留真實技能名與圖標 */
  customName?: string
  customIcon?: string
  customDesc?: string
  fromAbility?: string
}

export interface ActiveDebateArgument {
  uid: string
  defId: string
  name: string
  icon: string
  category: DebateArgumentDef['category']
  side: 'player' | 'enemy'
  hp: number
  maxHp: number
  composure: number
  desc: string
  custom?: boolean
}

export interface DebateEnemyIntent {
  kind: DebateEnemyIntentKind
  label: string
  value: number
  targetArgUid?: string
  argDefId?: string
  quote: string
}

export interface DebateRoundLog {
  round: number
  actor: 'system' | 'player' | 'enemy' | 'crowd'
  text: string
  quote?: string
}

export interface DebateSession {
  id: string
  npcId: string
  npcName: string
  npcTitle: string
  archetype: DebateEnemyArchetype
  socialTier: DebateSocialTier
  socialTierLabel: string
  npcLevel: number
  playerGoal: string
  enemyGoal: string
  /** 本次舌戰綁定的結構化目的規格（用於真實兌現與流派禁手） */
  goalSpec: DebateGoalOption
  /** 本場無效／上鎖的流派防線（打出該流派主體傷害會被完全免疫） */
  blockedStyles: DebateAttackStyle[]
  /** 每個被鎖定流派的原因文案 */
  blockedReasons: Partial<Record<DebateAttackStyle, string>>
  contextKind: 'npc_talk' | 'story_mode' | 'gate_guard' | 'captive' | 'noble_rank' | 'trade'
  /** 依開戰地點自動生成的專屬 3D 舌戰舞台場景 */
  venueKind: DebateVenueKind
  venueName: string

  // 開場分析與硬幣先攻
  opening: DebateOpeningAnalysis
  coinFlip: 'player' | 'enemy'
  coinFlipped: boolean
  phase: 'opening' | 'coin' | 'player_turn' | 'enemy_turn' | 'ended'
  round: number

  // 我方狀態（單條定力防線 + 冷靜上限受局外屬性影響）
  playerResolve: number
  playerMaxResolve: number
  playerComposure: number
  playerComposureCap: number
  ap: number
  maxAp: number
  dominance: number
  cardsPlayedThisTurn: number
  freeInterjectionsLeft: number

  // 敵方三條防線（邏輯打空 / 威懾打空 / 心防打滿）
  enemyLogic: number
  enemyMaxLogic: number
  enemyIntimidate: number
  enemyMaxIntimidate: number
  enemyCharm: number
  enemyMaxCharm: number
  enemyComposure: number
  enemyBaseAtk: number
  enemyPermAtkBonus: number
  enemyTempAtkDelta: number
  enemyPhase2Triggered: boolean
  enemyIntent: DebateEnemyIntent
  enemyChargingUlt: boolean

  // 雙方外圍論點（各最多 5 槽）
  playerArgs: ActiveDebateArgument[]
  enemyArgs: ActiveDebateArgument[]

  // 手牌／抽牌堆／棄牌堆／消耗堆（《殺戮尖塔》完整牌組循環）
  drawPile: DebateCardInstance[]
  hand: DebateCardInstance[]
  discardPile: DebateCardInstance[]
  exhaustPile: DebateCardInstance[]
  /** 棄牌堆洗回抽牌堆次數（供前端觸發洗牌動畫） */
  reshuffleCount: number
  /** 最近一次抽入手牌的卡牌 UID 列表（供逐張飛入扇面動畫） */
  lastDrawnUids: string[]

  // 實景圍觀人數與最近氣泡（供 2.5D 街景與冒險日誌聯動）
  spectatorCount: number
  spectatorNames: string[]
  lastPlayerBubble?: string
  lastEnemyBubble?: string

  // 過程記錄與終局結果
  logs: DebateRoundLog[]
  status: DebateOutcomeStatus
  winType?: DebateWinType
  insightChoices?: string[]
  insightClaimed?: boolean
  settled?: boolean
  reportId?: string
  summaryText?: string
  /** 勝利後真實執行的遊戲世界效果結果 */
  goalExecution?: DebateGoalExecutionResult
  /** 自由目的勝利後由 AI 白名單追加兌現的條目 */
  freeFulfillNotes?: string[]
  /** 自由目的 AI 兌現是否仍在處理中 */
  freeFulfillPending?: boolean
  rngSeed: number
}

export const SOCIAL_TIER_META: Record<DebateSocialTier, { label: string; hpMult: number; atkBase: number; startArg?: string }> = {
  0: { label: '平民階層', hpMult: 1.0, atkBase: 4 },
  1: { label: '職守／老手', hpMult: 1.25, atkBase: 5, startArg: 'official_aura' },
  2: { label: '騎士／男爵級', hpMult: 1.55, atkBase: 7, startArg: 'noble_rank_t2' },
  3: { label: '子爵／伯爵級', hpMult: 1.9, atkBase: 9, startArg: 'noble_rank_t3' },
  4: { label: '公爵／王族級', hpMult: 2.35, atkBase: 11, startArg: 'noble_rank_t4' },
}

export const ADVANTAGE_LABEL: Record<DebateAdvantage, string> = {
  player_major_disadvantage: '我方大劣',
  player_disadvantage: '我方小劣',
  balanced: '勢均力敵',
  player_advantage: '我方小優',
  player_major_advantage: '我方大優',
}

export const STYLE_LABEL: Record<DebateAttackStyle, string> = {
  logic: '📘 邏輯拆招流',
  intimidate: '🔥 威懾速推流',
  charm: '💖 魅惑攻心流',
}

let uidCounter = 1
function nextUid(prefix: string): string {
  uidCounter += 1
  return `${prefix}_${uidCounter}`
}

/** 確保玩家存檔擁有「話術典籍」收藏冊與預設牌組（100% 兼容舊存檔） */
export function ensureDebateProfile(state: GameState): DebateProfile {
  if (!state.debate) {
    const pc = pcOf(state)
    const collection: Record<string, number> = {}
    for (const id of STARTER_DEBATE_DECK) {
      if (!(id in collection)) collection[id] = 0
    }
    const activeDeck = [...STARTER_DEBATE_DECK]
    // 依主角職業自動解鎖 1 張職業招牌卡加入收藏冊與起手牌組
    for (const card of Object.values(DEBATE_CARDS)) {
      if (card.source === 'class' && card.classes?.includes(pc.class)) {
        collection[card.id] = 0
        if (activeDeck.length < 14 && !activeDeck.includes(card.id)) {
          activeDeck.push(card.id)
        }
      }
    }
    state.debate = {
      collection,
      activeDeck,
      activePreset: 'balanced',
      cooldowns: {},
      wins: 0,
      losses: 0,
    }
  }
  // 確保至少所有起手基礎卡都在收藏冊內
  for (const id of STARTER_DEBATE_DECK) {
    if (state.debate.collection[id] === undefined) state.debate.collection[id] = 0
  }
  if (!state.debate.activeDeck?.length || state.debate.activeDeck.length < DEBATE_DECK_MIN) {
    state.debate.activeDeck = [...STARTER_DEBATE_DECK]
  }
  return state.debate
}

/** 獲得一張新話術卡：若尚未擁有則收錄收藏冊；若已擁有則自動精煉升階（最高 +2 階）！ */
export function grantDebateCard(state: GameState, cardId: string): {
  cardId: string
  action: 'unlocked' | 'upgraded' | 'maxed'
  newLevel: number
  displayName: string
} {
  const profile = ensureDebateProfile(state)
  const def = DEBATE_CARDS[cardId]
  if (!def) throw new Error(`未知的話術卡牌：${cardId}`)
  const cur = profile.collection[cardId]
  if (cur === undefined) {
    profile.collection[cardId] = 0
    const stats = resolveCardStats(cardId, 0)
    return { cardId, action: 'unlocked', newLevel: 0, displayName: stats.displayName }
  }
  if (cur < DEBATE_MAX_UPGRADE) {
    const nextLv = cur + 1
    profile.collection[cardId] = nextLv
    const stats = resolveCardStats(cardId, nextLv)
    return { cardId, action: 'upgraded', newLevel: nextLv, displayName: stats.displayName }
  }
  const stats = resolveCardStats(cardId, DEBATE_MAX_UPGRADE)
  return { cardId, action: 'maxed', newLevel: DEBATE_MAX_UPGRADE, displayName: stats.displayName }
}

/** 手動設定出戰牌組（嚴格限制 10~20 張、每種卡最多 2 張） */
export function setActiveDebateDeck(state: GameState, cardIds: string[]): void {
  const profile = ensureDebateProfile(state)
  if (cardIds.length < DEBATE_DECK_MIN || cardIds.length > DEBATE_DECK_MAX) {
    throw new Error(`出戰牌組需控制在 ${DEBATE_DECK_MIN}～${DEBATE_DECK_MAX} 張之間`)
  }
  const counts: Record<string, number> = {}
  for (const id of cardIds) {
    if (profile.collection[id] === undefined) throw new Error(`尚未收錄話術卡：${id}`)
    counts[id] = (counts[id] ?? 0) + 1
    if (counts[id]! > 2) throw new Error(`同一張話術卡最多編入 2 張（${DEBATE_CARDS[id]?.name ?? id}）`)
  }
  profile.activeDeck = [...cardIds]
  profile.activePreset = 'custom'
}

/** 依指定流派從玩家已收錄的收藏冊中一鍵智能編組 12~14 張牌組（戰前 3 秒快速切套！） */
export function buildPresetDebateDeck(
  state: GameState,
  preset: 'balanced' | 'logic' | 'intimidate' | 'charm',
): string[] {
  const profile = ensureDebateProfile(state)
  const owned = Object.keys(profile.collection).filter((id) => {
    const c = DEBATE_CARDS[id]
    return c && c.source !== 'temp' && c.source !== 'junk'
  })
  const deck: string[] = []
  const pushCard = (id: string, maxCopy = 1) => {
    const cur = deck.filter((x) => x === id).length
    if (cur < maxCopy && deck.length < 14) deck.push(id)
  }

  if (preset === 'balanced') {
    for (const id of owned.filter((i) => DEBATE_CARDS[i]!.style === 'logic').slice(0, 4)) pushCard(id)
    for (const id of owned.filter((i) => DEBATE_CARDS[i]!.style === 'intimidate').slice(0, 3)) pushCard(id)
    for (const id of owned.filter((i) => DEBATE_CARDS[i]!.style === 'charm').slice(0, 3)) pushCard(id)
    for (const id of owned.filter((i) => DEBATE_CARDS[i]!.style === 'neutral').slice(0, 4)) pushCard(id)
  } else {
    // 優先塞入主修流派（高稀有度／高升階優先），再配 3~4 張通用冷靜過牌
    const mainCards = owned
      .filter((i) => DEBATE_CARDS[i]!.style === preset)
      .sort((a, b) => (profile.collection[b] ?? 0) - (profile.collection[a] ?? 0))
    for (const id of mainCards) pushCard(id, 2)
    for (const id of mainCards) {
      if (deck.length < 9) pushCard(id, 2)
    }
    const neutrals = owned.filter((i) => DEBATE_CARDS[i]!.style === 'neutral')
    for (const id of neutrals) pushCard(id, 2)
  }

  // 補滿至少 12 張
  for (const id of STARTER_DEBATE_DECK) {
    if (deck.length >= 12) break
    pushCard(id, 2)
  }
  profile.activeDeck = deck.slice(0, 14)
  profile.activePreset = preset
  return profile.activeDeck
}

/** 檢查對該 NPC 今日是否處於舌戰冷卻中（防同日無限重開刷頓悟卡） */
export function debateCooldownBlocked(state: GameState, npcId: string): string | null {
  const profile = ensureDebateProfile(state)
  const lastDay = profile.cooldowns[npcId]
  if (lastDay !== undefined && lastDay >= state.time.day) {
    return '今日已經與對方進行過一場正式舌戰，待明日再登門交涉吧。'
  }
  return null
}

/** 推導任意 NPC 的嘴炮原型（6 大經典原型，全大陸 NPC 自動匹配） */
export function inferDebateArchetype(rec: NpcRecord): DebateEnemyArchetype {
  const prof = resolveNpcProfession(rec)
  const tags = new Set(rec.tags ?? [])
  const text = `${rec.occupation ?? ''} ${rec.personality ?? ''} ${rec.background ?? ''}`
  if (rec.nobleRank || tags.has('noble') || tags.has('royal') || prof === 'noble') return 'noble'
  if (prof === 'soldier' || tags.has('guard') || tags.has('soldier') || /衛兵|騎士|守衛|隊長|百夫長|軍官/.test(text)) return 'guard'
  if (rec.class === 'cleric' || rec.class === 'wizard' || rec.spot === 'temple' || /神官|牧師|主教|修女|學者|法師/.test(text)) return 'cleric'
  if (rec.keeper === 'inn' || rec.keeper === 'tavern' || rec.spot === 'inn' || rec.spot === 'tavern' || rec.id === 'npc_greta_silverscale' || /老闆娘|掌櫃|情報/.test(text)) return 'keeper'
  if (prof === 'keeper' || prof === 'stall_vendor' || tags.has('merchant') || /商|店主|攤主|黑市/.test(text)) return 'merchant'
  return 'thug'
}

/** 推導任意 NPC 的社會階層／爵位戰力分級（T0～T4） */
export function inferDebateSocialTier(rec: NpcRecord): DebateSocialTier {
  const tags = new Set(rec.tags ?? [])
  const text = `${rec.occupation ?? ''} ${rec.name ?? ''} ${rec.background ?? ''}`
  if (tags.has('royal') || /國王|女王|親王|王子|公主|皇帝|教宗|大主教|公爵|侯爵/.test(text)) return 4
  if (rec.nobleRank) {
    const idx = NOBLE_RANK_ORDER.indexOf(rec.nobleRank)
    if (idx >= 3) return 4 // marquis / duke
    if (idx >= 1) return 3 // viscount / count
    return 2 // baron
  }
  if (/領主|伯爵|子爵|團長|大商會長|大祭司/.test(text)) return 3
  if (tags.has('noble') || /男爵|騎士|隊長|百夫長|執事|院長|市長/.test(text)) return 2
  if (rec.stationed || rec.facilityStaff || rec.keeper || tags.has('guard') || (rec.level ?? 1) >= 6) return 1
  return 0
}

/** 計算主角局外嘴炮屬性面板（不污染單卡傷害，僅決定開局定力與冷靜上限！） */
export function computePlayerDebateStats(state: GameState): {
  maxResolve: number
  composureCap: number
  socialLevel: number
} {
  const pc = pcOf(state)
  const chaMod = mod(attrOf(pc, 'cha'))
  const intMod = mod(attrOf(pc, 'int'))
  const faiMod = mod(attrOf(pc, 'fai'))
  const socialLv = Math.max(
    lifeSkillLevel(pc, 'social_street'),
    lifeSkillLevel(pc, 'etiquette_allure'),
    lifeSkillLevel(pc, 'trading'),
  )
  // 保守克制的局外成長：基礎 24 定力 + 等級/屬性/社交適度加成（滿級約 44），冷靜上限 14~26
  const maxResolve = Math.max(20, Math.min(46, 24 + Math.floor(pc.level * 0.8) + Math.max(0, chaMod) + Math.max(0, faiMod) + Math.floor(socialLv / 40)))
  const composureCap = Math.max(12, Math.min(28, 14 + Math.max(0, intMod) + Math.floor(socialLv / 35)))
  return { maxResolve, composureCap, socialLevel: socialLv }
}

/** 基於爵位／聲望／好感／場景的純本地規則開場分析（無 AI 時 100% 無縫兜底） */
export function buildRuleDebateOpening(
  state: GameState,
  npc: NpcRecord,
  playerGoal: string,
): DebateOpeningAnalysis {
  const archetype = inferDebateArchetype(npc)
  const tier = inferDebateSocialTier(npc)
  const loc = locationById(state.location)
  const rep = loc.faction ? (state.reputation[loc.faction] ?? 0) : 0
  const aff = state.relationships?.[npc.id]?.affinity ?? 0
  const pc = pcOf(state)
  const pcTierGuess = pc.level >= 12 || rep >= 40 ? 3 : pc.level >= 7 || rep >= 20 ? 2 : pc.level >= 4 || rep >= 8 ? 1 : 0

  // 判定優劣勢（5 檔）
  let score = (pcTierGuess - tier) * 2
  if (aff >= 30) score += 2
  else if (aff >= 10) score += 1
  else if (aff <= -20) score -= 2
  else if (aff < 0) score -= 1
  if (/王宮|皇宮|宮殿|放行|免罪|白嫖|免費|降價/.test(playerGoal) && tier >= 1 && rep < 15) score -= 2
  if (/證據|把柄|揭發|密信|帳本/.test(playerGoal)) score += 2

  const advantage: DebateAdvantage =
    score <= -4 ? 'player_major_disadvantage'
      : score <= -2 ? 'player_disadvantage'
        : score >= 4 ? 'player_major_advantage'
          : score >= 2 ? 'player_advantage'
            : 'balanced'

  const advantageReason =
    advantage === 'player_major_disadvantage'
      ? `對方身為${SOCIAL_TIER_META[tier].label}且立場占優，你目前人微言輕，開局處於大劣勢！`
      : advantage === 'player_disadvantage'
        ? `對方身分或底氣更足，你在這場交涉裡開局略處下風。`
        : advantage === 'player_major_advantage'
          ? `你名正言順且抓住了關鍵主動權，對方開局已心虛理虧！`
          : advantage === 'player_advantage'
            ? `你在聲望、交情或事理上占理三分，開局略佔優勢。`
            : `雙方在事理與氣場上不相上下，全看臨場交鋒！`

  const recStyleByArchetype: Record<DebateEnemyArchetype, DebateAttackStyle> = {
    merchant: 'intimidate',
    guard: 'logic',
    noble: 'charm',
    cleric: 'logic',
    thug: 'logic',
    keeper: 'charm',
  }

  const enemyCoreByArchetype: Record<DebateEnemyArchetype, string> = {
    merchant: '在商言商，絕不肯做虧本買賣',
    guard: '奉命行事，規矩與王法不容通融',
    noble: '維護家族體面，不屑向無名之輩讓步',
    cleric: '恪守教義與原則，質疑你的動機',
    thug: '仗著嗓門和拳頭想先壓你一頭',
    keeper: '老江湖滴水不漏，絕不輕易鬆口',
  }

  const goalClean = playerGoal.trim() || `說服${npc.name}答應你的請求`
  return {
    topic: `與${npc.name}交涉：${goalClean.slice(0, 26)}`,
    playerCoreArgument: goalClean.slice(0, 36),
    enemyCoreArgument: enemyCoreByArchetype[archetype],
    recommendedStyle: recStyleByArchetype[archetype],
    advantage,
    advantageReason,
    openingLine: `${npc.name}停下手中動作，打量了你一眼：「你想談『${goalClean.slice(0, 18)}』？那可得先說服我才行。」`,
    source: 'rules',
  }
}

function makeArgInstance(defId: string, side: 'player' | 'enemy', tierScale = 1, customName?: string): ActiveDebateArgument {
  const def = DEBATE_ARGUMENTS[defId] ?? DEBATE_ARGUMENTS.overbearing!
  const maxHp = Math.max(3, Math.round(def.baseHp * tierScale))
  return {
    uid: nextUid('arg'),
    defId: def.id,
    name: customName || def.name,
    icon: def.icon,
    category: def.category,
    side,
    hp: maxHp,
    maxHp,
    composure: 0,
    desc: def.desc,
    ...(customName ? { custom: true } : {}),
  }
}

function dialogueSeed(session: DebateSession, salt = 0): number {
  return (
    (session.rngSeed >>> 0) +
    session.round * 31 +
    session.cardsPlayedThisTurn * 13 +
    session.logs.length * 7 +
    salt * 19
  )
}

function inferEnemyMood(session: DebateSession, hitStyle?: DebateStyle): DebateEnemyMood {
  const logicPct = session.enemyLogic / Math.max(1, session.enemyMaxLogic)
  const intimPct = session.enemyIntimidate / Math.max(1, session.enemyMaxIntimidate)
  const charmPct = session.enemyCharm / Math.max(1, session.enemyMaxCharm)

  if (session.status === 'victory') {
    if (session.winType === 'logic') return 'low_logic'
    if (session.winType === 'intimidate') return 'low_intimidate'
    if (session.winType === 'charm') return 'high_charm'
  }
  if (hitStyle === 'logic' && logicPct <= 0.45) return 'low_logic'
  if (hitStyle === 'intimidate' && intimPct <= 0.45) return 'low_intimidate'
  if (hitStyle === 'charm' && charmPct >= 0.5) return 'high_charm'

  if (charmPct >= 0.72) return 'high_charm'
  if (logicPct <= 0.28) return 'low_logic'
  if (intimPct <= 0.28) return 'low_intimidate'
  return 'normal'
}

/** 依原型與當前場面決定敵方下一回合意圖（8 大標準行動） */
function planNextEnemyIntent(session: DebateSession, rng: Rng): DebateEnemyIntent {
  const atk = Math.max(1, session.enemyBaseAtk + session.enemyPermAtkBonus)
  const lowLogic = session.enemyLogic <= session.enemyMaxLogic * 0.45
  const lowIntim = session.enemyIntimidate <= session.enemyMaxIntimidate * 0.45
  const highCharm = session.enemyCharm >= session.enemyMaxCharm * 0.55
  const qSeed = dialogueSeed(session, 17)

  // 若上回合蓄力大招，這回合必釋放大招！
  if (session.enemyChargingUlt) {
    return {
      kind: 'release_ult',
      label: '絕殺質詢（大招）',
      value: Math.round(atk * 1.9),
      quote: pickEnemyIntentQuote(session.archetype, 'release_ult', qSeed),
    }
  }

  // T2 以上且第 2 回合起有機會蓄力大招
  if (session.socialTier >= 2 && session.round >= 2 && rng.next() < 0.22) {
    return {
      kind: 'charge_ult',
      label: '蓄力重擊（下回合爆發）',
      value: Math.round(atk * 1.9),
      quote: pickEnemyIntentQuote(session.archetype, 'charge_ult', qSeed),
    }
  }

  // 若我方場上有核心增益論點，高機率狙擊論點（考驗玩家保論點）
  const playerStances = session.playerArgs.filter((a) => a.category === 'stance')
  if (playerStances.length > 0 && rng.next() < (session.archetype === 'noble' || session.archetype === 'cleric' ? 0.38 : 0.25)) {
    const target = rng.pick(playerStances)
    return {
      kind: 'snipe_arg',
      label: `拆解我方【${target.name}】`,
      value: Math.max(3, Math.round(atk * 0.95)),
      targetArgUid: target.uid,
      quote: pickEnemyIntentQuote(session.archetype, 'snipe_arg', qSeed, { targetArgName: target.name }),
    }
  }

  // 血線危急時有機會回復或防禦
  if ((lowLogic || lowIntim || highCharm) && rng.next() < 0.34) {
    if (rng.next() < 0.55) {
      return {
        kind: 'recover',
        label: highCharm ? '強行壓下心動' : '緩過一口氣（回防線）',
        value: 3 + session.socialTier,
        quote: pickEnemyIntentQuote(session.archetype, 'recover', qSeed),
      }
    }
    return {
      kind: 'defend',
      label: '穩住陣腳（加冷靜）',
      value: 5 + session.socialTier * 2,
      quote: pickEnemyIntentQuote(session.archetype, 'defend', qSeed),
    }
  }

  // 論點槽未滿時拋出招牌論點
  const argPools: Record<DebateEnemyArchetype, string[]> = {
    merchant: ['official_aura', 'muddy_water', 'regroup_poise', 'overbearing'],
    guard: ['law_backing', 'overbearing', 'official_aura', 'rapid_scold'],
    noble: ['family_prestige', 'nitpick', 'overbearing', 'rising_temper'],
    cleric: ['pure_mind', 'moral_shackle', 'regroup_poise', 'feign_calm'],
    thug: ['overbearing', 'rapid_scold', 'bluster_flaw', 'rising_temper'],
    keeper: ['iron_lips', 'feign_calm', 'nitpick', 'muddy_water'],
  }
  if (session.enemyArgs.length < MAX_DEBATE_ARG_SLOTS && rng.next() < 0.3) {
    const pool = argPools[session.archetype].filter((id) => !session.enemyArgs.some((a) => a.defId === id))
    if (pool.length) {
      const pickId = rng.pick(pool)
      const def = DEBATE_ARGUMENTS[pickId]!
      return {
        kind: 'spawn_arg',
        label: `立起論點【${def.name}】`,
        value: def.baseHp,
        argDefId: pickId,
        quote: pickEnemyIntentQuote(session.archetype, 'spawn_arg', qSeed, { argName: def.name }),
      }
    }
  }

  // 干擾塞廢牌（商販／掌櫃／貴族愛用）
  if ((session.archetype === 'merchant' || session.archetype === 'keeper' || session.archetype === 'noble') && rng.next() < 0.22) {
    return {
      kind: 'disrupt',
      label: '攪渾水（塞入 1 張廢牌）',
      value: 1,
      quote: pickEnemyIntentQuote(session.archetype, 'disrupt', qSeed),
    }
  }

  // 預設：強硬反駁攻擊
  return {
    kind: 'attack',
    label: '強硬反駁',
    value: atk,
    quote: pickEnemyIntentQuote(session.archetype, 'attack', qSeed),
  }
}

/** 依玩家開戰當下所在區域自動選擇專屬 3D 舌戰舞台場景 */
export function inferDebateVenue(state: GameState): { venueKind: DebateVenueKind; venueName: string } {
  const area = currentArea(state)
  const key = (area.key || '').toLowerCase()
  const name = area.name || '廣場'
  if (/palace|sanctum|temple|cathedral|throne|church|chapel/.test(key) || /(王宮|聖殿|神殿|教堂|宮廷|議事廳|大廳)/.test(name)) {
    return { venueKind: 'hall', venueName: name }
  }
  if (area.kind === 'dungeon' || area.kind === 'road' || /camp|cave|ruin|forest|wild|dungeon|crypt/.test(key) || /(營地|遺跡|修道院|地牢|森林|荒野|山谷|洞穴)/.test(name)) {
    return { venueKind: 'camp', venueName: name }
  }
  if (area.indoor || /tavern|inn|guild|house|home|shop|brothel|bath|smithy|backstage/.test(key) || /(酒館|旅店|工坊|公會|宅邸|室內|店|鋪|房)/.test(name)) {
    return { venueKind: 'tavern', venueName: name }
  }
  if (/rivervale|tidehaven|coral|port|harbor|market|dock|pier/.test(key) || /(河谷|港口|碼頭|菜市|集市|市集|海灣)/.test(name)) {
    return { venueKind: 'market', venueName: name }
  }
  return { venueKind: 'plaza', venueName: name }
}

/** 將主角已學會的主動技能動態轉化為專屬話術技能卡（洗入抽牌堆抽卡施展！自動解析中文技能名） */
function buildPlayerAbilityCards(state: GameState): DebateCardInstance[] {
  const pc = pcOf(state)
  const rawList = (pc.abilities ?? []).filter((a) => typeof a === 'string' && a.trim().length > 0).slice(0, 4)
  const out: DebateCardInstance[] = []
  for (const abId of rawList) {
    const def = abilities[abId]
    const zhName = def?.name?.trim() || (/[a-zA-Z_]/.test(abId) ? '' : abId.trim())
    if (!zhName) continue
    let cardId = 'lg_reason'
    let customIcon = '⚔️'
    if (/(魅|歌|舞|誘|哄|讚|勵|詩|樂|安撫|說服|交涉|話術|親和|祝福)/.test(zhName)) {
      cardId = 'ch_warm_smile'
      customIcon = '💖'
    } else if (/(斬|劈|擊|衝|怒|喝|吼|威|壓|破|殺|火|雷|狂|重|爆|箭|刺|猛|裂)/.test(zhName)) {
      cardId = 'in_glare'
      customIcon = '🔥'
    } else if (def?.heal || def?.shield || /(盾|護|守|防|壁|陣|癒|療|淨|禱|隱|閃|步|定|靜|喘|息|回氣|復甦|風)/.test(zhName)) {
      cardId = 'nt_breathe'
      customIcon = '🛡️'
    } else if (/(識|察|破|術|法|奧|光|星|咒|析|辨|偵|印|讀|書)/.test(zhName)) {
      cardId = 'lg_dissect'
      customIcon = '📘'
    }
    const baseDef = DEBATE_CARDS[cardId] ?? DEBATE_CARDS.lg_reason!
    out.push({
      uid: nextUid('abcard'),
      cardId: baseDef.id,
      upgradeLevel: 0,
      customName: zhName.slice(0, 8),
      customIcon,
      customDesc: `藉「${zhName}」之勢：${baseDef.desc}`,
      fromAbility: zhName,
    })
  }
  return out
}

/** 創建一場正式嘴炮對局（在原地 2.5D 實景拉近開戰！） */
export function createDebateSession(
  state: GameState,
  npcId: string,
  opts: {
    playerGoal: string
    goalKind?: DebateGoalKind
    commissionId?: string
    enemyGoal?: string
    contextKind?: DebateSession['contextKind']
    opening?: DebateOpeningAnalysis
    hasLeverage?: boolean
  },
): DebateSession {
  const npc = npcRecord(state, npcId)
  if (!npc) throw new Error(`找不到對象 NPC：${npcId}`)
  const profile = ensureDebateProfile(state)
  const archetype = inferDebateArchetype(npc)
  const socialTier = inferDebateSocialTier(npc)
  const tierMeta = SOCIAL_TIER_META[socialTier]
  const npcLv = Math.max(1, npc.level || 1)
  const playerStats = computePlayerDebateStats(state)

  // 解析結構化目的規格與流派禁手（點晶片或自由輸入智慧路由）
  const goalSpec = resolveDebateGoalSpec(state, npc, {
    goalKind: opts.goalKind,
    playerGoal: opts.playerGoal,
    commissionId: opts.commissionId,
  })
  const effectiveGoalText = goalSpec.goalText
  const openingRaw = opts.opening ?? buildRuleDebateOpening(state, npc, effectiveGoalText)

  // 合併規則禁手與 AI 補充禁手，確保絕不同時鎖死全部 3 條防線
  const mergedBlocked = sanitizeBlockedStyles(
    [...goalSpec.blockedStyles, ...(openingRaw.blockedStyles ?? [])],
    goalSpec.preferredStyle,
  )
  const blockedReasons: Partial<Record<DebateAttackStyle, string>> = {
    ...(openingRaw.blockedReasons ?? {}),
    ...goalSpec.blockedReasons,
  }
  const availableStyles = (['logic', 'intimidate', 'charm'] as DebateAttackStyle[]).filter(
    (st) => !mergedBlocked.includes(st),
  )
  const safeRecommended: DebateAttackStyle = mergedBlocked.includes(openingRaw.recommendedStyle)
    ? (availableStyles.includes(goalSpec.preferredStyle) ? goalSpec.preferredStyle : (availableStyles[0] ?? 'logic'))
    : openingRaw.recommendedStyle
  const opening: DebateOpeningAnalysis = {
    ...openingRaw,
    recommendedStyle: safeRecommended,
    blockedStyles: mergedBlocked,
    blockedReasons,
  }

  // 依原型 × 階層 × 等級生成保守克制且差異鮮明的三條心理防線（目標 3~6 回合）
  const lvScale = 1 + (npcLv - 1) * 0.06
  const aff = state.relationships?.[npc.id]?.affinity ?? 0
  // 零好感硬啃「勸說入隊／同居」時防線略厚一點，保留挑戰感
  const goalToughMult =
    (goalSpec.kind === 'recruit_party' && aff < 15)
      ? 1.15
      : (goalSpec.kind === 'cohabit_invite' && aff < 55)
        ? 1.15
        : 1.0
  const basePool = Math.round(18 * tierMeta.hpMult * lvScale * goalToughMult)
  const mults: Record<DebateEnemyArchetype, { logic: number; intimidate: number; charm: number }> = {
    merchant: { logic: 1.15, intimidate: 0.72, charm: 0.95 },
    guard: { logic: 0.92, intimidate: 1.35, charm: 0.95 },
    noble: { logic: 1.05, intimidate: 1.08, charm: 0.85 },
    cleric: { logic: 1.28, intimidate: 0.95, charm: 1.1 },
    thug: { logic: 0.72, intimidate: 1.05, charm: 0.92 },
    keeper: { logic: 1.05, intimidate: 1.05, charm: 1.0 },
  }
  const m = mults[archetype]
  const enemyMaxLogic = Math.max(12, Math.round(basePool * m.logic))
  const enemyMaxIntimidate = Math.max(12, Math.round(basePool * m.intimidate))
  const enemyMaxCharm = Math.max(14, Math.round(basePool * m.charm))

  const seed = withRng(state, (r) => r.int(1, 2147483646))
  const rng = new Rng(seed)

  // 構建抽牌堆：玩家出戰牌組 + 主角技能化卡牌 + 隨行隊友幫腔臨時卡 + 若有把柄則加 0 費把柄卡
  const drawPile: DebateCardInstance[] = [
    ...profile.activeDeck.map((cardId) => ({
      uid: nextUid('card'),
      cardId,
      upgradeLevel: profile.collection[cardId] ?? 0,
    })),
    ...buildPlayerAbilityCards(state),
  ]
  const activeCompanion = state.party.find((p) => !p.isPlayer && p.bond !== 'captive' && p.hp > 0)
  if (activeCompanion) {
    drawPile.push({ uid: nextUid('card'), cardId: 'tmp_ally_assist', upgradeLevel: 0, isTemp: true })
  }
  if (opts.hasLeverage || opening.advantage === 'player_major_advantage') {
    drawPile.push({ uid: nextUid('card'), cardId: 'tmp_leverage', upgradeLevel: 0, isTemp: true })
  }
  // 洗牌
  for (let i = drawPile.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    ;[drawPile[i], drawPile[j]] = [drawPile[j]!, drawPile[i]!]
  }

  const playerArgs: ActiveDebateArgument[] = []
  const enemyArgs: ActiveDebateArgument[] = []
  const argScale = 1 + socialTier * 0.15

  // 1) 依爵位階層開局自帶身分論點
  if (tierMeta.startArg) {
    enemyArgs.push(makeArgInstance(tierMeta.startArg, 'enemy', argScale))
  }
  // 2) 依原型自帶特色破綻或光環
  if (archetype === 'noble' && enemyArgs.length < MAX_DEBATE_ARG_SLOTS) {
    enemyArgs.push(makeArgInstance('vanity_flaw', 'enemy', 1))
  } else if (archetype === 'cleric' && enemyArgs.length < MAX_DEBATE_ARG_SLOTS) {
    enemyArgs.push(makeArgInstance('pure_mind', 'enemy', 1))
  } else if (archetype === 'thug' && enemyArgs.length < MAX_DEBATE_ARG_SLOTS) {
    enemyArgs.push(makeArgInstance('bluster_flaw', 'enemy', 1))
  }

  // 3) 套用開局 5 檔優劣勢 Buff／Debuff
  let enemyStartComposure = 0
  if (opening.advantage === 'player_major_disadvantage') {
    playerArgs.push(makeArgInstance('humble_origin_debuff', 'player', 1))
    enemyStartComposure += 6
    if (enemyArgs.length < MAX_DEBATE_ARG_SLOTS && !enemyArgs.some((a) => a.category === 'shield')) {
      enemyArgs.push(makeArgInstance('law_backing', 'enemy', 1))
    }
  } else if (opening.advantage === 'player_disadvantage') {
    playerArgs.push(makeArgInstance('weak_footing_debuff', 'player', 1))
    enemyStartComposure += 3
  } else if (opening.advantage === 'player_advantage') {
    playerArgs.push(makeArgInstance('righteous_edge', 'player', 1))
  } else if (opening.advantage === 'player_major_advantage') {
    playerArgs.push(makeArgInstance('righteous_edge', 'player', 1))
    if (enemyArgs.length < MAX_DEBATE_ARG_SLOTS) {
      enemyArgs.push(makeArgInstance('guilty_conscience', 'enemy', 1))
    }
  }

  const venue = inferDebateVenue(state)
  const coinFlip: 'player' | 'enemy' = rng.next() < 0.55 ? 'player' : 'enemy'
  const session: DebateSession = {
    id: nextUid('debate'),
    npcId: npc.id,
    npcName: npc.name,
    npcTitle: npc.occupation || tierMeta.label,
    archetype,
    socialTier,
    socialTierLabel: tierMeta.label,
    npcLevel: npcLv,
    playerGoal: effectiveGoalText,
    enemyGoal: opts.enemyGoal?.trim() || opening.enemyCoreArgument,
    goalSpec,
    blockedStyles: mergedBlocked,
    blockedReasons,
    contextKind: opts.contextKind ?? 'npc_talk',
    venueKind: venue.venueKind,
    venueName: venue.venueName,
    opening,
    coinFlip,
    coinFlipped: false,
    phase: 'opening',
    round: 0,
    playerResolve: playerStats.maxResolve,
    playerMaxResolve: playerStats.maxResolve,
    playerComposure: 0,
    playerComposureCap: playerStats.composureCap,
    ap: DEBATE_BASE_AP,
    maxAp: DEBATE_BASE_AP,
    dominance: 0,
    cardsPlayedThisTurn: 0,
    freeInterjectionsLeft: MAX_FREE_INTERJECTIONS,
    enemyLogic: enemyMaxLogic,
    enemyMaxLogic,
    enemyIntimidate: enemyMaxIntimidate,
    enemyMaxIntimidate,
    enemyCharm: 0,
    enemyMaxCharm,
    enemyComposure: enemyStartComposure,
    enemyBaseAtk: Math.round(tierMeta.atkBase + (npcLv - 1) * 0.35),
    enemyPermAtkBonus: 0,
    enemyTempAtkDelta: 0,
    enemyPhase2Triggered: false,
    enemyIntent: { kind: 'attack', label: '強硬反駁', value: tierMeta.atkBase, quote: opening.openingLine },
    enemyChargingUlt: false,
    playerArgs,
    enemyArgs,
    drawPile,
    hand: [],
    discardPile: [],
    exhaustPile: [],
    reshuffleCount: 0,
    lastDrawnUids: [],
    spectatorCount: 0,
    spectatorNames: [],
    lastEnemyBubble: opening.openingLine,
    logs: [
      {
        round: 0,
        actor: 'system',
        text: `舌戰開啟【${opening.topic}】｜對手：${npc.name}（${tierMeta.label} Lv.${npcLv}）｜局勢：${ADVANTAGE_LABEL[opening.advantage]}（${opening.advantageReason}）`,
        quote: opening.openingLine,
      },
    ],
    status: 'ongoing',
    rngSeed: rng.state,
  }

  session.enemyIntent = planNextEnemyIntent(session, rng)
  session.rngSeed = rng.state
  return session
}

/** 重新用玩家剛切換好的預設牌組替換開戰前抽牌堆（拋硬幣前隨時可切套！） */
export function syncSessionDeckBeforeStart(state: GameState, session: DebateSession): void {
  if (session.phase !== 'opening') return
  const profile = ensureDebateProfile(state)
  const rng = new Rng(session.rngSeed)
  const temps = session.drawPile.filter((c) => c.isTemp || !!c.fromAbility)
  const nextPile: DebateCardInstance[] = [
    ...profile.activeDeck.map((cardId) => ({
      uid: nextUid('card'),
      cardId,
      upgradeLevel: profile.collection[cardId] ?? 0,
    })),
    ...temps,
  ]
  for (let i = nextPile.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    ;[nextPile[i], nextPile[j]] = [nextPile[j]!, nextPile[i]!]
  }
  session.drawPile = nextPile
  session.rngSeed = rng.state
}

function drawCards(session: DebateSession, count: number): void {
  const rng = new Rng(session.rngSeed)
  const drawnNow: string[] = []
  for (let k = 0; k < count; k++) {
    if (session.hand.length >= 8) break
    if (!session.drawPile.length) {
      if (!session.discardPile.length) break
      const reshuffledCount = session.discardPile.length
      session.drawPile = session.discardPile.splice(0)
      for (let i = session.drawPile.length - 1; i > 0; i--) {
        const j = rng.int(0, i)
        ;[session.drawPile[i], session.drawPile[j]] = [session.drawPile[j]!, session.drawPile[i]!]
      }
      session.reshuffleCount += 1
      session.logs.push({
        round: session.round,
        actor: 'system',
        text: `♻️ 抽牌堆已空，將棄牌堆 ${reshuffledCount} 張牌重洗回抽牌堆！`,
      })
    }
    const card = session.drawPile.pop()
    if (card) {
      session.hand.push(card)
      drawnNow.push(card.uid)
    }
  }
  session.lastDrawnUids = drawnNow
  session.rngSeed = rng.state
}

function addPlayerComposure(session: DebateSession, amount: number, targetArgUid?: string): number {
  if (amount <= 0) return 0
  if (targetArgUid) {
    const arg = session.playerArgs.find((a) => a.uid === targetArgUid)
    if (arg) {
      const before = arg.composure
      arg.composure = Math.min(session.playerComposureCap, arg.composure + amount)
      return arg.composure - before
    }
  }
  const before = session.playerComposure
  session.playerComposure = Math.min(session.playerComposureCap, session.playerComposure + amount)
  return session.playerComposure - before
}

function applyDamageToPlayerCore(session: DebateSession, raw: number): { hpLost: number; blocked: number } {
  const dmg = Math.max(0, Math.round(raw))
  if (dmg <= 0) return { hpLost: 0, blocked: 0 }
  const blocked = Math.min(session.playerComposure, dmg)
  session.playerComposure -= blocked
  const hpLost = Math.min(session.playerResolve, dmg - blocked)
  session.playerResolve -= hpLost
  checkDebateEnd(session)
  return { hpLost, blocked }
}

function enemyBodyDmgMultiplier(session: DebateSession): number {
  let mult = 1
  for (const a of session.enemyArgs) {
    const def = DEBATE_ARGUMENTS[a.defId]
    if (def?.bodyDmgMult) mult *= def.bodyDmgMult
  }
  return Math.max(0.35, mult)
}

function enemyCharmGainMultiplier(session: DebateSession): number {
  let mult = 1
  for (const a of session.enemyArgs) {
    const def = DEBATE_ARGUMENTS[a.defId]
    if (def?.charmGainMult) mult *= def.charmGainMult
  }
  // 心防過半（≥50%）觸發「動搖」：後續魅惑漲幅 +35%！
  if (session.enemyCharm >= session.enemyMaxCharm * 0.5) {
    mult *= 1.35
  }
  return mult
}

function applyDamageToEnemyBar(
  session: DebateSession,
  bar: 'logic' | 'intimidate',
  raw: number,
  opts?: { pierceShield?: boolean },
): { dealt: number; blocked: number; immune?: boolean } {
  if (session.blockedStyles.includes(bar)) {
    return { dealt: 0, blocked: 0, immune: true }
  }
  const scaled = Math.max(0, Math.round(raw * enemyBodyDmgMultiplier(session)))
  if (scaled <= 0) return { dealt: 0, blocked: 0 }
  const blocked = opts?.pierceShield ? 0 : Math.min(session.enemyComposure, scaled)
  session.enemyComposure -= blocked
  const dealt = Math.max(0, scaled - blocked)
  if (bar === 'logic') {
    session.enemyLogic = Math.max(0, session.enemyLogic - dealt)
  } else {
    session.enemyIntimidate = Math.max(0, session.enemyIntimidate - dealt)
  }
  maybeTriggerEnemyPhase2(session)
  checkDebateEnd(session)
  return { dealt, blocked }
}

function applyCharmToEnemy(session: DebateSession, raw: number): { gained: number; mitigated: number; immune?: boolean } {
  if (session.blockedStyles.includes('charm')) {
    return { gained: 0, mitigated: 0, immune: true }
  }
  const scaled = Math.max(0, Math.round(raw * enemyCharmGainMultiplier(session)))
  if (scaled <= 0) return { gained: 0, mitigated: 0 }
  // 普通冷靜只抵消一半魅惑（嘴硬心軟！）
  const halfShield = Math.floor(session.enemyComposure / 2)
  const mitigated = Math.min(halfShield, Math.floor(scaled / 2))
  const gained = Math.max(1, scaled - mitigated)
  session.enemyCharm = Math.min(session.enemyMaxCharm, session.enemyCharm + gained)
  maybeTriggerEnemyPhase2(session)
  checkDebateEnd(session)
  return { gained, mitigated }
}

function damageEnemyArg(session: DebateSession, argUid: string, raw: number): { dealt: number; broken: boolean; argName: string } {
  const idx = session.enemyArgs.findIndex((a) => a.uid === argUid)
  if (idx < 0) return { dealt: 0, broken: false, argName: '' }
  const arg = session.enemyArgs[idx]!
  const dmg = Math.max(0, Math.round(raw))
  const blocked = Math.min(arg.composure, dmg)
  arg.composure -= blocked
  const dealt = Math.max(0, dmg - blocked)
  arg.hp = Math.max(0, arg.hp - dealt)
  if (arg.hp > 0) return { dealt, broken: false, argName: arg.name }

  // 論點被擊碎！觸發破綻 onBreak 與我方「步步緊逼」光環
  session.enemyArgs.splice(idx, 1)
  const def = DEBATE_ARGUMENTS[arg.defId]
  if (def?.onBreak) {
    if (def.onBreak.damageEnemyLogic) {
      applyDamageToEnemyBar(session, 'logic', def.onBreak.damageEnemyLogic, { pierceShield: true })
    }
    if (def.onBreak.damageEnemyIntimidate) {
      applyDamageToEnemyBar(session, 'intimidate', def.onBreak.damageEnemyIntimidate, { pierceShield: true })
    }
    if (def.onBreak.addEnemyCharm) {
      applyCharmToEnemy(session, def.onBreak.addEnemyCharm)
    }
    if (def.onBreak.drawCards) drawCards(session, def.onBreak.drawCards)
    if (def.onBreak.gainAp) session.ap += def.onBreak.gainAp
  }
  for (const pa of session.playerArgs) {
    const pDef = DEBATE_ARGUMENTS[pa.defId]
    if (pDef?.aura?.onBreakEnemyArgDraw) drawCards(session, pDef.aura.onBreakEnemyArgDraw)
    if (pDef?.aura?.onBreakEnemyArgComposure) addPlayerComposure(session, pDef.aura.onBreakEnemyArgComposure)
  }
  session.logs.push({
    round: session.round,
    actor: 'player',
    text: `擊碎敵方論點【${arg.name}】！${def?.onBreak ? '觸發破綻連鎖爆發！' : ''}`,
  })
  return { dealt, broken: true, argName: arg.name }
}

function maybeTriggerEnemyPhase2(session: DebateSession): void {
  if (session.enemyPhase2Triggered || session.status !== 'ongoing') return
  const lowL = session.enemyLogic <= session.enemyMaxLogic * 0.35
  const lowI = session.enemyIntimidate <= session.enemyMaxIntimidate * 0.35
  const highC = session.enemyCharm >= session.enemyMaxCharm * 0.6
  if (!lowL && !lowI && !highC) return
  session.enemyPhase2Triggered = true
  const seed = dialogueSeed(session, 23)
  if (highC) {
    session.enemyComposure = Math.floor(session.enemyComposure / 2)
    session.lastEnemyBubble = pickEnemyReactionQuote(session.archetype, 'charm', 'high_charm', seed)
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}心神大亂（心防突破 60%），冷靜護盾減半！`,
      quote: session.lastEnemyBubble,
    })
  } else {
    session.enemyPermAtkBonus += 1
    session.lastEnemyBubble = lowL
      ? pickEnemyReactionQuote(session.archetype, 'logic', 'low_logic', seed)
      : pickEnemyReactionQuote(session.archetype, 'intimidate', 'low_intimidate', seed)
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}陷入急躁反撲（攻擊力 +1）！`,
      quote: session.lastEnemyBubble,
    })
  }
}

export function checkDebateEnd(session: DebateSession): void {
  if (session.status !== 'ongoing') return
  if (!session.blockedStyles.includes('logic') && session.enemyLogic <= 0) {
    session.status = 'victory'
    session.winType = 'logic'
    session.phase = 'ended'
  } else if (!session.blockedStyles.includes('intimidate') && session.enemyIntimidate <= 0) {
    session.status = 'victory'
    session.winType = 'intimidate'
    session.phase = 'ended'
  } else if (!session.blockedStyles.includes('charm') && session.enemyCharm >= session.enemyMaxCharm) {
    session.status = 'victory'
    session.winType = 'charm'
    session.phase = 'ended'
  } else if (session.playerResolve <= 0) {
    session.status = 'defeat'
    session.phase = 'ended'
  }
}

/** 執行拋硬幣定先攻並開啟第 1 回合！ */
export function resolveCoinFlipAndBegin(session: DebateSession): {
  winner: 'player' | 'enemy'
  note: string
} {
  if (session.coinFlipped) {
    return { winner: session.coinFlip, note: '硬幣已決定先攻' }
  }
  session.coinFlipped = true
  let note = ''
  if (session.coinFlip === 'enemy') {
    // 敵方先手：先給一次溫和試探壓制，但我方補償 +2 冷靜與首回合多抽 1 牌
    const openerDmg = Math.max(2, Math.floor(session.enemyBaseAtk * 0.6))
    session.playerResolve = Math.max(1, session.playerResolve - openerDmg)
    note = `硬幣反面：${session.npcName}搶先發難（定力 -${openerDmg}），你穩住陣腳獲得補償（首回合 +2 冷靜、多抽 1 牌）！`
    session.logs.push({ round: 0, actor: 'enemy', text: note, quote: session.opening.openingLine })
    startPlayerTurn(session, { bonusDraw: 1, bonusComposure: 2 })
  } else {
    note = '硬幣正面：由你搶得先手！率先展開攻勢！'
    session.logs.push({ round: 0, actor: 'player', text: note })
    startPlayerTurn(session, {
      bonusAp: session.opening.advantage === 'player_major_advantage' ? 1 : 0,
    })
  }
  return { winner: session.coinFlip, note }
}

/** 開啟玩家新回合 */
export function startPlayerTurn(
  session: DebateSession,
  opts?: { bonusDraw?: number; bonusAp?: number; bonusComposure?: number },
): void {
  if (session.status !== 'ongoing') return
  session.round += 1
  session.phase = 'player_turn'
  session.playerComposure = 0
  for (const a of session.playerArgs) a.composure = 0
  session.ap = session.maxAp + (opts?.bonusAp ?? 0)
  session.cardsPlayedThisTurn = 0
  session.enemyTempAtkDelta = 0
  if (opts?.bonusComposure) addPlayerComposure(session, opts.bonusComposure)

  // 觸發我方「回合開始」論點效果
  for (const a of session.playerArgs) {
    const def = DEBATE_ARGUMENTS[a.defId]
    const st = def?.onTurnStart
    if (!st) continue
    if (st.gainComposure) addPlayerComposure(session, st.gainComposure)
    if (st.damageEnemyLogic) applyDamageToEnemyBar(session, 'logic', st.damageEnemyLogic)
    if (st.damageEnemyIntimidate) applyDamageToEnemyBar(session, 'intimidate', st.damageEnemyIntimidate)
    if (st.addEnemyCharm) applyCharmToEnemy(session, st.addEnemyCharm)
    if (session.status !== 'ongoing') return
  }

  // 計算抽牌數（受優劣勢／論點 drawDelta 影響，最低 3 張）
  let drawDelta = 0
  for (const a of [...session.playerArgs, ...session.enemyArgs]) {
    const d = DEBATE_ARGUMENTS[a.defId]?.aura?.drawDelta
    if (d) drawDelta += d
  }
  drawCards(session, Math.max(3, DEBATE_BASE_DRAW + drawDelta + (opts?.bonusDraw ?? 0)))
}

/** 計算某張手牌當前實際費用（考慮敵方「挑刺打斷／宮廷威儀」首牌 +1 費） */
export function effectiveCardCost(session: DebateSession, card: DebateCardInstance): number {
  const stats = resolveCardStats(card.cardId, card.upgradeLevel)
  let extra = 0
  if (session.cardsPlayedThisTurn === 0) {
    for (const a of session.enemyArgs) {
      const plus = DEBATE_ARGUMENTS[a.defId]?.aura?.firstCardCostPlus
      if (plus) extra += plus
    }
  }
  return Math.max(0, stats.cost + extra)
}

/** 玩家打出一張話術手牌 */
export function playDebateCard(
  session: DebateSession,
  cardUid: string,
  targetArgUid?: string,
): { ok: boolean; feedback: string } {
  if (session.status !== 'ongoing' || session.phase !== 'player_turn') {
    return { ok: false, feedback: '目前不是你的出牌回合' }
  }
  const idx = session.hand.findIndex((c) => c.uid === cardUid)
  if (idx < 0) return { ok: false, feedback: '找不到該張手牌' }
  const card = session.hand[idx]!
  const cost = effectiveCardCost(session, card)
  if (session.ap < cost) return { ok: false, feedback: `行動力不足（需要 ${cost} 費）` }

  const stats = resolveCardStats(card.cardId, card.upgradeLevel)
  const eff = stats.effect
  session.ap -= cost
  session.cardsPlayedThisTurn += 1
  session.hand.splice(idx, 1)
  if (eff.exhaust) session.exhaustPile.push(card)
  else session.discardPile.push(card)

  const pSeed = dialogueSeed(session, 3)
  let playerQuote: string
  if (stats.def.source === 'junk' || stats.def.source === 'temp') {
    playerQuote = stats.def.quote
  } else {
    const alreadySpoken = session.logs.some((l) => l.actor === 'player' && l.quote === stats.def.quote)
    const preferredQuote = alreadySpoken || card.fromAbility ? undefined : stats.def.quote
    playerQuote = pickPlayerCardQuote(stats.def.style, preferredQuote, pSeed)
    if (playerQuote === session.lastPlayerBubble) {
      playerQuote = pickPlayerCardQuote(stats.def.style, undefined, pSeed + 1)
    }
  }
  session.lastPlayerBubble = playerQuote
  const phase2Before = session.enemyPhase2Triggered
  let brokeEnemyArg = false
  const notes: string[] = []

  // 檢查敵方「道德綁架」懲罰威懾紅卡
  if (stats.def.style === 'intimidate') {
    for (const ea of session.enemyArgs) {
      const punish = DEBATE_ARGUMENTS[ea.defId]?.aura?.punishRedCardSelfDmg
      if (punish) {
        applyDamageToPlayerCore(session, punish)
        notes.push(`受【${ea.name}】反震定力 -${punish}`)
      }
    }
  }

  // 1. 護盾擊碎
  if (eff.shatterShield && session.enemyComposure > 0) {
    notes.push(`擊碎敵方 ${session.enemyComposure} 點冷靜`)
    session.enemyComposure = 0
  }

  // 2. 氣勢疊層
  if (eff.gainDominance) {
    session.dominance += eff.gainDominance
    notes.push(`氣勢 +${eff.gainDominance}`)
  }

  // 3. 目標為敵方外圍論點（邏輯系低費拆場核心）
  const hitEnemyArg = targetArgUid ? session.enemyArgs.find((a) => a.uid === targetArgUid) : undefined
  if (hitEnemyArg && (eff.logicDmg || eff.argDmg || eff.intimidateDmg)) {
    let logicAuraBonus = 0
    if (stats.def.style === 'logic') {
      for (const pa of session.playerArgs) {
        logicAuraBonus += DEBATE_ARGUMENTS[pa.defId]?.aura?.onPlayLogicBonusArgDmg ?? 0
      }
    }
    const totalArgDmg = (eff.logicDmg ?? 0) + (eff.argDmg ?? 0) + (eff.intimidateDmg ?? 0) + logicAuraBonus
    const res = damageEnemyArg(session, hitEnemyArg.uid, totalArgDmg)
    notes.push(res.broken ? `粉碎【${res.argName}】` : `重創【${res.argName}】-${res.dealt}`)
    if (res.broken) {
      brokeEnemyArg = true
      if (eff.onKillArgGainAp) {
        session.ap += eff.onKillArgGainAp
        notes.push(`返還 ${eff.onKillArgGainAp} 費`)
      }
      if (eff.onKillArgDraw) {
        drawCards(session, eff.onKillArgDraw)
        notes.push(`抽 ${eff.onKillArgDraw} 牌`)
      }
    }
  } else {
    // 4. 直接打擊敵方主體三條防線（若該防線被本場目的鎖定則完全免疫）
    if (eff.logicDmg) {
      const r = applyDamageToEnemyBar(session, 'logic', eff.logicDmg)
      notes.push(r.immune ? '🔒 邏輯免疫（對此目的無效）' : `邏輯 -${r.dealt}${r.blocked ? `（盾擋 ${r.blocked}）` : ''}`)
    }
    if (eff.intimidateDmg) {
      const domBonus = Math.round(session.dominance * (eff.dominanceScale ?? 1))
      const r = applyDamageToEnemyBar(session, 'intimidate', eff.intimidateDmg + domBonus)
      notes.push(r.immune ? '🔒 威懾免疫（無法靠恐嚇達成此目的！）' : `威懾 -${r.dealt}${r.blocked ? `（盾擋 ${r.blocked}）` : ''}`)
    }
    if (eff.charmGain) {
      const wavering = session.enemyCharm >= session.enemyMaxCharm * 0.5 ? (eff.charmBonusIfWavering ?? 0) : 0
      const r = applyCharmToEnemy(session, eff.charmGain + wavering)
      notes.push(r.immune ? '🔒 魅惑免疫（對方此刻不吃這套！）' : `心防 +${r.gained}`)
    }
    // 若為專拆論點卡但未點論點、敵場有論點時自動打第一個
    if (!eff.logicDmg && !eff.intimidateDmg && !eff.charmGain && eff.argDmg && session.enemyArgs[0]) {
      const res = damageEnemyArg(session, session.enemyArgs[0].uid, eff.argDmg)
      if (res.broken) brokeEnemyArg = true
      notes.push(res.broken ? `粉碎【${res.argName}】` : `削弱【${res.argName}】-${res.dealt}`)
    }
  }

  // 5. 降低敵方本回合攻擊力（魅惑流核心防禦）
  let atkReduce = eff.reduceEnemyAtk ?? 0
  if (stats.def.style === 'charm') {
    for (const pa of session.playerArgs) {
      atkReduce += DEBATE_ARGUMENTS[pa.defId]?.aura?.onPlayCharmReduceEnemyAtk ?? 0
    }
  }
  if (atkReduce > 0) {
    session.enemyTempAtkDelta -= atkReduce
    notes.push(`敵本回合攻 -${atkReduce}`)
  }

  // 6. 冷靜護盾／少量回血／淨化
  if (eff.composure) {
    const selfArgTarget = targetArgUid && session.playerArgs.some((a) => a.uid === targetArgUid) ? targetArgUid : undefined
    const gained = addPlayerComposure(session, eff.composure, selfArgTarget)
    notes.push(`冷靜 +${gained}`)
  }
  if (eff.healSelf) {
    const before = session.playerResolve
    session.playerResolve = Math.min(session.playerMaxResolve, session.playerResolve + eff.healSelf)
    notes.push(`定力 +${session.playerResolve - before}`)
  }
  if (eff.cleanseSelfDebuff) {
    const debuffIdx = session.playerArgs.findIndex((a) => a.category === 'disrupt')
    if (debuffIdx >= 0) {
      const removed = session.playerArgs.splice(debuffIdx, 1)[0]!
      notes.push(`淨化【${removed.name}】`)
    }
  }

  // 7. 鋪設我方論點或給敵方塞破綻論點（上限 5 槽）
  if (eff.spawnPlayerArg && session.playerArgs.length < MAX_DEBATE_ARG_SLOTS) {
    const arg = makeArgInstance(eff.spawnPlayerArg, 'player', 1 + card.upgradeLevel * 0.2)
    session.playerArgs.push(arg)
    notes.push(`立起【${arg.name}】`)
  }
  if (eff.spawnEnemyArg && session.enemyArgs.length < MAX_DEBATE_ARG_SLOTS) {
    const arg = makeArgInstance(eff.spawnEnemyArg, 'enemy', 1)
    session.enemyArgs.push(arg)
    notes.push(`令敵露破綻【${arg.name}】`)
  }

  // 8. 抽牌與回費
  if (eff.draw) {
    drawCards(session, eff.draw)
    notes.push(`抽 ${eff.draw} 牌`)
  }
  if (eff.gainAp) {
    session.ap += eff.gainAp
    notes.push(`行動力 +${eff.gainAp}`)
  }

  const feedback = `打出【${stats.displayName}】：${notes.join('、') || '穩住局面'}`
  session.logs.push({ round: session.round, actor: 'player', text: feedback, quote: playerQuote })
  checkDebateEnd(session)

  // 同步生成對手原型對應的生動反嗆或破防台詞（若打了被禁手免疫的流派則給出專屬嘲諷）
  const phase2JustTriggered = !phase2Before && session.enemyPhase2Triggered
  const hitImmune = notes.some((n) => n.startsWith('🔒'))
  if (hitImmune) {
    const immuneLines: Record<DebateAttackStyle, string> = {
      intimidate: '「拿威脅嚇唬我？這件事絕不是靠兇狠就能逼我答應的！」',
      charm: '「少來這套甜言蜜語！這件事可不是賣笑就能矇混過去的！」',
      logic: '「別跟我繞這些大道理，我現在根本聽不進去！」',
    }
    const st = (stats.def.style === 'logic' || stats.def.style === 'intimidate' || stats.def.style === 'charm')
      ? stats.def.style
      : 'intimidate'
    session.lastEnemyBubble = immuneLines[st]
  } else if (!phase2JustTriggered) {
    const eSeed = dialogueSeed(session, 11)
    const mood = inferEnemyMood(session, stats.def.style)
    let enemyReply = pickEnemyReactionQuote(session.archetype, stats.def.style, mood, eSeed)
    if (enemyReply === session.lastEnemyBubble) {
      enemyReply = pickEnemyReactionQuote(session.archetype, stats.def.style, mood, eSeed + 1)
    }
    session.lastEnemyBubble = enemyReply
  }

  // 若場邊有圍觀群眾且擊碎敵方論點，補記一條群眾起鬨喝采
  if (brokeEnemyArg && session.spectatorCount > 0) {
    const crowdQuip = pickCrowdQuip(stats.def.style, dialogueSeed(session, 29))
    session.logs.push({
      round: session.round,
      actor: 'crowd',
      text: '場邊圍觀群眾起鬨喝采：',
      quote: crowdQuip,
    })
  }

  return { ok: true, feedback }
}

/**
 * 執行玩家「⚡ 自由打字插嘴」裁定結果（嚴格由程式碼硬限幅數值，杜絕作弊秒殺！）
 */
export function applyDebateInterjection(
  session: DebateSession,
  playerText: string,
  verdict: DebateInterjectionVerdict,
): { ok: boolean; feedback: string } {
  if (session.status !== 'ongoing' || session.phase !== 'player_turn') {
    return { ok: false, feedback: '目前無法插嘴發言' }
  }
  if (session.freeInterjectionsLeft <= 0) {
    return { ok: false, feedback: '本場自由發言次數已用完' }
  }
  session.freeInterjectionsLeft -= 1
  session.lastPlayerBubble = `「${playerText.trim().slice(0, 60)}」`
  session.lastEnemyBubble = verdict.npcReply

  // 嚴格白名單硬數值映射（保守且爽快）
  const powerByQuality: Record<DebateInterjectQuality, number> = {
    fumble: 0,
    weak: 3,
    normal: 5,
    strong: 8,
    crit: 10,
  }
  const power = powerByQuality[verdict.quality]
  const notes: string[] = []

  if (verdict.quality === 'fumble' || verdict.effectTag === 'backfire') {
    applyDamageToPlayerCore(session, 4)
    session.enemyComposure += 3
    notes.push('言辭失策反噬（定力 -4，敵冷靜 +3）')
  } else {
    if (verdict.style === 'logic') {
      const r = applyDamageToEnemyBar(session, 'logic', power)
      notes.push(r.immune ? '🔒 邏輯免疫' : `邏輯 -${r.dealt}`)
    } else if (verdict.style === 'intimidate') {
      const r = applyDamageToEnemyBar(session, 'intimidate', power)
      notes.push(r.immune ? '🔒 威懾免疫' : `威懾 -${r.dealt}`)
    } else {
      const r = applyCharmToEnemy(session, power)
      notes.push(r.immune ? '🔒 魅惑免疫' : `心防 +${r.gained}`)
    }

    if ((verdict.effectTag === 'break_arg' || verdict.quality === 'crit') && session.enemyArgs.length > 0) {
      const target = session.enemyArgs[0]!
      const br = damageEnemyArg(session, target.uid, verdict.quality === 'crit' ? 99 : power + 2)
      notes.push(br.broken ? `直破【${br.argName}】` : `重創【${br.argName}】`)
    } else if (verdict.effectTag === 'debuff_atk') {
      const deb = verdict.quality === 'strong' || verdict.quality === 'crit' ? 4 : 2
      session.enemyTempAtkDelta -= deb
      notes.push(`敵本回合攻 -${deb}`)
    } else if (verdict.effectTag === 'gain_composure') {
      const g = addPlayerComposure(session, power)
      notes.push(`冷靜 +${g}`)
    } else if (verdict.effectTag === 'spawn_self_arg' && session.playerArgs.length < MAX_DEBATE_ARG_SLOTS) {
      const tplId = verdict.style === 'charm' ? 'lingering_charm' : 'iron_proof'
      const arg = makeArgInstance(tplId, 'player', 1, verdict.argName?.slice(0, 6))
      session.playerArgs.push(arg)
      notes.push(`立起新論點【${arg.name}】`)
    }
    if (verdict.quality === 'crit') {
      drawCards(session, 1)
      notes.push('神來之筆抽 1 牌')
    }
  }

  const qualityLabel: Record<DebateInterjectQuality, string> = {
    fumble: '失策反噬', weak: '平淡', normal: '言之有理', strong: '切中要害', crit: '神來之筆',
  }
  const feedback = `自由發言【${qualityLabel[verdict.quality]}】${verdict.reason} → ${notes.join('、')}`
  session.logs.push({ round: session.round, actor: 'player', text: feedback, quote: session.lastPlayerBubble })
  if (verdict.npcReply) {
    session.logs.push({ round: session.round, actor: 'enemy', text: `${session.npcName}回應：`, quote: verdict.npcReply })
  }
  checkDebateEnd(session)
  return { ok: true, feedback }
}

/** 結束玩家回合：結算我方回合末論點 → 執行敵方本回合行動與論點 → 自動開啟下一回合 */
export function endPlayerTurnAndResolveEnemy(session: DebateSession): void {
  if (session.status !== 'ongoing' || session.phase !== 'player_turn') return
  session.phase = 'enemy_turn'

  // 1. 棄掉剩餘手牌
  while (session.hand.length) {
    const c = session.hand.pop()!
    session.discardPile.push(c)
  }

  // 2. 結算我方「回合結束」論點
  for (const a of session.playerArgs) {
    const end = DEBATE_ARGUMENTS[a.defId]?.onTurnEnd
    if (!end) continue
    if (end.damageEnemyLogic) applyDamageToEnemyBar(session, 'logic', end.damageEnemyLogic)
    if (end.damageEnemyIntimidate) applyDamageToEnemyBar(session, 'intimidate', end.damageEnemyIntimidate)
    if (end.addEnemyCharm) applyCharmToEnemy(session, end.addEnemyCharm)
    if (end.selfCoreDmg) applyDamageToPlayerCore(session, end.selfCoreDmg)
    if (session.status !== 'ongoing') return
  }

  // 3. 敵方回合開始清空自身冷靜（新護盾由本回合行動／論點提供）
  session.enemyComposure = 0
  for (const ea of session.enemyArgs) ea.composure = 0

  // 計算敵方本回合攻擊修正
  let auraAtkDelta = session.enemyTempAtkDelta
  for (const a of [...session.playerArgs, ...session.enemyArgs]) {
    auraAtkDelta += DEBATE_ARGUMENTS[a.defId]?.aura?.enemyAtkDelta ?? 0
  }

  // 4. 執行敵方本回合意圖（1 次明確行動）
  const intent = session.enemyIntent
  session.lastEnemyBubble = intent.quote
  const rng = new Rng(session.rngSeed)

  if (intent.kind === 'attack' || intent.kind === 'release_ult') {
    session.enemyChargingUlt = false
    const finalDmg = Math.max(0, intent.value + auraAtkDelta)
    const r = applyDamageToPlayerCore(session, finalDmg)
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}使出「${intent.label}」：造成 ${finalDmg} 點衝擊（冷靜擋下 ${r.blocked}，定力 -${r.hpLost}）`,
      quote: intent.quote,
    })
  } else if (intent.kind === 'charge_ult') {
    session.enemyChargingUlt = true
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}正在蓄力醞釀絕殺質詢（下回合將爆發重擊）！`,
      quote: intent.quote,
    })
  } else if (intent.kind === 'snipe_arg') {
    const finalDmg = Math.max(1, intent.value + auraAtkDelta)
    const targetIdx = session.playerArgs.findIndex((a) => a.uid === intent.targetArgUid)
    const idx = targetIdx >= 0 ? targetIdx : session.playerArgs.findIndex((a) => a.category === 'stance')
    if (idx >= 0) {
      const target = session.playerArgs[idx]!
      const blk = Math.min(target.composure, finalDmg)
      target.composure -= blk
      const left = finalDmg - blk
      target.hp = Math.max(0, target.hp - left)
      if (target.hp <= 0) session.playerArgs.splice(idx, 1)
      session.logs.push({
        round: session.round,
        actor: 'enemy',
        text: `${session.npcName}狙擊我方【${target.name}】（-${left}${target.hp <= 0 ? '，已擊碎！' : ''}）`,
        quote: intent.quote,
      })
    } else {
      const r = applyDamageToPlayerCore(session, finalDmg)
      session.logs.push({
        round: session.round,
        actor: 'enemy',
        text: `${session.npcName}轉而直攻我方核心（定力 -${r.hpLost}）`,
        quote: intent.quote,
      })
    }
  } else if (intent.kind === 'defend') {
    session.enemyComposure += intent.value
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}穩住陣腳，獲得 ${intent.value} 點冷靜護盾。`,
      quote: intent.quote,
    })
  } else if (intent.kind === 'recover') {
    const lPct = session.enemyLogic / session.enemyMaxLogic
    const iPct = session.enemyIntimidate / session.enemyMaxIntimidate
    const cPct = 1 - session.enemyCharm / session.enemyMaxCharm
    if (cPct <= lPct && cPct <= iPct && session.enemyCharm > 0) {
      session.enemyCharm = Math.max(0, session.enemyCharm - intent.value)
      session.logs.push({ round: session.round, actor: 'enemy', text: `${session.npcName}強行壓下心動（心防 -${intent.value}）`, quote: intent.quote })
    } else if (lPct <= iPct) {
      session.enemyLogic = Math.min(session.enemyMaxLogic, session.enemyLogic + intent.value)
      session.logs.push({ round: session.round, actor: 'enemy', text: `${session.npcName}補全論述（邏輯 +${intent.value}）`, quote: intent.quote })
    } else {
      session.enemyIntimidate = Math.min(session.enemyMaxIntimidate, session.enemyIntimidate + intent.value)
      session.logs.push({ round: session.round, actor: 'enemy', text: `${session.npcName}深吸口氣重振底氣（威懾 +${intent.value}）`, quote: intent.quote })
    }
  } else if (intent.kind === 'spawn_arg' && intent.argDefId && session.enemyArgs.length < MAX_DEBATE_ARG_SLOTS) {
    const arg = makeArgInstance(intent.argDefId, 'enemy', 1 + session.socialTier * 0.15)
    session.enemyArgs.push(arg)
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}重新拋出論點【${arg.name}】！`,
      quote: intent.quote,
    })
  } else if (intent.kind === 'disrupt') {
    for (let k = 0; k < intent.value; k++) {
      session.discardPile.push({ uid: nextUid('junk'), cardId: 'junk_noise', upgradeLevel: 0, isTemp: true })
    }
    session.logs.push({
      round: session.round,
      actor: 'enemy',
      text: `${session.npcName}胡攪蠻纏，往你棄牌堆塞入 ${intent.value} 張干擾廢牌！`,
      quote: intent.quote,
    })
  }

  if (session.status !== 'ongoing') return

  // 5. 結算敵方所有外圍論點的回合末固定效果
  for (const ea of session.enemyArgs) {
    const end = DEBATE_ARGUMENTS[ea.defId]?.onTurnEnd
    if (!end) continue
    if (end.damageOpponentCore) {
      const dmg = Math.max(0, end.damageOpponentCore + Math.min(0, Math.floor(auraAtkDelta / 2)))
      const r = applyDamageToPlayerCore(session, dmg)
      if (r.hpLost > 0 || r.blocked > 0) {
        session.logs.push({ round: session.round, actor: 'enemy', text: `論點【${ea.name}】壓迫我方（擋 ${r.blocked}，定力 -${r.hpLost}）` })
      }
    }
    if (end.gainComposure) session.enemyComposure += end.gainComposure
    if (end.healEnemyLogic) session.enemyLogic = Math.min(session.enemyMaxLogic, session.enemyLogic + end.healEnemyLogic)
    if (end.healEnemyIntimidate) session.enemyIntimidate = Math.min(session.enemyMaxIntimidate, session.enemyIntimidate + end.healEnemyIntimidate)
    if (end.reduceEnemyCharm) session.enemyCharm = Math.max(0, session.enemyCharm - end.reduceEnemyCharm)
    if (end.damageEnemyIntimidate) applyDamageToEnemyBar(session, 'intimidate', end.damageEnemyIntimidate, { pierceShield: true })
    if (end.enemyAtkPermUp) session.enemyPermAtkBonus += end.enemyAtkPermUp
    if (end.injectJunk) {
      for (let k = 0; k < end.injectJunk; k++) {
        session.discardPile.push({ uid: nextUid('junk'), cardId: 'junk_noise', upgradeLevel: 0, isTemp: true })
      }
    }
    if (session.status !== 'ongoing') return
  }

  // 6. 規劃敵方下一回合意圖並開始玩家下一回合
  session.enemyIntent = planNextEnemyIntent(session, rng)
  session.rngSeed = rng.state
  startPlayerTurn(session)
}

/** 玩家見勢不妙主動體面告退認輸 */
export function forfeitDebate(session: DebateSession): void {
  if (session.status !== 'ongoing') return
  session.status = 'forfeit'
  session.phase = 'ended'
  session.logs.push({
    round: session.round,
    actor: 'player',
    text: `你見勢不妙，抱拳暫時告退，結束了這場舌戰。`,
  })
}

/** 生成戰後「話術頓悟（3 選 1）」候選卡池（依對手原型＋玩家社交熟練度篩選） */
export function rollDebateInsightChoices(state: GameState, session: DebateSession): string[] {
  const profile = ensureDebateProfile(state)
  const { socialLevel } = computePlayerDebateStats(state)
  const rng = new Rng(session.rngSeed ^ 0x51a7)
  const candidates = Object.values(DEBATE_CARDS).filter((c) => {
    if (c.source !== 'pool' && c.source !== 'starter') return false
    if ((profile.collection[c.id] ?? -1) >= DEBATE_MAX_UPGRADE) return false
    if (c.minSocialLv && socialLevel < c.minSocialLv) return false
    return true
  })
  const preferred = candidates.filter((c) => c.archetypes?.includes(session.archetype))
  const pool = preferred.length >= 3 ? preferred : candidates
  const picked: string[] = []
  const copy = [...pool]
  while (picked.length < 3 && copy.length > 0) {
    const idx = rng.int(0, copy.length - 1)
    picked.push(copy.splice(idx, 1)[0]!.id)
  }
  return picked
}

/** 結算整場舌戰：純粹目的導向、執行真實業務效果、寫入當日冷卻、更新好感／警戒／記憶、產出完整冒險日誌 Report！ */
export function settleDebateSession(
  state: GameState,
  session: DebateSession,
): {
  report: Report
  summaryText: string
  insightChoices: string[]
  xpGained: number
  goalExecution?: DebateGoalExecutionResult
} {
  if (session.settled && session.reportId) {
    const existing = state.reports.find((r) => r.report_id === session.reportId)!
    return {
      report: existing,
      summaryText: session.summaryText ?? existing.outcome.summary ?? '',
      insightChoices: session.insightChoices ?? [],
      xpGained: 0,
      goalExecution: session.goalExecution,
    }
  }

  const profile = ensureDebateProfile(state)
  const pc = pcOf(state)
  const npc = npcRecord(state, session.npcId)
  const area = currentArea(state)
  const loc = locationById(area.location)

  // 記錄同日防刷冷卻
  profile.cooldowns[session.npcId] = state.time.day
  if (session.status === 'victory') {
    profile.wins += 1
    recordPlayerAntic(state, {
      kind: 'debate_win',
      detail: `在${loc.name}與${session.npcName}當街舌戰大獲全勝`,
      locationId: area.location,
      targetName: session.npcName,
    })
  } else {
    profile.losses += 1
    recordPlayerAntic(state, {
      kind: 'debate_loss',
      detail: `在${loc.name}與${session.npcName}舌戰交鋒時啞口無言敗下陣來`,
      locationId: area.location,
      targetName: session.npcName,
    })
  }

  const start = { ...state.time }
  const end = addHours(start, 20 / 60)
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start, end },
    location: { at: area.location, region: loc.region, scene: `${area.name}（舌戰交涉）` },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    others: npc ? [{ id: npc.id, name: npc.name, level: npc.level }] : [],
    outcome: {
      result: session.status === 'victory' ? 'success' : 'failure',
      summary: '',
      tags: [
        '舌戰',
        session.status === 'victory' ? '舌戰勝利' : session.status === 'forfeit' ? '舌戰告退' : '舌戰落敗',
        ...(session.winType === 'logic' ? ['以理服人'] : session.winType === 'intimidate' ? ['威懾壓服'] : session.winType === 'charm' ? ['魅惑攻心'] : []),
      ],
    },
    changes: {},
    narration: {
      pov: 'second_person',
      length: 'medium',
      focus: [
        `辯題：${session.opening.topic}`,
        `我方目的：${session.playerGoal}`,
        `對方立場：${session.enemyGoal}`,
        `歷時 ${session.round} 回合，場邊圍觀群眾 ${session.spectatorCount} 人${session.spectatorNames.length ? `（${session.spectatorNames.slice(0, 4).join('、')}等）` : ''}`,
        `關鍵經過：${session.logs.slice(-6).map((l) => l.text).join('；')}`,
      ],
    },
    lore_keys: [loc.name, regionById(loc.region).name, session.npcName],
  }

  // 依勝負與擊破血條類型結算關係變化，並在勝利時真正執行本次目的對應的遊戲世界狀態變更！
  let outcomeLine = ''
  let goalExecution: DebateGoalExecutionResult | undefined
  if (session.status === 'victory') {
    if (npc) ensureRelationship(state, npc)
    const winType: DebateAttackStyle = session.winType ?? 'logic'
    if (winType === 'logic') {
      if (npc) addAffinity(state, report, npc.id, 3, '在舌戰中以嚴密邏輯令其心服口服')
      outcomeLine = `歷經 ${session.round} 回合交鋒，你以層層遞進的邏輯徹底拆穿並說服了${session.npcName}，圓滿達成目的「${session.playerGoal}」（親密度 +3）。`
    } else if (winType === 'intimidate') {
      if (npc) addAffinity(state, report, npc.id, -6, '在舌戰中被強硬威懾壓服')
      if (area.kind === 'settlement' && session.socialTier >= 1) {
        raiseAlert(state, area.location, 1)
      }
      outcomeLine = `歷經 ${session.round} 回合施壓，你以強硬氣場徹底震懾住${session.npcName}，迫使其退讓並達成目的「${session.playerGoal}」（對方頗感忌憚，親密度 -6）。`
    } else {
      if (npc) addAffinity(state, report, npc.id, 8, '在舌戰中被溫言魅惑軟化心防')
      outcomeLine = `歷經 ${session.round} 回合溫言軟語的攻心，${session.npcName}臉紅軟化、徹底放下心防，欣然答應了你的目的「${session.playerGoal}」（親密度 +8）。`
    }

    // 真正兌現舌戰目的（真打折／真入隊／真入營／真放行／真轉正俘虜／真推進委託／自由承諾）
    goalExecution = executeDebateGoalOnVictory(state, npc, session.goalSpec, winType, report)
    if (goalExecution.tags.length) {
      report.outcome.tags = [...new Set([...report.outcome.tags, ...goalExecution.tags])]
    }
    if (goalExecution.detail) {
      outcomeLine += `\n${goalExecution.detail}`
      report.narration.focus = [...(report.narration.focus ?? []), `實際達成結果：${goalExecution.detail}`]
    }
  } else if (session.status === 'forfeit') {
    outcomeLine = `你在第 ${session.round} 回合見局勢不利，體面告退結束與${session.npcName}的交涉，未能達成「${session.playerGoal}」。`
  } else {
    if (npc) {
      ensureRelationship(state, npc)
      addAffinity(state, report, npc.id, -2, '在舌戰中與其爭執不快')
    }
    outcomeLine = `歷經 ${session.round} 回合唇槍舌劍，你未能說服${session.npcName}，對方堅守立場「${session.enemyGoal}」，交涉以失敗告終。`
  }

  if (session.spectatorCount > 0) {
    outcomeLine += `周圍先後聚來 ${session.spectatorCount} 位路人駐足圍觀這場唇槍舌劍。`
  }

  // 給予少量社交生活技能成長
  const socialSkill = session.socialTier >= 2 ? 'etiquette_allure' : 'social_street'
  const xpGain = session.status === 'victory' ? 14 + session.socialTier * 6 : 5
  const lifeRes = gainLifeSkillXp(pc, socialSkill, xpGain, { actionTier: Math.max(1, session.socialTier + 1) })

  report.outcome.summary = outcomeLine
  const committed = commitReport(state, report)

  // 舌戰擊敗 T2~T4 權貴／王室時，自動傳頌並提升全大陸世界名聲
  if (session.status === 'victory' && session.socialTier >= 2) {
    const fameDelta = session.socialTier >= 4 ? 16 : session.socialTier === 3 ? 10 : 6
    addWorldFame(state, {
      delta: fameDelta,
      title: `舌戰折服${session.npcName}（${SOCIAL_TIER_META[session.socialTier].label}）`,
      category: 'debate',
    })
  }

  // commitReport 已為本場舌戰自動寫入一條記憶（含目標與好感歸因），此處僅在無對應記憶時兜底補寫，避免重複寫兩條記憶
  const alreadyRecorded = (state.memories ?? []).some((m) => m.report === committed.report_id)
  if (!alreadyRecorded) {
    addMemory(
      state,
      {
        time: { ...state.time },
        location: area.location,
        scene: `${area.name}・舌戰`,
        participants: ['pc', session.npcId],
        summary: session.status === 'victory'
          ? `與${session.npcName}圍繞「${session.playerGoal.slice(0, 18)}」舌戰，以${session.winType === 'logic' ? '邏輯' : session.winType === 'intimidate' ? '威懾' : '魅惑'}勝出並達成目的。`
          : `與${session.npcName}圍繞「${session.playerGoal.slice(0, 18)}」舌戰未能得手。`,
        importance: session.socialTier >= 2 ? 3 : 2,
        bondTag: 'debate',
      },
      { allowBetrayal: false, targetNpcIds: [session.npcId] },
    )
  }

  const insightChoices = session.status === 'victory' ? rollDebateInsightChoices(state, session) : []
  session.insightChoices = insightChoices
  session.settled = true
  session.reportId = committed.report_id
  session.summaryText = outcomeLine
  session.goalExecution = goalExecution

  return {
    report: committed,
    summaryText: outcomeLine,
    insightChoices,
    xpGained: lifeRes.gainedXp,
    goalExecution,
  }
}

/** 領取戰後頓悟 3 選 1 卡牌（重複則自動精煉升階至最高 +2），或跳過換取額外社交熟練度 */
export function claimDebateInsight(
  state: GameState,
  session: DebateSession,
  cardId: string | null,
): { summary: string } {
  if (session.insightClaimed) return { summary: '已領取本場頓悟收穫' }
  session.insightClaimed = true
  if (!cardId) {
    const pc = pcOf(state)
    const skill = session.socialTier >= 2 ? 'etiquette_allure' : 'social_street'
    const res = gainLifeSkillXp(pc, skill, 10, { actionTier: Math.max(1, session.socialTier + 1) })
    return { summary: `你選擇沉澱思緒，額外獲得社交熟練度 +${res.gainedXp} EXP！` }
  }
  const granted = grantDebateCard(state, cardId)
  if (granted.action === 'unlocked') {
    return { summary: `✨ 領悟全新話術卡【${granted.displayName}】，已收錄進「話術典籍」！` }
  }
  if (granted.action === 'upgraded') {
    return { summary: `⬆️ 話術精進！【${granted.displayName}】已自動精煉升階！` }
  }
  return { summary: `話術【${granted.displayName}】已達滿階，化作純熟經驗！` }
}

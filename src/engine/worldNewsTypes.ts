// 月度大事件系統與《白鸛月報》共享型別契約（Layer 0：純型別，零執行期依賴）

import type { GuildRank, Lead, QuestKind, QuestRewardCategory, TemporaryCommission, TradeCategory } from './types'

export type WorldEventTier = 'common' | 'unexpected' | 'black_swan'
export type WorldEventCategory = 'war' | 'disaster' | 'mana_anomaly' | 'trade' | 'adventurer' | 'politics'
export type WorldEventStage = 1 | 2 | 3
export type WorldEventSeason = 'spring' | 'summer' | 'autumn' | 'winter'

/** 事件對世界規則的真實數值／玩法修正（由 worldModifiers.ts 唯讀聚合） */
export interface EventWorldModifier {
  id: string
  kind:
    | 'price_mult'         // 商品分類價格倍率（對接 market.ts）
    | 'encounter_rate'     // 官道／野外遇敵率修正（對接 road.ts）
    | 'quest_reward_mult'  // 當地公會委託報酬倍率
    | 'travel_danger'      // 旅途危險度／天候檢定 DC 修正
    | 'route_fare_mult'    // 特定航線／官道旅費倍率
    | 'route_days_delta'   // 特定路線延誤天數
    | 'alert_mod'          // 城門盤查警戒臨時修正（不污染 wanted）
    | 'dungeon_state'      // 地城臨時異變態（collapsed / surge / anomaly / quarantine）
  scope: 'global' | 'region' | 'location' | 'route'
  targetId?: string        // regionId / locationId / "from|to"
  subKey?: string          // TradeCategory / dungeon tag / monster tag
  value: number
  /** 報紙「世態影響速覽條」顯示的一行規則標籤 */
  badgeText: string
}

/** 反主角性「生活漣漪雷達」掃描出的主角關聯鉤子 */
export interface WorldEventRipple {
  id: string
  priority: 1 | 2 | 3 | 4 | 5
  kind: 'friend_involved' | 'home_affected' | 'nobility_summons' | 'trade_opportunity' | 'acquaintance_stranded'
  npcId?: string
  npcName?: string
  locationId?: string
  headline: string
  detail: string
}

/** 正在運行或已歸檔的月度大事件實例 */
export interface WorldMajorEvent {
  uid: string
  templateId: string
  tier: WorldEventTier
  category: WorldEventCategory
  title: string
  /** 規則層事實摘要（≤50字，離線可用且作為 AI 潤色錨點） */
  factSummary: string
  /** 報紙正文展開（多段敘事，離線可讀） */
  articleBody: string
  stage: WorldEventStage
  startedMonth: number          // Math.floor((day - 1) / 30)
  stageStartedMonth: number
  startDay: number
  endDay: number
  regionId: string
  locationIds: string[]
  routeKeys?: string[]
  factionIds?: string[]
  stress: number                // 世界壓力預算占用：1 / 2 / 4
  involvedNpcIds: string[]
  ripples: WorldEventRipple[]
  modifiers: EventWorldModifier[]
  /** 是否由程序化隨機合成器或 AI 動態原創（非固定模板） */
  procedural?: boolean
  /** 動態生成事件自帶的三階段演進腳本快照（跨月自動推演無需依賴固定模板表） */
  stageScripts?: Record<
    WorldEventStage,
    {
      title: string
      factSummary: string
      articleBody: string
      rumorBubbles: string[]
    }
  >
  /** 動態事件專屬結案語（依結算方自動讀取） */
  resolutionScripts?: Record<'player' | 'npc_heroes' | 'faction' | 'natural', string>
  playerContributed?: boolean
  resolved?: boolean
  resolvedBy?: 'player' | 'npc_heroes' | 'faction' | 'natural'
  resolutionNote?: string
}

/** 歸檔的大陸編年史精簡條目 */
export interface WorldEventChronicleEntry {
  uid: string
  templateId: string
  tier: WorldEventTier
  category: WorldEventCategory
  title: string
  startedMonth: number
  endedMonth: number
  dateLabel: string
  regionId: string
  resolvedBy: 'player' | 'npc_heroes' | 'faction' | 'natural'
  summary: string
}

/** 本月見報特約高價收購令（由 market.ts 真實疊加倍率） */
export interface NewspaperMarketPin {
  id: string
  issueNo: number
  locationId: string
  locationName: string
  tradeCategory?: TradeCategory
  itemName?: string
  mult: number               // 例如 1.35 表示 +35%
  startDay: number
  endDay: number
  label: string
}

/** 報紙「實景新聞」與遊戲引擎實體的強型別綁定契約（100% 虛實咬合） */
export type NewspaperBinding =
  | {
      kind: 'guild_quest'
      locationId: string
      questId: string
      pinnedUntilDay: number
      rank: GuildRank
      questKind: QuestKind
      rewardCategory: QuestRewardCategory
      rewardCc: number
    }
  | {
      kind: 'npc_commission'
      locationId: string
      commissionId: string
      giverId: string
      giverName: string
      pinnedUntilDay: number
      visibility: 'direct' | 'hidden'
      codePhrase?: string     // 隱語廣告暗號：讀報後找委託人可減 DC
    }
  | {
      kind: 'market_opportunity'
      locationId: string
      pinId?: string          // 對應 NewspaperMarketPin.id（特約收購）
      tradeCategory?: TradeCategory
      itemName?: string
      mult: number
      endDay: number
    }
  | {
      kind: 'intel_lead'
      regionId: string
      locationId: string
      leadId: string
      leadSpec?: Lead
    }
  | {
      kind: 'major_event'
      eventUid: string
      locationId: string
      regionId: string
      npcId?: string
    }

export type NewspaperSection = 'front_headline' | 'front_aftermath' | 'bounty_board' | 'market_gossip' | 'player_spotlight' | 'elona_fluff' | 'serial_drama'

export type NewspaperArticleStatus = 'open' | 'active' | 'done' | 'expired' | 'invalidated'

/** 單篇《白鸛月報》文章 */
export interface NewspaperArticle {
  id: string
  page: 1 | 2 | 3 | 4
  section: NewspaperSection
  /** 印章標籤：如「頭條」「餘波」「紅榜懸賞」「急聘」「隱語」「白鸛商情」「人物風聞」「吃瓜特報」「市井奇聞」「連載」 */
  tag: string
  headline: string
  subhead?: string
  body: string
  /** 可選 AI 潤色覆寫層（不影響離線原文與規則綁定） */
  aiHeadline?: string
  aiBody?: string
  /** 歸屬城鎮（供一鍵地圖飛躍） */
  locationId?: string
  locationName?: string
  /** 若為頭條，展示世態影響速覽標籤 */
  modifierBadges?: string[]
  /** 強綁定玩法契約（僅實景可玩新聞具備） */
  binding?: NewspaperBinding
  /** 玩家點擊「📌 追蹤線索」 */
  tracked?: boolean
  /** 動態結算狀態（用於報紙上蓋「✓ 已辦妥」朱紅印戳） */
  status?: NewspaperArticleStatus
  statusNote?: string
}

/** 整期《白鸛月報》 */
export interface NewspaperIssue {
  id: string                  // 例如 'stork-0001'
  issueNo: number             // 總第 N 期（從 1 開始）
  absMonth: number            // Math.floor((day - 1) / 30)
  publishedDay: number
  dateLabel: string           // 例如「第 1 年 2 月・熾陽月」
  season: WorldEventSeason
  /** 報頭左耳世態短簽 */
  moodTag: string
  /** 報頭右耳天時曆法短簽 */
  weatherNote: string
  articles: NewspaperArticle[]
  /** 預烘焙的 ≤120 字世界時局摘要（供 formatContext / debateAi 零成本直取） */
  promptDigest: string
  /** 本期專屬街邊 NPC 議論短句池（6~16 字） */
  rumorBubbles: {
    general: string[]
    chat: string[]
    byLocation?: Record<string, string[]>
  }
  read: boolean
  polishStatus: 'offline' | 'pending' | 'done' | 'failed'
}

/** 玩家剪報收藏條目 */
export interface SavedClipping {
  id: string
  issueId: string
  issueNo: number
  dateLabel: string
  articleId: string
  tag: string
  headline: string
  body: string
  savedDay: number
}

/** 跨期沙雕連續劇進度 */
export interface SerialDramaProgress {
  seriesId: string
  nextEpisode: number        // 0-based
  townId: string
  npcName?: string
  finishedSeriesIds: string[]
  /** 動態隨機生成的當期連續劇標題與四回劇本（永不重複） */
  dynamicTitle?: string
  dynamicEpisodes?: { title: string; body: string; rumor: string }[]
}

/** 下期《本報勘誤與致歉》排隊條目 */
export interface NewspaperErrataItem {
  issueNo: number
  text: string
}

/** 掛載在 GameState.worldNews 上的完整子狀態 */
export interface WorldNewsState {
  lastSettledMonth: number
  activeEvents: WorldMajorEvent[]
  chronicle: WorldEventChronicleEntry[]
  issues: NewspaperIssue[]
  /** 本月生效的特約收購令（由 market.ts 真實讀取） */
  activeMarketPins: NewspaperMarketPin[]
  /** 玩家永久剪報收藏簿 */
  clippings: SavedClipping[]
  /** 尚未向玩家展示過「新刊送達」輕提示的期號 ID */
  unnotifiedIssueId?: string
  /** 是否已開通白鸛信鷹自動訂閱 */
  subscribed?: boolean
  subscribedUntilDay?: number
  /** 各大事件模板上次觸發的 absMonth */
  eventCooldowns: Record<string, number>
  /** 近 3 個月大事件分類紀錄（用於題材權重衰減） */
  recentCategories: WorldEventCategory[]
  /** 黑天鵝蓄勢計數與冷卻 */
  monthsSinceBlackSwan: number
  blackSwanCooldownUntilMonth: number
  /** 已使用過的一次性黑天鵝模板 ID */
  triggeredUniqueEvents: string[]
  /** 第四版搞笑奇聞模板冷卻 */
  fluffCooldowns: Record<string, number>
  /** 跨期連續劇進度 */
  serialDrama?: SerialDramaProgress
  /** 下期勘誤彩蛋隊列 */
  errataQueue: NewspaperErrataItem[]
  /** 玩家已透過讀報掌握暗號的委託 ID（降低套話 DC） */
  knownCodePhrases: Record<string, string>
  /** 玩家近期離譜／戰敗／高光行為紀錄（供下期「據傳某冒險者在 XX 的時候…」匿名趣聞與吃瓜特報抓取） */
  playerAntics?: PlayerAnticRecord[]
}

/** 玩家近期真實經歷／社死／吃癟／高光事件類型（供第四版「據傳某冒險者在 XX 的時候……」匿名傳聞取材） */
export type PlayerAnticKind =
  | 'boss_defeat'
  | 'combat_defeat'
  | 'combat_fled'
  | 'boss_victory'
  | 'debate_loss'
  | 'debate_win'
  | 'cook_fail'
  | 'sell_glut'
  | 'wanted'
  | 'fishing_fail'
  | 'smith_fail'
  | 'nobility'

export interface PlayerAnticRecord {
  day: number
  kind: PlayerAnticKind
  detail: string
  locationId?: string
  /** 關聯目標名（例如打輸的 Boss 名、敵人名、舌戰對手名、傾銷商品名） */
  targetName?: string
}

export type CommissionSpecPreview = Partial<TemporaryCommission>

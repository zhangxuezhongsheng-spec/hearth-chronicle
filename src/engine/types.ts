import type { ActionPending } from './actions'
import type { CombatState } from './combat'
import type { RoomUse } from './rooms'
import type { CheckFilter, AffinityMap, AttrId, Attrs, Bond, BondStyle, CraftId, DealCost, Degree, DungeonLayerId, HomeDistrict, ItemDef, LockGrade, MasterEventPool, Mods, NpcDef, PerkDef, StaffJob } from './data'
import type { RewardEffect } from './effects'
import type { Area, Position } from './grid'
import type { BestiaryEntry } from './bestiary'
import type { Memory, Relationship } from './social'

// 報告型別對應 schemas/report.schema.json，修改時兩邊要同步。

export type ReportKind = 'travel' | 'combat' | 'action' | 'event' | 'quest' | 'rest' | 'trade' | 'social'
export type RollResult = 'success' | 'critical' | 'fail' | 'fumble' | 'partial' | 'none'
export type OutcomeResult =
  | 'victory' | 'defeat' | 'fled' | 'arrived' | 'interrupted' | 'success' | 'failure' | 'neutral'
export type SkillQuality = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic'
export type SkillSource = 'level_up' | 'study' | 'insight' | 'bloodline' | 'race_change'
export type GuildRank = 'F' | 'E' | 'D' | 'C' | 'B' | 'A' | 'S'

export interface GameTime {
  day: number
  hour?: number
  minute?: number
}

export interface ActorState {
  id: string
  name: string
  race?: string
  class?: string
  /** 5E 衍生子職業 ID（敘事與戰報快照） */
  subclass?: string
  level?: number
  rank?: string
  /** [事件前, 事件後, 上限] */
  hp?: [number, number, number]
  /** [事件前, 事件後, 上限] */
  stamina?: [number, number, number]
  mp?: [number, number, number]
  status?: string[]
  equipment?: string[]
  personality?: string
  attitude?: string
  gender?: string
  /** 怪物資料的 id（只有怪物有）：敘事附上這種怪物的外觀（narrator/monsters.ts），送出的報告裡拿掉 */
  monster?: string
}

/** 單筆傷害的完整構成拆解（讓玩家在戰鬥紀錄中直接看清最終傷害是怎麼一步步算出來的） */
export interface DamageBreakdown {
  /** 傷害來源名稱（如「長劍」「重擊」「火球術」「神聖武器」） */
  source: string
  /** 骰子來源分類（對應紅／黑曜金／聖白三色骰） */
  category?: 'weapon' | 'ability' | 'bonus'
  /** 傷害屬性名稱（如「斬擊」「火焰」「光耀」） */
  element: string
  /** 是否暴擊翻倍骰 */
  crit?: boolean
  /** 基礎骰式（如「1d8」「2d8」「8d6」） */
  diceFormula?: string
  /** 實投每顆骰面點數（如 [5, 7]） */
  diceRolls?: number[]
  /** 骰式附帶常數（如 1d4+1 的 +1） */
  diceFlat?: number
  /** 骰面點數小計（含骰式自帶常數） */
  diceTotal: number
  /** 基礎固定加項（如 力量 +4、固定傷害 +2） */
  addParts: RollPart[]
  /** 基礎區小計（套用乘法區前） */
  baseTotal: number
  /** 乘法區項目（只記錄 ≠ 1 的有效倍率，如 武器倍率 ×1.2、背襲 ×1.5、弱點 ×1.5） */
  multParts: { label: string; mult: number }[]
  /** 乘法區套用後、扣減傷前的數值 */
  afterMult: number
  /** 減傷／免傷扣除項（負值代表扣除，如 防具減傷 -3；正值代表易傷追加） */
  cutParts: RollPart[]
  /** 是否無視目標物理減傷 */
  ignoredPhysicalDr?: boolean
  /** 最終實際打出的傷害 */
  finalAmount: number
}

export interface Effect {
  type: 'damage' | 'lust' | 'heal' | 'status_add' | 'status_remove' | 'move' | 'item' | 'flag' | 'note'
  target?: string
  amount?: number
  element?: string
  status?: string
  text?: string
  /** 僅 type === 'damage' 時攜帶：單筆傷害完整計算拆解 */
  damageBreakdown?: DamageBreakdown
}

/** 檢定總值或 DC 的一項組成（屬性、熟練、特質、工具……；DC 的基礎、層級差……） */
export interface RollPart {
  label: string
  value: number
}

/**
 * 時間軸上的一次擲骰。natural、parts、dc_parts 是加值拆解（日誌「經過」滑鼠移上去看），
 * 舊存檔與沒有拆解的擲骰沒有這些欄位，畫面就不顯示拆解。
 */
export interface TimelineRoll {
  dice?: string
  value?: number
  dc?: number
  save?: boolean
  /** 採用的骰面（d20） */
  natural?: number
  /** 擲兩次取高或取低時，兩個骰面都記下來（natural 是採用的那個） */
  naturals?: number[]
  /** 骰面以外的加值，總和 = value − natural */
  parts?: RollPart[]
  /** DC 的組成（有的話），總和 = dc */
  dc_parts?: RollPart[]
  /** 對抗檢定中對方擲出的自然骰面（例如迴避骰 1~20；目標暈眩未擲骰時省略） */
  dc_natural?: number
  /** DC 不叫 DC 時的名稱（例如攻擊對的是目標的「迴避」） */
  dc_name?: string
}

export interface TimelineEntry {
  seq: number
  round?: number
  time?: GameTime
  actor: string
  action: string
  target?: string
  /** save：value 是目標的豁免、dc 是施放者的豁免難度（其他時候 value 是行動者的骰值） */
  roll?: TimelineRoll
  result: RollResult
  effects?: Effect[]
  /** 範圍傷害技能波及同陣營友軍時標記為友方傷害檢定 */
  friendlyFire?: boolean
  /** 戰棋逐格移動路徑（含起點與終點），供前端播放流暢移動動畫 */
  movePath?: { x: number; y: number }[]
  /** 本條紀錄觸發的所有棋子位移（移動／衝鋒／飛躍／後撤／瞬移／推擠／擊退／拉近），供前端按時間軸嚴格依序還原位置與動畫 */
  moves?: { id: string; path: { x: number; y: number }[]; teleport?: boolean }[]
  /** 本條紀錄召喚入場的戰場增援棋子（供前端播放召喚法陣特效並顯示新單位） */
  summons?: { id: string; pos: { x: number; y: number } }[]
  /** 側襲（+30%）或背襲（+50%）額外傷害標記，寫入戰鬥紀錄展示 */
  flank?: 'side' | 'back'
  /** 合戰增援／支援入戰紀錄標記 */
  joinAlly?: boolean
  /** 戰鬥體力消耗紀錄標記（進入戰鬥／撤退／戰敗） */
  staminaLog?: boolean
  /** 3D 桌面實體攻擊骰真實滾停讀出的點數明細（讀數後再結算傷害） */
  damageDice?: { formula: string; rolls: number[]; total: number }
}

export interface ActorDelta {
  actor: string
  amount?: number
  from?: number
  to?: number
}

export interface ItemDelta {
  name: string
  qty: number
  quality?: string
  owner?: string
}

export interface Changes {
  money_cc?: number
  /** 金錢的明細（兩筆以上才留著）：日誌分開列出；label 是這筆的來由 */
  money_parts?: { amount: number; label?: string }[]
  xp?: ActorDelta[]
  level_up?: ActorDelta[]
  skills_gained?: { actor: string; skill: string; quality: SkillQuality; source: SkillSource }[]
  items_gained?: ItemDelta[]
  items_lost?: ItemDelta[]
  affinity?: { npc: string; delta: number; after: number; reason?: string }[]
  reputation?: { faction: string; delta: number }[]
  flags?: Record<string, unknown>
  /** 入隊、離隊、獲釋、成為奴隸、逃亡、被抓回 */
  companions?: CompanionChange[]
  /** 非戰鬥狀態（奴隸印記、逃亡、受罰）的增減 */
  conditions?: { actor: string; condition: string; added: boolean }[]
  /** 慾望指標的增減（stat：lewdness / sensitivity / endurance / submission / exposure；曝露名聲記在 region） */
  lewd?: { actor: string; stat: string; delta: number; after: number; region?: string }[]
  /** 特質的增減 */
  perks?: { actor: string; perk: string; name: string; added: boolean }[]
  /** 刺上或洗掉的刺青（奴隸印記另外記在 companions 的 enslaved / freed） */
  tattoos?: { actor: string; place: TattooPlace; kind: TattooKind; name: string; added: boolean }[]
  /** 短休花費／長休回復的生命骰 */
  hit_dice?: { actor: string; spent?: number; regained?: number; healed?: number }[]
  /** 個人體力消耗與恢復 */
  stamina?: { actor: string; before: number; after: number; max: number; reason: string }[]
  /** 奴隸契約「收益歸屬」被主人拿走的金錢 */
  master_share_cc?: number
  /** 法術環、生命骰、每次休息可用次數的增減 */
  resources?: ResourceChange[]
  /** 主角得到的公會功績點 */
  merit?: number
  /** 通過晉升考核 */
  rank_up?: { from: GuildRank; to: GuildRank }
  /** 工藝經驗（level：升到幾級） */
  craft_xp?: { actor: string; craft: CraftId; amount: number; level?: number }[]
}

export interface ResourceChange {
  actor: string
  kind: 'slot' | 'hit_dice' | 'ability_use'
  delta: number
  detail?: string
}

export interface CompanionChange {
  npc: string
  name: string
  change: 'joined' | 'left' | 'freed' | 'enslaved' | 'escaped' | 'recaptured' | 'transferred'
  bond?: Bond
  reason?: string
}

/** 主動行動的檢定：程式擲骰，AI（或規則）決定屬性與 DC */
export interface CheckInfo {
  action: string
  attr: AttrId
  /** 檢定分類（說服、欺瞞……，actions.json 的 skills）：行動本身的分類，或自由行動由 AI 選的 */
  skill?: string
  /** 委託打造：店主擲的檢定（屬性與主角的修正都不算，畫面不列屬性） */
  keeper?: boolean
  /** 程式算出的參考 DC */
  base_dc: number
  /** 實際使用的 DC（AI 可在 ±dc_adjust 內調整） */
  dc: number
  natural: number
  /** 屬性調整加上情境修正 */
  modifier: number
  /** 情境修正（已經算在 modifier 裡），例如「瑟琳的好感（45）+4」 */
  situational?: { label: string; value: number }[]
  total: number
  /** 實際的成功程度（AI 判定時由 AI 決定） */
  degree: 'critical' | 'success' | 'partial' | 'fail' | 'fumble'
  /** AI 判為日常小事：結果至少是成功，骰值只決定過程順不順 */
  trivial?: boolean
  /** 骰值對 DC 算出的參考成功程度；只在與實際結果不同時記錄 */
  reference_degree?: 'critical' | 'success' | 'partial' | 'fail' | 'fumble'
  source: 'ai' | 'rules'
  rationale?: string
  /** AI 讓結果出乎預料時的說明 */
  twist?: string
  /** 打聽、詢問得到的具體內容（AI 判定的 findings）：寫手要讓角色把它說出來 */
  findings?: string
}

export interface Report {
  schema_version: '0.1'
  report_id: string
  kind: ReportKind
  time: { start: GameTime; end: GameTime }
  location: { at: string; to?: string; region?: string; scene?: string; weather?: string }
  party: ActorState[]
  others?: ActorState[]
  /** 旁邊的人（不參與這次事件）：名字、身分與正在做什麼，交給敘事當背景（activities.ts 的 noteBystanders） */
  bystanders?: { id: string; name: string; role: string; doing: string }[]
  quest?: { id?: string; title?: string; rank?: GuildRank; status?: 'accepted' | 'progress' | 'completed' | 'failed' | 'abandoned' | 'expired' }
  /** 特殊任務：哪個任務、哪個任務點 */
  story?: { id: string; title: string; node?: string; status: 'started' | 'progress' | 'completed' | 'failed' }
  timeline?: TimelineEntry[]
  outcome: { result: OutcomeResult; summary?: string; tags?: string[] }
  changes: Changes
  check?: CheckInfo
  /** 內建劇情 CG 插圖（直接展示於冒險日誌卡片中，無需開圖或 AI 繪圖即可欣賞） */
  cg?: { src: string; caption?: string }[]
  narration?: {
    pov?: 'second_person' | 'third_person'
    length?: 'short' | 'medium' | 'long'
    tone?: string
    focus?: string[]
    player_intent?: string
    /** 戰敗事件：前半段停在對方動手前（defeat_cliffhanger），後半段是玩家回應之後（defeat_event） */
    mode?: 'defeat_cliffhanger' | 'defeat_event'
    /** 戰敗事件被圍住的是隊友：那位隊員的 id（沒有時是主角） */
    defeat_victim?: string
    /** 擲魔物娘用的日子（戰敗事件的回應：照那場戰鬥開始的日子，和戰敗前情一致）；沒有時看報告開始的日子 */
    girl_day?: number
    /** 成人向的親密場景：這段經過是什麼，敘事會附上成人場景規則、在正文詳細描寫 */
    adult_scene?: string
    /** 這段經過來自限定陰柔、中性主角的內容（特殊任務、事件、地標場景的 pc_body）：陽剛體型的主角玩到時，敘事附上照主角身體寫的說明（narrator 的 mascBodyNote） */
    body_limited?: boolean
    /** 親密場景的主角不是主角本人時（派奴隸去娼館接客）：那個人的 id（慾望指標記在他身上） */
    adult_actor?: string
    /** 戰鬥中只有挑逗、剝衣（沒有人高潮或屈服）時的成人場景：一樣交給成人場景的寫手，但不算親密場景（淫亂不因此成長）。adult_scene 被別的場景換掉時就不再相同 */
    tease?: string
    /** 在娼館接客的人（角色 id）：老鴇讓接客的人喝避子湯，這次不會受孕（docs/FAMILY.md） */
    brothel_work?: string
    /** 寫手在正文後標出的親密場景（沒經過判定的日誌寫出了性愛場景，narrator/prompt.ts 的 INTIMATE_FLAG_NOTE）：只用來記性經歷，不改寫法、不算成人場景 */
    intimate_note?: string
  }
  lore_keys?: string[]
  /** 存檔規則「職業武器限制」：這次入隊、歸隊時收進行囊的武器（誰的什麼、為什麼）；commitReport 接在摘要後面 */
  stowed?: string[]
  /** 這則日誌記下的性經歷（每個人一行，日誌卡用粉紅色顯示；重新記錄時換掉；沒有需要記的是空陣列） */
  sex_log?: string[]
}

// ---- 遊戲狀態 ----

/** 裝備欄位（gear.json 的 slots） */
export type GearSlot = 'main_hand' | 'off_hand' | 'head' | 'body' | 'legs' | 'wrists' | 'feet' | 'belt' | 'accessory' | 'ring_1' | 'ring_2'
  | 'piercing_1' | 'piercing_2' | 'leg_accessory' | 'underwear_top' | 'underwear_bottom' | 'extra_1' | 'extra_2' | 'extra_3' | 'extra_4' | 'extra_5' | 'extra_6' | 'extra_7' | 'extra_8'

/**
 * 套裝的一格：item 是要換上的物品（行囊裡的名字）；off 是這一格要脫掉、keep 是不動（兩者 item 都留著，改回「換成這件」時用）。
 * 沒寫的格子換套裝時也不動
 */
export interface GearSetSlot { item?: string; off?: boolean; keep?: boolean }
/** 存起來的一套裝備（engine/gearSets.ts） */
export interface GearSet { name: string; slots: Partial<Record<GearSlot, GearSetSlot>> }

/** 一件裝備的組成：底材 × 材料（＋稀有度與附魔） */
export interface GearSpec {
  base: string
  material: string
  /** 沒有時用材料的稀有度 */
  rarity?: string
  enchants?: { mods?: Mods; resist?: AffinityMap; offense?: AffinityMap }
  /**
   * 獨特物品的檢定加值（和附魔分開，一件只有一種，可以疊加）：只寫在內容資料裡的獨特物品，
   * 不能打造、不能購買，只能從特殊事件或寶箱得到（見 docs/ITEMS.md 第 3.1 節）
   */
  unique?: { check: CheckFilter; bonus: number }
  /** 屬性的加減（每項 ±1～±3；只有內容資料裡的裝備會有，不能打造、不在商店上架；見 docs/ITEMS.md 第 3.2 節） */
  attrs?: Partial<Record<'str' | 'dex' | 'int' | 'fai' | 'cha', number>>
  /** 慾望指標的加減（穿著時的有效值；每件 ±10，全身合計 ±20；見 docs/LEWD_STATS.md） */
  lewd?: Partial<Record<LewdStat, number>>
  /** 淫器（docs/LEWD_STATS.md 第 22 節）：和拘束具合煉的武器（組成與原本的名稱），拆開時還原；restraint 是拘束具原本的名稱 */
  fused?: { weapon: GearSpec; weaponName: string; restraint: string }
  /** 拘束程度 1～3，蓋過底材的 bind（種類照底材；docs/LEWD_STATS.md 第 7 節） */
  bind?: number
  /** 自帶的鎖（拘束具）：戴上就算鎖上，雙面效應用這個等級；拿不下來的鎖，不能打開也不會變成行囊裡的鎖 */
  lock?: LockGrade
  /**
   * 詛咒具（拘束具才有；docs/LEWD_STATS.md 第 7.2 節）：一戴上就被詛咒鎖住（EquippedGear.locked = curse:<物品>），
   * 掙不開、鑰匙打不開、鐵匠也剪不掉，只能到神殿解咒（詛咒具碎掉）
   */
  curse?: boolean
  /** Phase 5：終局世界 Boss 裝備與高階鍛造附加的戰鬥觸發詞條 id（data/rules/gear_triggers.json） */
  triggers?: string[]
  /** Phase 5：神話／傳說套裝 id（穿戴同套裝 2 件即激活套裝效果） */
  setId?: string
}

/** 穿在身上的裝備：物品名稱與組成（自帶組成，不必回頭查存檔） */
export interface EquippedGear {
  name: string
  spec: GearSpec
  /** 主人強制裝上的（主人的 id）：契約還在時不能卸下，也不能在這個欄位換別的 */
  locked?: string
  /** 裝上的鎖（docs/LEWD_STATS.md 第 7 節）：拘束具鎖上，雙面效應的戰鬥增益才生效；自己鎖的要鑰匙在自己身上才打得開（keyHolder） */
  lock?: LockGrade
  /**
   * 自己上鎖時的鑰匙在誰那裡（只有玩家自己鎖上的才有；事件、陷阱、詛咒、主人鎖上的沒有）：
   * self 在自己身上（隨時可以打開鎖）、隊員或主人的 id（要那個人還回來）、discarded 丟掉了（只剩脫縛、一次性的鑰匙與鐵匠剪鎖）
   */
  keyHolder?: string
}

/** 慾望指標（docs/LEWD_STATS.md）：淫亂、敏感、忍耐、順從，0～100；曝露名聲依地區記在存檔 */
export type LewdStat = 'lewdness' | 'sensitivity' | 'endurance' | 'submission'
export interface LewdStats extends Record<LewdStat, number> {
  /** 最近一次親密場景是第幾天（淫亂太久沒有親密場景會慢慢降） */
  lastScene?: number
  /** 最近一次在戰鬥中高潮是第幾天（敏感太久沒有親密場景、也沒高潮會慢慢降） */
  lastClimax?: number
  /** 最近一次在神殿淨身是第幾天（每人每天一次） */
  purified?: number
  /** 成長減慢時（流派特質）還沒滿一點的零頭 */
  carry?: Partial<Record<LewdStat, number>>
}

/** 一次親密經歷（性經歷的「最近幾次」） */
export interface SexEncounter {
  day: number
  /** 對象：名字，認識的人帶 id */
  with: { name: string; id?: string }[]
  /** 性交幾次、性侍奉（替對方服務）幾次 */
  sex: number
  service: number
  /** 一兩句話的經過 */
  summary: string
  /** 非自願 */
  forced?: boolean
  /** 哪一則日誌 */
  report?: string
}

/** 性經歷（成人向，docs/LEWD_STATS.md 第 29 節）：主角、夥伴與 NPC 都有；AI 在親密場景之後記下 */
/** 一則日誌記下性經歷時，對一個人造成的變化（重新記錄時扣回來；sexRecord.ts 的 rerecord） */
export interface SexLedgerEntry {
  id: string
  times: number
  partners: number
  /** 這次新記住的對象（性交、性侍奉各自） */
  known: string[]
  serviceTimes: number
  servicePartners: number
  serviceKnown: string[]
  solo: number
  forced: number
  /** 這次是初體驗（處子變成不是）：扣回時恢復處子、拿掉初體驗、退回初體驗的成長 */
  first?: boolean
  /** 自慰最近一天原本的值（null：原本沒有）；沒變時不寫 */
  soloLast?: number | null
  /** 這則日誌裡性交、性侍奉的所有對象（認人用的 key，含之前就認得的）：重記較早的日誌時，較晚那則也有的人留著不扣 */
  sexKeys?: string[]
  serviceKeys?: string[]
  /** 這則有性交時，如果它是初體驗會記成什麼（重記較早的日誌時，初體驗可以挪到這則或挪回來） */
  firstIf?: { day?: number; with?: string; note?: string }
  /** 最喜歡的人、性癖：這次改成 set，原本是 prev */
  favorite?: { prev?: string; set: string }
  notes?: { prev?: string; set: string }
}

export interface SexRecord {
  /** 還沒有性交的經驗（性侍奉不算） */
  virgin: boolean
  /** 初體驗 */
  first?: { day?: number; with?: string; note?: string }
  /** 發生過關係的人數、次數 */
  partners: number
  times: number
  /** 性侍奉的人數、次數 */
  servicePartners: number
  serviceTimes: number
  /** 非自願的次數 */
  forced?: number
  /** 自慰的次數與最近一次是第幾天 */
  solo?: number
  soloLast?: number
  /** 最喜歡的人（名字） */
  favorite?: string
  /** 性癖與偏好（一句話） */
  notes?: string
  /** 最近幾次，最新的在前面（lewd.json 的 experience.recent） */
  recent: SexEncounter[]
  /** 記過的對象（id 或名字），用來算人數；最多 experience.known_cap 個 */
  known?: string[]
  serviceKnown?: string[]
}

/** 玩家自定義技能進化實例（可安全序列化存檔） */
export interface EvolvedSkillRecord {
  /** 已完成進化階數（1 或 2） */
  tier: 1 | 2
  /** 玩家自定義招式名稱（選填，留空則自動加上「・改」／「・極」） */
  customName?: string
  /** 已選改造詞條 id 清單（按順序存，總預算不得超過 tier × 3） */
  affixes: string[]
}

export interface Character {
  id: string
  name: string
  race: string
  class: string
  /** 初始年齡（每滿 120 天長 1 歲；未填時由 age.ts 穩定推導） */
  baseAge?: number
  /** 當前動態年齡（由 syncWorldAges 同步） */
  age?: number
  /** 開始隨遊戲天數長歲的起始日（一般角色與主角為 1，特殊角色於解鎖條件達標當日寫入） */
  ageStartDay?: number
  /** 5E 衍生子職業 ID（如 'fighter_battle_master'，嚴格鎖定於本命主職業 class，Lv.3 起擇一進階） */
  subclass?: string
  /** 選擇／轉修子職業時的紀錄（供角色履歷與日誌展示） */
  subclassChosenAt?: { level: number; day: number }
  /** 由當前子職業里程碑自動授予的能力 ID（轉修子職業時精準回收，不誤刪主職／秘籍／事件能力） */
  subclassGrantedAbilities?: string[]
  level: number
  xp: number
  /** 五屬性：力量、靈巧、智力、信仰、魅力 */
  attrs: Attrs
  /** 尚未分配的屬性點 */
  attrPoints: number
  /** 未分配的屬性點裡，有幾點是神殿洗點退回來的（提醒寫成洗點，不寫成升級；respec.ts） */
  respecPoints?: number
  hp: number
  /** 当前体力；旧存档缺少此字段时按当前力量上限视为满体力 */
  stamina?: number
  /** 由等級與屬性推導，見 character.ts 的 recalc */
  maxHp: number
  /** 各環已使用的法術環數量（索引 0 = 1 環） */
  slotsUsed: number[]
  /** 每次休息可用 N 次的能力已使用次數 */
  usesPerRest: Record<string, number>
  /** 戰鬥外施放的護盾（臨時生命值）：下一場戰鬥開始時帶著，戰鬥結束或長休後消失（fieldCast.ts） */
  tempHp?: number
  /** 已學會的技能、法術、戲法 id */
  abilities: string[]
  /** 基礎技能／戲法的實戰熟練度（abilityId -> 累計點數；60 解鎖 1 階進化、150 解鎖 2 階進化） */
  skillMastery?: Record<string, number>
  /** 玩家自定義進化後的技能實例（abilityId -> EvolvedSkillRecord） */
  evolvedSkills?: Record<string, EvolvedSkillRecord>
  /** Phase 4 永久屬性秘藥飲用記錄（attr -> 累計永久加成，單項最多 +2、總計最多 5） */
  permElixirs?: Partial<Record<AttrId, number>>
  /** Phase 4 限時屬性秘藥生效記錄（attr -> 暫時加成，走 addAttrProvider，長休時自動清除） */
  tempElixirs?: Partial<Record<AttrId, number>>
  /** Phase 4 行為熟練度自然領悟特質進度（perkId -> 0..100，達門檻自動學會並觸發 AI 正文） */
  perkMastery?: Record<string, number>
  /** 慾望指標（沒有時用 lewd.json 的 defaults） */
  lewd?: LewdStats
  /** 調教的進度：課程 → 成功的次數（docs/LEWD_STATS.md 第 9 節） */
  trainProgress?: Record<string, number>
  /** 淫器穿在身上的日子：物品名稱 → 最近穿著的那幾天（docs/LEWD_STATS.md 第 22 節） */
  wornDays?: Record<string, number[]>
  /**
   * 攜帶中的主技能與法術（主角依生命層級 4→6 格、NPC 4→5 格，或存檔規則覆蓋）：戰鬥只帶這些，其他留在技能庫。
   * 沒有時帶起始核心能力＋最近學會的幾個（見 character.ts 的 carriedAbilities）
   */
  loadout?: string[]
  /** 攜帶中的戲法（主角依生命層級 2→3 格、NPC 2 格）；沒有時自動帶起始戲法＋最近學會的幾個 */
  cantripLoadout?: string[]
  /** 戰鬥選單裡隱藏的能力（只是不列出來，照樣攜帶、照樣能用；角色詳情的能力頁切換，戰鬥選單可以臨時顯示） */
  hiddenAbilities?: string[]
  /** 武器與上身防具的基本類型（equipment.json）；有裝備欄位時由主手與上身的裝備決定 */
  weapon: string
  armor: string
  /** 裝備欄位 */
  gear?: Partial<Record<GearSlot, EquippedGear>>
  /** 存起來的套裝（engine/gearSets.ts）：紙娃娃上一鍵換裝 */
  gearSets?: GearSet[]
  status: string[]
  personality?: string
  faction?: string
  /** 通用職業立繪池手動指定的圖片 id（未指定時由存檔種子＋角色 id 穩定隨機抽取） */
  poolPortraitId?: string
  /** 升級時待選的能力選項（每組三選一） */
  pendingAbilityChoices?: string[][]
  /** 目前這組選項已經重抽的次數 */
  abilityRerollsUsed?: number
  /** 用經驗換過幾次（鑽研特質、苦練屬性、鑽研技能，各算各的；xpSinks.ts） */
  xpSinks?: Partial<Record<'perk' | 'attr' | 'ability', number>>
  /** 還沒處理的技能三選一、屬性點裡，有幾個是用經驗換來的（不是升級給的；提醒的文字分開寫，xpSinks.ts 的 sinkPending） */
  xpSinkPending?: { ability?: number; attr?: number }
  /** 只有 NPC 隊友有；-100 ~ 100。來源是人際關係條目，這裡是同步副本 */
  affinity?: number
  isPlayer?: boolean
  /** 入隊方式；主角沒有（除非加入了別人的隊伍，見 GameState） */
  bond?: Bond
  /** 處於不可參與戰鬥的狀態（例如被綁走隨行的俘虜或營地後勤普通人：戰鬥時不登場） */
  nonCombatant?: boolean
  /** 僅駐紮於長休營地（普通人後勤夥伴：不可切換進 4 人戰鬥隊列，專職在長休營地發揮生活技能效用） */
  campOnly?: boolean
  /** 營地後勤夥伴的原始職業頭銜（如「街頭藝人」「河岸漁夫」「旅店廚師」） */
  campOccupation?: string
  /** 營地後勤夥伴的互斥職業 ID（對應 npcProfessions） */
  campProfession?: string
  /** 隊長的 id：跟著別人的隊伍一起行動的成員（bond = leader / ally） */
  group?: string
  /** 整隊邀請入隊的小隊（隊長的 id）：離隊、遣散時整隊一起走 */
  squad?: string
  /** 身上的刺青（每個部位一個；奴隸印記也是其中一種，契約掛在它上面，見 engine/tattoos.ts） */
  tattoos?: Tattoo[]
  /** 身上的寄生物（寄生裝備、淫紋、寄生種子；只有主角會有，見 engine/parasites.ts） */
  parasites?: ParasiteState[]
  /** 獸蟲派：苗床的卵孵化認主學會的技能（docs/FAMILY.md 第 13 節；修了獸蟲派才會用） */
  hatched?: string[]
  /** 懷孕與產後虛弱的標記（檢定減值用；真正的記錄在 state.pregnancies，每次結算時同步，見 engine/pregnancy.ts 的 syncPregnancyMarks） */
  pregMark?: PregnancyMark
  /** 淫紋拿掉（解咒、撕毀）時，原本被它蓋掉的刺青：刻印師可以紋回來（parasite 是當時蓋掉它的寄生物） */
  coveredTattoos?: { parasite: string; tattoo: Tattoo }[]
  /** 已花掉的生命骰（總數 = 等級） */
  hitDiceUsed?: number
  /** 身分標籤（只有主角有；npc_tags.json 裡 player 不是 false 的標籤，最多 3 個，見 engine/pcTags.ts） */
  tags?: string[]
  /** 體型（主角建角時選的；沒有時依種族與性別，見 look.ts） */
  body?: 'masc' | 'fem' | 'andro'
  /** 性別：主角是自由輸入的文字；NPC 是性別 id（見 npc_pool.json） */
  gender?: string
  appearance?: string
  background?: string
  birthplace?: string
  /** 工藝的等級與經驗（沒有的工藝視為 1 級、0 經驗；見 engine/crafting.ts） */
  crafts?: Partial<Record<CraftId, CraftSkill>>
  /** 生活技能熟練度系統（0～300 騎砍式專精軌道；見 engine/lifeSkills.ts） */
  lifeSkills?: import('./lifeSkills').LifeSkillsState
  /** 入隊的時間（入隊沒多久就遣散有懲罰） */
  joined?: GameTime
  /** 特質（data/rules/perks.json 的 id） */
  perks?: string[]
  /** 自訂或 AI 設計的特質（不在清單裡，id 以 c- 開頭） */
  customPerks?: PerkDef[]
  /** 等著選的特質（升級、事件、特殊任務、訓練、物品） */
  perkOffers?: PerkOffer[]
}

/** 一次取得特質的機會：從 options 選一個，或寫一段說法交給 AI 判斷（pitch） */
export interface PerkOffer {
  id: string
  /** 從哪裡來（升到 6 級、特殊任務「…」、在公會受訓、讀了「…」） */
  source: string
  options: string[]
  /** 可以寫說法交給 AI（只在開啟 AI 判定時）；已經試過一次時 pitched */
  pitch?: boolean
  pitched?: boolean
}

export interface ContractRef {
  /** 印記的模板 id（data/rules/slavery.json 的 contracts），自訂的印記為 custom */
  kind: string
  /** 主人的 id；主角為 pc；無主為空字串 */
  master: string
  masterName: string
  /** 目前的服從懲罰（受罰可能加重） */
  obedience: number
  since: GameTime
  /** 這枚印記的條款：刻印時存一份（模板或自訂），之後改模板不影響 */
  terms: MarkTerms
  /** 主人的家在哪座城（第一次需要時決定） */
  home?: string
  /** 舊存檔：上次待在主人的家裡的時間（還沒拿到許可、人不在家裡時，期限從這裡算；沒有時從 since 算） */
  homeAt?: GameTime
  /**
   * 主人給的許可（出門、出城共用一個期限）：期限前可以自由出入主人的家與城市，回家、回城不會重新算。
   * hours 是這次給的長度（剩下不到 1/4 時可以申請延長）；exit 表示也准出城；refused 是延長被拒的日子（當天不能再問）
   */
  permit?: { due: GameTime; hours: number; exit?: boolean; refused?: number }
  /** 嚴加看管：逃亡被找到、逾期被帶回家時加重，讓出門與出城更難；since 起每隔幾天減一點 */
  strict?: { points: number; since: GameTime }
  /** 主僕關係（bondStyle.ts）：親密度夠高時兩人選的相處方式；沒有時是名實相符。換主人時清掉 */
  style?: Exclude<BondStyle, 'strict'>
}

export type TattooPlace = 'neck' | 'left_arm' | 'right_arm' | 'chest' | 'back' | 'belly' | 'hips' | 'left_thigh' | 'right_thigh' | 'left_calf' | 'right_calf'
/** 奴隸印記、誓約印記、普通刺青 */
export type TattooKind = 'slave' | 'oath' | 'plain' | 'curse'

/** 身上的一個刺青 */
export interface Tattoo {
  kind: TattooKind
  place: TattooPlace
  /** 普通刺青與誓約印記：名稱與外觀（刺上時存一份）；奴隸印記看契約的條款 */
  name?: string
  desc?: string
  /** 從哪個圖樣刺的（tattoos.json 的 templates）；自己描述的沒有 */
  template?: string
  /** 誓約印記：屬性的加減（加總為 0） */
  attrs?: Partial<Record<'str' | 'dex' | 'int' | 'fai' | 'cha', number>>
  /** 奴隸印記：契約 */
  contract?: ContractRef
  since: GameTime
  /** 誰刺的（主人、刺青師、事件的說明） */
  by?: string
  /** 詛咒印記（淫紋）：是哪一種寄生物（parasites.json 的 id） */
  parasite?: string
  /** 詛咒印記：已經馴服（屬性只有加值、帶檢定加值；可以洗掉、換掉） */
  tamed?: boolean
  /** 已馴服的詛咒印記：檢定加值（和獨特裝備一樣，一種篩選條件） */
  unique?: { check: import('./data').CheckFilter; bonus: number }
}

/** 身上的一個寄生物（engine/parasites.ts） */
export interface ParasiteState {
  /** parasites.json 的 id */
  id: string
  /** 侵蝕度 0～100：屈服就上升，抵抗成功就下降；決定階段 */
  corruption: number
  since: GameTime
  /** 上一次依時間增長侵蝕度的日子 */
  grown?: number
  /** 苗床：留下它的怪物（enemies.json 的 id；戰敗、戰鬥中被植入時記下），事件文字的 {m} 與交給 AI 的描述用 */
  monster?: string
  /** 沉睡：淫紋被奴隸印記頂掉了（不發作、沒有被動效果、侵蝕度凍結），等著到刻印師紋回來 */
  dormant?: boolean
  /** 已經馴服：不會自動發作，可以主動觸發 */
  tamed?: boolean
  /** 不在身上的印記（被奴隸印記頂掉、或馴服後洗掉的淫紋）：刻印師可以照這份紋回來 */
  stored?: Tattoo
  /** 刻上淫紋時被蓋掉的刺青：刻印師可以紋回來 */
  covered?: Tattoo
  /** 上一次主動觸發（已馴服）的時間：每次長休之間一次 */
  triggered?: GameTime
}

/** 契約印記的條款：名稱、描述與各項數值（描述會給 AI 判定與寫正文） */
export interface MarkTerms {
  name: string
  /** 印記的外觀與感覺 */
  mark: string
  /** 刻在哪個部位 */
  place: TattooPlace
  /** 收益歸屬：主角賺到的錢歸主人的比例（0～1） */
  income_share: number
  negotiate_dc: number
  escape_dc: number
  /** 出城、旅行時向主人請求同意的檢定難度 */
  exit_dc: number
  /** 逃亡時每次休息被找到的機率（0～1） */
  recapture_chance: number
  /** 逃離時的反噬：失去最大生命值的比例 */
  escape_hp_ratio: number
  /** 對主人的檢定懲罰（初始值） */
  obedience_penalty: number
  /** 順從累積：戴著印記的每這麼多天，順從 +1（沒有時不累積；舊存檔刻的印記沒有） */
  submission_every?: number
  side_effects: string[]
  functions: string[]
  /** 魔力封印：最多能施放的法術環 */
  spell_cap?: number
}

/** 遊戲中登場的 NPC（含程式生成的）；不在隊伍時保存角色資料，再次入隊時沿用 */
export interface NpcRecord extends NpcDef {
  generated?: boolean
  /** 初始年齡（推導後固定，不因日曆推移重算） */
  baseAge?: number
  /** 當前動態年齡 */
  age?: number
  /** 開始隨遊戲天數長歲的起始日（特殊角色在結識主角並完成專屬特殊任務後才寫入） */
  ageStartDay?: number
  /** 初次與主角接觸／結識的遊戲天數 */
  metPlayerDay?: number
  /** 歡愉的惡作劇改過性別（genderSwap.ts）：原本的性別與哪一天；交給 AI 時附上說明 */
  genderSwap?: { from: string; day: number }
  /** 程式生成的文字已經請 AI 潤飾過（名單的潤飾，每個人一次） */
  flavored?: boolean
  /** 通用職業立繪池手動指定的圖片 id（未指定時由存檔種子＋角色 id 穩定隨機抽取） */
  poolPortraitId?: string
  background?: string
  /** 平常待的設施（格子種類，例如 tavern、shop、inn）；沒有時在整個聚落都找得到 */
  spot?: string
  /** 專職駐守的店面／功能建築所屬區塊 key（如 'dawnlight/smithy_in'、'soriel/pilgrim_t_in'），確保每間獨立店面各有專屬店主且大多數時間待在自己店內 */
  homeArea?: string
  /** 是否為分配駐守在功能性建築（公會／旅店／酒館／神殿／娼館／浴場／錢莊／馬廄／城門／街邊攤位等）的專職駐守人員 */
  facilityStaff?: boolean
  /** 固定駐守 NPC 顯式標記（頭頂翠綠寶石標記） */
  stationed?: boolean
  /** 駐守攤位／店面正面坐標（營業時段站在此處，下班後依日出而作日落而息離崗去酒館或回家睡覺） */
  stationAnchor?: { area: string; x: number; y: number }
  /** 因臨時委託被勸離／趕走／躲避風頭而暫時離開當前城鎮直到這一天（含）之後才回來 */
  awayUntilDay?: number
  /** 單一互斥職業 ID（npcProfessions.ts） */
  profession?: string
  /** 貴族爵位階級（knight / baron / viscount / earl / duke） */
  nobleRank?: 'knight' | 'baron' | 'viscount' | 'earl' | 'duke'
  /** 街邊駐守攤主所經營的攤位款式（決定 3D 攤位建模與專屬貨品池） */
  stallKind?: 'produce' | 'fish_dried' | 'spice_herb'
  /** NPC 拿手的生活技能與熟練度（0～300），供玩家請教學習 */
  lifeSkill?: { id: string; level: number }
  /** 被攻擊後敵對（不再接受雇用與一般互動） */
  hostile?: boolean
  /** 已經死亡（不再出現） */
  dead?: boolean
  /** 暫時待在某一格（野外與地下城遇到的人、重逢的熟人）；until 之後失效 */
  at?: { area: string; x: number; y: number; until: number }
  /** 同行的隊伍（一起遭遇） */
  group?: string
  character?: Character
  /** 目前套用的「依劇情旗標改變出沒」（stages 的索引） */
  stage?: number
  /** 名字、背景、性格、標籤目前用的是階段的身分（條件不再成立時換回預設的） */
  stagedIdentity?: boolean
  /** 不在隊伍裡的 NPC（店主）的工藝等級；隊友的在 character.crafts */
  crafts?: Partial<Record<CraftId, CraftSkill>>
  /** 不在隊上、等主角回來帶的夥伴（角色資料在 character，羈絆與契約照舊）：留在家裡時是房子的 id，寄放在酒館時是「tavern:地點 id」（見 away.ts） */
  staying?: string
  /** 開始留守或寄放的時間 */
  stayingSince?: GameTime
  /** 在主角的房子當家僕（staff.ts）：哪棟房子、職位、日薪、工錢付到第幾天、開始的時間 */
  staff?: { home: string; job: StaffJob; wage_cc: number; paidUntil: number; since: GameTime }
  /** 自己的奴隸留在家裡時分派的家務（staff.ts；不用工錢、不佔家僕上限） */
  chore?: StaffJob
  /** 家僕（或做家務的奴隸）的效果停到第幾天（家裡的事的 staff_pause：請假） */
  staffPause?: number
  /** 和主角同居（cohabit.ts）：哪棟房子、從什麼時候；bond 是這週加了幾點親密度 */
  cohabit?: {
    home: string
    since: GameTime
    /** 搬進來之前的活躍地點（搬走時回去） */
    from?: string
    /** 他睡的那張床（area 與格子） */
    bed?: { area: string; x: number; y: number }
    bond?: { week: number; n: number }
  }
  /** 住客房的親密度：第幾週、這週加了幾點（rooms.ts） */
  guestBond?: { week: number; n: number }
}

/** 等主角決定的入隊：kind join＝加入主角的隊伍（npcs 第一位是本人，其餘是一起來的小隊隊員）；follow＝主角跟著 npcs[0] 的隊伍 */
export interface PendingJoin {
  id: string
  kind: 'join' | 'follow'
  npcs: string[]
  /** join：入隊方式 */
  mode?: 'voluntary' | 'hired' | 'slave'
  /** 奴隸的印記（模板 id） */
  contract?: string
  /** 小隊：隊長的 id（入隊後記在 squad） */
  squad?: string
  /** follow：對方付給主角的錢 */
  pay_cc?: number
  /** 哪件事讓他們想加入（報告的摘要） */
  source?: string
  time: GameTime
}

/** 情報（冒險筆記）：事件點（在近郊或地下城的某一層放一個事件）或特殊任務的消息 */
export interface Intel {
  id: string
  /** point：事件點；story：特殊任務的消息；rumor：向人打聽到的傳聞（只有文字，記在情報頁） */
  kind: 'point' | 'story' | 'rumor'
  title: string
  text: string
  /** 從哪座城鎮的情報商買到、什麼時候 */
  from: string
  time: GameTime
  /** point：哪個地點、哪一層（沒有時是近郊）、什麼事件 */
  location?: string
  layer?: DungeonLayerId
  event?: 'combat' | 'chest' | 'merchant' | 'relic' | 'event'
  /** event：線索事件的模板（travel_events.json 的 scope lead）與登場角色（NPC id，甲、乙） */
  template?: string
  cast?: string[]
  /** combat：要打的怪物；chest、combat：寶物的等級 */
  group?: [string, number][]
  level?: number
  /** 有效到第幾天（之後事件點消失） */
  until?: number
  /** story：特殊任務的 id */
  story?: string
  /** 解讀情報物品得到的：物品名稱（沒有時是向情報商買的） */
  source?: string
  /** 向人打聽到的：告訴主角的人（名字） */
  npc?: string
  /** 傳聞提到的怪物（enemies 的 id，點亮圖鑑） */
  monster?: string
  status: 'active' | 'done' | 'expired'
}

/** 地區線索池裡的一則線索（leads.ts）：一個事件點，知道之後以同一個 id 記進 state.intel */
export interface Lead extends Omit<Intel, 'kind' | 'from' | 'time' | 'status' | 'source' | 'npc' | 'story' | 'monster'> {
  region: string
  /** 0 近郊，1～5 地下城的周邊到底層（情報商的價格） */
  tier: number
  /** informant：情報商賣；hidden：要打聽或解讀情報物品才知道（不知道也會在地圖上遇到） */
  visibility: 'informant' | 'hidden'
  /** 已經記進冒險筆記 */
  known?: boolean
  status: 'active' | 'done' | 'expired'
}

export type RoadLogCategory =
  | 'depart'
  | 'waypoint'
  | 'weather'
  | 'bypass'
  | 'engage'
  | 'event'
  | 'combat'
  | 'explore'
  | 'return'
  | 'arrive'

export interface RoadLogEntry {
  id: string
  seq: number
  time: GameTime
  elapsedHours: number
  category: RoadLogCategory
  badge: string
  title: string
  summary: string
  detail?: string
  reportId?: string
  result?: TimelineEntry['result']
}

export interface RoadAmbientMoment {
  time: GameTime
  text: string
}

export interface RoadState {
  from: string
  to: string
  start: GameTime
  /** 各段路的交通方式 */
  modes: string[]
  /** 已經走了幾小時 */
  hours: number
  /** 累計的花費（抵達時寫進旅行報告） */
  money: number
  /** 出發時已經付清的船資（不算在 money 裡；舊存檔沒有這個欄位，船資照舊算在 money、抵達時結算） */
  fare?: number
  /** 官道上盤纏不夠、在路邊露宿的天數（不付食宿） */
  rough?: number
  timeline: TimelineEntry[]
  /** 旅途全過程見聞與遭遇紀錄（顯示於大世界右下懸浮框，並於旅行結束後統一彙整發給 AI 撰寫正文） */
  log?: RoadLogEntry[]
  /** 未觸發正式事件時於頂部刻度鐘滾動的日常旅途片段（旅行結束後一併發給 AI 寫進正文） */
  ambientLog?: RoadAmbientMoment[]
  /** 出發時的生命值（旅行報告的前後對照） */
  hpBefore: Record<string, number>
  intent?: string
  /** 本次旅途中已經判定過是否偶遇的跨城 NPC id（避免同一人反覆彈窗） */
  checkedNpcMeetings?: string[]
  /** 當前在官道上正準備觸發的跨城 NPC 偶遇（供大世界事件卡呈現「上前攀談／揮手道別」） */
  pendingNpcMeeting?: RoadNpcMeeting
  /** 最近一次觸發右側彈窗（一般旅途事件或跨城 NPC 偶遇）的道路格索引，用於維持至少 3 格間距 */
  lastPopupCellIndex?: number
  /** 本趟旅途已觸發的一般旅途彈窗事件次數（不含強制劇情／委託事件；單趟上限 2 次） */
  roadPopupsTriggered?: number
  /** 本趟旅途已觸發的跨城 NPC 偶遇彈窗次數（單趟上限 1 次） */
  npcMeetingsTriggered?: number
}

/** 大世界路上與跨城旅行 NPC 偶遇的資訊 */
export interface RoadNpcMeeting {
  cellIndex: number
  npcId: string
  npcName: string
  title: string
  level: number
  known: boolean
  originId: string
  originName: string
  destinationId: string
  destinationName: string
  direction: 'same' | 'opposite'
  modeName: string
  meetingHook: string
}

export type QuestChainTheme = 'combat' | 'mystery' | 'diplomacy' | 'treasure'
export type QuestChainTier = 'gold' | 'silver' | 'bronze' | 'failed'

export interface StoryChainStats {
  checksTotal: number
  checksPassed: number
  checksFailed: number
  combatsWon: number
  combatsLost: number
  tier?: QuestChainTier
}

export interface DynamicStoryMeta {
  theme: QuestChainTheme
  nodeCount: number
  maxFailures: number
  sourceEvent: { title: string; summary: string; location: string; source: PendingChainOffer['source'] }
  /** AI 生成時的思維鏈；正常遊玩隱藏，僅在測試模式檢視 */
  chainOfThought?: string
  /** 僅測試存檔開啟，讓測試者檢視思維鏈；正常遊玩一律為 false/undefined */
  debugCot?: boolean
  /** 由外部 AI API 生成或本地範本試跑 */
  generatedBy: 'ai' | 'fallback'
}

export interface DynamicStoryDef extends import('./data').StoryDef {
  dynamic: DynamicStoryMeta
}

export interface PendingChainOffer {
  id: string
  source: 'road' | 'town' | 'dungeon' | 'lead' | 'custom'
  title: string
  summary: string
  location: string
  area: string
  day: number
  /** 僅測試存檔為 true：生成後在遊戲內顯示思維鏈供檢驗 */
  debugCot?: boolean
}

export interface StoryProgress {
  id: string
  status: 'active' | 'completed' | 'failed'
  started: GameTime
  ended?: GameTime
  /** 已經結束的任務點 */
  done: string[]
  /** 冒險筆記上的經過 */
  log: { time: GameTime; text: string; node?: string }[]
  /** 這個任務帶來的任務同行夥伴（任務結束時離隊） */
  guests?: string[]
  /** 動態 AI 任務鏈的檢定與戰鬥表現統計（決定三檔報酬與失敗崩盤） */
  chainStats?: StoryChainStats
}

export interface PendingDefeat {
  /** 圍上來的敵人（名字與 NPC id；怪物是怪物資料的 id） */
  foes: { name: string; npc?: string; monster?: string }[]
  /** 戰敗的地點與場景 */
  location: string
  scene: string
  /** 戰報 id（敘事停在動手前的那一份） */
  report: string
  /** 敵人的類型（combat.json 的 defeat_event.villains；怪物沒有） */
  villain?: string
  /** 玩家按「戰敗」時選了主動：主角是自願認輸的（只影響文字） */
  willing?: boolean
  /** 被圍住的是隊友（隊員 id）：主角不會遇到戰敗事件時改由隊友遇到，玩家替這位隊友選擇反應；沒有時是主角 */
  victim?: string
  /** 那場戰鬥開始的日子：戰敗事件擲魔物娘照這天（和戰敗前情一致；舊存檔沒有時看現在） */
  day?: number
}

export interface PendingMasterEvent {
  /** 事件的 id（在 pool 那個事件庫裡） */
  id: string
  /** 已經代入名字的事件描述 */
  text: string
  /** 事件庫（沒有時是主人的突發事件） */
  pool?: MasterEventPool
  /** 主角主動找主人開始的（slavery.ts 的 askMaster）：不列 ask.hide 的回應 */
  asked?: boolean
  /** 事件的主角：調教的奴隸、去娼館接客或受訓的人（沒有時是主角） */
  actor?: string
  /** 娼館受訓：這次一定學會的技能 */
  teach?: string
  /** 娼館：在哪一座城的娼館（頭牌等級用） */
  place?: string
}

export interface PendingMark {
  /** 主人原本打算刻的印記模板 */
  intended: string
  /** 刻印檢定之後可以選的印記模板（還沒擲骰時為空） */
  allowed?: string[]
  /** 可以自訂印記（大成功） */
  custom?: boolean
  /** 刻印的檢定擲過了 */
  rolled?: boolean
  /** AI 依行為提議的印記描述 */
  suggestion?: { name?: string; mark?: string }
}

export interface Standoff {
  /** 對方（一個人或一支隊伍） */
  npcs: string[]
  area: string
  /** 被對方發現了 */
  detected: boolean
  /** 主角主動現身（應對檢定 +2） */
  revealed?: boolean
  /** 對方開的過路費 */
  demand_cc: number
  day: number
}

/** 和冒險者打贏之後被制伏的人：等主角處置（處決、放過、收為奴隸，或自己寫主動行動）；見 engine/captives.ts */
export interface Captives {
  npcs: string[]
  /** 誰先動手：party = 主角這邊（偷襲）、npc = 對方（敵對冒險者攔路） */
  aggressor: 'party' | 'npc'
  /** 在哪個地點、哪一區被制伏（後果依這裡算：有衛兵的聚落才加警戒） */
  location: string
  area: string
  day: number
  /** 主角偷襲時沒有人看到：處置不加警戒（聲望照扣） */
  unseen?: boolean
}

export interface Roster {
  /** 名單上的 NPC id（不含店主、公會職員等職員） */
  members: string[]
  /** 建立的日期 */
  day: number
  /** 舊存檔：整份名單潤飾過（讀檔時改記在每個人的 flavored） */
  flavored?: boolean
  /** 上次檢查名單變動的日期 */
  updated?: number
}

export interface TavernCandidate {
  npc: string
  asking_cc: number
  /** 今天拒絕了 */
  declined?: boolean
  /** 部分成功時對方的還價 */
  counter_cc?: number
}

export interface SlaveListing {
  npc: string
  price_cc: number
  contract: string
  haggled?: boolean
}

/** 黑市的珍品：獨特裝備（物品名稱）與今天的價格 */
export interface CurioListing {
  item: string
  price_cc: number
  haggled?: boolean
}

export interface PartyOffer {
  id: string
  leader: string
  members: string[]
  pay_cc: number
  location: string
  day: number
}

export interface RelationSuggestion {
  id: string
  npc: string
  text: string
  report?: string
}

/**
 * clear_dungeon：到冒險區域獲勝 goal 次（E 級以上）。
 * pest、hunt、search、gather、patrol、delivery：F 級城內／近郊委託的範本（pest、hunt 是戰鬥；search、gather、patrol 是檢定；delivery 花時間即可）。
 * 材料委託（交付 goal 份，最多 max 份，報酬依交付的份數）：
 * - gather_wild：近郊採集點的材料（F 級）；gather_dungeon：地下城周邊採集點的材料（E 級）
 * - drop_wild：近郊怪物掉落的材料（F～E 級）；drop_dungeon：地下城怪物掉落的材料（F～A 級，依怪物等級）
 * drop_boss：地下城層主掉落的打造材料（第 4 級以上，F～S 級，依層主等級）。
 * boss_hunt：討伐地下城的層主 goal 次，最多 max 次（F～S 級，依層主等級；底層的 13 級層主是 S）。
 */
export type QuestKind =
  | 'clear_dungeon' | 'pest' | 'hunt' | 'search' | 'gather' | 'patrol' | 'delivery'
  | 'gather_wild' | 'gather_dungeon' | 'drop_wild' | 'drop_dungeon' | 'drop_boss' | 'boss_hunt'

export interface Quest {
  id: string
  title: string
  rank: GuildRank
  kind: QuestKind
  area: 'town' | 'outskirts' | 'dungeon'
  /** 城內／近郊委託的範本 id（data/rules/town_quests.json） */
  template?: string
  /** 以地標為標的的城內委託：哪個地標（執行地點） */
  landmark?: string
  /** 發布委託的城鎮，也是交付地點 */
  giver: string
  /** 執行地點；城內／近郊委託就是發布的城鎮 */
  target: string
  /** 需要完成的次數 */
  goal: number
  progress: number
  reward_cc: number
  /** 材料委託：要交的材料；討伐、掉落委託：目標怪物（enemies 的 id）與牠出現的那一層 */
  item?: string
  monster?: string
  layer?: DungeonLayerId
  /** 可以過量交付：最多交付（或討伐）的數量；報酬依實際數量比例增加 */
  max?: number
  /** 交付時實際交了多少（完成後記錄） */
  delivered?: number
  status: 'available' | 'accepted' | 'ready' | 'completed'
  /** 期限（接下時決定）：過了還沒完成目標就逾期失敗；目標達成（ready）之後不會逾期 */
  deadline?: GameTime
  /** 委託獎勵分類（決定 3D 公告欄紙色與交付額外加成；舊存檔缺省時自動推導） */
  rewardCategory?: 'realm_reputation' | 'guild_merit' | 'bounty_gold' | 'supply_craft' | 'special_curio'
  /** 任務旗標（談判、事件與月報紅榜的結果），例如 lead：委託檢定 +5 */
  flags?: { newspaperIssue?: number; pinnedUntilDay?: number; [key: string]: unknown }
}

export interface InventoryItem {
  name: string
  qty: number
  quality?: string
  /** 臨時委託動態生成的專屬任務信物 id（不可售賣刷錢，委託結束自動回收） */
  questCommissionId?: string
}

export type CommissionCategory =
  | 'buy'
  | 'gather'
  | 'craft'
  | 'mediate'
  | 'persuade'
  | 'steal'
  | 'intimidate'
  | 'investigate'
  | 'assassinate'
  | 'custom'

export type CommissionRisk = 'trivial' | 'normal' | 'shady' | 'deadly'

export type CommissionStatus =
  | 'offered'    // 剛刷新，尚未接取（若為 hidden 尚未套出真相）
  | 'revealed'   // 隱秘委託已過檢定套出真意，等待玩家決定接取／拒絕／舉報
  | 'accepted'   // 已接取進行中
  | 'ready'      // 已備齊條件／目標已解決，可回去找委託人交差
  | 'completed'  // 已圓滿完成並領賞
  | 'failed'     // 失敗／過期／放棄
  | 'betrayed'   // 反手出賣或舉報委託人

/** 城鎮活人 NPC 的「臨時委託」（長休刷新、白感嘆號氣泡、支援直白與隱秘套話，自由沙盒解題） */
export interface TemporaryCommission {
  id: string
  /** 所屬城市 location id（郊外長休也歸屬本城） */
  location: string
  /** 委託人 NPC id（固定 / 特殊 / 流動皆可） */
  giverId: string
  giverName: string
  createdDay: number
  expireDay: number
  category: CommissionCategory
  risk: CommissionRisk
  status: CommissionStatus
  /** direct: 點開直接提請託；hidden: 初見欲言又止，需主動詢問並過檢定才吐露真意 */
  visibility: 'direct' | 'hidden'
  revealCheck?: {
    attr: AttrId
    dc: number
    /** 初見時觀察到的眼神／微動作線索 */
    tell: string
    /** 還沒套出話前 NPC 拿來搪塞的藉口 */
    surfaceLine: string
    attempts: number
    dcBonus?: number
  }
  mood: string
  title: string
  /** 大致任務要求（最初的委託起點，只定方向，一切皆有可能） */
  brief: string
  /** 當前明確目標／下一步指引（隨劇情與對方提出的新條件即時更新，在冒險筆記置頂顯示） */
  currentObjective?: string
  /** 委託人說出口的具體請託台詞 */
  pitch: string
  /** 可選關聯目標 NPC（必須為本城真實存在且非特殊不可殺角色若為 assassinate） */
  targetNpcId?: string
  targetNpcName?: string
  /** 可選關聯物品與數量 */
  targetItem?: string
  targetQty?: number
  /** 委託專屬信物名（由 AI 透過 quest_item 動態創建，不可賣店） */
  questItemName?: string
  /** 引擎鎖定的獎勵預算上限（防止 AI 通脹刷錢） */
  rewardBudget: {
    moneyMax: number
    xpMax: number
    affinityMax: number
  }
  /** 玩家自由推進過程中累積的子進度紀要 */
  progressNotes: string[]
  /** 結局摘要 */
  resolution?: string
  /** 是否已完成 AI 潤飾出題 */
  aiGenerated?: boolean
  /** 來源：城鎮長休刷新（city）或《白鸛月報》整月特約（newspaper） */
  source?: 'city' | 'newspaper'
  /** 《白鸛月報》隱語分類廣告暗號（讀報後自動解鎖，套話減免 DC） */
  codePhrase?: string
}

/** 玩家買下的房子（見 engine/homes.ts） */
export interface Home {
  id: string
  name: string
  location: string
  district: HomeDistrict
  /** 空地：城鎮區塊、格子，以及門口的街道 */
  lot: { area: string; x: number; y: number; street: { x: number; y: number } }
  bought: GameTime
  price_cc: number
  /** 各層地圖的 key，從下到上（地下室、一樓、二樓……） */
  floors: string[]
  /** 各層的地圖（不放在 state.areas：那裡每次旅行都會清空） */
  areas: Record<string, Area>
  /** 主人的家（主角是奴隸時，不在 state.homes，由 masterHome.ts 即時產生）：主人的 id；不能擺家具、留守、改名 */
  master?: string
  /** 主人的家裡的人（伴侶、子女、僕人、奴隸）的 NPC id */
  household?: string[]
  /** 房間用途（rooms.ts）：key 是「樓層 key:房間裡最左上角那一格的索引」 */
  rooms?: Record<string, RoomUse>
  /** 擴建中（homeExpand.ts）：哪一種、到第幾天完工、新蓋的那一層（施工期間樓梯走不過去） */
  construction?: { kind: 'floor' | 'basement' | 'yard'; until: number; area?: string; rows?: number }
  /** 主角不在時家裡發生的事（家僕辭職、園丁收成、管家付工錢……）：回家時在房屋區塊列出來，看過後寫進日誌（tag 是日誌的標籤） */
  staffNotes?: { text: string; tag: string; day: number }[]
}

/** 一種工藝的等級與累積的經驗 */
export interface CraftSkill {
  level: number
  xp: number
}

/** 冒險者公會的階級與功績（只有主角；隊友的階級依等級換算） */
export interface GuildState {
  rank: GuildRank
  /** 累積的功績點（晉升後不歸零） */
  merit: number
  /** 已發出的晉升考核委託 id */
  exam?: string
}

/** 戰敗時這趟探索撿到的東西：保留、失去一半、全部失去 */
export type DefeatLoot = 'keep' | 'half' | 'all'
/** 難度（存檔規則）：怪物的生命與輸出的係數，見 combat.json 的 difficulty；custom 是玩家自己填的（GameOptions.customDifficulty） */
export type Difficulty = 'story' | 'easy' | 'normal' | 'hard' | 'epic' | 'custom'

/** 一組難度係數：怪物的最大生命、造成的傷害 */
export interface DifficultyCoefs {
  hp: number
  damage: number
  lust: number
}

/** 自訂難度：頭目一組，小怪依最淺出現的區域各一組（gameRules.ts 的 MINION_TIERS） */
export interface CustomDifficulty extends DifficultyCoefs {
  minions: Record<'wild' | 'outskirts' | 'shallow' | 'deep', DifficultyCoefs>
}

/** 這個存檔的規則（開新遊戲時選，之後可以在設定裡改） */
export interface GameOptions {
  defeatLoot: DefeatLoot
  /** 難度：怪物的生命與輸出的係數（沒有時是普通，見 gameRules.ts 的 DIFFICULTY_DEFS） */
  difficulty?: Difficulty
  /** 自訂難度的係數（difficulty 是 custom 時才用；沒有時和普通一樣） */
  customDifficulty?: CustomDifficulty
  /** 以下見 gameRules.ts：沒有時用預設 */
  xpMult?: number
  moneyMult?: number
  ambushMult?: number
  travelEventMult?: number
  /** 0 = 委託不限期限 */
  deadlineMult?: number
  shortRestHours?: number
  longRestHours?: number
  /** 曆法一年天數（120 天＝4 月／240 天＝8 月／360 天＝12 月，預設 120） */
  yearLengthDays?: 120 | 240 | 360
  /** 人物是否隨遊戲時間增長年齡（未填或 true＝開啟；false＝關閉，主角與所有 NPC 年齡保持不變） */
  characterAging?: boolean
  alertDecayDays?: number
  /** 賣給商店時拿到基本價的幾 %（材料照舊全價；trade.ts 的 sellRatio） */
  sellRatio?: number
  /** 收購遞減：同一間店收購同一個貿易類別，每件降幾 %（0 = 不遞減；docs/TRADE.md 3.4 節） */
  sellGlutPct?: number
  /** 每個採集點採到幾份（小數是機率） */
  gatherMult?: number
  /** 戰鬥撤退與地下城緊急撤退的 DC 加減 */
  escapeDc?: number
  /** 戰鬥全局倍率與命中加值（存檔規則，可在設定「遊戲規則」或開新遊戲中調整） */
  partyDmgMult?: number
  enemyDmgMult?: number
  eliteDmgMult?: number
  bossDmgMult?: number
  partyHitBonus?: number
  enemyHitBonus?: number
  /** 黑市每天刷新幾件珍品（獨特裝備） */
  blackMarketGear?: number
  /** 配方的耗材費倍率（engine/recipes.ts 的 recipePlan） */
  recipeCostMult?: number
  /** 主人的突發事件、寄生物的發作、地下城事件的機率倍率 */
  masterEventMult?: number
  /** 奴隸主動找主角的機率倍率（slaveEvents.ts） */
  slaveEventMult?: number
  parasiteMult?: number
  /** 受孕機率的倍率（0 = 不會受孕；docs/FAMILY.md） */
  conceptionMult?: number
  /** 孕期幾天（docs/FAMILY.md） */
  pregnancyDays?: number
  /** 怪物的苗床的機率倍率（0 = 不會變成苗床；docs/FAMILY.md 第 13 節） */
  broodMult?: number
  dungeonEventMult?: number
  /** 成人向地下城事件的比重（1～8 倍；普通的地下城事件不變） */
  adultDungeonMult?: number
  /** 察覺陷阱時可以選擇主動觸發（遇到陷阱的地下城事件） */
  trapLure?: boolean
  /** 寄生事件的比重（1～10 倍）：主角還沒有那種寄生物時，會帶來寄生物的地下城事件抽到的權重與機率乘上這個倍率（dungeonEvents.ts 的 parasiteBoost） */
  parasiteEventBoost?: number
  /** 黑市賣寄生物的引子（docs/ADULT_EVENTS.md 第 6 節）：沒寫（舊存檔）＝賣，false＝不賣 */
  parasiteLures?: boolean
  /** 娼館打工事件的機率倍率（docs/LEWD_STATS.md 第 10 節） */
  brothelEventMult?: number
  eventDc?: number
  /** 每個角色戰鬥時最多攜帶幾個技能與法術（戲法不算）；0 = 不限 */
  skillLoadout?: number
  /** 慾望戰鬥：所有慾望增加的倍率；0 = 關閉 */
  lustMult?: number
  /** 高潮傷害佔最大生命的百分比；分別設定我方、小怪與頭目 */
  climaxHpParty?: number
  climaxHpMinion?: number
  climaxHpBoss?: number
  /** 頭目慾望上限的百分比 */
  bossLustPct?: number
  /** 拘束具雙面效應的各項戰鬥增益上限 */
  bindCapStat?: number
  bindCapAp?: number
  bindCapInit?: number
  /** 慾望指標每次下跌幾點（曝露名聲每天淡掉、沒有契約時順從的回落、太久沒有親密場景時淫亂的回落；頻率不變；lewd.ts 的 lewdDaily） */
  exposureDecay?: number
  submissionDecay?: number
  lewdnessDecay?: number
  /** 多出來的經驗的用途：第一次的花費與每次的倍率（xpSinks.ts） */
  xpPerkBase?: number
  xpPerkMult?: number
  xpAttrBase?: number
  xpAttrMult?: number
  xpAbilityBase?: number
  xpAbilityMult?: number
  sensitivityDecay?: number
  /** 額外飾品欄的格數（0～8，預設 2） */
  extraSlots?: number
  /** 允許在遊戲中更換主角的身分標籤（見 engine/pcTags.ts） */
  tagChange?: boolean
  /** 大成功、大失敗只看骰面：只有骰出 20 才大成功、骰出 1 才大失敗（engine/checks.ts） */
  naturalCrit?: boolean
  /** 職業武器限制：主手只能拿職業能用的武器類型（gear.json 的 classes[].weapons；inventory.ts 的 enforceClassWeapons）。新遊戲預設打開，舊存檔沒有這一項＝關閉 */
  classWeapons?: boolean
}

/** 這一趟地下城探索（進入地下城時開始，離開時結束） */
export interface Expedition {
  location: string
  started: GameTime
  /** 到過最深的層（0 = 周邊） */
  deepest: number
  /** 這趟撿到、還沒帶出地下城的物品與錢（戰敗時依規則失去） */
  loot: InventoryItem[]
  money_cc: number
  /** 主題地下城的園區：從入口廣場的哪一格進來、進來前的特殊地圖紀錄（回廣場時還原） */
  park?: { area: string; x: number; y: number; special?: GameState['special'] }
  /** 園區的魅氣：每個人跨戰鬥保留的慾望（慾望上限的比例） */
  lust?: Record<string, number>
}

/** 正在燒的光源：物品名稱與還能照亮幾格 */
export interface LightState {
  item: string
  left: number
}

/** 封存的日誌：完整的報告（隊伍快照、經過、變化）拿掉，只留看得懂發生什麼事的部分 */
export interface LogArchiveEntry {
  id: string
  kind: Report['kind']
  time: GameTime
  /** 地點與場景 */
  scene: string
  summary: string
  /** AI 寫的經過（有寫過時） */
  story?: string
  /** 這則日誌用掉的 token（輸入＋輸出；用量本身合計在封存的用量裡） */
  tokens?: number
}

/** 收藏的冒險日誌所附帶的生成插圖快照（存在 IndexedDB `種子:@fav:日誌id#n`） */
export interface FavoriteLogImage {
  /** IndexedDB key 後綴（接在 `${seed}:` 後面，例如 `@fav:r-123#0`） */
  key: string
  /** 收藏當下的段落索引（用於行內定位顯示） */
  after?: number
  /** 收藏當下的段落開頭錨點文字 */
  anchor?: string
}

/** 玩家在冒險日誌中收藏的 AI 正文與當下圖片快照（存在 GameState.favoriteLogs） */
export interface FavoriteLogEntry {
  id: string
  kind: Report['kind']
  time: GameTime
  /** 地點與場景 */
  scene: string
  /** 日誌簡述 */
  summary: string
  /** 收藏當時的 AI 正文全文 */
  story: string
  /** 收藏當時的生成插圖快照（存在 IndexedDB `@fav:` 命名空間，跟隨匯出／匯入） */
  images?: FavoriteLogImage[]
  /** 收藏當時的內建劇情 CG */
  cg?: Report['cg']
  /** 收藏的真實時間戳（毫秒） */
  savedAt: number
}

export interface GameState {
  dungeonStory?: import('./dungeonStory').DungeonStory
  /** 玩家於本次進入地下城時主動選擇了 3D 越肩實景探索模式（記錄當前 locationId，讀檔不強制拉回故事書） */
  dungeonExploreChoice?: string | null
  /** 玩家於本次進入地下城時已在入口雙模式門扉確認開啟故事模式 */
  dungeonModeConfirmed?: boolean
  storyClears?: Record<string,number>
  storyMemory?: Record<string,string>
  version: 1
  /** 存檔格式的版本（見 state.ts 的 SAVE_SCHEMA；舊存檔沒有，視為 1） */
  schema?: number
  seed: number
  rngState: number
  time: Required<GameTime>
  location: string
  money_cc: number
  party: Character[]
  inventory: InventoryItem[]
  quests: Quest[]
  /** 城鎮活人 NPC 的臨時委託（長休刷新，可包含未接取／套話中／進行中／歷史結案） */
  commissions?: TemporaryCommission[]
  /** 各城市最近一次長休刷新臨時委託的遊戲日（locationId -> day） */
  commissionRefreshDay?: Record<string, number>
  /** 已招募或已離隊的 NPC id */
  recruited: string[]
  reputation: Record<string, number>
  flags: Record<string, unknown>
  reports: Report[]
  /** 封存的舊日誌：只留簡述與 AI 寫的經過（見 docs/SAVES.md 第 6 節） */
  logArchive?: LogArchiveEntry[]
  /** 玩家在冒險日誌中收藏的 AI 正文快照（跟隨存檔保存，即使日後封存或重寫仍保留） */
  favoriteLogs?: FavoriteLogEntry[]
  nextReportNo: number
  /** 進行中的戰鬥 */
  combat?: CombatState
  /** 嘴炮系統（爐火舌戰）永久話術收藏冊、出戰牌組預設與冷卻記錄 */
  debate?: import('./debate').DebateProfile
  /** 在格子地圖上的位置 */
  position?: Position
  /** NPC 物理位置的唯一持久來源；舊存檔可沒有。 */
  npcMovement?: Record<string, import('./npcMovement').NpcMovementState>
  /** 跨城旅途中的固定 NPC 狀態；與城內 npcMovement 互斥，舊存檔可沒有。 */
  npcJourneys?: Record<string, import('./npcJourney').NpcJourney>
  /** 最近走過的地方（區域與設施，換了地方才記；交給 AI 銜接正文用，只留最近幾筆） */
  trail?: { time: GameTime; location: string; spot: string }[]
  /** 隨機生成的區域（近郊、冒險區域各層） */
  areas?: Record<string, Area>
  /** 走過的野外已經揭開的格子（區域 key → 格子 index）：近郊固定地圖離開後也不會忘記路 */
  explored?: Record<string, number[]>
  /** 去過的城鎮（進過城門的地點 id；冒險筆記「可以接」用，engine/storyBoard.ts） */
  visitedTowns?: string[]
  /** 人際關係：角色 id → 條目 */
  relationships?: Record<string, Relationship>
  /** 共同記憶 */
  memories?: Memory[]
  /** 共同記憶的規則版本（見 social.ts 的 MEMORY_RULES_VERSION；舊存檔沒有） */
  memoryRules?: number
  /** 主角在冒險者公會的階級與功績 */
  guild?: GuildState
  /** 這個存檔的規則 */
  options?: GameOptions
  /** 慾望指標的曝露名聲：角色 id → 地區 → 0～100（只有主角與夥伴） */
  exposure?: Record<string, Record<string, number>>
  /** 曝露名聲依身分標籤加減時的零頭（角色 id → 還沒算進去的部分） */
  exposureCarry?: Record<string, number>
  /** 性經歷（成人向，docs/LEWD_STATS.md 第 29 節）：角色 id（主角是 pc）→ 記錄；沒有時依角色擲出初始值（sexRecord.ts 的 sexRecordOf） */
  sexRecords?: Record<string, SexRecord>
  /** 已經請 AI 記下性經歷的日誌（報告 id，最近 50 則）：同一則不重複記 */
  sexLogged?: string[]
  /** 這幾則日誌（sexLogged 裡的）各自加了誰多少（sexRecord.ts 的 SexLedgerEntry）：重新記錄時照這個扣回來再重記 */
  sexLedger?: Record<string, SexLedgerEntry[]>
  /** 拍賣會今天的拍品（auction.ts；每天、每個地方重新抽） */
  auction?: { day: number; location: string; lots: { name: string; start: number; rival: number; won?: number; lost?: boolean }[] }
  /** 淫鬥場的連勝：城（地點 id）→ 擂臺 → 目前的連勝與最好的紀錄（docs/LEWD_STATS.md 第 21 節） */
  arena?: Record<string, Record<string, { streak: number; best: number }>>
  /** 圖紙（底材 id，全隊共用、不會用掉；docs/CRAFTING.md 2.2 節） */
  blueprints?: string[]
  /** 收購遞減（docs/TRADE.md 3.4 節）：商店 key → 貿易類別 → 最近收了幾件（n）、記錄的那天（day）；每天回復 market.json 的 sell_glut.recover_per_day 件 */
  sales?: Record<string, Record<string, { n: number; day: number }>>
  /** 頭牌等級的累積：角色 id → 城（地點 id）→ 次數（docs/LEWD_STATS.md 第 10 節） */
  brothelRank?: Record<string, Record<string, number>>
  /** 自由的夥伴答應去娼館接客的那一天：角色 id → 第幾天 */
  workConsent?: Record<string, number>
  /** 進行中的地下城探索 */
  expedition?: Expedition
  /** 正在燒的光源 */
  light?: LightState
  /** 緊急撤退被追上的戰鬥：獲勝後撤出地下城 */
  retreating?: boolean
  /** 買下的房子：id → 房子 */
  homes?: Record<string, Home>
  /**
   * 主人的家（主角有主人時）：主人是誰、在哪座城、家裡的人。房子是那座城固定地圖上的民宅（manor），
   * 地圖依聚落規模固定生成，不存進存檔（見 engine/masterHome.ts）。
   */
  masterHome?: {
    master: string
    location: string
    household: string[]
    /** 房子的規格：決定主人的家時記下（舊存檔沿用舊的房子的規格），之後主人的標籤變了也不換格局 */
    district?: HomeDistrict
  }
  /** 登場過的 NPC（含生成的） */
  npcs?: Record<string, NpcRecord>
  /** 各地點的 NPC 名單（第一次進入時建立，見 engine/population.ts） */
  rosters?: Record<string, Roster>
  /** 各城鎮酒館今天的候選人 */
  taverns?: Record<string, { day: number; candidates: TavernCandidate[]; flavored?: boolean }>
  /** 奴隸市場今天的商品；鍵為 城鎮/public 或 城鎮/black */
  markets?: Record<string, { day: number; stock: SlaveListing[] }>
  /** 黑市每天刷新的珍品（地點 → 當天的貨） */
  curios?: Record<string, { day: number; stock: CurioListing[] }>
  /** 其他隊伍的入隊邀請 */
  partyOffers?: PartyOffer[]
  /** 事件或 AI 讓人入隊時隊伍滿了：等主角騰出位子或放棄（見 away.ts） */
  pendingJoins?: PendingJoin[]
  /** 主角打算離開目前所在的別人隊伍：下次休息時進行 */
  pendingLeave?: { mode: 'sneak' | 'formal' }
  /** 已擲骰、等待判定的主動行動 */
  pendingAction?: ActionPending
  /** 剛成為奴隸、等待刻印的檢定與選擇（見 engine/slavery.ts） */
  pendingMark?: PendingMark
  /** 主人的突發事件，等待主角回應（三選一或自己輸入） */
  pendingMasterEvent?: PendingMasterEvent
  /** 成人向的戰敗事件：等待玩家回應（回應後才回到入口或城門） */
  pendingDefeat?: PendingDefeat
  /** 特殊任務的進度（story.ts） */
  stories?: Record<string, StoryProgress>
  /** 這個存檔動態生成的 AI 任務鏈（存檔隔離，不污染全域世界模板） */
  dynamicStories?: Record<string, DynamicStoryDef>
  /** 隨機事件後等待玩家確認要不要延伸成任務鏈（questChain.ts） */
  pendingChainOffer?: PendingChainOffer
  /** 上一次提出或關閉動態任務鏈邀請時的遊戲絕對小時數（用於冷卻節流，避免連環彈窗） */
  lastChainOfferHours?: number
  /** 冒險筆記收藏的特殊任務（id，照收藏的順序；完成、失敗、放棄之後照樣留著，只是不列在收藏頁） */
  pinnedStories?: string[]
  /** 玩家主動追蹤中的委託、特殊任務或《白鸛月報》實景新聞（顯示於頂部桌屏與 HUD；完成／放棄後自動切換或清空） */
  trackedTask?: { kind: 'quest' | 'story' | 'news'; id: string }
  /** 旅途中（road.ts）：走在單行道的臨時地圖上，抵達時才產生旅行報告 */
  road?: RoadState
  /** 旅途上等待回應的事件（選擇、高階事件） */
  roadEvent?: { x: number; template: string }
  /** 城鎮裡等待回應的事件（townEvents.ts）；家裡的事（homeEvents.ts）也放這裡，staff 是挑到的家僕 */
  townEvent?: { template: string; staff?: string }
  /** 城鎮事件的紀錄：上一次的時間（絕對小時）、每個事件上次出現的日子、最近的種類 */
  townEvents?: { last?: number; seen: Record<string, number>; recent: string[] }
  /** 家裡的事的紀錄（homeEvents.ts）：上一次的時間、每個事件上次出現的日子、最近的分類 */
  homeEvents?: { last?: number; seen: Record<string, number>; recent: string[] }
  /** 地下城與近郊等待回應的事件（dungeonEvents.ts）：模板與觸發點 */
  dungeonEvent?: { template: string; trigger: string; /** 用引子引來的：文字照模板的 lure */ lure?: boolean }
  /** 走到線索事件的格子、等主角回應（leadEvents.ts）：哪一則線索、在哪一格 */
  leadEvent?: { lead: string; area: string; x: number; y: number }
  /** 各地區的線索池（leads.ts）：哪一天擲的、有哪些線索 */
  leadPools?: Record<string, { day: number; leads: Lead[] }>
  /** 察覺了陷阱、等主角決定要不要主動觸發（存檔規則 trapLure；dungeonEvents.ts 的 offerTrapLure） */
  trapLure?: { area: string }
  /** 地下城事件的紀錄：上一次的時間（絕對小時）、每個事件上次出現的日子 */
  dungeonEvents?: { last?: number; seen: Record<string, number> }
  /** 懷孕（成人向，docs/FAMILY.md）：角色 id（主角是 pc）→ 記錄 */
  pregnancies?: Record<string, PregnancyState>
  /** 產後虛弱：角色 id → 到哪一天為止（含） */
  postpartum?: Record<string, number>
  /** 泌乳（成人向，docs/FAMILY.md 第 10 節）：角色 id（主角是 pc）→ 來源；裝備、刺青的來源不存（看身上） */
  lactation?: Record<string, LactationSource[]>
  /** 上一次擠奶的日子（角色 id，主角是 pc；一天一次，lactation.ts 的 milk） */
  milked?: Record<string, number>
  /** 嬰兒（不是 NPC，不進 NPC 登錄；docs/FAMILY.md 第 7 節） */
  children?: ChildRecord[]
  /** 等待回應的懷孕察覺事件（pregnancyEvents.ts）：family.json 的事件與懷孕的人 */
  pregnancyEvent?: { template: string; mother: string; /** 苗床的事件：哪一個苗床 */ parasite?: string }
  /** 察覺事件的紀錄：上一次的時間（絕對小時）、最近出現過的事件 */
  pregnancyEvents?: { last?: number; recent?: string[] }
  /** 懷孕的通知（察覺、陣痛、自動生下的嬰兒）：事件視窗按「知道了」寫成一筆日誌 */
  familyNotices?: string[]
  /** 等待回應的生產（主角或隊上的夥伴）：母親的 id 與是不是在野外生 */
  pendingBirth?: { mother: string; wild?: boolean }
  /** 剛剛生產完畢、已確定性別，等待玩家看過性別後親手取名並決定安置／帶在身邊 */
  pendingChildNaming?: PendingChildNaming
  /** 已締結的婚姻紀錄 */
  marriages?: MarriageRecord[]
  /** 等待回應的苗床產下（brood.ts）：長到支配的苗床 */
  pendingBroodBirth?: { parasite: string }
  /** 主角產下過幾次胎生的苗床（稱號「魔物的苗床」） */
  broodBirths?: number
  /** 寄生物等待回應的發作事件（parasiteEvents.ts）：模板與寄生物 */
  parasiteEvent?: { template: string; parasite: string }
  /** 寄生物發作的紀錄：上一次的時間（絕對小時）、最近發作過的事件（避免連續重複） */
  /** 寄生物的發作：上次發作的時間、最近發作的幾件；seen 是每一件上次發作的時間（小時，同一件至少隔 repeat_hours） */
  parasiteEvents?: { last?: number; recent?: string[]; seen?: Record<string, number> }
  /** 在臨時地圖裡：離開時回到的位置 */
  side?: {
    area: string
    back: { area: string; x: number; y: number }
    /** 特殊任務帶進來的臨時地圖：離開就放棄這個任務 */
    story?: string
    /** 大世界官道偶遇帶進局部地圖的跨城旅行 NPC（離開局部地圖即自動恢復其原本旅程） */
    roadNpc?: { id: string; x: number; y: number; activity: string }
  }
  /** 在特殊地圖裡：從外面進來前的位置與地點（從出口離開時回到那裡），走過的需要刷新的地圖 */
  special?: {
    back?: { area: string; x: number; y: number }; location: string; visited: string[]
    /** 從特殊地圖裡的地標走進它的內部（例如地下街裡的俱樂部）：從內部的出口離開時回到這些格子（後進先出） */
    inner?: { area: string; x: number; y: number }[]
  }
  /** 冒險筆記的情報 */
  intel?: Intel[]
  /** 怪物圖鑑：怪物 id → 聽說、遭遇、擊敗（bestiary.ts） */
  bestiary?: Record<string, BestiaryEntry>
  /** NPC 自己的日子：上次擲骰的日子、近況、玩家關注的人（npcLife.ts） */
  npcLife?: NpcLifeState
  /** 事件結果要求的移動（進入臨時地圖、改去別的地點），在報告提交之後執行 */
  pendingMove?: { side_map?: string; special_map?: string; travel_to?: string; outskirts_to?: string; /** 特殊任務的結果帶進臨時地圖 */ story?: string }
  /** 特殊任務按了「稍候」的任務點：任務點 → 當時的地方（離開那裡之後再來會再觸發） */
  storyWaits?: Record<string, string>
  /** 身為奴隸時，今天主人已經同意出城的地點 → 日期；被拒絕的地點 → 日期 */
  masterPass?: Record<string, number>
  masterRefuse?: Record<string, number>
  /** 在主人的家裡：主人今天同意出門／拒絕的日子 */
  masterHousePass?: number
  masterHouseRefuse?: number
  /** 上一次主人突發事件的時間（小時數，避免太頻繁） */
  lastMasterEvent?: number
  /** 主角最近一次主動找主人的日子（每天一次；slavery.ts 的 askMaster） */
  masterAskDay?: number
  /** 上一次奴隸主動找主角的時間（小時數；slaveEvents.ts） */
  lastSlaveEvent?: number
  /** 隨機事件最近一次發生的日子（「事件庫:事件 id」→ 第幾天；eventRecent.ts，避免一直重複） */
  eventSeen?: Record<string, number>
  /** 和敵對冒險者的對峙（見 engine/encounters.ts） */
  standoff?: Standoff
  /** 打贏冒險者後被制伏、等主角處置的人（見 engine/captives.ts） */
  captives?: Captives
  /** 新職業（武夫、仙術師）的一次性調整：炎華之地已經生成的冒險者要不要改一批（classRebalance.ts） */
  classRebalance?: import('./classRebalance').ClassRebalanceState
  /** 今天已經避開或談妥的敵對 NPC：id → 日期 */
  avoided?: Record<string, number>
  /** 各地點的衛兵警戒：等級與最後一次犯案的日期 */
  alerts?: Record<string, { level: number; day: number }>
  /** 被通緝的勢力 */
  wanted?: Record<string, { day: number }>
  /** 今天通過城門盤查的地點 → 日期 */
  gatePass?: Record<string, number>
  /** 今天被城門擋下的地點 → 日期 */
  gateBlock?: Record<string, number>
  /** 今天說服了王城衛兵的地點 → 日期 */
  palacePass?: Record<string, number>
  /** 今天說服王城衛兵失敗的地點 → 日期 */
  palaceBlock?: Record<string, number>
  /** 上次長休結束的時間 */
  lastLongRest?: GameTime
  /** 本局所選的故事起源／模式（rookie_adventurer / deprived / arcane_student / sandbox） */
  origin?: import('./storyOrigins').StoryOriginId
  /** 待播放的劇情過場動畫（播放完或跳過後清除） */
  pendingCutscene?:
    | 'deprived_cart'
    | 'deprived_assembly'
    | 'deprived_barracks_visit'
    | 'deprived_dragon_strike'
    | 'deprived_grab_weapon'
    | 'deprived_dungeon_torch'
    | 'deprived_leia_defeat'
    | 'deprived_cave_boss_intro'
    | 'deprived_cave_exit_farewell'
    | null
  /** AI 提議的人際關係文字更新，等待玩家確認 */
  suggestions?: RelationSuggestion[]
  /** 各商店今天的交易清單；鍵為 城鎮/商店類型 */
  shops?: Record<string, ShopState>
  /** 城鎮的特色地標：上次參訪、探索是第幾天（見 landmarks.ts） */
  landmarks?: Record<string, { visited?: number; explored?: number; scene?: number; scenes?: Record<string, number> }>
  /** AI 自創的物品（可以再賣回商店） */
  customItems?: Record<string, { category: string; price_cc: number; desc?: string; gear?: GearSpec }>
  /** 這個存檔用的世界（自訂內容的一套，見 stores/content.ts）；開新遊戲時決定，之後不能換 */
  world?: { id: string; name: string }
  /** 這個存檔自創的物品（自創配方，見 invention.ts）：完整的物品定義，配方在 recipe */
  inventions?: Record<string, ItemDef>
  /** AI 自由烹飪產生的料理長休狀態定義（cook_cond_*，讀檔時自動掛載至 companionRules.conditions） */
  cookedConditions?: Record<string, import('./data').ConditionDef>
  /** 玩家收錄的自由烹飪私房食譜（烹飪 Lv.200「私房收錄」使用） */
  privateCookingRecipes?: {
    id: string
    name: string
    mains: { name: string; qty: number }[]
    seasonings: { name: string; qty: number }[]
    method?: string
    desc?: string
    sampleConditionId?: string
  }[]
  /** 進行中與結束的談判 */
  negotiations?: Negotiation[]
  /** 長休記事本：記錄冒險期間發生的關鍵關係／戰鬥／探索事件，於下次長休時交給 AI 編排演繹 */
  campLog?: CampNoteEntry[]
  /** 長休營地備戰／後勤隊列（最多 4 人，與 4 人主力戰鬥隊合計 8 人編制；冒險者可於長休換班，普通人僅駐紮營地提供生活技能加成） */
  campReserve?: Character[]
  /** 目前是否正身處長休專屬特殊地圖（旅店客房／野外營地／安全房／私宅），離開或入睡時還原回原座標 */
  campSession?: CampSessionState | null
  /** 入隊角色自選外觀裝束（角色 ID → 裝束模式，例如 npc_anastasia: 'royal' | 'traveler'；缺省或 'auto' 為依場景自動切換） */
  charOutfits?: Record<string, string>
  /** 玩家於各國／勢力受封的貴族爵位與高階貴族引薦信（見 engine/nobility.ts） */
  nobility?: NobilityState
  /** 玩家跨國通用的「世界名聲」分數與傳奇事蹟編年史（與各國地區聲望分離，見 engine/nobility.ts） */
  worldFame?: WorldFameState
  /** 月度大事件與《白鸛月報》四版實景新聞子狀態（見 engine/worldNewsTypes.ts） */
  worldNews?: import('./worldNewsTypes').WorldNewsState
  /** 玩家已持有的各城附屬城外莊園（鍵為 cityId，見 engine/manor.ts） */
  manors?: Record<string, import('./manor').OwnedManorRecord>
}

export type PlayerNobleRankId = 'knight' | 'baron' | 'viscount' | 'earl' | 'duke'

export interface NobleEndorsement {
  npcId: string
  npcName: string
  factionId: string
  /** 引薦人有效貴族階位（1=騎士, 2=男爵, 3=子爵, 4=伯爵, 5=公爵, 6=王室／執政／大主教） */
  sponsorTier: number
  sponsorTitle: string
  day: number
  source: 'relation' | 'debate' | 'story'
}

export interface FactionNobilityRecord {
  rank: PlayerNobleRankId
  grantedDay: number
  grantedAt: string
  sponsorId?: string
  sponsorName?: string
  /** 上次領取領地俸祿／歲貢的遊戲日 */
  lastStipendDay?: number
}

export interface NobilityState {
  byFaction: Record<string, FactionNobilityRecord>
  endorsements: Record<string, NobleEndorsement>
}

export type WorldFameCategory = 'boss' | 'nobility' | 'quest' | 'debate' | 'story' | 'guild' | 'other'

export interface WorldFameDeed {
  id: string
  day: number
  location: string
  title: string
  delta: number
  category: WorldFameCategory
}

export interface WorldFameState {
  score: number
  deeds: WorldFameDeed[]
}

/** 長休記事本事件類型 */
export type CampEventKind =
  | 'confession'
  | 'trust_crisis'
  | 'hired_to_partner'
  | 'companion_conflict'
  | 'friendly_fire'
  | 'near_death_rescue'
  | 'boss_victory'
  | 'defeat_morale'
  | 'team_chemistry'
  | 'growth_milestone'
  | 'hometown_visit'
  | 'new_region'

export interface CampNoteEntry {
  id: string
  kind: CampEventKind
  /** 優先級（數字越大越先演繹：80 表白 100 > 信任危機 92 > 40 雇傭轉正 86 > 瀕死救命 76 > 首領慶功 70 > ...） */
  priority: number
  day: number
  location: string
  npcId?: string
  npcName?: string
  secondaryNpcId?: string
  secondaryNpcName?: string
  title: string
  summary: string
  /** 過期日（低優先級雜談超過 3 天自動清理；關鍵關係事件不過期） */
  expiresDay?: number
  /** 已於某次長休演出結算 */
  consumed?: boolean
  meta?: Record<string, string | number | boolean>
}

export interface CampSessionState {
  place: 'inn' | 'camp' | 'safe' | 'home' | 'slave_room' | 'barracks'
  campAreaKey: string
  returnLocation: string
  returnPosition: { area: string; x: number; y: number }
  enteredDay: number
  /** 今晚剛演完的主事件 id（避免重複播放） */
  playedEventIds: string[]
  /** 今晚長休期間已自由聊天過的隊友 id */
  talkedNpcs: string[]
  /** 今晚營地整備剩餘精力（預設 2 點，供料理／磨刀／冥想使用；擲骰與守夜獨立計次） */
  actionsLeft?: number
  /** 今晚已完成的營地活動類型（cook / sharpen / meditate / watch） */
  doneActions?: string[]
  /** 今晚在營地準備好、待黎明睡醒後正式套用到全隊的次日 Buff 狀態 id */
  pendingBuffs?: string[]
  /** 野外／安全房排班守夜的隊員 id（顯著降低夜襲機率並附帶警戒守夜 Buff） */
  watchMemberId?: string
  /** 今晚營地擲骰小賭局已玩次數（每晚最多 2 局） */
  diceGamesPlayed?: number
  /** 今晚營地小事紀錄 */
  activityLog?: string[]
  /** 本次長休營地隨機站位種子（確保每次長休 NPC 位置皆不同） */
  layoutSeed?: number
  /** 本次長休預設坐在骰子棋盤桌旁的隊友 id（點棋盤預設與其對弈，亦可切換） */
  diceHostNpcId?: string
  /** 本次長休預設在烹飪灶台旁協助的隊友 id */
  cookHelperNpcId?: string
  /** 本次長休所有營地同伴的初始隨機站位與區域分派 */
  companionPlacements?: Record<string, { x: number; y: number; zone: 'dice' | 'cook' | 'fire' | 'bed' | 'roster' | 'lounge'; activity: string }>
}

export interface Deal {
  id: string
  title: string
  desc?: string
  gives: DealCost[]
  gets: RewardEffect[]
  /** 今天還能交易幾次 */
  stock: number
  haggled?: boolean
  /** 氛圍性的交易：給 AI 的提示（見 shops.json 的 flavor） */
  flavor?: string
  /** 一般商品的定價依據（價格拆解用，trade.ts 的 buyBreakdown）：目錄價（或固定清單寫的價格）與店家加成 */
  basis?: { base: number; markup: number }
}

export interface ShopState {
  day: number
  /** 店主（NPC id） */
  keeper: string
  deals: Deal[]
  source: 'ai' | 'rules'
  /** 今天已經請 AI 生成過（不論成功與否） */
  aiTried?: boolean
  /**
   * 今天的整車交涉（每間店每天一次，trade.ts 的購物車）：結果的倍率、成功程度、玩家的出價（正數是付錢、負數是收錢），
   * 交涉時的購物車內容（內容沒變時出價才算數）；結帳之後 spent
   */
  cartBargain?: { degree: Degree; factor: number; offer?: number; cart: string; spent?: boolean }
}

export interface NegotiationOption {
  id: string
  label: string
  attr: AttrId
  dc: number
  cost_cc?: number
}

export interface Negotiation {
  id: string
  template: string
  title: string
  goal: string
  /** 談判對象（NPC id） */
  counterpart: string
  location: string
  base_dc: number
  options: NegotiationOption[]
  outcomes: Record<'critical' | 'success' | 'partial' | 'fail' | 'fumble', { text: string; effects: RewardEffect[] }>
  attempts: number
  status: 'open' | 'done'
  /** 相關的委託或商店 */
  quest?: string
  shop?: string
  result?: 'critical' | 'success' | 'partial' | 'fail' | 'fumble'
  /** 談判方式由 AI 生成 */
  ai?: boolean
}

/** NPC 實際走動／跨城／日程中產生的真實行動足跡（與近況系統連動） */
export interface NpcActivityTrace {
  day: number
  hour?: number
  /** 所在地點 id（城鎮／地下城） */
  locationId: string
  /** 可讀地點與場所名稱（例如「晨光城・冒險者公會」「晨光城近郊」） */
  placeName: string
  /** 場所類型（guild / outskirts / dungeon / tavern / shop / temple / brothel / street / home / journey / arrival / world_boss / party 等） */
  venue: string
  /** 實際做的事（直接來自日程活動或跨城／世界事件） */
  action: string
  /** 對應區域 key（可選） */
  areaKey?: string
}

/** NPC 曾經去過的地方（供沒有重大事件時結合曾訪地寫日常雜事） */
export interface NpcVisitedPlace {
  locationId: string
  placeName: string
  venue?: string
  lastDay: number
}

/** NPC 自己的日子（npcLife.ts）：一則近況 */
export interface NpcNews {
  /** 擲骰的那一天 */
  day: number
  /** 規則寫的近況（一定有） */
  text: string
  /** AI 潤飾過的近況（有時優先顯示、交給 AI） */
  story?: string
  /** 這次升到的等級、換上的裝備、休養的地方（AI 潤飾時參考） */
  level?: number
  gear?: string
  rest?: string
  /** 夥伴換下、寄回行囊的裝備 */
  returned?: string
  place?: string
  /** 近況依據的真實來源：recorded=實際行動足跡、visited=曾去過之地的雜事、schedule=依該日真實日程與居所推算 */
  source?: 'recorded' | 'visited' | 'schedule'
  /** 該段時間對應的真實行動要點（供 AI 嚴格照實潤飾） */
  facts?: string[]
  /** 成人向的私生活（npcLife.ts 的 rollLust）：自慰、一夜情、性侍奉、接客、和其他 NPC 發生關係；有的話這則近況交給「性經歷記錄」的來源潤飾 */
  adult?: { kind: 'solo' | 'stranger' | 'service' | 'client' | 'pair'; with?: string; first?: boolean }
}

export interface NpcLifeState {
  /** 上一次擲骰的日子 */
  last: number
  /** 尚未執行第一次 tickNpcLife（僅先由足跡系統建檔時標記，確保首次 tickNpcLife 行為與原先一致） */
  unseeded?: boolean
  /** 角色 id → 近況（新的在後） */
  news: Record<string, NpcNews[]>
  /** 玩家關注的人 */
  followed?: string[]
  /** 可以和其他 NPC 發生關係的人（人際關係裡打開的，預設沒有人；docs/NPC_SYSTEM.md 第 14 節） */
  pairs?: string[]
  /** 角色 id → 真實行動足跡（最近 TRACE_KEEP 條） */
  traces?: Record<string, NpcActivityTrace[]>
  /** 角色 id → 曾經去過的地方（最近 VISITED_KEEP 個） */
  visitedPlaces?: Record<string, NpcVisitedPlace[]>
}

// ---- 懷孕與嬰兒（docs/FAMILY.md） ----

export type PregnancyStage = 'hidden' | 'early' | 'mid' | 'late'

/** 一位懷孕的人（state.pregnancies 的值） */
export interface PregnancyState {
  /** 受孕的日子 */
  conceived: number
  /** 預產日（受孕當下照存檔規則算好；之後改存檔規則不影響已經懷上的） */
  due: number
  /** 父親；沒有 = 父親不明。race：受孕時父親的種族（查得到時） */
  father?: { id?: string; name: string; race?: string }
  /** 哪一則日誌受孕的 */
  report?: string
  /** 那次經歷是非自願的（性經歷的 AI 記錄的 forced） */
  forced?: boolean
  /** 這次生產的 DC 減多少（產婆的叮囑……孕期事件的選項） */
  birth_dc?: number
  /** 察覺了沒 */
  known?: boolean
  knownDay?: number
  /** 預產日到了、人不在聚落：陣痛開始的時間（絕對小時） */
  labor?: number
}

/** 角色身上的懷孕標記（檢定減值、顯示用） */
export interface PregnancyMark {
  stage?: PregnancyStage
  known?: boolean
  /** 產後虛弱 */
  postpartum?: boolean
  /** 泌乳（state.lactation 有還沒到期的來源；裝備與刺青的來源另外看身上，見 pregMarks.ts 的 lactatingNow） */
  lactating?: boolean
}

/** 泌乳的來源：懷孕後期、胎生的苗床、道具、事件（until 是到哪一天為止，含；沒有時一直有效，例如懷孕中） */
export interface LactationSource {
  kind: 'pregnancy' | 'brood' | 'item' | 'event'
  until?: number
  /** 哪一樣道具、哪一件事 */
  ref?: string
}

/** 嬰兒在哪裡：神殿的育幼院、自己的房子、或正由隊伍中某位成員懷抱隨行（攜帶者無法參戰） */
export type ChildPlace =
  | { kind: 'temple'; location: string; since: number; paidUntil: number }
  | { kind: 'home'; home: string }
  | { kind: 'carried'; carrierId: string }

export interface PendingChildNaming {
  childId: string
  motherId: string
  motherName: string
  fatherName?: string
  gender: 'male' | 'female'
  race: string
  suggestedName: string
  how: 'temple' | 'self'
  ok: boolean
  postDays: number
}

export interface MarriageRecord {
  npcId: string
  npcName: string
  day: number
  location: string
  venue: 'temple' | 'home' | 'companion'
  vow?: string
}

export interface ChildRecord {
  id: string
  name: string
  gender: string
  race: string
  /** 出生的日子 */
  born: number
  mother: { id: string; name: string }
  /** 沒有 = 父親不明 */
  father?: { id?: string; name: string }
  where: ChildPlace
}

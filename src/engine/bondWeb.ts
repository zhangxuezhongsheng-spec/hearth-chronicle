// 記憶驅動羈絆關係網（engine/bondWeb.ts）。
//
// 核心理念：
// - 角色與主角之間不再只是單一的「好感度數字」，而是由真實共同記憶驅動演化的 14 種立體關係（嚴格 5 級階梯）。
// - 關係階梯：Lv.0 路人 → Lv.1 合作夥伴 → Lv.2 朋友／夥伴 → Lv.3 摯友 → Lv.4 親人／情侶；正常情況只升不降、不允許同級互相轉換。
// - 好感度保留在底層供規則判定與 AI 參考；前台呈現「對方眼中的關係」「堅硬程度」「成因金句」「內心獨白」與「轉變軌道」。
// - 單向敵意規則：仇敵（enemy）與嫌隙（rival）無需雙方確認，重大背叛或隱性好感跌穿門檻立即生效並崩斷正面轉變。
// - 轉變鎖定軌道：正式關係向另一正面關係轉變時會鎖定方向，完成前不會被其他雜訊分叉；往戀人（lover）轉變滿格後進入儀式等待（長休夜話／當面表白定情）。
// - 記憶分層：不可磨滅記憶永久留存；淺層日常記憶在萍水相逢且久未聯繫時自然淡忘塵封，不再污染 AI 上下文。

import { findLocation, npcs as namedNpcs, type NpcDef } from './data'
import type { Memory, Relationship } from './social'
import type { GameState, GameTime, NpcRecord } from './types'

// ---- 核心型別 ----

export type BondTier = -1 | 0 | 1 | 2 | 3 | 4

export const BOND_TIER_META: Record<BondTier, { tier: BondTier; label: string; shortLabel: string; desc: string }> = {
  [-1]: { tier: -1, label: '敵對', shortLabel: '敵對', desc: '單向敵意關係：嫌隙宿怨或仇敵。' },
  0: { tier: 0, label: 'Lv.0 路人', shortLabel: '路人', desc: '初逢一面或數面之緣，尚未建立正式關係。' },
  1: { tier: 1, label: 'Lv.1 合作夥伴', shortLabel: '夥伴', desc: '因商貿、賞識、師徒或家計往來建立的合作關係。' },
  2: { tier: 2, label: 'Lv.2 朋友／夥伴', shortLabel: '朋友', desc: '彼此信任的相識好友或並肩作戰的戰友。' },
  3: { tier: 3, label: 'Lv.3 摯友', shortLabel: '摯友', desc: '可交付真心或過命相護的深厚羈絆。' },
  4: { tier: 4, label: 'Lv.4 親人／情侶', shortLabel: '至親', desc: '至親家人、心動戀人與結髮眷侶等最高親密關係。' },
}

export type BondType =
  | 'acquaintance' // 萍水相逢（Lv.0 路人）
  | 'business'     // 生意夥伴（Lv.1 合作夥伴）
  | 'patron'       // 賞識與引薦（Lv.1 合作夥伴）
  | 'mentor'       // 師徒授業（Lv.1 合作夥伴）
  | 'household'    // 家僕與後勤（Lv.1 合作夥伴）
  | 'friend'       // 相識好友（Lv.2 朋友／夥伴）
  | 'comrade'      // 並肩戰友（Lv.2 朋友／夥伴）
  | 'confidant'    // 知心摯友（Lv.3 摯友）
  | 'benefactor'   // 恩情與守護（Lv.3 摯友）
  | 'lover'        // 心動戀人（Lv.4 親人／情侶）
  | 'spouse'       // 結髮眷侶（Lv.4 親人／情侶）
  | 'kin'          // 至親家人（Lv.4 親人／情侶）
  | 'rival'        // 嫌隙宿怨（單向生效，無需確認）
  | 'enemy'        // 仇敵（單向生效，無需確認！）

export type BondMemoryTag =
  | 'meet'
  | 'trade'
  | 'combat'
  | 'heart_talk'
  | 'romance'
  | 'noble_favor'
  | 'rescue'
  | 'mentorship'
  | 'household'
  | 'betrayal'
  | 'debate'

export interface BondTransition {
  from: BondType
  to: BondType
  progress: number
  required: number
  startedDay: number
  lastAdvanceDay: number
  /** 當 to === 'lover' 且進度已滿時為 true，等待長休夜話／當面表白定情 */
  awaitingCeremony?: boolean
  catalystMemoryIds: string[]
}

export interface RelationshipBondState {
  type: BondType
  /** 堅硬程度 0~100 */
  solidity: number
  /** 過往淵源印記（轉變前曾有過的正式關係） */
  pastBonds: BondType[]
  /** 進行中的轉變軌道（開啟後鎖定方向，完成前不能分叉到其他正面關係；重大背叛直接崩斷） */
  transition?: BondTransition | null
  /** 連線上展示的簡短成因金句（4~14字，如「蛇溪洞窟生死與共」） */
  causeTag: string
  /** 對方眼中的你：內心獨白（替代前台好感度數字） */
  innerView: string
  lastDeepenedDay: number
  aiRefinedDay?: number
}

export interface BondTypeMeta {
  id: BondType
  tier: BondTier
  label: string
  shortLabel: string
  icon: string
  color: string
  glowColor: string
  lineStyle: 'dashed' | 'solid' | 'double' | 'glow' | 'jagged'
  ring: 1 | 2 | 3 // 1=內圈親密核心，2=中圈重要聯繫，3=外圈初識／敵對
  group: 'intimate' | 'comrade' | 'noble' | 'commerce' | 'hostile' | 'casual'
  desc: string
  advanceHint: string
}

export interface BondMemoryEvent {
  npcId: string
  event:
    | 'established'
    | 'transition_started'
    | 'transition_advanced'
    | 'transition_completed'
    | 'ceremony_ready'
    | 'shattered_to_hostile'
  from: BondType
  to: BondType
}

export interface BondSolidityTier {
  label: string
  level: 1 | 2 | 3 | 4 | 5
  strokeWidth: number
  desc: string
}

export interface BondGraphNode {
  id: string
  name: string
  bondType: BondType
  meta: BondTypeMeta
  solidity: number
  tier: BondSolidityTier
  ring: 1 | 2 | 3
  group: BondTypeMeta['group']
  causeTag: string
  innerView: string
  pastBonds: BondType[]
  transition: BondTransition | null
  inParty: boolean
  inReserve: boolean
  dead: boolean
  hostile: boolean
  locationId?: string
  faction?: string
  memoryCount: number
  indelibleCount: number
  lastSeenDay?: number
  relationship: Relationship
}

export interface BondGraphEdge {
  id: string
  from: 'pc'
  to: string
  bondType: BondType
  meta: BondTypeMeta
  solidity: number
  strokeWidth: number
  lineStyle: BondTypeMeta['lineStyle']
  color: string
  glowColor: string
  causeTag: string
  transition: BondTransition | null
  awaitingCeremony: boolean
}

export interface BondGraphSecondaryEdge {
  id: string
  from: string
  to: string
  fromName: string
  toName: string
  label: string
  bothKnown: boolean
}

export interface BondGraphData {
  player: { id: 'pc'; name: string }
  nodes: BondGraphNode[]
  edges: BondGraphEdge[]
  secondaryEdges: BondGraphSecondaryEdge[]
  countsByGroup: Record<BondTypeMeta['group'], number>
  countsByType: Partial<Record<BondType, number>>
  awaitingCeremonyIds: string[]
}

// ---- 元資料常數 ----

export const BOND_TYPE_META: Record<BondType, BondTypeMeta> = {
  acquaintance: {
    id: 'acquaintance',
    tier: 0,
    label: '萍水相逢',
    shortLabel: '初識',
    icon: '🌫️',
    color: '#94a3b8',
    glowColor: 'rgba(148, 163, 184, 0.25)',
    lineStyle: 'dashed',
    ring: 3,
    group: 'casual',
    desc: '僅有一面之緣或數面之交，尚未在對方心中留下深刻印記。',
    advanceHint: '透過並肩作戰、商貿往來、傾心交談或危難相助，即可確立正式羈絆。',
  },
  business: {
    id: 'business',
    tier: 1,
    label: '生意夥伴',
    shortLabel: '商夥',
    icon: '⚖️',
    color: '#eab308',
    glowColor: 'rgba(234, 179, 8, 0.38)',
    lineStyle: 'solid',
    ring: 2,
    group: 'commerce',
    desc: '以信用、貨源與酬金維繫的務實同盟，商場上彼此看重分寸。',
    advanceHint: '持續交易、議價與履約可加固商譽；若轉入談心或共赴險境，亦會萌生更深羈絆。',
  },
  friend: {
    id: 'friend',
    tier: 2,
    label: '相識好友',
    shortLabel: '好友',
    icon: '🤝',
    color: '#60d394',
    glowColor: 'rgba(96, 211, 148, 0.42)',
    lineStyle: 'solid',
    ring: 2,
    group: 'comrade',
    desc: '日常相處融洽、願意寒暄照應的朋友，尚未深到無話不談的知心摯友。',
    advanceHint: '持續傾心交談、長久陪伴與共同經歷大事，才能逐步昇華為知心摯友。',
  },
  comrade: {
    id: 'comrade',
    tier: 2,
    label: '並肩戰友',
    shortLabel: '戰友',
    icon: '⚔️',
    color: '#34d399',
    glowColor: 'rgba(52, 211, 153, 0.42)',
    lineStyle: 'solid',
    ring: 2,
    group: 'comrade',
    desc: '在刃鋒與魔物之間彼此掩護、交付後背的同行夥伴。',
    advanceHint: '共同征戰與討伐頭目可磨礪默契；長休夜話與交心能進一步昇華為摯友或戀人。',
  },
  confidant: {
    id: 'confidant',
    tier: 3,
    label: '知心摯友',
    shortLabel: '摯友',
    icon: '🕯️',
    color: '#fb923c',
    glowColor: 'rgba(251, 146, 60, 0.46)',
    lineStyle: 'solid',
    ring: 1,
    group: 'intimate',
    desc: '卸下防備、能夠暢談心事與隱秘過往的靈魂知己。',
    advanceHint: '持續陪伴、贈禮與傾訴可令情誼牢不可破；若有心動時刻，終將走向定情表白。',
  },
  lover: {
    id: 'lover',
    tier: 4,
    label: '心動戀人',
    shortLabel: '戀人',
    icon: '❤️',
    color: '#f43f5e',
    glowColor: 'rgba(244, 63, 94, 0.52)',
    lineStyle: 'glow',
    ring: 1,
    group: 'intimate',
    desc: '彼此表白心跡、互許溫柔與思念的親密戀人。',
    advanceHint: '相伴同行、夜話纏綿與同居皆能深化愛意；時機成熟時可於神殿或家中求婚成眷。',
  },
  spouse: {
    id: 'spouse',
    tier: 4,
    label: '結髮眷侶',
    shortLabel: '眷侶',
    icon: '💍',
    color: '#f5c451',
    glowColor: 'rgba(245, 196, 81, 0.58)',
    lineStyle: 'double',
    ring: 1,
    group: 'intimate',
    desc: '立下白首誓約、同舟共濟且休戚與共的人生伴侶。',
    advanceHint: '此誓不因日常瑣事而動搖，唯有無盡陪伴能令其銘刻骨血。',
  },
  kin: {
    id: 'kin',
    tier: 4,
    label: '至親家人',
    shortLabel: '親人',
    icon: '🏡',
    color: '#fbbf24',
    glowColor: 'rgba(251, 191, 36, 0.54)',
    lineStyle: 'double',
    ring: 1,
    group: 'intimate',
    desc: '血脈相連或如家人般相守、彼此視為歸宿的至親。',
    advanceHint: '家人之情深厚穩固，唯有長久的照應與守護能令其歷久彌堅。',
  },
  patron: {
    id: 'patron',
    tier: 1,
    label: '賞識與引薦',
    shortLabel: '賞識',
    icon: '👑',
    color: '#c084fc',
    glowColor: 'rgba(192, 132, 252, 0.46)',
    lineStyle: 'double',
    ring: 2,
    group: 'noble',
    desc: '獲得貴族或權貴青眼相加，願為你的名望、前程與爵位作保引薦。',
    advanceHint: '展現功績與得體舉止可鞏固青睞，亦有機會於談心往來間化作私交摯友。',
  },
  benefactor: {
    id: 'benefactor',
    tier: 3,
    label: '恩情與守護',
    shortLabel: '恩護',
    icon: '🛡️',
    color: '#38bdf8',
    glowColor: 'rgba(56, 189, 248, 0.48)',
    lineStyle: 'glow',
    ring: 1,
    group: 'comrade',
    desc: '於危難瀕死之際結下的過命恩義，銘記於心、願以身相報。',
    advanceHint: '這份救命之恩極為厚重，日後並肩歷險或長伴左右皆可能開出更深的羈絆。',
  },
  mentor: {
    id: 'mentor',
    tier: 1,
    label: '師徒授業',
    shortLabel: '師徒',
    icon: '📜',
    color: '#60a5fa',
    glowColor: 'rgba(96, 165, 250, 0.42)',
    lineStyle: 'solid',
    ring: 2,
    group: 'comrade',
    desc: '因傳道授業、請教技藝與武學切磋而連繫起來的薪火情誼。',
    advanceHint: '反覆請教與精進技藝可令師徒情分愈發醇厚。',
  },
  household: {
    id: 'household',
    tier: 1,
    label: '家僕與後勤',
    shortLabel: '家計',
    icon: '🏡',
    color: '#a3e635',
    glowColor: 'rgba(163, 230, 53, 0.38)',
    lineStyle: 'solid',
    ring: 2,
    group: 'commerce',
    desc: '打理宅邸起居、守望屋簷或駐守營地後勤的可靠幫手。',
    advanceHint: '長久共處與善待後勤會累積深厚歸屬感，常於燈火日常中轉化為摯友。',
  },
  rival: {
    id: 'rival',
    tier: -1,
    label: '嫌隙宿怨',
    shortLabel: '嫌隙',
    icon: '⚡',
    color: '#f97316',
    glowColor: 'rgba(249, 115, 22, 0.44)',
    lineStyle: 'jagged',
    ring: 3,
    group: 'hostile',
    desc: '彼此曾生齟齬、拆台或背信，對方心中已結下難以忽略的芥蒂。',
    advanceHint: '若再度冒犯將直接化作不死不休的仇敵；唯有誠心彌補或危難相救才可能冰釋。',
  },
  enemy: {
    id: 'enemy',
    tier: -1,
    label: '仇敵',
    shortLabel: '仇敵',
    icon: '🩸',
    color: '#ef4444',
    glowColor: 'rgba(239, 68, 68, 0.56)',
    lineStyle: 'jagged',
    ring: 3,
    group: 'hostile',
    desc: '單向即刻生效的敵意印記——對方已將你視作仇寇，見面絕不留情。',
    advanceHint: '血海深仇非尋常言語所能化解，須防備對方在野外與暗處的報復。',
  },
}

export function bondTierOf(type: BondType): BondTier {
  return BOND_TYPE_META[type]?.tier ?? 0
}

/** 嚴格單調關係階梯：正常互動只允許升級（或戀人 → 配偶），不允許降級或同級互相轉換 */
export function canTransitionBond(from: BondType, to: BondType): boolean {
  if (from === to) return false
  if (isHostileBond(from) || isHostileBond(to)) return false
  if (from === 'lover' && to === 'spouse') return true
  return bondTierOf(to) > bondTierOf(from)
}

export const BOND_MEMORY_TAG_META: Record<
  BondMemoryTag,
  { label: string; icon: string; targetBond: BondType | null; color: string }
> = {
  meet: { label: '初逢相識', icon: '👋', targetBond: null, color: '#94a3b8' },
  trade: { label: '商貿往來', icon: '⚖️', targetBond: 'business', color: '#eab308' },
  combat: { label: '並肩征戰', icon: '⚔️', targetBond: 'comrade', color: '#34d399' },
  heart_talk: { label: '傾心交談', icon: '🕯️', targetBond: 'friend', color: '#60d394' },
  romance: { label: '情愫定情', icon: '🌹', targetBond: 'lover', color: '#f43f5e' },
  noble_favor: { label: '權貴賞識', icon: '👑', targetBond: 'patron', color: '#c084fc' },
  rescue: { label: '危難救命', icon: '🛡️', targetBond: 'benefactor', color: '#38bdf8' },
  mentorship: { label: '授業請教', icon: '📜', targetBond: 'mentor', color: '#60a5fa' },
  household: { label: '持家後勤', icon: '🏡', targetBond: 'household', color: '#a3e635' },
  betrayal: { label: '背叛衝突', icon: '🩸', targetBond: 'enemy', color: '#ef4444' },
  debate: { label: '爐火舌戰', icon: '💬', targetBond: null, color: '#a78bfa' },
}

// ---- 堅硬程度分檔 ----

export function solidityTier(solidity: number): BondSolidityTier {
  const s = clampSolidity(solidity)
  if (s >= 85) {
    return {
      label: '銘刻骨血',
      level: 5,
      strokeWidth: 4.8,
      desc: '歷盡滄桑仍巍然不動，這段羈絆已深植靈魂，非驚天背叛絕難撼動。',
    }
  }
  if (s >= 65) {
    return {
      label: '牢不可破',
      level: 4,
      strokeWidth: 3.8,
      desc: '經歷無數考驗而錘鍊成鋼，日常磕絆幾乎無法動搖彼此信任。',
    }
  }
  if (s >= 40) {
    return {
      label: '穩固深厚',
      level: 3,
      strokeWidth: 3.0,
      desc: '已有紮實的共同記憶作底氣，在對方心中佔據明確而穩定的份量。',
    }
  }
  if (s >= 20) {
    return {
      label: '漸成氣候',
      level: 2,
      strokeWidth: 2.2,
      desc: '這段聯繫正逐步成形，仍需要更多並肩與交心來添磚加瓦。',
    }
  }
  return {
    label: '初萌薄緣',
    level: 1,
    strokeWidth: 1.5,
    desc: '剛露端倪的淺淡緣分，若久不往來，隨時可能隨風散淡。',
  }
}

// ---- 記憶分類器 ----

const HEAVY_BETRAYAL_TAGS = new Set(['背叛', '奴役', '刻印奴隸', '處決', '侵犯'])
const LIGHT_BETRAYAL_TAGS = new Set(['偷竊失敗'])
const ROMANCE_INDELIBLE_TAGS = new Set(['表白', '告白', '戀人', '婚禮', '結婚', '定情', '求婚'])
const ROMANCE_TAGS = new Set(['親密', '浪漫', '約會', '曖昧'])
const RESCUE_TAGS = new Set(['救命', '瀕死救援', '救援', '隊員倒下'])
const NOBLE_TAGS = new Set(['貴族', '爵位', '引薦', '宮廷', '王室', '冊封'])
const MENTOR_TAGS = new Set(['請教', '受訓', '師徒', '教學', '傳授'])
const HOUSEHOLD_TAGS = new Set(['家僕', '同居', '家務', '後勤', '營地'])
const DEBATE_TAGS = new Set(['舌戰', '辯論'])
const TRADE_TAGS = new Set(['交易', '商貿', '砍價', '殺價', '議價', '談判', '委託'])
const COMBAT_TAGS = new Set(['戰鬥', '討伐', '首領', '頭目', '地下城', '勝利', '戰敗', '慾望勝利'])
const HEART_TALK_TAGS = new Set(['聊天', '送禮', '談心', '夜話', '陪伴', '安撫', '長休'])
const QUEST_DONE_TAGS = new Set(['特殊任務', '任務完成', 'story_completed'])

const RE_BETRAYAL_NEGATION = /不會背叛|不会背叛|不背叛|絕不背叛|绝不背叛|沒有背叛|没有背叛|拒絕偷竊|拒绝偷窃/
const RE_HEAVY_BETRAYAL = /臨時委託反水|临时委托反水|舉報委託人|举报委托人|出賣委託人|出卖委托人|背叛並偷襲|背叛并偷袭|偷竊.*(?:發現|抓|逮)|行竊.*(?:發現|抓|逮)|竊盜被逮|當場抓住了你的手|当场抓住了你的手|強行奴役|强行奴役|收為奴隸|收为奴隶|強制刻印|强制刻印|強行刻印為奴隸|强行刻印为奴隶|強行侵犯|强行侵犯|強行佔有|强行占有|處決了被制伏|处决了被制伏|動手攻擊了|动手攻击了|打成敵對|打成敌对|徹底決裂|彻底决裂|徹底撕破臉|彻底撕破脸|構陷偷襲|构陷偷袭|不共戴天之仇|偷襲.*(?:夥伴|隊友|居民|貴族|商人|衛兵|店主)/
const RE_LIGHT_BETRAYAL = /反目成仇|徹底翻臉|彻底翻脸|激烈爭執翻臉|激烈争执翻脸|請.+搬出|请.+搬出|才入隊沒幾天就被遣散|覺得被利用|觉得被利用|撕破臉|撕破脸|欺騙被拆穿|欺骗被拆穿|逃單|逃单|拒付|偷竊失敗|偷窃失败|察覺你想偷|察觉你想偷/
const RE_ROMANCE_INDELIBLE = /婚禮|婚礼|結婚|结婚|結為配偶|结为配偶|結髮|结发|成婚|求婚|定情|表白|告白|互訴心意|互诉心意|確認戀人|确认恋人|成為戀人|成为恋人|私定終身|私定终身|白首之約|白首之约/
const RE_ROMANCE_LIGHT = /戀人|恋人|擁吻|拥吻|親吻|亲吻|吻了|纏綿|缠绵|同床共枕|傾慕|爱慕|愛慕|訴說愛意|诉说爱意|曖昧|暧昧|約會|约会|牽手|牵手|情愫|心跳加速|情話|情话/
const RE_RESCUE = /救命|救下|救出|解救|搭救|拯救|力挽狂瀾|死裡逃生|死里逃生|重傷脫險|重伤脱险|瀕死|濒死|捨身相救|舍身相救|護住|护住|擋下致命|挡下致命|從鬼門關|從死神|救了一命|相救|營救|营救|拉回一命|生死與共|生死与共/
const RE_NOBLE_INDELIBLE = /冊封|册封|授勳|授勋|爵位|引薦|引荐|舉薦|举荐|推薦信|推荐信|封地/
const RE_NOBLE_FAVOR = /貴族|贵族|權貴|权贵|賞識|赏识|王宮|王宫|宮廷|宫廷|領主|领主|男爵|子爵|伯爵|公爵|王室|皇族|宴會|宴会|舞會|舞会|城主|總督|議事廳|议事厅|貴族區|贵族区/
const RE_MENTOR_INDELIBLE = /拜師|拜师|師徒|师徒|收為弟子|收为弟子/
const RE_MENTOR = /授業|授业|請教|请教|傳授|传授|指導|指导|教導|教导|學藝|学艺|受訓|受训|特質訓練|特质训练|解惑|切磋武藝|切磋技藝|傳藝|传艺|師父|導師|导师|學習了.*技|学习了.*技/
const RE_HOUSEHOLD_INDELIBLE = /搬進|搬进|同居|聘為家僕|聘为家仆|入住.*宅|住進.*家|住进.*家/
const RE_HOUSEHOLD = /家僕|家仆|營地後勤|营地后勤|後勤|后勤|備戰營地|备战营地|管家|廚娘|園丁|女僕|僕役|打理家務|打理家务|家裡|家里|起居|安家|留守家中|照看房屋|居家|持家|下廚|料理營地|營地整備/
const RE_DEBATE = /舌戰|舌战|辯論|辩论|唇槍舌劍|唇枪舌剑|論辯|论辩|說服對決|以理服人|據理力爭|据理力争|駁倒|驳倒|話術對決/
const RE_TRADE = /買賣|买卖|交易|商貿|商贸|採購|采购|批發|批发|貨品|货品|砍價|砍价|殺價|杀价|議價|议价|讓價|让价|原價|原价|整車|整车|這一車|这一车|討價還價|讨价还价|(?:降到|漲到|涨到)\s*\d+|商舖|商铺|商店|店鋪|店铺|貨款|進貨|进货|出貨|售出|買下|买下|買了|买了|賣了|卖了|購買|购买|成交|商隊|商队|生意|訂單|订单|打造委託|拍賣|拍卖|酬金|報酬|报酬|工錢|結帳|结账|折扣|行商|談判|谈判|市集|貨物|交付委託|交付委托/
const RE_COMBAT_INDELIBLE = /首領|頭目|层主|層主|魔龍|魔龙|世界首領|魔王|巨龍|巨龙|擊潰強敵|生死一戰/
const RE_COMBAT = /戰鬥|战斗|討伐|讨伐|地下城|擊敗|击败|擊退|击退|擊殺|击杀|伏擊|伏击|激戰|激战|血戰|血战|迎戰|迎战|交戰|交战|突圍|突围|魔物|怪物|強盜|盜匪|哥布林|狼群|巨鼠|骷髏|冒險|探索|清剿|護衛|巡邏|並肩作戰|并肩作战|戰勝|战胜|獲勝|获胜|加入隊伍|加入了隊伍|入隊|並肩同行|結伴同行|同行冒險/
const RE_HEART_TALK = /談心|谈心|長談|长谈|交談|交谈|聊得|投機|投机|知己|聊天|閒聊|闲聊|送禮|送礼|禮物|礼物|贈送|赠送|夜話|夜话|營火|营火|長休|长休|陪伴|安撫|安抚|傾訴|倾诉|吐露|心事|秘密|怕水|往事|過往|安慰|鼓勵|鼓励|共飲|喝酒|把酒|敘舊|叙旧|慶功|庆功|散步|看星|賞月|交心|信任|道謝|感謝|感谢|關心|关心|幫忙|帮助|幫助|說開|说开/
const RE_MEET = /初次見面|初見|初见|初逢|初遇|偶遇|相識|相识|認識了|认识了|搭話|搭话|打招呼|自我介紹|介紹自己/
const RE_SPECIAL_QUEST_DONE = /(?:特殊任務|任務|委託|委托).*(?:完成|圓滿|圆满|達成|达成|完結|完结|落幕)|完成.*(?:特殊任務|任務|委託|委托)/

export function classifyMemoryTag(
  summary: string,
  scene?: string,
  reportKind?: string,
  tags?: readonly string[],
): { bondTag: BondMemoryTag; indelible: boolean; weight: number; betrayalLevel?: 'heavy' | 'light' } {
  const text = `${summary ?? ''} ${scene ?? ''}`.trim()
  const tagList = tags ?? []
  const hasTag = (set: ReadonlySet<string>) => tagList.some((t) => set.has(t))

  const specialQuestDone =
    hasTag(QUEST_DONE_TAGS) ||
    (reportKind === 'quest' && /完成|交付|通過晉升/.test(summary)) ||
    RE_SPECIAL_QUEST_DONE.test(text)

  const finish = (bondTag: BondMemoryTag, indelible: boolean, weight: number) => ({
    bondTag,
    indelible: indelible || specialQuestDone,
    weight: specialQuestDone ? Math.max(weight, 26) : weight,
  })

  // 1. 背叛／重度衝突優先（排除一般魔物戰鬥、否定句與已完成的正向任務）
  const isNormalMonsterCombat =
    reportKind === 'combat' && !hasTag(HEAVY_BETRAYAL_TAGS) && !hasTag(LIGHT_BETRAYAL_TAGS)
  const negated = RE_BETRAYAL_NEGATION.test(text)
  if (hasTag(HEAVY_BETRAYAL_TAGS) || (!isNormalMonsterCombat && !negated && RE_HEAVY_BETRAYAL.test(text))) {
    return { bondTag: 'betrayal', indelible: true, weight: 32, betrayalLevel: 'heavy' }
  }
  if (hasTag(LIGHT_BETRAYAL_TAGS) || (!isNormalMonsterCombat && !negated && RE_LIGHT_BETRAYAL.test(text))) {
    return { bondTag: 'betrayal', indelible: false, weight: 16, betrayalLevel: 'light' }
  }

  // 2. 婚禮／定情／表白／情愫
  if (hasTag(ROMANCE_INDELIBLE_TAGS) || RE_ROMANCE_INDELIBLE.test(text)) {
    return finish('romance', true, 30)
  }
  if (hasTag(ROMANCE_TAGS) || RE_ROMANCE_LIGHT.test(text)) {
    return finish('romance', false, 18)
  }

  // 3. 救命／重傷脫險（恆為不可磨滅）
  if (hasTag(RESCUE_TAGS) || RE_RESCUE.test(text)) {
    return finish('rescue', true, 32)
  }

  // 4. 貴族／權貴賞識與引薦
  if (RE_NOBLE_INDELIBLE.test(text) || hasTag(NOBLE_TAGS)) {
    return finish('noble_favor', RE_NOBLE_INDELIBLE.test(text) || tagList.includes('冊封') || tagList.includes('爵位'), 26)
  }
  if (RE_NOBLE_FAVOR.test(text)) {
    return finish('noble_favor', false, 18)
  }

  // 5. 師徒授業／請教
  if (RE_MENTOR_INDELIBLE.test(text)) {
    return finish('mentorship', true, 26)
  }
  if (hasTag(MENTOR_TAGS) || RE_MENTOR.test(text)) {
    return finish('mentorship', false, 18)
  }

  // 6. 家僕／同居／營地後勤
  if (RE_HOUSEHOLD_INDELIBLE.test(text)) {
    return finish('household', true, 24)
  }
  if (hasTag(HOUSEHOLD_TAGS) || RE_HOUSEHOLD.test(text)) {
    return finish('household', false, 16)
  }

  // 7. 爐火舌戰
  if (hasTag(DEBATE_TAGS) || RE_DEBATE.test(text)) {
    return finish('debate', false, 14)
  }

  // 8. 商貿／交易／砍價／委託交付
  if (reportKind === 'trade' || hasTag(TRADE_TAGS) || RE_TRADE.test(text)) {
    return finish('trade', false, 10)
  }

  // 9. 戰鬥／討伐／地下城／並肩入隊
  if (reportKind === 'combat' || hasTag(COMBAT_TAGS) || RE_COMBAT.test(text)) {
    const boss = RE_COMBAT_INDELIBLE.test(text) || tagList.includes('首領') || tagList.includes('頭目')
    return finish('combat', boss, boss ? 26 : 18)
  }

  // 10. 談心／送禮／夜話／陪伴／安撫
  if (hasTag(HEART_TALK_TAGS) || RE_HEART_TALK.test(text)) {
    return finish('heart_talk', false, 16)
  }

  // 11. 顯式初見
  if (RE_MEET.test(text)) {
    return finish('meet', false, 10)
  }

  // 12. 依報告類型兜底
  if (reportKind === 'social' || reportKind === 'rest') {
    return finish('heart_talk', false, 14)
  }
  if (reportKind === 'quest' || reportKind === 'travel') {
    return finish('combat', false, 12)
  }

  return finish('meet', false, 10)
}

// ---- 內部輔助 ----

function clampSolidity(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)))
}

function isHostileBond(type: BondType): boolean {
  return type === 'rival' || type === 'enemy'
}

function isFormalPositiveBond(type: BondType): boolean {
  return type !== 'acquaintance' && !isHostileBond(type)
}

function isCoreTagForBond(tag: BondMemoryTag, bondType: BondType): boolean {
  const meta = BOND_MEMORY_TAG_META[tag]
  if (!meta) return false
  const target = meta.targetBond
  if (target === bondType) return true
  if (bondType === 'confidant' && tag === 'heart_talk') return true
  if (bondType === 'kin' && (tag === 'household' || tag === 'heart_talk' || tag === 'rescue')) return true
  if (bondType === 'spouse' && (tag === 'romance' || tag === 'heart_talk' || tag === 'household' || tag === 'rescue')) {
    return true
  }
  if (bondType === 'lover' && tag === 'romance') return true
  return false
}

function timeOrder(t?: GameTime): number {
  if (!t) return 0
  return (t.day * 24 + (t.hour ?? 0)) * 60 + (t.minute ?? 0)
}

function lookupNpcDef(state: GameState, npcId: string): (NpcRecord | NpcDef) | undefined {
  return state.npcs?.[npcId] ?? namedNpcs.find((n) => n.id === npcId)
}

function isShopKeeper(state: GameState, npcId: string): boolean {
  if (!state.shops) return false
  return Object.values(state.shops).some((s) => s.keeper === npcId)
}

function isNobleNpc(rec: (NpcRecord | NpcDef) | undefined): boolean {
  if (!rec) return false
  if (rec.nobleRank) return true
  if (rec.profession === 'noble') return true
  return !!rec.tags?.some((t) => t === 'noble' || t === 'royal')
}

function isMerchantNpc(state: GameState, npcId: string, rec: (NpcRecord | NpcDef) | undefined): boolean {
  if (isShopKeeper(state, npcId)) return true
  if (!rec) return false
  if (rec.keeper) return true
  if (rec.profession === 'keeper' || rec.profession === 'stall_vendor') return true
  return !!rec.tags?.includes('merchant')
}

function isHouseholdNpc(state: GameState, npcId: string, rec: (NpcRecord | NpcDef) | undefined): boolean {
  const stored = state.npcs?.[npcId]
  if (stored?.staff || stored?.chore || stored?.cohabit) return true
  if (state.campReserve?.some((m) => m.id === npcId && !m.isPlayer)) return true
  const partyMem = state.party.find((m) => m.id === npcId && !m.isPlayer)
  if (partyMem?.campOnly) return true
  if (rec?.profession === 'maid' && stored?.staff) return true
  return false
}

function pushPastBond(pastBonds: BondType[], from: BondType) {
  if (isFormalPositiveBond(from) && !pastBonds.includes(from)) {
    pastBonds.push(from)
  }
}

function shortPlaceName(locationId?: string, scene?: string): string {
  const raw = scene?.split(/[・·\-—：:]/)[0]?.trim() || findLocation(locationId)?.name || ''
  if (!raw) return ''
  return raw.length > 5 ? raw.slice(0, 5) : raw
}

function clampCauseTag(raw: string): string {
  const cleaned = raw.replace(/[。！!？?，,、；;]+$/g, '').trim()
  if (cleaned.length > 14) return cleaned.slice(0, 14)
  if (cleaned.length < 4) return `${cleaned}之緣`.slice(0, 14)
  return cleaned
}

function deriveCauseTag(
  state: GameState,
  rel: Relationship,
  bondType: BondType,
  relatedMemories: Memory[],
  preferredMemory?: Memory,
): string {
  const activeMemories = relatedMemories.filter((m) => !m.faded)
  const pick = (() => {
    if (preferredMemory && !preferredMemory.faded) {
      const pTag = preferredMemory.bondTag ?? classifyMemoryTag(preferredMemory.summary, preferredMemory.scene).bondTag
      if (
        (isHostileBond(bondType) && pTag === 'betrayal') ||
        isCoreTagForBond(pTag, bondType) ||
        preferredMemory.indelible
      ) {
        return preferredMemory
      }
    }
    const matching = activeMemories.filter((m) => {
      const tag = m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag
      return isHostileBond(bondType) ? tag === 'betrayal' : isCoreTagForBond(tag, bondType)
    })
    const bestIndelible = [...matching].reverse().find((m) => m.indelible || m.pinned)
    if (bestIndelible) return bestIndelible
    if (matching.length) return matching[matching.length - 1]
    const anyIndelible = [...activeMemories].reverse().find((m) => m.indelible || m.pinned)
    return anyIndelible ?? activeMemories[activeMemories.length - 1]
  })()

  const place = shortPlaceName(
    pick?.location ?? rel.lastSeen?.location ?? rel.firstMet?.location ?? state.location,
    pick?.scene,
  )
  const summary = pick?.summary ?? ''

  switch (bondType) {
    case 'spouse': {
      const mar = state.marriages?.find((m) => m.npcId === rel.id)
      const marPlace = mar ? shortPlaceName(mar.location) : place
      return clampCauseTag(marPlace ? `${marPlace}締結白首誓約` : '執手相許白首之約')
    }
    case 'lover':
      return clampCauseTag(place ? `${place}傾心互許深情` : '夜話表白互許深情')
    case 'benefactor':
      return clampCauseTag(place ? `${place}危難捨身相救` : '生死關頭仗義相救')
    case 'comrade':
      if (/生死/.test(summary)) return clampCauseTag(place ? `${place}生死與共` : '刀鋒之下生死與共')
      if (RE_COMBAT_INDELIBLE.test(summary)) return clampCauseTag(place ? `${place}聯手斬強敵` : '並肩力戰強敵首領')
      return clampCauseTag(place ? `${place}並肩作戰` : '同舟共濟並肩作戰')
    case 'friend':
      if (/夜話|營火|長休/.test(summary)) return clampCauseTag(place ? `${place}燈下相談甚歡` : '爐火閒談相處融洽')
      if (/送禮|禮物|贈送/.test(summary)) return clampCauseTag(place ? `${place}贈禮結下友誼` : '禮尚往來結為好友')
      return clampCauseTag(place ? `${place}往來投緣相識` : '日常相處漸成好友')
    case 'kin':
      return clampCauseTag(place ? `${place}同舟共守至親` : '血脈相依至親家人')
    case 'confidant':
      if (/夜話|營火|長休/.test(summary)) return clampCauseTag(place ? `${place}燈下長談交心` : '爐火夜話互吐心聲')
      if (/送禮|禮物|贈送/.test(summary)) return clampCauseTag(place ? `${place}贈禮傾心相交` : '贈禮敘舊知心相交')
      return clampCauseTag(place ? `${place}傾心吐露心事` : '卸下心防知心長談')
    case 'business':
      if (/砍價|議價|談判/.test(summary)) return clampCauseTag(place ? `${place}商場議價成交` : '商場交鋒誠信成交')
      return clampCauseTag(place ? `${place}商貿往來守信` : '互利守信商場結緣')
    case 'patron':
      if (/引薦|舉薦|冊封|爵位/.test(summary)) return clampCauseTag(place ? `${place}青眼賞識引薦` : '名流賞識力薦前程')
      return clampCauseTag(place ? `${place}貴人垂青賞識` : '談吐出眾深獲賞識')
    case 'mentor':
      if (/拜師|師徒/.test(summary)) return clampCauseTag(place ? `${place}拜師傳藝` : '拜師學藝薪火相傳')
      return clampCauseTag(place ? `${place}授業切磋技藝` : '虛心請教傾囊相授')
    case 'household':
      if (/同居|搬進|入住/.test(summary)) return clampCauseTag(place ? `${place}同簷共居相伴` : '同簷共居照應起居')
      return clampCauseTag(place ? `${place}打理家計後勤` : '長伴左右照料後勤')
    case 'rival':
      if (/搬出|驅離|遣散/.test(summary)) return clampCauseTag(place ? `${place}失和生隙` : '昔日失和心生芥蒂')
      return clampCauseTag(place ? `${place}齟齬結下宿怨` : '舊事生隙心存芥蒂')
    case 'enemy':
      if (/背叛|出賣|舉報/.test(summary)) return clampCauseTag(place ? `${place}背信徹底決裂` : '背信出賣反目成仇')
      if (/奴役|侵犯|處決|偷襲/.test(summary)) return clampCauseTag(place ? `${place}血仇勢不兩立` : '深仇大恨不共戴天')
      return clampCauseTag(place ? `${place}反目結為仇敵` : '積怨已深勢同水火')
    case 'acquaintance':
    default:
      return clampCauseTag(place ? `初逢於${place}` : '一面之緣萍水相逢')
  }
}

function deriveInnerView(
  bondType: BondType,
  solidity: number,
  transition?: BondTransition | null,
): string {
  if (transition) {
    const fromShort = BOND_TYPE_META[transition.from].shortLabel
    const ratio = transition.progress / Math.max(1, transition.required)
    if (transition.awaitingCeremony && transition.to === 'lover') {
      return '「這份心意早已滿到藏不住，只盼找個無人打擾的夜晚，親口把心裡的話告訴你。」'
    }
    if (transition.to === 'lover') {
      return ratio >= 0.55
        ? '「心底那層窗戶紙早已薄如蟬翼，只要再走近一步，怕就再也收不回來了。」'
        : '「近來只要看見你的身影，心跳便莫名快了半拍，連自己都覺得有些不對勁……」'
    }
    if (transition.to === 'friend') {
      return ratio >= 0.55
        ? `「幾回往來相處下來頗為投緣，已悄悄把你當成能照應彼此的朋友了。」`
        : `「從前不過是${fromShort}，近來倒是覺得跟你聊上幾句挺舒心。」`
    }
    if (transition.to === 'kin') {
      return '「早已不只是外人，你在這方屋簷下的位置，幾乎與至親無異。」'
    }
    if (transition.to === 'confidant') {
      return ratio >= 0.55
        ? '「許多不曾對外人提過的心事，如今只覺得說給你聽最合適。」'
        : `「原以為只是${fromShort}，卻越來越想跟你說些掏心窩子的真話。」`
    }
    if (transition.to === 'comrade') {
      return ratio >= 0.55
        ? `「早已不只把你當成${fromShort}——下次再逢險境，我願與你背靠背迎敵。」`
        : `「起初不過是${fromShort}，沒想到與你同赴險地竟讓人這般安心。」`
    }
    if (transition.to === 'patron') {
      return ratio >= 0.55
        ? '「你的器量與功績足以登堂入室，我已打定主意為你尋個引薦的契機。」'
        : '「你這幾回的表現著實亮眼，我開始認真思量是否該多加提攜了。」'
    }
    if (transition.to === 'business') {
      return ratio >= 0.55
        ? '「你這人講信用又懂行規，差不多能當成正經合夥人來看待了。」'
        : '「幾回交手下來頗有默契，往後倒不妨多做幾筆長遠買賣。」'
    }
    if (transition.to === 'benefactor') {
      return ratio >= 0.55
        ? '「一次次在緊要關頭拉我一把，這份恩情我已銘刻在心。」'
        : '「你肯在危難之際伸出援手，這份情意絕不是尋常交情能比的。」'
    }
    if (transition.to === 'mentor') {
      return ratio >= 0.55
        ? '「你虛心好學又有悟性，已讓我生出傾囊相授、以師徒相待的心思。」'
        : '「這幾番切磋請教頗見靈性，倒讓我起了幾分指點栽培的念頭。」'
    }
    if (transition.to === 'household') {
      return ratio >= 0.55
        ? '「跟在你身邊照料起居頗為安穩，早已生出長久守護這方屋簷的念頭。」'
        : '「相處下來覺得你待人寬厚，若能替你打點些家務後勤也挺踏實。」'
    }
  }

  const tier = solidityTier(solidity).level
  switch (bondType) {
    case 'acquaintance':
      return tier >= 2
        ? '「見過幾回也算臉熟，印象不壞，只是彼此還沒到深交的地步。」'
        : '「不過是一面之緣的路人，還談不上什麼交情。」'
    case 'business':
      if (tier >= 4) return '「這世道最難得的就是過命的商譽——你這筆交情，我願拿整間鋪子的名聲作保。」'
      if (tier >= 3) return '「歷經幾筆往來，你已是信得過的生意夥伴，有好貨色自會先替你留著。」'
      return '「是個講信用、懂規矩的買賣對象，合作起來還算順手。」'
    case 'comrade':
      if (tier >= 4) return '「刀山火海都一起趟過來了，只要你點頭，前面是龍潭虎穴我也陪你闖。」'
      if (tier >= 3) return '「把後背交給你，我從沒擔心過你會先退一步。」'
      return '「一起揮過劍、擋過招，算是靠得住的同行戰友。」'
    case 'friend':
      if (tier >= 4) return '「一路交往下來始終舒心踏實，你早已是我最信賴的老朋友了。」'
      if (tier >= 3) return '「平常碰面打個招呼、聊上幾句都格外順耳，算是很投緣的好友。」'
      return '「相處起來輕鬆自在，是有空可以多聊聊的朋友。」'
    case 'kin':
      return '「無論外面風雨如何，只要想起有你這位至親相守，心裡便格外踏實。」'
    case 'confidant':
      if (tier >= 4) return '「無論風光還是落魄，我知道世間總有你這麼一個能交付真心的去處。」'
      if (tier >= 3) return '「世上能聽懂弦外之音的人不多，你正是我最信重的知心摯友。」'
      return '「跟你說話不必處處設防，相處起來格外自在。」'
    case 'lover':
      if (tier >= 4) return '「你早已是心尖上挪不開的名字，餘生漫長，我只想與你並肩走下去。」'
      return '「只要你在身旁，再冷的長夜也變得柔軟起來。」'
    case 'spouse':
      if (tier >= 4) return '「此生最慶幸的便是與你結髮成眷，無論歲月如何流轉，你永遠是我歸家的燈火。」'
      return '「既然執手立下了誓約，今後風雨同舟、甘苦與共，便再也不分彼此。」'
    case 'patron':
      if (tier >= 4) return '「我以家族與名望為你作保——你的前程與榮耀，我必鼎力提攜到底。」'
      if (tier >= 3) return '「你是個能成大事的苗子，只要時機成熟，我不吝在名流面前替你美言幾句。」'
      return '「你頗有幾分膽識與才幹，值得我多留一分眼色。」'
    case 'benefactor':
      if (tier >= 4) return '「這條命本就是你從鬼門關拉回來的，日後赴湯蹈火，我甘願護你周全。」'
      if (tier >= 3) return '「若非當初你仗義相救，我未必能安然站在此處；只要你開口，我義不容辭。」'
      return '「危難時你拉了我一把，這份恩情我絕不會輕易忘卻。」'
    case 'mentor':
      if (tier >= 4) return '「一日為師、終身相繫，看著技藝與心志在你手中延續，此生無憾。」'
      if (tier >= 3) return '「這份傳道授業的情分難能可貴，我願把壓箱底的本事慢慢相授。」'
      return '「一教一學之間漸生默契，切磋技藝倒也頗有收穫。」'
    case 'household':
      if (tier >= 4) return '「這裡早已不只是差事，而是我用心守護的家，你只管放心往前走。」'
      if (tier >= 3) return '「把這方屋簷打理得井井有條，看著你歸來卸下疲憊，心裡也跟著安穩。」'
      return '「照料起居、打點後勤本是分內之事，跟著你做事還算踏實。」'
    case 'rival':
      if (tier >= 3) return '「我們之間的舊怨還沒算清，別指望我會給你什麼好臉色。」'
      return '「上次的事仍梗在心頭，現在看見你便覺得不太痛快。」'
    case 'enemy':
      if (tier >= 4) return '「此仇不共戴天，只要我還有一口氣在，就絕不會善罷甘休。」'
      return '「你做過的事我一筆一筆都記著，最好別落單撞到我手裡。」'
  }
}

function calcMemoryGain(memory: Memory, classifiedWeight: number, bondTag?: BondMemoryTag): number {
  const base = memory.weight ?? classifiedWeight
  if (memory.importance >= 3 || memory.indelible) return Math.max(18, Math.min(30, Math.round(base * 1.0)))
  if (memory.importance === 2) return Math.max(12, Math.min(18, Math.round(base * 0.9)))
  if (bondTag === 'trade' && memory.importance <= 1) return Math.min(8, Math.max(4, Math.round(base * 0.6)))
  return Math.max(6, Math.min(10, Math.round(base * 0.65)))
}

function resolveStepTargetBond(
  from: BondType,
  rawTarget: BondType,
  bondTag: BondMemoryTag,
  rel: Relationship,
  solidity: number,
  memory: Memory,
): BondType | null {
  if (bondTag === 'heart_talk') {
    const tier = bondTierOf(from)
    if (tier < 2) return 'friend'
    if (tier === 2) {
      if ((rel.affinity >= 45 && solidity >= 35) || (memory.indelible && rel.affinity >= 35)) {
        return 'confidant'
      }
      return null
    }
    return null
  }
  return rawTarget
}

function transitionRequirement(from: BondType, to: BondType, solidity: number): number {
  const tier = bondTierOf(to)
  if (tier === 1) return 42
  if (tier === 2) return from === 'acquaintance' ? 58 : Math.round(62 + solidity * 0.45)
  if (tier === 3) return to === 'benefactor' ? 45 : Math.round(90 + solidity * 0.55)
  if (tier === 4) return Math.round(100 + solidity * 0.55)
  return Math.round(62 + solidity * 0.45)
}

function completionAffinityGate(to: BondType, isIndelibleOrRomance: boolean): number {
  switch (to) {
    case 'patron': return 18
    case 'household': return 0
    case 'business':
    case 'mentor': return 10
    case 'comrade': return 12
    case 'friend': return 20
    case 'benefactor': return 15
    case 'confidant': return 55
    case 'lover':
    case 'spouse':
    case 'kin': return isIndelibleOrRomance ? 30 : 55
    default: return 10
  }
}

// ---- 羈絆狀態初始化與舊存檔推導 ----

export function ensureBondState(state: GameState, npcId: string): RelationshipBondState | null {
  const rel = state.relationships?.[npcId]
  if (!rel) return null

  const npcRec = lookupNpcDef(state, npcId)
  const storedNpc = state.npcs?.[npcId]
  const relatedMemories = (state.memories ?? []).filter((m) => m.participants.includes(npcId))

  // 若已建立過 bond，補全必要欄位並同步硬狀態（已結婚／已確認戀人／敵對旗標）
  if (rel.bond) {
    const bond = rel.bond
    // 防禦非法舊值避免 UI 查表崩潰
    if (!BOND_TYPE_META[bond.type]) {
      bond.type = rel.affinity >= 65 ? 'confidant' : rel.affinity >= 25 ? 'friend' : 'acquaintance'
    }
    // 舊存檔自癒：清理不符單調階梯規則（降級／同級橫跳）的殘留轉變軌道
    if (bond.transition && !canTransitionBond(bond.type, bond.transition.to)) {
      bond.transition = null
      delete bond.aiRefinedDay
      bond.innerView = deriveInnerView(bond.type, clampSolidity(bond.solidity ?? 10), null)
    }
    const clampedSol = clampSolidity(bond.solidity ?? 10)
    if (bond.solidity !== clampedSol) bond.solidity = clampedSol
    if (!Array.isArray(bond.pastBonds)) {
      bond.pastBonds = []
    } else if (bond.pastBonds.some((b) => !BOND_TYPE_META[b])) {
      bond.pastBonds = bond.pastBonds.filter((b) => !!BOND_TYPE_META[b])
    }
    if (bond.lastDeepenedDay === undefined) {
      bond.lastDeepenedDay = rel.lastSeen?.time.day ?? state.time.day
    }

    const isSpouseHard =
      rel.romance === 'spouse' ||
      !!state.flags?.[`camp:spouse:${npcId}`] ||
      !!state.marriages?.some((m) => m.npcId === npcId)
    const isLoverHard = rel.romance === 'lover' || !!state.flags?.[`camp:lover:${npcId}`]

    if (storedNpc?.hostile && bond.type !== 'enemy') {
      pushPastBond(bond.pastBonds, bond.type)
      bond.type = 'enemy'
      bond.transition = null
      bond.solidity = Math.max(bond.solidity, 55)
      delete bond.aiRefinedDay
      bond.causeTag = deriveCauseTag(state, rel, 'enemy', relatedMemories)
      bond.innerView = deriveInnerView('enemy', bond.solidity, null)
    } else if (isHostileBond(bond.type) && !storedNpc?.hostile && rel.affinity >= 10) {
      // 舊存檔自癒：修復曾因俘虜處置廣播、劇情／委託文本正則誤觸等原因，
      // 導致高好感且無敵意旗標的隊友／好友／戀人被誤標為仇敵或嫌隙的壞檔狀態。
      const pm =
        state.party.find((m) => m.id === npcId && !m.isPlayer) ??
        (state.campReserve ?? []).find((m) => m.id === npcId && !m.isPlayer)
      const isCaptiveOrSlave = pm?.bond === 'captive' || pm?.bond === 'slave'
      const isFriendlyAlly =
        !isCaptiveOrSlave &&
        (pm?.bond === 'voluntary' ||
          pm?.bond === 'hired' ||
          pm?.bond === 'ally' ||
          isLoverHard ||
          isSpouseHard ||
          rel.affinity >= 20)
      const npcName = rel.name || npcRec?.name || ''
      const betrayalMems = relatedMemories.filter(
        (m) => !m.faded && (m.bondTag === 'betrayal' || classifyMemoryTag(m.summary, m.scene).bondTag === 'betrayal'),
      )
      // 只有真正針對該 NPC 本人的「背叛／偷襲／奴役／侵犯」才算直接血仇；
      // 針對俘虜／被制伏者或普通劇情描述（高好感下）不應鎖死仇敵。
      const hasHardDirectBetrayal = betrayalMems.some((m) => {
        const s = m.summary ?? ''
        if (/俘虜|隨隊俘虜|被制伏/.test(s) && pm?.bond !== 'captive' && pm?.bond !== 'slave') return false
        if (RE_BETRAYAL_NEGATION.test(s)) return false
        return /背叛並偷襲|強行奴役|強行刻印為奴隸|強行侵犯了對方|偷竊.*(?:發現|抓|逮)|打成敵對|徹底決裂|徹底撕破臉|構陷偷襲|不共戴天之仇/.test(s)
          && (!npcName || s.includes(npcName))
      })
      if (isFriendlyAlly && !hasHardDirectBetrayal) {
        const restored = [...bond.pastBonds].reverse().find((b) => !isHostileBond(b) && !!BOND_TYPE_META[b])
        const fallbackType: BondType = isSpouseHard
          ? 'spouse'
          : isLoverHard
            ? 'lover'
            : (restored ?? (pm?.bond === 'voluntary' || pm?.bond === 'hired' || pm?.bond === 'ally' ? 'comrade' : rel.affinity >= 65 ? 'confidant' : rel.affinity >= 25 ? 'friend' : 'acquaintance'))
        bond.type = fallbackType
        bond.pastBonds = bond.pastBonds.filter((b) => b !== bond.type)
        // 不繼承敵對態的仇恨穩固度，改以當前好感與正面關係重建合理穩固度
        bond.solidity = clampSolidity(Math.max(24, Math.min(78, Math.round(rel.affinity * 0.85))))
        delete bond.aiRefinedDay
        bond.causeTag = deriveCauseTag(state, rel, bond.type, relatedMemories)
        bond.innerView = deriveInnerView(bond.type, bond.solidity, bond.transition)
      }
    }

    if (isSpouseHard && bond.type !== 'spouse' && bond.type !== 'kin' && !isHostileBond(bond.type)) {
      pushPastBond(bond.pastBonds, bond.type)
      bond.type = 'spouse'
      bond.transition = null
      bond.solidity = Math.max(bond.solidity, 78)
      delete bond.aiRefinedDay
      bond.causeTag = deriveCauseTag(state, rel, 'spouse', relatedMemories)
      bond.innerView = deriveInnerView('spouse', bond.solidity, null)
    } else if (isLoverHard && bond.type !== 'lover' && bond.type !== 'spouse' && bond.type !== 'kin' && !isHostileBond(bond.type)) {
      pushPastBond(bond.pastBonds, bond.type)
      bond.type = 'lover'
      bond.transition = null
      bond.solidity = Math.max(bond.solidity, 58)
      delete bond.aiRefinedDay
      bond.causeTag = deriveCauseTag(state, rel, 'lover', relatedMemories)
      bond.innerView = deriveInnerView('lover', bond.solidity, null)
    }

    if (!bond.causeTag) {
      const nextCause = deriveCauseTag(state, rel, bond.type, relatedMemories)
      if (nextCause) bond.causeTag = nextCause
    }
    if (!bond.innerView) {
      const nextView = deriveInnerView(bond.type, bond.solidity, bond.transition)
      if (nextView) bond.innerView = nextView
    }
    return bond
  }

  // 從既有存檔資料確定性推導初始羈絆
  const partyMember = state.party.find((m) => m.id === npcId && !m.isPlayer)
  const tagWeights: Partial<Record<BondMemoryTag, number>> = {}
  let betrayalCount = 0
  let rescueCount = 0
  let indelibleCount = 0

  for (const m of relatedMemories) {
    if (m.faded) continue
    const cls = classifyMemoryTag(m.summary, m.scene)
    const tag = m.bondTag ?? cls.bondTag
    const weight = m.weight ?? cls.weight
    tagWeights[tag] = (tagWeights[tag] ?? 0) + weight
    if (tag === 'betrayal') betrayalCount++
    if (tag === 'rescue') rescueCount++
    if (m.indelible || m.pinned || m.importance >= 3) indelibleCount++
  }

  let type: BondType = 'acquaintance'
  let transition: BondTransition | null = null
  const pastBonds: BondType[] = []

  const isSpouseFlag =
    rel.romance === 'spouse' ||
    !!state.flags?.[`camp:spouse:${npcId}`] ||
    !!state.marriages?.some((m) => m.npcId === npcId)
  const isLoverFlag = rel.romance === 'lover' || !!state.flags?.[`camp:lover:${npcId}`]

  // 單向敵意最優先：敵對旗標或好感 <= -25 → enemy；-12 ~ -24 → rival（與 syncHostileBondFromAffinity 一致）
  // 正面關係嚴格按 5 級階梯由高至低推導（T4 親人/情侶 → T3 摯友/恩護 → T2 朋友/戰友 → T1 合作夥伴 → T0 路人）
  if (storedNpc?.hostile || rel.affinity <= -25) {
    type = 'enemy'
  } else if (rel.affinity <= -12) {
    type = 'rival'
  } else if (isSpouseFlag) {
    type = 'spouse'
    pastBonds.push('lover')
  } else if (isLoverFlag) {
    type = 'lover'
    if ((tagWeights.combat ?? 0) >= 24 || partyMember?.bond === 'voluntary') {
      pastBonds.push('comrade')
    }
  } else if (rescueCount > 0 && rel.affinity >= 10) {
    type = 'benefactor'
  } else if (rel.affinity >= 65) {
    type = 'confidant'
  } else if (partyMember && (partyMember.bond === 'voluntary' || partyMember.bond === 'ally')) {
    type = 'comrade'
  } else if (isHouseholdNpc(state, npcId, npcRec)) {
    type = 'household'
  } else if (isNobleNpc(npcRec) && (rel.affinity >= 25 || (tagWeights.noble_favor ?? 0) >= 26)) {
    type = 'patron'
  } else if (isMerchantNpc(state, npcId, npcRec) && (tagWeights.trade ?? 0) >= 36 && rel.affinity >= 10) {
    type = 'business'
  } else if (npcRec?.mentor && ((tagWeights.mentorship ?? 0) >= 20 || rel.affinity >= 25)) {
    type = 'mentor'
  } else {
    // 依記憶權重最高的主導方向推導（不跳過戀人定情儀式）
    let bestTag: BondMemoryTag | null = null
    let bestWeight = 0
    for (const [k, w] of Object.entries(tagWeights) as [BondMemoryTag, number][]) {
      if (k === 'meet' || k === 'debate' || k === 'betrayal') continue
      if (w > bestWeight) {
        bestWeight = w
        bestTag = k
      }
    }
    if (bestTag && bestWeight >= 40) {
      const target = BOND_MEMORY_TAG_META[bestTag]?.targetBond
      if (bestTag === 'heart_talk') {
        type = rel.affinity >= 60 && bestWeight >= 70 ? 'confidant' : 'friend'
      } else if (target === 'lover') {
        type = rel.affinity >= 55 ? 'confidant' : 'friend'
        transition = {
          from: type,
          to: 'lover',
          progress: Math.min(50, bestWeight),
          required: 100,
          startedDay: rel.firstMet?.time.day ?? state.time.day,
          lastAdvanceDay: rel.lastSeen?.time.day ?? state.time.day,
          catalystMemoryIds: relatedMemories
            .filter((m) => (m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag) === 'romance')
            .map((m) => m.id),
        }
      } else if (target && !isHostileBond(target)) {
        type = target
      }
    } else if (rel.affinity >= 65) {
      type = 'confidant'
    } else if (partyMember && partyMember.bond === 'hired' && rel.affinity >= 25) {
      type = 'comrade'
    } else if (rel.affinity >= 25) {
      type = 'friend'
    } else {
      type = 'acquaintance'
    }
  }

  // 推導堅硬程度 0~100
  const matchingCount = relatedMemories.filter((m) => {
    if (m.faded) return false
    const tag = m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag
    return isCoreTagForBond(tag, type)
  }).length

  let solidity: number
  if (type === 'enemy') {
    solidity = clampSolidity(Math.max(30, Math.abs(rel.affinity) * 0.9 + betrayalCount * 15))
  } else if (type === 'rival') {
    solidity = clampSolidity(Math.min(75, Math.max(18, Math.abs(rel.affinity) * 1.4 + betrayalCount * 10)))
  } else if (type === 'spouse') {
    solidity = clampSolidity(Math.max(75, 55 + Math.max(0, rel.affinity) * 0.45))
  } else if (type === 'lover') {
    solidity = clampSolidity(Math.max(55, 35 + Math.max(0, rel.affinity) * 0.55))
  } else if (type === 'acquaintance') {
    solidity = clampSolidity(Math.min(25, Math.max(5, Math.max(0, rel.affinity) * 0.35 + relatedMemories.length * 4)))
  } else {
    solidity = clampSolidity(
      Math.min(95, Math.max(18, 15 + Math.max(0, rel.affinity) * 0.55 + Math.min(30, matchingCount * 7 + indelibleCount * 10))),
    )
  }

  const latestDay = relatedMemories.reduce((max, m) => Math.max(max, m.time.day), 0)
  const lastDeepenedDay = latestDay || rel.lastSeen?.time.day || rel.firstMet?.time.day || state.time.day

  const bond: RelationshipBondState = {
    type,
    solidity,
    pastBonds,
    transition,
    causeTag: deriveCauseTag(state, rel, type, relatedMemories),
    innerView: deriveInnerView(type, solidity, transition),
    lastDeepenedDay,
  }
  rel.bond = bond
  return bond
}

export function ensureAllBondStates(state: GameState): void {
  const rels = state.relationships
  if (!rels) return
  for (const npcId of Object.keys(rels)) {
    ensureBondState(state, npcId)
  }
}

// ---- 記憶驅動羈絆演化 ----

export interface ApplyMemoryBondOptions {
  reportKind?: string
  tags?: readonly string[]
  betrayalSeverity?: 1 | 2 | 3
  /** 本次事件的直接互動／受影響目標 NPC（用於一對一戀愛／舌戰歸因，不等於背叛受害者） */
  targetNpcIds?: readonly string[]
  /** 本次事件中實際好感度上升的 NPC（正向好感事件絕不誤傷為背叛） */
  positiveAffinityIds?: readonly string[]
  /** 本次事件中實際好感度下降的 NPC */
  negativeAffinityIds?: readonly string[]
  /** 本次事件中各 NPC 實際好感跌幅（負數） */
  negativeAffinityDeltas?: Readonly<Record<string, number>>
  /** 本次事件中被奴役或綁架為俘虜的 NPC */
  enslavedIds?: readonly string[]
  /** 顯式禁止此記憶觸發背叛／仇敵懲罰（如正面任務完成、AI 劇情總結、手動筆記、委託交付） */
  allowBetrayal?: boolean
}

export function applyMemoryToBonds(
  state: GameState,
  memory: Memory,
  opts?: ApplyMemoryBondOptions,
): BondMemoryEvent[] {
  const hadExplicitBetrayalTag = memory.bondTag === 'betrayal'
  const cls = classifyMemoryTag(memory.summary, memory.scene, opts?.reportKind, opts?.tags)
  if (!memory.bondTag) {
    memory.bondTag = opts?.allowBetrayal === false && cls.bondTag === 'betrayal' ? 'meet' : cls.bondTag
  }
  if (memory.importance >= 3 || memory.pinned) {
    memory.indelible = true
  } else if (memory.indelible === undefined) {
    memory.indelible = opts?.allowBetrayal === false && cls.bondTag === 'betrayal' ? false : cls.indelible
  }
  if (memory.weight === undefined) {
    memory.weight = memory.importance >= 3 ? Math.max(cls.weight, 26) : memory.importance === 2 ? Math.max(cls.weight, 18) : cls.weight
  }

  if (memory.faded) return []

  const events: BondMemoryEvent[] = []
  const bondTag = memory.bondTag
  const meta = bondTag ? BOND_MEMORY_TAG_META[bondTag] : undefined
  if (!meta) return events
  const targetBond = meta.targetBond
  const day = memory.time?.day ?? state.time.day
  const gain = calcMemoryGain(memory, cls.weight, bondTag)
  const uniqueParticipants = [...new Set(memory.participants)]
  const nonPcParticipants = uniqueParticipants.filter((id) => id !== 'pc')

  const hasExplicitTargets = (opts?.targetNpcIds?.length ?? 0) > 0
  const targetSet = new Set(opts?.targetNpcIds ?? [])
  const positiveAffinitySet = new Set(opts?.positiveAffinityIds ?? [])
  const negativeAffinitySet = new Set(opts?.negativeAffinityIds ?? [])
  const enslavedSet = new Set(opts?.enslavedIds ?? [])
  const negDeltas = opts?.negativeAffinityDeltas ?? {}
  const tagList = opts?.tags ?? []
  const isCaptiveAction =
    tagList.some((t) => t === '俘虜' || t === '隨隊俘虜' || t === '刻印奴隸' || t === '處決' || t === '劫財' || t === '劫色') ||
    /隨隊俘虜|被制伏的|戰後綁走|收為奴隸|處決了被制伏/.test(memory.summary ?? '')

  for (const npcId of uniqueParticipants) {
    if (npcId === 'pc') continue
    const rel = state.relationships?.[npcId]
    if (!rel) continue
    const bond = ensureBondState(state, npcId)
    if (!bond) continue

    const partyMember =
      state.party.find((m) => m.id === npcId && !m.isPlayer) ??
      (state.campReserve ?? []).find((m) => m.id === npcId && !m.isPlayer)
    const isVoluntaryAlly = partyMember?.bond === 'voluntary'
    const storedNpc = state.npcs?.[npcId]

    // 一對一私人／定向記憶（戀愛表白、舌戰）：若事件已有明確目標，不廣播給同隊旁觀隊友
    if ((bondTag === 'romance' || bondTag === 'debate') && hasExplicitTargets && !targetSet.has(npcId)) {
      continue
    }

    const relatedMemories = (state.memories ?? []).filter((m) => m.participants.includes(npcId))

    // ---- 規則 A：背叛與衝突（嚴格依據真實敵意證據，杜絕純文本正則誤傷無辜／正向隊友）----
    if (bondTag === 'betrayal' || opts?.betrayalSeverity !== undefined) {
      if (opts?.allowBetrayal === false) continue
      // 紅線 1：本事件明確給該角色漲了正親密度，絕不可判為背叛
      if (positiveAffinitySet.has(npcId) && opts?.betrayalSeverity === undefined) continue
      // 紅線 2：俘虜處置事件中，非俘虜且非奴隸的自願隊友若沒掉好感且沒被敵對化，絕不誤傷
      if (isCaptiveAction && isVoluntaryAlly && !enslavedSet.has(npcId) && !negativeAffinitySet.has(npcId) && !storedNpc?.hostile) {
        continue
      }

      const isSingleManualBetrayal =
        opts === undefined && hadExplicitBetrayalTag && nonPcParticipants.length === 1
      const hasRealHostileEvidence =
        opts?.betrayalSeverity !== undefined ||
        enslavedSet.has(npcId) ||
        negativeAffinitySet.has(npcId) ||
        !!storedNpc?.hostile ||
        isSingleManualBetrayal

      // 紅線 3：無任何真實敵意證據（僅文本關鍵字命中，如接任務、劇情摘要、AI 總結、夢境、聊天談及舊事）→ 一律不降級！
      if (!hasRealHostileEvidence) {
        continue
      }

      const negDelta = negDeltas[npcId] ?? 0
      const isHeavyText = cls.betrayalLevel === 'heavy' || hadExplicitBetrayalTag
      const severity: 1 | 2 | 3 =
        opts?.betrayalSeverity ??
        (enslavedSet.has(npcId) ||
        !!storedNpc?.hostile ||
        rel.affinity <= -25 ||
        (isHeavyText && (negDelta <= -15 || isSingleManualBetrayal))
          ? 3
          : negDelta <= -8 || rel.affinity <= -15 || (isHeavyText && negDelta < 0)
            ? 2
            : 1)

      const from = bond.type

      if (severity === 3 || rel.affinity <= -25) {
        // 立刻崩斷任何進行中的正面轉變軌道
        bond.transition = null
        bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)

        if (isFormalPositiveBond(from) && bond.solidity >= 75) {
          // 堅硬程度極高（>= 75）：先裂解跌入嫌隙宿怨並大幅削弱堅硬程度，再犯直接變仇敵
          pushPastBond(bond.pastBonds, from)
          bond.type = 'rival'
          bond.solidity = clampSolidity(Math.max(20, Math.round(bond.solidity * 0.4)))
          delete bond.aiRefinedDay
          bond.causeTag = deriveCauseTag(state, rel, 'rival', relatedMemories, memory)
          bond.innerView = deriveInnerView('rival', bond.solidity, null)
          events.push({ npcId, event: 'shattered_to_hostile', from, to: 'rival' })
        } else {
          pushPastBond(bond.pastBonds, from)
          bond.type = 'enemy'
          bond.solidity = clampSolidity(from === 'enemy' ? bond.solidity + 15 : Math.max(55, Math.abs(rel.affinity)))
          if (from !== 'enemy') delete bond.aiRefinedDay
          bond.causeTag = deriveCauseTag(state, rel, 'enemy', relatedMemories, memory)
          bond.innerView = deriveInnerView('enemy', bond.solidity, null)
          if (from !== 'enemy') {
            events.push({ npcId, event: 'shattered_to_hostile', from, to: 'enemy' })
          }
        }
      } else {
        // 輕中度摩擦
        bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
        if (bond.type === 'enemy') {
          bond.solidity = clampSolidity(bond.solidity + 8)
        } else if (bond.type === 'rival') {
          bond.solidity = clampSolidity(bond.solidity + 10)
          if (rel.affinity <= -30) {
            bond.type = 'enemy'
            bond.solidity = clampSolidity(Math.max(50, bond.solidity))
            delete bond.aiRefinedDay
            bond.causeTag = deriveCauseTag(state, rel, 'enemy', relatedMemories, memory)
            bond.innerView = deriveInnerView('enemy', bond.solidity, null)
            events.push({ npcId, event: 'shattered_to_hostile', from: 'rival', to: 'enemy' })
          }
        } else {
          const cut = severity === 2 ? 10 : 5
          bond.solidity = clampSolidity(bond.solidity - cut)
          if (bond.transition) {
            bond.transition.progress = Math.max(0, bond.transition.progress - cut)
          }
          if (rel.affinity <= -30) {
            pushPastBond(bond.pastBonds, from)
            bond.transition = null
            bond.type = 'enemy'
            bond.solidity = clampSolidity(Math.max(45, bond.solidity))
            delete bond.aiRefinedDay
            bond.causeTag = deriveCauseTag(state, rel, 'enemy', relatedMemories, memory)
            bond.innerView = deriveInnerView('enemy', bond.solidity, null)
            events.push({ npcId, event: 'shattered_to_hostile', from, to: 'enemy' })
          } else if (rel.affinity <= -15) {
            pushPastBond(bond.pastBonds, from)
            bond.transition = null
            bond.type = 'rival'
            bond.solidity = clampSolidity(Math.max(24, Math.min(50, bond.solidity)))
            delete bond.aiRefinedDay
            bond.causeTag = deriveCauseTag(state, rel, 'rival', relatedMemories, memory)
            bond.innerView = deriveInnerView('rival', bond.solidity, null)
            events.push({ npcId, event: 'shattered_to_hostile', from, to: 'rival' })
          } else if (!bond.aiRefinedDay) {
            bond.innerView = deriveInnerView(bond.type, bond.solidity, bond.transition)
          }
        }
      }
      continue
    }

    // ---- 規則 B：同方向記憶加固堅硬程度 ----
    if (targetBond !== null && isCoreTagForBond(bondTag, bond.type)) {
      const solGain = memory.importance >= 3 || memory.indelible ? 14 : memory.importance === 2 ? 9 : 5
      bond.solidity = clampSolidity(bond.solidity + solGain)
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
      if (!bond.aiRefinedDay) {
        if (memory.importance >= 2 || memory.indelible || !bond.causeTag) {
          bond.causeTag = deriveCauseTag(state, rel, bond.type, relatedMemories, memory)
        }
        bond.innerView = deriveInnerView(bond.type, bond.solidity, bond.transition)
      }
      continue
    }

    // 中性記憶（meet / debate）：無目標羈絆，僅微幅刷新接觸記錄
    if (targetBond === null) {
      if (bond.type === 'acquaintance') {
        bond.solidity = clampSolidity(Math.min(18, bond.solidity + 2))
      } else if (isFormalPositiveBond(bond.type) && bondTag === 'debate') {
        bond.solidity = clampSolidity(bond.solidity + 2)
      }
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
      continue
    }

    // 敵對狀態冰釋出口（非 hostile 硬敵對且好感回溫／危難相救時逐步消融）
    if (isHostileBond(bond.type)) {
      if (!storedNpc?.hostile) {
        if (bond.type === 'rival' && (bondTag === 'rescue' || rel.affinity >= 10)) {
          bond.solidity = clampSolidity(bond.solidity - Math.round(gain * (bondTag === 'rescue' ? 1.2 : 0.75)))
          bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
          if (bond.solidity <= 5 || (rel.affinity >= 20 && bondTag === 'rescue')) {
            const restored = [...bond.pastBonds].reverse().find((b) => !isHostileBond(b) && !!BOND_TYPE_META[b])
            const nextType: BondType = bondTag === 'rescue' ? 'benefactor' : (restored ?? 'acquaintance')
            pushPastBond(bond.pastBonds, 'rival')
            bond.type = nextType
            bond.solidity = clampSolidity(Math.max(16, Math.min(40, rel.affinity)))
            delete bond.aiRefinedDay
            bond.causeTag = deriveCauseTag(state, rel, nextType, relatedMemories, memory)
            bond.innerView = deriveInnerView(nextType, bond.solidity, null)
            events.push({ npcId, event: 'established', from: 'rival', to: nextType })
          } else if (!bond.aiRefinedDay) {
            bond.innerView = deriveInnerView(bond.type, bond.solidity, null)
          }
        } else if (bond.type === 'enemy' && (bondTag === 'rescue' || rel.affinity >= 15)) {
          // 危難相救或好感回正後，先由死敵鬆動降為嫌隙宿怨，讓雙方有機會冰釋
          pushPastBond(bond.pastBonds, 'enemy')
          bond.type = 'rival'
          bond.solidity = clampSolidity(bondTag === 'rescue' ? 18 : 28)
          bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
          delete bond.aiRefinedDay
          bond.causeTag = deriveCauseTag(state, rel, 'rival', relatedMemories, memory)
          bond.innerView = deriveInnerView('rival', bond.solidity, null)
        }
      }
      continue
    }

    // 配偶不可由普通記憶轉變出去；戀人不會輕易向非戀愛關係退化，改為深化現有感情
    if (bond.type === 'spouse' || bond.type === 'lover') {
      const bonus = memory.importance >= 3 || memory.indelible ? 8 : memory.importance === 2 ? 5 : 3
      bond.solidity = clampSolidity(bond.solidity + bonus)
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
      if (!bond.aiRefinedDay) {
        bond.innerView = deriveInnerView(bond.type, bond.solidity, null)
      }
      continue
    }

    // 若玩家先前已明確拒絕該角色的戀愛表白，不再自動重新開啟「走向戀人」軌道
    const confessionDeclined =
      rel.romance === 'declined' || !!state.flags?.[`camp:confess_declined:${npcId}`]
    if (targetBond === 'lover' && confessionDeclined) {
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
      continue
    }

    // ---- 規則 C：嚴格單調 5 級階梯轉變軌道（只升不降、禁同級互轉、鎖定方向）----
    const effectiveTarget = resolveStepTargetBond(bond.type, targetBond, bondTag, rel, bond.solidity, memory)
    if (!effectiveTarget || !canTransitionBond(bond.type, effectiveTarget)) {
      // 不允許降級或同級橫跳：轉為溫和加固當前關係的堅硬程度
      const softGain = memory.importance >= 3 || memory.indelible ? 6 : memory.importance === 2 ? 4 : 2
      bond.solidity = clampSolidity(bond.solidity + softGain)
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)
      if (!bond.aiRefinedDay) {
        bond.innerView = deriveInnerView(bond.type, bond.solidity, bond.transition)
      }
      continue
    }

    const req = transitionRequirement(bond.type, effectiveTarget, bond.solidity)
    const affGate = completionAffinityGate(effectiveTarget, !!memory.indelible || bondTag === 'romance')
    const isEstablish = bond.type === 'acquaintance'

    if (!bond.transition) {
      const t: BondTransition = {
        from: bond.type,
        to: effectiveTarget,
        progress: gain,
        required: req,
        startedDay: day,
        lastAdvanceDay: day,
        catalystMemoryIds: [memory.id],
      }
      bond.transition = t
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)

      if (t.progress >= t.required) {
        if (t.to === 'lover') {
          if (rel.affinity < affGate) {
            t.progress = Math.max(0, t.required - 1)
            bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
            events.push({ npcId, event: 'transition_started', from: bond.type, to: t.to })
          } else {
            t.progress = t.required
            t.awaitingCeremony = true
            bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
            events.push({ npcId, event: 'ceremony_ready', from: bond.type, to: 'lover' })
          }
        } else if (rel.affinity < affGate) {
          t.progress = Math.max(0, t.required - 1)
          bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
          events.push({ npcId, event: 'transition_started', from: bond.type, to: t.to })
        } else {
          const from = bond.type
          const to = t.to
          if (!isEstablish) pushPastBond(bond.pastBonds, from)
          bond.type = to
          bond.solidity = isEstablish
            ? clampSolidity(Math.min(45, Math.max(20, Math.round(bond.solidity * 0.5 + gain * 0.85))))
            : clampSolidity(Math.min(55, Math.max(22, Math.round(bond.solidity * 0.45 + 18))))
          bond.transition = null
          bond.causeTag = deriveCauseTag(state, rel, to, relatedMemories, memory)
          bond.innerView = deriveInnerView(to, bond.solidity, null)
          events.push({ npcId, event: isEstablish ? 'established' : 'transition_completed', from, to })
        }
      } else {
        bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
        events.push({ npcId, event: 'transition_started', from: bond.type, to: effectiveTarget })
      }
    } else if (bond.transition.to === effectiveTarget) {
      const t = bond.transition
      if (!t.catalystMemoryIds.includes(memory.id)) t.catalystMemoryIds.push(memory.id)
      t.lastAdvanceDay = day
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, day)

      if (t.awaitingCeremony) continue

      t.progress += gain
      if (t.progress >= t.required) {
        if (t.to === 'lover') {
          if (rel.affinity < affGate) {
            t.progress = Math.max(0, t.required - 1)
            bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
            events.push({ npcId, event: 'transition_advanced', from: bond.type, to: t.to })
          } else {
            t.progress = t.required
            t.awaitingCeremony = true
            bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
            events.push({ npcId, event: 'ceremony_ready', from: bond.type, to: 'lover' })
          }
        } else if (rel.affinity < affGate) {
          t.progress = Math.max(0, t.required - 1)
          bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
          events.push({ npcId, event: 'transition_advanced', from: bond.type, to: t.to })
        } else {
          const from = bond.type
          const to = t.to
          if (!isEstablish) pushPastBond(bond.pastBonds, from)
          bond.type = to
          bond.solidity = isEstablish
            ? clampSolidity(Math.min(45, Math.max(22, Math.round(bond.solidity * 0.5 + t.progress * 0.8))))
            : clampSolidity(Math.min(55, Math.max(22, Math.round(bond.solidity * 0.45 + 18))))
          bond.transition = null
          bond.causeTag = deriveCauseTag(state, rel, to, relatedMemories, memory)
          bond.innerView = deriveInnerView(to, bond.solidity, null)
          events.push({ npcId, event: isEstablish ? 'established' : 'transition_completed', from, to })
        }
      } else {
        bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
        events.push({ npcId, event: 'transition_advanced', from: bond.type, to: t.to })
      }
    }
    // 若 bond.transition.to !== effectiveTarget：嚴格鎖定，不切換目標、不破壞原進度條
  }

  return events
}

// ---- 戀人定情／婚禮確立、和解冰釋 & 中止轉變 ----

/** 顯式和解／感化解除敵對（俘虜說服自願入隊、奴隸獲釋轉正、劇情和解時呼叫） */
export function reconcileHostileBond(
  state: GameState,
  npcId: string,
  targetType: BondType = 'comrade',
  causeTag?: string,
): RelationshipBondState | null {
  const rel = state.relationships?.[npcId]
  if (!rel) return null
  const wasHostile = !!rel.bond && isHostileBond(rel.bond.type)
  const savedPastBonds = [...(rel.bond?.pastBonds ?? [])]
  const stored = state.npcs?.[npcId]
  if (stored?.hostile) delete stored.hostile
  const bond = ensureBondState(state, npcId)
  if (!bond) return null
  if (!wasHostile && !isHostileBond(bond.type) && bond.type !== 'acquaintance') return bond

  const safeTarget: BondType = BOND_TYPE_META[targetType] && !isHostileBond(targetType) ? targetType : 'acquaintance'
  // 尊重過往更高階非敵對淵源（pastBonds）：若好感仍滿足該階門檻，冰釋後恢復至對應高階而非抹平降級
  let resolvedTarget: BondType = safeTarget
  const candidatePast: BondType[] = [
    ...savedPastBonds,
    ...bond.pastBonds,
    ...(!isHostileBond(bond.type) ? [bond.type] : []),
  ]
  for (const pb of candidatePast) {
    if (!BOND_TYPE_META[pb] || isHostileBond(pb)) continue
    if (bondTierOf(pb) > bondTierOf(resolvedTarget) && rel.affinity >= completionAffinityGate(pb, false)) {
      resolvedTarget = pb
    }
  }
  if (bond.type !== resolvedTarget) pushPastBond(bond.pastBonds, bond.type)
  bond.pastBonds = bond.pastBonds.filter((b) => b !== resolvedTarget)
  bond.type = resolvedTarget
  bond.transition = null
  bond.solidity = clampSolidity(Math.max(20, Math.min(48, Math.round(Math.max(0, rel.affinity) * 0.75 + 18))))
  bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, state.time.day)
  delete bond.aiRefinedDay
  const relatedMemories = (state.memories ?? []).filter((m) => m.participants.includes(npcId))
  bond.causeTag = causeTag?.trim()
    ? clampCauseTag(causeTag.trim())
    : deriveCauseTag(state, rel, resolvedTarget, relatedMemories)
  bond.innerView = deriveInnerView(resolvedTarget, bond.solidity, null)
  return bond
}

/** 記憶被玩家刪除或編輯後刷新相關 NPC 的羈絆與催化記憶引用 */
export function recomputeBondOnMemoryChange(state: GameState, npcId: string, deletedMemoryId?: string): void {
  const rel = state.relationships?.[npcId]
  if (!rel?.bond) return
  const bond = rel.bond
  if (deletedMemoryId && bond.transition?.catalystMemoryIds?.length) {
    bond.transition.catalystMemoryIds = bond.transition.catalystMemoryIds.filter((id) => id !== deletedMemoryId)
  }
  const stored = state.npcs?.[npcId]
  const relatedMemories = (state.memories ?? []).filter((m) => m.participants.includes(npcId) && !m.faded)
  const remainingBetrayals = relatedMemories.filter(
    (m) => (m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag) === 'betrayal',
  )
  // 若玩家刪掉或修正了唯一／全部誤判背叛記憶，且角色無敵對旗標、好感未達負門檻，立刻解除敵意並重算
  if (isHostileBond(bond.type) && !stored?.hostile && rel.affinity > -12 && remainingBetrayals.length === 0) {
    delete rel.bond
    ensureBondState(state, npcId)
    return
  }
  if (!bond.aiRefinedDay) {
    bond.causeTag = deriveCauseTag(state, rel, bond.type, relatedMemories)
    bond.innerView = deriveInnerView(bond.type, bond.solidity, bond.transition)
  }
}

export function confirmRomanceBond(
  state: GameState,
  npcId: string,
  toSpouse = false,
  ceremonyMemoryId?: string,
): void {
  const rel = state.relationships?.[npcId]
  if (!rel) return
  // 先擷取現有轉變軌道的催化記憶，避免 ensureBondState 因 rel.romance 提前清空 transition
  const existingCatalysts = new Set(rel.bond?.transition?.catalystMemoryIds ?? [])
  const prevType = rel.bond?.type
  const prevSolidity = rel.bond?.solidity

  const bond = ensureBondState(state, npcId)
  if (!bond) return

  const target: BondType = toSpouse ? 'spouse' : 'lover'
  const from = prevType ?? bond.type
  // 嚴格 5 級單調階梯保護：絕不將結髮眷侶(spouse)降回戀人(lover)，也不可覆寫至親家人(kin)
  if (from !== target && !canTransitionBond(from, target)) {
    return
  }
  const catalystIds = new Set([...existingCatalysts, ...(bond.transition?.catalystMemoryIds ?? [])])

  if (from !== target) {
    pushPastBond(bond.pastBonds, from)
  }

  bond.type = target
  bond.transition = null
  const baseSol = prevSolidity ?? bond.solidity
  bond.solidity = toSpouse
    ? clampSolidity(Math.max(78, Math.min(96, baseSol + 20)))
    : clampSolidity(Math.max(58, Math.min(82, baseSol + 16)))
  bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, state.time.day)
  delete bond.aiRefinedDay

  state.flags ??= {}
  delete state.flags[`camp:confess_declined:${npcId}`]
  if (toSpouse) {
    rel.romance = 'spouse'
    state.flags[`camp:spouse:${npcId}`] = true
    state.flags[`camp:lover:${npcId}`] = true
  } else if (rel.romance !== 'spouse') {
    rel.romance = 'lover'
    state.flags[`camp:lover:${npcId}`] = true
  }

  // 僅將催化記憶、既有戀愛記憶或指定的儀式記憶標記為不可磨滅（絕不盲改當天無關戰鬥／交易記憶）
  const relatedMemories = (state.memories ?? []).filter((m) => m.participants.includes(npcId))
  let ceremonyMem: Memory | undefined
  for (const m of relatedMemories) {
    if (catalystIds.has(m.id) || m.bondTag === 'romance' || m.id === ceremonyMemoryId) {
      m.indelible = true
      m.faded = false
    }
    if (m.id === ceremonyMemoryId) {
      m.bondTag = 'romance'
      ceremonyMem = m
    } else if (
      !ceremonyMem &&
      m.time.day === state.time.day &&
      (m.bondTag === 'romance' || RE_ROMANCE_INDELIBLE.test(m.summary ?? ''))
    ) {
      m.bondTag = 'romance'
      m.indelible = true
      m.faded = false
      ceremonyMem = m
    }
  }

  bond.causeTag = deriveCauseTag(state, rel, target, relatedMemories, ceremonyMem)
  bond.innerView = deriveInnerView(target, bond.solidity, null)
}

export function cancelBondTransition(state: GameState, npcId: string): boolean {
  const rel = state.relationships?.[npcId]
  if (!rel?.bond?.transition) return false
  const wasLover = rel.bond.transition.to === 'lover'
  rel.bond.transition = null
  delete rel.bond.aiRefinedDay
  rel.bond.innerView = deriveInnerView(rel.bond.type, rel.bond.solidity, null)
  // 若中止的是戀人轉變，同步消費營地夜話佇列中尚未結算的表白事件，避免當晚長休仍彈表白
  if (wasLover && state.campLog?.length) {
    for (const item of state.campLog) {
      if (item.kind === 'confession' && item.npcId === npcId && !item.consumed) {
        item.consumed = true
      }
    }
  }
  return true
}

// ---- 堅硬程度負面跌幅減免 ----

export function dampenAffinityDeltaBySolidity(
  state: GameState,
  npcId: string,
  delta: number,
  isBetrayal = false,
): number {
  if (delta >= 0 || isBetrayal) return delta
  const bond = ensureBondState(state, npcId)
  if (!bond || !isFormalPositiveBond(bond.type)) return delta

  let reduction = 0
  if (bond.solidity >= 80) reduction = 0.55
  else if (bond.solidity >= 55) reduction = 0.35
  else if (bond.solidity >= 30) reduction = 0.2
  else return delta

  const dampenedMag = Math.max(1, Math.round(Math.abs(delta) * (1 - reduction)))
  return -dampenedMag
}

// ---- 每日自然消退與轉變停滯回退 ----

export function bondDailyDecay(
  state: GameState,
  fromDay: number,
  toDay: number,
): { fadedMemories: number; decayedTransitions: number } {
  const days = Math.max(0, toDay - fromDay)
  if (days === 0) return { fadedMemories: 0, decayedTransitions: 0 }

  let fadedMemories = 0
  let decayedTransitions = 0

  // 收集所有進行中轉變軌道的催化記憶 ID（絕不淡忘正在催化轉變的記憶）
  const activeCatalystIds = new Set<string>()
  for (const rel of Object.values(state.relationships ?? {})) {
    for (const mid of rel.bond?.transition?.catalystMemoryIds ?? []) {
      activeCatalystIds.add(mid)
    }
  }

  // 1. 淺層記憶自然消退：非不可磨滅、未釘選、非催化記憶、日常（importance 1）、超過 10 天，且所有非 pc 參與者仍停在萍水相逢且久未深化／見面
  for (const m of state.memories ?? []) {
    if (m.faded || m.indelible || m.pinned || m.importance !== 1) continue
    if (activeCatalystIds.has(m.id)) continue
    if (toDay - m.time.day < 10) continue

    const others = m.participants.filter((id) => id !== 'pc')
    if (others.length === 0) continue

    const allShallowAcquaintances = others.every((id) => {
      const rel = state.relationships?.[id]
      if (!rel) return true
      const bond = ensureBondState(state, id)
      if (!bond || bond.type !== 'acquaintance' || bond.transition?.awaitingCeremony) return false
      const lastTouch = Math.max(bond.lastDeepenedDay, rel.lastSeen?.time.day ?? 0)
      return toDay - lastTouch >= 10
    })

    if (allShallowAcquaintances) {
      m.faded = true
      fadedMemories++
    }
  }

  // 2. 轉變軌道停滯回退（等待定情儀式的戀人軌道不回退）
  for (const rel of Object.values(state.relationships ?? {})) {
    const bond = rel.bond
    const t = bond?.transition
    if (!bond || !t || t.awaitingCeremony) continue
    if (toDay - t.lastAdvanceDay < 10) continue

    const decayStart = Math.max(fromDay, t.lastAdvanceDay + 9)
    const decayDays = Math.min(days, Math.max(1, toDay - decayStart))
    t.progress = Math.max(0, t.progress - decayDays * 4)
    decayedTransitions++

    if (t.progress <= 0) {
      bond.transition = null
      delete bond.aiRefinedDay
      bond.innerView = deriveInnerView(bond.type, bond.solidity, null)
    } else {
      bond.innerView = deriveInnerView(bond.type, bond.solidity, t)
    }
  }

  return { fadedMemories, decayedTransitions }
}

// ---- 隱性好感度單向敵意同步 ----

export function syncHostileBondFromAffinity(state: GameState, npcId: string): void {
  const rel = state.relationships?.[npcId]
  if (!rel) return
  if (rel.affinity > -12) return

  const bond = ensureBondState(state, npcId)
  if (!bond) return
  const relatedMemories = (state.memories ?? []).filter((m) => m.participants.includes(npcId))

  if (rel.affinity <= -25) {
    if (isFormalPositiveBond(bond.type) && bond.solidity >= 75) {
      // 與規則 A 對齊：高堅硬度正面關係（>= 75）首次跌穿 -25 先裂解為嫌隙宿怨並削弱護盾，避免一步跳級秒成死敵
      pushPastBond(bond.pastBonds, bond.type)
      bond.type = 'rival'
      bond.transition = null
      bond.solidity = clampSolidity(Math.max(25, Math.round(bond.solidity * 0.4)))
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, state.time.day)
      delete bond.aiRefinedDay
      bond.causeTag = deriveCauseTag(state, rel, 'rival', relatedMemories)
      bond.innerView = deriveInnerView('rival', bond.solidity, null)
    } else if (bond.type !== 'enemy') {
      pushPastBond(bond.pastBonds, bond.type)
      bond.type = 'enemy'
      bond.transition = null
      bond.solidity = clampSolidity(Math.max(45, Math.abs(rel.affinity) * 0.9))
      bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, state.time.day)
      delete bond.aiRefinedDay
      bond.causeTag = deriveCauseTag(state, rel, 'enemy', relatedMemories)
      bond.innerView = deriveInnerView('enemy', bond.solidity, null)
    } else {
      bond.transition = null
      bond.solidity = clampSolidity(Math.max(bond.solidity, Math.abs(rel.affinity) * 0.9))
    }
    return
  }

  // -12 ~ -24：原本是萍水相逢或低堅硬正面關係時，單向轉為嫌隙宿怨
  if (bond.type === 'acquaintance' || (isFormalPositiveBond(bond.type) && bond.solidity < 35)) {
    pushPastBond(bond.pastBonds, bond.type)
    bond.type = 'rival'
    bond.transition = null
    bond.solidity = clampSolidity(Math.max(20, Math.min(55, Math.abs(rel.affinity) * 1.5)))
    bond.lastDeepenedDay = Math.max(bond.lastDeepenedDay, state.time.day)
    delete bond.aiRefinedDay
    bond.causeTag = deriveCauseTag(state, rel, 'rival', relatedMemories)
    bond.innerView = deriveInnerView('rival', bond.solidity, null)
  }
}

// ---- UI 查詢：成因記憶時間軸 & 星圖關係網 ----

export function listNpcBondMemories(
  state: GameState,
  npcId: string,
): Array<{ memory: Memory; tag: BondMemoryTag; role: 'core' | 'catalyst' | 'indelible' | 'faded' | 'normal' }> {
  const existingBond = state.relationships?.[npcId]?.bond
  const bond = existingBond && BOND_TYPE_META[existingBond.type] ? existingBond : ensureBondState(state, npcId)
  const catalystIds = new Set(bond?.transition?.catalystMemoryIds ?? [])
  const list = (state.memories ?? [])
    .map((memory, index) => ({ memory, index }))
    .filter(({ memory }) => memory.participants.includes(npcId))
    .sort((a, b) => timeOrder(b.memory.time) - timeOrder(a.memory.time) || b.index - a.index)

  return list.map(({ memory }) => {
    const tag = memory.bondTag ?? classifyMemoryTag(memory.summary, memory.scene).bondTag
    let role: 'core' | 'catalyst' | 'indelible' | 'faded' | 'normal'
    if (memory.faded) {
      role = 'faded'
    } else if (catalystIds.has(memory.id)) {
      role = 'catalyst'
    } else if (memory.indelible || memory.pinned || memory.importance >= 3) {
      role = 'indelible'
    } else if (bond && isCoreTagForBond(tag, bond.type)) {
      role = 'core'
    } else {
      role = 'normal'
    }
    return { memory, tag, role }
  })
}

export function buildBondGraphData(state: GameState): BondGraphData {
  ensureAllBondStates(state)

  const pc = state.party.find((m) => m.isPlayer)
  const player = { id: 'pc' as const, name: pc?.name ?? '主角' }
  const rels = state.relationships ?? {}
  const partyIds = new Set(state.party.filter((m) => !m.isPlayer).map((m) => m.id))
  const reserveIds = new Set((state.campReserve ?? []).filter((m) => !m.isPlayer).map((m) => m.id))
  const memories = state.memories ?? []

  const countsByGroup: Record<BondTypeMeta['group'], number> = {
    intimate: 0,
    comrade: 0,
    noble: 0,
    commerce: 0,
    hostile: 0,
    casual: 0,
  }
  const countsByType: Partial<Record<BondType, number>> = {}
  const awaitingCeremonyIds: string[] = []

  const nodes: BondGraphNode[] = []
  const edges: BondGraphEdge[] = []

  for (const rel of Object.values(rels)) {
    const bond = ensureBondState(state, rel.id)
    if (!bond) continue
    const meta = BOND_TYPE_META[bond.type]
    const tier = solidityTier(bond.solidity)
    const rec = lookupNpcDef(state, rel.id)
    const stored = state.npcs?.[rel.id]

    let memoryCount = 0
    let indelibleCount = 0
    for (const m of memories) {
      if (m.faded || !m.participants.includes(rel.id)) continue
      memoryCount++
      if (m.indelible || m.pinned || m.importance >= 3) indelibleCount++
    }

    countsByGroup[meta.group]++
    countsByType[bond.type] = (countsByType[bond.type] ?? 0) + 1
    if (bond.transition?.awaitingCeremony) awaitingCeremonyIds.push(rel.id)

    nodes.push({
      id: rel.id,
      name: rel.name,
      bondType: bond.type,
      meta,
      solidity: bond.solidity,
      tier,
      ring: meta.ring,
      group: meta.group,
      causeTag: bond.causeTag,
      innerView: bond.innerView,
      pastBonds: [...bond.pastBonds],
      transition: bond.transition ? { ...bond.transition, catalystMemoryIds: [...bond.transition.catalystMemoryIds] } : null,
      inParty: partyIds.has(rel.id),
      inReserve: reserveIds.has(rel.id),
      dead: !!stored?.dead,
      hostile: !!stored?.hostile || isHostileBond(bond.type),
      locationId: stored?.location ?? rec?.location ?? rel.lastSeen?.location,
      faction: rel.faction ?? rec?.faction,
      memoryCount,
      indelibleCount,
      lastSeenDay: rel.lastSeen?.time.day,
      relationship: rel,
    })
  }

  // 內圈優先、同圈依堅硬程度降序
  nodes.sort((a, b) => a.ring - b.ring || b.solidity - a.solidity || a.name.localeCompare(b.name, 'zh-Hant'))

  for (const n of nodes) {
    edges.push({
      id: `pc--${n.id}`,
      from: 'pc',
      to: n.id,
      bondType: n.bondType,
      meta: n.meta,
      solidity: n.solidity,
      strokeWidth: n.tier.strokeWidth,
      lineStyle: n.meta.lineStyle,
      color: n.meta.color,
      glowColor: n.meta.glowColor,
      causeTag: n.causeTag,
      transition: n.transition,
      awaitingCeremony: !!n.transition?.awaitingCeremony,
    })
  }

  // NPC 之間二手人脈連線（來自 toOthers，僅連接同在星圖中的已知節點，雙向去重）
  const secondaryMap = new Map<string, BondGraphSecondaryEdge>()
  for (const rel of Object.values(rels)) {
    for (const [otherId, rawText] of Object.entries(rel.toOthers ?? {})) {
      const label = rawText.trim()
      if (!label || otherId === 'pc' || otherId === rel.id) continue
      const targetRel = rels[otherId]
      if (!targetRel) continue

      const pairKey = rel.id < otherId ? `${rel.id}--${otherId}` : `${otherId}--${rel.id}`
      const existing = secondaryMap.get(pairKey)
      if (existing) {
        if (!existing.label.includes(label) && existing.label.length < 24) {
          existing.label = `${existing.label}／${label}`
        }
        continue
      }
      secondaryMap.set(pairKey, {
        id: pairKey,
        from: rel.id,
        to: otherId,
        fromName: rel.name,
        toName: targetRel.name,
        label,
        bothKnown: true,
      })
    }
  }

  return {
    player,
    nodes,
    edges,
    secondaryEdges: [...secondaryMap.values()],
    countsByGroup,
    countsByType,
    awaitingCeremonyIds,
  }
}

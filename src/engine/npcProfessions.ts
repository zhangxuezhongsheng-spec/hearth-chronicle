// 非冒險者職業分類、嚴格單職業互斥、貴族爵位聚落上限、平民例外交易（漁夫／獵人）與全 NPC 生活技藝請教系統
// 設計原則：以河谷鎮為試點，全數據驅動、無任何循環依賴，可直接輻射至全大陸所有城鎮。

import { itemDef, locationById, setSaveItems, type ItemDef, type Location } from './data'
import { FISH_CATALOG } from './fishing'
import {
  gainLifeSkillXp,
  LIFE_SKILL_DEFS,
  lifeBuyDiscount,
  lifeSkillLevel,
  type LifeGainResult,
  type LifeSkillId,
} from './lifeSkills'
import { hashString, npcKind } from './npcs'
import { pcOf } from './party'
import type { Rng } from './rng'
import { addHours, addItem, commitReport, newReportId } from './state'
import type { GameState, NpcRecord, Report } from './types'

export type NpcProfessionTier = 'slave' | 'commoner' | 'merchant' | 'noble'

export type CommonerProfessionId =
  | 'sailor'
  | 'fisher'
  | 'farmer'
  | 'hunter'
  | 'prostitute'
  | 'soldier'
  | 'performer'
  | 'maid'
  | 'cook'
  | 'mercenary'

export type MerchantProfessionId =
  | 'blacksmith'
  | 'carpenter'
  | 'leatherworker'
  | 'madam'
  | 'jeweler'
  | 'tailor'
  | 'alchemist'
  | 'stall_vendor'
  | 'keeper'

export type NobleRankId = 'knight' | 'baron' | 'viscount' | 'earl' | 'duke'
export type StreetStallKind = 'produce' | 'fish_dried' | 'spice_herb'

export type NpcProfessionId = 'slave' | CommonerProfessionId | MerchantProfessionId | 'noble'

export interface ProfessionDef {
  id: NpcProfessionId
  tier: NpcProfessionTier
  label: string
  icon: string
  /** 是否為固定駐守型（商人階級一律固定駐守並配頭頂翠綠寶石） */
  stationed: boolean
  /** 是否可與玩家直接交易（所有商人＋平民中的漁夫與獵人） */
  canTrade: boolean
  /** 該職業核心對應的生活技能 */
  lifeSkill: LifeSkillId
  /** 該職業的標準請教教學描述 */
  lessonVerb: string
  /** 該職業對應的像素小人立繪 ID */
  spriteId: string
  /** 該職業對應的專屬工作動畫活動說明 */
  workLabel: string
}

export const NOBLE_RANK_ORDER: readonly NobleRankId[] = ['knight', 'baron', 'viscount', 'earl', 'duke']

export const NOBLE_RANK_LABEL: Record<NobleRankId, string> = {
  knight: '騎士',
  baron: '男爵',
  viscount: '子爵',
  earl: '伯爵',
  duke: '公爵',
}

export const NOBLE_RANK_LIFE_LEVEL: Record<NobleRankId, number> = {
  knight: 110,
  baron: 145,
  viscount: 180,
  earl: 215,
  duke: 255,
}

export const COMMONER_PROFESSION_IDS: readonly CommonerProfessionId[] = [
  'sailor',
  'fisher',
  'farmer',
  'hunter',
  'prostitute',
  'soldier',
  'performer',
  'maid',
  'cook',
  'mercenary',
]

export const MERCHANT_PROFESSION_IDS: readonly MerchantProfessionId[] = [
  'blacksmith',
  'carpenter',
  'leatherworker',
  'madam',
  'jeweler',
  'tailor',
  'alchemist',
  'stall_vendor',
  'keeper',
]

export const STREET_STALL_META: Record<
  StreetStallKind,
  {
    kind: StreetStallKind
    stallName: string
    vendorTitle: string
    icon: string
    spriteId: string
    lifeSkill: LifeSkillId
    catalog: readonly string[]
    greetings: readonly string[]
  }
> = {
  produce: {
    kind: 'produce',
    stallName: '鮮菜蔬果攤',
    vendorTitle: '蔬果攤主',
    icon: '🥕',
    spriteId: 'prof_stall_produce',
    lifeSkill: 'gathering_gardening',
    catalog: [
      '新鮮番茄',
      '土雞蛋',
      '嫩綠青菜',
      '新鮮大白菜',
      '甜脆胡蘿蔔',
      '山野土豆',
      '鮮嫩豆腐',
      '森林白蘑菇',
      '嫩雞胸肉',
      '帶皮五花肉',
    ],
    greetings: [
      '今早剛進城的露水青菜和土雞蛋，客官挑兩籃回去下鍋吧！',
      '新鮮番茄、大白菜都在這兒，買回去鐵鍋一炒準香翻整條街！',
    ],
  },
  fish_dried: {
    kind: 'fish_dried',
    stallName: '河鮮乾貨攤',
    vendorTitle: '河鮮攤主',
    icon: '🐟',
    spriteId: 'prof_stall_fish',
    lifeSkill: 'fishing_hunting',
    catalog: [
      '溪流銀魚',
      '河谷肥鱸',
      '金鱗鱒魚',
      '肥美河蝦',
      '飽滿岸礁蟹肉',
      '燻肉',
      '乾糧',
      '粗海鹽',
    ],
    greetings: [
      '剛上岸還在蹦躂的河谷肥鱸和肥美河蝦，慢了就賣光囉！',
      '新鮮水產配上老法燻肉，不論做菜還是出門趕路都頂用！',
    ],
  },
  spice_herb: {
    kind: 'spice_herb',
    stallName: '香草調料攤',
    vendorTitle: '調料攤主',
    icon: '🌿',
    spriteId: 'prof_stall_spice',
    lifeSkill: 'cooking',
    catalog: [
      '粗海鹽',
      '蔥薑蒜束',
      '現磨黑胡椒',
      '釀造果醋',
      '陳釀料酒',
      '火紅辣椒粉',
      '秘製醬油',
      '香草調味包',
      '野生蜂蜜',
      '金黃奶油塊',
    ],
    greetings: [
      '炒菜收尾全靠這把調料！海鹽、黑胡椒、秘製醬油樣樣齊全～',
      '剛曬好的香草束和山野蜂蜜，撒一點進平底鍋味道立刻提一檔！',
    ],
  },
}

export const PROFESSION_DEFS: Record<NpcProfessionId, ProfessionDef> = {
  // ---- 奴隸 ----
  slave: {
    id: 'slave',
    tier: 'slave',
    label: '奴隸',
    icon: '⛓️',
    stationed: false,
    canTrade: false,
    lifeSkill: 'stewardship',
    lessonVerb: '請教雜務與打理技巧',
    spriteId: 'prof_slave',
    workLabel: '搬運雜物與侍奉勞作',
  },

  // ---- 平民（10 種嚴格互斥基礎職能；僅漁夫與獵人可交易） ----
  sailor: {
    id: 'sailor',
    tier: 'commoner',
    label: '水手',
    icon: '⚓',
    stationed: false,
    canTrade: false,
    lifeSkill: 'survival',
    lessonVerb: '請教繩結、水文與行船經驗',
    spriteId: 'prof_sailor',
    workLabel: '在碼頭岸邊拉纜搬貨',
  },
  fisher: {
    id: 'fisher',
    tier: 'commoner',
    label: '漁夫',
    icon: '🎣',
    stationed: false,
    canTrade: true,
    lifeSkill: 'fishing_hunting',
    lessonVerb: '請教甩竿垂釣與識水尋魚',
    spriteId: 'prof_fisher',
    workLabel: '在河岸靜心甩竿垂釣',
  },
  farmer: {
    id: 'farmer',
    tier: 'commoner',
    label: '農民',
    icon: '🌾',
    stationed: false,
    canTrade: false,
    lifeSkill: 'gathering_gardening',
    lessonVerb: '請教農作耕種與辨識蔬果草木',
    spriteId: 'prof_farmer',
    workLabel: '在田壟菜地揮鋤整土',
  },
  hunter: {
    id: 'hunter',
    tier: 'commoner',
    label: '獵人',
    icon: '🏹',
    stationed: false,
    canTrade: true,
    lifeSkill: 'fishing_hunting',
    lessonVerb: '請教尋蹤辨跡與拉弓射獵',
    spriteId: 'prof_hunter',
    workLabel: '辨認足跡並張弓巡獵',
  },
  prostitute: {
    id: 'prostitute',
    tier: 'commoner',
    label: '娼妓',
    icon: '💋',
    stationed: false,
    canTrade: false,
    lifeSkill: 'etiquette_allure',
    lessonVerb: '請教風月儀態與察言觀色',
    spriteId: 'prof_prostitute',
    workLabel: '輕搖團扇款待賓客',
  },
  soldier: {
    id: 'soldier',
    tier: 'commoner',
    label: '士兵',
    icon: '🛡️',
    stationed: false,
    canTrade: false,
    lifeSkill: 'survival',
    lessonVerb: '請教巡防警戒與軍旅整裝',
    spriteId: 'prof_soldier',
    workLabel: '執戟值守並警戒巡視',
  },
  performer: {
    id: 'performer',
    tier: 'commoner',
    label: '藝人',
    icon: '🎵',
    stationed: false,
    canTrade: false,
    lifeSkill: 'social_street',
    lessonVerb: '請教彈唱說書與市井交際',
    spriteId: 'prof_performer',
    workLabel: '在街頭撥弦彈唱賣藝',
  },
  maid: {
    id: 'maid',
    tier: 'commoner',
    label: '侍女',
    icon: '🧹',
    stationed: false,
    canTrade: false,
    lifeSkill: 'stewardship',
    lessonVerb: '請教家務打理與客棧照料',
    spriteId: 'prof_maid',
    workLabel: '灑掃庭除與端茶送水',
  },
  cook: {
    id: 'cook',
    tier: 'commoner',
    label: '廚師',
    icon: '🍳',
    stationed: false,
    canTrade: false,
    lifeSkill: 'cooking',
    lessonVerb: '請教火候掌控與顛鍋調味',
    spriteId: 'prof_cook',
    workLabel: '在後廚顛鍋翻炒與熬湯',
  },
  mercenary: {
    id: 'mercenary',
    tier: 'commoner',
    label: '傭兵',
    icon: '⚔️',
    stationed: false,
    canTrade: false,
    lifeSkill: 'survival',
    lessonVerb: '請教野外紮營與磨刃保養',
    spriteId: 'prof_mercenary',
    workLabel: '磨拭佩劍並演練戰技',
  },

  // ---- 商人（一律為固定駐守型 NPC，頭頂懸浮綠寶石，一定具備交易能力） ----
  blacksmith: {
    id: 'blacksmith',
    tier: 'merchant',
    label: '鐵匠',
    icon: '⚒️',
    stationed: true,
    canTrade: true,
    lifeSkill: 'forging',
    lessonVerb: '請教打鐵淬火與金屬鍛造',
    spriteId: 'prof_blacksmith',
    workLabel: '舉錘敲打爐火中的精鐵',
  },
  carpenter: {
    id: 'carpenter',
    tier: 'merchant',
    label: '木匠',
    icon: '🪚',
    stationed: true,
    canTrade: true,
    lifeSkill: 'forging',
    lessonVerb: '請教鋸木刨料與榫卯木工',
    spriteId: 'prof_carpenter',
    workLabel: '在木工坊鋸板鑿榫',
  },
  leatherworker: {
    id: 'leatherworker',
    tier: 'merchant',
    label: '皮匠',
    icon: '🪡',
    stationed: true,
    canTrade: true,
    lifeSkill: 'tailoring_jewel',
    lessonVerb: '請教鞣皮打孔與皮甲縫製',
    spriteId: 'prof_leatherworker',
    workLabel: '打孔縫製精細皮具',
  },
  madam: {
    id: 'madam',
    tier: 'merchant',
    label: '老鴇',
    icon: '🌹',
    stationed: true,
    canTrade: true,
    lifeSkill: 'etiquette_allure',
    lessonVerb: '請教風月禮儀與待客手腕',
    spriteId: 'prof_madam',
    workLabel: '執扇迎客與核對名冊帳簿',
  },
  jeweler: {
    id: 'jeweler',
    tier: 'merchant',
    label: '珠寶匠',
    icon: '💎',
    stationed: true,
    canTrade: true,
    lifeSkill: 'tailoring_jewel',
    lessonVerb: '請教寶石鑑定與金銀鑲嵌',
    spriteId: 'prof_jeweler',
    workLabel: '執放大鏡細查寶石切面',
  },
  tailor: {
    id: 'tailor',
    tier: 'merchant',
    label: '裁縫',
    icon: '✂️',
    stationed: true,
    canTrade: true,
    lifeSkill: 'tailoring_jewel',
    lessonVerb: '請教量體裁衣與飛針走線',
    spriteId: 'prof_tailor',
    workLabel: '執剪裁布並飛針縫紉',
  },
  alchemist: {
    id: 'alchemist',
    tier: 'merchant',
    label: '煉金術士',
    icon: '⚗️',
    stationed: true,
    canTrade: true,
    lifeSkill: 'alchemy_brewing',
    lessonVerb: '請教草藥配比與坩堝煉製',
    spriteId: 'prof_alchemist',
    workLabel: '傾注藥液並熬製魔藥',
  },
  stall_vendor: {
    id: 'stall_vendor',
    tier: 'merchant',
    label: '街邊攤主',
    icon: '🧺',
    stationed: true,
    canTrade: true,
    lifeSkill: 'trading',
    lessonVerb: '請教挑貨辨鮮與市集議價',
    spriteId: 'prof_stall_produce',
    workLabel: '在街邊攤位理貨吆喝',
  },
  keeper: {
    id: 'keeper',
    tier: 'merchant',
    label: '駐守掌櫃',
    icon: '🏪',
    stationed: true,
    canTrade: true,
    lifeSkill: 'trading',
    lessonVerb: '請教帳目盤點與商貿門道',
    spriteId: 'prof_keeper',
    workLabel: '在櫃台撥算盤迎來送往',
  },

  // ---- 貴族（五階爵位：騎士／男爵／子爵／伯爵／公爵；人數最少且受聚落等級封頂） ----
  noble: {
    id: 'noble',
    tier: 'noble',
    label: '貴族',
    icon: '👑',
    stationed: false,
    canTrade: false,
    lifeSkill: 'etiquette_allure',
    lessonVerb: '請教貴族宮廷禮儀與談吐風度',
    spriteId: 'prof_noble_baron',
    workLabel: '舉杯品茗並審閱紋章文書',
  },
}

/** 所有會互相衝突的舊／新職業身分標籤；套用單一職業時一律清空衝突項 */
const ALL_CONFLICTING_PROFESSION_TAGS = new Set<string>([
  'slave',
  'commoner',
  'merchant',
  'noble',
  'royal',
  'sailor',
  'fisher',
  'farmer',
  'hunter',
  'prostitute',
  'soldier',
  'guard',
  'watchman',
  'performer',
  'maid',
  'cook',
  'mercenary',
  'blacksmith',
  'carpenter',
  'leatherworker',
  'madam',
  'jeweler',
  'tailor',
  'alchemist',
  'stall_vendor',
  'keeper',
  'priest',
  'bishop',
  'scholar',
  'thief',
  'smuggler',
  'traveler',
])

const BUILDING_SPOT_TO_MERCHANT_PROF: Record<string, MerchantProfessionId> = {
  smithy: 'blacksmith',
  carver: 'carpenter',
  carpenter: 'carpenter',
  cobbler: 'leatherworker',
  leatherworker: 'leatherworker',
  brothel: 'madam',
  jeweler: 'jeweler',
  tailor: 'tailor',
  apothecary: 'alchemist',
  magic: 'alchemist',
  stall: 'stall_vendor',
}

/** 依功能建築格型／店種對應專屬駐守商人職業 */
export function merchantProfessionForSpot(spot?: string, shopType?: string): MerchantProfessionId {
  const key = (spot ?? shopType ?? '').toLowerCase()
  if (key in BUILDING_SPOT_TO_MERCHANT_PROF) {
    return BUILDING_SPOT_TO_MERCHANT_PROF[key]!
  }
  if (shopType && shopType in BUILDING_SPOT_TO_MERCHANT_PROF) {
    return BUILDING_SPOT_TO_MERCHANT_PROF[shopType]!
  }
  return 'keeper'
}

/** 依聚落規模決定最高允許出現的貴族爵位（河谷鎮屬 town，最多只能出現男爵！） */
export function maxNobleRankForLocation(loc: Pick<Location, 'type' | 'id'> | string | undefined): NobleRankId {
  const type = typeof loc === 'string' ? locationById(loc)?.type : loc?.type
  switch (type) {
    case 'village':
    case 'outpost':
      return 'knight'
    case 'town':
      return 'baron'
    case 'port':
    case 'fortress':
      return 'viscount'
    case 'city':
      return 'earl'
    case 'capital':
      return 'duke'
    default:
      return 'baron'
  }
}

/** 在該聚落上限內抽取一位貴族爵位（愈高階愈罕見） */
export function pickNobleRankForLocation(rng: Rng, loc: Pick<Location, 'type' | 'id'>): NobleRankId {
  const cap = maxNobleRankForLocation(loc)
  const capIdx = NOBLE_RANK_ORDER.indexOf(cap)
  const allowed = NOBLE_RANK_ORDER.slice(0, Math.max(0, capIdx) + 1)
  // 權重：低階較常見，最高上限爵位罕見
  const weights = [45, 30, 15, 7, 3].slice(0, allowed.length)
  const total = weights.reduce((a, b) => a + b, 0)
  let roll = rng.next() * total
  for (let i = 0; i < allowed.length; i++) {
    roll -= weights[i]!
    if (roll <= 0) return allowed[i]!
  }
  return allowed[0]!
}

/** 判斷角色是否為固定駐守類 NPC（全城鎮統一驅動頭頂翠綠寶石標記） */
export function isStationedNpc(
  rec: Pick<NpcRecord, 'id' | 'stationed' | 'facilityStaff' | 'keeper' | 'profession' | 'spot' | 'stallKind'> | undefined,
): boolean {
  if (!rec) return false
  if (rec.stationed || rec.facilityStaff || rec.keeper || rec.stallKind) return true
  if (rec.id === 'npc_greta_silverscale') return true
  if (/^(keeper|clerk|staff|mch)_/.test(rec.id)) return true
  if (rec.profession && rec.profession in PROFESSION_DEFS) {
    return PROFESSION_DEFS[rec.profession as NpcProfessionId].stationed
  }
  return false
}

/** 從任意 NPC（含舊存檔）推導出嚴格單一的職業 ID；冒險者回傳 'adventurer' */
export function resolveNpcProfession(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'profession' | 'tags' | 'occupation' | 'keeper' | 'facilityStaff' | 'stationed' | 'spot' | 'stallKind' | 'nobleRank'>,
): NpcProfessionId | 'adventurer' {
  if (rec.profession && rec.profession in PROFESSION_DEFS) {
    return rec.profession as NpcProfessionId
  }
  if (rec.stallKind || rec.spot === 'stall') return 'stall_vendor'
  if (rec.id === 'npc_greta_silverscale') return 'keeper'
  if (isStationedNpc(rec)) {
    return merchantProfessionForSpot(rec.spot, rec.keeper)
  }
  const tags = new Set(rec.tags ?? [])
  const occ = rec.occupation ?? ''

  // 孩童不強制冒險者或商人
  if (tags.has('slave')) return 'slave'
  if (rec.nobleRank || tags.has('noble') || tags.has('royal')) return 'noble'
  if (npcKind(rec as NpcRecord) === 'adventurer') return 'adventurer'

  // 商人類（非冒險者且標了 merchant / 工匠標籤）
  if (tags.has('blacksmith') || occ.includes('鐵匠') || occ.includes('鍛造')) return 'blacksmith'
  if (tags.has('carpenter') || occ.includes('木匠')) return 'carpenter'
  if (tags.has('leatherworker') || occ.includes('皮匠') || occ.includes('鞋匠')) return 'leatherworker'
  if (tags.has('jeweler') || occ.includes('珠寶') || occ.includes('飾品')) return 'jeweler'
  if (tags.has('tailor') || occ.includes('裁縫') || occ.includes('織布')) return 'tailor'
  if (tags.has('alchemist') || occ.includes('煉金') || occ.includes('藥師') || occ.includes('藥草')) return 'alchemist'
  if (tags.has('prostitute') && tags.has('merchant')) return 'madam'
  if (tags.has('merchant') || occ.includes('商') || occ.includes('掌櫃') || occ.includes('店主') || occ.includes('攤主')) return 'keeper'

  // 平民 10 種互斥職能
  if (tags.has('fisher') || occ.includes('漁') || occ.includes('釣')) return 'fisher'
  if (tags.has('hunter') || occ.includes('獵')) return 'hunter'
  if (tags.has('sailor') || occ.includes('水手') || occ.includes('船夫') || occ.includes('擺渡')) return 'sailor'
  if (tags.has('farmer') || occ.includes('農') || occ.includes('園丁') || occ.includes('菜')) return 'farmer'
  if (tags.has('prostitute') || occ.includes('娼') || occ.includes('花娘') || occ.includes('舞孃')) return 'prostitute'
  if (tags.has('soldier') || tags.has('guard') || occ.includes('兵') || occ.includes('衛') || occ.includes('守橋') || occ.includes('更夫')) return 'soldier'
  if (tags.has('performer') || occ.includes('藝') || occ.includes('樂師') || occ.includes('吟遊') || occ.includes('雜耍')) return 'performer'
  if (tags.has('maid') || occ.includes('侍女') || occ.includes('女僕') || occ.includes('幫傭') || occ.includes('洗碗')) return 'maid'
  if (tags.has('cook') || occ.includes('廚') || occ.includes('麵包') || occ.includes('肉鋪') || occ.includes('釀酒')) return 'cook'
  if (tags.has('mercenary') || occ.includes('傭兵') || occ.includes('保鏢') || occ.includes('護衛')) return 'mercenary'

  // 預設依穩定雜湊分派到基礎平民職能（避免舊存檔出現空白「普通人」）
  const fallbackPool: readonly CommonerProfessionId[] = ['farmer', 'maid', 'cook', 'performer', 'sailor', 'soldier']
  return fallbackPool[hashString(rec.id) % fallbackPool.length]!
}

/**
 * 強制套用嚴格單一職業（不同職業間徹底互斥）：
 * 成為某個職業後立刻剝離所有其他衝突職業標籤，絕不會出現雙重職業。
 */
export function enforceSingleProfession(
  rec: NpcRecord,
  profession: NpcProfessionId,
  opts?: {
    nobleRank?: NobleRankId
    stallKind?: StreetStallKind
    spot?: string
    shopType?: string
    homeArea?: string
    occupation?: string
  },
): NpcRecord {
  const def = PROFESSION_DEFS[profession]
  // 孩童保護：不強轉為商人或冒險者
  if (rec.tags?.includes('child') && def.tier === 'merchant') {
    return rec
  }

  rec.kind = 'commoner'
  rec.class = ''
  rec.profession = profession

  // 只保留非職業性質的品格／狀態標籤（如 good / villain / child），剝離所有互斥職業標籤
  const preserved = (rec.tags ?? []).filter((t) => !ALL_CONFLICTING_PROFESSION_TAGS.has(t))

  if (def.tier === 'merchant') {
    rec.stationed = true
    rec.facilityStaff = true
    if (opts?.spot) rec.spot = opts.spot
    if (opts?.shopType) rec.keeper = opts.shopType
    if (opts?.homeArea) rec.homeArea = opts.homeArea
    if (profession === 'stall_vendor') {
      rec.stallKind = opts?.stallKind ?? rec.stallKind ?? 'produce'
      rec.spot = 'stall'
      rec.occupation = opts?.occupation ?? STREET_STALL_META[rec.stallKind].vendorTitle
    } else {
      delete rec.stallKind
      rec.occupation = opts?.occupation ?? def.label
    }
    delete rec.nobleRank
    delete rec.haunts
    preserved.push('merchant')
  } else if (def.tier === 'noble') {
    rec.stationed = false
    rec.facilityStaff = false
    delete rec.keeper
    delete rec.stallKind
    const locCap = maxNobleRankForLocation(rec.location)
    const capIdx = NOBLE_RANK_ORDER.indexOf(locCap)
    const desired = opts?.nobleRank ?? rec.nobleRank ?? 'knight'
    const desiredIdx = NOBLE_RANK_ORDER.indexOf(desired)
    rec.nobleRank = NOBLE_RANK_ORDER[Math.min(Math.max(0, desiredIdx), capIdx)]!
    rec.occupation = opts?.occupation ?? NOBLE_RANK_LABEL[rec.nobleRank]
    preserved.push('noble')
  } else if (def.tier === 'slave') {
    rec.stationed = false
    rec.facilityStaff = false
    delete rec.keeper
    delete rec.nobleRank
    delete rec.stallKind
    rec.occupation = opts?.occupation ?? '奴隸'
    preserved.push('slave')
  } else {
    // commoner（10 種基礎職能）
    rec.stationed = false
    rec.facilityStaff = false
    delete rec.keeper
    delete rec.nobleRank
    delete rec.stallKind
    rec.occupation = opts?.occupation ?? def.label
    preserved.push(profession)
  }

  rec.tags = [...new Set(preserved)]
  return rec
}

/** 判斷該 NPC 是否可以與玩家直接進行交易（所有商人階級＋平民中的漁夫與獵人） */
export function canNpcTrade(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'profession' | 'tags' | 'occupation' | 'keeper' | 'facilityStaff' | 'stationed' | 'spot' | 'stallKind' | 'nobleRank' | 'hostile' | 'dead'> | undefined,
): boolean {
  if (!rec || rec.hostile || rec.dead) return false
  const prof = resolveNpcProfession(rec)
  if (prof === 'adventurer') return false
  return PROFESSION_DEFS[prof].canTrade
}

/** 取得該 NPC 的顯示職業徽章資訊（供 UI 與對話面板使用） */
export function npcProfessionBadge(rec: NpcRecord): {
  profession: NpcProfessionId | 'adventurer'
  tier: NpcProfessionTier | 'adventurer'
  label: string
  icon: string
  isStationed: boolean
  canTrade: boolean
  nobleRank?: NobleRankId
  stallKind?: StreetStallKind
} {
  const prof = resolveNpcProfession(rec)
  const stationed = isStationedNpc(rec)
  if (prof === 'adventurer') {
    return {
      profession: 'adventurer',
      tier: 'adventurer',
      label: '冒險者',
      icon: '⚔️',
      isStationed: stationed,
      canTrade: false,
    }
  }
  const def = PROFESSION_DEFS[prof]
  let label = def.label
  let icon = def.icon
  if (prof === 'noble') {
    const rank = rec.nobleRank ?? 'knight'
    label = `貴族・${NOBLE_RANK_LABEL[rank]}`
  } else if (prof === 'stall_vendor') {
    const sk = rec.stallKind ?? 'produce'
    label = STREET_STALL_META[sk].vendorTitle
    icon = STREET_STALL_META[sk].icon
  } else if (prof === 'keeper' && rec.occupation && rec.occupation !== '商人') {
    label = rec.occupation
  }
  return {
    profession: prof,
    tier: def.tier,
    label,
    icon,
    isStationed: stationed,
    canTrade: def.canTrade,
    ...(prof === 'noble' ? { nobleRank: rec.nobleRank ?? 'knight' } : {}),
    ...(prof === 'stall_vendor' ? { stallKind: rec.stallKind ?? 'produce' } : {}),
  }
}

/** 該職業對應的像素小人立繪 ID（僅針對非冒險者／無專屬立繪的職業小人） */
export function professionSpriteIdFor(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'profession' | 'tags' | 'occupation' | 'keeper' | 'facilityStaff' | 'stationed' | 'spot' | 'stallKind' | 'nobleRank'>,
): string | undefined {
  const prof = resolveNpcProfession(rec)
  if (prof === 'adventurer') return undefined
  if (prof === 'stall_vendor') {
    const sk: StreetStallKind = rec.stallKind ?? 'produce'
    return STREET_STALL_META[sk].spriteId
  }
  return PROFESSION_DEFS[prof].spriteId
}

// ---- 平民例外交易：漁夫（鮮魚漁獲）＆獵人（野味獸皮） ----

export interface CommonerTradeGood {
  name: string
  priceCc: number
  desc: string
  owned: number
}

const FISHER_GOODS: readonly string[] = [
  '溪流銀魚',
  '河谷肥鱸',
  '金鱗鱒魚',
  '肥美河蝦',
  '飽滿岸礁蟹肉',
  '粗海鹽',
]

const HUNTER_GOODS: readonly string[] = [
  '生肉',
  '油花野豬腩肉',
  '霜雪狼腱子肉',
  '風暴鷹嫩胸肉',
  '燻肉',
  '狼皮',
  '鞣製皮革',
  '黑木箭矢',
  '藥草',
]

function ensureCatalogItemDef(state: GameState, name: string): ItemDef | undefined {
  const existing = itemDef(name)
  if (existing) return existing
  const fish = FISH_CATALOG.find((f) => f.name === name)
  if (fish) {
    const def: ItemDef = {
      name: fish.name,
      category: 'food',
      price_cc: fish.price,
      tags: ['fish', 'ingredient'],
      desc: fish.desc,
    }
    state.inventions ??= {}
    state.inventions[fish.name] = def
    setSaveItems(Object.values(state.inventions))
    return def
  }
  return undefined
}

function catalogPriceAndDesc(name: string): { price: number; desc: string } | undefined {
  const def = itemDef(name)
  if (def) return { price: def.price_cc ?? 6, desc: def.desc ?? '新鮮的在地貨品。' }
  const fish = FISH_CATALOG.find((f) => f.name === name)
  if (fish) return { price: fish.price, desc: fish.desc }
  return undefined
}

/** 列出平民漁夫／獵人隨身可交易的新鮮貨物（其他平民一律回傳空陣列） */
export function listCommonerTradeGoods(state: GameState, rec: NpcRecord): CommonerTradeGood[] {
  const prof = resolveNpcProfession(rec)
  if (prof !== 'fisher' && prof !== 'hunter') return []
  const pool = prof === 'fisher' ? FISHER_GOODS : HUNTER_GOODS
  const disc = lifeBuyDiscount(state, true)
  const out: CommonerTradeGood[] = []
  for (const name of pool) {
    const info = catalogPriceAndDesc(name)
    if (!info) continue
    const owned = state.inventory.find((i) => i.name === name)?.qty ?? 0
    out.push({
      name,
      priceCc: Math.max(1, Math.round(info.price * (1 - disc))),
      desc: info.desc,
      owned,
    })
  }
  return out
}

/** 向平民漁夫或獵人直接購買漁獲／野味 */
export function buyFromCommonerTrader(
  state: GameState,
  rec: NpcRecord,
  itemName: string,
  qty = 1,
): { ok: boolean; error?: string; totalCost?: number; report?: Report } {
  const prof = resolveNpcProfession(rec)
  if (prof !== 'fisher' && prof !== 'hunter') {
    return { ok: false, error: `${rec.name}是一般平民，並不做買賣交易。` }
  }
  if (rec.hostile || rec.dead) return { ok: false, error: `${rec.name}現在無法交易。` }
  const goods = listCommonerTradeGoods(state, rec)
  const entry = goods.find((g) => g.name === itemName)
  if (!entry) return { ok: false, error: `${rec.name}手邊沒有這項貨品。` }
  const count = Math.max(1, Math.floor(qty))
  const totalCost = entry.priceCc * count
  if (state.money_cc < totalCost) {
    return { ok: false, error: `白鸛不足（需要 ${totalCost} 白鸛，目前只有 ${state.money_cc} 白鸛）。` }
  }

  ensureCatalogItemDef(state, itemName)
  state.money_cc -= totalCost
  addItem(state.inventory, itemName, count)

  const now = { ...state.time }
  const loc = locationById(state.location)
  const roleLabel = prof === 'fisher' ? '漁夫' : '獵人'
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・向${roleLabel}直購` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `向${roleLabel}${rec.name}直接買下【${itemName}】×${count}（花費 ${totalCost} 白鸛）。`,
    },
    changes: { money: -totalCost, items: { gained: [{ name: itemName, qty: count, owner: 'pc' }] } },
    story_hooks: [],
  }
  gainLifeSkillXp(pcOf(state), 'trading', Math.min(14, Math.max(3, Math.round(totalCost / 6))), { actionTier: 1 })
  commitReport(state, report)
  return { ok: true, totalCost, report }
}

// ---- 全 NPC 通用功能：向任意 NPC 請教學習生活技能（低於對方熟練度才有效，熟練度越高經驗越低） ----

export interface NpcLifeSkillProfile {
  skillId: LifeSkillId
  skillName: string
  skillIcon: string
  level: number
  lessonVerb: string
}

const ADVENTURER_CLASS_LIFE_SKILL: Record<string, LifeSkillId> = {
  fighter: 'forging',
  barbarian: 'survival',
  ranger: 'fishing_hunting',
  rogue: 'social_street',
  bard: 'social_street',
  wizard: 'alchemy_brewing',
  sorcerer: 'alchemy_brewing',
  warlock: 'alchemy_brewing',
  alchemist: 'alchemy_brewing',
  cleric: 'stewardship',
  paladin: 'etiquette_allure',
  druid: 'gathering_gardening',
  monk: 'survival',
}

const KEEPER_SPOT_LIFE_SKILL: Record<string, LifeSkillId> = {
  tavern: 'cooking',
  bakery: 'cooking',
  butcher: 'cooking',
  inn: 'stewardship',
  bank: 'trading',
  shop: 'trading',
  general: 'trading',
  guild: 'social_street',
  informant: 'social_street',
  temple: 'stewardship',
  stable: 'survival',
  gate: 'survival',
  bathhouse: 'etiquette_allure',
  tattoo: 'etiquette_allure',
  smithy: 'forging',
  carver: 'forging',
  tailor: 'tailoring_jewel',
  jeweler: 'tailoring_jewel',
  cobbler: 'tailoring_jewel',
  apothecary: 'alchemy_brewing',
  magic: 'alchemy_brewing',
  brothel: 'etiquette_allure',
}

/** 推導任意 NPC 精通的生活技能與熟練度（0～300），全大陸所有 NPC 皆有教導價值 */
export function npcLifeSkillProfile(rec: NpcRecord): NpcLifeSkillProfile {
  if (rec.lifeSkill && rec.lifeSkill.id in LIFE_SKILL_DEFS) {
    const id = rec.lifeSkill.id as LifeSkillId
    const def = LIFE_SKILL_DEFS[id]
    return {
      skillId: id,
      skillName: def.name,
      skillIcon: def.icon,
      level: Math.max(20, Math.min(290, Math.round(rec.lifeSkill.level))),
      lessonVerb: `向${rec.name}請教${def.name}心得`,
    }
  }

  const prof = resolveNpcProfession(rec)
  const lv = Math.max(1, rec.level ?? 1)
  const jitter = (hashString(`${rec.id}:life_lv`) % 26) - 8 // -8..+17 的個體資歷差異

  if (prof === 'adventurer') {
    const sid: LifeSkillId = ADVENTURER_CLASS_LIFE_SKILL[(rec.class ?? '').toLowerCase()] ?? 'survival'
    const def = LIFE_SKILL_DEFS[sid]
    const skillLv = Math.max(45, Math.min(275, 55 + lv * 18 + jitter))
    return {
      skillId: sid,
      skillName: def.name,
      skillIcon: def.icon,
      level: skillLv,
      lessonVerb: `請教冒險途中的${def.name}訣竅`,
    }
  }

  const pDef = PROFESSION_DEFS[prof]
  let sid: LifeSkillId = pDef.lifeSkill
  if (prof === 'keeper') {
    const spotKey = (rec.spot ?? rec.keeper ?? '').toLowerCase()
    if (spotKey in KEEPER_SPOT_LIFE_SKILL) sid = KEEPER_SPOT_LIFE_SKILL[spotKey]!
  } else if (prof === 'stall_vendor') {
    const sk = rec.stallKind ?? 'produce'
    sid = STREET_STALL_META[sk].lifeSkill
  }

  let baseLevel = 90 + lv * 15
  if (pDef.tier === 'merchant') {
    baseLevel = 125 + lv * 20
  } else if (pDef.tier === 'noble') {
    const rank = rec.nobleRank ?? 'knight'
    baseLevel = NOBLE_RANK_LIFE_LEVEL[rank]
  } else if (pDef.tier === 'slave') {
    baseLevel = 65 + lv * 10
  } else {
    baseLevel = 85 + lv * 16
  }

  const def = LIFE_SKILL_DEFS[sid]
  return {
    skillId: sid,
    skillName: def.name,
    skillIcon: def.icon,
    level: Math.max(40, Math.min(285, baseLevel + jitter)),
    lessonVerb: pDef.lessonVerb,
  }
}

/**
 * 計算向 NPC 請教生活技能可獲得的基礎經驗值：
 * - 嚴格門檻：玩家熟練度 >= NPC 熟練度時回傳 0（無法學到新東西）；
 * - 雙重遞減：玩家自身熟練度越高、且與 NPC 差距越小，單次請教獲得的經驗越少！
 */
export function estimateNpcTeachXp(pcLevel: number, npcLevel: number): number {
  if (pcLevel >= npcLevel) return 0
  const gap = npcLevel - pcLevel
  const levelDecay = 1 / (1 + Math.max(0, pcLevel) / 70)
  const gapFactor = Math.min(1, Math.sqrt(gap / 60))
  return Math.max(2, Math.round(54 * levelDecay * gapFactor))
}

function teachCooldownFlag(day: number, npcId: string): string {
  return `npc_teach_d${day}_${npcId}`
}

export interface LearnCheckResult {
  ok: boolean
  reason?: string
  profile: NpcLifeSkillProfile
  pcLevel: number
  estimatedXp: number
  alreadyLearnedToday: boolean
}

/** 檢查玩家目前能否向該 NPC 請教其生活技能 */
export function canLearnLifeSkillFrom(state: GameState, rec: NpcRecord): LearnCheckResult {
  const profile = npcLifeSkillProfile(rec)
  const pc = pcOf(state)
  const pcLevel = lifeSkillLevel(pc, profile.skillId)
  const alreadyLearnedToday = !!state.flags?.[teachCooldownFlag(state.time.day, rec.id)]
  const estimatedXp = estimateNpcTeachXp(pcLevel, profile.level)

  if (rec.dead || rec.hostile) {
    return { ok: false, reason: `${rec.name}現在不會指點你。`, profile, pcLevel, estimatedXp: 0, alreadyLearnedToday }
  }
  if (pcLevel >= profile.level) {
    return {
      ok: false,
      reason: `你的「${profile.skillName}」（Lv.${pcLevel}）已不低於${rec.name}（Lv.${profile.level}），已無法從對方身上學到更多了。`,
      profile,
      pcLevel,
      estimatedXp: 0,
      alreadyLearnedToday,
    }
  }
  if (alreadyLearnedToday) {
    return {
      ok: false,
      reason: `今天已經向${rec.name}請教過「${profile.skillName}」了，明天再來吧。`,
      profile,
      pcLevel,
      estimatedXp,
      alreadyLearnedToday,
    }
  }
  return { ok: true, profile, pcLevel, estimatedXp, alreadyLearnedToday }
}

export interface LearnFromNpcResult {
  ok: boolean
  error?: string
  profile: NpcLifeSkillProfile
  gain?: LifeGainResult
  summary?: string
  report?: Report
}

/** 向任意 NPC 請教其專長生活技能（耗時 1 小時，獲得隨玩家熟練度遞減的經驗值） */
export function learnLifeSkillFromNpc(state: GameState, rec: NpcRecord): LearnFromNpcResult {
  const check = canLearnLifeSkillFrom(state, rec)
  if (!check.ok) {
    return { ok: false, error: check.reason, profile: check.profile }
  }
  const pc = pcOf(state)
  const rawXp = check.estimatedXp
  // actionTier 對齊對方熟練度檔位，確保低階懲罰只針對高於 NPC 檔位的情境（不覆寫遞減曲線）
  const mentorTier = Math.max(1, Math.min(6, Math.ceil(check.profile.level / 50)))
  const gain = gainLifeSkillXp(pc, check.profile.skillId, rawXp, { actionTier: mentorTier })

  state.flags ??= {}
  state.flags[teachCooldownFlag(state.time.day, rec.id)] = true

  const start = { ...state.time }
  const end = addHours(start, 1)
  state.time = end

  const loc = locationById(state.location)
  const lvNote = gain.leveledUp ? `（熟練度升至 Lv.${gain.afterLevel}！）` : `（目前 Lv.${gain.afterLevel}）`
  const summary = `${pc.name}向${rec.name}${check.profile.lessonVerb}，獲得「${check.profile.skillName}」經驗 +${gain.gainedXp}${lvNote}`

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start, end },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・請教技藝` },
    party: [],
    timeline: [],
    outcome: { result: 'success', summary },
    changes: {},
    story_hooks: [],
  }
  commitReport(state, report)

  return { ok: true, profile: check.profile, gain, summary, report }
}

/** 依聚落類型與職業分佈，為新生成的非冒險者居民分配嚴格單一的職業（含貴族稀缺度與上限） */
export function pickGeneratedCivilianProfession(
  rng: Rng,
  loc: Pick<Location, 'id' | 'type'>,
  existingNobleCount: number,
  existingSlaveCount: number,
): { profession: NpcProfessionId; nobleRank?: NobleRankId } {
  // 貴族人數最少：村鎮（含河谷鎮）最多 1～2 位，大城最多 3～5 位
  const nobleCapCount = loc.type === 'capital' ? 5 : loc.type === 'city' ? 3 : loc.type === 'town' || loc.type === 'port' ? 2 : 1
  const slaveCapCount = loc.type === 'capital' || loc.type === 'city' ? 3 : 1

  const roll = rng.next()
  if (existingNobleCount < nobleCapCount && roll < 0.08) {
    return { profession: 'noble', nobleRank: pickNobleRankForLocation(rng, loc) }
  }
  if (existingSlaveCount < slaveCapCount && roll < 0.14) {
    return { profession: 'slave' }
  }

  // 平民 10 種職能依聚落特性加權分佈（河谷鎮／港口偏重漁夫、水手、農民、獵人、士兵）
  const isRiverOrPort = loc.id === 'rivervale' || loc.type === 'port' || loc.id === 'coast_ferry' || loc.id === 'coral_bay'
  const weights: Record<CommonerProfessionId, number> = {
    fisher: isRiverOrPort ? 16 : 8,
    sailor: isRiverOrPort ? 13 : 6,
    farmer: 14,
    hunter: 12,
    soldier: 11,
    maid: 10,
    cook: 9,
    performer: 9,
    mercenary: 9,
    prostitute: 6,
  }
  const entries = Object.entries(weights) as [CommonerProfessionId, number][]
  const sum = entries.reduce((acc, [, w]) => acc + w, 0)
  let pick = rng.next() * sum
  for (const [id, w] of entries) {
    pick -= w
    if (pick <= 0) return { profession: id }
  }
  return { profession: 'farmer' }
}

/** 依街邊攤位格子索引或座標確定性指派 3 種街邊攤位樣式（蔬果／河鮮乾貨／香草調料），確保同城不同小攤外觀與貨品各異 */
export function streetStallKindForIndex(index: number): StreetStallKind {
  const order: readonly StreetStallKind[] = ['produce', 'fish_dried', 'spice_herb']
  return order[Math.abs(index) % order.length]!
}

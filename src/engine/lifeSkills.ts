// 生活技能熟練度系統（《騎馬與砍殺 2》式 0～300 專精軌道）
// - 共 11 項獨立生活技能（完全不佔用戰鬥 5 維屬性點），每項熟練度 0～300
// - 升級節奏前快後慢，並對低階重複動作做溫和經驗衰減
// - 全線保守數值：每 60 點對應檢定 +1（滿級 +5）；>=150 簡單檢定（DC<=10）享優勢；>=250 常規檢定（DC<=14）享優勢
// - 每滿 50 點（50 / 100 / 150 / 200 / 250 / 300）可從該檔位專精特長中擇一領悟，並支援洗點重選
// - 與既有 7 項工藝（crafts）雙向無損相容：舊檔工藝等級自動換算成熟練度，熟練度提升同步更新材料階位

import type { AttrId, CraftId, SkillId } from './data'
import type { Character, GameState, Report } from './types'

export type LifeSkillGroup = 'craft' | 'trade_home' | 'wild_social'

export type LifeSkillId =
  | 'forging'
  | 'tailoring_jewel'
  | 'cooking'
  | 'alchemy_brewing'
  | 'trading'
  | 'stewardship'
  | 'gathering_gardening'
  | 'fishing_hunting'
  | 'survival'
  | 'social_street'
  | 'etiquette_allure'
  | 'camp_minstrel'

export const LIFE_SKILL_IDS: LifeSkillId[] = [
  'forging',
  'tailoring_jewel',
  'cooking',
  'alchemy_brewing',
  'trading',
  'stewardship',
  'gathering_gardening',
  'fishing_hunting',
  'survival',
  'social_street',
  'etiquette_allure',
  'camp_minstrel',
]

export const LIFE_MILESTONES = [50, 100, 150, 200, 250, 300] as const
export type LifeMilestone = (typeof LIFE_MILESTONES)[number]

export const MAX_LIFE_SKILL = 300
export const MAX_FOCUS_STARS = 5
export const INITIAL_FOCUS_STARS = 4
export const RESPEC_COST_CC = 150

export interface LifePerkDef {
  id: string
  skill: LifeSkillId
  milestone: LifeMilestone
  name: string
  short: string
  desc: string
  tag?: 'cooking' | 'fishing' | 'manor'
}

export interface LifeSkillDef {
  id: LifeSkillId
  group: LifeSkillGroup
  name: string
  icon: string
  attr: AttrId
  summary: string
  passiveDesc: string
  /** 駐紮在長休營地的普通人夥伴掌握此技藝時，於每次長休提供的營地協作收益與次日增益 */
  campSynergy?: string
  /** 對應的既有工藝 id（若有） */
  crafts?: CraftId[]
  /** 對應的主動行動檢定分類（actions.ts SkillId） */
  checkSkills?: SkillId[]
  /** 對應的檢定情境 */
  checkContexts?: string[]
  perks: LifePerkDef[]
}

export interface LifeSkillProgress {
  /** 當前熟練度 0～300 */
  level: number
  /** 當前級別累積經驗 */
  xp: number
  /** 專注星（0～5，決定學習倍率 1.0 + 0.5*stars，不鎖死上限） */
  focus: number
  /** 各里程碑（50/100/150/200/250/300）已選專精 perk id */
  perks: Partial<Record<LifeMilestone, string>>
}

export interface LifeSkillsState {
  skills: Record<LifeSkillId, LifeSkillProgress>
  /** 已分配以外剩餘可點的專注星（總額隨綜合生活等階成長） */
  bonusFocus?: number
}

export const LIFE_GROUP_NAME: Record<LifeSkillGroup, { name: string; icon: string }> = {
  craft: { name: '造物工坊', icon: '🔨' },
  trade_home: { name: '商道與家業', icon: '💰' },
  wild_social: { name: '山野與世故', icon: '🌿' },
}

export const LIFE_SKILL_DEFS: Record<LifeSkillId, LifeSkillDef> = {
  forging: {
    id: 'forging',
    group: 'craft',
    name: '鍛造',
    icon: '⚒️',
    attr: 'str',
    summary: '金屬武器、重甲盾牌、3D 打鐵小遊戲、木工弓杖與木石家具（整合鍛造與木工）',
    passiveDesc: '每 50 點解鎖 1 階材料（1～7 階）；每 60 點鍛造與附魔檢定 +1；每 100 點放寬過燒寬容、減緩過燒掉上限並加快起錘蓄力；滿 300 品質傾向 +15%、耗時 -15%',
    campSynergy: '駐營工匠每次長休為全隊打磨兵刃、檢修鎧甲，賦予次日「營地精鍛整備」（傷害 +1、迴避 +1、豁免 +1）！',
    crafts: ['smithing', 'woodworking'],
    checkSkills: ['craft'],
    perks: [
      { id: 'forge_50_salvage', skill: 'forging', milestone: 50, name: '舊鐵回爐', short: '拆解舊裝返 ~30% 材料；打鐵斷刃／炸爐必搶救 1 份主材', desc: '可拆解行囊中的金屬／木質舊裝備返還約 30% 基礎材料；在打鐵小遊戲中若不慎斷刃或附魔炸爐，仍能搶救回收 1 份主材。' },
      { id: 'forge_50_anvil', skill: 'forging', milestone: 50, name: '輕便鐵砧', short: '3 階以下免工具；燒鐵升溫 +15% 且過燒寬容 +0.25 秒', desc: '不再需要隨身工具組即可製造 3 階及以下裝備；打鐵小遊戲中爐火升溫效率 +15%，燒滿 100% 後過燒寬容時間延長 0.25 秒。' },
      { id: 'forge_100_edge', skill: 'forging', milestone: 100, name: '鋒刃打磨', short: '親手鍛造精良以上武器傷害 +1（小遊戲生效）', desc: '親手打造或透過打鐵小遊戲鍛成的精良（rare）及以上武器，額外附帶武器傷害 +1。' },
      { id: 'forge_100_plate', skill: 'forging', milestone: 100, name: '厚甲鍛錘', short: '重甲／盾牌大成功或 S 級／附魔 ≥2 層減傷 +1', desc: '親手打造重甲或盾牌並達大成功，或在打鐵小遊戲中達 S 級／附魔 ≥2 層成器時，額外附帶全物理減傷 dr +1。' },
      { id: 'forge_100_wood', skill: 'forging', milestone: 100, name: '巧木良工', short: '木石家具舒適度 +15%、工作台省料、自宅打鐵經驗 +10%', desc: '親手打造的木石類家具舒適度 +15%，自建居家工作台材料消耗降低 15%，在自宅鍛坊打鐵熟練度經驗額外 +10%。' },
      { id: 'forge_150_frugal', skill: 'forging', milestone: 150, name: '精打細算', short: '單件耗材 ≥4 減 1；25% 返主材；附魔 20% 省輔料', desc: '製作單個裝備耗材 ≥4 份固定減免 1 份；成器達大成功或 S 級／附魔 ≥2 層時 25% 返還 1 份主材；小遊戲附魔 20% 省下 1 份輔料。' },
      { id: 'forge_150_blind', skill: 'forging', milestone: 150, name: '無圖盲打', short: '無圖紙 DC +5→+3；打鐵軟錘與過打掉上限減半', desc: '無圖紙打造 DC 懲罰降至 +3、圖紙掉率 +20%；憑熟練手感盲打護胚，打鐵小遊戲中起錘沒力氣掉上限（-8%→-4%）與過打掉上限（-15%→-8%）均減半。' },
      { id: 'forge_200_aux_flat', skill: 'forging', milestone: 200, name: '輔料引紋', short: '投入元素輔料附魔 DC 再 -1（傳統打造升階 +8%）', desc: '在打鐵小遊戲附魔階段投入元素輔料時，目標 DC 額外再降低 1 點；傳統打造品質升階機率額外 +8%。' },
      { id: 'forge_200_aux_match', skill: 'forging', milestone: 200, name: '輔料進化', short: '同／高階輔料附魔 DC 再 -2 且 25% 雙倍附魔', desc: '附魔投入與主材同階或更高階的輔料時，目標 DC 額外再降低 2 點，且成功時 25% 觸發雙倍附魔共鳴；傳統打造升階 +15%。' },
      { id: 'forge_250_masterfire', skill: 'forging', milestone: 250, name: '爐火純青', short: '燒鐵過燒掉上限減半；大成功／滿 5 層附魔品質躍升', desc: '燒鐵滿 100% 後過燒掉上限速度減半；傳統大成功固定升兩階，小遊戲附魔擲出自然 20 或達 5 層滿附魔時品質額外躍升。' },
      { id: 'forge_250_spark', skill: 'forging', milestone: 250, name: '千錘靈光', short: '滿力重錘進度 +6%、防斷容錯 +1；成器 15% 品質 +1', desc: '長按蓄滿全力重錘時進度額外 +6% 且同點／過打防斷容錯 +1 次；鍛造成器時 15% 觸發千錘靈光、品質再升一階。' },
      { id: 'forge_300_soul', skill: 'forging', milestone: 300, name: '神匠銘刻', short: '每局附魔 1 次炸爐豁免（神匠護爐）、6～7 階保底優秀、自創 DC -2', desc: '宗師絕藝：每局打鐵小遊戲附魔享有 1 次「神匠護爐」免炸保護（連敗 3 次或高階失敗時護住武器不炸）；可冠名刻銘、自創 DC -2、6～7 階裝備保底優秀品質。' },
    ],
  },
  tailoring_jewel: {
    id: 'tailoring_jewel',
    group: 'craft',
    name: '織造與珠寶',
    icon: '🧵',
    attr: 'dex',
    summary: '製革輕甲、裁縫時裝與特殊服飾、寶石首飾、軟裝家具（整合製革、裁縫與珠寶）',
    passiveDesc: '每 50 點解鎖 1 階材料（1～7 階）；每 60 點檢定 +1；滿 300 品質升階傾向 +15%、耗時 -15%',
    crafts: ['leatherwork', 'tailoring', 'jewelcraft'],
    checkSkills: ['craft'],
    perks: [
      { id: 'tailor_50_salvage', skill: 'tailoring_jewel', milestone: 50, name: '拆衣取料', short: '拆解皮／布／寶石舊裝返 ~30% 材料', desc: '可拆解行囊中的皮革、布料或寶石舊裝備，返還約 30% 基礎材料並獲得熟練度。' },
      { id: 'tailor_50_kit', skill: 'tailoring_jewel', milestone: 50, name: '隨身針匣', short: '3 階及以下裝備免隨身工具製造', desc: '不再需要隨身工具組即可隨時製造 3 階及以下的皮革、布料與寶石裝備。' },
      { id: 'tailor_100_leather', skill: 'tailoring_jewel', milestone: 100, name: '柔韌製革', short: '自造精良以上皮／輕甲迴避 +1', desc: '親手打造的精良以上皮甲與輕甲，額外附帶迴避 evade +1。' },
      { id: 'tailor_100_couture', skill: 'tailoring_jewel', milestone: 100, name: '華服剪裁', short: '自造時裝／禮服穿戴時魅力檢定 +1', desc: '親手剪裁的禮服、時裝與特殊服飾更加合身出眾，穿戴時魅力檢定 +1。' },
      { id: 'tailor_100_gem', skill: 'tailoring_jewel', milestone: 100, name: '淨石切割', short: '自造精良以上寶石飾品豁免 +1', desc: '親手琢磨的精良以上寶石戒指與飾品，額外附帶豁免 save +1。' },
      { id: 'tailor_150_frugal', skill: 'tailoring_jewel', milestone: 150, name: '精裁省料', short: '單件耗材 ≥4 減 1；大成功 25% 返材', desc: '製作單個裝備時耗材 ≥4 份固定減免 1 份；大成功時有 25% 機率返還 1 份主材。' },
      { id: 'tailor_150_blind', skill: 'tailoring_jewel', milestone: 150, name: '無圖裁製', short: '無圖紙 DC 懲罰 +5→+3，圖紙掉率 +20%', desc: '無圖紙打造時的 DC 懲罰由 +5 降至 +3，寶箱與商店圖紙獲取機率提高 20%。' },
      { id: 'tailor_200_aux_flat', skill: 'tailoring_jewel', milestone: 200, name: '輔料織紋', short: '加元素輔料升階機率固定 +8%', desc: '製作裝備投入元素輔料時，品質升階機率額外固定增加 8%。' },
      { id: 'tailor_200_aux_match', skill: 'tailoring_jewel', milestone: 200, name: '輔料進化', short: '元素輔料與主料同級時升階 +15%', desc: '投入的元素輔料與主打造材料為相同階級時，額外增加 15% 品質升階機率。' },
      { id: 'tailor_250_masterwork', skill: 'tailoring_jewel', milestone: 250, name: '巧奪天工', short: '大成功固定再增兩級品質', desc: '織造與珠寶檢定擲出大成功時，成品稀有度在原基礎上固定再額外提升兩級。' },
      { id: 'tailor_250_bloom', skill: 'tailoring_jewel', milestone: 250, name: '錦上添花', short: '製作成功時 10% 機率提升一級品質', desc: '普通成功（含以上）完成製作時，額外有 10% 機率再提升一級品質。' },
      { id: 'tailor_300_soul', skill: 'tailoring_jewel', milestone: 300, name: '霓裳銘刻', short: '成品可冠名刻銘、自創 DC -2、6～7 階保底優秀', desc: '宗師絕藝：親手製作可冠名刻銘，自創發明 DC -2，製作 6～7 階裝備保底不低於「優秀」品質。' },
    ],
  },
  cooking: {
    id: 'cooking',
    group: 'craft',
    name: '烹飪',
    icon: '🍳',
    attr: 'dex',
    summary: '平底鐵鍋三輪風味骰 × AI 自由出菜小遊戲（限長休營地／酒館後廚／自宅烹飪灶台）；菜品可於戰前或長休前食用並持續至下次長休',
    passiveDesc: '每 60 點烹飪檢定 +1；滿 300 烹飪耗時 -15%、自由料理保底臨時生命額外 +2',
    campSynergy: '駐營廚師每次長休自動親手烹製 1～3 份高品質熱食菜餚送入行囊（熟練度越高菜品越豐盛），並賦予全隊「營地私房熱膳」（開戰臨時生命 +8、檢定 +1）！',
    crafts: ['cooking'],
    checkSkills: ['craft'],
    perks: [
      { id: 'cook_50_reroll', skill: 'cooking', milestone: 50, name: '手疾眼快', short: '每局平底鍋烹飪可重投 1 顆不滿意的風味骰', desc: '平底鍋投出風味骰後若不滿意，每局可免費挑選 1 顆骰子重投一次，挽救火候。', tag: 'cooking' },
      { id: 'cook_50_extra', skill: 'cooking', milestone: 50, name: '省火巧炊', short: '烹飪成功 25% 多出 1 份，且菜市／肉鋪／麵包房 9 折', desc: '自由烹飪或配方料理成功時有 25% 機率額外多出 1 份成品；在露天菜市場、肉鋪與麵包房買食材固定享 9 折。', tag: 'cooking' },
      { id: 'cook_100_reroll2', skill: 'cooking', milestone: 100, name: '二次翻勺', short: '每局平底鍋單顆骰子免費重投次數增至 2 次', desc: '翻勺手腕更純熟，每局平底鍋烹飪累計可免費重投 2 顆不滿意的風味骰（可隨時把糊鍋骰重投救回來）。', tag: 'cooking' },
      { id: 'cook_100_steady', skill: 'cooking', milestone: 100, name: '火候穩手', short: '部分成功也拿標準成功數值，酒館借灶免費', desc: '自由烹飪擲出部分成功時仍能獲得標準成功檔位效果，且向酒館借用後廚灶台免收柴火費。', tag: 'cooking' },
      { id: 'cook_150_flavour', skill: 'cooking', milestone: 150, name: '鍋氣老道', short: '第一多主導風味 ≥3 顆時額外 +2 烹飪檢定加值', desc: '九顆風味骰中排名第一的主導風味（非糊鍋）達 3 顆以上時，額外獲得 +2 廚藝加值，爆炒／提香／鮮味更出彩。', tag: 'cooking' },
      { id: 'cook_150_pot', skill: 'cooking', milestone: 150, name: '大鍋分餐', short: '累計投入 ≥3 種主材時成品自動補齊至全隊人數份', desc: '單次自由烹飪累計投入 ≥3 種不同主材時，出鍋份數自動補齊至當前隊伍人數，一次炒夠全隊分食。', tag: 'cooking' },
      { id: 'cook_200_reroll3', skill: 'cooking', milestone: 200, name: '沉穩控火', short: '每局平底鍋單顆骰子免費重投次數增至 3 次', desc: '歷經百灶淬鍊，每局平底鍋小遊戲累計可重投 3 顆不滿意的風味骰，從容掌控九骰配對。', tag: 'cooking' },
      { id: 'cook_200_book', skill: 'cooking', milestone: 200, name: '私房收錄', short: '滿意自由菜可收錄食譜，復刻檢定 +2', desc: '可將做出的滿意自由料理一鍵收錄為私房食譜，日後按原食材直接復刻且烹飪檢定 +2。', tag: 'cooking' },
      { id: 'cook_250_boost', skill: 'cooking', milestone: 250, name: '精烹提效', short: '投滿 9 骰出菜臨時生命上限 +2、大成功多挑 1 條次要詞條', desc: '走完三輪投滿 9 顆骰子且無糊鍋出鍋時，臨時生命上限額外 +2；大成功時 AI 可從安全效果池額外多選 1 條次要增益。', tag: 'cooking' },
      { id: 'cook_250_dual', skill: 'cooking', milestone: 250, name: '主副雙膳', short: '下次長休前可同時享主餐 + 副餐雙狀態', desc: '允許角色在下次長休前同時保有「1 份主餐 + 1 份湯飲／甜點副餐」兩個互不覆蓋的料理狀態。', tag: 'cooking' },
      { id: 'cook_300_master', skill: 'cooking', milestone: 300, name: '食神妙手', short: '每局免費重投升至 4 次，三輪 9 骰大成功必出滿檔絕品', desc: '宗師絕藝：每局平底鍋小遊戲免費重投次數升至 4 次；走滿三輪投滿 9 骰且無糊鍋大成功時必出滿檔絕品，私房復刻 DC -2。', tag: 'cooking' },
    ],
  },
  alchemy_brewing: {
    id: 'alchemy_brewing',
    group: 'craft',
    name: '煉金與釀造',
    icon: '⚗️',
    attr: 'int',
    summary: '魔藥、毒藥、魅藥配方調配，以及自宅地下室熟成桶陳釀（對齊 recipes + aging）',
    passiveDesc: '每 50 點解鎖 1 階煉金配方；每 60 點檢定 +1；滿 300 製作與熟成耗時 -15%、藥效 +10%',
    campSynergy: '駐營藥師每次長休在營地配製 1～2 瓶「治療藥水」送入行囊，並賦予全隊「藥草護體」（開戰臨時生命 +5、豁免 +2）！',
    crafts: ['alchemy'],
    checkSkills: ['craft'],
    perks: [
      { id: 'alch_50_pure', skill: 'alchemy_brewing', milestone: 50, name: '草木提純', short: '1～2 級煉金消耗品 20% 多產 1 份', desc: '依配方調製 1～2 級煉金消耗品成功時，有 20% 機率額外多產出 1 份。' },
      { id: 'alch_50_barrel', skill: 'alchemy_brewing', milestone: 50, name: '控溫釀桶', short: '熟成桶所需小時數縮短 15%', desc: '自宅熟成桶（aging）發酵熟成所需的小時數縮短 15%。' },
      { id: 'alch_100_heal', skill: 'alchemy_brewing', milestone: 100, name: '療傷藥師', short: '自製回復類藥水治療量 +12%', desc: '使用回復類藥劑時（含戰鬥與戰鬥外），治療效果額外提升 12%。' },
      { id: 'alch_100_brew', skill: 'alchemy_brewing', milestone: 100, name: '秘釀酒師', short: '熟成產物售價 +12%，產量 20% +1', desc: '熟成桶產出的酒類與熟成物出售價 +12%，取出時有 20% 機率額外多得 1 份。' },
      { id: 'alch_100_scent', skill: 'alchemy_brewing', milestone: 100, name: '調香秘藥', short: '毒藥／魅藥／特殊標籤配方檢定 +2', desc: '調製帶狀態施加或特殊成人向標籤的煉金配方時，檢定額外 +2。' },
      { id: 'alch_150_keep', skill: 'alchemy_brewing', milestone: 150, name: '廢渣回收', short: '煉金失敗材料損失 50%→25%', desc: '煉金配方失敗時，材料損失比例從 50% 降至 25%，保住珍稀草藥與素材。' },
      { id: 'alch_150_cellar', skill: 'alchemy_brewing', milestone: 150, name: '窖藏增效', short: '地下室熟成再加速 15%、15% 多產 1 份', desc: '放在地下室的熟成桶在原本倍率上再縮短 15% 時間，且每批 15% 機率多產 1 份。' },
      { id: 'alch_200_flask', skill: 'alchemy_brewing', milestone: 200, name: '便攜藥匣', short: '戰中使用消耗品藥劑 12% 不消耗瓶數', desc: '戰鬥中使用藥劑類消耗品時，憑精準用量有 12% 機率省下該份消耗品不扣數量。' },
      { id: 'alch_200_batch', skill: 'alchemy_brewing', milestone: 200, name: '批量煉製', short: '單次最大批數 5→8，省工坊租金', desc: '煉金配方單次可製作最大批數從 5 批提升至 8 批，同時降低工坊租金開銷。' },
      { id: 'alch_250_catalyst', skill: 'alchemy_brewing', milestone: 250, name: '穩定催化', short: '4～5 階配方 DC -2，大成功產量 +75%', desc: '4～5 級高階煉金配方 DC 降低 2 點，大成功額外產出比例由 50% 提升至 75%。' },
      { id: 'alch_250_manor', skill: 'alchemy_brewing', milestone: 250, name: '莊園酒窖', short: '[二期-莊園] 莊園酒窖自動續桶並增產 15%', desc: '二期莊園介面：莊園酒窖支援家僕自動續桶熟成，聯動果林／藥圃使產量再 +15%。', tag: 'manor' },
      { id: 'alch_300_sage', skill: 'alchemy_brewing', milestone: 300, name: '賢者之釀', short: '自創煉金消耗品 DC -2，成品冠名且上限微寬', desc: '宗師絕藝：自創煉金消耗品 DC -2，成品可自由命名並享更穩定的高階上限。' },
    ],
  },
  trading: {
    id: 'trading',
    group: 'trade_home',
    name: '交易',
    icon: '⚖️',
    attr: 'cha',
    summary: '店鋪買賣、砍價談判、跨城物價倍率、地標拍賣會（嚴控價差防刷錢）',
    passiveDesc: '每 60 點交易／談判檢定 +1；滿 300 買入最多 -9%、賣出最多 +12%',
    campSynergy: '駐營商販／水手每次長休替隊伍打理貨路與戰利品折現，清晨分紅 20～55 白鶴！',
    checkSkills: ['trade'],
    checkContexts: ['negotiation'],
    perks: [
      { id: 'trade_50_buy', skill: 'trading', milestone: 50, name: '貨比三家', short: '買消耗品、食材、打造材料額外 -3%', desc: '購買消耗品、料理食材與打造材料時，價格再額外優惠 3%。' },
      { id: 'trade_50_sell', skill: 'trading', milestone: 50, name: '善估銷路', short: '賣出戰利品與手工藝品額外 +4%', desc: '向商店出售裝備、戰利品與自製手工藝品時，收購價額外提高 4%。' },
      { id: 'trade_100_info', skill: 'trading', milestone: 100, name: '行情耳目', short: '集市顯示鄰鎮物價倍率與行情提示', desc: '在商店與城鎮資訊中可直接查看各地聚落物價倍率（locationMult）高低提示。' },
      { id: 'trade_100_regular', skill: 'trading', milestone: 100, name: '熟客優惠', short: '聲望 ≥10 聚落購物再 -3%', desc: '在己方聲望 ≥10 的聚落商店消費時，額外享有 3% 熟客折扣。' },
      { id: 'trade_150_haggle', skill: 'trading', milestone: 150, name: '精明議價', short: '談判檢定 +2；拍賣寄售手續費 -30%', desc: '商店與委託談判（negotiation）檢定 +2；在地標拍賣會寄售物品手續費減免 30%。' },
      { id: 'trade_150_caravan', skill: 'trading', milestone: 150, name: '輕裝行商', short: '跨城旅途每日食宿開銷 -15%', desc: '精打細算沿途花費，跨城長途旅行每日食宿結算費用降低 15%。' },
      { id: 'trade_200_auction', skill: 'trading', milestone: 200, name: '拍賣估底', short: '拍賣出價前洞察對手隱藏出價區間', desc: '在地標拍賣會競標時，可模糊看出對手最高出價（rival）的估算區間。' },
      { id: 'trade_200_margin', skill: 'trading', milestone: 200, name: '商路利差', short: '異地出售特產與工藝品額外 +8%', desc: '將某地購入或自製的貿易特產帶往高物價聚落出售時，收購價再 +8%。' },
      { id: 'trade_250_estate', skill: 'trading', milestone: 250, name: '置業議價', short: '買房、擴建與家具費用 -10%', desc: '購買聚落空地、房屋擴建工程與購置家具時，總價額外減免 10%。' },
      { id: 'trade_250_manor', skill: 'trading', milestone: 250, name: '商隊契約', short: '[二期-莊園] 商隊高價收購莊園盈餘 +8%', desc: '二期莊園介面：定期有商隊上門，以高於本地收價 8% 收購莊園盈餘物產。', tag: 'manor' },
      { id: 'trade_300_gold', skill: 'trading', milestone: 300, name: '黃金口碑', short: '全大陸買賣價差再優化 3%、惡名漲價減半', desc: '宗師絕藝：全大陸常規買入再 -3% 且賣出再 +3%，因惡名／遣散造成的店鋪漲價懲罰減半。' },
    ],
  },
  stewardship: {
    id: 'stewardship',
    group: 'trade_home',
    name: '營地統籌與家業',
    icon: '🏕️',
    attr: 'int',
    summary: '長休營地後勤打理、房產儲物、家具舒適度、擴建工期、家僕薪資與同居加成',
    passiveDesc: '每 60 點相關檢定 +1；滿 300 房屋擴建與家僕費用 -15%、家具總舒適度 +10%',
    campSynergy: '駐營夥伴每次長休打點營帳與溫水：贈送 1 份乾糧補給、賦予全隊「安適營帳」（開戰臨時生命 +6、檢定 +1）並提升全營地好感！',
    checkSkills: ['labor'],
    perks: [
      { id: 'stew_50_chest', skill: 'stewardship', milestone: 50, name: '井井有條', short: '自宅每個儲物箱容量 +2 格', desc: '更善於空間收納，自宅內每個儲物箱家具可存放物品種類上限額外 +2 格。' },
      { id: 'stew_50_wage', skill: 'stewardship', milestone: 50, name: '精明雇主', short: '招募家僕與日常周薪 -10%', desc: '雇傭家僕的簽約費與日常工錢開銷固定減少 10%。' },
      { id: 'stew_100_comfort', skill: 'stewardship', milestone: 100, name: '巧布雅室', short: '家具與成套家具總舒適度再 +10%', desc: '自宅家具與成套家具提供的總舒適度額外 +10%，更容易觸及高檔睡眠狀態。' },
      { id: 'stew_100_build', skill: 'stewardship', milestone: 100, name: '工期壓縮', short: '房屋擴建工期縮短 1 天（最少 1 天）', desc: '加蓋樓層、挖地下室與擴大院子的施工天數固定縮短 1 天（至少 1 天）。' },
      { id: 'stew_150_room', skill: 'stewardship', milestone: 150, name: '工坊善用', short: '自宅工坊與酒窖加成再增強 15%', desc: '自宅房間用途「工坊（workshop）」與「酒窖（cellar）」的效率倍率再額外強化 15%。' },
      { id: 'stew_150_harmony', skill: 'stewardship', milestone: 150, name: '和睦持家', short: '邀請同居 DC -2、同居日常好感微漲', desc: '邀請夥伴同居的 DC 降低 2 點，同居伴侶的日常好感增長額外 +1。' },
      { id: 'stew_200_cap', skill: 'stewardship', milestone: 200, name: '廣廈容客', short: '自宅同居人數上限 +1', desc: '善於統籌房舍格局，自宅可容納的同居伴侶上限額外 +1 人。' },
      { id: 'stew_200_study', skill: 'stewardship', milestone: 200, name: '書房靜修', short: '自宅長休額外多回復 1 顆生命骰／狀態更穩', desc: '在自宅長休時身心更為放鬆，額外獲得細緻打理與更佳的恢復效率。' },
      { id: 'stew_250_eco', skill: 'stewardship', milestone: 250, name: '生態統籌', short: '[二期-莊園] 莊園相鄰地塊生態加成 +20%', desc: '二期莊園介面：莊園農田、牧場、魚塘、花圃之間的相鄰生態加成額外 +20%。', tag: 'manor' },
      { id: 'stew_250_shop', skill: 'stewardship', milestone: 250, name: '莊園商號', short: '[二期-莊園] 對外經營客流與收入上限 +15%', desc: '二期莊園介面：莊園對外酒館、花房與溫泉每日客流與收入上限提高 15%。', tag: 'manor' },
      { id: 'stew_300_lord', skill: 'stewardship', milestone: 300, name: '領主威儀', short: '房產與家僕費用再 -10%、所在城每週微增聲望', desc: '宗師絕藝：名下房產與家僕維護費再減 10%，擁房聚落每週自然增長聲望 +1。' },
    ],
  },
  gathering_gardening: {
    id: 'gathering_gardening',
    group: 'wild_social',
    name: '採集與園藝',
    icon: '🌿',
    attr: 'int',
    summary: '自宅苗圃／地下室菇床種植（garden.ts）與野外資源格採集（resource_items）',
    passiveDesc: '每 60 點相關檢定 +1；滿 300 額外收穫機率 +15%、苗圃成熟耗時 -12%',
    campSynergy: '駐營農夫／採集者清晨免費採回 2～4 份新鮮蔬果、香草或蘑菇進背包，隨時供 3D 平底鍋下廚，並附加「山野耳目」（先攻 +3、迴避 +1）！',
    checkSkills: ['survival', 'labor'],
    perks: [
      { id: 'gard_50_wild', skill: 'gathering_gardening', milestone: 50, name: '識草辨木', short: '野外資源格採集 15% 多得 1 份', desc: '在野外地圖資源格採集草藥、果實或木材時，額外多獲 1 份的機率 +15%。' },
      { id: 'gard_50_grow', skill: 'gathering_gardening', milestone: 50, name: '勤懇園丁', short: '自宅苗圃／菇床成熟時間 -10%', desc: '播種在自宅院子苗圃與地下室菇床的作物成熟所需時間縮短 10%。' },
      { id: 'gard_100_yield', skill: 'gathering_gardening', milestone: 100, name: '精耕細作', short: '收割自宅成熟作物 20% 多收 1 份', desc: '收割自宅苗圃成熟作物時，有 20% 機率額外多收穫 1 份產物。' },
      { id: 'gard_100_ore', skill: 'gathering_gardening', milestone: 100, name: '採礦能手', short: '洞窟／山野採集礦石 20% 多得 1 份', desc: '在礦脈、山野與洞窟資源格採集礦石／晶石類打造材料時，20% 機率額外 +1 份。' },
      { id: 'gard_150_seed', skill: 'gathering_gardening', milestone: 150, name: '良種留存', short: '收割作物時 25% 自動回收 1 粒種子', desc: '收割自宅成熟作物時，有 25% 機率自動留種返還 1 粒同類種子。' },
      { id: 'gard_150_shroom', skill: 'gathering_gardening', milestone: 150, name: '菇床精培', short: '地下室菇床產量下限固定 +1 份', desc: '熟悉陰濕培育法，自宅地下室菇床每次收成產量固定額外 +1 份。' },
      { id: 'gard_200_cycle', skill: 'gathering_gardening', milestone: 200, name: '豐產輪作', short: '苗圃成熟再 -10%、15% 副產高階草藥', desc: '自宅苗圃成熟時間再縮短 10%，收割時有 15% 機率額外副產 1 份高階草藥／食材。' },
      { id: 'gard_200_swift', skill: 'gathering_gardening', milestone: 200, name: '野外熟手', short: '野外與支線採集動作更俐落省時', desc: '在野外或旅途支線地圖採集資源格時，省去一半耗時並略微提升額外收穫率。' },
      { id: 'gard_250_symbio', skill: 'gathering_gardening', milestone: 250, name: '共生生態', short: '[二期-莊園] 花圃／果林／藥圃相鄰增速 10%', desc: '二期莊園介面：莊園花圃、果林與藥圃相鄰種植時彼此成熟提速 10%。', tag: 'manor' },
      { id: 'gard_250_rare', skill: 'gathering_gardening', milestone: 250, name: '珍稀栽種', short: '[二期-莊園] 可培育深層地牢稀有種子', desc: '二期莊園介面：解鎖在莊園高級苗圃培育從深層地牢帶回的珍稀素材種子。', tag: 'manor' },
      { id: 'gard_300_nature', skill: 'gathering_gardening', milestone: 300, name: '自然眷顧', short: '收割與採集穩定保底多產、15% 產珍稀靈材', desc: '宗師絕藝：自宅收割與野外採集必定穩定額外 +1 份，且有 15% 機率附帶珍稀變異靈材。' },
    ],
  },
  fishing_hunting: {
    id: 'fishing_hunting',
    group: 'wild_social',
    name: '垂釣與狩獵',
    icon: '🎣',
    attr: 'dex',
    summary: '河湖海畔垂釣小遊戲（[新系統-釣魚]）與野外狩獵野獸獲取生肉／皮料（直供烹飪與製革）',
    passiveDesc: '每 60 點相關檢定 +1；滿 300 垂釣上鉤與稀有魚率 +15%、野獸額外掉肉／皮傾向 +15%',
    campSynergy: '駐營漁夫／獵人每次長休自動去附近下網布套，清晨帶回 2～4 份鮮切肉品與鮮魚直供 3D 平底鍋，並賦予全隊「山野耳目」（先攻 +3、迴避 +1）！',
    checkSkills: ['survival', 'perception'],
    perks: [
      { id: 'fish_50_hook', skill: 'fishing_hunting', milestone: 50, name: '熟練下鉤', short: '[釣魚] 垂釣檢定 +1，普通魚獲率 +15%', desc: '河湖海畔甩竿垂釣時檢定 +1，普通食用魚類上鉤成功率提升 15%。', tag: 'fishing' },
      { id: 'fish_50_skin', skill: 'fishing_hunting', milestone: 50, name: '精準剝皮', short: '擊敗野獸 20% 額外掉生肉或獸皮', desc: '擊敗野獸類敵人結算戰利品時，有 20% 機率額外獲得 1 份生肉或基礎獸皮。' },
      { id: 'fish_100_deep', skill: 'fishing_hunting', milestone: 100, name: '深水釣手', short: '[釣魚] 15% 釣上高階鮮魚或水底小匣', desc: '垂釣成功時有 15% 機率釣獲高階大魚或裝有白鶴／小寶物的水底沉匣。', tag: 'fishing' },
      { id: 'fish_100_snare', skill: 'fishing_hunting', milestone: 100, name: '營周下套', short: '野外紮營長休醒來 35% 獲鮮肉／毛皮', desc: '野外紮營長休（campRest）醒來時，有 35% 機率從營周套索收穫 1～2 份生肉或獸皮。' },
      { id: 'fish_150_bait', skill: 'fishing_hunting', milestone: 150, name: '魚餌秘方', short: '[釣魚] 用餌垂釣稀有魚上鉤率 +15%', desc: '投入穀物、肉塊或蟲餌進行垂釣時，稀有魚種上鉤機率額外提升 15%。', tag: 'fishing' },
      { id: 'fish_150_pelt', skill: 'fishing_hunting', milestone: 150, name: '完好毛皮', short: '剝取皮革材料時 20% 升為高一階皮料', desc: '從野獸或魔物取得皮革打造材料時，20% 機率完整剝取為更高一階的優質皮料。' },
      { id: 'fish_200_water', skill: 'fishing_hunting', milestone: 200, name: '河海通識', short: '[釣魚] 垂釣耗時減半、可定向釣特色魚', desc: '垂釣單次所需時間減半，並熟知各水域魚群習性，更容易釣到目標風味鮮魚。', tag: 'fishing' },
      { id: 'fish_200_pond', skill: 'fishing_hunting', milestone: 200, name: '活水養魚', short: '[二期-莊園] 莊園魚塘穩產鮮魚並滋潤農田', desc: '二期莊園介面：莊園魚塘每日穩定產出鮮魚，並微幅提升鄰近農田收成。', tag: 'manor' },
      { id: 'fish_250_king', skill: 'fishing_hunting', milestone: 250, name: '稀世魚王', short: '[釣魚] 解鎖各地傳說魚王垂釣圖鑑', desc: '解鎖河谷、港灣與冰海等水域的傳說級魚王垂釣，可作自由烹飪頂級主料或高價售出。', tag: 'fishing' },
      { id: 'fish_250_pen', skill: 'fishing_hunting', milestone: 250, name: '魔物牧欄', short: '[二期-莊園] 莊園牧場飼養溫順魔物產素材', desc: '二期莊園介面：莊園牧場可飼養溫順史萊姆／陸行鳥等，定期產出煉金與製革素材。', tag: 'manor' },
      { id: 'fish_300_hunter', skill: 'fishing_hunting', milestone: 300, name: '荒野獵神', short: '漁獵大成功雙倍收穫、紮營野獸遇襲減半', desc: '宗師絕藝：垂釣與狩獵大成功獲得雙倍收穫，野外紮營遭遇野獸襲擊機率減半。' },
    ],
  },
  survival: {
    id: 'survival',
    group: 'wild_social',
    name: '野外求生',
    icon: '🧭',
    attr: 'int',
    summary: '旅途耗時與食宿、野外紮營（campRest）、短休生命骰、開鎖、拆陷阱、撤退與潛行',
    passiveDesc: '每 60 點求生／開鎖／陷阱檢定 +1；滿 300 旅途食宿 -15%、遇襲機率相對 -15%',
    checkSkills: ['survival', 'perception', 'stealth', 'sleight', 'escape'],
    checkContexts: ['travel', 'road', 'trap', 'lock', 'retreat', 'stealth'],
    perks: [
      { id: 'surv_50_ration', skill: 'survival', milestone: 50, name: '輕車熟路', short: '長休 25% 省 1 份乾糧；旅途食宿 -10%', desc: '安全房／野外長休消耗乾糧時 25% 機率省下 1 份，且跨城旅途每日食宿費 -10%。' },
      { id: 'surv_50_camp', skill: 'survival', milestone: 50, name: '紮營巧手', short: '無宿營特質亦可野外紮營，守夜降襲 +10%', desc: '即使隊伍未學「宿營」特質也能野外紮營長休，且守夜壓低遇襲率額外 +10%。' },
      { id: 'surv_100_march', skill: 'survival', milestone: 100, name: '穩步急行', short: '跨城旅途耗時 -10%、天氣事件檢定 +2', desc: '跨城旅途單段耗時（road.hours）縮短 10%，遭遇惡劣天氣事件檢定 +2。' },
      { id: 'surv_100_lock', skill: 'survival', milestone: 100, name: '巧手開鎖', short: '開鎖與拆陷阱檢定 +2', desc: '所有開鎖（lock）與拆除機關陷阱（trap）檢定額外獲得 +2 加值。' },
      { id: 'surv_150_scout', skill: 'survival', milestone: 150, name: '斥候警覺', short: '撤退／潛行檢定 +2；旅途遇襲再 -15%', desc: '戰鬥撤退（retreat）與潛行（stealth）檢定 +2，長途旅行遇襲機率再降低 15%。' },
      { id: 'surv_150_bandage', skill: 'survival', milestone: 150, name: '短休包紮', short: '短休每顆生命骰額外多回 +2 HP', desc: '短休（shortRest）花費生命骰回血時，每投入 1 顆生命骰額外多回復 +2 生命值。' },
      { id: 'surv_200_warm', skill: 'survival', milestone: 200, name: '營火整備', short: '野外紮營醒來全隊獲臨時生命 +3', desc: '野外紮營長休（campRest）平安醒來後，全隊自動獲得相當於輕食的臨時生命 +3。' },
      { id: 'surv_200_trapdr', skill: 'survival', milestone: 200, name: '避險老手', short: '地牢與支線陷阱傷害減免 20%', desc: '在地下城與旅途支線地圖不慎觸發陷阱時，承受的陷阱傷害固定減免 20%。' },
      { id: 'surv_250_rest', skill: 'survival', milestone: 250, name: '深野安眠', short: '安全房／野外長休更穩，短休額外回 1 生命骰', desc: '精於挑選背風安全營地，野外長休品質看齊城內普通旅店且短休額外恢復體力。' },
      { id: 'surv_250_delve', skill: 'survival', milestone: 250, name: '破陣探幽', short: '地牢與旅途事件察覺／生存檢定 +2', desc: '在地牢隨機事件與官道旅途事件中的察覺與生存類檢定額外 +2。' },
      { id: 'surv_300_walker', skill: 'survival', milestone: 300, name: '大地行者', short: '旅途食宿再 -15%、遇襲大降、探索檢定常駐 +2', desc: '宗師絕藝：長途食宿開銷再 -15%，野外紮營幾乎免受普通遇襲，travel／road／trap／lock 檢定常駐 +2。' },
    ],
  },
  social_street: {
    id: 'social_street',
    group: 'wild_social',
    name: '交涉與市井',
    icon: '🗣️',
    attr: 'cha',
    summary: '說服、欺瞞、威嚇、酒館打聽（askAround）、線索池（leads）、城門盤查、委託與聲望',
    passiveDesc: '每 60 點說服／欺瞞／威嚇檢定 +1；滿 300 酒館打聽費用最多 -30%',
    checkSkills: ['persuade', 'deceive', 'intimidate'],
    checkContexts: ['gate', 'quest'],
    perks: [
      { id: 'soc_50_read', skill: 'social_street', milestone: 50, name: '察言觀色', short: '說服檢定 +1', desc: '與 NPC 交涉與主動行動中的說服（persuade）檢定額外 +1。' },
      { id: 'soc_50_tavern', skill: 'social_street', milestone: 50, name: '酒館耳目', short: '酒館打聽費 15→10 白鶴，打聽檢定 +1', desc: '在酒館請酒打聽消息（askAround）的基礎費用從 15 白鶴降至 10 白鶴，打聽檢定 +1。' },
      { id: 'soc_100_bounty', skill: 'social_street', milestone: 100, name: '委託洽談', short: '完成公會委託白鶴賞金 +8%', desc: '交付公會委託結算賞金時，憑老練談價額外多領 8% 白鶴報酬。' },
      { id: 'soc_100_gate', skill: 'social_street', milestone: 100, name: '圓滑過關', short: '城門盤查與欺瞞檢定 +2', desc: '城門盤查（gate）與主動行動中的欺瞞（deceive）檢定額外 +2。' },
      { id: 'soc_150_leads', skill: 'social_street', milestone: 150, name: '廣聽秘聞', short: '打聽普通成功 30% 出 2 條線索，每日可打聽 2 次', desc: '酒館打聽普通成功即有 30% 機率一次挖出 2 條隱藏線索，且同一酒館每日可打聽 2 次。' },
      { id: 'soc_150_intimidate', skill: 'social_street', milestone: 150, name: '威嚴震懾', short: '威嚇檢定 +2', desc: '對峙與衝突交涉中的威嚇（intimidate）檢定額外 +2。' },
      { id: 'soc_200_rep', skill: 'social_street', milestone: 200, name: '人脈廣博', short: '完成委託與事件獲得城邦聲望 +15%', desc: '在城鎮完成委託與事件獲得的城邦聲望額外提升 15%（至少 +1）。' },
      { id: 'soc_200_hire', skill: 'social_street', milestone: 200, name: '雇傭講價', short: '酒館雇人費用 -15%、邀請同行 DC -2', desc: '在酒館招募雇傭同伴費用降低 15%，主動邀請 NPC 入隊的 DC 降低 2 點。' },
      { id: 'soc_250_notoriety', skill: 'social_street', milestone: 250, name: '黑白圓場', short: '惡名持續天數減半、和平化解檢定 +2', desc: '城鎮負面惡名持續天數（notoriety_days）減半，和平化解衝突類說服檢定 +2。' },
      { id: 'soc_250_manor', skill: 'social_street', milestone: 250, name: '莊園名聲', short: '[二期-莊園] 對外宣傳吸引富商賓客與高價單', desc: '二期莊園介面：莊園對外宣傳提升富商與貴族訪客上門率及高價委託出現率。', tag: 'manor' },
      { id: 'soc_300_tongue', skill: 'social_street', milestone: 300, name: '無冕之舌', short: '說服／欺瞞／威嚇／談判再 +1，酒館打聽免請酒費', desc: '宗師絕藝：所有交涉類檢定再 +1，酒館打聽免請酒費且大成功必得 2 條線索。' },
    ],
  },
  etiquette_allure: {
    id: 'etiquette_allure',
    group: 'wild_social',
    name: '儀態與魅藝',
    icon: '🌹',
    attr: 'cha',
    summary: '魅力、服侍、日常與送禮好感、同居互動、花街打工與受訓（brothel）、自宅調教室（training）',
    passiveDesc: '每 60 點魅力／服侍檢定 +1；滿 300 日常與送禮好感增速 +15%',
    checkSkills: ['charm', 'service'],
    perks: [
      { id: 'etiq_50_grace', skill: 'etiquette_allure', milestone: 50, name: '得體儀態', short: '日常互動獲得的好感 +10%', desc: '與 NPC 日常互動、聊天或完成心願時獲得的親密度（affinity）額外 +10%（至少 +1）。' },
      { id: 'etiq_50_gift', skill: 'etiquette_allure', milestone: 50, name: '投其所好', short: '送禮好感額外 +15%（單次上限 +3）', desc: '贈送禮物給 NPC 時獲得的親密度額外提升 15%（單次最多額外 +3）。' },
      { id: 'etiq_100_brothel', skill: 'etiquette_allure', milestone: 100, name: '風月手腕', short: '花街打工／接客檢定 +2，報酬 +12%', desc: '在花街或酒館打工接客（brothel_work）檢定 +2，獲得的白鶴報酬與小費額外 +12%。' },
      { id: 'etiq_100_gentle', skill: 'etiquette_allure', milestone: 100, name: '溫柔體貼', short: '同伴／同居人長休互動好感更穩、降扣減', desc: '長休與居家互動中同伴與同居伴侶好感增長更佳，輕微負面好感波動減輕。' },
      { id: 'etiq_150_train', skill: 'etiquette_allure', milestone: 150, name: '花街名伶', short: '花街受訓檢定 +2，位階提升更快', desc: '花街受訓（brothel_train）檢定額外 +2，花街位階（brothelRank）成長提速。' },
      { id: 'etiq_150_dom', skill: 'etiquette_allure', milestone: 150, name: '嚴慈並濟', short: '自宅調教室調教檢定 +2，順從增長更穩', desc: '在自宅使用調教室家具（training）調教奴隸時檢定額外 +2，順從度推進更穩。' },
      { id: 'etiq_200_cohabit', skill: 'etiquette_allure', milestone: 200, name: '紅袖添香', short: '同居伴侶提供居家舒適度 +20%', desc: '同居伴侶留在自宅時所提供的額外居家舒適度（cohabitComfort）提高 20%。' },
      { id: 'etiq_200_charm', skill: 'etiquette_allure', milestone: 200, name: '魅惑風姿', short: '非戰鬥魅力／服侍主動行動檢定 +2', desc: '在非戰鬥主動行動中使用魅力（charm）或服侍（service）檢定時額外 +2。' },
      { id: 'etiq_250_invite', skill: 'etiquette_allure', milestone: 250, name: '傾心魅力', short: '邀請高好感 NPC 入隊或同居 DC -2', desc: '憑藉出眾儀態與親和力，邀請入隊（invite）與邀請同居（cohabitDc）難度降低 2 點。' },
      { id: 'etiq_250_salon', skill: 'etiquette_allure', milestone: 250, name: '莊園沙龍', short: '[二期-莊園] 舉辦晚宴／花房沙龍拉近關係', desc: '二期莊園介面：可在莊園舉辦私人晚宴或花房沙龍，批量拉近受邀賓客好感。', tag: 'manor' },
      { id: 'etiq_300_icon', skill: 'etiquette_allure', milestone: 300, name: '萬眾傾倒', short: '魅力／服侍／花街／調教再 +1，AI 注入絕代儀態', desc: '宗師絕藝：所有魅力、服侍、花街與調教檢定再 +1，AI 正文自動注入「風華絕代」儀態描寫。' },
    ],
  },
  camp_minstrel: {
    id: 'camp_minstrel',
    group: 'wild_social',
    name: '歌詠與營地演藝',
    icon: '🎵',
    attr: 'cha',
    summary: '營地夜話彈唱、詩篇助興、提振隊伍士氣、舒緩疲憊並拉近全營地夥伴感情',
    passiveDesc: '每 60 點魅力與演藝檢定 +1；滿 300 長休營地歌詠提振效果最大化、全營地好感額外增長',
    campSynergy: '駐營歌詠夥伴在長休夜話獻唱助興：賦予全隊次日「營火歌詠／激昂詩篇」強效提振 Buff（命中／傷害／豁免／檢定加成），並讓全體營地隊友親密度額外 +2～+6！',
    checkSkills: ['charm', 'persuade'],
    perks: [
      { id: 'mins_50_ballad', skill: 'camp_minstrel', milestone: 50, name: '篝火民謠', short: '長休營地獻唱賦予全隊命中 +1 與檢定 +1', desc: '於長休營地撥弦唱起民謠，驅散旅途陰霾，次日全隊獲得「營火歌詠」提振狀態。' },
      { id: 'mins_50_warmth', skill: 'camp_minstrel', milestone: 50, name: '圍爐歡聲', short: '長休夜話全營地隊友額外親密度 +2', desc: '妙趣橫生的營地說唱讓隊伍氣氛融洽，每次長休醒來所有同伴額外獲得 +2 親密度。' },
      { id: 'mins_100_dice', skill: 'camp_minstrel', milestone: 100, name: '骰桌助興', short: '營地棋盤擲骰局獲勝時額外多得白鶴與好感', desc: '在營地棋盤桌玩快艇骰子時一邊打拍子助興，贏局賞金 +20% 且對手好感額外 +2。' },
      { id: 'mins_100_busk', skill: 'camp_minstrel', milestone: 100, name: '酒館巡演', short: '旅店／酒館長休額外打賞 15～30 白鶴', desc: '在城鎮旅店包廂長休時順手在大廳獻唱一曲，清晨醒來多領一份掌櫃分紅打賞。' },
      { id: 'mins_150_anthem', skill: 'camp_minstrel', milestone: 150, name: '激昂詩篇', short: '長休歌詠升級為全隊命中 +1、傷害 +1、豁免 +1', desc: '將古老英雄史詩譜入夜曲，長休醒來為全隊賦予高階「激昂詩篇」士氣增益。' },
      { id: 'mins_150_lullaby', skill: 'camp_minstrel', milestone: 150, name: '安眠夜曲', short: '野外與地牢長休也能平靜安睡、恢復更穩', desc: '輕柔豎琴與搖籃曲撫平緊繃神經，野外紮營與地下城安全房長休同樣帶來高品質休整。' },
      { id: 'mins_200_chorus', skill: 'camp_minstrel', milestone: 200, name: '群星合唱', short: '營地每多 1 位夥伴，夜話歌詠親密度再 +1', desc: '營地隊伍越熱鬧歌聲越嘹亮，帶動全體戰鬥隊與營地後勤夥伴默契加速成長。' },
      { id: 'mins_200_inspiration', skill: 'camp_minstrel', milestone: 200, name: '吟遊靈感', short: '魅力與交涉類主動檢定額外 +2', desc: '在與 NPC 談判、說服或邀請入隊時自帶迷人嗓音與敘事感染力，檢定額外 +2。' },
      { id: 'mins_250_legend', skill: 'camp_minstrel', milestone: 250, name: '傳奇歌者', short: '營地夜話獻唱可為全隊附加額外臨時生命 +5', desc: '爐火邊的史詩歌聲令眾人熱血沸騰，次日開戰額外獲得鼓舞帶來的臨時生命護盾。' },
      { id: 'mins_250_salon', skill: 'camp_minstrel', milestone: 250, name: '巡迴雅集', short: '[二期-莊園] 舉辦營地／莊園音樂會吸引名流', desc: '二期莊園介面：主持莊園露天音樂會，大幅提升城邦聲望與高階訪客造訪率。', tag: 'manor' },
      { id: 'mins_300_muse', skill: 'camp_minstrel', milestone: 300, name: '天籟詩魂', short: '宗師吟唱：全隊常駐最高階歌詠提振與高好感成長', desc: '宗師絕藝：長休營地必演繹傳世樂章，次日全隊獲得頂階「激昂詩篇」並令全營地好感大幅躍升。' },
    ],
  },
}

const PERK_BY_ID: Record<string, LifePerkDef> = Object.fromEntries(
  LIFE_SKILL_IDS.flatMap((id) => LIFE_SKILL_DEFS[id].perks.map((p) => [p.id, p])),
)

export function lifePerkDef(perkId: string): LifePerkDef | undefined {
  return PERK_BY_ID[perkId]
}

export function lifeSkillDef(id: LifeSkillId): LifeSkillDef {
  return LIFE_SKILL_DEFS[id]
}

/** 既有 7 項工藝 ID → 新生活熟練度軌道 ID */
export function craftToLifeSkill(craft: CraftId): LifeSkillId {
  if (craft === 'smithing' || craft === 'woodworking') return 'forging'
  if (craft === 'leatherwork' || craft === 'tailoring' || craft === 'jewelcraft') return 'tailoring_jewel'
  if (craft === 'cooking') return 'cooking'
  return 'alchemy_brewing'
}

/** 檢定分類（SkillId）或情境 → 對應生活技能 ID */
export function lifeSkillForCheck(opts: { skill?: SkillId; context?: string }): LifeSkillId | undefined {
  if (opts.context === 'negotiation') return 'trading'
  if (opts.context === 'gate') return 'social_street'
  if (opts.context === 'trap' || opts.context === 'lock' || opts.context === 'travel' || opts.context === 'road' || opts.context === 'retreat' || opts.context === 'stealth') return 'survival'
  switch (opts.skill) {
    case 'trade': return 'trading'
    case 'persuade':
    case 'deceive':
    case 'intimidate': return 'social_street'
    case 'charm':
    case 'service': return 'etiquette_allure'
    case 'survival':
    case 'stealth':
    case 'sleight':
    case 'escape':
    case 'perception': return 'survival'
    case 'labor': return 'stewardship'
    default: return undefined
  }
}

/** 前快後慢經驗曲線：從 level 升至 level+1 所需經驗（滿級 300 時回傳 0） */
export function xpForNextLifeLevel(level: number): number {
  const lv = Math.max(0, Math.min(MAX_LIFE_SKILL, Math.floor(level)))
  if (lv >= MAX_LIFE_SKILL) return 0
  return Math.round(8 + 0.44 * lv + 0.0118 * lv * lv)
}

/** 低階重複動作經驗衰減（行為階位 actionTier: 1～7；遠低於當前熟練度時最低衰減至 25%） */
export function lowTierXpMultiplier(currentLevel: number, actionTier = 1): number {
  const targetLv = Math.max(1, actionTier) * 50
  const over = currentLevel - targetLv
  if (over <= 25) return 1
  return Math.max(0.25, 1 - (over - 25) * 0.008)
}

/** 專注星學習倍率（0 星 ×1.0 ～ 5 星 ×3.5） */
export function focusLearnMult(stars: number): number {
  const s = Math.max(0, Math.min(MAX_FOCUS_STARS, Math.floor(stars)))
  return 1 + s * 0.5
}

/** 熟練度換算 1～7 階材料准入（0→1階，50→2階，…，300→7階） */
export function lifeMaterialTier(level: number): number {
  return Math.max(1, Math.min(7, 1 + Math.floor(Math.max(0, level) / 50)))
}

/** 保守檢定加值：每 60 點熟練度 +1（0～+5） */
export function lifeCheckBonus(level: number): number {
  return Math.max(0, Math.min(5, Math.floor(Math.max(0, level) / 60)))
}

/** 保守檢定優勢：>=150 僅簡單檢定（DC<=10）享優勢；>=250 擴展至中等檢定（DC<=14） */
export function lifeHasAdvantage(level: number, dc: number): boolean {
  if (level >= 250 && dc <= 14) return true
  if (level >= 150 && dc <= 10) return true
  return false
}

/** 建立空白（或依既有 crafts 無損換算）的生活熟練度狀態 */
export function createLifeSkillsState(c?: Pick<Character, 'crafts' | 'tags'>): LifeSkillsState {
  const skills = {} as Record<LifeSkillId, LifeSkillProgress>
  for (const id of LIFE_SKILL_IDS) {
    skills[id] = { level: 0, xp: 0, focus: 0, perks: {} }
  }
  // 舊檔既有 7 項工藝等級無損換算（Lv.2→50, Lv.3→100, …, Lv.7→300；Lv.1 保持 15 讓老玩家明顯高於純新手）
  if (c?.crafts) {
    for (const [craftId, sk] of Object.entries(c.crafts) as [CraftId, { level: number; xp: number } | undefined][]) {
      if (!sk || sk.level <= 0) continue
      const targetId = craftToLifeSkill(craftId)
      const mapped = sk.level === 1 ? 15 : Math.min(MAX_LIFE_SKILL, (sk.level - 1) * 50)
      if (mapped > skills[targetId].level) skills[targetId].level = mapped
    }
  }
  return { skills, bonusFocus: INITIAL_FOCUS_STARS }
}

/** 確保角色擁有完整的 lifeSkills（懶初始化、零破壞舊存檔） */
export function ensureLifeSkills(c: Character): LifeSkillsState {
  if (!c.lifeSkills) {
    c.lifeSkills = createLifeSkillsState(c)
    syncCraftsFromLifeSkills(c)
    return c.lifeSkills
  }
  for (const id of LIFE_SKILL_IDS) {
    if (!c.lifeSkills.skills[id]) {
      c.lifeSkills.skills[id] = { level: 0, xp: 0, focus: 0, perks: {} }
    } else {
      const s = c.lifeSkills.skills[id]
      s.level = Math.max(0, Math.min(MAX_LIFE_SKILL, Math.floor(s.level ?? 0)))
      s.xp = Math.max(0, Math.floor(s.xp ?? 0))
      s.focus = Math.max(0, Math.min(MAX_FOCUS_STARS, Math.floor(s.focus ?? 0)))
      s.perks ??= {}
    }
  }
  return c.lifeSkills
}

export function ensurePartyLifeSkills(state: GameState) {
  for (const m of state.party) ensureLifeSkills(m)
}

/** 將熟練度對應的材料階位同步回既有 crafts.level，確保舊工藝判定 100% 同步 */
export function syncCraftsFromLifeSkills(c: Character) {
  if (!c.lifeSkills) return
  for (const id of ['forging', 'tailoring_jewel', 'cooking', 'alchemy_brewing'] as LifeSkillId[]) {
    const def = LIFE_SKILL_DEFS[id]
    if (!def.crafts?.length) continue
    const lv = c.lifeSkills.skills[id]?.level ?? 0
    const tier = lv <= 0 ? 0 : lifeMaterialTier(lv)
    if (tier <= 0) continue
    c.crafts ??= {}
    for (const cid of def.crafts) {
      const cur = c.crafts[cid] ?? { level: 0, xp: 0 }
      if (tier > cur.level) c.crafts[cid] = { ...cur, level: tier }
    }
  }
}

export function lifeSkillLevel(c: Character | undefined, id: LifeSkillId): number {
  if (!c) return 0
  return ensureLifeSkills(c).skills[id].level
}

export function lifeSkillProgress(c: Character, id: LifeSkillId): LifeSkillProgress {
  return ensureLifeSkills(c).skills[id]
}

export function hasLifePerk(c: Character | undefined, perkId: string): boolean {
  if (!c) return false
  const def = PERK_BY_ID[perkId]
  if (!def) return false
  const sk = ensureLifeSkills(c).skills[def.skill]
  return sk.perks[def.milestone] === perkId
}

export function partyHasLifePerk(state: GameState | undefined | null, perkId: string): boolean {
  if (!state) return false
  return state.party.some((m) => m.hp > 0 && hasLifePerk(m, perkId))
}

export function bestPartyLifeLevel(state: GameState | undefined | null, id: LifeSkillId): number {
  if (!state) return 0
  let best = 0
  for (const m of state.party) {
    if (m.hp <= 0) continue
    const lv = lifeSkillLevel(m, id)
    if (lv > best) best = lv
  }
  return best
}

/** 綜合生活等階（11 項熟練度總和 ÷ 30，起跳 Lv.1） */
export function totalLifeRank(c: Character): number {
  const ls = ensureLifeSkills(c)
  const sum = LIFE_SKILL_IDS.reduce((acc, id) => acc + ls.skills[id].level, 0)
  return 1 + Math.floor(sum / 30)
}

/** 計算角色目前應擁有的總專注星額度（初始 4 顆 + 每提升 2 綜合生活等階再給 1 顆） */
export function totalFocusBudget(c: Character): number {
  const ls = ensureLifeSkills(c)
  const rank = totalLifeRank(c)
  return (ls.bonusFocus ?? INITIAL_FOCUS_STARS) + Math.floor((rank - 1) / 2)
}

export function spentFocusStars(c: Character): number {
  const ls = ensureLifeSkills(c)
  return LIFE_SKILL_IDS.reduce((acc, id) => acc + (ls.skills[id].focus ?? 0), 0)
}

export function availableFocusStars(c: Character): number {
  return Math.max(0, totalFocusBudget(c) - spentFocusStars(c))
}

/** 分配 1 顆專注星給指定生活技能 */
export function addFocusStar(c: Character, id: LifeSkillId): boolean {
  if (availableFocusStars(c) <= 0) return false
  const sk = lifeSkillProgress(c, id)
  if (sk.focus >= MAX_FOCUS_STARS) return false
  sk.focus += 1
  return true
}

/** 某項技能尚未挑選的達標里程碑列表 */
export function pendingMilestonesFor(c: Character, id: LifeSkillId): LifeMilestone[] {
  const sk = lifeSkillProgress(c, id)
  return LIFE_MILESTONES.filter((m) => sk.level >= m && !sk.perks[m])
}

/** 全角色所有未選專精總數（供紅點提醒） */
export function totalPendingLifePerks(c: Character | undefined): number {
  if (!c) return 0
  return LIFE_SKILL_IDS.reduce((sum, id) => sum + pendingMilestonesFor(c, id).length, 0)
}

export interface LifeGainResult {
  skill: LifeSkillId
  gainedXp: number
  beforeLevel: number
  afterLevel: number
  leveledUp: boolean
  unlockedMilestones: LifeMilestone[]
}

/** 增加生活技能熟練度經驗（自動套用專注星加速、低階衰減，並同步工藝階位） */
export function gainLifeSkillXp(
  c: Character,
  id: LifeSkillId,
  baseXp: number,
  opts: { actionTier?: number; report?: Report } = {},
): LifeGainResult {
  const sk = lifeSkillProgress(c, id)
  const beforeLevel = sk.level
  if (baseXp <= 0 || sk.level >= MAX_LIFE_SKILL) {
    return { skill: id, gainedXp: 0, beforeLevel, afterLevel: sk.level, leveledUp: false, unlockedMilestones: [] }
  }
  const mult = focusLearnMult(sk.focus) * lowTierXpMultiplier(sk.level, opts.actionTier ?? 1)
  const gainedXp = Math.max(1, Math.round(baseXp * mult))
  sk.xp += gainedXp
  const unlockedMilestones: LifeMilestone[] = []
  while (sk.level < MAX_LIFE_SKILL) {
    const need = xpForNextLifeLevel(sk.level)
    if (need <= 0 || sk.xp < need) break
    sk.xp -= need
    sk.level += 1
    if ((LIFE_MILESTONES as readonly number[]).includes(sk.level)) {
      unlockedMilestones.push(sk.level as LifeMilestone)
    }
  }
  if (sk.level >= MAX_LIFE_SKILL) sk.xp = 0
  if (sk.level > beforeLevel) syncCraftsFromLifeSkills(c)
  return {
    skill: id,
    gainedXp,
    beforeLevel,
    afterLevel: sk.level,
    leveledUp: sk.level > beforeLevel,
    unlockedMilestones,
  }
}

/** 領悟指定里程碑的專精特長（同檔互斥） */
export function chooseLifePerk(c: Character, skillId: LifeSkillId, perkId: string): { ok: true; perk: LifePerkDef } | { ok: false; reason: string } {
  const perk = PERK_BY_ID[perkId]
  if (!perk || perk.skill !== skillId) return { ok: false, reason: '找不到這項生活專精特長' }
  const sk = lifeSkillProgress(c, skillId)
  if (sk.level < perk.milestone) return { ok: false, reason: `需要「${LIFE_SKILL_DEFS[skillId].name}」熟練度達到 ${perk.milestone}` }
  if (sk.perks[perk.milestone]) return { ok: false, reason: `Lv.${perk.milestone} 檔位已選過專精，如需更改請使用洗點重選` }
  sk.perks[perk.milestone] = perk.id
  return { ok: true, perk }
}

/** 洗點重選某項生活技能的所有已選專精（保留熟練度，花費 RESPEC_COST_CC 白鶴） */
export function respecLifeSkill(state: GameState, c: Character, skillId: LifeSkillId): { ok: true; cost: number } | { ok: false; reason: string } {
  const sk = lifeSkillProgress(c, skillId)
  if (!Object.keys(sk.perks).length) return { ok: false, reason: '這項生活技能尚未選擇任何專精' }
  if (state.money_cc < RESPEC_COST_CC) return { ok: false, reason: `洗點重選需要 ${RESPEC_COST_CC} 白鶴` }
  state.money_cc -= RESPEC_COST_CC
  sk.perks = {}
  return { ok: true, cost: RESPEC_COST_CC }
}

// ---- 各業務系統保守數值查詢輔助 ----

/** 交易：買入總折扣比例（0～0.18，保守封頂絕不破經濟） */
export function lifeBuyDiscount(state: GameState, opts: { isSupply?: boolean; reputation?: number } = {}): number {
  const lv = bestPartyLifeLevel(state, 'trading')
  let disc = Math.min(0.09, lv * 0.0003) // 滿 300 基礎 -9%
  if (opts.isSupply && partyHasLifePerk(state, 'trade_50_buy')) disc += 0.03
  if ((opts.reputation ?? 0) >= 10 && partyHasLifePerk(state, 'trade_100_regular')) disc += 0.03
  if (partyHasLifePerk(state, 'trade_300_gold')) disc += 0.03
  return Math.min(0.18, disc)
}

/** 交易：賣出總溢價比例（0～0.25，保守封頂杜絕低買高賣刷錢） */
export function lifeSellBonus(state: GameState, opts: { isLootOrCraft?: boolean; isExport?: boolean; isAged?: boolean } = {}): number {
  const lv = bestPartyLifeLevel(state, 'trading')
  let bonus = Math.min(0.12, lv * 0.0004) // 滿 300 基礎 +12%
  if (opts.isLootOrCraft && partyHasLifePerk(state, 'trade_50_sell')) bonus += 0.04
  if (opts.isExport && partyHasLifePerk(state, 'trade_200_margin')) bonus += 0.08
  if (opts.isAged && partyHasLifePerk(state, 'alch_100_brew')) bonus += 0.12
  if (partyHasLifePerk(state, 'trade_300_gold')) bonus += 0.03
  return Math.min(0.28, bonus)
}

/** 打造／織造：品質升階機率加成（含基礎熟練度 + 輔料 Perk） */
export function lifeCraftRarityBonus(c: Character | undefined, craft: CraftId, opts: { hasAux?: boolean; sameTierAux?: boolean } = {}): number {
  if (!c) return 0
  const sid = craftToLifeSkill(craft)
  if (sid !== 'forging' && sid !== 'tailoring_jewel') return 0
  const lv = lifeSkillLevel(c, sid)
  let add = Math.min(0.15, lv * 0.0005) // 滿 300 +15%
  if (opts.hasAux) {
    if (sid === 'forging' && hasLifePerk(c, 'forge_200_aux_flat')) add += 0.08
    if (sid === 'tailoring_jewel' && hasLifePerk(c, 'tailor_200_aux_flat')) add += 0.08
  }
  if (opts.sameTierAux) {
    if (sid === 'forging' && hasLifePerk(c, 'forge_200_aux_match')) add += 0.15
    if (sid === 'tailoring_jewel' && hasLifePerk(c, 'tailor_200_aux_match')) add += 0.15
  }
  return add
}

/** 打造／織造：耗時倍率（滿 300 降 15%） */
export function lifeCraftTimeMult(c: Character | undefined, craft: CraftId): number {
  if (!c) return 1
  const sid = craftToLifeSkill(craft)
  const lv = lifeSkillLevel(c, sid)
  return Math.max(0.85, 1 - lv * 0.0005)
}

/** 檢定額外加值拆解（供 perks.ts / checks.ts / actions.ts / craft.ts 調用） */
export function lifeCheckParts(
  c: Character | undefined,
  opts: { skill?: SkillId; context?: string; craft?: CraftId; isAskAround?: boolean; isBrothelWork?: boolean; isBrothelTrain?: boolean; isSlaveTrain?: boolean },
): { label: string; value: number }[] {
  if (!c) return []
  const parts: { label: string; value: number }[] = []
  let sid: LifeSkillId | undefined
  if (opts.craft) sid = craftToLifeSkill(opts.craft)
  else if (opts.isAskAround) sid = 'social_street'
  else if (opts.isBrothelWork || opts.isBrothelTrain || opts.isSlaveTrain) sid = 'etiquette_allure'
  else sid = lifeSkillForCheck({ skill: opts.skill, context: opts.context })

  if (sid) {
    const lv = lifeSkillLevel(c, sid)
    const b = lifeCheckBonus(lv)
    if (b > 0) parts.push({ label: `${LIFE_SKILL_DEFS[sid].name}熟練`, value: b })
  }

  // 具體專精檢定加值（全部保守 +1～+2）
  if (opts.context === 'negotiation' && hasLifePerk(c, 'trade_150_haggle')) parts.push({ label: '精明議價', value: 2 })
  if (opts.skill === 'persuade' && hasLifePerk(c, 'soc_50_read')) parts.push({ label: '察言觀色', value: 1 })
  if (opts.isAskAround && hasLifePerk(c, 'soc_50_tavern')) parts.push({ label: '酒館耳目', value: 1 })
  if ((opts.context === 'gate' || opts.skill === 'deceive') && hasLifePerk(c, 'soc_100_gate')) parts.push({ label: '圓滑過關', value: 2 })
  if (opts.skill === 'intimidate' && hasLifePerk(c, 'soc_150_intimidate')) parts.push({ label: '威嚴震懾', value: 2 })
  if ((opts.skill === 'persuade' || opts.skill === 'deceive' || opts.skill === 'intimidate' || opts.context === 'negotiation') && hasLifePerk(c, 'soc_300_tongue')) {
    parts.push({ label: '無冕之舌', value: 1 })
  }
  if ((opts.context === 'lock' || opts.context === 'trap') && hasLifePerk(c, 'surv_100_lock')) parts.push({ label: '巧手開鎖', value: 2 })
  if ((opts.context === 'retreat' || opts.context === 'stealth' || opts.skill === 'stealth') && hasLifePerk(c, 'surv_150_scout')) parts.push({ label: '斥候警覺', value: 2 })
  if ((opts.context === 'travel' || opts.context === 'road' || opts.context === 'trap' || opts.context === 'lock') && hasLifePerk(c, 'surv_300_walker')) {
    parts.push({ label: '大地行者', value: 2 })
  }
  if (opts.isBrothelWork && hasLifePerk(c, 'etiq_100_brothel')) parts.push({ label: '風月手腕', value: 2 })
  if (opts.isBrothelTrain && hasLifePerk(c, 'etiq_150_train')) parts.push({ label: '花街名伶', value: 2 })
  if (opts.isSlaveTrain && hasLifePerk(c, 'etiq_150_dom')) parts.push({ label: '嚴慈並濟', value: 2 })
  if ((opts.skill === 'charm' || opts.skill === 'service') && hasLifePerk(c, 'etiq_200_charm')) parts.push({ label: '魅惑風姿', value: 2 })
  if ((opts.skill === 'charm' || opts.skill === 'service' || opts.isBrothelWork || opts.isBrothelTrain || opts.isSlaveTrain) && hasLifePerk(c, 'etiq_300_icon')) {
    parts.push({ label: '萬眾傾倒', value: 1 })
  }
  return parts
}

/** 供 AI 敘事上下文注入的精煉生活技藝摘要（僅列出 ≥50 的拿手技藝與宗師稱號） */
export function lifeSkillsPromptNote(c: Character | undefined): string {
  if (!c) return ''
  const ls = ensureLifeSkills(c)
  const notable: string[] = []
  for (const id of LIFE_SKILL_IDS) {
    const sk = ls.skills[id]
    if (sk.level < 50) continue
    const def = LIFE_SKILL_DEFS[id]
    const stage = sk.level >= 300 ? '宗師' : sk.level >= 250 ? '巨匠' : sk.level >= 200 ? '大師' : sk.level >= 150 ? '行家' : sk.level >= 100 ? '熟手' : '入門'
    const chosen = Object.values(sk.perks).map((pid) => pid ? PERK_BY_ID[pid]?.name : '').filter(Boolean)
    notable.push(`${def.name}${stage}（${sk.level}/300${chosen.length ? `；專精：${chosen.join('、')}` : ''}）`)
  }
  if (!notable.length) return ''
  const extra = hasLifePerk(c, 'etiq_300_icon') ? '；儀態「風華絕代」，舉手投足頗具魅力' : ''
  return `生活技藝：${notable.join('；')}${extra}`
}

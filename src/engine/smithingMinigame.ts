// 精簡直覺版 3D 打鐵小遊戲核心引擎：
// ① 一次性燒鐵定上限（5 段 0~100%，燒完直接鎖定為每段可鍛上限，不再回爐重複燒）
// ② 五段獨立打鐵（每段獨立計算，踩時機單錘加更多；打滿上限再打反而掉上限；同位置死敲／滿額再死敲會斷刃失敗）
// ③ 選輔料調 DC 投骰附魔（可重複附魔最多 5 次、每次 DC 遞增；第 1~2 次失敗可繼續但連敗 3 次炸爐，第 3~5 次失敗直接炸爐）
// 完全與現有傳統鍛造系統並存，不影響 CraftPanel / craft.ts 的一鍵與委託打造。

import { attrOf, mod } from './character'
import {
  auxElements,
  craftPlan,
  type AuxItem,
  type CraftOptions,
  type CraftPlan,
} from './craft'
import { craftName, craftXpFor, gainCraftXp } from './crafting'
import { craftRules, damageTypeName, itemDef, locationById, type Degree, type Mods } from './data'
import type { DiceSkinId } from './diceSkins'
import { applyEffects, type RewardEffect } from './effects'
import { gearName, gearRules, rarityName, registerGear, shiftRarity } from './gear'
import { gearTriggerDef, rollCraftTrigger } from './gearTriggers'
import { currentArea, currentCell, effectiveKind } from './grid'
import { furnitureIn, ownHomeOfArea } from './homes'
import {
  gainLifeSkillXp,
  hasLifePerk,
  lifeCheckParts,
  lifeCraftTimeMult,
  lifeSkillLevel,
  type LifeMilestone,
} from './lifeSkills'
import { formatMoney } from './money'
import { pcOf } from './party'
import { gainPerkMastery } from './perkMastery'
import { workshopMult } from './rooms'
import { advanceTime, commitReport, newReportId, withRng } from './state'
import { inventoryHere, pullFromHome } from './storage'
import type { Character, GameState, GearSpec, Report } from './types'

/** 鐵胚分段數量（從根部到尖端共 5 段） */
export const SMITHING_SEGMENTS = 5

/** 視覺黑體發光溫度對照常數（供 3D 鐵胚著色使用，由 0~100% 燒鐵進度線性映射） */
export const TEMP_AMBIENT = 160
export const TEMP_MIN_FORGE = 540
export const TEMP_IDEAL_MIN = 750
export const TEMP_IDEAL_MAX = 960
export const TEMP_OVERHEAT = 1040
export const TEMP_MAX = 1180

/** 完整起錘蓄力所需時間（秒）：約 0.78 秒蓄滿全力，鼓勵沉穩慢慢敲 */
export const HAMMER_CHARGE_FULL_SEC = 0.78

/** 起錘蓄力門檻：< 0.45 沒力氣會扣該段上限；>= 0.82 蓄滿全力重錘 */
export const WEAK_CHARGE_THRESHOLD = 0.45
export const PERFECT_CHARGE_THRESHOLD = 0.82

/** 單段過打扣上限幅度（%） */
export const OVERSTRIKE_CAP_DROP = 15

/** 蓄力不足沒力氣敲擊時，該段扣除的上限（%） */
export const WEAK_STRIKE_CAP_DROP = 8

/** 燒鐵滿 100% 後繼續燒，上限慢慢減少的保底值（%） */
export const HEAT_OVERBURN_MIN_CAP = 20

/** 燒滿 100% 後給予的短暫挪開寬容時間（秒） */
export const HEAT_OVERBURN_GRACE_SEC = 0.35

/** 附魔最大成功層數 */
export const MAX_ENCHANT_LEVEL = 5

/** 連續失敗炸爐次數上限（第 1、2 次附魔期間） */
export const MAX_CONSECUTIVE_ENCHANT_FAILS = 3

/** 第幾次附魔開始「失敗即直接炸爐」（第 3、4、5 次） */
export const HIGH_RISK_ENCHANT_TIER = 3

/** 單次附魔基礎 DC 表（對應第 1 ~ 5 次附魔，逐次遞增） */
export const ENCHANT_BASE_DC_BY_TIER = [11, 14, 17, 20, 23] as const

export type SmithingWorkpieceShape = 'blade' | 'axe' | 'spear' | 'armor'
export type SmithingGrade = 'S' | 'A' | 'B' | 'C' | 'D'
export type HammerHitQuality = 'perfect' | 'good' | 'weak' | 'cold' | 'overstrike' | 'broken'

export interface SmithingVenueCheck {
  ok: boolean
  venue: 'smithy' | 'home' | 'portable' | 'practice'
  label: string
  feeCc: number
  heatBonus: number
}

export interface SmithingWorkpieceTarget {
  /** 'real' 消耗真實材料鍛出進背包；'practice' 學徒演練（不耗材） */
  mode: 'real' | 'practice'
  crafterId: string
  base: string
  material: string
  aux: AuxItem[]
  opts: CraftOptions
  wish?: string
}

export interface SmithingSimState {
  shape: SmithingWorkpieceShape
  /** 階段 ①：5 段各自的燒鐵進度（0 ~ heatMaxCap[i]） */
  heatPct: number[]
  /** 階段 ①：5 段當前的燒鐵最大上限（初始皆 100%；燒滿 100% 後繼續燒會慢慢減少！） */
  heatMaxCap: number[]
  /** 階段 ①：各段滿火後停留在爐火上的累計時間（秒） */
  heatOverburnHold: number[]
  /** 階段 ①：各段當前是否正在過燒掉上限 */
  heatOverburning: boolean[]
  /** 供 3D 黑體輻射渲染使用的等效溫度陣列（°C） */
  temps: number[]
  /** 是否已完成階段 ① 燒鐵並鎖定上限（鎖定後不再回爐） */
  heatingLocked: boolean
  /** 燒鐵結束當刻鎖定下來的每段初始上限（0 ~ 100%） */
  lockedCaps: number[]
  /** 階段 ②：5 段當前剩餘可鍛打上限（0 ~ 100%，打滿後繼續打會掉上限） */
  segCaps: number[]
  /** 階段 ②：5 段當前已鍛打進度（0 ~ segCaps[i]） */
  segForge: number[]
  /** 每段過打次數統計 */
  segOverHits: number[]
  /** 全胚累計過打次數 */
  totalOverHits: number
  /** 燒鐵階段鐵胚相對於爐心的平移位置（-2 ~ +2） */
  forgeOffset: number
  /** 風箱當前鼓風強度（0 ~ 1） */
  bellowsPower: number
  /** 累計揮錘統計 */
  totalHits: number
  perfectHits: number
  goodHits: number
  weakHits: number
  coldHits: number
  repeatSpotPenalties: number
  combo: number
  maxCombo: number
  sparkScoreSum: number
  /** 上一次敲擊的區段，防同位置一直死敲 */
  lastHitSeg: number | null
  consecutiveSameSpot: number
  /** 是否因重複死敲／過打而斷刃失敗 */
  broken: boolean
  breakReason?: string
}

export interface HammerHitOutcome {
  quality: HammerHitQuality
  segment: number
  sparkIntensity: number
  sparkCount: number
  progressGain: number
  /** 過打時上限變化量（負值代表掉了多少上限） */
  capDelta: number
  /** 該段敲擊後的當前進度與上限 */
  segForgeAfter: number
  segCapAfter: number
  /** 全胚整體鍛打平均進度（0~100） */
  overallProgress: number
  /** 是否觸發同位置連敲警告 */
  repeatedSpot: boolean
  /** 本錘是否直接把武器敲斷 */
  broken: boolean
  feedback: string
  combo: number
}

export interface SmithingPerformanceSummary {
  /** 燒鐵平均上限（0~100） */
  heatScore: number
  /** 5 段最終平均鍛打度（0~100） */
  forgeAvg: number
  /** 節奏火花評分（0~100） */
  rhythmSparkScore: number
  /** 瑕疵段數量（未燒熱或最終完成度 < 60% 的區段數） */
  flawCount: number
  /** 綜合評分（0~100，斷刃為 0） */
  totalScore: number
  grade: SmithingGrade
  title: string
  tagline: string
  /** 鍛打品質對階段 ③ 附魔擲骰的額外加值 */
  enchantModBonus: number
  /** 3D 骰子皮膚 */
  diceSkin: DiceSkinId
  /** 是否斷刃失敗 */
  broken: boolean
  breakReason?: string
  /** 經驗倍率 */
  xpMult: number
  /** 瑕疵／品質摘要標籤 */
  notes: string[]
  stats: {
    totalHits: number
    perfectHits: number
    goodHits: number
    weakHits: number
    coldHits: number
    totalOverHits: number
    maxCombo: number
    avgSpark: number
    overallProgress: number
  }
}

export interface EnchantAuxCandidate {
  name: string
  have: number
  priceCc: number
  /** 單個估計降 DC 權重 */
  dcPower: number
  elements: string[]
  desc?: string
  isSample?: boolean
}

export interface SmithingSkillProfile {
  forgingLevel: number
  /** 爐火升溫倍率（輕便鐵砧 +15%） */
  heatSpeedMult: number
  /** 燒滿 100% 後的過燒寬容時間（秒） */
  overburnGraceSec: number
  /** 過燒掉上限速率倍率（熟練度每 100 級 -10%，爐火純青再減半） */
  overburnRateMult: number
  /** 長按起錘蓄滿全力所需時間（秒，隨熟練度略微加快） */
  chargeFullSec: number
  /** 起錘沒力氣時扣除該段上限（預設 8%，無圖盲打減半至 4%） */
  weakCapDrop: number
  /** 滿額過打扣除該段上限（預設 15%，無圖盲打減半至 8%） */
  overstrikeCapDrop: number
  /** 蓄滿全力重錘額外進度（千錘靈光 +6%） */
  fullStrikeBonusGain: number
  /** 同點／過打防斷額外容錯次數（千錘靈光 +1） */
  extraSameSpotTolerance: number
  /** 投入元素輔料附魔額外降 DC（輔料引紋 -1） */
  auxFlatDcBonus: number
  /** 投入同階／高階輔料附魔額外降 DC（輔料進化 -2） */
  auxSameTierDcBonus: number
  /** 投入同階／高階輔料附魔成功時雙倍共鳴機率（輔料進化 25%） */
  auxSameTierDoubleChance: number
  /** 附魔投入輔料時省下 1 份輔料的機率（精打細算 20%） */
  auxSaveChance: number
  /** 整局「神匠護爐」炸爐豁免次數（神匠銘刻 1 次） */
  explodeShieldCharges: number
  /** 已啟用的鍛造專精摘要（供工坊介面直觀顯示） */
  activePerks: { id: string; name: string; effect: string }[]
}

/** 彙整角色的鍛造熟練度（0~300）與全部已領悟專精，讓每個鍛造技能在打鐵小遊戲中皆實質生效！ */
export function computeSmithingSkillProfile(crafter?: Character): SmithingSkillProfile {
  const lv = lifeSkillLevel(crafter, 'forging')
  const tier100 = Math.floor(lv / 100)

  const hasSalvage = hasLifePerk(crafter, 'forge_50_salvage')
  const hasAnvil = hasLifePerk(crafter, 'forge_50_anvil')
  const hasEdge = hasLifePerk(crafter, 'forge_100_edge')
  const hasPlate = hasLifePerk(crafter, 'forge_100_plate')
  const hasWood = hasLifePerk(crafter, 'forge_100_wood')
  const hasFrugal = hasLifePerk(crafter, 'forge_150_frugal')
  const hasBlind = hasLifePerk(crafter, 'forge_150_blind')
  const hasAuxFlat = hasLifePerk(crafter, 'forge_200_aux_flat')
  const hasAuxMatch = hasLifePerk(crafter, 'forge_200_aux_match')
  const hasMasterfire = hasLifePerk(crafter, 'forge_250_masterfire')
  const hasSpark = hasLifePerk(crafter, 'forge_250_spark')
  const hasSoul = hasLifePerk(crafter, 'forge_300_soul')

  const activePerks: { id: string; name: string; effect: string }[] = []
  if (hasSalvage) activePerks.push({ id: 'forge_50_salvage', name: '舊鐵回爐', effect: '斷刃／炸爐必搶救 1 份主材' })
  if (hasAnvil) activePerks.push({ id: 'forge_50_anvil', name: '輕便鐵砧', effect: '升溫 +15%・過燒寬容 +0.25s' })
  if (hasEdge) activePerks.push({ id: 'forge_100_edge', name: '鋒刃打磨', effect: '精良以上武器傷害 +1' })
  if (hasPlate) activePerks.push({ id: 'forge_100_plate', name: '厚甲鍛錘', effect: 'S 級／≥2 層附魔重甲盾牌減傷 +1' })
  if (hasWood) activePerks.push({ id: 'forge_100_wood', name: '巧木良工', effect: '自宅鍛坊經驗 +10%' })
  if (hasFrugal) activePerks.push({ id: 'forge_150_frugal', name: '精打細算', effect: '25% 返主材・附魔 20% 省輔料' })
  if (hasBlind) activePerks.push({ id: 'forge_150_blind', name: '無圖盲打', effect: '軟錘／過打掉上限減半' })
  if (hasAuxFlat) activePerks.push({ id: 'forge_200_aux_flat', name: '輔料引紋', effect: '元素輔料附魔 DC 再 -1' })
  if (hasAuxMatch) activePerks.push({ id: 'forge_200_aux_match', name: '輔料進化', effect: '同／高階輔料 DC -2・25% 雙倍附魔' })
  if (hasMasterfire) activePerks.push({ id: 'forge_250_masterfire', name: '爐火純青', effect: '過燒減半・大成功／滿 5 層品質躍升' })
  if (hasSpark) activePerks.push({ id: 'forge_250_spark', name: '千錘靈光', effect: '滿錘 +6%・防斷 +1・15% 品質 +1' })
  if (hasSoul) activePerks.push({ id: 'forge_300_soul', name: '神匠銘刻', effect: '每局 1 次神匠護爐免炸・6~7 階保底優秀' })

  return {
    forgingLevel: lv,
    heatSpeedMult: hasAnvil ? 1.15 : 1.0,
    overburnGraceSec: HEAT_OVERBURN_GRACE_SEC + tier100 * 0.12 + (hasAnvil ? 0.25 : 0),
    overburnRateMult: Math.max(0.35, (1 - tier100 * 0.1) * (hasMasterfire ? 0.5 : 1)),
    chargeFullSec: Math.max(0.62, Number((HAMMER_CHARGE_FULL_SEC - tier100 * 0.05).toFixed(2))),
    weakCapDrop: hasBlind ? Math.ceil(WEAK_STRIKE_CAP_DROP / 2) : WEAK_STRIKE_CAP_DROP,
    overstrikeCapDrop: hasBlind ? Math.ceil(OVERSTRIKE_CAP_DROP / 2) : OVERSTRIKE_CAP_DROP,
    fullStrikeBonusGain: hasSpark ? 6 : 0,
    extraSameSpotTolerance: hasSpark ? 1 : 0,
    auxFlatDcBonus: hasAuxFlat ? 1 : 0,
    auxSameTierDcBonus: hasAuxMatch ? 2 : 0,
    auxSameTierDoubleChance: hasAuxMatch ? 0.25 : 0,
    auxSaveChance: hasFrugal ? 0.2 : 0,
    explodeShieldCharges: hasSoul ? 1 : 0,
    activePerks,
  }
}

export interface EnchantCheckPreview {
  nextTier: number
  baseDc: number
  auxDcReduction: number
  /** 來自鍛造專精（輔料引紋／輔料進化）的額外降 DC */
  perkDcReduction: number
  perkDcLabels: string[]
  finalDc: number
  baseModifier: number
  forgingBonus: number
  totalModifier: number
  /** 1d20 預估成功率（5~95%） */
  successChancePct: number
  /** 偏好元素方向 */
  elements: string[]
  /** 是否投入了與主材同階或更高階的輔料 */
  hasSameOrHigherTierAux: boolean
  /** 第 3~5 次附魔：失敗即直接炸爐 */
  highRiskExplode: boolean
  /** 第 1~2 次附魔且已連敗 2 次：再敗即滿 3 連敗炸爐 */
  lastChanceExplode: boolean
  /** 本局是否仍有「神匠護爐」炸爐豁免保護 */
  hasExplodeShield: boolean
}

export interface AppliedEnchantLayer {
  tier: number
  label: string
  elements: string[]
  natural: number
  total: number
  dc: number
  isCrit: boolean
}

export interface EnchantRollOutcome {
  tier: number
  natural: number
  modifier: number
  total: number
  dc: number
  success: boolean
  isCrit: boolean
  exploded: boolean
  /** 是否觸發「神匠護爐」免炸豁免 */
  shieldedFromExplode?: boolean
  /** 是否觸發「輔料進化」額外雙倍共鳴 */
  bonusResonance?: boolean
  /** 是否觸發「精打細算」省下 1 份輔料 */
  auxSavedName?: string
  explodeReason?: string
  consecutiveFailsAfter: number
  enchantLevelAfter: number
  auxUsed: AuxItem[]
  layer?: AppliedEnchantLayer
  feedback: string
}

export interface EnchantState {
  enchantLevel: number
  consecutiveFails: number
  totalAttempts: number
  exploded: boolean
  explodeReason?: string
  /** 神匠銘刻（Lv.300）剩餘炸爐豁免次數 */
  explodeShieldLeft: number
  explodeShieldTriggered: boolean
  /** 精打細算本局共省下的輔料份數 */
  savedAuxCount: number
  /** 累積寫入 GearSpec 的真實附魔數值 */
  enchants: NonNullable<GearSpec['enchants']>
  /** 每一層成功附魔的可讀明細 */
  appliedLayers: AppliedEnchantLayer[]
  /** 每次投骰記錄 */
  history: EnchantRollOutcome[]
  /** 整個附魔階段實際已投入並消耗掉的輔料匯總 */
  usedAux: AuxItem[]
}

export interface SmithingFinalResult {
  mode: 'real' | 'practice'
  outcomeStatus: 'forged' | 'broken' | 'exploded'
  targetName: string
  shape: SmithingWorkpieceShape
  performance: SmithingPerformanceSummary
  enchantState: EnchantState
  summaryText: string
  itemsGained: { name: string; qty: number }[]
  craftXpGained: number
  craftLeveledTo?: number
  lifeXpGained: number
  lifeLeveledUp?: boolean
  lifeAfterLevel?: number
  lifeUnlockedMilestones?: LifeMilestone[]
  /** 本局觸發的鍛造專精效果說明 */
  perkTriggers: string[]
  simulatedRarityName?: string
  finalGearSpec?: GearSpec
  report?: Report
}

/** 演練模式專用的免費試煉輔料清單 */
const PRACTICE_SAMPLE_AUX: { name: string; priceCc: number; elements: string[]; desc: string }[] = [
  { name: '試煉・赤炎晶塵', priceCc: 45, elements: ['fire'], desc: '蘊含熾熱火元素，降低附魔 DC 並偏向火焰附魔' },
  { name: '試煉・極霜碎核', priceCc: 45, elements: ['cold'], desc: '冰涼凝結魔力，降低附魔 DC 並偏向冰霜附魔' },
  { name: '試煉・雷鳴導晶', priceCc: 80, elements: ['lightning'], desc: '高導電符文碎晶，顯著降低 DC 並偏向雷電附魔' },
  { name: '試煉・星輝秘粉', priceCc: 150, elements: ['radiant', 'force'], desc: '高純度高階催化粉，大幅降低 DC 並偏向聖光／力場' },
  { name: '試煉・龍血寶石', priceCc: 280, elements: ['fire', 'necrotic'], desc: '傳奇級附魔催化輔料，極大幅度降低高階附魔 DC' },
]

/** 將 0~100% 燒鐵進度線性映射為 3D 黑體輻射溫度（160°C ~ 950°C） */
export function heatPctToTemp(pct: number): number {
  const clamped = Math.max(0, Math.min(100, pct))
  if (clamped <= 0) return TEMP_AMBIENT
  return Math.round(TEMP_AMBIENT + (clamped / 100) * (950 - TEMP_AMBIENT))
}

/** 同步 3D 顯示用溫度陣列 */
function syncDisplayTemps(sim: SmithingSimState) {
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    if (!sim.heatingLocked) {
      if (sim.heatOverburning[i]) {
        // 正在過燒掉上限：白熾警示光澤並觸發 3D 過熱火星
        sim.temps[i] = TEMP_OVERHEAT + 90
      } else {
        sim.temps[i] = heatPctToTemp(sim.heatPct[i] ?? 0)
      }
    } else if (sim.broken) {
      sim.temps[i] = TEMP_AMBIENT
    } else {
      // 打鐵階段：依剩餘上限呈現熾熱光澤，未燒段呈現暗冷鐵色，打滿段呈現亮金鋼澤
      const cap = sim.segCaps[i] ?? 0
      sim.temps[i] = cap <= 0 ? TEMP_AMBIENT : heatPctToTemp(Math.max(35, cap))
    }
  }
}

/** 檢核當前所在場所的打鐵爐條件 */
export function checkSmithingVenue(state: GameState): SmithingVenueCheck {
  const area = currentArea(state)
  const cell = currentCell(state)
  const kind = effectiveKind(area, cell)
  const areaText = `${area.key} ${area.name} ${state.area ?? ''}`.toLowerCase()

  if (kind === 'smithy' || areaText.includes('smithy') || areaText.includes('_f_in') || area.name.includes('鐵匠') || area.name.includes('铁匠')) {
    return {
      ok: true,
      venue: 'smithy',
      label: '鐵匠鋪熾熱鍛造爐',
      feeCc: 0,
      heatBonus: 1.2,
    }
  }

  const home = ownHomeOfArea(state, area)
  if (home) {
    const forgeFurn = furnitureIn(home).find((f) => {
      const fd = itemDef(f.name)?.furniture
      if (!fd) return false
      return fd.craft === 'smithing' || f.name.includes('鍛造') || f.name.includes('鐵砧') || f.name.includes('熔爐')
    })
    if (forgeFurn) {
      return {
        ok: true,
        venue: 'home',
        label: `自宅鍛坊（${forgeFurn.name}）`,
        feeCc: 0,
        heatBonus: 1.12,
      }
    }
  }

  return {
    ok: true,
    venue: 'portable',
    label: '行軍折疊鍛爐與鐵砧',
    feeCc: 0,
    heatBonus: 1.0,
  }
}

/** 依據裝備底材推斷 3D 鐵胚造型 */
export function shapeForBase(baseId: string): SmithingWorkpieceShape {
  const def = gearRules.bases[baseId]
  if (!def) return 'blade'
  const id = baseId.toLowerCase()
  const name = def.name
  if (def.weapon) {
    if (id.includes('axe') || id.includes('hammer') || id.includes('mace') || id.includes('flail') || name.includes('斧') || name.includes('錘') || name.includes('鎚')) {
      return 'axe'
    }
    if (id.includes('spear') || id.includes('lance') || id.includes('halberd') || id.includes('pike') || name.includes('槍') || name.includes('戟') || name.includes('矛')) {
      return 'spear'
    }
    return 'blade'
  }
  return 'armor'
}

/** 建立一局全新的打鐵模擬狀態 */
export function createSmithingSim(baseId: string): SmithingSimState {
  const sim: SmithingSimState = {
    shape: shapeForBase(baseId),
    heatPct: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    heatMaxCap: Array.from({ length: SMITHING_SEGMENTS }, () => 100),
    heatOverburnHold: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    heatOverburning: Array.from({ length: SMITHING_SEGMENTS }, () => false),
    temps: Array.from({ length: SMITHING_SEGMENTS }, () => TEMP_AMBIENT),
    heatingLocked: false,
    lockedCaps: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    segCaps: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    segForge: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    segOverHits: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    totalOverHits: 0,
    forgeOffset: 0,
    bellowsPower: 0,
    totalHits: 0,
    perfectHits: 0,
    goodHits: 0,
    weakHits: 0,
    coldHits: 0,
    repeatSpotPenalties: 0,
    combo: 0,
    maxCombo: 0,
    sparkScoreSum: 0,
    lastHitSeg: null,
    consecutiveSameSpot: 0,
    broken: false,
  }
  return sim
}

/** 脈衝拉動一次風箱 */
export function pumpBellows(sim: SmithingSimState, boost = 0.62) {
  if (sim.heatingLocked) return
  sim.bellowsPower = Math.min(1, Math.max(sim.bellowsPower, 0.25) + boost)
}

/**
 * 階段 ① 燒鐵每幀推進：
 * - 每段從 0% 燒至當前上限（初始 100%）；
 * - 若某段已經燒滿當前上限（100%）卻仍繼續留在爐心猛燒，經過短暫寬容後，該段上限會開始慢慢減少！
 */
export function tickHeatingStep(
  sim: SmithingSimState,
  dtSec: number,
  venueHeatBonus = 1.0,
  skillProfile?: Pick<SmithingSkillProfile, 'heatSpeedMult' | 'overburnGraceSec' | 'overburnRateMult'>,
) {
  if (sim.heatingLocked) return
  const dt = Math.min(0.1, Math.max(0, dtSec))
  if (dt <= 0) return

  const heatSpeedMult = skillProfile?.heatSpeedMult ?? 1.0
  const overburnGrace = skillProfile?.overburnGraceSec ?? HEAT_OVERBURN_GRACE_SEC
  const overburnRateMult = skillProfile?.overburnRateMult ?? 1.0

  // 爐心對應鐵胚的索引中心（forgeOffset ∈ [-2, 2]）
  const hotCenterIdx = 2 - sim.forgeOffset
  const bellowsMult = (1 + sim.bellowsPower * 2.1) * venueHeatBonus * heatSpeedMult

  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    const dist = Math.abs(i - hotCenterIdx)
    const heatWeight = dist <= 1.35 ? Math.exp(-(dist * dist) / 1.05) : 0
    const curMax = sim.heatMaxCap[i]!
    const curHeat = sim.heatPct[i]!

    // 僅「正對爐心直火猛烤（heatWeight >= 0.72）」的區段在燒滿後繼續烤才會過燒掉上限；烤相鄰段時的餘溫不會誤傷剛燒滿的隔壁段！
    const inDirectFlame = heatWeight >= 0.72
    if (curHeat >= curMax - 0.4 && inDirectFlame) {
      sim.heatOverburnHold[i] = sim.heatOverburnHold[i]! + dt
      if (sim.heatOverburnHold[i]! >= overburnGrace) {
        sim.heatOverburning[i] = true
        const dropRate = (4.2 + sim.bellowsPower * 6.5) * heatWeight * venueHeatBonus * overburnRateMult
        const nextMax = Math.max(HEAT_OVERBURN_MIN_CAP, curMax - dropRate * dt)
        sim.heatMaxCap[i] = nextMax
        sim.heatPct[i] = Math.min(curHeat, nextMax)
      } else {
        sim.heatOverburning[i] = false
        sim.heatPct[i] = curMax
      }
    } else {
      sim.heatOverburning[i] = false
      if (!inDirectFlame) sim.heatOverburnHold[i] = 0
      const gain = 18.5 * heatWeight * bellowsMult * dt
      // 燒完的段基本保溫，只在完全遠離爐心且未滿時極微弱散熱
      const cool = heatWeight < 0.05 && curHeat < curMax - 0.5 ? 0.55 * dt : 0
      sim.heatPct[i] = Math.max(0, Math.min(curMax, curHeat + gain - cool))
    }
  }

  sim.bellowsPower = Math.max(0, sim.bellowsPower - dt * 0.65)
  syncDisplayTemps(sim)
}

/** 評估當前 5 段燒鐵狀態（含過燒損耗預覽） */
export function evaluateHeatingCaps(sim: Pick<SmithingSimState, 'heatPct' | 'heatMaxCap' | 'heatOverburning'>): {
  avgPct: number
  fullCount: number
  unheatedCount: number
  overburnedCount: number
  overburningNow: boolean
  capsPreview: number[]
} {
  const capsPreview = sim.heatPct.map((h, i) => {
    const capped = Math.min(h, sim.heatMaxCap[i] ?? 100)
    return capped < 5 ? 0 : Math.min(100, Math.round(capped))
  })
  const sum = capsPreview.reduce((a, b) => a + b, 0)
  const fullCount = capsPreview.filter((c) => c >= 99).length
  const unheatedCount = capsPreview.filter((c) => c <= 0).length
  const overburnedCount = sim.heatMaxCap.filter((m) => m < 99.5).length
  const overburningNow = sim.heatOverburning.some(Boolean)
  return {
    avgPct: Math.round(sum / SMITHING_SEGMENTS),
    fullCount,
    unheatedCount,
    overburnedCount,
    overburningNow,
    capsPreview,
  }
}

/**
 * 一次性結算燒鐵並鎖定 5 段打鐵上限，直接進入階段 ② 鐵砧打鐵（從此不再回爐！）
 */
export function lockHeatingAndStartAnvil(sim: SmithingSimState): number[] {
  const caps = sim.heatPct.map((h, i) => {
    const capped = Math.min(h, sim.heatMaxCap[i] ?? 100)
    return capped < 5 ? 0 : Math.min(100, Math.round(capped))
  })
  sim.lockedCaps = [...caps]
  sim.segCaps = [...caps]
  sim.segForge = Array.from({ length: SMITHING_SEGMENTS }, () => 0)
  sim.segOverHits = Array.from({ length: SMITHING_SEGMENTS }, () => 0)
  sim.heatOverburning = Array.from({ length: SMITHING_SEGMENTS }, () => false)
  sim.totalOverHits = 0
  sim.heatingLocked = true
  sim.bellowsPower = 0
  sim.lastHitSeg = null
  sim.consecutiveSameSpot = 0
  syncDisplayTemps(sim)
  return [...caps]
}

/** 計算 5 段當前的平均鍛打完成度（0 ~ 100） */
export function overallForgeProgress(sim: Pick<SmithingSimState, 'segForge'>): number {
  const sum = sim.segForge.reduce((a, b) => a + b, 0)
  return Math.min(100, Math.round(sum / SMITHING_SEGMENTS))
}

/** 計算 5 段當前剩餘上限的平均值（0 ~ 100） */
export function overallCapAverage(sim: Pick<SmithingSimState, 'segCaps'>): number {
  const sum = sim.segCaps.reduce((a, b) => a + b, 0)
  return Math.min(100, Math.round(sum / SMITHING_SEGMENTS))
}

/** 檢查所有有上限的區段是否都已打滿 */
export function allHeatedSegmentsFull(sim: Pick<SmithingSimState, 'segCaps' | 'segForge'>): boolean {
  let hasAny = false
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    if (sim.segCaps[i]! > 0) {
      hasAny = true
      if (sim.segForge[i]! < sim.segCaps[i]!) return false
    }
  }
  return hasAny
}

/**
 * 階段 ② 鐵砧揮錘（《天國拯救 2》風格長按起錘蓄力 → 鬆開落錘）！
 * @param sim 打鐵模擬狀態
 * @param segment 目標區段 0..4
 * @param chargePower 長按蓄力比例 0..1（按太短 < 0.45 沒力氣會扣上限；>= 0.82 蓄滿全力重錘）
 */
export function strikeAnvil(
  sim: SmithingSimState,
  segment: number,
  chargePower: number,
  skillProfile?: Pick<
    SmithingSkillProfile,
    'weakCapDrop' | 'overstrikeCapDrop' | 'fullStrikeBonusGain' | 'extraSameSpotTolerance'
  >,
): HammerHitOutcome {
  if (!sim.heatingLocked) {
    lockHeatingAndStartAnvil(sim)
  }
  const seg = Math.max(0, Math.min(SMITHING_SEGMENTS - 1, Math.round(segment)))
  const power = Math.max(0, Math.min(1, chargePower))
  const weakCapDrop = skillProfile?.weakCapDrop ?? WEAK_STRIKE_CAP_DROP
  const overstrikeCapDrop = skillProfile?.overstrikeCapDrop ?? OVERSTRIKE_CAP_DROP
  const fullBonusGain = skillProfile?.fullStrikeBonusGain ?? 0
  const extraTol = skillProfile?.extraSameSpotTolerance ?? 0
  const breakSameSpotLimit = 4 + extraTol

  if (sim.broken) {
    return {
      quality: 'broken',
      segment: seg,
      sparkIntensity: 0,
      sparkCount: 0,
      progressGain: 0,
      capDelta: 0,
      segForgeAfter: sim.segForge[seg]!,
      segCapAfter: sim.segCaps[seg]!,
      overallProgress: overallForgeProgress(sim),
      repeatedSpot: false,
      broken: true,
      feedback: sim.breakReason ?? '💥 武器已斷裂，本次打鐵失敗！',
      combo: 0,
    }
  }

  sim.totalHits++
  const sameSpot = sim.lastHitSeg === seg
  sim.consecutiveSameSpot = sameSpot ? sim.consecutiveSameSpot + 1 : 1
  sim.lastHitSeg = seg

  const curCap = sim.segCaps[seg]!
  const curForge = sim.segForge[seg]!

  // 情況 1：該段在燒鐵階段沒燒（上限 0%）→ 敲擊完全無效，連敲達上限同樣脆斷
  if (curCap <= 0) {
    sim.coldHits++
    sim.combo = 0
    if (sim.consecutiveSameSpot >= breakSameSpotLimit) {
      sim.broken = true
      sim.breakReason = `第 #${seg + 1} 段未燒熱又反覆硬砸，冷鐵脆裂導致武器斷掉！`
      syncDisplayTemps(sim)
      return {
        quality: 'broken',
        segment: seg,
        sparkIntensity: 4,
        sparkCount: 6,
        progressGain: 0,
        capDelta: 0,
        segForgeAfter: 0,
        segCapAfter: 0,
        overallProgress: overallForgeProgress(sim),
        repeatedSpot: true,
        broken: true,
        feedback: `💥 ${sim.breakReason}`,
        combo: 0,
      }
    }
    const sparkIntensity = 8
    sim.sparkScoreSum += sparkIntensity
    return {
      quality: 'cold',
      segment: seg,
      sparkIntensity,
      sparkCount: 3,
      progressGain: 0,
      capDelta: 0,
      segForgeAfter: 0,
      segCapAfter: 0,
      overallProgress: overallForgeProgress(sim),
      repeatedSpot: sim.consecutiveSameSpot >= 3,
      broken: false,
      feedback: `❄️ 第 #${seg + 1} 段未燒熱（上限 0%），敲擊無效，武器將留下瑕疵！`,
      combo: 0,
    }
  }

  // 情況 2：該段已經打滿上限，還繼續打 → 掉上限！重複死敲或過打過多直接斷刃！
  if (curForge >= curCap) {
    const newCap = Math.max(0, curCap - overstrikeCapDrop)
    const capDelta = newCap - curCap
    sim.segCaps[seg] = newCap
    sim.segForge[seg] = Math.min(curForge, newCap)
    sim.segOverHits[seg]!++
    sim.totalOverHits++
    sim.combo = 0

    // 打滿了還在同一位置連敲、或該段過打達上限、或全胚累計過打達上限、或上限被打垮至 <= 15% → 武器斷掉！
    const shouldBreak =
      (sameSpot && sim.consecutiveSameSpot >= 2 + extraTol) ||
      sim.segOverHits[seg]! >= 2 + extraTol ||
      sim.totalOverHits >= 3 + extraTol ||
      newCap <= 15

    if (shouldBreak) {
      sim.broken = true
      sim.breakReason = sameSpot
        ? `第 #${seg + 1} 段已打滿上限卻仍原地死敲，鐵胚應聲斷成兩截！`
        : `過度重複鍛打已滿區段，金屬疲勞導致武器斷裂！`
      syncDisplayTemps(sim)
      return {
        quality: 'broken',
        segment: seg,
        sparkIntensity: 10,
        sparkCount: 18,
        progressGain: 0,
        capDelta,
        segForgeAfter: sim.segForge[seg]!,
        segCapAfter: newCap,
        overallProgress: overallForgeProgress(sim),
        repeatedSpot: sameSpot,
        broken: true,
        feedback: `💥 ${sim.breakReason}`,
        combo: 0,
      }
    }

    sim.sparkScoreSum += 16
    syncDisplayTemps(sim)
    return {
      quality: 'overstrike',
      segment: seg,
      sparkIntensity: 16,
      sparkCount: 8,
      progressGain: 0,
      capDelta,
      segForgeAfter: sim.segForge[seg]!,
      segCapAfter: newCap,
      overallProgress: overallForgeProgress(sim),
      repeatedSpot: sameSpot,
      broken: false,
      feedback: `⚠️ 第 #${seg + 1} 段已滿還打！上限倒扣 ${Math.abs(capDelta)}%（剩 ${newCap}%），快挪走否則必斷！`,
      combo: 0,
    }
  }

  // 情況 3：該段尚未打滿，但玩家原地死敲同一格達上限 → 疲勞斷刃！
  if (sim.consecutiveSameSpot >= breakSameSpotLimit) {
    sim.broken = true
    sim.combo = 0
    sim.breakReason = `在同一位置（第 #${seg + 1} 段）連續死敲 ${breakSameSpotLimit} 錘未均勻挪動，武器疲勞斷裂！`
    syncDisplayTemps(sim)
    return {
      quality: 'broken',
      segment: seg,
      sparkIntensity: 10,
      sparkCount: 16,
      progressGain: 0,
      capDelta: 0,
      segForgeAfter: sim.segForge[seg]!,
      segCapAfter: sim.segCaps[seg]!,
      overallProgress: overallForgeProgress(sim),
      repeatedSpot: true,
      broken: true,
      feedback: `💥 ${sim.breakReason}`,
      combo: 0,
    }
  }

  const repeatedSpot = sim.consecutiveSameSpot >= 3
  if (repeatedSpot) sim.repeatSpotPenalties++

  // 均勻敲打係數：第 1 錘 1.0，連敲第 2 錘 0.85，第 3 錘以上 0.55（並強警示）
  const repeatMult = sim.consecutiveSameSpot === 1 ? 1.0 : sim.consecutiveSameSpot === 2 ? 0.85 : 0.55

  let quality: HammerHitQuality
  let baseGain: number
  let sparkIntensity: number
  let sparkCount: number
  let capDelta = 0
  let feedback: string

  if (power >= PERFECT_CHARGE_THRESHOLD && !repeatedSpot) {
    quality = 'perfect'
    sim.perfectHits++
    sim.combo++
    if (sim.combo > sim.maxCombo) sim.maxCombo = sim.combo
    baseGain = 36 + fullBonusGain
    sparkIntensity = Math.round(86 + power * 14)
    sparkCount = 46 + Math.min(18, sim.combo * 3)
    feedback = sim.combo >= 3
      ? `⚡ 蓄滿全力重錘 ×${sim.combo} 連擊！金星四濺！`
      : fullBonusGain > 0
        ? '⚡ 千錘靈光・蓄滿全力重錘！進度暴漲！'
        : '⚡ 沉穩蓄滿・全力重錘！熾亮火花綻放，進度猛漲！'
  } else if (power >= WEAK_CHARGE_THRESHOLD) {
    quality = 'good'
    sim.goodHits++
    baseGain = 22
    sparkIntensity = Math.round(52 + power * 28)
    sparkCount = 22
    feedback = repeatedSpot
      ? `⚠️ 第 #${seg + 1} 段已連敲 ${sim.consecutiveSameSpot} 錘！再敲這格會斷，快換別段！`
      : sim.consecutiveSameSpot === 2
        ? '🔥 力道紮實！建議挪去相鄰段慢慢均勻敲～'
        : '🔥 紮實一錘！再多長按一點蓄滿起錘，進度漲更多！'
  } else {
    // 長按時間太短、起錘沒力氣 → 下錘砸虛，反而損傷該段上限！
    quality = 'weak'
    sim.weakHits++
    sim.combo = 0
    baseGain = 8
    sparkIntensity = Math.round(14 + power * 18)
    sparkCount = 6
    const nextCap = Math.max(0, curCap - weakCapDrop)
    capDelta = nextCap - curCap
    sim.segCaps[seg] = nextCap
    feedback = repeatedSpot
      ? `⚠️ 起錘沒力氣又連敲 ${sim.consecutiveSameSpot} 錘！上限 ${capDelta}%，再敲必斷快挪開！`
      : `💨 長按太短沒力氣！這錘砸虛了，第 #${seg + 1} 段上限 ${capDelta}%（剩 ${nextCap}%），請慢慢長按蓄力再鬆手！`
  }

  const effectiveCap = sim.segCaps[seg]!
  const rawGain = Math.max(3, Math.round(baseGain * repeatMult))
  const remaining = Math.max(0, effectiveCap - curForge)
  const actualGain = Math.min(remaining, rawGain)
  sim.segForge[seg] = Math.min(effectiveCap, curForge + actualGain)
  sim.sparkScoreSum += sparkIntensity

  if (sim.segForge[seg]! >= effectiveCap && effectiveCap > 0 && quality !== 'weak') {
    feedback = allHeatedSegmentsFull(sim)
      ? '✨ 全部區段均已打滿上限！可以立即淬火進入附魔擲骰！'
      : `✨ 第 #${seg + 1} 段已打滿上限（${effectiveCap}%）！請移去其他段（再打會掉上限）`
  }

  syncDisplayTemps(sim)

  return {
    quality,
    segment: seg,
    sparkIntensity,
    sparkCount,
    progressGain: actualGain,
    capDelta,
    segForgeAfter: sim.segForge[seg]!,
    segCapAfter: effectiveCap,
    overallProgress: overallForgeProgress(sim),
    repeatedSpot,
    broken: false,
    feedback,
    combo: sim.combo,
  }
}

/** 根據打鐵結果評估武器胚體品質（決定後續附魔擲骰加值與成品基礎品相） */
export function summarizeSmithingPerformance(sim: SmithingSimState): SmithingPerformanceSummary {
  const heatScore = Math.round(sim.lockedCaps.reduce((a, b) => a + b, 0) / SMITHING_SEGMENTS)
  const forgeAvg = overallForgeProgress(sim)
  const avgSpark = sim.totalHits > 0 ? Math.round(sim.sparkScoreSum / sim.totalHits) : 0
  const perfectRatio = sim.totalHits > 0 ? sim.perfectHits / sim.totalHits : 0
  const rhythmSparkScore = sim.totalHits === 0
    ? 0
    : Math.max(0, Math.min(100, Math.round(avgSpark * 0.7 + perfectRatio * 22 + Math.min(14, sim.maxCombo * 2))))

  let flawCount = 0
  let unheatedCount = 0
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    if (sim.lockedCaps[i]! <= 0) unheatedCount++
    if (sim.segForge[i]! < 60) flawCount++
  }

  if (sim.broken) {
    return {
      heatScore,
      forgeAvg,
      rhythmSparkScore,
      flawCount: SMITHING_SEGMENTS,
      totalScore: 0,
      grade: 'D',
      title: '斷刃報廢',
      tagline: sim.breakReason ?? '鍛打過猛或原地死敲，鐵胚應聲斷裂！',
      enchantModBonus: -3,
      diceSkin: 'classic_obsidian',
      broken: true,
      breakReason: sim.breakReason,
      xpMult: 0.45,
      notes: [sim.breakReason ?? '武器在鐵砧上斷裂，本次鍛造失敗'],
      stats: {
        totalHits: sim.totalHits,
        perfectHits: sim.perfectHits,
        goodHits: sim.goodHits,
        weakHits: sim.weakHits,
        coldHits: sim.coldHits,
        totalOverHits: sim.totalOverHits,
        maxCombo: sim.maxCombo,
        avgSpark,
        overallProgress: forgeAvg,
      },
    }
  }

  const overPenalty = sim.totalOverHits * 8
  const flawPenalty = unheatedCount * 12 + Math.max(0, flawCount - unheatedCount) * 5
  const totalScore = Math.max(
    0,
    Math.min(100, Math.round(forgeAvg * 0.78 + rhythmSparkScore * 0.22 - overPenalty - flawPenalty)),
  )

  let grade: SmithingGrade
  if (totalScore >= 88 && unheatedCount === 0 && sim.totalOverHits === 0) grade = 'S'
  else if (totalScore >= 74 && unheatedCount === 0) grade = 'A'
  else if (totalScore >= 56) grade = 'B'
  else if (totalScore >= 36) grade = 'C'
  else grade = 'D'

  const meta: Record<
    SmithingGrade,
    { title: string; tagline: string; enchantModBonus: number; diceSkin: DiceSkinId; xpMult: number }
  > = {
    S: {
      title: 'S 級・無瑕神胚',
      tagline: '五段滿火均鍛、紋理天成！附魔加值 +3 並自帶「精工錘紋」！',
      enchantModBonus: 3,
      diceSkin: 'ach_molten_amber',
      xpMult: 1.45,
    },
    A: {
      title: 'A 級・上等精胚',
      tagline: '火候到位、落錘勻稱，附魔檢定獲得 +2 加值！',
      enchantModBonus: 2,
      diceSkin: 'ach_rosegold_enamel',
      xpMult: 1.25,
    },
    B: {
      title: 'B 級・紮實良胚',
      tagline: '結構穩固、順利成器，附魔檢定獲得 +1 加值。',
      enchantModBonus: 1,
      diceSkin: 'art_drake',
      xpMult: 1.1,
    },
    C: {
      title: 'C 級・略帶微瑕',
      tagline: '部分區段火候不足或過打留痕，附魔檢定承受 -1 減值。',
      enchantModBonus: -1,
      diceSkin: 'classic_wood',
      xpMult: 0.9,
    },
    D: {
      title: 'D 級・瑕疵明顯',
      tagline: '多段未燒或鍛打嚴重不足，胚體有明顯瑕疵，附魔檢定 -2。',
      enchantModBonus: -2,
      diceSkin: 'classic_obsidian',
      xpMult: 0.75,
    },
  }

  const notes: string[] = []
  if (unheatedCount > 0) notes.push(`${unheatedCount} 段未燒熱，武器留下明顯鍛造瑕疵`)
  if (sim.totalOverHits > 0) notes.push(`過打 ${sim.totalOverHits} 次導致區段上限受損`)
  if (grade === 'S') notes.push('無瑕滿鍛：成器自帶「精工錘紋」（傷害/減傷 +1）')
  if (!notes.length) notes.push('五段均勻成器，適合投入輔料挑戰高階附魔！')

  return {
    heatScore,
    forgeAvg,
    rhythmSparkScore,
    flawCount,
    totalScore,
    grade,
    ...meta[grade],
    broken: false,
    notes,
    stats: {
      totalHits: sim.totalHits,
      perfectHits: sim.perfectHits,
      goodHits: sim.goodHits,
      weakHits: sim.weakHits,
      coldHits: sim.coldHits,
      totalOverHits: sim.totalOverHits,
      maxCombo: sim.maxCombo,
      avgSpark,
      overallProgress: forgeAvg,
    },
  }
}

// ==================== 階段 ③：選輔料調 DC → 投骰附魔（最多 5 次 / 炸爐風險） ====================

/** 建立一份全新的附魔階段狀態（自動讀入神匠銘刻的炸爐豁免護盾） */
export function createEnchantState(crafter?: Character): EnchantState {
  const sp = computeSmithingSkillProfile(crafter)
  return {
    enchantLevel: 0,
    consecutiveFails: 0,
    totalAttempts: 0,
    exploded: false,
    explodeShieldLeft: sp.explodeShieldCharges,
    explodeShieldTriggered: false,
    savedAuxCount: 0,
    enchants: {},
    appliedLayers: [],
    history: [],
    usedAux: [],
  }
}

/** 計算角色進行附魔擲骰的基礎工藝加值（保持合理區間，讓 DC 與輔料選擇始終有意義） */
export function computeSmithingBaseModifier(crafter: Character, plan?: CraftPlan): { baseModifier: number; dc: number } {
  const skill = craftRules.skills.smithing
  const attrBonus = Math.trunc(mod(attrOf(crafter, skill.attr)) / craftRules.attr_div)
  const craftLevel = plan ? plan.level : Math.max(1, Math.floor(lifeSkillLevel(crafter, 'forging') / 50) + 1)
  const craftBonus = craftLevel * craftRules.level_bonus
  const lifeBonus = lifeCheckParts(crafter, { craft: 'smithing' }).reduce((s, p) => s + p.value, 0)
  return {
    baseModifier: Math.max(-2, Math.min(9, attrBonus + craftBonus + lifeBonus)),
    dc: ENCHANT_BASE_DC_BY_TIER[0],
  }
}

/** 推算單個輔料的降 DC 權重（單價越高、越稀有的輔料，降 DC 越多） */
export function auxDcPowerOf(itemName: string, overridePrice?: number): number {
  const p = overridePrice ?? itemDef(itemName)?.price_cc ?? 15
  if (p >= 220) return 4
  if (p >= 110) return 3
  if (p >= 45) return 2
  return 1
}

/** 列出當前可用於階段 ③ 附魔的輔料清單（真實模式扣掉主材與已用輔料；演練模式提供免費試煉輔料） */
export function listEnchantAuxCandidates(
  state: GameState,
  mode: 'real' | 'practice',
  plan?: CraftPlan,
  alreadyUsedAux: readonly AuxItem[] = [],
): EnchantAuxCandidate[] {
  if (mode === 'practice') {
    return PRACTICE_SAMPLE_AUX.map((s) => ({
      name: s.name,
      have: 9,
      priceCc: s.priceCc,
      dcPower: auxDcPowerOf(s.name, s.priceCc),
      elements: [...s.elements],
      desc: s.desc,
      isSample: true,
    }))
  }

  const reserved = new Map<string, number>()
  for (const u of plan?.uses ?? []) {
    reserved.set(u.name, (reserved.get(u.name) ?? 0) + u.qty)
  }
  for (const a of alreadyUsedAux) {
    reserved.set(a.name, (reserved.get(a.name) ?? 0) + a.qty)
  }

  const list: EnchantAuxCandidate[] = []
  for (const it of inventoryHere(state)) {
    const def = itemDef(it.name)
    if (!def || def.category !== 'material') continue
    const left = it.qty - (reserved.get(it.name) ?? 0)
    if (left <= 0) continue
    const priceCc = def.price_cc ?? 10
    list.push({
      name: it.name,
      have: left,
      priceCc,
      dcPower: auxDcPowerOf(it.name, priceCc),
      elements: auxElements([{ name: it.name, qty: 1 }]),
      desc: def.desc,
    })
  }
  // 優先把有元素方向與價值高的輔料排前面
  return list.sort((a, b) => (b.elements.length - a.elements.length) || (b.priceCc - a.priceCc))
}

/** 依據投入輔料計算本次降低多少 DC（0 ~ 8） */
export function computeEnchantDcReduction(selectedAux: readonly AuxItem[]): number {
  const valid = selectedAux.filter((a) => a.qty > 0)
  if (!valid.length) return 0
  let totalPower = 0
  for (const a of valid) {
    const sample = PRACTICE_SAMPLE_AUX.find((s) => s.name === a.name)
    const unitPower = auxDcPowerOf(a.name, sample?.priceCc)
    // 同種輔料第 1 個全額、第 2~3 個邊際遞減但仍有收益
    const qty = Math.min(3, Math.max(1, Math.round(a.qty)))
    totalPower += unitPower + (qty - 1) * Math.max(1, Math.round(unitPower * 0.6))
  }
  return Math.max(1, Math.min(8, Math.round(totalPower)))
}

/** 推斷所選輔料的元素方向（相容真實物品與演練範例輔料） */
function elementsOfSelectedAux(selectedAux: readonly AuxItem[]): string[] {
  const valid = selectedAux.filter((a) => a.qty > 0)
  if (!valid.length) return []
  const set = new Set<string>(auxElements(valid))
  for (const a of valid) {
    const sample = PRACTICE_SAMPLE_AUX.find((s) => s.name === a.name)
    if (sample) {
      for (const el of sample.elements) set.add(el)
    }
  }
  return [...set]
}

/** 估算單件輔料對應的階位（1~6，供「輔料進化」判斷是否與主材同階／更高階） */
function auxTierEstimate(itemName: string): number {
  const sample = PRACTICE_SAMPLE_AUX.find((s) => s.name === itemName)
  const def = itemDef(itemName)
  const forgeMat = def?.forge?.materials?.[0]
  if (forgeMat && gearRules.materials[forgeMat]) return gearRules.materials[forgeMat]!.tier
  const p = sample?.priceCc ?? def?.price_cc ?? 15
  if (p >= 240) return 5
  if (p >= 120) return 4
  if (p >= 60) return 3
  if (p >= 25) return 2
  return 1
}

/** 預覽下一次附魔擲骰的 DC、加值、成功率與炸爐風險（完整套用鍛造專精！） */
export function computeEnchantCheck(
  crafter: Character,
  target: Pick<SmithingWorkpieceTarget, 'material'>,
  perf: Pick<SmithingPerformanceSummary, 'enchantModBonus'>,
  enchantState: Pick<EnchantState, 'enchantLevel' | 'consecutiveFails'> & { explodeShieldLeft?: number },
  selectedAux: readonly AuxItem[],
  plan?: CraftPlan,
): EnchantCheckPreview {
  const nextTier = Math.min(MAX_ENCHANT_LEVEL, enchantState.enchantLevel + 1)
  const matTier = gearRules.materials[target.material]?.tier ?? 1
  const tierExtra = Math.max(0, matTier - 2)
  const baseDc = ENCHANT_BASE_DC_BY_TIER[nextTier - 1]! + tierExtra
  const auxDcReduction = computeEnchantDcReduction(selectedAux)
  const elements = elementsOfSelectedAux(selectedAux)
  const validAux = selectedAux.filter((a) => a.qty > 0)
  const hasSameOrHigherTierAux = validAux.some((a) => auxTierEstimate(a.name) >= matTier)

  const sp = computeSmithingSkillProfile(crafter)
  let perkDcReduction = 0
  const perkDcLabels: string[] = []
  if (sp.auxFlatDcBonus > 0 && elements.length > 0) {
    perkDcReduction += sp.auxFlatDcBonus
    perkDcLabels.push(`輔料引紋 -${sp.auxFlatDcBonus}`)
  }
  if (sp.auxSameTierDcBonus > 0 && hasSameOrHigherTierAux) {
    perkDcReduction += sp.auxSameTierDcBonus
    perkDcLabels.push(`輔料進化 -${sp.auxSameTierDcBonus}`)
  }

  const finalDc = Math.max(5, baseDc - auxDcReduction - perkDcReduction)

  const { baseModifier } = computeSmithingBaseModifier(crafter, plan)
  const forgingBonus = perf.enchantModBonus
  const totalModifier = baseModifier + forgingBonus

  // 準確計算 1d20 成功面數（自然 1 必敗，自然 20 必勝）
  let successFaces = 0
  for (let face = 1; face <= 20; face++) {
    if (face === 20 || (face !== 1 && face + totalModifier >= finalDc)) {
      successFaces++
    }
  }
  const successChancePct = Math.round((successFaces / 20) * 100)

  return {
    nextTier,
    baseDc,
    auxDcReduction,
    perkDcReduction,
    perkDcLabels,
    finalDc,
    baseModifier,
    forgingBonus,
    totalModifier,
    successChancePct,
    elements,
    hasSameOrHigherTierAux,
    highRiskExplode: nextTier >= HIGH_RISK_ENCHANT_TIER,
    lastChanceExplode: nextTier < HIGH_RISK_ENCHANT_TIER && enchantState.consecutiveFails >= MAX_CONSECUTIVE_ENCHANT_FAILS - 1,
    hasExplodeShield: (enchantState.explodeShieldLeft ?? 0) > 0,
  }
}

const MOD_LABELS: Record<string, string> = {
  damage: '武器傷害',
  hit: '攻擊命中',
  crit: '暴擊門檻',
  dr: '護甲減傷',
  evade: '閃避靈巧',
  save: '全豁免',
  ap_regen: '氣力回復',
}

const ALL_ELEMENTS = ['fire', 'cold', 'lightning', 'acid', 'poison', 'radiant', 'necrotic', 'force'] as const

/** 為單次成功附魔疊加 1 條實打實的裝備附魔屬性 */
function applyOneEnchantLayer(
  state: GameState,
  base: string,
  enchants: NonNullable<GearSpec['enchants']>,
  elements: string[],
  tier: number,
  isCrit: boolean,
): string {
  const bdef = gearRules.bases[base]
  const isWeapon = !!bdef?.weapon
  const parts: string[] = []

  const grantMod = (key: keyof Mods, delta: number, cap: number): boolean => {
    const mods = (enchants.mods ??= {})
    const cur = mods[key] ?? 0
    if (cur >= cap) return false
    mods[key] = Math.min(cap, cur + delta)
    parts.push(`${MOD_LABELS[key] ?? key} +${mods[key]! - cur}`)
    return true
  }

  const grantElement = (kind: 'offense' | 'resist', preferred: string[]): boolean => {
    const el = withRng(state, (rng) => (preferred.length ? rng.pick(preferred) : rng.pick([...ALL_ELEMENTS])))
    if (kind === 'offense') {
      const off = (enchants.offense ??= {})
      const cur = off[el] ?? 0
      if (cur >= 0.75) return false
      off[el] = Math.round((cur + 0.25) * 100) / 100
      parts.push(`${damageTypeName(el)}增傷 +25%`)
      return true
    } else {
      const res = (enchants.resist ??= {})
      const cur = res[el] ?? 0
      if (cur <= -0.75) return false
      res[el] = Math.round((cur - 0.25) * 100) / 100
      parts.push(`${damageTypeName(el)}抗性 +25%`)
      return true
    }
  }

  // 有投入元素輔料時優先賦予對應元素附魔；否則輪替賦予核心戰鬥數值（每層上限足以支撐 5 層疊滿！）
  const rollsNeeded = isCrit ? 2 : 1
  for (let r = 0; r < rollsNeeded; r++) {
    let applied = false
    if (elements.length > 0 && r === 0 && (tier % 2 === 1 || isCrit)) {
      applied = grantElement(isWeapon ? 'offense' : 'resist', elements)
    }
    if (!applied) {
      if (isWeapon) {
        const order: { key: keyof Mods; cap: number }[] = [
          { key: 'damage', cap: 5 },
          { key: 'hit', cap: 4 },
          { key: 'crit', cap: 2 },
        ]
        const startIdx = (tier - 1 + r) % order.length
        for (let k = 0; k < order.length; k++) {
          const pick = order[(startIdx + k) % order.length]!
          if (grantMod(pick.key, 1, pick.cap)) {
            applied = true
            break
          }
        }
        if (!applied) grantElement('offense', elements)
      } else {
        const order: { key: keyof Mods; cap: number }[] = [
          { key: 'dr', cap: 4 },
          { key: 'evade', cap: 3 },
          { key: 'save', cap: 3 },
          { key: 'ap_regen', cap: 1 },
        ]
        const startIdx = (tier - 1 + r) % order.length
        for (let k = 0; k < order.length; k++) {
          const pick = order[(startIdx + k) % order.length]!
          if (grantMod(pick.key, 1, pick.cap)) {
            applied = true
            break
          }
        }
        if (!applied) grantElement('resist', elements)
      }
    }
  }

  return parts.length ? parts.join('、') : (isWeapon ? '鋒銳共鳴強化' : '護壁共鳴強化')
}

/** 合併輔料消耗列表 */
function mergeAuxUsage(target: AuxItem[], added: readonly AuxItem[]) {
  for (const a of added) {
    if (a.qty <= 0) continue
    const existing = target.find((x) => x.name === a.name)
    if (existing) existing.qty += a.qty
    else target.push({ name: a.name, qty: a.qty })
  }
}

/**
 * 執行一次階段 ③ 附魔擲骰！
 * 規則：
 * - 選完輔料後投 1d20；
 * - 成功：附魔層數 +1（最多 5 層），連敗歸零，可選擇收手或繼續挑戰更高 DC；
 * - 失敗：
 *   - 第 3、4、5 次附魔失敗 → 武器直接炸毀（exploded = true）！
 *   - 第 1、2 次附魔失敗 → 無法附魔，連敗 +1；若連敗達 3 次 → 武器炸毀！否則可繼續投輔料再試！
 */
export function rollEnchantAttempt(
  state: GameState,
  crafter: Character,
  target: Pick<SmithingWorkpieceTarget, 'base' | 'material'>,
  perf: Pick<SmithingPerformanceSummary, 'enchantModBonus'>,
  enchantState: EnchantState,
  selectedAux: readonly AuxItem[],
  plan?: CraftPlan,
  forcedNatural?: number,
): EnchantRollOutcome {
  if (enchantState.exploded) {
    throw new Error('武器已炸毀，無法繼續附魔')
  }
  if (enchantState.enchantLevel >= MAX_ENCHANT_LEVEL) {
    throw new Error(`已達最高附魔層數（${MAX_ENCHANT_LEVEL} 次）`)
  }

  const auxCopy = selectedAux.filter((a) => a.qty > 0).map((a) => ({ name: a.name, qty: Math.round(a.qty) }))
  const sp = computeSmithingSkillProfile(crafter)
  const preview = computeEnchantCheck(crafter, target, perf, enchantState, auxCopy, plan)

  const natural = forcedNatural !== undefined
    ? Math.max(1, Math.min(20, Math.round(forcedNatural)))
    : withRng(state, (rng) => rng.int(1, 20))
  const total = natural + preview.totalModifier
  const isCrit = natural === 20
  const success = isCrit || (natural !== 1 && total >= preview.finalDc)

  // 專精「精打細算（Lv.150）」：投入輔料時 20% 省下 1 份不消耗！
  let auxSavedName: string | undefined
  const auxToConsume = auxCopy.map((a) => ({ ...a }))
  if (sp.auxSaveChance > 0 && auxToConsume.length > 0 && withRng(state, (rng) => rng.chance(sp.auxSaveChance))) {
    const pick = auxToConsume[0]!
    auxSavedName = pick.name
    pick.qty = Math.max(0, pick.qty - 1)
    enchantState.savedAuxCount = (enchantState.savedAuxCount ?? 0) + 1
  }

  enchantState.totalAttempts++
  mergeAuxUsage(enchantState.usedAux, auxToConsume.filter((a) => a.qty > 0))

  if (success) {
    enchantState.enchantLevel++
    enchantState.consecutiveFails = 0
    // 專精「輔料進化（Lv.200）」：投入同／高階輔料成功時，25% 額外觸發雙倍附魔共鳴！
    const bonusResonance = !isCrit && sp.auxSameTierDoubleChance > 0 && preview.hasSameOrHigherTierAux
      && withRng(state, (rng) => rng.chance(sp.auxSameTierDoubleChance))
    const label = applyOneEnchantLayer(
      state,
      target.base,
      enchantState.enchants,
      preview.elements,
      enchantState.enchantLevel,
      isCrit || bonusResonance,
    )
    const layer: AppliedEnchantLayer = {
      tier: enchantState.enchantLevel,
      label,
      elements: preview.elements,
      natural,
      total,
      dc: preview.finalDc,
      isCrit: isCrit || bonusResonance,
    }
    enchantState.appliedLayers.push(layer)
    const saveTag = auxSavedName ? `（精打細算省下 1 份${auxSavedName}！）` : ''
    const feedback = isCrit
      ? `🌟 自然 20 大成功！第 ${enchantState.enchantLevel} 層附魔雙倍喚醒：【${label}】！${saveTag}`
      : bonusResonance
        ? `⚡ 輔料進化雙倍共鳴！第 ${enchantState.enchantLevel} 層附魔喚醒：【${label}】！${saveTag}`
        : `✨ 第 ${enchantState.enchantLevel} 次附魔成功（${total} ≥ DC ${preview.finalDc}）！獲得【${label}】！${saveTag}`

    const outcome: EnchantRollOutcome = {
      tier: preview.nextTier,
      natural,
      modifier: preview.totalModifier,
      total,
      dc: preview.finalDc,
      success: true,
      isCrit,
      ...(bonusResonance ? { bonusResonance } : {}),
      ...(auxSavedName ? { auxSavedName } : {}),
      exploded: false,
      consecutiveFailsAfter: 0,
      enchantLevelAfter: enchantState.enchantLevel,
      auxUsed: auxToConsume.filter((a) => a.qty > 0),
      layer,
      feedback,
    }
    enchantState.history.push(outcome)
    return outcome
  }

  // 失敗分支：嚴格區分「第 3~5 次失敗直接炸」vs「第 1~2 次失敗累計 3 連敗才炸」
  let wouldExplode = false
  let explodeReason: string | undefined
  if (preview.nextTier >= HIGH_RISK_ENCHANT_TIER) {
    wouldExplode = true
    enchantState.consecutiveFails++
    explodeReason = `挑戰第 ${preview.nextTier} 次高階附魔失敗（擲出 ${natural}，合計 ${total} < DC ${preview.finalDc}），魔力過載反噬，武器當場炸毀！`
  } else {
    enchantState.consecutiveFails++
    if (enchantState.consecutiveFails >= MAX_CONSECUTIVE_ENCHANT_FAILS) {
      wouldExplode = true
      explodeReason = `連續 ${MAX_CONSECUTIVE_ENCHANT_FAILS} 次附魔失敗（末次合計 ${total} < DC ${preview.finalDc}），胚體魔紋崩潰，武器炸了！`
    }
  }

  // 宗師專精「神匠銘刻（Lv.300）」：每局享有 1 次「神匠護爐」炸爐豁免，保住武器與既有附魔！
  let exploded = wouldExplode
  let shieldedFromExplode = false
  if (wouldExplode && (enchantState.explodeShieldLeft ?? 0) > 0) {
    enchantState.explodeShieldLeft--
    enchantState.explodeShieldTriggered = true
    exploded = false
    shieldedFromExplode = true
    if (enchantState.consecutiveFails >= MAX_CONSECUTIVE_ENCHANT_FAILS) {
      enchantState.consecutiveFails = MAX_CONSECUTIVE_ENCHANT_FAILS - 1
    }
  }

  if (exploded) {
    enchantState.exploded = true
    enchantState.explodeReason = explodeReason
  }

  const remainSafe = Math.max(0, MAX_CONSECUTIVE_ENCHANT_FAILS - enchantState.consecutiveFails)
  const saveTag = auxSavedName ? `（精打細算省下 1 份${auxSavedName}）` : ''
  const feedback = exploded
    ? `💥 ${explodeReason}`
    : shieldedFromExplode
      ? `🛡️ 觸發「神匠護爐」免炸保護！原本已觸發炸爐，宗師手藝強行穩住魔紋保住了武器與既有 ${enchantState.enchantLevel} 層附魔！（本局護爐已消耗）${saveTag}`
      : `💨 第 ${preview.nextTier} 次附魔失敗（${total} < DC ${preview.finalDc}），未能附上魔紋。當前連敗 ${enchantState.consecutiveFails}/${MAX_CONSECUTIVE_ENCHANT_FAILS}（再連敗 ${remainSafe} 次將炸爐），可投入輔料再試或直接收劍！${saveTag}`

  const outcome: EnchantRollOutcome = {
    tier: preview.nextTier,
    natural,
    modifier: preview.totalModifier,
    total,
    dc: preview.finalDc,
    success: false,
    isCrit: false,
    exploded,
    ...(shieldedFromExplode ? { shieldedFromExplode } : {}),
    ...(auxSavedName ? { auxSavedName } : {}),
    ...(exploded ? { explodeReason } : {}),
    consecutiveFailsAfter: enchantState.consecutiveFails,
    enchantLevelAfter: enchantState.enchantLevel,
    auxUsed: auxToConsume.filter((a) => a.qty > 0),
    feedback,
  }
  enchantState.history.push(outcome)
  return outcome
}

/** 推算最終裝備的稀有度（材料自然稀有度 + 打鐵評級 + 成功附魔層數） */
export function computeFinalGearRarity(
  material: string,
  perf: Pick<SmithingPerformanceSummary, 'grade' | 'flawCount'>,
  enchantLevel: number,
): string {
  const natural = gearRules.materials[material]?.rarity ?? 'common'
  let shift = 0
  if (perf.grade === 'S' && perf.flawCount === 0) shift += 1
  if (enchantLevel >= 5) shift += 3
  else if (enchantLevel >= 3) shift += 2
  else if (enchantLevel >= 1) shift += 1
  // 若瑕疵嚴重且沒附魔，不升階
  if (perf.grade === 'D' && enchantLevel === 0) shift = 0
  return shiftRarity(natural, shift)
}

/** 組裝最終的 GearSpec（包含打鐵精工錘紋、附魔層數與全套鍛造專精加成！） */
function buildFinalGearSpec(
  state: GameState,
  crafter: Character,
  target: SmithingWorkpieceTarget,
  perf: SmithingPerformanceSummary,
  enchantState: EnchantState,
  tier: number,
  perkTriggers: string[],
): { spec: GearSpec; rarity: string } {
  const natural = gearRules.materials[target.material]?.rarity ?? 'common'
  let rarity = computeFinalGearRarity(target.material, perf, enchantState.enchantLevel)

  // 專精「爐火純青（Lv.250）」：附魔曾擲出自然 20 大成功或達 5 層滿附魔，品質額外躍升！
  const hadNat20 = enchantState.history.some((h) => h.success && h.isCrit)
  if (hasLifePerk(crafter, 'forge_250_masterfire') && (hadNat20 || enchantState.enchantLevel >= MAX_ENCHANT_LEVEL)) {
    const nextR = shiftRarity(rarity, hadNat20 ? 2 : 1)
    if (nextR !== rarity) {
      rarity = nextR
      perkTriggers.push(`爐火純青：品質躍升至【${rarityName(rarity)}】`)
    }
  } else if (hasLifePerk(crafter, 'forge_250_spark') && perf.grade !== 'D') {
    // 專精「千錘靈光（Lv.250）」：成器時 15% 機率再升一階品質
    if (withRng(state, (rng) => rng.chance(0.15))) {
      const nextR = shiftRarity(rarity, 1)
      if (nextR !== rarity) {
        rarity = nextR
        perkTriggers.push(`千錘靈光：觸發靈光一閃，品質躍升至【${rarityName(rarity)}】`)
      }
    }
  }

  // 宗師專精「神匠銘刻（Lv.300）」：6～7 階裝備保底不低於優秀（uncommon）
  if (hasLifePerk(crafter, 'forge_300_soul') && tier >= 6 && rarity === 'common') {
    rarity = 'uncommon'
    perkTriggers.push('神匠銘刻：高階裝備保底「優秀」品質')
  }

  const spec: GearSpec = {
    base: target.base,
    material: target.material,
    ...(rarity !== natural ? { rarity } : {}),
  }

  // 深拷貝附魔資料
  const mergedEnchants: NonNullable<GearSpec['enchants']> = {}
  if (enchantState.enchants.mods && Object.keys(enchantState.enchants.mods).length) {
    mergedEnchants.mods = { ...enchantState.enchants.mods }
  }
  if (enchantState.enchants.offense && Object.keys(enchantState.enchants.offense).length) {
    mergedEnchants.offense = { ...enchantState.enchants.offense }
  }
  if (enchantState.enchants.resist && Object.keys(enchantState.enchants.resist).length) {
    mergedEnchants.resist = { ...enchantState.enchants.resist }
  }

  const bdef = gearRules.bases[target.base]
  const addMod = (k: 'damage' | 'dr', v: number) => {
    mergedEnchants.mods = { ...(mergedEnchants.mods ?? {}) }
    mergedEnchants.mods[k] = (mergedEnchants.mods[k] ?? 0) + v
  }

  // S 級無瑕神胚額外贈送「精工錘紋」（武器傷害 +1，護甲減傷 +1）
  if (perf.grade === 'S' && perf.flawCount === 0) {
    if (bdef?.weapon) addMod('damage', 1)
    else addMod('dr', 1)
  }

  // 專精「鋒刃打磨（Lv.100）」：親手鍛造精良（rare）及以上武器額外傷害 +1
  const isRareUp = rarity === 'rare' || rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic'
  if (hasLifePerk(crafter, 'forge_100_edge') && isRareUp && bdef?.weapon) {
    addMod('damage', 1)
    perkTriggers.push('鋒刃打磨：精良以上武器傷害 +1')
  }

  // 專精「厚甲鍛錘（Lv.100）」：重甲或盾牌達 S 級／附魔 ≥2 層／自然 20 大成功時額外減傷 dr +1
  const isHeavyOrShield = bdef?.armor_class === 'heavy' || bdef?.armor_class === 'shield' || bdef?.armor_class === 'shield_light'
  if (hasLifePerk(crafter, 'forge_100_plate') && isHeavyOrShield && (perf.grade === 'S' || enchantState.enchantLevel >= 2 || hadNat20)) {
    addMod('dr', 1)
    perkTriggers.push('厚甲鍛錘：重甲／盾牌全物理減傷 +1')
  }

  if (
    (mergedEnchants.mods && Object.keys(mergedEnchants.mods).length) ||
    (mergedEnchants.offense && Object.keys(mergedEnchants.offense).length) ||
    (mergedEnchants.resist && Object.keys(mergedEnchants.resist).length)
  ) {
    spec.enchants = mergedEnchants
  }

  // 附魔達 2 層以上或 S 級無瑕時，額外嘗試賦予一件裝備專屬詞條
  if (enchantState.enchantLevel >= 2 || perf.grade === 'S') {
    const slot = gearRules.bases[target.base]?.slot ?? 'body'
    const allEls = [...new Set(enchantState.appliedLayers.flatMap((l) => l.elements))]
    const trig = withRng(state, (rng) => rollCraftTrigger(slot, tier, rarity, allEls, rng))
    if (trig) spec.triggers = [trig]
  }

  return { spec, rarity }
}

/**
 * 結算一場完整打鐵小遊戲（支援正常成器、鐵砧斷刃失敗、附魔炸爐失敗；同時支援真實鍛造與火候演練）
 */
export function settleSmithingSession(
  state: GameState,
  target: SmithingWorkpieceTarget,
  sim: SmithingSimState,
  enchantInput?: EnchantState,
): SmithingFinalResult {
  const crafter = state.party.find((m) => m.id === target.crafterId) ?? pcOf(state)
  const enchantState = enchantInput ?? createEnchantState(crafter)
  const perf = summarizeSmithingPerformance(sim)
  const itemLabel = gearName({ base: target.base, material: target.material })
  const shape = shapeForBase(target.base)
  const venue = checkSmithingVenue(state)
  const perkTriggers: string[] = []
  if (enchantState.explodeShieldTriggered) perkTriggers.push('神匠護爐：擋下 1 次附魔炸爐')
  if ((enchantState.savedAuxCount ?? 0) > 0) perkTriggers.push(`精打細算：附魔省下 ${enchantState.savedAuxCount} 份輔料`)
  const homeWoodXpMult = venue.venue === 'home' && hasLifePerk(crafter, 'forge_100_wood') ? 1.1 : 1.0
  if (homeWoodXpMult > 1) perkTriggers.push('巧木良工：自宅鍛坊熟練度經驗 +10%')

  const outcomeStatus: 'forged' | 'broken' | 'exploded' = sim.broken
    ? 'broken'
    : enchantState.exploded
      ? 'exploded'
      : 'forged'

  // ---------- 模式 A：火候演練（零耗材、不扣錢、只漲少量熟練度） ----------
  if (target.mode === 'practice') {
    const practiceXp = Math.max(
      4,
      Math.round(((outcomeStatus === 'forged' ? 12 : 6) * perf.xpMult + enchantState.enchantLevel * 3) * homeWoodXpMult),
    )
    const lifeRes = gainLifeSkillXp(crafter, 'forging', practiceXp, { actionTier: 1 })
    advanceTime(state, 20 / 60)
    const unlockNote = lifeRes.unlockedMilestones.length
      ? `（解鎖 Lv.${lifeRes.unlockedMilestones.join('/')} 鍛造專精！）`
      : ''

    if (outcomeStatus === 'broken') {
      return {
        mode: 'practice',
        outcomeStatus: 'broken',
        targetName: itemLabel,
        shape,
        performance: perf,
        enchantState,
        summaryText: `演練斷刃！${perf.breakReason ?? '重複死敲或過打導致武器斷裂。'}幸好這是火候演練未損耗材料，鍛造熟練度 +${lifeRes.gainedXp} EXP${unlockNote}。`,
        itemsGained: [],
        craftXpGained: 0,
        lifeXpGained: lifeRes.gainedXp,
        lifeLeveledUp: lifeRes.leveledUp,
        lifeAfterLevel: lifeRes.afterLevel,
        lifeUnlockedMilestones: lifeRes.unlockedMilestones,
        perkTriggers,
      }
    }

    if (outcomeStatus === 'exploded') {
      return {
        mode: 'practice',
        outcomeStatus: 'exploded',
        targetName: itemLabel,
        shape,
        performance: perf,
        enchantState,
        summaryText: `演練炸爐！${enchantState.explodeReason ?? '附魔失控導致武器炸毀。'}幸好只是演練未損耗真實材料與輔料！鍛造熟練度 +${lifeRes.gainedXp} EXP${unlockNote}。`,
        itemsGained: [],
        craftXpGained: 0,
        lifeXpGained: lifeRes.gainedXp,
        lifeLeveledUp: lifeRes.leveledUp,
        lifeAfterLevel: lifeRes.afterLevel,
        lifeUnlockedMilestones: lifeRes.unlockedMilestones,
        perkTriggers,
      }
    }

    const { spec, rarity } = buildFinalGearSpec(
      state,
      crafter,
      target,
      perf,
      enchantState,
      gearRules.materials[target.material]?.tier ?? 1,
      perkTriggers,
    )
    const simulatedRarityName = rarityName(rarity)
    const encDesc = enchantState.enchantLevel > 0
      ? `成功附魔 ${enchantState.enchantLevel} 次（${enchantState.appliedLayers.map((l) => l.label).join('；')}）`
      : '未進行附魔（原胚收劍）'

    return {
      mode: 'practice',
      outcomeStatus: 'forged',
      targetName: itemLabel,
      shape,
      performance: perf,
      enchantState,
      summaryText: `演練完成！${perf.title}（${perf.totalScore} 分），${encDesc}——若投入真材實料，將鍛成【${simulatedRarityName}・${itemLabel}】！鍛造熟練度 +${lifeRes.gainedXp} EXP${unlockNote}。`,
      itemsGained: [],
      craftXpGained: 0,
      lifeXpGained: lifeRes.gainedXp,
      lifeLeveledUp: lifeRes.leveledUp,
      lifeAfterLevel: lifeRes.afterLevel,
      lifeUnlockedMilestones: lifeRes.unlockedMilestones,
      perkTriggers,
      simulatedRarityName,
      finalGearSpec: spec,
    }
  }

  // ---------- 模式 B：真實鍛造（扣主材、扣費用、扣實際用掉的輔料，成功則入背包並寫入戰報） ----------
  // 注意：階段 ③ 附魔輔料由 enchantState.usedAux 精準記錄，所以 craftPlan 這裡傳空 aux 避免重複檢核
  const plan = craftPlan(state, target.base, target.material, [], crafter, target.opts)
  if (plan.blocked) throw new Error(plan.blocked)

  const loc = locationById(state.location)
  const hours = Math.max(
    1,
    Math.round(craftRules.self.hours * plan.count * workshopMult(state, plan.craft) * lifeCraftTimeMult(crafter, plan.craft)),
  )
  const startTime = { ...state.time }
  advanceTime(state, hours)
  const endTime = { ...state.time }

  const degreeForXp: Degree =
    outcomeStatus === 'broken' ? 'fail'
      : outcomeStatus === 'exploded' ? 'fumble'
        : enchantState.enchantLevel >= 3 || perf.grade === 'S' ? 'critical'
          : enchantState.enchantLevel >= 1 || perf.grade === 'A' || perf.grade === 'B' ? 'success'
            : 'partial'

  const lastRoll = enchantState.history[enchantState.history.length - 1]
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: startTime, end: endTime },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・親手打鐵工坊` },
    party: [],
    timeline: [],
    ...(lastRoll
      ? {
          check: {
            action: `附魔鍛造・${itemLabel}（第 ${lastRoll.tier} 層）`,
            attr: craftRules.skills.smithing.attr,
            base_dc: lastRoll.dc,
            dc: lastRoll.dc,
            natural: lastRoll.natural,
            modifier: lastRoll.modifier,
            situational: [{ label: `打鐵表現（${perf.title}）`, value: perf.enchantModBonus }],
            total: lastRoll.total,
            degree: degreeForXp,
            source: 'rules',
          },
        }
      : {}),
    outcome: {
      result: outcomeStatus === 'forged' ? 'success' : 'failure',
      summary: '',
      tags: [
        '打造',
        '打鐵小遊戲',
        outcomeStatus === 'broken' ? '斷刃失敗' : outcomeStatus === 'exploded' ? '附魔炸爐' : perf.title,
      ],
    },
    changes: {},
  }

  // 1. 計算需扣除的費用、主材與本場附魔實際投入的輔料
  const effects: RewardEffect[] = []
  const costMoney = plan.fee + plan.buyCost
  if (costMoney > 0) effects.push({ type: 'money', amount: -costMoney })

  const ownTotal = plan.uses.reduce((s, u) => s + u.qty, 0)
  // 斷刃損失一半主材；炸爐與正常成器都消耗全部主材
  const mainLost = outcomeStatus === 'broken' ? Math.ceil(ownTotal * gearRules.craft.lost_on_fail) : ownTotal
  const take = new Map<string, number>()

  let left = mainLost
  for (const u of plan.uses) {
    if (left <= 0) break
    const q = Math.min(u.qty, left)
    effects.push({ type: 'item', name: u.name, qty: -q })
    take.set(u.name, (take.get(u.name) ?? 0) + q)
    left -= q
  }

  // 實際在附魔階段投入過的輔料（不論成功或炸爐皆消耗）
  for (const a of enchantState.usedAux) {
    if (a.qty <= 0) continue
    effects.push({ type: 'item', name: a.name, qty: -a.qty })
    take.set(a.name, (take.get(a.name) ?? 0) + a.qty)
  }

  for (const [name, q] of take) pullFromHome(state, name, q)
  applyEffects(state, report, effects)

  // 2. 依結果決定是否入包
  let itemsGained: { name: string; qty: number }[] = []
  let finalGearSpec: GearSpec | undefined
  let resultLine = ''

  if (outcomeStatus === 'broken') {
    // 專精「舊鐵回爐（Lv.50）」：斷刃失敗必搶救回收 1 份主材！
    if (hasLifePerk(crafter, 'forge_50_salvage') && plan.uses.length > 0 && mainLost > 0) {
      const salvaged = plan.uses[0]!.name
      applyEffects(state, report, [{ type: 'item', name: salvaged, qty: 1 }])
      itemsGained = [{ name: salvaged, qty: 1 }]
      perkTriggers.push(`舊鐵回爐：斷刃搶救回收 1 份${salvaged}`)
    }
    resultLine = `${costMoney ? `花費 ${formatMoney(costMoney)}，` : ''}打鐵過程中武器斷裂（${perf.breakReason ?? '鍛打過猛'}），損失了 ${mainLost} 份主材${itemsGained.length ? `（舊鐵回爐搶救回 ${itemsGained[0]!.name} ×1）` : ''}。`
  } else if (outcomeStatus === 'exploded') {
    // 專精「舊鐵回爐（Lv.50）」：炸爐報廢必搶救回收 1 份主材！
    if (hasLifePerk(crafter, 'forge_50_salvage') && plan.uses.length > 0 && mainLost > 0) {
      const salvaged = plan.uses[0]!.name
      applyEffects(state, report, [{ type: 'item', name: salvaged, qty: 1 }])
      itemsGained = [{ name: salvaged, qty: 1 }]
      perkTriggers.push(`舊鐵回爐：炸爐搶救回收 1 份${salvaged}`)
    }
    const auxDesc = enchantState.usedAux.length
      ? `與輔料（${enchantState.usedAux.map((a) => `${a.name}×${a.qty}`).join('、')}）`
      : ''
    resultLine = `${costMoney ? `花費 ${formatMoney(costMoney)}，` : ''}${enchantState.explodeReason ?? '附魔失控武器炸毀'}！本次投入的主材${auxDesc}報廢${itemsGained.length ? `（舊鐵回爐搶救回 ${itemsGained[0]!.name} ×1）` : ''}。`
  } else {
    const built = buildFinalGearSpec(state, crafter, target, perf, enchantState, plan.tier, perkTriggers)
    finalGearSpec = built.spec
    const customName = target.wish?.trim() ? target.wish.trim().slice(0, 16) : undefined
    const descParts: string[] = []
    if (target.wish?.trim()) descParts.push(target.wish.trim())
    if (perf.flawCount > 0) descParts.push(`帶 ${perf.flawCount} 處鍛造微瑕`)
    if (enchantState.enchantLevel > 0) descParts.push(`附魔 ${enchantState.enchantLevel} 層`)
    const gearDesc = descParts.length ? descParts.join('・') : undefined

    const registeredKey = registerGear(state, built.spec, customName, gearDesc)
    const gainedEffects: RewardEffect[] = [{ type: 'item', name: registeredKey, qty: 1 }]
    itemsGained = [{ name: registeredKey, qty: 1 }]

    // 專精「精打細算（Lv.150）」：成器達 S 級或附魔 ≥2 層時 25% 機率返還 1 份主材！
    if (
      hasLifePerk(crafter, 'forge_150_frugal') &&
      plan.uses.length > 0 &&
      (perf.grade === 'S' || enchantState.enchantLevel >= 2) &&
      withRng(state, (rng) => rng.chance(0.25))
    ) {
      const refunded = plan.uses[0]!.name
      gainedEffects.push({ type: 'item', name: refunded, qty: 1 })
      itemsGained.push({ name: refunded, qty: 1 })
      perkTriggers.push(`精打細算：省材返還 1 份${refunded}`)
    }

    applyEffects(state, report, gainedEffects)

    const trigs = state.customItems?.[registeredKey]?.gear?.triggers?.map((id) => gearTriggerDef(id)?.name).filter(Boolean)
    const trigTag = trigs?.length ? `（詞條：${trigs.join('、')}）` : ''
    const encSummary = enchantState.enchantLevel > 0
      ? `，成功疊加 ${enchantState.enchantLevel} 層附魔（${enchantState.appliedLayers.map((l) => l.label).join('；')}）`
      : ''
    resultLine = `${costMoney ? `花費 ${formatMoney(costMoney)}，` : ''}鍛成【${registeredKey}】${trigTag}（${rarityName(built.rarity)}品質${encSummary}）。`
  }

  // 3. 經驗與專精結算
  const baseCraftXp = craftXpFor(plan.tier, degreeForXp) * Math.max(1, plan.units)
  const craftXp = Math.max(0, Math.round(baseCraftXp * perf.xpMult))
  let craftLeveledTo: number | undefined
  if (craftXp > 0) {
    craftLeveledTo = gainCraftXp(crafter, plan.craft, craftXp)
    ;(report.changes.craft_xp ??= []).push({
      actor: crafter.id,
      craft: plan.craft,
      amount: craftXp,
      ...(craftLeveledTo ? { level: craftLeveledTo } : {}),
    })
  }

  const baseLifeXp = Math.max(
    14,
    plan.tier * 22 + (outcomeStatus === 'forged' ? 14 + enchantState.enchantLevel * 8 : 6),
  )
  const lifeRes = gainLifeSkillXp(crafter, 'forging', Math.round(baseLifeXp * perf.xpMult * homeWoodXpMult), {
    actionTier: plan.tier,
  })
  const mRes = gainPerkMastery(
    crafter,
    'artisan',
    outcomeStatus === 'forged' ? 22 + enchantState.enchantLevel * 5 : 10,
    report,
    '親手打鐵與附魔',
  )

  const unlockTag = lifeRes.unlockedMilestones.length
    ? `，解鎖 Lv.${lifeRes.unlockedMilestones.join('/')} 新鍛造專精！`
    : ''
  const perkNote = perkTriggers.length ? ` 專精觸發：${perkTriggers.join('；')}。` : ''
  const summaryText = `${crafter.name}在打鐵工坊完成鍛造（${perf.title}・${perf.totalScore} 分）。${resultLine}${perkNote}${craftXp ? ` ${craftName(plan.craft)}經驗 +${craftXp}${craftLeveledTo ? `（升至 Lv.${craftLeveledTo}）` : ''}；` : ''}鍛造熟練度 +${lifeRes.gainedXp} EXP${lifeRes.leveledUp ? `（升至 ${lifeRes.afterLevel}${unlockTag}）` : ''}。${mRes?.summaryText ? ` ${mRes.summaryText}` : ''}`

  report.outcome.summary = summaryText
  const committed = commitReport(state, report)

  return {
    mode: 'real',
    outcomeStatus,
    targetName: itemLabel,
    shape,
    performance: perf,
    enchantState,
    summaryText,
    itemsGained,
    craftXpGained: craftXp,
    craftLeveledTo,
    lifeXpGained: lifeRes.gainedXp,
    lifeLeveledUp: lifeRes.leveledUp,
    lifeAfterLevel: lifeRes.afterLevel,
    lifeUnlockedMilestones: lifeRes.unlockedMilestones,
    perkTriggers,
    finalGearSpec,
    report: committed,
  }
}

/** 列出全部金屬類可打造裝備底材 */
export function listMetalCraftBases(): { id: string; name: string; slot: string; shape: SmithingWorkpieceShape; price: number }[] {
  return Object.entries(gearRules.bases)
    .filter(([, b]) => b.kind === 'metal' && !b.exclusive && !b.restraint)
    .map(([id, b]) => ({
      id,
      name: b.name,
      slot: b.slot,
      shape: shapeForBase(id),
      price: b.price,
    }))
    .sort((a, b) => a.price - b.price)
}

/** 列出全部金屬材料（按階數排序） */
export function listMetalMaterials(): { id: string; name: string; tier: number; level: number; rarity: string }[] {
  return Object.entries(gearRules.materials)
    .filter(([, m]) => m.kind === 'metal')
    .map(([id, m]) => ({
      id,
      name: m.name,
      tier: m.tier,
      level: m.level,
      rarity: m.rarity,
    }))
    .sort((a, b) => a.tier - b.tier)
}

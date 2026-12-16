// 《天國拯救 2》風格沉浸式打鐵小遊戲核心引擎（燒鐵均勻受熱 → 鐵砧有節奏敲打翻面 → 表現對應命運骰子結算）
// 完全與現有鍛造系統並存：保留原有一鍵打造／委託打造，同時讓金屬鍛造可走親手打鐵流程並帶來專屬骰子效果！

import { attrOf, mod } from './character'
import {
  craftPlan,
  craftRarity,
  finishCraft,
  type AuxItem,
  type CraftOptions,
  type CraftPlan,
  type SmithingFinishBonus,
} from './craft'
import { craftName, craftXpFor, gainCraftXp } from './crafting'
import { craftRules, itemDef, locationById, type Degree } from './data'
import type { DiceSkinId } from './diceSkins'
import { gearName, gearRules, rarityName, shiftRarity } from './gear'
import { currentArea, currentCell, effectiveKind } from './grid'
import { furnitureIn, ownHomeOfArea } from './homes'
import {
  gainLifeSkillXp,
  lifeCheckParts,
  lifeCraftTimeMult,
  lifeSkillLevel,
} from './lifeSkills'
import { pcOf } from './party'
import { gainPerkMastery } from './perkMastery'
import { advanceTime, commitReport, newReportId, withRng } from './state'
import { workshopMult } from './rooms'
import type { Character, GameState, Report } from './types'

/** 鐵胚分段數量（沿胚身從根部到尖端共 5 個獨立溫區與鍛打點） */
export const SMITHING_SEGMENTS = 5

/** 溫度區間常數（°C 概念值，方便與黑體輻射光澤精準對應） */
export const TEMP_AMBIENT = 160
export const TEMP_MIN_FORGE = 540
export const TEMP_IDEAL_MIN = 750
export const TEMP_IDEAL_MAX = 960
export const TEMP_OVERHEAT = 1040
export const TEMP_MAX = 1180

/** 推薦敲擊節拍週期（秒）：約 72 BPM，對應天國拯救鐵匠吹口哨般穩健而富有韻律的敲打節奏 */
export const SMITHING_BEAT_SEC = 0.84

export type SmithingWorkpieceShape = 'blade' | 'axe' | 'spear' | 'armor'
export type SmithingSide = 'front' | 'back'
export type SmithingGrade = 'S' | 'A' | 'B' | 'C' | 'D'
export type HammerHitQuality = 'perfect' | 'good' | 'weak' | 'cold'

export interface SmithingVenueCheck {
  ok: boolean
  venue: 'smithy' | 'home' | 'portable' | 'practice'
  label: string
  feeCc: number
  heatBonus: number
}

export interface SmithingWorkpieceTarget {
  /** 'real' 消耗真實材料與現有配方鍛出進背包的裝備；'practice' 學徒演練（不耗材，零門檻體驗） */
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
  /** 5 段各自當前溫度（°C） */
  temps: number[]
  /** 正面 5 段塑形度（0 ~ 100） */
  frontForge: number[]
  /** 反面 5 段塑形度（0 ~ 100） */
  backForge: number[]
  /** 當前朝上的鍛打面 */
  activeSide: SmithingSide
  /** 燒鐵階段鐵胚相對於爐心的平移位置（-2 ~ +2，0 表示中段第 2 段正對爐心） */
  forgeOffset: number
  /** 風箱當前鼓風強度（0 ~ 1） */
  bellowsPower: number
  /** 燒鐵階段歷史達成的最高均勻熾紅度（0 ~ 100） */
  bestHeatScore: number
  /** 過燒懲罰累計（超溫持續時間與次數） */
  overheatPenalty: number
  /** 回爐複熱次數 */
  reheatCount: number
  /** 累計揮錘統計 */
  totalHits: number
  perfectHits: number
  goodHits: number
  weakHits: number
  coldHits: number
  repeatSpotPenalties: number
  /** 連續完美敲擊與最高連擊 */
  combo: number
  maxCombo: number
  /** 累計火花總值（用於最終算平均火花品質） */
  sparkScoreSum: number
  /** 上一次敲擊的區段與面，防原地死敲同一點 */
  lastHitSeg: number | null
  lastHitSide: SmithingSide | null
  consecutiveSameSpot: number
  /** 是否已完成翻面並敲打過雙面 */
  flippedUsed: boolean
}

export interface HammerHitOutcome {
  quality: HammerHitQuality
  segment: number
  side: SmithingSide
  /** 火花等級 0~100（越大代表火花越燦爛、敲得越好） */
  sparkIntensity: number
  /** 建議生成 3D 火花粒子數 */
  sparkCount: number
  /** 該段增加的塑形進度 */
  progressGain: number
  /** 整體總鍛打進度（0~100） */
  overallProgress: number
  /** 是否因原地連續死敲同一點被扣火花 */
  repeatedSpot: boolean
  /** 簡短即時反饋文字 */
  feedback: string
  /** 當前連擊 */
  combo: number
}

export interface SmithingDiceProfile {
  grade: SmithingGrade
  title: string
  tagline: string
  /** 骰子模式：優勢（2d20取高）、標準（1d20）、劣勢（2d20取低） */
  rollMode: 'advantage' | 'normal' | 'disadvantage'
  /** 投出的 d20 顆數 */
  diceCount: 1 | 2
  /** 本次小遊戲賦予 d20 的額外加值／減值 */
  rollBonus: number
  /** 自然大成功門檻（S: 18+、A: 19+、其餘: 20） */
  critThreshold: number
  /** 對應 3D 豪華骰子皮膚 */
  diceSkin: DiceSkinId
  /** 額外鍛造結算效果說明（給玩家清楚預覽） */
  effectLines: string[]
  /** 結算時注入 finishCraft 的專屬加成 */
  finishBonus: SmithingFinishBonus
  /** 鍛造經驗倍率 */
  xpMult: number
}

export interface SmithingPerformanceSummary {
  /** 燒鐵均勻度（0~100） */
  heatScore: number
  /** 節奏與火花評分（0~100） */
  rhythmSparkScore: number
  /** 錘擊均佈與翻面評分（0~100） */
  uniformityScore: number
  /** 綜合評分（0~100） */
  totalScore: number
  grade: SmithingGrade
  profile: SmithingDiceProfile
  stats: {
    totalHits: number
    perfectHits: number
    goodHits: number
    weakHits: number
    coldHits: number
    maxCombo: number
    avgSpark: number
    overallProgress: number
    reheatCount: number
    overheatPenalty: number
  }
}

export interface SmithingDiceRollOutcome {
  /** 實際擲出的自然點數列表（優勢／劣勢有 2 顆） */
  naturals: number[]
  /** 生效的自然點數（優勢取大、劣勢取小） */
  chosenNatural: number
  /** 被捨棄的另一顆自然點數（若為 2 顆） */
  discardedNatural?: number
  /** 基礎工藝／屬性／生活技藝檢定加值 */
  baseModifier: number
  /** 來自打鐵小遊戲表現的骰子加值 */
  minigameBonus: number
  /** 總加值 */
  totalModifier: number
  /** 最終合計點數 */
  total: number
  /** 目標 DC */
  dc: number
  /** 最終成功程度 */
  degree: Degree
  /** 是否因小遊戲放寬的大成功門檻觸發大成功 */
  expandedCritTriggered: boolean
}

export interface SmithingFinalResult {
  mode: 'real' | 'practice'
  targetName: string
  shape: SmithingWorkpieceShape
  performance: SmithingPerformanceSummary
  dice: SmithingDiceRollOutcome
  summaryText: string
  itemsGained: { name: string; qty: number }[]
  craftXpGained: number
  craftLeveledTo?: number
  lifeXpGained: number
  lifeLeveledUp?: boolean
  lifeAfterLevel?: number
  /** 試打演練模式的模擬成品稀有度名稱 */
  simulatedRarityName?: string
  report?: Report
}

/** 檢核當前所在場所的打鐵爐條件（鐵匠鋪最佳，自家鍛造爐次之，其餘仍可用隨身爐具或試打體驗） */
export function checkSmithingVenue(state: GameState): SmithingVenueCheck {
  const area = currentArea(state)
  const cell = currentCell(state)
  const kind = effectiveKind(area, cell)
  const areaText = `${area.key} ${area.name} ${state.area ?? ''}`.toLowerCase()

  if (kind === 'smithy' || areaText.includes('smithy') || areaText.includes('_f_in') || area.name.includes('鐵匠')) {
    return {
      ok: true,
      venue: 'smithy',
      label: '鐵匠鋪熾熱鍛造爐',
      feeCc: 0,
      heatBonus: 1.15,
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
        heatBonus: 1.1,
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
  return {
    shape: shapeForBase(baseId),
    temps: Array.from({ length: SMITHING_SEGMENTS }, () => TEMP_AMBIENT),
    frontForge: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    backForge: Array.from({ length: SMITHING_SEGMENTS }, () => 0),
    activeSide: 'front',
    forgeOffset: 0,
    bellowsPower: 0,
    bestHeatScore: 0,
    overheatPenalty: 0,
    reheatCount: 0,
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
    lastHitSide: null,
    consecutiveSameSpot: 0,
    flippedUsed: false,
  }
}

/** 單段溫度狀態分類 */
export function tempBandOf(temp: number): 'cold' | 'warm' | 'ideal' | 'hot' | 'overheat' {
  if (temp < TEMP_MIN_FORGE) return 'cold'
  if (temp < TEMP_IDEAL_MIN) return 'warm'
  if (temp <= TEMP_IDEAL_MAX) return 'ideal'
  if (temp <= TEMP_OVERHEAT) return 'hot'
  return 'overheat'
}

/** 計算當前 5 段鐵胚的「均勻熾紅度」（0 ~ 100） */
export function evaluateHeatUniformity(temps: readonly number[]): {
  score: number
  idealCount: number
  overheatedCount: number
  coldCount: number
  avgTemp: number
  spread: number
  readyToHammer: boolean
} {
  let sum = 0
  let minT = Infinity
  let maxT = -Infinity
  let idealCount = 0
  let overheatedCount = 0
  let coldCount = 0
  let segQualitySum = 0

  for (const t of temps) {
    sum += t
    if (t < minT) minT = t
    if (t > maxT) maxT = t
    const band = tempBandOf(t)
    if (band === 'ideal') {
      idealCount++
      // 理想區間內越接近中心 855°C 越高分（90~100）
      const dist = Math.abs(t - 855) / 105
      segQualitySum += 100 - dist * 10
    } else if (band === 'warm') {
      const ratio = (t - TEMP_MIN_FORGE) / (TEMP_IDEAL_MIN - TEMP_MIN_FORGE)
      segQualitySum += 38 + ratio * 46
    } else if (band === 'hot') {
      // 略偏高但還未徹底過燒
      const over = (t - TEMP_IDEAL_MAX) / (TEMP_OVERHEAT - TEMP_IDEAL_MAX)
      segQualitySum += 86 - over * 26
    } else if (band === 'overheat') {
      overheatedCount++
      const over = Math.min(1, (t - TEMP_OVERHEAT) / (TEMP_MAX - TEMP_OVERHEAT))
      segQualitySum += Math.max(15, 52 - over * 37)
    } else {
      coldCount++
      segQualitySum += Math.max(0, ((t - TEMP_AMBIENT) / (TEMP_MIN_FORGE - TEMP_AMBIENT)) * 32)
    }
  }

  const avgTemp = sum / temps.length
  const spread = maxT - minT
  // 均勻度懲罰：各段溫差超過 145°C 開始扣分（5 段都進入理想帶時能爽快拿到 90%+）
  const spreadPenalty = Math.max(0, (spread - 145) * 0.14)
  const rawScore = segQualitySum / temps.length - spreadPenalty
  const score = Math.max(0, Math.min(100, Math.round(rawScore)))
  const readyToHammer = avgTemp >= 640 && coldCount === 0

  return {
    score,
    idealCount,
    overheatedCount,
    coldCount,
    avgTemp: Math.round(avgTemp),
    spread: Math.round(spread),
    readyToHammer,
  }
}

/** 脈衝拉動一次風箱（點按或持續按壓均可順暢鼓風） */
export function pumpBellows(sim: SmithingSimState, boost = 0.62) {
  sim.bellowsPower = Math.min(1, Math.max(sim.bellowsPower, 0.25) + boost)
}

/** 燒鐵階段每幀熱力學推進（dt 單位秒） */
export function tickHeatingStep(sim: SmithingSimState, dtSec: number, venueHeatBonus = 1.0) {
  const dt = Math.min(0.1, Math.max(0, dtSec))
  if (dt <= 0) return

  // 爐心對應鐵胚的索引中心（forgeOffset ∈ [-2, 2]：負值往左移讓右段進火，正值往右移讓左段進火）
  const hotCenterIdx = 2 - sim.forgeOffset
  const bellowsMult = (1 + sim.bellowsPower * 1.95) * venueHeatBonus

  const nextTemps = [...sim.temps]
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    const dist = Math.abs(i - hotCenterIdx)
    // 爐心高斯熱源分佈：正對爐心與相鄰段快速升溫，邊緣段溫和受熱，迫使玩家像 KCD2 一樣抽拉燒勻
    const heatWeight = Math.exp(-(dist * dist) / 1.85)
    const heatRate = 108 * heatWeight * bellowsMult
    // 爐膛餘溫中低溫散熱緩慢；高於 930°C 後熱輻射急劇增強，自然形成「均勻金黃平衡台」，持續狂吹風才會衝破 1040°C 過燒！
    const highRad = Math.max(0, sim.temps[i]! - 930) * 0.34
    const coolRate = Math.max(0, (sim.temps[i]! - TEMP_AMBIENT) * (0.025 + (1 - heatWeight) * 0.024)) + highRad
    nextTemps[i] = sim.temps[i]! + (heatRate - coolRate) * dt
  }

  // 相鄰區段金屬熱傳導（讓溫度過渡自然柔和，不生硬斷層）
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    let conduct = 0
    if (i > 0) conduct += (nextTemps[i - 1]! - nextTemps[i]!) * 0.82 * dt
    if (i < SMITHING_SEGMENTS - 1) conduct += (nextTemps[i + 1]! - nextTemps[i]!) * 0.82 * dt
    nextTemps[i] = Math.max(TEMP_AMBIENT, Math.min(TEMP_MAX, nextTemps[i]! + conduct))
  }

  sim.temps = nextTemps
  // 風箱力量緩慢回落
  sim.bellowsPower = Math.max(0, sim.bellowsPower - dt * 0.68)

  // 記錄過燒懲罰與歷史最高均勻熾紅度
  let overCnt = 0
  for (const t of sim.temps) {
    if (t > TEMP_OVERHEAT) overCnt++
  }
  if (overCnt > 0) {
    sim.overheatPenalty = Math.min(35, sim.overheatPenalty + overCnt * dt * 4.2)
  }

  const heatEval = evaluateHeatUniformity(sim.temps)
  if (heatEval.score > sim.bestHeatScore) {
    sim.bestHeatScore = heatEval.score
  }
}

/** 鐵砧打鐵階段每幀自然冷卻（約 28~34 秒從熾紅金黃降至冷鐵，從容打完正反兩面，拖太久才需回爐複熱） */
export function tickAnvilCooling(sim: SmithingSimState, dtSec: number) {
  const dt = Math.min(0.1, Math.max(0, dtSec))
  if (dt <= 0) return
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    const t = sim.temps[i]!
    const delta = Math.max(0, t - TEMP_AMBIENT)
    const rate = 5.5 + delta * 0.008
    sim.temps[i] = Math.max(TEMP_AMBIENT, t - rate * dt)
  }
}

/** 計算整根鐵胚（正反兩面共 10 個面段）的總鍛打完成度（0 ~ 100） */
export function overallForgeProgress(sim: SmithingSimState): number {
  let sum = 0
  for (let i = 0; i < SMITHING_SEGMENTS; i++) {
    sum += sim.frontForge[i]! + sim.backForge[i]!
  }
  return Math.min(100, Math.round(sum / (SMITHING_SEGMENTS * 2)))
}

/** 單面鍛打平均進度（0 ~ 100） */
export function sideForgeProgress(sim: SmithingSimState, side: SmithingSide): number {
  const arr = side === 'front' ? sim.frontForge : sim.backForge
  const sum = arr.reduce((a, b) => a + b, 0)
  return Math.min(100, Math.round(sum / SMITHING_SEGMENTS))
}

/** 翻面（正面 ↔ 反面） */
export function flipWorkpiece(sim: SmithingSimState): SmithingSide {
  sim.activeSide = sim.activeSide === 'front' ? 'back' : 'front'
  sim.flippedUsed = true
  // 翻面後重置原地連敲計數
  sim.consecutiveSameSpot = 0
  return sim.activeSide
}

/**
 * 在鐵砧上落下一錘！
 * @param sim 打鐵模擬狀態
 * @param segment 目標區段 0..4
 * @param beatAccuracy 節拍契合度 0..1（1 = 精準踩在黃金節拍上，0 = 完全踩歪）
 */
export function strikeAnvil(
  sim: SmithingSimState,
  segment: number,
  beatAccuracy: number,
): HammerHitOutcome {
  const seg = Math.max(0, Math.min(SMITHING_SEGMENTS - 1, Math.round(segment)))
  const acc = Math.max(0, Math.min(1, beatAccuracy))
  const temp = sim.temps[seg]!
  const sideArr = sim.activeSide === 'front' ? sim.frontForge : sim.backForge

  sim.totalHits++

  // 檢查是否原地連敲同一個點（KCD2 特色：鼓勵沿刃身移動落點，不死砸同一格）
  const sameSpot = sim.lastHitSeg === seg && sim.lastHitSide === sim.activeSide
  if (sameSpot) {
    sim.consecutiveSameSpot++
  } else {
    sim.consecutiveSameSpot = 1
  }
  sim.lastHitSeg = seg
  sim.lastHitSide = sim.activeSide

  // 只要該段還沒滿，允許連續輕修補最多 2 錘；連敲第 3 錘以上開始視為死敲同一點扣火花！
  const repeatedSpot = sim.consecutiveSameSpot >= 3 && sideArr[seg]! < 100
  if (repeatedSpot) sim.repeatSpotPenalties++

  const band = tempBandOf(temp)

  // 情況 1：鐵太涼（< 540°C），硬敲無效且幾乎沒火花
  if (band === 'cold') {
    sim.coldHits++
    sim.combo = 0
    const sparkIntensity = Math.round(6 + acc * 8)
    sim.sparkScoreSum += sparkIntensity
    const gain = 4
    sideArr[seg] = Math.min(100, sideArr[seg]! + gain)
    return {
      quality: 'cold',
      segment: seg,
      side: sim.activeSide,
      sparkIntensity,
      sparkCount: 4,
      progressGain: gain,
      overallProgress: overallForgeProgress(sim),
      repeatedSpot,
      feedback: '鐵胚太涼了！快點「回爐複熱」再敲！',
      combo: 0,
    }
  }

  // 溫度係數：理想熾紅 1.0，微熱 0.72，過熱略微脆化 0.85
  const tempFactor =
    band === 'ideal' ? 1.0
      : band === 'hot' ? 0.94
        : band === 'overheat' ? 0.82
          : 0.72

  const repeatMult = repeatedSpot ? 0.56 : 1.0
  // 綜合擊打表現分 0..1
  const hitScore = Math.max(0, Math.min(1, (acc * 0.72 + tempFactor * 0.28) * repeatMult))

  let quality: HammerHitQuality
  let sparkIntensity: number
  let sparkCount: number
  let gain: number
  let feedback: string

  if (hitScore >= 0.76 && !repeatedSpot && (band === 'ideal' || band === 'hot')) {
    quality = 'perfect'
    sim.perfectHits++
    sim.combo++
    if (sim.combo > sim.maxCombo) sim.maxCombo = sim.combo
    sparkIntensity = Math.round(82 + hitScore * 18)
    sparkCount = 46 + Math.min(20, sim.combo * 3)
    gain = 38
    feedback = sim.combo >= 3
      ? `⚡ 完美重錘 ×${sim.combo} 連擊！金星四濺！`
      : '⚡ 完美重錘！熾亮火花四射！'
  } else if (hitScore >= 0.48) {
    quality = 'good'
    sim.goodHits++
    // 紮實一錘不中斷連擊但也不額外漲連擊（節奏稍微差半拍時友善容錯）
    sparkIntensity = Math.round(48 + hitScore * 30)
    sparkCount = 22
    gain = 26
    feedback = repeatedSpot
      ? '🔥 別老敲同一個點，沿著鐵胚挪一格火花更大！'
      : band === 'warm'
        ? '🔥 紮實一錘，不過這段快變暗了！'
        : '🔥 節奏不錯！再貼近金圈中心能打出更大火花！'
  } else {
    quality = 'weak'
    sim.weakHits++
    sim.combo = 0
    sparkIntensity = Math.round(14 + hitScore * 28)
    sparkCount = 7
    gain = 13
    feedback = repeatedSpot
      ? '💨 同一處敲太多次啦！快換相鄰區段或翻面！'
      : '💨 節拍偏了！對準收縮金環再揮錘！'
  }

  // 如果敲在已經 100% 塑形滿的區段上，提示換區段／翻面
  const alreadyDone = sideArr[seg]! >= 100
  if (alreadyDone) {
    gain = 0
    sparkIntensity = Math.max(12, Math.round(sparkIntensity * 0.45))
    sparkCount = Math.max(5, Math.round(sparkCount * 0.35))
    feedback = sideForgeProgress(sim, sim.activeSide) >= 100
      ? '🔄 這一面已鍛打成形！按 F 或點「翻面」鍛打另一面！'
      : '👉 這一段已打好了，移到還沒打滿的區段吧！'
  } else {
    sideArr[seg] = Math.min(100, sideArr[seg]! + gain)
  }

  // 每次敲擊本身因鐵砧傳熱會略微帶走一絲溫度
  sim.temps[seg] = Math.max(TEMP_AMBIENT, sim.temps[seg]! - 9)
  sim.sparkScoreSum += sparkIntensity

  return {
    quality,
    segment: seg,
    side: sim.activeSide,
    sparkIntensity,
    sparkCount,
    progressGain: gain,
    overallProgress: overallForgeProgress(sim),
    repeatedSpot,
    feedback,
    combo: sim.combo,
  }
}

/** 取得 5 檔打鐵評級各自對應的「命運骰子專屬效果」 */
export function smithingDiceProfileFor(grade: SmithingGrade): SmithingDiceProfile {
  switch (grade) {
    case 'S':
      return {
        grade: 'S',
        title: 'S 級・爐火純青',
        tagline: '熾熱勻透、節奏如歌，千錘百鍊竟無一絲雜音！',
        rollMode: 'advantage',
        diceCount: 2,
        rollBonus: 5,
        critThreshold: 18,
        diceSkin: 'ach_molten_amber',
        effectLines: [
          '🎲 雙骰優勢（擲 2 顆熔焰 d20 取高值）',
          '🔥 匠心加值 +5・大成功門檻放寬至 18+',
          '⚔️ 成品必附「精工錘紋」（武器傷害 +1／護甲減傷 +1）',
          '✨ 成功以上品質再升 1 階，大成功額外 35% 省材返還！',
        ],
        finishBonus: {
          rarityShift: 1,
          masterworkMod: true,
          extraEnchantPoints: 1,
          refundChance: 0.35,
          note: '爐火純青手作令品質躍升，刻下「精工錘紋」',
        },
        xpMult: 1.5,
      }
    case 'A':
      return {
        grade: 'A',
        title: 'A 級・火花四濺',
        tagline: '火候到位、落錘清脆，鐵砧上綻開連片金星！',
        rollMode: 'advantage',
        diceCount: 2,
        rollBonus: 3,
        critThreshold: 19,
        diceSkin: 'ach_rosegold_enamel',
        effectLines: [
          '🎲 雙骰優勢（擲 2 顆玫瑰金 d20 取高值）',
          '🔥 匠心加值 +3・大成功門檻放寬至 19+',
          '✨ 成品附魔點數 +1，大成功額外 20% 省材返還',
          '📈 鍛造經驗額外 +30%',
        ],
        finishBonus: {
          extraEnchantPoints: 1,
          refundChance: 0.2,
          note: '火候上佳、錘工紮實，附魔共鳴更強',
        },
        xpMult: 1.3,
      }
    case 'B':
      return {
        grade: 'B',
        title: 'B 級・紮實成形',
        tagline: '中規中矩的熟練工手藝，坯料穩穩落成。',
        rollMode: 'normal',
        diceCount: 1,
        rollBonus: 1,
        critThreshold: 20,
        diceSkin: 'art_drake',
        effectLines: [
          '🎲 標準單骰（1 顆龍焰 d20）',
          '🔨 穩健加值 +1（標準 DC 結算）',
          '📈 鍛造經驗 +10%',
        ],
        finishBonus: {
          note: '親手鍛打紮實成型',
        },
        xpMult: 1.1,
      }
    case 'C':
      return {
        grade: 'C',
        title: 'C 級・火候略欠',
        tagline: '燒得不夠均勻或節拍散亂，鐵骨留下些許暗紋。',
        rollMode: 'normal',
        diceCount: 1,
        rollBonus: -2,
        critThreshold: 20,
        diceSkin: 'classic_wood',
        effectLines: [
          '🎲 單骰檢定並承受 −2 火候減值',
          '⚠️ 較易出瑕疵或鍛造失敗，全看骰運翻盤！',
        ],
        finishBonus: {
          note: '火候略欠，靠臨場骰運勉強收尾',
        },
        xpMult: 0.9,
      }
    case 'D':
      return {
        grade: 'D',
        title: 'D 級・過燒冷錘',
        tagline: '鐵胚不是燒焦就是涼透硬砸，結構危機四伏！',
        rollMode: 'disadvantage',
        diceCount: 2,
        rollBonus: -3,
        critThreshold: 20,
        diceSkin: 'classic_obsidian',
        effectLines: [
          '💀 雙骰劣勢（擲 2 顆黑曜石 d20 取低值）',
          '⚠️ 額外 −3 結構損傷減值，極易報廢材料！',
          '🍀 唯有雙骰同爆高點方能絕境成器',
        ],
        finishBonus: {
          note: '歷經險情奇蹟成器',
        },
        xpMult: 0.7,
      }
  }
}

/** 綜合評估整局打鐵表現（燒鐵均勻度 35% + 節奏火花 40% + 雙面均佈 25%） */
export function summarizeSmithingPerformance(sim: SmithingSimState): SmithingPerformanceSummary {
  // 1. 燒鐵均勻度（取歷史最高均勻熾紅度，扣掉過燒懲罰與過度頻繁回爐）
  const reheatPenalty = Math.max(0, sim.reheatCount - 1) * 5
  const heatScore = Math.max(0, Math.min(100, Math.round(sim.bestHeatScore - sim.overheatPenalty - reheatPenalty)))

  // 2. 節奏與火花評分
  const avgSpark = sim.totalHits > 0 ? Math.round(sim.sparkScoreSum / sim.totalHits) : 0
  const perfectRatio = sim.totalHits > 0 ? sim.perfectHits / sim.totalHits : 0
  const comboBonus = Math.min(18, sim.maxCombo * 3)
  const coldPenalty = sim.coldHits * 11
  const rhythmSparkScore = sim.totalHits === 0
    ? 0
    : Math.max(0, Math.min(100, Math.round(avgSpark * 0.72 + perfectRatio * 22 + comboBonus - coldPenalty)))

  // 3. 錘擊均佈與雙面翻面評分
  const overallProgress = overallForgeProgress(sim)
  const frontAvg = sideForgeProgress(sim, 'front')
  const backAvg = sideForgeProgress(sim, 'back')
  const sideBalancePenalty = Math.abs(frontAvg - backAvg) * 0.35
  const repeatPenalty = sim.repeatSpotPenalties * 6
  const uniformityScore = Math.max(
    0,
    Math.min(100, Math.round(overallProgress - sideBalancePenalty - repeatPenalty + (sim.flippedUsed && backAvg >= 60 ? 6 : 0))),
  )

  const totalScore = Math.max(
    0,
    Math.min(100, Math.round(heatScore * 0.35 + rhythmSparkScore * 0.4 + uniformityScore * 0.25)),
  )

  const grade: SmithingGrade =
    totalScore >= 86 ? 'S'
      : totalScore >= 70 ? 'A'
        : totalScore >= 52 ? 'B'
          : totalScore >= 34 ? 'C'
            : 'D'

  return {
    heatScore,
    rhythmSparkScore,
    uniformityScore,
    totalScore,
    grade,
    profile: smithingDiceProfileFor(grade),
    stats: {
      totalHits: sim.totalHits,
      perfectHits: sim.perfectHits,
      goodHits: sim.goodHits,
      weakHits: sim.weakHits,
      coldHits: sim.coldHits,
      maxCombo: sim.maxCombo,
      avgSpark,
      overallProgress,
      reheatCount: sim.reheatCount,
      overheatPenalty: Math.round(sim.overheatPenalty),
    },
  }
}

/** 依照小遊戲評級專屬骰子規則擲出 1 或 2 顆 d20，並計算成功程度 */
export function rollSmithingOutcomeDice(
  state: GameState,
  profile: SmithingDiceProfile,
  baseModifier: number,
  dc: number,
): SmithingDiceRollOutcome {
  const naturals = withRng(state, (rng) =>
    profile.diceCount === 2 ? [rng.int(1, 20), rng.int(1, 20)] : [rng.int(1, 20)],
  )

  let chosenNatural = naturals[0]!
  let discardedNatural: number | undefined
  if (naturals.length === 2) {
    if (profile.rollMode === 'advantage') {
      chosenNatural = Math.max(naturals[0]!, naturals[1]!)
      discardedNatural = Math.min(naturals[0]!, naturals[1]!)
    } else {
      chosenNatural = Math.min(naturals[0]!, naturals[1]!)
      discardedNatural = Math.max(naturals[0]!, naturals[1]!)
    }
  }

  const totalModifier = baseModifier + profile.rollBonus
  const total = chosenNatural + totalModifier

  let degree: Degree
  let expandedCritTriggered = false
  if (chosenNatural === 1) {
    degree = 'fumble'
  } else if (chosenNatural >= profile.critThreshold) {
    degree = 'critical'
    expandedCritTriggered = chosenNatural < 20
  } else if (total >= dc + 5) {
    degree = 'critical'
  } else if (total >= dc) {
    degree = 'success'
  } else if (total >= dc - 3) {
    degree = 'partial'
  } else if (total <= dc - 8) {
    degree = 'fumble'
  } else {
    degree = 'fail'
  }

  return {
    naturals,
    chosenNatural,
    ...(discardedNatural !== undefined ? { discardedNatural } : {}),
    baseModifier,
    minigameBonus: profile.rollBonus,
    totalModifier,
    total,
    dc,
    degree,
    expandedCritTriggered,
  }
}

/** 計算角色進行金屬親手打鐵的基礎檢定加值（與現有 craft.ts 規則 100% 對齊） */
export function computeSmithingBaseModifier(crafter: Character, plan?: CraftPlan): { baseModifier: number; dc: number } {
  const skill = craftRules.skills.smithing
  const attrBonus = Math.trunc(mod(attrOf(crafter, skill.attr)) / craftRules.attr_div)
  const craftLevel = plan ? plan.level : Math.max(1, Math.floor(lifeSkillLevel(crafter, 'forging') / 50) + 1)
  const craftBonus = craftLevel * craftRules.level_bonus
  const lifeBonus = lifeCheckParts(crafter, { craft: 'smithing' }).reduce((s, p) => s + p.value, 0)
  return {
    baseModifier: attrBonus + craftBonus + lifeBonus,
    dc: plan ? plan.dc : 13,
  }
}

/**
 * 結算一場完整打鐵小遊戲（支援「真實鍛造」寫入背包與日誌，以及「火候演練」零耗材試打）
 */
export function settleSmithingSession(
  state: GameState,
  target: SmithingWorkpieceTarget,
  sim: SmithingSimState,
  preRolledDice?: SmithingDiceRollOutcome,
): SmithingFinalResult {
  const crafter = state.party.find((m) => m.id === target.crafterId) ?? pcOf(state)
  const perf = summarizeSmithingPerformance(sim)
  const itemLabel = gearName({ base: target.base, material: target.material })
  const shape = shapeForBase(target.base)

  // --- 模式 A：零門檻火候演練（不耗材、不扣錢，讓玩家隨時爽快練習並預覽成品品質） ---
  if (target.mode === 'practice') {
    const { baseModifier, dc } = computeSmithingBaseModifier(crafter)
    const dice = preRolledDice ?? rollSmithingOutcomeDice(state, perf.profile, baseModifier, dc)
    const baseRarity = craftRarity(target.material, dice.degree, false)
    const finalRarity = baseRarity
      ? shiftRarity(baseRarity, perf.profile.finishBonus.rarityShift ?? 0)
      : undefined
    const simulatedRarityName = finalRarity ? rarityName(finalRarity) : undefined

    // 演練給予少量鍛造熟練度獎勵，並推進 25 分鐘
    const practiceXp = Math.max(4, Math.round(10 * perf.profile.xpMult))
    const lifeRes = gainLifeSkillXp(crafter, 'forging', practiceXp, { actionTier: 1 })
    advanceTime(state, 25 / 60)

    const summaryText = finalRarity
      ? `火候演練結束！${perf.profile.title}（${perf.totalScore} 分），d20 擲出 ${dice.chosenNatural}${dice.totalModifier >= 0 ? `+${dice.totalModifier}` : dice.totalModifier} = ${dice.total}（DC ${dice.dc}）——若投入真材實料，將鍛成【${simulatedRarityName}・${itemLabel}】！鍛造熟練度 +${lifeRes.gainedXp} EXP。`
      : `火候演練結束（${perf.profile.title}・${perf.totalScore} 分），d20 合計 ${dice.total} 未達 DC ${dice.dc}，實戰時此批胚料將會報廢——幸好只是演練！鍛造熟練度 +${lifeRes.gainedXp} EXP。`

    return {
      mode: 'practice',
      targetName: itemLabel,
      shape,
      performance: perf,
      dice,
      summaryText,
      itemsGained: [],
      craftXpGained: 0,
      lifeXpGained: lifeRes.gainedXp,
      lifeLeveledUp: lifeRes.leveledUp,
      lifeAfterLevel: lifeRes.afterLevel,
      simulatedRarityName,
    }
  }

  // --- 模式 B：真實親手鍛造（複用現有 craftPlan + finishCraft，疊加打鐵小遊戲骰子專屬效果！） ---
  const plan = craftPlan(state, target.base, target.material, target.aux, crafter, target.opts)
  if (plan.blocked) throw new Error(plan.blocked)

  const { baseModifier, dc } = computeSmithingBaseModifier(crafter, plan)
  const dice = preRolledDice ?? rollSmithingOutcomeDice(state, perf.profile, baseModifier, dc)

  const loc = locationById(state.location)
  const hours = Math.max(
    1,
    Math.round(craftRules.self.hours * plan.count * workshopMult(state, plan.craft) * lifeCraftTimeMult(crafter, plan.craft)),
  )
  const startTime = { ...state.time }
  advanceTime(state, hours)
  const endTime = { ...state.time }

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: startTime, end: endTime },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・親手打鐵工坊` },
    party: [],
    timeline: [],
    check: {
      action: `親手打鐵・${itemLabel}`,
      attr: craftRules.skills.smithing.attr,
      base_dc: dc,
      dc,
      natural: dice.chosenNatural,
      modifier: dice.totalModifier,
      situational: [
        { label: `打鐵表現（${perf.profile.title}・${perf.totalScore} 分）`, value: dice.minigameBonus },
      ],
      total: dice.total,
      degree: dice.degree,
      source: 'rules',
    },
    outcome: {
      result: dice.degree === 'fail' || dice.degree === 'fumble' ? 'failure' : 'success',
      summary: '',
      tags: ['打造', '打鐵小遊戲', perf.profile.title],
    },
    changes: {},
  }

  const customWishGear = target.wish?.trim()
    ? {
        type: 'gear' as const,
        spec: { base: target.base, material: target.material },
        name: target.wish.trim().length <= 16 ? target.wish.trim() : undefined,
        desc: target.wish.trim(),
      }
    : undefined

  // 僅在成功／大成功時注入高品質躍升與精工錘紋，確保不違背失敗邏輯
  const effectiveBonus: SmithingFinishBonus | undefined =
    dice.degree === 'critical' || dice.degree === 'success'
      ? perf.profile.finishBonus
      : perf.profile.finishBonus.note
        ? { note: perf.profile.finishBonus.note }
        : undefined

  const craftText = finishCraft(
    state,
    report,
    plan,
    dice.degree,
    customWishGear,
    undefined,
    crafter,
    effectiveBonus,
  )

  // 工藝經驗（乘上小遊戲表現倍率）
  const baseCraftXp = craftXpFor(plan.tier, dice.degree) * Math.max(1, plan.units)
  const craftXp = Math.max(0, Math.round(baseCraftXp * perf.profile.xpMult))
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

  // 生活技藝「鍛造」熟練度經驗
  const baseLifeXp = Math.max(16, plan.tier * 24 + (dice.degree === 'critical' ? 24 : dice.degree === 'success' ? 12 : 4))
  const lifeRes = gainLifeSkillXp(crafter, 'forging', Math.round(baseLifeXp * perf.profile.xpMult), {
    actionTier: plan.tier,
  })
  const mRes = gainPerkMastery(crafter, 'artisan', dice.degree === 'critical' ? 35 : 22, report, '親手打鐵鍛造')

  const diceDesc =
    dice.naturals.length === 2
      ? `${perf.profile.rollMode === 'advantage' ? '優勢' : '劣勢'}雙骰 [${dice.naturals.join(', ')}] 取 ${dice.chosenNatural}`
      : `擲出 ${dice.chosenNatural}`
  const summaryText = `${crafter.name}在爐火與鐵砧間完成親手打鐵（${perf.profile.title}・${perf.totalScore} 分，${diceDesc}，合計 ${dice.total} / DC ${dc}）。${craftText}${craftXp ? ` ${craftName(plan.craft)}經驗 +${craftXp}${craftLeveledTo ? `（升至 Lv.${craftLeveledTo}）` : ''}；` : ''}鍛造熟練度 +${lifeRes.gainedXp} EXP${lifeRes.leveledUp ? `（升至 ${lifeRes.afterLevel}）` : ''}。${mRes?.summaryText ? ` ${mRes.summaryText}` : ''}`

  report.outcome.summary = summaryText
  const committed = commitReport(state, report)

  return {
    mode: 'real',
    targetName: itemLabel,
    shape,
    performance: perf,
    dice,
    summaryText,
    itemsGained: (committed.changes.items_gained ?? []).map((x) => ({ name: x.name, qty: x.qty })),
    craftXpGained: craftXp,
    craftLeveledTo,
    lifeXpGained: lifeRes.gainedXp,
    lifeLeveledUp: lifeRes.leveledUp,
    lifeAfterLevel: lifeRes.afterLevel,
    report: committed,
  }
}

/** 列出全部金屬類可打造裝備底材（供快捷打鐵選單使用） */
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

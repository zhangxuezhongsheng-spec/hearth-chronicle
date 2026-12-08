// 《天國：拯救》風格長休木桌骰子小遊戲（Farkle）核心計分引擎與隱藏性格 AI

import { getFarkleDieDef, type FarkleDieId } from './farkleDice'

export type FarklePersonality = 'steady' | 'gambler' | 'cunning' | 'playful'

export type FarkleStakeTier = 'casual' | 'tavern' | 'high'

export interface FarkleStakePreset {
  tier: FarkleStakeTier
  label: string
  targetScore: number
  stakeCc: number
  subtitle: string
}

export const FARKLE_STAKES: readonly FarkleStakePreset[] = [
  { tier: 'casual', label: '爐火小酌局', targetScore: 1500, stakeCc: 15, subtitle: '先滿 1500 分勝・彩頭 15 白鸛（囊中羞澀可免費切磋）' },
  { tier: 'tavern', label: '酒館標準局', targetScore: 2000, stakeCc: 40, subtitle: '先滿 2000 分勝・彩頭 40 白鸛（經典節奏）' },
  { tier: 'high', label: '豪客大桌局', targetScore: 4000, stakeCc: 100, subtitle: '先滿 4000 分勝・彩頭 100 白鸛（大起大落）' },
] as const

export interface TableDieInstance {
  /** 0..5 固定槽位編號 */
  slot: number
  dieId: FarkleDieId
  value: 1 | 2 | 3 | 4 | 5 | 6
  /** 本回合已經鎖進上方計分槽的骰子 */
  locked: boolean
  /** 玩家或 AI 當前正點選、準備鎖定的骰子 */
  selected: boolean
}

export interface ScoringDieInput {
  value: 1 | 2 | 3 | 4 | 5 | 6
  wild?: boolean
}

export interface ScoreEvaluation {
  valid: boolean
  score: number
  labels: string[]
  usedWild: boolean
}

export interface ScoringSubsetOption {
  /** 對應傳入 activeDice 的陣列索引 */
  indices: number[]
  score: number
  labels: string[]
  usedWild: boolean
}

export interface TableAnalysis {
  isBust: boolean
  scorableIndices: Set<number>
  validSubsets: ScoringSubsetOption[]
  bestSubset: ScoringSubsetOption | null
}

export function isDieWildActive(dieId: FarkleDieId, value: number): boolean {
  const def = getFarkleDieDef(dieId)
  return def.wildFace !== undefined && def.wildFace === value
}

/** 計算一組已確定點數（不含 wild）的嚴格 KCD Farkle 得分；所有骰子必須全數參與計分才算 valid */
function scoreFixedCounts(counts: readonly [number, number, number, number, number, number, number]): { valid: boolean; score: number; labels: string[] } {
  const total = counts[1] + counts[2] + counts[3] + counts[4] + counts[5] + counts[6]
  if (total === 0) return { valid: false, score: 0, labels: [] }

  let best: { valid: boolean; score: number; labels: string[] } = { valid: false, score: 0, labels: [] }
  const consider = (cand: { valid: boolean; score: number; labels: string[] }) => {
    if (cand.valid && cand.score > best.score) best = cand
  }

  // 1) 完整大順子 1-2-3-4-5-6 = 1500
  if (total === 6 && counts[1] === 1 && counts[2] === 1 && counts[3] === 1 && counts[4] === 1 && counts[5] === 1 && counts[6] === 1) {
    consider({ valid: true, score: 1500, labels: ['大順子 1-6 (+1500)'] })
  }

  // 2) 小順子 1-2-3-4-5 = 500（剩餘 1 顆必須是 1 或 5 才合法）
  if (total >= 5 && counts[1] >= 1 && counts[2] >= 1 && counts[3] >= 1 && counts[4] >= 1 && counts[5] >= 1) {
    const rem: [number, number, number, number, number, number, number] = [
      0, counts[1] - 1, counts[2] - 1, counts[3] - 1, counts[4] - 1, counts[5] - 1, counts[6],
    ]
    const rTotal = total - 5
    if (rTotal === 0) {
      consider({ valid: true, score: 500, labels: ['小順子 1-5 (+500)'] })
    } else if (rTotal === 1 && (rem[1] === 1 || rem[5] === 1)) {
      const extra = rem[1] === 1 ? 100 : 50
      const exLabel = rem[1] === 1 ? '單 1 (+100)' : '單 5 (+50)'
      consider({ valid: true, score: 500 + extra, labels: ['小順子 1-5 (+500)', exLabel] })
    }
  }

  // 3) 高順子 2-3-4-5-6 = 750（剩餘 1 顆必須是 1 或 5 才合法）
  if (total >= 5 && counts[2] >= 1 && counts[3] >= 1 && counts[4] >= 1 && counts[5] >= 1 && counts[6] >= 1) {
    const rem: [number, number, number, number, number, number, number] = [
      0, counts[1], counts[2] - 1, counts[3] - 1, counts[4] - 1, counts[5] - 1, counts[6] - 1,
    ]
    const rTotal = total - 5
    if (rTotal === 0) {
      consider({ valid: true, score: 750, labels: ['高順子 2-6 (+750)'] })
    } else if (rTotal === 1 && (rem[1] === 1 || rem[5] === 1)) {
      const extra = rem[1] === 1 ? 100 : 50
      const exLabel = rem[1] === 1 ? '單 1 (+100)' : '單 5 (+50)'
      consider({ valid: true, score: 750 + extra, labels: ['高順子 2-6 (+750)', exLabel] })
    }
  }

  // 4) 標準同號（3～6 條）與單顆 1 / 5 組合
  let ok = true
  let score = 0
  const labels: string[] = []
  for (let face = 1; face <= 6; face++) {
    const c = counts[face]!
    if (c === 0) continue
    if (c >= 3) {
      const base = face === 1 ? 1000 : face * 100
      const pts = base * (1 << (c - 3))
      score += pts
      const prefix = c === 3 ? '三條' : c === 4 ? '四條' : c === 5 ? '五條' : '六條'
      labels.push(`${prefix} ${face} (+${pts})`)
    } else if (face === 1) {
      const pts = c * 100
      score += pts
      labels.push(c === 1 ? '單 1 (+100)' : '雙 1 (+200)')
    } else if (face === 5) {
      const pts = c * 50
      score += pts
      labels.push(c === 1 ? '單 5 (+50)' : '雙 5 (+100)')
    } else {
      ok = false
      break
    }
  }
  if (ok && score > 0) consider({ valid: true, score, labels })

  return best
}

/**
 * 評估一組選中的骰子是否為合法 KCD Farkle 得分組合（不允許夾帶任何不計分的廢骰）。
 * 支援「黑曜惡魔骰」1 點鬼面百搭：自動窮舉所有替代面求最高合法分數。
 */
export function evaluateFarkleSelection(dice: readonly ScoringDieInput[]): ScoreEvaluation {
  if (!dice.length) return { valid: false, score: 0, labels: [], usedWild: false }

  const baseCounts: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0]
  let wildCount = 0
  for (const d of dice) {
    if (d.wild) wildCount++
    else baseCounts[d.value]++
  }

  if (wildCount === 0) {
    const res = scoreFixedCounts(baseCounts)
    return { ...res, usedWild: false }
  }

  // 枚舉每個鬼面可扮演 1..6（最多 3 顆即 216 種，極快）
  // 註：單顆鬼面若沒組成 3+ 條或順子，當成 1 點也自帶 100 分保底
  let best: ScoreEvaluation = { valid: false, score: 0, labels: [], usedWild: false }
  const work: [number, number, number, number, number, number, number] = [...baseCounts]

  const dfs = (remWild: number, minFace: number, subbedNonOne: boolean) => {
    if (remWild === 0) {
      const res = scoreFixedCounts(work)
      if (res.valid && res.score > best.score) {
        const labels = subbedNonOne ? [...res.labels, '鬼面百搭'] : res.labels
        best = { valid: true, score: res.score, labels, usedWild: true }
      }
      return
    }
    for (let f = minFace; f <= 6; f++) {
      work[f]++
      dfs(remWild - 1, f, subbedNonOne || f !== 1)
      work[f]--
    }
  }
  dfs(wildCount, 1, false)
  return best
}

/** 分析場上尚未鎖定的骰子：找出所有合法得分組合、可點選高亮的骰子集合，以及是否啞火爆掉（Bust） */
export function analyzeActiveDice(activeDice: readonly ScoringDieInput[]): TableAnalysis {
  const n = activeDice.length
  const scorableIndices = new Set<number>()
  const validSubsets: ScoringSubsetOption[] = []
  let bestSubset: ScoringSubsetOption | null = null

  if (n === 0) {
    return { isBust: false, scorableIndices, validSubsets, bestSubset }
  }

  const totalMasks = 1 << n
  for (let mask = 1; mask < totalMasks; mask++) {
    const sub: ScoringDieInput[] = []
    const indices: number[] = []
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        sub.push(activeDice[i]!)
        indices.push(i)
      }
    }
    const ev = evaluateFarkleSelection(sub)
    if (ev.valid && ev.score > 0) {
      const opt: ScoringSubsetOption = { indices, score: ev.score, labels: ev.labels, usedWild: ev.usedWild }
      validSubsets.push(opt)
      for (const idx of indices) scorableIndices.add(idx)
      if (!bestSubset || opt.score > bestSubset.score || (opt.score === bestSubset.score && opt.indices.length > bestSubset.indices.length)) {
        bestSubset = opt
      }
    }
  }

  return {
    isBust: validSubsets.length === 0,
    scorableIndices,
    validSubsets,
    bestSubset,
  }
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/**
 * 依 NPC ID／姓名／標籤穩定推斷隱藏的骰桌性格傾向（絕不直接對玩家顯示標籤，僅透過打法與台詞體現）
 */
export function resolveNpcFarklePersonality(
  npcId: string | null | undefined,
  npcName: string,
  tags?: readonly string[],
): FarklePersonality {
  const id = (npcId ?? '').toLowerCase()
  const name = npcName || ''
  // 有名角色依既有世界觀人設自然貼合
  if (id.includes('amber') || name.includes('琥珀') || id.includes('valentin') || id.includes('lorenzo')) return 'cunning'
  if (id.includes('leia') || name.includes('蕾婭') || id.includes('marcus') || id.includes('alexander') || id.includes('alexei')) return 'gambler'
  if (id.includes('lina') || name.includes('莉娜') || id.includes('selene') || id.includes('auragia') || name.includes('奧拉姬') || id.includes('pope') || id.includes('hildegard')) return 'steady'
  if (id.includes('sean') || id.includes('mimi') || id.includes('tobias') || id.includes('aya') || id.includes('old_hannah') || id.includes('bertho')) return 'playful'

  const tagStr = (tags ?? []).join(' ').toLowerCase()
  if (/狡|商|賊|游蕩|刺客|精明|情報|noble|rogue|merchant/.test(tagStr)) return 'cunning'
  if (/勇|猛|戰士|狂|賭|傭兵|豪爽|fighter|barbarian|bold/.test(tagStr)) return 'gambler'
  if (/穩|聖|騎士|牧師|學者|法師|冷靜|paladin|cleric|wizard|calm/.test(tagStr)) return 'steady'
  if (/樂|活潑|詩人|頑皮|酒館|bard|cheerful|playful/.test(tagStr)) return 'playful'

  const order: FarklePersonality[] = ['steady', 'gambler', 'cunning', 'playful']
  return order[hashStr(id || name || 'companion') % order.length]!
}

export interface NpcMoveDecision {
  pick: ScoringSubsetOption
  /** true = 鎖完這組後繼續擲剩下骰子（或清台續擲 6 顆）；false = 見好就收落袋 */
  continueRolling: boolean
  /** 若本次直接清台（全部未鎖骰都被鎖定） */
  isHotDice: boolean
  /** 若鎖完即達目標分直接獲勝 */
  winsImmediately: boolean
}

/**
 * NPC 依隱藏性格做出的單步決策（挑哪組骰子 + 決定繼續貪還是見好就收）
 */
export function decideNpcFarkleMove(opts: {
  personality: FarklePersonality
  activeDice: readonly ScoringDieInput[]
  turnPoints: number
  npcScore: number
  playerScore: number
  targetScore: number
  rand?: () => number
}): NpcMoveDecision | null {
  const { personality, activeDice, turnPoints, npcScore, playerScore, targetScore } = opts
  const rand = opts.rand ?? Math.random
  const analysis = analyzeActiveDice(activeDice)
  if (analysis.isBust || !analysis.validSubsets.length) return null

  const n = activeDice.length
  const needed = Math.max(0, targetScore - npcScore - turnPoints)

  // 1) 若有任何組合能直接達標絕殺，所有性格都立刻鎖定並收手贏局！
  const winningOpt = analysis.validSubsets
    .filter((o) => o.score >= needed)
    .sort((a, b) => b.score - a.score)[0]
  if (winningOpt) {
    return {
      pick: winningOpt,
      continueRolling: false,
      isHotDice: winningOpt.indices.length === n,
      winsImmediately: true,
    }
  }

  // 2) 若有「清台（全部 n 顆全鎖）」的高分組合，絕大多數時候優先清台再看是否續擲
  const hotOpts = analysis.validSubsets
    .filter((o) => o.indices.length === n)
    .sort((a, b) => b.score - a.score)
  if (hotOpts.length > 0) {
    const hot = hotOpts[0]!
    const afterTurn = turnPoints + hot.score
    // 清台後有 6 顆新骰子（啞火率極低 ~2.3%），除了極度穩健且本輪已拿超大高分外，幾乎都會續擲
    const bankAfterHot = personality === 'steady' && afterTurn >= 1100 && npcScore + afterTurn > playerScore + 400
    return {
      pick: hot,
      continueRolling: !bankAfterHot,
      isHotDice: true,
      winsImmediately: false,
    }
  }

  // 3) 依不同性格挑選要鎖的骰子子集
  const sortedByScore = [...analysis.validSubsets].sort((a, b) => b.score - a.score || a.indices.length - b.indices.length)
  const best = sortedByScore[0]!
  let chosen = best

  if (personality === 'cunning' || personality === 'gambler') {
    // 若最大組合只比「少鎖幾顆、多留重擲空間」多 50 分（例如多夾了一顆 5），寧可先不鎖那顆 5 保留多一顆骰子博三條
    const efficient = analysis.validSubsets
      .filter((o) => o.score >= 100)
      .map((o) => {
        const rem = n - o.indices.length
        const remBonus = rem >= 4 ? 140 : rem === 3 ? 80 : rem === 2 ? 25 : -40
        const greedyMul = personality === 'gambler' ? 1.25 : 1.0
        return { opt: o, utility: o.score + remBonus * greedyMul }
      })
      .sort((a, b) => b.utility - a.utility)
    if (efficient[0] && best.score < 500) {
      chosen = efficient[0].opt
    }
  } else if (personality === 'playful') {
    // 樂子人偏愛大牌型（順子／三條以上），偶爾會故意只留單 1 圖個刺激
    const fancy = sortedByScore.find((o) => o.score >= 300)
    if (fancy) chosen = fancy
    else if (rand() < 0.35 && sortedByScore.length > 1) chosen = sortedByScore[1]!
  }

  const remainingDice = n - chosen.indices.length
  const newTurnPoints = turnPoints + chosen.score
  const scoreDiff = (npcScore + newTurnPoints) - playerScore
  const playerCloseToWin = targetScore - playerScore <= 600

  // 4) 依性格與剩餘骰數決定「繼續貪」還是「見好就收」
  let continueRolling = false
  if (remainingDice <= 0) {
    continueRolling = true
  } else if (personality === 'steady') {
    // 穩健型：剩 >= 4 顆常續擲；剩 3 顆且暫存 < 400 才續；剩 <= 2 顆幾乎必收（除非對手快贏了被迫拚）
    if (remainingDice >= 4) continueRolling = newTurnPoints < 650 || playerCloseToWin
    else if (remainingDice === 3) continueRolling = newTurnPoints < 350 || (playerCloseToWin && newTurnPoints < 600)
    else continueRolling = playerCloseToWin && scoreDiff < -300 && remainingDice === 2 && rand() < 0.4
  } else if (personality === 'gambler') {
    // 賭徒型：上頭愛貪，剩 3 顆必衝、剩 2 顆暫存 < 650 也常敢衝，落後時連剩 1 顆都有可能硬搏！
    if (remainingDice >= 4) continueRolling = newTurnPoints < 1100
    else if (remainingDice === 3) continueRolling = newTurnPoints < 750 || scoreDiff < 0
    else if (remainingDice === 2) continueRolling = newTurnPoints < 550 || (scoreDiff < -200 && rand() < 0.65)
    else continueRolling = scoreDiff < -450 && newTurnPoints < 350 && rand() < 0.35
  } else if (personality === 'cunning') {
    // 狡黠型：按數學期望值與領先/落後動態微調
    const pressure = playerCloseToWin ? 260 : scoreDiff < -300 ? 180 : scoreDiff > 400 ? -120 : 0
    if (remainingDice >= 4) continueRolling = newTurnPoints < 750 + pressure
    else if (remainingDice === 3) continueRolling = newTurnPoints < 450 + pressure
    else if (remainingDice === 2) continueRolling = newTurnPoints < 250 + pressure && rand() < 0.55
    else continueRolling = false
  } else {
    // 樂子人：看心情波動，中段很敢拚，有時小分就笑著收、有時大膽衝刺
    const mood = (rand() - 0.45) * 260
    if (remainingDice >= 4) continueRolling = newTurnPoints < 800 + mood
    else if (remainingDice === 3) continueRolling = newTurnPoints < 500 + mood
    else if (remainingDice === 2) continueRolling = newTurnPoints < 300 + mood && rand() < 0.5
    else continueRolling = newTurnPoints <= 150 && rand() < 0.2
  }

  return {
    pick: chosen,
    continueRolling,
    isHotDice: remainingDice === 0,
    winsImmediately: false,
  }
}

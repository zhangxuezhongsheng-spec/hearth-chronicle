// 平底鐵鍋「三輪九骰・取前三配對」烹飪小遊戲核心引擎與三大開火場景檢核

import { itemDef } from './data'
import { currentArea, effectiveKind, currentCell } from './grid'
import { furnitureIn, ownHomeOfArea } from './homes'
import { hasLifePerk, lifeSkillLevel } from './lifeSkills'
import { pcOf } from './party'
import type { Character, Degree, GameState } from './types'

export type FlavorFaceNum = 1 | 2 | 3 | 4 | 5 | 6
export type FlavorFaceId = 'fierce' | 'aroma' | 'toss' | 'umami' | 'simmer' | 'scorch'

export interface FlavorFaceMeta {
  num: FlavorFaceNum
  id: FlavorFaceId
  name: string
  emoji: string
  styleTitle: string
  short: string
  color: string
  accent: string
  isBad?: boolean
}

export const FLAVOR_FACES: Record<FlavorFaceNum, FlavorFaceMeta> = {
  1: { num: 1, id: 'fierce', name: '猛火', emoji: '🔥', styleTitle: '猛火爆炒', short: '第一多主導爆炒／焦香快炒類菜餚', color: '#c84b1c', accent: '#ff944d' },
  2: { num: 2, id: 'aroma', name: '提香', emoji: '🌿', styleTitle: '蔥蒜秘香', short: '第一多主導香草蒜香／滿室飄香菜餚', color: '#2f7a44', accent: '#7be098' },
  3: { num: 3, id: 'toss', name: '顛勺', emoji: '🥄', styleTitle: '鍋氣滑炒', short: '第一多主導均勻滑嫩／鑊氣小炒菜餚', color: '#8f5d24', accent: '#f0c46c' },
  4: { num: 4, id: 'umami', name: '鮮味', emoji: '✨', styleTitle: '濃鮮珍饈', short: '第一多主導鮮甜入骨／濃湯吊鮮菜餚', color: '#9c6d14', accent: '#ffe169' },
  5: { num: 5, id: 'simmer', name: '穩火', emoji: '💧', styleTitle: '文火慢煨', short: '第一多主導醇厚收汁／軟爛入味菜餚', color: '#266b8c', accent: '#7ed0f6' },
  6: { num: 6, id: 'scorch', name: '糊鍋', emoji: '💀', styleTitle: '焦糊炭烤', short: '只要排進前三多必糊鍋，吃後必帶負面減益！', color: '#3b2429', accent: '#e05a65', isBad: true },
}

export type CookingVenueKind = 'camp' | 'tavern' | 'home'

export interface CookingVenueCheck {
  ok: boolean
  venue?: CookingVenueKind
  label?: string
  feeCc: number
  venueBonus: number
  furnitureName?: string
  reason?: string
}

/** 嚴格檢核三大允許生火烹飪的場景：長休營地、酒館後廚、擺有烹飪家具的自家 */
export function checkCookingVenue(state: GameState): CookingVenueCheck {
  const pc = pcOf(state)
  // 1. 長休營地篝火
  if (state.campSession) {
    return {
      ok: true,
      venue: 'camp',
      label: '長休營地篝火',
      feeCc: 0,
      venueBonus: 0,
    }
  }
  const area = currentArea(state)
  const cell = currentCell(state)
  const kind = effectiveKind(area, cell)

  // 2. 酒館（站在酒館格上或位於酒館室內區域）
  const areaText = `${area.key} ${area.name} ${state.area ?? ''}`.toLowerCase()
  const isTavern = kind === 'tavern' || areaText.includes('tavern') || area.name.includes('酒館')
  if (isTavern) {
    const free = hasLifePerk(pc, 'cook_100_steady') || lifeSkillLevel(pc, 'cooking') >= 120
    return {
      ok: true,
      venue: 'tavern',
      label: '酒館後廚大灶',
      feeCc: free ? 0 : 3,
      venueBonus: 1,
    }
  }

  // 3. 自己的家（且必須擺有烹飪家具）
  const home = ownHomeOfArea(state, area)
  if (home) {
    const cookFurn = furnitureIn(home).find((f) => {
      const fd = itemDef(f.name)?.furniture
      if (!fd) return false
      return fd.craft === 'cooking' || f.name.includes('灶') || f.name.includes('廚') || f.name.includes('烤爐')
    })
    if (cookFurn) {
      const isWorkbench = itemDef(cookFurn.name)?.furniture?.function === 'workbench'
      return {
        ok: true,
        venue: 'home',
        label: `自宅灶台（${cookFurn.name}）`,
        feeCc: 0,
        venueBonus: isWorkbench ? 2 : 1,
        furnitureName: cookFurn.name,
      }
    }
    return {
      ok: false,
      feeCc: 0,
      venueBonus: 0,
      reason: '自家還沒擺放烹飪家具（例如「磚石大灶」等灶具），請先在家中擺上烹飪灶台，或前往酒館／長休營地開火！',
    }
  }

  return {
    ok: false,
    feeCc: 0,
    venueBonus: 0,
    reason: '平底鍋自由烹飪只能在【長休營地】【酒館後廚】或【擺有烹飪家具的自家】生火開炒！',
  }
}

export interface CookingDiceAbilities {
  /** 每局可免費重投單顆不滿意風味骰的總次數（純粹重投，無複雜強化） */
  rerollMax: number
  /** 第一多主導風味 ≥3 顆時額外 +2 加值 */
  flavourMaster: boolean
}

export function cookingDiceAbilities(cook: Character): CookingDiceAbilities {
  let rerollMax = 0
  if (hasLifePerk(cook, 'cook_300_master')) rerollMax = 4
  else if (hasLifePerk(cook, 'cook_200_reroll3')) rerollMax = 3
  else if (hasLifePerk(cook, 'cook_100_reroll2')) rerollMax = 2
  else if (hasLifePerk(cook, 'cook_50_reroll')) rerollMax = 1
  return {
    rerollMax,
    flavourMaster: hasLifePerk(cook, 'cook_150_flavour'),
  }
}

export interface PanRoundReroll {
  slot: number
  from: FlavorFaceNum
  to: FlavorFaceNum
}

export interface PanRoundOutcome {
  round: 1 | 2 | 3
  faces: [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum]
  /** 本輪即時短評（方便當輪看懂擲出了什麼） */
  roundNote: string
  scorchCount: number
  /** 本輪實際下鍋的主材／調料清單（供冒險日誌與正文敘事還原炒菜經過） */
  ingredients?: string[]
  /** 本輪使用重投技能改骰的明細 */
  rerolls?: PanRoundReroll[]
}

/** 記錄並點評單輪投出的 3 顆平底鍋風味骰 */
export function evaluatePanRound(
  round: 1 | 2 | 3,
  faces: readonly [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum],
  meta?: { ingredients?: string[]; rerolls?: PanRoundReroll[] },
): PanRoundOutcome {
  const counts: Record<FlavorFaceNum, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
  for (const f of faces) counts[f] += 1
  const scorchCount = counts[6]
  let roundNote = `投出 ${faces.map((f) => `${FLAVOR_FACES[f].emoji}${FLAVOR_FACES[f].name}`).join('・')}`
  if (scorchCount >= 2) roundNote = '糟糕！這輪連出糊鍋，快考慮重投救火！'
  else if (scorchCount === 1) roundNote = '冒出一顆糊鍋骰，當心糊鍋擠進最終前三！'
  else if (counts[1] === 3) roundNote = '三連猛火！鍋氣直衝爆炒路線！'
  else if (counts[4] === 3) roundNote = '三連鮮味！湯汁鮮度暴漲！'
  else if (counts[2] === 3) roundNote = '三連提香！香氣撲鼻而來！'
  else if (counts[3] === 3) roundNote = '三連顛勺！受熱極度均勻！'
  else if (counts[5] === 3) roundNote = '三連穩火！文火入味滿分！'
  return {
    round,
    faces: [faces[0], faces[1], faces[2]],
    roundNote,
    scorchCount,
    ...(meta?.ingredients?.length ? { ingredients: [...meta.ingredients] } : {}),
    ...(meta?.rerolls?.length ? { rerolls: meta.rerolls.map((r) => ({ ...r })) } : {}),
  }
}

export interface FlavorRankEntry {
  face: FlavorFaceNum
  count: number
  meta: FlavorFaceMeta
}

export interface PanCookingSummary {
  /** 本局實際走的輪次（例如 1、2、3；若跳過第 2 輪則共 2 輪） */
  roundsCompleted: number
  /** 本局累計共投出幾顆骰子（3 / 6 / 9 顆） */
  totalDiceRolled: number
  /** 是否完整投滿三輪共 9 顆骰子 */
  fullNineDice: boolean
  /** 是否有投放第 3 輪調料 */
  usedSeasoningRound: boolean
  rounds: PanRoundOutcome[]
  /** 全部已投骰子的出現次數排行（前 3 名即為本次配對！） */
  top3: FlavorRankEntry[]
  /** 全部 6 種風味的總計數 */
  counts: Record<FlavorFaceNum, number>
  /** 第一多（權重最高的主導風味） */
  primaryFace: FlavorFaceNum
  /** 糊鍋是否進入前三多（只要進前三就一定糊鍋，且吃後必帶 DEBUFF！） */
  isScorchedTop3: boolean
  /** 糊鍋總顆數 */
  totalScorch: number
  /** 猛火是否為第一多（爆炒類菜餚） */
  isFierceDominant: boolean
  /** 總評分與最終檢定加值 */
  totalScore: number
  rollBonus: number
  /** 品質上限封頂 */
  degreeCap?: Degree
  /** 傳給 AI 作為菜名與風味描寫靈感的真實操作表現標籤 */
  performanceTags: string[]
  /** 給玩家與 AI 看的總結短句 */
  verdictLine: string
}

/**
 * 彙總本局投出的全部骰子（3 / 6 / 9 顆）：
 * 1. 取出現次數最多的前 3 種風味作為本次配對（第 1 多權重最高，直接決定菜品烹調風格）
 * 2. 只要「糊鍋」排進前三多，本次成菜一定糊鍋，且食用必帶正面增益＋糊鍋 DEBUFF！
 * 3. 總骰數越滿（9 顆）與菜色越豐富，整體評分越高；只炒 1 輪（3 顆）或少走一輪（6 顆）成品自然偏弱。
 */
export function summarizePanSession(
  rounds: readonly PanRoundOutcome[],
  cook: Character,
  venueBonus = 0,
  opts: { mainKindsCount?: number; seasoningCount?: number } = {},
): PanCookingSummary {
  const safeRounds = rounds.length ? [...rounds] : [evaluatePanRound(1, [5, 5, 5])]
  const ab = cookingDiceAbilities(cook)
  const counts: Record<FlavorFaceNum, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
  for (const r of safeRounds) {
    for (const f of r.faces) counts[f] += 1
  }
  const totalDiceRolled = safeRounds.length * 3
  const fullNineDice = totalDiceRolled >= 9
  const usedSeasoningRound = safeRounds.some((r) => r.round === 3)
  const totalScorch = counts[6]

  // 排序：依出現次數由高到低；同次數時，若糊鍋 > 0 給中等權重以便誠實檢驗是否擠進前三
  const tieOrder: Record<FlavorFaceNum, number> = { 4: 6, 1: 5, 2: 4, 3: 3, 5: 2, 6: 1 }
  const ranked: FlavorRankEntry[] = ([1, 2, 3, 4, 5, 6] as const)
    .map((face) => ({ face, count: counts[face], meta: FLAVOR_FACES[face] }))
    .filter((e) => e.count > 0)
    .sort((a, b) => (b.count - a.count) || (tieOrder[b.face] - tieOrder[a.face]))

  const top3 = ranked.slice(0, 3)
  const primary = top3[0]!
  const primaryFace = primary.face
  const isScorchedTop3 = top3.some((t) => t.face === 6)
  const isFierceDominant = primaryFace === 1

  // 評分公式：第一多權重最高（×1.8），第二多（×1.0），第三多（×0.5），再加菜色與輪數基礎分
  let score = venueBonus
  const weights = [1.8, 1.0, 0.5]
  top3.forEach((entry, idx) => {
    const w = weights[idx] ?? 0.5
    if (entry.face === 6) {
      // 糊鍋排進前三越多越痛（第一多扣最重）
      score -= entry.count * (idx === 0 ? 2.4 : 1.5)
    } else {
      score += entry.count * w * 0.65
    }
  })

  // 選菜豐富度加分（主材種類越多、有撒調料越完整）
  const mainKinds = opts.mainKindsCount ?? 1
  const seasCount = opts.seasoningCount ?? (usedSeasoningRound ? 1 : 0)
  if (mainKinds >= 3) score += 2
  else if (mainKinds === 2) score += 1
  if (seasCount > 0) score += 1.5

  // 專精：鍋氣老道（第一多非糊鍋 ≥3 顆 +2）
  if (ab.flavourMaster && primaryFace !== 6 && primary.count >= 3) {
    score += 2
  }

  const tags: string[] = []
  let degreeCap: Degree | undefined

  // 第一多主導菜系標籤
  if (primaryFace === 1) {
    tags.push(`第一多【🔥猛火×${primary.count}】主導：猛火爆炒類菜餚`)
  } else if (primaryFace === 2) {
    tags.push(`第一多【🌿提香×${primary.count}】主導：香草蒜香提味類菜餚`)
  } else if (primaryFace === 3) {
    tags.push(`第一多【🥄顛勺×${primary.count}】主導：鍋氣滑嫩快炒類菜餚`)
  } else if (primaryFace === 4) {
    tags.push(`第一多【✨鮮味×${primary.count}】主導：濃鮮吊汁佳餚`)
  } else if (primaryFace === 5) {
    tags.push(`第一多【💧穩火×${primary.count}】主導：文火慢煨醇厚類菜餚`)
  } else {
    tags.push(`第一多【💀糊鍋×${primary.count}】主導：嚴重糊鍋焦炭料理`)
  }

  // 配對摘要標籤
  const pairText = top3.map((t, i) => `第${i + 1}多:${t.meta.emoji}${t.meta.name}×${t.count}`).join(' ＋ ')
  tags.push(`最終前三配對（${pairText}）`)

  // 總骰子數與輪數完整性評價
  if (totalDiceRolled <= 3) {
    score -= 4
    degreeCap = 'partial'
    tags.push('僅投 3 顆骰子（只炒 1 輪倉促起鍋，風味單薄）')
  } else if (totalDiceRolled === 6) {
    score -= 1.5
    degreeCap = 'success'
    tags.push(usedSeasoningRound ? '共投 6 顆骰子（主材不足跳過第 2 輪）' : '共投 6 顆骰子（未做第 3 輪收尾調味）')
  } else {
    score += 2
    tags.push('投滿三輪共 9 顆風味骰（工序圓滿）')
  }

  // 糊鍋鐵律：只要糊鍋排進前三，成菜一定糊鍋且食用必附帶 DEBUFF！
  if (isScorchedTop3) {
    if (primaryFace === 6) {
      degreeCap = capMoreStrict(degreeCap, 'fail')
      tags.push('糊鍋高居第一多：徹底糊鍋（吃後帶正面風味＋較重糊鍋 DEBUFF）')
    } else {
      degreeCap = capMoreStrict(degreeCap, 'partial')
      tags.push('糊鍋擠進前三配對：成菜一定糊鍋（保留主菜正面增益，同時必帶糊鍋 DEBUFF）')
    }
  } else if (fullNineDice && score >= 6) {
    tags.unshift('完美控火・九骰絕配')
  }

  const totalScore = Math.round(score * 10) / 10
  const rollBonus = Math.max(-6, Math.min(6, Math.round(score - 3.5)))
  return {
    roundsCompleted: safeRounds.length,
    totalDiceRolled,
    fullNineDice,
    usedSeasoningRound,
    rounds: safeRounds,
    top3,
    counts,
    primaryFace,
    isScorchedTop3,
    totalScorch,
    isFierceDominant,
    totalScore,
    rollBonus,
    degreeCap,
    performanceTags: tags,
    verdictLine: tags.join('；'),
  }
}

const DEGREE_RANK: Record<Degree, number> = { fumble: 0, fail: 1, partial: 2, success: 3, critical: 4 }

function capMoreStrict(a: Degree | undefined, b: Degree): Degree {
  if (!a) return b
  return DEGREE_RANK[a] <= DEGREE_RANK[b] ? a : b
}

export function clampDegreeByCap(degree: Degree, cap?: Degree): Degree {
  if (!cap) return degree
  return DEGREE_RANK[degree] <= DEGREE_RANK[cap] ? degree : cap
}

/** 滾出一組 3 顆風味骰（1～6） */
export function rollPanThreeDice(cook: Character, rngNext: () => number): [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum] {
  const lv = lifeSkillLevel(cook, 'cooking')
  // 基礎每面 1/6；隨烹飪熟練度到 300 時糊鍋權重從 1.0 平滑降至 0.65，保持刺激感
  const scorchWeight = Math.max(0.65, 1 - (lv / 300) * 0.35)
  const totalW = 5 + scorchWeight
  const pickOne = (): FlavorFaceNum => {
    const r = rngNext() * totalW
    if (r < 1) return 1
    if (r < 2) return 2
    if (r < 3) return 3
    if (r < 4) return 4
    if (r < 5) return 5
    return 6
  }
  return [pickOne(), pickOne(), pickOne()]
}

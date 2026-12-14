// AI 自由烹飪小遊戲引擎（對齊遊戲現有 ConditionDef / clears: 'long_rest' / group: 'meal' 機制）
// - 流程：自由投材（主料 + 輔料/調料 + 可選做法）→ AI 評審合理性與 DC（無 AI 啟發式兜底）→ D20 烹飪檢定（吃烹飪熟練度與優勢）→ AI 依骰果自由命名出菜並從程序鎖定上限的安全效果池選效 → 成品進背包（可於戰前或長休前食用，效果持續至下次長休前）

import { attrOf, mod } from './character'
import {
  ATTR_IDS, companionRules, itemDef, locationById, setSaveItems, type AttrId, type ConditionDef, type Degree, type ItemDef, type LewdKey, type Mods,
} from './data'
import { addLewd, lewdName } from './lewd'
import { clampDegreeByCap, FLAVOR_FACES, type PanCookingSummary } from './cookingDice'
import { gainLifeSkillXp, hasLifePerk, lifeCheckBonus, lifeHasAdvantage, lifeSkillLevel } from './lifeSkills'
import { gainCondition, pcOf } from './party'
import { roll } from './rng'
import { addHours, addItem, commitReport, newReportId, removeItem, syncCookedConditions, withRng } from './state'
import { pullFromHome, stockHere, inventoryHere } from './storage'
import type { Character, GameState, Report, TimelineEntry } from './types'

export interface CookingIngredientPick {
  name: string
  qty: number
}

export interface CookingEvalResult {
  dc: number
  verdict: string
  dishHint: string
  missingSeasoning: boolean
  chaosStew: boolean
  fromAi: boolean
}

export interface CookingRollOutcome {
  dc: number
  natural: number
  naturals?: number[]
  advantage: boolean
  bonus: number
  parts: { label: string; value: number }[]
  total: number
  degree: Degree
}

export interface CookingAiEffectPick {
  name: string
  desc: string
  course?: 'main' | 'side'
  temp_hp?: number
  combat_mod?: { key: 'hit' | 'evade' | 'save' | 'damage' | 'dr' | 'initiative' | 'crit'; value: number }
  combat_mod_2?: { key: 'hit' | 'evade' | 'save' | 'damage' | 'dr' | 'initiative' | 'crit'; value: number }
  check_attr?: AttrId | 'all'
  lust_max?: number
  taste_note?: string
}

export interface CookingFinalResult {
  dishName: string
  desc: string
  qty: number
  course: 'main' | 'side'
  conditionId?: string
  conditionDef?: ConditionDef
  evalInfo: CookingEvalResult
  rollInfo: CookingRollOutcome
  xpGained: number
  levelBefore: number
  levelAfter: number
  unlockedMilestones: number[]
  extraNotes: string[]
  report: Report
}

const SEASONING_KEYWORDS = ['鹽', '盐', '香料', '香草', '糖', '蜜', '酒', '醋', '醬', '酱', '油', '椒', '蔥', '葱', '薑', '姜', '蒜', '藥草', '药草', '花', '茶', '奶油', '黃油', '调味', '調味', '薄荷', '鱗粉', '糖霜', '黑啤']
const MAIN_KEYWORDS = ['肉', '魚', '鱼', '蛋', '番茄', '蔬', '菜', '菇', '果', '莓', '麥', '麦', '麵', '面', '米', '豆', '蟹', '蝦', '虾', '熊掌', '禽', '羊', '牛', '豬', '猪', '鹿', '兔', '奶', '乳', '蘿蔔', '萝卜', '土豆', '豆腐', '白菜', '羊排', '牛腩', '水母', '史萊姆', '觸手', '蛇柳', '尾肉', '里脊', '蟹膏', '松露', '熊脂', '肥脂', '菌傘', '傘蓋', '黏膜']
const NON_COOKABLE_RATION_KEYWORDS = ['乾糧', '干粮', '口糧', '口粮', '軍糧', '军粮']
const LUST_AROUSE_KEYWORDS = ['媚', '淫', '春宵', '催情', '歡愉', '魅魔', '夢魔', '觸手', '触手', '愛液', '爱液', '粉紅香菇', '吸盤']
const LUST_STAMINA_KEYWORDS = ['冰薄荷', '濃醇魔乳', '冰嶺熊掌', '霜焰飛龍里脊']
const ALLOWED_COMBAT_MOD_KEYS = new Set(['hit', 'evade', 'save', 'damage', 'dr', 'initiative', 'crit'])

export type IngredientFlavorBadge = 'monster' | 'fantasy' | 'lust_arouse' | 'lust_stamina' | null

export function ingredientFlavorBadge(name: string): IngredientFlavorBadge {
  const def = itemDef(name)
  const tags = def?.tags ?? []
  if (tags.includes('lust_cook_arouse') || LUST_AROUSE_KEYWORDS.some((k) => name.includes(k))) return 'lust_arouse'
  if (tags.includes('lust_cook_stamina')) return 'lust_stamina'
  if (tags.includes('fantasy_cook')) return 'fantasy'
  if (tags.includes('monster_cook_main') || tags.includes('monster_cook_spice')) return 'monster'
  if (['冰嶺熊掌', '史萊姆凝膠', '發光水母膠', '岸礁蟹螯', '熒光菌傘', '夜光蘑菇'].includes(name)) return 'monster'
  return null
}

export function isLustArouseItem(name: string): boolean {
  return ingredientFlavorBadge(name) === 'lust_arouse'
}

export function isLustStaminaItem(name: string): boolean {
  const def = itemDef(name)
  const tags = def?.tags ?? []
  return tags.includes('lust_cook_stamina') || LUST_STAMINA_KEYWORDS.some((k) => name.includes(k))
}

export function isRationOrPreparedDish(name: string): boolean {
  if (NON_COOKABLE_RATION_KEYWORDS.some((k) => name.includes(k))) return true
  const def = itemDef(name)
  if (!def) return false
  if (def.tags?.includes('prepared_dish') || def.tags?.includes('free_cooked')) return true
  // 自帶食用狀態的成品熟食／乾糧／麵包房派點／肉鋪烤腸等不作為下鍋炒的生食材
  if (def.category === 'food' && (def.use?.condition || def.use?.hp || def.use?.clear || def.use?.lust)) return true
  return false
}

export function isSeasoningItem(name: string): boolean {
  const def = itemDef(name)
  if (def?.tags?.includes('market_spice') || def?.tags?.includes('monster_cook_spice')) return true
  if (def?.tags?.includes('monster_cook_main') || def?.tags?.includes('market_produce')) return false
  if (['媚香花蜜', '媚液結晶', '夢魔的鱗粉', '光泉水'].includes(name)) return true
  const text = `${name}${def?.desc ?? ''}`
  return SEASONING_KEYWORDS.some((k) => text.includes(k))
}

export function isMainIngredientItem(name: string): boolean {
  if (isRationOrPreparedDish(name)) return false
  const def = itemDef(name)
  if (def?.tags?.includes('market_spice') || def?.tags?.includes('monster_cook_spice')) return false
  if (def?.tags?.includes('monster_cook_main') || def?.tags?.includes('market_produce') || def?.tags?.includes('butcher_ing') || def?.tags?.includes('bakery_ing')) return true
  if (!def) return MAIN_KEYWORDS.some((k) => name.includes(k))
  if (def.category === 'food') return true
  const text = `${name}${def.desc ?? ''}`
  return MAIN_KEYWORDS.some((k) => text.includes(k))
}

/** 列出玩家目前可投入自由烹飪鍋中的生鮮材料（嚴格排除乾糧與已做好的成品菜，只保留生主材、調料與可整活素材） */
export function listCookableIngredients(state: GameState): {
  mains: { name: string; qty: number; price: number; desc: string; badge: IngredientFlavorBadge }[]
  seasonings: { name: string; qty: number; price: number; desc: string; badge: IngredientFlavorBadge }[]
  exotics: { name: string; qty: number; price: number; desc: string; badge: IngredientFlavorBadge }[]
} {
  const items = inventoryHere(state).filter((i) => i.qty > 0)
  const mains: { name: string; qty: number; price: number; desc: string; badge: IngredientFlavorBadge }[] = []
  const seasonings: { name: string; qty: number; price: number; desc: string; badge: IngredientFlavorBadge }[] = []
  const exotics: { name: string; qty: number; price: number; desc: string; badge: IngredientFlavorBadge }[] = []
  for (const it of items) {
    const def = itemDef(it.name)
    if (!def && state.customItems?.[it.name]?.gear) continue
    if (def?.gear || def?.tool || def?.furniture || def?.category === 'key') continue
    if (def?.category === 'book' || def?.category === 'gear') continue
    // 乾糧與任何成品熟食／已做好的料理都不允許拿來下鍋炒
    if (isRationOrPreparedDish(it.name)) continue
    const row = {
      name: it.name,
      qty: it.qty,
      price: def?.price_cc ?? state.customItems?.[it.name]?.price_cc ?? 5,
      desc: def?.desc ?? '',
      badge: ingredientFlavorBadge(it.name),
    }
    if (isSeasoningItem(it.name) && def?.category !== 'food') {
      seasonings.push(row)
    } else if (isMainIngredientItem(it.name)) {
      mains.push(row)
    } else if (def?.category === 'material') {
      exotics.push(row)
    }
  }
  return { mains, seasonings, exotics }
}

/** 估算食材總檔位（1～5，供保守數值上限鉗制） */
export function estimateIngredientTier(mains: CookingIngredientPick[], seasonings: CookingIngredientPick[]): number {
  let totalVal = 0
  for (const x of [...mains, ...seasonings]) {
    totalVal += (itemDef(x.name)?.price_cc ?? 8) * x.qty
  }
  if (totalVal >= 220) return 5
  if (totalVal >= 110) return 4
  if (totalVal >= 50) return 3
  if (totalVal >= 20) return 2
  return 1
}

/** 本地啟發式食材評審（無 AI 或 AI 失敗時的穩健兜底） */
export function fallbackCookingEval(
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  method = '',
): CookingEvalResult {
  const uniqueKinds = new Set([...mains.map((x) => x.name), ...seasonings.map((x) => x.name)]).size
  const hasSeasoning = seasonings.some((x) => x.qty > 0) || mains.some((x) => isSeasoningItem(x.name))
  const hasExotic = [...mains, ...seasonings].some((x) => !isMainIngredientItem(x.name) && !isSeasoningItem(x.name))
  let dc = 10
  const notes: string[] = []
  if (!hasSeasoning) {
    dc += 3
    notes.push('未放鹽或香料調味，火候拿捏更難')
  }
  const chaosStew = uniqueKinds >= 5
  if (chaosStew) {
    dc += Math.min(8, (uniqueKinds - 4) * 2 + 2)
    notes.push(`一次下鍋 ${uniqueKinds} 種雜料，容易煮成一鍋亂燉`)
  }
  if (hasExotic) {
    dc += 3
    notes.push('混入了奇異非尋常素材，考驗控火手藝')
  }
  if (method.trim()) notes.push(`手法：${method.trim().slice(0, 20)}`)
  const mainNames = mains.map((x) => x.name).slice(0, 2).join('配')
  return {
    dc: Math.max(8, Math.min(22, dc)),
    verdict: notes.length ? notes.join('；') : '主料與調料搭配自然，火候得當即可成菜。',
    dishHint: mainNames ? `${mainNames}料理` : '家常炒菜',
    missingSeasoning: !hasSeasoning,
    chaosStew,
    fromAi: false,
  }
}

/** Step 1：構造給 AI 美食評審定 DC 的輕量 Prompt */
export function buildCookingEvalPrompt(
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  method = '',
): { system: string; user: string } {
  return {
    system: `你是奇幻冒險 RPG《埃隆迪亞大陸》的烹飪裁判。請根據玩家下鍋的食材組合與做法，評估烹飪難度（DC 介於 8 到 22）。
規則：
- 搭配經典合理且有調料（如番茄+雞蛋+鹽、生肉+藥草+鹽）：DC 9～11。
- 搭配合理但缺少調料（如只有番茄+雞蛋、沒有鹽或香料）：missingSeasoning=true，DC 12～14。
- 食材種類過多（≥5 種雜七雜八）或風味嚴重衝突：chaosStew=true，判為「一鍋亂燉」，DC 16～21。
- 混入奇異魔物素材或怪異原料：DC 14～20。
只輸出合法 JSON，不要任何多餘文字：
{"dc":12,"verdict":"一句簡短點評（≤45字）","dishHint":"預期菜品方向（≤12字）","missingSeasoning":false,"chaosStew":false}`,
    user: JSON.stringify({
      主料: mains.map((x) => `${x.name}×${x.qty}`),
      輔料調料: seasonings.map((x) => `${x.name}×${x.qty}`),
      做法: method.trim() || '自由烹調',
    }),
  }
}

function extractLooseJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```/g, '').trim()
  const s = cleaned.indexOf('{')
  const e = cleaned.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try {
    return JSON.parse(cleaned.slice(s, e + 1)) as Record<string, unknown>
  } catch {
    return null
  }
}

export function parseCookingEval(
  raw: string,
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  method = '',
): CookingEvalResult {
  const fb = fallbackCookingEval(mains, seasonings, method)
  const parsed = extractLooseJson(raw)
  if (!parsed) return fb
  const dcNum = Number(parsed.dc)
  return {
    dc: Number.isFinite(dcNum) ? Math.max(8, Math.min(22, Math.round(dcNum))) : fb.dc,
    verdict: typeof parsed.verdict === 'string' && parsed.verdict.trim() ? parsed.verdict.trim().slice(0, 80) : fb.verdict,
    dishHint: typeof parsed.dishHint === 'string' && parsed.dishHint.trim() ? parsed.dishHint.trim().slice(0, 24) : fb.dishHint,
    missingSeasoning: typeof parsed.missingSeasoning === 'boolean' ? parsed.missingSeasoning : fb.missingSeasoning,
    chaosStew: typeof parsed.chaosStew === 'boolean' ? parsed.chaosStew : fb.chaosStew,
    fromAi: true,
  }
}

/** 依主角烹飪專精調整最終 DC */
export function adjustedCookingDc(
  cook: Character,
  evalInfo: CookingEvalResult,
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  fromPrivateRecipe = false,
): { dc: number; notes: string[] } {
  let dc = evalInfo.dc
  const notes: string[] = []
  if (evalInfo.missingSeasoning && hasLifePerk(cook, 'cook_50_nosalt')) {
    dc -= 2
    notes.push('無鹽知味 DC -2')
  }
  const kinds = new Set([...mains.map((x) => x.name), ...seasonings.map((x) => x.name)]).size
  if (evalInfo.chaosStew && kinds <= 5 && hasLifePerk(cook, 'cook_150_stew')) {
    dc -= 3
    notes.push('雜燴有方 DC -3')
  }
  if (fromPrivateRecipe && hasLifePerk(cook, 'cook_300_master')) {
    dc -= 2
    notes.push('食神之手復刻 DC -2')
  }
  return { dc: Math.max(6, dc), notes }
}

/** Step 2：執行 D20 烹飪檢定（吃熟練度加值、150/250 優勢、專精修正與平底鍋三輪風味骰表現） */
export function rollCookingCheck(
  state: GameState,
  cook: Character,
  dc: number,
  opts: { fromPrivateRecipe?: boolean; forcedNatural?: number; panSummary?: PanCookingSummary } = {},
): CookingRollOutcome {
  const lv = lifeSkillLevel(cook, 'cooking')
  const parts: { label: string; value: number }[] = []
  const lifeB = lifeCheckBonus(lv)
  if (lifeB > 0) parts.push({ label: '烹飪熟練', value: lifeB })
  const dexMod = Math.trunc(mod(attrOf(cook, 'dex')) / 3)
  if (dexMod !== 0) parts.push({ label: '靈巧手藝', value: dexMod })
  if (opts.fromPrivateRecipe && hasLifePerk(cook, 'cook_200_book')) {
    parts.push({ label: '私房收錄', value: 2 })
  }
  if (opts.panSummary && opts.panSummary.rollBonus !== 0) {
    parts.push({ label: `平底鍋${opts.panSummary.roundsCompleted}輪風味火候`, value: opts.panSummary.rollBonus })
  }
  const bonus = parts.reduce((s, p) => s + p.value, 0)
  const advantage = lifeHasAdvantage(lv, dc)
  let natural: number
  let naturals: number[] | undefined
  if (opts.forcedNatural !== undefined) {
    natural = Math.max(1, Math.min(20, Math.round(opts.forcedNatural)))
  } else if (advantage) {
    const [a, b] = withRng(state, (rng) => [roll(rng, '1d20').total, roll(rng, '1d20').total] as const)
    naturals = [a, b]
    natural = Math.max(a, b)
  } else {
    natural = withRng(state, (rng) => roll(rng, '1d20').total)
  }
  const total = natural + bonus
  let degree: Degree
  if (natural === 20 || total >= dc + 8) degree = 'critical'
  else if (natural === 1 || total <= dc - 6) degree = 'fumble'
  else if (total >= dc) degree = 'success'
  else if (total >= dc - 3) degree = 'partial'
  else degree = 'fail'
  // 依平底鍋三輪表現封頂（例如出了糊鍋、或只炒一輪倉促起鍋，成菜品質一定不會太好）
  if (opts.panSummary?.degreeCap) {
    degree = clampDegreeByCap(degree, opts.panSummary.degreeCap)
  }
  return { dc, natural, ...(naturals ? { naturals } : {}), advantage, bonus, parts, total, degree }
}

/** Step 3：構造給 AI 依骰果與平底鍋操作表現命名出菜與選效的 Prompt */
export function buildCookingResultPrompt(
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  method: string,
  evalInfo: CookingEvalResult,
  rollInfo: CookingRollOutcome,
  allowSecondMod: boolean,
  panSummary?: PanCookingSummary,
): { system: string; user: string } {
  const degreeLabel: Record<Degree, string> = {
    critical: '大成功（色香味俱全的佳餚／絕品）',
    success: '成功（美味可口、火候恰當）',
    partial: '部分成功（能吃但帶有趣味小瑕疵，例如「忘了加鹽的番茄炒蛋」「鍋邊微焦卻香得要命的蒜香銀魚」）',
    fail: '失敗（沒做好，糊鍋或火候失誤但勉強果腹）',
    fumble: '大失敗（徹底黑暗料理，菜名要好笑有畫面感）',
  }
  const roundDetail = panSummary
    ? panSummary.rounds.map((r) => `第${r.round}輪[${r.faces.map((f) => FLAVOR_FACES[f].name).join('+')}]`)
    : []
  const top3Detail = panSummary
    ? panSummary.top3.map((t, i) => `第${i + 1}多:${t.meta.name}×${t.count}（${i === 0 ? '權重最高主導菜系' : '輔助風味'}）`)
    : []
  return {
    system: `你是奇幻冒險 RPG《埃隆迪亞大陸》的烹飪大師裁判。玩家剛在平底鐵鍋上完成三輪最多九顆風味骰的烹飪與最終 D20 檢定，請結合「下鍋主材 + 調料 + 九骰取前三多配對（第一多權重最高，如猛火最多就是爆炒；若糊鍋擠進前三多則此菜一定糊鍋且同時帶正面增益＋糊鍋 DEBUFF）+ 擲骰成敗」，順理成章起出極有畫面感的菜名與生動風味點評，並從允許的效果池挑選契合食材語意的長休前增益（數值上限與糊鍋 DEBUFF 由程式嚴格把關，你只挑合理方向）。
規則：
- 菜名要生動有畫面感、緊扣第一多主導風味與糊鍋情況（例：猛火第一多 →「猛火爆炒蒜香五花」；糊鍋進前三但其他風味優秀 →「鍋邊微焦卻香得要命的蒜香銀魚」；鮮味第一多 →「極鮮濃汁蘑菇燉牛腩」；糊鍋第一多 →「冒黑煙的焦炭炒蛋」；僅投 3 顆骰倉促起鍋 →「倉促一輪半生青菜」）。
- course 填 "main"（主菜）或 "side"（湯飲／甜點）。
- 允許的效果鍵值：
  * temp_hp：整數（臨時生命值，適合肉類／骨湯／蛋奶等紮實食物）
  * combat_mod：{ "key": "hit"|"evade"|"save"|"damage"|"dr"|"initiative"|"crit", "value": 1 }
  ${allowSecondMod ? '* combat_mod_2：大成功且專精達標可再選 1 條不同 key 的次要戰鬥微修' : ''}
  * check_attr："str"|"dex"|"int"|"fai"|"cha"|"all"（下次長休前對應屬性檢定 +1）
  * lust_max：0.1～0.2（僅在投入媚腺／催情／奇異淫魔素材且成功時才填，平時省略）
只輸出合法 JSON：
{"name":"菜名（≤22字）","desc":"色香味與試吃點評（≤65字）","course":"main","temp_hp":6,"combat_mod":{"key":"hit","value":1},"check_attr":"str"}`,
    user: JSON.stringify({
      主材: mains.map((x) => `${x.name}×${x.qty}`),
      調料: seasonings.map((x) => `${x.name}×${x.qty}`),
      做法: method.trim() || '平底鐵鍋自由烹炒',
      評審點評: evalInfo.verdict,
      ...(panSummary ? {
        累計投骰: `${panSummary.totalDiceRolled} / 9 顆（${panSummary.roundsCompleted} 輪）`,
        各輪明細: roundDetail,
        前三多配對: top3Detail,
        糊鍋進前三必糊: panSummary.isScorchedTop3,
        操作表現標籤: panSummary.performanceTags,
      } : {}),
      檢定結果: `${degreeLabel[rollInfo.degree]}（骰值 ${rollInfo.total} / DC ${rollInfo.dc}）`,
    }),
  }
}

/** 無 AI 時本地出菜兜底（緊扣九骰前三多配對與糊鍋進前三鐵律！） */
export function fallbackCookingResult(
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  evalInfo: CookingEvalResult,
  rollInfo: CookingRollOutcome,
  panSummary?: PanCookingSummary,
): CookingAiEffectPick {
  const names = mains.map((x) => x.name).slice(0, 2)
  const baseDish = names.length >= 2 ? `${names[0]}炒${names[1]}` : `${names[0] ?? '鮮材'}小炒`
  const spiceTag = seasonings.some((x) => x.name.includes('蒜') || x.name.includes('蔥'))
    ? '蒜香'
    : seasonings.some((x) => x.name.includes('椒'))
      ? '椒香'
      : seasonings.some((x) => x.name.includes('蜜'))
        ? '蜜汁'
        : seasonings.some((x) => x.name.includes('奶油'))
          ? '奶香'
          : seasonings.some((x) => x.name.includes('酒'))
            ? '酒香'
            : ''
  const isSide = names.some((n) => n.includes('湯') || n.includes('茶') || n.includes('果') || n.includes('莓') || n.includes('派') || n.includes('乳'))
  const hasArouseLust = [...mains, ...seasonings].some((x) => isLustArouseItem(x.name))
  const hasStaminaLust = [...mains, ...seasonings].some((x) => isLustStaminaItem(x.name))
  const hasLust = hasArouseLust || hasStaminaLust
  const course: 'main' | 'side' = isSide ? 'side' : 'main'

  // 1. 糊鍋擠進前三多 → 一定糊鍋（保留正面風味增益，同時必帶糊鍋 DEBUFF！）
  if (panSummary?.isScorchedTop3) {
    if (panSummary.primaryFace === 6) {
      return {
        name: `徹底糊鍋焦黑${baseDish}`.slice(0, 22),
        desc: '糊鍋骰高居第一多！黑煙從鍋蓋縫直冒，雖然還留著幾分肉香但吃下去胃裡肯定發堵。',
        course,
        temp_hp: 4,
        combat_mod: { key: 'damage', value: 1 },
      }
    }
    const leadStyle = FLAVOR_FACES[panSummary.primaryFace].styleTitle
    return {
      name: `鍋邊糊焦卻帶香的${spiceTag}${names[0] ?? baseDish}`.slice(0, 22),
      desc: `雖以「${leadStyle}」為主調香得勾人，但糊鍋擠進了前三配對，鍋底發焦吃後難免略微反胃。`,
      course,
      temp_hp: 5,
      combat_mod: { key: panSummary.isFierceDominant ? 'damage' : 'hit', value: 1 },
    }
  }

  // 2. 第一多主導風味（非糊鍋）決定菜系前綴
  if (panSummary) {
    if (panSummary.totalDiceRolled <= 3 && rollInfo.degree !== 'fumble') {
      return {
        name: `倉促一輪・偏淡${baseDish}`.slice(0, 22),
        desc: '只投了 3 顆骰子就急著起鍋，火候與味道都沒完全展開，只能勉強墊個肚子。',
        course,
        temp_hp: 3,
      }
    }
    if (panSummary.isFierceDominant && (rollInfo.degree === 'critical' || rollInfo.degree === 'success')) {
      return {
        name: `${rollInfo.degree === 'critical' ? '絕品・' : ''}猛火爆炒${spiceTag}${baseDish}`.slice(0, 22),
        desc: '猛火高居第一多！旺火鎖汁、焦香四溢，鍋氣直衝鼻尖，吃一口熱血沸騰！',
        course,
        temp_hp: rollInfo.degree === 'critical' ? 10 : 7,
        combat_mod: { key: 'damage', value: 1 },
        ...(rollInfo.degree === 'critical' ? { check_attr: 'str' as AttrId } : {}),
        ...(hasLust ? { lust_max: 0.18 } : {}),
      }
    }
    const stylePrefix = panSummary.primaryFace === 2
      ? '秘香'
      : panSummary.primaryFace === 3
        ? '滑炒'
        : panSummary.primaryFace === 4
          ? '濃鮮'
          : '慢煨'
    if (rollInfo.degree === 'critical') {
      return {
        name: `絕品・${stylePrefix}${spiceTag}${baseDish}`.slice(0, 22),
        desc: `九骰前三配對渾然天成，以「${FLAVOR_FACES[panSummary.primaryFace].styleTitle}」主導，揭蓋瞬間滿室生香！`,
        course,
        temp_hp: 10,
        combat_mod: { key: 'hit', value: 1 },
        check_attr: 'str',
        ...(hasLust ? { lust_max: 0.2 } : {}),
      }
    }
    if (rollInfo.degree === 'success') {
      return {
        name: `${stylePrefix}${spiceTag}${baseDish}`.slice(0, 22),
        desc: `以「${FLAVOR_FACES[panSummary.primaryFace].styleTitle}」為主調，火候拿捏穩妥，吃完整個人暖融融的。`,
        course,
        temp_hp: panSummary.fullNineDice ? 6 : 5,
        combat_mod: { key: 'dr', value: 1 },
        ...(hasLust ? { lust_max: 0.15 } : {}),
      }
    }
  }

  if (rollInfo.degree === 'critical') {
    return {
      name: `絕品・${spiceTag}${baseDish}`.slice(0, 22),
      desc: '火候與調味渾然天成，剛揭開鐵鍋蓋便蒸騰出誘人香氣，令人食指大動。',
      course,
      temp_hp: 10,
      combat_mod: { key: 'hit', value: 1 },
      check_attr: 'str',
      ...(hasLust ? { lust_max: 0.2 } : {}),
    }
  }
  if (rollInfo.degree === 'success') {
    return {
      name: `${spiceTag ? spiceTag : '家常'}${baseDish}`.slice(0, 22),
      desc: '火候恰到好處、鹹淡適中，吃完整個人暖融融的。',
      course,
      temp_hp: 6,
      combat_mod: { key: 'dr', value: 1 },
      ...(hasLust ? { lust_max: 0.15 } : {}),
    }
  }
  if (rollInfo.degree === 'partial') {
    const prefix = evalInfo.missingSeasoning
      ? '忘了放鹽的'
      : evalInfo.chaosStew
        ? '賣相古怪的'
        : '收汁微焦的'
    return {
      name: `${prefix}${spiceTag}${baseDish}`.slice(0, 22),
      desc: evalInfo.missingSeasoning
        ? '味道淡得像白開水，但好歹熟透了，勉強能填肚子。'
        : '火候稍微過頭了一點，賣相一般但還能入口。',
      course,
      temp_hp: 3,
    }
  }
  if (rollInfo.degree === 'fail') {
    return {
      name: `焦糊的${baseDish}`.slice(0, 22),
      desc: '鍋底焦成一團，味道一言難盡，只夠勉強充飢。',
      course,
    }
  }
  return {
    name: `冒紫煙的黑暗亂燉`,
    desc: '散發出令冒險者落淚的奇異氣味，吃下去恐怕會反胃好一陣子。',
    course,
  }
}

function hashText(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0
  return h.toString(36)
}

/** 嚴格按食材檔位、成敗、九骰前三配對與烹飪熟練度鉗制出合法的遊戲現有 ConditionDef */
export function buildSanitizedDishCondition(
  cook: Character,
  pick: CookingAiEffectPick,
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  degree: Degree,
  panSummary?: PanCookingSummary,
): { id?: string; def?: ConditionDef; course: 'main' | 'side' } {
  const course: 'main' | 'side' = pick.course === 'side' ? 'side' : 'main'
  const lv = lifeSkillLevel(cook, 'cooking')
  const tier = estimateIngredientTier(mains, seasonings)
  const hasSteady = hasLifePerk(cook, 'cook_100_steady')
  const hasBoost = hasLifePerk(cook, 'cook_250_boost')
  const hasDual = hasLifePerk(cook, 'cook_250_dual')
  const hasMaster = hasLifePerk(cook, 'cook_300_master')
  const group = course === 'side' && hasDual ? 'meal_side' : 'meal'

  // 糊鍋鐵律：只要「糊鍋」排進前三大風味之一，吃下這道菜一定同時帶有「正面增益 ＋ 糊鍋 DEBUFF」！
  if (panSummary?.isScorchedTop3) {
    const severe = panSummary.primaryFace === 6
    const posHp = Math.max(2, Math.min(severe ? 4 : 6, Math.round(Number(pick.temp_hp) || (severe ? 3 : 5))))
    const posMods: Mods = {}
    if (pick.combat_mod && ALLOWED_COMBAT_MOD_KEYS.has(pick.combat_mod.key)) {
      posMods[pick.combat_mod.key as keyof Mods] = 1
    } else {
      posMods[panSummary.isFierceDominant ? 'damage' : 'dr'] = 1
    }
    const penalty = severe ? 2 : 1
    const modLabel: Record<string, string> = { hit: '命中', evade: '迴避', save: '豁免', damage: '武器傷害', dr: '減傷', initiative: '先攻', crit: '暴擊閾值' }
    const modDesc = Object.entries(posMods).map(([k, v]) => `戰鬥${modLabel[k] ?? k} +${v}`).join('；')
    const desc = `每場戰鬥開始獲得 ${posHp} 點臨時生命${modDesc ? `；${modDesc}` : ''}；【糊鍋反胃 DEBUFF】下次長休前所有檢定 -${penalty}；持續至下次長休前`
    const id = `cook_cond_scorch_${hashText(`${pick.name}:${posHp}:${penalty}:${Date.now()}`)}`
    const def: ConditionDef = {
      name: `糊鍋餐・${pick.name.slice(0, 10)}`,
      desc,
      clears: 'long_rest',
      group,
      rank: 8 + tier,
      combat_temp_hp: posHp,
      combat_mods: posMods,
      check_penalty: penalty,
    }
    return { id, def, course }
  }

  if (degree === 'fail') return { course }

  // 大失敗：搞笑輕微負面狀態（仍掛在現有 ConditionDef）
  if (degree === 'fumble') {
    const id = `cook_cond_bad_${hashText(`${pick.name}:${Date.now()}`)}`
    const def: ConditionDef = {
      name: `反胃（${pick.name.slice(0, 10)}）`,
      desc: '吃下失敗的黑暗料理，下次長休前所有檢定 -1。',
      check_penalty: 1,
      clears: 'long_rest',
      group: 'meal_bad',
      rank: 1,
    }
    return { id, def, course }
  }

  // 有效成敗檔位（火候穩手讓 partial 拿 success 數值）
  const effDegree: 'critical' | 'success' | 'partial' =
    degree === 'critical' ? 'critical' : degree === 'success' || (degree === 'partial' && hasSteady) ? 'success' : 'partial'

  const passiveHp = lv >= 300 ? 2 : lv >= 150 ? 1 : 0
  const perkHp = hasBoost ? 2 : 0
  const maxTempHp = effDegree === 'critical'
    ? Math.min(14, 4 + tier * 2 + passiveHp + perkHp)
    : effDegree === 'success'
      ? Math.min(11, 2 + Math.round(tier * 1.6) + passiveHp + perkHp)
      : Math.min(5, 2 + Math.floor(tier * 0.7))

  const tempHp = Math.max(
    effDegree === 'critical' && hasMaster ? maxTempHp : 2,
    Math.min(maxTempHp, Math.round(Number(pick.temp_hp) || Math.round(maxTempHp * 0.8))),
  )

  const combatMods: Mods = {}
  const applyMod = (m?: { key: string; value: number }) => {
    if (!m || !ALLOWED_COMBAT_MOD_KEYS.has(m.key)) return
    const cap = m.key === 'initiative' && effDegree === 'critical' ? 2 : 1
    const v = Math.max(1, Math.min(cap, Math.round(Number(m.value) || 1)))
    combatMods[m.key as keyof Mods] = v
  }
  if (effDegree === 'success' || effDegree === 'critical') {
    applyMod(pick.combat_mod)
    if (effDegree === 'critical' && (hasBoost || hasMaster)) {
      applyMod(pick.combat_mod_2)
    }
  }

  let checkPenalty: number | undefined
  let checkAttrs: AttrId[] | undefined
  if ((effDegree === 'critical' || (effDegree === 'success' && tier >= 3)) && pick.check_attr) {
    checkPenalty = -1
    if (pick.check_attr !== 'all' && (ATTR_IDS as readonly string[]).includes(pick.check_attr)) {
      checkAttrs = [pick.check_attr as AttrId]
    }
  }

  const hasArouseLustMat = [...mains, ...seasonings].some((x) => isLustArouseItem(x.name))
  const hasStaminaLustMat = [...mains, ...seasonings].some((x) => isLustStaminaItem(x.name))
  let lustMax: number | undefined
  if (hasStaminaLustMat && (effDegree === 'success' || effDegree === 'critical')) {
    lustMax = effDegree === 'critical' ? 0.2 : 0.15
  } else if (hasArouseLustMat && (effDegree === 'success' || effDegree === 'critical' || effDegree === 'partial')) {
    // 催情料理：降低戰鬥慾望上限（更易升溫發情）或若 AI 明確指定壯陽正值則取保守值
    lustMax = Number(pick.lust_max) > 0 && !hasArouseLustMat
      ? Math.min(0.2, Math.max(0.1, Math.round(Number(pick.lust_max) * 20) / 20))
      : -0.15
  } else if ((hasArouseLustMat || hasStaminaLustMat) && Number(pick.lust_max) > 0) {
    lustMax = Math.min(0.2, Math.max(0.1, Math.round(Number(pick.lust_max) * 20) / 20))
  }

  const descParts: string[] = [`每場戰鬥開始獲得 ${tempHp} 點臨時生命`]
  const modLabel: Record<string, string> = { hit: '命中', evade: '迴避', save: '豁免', damage: '武器傷害', dr: '減傷', initiative: '先攻', crit: '暴擊閾值' }
  for (const [k, v] of Object.entries(combatMods)) {
    if (v) descParts.push(`戰鬥${modLabel[k] ?? k} +${v}`)
  }
  if (checkPenalty) {
    const attrLabel: Record<AttrId, string> = { str: '力量', dex: '靈巧', int: '智力', fai: '信仰', cha: '魅力' }
    descParts.push(`${checkAttrs ? checkAttrs.map((a) => attrLabel[a]).join('／') : '全屬性'}檢定 +1`)
  }
  if (lustMax) {
    const pct = Math.round(Math.abs(lustMax) * 100)
    descParts.push(lustMax > 0 ? `抗慾穩心・戰鬥慾望上限 +${pct}%` : `桃粉催情・戰鬥慾望上限 -${pct}%（更易升溫）`)
  }
  descParts.push('持續至下次長休前')

  const rank = (effDegree === 'critical' ? 30 : effDegree === 'success' ? 20 : 10) + tier
  const id = `cook_cond_${hashText(`${pick.name}:${tempHp}:${JSON.stringify(combatMods)}:${checkAttrs?.join(',') ?? ''}:${rank}`)}`
  const def: ConditionDef = {
    name: `飽餐・${pick.name.slice(0, 12)}`,
    desc: descParts.join('；'),
    clears: 'long_rest',
    group,
    rank,
    combat_temp_hp: tempHp,
    ...(Object.keys(combatMods).length ? { combat_mods: combatMods } : {}),
    ...(checkPenalty ? { check_penalty: checkPenalty, ...(checkAttrs ? { check_attrs: checkAttrs } : {}) } : {}),
    ...(lustMax ? { combat_lust_max: lustMax } : {}),
  }
  return { id, def, course }
}

/** 結算一次自由烹飪：扣除食材（與酒館借灶柴火費）、生成料理物品與 ConditionDef、入包、發烹飪熟練度與報告 */
export function finalizeFreeCooking(
  state: GameState,
  cook: Character,
  mains: CookingIngredientPick[],
  seasonings: CookingIngredientPick[],
  evalInfo: CookingEvalResult,
  rollInfo: CookingRollOutcome,
  aiRawOrPick: string | CookingAiEffectPick,
  opts: { panSummary?: PanCookingSummary; venueFeeCc?: number } = {},
): CookingFinalResult {
  const allInputs = [...mains, ...seasonings].filter((x) => x.qty > 0)
  if (!mains.some((x) => x.qty > 0)) throw new Error('至少要投入 1 份主料才能開火烹飪')
  for (const x of allInputs) {
    if (stockHere(state, x.name) < x.qty) throw new Error(`${x.name} 數量不夠（需要 ${x.qty}）`)
  }
  const feeCc = Math.max(0, Math.floor(opts.venueFeeCc ?? 0))
  if (feeCc > 0 && state.money_cc < feeCc) {
    throw new Error(`借用酒館後廚灶台需要 ${feeCc} 白鸛柴火費，目前白鸛不足`)
  }
  if (feeCc > 0) state.money_cc -= feeCc

  let pick: CookingAiEffectPick
  if (typeof aiRawOrPick === 'string') {
    const parsed = extractLooseJson(aiRawOrPick)
    const fb = fallbackCookingResult(mains, seasonings, evalInfo, rollInfo, opts.panSummary)
    pick = parsed
      ? {
          name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 22) : fb.name,
          desc: typeof parsed.desc === 'string' && parsed.desc.trim() ? parsed.desc.trim().slice(0, 100) : fb.desc,
          course: parsed.course === 'side' ? 'side' : 'main',
          ...(parsed.temp_hp !== undefined ? { temp_hp: Number(parsed.temp_hp) } : {}),
          ...(parsed.combat_mod && typeof parsed.combat_mod === 'object' ? { combat_mod: parsed.combat_mod as CookingAiEffectPick['combat_mod'] } : {}),
          ...(parsed.combat_mod_2 && typeof parsed.combat_mod_2 === 'object' ? { combat_mod_2: parsed.combat_mod_2 as CookingAiEffectPick['combat_mod_2'] } : {}),
          ...(typeof parsed.check_attr === 'string' ? { check_attr: parsed.check_attr as CookingAiEffectPick['check_attr'] } : {}),
          ...(parsed.lust_max !== undefined ? { lust_max: Number(parsed.lust_max) } : {}),
        }
      : fb
  } else {
    pick = aiRawOrPick
  }

  const extraNotes: string[] = []
  const failed = rollInfo.degree === 'fail' || rollInfo.degree === 'fumble'
  const keepHalf = failed && hasLifePerk(cook, 'cook_200_save')

  // 扣除食材（耐損保材在失敗時保留 50% 主料）
  const lostList: { name: string; qty: number }[] = []
  for (const x of mains) {
    const spend = keepHalf ? Math.max(1, Math.floor(x.qty * 0.5)) : x.qty
    pullFromHome(state, x.name, spend)
    removeItem(state.inventory, x.name, spend)
    lostList.push({ name: x.name, qty: spend })
  }
  for (const x of seasonings) {
    pullFromHome(state, x.name, x.qty)
    removeItem(state.inventory, x.name, x.qty)
    lostList.push({ name: x.name, qty: x.qty })
  }
  if (keepHalf) extraNotes.push('耐損保材保留了一半主料並補出 1 份乾糧')

  // 計算產出份數
  const totalMainQty = mains.reduce((s, x) => s + x.qty, 0)
  let qty = 1
  if (!failed && totalMainQty >= 3 && hasLifePerk(cook, 'cook_150_pot')) {
    qty = Math.max(qty, state.party.length)
    extraNotes.push(`大鍋分餐產出 ${qty} 份`)
  }
  if ((rollInfo.degree === 'success' || rollInfo.degree === 'critical') && hasLifePerk(cook, 'cook_50_extra') && withRng(state, (rng) => rng.chance(0.25))) {
    qty += 1
    extraNotes.push('省火巧炊額外多出 1 份')
  }

  const { id: condId, def: condDef, course } = buildSanitizedDishCondition(cook, pick, mains, seasonings, rollInfo.degree, opts.panSummary)
  if (condId && condDef) {
    state.cookedConditions ??= {}
    state.cookedConditions[condId] = condDef
    syncCookedConditions(state.cookedConditions)
  }

  // 確保菜名不與系統內建物品重名（若重名則保留自創版本加括號區分）
  let dishName = pick.name.trim() || '自由料理'
  const existingBuiltin = itemDef(dishName)
  if (existingBuiltin && !state.inventions?.[dishName]) {
    dishName = `${dishName}（手作）`
  }

  const tier = estimateIngredientTier(mains, seasonings)
  const price = Math.max(4, Math.round(tier * 14 * (rollInfo.degree === 'critical' ? 1.4 : rollInfo.degree === 'success' ? 1 : 0.6)))
  const hasArouseLust = [...mains, ...seasonings].some((x) => isLustArouseItem(x.name))
  const hasStaminaLust = [...mains, ...seasonings].some((x) => isLustStaminaItem(x.name))
  const lewdOnEat: Partial<Record<LewdKey, number>> | undefined = !failed && hasArouseLust
    ? { lewdness: rollInfo.degree === 'critical' ? 3 : 2, sensitivity: rollInfo.degree === 'critical' ? 3 : 2 }
    : !failed && hasStaminaLust
      ? { endurance: rollInfo.degree === 'critical' ? 3 : 2 }
      : undefined
  const lewdText = lewdOnEat
    ? `；食用時${Object.entries(lewdOnEat).map(([k, v]) => `${lewdName(k as LewdKey)} +${v}`).join('、')}`
    : ''
  const itemSpec: ItemDef = {
    name: dishName,
    category: 'food',
    price_cc: price,
    tags: ['free_cooked', course === 'side' ? 'meal_side' : 'meal_main', ...(hasArouseLust || hasStaminaLust ? ['lust_cooked'] : [])],
    ...(hasArouseLust || hasStaminaLust ? { adult: true } : {}),
    desc: `${pick.desc}${condDef ? `（${condDef.desc}${lewdText}）` : lewdText ? `（${lewdText.slice(1)}）` : ''}`,
    ...((condId || lewdOnEat) ? { use: { ...(condId ? { condition: condId } : {}), ...(lewdOnEat ? { lewd: lewdOnEat } : {}) } } : {}),
  }
  state.inventions ??= {}
  state.inventions[dishName] = itemSpec
  setSaveItems(Object.values(state.inventions))

  addItem(state.inventory, dishName, qty)
  const gainedItems: { name: string; qty: number; owner: 'pc' }[] = [{ name: dishName, qty, owner: 'pc' }]
  if (keepHalf) {
    addItem(state.inventory, '乾糧', 1)
    gainedItems.push({ name: '乾糧', qty: 1, owner: 'pc' })
  }

  // 發放烹飪熟練度（不論成敗都有成長，大成功／高檔食材給更多）
  const baseXpMap: Record<Degree, number> = { critical: 85, success: 60, partial: 42, fail: 28, fumble: 20 }
  const xpRes = gainLifeSkillXp(cook, 'cooking', Math.round((baseXpMap[rollInfo.degree] ?? 35) * (0.8 + tier * 0.25)), { actionTier: tier })

  const hours = Math.max(0.3, Math.round((0.5 * (1 - Math.min(0.15, lifeSkillLevel(cook, 'cooking') * 0.0005))) * 10) / 10)
  const start = { ...state.time }
  const end = addHours(start, hours)
  state.time = end
  const loc = locationById(state.location)
  const timeline: TimelineEntry[] = []
  let seq = 1
  if (opts.panSummary) {
    const pan = opts.panSummary
    const stageName: Record<1 | 2 | 3, string> = {
      1: '第 1 輪下鍋主材',
      2: '第 2 輪追加主材',
      3: '第 3 輪終段撒調料',
    }
    for (const r of pan.rounds) {
      const ingText = r.ingredients?.length ? `放入【${r.ingredients.join('、')}】` : stageName[r.round]
      const facesStr = r.faces.map((f) => `${FLAVOR_FACES[f].emoji}${FLAVOR_FACES[f].name}`).join('・')
      const scorchHint = r.scorchCount >= 2
        ? '（雙重糊鍋警報！）'
        : r.scorchCount === 1
          ? '（冒出 1 顆糊鍋骰）'
          : ''
      timeline.push({
        seq: seq++,
        time: start,
        round: r.round,
        actor: cook.id,
        action: `${stageName[r.round]}：${ingText}，擲出風味骰 [${facesStr}]${scorchHint} — ${r.roundNote}`,
        result: r.scorchCount >= 2 ? 'fumble' : r.scorchCount === 1 ? 'partial' : 'success',
      })
      for (const rr of r.rerolls ?? []) {
        const fromMeta = FLAVOR_FACES[rr.from]
        const toMeta = FLAVOR_FACES[rr.to]
        timeline.push({
          seq: seq++,
          time: start,
          round: r.round,
          actor: cook.id,
          action: `廚藝救火重投：第 ${rr.slot + 1} 顆骰子由 ${fromMeta.emoji}${fromMeta.name} 改投為 ${toMeta.emoji}${toMeta.name}`,
          result: toMeta.isBad ? 'fail' : fromMeta.isBad ? 'critical' : 'success',
        })
      }
    }
    const top3Text = pan.top3.map((t, i) => `第${i + 1}多 ${t.meta.emoji}${t.meta.name}×${t.count}`).join('、')
    const primaryMeta = FLAVOR_FACES[pan.primaryFace]
    timeline.push({
      seq: seq++,
      time: start,
      actor: cook.id,
      action: `蓋鍋蒸騰彙總（共 ${pan.totalDiceRolled} 顆風味骰）：${top3Text}；主導風格【${primaryMeta.styleTitle}】${pan.isScorchedTop3 ? '；💀 糊鍋擠進前三多，整鍋炒糊帶焦苦減益！' : '；未糊鍋，火候收汁到位'}`,
      result: pan.isScorchedTop3 ? 'fumble' : pan.fullNineDice ? 'critical' : 'success',
    })
  }
  timeline.push({
    seq: seq++,
    time: start,
    actor: cook.id,
    action: `自由烹飪檢定（${mains.map((x) => `${x.name}×${x.qty}`).join('、')}${seasonings.length ? `＋${seasonings.map((x) => x.name).join('、')}` : ''}）`,
    roll: {
      dice: rollInfo.advantage ? '2d20kh1' : '1d20',
      value: rollInfo.total,
      dc: rollInfo.dc,
      natural: rollInfo.natural,
      ...(rollInfo.naturals ? { naturals: rollInfo.naturals } : {}),
      parts: rollInfo.parts,
    },
    result: rollInfo.degree === 'critical' ? 'critical' : rollInfo.degree === 'success' ? 'success' : rollInfo.degree === 'partial' ? 'partial' : rollInfo.degree === 'fumble' ? 'fumble' : 'fail',
  })

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start, end },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・平底鍋烹飪` },
    party: [],
    timeline,
    outcome: {
      result: failed ? 'failure' : 'success',
      summary: `${cook.name}開火烹調，做出了【${dishName}】×${qty}！${pick.desc}${condDef ? ` 食用效果：${condDef.desc}。` : ''}${extraNotes.length ? `（${extraNotes.join('；')}）` : ''} 烹飪熟練度 +${xpRes.gainedXp} EXP${xpRes.leveledUp ? `（升至 ${xpRes.afterLevel}）` : ''}。`,
      tags: ['烹飪', '生活技藝', ...(opts.panSummary?.isScorchedTop3 ? ['糊鍋'] : [])],
    },
    changes: {
      items_lost: lostList,
      items_gained: gainedItems,
    },
  }
  const committed = commitReport(state, report)
  return {
    dishName,
    desc: pick.desc,
    qty,
    course,
    conditionId: condId,
    conditionDef: condDef,
    evalInfo,
    rollInfo,
    xpGained: xpRes.gainedXp,
    levelBefore: xpRes.beforeLevel,
    levelAfter: xpRes.afterLevel,
    unlockedMilestones: xpRes.unlockedMilestones,
    extraNotes,
    report: committed,
  }
}

/** 收錄私房食譜（需烹飪 Lv.200「私房收錄」） */
export function savePrivateCookingRecipe(
  state: GameState,
  cook: Character,
  recipe: { name: string; mains: CookingIngredientPick[]; seasonings: CookingIngredientPick[]; method?: string; desc?: string; sampleConditionId?: string },
): { ok: true } | { ok: false; reason: string } {
  if (!hasLifePerk(cook, 'cook_200_book')) return { ok: false, reason: '需要烹飪 Lv.200 專精「私房收錄」' }
  state.privateCookingRecipes ??= []
  if (state.privateCookingRecipes.some((r) => r.name === recipe.name)) return { ok: false, reason: '這道私房食譜已經收錄過了' }
  state.privateCookingRecipes.push({
    id: `pr_${hashText(`${recipe.name}:${Date.now()}`)}`,
    name: recipe.name,
    mains: recipe.mains.map((x) => ({ ...x })),
    seasonings: recipe.seasonings.map((x) => ({ ...x })),
    ...(recipe.method ? { method: recipe.method } : {}),
    ...(recipe.desc ? { desc: recipe.desc } : {}),
    ...(recipe.sampleConditionId ? { sampleConditionId: recipe.sampleConditionId } : {}),
  })
  return { ok: true }
}

/** 在探索、戰前部署或長休前直接食用背包裡的料理（效果走現有 ConditionDef 並持續至下次長休前） */
export function eatMealItem(state: GameState, itemName: string, targetId?: string): { ok: true; text: string } | { ok: false; reason: string } {
  const inv = state.inventory.find((i) => i.name === itemName && i.qty > 0)
  if (!inv) return { ok: false, reason: `行囊裡沒有「${itemName}」` }
  const def = itemDef(itemName)
  if (!def || def.category !== 'food') return { ok: false, reason: `「${itemName}」不是可食用的料理` }
  const member = state.party.find((m) => m.id === (targetId ?? pcOf(state).id)) ?? pcOf(state)
  const condId = def.use?.condition
  const lewdNotes: string[] = []
  if (def.use?.lewd) {
    for (const [k, delta] of Object.entries(def.use.lewd)) {
      if (!delta) continue
      const applied = addLewd(state, member, k as LewdKey, delta)
      if (applied) lewdNotes.push(`${lewdName(k as LewdKey)} ${applied > 0 ? '+' : ''}${applied}`)
    }
  }
  const lewdSuffix = lewdNotes.length ? ` 體內湧起異樣悸動（${lewdNotes.join('、')}）！` : ''
  if (condId && companionRules.conditions[condId]) {
    const cond = companionRules.conditions[condId]!
    // 主餐組允許用新料理替換同組舊狀態（避免玩家做了新菜吃不進去）
    if (cond.group === 'meal' || cond.group === 'meal_side') {
      member.status = member.status.filter((s) => companionRules.conditions[s]?.group !== cond.group)
    }
    gainCondition(member, condId)
    // 若處於戰前部署中（combat.phase === 'deploy'），同步把該料理的臨時生命直接加到戰鬥棋子上！
    if (state.combat?.phase === 'deploy' && cond.combat_temp_hp) {
      const comb = state.combat.combatants.find((c) => c.id === member.id)
      if (comb) comb.tempHp = Math.max(comb.tempHp, cond.combat_temp_hp)
    }
    removeItem(state.inventory, itemName, 1)
    return { ok: true, text: `${member.name}享用了【${itemName}】，獲得「${cond.name}」（${cond.desc}）。${lewdSuffix}` }
  }
  removeItem(state.inventory, itemName, 1)
  return { ok: true, text: `${member.name}吃下了【${itemName}】，填飽了肚子。${lewdSuffix}` }
}

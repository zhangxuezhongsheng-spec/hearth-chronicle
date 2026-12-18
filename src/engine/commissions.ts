// 城鎮活人 NPC「臨時委託（Temporary Commissions）」核心引擎
//
// 設計要點：
// 1. 在城市內（旅店／自宅／奴房）或所屬城市近郊長休時，刷新本城的臨時委託（小村 3–4、城鎮 4–6、王都大城 6–8）。
// 2. 覆蓋本城所有類型 NPC：固定駐守 NPC + 特殊具名 NPC + 流動居民（冒險者／平民／貴族）。
// 3. 委託形式「一切皆有可能」：買魚竿／釣魚／採買／打造／調解鄰里矛盾／口才說服／偷竊／驅趕／調查／隱秘雇凶暗殺等。
// 4. 隱秘型委託（visibility: 'hidden'，例如雇凶殺人、偷竊）初見只會欲言又止敷衍，須玩家主動詢問並過檢定才吐露真意。
// 5. 鐵律：特殊具名 NPC 與劇情保護角色絕不可被選為暗殺／擊殺目標！

import { attrName, itemDef, itemRules, locationById, namedNpcById, regionById, type AttrId } from './data'
import { addHours, commitReport, newReportId, player, removeItem } from './state'
import { snapshot } from './character'
import { currentArea } from './grid'
import { formatMoney } from './money'
import { pcOf } from './party'
import { Rng } from './rng'
import { hashString, npcKind, npcRecord, npcTitle } from './npcs'
import { isGuarded } from './population'
import { PROFESSION_DEFS, resolveNpcProfession } from './npcProfessions'
import { addMemory, ensureRelationship, setAffinity } from './social'
import type { Prompt } from '../narrator/prompt'
import type {
  CommissionCategory,
  CommissionRisk,
  GameState,
  NpcRecord,
  Report,
  TemporaryCommission,
} from './types'

export const MAX_ACTIVE_COMMISSIONS = 6
const MAX_HISTORY_COMMISSIONS = 24

export const COMMISSION_CATEGORY_NAME: Record<CommissionCategory, string> = {
  buy: '代買置辦',
  gather: '採集漁獵',
  craft: '委託製作',
  mediate: '調解糾紛',
  persuade: '口才斡旋',
  steal: '暗中竊取',
  intimidate: '威嚇驅趕',
  investigate: '打聽追查',
  assassinate: '隱秘暗殺',
  custom: '特別請託',
}

/** 依據委託現況自動推導一句明確可執行的「當前目標／下一步指引」 */
export function deriveDefaultObjective(c: Pick<
  TemporaryCommission,
  'status' | 'category' | 'giverName' | 'targetNpcName' | 'targetItem' | 'targetQty' | 'questItemName' | 'brief'
>): string {
  if (c.status === 'ready') {
    return `條件已達成——回去找「${c.giverName}」交付並回報結果。`
  }
  if (c.targetItem) {
    return `籌集「${c.targetItem}」×${c.targetQty ?? 1}（商店採買、釣魚採集或打造皆可），再帶回交給「${c.giverName}」。`
  }
  if (c.targetNpcName && c.questItemName) {
    return `先去找「${c.targetNpcName}」，設法取得「${c.questItemName}」後再回去向「${c.giverName}」覆命。`
  }
  if (c.category === 'assassinate' && c.targetNpcName) {
    return `找到「${c.targetNpcName}」並相機行事（暗殺、正面解決、探聽內情或假死交易皆可），完事後回去向「${c.giverName}」覆命。`
  }
  if (c.targetNpcName) {
    return `找到「${c.targetNpcName}」當面交涉處理，辦妥後再回去向「${c.giverName}」覆命。`
  }
  if (c.questItemName) {
    return `設法取得「${c.questItemName}」，再帶回交給「${c.giverName}」。`
  }
  return c.brief
}

/** 取得該臨時委託應顯示的當前明確指引（優先採用隨劇情更新的 currentObjective） */
export function commissionCurrentObjective(c: TemporaryCommission): string {
  const cur = c.currentObjective?.trim()
  return cur || deriveDefaultObjective(c)
}

export const COMMISSION_RISK_LABEL: Record<CommissionRisk, string> = {
  trivial: '日常小事',
  normal: '城中瑣務',
  shady: '見不得光',
  deadly: '刀口舔血',
}
export const COMMISSION_RISK_NAME = COMMISSION_RISK_LABEL

/**
 * 判斷某位 NPC 是否屬於「不可作為暗殺／擊殺目標」的特殊／重要保護人物：
 * - data/world/npcs.json 中的具名特殊 NPC
 * - 受 isGuarded(id, 'attack') 保護的要員／城主／神殿主教等
 * - 固定建築店主／駐守看管者／當前隊友／俘虜
 */
export function isSpecialProtectedNpc(state: GameState, rec: NpcRecord | undefined): boolean {
  if (!rec) return true
  if (namedNpcById(rec.id)) return true
  if (isGuarded(rec.id, 'attack')) return true
  if (rec.keeper || rec.facilityStaff || rec.stationed || rec.fixed) return true
  if (state.party.some((m) => m.id === rec.id)) return true
  if (state.captives?.npcs.includes(rec.id)) return true
  return false
}

/** 依城鎮規模決定每次長休刷新的臨時委託數量 [min, max] */
export function commissionCountForLocation(locId: string): [number, number] {
  let type = 'town'
  try {
    type = locationById(locId).type
  } catch {
    return [4, 6]
  }
  if (type === 'capital' || type === 'city') return [6, 8]
  if (type === 'village' || type === 'outpost') return [3, 4]
  return [4, 6]
}

/** 依風險檔位與玩家等級鎖定每條臨時委託的合理獎勵上限（防 AI 通脹刷錢） */
export function computeRewardBudget(level: number, risk: CommissionRisk): TemporaryCommission['rewardBudget'] {
  const lv = Math.max(1, level)
  if (risk === 'trivial') return { moneyMax: 25 + lv * 15, xpMax: 20 + lv * 10, affinityMax: 12 }
  if (risk === 'normal') return { moneyMax: 55 + lv * 28, xpMax: 35 + lv * 18, affinityMax: 18 }
  if (risk === 'shady') return { moneyMax: 100 + lv * 45, xpMax: 55 + lv * 26, affinityMax: 22 }
  return { moneyMax: 180 + lv * 70, xpMax: 85 + lv * 38, affinityMax: 26 }
}

/** 收集某座城市內所有存活、未入隊、未暫離、未在俘虜名單中的 NPC，並依固定／特殊／流動分池 */
function collectCityNpcPools(state: GameState, locId: string): {
  stationed: NpcRecord[]
  special: NpcRecord[]
  roaming: NpcRecord[]
  all: NpcRecord[]
} {
  const partyIds = new Set(state.party.map((m) => m.id))
  const captiveIds = new Set(state.captives?.npcs ?? [])
  const rosterSet = new Set(state.rosters?.[locId]?.members ?? [])
  const seen = new Set<string>()
  const stationed: NpcRecord[] = []
  const special: NpcRecord[] = []
  const roaming: NpcRecord[] = []

  const consider = (rec: NpcRecord | undefined) => {
    if (!rec || seen.has(rec.id)) return
    if (rec.dead || partyIds.has(rec.id) || captiveIds.has(rec.id)) return
    if (rec.awayUntilDay && state.time.day <= rec.awayUntilDay) return
    if (rec.tags?.includes('slave') && !rec.stationed && !rec.keeper) return
    const inTown = rec.location === locId
      || rosterSet.has(rec.id)
      || rec.fixed?.area.startsWith(`${locId}/`)
      || rec.stationAnchor?.area.startsWith(`${locId}/`)
      || rec.haunts?.some((h) => h.location === locId && h.zone !== 'dungeon')
    if (!inTown) return
    seen.add(rec.id)
    if (rec.stationed || rec.keeper || rec.facilityStaff || (rec.fixed && rec.profession === 'soldier')) {
      stationed.push(rec)
    } else if (namedNpcById(rec.id)) {
      special.push(rec)
    } else {
      roaming.push(rec)
    }
  }

  for (const id of rosterSet) consider(npcRecord(state, id))
  for (const rec of Object.values(state.npcs ?? {})) consider(rec)

  return { stationed, special, roaming, all: [...stationed, ...special, ...roaming] }
}

/** 取得背包中某物品的總數量 */
function countInventoryItem(state: GameState, itemName: string): number {
  let n = 0
  for (const it of state.inventory) {
    if (it.name === itemName) n += it.qty
  }
  return n
}

/** 清理某臨時委託的專屬任務信物（防止背包殘留） */
export function cleanupCommissionQuestItems(state: GameState, commissionId: string): void {
  state.inventory = state.inventory.filter((it) => it.questCommissionId !== commissionId)
}

/** 動態給玩家發放或回收一個臨時委託專屬任務信物（防刷錢，不可賣商店） */
export function grantCommissionQuestItem(state: GameState, commissionId: string, itemName: string, qty = 1): boolean {
  const clean = itemName.trim().slice(0, 24)
  if (!clean) return false
  if (qty > 0) {
    const existing = state.inventory.find((i) => i.name === clean && i.questCommissionId === commissionId)
    if (existing) existing.qty = Math.min(10, existing.qty + qty)
    else state.inventory.push({ name: clean, qty: Math.min(10, qty), questCommissionId: commissionId })
    return true
  }
  if (qty < 0) {
    const idx = state.inventory.findIndex((i) => i.name === clean && i.questCommissionId === commissionId)
    if (idx >= 0) {
      state.inventory[idx]!.qty += qty
      if (state.inventory[idx]!.qty <= 0) state.inventory.splice(idx, 1)
      return true
    }
    if (countInventoryItem(state, clean) > 0) {
      removeItem(state.inventory, clean, Math.min(-qty, countInventoryItem(state, clean)))
      return true
    }
  }
  return false
}

/** 挑出本城可用的真實商品／食材名稱作為規則兜底 */
function pickRealItem(rng: Rng, candidates: readonly string[]): string {
  const existing = candidates.filter((n) => !!itemDef(n))
  if (existing.length) return rng.pick(existing)
  const fallback = itemRules.items.find((i) => i.category === 'food' || i.category === 'material')
  return fallback?.name ?? '乾糧'
}

/** 離線／首刷立即可用的職業×心情規則骨架生成器（AI 連線後會進一步深度潤飾創意） */
function buildFallbackCommission(
  state: GameState,
  locId: string,
  giver: NpcRecord,
  neighbors: readonly NpcRecord[],
  rng: Rng,
  seq: number,
): TemporaryCommission {
  const pcLv = player(state).level
  const prof = resolveNpcProfession(giver)
  const day = state.time.day
  const id = `comm_${locId}_${day}_${seq}_${hashString(`${giver.id}@${day}#${seq}`).toString(36).slice(0, 5)}`
  const otherNpcs = neighbors.filter((n) => n.id !== giver.id && !n.dead)
  const killableTargets = otherNpcs.filter((n) => !isSpecialProtectedNpc(state, n))
  const anyTarget = otherNpcs.length ? rng.pick(otherNpcs) : undefined
  const killTarget = killableTargets.length ? rng.pick(killableTargets) : undefined

  const make = (spec: {
    category: CommissionCategory
    risk: CommissionRisk
    visibility: 'direct' | 'hidden'
    mood: string
    title: string
    brief: string
    pitch: string
    targetNpc?: NpcRecord
    targetItem?: string
    targetQty?: number
    questItemName?: string
    revealCheck?: { attr: AttrId; dc: number; tell: string; surfaceLine: string }
    days?: number
  }): TemporaryCommission => ({
    id,
    location: locId,
    giverId: giver.id,
    giverName: giver.name,
    createdDay: day,
    expireDay: day + (spec.days ?? 2),
    category: spec.category,
    risk: spec.risk,
    status: 'offered',
    visibility: spec.visibility,
    ...(spec.revealCheck ? { revealCheck: { ...spec.revealCheck, attempts: 0 } } : {}),
    mood: spec.mood,
    title: spec.title,
    brief: spec.brief,
    currentObjective: deriveDefaultObjective({
      status: 'offered',
      category: spec.category,
      giverName: giver.name,
      targetNpcName: spec.targetNpc?.name,
      targetItem: spec.targetItem,
      targetQty: spec.targetQty,
      questItemName: spec.questItemName,
      brief: spec.brief,
    }),
    pitch: spec.pitch,
    ...(spec.targetNpc ? { targetNpcId: spec.targetNpc.id, targetNpcName: spec.targetNpc.name } : {}),
    ...(spec.targetItem ? { targetItem: spec.targetItem, targetQty: spec.targetQty ?? 1 } : {}),
    ...(spec.questItemName ? { questItemName: spec.questItemName } : {}),
    rewardBudget: computeRewardBudget(pcLv, spec.risk),
    progressNotes: [],
  })

  // 依職業優先匹配最地道鮮活的請託（漁夫、獵人、鐵匠、攤主、貴族、冒險者、衛兵等）
  const roll = rng.next()

  if (prof === 'fisher') {
    if (roll < 0.5) {
      const fish = pickRealItem(rng, ['銀鱗河鱒', '鮮活河魚', '河蝦', '飽滿岸礁蟹肉', '鹽漬魚乾'])
      return make({
        category: 'gather', risk: 'trivial', visibility: 'direct',
        mood: '看著空蕩蕩的魚簍發愁',
        title: `替${giver.name}弄幾條鮮魚`,
        brief: `幫忙設法弄來 ${fish} × 2（自己去買、釣魚或換來都行）。`,
        pitch: `唉，今天水勢怪得很，一整上午都沒咬鉤……旅人，你能幫我弄兩份「${fish}」嗎？酒館那邊等著要呢，報酬絕不虧待！`,
        targetItem: fish, targetQty: 2,
      })
    }
    return make({
      category: 'buy', risk: 'trivial', visibility: 'direct',
      mood: '急著修補斷掉的釣竿',
      title: `幫${giver.name}添置釣具`,
      brief: '幫他去商鋪或鐵匠處弄來一把結實的新釣竿或繩索組件，也可以靠手藝幫他修好。',
      pitch: '剛才拉到一條大魚，把我的老魚竿給扯斷了！我走不開身，能麻煩你替我找份「結實的釣魚竿」或合用材料來嗎？',
      questItemName: '新置釣魚竿',
    })
  }

  if (prof === 'hunter' || prof === 'farmer' || prof === 'cook' || prof === 'stall_vendor') {
    if (roll < 0.45) {
      const item = pickRealItem(rng, ['新鮮番茄', '香草束', '野豬肉', '蜂蜜', '麥酒', '清心茶', '乾糧'])
      return make({
        category: 'buy', risk: 'trivial', visibility: 'direct',
        mood: '手頭正忙得抽不開身',
        title: `替${giver.name}採買${item}`,
        brief: `替對方設法買來或籌集「${item}」× 2，帶回來交付。`,
        pitch: `我這兒實在走不開！要是你順路，能不能幫我帶兩份「${item}」過來？錢和跑腿費我一併算給你。`,
        targetItem: item, targetQty: 2,
      })
    }
  }

  // 隱秘高危委託池：雇凶暗殺（嚴格避開特殊具名 NPC！）、暗中偷竊、查黑料
  if (killTarget && roll > 0.80) {
    return make({
      category: 'assassinate', risk: 'deadly', visibility: 'hidden',
      mood: '神色陰鬱、眼底壓著一團火氣',
      title: `${giver.name}的密約：除掉${killTarget.name}`,
      brief: `${giver.name}暗中請託除掉城裡的「${killTarget.name}」（暗殺、正面解決、假死騙過或反手舉報，皆由你決定）。`,
      pitch: `既然你嘴夠嚴、膽子也夠大……城裡那個叫「${killTarget.name}」的傢伙手裡捏著我的命門，還逼得我走投無路。幫我徹底讓他閉嘴，帶個憑證回來，賞錢少不了你的。`,
      targetNpc: killTarget,
      questItemName: `${killTarget.name}的隨身信物`,
      revealCheck: {
        attr: 'cha', dc: 12,
        tell: `${giver.name}眉頭緊鎖，目光幾次飄向街角又飛快收回，顯然藏著見不得光的煩心事。`,
        surfaceLine: '沒、沒什麼大事……就是最近夜裡老睡不踏實，讓你見笑了。',
      },
      days: 3,
    })
  }

  if (anyTarget && roll > 0.62) {
    return make({
      category: 'steal', risk: 'shady', visibility: 'hidden',
      mood: '左右張望、顯得焦躁不安',
      title: `從${anyTarget.name}處拿回私物`,
      brief: `設法從「${anyTarget.name}」身上或住處拿回「被扣留的私密字據」（偷竊、說服、花錢贖回皆可）。`,
      pitch: `小聲點……「${anyTarget.name}」扣了我一份極要緊的字據，不肯還我。你若是手腳俐落，或者能讓他交出來，我重重酬謝！`,
      targetNpc: anyTarget,
      questItemName: '被扣留的私密字據',
      revealCheck: {
        attr: 'int', dc: 11,
        tell: `${giver.name}正不停摩挲著空錢袋，見你走近便慌忙把一張皺紙塞回袖口。`,
        surfaceLine: '只是點私人的小麻煩罷了，不好意思勞煩外人插手……',
      },
      days: 3,
    })
  }

  if (anyTarget && roll > 0.35) {
    const isMediate = rng.next() < 0.55
    if (isMediate) {
      return make({
        category: 'mediate', risk: 'normal', visibility: 'direct',
        mood: '一臉憋屈又拉不下臉',
        title: `替${giver.name}向${anyTarget.name}斡旋`,
        brief: `找到城裡的「${anyTarget.name}」，用口才、人情或任何方式化解兩人之間的隔閡與誤會。`,
        pitch: `我跟「${anyTarget.name}」前幾天鬧得太僵，現在見面就冒火，可有些事不說開大家都不好過……你口才好，能幫我跑一趟說和說和嗎？`,
        targetNpc: anyTarget,
      })
    }
    return make({
      category: 'persuade', risk: 'normal', visibility: 'direct',
      mood: '對欠帳／僵局頗感頭疼',
      title: `幫${giver.name}說服${anyTarget.name}`,
      brief: `找到「${anyTarget.name}」，設法說服對方履行約定或了結糾紛（勸說、談判、威嚇、代墊皆可）。`,
      pitch: `「${anyTarget.name}」答應我的事拖了好幾天一直裝糊塗！我要是自己去肯定吵起來，能不能請你出面幫我敲定這件事？`,
      targetNpc: anyTarget,
    })
  }

  // 通用趣味／打聽／置辦委託
  const profLabel = prof !== 'adventurer' ? PROFESSION_DEFS[prof].label : npcTitle(giver)
  const sampleItem = pickRealItem(rng, ['治療藥水', '麥酒', '清心茶', '新鮮番茄', '精鐵錠', '乾糧'])
  return make({
    category: 'investigate', risk: 'normal', visibility: rng.next() < 0.35 ? 'hidden' : 'direct',
    mood: `正為${profLabel}生計上的怪事犯嘀咕`,
    title: `替${giver.name}打聽一樁蹊蹺事`,
    brief: `在城內或近郊幫忙打聽近來影響${giver.name}的傳聞，或者順路幫他帶回一份「${sampleItem}」並回報線索。`,
    pitch: `最近城裡有幾句古怪風聲讓我心裡毛毛的，加上手頭缺份「${sampleItem}」，你見多識廣，能不能幫我探探虛實？`,
    targetItem: sampleItem, targetQty: 1,
    ...(rng.next() < 0.35
      ? {
          revealCheck: {
            attr: 'cha', dc: 11,
            tell: `${giver.name}欲言又止地看著你，像是在衡量你值不值得託付心裡話。`,
            surfaceLine: '噢，沒事沒事，大概只是我多心了吧……',
          },
        }
      : {}),
  })
}

/**
 * 在城市內或所屬城市近郊長休時，刷新本城市的臨時委託池。
 * - 保留玩家「已接取 / 待交付」且未過期的委託；
 * - 洗掉未接取的舊委託，從本城固定／特殊／流動三類 NPC 中抽出新一批活人委託；
 * - 立即寫入離線規則骨架，隨後可由呼叫方非同步交給 AI 單次批量深度出題替換。
 */
export function refreshCityCommissions(
  state: GameState,
  locId: string,
  opts?: { force?: boolean },
): TemporaryCommission[] {
  const day = state.time.day
  const existing = (state.commissions ??= [])
  const refreshMap = (state.commissionRefreshDay ??= {})

  // 1) 過期清理：已接取超期標為 failed 並回收信物；未接取的舊本城委託全部洗牌退場
  const kept: TemporaryCommission[] = []
  const activeGiverIds = new Set<string>()
  for (const c of existing) {
    if (c.status === 'accepted' || c.status === 'ready') {
      if (day > c.expireDay) {
        c.status = 'failed'
        c.resolution = '超過期限未能完成，對方已另作打算。'
        cleanupCommissionQuestItems(state, c.id)
        kept.push(c)
      } else {
        activeGiverIds.add(c.giverId)
        kept.push(c)
      }
      continue
    }
    if (c.status === 'completed' || c.status === 'failed' || c.status === 'betrayed') {
      kept.push(c)
      continue
    }
    // offered / revealed：保留「白鸛月報整月鎖保委託」與「其他城市尚未過期」的，本城一般委託隨長休換新！
    const isNewspaperPinned = c.source === 'newspaper' && day <= c.expireDay
    if ((isNewspaperPinned || c.location !== locId) && day <= c.expireDay) {
      if (isNewspaperPinned && c.location === locId) activeGiverIds.add(c.giverId)
      kept.push(c)
    }
  }

  // 控制歷史歸檔長度
  const history = kept.filter((c) => c.status === 'completed' || c.status === 'failed' || c.status === 'betrayed')
  const nonHistory = kept.filter((c) => c.status !== 'completed' && c.status !== 'failed' && c.status !== 'betrayed')
  const trimmedHistory = history.slice(-MAX_HISTORY_COMMISSIONS)

  // 若同日非強制且已有本城新委託，直接同步物理進度返回
  if (!opts?.force && refreshMap[locId] === day && nonHistory.some((c) => c.location === locId && (c.status === 'offered' || c.status === 'revealed'))) {
    state.commissions = [...nonHistory, ...trimmedHistory]
    syncCommissionPhysicalProgress(state)
    return nonHistory.filter((c) => c.location === locId && (c.status === 'offered' || c.status === 'revealed'))
  }

  const pools = collectCityNpcPools(state, locId)
  const rng = new Rng(hashString(`comm@${state.seed}@${locId}@${day}@${state.time.hour}`))
  const [minN, maxN] = commissionCountForLocation(locId)
  const targetCount = Math.min(pools.all.length, rng.int(minN, maxN))

  const shuffle = <T,>(arr: readonly T[]): T[] => {
    const copy = [...arr]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = rng.int(0, i)
      const t = copy[i]!; copy[i] = copy[j]!; copy[j] = t
    }
    return copy
  }

  const elig = (list: NpcRecord[]) => shuffle(list.filter((r) => !activeGiverIds.has(r.id)))
  const stPool = elig(pools.stationed)
  const spPool = elig(pools.special)
  const rmPool = elig(pools.roaming)

  const picked: NpcRecord[] = []
  const takeFrom = (pool: NpcRecord[], n: number) => {
    while (n > 0 && pool.length > 0 && picked.length < targetCount) {
      const one = pool.shift()!
      if (!picked.some((x) => x.id === one.id)) {
        picked.push(one)
        n--
      }
    }
  }

  // 保證固定、特殊、流動三類 NPC 都有登場機會
  takeFrom(stPool, Math.min(2, Math.max(1, Math.floor(targetCount / 3))))
  takeFrom(spPool, Math.min(2, spPool.length > 0 ? 1 : 0))
  takeFrom(rmPool, targetCount - picked.length)
  // 若流動人數不足，從剩餘固定／特殊補齊
  takeFrom([...stPool, ...spPool], targetCount - picked.length)

  const created = picked.map((giver, idx) => buildFallbackCommission(state, locId, giver, pools.all, rng, idx))
  state.commissions = [...nonHistory, ...created, ...trimmedHistory]
  refreshMap[locId] = day
  syncCommissionPhysicalProgress(state)
  return created
}

/** 組裝單次批量輕量 AI 出題 Prompt（一次為本城 4～7 位 NPC 設計符合職業與心情的「臨時委託」） */
export function buildCommissionBatchPrompt(
  state: GameState,
  locId: string,
  targets: readonly TemporaryCommission[],
): Prompt | null {
  if (!targets.length) return null
  const loc = locationById(locId)
  const pools = collectCityNpcPools(state, locId)
  const neighbors = pools.all.slice(0, 14).map((n) => ({
    id: n.id,
    name: n.name,
    role: npcTitle(n),
    canBeAssassinated: !isSpecialProtectedNpc(state, n),
  }))
  const sampleItems = itemRules.items
    .filter((i) => i.category === 'food' || i.category === 'material' || i.category === 'consumable' || i.category === 'equipment')
    .slice(0, 28)
    .map((i) => i.name)

  const givers = targets.map((c) => {
    const rec = npcRecord(state, c.giverId)
    const rel = state.relationships?.[c.giverId]
    return {
      commissionId: c.id,
      npcId: c.giverId,
      name: c.giverName,
      role: rec ? npcTitle(rec) : '居民',
      profession: rec ? resolveNpcProfession(rec) : 'commoner',
      personality: rec?.personality ?? '',
      background: (rec?.background ?? '').slice(0, 90),
      affinityToPlayer: rel?.affinity ?? 0,
      relationNote: rel?.toPlayer ?? '',
    }
  })

  const system = [
    '你是奇幻沙盒 RPG《埃隆迪亞大陸》的活人世界導演。',
    '請替本次長休後被抽中的城鎮 NPC 設計「臨時委託」——核心精神是「一切皆有可能」，只要貼合他們的身分、職業與當下心情即可（例如：漁夫想買魚竿或釣幾條魚、找另一人調解矛盾、靠口才談判討債、暗中偷竊證物、威嚇惡棍、打聽怪聞、甚至隱秘地雇凶除掉某個普通仇家！）。',
    '嚴格規則：',
    '1. 只需要給出任務的大致要求與起心動念，不要把解法寫死，留給玩家自由發揮。',
    '2. 若委託見不得光（如 assassinate 暗殺、steal 偷竊、黑吃黑、私密把柄），visibility 必須填 "hidden"，並填寫 revealCheck（初見微動作 tell、先拿來敷衍的 surfaceLine、建議檢定屬性 attr 與 dc 10~15），玩家必須先主動詢問並過檢定套話，NPC 才會吐露 pitch！日常直白請託則 visibility 填 "direct"。',
    '3. 鐵律：只有 canBeAssassinated 為 true 的鄰居才可成為 assassinate 的 targetNpcId！特殊保護人物（canBeAssassinated: false）絕對不可作為暗殺目標（可作為調解／說服／送禮／打聽對象）。',
    '4. targetNpcId 若填寫，必須從提供的「城內鄰居名單」中挑選真實 id，不可自編 id。',
    '5. 僅輸出純 JSON：{"commissions":[{"commissionId":"…","category":"buy|gather|craft|mediate|persuade|steal|intimidate|investigate|assassinate|custom","risk":"trivial|normal|shady|deadly","visibility":"direct|hidden","mood":"≤18字當下心情","title":"≤14字精簡標題","brief":"≤55字大致要求","firstObjective":"≤60字明確的當前第一步指引（告訴玩家先找誰、去哪裡或準備什麼）","pitch":"≤90字NPC開口請託的原話","targetNpcId":"選填真實id","targetItem":"選填物品名","targetQty":1,"questItemName":"選填特殊任務信物名≤16字","revealCheck":{"attr":"cha|int|fai|dex|str","dc":12,"tell":"≤36字初見可疑神態","surfaceLine":"≤45字未套出話前的搪塞"}}]}',
  ].join('\n')

  const user = JSON.stringify({
    城鎮: loc.name,
    第幾天: state.time.day,
    主角等級: player(state).level,
    待出題委託人: givers,
    城內真實鄰居名單: neighbors,
    城內常見物品參考: sampleItems,
  })

  return { system, user }
}

const VALID_CATS = new Set<CommissionCategory>(['buy', 'gather', 'craft', 'mediate', 'persuade', 'steal', 'intimidate', 'investigate', 'assassinate', 'custom'])
const VALID_RISKS = new Set<CommissionRisk>(['trivial', 'normal', 'shady', 'deadly'])
const VALID_ATTRS = new Set<AttrId>(['str', 'dex', 'int', 'fai', 'cha'])

function parseJsonLoose(raw: string): Record<string, unknown> | null {
  const noThink = raw
    .replace(/<(think[\w-]*|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(think[\w-]*|thinking|reasoning)\b[^>]*>[\s\S]*$/i, '')
  const cleaned = noThink.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first < 0 || last <= first) return null
  try {
    const val = JSON.parse(cleaned.slice(first, last + 1))
    return val && typeof val === 'object' ? (val as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 將單次批量 AI 出題結果安全校驗並套用到 state.commissions（不覆蓋已被玩家接取的項目） */
export function applyCommissionBatchAi(state: GameState, locId: string, raw: string): number {
  const parsed = parseJsonLoose(raw)
  const list = Array.isArray(parsed?.commissions) ? parsed!.commissions : []
  if (!list.length || !state.commissions?.length) return 0
  const pcLv = player(state).level
  let applied = 0

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const x = item as Record<string, unknown>
    const cid = String(x.commissionId ?? '')
    const cur = state.commissions.find((c) => c.id === cid && c.location === locId && c.status === 'offered')
    if (!cur) continue

    let cat = VALID_CATS.has(x.category as CommissionCategory) ? (x.category as CommissionCategory) : cur.category
    let risk = VALID_RISKS.has(x.risk as CommissionRisk) ? (x.risk as CommissionRisk) : cur.risk
    let targetNpcId = typeof x.targetNpcId === 'string' && x.targetNpcId.trim() ? x.targetNpcId.trim() : undefined
    let targetRec = targetNpcId ? npcRecord(state, targetNpcId) : undefined
    if (!targetRec || targetRec.dead || targetRec.id === cur.giverId) {
      targetNpcId = undefined
      targetRec = undefined
    }

    // 鐵律護欄：特殊 NPC 與劇情保護角色絕不可作為暗殺目標！
    if (cat === 'assassinate' && (!targetRec || isSpecialProtectedNpc(state, targetRec))) {
      cat = 'persuade'
      if (risk === 'deadly') risk = 'shady'
    }

    const title = typeof x.title === 'string' && x.title.trim() ? x.title.trim().slice(0, 18) : cur.title
    const brief = typeof x.brief === 'string' && x.brief.trim() ? x.brief.trim().slice(0, 90) : cur.brief
    const pitch = typeof x.pitch === 'string' && x.pitch.trim() ? x.pitch.trim().slice(0, 140) : cur.pitch
    const mood = typeof x.mood === 'string' && x.mood.trim() ? x.mood.trim().slice(0, 24) : cur.mood
    const visibility: 'direct' | 'hidden' =
      cat === 'assassinate' || cat === 'steal' || x.visibility === 'hidden' ? 'hidden' : 'direct'

    cur.category = cat
    cur.risk = risk
    cur.visibility = visibility
    cur.mood = mood
    cur.title = title
    cur.brief = brief
    cur.pitch = pitch
    cur.rewardBudget = computeRewardBudget(pcLv, risk)
    cur.targetNpcId = targetNpcId
    cur.targetNpcName = targetRec?.name

    const rawItem = typeof x.targetItem === 'string' ? x.targetItem.trim().slice(0, 20) : ''
    if (rawItem && itemDef(rawItem)) {
      cur.targetItem = rawItem
      cur.targetQty = Math.max(1, Math.min(5, Math.round(Number(x.targetQty) || 1)))
    } else if (rawItem && !cur.questItemName) {
      // 若 AI 寫了一個非物品庫裡的具體物件（如「老魚竿」「秘信」），自動轉為專屬任務信物！
      cur.questItemName = rawItem
      delete cur.targetItem
      delete cur.targetQty
    } else {
      delete cur.targetItem
      delete cur.targetQty
    }

    if (typeof x.questItemName === 'string' && x.questItemName.trim()) {
      cur.questItemName = x.questItemName.trim().slice(0, 18)
    }

    const firstObj = typeof x.firstObjective === 'string' && x.firstObjective.trim()
      ? x.firstObjective.trim().slice(0, 90)
      : deriveDefaultObjective(cur)
    cur.currentObjective = firstObj

    if (visibility === 'hidden') {
      const rc = (x.revealCheck && typeof x.revealCheck === 'object') ? (x.revealCheck as Record<string, unknown>) : {}
      const rawAttr = String(rc.attr ?? 'cha').toLowerCase()
      const attr: AttrId = VALID_ATTRS.has(rawAttr as AttrId) ? (rawAttr as AttrId) : 'cha'
      const dc = Math.max(9, Math.min(17, Math.round(Number(rc.dc) || (cat === 'assassinate' ? 13 : 11))))
      const tell = typeof rc.tell === 'string' && rc.tell.trim()
        ? rc.tell.trim().slice(0, 48)
        : (cur.revealCheck?.tell ?? `${cur.giverName}神色閃躲，似乎藏著不願輕易說出口的心事。`)
      const surfaceLine = typeof rc.surfaceLine === 'string' && rc.surfaceLine.trim()
        ? rc.surfaceLine.trim().slice(0, 60)
        : (cur.revealCheck?.surfaceLine ?? '沒、沒什麼事，你別多想……')
      cur.revealCheck = { attr, dc, tell, surfaceLine, attempts: 0 }
    } else {
      delete cur.revealCheck
    }

    cur.aiGenerated = true
    applied++
  }
  return applied
}

export type CommissionBadge = 'offer' | 'ready' | 'active' | null

/** 查詢某 NPC 頭頂應顯示的臨時委託氣泡狀態：'offer'（白色!） / 'ready'（暖金?） / 'active' / null */
export function commissionBadgeForNpc(
  state: GameState | null | undefined,
  npcId: string,
): CommissionBadge {
  if (!state?.commissions?.length) return null
  const day = state.time.day
  let hasActive = false
  for (const c of state.commissions) {
    if (c.giverId !== npcId) continue
    if (c.status === 'ready') return 'ready'
    if ((c.status === 'offered' || c.status === 'revealed') && day <= c.expireDay) return 'offer'
    if (c.status === 'accepted' && day <= c.expireDay) hasActive = true
  }
  return hasActive ? 'active' : null
}

/** 取得某 NPC 作為委託人的當前活躍（未結案）臨時委託 */
export function npcGiverCommission(state: GameState | null | undefined, npcId: string): TemporaryCommission | undefined {
  if (!state?.commissions?.length) return undefined
  const day = state.time.day
  return state.commissions.find(
    (c) => c.giverId === npcId
      && (c.status === 'ready' || c.status === 'accepted' || ((c.status === 'offered' || c.status === 'revealed') && day <= c.expireDay)),
  )
}

/** 取得所有與某 NPC 相關（身為委託人或目標人物）的未結案臨時委託 */
export function commissionsInvolvingNpc(state: GameState | null | undefined, npcId: string): TemporaryCommission[] {
  if (!state?.commissions?.length) return []
  const day = state.time.day
  return state.commissions.filter(
    (c) => (c.giverId === npcId || c.targetNpcId === npcId)
      && (c.status === 'accepted' || c.status === 'ready' || ((c.status === 'offered' || c.status === 'revealed') && day <= c.expireDay)),
  )
}

/** 取得玩家當前所有進行中（accepted / ready）的臨時委託 */
export function activeCommissions(state: GameState | null | undefined): TemporaryCommission[] {
  return (state?.commissions ?? []).filter((c) => c.status === 'accepted' || c.status === 'ready')
}

/** 物理進度自動感知：買到指定物品／取得信物／戰棋擊殺目標 NPC 時自動推進為 ready（可交付） */
export function syncCommissionPhysicalProgress(state: GameState): TemporaryCommission[] {
  const newlyReady: TemporaryCommission[] = []
  if (!state.commissions?.length) return newlyReady
  for (const c of state.commissions) {
    if (c.status !== 'accepted') continue
    if (c.targetItem && countInventoryItem(state, c.targetItem) >= (c.targetQty ?? 1)) {
      c.status = 'ready'
      const note = `已備齊「${c.targetItem}」×${c.targetQty ?? 1}，可回去找${c.giverName}交付。`
      if (!c.progressNotes.includes(note)) c.progressNotes.push(note)
      c.currentObjective = `已備齊「${c.targetItem}」×${c.targetQty ?? 1}——回去找「${c.giverName}」交付並領取報酬。`
      newlyReady.push(c)
      continue
    }
    if (c.questItemName && state.inventory.some((i) => i.name === c.questItemName && i.qty > 0)) {
      c.status = 'ready'
      const note = `已取得「${c.questItemName}」，可回去找${c.giverName}交差。`
      if (!c.progressNotes.includes(note)) c.progressNotes.push(note)
      c.currentObjective = `已取得「${c.questItemName}」——回去找「${c.giverName}」交付並回報結果。`
      newlyReady.push(c)
      continue
    }
    if (c.category === 'assassinate' && c.targetNpcId) {
      const target = npcRecord(state, c.targetNpcId)
      if (target?.dead) {
        c.status = 'ready'
        const note = `${target.name}已被解決，可回去向${c.giverName}覆命領賞。`
        if (!c.progressNotes.includes(note)) c.progressNotes.push(note)
        c.currentObjective = `${target.name}已被解決——回去向「${c.giverName}」覆命並領取報酬。`
        newlyReady.push(c)
      }
    }
  }
  return newlyReady
}

export function revealCommission(state: GameState, commissionId: string, note?: string): TemporaryCommission | null {
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c || (c.status !== 'offered' && c.status !== 'revealed')) return null
  c.status = 'revealed'
  if (note && !c.progressNotes.includes(note)) c.progressNotes.push(note.slice(0, 80))
  return c
}

export function nudgeHiddenCommissionClue(state: GameState, commissionId: string): void {
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c?.revealCheck || c.status !== 'offered') return
  c.revealCheck.attempts = (c.revealCheck.attempts ?? 0) + 1
  c.revealCheck.dcBonus = Math.min(6, (c.revealCheck.dcBonus ?? 0) + 3)
}

/** 計算隱藏臨時委託的實際套話檢定 DC（若玩家讀過《白鸛月報》解鎖對應暗號，自動減免 3 點 DC） */
export function effectiveRevealDc(state: GameState, c: TemporaryCommission): number {
  const base = c.revealCheck?.dc ?? 12
  const bonus = c.revealCheck?.dcBonus ?? 0
  const codeReduction = state.worldNews?.knownCodePhrases?.[c.id] ? 3 : 0
  return Math.max(6, base - bonus - codeReduction)
}

export function acceptCommission(state: GameState, commissionId: string): { ok: true; commission: TemporaryCommission } | { ok: false; error: string } {
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c) return { ok: false, error: '找不到這份臨時委託' }
  if (c.status === 'accepted' || c.status === 'ready') return { ok: true, commission: c }
  if (c.status !== 'offered' && c.status !== 'revealed') return { ok: false, error: '這份臨時委託已經結束了' }
  if (c.visibility === 'hidden' && c.status !== 'revealed') {
    return { ok: false, error: '對方還沒對你吐露真正的心事，先試探套話吧' }
  }
  if (activeCommissions(state).length >= MAX_ACTIVE_COMMISSIONS) {
    return { ok: false, error: `同時最多接取 ${MAX_ACTIVE_COMMISSIONS} 條臨時委託，先完成或放棄一條吧` }
  }
  c.status = 'accepted'
  c.expireDay = Math.max(c.expireDay, state.time.day + 3)
  syncCommissionPhysicalProgress(state)
  return { ok: true, commission: c }
}

export interface CommissionProgressUpdate {
  /** 更新後的明確下一步目標指引（≤90字；將立即取代冒險筆記的「當前目標」） */
  nextObjective?: string
  /** 若劇情轉向另一位真實 NPC，同步改寫關聯目標人物（讓定位按鈕跟著指向新目標） */
  targetNpcId?: string
  /** 若對方提出新物品要求，同步更新需求物品或任務信物 */
  targetItem?: string
  targetQty?: number
  questItemName?: string
}

export function progressCommission(
  state: GameState,
  commissionId: string,
  note: string,
  markReady = false,
  update?: CommissionProgressUpdate,
): TemporaryCommission | null {
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c || (c.status !== 'accepted' && c.status !== 'ready')) return null
  const clean = note.trim().slice(0, 100)
  if (clean && !c.progressNotes.includes(clean)) {
    c.progressNotes.push(clean)
    if (c.progressNotes.length > 12) c.progressNotes = c.progressNotes.slice(-12)
  }

  let targetChanged = false
  if (update?.targetNpcId) {
    const rec = npcRecord(state, update.targetNpcId)
    if (rec && !rec.dead) {
      c.targetNpcId = rec.id
      c.targetNpcName = rec.name
      targetChanged = true
    }
  }
  if (update?.targetItem) {
    const cleanItem = update.targetItem.trim().slice(0, 20)
    if (cleanItem) {
      if (itemDef(cleanItem)) {
        c.targetItem = cleanItem
        c.targetQty = Math.max(1, Math.min(10, Math.round(update.targetQty ?? 1)))
      } else {
        c.questItemName = cleanItem
      }
      targetChanged = true
    }
  }
  if (update?.questItemName) {
    const cleanQuest = update.questItemName.trim().slice(0, 20)
    if (cleanQuest) {
      c.questItemName = cleanQuest
      targetChanged = true
    }
  }

  if (markReady) {
    c.status = 'ready'
  } else if (targetChanged && c.status === 'ready') {
    // 若新對話又提出了額外條件／新跑腿目標，將狀態拉回 accepted 等待完成新條件
    c.status = 'accepted'
  }

  const nextObj = update?.nextObjective?.trim().slice(0, 90)
  if (nextObj) {
    c.currentObjective = nextObj
  } else if (markReady) {
    c.currentObjective = `條件已達成（${clean || '事情已辦妥'}）——回去找「${c.giverName}」交付並領取報酬。`
  } else if (targetChanged) {
    c.currentObjective = deriveDefaultObjective(c)
  } else if (clean) {
    c.currentObjective = `${clean}（接著依此線索繼續推進或向「${c.giverName}」回報）`.slice(0, 90)
  }
  return c
}

export function completeCommission(
  state: GameState,
  commissionId: string,
  opts?: { money?: number; xp?: number; affinity?: number; resolution?: string; consumeItem?: boolean },
): { ok: true; money: number; xp: number; affinity: number; commission: TemporaryCommission } | { ok: false; error: string } {
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c) return { ok: false, error: '找不到這份臨時委託' }
  if (c.status === 'completed') return { ok: false, error: '這份臨時委託已經結算過了' }
  if (c.status !== 'accepted' && c.status !== 'ready') return { ok: false, error: '尚未接取這份臨時委託' }

  // 交付真實物品時自動從背包扣除（可選由 AI 控制，預設若有 targetItem 且背包夠就扣）
  if (opts?.consumeItem !== false && c.targetItem && countInventoryItem(state, c.targetItem) >= (c.targetQty ?? 1)) {
    removeItem(state.inventory, c.targetItem, c.targetQty ?? 1)
  }
  cleanupCommissionQuestItems(state, c.id)

  const money = Math.max(0, Math.min(c.rewardBudget.moneyMax, Math.round(opts?.money ?? Math.round(c.rewardBudget.moneyMax * 0.7))))
  const xp = Math.max(0, Math.min(c.rewardBudget.xpMax, Math.round(opts?.xp ?? Math.round(c.rewardBudget.xpMax * 0.7))))
  const affinity = Math.max(-c.rewardBudget.affinityMax, Math.min(c.rewardBudget.affinityMax, Math.round(opts?.affinity ?? Math.round(c.rewardBudget.affinityMax * 0.65))))

  if (money > 0) state.money_cc = Math.max(0, state.money_cc + money)
  if (xp > 0) {
    for (const m of state.party) {
      if (!m.status.includes('away')) m.xp += xp
    }
  }
  if (affinity !== 0) {
    const giverRec = npcRecord(state, c.giverId)
    const rel = ensureRelationship(state, giverRec ? { id: giverRec.id, name: giverRec.name } : { id: c.giverId, name: c.giverName })
    setAffinity(state, c.giverId, rel.affinity + affinity)
    addMemory(
      state,
      {
        time: { ...state.time },
        location: state.location,
        participants: ['pc', c.giverId],
        summary: `替${c.giverName}完成了臨時委託「${c.title}」${opts?.resolution ? `（${opts.resolution.slice(0, 40)}）` : ''}`,
        importance: 2,
        bondTag: 'trade',
      },
      { allowBetrayal: false, targetNpcIds: [c.giverId] },
    )
  }

  c.status = 'completed'
  c.resolution = (opts?.resolution?.trim() || '順利完成請託並拿到報酬。').slice(0, 120)
  return { ok: true, money, xp, affinity, commission: c }
}

export function failCommission(
  state: GameState,
  commissionId: string,
  reason?: string,
  betrayed = false,
): TemporaryCommission | null {
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c || c.status === 'completed' || c.status === 'failed' || c.status === 'betrayed') return null
  cleanupCommissionQuestItems(state, c.id)
  c.status = betrayed ? 'betrayed' : 'failed'
  c.resolution = (reason?.trim() || (betrayed ? '你反手出賣／舉報了委託人。' : '這份臨時委託未能完成。')).slice(0, 120)
  return c
}

/** 快捷交付（純數值結算版本，供單元測試或非報告路徑使用） */
export function quickTurnInCommission(state: GameState, commissionId: string) {
  syncCommissionPhysicalProgress(state)
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c || c.status !== 'ready') return { ok: false as const, error: '尚未達成交付條件' }
  return completeCommission(state, commissionId, {
    resolution: c.progressNotes.at(-1) || `順利辦妥「${c.title}」並交付給${c.giverName}。`,
  })
}

/**
 * 正式交付臨時委託並產出一份完整的冒險日誌報告（供 AI 寫出委託人當面回應、驗貨與給賞的完整對話正文！）。
 * 即使關閉 AI 也會寫入含角色語氣與報酬明細的對話摘要，不再靜默結束。
 */
export function turnInCommissionWithReport(
  state: GameState,
  commissionId: string,
  playerSay?: string,
): { ok: true; report: Report; money: number; xp: number; affinity: number; commission: TemporaryCommission } | { ok: false; error: string } {
  syncCommissionPhysicalProgress(state)
  const c = state.commissions?.find((x) => x.id === commissionId)
  if (!c || c.status !== 'ready') return { ok: false, error: '尚未達成交付條件' }

  const handedItems: { name: string; qty: number }[] = []
  if (c.targetItem && countInventoryItem(state, c.targetItem) >= (c.targetQty ?? 1)) {
    handedItems.push({ name: c.targetItem, qty: c.targetQty ?? 1 })
  }
  for (const inv of state.inventory) {
    if (inv.questCommissionId === c.id && inv.qty > 0) {
      handedItems.push({ name: inv.name, qty: inv.qty })
    }
  }

  const say = (playerSay ?? '').trim().slice(0, 180)
  const lastNote = c.progressNotes.at(-1)
  const res = completeCommission(state, commissionId, {
    resolution: say || lastNote || `順利辦妥「${c.title}」並向${c.giverName}覆命交付。`,
  })
  if (!res.ok) return res

  const loc = locationById(state.location)
  const pc = pcOf(state)
  const giverRec = npcRecord(state, c.giverId)
  const rel = state.relationships?.[c.giverId]
  const area = currentArea(state)
  const start = { ...state.time }
  const end = addHours(start, 0.25)

  const rewardParts: string[] = []
  if (res.money > 0) rewardParts.push(formatMoney(res.money))
  if (res.xp > 0) rewardParts.push(`經驗 +${res.xp}`)
  if (res.affinity !== 0) rewardParts.push(`${c.giverName}親密度 ${res.affinity > 0 ? `+${res.affinity}` : res.affinity}`)

  const handedText = handedItems.length
    ? `你拿出${handedItems.map((x) => `「${x.name}」×${x.qty}`).join('、')}交到${c.giverName}手中`
    : `你將「${c.title}」的辦理結果如實向${c.giverName}覆命`
  const sayLead = say ? `你對${c.giverName}說：「${say}」` : ''
  const offlineReply = c.risk === 'deadly' || c.risk === 'shady'
    ? `${c.giverName}壓低聲音反覆確認過後，長長鬆了口氣：「幹得乾淨俐落……這筆酬勞拿好，今天這件事天知地知你知我知。」`
    : `${c.giverName}眼睛一亮，連聲向你道謝：「太及時了，真是幫了我大忙！來，這是說好的謝禮，請務必收下！」`

  const focus: string[] = [
    `這是臨時委託「${c.title}」的正式交付與結案場景，請直接寫出主角回到委託人「${c.giverName}」面前交付／回報的完整對話正文`,
    `委託人資料：${c.giverName}（${giverRec ? `${npcTitle(giverRec)}，性格：${giverRec.personality}` : '城中居民'}；原先心情：${c.mood}${rel ? `；目前與主角關係：${rel.toPlayer}（好感 ${rel.affinity}）` : ''}）`,
    `最初請託：「${c.pitch}」（原要求：${c.brief}）`,
    ...(c.progressNotes.length ? [`途中完整經過與轉折：${c.progressNotes.join(' → ')}`] : []),
    ...(say ? [`主角交付時主動說的話：「${say}」`] : []),
    ...(handedItems.length ? [`這次當面交出的物品／信物：${handedItems.map((x) => `${x.name}×${x.qty}`).join('、')}`] : []),
    `已實際結算的報酬：${rewardParts.join('、') || '對方的誠摯致謝'}（請讓${c.giverName}在對話中依性格做出鮮活口語反應、驗貨或聽完經過，並親手把報酬交給主角，不要寫額外未結算的獎勵）`,
  ]

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'social',
    time: { start, end },
    location: { at: state.location, region: loc.region, scene: area.name },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    others: [{ id: c.giverId, name: c.giverName }],
    outcome: {
      result: 'success',
      summary: `【臨時委託交付】${sayLead}${handedText}。${offlineReply}${rewardParts.length ? `（獲得：${rewardParts.join('、')}）` : ''}`,
      tags: ['臨時委託', '交付結案'],
    },
    changes: {
      ...(res.money > 0 ? { money_cc: res.money } : {}),
      ...(res.xp > 0 ? { xp: state.party.filter((m) => !m.status.includes('away')).map((m) => ({ actor: m.id, amount: res.xp })) } : {}),
      ...(res.affinity !== 0 ? { affinity: [{ npc: c.giverId, delta: res.affinity, after: rel?.affinity ?? res.affinity, reason: `完成臨時委託「${c.title}」` }] } : {}),
      ...(handedItems.length ? { items_lost: handedItems } : {}),
    },
    narration: {
      pov: 'second_person',
      length: 'medium',
      ...(say ? { player_intent: say } : { player_intent: `向${c.giverName}交付臨時委託「${c.title}」並領取報酬` }),
      focus,
    },
    lore_keys: [loc.name, regionById(loc.region).name, c.giverName],
  }

  const committed = commitReport(state, report)
  return { ok: true, report: committed, money: res.money, xp: res.xp, affinity: res.affinity, commission: res.commission }
}

/** 給 AI 裁判組裝當前與對話對象相關的臨時委託上下文（含隱藏套話、動態目標指引、自由解題與暗殺失敗活人抉擇規則） */
export function buildCommissionJudgeContext(state: GameState, targetNpcId?: string, extraNpcIds: readonly string[] = []): string {
  syncCommissionPhysicalProgress(state)
  const focusIds = new Set<string>([
    ...(targetNpcId ? [targetNpcId] : []),
    ...extraNpcIds,
  ])
  const relevant = (state.commissions ?? []).filter((c) => {
    if (c.status === 'completed' || c.status === 'failed' || c.status === 'betrayed') return false
    if (c.status === 'accepted' || c.status === 'ready') return true
    return focusIds.has(c.giverId) || (!!c.targetNpcId && focusIds.has(c.targetNpcId))
  })
  if (!relevant.length) return ''

  const lines = relevant.map((c) => {
    const roleHint = targetNpcId === c.giverId
      ? '【本次對象正是委託人】'
      : targetNpcId && targetNpcId === c.targetNpcId
        ? '【本次對象正是委託目標人物！】'
        : ''
    const knownCode = state.worldNews?.knownCodePhrases?.[c.id]
    const effDc = effectiveRevealDc(state, c)
    const codeNote = knownCode ? `（玩家讀過《白鸛月報》已記下暗號「${knownCode}」，DC 自動減免 3 點！）` : ''
    const hiddenHint = c.visibility === 'hidden' && c.status === 'offered'
      ? `｜★隱藏委託（尚未吐露！建議檢定 ${attrName(c.revealCheck?.attr ?? 'cha')} DC ${effDc}${codeNote}；初見敷衍：「${c.revealCheck?.surfaceLine ?? ''}」；若玩家本次主動試探／套話達標，請在 world_ops 回傳 {"op":"commission_reveal","id":"${c.id}"} 並在正文讓對方壓低聲音說出真實請託！）`
      : ''
    const progress = c.progressNotes.length ? `｜已推進：${c.progressNotes.join('；')}` : ''
    const targetInfo = c.targetNpcId
      ? `｜關聯目標：${c.targetNpcName}（id: ${c.targetNpcId}，${isSpecialProtectedNpc(state, npcRecord(state, c.targetNpcId)) ? '特殊保護人物，不可擊殺' : '普通目標'}）`
      : ''
    const itemInfo = c.targetItem
      ? `｜需求物品：${c.targetItem}×${c.targetQty ?? 1}（背包現有 ${countInventoryItem(state, c.targetItem)}）`
      : c.questItemName
        ? `｜關鍵信物：${c.questItemName}`
        : ''
    return `- id: ${c.id}｜狀態: ${c.status}｜類型: ${COMMISSION_CATEGORY_NAME[c.category]}（${COMMISSION_RISK_LABEL[c.risk]}）｜委託人: ${c.giverName}（${c.giverId}）${roleHint}｜心情: ${c.mood}｜當前目標指引: ${commissionCurrentObjective(c)}｜最初要求: ${c.brief}｜請託原話: 「${c.pitch}」${targetInfo}${itemInfo}${progress}${hiddenHint}｜獎勵預算上限: ${c.rewardBudget.moneyMax}白鸛 / ${c.rewardBudget.xpMax}經驗`
  })

  return [
    '<temporary_commissions>',
    '以下是與本次行動相關的「臨時委託」（核心原則：一切皆有可能，允許玩家用任何合情合理的手段推進、變通、假死糊弄或反手舉報）：',
    ...lines,
    '【重要演繹、動態指引與活人抉擇規則】：',
    '1. 隱藏委託（status=offered 且為隱藏）：只有玩家主動詢問／套話且檢定成功以上才可回傳 commission_reveal 並說出真相；部分成功可透漏半句線索（不要完全揭露）；失敗則警覺否認。',
    '2. ★即時更新任務目標（極重要！）：只要本次對話或行動讓委託有了新進展，或者對方提出了「新的條件、額外要求、要去找另一人、先去買／拿某樣東西、假死交易、轉去舉報」等變化，**必須**在 world_ops 中回傳 commission_progress，並填寫清楚明確的 next_objective（告訴玩家下一步具體要找誰、去哪裡、做什麼；若改了目標人物或需求物品，也一併填 target_npc／target_item／target_qty），讓冒險筆記的「當前目標」即時跟進，絕不要停留在最初要求！',
    '3. 暗殺／襲擊判定：特殊保護人物絕不可被殺。對普通目標發起暗殺並擲骰成功以上時，可回傳 npc_kill；若暗殺失敗，對方也是活人——請依對方性格與處境自由決定：要麼拔刃反擊（回傳 start_combat 進入戰棋戰鬥），要麼驚魂未定／狡黠喊停並吐露背後前因後果、提出收買或假死交易（回傳 commission_progress 並填寫新的 next_objective，把最終抉擇交給玩家自己決定！）。',
    '4. 交付與結算：只要玩家用合情合理的方式達成了委託核心意圖並向委託人覆命，即可在正文寫出委託人的完整對話反應，同時在 world_ops 回傳 commission_complete 並指定合理報酬（不超過預算上限）；若玩家向守衛或他人反手舉報委託人，可回傳 commission_fail（帶 betrayed:true）與對應獎懲。',
    '</temporary_commissions>',
  ].join('\n')
}

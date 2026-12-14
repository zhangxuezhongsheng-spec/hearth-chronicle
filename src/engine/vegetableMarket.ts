// 街邊露天菜市場攤位引擎（提供平底鍋自由烹飪所需的全部新鮮主料與第三輪調料）

import { itemDef, locationById } from './data'
import { FARMERS, type FarmerId, type FoodKeeperId } from './farmerPortraits'
import { gainLifeSkillXp, hasLifePerk, lifeBuyDiscount, lifeSellBonus } from './lifeSkills'
import { pcOf } from './party'
import { addItem, commitReport, newReportId, removeItem } from './state'
import { locationMult } from './trade'
import type { GameState, Report } from './types'

export type FoodShopKind = 'stall' | 'butcher' | 'bakery'

export interface MarketGoodsEntry {
  name: string
  group: 'produce' | 'spice' | 'prepared'
  priceCc: number
  basePriceCc: number
  desc: string
  owned: number
}

/** 露天菜市場「老麥鮮菜肉蛋攤」常駐貨品 */
export const PRODUCE_CATALOG: readonly string[] = [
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
  '鮮切牛腩',
  '帶骨羊排',
  '肥美河蝦',
]

/** 露天菜市場「青禾香草調料攤」常駐貨品（專供烹飪第三輪收尾調味） */
export const SPICE_CATALOG: readonly string[] = [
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
]

/** 城南肉鋪（butcher）：生鮮肉品主材 ＋ 現烤／煙燻成品熟肉菜餚 */
export const BUTCHER_RAW_CATALOG: readonly string[] = [
  '嫩雞胸肉',
  '帶皮五花肉',
  '鮮切牛腩',
  '帶骨羊排',
  '肥美河蝦',
  '粗海鹽',
  '現磨黑胡椒',
]
export const BUTCHER_DISH_CATALOG: readonly string[] = [
  '香料烤肉腸',
  '煙燻火腿排',
  '燉肉濃湯罐',
  '炭烤嫩羊排',
]

/** 晨光麵包房（bakery）：現烤基礎菜餚與甜鹹派 ＋ 烘焙烹飪原料 */
export const BAKERY_DISH_CATALOG: readonly string[] = [
  '熱騰騰麥香圓麵包',
  '蜂蜜奶油厚吐司',
  '焦糖蘋果甜派',
  '奶油蘑菇焗派',
]
export const BAKERY_ING_CATALOG: readonly string[] = [
  '小麥麵粉',
  '新鮮牛奶',
  '土雞蛋',
  '金黃奶油塊',
  '野生蜂蜜',
]

const SHOP_NAMES: Record<FoodKeeperId, { name: string; shopName: string }> = {
  npc_farmer_mai: { name: '老麥', shopName: '老麥鮮菜肉蛋攤' },
  npc_farmer_qinghe: { name: '青禾', shopName: '青禾香草調料攤' },
  npc_butcher_hawk: { name: '霍克', shopName: '城南肉鋪' },
  npc_bakery_meli: { name: '梅莉', shopName: '晨光麵包房' },
}

export function listSpecialtyFoodGoods(
  state: GameState,
  kind: 'butcher' | 'bakery',
  sub: 'prepared' | 'ingredients',
): MarketGoodsEntry[] {
  const names = kind === 'butcher'
    ? (sub === 'prepared' ? BUTCHER_DISH_CATALOG : BUTCHER_RAW_CATALOG)
    : (sub === 'prepared' ? BAKERY_DISH_CATALOG : BAKERY_ING_CATALOG)
  return names.map((name) => {
    const def = itemDef(name)
    const owned = state.inventory.find((i) => i.name === name)?.qty ?? 0
    return {
      name,
      group: sub === 'prepared' ? 'prepared' : (def?.tags?.includes('market_spice') ? 'spice' : 'produce'),
      priceCc: marketItemBuyPrice(state, name),
      basePriceCc: def?.price_cc ?? 4,
      desc: def?.desc ?? '新鮮手作好貨。',
      owned,
    }
  })
}

/** 計算菜市場買價（套用聚落倍率 + 交易熟練度折扣 + 烹飪 Lv.50「省火巧炊」菜市 9 折） */
export function marketItemBuyPrice(state: GameState, name: string): number {
  const def = itemDef(name)
  const base = def?.price_cc ?? 4
  const pc = pcOf(state)
  const locM = locationMult(state)
  const tradeDisc = lifeBuyDiscount(state, true)
  const cookDisc = hasLifePerk(pc, 'cook_50_extra') ? 0.1 : 0
  return Math.max(1, Math.round(base * locM * (1 - tradeDisc) * (1 - cookDisc)))
}

/** 計算菜農收購鮮魚／食材／蔬果的回收價 */
export function marketItemSellPrice(state: GameState, name: string): number | null {
  const def = itemDef(name)
  if (!def) return null
  if (def.gear || def.tool || def.furniture || def.category === 'key' || def.category === 'book') return null
  const isFoodOrSpice = def.category === 'food'
    || def.tags?.includes('market_produce')
    || def.tags?.includes('market_spice')
  if (!isFoodOrSpice) return null
  const ratio = 0.55 * (1 + lifeSellBonus(state))
  return Math.max(1, Math.floor((def.price_cc ?? 4) * ratio))
}

/** 依目前城鎮推斷預設招呼的常駐菜農（兩位菜農在露天菜市都可自由切換攤位逛） */
export function defaultFarmerForLocation(locationId: string): FarmerId {
  const id = (locationId || '').toLowerCase()
  if (id === 'dawnlight' || id === 'soriel' || id === 'albena') return 'npc_farmer_qinghe'
  return 'npc_farmer_mai'
}

/** 列出露天菜市場目前攤位的全部商品 */
export function listMarketGoods(state: GameState, farmerId: FarmerId): MarketGoodsEntry[] {
  const meta = FARMERS[farmerId]
  const names = meta.specialty === 'produce' ? PRODUCE_CATALOG : SPICE_CATALOG
  return names.map((name) => {
    const def = itemDef(name)
    const owned = state.inventory.find((i) => i.name === name)?.qty ?? 0
    return {
      name,
      group: meta.specialty,
      priceCc: marketItemBuyPrice(state, name),
      basePriceCc: def?.price_cc ?? 4,
      desc: def?.desc ?? '露天菜市場的新鮮好貨。',
      owned,
    }
  })
}

/** 列出玩家行囊裡可賣給菜農的鮮魚、蔬果與食材 */
export function listSellableToFarmer(state: GameState): { name: string; qty: number; unitPrice: number; desc: string }[] {
  const out: { name: string; qty: number; unitPrice: number; desc: string }[] = []
  for (const it of state.inventory) {
    if (it.qty <= 0) continue
    const unitPrice = marketItemSellPrice(state, it.name)
    if (unitPrice === null) continue
    out.push({ name: it.name, qty: it.qty, unitPrice, desc: itemDef(it.name)?.desc ?? '' })
  }
  return out
}

/** 在露天菜市場／肉鋪／麵包房購買食材、調料或成品菜餚 */
export function buyFromVegetableMarket(
  state: GameState,
  keeperId: FoodKeeperId,
  itemName: string,
  qty: number,
): { ok: boolean; error?: string; totalCost?: number; report?: Report } {
  const count = Math.max(1, Math.floor(qty))
  const unit = marketItemBuyPrice(state, itemName)
  const totalCost = unit * count
  if (state.money_cc < totalCost) {
    return { ok: false, error: `白鸛不足（需要 ${totalCost} 白鸛，目前只有 ${state.money_cc} 白鸛）` }
  }
  state.money_cc -= totalCost
  const now = { ...state.time }
  const loc = locationById(state.location)
  const meta = SHOP_NAMES[keeperId]
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・${meta.shopName}` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `在${meta.shopName}向${meta.name}買了【${itemName}】×${count}（花費 ${totalCost} 白鸛）。`,
    },
    changes: { money: -totalCost, items: { gained: [{ name: itemName, qty: count, owner: 'pc' }] } },
    story_hooks: [],
  }
  addItem(state.inventory, itemName, count)
  gainLifeSkillXp(pcOf(state), 'trading', Math.min(18, Math.max(4, Math.round(totalCost / 6))), { actionTier: 1 })
  commitReport(state, report)
  return { ok: true, totalCost, report }
}

/** 把背包裡的鮮魚／蔬果食材賣給菜農或肉鋪／麵包房 */
export function sellToVegetableMarket(
  state: GameState,
  keeperId: FoodKeeperId,
  itemName: string,
  qty: number,
): { ok: boolean; error?: string; totalEarned?: number; report?: Report } {
  const count = Math.max(1, Math.floor(qty))
  const unit = marketItemSellPrice(state, itemName)
  if (unit === null) return { ok: false, error: '這裡只收新鮮食材、鮮魚與農產喔。' }
  const owned = state.inventory.find((i) => i.name === itemName)?.qty ?? 0
  if (owned < count) return { ok: false, error: '行囊裡沒有那麼多數量。' }
  const totalEarned = unit * count
  const now = { ...state.time }
  const loc = locationById(state.location)
  const meta = SHOP_NAMES[keeperId]
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・${meta.shopName}` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `在${meta.shopName}把【${itemName}】×${count}賣給${meta.name}，進帳 ${totalEarned} 白鸛。`,
    },
    changes: { money: totalEarned, items: { lost: [{ name: itemName, qty: count }] } },
    story_hooks: [],
  }
  removeItem(state.inventory, itemName, count)
  state.money_cc += totalEarned
  gainLifeSkillXp(pcOf(state), 'trading', Math.min(16, Math.max(4, Math.round(totalEarned / 6))), { actionTier: 1 })
  commitReport(state, report)
  return { ok: true, totalEarned, report }
}

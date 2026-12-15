// 街邊露天菜市場攤位引擎（提供平底鍋自由烹飪所需的全部新鮮主料與第三輪調料）

import { itemDef, locationById, setSaveItems, type ItemDef } from './data'
import { FARMERS, type FarmerId, type FoodKeeperId } from './farmerPortraits'
import { FISH_CATALOG } from './fishing'
import { gainLifeSkillXp, hasLifePerk, lifeBuyDiscount, lifeSellBonus } from './lifeSkills'
import { STREET_STALL_META, type StreetStallKind } from './npcProfessions'
import { pcOf } from './party'
import { addItem, commitReport, newReportId, removeItem } from './state'
import { locationMult } from './trade'
import type { GameState, NpcRecord, Report } from './types'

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

// ---- 專屬街邊攤主交易系統（各城獨立駐守攤主＋三種不同建模攤位，取代全大陸共用的老麥／青禾） ----

export interface LocalStallVendorEntry {
  kind: StreetStallKind
  stallName: string
  vendorTitle: string
  icon: string
  spriteId: string
  vendorName: string
  vendorId?: string
  greeting: string
}

/** 查詢目前所在聚落的三類街邊駐守攤主（蔬果鮮菜攤／河鮮乾貨攤／香草調料攤） */
export function localStallVendors(state: GameState): LocalStallVendorEntry[] {
  const locId = state.location
  const localStaff = Object.values(state.npcs ?? {}).filter(
    (r) => r.location === locId && !r.dead && (r.profession === 'stall_vendor' || r.stallKind || r.spot === 'stall'),
  )
  const kinds: readonly StreetStallKind[] = ['produce', 'fish_dried', 'spice_herb']
  return kinds.map((kind, idx) => {
    const meta = STREET_STALL_META[kind]
    const matched = localStaff.find((r) => r.stallKind === kind) ?? localStaff[idx]
    return {
      kind,
      stallName: meta.stallName,
      vendorTitle: meta.vendorTitle,
      icon: meta.icon,
      spriteId: meta.spriteId,
      vendorName: matched?.name ?? meta.vendorTitle,
      ...(matched ? { vendorId: matched.id } : {}),
      greeting: meta.greetings[(state.time.day + idx) % meta.greetings.length]!,
    }
  })
}

function ensureStallItemDef(state: GameState, name: string): void {
  if (itemDef(name)) return
  const fish = FISH_CATALOG.find((f) => f.name === name)
  if (!fish) return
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
}

/** 列出指定款式街邊小攤（鮮菜蔬果／河鮮乾貨／香草調料）的全部貨品 */
export function listStallGoods(state: GameState, kind: StreetStallKind): MarketGoodsEntry[] {
  const meta = STREET_STALL_META[kind]
  return meta.catalog.map((name) => {
    const def = itemDef(name)
    const fish = def ? undefined : FISH_CATALOG.find((f) => f.name === name)
    const basePrice = def?.price_cc ?? fish?.price ?? 6
    const owned = state.inventory.find((i) => i.name === name)?.qty ?? 0
    const pc = pcOf(state)
    const locM = locationMult(state)
    const tradeDisc = lifeBuyDiscount(state, true)
    const cookDisc = hasLifePerk(pc, 'cook_50_extra') ? 0.1 : 0
    const priceCc = Math.max(1, Math.round(basePrice * locM * (1 - tradeDisc) * (1 - cookDisc)))
    return {
      name,
      group: kind === 'spice_herb' ? 'spice' : 'produce',
      priceCc,
      basePriceCc: basePrice,
      desc: def?.desc ?? fish?.desc ?? '街邊小攤的新鮮在地好貨。',
      owned,
    }
  })
}

/** 向當地駐守街邊攤主購買貨品（嚴格綁定在攤主 NPC 本人，若攤主死亡／敵對則不可交易） */
export function buyFromStallVendor(
  state: GameState,
  kind: StreetStallKind,
  itemName: string,
  qty: number,
  vendorRec?: Pick<NpcRecord, 'id' | 'name' | 'dead' | 'hostile'>,
): { ok: boolean; error?: string; totalCost?: number; report?: Report } {
  if (vendorRec?.dead || vendorRec?.hostile) {
    return { ok: false, error: `${vendorRec.name}目前無法與你交易。` }
  }
  const goods = listStallGoods(state, kind)
  const item = goods.find((g) => g.name === itemName)
  const count = Math.max(1, Math.floor(qty))
  const unit = item?.priceCc ?? marketItemBuyPrice(state, itemName)
  const totalCost = unit * count
  if (state.money_cc < totalCost) {
    return { ok: false, error: `白鸛不足（需要 ${totalCost} 白鸛，目前只有 ${state.money_cc} 白鸛）` }
  }
  ensureStallItemDef(state, itemName)
  state.money_cc -= totalCost
  addItem(state.inventory, itemName, count)

  const meta = STREET_STALL_META[kind]
  const localVendor = vendorRec ?? localStallVendors(state).find((v) => v.kind === kind)
  const vendorName = localVendor && 'vendorName' in localVendor ? localVendor.vendorName : (localVendor?.name ?? meta.vendorTitle)
  const now = { ...state.time }
  const loc = locationById(state.location)
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・${meta.stallName}` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `在${meta.stallName}向${vendorName}買了【${itemName}】×${count}（花費 ${totalCost} 白鸛）。`,
    },
    changes: { money: -totalCost, items: { gained: [{ name: itemName, qty: count, owner: 'pc' }] } },
    story_hooks: [],
  }
  gainLifeSkillXp(pcOf(state), 'trading', Math.min(18, Math.max(4, Math.round(totalCost / 6))), { actionTier: 1 })
  commitReport(state, report)
  return { ok: true, totalCost, report }
}

/** 把背包裡的新鮮食材／鮮魚賣給當地駐守街邊攤主 */
export function sellToStallVendor(
  state: GameState,
  kind: StreetStallKind,
  itemName: string,
  qty: number,
  vendorRec?: Pick<NpcRecord, 'id' | 'name'>,
): { ok: boolean; error?: string; totalEarned?: number; report?: Report } {
  const count = Math.max(1, Math.floor(qty))
  const unit = marketItemSellPrice(state, itemName)
  if (unit === null) return { ok: false, error: '這裡只收新鮮食材、鮮魚與農產喔。' }
  const owned = state.inventory.find((i) => i.name === itemName)?.qty ?? 0
  if (owned < count) return { ok: false, error: '行囊裡沒有那麼多數量。' }
  const totalEarned = unit * count
  const meta = STREET_STALL_META[kind]
  const localVendor = vendorRec ?? localStallVendors(state).find((v) => v.kind === kind)
  const vendorName = localVendor && 'vendorName' in localVendor ? localVendor.vendorName : (localVendor?.name ?? meta.vendorTitle)
  const now = { ...state.time }
  const loc = locationById(state.location)
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・${meta.stallName}` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `在${meta.stallName}把【${itemName}】×${count}賣給${vendorName}，進帳 ${totalEarned} 白鸛。`,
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

/** 向駐守肉鋪老闆或麵包房店主本人購買熟食／生鮮食材（嚴格綁定在 NPC 本人，支援全大陸所有城鎮） */
export function buyFromSpecialtyFoodNpc(
  state: GameState,
  kind: 'butcher' | 'bakery',
  vendorRec: Pick<NpcRecord, 'id' | 'name' | 'dead' | 'hostile'>,
  itemName: string,
  qty: number,
): { ok: boolean; error?: string; totalCost?: number; report?: Report } {
  if (!vendorRec || vendorRec.dead || vendorRec.hostile) {
    return { ok: false, error: `${vendorRec?.name ?? '店主'}目前無法與你交易。` }
  }
  const count = Math.max(1, Math.floor(qty))
  const unit = marketItemBuyPrice(state, itemName)
  const totalCost = unit * count
  if (state.money_cc < totalCost) {
    return { ok: false, error: `白鸛不足（需要 ${totalCost} 白鸛，目前只有 ${state.money_cc} 白鸛）` }
  }
  state.money_cc -= totalCost
  addItem(state.inventory, itemName, count)
  const now = { ...state.time }
  const loc = locationById(state.location)
  const shopName = vendorRec.id === 'npc_butcher_hawk'
    ? '城南肉鋪'
    : vendorRec.id === 'npc_bakery_meli'
      ? '晨光麵包房'
      : (kind === 'butcher' ? `${loc.name}鮮肉鋪` : `${loc.name}麵包房`)
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・${shopName}` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `在${shopName}向${vendorRec.name}買了【${itemName}】×${count}（花費 ${totalCost} 白鸛）。`,
    },
    changes: { money: -totalCost, items: { gained: [{ name: itemName, qty: count, owner: 'pc' }] } },
    story_hooks: [],
  }
  gainLifeSkillXp(pcOf(state), 'trading', Math.min(18, Math.max(4, Math.round(totalCost / 6))), { actionTier: 1 })
  commitReport(state, report)
  return { ok: true, totalCost, report }
}

/** 把新鮮食材賣給駐守肉鋪老闆或麵包房店主本人 */
export function sellToSpecialtyFoodNpc(
  state: GameState,
  kind: 'butcher' | 'bakery',
  vendorRec: Pick<NpcRecord, 'id' | 'name' | 'dead' | 'hostile'>,
  itemName: string,
  qty: number,
): { ok: boolean; error?: string; totalEarned?: number; report?: Report } {
  if (!vendorRec || vendorRec.dead || vendorRec.hostile) {
    return { ok: false, error: `${vendorRec?.name ?? '店主'}目前無法與你交易。` }
  }
  const count = Math.max(1, Math.floor(qty))
  const unit = marketItemSellPrice(state, itemName)
  if (unit === null) return { ok: false, error: '這裡只收新鮮食材、鮮魚與農產喔。' }
  const owned = state.inventory.find((i) => i.name === itemName)?.qty ?? 0
  if (owned < count) return { ok: false, error: '行囊裡沒有那麼多數量。' }
  const totalEarned = unit * count
  const now = { ...state.time }
  const loc = locationById(state.location)
  const shopName = vendorRec.id === 'npc_butcher_hawk'
    ? '城南肉鋪'
    : vendorRec.id === 'npc_bakery_meli'
      ? '晨光麵包房'
      : (kind === 'butcher' ? `${loc.name}鮮肉鋪` : `${loc.name}麵包房`)
  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start: now, end: now },
    location: { at: state.location, region: loc.region, scene: `${loc.name}・${shopName}` },
    party: [],
    timeline: [],
    outcome: {
      result: 'success',
      summary: `在${shopName}把【${itemName}】×${count}賣給${vendorRec.name}，進帳 ${totalEarned} 白鸛。`,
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

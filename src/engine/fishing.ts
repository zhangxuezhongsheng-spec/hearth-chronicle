// 垂釣小遊戲引擎（[新系統-釣魚]，直通「垂釣與狩獵」0～300 熟練度與 AI 自由烹飪主料池）

import { attrOf, mod } from './character'
import { itemDef, locationById, setSaveItems, type Degree, type ItemDef } from './data'
import { currentArea } from './grid'
import { gainLifeSkillXp, hasLifePerk, lifeCheckBonus, lifeHasAdvantage, lifeSkillLevel } from './lifeSkills'
import { pcOf } from './party'
import { roll } from './rng'
import { addHours, addItem, commitReport, newReportId, removeItem, withRng } from './state'
import type { GameState, Report } from './types'

export type WaterBiome = 'river' | 'port' | 'lake'

export interface FishingSpot {
  biome: WaterBiome
  label: string
  dc: number
}

export interface FishDef {
  name: string
  biome: WaterBiome[]
  tier: 1 | 2 | 3 | 4 | 5
  price: number
  desc: string
  isKing?: boolean
  isTreasure?: boolean
  coins?: [number, number]
}

export const FISH_CATALOG: FishDef[] = [
  { name: '溪流銀魚', biome: ['river', 'lake'], tier: 1, price: 8, desc: '通體銀亮的小鮮魚，油煎或煮湯都很鮮甜。' },
  { name: '河谷肥鱸', biome: ['river', 'lake'], tier: 2, price: 18, desc: '河谷流域盛產的肥美鱸魚，肉質蒜瓣分明。' },
  { name: '金鱗鱒魚', biome: ['river', 'lake'], tier: 3, price: 42, desc: '逆流而上的稀罕鱒魚，魚肉緊實帶著清甜回甘。' },
  { name: '海鹽青花魚', biome: ['port'], tier: 1, price: 10, desc: '港灣常見的肥厚青花魚，炭烤時油脂滋滋作響。' },
  { name: '深水石斑魚', biome: ['port'], tier: 3, price: 48, desc: '藏在礁石縫裡的珍味海魚，清蒸燉湯皆為上品。' },
  { name: '緋紅海蝦', biome: ['port'], tier: 2, price: 24, desc: '鮮甜彈牙的港灣大蝦，極適合當自由烹飪的主料。' },
  { name: '水底舊寶匣', biome: ['river', 'lake', 'port'], tier: 3, price: 0, desc: '從水底淤泥裡鉤上來的沉匣，裡頭裝著幾枚舊白鸛。', isTreasure: true, coins: [20, 65] },
  { name: '銀冠河神鯉', biome: ['river', 'lake'], tier: 5, price: 180, desc: '傳說級的河谷魚王！魚鱗泛著銀輝，入鍋可成絕世佳餚。', isKing: true },
  { name: '潮汐藍鰭巨鮪', biome: ['port'], tier: 5, price: 210, desc: '傳說級的海灣魚王！油脂豐腴如霜雪，萬金難求。', isKing: true },
]

/** 判斷當前位置是否能垂釣，回傳水域資訊（不可垂釣時回傳 null） */
export function fishingSpotOf(state: GameState): FishingSpot | null {
  if (state.combat) return null
  const area = currentArea(state)
  if (area.kind === 'dungeon' || area.kind === 'home') return null
  const loc = locationById(state.location)
  const hasWaterTile = area.cells.some((c) => c.kind === 'water')
  const nameHint = `${loc.name}${area.name}`
  if (loc.type === 'port' || /港|海|礁|灣|湾/.test(nameHint)) {
    return { biome: 'port', label: `${loc.name}・海港水域`, dc: 12 }
  }
  if (/河|溪|渡|橋|桥|水|湖|澤|泽|江/.test(nameHint) || hasWaterTile) {
    const isLake = /湖|澤|泽/.test(nameHint)
    return { biome: isLake ? 'lake' : 'river', label: `${loc.name}・${isLake ? '湖畔水域' : '河岸水域'}`, dc: 11 }
  }
  return null
}

/** 可用作魚餌的背包物品 */
export function availableBaits(state: GameState): { name: string; qty: number }[] {
  const baitWords = ['乾糧', '干粮', '生肉', '麵包', '面包', '蟲', '虫', '麥', '麦', '莓', '飯', '饭']
  return state.inventory.filter((i) => i.qty > 0 && baitWords.some((w) => i.name.includes(w))).map((i) => ({ name: i.name, qty: i.qty }))
}

export interface FishingResult {
  spot: FishingSpot
  natural: number
  naturals?: number[]
  advantage: boolean
  bonus: number
  parts: { label: string; value: number }[]
  total: number
  dc: number
  degree: Degree
  caughtName?: string
  caughtQty: number
  coinsGained: number
  isKing?: boolean
  xpGained: number
  levelBefore: number
  levelAfter: number
  unlockedMilestones: number[]
  summary: string
  report: Report
}

/** 執行一次甩竿垂釣（timingBonus：玩家提竿時機判定，0=普通 / 1=不錯 / 2=完美黃金區） */
export function castFishingLine(
  state: GameState,
  opts: { bait?: string; timingBonus?: 0 | 1 | 2; forcedNatural?: number } = {},
): FishingResult {
  const spot = fishingSpotOf(state)
  if (!spot) throw new Error('這裡附近沒有適合垂釣的水域（請前往河岸、湖畔或海港）')
  const pc = pcOf(state)
  let usedBait: string | undefined
  if (opts.bait) {
    const inv = state.inventory.find((i) => i.name === opts.bait && i.qty > 0)
    if (!inv) throw new Error(`行囊裡沒有魚餌「${opts.bait}」`)
    removeItem(state.inventory, opts.bait, 1)
    usedBait = opts.bait
  }

  const lv = lifeSkillLevel(pc, 'fishing_hunting')
  const parts: { label: string; value: number }[] = []
  const lifeB = lifeCheckBonus(lv)
  if (lifeB > 0) parts.push({ label: '垂釣與狩獵熟練', value: lifeB })
  const dexB = Math.trunc(mod(attrOf(pc, 'dex')) / 3)
  if (dexB !== 0) parts.push({ label: '靈巧手感', value: dexB })
  if (hasLifePerk(pc, 'fish_50_hook')) parts.push({ label: '熟練下鉤', value: 1 })
  if (usedBait) parts.push({ label: `魚餌（${usedBait}）`, value: 1 })
  const timing = opts.timingBonus ?? 0
  if (timing > 0) parts.push({ label: timing >= 2 ? '完美提竿' : '精準提竿', value: timing })

  const bonus = parts.reduce((s, p) => s + p.value, 0)
  const dc = spot.dc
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
  if (natural === 20 || total >= dc + 7) degree = 'critical'
  else if (natural === 1 || total <= dc - 6) degree = 'fumble'
  else if (total >= dc) degree = 'success'
  else if (total >= dc - 2) degree = 'partial'
  else degree = 'fail'

  const pool = FISH_CATALOG.filter((f) => f.biome.includes(spot.biome))
  let caught: FishDef | undefined
  let caughtQty = 0
  let coinsGained = 0

  if (degree === 'critical' || degree === 'success' || degree === 'partial') {
    const rareChance =
      Math.min(0.15, lv * 0.0005)
      + (hasLifePerk(pc, 'fish_100_deep') ? 0.15 : 0)
      + (usedBait && hasLifePerk(pc, 'fish_150_bait') ? 0.15 : 0)
      + (degree === 'critical' ? 0.25 : 0)
    const canKing = hasLifePerk(pc, 'fish_250_king') && degree === 'critical'
    const kingFish = canKing ? pool.find((f) => f.isKing) : undefined
    if (kingFish && withRng(state, (rng) => rng.chance(0.35 + (usedBait ? 0.15 : 0)))) {
      caught = kingFish
    } else if (degree !== 'partial' && withRng(state, (rng) => rng.chance(rareChance))) {
      const rares = pool.filter((f) => !f.isKing && (f.tier >= 3 || (f.isTreasure && hasLifePerk(pc, 'fish_100_deep'))))
      caught = withRng(state, (rng) => rng.pick(rares.length ? rares : pool.filter((f) => !f.isKing)))
    } else {
      const commons = pool.filter((f) => !f.isKing && !f.isTreasure && f.tier <= (degree === 'partial' ? 1 : 2))
      caught = withRng(state, (rng) => rng.pick(commons.length ? commons : pool.filter((f) => !f.isKing && !f.isTreasure)))
    }

    if (caught) {
      if (caught.isTreasure && caught.coins) {
        coinsGained = withRng(state, (rng) => rng.int(caught!.coins![0], caught!.coins![1]))
        state.money_cc += coinsGained
      } else {
        caughtQty = degree === 'critical' && hasLifePerk(pc, 'fish_300_hunter') ? 2 : 1
        // 確保鮮魚註冊為可烹飪食品物品
        if (!itemDef(caught.name)) {
          const def: ItemDef = {
            name: caught.name,
            category: 'food',
            price_cc: caught.price,
            tags: ['fish', 'ingredient'],
            desc: caught.desc,
          }
          state.inventions ??= {}
          state.inventions[caught.name] = def
          setSaveItems(Object.values(state.inventions))
        }
        addItem(state.inventory, caught.name, caughtQty)
      }
    }
  }

  const tier = caught?.tier ?? 1
  const baseXpMap: Record<Degree, number> = { critical: 75, success: 52, partial: 36, fail: 20, fumble: 14 }
  const xpRes = gainLifeSkillXp(pc, 'fishing_hunting', Math.round((baseXpMap[degree] ?? 24) * (0.8 + tier * 0.25)), { actionTier: tier })

  const hours = hasLifePerk(pc, 'fish_200_water') ? 0.25 : 0.5
  const start = { ...state.time }
  const end = addHours(start, hours)
  state.time = end
  const loc = locationById(state.location)

  const catchText = caught
    ? caught.isTreasure
      ? `釣上了一個【${caught.name}】，打開獲得 ${coinsGained} 白鸛！`
      : `成功釣起${caught.isKing ? '傳說魚王' : ''}【${caught.name}】×${caughtQty}！（可直接拿去自由烹飪或出售）`
    : degree === 'fumble'
      ? '魚線纏成了死結，什麼都沒釣上來。'
      : '浮標輕點了兩下便沉寂了，這回空軍收場。'
  const summary = `${pc.name}在${spot.label}甩竿垂釣${usedBait ? `（使用魚餌：${usedBait}）` : ''}：${catchText} 垂釣與狩獵熟練度 +${xpRes.gainedXp} EXP${xpRes.leveledUp ? `（升至 ${xpRes.afterLevel}）` : ''}。`

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'action',
    time: { start, end },
    location: { at: state.location, region: loc.region, scene: spot.label },
    party: [],
    timeline: [
      {
        seq: 1,
        time: start,
        actor: pc.id,
        action: `垂釣檢定・${spot.label}`,
        roll: {
          dice: advantage ? '2d20kh1' : '1d20',
          value: total,
          dc,
          natural,
          ...(naturals ? { naturals } : {}),
          parts,
        },
        result: degree === 'critical' ? 'critical' : degree === 'success' ? 'success' : degree === 'partial' ? 'partial' : degree === 'fumble' ? 'fumble' : 'fail',
      },
    ],
    outcome: {
      result: caught ? 'success' : 'failure',
      summary,
      tags: ['垂釣', '生活技藝'],
    },
    changes: {
      ...(usedBait ? { items_lost: [{ name: usedBait, qty: 1 }] } : {}),
      ...(caught && !caught.isTreasure && caughtQty > 0 ? { items_gained: [{ name: caught.name, qty: caughtQty, owner: 'pc' }] } : {}),
      ...(coinsGained > 0 ? { money_cc: coinsGained } : {}),
    },
  }
  const committed = commitReport(state, report)

  return {
    spot,
    natural,
    ...(naturals ? { naturals } : {}),
    advantage,
    bonus,
    parts,
    total,
    dc,
    degree,
    caughtName: caught?.name,
    caughtQty,
    coinsGained,
    isKing: caught?.isKing,
    xpGained: xpRes.gainedXp,
    levelBefore: xpRes.beforeLevel,
    levelAfter: xpRes.afterLevel,
    unlockedMilestones: xpRes.unlockedMilestones,
    summary,
    report: committed,
  }
}

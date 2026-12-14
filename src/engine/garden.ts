// 種植（見 docs/HOMES.md 第 6 節）：房子裡的苗圃（家具 function: garden）可以播種。
// 種子是物品的 seed：種在哪裡（院子的菜圃、地下室的菇床）、幾天成熟、長出什麼、幾份。
// 成熟後站在苗圃上收成；種著東西的苗圃不能收起，可以拔掉（種子不退回）。

import { itemDef, type FurniturePlace, type SeedSpec } from './data'
import type { Area, Cell } from './grid'
import { homeOfArea, homeReport, ownHomeOfArea, PLACE_NAME, placeOf } from './homes'
import { commitReport, removeItem, withRng } from './state'
import { inventoryHere, pullFromHome, stockHere } from './storage'
import { pcOf } from './party'
import { bestPartyLifeLevel, gainLifeSkillXp, partyHasLifePerk } from './lifeSkills'
import type { GameState, GameTime, Report } from './types'

const minutesOf = (t: GameTime) => ((t.day - 1) * 24 + (t.hour ?? 0)) * 60 + (t.minute ?? 0)

/** 這一格是苗圃：能種的地方（院子或地下室） */
export function plotPlace(area: Area, cell: Cell): FurniturePlace | undefined {
  if (!cell.furniture || itemDef(cell.furniture)?.furniture?.function !== 'garden') return undefined
  return placeOf(area, cell)
}

export function seedOf(name: string): SeedSpec | undefined {
  return itemDef(name)?.seed
}

/** 種子的一行說明 */
export function seedSummary(s: SeedSpec | undefined): string {
  if (!s) return ''
  const n = s.qty[0] === s.qty[1] ? `${s.qty[0]}` : `${s.qty[0]}～${s.qty[1]}`
  return `種在${PLACE_NAME[s.place]}的苗圃，${s.days} 天後長出${s.yields.join('或')} ×${n}`
}

/** 能種在這個苗圃的種子：行囊加上家裡的箱子（storage.ts） */
export function seedsFor(state: GameState, area: Area, cell: Cell): { name: string; qty: number }[] {
  const place = plotPlace(area, cell)
  return place ? inventoryHere(state).filter((i) => seedOf(i.name)?.place === place) : []
}

export interface CropStatus {
  seed: string
  spec: SeedSpec
  ready: boolean
  /** 還要幾小時成熟（成熟時 0） */
  hoursLeft: number
}

export function cropStatus(state: GameState, cell: Cell): CropStatus | undefined {
  const crop = cell.crop
  const spec = crop ? seedOf(crop.seed) : undefined
  if (!crop || !spec) return undefined
  const lv = bestPartyLifeLevel(state, 'gathering_gardening')
  let timeMult = Math.max(0.88, 1 - lv * 0.0004)
  if (partyHasLifePerk(state, 'gard_50_grow')) timeMult *= 0.9
  if (partyHasLifePerk(state, 'gard_200_cycle')) timeMult *= 0.9
  const totalMinutes = Math.max(60, Math.round(spec.days * 24 * 60 * timeMult))
  const left = totalMinutes - (minutesOf(state.time) - minutesOf(crop.planted))
  return { seed: crop.seed, spec, ready: left <= 0, hoursLeft: Math.max(0, Math.ceil(left / 60)) }
}

function plotAt(state: GameState, area: Area, x: number, y: number): Cell {
  if (!ownHomeOfArea(state, area)) throw new Error('只能在自己的房子裡種東西')
  const cell = area.cells[y * area.width + x]
  if (!cell || !plotPlace(area, cell)) throw new Error('這一格不是苗圃')
  return cell
}

/** 播種：用掉一份種子 */
export function plant(state: GameState, area: Area, x: number, y: number, seed: string) {
  const cell = plotAt(state, area, x, y)
  if (cell.crop) throw new Error('這塊苗圃已經種了東西')
  const spec = seedOf(seed)
  if (!spec) throw new Error(`${seed}不是種子`)
  const place = plotPlace(area, cell)!
  if (spec.place !== place) throw new Error(`${seed}要種在${spec.place === 'yard' ? '院子的菜圃' : '地下室的菇床'}`)
  if (stockHere(state, seed) <= 0) throw new Error(`行囊和家裡的箱子都沒有${seed}`)
  pullFromHome(state, seed, 1)
  removeItem(state.inventory, seed, 1)
  cell.crop = { seed, planted: { ...state.time } }
}

/** 拔掉還沒成熟的作物（種子不退回） */
export function uproot(state: GameState, area: Area, x: number, y: number) {
  const cell = plotAt(state, area, x, y)
  if (!cell.crop) throw new Error('這塊苗圃沒有種東西')
  delete cell.crop
}

/** 收成：長出的東西放進行囊 */
export function harvest(state: GameState, area: Area, x: number, y: number): Report {
  const cell = plotAt(state, area, x, y)
  const status = cropStatus(state, cell)
  if (!status) throw new Error('這塊苗圃沒有種東西')
  if (!status.ready) throw new Error(`還要 ${status.hoursLeft} 小時才成熟`)
  const { yields, qty } = status.spec
  const [name, baseN] = withRng(state, (rng) => [rng.pick(yields), rng.int(qty[0], qty[1])] as const)
  let n = baseN
  const lv = bestPartyLifeLevel(state, 'gathering_gardening')
  const extraNotes: string[] = []
  if (withRng(state, (rng) => rng.chance(Math.min(0.15, lv * 0.0005)))) n += 1
  if (partyHasLifePerk(state, 'gard_100_yield') && withRng(state, (rng) => rng.chance(0.2))) n += 1
  if (status.spec.place === 'basement' && partyHasLifePerk(state, 'gard_150_shroom')) n += 1
  if (partyHasLifePerk(state, 'gard_300_nature')) n += 1
  const itemsGained: { name: string; qty: number; owner: 'pc' }[] = [{ name, qty: n, owner: 'pc' }]
  if (partyHasLifePerk(state, 'gard_150_seed') && withRng(state, (rng) => rng.chance(0.25))) {
    itemsGained.push({ name: status.seed, qty: 1, owner: 'pc' })
    extraNotes.push(`良種留存回收 1 粒${status.seed}`)
  }
  const gained = gainLifeSkillXp(pcOf(state), 'gathering_gardening', Math.max(30, status.spec.days * 24), { actionTier: Math.min(5, Math.max(1, Math.ceil(status.spec.days / 2))) })
  delete cell.crop
  const home = homeOfArea(state, area)!
  const report = homeReport(state, 'action', 0.2, home.name)
  report.changes.items_gained = itemsGained
  report.outcome = {
    result: 'success',
    summary: `在「${home.name}」的${cell.furniture}收成了 ${n} 份${name}。${extraNotes.length ? `${extraNotes.join('；')}。` : ''}採集與園藝熟練度 +${gained.gainedXp} EXP${gained.leveledUp ? `（升至 ${gained.afterLevel}）` : ''}。`,
    tags: ['收成'],
  }
  return commitReport(state, report)
}

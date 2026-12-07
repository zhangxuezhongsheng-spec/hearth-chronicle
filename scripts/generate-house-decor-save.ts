/**
 * 生成「晨光星輝莊園」星露谷式正交精裝豪宅檢視存檔：
 * - 走真實引擎 API（newGame -> buyHome -> placeFurniture(dir) -> plant -> startAging）
 * - 智能貼牆朝向：靠北牆朝下（down）、靠西牆橫擺朝右（right）、靠東牆橫擺朝左（left）、靠南牆朝上（up）
 * - 一樓客廳、二樓主臥與工坊、院子與地下室全面展示橫擺／豎擺與四方向家具
 * - 同時輸出到：
 *   1) public/dev-house-decor-save.json（供 ?devSave=house_decor 預覽）
 *   2) C:\Users\ASUS\Desktop\埃隆迪亚大陆\house_decor_preview.json（供老大直接匯入存檔檢視）
 */

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { newGame } from '../src/engine/state'
import { buyHome, comfortOf, furnitureIn, lotsOf, placeFurniture, placeOf } from '../src/engine/homes'
import { getArea, placeAt, reveal, type FurnitureDir } from '../src/engine/grid'
import { itemDef, itemRules } from '../src/engine/data'
import { plant } from '../src/engine/garden'
import { agingRecipes, startAging } from '../src/engine/aging'
import { deposit, depositMoney } from '../src/engine/storage'
import { parseSaveFile } from '../src/stores/saves'
import { furnitureAllowedDirs } from '../src/components/ui/furnitureSprites'
import { furnitureCells, furnitureFootprint } from '../src/engine/furnitureFootprint'
import type { Area, GameState } from '../src/engine/types'

function addItem(state: GameState, name: string, qty = 1) {
  const existing = state.inventory.find((i) => i.name === name)
  if (existing) existing.qty += qty
  else state.inventory.push({ name, qty })
}

function isWall(area: Area, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= area.width || y >= area.height) return true
  return area.cells[y * area.width + x]?.kind === 'wall'
}

/** 避免把家具堵在樓梯口、進出口正前面，或兩個牆壁夾住的單格門洞裡 */
function isDoorwayOrStairBuffer(area: Area, x: number, y: number): boolean {
  const c = area.cells[y * area.width + x]
  if (!c || (c.kind !== 'floor' && c.kind !== 'yard')) return true
  if (c.furniture) return true
  const dirs: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]]
  for (const [dx, dy] of dirs) {
    const nx = x + dx
    const ny = y + dy
    if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height) continue
    const nc = area.cells[ny * area.width + nx]
    if (nc?.kind === 'link' && dx === 0) return true
  }
  const vWalls = isWall(area, x, y - 1) && isWall(area, x, y + 1)
  const hWalls = isWall(area, x - 1, y) && isWall(area, x + 1, y)
  if ((vWalls && !hWalls) || (hWalls && !vWalls)) return true
  return false
}

type WallPref = 'north' | 'west' | 'east' | 'south' | 'wall' | 'center' | 'any'

interface DecorSpec {
  name: string
  prefer: WallPref
  dir?: FurnitureDir
}

function inferDirFromWall(area: Area, x: number, y: number, name: string, explicit?: FurnitureDir): FurnitureDir {
  const allowed = furnitureAllowedDirs(name)
  if (allowed.length <= 1) return 'down'
  if (explicit && allowed.includes(explicit)) return explicit

  const n = isWall(area, x, y - 1)
  const w = isWall(area, x - 1, y)
  const e = isWall(area, x + 1, y)
  const s = isWall(area, x, y + 1)

  // 依貼靠哪面牆自動決定星露谷式正交朝向
  let want: FurnitureDir = 'down'
  if (n) want = 'down'
  else if (w && !e) want = 'right'
  else if (e && !w) want = 'left'
  else if (s && !n) want = 'up'

  if (allowed.includes(want)) return want
  if ((want === 'left' || want === 'right') && allowed.includes('right')) return 'right'
  return 'down'
}

function pickSpot(
  area: Area,
  wantPlace: 'indoor' | 'yard' | 'basement',
  prefer: WallPref,
  w: number,
  h: number,
  used: Set<string>,
): { x: number; y: number } | undefined {
  const candidates: { x: number; y: number; score: number }[] = []
  const cx = (area.width - 1) / 2
  const cy = (area.height - 1) / 2

  for (let y = 0; y <= area.height - h; y++) {
    for (let x = 0; x <= area.width - w; x++) {
      const cells = furnitureCells(x, y, w, h)
      let ok = true
      for (const pt of cells) {
        if (used.has(`${pt.x},${pt.y}`)) { ok = false; break }
        const cell = area.cells[pt.y * area.width + pt.x]!
        if (placeOf(area, cell) !== wantPlace) { ok = false; break }
        if (isDoorwayOrStairBuffer(area, pt.x, pt.y)) { ok = false; break }
      }
      if (!ok) continue

      // 依整個占地外框計算貼牆分數
      const n = cells.some((pt) => isWall(area, pt.x, pt.y - 1)) ? 1 : 0
      const west = cells.some((pt) => isWall(area, pt.x - 1, pt.y)) ? 1 : 0
      const east = cells.some((pt) => isWall(area, pt.x + 1, pt.y)) ? 1 : 0
      const s = cells.some((pt) => isWall(area, pt.x, pt.y + 1)) ? 1 : 0
      const wa = n * 2 + west + east + s
      const distCenter = Math.hypot(x + (w - 1) / 2 - cx, y + (h - 1) / 2 - cy)
      let score = 0
      if (prefer === 'north') score = n * 30 - s * 10 - distCenter * 0.4
      else if (prefer === 'west') score = west * 30 - n * 6 - east * 10 - distCenter * 0.4
      else if (prefer === 'east') score = east * 30 - n * 6 - west * 10 - distCenter * 0.4
      else if (prefer === 'south') score = s * 30 - n * 10 - distCenter * 0.4
      else if (prefer === 'wall') score = wa * 10 - distCenter * 0.5
      else if (prefer === 'center') score = -wa * 6 - distCenter * 2
      else score = wa * 2 - distCenter * 0.3
      candidates.push({ x, y, score })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0] ? { x: candidates[0].x, y: candidates[0].y } : undefined
}

function placeDecorList(
  state: GameState,
  area: Area,
  wantPlace: 'indoor' | 'yard' | 'basement',
  list: DecorSpec[],
  used: Set<string>,
): { name: string; x: number; y: number; dir: FurnitureDir }[] {
  const placed: { name: string; x: number; y: number; dir: FurnitureDir }[] = []
  for (const item of list) {
    const spec = itemDef(item.name)?.furniture
    if (!spec || !spec.places.includes(wantPlace)) continue
    const wantDir = item.dir ?? 'down'
    const { w, h } = furnitureFootprint(item.name, wantDir)
    const spot = pickSpot(area, wantPlace, item.prefer, w, h, used)
    if (!spot) continue
    const dir = item.dir ?? inferDirFromWall(area, spot.x, spot.y, item.name)
    const finalSize = furnitureFootprint(item.name, dir)
    // 若自動推論方向改變了寬高，退回原本已驗證放得下的 wantDir
    const useDir = (finalSize.w === w && finalSize.h === h) ? dir : wantDir
    addItem(state, item.name, 1)
    placeAt(state, area, spot.x, spot.y)
    try {
      placeFurniture(state, area, spot.x, spot.y, item.name, useDir)
      for (const pt of furnitureCells(spot.x, spot.y, w, h)) used.add(`${pt.x},${pt.y}`)
      placed.push({ name: item.name, x: spot.x, y: spot.y, dir: useDir })
    } catch {
      // 放不下時略過並清理暫存
      const inv = state.inventory.find((i) => i.name === item.name)
      if (inv && inv.qty > 1) inv.qty -= 1
      else state.inventory = state.inventory.filter((i) => i.name !== item.name)
    }
  }
  return placed
}

export function generateHouseDecorSave() {
  const state = newGame({
    seed: 20261205,
    name: '艾琳',
    race: 'human',
    classId: 'fighter',
    gender: '女',
    birthplace: 'dawnlight',
  })

  state.money_cc = 180_000

  const lots = lotsOf('dawnlight')
  if (!lots.length) throw new Error('晨光城沒有待售空地')
  const rank = { manor: 4, house: 3, townhouse: 2, cottage: 1 } as const
  lots.sort((a, b) => rank[b.district] - rank[a.district])
  const lot = lots[0]!

  const streetArea = getArea(state, lot.area)
  placeAt(state, streetArea, lot.x, lot.y)
  buyHome(state, lot.id, '晨光星輝莊園')

  const home = Object.values(state.homes!)[0]!
  const floorAreas = home.floors.map((k) => home.areas[k]!)
  const ground = floorAreas.find((a) => a.homeFloor === 'ground')!
  const basement = floorAreas.find((a) => a.homeFloor === 'basement')
  const uppers = floorAreas.filter((a) => a.homeFloor === 'upper')

  for (const a of floorAreas) {
    reveal(a, Math.floor(a.width / 2), Math.floor(a.height / 2), 99)
  }

  // 一樓室內：優先放 2×2 四柱大床與 2×1 長家具（書桌、石砌大灶、茶几、羊毛地毯、橫擺羽毛床），再點綴 1×1 壁爐、書架、衣櫃與小盆栽／地球儀！
  const usedGround = new Set<string>()
  const groundPlaced = placeDecorList(
    state,
    ground,
    'indoor',
    [
      // 先擺大件確保空間充裕
      { name: '四柱大床', prefer: 'north', dir: 'down' }, // 2×2
      { name: '石砌大灶', prefer: 'north', dir: 'down' }, // 2×1
      { name: '書桌', prefer: 'north', dir: 'down' },     // 2×1
      { name: '羊毛地毯', prefer: 'center', dir: 'down' }, // 2×1
      { name: '茶几', prefer: 'center', dir: 'down' },    // 2×1
      { name: '羽毛床', prefer: 'west', dir: 'right' },   // 2×1 橫床
      { name: '屏風', prefer: 'east', dir: 'right' },     // 1×2 豎屏風
      // 再擺 1×1 標件與小擺件拉開層次對比
      { name: '壁爐', prefer: 'north', dir: 'down' },
      { name: '書架', prefer: 'north', dir: 'down' },
      { name: '織錦掛毯', prefer: 'north', dir: 'down' },
      { name: '竹簾', prefer: 'north', dir: 'down' },
      { name: '衣櫃', prefer: 'west', dir: 'right' },
      { name: '木箱', prefer: 'east', dir: 'left' },
      { name: '保險箱', prefer: 'east', dir: 'left' },
      { name: '傳送陣', prefer: 'center', dir: 'down' },
      { name: '盆栽', prefer: 'south', dir: 'down' },
      { name: '地球儀', prefer: 'south', dir: 'down' },
    ],
    usedGround,
  )

  const chestSpot = groundPlaced.find((p) => p.name === '木箱')
  if (chestSpot) {
    addItem(state, '乾糧', 10)
    addItem(state, '治療藥水', 4)
    placeAt(state, ground, chestSpot.x, chestSpot.y)
    try {
      deposit(state, ground, chestSpot.x, chestSpot.y, '乾糧', 6)
      if (itemDef('治療藥水')) deposit(state, ground, chestSpot.x, chestSpot.y, '治療藥水', 2)
    } catch {
      // 忽略
    }
  }
  const safeSpot = groundPlaced.find((p) => p.name === '保險箱')
  if (safeSpot) {
    placeAt(state, ground, safeSpot.x, safeSpot.y)
    depositMoney(state, ground, safeSpot.x, safeSpot.y, 12000)
  }

  // 一樓院子：2×2 大噴水池、2×1 鍛造爐、1×1 菜圃×2、小石燈籠與騎士石雕像
  const yardPlaced = placeDecorList(
    state,
    ground,
    'yard',
    [
      { name: '噴水池', prefer: 'west', dir: 'down' },  // 2×2 大噴泉
      { name: '鍛造爐', prefer: 'east', dir: 'down' },  // 2×1
      { name: '石燈籠', prefer: 'west', dir: 'down' },  // 精緻小件
      { name: '石雕像', prefer: 'east', dir: 'left' },
      { name: '菜圃', prefer: 'any', dir: 'down' },
      { name: '菜圃', prefer: 'any', dir: 'right' },
    ],
    usedGround,
  )
  const yardSeeds = itemRules.items.filter((i) => i.seed?.place === 'yard')
  const gardenPlots = yardPlaced.filter((p) => p.name === '菜圃')
  if (yardSeeds.length && gardenPlots.length) {
    for (let i = 0; i < gardenPlots.length; i++) {
      const seedName = yardSeeds[i % yardSeeds.length]!.name
      addItem(state, seedName, 1)
      const p = gardenPlots[i]!
      placeAt(state, ground, p.x, p.y)
      plant(state, ground, p.x, p.y, seedName)
      if (i === 0) {
        const cell = ground.cells[p.y * ground.width + p.x]!
        if (cell.crop) cell.crop.planted = { day: -10, hour: 8, minute: 0 }
      }
    }
  }

  // 二樓：主臥（四柱大床朝下 + 羽毛床朝上）與全套正交高階工坊（橫擺／豎擺）
  const upper1 = uppers[0]
  if (upper1) {
    const usedU1 = new Set<string>()
    placeDecorList(
      state,
      upper1,
      'indoor',
      [
        { name: '四柱大床', prefer: 'north', dir: 'down' },
        { name: '羽毛床', prefer: 'south', dir: 'up' },
        { name: '搖籃', prefer: 'north', dir: 'down' },
        { name: '衣櫃', prefer: 'north', dir: 'down' },
        { name: '織錦掛毯', prefer: 'north', dir: 'down' },
        { name: '羊毛地毯', prefer: 'center', dir: 'right' },
        { name: '書架', prefer: 'west', dir: 'right' },
        { name: '珠寶工作台', prefer: 'west', dir: 'right' },
        { name: '煉金實驗室', prefer: 'north', dir: 'down' },
        { name: '大型織布機', prefer: 'east', dir: 'left' },
        { name: '木工坊', prefer: 'east', dir: 'left' },
        { name: '鞣皮工坊', prefer: 'south', dir: 'down' },
        { name: '鐵皮櫃', prefer: 'west', dir: 'right' },
        { name: '盆栽', prefer: 'any', dir: 'down' },
      ],
      usedU1,
    )
  }

  // 地下室：陰涼酒窖、熟成室與發光菇床
  if (basement) {
    const usedB = new Set<string>()
    const bPlaced = placeDecorList(
      state,
      basement,
      'basement',
      [
        { name: '橡木桶', prefer: 'north', dir: 'down' },
        { name: '橡木桶', prefer: 'west', dir: 'right' },
        { name: '燻製架', prefer: 'north', dir: 'down' },
        { name: '醃缸', prefer: 'east', dir: 'down' },
        { name: '地窖貨架', prefer: 'north', dir: 'down' },
        { name: '地窖貨架', prefer: 'east', dir: 'left' },
        { name: '菇床', prefer: 'any', dir: 'down' },
        { name: '菇床', prefer: 'any', dir: 'right' },
        { name: '木箱', prefer: 'west', dir: 'right' },
      ],
      usedB,
    )
    for (const vesselName of ['橡木桶', '燻製架'] as const) {
      const spot = bPlaced.find((p) => p.name === vesselName)
      const vType = itemDef(vesselName)?.furniture?.vessel
      if (!spot || !vType) continue
      const recipes = agingRecipes(vType)
      if (!recipes.length) continue
      const rec = recipes[0]!
      for (const inp of rec.spec.inputs) addItem(state, inp.name, inp.qty)
      placeAt(state, basement, spot.x, spot.y)
      startAging(state, basement, spot.x, spot.y, rec.name)
      if (vesselName === '橡木桶') {
        const cell = basement.cells[spot.y * basement.width + spot.x]!
        if (cell.aging) cell.aging.started = { day: -30, hour: 8, minute: 0 }
      }
    }
    const bSeeds = itemRules.items.filter((i) => i.seed?.place === 'basement')
    const mSpot = bPlaced.find((p) => p.name === '菇床')
    if (bSeeds.length && mSpot) {
      addItem(state, bSeeds[0]!.name, 1)
      placeAt(state, basement, mSpot.x, mSpot.y)
      plant(state, basement, mSpot.x, mSpot.y, bSeeds[0]!.name)
    }
  }

  // 主角行囊備妥各類家具（含 3 種床、書桌、地毯、工坊等），方便老大進屋直接試轉試擺！
  const bagFurniture = [
    '四柱大床',
    '羽毛床',
    '木板床',
    '壁爐',
    '書架',
    '書桌',
    '羊毛地毯',
    '織錦掛毯',
    '盆栽',
    '屏風',
    '茶几',
    '石燈籠',
    '噴水池',
    '煉金實驗室',
    '珠寶工作台',
    '橡木桶',
    '保險箱',
    '傳送陣',
  ]
  for (const name of bagFurniture) addItem(state, name, 1)
  if (itemDef('傳送石')) addItem(state, '傳送石', 10)

  // 主角站在一樓室內開闊無家具的地板
  const indoorOpen = (() => {
    const cx = Math.floor(ground.width / 2)
    const cy = Math.floor(ground.height / 2) - 1
    const cands: { x: number; y: number; d: number }[] = []
    for (let y = 1; y < ground.height - 1; y++) {
      for (let x = 1; x < ground.width - 1; x++) {
        const c = ground.cells[y * ground.width + x]!
        if (c.kind === 'floor' && !c.furniture && !c.furnitureAnchor) {
          cands.push({ x, y, d: Math.hypot(x - cx, y - cy) })
        }
      }
    }
    cands.sort((a, b) => a.d - b.d)
    return cands[0]
  })()
  if (indoorOpen) {
    placeAt(state, ground, indoorOpen.x, indoorOpen.y)
  } else {
    const outIdx = ground.cells.findIndex((c) => c.dir === 'out')
    placeAt(state, ground, outIdx % ground.width, Math.floor(outIdx / ground.width))
  }

  state.money_cc = 50_000

  const payload = { state, narrations: {}, usage: {} }
  const json = JSON.stringify(payload, null, 2)
  parseSaveFile(json)

  const devOut = resolve('public/dev-house-decor-save.json')
  const userOut = resolve('..', 'house_decor_preview.json')
  writeFileSync(devOut, json, 'utf-8')
  writeFileSync(userOut, json, 'utf-8')

  const allFurn = furnitureIn(home)
  console.log(`✅ 星露谷正交精裝豪宅檢視檔已生成！`)
  console.log(`   房屋：${home.name}（${home.district}，共 ${home.floors.length} 層）`)
  console.log(`   已擺放家具：${allFurn.length} 件（舒適度 ${comfortOf(home, state)}）`)
  console.log(`   開發預覽檔：${devOut}`)
  console.log(`   老大匯入檔：${userOut}`)

  return { home, placedCount: allFurn.length, comfort: comfortOf(home, state), devOut, userOut }
}

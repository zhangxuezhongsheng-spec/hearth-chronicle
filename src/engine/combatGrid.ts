// 戰棋戰鬥地圖與網格規則（7×12，借鑑《博德之門 3》戰術設計）。
//
// - 尺寸：寬 12（x = 0..11）× 高 7（y = 0..6）。我方戰前部署在左側前三列（x = 0..2），敵方在右側（x = 8..11）。
// - 移動力：依靈巧（DEX）決定，不擲骰，每回合刷新；分段移動不花 AP，花 1 AP「疾跑」可再加一輪移動力。
// - 地形：ground（平地，1 移）、difficult（困難地形，2 移）、cover（半掩體，擋移動、不擋視線、遠程目標迴避 +2）、obstacle（高障礙，擋移動也擋視線）。
// - 距離：切比雪夫距離（斜角 1 格亦為相鄰），方便近戰 8 方向揮砍與 3×3 / 5×5 AOE。

import type { Rng } from './rng'
import type { AbilityAoe, AbilityDef, AbilityMove, AttrId } from './data'

export const BATTLE_W = 12
export const BATTLE_H = 7
/** 戰前部署允許的最大欄索引（0, 1, 2 即前三列） */
export const DEPLOY_MAX_X = 2

export type BattleTile = 'ground' | 'obstacle' | 'cover' | 'difficult' | 'void' | 'stairs' | 'ramp'
export type BattleTheme =
  | 'forest' | 'dungeon' | 'town' | 'indoor' | 'desert' | 'snow' | 'water' | 'arena'
  | 'graveyard' | 'castle' | 'lava' | 'swamp'

export const VALID_BATTLE_THEMES: ReadonlySet<BattleTheme> = new Set<BattleTheme>([
  'forest', 'dungeon', 'town', 'indoor', 'desert', 'snow', 'water', 'arena',
  'graveyard', 'castle', 'lava', 'swamp',
])

/** 將任意地貌字串正規化為合法戰場主題（如特殊地圖的 cave／cavern 統一映至 dungeon，杜絕未知主題導致 3D 高低差崩潰） */
export function normalizeBattleTheme(theme: string | undefined, fallback: BattleTheme = 'dungeon'): BattleTheme {
  if (!theme) return fallback
  if (VALID_BATTLE_THEMES.has(theme as BattleTheme)) return theme as BattleTheme
  const t = theme.toLowerCase()
  if (t === 'cave' || t === 'cavern' || t === 'grotto' || t === 'crypt' || t === 'prison' || t === 'ruin') return 'dungeon'
  if (t === 'keep' || t === 'fort' || t === 'citadel') return 'castle'
  return fallback
}

/** 由當前所在大世界地圖格與周邊地形提取的戰場地貌提示 */
export interface BattleTerrainHint {
  /** 地圖或世界 Boss 明確指定的地貌主題 */
  biome?: BattleTheme
  /** 玩家開戰時腳下格子的種類 */
  cellKind?: string
  /** 玩家周圍 3×3 鄰格的地形種類 */
  nearbyKinds?: string[]
}
/** 戰棋單位朝向（北/南/東/西） */
export type Facing = 'N' | 'S' | 'E' | 'W'
/** 攻擊方向相對關係：正面 / 側襲(+30%) / 背襲(+50%) */
export type FlankKind = 'front' | 'side' | 'back'

export const FLANK_MULT: Record<FlankKind, number> = {
  front: 1,
  side: 1.3,
  back: 1.5,
}

export const FACING_NAME: Record<Facing, string> = {
  N: '北',
  S: '南',
  E: '東',
  W: '西',
}

/** 依位移或目標方向算出 4 向朝向 */
export function facingFromDelta(dx: number, dy: number, fallback: Facing = 'E'): Facing {
  if (dx === 0 && dy === 0) return fallback
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'E' : 'W'
  return dy > 0 ? 'S' : 'N'
}

/** 依攻擊者與目標座標及目標朝向，判定本次攻擊屬於正面／側襲／背襲 */
export function flankRelation(attackerPos: BattlePos, targetPos: BattlePos, targetFacing: Facing): FlankKind {
  const vx = attackerPos.x - targetPos.x
  const vy = attackerPos.y - targetPos.y
  if (vx === 0 && vy === 0) return 'front'
  const fx = targetFacing === 'E' ? 1 : targetFacing === 'W' ? -1 : 0
  const fy = targetFacing === 'S' ? 1 : targetFacing === 'N' ? -1 : 0
  const dot = vx * fx + vy * fy
  const cross = Math.abs(vx * fy - vy * fx)
  if (dot < 0 && Math.abs(dot) >= cross) return 'back'
  if (dot > 0 && dot >= cross) return 'front'
  return 'side'
}

export interface BattlePos {
  x: number
  y: number
}

/** 戰棋單位占地尺寸（預設 1×1；巨型 Boss 如黑翼災龍為 3×2 共占 6 格，pos 為左上角錨點） */
export interface UnitFootprint {
  w: number
  h: number
}

export function unitFootprint(fp?: UnitFootprint): UnitFootprint {
  const w = Math.max(1, Math.floor(fp?.w ?? 1))
  const h = Math.max(1, Math.floor(fp?.h ?? 1))
  return { w, h }
}

/** 取得單位以左上角 pos 為錨點所佔據的全部格子清單 */
export function footprintCells(pos: BattlePos, fp?: UnitFootprint): BattlePos[] {
  const { w, h } = unitFootprint(fp)
  if (w === 1 && h === 1) return [{ x: pos.x, y: pos.y }]
  const out: BattlePos[] = []
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      out.push({ x: pos.x + dx, y: pos.y + dy })
    }
  }
  return out
}

/** 計算兩個（可能多格）單位之間的最短切比雪夫距離：任一佔據格貼近即為相鄰 1 格 */
export function unitGridDist(
  aPos: BattlePos,
  aFp: UnitFootprint | undefined,
  bPos: BattlePos,
  bFp: UnitFootprint | undefined,
): number {
  const a = unitFootprint(aFp)
  const b = unitFootprint(bFp)
  if (a.w === 1 && a.h === 1 && b.w === 1 && b.h === 1) {
    return Math.max(Math.abs(aPos.x - bPos.x), Math.abs(aPos.y - bPos.y))
  }
  const dx = Math.max(0, aPos.x - (bPos.x + b.w - 1), bPos.x - (aPos.x + a.w - 1))
  const dy = Math.max(0, aPos.y - (bPos.y + b.h - 1), bPos.y - (aPos.y + a.h - 1))
  return Math.max(dx, dy)
}

/** 判斷單位以 pos 為左上錨點是否可完整容納於戰場並避開指定阻擋集（多格單位必須站在同一層高或平緩地） */
export function canOccupyFootprint(
  grid: BattleGrid,
  pos: BattlePos,
  fp: UnitFootprint | undefined,
  blocked: Set<string>,
  allyAllowed?: Set<string>,
): boolean {
  const cells = footprintCells(pos, fp)
  let baseElev: number | null = null
  for (const c of cells) {
    const tile = tileAt(grid, c.x, c.y)
    if (!isPassableTile(tile)) return false
    const k = posKey(c.x, c.y)
    if (blocked.has(k) && !(allyAllowed && allyAllowed.has(k))) return false
    const e = elevationAt(grid, c.x, c.y)
    if (baseElev === null) baseElev = e
    else if (Math.abs(e - baseElev) > 0.55) return false
  }
  return true
}

export interface BattleGrid {
  width: number
  height: number
  theme: BattleTheme
  /** 長度 = width * height，索引 y * width + x */
  tiles: BattleTile[]
  /** 允許戰前部署的左側欄數（依地圖寬度自適應：小圖 2 欄，中大圖 3 欄） */
  deployCols: number
  /** 每格層高（長度 = width * height）：0 = 基準地、1 = 一層高台、2 = 二層制高點；樓梯／斜坡為 0.5 或 1.5 */
  elevations?: number[]
  /** 樓梯／斜坡格的高處朝向（指向較高一層相鄰格，供尋路進出檢核與 3D/2D 繪製） */
  rampDirs?: (Facing | null)[]
  /** 本場隨機生成的戰場輪廓與高低差格局名稱 */
  layoutName?: string
}

export interface BattleGridGenerateOptions {
  /** 參戰總人數（我方＋友軍＋敵方），人數越多地圖越大 */
  participantCount?: number
  /** 是否包含多格巨型 Boss（自動保證足夠寬闊的場地） */
  hasGiant?: boolean
}

export interface ReachableCell {
  x: number
  y: number
  cost: number
  path: BattlePos[]
}

export function posKey(x: number, y: number): string {
  return `${x},${y}`
}

export function inGrid(grid: BattleGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height
}

export function tileAt(grid: BattleGrid, x: number, y: number): BattleTile | undefined {
  if (!inGrid(grid, x, y)) return undefined
  return grid.tiles[y * grid.width + x]
}

export function isPassableTile(tile: BattleTile | undefined): boolean {
  return tile === 'ground' || tile === 'difficult' || tile === 'stairs' || tile === 'ramp'
}

export function isVoidTile(tile: BattleTile | undefined): boolean {
  return tile === undefined || tile === 'void'
}

export function isSlopeTile(tile: BattleTile | undefined): boolean {
  return tile === 'stairs' || tile === 'ramp'
}

export function elevationAt(grid: BattleGrid, x: number, y: number): number {
  if (!inGrid(grid, x, y)) return 0
  if (!grid.elevations || grid.elevations.length !== grid.width * grid.height) return 0
  return grid.elevations[y * grid.width + x] ?? 0
}

export function rampDirAt(grid: BattleGrid, x: number, y: number): Facing | null {
  if (!inGrid(grid, x, y)) return null
  if (!grid.rampDirs || grid.rampDirs.length !== grid.width * grid.height) return null
  return grid.rampDirs[y * grid.width + x] ?? null
}

/** 方向向量：依 Facing 回傳 (dx, dy) */
export function facingDelta(dir: Facing): [number, number] {
  if (dir === 'E') return [1, 0]
  if (dir === 'W') return [-1, 0]
  if (dir === 'S') return [0, 1]
  return [0, -1]
}

/**
 * 判斷兩相鄰正交格之間是否可步行跨步（強制高低差規則）：
 * - 必須目標格可通行；
 * - 兩格層高差必須 ≤ 0.55（平地 0↔0 / 1↔1 / 2↔2 或經過樓梯／斜坡 0↔0.5↔1 / 1↔1.5↔2）；
 * - 若踏入或踏出樓梯／斜坡格，除並排同高階梯橫移外，必須沿樓梯軸向（低端進、高端出）進出，杜絕從懸崖側面翻越！
 */
export function canStepBetween(grid: BattleGrid, from: BattlePos, to: BattlePos): boolean {
  if (!inGrid(grid, from.x, from.y) || !inGrid(grid, to.x, to.y)) return false
  const tFrom = tileAt(grid, from.x, from.y)
  const tTo = tileAt(grid, to.x, to.y)
  if (!isPassableTile(tTo)) return false
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false

  const eFrom = elevationAt(grid, from.x, from.y)
  const eTo = elevationAt(grid, to.x, to.y)
  if (Math.abs(eTo - eFrom) > 0.55) return false

  // 樓梯／斜坡側邊護牆檢核：只允許沿高－低軸向進出，或與同高相鄰樓梯並排橫移
  const checkSlopeAxis = (sx: number, sy: number, stepDx: number, stepDy: number, otherElev: number, otherIsSlope: boolean) => {
    const dir = rampDirAt(grid, sx, sy)
    if (!dir) return true
    const [rx, ry] = facingDelta(dir)
    const alongAxis = (stepDx === rx && stepDy === ry) || (stepDx === -rx && stepDy === -ry)
    if (alongAxis) return true
    // 並排雙寬樓梯彼此同高（同為 0.5 或 1.5）允許橫移
    return otherIsSlope && Math.abs(otherElev - elevationAt(grid, sx, sy)) < 0.05
  }

  if (isSlopeTile(tTo) && !checkSlopeAxis(to.x, to.y, dx, dy, eFrom, isSlopeTile(tFrom))) return false
  if (isSlopeTile(tFrom) && !checkSlopeAxis(from.x, from.y, dx, dy, eTo, isSlopeTile(tTo))) return false
  return true
}

export type ElevationTier = 'low' | 'flat' | 'high'

export const ELEVATION_TIER_NAME: Record<ElevationTier, string> = {
  low: '低地',
  flat: '平地',
  high: '高地',
}

/** 將連續層高（低地 -1／樓梯 -0.5／平地 0／樓梯 +0.5／高地 +1）歸類為三種戰術高度 */
export function elevationTier(elev: number): ElevationTier {
  if (elev <= -0.75) return 'low'
  if (elev >= 0.75) return 'high'
  return 'flat'
}

export function elevationTierName(elev: number): string {
  return ELEVATION_TIER_NAME[elevationTier(elev)]
}

/**
 * 計算攻擊者相對於目標的高度階差（正值 = 高打低，負值 = 低打高）：
 * - 高地(+1) 打 低地(-1) → +2
 * - 高地(+1) 打 平地(0) 或 平地(0) 打 低地(-1) → +1
 * - 同高度（含相鄰半階樓梯 ±0.5） → 0
 * - 低地(-1) 打 平地(0) 或 平地(0) 打 高地(+1) → -1
 * - 低地(-1) 打 高地(+1) → -2
 */
export function elevationDiff(grid: BattleGrid, from: BattlePos, to: BattlePos): number {
  const raw = elevationAt(grid, from.x, from.y) - elevationAt(grid, to.x, to.y)
  if (raw >= 1.75) return 2
  if (raw >= 0.75) return 1
  if (raw <= -1.75) return -2
  if (raw <= -0.75) return -1
  return 0
}

export interface ElevationCombatMod {
  diff: number
  /** +1 = 高打低優勢（2d20 取高）、-1 = 低打高劣勢（2d20 取低）、0 = 同高普通 */
  adv: -1 | 0 | 1
  /** 高地打低地 +2、高打低一階 +1、同高或低打高 0 */
  hitBonus: number
  fromTier: ElevationTier
  toTier: ElevationTier
  label: string
}

/**
 * 高低差優劣勢與命中檢定加值（所有真實擲骰與 UI 預判共享的唯一真相來源）：
 * 1. 高打低一階（高地→平地 或 平地→低地）：優勢 + 命中檢定 +1
 * 2. 高地打低地（跨兩階）：優勢 + 命中檢定 +2
 * 3. 低打高（低地→平地、平地→高地、低地→高地）：劣勢
 */
export function elevationCombatMod(grid: BattleGrid, from: BattlePos, to: BattlePos): ElevationCombatMod {
  const fromTier = elevationTier(elevationAt(grid, from.x, from.y))
  const toTier = elevationTier(elevationAt(grid, to.x, to.y))
  const diff = elevationDiff(grid, from, to)
  if (diff >= 2) {
    return { diff, adv: 1, hitBonus: 2, fromTier, toTier, label: '高地壓制（高地→低地）' }
  }
  if (diff >= 1) {
    return { diff, adv: 1, hitBonus: 1, fromTier, toTier, label: `高地優勢（${ELEVATION_TIER_NAME[fromTier]}→${ELEVATION_TIER_NAME[toTier]}）` }
  }
  if (diff <= -2) {
    return { diff, adv: -1, hitBonus: 0, fromTier, toTier, label: '低地仰攻（低地→高地）' }
  }
  if (diff <= -1) {
    return { diff, adv: -1, hitBonus: 0, fromTier, toTier, label: `低地仰攻（${ELEVATION_TIER_NAME[fromTier]}→${ELEVATION_TIER_NAME[toTier]}）` }
  }
  return { diff: 0, adv: 0, hitBonus: 0, fromTier, toTier, label: '' }
}

/**
 * 近戰高度檢核：近戰類攻擊與近戰技能無法跨高度攻擊（低打高、高打低皆不行）。
 * 僅允許同一高度（含直接相連的半階樓梯／斜坡 ±0.5）間交戰；跨越完整一層高度（≥ 1）必為 false。
 */
export function canMeleeAcrossElevation(
  grid: BattleGrid,
  from: BattlePos,
  to: BattlePos,
  fromFootprint?: UnitFootprint,
  toFootprint?: UnitFootprint,
  maxRange?: number,
): boolean {
  const aCells = footprintCells(from, fromFootprint)
  const tCells = footprintCells(to, toFootprint)
  return aCells.some((ac) => tCells.some((tc) => {
    if (maxRange !== undefined && gridDist(ac, tc) > maxRange) return false
    return Math.abs(elevationAt(grid, ac.x, ac.y) - elevationAt(grid, tc.x, tc.y)) <= 0.55
  }))
}

export function tileMoveCost(tile: BattleTile | undefined): number {
  return tile === 'difficult' ? 2 : 1
}

/** 切比雪夫距離（D&D 5e / 戰棋通用：斜角 1 格也是相鄰 1 格） */
export function gridDist(a: BattlePos, b: BattlePos): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
}

export function manhattanDist(a: BattlePos, b: BattlePos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

/**
 * 每回合基礎移動力（完全由靈巧 DEX 決定，不擲骰）：
 * DEX 8-9 → 2 格；10-11 → 3 格；12-13 → 4 格；14-15 → 5 格；16-17 → 6 格；18+ → 7 格。
 */
export function moveRangeFor(dex: number): number {
  return Math.max(2, Math.min(7, 3 + Math.floor((dex - 10) / 2)))
}

function themeFromCellKind(kind: string | undefined): BattleTheme | undefined {
  if (!kind) return undefined
  switch (kind) {
    case 'lava_pool':
    case 'ash_ground':
    case 'obsidian_rock':
      return 'lava'
    case 'bog_mire':
    case 'swamp_ground':
    case 'rot_stump':
      return 'swamp'
    case 'grave_ground':
    case 'tombstone':
    case 'dead_tree':
      return 'graveyard'
    case 'castle_floor':
    case 'battlement':
    case 'rampart':
      return 'castle'
    case 'sand':
      return 'desert'
    case 'snow':
    case 'snow_tree':
      return 'snow'
    case 'water':
    case 'bridge':
      return 'water'
    case 'grass':
    case 'tallgrass':
    case 'bush':
    case 'tree':
    case 'trail':
      return 'forest'
    case 'carpet':
    case 'counter':
    case 'table':
    case 'bed':
    case 'fireplace':
      return 'indoor'
    case 'alley':
    case 'plaza':
    case 'cobble':
      return 'town'
    default:
      return undefined
  }
}

/** 依地點、場景名稱、當前所在格與周邊地形決定戰場美術主題 */
export function battleThemeFor(
  locationId: string,
  scene?: string,
  arena?: boolean,
  areaKind?: string,
  hint?: BattleTerrainHint,
): BattleTheme {
  if (arena) return 'arena'
  // 1) 強特徵格子（岩漿、毒沼、墓地、古堡、沙漠、雪原、水域等）優先直接決定戰場地貌
  const directCell = themeFromCellKind(hint?.cellKind)
  if (directCell && ['lava', 'swamp', 'graveyard', 'castle', 'desert', 'snow', 'water'].includes(directCell)) {
    return directCell
  }
  // 2) 地圖或世界 Boss 明確指定的地貌（自動正規化如 cave -> dungeon，確保必為合法 3D 主題）
  if (hint?.biome) return normalizeBattleTheme(hint.biome)
  // 3) 周圍 3×3 鄰格若有顯著特殊地貌，也直接帶入戰場
  if (hint?.nearbyKinds?.length) {
    const counts = new Map<BattleTheme, number>()
    for (const nk of hint.nearbyKinds) {
      const th = themeFromCellKind(nk)
      if (!th) continue
      counts.set(th, (counts.get(th) ?? 0) + 1)
    }
    let best: BattleTheme | undefined
    let bestN = 0
    for (const [th, n] of counts) {
      if (th === 'forest' && counts.size > 1) continue
      if (n > bestN) {
        best = th
        bestN = n
      }
    }
    if (best && bestN >= 2) return best
  }
  if (directCell) return directCell
  // 4) 回退至地點與場景關鍵詞
  const text = `${locationId} ${scene ?? ''}`
  if (/熔|炎|火山|煉獄|焦|硫磺|caldera|molten|lava|volcano|ember/.test(text)) return 'lava'
  if (/沼|澤|瘴|腐沼|毒蕈|bog|swamp|marsh|mire/.test(text)) return 'swamp'
  if (/墓|墳|塚|陵|亡靈|寂墓|grave|crypt|tomb|boneyard|necropolis/.test(text)) return 'graveyard'
  if (/城堡|古堡|堡壘|王座|聖堂|汗堡|王庭|castle|citadel|keep|fort|cathedral|spire/.test(text)) return 'castle'
  if (/雪|冰|霜|凍|寒|north|frost|glacier|snow/.test(text)) return 'snow'
  if (/沙|戈壁|荒漠|綠洲|赤岩|流沙|蜃樓|法老|desert|sand|oasis|west|canyon|mirage/.test(text)) return 'desert'
  if (/海|港|河|溪|湖|水|船|礁|潮|珊瑚|coast|port|river|canglue|water|reef|grotto|shipwreck/.test(text)) return 'water'
  if (areaKind === 'dungeon' || /地城|地下|遺跡|洞|窟|深淵|秘宮|地牢|地宮|秘庫|dungeon|cave|ruin|prison|vault/.test(text)) return 'dungeon'
  if (/酒館|旅店|室內|屋|廳|房|店|神殿|公會|宅|indoor|tavern|inn|temple/.test(text)) return 'indoor'
  if (/林|森|草|野|郊|山|谷|田|竹|farm|forest|wild|outskirts/.test(text) || areaKind === 'wild' || areaKind === 'road') return 'forest'
  if (areaKind === 'settlement' || /城|鎮|街|巷|市|廣場|村|dawnlight|soriel/.test(text)) return 'town'
  return 'forest'
}

/** Bresenham 視線檢查：高障礙 obstacle 或高於起終點的高臺崖壁會阻擋視線；距離 ≤ 2 或起終點自身不阻擋 */
export function hasLineOfSight(grid: BattleGrid, from: BattlePos, to: BattlePos): boolean {
  if (gridDist(from, to) <= 2) return true
  const maxEndElev = Math.max(elevationAt(grid, from.x, from.y), elevationAt(grid, to.x, to.y))
  let x0 = from.x
  let y0 = from.y
  const x1 = to.x
  const y1 = to.y
  const dx = Math.abs(x1 - x0)
  const dy = Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx - dy
  while (x0 !== x1 || y0 !== y1) {
    if (!(x0 === from.x && y0 === from.y) && !(x0 === x1 && y0 === y1)) {
      const midTile = tileAt(grid, x0, y0)
      if (midTile === 'obstacle') return false
      if (midTile !== 'void' && elevationAt(grid, x0, y0) > maxEndElev + 0.6) return false
    }
    const e2 = err * 2
    if (e2 > -dy) { err -= dy; x0 += sx }
    if (e2 < dx) { err += dx; y0 += sy }
  }
  return true
}

/** 半掩體判定：遠程攻擊（距離 ≥ 3）時，若射線經過半掩體 cover 或目標緊鄰攻擊側的掩體/障礙，目標獲得迴避 +2 */
export function hasCover(grid: BattleGrid, from: BattlePos, to: BattlePos): boolean {
  if (gridDist(from, to) < 3) return false
  // 1) 檢查目標面朝攻擊者方向的緊鄰格是否有 cover 或 obstacle
  const stepX = Math.sign(from.x - to.x)
  const stepY = Math.sign(from.y - to.y)
  const adjChecks: BattlePos[] = []
  if (stepX !== 0) adjChecks.push({ x: to.x + stepX, y: to.y })
  if (stepY !== 0) adjChecks.push({ x: to.x, y: to.y + stepY })
  for (const p of adjChecks) {
    const t = tileAt(grid, p.x, p.y)
    if (t === 'cover' || t === 'obstacle') return true
  }
  // 2) 檢查射線中途是否穿過 cover
  let x0 = from.x
  let y0 = from.y
  const dx = Math.abs(to.x - x0)
  const dy = Math.abs(to.y - y0)
  const sx = x0 < to.x ? 1 : -1
  const sy = y0 < to.y ? 1 : -1
  let err = dx - dy
  while (x0 !== to.x || y0 !== to.y) {
    if (!(x0 === from.x && y0 === from.y) && !(x0 === to.x && y0 === to.y)) {
      if (tileAt(grid, x0, y0) === 'cover') return true
    }
    const e2 = err * 2
    if (e2 > -dy) { err -= dy; x0 += sx }
    if (e2 < dx) { err += dx; y0 += sy }
  }
  return false
}

const DIRS4: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

/**
 * 計算在移動力 budget 內所有可停留的格子（Dijkstra）。
 * - 不能走進 obstacle / cover 或敵人佔據格。
 * - 可以穿過友軍佔據格，但不能停在上面。
 * - 困難地形 difficult 每格消耗 2 點移動力。
 */
export function reachableTiles(
  grid: BattleGrid,
  start: BattlePos,
  budget: number,
  allOccupied: Set<string>,
  allyOccupied: Set<string>,
  footprint?: UnitFootprint,
): Map<string, ReachableCell> {
  const result = new Map<string, ReachableCell>()
  if (budget <= 0) return result
  const fp = unitFootprint(footprint)
  const multi = fp.w > 1 || fp.h > 1
  const startKey = posKey(start.x, start.y)
  const dist = new Map<string, number>([[startKey, 0]])
  const prev = new Map<string, BattlePos>()
  const queue: { x: number; y: number; cost: number }[] = [{ x: start.x, y: start.y, cost: 0 }]

  while (queue.length > 0) {
    // 取最小 cost 節點（地圖僅 84 格，線性掃描極快）
    let bestIdx = 0
    for (let i = 1; i < queue.length; i++) if (queue[i]!.cost < queue[bestIdx]!.cost) bestIdx = i
    const cur = queue.splice(bestIdx, 1)[0]!
    const curKey = posKey(cur.x, cur.y)
    if (cur.cost > (dist.get(curKey) ?? Infinity)) continue

    for (const [dx, dy] of DIRS4) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const tile = tileAt(grid, nx, ny)
      if (!multi) {
        if (!canStepBetween(grid, cur, { x: nx, y: ny })) continue
        const nk = posKey(nx, ny)
        // 敵人擋路不可穿過；友軍可穿過不可停留
        if (allOccupied.has(nk) && !allyOccupied.has(nk)) continue
      } else {
        if (!canOccupyFootprint(grid, { x: nx, y: ny }, fp, allOccupied, allyOccupied)) continue
        if (Math.abs(elevationAt(grid, nx, ny) - elevationAt(grid, cur.x, cur.y)) > 0.55) continue
      }
      const nk = posKey(nx, ny)
      const nextCost = cur.cost + tileMoveCost(tile)
      if (nextCost > budget) continue
      if (nextCost < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nextCost)
        prev.set(nk, { x: cur.x, y: cur.y })
        queue.push({ x: nx, y: ny, cost: nextCost })
      }
    }
  }

  for (const [k, cost] of dist) {
    if (k === startKey) continue
    const [xs, ys] = k.split(',')
    const x = Number(xs)
    const y = Number(ys)
    if (!multi ? allOccupied.has(k) : !canOccupyFootprint(grid, { x, y }, fp, allOccupied)) continue
    const path: BattlePos[] = []
    let curr: BattlePos | undefined = { x, y }
    while (curr && posKey(curr.x, curr.y) !== startKey) {
      path.push(curr)
      curr = prev.get(posKey(curr.x, curr.y))
    }
    path.reverse()
    result.set(k, { x, y, cost, path })
  }
  return result
}

/** 無預算限制的最短路徑（AI 尋路朝目標逼近用），回傳不含起點的路徑 */
export function findBestApproachPath(
  grid: BattleGrid,
  start: BattlePos,
  goalCheck: (p: BattlePos) => boolean,
  allOccupied: Set<string>,
  allyOccupied: Set<string>,
  footprint?: UnitFootprint,
): BattlePos[] | null {
  const fp = unitFootprint(footprint)
  const multi = fp.w > 1 || fp.h > 1
  const startKey = posKey(start.x, start.y)
  const dist = new Map<string, number>([[startKey, 0]])
  const prev = new Map<string, BattlePos>()
  const queue: { x: number; y: number; cost: number }[] = [{ x: start.x, y: start.y, cost: 0 }]

  while (queue.length > 0) {
    let bestIdx = 0
    for (let i = 1; i < queue.length; i++) if (queue[i]!.cost < queue[bestIdx]!.cost) bestIdx = i
    const cur = queue.splice(bestIdx, 1)[0]!
    const curKey = posKey(cur.x, cur.y)
    if (cur.cost > (dist.get(curKey) ?? Infinity)) continue
    const canStop = !multi ? !allOccupied.has(curKey) : canOccupyFootprint(grid, cur, fp, allOccupied)
    if (curKey !== startKey && canStop && goalCheck(cur)) {
      const path: BattlePos[] = []
      let p: BattlePos | undefined = { x: cur.x, y: cur.y }
      while (p && posKey(p.x, p.y) !== startKey) {
        path.push(p)
        p = prev.get(posKey(p.x, p.y))
      }
      path.reverse()
      return path
    }
    for (const [dx, dy] of DIRS4) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const tile = tileAt(grid, nx, ny)
      if (!multi) {
        if (!canStepBetween(grid, cur, { x: nx, y: ny })) continue
        const nk = posKey(nx, ny)
        if (allOccupied.has(nk) && !allyOccupied.has(nk)) continue
      } else {
        if (!canOccupyFootprint(grid, { x: nx, y: ny }, fp, allOccupied, allyOccupied)) continue
        if (Math.abs(elevationAt(grid, nx, ny) - elevationAt(grid, cur.x, cur.y)) > 0.55) continue
      }
      const nk = posKey(nx, ny)
      const nc = cur.cost + tileMoveCost(tile)
      if (nc < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nc)
        prev.set(nk, { x: cur.x, y: cur.y })
        queue.push({ x: nx, y: ny, cost: nc })
      }
    }
  }
  return null
}

/** 計算 AOE 技能涵蓋的所有有效格子 */
export function aoeCells(grid: BattleGrid, origin: BattlePos, center: BattlePos, aoe: AbilityAoe): BattlePos[] {
  const out: BattlePos[] = []
  const seen = new Set<string>()
  const add = (x: number, y: number) => {
    if (!inGrid(grid, x, y)) return
    const k = posKey(x, y)
    if (seen.has(k)) return
    seen.add(k)
    out.push({ x, y })
  }

  if (aoe.shape === 'square') {
    for (let dy = -aoe.radius; dy <= aoe.radius; dy++) {
      for (let dx = -aoe.radius; dx <= aoe.radius; dx++) {
        const nx = center.x + dx
        const ny = center.y + dy
        const t = tileAt(grid, nx, ny)
        if (inGrid(grid, nx, ny) && t !== 'obstacle' && t !== 'void') add(nx, ny)
      }
    }
    return out
  }

  if (aoe.shape === 'self_area') {
    for (let dy = -aoe.radius; dy <= aoe.radius; dy++) {
      for (let dx = -aoe.radius; dx <= aoe.radius; dx++) {
        const nx = origin.x + dx
        const ny = origin.y + dy
        const t = tileAt(grid, nx, ny)
        if (inGrid(grid, nx, ny) && t !== 'obstacle' && t !== 'void') add(nx, ny)
      }
    }
    return out
  }

  if (aoe.shape === 'line') {
    const dx = center.x - origin.x
    const dy = center.y - origin.y
    const len = Math.hypot(dx, dy)
    if (len < 0.01) return out
    const ux = dx / len
    const uy = dy / len
    for (let step = 1; step <= aoe.radius; step++) {
      const nx = Math.round(origin.x + ux * step)
      const ny = Math.round(origin.y + uy * step)
      if (!inGrid(grid, nx, ny)) break
      const t = tileAt(grid, nx, ny)
      if (t === 'obstacle') break
      if (t !== 'void') add(nx, ny)
    }
    return out
  }

  // cone：從 origin 朝 center 方向展開，距離 1..radius，夾角約 ±45°
  const dx = center.x - origin.x
  const dy = center.y - origin.y
  const baseAngle = Math.atan2(dy, dx)
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const d = gridDist(origin, { x, y })
      if (d < 1 || d > aoe.radius) continue
      const ang = Math.atan2(y - origin.y, x - origin.x)
      let diff = Math.abs(ang - baseAngle)
      if (diff > Math.PI) diff = Math.PI * 2 - diff
      const t = tileAt(grid, x, y)
      if (diff <= Math.PI / 4 + 0.15 && t !== 'obstacle' && t !== 'void' && hasLineOfSight(grid, origin, { x, y })) {
        add(x, y)
      }
    }
  }
  return out
}

/** 計算擊退後的最終落點（撞到障礙物/邊界/他人會提前停下並回傳 collided: true；完整檢核多格占地） */
export function pushDestination(
  grid: BattleGrid,
  from: BattlePos,
  target: BattlePos,
  dist: number,
  occupied: Set<string>,
  footprint?: UnitFootprint,
): { pos: BattlePos; moved: number; collided: boolean } {
  const fp = unitFootprint(footprint)
  const sx = Math.sign(target.x - from.x)
  const sy = Math.sign(target.y - from.y)
  if (sx === 0 && sy === 0) return { pos: { ...target }, moved: 0, collided: false }
  let cx = target.x
  let cy = target.y
  let moved = 0
  let collided = false
  for (let i = 0; i < dist; i++) {
    const nx = cx + sx
    const ny = cy + sy
    const nextPos = { x: nx, y: ny }
    // 撞到障礙／空缺邊界／他人或高於當前的高台崖壁都會撞停並觸發撞牆傷（往低處推下懸崖則允許！）
    const curElev = Math.max(...footprintCells({ x: cx, y: cy }, fp).map((c) => elevationAt(grid, c.x, c.y)))
    const nextCells = footprintCells(nextPos, fp)
    const climbingCliff = nextCells.some((c) => inGrid(grid, c.x, c.y) && elevationAt(grid, c.x, c.y) > curElev + 0.55)
    if (climbingCliff || !canOccupyFootprint(grid, nextPos, fp, occupied)) {
      collided = true
      break
    }
    cx = nx
    cy = ny
    moved++
  }
  return { pos: { x: cx, y: cy }, moved, collided }
}

/** 拉近落點：把目標往施法者拉近 dist 格（完整檢核多格占地與邊界） */
export function pullDestination(
  grid: BattleGrid,
  from: BattlePos,
  target: BattlePos,
  dist: number,
  occupied: Set<string>,
  footprint?: UnitFootprint,
): { pos: BattlePos; moved: number } {
  const fp = unitFootprint(footprint)
  const sx = Math.sign(from.x - target.x)
  const sy = Math.sign(from.y - target.y)
  if (sx === 0 && sy === 0) return { pos: { ...target }, moved: 0 }
  let cx = target.x
  let cy = target.y
  let moved = 0
  for (let i = 0; i < dist; i++) {
    const nx = cx + sx
    const ny = cy + sy
    const nextPos = { x: nx, y: ny }
    const nextCells = footprintCells(nextPos, fp)
    if (nextCells.some((c) => c.x === from.x && c.y === from.y)) break
    if (!canOccupyFootprint(grid, nextPos, fp, occupied)) break
    cx = nx
    cy = ny
    moved++
  }
  return { pos: { x: cx, y: cy }, moved }
}

/** 後躍/撤退落點：背離威脅方向退後最多 dist 格（允許越過困難地形但避開障礙與佔位格；完整檢核多格占地） */
export function retreatDestination(
  grid: BattleGrid,
  actorPos: BattlePos,
  threatPos: BattlePos,
  dist: number,
  occupied: Set<string>,
  footprint?: UnitFootprint,
): BattlePos {
  const fp = unitFootprint(footprint)
  const dx = Math.sign(actorPos.x - threatPos.x) || -1
  const dy = Math.sign(actorPos.y - threatPos.y)
  let best = { ...actorPos }
  let bestScore = -1
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const p = { x, y }
      const dFromActor = gridDist(actorPos, p)
      if (dFromActor < 1 || dFromActor > dist) continue
      if (!canOccupyFootprint(grid, p, fp, occupied)) continue
      const away = gridDist(p, threatPos)
      const dirBonus = (x - actorPos.x) * dx + (y - actorPos.y) * dy
      const score = away * 10 + dirBonus * 2 + dFromActor
      if (score > bestScore) {
        bestScore = score
        best = p
      }
    }
  }
  return best
}

/**
 * 嚴格直線衝鋒路徑（僅允許同行或同列正交直線，不可拐彎、不可穿牆、不可穿人）：
 * - 回傳含起點至停靠落點（目標正前方 1 格）的完整逐格路徑；若已貼身則回傳 [actorPos]；若不在直線、超距或路徑受阻則回傳 null。
 */
export function chargeLinePath(
  grid: BattleGrid,
  actorPos: BattlePos,
  targetPos: BattlePos,
  maxDist: number,
  allOccupied: Set<string>,
  footprint?: UnitFootprint,
  targetFootprint?: UnitFootprint,
): BattlePos[] | null {
  const fp = unitFootprint(footprint)
  const multi = fp.w > 1 || fp.h > 1
  const dx = targetPos.x - actorPos.x
  const dy = targetPos.y - actorPos.y
  // 必須位於同一行或同一列的正交直線上
  if (dx !== 0 && dy !== 0) return null
  const dist = Math.abs(dx) + Math.abs(dy)
  if (dist < 1 || dist > maxDist) return null
  if (unitGridDist(actorPos, fp, targetPos, targetFootprint) <= 1) {
    return canMeleeAcrossElevation(grid, actorPos, targetPos, fp, targetFootprint, 1) ? [{ ...actorPos }] : null
  }

  const sx = Math.sign(dx)
  const sy = Math.sign(dy)
  const path: BattlePos[] = [{ ...actorPos }]
  for (let step = 1; step < dist; step++) {
    const nx = actorPos.x + sx * step
    const ny = actorPos.y + sy * step
    const nextPos = { x: nx, y: ny }
    const prevPos = path[path.length - 1]!
    if (!multi) {
      if (!inGrid(grid, nx, ny)) return null
      if (!canStepBetween(grid, prevPos, nextPos)) return null
      if (allOccupied.has(posKey(nx, ny))) return null
    } else {
      if (!canOccupyFootprint(grid, nextPos, fp, allOccupied)) return null
      if (Math.abs(elevationAt(grid, nx, ny) - elevationAt(grid, prevPos.x, prevPos.y)) > 0.55) return null
    }
    path.push(nextPos)
    if (unitGridDist(nextPos, fp, targetPos, targetFootprint) <= 1) break
  }
  // 最後一步衝撞屬於近戰命中，必須位於相同高度（禁止跨高度衝撞）
  const endPos = path[path.length - 1]!
  if (unitGridDist(endPos, fp, targetPos, targetFootprint) > 1) return null
  if (!canMeleeAcrossElevation(grid, endPos, targetPos, fp, targetFootprint, 1)) return null
  return path
}

/** 衝鋒落點：嚴格直線（同行或同列）衝鋒至目標正前方 1 格，無障礙且無單位阻擋 */
export function chargeDestination(
  grid: BattleGrid,
  actorPos: BattlePos,
  targetPos: BattlePos,
  maxDist: number,
  allOccupied: Set<string>,
  _allyOccupied?: Set<string>,
  footprint?: UnitFootprint,
  targetFootprint?: UnitFootprint,
): BattlePos | null {
  const path = chargeLinePath(grid, actorPos, targetPos, maxDist, allOccupied, footprint, targetFootprint)
  return path ? path[path.length - 1]! : null
}

/** 取得直線衝鋒技能在四個正交方向上可高亮的直線軌道格（遇到障礙或單位時，若該單位是敵人則包含該格後截斷） */
export function chargeReachableLineCells(
  grid: BattleGrid,
  actorPos: BattlePos,
  maxDist: number,
  allOccupied: Set<string>,
  foeOccupied: Set<string>,
): BattlePos[] {
  const out: BattlePos[] = []
  for (const [sx, sy] of DIRS4) {
    let prevPos: BattlePos = { ...actorPos }
    for (let step = 1; step <= maxDist; step++) {
      const nx = actorPos.x + sx * step
      const ny = actorPos.y + sy * step
      if (!inGrid(grid, nx, ny)) break
      const k = posKey(nx, ny)
      if (foeOccupied.has(k)) {
        if (canMeleeAcrossElevation(grid, prevPos, { x: nx, y: ny })) {
          out.push({ x: nx, y: ny })
        }
        break
      }
      if (!canStepBetween(grid, prevPos, { x: nx, y: ny }) || allOccupied.has(k)) break
      const curPos = { x: nx, y: ny }
      out.push(curPos)
      prevPos = curPos
    }
  }
  return out
}

/** 根據怪物名稱與武器屬性推斷基礎攻擊射程 */
export function inferEnemyWeaponRange(defId: string | undefined, name: string, weaponType: string, weaponAttr: AttrId): number {
  const s = `${defId ?? ''} ${name}`
  if (/弓|箭|弩|射手|狙|投矛|標槍|獵手|獵首|火槍|火銃|火砲|砲手|霹靂砲|遊擊|archer|ranger|bow|crossbow|musketeer|gunner|cannon|huntmaster|skirmisher/.test(s)) return 5
  if (/法師|術士|巫|鬼火|精靈|元素|雷靈|火靈|光泉|魔導|織法|祭司|司祭|眼魔|凝視|mage|wizard|caster|wisp/.test(s)) return 4
  if (weaponType === 'radiant' || weaponType === 'arcane' || weaponType === 'force' || weaponType === 'psychic') return 4
  if (/長槍|長戟|長鞭|觸手|巨蟒|巨人|巨龍|樹妖|藤蔓|長尾|巨魔|spear|halberd|whip|tentacle|giant|dragon/.test(s)) return 2
  if (weaponAttr === 'int' || weaponAttr === 'fai' || weaponAttr === 'cha') return 4
  return 1
}

/** 取得能力在戰棋地圖上的實際施法射程（武器技能取武器射程與技能射程較大值） */
export function abilityRangeFor(a: AbilityDef, weaponRange: number): number {
  const usesWeapon = !!a.damage?.some((d) => d.weapon)
  if (a.range !== undefined) {
    if (usesWeapon && a.range > 0 && a.range <= 2 && !a.aoe && !a.move) return Math.max(a.range, weaponRange)
    return a.range
  }
  if (a.target === 'self') return 0
  if (a.aoe?.shape === 'self_area') return 0
  if (usesWeapon) return Math.max(1, weaponRange)
  if (a.type === 'spell' || a.type === 'cantrip') return 5
  return Math.max(1, weaponRange)
}

/** 這個能力是否需要選定「地圖格子」（區域 AOE 或瞬移/跳躍） */
export function abilityNeedsTile(a: AbilityDef): boolean {
  if (a.move?.kind === 'teleport' || a.move?.kind === 'leap') return true
  if (a.aoe && (a.aoe.shape === 'square' || a.aoe.shape === 'line' || a.aoe.shape === 'cone')) return true
  return false
}

// ---- 程式化地形驅動隨機戰場生成器（7×12，每次開戰依當前地形地貌隨機重排障礙／掩體／困難地形） ----

interface ThemeTerrainProfile {
  /** 基礎高障礙格數量範圍 */
  obstacles: [number, number]
  /** 基礎半掩體格數量範圍 */
  covers: [number, number]
  /** 基礎困難地形格數量範圍 */
  difficults: [number, number]
  /** 偏好的程式化格局原型權重 */
  archetypes: ('scattered' | 'stream' | 'pillars' | 'ruin' | 'ridge' | 'groves')[]
}

const THEME_PROFILES: Record<BattleTheme, ThemeTerrainProfile> = {
  forest:    { obstacles: [3, 6], covers: [4, 7], difficults: [4, 8], archetypes: ['groves', 'stream', 'scattered', 'ridge'] },
  dungeon:   { obstacles: [4, 7], covers: [3, 6], difficults: [2, 5], archetypes: ['pillars', 'ruin', 'ridge', 'scattered'] },
  castle:    { obstacles: [4, 7], covers: [4, 7], difficults: [1, 4], archetypes: ['pillars', 'ruin', 'ridge'] },
  graveyard: { obstacles: [3, 6], covers: [5, 9], difficults: [3, 6], archetypes: ['scattered', 'groves', 'ruin', 'pillars'] },
  desert:    { obstacles: [2, 5], covers: [3, 6], difficults: [3, 7], archetypes: ['ridge', 'scattered', 'ruin'] },
  snow:      { obstacles: [3, 6], covers: [3, 6], difficults: [5, 9], archetypes: ['groves', 'stream', 'ridge', 'scattered'] },
  lava:      { obstacles: [3, 6], covers: [2, 5], difficults: [6, 11], archetypes: ['stream', 'ridge', 'ruin'] },
  swamp:     { obstacles: [2, 5], covers: [4, 7], difficults: [7, 12], archetypes: ['stream', 'groves', 'scattered'] },
  water:     { obstacles: [2, 5], covers: [3, 6], difficults: [6, 11], archetypes: ['stream', 'ridge', 'scattered'] },
  town:      { obstacles: [3, 5], covers: [4, 7], difficults: [1, 3], archetypes: ['pillars', 'ruin', 'scattered'] },
  indoor:    { obstacles: [2, 4], covers: [4, 7], difficults: [0, 2], archetypes: ['pillars', 'scattered', 'ruin'] },
  arena:     { obstacles: [3, 4], covers: [3, 5], difficults: [0, 2], archetypes: ['pillars', 'ruin'] },
}

const BLOCK_HINTS = new Set(['wall', 'tree', 'snow_tree', 'dead_tree', 'battlement', 'obsidian_rock', 'rock', 'rampart'])
const COVER_HINTS = new Set(['bush', 'tombstone', 'rot_stump', 'crate', 'barrel', 'table', 'fence'])
const DIFF_HINTS = new Set(['water', 'lava_pool', 'bog_mire', 'tallgrass', 'puddle', 'snow', 'sand'])

const STONE_THEMES = new Set<BattleTheme>(['dungeon', 'castle', 'town', 'indoor', 'arena', 'graveyard'])

type GridShapeKind = 'octagon' | 'canyon' | 'zigzag' | 'cross' | 'cliff_bay' | 'stepped_isle'
type ElevationPatternKind =
  | 'central_citadel'
  | 'twin_terraces'
  | 'tiered_ascent'
  | 'flank_bastion'
  | 'opposed_ridges'
  | 'stepped_mesa'

const SHAPE_LABEL: Record<GridShapeKind, string> = {
  octagon: '八角臺地',
  canyon: '束腰峽谷',
  zigzag: '斜軸折廊',
  cross: '十字聖壇',
  cliff_bay: '斷崖灣口',
  stepped_isle: '不規則浮臺',
}

const ELEV_LABEL: Record<ElevationPatternKind, string> = {
  central_citadel: '中央階梯高臺',
  twin_terraces: '雙翼高臺峽谷',
  tiered_ascent: '層疊登高階梯',
  flank_bastion: '單側懸崖堡壘',
  opposed_ridges: '對峙高坡',
  stepped_mesa: '三層孤峰祭壇',
}

/** 依參戰總人數與巨型 Boss 需求動態決定戰場寬高與部署欄數（人越多地圖越大） */
export function pickBattleGridSize(
  rng: Rng,
  opts?: BattleGridGenerateOptions,
): { width: number; height: number; deployCols: number } {
  const n = opts?.participantCount
  const giant = !!opts?.hasGiant
  let width: number
  let height: number
  if (giant || (n !== undefined && n >= 13)) {
    width = rng.int(14, 15)
    height = rng.int(8, 9)
  } else if (n !== undefined && n >= 10) {
    width = rng.int(13, 14)
    height = 8
  } else if (n !== undefined && n >= 7) {
    width = rng.int(12, 13)
    height = rng.int(7, 8)
  } else if (n !== undefined && n >= 4) {
    width = rng.int(10, 11)
    height = 7
  } else if (n !== undefined && n <= 3) {
    width = rng.int(9, 10)
    height = 6
  } else {
    width = rng.int(10, 13)
    height = rng.int(6, 8)
  }
  const deployCols = width <= 10 ? 2 : 3
  return { width, height, deployCols }
}

/** 依高低差與樓梯／斜坡通行規則檢查全圖連通性，並自動修通孤立高台或封堵障礙 */
function ensureConnectedWithElevation(
  grid: BattleGrid,
  preferredSlope: 'stairs' | 'ramp',
) {
  const { width, height, tiles } = grid
  const elevs = grid.elevations ?? (grid.elevations = Array.from({ length: width * height }, () => 0))
  const dirs = grid.rampDirs ?? (grid.rampDirs = Array.from({ length: width * height }, () => null))

  // 找左側部署區最靠中央的非 void 格作為 BFS 起點
  let start: BattlePos | null = null
  const midY = Math.floor(height / 2)
  const rowOrder = Array.from({ length: height }, (_, i) => i).sort((a, b) => Math.abs(a - midY) - Math.abs(b - midY))
  for (let x = 0; x < Math.min(width, grid.deployCols + 1) && !start; x++) {
    for (const y of rowOrder) {
      if (tiles[y * width + x] !== 'void') {
        start = { x, y }
        if (!isPassableTile(tiles[y * width + x])) tiles[y * width + x] = 'ground'
        break
      }
    }
  }
  if (!start) return

  const bfsReach = (): Set<string> => {
    const seen = new Set<string>([posKey(start!.x, start!.y)])
    const q: BattlePos[] = [start!]
    while (q.length) {
      const cur = q.shift()!
      for (const [dx, dy] of DIRS4) {
        const nx = cur.x + dx
        const ny = cur.y + dy
        if (!inGrid(grid, nx, ny)) continue
        const k = posKey(nx, ny)
        if (!seen.has(k) && canStepBetween(grid, cur, { x: nx, y: ny })) {
          seen.add(k)
          q.push({ x: nx, y: ny })
        }
      }
    }
    return seen
  }

  for (let pass = 0; pass < 24; pass++) {
    const seen = bfsReach()
    const unreached: BattlePos[] = []
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (isPassableTile(tiles[y * width + x]) && !seen.has(posKey(x, y))) {
          unreached.push({ x, y })
        }
      }
    }
    if (unreached.length === 0) break

    let fixed = false
    // 1) 優先尋找某個未連通格與已連通格恰好只隔一格同層障礙 → 打通該障礙
    for (const u of unreached) {
      const ue = elevs[u.y * width + u.x]!
      for (const [dx, dy] of DIRS4) {
        const mx = u.x + dx
        const my = u.y + dy
        if (!inGrid(grid, mx, my)) continue
        const mt = tiles[my * width + mx]
        if (mt === 'obstacle' || mt === 'cover') {
          const me = elevs[my * width + mx]!
          if (Math.abs(me - ue) <= 0.55) {
            tiles[my * width + mx] = 'ground'
            fixed = true
            break
          }
        }
      }
      if (fixed) break
    }
    if (fixed) continue

    // 2) 尋找未連通格緊鄰已連通格且高差恰好 1 層 → 嘗試把較低端改建為樓梯／斜坡並確保背後入口暢通
    for (const u of unreached) {
      const ue = elevs[u.y * width + u.x]!
      for (const [dx, dy] of DIRS4) {
        const vx = u.x + dx
        const vy = u.y + dy
        if (!inGrid(grid, vx, vy) || !seen.has(posKey(vx, vy))) continue
        const ve = elevs[vy * width + vx]!
        if (Math.abs(ue - ve) >= 0.9 && Math.abs(ue - ve) <= 1.1 && Number.isInteger(ue) && Number.isInteger(ve)) {
          const low = ue < ve ? u : { x: vx, y: vy }
          const high = ue < ve ? { x: vx, y: vy } : u
          const sdx = high.x - low.x
          const sdy = high.y - low.y
          const ex = low.x - sdx
          const ey = low.y - sdy
          if (
            inGrid(grid, ex, ey)
            && tiles[ey * width + ex] !== 'void'
            && !isSlopeTile(tiles[ey * width + ex])
            && Math.abs(elevs[ey * width + ex]! - elevs[low.y * width + low.x]!) < 0.05
          ) {
            tiles[ey * width + ex] = 'ground'
            tiles[high.y * width + high.x] = 'ground'
            tiles[low.y * width + low.x] = preferredSlope
            elevs[low.y * width + low.x] = elevs[high.y * width + high.x]! - 0.5
            dirs[low.y * width + low.x] = facingFromDelta(sdx, sdy)
            fixed = true
            break
          }
        }
      }
      if (fixed) break
    }
    if (fixed) continue

    // 3) 優先將未連通格對齊相鄰「非樓梯」已連通格的層高，使其可直步匯入主網
    for (const u of unreached) {
      for (const [dx, dy] of DIRS4) {
        const vx = u.x + dx
        const vy = u.y + dy
        if (!inGrid(grid, vx, vy) || !seen.has(posKey(vx, vy))) continue
        if (isSlopeTile(tiles[vy * width + vx])) continue
        const ve = elevs[vy * width + vx]!
        elevs[u.y * width + u.x] = Math.round(ve)
        if (isSlopeTile(tiles[u.y * width + u.x])) {
          tiles[u.y * width + u.x] = 'ground'
          dirs[u.y * width + u.x] = null
        }
        fixed = true
        break
      }
      if (fixed) break
    }
    if (fixed) continue

    // 4) 若未連通格被夾在樓梯側牆與懸崖之間形成 1 格死角，直接轉為半掩體岩石避免產生無法步入的孤格
    const u = unreached[0]!
    const adjSeenSlope = DIRS4.some(([dx, dy]) => {
      const vx = u.x + dx
      const vy = u.y + dy
      return inGrid(grid, vx, vy) && seen.has(posKey(vx, vy)) && isSlopeTile(tiles[vy * width + vx])
    })
    if (adjSeenSlope) {
      tiles[u.y * width + u.x] = 'cover'
      dirs[u.y * width + u.x] = null
      continue
    }

    // 5) 孤立小塊與已連通區隔著多格障礙／高台：朝起點方向逐步開路並齊平層高
    const sx = u.x > start.x ? -1 : u.x < start.x ? 1 : 0
    const sy = u.y > start.y ? -1 : u.y < start.y ? 1 : 0
    const nx = sx !== 0 ? u.x + sx : u.x
    const ny = sx !== 0 ? u.y : u.y + sy
    if (inGrid(grid, nx, ny)) {
      tiles[ny * width + nx] = 'ground'
      elevs[ny * width + nx] = Math.max(-1, Math.min(1, Math.round(elevs[u.y * width + u.x]!)))
      dirs[ny * width + nx] = null
    }
  }
}

/**
 * 生成動態尺寸、不規則輪廓、含真分層高低差（0/1/2 層）與樓梯／斜坡通道的隨機戰場地圖：
 * - compact 模式用於不帶部署的單元測試（固定 12×7 平地，中線保持開闊）。
 * - 正式戰鬥依參戰人數縮放尺寸、隨機雕刻非長方形輪廓、生成多層高臺與樓梯／斜坡，每次開戰格局皆不同！
 */
export function generateBattleGrid(
  rng: Rng,
  theme: BattleTheme,
  compact = false,
  hint?: BattleTerrainHint,
  opts?: BattleGridGenerateOptions,
): BattleGrid {
  if (compact) {
    const width = BATTLE_W
    const height = BATTLE_H
    const tiles: BattleTile[] = Array.from({ length: width * height }, () => 'ground')
    tiles[1 * width + 2] = 'obstacle'
    tiles[5 * width + 2] = 'cover'
    tiles[1 * width + 9] = 'cover'
    tiles[5 * width + 9] = 'obstacle'
    return {
      width,
      height,
      theme,
      tiles,
      deployCols: DEPLOY_MAX_X + 1,
      elevations: Array.from({ length: width * height }, () => 0),
      rampDirs: Array.from({ length: width * height }, () => null),
    }
  }

  const { width, height, deployCols } = pickBattleGridSize(rng, opts)
  const total = width * height
  const tiles: BattleTile[] = Array.from({ length: total }, () => 'ground')
  const elevations: number[] = Array.from({ length: total }, () => 0)
  const rampDirs: (Facing | null)[] = Array.from({ length: total }, () => null)
  const idxOf = (x: number, y: number) => y * width + x
  const midX = Math.floor(width / 2)
  const midY = Math.floor(height / 2)

  // ===== Step 1：雕刻非長方形不規則輪廓（void 空缺懸崖邊緣） =====
  const shapeKind = rng.pick<GridShapeKind>(['octagon', 'canyon', 'zigzag', 'cross', 'cliff_bay', 'stepped_isle'])
  const flipX = rng.chance(0.5)
  const flipY = rng.chance(0.5)
  const carveVoid = (rawX: number, rawY: number) => {
    const x = flipX ? width - 1 - rawX : rawX
    const y = flipY ? height - 1 - rawY : rawY
    if (x < 0 || y < 0 || x >= width || y >= height) return
    // 永遠保留左右中央至少 3 行出生／部署骨幹，不壓扁主戰線
    if (Math.abs(y - midY) <= 1 && (x < deployCols || x >= width - 2)) return
    tiles[idxOf(x, y)] = 'void'
  }

  const largeCut = height >= 7 && width >= 11
  if (shapeKind === 'octagon') {
    const corners: [number, number][] = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]
    for (const [cx, cy] of corners) {
      carveVoid(cx, cy)
      if (largeCut) {
        carveVoid(cx === 0 ? 1 : width - 2, cy)
        carveVoid(cx, cy === 0 ? 1 : height - 2)
      }
    }
  } else if (shapeKind === 'canyon') {
    const bayStart = Math.max(deployCols, Math.floor(width * 0.34))
    const bayEnd = Math.min(width - 3, Math.floor(width * 0.66))
    for (let x = bayStart; x <= bayEnd; x++) {
      carveVoid(x, 0)
      carveVoid(x, height - 1)
      if (height >= 8 && x > bayStart && x < bayEnd) {
        carveVoid(x, 1)
        carveVoid(x, height - 2)
      }
    }
  } else if (shapeKind === 'zigzag') {
    const cutW = largeCut ? 3 : 2
    const cutH = largeCut ? 2 : 1
    for (let y = 0; y < cutH; y++) {
      for (let x = 0; x < cutW - y; x++) carveVoid(x, y)
    }
    for (let y = 0; y < cutH; y++) {
      for (let x = 0; x < cutW - y; x++) carveVoid(width - 1 - x, height - 1 - y)
    }
  } else if (shapeKind === 'cross') {
    const cw = width >= 12 ? 2 : 1
    const ch = height >= 8 ? 2 : 1
    for (let dy = 0; dy < ch; dy++) {
      for (let dx = 0; dx < cw; dx++) {
        carveVoid(dx, dy)
        carveVoid(width - 1 - dx, dy)
        carveVoid(dx, height - 1 - dy)
        carveVoid(width - 1 - dx, height - 1 - dy)
      }
    }
  } else if (shapeKind === 'cliff_bay') {
    const bayW = rng.int(3, Math.max(3, Math.floor(width * 0.42)))
    const startX = rng.int(deployCols, Math.max(deployCols, width - 2 - bayW))
    for (let x = startX; x < startX + bayW; x++) {
      carveVoid(x, 0)
      if (height >= 7 && x > startX && x < startX + bayW - 1) carveVoid(x, 1)
    }
    // 對側切兩小角增加自然有機輪廓
    carveVoid(0, height - 1)
    carveVoid(width - 1, height - 1)
  } else {
    // stepped_isle：四角隨機深度削切
    const cSpecs: [number, number, number][] = [
      [0, 0, rng.int(1, largeCut ? 2 : 1)],
      [width - 1, 0, rng.int(1, largeCut ? 2 : 1)],
      [0, height - 1, rng.int(1, largeCut ? 2 : 1)],
      [width - 1, height - 1, rng.int(0, largeCut ? 2 : 1)],
    ]
    for (const [cx, cy, depth] of cSpecs) {
      for (let d = 0; d < depth; d++) {
        for (let k = 0; k <= d; k++) {
          const x = cx === 0 ? k : width - 1 - k
          const y = cy === 0 ? d - k : height - 1 - (d - k)
          carveVoid(x, y)
        }
      }
    }
  }

  // ===== Step 2：構築三層戰術高度（低地 -1 / 平地 0 / 高地 +1） =====
  const elevPattern = rng.pick<ElevationPatternKind>([
    'central_citadel',
    'twin_terraces',
    'tiered_ascent',
    'flank_bastion',
    'opposed_ridges',
    'stepped_mesa',
  ])
  const eFlipX = rng.chance(0.5)
  const eFlipY = rng.chance(0.5)
  const setRectElev = (x0: number, y0: number, x1: number, y1: number, level: -1 | 0 | 1) => {
    for (let ry = y0; ry <= y1; ry++) {
      for (let rx = x0; rx <= x1; rx++) {
        const x = eFlipX ? width - 1 - rx : rx
        const y = eFlipY ? height - 1 - ry : ry
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        const idx = idxOf(x, y)
        if (tiles[idx] === 'void') continue
        elevations[idx] = level
      }
    }
  }

  if (elevPattern === 'central_citadel') {
    // 雙翼外圍低窪壕溝（低地 -1）＋ 環形主戰線（平地 0）＋ 中央制高點（高地 +1）
    const lowX0 = Math.max(1, deployCols - 1)
    const lowX1 = Math.min(width - 2, width - 2)
    setRectElev(lowX0, 0, lowX1, 0, -1)
    setRectElev(lowX0, height - 1, lowX1, height - 1, -1)
    const lx = Math.max(deployCols, Math.floor(width * 0.30))
    const rx = Math.min(width - 3, Math.ceil(width * 0.68))
    const ty = Math.max(2, Math.floor(height * 0.28))
    const by = Math.min(height - 3, Math.floor(height * 0.72))
    setRectElev(lx, ty, rx, Math.max(ty, by), 1)
  } else if (elevPattern === 'twin_terraces') {
    // 中央峽谷凹地（低地 -1）＋ 兩側走廊（平地 0）＋ 南北雙翼高地（高地 +1）
    const lx = Math.max(deployCols, Math.floor(width * 0.28))
    const rx = Math.min(width - 3, Math.floor(width * 0.72))
    setRectElev(lx, 0, rx, height >= 8 ? 1 : 0, 1)
    setRectElev(lx, height >= 8 ? height - 2 : height - 1, rx, height - 1, 1)
    const pitY0 = Math.max(2, midY - (height >= 8 ? 1 : 0))
    const pitY1 = Math.min(height - 3, midY + (height >= 7 ? 1 : 0))
    if (pitY0 <= pitY1) {
      setRectElev(lx, pitY0, rx, pitY1, -1)
    } else {
      setRectElev(midX - 1, midY, midX + 1, midY, -1)
    }
  } else if (elevPattern === 'tiered_ascent') {
    // 經典三層階梯戰場：一側低地(-1) → 中段平地(0) → 另一側高地(+1)
    const step1X = Math.max(deployCols, Math.floor(width * 0.32))
    const step2X = Math.max(step1X + 3, Math.floor(width * 0.66))
    setRectElev(0, 0, step1X - 1, height - 1, -1)
    if (step2X <= width - 1) {
      setRectElev(step2X, 0, width - 1, height - 1, 1)
    }
  } else if (elevPattern === 'flank_bastion') {
    // 北側懸崖堡壘（高地 +1）＋ 中段主幹道（平地 0）＋ 南側低窪谷地（低地 -1）
    const topH = height >= 8 ? 2 : 1
    const botH = height >= 8 ? 2 : 1
    setRectElev(Math.max(1, deployCols - 1), 0, width - 2, topH - 1, 1)
    setRectElev(deployCols, height - botH, width - 3, height - 1, -1)
  } else if (elevPattern === 'opposed_ridges') {
    // 對角雙高地（高地 +1）＋ 中央下沉窪地（低地 -1）＋ 通道平地（平地 0）
    const leftEnd = Math.max(deployCols, Math.floor(width * 0.34))
    const rightStart = Math.min(width - 3, Math.ceil(width * 0.66))
    setRectElev(0, 0, leftEnd, Math.max(1, midY - 1), 1)
    setRectElev(rightStart, Math.min(height - 2, midY + 1), width - 1, height - 1, 1)
    setRectElev(midX - 1, Math.max(1, midY - 1), midX + 1, Math.min(height - 2, midY + 1), -1)
  } else {
    // stepped_mesa：偏心高地孤峰（高地 +1）＋ 相鄰低窪裂谷（低地 -1）＋ 外環平地（平地 0）
    const cx = rng.int(Math.max(deployCols + 1, midX - 1), Math.min(width - 4, midX + 1))
    const cy = rng.int(1, Math.max(1, midY - 1))
    setRectElev(cx - 1, cy, cx + 1, Math.min(height - 2, cy + 1), 1)
    setRectElev(Math.max(deployCols, cx - 2), Math.min(height - 1, height - 2), Math.min(width - 3, cx + 2), height - 1, -1)
  }

  // ===== Step 3：為低地(-1)↔平地(0) 與 平地(0)↔高地(+1) 架設專屬樓梯（stairs）或斜坡（ramp） =====
  const preferStairs = STONE_THEMES.has(theme) ? rng.chance(0.78) : rng.chance(0.32)
  const primarySlope: 'stairs' | 'ramp' = preferStairs ? 'stairs' : 'ramp'
  const secondarySlope: 'stairs' | 'ramp' = rng.chance(0.35)
    ? (primarySlope === 'stairs' ? 'ramp' : 'stairs')
    : primarySlope
  const protectedCells = new Set<string>()

  const buildSlopesForZone = (zoneLevel: -1 | 1) => {
    const lowLevel = zoneLevel === -1 ? -1 : 0
    const highLevel = zoneLevel === -1 ? 0 : 1
    const slopeElev = (lowLevel + highLevel) * 0.5
    // 找出每個獨立的低地(-1)或高地(+1)區塊，分別修築 1~3 座通往平地(0)的樓梯／斜坡
    const visited = new Set<string>()
    for (let sy = 0; sy < height; sy++) {
      for (let sx = 0; sx < width; sx++) {
        const si = idxOf(sx, sy)
        if (tiles[si] === 'void' || elevations[si] !== zoneLevel) continue
        const sk = posKey(sx, sy)
        if (visited.has(sk)) continue

        const comp: BattlePos[] = []
        const q: BattlePos[] = [{ x: sx, y: sy }]
        visited.add(sk)
        while (q.length) {
          const cur = q.shift()!
          comp.push(cur)
          for (const [dx, dy] of DIRS4) {
            const nx = cur.x + dx
            const ny = cur.y + dy
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            const nk = posKey(nx, ny)
            const ni = idxOf(nx, ny)
            if (!visited.has(nk) && tiles[ni] !== 'void' && elevations[ni] === zoneLevel) {
              visited.add(nk)
              q.push({ x: nx, y: ny })
            }
          }
        }

        // 候選樓梯（sx, sy 為階梯本體，lowPos 為低端入口，highPos 為高端出口，dir 指向高處）
        type Candidate = { sx: number; sy: number; lowX: number; lowY: number; highX: number; highY: number; dir: Facing; priority: number }
        const candidates: Candidate[] = []
        const seenCand = new Set<string>()
        const pushCand = (cx: number, cy: number, lowX: number, lowY: number, highX: number, highY: number, priority: number) => {
          if (cx < 0 || cy < 0 || cx >= width || cy >= height) return
          if (lowX < 0 || lowY < 0 || lowX >= width || lowY >= height) return
          if (highX < 0 || highY < 0 || highX >= width || highY >= height) return
          const ci = idxOf(cx, cy)
          const li = idxOf(lowX, lowY)
          const hi = idxOf(highX, highY)
          if (tiles[ci] !== 'ground' || protectedCells.has(posKey(cx, cy))) return
          if (tiles[li] === 'void' || isSlopeTile(tiles[li]) || elevations[li] !== lowLevel) return
          if (tiles[hi] === 'void' || isSlopeTile(tiles[hi]) || elevations[hi] !== highLevel) return
          const key = `${cx},${cy},${highX - cx},${highY - cy}`
          if (seenCand.has(key)) return
          seenCand.add(key)
          candidates.push({ sx: cx, sy: cy, lowX, lowY, highX, highY, dir: facingFromDelta(highX - cx, highY - cy), priority })
        }

        for (const p of comp) {
          for (const [dx, dy] of DIRS4) {
            const nx = p.x + dx
            const ny = p.y + dy
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            if (zoneLevel === 1) {
              // 高地(+1)：優先將樓梯築於平地(0)一側；空間緊湊時亦可切入高地邊緣
              if (elevations[idxOf(nx, ny)] === 0) {
                pushCand(nx, ny, nx + dx, ny + dy, p.x, p.y, 1)
                pushCand(p.x, p.y, nx, ny, p.x - dx, p.y - dy, 2)
              }
            } else {
              // 低地(-1)：優先將樓梯築於低地內側或平地邊緣，窄溝同樣保證有階梯上下
              if (elevations[idxOf(nx, ny)] === 0) {
                pushCand(p.x, p.y, p.x - dx, p.y - dy, nx, ny, 1)
                pushCand(nx, ny, p.x, p.y, nx + dx, ny + dy, 2)
              }
            }
          }
        }

        if (candidates.length === 0) continue
        // 先隨機打亂再依優先級排序（優先保持平地／低地內部寬敞）
        for (let i = candidates.length - 1; i > 0; i--) {
          const j = rng.int(0, i)
          const tmp = candidates[i]!
          candidates[i] = candidates[j]!
          candidates[j] = tmp
        }
        candidates.sort((a, b) => a.priority - b.priority)

        const wantCount = comp.length >= 10 ? 3 : comp.length >= 4 ? 2 : 1
        const chosen: Candidate[] = []
        for (const cand of candidates) {
          if (chosen.length >= wantCount) break
          if (protectedCells.has(posKey(cand.sx, cand.sy))) continue
          if (tiles[idxOf(cand.sx, cand.sy)] !== 'ground') continue
          const tooClose = chosen.some((c) => manhattanDist({ x: c.sx, y: c.sy }, { x: cand.sx, y: cand.sy }) <= 2)
          if (tooClose && chosen.length >= 1) continue
          chosen.push(cand)
        }
        if (chosen.length === 0) chosen.push(candidates[0]!)

        chosen.forEach((c, idx) => {
          const slopeKind = idx === 0 ? primarySlope : secondarySlope
          const si2 = idxOf(c.sx, c.sy)
          tiles[si2] = slopeKind
          elevations[si2] = slopeElev
          rampDirs[si2] = c.dir
          protectedCells.add(posKey(c.sx, c.sy))
          protectedCells.add(posKey(c.lowX, c.lowY))
          protectedCells.add(posKey(c.highX, c.highY))
        })
      }
    }
  }

  buildSlopesForZone(1)
  buildSlopesForZone(-1)

  // ===== Step 4：依地貌主題點綴隨機障礙／半掩體／困難地形（絕不堵樓梯口！） =====
  const profile = THEME_PROFILES[theme] ?? THEME_PROFILES.forest
  const areaScale = (width * height) / (BATTLE_W * BATTLE_H)
  const nearby = [hint?.cellKind, ...(hint?.nearbyKinds ?? [])].filter((s): s is string => !!s)
  const nearBlocks = nearby.filter((k) => BLOCK_HINTS.has(k)).length
  const nearCovers = nearby.filter((k) => COVER_HINTS.has(k)).length
  const nearDiffs = nearby.filter((k) => DIFF_HINTS.has(k)).length

  const targetObs = Math.max(2, Math.round((rng.int(profile.obstacles[0], profile.obstacles[1]) + (nearBlocks >= 3 ? 1 : 0)) * areaScale * 0.85))
  const targetCov = Math.max(2, Math.round((rng.int(profile.covers[0], profile.covers[1]) + (nearCovers >= 2 ? 1 : 0)) * areaScale * 0.9))
  const targetDif = Math.max(0, Math.round((rng.int(profile.difficults[0], profile.difficults[1]) + (nearDiffs >= 3 ? 2 : 0)) * areaScale * 0.85))

  const minMidX = deployCols
  const maxMidX = Math.max(deployCols + 1, width - 3)
  const setIfFree = (x: number, y: number, kind: BattleTile, minX = minMidX, maxX = maxMidX): boolean => {
    if (x < minX || x > maxX || y < 0 || y >= height) return false
    if (protectedCells.has(posKey(x, y))) return false
    const idx = idxOf(x, y)
    if (tiles[idx] !== 'ground') return false
    tiles[idx] = kind
    return true
  }

  const archetype = rng.pick(profile.archetypes)
  let placedObs = 0
  let placedCov = 0
  let placedDif = 0

  if (archetype === 'stream') {
    let sx = rng.int(minMidX, Math.min(maxMidX, minMidX + 3))
    const gapY = rng.int(1, Math.max(1, height - 2))
    for (let y = 0; y < height; y++) {
      if (y !== gapY) {
        if (elevations[idxOf(sx, y)] === 0 && setIfFree(sx, y, 'difficult', minMidX, maxMidX)) placedDif++
      } else {
        if (setIfFree(sx - 1, Math.max(0, y - 1), 'cover', minMidX, maxMidX)) placedCov++
        if (setIfFree(sx + 1, Math.min(height - 1, y + 1), 'cover', minMidX, maxMidX)) placedCov++
      }
      sx = Math.max(minMidX, Math.min(maxMidX, sx + rng.int(-1, 1)))
    }
  } else if (archetype === 'pillars') {
    const colA = minMidX
    const colB = maxMidX
    const rowTop = 1
    const rowBot = height - 2
    for (const [x, y] of [[colA, rowTop], [colA, rowBot], [colB, rowTop], [colB, rowBot]] as const) {
      if (placedObs < targetObs && setIfFree(x, y, 'obstacle', minMidX, maxMidX)) placedObs++
    }
  } else if (archetype === 'groves') {
    const clusters = rng.int(2, 3)
    for (let c = 0; c < clusters; c++) {
      const cx = rng.int(minMidX, maxMidX)
      const cy = rng.int(1, Math.max(1, height - 2))
      if (placedObs < targetObs && setIfFree(cx, cy, 'obstacle', minMidX, maxMidX)) placedObs++
      for (const [dx, dy] of DIRS4) {
        if (rng.chance(0.45) && placedCov < targetCov && setIfFree(cx + dx, cy + dy, 'cover', minMidX, maxMidX)) placedCov++
      }
    }
  }

  const scatter = (kind: BattleTile, need: number, minX: number, maxX: number) => {
    let left = need
    let tries = 0
    while (left > 0 && tries < 140) {
      tries++
      const x = rng.int(minX, maxX)
      const y = rng.int(0, height - 1)
      if (protectedCells.has(posKey(x, y))) continue
      const idx = idxOf(x, y)
      if (tiles[idx] !== 'ground') continue
      if (kind === 'obstacle') {
        let adjObs = 0
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && tiles[idxOf(nx, ny)] === 'obstacle') adjObs++
        }
        if (adjObs >= 2) continue
      }
      tiles[idx] = kind
      left--
    }
  }

  scatter('obstacle', Math.max(0, targetObs - placedObs), minMidX, maxMidX)
  scatter('cover', Math.max(0, targetCov - placedCov), minMidX, Math.min(width - 2, maxMidX + 1))
  scatter('difficult', Math.max(0, targetDif - placedDif), Math.max(1, minMidX - 1), Math.min(width - 2, maxMidX + 1))

  // 確保左側部署區與右側出生區無阻擋（保持 void 與樓梯／斜坡不被破壞）
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < deployCols || x >= width - 2) {
        const t = tiles[idxOf(x, y)]
        if (t === 'obstacle' || t === 'cover') tiles[idxOf(x, y)] = 'ground'
      }
    }
  }

  const grid: BattleGrid = {
    width,
    height,
    theme,
    tiles,
    deployCols,
    elevations,
    rampDirs,
    layoutName: `${SHAPE_LABEL[shapeKind]}・${ELEV_LABEL[elevPattern]}`,
  }

  // ===== Step 5：強制高低差步行連通性檢核與自動修梯 =====
  ensureConnectedWithElevation(grid, primarySlope)
  return grid
}

/** 依優先欄與居中行序挑一個空的可走格（優先選擇平地而非樓梯斜坡） */
function pickFreeSlot(
  grid: BattleGrid,
  preferredCols: number[],
  used: Set<string>,
): BattlePos {
  const midY = Math.floor(grid.height / 2)
  const rows = Array.from({ length: grid.height }, (_, i) => i).sort((a, b) => Math.abs(a - midY) - Math.abs(b - midY))
  // 先挑普通 ground，次挑其餘可走格（difficult / stairs / ramp）
  for (const preferGround of [true, false]) {
    for (const x of preferredCols) {
      for (const y of rows) {
        if (!inGrid(grid, x, y)) continue
        const k = posKey(x, y)
        const t = tileAt(grid, x, y)
        if (!used.has(k) && (preferGround ? t === 'ground' : isPassableTile(t))) {
          used.add(k)
          return { x, y }
        }
      }
    }
  }
  for (let x = 0; x < grid.width; x++) {
    for (const y of rows) {
      const k = posKey(x, y)
      if (!used.has(k) && isPassableTile(tileAt(grid, x, y))) {
        used.add(k)
        return { x, y }
      }
    }
  }
  // 極端擁擠兜底：尋找任意尚未被佔用的格子並轉為平地，杜絕重疊
  for (let x = 0; x < grid.width; x++) {
    for (const y of rows) {
      const k = posKey(x, y)
      if (!used.has(k)) {
        grid.tiles[y * grid.width + x] = 'ground'
        used.add(k)
        return { x, y }
      }
    }
  }
  return { x: 0, y: midY }
}

/** 為開戰雙方排好初始站位（動態適配任意尺寸、不規則輪廓與多層高臺；支援多格巨型 Boss 踏平落腳） */
export function assignInitialPositions(
  grid: BattleGrid,
  fighters: { id: string; side: 'party' | 'enemy'; weaponRange: number; hasSpells: boolean; autoAlly?: boolean; footprint?: UnitFootprint }[],
  compact = false,
): Map<string, BattlePos> {
  const used = new Set<string>()
  const out = new Map<string, BattlePos>()

  // 1. 先安置多格巨型單位（例如 3×2 共 6 格的黑翼災龍），並將其腳下區域齊平至同一層高
  const large = fighters.filter((f) => (f.footprint?.w ?? 1) > 1 || (f.footprint?.h ?? 1) > 1)
  for (const f of large) {
    const fp = unitFootprint(f.footprint)
    const maxX = Math.max(0, grid.width - fp.w)
    const maxY = Math.max(0, grid.height - fp.h)
    const prefX = f.side === 'party' ? Math.min(maxX, 0) : Math.min(maxX, compact ? Math.max(0, maxX - 2) : Math.max(0, maxX - 1))
    const prefY = Math.min(maxY, Math.max(0, Math.floor((grid.height - fp.h) / 2)))
    let anchor: BattlePos = { x: prefX, y: prefY }

    const allXs = Array.from({ length: maxX + 1 }, (_, i) => (f.side === 'party' ? i : maxX - i))
    const allYs = Array.from({ length: maxY + 1 }, (_, i) => i).sort((a, b) => Math.abs(a - prefY) - Math.abs(b - prefY))
    const tryXs = [...new Set([
      ...(f.side === 'party'
        ? [prefX, Math.min(maxX, prefX + 1), 0]
        : [prefX, Math.max(0, prefX - 1), maxX, Math.max(0, prefX - 2)]),
      ...allXs,
    ])]
    const tryYs = [...new Set([prefY, Math.max(0, prefY - 1), Math.min(maxY, prefY + 1), ...allYs])]
    let placed = false
    for (const requirePassable of [true, false]) {
      for (const x of tryXs) {
        for (const y of tryYs) {
          const cells = footprintCells({ x, y }, fp)
          if (cells.every((c) => inGrid(grid, c.x, c.y) && !used.has(posKey(c.x, c.y)) && (!requirePassable || isPassableTile(tileAt(grid, c.x, c.y))))) {
            anchor = { x, y }
            placed = true
            break
          }
        }
        if (placed) break
      }
      if (placed) break
    }
    const finalCells = footprintCells(anchor, fp)
    const anchorElev = Math.max(-1, Math.min(1, Math.round(elevationAt(grid, anchor.x, anchor.y))))
    for (const c of finalCells) {
      if (inGrid(grid, c.x, c.y)) {
        const ci = c.y * grid.width + c.x
        grid.tiles[ci] = 'ground'
        if (grid.elevations) grid.elevations[ci] = anchorElev
        if (grid.rampDirs) grid.rampDirs[ci] = null
        used.add(posKey(c.x, c.y))
      }
    }
    // 確保巨型 Boss 周圍可通行的近戰接敵緣不因斷崖而被完全卡死，同時保留整張地圖三層高低差格局
    if (!compact && grid.elevations) {
      for (let dy = -1; dy <= fp.h; dy++) {
        for (let dx = -1; dx <= fp.w; dx++) {
          if (dx >= 0 && dx < fp.w && dy >= 0 && dy < fp.h) continue
          const nx = anchor.x + dx
          const ny = anchor.y + dy
          if (!inGrid(grid, nx, ny)) continue
          const ni = ny * grid.width + nx
          const nt = grid.tiles[ni]
          if (nt === 'ground' || nt === 'difficult') {
            if (Math.abs(grid.elevations[ni]! - anchorElev) > 0.55) {
              grid.elevations[ni] = anchorElev
            }
          }
        }
      }
      ensureConnectedWithElevation(grid, STONE_THEMES.has(grid.theme) ? 'stairs' : 'ramp')
    }
    out.set(f.id, anchor)
  }

  // 2. 動態依地圖寬度建立我方與敵方優先出生欄序
  const w = grid.width
  const dc = Math.max(2, Math.min(grid.deployCols, w - 3))
  const partyFront = Array.from({ length: dc }, (_, i) => dc - 1 - i)
  const partyBack = [...partyFront].reverse()
  const enemyBack = [w - 2, w - 1, w - 3, w - 4, w - 5].filter((x) => x >= dc && x < w)
  const enemyFront = [w - 3, w - 2, w - 4, w - 1, w - 5].filter((x) => x >= dc && x < w)

  for (const f of fighters) {
    if (out.has(f.id)) continue
    const ranged = f.weaponRange >= 3 || f.hasSpells
    let cols: number[]
    if (compact) {
      const mid = Math.floor(w / 2)
      cols = f.side === 'party'
        ? Array.from({ length: mid }, (_, i) => mid - 1 - i)
        : Array.from({ length: w - mid }, (_, i) => mid + i)
    } else if (f.side === 'party') {
      if (f.autoAlly) cols = ranged ? [...partyFront, dc] : [dc, ...partyFront, Math.min(w - 1, dc + 1)]
      else cols = ranged ? partyBack : partyFront
    } else {
      cols = ranged ? enemyBack : enemyFront
    }
    out.set(f.id, pickFreeSlot(grid, cols, used))
  }
  return out
}

export type { AbilityAoe, AbilityMove }

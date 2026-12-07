import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  canMeleeAcrossElevation,
  canStepBetween,
  chargeLinePath,
  elevationAt,
  elevationCombatMod,
  elevationDiff,
  elevationTier,
  elevationTierName,
  generateBattleGrid,
  inGrid,
  isPassableTile,
  isSlopeTile,
  posKey,
  reachableTiles,
  type BattleGrid,
  type BattlePos,
  type BattleTheme,
} from '@/engine/combatGrid'
import {
  act,
  ensureCombatGrid,
  isInRange,
  isThreatened,
  moveProvokesOpportunity,
  previewAoeCells,
  shoveTargets,
  startCombat,
  validTargets,
} from '@/engine/combat'
import { previewTargetOutcome, whyTargetBlocked } from '@/engine/combatPreview'
import { abilityDef } from '@/engine/data'
import { newGame } from '@/engine/state'
import { Rng } from '@/engine/rng'
import { computeBattleTileSpecs, ELEV_STEP_H } from '@/components/tabletop/battleDiorama3D'

const DIRS4: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

/** 確認給定戰場中，任意所有可通行格透過 canStepBetween（必須走樓梯／斜坡）100% 互通無孤島 */
function assertFullyConnectedWithElevation(grid: BattleGrid) {
  const passables: BattlePos[] = []
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (isPassableTile(grid.tiles[y * grid.width + x])) passables.push({ x, y })
    }
  }
  expect(passables.length).toBeGreaterThan(12)
  const start = passables[0]!
  const seen = new Set<string>([posKey(start.x, start.y)])
  const q: BattlePos[] = [start]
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
  expect(seen.size, `grid ${grid.width}x${grid.height} ${grid.layoutName} has isolated cells`).toBe(passables.length)
}

function buildShowcaseSave(opts: {
  name: string
  seed: number
  theme: BattleTheme
  enemies: [string, number][]
  layoutSeed: number
  partyAllies?: number
}) {
  const state = newGame({ name: opts.name, race: 'human', classId: 'fighter', seed: opts.seed })
  state.party[0]!.level = 12
  state.party[0]!.maxHp = 320
  state.party[0]!.hp = 320
  state.location = opts.theme === 'castle' ? 'soriel' : opts.theme === 'desert' ? 'albena' : 'dawnlight'

  const combat = startCombat(state, opts.enemies, { deploy: true, tactical: true, scene: opts.name })
  const totalCount = combat.combatants.length + (opts.partyAllies ?? 0)
  const grid = generateBattleGrid(new Rng(opts.layoutSeed), opts.theme, false, { biome: opts.theme }, {
    participantCount: totalCount,
  })
  combat.grid = grid
  combat.phase = 'active'
  combat.status = 'ongoing'
  combat.timeline = []
  // 把開戰者重新按新地形安放
  const pc = combat.combatants.find((c) => c.side === 'party')!
  const foes = combat.combatants.filter((c) => c.side === 'enemy')
  const used = new Set<string>()
  const placeOn = (cols: number[], preferHigh = false): BattlePos => {
    const midY = Math.floor(grid.height / 2)
    const rows = Array.from({ length: grid.height }, (_, i) => i).sort((a, b) => Math.abs(a - midY) - Math.abs(b - midY))
    for (const highPass of preferHigh ? [true, false] : [false]) {
      for (const x of cols) {
        for (const y of rows) {
          if (!inGrid(grid, x, y)) continue
          const k = posKey(x, y)
          const t = grid.tiles[y * grid.width + x]
          const e = elevationAt(grid, x, y)
          if (!used.has(k) && t === 'ground' && (!highPass || e >= 1)) {
            used.add(k)
            return { x, y }
          }
        }
      }
    }
    for (let x = 0; x < grid.width; x++) {
      for (const y of rows) {
        const k = posKey(x, y)
        if (!used.has(k) && isPassableTile(grid.tiles[y * grid.width + x])) {
          used.add(k)
          return { x, y }
        }
      }
    }
    return { x: 1, y: midY }
  }

  pc.pos = placeOn([1, 2, 0])
  pc.facing = 'E'
  pc.moveMax = 6
  pc.moveLeft = 6
  foes.forEach((f, idx) => {
    const rightCols = Array.from({ length: Math.max(3, grid.width - grid.deployCols) }, (_, i) => grid.width - 1 - i)
    f.pos = placeOn(rightCols, idx < 2)
    f.facing = 'W'
  })
  ensureCombatGrid(combat)
  combat.order = [pc.id, ...foes.map((f) => f.id)]
  combat.turn = 0
  state.combat = combat
  return { state, narrations: {}, usage: {} }
}

describe('Dynamic non-rectangular elevated battle grid with stairs & ramps', () => {
  it('scales map dimensions up with participant count (small skirmish vs large battle)', () => {
    const smallAreas: number[] = []
    const largeAreas: number[] = []
    for (let s = 1; s <= 12; s++) {
      const sm = generateBattleGrid(new Rng(s * 31), 'forest', false, undefined, { participantCount: 2 })
      const lg = generateBattleGrid(new Rng(s * 31), 'castle', false, undefined, { participantCount: 14 })
      smallAreas.push(sm.width * sm.height)
      largeAreas.push(lg.width * lg.height)
      expect(sm.width).toBeLessThanOrEqual(10)
      expect(sm.height).toBe(6)
      expect(lg.width).toBeGreaterThanOrEqual(14)
      expect(lg.height).toBeGreaterThanOrEqual(8)
    }
    const avgSm = smallAreas.reduce((a, b) => a + b, 0) / smallAreas.length
    const avgLg = largeAreas.reduce((a, b) => a + b, 0) / largeAreas.length
    expect(avgLg).toBeGreaterThan(avgSm * 1.8)
  })

  it('carves non-rectangular void contours, builds three-tier elevations (低地/平地/高地) with stairs/ramps, and guarantees 100% walk connectivity', () => {
    const themes: BattleTheme[] = ['forest', 'dungeon', 'castle', 'desert', 'snow', 'lava', 'town', 'graveyard']
    const counts = [2, 5, 8, 12, 15]
    let totalWithVoid = 0
    let totalWithLowGround = 0
    let totalWithFlatGround = 0
    let totalWithHighGround = 0
    let totalWithAllThreeTiers = 0
    let totalWithSlope = 0

    for (let i = 0; i < 40; i++) {
      const theme = themes[i % themes.length]!
      const participantCount = counts[i % counts.length]!
      const g = generateBattleGrid(new Rng(1000 + i * 73), theme, false, { biome: theme }, { participantCount })

      const hasLow = (g.elevations ?? []).some((e, idx) => g.tiles[idx] !== 'void' && elevationTier(e) === 'low')
      const hasFlat = (g.elevations ?? []).some((e, idx) => g.tiles[idx] !== 'void' && !isSlopeTile(g.tiles[idx]) && elevationTier(e) === 'flat')
      const hasHigh = (g.elevations ?? []).some((e, idx) => g.tiles[idx] !== 'void' && elevationTier(e) === 'high')

      if (g.tiles.includes('void')) totalWithVoid++
      if (hasLow) totalWithLowGround++
      if (hasFlat) totalWithFlatGround++
      if (hasHigh) totalWithHighGround++
      if (hasLow && hasFlat && hasHigh) totalWithAllThreeTiers++
      if (g.tiles.some((t) => isSlopeTile(t))) totalWithSlope++

      // 驗證樓梯／斜坡連接低地↔平地↔高地且全圖 100% 步行互通
      assertFullyConnectedWithElevation(g)
    }

    expect(totalWithVoid).toBeGreaterThanOrEqual(36)
    expect(totalWithLowGround).toBeGreaterThanOrEqual(36)
    expect(totalWithFlatGround).toBeGreaterThanOrEqual(36)
    expect(totalWithHighGround).toBeGreaterThanOrEqual(36)
    expect(totalWithAllThreeTiers).toBeGreaterThanOrEqual(34)
    expect(totalWithSlope).toBeGreaterThanOrEqual(36)
  })

  it('enforces climbing strictly via stairs/ramps and blocks walking straight up a cliff', () => {
    // 建一張 5×3 測試迷你圖：右側 x=3..4 是 1 層高台，只有 (2,1) 是一座朝東的石階！
    const w = 5
    const h = 3
    const tiles = Array.from({ length: w * h }, () => 'ground' as BattleGrid['tiles'][number])
    const elevations = Array.from({ length: w * h }, () => 0)
    const rampDirs = Array.from({ length: w * h }, () => null as ('N' | 'S' | 'E' | 'W' | null))
    for (let y = 0; y < h; y++) {
      elevations[y * w + 3] = 1
      elevations[y * w + 4] = 1
    }
    // 在 (2,1) 架設面向東側高台的樓梯
    tiles[1 * w + 2] = 'stairs'
    elevations[1 * w + 2] = 0.5
    rampDirs[1 * w + 2] = 'E'

    const grid: BattleGrid = { width: w, height: h, theme: 'castle', tiles, deployCols: 2, elevations, rampDirs }

    // 1) (2,0) 為 0 層直接貼著 (3,0) 的 1 層懸崖 → 不可直接攀爬！
    expect(canStepBetween(grid, { x: 2, y: 0 }, { x: 3, y: 0 })).toBe(false)
    // 2) 從 (2,0) 側向踩上樓梯 (2,1) 亦被側牆護欄阻擋！
    expect(canStepBetween(grid, { x: 2, y: 0 }, { x: 2, y: 1 })).toBe(false)
    // 3) 從正入口 (1,1) 踏上樓梯 (2,1) 再登頂 (3,1) → 完全合法！
    expect(canStepBetween(grid, { x: 1, y: 1 }, { x: 2, y: 1 })).toBe(true)
    expect(canStepBetween(grid, { x: 2, y: 1 }, { x: 3, y: 1 })).toBe(true)

    // 4) 尋路驗證：從 (2,0) 去高台 (3,0) 必須繞道 (1,0)→(1,1)→樓梯(2,1)→(3,1)→(3,0)（共 5 步）
    const reach = reachableTiles(grid, { x: 2, y: 0 }, 6, new Set(), new Set())
    const pathToCliffTop = reach.get(posKey(3, 0))
    expect(pathToCliffTop).toBeDefined()
    expect(pathToCliffTop!.cost).toBe(5)
    expect(pathToCliffTop!.path.some((p) => p.x === 2 && p.y === 1)).toBe(true)

    // 5) 高地差計算
    expect(elevationDiff(grid, { x: 3, y: 1 }, { x: 1, y: 1 })).toBe(1)
    expect(elevationDiff(grid, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(-1)
  })

  it('produces genuinely varied random layouts across consecutive generations', () => {
    const signatures = new Set<string>()
    for (let i = 1; i <= 12; i++) {
      const g = generateBattleGrid(new Rng(i * 9973), 'forest', false, undefined, { participantCount: 7 })
      signatures.add(`${g.width}x${g.height}|${g.layoutName}|${g.tiles.join(',')}`)
    }
    expect(signatures.size).toBeGreaterThanOrEqual(10)
  })

  it('computes 3D diorama specs with zero height for void and distinct layered elevations for platforms and slopes', () => {
    const g = generateBattleGrid(new Rng(202612), 'castle', false, { biome: 'castle' }, { participantCount: 10 })
    const specs = computeBattleTileSpecs({
      id: 'test-3d',
      width: g.width,
      height: g.height,
      theme: g.theme,
      tiles: g.tiles,
      elevations: g.elevations,
      rampDirs: g.rampDirs,
      cellPx: 96,
    })
    const voidSpec = specs.find((s) => s.isVoid)
    const lowSpec = specs.find((s) => !s.isVoid && s.tile === 'ground' && s.elevation === -1)
    const flatSpec = specs.find((s) => !s.isVoid && s.tile === 'ground' && s.elevation === 0)
    const highSpec = specs.find((s) => !s.isVoid && s.tile === 'ground' && s.elevation === 1)
    const slope = specs.find((s) => s.tile === 'stairs' || s.tile === 'ramp')
    expect(voidSpec?.targetHeight).toBe(0)
    expect(lowSpec && flatSpec && highSpec).toBeTruthy()
    expect(flatSpec!.targetHeight - lowSpec!.targetHeight).toBeGreaterThan(ELEV_STEP_H * 0.75)
    expect(highSpec!.targetHeight - flatSpec!.targetHeight).toBeGreaterThan(ELEV_STEP_H * 0.75)
    expect(slope).toBeDefined()
    expect(slope!.highHeight - slope!.lowHeight).toBeCloseTo(ELEV_STEP_H, 2)
  })

  it('enforces three-tier elevation advantage/disadvantage (+1 / +2 hit) and blocks all melee attacks across elevation differences', () => {
    // 建一張 7×3 三層階梯戰場：
    // x=0..1 為低地(-1)、x=2 為樓梯(-0.5, 朝東)、x=3 為平地(0)、x=4 為樓梯(+0.5, 朝東)、x=5..6 為高地(+1)
    // 其中第 0 列（y=0）刻意不放樓梯，使 (1,0)低地 ↔ (2,0)平地 ↔ (3,0)高地 緊鄰形成懸崖高差！
    const w = 7
    const h = 3
    const tiles = Array.from({ length: w * h }, () => 'ground' as BattleGrid['tiles'][number])
    const elevations = [
      // y=0: 低地(-1), 低地(-1), 平地(0), 高地(+1), 高地(+1), 高地(+1), 高地(+1)
      -1, -1, 0, 1, 1, 1, 1,
      // y=1: 低地(-1), 樓梯(-0.5), 平地(0), 平地(0), 樓梯(+0.5), 高地(+1), 高地(+1)
      -1, -0.5, 0, 0, 0.5, 1, 1,
      // y=2: 低地(-1), 低地(-1), 平地(0), 平地(0), 高地(+1), 高地(+1), 高地(+1)
      -1, -1, 0, 0, 1, 1, 1,
    ]
    const rampDirs = Array.from({ length: w * h }, () => null as ('N' | 'S' | 'E' | 'W' | null))
    tiles[1 * w + 1] = 'stairs'
    rampDirs[1 * w + 1] = 'E'
    tiles[1 * w + 4] = 'stairs'
    rampDirs[1 * w + 4] = 'E'

    const grid: BattleGrid = { width: w, height: h, theme: 'castle', tiles, deployCols: 2, elevations, rampDirs }

    // 1) 三層高度命名與差值
    expect(elevationTierName(elevationAt(grid, 0, 0))).toBe('低地')
    expect(elevationTierName(elevationAt(grid, 2, 0))).toBe('平地')
    expect(elevationTierName(elevationAt(grid, 3, 0))).toBe('高地')

    // 高地(+1) 打 低地(-1)：diff +2，優勢 + 命中 +2
    const highToLow = elevationCombatMod(grid, { x: 5, y: 1 }, { x: 0, y: 1 })
    expect(highToLow.diff).toBe(2)
    expect(highToLow.adv).toBe(1)
    expect(highToLow.hitBonus).toBe(2)

    // 高地(+1) 打 平地(0)：diff +1，優勢 + 命中 +1
    const highToFlat = elevationCombatMod(grid, { x: 5, y: 1 }, { x: 2, y: 1 })
    expect(highToFlat.diff).toBe(1)
    expect(highToFlat.adv).toBe(1)
    expect(highToFlat.hitBonus).toBe(1)

    // 平地(0) 打 低地(-1)：diff +1，優勢 + 命中 +1
    const flatToLow = elevationCombatMod(grid, { x: 2, y: 1 }, { x: 0, y: 1 })
    expect(flatToLow.diff).toBe(1)
    expect(flatToLow.adv).toBe(1)
    expect(flatToLow.hitBonus).toBe(1)

    // 同高度：無優劣勢、無加值
    const sameElev = elevationCombatMod(grid, { x: 2, y: 1 }, { x: 3, y: 1 })
    expect(sameElev.diff).toBe(0)
    expect(sameElev.adv).toBe(0)
    expect(sameElev.hitBonus).toBe(0)

    // 低打高（低地→平地、平地→高地、低地→高地）：劣勢、命中加值 0
    for (const [from, to] of [
      [{ x: 0, y: 1 }, { x: 2, y: 1 }],
      [{ x: 2, y: 1 }, { x: 5, y: 1 }],
      [{ x: 0, y: 1 }, { x: 5, y: 1 }],
    ] as const) {
      const m = elevationCombatMod(grid, from, to)
      expect(m.adv).toBe(-1)
      expect(m.hitBonus).toBe(0)
    }

    // 2) 建立實戰狀態驗證：近戰不可跨高度（低打高／高打低都不行），遠程享有優劣勢＋命中加值
    const state = newGame({ name: '高低差測試', race: 'human', classId: 'fighter', seed: 777 })
    const combat = startCombat(state, [['goblin', 1]], { deploy: false, tactical: true, scene: '高度檢定測試' })
    combat.grid = grid
    combat.phase = 'active'
    const pc = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    pc.weapon = { ...pc.weapon, range: 1 }
    foe.weapon = { ...foe.weapon, range: 1 }

    // 2a) 近戰低打高：pc 在平地 (2,0)，foe 在相鄰高地 (3,0) → 水平距離 1 格，但跨高度必須禁止！
    pc.pos = { x: 2, y: 0 }
    foe.pos = { x: 3, y: 0 }
    expect(canMeleeAcrossElevation(grid, pc.pos, foe.pos)).toBe(false)
    expect(isInRange(combat, pc, foe, 1)).toBe(false)
    expect(isInRange(combat, pc, foe, 2)).toBe(false)
    expect(validTargets(combat, pc.id)).toHaveLength(0)
    expect(shoveTargets(combat, pc)).toHaveLength(0)
    expect(isThreatened(combat, pc)).toBe(false)
    expect(moveProvokesOpportunity(combat, pc, [{ x: 2, y: 2 }])).toHaveLength(0)
    expect(chargeLinePath(grid, pc.pos, foe.pos, 4, new Set())).toBeNull()
    const blockedUp = whyTargetBlocked(combat, pc, foe, { kind: 'attack' })
    expect(blockedUp?.reason).toContain('高低差阻隔')

    // 近戰周身 AOE（橫掃）也不得跨高度命中懸崖上的敵人
    const sweep = abilityDef('sweeping_strike')
    expect(previewAoeCells(combat, pc, sweep, pc.pos).targets).toHaveLength(0)

    // 2b) 近戰高打低：互換位置 pc 在高地 (3,0)，foe 在相鄰平地 (2,0) → 高打低近戰一樣禁止！
    pc.pos = { x: 3, y: 0 }
    foe.pos = { x: 2, y: 0 }
    expect(isInRange(combat, pc, foe, 1)).toBe(false)
    expect(validTargets(combat, pc.id)).toHaveLength(0)
    expect(shoveTargets(combat, pc)).toHaveLength(0)
    expect(previewAoeCells(combat, pc, sweep, pc.pos).targets).toHaveLength(0)
    const blockedDown = whyTargetBlocked(combat, pc, foe, { kind: 'attack' })
    expect(blockedDown?.reason).toContain('高低差阻隔')

    // 2c) 同高度近戰：雙方都在平地 (2,1) 與 (3,1) → 正常可打、可推擠、可橫掃、有近戰威脅
    pc.pos = { x: 2, y: 1 }
    foe.pos = { x: 3, y: 1 }
    expect(isInRange(combat, pc, foe, 1)).toBe(true)
    expect(validTargets(combat, pc.id).map((t) => t.id)).toContain(foe.id)
    expect(shoveTargets(combat, pc).map((t) => t.id)).toContain(foe.id)
    expect(isThreatened(combat, pc)).toBe(true)
    expect(previewAoeCells(combat, pc, sweep, pc.pos).targets.map((t) => t.id)).toContain(foe.id)

    // 3) 遠程攻擊預判與真實擲骰驗證：高地打低地 > 高地打平地 > 同高度 > 低打高
    pc.weapon = { ...pc.weapon, range: 6 }
    // 高地(5,1) 打 低地(0,1)
    pc.pos = { x: 5, y: 1 }
    foe.pos = { x: 0, y: 1 }
    expect(isInRange(combat, pc, foe, 6)).toBe(true)
    const prevHighToLow = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })
    expect(prevHighToLow.tags.some((t) => t.text.includes('高地壓制') && t.text.includes('+2'))).toBe(true)

    // 高地(5,1) 打 平地(2,1)
    foe.pos = { x: 2, y: 1 }
    const prevHighToFlat = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })
    expect(prevHighToFlat.tags.some((t) => t.text.includes('高地優勢') && t.text.includes('+1'))).toBe(true)

    // 同高度 高地(3,0) 打 高地(6,0)（保持 3 格距離，避免觸發貼臉遠程劣勢）
    pc.pos = { x: 3, y: 0 }
    foe.pos = { x: 6, y: 0 }
    const prevSame = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })

    // 低地(0,1) 打 高地(5,1)
    pc.pos = { x: 0, y: 1 }
    foe.pos = { x: 5, y: 1 }
    const prevLowToHigh = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })
    expect(prevLowToHigh.tags.some((t) => t.text.includes('低地仰攻') && t.text.includes('劣勢'))).toBe(true)

    // 命中率嚴格遞減：高地→低地 >= 高地→平地 > 同高度 > 低地→高地
    expect(prevHighToLow.hitChance!).toBeGreaterThanOrEqual(prevHighToFlat.hitChance!)
    expect(prevHighToFlat.hitChance!).toBeGreaterThan(prevSame.hitChance!)
    expect(prevSame.hitChance!).toBeGreaterThan(prevLowToHigh.hitChance!)

    // 4) 真實戰鬥擲骰確認：高地打低地擲 2d20（優勢）且 parts 帶 +2；低地打高地擲 2d20（劣勢）且不帶高地加值
    combat.order = [pc.id, foe.id]
    combat.turn = 0
    pc.ap = 6
    pc.pos = { x: 5, y: 1 }
    foe.pos = { x: 0, y: 1 }
    foe.maxHp = 999
    foe.hp = 999
    act(state, { type: 'attack', target: foe.id })
    const highEntry = combat.timeline.find((e) => e.actor === pc.id && e.roll)
    expect(highEntry?.roll?.naturals?.length).toBe(2)
    expect(highEntry?.roll?.natural).toBe(Math.max(...highEntry!.roll!.naturals!))
    expect(highEntry?.roll?.parts?.some((p) => p.label.includes('高地壓制') && p.value === 2)).toBe(true)

    // 切到低地打高地再射一箭：必須擲 2d20 取低（劣勢）且無 +1/+2 命中加值
    const prevLen = combat.timeline.length
    pc.pos = { x: 0, y: 1 }
    foe.pos = { x: 5, y: 1 }
    pc.ap = 6
    act(state, { type: 'attack', target: foe.id })
    const lowEntry = combat.timeline.slice(prevLen).find((e) => e.actor === pc.id && e.roll)
    expect(lowEntry?.roll?.naturals?.length).toBe(2)
    expect(lowEntry?.roll?.natural).toBe(Math.min(...lowEntry!.roll!.naturals!))
    expect(lowEntry?.roll?.parts?.some((p) => p.label.includes('高地'))).toBe(false)

    // 5) 近戰 AI 尋路驗證：敵人在平地 (2,0)，玩家在相鄰高地 (3,0)，敵人不可隔崖揮刀，必須繞道樓梯 (4,1) 登高！
    pc.pos = { x: 3, y: 0 }
    pc.weapon = { ...pc.weapon, range: 1 }
    foe.pos = { x: 2, y: 0 }
    foe.weapon = { ...foe.weapon, range: 1 }
    foe.moveMax = 7
    foe.moveLeft = 7
    foe.ap = 6
    foe.abilities = []
    combat.order = [pc.id, foe.id]
    combat.turn = 0
    // 玩家結束回合讓敵方近戰 AI 行動
    act(state, { type: 'end_turn' })
    // 敵人應該已朝樓梯方向移動（不再原地隔崖空等，甚至已登至高地或樓梯上）
    expect(foe.pos.x !== 2 || foe.pos.y !== 0).toBe(true)
    expect(elevationAt(grid, foe.pos.x, foe.pos.y)).toBeGreaterThanOrEqual(0.5)
  })

  it('generates 3 showcase dev saves (small, medium, large) for live 3D visual verification', () => {
    const configs = [
      {
        file: 'public/dev-grid-small-save.json',
        opts: { name: '林間小規模高坡遭遇', seed: 301, theme: 'forest' as BattleTheme, enemies: [['goblin', 2]] as [string, number][], layoutSeed: 4001 },
      },
      {
        file: 'public/dev-grid-mid-save.json',
        opts: { name: '古堡中規模階梯攻防', seed: 302, theme: 'castle' as BattleTheme, enemies: [['guild_golem', 5]] as [string, number][], layoutSeed: 4019 },
      },
      {
        file: 'public/dev-grid-large-save.json',
        opts: { name: '赤岩大規模三層混戰', seed: 303, theme: 'desert' as BattleTheme, enemies: [['goblin', 6], ['guild_golem', 6]] as [string, number][], layoutSeed: 4055 },
      },
    ]
    for (const c of configs) {
      const p = resolve(process.cwd(), c.file)
      if (process.env.GEN_GRID_SAVES === '1' || !existsSync(p)) {
        writeFileSync(p, JSON.stringify(buildShowcaseSave(c.opts), null, 2) + '\n', 'utf8')
      }
      expect(existsSync(p)).toBe(true)
    }
  })
})

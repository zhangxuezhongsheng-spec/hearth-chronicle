import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { pcOf } from '@/engine/party'
import {
  act, actorReachable, BATTLE_H, BATTLE_W, combatant, currentActor, DEPLOY_MAX_X, finishCombat, flankRelation, gridDist,
  isInRange, MAX_ENEMY_COMBATANTS, MAX_PARTY_COMBATANTS, moveRangeFor, overlevelSkipInfo, previewAoeCells, startCombat,
  turnTrackItems, validCastTiles, validTargets, weaponRangeOf,
} from '@/engine/combat'
import { computeCombatSummary } from '@/engine/combatStats'
import { currentArea, enterLocation, getArea } from '@/engine/grid'
import { ensureAreaSkirmishes, generateResident, nearbyJointAllies } from '@/engine/population'
import { Rng } from '@/engine/rng'
import { locationById } from '@/engine/data'
import { abilities, abilityDef, equipment } from '@/engine/data'
import { hasCover, hasLineOfSight, posKey } from '@/engine/combatGrid'
import { previewMoveOutcome, previewTargetOutcome, whyTargetBlocked } from '@/engine/combatPreview'
import { createCombatShowcaseSave, createWorldBossDemoSave, SHOWCASE_ABILITIES } from '@/engine/demoSave'

function makeTestState(cls: string = 'fighter', seed = 42) {
  return newGame({ name: '測試勇者', race: 'human', classId: cls, seed })
}

/** 攤平動態地圖（將所有格重設為同層平地 ground），供純射程／掩體／衝鋒規則單測精準檢驗 */
function flattenGrid(combat: { grid?: { width: number; height: number; tiles: string[]; elevations?: number[]; rampDirs?: (string | null)[] } }) {
  const g = combat.grid!
  g.tiles.fill('ground')
  if (g.elevations) g.elevations.fill(0)
  if (g.rampDirs) g.rampDirs.fill(null)
}

describe('Tactical 7x12 grid combat system', () => {
  it('generates a dynamic battle grid with obstacles, cover, elevations, stairs/ramps and open deploy zone', () => {
    const state = makeTestState('fighter', 17)
    const combat = startCombat(state, [['goblin', 3]], { deploy: true, scene: '晨光城近郊森林' })
    expect(combat.grid).toBeDefined()
    expect(combat.grid!.width).toBeGreaterThanOrEqual(9)
    expect(combat.grid!.height).toBeGreaterThanOrEqual(6)
    expect(combat.grid!.tiles.length).toBe(combat.grid!.width * combat.grid!.height)
    expect(combat.phase).toBe('deploy')
    // 應包含障礙或掩體，且包含樓梯或斜坡
    expect(combat.grid!.tiles.some((t) => t === 'obstacle' || t === 'cover')).toBe(true)
    expect(combat.grid!.tiles.some((t) => t === 'stairs' || t === 'ramp')).toBe(true)
    // 我方應部署在左側部署區內，敵方在右側半場
    const pc = combatant(combat, 'pc')
    expect(pc.pos!.x).toBeLessThan(combat.grid!.deployCols)
    for (const foe of combat.combatants.filter((c) => c.side === 'enemy')) {
      expect(foe.pos!.x).toBeGreaterThanOrEqual(combat.grid!.deployCols)
    }
  })

  it('supports pre-battle deployment in the first 3 columns and starts combat on confirm', () => {
    const state = makeTestState('fighter', 21)
    const combat = startCombat(state, [['goblin', 1]], { deploy: true })
    expect(combat.phase).toBe('deploy')
    // 未確認部署前不能攻擊
    expect(() => act(state, { type: 'end_turn' })).toThrow()
    // 合法部署到前三列 (x = 0, y = 1)
    act(state, { type: 'deploy_move', id: 'pc', x: 0, y: 1 })
    expect(combatant(combat, 'pc').pos).toEqual({ x: 0, y: 1 })
    // 禁止部署到第 4 列 (x = 3)
    expect(() => act(state, { type: 'deploy_move', id: 'pc', x: 3, y: 1 })).toThrow()
    // 確認部署後正式開戰
    act(state, { type: 'deploy_confirm' })
    expect(combat.phase).toBe('active')
  })

  it('skips deployment phase when enemy surprises the party', () => {
    const state = makeTestState('fighter', 33)
    const combat = startCombat(state, [['goblin', 1]], { deploy: true, surprise: 'enemy' })
    expect(combat.phase).toBe('active')
  })

  it('computes deterministic movement range strictly from DEX (no dice roll)', () => {
    expect(moveRangeFor(8)).toBe(2)
    expect(moveRangeFor(10)).toBe(3)
    expect(moveRangeFor(12)).toBe(4)
    expect(moveRangeFor(14)).toBe(5)
    expect(moveRangeFor(16)).toBe(6)
    expect(moveRangeFor(18)).toBe(7)
    expect(moveRangeFor(24)).toBe(7)
  })

  it('assigns valid range to all abilities and proper ranges to melee/reach/ranged weapons', () => {
    const list = Object.values(abilities)
    expect(list.length).toBeGreaterThanOrEqual(356)
    for (const a of list) {
      expect(typeof a.range, `ability ${a.id} missing range`).toBe('number')
      expect(a.range!).toBeGreaterThanOrEqual(0)
    }
    expect(equipment.weapons.longsword!.range).toBe(1)
    expect(equipment.weapons.halberd!.range).toBe(2)
    expect(equipment.weapons.spear!.range).toBe(2)
    expect(equipment.weapons.longbow!.range).toBe(6)
    expect(equipment.weapons.crossbow!.range).toBe(5)
    // 驗證新增招牌位移技能存在
    expect(abilityDef('fighter_charge').move).toEqual({ kind: 'charge', dist: 4 })
    expect(abilityDef('heroic_leap').aoe).toMatchObject({ shape: 'square', radius: 1, friendly_fire: false })
    expect(abilityDef('vault_shot').move).toEqual({ kind: 'retreat', dist: 2 })
    expect(abilityDef('arcane_blink').move).toEqual({ kind: 'teleport', dist: 6 })
    expect(abilityDef('gust_push').move).toEqual({ kind: 'knockback', dist: 2 })
  })

  it('enforces melee vs ranged weapon distance, line of sight, and half cover', () => {
    const state = makeTestState('fighter', 55)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    const pc = combatant(combat, 'pc')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    // 清空地形做精準測試
    flattenGrid(combat)
    const w = combat.grid!.width
    pc.pos = { x: 2, y: 3 }
    gob.pos = { x: 6, y: 3 }
    // 近戰長劍射程 1，隔 4 格不能攻擊
    expect(weaponRangeOf(pc)).toBe(1)
    expect(validTargets(combat, pc.id)).toHaveLength(0)
    expect(() => act(state, { type: 'attack', target: gob.id })).toThrow()

    // 換成長弓（射程 6）即可打到
    pc.weapon = { ...equipment.weapons.longbow! }
    expect(isInRange(combat, pc, gob, weaponRangeOf(pc))).toBe(true)

    // 中間放高障礙擋視線 → 打不到
    combat.grid!.tiles[3 * w + 4] = 'obstacle'
    expect(hasLineOfSight(combat.grid!, pc.pos, gob.pos)).toBe(false)
    expect(isInRange(combat, pc, gob, weaponRangeOf(pc))).toBe(false)

    // 換成半掩體 → 有視線但目標有半掩體加成
    combat.grid!.tiles[3 * w + 4] = 'cover'
    expect(hasLineOfSight(combat.grid!, pc.pos, gob.pos)).toBe(true)
    expect(hasCover(combat.grid!, pc.pos, gob.pos)).toBe(true)
  })

  it('supports grid movement, difficult terrain cost, dash, opportunity attack and disengage', () => {
    const state = makeTestState('rogue', 66)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    flattenGrid(combat)
    const w = combat.grid!.width
    const pc = combatant(combat, 'pc')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    pc.pos = { x: 2, y: 3 }
    gob.pos = { x: Math.min(w - 1, 8), y: 3 }
    pc.moveMax = 4
    pc.moveLeft = 4
    // (3,3) 設困難地形（耗 2 移動力）
    combat.grid!.tiles[3 * w + 3] = 'difficult'
    const reach = actorReachable(combat, pc)
    expect(reach.get(posKey(3, 3))?.cost).toBe(2)

    // 移動到 (3,3) 耗 2 移，剩 2 移；疾跑 +4 移變 6 移
    act(state, { type: 'move', x: 3, y: 3 })
    expect(pc.pos).toEqual({ x: 3, y: 3 })
    expect(pc.moveLeft).toBe(2)
    act(state, { type: 'dash' })
    expect(pc.moveLeft).toBe(6)

    // 測借機攻擊：把哥布林放到相鄰格 (4,3)，直接遠離到 (1,3) 應觸發借機攻擊
    gob.pos = { x: 4, y: 3 }
    gob.reactionUsed = false
    const beforeLen = combat.timeline.length
    act(state, { type: 'move', x: 1, y: 3 })
    const oa = combat.timeline.slice(beforeLen).find((t) => t.action === '借機攻擊')
    expect(oa).toBeDefined()
    expect(gob.reactionUsed).toBe(true)

    // 測脫離：重設反應並先用「脫離」，離開不觸發借機
    pc.pos = { x: 3, y: 3 }
    pc.moveLeft = 4
    pc.ap = 3
    gob.reactionUsed = false
    act(state, { type: 'disengage' })
    const len2 = combat.timeline.length
    act(state, { type: 'move', x: 1, y: 3 })
    expect(combat.timeline.slice(len2).some((t) => t.action === '借機攻擊')).toBe(false)
  })

  it('resolves 3x3 AOE Fireball only on enemies inside the chosen area', () => {
    const state = makeTestState('wizard', 77)
    const pcChar = pcOf(state)
    pcChar.level = 5
    if (!pcChar.abilities.includes('fireball')) pcChar.abilities.push('fireball')
    const combat = startCombat(state, [['goblin', 3]], { tactical: true, surprise: 'party' })
    combat.grid!.tiles.fill('ground')
    const pc = combatant(combat, 'pc')
    pc.slots = [4, 3, 2]
    pc.slotMax = [4, 3, 2]
    pc.ap = 6
    pc.pos = { x: 2, y: 3 }
    const foes = combat.combatants.filter((c) => c.side === 'enemy')
    foes[0]!.pos = { x: 6, y: 3 }
    foes[1]!.pos = { x: 7, y: 4 } // 在 (6,3) 的 3×3 範圍內
    foes[2]!.pos = { x: 11, y: 0 } // 遠在範圍外

    const fb = abilityDef('fireball')
    const preview = previewAoeCells(combat, pc, fb, { x: 6, y: 3 })
    expect(preview.cells.length).toBe(9)
    expect(preview.targets.map((t) => t.id).sort()).toEqual([foes[0]!.id, foes[1]!.id].sort())

    const beforeLen = combat.timeline.length
    act(state, { type: 'ability', ability: 'fireball', tile: { x: 6, y: 3 } })
    const hitIds = combat.timeline.slice(beforeLen).map((t) => t.target).filter(Boolean)
    expect(hitIds).toContain(foes[0]!.id)
    expect(hitIds).toContain(foes[1]!.id)
    expect(hitIds).not.toContain(foes[2]!.id)
  })

  it('executes movement abilities: teleport (misty_step), charge (fighter_charge), and shove', () => {
    const state = makeTestState('fighter', 88)
    // 這條測的是移動技能的規則，不該被攜帶上限（1 級主技能只有 4 格）擠掉技能
    state.options = { ...(state.options ?? {}), skillLoadout: 10 }
    const pcChar = pcOf(state)
    for (const id of ['fighter_charge', 'misty_step']) if (!pcChar.abilities.includes(id)) pcChar.abilities.push(id)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    flattenGrid(combat)
    const w = combat.grid!.width
    const pc = combatant(combat, 'pc')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    pc.slots = [4, 2]
    pc.slotMax = [4, 2]
    pc.ap = 8
    pc.pos = { x: 2, y: 3 }
    gob.pos = { x: 6, y: 3 }
    gob.hp = 999
    gob.maxHp = 999

    // 迷蹤步瞬移到 (4, 1)：確認記下 teleport 位移紀錄
    const tpTiles = validCastTiles(combat, pc, abilityDef('misty_step'))
    expect(tpTiles.some((p) => p.x === 4 && p.y === 1)).toBe(true)
    act(state, { type: 'ability', ability: 'misty_step', tile: { x: 4, y: 1 } })
    expect(pc.pos).toEqual({ x: 4, y: 1 })
    expect(combat.timeline.some((e) => e.moves?.[0]?.teleport)).toBe(true)

    // 猛衝斬僅允許嚴格正交直線（同行或同列）：在斜角 (4,1) 無法衝鋒至 (6,3)
    expect(validTargets(combat, 'pc', abilityDef('fighter_charge')).map((t) => t.id)).not.toContain(gob.id)
    expect(whyTargetBlocked(combat, pc, gob, { kind: 'ability', ability: abilityDef('fighter_charge') })?.reason).toContain('直線')

    // 若移到同行 (3,3) 但中間 (4,3) 有高障礙阻擋，仍無法衝鋒
    pc.pos = { x: 3, y: 3 }
    combat.grid!.tiles[3 * w + 4] = 'obstacle'
    expect(validTargets(combat, 'pc', abilityDef('fighter_charge')).map((t) => t.id)).not.toContain(gob.id)
    expect(whyTargetBlocked(combat, pc, gob, { kind: 'ability', ability: abilityDef('fighter_charge') })?.reason).toContain('阻擋')

    // 清開直線障礙後，沿直線從 (3,3) 衝鋒貼到 (5,3) 並發動攻擊，且記錄完整直線 moves
    combat.grid!.tiles[3 * w + 4] = 'ground'
    expect(validTargets(combat, 'pc', abilityDef('fighter_charge')).map((t) => t.id)).toContain(gob.id)
    act(state, { type: 'ability', ability: 'fighter_charge', target: gob.id })
    expect(pc.pos).toEqual({ x: 5, y: 3 })
    const chargeMove = combat.timeline.find((e) => e.action.includes('直線衝鋒'))
    expect(chargeMove?.moves?.[0]?.path).toEqual([{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }])

    // 推擠測試（必定產生一條推擠日誌，成功推開時記下被推目標的 moves）
    pc.ap = 4
    const len = combat.timeline.length
    act(state, { type: 'shove', target: gob.id })
    expect(combat.timeline.slice(len).some((t) => t.action === '推擠')).toBe(true)
  })

  it('orders opportunity attack strictly before movement in timeline so replay keeps mover at origin during OA', () => {
    const state = makeTestState('fighter', 505)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    // 連高低差一起攤平：只填 tiles 的話，爬升限制會讓目標格變成不可達
    flattenGrid(combat)
    const pc = combatant(combat, 'pc')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    pc.pos = { x: 3, y: 3 }
    gob.pos = { x: 4, y: 3 }
    pc.moveMax = 6
    pc.moveLeft = 6
    const beforeLen = combat.timeline.length

    act(state, { type: 'move', x: 1, y: 3 })
    const added = combat.timeline.slice(beforeLen)
    const oaIdx = added.findIndex((e) => e.action === '借機攻擊')
    const mvIdx = added.findIndex((e) => e.action.startsWith('移動至'))
    expect(oaIdx).toBeGreaterThanOrEqual(0)
    expect(mvIdx).toBeGreaterThan(oaIdx)
    expect(added[mvIdx]!.moves?.[0]).toEqual({
      id: pc.id,
      path: [{ x: 3, y: 3 }, { x: 2, y: 3 }, { x: 1, y: 3 }],
    })
  })

  it('has enemy AI pathfind around obstacles toward the party instead of attacking out of range', () => {
    const state = makeTestState('fighter', 99)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    const g = combat.grid!
    g.tiles.fill('ground')
    if (g.elevations) g.elevations.fill(0)
    if (g.rampDirs) g.rampDirs.fill(null)
    const pc = combatant(combat, 'pc')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    const rightX = Math.min(9, g.width - 1)
    pc.pos = { x: 1, y: 3 }
    gob.pos = { x: rightX, y: 3 }
    // 中間放柱子
    g.tiles[3 * g.width + Math.floor((1 + rightX) / 2)] = 'obstacle'

    expect(currentActor(combat)?.id).toBe('pc')
    const startDist = gridDist(pc.pos, gob.pos)
    act(state, { type: 'end_turn' })
    // 哥布林回合應該大幅拉近距離，不會原地隔空亂砍
    expect(gridDist(pc.pos!, gob.pos!)).toBeLessThan(startDist)
  })

  it('builds the full-skill combat showcase save with melee, ranged, spells, buffs, debuffs and 7x12 deploy battle', () => {
    const state = createCombatShowcaseSave()
    expect(state.combat).toBeDefined()
    expect(state.combat!.phase).toBe('deploy')
    expect(state.combat!.grid!.width).toBeGreaterThanOrEqual(10)
    expect(state.combat!.grid!.height).toBeGreaterThanOrEqual(7)
    const pc = combatant(state.combat!, 'pc')
    for (const id of SHOWCASE_ABILITIES) expect(pc.abilities).toContain(id)
    expect(state.combat!.combatants.filter((c) => c.side === 'party').length).toBe(3)
    expect(state.combat!.combatants.filter((c) => c.side === 'enemy').length).toBe(4)
  })

  it('computes accurate BG3 hover previews: damage range, remaining HP, hit %, cover/disadvantage, OA threat and blocked reason', () => {
    const state = makeTestState('fighter', 123)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    flattenGrid(combat)
    const pc = combatant(combat, 'pc')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    pc.pos = { x: 2, y: 3 }
    gob.pos = { x: 3, y: 3 }
    gob.hp = 20
    gob.maxHp = 20

    // 近戰重擊預判
    const p1 = previewTargetOutcome(combat, pc, gob, { kind: 'ability', ability: abilityDef('power_strike') })
    expect(p1.damageMin).toBeGreaterThan(0)
    expect(p1.damageMax).toBeGreaterThanOrEqual(p1.damageMin)
    expect(p1.remainMin).toBe(Math.max(0, 20 - p1.damageMax))
    expect(p1.remainMax).toBe(Math.max(0, 20 - p1.damageMin))
    expect(p1.hitChance).toBeGreaterThan(0)
    expect(p1.hitChance).toBeLessThanOrEqual(100)

    // 移動離開相鄰哥布林：借機預判必帶警報名單與傷害區間
    pc.moveMax = 5
    pc.moveLeft = 5
    pc.armorDr = 0
    gob.weapon = { ...gob.weapon, dice: '1d8' }
    const dest = actorReachable(combat, pc).get(posKey(0, 3))!
    const mp = previewMoveOutcome(combat, pc, dest)
    expect(mp.provokers.length).toBe(1)
    expect(mp.provokers[0]!.id).toBe(gob.id)
    expect(mp.provokers[0]!.dmgMax).toBeGreaterThan(0)

    // 遠程目標超距與半掩體預判
    gob.pos = { x: 7, y: 3 }
    const blk = whyTargetBlocked(combat, pc, gob, { kind: 'attack' })
    expect(blk?.reason).toContain('超出射程')
    pc.weapon = { ...equipment.weapons.longbow! }
    combat.grid!.tiles[3 * combat.grid!.width + 6] = 'cover'
    const pCover = previewTargetOutcome(combat, pc, gob, { kind: 'attack' })
    expect(pCover.tags.some((t) => t.text.includes('半掩體'))).toBe(true)
  })

  it('rotates acted units behind the next-round divider and dynamically reorders on haste initiative buff', () => {
    const state = createCombatShowcaseSave(77)
    const combat = state.combat!
    // 離開部署進入第 1 回合
    act(state, { type: 'deploy_confirm' })
    const party = combat.combatants.filter((c) => c.side === 'party')
    const foes = combat.combatants.filter((c) => c.side === 'enemy')
    const pc = combatant(combat, 'pc')
    const ally = party.find((c) => c.id !== 'pc')!
    const foeFast = foes[0]!
    const foeSlow = foes[1]!

    // 固定明確的基礎先攻，方便驗證滾動軸與插隊行為
    pc.baseInitiative = pc.initiative = 20
    foeFast.baseInitiative = foeFast.initiative = 16
    foeSlow.baseInitiative = foeSlow.initiative = 10
    ally.baseInitiative = ally.initiative = 8
    for (const c of combat.combatants) {
      if (![pc.id, foeFast.id, foeSlow.id, ally.id].includes(c.id)) {
        c.hp = 0 // 保留 4 名單位測試順序最直觀
      }
    }
    combat.order = [pc.id, foeFast.id, foeSlow.id, ally.id]
    combat.turn = 0
    combat.actedThisRound = []
    combat.round = 1

    // 初始順序：pc(20) - foeFast(16) - foeSlow(10) - ally(8) - [第 2 回合]
    const before = turnTrackItems(combat)
    expect(before.map((x) => (x.kind === 'round' ? `R${x.round}` : x.unit.id))).toEqual([
      pc.id, foeFast.id, foeSlow.id, ally.id, 'R2',
    ])

    // 對最慢的隊友施放加速術（hasted 先攻 +12 → 8 + 12 = 20，應立即插隊到 foeFast(16) 之前！）
    pc.ap = 20
    pc.slots = [5, 5, 5, 5, 5]
    ally.pos = { x: pc.pos!.x, y: Math.min(BATTLE_H - 1, pc.pos!.y + 1) }
    act(state, { type: 'ability', ability: 'haste', target: ally.id })
    expect(ally.initiative).toBe(20)
    const afterHaste = turnTrackItems(combat)
    expect(afterHaste.map((x) => (x.kind === 'round' ? `R${x.round}` : x.unit.id))).toEqual([
      pc.id, ally.id, foeFast.id, foeSlow.id, 'R2',
    ])
    const allyCard = afterHaste.find((x) => x.kind === 'unit' && x.unit.id === ally.id)
    expect(allyCard?.kind === 'unit' && allyCard.initDelta).toBe(12)

    // pc 結束回合後，pc 應滑至 [第 2 回合] 之後，且輪到剛剛插隊成功的 ally 行動！
    act(state, { type: 'end_turn' })
    expect(currentActor(combat)?.id).toBe(ally.id)
    const afterEnd = turnTrackItems(combat)
    expect(afterEnd.map((x) => (x.kind === 'round' ? `R${x.round}` : x.unit.id))).toEqual([
      ally.id, foeFast.id, foeSlow.id, 'R2', pc.id,
    ])
  })

  it('triggers friendly fire check, dice roll, damage and combat log tag when AOE hits an ally, and records smooth movePath', () => {
    const state = createCombatShowcaseSave(99)
    const combat = state.combat!
    act(state, { type: 'deploy_confirm' })
    flattenGrid(combat)

    const pc = combatant(combat, 'pc')
    const ally = combat.combatants.find((c) => c.side === 'party' && c.id !== 'pc')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    combat.turn = combat.order.indexOf('pc')

    // 1) 驗證移動時會記錄完整逐格 movePath（含起點與終點）
    for (const c of combat.combatants) {
      if (c.id !== pc.id && c.pos && c.pos.y === 3 && c.pos.x >= 1 && c.pos.x <= 4) c.pos = { x: 9, y: 5 }
    }
    pc.pos = { x: 1, y: 3 }
    pc.moveMax = 6
    pc.moveLeft = 6
    act(state, { type: 'move', x: 4, y: 3 })
    const moveEntry = combat.timeline.at(-1)!
    expect(moveEntry.movePath).toBeDefined()
    expect(moveEntry.movePath![0]).toEqual({ x: 1, y: 3 })
    expect(moveEntry.movePath!.at(-1)).toEqual({ x: 4, y: 3 })
    expect(moveEntry.movePath!.length).toBe(4)

    // 2) 將隊友與敵人擺進火球術 3×3 範圍內，驗證友方傷害預判與實際檢定結算
    ally.pos = { x: 6, y: 3 }
    foe.pos = { x: 7, y: 3 }
    for (const c of combat.combatants) {
      if (![pc.id, ally.id, foe.id].includes(c.id)) c.pos = { x: 11, y: 6 }
    }
    const fb = abilityDef('fireball')
    const aoe = previewAoeCells(combat, pc, fb, { x: 7, y: 3 })
    expect(aoe.targets.map((t) => t.id)).toContain(foe.id)
    expect(aoe.targets.map((t) => t.id)).toContain(ally.id)

    const allyPreview = previewTargetOutcome(combat, pc, ally, { kind: 'ability', ability: fb })
    expect(allyPreview.friendlyFire).toBe(true)
    expect(allyPreview.tags.some((t) => t.text.includes('友方傷害'))).toBe(true)

    // 讓隊友 DEX 極低，確保本次豁免失敗並吃到友方傷害 + 寫入友方傷害標記與擲骰
    ally.attrs.dex = 1
    ally.hp = ally.maxHp
    const beforeHp = ally.hp
    pc.ap = 20
    pc.slots = [5, 5, 5, 5, 5]
    act(state, { type: 'ability', ability: 'fireball', tile: { x: 7, y: 3 } })

    const ffEntry = combat.timeline.find((e) => e.target === ally.id && e.friendlyFire)
    expect(ffEntry).toBeDefined()
    expect(ffEntry!.roll?.natural).toBeDefined()
    expect(ffEntry!.roll?.save).toBe(true)
    if (ffEntry!.result === 'success') {
      expect(ally.hp).toBeLessThan(beforeHp)
      expect(ffEntry!.effects?.some((e) => e.text === '友方傷害')).toBe(true)
    } else {
      expect(ally.hp).toBe(beforeHp)
      expect(ffEntry!.effects?.some((e) => e.text === '閃避友方誤傷')).toBe(true)
    }
  })

  it('applies facing direction with +30% side flank and +50% back flank damage and logs flank in timeline', () => {
    const state = makeTestState('fighter', 202)
    const combat = startCombat(state, [['goblin', 1]], { tactical: true, surprise: 'party' })
    combat.grid!.tiles.fill('ground')
    const pc = combatant(combat, 'pc')
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    foe.hp = foe.maxHp = 200
    foe.armorDr = 0
    foe.pos = { x: 5, y: 3 }
    foe.facing = 'E' // 面朝東：西側為背襲(+50%)，南北為側襲(+30%)

    expect(flankRelation({ x: 6, y: 3 }, foe.pos, 'E')).toBe('front')
    expect(flankRelation({ x: 5, y: 2 }, foe.pos, 'E')).toBe('side')
    expect(flankRelation({ x: 4, y: 3 }, foe.pos, 'E')).toBe('back')

    // 免費調整我方朝向
    act(state, { type: 'face', dir: 'N' })
    expect(pc.facing).toBe('N')

    // 背襲預判傷害比正面高 50%，側襲比正面高 30%
    pc.pos = { x: 6, y: 3 }
    const frontPrev = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })
    pc.pos = { x: 5, y: 2 }
    const sidePrev = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })
    pc.pos = { x: 4, y: 3 }
    const backPrev = previewTargetOutcome(combat, pc, foe, { kind: 'attack' })
    expect(sidePrev.flank).toBe('side')
    expect(backPrev.flank).toBe('back')
    expect(sidePrev.damageMax).toBeGreaterThan(frontPrev.damageMax)
    expect(backPrev.damageMax).toBeGreaterThan(sidePrev.damageMax)

    // 實際從背後攻擊：命中時戰鬥紀錄寫入 flank: 'back' 與「背襲 +50%」
    pc.ap = 20
    pc.baseMods.hit = 30
    act(state, { type: 'attack', target: foe.id })
    const backHit = combat.timeline.find((e) => e.actor === pc.id && e.target === foe.id && e.flank === 'back')
    expect(backHit).toBeDefined()
    expect(backHit!.effects?.some((e) => e.text?.includes('背襲 +50%'))).toBe(true)
  })

  it('enforces max 4 controllable party and max 10 enemies, supports joint battle green allies beyond 4, overlevel skip, and MVP summary', () => {
    const state = createCombatShowcaseSave(303)
    state.combat = undefined
    // 測試人數上限：就算塞 5 個隊友，正常參戰只上 4 人；塞 12 個敵人最多只上 10 人
    const extra1 = { ...state.party[1]!, id: 'p_extra_1', name: '多餘隊友一' }
    const extra2 = { ...state.party[1]!, id: 'p_extra_2', name: '多餘隊友二' }
    state.party.push(extra1, extra2)
    const loc = locationById(state.location)
    const adv = generateResident(state, new Rng(55), loc, 'adventurer', 'joint')
    const adv2 = generateResident(state, new Rng(56), loc, 'adventurer', 'joint')

    const combat = startCombat(state, [['goblin', 12]], {
      deploy: true,
      jointAllies: [adv.id, adv2.id],
      jointBattle: 'support',
      supportRewardCc: 120,
    })
    const controlled = combat.combatants.filter((c) => c.side === 'party' && !c.autoAlly)
    const greenAllies = combat.combatants.filter((c) => c.side === 'party' && c.autoAlly)
    const foes = combat.combatants.filter((c) => c.side === 'enemy')
    expect(controlled.length).toBe(MAX_PARTY_COMBATANTS)
    expect(greenAllies.length).toBe(2)
    expect(controlled.length + greenAllies.length).toBe(6) // 合戰突破 4 人上限
    expect(foes.length).toBe(MAX_ENEMY_COMBATANTS)
    // 合戰增援已寫入戰鬥紀錄
    expect(combat.timeline.filter((e) => e.joinAlly).length).toBe(2)

    // 確認高 10 級碾壓跳過直接拿獎勵 + 支援謝禮與好感度
    for (const c of controlled) c.level = 15
    for (const f of foes) f.level = 1
    expect(overlevelSkipInfo(combat).canSkip).toBe(true)
    const moneyBefore = state.money_cc
    act(state, { type: 'skip_overlevel' })
    expect(combat.status).toBe('victory')
    expect(combat.skipped).toBe(true)

    const summary = computeCombatSummary(combat)
    expect(summary.skipped).toBe(true)
    expect(summary.mvp).not.toBeNull()

    const report = finishCombat(state)
    expect(report.outcome.result).toBe('victory')
    expect(state.money_cc).toBeGreaterThanOrEqual(moneyBefore + 120)
    expect(state.relationships?.[adv.id]?.affinity ?? 0).toBeGreaterThan(0)
  })

  it('enforces strict disparity on skirmish generation and excludes strangers from regular joint battle', () => {
    const state = makeTestState('fighter', 404)
    enterLocation(state)
    const loc = locationById(state.location)
    const area = currentArea(state)
    // 1) 郊外低級哥布林（Lv1）與同級冒險者勢均力敵：不應產生危急助戰點，且常規格不拉無關路人
    const lowWildArea = {
      ...area,
      key: `${loc.id}/wild_test_low`,
      kind: 'wild' as const,
      width: 5,
      height: 5,
      cells: Array.from({ length: 25 }, (_, i) => (i === 12 ? { kind: 'encounter' as const, group: [['goblin', 2] as [string, number]] } : { kind: 'grass' as const })),
      revealed: Array.from({ length: 25 }, () => true),
    }
    state.areas[lowWildArea.key] = lowWildArea
    ensureAreaSkirmishes(state, lowWildArea)
    expect(lowWildArea.cells[12]!.skirmish).toBeUndefined()
    expect(nearbyJointAllies(state, lowWildArea, 2, 2)).toEqual([])

    // 2) 在真實世界 Boss 地圖（晨光森林 Lv6-11 高階怪）中，低級冒險者實力懸殊時會產生危急助戰點且僅同小隊參戰
    const wbState = createWorldBossDemoSave()
    const wbArea = getArea(wbState, 'sm/sm_dawnlight_forest')
    ensureAreaSkirmishes(wbState, wbArea)
    const skmCell = wbArea.cells.find((c) => !c.done && c.skirmish?.allies.length)
    expect(skmCell).toBeDefined()
    expect(skmCell!.skirmish!.allies.length).toBeGreaterThan(0)
    // 所有參與該助戰點的友軍必須屬於同一小隊（或單人）
    const leadRec = wbState.npcs?.[skmCell!.skirmish!.allies[0]!]
    expect(leadRec).toBeDefined()
    for (const aid of skmCell!.skirmish!.allies) {
      expect(wbState.npcs?.[aid]?.group ?? '').toBe(leadRec?.group ?? '')
    }
  })
})

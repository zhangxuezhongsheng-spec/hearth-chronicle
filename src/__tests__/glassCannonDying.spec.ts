import { describe, expect, it } from 'vitest'
import {
  act, combatant, currentActor, finishCombat, glassCannonRules, isActive, isDowned, isDying, isThreatened,
  moveProvokesOpportunity, offenseMult, probePlayerAttack, startCombat,
  turnTrackItems, validTargets,
} from '@/engine/combat'
import { combatBonuses, createPlayer, maxHpFor } from '@/engine/character'
import { checkParts, sumParts } from '@/engine/rollParts'
import { abilities, companionRules, enemies } from '@/engine/data'
import { conditionPenalty } from '@/engine/party'
import { longRest } from '@/engine/rest'
import { newGame } from '@/engine/state'
import { describeCombatLine } from '@/narrator/describe'
import type { GameState } from '@/engine/types'

function setupPartyState(level = 5, seed = 42): GameState {
  const state = newGame({ name: '主角', race: 'human', classId: 'fighter', seed, birthplace: 'soriel' })
  const pc = state.party[0]!
  pc.level = level
  pc.maxHp = maxHpFor(level, pc.attrs)
  pc.hp = pc.maxHp
  // 加一位帶治療法術的牧師隊友，便於測試瀕死治療拉起與繼續戰局
  const healer = createPlayer('修女', 'human', 'cleric')
  healer.id = 'c_cleric'
  healer.isPlayer = false
  healer.level = level
  healer.maxHp = maxHpFor(level, healer.attrs)
  healer.hp = healer.maxHp
  if (!healer.abilities.includes('cure_wounds')) healer.abilities.push('cure_wounds')
  state.party.push(healer)
  return state
}

function clearGrid(state: GameState) {
  const g = state.combat?.grid
  if (g) g.tiles = g.tiles.map(() => 'ground')
}

describe('pure tabletop HP & damage balance (no hidden multipliers)', () => {
  it('defaults all global multipliers to 1.0x / +0 hit and scales elites via real HP, DR, hit and flat damage', () => {
    const gc = glassCannonRules()
    expect(gc.party_damage_mult).toBe(1)
    expect(gc.enemy_damage_mult).toBe(1)
    expect(gc.elite_damage_mult).toBe(1)
    expect(gc.boss_damage_mult).toBe(1)
    expect(gc.party_hit_bonus).toBe(0)
    expect(gc.enemy_hit_bonus).toBe(0)
    expect(gc.elite_hit_bonus).toBe(0)
    expect(gc.boss_hit_bonus).toBe(0)

    const state = setupPartyState(1, 11)
    const combat = startCombat(state, [['goblin', 1]], { skipDeploy: true })
    const pc = combatant(combat, state.party[0]!.id)
    const gob = combat.combatants.find((c) => c.side === 'enemy')!

    // 無隱藏全局傷害倍率，亦無隱藏 offense.all 倍率
    expect(pc.dmgMult).toBeUndefined()
    expect(gob.dmgMult).toBeUndefined()
    expect(offenseMult(gob, 'slashing')).toBe(1)
    expect(gob.elite).toBeFalsy()
    // Lv1 玩家約 20 HP、Lv1 普通怪約 14-16 HP
    expect(pc.maxHp).toBeGreaterThanOrEqual(19)
    expect(pc.maxHp).toBeLessThanOrEqual(23)
    expect(enemies.goblin!.hp).toBeGreaterThanOrEqual(13)
    expect(enemies.goblin!.hp).toBeLessThanOrEqual(17)

    // 精英格子不再靠隱藏倍率，改由真實血量、護甲、命中與基礎傷害拉高強度
    delete state.combat
    const state4 = setupPartyState(4, 15)
    state4.areas = {
      test_area: {
        id: 'test_area',
        name: '試煉走廊',
        kind: 'dungeon',
        width: 2,
        height: 1,
        cells: [
          { x: 0, y: 0, kind: 'entry', seen: true, cleared: true },
          { x: 1, y: 0, kind: 'elite', seen: true, cleared: false },
        ],
      } as never,
    }
    const eliteCombat = startCombat(state4, [['crypt_wight', 1]], {
      skipDeploy: true,
      cell: { area: 'test_area', x: 1, y: 0 },
    })
    const eliteFoe = eliteCombat.combatants.find((c) => c.side === 'enemy')!
    const def = enemies.crypt_wight!
    expect(eliteFoe.elite).toBe(true)
    expect(eliteFoe.dmgMult).toBeUndefined()
    expect(eliteFoe.maxHp).toBeGreaterThan(def.hp)
    expect(eliteFoe.armorDr).toBeGreaterThanOrEqual(def.dr + 1)
    expect(eliteFoe.baseMods.hit).toBeGreaterThanOrEqual(1)
    expect(eliteFoe.baseMods.damage).toBeGreaterThanOrEqual(2)

    // 確認同階精英怪（含真實基礎傷害加成）約 2～5 下命中即可把角色打入瀕死
    const hero = combatant(eliteCombat, state4.party[0]!.id)
    const m = /^(\d+)d(\d+)(?:\+(\d+))?$/.exec(def.weapon.dice)
    const avgDice = m ? Number(m[1]) * ((Number(m[2]) + 1) / 2) + Number(m[3] ?? 0) : 6
    const attrMod = Math.floor((def.attrs[def.weapon.attr] - 10) / 2)
    const avgEliteHit = Math.max(1, Math.floor(avgDice + attrMod + (eliteFoe.baseMods.damage ?? 0)) - hero.armorDr)
    const hitsToDying = hero.maxHp / avgEliteHit
    expect(hitsToDying).toBeGreaterThanOrEqual(1.8)
    expect(hitsToDying).toBeLessThanOrEqual(5.5)
  })
})

describe('dying state, negative HP, healing recovery, hit-while-dying and dying save check', () => {
  it('preserves negative HP on dropping below 1 HP and requires healing back to >= 1 HP to recover', () => {
    const state = setupPartyState(4, 24)
    const combat = startCombat(state, [['crypt_wight', 1]], { skipDeploy: true, surprise: 'party' })
    clearGrid(state)
    const pc = combatant(combat, state.party[0]!.id)
    const cleric = combatant(combat, 'c_cleric')
    const foe = combat.combatants.find((c) => c.side === 'enemy')!

    // 安排順序：主角 -> 敵人 -> 修女；主角與敵人相鄰，修女在遠處且主角 1 HP、減傷 0
    pc.initiative = 30
    pc.baseInitiative = 30
    foe.initiative = 20
    foe.baseInitiative = 20
    cleric.initiative = 10
    cleric.baseInitiative = 10
    combat.actedThisRound = []
    combat.order = [pc.id, foe.id, cleric.id]
    pc.pos = { x: 5, y: 3 }
    pc.facing = 'E'
    foe.pos = { x: 6, y: 3 }
    foe.facing = 'W'
    cleric.pos = { x: 0, y: 0 }
    pc.hp = 1
    pc.threat = 10000
    cleric.threat = 0
    pc.armorDr = 0
    pc.resist = {}
    pc.baseMods.dr = 0
    pc.armorEvade = -10
    pc.baseMods.evade = -10
    foe.attrs = { str: 10, dex: 10, int: 10, fai: 10, cha: 10 } // 屬性修正 0
    foe.baseMods = { hit: 40 }
    foe.offense = {}
    foe.abilities = []
    foe.traits = []
    foe.weapon = { ...foe.weapon, dice: '1d1+9', attr: 'str', range: 1 } // 固定 10 傷害
    foe.dmgMult = 1
    foe.ap = 2 // 僅揮擊一次，避免連擊直接把瀕死打成倒地
    foe.apMax = 2
    foe.apRegen = 2
    foe.moveMax = 0
    foe.moveLeft = 0
    foe.moveBonus = -10
    combat.turn = 0

    // 主角結束回合 -> 敵人自動攻擊一次（1 HP 受 10 傷害 -> -9 HP，進入瀕死）
    act(state, { type: 'end_turn' })

    expect(pc.hp).toBe(-9)
    expect(isDying(pc)).toBe(true)
    expect(isDowned(pc)).toBe(false)
    expect(isActive(pc)).toBe(false)
    expect(combat.status).toBe('ongoing')

    // 瀕死角色仍在行動軸上（輪到時做瀕死檢定），並能成為治療目標
    expect(turnTrackItems(combat).some((it) => it.kind === 'unit' && it.unit.id === pc.id)).toBe(true)
    const cureDef = abilities.cure_wounds!
    cleric.pos = { x: 4, y: 3 } // 走近主角施放治療
    const healTargets = validTargets(combat, cleric.id, cureDef)
    expect(healTargets.some((t) => t.id === pc.id)).toBe(true)

    // 修女施放治療術拉回至 >= 1 HP 才脫離瀕死
    cleric.ap = 6
    cleric.slots = [5, 5, 5]
    combat.turn = combat.order.indexOf(cleric.id)
    act(state, { type: 'ability', ability: 'cure_wounds', target: pc.id, circle: 1 })
    if (pc.hp <= 0) {
      expect(isDying(pc)).toBe(true)
      expect(isActive(pc)).toBe(false)
      cleric.ap = 6
      act(state, { type: 'ability', ability: 'cure_wounds', target: pc.id, circle: 1 })
    }
    expect(pc.hp).toBeGreaterThanOrEqual(1)
    expect(isDying(pc)).toBe(false)
    expect(isDowned(pc)).toBe(false)
    expect(isActive(pc)).toBe(true)
  })

  it('keeps character dying after partial heal that remains <= 0 HP', () => {
    const state = setupPartyState(1, 33)
    const combat = startCombat(state, [['goblin', 1]], { skipDeploy: true })
    clearGrid(state)
    const pc = combatant(combat, state.party[0]!.id)
    const cleric = combatant(combat, 'c_cleric')
    pc.pos = { x: 2, y: 3 }
    cleric.pos = { x: 1, y: 3 }
    // 設為深度負血 -25 且處於瀕死，讓一次 1 環治療（cure_wounds）無法拉回 >= 1
    pc.hp = -25
    pc.vitalState = 'dying'
    cleric.ap = 6
    cleric.slots = [5]
    combat.turn = combat.order.indexOf(cleric.id)

    act(state, { type: 'ability', ability: 'cure_wounds', target: pc.id, circle: 1 })
    expect(pc.hp).toBeGreaterThan(-25)
    expect(pc.hp).toBeLessThanOrEqual(0)
    expect(isDying(pc)).toBe(true)
    expect(isActive(pc)).toBe(false)
  })

  it('immediately downs a dying character (not death) when hit again, and applies grievous_wound until long rest', () => {
    const state = setupPartyState(5, 77)
    const combat = startCombat(state, [['crypt_wight', 1]], { skipDeploy: true, surprise: 'party' })
    clearGrid(state)
    const pc = combatant(combat, state.party[0]!.id)
    const cleric = combatant(combat, 'c_cleric')
    const foe = combat.combatants.find((c) => c.side === 'enemy')!

    // 安排順序：修女 -> 敵人 -> 主角；修女在遠處，敵人鎖定相鄰的瀕死主角再補一刀
    combat.order = [cleric.id, foe.id, pc.id]
    pc.pos = { x: 5, y: 3 }
    foe.pos = { x: 6, y: 3 }
    cleric.pos = { x: 0, y: 0 }
    pc.hp = -5
    pc.vitalState = 'dying'
    pc.armorEvade = -10
    pc.baseMods.evade = -10
    foe.baseMods.hit = 40
    foe.abilities = []
    foe.traits = []
    foe.weapon = { ...foe.weapon, range: 1 }
    foe.ap = 4
    foe.apMax = 4
    foe.apRegen = 4
    foe.moveMax = 0
    foe.moveLeft = 0
    combat.turn = 0

    // 修女結束回合 -> 敵人攻擊瀕死的主角 -> 立刻進入「倒地」（非死亡），記錄重傷
    act(state, { type: 'end_turn' })

    expect(isDowned(pc)).toBe(true)
    expect(isDying(pc)).toBe(false)
    expect(pc.grievousWound).toBe(true)
    const downedEntry = combat.timeline.find((t) => t.effects?.some((e) => e.type === 'status_add' && e.status === '倒地' && e.target === pc.id))
    expect(downedEntry).toBeDefined()
    expect(downedEntry?.effects?.some((e) => e.status === '死亡' && e.target === pc.id)).toBe(false)
    expect(describeCombatLine(downedEntry!, { [pc.id]: pc.name, [foe.id]: foe.name }).text).toContain('倒下了')

    // 結束戰鬥（修女獲勝）：倒地的主角戰後獲得「重傷」狀態，未倒地的修女不會獲得重傷
    foe.hp = 0
    combat.status = 'victory'
    const report = finishCombat(state)
    const pcAfter = state.party[0]!
    const clericAfter = state.party[1]!

    expect(pcAfter.status).toContain('grievous_wound')
    expect(clericAfter.status).not.toContain('grievous_wound')
    expect(report.outcome.summary).toContain('重傷')

    // 驗證「重傷」效果：所有檢定 -2（非戰鬥檢定 + 戰鬥命中/豁免）
    expect(companionRules.conditions.grievous_wound?.check_penalty).toBe(2)
    expect(conditionPenalty(pcAfter, 'str')).toBeGreaterThanOrEqual(2)
    const checkWithWound = sumParts(checkParts(pcAfter, { attr: 'str' }))
    const combatWithWound = combatBonuses(pcAfter)
    expect(combatWithWound.hit.parts).toContainEqual({ src: '狀態', v: -2 })
    expect(combatWithWound.save.parts).toContainEqual({ src: '狀態', v: -2 })

    // 長休後自動移除「重傷」，檢定恢復正常
    state.areas = {
      inn_test: {
        id: 'inn_test', name: '旅店測試', kind: 'town', width: 1, height: 1,
        cells: [{ x: 0, y: 0, kind: 'inn', seen: true }],
      } as never,
    }
    state.position = { area: 'inn_test', x: 0, y: 0 }
    state.money_cc = 500
    longRest(state, 'inn')
    expect(pcAfter.status).not.toContain('grievous_wound')
    expect(sumParts(checkParts(pcAfter, { attr: 'str' }))).toBe(checkWithWound + 2)
    expect(combatBonuses(pcAfter).hit.total).toBe(combatWithWound.hit.total + 2)
    expect(combatBonuses(pcAfter).save.total).toBe(combatWithWound.save.total + 2)
  })

  it('rolls an automatic dying save check on a dying character turn (pass stays dying, fail becomes downed)', () => {
    // 測試檢定失敗 -> 倒地（極端負豁免保證除了自然 20 外必敗）
    const stateFail = setupPartyState(3, 101)
    const combatFail = startCombat(stateFail, [['goblin', 1]], { skipDeploy: true })
    clearGrid(stateFail)
    const pcFail = combatant(combatFail, stateFail.party[0]!.id)
    const clericFail = combatant(combatFail, 'c_cleric')
    const gobFail = combatFail.combatants.find((c) => c.side === 'enemy')!
    combatFail.order = [clericFail.id, pcFail.id, gobFail.id]
    clericFail.pos = { x: 0, y: 0 }
    pcFail.pos = { x: 0, y: 1 }
    gobFail.pos = { x: 11, y: 6 }
    pcFail.hp = -3
    pcFail.vitalState = 'dying'
    pcFail.baseMods.save = -30
    combatFail.turn = 0

    act(stateFail, { type: 'end_turn' })
    const failLog = combatFail.timeline.find((t) => t.actor === pcFail.id && t.action === '瀕死檢定')
    expect(failLog).toBeDefined()
    expect(failLog?.result).toMatch(/fail|fumble/)
    expect(isDowned(pcFail)).toBe(true)
    expect(pcFail.grievousWound).toBe(true)

    // 測試檢定成功 -> 維持瀕死（高豁免保證除了自然 1 外必過）
    const statePass = setupPartyState(3, 202)
    const combatPass = startCombat(statePass, [['goblin', 1]], { skipDeploy: true })
    clearGrid(statePass)
    const pcPass = combatant(combatPass, statePass.party[0]!.id)
    const clericPass = combatant(combatPass, 'c_cleric')
    const gobPass = combatPass.combatants.find((c) => c.side === 'enemy')!
    combatPass.order = [clericPass.id, pcPass.id, gobPass.id]
    clericPass.pos = { x: 0, y: 0 }
    pcPass.pos = { x: 0, y: 1 }
    gobPass.pos = { x: 11, y: 6 }
    pcPass.hp = -3
    pcPass.vitalState = 'dying'
    pcPass.baseMods.save = 30
    combatPass.turn = 0

    act(statePass, { type: 'end_turn' })
    const passLog = combatPass.timeline.find((t) => t.actor === pcPass.id && t.action === '瀕死檢定')
    expect(passLog).toBeDefined()
    expect(passLog?.result).toMatch(/success|critical/)
    expect(isDying(pcPass)).toBe(true)
    expect(isDowned(pcPass)).toBe(false)
    expect(pcPass.grievousWound).toBeFalsy()
  })

  it('瀕死角色嚴禁任何主動行動、不構成近戰威脅，也不會觸發借機攻擊', () => {
    const state = setupPartyState(4, 303)
    const combat = startCombat(state, [['goblin', 1]], { skipDeploy: true })
    clearGrid(state)
    const pc = combatant(combat, state.party[0]!.id)
    const cleric = combatant(combat, 'c_cleric')
    const gob = combat.combatants.find((c) => c.side === 'enemy')!
    combat.order = [pc.id, cleric.id, gob.id]
    pc.pos = { x: 4, y: 3 }
    cleric.pos = { x: 1, y: 3 }
    gob.pos = { x: 5, y: 3 }
    pc.hp = -4
    pc.vitalState = 'dying'
    pc.ap = pc.apMax
    pc.reactionUsed = false
    combat.turn = 0

    // 1. 敵人在瀕死角色旁不受威脅，離開相鄰格也不會遭瀕死角色借機攻擊
    expect(isThreatened(combat, gob)).toBe(false)
    expect(moveProvokesOpportunity(combat, gob, [{ x: 6, y: 3 }])).toEqual([])

    // 2. 即使回合被異常停在瀕死角色身上，所有主動行動與探測皆被拒絕
    expect(probePlayerAttack(state, { type: 'attack', target: gob.id })).toBeNull()
    expect(() => act(state, { type: 'attack', target: gob.id })).toThrow(/瀕死狀態下無法進行行動/)
    expect(() => act(state, { type: 'defend' })).toThrow(/瀕死狀態下無法進行行動/)
    expect(() => act(state, { type: 'face', dir: 'N' })).toThrow(/瀕死狀態下無法進行行動/)
    expect(() => act(state, { type: 'move', x: 3, y: 3 })).toThrow(/瀕死狀態下無法進行行動/)

    // 3. 允許透過 end_turn 跳過異常殘留回合，自動交棒給下一個活躍我方隊員
    act(state, { type: 'end_turn' })
    expect(currentActor(combat)?.id).toBe(cleric.id)
    expect(isActive(currentActor(combat)!)).toBe(true)
  })
})

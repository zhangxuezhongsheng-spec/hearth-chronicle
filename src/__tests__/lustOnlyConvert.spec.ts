import { describe, expect, it } from 'vitest'
import { act, defenseMult, probePlayerAttack, startCombat } from '@/engine/combat'
import { lewdRules } from '@/engine/data'
import { newGame } from '@/engine/state'

// 性戰場（lustOnly）：非魅惑的傷害改成 lust_convert 比例的慾望（原版 hN 開頭的 floor(amount × lust_convert)），生命不扣。
function setup(lustOnly: boolean) {
  const state = newGame({ name: '性戰場換算', race: 'human', classId: 'fighter', seed: 2026 })
  const combat = startCombat(state, [['goblin', 1]], { deploy: false, tactical: true, lustOnly, scene: '性戰場換算' })
  combat.phase = 'active'
  const pc = combat.combatants.find((c) => c.side === 'party')!
  const foe = combat.combatants.find((c) => c.side === 'enemy')!
  // 純裸骰：屬性修正 0、無增傷、無倍率；目標無狀態、無減傷、慾望抗性 1
  pc.attrs = { str: 10, dex: 10, int: 10, fai: 10, cha: 10 }
  pc.baseMods = { hit: 100 }
  pc.offense = {}
  pc.statuses = []
  pc.dmgMult = 1
  pc.weaponMult = 1
  pc.weapon = { name: '鐵劍', dice: '1d8', type: 'slashing', attr: 'str', range: 1 }
  foe.statuses = []
  foe.baseMods = {}
  foe.armorDr = 0
  foe.resist = {}
  foe.maxHp = 100
  foe.hp = 100
  foe.lust = 0
  foe.lustMods = undefined
  pc.pos = { x: 2, y: 3 }
  foe.pos = { x: 3, y: 3 }
  foe.facing = 'W' // 正面，不觸發側背襲
  combat.grid!.tiles[3 * combat.grid!.width + 2] = 'ground'
  combat.grid!.tiles[3 * combat.grid!.width + 3] = 'ground'
  combat.order = [pc.id, foe.id]
  combat.turn = 0
  pc.ap = 6
  combat.lustMult = 1
  return { state, combat, pc, foe }
}

describe('性戰場：傷害換算成慾望', () => {
  it('慾望增加 = floor(原傷害 × lust_convert)，生命不變', () => {
    const { state, combat, foe } = setup(true)
    expect(combat.lustOnly).toBe(true)
    expect(foe.lustMax).toBeGreaterThan(0)
    expect(defenseMult(foe, 'lust')).toBe(1)
    const convert = lewdRules.arena.lust_convert
    expect(convert).toBeGreaterThan(0)

    const action = { type: 'attack' as const, target: foe.id }
    const probe = probePlayerAttack(state, action)
    expect(probe?.hasAttackDice).toBe(true)
    // 固定骰：每顆都出最大，原傷害 = 骰面總和（無加值、無增傷）
    const rolled = probe!.diceSpecs.map((d) => d.sides)
    const raw = rolled.reduce((a, b) => a + b, 0)

    act(state, action, { attackDiceRolls: rolled })
    expect(foe.hp).toBe(100)
    expect(foe.lust).toBe(Math.floor(raw * convert))
    expect(foe.lust).toBeGreaterThan(0)
  })

  it('同一組固定骰在一般戰鬥扣生命、不加慾望（對照組）', () => {
    const { state, foe } = setup(false)
    const action = { type: 'attack' as const, target: foe.id }
    const rolled = probePlayerAttack(state, action)!.diceSpecs.map((d) => d.sides)
    act(state, action, { attackDiceRolls: rolled })
    expect(foe.hp).toBe(100 - rolled.reduce((a, b) => a + b, 0))
    expect(foe.lust).toBe(0)
  })
})

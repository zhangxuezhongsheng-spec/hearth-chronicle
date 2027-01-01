import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, evaluateAttackDiceOutcome, formatAttackDiceFormula, glassCannonRules, probePlayerAttack, startCombat, syncCombatBalanceRules } from '@/engine/combat'
import { sanitizeRules } from '@/engine/gameRules'
import { newGame } from '@/engine/state'
import { describeCombatLine } from '@/narrator/describe'
import { playAttackDiceClack, playAttackDiceRollTick, playAttackDiceSettle, playAttackDiceTableHit, playAttackDiceThrow } from '@/fx/combatSfx'
import { parseSaveFile } from '@/stores/saves'

function loadMageCombatState() {
  const raw = readFileSync(resolve(process.cwd(), 'public/dev-mage-vfx-save.json'), 'utf8')
  return parseSaveFile(raw).state
}

describe('Two-phase physical 3D attack dice', () => {
  it('formats mixed multi-polyhedral formulas cleanly (e.g. 1d6 + 1d20)', () => {
    expect(formatAttackDiceFormula([6, 20])).toBe('1d6 + 1d20')
    expect(formatAttackDiceFormula([6, 6, 6, 6, 6, 6, 6, 6])).toBe('8d6')
    expect(formatAttackDiceFormula([8, 8, 6, 20])).toBe('2d8 + 1d6 + 1d20')
  })

  it('probes without mutating HP, then computes real damage strictly from supplied physical rolls', () => {
    const baseState = loadMageCombatState()
    const golem = baseState.combat!.combatants.find((c) => c.side === 'enemy' && c.hp > 0)!
    const initialHp = golem.hp
    // 選用必中傷害法術「魔法飛彈」或火球術確保穩定命中驗證數值
    const action = { type: 'ability' as const, ability: 'fireball', tile: { x: golem.pos!.x, y: golem.pos!.y }, circle: 3 }
    const probe = probePlayerAttack(baseState, action)
    expect(probe).not.toBeNull()
    expect(probe!.hasAttackDice).toBe(true)
    // 火球術 3 環為 8d6，全顆拆出待落桌且全為黑曜金（法術／技能骰）
    expect(probe!.diceSpecs.length).toBeGreaterThanOrEqual(8)
    expect(probe!.diceSpecs.every((d) => d.sides === 6)).toBe(true)
    expect(probe!.diceSpecs.every((d) => d.category === 'ability' && d.style === 'obsidian')).toBe(true)
    // 探測階段絕不提前扣血！
    expect(golem.hp).toBe(initialHp)

    // 同一狀態克隆兩份，分別餵入全 1 點與全 6 點的桌面物理讀數
    const lowState = structuredClone(baseState)
    const highState = structuredClone(baseState)
    const lowRolls = probe!.diceSpecs.map(() => 1)
    const highRolls = probe!.diceSpecs.map(() => 6)

    act(lowState, action, { attackDiceRolls: lowRolls })
    act(highState, action, { attackDiceRolls: highRolls })

    const lowGolem = lowState.combat!.combatants.find((c) => c.id === golem.id)!
    const highGolem = highState.combat!.combatants.find((c) => c.id === golem.id)!
    const lowDealt = initialHp - lowGolem.hp
    const highDealt = initialHp - highGolem.hp

    expect(lowDealt).toBeGreaterThan(0)
    expect(highDealt).toBeGreaterThan(lowDealt)

    const highLog = highState.combat!.timeline.find((t) => t.damageDice)
    expect(highLog?.damageDice?.rolls).toEqual(highRolls)
    expect(highLog?.damageDice?.total).toBe(highRolls.reduce((a, b) => a + b, 0))

    // 確保 describeCombatLine 渲染含攻擊骰明細的戰報行時絕不報錯，且完整呈現算式與傷害
    const names = Object.fromEntries(highState.combat!.combatants.map((c) => [c.id, c.name]))
    const line = describeCombatLine(highLog!, names)
    expect(line.text).toContain('攻擊骰')
    expect(line.text).toContain(String(highRolls.reduce((a, b) => a + b, 0)))
  })

  it('assigns distinct die styles for weapon (crimson), ability/spell (obsidian), and bonus elemental dice (ivory), all collected together for simultaneous throw', () => {
    const state = newGame({ name: '三色套骰測試', race: 'human', classId: 'fighter', seed: 909 })
    const combat = startCombat(state, [['goblin', 1]], { deploy: false, tactical: true, scene: '骰色測試' })
    combat.phase = 'active'
    const pc = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    // 暈眩敵人確保 100% 命中，方便穩定驗證所有基礎傷害骰一次收集與三色分類
    foe.statuses.push({ id: 'stunned', turns: 2, source: pc.id })
    foe.maxHp = 999
    foe.hp = 999
    pc.pos = { x: 2, y: 3 }
    foe.pos = { x: 3, y: 3 }
    combat.grid!.tiles[3 * combat.grid!.width + 2] = 'ground'
    combat.grid!.tiles[3 * combat.grid!.width + 3] = 'ground'
    if (combat.grid!.elevations) {
      combat.grid!.elevations[3 * combat.grid!.width + 2] = 0
      combat.grid!.elevations[3 * combat.grid!.width + 3] = 0
    }
    pc.ap = 6
    pc.slots = [4, 4, 4]
    pc.slotMax = [4, 4, 4]
    pc.abilities = Array.from(new Set([...pc.abilities, 'power_strike', 'divine_smite', 'ice_knife']))
    combat.order = [pc.id, foe.id]
    combat.turn = 0

    // 1) 純武器普攻 → 全為緋紅鎏金（crimson）
    const pWeapon = probePlayerAttack(state, { type: 'attack', target: foe.id })
    expect(pWeapon?.hasAttackDice).toBe(true)
    expect(pWeapon!.diceSpecs.every((d) => d.category === 'weapon' && d.style === 'crimson')).toBe(true)

    // 2) 重擊（武器段 + 技能加骰段）→ 紅(武器) + 黑曜金(技能) 同批收集齊投
    const pPower = probePlayerAttack(state, { type: 'ability', ability: 'power_strike', target: foe.id })
    expect(pPower?.hasAttackDice).toBe(true)
    expect(pPower!.diceSpecs.some((d) => d.category === 'weapon' && d.style === 'crimson')).toBe(true)
    expect(pPower!.diceSpecs.some((d) => d.category === 'ability' && d.style === 'obsidian')).toBe(true)

    // 3) 至聖斬（武器段 + 2d8 光耀附加屬性）→ 紅(武器) + 聖白(附加屬性) 同批收集齊投
    const pSmite = probePlayerAttack(state, { type: 'ability', ability: 'divine_smite', target: foe.id })
    expect(pSmite?.hasAttackDice).toBe(true)
    expect(pSmite!.diceSpecs.some((d) => d.category === 'weapon' && d.style === 'crimson')).toBe(true)
    expect(pSmite!.diceSpecs.some((d) => d.category === 'bonus' && d.style === 'ivory' && d.element === 'radiant')).toBe(true)

    // 4) 冰刃（主法術 1d10 + 附加寒冰 2d6）→ 黑曜金(法術) + 聖白(附加寒冰) 同批收集齊投
    const pIce = probePlayerAttack(state, { type: 'ability', ability: 'ice_knife', target: foe.id })
    expect(pIce?.hasAttackDice).toBe(true)
    expect(pIce!.diceSpecs.some((d) => d.category === 'ability' && d.style === 'obsidian')).toBe(true)
    expect(pIce!.diceSpecs.some((d) => d.category === 'bonus' && d.style === 'ivory' && d.element === 'cold')).toBe(true)

    // 5) 給角色掛「神聖武器」命中附傷狀態再放「重擊」→ 紅(武器) + 黑曜金(技能) + 聖白(神聖附傷) 三色齊飛！
    pc.statuses.push({ id: 'sacred_weapon', turns: 2, source: pc.id })
    const pTriple = probePlayerAttack(state, { type: 'ability', ability: 'power_strike', target: foe.id })
    expect(pTriple?.hasAttackDice).toBe(true)
    const styles = new Set(pTriple!.diceSpecs.map((d) => d.style))
    expect(styles.has('crimson')).toBe(true)
    expect(styles.has('obsidian')).toBe(true)
    expect(styles.has('ivory')).toBe(true)

    // 6) 實戰結算驗證每一筆 DamageBreakdown（基礎骰點 + 屬性加值 × 背襲倍率 − 防具減傷 = 真實扣血）
    foe.facing = 'E' // 敵人面朝東，pc 在其西側 (2,3) 攻擊 (3,3) 觸發背襲 ×1.5！
    foe.armorDr = 3
    const hpBefore = foe.hp
    const fixedRolls = pTriple!.diceSpecs.map(() => 6)
    act(state, { type: 'ability', ability: 'power_strike', target: foe.id }, { attackDiceRolls: fixedRolls })
    const hpLost = hpBefore - foe.hp
    const entry = [...combat.timeline].reverse().find((e) => e.actor === pc.id && (e.effects ?? []).some((x) => x.type === 'damage'))!
    const dmgEffects = (entry.effects ?? []).filter((e) => e.type === 'damage')
    expect(dmgEffects.length).toBeGreaterThanOrEqual(3)
    expect(dmgEffects.every((e) => !!e.damageBreakdown)).toBe(true)

    const weaponBd = dmgEffects.find((e) => e.damageBreakdown?.category === 'weapon')!.damageBreakdown!
    expect(weaponBd.diceRolls?.every((r) => r === 6)).toBe(true)
    expect(weaponBd.multParts.some((m) => m.label === '背襲' && m.mult === 1.5)).toBe(true)
    expect(weaponBd.cutParts.some((c) => c.label === '防具減傷' && c.value === -3)).toBe(true)

    const names = Object.fromEntries(combat.combatants.map((c) => [c.id, c.name]))
    const logLine = describeCombatLine(entry, names)
    expect(logLine.damages?.length).toBe(1)
    expect(logLine.totalDamage).toBe(hpLost)
  })

  it('evaluates exact WYSIWYG damage and explicit percent modifiers before settling without mutating state', () => {
    const state = newGame({ name: '所見即所得測試', race: 'human', classId: 'fighter', seed: 2026 })
    const combat = startCombat(state, [['goblin', 1]], { deploy: false, tactical: true, scene: '直出傷害驗證' })
    combat.phase = 'active'
    const pc = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    // 1) 純裸骰情境：屬性修正 0、無裝備額外傷害、無護甲減傷、正面攻擊（無側背襲）
    pc.attrs = { str: 10, dex: 10, int: 10, fai: 10, cha: 10 }
    pc.baseMods = {}
    pc.offense = {}
    pc.weapon = { name: '鐵劍', dice: '1d8', type: 'slashing', attr: 'str', range: 1 }
    foe.statuses.push({ id: 'stunned', turns: 2, source: pc.id })
    foe.armorDr = 0
    foe.resist = {}
    foe.maxHp = 100
    foe.hp = 100
    pc.pos = { x: 2, y: 3 }
    foe.pos = { x: 3, y: 3 }
    foe.facing = 'W' // 敵人面朝西正面對著 pc，不觸發側背襲
    combat.grid!.tiles[3 * combat.grid!.width + 2] = 'ground'
    combat.grid!.tiles[3 * combat.grid!.width + 3] = 'ground'
    if (combat.grid!.elevations) {
      combat.grid!.elevations[3 * combat.grid!.width + 2] = 0
      combat.grid!.elevations[3 * combat.grid!.width + 3] = 0
    }
    combat.order = [pc.id, foe.id]
    combat.turn = 0
    pc.ap = 6

    const action = { type: 'attack' as const, target: foe.id }
    const probe = probePlayerAttack(state, action)
    expect(probe?.hasAttackDice).toBe(true)
    const rolled = probe!.diceSpecs.map(() => 6)
    const summary = evaluateAttackDiceOutcome(state, action, rolled)
    expect(summary).not.toBeNull()
    expect(summary!.percentMods).toEqual([])
    expect(summary!.cutParts).toEqual([])
    expect(summary!.flatMods).toEqual([])
    // 骰出多少就打多少，一分不差！
    expect(summary!.finalDamage).toBe(summary!.diceTotal)
    expect(foe.hp).toBe(100) // 純預覽不改真實血量

    act(state, action, { attackDiceRolls: rolled })
    expect(100 - foe.hp).toBe(summary!.finalDamage)

    // 2) 帶百分比修正 + 護甲減傷情境：背襲 +50% + 防具減傷 -3
    foe.facing = 'E' // 敵人背對 pc 觸發背襲 +50%
    foe.armorDr = 3
    const hpBeforeBackstab = foe.hp
    const probe2 = probePlayerAttack(state, action)
    expect(probe2?.hasAttackDice).toBe(true)
    const rolled2 = probe2!.diceSpecs.map(() => 6)
    const summary2 = evaluateAttackDiceOutcome(state, action, rolled2)
    expect(summary2).not.toBeNull()
    expect(summary2!.percentMods).toContainEqual({ label: '背襲', text: '+50%', mult: 1.5, positive: true })
    expect(summary2!.cutParts).toContainEqual({ label: '防具減傷', value: -3 })
    expect(summary2!.finalDamage).toBe(Math.floor(summary2!.diceTotal * 1.5) - 3)

    act(state, action, { attackDiceRolls: rolled2 })
    expect(hpBeforeBackstab - foe.hp).toBe(summary2!.finalDamage)
  })

  it('defaults combat multipliers to 1.0x / +0 hit and still supports customizing via save game rules mid-combat', () => {
    const state = newGame({ name: '規則倍率測試', race: 'human', classId: 'fighter', seed: 1024 })
    // 預設讀取 combat.json 的純粹所見即所得基準（全 1.0x / +0）
    expect(glassCannonRules(state).party_damage_mult).toBe(1)
    expect(glassCannonRules(state).enemy_damage_mult).toBe(1)
    expect(glassCannonRules(state).party_hit_bonus).toBe(0)
    expect(glassCannonRules(state).enemy_hit_bonus).toBe(0)

    const combat = startCombat(state, [['goblin', 1]], { deploy: false, tactical: true, scene: '原味桌遊檢驗' })
    const pc = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    expect(pc.dmgMult).toBeUndefined()
    expect(foe.dmgMult).toBeUndefined()
    expect(pc.gcHitApplied).toBe(0)
    expect(foe.gcHitApplied).toBe(0)

    // 在戰鬥進行中動態調成我方 2.5x、敵方 1.5x、我方命中 +3，syncCombatBalanceRules 立刻生效
    const prevPcHit = pc.baseMods.hit ?? 0
    state.options = {
      defeatLoot: 'half',
      ...sanitizeRules({
        partyDmgMult: 2.5,
        enemyDmgMult: 1.5,
        partyHitBonus: 3,
      }),
    }
    syncCombatBalanceRules(state)
    expect(pc.dmgMult).toBe(2.5)
    expect(foe.dmgMult).toBe(1.5)
    expect(pc.baseMods.hit).toBe(prevPcHit + 3)
    expect(pc.gcHitApplied).toBe(3)
  })

  it('safely executes all 3D physical dice SFX helpers without throwing in headless test environments', () => {
    expect(() => playAttackDiceThrow(1)).not.toThrow()
    expect(() => playAttackDiceThrow(8)).not.toThrow()
    expect(() => playAttackDiceTableHit(0.9, 'crimson', -0.3)).not.toThrow()
    expect(() => playAttackDiceTableHit(0.4, 'obsidian', 0.25)).not.toThrow()
    expect(() => playAttackDiceRollTick(0.35, 'ivory', 0.1)).not.toThrow()
    expect(() => playAttackDiceClack(0.7, 0)).not.toThrow()
    expect(() => playAttackDiceSettle(false, 1)).not.toThrow()
    expect(() => playAttackDiceSettle(true, 4)).not.toThrow()
  })
})

import { describe, expect, it, afterEach } from 'vitest'
import { arenaBlocked, arenaPurse, arenaRules, arenaTier, startArena } from '@/engine/arena'
import { act, currentActor, effectiveLustMax, finishCombat, isInRange, weaponRangeOf, type Combatant } from '@/engine/combat'
import { enterLocation, standOn, type CellKind } from '@/engine/grid'
import { lewdOf } from '@/engine/lewd'
import { pcOf } from '@/engine/party'
import { addItem, newGame } from '@/engine/state'
import type { GameState } from '@/engine/types'
import { setContentFilters } from '@/engine/content'

function game(location = 'albena'): GameState {
  const state = newGame({ name: '莉雅', race: 'human', classId: 'bard', seed: 9, birthplace: location })
  enterLocation(state)
  standOn(state, `lm_uw_arena_${location}` as CellKind)
  state.money_cc = 10000
  return state
}

/** 戰棋有射程：單挑時兩人可能相隔好幾格，攻擊前先站到對方面前 */
function standBeside(state: GameState, me: Combatant, foe: Combatant) {
  const combat = state.combat!
  if (!combat.grid || !me.pos || !foe.pos) return
  const [ox, oy] = [me.pos.x, me.pos.y]
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    me.pos = { x: foe.pos.x + dx, y: foe.pos.y + dy }
    if (isInRange(combat, me, foe, weaponRangeOf(me))) return
  }
  me.pos = { x: ox, y: oy }
}

function win(state: GameState) {
  for (const c of state.combat!.combatants) if (c.side === 'enemy') c.hp = 0
  state.combat!.status = 'victory'
  return finishCombat(state)
}

function lose(state: GameState) {
  for (const c of state.combat!.combatants) if (c.side === 'party') c.hp = 0
  state.combat!.status = 'defeat'
  return finishCombat(state)
}

describe('淫鬥場', () => {
  it('在地下街的淫鬥場才能報名；酒館、娼館與沒有淫鬥場的城都不行', () => {
    expect(arenaBlocked(game())).toBeUndefined()
    expect(arenaBlocked(game('rhineburg'))).toContain('沒有淫鬥場')
    const state = game()
    standOn(state, 'tavern')
    expect(arenaBlocked(state)).toContain('沒有淫鬥場')
    standOn(state, 'brothel')
    expect(arenaBlocked(state)).toContain('沒有淫鬥場')
  })

  it('贏了發獎金、記連勝，贏夠了換更強的對手；輸了不損失錢、沒有戰敗事件', () => {
    const state = game()
    const fee = arenaRules().fee
    for (let i = 0; i < arenaRules().streak_per_tier; i++) {
      const money = state.money_cc
      startArena(state, 'beast')
      expect(state.combat?.arena?.ring).toBe('beast')
      const r = win(state)
      expect(r.outcome.tags).toContain('淫鬥場')
      expect(state.money_cc).toBeGreaterThanOrEqual(money - fee + arenaPurse(0).prize)
    }
    expect(arenaTier(state, 'beast')).toBe(1)
    startArena(state, 'beast')
    const money = state.money_cc
    lose(state)
    expect(state.money_cc).toBe(money)
    expect(state.pendingDefeat).toBeUndefined()
    expect(arenaTier(state, 'beast')).toBe(0)
    expect(state.arena?.albena?.beast?.best).toBe(2)
  })

  it('拘束戰鬥場：上場前戴上鎖好的拘束具，打完拿回行囊', () => {
    const state = game()
    expect(() => startArena(state, 'bound')).toThrow('拘束具')
    addItem(state.inventory, '皮眼罩', 1)
    startArena(state, 'bound', { restraint: '皮眼罩' })
    const pc = pcOf(state)
    const slot = state.combat!.arena!.restraint!.slot
    expect(pc.gear?.[slot]).toMatchObject({ name: '皮眼罩', lock: 'white' })
    expect(state.inventory.some((i) => i.name === '皮眼罩')).toBe(false)
    win(state)
    expect(pc.gear?.[slot]?.name).not.toBe('皮眼罩')
    expect(state.inventory.find((i) => i.name === '皮眼罩')?.qty).toBe(1)
  })

  it('賭注賽輸了曝露名聲、順從上升', () => {
    const state = game()
    const pc = pcOf(state)
    const before = lewdOf(pc).submission
    startArena(state, 'beast', { wager: true })
    expect(state.combat!.arena!.fee).toBe(arenaRules().fee * arenaRules().wager.mult)
    lose(state)
    expect(lewdOf(pc).submission).toBe(before + 1)
  })

  it('性戰場：生命傷害改成慾望，對手第三次高潮就倒下', () => {
    const state = game()
    const pc = pcOf(state)
    pc.level = 8
    startArena(state, 'lust')
    if (state.combat?.phase === 'deploy') act(state, { type: 'deploy_confirm' })
    const combat = state.combat!
    expect(combat.lustOnly).toBe(true)
    const me = combat.combatants.find((c) => c.id === pc.id)!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    for (let i = 0; i < 20 && combat.status === 'ongoing' && currentActor(combat)?.id !== me.id; i++) act(state, { type: 'end_turn' })
    expect(me.hp).toBe(me.maxHp)
    me.attrs.str = 40
    me.attrs.dex = 40
    const hp = foe.hp
    foe.lust = 0
    standBeside(state, me, foe)
    act(state, { type: 'attack', target: foe.id })
    expect(foe.hp).toBe(hp)
    expect(foe.lust).toBeGreaterThan(0)
    // 已經高潮兩次：第三次就倒下（慾望勝利），不扣真實傷害
    for (let i = 0; i < 20 && combat.status === 'ongoing' && currentActor(combat)?.id !== me.id; i++) act(state, { type: 'end_turn' })
    foe.climaxes = 2
    foe.lust = effectiveLustMax(foe) - 1
    foe.statuses = []
    me.ap = me.apMax
    standBeside(state, me, foe)
    act(state, { type: 'attack', target: foe.id })
    expect(foe.hp).toBe(0)
    expect(foe.lustDefeated).toBe(true)
    expect(combat.status).toBe('victory')
  })
})

describe('性戰場', () => {
  function myTurn(state: GameState, me: Combatant) {
    for (let i = 0; i < 20 && state.combat?.status === 'ongoing' && currentActor(state.combat)?.id !== me.id; i++) act(state, { type: 'end_turn' })
  }
  afterEach(() => setContentFilters({ pc_unwilling: true }))

  function arena() {
    const state = newGame({ name: '莉雅', race: 'human', classId: 'bard', seed: 9, birthplace: 'albena' })
    enterLocation(state)
    standOn(state, 'lm_uw_arena_albena' as CellKind)
    state.money_cc = 10000
    const pc = pcOf(state)
    pc.level = 17
    pc.loadout = undefined
    pc.abilities.push('power_word_kill')
    startArena(state, 'lust')
    if (state.combat?.phase === 'deploy') act(state, { type: 'deploy_confirm' })
    const me = state.combat!.combatants.find((c) => c.id === pc.id)!
    const foe = state.combat!.combatants.find((c) => c.side === 'enemy')!
    myTurn(state, me)
    return { state, me, foe }
  }

  it('律令：死不殺人，改成讓對手立刻高潮一次', () => {
    const { state, me, foe } = arena()
    me.slots = [9, 9, 9, 9, 9, 9, 9, 9, 9]
    const hp = foe.hp
    act(state, { type: 'ability', ability: 'power_word_kill', target: foe.id })
    expect(foe.hp).toBe(hp)
    expect(foe.climaxes).toBe(1)
  })

  it('對手第三次高潮倒下，不標「隊員倒下」', () => {
    const { state, foe } = arena()
    foe.climaxes = 2
    foe.lust = effectiveLustMax(foe) - 1
    const me = state.combat!.combatants.find((c) => c.side === 'party')!
    me.slots = [9, 9, 9, 9, 9, 9, 9, 9, 9]
    act(state, { type: 'ability', ability: 'power_word_kill', target: foe.id })
    expect(state.combat!.status).toBe('victory')
    expect(foe.lustDefeated).toBe(true)
    const report = finishCombat(state)
    expect(report.outcome.tags).not.toContain('隊員倒下')
    expect(report.outcome.tags).toContain('慾望勝利')
  })
})

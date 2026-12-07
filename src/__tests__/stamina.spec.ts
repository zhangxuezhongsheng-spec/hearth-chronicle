import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import TabletopHeroCard from '@/components/tabletop/TabletopHeroCard.vue'
import { act, finishCombat, startCombat } from '@/engine/combat'
import { gainXp } from '@/engine/character'
import { createCombatShowcaseSave, createDawnlightSandboxSave } from '@/engine/demoSave'
import { checkModifiers } from '@/engine/perks'
import { newGame, addItem } from '@/engine/state'
import { enterLocation, standOn } from '@/engine/grid'
import { longRest, shortRest } from '@/engine/rest'
import { useItem } from '@/engine/inventory'
import { Rng } from '@/engine/rng'
import { currentStamina, maxStamina, setStamina, staminaCheckBonus, staminaXpMultiplier } from '@/engine/stamina'
import { describeChanges, describeCombatLine, describeEntry } from '@/narrator/describe'
import { useGame } from '@/stores/game'

let mounted: VueWrapper | undefined
beforeEach(() => {
  setActivePinia(createPinia())
})
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

describe('個人體力', () => {
  it('依力量以凸曲線計算上限，並正確套用分段效果', () => {
    const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 23 })
    const pc = state.party[0]!
    pc.attrs.str = 10
    expect(maxStamina(pc)).toBe(100)
    pc.attrs.str = 18
    expect(maxStamina(pc)).toBe(116)
    pc.attrs.str = 30
    expect(maxStamina(pc)).toBe(200)

    pc.attrs.str = 10
    pc.stamina = 100
    expect(checkModifiers(pc, { context: 'action', attr: 'str' }).find((part) => part.label === '體力')?.value).toBe(1)
    pc.stamina = 24
    expect(checkModifiers(pc, { context: 'action', attr: 'str' }).find((part) => part.label === '體力')?.value).toBe(-2)
    for (const [value, bonus, xp] of [[76, 1, 1.1], [75, 0, 1], [50, 0, 1], [49, -1, 0.9], [25, -1, 0.9], [24, -2, 0.7]] as const) {
      setStamina(pc, value)
      expect(staminaCheckBonus(pc), `体力 ${value}% 检定`).toBe(bonus)
      expect(staminaXpMultiplier(pc), `体力 ${value}% 经验`).toBe(xp)
    }
  })

  it('舊角色缺欄位時視為滿體力，XP依體力倍率調整', () => {
    const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 24 })
    const pc = state.party[0]!
    delete pc.stamina
    expect(currentStamina(pc)).toBe(maxStamina(pc))
    setStamina(pc, 24)
    const before = pc.xp
    gainXp(pc, 10, new Rng(25))
    expect(pc.xp - before).toBe(7)
  })

  it('戰鬥開始、撤退嘗試與戰敗分別扣除全隊體力', () => {
    const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 26 })
    for (const member of state.party) setStamina(member, maxStamina(member))
    const combat = startCombat(state, [['goblin', 1]])
    expect(state.party.every((member) => currentStamina(member) === maxStamina(member) - 5)).toBe(true)
    combat.fleeDcMod = 1000
    const actor = combat.combatants.find((unit) => unit.side === 'party' && !unit.ally)!
    combat.turn = combat.order.indexOf(actor.id)
    act(state, { type: 'flee' })
    expect(state.party.every((member) => currentStamina(member) === maxStamina(member) - 10)).toBe(true)
    state.combat!.status = 'defeat'
    const report = finishCombat(state)
    expect(state.party.every((member) => currentStamina(member) === maxStamina(member) - 20)).toBe(true)
    expect(report.timeline?.some((t) => t.staminaLog && t.action === '戰敗消耗體力')).toBe(true)
  })

  it('短休依獨立骰值恢復體力，長休恢復至上限', () => {
    const state = newGame({ name: '休息者', race: 'human', classId: 'fighter', seed: 28, birthplace: 'rhineburg' })
    enterLocation(state)
    const pc = state.party[0]!
    pc.hp = 1
    setStamina(pc, 0)
    const short = shortRest(state)
    expect('report_id' in short).toBe(true)
    if (!('report_id' in short)) return
    const recovered = currentStamina(pc)
    expect(recovered).toBeGreaterThanOrEqual(Math.round(maxStamina(pc) * 0.1))
    expect(recovered).toBeLessThanOrEqual(Math.round(maxStamina(pc) * 0.25))
    expect(short.changes.stamina?.[0]?.actor).toBe(pc.id)
    setStamina(pc, 0)
    standOn(state, 'inn')
    const long = longRest(state, 'inn')
    expect(currentStamina(pc)).toBe(maxStamina(pc))
    expect(long.changes.stamina?.some((change) => change.actor === pc.id && change.after === change.max)).toBe(true)
  })

  it('可食用的黑麵包恢復體力並保留正常用餐效果', () => {
    const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 27 })
    const pc = state.party[0]!
    setStamina(pc, 50)
    addItem(state.inventory, '黑麵包', 1)
    const report = useItem(state, '黑麵包', pc.id)
    expect(currentStamina(pc)).toBe(55)
    expect(report.changes.stamina?.[0]?.reason).toContain('黑麵包')
    expect(report.changes.items_lost).toEqual([{ name: '黑麵包', qty: 1 }])
  })

  it('進入戰鬥、撤退（成敗）與戰敗均即時寫入戰鬥紀錄且不重複扣減', () => {
    const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 29 })
    const pc = state.party[0]!
    const startMax = maxStamina(pc)
    setStamina(pc, startMax)

    const combat = startCombat(state, [['goblin', 1]])
    const enterLog = combat.timeline.find((t) => t.staminaLog && t.action === '進入戰鬥消耗體力')
    expect(enterLog).toBeDefined()
    expect(enterLog?.effects?.[0]?.text).toBe(`體力 -5（${startMax} → ${startMax - 5}）`)
    const names = Object.fromEntries(state.party.map((m) => [m.id, m.name]))
    expect(describeCombatLine(enterLog!, names).text).toContain('進入戰鬥消耗體力')
    expect(describeCombatLine(enterLog!, names).text).toContain(`體力 -5（${startMax} → ${startMax - 5}）`)
    expect(describeEntry(enterLog!, names)).toContain('進入戰鬥消耗體力')

    // 撤退失敗
    combat.fleeDcMod = 1000
    const actor = combat.combatants.find((u) => u.side === 'party' && !u.ally)!
    combat.turn = combat.order.indexOf(actor.id)
    act(state, { type: 'flee' })
    const failFleeLog = combat.timeline.find((t) => t.staminaLog && t.action === '撤退失敗消耗體力')
    expect(failFleeLog).toBeDefined()
    expect(failFleeLog?.effects?.[0]?.text).toBe(`體力 -5（${startMax - 5} → ${startMax - 10}）`)

    // 撤退成功
    combat.fleeDcMod = -1000
    combat.turn = combat.order.indexOf(actor.id)
    actor.ap = 10
    act(state, { type: 'flee' })
    expect(combat.status).toBe('fled')
    const okFleeLog = combat.timeline.find((t) => t.staminaLog && t.action === '撤退消耗體力')
    expect(okFleeLog).toBeDefined()
    expect(okFleeLog?.effects?.[0]?.text).toBe(`體力 -5（${startMax - 10} → ${startMax - 15}）`)

    const fledReport = finishCombat(state)
    expect(fledReport.party[0]?.stamina).toEqual([startMax, startMax - 15, startMax])
    expect(describeChanges(fledReport).some((line) => line.includes('體力 -5'))).toBe(true)

    // 戰敗：認輸後立即扣體力並寫入 combat.timeline，finishCombat 不會重複扣減
    const state2 = newGame({ name: '戰敗者', race: 'human', classId: 'fighter', seed: 30 })
    const pc2 = state2.party[0]!
    const max2 = maxStamina(pc2)
    setStamina(pc2, max2)
    const combat2 = startCombat(state2, [['goblin', 1]])
    const actor2 = combat2.combatants.find((u) => u.side === 'party' && !u.ally)!
    combat2.turn = combat2.order.indexOf(actor2.id)
    act(state2, { type: 'surrender', willing: false })
    expect(combat2.status).toBe('defeat')
    expect(currentStamina(pc2)).toBe(max2 - 15)
    expect(combat2.timeline.filter((t) => t.staminaLog && t.action === '戰敗消耗體力')).toHaveLength(1)

    const defeatReport = finishCombat(state2)
    expect(currentStamina(pc2)).toBe(max2 - 15)
    expect(defeatReport.timeline?.filter((t) => t.staminaLog && t.action === '戰敗消耗體力')).toHaveLength(1)
    expect(defeatReport.party[0]?.stamina).toEqual([max2, max2 - 15, max2])
  })

  it('桌面主角卡在生命與歷練之間顯示綠色體力條，且隨戰前戰後體力更新', () => {
    const game = useGame()
    const sandbox = createDawnlightSandboxSave()
    const pc = sandbox.party[0]!
    game.state = sandbox

    mounted = mount(TabletopHeroCard, {
      props: { moneyShown: sandbox.money_cc },
      global: { stubs: { Avatar: true, GameIcon: true } },
    })

    const rows = mounted.findAll('.bars .seg-row')
    expect(rows.map((r) => r.find('.bar-label').text())).toEqual(['生命', '體力', '歷練'])
    expect(rows[1]!.find('.seg-track').classes()).toContain('stamina')
    expect(rows[2]!.find('.seg-track').classes()).toContain('xp')
    expect(rows[1]!.find('.bar-val').text()).toBe(`${currentStamina(pc)}/${maxStamina(pc)}`)

    mounted.unmount()
    const combatSave = createCombatShowcaseSave()
    const combatPc = combatSave.party[0]!
    game.state = combatSave
    mounted = mount(TabletopHeroCard, {
      props: { moneyShown: combatSave.money_cc },
      global: { stubs: { Avatar: true, GameIcon: true } },
    })
    const combatRows = mounted.findAll('.bars .seg-row')
    expect(combatRows.map((r) => r.find('.bar-label').text())).toEqual(['生命', '體力', '行動'])
    expect(maxStamina(combatPc)).toBe(109)
    expect(currentStamina(combatPc)).toBe(104)
    expect(combatRows[1]!.find('.bar-val').text()).toBe('104/109')
  })
})

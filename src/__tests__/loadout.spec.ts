import { describe, expect, it } from 'vitest'
import { carriedAbilities, carryLearned, countsForLoadout, defaultLoadoutCaps, isCantrip, loadoutUsage, setCarried } from '@/engine/character'
import { startCombat } from '@/engine/combat'
import { classAbilities, classDef } from '@/engine/data'
import { gameRule, RULE_DEFS } from '@/engine/gameRules'
import { pcOf } from '@/engine/party'
import { newGame } from '@/engine/state'
import { chooseAbility, setAbilityCarried } from '@/engine/town'

/** 法師：技能與法術夠多，可以超過上限 */
function wizard(extra: number) {
  const state = newGame({ name: '艾倫', race: 'human', classId: 'wizard', seed: 7 })
  const pc = pcOf(state)
  const pool = classAbilities('wizard').filter((a) => a.type !== 'cantrip' && !pc.abilities.includes(a.id))
  const counted = pc.abilities.filter(countsForLoadout).length
  pc.abilities.push(...pool.slice(0, Math.max(0, extra - counted)).map((a) => a.id))
  return { state, pc, pool }
}

describe('技能攜帶上限（雙軌動態上限）', () => {
  it('預設基礎 4 個，依生命層級主角 4→6（戲法 2→3）、NPC 4→5（戲法 2），0 表示不限', () => {
    expect(RULE_DEFS.skillLoadout.default).toBe(4)
    expect(gameRule({ options: { defeatLoot: 'keep' } }, 'skillLoadout')).toBe(4)
    expect(defaultLoadoutCaps({ level: 1, isPlayer: true })).toEqual({ main: 4, cantrip: 2 })
    expect(defaultLoadoutCaps({ level: 10, isPlayer: true })).toEqual({ main: 5, cantrip: 2 })
    expect(defaultLoadoutCaps({ level: 14, isPlayer: true })).toEqual({ main: 5, cantrip: 3 })
    expect(defaultLoadoutCaps({ level: 22, isPlayer: true })).toEqual({ main: 6, cantrip: 3 })
    expect(defaultLoadoutCaps({ level: 1, isPlayer: false })).toEqual({ main: 4, cantrip: 2 })
    expect(defaultLoadoutCaps({ level: 15, isPlayer: false })).toEqual({ main: 5, cantrip: 2 })
  })

  it('沒選過時先帶職業的起始能力，其他帶最近學會的；戲法依戲法上限獨立攜帶', () => {
    const { pc } = wizard(15)
    const counted = pc.abilities.filter(countsForLoadout)
    expect(counted.length).toBe(15)
    const core = classDef('wizard').start.filter(countsForLoadout)
    const others = counted.filter((id) => !core.includes(id))
    const carried = carriedAbilities(pc, 4)
    expect(carried.filter(countsForLoadout)).toEqual(counted.filter((id) => core.includes(id) || others.slice(-(4 - core.length)).includes(id)))
    expect(loadoutUsage(pc, 4)).toMatchObject({ carried: 4, library: 11 })
    // 戲法超過 2 個時，多出的戲法留在技能庫，並可自由切換
    const extraCantrips = classAbilities('wizard').filter((a) => a.type === 'cantrip' && !pc.abilities.includes(a.id)).slice(0, 2)
    pc.abilities.push(...extraCantrips.map((a) => a.id))
    const usage = loadoutUsage(pc, { main: 4, cantrip: 2 })
    expect(usage.cantripCarried).toBe(2)
    expect(usage.cantripLibrary).toBe(pc.abilities.filter(isCantrip).length - 2)
    // 不限：全部帶上
    expect(carriedAbilities(pc, 0)).toEqual(pc.abilities)
  })

  it('學會新的：沒滿就帶上，滿了留在技能庫，不擠掉原本帶的', () => {
    const { pc, pool } = wizard(3)
    const a = pool[20]!.id
    const b = pool[21]!.id
    pc.abilities.push(a)
    expect(carryLearned(pc, a, 4)).toBe(true)
    expect(carriedAbilities(pc, 4)).toContain(a)
    const before = carriedAbilities(pc, 4)
    pc.abilities.push(b)
    expect(carryLearned(pc, b, 4)).toBe(false)
    expect(carriedAbilities(pc, 4)).toEqual(before)
    expect(loadoutUsage(pc, 4)).toMatchObject({ carried: 4, library: 1 })
  })

  it('換技能与戲法：放回一個再帶上另一個；帶滿時不能再帶', () => {
    const { pc } = wizard(6)
    const library = pc.abilities.filter((id) => countsForLoadout(id) && !carriedAbilities(pc, 4).includes(id))
    expect(() => setCarried(pc, library[0]!, true, 4)).toThrow('帶滿')
    const out = carriedAbilities(pc, 4).find(countsForLoadout)!
    setCarried(pc, out, false, 4)
    setCarried(pc, library[0]!, true, 4)
    const carried = carriedAbilities(pc, 4)
    expect(carried).toContain(library[0])
    expect(carried).not.toContain(out)
    expect(loadoutUsage(pc, 4).carried).toBe(4)
  })

  it('戰鬥只帶攜帶中的；戰鬥中不能換', () => {
    const { state, pc } = wizard(15)
    state.options = { ...state.options!, skillLoadout: 10 }
    const combat = startCombat(state, [['goblin', 1]])
    const me = combat.combatants.find((x) => x.id === pc.id)!
    expect(me.abilities).toEqual(carriedAbilities(pc, 10))
    expect(me.abilities.filter(countsForLoadout).length).toBe(10)
    expect(() => setAbilityCarried(state, pc.id, pc.abilities.find(countsForLoadout)!, false)).toThrow('戰鬥中')
  })

  it('升級選能力時帶滿會提示', () => {
    const { state, pc, pool } = wizard(4)
    const id = pool.find((a) => !pc.abilities.includes(a.id))!.id
    pc.pendingAbilityChoices = [[id]]
    const report = chooseAbility(state, pc.id, id)
    expect(report.outcome.summary).toContain('技能庫')
    expect(carriedAbilities(pc, 4)).not.toContain(id)
  })
})

import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import schema from '../../schemas/report.schema.json'
import { prepareAction, resolveAction } from '@/engine/actions'
import { negotiateDc } from '@/engine/companions'
import { geography, npcTags, slaveryRules, tagDcMod } from '@/engine/data'
import { applyEffects } from '@/engine/effects'
import { crossLink, currentArea, enterLocation, getArea, move, position, standOn } from '@/engine/grid'
import { buyHome, homeOnLot, lotsOf, manorOf } from '@/engine/homes'
import {
  allowedDays, applyLeave, atMasterHome, currentMasterHome, homeDeadline, householdOf, leaveDc, mayExtend, mayLeaveHouse, overdueChance, permitWindow, sendToMasterHome, strictPoints, syncMasterHome,
} from '@/engine/masterHome'
import { peopleHere } from '@/engine/population'
import { generateNpc, registerNpc } from '@/engine/npcs'
import { isBound, isEnslaved, joinParty, leaderOf, pcOf, playerEscapes, recapturePlayer } from '@/engine/party'
import { isHostile, pickTags } from '@/engine/population'
import { changeMaster } from '@/engine/party'
import { Rng } from '@/engine/rng'
import { repairStrandedRoad, startJourney } from '@/engine/road'
import { answerMasterEvent, applyPermit, eventFits, masterAllows, masterCandidates, masterRefusedToday, permitDc, startAsSlave, startMasterEvent } from '@/engine/slavery'
import { addHours, migrate, newGame, withRng } from '@/engine/state'
import { sanitizeEffects } from '@/engine/storyMods'
import type { GameState, GameTime, NpcRecord, Report } from '@/engine/types'
import { workers, workTarget } from '@/engine/work'
import { contractOf } from '@/engine/tattoos'

const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema)

function game(seed = 3, location = 'rhineburg'): GameState {
  const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed, birthplace: location })
  enterLocation(state)
  return state
}

function blank(state: GameState): Report {
  return {
    schema_version: '0.1', report_id: `r-${state.nextReportNo++}`, kind: 'event',
    time: { start: { ...state.time }, end: { ...state.time } }, location: { at: state.location }, party: [], outcome: { result: 'neutral' }, changes: {},
  }
}

/** 以奴隸身分開始，主人是第 i 位候選人（0 貴族、1 旅人、2 神官、3 惡人、4 好人） */
function slave(i = 0, mark = 'labor'): { state: GameState; master: NpcRecord } {
  const state = game()
  const rec = masterCandidates('rhineburg', 3)[i]!
  startAsSlave(state, { master: { type: 'candidate', rec }, mark })
  return { state, master: rec }
}

function act(state: GameState, input: Parameters<typeof prepareAction>[1], natural: number) {
  prepareAction(state, input)
  state.pendingAction!.natural = natural
  const r = resolveAction(state, null)
  expect(validate(r), JSON.stringify(validate.errors)).toBe(true)
  return r
}

describe('special quests can enslave the protagonist', () => {
  it('keeps a fixed or random master in the story data', () => {
    expect(sanitizeEffects([{ type: 'enslave_player', master: 'npc_selene', contract: 'combat' }])).toEqual([{ type: 'enslave_player', master: 'npc_selene', contract: 'combat' }])
    expect(sanitizeEffects([{ type: 'enslave_player', random: { tag: 'noble' }, contract: 'nope' }])).toEqual([{ type: 'enslave_player', random: { tag: 'noble' }, contract: 'labor' }])
    expect(sanitizeEffects([{ type: 'enslave_player', random: { tag: 'dragon' } }])).toEqual([{ type: 'enslave_player', random: {}, contract: 'labor' }])
  })

  it('makes a random master of the chosen kind, then asks for the marking', () => {
    const state = game()
    const report = blank(state)
    applyEffects(state, report, [{ type: 'enslave_player', random: { tag: 'merchant' }, contract: 'labor' }])
    const master = leaderOf(state)!
    expect(isBound(state)).toBe(true)
    expect(state.npcs![master.id]!.tags).toContain('merchant')
    expect(master.level).toBeGreaterThan(pcOf(state).level)
    expect(state.pendingMark).toEqual({ intended: 'labor' })
    // 已經是奴隸：換主人，印記沿用
    const before = contractOf(pcOf(state))!.kind
    applyEffects(state, blank(state), [{ type: 'enslave_player', master: 'npc_selene', contract: 'arcane' }])
    expect(contractOf(pcOf(state))).toMatchObject({ master: 'npc_selene', kind: before })
  })
})

describe('sending your own slaves to work', () => {
  it('lets the slave make the check and hands you the pay', () => {
    const state = game()
    const rec = withRng(state, (rng) => generateNpc(state, rng, { level: 2, kind: 'commoner', location: state.location }))
    registerNpc(state, rec)
    joinParty(state, rec, 'slave', undefined, { contract: 'labor' })
    expect(workers(state).map((m) => m.id)).toEqual([rec.id])
    standOn(state, 'tavern')
    const money = state.money_cc
    const r = act(state, { kind: 'work', target: workTarget(4, rec.id), text: '' }, 15)
    expect(r.outcome.summary).toContain(`派${rec.name}去做了 4 小時`)
    expect(state.money_cc).toBeGreaterThan(money)
    expect(() => prepareAction(state, { kind: 'work', target: workTarget(4, 'nobody'), text: '' })).toThrow('隊伍裡沒有這位夥伴')
  })
})

describe("the master's house", () => {
  it("is the fixed manor of the master's city, and leaves the lots for sale", () => {
    const { state, master } = slave()
    const lotsBefore = lotsOf('rhineburg').length
    const home = currentMasterHome(state)!
    expect(home).toMatchObject({ master: master.id, location: 'rhineburg' })
    expect(home.name).toBe(`${master.name}的家`)
    // 貴族主人：豪宅
    expect(home.district).toBe('manor')
    // 不佔空地、不存進 homes，只記主人、城市與家裡的人
    expect(lotsOf('rhineburg').every((l) => !homeOnLot(state, l.id))).toBe(true)
    expect(lotsOf('rhineburg')).toHaveLength(lotsBefore)
    expect(state.homes ?? {}).toEqual({})
    expect(state.masterHome).toMatchObject({ master: master.id, location: 'rhineburg' })
    const manor = manorOf('rhineburg')!
    expect(home.lot).toMatchObject({ area: manor.area, x: manor.x, y: manor.y })
    const area = getArea(state, home.lot.area)
    expect(area.cells[home.lot.y * area.width + home.lot.x]).toMatchObject({ kind: 'link', home: home.id })
    // 同樣規格的主人的家都長一樣、而且存檔沒有地圖：讀檔之後一樣進得去
    const loaded = migrate(JSON.parse(JSON.stringify(state)))
    expect(Object.keys(currentMasterHome(loaded)!.areas)).toEqual(Object.keys(home.areas))
  })

  it('is a closed house nobody can enter when the protagonist has no master here', () => {
    const state = game()
    const manor = manorOf('rhineburg')!
    const area = getArea(state, manor.area)
    expect(area.cells[manor.y * area.width + manor.x]!.kind).toBe('manor')
    // 每座聚落都有一棟
    for (const l of geography.locations.filter((x) => x.type !== 'dungeon')) expect(manorOf(l.id), l.id).toBeTruthy()
  })

  it('moves an old save\'s master home off its lot and keeps the household', () => {
    const { state, master } = slave()
    const home = currentMasterHome(state)!
    const people = [...state.masterHome!.household]
    // 做一個舊格式（存檔格式 3）的存檔：主人的家疊在空地上、存在 homes
    const old = JSON.parse(JSON.stringify(state)) as GameState
    const lot = lotsOf('rhineburg')[0]!
    old.homes = { [`m-${master.id}`]: { ...JSON.parse(JSON.stringify(home)), lot: { area: lot.area, x: lot.x, y: lot.y, street: lot.street } } }
    delete old.masterHome
    old.schema = 3
    const loaded = migrate(old)
    expect(loaded.homes).toEqual({})
    expect(loaded.masterHome).toEqual({ master: master.id, location: 'rhineburg', household: people, district: home.district })
    expect(householdOf(loaded).map((r) => r.id)).toEqual(people)
    expect(lotsOf('rhineburg').some((l) => l.id === lot.id && !homeOnLot(loaded, l.id))).toBe(true)
  })

  it("keeps an old save's house layout, so whoever stood inside is still inside (schema 3 → 4)", () => {
    // 舊版：主人沒有身分標籤時，規格看空地的地段（首都、城市的第一塊空地常在貴族區 → 三層的豪宅）
    const { state, master } = slave()
    const home = currentMasterHome(state)!
    expect(home.district).toBe('manor')
    const top = home.floors.map((k) => home.areas[k]!).find((a) => a.homeFloor === 'upper' && a.key.endsWith('/F3'))!
    expect(top).toBeTruthy()
    const old = JSON.parse(JSON.stringify(state)) as GameState
    delete old.npcs![master.id]!.tags
    old.homes = { [`m-${master.id}`]: JSON.parse(JSON.stringify(home)) }
    delete old.masterHome
    old.schema = 3
    // 站在三樓
    old.position = { area: top.key, x: 2, y: 2 }
    const loaded = migrate(JSON.parse(JSON.stringify(old)))
    expect(loaded.masterHome!.district).toBe('manor')
    syncMasterHome(loaded)
    expect(loaded.position).toEqual({ area: top.key, x: 2, y: 2 })
    expect(() => getArea(loaded, top.key)).not.toThrow()
    // 一樓的出口（豪宅比較寬）
    const ground = home.areas[home.floors.find((k) => home.areas[k]!.homeFloor === 'ground')!]!
    const exit = ground.cells.findIndex((c) => c.dir === 'out')
    old.position = { area: ground.key, x: exit % ground.width, y: Math.floor(exit / ground.width) }
    const loaded2 = migrate(JSON.parse(JSON.stringify(old)))
    syncMasterHome(loaded2)
    expect(loaded2.position).toEqual(old.position)
    expect(currentArea(loaded2).cells[exit]!.dir).toBe('out')
  })

  it('repairs the player position without moving an existing household member', () => {
    const { state } = slave()
    const home = currentMasterHome(state)!
    const ground = home.areas[home.floors.find((k) => home.areas[k]!.homeFloor === 'ground')!]!
    const person = withRng(state, (rng) => generateNpc(state, rng, { level: 2, kind: 'commoner', location: state.location }))
    registerNpc(state, person)
    state.masterHome!.household = [person.id]
    person.at = { area: ground.key, x: ground.width + 5, y: 1, until: 1e9 }
    const before = { ...person.at }
    state.position = { area: ground.key, x: ground.width + 3, y: ground.height + 3 }
    syncMasterHome(state)
    const p = state.position!
    expect(ground.cells[p.y * ground.width + p.x]!.dir).toBe('out')
    expect(person.at).toEqual(before)
  })

  it('gives bought houses ids that never collide', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 1, birthplace: 'rhineburg' })
    enterLocation(state)
    state.money_cc = 1e7
    const lots = lotsOf('rhineburg')
    buyHome(state, lots[0]!.id)
    buyHome(state, lots[1]!.id)
    const [a, b] = Object.keys(state.homes!)
    delete state.homes![a!]
    buyHome(state, lots[2]!.id)
    expect(Object.keys(state.homes!)).toEqual([b, 'h3-rhineburg'])
  })

  it('allows days away by mark, affinity and tags', () => {
    const { state, master } = slave(1)
    // 勞役：(18 − 12) × 0.5 = 3 天；旅人 +2
    expect(allowedDays(state)).toBe(5)
    state.relationships![master.id]!.affinity = 60
    expect(allowedDays(state)).toBe(8)
    const good = slave(4)
    good.state.relationships![good.master.id]!.affinity = 80
    // (3 + 4 + 3) × 2 = 20 天
    expect(allowedDays(good.state)).toBe(20)
    const bad = slave(3, 'arcane')
    bad.state.relationships![bad.master.id]!.affinity = -40
    expect(allowedDays(bad.state)).toBe(slaveryRules.master_home.days.min)
  })

  it('needs the master to say yes before leaving the house', () => {
    const { state } = slave()
    const report = blank(state)
    sendToMasterHome(state, report)
    expect(atMasterHome(state)).toBe(true)
    const p = position(state)
    const inside = [[0, -1], [1, 0], [-1, 0], [0, 1]].find(([dx, dy]) => {
      const c = currentArea(state).cells[(p.y + dy!) * currentArea(state).width + p.x + dx!]
      return c && c.kind !== 'wall' && c.kind !== 'link'
    })!
    move(state, inside[0]!, inside[1]!)
    move(state, -inside[0]!, -inside[1]!)
    expect(() => crossLink(state)).toThrow('出門')
    expect(mayLeaveHouse(state)).toBe(false)
    applyLeave(state, blank(state), 'success')
    crossLink(state)
    expect(currentArea(state).kind).toBe('settlement')
    // 走出大門：離家期限從現在算
    expect(homeDeadline(state)!.hoursLeft).toBeCloseTo(allowedDays(state) * 24)
  })

  it('brings you home when you stay away too long', () => {
    const { state } = slave()
    const d = homeDeadline(state)!
    state.time = addHours(d.due, 48)
    expect(overdueChance(state)).toBeGreaterThan(0)
    startMasterEvent(state, slaveryRules.master_events.events.find((e) => e.id === 'call_home')!)
    const r = answerMasterEvent(state, 0)
    expect(validate(r), JSON.stringify(validate.errors)).toBe(true)
    expect(atMasterHome(state)).toBe(true)
    expect(overdueChance(state)).toBe(0)
  })

  it('takes a fugitive straight back home and watches them closer', () => {
    const { state } = slave()
    const before = permitDc(state)
    const leave = leaveDc(state)
    playerEscapes(state)
    expect(isBound(state)).toBe(false)
    const report = blank(state)
    const line = recapturePlayer(state, report, slaveryRules.master_home.strict.found)
    expect(line).toContain('被帶回')
    expect(isBound(state)).toBe(true)
    expect(atMasterHome(state)).toBe(true)
    expect(strictPoints(state)).toBe(2)
    expect(permitDc(state)).toBe(before + 2)
    expect(leaveDc(state)).toBe(leave + 2)
    // 每 3 天減 1 點
    state.time = addHours(state.time, 24 * 3)
    expect(strictPoints(state)).toBe(1)
  })

  it('is gone once the protagonist is free', () => {
    const { state } = slave()
    applyEffects(state, blank(state), [{ type: 'free', npc: 'pc' }])
    expect(isEnslaved(state)).toBe(false)
    expect(Object.values(state.homes ?? {}).some((h) => h.master)).toBe(false)
  })
})

describe("the people in the master's house", () => {
  /** 主人自訂、在指定的城市；回傳家與家裡的人 */
  function household(seed: number, location: string) {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed, birthplace: location })
    enterLocation(state)
    startAsSlave(state, { master: { type: 'custom', spec: { name: '維克多', level: 5 } }, mark: 'labor' })
    const home = currentMasterHome(state)!
    return { state, home, people: householdOf(state, home) }
  }
  it('does not create household members, infer relatives, or repeatedly generate people', () => {
    const { state, home } = household(5, 'rhineburg')
    const before = JSON.stringify(state.npcs)
    const rng = state.rngState
    for (let i = 0; i < 3; i++) {
      expect(householdOf(state, syncMasterHome(state))).toEqual([])
      expect(currentMasterHome(state)!.id).toBe(home.id)
    }
    expect(JSON.stringify(state.npcs)).toBe(before)
    expect(state.rngState).toBe(rng)
    expect(state.masterHome!.household).toEqual([])
  })

  it('lives in its own city even when every lot there is sold', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 1, birthplace: 'mosswhisper' })
    enterLocation(state)
    // 村裡唯一的空地已經被主角買下：主人的家是民宅，不受影響
    state.money_cc = 100000
    for (const lot of lotsOf('mosswhisper')) buyHome(state, lot.id)
    startAsSlave(state, { master: { type: 'custom', spec: { name: '維克多', level: 5 } }, mark: 'labor' })
    const home = currentMasterHome(state)!
    expect(home.location).toBe('mosswhisper')
  })

  it('preserves existing household records and positions across switching masters and reload', () => {
    const { state, home } = household(5, 'rhineburg')
    const firstMaster = contractOf(pcOf(state))!.master
    const person = withRng(state, (rng) => generateNpc(state, rng, { level: 2, kind: 'commoner', location: state.location }))
    registerNpc(state, person)
    person.at = { area: home.floors[0]!, x: 2, y: 2, until: 1e9 }
    person.occupation = '原有職業'
    state.masterHome!.household = [person.id]
    const record = JSON.parse(JSON.stringify(person))
    const next = withRng(state, (rng) => generateNpc(state, rng, { level: 6, kind: 'adventurer', location: state.location }))
    registerNpc(state, next)
    const prior = state.npcs![firstMaster]!
    changeMaster(state, next, blank(state))
    expect(state.npcs![person.id]).toEqual(record)
    expect(householdOf(state)).toEqual([])
    const loaded = migrate(JSON.parse(JSON.stringify(state)))
    changeMaster(loaded, loaded.npcs![firstMaster] ?? prior, blank(loaded))
    expect(loaded.masterHome!.household).toEqual([person.id])
    expect(loaded.npcs![person.id]).toEqual(record)
  })

  it('keeps explicit legacy household membership and does not move anyone during lookup', () => {
    const { state, home } = household(5, 'rhineburg')
    const person = withRng(state, (rng) => generateNpc(state, rng, { level: 2, kind: 'commoner', location: state.location }))
    registerNpc(state, person)
    person.at = { area: 'some-other-area', x: 3, y: 4, until: 100 }
    state.masterHome!.household = [person.id]
    const before = JSON.parse(JSON.stringify(person))
    expect(householdOf(state, currentMasterHome(state)).map(r => r.id)).toEqual([person.id])
    syncMasterHome(state)
    expect(state.npcs![person.id]).toEqual(before)
    expect(home.id).toBe(currentMasterHome(state)!.id)
  })

})

describe('master events by affinity and tags', () => {
  const def = (id: string) => slaveryRules.master_events.events.find((e) => e.id === id)!

  it('picks events that fit the master', () => {
    const { state, master } = slave(4)
    const rec = state.npcs![master.id]!
    expect(eventFits(state, rec, def('good_heal'))).toBe(true)
    expect(eventFits(state, rec, def('villain_debt'))).toBe(false)
    expect(eventFits(state, rec, def('confide'))).toBe(false)
    state.relationships![master.id]!.affinity = 70
    expect(eventFits(state, rec, def('confide'))).toBe(true)
    expect(eventFits(state, rec, def('cold_shoulder'))).toBe(false)
    // 在家裡才有的事件
    expect(eventFits(state, rec, def('home_chores'))).toBe(false)
    sendToMasterHome(state, blank(state))
    expect(eventFits(state, rec, def('home_chores'))).toBe(true)
  })

  it('every event option resolves into a valid report', () => {
    for (const e of slaveryRules.master_events.events) {
      for (let i = 0; i < e.options.length; i++) {
        const { state } = slave(4)
        state.money_cc = 500
        startMasterEvent(state, e)
        const r = answerMasterEvent(state, i)
        expect(validate(r), `${e.id}#${i} ${JSON.stringify(validate.errors)}`).toBe(true)
      }
    }
  })
})

describe('the good-person tag', () => {
  it('never comes with the villain tag', () => {
    const loc = { id: 'rhineburg', type: 'city' } as never
    const rng = new Rng(7)
    for (let i = 0; i < 400; i++) {
      const tags = pickTags(rng, 'adventurer', loc)
      expect(tags.includes('good') && tags.includes('villain')).toBe(false)
    }
  })

  it('is easier to get along with and does not turn on you in the wild', () => {
    const state = game()
    const rec = withRng(state, (rng) => generateNpc(state, rng, { level: 2, kind: 'adventurer', tags: ['good'], location: state.location }))
    expect(tagDcMod(rec, 'chat')).toBe(npcTags.tags.good!.dc_mods!.chat)
    expect(tagDcMod(rec, 'hire')).toBeLessThan(0)
    registerNpc(state, rec)
    state.relationships = { ...state.relationships, [rec.id]: { ...(state.relationships?.[rec.id] ?? {}), affinity: -80 } as never }
    expect(isHostile(state, rec, 'wild')).toBe(false)
    expect(isHostile(state, { ...rec, tags: [] }, 'wild')).toBe(true)
  })

  it('makes a master more willing to set you free', () => {
    const good = slave(4)
    const noble = slave(0)
    expect(negotiateDc(good.state)).toBe(negotiateDc(noble.state) - 3)
  })
})

describe('called home while travelling', () => {
  it('ends the journey so the slave can set out again later', () => {
    const { state } = slave()
    const dest = 'soriel'
    // 主人同意出城（請求主人同意出城的結果）
    const pass = () => { state.masterPass = { [state.location]: state.time.day } }
    pass()
    startJourney(state, dest)
    expect(state.road).toBeTruthy()
    const d = homeDeadline(state)!
    state.time = addHours(d.due, 48)
    startMasterEvent(state, slaveryRules.master_events.events.find((e) => e.id === 'call_home')!)
    answerMasterEvent(state, 0)
    expect(state.road).toBeUndefined()
    expect(state.roadEvent).toBeUndefined()
    expect(atMasterHome(state)).toBe(true)
    expect(currentArea(state).kind).not.toBe('road')
    // 之後可以再出發（不會再說「已經在旅途中了」）
    pass()
    expect(() => startJourney(state, dest)).not.toThrow()
  })

  it('repairs a save stuck on the road from before the fix, and leaves real journeys alone', () => {
    const { state } = slave()
    state.masterPass = { [state.location]: state.time.day }
    startJourney(state, 'soriel')
    // 正在旅途上：不動
    expect(repairStrandedRoad(state)).toBeNull()
    expect(state.road).toBeTruthy()
    // 舊的壞檔：人已經在主人的家，旅途還留著
    const home = currentMasterHome(state)!
    state.position = { area: Object.keys(home.areas)[0]!, x: 1, y: 1 }
    const note = repairStrandedRoad(state)
    expect(note).toContain('已經清掉')
    expect(state.road).toBeUndefined()
    expect(state.areas?.road).toBeUndefined()
    expect(repairStrandedRoad(state)).toBeNull()
    state.masterPass = { [state.location]: state.time.day }
    expect(() => startJourney(state, 'soriel')).not.toThrow()
  })
})

describe('許可的期限（出門、出城共用，回家回城不重新算）', () => {
  const hoursOf = (t: GameTime) => t.day * 24 + (t.hour ?? 0) + (t.minute ?? 0) / 60
  /** 在主人的家裡，站在大門旁 */
  function atHome() {
    const s = slave()
    sendToMasterHome(s.state, blank(s.state))
    return s
  }
  function walkOut(state: GameState) {
    const p = position(state)
    const inside = [[0, -1], [1, 0], [-1, 0], [0, 1]].find(([dx, dy]) => {
      const c = currentArea(state).cells[(p.y + dy!) * currentArea(state).width + p.x + dx!]
      return c && c.kind !== 'wall' && c.kind !== 'link'
    })!
    move(state, inside[0]!, inside[1]!)
    move(state, -inside[0]!, -inside[1]!)
    crossLink(state)
  }

  it('出門的許可：期限內自由出入，回家不會重新算；被帶回家許可作廢', () => {
    const { state } = atHome()
    const days = allowedDays(state)
    applyLeave(state, blank(state), 'success')
    const due = homeDeadline(state)!.due
    expect(hoursOf(due) - hoursOf(state.time)).toBe(days * 24)
    walkOut(state)
    expect(atMasterHome(state)).toBe(false)
    state.time = addHours(state.time, 10)
    // 走回家裡再出門：不用再問、期限不變
    const link = currentArea(state).cells.findIndex((c) => c.kind === 'link' && atMasterHome(state, getArea(state, c.link!.area)))
    expect(link).toBeGreaterThanOrEqual(0)
    state.position = { area: currentArea(state).key, x: link % currentArea(state).width, y: Math.floor(link / currentArea(state).width) }
    crossLink(state)
    expect(atMasterHome(state)).toBe(true)
    expect(mayLeaveHouse(state)).toBe(true)
    expect(homeDeadline(state)!.due).toEqual(due)
    // 部分成功只有一半
    const other = atHome().state
    applyLeave(other, blank(other), 'partial')
    expect(homeDeadline(other)!.hoursLeft).toBe(allowedDays(other) * 12)
    // 被帶回家：許可作廢，要重新請求
    sendToMasterHome(state, blank(state))
    expect(contractOf(pcOf(state))!.permit).toBeUndefined()
    expect(mayLeaveHouse(state)).toBe(false)
  })

  it('出城的許可：期限內哪座城都能出入，順帶延長出門的期限', () => {
    const { state } = atHome()
    const days = allowedDays(state)
    applyLeave(state, blank(state), 'partial')
    walkOut(state)
    expect(currentArea(state).kind).toBe('settlement')
    expect(masterAllows(state)).toBe(false)
    state.time = addHours(state.time, 6)
    applyPermit(state, blank(state), 'success')
    expect(masterAllows(state)).toBe(true)
    // 出門的期限一起延長：從現在算滿天數
    expect(homeDeadline(state)!.hoursLeft).toBe(days * 24)
    // 隔天、換一座城還是有效
    state.time = addHours(state.time, 30)
    expect(days * 24).toBeGreaterThan(30)
    state.location = 'soriel'
    enterLocation(state)
    expect(masterAllows(state)).toBe(true)
    // 過了期限要重新請求
    state.time = addHours(state.time, days * 24)
    expect(masterAllows(state)).toBe(false)
  })

  it('剩不到 1/4 可以申請延長（檢定照出城）；被拒當天不能再問；逾期在外面也可以', () => {
    const { state } = atHome()
    applyLeave(state, blank(state), 'success')
    walkOut(state)
    const w = permitWindow(state)!
    expect(mayExtend(state)).toBe(false)
    expect(() => prepareAction(state, { kind: 'master_extend', text: '' })).toThrow('1/4')
    state.time = addHours(w.due, -w.hours / 4)
    expect(mayExtend(state)).toBe(true)
    const r = act(state, { kind: 'master_extend', text: '' }, 20)
    expect(['critical', 'success']).toContain(r.check?.degree)
    // 從原本的期限再加滿天數
    expect(hoursOf(permitWindow(state)!.due)).toBe(hoursOf(w.due) + allowedDays(state) * 24)
    expect(mayExtend(state)).toBe(false)
    // 拖到逾期：在外面還是可以申請；失敗當天不能再問
    state.time = addHours(permitWindow(state)!.due, 24)
    expect(overdueChance(state)).toBeGreaterThan(0)
    expect(mayExtend(state)).toBe(true)
    act(state, { kind: 'master_extend', text: '' }, 1)
    expect(mayExtend(state)).toBe(false)
    expect(overdueChance(state)).toBeGreaterThan(0)
    state.time = addHours(state.time, 24)
    expect(mayExtend(state)).toBe(true)
    // 逾期時延長：從現在算
    act(state, { kind: 'master_extend', text: '' }, 20)
    expect(overdueChance(state)).toBe(0)
    expect(permitWindow(state)!.hoursLeft).toBeGreaterThan(0)
  })

  it('在家裡期限過了要重新請求出門，不能申請延長；舊存檔的期限照上次在家的時間算', () => {
    const { state } = atHome()
    applyLeave(state, blank(state), 'success')
    state.time = addHours(homeDeadline(state)!.due, 1)
    expect(mayLeaveHouse(state)).toBe(false)
    expect(mayExtend(state)).toBe(false)
    // 舊存檔：沒有許可、人在外面，期限從 homeAt 算
    const old = slave().state
    const c = contractOf(pcOf(old))!
    delete c.permit
    c.homeAt = { ...old.time }
    expect(atMasterHome(old)).toBe(false)
    expect(homeDeadline(old)!.hoursLeft).toBe(allowedDays(old) * 24)
  })

  it('延長與出城共用一個「今天不准」：任一個被拒，當天另一個也不能問', () => {
    const { state } = atHome()
    applyLeave(state, blank(state), 'success')
    walkOut(state)
    state.time = addHours(permitWindow(state)!.due, 5)
    expect(mayExtend(state)).toBe(true)
    act(state, { kind: 'master_extend', text: '' }, 1)
    expect(masterRefusedToday(state)).toBe(true)
    expect(() => prepareAction(state, { kind: 'master_permit', text: '' })).toThrow('拒絕')
    // 反過來：出城被拒，當天不能申請延長
    const other = atHome().state
    applyLeave(other, blank(other), 'success')
    walkOut(other)
    other.time = addHours(permitWindow(other)!.due, 5)
    act(other, { kind: 'master_permit', text: '' }, 1)
    expect(mayExtend(other)).toBe(false)
    expect(() => prepareAction(other, { kind: 'master_extend', text: '' })).toThrow('拒絕')
    // 隔天都可以再問
    other.time = addHours(other.time, 24)
    expect(mayExtend(other)).toBe(true)
    expect(masterRefusedToday(other)).toBe(false)
  })

  it('出城的結果照實際的期限寫；換主人時前一位主人的拒絕一起清掉', () => {
    const { state } = atHome()
    const days = allowedDays(state)
    applyLeave(state, blank(state), 'success')
    walkOut(state)
    const msg = applyPermit(state, blank(state), 'partial')
    expect(msg).toContain(`還有 ${days} 天`)
    expect(msg).not.toContain(`只給你 ${days / 2} 天`)
    // 長度留著比較長的那張（剩不到 1/4 的門檻照那一張算）
    expect(permitWindow(state)!.hours).toBe(days * 24)
    // 換主人
    const s2 = slave().state
    applyPermit(s2, blank(s2), 'fail')
    s2.masterHouseRefuse = s2.time.day
    expect(masterRefusedToday(s2)).toBe(true)
    changeMaster(s2, masterCandidates('rhineburg', 3)[1]!, blank(s2), '轉讓')
    expect(masterRefusedToday(s2)).toBe(false)
    expect(s2.masterHouseRefuse).toBeUndefined()
  })
})

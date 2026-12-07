import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_FILTERS, setContentFilters } from '@/engine/content'
import {
  addChild,
  CARRYING_BABY_CONDITION,
  carriedChildren,
  carryChild,
  childrenAtHome,
  isCarryingChild,
  moveChild,
  renameChild,
} from '@/engine/children'
import { startCombat } from '@/engine/combat'
import { isLover, isSpouse } from '@/engine/campEvents'
import { enterLocation } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import {
  canMarry,
  MARRIAGE_AFFINITY_THRESHOLD,
  marryCompanion,
  spousesOf,
  TEMPLE_WEDDING_FEE_CC,
} from '@/engine/marriage'
import { generateNpc, registerNpc } from '@/engine/npcs'
import { joinParty, leaveParty, pcOf } from '@/engine/party'
import { confirmBabyNaming, deliverBirth } from '@/engine/pregnancy'
import { restEventBlock } from '@/engine/rest'
import { ensureRelationship, setAffinity } from '@/engine/social'
import { newGame, withRng } from '@/engine/state'

beforeEach(() => setContentFilters({ ...DEFAULT_FILTERS, pregnancy: true }))
afterEach(() => setContentFilters({ ...DEFAULT_FILTERS }))

function setupWithCompanion(seed = 11) {
  const state = newGame({ name: '莉雅', race: 'human', classId: 'fighter', gender: '女', seed, birthplace: 'soriel' })
  state.money_cc = 50000
  const rec = registerNpc(state, withRng(state, (rng) => generateNpc(state, rng, { level: 2, location: state.location, gender: 'male', race: 'human' })))
  const mate = joinParty(state, rec, 'hired')
  return { state, pc: pcOf(state), mate, rec }
}

describe('結婚系統 (marriage.ts)', () => {
  it('未成為戀人或親密度不足 85 不能結婚；成為戀人且達標後可舉辦神殿婚禮並獲新婚祝福', () => {
    const { state, pc, mate } = setupWithCompanion(12)
    expect(canMarry(state, mate.id).ok).toBe(false)

    const rel = ensureRelationship(state, { id: mate.id, name: mate.name })
    rel.romance = 'lover'
    setAffinity(state, mate.id, MARRIAGE_AFFINITY_THRESHOLD - 1)
    expect(canMarry(state, mate.id).ok).toBe(false)

    setAffinity(state, mate.id, MARRIAGE_AFFINITY_THRESHOLD)
    expect(canMarry(state, mate.id).ok).toBe(true)

    const beforeMoney = state.money_cc
    const { record } = marryCompanion(state, mate.id, { venue: 'temple', vow: '願星辰見證我們此生同行。' })

    expect(state.money_cc).toBe(beforeMoney - TEMPLE_WEDDING_FEE_CC)
    expect(record.venue).toBe('temple')
    expect(record.vow).toBe('願星辰見證我們此生同行。')
    expect(isSpouse(state, mate.id)).toBe(true)
    expect(isLover(state, mate.id)).toBe(true)
    expect(mate.bond).toBe('voluntary')
    expect(pc.status).toContain('newlywed_blessing')
    expect(mate.status).toContain('newlywed_blessing')
    expect(spousesOf(state).map((x) => x.id)).toContain(mate.id)
    expect(state.campLog?.some((e) => e.title.includes('新婚之夜'))).toBe(true)
    // 不可重複結婚
    expect(canMarry(state, mate.id).ok).toBe(false)
  })

  it('自宅家宴婚禮免費不扣錢', () => {
    const { state, mate } = setupWithCompanion(13)
    const rel = ensureRelationship(state, { id: mate.id, name: mate.name })
    rel.romance = 'lover'
    setAffinity(state, mate.id, 90)

    const before = state.money_cc
    marryCompanion(state, mate.id, { venue: 'home' })
    expect(state.money_cc).toBe(before)
    expect(isSpouse(state, mate.id)).toBe(true)
  })
})

describe('生產報性別再取名 + 隨行抱娃與非戰限制', () => {
  it('兩階段生產：deliverBirth 先決定性別進入待命名，confirmBabyNaming 套用玩家取名與隨行狀態', () => {
    const { state, pc, mate } = setupWithCompanion(21)
    state.pregnancies = {
      pc: {
        day: state.time.day - 280,
        due: state.time.day,
        father: { id: mate.id, name: mate.name, race: mate.race },
        known: true,
      },
    }
    state.pendingBirth = { mother: 'pc' }

    const deliverReport = deliverBirth(state, 'self')
    expect(deliverReport.outcome.summary).toMatch(/男孩|女孩/)
    expect(state.pendingBirth).toBeUndefined()
    const pending = state.pendingChildNaming!
    expect(pending).toBeDefined()
    expect(['male', 'female']).toContain(pending.gender)
    // 未完成取名前，休息會被攔截
    expect(restEventBlock(state)).toContain('取名')

    const report = confirmBabyNaming(state, '小星辰', `carry:${mate.id}`)
    expect(state.pendingChildNaming).toBeUndefined()
    expect(report.outcome.summary).toContain('小星辰')
    expect(report.outcome.summary).toContain(pending.gender === 'male' ? '男孩' : '女孩')

    const kid = state.children?.find((c) => c.id === pending.childId)!
    expect(kid.name).toBe('小星辰')
    expect(kid.where).toEqual({ kind: 'carried', carrierId: mate.id })
    expect(isCarryingChild(state, mate.id)).toBe(true)
    expect(mate.status).toContain(CARRYING_BABY_CONDITION)
    expect(isCarryingChild(state, pc.id)).toBe(false)
  })

  it('懷抱嬰兒的隊員無法參與戰鬥；跨城可免費安置到新城市的家並解除減益；離隊會安全交接給主角', () => {
    const { state, pc, mate } = setupWithCompanion(31)
    state.money_cc = 200000
    state.location = 'rhineburg'
    enterLocation(state)
    buyHome(state, lotsOf('rhineburg')[0]!.id)
    const home = Object.values(state.homes!)[0]!

    state.location = 'soriel'
    enterLocation(state)
    const kid = addChild(state, {
      name: '小麥',
      gender: 'female',
      race: 'human',
      born: state.time.day,
      mother: { id: 'pc', name: pc.name },
      where: { kind: 'temple', location: 'soriel', since: state.time.day, paidUntil: state.time.day },
    })

    // 讓隊友從神殿抱起寶寶隨行
    carryChild(state, kid.id, mate.id)
    expect(carriedChildren(state).map((c) => c.id)).toEqual([kid.id])
    expect(mate.status).toContain(CARRYING_BABY_CONDITION)

    // 開戰：有主角可戰鬥，因此抱娃的隊友必須被排除在參戰陣容外
    const combat = startCombat(state, [['goblin', 1]])
    const partyCombatants = combat.combatants.filter((c) => c.side === 'party')
    expect(partyCombatants.map((c) => c.id)).toContain(pc.id)
    expect(partyCombatants.map((c) => c.id)).not.toContain(mate.id)
    expect(combat.timeline.some((entry) => entry.action.includes('無法參與本次戰鬥'))).toBe(true)
    delete state.combat

    // 改名測試
    renameChild(state, kid.id, '小太陽')
    expect(kid.name).toBe('小太陽')

    // 若抱娃隊友離隊：寶寶安全交接給主角，離隊者清除減益
    leaveParty(state, mate.id)
    expect(kid.where).toEqual({ kind: 'carried', carrierId: pc.id })
    expect(pc.status).toContain(CARRYING_BABY_CONDITION)

    // 帶著寶寶前往另一座城市，免費安置進該城的房子並解除懷抱減益
    state.location = 'rhineburg'
    enterLocation(state)
    const moneyBeforeSettle = state.money_cc
    moveChild(state, kid.id, { kind: 'home', home: home.id })
    expect(state.money_cc).toBe(moneyBeforeSettle)
    expect(childrenAtHome(state, home.id).map((c) => c.id)).toEqual([kid.id])
    expect(isCarryingChild(state, pc.id)).toBe(false)
    expect(pc.status).not.toContain(CARRYING_BABY_CONDITION)
  })
})

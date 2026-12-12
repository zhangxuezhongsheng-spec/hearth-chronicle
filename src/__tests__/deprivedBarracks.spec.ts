import { describe, expect, it } from 'vitest'
import { specialMaps } from '@/engine/data'
import { enterLocation } from '@/engine/grid'
import { specialArea, endpointsIn, connectionOpen } from '@/engine/specialMaps'
import { isBarracksBed, longRest, longRestBlocked } from '@/engine/rest'
import { newGame } from '@/engine/state'
import { setFlag } from '@/engine/storyFlags'

describe('灰石堡奴隸營房', () => {
  it('連通校場，床邊免費休息到次日早晨且遵守限制', () => {
    const s = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 9 })
    enterLocation(s)
    const area = specialArea(s, 'sm_deprived_barracks')
    const connection = specialMaps.sm_deprived_keep!.connections!.find(c => c.to.area === area.key)!
    expect(connectionOpen(s, connection)).toBe(false)
    setFlag(s, 'deprived_tutorial_camp_started')
    expect(connectionOpen(s, connection)).toBe(true)
    expect(endpointsIn(area.key).some(e => e.link.area === 'sm/sm_deprived_keep')).toBe(true)
    s.position = { area: area.key, x: 2, y: 1 }
    expect(isBarracksBed(s)).toBe(true)
    delete s.lastLongRest
    s.time = { day: 1, hour: 21, minute: 30 }
    s.money_cc = 0
    s.party[0]!.hp = 1
    expect(longRestBlocked(s, 'barracks')).toBeNull()
    expect(() => longRest(s, 'barracks')).toThrow('骰子教學')
    setFlag(s, 'deprived_tutorial_dice_done')
    const report = longRest(s, 'barracks')
    expect(report.time.end).toEqual({ day: 2, hour: 8, minute: 0 })
    expect(s.money_cc).toBe(0)
    expect(s.party[0]!.hp).toBe(s.party[0]!.maxHp)
    expect(longRestBlocked(s, 'barracks')).toContain('才能再長休')
    delete s.lastLongRest
    s.position = { area: area.key, x: 6, y: 4 }
    expect(isBarracksBed(s)).toBe(false)
    expect(longRestBlocked(s, 'barracks')).toContain('床邊')
    s.position = { area: area.key, x: 1, y: 1 }
    expect(longRestBlocked(s, 'inn')).toContain('旅店')
    setFlag(s, 'deprived_tutorial_sleep_done')
    expect(longRestBlocked(s, 'barracks')).toContain('床邊')
    expect(connectionOpen(s, connection)).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { classifyScheduleArchetype, resolveNpcSchedule, type ScheduleVenue } from '@/engine/npcSchedule'
import { areaOf, ensureRoster, npcCell, resolveSlaveMaster } from '@/engine/population'
import { currentArea, type Area, type Cell } from '@/engine/grid'
import { syncNpcAgents, tickNpcAgents } from '@/engine/freeMove'
import { newGame } from '@/engine/state'
import type { NpcRecord } from '@/engine/types'

function sampleVenues(
  count: number,
  maker: (i: number) => Pick<NpcRecord, 'id' | 'kind' | 'class' | 'tags' | 'occupation'>,
  hour: number,
  minute = 0,
  day = 5,
): Record<ScheduleVenue, number> {
  const counts = {} as Record<ScheduleVenue, number>
  for (let i = 0; i < count; i++) {
    const v = resolveNpcSchedule(maker(i), { day, hour, minute }).venue
    counts[v] = (counts[v] ?? 0) + 1
  }
  return counts
}

describe('24-hour Radiant NPC schedule engine', () => {
  it('follows the adventurer daily cycle across all combat classes with staggered arrival/departure and ~10% late-night tavern retention', () => {
    const classes = ['fighter', 'wizard', 'ranger', 'rogue', 'cleric', 'paladin', 'monk', 'druid', 'barbarian', 'wufu', 'xianshi']
    const makeAdv = (i: number) => ({
      id: `adv_test_${i}`,
      kind: 'adventurer' as const,
      class: classes[i % classes.length],
      tags: i % 3 === 0 ? ['good'] : i % 5 === 0 ? ['villain'] : [],
    })
    const N = 400

    // 1) 早上 9:00：約 80% 前往冒險者公會接委託，且在 8:15→8:40→9:00→9:50→10:20 錯峰進出
    const at815 = sampleVenues(N, makeAdv, 8, 15)
    const at900 = sampleVenues(N, makeAdv, 9, 0)
    const at1020 = sampleVenues(N, makeAdv, 10, 20)
    expect((at815.guild ?? 0) / N).toBeGreaterThan(0.1)
    expect((at815.guild ?? 0) / N).toBeLessThan(0.75) // 錯峰陸續到達，不會瞬間同時出現
    expect((at900.guild ?? 0) / N).toBeGreaterThan(0.72)
    expect((at900.guild ?? 0) / N).toBeLessThan(0.88)
    expect((at1020.guild ?? 0) / N).toBeLessThan(0.45) // 錯峰陸續離開

    // 2) 上午 10:50（接完委託後）：分流去郊外打野怪與去商店／酒館補給
    const at1050 = sampleVenues(N, makeAdv, 10, 50)
    expect((at1050.outskirts ?? 0) / N).toBeGreaterThan(0.42)
    expect(((at1050.shop ?? 0) + (at1050.tavern ?? 0)) / N).toBeGreaterThan(0.32)

    // 3) 中午 12:45：部分仍在郊外，部分回城在酒館吃飯或去公會交委託
    const at1245 = sampleVenues(N, makeAdv, 12, 45)
    expect((at1245.outskirts ?? 0) / N).toBeGreaterThan(0.25)
    expect((at1245.tavern ?? 0) / N).toBeGreaterThan(0.22)
    expect((at1245.guild ?? 0) / N).toBeGreaterThan(0.15)

    // 4) 下午 15:30（2–5點）：約 60% 集中在郊外，其餘在城內閒逛（娼館／酒館／商鋪／街道）
    const at1530 = sampleVenues(N, makeAdv, 15, 30)
    expect((at1530.outskirts ?? 0) / N).toBeGreaterThan(0.52)
    expect((at1530.outskirts ?? 0) / N).toBeLessThan(0.68)
    expect((at1530.brothel ?? 0)).toBeGreaterThan(10)
    expect((at1530.tavern ?? 0) + (at1530.shop ?? 0) + (at1530.street ?? 0)).toBeGreaterThan(60)

    // 5) 晚飯 18:30（6–7點）：約 80% 集中在酒館吃飯喝酒
    const at1830 = sampleVenues(N, makeAdv, 18, 30)
    expect((at1830.tavern ?? 0) / N).toBeGreaterThan(0.72)
    expect((at1830.tavern ?? 0) / N).toBeLessThan(0.88)

    // 6) 夜晚 19:30 → 21:00 → 22:30 → 23:55：人數逐漸減少，酒館最終只剩約 10%
    const t1930 = sampleVenues(N, makeAdv, 19, 30)
    const t2100 = sampleVenues(N, makeAdv, 21, 0)
    const t2230 = sampleVenues(N, makeAdv, 22, 30)
    const t2355 = sampleVenues(N, makeAdv, 23, 55)
    const awake = (c: Record<ScheduleVenue, number>) => N - (c.sleep ?? 0)
    expect(awake(t1930)).toBeGreaterThan(awake(t2100))
    expect(awake(t2100)).toBeGreaterThan(awake(t2230))
    expect(awake(t2230)).toBeGreaterThan(awake(t2355))
    expect((t2355.tavern ?? 0) / N).toBeGreaterThan(0.05)
    expect((t2355.tavern ?? 0) / N).toBeLessThan(0.16)
  })

  it('gives bards an exception to stay in taverns and city streets singing far more often', () => {
    const N = 200
    const makeBard = (i: number) => ({ id: `bard_${i}`, kind: 'adventurer' as const, class: 'bard', tags: [] })
    const makeFighter = (i: number) => ({ id: `ftr_${i}`, kind: 'adventurer' as const, class: 'fighter', tags: [] })

    const bardPm = sampleVenues(N, makeBard, 15, 30)
    const ftrPm = sampleVenues(N, makeFighter, 15, 30)
    const bardPerformRatio = ((bardPm.tavern ?? 0) + (bardPm.street ?? 0)) / N
    const ftrPerformRatio = ((ftrPm.tavern ?? 0) + (ftrPm.street ?? 0)) / N
    expect(bardPerformRatio).toBeGreaterThan(0.68)
    expect(bardPerformRatio).toBeGreaterThan(ftrPerformRatio + 0.4)
  })

  it('enforces role routines for prostitutes, merchants, nobles/royals, children, guards, clergy, and underworld', () => {
    // 娼妓：清醒時只出現在娼館與城市街道
    for (let h = 0; h < 24; h++) {
      for (let i = 0; i < 30; i++) {
        const v = resolveNpcSchedule({ id: `pros_${i}`, kind: 'commoner', tags: ['prostitute'] }, { day: 3, hour: h, minute: 15 }).venue
        expect(['brothel', 'street', 'sleep']).toContain(v)
      }
    }

    // 商人：只在商鋪、街道（傍晚偶去酒館）或歸寢，絕不去郊外與地下城
    for (let h = 0; h < 24; h++) {
      for (let i = 0; i < 30; i++) {
        const v = resolveNpcSchedule({ id: `mer_${i}`, kind: 'commoner', tags: ['merchant'] }, { day: 3, hour: h, minute: 0 }).venue
        expect(['shop', 'street', 'tavern', 'sleep']).toContain(v)
      }
    }

    // 貴族與皇族：基本只出現在城內，高頻出現在娼館，絕不出現在郊外與地下城
    let nobleBrothelEve = 0
    for (let h = 0; h < 24; h++) {
      for (let i = 0; i < 40; i++) {
        const v = resolveNpcSchedule({ id: `nob_${i}`, kind: 'commoner', tags: [i % 5 === 0 ? 'royal' : 'noble'] }, { day: 4, hour: h, minute: 0 }).venue
        expect(v).not.toBe('outskirts')
        expect(v).not.toBe('dungeon')
        if (h === 20 && v === 'brothel') nobleBrothelEve++
      }
    }
    expect(nobleBrothelEve / 40).toBeGreaterThan(0.35)

    // 孩童：晚上 20:00 後全部歸寢回家
    const childNight = sampleVenues(50, (i) => ({ id: `kid_${i}`, kind: 'commoner', tags: ['child'] }), 20, 30)
    expect(childNight.sleep).toBe(50)

    // 衛兵：凌晨 2:00 依然有夜班巡邏在街道上
    const guardLate = sampleVenues(60, (i) => ({ id: `grd_${i}`, kind: 'commoner', tags: ['mercenary'], occupation: '城門衛兵' }), 2, 0)
    expect(guardLate.street ?? 0).toBeGreaterThan(10)

    // 好人／惡人不覆寫原形隔離（仍按其冒險者／平民本職作息）
    expect(classifyScheduleArchetype({ kind: 'adventurer', class: 'fighter', tags: ['good'] })).toBe('adventurer')
    expect(classifyScheduleArchetype({ kind: 'adventurer', class: 'rogue', tags: ['villain'] })).toBe('adventurer')
  })

  it('guarantees slaves can NEVER appear independently and always bind & follow a present noble/royal master', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 21, birthplace: 'dawnlight' })
    ensureRoster(state, 'dawnlight')

    // 建立一位貴族與一位奴隸在同一城
    const noble: NpcRecord = {
      id: 'test_noble_1',
      name: '維克多子爵',
      race: 'human',
      gender: 'male',
      kind: 'commoner',
      level: 3,
      location: 'dawnlight',
      tags: ['noble'],
      haunts: [{ location: 'dawnlight', zone: 'town', weight: 1 }],
    }
    const slave: NpcRecord = {
      id: 'test_slave_1',
      name: '莉莉',
      race: 'human',
      gender: 'female',
      kind: 'commoner',
      level: 1,
      location: 'dawnlight',
      tags: ['slave'],
      haunts: [{ location: 'dawnlight', zone: 'town', weight: 1 }],
    }
    state.npcs = { ...(state.npcs ?? {}), [noble.id]: noble, [slave.id]: slave }

    // 1) 晚上 20:00（貴族在場活動時）：奴隸必定綁定到某位在場的貴族／皇族，且出現在完全相同的區域
    state.time = { day: 3, hour: 20, minute: 0 }
    const master = resolveSlaveMaster(state, slave)
    expect(master).toBeDefined()
    expect(master!.tags?.some((t) => t === 'noble' || t === 'royal')).toBe(true)
    expect(areaOf(state, slave)).toBe(areaOf(state, master!))

    // 檢查在同區域內，奴隸站位就在主人緊鄰格（距離 <= 1）
    const area = currentArea(state)
    const masterArea = areaOf(state, master!)!
    if (masterArea === area.key) {
      const mc = npcCell(state, master!, area)
      const sc = npcCell(state, slave, area)
      expect(mc).not.toBeNull()
      expect(sc).not.toBeNull()
      expect(Math.max(Math.abs(mc!.x - sc!.x), Math.abs(mc!.y - sc!.y))).toBeLessThanOrEqual(1)
    }

    // 2) 當地沒有任何在場的貴族／皇族時（例如偏遠村莊 rotmarsh 或全部貴族在凌晨 4:00 回府歇息）：奴隸絕對無法獨立出現！
    const villageState = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 22, birthplace: 'rotmarsh' })
    villageState.time = { day: 3, hour: 15, minute: 0 }
    const orphanSlave: NpcRecord = {
      id: 'test_slave_orphan',
      name: '小豆',
      race: 'human',
      gender: 'female',
      kind: 'commoner',
      level: 1,
      location: 'rotmarsh',
      tags: ['slave'],
      haunts: [{ location: 'rotmarsh', zone: 'town', weight: 1 }],
    }
    villageState.npcs = { ...(villageState.npcs ?? {}), [orphanSlave.id]: orphanSlave }
    expect(resolveSlaveMaster(villageState, orphanSlave)).toBeUndefined()
    expect(areaOf(villageState, orphanSlave)).toBeUndefined()

    // 若該城僅有一位貴族且他在凌晨 4:00 已回府安寢，奴隸也不會單獨出現在街上
    const nightNoble: NpcRecord = {
      id: 'test_village_noble',
      name: '過路男爵',
      race: 'human',
      gender: 'male',
      kind: 'commoner',
      level: 2,
      location: 'rotmarsh',
      tags: ['noble'],
      haunts: [{ location: 'rotmarsh', zone: 'town', weight: 1 }],
    }
    villageState.npcs[nightNoble.id] = nightNoble
    villageState.time = { day: 3, hour: 4, minute: 0 }
    expect(areaOf(villageState, nightNoble)).toBeUndefined()
    expect(resolveSlaveMaster(villageState, orphanSlave)).toBeUndefined()
    expect(areaOf(villageState, orphanSlave)).toBeUndefined()

    // 3) 地圖即時移動仿真：奴隸寸步不離跟隨貴族主人移動
    const openArea: Area = {
      key: 'test:slave_follow',
      location: 'dawnlight',
      name: '廣場',
      kind: 'settlement',
      width: 10,
      height: 10,
      cells: Array.from({ length: 100 }, (): Cell => ({ kind: 'floor' })),
      revealed: Array.from({ length: 100 }, (_, i) => i),
    }
    const agents = syncNpcAgents(new Map(), [
      { id: 'm_noble', x: 5, y: 5, role: 'commoner' },
      { id: 'm_slave', x: 2, y: 5, role: 'commoner', followMasterId: 'm_noble' },
    ])
    const mAgent = agents.get('m_noble')!
    const sAgent = agents.get('m_slave')!
    mAgent.timer = 99
    for (let i = 0; i < 60; i++) {
      tickNpcAgents(openArea, agents, 0.05, { x: 9.5, y: 9.5 }, false)
    }
    expect(Math.hypot(mAgent.fx - sAgent.fx, mAgent.fy - sAgent.fy)).toBeLessThanOrEqual(1.15)
  })
})

// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { orderPartyForMap, resolveActiveLeader, usePartyControl } from '@/stores/partyControl'
import {
  LOCAL_FOLLOWER_SPACING,
  recordLeaderTrail,
  sampleTrailAtDistance,
  seedFollowerTrail,
  type PartyTrailSample,
} from '@/components/partyFollowTrain'
import { extractPartyVisualMembers } from '@/components/worldmap/partyCartoonModels'

const SAMPLE_PARTY = [
  { id: 'pc', name: '艾倫', race: 'human', class: 'fighter', isPlayer: true, gender: '男', status: [] as string[] },
  { id: 'npc_amber', name: '琥珀', race: 'elf', class: 'rogue', isPlayer: false, gender: '女', status: [] as string[] },
  { id: 'c_lina', name: '莉娜', race: 'catfolk', class: 'ranger', isPlayer: false, gender: '女', status: [] as string[] },
  { id: 'c_aurelia', name: '奧菈莉婭', race: 'human', class: 'paladin', isPlayer: false, gender: '女', status: [] as string[] },
  { id: 'c_extra', name: '第五人', race: 'human', class: 'wizard', isPlayer: false, gender: '男', status: [] as string[] },
]

describe('partyControl store & leader ordering', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const bag = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => bag.get(k) ?? null,
        setItem: (k: string, v: string) => { bag.set(k, String(v)) },
        removeItem: (k: string) => { bag.delete(k) },
        clear: () => { bag.clear() },
      },
    })
  })

  it('orders leader first plus up to 3 present followers, and respects followEnabled = false', () => {
    // 預設主角為領隊，後面跟 3 人（共 4 人）
    const def = orderPartyForMap(SAMPLE_PARTY, null, true)
    expect(def.map((m) => m.id)).toEqual(['pc', 'npc_amber', 'c_lina', 'c_aurelia'])

    // 指定琥珀為主控，主角自動排進她身後的跟隨隊列
    const amberLead = orderPartyForMap(SAMPLE_PARTY, 'npc_amber', true)
    expect(amberLead.map((m) => m.id)).toEqual(['npc_amber', 'pc', 'c_lina', 'c_aurelia'])

    // 關閉跟隨：只回傳當前主控領隊 1 人
    const soloAmber = orderPartyForMap(SAMPLE_PARTY, 'npc_amber', false)
    expect(soloAmber.map((m) => m.id)).toEqual(['npc_amber'])

    // 若指定領隊暫離（away），自動退回主角且剔除暫離者
    const withAway = SAMPLE_PARTY.map((m) => (m.id === 'npc_amber' ? { ...m, status: ['away'] } : m))
    expect(resolveActiveLeader(withAway, 'npc_amber')?.id).toBe('pc')
    expect(orderPartyForMap(withAway, 'npc_amber', true).map((m) => m.id)).toEqual(['pc', 'c_lina', 'c_aurelia', 'c_extra'])
  })

  it('syncs leader sprite and follow toggle with extractPartyVisualMembers', () => {
    const amberFirst = extractPartyVisualMembers(SAMPLE_PARTY, { leaderId: 'npc_amber', followEnabled: true })
    expect(amberFirst).toHaveLength(4)
    expect(amberFirst[0]?.id).toBe('npc_amber')
    expect(amberFirst[0]?.spriteId).toBe('npc_amber')
    expect(amberFirst[1]?.id).toBe('pc')
    expect(amberFirst[1]?.spriteId).toBe('hero_fighter_m')

    const solo = extractPartyVisualMembers(SAMPLE_PARTY, { leaderId: 'c_aurelia', followEnabled: false })
    expect(solo).toHaveLength(1)
    expect(solo[0]?.id).toBe('c_aurelia')
  })

  it('toggles follow, cycles leaders across present members, and persists preferences', () => {
    const ctrl = usePartyControl()
    expect(ctrl.followEnabled).toBe(true)
    expect(ctrl.leaderId).toBeNull()

    ctrl.toggleFollow()
    expect(ctrl.followEnabled).toBe(false)
    expect(localStorage.getItem('elondia.partyFollowTrain')).toBe('0')

    const squad = SAMPLE_PARTY.slice(0, 3)
    expect(ctrl.cycleLeader(squad)?.id).toBe('npc_amber')
    expect(ctrl.leaderId).toBe('npc_amber')
    expect(ctrl.cycleLeader(squad)?.id).toBe('c_lina')
    expect(ctrl.leaderId).toBe('c_lina')
    expect(ctrl.cycleLeader(squad)?.id).toBe('pc')
    expect(ctrl.leaderId).toBeNull()
  })
})

describe('local map follower breadcrumb trail', () => {
  it('seeds followers behind leader and detours to side if behind is blocked', () => {
    // 領隊朝下（背後為 y 減小方向），無障礙時依序往上方排開
    const openTrail = seedFollowerTrail(10, 10, 'down', 3)
    const slot1 = sampleTrailAtDistance(openTrail, LOCAL_FOLLOWER_SPACING, openTrail[0]!)
    const slot3 = sampleTrailAtDistance(openTrail, LOCAL_FOLLOWER_SPACING * 3, openTrail[0]!)
    expect(slot1.x).toBeCloseTo(10, 3)
    expect(slot1.y).toBeCloseTo(10 - LOCAL_FOLLOWER_SPACING, 3)
    expect(slot3.y).toBeCloseTo(10 - LOCAL_FOLLOWER_SPACING * 3, 3)

    // 背後（y < 9.8）有牆：自動改向側面可走區域排開，絕不穿牆
    const blockedBehind = seedFollowerTrail(10, 10, 'down', 2, (_px, py) => py >= 9.8)
    for (const pt of blockedBehind) {
      expect(pt.y).toBeGreaterThanOrEqual(9.8)
    }
    const sideSlot = sampleTrailAtDistance(blockedBehind, LOCAL_FOLLOWER_SPACING, blockedBehind[0]!)
    expect(Math.hypot(sideSlot.x - 10, sideSlot.y - 10)).toBeCloseTo(LOCAL_FOLLOWER_SPACING, 2)
  })

  it('tracks smooth arc-length positions and turning directions around corners', () => {
    const trail: PartyTrailSample[] = [{ x: 5, y: 5, dir: 'right' }]
    // 領隊先往右走 2 格到 (7, 5)，再往下走 2 格到 (7, 7)
    for (let s = 1; s <= 20; s++) recordLeaderTrail(trail, 5 + s * 0.1, 5, 'right')
    for (let s = 1; s <= 20; s++) recordLeaderTrail(trail, 7, 5 + s * 0.1, 'down')

    // 1 號隊友（落後 0.78 格）已轉進縱向路段朝下
    const f1 = sampleTrailAtDistance(trail, LOCAL_FOLLOWER_SPACING, trail[0]!)
    expect(f1.x).toBeCloseTo(7, 2)
    expect(f1.y).toBeCloseTo(7 - LOCAL_FOLLOWER_SPACING, 2)
    expect(f1.dir).toBe('down')

    // 3 號隊友（落後 2.34 格）還在橫向路段朝右準備轉彎
    const f3 = sampleTrailAtDistance(trail, LOCAL_FOLLOWER_SPACING * 3, trail[0]!)
    expect(f3.y).toBeCloseTo(5, 2)
    expect(f3.x).toBeCloseTo(7 - (LOCAL_FOLLOWER_SPACING * 3 - 2), 2)
    expect(f3.dir).toBe('right')
  })
})

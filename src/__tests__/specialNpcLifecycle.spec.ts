import { describe, expect, it } from 'vitest'
import { namedNpcById } from '@/engine/data'
import { enterLocation, getArea, placeAt, settlementBlocks } from '@/engine/grid'
import { buyHome, lotsOf, placeFurniture } from '@/engine/homes'
import { npcRecord } from '@/engine/npcs'
import { createNpcMovement, createNpcMovementContext } from '@/engine/npcMovement'
import { freeSlave, joinParty, leaveParty } from '@/engine/party'
import {
  areaOf,
  fixedCell,
  initializeWorldPopulation,
  npcCell,
  peopleHere,
  syncTownNpcMovement,
  whereaboutsOf,
} from '@/engine/population'
import { applyCohabitInvite } from '@/engine/cohabit'
import { applyStaffInvite } from '@/engine/staff'
import { addItem, advanceTime, newGame } from '@/engine/state'
import { setFlag } from '@/engine/storyFlags'
import { ensureRelationship, setAffinity } from '@/engine/social'
import type { Report } from '@/engine/types'

function dummyReport(state: ReturnType<typeof newGame>): Report {
  return {
    schema_version: '0.1',
    report_id: `r-test-${state.nextReportNo++}`,
    kind: 'event',
    time: { start: { ...state.time }, end: { ...state.time } },
    location: { at: state.location },
    party: [],
    outcome: { result: 'success' },
    changes: {},
  }
}

describe('All 257 named special NPC disappear & lifecycle regression suite', () => {
  it('never leaves an NPC permanently asleep in an old town during daytime after the player travels away', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 21, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.time = { day: 1, hour: 15, minute: 0 }
    syncTownNpcMovement(state)

    // 推進到凌晨 03:00，讓常駐角色走進銀鱗旅店入睡
    for (let h = 0; h < 12; h++) advanceTime(state, 1)
    const rein = npcRecord(state, 'npc_rein')!
    const mv = state.npcMovement?.npc_rein
    if (mv) {
      mv.position = { area: 'rivervale/bank_i_in', x: 5.5, y: 5.5 }
      mv.target = { ...mv.position }
      mv.status = 'arrived'
      mv.scheduleKey = '2:rivervale:sleep'
    }

    // 玩家飛到晨光城過了兩天的大白天 11:00（不會同步河谷鎮的 npcMovement）
    state.location = 'dawnlight'
    enterLocation(state)
    state.time = { day: 4, hour: 11, minute: 0 }
    // 白天時不應因三天前殘留的 :sleep 標記永遠睡死消失
    expect(areaOf(state, rein)).toBe('rivervale/bank_i_in')
    expect(whereaboutsOf(state, 'npc_rein')).not.toBe('行蹤不明')
  })

  it('expands fixed squad members in peopleHere when leader visits a city outside members own haunts', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 9, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.time = { day: 3, hour: 14, minute: 0 }

    // 史黛拉抵達晨光城門（諾瓦與波姆自身的 haunts 只有 rivervale，不含 dawnlight）
    const gate = getArea(state, 'dawnlight/gate')
    state.npcMovement = {
      ...(state.npcMovement ?? {}),
      npc_stella: createNpcMovement({ area: gate.key, x: 5.5, y: 5.5 }, 3 * 1440 + 14 * 60),
    }
    placeAt(state, gate, 5, 5)
    const hereIds = peopleHere(state).map((p) => p.rec.id)
    expect(hereIds).toContain('npc_stella')
    expect(hereIds).toContain('npc_noir')
    expect(hereIds).toContain('npc_pom')
  })

  it('clears stale npcMovement when a stage relocates a named NPC and preserves landmarks on pure-text stages', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 11, birthplace: 'rhineburg' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.time = { day: 2, hour: 12, minute: 0 }
    syncTownNpcMovement(state)

    // 伊莎朵拉原本在萊茵堡被 npcMovement 接管；觸發 isa_eloped 私奔到河谷鎮後必須清掉舊萊茵堡座標
    const gate = getArea(state, 'rhineburg/gate')
    state.npcMovement = {
      ...(state.npcMovement ?? {}),
      npc_isadora: createNpcMovement({ area: gate.key, x: 5.5, y: 5.5 }, 2 * 1440 + 12 * 60),
    }
    setFlag(state, 'isa_eloped', true)
    const isadora = npcRecord(state, 'npc_isadora')!
    expect(isadora.location).toBe('rivervale')
    expect(state.npcMovement?.npc_isadora).toBeUndefined()
    expect(areaOf(state, isadora)?.startsWith('rivervale/')).toBe(true)

    // 烏蘭圖雅觸發政局純文案 stage 後仍應穩守原位地標，不消失也不降級為酒館職員
    setFlag(state, 'nspol_alliance', true)
    const ulantuya = npcRecord(state, 'npc_td_ulantuya')!
    expect(fixedCell(ulantuya)).toBeDefined()
    expect(areaOf(state, ulantuya)).toBe(fixedCell(ulantuya)!.area)
  })

  it('keeps npc_leia visible at tavern/home after leaving party even though deprived_leia_resolved is set', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 5, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    setFlag(state, 'deprived_leia_resolved', true)

    const leia = npcRecord(state, 'npc_leia')!
    joinParty(state, leia, 'voluntary')
    leaveParty(state, 'npc_leia')
    const stored = npcRecord(state, 'npc_leia')!
    expect(stored.at).toBeDefined()
    expect(areaOf(state, stored)).toBe(stored.at!.area)
  })

  it('clears npcMovement on join/leave, removes slave tag on freeSlave, and never mutates static namedNpcs on cohabit/staff', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 17, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.money_cc = 500000

    // 1) 入隊／離隊／獲釋奴隸清理
    const borin = npcRecord(state, 'npc_borin')!
    state.npcMovement = {
      ...(state.npcMovement ?? {}),
      npc_borin: createNpcMovement({ area: 'rivervale/bank', x: 10.5, y: 10.5 }, 1440 + 600),
    }
    joinParty(state, borin, 'slave')
    expect(state.npcMovement?.npc_borin).toBeUndefined()
    state.npcs = { ...(state.npcs ?? {}), npc_borin: { ...borin, tags: ['slave'] } }
    freeSlave(state, 'npc_borin', dummyReport(state))
    expect(state.npcs.npc_borin!.tags).not.toContain('slave')
    leaveParty(state, 'npc_borin')
    expect(state.npcMovement?.npc_borin).toBeUndefined()

    // 2) 同居與邀請家僕不污染全域靜態 namedNpcs
    const staticGeroBefore = JSON.stringify(namedNpcById('npc_gero'))
    const staticOswinBefore = JSON.stringify(namedNpcById('npc_oswin_bridge'))
    const lot = lotsOf('rivervale')[0]!
    buyHome(state, lot.id)
    const home = Object.values(state.homes!)[0]!
    const ground = Object.values(home.areas).find((a) => a.homeFloor === 'ground')!
    const bedCellIdx = ground.cells.findIndex((c) => c.kind === 'floor' && !c.furniture && !c.furnitureAnchor)
    addItem(state.inventory, '木板床', 1)
    placeAt(state, ground, bedCellIdx % ground.width, Math.floor(bedCellIdx / ground.width))
    placeFurniture(state, ground, bedCellIdx % ground.width, Math.floor(bedCellIdx / ground.width), '木板床')
    const gero = npcRecord(state, 'npc_gero')!
    ensureRelationship(state, gero)
    setAffinity(state, 'npc_gero', 90)
    applyCohabitInvite(state, dummyReport(state), 'npc_gero', 'success')
    expect(JSON.stringify(namedNpcById('npc_gero'))).toBe(staticGeroBefore)
    expect(state.npcs?.npc_gero?.cohabit).toBeDefined()

    const oswin = npcRecord(state, 'npc_oswin_bridge')!
    ensureRelationship(state, oswin)
    setAffinity(state, 'npc_oswin_bridge', 90)
    applyStaffInvite(state, dummyReport(state), 'npc_oswin_bridge:cook', 'success')
    expect(JSON.stringify(namedNpcById('npc_oswin_bridge'))).toBe(staticOswinBefore)
  })

  it('filters isolated non-door-connected cells out of walkablePoints and respects frozenIds during syncTownNpcMovement', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 23, birthplace: 'rivervale' })
    initializeWorldPopulation(state)
    enterLocation(state)
    const locAreas = settlementBlocks({ id: 'rivervale', name: '河谷鎮', region: 'central', type: 'town' })
      .map((b) => getArea(state, b.key))
    const ctx = createNpcMovementContext(locAreas)
    // 每個有門連接的區塊，其所有可選目標點都必須與門同一個連通分量
    for (const a of locAreas) {
      const edges = ctx.graph.edgesByArea.get(a.key) ?? []
      if (!edges.length) continue
      const comp = ctx.graph.components.get(a.key)!
      const doorComps = new Set(edges.map((e) => comp[Math.floor(e.from.y) * a.width + Math.floor(e.from.x)]!))
      for (const pt of ctx.walkablePoints.get(a.key) ?? []) {
        const cid = comp[Math.floor(pt.y) * a.width + Math.floor(pt.x)]!
        expect(doorComps.has(cid), `${a.key} (${pt.x},${pt.y})`).toBe(true)
      }
    }

    // frozenIds 鎖定對話中的 NPC：即使時鐘跨過日程邊界也不會被推進移動或跨門蒸發
    state.time = { day: 1, hour: 9, minute: 0 }
    syncTownNpcMovement(state)
    const trackedId = ['npc_kaspar_nord', 'npc_borin', 'npc_rein', 'npc_gero', 'npc_stella'].find((id) => !!state.npcMovement?.[id])!
    expect(trackedId).toBeDefined()
    const before = structuredClone(state.npcMovement![trackedId]!)
    state.time = { day: 1, hour: 11, minute: 30 }
    syncTownNpcMovement(state, new Set([trackedId]))
    expect(state.npcMovement![trackedId]!.position).toEqual(before.position)
  })
})

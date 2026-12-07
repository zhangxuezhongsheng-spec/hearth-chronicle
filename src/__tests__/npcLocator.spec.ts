import { describe, expect, it } from 'vitest'
import { enterLocation } from '@/engine/grid'
import { startNpcJourney } from '@/engine/npcJourney'
import { searchNpcLocations } from '@/engine/npcLocator'
import { initializeWorldPopulation, peopleHere, settlementGatePosition } from '@/engine/population'
import { newGame } from '@/engine/state'

describe('npcLocator', () => {
  it('supports Simplified/Traditional fuzzy search without mutating state.npcs for unseen named NPCs', () => {
    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 11, birthplace: 'rivervale' })
    state.time = { day: 1, hour: 12, minute: 0 }
    enterLocation(state)
    const beforeKeys = Object.keys(state.npcs ?? {}).length

    // 用簡體搜尋繁體具名角色（如奧斯溫、河谷鎮）
    const res = searchNpcLocations(state, { query: '奥斯温', scope: 'named' })
    expect(res.items.some((x) => x.id === 'npc_oswin_bridge')).toBe(true)
    const oswin = res.items.find((x) => x.id === 'npc_oswin_bridge')!
    expect(oswin.named).toBe(true)
    expect(oswin.locationId).toBe('rivervale')
    expect(oswin.whereText).toContain('河谷')

    // 純只讀查詢：不應把未登場的具名角色寫進 state.npcs
    expect(Object.keys(state.npcs ?? {}).length).toBe(beforeKeys)
  })

  it('locates same-area NPCs with exact coordinates & distance and supports multi-token town queries', () => {
    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 12, birthplace: 'rivervale' })
    state.time = { day: 1, hour: 14, minute: 0 }
    enterLocation(state)
    initializeWorldPopulation(state)

    const present = peopleHere(state)
    expect(present.length).toBeGreaterThan(0)
    const target = present[0]!

    const areaRes = searchNpcLocations(state, { scope: 'area' })
    const hit = areaRes.items.find((x) => x.id === target.rec.id)
    expect(hit).toBeDefined()
    expect(hit!.status).toBe('here')
    expect(hit!.coords).toEqual({ x: target.x, y: target.y })
    expect(hit!.dist).toBe(target.dist)

    const townRes = searchNpcLocations(state, { query: '河谷镇', scope: 'town' })
    expect(townRes.total).toBeGreaterThan(0)
    expect(townRes.items.every((x) => x.locationId === 'rivervale' || x.status === 'party')).toBe(true)
  })

  it('accurately reports travelling, sleeping, and dead NPC states', () => {
    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', seed: 13, birthplace: 'rivervale' })
    state.time = { day: 1, hour: 14, minute: 0 }
    enterLocation(state)
    initializeWorldPopulation(state)

    const srcGate = settlementGatePosition(state, 'rivervale')!
    const dstGate = settlementGatePosition(state, 'dawnlight')!
    const journey = startNpcJourney({
      npcId: 'npc_borin',
      origin: 'rivervale',
      destination: 'dawnlight',
      atGate: { location: 'rivervale', gate: srcGate.area },
      destinationGate: dstGate.area,
      day: 0.5,
    })
    expect(journey).not.toBeNull()
    ;(state.npcJourneys ??= {})['npc_borin'] = journey!

    const jRes = searchNpcLocations(state, { query: 'npc_borin', scope: 'all' })
    expect(jRes.items[0]?.status).toBe('journey')
    expect(jRes.items[0]?.whereText).toContain('前往')

    // 凌晨睡覺狀態：挑選一位具名或普通居民（無 worldBoss 流動）在凌晨 03:00 必定入睡
    delete state.npcJourneys!['npc_borin']
    state.time = { day: 1, hour: 3, minute: 0 }
    const sleeper = Object.values(state.npcs ?? {}).find((r) => !r.dead && r.kind === 'commoner' && !!r.haunts?.length && !r.fixed && !r.spot)!
    expect(sleeper).toBeDefined()
    const sRes = searchNpcLocations(state, { query: sleeper.id, scope: 'all' })
    expect(sRes.items[0]?.status).toBe('sleeping')
    expect(sRes.items[0]?.whereText).toContain('歇息')

    // 陣亡狀態
    sleeper.dead = true
    const dRes = searchNpcLocations(state, { query: sleeper.id, scope: 'all' })
    expect(dRes.items[0]?.status).toBe('dead')
  })
})

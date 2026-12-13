import { describe, expect, it } from 'vitest'
import { geography, npcs as namedNpcs, specialMaps } from '@/engine/data'
import { newGame } from '@/engine/state'
import { currentArea, enterLocation, getArea, settlementArea, settlementBlocks } from '@/engine/grid'
import { areaOf, initializeWorldPopulation, peopleHere, syncTownNpcMovement } from '@/engine/population'
import { npcKind, npcSpot, npcTitle } from '@/engine/npcs'
import { resolveNpcSchedule, resolveShopkeeperPhase } from '@/engine/npcSchedule'
import { EXTRA_FACILITY_SPOTS, availableKeeper, ensureAreaKeepers, facilityKindOfNpc, prebuildTradeStaff, shopTypeForCell } from '@/engine/trade'
import { canTravelCrossCity, worldTravelStatus } from '@/engine/worldPopulation'
import { seedWorldNpcJourneys } from '@/engine/worldNpcTravel'

describe('functional building keepers: full coverage, merchant occupation & city-bound schedule', () => {
  it('assigns a dedicated merchant keeper to every functional building across all settlements (including multi-shop cities)', () => {
    const state = newGame({ name: '檢驗員', race: 'human', classId: 'fighter', seed: 42, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)

    const extraSet = new Set<string>(EXTRA_FACILITY_SPOTS)
    const isFuncKind = (k: string) => k === 'guild' || extraSet.has(k) || !!shopTypeForCell(k)
    const namedFixedMap = new Map(namedNpcs.filter((n) => n.keeper && n.fixed?.area).map((n) => [n.fixed!.area, n]))

    const missingIndoor: string[] = []
    const missingOutdoor: string[] = []
    const duplicateRoomOwners: string[] = []
    const usedIds = new Set<string>()

    for (const loc of geography.locations) {
      if (loc.type === 'dungeon') continue
      enterLocation(state, loc.id)
      // 上午 09:00 所有店主應全數在店面內駐守
      state.time = { day: 1, hour: 9, minute: 0 }
      const blocks = settlementBlocks(loc)
      const indoorKinds = new Set<string>()
      const localNpcs = Object.values(state.npcs ?? {}).filter((r) => r.location === loc.id && !r.dead)

      for (const b of blocks) {
        if (!b.indoor) continue
        const area = getArea(state, b.key)
        const funcKinds = [...new Set(area.cells.map((c) => c.doorKind ?? c.kind).filter(isFuncKind))]
        if (!funcKinds.length) continue
        for (const fk of funcKinds) indoorKinds.add(fk)

        state.position = { area: b.key, x: 1, y: 1 }
        ensureAreaKeepers(state, currentArea(state))
        const people = peopleHere(state)
        const staffHere = people.filter((p) => {
          const fk = facilityKindOfNpc(p.rec)
          return fk && funcKinds.includes(fk)
        })
        if (!staffHere.length) {
          missingIndoor.push(`${b.key} (${funcKinds.join(',')})`)
        } else {
          // 確認每間獨立室內建築擁有專屬駐守者（固定具名 NPC 或綁定該 homeArea）
          const dedicated = staffHere.find((p) => p.rec.homeArea === b.key || namedFixedMap.get(b.key)?.id === p.rec.id)
          if (!dedicated) {
            missingIndoor.push(`${b.key} (no dedicated homeArea owner)`)
          } else if (usedIds.has(dedicated.rec.id) && funcKinds.length === 1) {
            duplicateRoomOwners.push(`${b.key}:${dedicated.rec.id}`)
          } else {
            usedIds.add(dedicated.rec.id)
          }
        }
      }

      // 確認沒有獨立室內房間的室外功能建築同樣各有駐守商人
      for (const b of blocks) {
        if (b.indoor) continue
        const area = settlementArea(b.key)
        if (!area) continue
        const outdoorOnly = [...new Set(area.cells.map((c) => c.doorKind ?? c.kind).filter((k) => isFuncKind(k) && !indoorKinds.has(k)))]
        for (const fk of outdoorOnly) {
          const has = localNpcs.some((r) => facilityKindOfNpc(r) === fk)
          if (!has) missingOutdoor.push(`${b.key}:${fk}`)
        }
      }
    }

    expect(missingIndoor).toEqual([])
    expect(missingOutdoor).toEqual([])
    expect(duplicateRoomOwners).toEqual([])

    // 確認索里耶爾 3 間酒館各有獨立駐守店主（不再 3 家共用同一人）
    const sorielTavernKeepers = Object.values(state.npcs ?? {}).filter(
      (r) => r.location === 'soriel' && facilityKindOfNpc(r) === 'tavern' && r.homeArea,
    )
    expect(new Set(sorielTavernKeepers.map((r) => r.homeArea)).size).toBe(3)
    expect(new Set(sorielTavernKeepers.map((r) => r.id)).size).toBe(3)

    // 特殊地圖商店同樣皆有駐守
    for (const sm of Object.values(specialMaps)) {
      for (const sh of sm.shops ?? []) {
        const expectedSpot = sh.shop === 'general' ? 'shop' : sh.shop
        const has = Object.values(state.npcs ?? {}).some((r) => r.location === sm.location && !r.dead && (r.keeper === sh.shop || npcSpot(r) === expectedSpot))
        expect(has, `${sm.id}@${sm.location}:${sh.shop}`).toBe(true)
      }
    }
  })

  it('normalizes every stationed building NPC occupation to merchant (including legacy saves)', () => {
    const state = newGame({ name: '職業檢查', race: 'human', classId: 'fighter', seed: 42, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)

    const allStaff = Object.values(state.npcs ?? {}).filter((r) => !!facilityKindOfNpc(r))
    expect(allStaff.length).toBeGreaterThan(350)

    for (const r of allStaff) {
      expect(npcKind(r), r.id).toBe('commoner')
      expect(r.class ?? '', r.id).toBe('')
      expect(npcTitle(r), r.id).toBe('商人')
      expect(r.tags ?? [], r.id).toContain('merchant')
      expect(r.tags ?? [], r.id).not.toContain('traveler')
      expect(r.tags ?? [], r.id).not.toContain('commoner')
      expect(r.tags ?? [], r.id).not.toContain('priest')
      expect(r.tags ?? [], r.id).not.toContain('bishop')
      expect(r.haunts, r.id).toBeUndefined()
    }

    // 具名晨光城酒館老闆娘羅莎琳同樣是商人職業
    const rosalyn = namedNpcs.find((n) => n.id === 'npc_rosalyn_tavern')!
    expect(npcTitle(rosalyn)).toBe('商人')
    expect(rosalyn.tags).toContain('merchant')

    // 舊存檔自癒：殘留的「漁夫／戰士／旅人」店主與跨城旅程在進城時自動修復為商人並清掉跨城旅程
    enterLocation(state, 'dawnlight')
    const sample = allStaff.find((r) => r.location === 'dawnlight' && r.keeper === 'smithy')!
    sample.kind = 'adventurer'
    sample.class = 'fighter'
    sample.occupation = '漁夫'
    sample.tags = ['commoner', 'traveler']
    ;(state.npcJourneys ??= {})[sample.id] = {
      npcId: sample.id,
      origin: 'dawnlight',
      destination: 'rivervale',
      legs: [{ from: 'dawnlight', to: 'rivervale', mode: 'road', days: 1 }],
      legIndex: 0,
      remainingDays: 0.5,
      lastDay: 1,
      atGate: { location: 'dawnlight', gate: 'dawnlight/gate' },
      destinationGate: 'rivervale/gate',
    }
    const freshState = { ...state }
    ensureAreaKeepers(freshState, currentArea(freshState))
    expect(npcKind(sample)).toBe('commoner')
    expect(sample.class).toBe('')
    expect(npcTitle(sample)).toBe('商人')
    expect(sample.tags).toContain('merchant')
    expect(sample.tags).not.toContain('traveler')
    expect(freshState.npcJourneys?.[sample.id]).toBeUndefined()
  })

  it('keeps shopkeepers in their own building most of the time, strolling in-city briefly, and NEVER leaving their home city', () => {
    const state = newGame({ name: '作息檢查', race: 'human', classId: 'fighter', seed: 77, birthplace: 'soriel' })
    initializeWorldPopulation(state)
    prebuildTradeStaff(state)
    enterLocation(state, 'soriel')

    const allStaff = Object.values(state.npcs ?? {}).filter((r) => !!facilityKindOfNpc(r) && !r.dead)
    expect(allStaff.length).toBeGreaterThan(350)

    // 1. 絕對不允許跨城流動或踏上大世界官道
    for (const r of allStaff) {
      expect(canTravelCrossCity(r), r.id).toBe(false)
      for (let d = 1; d <= 15; d++) {
        const status = worldTravelStatus(state, r, d)
        expect(status.kind, `${r.id}@d${d}`).toBe('stay')
        if (status.kind === 'stay') expect(status.location).toBe(r.location)
      }
    }

    seedWorldNpcJourneys(state, 30)
    for (const r of allStaff) {
      expect(state.npcJourneys?.[r.id], `journey seeded for keeper ${r.id}`).toBeUndefined()
    }

    // 2. 抽樣索里耶爾與晨光城 40 位有室內店面的店主，模擬全天 24 小時（每 30 分鐘取樣）
    const indoorKeepers = allStaff.filter((r) => (r.location === 'soriel' || r.location === 'dawnlight') && r.homeArea?.endsWith('_in')).slice(0, 40)
    expect(indoorKeepers.length).toBeGreaterThanOrEqual(20)

    let totalSlots = 0
    let inShopSlots = 0
    let inCityStrollSlots = 0

    for (const r of indoorKeepers) {
      for (let half = 0; half < 48; half++) {
        const hour = Math.floor(half / 2)
        const minute = (half % 2) * 30
        state.time = { day: 3, hour, minute }
        const areaKey = areaOf(state, r, 3)
        expect(areaKey, `${r.id}@${hour}:${minute}`).toBeTruthy()
        // 絕對不離城：永遠以自己城市 id 開頭，絕不出現 outskirts 或 dungeon
        expect(areaKey!.startsWith(`${r.location}/`), `${r.id} left city to ${areaKey}`).toBe(true)
        expect(areaKey).not.toContain('outskirts')
        expect(areaKey).not.toContain('dungeon')

        const phase = resolveShopkeeperPhase(r.id, 3, state.time)
        const sched = resolveNpcSchedule(r, state.time)
        expect(['shop', 'street']).toContain(sched.venue)

        totalSlots++
        if (phase.mode === 'in_shop') {
          expect(areaKey).toBe(r.homeArea)
          inShopSlots++
        } else {
          expect(areaKey).not.toBe(r.homeArea)
          inCityStrollSlots++
        }
      }
    }

    const inShopRatio = inShopSlots / totalSlots
    const strollRatio = inCityStrollSlots / totalSlots
    // 大多數時間在店裡（>= 80%），少部分時間在同城逛街（5% ~ 20%）
    expect(inShopRatio).toBeGreaterThanOrEqual(0.80)
    expect(strollRatio).toBeGreaterThanOrEqual(0.05)
    expect(strollRatio).toBeLessThanOrEqual(0.20)

    // 3. 即使店主正處於同城短暫逛街時段，syncTownNpcMovement 也不會帶他離城，且商店交易服務依然可正常定位到店主
    const strollingKeeper = indoorKeepers.find((r) => r.location === 'soriel' && r.keeper)!
    state.location = 'soriel'
    for (let h = 12; h <= 19; h++) {
      state.time = { day: 3, hour: h, minute: 30 }
      if (resolveShopkeeperPhase(strollingKeeper.id, 3, state.time).mode === 'city_stroll') {
        syncTownNpcMovement(state)
        expect(state.npcJourneys?.[strollingKeeper.id]).toBeUndefined()
        expect(state.npcMovement?.[strollingKeeper.id]).toBeUndefined()
        expect(availableKeeper(state, strollingKeeper.keeper!)).toBeTruthy()
        break
      }
    }
  })
})

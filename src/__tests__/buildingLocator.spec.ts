import { describe, expect, it } from 'vitest'
import { searchBuildings } from '@/engine/buildingLocator'
import { cellAt, crossLink, enterLocation, getArea, placeAt, walkable } from '@/engine/grid'
import { newGame } from '@/engine/state'

function createTownState(location = 'dawnlight') {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    seed: 7,
    birthplace: location,
  })
  enterLocation(state)
  return state
}

describe('buildingLocator 城市功能性建築查找與跨區尋路', () => {
  it('能列出晨光城核心功能建築且每個目標點均可通行、有路線', () => {
    const state = createTownState('dawnlight')
    const res = searchBuildings(state, { adultContent: true })

    expect(res.total).toBeGreaterThanOrEqual(10)
    const kinds = new Set(res.items.map((x) => x.kind))
    for (const must of ['inn', 'guild', 'tavern', 'smithy', 'shop', 'temple', 'gate']) {
      expect(kinds.has(must as never), `missing ${must}`).toBe(true)
    }

    for (const item of res.items) {
      expect(item.route.length).toBeGreaterThanOrEqual(1)
      const destArea = getArea(state, item.areaKey)
      expect(walkable(cellAt(destArea, item.coords.x, item.coords.y)), `${item.name} coords walkable`).toBe(true)
    }
  })

  it('支援繁簡與口語別名搜尋（打鐵、睡覺、出城、任務）及分類過濾', () => {
    const state = createTownState('dawnlight')

    const smithy = searchBuildings(state, { query: '打铁' })
    expect(smithy.items.some((x) => x.kind === 'smithy')).toBe(true)

    const inn = searchBuildings(state, { query: '睡觉' })
    expect(inn.items.some((x) => x.kind === 'inn')).toBe(true)

    const gate = searchBuildings(state, { query: '出城' })
    expect(gate.items.some((x) => x.kind === 'gate')).toBe(true)

    const onlyShops = searchBuildings(state, { category: 'shop' })
    expect(onlyShops.items.length).toBeGreaterThan(0)
    expect(onlyShops.items.every((x) => x.category === 'shop')).toBe(true)
  })

  it('身處建築室內或跨街區時，能透過 BFS 規劃自動跨門／跨區連續尋路步驟', () => {
    const state = createTownState('dawnlight')
    // 走進酒館室內
    const tavernDoor = searchBuildings(state, { query: '酒馆' }).items.find((x) => x.kind === 'tavern')!
    placeAt(state, getArea(state, tavernDoor.areaKey), tavernDoor.coords.x, tavernDoor.coords.y)
    crossLink(state)
    expect(state.position?.area).not.toBe('dawnlight/gate')

    // 在酒館室內查找室外鐵匠鋪：應自動規劃 [先出酒館門(crossAfter:true), 再到鐵匠鋪(crossAfter:false)]
    const smithy = searchBuildings(state, { query: '铁匠' }).items.find((x) => x.kind === 'smithy')
    expect(smithy).toBeTruthy()
    expect(smithy!.inCurrentArea).toBe(false)
    expect(smithy!.route.length).toBe(2)
    expect(smithy!.route[0]!.crossAfter).toBe(true)
    expect(smithy!.route[1]!.crossAfter).toBe(false)
    expect(smithy!.route[1]!.areaKey).toBe('dawnlight/gate')

    // 模擬實際依路線跨門：應真的回到 dawnlight/gate
    const exitStep = smithy!.route[0]!
    placeAt(state, getArea(state, exitStep.areaKey), exitStep.x, exitStep.y)
    crossLink(state)
    expect(state.position?.area).toBe('dawnlight/gate')
  })

  it('在多街區城鎮（河谷鎮）可自動跨街區尋路至另一街區的功能建築', () => {
    const state = createTownState('rivervale')
    const curKey = state.position?.area
    const res = searchBuildings(state)
    const crossAreaItem = res.items.find((x) => !x.inCurrentArea && !x.blockedReason)
    expect(curKey).toBeTruthy()
    expect(crossAreaItem).toBeTruthy()
    expect(crossAreaItem!.route.length).toBeGreaterThanOrEqual(2)
    expect(crossAreaItem!.route[0]!.crossAfter).toBe(true)
    expect(crossAreaItem!.route.at(-1)!.crossAfter).toBe(false)
  })

  it('關閉成人向開關時，娼館顯示為按摩店且隱藏成人用品店', () => {
    const state = createTownState('dawnlight')
    const sfw = searchBuildings(state, { adultContent: false })
    expect(sfw.items.some((x) => x.kind === 'adult_shop')).toBe(false)
    const brothel = sfw.items.find((x) => x.kind === 'brothel')
    if (brothel) {
      expect(brothel.name).toBe('按摩店')
    }
  })
})

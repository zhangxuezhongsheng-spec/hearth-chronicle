import { describe, expect, it } from 'vitest'
import travelEventsJson from '../../data/rules/travel_events.json'
import {
  dungeonDepth,
  geography,
  landmarks,
  locationById,
  npcs as namedNpcs,
  outskirtsDef,
  specialMaps,
  stories,
} from '@/engine/data'
import {
  blockKeys,
  DUNGEON_LAYERS,
  effectiveKind,
  findKind,
  generateLayer,
  generateOutskirts,
  generateSide,
  placeAt,
  reachableCellIndices,
  settlementArea,
  storeArea,
  type Area,
  type SideMapDef,
} from '@/engine/grid'
import { questPortalCoordsInArea } from '@/engine/buildingLocator'
import { objectivePointer } from '@/engine/objectivePointer'
import { endpointsIn, entryOf, overlayConnections, specialArea } from '@/engine/specialMaps'
import { storySpotProblem } from '@/engine/specialMapMods'
import { activeNodes, ensureStoryMarkers, refreshStoryMarkers, storyMarks } from '@/engine/story'
import { newGame, withRng } from '@/engine/state'
import { setFlag } from '@/engine/storyFlags'
import { setTrackedTask } from '@/engine/taskTracker'

const locations = geography.locations
const sideMaps = (travelEventsJson as unknown as { side_maps?: Record<string, SideMapDef> }).side_maps ?? {}

function makeStateForNode(storyId: string, nodeId: string) {
  const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 42, birthplace: 'dawnlight' })
  if (state.party[0]) state.party[0].level = 30
  const def = stories.find((s) => s.id === storyId)!
  const node = def.nodes.find((n) => n.id === nodeId)!
  state.stories = { [storyId]: { id: storyId, status: 'active', done: [], started: { ...state.time }, log: [] } }
  for (const f of node.requires?.flags ?? []) setFlag(state, f)
  for (const f of def.start_flags ?? []) setFlag(state, f)
  return { state, def, node }
}

describe('special story targets visibility & placement regression', () => {
  it('ensures every story node across all 674 stories can place & reach its target without dead spots', () => {
    const locMap = new Map(locations.map((l) => [l.id, l]))
    const npcMap = new Map(namedNpcs.map((n) => [n.id, n]))
    const townAreasCache = new Map<string, Area[]>()
    const getTownAreas = (locId: string): Area[] => {
      if (townAreasCache.has(locId)) return townAreasCache.get(locId)!
      const list = blockKeys(locId)
        .map((k) => settlementArea(k, true))
        .filter((a): a is Area => !!a)
      townAreasCache.set(locId, list)
      return list
    }

    const failures: string[] = []

    for (const s of stories) {
      for (const n of s.nodes) {
        const at = n.at
        const ref = `${s.id}:${n.id}`

        if (at.where === 'cell') {
          if (!at.cell) {
            failures.push(`cell missing at.cell: ${ref}`)
            continue
          }
          if (landmarks[at.cell]?.at.area.startsWith('sm/')) continue
          if (!at.location) continue
          const areas = getTownAreas(at.location)
          const found = areas.some((a) => a.cells.some((c) => c.kind !== 'bldg' && effectiveKind(c) === at.cell))
          if (!found) failures.push(`cell not found in ${at.location}: ${ref} (${at.cell})`)
        } else if (at.where === 'outskirts') {
          const loc = at.location ? locMap.get(at.location) : undefined
          if (!loc) {
            failures.push(`outskirts bad location: ${ref}`)
            continue
          }
          const { state } = makeStateForNode(s.id, n.id)
          if (!activeNodes(state).some((x) => x.ref === ref)) continue
          const area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
          const idx = area.cells.findIndex((c) => c.storyNode === ref)
          if (idx < 0) {
            failures.push(`outskirts marker failed to place: ${ref} in ${loc.id}`)
            continue
          }
          const exit = findKind(area, 'exit')
          if (exit) {
            const vis = reachableCellIndices(area, [exit.y * area.width + exit.x])
            if (!vis.has(idx)) failures.push(`outskirts marker unreachable: ${ref} in ${loc.id}`)
          }
        } else if (at.where === 'dungeon') {
          const loc = at.location ? locMap.get(at.location) : undefined
          const layerId = at.layer ?? 'outskirts'
          const layerIdx = DUNGEON_LAYERS.findIndex((l) => l.id === layerId)
          if (!loc || loc.type !== 'dungeon' || layerIdx < 0 || layerIdx >= dungeonDepth(loc.id)) {
            failures.push(`dungeon invalid loc/layer: ${ref}`)
            continue
          }
          const { state } = makeStateForNode(s.id, n.id)
          if (!activeNodes(state).some((x) => x.ref === ref)) continue
          const area = withRng(state, (rng) => generateLayer(state, loc, layerIdx, rng))
          if (!area.cells.some((c) => c.storyNode === ref)) {
            failures.push(`dungeon marker failed: ${ref}`)
          }
        } else if (at.where === 'special') {
          const smId = at.special_map
          const def = smId ? specialMaps[smId] : undefined
          if (!def) {
            failures.push(`special missing map: ${ref}`)
            continue
          }
          if (at.x !== undefined && at.y !== undefined) {
            const prob = storySpotProblem(smId!, at.x, at.y)
            if (prob) failures.push(`special bad spot (${prob}): ${ref}`)
          }
          const { state } = makeStateForNode(s.id, n.id)
          if (!activeNodes(state).some((x) => x.ref === ref)) continue
          const area = specialArea(state, smId!)
          const idx = area.cells.findIndex((c) => c.storyNode === ref)
          if (idx < 0) {
            failures.push(`special marker failed: ${ref}`)
          } else {
            const ent = entryOf(area, def)
            const starts = [ent.y * area.width + ent.x, ...endpointsIn(area.key).map((ep) => ep.y * area.width + ep.x)]
            const vis = reachableCellIndices(area, starts)
            if (!vis.has(idx)) failures.push(`special marker unreachable: ${ref}`)
          }
        } else if (at.where === 'npc') {
          if (!at.npc || !npcMap.has(at.npc)) failures.push(`npc missing: ${ref}`)
        } else if (at.where === 'side') {
          const smKey = at.side_map ?? Object.keys(sideMaps)[0]!
          const def = sideMaps[smKey]
          if (!def) {
            failures.push(`side_map missing: ${ref}`)
            continue
          }
          const { state } = makeStateForNode(s.id, n.id)
          state.side = { area: `side/${smKey}`, template: smKey, story: s.id, back: { location: 'dawnlight' } } as any
          if (!activeNodes(state).some((x) => x.ref === ref)) continue
          const area = withRng(state, (rng) => {
            const a = generateSide(state, `side/${smKey}`, smKey, def, 'dawnlight', [[['goblin', 1]]], rng)
            ensureStoryMarkers(state, a, rng)
            return a
          })
          if (!area.cells.some((c) => c.storyNode === ref)) {
            failures.push(`side marker failed: ${ref}`)
          }
        }
      }
    }

    expect(failures).toEqual([])
  })

  it('places rivervale shore/bank outskirts markers near water and provides pointer arrow when hidden in fog', () => {
    const { state } = makeStateForNode('rivervale_oath_stone', 'shore')
    state.location = 'rivervale'
    setTrackedTask(state, { kind: 'story', id: 'rivervale_oath_stone' })
    const loc = locationById('rivervale')
    const area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
    storeArea(state, area)
    const exit = findKind(area, 'exit')!
    placeAt(state, area, exit.x, exit.y)

    const idx = area.cells.findIndex((c) => c.storyNode === 'rivervale_oath_stone:shore')
    expect(idx).toBeGreaterThanOrEqual(0)
    const mx = idx % area.width
    const my = Math.floor(idx / area.width)

    // 確認靠近河岸／橋樑（曼哈頓距離 <= 2）
    const nearWater = area.cells.some((c, i) => {
      if (c.kind !== 'water' && c.kind !== 'bridge') return false
      const wx = i % area.width
      const wy = Math.floor(i / area.width)
      return Math.abs(wx - mx) + Math.abs(wy - my) <= 2
    })
    expect(nearWater).toBe(true)

    // 目標位於未探索迷霧中時，任務指針同時給出 cell 與指向該格的方位箭頭
    area.revealed = []
    const ptr = objectivePointer(state)
    expect(ptr?.cell).toEqual({ x: mx, y: my })
    expect(ptr?.arrow).toBeDefined()
    expect(ptr?.arrow?.angle).toBeCloseTo(Math.atan2(my - exit.y, mx - exit.x), 5)
  })

  it('places outskirts story markers on rotmarsh, mosswhisper, and pingjiang swamp/bamboo maps', () => {
    const cases: [string, string, string][] = [
      ['rot_herb_errand', 'mutants', 'rotmarsh'],
      ['fog_lost_names', 'stalkers', 'mosswhisper'],
      ['yhl_glazed_scale', 'night', 'pingjiang'],
    ]
    for (const [storyId, nodeId, locId] of cases) {
      const { state } = makeStateForNode(storyId, nodeId)
      const loc = locationById(locId)
      expect(outskirtsDef(locId)).toBeDefined()
      const area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
      const idx = area.cells.findIndex((c) => c.storyNode === `${storyId}:${nodeId}`)
      expect(idx, `${storyId}:${nodeId} should be placed in ${locId}`).toBeGreaterThanOrEqual(0)
      const exit = findKind(area, 'exit')!
      expect(reachableCellIndices(area, [exit.y * area.width + exit.x]).has(idx)).toBe(true)
    }
  })

  it('relocates stale unreachable story markers on refreshStoryMarkers', () => {
    const { state } = makeStateForNode('rivervale_oath_stone', 'shore')
    const loc = locationById('stilltide_oasis')
    const area = withRng(state, (rng) => generateOutskirts(state, loc, rng))
    // 找一個不可達孤島空地模擬舊存檔錯放
    const exit = findKind(area, 'exit')!
    const vis = reachableCellIndices(area, [exit.y * area.width + exit.x])
    const isolatedIdx = area.cells.findIndex((c, i) => !vis.has(i) && c.kind !== 'wall' && c.kind !== 'water' && c.kind !== 'rock' && c.kind !== 'bush')
    expect(isolatedIdx).toBeGreaterThanOrEqual(0)
    // 讓此節點暫時以 stilltide_oasis 進行測試
    const oasisStory = stories.find((s) => s.nodes.some((n) => n.at.where === 'outskirts' && n.at.location === 'stilltide_oasis'))!
    const oasisNode = oasisStory.nodes.find((n) => n.at.where === 'outskirts' && n.at.location === 'stilltide_oasis')!
    const { state: s2 } = makeStateForNode(oasisStory.id, oasisNode.id)
    const ref = `${oasisStory.id}:${oasisNode.id}`
    const a2 = withRng(s2, (rng) => generateOutskirts(s2, loc, rng))
    // 清掉正確格、硬塞到孤島格
    a2.cells.forEach((c, i) => { if (c.storyNode === ref) a2.cells[i] = { kind: 'sand' } })
    a2.cells[isolatedIdx] = { kind: 'quest', storyNode: ref }
    storeArea(s2, a2)

    refreshStoryMarkers(s2)
    const newIdx = a2.cells.findIndex((c) => c.storyNode === ref)
    expect(newIdx).toBeGreaterThanOrEqual(0)
    expect(vis.has(newIdx)).toBe(true)
  })

  it('marks special_map door/connection entrances and guides across settlement districts', () => {
    // 1. 萊茵堡多街區：在城門區追蹤位於大道區的魔法物品店任務 → 指引到跨區傳送門而非城門
    const { state: s1 } = makeStateForNode('whisper_oath', 'read')
    s1.location = 'rhineburg'
    const gateArea = settlementArea('rhineburg/gate', true)!
    storeArea(s1, gateArea)
    const gate = findKind(gateArea, 'gate')!
    placeAt(s1, gateArea, gate.x, gate.y)
    setTrackedTask(s1, { kind: 'story', id: 'whisper_oath' })

    const ptr1 = objectivePointer(s1)
    expect(ptr1?.cell).toBeDefined()
    const pointedCell = gateArea.cells[ptr1!.cell!.y * gateArea.width + ptr1!.cell!.x]!
    expect(pointedCell.kind).toBe('link')

    const marks1 = storyMarks(s1)
    const portals = questPortalCoordsInArea(s1, marks1.cells, false, marks1.specialLinks, marks1.specialAreas)
    expect(portals.has(`${ptr1!.cell!.x},${ptr1!.cell!.y}`)).toBe(true)

    // 2. 特殊地圖（萊茵堡下水道，at.location 未填，靠 specialMaps.location）：
    //    在萊茵堡應標記 specialLinks 與 specialAreas，而不只依賴 at.location
    const { state: s2 } = makeStateForNode('rhine_iron_cross', 'armory')
    s2.location = 'rhineburg'
    storeArea(s2, gateArea)
    placeAt(s2, gateArea, gate.x, gate.y)
    const marks2 = storyMarks(s2)
    expect(marks2.locations.has('rhineburg')).toBe(true)
    expect(marks2.specialLinks.has('sm/sm_rhineburg_sewer')).toBe(true)
    expect(marks2.specialAreas.has('rhineburg/lower')).toBe(true)
    expect(marks2.cells.has('gate')).toBe(false)

    setTrackedTask(s2, { kind: 'story', id: 'rhine_iron_cross' })
    const ptr2 = objectivePointer(s2)
    expect(ptr2?.cell).toBeDefined()
    expect(gateArea.cells[ptr2!.cell!.y * gateArea.width + ptr2!.cell!.x]!.kind).toBe('link')

    // 站進下水道入口所在的 rhineburg/lower 街區：任務指針必須直接指向 (2, 1) 下水道 link 格本身
    const lowerArea = settlementArea('rhineburg/lower', true)!
    const lowerClone: Area = { ...lowerArea, cells: lowerArea.cells.map((x) => ({ ...x })) }
    overlayConnections(s2, lowerClone)
    storeArea(s2, lowerClone)
    placeAt(s2, lowerClone, 5, 5)
    const ptr3 = objectivePointer(s2)
    expect(ptr3?.cell).toEqual({ x: 2, y: 1 })
    expect(lowerClone.cells[1 * lowerClone.width + 2]!.link?.area).toBe('sm/sm_rhineburg_sewer')
  })

  it('audits all special_map settlement connections can actually open as link cells', () => {
    const broken: string[] = []
    const smWithStories = new Set(
      stories.flatMap((s) => s.nodes.filter((n) => n.at.where === 'special' && n.at.special_map).map((n) => n.at.special_map!)),
    )
    for (const [id, def] of Object.entries(specialMaps)) {
      if (!smWithStories.has(id)) continue
      for (const c of def.connections ?? []) {
        if (c.to.area.startsWith('sm/') || c.to.area.startsWith('dungeon/') || c.to.area.endsWith('/outskirts')) continue
        const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 42, birthplace: 'dawnlight' })
        for (const f of c.requires?.flags ?? []) setFlag(state, f)
        const base = settlementArea(c.to.area, true)
        if (!base) {
          broken.push(`${id} -> ${c.to.area} (${c.to.x},${c.to.y}): settlementArea missing`)
          continue
        }
        const before = base.cells[c.to.y * base.width + c.to.x]?.kind
        const clone: Area = { ...base, cells: base.cells.map((x) => ({ ...x })) }
        overlayConnections(state, clone)
        const after = clone.cells[c.to.y * clone.width + c.to.x]
        if (after?.kind !== 'link') {
          broken.push(`${id} -> ${c.to.area} (${c.to.x},${c.to.y}): cell was '${before}', failed to open as link`)
          continue
        }
        // 還要確認此入口格從街區的城門或一般道路實際可抵達（不會被封在雙層牆內）
        const startIdx = clone.cells.findIndex((x) => x.kind === 'gate' || x.kind === 'road' || x.kind === 'plaza' || x.kind === 'floor')
        if (startIdx >= 0) {
          const vis = reachableCellIndices(clone, [startIdx])
          if (!vis.has(c.to.y * clone.width + c.to.x)) {
            broken.push(`${id} -> ${c.to.area} (${c.to.x},${c.to.y}): link opened but unreachable from town floor`)
          }
        }
      }
    }
    expect(broken).toEqual([])
  })
})

import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  createCityDiorama,
  disposeSharedCityTextures,
  type DioramaTerrainCache,
} from '@/components/worldmap/cityDiorama'
import { createProceduralTerrain } from '@/components/worldmap/proceduralTerrain'
import { createStrategicMapCanvas } from '@/components/worldmap/strategicMapTexture'
import { isWorldAtlasCacheWarm, WorldAtlas3D } from '@/components/worldmap/worldAtlas3D'
import { WORLD_H, WORLD_W, type PlaceCategory } from '@/components/worldmap/worldMapData'
import { findSmoothPath, hasClearLine, isPointWalkable } from '@/engine/freeMove'
import {
  currentArea,
  enterLocation,
  move,
  outskirtsKey,
  standOn,
  type Area,
  type Cell,
  type CellKind,
} from '@/engine/grid'
import {
  expireAllSkirmishes,
  initializeWorldPopulation,
  peopleHere,
  syncTownNpcMovement,
  syncWorldNpcJourneysOnly,
} from '@/engine/population'
import {
  bypassRoadEncounter,
  DAILY_ROAD_EVENT_CHANCE,
  MAX_REGULAR_ROAD_POPUPS,
  MIN_ROAD_POPUP_CELL_GAP,
  peekNextRoadEncounter,
  ROAD_KEY,
  startJourney,
} from '@/engine/road'
import { newGame } from '@/engine/state'
import { shortestPath } from '@/engine/world'
import {
  MAX_WORLD_NPC_MEETINGS_PER_TRIP,
  MIN_WORLD_POPUP_CELL_GAP,
  seedWorldNpcJourneys,
} from '@/engine/worldNpcTravel'

/**
 * Lightweight non-allocating 2D context stub with real Uint8ClampedArray ImageData buffers,
 * allowing headless happy-dom benchmarks to execute full pixel-synthesis and furrow loops
 * in createStrategicMapCanvas & createDioramaGroundTexture.
 */
function withStubbedCanvas2D<T>(fn: () => T): T {
  const proto = HTMLCanvasElement.prototype
  const origGetContext = proto.getContext
  const noop = () => {}
  const gradStub = { addColorStop: noop }
  const patternStub = {}

  const makeCtx = (canvas: HTMLCanvasElement): CanvasRenderingContext2D =>
    ({
      canvas,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      font: '12px sans-serif',
      textAlign: 'start',
      textBaseline: 'alphabetic',
      shadowBlur: 0,
      shadowColor: 'transparent',
      save: noop,
      restore: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      arcTo: noop,
      ellipse: noop,
      rect: noop,
      roundRect: noop,
      fill: noop,
      stroke: noop,
      clip: noop,
      fillRect: noop,
      clearRect: noop,
      strokeRect: noop,
      fillText: noop,
      strokeText: noop,
      drawImage: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      transform: noop,
      setTransform: noop,
      resetTransform: noop,
      setLineDash: noop,
      getLineDash: () => [],
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: noop,
      createRadialGradient: () => gradStub,
      createLinearGradient: () => gradStub,
      createPattern: () => patternStub,
      measureText: (s: string) => ({ width: String(s).length * 8 }),
    }) as unknown as CanvasRenderingContext2D

  proto.getContext = function (this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
    if (contextId === '2d') return makeCtx(this)
    return (origGetContext as (id: string, ...rest: unknown[]) => unknown).call(this, contextId, ...args)
  } as typeof proto.getContext

  try {
    return fn()
  } finally {
    proto.getContext = origGetContext
  }
}

function buildComplexTownObstacleArea(width = 32, height = 24): Area {
  const walls = new Set<string>()
  const addRect = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          walls.add(`${x},${y}`)
        }
      }
    }
  }
  // Dense town blocks, courtyards, and staggered alleys forcing multi-turn A* + string pulling
  addRect(4, 2, 5, 6)
  addRect(4, 11, 5, 9)
  addRect(12, 4, 6, 7)
  addRect(12, 14, 6, 7)
  addRect(21, 2, 5, 8)
  addRect(21, 13, 5, 7)
  addRect(9, 8, 2, 5)
  addRect(18, 9, 2, 5)
  addRect(27, 6, 3, 11)

  const cells: Cell[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const kind: CellKind = walls.has(`${x},${y}`) ? 'wall' : 'floor'
      cells.push({ kind })
    }
  }
  return {
    key: `bench:settlement:${width}x${height}`,
    location: 'dawnlight',
    name: '基準街區',
    kind: 'settlement',
    width,
    height,
    cells,
    revealed: Array.from({ length: width * height }, (_, i) => i),
  }
}

describe('Round 2 Quantitative Performance & Regression Benchmark', () => {
  it('benchmarks WorldAtlas3D cold/warm open, 10k sampleRoad, setHighlightPath short-circuit, allowBuildDiorama guard, and CityDiorama + StrategicMapCanvas', () => {
    expect(WORLD_W).toBe(480)
    expect(WORLD_H).toBe(320)

    const startedCold = !isWorldAtlasCacheWarm()
    const tCold0 = performance.now()
    const coldAtlas = new WorldAtlas3D(4)
    const coldMs = performance.now() - tCold0

    let dawnlightNode = coldAtlas.nodeMap.get('dawnlight')!
    let rivervaleNode = coldAtlas.nodeMap.get('rivervale')!
    let sorielNode = coldAtlas.nodeMap.get('soriel')!
    let rhineburgNode = coldAtlas.nodeMap.get('rhineburg')!
    expect(coldAtlas.isReady()).toBe(true)
    coldAtlas.dispose()

    expect(isWorldAtlasCacheWarm()).toBe(true)

    const tWarm0 = performance.now()
    const warmAtlas = new WorldAtlas3D(4)
    const warmMs = performance.now() - tWarm0

    try {
      expect(warmAtlas.isReady()).toBe(true)
      if (startedCold) {
        expect(warmMs).toBeLessThan(coldMs)
      }

      dawnlightNode = warmAtlas.nodeMap.get('dawnlight')!
      rivervaleNode = warmAtlas.nodeMap.get('rivervale')!
      sorielNode = warmAtlas.nodeMap.get('soriel')!
      rhineburgNode = warmAtlas.nodeMap.get('rhineburg')!

      // 1) 10,000x sampleRoad lookups
      let checksum = 0
      const tRoad0 = performance.now()
      for (let i = 0; i < 10_000; i++) {
        const pt = warmAtlas.sampleRoad('dawnlight', 'soriel', (i % 1000) * 0.001)
        if (pt) checksum += pt.x + pt.y + pt.z
      }
      const sampleRoad10kMs = performance.now() - tRoad0
      expect(Number.isFinite(checksum)).toBe(true)
      expect(Math.abs(checksum)).toBeGreaterThan(1)
      expect(sampleRoad10kMs).toBeLessThan(50)

      // 2) setHighlightPath initial build vs 1,000x repeated identical route calls
      const route = shortestPath('dawnlight', 'rhineburg')
      expect(route).not.toBeNull()
      expect(route!.legs.length).toBeGreaterThanOrEqual(1)

      const tHlInit0 = performance.now()
      warmAtlas.setHighlightPath(route)
      const highlightInitMs = performance.now() - tHlInit0

      const tHlRep0 = performance.now()
      for (let i = 0; i < 1_000; i++) {
        warmAtlas.setHighlightPath(route)
      }
      const highlightRepeat1kMs = performance.now() - tHlRep0
      expect(highlightRepeat1kMs).toBeLessThan(5)

      // 3) allowBuildDiorama: false at L3 close-up (< 1ms, 0 new dioramas built)
      const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 1350)
      const allFilters: Record<PlaceCategory, boolean> = {
        capital: true,
        city: true,
        town: true,
        port: true,
        village: true,
        fort: true,
        dungeon: true,
      }
      cam.position.set(sorielNode.wx, 12, sorielNode.wz + 10)
      cam.lookAt(sorielNode.wx, 0.5, sorielNode.wz)
      cam.updateMatrixWorld()

      // Warm one L1 frame so camera/uniform baselines are initialized
      warmAtlas.update({
        dt: 0.016,
        tSec: 1.0,
        camera: cam,
        viewportW: 1280,
        viewportH: 720,
        camDistAtlas: 220,
        targetAtlasX: 0,
        targetAtlasZ: 0,
        hereNode: dawnlightNode,
        selectedNode: sorielNode,
        filters: allFilters,
        projectLabels: false,
        allowBuildDiorama: false,
      })

      const tGuard0 = performance.now()
      const snapGuarded = warmAtlas.update({
        dt: 0.016,
        tSec: 1.016,
        camera: cam,
        viewportW: 1280,
        viewportH: 720,
        camDistAtlas: 14,
        targetAtlasX: sorielNode.wx,
        targetAtlasZ: sorielNode.wz,
        hereNode: dawnlightNode,
        selectedNode: sorielNode,
        filters: allFilters,
        projectLabels: false,
        allowBuildDiorama: false,
      })
      const allowBuildFalseMs = performance.now() - tGuard0
      expect(snapGuarded.activeDioramaNode).toBeNull()
      expect(allowBuildFalseMs).toBeLessThan(1.0)

      // Confirm enabling allowBuildDiorama actually builds the L3 diorama
      const tL3Build0 = performance.now()
      const snapAllowed = warmAtlas.update({
        dt: 0.016,
        tSec: 1.032,
        camera: cam,
        viewportW: 1280,
        viewportH: 720,
        camDistAtlas: 14,
        targetAtlasX: sorielNode.wx,
        targetAtlasZ: sorielNode.wz,
        hereNode: dawnlightNode,
        selectedNode: sorielNode,
        filters: allFilters,
        projectLabels: false,
        allowBuildDiorama: true,
      })
      const sorielL3BuildMs = performance.now() - tL3Build0
      expect(snapAllowed.activeDioramaNode?.id).toBe('soriel')

      // 4) createCityDiorama with terrainCache (dawnlight & rivervale) + StrategicMapCanvas pixel synthesis
      const tTerrain0 = performance.now()
      const procTerrain = createProceduralTerrain(480, 320)
      const procTerrainMs = performance.now() - tTerrain0

      const terrainCache: DioramaTerrainCache = {
        gridX: 480,
        gridZ: 320,
        coastField: procTerrain.coastField,
        waterwayField: procTerrain.waterwayField,
      }

      const tDawnGeom0 = performance.now()
      const dawnGeom = createCityDiorama(dawnlightNode, [0.4, 2.5, 4.4], terrainCache)
      const dawnGeomMs = performance.now() - tDawnGeom0
      dawnGeom.dispose()

      const tRivGeom0 = performance.now()
      const rivGeom = createCityDiorama(rivervaleNode, [0.15, 3.25], terrainCache)
      const rivGeomMs = performance.now() - tRivGeom0
      rivGeom.dispose()

      const canvasTimings = withStubbedCanvas2D(() => {
        try {
          const tDawnFull0 = performance.now()
          const dawnFull = createCityDiorama(dawnlightNode, [0.4, 2.5, 4.4], terrainCache)
          const dawnFullMs = performance.now() - tDawnFull0
          dawnFull.dispose()

          const tRivFull0 = performance.now()
          const rivFull = createCityDiorama(rivervaleNode, [0.15, 3.25], terrainCache)
          const rivFullMs = performance.now() - tRivFull0
          rivFull.dispose()

          const roadPaths = new Map<string, readonly { x: number; z: number }[]>([
            [
              'dawnlight--soriel',
              [
                { x: dawnlightNode.wx, z: dawnlightNode.wz },
                { x: (dawnlightNode.wx + sorielNode.wx) * 0.5, z: (dawnlightNode.wz + sorielNode.wz) * 0.5 },
                { x: sorielNode.wx, z: sorielNode.wz },
              ],
            ],
            [
              'soriel--rhineburg',
              [
                { x: sorielNode.wx, z: sorielNode.wz },
                { x: rhineburgNode.wx, z: rhineburgNode.wz },
              ],
            ],
          ])
          const tMap0 = performance.now()
          const mapCanvas = createStrategicMapCanvas({
            gridX: 480,
            gridZ: 320,
            heights: procTerrain.heights,
            baseColors: procTerrain.colors,
            coastField: procTerrain.coastField,
            waterwayField: procTerrain.waterwayField,
            nodes: warmAtlas.nodes,
            roadPaths,
          })
          const strategicCanvasMs = performance.now() - tMap0
          expect(mapCanvas).not.toBeNull()
          return { dawnFullMs, rivFullMs, strategicCanvasMs }
        } finally {
          disposeSharedCityTextures()
        }
      })

      console.info(
        [
          `[BENCH:Atlas] startedCold=${startedCold}`,
          `coldBuild=${coldMs.toFixed(2)}ms`,
          `warmReopen=${warmMs.toFixed(2)}ms`,
          `procTerrain480x320=${procTerrainMs.toFixed(2)}ms`,
          `strategicCanvas2048x1365=${canvasTimings.strategicCanvasMs.toFixed(2)}ms`,
          `sampleRoad10k=${sampleRoad10kMs.toFixed(3)}ms`,
          `highlightInit=${highlightInitMs.toFixed(3)}ms`,
          `highlightRepeat1k=${highlightRepeat1kMs.toFixed(3)}ms`,
          `allowBuildFalseL3=${allowBuildFalseMs.toFixed(4)}ms`,
          `sorielL3Update=${sorielL3BuildMs.toFixed(2)}ms`,
          `dioramaDawnlight(geom=${dawnGeomMs.toFixed(2)}ms,full2D=${canvasTimings.dawnFullMs.toFixed(2)}ms)`,
          `dioramaRivervale(geom=${rivGeomMs.toFixed(2)}ms,full2D=${canvasTimings.rivFullMs.toFixed(2)}ms)`,
        ].join(' | '),
      )
    } finally {
      warmAtlas.dispose()
      disposeSharedCityTextures()
    }
  })

  it('benchmarks population.peopleHere, syncTownNpcMovement (1-min tick), syncWorldNpcJourneysOnly (< 1ms), and expireAllSkirmishes (1,000x < 2ms)', () => {
    const state = newGame({
      name: '基準測試者',
      race: 'human',
      classId: 'fighter',
      seed: 2026,
      birthplace: 'dawnlight',
    })
    enterLocation(state)
    state.money_cc = 5000
    initializeWorldPopulation(state)
    const seededJourneys = seedWorldNpcJourneys(state, 20)
    expect(seededJourneys).toBeGreaterThan(0)

    // Warm up initial town movement & indices
    syncTownNpcMovement(state)
    const initialHere = peopleHere(state)
    expect(initialHere.length).toBeGreaterThan(0)

    // 1) peopleHere 50x calls
    let totalHereCount = 0
    const tHere0 = performance.now()
    for (let i = 0; i < 50; i++) {
      totalHereCount += peopleHere(state).length
    }
    const peopleHere50Ms = performance.now() - tHere0
    const peopleHereAvgMs = peopleHere50Ms / 50
    expect(totalHereCount).toBeGreaterThan(0)

    // 2) syncTownNpcMovement 20 consecutive 1-minute ticks
    const tTown0 = performance.now()
    for (let i = 0; i < 20; i++) {
      state.time.minute = (state.time.minute ?? 0) + 1
      if (state.time.minute >= 60) {
        state.time.minute -= 60
        state.time.hour = (state.time.hour ?? 8) + 1
      }
      syncTownNpcMovement(state)
    }
    const syncTown20Ms = performance.now() - tTown0
    const syncTownAvgMs = syncTown20Ms / 20

    // 3) Attach active future skirmishes in a wild outskirts area & benchmark 1,000x expireAllSkirmishes (< 2ms!)
    const wildKey = outskirtsKey('dawnlight')
    const sampleAllyId = Object.keys(state.npcs ?? {})[0] ?? 'npc_bench'
    state.areas ??= {}
    state.areas[wildKey] = {
      key: wildKey,
      location: 'dawnlight',
      name: '晨光鎮近郊',
      kind: 'wild',
      width: 12,
      height: 12,
      day: state.time.day,
      cells: Array.from({ length: 144 }, (_, idx) =>
        idx === 15
          ? {
              kind: 'encounter',
              group: [['goblin', 3]],
              skirmish: {
                allies: [sampleAllyId],
                expiresAt: { day: state.time.day + 2, hour: 12, minute: 0 },
              },
            }
          : { kind: 'floor' },
      ),
      revealed: [],
    }

    // Prime expiry cache once, then measure 1,000 ticks before expiry (including first prime inside or separate)
    const tSkirmish0 = performance.now()
    let expiredTotal = 0
    for (let i = 0; i < 1_000; i++) {
      expiredTotal += expireAllSkirmishes(state)
    }
    const expire1kMs = performance.now() - tSkirmish0
    expect(expiredTotal).toBe(0)
    expect(expire1kMs).toBeLessThan(2.0)

    // 4) Start a road journey and benchmark syncWorldNpcJourneysOnly (1-minute road tick, must be < 1ms!)
    standOn(state, 'gate')
    expect(startJourney(state, 'soriel')).toBeUndefined()
    seedWorldNpcJourneys(state, 20)
    expect(Object.keys(state.npcJourneys ?? {}).length).toBeGreaterThan(0)

    // Single cold 1-minute road tick
    state.time.minute = ((state.time.minute ?? 0) + 1) % 60
    const tRoadSingle0 = performance.now()
    syncWorldNpcJourneysOnly(state)
    const roadSingleTickMs = performance.now() - tRoadSingle0
    expect(roadSingleTickMs).toBeLessThan(1.0)

    // 100 consecutive 1-minute road ticks
    const tRoad100_0 = performance.now()
    for (let i = 0; i < 100; i++) {
      state.time.minute = (state.time.minute ?? 0) + 1
      if (state.time.minute >= 60) {
        state.time.minute -= 60
        state.time.hour = ((state.time.hour ?? 8) + 1) % 24
        if (state.time.hour === 0) state.time.day += 1
      }
      syncWorldNpcJourneysOnly(state)
    }
    const road100TicksMs = performance.now() - tRoad100_0
    const roadAvgTickMs = road100TicksMs / 100
    expect(roadAvgTickMs).toBeLessThan(1.0)

    console.info(
      [
        `[BENCH:Population] journeys=${Object.keys(state.npcJourneys ?? {}).length}`,
        `peopleHere50=${peopleHere50Ms.toFixed(3)}ms (${peopleHereAvgMs.toFixed(4)}ms/call)`,
        `syncTown20=${syncTown20Ms.toFixed(2)}ms (${syncTownAvgMs.toFixed(3)}ms/tick)`,
        `syncRoadSingle=${roadSingleTickMs.toFixed(4)}ms`,
        `syncRoad100=${road100TicksMs.toFixed(3)}ms (${roadAvgTickMs.toFixed(4)}ms/tick)`,
        `expireAllSkirmishes1000=${expire1kMs.toFixed(3)}ms`,
      ].join(' | '),
    )
  })

  it('benchmarks 200x pooled zero-GC A* findSmoothPath calls across obstacle-dense town blocks', () => {
    const area = buildComplexTownObstacleArea(32, 24)
    const endpoints: [ { x: number; y: number }, { x: number; y: number } ][] = [
      [{ x: 1.5, y: 1.5 }, { x: 30.5, y: 22.5 }],
      [{ x: 1.5, y: 22.5 }, { x: 30.5, y: 1.5 }],
      [{ x: 2.5, y: 12.5 }, { x: 26.5, y: 12.5 }],
      [{ x: 10.5, y: 2.5 }, { x: 20.5, y: 21.5 }],
      [{ x: 19.5, y: 2.5 }, { x: 2.5, y: 18.5 }],
      [{ x: 3.5, y: 9.5 }, { x: 25.5, y: 11.5 }],
      [{ x: 10.5, y: 21.5 }, { x: 26.5, y: 3.5 }],
      [{ x: 1.5, y: 6.5 }, { x: 30.5, y: 17.5 }],
      [{ x: 11.5, y: 12.5 }, { x: 30.5, y: 11.5 }],
      [{ x: 2.5, y: 2.5 }, { x: 19.5, y: 21.5 }],
    ]

    for (const [from, to] of endpoints) {
      expect(isPointWalkable(area, from.x, from.y)).toBe(true)
      expect(isPointWalkable(area, to.x, to.y)).toBe(true)
    }

    let totalWaypoints = 0
    const paths: ({ x: number; y: number }[] | null)[] = new Array(200)

    const tAStar0 = performance.now()
    for (let i = 0; i < 200; i++) {
      const [from, to] = endpoints[i % endpoints.length]!
      const p = findSmoothPath(area, from, to)
      paths[i] = p
      if (p) totalWaypoints += p.length
    }
    const astar200Ms = performance.now() - tAStar0

    // Validate path correctness and multi-corner routing outside timed loop
    for (let i = 0; i < endpoints.length; i++) {
      const [from, to] = endpoints[i]!
      const p = paths[i]
      expect(p).not.toBeNull()
      expect(p!.length).toBeGreaterThan(1)
      let prev = from
      for (const wp of p!) {
        expect(hasClearLine(area, prev, wp)).toBe(true)
        prev = wp
      }
      expect(prev.x).toBeCloseTo(to.x, 4)
      expect(prev.y).toBeCloseTo(to.y, 4)
    }
    expect(astar200Ms).toBeLessThan(150)

    console.info(
      `[BENCH:FreeMove] findSmoothPath200=${astar200Ms.toFixed(2)}ms (${(astar200Ms / 200).toFixed(4)}ms/call) | avgWaypoints=${(totalWaypoints / 200).toFixed(2)}`,
    )
  })

  it('verifies road popup probability (4%/day), >=3-cell spacing, and per-trip caps across 200 simulated multi-day journeys', () => {
    expect(DAILY_ROAD_EVENT_CHANCE).toBe(0.04)
    expect(MIN_ROAD_POPUP_CELL_GAP).toBe(3)
    expect(MIN_WORLD_POPUP_CELL_GAP).toBe(3)
    expect(MAX_REGULAR_ROAD_POPUPS).toBe(2)
    expect(MAX_WORLD_NPC_MEETINGS_PER_TRIP).toBe(1)

    const routePairs: [string, string][] = [
      ['soriel', 'rhineburg'],
      ['dawnlight', 'albena'],
      ['soriel', 'snowridge'],
      ['rhineburg', 'silvermoon'],
    ]

    const tSim0 = performance.now()
    let totalTrips = 0
    let totalDayCells = 0
    let prerolledEventOrCombatCells = 0
    let totalRightDockPopups = 0
    let totalRegularPopups = 0
    let totalNpcMeetingPopups = 0
    let totalMandatoryStoryPopups = 0
    let minObservedNonMandatoryGap = Infinity
    let totalStartMs = 0
    let totalStepsMs = 0
    let fullArriveCount = 0
    let totalArriveMs = 0

    // Use 4 persistent traveler states (one per route pair, seeded with nearby rosters + world NPC journeys)
    // and march back-and-forth across 200 multi-day journeys without 200x multi-MB JSON cloning overhead.
    const routeStates = routePairs.map(([origin, dest], idx) => {
      const s = newGame({
        name: `旅途統計者${idx + 1}`,
        race: 'human',
        classId: 'fighter',
        seed: 1009 + idx * 7919,
        birthplace: origin,
      })
      enterLocation(s)
      standOn(s, 'gate')
      s.money_cc = 500_000
      s.inventory.push({ name: '乾糧', qty: 500 })
      if (s.guild) s.guild.rank = 'E'
      seedWorldNpcJourneys(s, 16)
      return { state: s, a: origin, b: dest, forward: true }
    })

    for (let tripIdx = 0; tripIdx < 200; tripIdx++) {
      const slot = routeStates[tripIdx % routeStates.length]!
      const state = slot.state
      const origin = state.location
      const dest = origin === slot.a ? slot.b : slot.a
      slot.forward = !slot.forward

      standOn(state, 'gate')
      state.money_cc = 500_000
      if (state.pendingMasterEvent) delete state.pendingMasterEvent
      if (state.worldNews) {
        state.worldNews.activeEvents = []
        state.worldNews.lastSettledMonth = Math.floor((state.time.day + 60) / 30)
      }
      if (( tripIdx & 7 ) === 0) seedWorldNpcJourneys(state, 16)

      const tStart0 = performance.now()
      const blocked = startJourney(state, dest)
      totalStartMs += performance.now() - tStart0
      expect(blocked).toBeUndefined()

      const roadArea = state.areas![ROAD_KEY]!
      for (const c of roadArea.cells) {
        if (!c.road || c.road.hours <= 0) continue
        totalDayCells++
        if (
          c.kind === 'encounter' ||
          (c.kind === 'event' &&
            c.event &&
            (c.event.tier === 'auto' || c.event.tier === 'normal' || c.event.tier === 'advanced'))
        ) {
          prerolledEventOrCombatCells++
        }
      }

      let tripRegularPopups = 0
      let tripNpcMeetings = 0
      const nonMandatoryPopupCells: number[] = []

      const runFullArrival = tripIdx < 12
      for (let guard = 0; guard < 120 && state.road; guard++) {
        const curArea = state.areas![ROAD_KEY]!
        const nextX = (state.position?.x ?? 0) + 1
        const nextCell = curArea.cells[nextX]
        if (!runFullArrival && nextCell?.kind === 'arrive') {
          delete state.road
          delete state.roadEvent
          state.location = dest
          enterLocation(state)
          standOn(state, 'gate')
          break
        }

        const tStep0 = performance.now()
        const scout = peekNextRoadEncounter(state)
        if (scout) {
          totalRightDockPopups++
          if (scout.npcMeeting) {
            tripNpcMeetings++
            totalNpcMeetingPopups++
            nonMandatoryPopupCells.push(scout.cellIndex)
          } else if (scout.category === 'special') {
            totalMandatoryStoryPopups++
          } else {
            tripRegularPopups++
            totalRegularPopups++
            nonMandatoryPopupCells.push(scout.cellIndex)
          }
          const res = bypassRoadEncounter(state, 'timeout')
          const dtStep = performance.now() - tStep0
          if (res.report?.kind === 'travel') {
            totalArriveMs += dtStep
            fullArriveCount++
            break
          }
          totalStepsMs += dtStep
          continue
        }

        const step = move(state, 1, 0)
        const dtStep = performance.now() - tStep0
        if (step.report?.kind === 'travel') {
          totalArriveMs += dtStep
          fullArriveCount++
          break
        }
        totalStepsMs += dtStep
      }

      expect(state.road).toBeUndefined()
      expect(state.location).toBe(dest)
      expect(tripRegularPopups).toBeLessThanOrEqual(MAX_REGULAR_ROAD_POPUPS)
      expect(tripNpcMeetings).toBeLessThanOrEqual(MAX_WORLD_NPC_MEETINGS_PER_TRIP)

      for (let k = 1; k < nonMandatoryPopupCells.length; k++) {
        const gap = nonMandatoryPopupCells[k]! - nonMandatoryPopupCells[k - 1]!
        if (gap < minObservedNonMandatoryGap) minObservedNonMandatoryGap = gap
        expect(
          gap,
          `Trip #${tripIdx} (${origin}->${dest}) popup cells [${nonMandatoryPopupCells.join(', ')}] violated >=3 spacing`,
        ).toBeGreaterThanOrEqual(MIN_ROAD_POPUP_CELL_GAP)
      }

      totalTrips++
    }

    const simMs = performance.now() - tSim0
    const empiricalDailyRate = prerolledEventOrCombatCells / Math.max(1, totalDayCells)
    const avgPopupsPerTrip = totalRightDockPopups / totalTrips
    const avgRegularPerTrip = totalRegularPopups / totalTrips
    const avgNpcMeetPerTrip = totalNpcMeetingPopups / totalTrips

    expect(totalTrips).toBe(200)
    // With DAILY_ROAD_EVENT_CHANCE = 0.04 (slightly modulated by caps / world modifiers), empirical rate stays tightly around ~3% - 5.5%
    expect(empiricalDailyRate).toBeGreaterThan(0.018)
    expect(empiricalDailyRate).toBeLessThan(0.065)

    console.info(
      [
        `[BENCH:Road200] simTime=${simMs.toFixed(1)}ms (start200=${totalStartMs.toFixed(1)}ms, steps=${totalStepsMs.toFixed(1)}ms, arrive12=${totalArriveMs.toFixed(1)}ms [${(totalArriveMs / Math.max(1, fullArriveCount)).toFixed(2)}ms/arrival])`,
        `dayCells=${totalDayCells} (avg ${(totalDayCells / totalTrips).toFixed(2)}d/trip)`,
        `empiricalDailyRollRate=${(empiricalDailyRate * 100).toFixed(2)}% (target <=4.00%)`,
        `avgTotalPopups=${avgPopupsPerTrip.toFixed(3)}/trip`,
        `avgRegularPopups=${avgRegularPerTrip.toFixed(3)}/trip`,
        `avgNpcMeetings=${avgNpcMeetPerTrip.toFixed(3)}/trip`,
        `storyPopups=${totalMandatoryStoryPopups}`,
        `minObservedGap=${Number.isFinite(minObservedNonMandatoryGap) ? minObservedNonMandatoryGap : 'N/A (<=1 popup/trip)'}`,
      ].join(' | '),
    )
  })
})

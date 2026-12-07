import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { WORLD_H, WORLD_W, type PlaceCategory } from '@/components/worldmap/worldMapData'
import { isWorldAtlasCacheWarm, WorldAtlas3D } from '@/components/worldmap/worldAtlas3D'

describe('WorldAtlas3D 3.2x scaled world, 3-tier LOD, East Sea islands, and road network', () => {
  it('scales world dimensions to 480x320 while keeping human-scale cities widely separated, preserves 4 East Sea islands, and drives L1/L2/L3 LOD', () => {
    expect(WORLD_W).toBe(480)
    expect(WORLD_H).toBe(320)

    const tCold0 = performance.now()
    const atlas = new WorldAtlas3D(4)
    const coldMs = performance.now() - tCold0
    console.info(`WorldAtlas3D cold build: ${coldMs.toFixed(1)}ms`)
    try {
      expect(atlas.isReady()).toBe(true)

      // 1. All settlements and non-undersea dungeons sit on dry land
      for (const n of atlas.nodes) {
        if (n.id !== 'canglue' && n.profile.layout !== 'undersea_dome') {
          expect(atlas.isWater(n.wx, n.wz), `${n.id} (${n.name}) should sit on dry land`).toBe(false)
          expect(atlas.sampleHeight(n.wx, n.wz), `${n.id} height`).toBeGreaterThan(0.1)
        }
      }

      // 2. Vast inter-city separation while cities keep compact human-scale footprints (capital wall radius ~3.5)
      const soriel = atlas.nodeMap.get('soriel')!
      const dawnlight = atlas.nodeMap.get('dawnlight')!
      const rhineburg = atlas.nodeMap.get('rhineburg')!
      const sorielToDawnlight = Math.hypot(soriel.wx - dawnlight.wx, soriel.wz - dawnlight.wz)
      const sorielToRhineburg = Math.hypot(soriel.wx - rhineburg.wx, soriel.wz - rhineburg.wz)
      expect(sorielToDawnlight).toBeGreaterThan(32)
      expect(sorielToRhineburg).toBeGreaterThan(48)

      // Every dungeon maintains generous wilderness clearance from settlement walls
      const settlements = atlas.nodes.filter((n) => n.category !== 'dungeon')
      const dungeons = atlas.nodes.filter((n) => n.category === 'dungeon')
      for (const d of dungeons) {
        for (const s of settlements) {
          const dist = Math.hypot(d.wx - s.wx, d.wz - s.wz)
          expect(dist, `${d.id} <-> ${s.id} clearance`).toBeGreaterThan(10.5)
        }
      }

      const th = atlas.nodeMap.get('tidehaven')!
      const cy = atlas.nodeMap.get('canglue')!
      const sk = atlas.nodeMap.get('skull_isle')!
      const cb = atlas.nodeMap.get('coral_bay')!
      const tf = atlas.nodeMap.get('tidefall_cave')!
      const qz = atlas.nodeMap.get('quanzhou')!

      // 3. Open sea channels strictly separate the 4 distinct islands and mainland Quanzhou
      const hasSeaBetween = (a: { wx: number; wz: number }, b: { wx: number; wz: number }) => {
        for (let i = 1; i < 24; i++) {
          const t = i / 24
          if (atlas.isWater(a.wx + (b.wx - a.wx) * t, a.wz + (b.wz - a.wz) * t)) return true
        }
        return false
      }
      expect(hasSeaBetween(th, cy), 'Tidehaven <-> Cangyue channel').toBe(true)
      expect(hasSeaBetween(th, sk), 'Tidehaven <-> Skull Isle channel').toBe(true)
      expect(hasSeaBetween(th, cb), 'Tidehaven <-> Coral Bay channel').toBe(true)
      expect(hasSeaBetween(sk, cb), 'Skull Isle <-> Coral Bay channel').toBe(true)
      expect(hasSeaBetween(cb, qz), 'Coral Bay <-> Quanzhou strait').toBe(true)
      expect(hasSeaBetween(cy, cb), 'Cangyue <-> Coral Bay channel').toBe(true)

      // 4. Coral Bay and Tidefall Cave share the same island (continuous land bridge between them)
      for (let i = 0; i <= 14; i++) {
        const t = i / 14
        const x = cb.wx + (tf.wx - cb.wx) * t
        const z = cb.wz + (tf.wz - cb.wz) * t
        expect(atlas.isWater(x, z), `Coral Bay <-> Tidefall isthmus at t=${t.toFixed(2)}`).toBe(false)
      }

      // 5. Tidehaven sits on the EASTERN BAY EDGE of its large island (ocean immediately east, vast landmass to the west)
      expect(atlas.isWater(th.wx + 1.5, th.wz), 'Ocean bay immediately east of Tidehaven').toBe(true)
      expect(atlas.isWater(th.wx - 3.0, th.wz), 'Island interior west of Tidehaven (-3.0)').toBe(false)
      expect(atlas.isWater(th.wx - 12.0, th.wz), 'Island interior west of Tidehaven (-12.0)').toBe(false)
      expect(atlas.isWater(th.wx - 28.0, th.wz), 'Large island western headland (-28.0)').toBe(false)

      // 6. Zero unreachable land routes across both continents
      expect(atlas.unreachableRoads, `Unreachable land routes: ${atlas.unreachableRoads.join(', ')}`).toEqual([])

      // 7. 3-Tier progressive LOD transitions (L1 strategic -> L2 regional -> L3 city street diorama)
      const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 1350)
      const allFilters: Record<PlaceCategory, boolean> = {
        capital: true, city: true, town: true, port: true, village: true, fort: true, dungeon: true,
      }
      cam.position.set(0, 310, 220)
      cam.lookAt(0, 0, 0)
      cam.updateMatrixWorld()
      const snapL1 = atlas.update({
        dt: 0.016, tSec: 1.0, camera: cam, viewportW: 1280, viewportH: 720,
        camDistAtlas: 380, targetAtlasX: 0, targetAtlasZ: 0,
        hereNode: dawnlight, selectedNode: dawnlight, filters: allFilters,
      })
      expect(snapL1.activeDioramaNode).toBeNull()
      expect(snapL1.screenLabels.some((l) => l.cat === 'village' && !l.isHere && !l.isSelected)).toBe(false)

      const snapL2 = atlas.update({
        dt: 0.016, tSec: 1.5, camera: cam, viewportW: 1280, viewportH: 720,
        camDistAtlas: 110, targetAtlasX: soriel.wx, targetAtlasZ: soriel.wz,
        hereNode: dawnlight, selectedNode: soriel, filters: allFilters,
      })
      expect(snapL2.activeDioramaNode).toBeNull()
      expect(snapL2.screenLabels.some((l) => l.cat === 'village' || l.cat === 'dungeon')).toBe(true)

      const snapL3 = atlas.update({
        dt: 0.016, tSec: 2.0, camera: cam, viewportW: 1280, viewportH: 720,
        camDistAtlas: 14, targetAtlasX: soriel.wx, targetAtlasZ: soriel.wz,
        hereNode: dawnlight, selectedNode: soriel, filters: allFilters,
      })
      expect(snapL3.activeDioramaNode?.id).toBe('soriel')
    } finally {
      atlas.dispose()
    }

    // 8. Static cache makes subsequent WorldAtlas3D opens near-instant while preserving identical terrain/roads
    expect(isWorldAtlasCacheWarm()).toBe(true)
    const tWarm0 = performance.now()
    const warmAtlas = new WorldAtlas3D(4)
    const warmMs = performance.now() - tWarm0
    console.info(`WorldAtlas3D warm reopen: ${warmMs.toFixed(1)}ms`)
    try {
      expect(warmAtlas.isReady()).toBe(true)
      expect(warmAtlas.unreachableRoads).toEqual([])
      expect(warmMs).toBeLessThan(coldMs)
    } finally {
      warmAtlas.dispose()
    }
  })
})

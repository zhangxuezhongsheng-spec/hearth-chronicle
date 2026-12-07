import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { buildWorldGraph, type WorldRoute3D } from '@/components/worldmap/worldMapData'
import { createWorldRoadMeshes } from '@/components/worldmap/worldRoadMeshes'

describe('world road meshes', () => {
  it('builds the real graph without treating sea, dive or underground as roads', () => {
    const { routes } = buildWorldGraph()
    const height = vi.fn((x: number, z: number) => x * 0.01 + z * 0.02)
    const result = createWorldRoadMeshes(routes.filter(r => r.mode === 'sea' || r.mode === 'dive' || r.mode === 'underground'), { sampleHeight: height })
    expect(result.group.children).toHaveLength(0)
    expect(height).not.toHaveBeenCalled()
    result.dispose()
    const surface = createWorldRoadMeshes(routes, { sampleHeight: height })
    expect(surface.group.getObjectByName('road-surfaces')).toBeTruthy()
    expect(surface.group.children.length).toBeLessThanOrEqual(3)
    surface.dispose()
  })

  it('chooses a deterministic bend around water and leaves long crossings unbuilt', () => {
    const route = { id: 'road-a', mode: 'road', a: { wx: 0, wz: 0 }, b: { wx: 10, wz: 0 } } as WorldRoute3D
    const options = { sampleHeight: () => 1, spacing: 0.25, isWater: (x: number, z: number) => x > 4 && x < 6 && z < 0.6 }
    const first = createWorldRoadMeshes([route], options)
    const second = createWorldRoadMeshes([route], options)
    const mesh = first.group.getObjectByName('road-surfaces') as THREE.Mesh
    const same = second.group.getObjectByName('road-surfaces') as THREE.Mesh
    expect(Array.from(mesh.geometry.getAttribute('position').array)).toEqual(Array.from(same.geometry.getAttribute('position').array))
    expect(first.group.getObjectByName('road-bridges')).toBeUndefined()
    const positions = mesh.geometry.getAttribute('position')
    expect(Math.max(...Array.from({ length: positions.count }, (_, i) => positions.getZ(i)))).toBeGreaterThan(0.6)
    first.dispose(); second.dispose()
    const crossing = createWorldRoadMeshes([route], { ...options, isWater: x => x > 3 && x < 7 })
    expect(crossing.group.getObjectByName('road-bridges')).toBeUndefined()
    expect(crossing.unreachable).toEqual(['road-a'])
    expect(crossing.paths.has('road-a')).toBe(false)
    crossing.dispose()
    const detour = createWorldRoadMeshes([route], { ...options, isWater: (x, z) => x > 3 && x < 7 && Math.abs(z) < 5 })
    expect(detour.unreachable).toEqual([])
    const detourMesh = detour.group.getObjectByName('road-surfaces') as THREE.Mesh
    const pos = detourMesh.geometry.getAttribute('position')
    expect(Math.max(...Array.from({ length: pos.count }, (_, i) => Math.abs(pos.getZ(i))))).toBeGreaterThanOrEqual(5)
    detour.dispose()
  })

  it('keeps endpoints and terrain elevations and disposes geometry once', () => {
    const route = { id: 'ordered', mode: 'road', a: { wx: 0, wz: 0 }, b: { wx: 2, wz: 0 } } as WorldRoute3D
    const handle = createWorldRoadMeshes([route], { sampleHeight: x => x, spacing: 1 })
    const mesh = handle.group.getObjectByName('road-surfaces') as THREE.Mesh
    expect(mesh).toBeTruthy()
    const p = mesh.geometry.getAttribute('position')
    const line = handle.paths.get('ordered')!
    expect(line[0]).toEqual({ x: 0, z: 0 })
    expect(line[line.length - 1]!.x).toBeCloseTo(2)
    expect(line[line.length - 1]!.z).toBeCloseTo(0)
    for (let i = 0; i < line.length - 1; i++) {
      expect((p.getX(i * 6) + p.getX(i * 6 + 1)) / 2).toBeCloseTo(line[i]!.x)
      expect((p.getZ(i * 6) + p.getZ(i * 6 + 1)) / 2).toBeCloseTo(line[i]!.z)
    }
    const vertices = Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)])
    const pairs = [[0, 1], [4, 5]].map(([a, b]) => [(vertices[a!]![0]! + vertices[b!]![0]!) / 2, (vertices[a!]![2]! + vertices[b!]![2]!) / 2])
    expect(pairs[0]![0]).toBeCloseTo(0)
    expect(pairs[0]![1]).toBeCloseTo(0)
    expect(vertices.some(v => v[1]! > 1)).toBe(true)
    const dispose = vi.spyOn(mesh.geometry, 'dispose')
    handle.dispose()
    handle.dispose()
    expect(dispose).toHaveBeenCalledTimes(1)
  })
})

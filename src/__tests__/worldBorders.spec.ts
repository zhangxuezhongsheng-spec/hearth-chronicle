import { describe, expect, it } from 'vitest'
import overview from '../../assets/map/world-overview.json'
import { geography } from '@/engine/data'
import {
  borderPointsToSvgPath,
  REALM_BY_ID,
  realmAtPixel,
  smoothBorderPoints,
  WORLD_BORDER_SEGMENTS,
  WORLD_REALMS,
} from '@/components/worldmap/worldBorders'

describe('World Borders & 12 Realms (elondia.worldbook.json)', () => {
  it('defines all 12 independent worldbook realms with valid polygons and labels', () => {
    const ids = new Set(WORLD_REALMS.map((r) => r.id))
    const expected = [
      'dwarf_clans',
      'wild_tribes',
      'elf_court',
      'rhine_empire',
      'holy_ring',
      'dawn_kingdom',
      'aude_federation',
      'demon_council',
      'seven_tides',
      'four_seasons',
      'tidan_khanate',
      'yanye_court',
    ]
    for (const id of expected) {
      expect(ids.has(id), `missing realm ${id}`).toBe(true)
      const r = REALM_BY_ID.get(id)!
      expect(r.polygon.length).toBeGreaterThanOrEqual(6)
      expect(r.color).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })

  it('places every faction-aligned settlement inside its canonical realm polygon', () => {
    const places = overview.places as Record<string, [number, number]>
    const checked: string[] = []
    for (const loc of geography.locations) {
      if (!loc.faction || !REALM_BY_ID.has(loc.faction)) continue
      const coord = places[loc.id]
      if (!coord) continue
      const found = realmAtPixel(coord[0], coord[1])
      expect(found?.id, `${loc.id} (${loc.name}) at [${coord[0]}, ${coord[1]}] should belong to ${loc.faction}`).toBe(loc.faction)
      checked.push(loc.id)
    }
    expect(checked.length).toBeGreaterThanOrEqual(29)
  })

  it('places Rivervale right on the Rhine Empire – Dawn Kingdom border valley', () => {
    const places = overview.places as Record<string, [number, number]>
    const rv = places.rivervale!
    const seg = WORLD_BORDER_SEGMENTS.find((s) => s.id === 'rhine_dawn')!
    expect(seg).toBeTruthy()
    const pts = smoothBorderPoints(seg.points, false, 8)
    const minDist = Math.min(...pts.map(([x, y]) => Math.hypot(x - rv[0], y - rv[1])))
    expect(minDist).toBeLessThan(2.0)
  })

  it('has valid realm references and SVG paths for every border segment', () => {
    for (const seg of WORLD_BORDER_SEGMENTS) {
      if (seg.leftRealm) expect(REALM_BY_ID.has(seg.leftRealm), `bad leftRealm ${seg.leftRealm}`).toBe(true)
      if (seg.rightRealm) expect(REALM_BY_ID.has(seg.rightRealm), `bad rightRealm ${seg.rightRealm}`).toBe(true)
      const d = borderPointsToSvgPath(seg.points, !!seg.closed)
      expect(d.startsWith('M')).toBe(true)
      if (seg.closed) expect(d.endsWith('Z')).toBe(true)
    }
  })
})

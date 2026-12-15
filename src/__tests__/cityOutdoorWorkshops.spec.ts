import { describe, expect, it } from 'vitest'
import { advanceTime, migrate, newGame } from '@/engine/state'
import { currentArea, currentFacilityKind, getArea, placeAt, settlementBlocks, walkable } from '@/engine/grid'
import { locationById } from '@/engine/data'
import { arrive } from '@/engine/travel'
import { ensureRoster, peopleHere, syncTownNpcMovement } from '@/engine/population'
import { isStationedNpc } from '@/engine/npcProfessions'
import { facilityKindOfNpc, prebuildTradeStaff, shopTypeOfNpc } from '@/engine/trade'
import { buyFromSpecialtyFoodNpc, sellToSpecialtyFoodNpc } from '@/engine/vegetableMarket'

function assertConnected(area: ReturnType<typeof getArea>, startIdx: number) {
  expect(startIdx, `${area.key} start`).toBeGreaterThanOrEqual(0)
  const w = area.width
  const seen = new Set<number>([startIdx])
  for (const i of seen) {
    const x = i % w
    const y = Math.floor(i / w)
    const nbrs: number[] = []
    if (x > 0) nbrs.push(i - 1)
    if (x + 1 < w) nbrs.push(i + 1)
    if (y > 0) nbrs.push(i - w)
    if (y + 1 < area.height) nbrs.push(i + w)
    for (const j of nbrs) {
      if (walkable(area.cells[j])) seen.add(j)
    }
  }
  const isolated = area.cells.flatMap((c, i) => (walkable(c) && !seen.has(i) ? [[i % w, Math.floor(i / w), c.kind]] : []))
  expect(isolated, `${area.key} isolated walkable tiles`).toEqual([])
}

describe('All 2.5D cities outdoor street workshops & unified NPC schedules', () => {
  it('serves outdoor workshops directly across Dawnlight, Soriel, Rhineburg and Novice Village with full connectivity', () => {
    const cases: Array<{
      loc: string
      area: string
      bays: Array<{ x: number; y: number; kind: string }>
      openWalkables?: Array<[number, number]>
      chests?: Array<[number, number]>
    }> = [
      {
        loc: 'dawnlight',
        area: 'dawnlight/gate',
        bays: [
          { x: 4, y: 26, kind: 'smithy' },
          { x: 11, y: 28, kind: 'shop' },
          { x: 21, y: 19, kind: 'apothecary' },
          { x: 17, y: 22, kind: 'bakery' },
          { x: 14, y: 22, kind: 'butcher' },
          { x: 17, y: 25, kind: 'cobbler' },
          { x: 21, y: 28, kind: 'stable' },
        ],
        chests: [[6, 25], [9, 28], [23, 18]],
      },
      {
        loc: 'soriel',
        area: 'soriel/pilgrim',
        bays: [{ x: 23, y: 8, kind: 'shop' }],
        openWalkables: [[22, 8], [24, 8]],
      },
      {
        loc: 'soriel',
        area: 'soriel/market',
        bays: [{ x: 6, y: 14, kind: 'smithy' }],
        openWalkables: [[7, 14]],
      },
      {
        loc: 'soriel',
        area: 'soriel/harbor',
        bays: [
          { x: 12, y: 20, kind: 'shop' },
          { x: 5, y: 8, kind: 'stable' },
        ],
        openWalkables: [[11, 20], [4, 8]],
        chests: [[14, 19]],
      },
      {
        loc: 'rhineburg',
        area: 'rhineburg/gate',
        bays: [
          { x: 6, y: 15, kind: 'smithy' },
          { x: 24, y: 21, kind: 'shop' },
          { x: 33, y: 15, kind: 'stable' },
        ],
        openWalkables: [[5, 15], [23, 21], [25, 21], [32, 15]],
        chests: [[27, 20]],
      },
      {
        loc: 'novice_village',
        area: 'novice_village/square',
        bays: [
          { x: 4, y: 7, kind: 'smithy' },
          { x: 22, y: 18, kind: 'shop' },
        ],
      },
    ]

    for (const c of cases) {
      const s = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 77 } as any)
      s.location = c.loc
      arrive(s, { gate: false })
      const a = getArea(s, c.area)
      const firstWalk = a.cells.findIndex((cell) => walkable(cell))
      assertConnected(a, firstWalk)

      for (const bay of c.bays) {
        const cell = a.cells[bay.y * a.width + bay.x]
        expect(cell?.kind, `${c.area}(${bay.x},${bay.y})`).toBe(bay.kind)
        expect(cell?.link, `${c.area}(${bay.x},${bay.y}) should be outdoor`).toBeUndefined()
        expect(walkable(cell)).toBe(true)
        placeAt(s, a, bay.x, bay.y)
        expect(currentFacilityKind(s)).toBe(bay.kind)
        expect(currentArea(s).key).toBe(c.area)
      }
      for (const [ox, oy] of c.openWalkables ?? []) {
        expect(walkable(a.cells[oy * a.width + ox]), `${c.area} open (${ox},${oy})`).toBe(true)
      }
      for (const [cx, cy] of c.chests ?? []) {
        expect(a.cells[cy * a.width + cx]?.kind, `${c.area} chest (${cx},${cy})`).toBe('chest')
      }
    }
  }, 60000)

  it('spawns dedicated stationed keepers per outdoor district (including Soriel Pilgrim + Harbor) and drives schedules like Rivervale', () => {
    const s = newGame({ name: '巡檢員', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 108 } as any)
    s.time.hour = 10
    for (const loc of ['dawnlight', 'soriel', 'rhineburg']) {
      s.location = loc
      arrive(s, { gate: false })
      ensureRoster(s, loc)
      prebuildTradeStaff(s)
    }

    // 1. 晨光城室外：霍克在肉鋪 (14,22)、梅莉在麵包房 (17,22)，且均有室外駐守工坊店主
    s.location = 'dawnlight'
    placeAt(s, getArea(s, 'dawnlight/gate'), 16, 20)
    const dlPeople = peopleHere(s)
    expect(dlPeople.some((p) => p.rec.id === 'npc_butcher_hawk')).toBe(true)
    expect(dlPeople.some((p) => p.rec.id === 'npc_bakery_meli')).toBe(true)
    expect(dlPeople.some((p) => p.rec.spot === 'smithy' && p.rec.stationed)).toBe(true)
    expect(dlPeople.some((p) => p.rec.spot === 'shop' && p.rec.stationed)).toBe(true)

    // 2. 索里耶爾跨區室外補給行：朝聖區與聖河渡口各自有獨立駐守掌櫃
    s.location = 'soriel'
    placeAt(s, getArea(s, 'soriel/pilgrim'), 23, 9)
    const pilgrimShops = peopleHere(s).filter((p) => p.rec.spot === 'shop' && p.rec.stationed)
    placeAt(s, getArea(s, 'soriel/harbor'), 12, 21)
    const harborShops = peopleHere(s).filter((p) => p.rec.spot === 'shop' && p.rec.stationed)
    expect(pilgrimShops.length).toBeGreaterThanOrEqual(1)
    expect(harborShops.length).toBeGreaterThanOrEqual(1)
    expect(pilgrimShops[0]!.rec.id).not.toBe(harborShops[0]!.rec.id)

    // 3. 萊茵堡與索里耶爾同樣跑權威時鐘日程驅動（與河谷鎮一致）
    s.location = 'rhineburg'
    placeAt(s, getArea(s, 'rhineburg/gate'), 18, 22)
    syncTownNpcMovement(s)
    const moved = new Set<string>()
    for (let step = 0; step < 8; step++) {
      advanceTime(s, 0.5)
      syncTownNpcMovement(s)
      for (const [id, mv] of Object.entries(s.npcMovement ?? {})) {
        if (mv.position.area.startsWith('rhineburg/') && mv.status === 'moving') moved.add(id)
      }
    }
    expect(moved.size).toBeGreaterThan(0)
  }, 60000)

  it('migrates legacy saves trapped in retired 2.5D indoor workshops and preserves opened chest flags', () => {
    const s = newGame({ name: '老玩家', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 202 } as any)
    const pairs: Array<[string, string, number, number]> = [
      ['dawnlight/smithy_in', 'dawnlight/gate', 4, 26],
      ['dawnlight/shop_in', 'dawnlight/gate', 11, 28],
      ['dawnlight/apothecary_in', 'dawnlight/gate', 21, 19],
      ['dawnlight/bakery_in', 'dawnlight/gate', 17, 22],
      ['dawnlight/butcher_in', 'dawnlight/gate', 14, 22],
      ['dawnlight/cobbler_in', 'dawnlight/gate', 17, 25],
      ['soriel/pilgrim_s_in', 'soriel/pilgrim', 23, 8],
      ['soriel/market_f_in', 'soriel/market', 6, 14],
      ['soriel/harbor_s_in', 'soriel/harbor', 12, 20],
      ['rhineburg/gate_f_in', 'rhineburg/gate', 6, 15],
      ['rhineburg/gate_s_in', 'rhineburg/gate', 24, 21],
      ['novice_village/bank_f_in', 'novice_village/square', 4, 7],
      ['novice_village/bank_s_in', 'novice_village/square', 22, 18],
    ]
    for (const [oldArea, newArea, x, y] of pairs) {
      s.position = { area: oldArea, x: 4, y: 3 }
      migrate(s)
      expect(s.position).toEqual({ area: newArea, x, y })
    }
    ;(s.flags ??= {})['opened:dawnlight/smithy_in:7,5'] = true
    s.flags['opened:rhineburg/gate_s_in:7,1'] = true
    migrate(s)
    expect(s.flags['opened:dawnlight/gate:6,25']).toBe(true)
    expect(s.flags['opened:rhineburg/gate:27,20']).toBe(true)
  })

  it('covers every outdoor stall/workshop and indoor brothel across all 5 2.5D cities with NPC-bound trading', () => {
    const cities = ['dawnlight', 'rivervale', 'soriel', 'rhineburg', 'novice_village'] as const
    const funcKinds = new Set(['smithy', 'shop', 'butcher', 'bakery', 'cobbler', 'apothecary', 'stable', 'stall', 'bank'])

    for (const locId of cities) {
      const s = newGame({ name: '檢驗員', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 309 } as any)
      s.time = { day: 1, hour: 12, minute: 0 }
      s.location = locId
      arrive(s, { gate: false })
      ensureRoster(s, locId)
      prebuildTradeStaff(s)

      const blocks = settlementBlocks(locationById(locId))
      for (const b of blocks) {
        const area = getArea(s, b.key)
        placeAt(s, area, Math.floor(area.width / 2), Math.floor(area.height / 2))
        const here = peopleHere(s)
        const stationed = here.filter((p) => isStationedNpc(p.rec) || !!p.rec.facilityStaff || !!p.rec.keeper)

        if (b.indoor && b.kinds.has('brothel')) {
          expect(stationed.length, `${b.key} brothel should have stationed madam`).toBeGreaterThanOrEqual(1)
          continue
        }
        if (b.indoor) continue

        for (const kind of b.kinds) {
          if (!funcKinds.has(kind)) continue
          const pts: Array<{ x: number; y: number }> = []
          for (let y = 0; y < area.height; y++) {
            for (let x = 0; x < area.width; x++) {
              if (area.cells[y * area.width + x]?.kind === kind) pts.push({ x, y })
            }
          }
          const matched = stationed.filter((p) => pts.some((pt) => Math.abs(p.x - pt.x) <= 2 && Math.abs(p.y - pt.y) <= 2))
          expect(matched.length, `${b.key} outdoor ${kind} missing stationed NPC`).toBeGreaterThanOrEqual(1)
        }
      }

      if (locId === 'dawnlight') {
        placeAt(s, getArea(s, 'dawnlight/gate'), 14, 22)
        const here = peopleHere(s)
        const hawk = here.find((p) => p.rec.id === 'npc_butcher_hawk')
        const meli = here.find((p) => p.rec.id === 'npc_bakery_meli')
        const apoth = here.find((p) => p.rec.spot === 'apothecary')
        const cobbler = here.find((p) => p.rec.spot === 'cobbler')

        expect(hawk).toBeDefined()
        expect(meli).toBeDefined()
        expect(facilityKindOfNpc(hawk!.rec)).toBe('butcher')
        expect(facilityKindOfNpc(meli!.rec)).toBe('bakery')
        expect(isStationedNpc(hawk!.rec)).toBe(true)
        expect(isStationedNpc(meli!.rec)).toBe(true)
        expect(shopTypeOfNpc(apoth!.rec)).toBe('magic')
        expect(shopTypeOfNpc(cobbler!.rec)).toBe('tailor')

        // 肉鋪與麵包房交易嚴格綁定在 NPC 本人
        s.money_cc = 500
        const buyRes = buyFromSpecialtyFoodNpc(s, 'butcher', hawk!.rec, '香料烤肉腸', 1)
        expect(buyRes.ok).toBe(true)
        const sellRes = sellToSpecialtyFoodNpc(s, 'butcher', hawk!.rec, '香料烤肉腸', 1)
        expect(sellRes.ok).toBe(true)
        const deadRes = buyFromSpecialtyFoodNpc(s, 'butcher', { ...hawk!.rec, dead: true }, '香料烤肉腸', 1)
        expect(deadRes.ok).toBe(false)

        // 驗證晨光城人數精簡（冒險者減半、隨機貴族人數 <= 2 最少）與新補的固定守衛／頭銜校準
        const generatedAdvs = Object.values(s.npcs ?? {}).filter((r) => r.location === 'dawnlight' && r.kind === 'adventurer')
        const generatedNobles = Object.values(s.npcs ?? {}).filter((r) => r.location === 'dawnlight' && (r.tags?.includes('noble') || r.tags?.includes('royal')))
        expect(generatedAdvs.length).toBeLessThanOrEqual(26)
        expect(generatedNobles.length).toBeLessThanOrEqual(2)
        expect(here.some((p) => p.rec.id === 'npc_dawnlight_south_guard')).toBe(true)

        placeAt(s, getArea(s, 'dawnlight/palace'), 16, 22)
        expect(peopleHere(s).some((p) => p.rec.id === 'npc_dawnlight_palace_guard')).toBe(true)

        placeAt(s, getArea(s, 'dawnlight/carver_in'), 4, 4)
        expect(peopleHere(s).some((p) => p.rec.spot === 'carver' && p.rec.occupation === '刻印師')).toBe(true)
      }
    }
  }, 60000)
})

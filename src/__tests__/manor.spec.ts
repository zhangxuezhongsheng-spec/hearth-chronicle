import { describe, expect, it } from 'vitest'
import { geography } from '@/engine/data'
import { cellAt, currentArea, enterLocation, walkable, type Area } from '@/engine/grid'
import {
  MANOR_AREA_PREFIX,
  MANOR_CATALOG,
  MANOR_ENTRY_POS,
  MANOR_HALL_1F_ENTRY_POS,
  MANOR_HALL_2F_ENTRY_POS,
  MANOR_QUEST_HINT,
  enterManorArea,
  evaluateManorPurchase,
  getOwnedManor,
  grantManorByQuest,
  gridToManorWorld,
  isManorAreaKey,
  listManorDefs,
  listOwnedManors,
  manorArea,
  manorAreaKey,
  manorDefForCity,
  manorSitesForArea,
  parseManorAreaKey,
  purchaseManor,
  setManorGateOpen,
} from '@/engine/manor'
import { ensureNobilityState, type PlayerNobleRankId } from '@/engine/nobility'
import { newGame } from '@/engine/state'
import type { GameState } from '@/engine/types'

function makeTestState(location = 'dawnlight', moneyCc = 200_000): GameState {
  const s = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    seed: 20261220,
    start: location,
  })
  s.location = location
  s.money_cc = moneyCc
  return s
}

function setFactionRank(state: GameState, factionId: string, rank: PlayerNobleRankId | null) {
  const nob = ensureNobilityState(state)
  if (!rank) {
    delete nob.byFaction[factionId]
    return
  }
  nob.byFaction[factionId] = {
    rank,
    grantedDay: state.time.day,
    grantedAt: state.location,
  }
}

function bfsReachable(area: Area, start: { x: number; y: number }): Set<string> {
  const startCell = cellAt(area, start.x, start.y)
  if (!walkable(startCell)) return new Set()
  const key = (x: number, y: number) => `${x},${y}`
  const visited = new Set<string>([key(start.x, start.y)])
  const queue: { x: number; y: number }[] = [start]
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const

  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height) continue
      const k = key(nx, ny)
      if (visited.has(k)) continue
      if (!walkable(cellAt(area, nx, ny))) continue
      visited.add(k)
      queue.push({ x: nx, y: ny })
    }
  }
  return visited
}

describe('貴族莊園引擎（Manor Engine）', () => {
  describe('區域鍵解析與莊園目錄', () => {
    it('正確解析與驗證 manor/<cityId>/<zone> 區域鍵', () => {
      expect(MANOR_AREA_PREFIX).toBe('manor/')
      expect(manorAreaKey('dawnlight')).toBe('manor/dawnlight/grounds')
      expect(manorAreaKey('dawnlight', 'hall_1f')).toBe('manor/dawnlight/hall_1f')
      expect(manorAreaKey('dawnlight', 'hall_2f')).toBe('manor/dawnlight/hall_2f')

      expect(isManorAreaKey('manor/dawnlight/grounds')).toBe(true)
      expect(isManorAreaKey('manor/dawnlight/hall_1f')).toBe(true)
      expect(isManorAreaKey('manor/dawnlight/hall_2f')).toBe(true)
      expect(isManorAreaKey('manor/dawnlight/attic')).toBe(false)
      expect(isManorAreaKey('dawnlight/square')).toBe(false)
      expect(isManorAreaKey('manor/')).toBe(false)
      expect(isManorAreaKey(undefined)).toBe(false)

      expect(parseManorAreaKey('manor/dawnlight/grounds')).toEqual({
        cityId: 'dawnlight',
        zone: 'grounds',
      })
      expect(parseManorAreaKey('manor/dawnlight/invalid')).toBeNull()
    })

    it('晨光城莊園具備專屬 3D 規格，其他非地下城聚落依類型動態推算售價，地下城不開放', () => {
      const dawn = manorDefForCity('dawnlight')
      expect(dawn).toEqual(MANOR_CATALOG.dawnlight)
      expect(dawn).toMatchObject({
        cityId: 'dawnlight',
        name: '晨光城・子爵莊園',
        title: '晨曦白石莊園',
        priceCc: 80000,
        requiredRank: 'viscount',
        hasCustom3D: true,
        worldOffset: { dpx: 26, dpy: 18 },
      })

      const city = geography.locations.find((l) => l.type === 'city')
      const port = geography.locations.find((l) => l.type === 'port')
      const town = geography.locations.find((l) => l.type === 'town')
      const village = geography.locations.find((l) => l.type === 'village')
      const dungeon = geography.locations.find((l) => l.type === 'dungeon')

      if (city) {
        const d = manorDefForCity(city.id)!
        expect(d.priceCc).toBe(55000)
        expect(d.requiredRank).toBe('viscount')
        expect(d.hasCustom3D).toBe(false)
      }
      if (port) {
        expect(manorDefForCity(port.id)!.priceCc).toBe(55000)
      }
      if (town) {
        expect(manorDefForCity(town.id)!.priceCc).toBe(38000)
      }
      if (village) {
        expect(manorDefForCity(village.id)!.priceCc).toBe(30000)
      }
      if (dungeon) {
        expect(manorDefForCity(dungeon.id)).toBeNull()
        expect(manorArea(`manor/${dungeon.id}/grounds`)).toBeUndefined()
      }

      const allNonDungeon = geography.locations.filter((l) => l.type !== 'dungeon')
      expect(listManorDefs().length).toBe(allNonDungeon.length)
    })
  })

  describe('子爵爵位門檻、購置與任務授予', () => {
    it('平民、騎士、男爵禁止購置，子爵、伯爵、公爵允許購置', () => {
      const blockedRanks: (PlayerNobleRankId | null)[] = [null, 'knight', 'baron']
      for (const r of blockedRanks) {
        const s = makeTestState('dawnlight', 200_000)
        setFactionRank(s, 'dawn_kingdom', r)
        const ev = evaluateManorPurchase(s, 'dawnlight')
        expect(ev.meetsRank).toBe(false)
        expect(ev.canBuy).toBe(false)
        expect(ev.reason).toContain('子爵')
        expect(ev.questAvailable).toBe(false)
        expect(ev.questHint).toBe(MANOR_QUEST_HINT)

        const res = purchaseManor(s, 'dawnlight')
        expect(res.ok).toBe(false)
        expect(s.money_cc).toBe(200_000)
        expect(getOwnedManor(s, 'dawnlight')).toBeUndefined()
      }

      const allowedRanks: PlayerNobleRankId[] = ['viscount', 'earl', 'duke']
      for (const r of allowedRanks) {
        const s = makeTestState('dawnlight', 200_000)
        setFactionRank(s, 'dawn_kingdom', r)
        const ev = evaluateManorPurchase(s, 'dawnlight')
        expect(ev.meetsRank).toBe(true)
        expect(ev.hasEnoughMoney).toBe(true)
        expect(ev.canBuy).toBe(true)
        expect(ev.reason).toBeUndefined()
      }
    })

    it('購置成功後扣除白鶴並持久化持有紀錄，重複購置與資金不足皆正確阻擋', () => {
      const poor = makeTestState('dawnlight', 50_000)
      setFactionRank(poor, 'dawn_kingdom', 'viscount')
      const poorEval = evaluateManorPurchase(poor, 'dawnlight')
      expect(poorEval.meetsRank).toBe(true)
      expect(poorEval.hasEnoughMoney).toBe(false)
      expect(poorEval.canBuy).toBe(false)
      const poorRes = purchaseManor(poor, 'dawnlight')
      expect(poorRes.ok).toBe(false)
      expect(poor.money_cc).toBe(50_000)

      const s = makeTestState('dawnlight', 120_000)
      setFactionRank(s, 'dawn_kingdom', 'viscount')
      const res = purchaseManor(s, 'dawnlight')
      expect(res.ok).toBe(true)
      expect(s.money_cc).toBe(40_000)
      expect(res.record).toEqual({
        cityId: 'dawnlight',
        name: '晨光城・子爵莊園',
        acquiredVia: 'purchase',
        acquiredDay: s.time.day,
        gateOpen: true,
      })

      const owned = getOwnedManor(s, 'dawnlight')
      expect(owned).toEqual(res.record)
      expect(listOwnedManors(s)).toHaveLength(1)

      // 大門狀態切換
      expect(setManorGateOpen(s, 'dawnlight', false)).toBe(true)
      expect(getOwnedManor(s, 'dawnlight')?.gateOpen).toBe(false)

      // 不可重複購買
      const dupEval = evaluateManorPurchase(s, 'dawnlight')
      expect(dupEval.owned).toBe(true)
      expect(dupEval.canBuy).toBe(false)
      const dupRes = purchaseManor(s, 'dawnlight')
      expect(dupRes.ok).toBe(false)
      expect(s.money_cc).toBe(40_000)
    })

    it('特殊任務授予（grantManorByQuest）無需消耗白鶴與爵位，並記錄 questId', () => {
      const s = makeTestState('dawnlight', 100)
      const res = grantManorByQuest(s, 'dawnlight', 'story_dawn_fief_01')
      expect(res.ok).toBe(true)
      expect(s.money_cc).toBe(100)
      expect(res.record).toMatchObject({
        cityId: 'dawnlight',
        name: '晨光城・子爵莊園',
        acquiredVia: 'quest',
        questId: 'story_dawn_fief_01',
        gateOpen: true,
      })
      expect(getOwnedManor(s, 'dawnlight')?.acquiredVia).toBe('quest')
    })

    it('無王國封爵勢力的獨立聚落改以全大陸最高爵位判定', () => {
      const indie = geography.locations.find((l) => l.type !== 'dungeon' && !l.faction)
      if (!indie) return
      const s = makeTestState(indie.id, 100_000)
      expect(evaluateManorPurchase(s, indie.id).meetsRank).toBe(false)

      setFactionRank(s, 'dawn_kingdom', 'viscount')
      const ev = evaluateManorPurchase(s, indie.id)
      expect(ev.meetsRank).toBe(true)
      expect(ev.canBuy).toBe(true)
    })
  })

  describe('晨光城莊園 2.5D 區域藍圖與 BFS 全域連通性', () => {
    it('三層區域尺寸、屬性、封閉建築範圍與雙向通道皆符合規格', () => {
      const grounds = manorArea('manor/dawnlight/grounds')!
      const hall1f = manorArea('manor/dawnlight/hall_1f')!
      const hall2f = manorArea('manor/dawnlight/hall_2f')!

      expect(grounds).toBeDefined()
      expect(hall1f).toBeDefined()
      expect(hall2f).toBeDefined()

      expect({ w: grounds.width, h: grounds.height, indoor: grounds.indoor, kind: grounds.kind, loc: grounds.location }).toEqual({
        w: 48,
        h: 38,
        indoor: false,
        kind: 'home',
        loc: 'dawnlight',
      })
      expect(grounds.cells).toHaveLength(48 * 38)

      expect({ w: hall1f.width, h: hall1f.height, indoor: hall1f.indoor, kind: hall1f.kind, loc: hall1f.location }).toEqual({
        w: 29,
        h: 19,
        indoor: true,
        kind: 'home',
        loc: 'dawnlight',
      })
      expect(hall1f.cells).toHaveLength(29 * 19)

      expect({ w: hall2f.width, h: hall2f.height, indoor: hall2f.indoor, kind: hall2f.kind, loc: hall2f.location }).toEqual({
        w: 29,
        h: 19,
        indoor: true,
        kind: 'home',
        loc: 'dawnlight',
      })
      expect(hall2f.cells).toHaveLength(29 * 19)

      // 驗證庭院核心建築與設施阻擋狀態
      expect(walkable(cellAt(grounds, 24, 6))).toBe(false) // 主宅建築
      expect(walkable(cellAt(grounds, 24, 20))).toBe(false) // 三層噴泉中心
      expect(walkable(cellAt(grounds, 30, 31))).toBe(false) // 停泊馬車
      expect(walkable(cellAt(grounds, 41, 8))).toBe(false) // 馬廄本體
      expect(walkable(cellAt(grounds, 42, 15))).toBe(false) // 鍛造工坊本體
      expect(walkable(cellAt(grounds, 35, 22))).toBe(false) // 錦鯉池水體
      expect(walkable(cellAt(grounds, 4, 11))).toBe(false) // 涼亭石柱
      expect(walkable(cellAt(grounds, 8, 15))).toBe(false) // 涼亭石柱

      // 驗證關鍵通道 link
      const villaDoor = cellAt(grounds, 24, 11)!
      expect(villaDoor.kind).toBe('link')
      expect(villaDoor.dir).toBe('in')
      expect(villaDoor.link).toEqual({ area: 'manor/dawnlight/hall_1f', x: 14, y: 16 })

      const hallExit = cellAt(hall1f, 14, 17)!
      expect(hallExit.kind).toBe('link')
      expect(hallExit.dir).toBe('out')
      expect(hallExit.link).toEqual({ area: 'manor/dawnlight/grounds', x: 24, y: 12 })

      expect(cellAt(hall1f, 10, 5)?.link).toEqual({ area: 'manor/dawnlight/hall_2f', x: 10, y: 6 })
      expect(cellAt(hall1f, 18, 5)?.link).toEqual({ area: 'manor/dawnlight/hall_2f', x: 18, y: 6 })
      expect(cellAt(hall2f, 10, 5)?.link).toEqual({ area: 'manor/dawnlight/hall_1f', x: 10, y: 6 })
      expect(cellAt(hall2f, 18, 5)?.link).toEqual({ area: 'manor/dawnlight/hall_1f', x: 18, y: 6 })
    })

    it('BFS 驗證庭院入口 (24,32) 可完整連通大門、主宅正門、涼亭、迷宮、拱橋、鍛造工坊、馬廄與三向出口', () => {
      const grounds = manorArea('manor/dawnlight/grounds')!
      const reachable = bfsReachable(grounds, MANOR_ENTRY_POS)

      const mustReach: [string, number, number][] = [
        ['太陽紋章大門', 24, 27],
        ['噴泉西側', 22, 20],
        ['噴泉東側', 26, 20],
        ['噴泉北側', 24, 18],
        ['主宅正門', 24, 11],
        ['西翼白石涼亭', 6, 13],
        ['西翼玫瑰拱門', 16, 20],
        ['樹籬迷宮核心通道', 11, 21],
        ['東翼錦鯉池拱橋中段', 38, 22],
        ['東翼錦鯉池拱橋南端', 38, 25],
        ['東翼鍛造工坊前院', 38, 16],
        ['東翼馬廄前院', 40, 11],
        ['南側世界地圖出口', 24, 35],
        ['西側鄉道出口', 2, 32],
        ['東側鄉道出口（繞過停泊馬車）', 45, 32],
      ]

      for (const [label, x, y] of mustReach) {
        expect(reachable.has(`${x},${y}`), `應可從入口到達「${label}」(${x},${y})`).toBe(true)
      }
    })

    it('BFS 驗證主宅一樓與二樓所有門、雙側樓梯與臥室床鋪皆完全連通', () => {
      const hall1f = manorArea('manor/dawnlight/hall_1f')!
      const r1 = bfsReachable(hall1f, MANOR_HALL_1F_ENTRY_POS)
      for (const [label, x, y] of [
        ['正門出口', 14, 17],
        ['西側上樓樓梯', 10, 5],
        ['東側上樓樓梯', 18, 5],
        ['壁爐前地磚', 14, 2],
        ['東側宴會桌旁', 20, 10],
        ['西側儲物箱旁', 3, 14],
      ] as const) {
        expect(r1.has(`${x},${y}`), `一樓應可連通「${label}」(${x},${y})`).toBe(true)
      }

      const hall2f = manorArea('manor/dawnlight/hall_2f')!
      const r2 = bfsReachable(hall2f, MANOR_HALL_2F_ENTRY_POS)
      for (const [label, x, y] of [
        ['西側下樓樓梯', 10, 5],
        ['東側下樓樓梯', 18, 5],
        ['西側主臥四柱大床', 4, 4],
        ['東側北貴賓床', 24, 4],
        ['東側南貴賓床', 24, 13],
      ] as const) {
        expect(r2.has(`${x},${y}`), `二樓應可連通「${label}」(${x},${y})`).toBe(true)
      }
    })
  })

  describe('3D 互動地標清冊與進入莊園流程', () => {
    it('manorSitesForArea 輸出正確世界座標 (gx-16, gy-10) 與完整互動行為清單', () => {
      const groundsSites = manorSitesForArea('manor/dawnlight/grounds')
      const groundsActions = new Set(groundsSites.map((s) => s.manorAction))
      expect(groundsActions).toEqual(
        new Set(['gate', 'enter_villa', 'fountain', 'pergola', 'stables', 'forge', 'koi_bridge', 'exit_world']),
      )
      for (const s of groundsSites) {
        expect(s.interactable).toBe(true)
        expect({ x: s.x, z: s.z }).toEqual(gridToManorWorld(s.gx, s.gy))
      }

      const villaSite = groundsSites.find((s) => s.manorAction === 'enter_villa')!
      expect(villaSite).toMatchObject({ x: 8, z: 1, gx: 24, gy: 11 })

      const hall1Sites = manorSitesForArea('manor/dawnlight/hall_1f')
      expect(new Set(hall1Sites.map((s) => s.manorAction))).toEqual(
        new Set(['exit_villa', 'fireplace', 'banquet_table', 'stairs_up', 'storage']),
      )

      const hall2Sites = manorSitesForArea('manor/dawnlight/hall_2f')
      expect(new Set(hall2Sites.map((s) => s.manorAction))).toEqual(
        new Set(['master_bed', 'guest_bed', 'stairs_down']),
      )
    })

    it('enterManorArea 更新地點、清除旅途／地下城／戰鬥狀態並將主角置於莊園入口', () => {
      const s = makeTestState('novice_village', 100_000)
      s.road = { from: 'novice_village', to: 'dawnlight', totalHours: 8, elapsed: 2 } as GameState['road']
      s.expedition = { location: 'ancient_crypt', layer: 1, loot: [], money_cc: 0 } as GameState['expedition']
      s.combat = { round: 1 } as unknown as GameState['combat']

      const area = enterManorArea(s, 'dawnlight')
      expect(area.key).toBe('manor/dawnlight/grounds')
      expect(s.location).toBe('dawnlight')
      expect(s.road).toBeUndefined()
      expect(s.expedition).toBeUndefined()
      expect(s.combat).toBeUndefined()
      expect(s.position).toEqual({
        area: 'manor/dawnlight/grounds',
        x: MANOR_ENTRY_POS.x,
        y: MANOR_ENTRY_POS.y,
      })

      // grid.ts 的 currentArea 可直接解析已進入的莊園區域
      expect(currentArea(s).key).toBe('manor/dawnlight/grounds')

      // 直接進入室內大廳也正確定位
      const h1 = enterManorArea(s, 'dawnlight', 'hall_1f')
      expect(h1.key).toBe('manor/dawnlight/hall_1f')
      expect(s.position).toEqual({
        area: 'manor/dawnlight/hall_1f',
        x: MANOR_HALL_1F_ENTRY_POS.x,
        y: MANOR_HALL_1F_ENTRY_POS.y,
      })

      // 從莊園直接返回所屬本城（與 game.leaveManorToCity 相同流程）
      const parsed = parseManorAreaKey(s.position?.area)
      expect(parsed?.cityId).toBe('dawnlight')
      s.location = parsed!.cityId
      enterLocation(s)
      expect(isManorAreaKey(s.position?.area)).toBe(false)
      expect(s.location).toBe('dawnlight')
      expect(currentArea(s).kind).toBe('settlement')
    })
  })
})

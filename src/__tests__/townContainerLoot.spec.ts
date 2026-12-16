import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import {
  TOWN_CHEST_JACKPOT_CHANCE,
  TOWN_PROP_JACKPOT_CHANCE,
  currentArea,
  enterLocation,
  openNearbyChest,
  placeAt,
  searchProp,
} from '@/engine/grid'

describe('城內箱子與小物件翻找固定爆率（與角色等級徹底脫鉤）', () => {
  it('翻找小物件與城內寶箱均固定 1% 極罕見出好貨機率，且 1 級與 30 級輸出完全一致', () => {
    expect(TOWN_PROP_JACKPOT_CHANCE).toBe(0.01)
    expect(TOWN_CHEST_JACKPOT_CHANCE).toBe(0.01)

    // 同一組種子，對比 Lv.1 與 Lv.30 主角翻找 300 次小物件：結果必須逐次完全一致！
    let propJackpotsLv1 = 0
    let propJackpotsLv30 = 0
    for (let i = 0; i < 300; i++) {
      const s1 = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 10000 + i })
      enterLocation(s1, 'dawnlight')
      const a1 = currentArea(s1)
      placeAt(s1, a1, 19, 21)
      const r1 = searchProp(s1, 19, 20)

      const s30 = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 10000 + i })
      s30.party[0]!.level = 30
      enterLocation(s30, 'dawnlight')
      const a30 = currentArea(s30)
      placeAt(s30, a30, 19, 21)
      const r30 = searchProp(s30, 19, 20)

      expect(r30.outcome.summary).toBe(r1.outcome.summary)
      expect(r30.changes.money_cc).toBe(r1.changes.money_cc)
      expect(r30.changes.items_gained).toEqual(r1.changes.items_gained)

      if (r1.outcome.tags?.includes('稀世驚喜')) propJackpotsLv1++
      if (r30.outcome.tags?.includes('稀世驚喜')) propJackpotsLv30++
    }
    expect(propJackpotsLv1).toBe(propJackpotsLv30)
    // 300 次 1% 機率期望約 3 次，必遠低於舊版 8%（24 次）
    expect(propJackpotsLv1).toBeLessThanOrEqual(10)

    // 同一組種子，對比 Lv.1 與 Lv.30 主角開啟城內寶箱 300 次：金幣與出好貨率完全不受等級影響！
    let chestJackpots = 0
    for (let i = 0; i < 300; i++) {
      const s1 = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 20000 + i })
      enterLocation(s1, 'dawnlight')
      const a1 = currentArea(s1)
      placeAt(s1, a1, 22, 20)
      const c1 = openNearbyChest(s1, 23, 20)

      const s30 = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 20000 + i })
      s30.party[0]!.level = 30
      enterLocation(s30, 'dawnlight')
      const a30 = currentArea(s30)
      placeAt(s30, a30, 22, 20)
      const c30 = openNearbyChest(s30, 23, 20)

      expect(c30.changes.money_cc).toBe(c1.changes.money_cc)
      expect(c30.changes.items_gained).toEqual(c1.changes.items_gained)
      expect(c30.changes.money_cc ?? 0).toBeLessThanOrEqual(45)
      if (c1.outcome.tags?.includes('稀世驚喜')) chestJackpots++
    }
    expect(chestJackpots).toBeLessThanOrEqual(10)
  })
})

import { describe, expect, it } from 'vitest'
import { cantripTomeDef, elixirItemDef, itemDef, mythicBossItemDef } from '@/engine/data'
import { gearSpecOf } from '@/engine/gear'
import { migrate, newGame } from '@/engine/state'

describe('裝備介面與舊存檔行囊容錯（修復 startsWith 崩潰）', () => {
  it('itemDef / cantripTomeDef / elixirItemDef / mythicBossItemDef / gearSpecOf 遇到 undefined 或非字串不會拋錯', () => {
    expect(cantripTomeDef(undefined as unknown as string)).toBeUndefined()
    expect(cantripTomeDef(null as unknown as string)).toBeUndefined()
    expect(cantripTomeDef('')).toBeUndefined()
    expect(elixirItemDef(undefined as unknown as string)).toBeUndefined()
    expect(mythicBossItemDef(undefined as unknown as string)).toBeUndefined()
    expect(itemDef(undefined as unknown as string)).toBeUndefined()
    expect(itemDef(123 as unknown as string)).toBeUndefined()
    expect(gearSpecOf(undefined, undefined as unknown as string)).toBeUndefined()
    expect(gearSpecOf({ customItems: {} }, '' as string)).toBeUndefined()
  })

  it('migrate 會自動修復舊檔行囊中的 { item, qty } 條目並清理無名髒條目', () => {
    const state = newGame({
      name: '林恩',
      race: 'human',
      classId: 'fighter',
      gender: 'male',
      birthplace: 'dawnlight',
      seed: 12345,
    })
    state.inventory = [
      { item: '日蝕灰燼王冠殘片', qty: 1 } as unknown as { name: string; qty: number },
      { item: '太陽王座餘燼核', qty: 2 } as unknown as { name: string; qty: number },
      { name: '太陽王座餘燼核', qty: 1 },
      { qty: 3 } as unknown as { name: string; qty: number },
      { name: '', qty: 2 },
      null as unknown as { name: string; qty: number },
      { name: '治療藥水', qty: 2 },
    ]

    migrate(state)

    expect(state.inventory).toEqual([
      { name: '日蝕灰燼王冠殘片', qty: 1 },
      { name: '太陽王座餘燼核', qty: 3 },
      { name: '治療藥水', qty: 2 },
    ])

    // 確認模擬 PaperDoll.vue 遍歷整個行囊呼叫 gearSpecOf 不會拋錯
    expect(() => {
      for (const entry of state.inventory) {
        gearSpecOf(state, entry.name)
      }
    }).not.toThrow()
  })
})

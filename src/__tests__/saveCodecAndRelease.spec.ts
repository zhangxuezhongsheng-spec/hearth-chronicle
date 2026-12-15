// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import {
  COMPACT_SAVE_PREFIX,
  collectSaveParts,
  decodeCompactSave,
  encodeCompactSave,
} from '@/engine/saveCodec'
import { APP_VERSION, SEEN_RELEASE_KEY } from '@/data/releaseNotes'
import OpeningGate from '@/components/opening/OpeningGate.vue'

describe('saveCodec 壓縮存檔碼與安全分片', () => {
  it('將高度重複的大體積存檔 JSON 顯著壓縮並完整無損還原', async () => {
    const fakeNpcs: Record<string, unknown> = {}
    for (let i = 0; i < 450; i++) {
      fakeNpcs[`npc_${i}`] = {
        id: `npc_${i}`,
        name: `晨光市民${i}`,
        race: 'human',
        kind: 'commoner',
        location: 'dawnlight',
        level: (i % 5) + 1,
        personality: '勤勞樸實、熱愛生活的城鎮居民，平日喜歡逛集市和聊天。',
        haunts: [{ location: 'dawnlight', zone: 'town', weight: 1 }],
      }
    }
    const rawJson = JSON.stringify({ state: { version: 1, seed: 427591100, npcs: fakeNpcs } }, null, 2)
    const enc = await encodeCompactSave(rawJson)

    expect(enc.compressed).toBe(true)
    expect(enc.code.startsWith(COMPACT_SAVE_PREFIX)).toBe(true)
    // 壓縮後體積應遠小於原本明文
    expect(enc.compactBytes).toBeLessThan(enc.rawBytes * 0.35)

    // 即使聊天軟體在中間插入換行與空白，依然能無損解壓還原
    const withLineBreaks = enc.code.replace(/(.{64})/g, '$1\n')
    const decoded = await decodeCompactSave(withLineBreaks)
    expect(JSON.parse(decoded)).toEqual(JSON.parse(rawJson))
  })

  it('超大備份碼自動按安全上限切分並支援亂序、逐段累加與一次貼入拼合', async () => {
    const bigPayload = JSON.stringify({
      state: {
        version: 1,
        notes: Array.from({ length: 1200 }, (_, i) => `第${i}條冒險紀錄-${(i * 7919) % 100000}-${Math.sin(i).toFixed(6)}`),
      },
    })
    // 刻意用小閾值觸發多段分片
    const enc = await encodeCompactSave(bigPayload, 1200)
    expect(enc.chunks.length).toBeGreaterThanOrEqual(2)
    for (const ch of enc.chunks) {
      expect(ch).toContain('<<<ELONDIA1-PART')
      expect(ch).toContain('<<<END-PART')
    }

    // 1) 逐段累加（故意先貼最後一段，再補前段）
    const bucket = { parts: new Map<number, string>() }
    const lastIdx = enc.chunks.length - 1
    const st1 = collectSaveParts(enc.chunks[lastIdx]!, bucket)
    expect(st1.kind).toBe('partial')
    expect(st1.missing?.length).toBe(enc.chunks.length - 1)

    let finalStatus = st1
    for (let i = 0; i < lastIdx; i++) {
      finalStatus = collectSaveParts(enc.chunks[i]!, bucket)
    }
    expect(finalStatus.kind).toBe('complete')
    const decoded1 = await decodeCompactSave(finalStatus.assembled!)
    expect(JSON.parse(decoded1)).toEqual(JSON.parse(bigPayload))

    // 2) 全部一次貼進同一個框（倒序貼）也能直接還原
    const allReversed = [...enc.chunks].reverse().join('\n\n')
    const decoded2 = await decodeCompactSave(allReversed)
    expect(JSON.parse(decoded2)).toEqual(JSON.parse(bigPayload))

    // 3) 向下相容明文 JSON
    expect(await decodeCompactSave(bigPayload)).toBe(bigPayload)
  })
})

describe('OpeningGate 版本號徽標與每版僅自動彈出一次的更新說明', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.removeItem(SEEN_RELEASE_KEY)
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('首頁顯示當前版本號、首次打開自動彈出更新說明、關閉後重開同版本不再自動彈出，但點擊版本號可重看', async () => {
    const w1 = mount(OpeningGate)
    await w1.vm.$nextTick()

    // 1. 大門顯示當前版本號，且首次自動彈出更新說明
    expect(w1.find('.version-pill').text()).toContain(APP_VERSION)
    expect(w1.find('.rn-card').exists()).toBe(true)
    expect(w1.find('.rn-card').text()).toContain('更新與存檔說明提示')

    // 2. 點擊「我知道了，開始冒險」後關閉並記錄已讀版本
    await w1.find('.rn-ok').trigger('click')
    await w1.vm.$nextTick()
    expect(w1.find('.rn-card').exists()).toBe(false)
    expect(localStorage.getItem(SEEN_RELEASE_KEY)).toBe(APP_VERSION)
    w1.unmount()

    // 3. 再次打開同一版本：不再自動彈出
    const w2 = mount(OpeningGate)
    await w2.vm.$nextTick()
    expect(w2.find('.rn-card').exists()).toBe(false)

    // 4. 點擊首頁版本號按鈕可隨時重開查看
    await w2.find('.version-pill').trigger('click')
    await w2.vm.$nextTick()
    expect(w2.find('.rn-card').exists()).toBe(true)
    w2.unmount()
  })
})

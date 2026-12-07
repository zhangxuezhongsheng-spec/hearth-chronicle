import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  CHAT_LINES,
  CLASS_BUBBLES,
  ROLE_BUBBLES,
  pickChatBubble,
  pickNpcBubble,
  type NpcBubbleRole,
} from '@/engine/npcBubbles'
import { useGame } from '@/stores/game'

const ALL_CLASSES = [
  'fighter',
  'barbarian',
  'paladin',
  'ranger',
  'rogue',
  'monk',
  'bard',
  'cleric',
  'druid',
  'wizard',
  'wufu',
  'xianshi',
] as const

const ALL_ROLES: NpcBubbleRole[] = [
  'staff',
  'merchant',
  'child',
  'noble',
  'royal',
  'priest',
  'commoner',
  'adventurer',
  'special',
]

function makeSeededRand(seed = 1234567) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

describe('NPC class & role bubble catalog', () => {
  it('provides at least 20 concise, unique lines for every combat class and every role', () => {
    for (const cls of ALL_CLASSES) {
      const list = CLASS_BUBBLES[cls]
      expect(list, `missing CLASS_BUBBLES.${cls}`).toBeDefined()
      expect(list!.length, `${cls} should have >= 20 bubbles`).toBeGreaterThanOrEqual(20)
      expect(new Set(list).size, `${cls} should have unique bubbles`).toBe(list!.length)
      for (const line of list!) {
        expect(line.trim().length).toBeGreaterThanOrEqual(2)
        expect(line.length, `${cls} line too long: ${line}`).toBeLessThanOrEqual(18)
      }
    }

    for (const role of ALL_ROLES) {
      const list = ROLE_BUBBLES[role]
      expect(list, `missing ROLE_BUBBLES.${role}`).toBeDefined()
      expect(list.length, `${role} should have >= 20 bubbles`).toBeGreaterThanOrEqual(20)
      expect(new Set(list).size, `${role} should have unique bubbles`).toBe(list.length)
      for (const line of list) {
        expect(line.trim().length).toBeGreaterThanOrEqual(2)
        expect(line.length, `${role} line too long: ${line}`).toBeLessThanOrEqual(18)
      }
    }

    expect(CHAT_LINES.length).toBeGreaterThanOrEqual(25)
    expect(new Set(CHAT_LINES).size).toBe(CHAT_LINES.length)
  })

  it('binds bards, combat classes, and non-combat roles accurately without cross-role leakage', () => {
    const rand = makeSeededRand(42)

    // 1. 吟遊詩人以 bard 專屬演藝短句為主（其餘僅限通用冒險者，絕不串台到其他角色）
    const bardPool = new Set(CLASS_BUBBLES.bard)
    const advGeneric = new Set(ROLE_BUBBLES.adventurer)
    let bardHits = 0
    for (let i = 0; i < 40; i++) {
      const b = pickNpcBubble({ role: 'adventurer', classId: 'bard', isBard: true, areaKind: 'settlement' }, rand)
      expect(bardPool.has(b) || advGeneric.has(b)).toBe(true)
      if (bardPool.has(b)) bardHits++
    }
    expect(bardHits).toBeGreaterThanOrEqual(30)

    // 2. 每個戰鬥職業只抽本職業或通用冒險者短句，且本職業占比高
    for (const cls of ALL_CLASSES) {
      if (cls === 'bard') continue
      const clsPool = new Set(CLASS_BUBBLES[cls])
      let clsHits = 0
      for (let i = 0; i < 50; i++) {
        const b = pickNpcBubble({ role: 'adventurer', subRole: 'adventurer', classId: cls }, rand)
        expect(clsPool.has(b) || advGeneric.has(b)).toBe(true)
        if (clsPool.has(b)) clsHits++
      }
      expect(clsHits, `${cls} should draw mostly class-specific lines`).toBeGreaterThanOrEqual(20)
    }

    // 3. 細分非戰鬥角色（皇族／貴族／神官／孩童／店員／商人／普通人）精準綁定各自詞庫
    for (const subRole of ['royal', 'noble', 'priest', 'child', 'staff', 'merchant', 'commoner'] as const) {
      const pool = new Set(ROLE_BUBBLES[subRole])
      for (let i = 0; i < 25; i++) {
        const b = pickNpcBubble({ role: 'commoner', subRole }, rand)
        expect(pool.has(b), `${subRole} leaked bubble: ${b}`).toBe(true)
      }
    }

    // 4. 避免與上一條氣泡重複
    const first = CLASS_BUBBLES.wizard![0]!
    for (let i = 0; i < 20; i++) {
      const next = pickNpcBubble({ role: 'adventurer', classId: 'wizard', lastBubble: first }, rand)
      expect(next).not.toBe(first)
    }
    const firstChat = CHAT_LINES[0]!
    for (let i = 0; i < 20; i++) {
      expect(pickChatBubble(rand, firstChat)).not.toBe(firstChat)
    }
  })
})

describe('realtime world clock & pause freeze', () => {
  it('ticks game minutes independently and completely freezes movement & clock when paused', () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('林恩', 'human', 'fighter')
    expect(game.state).not.toBeNull()
    expect(game.worldPaused).toBe(false)
    expect(game.canFreeMove()).toBe(true)

    const toMins = () => {
      const t = game.state!.time
      return t.day * 1440 + (t.hour ?? 0) * 60 + (t.minute ?? 0)
    }

    const t0 = toMins()
    // 模擬現實 1 秒（兩次 0.5s tick，每次 +1 遊戲分鐘 = +2 分鐘）
    expect(game.tickRealtimeClock(1)).toBe(true)
    expect(game.tickRealtimeClock(1)).toBe(true)
    expect(toMins()).toBe(t0 + 2)

    // 暫停後：禁止自由移動，且實時時鐘完全停止推進
    game.toggleWorldPause()
    expect(game.worldPaused).toBe(true)
    expect(game.canFreeMove()).toBe(false)
    const tPaused = toMins()
    expect(game.tickRealtimeClock(1)).toBe(false)
    expect(game.tickRealtimeClock(2)).toBe(false)
    expect(toMins()).toBe(tPaused)

    // 恢復後：重新允許移動與時鐘前進
    game.toggleWorldPause()
    expect(game.worldPaused).toBe(false)
    expect(game.canFreeMove()).toBe(true)
    expect(game.tickRealtimeClock(1)).toBe(true)
    expect(toMins()).toBe(tPaused + 1)
  })

  it('supports reference-counted world pause locks without clobbering manual pause', () => {
    setActivePinia(createPinia())
    const game = useGame()
    game.start('林恩', 'human', 'fighter')
    expect(game.worldPaused).toBe(false)

    // 打開手機「這裡」面板：加鎖後凍結時鐘，關閉面板後自動恢復
    game.acquireWorldPause('mobile-people-sheet')
    expect(game.worldPaused).toBe(true)
    expect(game.canFreeMove()).toBe(false)
    expect(game.tickRealtimeClock(1)).toBe(false)

    game.releaseWorldPause('mobile-people-sheet')
    expect(game.worldPaused).toBe(false)
    expect(game.canFreeMove()).toBe(true)
    expect(game.tickRealtimeClock(1)).toBe(true)

    // 若玩家原本就手動暫停，開關人物面板不應把手動暫停取消掉
    game.setWorldPaused(true)
    game.acquireWorldPause('mobile-people-sheet')
    expect(game.worldPaused).toBe(true)
    game.releaseWorldPause('mobile-people-sheet')
    expect(game.worldPaused).toBe(true)

    // 玩家點擊「繼續」時應清空暫停鎖，讓世界立即恢復
    game.acquireWorldPause('mobile-people-sheet')
    game.setWorldPaused(false)
    expect(game.worldPaused).toBe(false)
  })
})

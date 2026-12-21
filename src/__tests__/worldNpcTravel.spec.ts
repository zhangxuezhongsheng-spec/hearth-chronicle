import { describe, expect, it } from 'vitest'
import { geography } from '@/engine/data'
import { enterLocation } from '@/engine/grid'
import { startNpcJourney } from '@/engine/npcJourney'
import { generateNpc, registerNpc } from '@/engine/npcs'
import { tracesOf } from '@/engine/npcTrace'
import { peopleHere } from '@/engine/population'
import {
  bypassRoadEncounter,
  engageRoadEncounter,
  leaveSide,
  peekNextRoadEncounter,
  startJourney,
} from '@/engine/road'
import { ensureRelationship } from '@/engine/social'
import { newGame, withRng } from '@/engine/state'
import {
  rollWorldNpcMeeting,
  seedWorldNpcJourneys,
  WORLD_NPC_KNOWN_CHANCE,
  WORLD_NPC_STRANGER_CHANCE,
  worldNpcTravelers,
} from '@/engine/worldNpcTravel'

function findRoadPair(): { from: string; to: string } {
  for (const r of geography.routes) {
    if (r.mode !== 'road') continue
    const a = geography.locations.find((l) => l.id === r.a && l.type !== 'dungeon' && !l.requires)
    const b = geography.locations.find((l) => l.id === r.b && l.type !== 'dungeon' && !l.requires)
    if (a && b) return { from: a.id, to: b.id }
  }
  throw new Error('No road pair found')
}

describe('大世界跨城旅行 NPC 展示與官道偶遇系統', () => {
  it('seedWorldNpcJourneys 會讓非當前城的跨城角色踏上官道，並由 worldNpcTravelers 輸出大世界渲染快照', () => {
    const pair = findRoadPair()
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 101, birthplace: pair.from })
    enterLocation(state)

    const added = seedWorldNpcJourneys(state, 10)
    expect(added).toBeGreaterThan(0)

    const list = worldNpcTravelers(state)
    expect(list.length).toBeGreaterThan(0)
    for (const t of list) {
      expect(t.originId).not.toBe(pair.from)
      expect(t.progress).toBeGreaterThan(0)
      expect(t.progress).toBeLessThan(1)
      expect(t.spriteId.length).toBeGreaterThan(0)
      expect(t.originName.length).toBeGreaterThan(0)
      expect(t.destinationName.length).toBeGreaterThan(0)
    }

    // 連續時間預測（extraDays）：在未結算整天前，進度必須隨 extraDays 平滑單調推進，不改動原存檔且不瞬移
    const sample = list[0]!
    const beforeRemaining = state.npcJourneys![sample.id]!.remainingDays
    const atQuarter = worldNpcTravelers(state, 0.08).find((x) => x.id === sample.id)!
    const atHalf = worldNpcTravelers(state, 0.16).find((x) => x.id === sample.id)!
    expect(state.npcJourneys![sample.id]!.remainingDays).toBe(beforeRemaining)
    if (atQuarter.fromId === sample.fromId && atQuarter.toId === sample.toId) {
      expect(atQuarter.progress).toBeGreaterThanOrEqual(sample.progress)
    }
    if (atHalf.fromId === atQuarter.fromId && atHalf.toId === atQuarter.toId) {
      expect(atHalf.progress).toBeGreaterThanOrEqual(atQuarter.progress)
    }
  })

  it('rollWorldNpcMeeting 按調低後的約 4%~8% 機率觸發，且同一趟旅途最多觸發 1 次、同一 NPC 只判定一次', () => {
    const pair = findRoadPair()
    let knownHits = 0
    let strangerHits = 0
    const trials = 320

    for (let i = 0; i < trials; i++) {
      const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 1000 + i, birthplace: pair.from })
      enterLocation(state)
      state.money_cc = 50000
      startJourney(state, pair.to)
      state.npcJourneys = {}

      const rec = registerNpc(state, withRng(state, (rng) => generateNpc(state, rng, { level: 3, location: pair.to, class: 'ranger' })))
      if (i < trials / 2) ensureRelationship(state, rec)
      const j = startNpcJourney({
        npcId: rec.id,
        origin: pair.to,
        destination: pair.from,
        atGate: { location: pair.to, gate: `${pair.to}/gate` },
        destinationGate: `${pair.from}/gate`,
        day: state.time.day,
      })!
      // 放在路段正中央，確保與玩家同路段距離在交會半徑內
      j.remainingDays = j.legs[0]!.days * 0.5
      state.npcJourneys[rec.id] = j

      const hit = rollWorldNpcMeeting(state, {
        cellIndex: 1,
        legFromId: pair.from,
        legToId: pair.to,
        legProgress: 0.5,
        modeName: '官道',
      })
      // 無論是否命中，checkedNpcMeetings 必須記住此人避免重複彈窗
      expect(state.road!.checkedNpcMeetings).toContain(rec.id)
      if (hit) {
        if (i < trials / 2) knownHits++
        else strangerHits++
        delete state.road!.pendingNpcMeeting
        // 再判定一次必須為 null（不可對同一人重複觸發）
        expect(rollWorldNpcMeeting(state, {
          cellIndex: 2,
          legFromId: pair.from,
          legToId: pair.to,
          legProgress: 0.52,
          modeName: '官道',
          chanceOverride: 1,
        })).toBeNull()
      }
    }

    const knownRate = knownHits / (trials / 2)
    const strangerRate = strangerHits / (trials / 2)
    expect(WORLD_NPC_KNOWN_CHANCE).toBeCloseTo(0.08)
    expect(WORLD_NPC_STRANGER_CHANCE).toBeCloseTo(0.04)
    expect(knownRate).toBeGreaterThan(0.02)
    expect(knownRate).toBeLessThan(0.18)
    expect(strangerRate).toBeGreaterThan(0.005)
    expect(strangerRate).toBeLessThan(0.12)
  })

  it('官道偶遇端到端：上前攀談會把該 NPC 真實擺進局部官道地圖並寫入足跡，離開後無縫回到大世界；選擇揮手致意則直接繼續趕路', () => {
    const pair = findRoadPair()
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 55, birthplace: pair.from })
    enterLocation(state)
    state.money_cc = 50000
    startJourney(state, pair.to)

    const rec = registerNpc(state, withRng(state, (rng) => generateNpc(state, rng, { level: 4, location: pair.to, class: 'bard' })))
    ensureRelationship(state, rec)
    const j = startNpcJourney({
      npcId: rec.id,
      origin: pair.to,
      destination: pair.from,
      atGate: { location: pair.to, gate: `${pair.to}/gate` },
      destinationGate: `${pair.from}/gate`,
      day: state.time.day,
    })!
    j.remainingDays = j.legs[0]!.days * 0.5
    state.npcJourneys = { [rec.id]: j }

    // 強制觸發一次偶遇（100% 測試路徑）
    const meeting = rollWorldNpcMeeting(state, {
      cellIndex: 1,
      legFromId: pair.from,
      legToId: pair.to,
      legProgress: 0.5,
      modeName: '官道',
      chanceOverride: 1,
    })
    expect(meeting).not.toBeNull()

    // peekNextRoadEncounter 應回傳 category === 'npc'
    const scout = peekNextRoadEncounter(state)
    expect(scout?.category).toBe('npc')
    expect(scout?.npcMeeting?.npcId).toBe(rec.id)

    // 測試「上前攀談」：進入臨時局部地圖且該 NPC 真實出現在 peopleHere(state) 中
    engageRoadEncounter(state)
    expect(state.side?.roadNpc?.id).toBe(rec.id)
    expect(state.road?.pendingNpcMeeting).toBeUndefined()
    const present = peopleHere(state)
    expect(present.some((p) => p.rec.id === rec.id)).toBe(true)
    expect(tracesOf(state, rec.id).some((t) => t.action.includes('偶遇攀談'))).toBe(true)

    // 離開局部地圖回到大世界道路
    leaveSide(state)
    expect(state.side).toBeUndefined()
    expect(state.position?.area).toBe('road')

    // 測試「揮手致意・繼續趕路」
    state.road!.pendingNpcMeeting = { ...meeting!, cellIndex: (state.position?.x ?? 0) + 1 }
    bypassRoadEncounter(state, 'manual')
    expect(state.road?.pendingNpcMeeting).toBeUndefined()
    expect(state.side).toBeUndefined()
    expect(state.road?.log?.some((e) => e.badge === '擦肩而過')).toBe(true)
  })
})

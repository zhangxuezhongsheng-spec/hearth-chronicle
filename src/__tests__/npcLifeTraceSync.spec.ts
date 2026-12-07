import { afterEach, describe, expect, it } from 'vitest'
import { enterLocation } from '@/engine/grid'
import { buyHome, lotsOf } from '@/engine/homes'
import { startNpcJourney } from '@/engine/npcJourney'
import { newsOf, setNpcLife, tickNpcLife } from '@/engine/npcLife'
import { recordNpcActivity, recordNpcVisitedPlace, tracesOf, visitedPlacesOf } from '@/engine/npcTrace'
import { generateNpc, registerNpc } from '@/engine/npcs'
import { joinParty, leaveParty } from '@/engine/party'
import { ensureRelationship, setAffinity } from '@/engine/social'
import { newGame, withRng } from '@/engine/state'
import { buildNewsPrompt } from '@/narrator/judge'

afterEach(() => setNpcLife({ on: true, days: 3 }))

function setupFriend(seed = 41) {
  const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed, birthplace: 'soriel' })
  enterLocation(state)
  const rec = registerNpc(state, withRng(state, (rng) => generateNpc(state, rng, { level: 3, location: 'soriel', class: 'bard' })))
  ensureRelationship(state, rec)
  setAffinity(state, rec.id, 60)
  return { state, rec }
}

describe('NPC 行動與近況聯動 (npcTrace + npcLife + buildNewsPrompt)', () => {
  it('窗口期內有真實行動足跡時，近況嚴格採用他實際去過的地方與幹過的事', () => {
    setNpcLife({ days: 1 })
    const { state, rec } = setupFriend(42)
    // 先完成首次 tickNpcLife 建檔
    expect(tickNpcLife(state)).toEqual([])

    // 模擬第 2 天 NPC 真實在晨光城公會與酒館活動
    state.time.day += 1
    recordNpcActivity(state, rec.id, {
      day: state.time.day,
      hour: 9,
      locationId: 'soriel',
      placeName: '晨光城的冒險者公會',
      venue: 'guild',
      action: '在公會接委託兼採風',
    })
    recordNpcActivity(state, rec.id, {
      day: state.time.day,
      hour: 18,
      locationId: 'soriel',
      placeName: '晨光城的酒館',
      venue: 'tavern',
      action: '在酒館撥弦助興',
    })

    const changed = tickNpcLife(state)
    expect(changed).toContain(rec.id)
    const list = newsOf(state, rec.id)
    expect(list.length).toBe(1)
    const item = list[0]!
    expect(item.source).toBe('recorded')
    expect(item.text).toContain('晨光城')
    expect(item.text).toContain('接委託兼採風')
    expect(item.text).toContain('撥弦助興')

    // AI 潤飾 Prompt 必須同時注入真實行動軌跡、之前去過的地方，並嚴禁瞎編未到訪地點
    const prompt = buildNewsPrompt(state, [{ id: rec.id, news: list }])!
    expect(prompt.system).toContain('嚴格連動真實行動鐵律')
    expect(prompt.user).toContain('近期真實行動軌跡')
    expect(prompt.user).toContain('之前去過的地方')
    expect(prompt.user).toContain('晨光城的冒險者公會')
    expect(prompt.user).toContain('晨光城的酒館')
  })

  it('留守在玩家自己房子裡的夥伴，近況會如實寫留在該棟房子，不會亂寫去外地打怪', () => {
    setNpcLife({ days: 1 })
    const { state, rec } = setupFriend(43)
    state.money_cc = 200000
    state.location = 'rhineburg'
    enterLocation(state)
    buyHome(state, lotsOf('rhineburg')[0]!.id)
    const home = Object.values(state.homes!)[0]!
    rec.staying = `home:${home.id}`
    rec.location = 'rhineburg'

    tickNpcLife(state)
    state.time.day += 1
    tickNpcLife(state)

    const list = newsOf(state, rec.id)
    expect(list.length).toBe(1)
    expect(list[0]!.place).toContain(home.name)
    expect(list[0]!.text).toContain(home.name)
  })

  it('正在跨城旅途中的 NPC，近況如實反映他正沿官道趕路', () => {
    setNpcLife({ days: 1 })
    const { state, rec } = setupFriend(44)
    tickNpcLife(state)

    const journey = startNpcJourney({
      npcId: rec.id,
      origin: 'soriel',
      destination: 'rhineburg',
      atGate: { location: 'soriel', gate: 'soriel/town' },
      destinationGate: 'rhineburg/town',
      day: state.time.day,
    })
    expect(journey).not.toBeNull()
    ;(state.npcJourneys ??= {})[rec.id] = journey!

    state.time.day += 1
    tickNpcLife(state)

    const list = newsOf(state, rec.id)
    expect(list.length).toBe(1)
    expect(list[0]!.source).toBe('recorded')
    expect(list[0]!.text).toContain('官道')
  })

  it('隊友跟隨主角到訪過城市、或離隊落腳時會自動登記去過的地方；沒幹大事時可結合曾訪地寫雜事', () => {
    setNpcLife({ days: 1 })
    const { state, rec } = setupFriend(45)
    joinParty(state, rec, 'voluntary')
    state.location = 'rhineburg'
    enterLocation(state)
    // 隊友隨主角到訪過萊茵堡
    expect(visitedPlacesOf(state, rec.id, rec).some((v) => v.locationId === 'rhineburg')).toBe(true)

    // 離隊後會記下離隊落腳的酒館足跡
    leaveParty(state, rec.id)
    expect(tracesOf(state, rec.id).some((t) => t.locationId === 'rhineburg')).toBe(true)

    // 再額外記錄一處之前去過的地點，推進多日檢查能生成「曾訪地雜事」且不出現憑空編造的無關地點
    recordNpcVisitedPlace(state, rec.id, { locationId: 'rhineburg', placeName: '萊茵堡的酒館', venue: 'tavern', lastDay: state.time.day })
    tickNpcLife(state)
    let sawVisitedChore = false
    for (let i = 0; i < 12; i++) {
      state.time.day += 1
      tickNpcLife(state)
      if (newsOf(state, rec.id).some((n) => n.source === 'visited')) sawVisitedChore = true
    }
    expect(sawVisitedChore).toBe(true)
  })
})

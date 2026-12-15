import { describe, expect, it } from 'vitest'
import { newGame } from '../engine/state'
import { cellAt, getArea, walkable } from '../engine/grid'
import {
  buildCampArea,
  campPeopleHere,
  campStationAt,
  campTemplateFor,
  enterCampMap,
  resolveCampDiceDefaultOpponent,
} from '../engine/campMaps'
import {
  allRosterMembers,
  campCompanions,
  joinPartyOrReserve,
  MAX_CAMP_RESERVE,
  MAX_COMBAT_PARTY,
  moveCombatMemberToReserve,
  moveReserveMemberToCombat,
  previewCampCommonerRecruit,
  recruitCommonerToCamp,
  settleCampReserveOnWake,
  swapCombatAndReserve,
} from '../engine/campRoster'
import { collectAreaPurposeSpots, syncNpcAgents, tickWorldEcosystem } from '../engine/freeMove'
import { ensureLifeSkills, LIFE_SKILL_DEFS, LIFE_SKILL_IDS } from '../engine/lifeSkills'
import type { Character, NpcRecord } from '../engine/types'
import type { RestPlace } from '../engine/rest'

function bfsReachable(area: ReturnType<typeof buildCampArea>, start: { x: number; y: number }): Set<string> {
  const seen = new Set<string>()
  const q: Array<{ x: number; y: number }> = [start]
  seen.add(`${start.x},${start.y}`)
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
  while (q.length) {
    const cur = q.shift()!
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const k = `${nx},${ny}`
      if (seen.has(k)) continue
      const c = cellAt(area, nx, ny)
      if (!c || !walkable(c)) continue
      seen.add(k)
      q.push({ x: nx, y: ny })
    }
  }
  return seen
}

function makeDummyAdventurer(id: string, name: string, cls = 'fighter'): Character {
  return {
    id,
    name,
    isPlayer: false,
    gender: 'female',
    race: 'human',
    class: cls,
    level: 4,
    xp: 0,
    hp: 36,
    max_hp: 36,
    stamina: 60,
    max_stamina: 60,
    attrs: { str: 14, dex: 12, int: 10, fai: 10, cha: 12 },
    attrPoints: 0,
    proficiencies: {},
    abilities: [],
    equipment: {},
    status: [],
    conditions: [],
    tags: [],
    bond: 'companion',
  }
}

function makeAdventurerNpc(id: string, name: string, cls = 'fighter'): NpcRecord {
  return {
    id,
    name,
    kind: 'adventurer',
    gender: 'female',
    race: 'human',
    class: cls,
    level: 4,
    location: 'dawnlight',
    hire_cc: 100,
    personality: '爽朗可靠的冒險者',
    appearance: '身著皮甲與披風',
  }
}

function registerTestCommoner(
  state: ReturnType<typeof newGame>,
  id: string,
  name: string,
  occupation: string,
  profession: NpcRecord['profession'],
): NpcRecord {
  const rec: NpcRecord = {
    id,
    name,
    kind: 'commoner',
    race: 'human',
    gender: 'female',
    occupation,
    profession,
    location: state.location,
    hire_cc: 0,
    personality: '熱心勤快的居民',
    appearance: '穿著樸素整潔的日常服飾',
    tags: ['commoner'],
  }
  ;(state.npcs ??= {})[id] = rec
  return rec
}

function mkState(seed: number) {
  return newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    seed,
    birthplace: 'dawnlight',
  })
}

describe('2.5D 寬敞長休營地地圖與隨機站位系統', () => {
  const places: RestPlace[] = ['inn', 'camp', 'home', 'safe', 'barracks']

  it('全部 5 套營地模板行列對齊、四大實體設施精準命中且所有同伴站位連通可走', () => {
    const s = mkState(20261215)
    for (const place of places) {
      const tpl = campTemplateFor(place)
      expect(tpl.rows.length).toBe(tpl.height)
      for (const row of tpl.rows) {
        expect(row.length).toBe(tpl.width)
      }
      const area = buildCampArea(s, place)
      expect(area.width).toBeGreaterThanOrEqual(21)
      expect(area.height).toBeGreaterThanOrEqual(15)

      // 驗證四大設施座標與格型
      const cookCell = cellAt(area, tpl.stations.cook.x, tpl.stations.cook.y)
      expect(cookCell?.kind === 'fireplace' || cookCell?.kind === 'safe').toBe(true)
      expect(campStationAt(place, tpl.stations.cook.x, tpl.stations.cook.y)?.kind).toBe('cook')

      const diceCell = cellAt(area, tpl.stations.dice.x, tpl.stations.dice.y)
      expect(diceCell?.kind).toBe('table')
      expect(campStationAt(place, tpl.stations.dice.x, tpl.stations.dice.y)?.kind).toBe('dice')

      const rosterCell = cellAt(area, tpl.stations.roster.x, tpl.stations.roster.y)
      expect(rosterCell?.kind).toBe('board')
      expect(campStationAt(place, tpl.stations.roster.x, tpl.stations.roster.y)?.kind).toBe('roster')

      for (const sl of tpl.stations.sleep) {
        expect(cellAt(area, sl.x, sl.y)?.kind).toBe('bed')
        expect(campStationAt(place, sl.x, sl.y)?.kind).toBe('sleep')
      }

      // 驗證主角入口與全部 11 個同伴站位均可走且從入口 BFS 連通
      const entryCell = cellAt(area, tpl.entry.x, tpl.entry.y)
      expect(walkable(entryCell)).toBe(true)
      const reach = bfsReachable(area, tpl.entry)
      for (const spot of tpl.companionSpots) {
        expect(walkable(cellAt(area, spot.x, spot.y))).toBe(true)
        expect(reach.has(`${spot.x},${spot.y}`)).toBe(true)
      }

      // 驗證每個營地都能掃描出自主漫步 POI（含室內與星夜野外營地）
      const pois = collectAreaPurposeSpots(area)
      expect(pois.length).toBeGreaterThan(8)
    }
  })

  it('每次長休同伴站位皆不同，棋盤桌旁必有預設對手且可依即時位置聯動', () => {
    const s = mkState(778899)
    s.money_cc = 5000
    s.party.push(
      makeDummyAdventurer('adv_a', '艾琳', 'rogue'),
      makeDummyAdventurer('adv_b', '馬庫斯', 'paladin'),
      makeDummyAdventurer('adv_c', '薇拉', 'mage'),
    )
    const chefRec = registerTestCommoner(s, 'npc_chef_test', '老湯姆', '酒館廚師', 'cook')
    const bardRec = registerTestCommoner(s, 'npc_bard_test', '蕾娜', '旅團歌姬', 'performer')
    expect(recruitCommonerToCamp(s, chefRec).ok).toBe(true)
    expect(recruitCommonerToCamp(s, bardRec).ok).toBe(true)

    // 第一次進入旅店套房長休
    enterCampMap(s, 'inn', [])
    const innArea = getArea(s, 'camp/inn')
    const placements1 = { ...(s.campSession?.companionPlacements ?? {}) }
    const host1 = s.campSession?.diceHostNpcId
    expect(host1).toBeTruthy()
    expect(campCompanions(s).some((m) => m.id === host1)).toBe(true)

    // 全部 5 位同伴（3 戰鬥隊友 + 2 營地普通人）均現身營地且座標互不重疊
    const present = campPeopleHere(s, innArea, { x: 10, y: 12 })
    expect(present.length).toBe(5)
    const coordSet = new Set(present.map((p) => `${p.x},${p.y}`))
    expect(coordSet.size).toBe(5)

    // 依即時 NPC 位置判定棋盤對手：若把蕾娜移動到棋盤桌旁，預設對手立刻鎖定蕾娜
    const tpl = campTemplateFor('inn')
    const liveMap = new Map<string, { fx: number; fy: number }>([
      ['adv_a', { fx: 4.5, fy: 4.5 }],
      ['npc_bard_test', { fx: tpl.stations.dice.x - 0.8, fy: tpl.stations.dice.y + 0.2 }],
    ])
    expect(resolveCampDiceDefaultOpponent(s, liveMap)).toBe('npc_bard_test')

    // 第二次進入長休（先清空上一次 campSession 模擬重新開長休）：站位會隨不同種子重新洗牌
    s.campSession = undefined
    s.time.day += 1
    enterCampMap(s, 'inn', [])
    const placements2 = s.campSession?.companionPlacements ?? {}
    const anyMoved = Object.keys(placements1).some(
      (id) => placements1[id]?.x !== placements2[id]?.x || placements1[id]?.y !== placements2[id]?.y,
    )
    expect(anyMoved).toBe(true)
  })

  it('星夜林間營地內同伴能透過 tickWorldEcosystem 自主移動與互動', () => {
    const s = mkState(112233)
    s.party.push(makeDummyAdventurer('adv_x', '凱爾', 'ranger'), makeDummyAdventurer('adv_y', '梅林', 'bard'))
    enterCampMap(s, 'camp', [])
    const area = getArea(s, 'camp/wild')
    const present = campPeopleHere(s, area, { x: 11, y: 14 })
    const agents = syncNpcAgents(
      new Map(),
      present.map((p) => ({
        id: p.rec.id,
        x: p.x,
        y: p.y,
        role: 'adventurer' as const,
        subRole: 'adventurer' as const,
        isAdventurer: true,
        isBard: p.rec.id === 'adv_y',
      })),
    )
    const startPos = new Map([...agents.values()].map((a) => [a.id, { x: a.fx, y: a.fy }]))
    // 模擬 25 秒營地自主活動
    for (let step = 0; step < 500; step++) {
      tickWorldEcosystem(area, agents, new Map(), 0.05, { x: 11.5, y: 14.5 }, false)
    }
    const movedSomeone = [...agents.values()].some((a) => {
      const sp = startPos.get(a.id)!
      return Math.hypot(a.fx - sp.x, a.fy - sp.y) > 0.25
    })
    expect(movedSomeone).toBe(true)
  })
})

describe('8 人隊伍編制（4 戰鬥 + 4 營地備戰）與普通人後勤生活技能結算', () => {
  it('冒險者滿 4 人後自動進營地備戰，長休可自由換班，但普通人嚴格鎖定於營地絕不進戰鬥隊', () => {
    const s = mkState(9001)
    s.money_cc = 5000

    // 填滿 4 人戰鬥隊（主角 + 3 冒險者）
    for (let i = 1; i <= 3; i++) {
      const res = joinPartyOrReserve(s, makeAdventurerNpc(`adv_${i}`, `戰士${i}`), 'voluntary')
      expect(res.placedIn).toBe('combat')
    }
    expect(s.party.length).toBe(MAX_COMBAT_PARTY)

    // 第 5 人冒險者自動進入營地備戰
    const fifth = joinPartyOrReserve(s, makeAdventurerNpc('adv_4', '遊俠四號', 'ranger'), 'voluntary')
    expect(fifth.placedIn).toBe('reserve')
    expect(s.campReserve?.length).toBe(1)

    // 招募普通人廚師進入營地後勤
    const chef = registerTestCommoner(s, 'commoner_chef', '胖大叔皮埃爾', '酒館大廚', 'cook')
    const preview = previewCampCommonerRecruit(s, chef)
    expect(preview.allowed).toBe(true)
    expect(preview.skillId).toBe('cooking')
    const recRes = recruitCommonerToCamp(s, chef)
    expect(recRes.ok).toBe(true)
    expect(recRes.member?.campOnly).toBe(true)
    expect(s.campReserve?.length).toBe(2)
    expect(allRosterMembers(s).length).toBe(6)

    // 非長休營地無法換班
    expect(swapCombatAndReserve(s, 'adv_1', 'adv_4').ok).toBe(false)

    // 進入長休營地後：備戰冒險者可與戰鬥隊友自由對調
    enterCampMap(s, 'inn', [])
    const sw = swapCombatAndReserve(s, 'adv_1', 'adv_4')
    expect(sw.ok).toBe(true)
    expect(s.party.some((m) => m.id === 'adv_4')).toBe(true)
    expect(s.campReserve?.some((m) => m.id === 'adv_1')).toBe(true)

    // 戰鬥隊友調入備戰後，戰鬥隊留出空位；但普通人依然絕對禁止進入戰鬥隊！
    expect(moveCombatMemberToReserve(s, 'adv_2').ok).toBe(true)
    expect(s.party.length).toBe(3)
    const blocked1 = moveReserveMemberToCombat(s, chef.id)
    expect(blocked1.ok).toBe(false)
    expect(blocked1.error).toContain('普通人')

    const blocked2 = swapCombatAndReserve(s, 'adv_3', chef.id)
    expect(blocked2.ok).toBe(false)
    expect(s.party.some((m) => m.id === chef.id)).toBe(false)

    // 備戰冒險者正常補位進戰鬥隊
    expect(moveReserveMemberToCombat(s, 'adv_1').ok).toBe(true)
    expect(s.party.length).toBe(4)
  })

  it('生活技能包含 12 項（新增歌詠與營地演藝），且普通人長休蘇醒實際產出美食、藥水、食材、歌詠演奏與晨間 Buff', () => {
    expect(LIFE_SKILL_IDS).toContain('camp_minstrel')
    expect(LIFE_SKILL_DEFS.camp_minstrel.campSynergy).toBeTruthy()
    expect(LIFE_SKILL_DEFS.cooking.campSynergy).toBeTruthy()

    const s = mkState(424242)
    s.money_cc = 5000
    s.party.push(makeDummyAdventurer('adv_guard', '羅蘭', 'paladin'))

    const chef = registerTestCommoner(s, 'c_chef', '瑪莎大嬸', '城鎮名廚', 'cook')
    const minstrel = registerTestCommoner(s, 'c_bard', '絲緹拉', '旅團歌姬', 'performer')
    const fisher = registerTestCommoner(s, 'c_fish', '老漁翁巴頓', '河岸漁夫', 'fisher')
    const alchemist = registerTestCommoner(s, 'c_alch', '艾薇兒', '草藥藥師', 'alchemist')

    for (const r of [chef, minstrel, fisher, alchemist]) {
      const res = recruitCommonerToCamp(s, r)
      expect(res.ok).toBe(true)
    }
    expect(s.campReserve?.length).toBe(MAX_CAMP_RESERVE)

    // 調高大廚與歌姬的生活熟練度，測試高熟練度自動給多道料理與高階演奏 Buff
    const chefMem = s.campReserve!.find((m) => m.id === 'c_chef')!
    const bardMem = s.campReserve!.find((m) => m.id === 'c_bard')!
    ensureLifeSkills(chefMem).skills.cooking.level = 160
    ensureLifeSkills(bardMem).skills.camp_minstrel.level = 150

    const invBefore = s.inventory.reduce((sum, it) => sum + it.qty, 0)
    const settlement = settleCampReserveOnWake(s)

    expect(settlement.entries.length).toBe(4)
    expect(settlement.minstrelLine).toBeTruthy()
    expect(settlement.appliedBuffs).toContain('camp_chef_meal')
    expect(settlement.appliedBuffs).toContain('camp_anthem')
    expect(settlement.appliedBuffs).toContain('camp_scout_sense')
    expect(settlement.appliedBuffs).toContain('camp_herbal_ward')

    // 驗證行囊實際增加了大廚料理、漁夫鮮魚與藥師藥水
    const invAfter = s.inventory.reduce((sum, it) => sum + it.qty, 0)
    expect(invAfter).toBeGreaterThan(invBefore + 2)
    expect(settlement.gainedItems.length).toBeGreaterThanOrEqual(3)

    // 驗證全體戰鬥隊員（含主角與羅蘭）都獲得了長休營地晨間 Buff
    for (const fighter of s.party) {
      expect(fighter.status).toContain('camp_chef_meal')
      expect(fighter.status).toContain('camp_anthem')
    }
  })
})

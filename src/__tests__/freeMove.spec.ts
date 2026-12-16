import { describe, expect, it } from 'vitest'
import {
  clearLiveNpcPurposes,
  collectAreaPurposeSpots,
  dirFromVector,
  findSmoothPath,
  getLiveNpcPurpose,
  hasClearLine,
  isPointWalkable,
  MONSTER_DETECT_RANGE,
  nearestWalkablePoint,
  slideMove,
  syncMonsterAgents,
  syncNpcAgents,
  tickNpcAgents,
  tickWorldEcosystem,
} from '@/engine/freeMove'
import { npcActivities } from '@/engine/data'
import { cellAt, currentArea, engageCellEncounter, isRevealed, placeOutside, position, stepFreeCell, walkable, type Area, type Cell, type CellKind } from '@/engine/grid'
import { initializeWorldPopulation, peopleHere, syncWorldNpcMovement } from '@/engine/population'
import { newGame } from '@/engine/state'

function makeTestArea(width: number, height: number, walls: [number, number][] = [], kind: Area['kind'] = 'settlement'): Area {
  const wallSet = new Set(walls.map(([x, y]) => `${x},${y}`))
  const cells: Cell[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k: CellKind = wallSet.has(`${x},${y}`) ? 'wall' : 'floor'
      cells.push({ kind: k })
    }
  }
  return {
    key: `test:${kind}:${width}x${height}`,
    location: 'dawnlight',
    name: '測試區域',
    kind,
    width,
    height,
    cells,
    revealed: Array.from({ length: width * height }, (_, i) => i),
  }
}

describe('freeMove continuous navigation', () => {
  it('allows arbitrary floating-point movement and slides smoothly along walls', () => {
    // 7x7 地圖，在 (3, 3) 放一堵牆
    const area = makeTestArea(7, 7, [[3, 3]])
    expect(isPointWalkable(area, 2.5, 3.5)).toBe(true)
    expect(isPointWalkable(area, 3.5, 3.5)).toBe(false)

    // 貼近牆左側，斜向往右下方走：X 被牆擋住，但 Y 軸應該能順滑滑行不卡死
    const start = { x: 2.75, y: 3.5 }
    const res = slideMove(area, start, 0.12, 0.15)
    expect(res.blocked).toBe(false)
    expect(res.pos.x).toBeCloseTo(start.x, 5)
    expect(res.pos.y).toBeGreaterThan(start.y + 0.1)
    expect(isPointWalkable(area, res.pos.x, res.pos.y)).toBe(true)
  })

  it('walks straight at arbitrary angles when clear, and curves smoothly around walls', () => {
    const open = makeTestArea(9, 9)
    const direct = findSmoothPath(open, { x: 1.5, y: 1.5 }, { x: 6.3, y: 4.1 })
    expect(direct).not.toBeNull()
    expect(direct!).toHaveLength(1)
    expect(direct![0]!.x).toBeCloseTo(6.3, 4)
    expect(direct![0]!.y).toBeCloseTo(4.1, 4)

    // 中間放一道縱向牆 (4, 1..6)，僅留最底端 (4, 7) 與最頂端 (4, 0) 通過
    const walled = makeTestArea(9, 9, [[4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [4, 6]])
    const from = { x: 1.5, y: 4.5 }
    const to = { x: 7.2, y: 4.2 }
    const path = findSmoothPath(walled, from, to)
    expect(path).not.toBeNull()
    expect(path!.length).toBeGreaterThan(1)
    // 驗證整條平滑路徑每段都不穿牆且終點抵達目標
    let prev = from
    for (const wp of path!) {
      expect(hasClearLine(walled, prev, wp)).toBe(true)
      prev = wp
    }
    expect(prev.x).toBeCloseTo(to.x, 2)
    expect(prev.y).toBeCloseTo(to.y, 2)
  })

  it('snaps clicks on impassable walls and wall-adjacent edges to the nearest walkable point', () => {
    const area = makeTestArea(7, 7, [[3, 3]])
    const snapped = nearestWalkablePoint(area, { x: 3.4, y: 3.6 })
    expect(snapped).not.toBeNull()
    expect(isPointWalkable(area, snapped!.x, snapped!.y)).toBe(true)
    expect(Math.hypot(snapped!.x - 3.4, snapped!.y - 3.6)).toBeLessThan(1.5)

    // 點在可通行格 (2, 3) 緊貼牆 (3, 3) 的最右側邊緣 (2.95, 3.5)，應該貼著牆邊停在 ~2.76 而不是退回格心 2.5
    const edgeSnap = nearestWalkablePoint(area, { x: 2.95, y: 3.5 })
    expect(edgeSnap).not.toBeNull()
    expect(isPointWalkable(area, edgeSnap!.x, edgeSnap!.y)).toBe(true)
    expect(edgeSnap!.x).toBeGreaterThan(2.68)
    expect(edgeSnap!.x).toBeLessThan(2.78)
    expect(edgeSnap!.y).toBeCloseTo(3.5, 3)
  })

  it('maps movement vectors cleanly to 4 facing directions', () => {
    expect(dirFromVector(0.8, 0.2)).toBe('right')
    expect(dirFromVector(-0.8, 0.1)).toBe('left')
    expect(dirFromVector(0.1, -0.7)).toBe('up')
    expect(dirFromVector(-0.1, 0.9)).toBe('down')
    expect(dirFromVector(0, 0, 'left')).toBe('left')
  })
})

describe('autonomous NPC simulation', () => {
  it('makes NPCs autonomously wander, keep staff near counter, chat face-to-face, and face nearby player', () => {
    const area = makeTestArea(11, 11)
    const agents = syncNpcAgents(new Map(), [
      { id: 'npc_commoner_1', x: 3, y: 5, role: 'commoner' },
      { id: 'npc_child_1', x: 6, y: 5, role: 'child' },
      { id: 'npc_staff_1', x: 8, y: 8, role: 'staff' },
      { id: 'npc_chat_a', x: 2, y: 2, role: 'commoner' },
      { id: 'npc_chat_b', x: 3, y: 2, role: 'commoner' },
    ])

    // 記錄初始位置
    const initPos = new Map(Array.from(agents.values()).map((a) => [a.id, { x: a.fx, y: a.fy }]))
    let sawWalking = false
    let sawChatOrBubble = false

    // 主角遠遠站在 (10.5, 10.5) 一動不動，模擬 12 秒（dt = 0.05s 共 240 幀）
    const playerFar = { x: 10.5, y: 10.5 }
    for (let i = 0; i < 240; i++) {
      tickNpcAgents(area, agents, 0.05, playerFar)
      for (const a of agents.values()) {
        if (a.walking) sawWalking = true
        if (a.state === 'chat' || a.bubble) sawChatOrBubble = true
      }
    }

    expect(sawWalking).toBe(true)
    expect(sawChatOrBubble).toBe(true)

    // 至少有非職員 NPC 產生了實際連續位移
    const movedCount = ['npc_commoner_1', 'npc_child_1', 'npc_chat_a', 'npc_chat_b'].filter((id) => {
      const a = agents.get(id)!
      const p0 = initPos.get(id)!
      return Math.hypot(a.fx - p0.x, a.fy - p0.y) > 0.2
    }).length
    expect(movedCount).toBeGreaterThan(0)

    // 店鋪職員應保持在櫃台原位附近
    const staff = agents.get('npc_staff_1')!
    expect(Math.hypot(staff.fx - staff.homeX, staff.fy - staff.homeY)).toBeLessThan(2.2)

    // 主角走到某位空閒 NPC 右側，NPC 會禮貌轉身面向主角
    const solo = syncNpcAgents(new Map(), [{ id: 'npc_polite', x: 5, y: 5, role: 'special' }])
    const polite = solo.get('npc_polite')!
    polite.state = 'idle'
    polite.walking = false
    polite.timer = 10
    polite.dir = 'left'
    tickNpcAgents(area, solo, 0.05, { x: 6.4, y: 5.5 })
    expect(polite.dir).toBe('right')
  })
})

describe('stepFreeCell engine integration', () => {
  it('moves position and reveals fog without jumping world time, and ignores road areas', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 7, birthplace: 'dawnlight' })
    const area = currentArea(state)
    expect(area.kind).toBe('settlement')

    const p0 = position(state)
    const toMins = () => state.time.day * 1440 + (state.time.hour ?? 0) * 60 + (state.time.minute ?? 0)
    const t0 = toMins()

    // 找一個相鄰可通行格（支持斜角或正交）
    let target: [number, number] | null = null
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const nx = p0.x + dx
      const ny = p0.y + dy
      if (walkable(cellAt(area, nx, ny))) {
        target = [nx, ny]
        break
      }
    }
    expect(target).not.toBeNull()

    stepFreeCell(state, target![0], target![1], 1.4)
    const p1 = position(state)
    expect(p1.x).toBe(target![0])
    expect(p1.y).toBe(target![1])
    expect(isRevealed(area, target![0], target![1])).toBe(true)
    // 實時時鐘由獨立時間循環推進（每秒 +2 遊戲分鐘），主角走路不再突跳世界時間
    const t1 = toMins()
    expect(t1).toBe(t0)

    // road 區域不允許 stepFreeCell 介入，維持跨城原機制
    const roadArea = makeTestArea(6, 1, [], 'road')
    state.areas = { ...(state.areas ?? {}), [roadArea.key]: roadArea }
    state.position = { area: roadArea.key, x: 0, y: 0 }
    const tRoad = toMins()
    const roadRes = stepFreeCell(state, 1, 0, 1)
    expect(roadRes).toEqual({})
    expect(position(state).x).toBe(0)
    expect(toMins()).toBe(tRoad)
  })
})

describe('live monster ecosystem & 2-4 adventurer squads', () => {
  it('forms persistent 2-4 adventurer squads at world init and engages wild monsters even with clock-driven npcMovement', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 11, birthplace: 'dawnlight' })
    initializeWorldPopulation(state)
    state.time.hour = 14
    state.time.minute = 30
    syncWorldNpcMovement(state)
    placeOutside(state)
    const wild = currentArea(state)
    expect(wild.kind).toBe('wild')

    // 確認野外會隨機刷新普通怪與精英怪
    const hasNormal = wild.cells.some((c) => !c.done && c.kind === 'encounter' && c.group?.length)
    const hasElite = wild.cells.some((c) => !c.done && c.kind === 'elite' && c.group?.length)
    expect(hasNormal).toBe(true)
    expect(hasElite).toBe(true)

    // 確認開局持久編組的 2–4 人冒險者小隊（不額外生人）已存在於全城並能在野外透過 peopleHere 辨識
    const dawnlightSquads = new Map<string, number>()
    for (const id of state.rosters?.dawnlight?.members ?? []) {
      const g = state.npcs?.[id]?.group
      if (g) dawnlightSquads.set(g, (dawnlightSquads.get(g) ?? 0) + 1)
    }
    expect(dawnlightSquads.size).toBeGreaterThanOrEqual(2)
    for (const sz of dawnlightSquads.values()) {
      expect(sz).toBeGreaterThanOrEqual(2)
      expect(sz).toBeLessThanOrEqual(4)
    }

    // 驗證野外所有帶 npcMovement 的冒險者都會參與 tickWorldEcosystem，遇普通怪能觸發交戰與支援標籤
    const here = peopleHere(state)
    const advs = here.filter((p) => p.kind === 'adventurer')
    expect(advs.length).toBeGreaterThanOrEqual(1)
    const monsters = syncMonsterAgents(wild, new Map())
    const normalMon = [...monsters.values()].find((m) => m.tier === 'normal')!
    expect(normalMon).toBeDefined()
    const agents = syncNpcAgents(new Map(), advs.map((p) => ({
      id: p.rec.id, x: p.x, y: p.y, role: 'adventurer', isAdventurer: true, squadKey: p.squadKey,
    })))
    // 模擬某位帶 npcMovement 的冒險者巡邏經過普通怪 1.5 格內
    const fighter = [...agents.values()][0]!
    fighter.fx = normalMon.fx - 1.2
    fighter.fy = normalMon.fy
    const movingClock = new Set<string>()
    for (let i = 0; i < 60; i++) {
      tickWorldEcosystem(wild, agents, monsters, 0.05, { x: 0.5, y: 0.5 }, false, movingClock)
    }
    expect(normalMon.state).toBe('fight')
    expect(normalMon.engagedAllyIds).toContain(fighter.id)
    expect(fighter.state).toBe('fight')
  })

  it('removes static red-sword/skull step triggers and engages combat only via live monster contact/support', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 15, birthplace: 'dawnlight' })
    const wild = makeTestArea(9, 9, [], 'wild')
    wild.cells[4 * 9 + 4] = { kind: 'encounter', group: [['goblin', 2]] }
    wild.cells[4 * 9 + 5] = { kind: 'elite', group: [['goblin', 3]] }
    state.areas = { ...(state.areas ?? {}), [wild.key]: wild }
    state.position = { area: wild.key, x: 3, y: 4 }

    // 踩上原本的 encounter / elite 格不再憑空觸發靜態紅劍／紅骷髏戰鬥
    const r1 = stepFreeCell(state, 4, 4, 1)
    expect(r1.combat).toBeUndefined()
    expect(state.combat).toBeUndefined()
    const r2 = stepFreeCell(state, 5, 4, 1)
    expect(r2.combat).toBeUndefined()
    expect(state.combat).toBeUndefined()

    // 透過活體怪物卡牌主動開戰（engageCellEncounter，無交戰 NPC 時直接開戰）
    const engaged = engageCellEncounter(state, 5, 4)
    expect(engaged.combat).toBeDefined()
    expect(state.combat).toBeDefined()
    expect(state.combat?.scene).toContain('精英強敵')
  })

  it('enforces strict assist rules: non-squad NPCs never join ongoing fights, normal fights block player assist, overwhelming disparity allows assist, and outskirts vs Boss maps have clear level tiers', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 88, birthplace: 'dawnlight' })
    const wild = makeTestArea(13, 13, [], 'wild')
    // 放一隻郊外低級怪（Lv1 哥布林）與一隻高階強敵（Lv7 荊棘巨人）
    wild.cells[6 * 13 + 4] = { kind: 'encounter', group: [['goblin', 2]] }
    wild.cells[6 * 13 + 9] = { kind: 'encounter', group: [['thorn_colossus', 1], ['corrupted_treant', 1]] }
    state.areas = { ...(state.areas ?? {}), [wild.key]: wild }
    state.position = { area: wild.key, x: 2, y: 6 }

    // 註冊 3 名冒險者：sqA 隊（ally1 + ally2，Lv2）與路人獨行俠 stranger（Lv2，不同隊）
    state.npcs = {
      ...(state.npcs ?? {}),
      ally_a1: { id: 'ally_a1', name: '阿爾文', gender: 'male', race: 'human', class: 'fighter', level: 2, group: 'sq_alpha', generated: true } as never,
      ally_a2: { id: 'ally_a2', name: '貝拉', gender: 'female', race: 'human', class: 'ranger', level: 2, group: 'sq_alpha', generated: true } as never,
      stranger_b: { id: 'stranger_b', name: '路過傭兵', gender: 'male', race: 'human', class: 'fighter', level: 2, generated: true } as never,
    }

    const monsters = syncMonsterAgents(wild, new Map())
    const lowMon = monsters.get(`${wild.key}:4,6`)!
    const highMon = monsters.get(`${wild.key}:9,6`)!
    expect(lowMon.maxLevel).toBe(1)
    expect(highMon.maxLevel).toBe(7)

    // 規則 1：ally_a1 與低級哥布林開打時，同隊 ally_a2 會協同參戰，但緊貼 0.6 格內的非同隊路人 stranger_b 絕不加入！
    const npcs = syncNpcAgents(new Map(), [
      { id: 'ally_a1', x: 4, y: 6, role: 'adventurer', isAdventurer: true, squadKey: 'sq_alpha', level: 2 },
      { id: 'ally_a2', x: 4, y: 5, role: 'adventurer', isAdventurer: true, squadKey: 'sq_alpha', level: 2 },
      { id: 'stranger_b', x: 5, y: 6, role: 'adventurer', isAdventurer: true, level: 2 },
    ])
    npcs.get('ally_a1')!.fx = 4.5
    npcs.get('ally_a1')!.fy = 6.5
    npcs.get('ally_a2')!.fx = 4.6
    npcs.get('ally_a2')!.fy = 5.8
    npcs.get('stranger_b')!.fx = 5.1
    npcs.get('stranger_b')!.fy = 6.5
    for (let i = 0; i < 30; i++) {
      tickWorldEcosystem(wild, npcs, monsters, 0.05, { x: 1, y: 1 }, false)
    }
    expect(lowMon.state).toBe('fight')
    expect(lowMon.engagedAllyIds).toContain('ally_a1')
    expect(lowMon.engagedAllyIds).toContain('ally_a2')
    expect(lowMon.engagedAllyIds).not.toContain('stranger_b')

    // 規則 2：低級哥布林（Lv1）vs Lv2 冒險者勢均力敵 → canAssist=false，玩家試圖助戰會被攔截
    expect(lowMon.canAssist).toBe(false)
    const blockedRes = engageCellEncounter(state, 4, 6, { allies: lowMon.engagedAllyIds, support: true })
    expect(blockedRes.combat).toBeUndefined()
    expect(blockedRes.blocked).toContain('常規交戰不可助戰')

    // 規則 3：高階強敵（Lv7 荊棘巨人＋Lv6 腐化樹人）vs Lv2 路人獨行俠 → 實力懸殊巨大，canAssist=true，允許玩家助戰且不拉入無關路人
    const npcsHigh = syncNpcAgents(new Map(), [
      { id: 'stranger_b', x: 9, y: 6, role: 'adventurer', isAdventurer: true, level: 2 },
      { id: 'ally_a1', x: 10, y: 6, role: 'adventurer', isAdventurer: true, squadKey: 'sq_alpha', level: 2 },
    ])
    npcsHigh.get('stranger_b')!.fx = 9.5
    npcsHigh.get('stranger_b')!.fy = 6.5
    npcsHigh.get('ally_a1')!.fx = 10.2
    npcsHigh.get('ally_a1')!.fy = 6.5
    for (let i = 0; i < 30; i++) {
      tickWorldEcosystem(wild, npcsHigh, monsters, 0.05, { x: 1, y: 1 }, false)
    }
    expect(highMon.state).toBe('fight')
    expect(highMon.engagedAllyIds).toEqual(['stranger_b'])
    expect(highMon.canAssist).toBe(true)

    const assistRes = engageCellEncounter(state, 9, 6, { allies: ['stranger_b', 'ally_a1'], support: true })
    expect(assistRes.combat).toBeDefined()
    expect(assistRes.combat?.scene).toContain('危急助戰')
    // 即使傳入非同隊路人 ally_a1，也會被 filterSameSquadAllies 濾掉，只保留交戰者 stranger_b
    const alliedIds = assistRes.combat!.combatants.filter((c) => c.side === 'party' && c.npcId).map((c) => c.npcId)
    expect(alliedIds).toEqual(['stranger_b'])
  })

  it('enforces 2-tile detection: normal monster & adventurer chase and fight; monsters never chase player', () => {
    const wild = makeTestArea(13, 13, [], 'wild')
    wild.cells[6 * 13 + 6] = { kind: 'encounter', group: [['goblin', 2]] }
    const monsters = syncMonsterAgents(wild, new Map())
    const mon = [...monsters.values()][0]!

    // 情況 A：只有玩家緊貼在 1.2 格內（偵測範圍 2 格內），怪物絕不主動追擊玩家！
    const noNpcs = new Map()
    const pcNear = { x: mon.fx + 1.2, y: mon.fy }
    for (let i = 0; i < 40; i++) {
      tickWorldEcosystem(wild, noNpcs, monsters, 0.05, pcNear, false)
      expect(mon.state).not.toBe('chase')
      expect(mon.chaseTargetId).toBeNull()
    }

    // 情況 B：冒險者在 3.5 格之外（大於 2 格偵測範圍）→ 互不追擊
    mon.fx = 6.5
    mon.fy = 6.5
    mon.state = 'idle'
    mon.timer = 10
    const farAdvMap = syncNpcAgents(new Map(), [{ id: 'adv_far', x: 10, y: 6, role: 'adventurer', isAdventurer: true }])
    const farAdv = farAdvMap.get('adv_far')!
    farAdv.timer = 10
    tickWorldEcosystem(wild, farAdvMap, monsters, 0.05, { x: 1.5, y: 1.5 }, false)
    expect(Math.hypot(farAdv.fx - mon.fx, farAdv.fy - mon.fy)).toBeGreaterThan(MONSTER_DETECT_RANGE)
    expect(mon.state).not.toBe('chase')
    expect(farAdv.state).not.toBe('chase')

    // 情況 C：冒險者進入 2 格內（1.7 格）→ 雙方互相偵測追擊並爆發交戰，彈出支援標籤（engagedAllyIds 非空）
    farAdv.fx = mon.fx + 1.7
    farAdv.fy = mon.fy
    for (let i = 0; i < 50; i++) {
      tickWorldEcosystem(wild, farAdvMap, monsters, 0.05, { x: 1.5, y: 1.5 }, false)
    }
    expect(mon.state).toBe('fight')
    expect(mon.engagedAllyIds).toContain('adv_far')
    expect(farAdv.state).toBe('fight')
  })

  it('elite monsters never attack first; solo adventurer flees while 2-4 squad attacks elite', () => {
    const wild = makeTestArea(15, 15, [], 'wild')
    wild.cells[7 * 15 + 7] = { kind: 'elite', group: [['orc', 2]] }
    const monsters = syncMonsterAgents(wild, new Map())
    const elite = [...monsters.values()][0]!
    expect(elite.tier).toBe('elite')

    // 1) 單人冒險者在 2 格內遇見精英怪：精英怪不主動追擊，單人冒險者立刻掉頭逃離！
    const soloMap = syncNpcAgents(new Map(), [{ id: 'adv_solo', x: 8, y: 7, role: 'adventurer', isAdventurer: true }])
    const solo = soloMap.get('adv_solo')!
    solo.fx = elite.fx + 1.5
    solo.fy = elite.fy
    const startDist = Math.hypot(solo.fx - elite.fx, solo.fy - elite.fy)

    for (let i = 0; i < 40; i++) {
      tickWorldEcosystem(wild, soloMap, monsters, 0.05, { x: 1.5, y: 1.5 }, false)
      expect(elite.state).not.toBe('chase')
      expect(elite.chaseTargetId).toBeNull()
    }
    const afterDist = Math.hypot(solo.fx - elite.fx, solo.fy - elite.fy)
    expect(afterDist).toBeGreaterThan(startDist + 1.2)
    expect(elite.state).not.toBe('fight')

    // 2) 3 人冒險者隊伍在 2 格內遇見精英怪：全隊主動追擊圍攻，接敵後爆發交戰並彈出支援標籤！
    elite.fx = 7.5
    elite.fy = 7.5
    elite.state = 'idle'
    elite.timer = 10
    const squadMap = syncNpcAgents(new Map(), [
      { id: 'sq_1', x: 9, y: 7, role: 'adventurer', isAdventurer: true, squadKey: 'sq_alpha' },
      { id: 'sq_2', x: 9, y: 8, role: 'adventurer', isAdventurer: true, squadKey: 'sq_alpha' },
      { id: 'sq_3', x: 8, y: 8, role: 'adventurer', isAdventurer: true, squadKey: 'sq_alpha' },
    ])
    for (let i = 0; i < 60; i++) {
      tickWorldEcosystem(wild, squadMap, monsters, 0.05, { x: 1.5, y: 1.5 }, false)
    }
    expect(elite.state).toBe('fight')
    expect(elite.engagedAllyIds.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps dungeon normal and elite monsters completely stationary at their guard posts', () => {
    const dungeon = makeTestArea(11, 11, [], 'dungeon')
    dungeon.cells[4 * 11 + 4] = { kind: 'encounter', group: [['skeleton', 2]] }
    dungeon.cells[6 * 11 + 6] = { kind: 'elite', group: [['skeleton', 4]] }
    const monsters = syncMonsterAgents(dungeon, new Map())
    expect(monsters.size).toBe(2)

    const initial = new Map([...monsters.values()].map((m) => [m.id, { x: m.fx, y: m.fy }]))
    const advMap = syncNpcAgents(new Map(), [{ id: 'adv_dng', x: 5, y: 4, role: 'adventurer', isAdventurer: true }])
    for (let i = 0; i < 80; i++) {
      tickWorldEcosystem(dungeon, advMap, monsters, 0.05, { x: 4.5, y: 5.5 }, false)
    }
    for (const m of monsters.values()) {
      expect(m.stationary).toBe(true)
      const p0 = initial.get(m.id)!
      expect(m.fx).toBeCloseTo(p0.x, 5)
      expect(m.fy).toBeCloseTo(p0.y, 5)
    }
  })

  it('autonomous NPCs keep roaming when the player stands completely still (even near player or in tight alleys)', () => {
    // 構造一條狹窄走廊（僅第 3 行可通行）與寬敞廣場，檢驗玩家靜止不動時附近與狹道 NPC 皆能自主移動
    const walls: [number, number][] = []
    for (let x = 0; x < 11; x++) {
      walls.push([x, 2], [x, 4])
    }
    const alley = makeTestArea(11, 7, walls, 'settlement')
    const agents = syncNpcAgents(new Map(), [
      { id: 'near_pc', x: 5, y: 3, role: 'commoner' },
      { id: 'alley_staff', x: 2, y: 3, role: 'staff' },
      { id: 'roam_child', x: 8, y: 3, role: 'child' },
    ])
    const startPos = new Map([...agents.values()].map((a) => [a.id, { x: a.fx, y: a.fy }]))
    const maxShift = new Map([...agents.values()].map((a) => [a.id, 0]))
    // 玩家就站在 near_pc 隔壁 0.8 格處且全程靜止（pcMoving = false）
    const pcStill = { x: 4.7, y: 3.5 }

    // 推進 8 秒模擬時間（160 幀 × 0.05s）
    for (let i = 0; i < 160; i++) {
      tickNpcAgents(alley, agents, 0.05, pcStill, false)
      for (const a of agents.values()) {
        const s = startPos.get(a.id)!
        const d = Math.hypot(a.fx - s.x, a.fy - s.y)
        if (d > (maxShift.get(a.id) ?? 0)) maxShift.set(a.id, d)
      }
    }

    // 緊貼玩家的 near_pc 短暫致意後應恢復自由漫步，不該永久定身
    expect(maxShift.get('near_pc')!).toBeGreaterThan(0.45)
    // 狹窄走道的店員與孩童也都能透過兜底探路自主走動
    expect(maxShift.get('alley_staff')!).toBeGreaterThan(0.35)
    expect(maxShift.get('roam_child')!).toBeGreaterThan(0.6)
  })

  it('gives adventurers and civilians purposeful POI behavior at tavern tables/counters and market stalls', () => {
    clearLiveNpcPurposes()
    // 1) 構造室內酒館（有木桌 table、吧台 counter、酒館標記 tavern）
    const tavern = makeTestArea(11, 9, [], 'settlement')
    tavern.key = 'test/bank_t_in'
    tavern.name = '河谷鎮・渡橋旅人酒館'
    tavern.indoor = true
    tavern.cells[1 * 11 + 5] = { kind: 'tavern' }
    tavern.cells[2 * 11 + 4] = { kind: 'counter' }
    tavern.cells[2 * 11 + 5] = { kind: 'counter' }
    tavern.cells[2 * 11 + 6] = { kind: 'counter' }
    tavern.cells[5 * 11 + 3] = { kind: 'table' }
    tavern.cells[5 * 11 + 7] = { kind: 'table' }

    const tavernSpots = collectAreaPurposeSpots(tavern)
    expect(tavernSpots.some((s) => s.kind === 'table')).toBe(true)
    expect(tavernSpots.some((s) => s.kind === 'counter')).toBe(true)

    const tavernAgents = syncNpcAgents(new Map(), [
      { id: 'adv_tavern_1', x: 1, y: 7, role: 'adventurer', isAdventurer: true },
      { id: 'adv_tavern_2', x: 9, y: 7, role: 'adventurer', isAdventurer: true },
    ])
    for (let i = 0; i < 220; i++) {
      tickNpcAgents(tavern, tavernAgents, 0.05, { x: 0.5, y: 0.5 }, false)
    }
    for (const id of ['adv_tavern_1', 'adv_tavern_2']) {
      const a = tavernAgents.get(id)!
      expect(['table', 'counter']).toContain(a.purposeKind)
      expect(a.purposeText).toBeTruthy()
      expect(getLiveNpcPurpose(tavern.key, id)).toBe(a.purposeText)
      expect(a.purposeText).not.toContain('靜靜地站著')
    }

    // 2) 構造室外集市街道（有市集攤位 stall、營業攤主、委託公告欄 board）
    const market = makeTestArea(13, 10, [], 'settlement')
    market.key = 'test/market_street'
    market.name = '河谷鎮・河岸區'
    market.cells[3 * 13 + 4] = { kind: 'stall' }
    market.cells[3 * 13 + 8] = { kind: 'board' }

    const marketAgents = syncNpcAgents(new Map(), [
      { id: 'vendor_1', x: 4, y: 3, role: 'merchant', anchored: true, working: true },
      { id: 'adv_buyer', x: 4, y: 7, role: 'adventurer', isAdventurer: true },
    ])
    for (let i = 0; i < 200; i++) {
      tickNpcAgents(market, marketAgents, 0.05, { x: 12.2, y: 9.2 }, false)
    }
    const buyer = marketAgents.get('adv_buyer')!
    expect(['stall', 'board']).toContain(buyer.purposeKind)
    expect(buyer.purposeText).toBeTruthy()
    expect(getLiveNpcPurpose(market.key, 'adv_buyer')).toBe(buyer.purposeText)

    // 營業攤主會偶爾在自家攤位周邊自然踱步、不會僵死站樁，但始終不離開自己攤位（<= 1.15 格）
    const vendor = marketAgents.get('vendor_1')!
    let vendorMaxDist = 0
    for (let i = 0; i < 240; i++) {
      tickNpcAgents(market, marketAgents, 0.05, { x: 12.2, y: 9.2 }, false)
      const d = Math.hypot(vendor.fx - vendor.homeX, vendor.fy - vendor.homeY)
      if (d > vendorMaxDist) vendorMaxDist = d
    }
    expect(vendorMaxDist).toBeGreaterThan(0.25)
    expect(vendorMaxDist).toBeLessThanOrEqual(1.15)

    // 3) 確認活動表不再包含空洞的「一個人靜靜地站著」
    const allLines = npcActivities.rules.flatMap((r) => r.list)
    expect(allLines.some((l) => l.includes('一個人靜靜地站著'))).toBe(false)
    clearLiveNpcPurposes()
  })
})

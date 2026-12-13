import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { gainXp, recalc } from '@/engine/character'
import { itemDef } from '@/engine/data'
import { currentArea, enterLocation, standOn } from '@/engine/grid'
import { npcRecord } from '@/engine/npcs'
import { joinParty, pcOf } from '@/engine/party'
import { Rng } from '@/engine/rng'
import {
  bypassRoadEncounter,
  engageRoadEncounter,
  leaveSide,
  peekNextRoadEncounter,
  ROAD_KEY,
  roadJourneySnapshot,
} from '@/engine/road'
import { newGame } from '@/engine/state'
import { VANILLA, VANILLA_NAME } from '@/stores/content'
import { useGame } from '@/stores/game'
import { parseSaveFile } from '@/stores/saves'
import {
  createCartoonAdventurer,
  extractPartyVisualMembers,
  MAX_VISUAL_PARTY,
  resolveScreenDirection,
} from '@/components/worldmap/partyCartoonModels'
import { useFastTravelController } from '@/components/worldmap/useFastTravelController'
import { WorldAtlas3D } from '@/components/worldmap/worldAtlas3D'

function setupTraveler(seed = 7) {
  const state = newGame({ name: '亨利', race: 'human', classId: 'fighter', seed, birthplace: 'soriel' })
  enterLocation(state)
  standOn(state, 'gate')
  state.money_cc = 2000
  state.guild!.rank = 'E'
  const game = useGame()
  game.state = state
  return game
}

describe('Kingdom Come style 3D world map fast travel & encounter choices', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('slows down on encountering an event, focuses camera on hero, and resumes marching when choosing NOT to participate', () => {
    const game = setupTraveler()
    game.travel('dawnlight')
    expect(game.state!.road).toBeDefined()

    const roadArea = game.state!.areas![ROAD_KEY]!
    // Make cell 1 a road choice event and remaining middle cells plain road
    roadArea.cells[1] = {
      ...roadArea.cells[1]!,
      kind: 'event',
      event: { tier: 'normal', template: 'stuck_wagon' },
    }
    for (let i = 2; i < roadArea.cells.length - 1; i++) {
      if (roadArea.cells[i]!.kind !== 'waypoint') {
        roadArea.cells[i] = { ...roadArea.cells[i]!, kind: 'road', event: undefined, group: undefined }
      }
    }

    const focusCues: { wx: number; wz: number; dist: number }[] = []
    let arrivedDest = ''
    const ctrl = useFastTravelController({
      onFocusTraveler: (cue) => focusCues.push(cue),
      onArrived: (d) => { arrivedDest = d },
    })

    // Advance until slowing starts — encounter card MUST pop up on the exact same tick as deceleration begins!
    for (let step = 0; step < 30 && !ctrl.slowingForEvent.value; step++) {
      ctrl.tickFastTravel(0.12, { wx: -55, wz: -20 })
    }

    // 1. Slows down, focuses camera on hero, and pops up right-side encounter card simultaneously
    expect(ctrl.slowingForEvent.value).toBe(true)
    expect(ctrl.activeEncounter.value).not.toBeNull()
    expect(focusCues.length).toBe(1)
    expect(focusCues[0]!.dist).toBeLessThan(30)
    expect(ctrl.activeEncounter.value).toMatchObject({
      cellIndex: 1,
      title: '陷在泥裡的馬車',
    })

    // 2. Player chooses NOT to participate -> bypasses and continues moving to destination
    ctrl.chooseBypass()
    expect(ctrl.activeEncounter.value).toBeNull()
    expect(ctrl.slowingForEvent.value).toBe(false)
    expect(game.state!.position!.x).toBe(1)
    expect(currentArea(game.state!).key).toBe(ROAD_KEY)

    // Keep ticking until arriving at Dawnlight
    for (let step = 0; step < 120 && game.state!.road; step++) {
      ctrl.tickFastTravel(0.15, { wx: -40, wz: -18 })
    }
    expect(game.state!.road).toBeUndefined()
    expect(game.state!.location).toBe('dawnlight')
    expect(arrivedDest).toBe('dawnlight')
  })

  it('enters a randomly generated side map when choosing to PARTICIPATE, and resumes world-map travel after leaving the side map', () => {
    const game = setupTraveler(11)
    game.travel('albena')
    const roadArea = game.state!.areas![ROAD_KEY]!

    // Put a bandit/wolf ambush encounter on cell 1, clear remaining road cells
    roadArea.cells[1] = {
      ...roadArea.cells[1]!,
      kind: 'encounter',
      group: [['bandit', 2]],
      event: undefined,
    }
    for (let i = 2; i < roadArea.cells.length - 1; i++) {
      if (roadArea.cells[i]!.kind !== 'waypoint') {
        roadArea.cells[i] = { ...roadArea.cells[i]!, kind: 'road', event: undefined, group: undefined }
      }
    }

    const scout = peekNextRoadEncounter(game.state!)
    expect(scout).toBeTruthy()
    expect(scout?.category).toBe('combat')

    const ctrl = useFastTravelController()
    for (let step = 0; step < 30 && !ctrl.activeEncounter.value; step++) {
      ctrl.tickFastTravel(0.12, { wx: -60, wz: 5 })
    }
    expect(ctrl.activeEncounter.value?.category).toBe('combat')

    // Choose PARTICIPATE -> enters randomly generated local encounter map (side)
    ctrl.chooseEngage()
    expect(game.state!.side).toBeDefined()
    const sideArea = currentArea(game.state!)
    expect(sideArea.kind).toBe('side')
    expect(sideArea.cells.some((c) => c.kind === 'exit')).toBe(true)
    expect(sideArea.cells.some((c) => c.kind === 'encounter')).toBe(true)

    // Snapshot knows we are inside side map while journey remains active
    const midSnap = roadJourneySnapshot(game.state!, 0)
    expect(midSnap?.active).toBe(true)
    expect(midSnap?.inSideMap).toBe(true)
    expect(midSnap?.onWorldMap).toBe(false)

    // Leave the random encounter map -> back on 3D world map at exact spot, continue to Albena!
    game.leaveSide()
    expect(game.state!.side).toBeUndefined()
    expect(currentArea(game.state!).key).toBe(ROAD_KEY)
    expect(roadJourneySnapshot(game.state!, 0)?.onWorldMap).toBe(true)

    for (let step = 0; step < 120 && game.state!.road; step++) {
      ctrl.tickFastTravel(0.15, { wx: -62, wz: 12 })
    }
    expect(game.state!.road).toBeUndefined()
    expect(game.state!.location).toBe('albena')
  })

  it('supports direct engine helpers bypassRoadEncounter and engageRoadEncounter for narrative events', () => {
    const game = setupTraveler(19)
    game.travel('rivervale')
    const roadArea = game.state!.areas![ROAD_KEY]!
    roadArea.cells[1] = {
      ...roadArea.cells[1]!,
      kind: 'event',
      event: { tier: 'normal', template: 'wounded_traveler' },
    }
    engageRoadEncounter(game.state!)
    expect(game.state!.side).toBeDefined()
    expect(game.state!.roadEvent?.template).toBe('wounded_traveler')
    game.answerRoadEvent(0)
    expect(game.state!.roadEvent).toBeUndefined()
    leaveSide(game.state!)
    expect(currentArea(game.state!).key).toBe(ROAD_KEY)

    // Put another event on cell 2 and test bypass
    if (roadArea.cells[2] && roadArea.cells[2].kind !== 'arrive') {
      roadArea.cells[2] = {
        ...roadArea.cells[2]!,
        kind: 'event',
        event: { tier: 'normal', template: 'stuck_wagon' },
      }
      bypassRoadEncounter(game.state!)
      expect(game.state!.position!.x).toBe(2)
      expect(game.state!.side).toBeUndefined()
    }
  })

  it('uses built-in game pixel cartoon sprites (hero, npc_amber, and companion class sprites) and trails companions along 3D roads up to max 4 members', () => {
    const sampleParty = [
      { id: 'pc', name: '艾倫', race: 'human', class: 'fighter', isPlayer: true, appearance: '黑髮藍眼的年輕人類劍士' },
      { id: 'npc_amber', name: '琥珀', race: 'elf', class: 'rogue', appearance: '黑色短髮剪得參差不齊，尖耳上掛著小耳環，翠綠色的眼睛' },
      { id: 'npc_lina', name: '莉娜', race: 'catfolk', class: 'ranger', appearance: '淺沙黃色的貓耳與長尾' },
      { id: 'npc_aurelia', name: '奧菈莉婭', race: 'human', class: 'paladin', appearance: '亮金色長髮紮成高馬尾，碧藍色的眼睛' },
      { id: 'npc_extra', name: '額外同行者', race: 'dwarf', class: 'barbarian' },
    ]

    const visuals = extractPartyVisualMembers(sampleParty)
    expect(visuals.length).toBe(MAX_VISUAL_PARTY)
    expect(visuals.map((v) => v.id)).toEqual(['pc', 'npc_amber', 'npc_lina', 'npc_aurelia'])
    expect(visuals.map((v) => v.spriteId)).toEqual(['hero_fighter_m', 'npc_amber', 'npc_lina', 'npc_aurelia'])

    // Verify camera-relative 4-direction sprite facing
    expect(resolveScreenDirection(Math.PI / 2, 0)).toBe('right')
    expect(resolveScreenDirection(-Math.PI / 2, 0)).toBe('left')
    expect(resolveScreenDirection(Math.PI, 0)).toBe('up')
    expect(resolveScreenDirection(0, 0)).toBe('down')

    for (const v of visuals) {
      const rig = createCartoonAdventurer(v)
      expect(rig.spriteId).toBe(v.spriteId)
      expect(rig.sprite.isSprite).toBe(true)
      expect(rig.group.children.length).toBe(2) // ground contact shadow + pixel sprite
      rig.animate(1.25, 1.0, 0.4, false, Math.PI / 2, 0)
      rig.animate(2.0, 0.0, 0.8, true, -Math.PI / 2, 0)
      rig.dispose()
    }

    const atlas = new WorldAtlas3D(1)
    try {
      // 2-member party -> renders 2 following pixel sprites (hero + npc_amber)
      atlas.syncTraveler({
        active: true,
        fromId: 'soriel',
        toId: 'dawnlight',
        progress: 0.45,
        mode: 'road',
        moving: true,
        alert: false,
        party: visuals.slice(0, 2),
        tSec: 1.2,
        camDistAtlas: 28,
        camYaw: 0,
      })
      const poses2 = atlas.getTravelerPartyPoses()
      expect(poses2.length).toBe(2)
      expect(poses2.map((p) => p.spriteId)).toEqual(['hero_fighter_m', 'npc_amber'])

      // 4-member full party -> renders all 4 distinct non-overlapping positions along the road
      const leadPose = atlas.syncTraveler({
        active: true,
        fromId: 'soriel',
        toId: 'dawnlight',
        progress: 0.55,
        mode: 'road',
        moving: true,
        alert: false,
        party: visuals,
        tSec: 2.4,
        camDistAtlas: 28,
        camYaw: 0,
      })
      expect(leadPose).not.toBeNull()
      const poses4 = atlas.getTravelerPartyPoses()
      expect(poses4.length).toBe(4)
      expect(poses4.map((p) => p.spriteId)).toEqual(['hero_fighter_m', 'npc_amber', 'npc_lina', 'npc_aurelia'])

      for (let i = 1; i < poses4.length; i++) {
        const prev = poses4[i - 1]!
        const cur = poses4[i]!
        const dist = Math.hypot(cur.x - prev.x, cur.z - prev.z)
        expect(dist).toBeGreaterThan(0.45)
        expect(dist).toBeLessThan(3.5)
      }
    } finally {
      atlas.dispose()
    }
  })

  it('generates and validates the 4-member test save file (Protagonist + Amber + Lina + Aurelia) at saves/elondia-test-party-amber-4p.json', () => {
    const state = newGame({
      name: '艾倫',
      race: 'human',
      classId: 'fighter',
      gender: '男',
      appearance: '黑髮藍眼的年輕人類劍士，身披緋紅旅行披風，步伐穩健，腰佩鋼製長劍與紋章圓盾。',
      background: '自索里耶爾啟程的年輕冒險小隊隊長，與精靈盜賊琥珀、貓人遊俠莉娜、聖騎士奧菈莉婭結伴同行。',
      seed: 202604,
      birthplace: 'soriel',
    })

    // Upgrade protagonist to Lv.6 so the 4-person party has balanced mid-tier combat power
    const pc = pcOf(state)
    const rng = new Rng(202604)
    gainXp(pc, 4200, rng, true)
    recalc(pc)
    pc.hp = pc.maxHp
    pc.mp = pc.maxMp
    pc.stamina = pc.maxStamina

    state.world = { id: VANILLA, name: VANILLA_NAME }
    state.money_cc = 8800
    state.guild = { rank: 'C', merit: 600 }

    const rations = state.inventory.find((i) => i.name === '乾糧')
    if (rations) rations.qty = 40
    else state.inventory.push({ name: '乾糧', qty: 40 })
    if (itemDef('治療藥水') && !state.inventory.some((i) => i.name === '治療藥水')) {
      state.inventory.push({ name: '治療藥水', qty: 6 })
    }

    // Enter Soriel and stand right at the city gate, ready to travel immediately!
    enterLocation(state)
    standOn(state, 'gate')

    // Recruit Amber (琥珀) + 2 companions: Lina (莉娜) & Aurelia (奧菈莉婭)
    const companionIds = ['npc_amber', 'npc_lina', 'npc_aurelia'] as const
    for (const npcId of companionIds) {
      const rec = npcRecord(state, npcId)
      expect(rec).toBeDefined()
      joinParty(state, rec!, 'voluntary')
    }

    expect(state.party.length).toBe(4)
    expect(state.party.map((m) => m.name)).toEqual(['艾倫', '琥珀', '莉娜', '奧菈莉婭'])

    const savePayload = {
      state,
      narrations: {},
      usage: {},
    }
    const jsonText = JSON.stringify(savePayload, (k, v) => (k === 'pathCache' ? undefined : v), 2)

    // Verify official save parser & in-game previewImport both pass cleanly
    const parsed = parseSaveFile(jsonText)
    expect(parsed.state.party.length).toBe(4)
    expect(parsed.state.party.some((m) => m.id === 'npc_amber' && m.name === '琥珀')).toBe(true)

    const game = useGame()
    const preview = game.previewImport(jsonText, 'elondia-test-party-amber-4p.json')
    expect(preview.blocked).toBeUndefined()
    expect(preview.meta.pcName).toBe('艾倫')

    const outDir = path.resolve(process.cwd(), 'saves')
    fs.mkdirSync(outDir, { recursive: true })
    const outPath = path.join(outDir, 'elondia-test-party-amber-4p.json')
    fs.writeFileSync(outPath, jsonText, 'utf8')
    expect(fs.existsSync(outPath)).toBe(true)
  })
})

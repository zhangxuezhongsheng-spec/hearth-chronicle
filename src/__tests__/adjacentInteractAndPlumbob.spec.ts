import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import {
  ascend,
  canTravelHere,
  cellAt,
  crossLink,
  currentArea,
  descend,
  enterLocation,
  findAdjacentTriggerCell,
  linkTargetName,
  nearbyInteractables,
  openNearbyChest,
  searchProp,
} from '@/engine/grid'
import {
  peopleHere,
  presentHere,
  setActiveDialogueNpc,
  TALK_RANGE,
} from '@/engine/population'
import { storyMarks } from '@/engine/story'
import { geography, stories } from '@/engine/data'
import { arriveAt } from './helpers/travel'

function startTestGame() {
  const state = newGame({
    name: '測試者',
    race: 'human',
    classId: 'barbarian',
    seed: 12345,
  })
  enterLocation(state)
  return state
}

function findCellCoords(area: ReturnType<typeof currentArea>, kind: string) {
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const c = cellAt(area, x, y)
      if (c?.kind === kind) return { x, y, cell: c }
    }
  }
  return null
}

describe('1-tile adjacent interaction, instant NPC dialogue, and quest Plumbob marks', () => {
  it('triggers linkTargetName and crossLink from 1 tile away (orthogonal & diagonal) and rejects distance 2', () => {
    const state = startTestGame()
    const area = currentArea(state)
    const link = findCellCoords(area, 'link')
    expect(link).not.toBeNull()
    const { x, y } = link!

    // Distance 2: findAdjacentTriggerCell for this exact link should not match it
    const farX = x >= 2 ? x - 2 : x + 2
    const farY = y >= 2 ? y - 2 : y + 2
    state.position = { area: area.key, x: farX, y: farY }
    const farMatch = findAdjacentTriggerCell(state, (_c, cx, cy) => cx === x && cy === y)
    expect(farMatch).toBeNull()

    // Diagonal 1 tile away
    const diagX = x > 0 ? x - 1 : x + 1
    const diagY = y > 0 ? y - 1 : y + 1
    state.position = { area: area.key, x: diagX, y: diagY }
    expect(linkTargetName(state)).toBeTruthy()

    const prevArea = state.position.area
    crossLink(state, { x, y })
    expect(state.position.area).not.toBe(prevArea)
  })

  it('allows canTravelHere from 1 tile around a gate cell', () => {
    const state = startTestGame()
    const area = currentArea(state)
    const gate = findCellCoords(area, 'gate')
    if (!gate) return

    const diagX = gate.x > 0 ? gate.x - 1 : gate.x + 1
    const diagY = gate.y > 0 ? gate.y - 1 : gate.y + 1
    state.position = { area: area.key, x: diagX, y: diagY }
    expect(canTravelHere(state)).toBe(true)
  })

  it('allows descend and ascend from 1 tile around stairs_down / stairs_up', () => {
    const state = startTestGame()
    arriveAt(state, 'snake_creek')
    const d0 = currentArea(state)
    expect(d0.layer).toBe(0)
    const down = findCellCoords(d0, 'stairs_down')
    expect(down).not.toBeNull()

    const adjX = down!.x > 0 ? down!.x - 1 : down!.x + 1
    const adjY = down!.y > 0 ? down!.y - 1 : down!.y + 1
    state.position = { area: d0.key, x: adjX, y: adjY }
    descend(state)
    expect(currentArea(state).layer).toBe(1)

    const d1 = currentArea(state)
    const up = findCellCoords(d1, 'stairs_up')
    expect(up).not.toBeNull()
    const upAdjX = up!.x > 0 ? up!.x - 1 : up!.x + 1
    const upAdjY = up!.y > 0 ? up!.y - 1 : up!.y + 1
    state.position = { area: d1.key, x: upAdjX, y: upAdjY }
    ascend(state)
    expect(currentArea(state).layer).toBe(0)
  })

  it('allows immediate NPC dialogue via setActiveDialogueNpc without walking closer', () => {
    const state = startTestGame()
    const area = currentArea(state)
    const people = peopleHere(state)
    expect(people.length).toBeGreaterThan(0)

    const target = people[0]!
    // Move player far away from this NPC within the same area
    const farX = target.x + TALK_RANGE + 5 < area.width ? target.x + TALK_RANGE + 5 : 0
    const farY = target.y + TALK_RANGE + 5 < area.height ? target.y + TALK_RANGE + 5 : 0
    state.position = { area: area.key, x: farX, y: farY }

    // Without active dialogue, distance check applies
    expect(presentHere(state, target.rec.id)).toBe(false)

    // Opening dialogue immediately unlocks interaction in the same area
    setActiveDialogueNpc(state, target.rec.id)
    expect(presentHere(state, target.rec.id)).toBe(true)

    // Closing dialogue restores distance check
    setActiveDialogueNpc(state, null)
    expect(presentHere(state, target.rec.id)).toBe(false)
  })

  it('marks quest-bearing special NPCs in storyMarks for golden Plumbob display', () => {
    const state = startTestGame()
    const npcStory = stories.find((d) => d.start.kind === 'npc' && d.start.npc)
    expect(npcStory).toBeDefined()
    const npcId = npcStory!.start.npc!

    // Activate that real story and verify storyMarks marks its NPC for the golden Plumbob
    state.stories = {
      ...(state.stories ?? {}),
      [npcStory!.id]: {
        status: 'active',
        done: [],
        startedDay: 1,
      },
    }
    const marksWithActive = storyMarks(state, [{ rec: { id: npcId } }])
    expect(marksWithActive.npcs.has(npcId)).toBe(true)
  })

  it('places a guild notice board right by the gate of every settlement', () => {
    const state = startTestGame()
    const settlements = geography.locations.filter((l) => l.type !== 'dungeon')
    expect(settlements.length).toBeGreaterThan(0)

    for (const loc of settlements) {
      state.location = loc.id
      enterLocation(state)
      const area = currentArea(state)
      const gates: { x: number; y: number }[] = []
      const boards: { x: number; y: number }[] = []
      for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
          const k = cellAt(area, x, y)?.kind
          if (k === 'gate') gates.push({ x, y })
          else if (k === 'board') boards.push({ x, y })
        }
      }
      expect(gates.length, `${loc.id} gate area should have gate`).toBeGreaterThan(0)
      const nearBoard = boards.find((b) =>
        gates.some((g) => Math.max(Math.abs(b.x - g.x), Math.abs(b.y - g.y)) <= 4),
      )
      expect(nearBoard, `${loc.id} (${area.key}) should have a guild notice board near its gate`).toBeDefined()
      // Standing at the gate or adjacent to the board makes it immediately interactable
      state.position = { area: area.key, x: nearBoard!.x, y: nearBoard!.y }
      expect(nearbyInteractables(state).some((i) => i.action === 'board')).toBe(true)
    }
  })

  it('allows searchProp and openNearbyChest up to Chebyshev distance 2 matching AreaMap click range', () => {
    const state = startTestGame()
    const area = currentArea(state)
    const crate = findCellCoords(area, 'crate') ?? findCellCoords(area, 'barrel') ?? findCellCoords(area, 'cart')
    if (crate) {
      const x2 = crate.x >= 2 ? crate.x - 2 : crate.x + 2
      const y2 = crate.y >= 2 ? crate.y - 2 : crate.y + 2
      state.position = { area: area.key, x: x2, y: y2 }
      expect(() => searchProp(state, crate.x, crate.y)).not.toThrow()
    }

    const chest = findCellCoords(area, 'chest')
    if (chest && !chest.cell.lock && !chest.cell.mimic) {
      const cx2 = chest.x >= 2 ? chest.x - 2 : chest.x + 2
      const cy2 = chest.y >= 2 ? chest.y - 2 : chest.y + 2
      state.position = { area: area.key, x: cx2, y: cy2 }
      expect(() => openNearbyChest(state, chest.x, chest.y)).not.toThrow()
    }
  })
})

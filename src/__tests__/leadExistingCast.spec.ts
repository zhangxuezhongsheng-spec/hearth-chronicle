import { describe, expect, it } from 'vitest'
import { enterLocation } from '@/engine/grid'
import { leadExpired, leadTemplate, pickCast } from '@/engine/leadEvents'
import { ensureLeadPool } from '@/engine/leads'
import { areaOf } from '@/engine/population'
import { newGame } from '@/engine/state'
import { Rng } from '@/engine/rng'
import type { Lead, NpcRecord } from '@/engine/types'

function setup() {
  const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 6, birthplace: 'soriel' })
  enterLocation(state)
  const make = (id: string, extra: Partial<NpcRecord> = {}): NpcRecord => ({
    id, name: id, gender: 'male', race: 'human', class: 'fighter', location: 'soriel', level: 1, ...extra,
  } as NpcRecord)
  state.npcs = {}
  state.relationships = {}
  return { state, make }
}

describe('lead cast on-demand persistent generation', () => {
  it('generates persistent event adventurers with haunts without pulling visible local residents off-map', () => {
    const { state, make } = setup()
    const local = make('resident_visible', { haunts: [{ location: 'soriel', zone: 'town', weight: 1 }] })
    state.npcs = { [local.id]: local }
    state.rosters = { soriel: { members: [local.id], day: 1 } }
    state.npcMovement = {
      [local.id]: { position: { area: state.position!.area, x: 2.5, y: 2.5 }, target: { area: state.position!.area, x: 2.5, y: 2.5 }, status: 'arrived', updatedAt: 1440 },
    }
    const rng = new Rng(7)
    const cast = pickCast(state, rng, 2, 'central')
    expect(cast).toHaveLength(2)
    expect(new Set(cast).size).toBe(2)
    expect(cast).not.toContain(local.id)
    for (const id of cast) {
      const rec = state.npcs[id]!
      expect(rec).toBeDefined()
      expect(rec.haunts?.length).toBeGreaterThan(0)
      expect(rec.kind).toBe('adventurer')
    }
  })

  it('rolls real pools including character-cast events while keeping visible town residents on map', () => {
    let castEvents = 0
    let ordinaryEvents = 0
    for (let seed = 1; seed <= 40; seed++) {
      const { state, make } = setup()
      state.rngState = seed
      const resident = make('resident', { haunts: [{ location: 'soriel', zone: 'town', weight: 1 }] })
      state.npcs = { resident }
      state.time.hour = 12
      const areaBefore = areaOf(state, resident)
      expect(areaBefore).toBeTruthy()
      ensureLeadPool(state, 'central')
      for (const lead of state.leadPools?.central?.leads ?? []) {
        if (lead.event !== 'event') { ordinaryEvents++; continue }
        const needed = leadTemplate(lead.template)?.cast ?? 0
        expect((lead.cast ?? []).length).toBe(needed)
        if (needed > 0) castEvents++
      }
      expect(areaOf(state, resident)).toBe(areaBefore)
    }
    expect(castEvents).toBeGreaterThan(0)
    expect(ordinaryEvents).toBeGreaterThan(0)
  })

  it('skips unavailable acquaintances and generates persistent event NPCs instead of mutating them', () => {
    const { state, make } = setup()
    state.npcs = {
      dead: make('dead', { dead: true }), hostile: make('hostile', { hostile: true }),
      staying: make('staying', { staying: 'home' }), busy: make('busy', { group: 'group' }),
      high: make('high', { level: 99 }), remote: make('remote', { location: 'missing' }),
      captive: make('captive'), used: make('used'),
    }
    state.relationships = Object.fromEntries(Object.keys(state.npcs).map((id) => [id, { id, name: id, affinity: 30, met: 1 }])) as typeof state.relationships
    state.captives = { ...state.captives, npcs: ['captive'] } as typeof state.captives
    const cast = pickCast(state, new Rng(1), 2, 'central', new Set(['used']))
    expect(cast).toHaveLength(2)
    for (const id of cast) {
      expect(['dead', 'hostile', 'staying', 'busy', 'high', 'remote', 'captive', 'used']).not.toContain(id)
      expect(state.npcs[id]?.haunts?.length).toBeGreaterThan(0)
    }
  })

  it('does not delete an unfamiliar legacy or event-generated lead-prefixed NPC on expiry', () => {
    const { state, make } = setup()
    const rec = make('lead_legacy')
    state.npcs = { [rec.id]: rec }
    const lead = { event: 'event', cast: [rec.id], title: '事件', location: 'soriel' } as Lead
    leadExpired(state, lead)
    expect(state.npcs[rec.id]).toBe(rec)
  })
})

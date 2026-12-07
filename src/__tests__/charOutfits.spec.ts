import { describe, expect, it } from 'vitest'
import {
  activeCharOutfitLabel,
  getCharOutfitMode,
  hasCharOutfitOptions,
  isOutskirtsArea,
  resolveCharVariantId,
  setCharOutfitMode,
} from '@/engine/charOutfits'
import type { GameState } from '@/engine/types'
import { resolveCharSpriteId } from '@/components/ui/charSprites'
import { classifyNpcSprite } from '@/components/ui/npcSprites'
import { extractPartyVisualMembers } from '@/components/worldmap/partyCartoonModels'
import { builtinPortrait, resolveBuiltinPortrait } from '@/stores/portraits'

function makeMockState(opts: {
  areaKey?: string
  areaKind?: 'settlement' | 'wild' | 'road' | 'dungeon' | 'side' | 'special'
  inParty?: boolean
  travel?: boolean
}): GameState {
  const key = opts.areaKey ?? 'dawnlight/noble'
  const kind = opts.areaKind ?? 'settlement'
  const party: GameState['party'] = [
    { id: 'pc', name: '主角', race: 'human', class: 'fighter', isPlayer: true } as GameState['party'][number],
  ]
  if (opts.inParty) {
    party.push({ id: 'npc_anastasia', name: '安納塔西亞', race: 'elf', class: 'cleric', gender: 'female' } as GameState['party'][number])
  }
  return {
    area: key,
    areas: {
      [key]: { key, kind } as GameState['areas'][string],
    },
    party,
    travel: opts.travel ? ({} as GameState['travel']) : null,
  } as unknown as GameState
}

describe('Anastasia dual-outfit switching (city royal gown vs outskirts traveler + party choice)', () => {
  it('classifies settlement/indoor as city and outskirts/wild/road/dungeon/wild-camp as outskirts', () => {
    expect(isOutskirtsArea({ key: 'dawnlight/noble', kind: 'settlement' })).toBe(false)
    expect(isOutskirtsArea({ key: 'dawnlight/palace', kind: 'settlement' })).toBe(false)
    expect(isOutskirtsArea({ key: 'home/dawnlight_1', kind: 'settlement' })).toBe(false)
    expect(isOutskirtsArea({ key: 'camp/inn', kind: 'special' })).toBe(false)

    expect(isOutskirtsArea({ key: 'dawnlight/outskirts', kind: 'wild' })).toBe(true)
    expect(isOutskirtsArea({ key: 'road/1', kind: 'road' })).toBe(true)
    expect(isOutskirtsArea({ key: 'shadow_crypt/L1', kind: 'dungeon' })).toBe(true)
    expect(isOutskirtsArea({ key: 'sm/ruins', kind: 'special' })).toBe(true)
    expect(isOutskirtsArea({ key: 'camp/wild', kind: 'special' })).toBe(true)
  })

  it('auto-switches Anastasia between royal gown in city and traveler outfit in outskirts/travel', () => {
    expect(hasCharOutfitOptions('npc_anastasia')).toBe(true)
    expect(hasCharOutfitOptions('npc_alexei')).toBe(false)

    const cityState = makeMockState({ areaKey: 'dawnlight/palace', areaKind: 'settlement', inParty: false })
    expect(resolveCharVariantId('npc_anastasia', { state: cityState })).toBe('npc_anastasia')
    expect(activeCharOutfitLabel('npc_anastasia', { state: cityState })).toBe('白金王冠')
    expect(
      classifyNpcSprite(
        { id: 'npc_anastasia', gender: 'female', kind: 'adventurer', class: 'cleric', tags: ['royal', 'bishop'] },
        { outfitContext: { state: cityState } },
      ).spriteId,
    ).toBe('npc_anastasia')

    const outskirtsState = makeMockState({ areaKey: 'dawnlight/outskirts', areaKind: 'wild', inParty: false })
    expect(resolveCharVariantId('npc_anastasia', { state: outskirtsState })).toBe('npc_anastasia_traveler')
    expect(activeCharOutfitLabel('npc_anastasia', { state: outskirtsState })).toBe('旅人便服')
    expect(
      classifyNpcSprite(
        { id: 'npc_anastasia', gender: 'female', kind: 'adventurer', class: 'cleric', tags: ['royal', 'bishop'] },
        { outfitContext: { state: outskirtsState } },
      ).spriteId,
    ).toBe('npc_anastasia_traveler')

    const travelState = makeMockState({ areaKey: 'dawnlight/noble', areaKind: 'settlement', inParty: false, travel: true })
    expect(resolveCharVariantId('npc_anastasia', { state: travelState })).toBe('npc_anastasia_traveler')
  })

  it('lets player freely choose Anastasia outfit once in party and syncs sprites + built-in portraits', () => {
    const royalPortrait = builtinPortrait('npc_anastasia')
    const travelerPortrait = builtinPortrait('npc_anastasia_traveler')
    expect(royalPortrait).toBeTruthy()
    expect(travelerPortrait).toBeTruthy()
    expect(royalPortrait).not.toBe(travelerPortrait)

    const state = makeMockState({ areaKey: 'dawnlight/palace', areaKind: 'settlement', inParty: true })
    expect(getCharOutfitMode(state, 'npc_anastasia')).toBe('auto')
    expect(resolveBuiltinPortrait('npc_anastasia', { state })).toBe(royalPortrait)

    // In city, player manually picks traveler outfit
    expect(setCharOutfitMode(state, 'npc_anastasia', 'traveler')).toBe(true)
    expect(getCharOutfitMode(state, 'npc_anastasia')).toBe('traveler')
    expect(resolveCharSpriteId({ id: 'npc_anastasia', role: 'party', outfitContext: { state } })).toBe('npc_anastasia_traveler')
    expect(resolveBuiltinPortrait('npc_anastasia', { state })).toBe(travelerPortrait)
    const partyVisuals = extractPartyVisualMembers(state.party, { outfitContext: { state } })
    expect(partyVisuals.find((m) => m.id === 'npc_anastasia')?.spriteId).toBe('npc_anastasia_traveler')

    // Move to outskirts, player manually picks royal crown outfit
    state.area = 'dawnlight/outskirts'
    state.areas['dawnlight/outskirts'] = { key: 'dawnlight/outskirts', kind: 'wild' } as GameState['areas'][string]
    expect(setCharOutfitMode(state, 'npc_anastasia', 'royal')).toBe(true)
    expect(resolveCharSpriteId({ id: 'npc_anastasia', role: 'party', outfitContext: { state } })).toBe('npc_anastasia')
    expect(resolveBuiltinPortrait('npc_anastasia', { state })).toBe(royalPortrait)

    // Switch back to auto in outskirts -> immediately uses traveler outfit and clears override map
    expect(setCharOutfitMode(state, 'npc_anastasia', 'auto')).toBe(true)
    expect(state.charOutfits).toBeUndefined()
    expect(resolveCharSpriteId({ id: 'npc_anastasia', role: 'party', outfitContext: { state } })).toBe('npc_anastasia_traveler')
    expect(resolveBuiltinPortrait('npc_anastasia', { state })).toBe(travelerPortrait)
  })
})

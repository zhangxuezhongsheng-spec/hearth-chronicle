import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ROSTER_FLAVOR_BATCH_LIMIT, ensureRoster, selectRosterFlavorBatch, unflavored } from '@/engine/population'
import { buildRosterPrompt } from '@/narrator/judge'

const mockCompleteText = vi.fn()

vi.mock('@/narrator/providers', () => ({
  completeText: (...args: unknown[]) => mockCompleteText(...args),
  streamNarration: vi.fn(async function* () { yield '' }),
}))

describe('roster flavor batching and safeguards', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    mockCompleteText.mockReset()
  })

  it('flavors only currently visible/tavern residents in bounded batches instead of the entire 110+ city roster', async () => {
    const { useSettings } = await import('@/stores/settings')
    const { useGame } = await import('@/stores/game')
    const settings = useSettings()
    settings.sources[0]!.provider = 'openai_compatible'
    settings.sources[0]!.configs.openai_compatible = {
      apiKey: 'sk-test',
      model: 'mock-flash',
      baseURL: 'https://api.example.com/v1',
    }
    settings.aiDesign.roster = true

    const g = useGame()
    g.start('白鶴', 'human', 'fighter', 'dawnlight', 42)
    const totalUnflavored = unflavored(g.state!, 'dawnlight').length
    expect(totalUnflavored).toBeGreaterThanOrEqual(90)

    mockCompleteText.mockImplementation(async (_p: unknown, _c: unknown, prompt: { user: string }, _s: unknown, onUsage?: (u: { input: number; output: number }) => void) => {
      onUsage?.({ input: 800, output: 450 })
      const ids = [...prompt.user.matchAll(/- id: ([^\s｜]+)/g)].map((m) => m[1]!)
      return JSON.stringify({ npcs: ids.map((id, i) => ({ id, name: `路人甲${i}` })) })
    })

    const sentAll: string[] = []
    for (let i = 0; i < 5; i++) {
      await g.flavorRoster()
    }

    for (const call of mockCompleteText.mock.calls) {
      const sentPrompt = call[2] as { user: string }
      const batchIds = [...sentPrompt.user.matchAll(/- id: ([^\s｜]+)/g)].map((m) => m[1]!)
      expect(batchIds.length).toBeGreaterThan(0)
      expect(batchIds.length).toBeLessThanOrEqual(ROSTER_FLAVOR_BATCH_LIMIT)
      sentAll.push(...batchIds)
    }

    // No duplicate NPCs across batches, and total flavored is strictly bounded to those visible here (far below 90+).
    expect(new Set(sentAll).size).toBe(sentAll.length)
    expect(sentAll.length).toBeGreaterThan(0)
    expect(sentAll.length).toBeLessThanOrEqual(g.here.length)
    expect(sentAll.length).toBeLessThan(totalUnflavored / 2)

    // Once visible residents are flavored, calling again sends 0 extra requests.
    const callsAfterVisibleDone = mockCompleteText.mock.calls.length
    await g.flavorRoster()
    await g.flavorRoster()
    expect(mockCompleteText).toHaveBeenCalledTimes(callsAfterVisibleDone)
  })

  it('does not repeatedly hammer the AI in the same session after a roster failure, unless the source changes', async () => {
    const { useSettings } = await import('@/stores/settings')
    const { useGame } = await import('@/stores/game')
    const settings = useSettings()
    settings.sources[0]!.provider = 'openai_compatible'
    settings.sources[0]!.configs.openai_compatible = {
      apiKey: 'sk-test',
      model: 'broken-model',
      baseURL: 'https://api.example.com/v1',
    }
    settings.aiDesign.roster = true

    const g = useGame()
    g.start('白鶴', 'human', 'fighter', 'dawnlight', 43)

    mockCompleteText.mockRejectedValue(new Error('truncated JSON'))

    await g.flavorRoster()
    expect(mockCompleteText).toHaveBeenCalledTimes(1)
    expect(g.error).toContain('AI 潤飾居民失敗')

    // Calling again (e.g., remounting PeoplePanel on mobile) must not re-fire the same failing batch.
    await g.flavorRoster()
    expect(mockCompleteText).toHaveBeenCalledTimes(1)

    // Switching to another model lets the user try again.
    settings.sources[0]!.configs.openai_compatible.model = 'fixed-model'
    mockCompleteText.mockResolvedValue(JSON.stringify({ npcs: [] }))
    await g.flavorRoster()
    expect(mockCompleteText).toHaveBeenCalledTimes(2)
  })

  it('selectRosterFlavorBatch prioritizes priorityIds and respects limit', async () => {
    const { newGame } = await import('@/engine/state')
    const { enterLocation } = await import('@/engine/grid')
    const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 1, birthplace: 'dawnlight' })
    ensureRoster(state, 'dawnlight')
    enterLocation(state)

    const all = unflavored(state, 'dawnlight')
    const p1 = all[all.length - 1]!.id
    const p2 = all[all.length - 2]!.id
    const batch = selectRosterFlavorBatch(state, 'dawnlight', { priorityIds: [p1, p2], onlyPriority: true, limit: 1 })
    expect(batch.map((r) => r.id)).toEqual([p1])

    const prompt = buildRosterPrompt(state, 'dawnlight', { ids: [p1, p2], limit: 2 })!
    expect(prompt.user).toContain(p1)
    expect(prompt.user).toContain(p2)
    expect(prompt.user.match(/- id: /g)).toHaveLength(2)
  })
})

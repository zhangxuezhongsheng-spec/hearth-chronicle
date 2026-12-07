// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { ALL_ORIGINS, SANDBOX_ORIGIN, STORY_ORIGINS, storyOriginById } from '@/engine/storyOrigins'
import { charSpriteUrl } from '@/components/ui/charSprites'

describe('opening story origins & sandbox definitions', () => {
  it('provides the 3 long-arc stories plus sandbox mode with distinct themes and sprites', () => {
    expect(STORY_ORIGINS.map((o) => o.id)).toEqual(['rookie_adventurer', 'deprived', 'arcane_student'])
    expect(STORY_ORIGINS.map((o) => o.title)).toEqual(['新手冒險者', '一無所有者', '魔法學院學生'])
    expect(SANDBOX_ORIGIN.id).toBe('sandbox')
    expect(SANDBOX_ORIGIN.kind).toBe('sandbox')
    expect(ALL_ORIGINS).toHaveLength(4)

    for (const o of ALL_ORIGINS) {
      expect(o.highlights.length).toBeGreaterThanOrEqual(3)
      expect(o.tags.length).toBeGreaterThanOrEqual(2)
      expect(charSpriteUrl(o.spriteId, 'idle_down')).toBeTruthy()
      expect(charSpriteUrl(o.spriteId, 'walk_down')).toBeTruthy()
    }
  })

  it('resolves origins by id and safely falls back to sandbox', () => {
    expect(storyOriginById('deprived').title).toBe('一無所有者')
    expect(storyOriginById('rookie_adventurer').title).toBe('新手冒險者')
    expect(storyOriginById('arcane_student').title).toBe('魔法學院學生')
    expect(storyOriginById('rookie_adventurer').comingSoon).toBe(true)
    expect(storyOriginById('arcane_student').comingSoon).toBe(true)
    expect(storyOriginById('deprived').comingSoon).toBeFalsy()
    expect(SANDBOX_ORIGIN.comingSoon).toBeFalsy()
    expect(storyOriginById(undefined).id).toBe('sandbox')
    expect(storyOriginById('nonexistent').id).toBe('sandbox')
  })
})

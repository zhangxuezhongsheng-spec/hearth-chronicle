import { describe, expect, it } from 'vitest'
import { classifyNpcSprite, SPRITE_LEGEND } from '@/components/ui/npcSprites'
import { npcTags } from '@/engine/data'
import { createDawnlightSandboxSave } from '@/engine/demoSave'
import { peopleHere } from '@/engine/population'

describe('NPC pixel character sprite grouping', () => {
  it('covers all 10 grouped character sprite types', () => {
    expect(SPRITE_LEGEND.length).toBe(10)

    expect(classifyNpcSprite({ id: 'sp_m', gender: 'male', kind: 'commoner', tags: ['noble'] }).key).toBe('special_male')
    expect(classifyNpcSprite({ id: 'sp_f', gender: 'female', kind: 'commoner', tags: ['royal'] }).key).toBe('special_female')
    expect(classifyNpcSprite({ id: 'q_f', gender: 'female', kind: 'commoner' }, { hasQuest: true }).key).toBe('special_female')

    expect(classifyNpcSprite({ id: 'mer_m', gender: 'male', kind: 'commoner', tags: ['merchant'] }).key).toBe('adult_male_merchant')
    expect(classifyNpcSprite({ id: 'npc_rosalyn_tavern', gender: 'female', kind: 'commoner', keeper: 'tavern', tags: ['merchant'] }).key).toBe('adult_female_merchant')

    expect(classifyNpcSprite({ id: 'adv_m', gender: 'male', kind: 'adventurer' }).key).toBe('adult_male_adventurer')
    expect(classifyNpcSprite({ id: 'adv_f', gender: 'female', kind: 'adventurer' }).key).toBe('adult_female_adventurer')

    expect(classifyNpcSprite({ id: 'cmn_m', gender: 'male', kind: 'commoner' }).key).toBe('adult_male_commoner')
    expect(classifyNpcSprite({ id: 'cmn_f', gender: 'female', kind: 'commoner' }).key).toBe('adult_female_commoner')

    expect(classifyNpcSprite({ id: 'kid_m', gender: 'male', kind: 'commoner', tags: ['child'] }).key).toBe('child_boy')
    expect(classifyNpcSprite({ id: 'kid_f', gender: 'female', kind: 'commoner', tags: ['child'] }).key).toBe('child_girl')
  })

  it('strictly enforces that children can only be commoners (never merchants or adventurers)', () => {
    const boyWithMerchant = classifyNpcSprite(
      { id: 'kid_bad_1', gender: 'male', kind: 'adventurer', keeper: 'general', tags: ['child', 'merchant'] },
      { staff: true, hasQuest: true },
    )
    expect(boyWithMerchant.key).toBe('child_boy')
    expect(boyWithMerchant.age).toBe('child')
    expect(boyWithMerchant.role).toBe('commoner')

    const girlWithAdventurer = classifyNpcSprite({
      id: 'kid_bad_2', gender: 'female', kind: 'adventurer', occupation: '在廣場玩耍的孩子',
    })
    expect(girlWithAdventurer.key).toBe('child_girl')
    expect(girlWithAdventurer.role).toBe('commoner')

    // 確認 npc_tags.json 的 child 規則本身也禁止生成為冒險者或商人
    const childTag = npcTags.tags.child
    expect(childTag).toBeDefined()
    expect(childTag!.kinds).toEqual(['commoner'])
    expect(childTag!.exclusive).toContain('merchant')
  })

  it('shows diverse sprite groups including children and special characters in Dawnlight sandbox', () => {
    const state = createDawnlightSandboxSave()
    const keys = new Set(peopleHere(state).map((p) => classifyNpcSprite(p.rec, { staff: p.staff }).key))
    expect(keys.has('child_boy')).toBe(true)
    expect(keys.has('child_girl')).toBe(true)
    expect(keys.has('special_female')).toBe(true)
    expect(keys.has('special_male')).toBe(true)
  })
})

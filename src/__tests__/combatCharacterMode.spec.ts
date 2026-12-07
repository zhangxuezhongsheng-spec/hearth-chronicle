import { describe, expect, it } from 'vitest'
import {
  availableCharSpriteIds,
  combatPresentationMode,
  hasDedicatedCharSprite,
} from '@/components/ui/charSprites'

describe('戰鬥角色實戰模式 vs 卡牌模式分流（combatPresentationMode）', () => {
  it('主角一律採用正常角色對戰形式（character）', () => {
    expect(hasDedicatedCharSprite({ role: 'pc', classId: 'fighter', gender: 'male' })).toBe(true)
    expect(hasDedicatedCharSprite({ role: 'pc', classId: 'barbarian', gender: 'female' })).toBe(true)
    expect(combatPresentationMode({
      isMonster: false,
      spriteInput: { role: 'pc', classId: 'wizard', gender: 'female' },
    })).toBe('character')
  })

  it('已入庫高清立繪差分的隊友與人形 NPC 走正常角色對戰形式（character）', () => {
    const installed = new Set(availableCharSpriteIds())
    expect(installed.has('fighter_m')).toBe(true)
    expect(installed.has('wizard_f')).toBe(true)
    expect(installed.has('rogue_m')).toBe(true)

    expect(combatPresentationMode({
      isMonster: false,
      spriteInput: { role: 'party', classId: 'wizard', gender: 'female' },
    })).toBe('character')

    expect(combatPresentationMode({
      isMonster: false,
      spriteInput: { role: 'npc', kind: 'adventurer', classId: 'rogue', gender: 'male' },
    })).toBe('character')
  })

  it('同地助戰自動盟友與尚未繪製專屬原圖但已啟用高清像素差分的人形單位，同樣走正常角色對戰（絕不把新版像素小人關回卡框）', () => {
    expect(combatPresentationMode({
      isMonster: false,
      spriteInput: { role: 'npc', kind: 'adventurer', classId: 'druid', gender: 'female' },
    })).toBe('character')

    expect(combatPresentationMode({
      isMonster: false,
      spriteInput: { role: 'party', classId: 'barbarian', gender: 'male' },
    })).toBe('character')

    expect(combatPresentationMode({
      isMonster: false,
      hasPixelSprite: true,
    })).toBe('character')
  })

  it('怪物與完全無立繪的佔位單位一律維持原有卡牌形式（card）不動', () => {
    expect(combatPresentationMode({ isMonster: true })).toBe('card')
    expect(combatPresentationMode({ isMonster: true, hasPixelSprite: true })).toBe('card')
    expect(combatPresentationMode({
      isMonster: true,
      spriteInput: { role: 'npc', kind: 'adventurer', classId: 'fighter', gender: 'male' },
    })).toBe('card')
    expect(combatPresentationMode({ isMonster: false })).toBe('card')
  })
})

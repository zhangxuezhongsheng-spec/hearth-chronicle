import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULT_DICE_LOADOUT, DICE_SKINS, DICE_SKIN_MAP } from '@/engine/diceSkins'
import { ACHIEVEMENTS, ACHIEVEMENT_MAP } from '@/engine/achievements'
import { useAchievements, getActiveDiceSkinForSlot } from '@/stores/achievements'
import { newGame } from '@/engine/state'

describe('Achievements & customizable 3D dice skin loadout', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('starts with only classic_wood unlocked and equipped across all 3 slots while all 11 other dice require 1:1 achievements', () => {
    const ach = useAchievements()
    expect(DICE_SKINS.length).toBe(12)

    const starters = DICE_SKINS.filter((s) => s.tier === 'classic')
    const achSkins = DICE_SKINS.filter((s) => s.tier === 'achievement')
    expect(starters.map((s) => s.id)).toEqual(['classic_wood'])
    expect(achSkins.length).toBe(11)

    // 預設三槽全部為老橡木
    expect(DEFAULT_DICE_LOADOUT).toEqual({
      crimson: 'classic_wood',
      obsidian: 'classic_wood',
      ivory: 'classic_wood',
    })
    expect(ach.loadout).toEqual(DEFAULT_DICE_LOADOUT)
    expect(getActiveDiceSkinForSlot('crimson')).toBe('classic_wood')
    expect(getActiveDiceSkinForSlot('obsidian')).toBe('classic_wood')
    expect(getActiveDiceSkinForSlot('ivory')).toBe('classic_wood')
    expect(ach.isSkinUnlocked('classic_wood')).toBe(true)

    // 其餘 11 顆全部鎖定，且嚴格與 11 個成就一對一雙向綁定
    expect(ACHIEVEMENTS.length).toBe(11)
    const seenAchIds = new Set<string>()
    const seenSkinIds = new Set<string>()
    for (const skin of achSkins) {
      expect(ach.isSkinUnlocked(skin.id)).toBe(false)
      expect(ach.setSlotSkin('crimson', skin.id)).toBe(false)
      expect(skin.achievementId).toBeTruthy()
      const linkedAch = ACHIEVEMENT_MAP[skin.achievementId!]
      expect(linkedAch).toBeDefined()
      expect(linkedAch!.rewardDiceSkin).toBe(skin.id)
      seenAchIds.add(skin.achievementId!)
      seenSkinIds.add(skin.id)
    }
    expect(seenAchIds.size).toBe(11)
    expect(seenSkinIds.size).toBe(11)
    expect(ach.loadout.crimson).toBe('classic_wood')
  })

  it('keeps all 11 achievements locked on a brand new starter save so new players begin with only Old Oak', () => {
    const ach = useAchievements()
    const fresh = newGame({ name: '初出茅廬', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 101 } as any)
    fresh.money_cc = 500
    const newly = ach.evaluateAll(fresh, true)
    expect(newly).toEqual([])
    expect(ach.unlockedCount).toBe(0)
    expect(ach.unlockedAchievementDiceCount).toBe(0)
    expect(ach.isSkinUnlocked('classic_wood')).toBe(true)
  })

  it('unlocks each of the 11 dice via its dedicated achievement and allows free assignment to any slot', () => {
    const ach = useAchievements()

    // 1) 破陣初鋒 -> 烈焰琥珀
    ach.recordBattleVictory(null)
    expect(ach.isAchievementUnlocked('ach_first_victory')).toBe(true)
    expect(ach.isSkinUnlocked('ach_molten_amber')).toBe(true)

    // 2) 秘法共鳴 -> 玫瑰金寶藍琺瑯
    ach.recordAbilityCast(null)
    ach.recordAbilityCast(null)
    expect(ach.isSkinUnlocked('ach_rosegold_enamel')).toBe(false)
    ach.recordAbilityCast(null)
    expect(ach.isSkinUnlocked('ach_rosegold_enamel')).toBe(true)

    // 3) 命運棱鏡 -> 幻彩棱鏡水晶
    ach.recordCombatRoll({ sides: [20], values: [20], crit: false, isAbility: false, damageTotal: 20 }, null)
    expect(ach.isSkinUnlocked('ach_prism_crystal')).toBe(true)

    // 4) 透過狀態評估逐一驗證其餘 8 顆骰子（含 5 顆藝術骰與紅／黑／白戰骰）
    const s = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 7 } as any)
    s.time.day = 2
    s.money_cc = 1000
    s.reputation = { dawn: 10 }
    s.relationships = { npc_a: { affinity: 45, met: true, familiarity: 10 } as any }
    s.visitedTowns = ['dawnlight', 'rivervale', 'soriel']
    s.party[0]!.level = 6
    s.time.day = 7
    s.guild = { rank: 'D', merit: 30 }
    ach.evaluateAll(s, true)

    for (const skin of DICE_SKINS) {
      expect(ach.isSkinUnlocked(skin.id), skin.name).toBe(true)
      expect(DICE_SKIN_MAP[skin.id]).toBeDefined()
    }
    expect(ach.unlockedAchievementDiceCount).toBe(11)

    // 三槽自由混搭（含新加入的藝術骰）
    expect(ach.setSlotSkin('crimson', 'art_drake')).toBe(true)
    expect(ach.setSlotSkin('obsidian', 'art_luna')).toBe(true)
    expect(ach.setSlotSkin('ivory', 'art_aegis')).toBe(true)
    expect(getActiveDiceSkinForSlot('crimson')).toBe('art_drake')
    expect(getActiveDiceSkinForSlot('obsidian')).toBe('art_luna')
    expect(getActiveDiceSkinForSlot('ivory')).toBe('art_aegis')

    // 一鍵全槽套用 + 一鍵恢復初始老橡木
    expect(ach.applySkinToAllSlots('art_plum')).toBe(true)
    expect(ach.loadout).toEqual({
      crimson: 'art_plum',
      obsidian: 'art_plum',
      ivory: 'art_plum',
    })
    ach.resetDefaultLoadout()
    expect(ach.loadout).toEqual(DEFAULT_DICE_LOADOUT)
  })
})

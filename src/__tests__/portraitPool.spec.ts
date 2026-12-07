import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import manifest from '@/data/portraitPoolManifest.json'
import { createPlayer } from '@/engine/character'
import { cyclePoolPortrait, normalizePoolGender, poolEntriesFor, poolStats, resolvePoolPortrait } from '@/engine/portraitPool'
import { newGame } from '@/engine/state'

describe('通用角色立繪隨機池（portraitPool）', () => {
  it('清單中的所有全身立繪與頭部頭像檔案都實際存在於 public/ 目錄', () => {
    const stats = poolStats()
    expect(stats.total).toBeGreaterThanOrEqual(10)
    expect(stats.byClass.fighter).toEqual({ male: 3, female: 3 })

    for (const genders of Object.values(manifest.classes)) {
      for (const list of [genders.male, genders.female]) {
        for (const item of list) {
          expect(existsSync(resolve(process.cwd(), 'public', item.full)), `缺少全身圖 ${item.full}`).toBe(true)
          expect(existsSync(resolve(process.cwd(), 'public', item.avatar)), `缺少頭像圖 ${item.avatar}`).toBe(true)
        }
      }
    }
  })

  it('依職業與性別穩定隨機抽選立繪，同角色多次讀取不亂跳，且可手動輪換', () => {
    const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed: 2026 })
    state.party[0]!.gender = 'male'

    const a = resolvePoolPortrait(state, state.party[0]!.id)
    const b = resolvePoolPortrait(state, state.party[0]!.id)
    expect(a).toBeDefined()
    expect(a!.id).toBe(b!.id)
    expect(a!.full).toContain('portraits/pool/full/fighter_m_')
    expect(a!.avatar).toContain('portraits/pool/avatar/fighter_m_')
    expect(a!.total).toBe(3)

    // 輪換到下一張並確認持久寫在角色資料上
    const next = cyclePoolPortrait(state, state.party[0]!.id, 1)
    expect(next).toBeDefined()
    expect(next!.id).not.toBe(a!.id)
    expect(state.party[0]!.poolPortraitId).toBe(next!.id)
    expect(resolvePoolPortrait(state, state.party[0]!.id)!.id).toBe(next!.id)

    // 女性戰士與女性法師也能正確匹配各自職業池
    const fFighter = createPlayer('賽拉', 'human', 'fighter')
    fFighter.id = 'ally_fighter_f'
    fFighter.gender = 'female'
    const fWizard = createPlayer('露娜', 'human', 'wizard')
    fWizard.id = 'ally_wizard_f'
    fWizard.gender = 'female'
    state.party.push(fFighter, fWizard)

    expect(resolvePoolPortrait(state, fFighter.id)?.full).toContain('fighter_f_')
    expect(resolvePoolPortrait(state, fWizard.id)?.full).toContain('wizard_f_1')
  })

  it('支援中英文性別字樣歸一化，尚無圖的職業安全回傳 undefined 不亂跨職業', () => {
    expect(normalizePoolGender('男')).toBe('male')
    expect(normalizePoolGender('男性')).toBe('male')
    expect(normalizePoolGender('female')).toBe('female')
    expect(normalizePoolGender('女')).toBe('female')

    expect(poolEntriesFor('fighter', 'female')).toHaveLength(3)
    expect(poolEntriesFor('nonexistent_class', 'male')).toHaveLength(0)
  })
})

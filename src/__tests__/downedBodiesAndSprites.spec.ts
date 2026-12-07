import { existsSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HERO_POSES, heroSpriteUrl } from '@/components/ui/heroSprites'
import { availableCharSpriteIds, charCombatActionUrl, charSpriteUrl } from '@/components/ui/charSprites'

const HERO_DIR = resolve(process.cwd(), 'public', 'sprites', 'hero')
const CHARS_DIR = resolve(process.cwd(), 'public', 'sprites', 'chars')

describe('全職業／NPC／主角倒地陣亡差分（down.webp）完整性與路由', () => {
  it('HERO_POSES 包含 down 幀且主角與全部 40 套角色／職業／NPC 皆已歸檔完整 22 幀基礎差分', () => {
    expect(HERO_POSES).toContain('down')
    expect(heroSpriteUrl('down')).toMatch(/sprites\/hero\/down\.webp$/)

    // 主角 hero 完整 22 幀
    for (const pose of HERO_POSES) {
      const fp = resolve(HERO_DIR, `${pose}.webp`)
      expect(existsSync(fp), `主角缺少 ${pose}.webp`).toBe(true)
      expect(statSync(fp).size, `主角 ${pose}.webp 為空`).toBeGreaterThan(256)
    }

    // 全部 40 套 chars 精靈集完整 22 幀（含新增 down.webp）
    const charDirs = readdirSync(CHARS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
    expect(charDirs.length).toBeGreaterThanOrEqual(40)
    expect(availableCharSpriteIds().sort()).toEqual(charDirs)

    for (const sid of charDirs) {
      for (const pose of HERO_POSES) {
        const fp = resolve(CHARS_DIR, sid, `${pose}.webp`)
        expect(existsSync(fp), `${sid} 缺少 ${pose}.webp`).toBe(true)
        expect(statSync(fp).size, `${sid}/${pose}.webp 為空`).toBeGreaterThan(256)
      }
    }
  })

  it('charCombatActionUrl 與 charSpriteUrl 正確解析 down 倒地差分路徑', () => {
    expect(charSpriteUrl('hero', 'down')).toMatch(/sprites\/hero\/down\.webp$/)
    expect(charSpriteUrl('fighter_m', 'down')).toMatch(/sprites\/chars\/fighter_m\/down\.webp$/)
    expect(charCombatActionUrl('fighter_f', 'down', 'right', 'right')).toMatch(/sprites\/chars\/fighter_f\/down\.webp$/)
    expect(charCombatActionUrl('paladin_m', 'down', 'left', 'left')).toMatch(/sprites\/chars\/paladin_m\/down\.webp$/)
    expect(charCombatActionUrl('npc_amber', 'down', 'down', 'right')).toMatch(/sprites\/chars\/npc_amber\/down\.webp$/)
    expect(charCombatActionUrl('greyrock_soldier', 'down', 'left', 'left')).toMatch(/sprites\/chars\/greyrock_soldier\/down\.webp$/)
  })
})

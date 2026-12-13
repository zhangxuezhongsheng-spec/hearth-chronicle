import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  HERO_POSES,
  heroCombatPose,
  heroCombatPose4,
  heroDirFromFacing,
  heroMapPose,
  heroSideFromFacing,
  heroSpriteUrl,
} from '@/components/ui/heroSprites'
import { pcSpriteUrl } from '@/components/ui/npcSprites'

describe('新版主角像素精靈與多狀態差分（heroSprites）', () => {
  it('全部 22 幀動作與表情 WebP 檔案都存在於 public/sprites/hero/', () => {
    expect(HERO_POSES).toHaveLength(22)
    for (const pose of HERO_POSES) {
      expect(existsSync(resolve(process.cwd(), 'public/sprites/hero', `${pose}.webp`)), `缺少 ${pose}.webp`).toBe(true)
    }
  })

  it('地圖四向待機／走路差分與戰鬥待戰／移動／攻擊／防禦／受擊差分映射正確', () => {
    expect(heroMapPose('down', false)).toBe('idle_down')
    expect(heroMapPose('up', true)).toBe('walk_up')
    expect(heroMapPose('left', true)).toBe('walk_left')
    expect(heroMapPose('right', false)).toBe('idle_right')

    expect(heroSideFromFacing('W')).toBe('left')
    expect(heroSideFromFacing('E')).toBe('right')
    expect(heroSideFromFacing(undefined)).toBe('right')
    expect(heroSideFromFacing('N', 'left')).toBe('left')

    // 戰鬥完整四方向（上/下/左/右）待機與行走映射
    expect(heroDirFromFacing('N')).toBe('up')
    expect(heroDirFromFacing('S')).toBe('down')
    expect(heroDirFromFacing('W')).toBe('left')
    expect(heroDirFromFacing('E')).toBe('right')

    expect(heroCombatPose4('idle', 'up')).toBe('idle_up')
    expect(heroCombatPose4('idle', 'down')).toBe('idle_down')
    expect(heroCombatPose4('idle', 'left')).toBe('battle_left')
    expect(heroCombatPose4('idle', 'right')).toBe('battle_right')
    expect(heroCombatPose4('walk', 'up')).toBe('walk_up')
    expect(heroCombatPose4('walk', 'down')).toBe('walk_down')
    expect(heroCombatPose4('walk', 'left')).toBe('walk_left')
    expect(heroCombatPose4('walk', 'right')).toBe('walk_right')
    expect(heroCombatPose4('attack', 'up', 'right')).toBe('attack_right')
    expect(heroCombatPose4('attack', 'down', 'left')).toBe('attack_left')

    expect(heroCombatPose('idle', 'right')).toBe('battle_right')
    expect(heroCombatPose('idle', 'left')).toBe('battle_left')
    expect(heroCombatPose('walk', 'right')).toBe('walk_right')
    expect(heroCombatPose('attack', 'right')).toBe('attack_right')
    expect(heroCombatPose('defend', 'right')).toBe('defend_right')
    expect(heroCombatPose('hurt', 'left')).toBe('hurt_left')

    expect(heroSpriteUrl('attack_right')).toMatch(/sprites\/hero\/attack_right\.webp$/)
    expect(pcSpriteUrl('male')).toMatch(/sprites\/chars\/hero_fighter_m\/idle_down\.webp$/)
    expect(pcSpriteUrl('female', 'idle_down', 'wizard')).toMatch(/sprites\/chars\/hero_wizard_f\/idle_down\.webp$/)
  })
})

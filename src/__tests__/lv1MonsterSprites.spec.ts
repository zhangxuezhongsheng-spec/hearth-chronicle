import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { enemies } from '@/engine/data'
import {
  BOSS_PIXEL_MONSTER_IDS,
  LV1_PIXEL_MONSTER_IDS,
  LV2_PIXEL_MONSTER_IDS,
  LV3_PIXEL_MONSTER_IDS,
  LV4_PIXEL_MONSTER_IDS,
  LV5_PIXEL_MONSTER_IDS,
  LV6_PIXEL_MONSTER_IDS,
  PIXEL_MONSTER_IDS,
  PIXEL_MONSTER_POSES,
  hasPixelMonsterSprite,
  isBossPixelMonster,
  pixelMonsterCombatUrl,
  pixelMonsterFrameUrl,
  pixelMonsterMapUrl,
} from '@/components/ui/monsterSprites'

const MONSTER_SPRITES_DIR = resolve(process.cwd(), 'public', 'sprites', 'monsters')

describe('怪物與 BOSS 2D 像素精靈系統（1～6 級普通怪 253 種 + BOSS 119 種，共 372 種 × 13 幀無損透明 WebP）', () => {
  it('涵蓋 data/rules/enemies.json 中全部一～六級怪物與已建檔 BOSS，未建模高階普通怪與無效 ID 不會誤判', () => {
    const bossSet = new Set<string>(BOSS_PIXEL_MONSTER_IDS)
    const lv1FromData = Object.entries(enemies).filter(([, def]) => def.level === 1).map(([id]) => id).sort()
    const lv2FromData = Object.entries(enemies).filter(([, def]) => def.level === 2).map(([id]) => id).sort()
    const lv3FromData = Object.entries(enemies).filter(([id, def]) => def.level === 3 && id !== 'cave_bonebreaker_troll').map(([id]) => id).sort()
    const lv4FromData = Object.entries(enemies).filter(([id, def]) => def.level === 4 && !bossSet.has(id)).map(([id]) => id).sort()
    const lv5FromData = Object.entries(enemies).filter(([id, def]) => def.level === 5 && !bossSet.has(id)).map(([id]) => id).sort()
    const lv6FromData = Object.entries(enemies).filter(([id, def]) => def.level === 6 && !bossSet.has(id)).map(([id]) => id).sort()

    expect([...LV1_PIXEL_MONSTER_IDS].sort()).toEqual(lv1FromData)
    expect([...LV2_PIXEL_MONSTER_IDS].sort()).toEqual(lv2FromData)
    expect([...LV3_PIXEL_MONSTER_IDS].sort()).toEqual(lv3FromData)
    expect([...LV4_PIXEL_MONSTER_IDS].sort()).toEqual(lv4FromData)
    expect([...LV5_PIXEL_MONSTER_IDS].sort()).toEqual(lv5FromData)
    expect([...LV6_PIXEL_MONSTER_IDS].sort()).toEqual(lv6FromData)
    expect(LV1_PIXEL_MONSTER_IDS.length).toBe(27)
    expect(LV2_PIXEL_MONSTER_IDS.length).toBe(46)
    expect(LV3_PIXEL_MONSTER_IDS.length).toBe(39)
    expect(LV4_PIXEL_MONSTER_IDS.length).toBe(19)
    expect(LV5_PIXEL_MONSTER_IDS.length).toBe(94)
    expect(LV6_PIXEL_MONSTER_IDS.length).toBe(28)
    expect(BOSS_PIXEL_MONSTER_IDS.length).toBe(119)
    expect(PIXEL_MONSTER_IDS.length).toBe(253 + BOSS_PIXEL_MONSTER_IDS.length)

    for (const id of BOSS_PIXEL_MONSTER_IDS) {
      expect(enemies[id], `BOSS ID ${id} 不存在於 enemies.json`).toBeTruthy()
      expect(isBossPixelMonster(id)).toBe(true)
    }

    for (const id of PIXEL_MONSTER_IDS) {
      expect(hasPixelMonsterSprite(id)).toBe(true)
    }

    // 未建模的七級以上普通小怪或無效 ID 必須維持原有模式
    const unmodeledLv7Plus = Object.entries(enemies).filter(([id, def]) => def.level >= 7 && !bossSet.has(id))
    expect(unmodeledLv7Plus.length).toBeGreaterThan(0)
    for (const [id] of unmodeledLv7Plus.slice(0, 15)) {
      expect(hasPixelMonsterSprite(id)).toBe(false)
    }
    expect(hasPixelMonsterSprite(undefined)).toBe(false)
    expect(hasPixelMonsterSprite('')).toBe(false)
    expect(hasPixelMonsterSprite('unknown_monster')).toBe(false)
  })

  it('全部 372 種怪物與 BOSS 的 13 個動作／方向幀（共 4,836 個 WebP）皆已歸檔且非空', () => {
    for (const id of PIXEL_MONSTER_IDS) {
      for (const pose of PIXEL_MONSTER_POSES) {
        const filePath = resolve(MONSTER_SPRITES_DIR, id, `${pose}.webp`)
        expect(existsSync(filePath), `缺少資源：${id}/${pose}.webp`).toBe(true)
        expect(statSync(filePath).size, `檔案過小或為空：${id}/${pose}.webp`).toBeGreaterThan(256)
      }
    }
  })

  it('戰棋方向與動作路由準確對應真實左右／上下／攻擊／受擊／倒地幀（含 BOSS 怪物，絕不反轉）', () => {
    expect(pixelMonsterFrameUrl('slime', 'idle_left')).toMatch(/sprites\/monsters\/slime\/idle_left\.webp$/)
    expect(pixelMonsterCombatUrl('goblin', 'idle', 'left', 'left')).toMatch(/goblin\/idle_left\.webp$/)
    expect(pixelMonsterCombatUrl('goblin', 'idle', 'right', 'left')).toMatch(/goblin\/idle_right\.webp$/)
    expect(pixelMonsterCombatUrl('goblin', 'idle', 'up', 'left')).toMatch(/goblin\/idle_up\.webp$/)
    expect(pixelMonsterCombatUrl('goblin', 'idle', 'down', 'left')).toMatch(/goblin\/idle_down\.webp$/)
    expect(pixelMonsterCombatUrl('wolf', 'walk', 'left', 'left')).toMatch(/wolf\/walk_left\.webp$/)
    expect(pixelMonsterCombatUrl('wolf', 'walk', 'right', 'left')).toMatch(/wolf\/walk_right\.webp$/)
    expect(pixelMonsterCombatUrl('wolf', 'attack', 'left', 'left')).toMatch(/wolf\/attack_left\.webp$/)
    expect(pixelMonsterCombatUrl('wolf', 'attack', 'right', 'left')).toMatch(/wolf\/attack_right\.webp$/)
    expect(pixelMonsterCombatUrl('wolf', 'attack', 'up', 'left')).toMatch(/wolf\/attack_left\.webp$/)
    expect(pixelMonsterCombatUrl('wolf', 'attack', 'down', 'right')).toMatch(/wolf\/attack_right\.webp$/)
    expect(pixelMonsterCombatUrl('steppe_vulture', 'hurt', 'left', 'left')).toMatch(/steppe_vulture\/hurt_left\.webp$/)
    expect(pixelMonsterCombatUrl('steppe_vulture', 'hurt', 'right', 'left')).toMatch(/steppe_vulture\/hurt_right\.webp$/)
    expect(pixelMonsterCombatUrl('steppe_vulture', 'down', 'left', 'left')).toMatch(/steppe_vulture\/down\.webp$/)
    expect(pixelMonsterCombatUrl('hill_harpy', 'attack', 'right', 'left')).toMatch(/hill_harpy\/attack_right\.webp$/)
    expect(pixelMonsterCombatUrl('ice_troll', 'walk', 'left', 'left')).toMatch(/ice_troll\/walk_left\.webp$/)
    expect(pixelMonsterCombatUrl('wailing_sailor', 'down', 'left', 'left')).toMatch(/wailing_sailor\/down\.webp$/)
    // 新增 4～6 級怪物戰棋動作驗證
    expect(pixelMonsterCombatUrl('ice_bat', 'attack', 'left', 'left')).toMatch(/ice_bat\/attack_left\.webp$/)
    expect(pixelMonsterCombatUrl('coral_imp', 'walk', 'right', 'left')).toMatch(/coral_imp\/walk_right\.webp$/)
    expect(pixelMonsterCombatUrl('inquisitor_shade', 'hurt', 'left', 'left')).toMatch(/inquisitor_shade\/hurt_left\.webp$/)
    // 新增 BOSS 戰棋動作驗證
    expect(pixelMonsterCombatUrl('mushroom_king', 'attack', 'left', 'left')).toMatch(/mushroom_king\/attack_left\.webp$/)
    expect(pixelMonsterCombatUrl('wb_dawnlight_forest_king', 'hurt', 'right', 'left')).toMatch(/wb_dawnlight_forest_king\/hurt_right\.webp$/)
    expect(pixelMonsterCombatUrl('fallen_demon_lord', 'down', 'left', 'left')).toMatch(/fallen_demon_lord\/down\.webp$/)
  })

  it('沙盒大世界四向漫步／待機／激戰出招路由正確', () => {
    expect(pixelMonsterMapUrl('carp_spirit', { dir: 'left', moving: false, fighting: false, facingLeft: true }))
      .toMatch(/carp_spirit\/idle_left\.webp$/)
    expect(pixelMonsterMapUrl('carp_spirit', { dir: 'right', moving: true, fighting: false, facingLeft: false }))
      .toMatch(/carp_spirit\/walk_right\.webp$/)
    expect(pixelMonsterMapUrl('carp_spirit', { dir: 'up', moving: true, fighting: false, facingLeft: false }))
      .toMatch(/carp_spirit\/walk_up\.webp$/)
    expect(pixelMonsterMapUrl('carp_spirit', { dir: 'down', moving: false, fighting: false, facingLeft: true }))
      .toMatch(/carp_spirit\/idle_down\.webp$/)
    expect(pixelMonsterMapUrl('carp_spirit', { dir: 'down', moving: false, fighting: true, facingLeft: true }))
      .toMatch(/carp_spirit\/attack_left\.webp$/)
    expect(pixelMonsterMapUrl('carp_spirit', { dir: 'down', moving: false, fighting: true, facingLeft: false }))
      .toMatch(/carp_spirit\/attack_right\.webp$/)
  })
})

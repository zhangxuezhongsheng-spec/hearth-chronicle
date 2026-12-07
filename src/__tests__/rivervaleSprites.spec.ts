import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  charCombatActionUrl,
  hasCharExtraPose,
  hasCustomCharSprite,
  pickSkillActionPlan,
  resolveCharSpriteId,
} from '@/components/ui/charSprites'
import { HERO_POSES } from '@/components/ui/heroSprites'

const RIVERVALE_ADVENTURERS = [
  'npc_borin',
  'npc_oswin_bridge',
  'npc_kaspar_nord',
  'npc_rein',
  'npc_lulu',
  'npc_brynn',
  'npc_gero',
  'npc_stella',
  'npc_noir',
  'npc_pom',
  'npc_aurelia',
  'npc_gwendolyn',
  'npc_brunhild',
  'npc_isadora',
  'npc_mira',
  'npc_kai',
] as const

const RIVERVALE_CIVILIANS = [
  'npc_greta_silverscale',
  'npc_sister_agathe',
] as const

const ALL_RIVERVALE_NPCS = [
  ...RIVERVALE_ADVENTURERS,
  ...RIVERVALE_CIVILIANS,
] as const

const PUBLIC_CHARS_DIR = path.resolve(__dirname, '../../public/sprites/chars')

describe('Rivervale 18 NPC custom pixel sprite sets', () => {
  it('registers all 18 Rivervale NPCs with highest-priority exact ID resolution', () => {
    for (const id of ALL_RIVERVALE_NPCS) {
      expect(hasCustomCharSprite(id)).toBe(true)
      expect(
        resolveCharSpriteId({
          id,
          role: 'npc',
          classId: 'fighter',
          gender: 'male',
          kind: 'adventurer',
        }),
      ).toBe(id)
    }
  })

  it('ships all 22 base HERO_POSES + portrait.webp on disk for all 18 NPCs', () => {
    for (const id of ALL_RIVERVALE_NPCS) {
      const dir = path.join(PUBLIC_CHARS_DIR, id)
      expect(fs.existsSync(dir), `${id} directory missing`).toBe(true)
      expect(fs.existsSync(path.join(dir, 'portrait.webp')), `${id}/portrait.webp missing`).toBe(true)
      for (const pose of HERO_POSES) {
        const filePath = path.join(dir, `${pose}.webp`)
        expect(fs.existsSync(filePath), `${id}/${pose}.webp missing`).toBe(true)
        expect(fs.statSync(filePath).size, `${id}/${pose}.webp empty`).toBeGreaterThan(200)
      }
    }
  })

  it('ships dedicated skill_cast_right/left poses and combat action wiring for all 16 adventurers', () => {
    for (const id of RIVERVALE_ADVENTURERS) {
      expect(hasCharExtraPose(id, 'skill_cast_right')).toBe(true)
      expect(hasCharExtraPose(id, 'skill_cast_left')).toBe(true)

      const dir = path.join(PUBLIC_CHARS_DIR, id)
      expect(fs.existsSync(path.join(dir, 'skill_cast_right.webp'))).toBe(true)
      expect(fs.existsSync(path.join(dir, 'skill_cast_left.webp'))).toBe(true)

      expect(charCombatActionUrl(id, 'skill_cast', 'right')).toContain(`/sprites/chars/${id}/skill_cast_right.webp`)
      expect(charCombatActionUrl(id, 'skill_cast', 'left')).toContain(`/sprites/chars/${id}/skill_cast_left.webp`)

      const buffPlan = pickSkillActionPlan(id, { actionKind: 'buff', actionName: '戰吼' })
      expect(buffPlan.steps.some((s) => s.pose === 'skill_cast')).toBe(true)

      const rangedPlan = pickSkillActionPlan(id, { actionKind: 'attack', ranged: true, actionName: '星光術' })
      expect(rangedPlan.steps.some((s) => s.pose === 'skill_cast')).toBe(true)

      const critMeleePlan = pickSkillActionPlan(id, { actionKind: 'attack', crit: true })
      expect(critMeleePlan.steps.some((s) => s.pose === 'skill_cast')).toBe(true)
    }
  })

  it('keeps the 2 non-adventurer civilians free of combat skill_cast extras', () => {
    for (const id of RIVERVALE_CIVILIANS) {
      expect(hasCharExtraPose(id, 'skill_cast_right')).toBe(false)
      expect(hasCharExtraPose(id, 'skill_cast_left')).toBe(false)
      const dir = path.join(PUBLIC_CHARS_DIR, id)
      expect(fs.existsSync(path.join(dir, 'skill_cast_right.webp'))).toBe(false)
      expect(fs.existsSync(path.join(dir, 'skill_cast_left.webp'))).toBe(false)
    }
  })
})

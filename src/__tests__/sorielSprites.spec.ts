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

const SORIEL_ADVENTURERS = [
  'npc_lina',
  'npc_selene',
  'npc_pope_gregory',
  'npc_valentin_clay',
  'npc_isabella_rowan',
  'npc_marcus_fenn',
  'npc_aya',
] as const

const SORIEL_CIVILIANS = [
  'npc_old_hannah',
  'npc_bertho_bath',
] as const

const ALL_SORIEL_NEW_NPCS = [
  ...SORIEL_ADVENTURERS,
  ...SORIEL_CIVILIANS,
] as const

const PUBLIC_CHARS_DIR = path.resolve(__dirname, '../../public/sprites/chars')
const NPCS_JSON_PATH = path.resolve(__dirname, '../../data/world/npcs.json')

describe('Soriel 9 core special NPC custom pixel sprite sets', () => {
  it('matches real NPC definitions in data/world/npcs.json and resolves via exact ID', () => {
    const raw = JSON.parse(fs.readFileSync(NPCS_JSON_PATH, 'utf-8')) as { npcs?: Array<{ id?: string }> }
    const npcIds = new Set<string>((raw.npcs ?? []).map((n) => String(n.id ?? '')).filter(Boolean))

    for (const id of ALL_SORIEL_NEW_NPCS) {
      expect(npcIds.has(id), `${id} missing from data/world/npcs.json`).toBe(true)
      expect(hasCustomCharSprite(id)).toBe(true)
      expect(
        resolveCharSpriteId({
          id,
          role: 'npc',
          classId: 'fighter',
          gender: 'female',
          kind: 'adventurer',
        }),
      ).toBe(id)
    }
  })

  it('ships all 22 base HERO_POSES + portrait.webp on disk for all 9 Soriel NPCs', () => {
    for (const id of ALL_SORIEL_NEW_NPCS) {
      const dir = path.join(PUBLIC_CHARS_DIR, id)
      expect(fs.existsSync(dir), `${id} directory missing`).toBe(true)
      const portraitPath = path.join(dir, 'portrait.webp')
      expect(fs.existsSync(portraitPath), `${id}/portrait.webp missing`).toBe(true)
      expect(fs.statSync(portraitPath).size, `${id}/portrait.webp empty`).toBeGreaterThan(200)
      for (const pose of HERO_POSES) {
        const filePath = path.join(dir, `${pose}.webp`)
        expect(fs.existsSync(filePath), `${id}/${pose}.webp missing`).toBe(true)
        expect(fs.statSync(filePath).size, `${id}/${pose}.webp empty`).toBeGreaterThan(200)
      }
    }
  })

  it('ships dedicated skill_cast_right/left poses and combat action wiring for all 7 adventurers', () => {
    for (const id of SORIEL_ADVENTURERS) {
      expect(hasCharExtraPose(id, 'skill_cast_right')).toBe(true)
      expect(hasCharExtraPose(id, 'skill_cast_left')).toBe(true)

      const dir = path.join(PUBLIC_CHARS_DIR, id)
      expect(fs.existsSync(path.join(dir, 'skill_cast_right.webp'))).toBe(true)
      expect(fs.existsSync(path.join(dir, 'skill_cast_left.webp'))).toBe(true)
      expect(fs.statSync(path.join(dir, 'skill_cast_right.webp')).size).toBeGreaterThan(200)
      expect(fs.statSync(path.join(dir, 'skill_cast_left.webp')).size).toBeGreaterThan(200)

      expect(charCombatActionUrl(id, 'skill_cast', 'right')).toContain(`/sprites/chars/${id}/skill_cast_right.webp`)
      expect(charCombatActionUrl(id, 'skill_cast', 'left')).toContain(`/sprites/chars/${id}/skill_cast_left.webp`)

      const buffPlan = pickSkillActionPlan(id, { actionKind: 'buff', actionName: '聖光祈禱' })
      expect(buffPlan.steps.some((s) => s.pose === 'skill_cast')).toBe(true)
    }
  })

  it('keeps the 2 non-adventurer civilians free of combat skill_cast extras', () => {
    for (const id of SORIEL_CIVILIANS) {
      expect(hasCharExtraPose(id, 'skill_cast_right')).toBe(false)
      expect(hasCharExtraPose(id, 'skill_cast_left')).toBe(false)
    }
  })
})

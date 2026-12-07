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

const DAWNLIGHT_ADVENTURERS = [
  'npc_anastasia',
  'npc_alexei',
  'npc_alexander',
  'npc_lorenzo_valois',
  'npc_eleanor_dawn',
  'npc_tobias_green',
  'npc_sean_minstrel',
  'npc_valerie',
  'npc_lilian',
  'npc_hildegard',
  'npc_mentor_abstinence',
] as const

const DAWNLIGHT_CIVILIANS = [
  'npc_lena',
  'npc_mimi',
] as const

const ALL_DAWNLIGHT_CORE_NPCS = [
  ...DAWNLIGHT_ADVENTURERS,
  ...DAWNLIGHT_CIVILIANS,
] as const

const PUBLIC_CHARS_DIR = path.resolve(__dirname, '../../public/sprites/chars')
const NPCS_JSON_PATH = path.resolve(__dirname, '../../data/world/npcs.json')

describe('Dawnlight 13 core special NPC custom pixel sprite sets', () => {
  it('matches real NPC definitions in data/world/npcs.json and resolves via exact ID', () => {
    const raw = JSON.parse(fs.readFileSync(NPCS_JSON_PATH, 'utf-8')) as { npcs?: Array<{ id?: string }> }
    const npcIds = new Set<string>((raw.npcs ?? []).map((n) => String(n.id ?? '')).filter(Boolean))

    for (const id of ALL_DAWNLIGHT_CORE_NPCS) {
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

  it('ships all 22 base HERO_POSES + portrait.webp on disk for all 13 NPCs', () => {
    for (const id of ALL_DAWNLIGHT_CORE_NPCS) {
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

  it('ships dedicated skill_cast_right/left poses and combat action wiring for all 11 adventurers', () => {
    for (const id of DAWNLIGHT_ADVENTURERS) {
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

      const rangedPlan = pickSkillActionPlan(id, { actionKind: 'attack', ranged: true, actionName: '奧術飛彈' })
      expect(rangedPlan.steps.some((s) => s.pose === 'skill_cast')).toBe(true)

      const critMeleePlan = pickSkillActionPlan(id, { actionKind: 'attack', crit: true })
      expect(critMeleePlan.steps.some((s) => s.pose === 'skill_cast')).toBe(true)
    }
  })

  it('keeps the 2 non-adventurer civilians free of combat skill_cast extras', () => {
    for (const id of DAWNLIGHT_CIVILIANS) {
      expect(hasCharExtraPose(id, 'skill_cast_right')).toBe(false)
      expect(hasCharExtraPose(id, 'skill_cast_left')).toBe(false)
      const dir = path.join(PUBLIC_CHARS_DIR, id)
      expect(fs.existsSync(path.join(dir, 'skill_cast_right.webp'))).toBe(false)
      expect(fs.existsSync(path.join(dir, 'skill_cast_left.webp'))).toBe(false)
    }
  })

  it('ships complete 25-frame alternate traveler sprite pack for Anastasia (npc_anastasia_traveler)', () => {
    const id = 'npc_anastasia_traveler'
    expect(hasCustomCharSprite(id)).toBe(true)
    expect(hasCharExtraPose(id, 'skill_cast_right')).toBe(true)
    expect(hasCharExtraPose(id, 'skill_cast_left')).toBe(true)
    const dir = path.join(PUBLIC_CHARS_DIR, id)
    expect(fs.statSync(path.join(dir, 'portrait.webp')).size).toBeGreaterThan(200)
    for (const pose of [...HERO_POSES, 'skill_cast_right', 'skill_cast_left']) {
      expect(fs.statSync(path.join(dir, `${pose}.webp`)).size, `${id}/${pose}.webp`).toBeGreaterThan(200)
    }
  })
})

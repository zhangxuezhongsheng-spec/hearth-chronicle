import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  availableCharSpriteIds,
  charCombatActionUrl,
  charExtraPosesOf,
  charSpriteUrl,
  hasCharExtraPose,
  pickSkillActionPlan,
  resolveCharSpriteId,
  resolveSpriteBaseCategory,
} from '@/components/ui/charSprites'
import { HERO_POSES } from '@/components/ui/heroSprites'
import { classifyNpcSprite, npcCharSpriteUrl, pcSpriteUrl } from '@/components/ui/npcSprites'

describe('全職業與全身分高清像素差分系統（charSprites）', () => {
  it('清單中每一套已入庫角色精靈都具備完整 21 幀透明 WebP 檔案', () => {
    const ids = availableCharSpriteIds()
    expect(ids.length).toBeGreaterThanOrEqual(11)
    for (const id of ids) {
      for (const pose of HERO_POSES) {
        const fp = resolve(process.cwd(), 'public/sprites/chars', id, `${pose}.webp`)
        expect(existsSync(fp), `缺少 ${id}/${pose}.webp`).toBe(true)
      }
    }
  })

  it('正確分類全部 12 冒險者職業與 6 大核心身分（含孩童鐵律）', () => {
    // 12 冒險者職業
    const classes = [
      'fighter', 'barbarian', 'paladin', 'ranger', 'rogue', 'monk',
      'bard', 'cleric', 'druid', 'wizard', 'wufu', 'xianshi',
    ]
    for (const cls of classes) {
      expect(resolveSpriteBaseCategory({ role: 'pc', classId: cls, gender: 'male' })).toBe(cls)
      expect(resolveSpriteBaseCategory({ role: 'party', classId: cls, gender: 'female' })).toBe(cls)
      expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'adventurer', classId: cls, gender: 'female' })).toBe(cls)
    }

    // 6 大核心身分（非冒險者普通人）
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner', tags: ['royal'] })).toBe('royal')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner', tags: ['noble'] })).toBe('noble')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner', tags: ['merchant'] })).toBe('merchant')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner', keeper: 'tavern' })).toBe('merchant')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner', tags: ['priest'] })).toBe('priest')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner', tags: ['bishop'] })).toBe('priest')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'commoner' })).toBe('commoner')
    expect(resolveSpriteBaseCategory({ role: 'npc', kind: 'adventurer', tags: ['child', 'merchant'], keeper: 'general' })).toBe('child')

    // 凡帶有冒險者特徵的角色，一律優先使用冒險者職業形象（壓過皇族／貴族／商人／神官／店主身分，確保有完整攻擊差分）
    expect(resolveCharSpriteId({ role: 'npc', kind: 'adventurer', classId: 'fighter', gender: 'male', tags: ['royal'] })).toBe('fighter_m')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'adventurer', classId: 'wizard', gender: 'female', tags: ['noble', 'royal'] })).toBe('wizard_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'adventurer', classId: 'cleric', gender: 'female', tags: ['bishop', 'royal'] })).toBe('cleric_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'adventurer', classId: 'rogue', gender: 'male', tags: ['merchant'], keeper: 'general', staff: true })).toBe('rogue_m')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'adventurer', gender: 'female', tags: ['royal', 'noble'] })).toBe('fighter_f')
    expect(classifyNpcSprite({ id: 'npc_royal_paladin', gender: 'male', kind: 'adventurer', class: 'paladin', tags: ['royal', 'noble'] }).spriteId).toBe('paladin_m')

    // 非冒險者普通人身分精確命中已齊全的 12 套核心身分精靈
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'female', tags: ['royal'] })).toBe('royal_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'female', tags: ['noble'] })).toBe('noble_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'female', tags: ['merchant'] })).toBe('merchant_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'male', tags: ['priest'] })).toBe('priest_m')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'female', tags: ['priest'] })).toBe('priest_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'male' })).toBe('commoner_m')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'female' })).toBe('commoner_f')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'male', tags: ['child'] })).toBe('child_m')
    expect(resolveCharSpriteId({ role: 'npc', kind: 'commoner', gender: 'female', tags: ['child'] })).toBe('child_f')
  })

  it('主角依 12 冒險者職業 × 男女切換 24 套專屬統一像素模型（含施法擴展幀），隊友與 NPC 依職業與性別精確命中', () => {
    const allClasses = [
      'fighter', 'barbarian', 'paladin', 'ranger', 'rogue', 'monk',
      'bard', 'cleric', 'druid', 'wizard', 'wufu', 'xianshi',
    ]
    for (const cls of allClasses) {
      const mId = resolveCharSpriteId({ role: 'pc', classId: cls, gender: 'male' })
      const fId = resolveCharSpriteId({ role: 'pc', classId: cls, gender: 'female' })
      expect(mId).toBe(`hero_${cls}_m`)
      expect(fId).toBe(`hero_${cls}_f`)
      // 中文性別描述亦能精準識別
      expect(resolveCharSpriteId({ role: 'pc', classId: cls, gender: '女性' })).toBe(`hero_${cls}_f`)
      expect(resolveCharSpriteId({ role: 'pc', classId: cls, gender: '男性' })).toBe(`hero_${cls}_m`)
      for (const sid of [mId, fId]) {
        expect(hasCharExtraPose(sid, 'skill_cast_right')).toBe(true)
        expect(hasCharExtraPose(sid, 'skill_cast_left')).toBe(true)
        expect(existsSync(resolve(process.cwd(), 'public/sprites/chars', sid, 'skill_cast_right.webp'))).toBe(true)
        expect(existsSync(resolve(process.cwd(), 'public/sprites/chars', sid, 'skill_cast_left.webp'))).toBe(true)
      }
    }
    // 主角網址映射與施法連段
    expect(pcSpriteUrl('male', 'idle_down', 'fighter')).toMatch(/sprites\/chars\/hero_fighter_m\/idle_down\.webp$/)
    expect(pcSpriteUrl('female', 'idle_down', 'ranger')).toMatch(/sprites\/chars\/hero_ranger_f\/idle_down\.webp$/)
    expect(charCombatActionUrl('hero_wizard_f', 'skill_cast', 'right')).toMatch(/sprites\/chars\/hero_wizard_f\/skill_cast_right\.webp$/)
    const castPlan = pickSkillActionPlan('hero_xianshi_f', { actionKind: 'buff', actionName: '御劍護體' })
    expect(castPlan.steps.map((s) => s.pose)).toEqual(['skill_cast'])

    // 隊友與 NPC 依職業／性別精確命中（不與主角專屬 hero_* 混淆）
    expect(resolveCharSpriteId({ role: 'party', classId: 'fighter', gender: 'male' })).toBe('fighter_m')
    expect(resolveCharSpriteId({ role: 'party', classId: 'fighter', gender: 'female' })).toBe('fighter_f')
    expect(resolveCharSpriteId({ role: 'party', classId: 'ranger', gender: 'female' })).toBe('ranger_f')
    expect(resolveCharSpriteId({ role: 'party', classId: 'cleric', gender: 'male' })).toBe('cleric_m')
    expect(resolveCharSpriteId({ role: 'party', classId: 'wizard', gender: 'female' })).toBe('wizard_f')
    expect(resolveCharSpriteId({ role: 'party', classId: 'rogue', gender: 'male' })).toBe('rogue_m')
    expect(resolveCharSpriteId({ role: 'party', classId: 'paladin', gender: 'male' })).toBe('paladin_m')

    expect(charSpriteUrl('wizard_f', 'attack_right')).toMatch(/sprites\/chars\/wizard_f\/attack_right\.webp$/)

    // 未入庫組別不回傳空字串，優雅回退至已入庫的近親或 hero
    const wufuF = resolveCharSpriteId({ role: 'party', classId: 'wufu', gender: 'female' })
    expect(availableCharSpriteIds().includes(wufuF) || wufuF === 'hero').toBe(true)

    const npcUrl = npcCharSpriteUrl({ id: 'npc_wiz', gender: 'female', kind: 'adventurer', class: 'wizard' }, {}, 'idle_down')
    expect(npcUrl).toMatch(/sprites\/chars\/wizard_f\/idle_down\.webp$/)

    const info = classifyNpcSprite({ id: 'npc_rogue', gender: 'male', kind: 'adventurer', class: 'rogue' })
    expect(info.spriteId).toBe('rogue_m')
  })

  it('特殊角色「琥珀（npc_amber）」擁有全套 34 幀高清像素差分與專屬技能動作連段綁定', () => {
    expect(availableCharSpriteIds()).toContain('npc_amber')
    const extras = charExtraPosesOf('npc_amber')
    expect(extras.length).toBeGreaterThanOrEqual(13)
    for (const ex of extras) {
      const fp = resolve(process.cwd(), 'public/sprites/chars/npc_amber', `${ex}.webp`)
      expect(existsSync(fp), `缺少 npc_amber/${ex}.webp`).toBe(true)
    }

    // 無論以地圖 NPC 或隊友出場，皆優先命中專屬 npc_amber 精靈集
    expect(resolveCharSpriteId({ id: 'npc_amber', role: 'party', classId: 'rogue', gender: 'female' })).toBe('npc_amber')
    expect(classifyNpcSprite({ id: 'npc_amber', gender: 'female', kind: 'adventurer', class: 'rogue' }).spriteId).toBe('npc_amber')
    expect(hasCharExtraPose('npc_amber', 'emote_smirk')).toBe(true)

    // 技能專屬連段綁定
    const flurry = pickSkillActionPlan('npc_amber', { actionName: '連環刺', actionKind: 'attack', ranged: false })
    expect(flurry.steps.map((s) => s.pose)).toEqual(['walk', 'attack_thrust', 'attack', 'attack_flurry'])

    const ambush = pickSkillActionPlan('npc_amber', { actionName: '偷襲', actionKind: 'attack', ranged: false })
    expect(ambush.motion).toBe('roll_in')
    expect(ambush.steps.map((s) => s.pose)).toEqual(['roll_air', 'attack_thrust'])

    const thrust = pickSkillActionPlan('npc_amber', { actionName: '快刺', actionKind: 'attack', ranged: false })
    expect(thrust.steps.map((s) => s.pose)).toEqual(['walk', 'attack_thrust'])

    const disengage = pickSkillActionPlan('npc_amber', { actionName: '脫離', actionKind: 'buff' })
    expect(disengage.motion).toBe('roll_evade')
    expect(disengage.steps.map((s) => s.pose)).toEqual(['roll_start', 'roll_air', 'roll_land'])

    const stealth = pickSkillActionPlan('npc_amber', { actionName: '機巧動作', actionKind: 'buff' })
    expect(stealth.steps.map((s) => s.pose)).toEqual(['skill_stealth'])

    const dodge = pickSkillActionPlan('npc_amber', { actionKind: 'defend', isDodge: true })
    expect(dodge.motion).toBe('roll_evade')
    expect(dodge.steps.map((s) => s.pose)).toEqual(['roll_air', 'roll_land'])

    expect(charCombatActionUrl('npc_amber', 'attack_flurry', 'right')).toMatch(/sprites\/chars\/npc_amber\/attack_flurry_right\.webp$/)
    expect(charCombatActionUrl('npc_amber', 'roll_air', 'left')).toMatch(/sprites\/chars\/npc_amber\/roll_air_left\.webp$/)
  })
})

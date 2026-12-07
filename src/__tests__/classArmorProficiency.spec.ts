import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { combatBonuses, dexEvadeBonus, evadeFloor } from '@/engine/character'
import { act, startCombat } from '@/engine/combat'
import { previewTargetOutcome } from '@/engine/combatPreview'
import { armorDef, enemies } from '@/engine/data'
import {
  armorClassOf, classArmorBlock, creationCatalog, gearName, gearRules, gearStats, registerGear, startingGear,
} from '@/engine/gear'
import { builtinBaseIcon, builtinItemIcon } from '@/engine/builtinIcons'
import { enterLocation } from '@/engine/grid'
import { classArmorBlockFor, equipItem } from '@/engine/inventory'
import { pcOf } from '@/engine/party'
import { addItem, newGame } from '@/engine/state'
import type { GameState } from '@/engine/types'

const PUBLIC_DIR = resolve(__dirname, '../../public')

function game(classId: string): GameState {
  const s = newGame({ name: '測試者', race: 'human', classId, seed: 7 })
  enterLocation(s)
  return s
}

function giveGear(s: GameState, base: string, material?: string): string {
  const b = gearRules.bases[base]!
  const mat = material ?? Object.keys(gearRules.materials).find((m) => gearRules.materials[m]!.kind === b.kind && gearRules.materials[m]!.tier === 1)!
  const name = registerGear(s, { base, material: mat })
  addItem(s.inventory, name, 1)
  return name
}

describe('傳統 D&D 四檔護甲熟練度與新增裝備', () => {
  it('牧師可穿所有類型的甲與盾，法師／武僧僅限布甲／無甲，比基尼鎧甲歸屬輕甲', () => {
    expect(armorClassOf({ base: 'plate' })).toBe('heavy')
    expect(armorClassOf({ base: 'splint_armor' })).toBe('heavy')
    expect(armorClassOf({ base: 'breastplate' })).toBe('medium')
    expect(armorClassOf({ base: 'half_plate' })).toBe('medium')
    expect(armorClassOf({ base: 'chain' })).toBe('medium')
    expect(armorClassOf({ base: 'scale_mail' })).toBe('medium')
    expect(armorClassOf({ base: 'leather_armor' })).toBe('light')
    expect(armorClassOf({ base: 'studded_leather' })).toBe('light')
    expect(armorClassOf({ base: 'bikini_armor' })).toBe('light')
    expect(armorClassOf({ base: 'mage_robe' })).toBe('cloth')
    expect(armorClassOf({ base: 'archmage_robe' })).toBe('cloth')

    // 牧師：全甲 + 盾
    for (const base of ['plate', 'bushen_armor', 'splint_armor', 'breastplate', 'half_plate', 'leather_armor', 'bikini_armor', 'cleric_vestments', 'shield', 'tower_shield', 'greaves', 'helm']) {
      expect(classArmorBlock('cleric', { base }), `cleric ${base}`).toBeNull()
    }
    // 法師：僅布甲／無甲，禁止輕／中／重甲與盾牌
    expect(classArmorBlock('wizard', { base: 'mage_robe' })).toBeNull()
    expect(classArmorBlock('wizard', { base: 'archmage_robe' })).toBeNull()
    expect(classArmorBlock('wizard', { base: 'arcane_circlet' })).toBeNull()
    expect(classArmorBlock('wizard', { base: 'defense_bracers' })).toBeNull()
    expect(classArmorBlock('wizard', { base: 'plate' })).toContain('無法穿戴重甲')
    expect(classArmorBlock('wizard', { base: 'breastplate' })).toContain('無法穿戴中甲')
    expect(classArmorBlock('wizard', { base: 'leather_armor' })).toContain('無法穿戴輕甲')
    expect(classArmorBlock('wizard', { base: 'bikini_armor' })).toContain('無法穿戴輕甲')
    expect(classArmorBlock('wizard', { base: 'shield' })).toContain('無法穿戴盾牌')

    // 遊蕩者：輕甲（含比基尼鎧甲與鑲釘皮甲）＋輕盾，禁止中／重甲與常規盾
    expect(classArmorBlock('rogue', { base: 'studded_leather' })).toBeNull()
    expect(classArmorBlock('rogue', { base: 'bikini_armor' })).toBeNull()
    expect(classArmorBlock('rogue', { base: 'buckler' })).toBeNull()
    expect(classArmorBlock('rogue', { base: 'breastplate' })).toContain('無法穿戴中甲')
    expect(classArmorBlock('rogue', { base: 'plate' })).toContain('無法穿戴重甲')

    // 遊俠／野蠻人／德魯伊：中甲與輕甲，禁止重甲
    expect(classArmorBlock('ranger', { base: 'breastplate' })).toBeNull()
    expect(classArmorBlock('ranger', { base: 'half_plate' })).toBeNull()
    expect(classArmorBlock('ranger', { base: 'chain_leggings' })).toBeNull()
    expect(classArmorBlock('ranger', { base: 'plate' })).toContain('無法穿戴重甲')
    expect(classArmorBlock('ranger', { base: 'greaves' })).toContain('無法穿戴重甲')
  })

  it('行囊穿戴與建角目錄同步套用護甲熟練度限制', () => {
    const wiz = game('wizard')
    expect(startingGear('wizard').body?.spec.base).toBe('mage_robe')
    const plateName = giveGear(wiz, 'plate', 'iron')
    expect(classArmorBlockFor(wiz, plateName, pcOf(wiz).id)).toContain('無法穿戴重甲')
    expect(() => equipItem(wiz, plateName, pcOf(wiz).id)).toThrow('無法穿戴重甲')

    const archName = giveGear(wiz, 'archmage_robe', 'linen')
    equipItem(wiz, archName, pcOf(wiz).id)
    expect(pcOf(wiz).gear?.body?.spec.base).toBe('archmage_robe')

    const cleric = game('cleric')
    const clericPlate = giveGear(cleric, 'plate', 'iron')
    equipItem(cleric, clericPlate, pcOf(cleric).id)
    expect(pcOf(cleric).gear?.body?.spec.base).toBe('plate')

    // 建角目錄：牧師可選板甲與神官聖袍；法師可選法師袍／大法師法袍，不含板甲或比基尼鎧甲；遊蕩者可選比基尼鎧甲
    const clericBody = new Set(creationCatalog('cleric', 'human').find((s) => s.slot === 'body')!.options.map((o) => o.base))
    expect(clericBody.has('plate')).toBe(true)
    expect(clericBody.has('cleric_vestments')).toBe(true)

    const wizBody = new Set(creationCatalog('wizard', 'human').find((s) => s.slot === 'body')!.options.map((o) => o.base))
    expect(wizBody.has('mage_robe')).toBe(true)
    expect(wizBody.has('archmage_robe')).toBe(true)
    expect(wizBody.has('plate')).toBe(false)
    expect(wizBody.has('bikini_armor')).toBe(false)

    const rogueBody = new Set(creationCatalog('rogue', 'human').find((s) => s.slot === 'body')!.options.map((o) => o.base))
    expect(rogueBody.has('bikini_armor')).toBe(true)
    expect(rogueBody.has('studded_leather')).toBe(true)
    expect(rogueBody.has('plate')).toBe(false)
  })

  it('方案三傳統 D&D 護甲防禦分工：重甲高護甲防且不吃靈巧、中甲靈巧上限 +1、輕甲吃滿靈巧、布甲零物理防換法傷與豁免', () => {
    // 基礎護甲防：板甲(5) > 半身板甲(4) > 鑲釘皮甲(2) > 皮甲(1) > 法師袍(0)
    expect(armorDef('plate').evade).toBe(5)
    expect(armorDef('plate').dex_cap).toBe(0)
    expect(armorDef('plate').dr).toBe(2)

    expect(armorDef('half_plate').evade).toBe(4)
    expect(armorDef('half_plate').dex_cap).toBe(1)
    expect(armorDef('half_plate').dr).toBe(1)

    expect(armorDef('chain').evade).toBe(2)
    expect(armorDef('chain').dex_cap).toBe(1)

    expect(armorDef('studded_leather').evade).toBe(2)
    expect(armorDef('studded_leather').dex_cap).toBeUndefined()
    expect(armorDef('bikini').evade).toBe(3)
    expect(armorDef('bikini').dr).toBe(0)

    expect(armorDef('mage_robe').evade).toBe(0)
    expect(armorDef('mage_robe').dr).toBe(0)
    expect(armorDef('cloth').evade).toBe(0)

    // 靈巧上限公式驗證
    const lowDex = { str: 16, dex: 8, int: 10, fai: 10, cha: 10 }
    const midDex = { str: 14, dex: 14, int: 10, fai: 10, cha: 10 }
    const highDex = { str: 10, dex: 20, int: 10, fai: 10, cha: 10 }
    // 重甲不吃正靈巧，也不受負靈巧懲罰，下限固定為 1
    expect(dexEvadeBonus(lowDex, 0)).toBe(0)
    expect(dexEvadeBonus(highDex, 0)).toBe(0)
    expect(evadeFloor(highDex, 0)).toBe(1)
    // 中甲最多吃 +1 靈巧（下限最多 +2 即 3），負靈巧照扣
    expect(dexEvadeBonus(lowDex, 1)).toBe(-1)
    expect(dexEvadeBonus(midDex, 1)).toBe(1)
    expect(dexEvadeBonus(highDex, 1)).toBe(1)
    expect(evadeFloor(highDex, 1)).toBe(3)
    // 輕甲／布甲吃滿靈巧
    expect(dexEvadeBonus(highDex)).toBe(2)
    expect(evadeFloor(highDex)).toBe(6)

    const mageStats = gearStats({ base: 'mage_robe', material: 'spellweave' })
    expect(mageStats.mods.dr ?? 0).toBe(0)
    expect(mageStats.mods.evade ?? 0).toBe(0)
    expect(mageStats.mods.hit ?? 0).toBeGreaterThanOrEqual(2)
    expect(mageStats.mods.save ?? 0).toBeGreaterThanOrEqual(2)

    const archStats = gearStats({ base: 'archmage_robe', material: 'spellweave' })
    expect(archStats.mods.damage ?? 0).toBeGreaterThanOrEqual(2)
    expect(armorDef('archmage_robe').resist?.fire).toBe(-0.15)
  })

  it('重甲角色面板、戰鬥預覽與實戰擲骰三方完全一致，且 1 級怪命中重甲能穩定破防掉血而非全 0 傷', () => {
    const s = game('fighter')
    const pc = pcOf(s)
    // 穿上鐵板甲 + 保留鐵盾，即使靈巧設為 8 也不被負靈巧扣防
    const plateName = giveGear(s, 'plate', 'iron')
    equipItem(s, plateName, pc.id)
    pc.attrs.dex = 8

    const bonuses = combatBonuses(pc)
    // 鐵板甲(+5) + 鐵盾(+1) = +6，無靈巧負修正
    expect(bonuses.evade.total).toBe(6)
    expect(bonuses.evade.parts.some((p) => p.src === '重甲防禦' && p.v === 5)).toBe(true)

    const combat = startCombat(s, [['goblin', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    expect(me.armorDexCap).toBe(0)
    expect(me.armorEvade).toBe(5)
    expect(me.armorDr).toBe(2)

    // 預覽系統反映重甲防禦標籤與精準命中率（Lv1 哥布林打鐵板甲+鐵盾應在 25%–45% 之間）
    const prev = previewTargetOutcome(combat, foe, me, { kind: 'attack' })
    expect(prev.hitChance).toBeGreaterThanOrEqual(25)
    expect(prev.hitChance).toBeLessThanOrEqual(45)
    expect(prev.tags.some((t) => t.text.includes('重甲防禦'))).toBe(true)

    // 透過真實戰鬥引擎讓哥布林貼身連續普攻 80 回合：驗證既有「鐵甲彈開攻擊！」反饋，也有穩定破防掉血（非永遠 0 傷）
    if (me.pos) foe.pos = { x: me.pos.x + 1, y: me.pos.y }
    foe.abilities = []
    foe.statuses = []
    let hits = 0
    let dmgHits = 0
    let deflectedNotes = 0
    let totalDmg = 0
    for (let i = 0; i < 80; i++) {
      me.hp = me.maxHp = 999
      foe.hp = foe.maxHp = 999
      me.statuses = []
      foe.statuses = []
      combat.turn = combat.order.indexOf(me.id)
      const prevLen = combat.timeline.length
      act(s, { type: 'end_turn' })
      const foeEntries = combat.timeline.slice(prevLen).filter((t) => t.actor === foe.id && t.target === me.id)
      for (const entry of foeEntries) {
        if (entry.result === 'success' || entry.result === 'critical') {
          hits++
          const dmg = (entry.effects ?? []).filter((e) => e.type === 'damage' && e.target === me.id).reduce((n, e) => n + (e.amount ?? 0), 0)
          totalDmg += dmg
          if (dmg > 0) dmgHits++
        } else if ((entry.effects ?? []).some((e) => e.type === 'note' && e.text === '鐵甲彈開攻擊！')) {
          deflectedNotes++
        }
      }
    }
    expect(hits).toBeGreaterThan(10)
    expect(hits).toBeLessThan(55)
    // 命中後絕大多數時候應造成實質掉血（≥ 70% 的命中造成 >0 傷害）
    expect(dmgHits / hits).toBeGreaterThanOrEqual(0.7)
    expect(totalDmg / hits).toBeGreaterThanOrEqual(1.2)
    // 鐵甲彈開攻擊應多次觸發
    expect(deflectedNotes).toBeGreaterThan(5)
  })

  it('四檔護甲（重甲／中甲／輕甲／布甲）在 Lv1／Lv5／Lv10 面對物理怪呈現清晰防禦階梯，重甲穩健不刮痧、布甲物理最脆', () => {
    function simTier(level: number, classId: string, bodyBase: string, pieces: string[], shieldBase: string | null, dexScore: number, enemyId: string, rounds = 200) {
      const s = newGame({ name: '模擬者', race: 'human', classId, seed: 42 })
      enterLocation(s)
      const pc = pcOf(s)
      pc.level = level
      pc.attrs.dex = dexScore
      pc.attrs.str = 14 + Math.floor(level / 2)
      const tier = level <= 1 ? 1 : level <= 5 ? 3 : 5
      const pickMat = (base: string) => {
        const b = gearRules.bases[base]!
        return Object.keys(gearRules.materials).find((m) => gearRules.materials[m]!.kind === b.kind && gearRules.materials[m]!.tier === tier)!
      }
      const put = (base: string) => {
        const name = registerGear(s, { base, material: pickMat(base) })
        addItem(s.inventory, name, 1)
        equipItem(s, name, pc.id)
      }
      put(bodyBase)
      if (shieldBase) put(shieldBase)
      else if (pc.gear?.off_hand) delete pc.gear.off_hand
      for (const p of pieces) put(p)

      const combat = startCombat(s, [[enemyId, 1]])
      const me = combat.combatants.find((c) => c.id === pc.id)!
      const foe = combat.combatants.find((c) => c.side === 'enemy')!
      // 鎖定標準怪物數值，排除隨機詞條造成的樣本干擾
      const def = enemies[enemyId]!
      foe.attrs = { ...def.attrs }
      foe.baseMods = {}
      foe.dmgMult = 1
      foe.abilities = []
      foe.statuses = []
      if (me.pos) foe.pos = { x: me.pos.x + 1, y: me.pos.y }

      let atks = 0
      let hits = 0
      let dmgHits = 0
      let totalDmg = 0
      for (let i = 0; i < rounds; i++) {
        me.hp = me.maxHp = 9999
        foe.hp = foe.maxHp = 9999
        me.statuses = []
        foe.statuses = []
        combat.turn = combat.order.indexOf(me.id)
        const prevLen = combat.timeline.length
        act(s, { type: 'end_turn' })
        for (const entry of combat.timeline.slice(prevLen)) {
          if (entry.actor !== foe.id || entry.target !== me.id) continue
          atks++
          if (entry.result === 'success' || entry.result === 'critical') {
            hits++
            const d = (entry.effects ?? []).filter((e) => e.type === 'damage' && e.target === me.id).reduce((n, e) => n + (e.amount ?? 0), 0)
            totalDmg += d
            if (d > 0) dmgHits++
          }
        }
      }
      return {
        hitRate: hits / Math.max(1, atks),
        dmgHitRate: dmgHits / Math.max(1, hits),
        dmgPerAtk: totalDmg / Math.max(1, atks),
        avgHitDmg: totalDmg / Math.max(1, hits),
      }
    }

    // Lv1 vs 哥布林（T1 裝備）
    const r1Heavy = simTier(1, 'fighter', 'plate', [], 'shield', 10, 'goblin')
    const r1Med = simTier(1, 'fighter', 'chain', [], 'shield', 14, 'goblin')
    const r1Light = simTier(1, 'rogue', 'leather_armor', [], null, 16, 'goblin')
    const r1Cloth = simTier(1, 'wizard', 'mage_robe', [], null, 10, 'goblin')
    expect(r1Heavy.dmgPerAtk).toBeLessThan(r1Med.dmgPerAtk)
    expect(r1Med.dmgPerAtk).toBeLessThan(r1Light.dmgPerAtk)
    expect(r1Light.dmgPerAtk).toBeLessThan(r1Cloth.dmgPerAtk)
    expect(r1Heavy.hitRate).toBeLessThan(r1Cloth.hitRate - 0.15)
    expect(r1Heavy.dmgHitRate).toBeGreaterThanOrEqual(0.75)
    expect(r1Cloth.avgHitDmg).toBeGreaterThan(r1Heavy.avgHitDmg * 1.8)

    // Lv5 vs 物理 5 級怪（T3 裝備）
    const phys = new Set(['slashing', 'piercing', 'bludgeoning'])
    const physEnemies = Object.values(enemies).filter((e) => !e.boss && phys.has(e.weapon.type))
    const lv5 = physEnemies.find((e) => e.level === 5 && e.hp < 80)!.id
    const r5Heavy = simTier(5, 'fighter', 'plate', ['helm', 'greaves'], 'shield', 10, lv5)
    const r5Med = simTier(5, 'fighter', 'half_plate', ['chain_coif', 'chain_leggings'], 'shield', 14, lv5)
    const r5Light = simTier(5, 'rogue', 'studded_leather', ['bracers', 'boots'], null, 18, lv5)
    const r5Cloth = simTier(5, 'wizard', 'archmage_robe', ['arcane_circlet', 'shoes'], null, 12, lv5)
    expect(r5Heavy.dmgPerAtk).toBeLessThan(r5Med.dmgPerAtk)
    expect(r5Med.dmgPerAtk).toBeLessThan(r5Light.dmgPerAtk)
    expect(r5Light.dmgPerAtk).toBeLessThan(r5Cloth.dmgPerAtk)
    expect(r5Heavy.hitRate).toBeGreaterThanOrEqual(0.18)
    expect(r5Heavy.hitRate).toBeLessThanOrEqual(0.45)

    // Lv10 vs 物理 10 級怪（T5 裝備，確認重甲與武僧均不會溢出成無敵）
    const lv10 = (physEnemies.find((e) => e.level === 10 && e.hp < 120) ?? physEnemies.find((e) => e.level === 10))!.id
    const r10Heavy = simTier(10, 'fighter', 'plate', ['helm', 'greaves', 'sabatons'], 'shield', 10, lv10)
    const r10Med = simTier(10, 'fighter', 'half_plate', ['chain_coif', 'chain_leggings'], 'shield', 14, lv10)
    const r10Monk = simTier(10, 'monk', 'monk_robe', ['defense_bracers', 'monk_sandals'], null, 20, lv10)
    const r10Light = simTier(10, 'rogue', 'studded_leather', ['bracers', 'boots'], null, 20, lv10)
    const r10Cloth = simTier(10, 'wizard', 'archmage_robe', ['arcane_circlet', 'shoes'], null, 12, lv10)
    expect(r10Heavy.dmgPerAtk).toBeLessThan(r10Med.dmgPerAtk)
    expect(r10Med.dmgPerAtk).toBeLessThan(r10Light.dmgPerAtk)
    expect(r10Light.dmgPerAtk).toBeLessThan(r10Cloth.dmgPerAtk)
    expect(r10Heavy.hitRate).toBeGreaterThanOrEqual(0.2)
    expect(r10Monk.hitRate).toBeGreaterThanOrEqual(0.2)
  })

  it('全部 14 件新增裝備皆具備實際存在的 WebP 手繪圖示（底材與制式品皆可查得）', () => {
    const newBases = [
      'mage_robe', 'archmage_robe', 'xianshi_robe', 'cleric_vestments',
      'studded_leather', 'ranger_coat', 'breastplate', 'half_plate',
      'splint_armor', 'chain_leggings', 'chain_coif',
      'arcane_circlet', 'defense_bracers', 'monk_sandals',
    ]
    for (const id of newBases) {
      const baseUrl = builtinBaseIcon(id)
      expect(baseUrl, `builtinBaseIcon(${id})`).toMatch(/icons\/items\/[0-9a-f]{12}\.webp$/)
      const rel = baseUrl!.replace(/^\//, '')
      expect(existsSync(resolve(PUBLIC_DIR, rel)), rel).toBe(true)

      const b = gearRules.bases[id]!
      const mat = Object.keys(gearRules.materials).find((m) => gearRules.materials[m]!.kind === b.kind && gearRules.materials[m]!.tier === 1)!
      const itemName = gearName({ base: id, material: mat })
      expect(builtinItemIcon(itemName), `builtinItemIcon(${itemName})`).toBe(baseUrl)
    }
  })
})

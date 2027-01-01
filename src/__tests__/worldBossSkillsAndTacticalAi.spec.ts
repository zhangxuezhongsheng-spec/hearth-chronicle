import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { grantSubclassMilestoneAbilities, revokeSubclassAbilities } from '@/engine/subclasses'
import { abilityQuality, createNpc, recalc } from '@/engine/character'
import {
  act, availableSummonSlots, combatant, currentActor, finishCombat, flankRelation, gridDist, startCombat,
  type CombatState,
} from '@/engine/combat'
import { abilities, abilityDef, enemies, statuses } from '@/engine/data'
import { ALL_WORLD_BOSSES, MYTHIC_WORLD_BOSSES, WORLD_BOSSES, worldBossById } from '@/engine/worldBoss'
import { bossProfileFor } from '@/engine/bossMechanics'
import { Rng } from '@/engine/rng'
import { generateLoadout, syncGear } from '@/engine/gear'
import { resolveSpellVfx } from '@/fx/spellVfxCatalog'
import { resolveMartialVfx, resolveMoveVfx } from '@/fx/martialVfxCatalog'
import { sfxKindForElement } from '@/fx/combatSfx'
import type { Character } from '@/engine/types'

function flattenGrid(combat: CombatState) {
  const g = combat.grid!
  g.tiles.fill('ground')
  if (g.elevations) g.elevations.fill(0)
  if (g.rampDirs) g.rampDirs.fill(null)
}

function buildHero(id: string, name: string, classId: string, level: number, subclassId?: string, seed = 101): Character {
  const rng = new Rng(seed)
  const c = createNpc(
    { id, name, race: 'human', class: classId, level, location: 'soriel', hire_cc: 0, personality: '沉穩' } as never,
    rng,
  )
  c.isPlayer = id === 'pc'
  c.gear = generateLoadout(classId, level, rng, 'human')
  if (subclassId) {
    revokeSubclassAbilities(c, subclassId)
    c.subclass = subclassId
    grantSubclassMilestoneAbilities(c)
  }
  syncGear(c, c.weapon)
  recalc(c)
  c.hp = c.maxHp
  return c
}

describe('World Boss Signature Skills, VFX, High-Difficulty Rebalance & Smart Tactical AI', () => {
  it('equips all 37 World Bosses with unique signature skills, valid summons/statuses, and dedicated 60fps Canvas VFX', () => {
    expect(ALL_WORLD_BOSSES.length).toBe(37)
    expect(WORLD_BOSSES.length).toBe(32)
    expect(MYTHIC_WORLD_BOSSES.length).toBe(5)

    const seenUniqueSig = new Set<string>()
    const seenPresets = new Set<string>()
    let summonBossCount = 0

    for (const wb of ALL_WORLD_BOSSES) {
      const def = enemies[wb.id]
      expect(def, `Missing EnemyDef for ${wb.id}`).toBeDefined()
      const bossAbs = def!.abilities ?? []
      const sigIds = bossAbs.filter((id) => id.startsWith('wb_sk_'))
      expect(sigIds.length, `${wb.id} should have at least 2 unique wb_sk_* signature skills`).toBeGreaterThanOrEqual(2)

      let hasSummon = false
      for (const abId of bossAbs) {
        const ab = abilities[abId]
        expect(ab, `Missing AbilityDef ${abId} on ${wb.id}`).toBeDefined()
        expect(ab!.classes, `${abId} should be monster-scoped`).toContain('monster')
        expect(abilityQuality(ab!), `${abId} must never leak into player mythic quality`).not.toBe('mythic')
        expect(typeof ab!.range, `${abId} missing range`).toBe('number')
        for (const ap of ab!.apply ?? []) {
          expect(statuses[ap.status], `Invalid status ${ap.status} in ${abId}`).toBeDefined()
        }
        if (ab!.summon) {
          hasSummon = true
          expect(enemies[ab!.summon.enemy], `Invalid summon enemy ${ab!.summon.enemy} in ${abId}`).toBeDefined()
        }
      }
      if (hasSummon) summonBossCount++

      for (const sid of sigIds) {
        expect(seenUniqueSig.has(sid), `Duplicate signature skill ${sid}`).toBe(false)
        seenUniqueSig.add(sid)
        const ab = abilityDef(sid)
        const topType = ab.damage?.[0]?.type
        const sfx = sfxKindForElement(undefined, ab.name)
        const spellSpec = resolveSpellVfx({
          action: ab.name,
          sfxKind: sfx,
          hasDamage: !!ab.damage?.length,
          hasHeal: !!ab.heal,
          isBuff: !ab.damage?.length,
          isTeleport: ab.move?.kind === 'teleport',
          hitCount: ab.aoe || ab.target === 'all_enemies' ? 3 : 1,
        })
        const moveSpec = ab.move ? resolveMoveVfx({ action: ab.name, moveKind: ab.move.kind }) : null
        const martialSpec = resolveMartialVfx({
          action: ab.name,
          sfxKind: sfx,
          hasDamage: !!ab.damage?.length,
          hasHeal: !!ab.heal,
          isBuff: !ab.damage?.length,
          ranged: (ab.range ?? 1) >= 3,
          hitCount: ab.aoe || ab.target === 'all_enemies' ? 3 : 1,
        })
        const chosen = spellSpec ?? moveSpec ?? martialSpec
        expect(chosen, `Missing VFX spec for ${sid} (${ab.name}, ${topType})`).toBeTruthy()
        seenPresets.add(chosen!.preset)
      }
    }

    expect(seenUniqueSig.size).toBe(74)
    expect(summonBossCount).toBeGreaterThanOrEqual(15)
    // 確認 6 大全新世界首領 Canvas 特效原型全數被觸發涵蓋
    for (const preset of [
      'summon_circle',
      'blood_moon_nova',
      'abyssal_vortex',
      'emerald_thorn_eruption',
      'solar_eclipse_cleave',
      'draconic_cataclysm',
    ]) {
      expect(seenPresets.has(preset), `Expected new boss VFX preset ${preset} to be mapped`).toBe(true)
    }
  })

  it('differentiates World Boss archetypes by speed, bulk, DR, evade, AP regen, and phase profile', () => {
    const fenrir = enemies.wb_windhammer_fenrir!
    const colossus = enemies.wb_rhineburg_iron_colossus!
    const lich = enemies.wb_snowridge_lich!
    const empress = enemies.wb_mythic_crimson_empress!
    const astraea = enemies.wb_mythic_astral_architect!

    // 高速掠殺型 vs 重甲巨像型鮮明差異
    expect(fenrir.move_bonus ?? 0).toBeGreaterThan(colossus.move_bonus ?? 0)
    expect(fenrir.init_bonus ?? 0).toBeGreaterThan(colossus.init_bonus ?? 0)
    expect(fenrir.evade).toBeGreaterThan(colossus.evade)
    expect(colossus.hp).toBeGreaterThan(fenrir.hp)
    expect(colossus.dr).toBeGreaterThan(fenrir.dr)
    expect(empress.move_bonus ?? 0).toBeGreaterThanOrEqual(3)
    expect(empress.ap).toBeGreaterThanOrEqual(9)
    expect(astraea.hp).toBeGreaterThanOrEqual(2200)

    // 檢驗實戰從 EnemyDef 繼承 moveBonus / apRegen / bossProfile
    const st = newGame({ name: '檢驗者', race: 'human', classId: 'fighter', seed: 11 })
    const combat = startCombat(st, [['wb_windhammer_fenrir', 1]], { skipDeploy: true, surprise: 'party' })
    const boss = combat.combatants.find((c) => c.defId === 'wb_windhammer_fenrir')!
    expect(boss.moveMax).toBeGreaterThanOrEqual(9) // DEX 22 (7) + move_bonus 3 = 10
    expect(boss.apRegen).toBeGreaterThanOrEqual(4)
    expect(bossProfileFor(boss)?.key).toBe('swift_predator')
    expect(lich.abilities).toContain('wb_sk_frost_phylactery_raise')
  })

  it('supports mid-combat boss summoning with max_active cap, timeline summon VFX metadata, and zero XP inflation', () => {
    const st = newGame({ name: '召喚測試者', race: 'human', classId: 'fighter', seed: 77 })
    st.party = [buildHero('pc', '勇者', 'fighter', 18, 'fighter_champion', 77)]
    const combat = startCombat(st, [['wb_dawnlight_forest_king', 1]], { skipDeploy: true, surprise: 'enemy' })
    flattenGrid(combat)
    const boss = combat.combatants.find((c) => c.defId === 'wb_dawnlight_forest_king')!
    const summonAb = abilityDef('wb_sk_withered_root_call')
    expect(summonAb.summon).toBeDefined()

    // 確認首領在自動回合中確實召喚出增援並寫入 summons 時間軸（驅動 summon_circle 特效）
    const summons = combat.combatants.filter((c) => c.summoned && c.summonedBy === boss.id)
    expect(summons.length).toBeGreaterThan(0)
    expect(summons.length).toBeLessThanOrEqual(summonAb.summon!.max_active ?? 2)
    expect(combat.timeline.some((t) => (t.summons?.length ?? 0) > 0)).toBe(true)
    // 達到上限時 availableSummonSlots 歸零，避免無限刷怪
    if (summons.length >= (summonAb.summon!.max_active ?? 2)) {
      expect(availableSummonSlots(combat, boss, summonAb.summon!)).toBe(0)
    }

    // 擊敗全部敵人結算戰報：與無召喚物同種戰鬥對比，確認召喚物貢獻 0 額外經驗值
    for (const c of combat.combatants) {
      if (c.side === 'enemy') c.hp = 0
    }
    combat.status = 'victory'
    const reportWithSummons = finishCombat(st)

    const stClean = newGame({ name: '召喚測試者', race: 'human', classId: 'fighter', seed: 77 })
    stClean.party = [buildHero('pc', '勇者', 'fighter', 18, 'fighter_champion', 77)]
    const cClean = startCombat(stClean, [['wb_dawnlight_forest_king', 1]], { skipDeploy: true, surprise: 'party' })
    for (const c of cClean.combatants) {
      if (c.side === 'enemy') c.hp = 0
    }
    cClean.status = 'victory'
    const reportClean = finishCombat(stClean)

    expect(reportWithSummons.changes?.xp?.[0]?.amount).toBe(reportClean.changes?.xp?.[0]?.amount)
  })

  it('makes hostile monsters and bosses actively flank behind targets and use displacement skills intelligently', () => {
    // 1) 驗證近戰怪物主動繞到玩家背後取得背襲 (+50%) 而非正面硬砍
    const st1 = newGame({ name: '靶子戰士', race: 'human', classId: 'fighter', seed: 108 })
    st1.party = [buildHero('pc', '靶子戰士', 'fighter', 15, undefined, 108)]
    const c1 = startCombat(st1, [['goblin', 1]], { tactical: true, surprise: 'party' })
    flattenGrid(c1)
    const pc1 = combatant(c1, 'pc')
    const gob = c1.combatants.find((c) => c.side === 'enemy')!
    pc1.pos = { x: 5, y: 3 }
    pc1.facing = 'E' // 玩家面朝東，所以 (4,3) 是玩家正背後！
    gob.pos = { x: 6, y: 3 } // 哥布林原本站在玩家正面 (6,3)
    gob.moveMax = 6
    gob.moveLeft = 6
    gob.ap = 4
    gob.apMax = 4
    gob.hp = 200
    gob.maxHp = 200
    const beforeLen = c1.timeline.length
    act(st1, { type: 'end_turn' })
    const gobAttacks = c1.timeline.slice(beforeLen).filter((t) => t.actor === gob.id && t.target === pc1.id)
    expect(gobAttacks.length).toBeGreaterThan(0)
    // 哥布林應主動移動到側翼或背後發動攻擊！
    expect(flankRelation(gob.pos!, pc1.pos!, pc1.facing!)).not.toBe('front')

    // 2) 驗證高速位移首領使用瞬移背刺技 (wb_sk_void_backstab) 精準瞬移至後排目標背後並發動攻擊
    const st2 = newGame({ name: '脆皮法師', race: 'human', classId: 'wizard', seed: 209 })
    st2.party = [buildHero('pc', '脆皮法師', 'wizard', 16, undefined, 209)]
    const c2 = startCombat(st2, [['wb_shadow_vale_shade', 1]], { tactical: true, surprise: 'party' })
    flattenGrid(c2)
    const mage = combatant(c2, 'pc')
    const shade = c2.combatants.find((c) => c.defId === 'wb_shadow_vale_shade')!
    mage.pos = { x: 3, y: 3 }
    mage.facing = 'E'
    mage.hp = 400
    mage.maxHp = 400
    shade.pos = { x: 8, y: 3 }
    shade.abilities = ['wb_sk_void_backstab'] // 只保留瞬移背刺以確定性驗證落點邏輯
    shade.ap = 6
    shade.apMax = 6
    const len2 = c2.timeline.length
    act(st2, { type: 'end_turn' })
    const tpEntry = c2.timeline.slice(len2).find((t) => t.actor === shade.id && t.moves?.some((m) => m.teleport))
    expect(tpEntry, 'Shadow boss should cast teleport-strike to gap-close').toBeDefined()
    const tpDest = tpEntry!.moves![0]!.path.at(-1)!
    expect(gridDist(tpDest, mage.pos!)).toBeLessThanOrEqual(2)
    expect(flankRelation(tpDest, mage.pos!, mage.facing!)).toBe('back')
    expect(flankRelation(shade.pos!, mage.pos!, mage.facing!)).toBe('back')
  })

  it('upgrades party companion auto-combat (auto_turn): zero idle turns, active flanking, emergency move-to-heal, and friendly-fire-safe AOE', () => {
    // 1) 驗證全員自動戰鬥絕不原地發呆：四職業隊伍遠距開局皆主動移動／施法／攻擊／防禦
    const st = newGame({ name: '隊長', race: 'human', classId: 'fighter', seed: 311 })
    st.party = [
      buildHero('pc', '戰士隊長', 'fighter', 12, 'fighter_battle_master', 301),
      buildHero('m2', '影刃隊友', 'rogue', 12, undefined, 302),
      buildHero('m3', '秘法隊友', 'wizard', 12, undefined, 303),
      buildHero('m4', '聖職隊友', 'cleric', 12, undefined, 304),
    ]
    const combat = startCombat(st, [['goblin', 3]], { tactical: true, surprise: 'party' })
    flattenGrid(combat)
    const partyUnits = combat.combatants.filter((c) => c.side === 'party')
    const foes = combat.combatants.filter((c) => c.side === 'enemy')
    partyUnits.forEach((u, idx) => {
      u.pos = { x: 0, y: 1 + idx }
      u.facing = 'E'
    })
    foes.forEach((f, idx) => {
      f.pos = { x: 7, y: 2 + idx }
      f.facing = 'W'
      f.hp = 160
      f.maxHp = 160
    })
    // 讓所有我方跑完第一回合的 auto_turn
    const actedBy = new Set<string>()
    for (let i = 0; i < 4 && combat.status === 'ongoing'; i++) {
      const cur = currentActor(combat)
      if (!cur || cur.side !== 'party') break
      const prevLen = combat.timeline.length
      act(st, { type: 'auto_turn' })
      const logs = combat.timeline.slice(prevLen).filter((e) => e.actor === cur.id)
      expect(logs.length, `Companion ${cur.name} (${cur.classId}) must NOT stand idle on auto_turn`).toBeGreaterThan(0)
      actedBy.add(cur.id)
    }
    expect(actedBy.size).toBe(4)

    // 2) 驗證牧師隊友在隊友瀕死且超出治療射程時，會主動走進治療射程並施放治療救人！
    const stHeal = newGame({ name: '前排戰士', race: 'human', classId: 'fighter', seed: 412 })
    stHeal.party = [
      buildHero('pc', '前排戰士', 'fighter', 10, undefined, 401),
      buildHero('m_cleric', '牧師隊友', 'cleric', 10, undefined, 402),
    ]
    const cHeal = startCombat(stHeal, [['goblin', 1]], { tactical: true, surprise: 'party' })
    flattenGrid(cHeal)
    const tank = combatant(cHeal, 'pc')
    const cleric = combatant(cHeal, 'm_cleric')
    const foe = cHeal.combatants.find((c) => c.side === 'enemy')!
    tank.pos = { x: 7, y: 3 }
    tank.hp = -4
    tank.vitalState = 'dying'
    cleric.pos = { x: 1, y: 3 }
    cleric.moveMax = 6
    cleric.moveLeft = 6
    cleric.ap = 6
    cleric.slots = [4, 3, 2, 1, 1]
    cleric.abilities = ['cure_wounds'] // 射程 1 格的近身治療，迫使牧師必須先跑過去再救人！
    foe.pos = { x: 10, y: 0 }
    cHeal.order = [cleric.id, tank.id, foe.id]
    cHeal.turn = 0
    act(stHeal, { type: 'auto_turn' })
    expect(gridDist(cleric.pos!, tank.pos!)).toBeLessThanOrEqual(2)
    expect(tank.hp).toBeGreaterThan(0)
    expect(tank.vitalState).toBeUndefined()

    // 3) 驗證法師隊友在自動戰鬥中會對準敵群施放火球術，但絕不誤傷身旁殘血隊友！
    const stAoe = newGame({ name: '法師', race: 'human', classId: 'wizard', seed: 513 })
    stAoe.party = [
      buildHero('pc', '法師', 'wizard', 10, undefined, 501),
      buildHero('m_ally', '殘血隊友', 'fighter', 10, undefined, 502),
    ]
    const cAoe = startCombat(stAoe, [['goblin', 2]], { tactical: true, surprise: 'party' })
    flattenGrid(cAoe)
    const wiz = combatant(cAoe, 'pc')
    const lowAlly = combatant(cAoe, 'm_ally')
    const gobs = cAoe.combatants.filter((c) => c.side === 'enemy')
    wiz.pos = { x: 1, y: 3 }
    wiz.abilities = ['fireball', 'fire_bolt']
    wiz.slots = [4, 3, 3]
    wiz.ap = 6
    lowAlly.pos = { x: 6, y: 3 }
    lowAlly.hp = 10 // 殘血！火球若砸 (6,3) 會炸死隊友
    gobs[0]!.pos = { x: 6, y: 4 }
    gobs[1]!.pos = { x: 7, y: 4 }
    cAoe.order = [wiz.id, lowAlly.id, gobs[0]!.id, gobs[1]!.id]
    cAoe.turn = 0
    const lenAoe = cAoe.timeline.length
    act(stAoe, { type: 'auto_turn' })
    const ffHits = cAoe.timeline.slice(lenAoe).filter((e) => e.actor === wiz.id && e.friendlyFire && e.target === lowAlly.id)
    expect(ffHits.length, 'Wizard auto-combat should avoid blasting low-HP ally with Fireball').toBe(0)
  })

  it('enforces genuine high difficulty on World Bosses: weak underleveled parties fail while built parties engage in tactical multi-phase battles', () => {
    // 1) 未成型低級散隊（Lv.10 無副職無傳說裝）挑戰 Lv.14 世界首領「暴雪巨狼王」必敗
    let weakWins = 0
    for (let i = 0; i < 4; i++) {
      const st = newGame({ name: '冒進小隊', race: 'human', classId: 'fighter', seed: 6000 + i })
      st.party = [
        buildHero('pc', '新兵', 'fighter', 10, undefined, 600 + i),
        buildHero('m2', '遊俠', 'ranger', 10, undefined, 610 + i),
        buildHero('m3', '法師', 'wizard', 10, undefined, 620 + i),
        buildHero('m4', '牧師', 'cleric', 10, undefined, 630 + i),
      ]
      const combat = startCombat(st, [['wb_windhammer_fenrir', 1]], { skipDeploy: true })
      let guard = 0
      while (combat.status === 'ongoing' && guard++ < 180) act(st, { type: 'auto_turn' })
      if (combat.status === 'victory') weakWins++
    }
    expect(weakWins, 'Underleveled Lv.10 squad should not defeat high-difficulty World Boss').toBe(0)

    // 2) 成體系 Lv.15 5E 進階子職業四人隊挑戰「古森朽王・莫爾甘」：觸發多階段、召喚增援、破盾並能取勝！
    let builtWins = 0
    let totalSummons = 0
    let totalFlanks = 0
    for (let i = 0; i < 3; i++) {
      const st = newGame({ name: '精銳團', race: 'human', classId: 'fighter', seed: 7000 + i })
      st.party = [
        buildHero('pc', '隊長', 'fighter', 15, 'fighter_battle_master', 700 + i),
        buildHero('m2', '聖騎', 'paladin', 15, 'paladin_devotion', 710 + i),
        buildHero('m3', '法師', 'wizard', 15, 'wizard_evocation', 720 + i),
        buildHero('m4', '牧師', 'cleric', 15, 'cleric_life', 730 + i),
      ]
      const combat = startCombat(st, [['wb_dawnlight_forest_king', 1]], { skipDeploy: true })
      let guard = 0
      while (combat.status === 'ongoing' && guard++ < 260) act(st, { type: 'auto_turn' })
      if (combat.status === 'victory') builtWins++
      totalSummons += combat.combatants.filter((c) => c.summoned).length
      totalFlanks += combat.timeline.filter((t) => t.flank === 'back' || t.flank === 'side').length
    }
    expect(builtWins).toBeGreaterThanOrEqual(2)
    expect(totalSummons).toBeGreaterThan(0)
    expect(totalFlanks).toBeGreaterThan(0)
    expect(worldBossById('wb_mythic_astral_architect')).toBeDefined()
  })
})

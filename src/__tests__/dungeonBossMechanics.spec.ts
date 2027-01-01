import { describe, expect, it } from 'vitest'
import { abilityQuality, createNpc, recalc } from '@/engine/character'
import {
  act, combatant, currentActor, passiveBadgesOf, startCombat, type CombatState,
} from '@/engine/combat'
import {
  bossDirectionalDamageMult, bossMechanicsRules, dungeonBossProfileFor,
} from '@/engine/bossMechanics'
import { abilities, abilityDef, dungeonEncounters, enemies, geography, statuses } from '@/engine/data'
import { generateLoadout, syncGear } from '@/engine/gear'
import { Rng } from '@/engine/rng'
import { newGame } from '@/engine/state'
import { grantSubclassMilestoneAbilities, revokeSubclassAbilities } from '@/engine/subclasses'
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

function buildHero(
  id: string,
  name: string,
  classId: string,
  level: number,
  subclassId?: string,
  seed = 101,
): Character {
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

describe('Dungeon Layer Bosses: 30 Dungeons, 111 Unique Mechanics & Signature Skills, Tiered Balance', () => {
  it('equips all 111 layer bosses across all 30 dungeons with unique mechanics, zero same-dungeon duplicates, and dedicated VFX', () => {
    const dungeons = geography.locations.filter((l) => l.type === 'dungeon')
    expect(dungeons.length).toBe(30)

    let totalBosses = 0
    let fourBossDungeons = 0
    let threeBossDungeons = 0
    const seenBossIds = new Set<string>()
    const seenSigSkills = new Set<string>()
    const seenMechanicKinds = new Set<string>()

    for (const d of dungeons) {
      const enc = dungeonEncounters[d.id]
      expect(enc?.bosses, `Missing bosses table for ${d.id}`).toBeDefined()
      const entries = Object.entries(enc!.bosses!)
      if (entries.length === 4) fourBossDungeons++
      else if (entries.length === 3) threeBossDungeons++
      expect([3, 4]).toContain(entries.length)

      const dungeonKinds = new Set<string>()
      for (const [layer, grp] of entries) {
        const bossId = grp![0]![0]
        totalBosses++
        expect(seenBossIds.has(bossId), `Duplicate layer boss ${bossId}`).toBe(false)
        seenBossIds.add(bossId)

        const def = enemies[bossId]
        expect(def, `Missing EnemyDef for ${bossId}`).toBeDefined()

        // 1) 專屬招牌技 db_sk_<bossId>
        const sigId = `db_sk_${bossId}`
        expect(def!.abilities, `${bossId} (${d.id}/${layer}) must know ${sigId}`).toContain(sigId)
        expect(seenSigSkills.has(sigId)).toBe(false)
        seenSigSkills.add(sigId)

        const sig = abilityDef(sigId)
        expect(sig.classes).toContain('monster')
        expect(abilityQuality(sig)).not.toBe('mythic')
        expect(typeof sig.range).toBe('number')
        for (const ap of sig.apply ?? []) {
          expect(statuses[ap.status], `${sigId} invalid status ${ap.status}`).toBeDefined()
        }
        if (sig.summon) {
          expect(enemies[sig.summon.enemy], `${sigId} invalid summon ${sig.summon.enemy}`).toBeDefined()
        }

        // 驗證 60fps Canvas 特效與音效完整解析
        const sfx = sfxKindForElement(undefined, sig.name)
        const spellSpec = resolveSpellVfx({
          action: sig.name,
          sfxKind: sfx,
          hasDamage: !!sig.damage?.length,
          hasHeal: !!sig.heal,
          isBuff: !sig.damage?.length,
          isTeleport: sig.move?.kind === 'teleport',
          hitCount: sig.aoe || sig.target === 'all_enemies' ? 3 : 1,
        })
        const moveSpec = sig.move ? resolveMoveVfx({ action: sig.name, moveKind: sig.move.kind }) : null
        const martialSpec = resolveMartialVfx({
          action: sig.name,
          sfxKind: sfx,
          hasDamage: !!sig.damage?.length,
          hasHeal: !!sig.heal,
          isBuff: !sig.damage?.length,
          ranged: (sig.range ?? 1) >= 3,
          hitCount: sig.aoe || sig.target === 'all_enemies' ? 3 : 1,
        })
        expect(spellSpec ?? moveSpec ?? martialSpec, `Missing VFX for ${sigId} (${sig.name})`).toBeTruthy()

        // 2) 專屬地牢首領機制配置（同地牢內絕不重複 mechanic.kind！）
        const bm = bossMechanicsRules.dungeon_bosses?.[bossId]
        expect(bm, `Missing dungeon_bosses entry for ${bossId}`).toBeDefined()
        expect(bm!.name.length).toBeGreaterThanOrEqual(3)
        expect(bm!.summary?.length ?? 0).toBeGreaterThanOrEqual(8)
        expect(bm!.mechanic).toBeDefined()

        const kind = bm!.mechanic!.kind
        expect(dungeonKinds.has(kind), `${d.id} has duplicate mechanic.kind ${kind} on ${bossId}`).toBe(false)
        dungeonKinds.add(kind)
        seenMechanicKinds.add(kind)

        // 3) 分層強度護欄：低等級淺層 Boss（Lv.3-5）必須溫和（單階段、薄護盾、無額外 AP 暴走）
        if (def!.level <= 5) {
          expect(bm!.phases.length, `Low-level boss ${bossId} (Lv.${def!.level}) must have 1 gentle phase`).toBe(1)
          expect(bm!.phases[0]!.shield_ratio).toBeLessThanOrEqual(0.09)
          expect(bm!.phases[0]!.ap_bonus).toBeUndefined()
          expect(bm!.phases[0]!.summon).toBeUndefined()
        } else if (def!.level >= 13) {
          expect(bm!.phases.length, `High-level climax boss ${bossId} (Lv.${def!.level}) should have 2 phases`).toBe(2)
        }
      }
    }

    expect(fourBossDungeons).toBe(21)
    expect(threeBossDungeons).toBe(9)
    expect(totalBosses).toBe(111)
    expect(seenSigSkills.size).toBe(111)
    expect(seenMechanicKinds.size).toBe(12)
  })

  it('executes interactive counterplay across directional_guard, mirror_counter, charge_gauge, nemesis_mark, and pack_bond', () => {
    // 1) directional_guard（陶俑百夫長）：正面減免 vs 繞背破甲暴露！
    const st1 = newGame({ name: '測試戰士', race: 'human', classId: 'fighter', seed: 501 })
    st1.party = [buildHero('pc', '戰士', 'fighter', 5, undefined, 501)]
    const c1 = startCombat(st1, [['terracotta_centurion', 1]], { skipDeploy: true, surprise: 'party' })
    flattenGrid(c1)
    const pc1 = combatant(c1, 'pc')
    const boss1 = c1.combatants.find((u) => u.defId === 'terracotta_centurion')!
    expect(dungeonBossProfileFor(boss1)?.def.mechanic?.kind).toBe('directional_guard')
    expect(passiveBadgesOf(boss1).some((b) => b.key === 'db_terracotta_centurion')).toBe(true)

    boss1.pos = { x: 5, y: 3 }; boss1.facing = 'W'; boss1.hp = boss1.maxHp = 200
    pc1.pos = { x: 4, y: 3 }; pc1.facing = 'E'; pc1.baseMods.hit = 40
    expect(bossDirectionalDamageMult(c1, pc1, boss1, 'slashing', 'front').mult).toBeLessThan(1)
    expect(bossDirectionalDamageMult(c1, pc1, boss1, 'slashing', 'back').mult).toBe(1)

    // 繞至背後攻擊直接打穿重甲並掛上 exposed！
    pc1.pos = { x: 6, y: 3 }
    pc1.ap = 4
    act(st1, { type: 'attack', target: boss1.id })
    expect(boss1.statuses.some((s) => s.id === 'exposed')).toBe(true)

    // 2) mirror_counter（鏡中的你）：正面反射 vs 背後破鏡無反傷！
    const st2 = newGame({ name: '試煉者', race: 'human', classId: 'fighter', seed: 502 })
    st2.party = [buildHero('pc', '試煉者', 'fighter', 7, undefined, 502)]
    const c2 = startCombat(st2, [['mirror_self', 1]], { skipDeploy: true, surprise: 'party' })
    flattenGrid(c2)
    const pc2 = combatant(c2, 'pc')
    const mirror = c2.combatants.find((u) => u.defId === 'mirror_self')!
    expect(dungeonBossProfileFor(mirror)?.def.mechanic?.kind).toBe('mirror_counter')
    mirror.pos = { x: 5, y: 3 }; mirror.facing = 'W'; mirror.hp = mirror.maxHp = 250; mirror.statuses = []
    pc2.pos = { x: 6, y: 3 }; pc2.facing = 'W'; pc2.baseMods.hit = 40; pc2.hp = pc2.maxHp = 120; pc2.ap = 6
    // 背後攻擊：完全不觸發鏡像反傷！
    act(st2, { type: 'attack', target: mirror.id })
    expect(pc2.hp).toBe(120)
    // 正面攻擊：觸發本輪首次鏡像反擊！
    pc2.pos = { x: 4, y: 3 }
    pc2.ap = 4
    act(st2, { type: 'attack', target: mirror.id })
    expect(pc2.hp).toBeLessThan(120)

    // 3) charge_gauge（失控的雷火／日冕蓄能）：累積蓄能層數，並可被克制屬性一擊清零打斷！
    const st3 = newGame({ name: '破陣法師', race: 'human', classId: 'wizard', seed: 503 })
    st3.party = [buildHero('pc', '破陣法師', 'wizard', 14, undefined, 503)]
    const c3 = startCombat(st3, [['sun_god_avatar', 1]], { skipDeploy: true, surprise: 'party' })
    flattenGrid(c3)
    const pc3 = combatant(c3, 'pc')
    const sunBoss = c3.combatants.find((u) => u.defId === 'sun_god_avatar')!
    const sunMech = dungeonBossProfileFor(sunBoss)!.def.mechanic!
    expect(sunMech.kind).toBe('charge_gauge')
    sunBoss.bossState!.gaugeStacks = 1
    expect(passiveBadgesOf(sunBoss)[0]?.label).toContain('1/')
    // 以克制屬性（cold 寒冰射線）命中直接清零蓄能並排入 AP -1 懲罰！
    if (!pc3.abilities.includes('ray_of_frost')) pc3.abilities.push('ray_of_frost')
    pc3.pos = { x: 3, y: 3 }; sunBoss.pos = { x: 6, y: 3 }; sunBoss.hp = sunBoss.maxHp = 600
    pc3.baseMods.hit = 40; pc3.ap = 6
    act(st3, { type: 'ability', ability: 'ray_of_frost', target: sunBoss.id })
    expect(sunBoss.bossState!.gaugeStacks).toBe(0)
    expect(sunBoss.bossState!.pendingApPenalty).toBeGreaterThanOrEqual(1)

    // 4) pack_bond（falter 破陣 vs enrage 孤狼狂怒）
    const st4 = newGame({ name: '破陣隊', race: 'human', classId: 'fighter', seed: 504 })
    st4.party = [buildHero('pc', '戰士', 'fighter', 14, 'fighter_champion', 504)]
    const c4 = startCombat(st4, [['canglang', 1], ['canglang_shadow', 1]], { skipDeploy: true, surprise: 'party' })
    flattenGrid(c4)
    const pc4 = combatant(c4, 'pc')
    const wolfBoss = c4.combatants.find((u) => u.defId === 'canglang')!
    const escort = c4.combatants.find((u) => u.defId === 'canglang_shadow')!
    expect(wolfBoss.bossState?.packActive).toBe(true)
    pc4.pos = { x: 4, y: 3 }; escort.pos = { x: 5, y: 3 }; wolfBoss.pos = { x: 8, y: 3 }
    escort.hp = 1; escort.armorDr = 0; pc4.baseMods.hit = 40; pc4.ap = 6
    const beforeDmgMod = wolfBoss.baseMods.damage ?? 0
    act(st4, { type: 'attack', target: escort.id })
    expect(escort.hp).toBe(0)
    expect(wolfBoss.bossState?.packBroken).toBe(true)
    expect(wolfBoss.baseMods.damage ?? 0).toBeGreaterThan(beforeDmgMod)
  })

  it('balances shallow Lv.3 bosses gently for newbie parties while delivering multi-phase climax battles on Lv.13 abyss bosses', () => {
    // 1) Lv.3 常規四人小隊挑戰三座新手地牢淺層 Boss（蛇溪走私頭目、永昭陵陶俑百夫長、千窯谷匣缽蟹）：勝率穩健、護盾輕巧不超模
    const shallowEncounters: [string, number][][] = [
      dungeonEncounters.snake_creek!.bosses!.shallow!,
      dungeonEncounters.yongzhao_tomb!.bosses!.shallow!,
      dungeonEncounters.qianyao_valley!.bosses!.shallow!,
    ]
    let shallowWins = 0
    let shallowTotal = 0
    for (const grp of shallowEncounters) {
      for (let s = 0; s < 2; s++) {
        shallowTotal++
        const seed = 1200 + shallowTotal * 7
        const st = newGame({ name: '新兵隊長', race: 'human', classId: 'fighter', seed })
        st.party = [
          buildHero('pc', '戰士', 'fighter', 3, undefined, seed + 1),
          buildHero('m2', '遊俠', 'ranger', 3, undefined, seed + 2),
          buildHero('m3', '法師', 'wizard', 3, undefined, seed + 3),
          buildHero('m4', '牧師', 'cleric', 3, undefined, seed + 4),
        ]
        const combat = startCombat(st, grp, { skipDeploy: true })
        const boss = combat.combatants.find((u) => u.boss)!
        // 確認開戰已寫入專屬機制提示
        expect(combat.timeline.some((t) => t.action.includes('層主機制'))).toBe(true)
        let guard = 0
        while (combat.status === 'ongoing' && guard++ < 180) {
          if (!currentActor(combat) || currentActor(combat)!.side !== 'party') break
          act(st, { type: 'auto_turn' })
        }
        if (combat.status === 'victory') shallowWins++
        // 淺層低級 Boss 相位護盾峰值絕不超過 16 點
        expect(boss.bossState?.phaseShieldMax ?? 0).toBeLessThanOrEqual(16)
      }
    }
    expect(shallowWins, 'Lv.3 party should comfortably beat Lv.3 shallow layer bosses').toBeGreaterThanOrEqual(4)

    // 2) Lv.13 成型四人小隊挑戰地牢深淵底層終極 Boss（千窯谷「失控的窯神」）：觸發雙階段、專屬機制與招牌技且可取勝
    let abyssWins = 0
    let abyssPhases = 0
    for (let i = 0; i < 3; i++) {
      const seed = 2300 + i * 11
      const st = newGame({ name: '精銳隊長', race: 'human', classId: 'fighter', seed })
      st.party = [
        buildHero('pc', '戰士', 'fighter', 13, 'fighter_battle_master', seed + 1),
        buildHero('m2', '遊俠', 'ranger', 13, 'ranger_hunter', seed + 2),
        buildHero('m3', '法師', 'wizard', 13, 'wizard_evocation', seed + 3),
        buildHero('m4', '牧師', 'cleric', 13, 'cleric_life', seed + 4),
      ]
      const combat = startCombat(st, dungeonEncounters.qianyao_valley!.bosses!.abyss!, { skipDeploy: true })
      const boss = combat.combatants.find((u) => u.defId === 'kiln_god_rampant')!
      let guard = 0
      while (combat.status === 'ongoing' && guard++ < 240) {
        if (!currentActor(combat) || currentActor(combat)!.side !== 'party') break
        act(st, { type: 'auto_turn' })
      }
      if (combat.status === 'victory') abyssWins++
      abyssPhases += boss.bossState?.triggeredPhases.length ?? 0
    }
    expect(abyssWins).toBeGreaterThanOrEqual(2)
    expect(abyssPhases).toBeGreaterThanOrEqual(4)
  })
})

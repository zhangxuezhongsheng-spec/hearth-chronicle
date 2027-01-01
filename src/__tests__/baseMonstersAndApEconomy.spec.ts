import { describe, expect, it } from 'vitest'
import { abilityQuality, apMaxFor, apRegenFor, combatBonuses, createNpc, recalc } from '@/engine/character'
import {
  act, combatant, currentActor, flankRelation, gridDist, startCombat, unusableReason, weaponRangeOf,
  type CombatState,
} from '@/engine/combat'
import { abilities, abilityDef, combatRules, enemies, statuses } from '@/engine/data'
import { gearBonuses, generateLoadout, syncGear } from '@/engine/gear'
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
  if (level >= 22) {
    const mythic = Object.values(abilities).find((a) => a.quality === 'mythic' && a.classes.includes(classId))
    if (mythic && !c.abilities.includes(mythic.id)) c.abilities.push(mythic.id)
  }
  syncGear(c, c.weapon)
  recalc(c)
  c.hp = c.maxHp
  return c
}

describe('Base Monsters Overhaul (717 monsters, 64 m_sk_* skills, Ignore-Threat Backline Hunters) & AP Economy', () => {
  it('equips all 717 base monsters with explicit AI styles, thematic skills, valid ranged ranges, and dedicated VFX', () => {
    const baseMonsters = Object.values(enemies).filter((e) => !e.id.startsWith('wb_'))
    expect(baseMonsters.length).toBeGreaterThanOrEqual(717)

    let zeroSkillCount = 0
    let hunterCount = 0
    let rangedGunnersChecked = 0
    let parkBossesWithGates = 0

    for (const e of baseMonsters) {
      expect(e.ai_style, `${e.id} missing explicit ai_style`).toBeTruthy()
      const abs = e.abilities ?? []
      if (abs.length === 0) zeroSkillCount++
      for (const abId of abs) {
        const ab = abilities[abId]
        expect(ab, `${e.id} references missing ability ${abId}`).toBeDefined()
        expect(ab!.classes, `${abId} should include 'monster'`).toContain('monster')
        expect(abilityQuality(ab!), `${abId} must not leak into player mythic quality`).not.toBe('mythic')
        for (const ap of ab!.apply ?? []) {
          expect(statuses[ap.status], `${abId} references unknown status ${ap.status}`).toBeDefined()
        }
        if (ab!.summon) {
          expect(enemies[ab!.summon.enemy], `${abId} references unknown summon ${ab!.summon.enemy}`).toBeDefined()
        }
      }
      if (e.ai_style === 'backline_hunter') {
        hunterCount++
        expect(e.ignore_threat, `${e.id} backline_hunter should set ignore_threat: true`).toBe(true)
        const hasMobility = abs.some((id) => {
          const mk = abilities[id]?.move?.kind
          return mk === 'teleport' || mk === 'leap' || mk === 'charge'
        }) || (e.move_bonus ?? 0) >= 1
        expect(hasMobility, `${e.id} backline_hunter needs mobility/gap-closer`).toBe(true)
      }
      if (/火槍|火銃|火砲|砲手|弓手|弓箭|射手|狙擊|弩手|musketeer|gunner|cannon|archer|sniper|crossbow/i.test(`${e.id} ${e.name}`)) {
        rangedGunnersChecked++
        expect(e.weapon.range ?? 1, `${e.id} (${e.name}) ranged weapon range should be >= 4`).toBeGreaterThanOrEqual(4)
      }
      if (/^(lp|fg|pp)_/.test(e.id) && e.ability_hp_below && Object.keys(e.ability_hp_below).length > 0) {
        parkBossesWithGates++
      }
    }

    expect(zeroSkillCount, 'No base monster should have 0 skills').toBe(0)
    expect(hunterCount, 'Should have substantial roster of ignore-threat backline hunters').toBeGreaterThanOrEqual(85)
    expect(rangedGunnersChecked).toBeGreaterThanOrEqual(8)
    expect(baseMonsters.filter((e) => (e.weapon.range ?? 1) >= 4).length).toBeGreaterThanOrEqual(150)
    expect(parkBossesWithGates).toBeGreaterThanOrEqual(18)

    // 檢驗全部 64 個全新基礎怪技能 m_sk_* 皆有專屬 60fps Canvas 特效與音效映射
    const mSkills = Object.values(abilities).filter((a) => a.id.startsWith('m_sk_'))
    expect(mSkills.length).toBeGreaterThanOrEqual(64)
    for (const ab of mSkills) {
      expect(typeof ab.range, `${ab.id} missing numeric range`).toBe('number')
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
      expect(spellSpec ?? moveSpec ?? martialSpec, `Missing VFX for ${ab.id} (${ab.name})`).toBeTruthy()
    }
  })

  it('scales base monster apRegen by level so mid/late-game monsters reliably act', () => {
    const checkRegen = (enemyId: string) => {
      const st = newGame({ name: '檢驗者', race: 'human', classId: 'fighter', seed: 17 })
      const c = startCombat(st, [[enemyId, 1]], { skipDeploy: true, surprise: 'party' })
      return c.combatants.find((u) => u.defId === enemyId)!.apRegen
    }
    expect(checkRegen('goblin')).toBe(2)
    expect(checkRegen('iron_cross_blade')).toBeGreaterThanOrEqual(3)
    expect(checkRegen('mythic_rift_stalker')).toBeGreaterThanOrEqual(4)
  })

  it('proves ignore-threat backline hunters bypass high-threat frontline tanks to dive squishy healers/casters unless hard-taunted', () => {
    // 場景 A：前排重甲坦克仇恨高達 500，但切後排獵手（iron_cross_blade）完全無視仇恨，直接位移突進切後排治療／法師！
    const setupBattle = (seed: number) => {
      const st = newGame({ name: '鐵壁坦克', race: 'human', classId: 'fighter', seed })
      st.party = [
        buildHero('pc', '鐵壁坦克', 'fighter', 12, 'fighter_battle_master', seed + 1),
        buildHero('m_pal', '副坦聖騎', 'paladin', 12, undefined, seed + 2),
        buildHero('m_wiz', '脆皮法師', 'wizard', 12, undefined, seed + 3),
        buildHero('m_clr', '後排牧師', 'cleric', 12, undefined, seed + 4),
      ]
      const combat = startCombat(st, [['iron_cross_blade', 1]], { skipDeploy: true })
      flattenGrid(combat)
      const tank = combatant(combat, 'pc')
      const pal = combatant(combat, 'm_pal')
      const wiz = combatant(combat, 'm_wiz')
      const clr = combatant(combat, 'm_clr')
      const hunter = combat.combatants.find((u) => u.defId === 'iron_cross_blade')!

      tank.pos = { x: 4, y: 3 }; tank.facing = 'E'; tank.armorDr = 9; tank.threat = 500; tank.hp = tank.maxHp = 400; tank.statuses = []; tank.baseInitiative = tank.initiative = 50
      pal.pos = { x: 4, y: 2 }; pal.facing = 'E'; pal.armorDr = 7; pal.threat = 350; pal.hp = pal.maxHp = 380; pal.statuses = []; pal.baseInitiative = pal.initiative = 30
      wiz.pos = { x: 1, y: 4 }; wiz.facing = 'E'; wiz.armorDr = 0; wiz.threat = 0; wiz.hp = wiz.maxHp = 220; wiz.statuses = []; wiz.baseInitiative = wiz.initiative = 20
      clr.pos = { x: 1, y: 2 }; clr.facing = 'E'; clr.armorDr = 1; clr.threat = 0; clr.hp = clr.maxHp = 220; clr.statuses = []; clr.baseInitiative = clr.initiative = 10
      hunter.pos = { x: 6, y: 3 }; hunter.facing = 'W'; hunter.hp = hunter.maxHp = 350; hunter.statuses = []; hunter.usedTurn = {}; hunter.usedCombat = {}; hunter.baseInitiative = hunter.initiative = 40
      hunter.ap = 6; hunter.apMax = 6; hunter.moveMax = 6; hunter.moveLeft = 6
      // 保留位移切後排核心技能以確定性檢驗繞過前排
      hunter.abilities = ['m_sk_night_assassinate', 'm_sk_throat_cut']
      combat.actedThisRound = []
      combat.order = [tank.id, hunter.id, pal.id, wiz.id, clr.id]
      combat.turn = 0
      return { st, combat, tank, pal, wiz, clr, hunter }
    }

    const caseA = setupBattle(801)
    expect(caseA.hunter.ai?.ignore_threat).toBe(true)
    expect(caseA.hunter.aiStyle).toBe('backline_hunter')
    const lenA = caseA.combat.timeline.length
    act(caseA.st, { type: 'end_turn' }) // 結束坦克回合 -> 執行獵手回合
    const hunterLogsA = caseA.combat.timeline.slice(lenA).filter((t) => t.actor === caseA.hunter.id)
    const attackedBackline = hunterLogsA.some((t) => t.target === caseA.clr.id || t.target === caseA.wiz.id)
    const attackedTank = hunterLogsA.some((t) => t.target === caseA.tank.id)
    expect(
      attackedBackline,
      `Ignore-threat hunter must dive backline cleric/wizard past 500-threat tank; pos=${JSON.stringify(caseA.hunter.pos)} logs=${JSON.stringify(hunterLogsA.map((t) => ({ a: t.action, t: t.target, m: t.moves })))}`,
    ).toBe(true)
    expect(attackedTank, 'Ignore-threat hunter should not waste turn hitting 500-threat frontline tank').toBe(false)
    // 且確實完成了位移靠近後排（或直接落在後排背側）
    const backDist = Math.min(
      gridDist(caseA.hunter.pos!, caseA.clr.pos!),
      gridDist(caseA.hunter.pos!, caseA.wiz.pos!),
    )
    expect(backDist).toBeLessThanOrEqual(2)

    // 場景 B：前排坦克施加「嘲諷（taunted）」硬控時，強制壓制 ignore_threat，逼迫獵手改打坦克！
    const caseB = setupBattle(802)
    caseB.hunter.statuses.push({ id: 'taunted', turns: 2, source: caseB.tank.id })
    const lenB = caseB.combat.timeline.length
    act(caseB.st, { type: 'end_turn' })
    const hunterLogsB = caseB.combat.timeline.slice(lenB).filter((t) => t.actor === caseB.hunter.id)
    expect(hunterLogsB.some((t) => t.target === caseB.tank.id), 'Hard taunt must override ignore_threat').toBe(true)
    expect(hunterLogsB.some((t) => t.target === caseB.clr.id || t.target === caseB.wiz.id)).toBe(false)
  })

  it('enforces bounded AP scaling, regen caps, 1/turn AP potion limit, and closes all infinite AP skill loopholes', () => {
    // 1) 屬性與等級 AP 上限及回復曲線驗證（保留屬性收益但絕不膨脹至 19 AP）
    expect(combatRules.ap.max).toBe(9)
    expect(combatRules.ap.regen_cap).toBe(4)
    expect(combatRules.ap.gear_regen_cap).toBe(2)
    expect(combatRules.ap.total_regen_cap).toBe(6)
    expect(combatRules.ap.max_bonus_ap_per_turn).toBe(4)

    expect(apMaxFor(1, { str: 10, dex: 10, int: 10, fai: 10, cha: 10 })).toBe(3)
    expect(apMaxFor(1, { str: 10, dex: 18, int: 10, fai: 10, cha: 14 })).toBe(5)
    expect(apMaxFor(15, { str: 10, dex: 22, int: 10, fai: 10, cha: 16 })).toBe(8)
    expect(apMaxFor(30, { str: 30, dex: 30, int: 30, fai: 30, cha: 30 })).toBe(9)
    expect(apRegenFor(1)).toBe(2)
    expect(apRegenFor(10)).toBe(3)
    expect(apRegenFor(20)).toBe(4)
    expect(apRegenFor(30)).toBe(4)

    // 2) 技能無限回 AP 漏洞封堵驗證
    expect(abilityDef('time_stop').ap_gain).toBe(5)
    expect(abilityDef('time_stop').uses?.per_combat).toBe(1)
    expect(abilityDef('time_stop').uses?.per_turn).toBe(1)
    expect(abilityDef('misty_step').ap_gain ?? 0).toBe(0)
    expect(abilityDef('misty_step').uses?.per_turn).toBe(1)
    expect(abilityDef('earth_shrink').ap_gain ?? 0).toBe(0)
    expect(abilityDef('earth_shrink').uses?.per_turn).toBe(1)
    expect(abilityDef('action_surge').ap_gain).toBe(3)
    expect(abilityDef('action_surge').uses?.per_combat).toBe(1)
    for (const id of ['battle_rhythm', 'opportunist', 'quick_stab', 'quick_shot', 'palm_strike', 'pommel_strike']) {
      expect(abilityDef(id).uses?.per_turn, `${id} must have per_turn cap`).toBeLessThanOrEqual(2)
    }

    // 3) 活力藥劑每回合限飲 1 瓶（杜絕連喝刷無限 AP）
    const st = newGame({ name: '藥劑測試', race: 'human', classId: 'fighter', seed: 901 })
    st.inventory.push({ name: '活力藥劑', qty: 3 })
    const combat = startCombat(st, [['goblin', 1]], { skipDeploy: true, surprise: 'party' })
    const pc = combatant(combat, 'pc')
    pc.ap = 2
    act(st, { type: 'item', item: '活力藥劑', target: 'pc' })
    expect(pc.usedTurn['__item_ap__']).toBe(1)
    expect(() => act(st, { type: 'item', item: '活力藥劑', target: 'pc' })).toThrow('本回合已使用過回復行動點的藥劑')

    // 4) 單回合額外回 AP 總額上限（max_bonus_ap_per_turn = 4）實戰檢核
    const st2 = newGame({ name: '節奏測試', race: 'human', classId: 'fighter', seed: 902 })
    st2.party = [buildHero('pc', '武神', 'fighter', 20, 'fighter_champion', 902)]
    const c2 = startCombat(st2, [['giant_skeleton', 1]], { skipDeploy: true, surprise: 'party' })
    flattenGrid(c2)
    const hero = combatant(c2, 'pc')
    const foe = c2.combatants.find((u) => u.side === 'enemy')!
    hero.pos = { x: 3, y: 3 }
    foe.pos = { x: 4, y: 3 }
    foe.hp = foe.maxHp = 500
    hero.abilities = [...new Set([...hero.abilities, 'action_surge', 'breath_cycle', 'battle_rhythm'])]
    hero.ap = 3
    act(st2, { type: 'ability', ability: 'action_surge' }) // +3 bonus AP (total gained = 3)
    const afterSurge = hero.ap
    expect(hero.apGainedTurn).toBe(3)
    act(st2, { type: 'ability', ability: 'breath_cycle' }) // 0 AP 原欲 +2，受單回合上限 4 約束最多再 +1
    expect(hero.apGainedTurn).toBe(4)
    expect(hero.ap).toBe(afterSurge + 1) // 確認被截斷為 +1 而非 +2！
    expect(unusableReason(c2, hero, 'breath_cycle')).toBe('本回合已使用')
    expect(gearBonuses(st2.party[0]!).mods.ap_regen ?? 0).toBeLessThanOrEqual(2)
    expect(combatBonuses(st2.party[0]!).ap_regen.total).toBeLessThanOrEqual(6)
    expect(weaponRangeOf(hero)).toBeGreaterThanOrEqual(1)
  })

  it('verifies real multi-tier combat pacing (Lv.5 / Lv.11 / Lv.24 / Lv.30): monsters actively act, reposition, and pressure backlines without 1-turn infinite player stomps', () => {
    const runTier = (
      label: string,
      partyLevel: number,
      group: [string, number][],
      seeds: number[],
      withSub = false,
    ) => {
      let totalEnemyActions = 0
      let totalRounds = 0
      let fightsWithEnemyActions = 0
      let totalDisplacements = 0

      for (const seed of seeds) {
        const st = newGame({ name: '隊長', race: 'human', classId: 'fighter', seed })
        st.party = [
          buildHero('pc', '戰士', 'fighter', partyLevel, withSub ? 'fighter_battle_master' : undefined, seed + 1),
          buildHero('m2', '遊俠', 'ranger', partyLevel, withSub ? 'ranger_hunter' : undefined, seed + 2),
          buildHero('m3', '法師', 'wizard', partyLevel, withSub ? 'wizard_evocation' : undefined, seed + 3),
          buildHero('m4', '牧師', 'cleric', partyLevel, withSub ? 'cleric_life' : undefined, seed + 4),
        ]
        const combat = startCombat(st, group, { skipDeploy: true })
        const enemyIds = new Set(combat.combatants.filter((c) => c.side === 'enemy').map((c) => c.id))
        let guard = 0
        while (combat.status === 'ongoing' && guard++ < 200) {
          const cur = currentActor(combat)
          if (!cur || cur.side !== 'party') break
          act(st, { type: 'auto_turn' })
        }
        expect(combat.status, `${label} seed=${seed} should finish cleanly without stalling`).not.toBe('ongoing')
        const enemyLogs = combat.timeline.filter((t) => enemyIds.has(t.actor))
        if (enemyLogs.length > 0) fightsWithEnemyActions++
        totalEnemyActions += enemyLogs.length
        totalRounds += combat.round
        totalDisplacements += enemyLogs.filter((t) => (t.moves?.length ?? 0) > 0).length
      }

      // 每一檔位（含 Lv.24 / Lv.30 神話滿配隊伍）怪物都必須 100% 有出手機會，杜絕玩家靠無限 AP 讓怪物完全動不了！
      expect(fightsWithEnemyActions, `${label}: monsters must act in every battle`).toBe(seeds.length)
      expect(totalEnemyActions / seeds.length, `${label}: average enemy actions per fight should be substantial`).toBeGreaterThanOrEqual(4)
      expect(totalRounds / seeds.length, `${label}: combat should span beyond a 0-round stomp`).toBeGreaterThanOrEqual(1.5)
      return {
        avgActions: totalEnemyActions / seeds.length,
        avgRounds: totalRounds / seeds.length,
        avgDisplacements: totalDisplacements / seeds.length,
      }
    }

    const lv5 = runTier('Lv.5 Crypt Pack', 5, [['sonic_phantom', 1], ['giant_skeleton', 1], ['crypt_necromancer', 1]], [101, 102, 103])
    const lv11 = runTier('Lv.11 Assassin & Seraph Pack', 11, [['iron_cross_blade', 1], ['star_shadow', 1], ['mist_seraph', 1]], [201, 202, 203], true)
    const lv24 = runTier('Lv.24 Mythic Pack', 24, [['mythic_rift_stalker', 1], ['mythic_void_weaver', 1], ['mythic_starborn_knight', 1], ['mythic_ash_seraph', 1]], [301, 302, 303], true)
    const lv30 = runTier('Lv.30 Endgame Mythic Pack', 30, [['mythic_astral_sovereign_guard', 1], ['mythic_bloodmoon_archon', 1], ['mythic_abyss_behemoth', 1], ['mythic_chronos_sentinel', 1]], [401, 402, 403], true)

    expect(lv5.avgActions).toBeGreaterThanOrEqual(4)
    expect(lv11.avgActions).toBeGreaterThanOrEqual(5)
    expect(lv24.avgActions).toBeGreaterThanOrEqual(5)
    expect(lv30.avgActions).toBeGreaterThanOrEqual(6)
    expect(lv5.avgDisplacements + lv11.avgDisplacements + lv24.avgDisplacements + lv30.avgDisplacements).toBeGreaterThan(0)
    // 確認 flankRelation 保持匯出可用
    expect(flankRelation({ x: 0, y: 0 }, { x: 1, y: 0 }, 'E')).toBe('back')
  })
})

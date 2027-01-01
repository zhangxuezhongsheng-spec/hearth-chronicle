import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  abilityQuality, apMaxFor, apRegenFor, combatBonuses, createNpc, createPlayer, recalc,
} from '@/engine/character'
import { isNoncombatant } from '@/engine/party'
import {
  abilityApCost, act, applyTraits, combatant, combatItems, currentActor, effectiveLustMax, gridDist,
  isActive, previewAoeCells, purityPotency, startCombat, unusableReason, usableAbilities,
  validCastTiles, validTargets, type BattlePos, type CombatState,
} from '@/engine/combat'
import {
  abilities, abilityDef, classes, combatRules, damageTypes, elixirRules,
  enemies, itemDef, monsterTraits, NONCOMBAT_CLASS, perkRules, perkSourceRules, statuses,
  type AbilityDef, type AttrId, type EnemyDef,
} from '@/engine/data'
import { drinkElixir } from '@/engine/elixirs'
import { gearBonuses, generateLoadout, syncGear } from '@/engine/gear'
import { builtinMonsterIcon } from '@/engine/builtinIcons'
import { Rng } from '@/engine/rng'
import { newGame } from '@/engine/state'
import { grantSubclassMilestoneAbilities, listSubclassesForClass, revokeSubclassAbilities } from '@/engine/subclasses'
import { ALL_WORLD_BOSSES, WORLD_BOSSES } from '@/engine/worldBoss'
import { monsterDraw } from '@/components/icons/monsterArt'
import { hasPixelMonsterSprite, PIXEL_MONSTER_POSES, pixelMonsterFrameUrl } from '@/components/ui/monsterSprites'
import type { Character, EquippedGear, GearSlot } from '@/engine/types'

const PROJECT_ROOT = process.cwd()
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public')

const VALID_AI_STYLES = new Set([
  'aggressive',
  'flanker',
  'backline_hunter',
  'controller',
  'juggernaut',
  'kiter',
  'summoner',
])

const VALID_ENEMY_KINDS = new Set([
  'humanoid', 'beast', 'undead', 'demon', 'construct', 'spirit', 'elemental', 'fey', 'plant', 'giant',
])
const VALID_DAMAGE_TYPE_IDS = new Set(damageTypes.types.map((t) => t.id))
const VALID_AFFINITY_KEYS = new Set([
  ...damageTypes.types.map((t) => t.id),
  ...Object.keys(damageTypes.groups),
  'all',
])
const DICE_RE = /^\d+d\d+([+-]\d+)?$/

function flattenGrid(combat: CombatState) {
  const g = combat.grid!
  g.tiles.fill('ground')
  if (g.elevations) g.elevations.fill(0)
  if (g.rampDirs) g.rampDirs.fill(null)
}

function buildTestHero(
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
  if (classId !== NONCOMBAT_CLASS) {
    c.gear = generateLoadout(classId, level, rng, 'human')
  }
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

function assertCombatStateFinite(combat: CombatState, context: string) {
  const g = combat.grid
  for (const u of combat.combatants) {
    const numericFields: [string, number | undefined][] = [
      ['hp', u.hp],
      ['maxHp', u.maxHp],
      ['tempHp', u.tempHp],
      ['ap', u.ap],
      ['apMax', u.apMax],
      ['apRegen', u.apRegen],
      ['evade', u.evade],
      ['armorDr', u.armorDr],
      ['threat', u.threat],
      ['initiative', u.initiative],
      ['lust', u.lust],
      ['lustMax', u.lustMax],
      ['moveMax', u.moveMax],
      ['moveLeft', u.moveLeft],
      ['pos.x', u.pos?.x],
      ['pos.y', u.pos?.y],
    ]
    for (const [field, val] of numericFields) {
      if (val !== undefined) {
        expect(Number.isFinite(val), `${context}: ${u.id} (${u.defId ?? u.classId}) ${field}=${val}`).toBe(true)
      }
    }
    expect(u.ap, `${context}: ${u.id} negative AP=${u.ap}`).toBeGreaterThanOrEqual(0)
    expect(u.tempHp, `${context}: ${u.id} negative tempHp=${u.tempHp}`).toBeGreaterThanOrEqual(0)
    if (g && u.pos && isActive(u)) {
      expect(u.pos.x, `${context}: ${u.id} out of bounds x`).toBeGreaterThanOrEqual(0)
      expect(u.pos.x, `${context}: ${u.id} out of bounds x`).toBeLessThan(g.width)
      expect(u.pos.y, `${context}: ${u.id} out of bounds y`).toBeGreaterThanOrEqual(0)
      expect(u.pos.y, `${context}: ${u.id} out of bounds y`).toBeLessThan(g.height)
      const tile = g.tiles[u.pos.y * g.width + u.pos.x]
      expect(tile, `${context}: ${u.id} ended on impassable wall (${u.pos.x},${u.pos.y})`).not.toBe('wall')
    }
  }
  for (const entry of combat.timeline) {
    for (const ef of entry.effects ?? []) {
      const vals = [ef.amount, ef.roll, ef.total, ef.dc]
      for (const v of vals) {
        if (v !== undefined) {
          expect(Number.isFinite(v), `${context}: NaN/Inf in timeline '${entry.action}' effect=${JSON.stringify(ef)}`).toBe(true)
        }
      }
    }
  }
}

describe('QA Swarm Cluster 3 — 717 Base Monsters (+37 WBs), All Abilities (789), All Statuses (127), 13 Classes & AP Economy Fuzz', () => {
  it('1. Audits all 717 base monsters (+37 World Bosses): stats, AI styles, abilities, traits, loot, sprites/icons & damage type bindings', () => {
    const allEnemies = Object.values(enemies)
    const baseMonsters = allEnemies.filter((e) => !e.id.startsWith('wb_'))
    const worldBossEnemies = allEnemies.filter((e) => e.id.startsWith('wb_'))

    expect(baseMonsters.length).toBe(717)
    expect(worldBossEnemies.length).toBe(37)
    expect(allEnemies.length).toBe(754)

    const invalidEnemyAffinityKeys: { enemyId: string; map: 'resist' | 'offense'; key: string; val: number }[] = []
    let pixelSpriteMonsters = 0

    for (const e of allEnemies) {
      // 基礎數值與屬性合法性
      expect(Number.isInteger(e.level) && e.level >= 1, `${e.id} invalid level ${e.level}`).toBe(true)
      expect(Number.isFinite(e.hp) && e.hp >= 1, `${e.id} invalid hp ${e.hp}`).toBe(true)
      expect(Number.isInteger(e.ap) && e.ap >= 2 && e.ap <= 10, `${e.id} invalid ap ${e.ap}`).toBe(true)
      expect(Number.isFinite(e.evade) && e.evade >= -5, `${e.id} invalid evade ${e.evade}`).toBe(true)
      expect(Number.isFinite(e.dr) && e.dr >= 0, `${e.id} invalid dr ${e.dr}`).toBe(true)
      expect(VALID_ENEMY_KINDS.has(e.kind), `${e.id} invalid kind ${e.kind}`).toBe(true)
      expect(VALID_AI_STYLES.has(e.ai_style ?? ''), `${e.id} invalid ai_style ${e.ai_style}`).toBe(true)

      for (const attr of ['str', 'dex', 'int', 'fai', 'cha'] as AttrId[]) {
        expect(Number.isFinite(e.attrs[attr]) && e.attrs[attr] >= 1, `${e.id} invalid attr ${attr}`).toBe(true)
      }

      // 武器與傷害類型檢核
      expect(DICE_RE.test(e.weapon.dice), `${e.id} invalid weapon dice ${e.weapon.dice}`).toBe(true)
      expect(VALID_DAMAGE_TYPE_IDS.has(e.weapon.type), `${e.id} invalid weapon damage type ${e.weapon.type}`).toBe(true)
      expect(Number.isFinite(e.weapon.hit ?? 0), `${e.id} invalid weapon hit`).toBe(true)
      expect((e.weapon.range ?? 1) >= 1, `${e.id} invalid weapon range`).toBe(true)

      // 技能與血量門檻引用檢核
      const abs = e.abilities ?? []
      expect(abs.length, `${e.id} should have at least 1 ability`).toBeGreaterThanOrEqual(1)
      for (const abId of abs) {
        const ab = abilities[abId]
        expect(ab, `${e.id} references unknown ability ${abId}`).toBeDefined()
        expect(ab!.classes, `${e.id} -> ${abId} missing 'monster' class`).toContain('monster')
        expect(abilityQuality(ab!), `${e.id} -> ${abId} leaks into player mythic quality`).not.toBe('mythic')
        expect(ab!.type, `${e.id} -> ${abId} monster skill cannot require player spell slots`).not.toBe('spell')
        expect(ab!.ap, `${e.id} (ap=${e.ap}) cannot afford its own skill ${abId} (ap=${ab!.ap})`).toBeLessThanOrEqual(e.ap)
      }

      for (const [abId, gatePct] of Object.entries(e.ability_hp_below ?? {})) {
        expect(abs, `${e.id} ability_hp_below key ${abId} not in abilities`).toContain(abId)
        // 注意：ability_hp_below 在引擎 combat.ts:1592 以百分比 1~100 或小數比較，檢驗為正有限數
        expect(Number.isFinite(gatePct) && gatePct > 0 && gatePct <= 100, `${e.id} invalid hp gate ${gatePct}`).toBe(true)
      }

      // 怪物特質引用檢核
      for (const tr of e.traits ?? []) {
        expect(monsterTraits.traits[tr], `${e.id} references unknown trait ${tr}`).toBeDefined()
      }

      // 掉落物引用檢核（含動態神話掉落）
      for (const drop of e.loot ?? []) {
        expect(Number.isFinite(drop.chance) && drop.chance > 0 && drop.chance <= 1, `${e.id} bad loot chance`).toBe(true)
        expect(itemDef(drop.item), `${e.id} drops nonexistent item '${drop.item}'`).toBeDefined()
      }

      // 抗性與攻擊屬性親和鍵檢核
      for (const [k, v] of Object.entries(e.resist ?? {})) {
        expect(Number.isFinite(v), `${e.id} resist.${k} non-finite`).toBe(true)
        if (!VALID_AFFINITY_KEYS.has(k)) {
          invalidEnemyAffinityKeys.push({ enemyId: e.id, map: 'resist', key: k, val: v! })
        }
      }
      for (const [k, v] of Object.entries(e.offense ?? {})) {
        expect(Number.isFinite(v), `${e.id} offense.${k} non-finite`).toBe(true)
        if (!VALID_AFFINITY_KEYS.has(k)) {
          invalidEnemyAffinityKeys.push({ enemyId: e.id, map: 'offense', key: k, val: v! })
        }
      }

      // 圖示／SVG 剪影／像素立繪磁碟檔案完整性檢核
      const draw = monsterDraw(e)
      expect('img' in draw ? draw.img.length : draw.path.length, `${e.id} empty monsterDraw SVG`).toBeGreaterThan(0)
      const iconUrl = builtinMonsterIcon(e.id)
      expect(iconUrl, `${e.id} missing builtinMonsterIcon mapping`).toBeTruthy()
      const iconDiskPath = path.join(PUBLIC_DIR, iconUrl!.replace(/^\//, ''))
      expect(fs.existsSync(iconDiskPath), `${e.id} missing icon file on disk: ${iconDiskPath}`).toBe(true)

      if (hasPixelMonsterSprite(e.id)) {
        pixelSpriteMonsters++
        for (const pose of PIXEL_MONSTER_POSES) {
          const frameUrl = pixelMonsterFrameUrl(e.id, pose)
          expect(frameUrl, `${e.id} missing pixel url for pose ${pose}`).toBeTruthy()
          const framePath = path.join(PUBLIC_DIR, frameUrl!.replace(/^\//, ''))
          expect(fs.existsSync(framePath), `${e.id} missing sprite pose on disk: ${framePath}`).toBe(true)
        }
      }
    }

    expect(pixelSpriteMonsters).toBe(372)

    // 717 隻基礎怪物 0 錯誤親和鍵；7 隻世界 Boss 存在無效 resist.shadow / resist.water 鍵（診斷確認 Bug #4）
    expect(invalidEnemyAffinityKeys.filter((x) => !x.enemyId.startsWith('wb_'))).toEqual([])
    expect(invalidEnemyAffinityKeys.map((x) => `${x.enemyId}:${x.map}.${x.key}`)).toEqual([
      'wb_soriel_star_paladin:resist.shadow',
      'wb_albena_crimson_lord:resist.shadow',
      'wb_bloodplume_archdemon:resist.shadow',
      'wb_shadow_vale_shade:resist.shadow',
      'wb_silent_tomb_reaper:resist.shadow',
      'wb_sandcastle_pharaoh:resist.water',
      'wb_longan_stone_dragon:resist.shadow',
    ])

    // 同步稽核 worldBoss.ts 傳奇專屬裝備與 perk_sources.json 勢力特質的無效傷害屬性鍵
    const invalidBossGearKeys: string[] = []
    for (const wb of ALL_WORLD_BOSSES) {
      for (const fg of wb.fixedGear ?? []) {
        for (const k of Object.keys(fg.spec.enchants?.resist ?? {})) {
          if (!VALID_AFFINITY_KEYS.has(k)) invalidBossGearKeys.push(`${wb.id}:${fg.name}:resist.${k}`)
        }
        for (const k of Object.keys(fg.spec.enchants?.offense ?? {})) {
          if (!VALID_AFFINITY_KEYS.has(k)) invalidBossGearKeys.push(`${wb.id}:${fg.name}:offense.${k}`)
        }
      }
    }
    expect(WORLD_BOSSES.length).toBe(32)
    expect(invalidBossGearKeys).toEqual([
      'wb_soriel_star_paladin:聖堂裂星胸鎧:resist.shadow',
      'wb_albena_crimson_lord:夜爵絲絨禮袍:resist.shadow',
      'wb_bloodplume_archdemon:熾翼大公裂界刃:offense.shadow',
      'wb_bloodplume_archdemon:深紅王座魔龍鎧:resist.shadow',
      'wb_shadow_vale_shade:無面裂影短劍:offense.shadow',
      'wb_shadow_vale_shade:噬魂暗影披風:resist.shadow',
    ])

    const holyRingEffects = perkSourceRules.faction_perks.holy_ring?.honored?.custom?.effects ?? []
    const invalidPerkResistKeys: string[] = []
    for (const ef of holyRingEffects) {
      if ('resist' in ef && ef.resist) {
        for (const k of Object.keys(ef.resist)) {
          if (!VALID_AFFINITY_KEYS.has(k)) invalidPerkResistKeys.push(`faction_holy_ring_honored:resist.${k}`)
        }
      }
    }
    expect(invalidPerkResistKeys).toEqual([])
  })

  it('2. Spawns and executes real AI combat turns for ALL 717 base monsters (+37 World Bosses) against a mixed frontline/backline party', () => {
    const baseMonsters = Object.values(enemies)
      .filter((e) => !e.id.startsWith('wb_'))
      .sort((a, b) => a.level - b.level)
    const worldBossEnemies = Object.values(enemies)
      .filter((e) => e.id.startsWith('wb_'))
      .sort((a, b) => a.level - b.level)

    const executedBaseIds = new Set<string>()
    const executedWbIds = new Set<string>()
    let totalMonsterActions = 0

    const runSkirmishBatch = (batch: EnemyDef[], batchIdx: number, isWb: boolean) => {
      const avgLv = Math.max(1, Math.min(20, Math.round(batch.reduce((s, e) => s + e.level, 0) / batch.length)))
      const seed = 10000 + batchIdx * 17
      const st = newGame({ name: '前排鐵衛', race: 'human', classId: 'fighter', seed })
      const tank1 = buildTestHero('pc', '前排鐵衛', 'fighter', avgLv, 'fighter_battle_master', seed + 1)
      const tank2 = buildTestHero('m_pal', '副坦聖騎', 'paladin', avgLv, undefined, seed + 2)
      const backWiz = buildTestHero('m_wiz', '後排法師', 'wizard', avgLv, undefined, seed + 3)
      const backClr = buildTestHero('m_clr', '後排牧師', 'cleric', avgLv, undefined, seed + 4)
      st.party = [tank1, tank2, backWiz, backClr]

      const group: [string, number][] = batch.map((e) => [e.id, 1])
      // 以我方先手開局，先套用測試用的高生存池與仇恨配置並清除敵方受驚狀態，
      // 確保所有低血怪物不會在首輪就被反擊／借機秒殺而漏掉回合，能完整執行 3 輪真實 AI 決策
      const combat = startCombat(st, group, {
        skipDeploy: true,
        surprise: 'party',
        boss: isWb || batch.some((e) => e.level >= 15),
      })

      // 設定標準前後排站位與高生存池，確保怪物 AI 完整打完多輪所有技能與走位分支而不因秒殺提前結束
      const pTank1 = combatant(combat, 'pc')
      const pTank2 = combatant(combat, 'm_pal')
      const pWiz = combatant(combat, 'm_wiz')
      const pClr = combatant(combat, 'm_clr')
      pTank1.threat = 400; pTank1.armorDr = Math.max(6, pTank1.armorDr); pTank1.maxHp = Math.max(5000, pTank1.maxHp * 20); pTank1.hp = pTank1.maxHp
      pTank2.threat = 280; pTank2.armorDr = Math.max(5, pTank2.armorDr); pTank2.maxHp = Math.max(4500, pTank2.maxHp * 20); pTank2.hp = pTank2.maxHp
      pWiz.threat = 0; pWiz.armorDr = 0; pWiz.maxHp = Math.max(3500, pWiz.maxHp * 20); pWiz.hp = pWiz.maxHp
      pClr.threat = 0; pClr.armorDr = 1; pClr.maxHp = Math.max(3500, pClr.maxHp * 20); pClr.hp = Math.floor(pClr.maxHp * 0.8)

      for (const foe of combat.combatants.filter((c) => c.side === 'enemy')) {
        foe.maxHp = Math.max(foe.maxHp * 5, 500)
        foe.hp = foe.maxHp
        foe.statuses = foe.statuses.filter((s) => s.id !== 'surprised')
        // 測試半血門檻技能也能解鎖評估：第 2 輪時會把血量壓至 35%
      }

      assertCombatStateFinite(combat, `batch#${batchIdx}-init`)

      // 推進 3 個完整回合，並在第 2 回合壓低怪物血量至 35% 以觸發 ability_hp_below 與狂暴/治療邏輯
      let steps = 0
      while (combat.status === 'ongoing' && combat.round <= 3 && steps++ < 40) {
        const cur = currentActor(combat)
        if (!cur || cur.side !== 'party') break
        if (combat.round === 2) {
          for (const foe of combat.combatants.filter((c) => c.side === 'enemy' && isActive(c))) {
            foe.hp = Math.max(1, Math.floor(foe.maxHp * 0.35))
          }
        }
        // 我方結束回合，把舞台交給全部怪物執行第 1、2、3 輪 AI 決策
        act(st, { type: 'end_turn' })
        assertCombatStateFinite(combat, `batch#${batchIdx}-round${combat.round}-step${steps}`)
      }

      const enemyById = new Map(combat.combatants.filter((c) => c.side === 'enemy').map((c) => [c.id, c]))
      for (const t of combat.timeline) {
        const foe = enemyById.get(t.actor)
        if (foe?.defId) {
          totalMonsterActions++
          if (foe.defId.startsWith('wb_')) executedWbIds.add(foe.defId)
          else executedBaseIds.add(foe.defId)
        }
      }
    }

    for (let i = 0; i < baseMonsters.length; i += 4) {
      runSkirmishBatch(baseMonsters.slice(i, i + 4), i / 4, false)
    }
    for (let i = 0; i < worldBossEnemies.length; i += 2) {
      runSkirmishBatch(worldBossEnemies.slice(i, i + 2), 300 + i, true)
    }

    expect(executedBaseIds.size).toBe(717)
    expect(executedWbIds.size).toBe(37)
    expect(totalMonsterActions).toBeGreaterThanOrEqual(754 * 2)
  }, 60_000)

  it('3. Fuzzes all 97 backline_hunter ignore-threat assassins (backline dive, completely walled/boxed blocked paths, taunt override & long-range gap-closer bug diagnosis)', () => {
    const hunters = Object.values(enemies).filter((e) => !e.id.startsWith('wb_') && e.ai_style === 'backline_hunter')
    expect(hunters.length).toBe(97)

    let bypassedTankCount = 0

    for (let idx = 0; idx < hunters.length; idx++) {
      const hDef = hunters[idx]!
      expect(hDef.ignore_threat).toBe(true)

      // ---- 3A: 中近距離突襲：前排 500 仇恨重坦 vs 後排 0 仇恨脆皮法牧 ----
      {
        const seed = 20000 + idx
        const st = newGame({ name: '鐵壁重坦', race: 'human', classId: 'fighter', seed })
        const lv = Math.max(1, Math.min(20, hDef.level))
        st.party = [
          buildTestHero('pc', '鐵壁重坦', 'fighter', lv, 'fighter_battle_master', seed + 1),
          buildTestHero('m_pal', '副坦聖騎', 'paladin', lv, undefined, seed + 2),
          buildTestHero('m_wiz', '脆皮法師', 'wizard', lv, undefined, seed + 3),
          buildTestHero('m_clr', '脆皮牧師', 'cleric', lv, undefined, seed + 4),
        ]
        const combat = startCombat(st, [[hDef.id, 1]], { skipDeploy: true })
        flattenGrid(combat)
        const tank = combatant(combat, 'pc')
        const pal = combatant(combat, 'm_pal')
        const wiz = combatant(combat, 'm_wiz')
        const clr = combatant(combat, 'm_clr')
        const hunter = combat.combatants.find((u) => u.defId === hDef.id)!

        tank.pos = { x: 4, y: 3 }; tank.facing = 'E'; tank.armorDr = 10; tank.threat = 500; tank.hp = tank.maxHp = 2000; tank.statuses = []; tank.baseInitiative = tank.initiative = 50
        pal.pos = { x: 4, y: 2 }; pal.facing = 'E'; pal.armorDr = 8; pal.threat = 350; pal.hp = pal.maxHp = 2000; pal.statuses = []; pal.baseInitiative = pal.initiative = 30
        wiz.pos = { x: 1, y: 4 }; wiz.facing = 'E'; wiz.armorDr = 0; wiz.threat = 0; wiz.hp = wiz.maxHp = 1500; wiz.statuses = []; wiz.baseInitiative = wiz.initiative = 20
        clr.pos = { x: 1, y: 2 }; clr.facing = 'E'; clr.armorDr = 0; clr.threat = 0; clr.hp = clr.maxHp = 1500; clr.statuses = []; clr.baseInitiative = clr.initiative = 10

        hunter.pos = { x: 6, y: 3 }; hunter.facing = 'W'; hunter.hp = hunter.maxHp = 2000; hunter.statuses = []; hunter.baseInitiative = hunter.initiative = 40
        hunter.ap = hunter.apMax; hunter.moveLeft = hunter.moveMax ?? 4; hunter.usedTurn = {}; hunter.usedCombat = {}
        // 解鎖血量門檻使所有突進技可被測試
        hunter.hpGates = undefined

        combat.actedThisRound = []
        combat.order = [tank.id, hunter.id, pal.id, wiz.id, clr.id]
        combat.turn = 0

        const logStart = combat.timeline.length
        act(st, { type: 'end_turn' })
        assertCombatStateFinite(combat, `hunter-dive:${hDef.id}`)

        const logs = combat.timeline.slice(logStart).filter((t) => t.actor === hunter.id)
        expect(logs.length, `${hDef.id} took 0 actions`).toBeGreaterThan(0)
        const hitBackline = logs.some((t) =>
          t.target === wiz.id
          || t.target === clr.id
          || (t.effects ?? []).some((ef) => ef.target === wiz.id || ef.target === clr.id),
        )
        const movedCloserToBackline = Math.min(gridDist(hunter.pos!, wiz.pos!), gridDist(hunter.pos!, clr.pos!)) < 5
        if (hitBackline || movedCloserToBackline) bypassedTankCount++
      }

      // ---- 3B-1: 後排被雙層不可通行高牆完全封死（無任何相鄰落點、尋路完全為 null） ----
      {
        const seed = 30000 + idx
        const st = newGame({ name: '鐵壁重坦', race: 'human', classId: 'fighter', seed })
        const lv = Math.max(1, Math.min(20, hDef.level))
        st.party = [
          buildTestHero('pc', '鐵壁重坦', 'fighter', lv, undefined, seed + 1),
          buildTestHero('m_wiz', '脆皮法師', 'wizard', lv, undefined, seed + 2),
          buildTestHero('m_clr', '脆皮牧師', 'cleric', lv, undefined, seed + 3),
        ]
        const combat = startCombat(st, [[hDef.id, 1]], { skipDeploy: true })
        flattenGrid(combat)
        const g = combat.grid!
        const tank = combatant(combat, 'pc')
        const wiz = combatant(combat, 'm_wiz')
        const clr = combatant(combat, 'm_clr')
        const hunter = combat.combatants.find((u) => u.defId === hDef.id)!

        wiz.pos = { x: 0, y: 1 }; wiz.threat = 0; wiz.armorDr = 0; wiz.hp = wiz.maxHp = 1500; wiz.statuses = []; wiz.baseInitiative = wiz.initiative = 20
        clr.pos = { x: 0, y: 5 }; clr.threat = 0; clr.armorDr = 0; clr.hp = clr.maxHp = 1500; clr.statuses = []; clr.baseInitiative = clr.initiative = 10
        tank.pos = { x: 5, y: 3 }; tank.threat = 500; tank.armorDr = 10; tank.hp = tank.maxHp = 2000; tank.statuses = []; tank.baseInitiative = tank.initiative = 50
        hunter.pos = { x: 7, y: 3 }; hunter.hp = hunter.maxHp = 2000; hunter.statuses = []; hunter.baseInitiative = hunter.initiative = 40
        hunter.ap = hunter.apMax; hunter.moveLeft = hunter.moveMax ?? 4; hunter.usedTurn = {}; hunter.usedCombat = {}

        // 將 x = 1..3 整片設為高牆（除了 wiz/clr 所在的 x=0,y=1 與 x=0,y=5），徹底封死通往後排的路徑與瞬移相鄰落點！
        for (let y = 0; y < g.height; y++) {
          for (let x = 0; x <= 3; x++) {
            if ((x === 0 && y === 1) || (x === 0 && y === 5)) continue
            g.tiles[y * g.width + x] = 'wall'
          }
        }

        combat.actedThisRound = []
        combat.order = [tank.id, hunter.id, wiz.id, clr.id]
        combat.turn = 0

        expect(() => act(st, { type: 'end_turn' }), `${hDef.id} crashed when backline completely walled off`).not.toThrow()
        assertCombatStateFinite(combat, `hunter-walled-backline:${hDef.id}`)
      }

      // ---- 3B-2: 刺客自身被全封閉厚牆死牢困住（無法步行、且超出瞬移/跳躍半徑） ----
      {
        const seed = 40000 + idx
        const st = newGame({ name: '鐵壁重坦', race: 'human', classId: 'fighter', seed })
        st.party = [
          buildTestHero('pc', '鐵壁重坦', 'fighter', 10, undefined, seed + 1),
          buildTestHero('m_clr', '脆皮牧師', 'cleric', 10, undefined, seed + 2),
        ]
        const combat = startCombat(st, [[hDef.id, 1]], { skipDeploy: true })
        flattenGrid(combat)
        const g = combat.grid!
        const tank = combatant(combat, 'pc')
        const clr = combatant(combat, 'm_clr')
        const hunter = combat.combatants.find((u) => u.defId === hDef.id)!

        clr.pos = { x: 0, y: 3 }; clr.threat = 0; clr.armorDr = 0; clr.hp = clr.maxHp = 1500; clr.statuses = []; clr.baseInitiative = clr.initiative = 10
        tank.pos = { x: 2, y: 3 }; tank.threat = 500; tank.armorDr = 10; tank.hp = tank.maxHp = 2000; tank.statuses = []; tank.baseInitiative = tank.initiative = 50
        hunter.pos = { x: 11, y: 3 }; hunter.hp = hunter.maxHp = 2000; hunter.statuses = []; hunter.baseInitiative = hunter.initiative = 40
        hunter.ap = hunter.apMax; hunter.moveLeft = hunter.moveMax ?? 4; hunter.usedTurn = {}; hunter.usedCombat = {}

        // x >= 4 除 (11,3) 外全部填滿高牆，使瞬移/跳躍 (最大 dist=6) 與步行皆完全無落點！
        for (let y = 0; y < g.height; y++) {
          for (let x = 4; x < g.width; x++) {
            if (x === 11 && y === 3) continue
            g.tiles[y * g.width + x] = 'wall'
          }
        }

        combat.actedThisRound = []
        combat.order = [tank.id, hunter.id, clr.id]
        combat.turn = 0

        expect(() => act(st, { type: 'end_turn' }), `${hDef.id} crashed when completely boxed in thick wall cage`).not.toThrow()
        assertCombatStateFinite(combat, `hunter-boxed-in:${hDef.id}`)
        expect(hunter.pos).toEqual({ x: 11, y: 3 })
      }
    }

    // 全部 97 隻切後排刺客在中近距離皆成功無視前排高仇恨突襲／逼近後排！
    expect(bypassedTankCount).toBe(97)

    // ---- 3C: 驗證 Bug #5 已修復（hasReadyGapCloser 檢查是否能打到選定後排目標，先免費移動再施放突進技） ----
    {
      // 案例 1：遠距離 (x=10) 生成時，前排坦克在 x=5，後排脆皮牧師在 x=1。
      // 修復後 hasReadyGapCloser 確認目前瞬移打不到後排牧師，因此先用免費移動 (moveLeft=4) 逼近，再一記「暗影絕殺」直切後排牧師而非浪費在坦克身上！
      const st = newGame({ name: '鐵壁坦克', race: 'human', classId: 'fighter', seed: 9101 })
      st.party = [
        buildTestHero('pc', '鐵壁坦克', 'fighter', 12, 'fighter_battle_master', 9102),
        buildTestHero('m_clr', '脆皮牧師', 'cleric', 12, undefined, 9103),
      ]
      const combat = startCombat(st, [['iron_cross_blade', 1]], { skipDeploy: true })
      flattenGrid(combat)
      const tank = combatant(combat, 'pc')
      const clr = combatant(combat, 'm_clr')
      const hunter = combat.combatants.find((u) => u.defId === 'iron_cross_blade')!

      tank.pos = { x: 5, y: 3 }; tank.facing = 'E'; tank.armorDr = 12; tank.threat = 500; tank.hp = tank.maxHp = 2000; tank.statuses = []; tank.baseInitiative = tank.initiative = 50
      clr.pos = { x: 1, y: 3 }; clr.facing = 'E'; clr.armorDr = 0; clr.threat = 0; clr.hp = clr.maxHp = 1000; clr.statuses = []; clr.baseInitiative = clr.initiative = 10
      hunter.pos = { x: 10, y: 3 }; hunter.facing = 'W'; hunter.hp = hunter.maxHp = 1500; hunter.statuses = []; hunter.baseInitiative = hunter.initiative = 40
      hunter.ap = 5; hunter.apMax = 5; hunter.moveMax = 4; hunter.moveLeft = 4
      hunter.abilities = ['m_sk_night_assassinate'] // 暗影絕殺: dist=5, range=2 (先免費走到 x=6 即可直接瞬移斬殺 x=1 牧師！)

      combat.actedThisRound = []
      combat.order = [tank.id, hunter.id, clr.id]
      combat.turn = 0

      const before = combat.timeline.length
      act(st, { type: 'end_turn' })
      const hLogs = combat.timeline.slice(before).filter((t) => t.actor === hunter.id)
      // 驗證修復：先用免費移動逼近，再用「暗影絕殺」精準切入後排牧師（不把突進技浪費在 500 仇恨坦克身上）
      expect(hLogs[0]?.action).toContain('移動至')
      expect(hLogs.some((t) => t.action.includes('暗影絕殺') && t.target === clr.id)).toBe(true)
      expect(hLogs.some((t) => t.action.includes('暗影絕殺') && t.target === tank.id)).toBe(false)
    }

    {
      // 案例 2：all_enemies AOE 跳躍技能（m_sk_sky_dive_rake「高空俯衝掠襲」, ap=3, dist=5, radius=1）在遠距離 (x=10 vs 敵人 x=2) 時，
      // 修復後 hasReadyGapCloser 確認目前跳躍無法炸到目標，先用免費移動拉近距離（不浪費 1 AP 疾跑），再直接施放 3 AP 高空俯衝掠襲命中目標！
      const st = newGame({ name: '測試前排', race: 'human', classId: 'fighter', seed: 9201 })
      const combat = startCombat(st, [['frostwing', 1]], { skipDeploy: true })
      flattenGrid(combat)
      const pc = combatant(combat, 'pc')
      const griffin = combat.combatants.find((u) => u.side === 'enemy')!

      pc.pos = { x: 2, y: 3 }; pc.hp = pc.maxHp = 1000; pc.statuses = []; pc.baseInitiative = pc.initiative = 50
      griffin.pos = { x: 10, y: 3 }; griffin.hp = griffin.maxHp = 1000; griffin.statuses = []; griffin.baseInitiative = griffin.initiative = 40
      griffin.attrs.dex = 12; griffin.moveBonus = 0 // 確保 startTurn 刷新移動力恰好為 4 格，避免直接步行 7 格貼臉
      griffin.ap = 3; griffin.apMax = 3; griffin.moveMax = 4; griffin.moveLeft = 4
      griffin.abilities = ['m_sk_sky_dive_rake'] // 3 AP, target: 'all_enemies', move: { kind: 'leap', dist: 5 }, aoe radius 1

      combat.actedThisRound = []
      combat.order = [pc.id, griffin.id]
      combat.turn = 0

      const before = combat.timeline.length
      act(st, { type: 'end_turn' })
      const gLogs = combat.timeline.slice(before).filter((t) => t.actor === griffin.id)
      // 驗證修復：先用免費移動逼近，未浪費 1 AP 疾跑，並成功施放 3 AP 的「高空俯衝掠襲」！
      expect(gLogs[0]?.action).toContain('移動至')
      expect(gLogs.some((t) => t.action.includes('疾跑'))).toBe(false)
      expect(gLogs.some((t) => t.action.includes('高空俯衝掠襲'))).toBe(true)
    }
  }, 45_000)

  it('4. Programmatically casts EVERY ability in abilities.json (all 789 including 72 subclass sc_*), upcasts spells, uses combat items, ticks ALL 127 statuses, and verifies ability engine fixes', () => {
    const allAbilities = Object.values(abilities)
    expect(allAbilities.length).toBe(Object.keys(abilities).length)
    expect(allAbilities.length).toBeGreaterThanOrEqual(789)

    // 建立可複用的沙盒樣板，避免在全量技能迴圈中重複重建整張大世界地圖
    const baseAbilityState = newGame({ name: '全技能測試員', race: 'human', classId: 'fighter', seed: 50000, options: { lustMult: 1, classWeapons: false } })
    baseAbilityState.party = [
      buildTestHero('pc', '全技能測試員', 'wizard', 20, 'wizard_evocation', 50001),
      buildTestHero('m_ally', '受傷隊友', 'cleric', 18, undefined, 50002),
      buildTestHero('m_down', '倒地隊友', 'rogue', 15, undefined, 50003),
    ]
    const createAbilityHarness = (a: AbilityDef, seed: number) => {
      const st = structuredClone(baseAbilityState)
      st.rngState = seed

      // 敵方配置：近戰目標 (Lv.12)、直線衝鋒／遠程目標 (Lv.1 弱小且帶奴隸印記，覆蓋 if_weaker / if_slave / vs_slave)
      const combat = startCombat(st, [['skeleton_knight', 1], ['goblin', 1]], { skipDeploy: true, surprise: 'party' })
      flattenGrid(combat)
      combat.lustMult = 1

      const actor = combatant(combat, 'pc')
      const ally = combatant(combat, 'm_ally')
      const downed = combatant(combat, 'm_down')
      const foes = combat.combatants.filter((c) => c.side === 'enemy')
      const foeNear = foes[0]!
      const foeLine = foes[1]!

      // 幾何座標：
      // actor=(3,3), ally=(2,3)[距離1], downed=(3,2)[距離1], foeNear=(4,2)[距離1], foeLine=(5,3)[直線距離2，中間(4,3)空地供衝鋒/瞬移/跳躍！]
      actor.pos = { x: 3, y: 3 }; actor.facing = 'E'
      ally.pos = { x: 2, y: 3 }; ally.facing = 'E'
      downed.pos = { x: 3, y: 2 }; downed.facing = 'E'
      foeNear.pos = { x: 4, y: 2 }; foeNear.facing = 'W'
      foeLine.pos = { x: 5, y: 3 }; foeLine.facing = 'W'

      // 施法者資源拉滿（並保留可回復法術環缺口以支援 recover_slot）
      actor.abilities = [a.id]
      actor.apMax = 20; actor.ap = 20
      actor.slotsMax = [9, 9, 9, 9, 9, 9, 9, 9, 9]
      actor.slots = a.recover_slot ? [2, 2, 2, 2, 2, 2, 2, 2, 2] : [9, 9, 9, 9, 9, 9, 9, 9, 9]
      actor.maxHp = 1000; actor.hp = 600 // 缺血以觸發自療
      actor.lustMax = 100
      if (a.purity) {
        actor.lust = 0
      } else if (a.burst) {
        actor.lust = 95
      } else {
        const reqRatio = a.requires_lust ?? 0
        actor.lust = Math.max(50, (a.lust_cost ?? 0) + 10, Math.ceil(reqRatio * 100) + 5)
      }
      actor.statuses = [{ id: 'poisoned', turns: 2 }] // 帶負面狀態以覆蓋自淨化
      actor.weaponBlock = undefined
      actor.hpGates = undefined
      actor.weapon = { name: '萬能神兵', dice: '2d6', type: 'slashing', attr: 'str', hit: 5, range: Math.max(1, a.range ?? 1) }
      actor.offhand = { name: '副手短刃', dice: '1d6', type: 'piercing', attr: 'dex', hit: 5, range: 1 }

      // 隊友：受傷 + 帶異常 + 帶慾望 + 缺 AP
      ally.maxHp = 800; ally.hp = 300; ally.apMax = 8; ally.ap = 2
      ally.lustMax = 100; ally.lust = 60
      ally.statuses = [{ id: 'poisoned', turns: 2 }, { id: 'bleeding', turns: 2 }]

      // 倒地隊友：若技能為 revive 或 ally_or_downed 則設為倒地狀態
      downed.maxHp = 600; downed.lustMax = 100; downed.lust = 30
      if (a.revive || a.target === 'ally_or_downed') {
        downed.hp = 0
        downed.vitalState = 'downed'
      } else {
        downed.hp = 400
      }

      // 敵人：高血量避免第一段多段打死後提前跳出、foeLine 設為 Lv.1 + slave=true 覆蓋 if_weaker / if_slave / vs_slave
      foeNear.maxHp = 5000; foeNear.hp = 4000; foeNear.lustMax = 100; foeNear.lust = 80; foeNear.statuses = [{ id: 'blessed', turns: 2 }]
      foeLine.maxHp = 5000; foeLine.hp = 4000; foeLine.level = 1; foeLine.slave = true; foeLine.lustMax = 100; foeLine.lust = 85

      // 若是純召喚技能，清空額外敵人確保召喚欄位充裕
      combat.actedThisRound = []
      combat.order = [actor.id, ally.id, foeNear.id, foeLine.id]
      combat.turn = 0

      return { st, combat, actor, ally, downed, foeNear, foeLine }
    }

    let executedAbilities = 0
    let upcastSpellsTested = 0

    for (let i = 0; i < allAbilities.length; i++) {
      const a = allAbilities[i]!
      const { st, combat, actor, foeNear, foeLine } = createAbilityHarness(a, 50000 + i)

      const reason = unusableReason(combat, actor, a.id)
      expect(reason, `Ability ${a.id} (${a.name}) unexpectedly unusable in harness: ${reason}`).toBeNull()

      let targetId: string | undefined
      let tile: BattlePos | undefined

      if (a.move?.kind === 'teleport' || a.move?.kind === 'leap') {
        const tiles = validCastTiles(combat, actor, a)
        expect(tiles.length, `${a.id} has no validCastTiles`).toBeGreaterThan(0)
        if (a.target === 'enemy') {
          const vTargets = foesOfInBlink(combat, actor, a, tiles)
          targetId = vTargets.targetId
          tile = vTargets.tile
        } else if (a.aoe) {
          // 挑能炸到敵人的落點
          tile = tiles.find((p) => previewAoeCells(combat, actor, a, p).targets.some((t) => t.side === 'enemy')) ?? tiles[0]
        } else {
          tile = tiles[0]
        }
      } else {
        if (a.target === 'enemy' || a.target === 'ally' || a.target === 'ally_or_downed') {
          const vts = validTargets(combat, actor.id, a)
          expect(vts.length, `${a.id} has 0 validTargets`).toBeGreaterThan(0)
          // 若有 if_slave / vs_slave / if_weaker 優先打 foeLine
          targetId = (a.vs_slave || a.apply?.some((ap) => ap.if_slave || ap.if_weaker))
            ? (vts.find((t) => t.id === foeLine.id)?.id ?? vts[0]!.id)
            : vts[0]!.id
        } else if (a.target === 'self') {
          targetId = actor.id
        }
        if (a.aoe && a.aoe.shape !== 'self_area') {
          const tiles = validCastTiles(combat, actor, a)
          if (tiles.length > 0) {
            tile = tiles.find((p) => previewAoeCells(combat, actor, a, p).targets.length > 0) ?? foeNear.pos ?? tiles[0]
          }
        }
      }

      const logLenBefore = combat.timeline.length
      act(st, { type: 'ability', ability: a.id, target: targetId, tile })
      expect(combat.timeline.length, `${a.id} produced no timeline log`).toBeGreaterThan(logLenBefore)
      assertCombatStateFinite(combat, `ability:${a.id}`)
      executedAbilities++

      // 同步測試所有可升環法術的高環施放（9 環升環）
      if (a.type === 'spell' && a.upcast && (a.circle ?? 1) < 9) {
        const upHarness = createAbilityHarness(a, 60000 + i)
        act(upHarness.st, {
          type: 'ability',
          ability: a.id,
          target: targetId,
          tile,
          circle: Math.min(9, (a.circle ?? 1) + 2),
        })
        assertCombatStateFinite(upHarness.combat, `upcast:${a.id}`)
        upcastSpellsTested++
      }
    }

    expect(executedAbilities).toBe(allAbilities.length)
    expect(upcastSpellsTested).toBeGreaterThan(20)

    // ---- 4B: 測試所有戰鬥可用道具（藥劑、投擲物、解毒、復活／治療、回 AP 藥劑） ----
    {
      const st = newGame({ name: '道具測試員', race: 'human', classId: 'fighter', seed: 71000, options: { lustMult: 1 } })
      const allUseItems = [
        '治療藥水', '強效治療藥水', '特級治療藥水', '活力藥劑', '解毒劑',
        '聖水', '火焰瓶', '煙霧彈', '催情香', '鎮靜茶',
      ].filter((name) => !!itemDef(name))
      for (const name of allUseItems) st.inventory.push({ name, qty: 3 })

      const items = combatItems(st)
      expect(items.length).toBeGreaterThan(0)
      for (const it of items) {
        const subSt = newGame({ name: '道具員', race: 'human', classId: 'fighter', seed: 71100, options: { lustMult: 1 } })
        subSt.inventory = [{ name: it.name, qty: 2 }]
        const c = startCombat(subSt, [['goblin', 1]], { skipDeploy: true, surprise: 'party' })
        flattenGrid(c)
        c.lustMult = 1
        const pc = combatant(c, 'pc')
        const foe = c.combatants.find((u) => u.side === 'enemy')!
        pc.pos = { x: 3, y: 3 }; foe.pos = { x: 4, y: 3 }
        pc.hp = Math.max(1, Math.floor(pc.maxHp * 0.5))
        pc.lustMax = 100; pc.lust = 50
        pc.statuses = [{ id: 'poisoned', turns: 2 }]
        foe.hp = foe.maxHp = 500; foe.lustMax = 100; foe.lust = 30
        const target = it.def.use?.damage || it.def.use?.lust_damage ? foe.id : pc.id
        expect(() => act(subSt, { type: 'item', item: it.name, target })).not.toThrow()
        assertCombatStateFinite(c, `item:${it.name}`)
      }
    }

    // ---- 4C: 全量遍歷並推進 statuses.json 全部狀態（含 5E 子職業新增狀態，共 127 個）（回合初跳動 + 受擊 + 攻擊 + 到期釋放） ----
    const allStatuses = Object.values(statuses)
    expect(allStatuses.length).toBe(Object.keys(statuses).length)
    expect(allStatuses.length).toBeGreaterThanOrEqual(127)
    const baseStatusState = newGame({ name: '狀態受試者', race: 'human', classId: 'fighter', seed: 75000, options: { lustMult: 1 } })
    for (let i = 0; i < allStatuses.length; i++) {
      const sDef = allStatuses[i]!
      const st = structuredClone(baseStatusState)
      st.rngState = 75000 + i
      const combat = startCombat(st, [['skeleton_knight', 1]], { skipDeploy: true, surprise: 'party' })
      flattenGrid(combat)
      combat.lustMult = 1
      const pc = combatant(combat, 'pc')
      const foe = combat.combatants.find((u) => u.side === 'enemy')!
      pc.pos = { x: 3, y: 3 }; pc.maxHp = 2000; pc.hp = 1200; pc.lustMax = 100; pc.lust = 50
      foe.pos = { x: 4, y: 3 }; foe.maxHp = 2000; foe.hp = 1200; foe.lustMax = 100; foe.lust = 50

      // 同時給敵我掛上該狀態（turns: 1 以測試回合跳動與到期 release）
      pc.statuses = [{ id: sDef.id, turns: 1, source: foe.id }]
      foe.statuses = [{ id: sDef.id, turns: 1, source: pc.id }]

      // 1) 若玩家可控則普攻觸發雙向 on_hit / attacked_lust / reflect / counter / mods / vuln / resist
      if (currentActor(combat)?.id === pc.id) {
        if (pc.ap >= 2 && !sDef.control) {
          act(st, { type: 'attack', target: foe.id })
        }
        if (combat.status === 'ongoing' && currentActor(combat)?.id === pc.id) {
          act(st, { type: 'end_turn' })
        }
      }
      assertCombatStateFinite(combat, `status:${sDef.id}`)
    }

    // ---- 4D: 驗證 3 個技能引擎修復 (#1 gamble, #2 if_lust, #3 purityPotency) ----
    // Fix #1: lust_dealer_gamble（莊家的賭局）正確實作 AbilityDef.gamble：一半機會全體友軍獲 dealer_luck，否則全體友軍慾望 +20
    {
      let sawWin = false
      let sawLose = false
      for (let seed = 81001; seed < 81020 && !(sawWin && sawLose); seed++) {
        const { st, combat, actor, ally } = createAbilityHarness(abilityDef('lust_dealer_gamble'), seed)
        actor.lust = 10; ally.lust = 10
        const apBefore = actor.ap
        const logBefore = combat.timeline.length
        act(st, { type: 'ability', ability: 'lust_dealer_gamble', target: actor.id })
        const entry = combat.timeline[logBefore]!
        expect(actor.ap).toBe(apBefore - 1)
        expect(actor.usedCombat['lust_dealer_gamble']).toBe(1)
        expect(entry.effects!.length).toBeGreaterThan(0)
        const won = actor.statuses.some((s) => s.id === 'dealer_luck')
        if (won) {
          sawWin = true
          expect(ally.statuses.some((s) => s.id === 'dealer_luck')).toBe(true)
          expect(actor.lust).toBe(10)
          expect(ally.lust).toBe(10)
        } else {
          sawLose = true
          expect(actor.lust).toBe(30)
          expect(ally.lust).toBe(30)
        }
      }
      expect(sawWin, 'lust_dealer_gamble should be able to roll dealer_luck').toBe(true)
      expect(sawLose, 'lust_dealer_gamble should be able to roll +20 lust').toBe(true)
    }

    // Fix #2: lust_whisper (if_lust: 0.5 -> silenced) 與 lust_smile (if_lust: 0.75 -> confused) 在 applyStatuses 嚴格檢核 ap.if_lust
    {
      const h1Low = createAbilityHarness(abilityDef('lust_whisper'), 81002)
      h1Low.foeNear.lust = 0; h1Low.foeNear.lustMax = 100; h1Low.foeNear.statuses = []
      act(h1Low.st, { type: 'ability', ability: 'lust_whisper', target: h1Low.foeNear.id })
      // 目標慾望遠低於 50% 門檻，不應被附加 silenced！
      expect(h1Low.foeNear.statuses.some((s) => s.id === 'silenced')).toBe(false)

      const h1High = createAbilityHarness(abilityDef('lust_whisper'), 81002)
      h1High.foeNear.lust = 60; h1High.foeNear.lustMax = 100; h1High.foeNear.statuses = []
      act(h1High.st, { type: 'ability', ability: 'lust_whisper', target: h1High.foeNear.id })
      expect(h1High.foeNear.statuses.some((s) => s.id === 'silenced')).toBe(true)

      const h2 = createAbilityHarness(abilityDef('lust_smile'), 81003)
      h2.foeNear.lust = 0; h2.foeNear.lustMax = 100; h2.foeNear.statuses = []
      h2.foeLine.lust = undefined; h2.foeLine.lustMax = undefined; h2.foeLine.statuses = [] // 模擬無慾望條構裝／不死族
      act(h2.st, { type: 'ability', ability: 'lust_smile' })
      // 0 慾望與無慾望條目標都不應被附加 confused！
      expect(h2.foeNear.statuses.some((s) => s.id === 'confused')).toBe(false)
      expect(h2.foeLine.statuses.some((s) => s.id === 'confused')).toBe(false)

      const h2High = createAbilityHarness(abilityDef('lust_smile'), 81003)
      h2High.foeNear.lust = 80; h2High.foeNear.lustMax = 100; h2High.foeNear.statuses = []
      h2High.foeLine.lust = 20; h2High.foeLine.lustMax = 100; h2High.foeLine.statuses = []
      act(h2High.st, { type: 'ability', ability: 'lust_smile' })
      expect(h2High.foeNear.statuses.some((s) => s.id === 'confused')).toBe(true)
      expect(h2High.foeLine.statuses.some((s) => s.id === 'confused')).toBe(false)
    }

    // Fix #3: school_abst_aegis (shield) 與 school_abst_break (damage) 正確乘上 purityPotency (0 慾望 ×2，門檻慾望 ×1)
    {
      // 護盾檢驗：school_abst_aegis 的 shield 為 flat: 4 + level: 1 (Lv.20 -> 基礎 24)，0 慾望時 purityPotency === 2 應得 48 護盾，30% 慾望時 ×1 得 24！
      const hZero = createAbilityHarness(abilityDef('school_abst_aegis'), 81004)
      hZero.actor.lust = 0; hZero.actor.lustMax = 100; hZero.ally.tempHp = 0
      expect(purityPotency(hZero.actor, abilityDef('school_abst_aegis'))).toBe(2)
      act(hZero.st, { type: 'ability', ability: 'school_abst_aegis' })

      const hMaxAllowed = createAbilityHarness(abilityDef('school_abst_aegis'), 81004)
      hMaxAllowed.actor.lust = 30; hMaxAllowed.actor.lustMax = 100; hMaxAllowed.ally.tempHp = 0
      expect(purityPotency(hMaxAllowed.actor, abilityDef('school_abst_aegis'))).toBe(1)
      act(hMaxAllowed.st, { type: 'ability', ability: 'school_abst_aegis' })

      expect(hMaxAllowed.ally.tempHp).toBe(24)
      expect(hZero.ally.tempHp).toBe(48)
      expect(hZero.ally.tempHp).toBe(hMaxAllowed.ally.tempHp * 2)

      // 傷害檢驗：school_abst_break 在同一個 RNG seed 下，0 慾望 (purityPotency=2) 傷害應為 40% 慾望 (purityPotency=1) 的 2 倍！
      const dZero = createAbilityHarness(abilityDef('school_abst_break'), 81005)
      dZero.actor.lust = 0; dZero.actor.lustMax = 100
      dZero.foeNear.resist = {}; dZero.foeNear.armorDr = 0; dZero.foeNear.baseMods.save = -40
      const hpBeforeZero = dZero.foeNear.hp
      act(dZero.st, { type: 'ability', ability: 'school_abst_break', target: dZero.foeNear.id })
      const dmgZero = hpBeforeZero - dZero.foeNear.hp

      const dMax = createAbilityHarness(abilityDef('school_abst_break'), 81005)
      dMax.actor.lust = 40; dMax.actor.lustMax = 100
      dMax.foeNear.resist = {}; dMax.foeNear.armorDr = 0; dMax.foeNear.baseMods.save = -40
      const hpBeforeMax = dMax.foeNear.hp
      act(dMax.st, { type: 'ability', ability: 'school_abst_break', target: dMax.foeNear.id })
      const dmgMax = hpBeforeMax - dMax.foeNear.hp

      expect(dmgMax).toBeGreaterThan(0)
      expect(dmgZero).toBeGreaterThanOrEqual(dmgMax * 2)
      expect(dmgZero).toBeLessThanOrEqual(dmgMax * 2 + 2)
    }
  }, 60_000)

  it('5. Stress-tests AP economy & anti-infinite-turn guarantees across ALL 13 classes (Lv.1, Lv.10, Hyper-Maxed Lv.20 with 30+ attrs, haste, elixirs, dual-wield, AP-on-kill & AP-on-crit gear)', () => {
    const allClassIds = Object.keys(classes)
    const combatClassList = allClassIds.filter((id) => id !== NONCOMBAT_CLASS)
    expect(allClassIds.length).toBe(13)
    expect(combatClassList.length).toBe(12)
    expect(allClassIds).toContain(NONCOMBAT_CLASS)

    // ---- 5A: 非戰鬥職業 (noncombatant) Lv.1 / Lv.10 / Lv.20 邊界處理檢核 ----
    for (const lv of [1, 10, 20]) {
      const nc = buildTestHero('nc', '平民隨從', NONCOMBAT_CLASS, lv, undefined, 9000 + lv)
      expect(isNoncombatant(nc)).toBe(true)
      expect(apMaxFor(nc.level, nc.attrs)).toBeLessThanOrEqual(9)
      expect(combatBonuses(nc).ap_regen.total).toBeLessThanOrEqual(6)
    }
    {
      const stSoloNc = newGame({ name: '純非戰鬥員', race: 'human', classId: NONCOMBAT_CLASS, seed: 9050 })
      expect(() => startCombat(stSoloNc, [['goblin', 1]], { skipDeploy: true })).toThrow('隊伍沒有能戰鬥的成員')

      const stMixed = newGame({ name: '護衛隊長', race: 'human', classId: 'fighter', seed: 9051 })
      stMixed.party.push(buildTestHero('nc_maid', '隨行侍女', NONCOMBAT_CLASS, 20, undefined, 9052))
      const cMixed = startCombat(stMixed, [['goblin', 1]], { skipDeploy: true, surprise: 'party' })
      expect(cMixed.combatants.some((u) => u.id === 'nc_maid')).toBe(false)
    }

    // 構造極限超模 Lv.20 角色：全屬性 34+、永久與臨時靈藥、雙持武器、全身 +ap_regen 傳奇附魔、
    // 雙套裝 (set_chronos_echo + set_dawn_vanguard)、雙觸發詞條 (crit_ap_surge + kill_frenzy)、
    // 5E 衍生子職業滿階里程碑 + 動作如潮 + 時間停止 + 吐納周天 + 戰鬥節奏 + 趁隙追擊 + 活力藥劑 + 加速術/狂怒狀態！
    const buildHyperMaxedLv20 = (classId: string, seed: number): Character => {
      const rng = new Rng(seed)
      const c = createPlayer(`極限${classId}`, 'human', classId)
      c.level = 20
      c.baseAttrs = { str: 32, dex: 32, int: 32, fai: 32, cha: 32 }
      c.attrs = { ...c.baseAttrs }
      c.perks = Object.keys(perkRules.perks).slice(0, 12)
      const subDef = listSubclassesForClass(classId)[0]
      if (subDef) {
        c.subclass = subDef.id
        grantSubclassMilestoneAbilities(c)
      }

      // 飲用永久靈藥與臨時靈藥提升屬性至 34+
      const permElixirs = elixirRules.elixirs.filter((e) => e.kind === 'permanent').slice(0, 3)
      const tempElixirs = elixirRules.elixirs.filter((e) => e.kind === 'temporary').slice(0, 2)
      for (const pEl of permElixirs) drinkElixir(c, pEl)
      for (const tEl of tempElixirs) drinkElixir(c, tEl)

      // 生成合法滿級套裝並對全身每個部位注入 +2 ap_regen 傳奇附魔、雙持副手匕首、雙觸發詞條與雙套裝
      const gear = generateLoadout(classId, 20, rng, 'human')
      gear.main_hand = {
        name: '超模主手裂刃',
        spec: {
          base: 'dagger',
          material: 'star_iron',
          rarity: 'legendary',
          enchants: { mods: { ap_regen: 2, hit: 8, damage: 10, crit: -4, initiative: 4 } },
          attrs: { str: 2, dex: 2, int: 2, fai: 2, cha: 2 },
          triggers: ['crit_ap_surge', 'kill_frenzy'],
          setId: 'set_dawn_vanguard',
        },
      }
      gear.off_hand = {
        name: '超模副手短刃',
        spec: {
          base: 'dagger',
          material: 'star_iron',
          rarity: 'legendary',
          enchants: { mods: { ap_regen: 2, hit: 8, damage: 8, crit: -4 } },
          attrs: { dex: 2, str: 2 },
          triggers: ['crit_ap_surge'],
          setId: 'set_dawn_vanguard',
        },
      }
      const otherSlots = (Object.keys(gear) as GearSlot[]).filter((s) => s !== 'main_hand' && s !== 'off_hand')
      otherSlots.forEach((slot, idx) => {
        const piece = gear[slot]
        if (!piece) return
        piece.spec.rarity = 'legendary'
        piece.spec.enchants = {
          ...(piece.spec.enchants ?? {}),
          mods: { ...(piece.spec.enchants?.mods ?? {}), ap_regen: 2, crit: -3, hit: 5 },
        }
        piece.spec.attrs = { str: 2, dex: 2, int: 2, fai: 2, cha: 2 }
        if (idx < 2) piece.spec.setId = 'set_chronos_echo'
      })
      c.gear = gear
      syncGear(c, c.weapon)
      recalc(c)
      c.hp = c.maxHp

      // 注入所有可能回復 AP 的主動技能與法術
      const apSkillIds = [
        'action_surge', 'time_stop', 'breath_cycle', 'battle_rhythm',
        'opportunist', 'quick_stab', 'quick_shot', 'palm_strike',
        'pommel_strike', 'centering', 'cleave', 'whirlwind', 'fireball',
      ].filter((id) => !!abilities[id])
      c.abilities = [...new Set([...c.abilities, ...apSkillIds])]
      return c
    }

    let maxObservedTurnStartRegen = 0
    let maxObservedBonusApWithGear = 0
    let maxObservedMidTurnAp = 0

    // ---- 5B & 5C: 遍歷全部 12 個戰鬥職業 × 3 個等級檔位（Lv.1 / Lv.10 / 極限超模 Lv.20） ----
    for (let cIdx = 0; cIdx < combatClassList.length; cIdx++) {
      const classId = combatClassList[cIdx]!

      for (const tier of [1, 10, 20] as const) {
        const seed = 95000 + cIdx * 31 + tier
        const hero = tier === 20
          ? buildHyperMaxedLv20(classId, seed)
          : buildTestHero('pc', `測試_${classId}_Lv${tier}`, classId, tier, undefined, seed)

        // 1) 靜態上限硬斷言：AP 上限絕不超過 9、裝備靜態回 AP 絕不超過 2、面板總回 AP 絕不超過 6
        const heroApMax = apMaxFor(hero.level, hero.attrs)
        expect(Number.isFinite(heroApMax)).toBe(true)
        expect(heroApMax, `${classId} Lv.${tier} apMax exceeded 9`).toBeLessThanOrEqual(combatRules.ap.max ?? 9) // <= 9
        expect(heroApMax).toBeGreaterThanOrEqual(2)
        expect(gearBonuses(hero).mods.ap_regen ?? 0, `${classId} Lv.${tier} gear ap_regen exceeded 2`).toBeLessThanOrEqual(combatRules.ap.gear_regen_cap ?? 2) // <= 2
        expect(combatBonuses(hero).ap_regen.total, `${classId} Lv.${tier} total ap_regen exceeded 6`).toBeLessThanOrEqual(combatRules.ap.total_regen_cap ?? 6) // <= 6

        if (tier < 20) continue

        // 2) 極限超模 Lv.20 實戰連殺／連暴擊／全回 AP 技能轟炸防無限回合壓力測試！
        // 對手：5 隻 1 HP 必死必暴擊哥布林（誘發所有擊殺回 AP + 暴擊回 AP）+ 1 隻 50,000 HP 不死木樁巨龍（檢驗怪物必定能輪到出手！）
        const st = newGame({ name: hero.name, race: 'human', classId, seed, options: { classWeapons: false } })
        st.party = [hero]
        st.inventory.push({ name: '活力藥劑', qty: 5 })

        const combat = startCombat(
          st,
          [['goblin', 5], ['wb_mythic_chronos_wyrm', 1]],
          { skipDeploy: true, surprise: 'party', boss: true },
        )
        flattenGrid(combat)

        const actor = combatant(combat, 'pc')
        actor.slotsMax = [9, 9, 9, 9, 9, 9, 9, 9, 9]
        actor.slots = [9, 9, 9, 9, 9, 9, 9, 9, 9]
        // 疊滿戰鬥內所有回 AP 增益狀態（加速術 +1 ap_regen、狂怒 +1 ap_regen、戰歌、戰鬥恍惚）
        actor.statuses.push(
          { id: 'hasted', turns: 5 },
          { id: 'fury', turns: 5 },
          { id: 'war_song', turns: 5 },
        )
        actor.pos = { x: 4, y: 3 }; actor.facing = 'E'

        const goblins = combat.combatants.filter((u) => u.defId === 'goblin')
        const boss = combat.combatants.find((u) => u.defId === 'wb_mythic_chronos_wyrm')!
        const surroundOffsets: BattlePos[] = [
          { x: 5, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 },
        ]
        goblins.forEach((gob, gi) => {
          gob.pos = surroundOffsets[gi]!
          gob.hp = 1; gob.maxHp = 1
          gob.evade = -30; gob.armorDr = 0
          gob.statuses = [{ id: 'stunned', turns: 3 }]
        })
        boss.pos = { x: 5, y: 3 }; boss.facing = 'W'
        boss.hp = boss.maxHp = 50_000
        boss.evade = -30; boss.armorDr = 0 // 確保每次命中高機率觸發暴擊回 AP！

        // 先壓低玩家 AP 為 0，結束第 1 回合讓 Boss 行動並進入第 2 回合，實測「回合初 startTurn 實際回 AP 量」絕不超過 total_regen_cap (6)！
        actor.baseInitiative = actor.initiative = 50
        boss.baseInitiative = boss.initiative = 40
        goblins.forEach((g) => { g.baseInitiative = g.initiative = 10 })
        actor.ap = 0
        act(st, { type: 'end_turn' })
        assertCombatStateFinite(combat, `ap-stress-round1-boss:${classId}`)

        // Boss 已經在第 1 回合成功出手，現在輪到第 2 回合玩家回合開始！
        expect(currentActor(combat)?.id).toBe(actor.id)
        // 若 Boss 第 1 回合瞬移或位移離開近戰格，先將其拉回緊鄰格以便第 2 回合完整壓測普攻暴擊回 AP
        if (isActive(boss) && boss.pos && actor.pos && validTargets(combat, actor.id).every((t) => t.id !== boss.id)) {
          boss.pos = { x: 5, y: 3 }
        }
        // startTurn 剛從 0 AP 回復，驗證實際回復量 <= 6！
        expect(actor.ap, `${classId} turn-start AP recovery exceeded total_regen_cap=6`).toBeLessThanOrEqual(combatRules.ap.total_regen_cap ?? 6)
        maxObservedTurnStartRegen = Math.max(maxObservedTurnStartRegen, actor.ap)

        // 第 2 回合：瘋狂榨乾一切回 AP 手段（活力藥劑 + 時間停止 + 動作如潮 + 吐納周天 + 擊殺 1HP 哥布林觸發 kill_frenzy/set_dawn_vanguard + 暴擊觸發 crit_ap_surge/盜賊副職/set_chronos_echo + 所有 0/1 AP 追擊技）
        let playerActionsThisTurn = 0
        const apBeforeSpree = actor.ap
        let totalApSpentThisTurn = 0
        const spreeRound = combat.round

        while (combat.status === 'ongoing' && combat.round === spreeRound && currentActor(combat)?.id === actor.id && playerActionsThisTurn < 60) {
          maxObservedMidTurnAp = Math.max(maxObservedMidTurnAp, actor.ap)
          expect(Number.isFinite(actor.ap)).toBe(true)
          expect(actor.ap).toBeGreaterThanOrEqual(0)

          // 1) 嘗試喝活力藥劑（每回合最多 1 次）
          if (!actor.usedTurn['__item_ap__'] && actor.ap < actor.apMax) {
            act(st, { type: 'item', item: '活力藥劑', target: actor.id })
            playerActionsThisTurn++
            continue
          }

          // 2) 優先施放正收益／0 費回 AP 技能，再施放可擊殺哥布林或暴擊 Boss 的攻擊技
          const usable = usableAbilities(combat, actor.id)
          const prioritySkill =
            usable.find((a) => (a.ap_gain ?? 0) > a.ap)
            ?? usable.find((a) => (a.ap_gain ?? 0) > 0 && validTargets(combat, actor.id, a).length > 0)
            ?? usable.find((a) => a.type === 'spell' && !!a.damage?.length && (a.target === 'all_enemies' || validTargets(combat, actor.id, a).length > 0))
            ?? usable.find((a) => !!a.damage?.length && validTargets(combat, actor.id, a).length > 0)

          if (prioritySkill) {
            const cost = abilityApCost(prioritySkill)
            const vts = validTargets(combat, actor.id, prioritySkill)
            // 優先挑還活著的 1HP 哥布林拿擊殺回 AP，否則打 Boss 拿暴擊回 AP
            const tgt = vts.find((t) => t.defId === 'goblin' && isActive(t)) ?? vts[0]
            const tiles = prioritySkill.aoe && prioritySkill.aoe.shape !== 'self_area'
              ? validCastTiles(combat, actor, prioritySkill)
              : []
            act(st, {
              type: 'ability',
              ability: prioritySkill.id,
              target: prioritySkill.target === 'self' ? actor.id : tgt?.id,
              tile: tiles[0],
            })
            totalApSpentThisTurn += cost
            playerActionsThisTurn++
            continue
          }

          // 3) 剩餘 AP 打普攻榨取副手雙持／暴擊／擊殺觸發器
          const atkTargets = validTargets(combat, actor.id)
          const liveFoe = atkTargets.find((g) => g.defId === 'goblin') ?? atkTargets[0]
          if (liveFoe && actor.ap >= combatRules.action_costs.weapon_attack) {
            act(st, { type: 'attack', target: liveFoe.id })
            totalApSpentThisTurn += combatRules.action_costs.weapon_attack
            playerActionsThisTurn++
            continue
          }

          // 沒有更多攻擊或回 AP 手段，結束回合！
          act(st, { type: 'end_turn' })
          break
        }

        // 斷言：絕不可能發生無限玩家回合（單回合總動作數嚴格有界 < 30 步）！
        expect(playerActionsThisTurn, `${classId} entered infinite AP turn loop!`).toBeLessThan(30)
        // 斷言：回合結束後 AP 被嚴格夾回 <= apMax (9)，且 Boss 在玩家爆發回合後成功獲得第 2 回合出手機會！
        expect(actor.ap).toBeLessThanOrEqual(9)
        const bossLogsRound2 = combat.timeline.filter((t) => t.actor === boss.id)
        expect(bossLogsRound2.length, `${classId} prevented boss from ever acting!`).toBeGreaterThanOrEqual(2)
        assertCombatStateFinite(combat, `ap-stress-after-spree:${classId}`)

        const netBonusAp = totalApSpentThisTurn + actor.ap - apBeforeSpree
        maxObservedBonusApWithGear = Math.max(maxObservedBonusApWithGear, netBonusAp)
      }
    }

    expect(maxObservedTurnStartRegen).toBe(6)
    // 診斷記錄 Bug #6：
    // (a) useAbility 允許 time_stop (+4 ceiling) / action_surge (+2 ceiling) 在回合中暫時突破 apMax=9（最高達 10~13，回合結束夾回 9）
    // (b) gearTriggers.ts (crit_ap_surge / kill_frenzy / set_chronos_echo / set_dawn_vanguard) 與活力藥劑未計入 actor.apGainedTurn，
    //     使單回合實際額外獲得 AP 可超過 max_bonus_ap_per_turn=4（最高可達 ~8~10 點），但因各觸發器皆有 per_turn: 1 硬鎖，仍嚴格有界不會無限循環！
    expect(maxObservedBonusApWithGear).toBeGreaterThan(combatRules.ap.max_bonus_ap_per_turn)

    // 同步檢查怪物特質 'agile' (敏捷 ap +1) 對高 AP 首領的疊加行為：
    // wb_mythic_astral_architect 基礎 ap=10，若套用 agile 特質會變為 11（未受 9 上限約束，但一般 worldBoss 固定首領不隨機擲 agile；基礎怪最高 ap=9 且無預設 agile）
    const stTrait = newGame({ name: '特質檢驗', race: 'human', classId: 'fighter', seed: 99100 })
    const cTrait = startCombat(stTrait, [['heart_of_flame', 1]], { skipDeploy: true, surprise: 'party' })
    const flame = cTrait.combatants.find((u) => u.defId === 'heart_of_flame')!
    const baseApMax = flame.apMax
    expect(baseApMax).toBeGreaterThanOrEqual(9)
    applyTraits(flame, ['agile'])
    expect(flame.apMax).toBe(baseApMax + 1) // 記錄：applyTraits 對高 AP 怪物套用 agile 時直接累加未做 9 上限夾限
  }, 60_000)
})

function foesOfInBlink(
  combat: CombatState,
  actor: ReturnType<typeof combatant>,
  a: AbilityDef,
  tiles: BattlePos[],
): { tile: BattlePos; targetId: string } {
  const foes = combat.combatants.filter((c) => c.side !== actor.side && isActive(c) && c.pos)
  const range = Math.max(1, a.range ?? 1)
  for (const p of tiles) {
    for (const f of foes) {
      if (gridDist(p, f.pos!) <= range) {
        return { tile: p, targetId: f.id }
      }
    }
  }
  return { tile: tiles[0]!, targetId: foes[0]!.id }
}

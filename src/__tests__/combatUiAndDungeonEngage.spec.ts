import { describe, expect, it } from 'vitest'
import { abilities } from '@/engine/data'
import { abilityAffinityAgainst, previewTargetOutcome, unitAffinityTags } from '@/engine/combatPreview'
import {
  candidateAffixesFor, evolutionStatusOf, evolveSkill, isEvolvableAbility,
  pendingEvolutionsOf, resolveEvolvedAbility,
} from '@/engine/skillEvolution'
import { afterCombat, crushCellEncounter, engageCellEncounter, nearbyDungeonEncounterCells, preCombatCrushInfo } from '@/engine/grid'
import { act, finishCombat, isFriendlyFireAoe, previewAoeCells, startCombat } from '@/engine/combat'
import { newGame } from '@/engine/state'
import type { Area, Cell, Report } from '@/engine/types'

describe('戰鬥懸停弱點抗性、AOE 頭頂克制、單階進化去誤報、地牢聚集怪突襲／直接開戰', () => {
  it('unitAffinityTags 與 abilityAffinityAgainst 正確區分弱點、抗性與免疫', () => {
    const state = newGame({ name: '測試者', classId: 'wizard', race: 'human', seed: 7 })
    const combat = startCombat(state, [['goblin', 1]], { deploy: true })
    const caster = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    foe.resist = { fire: 0.5, cold: -0.5, poison: -1, physical: -0.5 }

    const tags = unitAffinityTags(foe)
    expect(tags.map((t) => `${t.type}:${t.kind}:${t.mult}`)).toEqual([
      'fire:weak:1.5',
      'cold:resist:0.5',
      'physical:resist:0.5',
      'poison:immune:0',
    ])

    const fireball = abilities['fireball']!
    expect(abilityAffinityAgainst(caster, foe, fireball)).toMatchObject({
      kind: 'weak',
      mult: 1.5,
      label: '弱點 ×1.5',
    })

    // 改為抗火與火免
    foe.resist = { fire: -0.5 }
    expect(abilityAffinityAgainst(caster, foe, fireball)).toMatchObject({
      kind: 'resist',
      mult: 0.5,
      label: '抗性 ×0.5',
    })

    foe.resist = { fire: -1 }
    expect(abilityAffinityAgainst(caster, foe, fireball)).toMatchObject({
      kind: 'immune',
      mult: 0,
      label: '免疫',
    })

    foe.resist = {}
    expect(abilityAffinityAgainst(caster, foe, fireball)).toBeNull()
  })

  it('機巧動作與全職業可進化技能皆可完整進行 1 階 + 2 階滿預算改造，且餘韻綿長只延長原狀態回合；詞條耗盡時仍正確去誤報', () => {
    const state = newGame({ name: '游蕩者', classId: 'rogue', race: 'human', seed: 11 })
    const hero = state.party[0]!
    if (!hero.abilities.includes('cunning_action')) hero.abilities.push('cunning_action')
    hero.skillMastery = { cunning_action: 170 }

    // 1 階可花滿 3 點：戰技凝神(2) + 護體真氣(1)
    evolveSkill(state, hero.id, 'cunning_action', ['buff_precise', 'buff_shield'], '機巧動作・改')
    const st1 = evolutionStatusOf(hero, 'cunning_action')
    expect(st1.currentTier).toBe(1)
    expect(st1.nextTier).toBe(2)
    expect(st1.ready).toBe(true)

    // 2 階亦可花滿 3 點：餘韻綿長(2) + 身法輕盈(1)
    evolveSkill(state, hero.id, 'cunning_action', ['buff_extend', 'buff_swift'], '機巧動作・極')
    const st2 = evolutionStatusOf(hero, 'cunning_action')
    expect(st2.currentTier).toBe(2)
    expect(st2.nextTier).toBeNull()
    expect(st2.ready).toBe(false)

    // 餘韻綿長只延長技能原本狀態持續回合，不延長進化詞條附加的 1 回合輕增益
    const baseCunning = abilities.cunning_action!
    const evoCunning = resolveEvolvedAbility(baseCunning, hero.evolvedSkills!.cunning_action)
    const baseTurns = baseCunning.apply?.[0]?.turns ?? 0
    if (baseTurns >= 1) {
      expect(evoCunning.apply?.[0]?.turns).toBe(baseTurns + 1)
    }
    const swiftEntry = evoCunning.apply?.find((a) => a.status === 'potion_swift')
    expect(swiftEntry?.turns).toBe(1)

    // 全職業所有可進化技能在 1 階可選詞條總花費至少達 6 點（且不互斥卡死 2 階）
    for (const ab of Object.values(abilities)) {
      if (!isEvolvableAbility(ab)) continue
      const pool = candidateAffixesFor(ab, [])
      expect(pool.length, `${ab.id} should have at least 5 candidate affixes`).toBeGreaterThanOrEqual(5)
    }

    // 詞條全部耗盡時的兜底去誤報依然生效
    if (!hero.abilities.includes('action_surge')) hero.abilities.push('action_surge')
    hero.skillMastery.action_surge = 170
    hero.evolvedSkills!.action_surge = {
      tier: 1,
      affixes: ['buff_precise', 'buff_shield', 'buff_regen', 'buff_guided', 'buff_swift'],
    }
    const exhausted = evolutionStatusOf(hero, 'action_surge')
    expect(exhausted.nextTier).toBeNull()
    expect(exhausted.ready).toBe(false)
    expect(pendingEvolutionsOf(hero)).not.toContain('action_surge')
  })

  it('地牢周邊怪物聚集時：偵測不穿牆；突襲僅打單組且先手，直接開戰合併群怪且勝後一次清格', () => {
    const state = newGame({ name: '探險家', classId: 'fighter', race: 'human', seed: 23 })
    const width = 6
    const height = 5
    const cells: Cell[] = []
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // 第 x=4 列做一堵實牆隔開隔壁房間
        cells.push({ kind: x === 4 ? 'wall' : 'floor', seen: true })
      }
    }
    const setCell = (x: number, y: number, c: Partial<Cell>) => {
      cells[y * width + x] = { ...cells[y * width + x]!, ...c }
    }
    setCell(1, 2, { kind: 'encounter', group: [['goblin', 2]] })
    setCell(2, 2, { kind: 'elite', group: [['goblin', 2]] }) // 主目標
    setCell(2, 1, { kind: 'encounter', group: [['goblin', 1]] })
    setCell(5, 2, { kind: 'encounter', group: [['goblin', 2]] }) // 隔牆隔壁房，不應被拉入

    const area: Area = {
      key: 'dungeon:test_crypt:1',
      name: '測試地牢 1 層',
      kind: 'dungeon',
      layer: 1,
      width,
      height,
      cells,
    }
    state.areas = { [area.key]: area }
    state.position = { area: area.key, x: 3, y: 2 }

    const nearby = nearbyDungeonEncounterCells(state, 2, 2)
    expect(nearby.map((n) => `${n.x},${n.y}`).sort()).toEqual(['1,2', '2,1'])

    // 1) 突襲模式：只打目標 (2,2) 這一組（2 隻），且沒有 extraCells
    const ambushRes = engageCellEncounter(state, 2, 2, { mode: 'ambush' })
    expect(ambushRes.combat).toBeDefined()
    const ambushFoes = ambushRes.combat!.combatants.filter((c) => c.side === 'enemy')
    expect(ambushFoes.length).toBe(2)
    expect(ambushRes.combat!.extraCells).toBeUndefined()
    expect(ambushRes.combat!.scene).toContain('突襲')

    // 重置 combat，改測 2) 直接開戰模式：目標 + 周邊 2 組全進場（2+2+1=5 隻），且勝後 3 格全清
    delete state.combat
    const directRes = engageCellEncounter(state, 2, 2, {
      mode: 'direct',
      extraCells: nearby.map((n) => ({ x: n.x, y: n.y })),
    })
    expect(directRes.combat).toBeDefined()
    const directCombat = directRes.combat!
    const directFoes = directCombat.combatants.filter((c) => c.side === 'enemy')
    expect(directFoes.length).toBe(5)
    expect(directCombat.extraCells?.length).toBe(2)

    // 模擬戰鬥勝利並執行 finishCombat + afterCombat，確認 3 個格子全部標記 done
    state.combat = directCombat
    for (const f of directFoes) f.hp = 0
    directCombat.status = 'victory'
    const report: Report = finishCombat(state)
    afterCombat(state, report)

    expect(cells[2 * width + 2]!.done).toBe(true)
    expect(cells[2 * width + 1]!.done).toBe(true)
    expect(cells[1 * width + 2]!.done).toBe(true)
    // 隔牆的 (5,2) 未被誤清
    expect(cells[2 * width + 5]!.done).toBeFalsy()
  })

  it('驅散不死等指定對敵範圍技絕不誤傷隊友；火球術等無差別轟炸法術維持友傷規則', () => {
    const noFfIds = [
      'turn_undead', 'avenging_angel', 'sweeping_strike', 'whirlwind',
      'sweeping_army', 'whirlwind_spear', 'astral_arms', 'four_thunders',
      'lion_roar', 'palm_thunder', 'qi_burst', 'earthshaker', 'raging_storm',
      'heroic_leap', 'sword_river', 'synaptic_static',
    ]
    for (const id of noFfIds) {
      expect(isFriendlyFireAoe(abilities[id]!), `${id} should not hit allies`).toBe(false)
    }
    for (const id of ['fireball', 'ice_storm', 'lightning_bolt', 'burning_hands', 'meteor_swarm', 'volley', 'storm_of_arrows', 'conjure_volley', 'swarm_cloud']) {
      expect(isFriendlyFireAoe(abilities[id]!), `${id} should keep friendly fire`).toBe(true)
    }

    // 實戰站位驗證：牧師放「驅散不死」時，身旁 1 格的隊友絕不被列入範圍目標；火球術則仍會波及隊友
    const state = newGame({ name: '牧師', classId: 'cleric', race: 'human', seed: 31 })
    const combat = startCombat(state, [['goblin', 1]], { deploy: true })
    const cleric = combat.combatants.find((c) => c.side === 'party')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    const ally = { ...cleric, id: 'ally_1', name: '隊友', pos: { x: 4, y: 3 } }
    cleric.pos = { x: 3, y: 3 }
    foe.pos = { x: 5, y: 3 }
    combat.combatants.push(ally)

    const turnUndead = abilities['turn_undead']!
    const tuRes = previewAoeCells(combat, cleric, turnUndead, cleric.pos)
    expect(tuRes.targets.map((t) => t.id)).toContain(foe.id)
    expect(tuRes.targets.map((t) => t.id)).not.toContain(ally.id)
    expect(previewTargetOutcome(combat, cleric, ally, { kind: 'ability', ability: turnUndead }).friendlyFire).toBe(false)

    const fireball = abilities['fireball']!
    const fbRes = previewAoeCells(combat, cleric, fireball, foe.pos)
    expect(fbRes.targets.map((t) => t.id)).toContain(foe.id)
    expect(fbRes.targets.map((t) => t.id)).toContain(ally.id)
    expect(previewTargetOutcome(combat, cleric, ally, { kind: 'ability', ability: fireball }).friendlyFire).toBe(true)
  })

  it('自動戰鬥（auto_turn）可自動通過部署並接管我方回合直到勝利，且絕不亂撤退', () => {
    const state = newGame({ name: '自動戰士', classId: 'fighter', race: 'human', seed: 41 })
    state.party[0]!.level = 5
    state.party[0]!.hp = 80
    state.party[0]!.maxHp = 80
    const combat = startCombat(state, [['goblin', 1]], { deploy: true })
    state.combat = combat
    expect(combat.phase).toBe('deploy')

    // 第一次 auto_turn 自動確認部署開戰
    act(state, { type: 'auto_turn' })
    expect(combat.phase).toBe('active')

    // 連續自動回合直到結束
    let steps = 0
    while (combat.status === 'ongoing' && steps < 40) {
      act(state, { type: 'auto_turn' })
      steps++
    }
    expect(combat.status).toBe('victory')
    expect(combat.combatants.find((c) => c.side === 'party')?.fled).toBeFalsy()
  })

  it('戰前碾壓：我方最高等級高於敵方最高等級 ≥ 5 級（Boss 除外）可不進戰場直接碾壓領獎並清格', () => {
    const state = newGame({ name: '高階勇者', classId: 'fighter', race: 'human', seed: 53 })
    const width = 5
    const height = 5
    const cells: Cell[] = Array.from({ length: width * height }, () => ({ kind: 'floor', seen: true }))
    cells[2 * width + 2] = { kind: 'encounter', seen: true, group: [['goblin', 2]] } // goblin Lv.1
    cells[2 * width + 3] = { kind: 'boss', seen: true, group: [['goblin', 1]], name: '測試首領' }
    const area: Area = { key: 'wild/crush_test', name: '測試荒野', kind: 'wild', width, height, cells }
    state.areas = { [area.key]: area }
    state.position = { area: area.key, x: 1, y: 2 }

    // Lv.5 vs Lv.1（高 4 級）不可碾壓
    state.party[0]!.level = 5
    expect(preCombatCrushInfo(state, 2, 2).canCrush).toBe(false)

    // Lv.6 vs Lv.1（高 5 級）可碾壓；Boss 格即使 Lv.15 也不可碾壓
    state.party[0]!.level = 6
    const okInfo = preCombatCrushInfo(state, 2, 2)
    expect(okInfo.canCrush).toBe(true)
    expect(okInfo.partyMax).toBe(6)
    expect(okInfo.enemyMax).toBe(1)
    expect(okInfo.diff).toBe(5)

    state.party[0]!.level = 15
    const bossInfo = preCombatCrushInfo(state, 3, 2)
    expect(bossInfo.isBoss).toBe(true)
    expect(bossInfo.canCrush).toBe(false)

    // 執行戰前碾壓：不進戰鬥介面（state.combat 為空）、直接拿到勝利報告並清理該怪物格
    const xpBefore = state.party[0]!.xp
    const res = crushCellEncounter(state, 2, 2)
    expect(res.report?.outcome.result).toBe('victory')
    expect(state.combat).toBeUndefined()
    expect(cells[2 * width + 2]!.done).toBe(true)
    expect(state.party[0]!.xp).toBeGreaterThan(xpBefore)
  })
})

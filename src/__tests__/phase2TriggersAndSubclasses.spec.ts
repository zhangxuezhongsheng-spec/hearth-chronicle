// Phase 2 專項回歸測試：戰鬥觸發器引擎（12 職業核心機制被動）+ 5E 衍生子職業體系
import { describe, expect, it } from 'vitest'
import { act, defenseMult, offenseMult, passiveBadgesOf, startCombat } from '@/engine/combat'
import {
  applyXianshiShift, bloodRageDamageReduction, bloodRageOffenseBonus, calcBloodRageStacks,
  consumeArcaneBurst, consumeTriumph, isWufuPoiseTriggered, recordWufuAction, rogueCritBonus,
  syncBloodRage, triggerOnCastSpell, tryBardFateRescue,
} from '@/engine/combatTriggers'
import { abilities, cantripTomeName, classPassives, combatClasses, subclassRules } from '@/engine/data'
import { applyEffects } from '@/engine/effects'
import { useItem } from '@/engine/inventory'
import { pcOf } from '@/engine/party'
import { Rng } from '@/engine/rng'
import { mentorCatalogFor, mentorLearnBlocked } from '@/engine/skillTracks'
import { addItem, migrate, newGame, SAVE_SCHEMA } from '@/engine/state'
import { baseReport } from '@/engine/town'
import {
  activeSubclassPassives, canLearnAbilityByClass, chooseSubclass, listSubclassesForClass,
  needsSubclassChoice, retrainSubclass, retrainSubclassBlocked, retrainSubclassCost,
  subclassChoiceBlocked, unlockedSubclassMilestones,
} from '@/engine/subclasses'
import { createNpc, createPlayer, gainXp, learnAbility, loadoutCapsOf, nextBookAbility, xpToNext } from '@/engine/character'

function setupDuel(classId: string, opts: { subclass?: string; level?: number; seed?: number; enemies?: [string, number][] } = {}) {
  const state = newGame({ name: '測試者', race: 'human', classId, seed: opts.seed ?? 42 })
  const pc = pcOf(state)
  pc.level = opts.level ?? 5
  state.money_cc = 2000
  if (opts.subclass) {
    chooseSubclass(state, pc.id, opts.subclass, { ignoreLevel: true })
  }
  const combat = startCombat(state, opts.enemies ?? [['goblin', 1]])
  // 確保主角先攻且在近戰相鄰格，方便確定性測試
  const hero = combat.combatants.find((c) => c.id === 'pc')!
  const foe = combat.combatants.find((c) => c.side === 'enemy')!
  hero.initiative = hero.baseInitiative = 99
  foe.initiative = foe.baseInitiative = 1
  combat.actedThisRound = []
  combat.order = [hero.id, ...combat.combatants.filter((c) => c.id !== hero.id).map((c) => c.id)]
  combat.turn = 0
  hero.ap = hero.apMax
  if (foe.hp < 50) foe.hp = foe.maxHp = 50
  if (hero.pos && foe.pos) {
    foe.pos = { x: hero.pos.x + 1, y: hero.pos.y }
  }
  return { state, pc, combat, hero, foe }
}

describe('Phase 2：5E 衍生子職業體系（12 主職 × 2 分支 = 24 子職業）', () => {
  it('全部 12 個戰鬥職業皆配置獨立核心機制被動，且各綁定 2 個 5E 衍生子職業（共 24 個）', () => {
    const ids = Object.keys(combatClasses)
    expect(ids.length).toBeGreaterThanOrEqual(12)
    let totalSubclasses = 0
    for (const id of ids) {
      expect(classPassives[id], `missing passive for ${id}`).toBeDefined()
      expect(classPassives[id]!.name.length).toBeGreaterThan(0)
      const subs = listSubclassesForClass(id)
      expect(subs.length, `class ${id} should have 2 derived subclasses`).toBe(2)
      for (const s of subs) {
        expect(s.parentClass).toBe(id)
        expect(s.milestones.map((m) => m.level)).toEqual([3, 7, 11, 15])
      }
      totalSubclasses += subs.length
    }
    expect(totalSubclasses).toBe(24)
  })

  it('Lv.3 免費覺醒子職業：needsSubclassChoice 判定、禁止跨主職、自動授予 Lv.3 里程碑與專屬能力', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 10 })
    const pc = pcOf(state)
    expect(needsSubclassChoice(pc)).toBe(false)
    expect(subclassChoiceBlocked(state, pc.id, 'fighter_battle_master')).toContain(`Lv.${subclassRules.unlock_level}`)
    expect(subclassChoiceBlocked(state, pc.id, 'wizard_evocation', { ignoreLevel: true })).toContain('無法跨職選擇')

    pc.level = 3
    state.money_cc = 0
    expect(needsSubclassChoice(pc)).toBe(true)
    expect(subclassChoiceBlocked(state, pc.id, 'fighter_battle_master')).toBeNull()

    chooseSubclass(state, pc.id, 'fighter_battle_master')
    expect(state.money_cc).toBe(0)
    expect(pc.subclass).toBe('fighter_battle_master')
    expect(needsSubclassChoice(pc)).toBe(false)
    expect(unlockedSubclassMilestones(pc).map((m) => m.level)).toEqual([3])
    expect(activeSubclassPassives(pc).length).toBe(1)
    expect(pc.abilities).toContain('sc_bm_commanders_strike')
    expect(pc.subclassGrantedAbilities).toContain('sc_bm_commanders_strike')
    expect(subclassChoiceBlocked(state, pc.id, 'fighter_champion')).toContain('已覺醒')
  })

  it('純 5E 能力權限鎖定（canLearnAbilityByClass）：嚴禁跨主職與跨兄弟子職業偷學', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 11 })
    const pc = pcOf(state)
    pc.level = 15

    // 未選子職業時，子職業專屬技不可學習
    const bmSkill = abilities.sc_bm_commanders_strike!
    const champSkill = abilities.sc_champ_mighty_cleave!
    const wizardSpell = abilities.fireball!
    const wizardLegendary = abilities.meteor_swarm!
    expect(canLearnAbilityByClass(pc, bmSkill).ok).toBe(false)
    expect(canLearnAbilityByClass(pc, bmSkill).reason).toContain('請先選擇子職業')

    // 選擇戰鬥大師後：主職與本子職業技能可學，兄弟子職業與他職技能全部攔截
    chooseSubclass(state, pc.id, 'fighter_battle_master')
    expect(canLearnAbilityByClass(pc, abilities.power_strike!)).toEqual({ ok: true, via: 'main' })
    expect(canLearnAbilityByClass(pc, bmSkill)).toEqual({ ok: true, via: 'subclass' })

    const siblingBlocked = canLearnAbilityByClass(pc, champSkill)
    expect(siblingBlocked.ok).toBe(false)
    expect(siblingBlocked.reason).toContain('其他子職業')

    const crossBlocked = canLearnAbilityByClass(pc, wizardSpell)
    expect(crossBlocked.ok).toBe(false)
    expect(crossBlocked.reason).toContain('不屬於主職業')
    expect(canLearnAbilityByClass(pc, wizardLegendary).ok).toBe(false)

    // 透過事件 ability 嘗試偷學他職或兄弟子職業能力同樣被擋下
    const report = baseReport(state, 'action', 0)
    const notesCross = applyEffects(state, report, [{ type: 'ability', ability: wizardSpell.id }])
    expect(pc.abilities).not.toContain(wizardSpell.id)
    expect(notesCross.some((n) => n.includes('不屬於主職業'))).toBe(true)

    const notesSibling = applyEffects(state, report, [{ type: 'ability', ability: champSkill.id }])
    expect(pc.abilities).not.toContain(champSkill.id)
    expect(notesSibling.some((n) => n.includes('其他子職業'))).toBe(true)
  })

  it('城鎮付費轉修（retrainSubclass）：僅限安全城鎮、精準替換 subclassGrantedAbilities 並扣除轉修費用', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 12 })
    const pc = pcOf(state)
    pc.level = 11
    chooseSubclass(state, pc.id, 'fighter_battle_master')
    expect(pc.abilities).toContain('power_strike')
    expect(pc.abilities).toContain('sc_bm_commanders_strike')
    expect(pc.abilities).toContain('sc_bm_lunging_feint')
    expect(pc.abilities).toContain('sc_bm_grand_tactician')

    // 費用不足與跨職轉修攔截
    state.money_cc = 10
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('轉修費用不足')
    state.money_cc = 2000
    expect(retrainSubclassBlocked(state, pc.id, 'wizard_evocation')).toContain('無法跨主職業轉修')

    // 旅途中不可轉修
    state.road = { from: 'soriel', to: 'dawnlight', totalHours: 8, elapsedHours: 2 } as never
    expect(retrainSubclassBlocked(state, pc.id, 'fighter_champion')).toContain('城鎮')
    delete state.road

    // 在城鎮正式付費轉修至「勇士」：精準回收舊 sc_bm_*、保留主職技能、授予新 sc_champ_*
    const cost = retrainSubclassCost(pc)
    retrainSubclass(state, pc.id, 'fighter_champion')
    expect(state.money_cc).toBe(2000 - cost)
    expect(pc.subclass).toBe('fighter_champion')
    expect(pc.abilities).toContain('power_strike')
    expect(pc.abilities).not.toContain('sc_bm_commanders_strike')
    expect(pc.abilities).not.toContain('sc_bm_lunging_feint')
    expect(pc.abilities).not.toContain('sc_bm_grand_tactician')
    expect(pc.abilities).toContain('sc_champ_mighty_cleave')
    expect(pc.abilities).toContain('sc_champ_heroic_charge')
    expect(pc.abilities).toContain('sc_champ_unstoppable_flurry')
    expect(pc.subclassGrantedAbilities).toEqual([
      'sc_champ_mighty_cleave',
      'sc_champ_heroic_charge',
      'sc_champ_unstoppable_flurry',
    ])
  })

  it('SAVE_SCHEMA 20 存檔遷移：徹底清洗舊版跨職副職欄位，並校驗 5E 子職業合法性', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 42 })
    const pc = pcOf(state)
    pc.level = 5
    chooseSubclass(state, pc.id, 'fighter_battle_master')

    const raw = JSON.parse(JSON.stringify(state))
    raw.schema = 19
    // 模擬 schema 19 舊檔遺留跨職欄位與非法跨職 subclass
    const legacyKeys = ['unlocked' + 'Sub' + 'Classes', 'active' + 'Sub' + 'Class', 'sub' + 'ClassMastery', 'sub' + 'Classes'] as const
    raw.party[0][legacyKeys[0]] = ['paladin', 'wizard']
    raw.party[0][legacyKeys[1]] = 'paladin'
    raw.party[0][legacyKeys[2]] = { paladin: 40 }
    raw.party[0][legacyKeys[3]] = [{ classId: 'paladin', xp: 5000, unlocked: true }]
    raw.party[0].subclass = 'wizard_evocation' // 戰士卻掛了法師子職業

    const migrated = migrate(raw)
    expect(migrated.schema).toBe(SAVE_SCHEMA)
    expect(SAVE_SCHEMA).toBe(20)
    const p0 = migrated.party[0] as unknown as Record<string, unknown>
    for (const k of legacyKeys) {
      expect(p0[k], `legacy key ${k} should be scrubbed`).toBeUndefined()
    }
    expect(migrated.party[0]!.subclass).toBeUndefined()

    // 合法本職 5E 子職業於遷移時完整保留
    const rawValid = JSON.parse(JSON.stringify(state))
    rawValid.schema = 19
    rawValid.party[0].subclass = 'fighter_battle_master'
    const migratedValid = migrate(rawValid)
    expect(migratedValid.party[0]!.subclass).toBe('fighter_battle_master')
  })
})

describe('Phase 2：12 職業核心機制被動（Trigger Hooks）全覆蓋', () => {
  it('1. 戰士【戰意】：擊敗敵人疊乘勝（每回合限 2 次），下次攻擊命中 +2、傷害 +20%', () => {
    const { state, hero, combat } = setupDuel('fighter', { enemies: [['giant_rat', 3]], seed: 100 })
    const foes = combat.combatants.filter((c) => c.side === 'enemy')
    for (const f of foes) {
      f.hp = 1
      f.armorDr = 0
      f.armorEvade = -10
      f.attrs.dex = 1
      if (hero.pos) f.pos = { x: hero.pos.x + 1, y: hero.pos.y }
    }
    hero.attrs.str = 20
    hero.baseMods.hit = 30
    hero.ap = 10
    hero.apMax = 10

    act(state, { type: 'attack', target: foes[0]!.id })
    expect(foes[0]!.hp).toBe(0)
    expect(hero.passiveState?.triumphStacks).toBe(1)
    expect(passiveBadgesOf(hero).some((b) => b.key === 'triumph')).toBe(true)

    // 消耗 1 層乘勝並擊殺第二隻 → 乘勝應帶命中 +2 且再獲 1 層（本回合已獲 2/2）
    act(state, { type: 'attack', target: foes[1]!.id })
    const entry = combat.timeline[combat.timeline.length - 1]!
    expect(entry.roll?.parts?.some((p) => p.label === '乘勝' && p.value === 2)).toBe(true)
    expect(foes[1]!.hp).toBe(0)
    expect(hero.passiveState?.triumphGainedTurn).toBe(2)

    // 同回合擊殺第 3 隻不再超額觸發
    const consumed = consumeTriumph(hero)
    expect(consumed).toEqual({ hitBonus: 2, dmgMult: 1.2 })
    act(state, { type: 'attack', target: foes[2]!.id })
    expect(hero.passiveState?.triumphGainedTurn).toBe(2)
    expect(hero.passiveState?.triumphStacks ?? 0).toBe(0)
  })

  it('2. 野蠻人【血怒沸騰】：血量 <60% 獲 1 層，每少 10% +1 層（上限 5 層，每層增傷 +10%、減傷 +8%）', () => {
    expect(calcBloodRageStacks(60, 100)).toBe(0)
    expect(calcBloodRageStacks(59, 100)).toBe(1)
    expect(calcBloodRageStacks(50, 100)).toBe(2)
    expect(calcBloodRageStacks(40, 100)).toBe(3)
    expect(calcBloodRageStacks(30, 100)).toBe(4)
    expect(calcBloodRageStacks(20, 100)).toBe(5)
    expect(calcBloodRageStacks(1, 100)).toBe(5)

    const { hero } = setupDuel('barbarian')
    hero.maxHp = 100
    hero.hp = 35
    syncBloodRage(hero)
    expect(hero.passiveState?.bloodRageStacks).toBe(3)
    expect(bloodRageOffenseBonus(hero)).toBeCloseTo(0.3, 5)
    expect(bloodRageDamageReduction(hero)).toBeCloseTo(0.24, 5)
    expect(offenseMult(hero, 'slashing')).toBeGreaterThanOrEqual(1.3)
    expect(defenseMult(hero, 'slashing')).toBeCloseTo(0.76, 2)
  })

  it('3. 聖騎士【聖誓懲戒】：開戰獲誓言；治療 35% 轉護盾；持護盾命中附帶 1d6 神聖傷', () => {
    const { state, hero, foe, combat } = setupDuel('paladin')
    expect(hero.passiveState?.oathActive).toBe(true)
    hero.hp = Math.max(1, hero.maxHp - 20)
    hero.tempHp = 0
    // 用聖療術治療自己
    act(state, { type: 'ability', ability: 'lay_on_hands', target: hero.id })
    expect(hero.tempHp).toBeGreaterThan(0)

    // 持護盾攻擊必中敵人 → 結算神聖附加傷
    foe.armorEvade = -10
    foe.attrs.dex = 1
    hero.attrs.str = 20
    hero.ap = hero.apMax
    act(state, { type: 'attack', target: foe.id })
    const last = combat.timeline[combat.timeline.length - 1]!
    expect(last.effects?.some((e) => e.type === 'damage' && e.element === '神聖')).toBe(true)
  })

  it('4. 遊俠【獵物弱點】：開戰獲弱點探知；命中帶 Debuff 敵人 50% 機率掛獵人標記（每目標每回合限 1 次）', () => {
    let triggered = 0
    let hitCount = 0
    for (let seed = 1; seed <= 40; seed++) {
      const { state, hero, foe, combat } = setupDuel('ranger', { seed })
      expect(hero.passiveState?.weaknessSenseActive).toBe(true)
      foe.statuses.push({ id: 'poisoned', turns: 2, source: hero.id })
      foe.armorEvade = -10
      foe.attrs.dex = 1
      hero.attrs.dex = 20
      hero.baseMods.hit = 30
      hero.ap = 10
      hero.apMax = 10
      foe.hp = 100
      foe.maxHp = 100
      if (hero.pos) foe.pos = { x: Math.min(11, hero.pos.x + 2), y: hero.pos.y }
      act(state, { type: 'attack', target: foe.id })
      const last = combat.timeline[combat.timeline.length - 1]!
      if (last.result === 'success' || last.result === 'critical') {
        hitCount++
        expect(hero.passiveState?.hunterMarkTargetsTurn).toContain(foe.id)
        if (foe.statuses.some((s) => s.id === 'hunter_mark')) triggered++
      }
    }
    expect(hitCount).toBeGreaterThan(25)
    expect(triggered).toBeGreaterThan(5)
    expect(triggered).toBeLessThan(hitCount)
  })

  it('5. 遊蕩者【致命破綻】：閾值 -1（受控/劣勢/夾擊/未行動再 -2）；暴擊回 1 AP 並掛流血（每回合限 2 次）', () => {
    const { combat, hero, foe } = setupDuel('rogue')
    // 目標尚未行動 → 合計閾值 -3
    const b1 = rogueCritBonus(combat, hero, foe, 'front', new Set())
    expect(b1.bonus).toBe(3)
    // 目標已行動且正面無異常 → 基礎閾值 -1
    combat.actedThisRound = [foe.id]
    const b2 = rogueCritBonus(combat, hero, foe, 'front', new Set())
    expect(b2.bonus).toBe(1)
    // 夾擊 → 再 -2 回到 3
    const b3 = rogueCritBonus(combat, hero, foe, 'back', new Set())
    expect(b3.bonus).toBe(3)

    // 找出會暴擊的 seed，驗證暴擊立刻回 1 AP 並掛 2 回合流血
    let tested = false
    for (let seed = 1; seed <= 30; seed++) {
      const { state, hero: h2, foe: f2, combat: c2 } = setupDuel('rogue', { seed })
      h2.baseMods.crit = 20
      h2.ap = 5
      h2.apMax = 6
      f2.hp = 100
      f2.maxHp = 100
      act(state, { type: 'attack', target: f2.id })
      const last = c2.timeline[c2.timeline.length - 1]!
      if (last.result === 'critical') {
        // 消耗 2 AP（5 -> 3），暴擊立刻回 1 AP → 剩 4 AP，並給目標掛 2 回合流血
        expect(h2.ap).toBe(4)
        expect(f2.statuses.some((s) => s.id === 'bleeding' && s.turns === 2)).toBe(true)
        expect(h2.passiveState?.critProcTurn).toBe(1)
        tested = true
        break
      }
    }
    expect(tested).toBe(true)
  })

  it('6. 武僧【行雲流水】：同回合命中 3 次觸發無視物理 DR 勁氣追擊，回合結束清零', () => {
    const { state, hero, foe, combat } = setupDuel('monk', { seed: 9 })
    foe.hp = 200
    foe.maxHp = 200
    foe.armorDr = 99
    foe.armorEvade = -10
    foe.attrs.dex = 1
    hero.attrs.dex = 20
    hero.ap = 10
    hero.apMax = 10

    act(state, { type: 'attack', target: foe.id })
    expect(hero.passiveState?.flowStacks).toBe(1)
    act(state, { type: 'attack', target: foe.id })
    expect(hero.passiveState?.flowStacks).toBe(2)
    const hpBefore3 = foe.hp
    act(state, { type: 'attack', target: foe.id })
    expect(hero.passiveState?.flowStacks).toBe(3)
    expect(hero.passiveState?.qiPursuitUsedTurn).toBe(true)
    // 雖然敵人物理護甲 DR 99，但勁氣追擊無視物理 DR，必然掉血！
    expect(foe.hp).toBeLessThan(hpBefore3)
    const last = combat.timeline[combat.timeline.length - 1]!
    expect(last.effects?.some((e) => e.text?.includes('勁氣追擊'))).toBe(true)

    act(state, { type: 'end_turn' })
    expect(hero.passiveState?.flowStacks).toBe(0)
  })

  it('7. 法師【奧術回響】：3/6 層免費激發同環數奧術飛彈（防遞迴），9 層歸零轉「奧術爆發」下個耗環法術必幸運一擊', () => {
    const { state, hero, foe, combat } = setupDuel('wizard', { level: 9, seed: 3 })
    const missile = abilities.magic_missile!

    // 驗證充能 1..9 狀態機精準流轉
    const logEff: { type: 'note'; target?: string; text?: string }[] = []
    for (let i = 1; i <= 2; i++) {
      expect(triggerOnCastSpell(hero, missile, 2, logEff, false).missileCircle).toBeUndefined()
    }
    expect(hero.passiveState?.arcaneCharges).toBe(2)
    // 第 3 次耗環法術（以 3 環施放）→ 立即激發 3 環奧術飛彈
    expect(triggerOnCastSpell(hero, missile, 3, logEff, false).missileCircle).toBe(3)
    expect(hero.passiveState?.arcaneCharges).toBe(3)
    // 回響本身（isEcho=true）不疊充能、不遞迴
    expect(triggerOnCastSpell(hero, missile, 3, logEff, true).missileCircle).toBeUndefined()
    expect(hero.passiveState?.arcaneCharges).toBe(3)

    // 4、5 層不觸發，6 層激發對應環數奧術飛彈
    expect(triggerOnCastSpell(hero, missile, 1, logEff, false).missileCircle).toBeUndefined()
    expect(triggerOnCastSpell(hero, missile, 1, logEff, false).missileCircle).toBeUndefined()
    expect(triggerOnCastSpell(hero, missile, 4, logEff, false).missileCircle).toBe(4)
    expect(hero.passiveState?.arcaneCharges).toBe(6)

    // 繼續累積到第 9 層 → 清零並轉為奧術爆發
    for (let i = 7; i <= 9; i++) {
      triggerOnCastSpell(hero, missile, 1, logEff, false)
    }
    expect(hero.passiveState?.arcaneCharges).toBe(0)
    expect(hero.passiveState?.arcaneBurstReady).toBe(true)
    expect(consumeArcaneBurst(hero, missile, false)).toBe(true)
    expect(hero.passiveState?.arcaneBurstReady).toBe(false)

    // 實戰驗證：充能 2 層時以 2 環施放法術 → 達 3 層自動免費激發 2 環「奧術飛彈・奧術回響」，不額外扣環位與 AP
    hero.passiveState!.arcaneCharges = 2
    hero.ap = 6
    hero.slots[1] = 3
    foe.hp = 200
    foe.maxHp = 200
    const lenBefore = combat.timeline.length
    act(state, { type: 'ability', ability: 'magic_missile', target: foe.id, circle: 2 })
    expect(hero.slots[1]).toBe(2)
    expect(hero.passiveState!.arcaneCharges).toBe(3)
    expect(combat.timeline.slice(lenBefore).some((e) => e.action.includes('魔法飛彈（2 環・升環・奧術回響）'))).toBe(true)
  })

  it('8. 牧師【神恩傳導】：治療連鎖回復最低血隊友 30%；上正面 Buff 淨化最低血隊友 1 負面（每回合限 1 次）', () => {
    const state = newGame({ name: '聖女', race: 'human', classId: 'cleric', seed: 12 })
    const ally = createPlayer('隊友甲', 'human', 'fighter')
    ally.id = 'ally_1'
    ally.isPlayer = false
    state.party.push(ally)
    const combat = startCombat(state, [['goblin', 1]])
    const cleric = combat.combatants.find((c) => c.id === 'pc')!
    const mate = combat.combatants.find((c) => c.id === 'ally_1')!
    cleric.initiative = 99
    combat.order = [cleric.id, mate.id, ...combat.combatants.filter((c) => c.side === 'enemy').map((c) => c.id)]
    combat.turn = 0
    cleric.ap = cleric.apMax
    cleric.hp = cleric.maxHp - 10
    mate.hp = 5
    const mateBefore = mate.hp

    act(state, { type: 'ability', ability: 'cure_wounds', target: cleric.id })
    expect(mate.hp).toBeGreaterThan(mateBefore)
    expect(cleric.passiveState?.graceUsedTurn).toBe(true)

    // 下一次測試：重置本回合限次，給隊友掛負面，牧師放正面 Buff（guidance）→ 自動淨化隊友 1 個負面
    cleric.passiveState!.graceUsedTurn = false
    cleric.ap = cleric.apMax
    cleric.usedTurn = {}
    mate.statuses.push({ id: 'poisoned', turns: 3, source: 'enemy' })
    act(state, { type: 'ability', ability: 'guidance', target: cleric.id })
    expect(mate.statuses.some((s) => s.id === 'poisoned')).toBe(false)
    expect(cleric.passiveState?.graceUsedTurn).toBe(true)
  })

  it('9. 德魯伊【自然蔓延】：目標已有 ≥2 負面再掛負面時提前引爆全部 DoT 且不扣回合數', () => {
    const { state, hero, foe, combat } = setupDuel('druid', { seed: 15 })
    foe.hp = 120
    foe.maxHp = 120
    foe.statuses.push({ id: 'poisoned', turns: 3, source: hero.id })
    foe.statuses.push({ id: 'burning', turns: 4, source: hero.id })
    // 降低敵人豁免確保 entangle 上去觸發
    foe.attrs.str = 1
    foe.attrs.dex = 1
    hero.attrs.fai = 22
    const hpBefore = foe.hp
    // 確保 entangle 在手並施放
    if (!hero.abilities.includes('entangle')) hero.abilities.push('entangle')
    act(state, { type: 'ability', ability: 'entangle', target: foe.id })
    expect(foe.hp).toBeLessThan(hpBefore)
    // 驗證 DoT 回合數完全未被扣除
    expect(foe.statuses.find((s) => s.id === 'poisoned')?.turns).toBe(3)
    expect(foe.statuses.find((s) => s.id === 'burning')?.turns).toBe(4)
    expect(combat.timeline.some((t) => t.effects?.some((e) => e.text?.includes('自然蔓延')))).toBe(true)
  })

  it('10. 吟遊詩人【命運協奏】：開戰獲音符；低骰 2–6 失敗補 +1d6 翻盤回 1 AP；大失敗 (1) 無效', () => {
    const { combat, hero } = setupDuel('bard', { seed: 21 })
    expect(hero.passiveState?.fateNotes).toBe(1)
    hero.ap = 2
    hero.apMax = 5

    const dummyHost = {
      isActive: (c: typeof hero) => c.hp > 0,
      isDying: () => false,
      controls: () => new Set<string>(),
      rollDice: () => 5,
      inflict: () => true,
      dealDamage: () => 0,
      heal: () => 0,
      pushLog: () => {},
    }

    // 自然 1（大失敗）必須無效且不扣音符
    const fumble = tryBardFateRescue(combat, new Rng(1), hero, 1, 5, 10, dummyHost)
    expect(fumble.triggered).toBe(false)
    expect(hero.passiveState?.fateNotes).toBe(1)

    // 原始骰 4、總值 8 < DC 12，追加 +5 → 13 >= 12 翻盤成功，扣 1 音符並回 1 AP
    const rescued = tryBardFateRescue(combat, new Rng(1), hero, 4, 8, 12, dummyHost)
    expect(rescued.triggered).toBe(true)
    expect(rescued.rescued).toBe(true)
    expect(hero.passiveState?.fateNotes).toBe(0)
    expect(hero.ap).toBe(3)
  })

  it('11. 武夫【剛柔破勢】：防禦／普攻／戰技交替進入破勢，無視 100% 物理 DR 並掛震盪（暴擊倒地）', () => {
    const { state, hero, foe } = setupDuel('wufu', { seed: 8 })
    foe.hp = 100
    foe.maxHp = 100
    foe.armorDr = 50
    foe.armorEvade = -10
    foe.attrs.dex = 1
    hero.attrs.str = 20
    hero.ap = 8
    hero.apMax = 8

    // 先防禦（非攻擊動作）→ 下次普攻觸發破勢
    act(state, { type: 'defend' })
    expect(isWufuPoiseTriggered(hero, 'attack')).toBe(true)
    const hpBefore = foe.hp
    act(state, { type: 'attack', target: foe.id })
    // 即使敵人物理 DR 50，破勢無視 100% 物理 DR 必扣血且掛震盪或倒地
    expect(foe.hp).toBeLessThan(hpBefore)
    expect(foe.statuses.some((s) => s.id === 'concussed' || s.id === 'prone')).toBe(true)

    // 驗證動作交替判定（普攻 -> 戰技可觸發，普攻 -> 普攻不觸發）
    hero.passiveState!.poiseUsedTurn = false
    recordWufuAction(hero, 'attack')
    expect(isWufuPoiseTriggered(hero, 'attack')).toBe(false)
    expect(isWufuPoiseTriggered(hero, 'skill')).toBe(true)
  })

  it('12. 仙術師【五行相生】：傷害屬性異於上次時 +20% 傷害並凝御劍劍意（基礎上限 3；御劍劍修開戰 2 道、上限 4），與 5E 衍生子職業同時生效', () => {
    // 基礎仙術師（未覺醒子職業）：開戰 0 道劍意、上限 3 道
    const { hero: baseHero } = setupDuel('xianshi')
    const baseEff: { type: 'note'; target?: string; text?: string }[] = []
    expect(applyXianshiShift(baseHero, 'fire', baseEff)).toMatchObject({ mult: 1, shifted: false })
    expect(baseHero.passiveState?.swordIntent ?? 0).toBe(0)
    expect(applyXianshiShift(baseHero, 'fire', baseEff)).toMatchObject({ mult: 1, shifted: false })
    expect(applyXianshiShift(baseHero, 'lightning', baseEff)).toMatchObject({ mult: 1.2, shifted: true })
    expect(baseHero.passiveState?.swordIntent).toBe(1)
    expect(applyXianshiShift(baseHero, 'piercing', baseEff).mult).toBe(1.2)
    expect(applyXianshiShift(baseHero, 'cold', baseEff).mult).toBe(1.2)
    expect(applyXianshiShift(baseHero, 'force', baseEff).mult).toBe(1.2)
    expect(baseHero.passiveState?.swordIntent).toBe(3)

    // 御劍劍修（Lv.5 養劍葫）：開戰自帶 2 道劍意、上限提升至 4 道
    const { hero } = setupDuel('xianshi', { subclass: 'xianshi_jianxiu' })
    expect(hero.classId).toBe('xianshi')
    expect(hero.subclass).toBe('xianshi_jianxiu')
    const eff: { type: 'note'; target?: string; text?: string }[] = []

    // 第一次火焰傷害：建立記錄，不觸發相生，保留開戰 2 道養劍葫劍意
    expect(applyXianshiShift(hero, 'fire', eff).mult).toBe(1)
    expect(hero.passiveState?.swordIntent).toBe(2)
    // 同屬性再打火焰：不觸發
    expect(applyXianshiShift(hero, 'fire', eff).mult).toBe(1)
    // 切換雷鳴 → 觸發相生 +20% 並凝 1 道劍意（2 -> 3）
    expect(applyXianshiShift(hero, 'lightning', eff).mult).toBe(1.2)
    expect(hero.passiveState?.swordIntent).toBe(3)
    // 再切物理、寒冰、奧術 → 御劍劍修劍意上限封頂 4 道
    expect(applyXianshiShift(hero, 'piercing', eff).mult).toBe(1.2)
    expect(applyXianshiShift(hero, 'cold', eff).mult).toBe(1.2)
    expect(applyXianshiShift(hero, 'force', eff).mult).toBe(1.2)
    expect(hero.passiveState?.swordIntent).toBe(4)
    expect(passiveBadgesOf(hero).some((b) => b.key === 'sword_intent')).toBe(true)
  })
})

describe('Polish Squad C 回歸驗證：NPC 攜帶優先權 / 導師目錄過濾 / 自定義攜帶上限 / 非戰鬥秘籍防護', () => {
  it('createNpc() Lv.11 全 24 子職業（72 項 sc_*）全部優先攜帶於 c.loadout，零誤放板凳', () => {
    let totalSc = 0
    for (const classId of Object.keys(combatClasses)) {
      for (const sub of listSubclassesForClass(classId)) {
        const npc = createNpc({
          id: `npc_lv11_${sub.id}`,
          name: `測試_${sub.name}`,
          race: 'human',
          class: classId,
          subclass: sub.id,
          level: 11,
          location: 'soriel',
          hire_cc: 0,
          personality: 'test',
        }, new Rng(777))
        const caps = loadoutCapsOf(npc)
        const expectedSc = unlockedSubclassMilestones(npc).flatMap((m) => m.grantAbilities ?? [])
        expect(expectedSc.length, `${sub.id} should unlock 3 sc_* by Lv.11`).toBe(3)
        expect(npc.loadout, `${sub.id} should populate loadout`).toBeDefined()
        expect(npc.loadout!.length, `${sub.id} loadout within cap`).toBeLessThanOrEqual(caps.main)
        expect(new Set(npc.loadout!).size, `${sub.id} loadout unique`).toBe(npc.loadout!.length)
        for (const scId of expectedSc) {
          expect(npc.loadout!, `${sub.id} Lv.11 NPC must carry ${scId} in loadout`).toContain(scId)
          totalSc++
        }
      }
    }
    expect(totalSc).toBe(72)
  })

  it('mentorCatalogFor() 與 mentorLearnBlocked() 隱藏未領悟的免費子職業里程碑技能（sc_*）', () => {
    const state = newGame({ name: '低等戰士', race: 'human', classId: 'fighter', seed: 101 })
    const pc = pcOf(state)
    pc.level = 3
    state.money_cc = 10_000
    chooseSubclass(state, pc.id, 'fighter_battle_master')

    const catalog = mentorCatalogFor(state, pc)
    // Lv.7 / Lv.11 自動免費授予的 sc_bm_* 不得作為付費鎖定商品出現在導師目錄
    expect(catalog.some((o) => o.ability.id === 'sc_bm_lunging_feint')).toBe(false)
    expect(catalog.some((o) => o.ability.id === 'sc_bm_grand_tactician')).toBe(false)
    expect(mentorLearnBlocked(state, pc, abilities.sc_bm_lunging_feint!)).toContain('自動免費領悟')
  })

  it('gainXp(c, xp, rng, state) 升級解鎖 Lv.7/11 子職業技時尊重自定義 state.options.skillLoadout 上限', () => {
    const state = newGame({ name: '高上限戰士', race: 'human', classId: 'fighter', seed: 202 })
    state.options = { ...(state.options ?? { defeatLoot: 'half' }), skillLoadout: 6 }
    const pc = pcOf(state)
    pc.level = 6
    chooseSubclass(state, pc.id, 'fighter_battle_master')
    // 預先填入 5 個主技能（高於預設上限 4，但小於自定義上限 6）
    const extraMain = Object.values(abilities)
      .filter((a) => a.classes.includes('fighter') && !a.subclasses?.length && a.type === 'skill' && !pc.abilities.includes(a.id))
      .slice(0, 3)
      .map((a) => a.id)
    pc.abilities.push(...extraMain)
    pc.loadout = pc.abilities.filter((id) => abilities[id]?.type !== 'cantrip').slice(0, 5)
    expect(pc.loadout.length).toBe(5)

    // 升到 Lv.7 觸發自動授予 sc_bm_lunging_feint：因為自定義上限為 6，應直接帶上（5 -> 6）而不被截斷到 4
    gainXp(pc, xpToNext(6), new Rng(202), true, state)
    expect(pc.level).toBe(7)
    expect(pc.loadout).toContain('sc_bm_lunging_feint')
    expect(pc.loadout.length).toBe(6)
  })

  it('非戰鬥人員（noncombatant / captive）無法透過 learnAbility、nextBookAbility 或戲法秘籍習得戲法', () => {
    const state = newGame({ name: '主角', race: 'human', classId: 'fighter', seed: 303 })
    const commoner = createNpc({
      id: 'npc_commoner_test',
      name: '普通村民',
      race: 'human',
      class: 'noncombatant',
      level: 5,
      location: 'soriel',
      hire_cc: 0,
      personality: 'peaceful',
    }, new Rng(303))
    state.party.push(commoner)

    const tomeName = cantripTomeName('fire_bolt')
    addItem(state.inventory, tomeName, 1)

    expect(() => learnAbility(commoner, 'fire_bolt')).toThrow('非戰鬥人員')
    expect(nextBookAbility(commoner, ['fire_bolt']).ability).toBeUndefined()
    expect(nextBookAbility(commoner, ['fire_bolt']).reason).toContain('非戰鬥人員')
    expect(() => useItem(state, tomeName, commoner.id)).toThrow('非戰鬥人員')
    expect(commoner.abilities).not.toContain('fire_bolt')
    expect(state.inventory.some((i) => i.name === tomeName)).toBe(true)
  })
})

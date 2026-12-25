// Phase 2 專項回歸測試：戰鬥觸發器引擎（12 職業核心機制被動）+ 主／副職業骨架 A
import { describe, expect, it } from 'vitest'
import { act, defenseMult, finishCombat, offenseMult, passiveBadgesOf, startCombat } from '@/engine/combat'
import {
  applyXianshiShift, bloodRageDamageReduction, bloodRageOffenseBonus, calcBloodRageStacks,
  consumeArcaneBurst, consumeTriumph, isWufuPoiseTriggered, recordWufuAction, rogueCritBonus,
  syncBloodRage, triggerOnCastSpell, tryBardFateRescue,
} from '@/engine/combatTriggers'
import { abilities, classPassives, combatClasses, subClassRules } from '@/engine/data'
import { applyEffects } from '@/engine/effects'
import { pcOf } from '@/engine/party'
import { Rng } from '@/engine/rng'
import { migrate, newGame, SAVE_SCHEMA } from '@/engine/state'
import { baseReport } from '@/engine/town'
import {
  activePassiveClasses, canLearnAbilityByClass, equipSubClass, unlockSubClass, unlockSubClassBlocked,
} from '@/engine/subclasses'
import { abilityQuality, createPlayer, slotsLeft } from '@/engine/character'
import type { Report } from '@/engine/types'

function setupDuel(classId: string, opts: { subClass?: string; level?: number; seed?: number; enemies?: [string, number][] } = {}) {
  const state = newGame({ name: '測試者', race: 'human', classId, seed: opts.seed ?? 42 })
  const pc = pcOf(state)
  pc.level = opts.level ?? 5
  state.money_cc = 2000
  if (opts.subClass) {
    unlockSubClass(state, pc.id, opts.subClass, { free: true, ignoreLevel: true })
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

describe('Phase 2：主／副職業骨架 A', () => {
  it('全部 12 個戰鬥職業皆配置獨立核心機制被動', () => {
    const ids = Object.keys(combatClasses)
    expect(ids.length).toBeGreaterThanOrEqual(12)
    for (const id of ids) {
      expect(classPassives[id], `missing passive for ${id}`).toBeDefined()
      expect(classPassives[id]!.name.length).toBeGreaterThan(0)
    }
  })

  it('解鎖副職業：檢查等級／金幣／不可重複主職、自動授予基礎技能、非戰鬥可自由切換', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 10 })
    const pc = pcOf(state)
    expect(unlockSubClassBlocked(state, pc.id, 'fighter')).toContain('主職業')
    expect(unlockSubClassBlocked(state, pc.id, 'wizard')).toContain(`Lv.${subClassRules.min_level}`)

    pc.level = 5
    state.money_cc = 50
    expect(unlockSubClassBlocked(state, pc.id, 'wizard')).toContain('費用不足')

    state.money_cc = 1000
    unlockSubClass(state, pc.id, 'wizard')
    expect(state.money_cc).toBe(1000 - subClassRules.unlock_cost_cc)
    expect(pc.unlockedSubClasses).toEqual(['wizard'])
    expect(pc.activeSubClass).toBe('wizard')
    expect(pc.abilities).toContain('magic_missile')
    expect(activePassiveClasses(pc)).toEqual(['fighter', 'wizard'])
    // 非施法主職帶施法副職可獲得 1–2 環副職輔助環位
    expect(slotsLeft(pc).length).toBeGreaterThanOrEqual(2)

    // 再解鎖第二個副職並非戰鬥自由切換
    unlockSubClass(state, pc.id, 'rogue', { autoEquip: false })
    expect(pc.activeSubClass).toBe('wizard')
    equipSubClass(state, pc.id, 'rogue')
    expect(pc.activeSubClass).toBe('rogue')
    expect(activePassiveClasses(pc)).toEqual(['fighter', 'rogue'])

    // 卸下副職
    equipSubClass(state, pc.id, null)
    expect(pc.activeSubClass).toBeUndefined()
    expect(activePassiveClasses(pc)).toEqual(['fighter'])
  })

  it('副職業技能學習品質紅線：允許 epic 以下，嚴禁透過副職學習 legendary / mythic', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 11 })
    const pc = pcOf(state)
    pc.level = 15
    unlockSubClass(state, pc.id, 'wizard', { free: true })

    // 找出法師的 epic 以下技能與傳說（legendary）法術
    const wizardSpells = Object.values(abilities).filter((a) => a.classes.includes('wizard') && !a.classes.includes('fighter'))
    const lowOrEpic = wizardSpells.find((a) => abilityQuality(a) !== 'legendary' && abilityQuality(a) !== 'mythic')!
    const legendary = wizardSpells.find((a) => abilityQuality(a) === 'legendary')!
    expect(lowOrEpic).toBeDefined()
    expect(legendary).toBeDefined()

    expect(canLearnAbilityByClass(pc, lowOrEpic).ok).toBe(true)
    const blocked = canLearnAbilityByClass(pc, legendary)
    expect(blocked.ok).toBe(false)
    expect(blocked.reason).toContain('史詩')

    // 神話（mythic）品質同樣禁止透過副職學習，但主職允許
    const mythicFake = { ...legendary, quality: 'mythic' as const }
    expect(canLearnAbilityByClass(pc, mythicFake).ok).toBe(false)
    expect(canLearnAbilityByClass(pc, { ...mythicFake, classes: ['fighter'] }).ok).toBe(true)

    // 透過事件 ability 嘗試偷學副職傳說技同樣被擋下
    const report = baseReport(state, 'action', 0)
    const notes = applyEffects(state, report, [{ type: 'ability', ability: legendary.id }])
    expect(pc.abilities).not.toContain(legendary.id)
    expect(notes.some((n) => n.includes('史詩'))).toBe(true)
  })

  it('戰後副職業自動累積獨立熟練度，且 SAVE_SCHEMA 16 安全清洗異常副職欄位', () => {
    const { state, pc, combat, foe } = setupDuel('fighter', { subClass: 'paladin', level: 5 })
    foe.hp = 1
    combat.status = 'victory'
    finishCombat(state)
    expect(pc.subClassMastery?.paladin).toBe(subClassRules.mastery_per_victory)

    // 測試舊檔遷移清洗非法副職資料
    const raw = JSON.parse(JSON.stringify(state))
    raw.schema = 15
    raw.party[0].unlockedSubClasses = ['fighter', 'paladin', 'paladin', 'noncombatant', 'bogus']
    raw.party[0].activeSubClass = 'fighter'
    const migrated = migrate(raw)
    expect(migrated.schema).toBe(SAVE_SCHEMA)
    expect(migrated.party[0]!.unlockedSubClasses).toEqual(['paladin'])
    expect(migrated.party[0]!.activeSubClass).toBeUndefined()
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

  it('12. 仙術師【五行相生】：傷害屬性異於上次時 +20% 傷害並凝御劍劍意（上限 3），雙核心混搭同時生效', () => {
    const { hero } = setupDuel('xianshi', { subClass: 'fighter' })
    expect(hero.classId).toBe('xianshi')
    expect(hero.subClass).toBe('fighter')
    const eff: { type: 'note'; target?: string; text?: string }[] = []

    // 第一次火焰傷害：建立記錄，不觸發相生
    expect(applyXianshiShift(hero, 'fire', eff)).toBe(1)
    expect(hero.passiveState?.swordIntent ?? 0).toBe(0)
    // 同屬性再打火焰：不觸發
    expect(applyXianshiShift(hero, 'fire', eff)).toBe(1)
    // 切換雷鳴 → 觸發相生 +20% 並凝 1 道劍意
    expect(applyXianshiShift(hero, 'lightning', eff)).toBe(1.2)
    expect(hero.passiveState?.swordIntent).toBe(1)
    // 再切物理、寒冰、奧術 → 劍意上限封頂 3 道
    expect(applyXianshiShift(hero, 'piercing', eff)).toBe(1.2)
    expect(applyXianshiShift(hero, 'cold', eff)).toBe(1.2)
    expect(applyXianshiShift(hero, 'force', eff)).toBe(1.2)
    expect(hero.passiveState?.swordIntent).toBe(3)
    expect(passiveBadgesOf(hero).some((b) => b.key === 'sword_intent')).toBe(true)
  })
})

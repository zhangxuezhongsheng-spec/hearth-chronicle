import { describe, expect, it } from 'vitest'
import {
  abilityApCost, act, combatant, currentActor, defenseMult, isFriendlyFireAoe, modsOf, offenseMult, previewAoeCells, startCombat,
  type Combatant, type CombatState,
} from '@/engine/combat'
import { attrsOf, createPlayer, gearAffinities, luckyThreshold, maxHpFor, recalc } from '@/engine/character'
import { abilities, enemies, statuses, subclasses } from '@/engine/data'
import { chooseSubclass, grantSubclassMilestoneAbilities, unlockedSubclassMilestones } from '@/engine/subclasses'
import {
  calcBloodRageStacks, grantBonusAp, grantTempShield, syncBloodRage,
} from '@/engine/combatTriggers'
import {
  bardMaxNotes, paladinHealShieldRatio, subclassAttackAttr, subclassSaveDcBonus, subclassStaticMods,
  xianshiMaxSwordIntent,
} from '@/engine/subclassTriggers'
import { newGame } from '@/engine/state'
import type { Character, GameState } from '@/engine/types'

// ============================================================================
// 測試輔助工具（全部直接驅動真實戰鬥引擎，絕不 mock 規則）
// ============================================================================

interface SetupOpts {
  classId: string
  subclassId: string
  level?: number
  seed?: number
  attrs?: Partial<Record<'str' | 'dex' | 'int' | 'fai' | 'cha', number>>
  allies?: { id: string; classId: string; subclassId?: string; level?: number; hpRatio?: number }[]
  enemies?: [string, number][]
  weapon?: string
  armor?: string
  extraAbilities?: string[]
  deploy?: boolean
}

function makeChar(
  id: string,
  name: string,
  classId: string,
  level: number,
  subclassId?: string,
  attrs?: Partial<Record<'str' | 'dex' | 'int' | 'fai' | 'cha', number>>,
): Character {
  const c = createPlayer(name, 'human', classId)
  c.id = id
  c.isPlayer = id === 'pc'
  c.level = level
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined) c.attrs[k as keyof typeof c.attrs] = v
    }
  }
  if (subclassId) {
    c.subclass = subclassId
    grantSubclassMilestoneAbilities(c)
  }
  recalc(c)
  c.hp = c.maxHp
  return c
}

function setupBattle(opts: SetupOpts): { state: GameState; combat: CombatState; pc: Combatant; foes: Combatant[]; allies: Combatant[] } {
  const level = opts.level ?? 15
  const state = newGame({ name: '主角', race: 'human', classId: opts.classId, seed: opts.seed ?? 42 })
  const pcChar = state.party[0]!
  pcChar.level = level
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) {
      if (v !== undefined) pcChar.attrs[k as keyof typeof pcChar.attrs] = v
    }
  }
  if (opts.weapon) pcChar.weapon = opts.weapon
  if (opts.armor) pcChar.armor = opts.armor
  if (level >= 3) {
    chooseSubclass(state, pcChar.id, opts.subclassId)
  }
  if (opts.extraAbilities) {
    for (const ab of opts.extraAbilities) {
      if (!pcChar.abilities.includes(ab)) pcChar.abilities.push(ab)
      if (pcChar.loadout && !pcChar.loadout.includes(ab)) pcChar.loadout.push(ab)
    }
  }
  recalc(pcChar)
  pcChar.hp = pcChar.maxHp

  for (const a of opts.allies ?? []) {
    const ch = makeChar(a.id, `隊友_${a.id}`, a.classId, a.level ?? level, a.subclassId)
    if (a.hpRatio !== undefined) ch.hp = Math.max(1, Math.round(ch.maxHp * a.hpRatio))
    state.party.push(ch)
  }

  startCombat(state, opts.enemies ?? [['goblin', 2]], { deploy: opts.deploy ?? false, tactical: true })
  const combat = state.combat!
  // 確保測試地格全部為平坦可通行的 ground（高度 0），避免隨機地形／高低差干擾機制測試
  if (combat.grid) {
    combat.grid.tiles.fill('ground')
    if (combat.grid.elevations) combat.grid.elevations.fill(0)
    if (combat.grid.rampDirs) combat.grid.rampDirs.fill(null)
  }
  const pc = combatant(combat, 'pc')
  // 確保所有已學會的子職業與指定技能皆在戰鬥可用清單內（避免被預設攜帶槽上限截斷）
  for (const abId of [...(pcChar.subclassGrantedAbilities ?? []), ...(opts.extraAbilities ?? [])]) {
    if (!pc.abilities.includes(abId)) pc.abilities.push(abId)
  }
  const allies = combat.combatants.filter((c) => c.side === 'party' && c.id !== 'pc')
  const foes = combat.combatants.filter((c) => c.side === 'enemy')

  // 預設把參戰者放到乾淨且明確的座標（兩名敵人皆貼鄰 pc，避免近戰射程不足）
  pc.pos = { x: 4, y: 3 }
  pc.facing = 'E'
  allies.forEach((al, idx) => {
    al.pos = { x: 3, y: Math.min(combat.grid ? combat.grid.height - 1 : 6, 3 + idx) }
    al.facing = 'E'
  })
  foes.forEach((f, idx) => {
    f.pos = idx === 0 ? { x: 5, y: 3 } : { x: 4, y: Math.max(0, 3 - idx) }
    f.facing = 'W'
    f.maxHp = Math.max(f.maxHp, 300)
    f.hp = f.maxHp
    f.armorEvade = 0
    f.attrs.dex = 10
    f.baseInitiative = 10 - idx
    f.initiative = f.baseInitiative
    f.ai = { ...(f.ai ?? {}), never_flee: true }
  })
  pc.baseInitiative = 50
  pc.initiative = 50
  allies.forEach((al, idx) => {
    al.baseInitiative = 40 - idx
    al.initiative = al.baseInitiative
  })

  // 把當前行動順位固定為 pc -> allies -> foes（保留 round=1 與開戰觸發狀態）
  if (!opts.deploy) {
    combat.order = ['pc', ...allies.map((a) => a.id), ...foes.map((f) => f.id)]
    combat.turn = 0
    combat.actedThisRound = []
  }

  return { state, combat, pc, foes, allies }
}

/** 讓敵方變得容易命中（但仍走真實 attackRoll） */
function makeEasyTarget(foe: Combatant) {
  foe.attrs.dex = 6
  foe.armorEvade = 0
  foe.baseMods.evade = -20
}

/** 讓目標極難被命中（用於穩定測試 onMiss） */
function makeUnhittableTarget(foe: Combatant) {
  foe.baseMods.evade = 100
}

/** 把主角設成高命中（確保非 1 即命中） */
function makeSureHit(actor: Combatant) {
  actor.baseMods.hit = (actor.baseMods.hit ?? 0) + 40
}

/** 尋找可讓第一次 d20 擲出特定自然骰範圍的 seed（真 RNG，不篡改引擎） */
function timelineNotes(combat: CombatState, since = 0): string[] {
  return combat.timeline.slice(since).flatMap((e) => (e.effects ?? []).filter((ef) => ef.type === 'note').map((ef) => ef.text ?? ''))
}

function timelineEffects(combat: CombatState, since = 0) {
  return combat.timeline.slice(since).flatMap((e) => e.effects ?? [])
}

function makeCurrent(combat: CombatState, id: string): Combatant {
  combat.turn = combat.order.indexOf(id)
  return combatant(combat, id)
}

// ============================================================================
// 1. 靜態完整性與 72 個 sc_* 子職業專屬能力實戰執行測試
// ============================================================================

describe('5E Subclass Data Integrity & All 72 sc_* Abilities Real Execution', () => {
  it('defines exactly 24 subclasses × 4 milestones (96 passives) and 72 sc_* abilities', () => {
    const subclassList = Object.values(subclasses)
    expect(subclassList.length).toBe(24)
    let milestoneCount = 0
    const scIds = new Set<string>()
    for (const sub of subclassList) {
      expect(sub.milestones.map((m) => m.level)).toEqual([3, 7, 11, 15])
      milestoneCount += sub.milestones.length
      for (const m of sub.milestones) {
        for (const abId of m.grantAbilities ?? []) {
          scIds.add(abId)
          const a = abilities[abId]
          expect(a, `Missing ability ${abId}`).toBeDefined()
          expect(a!.classes).toContain(sub.parentClass)
          expect(a!.subclasses).toContain(sub.id)
          for (const ap of a!.apply ?? []) {
            expect(statuses[ap.status], `${abId} -> unknown status ${ap.status}`).toBeDefined()
          }
        }
      }
    }
    expect(milestoneCount).toBe(96)
    expect(scIds.size).toBe(72)
  })

  it('executes every single one of the 72 sc_* abilities in live combat without error', () => {
    const allSc = Object.values(abilities).filter((a) => a.id.startsWith('sc_'))
    expect(allSc.length).toBe(72)

    for (const ab of allSc) {
      const subId = ab.subclasses![0]!
      const clsId = ab.classes[0]!
      const { state, combat, pc, foes, allies } = setupBattle({
        classId: clsId,
        subclassId: subId,
        level: 15,
        seed: 101,
        allies: [{ id: 'ally1', classId: 'fighter', level: 15, hpRatio: 0.5 }],
        enemies: [['goblin', 2]],
      })
      // 裝備符合近戰/遠程需求的武器，避免射程不匹配
      if (ab.range && ab.range >= 5 && ab.damage?.some((d) => d.weapon)) {
        pc.weapon = { ...pc.weapon, range: 6 }
      }
      pc.ap = 9
      pc.apMax = 9
      pc.slots = pc.slotMax.map((x) => Math.max(x, 4))
      if (!pc.abilities.includes(ab.id)) pc.abilities.push(ab.id)
      // 對於 charge/leap/teleport 需要適當距離
      if (ab.move?.kind === 'charge' || ab.move?.kind === 'leap') {
        pc.pos = { x: 2, y: 3 }
        foes[0]!.pos = { x: 5, y: 3 }
        foes[1]!.pos = { x: 6, y: 3 }
      } else {
        pc.pos = { x: 4, y: 3 }
        foes[0]!.pos = { x: 5, y: 3 }
        foes[1]!.pos = { x: 5, y: 4 }
      }
      allies[0]!.pos = { x: 2, y: 4 }
      makeEasyTarget(foes[0]!)
      makeEasyTarget(foes[1]!)
      makeSureHit(pc)

      const beforeLen = combat.timeline.length
      const targetId = ab.target === 'ally' || ab.target === 'ally_or_downed'
        ? allies[0]!.id
        : ab.target === 'enemy'
          ? foes[0]!.id
          : undefined
      const tile = ab.move?.kind === 'teleport'
        ? { x: 6, y: 3 }
        : ab.aoe
          ? (ab.aoe.shape === 'self_area' ? pc.pos : foes[0]!.pos)
          : undefined

      expect(() => {
        act(state, { type: 'ability', ability: ab.id, ...(targetId ? { target: targetId } : {}), ...(tile ? { tile } : {}) })
      }, `Ability ${ab.id} (${ab.name}) threw during live combat`).not.toThrow()

      expect(combat.timeline.length, `Ability ${ab.id} should log timeline entry`).toBeGreaterThan(beforeLen)
    }
  })
})

// ============================================================================
// 2. 24 子職業 × 96 里程碑被動逐一實戰功能驗證
// ============================================================================

describe('1. Fighter · Battle Master (fighter_battle_master)', () => {
  it('Lv.3/11 superiority dice pool (4 d8 -> 5 d10 at Lv.11), exposed on hit (perTurn 1), Lv.7 ally aided + hit bonus vs debuffed', () => {
    // Lv.3: 4 枚 1d8
    const b3 = setupBattle({ classId: 'fighter', subclassId: 'fighter_battle_master', level: 3, enemies: [['goblin', 1]] })
    expect(b3.pc.passiveState?.subState?.bmDice).toBe(4)
    expect(b3.pc.passiveState?.subState?.bmDie).toBe('1d8')

    // Lv.11: 5 枚 1d10 + Lv.7 隊友獲得援助 + 命中破綻每回合限 1 次
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'fighter',
      subclassId: 'fighter_battle_master',
      level: 11,
      allies: [{ id: 'a1', classId: 'rogue', level: 11 }],
      enemies: [['goblin', 1]],
    })
    expect(pc.passiveState?.subState?.bmDice).toBe(5)
    expect(pc.passiveState?.subState?.bmDie).toBe('1d10')

    allies[0]!.pos = { x: 5, y: 4 } // 距目標 foes[0] (5,3) 僅 1 格
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.ap = 9

    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.passiveState?.subState?.bmDice).toBe(4)
    expect(foes[0]!.statuses.some((s) => s.id === 'exposed')).toBe(true)
    expect(allies[0]!.statuses.some((s) => s.id === 'aided')).toBe(true)

    // 同回合第二次攻擊：perTurn: 1，不再扣戰術骰；且因目標已有破綻負面，享 Lv.7 洞悉陣型 +2 命中
    const t1 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.passiveState?.subState?.bmDice).toBe(4)
    const secondRoll = combat.timeline.slice(t1).find((e) => e.actor === 'pc' && e.roll)?.roll
    expect(secondRoll?.parts?.some((p) => p.label.includes('洞悉陣型') && p.value === 2)).toBe(true)
    expect(timelineNotes(combat, t0).some((n) => n.includes('戰術優勢骰'))).toBe(true)
  })

  it('Lv.11 kill recovers 1 die + 1 AP (perTurn 1) and Lv.15 0-die regen + ignore physical DR on die spend', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'fighter',
      subclassId: 'fighter_battle_master',
      level: 15,
      enemies: [['goblin', 2]],
    })
    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    makeSureHit(pc)
    foes[0]!.armorDr = 100 // 超高物理減傷，驗證 Lv.15 無視物理 DR
    foes[0]!.hp = 100
    foes[1]!.hp = 1 // 殘血供擊殺回骰回 AP
    pc.ap = 6

    // 第 1 擊（有戰術骰）：應無視 100 物理 DR 造成正傷害
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const dmg1 = timelineEffects(combat, t0).filter((e) => e.type === 'damage' && e.target === foes[0]!.id)
    expect(dmg1.some((e) => (e.amount ?? 0) > 0 && e.damageBreakdown?.ignoredPhysicalDr)).toBe(true)
    expect(pc.passiveState?.subState?.bmDice).toBe(4)

    // 擊殺 foes[1] -> Lv.11 回復 1 枚戰術骰（回到 5）與 +1 AP（perTurn 1）
    const apBeforeKill = pc.ap
    act(state, { type: 'attack', target: foes[1]!.id })
    expect(pc.passiveState?.subState?.bmDice).toBe(5)
    // 普攻花 2 AP，擊殺回 1 AP => 淨 -1 AP
    expect(pc.ap).toBe(apBeforeKill - 2 + 1)

    // 把戰術骰歸零並結束回合 -> 下回合開始 Lv.15 自動補回 1 枚
    pc.passiveState!.subState!.bmDice = 0
    foes[0]!.ap = 0 // 防止敵方打死主角
    act(state, { type: 'end_turn' })
    expect(pc.passiveState?.subState?.bmDice).toBeGreaterThanOrEqual(1)
  })
})

describe('2. Fighter · Champion (fighter_champion)', () => {
  it('Lv.3/15 crit -1/-2, Lv.7 move +1 / save +1 / init +2, Lv.3/7/11 onCrit effects, Lv.15 low-HP regen, and critFloor >= 15', () => {
    // 驗證 Lv.3 & Lv.15 靜態面板 + 暴擊下限 >= 15
    const { state, combat, pc, foes } = setupBattle({
      classId: 'fighter',
      subclassId: 'fighter_champion',
      level: 15,
      attrs: { str: 18, dex: 30, cha: 30, fai: 14, int: 10 },
      enemies: [['goblin', 1]],
    })
    expect(modsOf(pc, combat).crit).toBeGreaterThanOrEqual(2)
    expect(modsOf(pc, combat).save).toBeGreaterThanOrEqual(1)
    expect(modsOf(pc, combat).initiative).toBeGreaterThanOrEqual(2)
    expect(subclassStaticMods(combat, pc).moveBonus).toBe(1)

    // 即使 DEX=30, CHA=30 (attr_floor 16) + Champion crit +2 (=14 raw), 常態暴擊閾值仍必須 >= 15!
    // 找一個自然骰剛好為 14 的測試：不應觸發暴擊（驗證 critFloor >= 15）
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    let sawNat14NonCrit = false
    let sawNat15Crit = false
    for (let seed = 1; seed <= 120 && (!sawNat14NonCrit || !sawNat15Crit); seed++) {
      const run = setupBattle({
        classId: 'fighter',
        subclassId: 'fighter_champion',
        level: 15,
        seed,
        attrs: { str: 18, dex: 30, cha: 30 },
        enemies: [['goblin', 1]],
      })
      makeEasyTarget(run.foes[0]!)
      makeSureHit(run.pc)
      run.pc.ap = 6
      const before = run.combat.timeline.length
      act(run.state, { type: 'attack', target: run.foes[0]!.id })
      const entry = run.combat.timeline.slice(before).find((e) => e.actor === 'pc' && e.roll)
      const nat = entry?.roll?.natural
      if (nat === 14) {
        expect(entry!.result, 'Natural 14 MUST NOT crit on steady-state Champion attack (critFloor >= 15)').not.toBe('critical')
        sawNat14NonCrit = true
      }
      if (nat === 15) {
        expect(entry!.result, 'Natural 15 SHOULD crit with maxed DEX/CHA + Champion').toBe('critical')
        // 同步驗證 Lv.3 +1d6, Lv.7 triumphStacks +1, Lv.11 +1 AP & tempHp shield!
        const notes = timelineNotes(run.combat, before)
        expect(notes.some((n) => n.includes('精通重擊'))).toBe(true)
        expect(run.pc.passiveState?.triumphStacks).toBeGreaterThanOrEqual(1)
        expect(run.pc.tempHp).toBeGreaterThan(0)
        expect(run.pc.tempHp).toBeLessThanOrEqual(Math.round(run.pc.maxHp * 0.35))
        expect(run.pc.ap).toBe(5) // 6 - 2 + 1
        sawNat15Crit = true
      }
    }
    expect(sawNat14NonCrit).toBe(true)
    expect(sawNat15Crit).toBe(true)

    // Lv.15 半血以下回合開始自動再生 4 + prof HP
    pc.hp = Math.floor(pc.maxHp * 0.3)
    const hpBefore = pc.hp
    foes[0]!.ap = 0
    act(state, { type: 'end_turn' })
    expect(pc.hp).toBe(hpBefore + 4 + pc.prof)
  })

  it('BUG CHECK: Lv.7 staticMods.initiative (+2) must apply to Round 1 initial initiative at startCombat', () => {
    // 比較同 seed 下無子職業 Fighter vs Lv.7 Champion 的開戰初始 initiative
    const baseState = newGame({ name: '基礎', race: 'human', classId: 'fighter', seed: 77 })
    baseState.party[0]!.level = 7
    recalc(baseState.party[0]!)
    startCombat(baseState, [['goblin', 1]], { tactical: true })
    const baseInit = combatant(baseState.combat!, 'pc').initiative

    const champState = newGame({ name: '勇士', race: 'human', classId: 'fighter', seed: 77 })
    champState.party[0]!.level = 7
    chooseSubclass(champState, 'pc', 'fighter_champion')
    recalc(champState.party[0]!)
    startCombat(champState, [['goblin', 1]], { tactical: true })
    const champInit = combatant(champState.combat!, 'pc').initiative

    // 誠實斷言：開戰第 1 回合的先攻必須已包含 Lv.7 超凡體魄 +2 先攻！
    expect(champInit).toBe(baseInit + 2)
  })
})

describe('3. Barbarian · Berserker (barbarian_berserker)', () => {
  it('Lv.3 frenzy hit+1 & +1d6 & bloodRage>=2 AP refund, Lv.7 raging mind-control immunity & +2 save, Lv.11 roar, Lv.15 retaliation without infinite loop', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_berserker',
      level: 15,
      enemies: [['goblin', 2]],
    })
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)

    // 啟動狂暴 + 壓血至血怒 >= 2 層（HP < 50%）
    pc.statuses.push({ id: 'raging', turns: 3, source: 'pc' })
    pc.hp = Math.floor(pc.maxHp * 0.45)
    syncBloodRage(pc)
    expect(pc.passiveState?.bloodRageStacks).toBeGreaterThanOrEqual(2)

    // Lv.7 狂暴中：全豁免 +2 且免疫恐懼／困惑／嘲諷
    const subMods = subclassStaticMods(combat, pc)
    expect(subMods.mods.save).toBe(2)
    expect(subMods.immuneStatuses).toEqual(expect.arrayContaining(['frightened', 'confused', 'taunted']))

    // Lv.3 狂暴首次近戰命中：命中 +1、+1d6 追傷、血怒 >= 2 返還 +1 AP
    pc.ap = 6
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const notes0 = timelineNotes(combat, t0)
    expect(notes0.some((n) => n.includes('狂亂嗜戰'))).toBe(true)
    expect(pc.ap).toBe(5) // 6 - 2 + 1

    // Lv.11 擊殺觸發震懾咆哮（對 2 格內另一敵人）
    foes[0]!.hp = 1
    foes[1]!.pos = { x: 6, y: 3 } // 距 foes[0] (5,3) 僅 1 格
    foes[1]!.attrs.fai = 2
    foes[1]!.baseMods.save = -20
    const t1 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineNotes(combat, t1).some((n) => n.includes('震懾咆哮'))).toBe(true)
    expect(foes[1]!.statuses.some((s) => s.id === 'frightened')).toBe(true)

    // Lv.15 以血還血：受 1 格內近戰傷害反劈 1 次，且不引發無限反擊循環
    foes[1]!.pos = { x: 5, y: 3 } // 貼臉 pc (4,3)
    foes[1]!.subclass = 'barbarian_berserker' // 假設對手也嘗試反擊也不會死循環
    foes[1]!.classId = 'barbarian'
    foes[1]!.level = 15
    foes[1]!.statuses = [{ id: 'raging', turns: 3, source: foes[1]!.id }] // 清掉恐懼方便命中
    foes[1]!.baseMods.hit = 40
    foes[1]!.ap = 4
    pc.baseMods.evade = -20
    const foeHpBefore = foes[1]!.hp
    const t2 = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, t2).some((n) => n.includes('以血還血'))).toBe(true)
    expect(foes[1]!.hp).toBeLessThan(foeHpBefore)
    // 確保時間軸條數有界，未發生無限反擊循環
    expect(combat.timeline.length - t2).toBeLessThan(20)
  })

  it('BUG CHECK: Lv.7 berserk_mindless_rage +10% physical offense must ONLY apply while raging', () => {
    const { pc } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_berserker',
      level: 7,
      enemies: [['goblin', 1]],
    })
    // 未處於狂暴狀態時，不應獲得 Lv.7「處於狂暴時物理攻擊倍率 +10%」
    expect(pc.statuses.some((s) => s.id === 'raging')).toBe(false)
    expect(offenseMult(pc, 'slashing')).toBe(1)
  })

  it('BUG CHECK: Lv.11 berserk_intimidating_presence 1-turn frightened must still be active when enemy attacks on its turn', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_berserker',
      level: 11,
      enemies: [['goblin', 2]],
    })
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    foes[0]!.hp = 1
    foes[1]!.pos = { x: 5, y: 2 } // 距 foes[0] (5,3) 1 格
    foes[1]!.attrs.fai = 2
    foes[1]!.baseMods.save = -30
    foes[1]!.abilities = []
    foes[1]!.ap = 4
    pc.ap = 6

    act(state, { type: 'attack', target: foes[0]!.id })
    expect(foes[1]!.statuses.some((s) => s.id === 'frightened')).toBe(true)

    // 結束回合輪到被恐懼的敵人行動：敵人的攻擊檢定必須受「恐懼」劣勢（擲兩顆 d20 取低，naturals.length === 2）！
    // 但 startTurn 在敵人行動前就把 1 回合的 frightened 扣成 0 並刪除了！
    const tFoe = combat.timeline.length
    act(state, { type: 'end_turn' })
    const foeAtk = combat.timeline.slice(tFoe).find((e) => e.actor === foes[1]!.id && e.roll)
    expect(foeAtk).toBeDefined()
    expect(foeAtk!.roll?.naturals?.length, 'Frightened enemy should roll 2d20 disadvantage on its turn!').toBe(2)
  })
})

describe('4. Barbarian · Totem Warrior (barbarian_totem)', () => {
  it('Lv.3 Bear -0.35 non-psychic resist & defenseMult >= 0.25 floor, Lv.7 DR+1/move+1/startShield, Lv.11 Wolf aura, Lv.15 ally damage share', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_totem',
      level: 15,
      allies: [{ id: 'ally1', classId: 'fighter', level: 15 }],
      enemies: [['goblin', 1]],
    })
    // Lv.7 開戰護盾 8 + 15 = 23（封頂 35% maxHp）與常駐 DR +1、moveBonus +1
    expect(pc.tempHp).toBeGreaterThan(0)
    expect(pc.tempHp).toBeLessThanOrEqual(Math.round(pc.maxHp * 0.35))
    expect(modsOf(pc, combat).dr).toBeGreaterThanOrEqual(1)
    expect(subclassStaticMods(combat, pc).moveBonus).toBe(1)

    // Lv.3 巨熊圖騰：狂暴時非心靈法術傷害抗性 -0.35，心靈傷害不受減免；且疊滿血怒 5 層仍嚴守 defenseMult >= 0.25 地板
    pc.statuses.push({ id: 'raging', turns: 3, source: 'pc' })
    expect(defenseMult(pc, 'fire', combat)).toBeCloseTo(0.65, 3)
    expect(defenseMult(pc, 'psychic', combat)).toBe(1)
    pc.hp = Math.max(1, Math.floor(pc.maxHp * 0.1))
    syncBloodRage(pc)
    expect(calcBloodRageStacks(pc.hp, pc.maxHp)).toBe(5)
    // 物理：狂暴 0.5 × 血怒 0.6 = 0.30 >= 0.25；若再疊鐵布衫/裝備抗性也絕不低於 0.25
    pc.resist.fire = -0.5
    expect(defenseMult(pc, 'fire', combat)).toBe(0.25)

    // Lv.15 荒野不屈巨靈：周圍 2 格友軍受單體傷害時，代擔 30% 並賦予「守護」
    pc.hp = pc.maxHp
    syncBloodRage(pc)
    pc.pos = { x: 4, y: 3 }
    allies[0]!.pos = { x: 4, y: 4 }
    allies[0]!.baseMods.evade = -30
    foes[0]!.pos = { x: 5, y: 4 }
    foes[0]!.abilities = []
    foes[0]!.ap = 4
    foes[0]!.statuses = [{ id: 'taunted', turns: 2, source: 'ally1' }]
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = 20
    foes[0]!.threat = 0
    allies[0]!.threat = 999 // 讓敵人優先攻擊 ally1
    pc.threat = 0
    const pcHpBefore = pc.hp + pc.tempHp
    const t0 = combat.timeline.length
    act(state, { type: 'end_turn' })
    // 跳過 ally1 回合讓敵人行動
    if (currentActor(combat)?.id === 'ally1') act(state, { type: 'end_turn' })
    const notes = timelineNotes(combat, t0)
    expect(notes.some((n) => n.includes('荒野不屈巨靈'))).toBe(true)
    expect(pc.hp + pc.tempHp).toBeLessThan(pcHpBefore)
  })

  it('BUG CHECK: Lv.11 totem_wolf_pack aura must still be active when the ally takes their turn', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_totem',
      level: 11,
      allies: [{ id: 'ally1', classId: 'fighter', level: 11 }],
      enemies: [['goblin', 1]],
    })
    pc.statuses.push({ id: 'raging', turns: 4, source: 'pc' })
    pc.pos = { x: 4, y: 3 }
    allies[0]!.pos = { x: 4, y: 4 }
    foes[0]!.ap = 0
    // 安排順位：pc -> ally1 -> foe
    combat.order = ['pc', 'ally1', foes[0]!.id]
    combat.turn = 0
    // 先切回 pc 回合開始觸發 Lv.11 蒼狼獵群
    act(state, { type: 'end_turn' }) // ally1 回合
    act(state, { type: 'end_turn' }) // foe 回合 -> 進入 Round 2 pc 回合開始（施加 totem_wolf_aura 1T）
    expect(currentActor(combat)?.id).toBe('pc')
    expect(allies[0]!.statuses.some((s) => s.id === 'totem_wolf_aura')).toBe(true)

    // pc 結束回合，輪到 ally1 行動！此時 ally1 身上應該仍有 totem_wolf_aura 才能享受 +2 命中、-1 暴擊閾值！
    act(state, { type: 'end_turn' })
    expect(currentActor(combat)?.id).toBe('ally1')
    expect(allies[0]!.statuses.some((s) => s.id === 'totem_wolf_aura')).toBe(true)
  })
})

describe('5. Paladin · Oath of Devotion (paladin_devotion)', () => {
  it('Lv.3 45% heal-to-shield capped <= 35% maxHp + start shields, Lv.7 2-cell aura + shielded DR+1, Lv.11 radiant smite + heal cleanse, Lv.15 lethal intercept', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'paladin',
      subclassId: 'paladin_devotion',
      level: 15,
      allies: [{ id: 'ally1', classId: 'wizard', level: 15 }],
      enemies: [['goblin', 1]],
      extraAbilities: ['cure_wounds'],
    })
    expect(paladinHealShieldRatio(pc)).toBe(0.45)
    // Lv.3 開戰為自身與最低上限友軍（法師）賦予護盾
    expect(pc.tempHp).toBeGreaterThan(0)
    expect(allies[0]!.tempHp).toBeGreaterThan(0)
    expect(pc.tempHp).toBeLessThanOrEqual(Math.round(pc.maxHp * 0.35))

    // Lv.7 2 格光環：自身與 2 格內友軍豁免 +2 且免疫恐懼／困惑，自身持盾 DR +1
    pc.pos = { x: 4, y: 3 }
    allies[0]!.pos = { x: 4, y: 5 } // 距離 2 格
    expect(subclassStaticMods(combat, allies[0]!).mods.save).toBe(2)
    expect(subclassStaticMods(combat, allies[0]!).immuneStatuses).toEqual(expect.arrayContaining(['frightened', 'confused']))
    expect(subclassStaticMods(combat, pc).mods.dr).toBe(1)

    // 超出 2 格時不享光環
    allies[0]!.pos = { x: 4, y: 6 } // 距離 3 格
    expect(subclassStaticMods(combat, allies[0]!).mods.save ?? 0).toBe(0)
    allies[0]!.pos = { x: 4, y: 4 }

    // Lv.11 治療時淨化 1 負面 + 聖誓護盾上限 <= 35% maxHp
    allies[0]!.hp = Math.floor(allies[0]!.maxHp * 0.5)
    allies[0]!.statuses.push({ id: 'poisoned', turns: 3, source: foes[0]!.id })
    pc.slots = [4, 4, 4, 4, 4]
    pc.ap = 9
    act(state, { type: 'ability', ability: 'cure_wounds', target: allies[0]!.id })
    expect(allies[0]!.statuses.some((s) => s.id === 'poisoned')).toBe(false)
    expect(allies[0]!.tempHp).toBeLessThanOrEqual(Math.round(allies[0]!.maxHp * 0.35))

    // Lv.15 聖光殉道：3 格內友軍遭致命傷時，代承 50% 並賦予緊急聖盾保命
    allies[0]!.hp = 5
    allies[0]!.tempHp = 0
    allies[0]!.baseMods.evade = -30
    allies[0]!.threat = 999
    pc.threat = 0
    foes[0]!.pos = { x: 5, y: 4 }
    foes[0]!.abilities = []
    foes[0]!.ap = 4
    foes[0]!.statuses = [{ id: 'taunted', turns: 2, source: 'ally1' }]
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = 12
    const tLethal = combat.timeline.length
    act(state, { type: 'end_turn' })
    if (currentActor(combat)?.id === 'ally1') act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tLethal).some((n) => n.includes('聖光殉道'))).toBe(true)
    expect(allies[0]!.hp).toBeGreaterThan(0)
  })

  it('BUG CHECK: Lv.11 devo_purity_light must also cleanse 1 debuff when casting shield-only abilities (sc_devo_sacred_bastion)', () => {
    const { state, pc, allies, foes } = setupBattle({
      classId: 'paladin',
      subclassId: 'paladin_devotion',
      level: 11,
      allies: [{ id: 'ally1', classId: 'fighter', level: 11 }],
      enemies: [['goblin', 1]],
    })
    allies[0]!.statuses.push({ id: 'poisoned', turns: 3, source: foes[0]!.id })
    pc.ap = 6
    act(state, { type: 'ability', ability: 'sc_devo_sacred_bastion' })
    // 規格明寫：「每次對友方施放治療或護盾時，淨化目標 1 個可淨化負面（每回合限 1 次）」
    expect(allies[0]!.statuses.some((s) => s.id === 'poisoned')).toBe(false)
  })

  it('BUG CHECK: Lv.7 devo_aura_of_devotion (+2 save) must apply to nearby ally dying saves (combat.ts:5074 missing combat arg)', () => {
    const { state, combat, pc, allies, foes } = setupBattle({
      classId: 'paladin',
      subclassId: 'paladin_devotion',
      level: 7,
      allies: [{ id: 'ally1', classId: 'fighter', level: 7 }],
      enemies: [['goblin', 1]],
    })
    pc.pos = { x: 4, y: 3 }
    allies[0]!.pos = { x: 4, y: 4 } // 距奉獻聖騎 1 格 <= 2 格光環
    allies[0]!.hp = -2
    allies[0]!.vitalState = 'dying'
    foes[0]!.ap = 0
    const t0 = combat.timeline.length
    act(state, { type: 'end_turn' }) // 輪到 ally1 進行瀕死檢定
    const dyingEntry = combat.timeline.slice(t0).find((e) => e.actor === 'ally1' && e.action === '瀕死檢定')
    expect(dyingEntry).toBeDefined()
    // 瀕死檢定豁免加值必須計入奉獻光環 +2（目前 combat.ts:5074 呼叫 savingThrow 未傳入 combat！）
    expect(dyingEntry?.roll?.parts?.some((p) => p.label === '豁免加成' && p.value >= 2)).toBe(true)
  })
})

describe('6. Paladin · Oath of Vengeance (paladin_vengeance)', () => {
  it('Lv.3 vow_nemesis hit+2 / crit-1 / smite without shield, Lv.7 move+2 on hit & kill AP + transfer, Lv.11 radiant+15% & crit slot recover, Lv.15 counter', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'paladin',
      subclassId: 'paladin_vengeance',
      level: 15,
      enemies: [['goblin', 2]],
    })
    expect(offenseMult(pc, 'radiant')).toBeCloseTo(1.15, 3)
    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    makeSureHit(pc)

    // 先用 Lv.3 技能掛誓敵標記
    pc.ap = 9
    pc.tempHp = 0
    act(state, { type: 'ability', ability: 'sc_veng_oath_verdict', target: foes[0]!.id })
    expect(foes[0]!.statuses.some((s) => s.id === 'vow_nemesis')).toBe(true)

    // 普攻誓敵：無護盾也觸發聖誓懲戒 + 移動力 +2 + 命中 +2
    const mvBefore = pc.moveLeft ?? 0
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const notes0 = timelineNotes(combat, t0)
    expect(notes0.some((n) => n.includes('聖誓懲戒'))).toBe(true)
    expect(notes0.some((n) => n.includes('無情追擊'))).toBe(true)
    expect(pc.moveLeft).toBe(mvBefore + 2)

    // 擊殺誓敵：回 +1 AP 並轉移誓敵標記至 foes[1]
    foes[0]!.hp = 1
    const apBefore = pc.ap
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.ap).toBe(apBefore - 2 + 1)
    expect(foes[1]!.statuses.some((s) => s.id === 'vow_nemesis')).toBe(true)

    // Lv.15 復仇靈魂：2 格內誓敵攻擊主角 -> 自動免費反斬（武器 + 神聖）
    foes[1]!.pos = { x: 5, y: 3 }
    foes[1]!.baseMods.hit = 40
    pc.baseMods.evade = -20
    const foeHpBefore = foes[1]!.hp
    const t1 = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, t1).some((n) => n.includes('復仇靈魂'))).toBe(true)
    expect(foes[1]!.hp).toBeLessThan(foeHpBefore)
  })
})

describe('7. Ranger · Hunter (ranger_hunter)', () => {
  it('Lv.3 Colossus Slayer vs injured (perTurn 1) & 100% hunter_mark vs debuffed, Lv.7 multiattack defense, Lv.11 ricochet, Lv.15 piercing+15% & crit mark refresh+AP', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'ranger',
      subclassId: 'ranger_hunter',
      level: 15,
      enemies: [['goblin', 2]],
    })
    expect(offenseMult(pc, 'piercing')).toBeCloseTo(1.15, 3)
    pc.weapon = { ...pc.weapon, range: 6, type: 'piercing' }
    pc.pos = { x: 1, y: 3 }
    foes[0]!.pos = { x: 5, y: 3 }
    foes[1]!.pos = { x: 6, y: 3 } // 距 foes[0] 僅 1 格供箭矢彈射
    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    makeSureHit(pc)

    // 滿血目標不觸發巨人殺手；受傷且帶負面目標必觸發巨人殺手 + 100% 獵人標記 + Lv.11 箭矢彈射
    foes[0]!.hp = foes[0]!.maxHp - 5
    foes[0]!.statuses.push({ id: 'bleeding', turns: 2, source: 'pc' })
    const foe1HpBefore = foes[1]!.hp
    pc.ap = 9
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const notes0 = timelineNotes(combat, t0)
    expect(notes0.some((n) => n.includes('巨人殺手'))).toBe(true)
    expect(notes0.some((n) => n.includes('箭矢彈射'))).toBe(true)
    expect(foes[0]!.statuses.some((s) => s.id === 'hunter_mark')).toBe(true)
    expect(foes[1]!.hp).toBeLessThan(foe1HpBefore)

    // 同回合第二次攻擊：perTurn 1，不再觸發巨人殺手與彈射
    const t1 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const notes1 = timelineNotes(combat, t1)
    expect(notes1.some((n) => n.includes('巨人殺手'))).toBe(false)
    expect(notes1.some((n) => n.includes('箭矢彈射'))).toBe(false)

    // Lv.7 多目標防禦：同敵人同回合第二次攻擊時迴避 +4 與 DR +2
    foes[0]!.pos = { x: 2, y: 3 }
    foes[0]!.ap = 4
    foes[0]!.apMax = 4
    foes[0]!.abilities = [] // 只用普攻連打兩次，避免 AI 改用豁免技
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = 15
    pc.baseMods.evade = -30
    const t2 = combat.timeline.length
    act(state, { type: 'end_turn' })
    const foeHits = combat.timeline.slice(t2).filter((e) => e.actor === foes[0]!.id && e.target === 'pc' && e.roll)
    expect(foeHits.length).toBeGreaterThanOrEqual(2)
    expect(foeHits[1]!.roll?.dc_parts?.some((p) => p.label.includes('多目標防禦') && p.value === 4)).toBe(true)
  })
})

describe('8. Ranger · Gloom Stalker (ranger_gloom_stalker)', () => {
  it('Lv.3 R1 ambush move+2 & +1d8 necrotic + hunter_mark (perCombat 1), Lv.7 end-turn hidden, Lv.11 Stalkers Flurry onMiss (no infinite loop), Lv.15 shadowy dodge + retreat', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'ranger',
      subclassId: 'ranger_gloom_stalker',
      level: 15,
      enemies: [['goblin', 1]],
    })
    // Lv.3 首輪移動力 +2
    expect(subclassStaticMods(combat, pc).moveBonus).toBe(2)

    // Lv.3 首輪首次命中追傷 1d8 暗影 + 獵人標記
    pc.weapon = { ...pc.weapon, range: 6 }
    pc.pos = { x: 1, y: 3 }
    foes[0]!.pos = { x: 5, y: 3 }
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.ap = 6
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineNotes(combat, t0).some((n) => n.includes('幽域伏擊者'))).toBe(true)
    expect(foes[0]!.statuses.some((s) => s.id === 'hunter_mark')).toBe(true)

    // Lv.11 潛行者追擊：未命中時免費補射 1 次（且不無限遞迴！）
    makeUnhittableTarget(foes[0]!)
    pc.baseMods.hit = -40
    const tMiss = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const missNotes = timelineNotes(combat, tMiss)
    expect(missNotes.filter((n) => n.includes('潛行者追擊')).length).toBe(1)

    // Lv.7 回合結束周圍 1 格無敵自動進入隱匿
    foes[0]!.pos = { x: 5, y: 3 }
    foes[0]!.ap = 0
    const tEnd = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tEnd).some((n) => n.includes('鋼鐵心智'))).toBe(true)

    // Lv.15 幽影閃避：受敵人攻擊減傷 25% 並自動後撤 1 格
    pc.pos = { x: 3, y: 3 }
    foes[0]!.pos = { x: 4, y: 3 }
    foes[0]!.ap = 4
    foes[0]!.abilities = []
    foes[0]!.baseMods.hit = 50
    foes[0]!.baseMods.damage = 20
    pc.baseMods.evade = -30
    const posBefore = { ...pc.pos }
    const tDodge = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tDodge).some((n) => n.includes('幽影閃避')) || pc.pos.x !== posBefore.x).toBe(true)
  })

  it('BUG CHECK: Lv.3 gloom_dread_ambusher Round 1 +1 AP must actually grant +1 AP on Round 1', () => {
    const { combat, pc } = setupBattle({
      classId: 'ranger',
      subclassId: 'ranger_gloom_stalker',
      level: 3,
      enemies: [['goblin', 1]],
    })
    // 規格明寫：「戰鬥第 1 回合移動力 +2 格並獲得 +1 開戰 AP」
    // 但在 startTurn 時 actor.ap 已經等於 actor.apMax，導致 grantBonusAp 返回 0 AP！
    const r1Notes = timelineNotes(combat, 0)
    expect(r1Notes.some((n) => n.includes('幽域伏擊者') && n.includes('+1 AP'))).toBe(true)
  })
})

describe('9. Rogue · Assassin (rogue_assassin)', () => {
  it('Lv.3 R1 unacted auto-crit (perCombat 1, NOT repeating on R2), Lv.7 deadly venom vs bleeding, Lv.11 kill re-stealth + move + AP, Lv.15 death strike', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'rogue',
      subclassId: 'rogue_assassin',
      level: 15,
      enemies: [['goblin', 2]],
    })
    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    foes[0]!.attrs.str = 2
    foes[0]!.baseMods.save = -30 // 確保 Lv.15 死亡一擊豁免失敗
    pc.ap = 9

    // 第 1 回合攻擊未行動目標：必暴 + 觸發致命破綻流血 -> 同擊引動 Lv.7 致命淬毒 + Lv.15 死亡一擊
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    const e0 = combat.timeline.slice(t0).find((e) => e.actor === 'pc' && e.roll)
    expect(e0?.result).toBe('critical')
    const notes0 = timelineNotes(combat, t0)
    expect(notes0.some((n) => n.includes('致命淬毒'))).toBe(true)
    expect(notes0.some((n) => n.includes('死亡一擊'))).toBe(true)

    // Lv.11 擊殺敵人 -> 自動隱匿 + 移動 +2 + 回 +1 AP
    foes[1]!.hp = 1
    makeSureHit(pc)
    const mvBefore = pc.moveLeft ?? 0
    const tKill = combat.timeline.length
    act(state, { type: 'attack', target: foes[1]!.id })
    expect(pc.statuses.some((s) => s.id === 'hidden')).toBe(true)
    expect(pc.moveLeft).toBeGreaterThanOrEqual(mvBefore + 2)
    expect(timelineNotes(combat, tKill).some((n) => n.includes('影逝無痕'))).toBe(true)

    // 確認 R2 不會再重複觸發先手暗殺每戰 1 次必暴
    expect(pc.passiveState?.subProcsCombat?.assn_r1_crit).toBe(1)
  })
})

describe('10. Rogue · Swashbuckler (rogue_swashbuckler)', () => {
  it('Lv.3 CHA init, disengage+move on melee, 1v1 solo duel +1d6, Lv.7 1v1 evade+2 & crit hindered, Lv.11 riposte on enemy miss, Lv.15 master duelist reroll', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'rogue',
      subclassId: 'rogue_swashbuckler',
      level: 15,
      attrs: { dex: 18, cha: 20 }, // mod(cha) = +5
      enemies: [['goblin', 2]],
    })
    // Lv.3 先攻加成（static 2 + extra 3 = 5）
    expect(modsOf(pc, combat).initiative).toBe(5)

    // 安排 1v1 孤立目標：foes[0] 在 (5,3)，foes[1] 遠離至 (10,3)
    pc.pos = { x: 4, y: 3 }
    foes[0]!.pos = { x: 5, y: 3 }
    foes[1]!.pos = { x: 10, y: 3 }
    // Lv.7 1v1 時迴避 +2
    expect(subclassStaticMods(combat, pc).mods.evade).toBe(2)

    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.ap = 6
    const mvBefore = pc.moveLeft ?? 0
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.disengaged).toBe(true)
    expect(pc.moveLeft).toBe(mvBefore + 1)
    expect(timelineNotes(combat, t0).some((n) => n.includes('輕快步法'))).toBe(true)

    // Lv.11 優雅反擊：敵人近戰未命中時免費反挑 1d8 + dex
    foes[0]!.baseMods.hit = -40
    pc.baseMods.evade = 60
    const foeHpBefore = foes[0]!.hp
    const tRiposte = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tRiposte).some((n) => n.includes('優雅反擊'))).toBe(true)
    expect(foes[0]!.hp).toBeLessThan(foeHpBefore)
  })
})

describe('11. Monk · Way of the Open Hand (monk_open_hand)', () => {
  it('Lv.3 qi pursuit +1d4 & prone/knockback respecting bossSoftCcGuard, Lv.7 DR+1 & <50% auto-heal+cleanse, Lv.11 flow>=4 ignore DR & 2d6 chase, Lv.15 flow>=3 crit', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'monk',
      subclassId: 'monk_open_hand',
      level: 15,
      enemies: [['goblin', 1]],
    })
    expect(modsOf(pc, combat).dr).toBeGreaterThanOrEqual(1)
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    foes[0]!.attrs.str = 2
    foes[0]!.baseMods.save = -30
    foes[0]!.boss = true
    pc.ap = 9

    // 連打 3 下觸發流勢 3 層 -> 勁氣追擊（Lv.11 2d6）+ Lv.3 散打勁道（+1d4 + 倒地，受 bossSoftCcGuard 保護）
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    act(state, { type: 'attack', target: foes[0]!.id })
    act(state, { type: 'attack', target: foes[0]!.id })
    const notes = timelineNotes(combat, t0)
    expect(notes.some((n) => n.includes('勁氣追擊') && n.includes('2d6'))).toBe(true)
    expect(foes[0]!.statuses.some((s) => s.id === 'prone')).toBe(true)
    expect(foes[0]!.softCcGuard?.prone).toBe(2)

    // 流勢第 4 層起無視物理 DR（第 4 擊命中前流勢為 3，第 5 擊命中前流勢為 4）
    foes[0]!.armorDr = 100
    pc.ap = 9
    pc.apMax = 9
    act(state, { type: 'attack', target: foes[0]!.id }) // 第 4 擊 -> flowStacks 升至 4
    expect(pc.passiveState?.flowStacks).toBe(4)
    const t5 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id }) // 第 5 擊 -> 流勢已達 4 層，無視物理 DR!
    expect(timelineEffects(combat, t5).some((e) => e.type === 'damage' && e.damageBreakdown?.ignoredPhysicalDr)).toBe(true)

    // Lv.7 首次跌破 50% HP 自動回春並淨化 1 負面
    pc.hp = Math.floor(pc.maxHp * 0.52)
    pc.statuses.push({ id: 'poisoned', turns: 3, source: foes[0]!.id })
    foes[0]!.statuses = []
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = Math.max(5, Math.floor(pc.maxHp * 0.1))
    pc.baseMods.evade = -30
    const tHeal = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tHeal).some((n) => n.includes('身軀合一'))).toBe(true)
    expect(pc.statuses.some((s) => s.id === 'poisoned')).toBe(false)
  })
})

describe('12. Monk · Way of Shadow (monk_shadow)', () => {
  it('Lv.3 move+1 & stealth adv/+1d6 necrotic, Lv.7 shadow step arms ambush, Lv.11 kill/silence -> blur + threat-10, Lv.15 ally damaged counter', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'monk',
      subclassId: 'monk_shadow',
      level: 15,
      allies: [{ id: 'ally1', classId: 'fighter', level: 15 }],
      enemies: [['goblin', 2]],
    })
    expect(subclassStaticMods(combat, pc).moveBonus).toBe(1)
    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    makeSureHit(pc)
    pc.ap = 9

    // 施放影步瞬閃 -> 進入 hidden 並觸發 Lv.7 影步切背
    pc.pos = { x: 2, y: 3 }
    act(state, { type: 'ability', ability: 'sc_shad_shadow_step', tile: { x: 4, y: 3 } })
    expect(pc.passiveState?.subState?.shadowAmbushReady).toBe(true)
    expect(pc.statuses.some((s) => s.id === 'hidden')).toBe(true)

    // 攻擊正面敵人：享 Lv.3 潛影 +1d6 暗影傷 + Lv.7 強制側襲
    foes[0]!.pos = { x: 5, y: 3 }
    foes[0]!.facing = 'W' // 面向 pc（正面），但影步切背強制至少側襲
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineNotes(combat, t0).some((n) => n.includes('暗影秘藝'))).toBe(true)
    expect(timelineEffects(combat, t0).some((e) => e.text?.includes('側襲'))).toBe(true)

    // Lv.11 擊殺敵人獲得「朦朧」並降仇恨
    foes[0]!.hp = 1
    pc.threat = 30
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.statuses.some((s) => s.id === 'blur')).toBe(true)
    expect(pc.threat).toBeLessThan(30)

    // Lv.15 暗影投機手：2 格內敵人傷到隊友 -> 瞬閃暗影補擊
    pc.pos = { x: 4, y: 3 }
    allies[0]!.pos = { x: 4, y: 4 }
    allies[0]!.baseMods.evade = -30
    allies[0]!.threat = 999
    pc.threat = 0
    foes[1]!.pos = { x: 5, y: 4 }
    foes[1]!.abilities = []
    foes[1]!.ap = 4
    foes[1]!.statuses = [{ id: 'taunted', turns: 2, source: 'ally1' }]
    foes[1]!.baseMods.hit = 40
    const foeHpBefore = foes[1]!.hp
    const tOpp = combat.timeline.length
    act(state, { type: 'end_turn' })
    if (currentActor(combat)?.id === 'ally1') act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tOpp).some((n) => n.includes('暗影投機手'))).toBe(true)
    expect(foes[1]!.hp).toBeLessThan(foeHpBefore)
  })
})

describe('13. Bard · College of Lore (bard_lore)', () => {
  it('Lv.3 maxNotes=4 & Cutting Words reduces ally damage, Lv.7 spellDC+1 & note recover, Lv.11 offense+12%, Lv.15 0-note regen & self rescue', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'bard',
      subclassId: 'bard_lore',
      level: 15,
      allies: [{ id: 'ally1', classId: 'fighter', level: 15 }],
      enemies: [['goblin', 1]],
    })
    expect(bardMaxNotes(pc)).toBe(4)
    expect(pc.passiveState?.fateNotes).toBe(2) // 基礎 1 + 逸聞額外 1
    expect(subclassSaveDcBonus(pc)).toBe(1)
    expect(offenseMult(pc, 'psychic')).toBeCloseTo(1.12, 3)
    expect(offenseMult(pc, 'fire')).toBeCloseTo(1.12, 3)

    // Lv.3 犀利削語：隊友受單體攻擊時自動耗 1 音符減傷
    allies[0]!.pos = { x: 4, y: 4 }
    allies[0]!.baseMods.evade = -30
    allies[0]!.threat = 999
    pc.threat = 0
    foes[0]!.pos = { x: 5, y: 4 }
    foes[0]!.abilities = []
    foes[0]!.ap = 4
    foes[0]!.statuses = [{ id: 'taunted', turns: 2, source: 'ally1' }]
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = 25
    const notesBefore = pc.passiveState!.fateNotes!
    const tCut = combat.timeline.length
    act(state, { type: 'end_turn' })
    if (currentActor(combat)?.id === 'ally1') act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tCut).some((n) => n.includes('犀利削語'))).toBe(true)
    expect(pc.passiveState!.fateNotes).toBe(notesBefore - 1)

    // Lv.15 無雙技藝：音符為 0 時回合開始自動補 1 枚
    pc.passiveState!.fateNotes = 0
    foes[0]!.ap = 0
    act(state, { type: 'end_turn' })
    if (currentActor(combat)?.id === 'ally1') act(state, { type: 'end_turn' })
    expect(pc.passiveState!.fateNotes).toBeGreaterThanOrEqual(1)
  })
})

describe('14. Bard · College of Swords (bard_swords)', () => {
  it('Lv.3 max(dex,cha) melee + blade_flourish, Lv.7 spell->melee weave, Lv.11 note blade, Lv.15 free flourish & evade+2', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'bard',
      subclassId: 'bard_swords',
      level: 15,
      attrs: { dex: 10, cha: 22 },
      enemies: [['goblin', 1]],
      extraAbilities: ['vicious_mockery'],
    })
    expect(subclassAttackAttr(pc)).toBe('cha')
    expect(modsOf(pc, combat).damage).toBeGreaterThanOrEqual(2)
    expect(modsOf(pc, combat).evade).toBeGreaterThanOrEqual(2)

    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    foes[0]!.baseMods.save = -20
    pc.ap = 9

    // 先戲法再近戰：觸發 Lv.7 節拍連擊 +15% + Lv.3 劍舞華步 + Lv.11/15 心靈劍氣
    act(state, { type: 'ability', ability: 'vicious_mockery', target: foes[0]!.id })
    const tHit = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.statuses.some((s) => s.id === 'blade_flourish')).toBe(true)
    expect(timelineEffects(combat, tHit).some((e) => e.text?.includes('節拍連擊'))).toBe(true)
    expect(timelineNotes(combat, tHit).some((n) => n.includes('大師劍舞'))).toBe(true)

    // 歸零音符下回合仍可免費觸發 Lv.15 1d6 心靈劍氣
    pc.passiveState!.fateNotes = 0
    foes[0]!.ap = 0
    act(state, { type: 'end_turn' })
    pc.passiveState!.fateNotes = 0
    pc.apMax = 9
    pc.ap = 6
    const tFree = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineNotes(combat, tFree).some((n) => n.includes('大師劍舞') && n.includes('1d6'))).toBe(true)
  })

  it('BUG CHECK: Lv.7 swords_tempo_weave must work for Melee -> Non-damaging Spell -> Melee sequence', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'bard',
      subclassId: 'bard_swords',
      level: 7,
      enemies: [['goblin', 1]],
      extraAbilities: ['healing_word'],
    })
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.ap = 9
    pc.slots = [4, 4, 4]
    // 近戰 -> 非傷害法術（治癒真言） -> 近戰：第二次近戰應觸發節拍連擊 +15%！
    act(state, { type: 'attack', target: foes[0]!.id })
    act(state, { type: 'ability', ability: 'healing_word', target: 'pc' })
    const t2 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineEffects(combat, t2).some((e) => e.text?.includes('節拍連擊'))).toBe(true)
  })

  it('BUG CHECK: sc_swords_blade_crescendo (charge range 3 melee weapon skill) must count as melee for Swords Bard passives', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'bard',
      subclassId: 'bard_swords',
      level: 11,
      attrs: { dex: 10, cha: 22 },
      enemies: [['goblin', 1]],
    })
    pc.pos = { x: 2, y: 3 }
    foes[0]!.pos = { x: 5, y: 3 }
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.ap = 9
    act(state, { type: 'ability', ability: 'sc_swords_blade_crescendo', target: foes[0]!.id })
    // 劍鳴終曲是近戰衝鋒武器戰技，命中必須觸發 Lv.3 決鬥劍舞（blade_flourish）與 Lv.11 華彩耗音！
    expect(pc.statuses.some((s) => s.id === 'blade_flourish')).toBe(true)
  })
})

describe('15. Cleric · Life Domain (cleric_life)', () => {
  it('Lv.3 Disciple flat bonus + 40% chain heal, Lv.7 Blessed Healer self-heal, Lv.11 overflow-to-shield capped <= 35% maxHp, Lv.15 single-target maxed heal dice', () => {
    const { state, combat, pc, allies } = setupBattle({
      classId: 'cleric',
      subclassId: 'cleric_life',
      level: 15,
      attrs: { fai: 20 },
      allies: [
        { id: 'a1', classId: 'fighter', level: 15, hpRatio: 0.98 },
        { id: 'a2', classId: 'rogue', level: 15, hpRatio: 0.5 },
      ],
      enemies: [['goblin', 1]],
      extraAbilities: ['cure_wounds'],
    })
    pc.hp = Math.floor(pc.maxHp * 0.6)
    const pcHpBefore = pc.hp
    const a2HpBefore = allies[1]!.hp
    pc.ap = 9
    pc.slots = [4, 4, 4, 4]
    const t0 = combat.timeline.length
    act(state, { type: 'ability', ability: 'cure_wounds', target: allies[0]!.id })
    // Lv.3 生命門徒 + 至高療癒滿骰 + 連鎖治療 a2
    expect(timelineNotes(combat, t0).some((n) => n.includes('至高療癒'))).toBe(true)
    expect(allies[1]!.hp).toBeGreaterThan(a2HpBefore)
    // Lv.7 受祝醫者：牧師自身同步回血
    expect(pc.hp).toBeGreaterThan(pcHpBefore)
    // Lv.11 溢出轉護盾（封頂 35% maxHp）
    expect(allies[0]!.tempHp).toBeGreaterThan(0)
    expect(allies[0]!.tempHp).toBeLessThanOrEqual(Math.round(allies[0]!.maxHp * 0.35))
  })

  it('BUG CHECK: Lv.15 life_supreme_healing must maximize heal dice for ALL targets of the first AoE heal cast', () => {
    const { state, combat, pc, allies } = setupBattle({
      classId: 'cleric',
      subclassId: 'cleric_life',
      level: 15,
      allies: [
        { id: 'a1', classId: 'fighter', level: 15, hpRatio: 0.3 },
        { id: 'a2', classId: 'rogue', level: 15, hpRatio: 0.3 },
      ],
      enemies: [['goblin', 1]],
    })
    pc.hp = Math.floor(pc.maxHp * 0.3)
    pc.ap = 9
    const t0 = combat.timeline.length
    act(state, { type: 'ability', ability: 'sc_life_miracle_sanctuary' })
    const maxNotes = timelineNotes(combat, t0).filter((n) => n.includes('至高療癒・滿骰'))
    // 同一發群體治療覆蓋 3 位我方成員，應該全部 3 位都享有滿骰！
    expect(maxNotes.length).toBe(3)
  })
})

describe('16. Cleric · Light Domain (cleric_light)', () => {
  it('Lv.3/7 Warding Flare solar_flare on damaged, Lv.7 potent radiant/fire +mod(fai) & vs undead +15%, Lv.11 fire burn + radiant detonate, Lv.15 resist -25% & spellDC+1', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'cleric',
      subclassId: 'cleric_light',
      level: 15,
      attrs: { fai: 20 },
      enemies: [['skeleton', 1]], // 不死系驗證 +15%
      extraAbilities: ['sacred_flame', 'burning_hands'],
    })
    expect(defenseMult(pc, 'fire', combat)).toBeCloseTo(0.75, 3)
    expect(defenseMult(pc, 'radiant', combat)).toBeCloseTo(0.75, 3)
    expect(subclassSaveDcBonus(pc)).toBe(1)

    // 先用火焰造成傷害 -> Lv.11 附加燃燒 + Lv.7 強效聖焰固定傷 + 驅邪 +15%
    foes[0]!.attrs.dex = 2
    foes[0]!.baseMods.save = -30
    pc.ap = 9
    pc.slots = [4, 4, 4]
    const tFire = combat.timeline.length
    act(state, { type: 'ability', ability: 'burning_hands', tile: foes[0]!.pos })
    expect(foes[0]!.statuses.some((s) => s.id === 'burning')).toBe(true)
    expect(timelineEffects(combat, tFire).some((e) => e.text?.includes('強效聖焰') && e.text?.includes('驅邪聖焰'))).toBe(true)

    // 再用神聖傷命中燃燒目標 -> Lv.11 晨曦連灼引爆 2d6 神聖傷
    const tRad = combat.timeline.length
    act(state, { type: 'ability', ability: 'sacred_flame', target: foes[0]!.id })
    expect(timelineNotes(combat, tRad).some((n) => n.includes('晨曦連灼'))).toBe(true)

    // Lv.3 防護閃光：受擊對攻擊者掛 solar_flare
    foes[0]!.pos = { x: 5, y: 3 }
    foes[0]!.abilities = []
    foes[0]!.baseMods.hit = 40
    pc.baseMods.evade = -30
    const tFlare = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tFlare).some((n) => n.includes('防護閃光'))).toBe(true)
    expect(foes[0]!.statuses.some((s) => s.id === 'solar_flare')).toBe(true)
  })

  it('BUG CHECK: Lv.15 light_corona_of_light must grant +1 AP at turn start when a foe is burning/solar_flare', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'cleric',
      subclassId: 'cleric_light',
      level: 15,
      enemies: [['goblin', 1]],
    })
    foes[0]!.statuses.push({ id: 'burning', turns: 3, source: 'pc' })
    foes[0]!.ap = 0
    // 測試情境：主角上回合把 AP 花到剩 0，下回合 regen 後原本 ap = apRegen（< apMax），加上烈陽冕座應多 +1 AP
    pc.ap = 0
    const expectedRegen = pc.apRegen
    act(state, { type: 'end_turn' })
    expect(pc.ap).toBe(Math.min(pc.apMax, expectedRegen + 1))

    // 再測：若主角剩餘 AP 加上 regen 剛好達 apMax-0（或滿 AP），檢查 triggerTurnStart 是否因跑在 regen 前被吞掉
    pc.ap = pc.apMax - pc.apRegen // regen 後會剛好滿，但若先加 1 再 regen 就會被 clamp 吃掉
    const tCorona = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tCorona).some((n) => n.includes('烈陽冕座'))).toBe(true)
  })
})

describe('17. Druid · Circle of the Moon (druid_moon)', () => {
  it('Lv.15 auto beast_form & shield, Lv.3 beast DR+1/max(str,fai), Lv.7 50% DR ignore + bleeding + heal on hit, Lv.11 elem resist -25% + move+1 + 1d8 lightning', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'druid',
      subclassId: 'druid_moon',
      level: 15,
      attrs: { str: 10, fai: 20 },
      enemies: [['goblin', 1]],
    })
    // Lv.15 開戰自動野獸形態 + 護盾
    expect(pc.statuses.some((s) => s.id === 'beast_form')).toBe(true)
    expect(pc.tempHp).toBeGreaterThan(0)
    // Lv.3 + Lv.11 變身期間 DR+2、元素抗性 -25%、移動 +1、近戰取 max(str,fai)
    expect(subclassStaticMods(combat, pc).mods.dr).toBe(2)
    expect(defenseMult(pc, 'fire', combat)).toBeCloseTo(0.75, 3)
    expect(subclassStaticMods(combat, pc).moveBonus).toBe(1)
    expect(subclassAttackAttr(pc)).toBe('fai')

    // Lv.7 近戰無視 50% 物理 DR + 流血 + 回血；Lv.11 追傷 1d8 閃電
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.hp = Math.floor(pc.maxHp * 0.6)
    const hpBefore = pc.hp
    pc.ap = 6
    const t0 = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(foes[0]!.statuses.some((s) => s.id === 'bleeding')).toBe(true)
    expect(pc.hp).toBeGreaterThan(hpBefore)
    expect(timelineNotes(combat, t0).some((n) => n.includes('元素巨獸'))).toBe(true)
  })

  it('BUG CHECK: sc_moon_primal_pounce (leap range 3 melee claw skill) must trigger Lv.7/Lv.11 beast melee passives', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'druid',
      subclassId: 'druid_moon',
      level: 11,
      enemies: [['goblin', 1]],
    })
    pc.statuses.push({ id: 'beast_form', turns: 3, source: 'pc' })
    pc.pos = { x: 2, y: 3 }
    foes[0]!.pos = { x: 5, y: 3 }
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.hp = Math.floor(pc.maxHp * 0.5)
    const hpBefore = pc.hp
    pc.ap = 6
    const t0 = combat.timeline.length
    act(state, { type: 'ability', ability: 'sc_moon_primal_pounce', target: foes[0]!.id })
    // 銀月撲殺是野獸撲擊近戰爪擊，應觸發 Lv.7 原初爪擊回血與 Lv.11 元素巨獸閃電追傷！
    expect(pc.hp).toBeGreaterThan(hpBefore)
    expect(timelineNotes(combat, t0).some((n) => n.includes('元素巨獸'))).toBe(true)
  })
})

describe('18. Druid · Circle of Spores (druid_spores)', () => {
  it('Lv.3 halo aura, Lv.7 symbiotic shield + 2d4 halo + 1d6 poison hit, Lv.11 自然蔓延 detonate +15% & shield (zero infinite loop), Lv.15 immunities & kill spread', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'druid',
      subclassId: 'druid_spores',
      level: 15,
      enemies: [['goblin', 2]],
    })
    // Lv.7 開戰護盾
    expect(pc.tempHp).toBeGreaterThan(0)
    // Lv.15 免疫中毒／致盲／恐懼 + 毒暗抗性 -25%
    expect(subclassStaticMods(combat, pc).immuneStatuses).toEqual(expect.arrayContaining(['poisoned', 'blinded', 'frightened']))
    expect(defenseMult(pc, 'poison', combat)).toBeCloseTo(0.75, 3)
    expect(defenseMult(pc, 'necrotic', combat)).toBeCloseTo(0.75, 3)

    // Lv.11 蔓延連鎖 + 自然蔓延引爆（且不死循環）
    pc.tempHp = 2 // 留空間看護盾補充
    foes[0]!.statuses.push({ id: 'poisoned', turns: 3, source: 'pc' })
    foes[0]!.baseMods.save = -30
    pc.ap = 9
    const tDet = combat.timeline.length
    act(state, { type: 'ability', ability: 'sc_spores_blight_detonation', target: foes[0]!.id })
    const detNotes = timelineNotes(combat, tDet)
    expect(detNotes.some((n) => n.includes('自然蔓延'))).toBe(true)
    expect(detNotes.some((n) => n.includes('蔓延連鎖'))).toBe(true)
    expect(detNotes.filter((n) => n.includes('自然蔓延')).length).toBe(1) // 零無限引爆！
    expect(pc.tempHp).toBeGreaterThan(2)

    // Lv.15 帶腐孢敵人死亡時傳染給 2 格內另一敵人
    foes[0]!.hp = 1
    foes[1]!.pos = { x: 6, y: 3 }
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    const tKill = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineNotes(combat, tKill).some((n) => n.includes('菌絲不朽體'))).toBe(true)
    expect(foes[1]!.statuses.some((s) => s.id === 'spore_rot' || s.id === 'poisoned')).toBe(true)
  })
})

describe('19. Wizard · School of Evocation (wizard_evocation)', () => {
  it('Lv.3 Sculpt Spells (0 friendly fire on fireball), Lv.7 Potent Cantrip half on save, Lv.11 +mod(int), Lv.15 Overchannel max dice (perCombat 1)', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'wizard',
      subclassId: 'wizard_evocation',
      level: 15,
      attrs: { int: 20 },
      allies: [{ id: 'ally1', classId: 'fighter', level: 15 }],
      enemies: [['goblin', 1]],
      extraAbilities: ['fireball', 'poison_spray'],
    })
    // Lv.3 法術塑形：火球術對友軍 0 誤傷
    const fireball = abilities.fireball!
    expect(isFriendlyFireAoe(fireball, pc)).toBe(false)
    foes[0]!.pos = { x: 6, y: 3 }
    allies[0]!.pos = { x: 6, y: 4 } // 緊貼火球中心格
    expect(previewAoeCells(combat, pc, fireball, foes[0]!.pos).targets.some((t) => t.id === 'ally1')).toBe(false)

    // Lv.15 法術過載（每戰 1 次滿骰）+ Lv.11 強效塑能（+5 固定傷）
    foes[0]!.baseMods.save = -30 // 確保豁免失敗拿全額傷害檢驗滿骰
    const allyHpBefore = allies[0]!.hp
    pc.ap = 9
    pc.slots = [4, 4, 4, 4, 4]
    const tFb = combat.timeline.length
    act(state, { type: 'ability', ability: 'fireball', tile: foes[0]!.pos })
    expect(allies[0]!.hp).toBe(allyHpBefore) // 友軍 0 傷！
    expect(timelineNotes(combat, tFb).some((n) => n.includes('法術過載'))).toBe(true)
    const fbDmg = timelineEffects(combat, tFb).find((e) => e.type === 'damage' && e.target === foes[0]!.id)
    expect(fbDmg?.text).toContain('強效塑能 +5')
    // 8d6 滿骰 = 48（再加強效塑能 +5 = 53）
    expect(fbDmg?.damageBreakdown?.diceTotal).toBe(48)

    // 第二發火球不再觸發過載（perCombat 1）
    const tFb2 = combat.timeline.length
    act(state, { type: 'ability', ability: 'fireball', tile: foes[0]!.pos })
    expect(timelineNotes(combat, tFb2).some((n) => n.includes('法術過載'))).toBe(false)

    // Lv.7 強效戲法：目標豁免成功仍受半額傷害
    foes[0]!.baseMods.save = 50 // 必定豁免成功
    foes[0]!.pos = { x: 5, y: 3 }
    const foeHpBeforeCantrip = foes[0]!.hp
    const tCantrip = combat.timeline.length
    act(state, { type: 'ability', ability: 'poison_spray', target: foes[0]!.id })
    expect(timelineNotes(combat, tCantrip).some((n) => n.includes('強效戲法'))).toBe(true)
    expect(foes[0]!.hp).toBeLessThan(foeHpBeforeCantrip)
  })

  it('BUG CHECK: Lv.7 evoc_potent_cantrip advancing arcaneCharges from 2 -> 3 must not skip the 3-charge Magic Missile echo', () => {
    let triggeredCharge3 = false
    for (let seed = 1; seed <= 40 && !triggeredCharge3; seed++) {
      const { state, combat, pc, foes } = setupBattle({
        classId: 'wizard',
        subclassId: 'wizard_evocation',
        level: 7,
        seed,
        enemies: [['goblin', 1]],
        extraAbilities: ['fire_bolt'],
      })
      makeEasyTarget(foes[0]!)
      makeSureHit(pc)
      pc.passiveState = { ...(pc.passiveState ?? {}), arcaneCharges: 2 }
      const t0 = combat.timeline.length
      act(state, { type: 'ability', ability: 'fire_bolt', target: foes[0]!.id })
      if (pc.passiveState.arcaneCharges === 3) {
        triggeredCharge3 = true
        // 充能從 2 升至 3 時應激發奧術飛彈（否則下一發耗環法術會變 4 層直接跳過 3 層飛彈！）
        const firedMissile = combat.timeline.slice(t0).some((e) => e.action.includes('奧術飛彈'))
        expect(firedMissile, 'Advancing arcaneCharges 2 -> 3 via cantrip skipped the 3-charge Magic Missile proc!').toBe(true)
      }
    }
    expect(triggeredCharge3).toBe(true)
  })
})

describe('20. Wizard · School of Abjuration (wizard_abjuration)', () => {
  it('Lv.3 Arcane Ward start/recharge/retaliate (<=35% maxHp), Lv.7 Projected Ward, Lv.11 AP discount & silence AP drain, Lv.15 spell resist -20% & save +2', () => {
    const { state, combat, pc, foes, allies } = setupBattle({
      classId: 'wizard',
      subclassId: 'wizard_abjuration',
      level: 15,
      attrs: { int: 20 },
      allies: [{ id: 'ally1', classId: 'fighter', level: 15 }],
      enemies: [['goblin', 1]],
      extraAbilities: ['magic_missile'],
    })
    // Lv.3 開戰奧術結界（<= 35% maxHp）
    expect(pc.tempHp).toBeGreaterThan(0)
    expect(pc.tempHp).toBeLessThanOrEqual(Math.floor(pc.maxHp * 0.35))
    // Lv.15 法術抗性 -20%（元素／神聖／奧術）與全豁免 +2
    expect(defenseMult(pc, 'fire', combat)).toBeCloseTo(0.8, 3)
    expect(defenseMult(pc, 'radiant', combat)).toBeCloseTo(0.8, 3)
    expect(defenseMult(pc, 'force', combat)).toBeCloseTo(0.8, 3)
    expect(modsOf(pc, combat).save).toBeGreaterThanOrEqual(2)

    // Lv.3 施法充能 +2*circle
    pc.tempHp = 2
    pc.ap = 9
    pc.slots = [4, 4, 4, 4]
    act(state, { type: 'ability', ability: 'magic_missile', target: foes[0]!.id })
    expect(pc.tempHp).toBe(4) // 2 + 2*1

    // Lv.11 強化反制：防護技能 AP -1（sc_abj_spell_breaker 原本 3 AP -> 2 AP）且沉默抽目標 1 AP
    expect(abilityApCost(abilities.sc_abj_spell_breaker!, pc)).toBe(2)
    foes[0]!.ap = 4
    foes[0]!.baseMods.save = -30
    const apBefore = pc.ap
    act(state, { type: 'ability', ability: 'sc_abj_spell_breaker', target: foes[0]!.id })
    expect(pc.ap).toBe(apBefore - 2)
    expect(foes[0]!.statuses.some((s) => s.id === 'silenced')).toBe(true)
    expect(foes[0]!.ap).toBe(3) // 沉默抽取 1 AP

    // Lv.7 投射結界：4 格內友軍受傷，防護法師以自身結界代吸最多 50%
    pc.tempHp = 20
    pc.pos = { x: 2, y: 3 }
    allies[0]!.pos = { x: 4, y: 3 } // 距離 2 格 <= 4
    allies[0]!.baseMods.evade = -30
    allies[0]!.threat = 999
    pc.threat = 0
    foes[0]!.statuses = [{ id: 'taunted', turns: 2, source: 'ally1' }]
    foes[0]!.abilities = []
    foes[0]!.ap = 4
    foes[0]!.pos = { x: 5, y: 3 }
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = 16
    const tProj = combat.timeline.length
    act(state, { type: 'end_turn' })
    if (currentActor(combat)?.id === 'ally1') act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tProj).some((n) => n.includes('投射結界'))).toBe(true)
    expect(pc.tempHp).toBeLessThan(20)
  })

  it('BUG CHECK: Lv.3 abj_arcane_ward recharge on spell cast must NOT shrink an existing larger shield (e.g. from sc_abj_sanctum_dome)', () => {
    const { state, pc, foes } = setupBattle({
      classId: 'wizard',
      subclassId: 'wizard_abjuration',
      level: 15,
      attrs: { int: 18 },
      enemies: [['goblin', 1]],
      extraAbilities: ['magic_missile'],
    })
    pc.ap = 9
    pc.slots = [4, 4, 4, 4]
    // 先施放本分支 11 級大招「絕對防護穹頂」（最高可達 50% maxHp 護盾，大於 35% 奧術結界上限）
    act(state, { type: 'ability', ability: 'sc_abj_sanctum_dome' })
    const bigShield = pc.tempHp
    expect(bigShield).toBeGreaterThan(Math.floor(pc.maxHp * 0.35))

    // 再施放一發 1 環奧術飛彈：絕不應把既有的大護盾反砍回 35%！
    act(state, { type: 'ability', ability: 'magic_missile', target: foes[0]!.id })
    expect(pc.tempHp).toBeGreaterThanOrEqual(bigShield)
  })
})

describe('21. Wufu · Overlord Blade & Iron Body (wufu_badao)', () => {
  it('Lv.3 DR+1/save+1/stance shield, Lv.7 poise +15% & exposed 2T, Lv.11 DR+2 & kill resets poise +1 AP, Lv.15 prone/knockback immunity & melee counter', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'wufu',
      subclassId: 'wufu_badao',
      level: 15,
      enemies: [['goblin', 2]],
    })
    expect(modsOf(pc, combat).dr).toBeGreaterThanOrEqual(2)
    expect(modsOf(pc, combat).save).toBeGreaterThanOrEqual(1)
    expect(subclassStaticMods(combat, pc).immuneStatuses).toContain('prone')
    expect(subclassStaticMods(combat, pc).immuneKnockback).toBe(true)

    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    makeSureHit(pc)
    pc.ap = 9

    // Lv.3 施放非攻擊姿態技 -> 獲得橫練鐵骨護盾 + 霸體狀態
    act(state, { type: 'ability', ability: 'sc_badao_iron_stance' })
    expect(pc.statuses.some((s) => s.id === 'iron_unyielding')).toBe(true)
    expect(pc.tempHp).toBeGreaterThan(0)

    // 接著普攻觸發【剛柔破勢】-> Lv.7 霸刀裂甲 +15% & 2T 破綻
    const tPoise = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineEffects(combat, tPoise).some((e) => e.text?.includes('霸刀裂甲'))).toBe(true)
    expect(foes[0]!.statuses.some((s) => s.id === 'exposed' && s.turns >= 2)).toBe(true)
    expect(pc.passiveState?.poiseUsedTurn).toBe(true)

    // Lv.11 擊殺敵人重置本回合破勢冷卻並 +1 AP
    foes[0]!.hp = 1
    const apBeforeKill = pc.ap
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(pc.passiveState?.poiseUsedTurn).toBe(false)
    expect(pc.ap).toBe(apBeforeKill - 2 + 1)

    // Lv.15 金剛不動霸體：霸體下受近戰傷害反震 1d8 + str
    foes[1]!.pos = { x: 5, y: 3 }
    foes[1]!.baseMods.hit = 40
    foes[1]!.baseMods.damage = 15
    pc.baseMods.evade = -30
    const foeHpBefore = foes[1]!.hp
    const tCounter = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tCounter).some((n) => n.includes('金剛不動霸體'))).toBe(true)
    expect(foes[1]!.hp).toBeLessThan(foeHpBefore)
  })
})

describe('22. Wufu · Grandmaster Meridian Qi (wufu_qimai)', () => {
  it('Lv.3 evade+1/init+2 & poise +1 AP +1d6 force, Lv.7 meridian_seal (respecting Boss controlGuard), Lv.11 30% melee reduce + force reflect', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'wufu',
      subclassId: 'wufu_qimai',
      level: 15,
      enemies: [['goblin', 1]],
    })
    expect(modsOf(pc, combat).evade).toBeGreaterThanOrEqual(1)
    expect(modsOf(pc, combat).hit).toBeGreaterThanOrEqual(2)

    foes[0]!.boss = true
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.apMax = 9
    pc.ap = 9

    // 非攻擊技 -> 普攻觸發破勢 -> Lv.3 周天氣脈 (+1 AP, +1d6 內勁) + Lv.7 點穴截脈 (meridian_seal，觸發 Boss controlGuard!)
    act(state, { type: 'ability', ability: 'sc_qimai_taiji_redirect' })
    const apBefore = pc.ap
    const tPoise = combat.timeline.length
    act(state, { type: 'attack', target: foes[0]!.id })
    expect(timelineNotes(combat, tPoise).some((n) => n.includes('周天氣脈'))).toBe(true)
    expect(pc.ap).toBe(apBefore - 2 + 1)
    // 若剛好未暴擊，應施加 meridian_seal 並啟動 Boss controlGuard（若暴擊則為倒地觸發 softCcGuard）
    const sealed = foes[0]!.statuses.some((s) => s.id === 'meridian_seal')
    if (sealed) {
      expect(foes[0]!.controlGuard).toBe(2)
    }

    // Lv.11 借力化勁：首次近戰受擊減傷 30% 並反震內勁
    foes[0]!.statuses = []
    foes[0]!.abilities = []
    foes[0]!.ap = 4
    foes[0]!.apMax = 4
    foes[0]!.baseMods.hit = 40
    foes[0]!.baseMods.damage = 20
    pc.baseMods.evade = -30
    const foeHpBefore = foes[0]!.hp
    const tRef = combat.timeline.length
    act(state, { type: 'end_turn' })
    expect(timelineNotes(combat, tRef).some((n) => n.includes('借力化勁'))).toBe(true)
    expect(foes[0]!.hp).toBeLessThan(foeHpBefore)
  })

  it('BUG CHECK #1: Lv.15 qimai_heaven_earth_qi deflecting buff at turn start must NOT be immediately deleted by startTurn', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'wufu',
      subclassId: 'wufu_qimai',
      level: 15,
      enemies: [['goblin', 1]],
    })
    foes[0]!.ap = 0
    pc.ap = 3 // 留氣 >= 2 AP 結束回合
    act(state, { type: 'end_turn' })
    // 回到主角下回合開始時，應持有「偏轉 (deflecting)」狀態供本回合防禦！
    expect(currentActor(combat)?.id).toBe('pc')
    expect(pc.statuses.some((s) => s.id === 'deflecting')).toBe(true)
  })

  it('BUG CHECK #2: Lv.15 qimai_heaven_earth_qi max(str, dex) must apply to its own Qi Mai melee skills (sc_qimai_acupoint_finger)', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'wufu',
      subclassId: 'wufu_qimai',
      level: 15,
      attrs: { str: 22, dex: 10 }, // mod(str)=+6 vs mod(dex)=+0
      enemies: [['goblin', 1]],
    })
    makeEasyTarget(foes[0]!)
    pc.ap = 6
    const t0 = combat.timeline.length
    act(state, { type: 'ability', ability: 'sc_qimai_acupoint_finger', target: foes[0]!.id })
    const roll = combat.timeline.slice(t0).find((e) => e.actor === 'pc' && e.roll)?.roll
    // 應取 max(力量 22, 靈巧 10) = 力量 (+6)，而非寫死的靈巧 (+0)
    expect(roll?.parts?.some((p) => p.label === '力量' && p.value === 6)).toBe(true)
  })
})

describe('23. Xianshi · Flying Sword Cultivator (xianshi_jianxiu)', () => {
  it('Lv.3 start 2 swordIntent & cap 4 + force/slashing gain, Lv.7 crit-2 at 4 intent & 1d6 chase, Lv.11 force/slashing+10% & ignore DR, Lv.15 max-intent +15% & kill 2d6 slash', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'xianshi',
      subclassId: 'xianshi_jianxiu',
      level: 15,
      enemies: [['goblin', 2]],
    })
    expect(xianshiMaxSwordIntent(pc)).toBe(4)
    expect(pc.passiveState?.swordIntent).toBe(2)
    expect(offenseMult(pc, 'force')).toBeCloseTo(1.1, 3)
    expect(offenseMult(pc, 'slashing')).toBeCloseTo(1.1, 3)

    makeEasyTarget(foes[0]!)
    makeEasyTarget(foes[1]!)
    makeSureHit(pc)
    pc.ap = 9
    pc.slots = [4, 4, 4, 4]

    // 施放雙儀飛劍訣（2 擊奧術）-> 凝聚劍意並觸發 1d6 飛劍追傷（無視 DR）
    const t0 = combat.timeline.length
    act(state, { type: 'ability', ability: 'sc_jian_twin_flying_swords', target: foes[0]!.id })
    expect(pc.passiveState!.swordIntent!).toBeGreaterThanOrEqual(3)
    expect(timelineNotes(combat, t0).some((n) => n.includes('養劍葫'))).toBe(true)

    // 滿 4 道劍意 -> Lv.15 一劍破萬法單體/直線 +15%，且擊殺對最弱殘敵斬 2d6
    pc.passiveState!.swordIntent = 4
    pc.usedTurn = {}
    foes[0]!.hp = 1
    const foe1HpBefore = foes[1]!.hp
    const tKill = combat.timeline.length
    act(state, { type: 'ability', ability: 'sc_jian_twin_flying_swords', target: foes[0]!.id })
    expect(timelineEffects(combat, tKill).some((e) => e.text?.includes('一劍破萬法'))).toBe(true)
    expect(timelineNotes(combat, tKill).some((n) => n.includes('劍光飛斬'))).toBe(true)
    expect(foes[1]!.hp).toBeLessThan(foe1HpBefore)
  })
})

describe('24. Xianshi · Five-Element Talisman Master (xianshi_fulu)', () => {
  it('Lv.3 +0.25 additive five-element bonus & talisman_hex, Lv.11 2-shift slot refund +1 AP (perCombat 2), Lv.15 DC+2 & ignore 50% elemental resist', () => {
    const { state, combat, pc, foes } = setupBattle({
      classId: 'xianshi',
      subclassId: 'xianshi_fulu',
      level: 15,
      enemies: [['goblin', 1]],
      extraAbilities: ['fire_bolt', 'ray_of_frost', 'shocking_grasp', 'burning_hands'],
    })
    makeEasyTarget(foes[0]!)
    makeSureHit(pc)
    pc.apMax = 9
    pc.ap = 9
    pc.slots = [4, 4, 4, 4]

    // 第 1 次打火焰（建立前次屬性）-> 第 2 次打寒冰（第 1 次五行相生：+25% 加算 + 掛五行鎮煞）
    act(state, { type: 'ability', ability: 'fire_bolt', target: foes[0]!.id })
    pc.usedTurn = {} // 允許同測試連續驗證切換
    const tShift1 = combat.timeline.length
    act(state, { type: 'ability', ability: 'ray_of_frost', target: foes[0]!.id })
    expect(timelineNotes(combat, tShift1).some((n) => n.includes('相生符法') && n.includes('+25%'))).toBe(true)
    expect(foes[0]!.statuses.some((s) => s.id === 'talisman_hex')).toBe(true)

    // Lv.15 對帶五行鎮煞目標 DC +2 且無視 50% 非免疫元素抗性
    expect(subclassSaveDcBonus(pc, foes[0]!)).toBe(2)
    foes[0]!.resist.lightning = -0.5 // 50% 閃電抗性 -> 貫穿 50% 後應為 0.75×
    pc.usedTurn = {}
    const tShift2 = combat.timeline.length
    act(state, { type: 'ability', ability: 'shocking_grasp', target: foes[0]!.id })
    expect(timelineEffects(combat, tShift2).some((e) => e.text?.includes('五行圓融'))).toBe(true)
    expect(pc.passiveState?.subState?.fuluRefundReady).toBe(true)

    // Lv.11 累計 2 次五行相生後，下次施放 1–4 環法術返還環位並 +1 AP
    const slot1Before = pc.slots[0]!
    const apBefore = pc.ap
    const tRef = combat.timeline.length
    act(state, { type: 'ability', ability: 'burning_hands', tile: foes[0]!.pos })
    expect(timelineNotes(combat, tRef).some((n) => n.includes('靈符節流'))).toBe(true)
    expect(pc.slots[0]).toBe(slot1Before) // 耗 1 還 1，不減！
    expect(pc.ap).toBe(apBefore - abilityApCost(abilities.burning_hands!, pc) + 1)
  })

  it('BUG CHECK: Lv.7 fulu_golden_ward on all_allies support skill (sc_fulu_golden_ward_talisman) must also shield allies, not only caster', () => {
    const { state, combat, pc, allies } = setupBattle({
      classId: 'xianshi',
      subclassId: 'xianshi_fulu',
      level: 7,
      attrs: { fai: 20 },
      allies: [{ id: 'ally1', classId: 'fighter', level: 7 }],
      enemies: [['goblin', 1]],
    })
    pc.ap = 6
    const t0 = combat.timeline.length
    // 施放本分支 7 級全體友軍護盾技「太乙護身靈符」
    act(state, { type: 'ability', ability: 'sc_fulu_golden_ward_talisman' })
    // 規格：「為受術目標與施法者自身附加 6 + 信仰修正點金光臨時護盾」
    // 因為 targets[0] 是 pc 自己，info.target.id === caster.id 導致友軍完全沒收到金光護壇！
    expect(timelineNotes(combat, t0).some((n) => n.includes('金光護壇') && n.includes(allies[0]!.name))).toBe(true)
  })
})

// ============================================================================
// 3. 五大防超模平衡護欄不變量測試 (All 5 Balance Guardrails Invariants)
// ============================================================================

describe('All 5 Balance Guardrails Invariant Verification', () => {
  it('Guardrail #1 (grantBonusAp): AP <= 9, apGainedTurn <= 4, passiveBonusApTurn <= 2 across passive/gear/skill', () => {
    const { pc } = setupBattle({
      classId: 'rogue',
      subclassId: 'rogue_assassin',
      level: 20,
      attrs: { dex: 30, cha: 30 },
      enemies: [['goblin', 1]],
    })
    pc.apMax = 9
    pc.ap = 2
    pc.apGainedTurn = 0
    pc.passiveState = { ...(pc.passiveState ?? {}), passiveBonusApTurn: 0 }

    // 連續觸發 5 次被動回 AP -> 總被動 AP 硬頂為 2
    const p1 = grantBonusAp(pc, 1, { source: 'passive' })
    const p2 = grantBonusAp(pc, 1, { source: 'passive' })
    const p3 = grantBonusAp(pc, 1, { source: 'passive' })
    expect(p1 + p2 + p3).toBe(2)
    expect(pc.passiveState.passiveBonusApTurn).toBe(2)

    // 再疊裝備與技能回 AP -> 單回合總額外 AP 硬頂為 4
    const g1 = grantBonusAp(pc, 2, { source: 'gear' })
    const s1 = grantBonusAp(pc, 3, { source: 'skill' })
    expect(g1).toBe(2)
    expect(s1).toBe(0)
    expect(pc.apGainedTurn).toBeLessThanOrEqual(4)
    expect(pc.ap).toBeLessThanOrEqual(9)

    // 即使從 8 AP 開始、allowOverMax=+2，非 time_stop 仍不可突破全局硬頂 9
    pc.ap = 8
    pc.apGainedTurn = 0
    const capped = grantBonusAp(pc, 4, { source: 'skill', allowOverMax: 2 })
    expect(pc.ap).toBeLessThanOrEqual(9)
    expect(capped).toBe(1)
  })

  it('Guardrail #2 (defenseMult): Bear Totem + Rage + 5-stack Blood Rage + heavy resist NEVER drops below 0.25 (non-immune)', () => {
    const { combat, pc } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_totem',
      level: 15,
      enemies: [['goblin', 1]],
    })
    pc.statuses.push(
      { id: 'raging', turns: 3, source: 'pc' },
      { id: 'iron_unyielding', turns: 2, source: 'pc' },
    )
    pc.resist = { physical: -0.5, fire: -0.5, elemental: -0.5, all: -0.5 }
    pc.hp = 1
    syncBloodRage(pc)
    expect(calcBloodRageStacks(pc.hp, pc.maxHp)).toBe(5)

    for (const dmgType of ['slashing', 'bludgeoning', 'piercing', 'fire', 'cold', 'lightning', 'radiant', 'necrotic', 'force']) {
      expect(defenseMult(pc, dmgType, combat), `defenseMult(${dmgType})`).toBeGreaterThanOrEqual(0.25)
    }
    // 絕對免疫 (-1.0) 仍必須正確為 0
    pc.resist.poison = -1
    expect(defenseMult(pc, 'poison', combat)).toBe(0)
  })

  it('Guardrail #3 (offenseMult): stacked buffs + blood rage + extraAdditive NEVER exceed 2.10', () => {
    const { pc } = setupBattle({
      classId: 'barbarian',
      subclassId: 'barbarian_berserker',
      level: 15,
      enemies: [['goblin', 1]],
    })
    pc.offense = { slashing: 0.8, physical: 0.8, all: 0.8 }
    pc.hp = 1
    syncBloodRage(pc) // +0.5
    expect(offenseMult(pc, 'slashing', 0.5)).toBe(2.1)
    expect(offenseMult(pc, 'slashing', 5.0)).toBe(2.1)
    // 驗證 1.85 以上線性衰減 50%：raw = 2.05 -> 1.85 + 0.20*0.5 = 1.95
    pc.offense = { slashing: 0.55 }
    pc.hp = pc.maxHp
    syncBloodRage(pc)
    expect(offenseMult(pc, 'slashing', 0.5)).toBeCloseTo(1.95, 4)
  })

  it('Guardrail #4 (critFloor): steady-state crit threshold NEVER drops below 15 even with maxed DEX/CHA + perks + Champion + Wolf aura', () => {
    // 直接驗證自然骰 14 不會暴擊（對照 luckyThreshold 原始值可能 < 15，但 attackRoll 硬地板鎖死 >= 15）
    const maxedAttrs = { str: 20, dex: 30, int: 20, fai: 20, cha: 30 }
    expect(luckyThreshold(maxedAttrs, 5)).toBeLessThan(15) // raw 未鎖前 < 15

    let checkedNat14 = false
    for (let seed = 1; seed <= 100 && !checkedNat14; seed++) {
      const { state, combat, pc, foes } = setupBattle({
        classId: 'fighter',
        subclassId: 'fighter_champion',
        level: 15,
        seed,
        attrs: maxedAttrs,
        enemies: [['goblin', 1]],
      })
      pc.baseMods.crit = (pc.baseMods.crit ?? 0) + 5
      pc.statuses.push({ id: 'totem_wolf_aura', turns: 2, source: 'pc' })
      makeEasyTarget(foes[0]!)
      makeSureHit(pc)
      const before = combat.timeline.length
      act(state, { type: 'attack', target: foes[0]!.id })
      const entry = combat.timeline.slice(before).find((e) => e.actor === 'pc' && e.roll)
      if (entry?.roll?.natural === 14) {
        expect(entry.result).not.toBe('critical')
        checkedNat14 = true
      }
    }
    expect(checkedNat14).toBe(true)
  })

  it('Guardrail #5 (bossSoftCcGuard): hitting a Boss twice with soft CC enforces 1T duration + 1T lockout', () => {
    const softCcList: { abilityId: string; classId: string; subclassId: string; statusId: string }[] = [
      { abilityId: 'sc_hunter_pinning_net', classId: 'ranger', subclassId: 'ranger_hunter', statusId: 'restrained' },
      { abilityId: 'sc_devo_turn_unholy', classId: 'paladin', subclassId: 'paladin_devotion', statusId: 'blinded' },
      { abilityId: 'sc_gloom_nightmare_volley', classId: 'ranger', subclassId: 'ranger_gloom_stalker', statusId: 'frightened' },
      { abilityId: 'sc_bm_grand_tactician', classId: 'fighter', subclassId: 'fighter_battle_master', statusId: 'disarmed' },
    ]
    for (const tc of softCcList) {
      const { state, combat, pc, foes } = setupBattle({
        classId: tc.classId,
        subclassId: tc.subclassId,
        level: 15,
        enemies: [['goblin', 1]],
      })
      const boss = foes[0]!
      boss.boss = true
      boss.traits = []
      boss.baseMods.save = -40
      makeEasyTarget(boss)
      makeSureHit(pc)
      pc.ap = 9
      const isRangedCc = Boolean(abilities[tc.abilityId]?.range && abilities[tc.abilityId]!.range! >= 5 && abilities[tc.abilityId]!.damage?.some((d) => d.weapon))
      if (isRangedCc) {
        pc.weapon = { ...pc.weapon, range: 6 }
        boss.pos = { x: pc.pos!.x + 3, y: pc.pos!.y }
      }

      // 第 1 次施加軟控 -> 最多 1 回合且建立 softCcGuard[statusId] = 2
      act(state, { type: 'ability', ability: tc.abilityId, target: boss.id, tile: boss.pos })
      const applied = boss.statuses.find((s) => s.id === tc.statusId)
      expect(applied, `Boss should receive ${tc.statusId} on 1st hit`).toBeDefined()
      expect(applied!.turns).toBe(1)
      expect(boss.softCcGuard?.[tc.statusId]).toBe(2)

      // 立即再次施加（解除冷卻模擬第二名隊友連續控場）-> 必須被軟控鎖擋下！
      pc.usedTurn = {}
      pc.usedCombat = {}
      pc.ap = 9
      const t2 = combat.timeline.length
      act(state, { type: 'ability', ability: tc.abilityId, target: boss.id, tile: boss.pos })
      expect(timelineNotes(combat, t2).some((n) => n.includes('層主抵抗了控制'))).toBe(true)

      // Boss 結束 1 回合 -> softCcGuard 從 2 降到 1（仍處於 1 回合鎖定期，不可連續控！）
      boss.ap = 0
      act(state, { type: 'end_turn' })
      expect(boss.softCcGuard?.[tc.statusId]).toBe(1)
      boss.pos = isRangedCc ? { x: pc.pos!.x + 3, y: pc.pos!.y } : { x: pc.pos!.x + 1, y: pc.pos!.y }
      pc.statuses = []
      pc.usedTurn = {}
      pc.usedCombat = {}
      pc.ap = 9
      const t3 = combat.timeline.length
      act(state, { type: 'ability', ability: tc.abilityId, target: boss.id, tile: boss.pos })
      expect(timelineNotes(combat, t3).some((n) => n.includes('層主抵抗了控制'))).toBe(true)

      // Boss 再結束 1 回合 -> softCcGuard 歸零刪除，可再次施加
      act(state, { type: 'end_turn' })
      expect(boss.softCcGuard?.[tc.statusId]).toBeUndefined()
    }
  })
})

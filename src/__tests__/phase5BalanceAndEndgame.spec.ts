import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import worldbook from '../../data/worldbook/elondia.worldbook.json'
import { builtinMonsterIcon } from '@/engine/builtinIcons'
import { bossBrokenDamageMult, bossProfileFor } from '@/engine/bossMechanics'
import { abilityQuality, createNpc, createPlayer, maxHpFor, recalc } from '@/engine/character'
import { act, combatant, finishCombat, startCombat, type CombatState } from '@/engine/combat'
import { abilities, combatClasses, enemies, itemDef } from '@/engine/data'
import { gearBonuses, gearKnown, gearSummary, generateLoadout, syncGear } from '@/engine/gear'
import { collectEquippedTriggersAndSets, rollCraftTrigger } from '@/engine/gearTriggers'
import { Rng } from '@/engine/rng'
import { learnFromMentor, mentorCatalogFor, mentorLearnBlocked } from '@/engine/skillTracks'
import { newGame } from '@/engine/state'
import { unlockSubClass } from '@/engine/subclasses'
import { ALL_WORLD_BOSSES, MYTHIC_WORLD_BOSSES, WORLD_BOSSES, worldBossById } from '@/engine/worldBoss'
import { loreItems, pickLore, type Worldbook } from '@/narrator/lore'
import type { Character, GameState } from '@/engine/types'

/** 簡易自動戰鬥驅動器（控制我方全體用 AI 決策風格自動推演至勝負或回合上限） */
function autoBattle(state: GameState, maxSteps = 220): {
  status: CombatState['status']
  rounds: number
  phasesTriggered: number
  shieldBroken: boolean
  bossHpLeft: number
  bossMaxHp: number
  steps: number
} {
  const combat = state.combat!
  let steps = 0
  let shieldBroken = false
  while (combat.status === 'ongoing' && steps < maxSteps) {
    steps++
    const cur = combat.combatants.find((c) => c.id === combat.order[combat.turn])
    if (!cur || cur.side !== 'party') {
      // 安全保護：不應停在非玩家單位
      break
    }
    const foes = combat.combatants.filter((c) => c.side === 'enemy' && c.hp > 0 && !c.fled)
    if (!foes.length) break
    const target = foes.find((f) => f.boss || f.headliner) ?? foes[0]!

    // 把場地清空障礙並拉近到可攻擊範圍（純數值節奏模擬，避免簡單 AI 卡地形）
    if (combat.grid && cur.pos && target.pos) {
      const dx = Math.abs(cur.pos.x - target.pos.x)
      const dy = Math.abs(cur.pos.y - target.pos.y)
      if (Math.max(dx, dy) > 1) {
        // 移到目標身旁或保持遠程距離
        cur.pos = { x: Math.max(0, target.pos.x - 1), y: target.pos.y }
      }
    }

    // 優先搶救瀕死隊友或低血治療
    const allies = combat.combatants.filter((c) => c.side === 'party' && !c.fled && c.vitalState !== 'downed')
    const hurtAlly = allies.find((a) => a.vitalState === 'dying' || a.hp / Math.max(1, a.maxHp) < 0.55)
    let acted = false

    if (hurtAlly) {
      const healAb = cur.abilities
        .map((id) => abilities[id])
        .find((a) => a && (a.heal || a.revive) && (a.ap ?? 2) <= cur.ap && (a.type !== 'spell' || (cur.slots[(a.circle ?? 1) - 1] ?? 0) > 0) && !(a.uses?.per_combat && (cur.usedCombat[a.id] ?? 0) >= a.uses.per_combat))
      if (healAb) {
        try {
          act(state, {
            type: 'ability',
            ability: healAb.id,
            ...(healAb.target === 'ally' || healAb.target === 'ally_or_downed' ? { target: hurtAlly.id } : {}),
            ...(healAb.type === 'spell' ? { circle: healAb.circle ?? 1 } : {}),
          })
          acted = true
        } catch {
          acted = false
        }
      }
    }

    if (!acted) {
      // 優先使用神話技／高階傷害技能，否則普攻
      const dmgAbs = cur.abilities
        .map((id) => abilities[id])
        .filter((a): a is NonNullable<typeof a> =>
          !!a && !!a.damage?.length && (a.ap ?? 2) <= cur.ap
          && (a.type !== 'spell' || (cur.slots[(a.circle ?? 1) - 1] ?? 0) > 0)
          && !(a.uses?.per_combat && (cur.usedCombat[a.id] ?? 0) >= a.uses.per_combat)
          && !(a.uses?.per_turn && (cur.usedTurn[a.id] ?? 0) >= a.uses.per_turn),
        )
        .sort((x, y) => (y.unlock ?? (y.circle ?? 1) * 2) - (x.unlock ?? (x.circle ?? 1) * 2))

      for (const ab of dmgAbs) {
        try {
          act(state, {
            type: 'ability',
            ability: ab.id,
            ...(ab.target === 'enemy' ? { target: target.id } : {}),
            ...(ab.type === 'spell' ? { circle: ab.circle ?? 1 } : {}),
          })
          acted = true
          break
        } catch {
          // 繼續嘗試下一個
        }
      }
    }

    if (!acted && cur.ap >= 2) {
      try {
        act(state, { type: 'attack', target: target.id })
        acted = true
      } catch {
        acted = false
      }
    }

    for (const f of foes) {
      if ((f.bossState?.brokenTurns ?? 0) > 0) shieldBroken = true
    }

    if (!acted && combat.status === 'ongoing') {
      act(state, { type: 'end_turn' })
    }
  }
  const boss = combat.combatants.find((c) => c.side === 'enemy' && (c.boss || c.headliner))
  return {
    status: combat.status,
    rounds: combat.round,
    phasesTriggered: boss?.bossState?.triggeredPhases.length ?? 0,
    shieldBroken,
    bossHpLeft: boss?.hp ?? 0,
    bossMaxHp: boss?.maxHp ?? 0,
    steps,
  }
}

function buildHero(
  id: string,
  name: string,
  classId: string,
  level: number,
  subClassId?: string,
  gearPreset?: { bossId?: string },
  seed = 101,
): Character {
  const rng = new Rng(seed)
  const c = createNpc(
    { id, name, race: 'human', class: classId, level, location: 'soriel', hire_cc: 0, personality: '沉穩' } as never,
    rng,
  )
  c.isPlayer = id === 'pc'
  c.gear = generateLoadout(classId, level, rng, 'human')
  if (subClassId) {
    c.subClasses = [{ classId: subClassId, xp: 5000, unlocked: true }]
    c.activeSubClass = subClassId
  }
  if (level >= 22) {
    const mythic = Object.values(abilities).find((a) => a.quality === 'mythic' && a.classes.includes(classId))
    if (mythic && !c.abilities.includes(mythic.id)) c.abilities.push(mythic.id)
  }
  if (gearPreset?.bossId) {
    const wb = worldBossById(gearPreset.bossId)
    if (wb) {
      for (const fg of wb.fixedGear) {
        const slot =
          fg.spec.base === 'greatsword' || fg.spec.base === 'halberd' || fg.spec.base === 'spellstaff' || fg.spec.base === 'rapier' || fg.spec.base === 'longsword'
            ? 'main_hand'
            : fg.spec.base === 'plate' || fg.spec.base === 'scale_mail' || fg.spec.base === 'robe'
              ? 'body'
              : fg.spec.base === 'ring_swift'
                ? 'ring_1'
                : 'accessory'
        c.gear[slot] = { name: fg.name, spec: fg.spec }
      }
    }
  }
  syncGear(c, c.weapon)
  recalc(c)
  c.hp = c.maxHp
  return c
}

describe('Phase 5: Endgame Content, Mythic Skills, Gear Triggers, Boss Phases & Balance', () => {
  it('defines 12 main-class-exclusive mythic skills and enforces main-class-only + Lv.21+ gates', () => {
    const classIds = Object.keys(combatClasses)
    expect(classIds.length).toBe(12)

    const mythicSkills = Object.values(abilities).filter((a) => abilityQuality(a) === 'mythic')
    expect(mythicSkills.length).toBe(12)

    for (const cid of classIds) {
      const own = mythicSkills.filter((a) => a.classes.includes(cid))
      expect(own.length, `class ${cid} should have 1 mythic skill`).toBe(1)
      expect(own[0]!.classes).toEqual([cid])
      expect(own[0]!.unlock).toBeGreaterThanOrEqual(21)
    }

    // 測試導師傳授門禁：Lv.22 主職可學、Lv.20 不可學、副職絕對不可學
    const state = newGame({ name: '亞瑟', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 777 })
    state.money_cc = 50000
    const pc = state.party[0]!
    pc.level = 20
    recalc(pc)

    const fighterMythic = abilities.mythic_blade_dominion!
    const wizardMythic = abilities.mythic_astral_cataclysm!

    // Lv.20 生命層級 5 不可學神話技
    expect(mentorLearnBlocked(state, pc, fighterMythic)).toContain('生命層級不足')

    // 升到 Lv.22 並解鎖法師副職
    pc.level = 22
    recalc(pc)
    unlockSubClass(state, pc.id, 'wizard', { free: true })

    // 副職法師的神話技被鎖死（副職最高僅 epic）
    const subBlocked = mentorLearnBlocked(state, pc, wizardMythic)
    expect(subBlocked).toBeTruthy()
    expect(subBlocked).toMatch(/副職|最高|主職/)

    // 主職戰士的神話技可於導師清單中正常習得
    const offers = mentorCatalogFor(state, pc, 'martial')
    const fOffer = offers.find((o) => o.ability.id === fighterMythic.id)
    expect(fOffer).toBeDefined()
    expect(fOffer!.via).toBe('main')
    expect(fOffer!.blocked).toBeNull()

    learnFromMentor(state, pc.id, fighterMythic.id, '戰技教頭')
    expect(pc.abilities).toContain(fighterMythic.id)
  })

  it('registers 10 Lv.21-30 endgame monsters, 5 Mythic World Bosses, valid items, and all 15 WebP icons without breaking 32-town contract', () => {
    expect(WORLD_BOSSES.length).toBe(32)
    expect(MYTHIC_WORLD_BOSSES.length).toBe(5)
    expect(ALL_WORLD_BOSSES.length).toBe(37)

    const endgameMinions = Object.values(enemies).filter((e) => e.id.startsWith('mythic_'))
    expect(endgameMinions.length).toBe(10)
    for (const m of endgameMinions) {
      expect(m.level).toBeGreaterThanOrEqual(21)
      expect(m.level).toBeLessThanOrEqual(30)
      for (const abId of m.abilities ?? []) expect(abilities[abId]).toBeDefined()
      expect(builtinMonsterIcon(m.id)).toContain(`${m.id}.webp`)
      expect(existsSync(resolve(process.cwd(), 'public/icons/monsters', `${m.id}.webp`))).toBe(true)
    }

    const expectedLevels = [22, 24, 26, 28, 30]
    MYTHIC_WORLD_BOSSES.forEach((b, i) => {
      const def = enemies[b.id]
      expect(def).toBeDefined()
      expect(def!.level).toBe(expectedLevels[i])
      expect(worldBossById(b.id)?.id).toBe(b.id)
      expect(itemDef(b.tokenItem)).toBeDefined()
      for (const fi of b.fixedItems) expect(itemDef(fi.item)).toBeDefined()
      expect(b.fixedGear.length).toBe(2)
      for (const fg of b.fixedGear) expect(gearKnown(fg.spec), `invalid gear spec on ${fg.name}`).toBe(true)
      expect(b.fixedGear[0]!.spec.setId).toBeTruthy()
      expect(b.fixedGear[0]!.spec.setId).toBe(b.fixedGear[1]!.spec.setId)
      expect(builtinMonsterIcon(b.id)).toContain(`${b.id}.webp`)
      expect(existsSync(resolve(process.cwd(), 'public/icons/monsters', `${b.id}.webp`))).toBe(true)
    })
  })

  it('activates Boss multi-phase shields, clamps one-shot phase skipping, and triggers Shield Break vulnerability', () => {
    const state = newGame({ name: '勇者', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 505 })
    state.party = [buildHero('pc', '勇者', 'fighter', 26, 'paladin', { bossId: 'wb_mythic_ashen_sovereign' }, 11)]

    const combat = startCombat(state, [['wb_mythic_astral_architect', 1]], { skipDeploy: true, surprise: 'party' })
    const pc = combatant(combat, 'pc')
    const boss = combat.combatants.find((c) => c.defId === 'wb_mythic_astral_architect')!
    expect(boss.boss).toBe(true)
    expect(bossProfileFor(boss)?.def.phases.length).toBe(3)

    // 把英雄擺在 Boss 旁並賦予極高必中單擊，驗證無法一刀跳過 75% 第一轉階段鎖線
    if (combat.grid) {
      combat.grid.tiles = combat.grid.tiles.map(() => 'ground')
      pc.pos = { x: 5, y: 3 }
      boss.pos = { x: 6, y: 3 }
    }
    combat.order = [pc.id, boss.id]
    combat.turn = 0
    pc.ap = 20
    pc.apMax = 20
    pc.baseMods.hit = 50
    pc.weapon = { ...pc.weapon, dice: '1d1+3500', range: 1 }

    act(state, { type: 'attack', target: boss.id })

    // 確認觸發了第一階段（75% 星軌重構）、未直接死亡，且展開相位護盾
    expect(boss.hp).toBeGreaterThan(0)
    expect(boss.bossState?.triggeredPhases).toContain(0)
    expect(boss.bossState?.phaseShield).toBeGreaterThan(0)
    expect(boss.tempHp).toBeGreaterThan(0)

    // 再補一擊打破相位護盾，確認觸發「破防震盪」（brokenTurns > 0, 易傷 ×1.25）
    pc.weapon = { ...pc.weapon, dice: '1d1+1200', range: 1 }
    act(state, { type: 'attack', target: boss.id })
    expect(boss.bossState?.brokenTurns).toBeGreaterThan(0)
    expect(bossBrokenDamageMult(boss)).toBeCloseTo(1.25, 4)
  })

  it('activates 2-piece Mythic gear sets, combat trigger affixes, and high-tier craft infusion', () => {
    const hero = buildHero('pc', '星耀騎士', 'fighter', 25, 'paladin', { bossId: 'wb_mythic_astral_architect' }, 22)
    const { triggers, activeSets } = collectEquippedTriggersAndSets(hero)
    expect(activeSets.map((s) => s.id)).toContain('set_astral_architect')
    expect(triggers).toContain('turn_regen_shield')
    expect(triggers).toContain('cast_arcane_shield')

    // 常駐套裝加成合入 gearBonuses（星界織夢 2 件套：save +2, offense.all +0.15）
    const gb = gearBonuses(hero)
    expect(gb.offense.all).toBeGreaterThanOrEqual(0.15)

    // 裝備摘要展示詞條與套裝
    const summary = gearSummary(hero.gear.body!.spec)
    expect(summary).toContain('觸發【')
    expect(summary).toContain('套裝【星界織夢】')

    // 開戰獲得星界織夢 45 點護盾（我方先手，確認開戰即擁有 ≥ 45 點護盾）
    const state = newGame({ name: '星耀騎士', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 99 })
    state.party = [hero]
    const combat = startCombat(state, [['mythic_rift_stalker', 1]], { skipDeploy: true, surprise: 'party' })
    const pcUnit = combatant(combat, 'pc')
    expect(pcUnit.gearSets).toContain('set_astral_architect')
    expect(pcUnit.tempHp).toBeGreaterThanOrEqual(45)

    // 高階鍛造（Tier 5+ epic/legendary）自動賦能戰鬥觸發詞條
    const rng = new Rng(1234)
    expect(rollCraftTrigger('main_hand', 5, 'epic', ['lightning'], rng)).toBe('crit_lightning')
    expect(rollCraftTrigger('main_hand', 6, 'legendary', ['cold'], rng)).toBe('hit_frost_nova')
    expect(rollCraftTrigger('body', 3, 'rare', ['fire'], rng)).toBeUndefined()
  })

  it('retrieves all Phase 5 Worldbook entries (#66-#71) for mythic skills, bosses, monsters, sets, and boss tactics', () => {
    const book = worldbook as unknown as Worldbook
    for (const uid of ['66', '67', '68', '69', '70', '71']) {
      expect(book.entries[uid], `worldbook entry #${uid} missing`).toBeDefined()
      expect(book.entries[uid]!.key.length).toBeGreaterThan(0)
    }
    const items = loreItems(book, {}, [])
    const checkMatch = (query: string, expectedUid: number) => {
      const sel = pickLore(items, { text: query }, { budgetChars: 30000 })
      const allPicked = [...sel.constant, ...sel.triggered]
      expect(allPicked.some((m) => m.uid === expectedUid), `query "${query}" should trigger worldbook #${expectedUid}`).toBe(true)
    }
    checkMatch('主角領悟了神話奧義萬劍歸宗與天國復生', 66)
    checkMatch('討伐焦土太陽王座的灰燼皇冠・索拉里斯與深海歸墟・利維坦', 67)
    checkMatch('直面蝕時古龍・克羅諾瓦與星界織夢者・阿斯特瑞亞的萬象歸零', 68)
    checkMatch('遭遇裂隙追獵者與編年時序哨兵', 69)
    checkMatch('啟動星界織夢神話套裝與破曉聖裁觸發詞條', 70)
    checkMatch('世界首領展開相位護盾，兩回合內擊破觸發破防震盪', 71)
  })

  it('scales Lv.1-30 NPCs cleanly without wasting attribute points past the cap', () => {
    const rng = new Rng(314)
    const npc1 = createNpc({ id: 'n1', name: '新兵', race: 'human', class: 'fighter', level: 1, location: 'soriel', hire_cc: 0 } as never, rng)
    const npc15 = createNpc({ id: 'n15', name: '精銳', race: 'human', class: 'fighter', level: 15, location: 'soriel', hire_cc: 0 } as never, rng)
    const npc30 = createNpc({ id: 'n30', name: '神話宗師', race: 'human', class: 'fighter', level: 30, location: 'soriel', hire_cc: 0 } as never, rng)

    expect(npc30.maxHp).toBeGreaterThan(npc15.maxHp)
    expect(npc15.maxHp).toBeGreaterThan(npc1.maxHp)
    const sumAttrs = (c: Character) => Object.values(c.attrs).reduce((s, v) => s + v, 0)
    expect(sumAttrs(npc30)).toBeGreaterThan(sumAttrs(npc15))
    expect(npc30.abilities.some((id) => abilityQuality(abilities[id]!) === 'mythic')).toBe(true)
  })

  it('passes full-line combat balance simulations from Lv.1 hardcore starter to Lv.30 Mythic World Bosses', () => {
    // 1. Lv.1 硬核新手小隊（戰士 + 牧師，起始 [11,10,10,9,8]）vs Lv.1 哥布林／巨鼠
    let lv1Wins = 0
    for (let i = 0; i < 6; i++) {
      const st = newGame({ name: '新兵', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 1000 + i })
      const healer = createPlayer('見習牧師', 'human', 'cleric')
      healer.id = 'c_cleric'
      healer.isPlayer = false
      st.party.push(healer)
      startCombat(st, [['goblin', 1], ['giant_rat', 1]], { skipDeploy: true })
      const res = autoBattle(st, 120)
      if (res.status === 'victory') lv1Wins++
    }
    expect(lv1Wins, 'Lv.1 hardcore duo should reliably survive starter skirmish').toBeGreaterThanOrEqual(4)

    // 2. Lv.15 四人小隊（帶上實際遊戲會攜帶的精良裝備與進化/秘藥）vs 傳統世界 Boss「古森朽王・莫爾甘」
    let wb14Wins = 0
    let wb14Phases = 0
    let wb14Broken = 0
    for (let i = 0; i < 4; i++) {
      const st = newGame({ name: '隊長', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 2000 + i })
      st.party = [
        buildHero('pc', '隊長', 'fighter', 15, 'barbarian', undefined, 200 + i),
        buildHero('m2', '聖騎', 'paladin', 15, 'cleric', undefined, 210 + i),
        buildHero('m3', '法師', 'wizard', 15, 'xianshi', undefined, 220 + i),
        buildHero('m4', '牧師', 'cleric', 15, 'bard', undefined, 230 + i),
      ]
      startCombat(st, [['wb_dawnlight_forest_king', 1]], { skipDeploy: true })
      const res = autoBattle(st, 220)
      if (res.status === 'victory') wb14Wins++
      wb14Phases += res.phasesTriggered
      if (res.shieldBroken) wb14Broken++
    }

    // 3. Lv.24 終局神話小隊（雙職＋神話奧義＋2件套）vs Lv.22「灰燼皇冠・索拉里斯」
    let solarisWins = 0
    let solarisRounds = 0
    let solarisPhases = 0
    for (let i = 0; i < 4; i++) {
      const st = newGame({ name: '破曉領袖', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 3000 + i })
      st.party = [
        buildHero('pc', '破曉領袖', 'fighter', 24, 'paladin', { bossId: 'wb_dawnlight_forest_king' }, 300 + i),
        buildHero('m2', '影刃', 'rogue', 24, 'ranger', { bossId: 'wb_soriel_star_paladin' }, 310 + i),
        buildHero('m3', '秘法師', 'wizard', 24, 'xianshi', { bossId: 'wb_mythic_chronos_wyrm' }, 320 + i),
        buildHero('m4', '大牧首', 'cleric', 24, 'bard', { bossId: 'wb_dawnlight_forest_king' }, 330 + i),
      ]
      startCombat(st, [['wb_mythic_ashen_sovereign', 1]], { skipDeploy: true })
      const res = autoBattle(st, 260)
      if (res.status === 'victory') solarisWins++
      solarisRounds += res.rounds
      solarisPhases += res.phasesTriggered
    }

    // 4. Lv.30 神話畢業滿配小隊 vs Lv.30 至高終局首領「星界織夢者・阿斯特瑞亞」
    let astraeaWins = 0
    let astraeaPhases = 0
    let astraeaRounds = 0
    for (let i = 0; i < 4; i++) {
      const st = newGame({ name: '神域聖君', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 4000 + i })
      st.party = [
        buildHero('pc', '神域聖君', 'fighter', 30, 'barbarian', { bossId: 'wb_mythic_ashen_sovereign' }, 400 + i),
        buildHero('m2', '永夜刺客', 'rogue', 30, 'monk', { bossId: 'wb_mythic_crimson_empress' }, 410 + i),
        buildHero('m3', '編年法王', 'wizard', 30, 'xianshi', { bossId: 'wb_mythic_chronos_wyrm' }, 420 + i),
        buildHero('m4', '星穹牧首', 'cleric', 30, 'paladin', { bossId: 'wb_mythic_astral_architect' }, 430 + i),
      ]
      startCombat(st, [['wb_mythic_astral_architect', 1]], { skipDeploy: true })
      const res = autoBattle(st, 320)
      if (res.status === 'victory') {
        astraeaWins++
        const report = finishCombat(st)
        expect(report.outcome.summary).toBeTruthy()
      }
      astraeaPhases += res.phasesTriggered
      astraeaRounds += res.rounds
    }

    expect(wb14Phases, 'World Boss should trigger phase transitions during battle').toBeGreaterThanOrEqual(4)
    expect(wb14Broken, 'Lv.15 party should be able to break World Boss phase shield').toBeGreaterThanOrEqual(2)
    expect(solarisWins, 'Lv.24 mythic party should clear Lv.22 Solaris').toBeGreaterThanOrEqual(2)
    expect(solarisRounds / 4, 'Endgame boss fight should not be a 1-turn stomp').toBeGreaterThanOrEqual(2)
    expect(astraeaWins, 'Lv.30 fully built mythic squad should be able to clear Lv.30 Astraea').toBeGreaterThanOrEqual(2)
    expect(astraeaPhases, 'Astraea should reliably trigger multi-phase transitions').toBeGreaterThanOrEqual(8)
  })
})

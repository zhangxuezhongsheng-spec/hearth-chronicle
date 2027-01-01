// Phase 3 專項回歸測試：技能三軌分流 + 實戰熟練度與玩家自定義技能進化系統
import { describe, expect, it } from 'vitest'
import { act, combatAbilityDef, finishCombat, startCombat } from '@/engine/combat'
import { baseLearnable } from '@/engine/character'
import { abilities, cantripTomeDef, cantripTomeName, itemDef, skillTrackRules } from '@/engine/data'
import { useItem } from '@/engine/inventory'
import { pcOf } from '@/engine/party'
import { Rng } from '@/engine/rng'
import {
  evolutionStatusOf, evolveSkill, pendingEvolutionsOf, resolveEvolvedAbility,
  resolvedAbilityOf, validateEvolutionSelection,
} from '@/engine/skillEvolution'
import {
  allTomeCantrips, cantripTomeDeals, isBaseTrackAbility, isMentorTrackAbility,
  learnFromMentor, mentorCatalogFor, mentorLearnBlocked, rollChestCantripTome, rollCombatCantripTome,
} from '@/engine/skillTracks'
import { addItem, migrate, newGame, SAVE_SCHEMA } from '@/engine/state'
import { chooseSubclass } from '@/engine/subclasses'
import { buyDeal, shopState } from '@/engine/trade'

describe('Phase 3：技能三軌分流（基礎池 / 導師高階表 / 秘籍戲法池）', () => {
  it('軌 1：2–10 級升級基礎池完全不含非起始戲法，且只收錄基礎戰技與低環法術', () => {
    for (const classId of ['wizard', 'cleric', 'druid', 'bard', 'xianshi', 'fighter']) {
      const state = newGame({ name: '測試者', race: 'human', classId, seed: 5 })
      const pc = pcOf(state)
      pc.level = 8
      const pool = baseLearnable(pc)
      expect(pool.length).toBeGreaterThanOrEqual(3)
      expect(pool.some((a) => a.type === 'cantrip')).toBe(false)
      for (const a of pool) {
        expect(isBaseTrackAbility(a)).toBe(true)
      }
    }
  })

  it('軌 2：導師高階傳授表支援本職與 5E 衍生子職業（via: subclass）求學、扣費耗時，並嚴禁跨職或兄弟子職業偷學', () => {
    const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed: 11 })
    const pc = pcOf(state)
    pc.level = 15
    state.money_cc = 10000
    chooseSubclass(state, pc.id, 'fighter_battle_master')

    const catalog = mentorCatalogFor(state, pc)
    expect(catalog.length).toBeGreaterThan(5)
    expect(catalog.every((o) => isMentorTrackAbility(o.ability))).toBe(true)
    // 當前衍生子職業的高階專屬能力以 via: 'subclass' 列入導師目錄
    expect(catalog.some((o) => o.via === 'subclass' && o.ability.subclasses?.includes('fighter_battle_master'))).toBe(true)

    // 找一個主職可學高階戰技，正式向導師求學
    const mainOffer = catalog.find((o) => o.via === 'main' && !o.blocked && !o.learned)!
    expect(mainOffer).toBeDefined()
    const moneyBefore = state.money_cc
    const hourBefore = state.time.hour
    learnFromMentor(state, pc.id, mainOffer.ability.id, mainOffer.school.name)
    expect(pc.abilities).toContain(mainOffer.ability.id)
    expect(state.money_cc).toBe(moneyBefore - mainOffer.cost)
    expect((state.time.hour - hourBefore + 24) % 24).toBe(skillTrackRules.tracks.mentor_hours)

    // 他主職法術（如法師傳說法術）與兄弟子職業專屬技皆不可出現在清單內，且被導師系統嚴格攔截
    const wizardLegendary = abilities.meteor_swarm!
    expect(catalog.some((o) => o.ability.id === wizardLegendary.id)).toBe(false)
    expect(mentorLearnBlocked(state, pc, wizardLegendary)).toContain('不屬於主職業')
    expect(() => learnFromMentor(state, pc.id, wizardLegendary.id)).toThrow('不屬於主職業')

    const siblingExclusive = abilities.sc_champ_heroic_charge!
    expect(catalog.some((o) => o.ability.id === siblingExclusive.id)).toBe(false)
    expect(mentorLearnBlocked(state, pc, siblingExclusive)).toContain('其他子職業')
    expect(() => learnFromMentor(state, pc.id, siblingExclusive.id)).toThrow('其他子職業')
  })

  it('軌 3：全部 18 種戲法秘籍動態掛載至 itemDef，支援商店進貨、寶箱／怪物掉落與跨職研讀習得', () => {
    const cantrips = allTomeCantrips()
    expect(cantrips.length).toBeGreaterThanOrEqual(18)

    // 動態物品解析
    const tomeName = cantripTomeName('fire_bolt')
    expect(tomeName).toBe('《火焰箭秘籍》')
    const def = itemDef(tomeName)
    expect(def).toBeDefined()
    expect(def?.category).toBe('book')
    expect(cantripTomeDef(tomeName)?.use?.abilities).toEqual(['fire_bolt'])

    // 商店進貨與端到端購買：魔法店上架戲法秘籍並可真實買入背包
    const state = newGame({ name: '重裝戰士', race: 'human', classId: 'fighter', seed: 22 })
    state.money_cc = 5000
    ;(state.npcs ??= {})['keeper_soriel_magic'] = {
      id: 'keeper_soriel_magic', name: '奧術店主', race: 'human', gender: 'female',
      location: 'soriel', spot: 'magic', stage: 'met', kind: 'commoner',
    }
    const magicShopDeals = shopState(state, 'magic').deals
    const tomeDeal = magicShopDeals.find((d) => d.id.startsWith('tome:'))
    expect(tomeDeal).toBeDefined()
    expect(magicShopDeals.filter((d) => d.id.startsWith('tome:')).length).toBe(skillTrackRules.tracks.tome.shop_counts.magic)
    buyDeal(state, 'magic', tomeDeal!.id)
    expect(state.inventory.some((i) => i.name === tomeDeal!.title)).toBe(true)
    const wandererDeals = cantripTomeDeals(state, new Rng(1), 'wanderer', 1)
    expect(wandererDeals.length).toBe(skillTrackRules.tracks.tome.shop_counts.wanderer)
    const directDeals = cantripTomeDeals(state, new Rng(1), 'wanderer', 1)
    expect(directDeals.length).toBe(skillTrackRules.tracks.tome.shop_counts.wanderer)

    // 寶箱與怪物掉落能產出合法戲法秘籍
    let chestDrops = 0
    let bossDrops = 0
    const rng = new Rng(77)
    for (let i = 0; i < 60; i++) {
      const c = rollChestCantripTome(state, rng, 'deep')
      if (c) {
        expect(itemDef(c)).toBeDefined()
        chestDrops++
      }
      const b = rollCombatCantripTome(state, rng, { id: 'x', name: 'x', level: 5, armed: true } as never, false, true)
      if (b) {
        expect(itemDef(b)).toBeDefined()
        bossDrops++
      }
    }
    expect(chestDrops).toBeGreaterThan(5)
    expect(bossDrops).toBeGreaterThan(15)

    // 戰士（非施法職業）研讀《火焰箭秘籍》跨職習得戲法！
    const pc = pcOf(state)
    expect(pc.abilities).not.toContain('fire_bolt')
    addItem(state.inventory, tomeName, 1)
    useItem(state, tomeName, pc.id)
    expect(pc.abilities).toContain('fire_bolt')
    expect(state.inventory.some((i) => i.name === tomeName)).toBe(false)
  })
})

describe('Phase 3：實戰熟練度累計與玩家自定義技能進化', () => {
  it('詞條預算與防超模規則：嚴格卡死 3 點/階、互斥組與疊加上限', () => {
    const powerStrike = abilities.power_strike!
    // 合法 1 階選擇：熾焰附魔(2) + 餘燼點燃(1) = 3 點
    expect(validateEvolutionSelection(powerStrike, [], ['elem_fire', 'debuff_burn'], 1).ok).toBe(true)
    // 超額預算：熾焰附魔(2) + 威能精進(2) = 4 > 3 必須攔截
    const over = validateEvolutionSelection(powerStrike, [], ['elem_fire', 'power_boost'], 1)
    expect(over.ok).toBe(false)
    expect(over.reason).toContain('預算')
    // 互斥組衝突：同選火焰與寒冰附魔必須攔截
    const mutex = validateEvolutionSelection(powerStrike, ['elem_fire'], ['elem_cold'], 2)
    expect(mutex.ok).toBe(false)
    expect(mutex.reason).toContain('互斥')
    // 疊加上限：迅捷手法最多 1 次，2 階再選必須攔截
    const stackLimit = validateEvolutionSelection(powerStrike, ['swift_cast'], ['swift_cast'], 2)
    expect(stackLimit.ok).toBe(false)
    expect(stackLimit.reason).toContain('最多')
    // 單段增段詞條（連擊覺醒 3 點）自動帶 ×0.72 係數防純翻倍超模
    const evolved = resolveEvolvedAbility(powerStrike, { tier: 1, customName: '雙連破軍斬', affixes: ['extra_hit'] })
    expect(evolved.name).toBe('雙連破軍斬')
    expect(evolved.hits).toBe(2)
    expect(evolved.mult).toBeCloseTo(0.72, 2)
  })

  it('戰鬥施放自動累計熟練度 → 滿 60 觸發 1 階自定義進化 → 實戰生效且絕不污染全域技能表 → 滿 150 再 2 階進化與存檔遷移', () => {
    const state = newGame({ name: '劍聖', race: 'human', classId: 'fighter', seed: 33 })
    const pc = pcOf(state)
    pc.level = 5
    // 先給 50 熟練度，實戰施放 1 次「重擊」即達 60 觸發可進化！
    pc.skillMastery = { power_strike: 50 }

    const combat = startCombat(state, [['goblin', 1]])
    const hero = combat.combatants.find((c) => c.id === 'pc')!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    hero.initiative = 99
    combat.order = [hero.id, foe.id]
    combat.turn = 0
    hero.ap = 6
    hero.apMax = 6
    foe.hp = 50
    foe.maxHp = 50
    foe.armorEvade = -10
    if (hero.pos) foe.pos = { x: hero.pos.x + 1, y: hero.pos.y }

    act(state, { type: 'ability', ability: 'power_strike', target: foe.id })
    expect(hero.skillMasteryGain?.power_strike).toBeGreaterThanOrEqual(skillTrackRules.evolution.mastery_per_use)

    combat.status = 'victory'
    const report = finishCombat(state)
    expect(pc.skillMastery!.power_strike).toBeGreaterThanOrEqual(60)
    expect(evolutionStatusOf(pc, 'power_strike').ready).toBe(true)
    expect(pendingEvolutionsOf(pc)).toContain('power_strike')
    expect(report.outcome.summary).toContain('自定義進化')

    // 執行 1 階自定義進化：熾焰附魔(2) + 餘燼點燃(1)，命名「烈焰重斬」
    evolveSkill(state, pc.id, 'power_strike', ['elem_fire', 'debuff_burn'], '烈焰重斬')
    const evo1 = resolvedAbilityOf(pc, 'power_strike')
    expect(evo1.name).toBe('烈焰重斬')
    expect(evo1.damage?.some((d) => d.type === 'fire' && d.dice === '1d6')).toBe(true)
    expect(evo1.apply?.some((ap) => ap.status === 'burning')).toBe(true)
    // 全域靜態 abilities.power_strike 絕不被污染
    expect(abilities.power_strike!.name).toBe('重擊')
    expect(abilities.power_strike!.damage?.some((d) => d.type === 'fire')).toBe(false)

    // 進入第二場戰鬥驗證自定義進化技能真實生效（火焰附傷 + 燃燒 + 招式名）
    const combat2 = startCombat(state, [['goblin', 1]])
    const hero2 = combat2.combatants.find((c) => c.id === 'pc')!
    const foe2 = combat2.combatants.find((c) => c.side === 'enemy')!
    hero2.initiative = 99
    combat2.order = [hero2.id, foe2.id]
    combat2.turn = 0
    hero2.ap = 6
    hero2.apMax = 6
    hero2.attrs.str = 22
    hero2.baseMods.hit = 30
    foe2.hp = 100
    foe2.maxHp = 100
    foe2.armorEvade = -10
    if (hero2.pos) foe2.pos = { x: hero2.pos.x + 1, y: hero2.pos.y }
    expect(combatAbilityDef(hero2, 'power_strike').name).toBe('烈焰重斬')

    act(state, { type: 'ability', ability: 'power_strike', target: foe2.id })
    const line = combat2.timeline[combat2.timeline.length - 1]!
    expect(line.action).toBe('烈焰重斬')
    expect(line.effects?.some((e) => e.type === 'damage' && e.element === '火焰')).toBe(true)
    expect(foe2.statuses.some((s) => s.id === 'burning')).toBe(true)

    combat2.status = 'victory'
    finishCombat(state)

    // 升至 150 熟練度執行 2 階終極進化：迅捷手法(2) + 護體真氣(1)
    pc.skillMastery!.power_strike = 150
    expect(evolutionStatusOf(pc, 'power_strike').nextTier).toBe(2)
    evolveSkill(state, pc.id, 'power_strike', ['swift_cast', 'buff_shield'], '炎龍無雙斬')
    const evo2 = resolvedAbilityOf(pc, 'power_strike')
    expect(evo2.name).toBe('炎龍無雙斬')
    expect(evo2.ap).toBe(2) // 原 3 AP -> 迅捷手法 -1 AP = 2 AP
    expect(evo2.apply?.some((ap) => ap.status === 'protected' && ap.to === 'self')).toBe(true)

    // 存檔序列化與 SAVE_SCHEMA 17 遷移清洗非法詞條驗證
    const raw = JSON.parse(JSON.stringify(state))
    raw.schema = 16
    raw.party[0].evolvedSkills.power_strike.affixes.push('nonexistent_affix')
    const migrated = migrate(raw)
    expect(migrated.schema).toBe(SAVE_SCHEMA)
    expect(migrated.party[0]!.evolvedSkills!.power_strike!.affixes).not.toContain('nonexistent_affix')
    expect(migrated.party[0]!.evolvedSkills!.power_strike!.customName).toBe('炎龍無雙斬')
  })
})

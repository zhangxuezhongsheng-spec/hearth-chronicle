import { describe, expect, it, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { addItem, commitReport, migrate, newGame, SAVE_SCHEMA } from '@/engine/state'
import { attrsOf, attrSources } from '@/engine/character'
import { itemDef } from '@/engine/data'
import { useItem } from '@/engine/inventory'
import { recipeItems } from '@/engine/recipes'
import { longRest, shortRest } from '@/engine/rest'
import { activeTempElixirs, elixirShopDeals, permElixirUsage, rollBossPermanentElixir } from '@/engine/elixirs'
import { hasPerk } from '@/engine/perks'
import {
  behavioralMasteryProgress,
  flushCombatPerkMastery,
  gainPerkMastery,
  grantWorldBossSlayerPerk,
  PERK_AWAKEN_TAG,
} from '@/engine/perkMastery'
import { applyEffects } from '@/engine/effects'
import { baseReport } from '@/engine/town'
import { Rng } from '@/engine/rng'
import { WORLD_BOSSES } from '@/engine/worldBoss'
import { useSettings } from '@/stores/settings'
import { standOn } from '@/engine/grid'

function makeState(seed = 20261204) {
  return newGame({
    name: '測試冒險者',
    race: 'human',
    classId: 'fighter',
    seed,
  })
}

describe('Phase 4: 秘藥體系 + 特質四大經歷產出 + 行為熟練度自然領悟', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    if (typeof globalThis.localStorage === 'undefined' || typeof globalThis.localStorage?.getItem !== 'function') {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => { store.set(k, String(v)) },
          removeItem: (k: string) => { store.delete(k) },
          clear: () => { store.clear() },
        },
      })
    }
    setActivePinia(createPinia())
  })

  it('永久屬性秘藥：煉金 Lv.5 配方可查、addAttrProvider 永久生效、單屬性上限 2 與總計上限 5 攔截', () => {
    const s = makeState(101)
    const pc = s.party[0]!
    const strBefore = attrsOf(pc).str
    const dexBefore = attrsOf(pc).dex
    const intBefore = attrsOf(pc).int

    // 配方應自動暴露於煉金列表
    const alchemyRecipes = recipeItems('alchemy').map((r) => r.name)
    expect(alchemyRecipes).toContain('龍血力量聖藥')
    expect(alchemyRecipes).toContain('力量激發秘藥')
    expect(itemDef('龍血力量聖藥')?.recipe?.level).toBe(5)

    // 連續飲用 2 瓶力量聖藥成功
    addItem(s.inventory, '龍血力量聖藥', 3)
    useItem(s, '龍血力量聖藥', pc.id)
    useItem(s, '龍血力量聖藥', pc.id)
    expect(attrsOf(pc).str).toBe(strBefore + 2)
    expect(attrSources(pc).some((x) => x.label === '永久秘藥' && x.attrs.str === 2)).toBe(true)

    // 第 3 瓶同屬性應觸發單屬性上限 (2)
    expect(() => useItem(s, '龍血力量聖藥', pc.id)).toThrow(/單項|永久秘藥提升 2\/2/)

    // 再喝 2 瓶敏捷 + 1 瓶智力湊滿總計 5 瓶
    addItem(s.inventory, '風靈迅捷聖藥', 2)
    addItem(s.inventory, '星髓奧智聖藥', 2)
    useItem(s, '風靈迅捷聖藥', pc.id)
    useItem(s, '風靈迅捷聖藥', pc.id)
    useItem(s, '星髓奧智聖藥', pc.id)
    expect(attrsOf(pc).dex).toBe(dexBefore + 2)
    expect(attrsOf(pc).int).toBe(intBefore + 1)
    expect(permElixirUsage(pc).total).toBe(5)

    // 第 6 瓶永久秘藥應觸發角色終身上限 (5)
    expect(() => useItem(s, '星髓奧智聖藥', pc.id)).toThrow(/5\/5/)
  })

  it('限時屬性秘藥：addAttrProvider 暫時生效、最多同時 2 種且不可同屬性疊加、長休自動清除', () => {
    const s = makeState(202)
    const pc = s.party[0]!
    const strBefore = attrsOf(pc).str
    const dexBefore = attrsOf(pc).dex

    // 魔法商店可生成每日限量限時秘藥
    const deals = elixirShopDeals('magic', new Rng(99), 1)
    expect(deals.length).toBe(2)
    expect(deals.every((d) => d.gets[0]?.type === 'item' && itemDef(d.gets[0].name)?.use?.elixir?.kind === 'temporary')).toBe(true)
    expect(elixirShopDeals('smithy', new Rng(99), 1).length).toBe(0)

    addItem(s.inventory, '力量激發秘藥', 2)
    addItem(s.inventory, '靈巧疾風秘藥', 1)
    addItem(s.inventory, '奧智明心秘藥', 1)

    useItem(s, '力量激發秘藥', pc.id)
    expect(attrsOf(pc).str).toBe(strBefore + 2)
    expect(attrSources(pc).some((x) => x.label.includes('限時秘藥') && x.attrs.str === 2)).toBe(true)

    // 同屬性不可疊加
    expect(() => useItem(s, '力量激發秘藥', pc.id)).toThrow(/無法重複疊加/)

    // 第 2 種不同屬性可疊加
    useItem(s, '靈巧疾風秘藥', pc.id)
    expect(attrsOf(pc).dex).toBe(dexBefore + 2)
    expect(activeTempElixirs(pc).length).toBe(2)

    // 第 3 種超過同時生效上限 (2)
    expect(() => useItem(s, '奧智明心秘藥', pc.id)).toThrow(/最多只能承受 2 種/)

    // 給足夠金錢在旅店完成長休，限時秘藥應自動清除
    s.money_cc = 5000
    standOn(s, 'inn')
    const restReport = longRest(s, 'inn')
    expect(activeTempElixirs(pc).length).toBe(0)
    expect(attrsOf(pc).str).toBe(strBefore)
    expect(attrsOf(pc).dex).toBe(dexBefore)
    expect(restReport.outcome.summary).toContain('限時秘藥藥力已消散')
  })

  it('高難／世界 Boss 永久屬性秘藥低機率掉落可正確產出', () => {
    const hits: string[] = []
    for (let seed = 1; seed <= 80; seed++) {
      const drop = rollBossPermanentElixir(new Rng(seed * 7919), 'world_boss')
      if (drop) hits.push(drop)
    }
    expect(hits.length).toBeGreaterThan(5)
    expect(hits.length).toBeLessThan(70)
    for (const name of hits) {
      expect(itemDef(name)?.use?.elixir?.kind).toBe('permanent')
    }
  })

  it('特質四大經歷產出：公會晉升大專精、世界 Boss 獵殺特質、勢力聲望門檻特質、劇情抉擇特質', () => {
    const s = makeState(303)
    const pc = s.party[0]!

    // 1. 公會 F → E 晉升大專精
    const promoRep = baseReport(s, 'quest', 0.5)
    promoRep.changes.rank_up = { from: 'F', to: 'E' }
    promoRep.outcome.summary = '通過 E 級考核。'
    commitReport(s, promoRep)
    expect(pc.perkOffers?.some((o) => o.source.includes('公會 E 級晉升大專精'))).toBe(true)
    expect(promoRep.outcome.tags).toContain(PERK_AWAKEN_TAG)
    expect(promoRep.narration?.focus?.length).toBeGreaterThan(0)

    // 2. 世界 Boss 獵殺專屬特質（首次授予、二次冪等）
    const boss = WORLD_BOSSES[0]!
    const wbRep = baseReport(s, 'combat', 0.5)
    const first = grantWorldBossSlayerPerk(s, boss, wbRep)
    expect(first.perk?.id).toBe(`wb_slayer_${boss.id}`)
    expect(hasPerk(pc, `wb_slayer_${boss.id}`)).toBe(true)
    expect(wbRep.outcome.tags).toContain(PERK_AWAKEN_TAG)
    const second = grantWorldBossSlayerPerk(s, boss, wbRep)
    expect(second.perk).toBeUndefined()

    // 3. 勢力聲望門檻特質（人類諸國聯邦 25 友好 -> diplomat，60 崇敬 -> faction_human_alliance_honored；需爵位解鎖聲望上限）
    s.nobility = {
      byFaction: { human_alliance: { rank: 'baron', grantedDay: 1, grantedAt: '晨光城' } },
      endorsements: {},
    }
    const rep1 = baseReport(s, 'quest', 0.5)
    rep1.changes.reputation = [{ faction: 'holy_ring', delta: 25 }]
    commitReport(s, rep1)
    expect(hasPerk(pc, 'diplomat')).toBe(true)
    expect(rep1.outcome.tags).toContain(PERK_AWAKEN_TAG)

    const rep2 = baseReport(s, 'quest', 0.5)
    rep2.changes.reputation = [{ faction: 'holy_ring', delta: 35 }]
    commitReport(s, rep2)
    expect(hasPerk(pc, 'faction_human_alliance_honored')).toBe(true)
    expect(rep2.narration?.focus?.some((f) => f.includes('諸國和平使節'))).toBe(true)

    // 4. 劇情抉擇直接給予正向特質亦會觸發 AI 正文標籤
    const storyRep = baseReport(s, 'event', 1)
    applyEffects(s, storyRep, [{ type: 'perk', perk: 'lucky', direct: true }])
    expect(hasPerk(pc, 'lucky')).toBe(true)
    expect(storyRep.outcome.tags).toContain(PERK_AWAKEN_TAG)
  })

  it('行為熟練度自然領悟：「星夜露宿」透過短休與長休自動累積並於滿值領悟且強制觸發 AI 正文', () => {
    const s = makeState(404)
    const pc = s.party[0]!
    s.money_cc = 5000
    expect(hasPerk(pc, 'star_sleeper')).toBe(false)

    // 連續短休 + 長休（城鎮短休 +15，旅店長休 +20；累積 6 次短休 + 1 次長休 >= 100）
    let lastReport = shortRest(s)
    expect('kind' in lastReport).toBe(true)
    expect(pc.perkMastery?.star_sleeper).toBe(15)

    for (let i = 0; i < 5; i++) {
      lastReport = shortRest(s)
    }
    expect(pc.perkMastery?.star_sleeper).toBe(90)
    expect(hasPerk(pc, 'star_sleeper')).toBe(false)

    // 最後一次長休突破 100 -> 自動領悟「星夜露宿」並觸發 AI 正文標記
    standOn(s, 'inn')
    const awakenReport = longRest(s, 'inn')
    expect(hasPerk(pc, 'star_sleeper')).toBe(true)
    expect(awakenReport.outcome.summary).toContain('星夜露宿')
    expect(awakenReport.outcome.tags).toContain(PERK_AWAKEN_TAG)
    expect(awakenReport.narration?.focus?.some((f) => f.includes('星夜露宿'))).toBe(true)

    // 驗證 settings.autoNarrates：即使關閉 rest 的自動敘事，只要開啟 AI 細節描述且帶「特質領悟」標籤仍自動送寫 AI 正文
    const settings = useSettings()
    settings.aiNarration = true
    settings.narrateKinds.rest = false
    expect(settings.autoNarrates(awakenReport)).toBe(true)
  })

  it('戰鬥行為熟練度結算與 UI 進度清單正確運作', () => {
    const s = makeState(505)
    const pc = s.party[0]!
    // 先累積到 80，再由戰鬥結算補齊最後 20 觸發自然領悟
    gainPerkMastery(pc, 'brawler', 80)
    const progressBefore = behavioralMasteryProgress(pc).find((x) => x.perkId === 'brawler')!
    expect(progressBefore.current).toBe(80)
    expect(progressBefore.unlocked).toBe(false)

    const combatRep = baseReport(s, 'combat', 0.2)
    const notes = flushCombatPerkMastery(s, { [pc.id]: { brawler: 24, fire_born: 20 } }, combatRep)
    expect(notes.length).toBe(1)
    expect(hasPerk(pc, 'brawler')).toBe(true)
    expect(pc.perkMastery?.fire_born).toBe(20)
    expect(combatRep.outcome.tags).toContain(PERK_AWAKEN_TAG)

    const progressAfter = behavioralMasteryProgress(pc).find((x) => x.perkId === 'brawler')!
    expect(progressAfter.unlocked).toBe(true)
    expect(progressAfter.current).toBe(100)
  })

  it('存檔遷移 SAVE_SCHEMA = 18：清洗越界的秘藥與行為熟練度數值', () => {
    const s = makeState(606)
    const pc = s.party[0]!
    s.schema = 17
    pc.permElixirs = { str: 9, dex: 9, int: 9 }
    pc.tempElixirs = { str: 2, dex: 2, int: 2 }
    pc.perkMastery = { star_sleeper: 999, unknown_fake_perk: 50 }

    migrate(s)
    expect(s.schema).toBe(SAVE_SCHEMA)
    // 本條測的是 18 的清洗規則；之後的版本（19 血量重平衡、20 5E 衍生子職業）沿用同一套遷移，版本號守衛跟著更新
    expect(SAVE_SCHEMA).toBe(20)
    // 永久秘藥應被壓縮至單項 <= 2、總計 <= 5
    expect(permElixirUsage(pc).total).toBe(5)
    expect(pc.permElixirs?.str).toBe(2)
    expect(pc.permElixirs?.dex).toBe(2)
    expect(pc.permElixirs?.int).toBe(1)
    // 限時秘藥應被限制為最多 2 種
    expect(activeTempElixirs(pc).length).toBe(2)
    // 行為熟練度應去除未知 key 並夾在 100 以內
    expect(pc.perkMastery?.star_sleeper).toBe(100)
    expect(pc.perkMastery?.unknown_fake_perk).toBeUndefined()
  })
})

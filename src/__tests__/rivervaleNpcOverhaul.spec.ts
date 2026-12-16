import { describe, expect, it } from 'vitest'
import { migrate, newGame } from '@/engine/state'
import { initializeWorldPopulation, peopleHere } from '@/engine/population'
import { facilityKindOfNpc, isInnKeeper, prebuildTradeStaff, shopTypeOfNpc } from '@/engine/trade'
import { isAtInn, longRestBlocked } from '@/engine/rest'
import { canTravelHere, currentArea, enterLocation, getArea, goOutskirts, placeAt, position, returnToTown } from '@/engine/grid'
import { npcRecord } from '@/engine/npcs'
import { lifeSkillLevel } from '@/engine/lifeSkills'
import { pcOf } from '@/engine/party'
import {
  buyFromCommonerTrader,
  canLearnLifeSkillFrom,
  canNpcTrade,
  enforceSingleProfession,
  estimateNpcTeachXp,
  isStationedNpc,
  learnLifeSkillFromNpc,
  listCommonerTradeGoods,
  maxNobleRankForLocation,
  NOBLE_RANK_ORDER,
  npcLifeSkillProfile,
  resolveNpcProfession,
} from '@/engine/npcProfessions'
import { resolveNpcSchedule } from '@/engine/npcSchedule'
import { buyFromStallVendor, listStallGoods, localStallVendors } from '@/engine/vegetableMarket'
import { availableCharSpriteIds, hasCharExtraPose, resolveCharSpriteId } from '@/components/ui/charSprites'

function makeRivervaleGame(seed = 42) {
  const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', seed, birthplace: 'rivervale' })
  initializeWorldPopulation(state)
  prebuildTradeStaff(state)
  enterLocation(state)
  return state
}

describe('Rivervale NPC overhaul (radiates to all settlements)', () => {
  it('shrinks Rivervale roaming population (15 adventurers + 17 commoners) while keeping dedicated stationed staff separate', () => {
    const state = makeRivervaleGame(42)
    const roster = state.rosters!.rivervale!.members.map((id) => npcRecord(state, id)!).filter(Boolean)
    const advs = roster.filter((r) => r.kind === 'adventurer' && !r.unhireable && !r.adult)
    expect(advs.length).toBeLessThanOrEqual(15)

    // 河谷鎮 3 款街邊駐守攤主（蔬果／河鮮乾貨／香草調料）各自獨立生成且全帶固定駐守綠寶石標記
    const vendors = localStallVendors(state)
    expect(vendors).toHaveLength(3)
    expect(vendors.map((v) => v.kind)).toEqual(['produce', 'fish_dried', 'spice_herb'])
    for (const v of vendors) {
      expect(v.vendorId).toBeTruthy()
      const rec = npcRecord(state, v.vendorId!)!
      expect(isStationedNpc(rec)).toBe(true)
      expect(resolveNpcProfession(rec)).toBe('stall_vendor')
      expect(canNpcTrade(rec)).toBe(true)
    }

    // 老麥與青禾回歸普通農民 NPC，不再當全大陸攤主
    const mai = npcRecord(state, 'npc_farmer_mai')!
    const qinghe = npcRecord(state, 'npc_farmer_qinghe')!
    expect(resolveNpcProfession(mai)).toBe('farmer')
    expect(isStationedNpc(mai)).toBe(false)
    expect(canNpcTrade(mai)).toBe(false)
    expect(mai.location).toBe('rivervale')
    expect(resolveNpcProfession(qinghe)).toBe('farmer')
    expect(isStationedNpc(qinghe)).toBe(false)
    expect(qinghe.location).toBe('dawnlight')
  })

  it('binds Greta directly as Silver Scale Inn stationed keeper with green gem and spawns NO duplicate innkeeper', () => {
    const state = makeRivervaleGame(11)
    const greta = npcRecord(state, 'npc_greta_silverscale')!
    expect(greta.keeper).toBe('inn')
    expect(greta.spot).toBe('inn')
    expect(greta.facilityStaff).toBe(true)
    expect(greta.homeArea).toBe('rivervale/bank_i_in')
    expect(isStationedNpc(greta)).toBe(true)
    expect(isInnKeeper(greta)).toBe(true)
    expect(facilityKindOfNpc(greta)).toBe('inn')
    expect(shopTypeOfNpc(greta)).toBe('tavern')
    expect(greta.fixed?.area).toBe('rivervale/bank_i_in')

    // 站在銀鱗旅店櫃檯前的地板格 (5, 3) 與格蕾塔對話時，也必須識別為身處旅店且可直接辦理住店長休
    const innArea = getArea(state, 'rivervale/bank_i_in')
    placeAt(state, innArea, 5, 3)
    expect(isAtInn(state)).toBe(true)
    expect(longRestBlocked(state, 'inn')).toBeNull()
    expect(longRestBlocked(state, 'inn', { fromInnNpc: true })).toBeNull()

    // 模擬舊存檔缺少旅店掌櫃欄位時，migrate 讀檔遷移能自動自癒補齊格蕾塔的完整旅店 NPC 功能
    state.npcs ??= {}
    state.npcs.npc_greta_silverscale = { ...greta }
    delete state.npcs.npc_greta_silverscale.spot
    delete state.npcs.npc_greta_silverscale.keeper
    delete state.npcs.npc_greta_silverscale.facilityStaff
    delete state.npcs.npc_greta_silverscale.homeArea
    migrate(state)
    expect(state.npcs.npc_greta_silverscale.spot).toBe('inn')
    expect(state.npcs.npc_greta_silverscale.keeper).toBe('inn')
    expect(state.npcs.npc_greta_silverscale.facilityStaff).toBe(true)
    expect(state.npcs.npc_greta_silverscale.homeArea).toBe('rivervale/bank_i_in')
    expect(isInnKeeper(state.npcs.npc_greta_silverscale)).toBe(true)
    expect(shopTypeOfNpc(state.npcs.npc_greta_silverscale)).toBe('tavern')

    // 整個河谷鎮不應再出現第二個銀鱗旅店駐守掌櫃
    const otherInnKeepers = Object.values(state.npcs ?? {}).filter(
      (r) => r.location === 'rivervale' && r.id !== 'npc_greta_silverscale' && (r.spot === 'inn' || r.keeper === 'inn' || r.homeArea === 'rivervale/bank_i_in'),
    )
    expect(otherInnKeepers).toHaveLength(0)

    // 傑洛依世界書留駐河谷鎮，不再掛 traveler 亂跑
    const gero = npcRecord(state, 'npc_gero')!
    expect(gero.tags ?? []).not.toContain('traveler')
  })

  it('strictly enforces single mutually-exclusive professions and Rivervale noble rank cap (<= baron)', () => {
    const state = makeRivervaleGame(19)
    const sample = npcRecord(state, 'npc_farmer_mai')!
    enforceSingleProfession(sample, 'fisher')
    expect(sample.profession).toBe('fisher')
    expect(sample.tags).toContain('fisher')
    expect(sample.tags).not.toContain('farmer')

    // 轉職為獵人後立刻清除漁夫標籤，嚴格互斥
    enforceSingleProfession(sample, 'hunter')
    expect(sample.profession).toBe('hunter')
    expect(sample.tags).toContain('hunter')
    expect(sample.tags).not.toContain('fisher')

    // 河谷鎮（town）貴族爵位封頂為男爵（baron），嘗試設公爵也會被壓回男爵
    expect(maxNobleRankForLocation('rivervale')).toBe('baron')
    enforceSingleProfession(sample, 'noble', { nobleRank: 'duke' })
    expect(sample.nobleRank).toBe('baron')

    // 檢查河谷鎮全體實際生成貴族皆不超過男爵
    const baronIdx = NOBLE_RANK_ORDER.indexOf('baron')
    const rvNobles = Object.values(state.npcs ?? {}).filter(
      (r) => r.location === 'rivervale' && resolveNpcProfession(r) === 'noble',
    )
    expect(rvNobles.length).toBeGreaterThanOrEqual(1)
    for (const nb of rvNobles) {
      const idx = NOBLE_RANK_ORDER.indexOf(nb.nobleRank ?? 'knight')
      expect(idx).toBeLessThanOrEqual(baronIdx)
    }
  })

  it('restricts commoner trading strictly to fisher & hunter while all merchants can trade', () => {
    const state = makeRivervaleGame(23)
    state.money_cc = 500
    const rvNpcs = Object.values(state.npcs ?? {}).filter((r) => r.location === 'rivervale')

    const fisher = rvNpcs.find((r) => resolveNpcProfession(r) === 'fisher')!
    const hunter = rvNpcs.find((r) => resolveNpcProfession(r) === 'hunter')!
    const sailor = rvNpcs.find((r) => resolveNpcProfession(r) === 'sailor')!
    const soldier = rvNpcs.find((r) => resolveNpcProfession(r) === 'soldier')!
    const slave = rvNpcs.find((r) => resolveNpcProfession(r) === 'slave')!
    const noble = rvNpcs.find((r) => resolveNpcProfession(r) === 'noble')!

    expect(canNpcTrade(fisher)).toBe(true)
    expect(canNpcTrade(hunter)).toBe(true)
    expect(canNpcTrade(sailor)).toBe(false)
    expect(canNpcTrade(soldier)).toBe(false)
    expect(canNpcTrade(slave)).toBe(false)
    expect(canNpcTrade(noble)).toBe(false)

    // 漁夫＆獵人直購貨物正常運作
    const fishGoods = listCommonerTradeGoods(state, fisher)
    expect(fishGoods.length).toBeGreaterThanOrEqual(4)
    expect(buyFromCommonerTrader(state, fisher, fishGoods[0]!.name, 1).ok).toBe(true)

    const huntGoods = listCommonerTradeGoods(state, hunter)
    expect(huntGoods.length).toBeGreaterThanOrEqual(4)
    expect(buyFromCommonerTrader(state, hunter, huntGoods[0]!.name, 1).ok).toBe(true)

    // 一般平民水手不可直購
    expect(buyFromCommonerTrader(state, sailor, '粗海鹽', 1).ok).toBe(false)

    // 三款街邊小攤商品各自不同且購買順暢
    const produceGoods = listStallGoods(state, 'produce')
    const fishStallGoods = listStallGoods(state, 'fish_dried')
    const spiceGoods = listStallGoods(state, 'spice_herb')
    expect(produceGoods[0]!.name).not.toBe(fishStallGoods[0]!.name)
    expect(fishStallGoods[0]!.name).not.toBe(spiceGoods[0]!.name)
    expect(buyFromStallVendor(state, 'fish_dried', fishStallGoods[0]!.name, 1).ok).toBe(true)
  })

  it('lets player learn life skills from ANY NPC only when below NPC level, with strictly diminishing XP', () => {
    const state = makeRivervaleGame(31)
    const pc = pcOf(state)
    const greta = npcRecord(state, 'npc_greta_silverscale')!
    const profile = npcLifeSkillProfile(greta)
    expect(profile.level).toBe(195)

    // 玩家熟練度越高，單次請教獲得的經驗嚴格遞減；達標或超過 NPC 時為 0
    const xpAt0 = estimateNpcTeachXp(0, profile.level)
    const xpAt50 = estimateNpcTeachXp(50, profile.level)
    const xpAt120 = estimateNpcTeachXp(120, profile.level)
    const xpAt185 = estimateNpcTeachXp(185, profile.level)
    const xpAt195 = estimateNpcTeachXp(195, profile.level)
    expect(xpAt0).toBeGreaterThan(xpAt50)
    expect(xpAt50).toBeGreaterThan(xpAt120)
    expect(xpAt120).toBeGreaterThan(xpAt185)
    expect(xpAt185).toBeGreaterThan(0)
    expect(xpAt195).toBe(0)

    // 實際向格蕾塔請教一次
    const checkBefore = canLearnLifeSkillFrom(state, greta)
    expect(checkBefore.ok).toBe(true)
    const res = learnLifeSkillFromNpc(state, greta)
    expect(res.ok).toBe(true)
    expect(res.gain!.gainedXp).toBeGreaterThan(0)
    expect(lifeSkillLevel(pc, profile.skillId)).toBeGreaterThanOrEqual(checkBefore.pcLevel)

    // 同日不可重複刷同一位 NPC
    expect(canLearnLifeSkillFrom(state, greta).ok).toBe(false)

    // 若玩家熟練度已 >= NPC，隔日也無法再向對方學習
    state.time.day += 1
    pc.lifeSkills!.skills[profile.skillId].level = profile.level
    const checkCapped = canLearnLifeSkillFrom(state, greta)
    expect(checkCapped.ok).toBe(false)
    expect(checkCapped.estimatedXp).toBe(0)
  })

  it('drives dual-layer schedules (work poses + universal tavern/stroll/sleep) and registers all 23 profession sprites with work_1/work_2', () => {
    const state = makeRivervaleGame(55)
    const rvNpcs = Object.values(state.npcs ?? {}).filter((r) => r.location === 'rivervale')
    const fisher = rvNpcs.find((r) => resolveNpcProfession(r) === 'fisher')!

    // 漁夫清晨有垂釣工作時段，深夜會回家睡覺
    const morningSlot = resolveNpcSchedule(fisher, { day: 1, hour: 8, minute: 0 })
    expect(morningSlot.isWorking).toBe(true)
    expect(morningSlot.preferWaterEdge).toBe(true)

    const nightSlot = resolveNpcSchedule(fisher, { day: 1, hour: 23, minute: 30 })
    expect(nightSlot.venue).toBe('sleep')

    // 驗證 23 套職業像素差分已全數入庫並具備 work_1 / work_2
    const available = new Set(availableCharSpriteIds())
    const expectedProfs = [
      'prof_stall_produce', 'prof_stall_fish', 'prof_stall_spice',
      'prof_fisher', 'prof_hunter', 'prof_farmer', 'prof_sailor',
      'prof_soldier', 'prof_mercenary', 'prof_performer', 'prof_maid',
      'prof_cook', 'prof_prostitute', 'prof_blacksmith', 'prof_carpenter',
      'prof_leatherworker', 'prof_tailor', 'prof_jeweler', 'prof_alchemist',
      'prof_madam', 'prof_keeper', 'prof_noble_baron', 'prof_slave',
    ]
    for (const pid of expectedProfs) {
      expect(available.has(pid), `missing ${pid}`).toBe(true)
      expect(hasCharExtraPose(pid, 'work_1'), `${pid} missing work_1`).toBe(true)
      expect(hasCharExtraPose(pid, 'work_2'), `${pid} missing work_2`).toBe(true)
    }

    // 驗證立繪解析精準命中專屬職業小人（具名角色如格蕾塔保留專屬立繪）
    expect(resolveCharSpriteId({ ...fisher, role: 'npc' })).toBe('prof_fisher')
    expect(resolveCharSpriteId({ ...npcRecord(state, 'npc_greta_silverscale')!, role: 'npc' })).toBe('npc_greta_silverscale')

    // 驗證河岸區全部 7 座獨立街邊露天小攤（!c.bldg）＋ 5 座穀倉廊店（西棧／麥行／布行／果行／東棧）白天各有 1 位駐守 NPC
    state.time = { day: 1, hour: 10, minute: 30 }
    state.position = { area: 'rivervale/bank', x: 18, y: 20 }
    const here = peopleHere(state)
    const stallHere = here.filter((p) => p.rec.id.startsWith('mch_rivervale_stall_'))
    expect(stallHere.length).toBe(7)
    const coords = new Set(stallHere.map((p) => `${p.x},${p.y}`))
    expect(coords.size).toBe(7)
    const bankArea = getArea(state, 'rivervale/bank')
    for (const st of stallHere) {
      const cell = bankArea.cells[st.y * bankArea.width + st.x]!
      expect(cell.kind).toBe('stall')
      expect(cell.bldg).toBeUndefined()
      expect(st.stationed).toBe(true)
      expect(st.working).toBe(true)
    }

    // 穀倉西棧(39,16)、穀倉麥行(45,15)、穀倉布行(51,14)、穀倉果行(52,20)、穀倉東棧(58,21) 白天皆有專屬駐守掌櫃
    const arcadeHere = here.filter((p) => p.rec.id.startsWith('mch_rivervale_arcade_'))
    expect(arcadeHere.length).toBe(5)
    const arcadeCoords = new Set(arcadeHere.map((p) => `${p.x},${p.y}`))
    expect(arcadeCoords.has('39,16')).toBe(true) // 穀倉西棧
    expect(arcadeCoords.has('45,15')).toBe(true) // 穀倉麥行

    // 出城（西門 gate）不需要駐守商人 NPC
    const gateStaff = Object.values(state.npcs ?? {}).filter(
      (r) => r.location === 'rivervale' && r.spot === 'gate' && /^(mch|staff)_/.test(r.id),
    )
    expect(gateStaff).toHaveLength(0)

    // 日出而作、日落而息：深夜 23:00 時街邊攤主與穀倉掌櫃均已收攤下班回家睡覺，不再站在室外小攤前
    state.time = { day: 1, hour: 23, minute: 0 }
    const nightHere = peopleHere(state)
    expect(nightHere.filter((p) => p.rec.id.startsWith('mch_rivervale_stall_'))).toHaveLength(0)
    expect(nightHere.filter((p) => p.rec.id.startsWith('mch_rivervale_arcade_'))).toHaveLength(0)

    // 攤位交易綁定在攤主 NPC 本人：攤主敵對／身亡後不可透過該攤主買賣
    const firstVendor = stallHere[0]!.rec
    firstVendor.hostile = true
    expect(buyFromStallVendor(state, firstVendor.stallKind ?? 'produce', '新鮮番茄', 1, firstVendor).ok).toBe(false)
  })

  it('spawns Rivervale at the far-left West Gate with a soldier guard, provides an East Gate, and supports range-based gate/exit triggers', () => {
    const state = makeRivervaleGame(2026)
    const bank = getArea(state, 'rivervale/bank')

    // 1) 河谷鎮出生點位於最左側西門 (1, 21)
    const spawn = position(state)
    expect(spawn.area).toBe('rivervale/bank')
    expect(spawn.x).toBe(1)
    expect(spawn.y).toBe(21)

    // 2) 西門 (1, 21) 與最右側東門 (59, 22) 均為城門 gate
    const gates: { x: number; y: number }[] = []
    bank.cells.forEach((c, idx) => {
      if (c.kind === 'gate') gates.push({ x: idx % bank.width, y: Math.floor(idx / bank.width) })
    })
    expect(gates).toContainEqual({ x: 1, y: 21 })
    expect(gates).toContainEqual({ x: 59, y: 22 })

    // 3) 西門門口駐守士兵 NPC（巴倫，非商人）
    const here = peopleHere(state)
    const guard = here.find((p) => p.rec.id === 'npc_rivervale_west_guard')
    expect(guard).toBeTruthy()
    expect(guard!.x).toBe(3)
    expect(guard!.y).toBe(20)
    expect(resolveNpcProfession(guard!.rec)).toBe('soldier')
    expect(canNpcTrade(guard!.rec)).toBe(false)

    // 4) 範圍觸發：站在西門門口 2 格處 (3, 21) 不必精準踩單格就能出城與啟程旅行
    placeAt(state, bank, 3, 21)
    expect(canTravelHere(state)).toBe(true)
    expect(goOutskirts(state)).toBeUndefined()
    expect(currentArea(state).kind).toBe('wild')

    // 5) 近郊出口範圍觸發回城（距出口 1 格也可回城）
    const wild = currentArea(state)
    const exitPos = position(state)
    const nearExit = [
      { x: exitPos.x + 1, y: exitPos.y },
      { x: exitPos.x - 1, y: exitPos.y },
      { x: exitPos.x, y: exitPos.y + 1 },
      { x: exitPos.x, y: exitPos.y - 1 },
    ].find((pt) => pt.x >= 0 && pt.y >= 0 && pt.x < wild.width && pt.y < wild.height && wild.cells[pt.y * wild.width + pt.x]?.kind !== 'wall')
    if (nearExit) placeAt(state, wild, nearExit.x, nearExit.y)
    expect(returnToTown(state)).toBeUndefined()
    expect(currentArea(state).key).toBe('rivervale/bank')

    // 6) 最右側東門門口範圍 (57, 22) 同樣可直接出城前往河谷鎮近郊與旅行
    const bankAgain = getArea(state, 'rivervale/bank')
    placeAt(state, bankAgain, 57, 22)
    expect(canTravelHere(state)).toBe(true)
    expect(goOutskirts(state)).toBeUndefined()
    expect(currentArea(state).kind).toBe('wild')

    // 7) 遠離城門（如鎮中心 25, 21）不誤觸發城門
    const bankMid = getArea(state, 'rivervale/bank')
    placeAt(state, bankMid, 25, 21)
    expect(canTravelHere(state)).toBe(false)
    expect(() => goOutskirts(state)).toThrow()
  })
})

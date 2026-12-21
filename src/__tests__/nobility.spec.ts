import { describe, expect, it } from 'vitest'
import { newGame, commitReport, newReportId } from '@/engine/state'
import {
  addWorldFame,
  applyCappedReputationDelta,
  checkNobilityPromotion,
  claimNobilityStipend,
  COMMONER_REP_CAP,
  endorsementsForFaction,
  evaluateSponsorRequest,
  formatNobilityPromptContext,
  grantNobleEndorsement,
  hasKnightPalaceAccess,
  manorPurchaseBlockReason,
  NOBLE_TIER_MAP,
  normalizeHumanAllianceState,
  performInvestiture,
  playerNobleRank,
  reputationCapForFaction,
  resolveNpcSponsorTier,
  STIPEND_INTERVAL_DAYS,
  stipendStatusForFaction,
  worldFameRankOf,
  worldFameScore,
} from '@/engine/nobility'
import { palaceNeedsPersuading } from '@/engine/security'
import { buyHome } from '@/engine/homes'
import { ensureRelationship, setAffinity } from '@/engine/social'
import { npcRecord } from '@/engine/npcs'
import { executeDebateGoalOnVictory } from '@/engine/debateGoals'
import type { NpcRecord, Report } from '@/engine/types'

function makeTestState(location = 'dawnlight') {
  const s = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    seed: 20261217,
    start: location,
  })
  s.location = location
  s.money_cc = 500_000 // 充足資金供各階授勳與購屋測試
  return s
}

function makeMockNoble(overrides: Partial<NpcRecord>): NpcRecord {
  return {
    id: overrides.id ?? 'npc_test_noble',
    name: overrides.name ?? '測試貴族',
    race: 'human',
    gender: 'male',
    tags: overrides.tags ?? ['noble'],
    faction: overrides.faction ?? 'dawn_kingdom',
    location: overrides.location ?? 'dawnlight',
    nobleRank: overrides.nobleRank,
    occupation: overrides.occupation,
    background: overrides.background,
  } as NpcRecord
}

function makeMockReport(s: ReturnType<typeof makeTestState>, partial: Partial<Report> = {}): Report {
  return {
    report_id: newReportId(s),
    kind: 'action',
    time: { start: { ...s.time }, end: { ...s.time }, minutes: 10 },
    location: { from: s.location, to: s.location },
    action: '測試行動',
    outcome: { summary: '測試摘要', status: 'ok' },
    party: [],
    changes: {},
    ...partial,
  } as Report
}

describe('爵位系統與世界名聲（Nobility & World Fame）', () => {
  it('聲望封頂：平民王國聲望上限為 20，非王國組織（公會）不封頂，負向聲望照常扣除', () => {
    const s = makeTestState('dawnlight')
    expect(reputationCapForFaction(s, 'dawn_kingdom')).toBe(COMMONER_REP_CAP)
    expect(reputationCapForFaction(s, 'guild')).toBeNull()

    const r1 = applyCappedReputationDelta(s, 'dawn_kingdom', 35)
    expect(r1.after).toBe(20)
    expect(r1.capped).toBe(true)
    expect(r1.cap).toBe(20)
    expect(r1.nextRank?.label).toBe('騎士')

    // 扣分不受正向封頂阻擋
    const r2 = applyCappedReputationDelta(s, 'dawn_kingdom', -8)
    expect(r2.after).toBe(12)
    expect(r2.capped).toBe(false)

    // 冒險者公會不受封爵封頂
    const g1 = applyCappedReputationDelta(s, 'guild', 120)
    expect(g1.after).toBe(120)
    expect(g1.capped).toBe(false)
  })

  it('commitReport 寫入聲望時自動遵守封頂並追加提示', () => {
    const s = makeTestState('dawnlight')
    const rep = commitReport(
      s,
      makeMockReport(s, {
        action: '協助晨曦王國清剿山賊',
        outcome: { summary: '獲得民眾讚譽。', status: 'ok' },
        changes: {
          reputation: [{ faction: 'dawn_kingdom', delta: 45 }],
        },
      }),
    )
    expect(s.reputation.human_alliance).toBe(20)
    expect(s.reputation.dawn_kingdom).toBeUndefined()
    expect(rep.outcome.summary).toContain('當前爵位上限 20')
    expect(rep.outcome.summary).toContain('騎士')
  })

  it('高階貴族識別與引薦資格：男爵可保舉騎士，公爵可保舉伯爵，王族／大主教 T6 可保舉公爵', () => {
    const baron = makeMockNoble({ id: 'n_baron', name: '巴倫男爵', nobleRank: '男爵' })
    const duke = makeMockNoble({ id: 'n_duke', name: '阿爾伯特公爵', nobleRank: '公爵' })
    const monarch = makeMockNoble({
      id: 'npc_aurelia_special',
      name: '奧蕾莉亞女卿',
      tags: ['royal', 'noble'],
      occupation: '晨曦王國攝政王女',
    })
    const commoner = makeMockNoble({ id: 'n_com', name: '路人甲', tags: ['commoner'], nobleRank: undefined })

    expect(resolveNpcSponsorTier(baron).tier).toBe(2)
    expect(resolveNpcSponsorTier(duke).tier).toBe(5)
    expect(resolveNpcSponsorTier(monarch).tier).toBe(6)
    expect(resolveNpcSponsorTier(commoner).tier).toBe(0)
  })

  it('對話懇請引薦與舌戰 noble_endorse 皆可簽發書面引薦信', () => {
    const s = makeTestState('dawnlight')
    const baron = makeMockNoble({ id: 'n_baron_dlg', name: '克勞德男爵', nobleRank: '男爵' })
    ;(s.npcs ??= {})[baron.id] = baron

    // 好感不足時不可直接對話懇請
    const checkLow = evaluateSponsorRequest(s, baron)
    expect(checkLow.eligibleNpc).toBe(true)
    expect(checkLow.canRequest).toBe(false)

    // 提升好感至達標後可簽發
    ensureRelationship(s, baron)
    setAffinity(s, baron.id, 50)
    const checkOk = evaluateSponsorRequest(s, baron)
    expect(checkOk.canRequest).toBe(true)

    const granted = grantNobleEndorsement(s, baron, 'dawn_kingdom', 'relation')
    expect(granted.ok).toBe(true)
    expect(endorsementsForFaction(s, 'dawn_kingdom').some((e) => e.npcId === baron.id)).toBe(true)

    // 再次檢查顯示已獲引薦
    const checkAfter = evaluateSponsorRequest(s, baron)
    expect(checkAfter.alreadyEndorsed).toBe(true)
    expect(checkAfter.canRequest).toBe(false)

    // 舌戰 noble_endorse 勝出也直接簽發引薦信
    const earl = makeMockNoble({ id: 'n_earl_deb', name: '維克多伯爵', nobleRank: '伯爵' })
    ;(s.npcs ??= {})[earl.id] = earl
    const debReport = makeMockReport(s, { action: '舌戰權貴背書' })
    const debRes = executeDebateGoalOnVictory(
      s,
      earl,
      {
        kind: 'noble_endorse',
        label: '權貴引薦',
        goalText: '懇請伯爵出具晉爵引薦信',
        rewardPreview: '獲得貴族引薦信',
        blockedStyles: [],
        blockedReasons: {},
      },
      'logic',
      debReport,
    )
    expect(debRes.executed).toBe(true)
    expect(endorsementsForFaction(s, 'dawn_kingdom').some((e) => e.npcId === earl.id && e.source === 'debate')).toBe(true)
  })

  it('五階授勳晉升：聲望達標＋更高階引薦人＋禮金，逐階解封聲望上限並享世界名聲禮金折扣', () => {
    const s = makeTestState('dawnlight')
    const monarch = makeMockNoble({
      id: 'n_regent',
      name: '晨曦攝政王',
      tags: ['royal', 'noble'],
      occupation: '國王',
    })
    ;(s.npcs ??= {})[monarch.id] = monarch

    // 先拉高世界名聲，驗證授勳禮金確實享受折扣
    addWorldFame(s, { delta: 120, title: '討伐魔龍', category: 'boss' })
    const fameRank = worldFameRankOf(s)
    expect(fameRank.feeDiscount).toBeGreaterThan(0)

    // 1) 晉升騎士：缺聲望與引薦信時不可晉升
    let chk = checkNobilityPromotion(s, 'dawn_kingdom')!
    expect(chk.canPromote).toBe(false)
    expect(chk.repOk).toBe(false)
    expect(chk.sponsorOk).toBe(false)

    // 達標聲望 20 + 取得王族引薦信
    applyCappedReputationDelta(s, 'dawn_kingdom', 20)
    grantNobleEndorsement(s, monarch, 'dawn_kingdom', 'relation')
    chk = checkNobilityPromotion(s, 'dawn_kingdom')!
    expect(chk.canPromote).toBe(true)
    expect(chk.finalFeeCc).toBeLessThan(NOBLE_TIER_MAP.knight.feeCc)

    const invKnight = performInvestiture(s, 'dawn_kingdom')
    expect(invKnight.ok).toBe(true)
    expect(invKnight.rank?.id).toBe('knight')
    expect(playerNobleRank(s, 'dawn_kingdom')).toBe('knight')
    expect(reputationCapForFaction(s, 'dawn_kingdom')).toBe(55)

    // 2) 騎士立即可通行晨光城王宮（無需再交涉衛兵）
    expect(hasKnightPalaceAccess(s, 'dawn_kingdom')).toBe(true)
    expect(palaceNeedsPersuading(s, 'dawnlight')).toBe(false)

    // 3) 繼續一路晉升到男爵 → 子爵，驗證子爵解鎖貴族區大莊園購買
    expect(manorPurchaseBlockReason(s, 'dawnlight', 'manor')).toContain('子爵')

    applyCappedReputationDelta(s, 'dawn_kingdom', 55)
    expect(s.reputation.human_alliance).toBe(55)
    expect(performInvestiture(s, 'dawn_kingdom').rank?.id).toBe('baron')
    expect(reputationCapForFaction(s, 'dawn_kingdom')).toBe(110)
    expect(manorPurchaseBlockReason(s, 'dawnlight', 'manor')).toContain('子爵')

    applyCappedReputationDelta(s, 'dawn_kingdom', 110)
    expect(s.reputation.human_alliance).toBe(110)
    expect(performInvestiture(s, 'dawn_kingdom').rank?.id).toBe('viscount')
    expect(reputationCapForFaction(s, 'dawn_kingdom')).toBe(190)

    // 子爵起不再阻擋購買貴族區莊園，且人類諸國聯邦內跨城共享爵位
    expect(manorPurchaseBlockReason(s, 'dawnlight', 'manor')).toBeNull()
    expect(manorPurchaseBlockReason(s, 'rhineburg', 'manor')).toBeNull()
  })

  it('人類諸國聯邦統合：四個人類分國聲望／爵位／引薦信／通緝皆歸併至 human_alliance', () => {
    const s = makeTestState('dawnlight')
    // 模擬舊存檔分散在四國的聲望、爵位與通緝
    s.reputation = {
      dawn_kingdom: 12,
      rhine_empire: 8,
      aude_federation: 5,
      holy_ring: 4,
      dwarf_clans: 15,
    }
    s.nobility = {
      byFaction: {
        dawn_kingdom: { rank: 'knight', grantedDay: 3, grantedAt: '晨光城' },
        rhine_empire: { rank: 'viscount', grantedDay: 9, grantedAt: '萊茵堡' },
      },
      endorsements: {
        'aude_federation:npc_e1': {
          npcId: 'npc_e1',
          npcName: '奧德伯爵',
          factionId: 'aude_federation',
          sponsorTier: 4,
          sponsorTitle: '伯爵',
          day: 8,
          source: 'relation',
        },
      },
    }
    s.wanted = { holy_ring: { day: 6 } }

    normalizeHumanAllianceState(s)

    expect(s.reputation.human_alliance).toBe(29)
    expect(s.reputation.dawn_kingdom).toBeUndefined()
    expect(s.reputation.rhine_empire).toBeUndefined()
    expect(s.reputation.aude_federation).toBeUndefined()
    expect(s.reputation.holy_ring).toBeUndefined()
    expect(s.reputation.dwarf_clans).toBe(15)
    expect(playerNobleRank(s, 'human_alliance')).toBe('viscount')
    expect(playerNobleRank(s, 'dawn_kingdom')).toBe('viscount')
    expect(playerNobleRank(s, 'soriel')).toBeNull()
    expect(endorsementsForFaction(s, 'human_alliance').some((e) => e.npcId === 'npc_e1')).toBe(true)
    expect(s.wanted?.human_alliance).toEqual({ day: 6 })
    expect(s.wanted?.holy_ring).toBeUndefined()
  })

  it('莊園購買實測：平民在 buyHome 買 manor 區空地會拋錯，晉升子爵後順利成交', () => {
    const s = makeTestState('dawnlight')
    const manorLot = s.lots?.find((l) => l.location === 'dawnlight' && l.district === 'manor')
    if (manorLot) {
      expect(() => buyHome(s, manorLot.id, '林恩莊園')).toThrow(/子爵/)
      // 直接賦予子爵身份
      const monarch = makeMockNoble({ id: 'n_k', name: '晨曦國王', tags: ['royal'], occupation: '國王' })
      grantNobleEndorsement(s, monarch, 'dawn_kingdom', 'relation')
      applyCappedReputationDelta(s, 'dawn_kingdom', 20)
      performInvestiture(s, 'dawn_kingdom')
      applyCappedReputationDelta(s, 'dawn_kingdom', 55)
      performInvestiture(s, 'dawn_kingdom')
      applyCappedReputationDelta(s, 'dawn_kingdom', 110)
      performInvestiture(s, 'dawn_kingdom')

      const home = buyHome(s, manorLot.id, '林恩莊園')
      expect(home.name).toBe('林恩莊園')
    }
  })

  it('貴族領地俸祿：受封當日需等 30 天，滿 30 天可領取並重置冷卻', () => {
    const s = makeTestState('dawnlight')
    const monarch = makeMockNoble({ id: 'n_k2', name: '晨曦國王', tags: ['royal'], occupation: '國王' })
    grantNobleEndorsement(s, monarch, 'dawn_kingdom', 'relation')
    applyCappedReputationDelta(s, 'dawn_kingdom', 20)
    performInvestiture(s, 'dawn_kingdom')

    const st0 = stipendStatusForFaction(s, 'dawn_kingdom')
    expect(st0.eligible).toBe(false)
    expect(st0.daysLeft).toBe(STIPEND_INTERVAL_DAYS)
    expect(claimNobilityStipend(s, 'dawn_kingdom').ok).toBe(false)

    // 時間推進 30 天
    s.time.day += STIPEND_INTERVAL_DAYS
    const beforeMoney = s.money_cc
    const st30 = stipendStatusForFaction(s, 'dawn_kingdom')
    expect(st30.eligible).toBe(true)

    const claimed = claimNobilityStipend(s, 'dawn_kingdom')
    expect(claimed.ok).toBe(true)
    expect(claimed.amountCc).toBe(NOBLE_TIER_MAP.knight.stipendCc)
    expect(s.money_cc).toBe(beforeMoney + NOBLE_TIER_MAP.knight.stipendCc)

    // 領完再次進入冷卻
    expect(claimNobilityStipend(s, 'dawn_kingdom').ok).toBe(false)
  })

  it('世界名聲成長、大事記與 AI 上下文格式化', () => {
    const s = makeTestState('dawnlight')
    expect(worldFameScore(s)).toBe(0)
    expect(worldFameRankOf(s).title).toBe('籍籍無名')

    addWorldFame(s, { delta: 40, title: '公會晉升白銀階', category: 'guild' })
    addWorldFame(s, { delta: 60, title: '擊敗遠古灰石巨龍', category: 'boss' })
    expect(worldFameScore(s)).toBe(100)
    expect(worldFameRankOf(s).level).toBeGreaterThanOrEqual(3)
    expect(s.worldFame?.deeds.length).toBe(2)

    const ctx = formatNobilityPromptContext(s)
    expect(ctx).toContain('世界名聲')
    expect(ctx).toContain('100')
  })

  it('預設世界 NPC（如奧蕾莉亞女卿、塞德里克大主教）自動具備高階引薦資格', () => {
    const s = makeTestState('dawnlight')
    const aurelia = npcRecord(s, 'npc_aurelia_special')
    const cedric = npcRecord(s, 'npc_cedric_special')
    if (aurelia) {
      expect(resolveNpcSponsorTier(aurelia).tier).toBeGreaterThanOrEqual(5)
    }
    if (cedric) {
      expect(resolveNpcSponsorTier(cedric).tier).toBeGreaterThanOrEqual(5)
    }
  })
})

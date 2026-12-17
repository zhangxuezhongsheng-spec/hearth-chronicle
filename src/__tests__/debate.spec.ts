import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import type { NpcRecord } from '@/engine/types'
import {
  applyDebateInterjection,
  buildPresetDebateDeck,
  buildRuleDebateOpening,
  claimDebateInsight,
  computePlayerDebateStats,
  createDebateSession,
  DEBATE_DECK_MAX,
  DEBATE_DECK_MIN,
  DEBATE_MAX_UPGRADE,
  debateCooldownBlocked,
  endPlayerTurnAndResolveEnemy,
  ensureDebateProfile,
  forfeitDebate,
  grantDebateCard,
  inferDebateArchetype,
  inferDebateSocialTier,
  MAX_DEBATE_ARG_SLOTS,
  MAX_FREE_INTERJECTIONS,
  playDebateCard,
  resolveCoinFlipAndBegin,
  setActiveDebateDeck,
  settleDebateSession,
} from '@/engine/debate'
import { resolveCardStats, STARTER_DEBATE_DECK } from '@/engine/debateCards'
import {
  buildRuleDebateInterjection,
  parseDebateFreeFulfillResponse,
  parseDebateInterjectionResponse,
  parseDebateOpeningResponse,
} from '@/narrator/debateAi'
import {
  applyFreeDebateFulfillment,
  listDebateGoalsForNpc,
} from '@/engine/debateGoals'
import { discount, shopKey } from '@/engine/trade'
import { innCost } from '@/engine/rest'
import { alertLevel, raiseAlert } from '@/engine/security'

function registerNpc(s: ReturnType<typeof newGame>, overrides: Partial<NpcRecord> = {}): NpcRecord {
  const npc: NpcRecord = {
    id: 'npc_test_merchant',
    name: '精明商賈巴爾',
    race: 'human',
    gender: 'male',
    role: 'commoner',
    occupation: '行商',
    level: 4,
    traits: ['精明', '計較'],
    ...overrides,
  }
  s.npcs ??= {}
  s.npcs[npc.id] = npc
  return npc
}

describe('嘴炮系統（爐火舌戰）完整核心引擎驗證', () => {
  it('1. 話術典籍收藏、最高 +2 自動升階、10~20 張牌組校驗與預設切換', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', gender: 'male', seed: 2026 })
    const profile = ensureDebateProfile(s)
    // 起手包含 12 張通用底牌，並可能自動附帶 1 張職業招牌卡
    expect(profile.activeDeck.length).toBeGreaterThanOrEqual(STARTER_DEBATE_DECK.length)
    expect(profile.activeDeck.length).toBeGreaterThanOrEqual(DEBATE_DECK_MIN)

    // 重複獲得卡牌應精煉升階，最高封頂 +2
    const cardId = 'lg_dissect'
    const r1 = grantDebateCard(s, cardId)
    expect(r1.action).toBe('unlocked')
    expect(profile.collection[cardId]).toBe(0)

    const r2 = grantDebateCard(s, cardId)
    expect(r2.action).toBe('upgraded')
    expect(profile.collection[cardId]).toBe(1)

    const r3 = grantDebateCard(s, cardId)
    expect(r3.action).toBe('upgraded')
    expect(profile.collection[cardId]).toBe(DEBATE_MAX_UPGRADE)

    const r4 = grantDebateCard(s, cardId)
    expect(r4.action).toBe('maxed')
    expect(profile.collection[cardId]).toBe(DEBATE_MAX_UPGRADE)

    // 確認保守數值成長（+2 不膨脹失控）
    const base = resolveCardStats(cardId, 0)
    const max = resolveCardStats(cardId, 2)
    expect((max.effect.logicDmg ?? 0)).toBeGreaterThan(base.effect.logicDmg ?? 0)
    expect((max.effect.logicDmg ?? 0) - (base.effect.logicDmg ?? 0)).toBeLessThanOrEqual(4)

    // 牌組張數邊界校驗（小於 10 或大於 20 應拋錯）
    expect(() => setActiveDebateDeck(s, ['lg_reason'])).toThrow()
    expect(() => setActiveDebateDeck(s, Array(DEBATE_DECK_MAX + 1).fill('lg_reason'))).toThrow()

    // 4 套預設均合法
    for (const preset of ['balanced', 'logic', 'intimidate', 'charm'] as const) {
      const deck = buildPresetDebateDeck(s, preset)
      expect(deck.length).toBeGreaterThanOrEqual(DEBATE_DECK_MIN)
      expect(deck.length).toBeLessThanOrEqual(DEBATE_DECK_MAX)
      expect(() => setActiveDebateDeck(s, deck)).not.toThrow()
    }
  })

  it('2. 全 NPC 原型與社會階層（T0~T4）＋等級縮放，以及 5 檔開局優劣勢判定', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', gender: 'male', seed: 2027 })
    const commoner = registerNpc(s, { id: 'npc_c', name: '菜農老王', occupation: '菜農', level: 2 })
    const noble = registerNpc(s, {
      id: 'npc_n',
      name: '晨光公爵奧古斯特',
      occupation: '大貴族',
      nobleRank: 'duke',
      level: 12,
    })

    expect(inferDebateSocialTier(commoner)).toBe(0)
    expect(inferDebateSocialTier(noble)).toBe(4)
    expect(inferDebateArchetype(noble)).toBe('noble')

    // 無名小卒試圖硬闖宮廷大貴族 -> 觸發劣勢開局
    const hardOpening = buildRuleDebateOpening(s, noble, '硬闖王宮要求你立刻免稅放行')
    expect(['player_disadvantage', 'player_major_disadvantage']).toContain(hardOpening.advantage)

    const sessCommoner = createDebateSession(s, commoner.id, { playerGoal: '買菜便宜兩枚銅幣' })
    const sessNoble = createDebateSession(s, noble.id, { playerGoal: '請求簽署通行令', opening: hardOpening })
    expect(sessNoble.enemyMaxLogic).toBeGreaterThan(sessCommoner.enemyMaxLogic)
    expect(sessNoble.enemyMaxIntimidate).toBeGreaterThan(sessCommoner.enemyMaxIntimidate)
    expect(sessNoble.enemyMaxCharm).toBeGreaterThan(sessCommoner.enemyMaxCharm)

    // 局外屬性僅影響定力與冷靜上限
    const stats = computePlayerDebateStats(s)
    expect(stats.maxResolve).toBeGreaterThanOrEqual(20)
    expect(stats.composureCap).toBeGreaterThanOrEqual(12)
  })

  it('3. 三條獨立勝利防線：邏輯打空勝、威懾打空勝、心防填滿勝（含 50% 動搖加成）', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 2028 })
    const npc = registerNpc(s, { id: 'npc_tri', level: 2 })

    // A) 邏輯打空勝
    const sLogic = createDebateSession(s, npc.id, { playerGoal: '以理服人' })
    resolveCoinFlipAndBegin(sLogic)
    sLogic.enemyComposure = 0
    sLogic.enemyArgs = []
    sLogic.enemyLogic = 3
    sLogic.ap = 5
    sLogic.hand = [{ uid: 'test_l1', cardId: 'lg_reason', upgradeLevel: 0 }]
    expect(playDebateCard(sLogic, 'test_l1').ok).toBe(true)
    expect(sLogic.status).toBe('victory')
    expect(sLogic.winType).toBe('logic')

    // B) 威懾打空勝
    const sInt = createDebateSession(s, npc.id, { playerGoal: '強硬壓服' })
    resolveCoinFlipAndBegin(sInt)
    sInt.enemyComposure = 0
    sInt.enemyArgs = []
    sInt.enemyIntimidate = 5
    sInt.ap = 5
    sInt.hand = [{ uid: 'test_i1', cardId: 'in_slam_table', upgradeLevel: 0 }]
    expect(playDebateCard(sInt, 'test_i1').ok).toBe(true)
    expect(sInt.status).toBe('victory')
    expect(sInt.winType).toBe('intimidate')

    // C) 心防填滿勝（且 >= 50% 享動搖 +20% 增幅）
    const sCharm = createDebateSession(s, npc.id, { playerGoal: '溫言攻心' })
    resolveCoinFlipAndBegin(sCharm)
    sCharm.enemyArgs = []
    sCharm.enemyCharm = Math.ceil(sCharm.enemyMaxCharm * 0.6)
    const beforeCharm = sCharm.enemyCharm
    sCharm.ap = 5
    sCharm.hand = [{ uid: 'test_c1', cardId: 'ch_warm_smile', upgradeLevel: 0 }]
    expect(playDebateCard(sCharm, 'test_c1').ok).toBe(true)
    expect(sCharm.enemyCharm - beforeCharm).toBeGreaterThanOrEqual(4)

    sCharm.enemyCharm = sCharm.enemyMaxCharm - 3
    sCharm.hand = [{ uid: 'test_c2', cardId: 'ch_warm_smile', upgradeLevel: 0 }]
    expect(playDebateCard(sCharm, 'test_c2').ok).toBe(true)
    expect(sCharm.status).toBe('victory')
    expect(sCharm.winType).toBe('charm')
  })

  it('4. 雙方最多 5 個外圍論點槽、邏輯破論點收益與敵方回合行動推進', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'wizard', gender: 'male', seed: 2029 })
    const npc = registerNpc(s, { id: 'npc_slots', level: 3 })
    const sess = createDebateSession(s, npc.id, { playerGoal: '拆穿帳本漏洞' })
    resolveCoinFlipAndBegin(sess)
    expect(sess.enemyArgs.length).toBeLessThanOrEqual(MAX_DEBATE_ARG_SLOTS)
    expect(sess.playerArgs.length).toBeLessThanOrEqual(MAX_DEBATE_ARG_SLOTS)

    // 若開局敵方沒立論點，塞入一個破綻論點供測試
    if (sess.enemyArgs.length === 0) {
      sess.enemyArgs.push({
        uid: 'arg_test_flaw',
        defId: 'logic_flaw',
        name: '邏輯漏洞',
        icon: '🕳️',
        category: 'flaw',
        side: 'enemy',
        hp: 3,
        maxHp: 3,
        composure: 0,
        desc: '測試破綻',
      })
    }
    const targetArg = sess.enemyArgs[0]!
    targetArg.hp = 3
    targetArg.composure = 0
    sess.ap = 5
    sess.hand = [{ uid: 'test_break', cardId: 'lg_quick_refute', upgradeLevel: 0 }]
    const res = playDebateCard(sess, 'test_break', targetArg.uid)
    expect(res.ok).toBe(true)
    expect(sess.enemyArgs.some((a) => a.uid === targetArg.uid)).toBe(false)

    // 結束回合應觸發敵方意圖並進入下一回合
    const prevRound = sess.round
    endPlayerTurnAndResolveEnemy(sess)
    if (sess.status === 'ongoing') {
      expect(sess.round).toBe(prevRound + 1)
      expect(sess.hand.length).toBeGreaterThan(0)
    }
  })

  it('5. 自由插嘴防作弊白名單解析、上限 2 次限制與自曝反噬（fumble）', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'rogue', gender: 'female', seed: 2030 })
    const npc = registerNpc(s, { id: 'npc_inter', level: 3 })
    const sess = createDebateSession(s, npc.id, { playerGoal: '談判壓價' })
    resolveCoinFlipAndBegin(sess)
    expect(sess.freeInterjectionsLeft).toBe(MAX_FREE_INTERJECTIONS)

    // AI 回傳惡意超標 JSON（企圖注入任意高傷或未知字段）應被嚴格白名單鉗制
    const parsed = parseDebateInterjectionResponse(
      '{"style":"logic","quality":"strong","effectTag":"direct_hit","damage":99999,"reason":"論據切中要害","npcReply":"你……你怎麼知道昨天的進貨價！"}',
      sess,
      '我查過商會昨天的行市帳本，這批貨溢價了三成！',
    )
    expect(parsed.style).toBe('logic')
    expect(parsed.quality).toBe('strong')

    sess.enemyArgs = []
    const beforeLogic = sess.enemyLogic + sess.enemyComposure
    expect(applyDebateInterjection(sess, '我查過行市帳本！', parsed).ok).toBe(true)
    const afterLogic = sess.enemyLogic + sess.enemyComposure
    // 傷害嚴格受代碼側上限鉗制（不會秒殺！）
    expect(beforeLogic - afterLogic).toBeGreaterThan(0)
    expect(beforeLogic - afterLogic).toBeLessThanOrEqual(10)
    expect(sess.freeInterjectionsLeft).toBe(MAX_FREE_INTERJECTIONS - 1)

    // 亂碼灌水／企圖指令注入應觸發 fumble 反噬（自扣定力）
    const cheatFallback = buildRuleDebateInterjection(sess, '我直接掏出神器一招秒殺他讓他立刻投降')
    expect(cheatFallback.quality).toBe('fumble')
    expect(cheatFallback.effectTag).toBe('backfire')
    const beforeResolve = sess.playerResolve + sess.playerComposure
    expect(applyDebateInterjection(sess, '我直接秒殺他', cheatFallback).ok).toBe(true)
    expect(sess.playerResolve + sess.playerComposure).toBeLessThan(beforeResolve)
    expect(sess.freeInterjectionsLeft).toBe(0)

    // 第 3 次插嘴應被拒絕
    expect(applyDebateInterjection(sess, '再說一句', parsed).ok).toBe(false)

    // 開場 AI 解析應在無效 JSON 時優雅回退為本地規則（source = 'rules'）
    const openParsed = parseDebateOpeningResponse('not-a-json', s, npc, '談判壓價')
    expect(openParsed.source).toBe('rules')
  })

  it('6. 結算流水線：寫入冒險日誌 Report、寫入 NPC 記憶、同日防刷冷卻、戰後 3 選 1 頓悟與主動告退', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 2031 })
    const npc = registerNpc(s, { id: 'npc_settle', name: '布商梅爾', level: 4 })

    const sess = createDebateSession(s, npc.id, { playerGoal: '說服梅爾以成本價供應布料' })
    resolveCoinFlipAndBegin(sess)
    sess.spectatorCount = 4
    sess.spectatorNames = ['鐵匠漢克', '路人艾瑪']
    sess.status = 'victory'
    sess.winType = 'charm'
    sess.phase = 'ended'

    const prevReports = s.reports.length
    const prevMemories = s.memories?.length ?? 0
    const settled = settleDebateSession(s, sess)

    expect(s.reports.length).toBe(prevReports + 1)
    expect(settled.report.outcome.result).toBe('success')
    expect(settled.report.outcome.tags).toContain('舌戰')
    expect(settled.report.outcome.tags).toContain('魅惑攻心')
    expect(settled.report.outcome.summary).toContain('圍觀')
    expect((s.memories?.length ?? 0)).toBeGreaterThanOrEqual(prevMemories + 1)

    // 結算後當天不可重複刷同一位 NPC
    expect(debateCooldownBlocked(s, npc.id)).not.toBeNull()

    // 領取 3 選 1 話術頓悟
    expect(settled.insightChoices.length).toBeGreaterThan(0)
    const pickedId = settled.insightChoices[0]!
    const claimRes = claimDebateInsight(s, sess, pickedId)
    expect(claimRes.summary.length).toBeGreaterThan(0)
    expect(sess.insightClaimed).toBe(true)
    expect(pickedId in ensureDebateProfile(s).collection).toBe(true)

    // 主動告退流程
    const npc2 = registerNpc(s, { id: 'npc_forfeit', name: '衛兵隊長羅德', occupation: '衛兵', level: 6 })
    const sess2 = createDebateSession(s, npc2.id, { playerGoal: '要求放行' })
    resolveCoinFlipAndBegin(sess2)
    forfeitDebate(sess2)
    expect(sess2.status).toBe('forfeit')
    expect(sess2.phase).toBe('ended')
    const settled2 = settleDebateSession(s, sess2)
    expect(settled2.report.outcome.tags).toContain('舌戰告退')
  })

  it('7. 《殺戮尖塔》牌庫循環＋主角主動技能化牌（自動中文名）＋專屬 3D 舞台場景判定', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', gender: 'male', seed: 2032 })
    const pc = s.party.find((m) => m.isPlayer)!
    pc.abilities = ['second_wind', '烈焰斬']
    const npc = registerNpc(s, { id: 'npc_spire', name: '商會執事克萊恩', level: 5 })

    const sess = createDebateSession(s, npc.id, { playerGoal: '爭取商會通關文書' })
    // 確認專屬 3D 舞台類型已依開戰位置自動判定
    expect(['plaza', 'hall', 'tavern', 'market', 'camp']).toContain(sess.venueKind)
    // 確認英文 ID 技能（如 second_wind）已自動解析為中文名，不會再印出英文 ID
    expect(sess.drawPile.some((c) => c.customName && /[a-zA-Z_]/.test(c.customName))).toBe(false)
    expect(sess.drawPile.some((c) => c.fromAbility === '烈焰斬' && c.customName === '烈焰斬')).toBe(true)
    expect(sess.drawPile.some((c) => !!c.fromAbility && c.fromAbility !== '烈焰斬')).toBe(true)

    resolveCoinFlipAndBegin(sess)
    expect(sess.hand.length).toBeGreaterThanOrEqual(4)
    expect(sess.lastDrawnUids.length).toBe(sess.hand.length)

    // 強制保留足夠定力，連打多回合直到抽牌堆抽空並觸發棄牌堆洗回刷新！
    sess.playerResolve = 999
    sess.playerMaxResolve = 999
    sess.enemyLogic = 999
    sess.enemyIntimidate = 999
    sess.enemyCharm = 0
    let prevReshuffle = sess.reshuffleCount
    for (let i = 0; i < 5; i++) {
      endPlayerTurnAndResolveEnemy(sess)
      expect(sess.hand.length).toBeGreaterThanOrEqual(3)
      if (sess.reshuffleCount > prevReshuffle) break
    }
    expect(sess.reshuffleCount).toBeGreaterThan(prevReshuffle)
    // 驗證實戰出牌台詞與對手原型的動態回嗆氣泡（邏輯／威懾怒懟／魅惑）均已接通
    sess.ap = 5
    sess.hand = [{ uid: 'q_in', cardId: 'in_slam_table', upgradeLevel: 0 }]
    expect(playDebateCard(sess, 'q_in').ok).toBe(true)
    expect((sess.lastPlayerBubble ?? '').length).toBeGreaterThan(4)
    expect((sess.lastEnemyBubble ?? '').length).toBeGreaterThan(4)
  })

  it('8. 流派禁手免疫鐵律：勸自由冒險者入隊「威懾無效」，勝利後真實免佣入隊！', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 2033 })
    const adv = registerNpc(s, {
      id: 'npc_free_adv',
      name: '流浪劍客凱文',
      role: 'adventurer',
      occupation: '冒險者',
      class: 'fighter',
      level: 4,
    })

    const goals = listDebateGoalsForNpc(s, adv)
    const recruitGoal = goals.find((g) => g.kind === 'recruit_party')
    expect(recruitGoal).toBeDefined()
    expect(recruitGoal!.blockedStyles).toContain('intimidate')

    // 開戰勸入隊：威懾條應被上鎖免疫
    const sess = createDebateSession(s, adv.id, {
      playerGoal: recruitGoal!.goalText,
      goalKind: 'recruit_party',
    })
    expect(sess.blockedStyles).toContain('intimidate')
    resolveCoinFlipAndBegin(sess)
    sess.enemyArgs = []
    sess.enemyComposure = 0
    const beforeInt = sess.enemyIntimidate
    sess.ap = 5
    sess.hand = [{ uid: 'test_blocked_int', cardId: 'in_slam_table', upgradeLevel: 0 }]
    const resInt = playDebateCard(sess, 'test_blocked_int')
    expect(resInt.ok).toBe(true)
    expect(resInt.feedback).toContain('威懾免疫')
    expect(sess.enemyIntimidate).toBe(beforeInt)
    expect(sess.status).toBe('ongoing')

    // 改用邏輯擊空防線勝出 → 結算後真的進入 state.party！
    sess.enemyLogic = 3
    sess.ap = 5
    sess.hand = [{ uid: 'test_win_logic', cardId: 'lg_reason', upgradeLevel: 0 }]
    expect(playDebateCard(sess, 'test_win_logic').ok).toBe(true)
    expect(sess.status).toBe('victory')
    expect(sess.winType).toBe('logic')

    const settled = settleDebateSession(s, sess)
    expect(settled.goalExecution?.executed).toBe(true)
    expect(s.party.some((m) => m.id === adv.id)).toBe(true)
  })

  it('9. 商鋪砍價與旅店殺價真實生效：discount 與 innCost 立刻變便宜！', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'rogue', gender: 'male', seed: 2034 })
    const smith = registerNpc(s, {
      id: 'keeper_dawnspire_smithy',
      name: '鐵匠布倫希',
      keeper: 'smithy',
      occupation: '鐵匠鋪老闆',
      level: 4,
    })
    const sk = shopKey(s, 'smithy')
    const discBefore = discount(s, sk)

    // 即使玩家不點晶片、自己手打「給我便宜點打個折」，智慧路由也要自動識別 shop_discount！
    const sessShop = createDebateSession(s, smith.id, { playerGoal: '老闆給我便宜點打個折吧' })
    expect(sessShop.goalSpec.kind).toBe('shop_discount')
    sessShop.status = 'victory'
    sessShop.winType = 'charm'
    sessShop.phase = 'ended'
    const settledShop = settleDebateSession(s, sessShop)
    expect(settledShop.goalExecution?.executed).toBe(true)
    expect(discount(s, sk)).toBeGreaterThan(discBefore)

    // 旅店殺價：住店費用 innCost 當日直接大減！
    const innKeeper = registerNpc(s, {
      id: 'keeper_inn_test',
      name: '客棧老闆娘露絲',
      keeper: 'inn',
      occupation: '旅店老闆',
      level: 3,
    })
    const costBefore = innCost(s)
    const sessInn = createDebateSession(s, innKeeper.id, {
      playerGoal: '今晚房費給我們算便宜點',
      goalKind: 'inn_discount',
    })
    sessInn.status = 'victory'
    sessInn.winType = 'logic'
    sessInn.phase = 'ended'
    settleDebateSession(s, sessInn)
    expect(innCost(s)).toBeLessThan(costBefore)
  })

  it('10. 衛兵雙禁手（威懾＋魅惑無效）與邏輯通融真實發放城門通行證／降警戒', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'wizard', gender: 'male', seed: 2035 })
    raiseAlert(s, s.location, 2)
    expect(alertLevel(s, s.location)).toBe(2)

    const guard = registerNpc(s, {
      id: 'npc_gate_guard',
      name: '城門衛兵卡爾',
      occupation: '城門衛兵',
      tags: ['guard'],
      level: 5,
    })
    const sess = createDebateSession(s, guard.id, {
      playerGoal: '請通融放行並減輕警戒',
      goalKind: 'guard_pass',
    })
    expect(sess.blockedStyles).toContain('intimidate')
    expect(sess.blockedStyles).toContain('charm')
    expect(sess.blockedStyles).not.toContain('logic')

    sess.status = 'victory'
    sess.winType = 'logic'
    sess.phase = 'ended'
    const settled = settleDebateSession(s, sess)
    expect(settled.goalExecution?.executed).toBe(true)
    expect(s.gatePass?.[s.location]).toBe(s.time.day)
    expect(alertLevel(s, s.location)).toBe(1)
  })

  it('11. 自由目的勝利後寫入永久承諾記憶 ＋ AI 白名單嚴格限額防刷錢／防刷神裝', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'bard', gender: 'male', seed: 2036 })
    const villager = registerNpc(s, { id: 'npc_villager_free', name: '村民老湯姆', occupation: '農夫', level: 2 })
    const sess = createDebateSession(s, villager.id, {
      playerGoal: '拜託你借我一點盤纏並答應明天替我作證',
      goalKind: 'free_custom',
    })
    expect(sess.goalSpec.kind).toBe('free_custom')
    sess.status = 'victory'
    sess.winType = 'charm'
    sess.phase = 'ended'

    const settled = settleDebateSession(s, sess)
    expect(settled.goalExecution?.needsFreeAiFulfill).toBe(true)
    expect((s.memories ?? []).some((m) => m.scene === '舌戰口頭約定' && m.importance >= 3 && m.indelible)).toBe(true)

    // 測試 AI 妄圖回傳 999999 白鶴＋不存在的神器 → 必須被安全白名單硬封頂攔截！
    const beforeMoney = s.money_cc
    const verdict = parseDebateFreeFulfillResponse(JSON.stringify({
      fulfillSummary: '老湯姆掏出零錢並拍胸脯保證明天一定出庭作證',
      effects: [
        { type: 'money_gift', amount: 999999, reason: '借盤纏' },
        { type: 'item_gift', itemName: '創世滅龍神劍+999', qty: 99, reason: '作弊道具' },
        { type: 'promise', summary: '明天上午會在廣場替主角作證' },
      ],
    }))
    expect(verdict).not.toBeNull()
    const notes = applyFreeDebateFulfillment(s, villager, sess.socialTier, 'charm', verdict!, settled.report)
    // T0 平民最多只允許 20 白鶴，絕不可爆給 999999！
    expect(s.money_cc - beforeMoney).toBeLessThanOrEqual(20)
    expect(s.money_cc - beforeMoney).toBeGreaterThan(0)
    expect(s.inventory.some((i) => i.name === '創世滅龍神劍+999')).toBe(false)
    expect(notes.length).toBeGreaterThanOrEqual(1)
  })
})

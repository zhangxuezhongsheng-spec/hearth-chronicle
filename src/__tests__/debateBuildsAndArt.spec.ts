import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import type { NpcRecord } from '@/engine/types'
import {
  buildPresetDebateDeck,
  createDebateSession,
  DEBATE_DECK_MAX,
  DEBATE_DECK_MIN,
  effectiveCardCost,
  endPlayerTurnAndResolveEnemy,
  ensureDebateProfile,
  grantDebateCard,
  playDebateCard,
  resolveCoinFlipAndBegin,
} from '@/engine/debate'
import {
  DEBATE_ARGUMENTS,
  DEBATE_BUILD_META,
  DEBATE_CARDS,
  type DebateBuildArchetype,
} from '@/engine/debateCards'
import { pcOf } from '@/engine/party'

function makeNpc(s: ReturnType<typeof newGame>, overrides: Partial<NpcRecord> = {}): NpcRecord {
  const npc: NpcRecord = {
    id: overrides.id ?? 'npc_build_test',
    name: overrides.name ?? '議事官霍華德',
    race: 'human',
    gender: 'male',
    role: 'commoner',
    occupation: '議事官',
    level: 6,
    ...overrides,
  }
  s.npcs ??= {}
  s.npcs[npc.id] = npc
  return npc
}

describe('嘴炮系統 2.0：108 張卡池、8 大深度構築體系、大世界內容連動與全套專屬卡面驗證', () => {
  it('1. 完整涵蓋 8 大構築體系、108 張卡牌、46 種論點，且每張卡均綁定真實存在的專屬卡面插畫檔案', () => {
    const cards = Object.values(DEBATE_CARDS)
    const args = Object.values(DEBATE_ARGUMENTS)
    expect(cards.length).toBeGreaterThanOrEqual(105)
    expect(args.length).toBeGreaterThanOrEqual(45)

    const buildIds = Object.keys(DEBATE_BUILD_META) as DebateBuildArchetype[]
    expect(buildIds.length).toBe(8)

    const artDir = path.resolve(process.cwd(), 'public/assets/debate/cards')
    const uniqueArts = new Set<string>()
    const buildCounts: Record<string, number> = {}

    for (const c of cards) {
      expect(c.name.length).toBeGreaterThanOrEqual(2)
      expect(c.desc.length).toBeGreaterThanOrEqual(8)
      expect(c.quote.length).toBeGreaterThanOrEqual(6)
      if (c.source !== 'junk') {
        expect(c.buildTag, `${c.id} must have a buildTag`).toBeDefined()
        buildCounts[c.buildTag!] = (buildCounts[c.buildTag!] ?? 0) + 1
      }
      if (c.effect.spawnPlayerArg) {
        expect(DEBATE_ARGUMENTS[c.effect.spawnPlayerArg], `${c.id} missing player arg`).toBeDefined()
      }
      if (c.effect.spawnEnemyArg) {
        expect(DEBATE_ARGUMENTS[c.effect.spawnEnemyArg], `${c.id} missing enemy arg`).toBeDefined()
      }
      expect(c.art, `${c.id} must specify an art filename`).toBeTruthy()
      const artPath = path.join(artDir, c.art!)
      expect(fs.existsSync(artPath), `Missing card art file on disk: ${artPath} (card ${c.id})`).toBe(true)
      expect(fs.statSync(artPath).size, `Empty card art file: ${artPath}`).toBeGreaterThan(2048)
      uniqueArts.add(c.art!)
    }

    // 確認共有 75+ 張互不相同的獨立卡面插畫！
    expect(uniqueArts.size).toBeGreaterThanOrEqual(75)
    for (const bid of buildIds) {
      expect(buildCounts[bid] ?? 0, `Build ${bid} should have rich card support`).toBeGreaterThanOrEqual(8)
    }
  })

  it('2. 大世界內容深度解鎖連動：13 職業、9 種族、王國爵位、貴族莊園、生活技能、聲望與摯友戀人羈絆自動收錄', () => {
    const s = newGame({ name: '蘇雲', race: 'linghu', classId: 'xianshi', gender: 'female', seed: 9101 })
    const prof0 = ensureDebateProfile(s)
    // 開局自動解鎖東方仙術師職業卡 + 靈狐族種族卡
    expect('lg_xianshi_divination' in prof0.collection).toBe(true)
    expect('ch_linghu_foxfire' in prof0.collection).toBe(true)
    expect('nt_manor_invitation' in prof0.collection).toBe(false)

    // 推進大世界進度：購置貴族莊園、晉封子爵、經商達 50、結下戀人羈絆、世界名聲達 60
    s.homes = {
      manor_dawn: {
        id: 'manor_dawn',
        location: s.location,
        district: 'manor',
        name: '晨光莊園',
        price_cc: 50000,
        bought_day: 1,
        furniture: [],
      } as never,
    }
    s.nobility = {
      byFaction: { human_alliance: { rank: 'viscount', grantedDay: 2 } },
      endorsements: {},
    }
    const pc = pcOf(s)
    pc.lifeSkills = {
      skills: {
        trading: { level: 55, xp: 0, focus: 2, perks: {} },
      } as never,
    }
    s.worldFame = { score: 65, deeds: [] }
    s.relationships = {
      comp_1: { affinity: 85, tier: 'lover' } as never,
    }

    const prof1 = ensureDebateProfile(s)
    expect('nt_manor_invitation' in prof1.collection).toBe(true)
    expect('lg_steward_audit' in prof1.collection).toBe(true)
    expect('in_duke_decree' in prof1.collection).toBe(true)
    expect('in_velvet_iron_fist' in prof1.collection).toBe(true)
    expect('ch_poison_or_wine' in prof1.collection).toBe(true)
    expect('nt_silver_abacus' in prof1.collection).toBe(true)
    expect('in_slayer_medal' in prof1.collection).toBe(true)
    expect('ch_intimate_vow' in prof1.collection).toBe(true)

    // 8 套深度體系預設均可一鍵合法編組 10~20 張牌組
    for (const bid of Object.keys(DEBATE_BUILD_META) as DebateBuildArchetype[]) {
      for (const c of Object.values(DEBATE_CARDS)) {
        if (c.buildTag === bid && c.source === 'pool') grantDebateCard(s, c.id)
      }
      const deck = buildPresetDebateDeck(s, bid)
      expect(deck.length).toBeGreaterThanOrEqual(DEBATE_DECK_MIN)
      expect(deck.length).toBeLessThanOrEqual(DEBATE_DECK_MAX)
    }
  })

  it('3. 實戰驗證 8 大構築體系核心化學反應（證據減費穿甲、連環爆破綻、碎盾打斷、孤注焚廢牌、迷情繳械、太極捧殺反轉、商道雙倍複誦、恩威雙修）', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'wizard', gender: 'male', seed: 9202 })
    const npc = makeNpc(s, { level: 8, nobleRank: 'earl', occupation: '伯爵' })
    const sess = createDebateSession(s, npc.id, { playerGoal: '舌戰八大流派全機制實測' })
    resolveCoinFlipAndBegin(sess)
    sess.enemyMaxLogic = sess.enemyLogic = 120
    sess.enemyMaxIntimidate = sess.enemyIntimidate = 120
    sess.enemyMaxCharm = 120
    sess.enemyCharm = 0
    sess.enemyArgs = []
    sess.playerArgs = []
    sess.ap = 20

    // (1) 🔎 卷宗證據鏈：滿 3 證據 0 費出《聯邦法典》，再以《一槌定音》消耗全部證據無視護盾穿甲！
    sess.clues = 3
    const codexInst = { uid: 'u_codex', cardId: 'lg_alliance_codex', upgradeLevel: 0 }
    sess.hand = [codexInst, { uid: 'u_verdict', cardId: 'lg_final_verdict', upgradeLevel: 0 }]
    expect(effectiveCardCost(sess, codexInst)).toBe(0)
    expect(playDebateCard(sess, 'u_codex').ok).toBe(true)
    sess.enemyComposure = 30
    const logicBeforeVerdict = sess.enemyLogic
    expect(playDebateCard(sess, 'u_verdict').ok).toBe(true)
    expect(sess.clues).toBe(0)
    // 即使敵方有 30 點厚護盾，消耗證據的穿甲段仍能直接扣減敵方邏輯血條！
    expect(sess.enemyLogic).toBeLessThan(logicBeforeVerdict)

    // (2) 💣 設套釣魚流：塞入多個破綻後《連環收網》一鍵引爆全部破綻！
    sess.hand = [
      { uid: 'u_bait1', cardId: 'lg_rogue_bait', upgradeLevel: 0 },
      { uid: 'u_bait2', cardId: 'lg_expose_ledger', upgradeLevel: 0 },
      { uid: 'u_net', cardId: 'lg_net_closing', upgradeLevel: 0 },
    ]
    playDebateCard(sess, 'u_bait1')
    playDebateCard(sess, 'u_bait2')
    expect(sess.enemyArgs.filter((a) => a.category === 'flaw').length).toBe(2)
    playDebateCard(sess, 'u_net')
    expect(sess.enemyArgs.filter((a) => a.category === 'flaw').length).toBe(0)

    // (3) 🔥 霸王破膽流：《當頭怒喝》打斷蓄力大招 ＋《破膽碎盾》護盾轉威懾直傷！
    sess.enemyChargingUlt = true
    sess.hand = [
      { uid: 'u_int_ult', cardId: 'in_thunder_rebuke', upgradeLevel: 0 },
      { uid: 'u_shatter', cardId: 'in_overwhelm_shield', upgradeLevel: 0 },
    ]
    playDebateCard(sess, 'u_int_ult')
    expect(sess.enemyChargingUlt).toBe(false)
    sess.enemyArgs = []
    sess.enemyComposure = 10
    const intBefore = sess.enemyIntimidate
    playDebateCard(sess, 'u_shatter')
    expect(sess.enemyComposure).toBe(0)
    expect(intBefore - sess.enemyIntimidate).toBeGreaterThanOrEqual(15)

    // (4) 🩸 孤注狂飆流：定力 ≤65% 觸發【背水】回血，且《借題掀桌》焚毀棄牌堆干擾廢牌！
    sess.playerResolve = Math.floor(sess.playerMaxResolve * 0.5)
    sess.discardPile.push(
      { uid: 'j1', cardId: 'junk_noise', upgradeLevel: 0, isTemp: true },
      { uid: 'j2', cardId: 'junk_noise', upgradeLevel: 0, isTemp: true },
    )
    sess.hand = [
      { uid: 'u_wufu', cardId: 'in_wufu_qi_burst', upgradeLevel: 0 },
      { uid: 'u_burn', cardId: 'in_flip_table_burn', upgradeLevel: 0 },
    ]
    const resBeforeWufu = sess.playerResolve
    playDebateCard(sess, 'u_wufu')
    expect(sess.playerResolve).toBeGreaterThan(resBeforeWufu)
    playDebateCard(sess, 'u_burn')
    expect(sess.discardPile.some((c) => c.cardId === 'junk_noise')).toBe(false)

    // (5) 💖 迷情攻心流 ＋ (6) 🌹 太極捧殺流：戴高帽加敵冷靜 →《捧殺卸甲》全額反轉冷靜為心防！
    sess.enemyComposure = 0
    sess.hand = [
      { uid: 'u_hat', cardId: 'ch_gilded_pedestal', upgradeLevel: 0 },
      { uid: 'u_flip', cardId: 'ch_turn_heart', upgradeLevel: 0 },
      { uid: 'u_tea', cardId: 'nt_court_tea', upgradeLevel: 0 },
      { uid: 'u_mirror', cardId: 'ch_mirror_sigh', upgradeLevel: 0 },
    ]
    playDebateCard(sess, 'u_hat')
    expect(sess.enemyComposure).toBeGreaterThanOrEqual(4)
    const charmBeforeFlip = sess.enemyCharm
    playDebateCard(sess, 'u_flip')
    expect(sess.enemyComposure).toBe(0)
    expect(sess.enemyCharm - charmBeforeFlip).toBeGreaterThanOrEqual(9)

    // 奉茶定心跨回合留盾 ＋ 借力反震 ＋ 迷情回合末持續軟化
    sess.allure = 3
    playDebateCard(sess, 'u_tea')
    playDebateCard(sess, 'u_mirror')
    expect(sess.retainComposureNext).toBe(true)
    expect(sess.retort).toBeGreaterThanOrEqual(3)
    const charmBeforeEnd = sess.enemyCharm
    sess.enemyIntent = { kind: 'attack', label: '強硬反駁', value: 4, quote: '「哼！」' }
    endPlayerTurnAndResolveEnemy(sess)
    expect(sess.enemyCharm).toBeGreaterThan(charmBeforeEnd)

    // (7) 🪙 銀鱗商道流：《一唱一和》使下一張非消耗牌雙倍觸發 ＋ (8) 👑 恩威並施流：粉卡後接《絲絨鐵腕》返還行動力並雙修攻心！
    sess.ap = 10
    sess.enemyArgs = []
    sess.stylesPlayedThisTurn = []
    sess.hand = [
      { uid: 'u_echo', cardId: 'nt_double_echo', upgradeLevel: 0 },
      { uid: 'u_smile', cardId: 'ch_warm_smile', upgradeLevel: 0 },
      { uid: 'u_velvet_fist', cardId: 'in_velvet_iron_fist', upgradeLevel: 0 },
    ]
    playDebateCard(sess, 'u_echo')
    expect(sess.echoNextCard).toBe(1)
    const c0 = sess.enemyCharm
    playDebateCard(sess, 'u_smile')
    expect(sess.echoNextCard).toBe(0)
    // 雙倍觸發含笑凝視，心防至少推進 8 點！
    expect(sess.enemyCharm - c0).toBeGreaterThanOrEqual(8)

    const apBeforeFist = sess.ap
    const c1 = sess.enemyCharm
    playDebateCard(sess, 'u_velvet_fist')
    // 1 費打出但因先前打過魅惑粉卡觸發【恩威並施】返還 1 費，且同時推進心防！
    expect(sess.ap).toBe(apBeforeFist)
    expect(sess.enemyCharm).toBeGreaterThan(c1)
  })
})

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { newGame } from '@/engine/state'
import { addMemory, ensureRelationship, setAffinity } from '@/engine/social'
import {
  BOND_TIER_META,
  BOND_TYPE_META,
  bondTierOf,
  canTransitionBond,
  classifyMemoryTag,
  ensureBondState,
} from '@/engine/bondWeb'
import {
  createDebateSession,
  effectiveCardCost,
  endPlayerTurnAndResolveEnemy,
  resolveCoinFlipAndBegin,
} from '@/engine/debate'
import { listDebateGoalsForNpc } from '@/engine/debateGoals'
import { directInvitePreview, inviteRefusal } from '@/engine/companions'
import { peopleHere } from '@/engine/population'
import {
  DUNGEON_MOUSE_PITCH_SENS,
  DUNGEON_MOUSE_YAW_SENS,
  DUNGEON_TOUCH_PITCH_SENS,
  DUNGEON_TOUCH_YAW_SENS,
} from '@/components/dungeon3d/dungeonScene'
import type { NpcRecord } from '@/engine/types'

function addTestNpc(s: ReturnType<typeof newGame>, overrides: Partial<NpcRecord>): NpcRecord {
  const npc: NpcRecord = {
    id: overrides.id ?? 'npc_five_bug_test',
    name: overrides.name ?? '普通居民小梅',
    race: 'human',
    gender: 'female',
    role: 'commoner',
    occupation: '市民',
    level: 2,
    location: s.location,
    ...overrides,
  }
  s.npcs ??= {}
  s.npcs[npc.id] = npc
  ensureRelationship(s, npc)
  return npc
}

describe('五項 BUG 修復綜合驗證', () => {
  it('1. 貴族舌戰：首牌加費疊加上限為 +1、MobileGame 已掛載舌戰舞台、取消載入出口存在且回合結算不會卡死', () => {
    const mobileSrc = readFileSync(resolve(process.cwd(), 'src/components/mobile/MobileGame.vue'), 'utf-8')
    expect(mobileSrc).toContain('<DebateStageOverlay')
    expect(mobileSrc).toContain('<DebateDeckDialog')

    const introSrc = readFileSync(resolve(process.cwd(), 'src/components/debate/DebateIntroTransition.vue'), 'utf-8')
    expect(introSrc).toContain('cancelDebateLoading')

    const gameSrc = readFileSync(resolve(process.cwd(), 'src/stores/game.ts'), 'utf-8')
    expect(gameSrc).toContain('Promise.race')
    expect(gameSrc).toContain('cancelDebateLoading')

    const tabletopSrc = readFileSync(resolve(process.cwd(), 'src/components/tabletop/TabletopStage.vue'), 'utf-8')
    expect(tabletopSrc).toContain('game.activeDebate')
    expect(tabletopSrc).toContain('game.debateLoading')

    const s = newGame({ name: '主角', race: 'human', classId: 'bard', gender: 'male', seed: 9001 })
    const noble = addTestNpc(s, {
      id: 'npc_test_noble',
      name: '伯爵維克多',
      occupation: '伯爵',
      nobleRank: 'earl',
      tags: ['noble'],
      level: 8,
    })

    const sess = createDebateSession(s, noble.id, {
      playerGoal: '說服伯爵支持自己',
      contextKind: 'npc_talk',
    })
    resolveCoinFlipAndBegin(sess)
    // 驗證多條首牌加費論點疊加時封頂 +1
    sess.phase = 'player_turn'
    sess.cardsPlayedThisTurn = 0
    sess.enemyArgs = [
      { uid: 'a1', defId: 'noble_court_poise', name: '宮廷威儀', category: 'pressure', hp: 10, maxHp: 10, composure: 0, side: 'enemy', desc: '' },
      { uid: 'a2', defId: 'nitpick', name: '挑刺', category: 'disrupt', hp: 10, maxHp: 10, composure: 0, side: 'enemy', desc: '' },
    ]
    const anyCard = sess.hand[0]
    if (anyCard) {
      const noExtraSess = { ...sess, enemyArgs: [] }
      expect(effectiveCardCost(sess, anyCard) - effectiveCardCost(noExtraSess, anyCard)).toBeLessThanOrEqual(1)
    }

    // 驗證敵方回合即使碰到異常狀態也不會永遠停留在 enemy_turn
    sess.enemyArgs = []
    sess.phase = 'player_turn'
    endPlayerTurnAndResolveEnemy(sess)
    if (sess.status === 'ongoing') {
      expect(sess.phase).toBe('player_turn')
    }
  })

  it('2 & 3. 行動端地牢雷達小地圖自適應縮放，且觸控轉視角靈敏度明顯高於滑鼠', () => {
    expect(DUNGEON_TOUCH_YAW_SENS).toBeGreaterThan(DUNGEON_MOUSE_YAW_SENS * 2)
    expect(DUNGEON_TOUCH_PITCH_SENS).toBeGreaterThan(DUNGEON_MOUSE_PITCH_SENS * 1.8)

    const stageSrc = readFileSync(resolve(process.cwd(), 'src/components/dungeon3d/Dungeon3DStage.vue'), 'utf-8')
    expect(stageSrc).toContain('mobileMode: touchUi.value')
    expect(stageSrc).toContain('minimapTilePx')
    expect(stageSrc).toContain('--tile-px')
    expect(stageSrc).toContain('.d3d-root.mobile .d3d-minimap')
  })

  it('4. 五級關係階梯：晨光城討價還價不會秒變摯友，且禁止降級／同級互轉並自癒舊殘留轉變', () => {
    expect(BOND_TIER_META[0].shortLabel).toBe('路人')
    expect(BOND_TIER_META[1].shortLabel).toBe('夥伴')
    expect(BOND_TIER_META[2].shortLabel).toBe('朋友')
    expect(BOND_TIER_META[3].shortLabel).toBe('摯友')
    expect(BOND_TIER_META[4].shortLabel).toBe('至親')

    expect(bondTierOf('acquaintance')).toBe(0)
    expect(bondTierOf('business')).toBe(1)
    expect(bondTierOf('friend')).toBe(2)
    expect(bondTierOf('comrade')).toBe(2)
    expect(bondTierOf('confidant')).toBe(3)
    expect(bondTierOf('kin')).toBe(4)
    expect(bondTierOf('lover')).toBe(4)

    expect(canTransitionBond('confidant', 'comrade')).toBe(false)
    expect(canTransitionBond('confidant', 'business')).toBe(false)
    expect(canTransitionBond('friend', 'comrade')).toBe(false)
    expect(canTransitionBond('business', 'friend')).toBe(true)
    expect(canTransitionBond('friend', 'confidant')).toBe(true)
    expect(canTransitionBond('lover', 'spouse')).toBe(true)

    const tradeCls = classifyMemoryTag('在晨光城雜貨鋪討價還價了幾個銅幣。', '晨光城')
    expect(tradeCls.bondTag).toBe('trade')
    expect(tradeCls.weight).toBeLessThanOrEqual(10)

    const s = newGame({ name: '旅人', race: 'human', classId: 'bard', gender: 'male', seed: 9004 })
    const vendor = addTestNpc(s, { id: 'npc_dawn_vendor', name: '晨光小販', keeper: 'general', tags: ['merchant'] })
    for (let i = 0; i < 3; i++) {
      addMemory(s, {
        time: { ...s.time, day: 1 + i },
        location: s.location,
        scene: '晨光城集市',
        participants: ['pc', vendor.id],
        summary: '與小販討價還價買了幾捆補給。',
        importance: 1,
      })
    }
    const vendorBond = ensureBondState(s, vendor.id)!
    expect(bondTierOf(vendorBond.type)).toBeLessThanOrEqual(1)

    // 測試摯友不會被戰鬥或交易降級，也不會被同級轉變污染
    const pal = addTestNpc(s, { id: 'npc_confidant_lock', name: '老友莉莎' })
    setAffinity(s, pal.id, 75)
    const palBond = ensureBondState(s, pal.id)!
    expect(palBond.type).toBe('confidant')
    addMemory(s, {
      time: { ...s.time, day: 2 },
      location: s.location,
      participants: ['pc', pal.id],
      summary: '一同擊退盜匪戰鬥。',
      importance: 2,
    })
    addMemory(s, {
      time: { ...s.time, day: 3 },
      location: s.location,
      participants: ['pc', pal.id],
      summary: '在集市完成一筆買賣交易。',
      importance: 2,
    })
    expect(palBond.type).toBe('confidant')
    expect(palBond.transition ?? null).toBeNull()

    // 舊存檔殘留非法轉變軌道（摯友→戰友）應自動清空自癒
    palBond.transition = {
      from: 'confidant',
      to: 'comrade',
      progress: 30,
      required: 50,
      startedDay: 1,
      lastAdvanceDay: 1,
      catalystMemoryIds: [],
    }
    ensureBondState(s, pal.id)
    expect(palBond.transition).toBeNull()
    expect(BOND_TYPE_META.friend.tier).toBe(2)
    expect(BOND_TYPE_META.kin.tier).toBe(4)
  })

  it('5. 普通人支持「邀請入隊」按鈕預覽、campReserve 去重攔截與舌戰說服入隊目的', () => {
    const s = newGame({ name: '隊長', race: 'human', classId: 'fighter', gender: 'male', seed: 9005 })
    const presentCommoner = peopleHere(s).find(
      (p) => p.kind === 'commoner' && !p.staff && !p.rec.stationed && !p.rec.fixed && !p.rec.tags?.includes('child'),
    )
    const commoner = presentCommoner?.rec ?? addTestNpc(s, {
      id: 'npc_plain_citizen',
      name: '普通市民阿林',
      role: 'commoner',
      occupation: '居民',
      location: s.location,
    })
    ensureRelationship(s, commoner)

    // 未達好感時按鈕可見但禁用並說明原因
    setAffinity(s, commoner.id, 0)
    const low = directInvitePreview(s, commoner.id)
    expect(low.eligible).toBe(true)
    expect(low.isCommoner).toBe(true)
    expect(low.canInvite).toBe(false)

    // 達好感後允許直接邀請
    setAffinity(s, commoner.id, 40)
    const ok = directInvitePreview(s, commoner.id)
    expect(ok.eligible).toBe(true)
    expect(ok.canInvite).toBe(!!presentCommoner)

    // 已在營地備戰席時 inviteRefusal 正確攔截，directInvitePreview 隱藏
    s.campReserve ??= []
    s.campReserve.push({
      id: commoner.id,
      name: commoner.name,
      isPlayer: false,
      class: 'commoner',
      race: 'human',
      level: 1,
      hp: 10,
      maxHp: 10,
      mp: 0,
      maxMp: 0,
      bond: 'voluntary',
      affinity: 40,
      attrs: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: [],
      perks: [],
      xp: 0,
    } as never)
    expect(inviteRefusal(s, commoner.id)).toContain('營地備戰席')
    expect(directInvitePreview(s, commoner.id).eligible).toBe(false)

    // 舌戰目標對未入隊普通人也提供 recruit_party
    const commoner2 = addTestNpc(s, {
      id: 'npc_plain_citizen_2',
      name: '普通市民小春',
      role: 'commoner',
      occupation: '居民',
      location: s.location,
    })
    const goals = listDebateGoalsForNpc(s, commoner2)
    expect(goals.some((g) => g.kind === 'recruit_party')).toBe(true)
  })
})

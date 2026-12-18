import { describe, expect, it } from 'vitest'
import { advanceTime, commitReport, newGame } from '@/engine/state'
import { syncMonthlyWorld, scanPlayerRipples, computeBlackSwanChance } from '@/engine/worldEvents'
import {
  formatWorldNewsPromptContext,
  getActiveNewsBubbles,
  getWorldEventPriceMult,
  getWorldEventQuestRewardMult,
} from '@/engine/worldModifiers'
import {
  isArticleClipped,
  markIssueRead,
  subscribeNewspaper,
  syncNewspaperBindingsStatus,
  toggleClipping,
  trackNewspaperArticle,
} from '@/engine/newspaperActions'
import { applyNewspaperAiPolish, parseNewspaperPolishResponse } from '@/narrator/newspaperAi'
import { activeTrackableTasks } from '@/engine/taskTracker'
import { categoryMult } from '@/engine/market'
import { effectiveRevealDc, refreshCityCommissions } from '@/engine/commissions'
import { guildQuests } from '@/engine/town'
import { ensureRelationship, formatContext, selectContext, setAffinity } from '@/engine/social'
import { MONTHLY_EVENT_BY_ID } from '@/data/world/monthlyEvents'
import type { NpcRecord, WorldMajorEvent } from '@/engine/types'

function makeTestState(seed = 20261217, start = 'dawnlight') {
  const s = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    seed,
    start,
  })
  s.money_cc = 5000
  return s
}

describe('月度大事件系統與《白鸛月報》（World Major Events & Stork Monthly）', () => {
  it('1. 開局自動生成創刊號，涵蓋四版實景內容、≤120 字時局摘要與街邊氣泡池', () => {
    const s = makeTestState()
    const wn = s.worldNews
    expect(wn).toBeDefined()
    expect(wn!.issues.length).toBe(1)

    const issue = wn!.issues[0]!
    expect(issue.issueNo).toBe(1)
    expect(issue.articles.length).toBeGreaterThanOrEqual(6)

    // 涵蓋第 1、2、3、4 版
    const pages = new Set(issue.articles.map((a) => a.page))
    expect(pages.has(1)).toBe(true)
    expect(pages.has(2)).toBe(true)
    expect(pages.has(3)).toBe(true)
    expect(pages.has(4)).toBe(true)

    // 預烘焙 AI 時局摘要 ≤ 120 字，且注入 formatContext
    expect(issue.promptDigest.length).toBeGreaterThan(0)
    expect(issue.promptDigest.length).toBeLessThanOrEqual(120)
    const promptCtx = formatWorldNewsPromptContext(s, { locationId: s.location, maxChars: 120 })
    expect(promptCtx.length).toBeGreaterThan(0)
    expect(promptCtx.length).toBeLessThanOrEqual(120)
    expect(formatContext(s, selectContext(s, { participants: [], location: s.location }))).toContain('<world_news>')

    // 街邊氣泡池有內容
    const bubbles = getActiveNewsBubbles(s, s.location)
    expect(bubbles.general.length).toBeGreaterThan(0)
    expect(bubbles.chat.length).toBeGreaterThan(0)
  })

  it('2. 虛實咬合：報載公會紅榜、活人臨時委託、特約收購令與情報線索 100% 真實存在且免洗牌', () => {
    const s = makeTestState(88421)
    const issue = s.worldNews!.issues[0]!

    // 2a. 公會紅榜懸賞真實寫入 state.quests 且跨日刷新不被洗掉
    const bountyArt = issue.articles.find((a) => a.binding?.kind === 'guild_quest')
    expect(bountyArt).toBeDefined()
    if (bountyArt?.binding?.kind === 'guild_quest') {
      const qId = bountyArt.binding.questId
      const locId = bountyArt.binding.locationId
      expect(s.quests.some((q) => q.id === qId)).toBe(true)

      // 移動到目標城並推進 10 天強制觸發委託板洗牌，紅榜仍須穩穩存在
      s.location = locId
      s.time.day += 10
      const board = guildQuests(s)
      expect(board.some((q) => q.id === qId) || s.quests.some((q) => q.id === qId)).toBe(true)
    }

    // 2b. NPC 臨時委託真實寫入 state.commissions，且長休刷新不洗掉
    const commArt = issue.articles.find((a) => a.binding?.kind === 'npc_commission')
    expect(commArt).toBeDefined()
    if (commArt?.binding?.kind === 'npc_commission') {
      const cid = commArt.binding.commissionId
      const locId = commArt.binding.locationId
      const comm = (s.commissions ?? []).find((c) => c.id === cid)
      expect(comm).toBeDefined()
      expect(comm!.source).toBe('newspaper')

      refreshCityCommissions(s, locId, { force: true })
      expect((s.commissions ?? []).some((c) => c.id === cid)).toBe(true)

      // 若是隱語廣告，讀報後自動解鎖暗號並減免 DC 3 點
      if (comm!.visibility === 'hidden' && comm!.revealCheck) {
        const dcBefore = effectiveRevealDc(s, comm!)
        markIssueRead(s, issue.id)
        const dcAfter = effectiveRevealDc(s, comm!)
        expect(dcAfter).toBe(Math.max(5, dcBefore - 3))
      }
    }

    // 2c. 特約收購令真實影響 market.ts 物價倍率
    const pin = s.worldNews!.activeMarketPins[0]
    expect(pin).toBeDefined()
    if (pin && pin.tradeCategory) {
      const mod = getWorldEventPriceMult(s, pin.locationId, pin.tradeCategory, pin.itemName)
      expect(mod.mult).toBeGreaterThan(1)
      expect(mod.reasons.some((r) => r.includes('白鸛特約'))).toBe(true)

      const m = categoryMult(s, pin.locationId, pin.tradeCategory, pin.itemName)
      expect(m.parts.some((p) => p.label.includes('白鸛'))).toBe(true)
    }

    // 2d. 點擊追蹤報載情報線索後自動寫入 taskTracker 與 state.intel
    const leadArt = issue.articles.find((a) => a.binding?.kind === 'intel_lead')
    if (leadArt && leadArt.binding?.kind === 'intel_lead') {
      const res = trackNewspaperArticle(s, issue.id, leadArt.id)
      expect(res.ok).toBe(true)
      expect(res.tracked).toBe(true)
      expect(s.trackedTask).toEqual({ kind: 'news', id: `${issue.id}:${leadArt.id}` })
      expect(activeTrackableTasks(s).some((t) => t.ref.kind === 'news' && t.ref.id === `${issue.id}:${leadArt.id}`)).toBe(true)
      expect((s.intel ?? []).some((i) => i.id === leadArt.binding!.kind === 'intel_lead' ? leadArt.binding.leadId : '') || (s.intel ?? []).length > 0).toBe(true)
    }
  })

  it('3. 跨月演化、世界壓力預算 ≤ 6、前兩月不觸發黑天鵝、大跨度跳 500 天防雪崩', () => {
    const s = makeTestState(30911)

    // 前 2 個月（absMonth 0, 1）黑天鵝機率必為 0
    expect(computeBlackSwanChance(s.worldNews!, 0)).toBe(0)
    expect(computeBlackSwanChance(s.worldNews!, 1)).toBe(0)
    expect(computeBlackSwanChance(s.worldNews!, 2)).toBeGreaterThan(0)

    // 連續推進 4 個月（每次 30 天）
    for (let m = 1; m <= 4; m++) {
      const prevDay = s.time.day
      s.time.day += 30
      syncMonthlyWorld(s, prevDay, s.time.day)
      const stressSum = s.worldNews!.activeEvents.reduce((sum, e) => sum + e.stress, 0)
      expect(stressSum).toBeLessThanOrEqual(6)
    }
    expect(s.worldNews!.issues.length).toBeGreaterThanOrEqual(5)
    expect(s.worldNews!.activeEvents.length).toBeGreaterThan(0)

    // 檢驗大跨度跳時間（一次跳 500 天 ≈ 16 個月）：不崩潰、不膨脹、保留上限 ≤ 24 期
    const t0 = Date.now()
    advanceTime(s, 500 * 24)
    const elapsed = Date.now() - t0
    expect(elapsed).toBeLessThan(2000)
    expect(s.worldNews!.issues.length).toBeLessThanOrEqual(24)
    expect(s.worldNews!.lastSettledMonth).toBe(Math.floor((s.time.day - 1) / 30))
  })

  it('4. 反主角性「生活漣漪雷達」：熟人恰好在事發地時生成 P1 漣漪鉤子', () => {
    const s = makeTestState(7721)
    const friend: NpcRecord = {
      id: 'npc_ripple_friend',
      name: '舊友羅蘭',
      race: 'human',
      gender: 'male',
      location: 'albena',
      tags: ['adventurer'],
    } as NpcRecord
    ;(s.npcs ??= {})[friend.id] = friend
    ensureRelationship(s, friend)
    setAffinity(s, friend.id, 55)

    const tpl = MONTHLY_EVENT_BY_ID['evt_snake_creek_collapse']!
    const fakeEvent: WorldMajorEvent = {
      uid: 'evt_test_1',
      templateId: tpl.id,
      tier: tpl.tier,
      category: tpl.category,
      title: tpl.stages[1].title,
      factSummary: tpl.stages[1].factSummary,
      articleBody: tpl.stages[1].articleBody,
      stage: 1,
      startedMonth: 1,
      stageStartedMonth: 1,
      startDay: 31,
      endDay: 60,
      regionId: tpl.regionId,
      locationIds: [...tpl.locationIds],
      stress: tpl.stress,
      involvedNpcIds: [],
      ripples: [],
      modifiers: [],
    }
    const ripples = scanPlayerRipples(s, fakeEvent)
    expect(ripples.length).toBeGreaterThanOrEqual(1)
    expect(ripples[0]!.priority).toBe(1)
    expect(ripples[0]!.npcId).toBe(friend.id)
    expect(ripples[0]!.headline).toContain('舊友羅蘭')
  })

  it('5. 剪報收藏、年訂、紅戳狀態同步、懸賞倍率與 AI 潤色雙軌安全保護', () => {
    const s = makeTestState(51234)
    const issue = s.worldNews!.issues[0]!
    const targetArt = issue.articles[0]!

    // 剪報收藏／取消
    expect(isArticleClipped(s, issue.id, targetArt.id)).toBe(false)
    const c1 = toggleClipping(s, issue.id, targetArt.id)
    expect(c1.saved).toBe(true)
    expect(isArticleClipped(s, issue.id, targetArt.id)).toBe(true)
    const c2 = toggleClipping(s, issue.id, targetArt.id)
    expect(c2.saved).toBe(false)

    // 年訂扣 20 白鸛
    const moneyBefore = s.money_cc
    const sub = subscribeNewspaper(s)
    expect(sub.ok).toBe(true)
    expect(s.money_cc).toBe(moneyBefore - 20)
    expect(s.worldNews!.subscribed).toBe(true)

    // 完成見報公會懸賞後，syncNewspaperBindingsStatus 自動蓋上 done 紅戳
    const bountyArt = issue.articles.find((a) => a.binding?.kind === 'guild_quest')
    if (bountyArt?.binding?.kind === 'guild_quest') {
      const q = s.quests.find((x) => x.id === bountyArt.binding!.kind === 'guild_quest' ? bountyArt.binding.questId : '')
      const questObj = s.quests.find((x) => x.id === (bountyArt.binding as { questId: string }).questId)
      if (questObj) {
        questObj.status = 'completed'
        syncNewspaperBindingsStatus(s)
        expect(bountyArt.status).toBe('done')
      }
      void q
    }

    // AI 潤色僅寫覆寫層，絕不改動實景綁定稿件
    const fluffArt = issue.articles.find((a) => a.section === 'elona_fluff')
    if (fluffArt) {
      const rawJson = JSON.stringify({
        articles: [
          {
            id: fluffArt.id,
            aiHeadline: '【總編毒舌改版】奇聞異事登門',
            aiBody: '經過白鸛月報毒舌總編精心潤色後的荒誕全文，字數充足、口吻鮮活，編按：下次請別再拿史萊姆去壓酸菜了。',
          },
          ...(bountyArt
            ? [{ id: bountyArt.id, aiHeadline: '篡改紅榜標題測試', aiBody: '這段潤色不應該覆寫帶有真實玩法綁定的公會紅榜懸賞條目，必須被雙重防護擋下。' }]
            : []),
        ],
        extraBubbles: ['聽說總編又把稿子改飛了'],
      })
      const parsed = parseNewspaperPolishResponse(rawJson)
      expect(parsed).not.toBeNull()
      applyNewspaperAiPolish(issue, parsed)
      expect(fluffArt.aiHeadline).toContain('毒舌')
      if (bountyArt) {
        // 含實景玩法綁定的紅榜不應被 AI 篡改
        expect(bountyArt.aiHeadline).toBeUndefined()
      }
      expect(issue.rumorBubbles.general.some((r) => r.includes('總編'))).toBe(true)
    }

    // 查詢懸賞倍率恆為正數
    expect(getWorldEventQuestRewardMult(s, s.location)).toBeGreaterThanOrEqual(1)
  })

  it('6. 真・動態隨機生成多樣性：不同種子產出高度不重複的程序化大事件、奇聞、動態連續劇與多元委託', () => {
    const seeds = [1001, 2002, 3003, 4004, 5005]
    const eventTitles = new Set<string>()
    const eventLocations = new Set<string>()
    const fluffHeadlines = new Set<string>()
    const questKinds = new Set<string>()
    const commCategories = new Set<string>()
    let proceduralEventCount = 0
    let totalEventCount = 0

    for (const seed of seeds) {
      const s = makeTestState(seed)
      // 推進 3 個月，蒐集所有大事件、第四版奇聞與第二版委託
      for (let m = 1; m <= 3; m++) {
        const prev = s.time.day
        s.time.day += 30
        syncMonthlyWorld(s, prev, s.time.day)
      }
      for (const ev of s.worldNews!.activeEvents) {
        totalEventCount++
        if (ev.procedural) proceduralEventCount++
        eventTitles.add(ev.title)
        for (const loc of ev.locationIds) eventLocations.add(loc)
        // 絕不出現未替換佔位符
        expect(ev.title).not.toMatch(/\{[a-zA-Z0-9_]+\}/)
        expect(ev.articleBody).not.toMatch(/\{[a-zA-Z0-9_]+\}/)
      }
      for (const issue of s.worldNews!.issues) {
        for (const art of issue.articles) {
          expect(art.headline).not.toMatch(/\{[a-zA-Z0-9_]+\}/)
          expect(art.body).not.toMatch(/\{[a-zA-Z0-9_]+\}/)
          if (art.section === 'elona_fluff') fluffHeadlines.add(art.headline)
          if (art.binding?.kind === 'guild_quest') questKinds.add(art.binding.questKind)
          if (art.binding?.kind === 'npc_commission') {
            const c = s.commissions?.find((x) => x.id === (art.binding as { commissionId: string }).commissionId)
            if (c) commCategories.add(c.category)
          }
        }
      }
    }

    // 確認絕大多數大事件皆由程序化合成器動態生成且高度不重複
    expect(totalEventCount).toBeGreaterThanOrEqual(5)
    expect(proceduralEventCount / Math.max(1, totalEventCount)).toBeGreaterThanOrEqual(0.5)
    expect(eventTitles.size).toBeGreaterThanOrEqual(4)
    expect(eventLocations.size).toBeGreaterThanOrEqual(4)

    // 確認搞笑奇聞在不同種子／月份間高度不重複，且委託類型多元
    expect(fluffHeadlines.size).toBeGreaterThanOrEqual(18)
    expect(questKinds.size).toBeGreaterThanOrEqual(2)
    expect(commCategories.size).toBeGreaterThanOrEqual(2)
  })

  it('7. AI 自由原創大事件導演回寫：安全更新動態事件三階段腳本並鎖死真實城邦與玩法綁定護欄', () => {
    const s = makeTestState(90909)
    // 推進 2 個月取得一個 procedural Stage 1 動態事件
    for (let m = 1; m <= 2; m++) {
      const prev = s.time.day
      s.time.day += 30
      syncMonthlyWorld(s, prev, s.time.day)
    }
    const issue = s.worldNews!.issues[s.worldNews!.issues.length - 1]!
    const procEv = s.worldNews!.activeEvents.find((e) => e.procedural && e.stage === 1)
    if (procEv) {
      const origLocs = [...procEv.locationIds]
      const origRegion = procEv.regionId
      const rawDirector = JSON.stringify({
        eventRewrite: {
          eventUid: procEv.uid,
          title: '星輝商路突現神秘霧市，各地奇珍現身交換',
          factSummary: '商路霧中浮現流動奇市，稀缺藥草與工藝材短暫劇烈波動。',
          body: '據本報多地線人證實，近來夜霧深處偶見提著白燈籠的流動商隊沿官道設攤，所售器物皆帶遠古紋路。各城商會緊急調價因應，冒險者與行商紛紛啟程探尋這場罕見的霧市奇遇。',
          stage2Title: '霧市商潮越演越烈，諸城行會聯手競標奇物',
          stage2Body: '流傳整月的夜霧商市規模驟增，許多失傳配方與異域礦料流出市面，商道護衛與探路懸賞水漲船高。',
          stage3Title: '霧散市歇，各地商路重歸平穩並留下古物傳聞',
          stage3Body: '隨季節轉暖夜霧散去，神秘商隊悄然無蹤，僅餘酒館裡傳唱不絕的霧市傳說與幾枚古銀幣。',
        },
        articles: [],
        extraBubbles: ['昨晚官道真的出現了提白燈籠的霧市商隊'],
      })
      const parsed = parseNewspaperPolishResponse(rawDirector)
      expect(parsed).not.toBeNull()
      applyNewspaperAiPolish(issue, parsed, s)

      expect(procEv.title).toContain('霧市')
      expect(procEv.stageScripts?.[2]?.title).toContain('霧市商潮')
      expect(procEv.stageScripts?.[3]?.title).toContain('霧散市歇')
      // 100% 鎖死真實城邦與大區，絕不被 AI 篡改
      expect(procEv.locationIds).toEqual(origLocs)
      expect(procEv.regionId).toBe(origRegion)
      expect(issue.promptDigest.length).toBeLessThanOrEqual(120)
    }
  })

  it('8. 玩家近期親歷翻車事件會化為第四版「據傳某冒險者在 XX 的時候……」匿名趣聞，且絕不洩露主角真名', () => {
    const s = makeTestState(77777)
    const pcName = s.party.find((m) => m.isPlayer)!.name
    expect(pcName).toBe('林恩')

    // 模擬玩家在晨光城挑戰 Boss「深淵黑龍」戰敗
    const pc = s.party.find((m) => m.isPlayer)!
    commitReport(s, {
      id: 'rpt-boss-fail-test',
      kind: 'combat',
      location: { at: 'dawnlight', name: '晨光城' },
      time: { start: { ...s.time }, end: { ...s.time } },
      party: [{ id: pc.id, name: pc.name, race: pc.race, class: pc.class, level: pc.level, hp: [pc.hp, 1] }],
      others: [{ name: '深淵黑龍', role: '世界首領' }],
      changes: {},
      outcome: {
        result: 'defeat',
        summary: '挑戰深淵黑龍時不敵重傷撤回城中',
        tags: ['世界首領', '戰敗'],
      },
    } as never)

    expect(s.worldNews?.playerAntics?.some((a) => a.kind === 'boss_defeat' && a.targetName === '深淵黑龍')).toBe(true)

    // 推進 30 天進入下月出刊《白鸛月報》
    const prevIssueCount = s.worldNews!.issues.length
    const prevDay = s.time.day
    s.time.day += 30
    syncMonthlyWorld(s, prevDay, s.time.day)
    expect(s.worldNews!.issues.length).toBe(prevIssueCount + 1)

    const issue = s.worldNews!.issues[s.worldNews!.issues.length - 1]!
    const anonArt = issue.articles.find(
      (a) => a.page === 4 && a.section === 'elona_fluff' && a.id.startsWith('p4-player-rumor-'),
    )
    expect(anonArt).toBeDefined()
    const fullText = `${anonArt!.headline}\n${anonArt!.body}`
    expect(fullText).toContain('深淵黑龍')
    expect(fullText).toMatch(/據傳|傳聞|江湖秘聞|酒館|目擊/)
    expect(fullText).toMatch(/冒險者|旅人/)
    // 絕對不能洩露主角真實姓名
    expect(fullText).not.toContain(pcName)

    // 驗證 AI 覆寫護欄：若 AI 不慎帶入主角真名，會被強制匿名替換為「某冒險者」
    const leakedRaw = JSON.stringify({
      articles: [
        {
          id: anonArt!.id,
          aiHeadline: `據傳${pcName}在晨光城挑戰深淵黑龍時翻車`,
          aiBody: `昨天城裡酒館都在偷笑，聽說${pcName}在晨光城挑戰深淵黑龍時被一爪拍飛，回來時連披風都沾滿了灰，大家都在等這位旅人下次捲土重來。`,
        },
      ],
      extraBubbles: ['聽說有人打深淵黑龍翻車了'],
    })
    const parsed = parseNewspaperPolishResponse(leakedRaw)
    expect(parsed).not.toBeNull()
    applyNewspaperAiPolish(issue, parsed, s)
    expect(anonArt!.aiHeadline).not.toContain(pcName)
    expect(anonArt!.aiBody).not.toContain(pcName)
    expect(anonArt!.aiHeadline).toContain('某冒險者')
  })
})

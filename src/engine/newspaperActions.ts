// 《白鸛月報》玩家互動與動態紅戳同步引擎：
// - 實時同步每條實景新聞的真實遊戲狀態（已辦妥紅戳、進行中、逾期、事主變故自動排入下期勘誤）
// - 讀報標記＋隱語分類廣告暗號解鎖（寫入 worldNews.knownCodePhrases）
// - 一鍵剪報收藏／取消收藏
// - 一鍵追蹤線索（同步寫入 state.trackedTask 並將秘境線索正式寫入 state.intel 點亮地圖）
// - 白鸛信鷹年度訂閱（20 白鸛／年）
// 嚴格零循環依賴鐵律：本模組禁止 import state.ts 或 worldEvents.ts！

import { yearLengthOf } from './calendar'
import { findLocation } from './data'
import { formatMoney } from './money'
import { ensureWorldNewsState } from './newspaper'
import { npcRecord } from './npcs'
import type { GameState, Intel, Lead } from './types'
import type {
  NewspaperArticle,
  NewspaperIssue,
  PlayerAnticKind,
  SavedClipping,
  WorldNewsState,
} from './worldNewsTypes'

type StateWithNewsTrack = Omit<GameState, 'trackedTask'> & {
  worldNews?: WorldNewsState
  trackedTask?: { kind: 'quest' | 'story' | 'news'; id: string }
}

/** 白鸛信鷹年度自動訂閱費用（白鸛幣） */
export const NEWSPAPER_SUBSCRIPTION_COST_CC = 20

function findIssueAndArticle(
  wn: WorldNewsState,
  issueId: string,
  articleId?: string,
): { issue?: NewspaperIssue; article?: NewspaperArticle } {
  const issue = wn.issues.find((i) => i.id === issueId)
  if (!issue) return {}
  if (!articleId) return { issue }
  const article = issue.articles.find((a) => a.id === articleId)
  return { issue, article }
}

function enqueueErrataOnce(wn: WorldNewsState, issueNo: number, text: string): void {
  if (wn.errataQueue.some((e) => e.issueNo === issueNo && e.text === text)) return
  wn.errataQueue.push({ issueNo, text })
  if (wn.errataQueue.length > 16) {
    wn.errataQueue = wn.errataQueue.slice(wn.errataQueue.length - 16)
  }
}

/**
 * 實時檢查當期與往期《白鸛月報》每一條 binding 的真實狀態，更新紅戳與狀態註記：
 * - 已完成標 'done'（紅戳 ✓ 已辦妥）
 * - 已接取／進行中標 'active'
 * - 超期標 'expired'
 * - 若 NPC 委託事主死亡、入隊或失聯，標 'invalidated' 並自動排入 errataQueue 下期登《本報勘誤與致歉》
 */
export function syncNewspaperBindingsStatus(state: GameState): void {
  const wn = ensureWorldNewsState(state)
  const host = state as unknown as StateWithNewsTrack
  const day = state.time.day
  const partyIds = new Set(state.party.map((m) => m.id))
  const captiveIds = new Set(state.captives?.npcs ?? [])

  // 同步清理過期特約收購令與過期訂閱
  wn.activeMarketPins = wn.activeMarketPins.filter((p) => p.endDay >= day)
  if (wn.subscribed && wn.subscribedUntilDay !== undefined && day > wn.subscribedUntilDay) {
    wn.subscribed = false
  }

  for (const issue of wn.issues) {
    for (const article of issue.articles) {
      const binding = article.binding
      if (!binding) continue

      if (binding.kind === 'guild_quest') {
        const q = state.quests.find((x) => x.id === binding.questId)
        if (q) {
          if (q.status === 'completed') {
            article.status = 'done'
            article.statusNote = '✓ 已辦妥・公會紅榜結案'
          } else if (q.status === 'ready') {
            article.status = 'active'
            article.statusNote = '目標已達成・可回公會交付'
          } else if (q.status === 'accepted') {
            article.status = 'active'
            article.statusNote = `已承接（進度 ${q.progress}/${q.goal}）`
          } else if (day > binding.pinnedUntilDay) {
            article.status = 'expired'
            article.statusNote = '懸賞期滿撤榜'
          } else {
            article.status = 'open'
            article.statusNote = undefined
          }
        } else if (article.status !== 'done') {
          article.status = 'expired'
          article.statusNote = day > binding.pinnedUntilDay ? '紅榜期限已過' : '公會已撤榜'
        }
      } else if (binding.kind === 'npc_commission') {
        const comm = state.commissions?.find((c) => c.id === binding.commissionId)
        const giver = npcRecord(state, binding.giverId)
        const giverDead = !!giver?.dead
        const giverInParty = partyIds.has(binding.giverId)
        const giverCaptive = captiveIds.has(binding.giverId)
        const locName = findLocation(binding.locationId)?.name ?? article.locationName ?? '當地'

        if (comm?.status === 'completed') {
          article.status = 'done'
          article.statusNote = `✓ 已辦妥・${binding.giverName}已酬謝結案`
        } else if (comm?.status === 'betrayed') {
          article.status = 'done'
          article.statusNote = '✓ 已結案・另闢蹊徑'
        } else if (giverDead || giverInParty || giverCaptive) {
          if (article.status !== 'done' && article.status !== 'invalidated') {
            article.status = 'invalidated'
            if (giverDead) {
              article.statusNote = `事主${binding.giverName}已身故`
              enqueueErrataOnce(
                wn,
                issue.issueNo,
                `原刊於第二版之${locName}急聘事主「${binding.giverName}」不幸意外身故，該啟事即日起作廢，謹此致哀並向白跑一趟的讀者致歉。`,
              )
            } else if (giverInParty) {
              article.statusNote = `事主${binding.giverName}已隨隊同行`
              enqueueErrataOnce(
                wn,
                issue.issueNo,
                `原刊於第二版之${locName}徵人啟事事主「${binding.giverName}」據悉已直接跟隨某位冒險者入隊遠行，該城急聘自動作廢，謹此更正。`,
              )
            } else {
              article.statusNote = `事主${binding.giverName}目前失聯`
              enqueueErrataOnce(
                wn,
                issue.issueNo,
                `原刊於第二版之${locName}請託事主「${binding.giverName}」近日去向不明，該啟事暫予撤銷，謹此勘誤。`,
              )
            }
          }
          if (comm && (comm.status === 'offered' || comm.status === 'revealed')) {
            comm.status = 'failed'
            comm.resolution = article.statusNote
          }
        } else if (comm && (comm.status === 'accepted' || comm.status === 'ready' || comm.status === 'revealed')) {
          article.status = 'active'
          article.statusNote = comm.status === 'ready'
            ? '條件已齊・可找事主覆命'
            : comm.status === 'revealed'
              ? '已探明真意・待決定承接'
              : '委託進行中'
        } else if (comm?.status === 'failed' || day > binding.pinnedUntilDay) {
          article.status = 'expired'
          article.statusNote = '委託期限已過'
        } else if (comm) {
          article.status = 'open'
          article.statusNote = undefined
        } else if (article.status !== 'done' && article.status !== 'invalidated') {
          article.status = 'expired'
          article.statusNote = '委託已撤銷'
        }
      } else if (binding.kind === 'intel_lead') {
        const intelEntry = state.intel?.find((it) => it.id === binding.leadId)
        const poolLead = state.leadPools?.[binding.regionId]?.leads.find((l) => l.id === binding.leadId)
        const until = intelEntry?.until ?? poolLead?.until ?? binding.leadSpec?.until

        if (intelEntry?.status === 'done' || poolLead?.status === 'done') {
          article.status = 'done'
          article.statusNote = '✓ 已探索・秘境線索結案'
        } else if (
          intelEntry?.status === 'expired'
          || poolLead?.status === 'expired'
          || (until !== undefined && day > until)
        ) {
          article.status = 'expired'
          article.statusNote = '傳聞線索已失效'
        } else if (intelEntry?.status === 'active') {
          article.status = 'active'
          article.statusNote = '已標記進冒險筆記與地圖'
        } else {
          article.status = 'open'
          article.statusNote = undefined
        }
      } else if (binding.kind === 'market_opportunity') {
        if (day > binding.endDay) {
          article.status = 'expired'
          article.statusNote = '收購／行情已屆期'
        } else {
          article.status = 'open'
          const left = Math.max(1, binding.endDay - day + 1)
          article.statusNote = `尚餘 ${left} 天有效`
        }
      } else if (binding.kind === 'major_event') {
        const activeEv = wn.activeEvents.find((e) => e.uid === binding.eventUid)
        const chronEv = wn.chronicle.find((c) => c.uid === binding.eventUid)
        if (chronEv || activeEv?.resolved) {
          const byPlayer = (chronEv?.resolvedBy ?? activeEv?.resolvedBy) === 'player'
          article.status = 'done'
          article.statusNote = byPlayer ? '✓ 已平息・因你力挽狂瀾' : '✓ 事態已平息'
        } else if (activeEv) {
          article.status = 'active'
          article.statusNote = `事態演進中（第 ${activeEv.stage} 階段）`
        } else {
          article.status = 'expired'
          article.statusNote = '事件已告段落'
        }
      }

      // 若已追蹤條目結案／失效／過期，自動釋放追蹤鎖定
      if (
        article.tracked
        && (article.status === 'done' || article.status === 'expired' || article.status === 'invalidated')
      ) {
        article.tracked = false
        if (host.trackedTask?.kind === 'news' && host.trackedTask.id === `${issue.id}:${article.id}`) {
          delete host.trackedTask
        }
      }
    }
  }
}

/**
 * 標記指定期號已讀，並自動解鎖該期所有隱語分類廣告暗號至 worldNews.knownCodePhrases
 * （讀過本期報紙即自動掌握暗號，找事主套話可直接減 DC！）
 */
export function markIssueRead(
  state: GameState,
  issueId: string,
): { ok: boolean; unlockedCodes: { commissionId: string; giverName: string; codePhrase: string }[] } {
  const wn = ensureWorldNewsState(state)
  const { issue } = findIssueAndArticle(wn, issueId)
  if (!issue) return { ok: false, unlockedCodes: [] }

  issue.read = true
  if (wn.unnotifiedIssueId === issue.id) {
    wn.unnotifiedIssueId = undefined
  }

  const unlockedCodes: { commissionId: string; giverName: string; codePhrase: string }[] = []
  for (const article of issue.articles) {
    const b = article.binding
    if (b?.kind === 'npc_commission' && b.codePhrase) {
      const isNew = wn.knownCodePhrases[b.commissionId] !== b.codePhrase
      wn.knownCodePhrases[b.commissionId] = b.codePhrase
      if (isNew) {
        unlockedCodes.push({
          commissionId: b.commissionId,
          giverName: b.giverName,
          codePhrase: b.codePhrase,
        })
      }
    }
  }

  return { ok: true, unlockedCodes }
}

/** 檢查某篇文章是否已被收藏至永久剪報簿 */
export function isArticleClipped(state: GameState, issueId: string, articleId: string): boolean {
  const wn = ensureWorldNewsState(state)
  const clipId = `clip:${issueId}:${articleId}`
  return wn.clippings.some((c) => c.id === clipId)
}

/** 一鍵剪報收藏／取消收藏（寫入永久剪報簿，不受過期期數上限裁剪影響） */
export function toggleClipping(
  state: GameState,
  issueId: string,
  articleId: string,
): { ok: boolean; saved: boolean; clipping?: SavedClipping } {
  const wn = ensureWorldNewsState(state)
  const { issue, article } = findIssueAndArticle(wn, issueId, articleId)
  if (!issue || !article) return { ok: false, saved: false }

  const clipId = `clip:${issueId}:${articleId}`
  const existingIdx = wn.clippings.findIndex((c) => c.id === clipId)
  if (existingIdx >= 0) {
    wn.clippings.splice(existingIdx, 1)
    return { ok: true, saved: false }
  }

  const clipping: SavedClipping = {
    id: clipId,
    issueId: issue.id,
    issueNo: issue.issueNo,
    dateLabel: issue.dateLabel,
    articleId: article.id,
    tag: article.tag,
    headline: article.aiHeadline?.trim() || article.headline,
    body: article.aiBody?.trim() || article.body,
    savedDay: state.time.day,
  }
  wn.clippings.unshift(clipping)
  return { ok: true, saved: true, clipping }
}

/** 將 Lead 實體同步進 state.leadPools 與 state.intel（點亮冒險筆記與地圖事件點） */
function materializeIntelLead(state: GameState, lead: Lead, issueNo: number): boolean {
  const pools = (state.leadPools ??= {})
  const pool = (pools[lead.region] ??= { day: state.time.day, leads: [] })
  let storedLead = pool.leads.find((l) => l.id === lead.id)
  if (!storedLead) {
    storedLead = { ...lead, known: true, status: 'active' }
    pool.leads.push(storedLead)
  } else {
    storedLead.known = true
    if (storedLead.until && lead.until && lead.until > storedLead.until) {
      storedLead.until = lead.until
    }
  }

  const intelList = (state.intel ??= [])
  if (intelList.some((it) => it.id === storedLead!.id)) {
    return false
  }

  const { id, region: _r, tier: _t, visibility: _v, known: _k, status: _s, ...point } = storedLead
  const entry: Intel = {
    ...point,
    id,
    kind: 'point',
    from: state.location,
    time: { ...state.time },
    source: `《白鸛月報》第 ${issueNo} 期`,
    status: 'active',
  }
  intelList.push(entry)
  return true
}

/**
 * 切換追蹤某篇報紙文章：
 * - 若為 intel_lead，立即將 Lead 標記 known = true 並正式寫入 state.intel 點亮地圖事件點
 * - 同步更新 state.trackedTask = { kind: 'news', id: `${issueId}:${articleId}` }
 */
export function trackNewspaperArticle(
  state: GameState,
  issueId: string,
  articleId: string,
): { ok: boolean; tracked: boolean; intelAdded: boolean; locationId?: string } {
  const wn = ensureWorldNewsState(state)
  const host = state as unknown as StateWithNewsTrack
  const { issue, article } = findIssueAndArticle(wn, issueId, articleId)
  if (!issue || !article) return { ok: false, tracked: false, intelAdded: false }

  const nextTracked = !article.tracked

  // 先清除其他報紙文章的追蹤標記
  for (const iss of wn.issues) {
    for (const art of iss.articles) {
      if (art.tracked) art.tracked = false
    }
  }

  if (!nextTracked) {
    if (host.trackedTask?.kind === 'news' && host.trackedTask.id === `${issueId}:${articleId}`) {
      delete host.trackedTask
    }
    return { ok: true, tracked: false, intelAdded: false, locationId: article.locationId }
  }

  article.tracked = true
  host.trackedTask = { kind: 'news', id: `${issueId}:${articleId}` }

  let intelAdded = false
  if (article.binding?.kind === 'intel_lead') {
    const b = article.binding
    const poolLead = state.leadPools?.[b.regionId]?.leads.find((l) => l.id === b.leadId)
    const spec = poolLead ?? b.leadSpec
    if (spec) {
      intelAdded = materializeIntelLead(state, spec, issue.issueNo)
      article.status = 'active'
      article.statusNote = '已標記進冒險筆記與地圖'
    }
  }

  return {
    ok: true,
    tracked: true,
    intelAdded,
    locationId: article.locationId ?? (article.binding && 'locationId' in article.binding ? article.binding.locationId : undefined),
  }
}

/** 取得目前正在 HUD 追蹤的《白鸛月報》文章（供頂部追蹤列／地圖捷徑直接渲染） */
export function getTrackedNewspaperArticle(
  state: GameState,
): { issue: NewspaperIssue; article: NewspaperArticle } | null {
  const host = state as unknown as StateWithNewsTrack
  const tracked = host.trackedTask
  if (!tracked || tracked.kind !== 'news') return null
  const sep = tracked.id.indexOf(':')
  if (sep <= 0) return null
  const issueId = tracked.id.slice(0, sep)
  const articleId = tracked.id.slice(sep + 1)
  const wn = ensureWorldNewsState(state)
  const { issue, article } = findIssueAndArticle(wn, issueId, articleId)
  if (!issue || !article) return null
  return { issue, article }
}

/** 判斷玩家是否處於白鸛信鷹自動訂閱有效期內 */
export function isNewspaperSubscribed(state: GameState): boolean {
  const wn = ensureWorldNewsState(state)
  return !!wn.subscribed && (wn.subscribedUntilDay ?? 0) >= state.time.day
}

/** 開通或續訂白鸛信鷹自動訂閱（20 白鸛／年，整年每月自動直送不漏期） */
export function subscribeNewspaper(state: GameState): {
  ok: boolean
  reason?: 'insufficient_funds'
  costCc: number
  untilDay?: number
  message: string
} {
  const wn = ensureWorldNewsState(state)
  if (state.money_cc < NEWSPAPER_SUBSCRIPTION_COST_CC) {
    return {
      ok: false,
      reason: 'insufficient_funds',
      costCc: NEWSPAPER_SUBSCRIPTION_COST_CC,
      message: `白鸛幣不足，開通全年信鷹訂閱需 ${formatMoney(NEWSPAPER_SUBSCRIPTION_COST_CC)}。`,
    }
  }

  const yearDays = yearLengthOf(state)
  state.money_cc -= NEWSPAPER_SUBSCRIPTION_COST_CC
  const baseDay = isNewspaperSubscribed(state)
    ? (wn.subscribedUntilDay ?? state.time.day)
    : state.time.day
  const untilDay = baseDay + yearDays
  wn.subscribed = true
  wn.subscribedUntilDay = untilDay

  return {
    ok: true,
    costCc: NEWSPAPER_SUBSCRIPTION_COST_CC,
    untilDay,
    message: `已支付 ${formatMoney(NEWSPAPER_SUBSCRIPTION_COST_CC)} 開通白鸛信鷹年度訂閱，有效期至第 ${untilDay} 天！`,
  }
}

/** 記錄主角近期真實趣事／翻車經歷（供下期第四版「據傳某冒險者在 XX 的時候…」匿名傳聞抓取；最多保留 12 條） */
export function recordPlayerAntic(
  state: GameState,
  antic: {
    kind: PlayerAnticKind
    detail: string
    locationId?: string
    targetName?: string
  },
): void {
  const wn = ensureWorldNewsState(state)
  const list = (wn.playerAntics ??= [])
  list.push({
    day: state.time.day,
    kind: antic.kind,
    detail: antic.detail.trim().slice(0, 120),
    locationId: antic.locationId ?? state.location,
    ...(antic.targetName?.trim() ? { targetName: antic.targetName.trim().slice(0, 32) } : {}),
  })
  if (list.length > 12) {
    wn.playerAntics = list.slice(list.length - 12)
  }
}

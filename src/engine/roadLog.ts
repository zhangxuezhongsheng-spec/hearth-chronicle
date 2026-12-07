import { formatMoney } from './money'
import type { GameState, Report, RoadLogCategory, RoadLogEntry, RoadState, TimelineEntry } from './types'

export interface AppendRoadLogInput {
  category: RoadLogCategory
  badge: string
  title: string
  summary: string
  detail?: string
  reportId?: string
  result?: TimelineEntry['result']
}

/** 寫入一筆旅途見聞至 state.road.log（同時保留向後相容舊存檔的延遲初始化） */
export function appendRoadLog(state: GameState, input: AppendRoadLogInput): RoadLogEntry | undefined {
  const road = state.road
  if (!road) return undefined
  const list = (road.log ??= [])
  if (input.reportId && list.some((item) => item.reportId === input.reportId)) {
    return list.find((item) => item.reportId === input.reportId)
  }
  const seq = list.length + 1
  const entry: RoadLogEntry = {
    id: `rlog-${seq}-${state.time.day}-${state.time.hour ?? 0}-${state.time.minute ?? 0}`,
    seq,
    time: { ...state.time },
    elapsedHours: Math.round(road.hours * 10) / 10,
    category: input.category,
    badge: input.badge,
    title: input.title.trim() || input.badge,
    summary: input.summary.trim(),
    ...(input.detail?.trim() ? { detail: input.detail.trim() } : {}),
    ...(input.reportId ? { reportId: input.reportId } : {}),
    ...(input.result ? { result: input.result } : {}),
  }
  list.push(entry)
  return entry
}

function summarizeReportChanges(report: Report): string {
  const c = report.changes
  const parts: string[] = []
  if (c.money_cc) parts.push(`金錢 ${c.money_cc > 0 ? '+' : ''}${formatMoney(c.money_cc)}`)
  if (c.items_gained?.length) {
    parts.push(`獲得 ${c.items_gained.map((i) => `${i.name}×${i.qty}`).join('、')}`)
  }
  if (c.items_lost?.length) {
    parts.push(`消耗 ${c.items_lost.map((i) => `${i.name}×${i.qty}`).join('、')}`)
  }
  if (c.xp?.length) {
    const totalXp = Math.max(...c.xp.map((x) => x.amount ?? 0))
    if (totalXp > 0) parts.push(`經驗 +${totalXp}`)
  }
  if (c.level_up?.length) {
    const names = Object.fromEntries(report.party.map((m) => [m.id, m.name]))
    parts.push(c.level_up.map((u) => `${names[u.actor] ?? u.actor}升至 Lv.${u.to}`).join('、'))
  }
  const hpDeltas = report.party
    .filter((m) => m.hp && m.hp[0] !== m.hp[1])
    .map((m) => {
      const diff = m.hp![1] - m.hp![0]
      return `${m.name} HP ${diff > 0 ? '+' : ''}${diff}`
    })
  if (hpDeltas.length) parts.push(hpDeltas.slice(0, 3).join('、'))
  return parts.join(' · ')
}

function extractReportTitle(report: Report, fallbackBadge: string): string {
  const scene = report.location.scene?.trim()
  if (scene) {
    const segs = scene.split('・').map((s) => s.trim()).filter(Boolean)
    const last = segs.at(-1)
    if (last) return last
  }
  const firstAction = report.timeline?.[0]?.action?.trim()
  if (firstAction) return firstAction
  return fallbackBadge
}

function mapOutcomeToTimelineResult(result: Report['outcome']['result']): TimelineEntry['result'] {
  switch (result) {
    case 'victory':
    case 'success':
    case 'arrived':
      return 'success'
    case 'defeat':
    case 'failure':
      return 'fail'
    case 'fled':
    case 'interrupted':
      return 'partial'
    default:
      return 'none'
  }
}

/**
 * 在旅途中（state.road 啟用時）捕捉所有已提交的非 travel 報告（包含局部遭遇地圖內的戰鬥、寶箱、陷阱、
 * 採集、休整、以及旅途檢定與選項事件），自動收錄到旅途紀事與統一結算時間軸中。
 */
export function recordReportOnRoad(state: GameState, report: Report): RoadLogEntry | undefined {
  if (!state.road || report.kind === 'travel') return undefined

  let category: RoadLogCategory = 'event'
  let badge = '旅途事件'
  const tags = report.outcome.tags ?? []

  if (report.kind === 'combat') {
    category = 'combat'
    badge = report.outcome.result === 'victory' ? '遭遇勝戰' : report.outcome.result === 'fled' ? '撤離戰場' : '遭遇戰鬥'
  } else if (report.kind === 'rest') {
    category = 'explore'
    badge = '途中休整'
  } else if (report.kind === 'trade') {
    category = 'explore'
    badge = '途中交易'
  } else if (report.story) {
    category = 'event'
    badge = '特殊見聞'
  } else if (tags.some((t) => ['採集', '寶箱', '陷阱', '搜刮', '探索'].includes(t))) {
    category = 'explore'
    badge = '現場探索'
  } else if (tags.includes('高階事件')) {
    category = 'event'
    badge = '秘境見聞'
  } else if (report.kind === 'action') {
    category = 'explore'
    badge = '途中行動'
  }

  const title = extractReportTitle(report, badge)
  const summary =
    report.outcome.summary?.trim() ||
    report.timeline?.map((t) => t.action).filter(Boolean).slice(0, 2).join('；') ||
    `${badge}：${title}`
  const detail = summarizeReportChanges(report)
  const result = mapOutcomeToTimelineResult(report.outcome.result)

  const entry = appendRoadLog(state, {
    category,
    badge,
    title,
    summary,
    detail: detail || undefined,
    reportId: report.report_id,
    result,
  })

  // 若這則報告來自局部遭遇地圖（例如遭遇戰鬥、寶箱、陷阱、行動等），同步補進 road.timeline，確保舊結構也完整
  const hasSimilarTimeline = state.road.timeline.some(
    (t) =>
      t.time?.day === report.time.end.day &&
      (t.time?.hour ?? 0) === (report.time.end.hour ?? 0) &&
      (t.action === title || t.action.includes(title)),
  )
  if (!hasSimilarTimeline) {
    const noteText = detail ? `${summary}（${detail}）` : summary
    state.road.timeline.push({
      seq: state.road.timeline.length + 1,
      time: { ...report.time.end },
      actor: 'pc',
      action: `${badge}・${title}`,
      result,
      effects: [{ type: 'note', text: noteText }],
    })
  }

  return entry
}

/** 將舊存檔只有 road.timeline（尚未建立 road.log）的情況平滑補回顯示清單 */
export function roadLogEntriesOf(road: RoadState | null | undefined): RoadLogEntry[] {
  if (!road) return []
  if (road.log && road.log.length > 0) return road.log
  return road.timeline.map((t, idx) => {
    const note = t.effects?.find((e) => e.type === 'note')?.text ?? ''
    let category: RoadLogCategory = 'event'
    let badge = '旅途見聞'
    if (idx === 0 || t.action.startsWith('出發')) {
      category = 'depart'
      badge = '啟程'
    } else if (t.action.startsWith('途經')) {
      category = 'waypoint'
      badge = '途經'
    } else if (t.action.startsWith('繞道而行')) {
      category = 'bypass'
      badge = '繞道而行'
    } else if (t.action.startsWith('進入局部遭遇')) {
      category = 'engage'
      badge = '進入現場'
    }
    return {
      id: `legacy-${idx + 1}`,
      seq: idx + 1,
      time: t.time ? { ...t.time } : { ...road.start },
      elapsedHours: 0,
      category,
      badge,
      title: t.action,
      summary: note || t.action,
      result: t.result,
    }
  })
}

const MAX_AMBIENT_LOG = 24

/** 記錄一條未觸發正式事件時於頂欄滾動的旅途日常片段（無數值影響，旅行結束後一併發給 AI 融入正文） */
export function recordAmbientActivity(state: GameState, text: string): void {
  const road = state.road
  const clean = text.trim()
  if (!road || !clean) return
  const list = (road.ambientLog ??= [])
  if (list.at(-1)?.text === clean) return
  list.push({ time: { ...state.time }, text: clean })
  if (list.length > MAX_AMBIENT_LOG) {
    list.splice(0, list.length - MAX_AMBIENT_LOG)
  }
}

/** 將整趟旅途的所有紀事整理為符合 report.schema.json 的 timeline 與給 AI 的結構化焦點清單 */
export function buildUnifiedJourneyNarrativePayload(
  road: RoadState,
  destName: string,
  arriveTime: RoadState['start'],
  isDetour: boolean,
): {
  timeline: TimelineEntry[]
  focus: string[]
  length: 'short' | 'medium' | 'long'
  encounterBrief: string
} {
  const entries = roadLogEntriesOf(road)
  const timeline: TimelineEntry[] = []

  entries.forEach((item) => {
    const noteParts = [item.summary, item.detail].filter(Boolean)
    const noteText = noteParts.join('｜')
    const action =
      item.category === 'depart'
        ? (item.title.includes('出發') ? item.title : `出發・${item.title}`)
        : item.category === 'waypoint'
          ? item.title
          : `${item.badge}・${item.title}`
    timeline.push({
      seq: timeline.length + 1,
      time: { ...item.time },
      actor: 'pc',
      action,
      result: item.result ?? 'none',
      ...(noteText && noteText !== item.title ? { effects: [{ type: 'note', text: noteText }] } : {}),
    })
  })

  // 若舊測試直接手動塞入 timeline 而無 log，仍保底帶上
  if (timeline.length === 0) {
    road.timeline.forEach((t) => {
      timeline.push({ ...t, seq: timeline.length + 1 })
    })
  }

  // 將行軍期間滾動顯示過的沿途日常片段一併寫入結算時間軸與 AI 描寫重點
  const ambientTexts = [...new Set((road.ambientLog ?? []).map((m) => m.text.trim()).filter(Boolean))]
  if (ambientTexts.length > 0) {
    timeline.push({
      seq: timeline.length + 1,
      time: { ...(road.ambientLog!.at(-1)?.time ?? arriveTime) },
      actor: 'pc',
      action: '沿途日常片段',
      result: 'none',
      effects: [{ type: 'note', text: ambientTexts.join('；') }],
    })
  }

  timeline.push({
    seq: timeline.length + 1,
    time: { ...arriveTime },
    actor: 'pc',
    action: isDetour ? `改道・抵達${destName}` : `抵達${destName}`,
    result: 'success',
  })

  const notable = entries.filter((e) => e.category !== 'depart' && e.category !== 'return')
  const engagedCount = entries.filter((e) => e.category === 'engage' || e.category === 'combat' || e.category === 'event' || e.category === 'explore').length
  const bypassCount = entries.filter((e) => e.category === 'bypass').length
  const combatCount = entries.filter((e) => e.category === 'combat').length

  const focus: string[] = notable.map((e, i) => {
    const detail = e.detail ? `（${e.detail}）` : ''
    const body = e.summary && e.summary !== e.title ? `：${e.summary}` : ''
    return `${i + 1}.【${e.badge}】${e.title}${body}${detail}`
  })
  if (ambientTexts.length > 0) {
    focus.push(`沿途日常片段（請自然穿插進旅途描寫）：${ambientTexts.join('、')}`)
  }

  let length: 'short' | 'medium' | 'long' = 'short'
  if (notable.length >= 5 || combatCount >= 2 || engagedCount >= 3) {
    length = 'long'
  } else if (notable.length >= 2 || combatCount >= 1 || engagedCount >= 1 || ambientTexts.length >= 4) {
    length = 'medium'
  }

  const briefParts: string[] = []
  if (notable.length > 0) {
    briefParts.push(`沿途共經歷 ${notable.length} 樁見聞與遭遇`)
    const sub: string[] = []
    if (engagedCount > 0) sub.push(`參與處理 ${engagedCount} 樁`)
    if (bypassCount > 0) sub.push(`繞道避開 ${bypassCount} 樁`)
    if (sub.length) briefParts[0] += `（${sub.join('，')}）`
    briefParts[0] += '。'
  }

  return {
    timeline,
    focus,
    length,
    encounterBrief: briefParts.join(''),
  }
}

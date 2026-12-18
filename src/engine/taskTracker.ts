// 委託與特殊任務追蹤系統：
// 玩家可在冒險筆記或頂部桌屏左卡指定追蹤某一條進行中的委託或特殊任務（存於 GameState.trackedTask，隨存檔保存）。
// 若尚未手動指定，或追蹤中的項目已完成／放棄，則自動優先顯示可交付委託 → 進行中委託 → 收藏中的特殊任務 → 進行中特殊任務。
import { findLocation, landmarkDef, locationById } from './data'
import { deadlineText, hoursLeft, storyDeadline } from './deadlines'
import { cellName, type CellKind } from './grid'
import { examsFirst } from './guild'
import { canTurnIn, layerName, questProgressText } from './materialQuests'
import { activeNodes, placeText, storyDef, storyHints, storyPaused } from './story'
import { questScene, questSpot, questTemplate } from './town'
import type { GameState, Quest } from './types'

export type TrackedTaskRef = { kind: 'quest' | 'story' | 'news'; id: string }

export interface TrackedTaskView {
  ref: TrackedTaskRef
  kind: 'quest' | 'story' | 'news'
  title: string
  rank?: string
  /** 一行進度或目前目標說明 */
  progress: string
  /** 目標地點（或交付公會） */
  where: string
  /** 一般委託是否已可交付 */
  ready: boolean
  /** 期限資訊（若有時限） */
  deadline?: { text: string; urgent: boolean }
  /** true 表示為玩家主動釘選追蹤；false 表示系統自動推薦 */
  manual: boolean
}

function questWhere(q: Quest): string {
  const townName = locationById(q.target).name
  if (q.area === 'dungeon') return `${townName}${q.layer ? `・${layerName(q.layer)}` : ''}`
  if (q.area === 'outskirts') return `${townName}・近郊`
  const scene = questTemplate(q) ? questScene(q).trim() : ''
  const sp = questSpot(q)
  const lm = q.landmark ? landmarkDef(q.landmark)?.name : undefined
  const spotLabel = lm || cellName(sp as CellKind) || ''
  if (scene && spotLabel && !scene.includes(spotLabel)) return `${scene}（${spotLabel}）`
  if (scene) return scene
  if (spotLabel) return `${townName}・${spotLabel}`
  return `${townName}・城內`
}

function isSameRef(a: TrackedTaskRef | undefined, b: TrackedTaskRef): boolean {
  return !!a && a.kind === b.kind && a.id === b.id
}

export function isTaskTracked(state: GameState, ref: TrackedTaskRef): boolean {
  return isSameRef(state.trackedTask, ref)
}

/** 列出目前所有可追蹤的進行中項目：先列一般委託（可交付與晉升考核優先），再列進行中的特殊任務（已收藏優先） */
export function activeTrackableTasks(state: GameState): TrackedTaskView[] {
  const list: TrackedTaskView[] = []

  // 1. 一般委託：可交付排最前，其次照 examsFirst 順序
  const activeQuests = examsFirst(
    (state.quests ?? []).filter((q) => q.status === 'accepted' || q.status === 'ready'),
  ).sort((a, b) => Number(canTurnIn(state, b)) - Number(canTurnIn(state, a)))

  for (const q of activeQuests) {
    const ready = canTurnIn(state, q)
    const ref: TrackedTaskRef = { kind: 'quest', id: q.id }
    list.push({
      ref,
      kind: 'quest',
      title: q.title,
      rank: q.rank,
      progress: ready ? `可交付（${questProgressText(state, q)}）` : questProgressText(state, q),
      where: ready ? `${locationById(q.giver).name}・冒險者公會` : questWhere(q),
      ready,
      deadline: !ready && q.deadline
        ? { text: deadlineText(state, q.deadline), urgent: hoursLeft(state, q.deadline) < 24 }
        : undefined,
      manual: isSameRef(state.trackedTask, ref),
    })
  }

  // 2. 進行中的特殊任務：已收藏（pinnedStories）排前面
  const pinnedOrder = new Map((state.pinnedStories ?? []).map((id, i) => [id, i]))
  const activeStoryEntries = Object.values(state.stories ?? {})
    .filter((p) => p.status === 'active')
    .sort((a, b) => {
      const pa = pinnedOrder.get(a.id) ?? Infinity
      const pb = pinnedOrder.get(b.id) ?? Infinity
      return pa - pb
    })

  if (activeStoryEntries.length) {
    const nodes = activeNodes(state)
    for (const p of activeStoryEntries) {
      const def = storyDef(p.id, state)
      if (!def || storyPaused(state, def)) continue
      const goals = nodes.filter((n) => n.def.id === p.id)
      const hints = storyHints(state, def)
      const firstGoal = goals[0]
      const dl = storyDeadline(state, p.id)
      const ref: TrackedTaskRef = { kind: 'story', id: p.id }
      list.push({
        ref,
        kind: 'story',
        title: def.title,
        rank: def.rank,
        progress: firstGoal ? firstGoal.node.title : hints[0] ?? '等待後續契機',
        where: firstGoal ? placeText(firstGoal.node, state) : '見冒險筆記',
        ready: false,
        deadline: dl ? { text: deadlineText(state, dl), urgent: hoursLeft(state, dl) < 24 } : undefined,
        manual: isSameRef(state.trackedTask, ref),
      })
    }
  }

  // 3. 追蹤中的《白鸛月報》實景新聞線索
  const issues = state.worldNews?.issues
  if (issues?.length) {
    for (const issue of issues) {
      for (const article of issue.articles) {
        if (!article.tracked) continue
        if (article.status === 'done' || article.status === 'expired' || article.status === 'invalidated') continue
        const ref: TrackedTaskRef = { kind: 'news', id: `${issue.id}:${article.id}` }
        const headline = article.aiHeadline?.trim() || article.headline
        const bindingLocId =
          article.locationId
          ?? (article.binding && 'locationId' in article.binding ? article.binding.locationId : undefined)
        const locName = article.locationName ?? (bindingLocId ? findLocation(bindingLocId)?.name : undefined) ?? '埃隆迪亞'
        let progress = article.statusNote || article.subhead || article.tag
        let where = locName
        const b = article.binding
        if (b?.kind === 'guild_quest') {
          where = `${locName}・冒險者公會`
        } else if (b?.kind === 'npc_commission') {
          where = `${locName}・尋找「${b.giverName}」`
          if (!article.statusNote) {
            progress = b.visibility === 'hidden' && b.codePhrase
              ? `暗號「${b.codePhrase}」找${b.giverName}`
              : `前往會見委託人${b.giverName}`
          }
        } else if (b?.kind === 'intel_lead') {
          where = `${locName}・秘境線索`
        } else if (b?.kind === 'market_opportunity') {
          where = `${locName}・市集商行`
        } else if (b?.kind === 'major_event') {
          where = `${locName}・時局現場`
        }
        list.push({
          ref,
          kind: 'news',
          title: `📰 ${headline}`,
          rank: article.tag,
          progress,
          where,
          ready: false,
          manual: isSameRef(state.trackedTask, ref),
        })
      }
    }
  }

  return list
}

/** 取得目前應該顯示在桌屏左卡與 HUD 的追蹤目標（手動指定優先，否則自動取第一條） */
export function resolveTrackedTask(state: GameState): TrackedTaskView | null {
  const list = activeTrackableTasks(state)
  if (!list.length) return null
  if (state.trackedTask) {
    const hit = list.find((t) => isSameRef(state.trackedTask, t.ref))
    if (hit) return hit
  }
  // 3. 追蹤中的《白鸛月報》實景新聞線索
  const issues = state.worldNews?.issues
  if (issues?.length) {
    for (const issue of issues) {
      for (const article of issue.articles) {
        if (!article.tracked) continue
        if (article.status === 'done' || article.status === 'expired' || article.status === 'invalidated') continue
        const ref: TrackedTaskRef = { kind: 'news', id: `${issue.id}:${article.id}` }
        const headline = article.aiHeadline?.trim() || article.headline
        const bindingLocId =
          article.locationId
          ?? (article.binding && 'locationId' in article.binding ? article.binding.locationId : undefined)
        const locName = article.locationName ?? (bindingLocId ? findLocation(bindingLocId)?.name : undefined) ?? '埃隆迪亞'
        let progress = article.statusNote || article.subhead || article.tag
        let where = locName
        const b = article.binding
        if (b?.kind === 'guild_quest') {
          where = `${locName}・冒險者公會`
        } else if (b?.kind === 'npc_commission') {
          where = `${locName}・尋找「${b.giverName}」`
          if (!article.statusNote) {
            progress = b.visibility === 'hidden' && b.codePhrase
              ? `暗號「${b.codePhrase}」找${b.giverName}`
              : `前往會見委託人${b.giverName}`
          }
        } else if (b?.kind === 'intel_lead') {
          where = `${locName}・秘境線索`
        } else if (b?.kind === 'market_opportunity') {
          where = `${locName}・市集商行`
        } else if (b?.kind === 'major_event') {
          where = `${locName}・時局現場`
        }
        list.push({
          ref,
          kind: 'news',
          title: `📰 ${headline}`,
          rank: article.tag,
          progress,
          where,
          ready: false,
          manual: isSameRef(state.trackedTask, ref),
        })
      }
    }
  }

  return list[0]!
}

/** 設定或清除手動追蹤目標（不推進時間、不產生日誌） */
export function setTrackedTask(state: GameState, ref: TrackedTaskRef | null) {
  if (!ref) {
    delete state.trackedTask
    return
  }
  const exists = activeTrackableTasks(state).some((t) => isSameRef(ref, t.ref))
  if (!exists) throw new Error('這項委託或任務目前不在進行中，無法追蹤')
  state.trackedTask = { kind: ref.kind, id: ref.id }
}

/** 切換追蹤狀態：已在追蹤則取消手動追蹤，否則設為目前追蹤目標 */
export function toggleTrackedTask(state: GameState, ref: TrackedTaskRef) {
  if (isTaskTracked(state, ref)) {
    delete state.trackedTask
    return
  }
  setTrackedTask(state, ref)
}

/** 在目前所有進行中的委託與特殊任務之間循環切換追蹤目標 */
export function cycleTrackedTask(state: GameState, step: 1 | -1 = 1): TrackedTaskView | null {
  const list = activeTrackableTasks(state)
  if (!list.length) {
    delete state.trackedTask
    return null
  }
  if (list.length === 1) {
    state.trackedTask = { ...list[0]!.ref }
    return { ...list[0]!, manual: true }
  }
  const cur = resolveTrackedTask(state)
  const idx = cur ? list.findIndex((t) => isSameRef(cur.ref, t.ref)) : 0
  const nextIdx = (idx + step + list.length) % list.length
  const next = list[nextIdx]!
  state.trackedTask = { ...next.ref }
  return { ...next, manual: true }
}

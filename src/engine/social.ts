// 人際關係與共同記憶。
//
// - 人際關係：主角與每個認識的角色之間的條目（親密度、外貌、與主角的關係、與其他角色的關係）。
//   不只限於隊友；隊友的 Character.affinity 是這裡的同步副本。
// - 共同記憶：主角經歷過的事件（時間、地點、參與人、簡述），由報告自動記錄，玩家也可以編輯或手動新增。
// - 檢索：事件發生或生成文本時，依「參與人、地點、時間」找出相關的人際關係與記憶，一起交給 AI 參考。
// 說明見 docs/RELATIONSHIP_MEMORY.md。

import { bondPersonalityRule, bondPromptLine } from './bondStyle'
import {
  applyMemoryToBonds,
  BOND_TYPE_META,
  classifyMemoryTag,
  ensureAllBondStates,
  ensureBondState,
  recomputeBondOnMemoryChange,
  syncHostileBondFromAffinity,
  type ApplyMemoryBondOptions,
  type BondMemoryTag,
  type RelationshipBondState,
} from './bondWeb'
import { newsOf, newsText } from './npcLife'
import { affinityStage } from './character'
import { genderName, locationById, npcs, progression, type NpcDef } from './data'
import { appearanceOf, npcIdentity, npcRecord, registerNpc } from './npcs'
import { markNpcMetPlayer } from './age'
import { formatNobilityPromptContext } from './nobility'
import { formatWorldNewsPromptContext } from './worldModifiers'
import type { GameState, GameTime, Report } from './types'

export interface Relationship {
  id: string
  name: string
  /** -100 ~ 100，由遊戲規則變動 */
  affinity: number
  appearance: string
  /** 與主角的關係（文字） */
  toPlayer: string
  /** 戀愛／情侶關係標記（好感 ≥ 80 經長休表白或主動告白確立） */
  romance?: 'lover' | 'spouse' | 'declined'
  /** 結婚當天的遊戲日數 */
  marriedDay?: number
  /** 舉辦婚禮的地點 ID */
  marriedAt?: string
  /** 與其他角色的關係：角色 id → 文字 */
  toOthers: Record<string, string>
  /** 比對用的別名（例如稱號、暱稱） */
  aliases?: string[]
  personality?: string
  faction?: string
  firstMet?: { time: GameTime; location: string }
  lastSeen?: { time: GameTime; location: string }
  /** 記憶驅動羈絆關係網狀態（bondWeb.ts） */
  bond?: RelationshipBondState
}

export interface Memory {
  id: string
  time: GameTime
  location: string
  /** 細部場景，例如「蛇溪洞窟・淺層」 */
  scene?: string
  /** 參與人的 id（主角為 pc） */
  participants: string[]
  summary: string
  /** 1 = 日常、2 = 重要、3 = 難忘 */
  importance: 1 | 2 | 3
  pinned?: boolean
  /** 來源報告；手動新增的記憶沒有 */
  report?: string
  /** 合併了幾筆舊記憶 */
  merged?: number
  /** 記憶對應的羈絆分類標籤（bondWeb.ts） */
  bondTag?: BondMemoryTag
  /** 不可磨滅記憶（救命、特殊任務完成、婚禮定情、重度背叛、釘選或重要度 3 等） */
  indelible?: boolean
  /** 淺層日常記憶因久未聯繫已自然淡忘塵封（不再進入 AI 上下文） */
  faded?: boolean
  /** 記憶對羈絆演化與穩固度的權重 */
  weight?: number
}

export interface ContextQuery {
  participants: string[]
  location?: string
  time?: GameTime
  /** 排除的記憶（例如正在描寫的這份報告本身） */
  excludeReport?: string
  maxMemories?: number
}

export interface ContextResult {
  relationships: Relationship[]
  memories: Memory[]
}

const MAX_MEMORIES = 6
/** 記憶超過這個數量時，把舊的日常記憶合併成摘要 */
export const MEMORY_CAP = 200
/** 合併時保留最近的這幾筆不動 */
const KEEP_RECENT = 50
const MERGED_SUMMARY_CHARS = 200

// ---- 人際關係 ----

function relationsOf(state: GameState): Record<string, Relationship> {
  return (state.relationships ??= {})
}

/** 取得角色的人際關係條目；第一次見面時從 NPC 資料建立。 */
export function ensureRelationship(state: GameState, who: NpcDef | { id: string; name: string }): Relationship {
  const rels = relationsOf(state)
  const existing = rels[who.id]
  const place = { time: { ...state.time }, location: state.location }
  if (existing) {
    existing.lastSeen = place
    markNpcMetPlayer(state, who.id)
    return existing
  }
  const def = 'personality' in who ? who : (state.npcs?.[who.id] ?? npcs.find((n) => n.id === who.id))
  const rel: Relationship = {
    id: who.id,
    name: who.name,
    affinity: progression.affinity.initial,
    appearance: def?.appearance ?? '',
    toPlayer: '初次見面。',
    toOthers: { ...(def?.relations ?? {}) },
    ...(def?.personality ? { personality: def.personality } : {}),
    ...(def?.faction ? { faction: def.faction } : {}),
    firstMet: place,
    lastSeen: place,
  }
  rels[who.id] = rel
  markNpcMetPlayer(state, who.id)
  return rel
}

/** 設定親密度，並同步到隊伍／營地後勤中的同一角色與單向敵意羈絆。 */
export function setAffinity(state: GameState, id: string, value: number) {
  const v = Math.max(progression.affinity.min, Math.min(progression.affinity.max, Math.round(value)))
  const rel = relationsOf(state)[id]
  if (rel) rel.affinity = v
  const member = state.party.find((m) => m.id === id)
  if (member) member.affinity = v
  const reserve = (state.campReserve ?? []).find((m) => m.id === id)
  if (reserve) reserve.affinity = v
  if (rel) syncHostileBondFromAffinity(state, id)
}

export type RelationshipPatch = Partial<Pick<Relationship, 'appearance' | 'toPlayer' | 'toOthers' | 'aliases' | 'personality'>>

/** 玩家可以編輯的文字欄位（親密度由遊戲規則決定，不開放直接修改）。 */
export function editRelationship(state: GameState, id: string, patch: RelationshipPatch) {
  const rel = relationsOf(state)[id]
  if (!rel) throw new Error('沒有這個人際關係條目')
  if (patch.appearance !== undefined) {
    rel.appearance = patch.appearance
    // 同步至 NPC 檔案，使「這裡的人」與對話卡能立即反映修改後的外貌
    const stored = state.npcs?.[id]
    if (stored) {
      stored.appearance = patch.appearance
    } else if (patch.appearance.trim()) {
      const def = npcRecord(state, id)
      if (def) registerNpc(state, { ...(JSON.parse(JSON.stringify(def)) as typeof def), appearance: patch.appearance })
    }
  }
  if (patch.toPlayer !== undefined) rel.toPlayer = patch.toPlayer
  if (patch.aliases !== undefined) rel.aliases = patch.aliases.filter(Boolean)
  // 性格：空白時不改（AI 一定要有東西演）。判定、經過、形象圖讀的是 NPC 自己的資料與隊伍裡的角色，一起改；
  // 固定 NPC 還沒存進存檔的，複製一份進去再改（之後劇情的階段寫了新的性格時，照階段的）
  const personality = patch.personality?.trim()
  if (personality) {
    rel.personality = personality
    const member = state.party.find((m) => m.id === id)
    if (member) member.personality = personality
    const reserve = (state.campReserve ?? []).find((m) => m.id === id)
    if (reserve) reserve.personality = personality
    const stored = state.npcs?.[id]
    if (stored) {
      stored.personality = personality
      if (stored.character) stored.character.personality = personality
    } else {
      const def = npcRecord(state, id)
      if (def) registerNpc(state, { ...(JSON.parse(JSON.stringify(def)) as typeof def), personality })
    }
  }
  if (patch.toOthers !== undefined) {
    rel.toOthers = Object.fromEntries(Object.entries(patch.toOthers).filter(([k, v]) => k && v.trim()))
  }
}

// ---- 共同記憶 ----

/** 報告的參與人：隊伍成員，以及報告中出現、已有人際關係條目的角色。 */
export function participantsOf(state: GameState, report: Report): string[] {
  const ids = new Set(report.party.map((p) => p.id))
  const rels = relationsOf(state)
  for (const o of report.others ?? []) if (rels[o.id]) ids.add(o.id)
  for (const a of report.changes.affinity ?? []) ids.add(a.npc)
  return [...ids]
}

/** 哪些報告值得記住，以及重要程度；回傳 null 表示不記錄。 */
function memoryImportance(report: Report): Memory['importance'] | null {
  switch (report.kind) {
    case 'combat':
      // 戰敗、有隊員倒下、一起經歷的慾望勝利比較難忘
      return report.outcome.result === 'defeat' || report.outcome.tags?.some((t) => t === '隊員倒下' || t === '慾望勝利') ? 2 : 1
    case 'quest':
      return report.quest?.status === 'completed' ? 3 : report.quest?.status === 'accepted' ? 2 : null
    case 'social':
      return report.outcome.result === 'neutral' ? 1 : 2
    case 'travel':
      return 1
    case 'action':
      // 主動行動（有檢定）才記；大成功、大失敗比較難忘
      if (!report.check) return null
      return report.check.degree === 'critical' || report.check.degree === 'fumble' ? 2 : 1
    case 'rest':
      if (report.changes.companions?.length) return 2
      if (report.outcome.tags?.some((t) => t === '長休夜話' || t === '夜話' || t === '表白' || t === '談心')) return 1
      return null
    case 'event':
      return eventImportance(report)
    default:
      return null
  }
}

/** 事件報告（特殊任務、旅途事件、陷阱、寶箱、戰敗事件……）的重要程度 */
function eventImportance(report: Report): Memory['importance'] | null {
  const tags = report.outcome.tags ?? []
  // 吃頓飯不值得記
  if (tags.includes('用餐')) return null
  const dramatic = report.check?.degree === 'critical' || report.check?.degree === 'fumble'
  switch (report.story?.status) {
    case 'completed':
      return 3
    case 'started':
    case 'failed':
      return 2
    case 'progress':
      return dramatic || report.changes.affinity?.length ? 2 : 1
  }
  if (report.narration?.mode === 'defeat_event' || tags.includes('主人') || tags.includes('高階事件') || tags.includes('歡愉的惡作劇')) return 2
  return dramatic ? 2 : 1
}

/** 由報告自動建立記憶（在 commitReport 時呼叫）。 */
export function recordMemory(
  state: GameState,
  report: Report,
  opts: { compact?: boolean; silentBonds?: boolean } = {},
): Memory | null {
  const importance = memoryImportance(report)
  if (importance === null || !report.outcome.summary) return null
  const memory: Memory = {
    id: `m-${report.report_id}`,
    time: { ...report.time.start },
    location: report.location.to && report.outcome.result === 'arrived' ? report.location.to : report.location.at,
    ...(report.location.scene ? { scene: report.location.scene } : {}),
    participants: participantsOf(state, report),
    summary: report.outcome.summary,
    importance,
    report: report.report_id,
  }
  ;(state.memories ??= []).push(memory)
  for (const id of memory.participants) {
    const rel = relationsOf(state)[id]
    // 補記舊報告時，不要蓋掉比較新的「最後見面」
    if (rel && !(rel.lastSeen && timeOrder(rel.lastSeen.time) > timeOrder(report.time.end))) {
      rel.lastSeen = { time: { ...report.time.end }, location: memory.location }
    }
  }
  const bondTags: string[] = [...(report.outcome.tags ?? [])]
  if (report.story?.status === 'completed') bondTags.push('特殊任務', '任務完成')
  else if (report.quest?.status === 'completed') bondTags.push('任務完成')
  // 僅當「主角奴役了某位 NPC」才貼奴役標籤；主角自己開局／戰敗淪為奴隸時絕不給前隊友與主人貼奴役標籤
  if (report.changes.companions?.some((c) => c.npc !== 'pc' && (c.change === 'enslaved' || c.bond === 'slave'))) {
    bondTags.push('奴役')
  }

  // 精準區分「直接互動目標」「正向加好感者」「負向掉好感者」與「被奴役／綁架對象」
  const targetSet = new Set<string>()
  const positiveAffinitySet = new Set<string>()
  const negativeAffinitySet = new Set<string>()
  const negativeAffinityDeltas: Record<string, number> = {}
  const enslavedSet = new Set<string>()
  for (const o of report.others ?? []) {
    if (o.id && o.id !== 'pc') targetSet.add(o.id)
  }
  for (const a of report.changes.affinity ?? []) {
    if (a.npc && a.npc !== 'pc') {
      targetSet.add(a.npc)
      if (a.delta > 0) {
        positiveAffinitySet.add(a.npc)
      } else if (a.delta < 0) {
        negativeAffinitySet.add(a.npc)
        negativeAffinityDeltas[a.npc] = (negativeAffinityDeltas[a.npc] ?? 0) + a.delta
      }
    }
  }
  for (const c of report.changes.companions ?? []) {
    if (c.npc && c.npc !== 'pc') {
      if (c.change === 'enslaved' || c.bond === 'slave' || c.bond === 'captive') {
        targetSet.add(c.npc)
        enslavedSet.add(c.npc)
      }
    }
  }
  for (const step of report.timeline ?? []) {
    if (
      step.target &&
      step.target !== 'pc' &&
      (state.relationships?.[step.target] || state.npcs?.[step.target] || npcRecord(state, step.target) || state.party.some((m) => m.id === step.target))
    ) {
      targetSet.add(step.target)
    }
  }

  // 已完成的正面任務／特殊劇情若無任何負向好感或奴役，禁止純文本關鍵字誤觸為背叛
  const isPurePositiveCompletion =
    (report.story?.status === 'completed' || report.quest?.status === 'completed') &&
    negativeAffinitySet.size === 0 &&
    enslavedSet.size === 0

  if (opts.silentBonds) {
    const cls = classifyMemoryTag(memory.summary, memory.scene, report.kind, bondTags)
    memory.bondTag = isPurePositiveCompletion && cls.bondTag === 'betrayal' ? 'meet' : cls.bondTag
    memory.indelible = (isPurePositiveCompletion && cls.bondTag === 'betrayal' ? false : cls.indelible) || memory.importance >= 3
    memory.weight = memory.importance >= 3 ? Math.max(cls.weight, 26) : memory.importance === 2 ? Math.max(cls.weight, 18) : cls.weight
  } else {
    applyMemoryToBonds(state, memory, {
      reportKind: report.kind,
      tags: bondTags,
      targetNpcIds: [...targetSet],
      positiveAffinityIds: [...positiveAffinitySet],
      negativeAffinityIds: [...negativeAffinitySet],
      negativeAffinityDeltas,
      enslavedIds: [...enslavedSet],
      ...(isPurePositiveCompletion ? { allowBetrayal: false } : {}),
    })
  }
  if (opts.compact !== false) compactMemories(state)
  return memory
}

function timeOrder(t: GameTime): number {
  return (t.day * 24 + (t.hour ?? 0)) * 60 + (t.minute ?? 0)
}

/** 記憶規則的版本：2 開始事件（特殊任務、旅途事件……）也會記 */
export const MEMORY_RULES_VERSION = 2

/** 舊存檔沒有記下事件：由過去的事件報告補上，依時間排好 */
export function backfillEventMemories(state: GameState): number {
  if ((state.memoryRules ?? 1) >= MEMORY_RULES_VERSION) return 0
  const have = new Set((state.memories ?? []).map((m) => m.report).filter(Boolean))
  let added = 0
  for (const r of state.reports) {
    if (r.kind !== 'event' || have.has(r.report_id)) continue
    if (recordMemory(state, r, { compact: false, silentBonds: true })) added++
  }
  state.memories = (state.memories ?? []).map((m, i) => ({ m, i }))
    .sort((a, b) => timeOrder(a.m.time) - timeOrder(b.m.time) || a.i - b.i)
    .map((x) => x.m)
  compactMemories(state)
  state.memoryRules = MEMORY_RULES_VERSION
  ensureAllBondStates(state)
  return added
}

export function addMemory(
  state: GameState,
  m: Omit<Memory, 'id'>,
  opts?: ApplyMemoryBondOptions,
): Memory {
  const memory: Memory = { ...m, id: `m-manual-${Date.now().toString(36)}-${(state.memories ?? []).length}` }
  ;(state.memories ??= []).push(memory)
  applyMemoryToBonds(state, memory, opts)
  compactMemories(state)
  return memory
}

export type MemoryPatch = Partial<Pick<Memory, 'summary' | 'importance' | 'pinned' | 'participants' | 'bondTag' | 'indelible' | 'faded'>>

export function editMemory(state: GameState, id: string, patch: MemoryPatch) {
  const m = state.memories?.find((x) => x.id === id)
  if (!m) throw new Error('沒有這段記憶')
  const prevParticipants = [...m.participants]
  Object.assign(m, patch)
  // 若改了摘要且未手動指定 bondTag，重算分類與權重；若改了釘選或重要度，同步重算 indelible
  const cls = classifyMemoryTag(m.summary, m.scene)
  if (patch.summary !== undefined && patch.bondTag === undefined) {
    m.bondTag = cls.bondTag
    m.weight = m.importance >= 3 ? Math.max(cls.weight, 26) : m.importance === 2 ? Math.max(cls.weight, 18) : cls.weight
  }
  if (patch.pinned === true) {
    m.faded = false
    m.indelible = true
  } else if (patch.pinned === false || patch.importance !== undefined || patch.summary !== undefined) {
    if (patch.indelible === undefined) {
      m.indelible = !!m.pinned || m.importance >= 3 || cls.indelible
    }
  }
  const affected = new Set([...prevParticipants, ...m.participants])
  for (const pid of affected) {
    if (pid !== 'pc') recomputeBondOnMemoryChange(state, pid)
  }
}

export function deleteMemory(state: GameState, id: string) {
  const target = state.memories?.find((m) => m.id === id)
  state.memories = (state.memories ?? []).filter((m) => m.id !== id)
  if (target) {
    for (const pid of target.participants) {
      if (pid !== 'pc') recomputeBondOnMemoryChange(state, pid, id)
    }
  }
}

/**
 * 記憶超過 MEMORY_CAP 筆時，把較舊的日常記憶（重要程度 1、未釘選、非背叛、未淡忘、非催化記憶）
 * 依「同一天／10 天 + 相同非主角參與者集合」合併，絕不跨無關角色拼接或污染羈絆標籤。
 * 回傳合併掉的筆數。
 */
export function compactMemories(state: GameState, cap = MEMORY_CAP): number {
  const list = state.memories ?? []
  if (list.length <= cap) return 0
  const before = list.length
  for (const span of [1, 10]) {
    if ((state.memories ?? []).length <= cap) break
    mergeMemories(state, span)
  }
  return before - (state.memories ?? []).length
}

function mergeMemories(state: GameState, spanDays: number) {
  const list = state.memories ?? []
  const cutoff = list.length - KEEP_RECENT
  // 收集正被轉變軌道引用的催化記憶 ID，絕不合併換掉其 ID
  const catalystIds = new Set<string>()
  for (const rel of Object.values(state.relationships ?? {})) {
    for (const mid of rel.bond?.transition?.catalystMemoryIds ?? []) catalystIds.add(mid)
  }
  const groups = new Map<string, { bucket: number; items: Memory[] }>()
  list.forEach((m, i) => {
    if (i >= cutoff || m.pinned || m.indelible || m.faded || m.importance !== 1) return
    if (catalystIds.has(m.id)) return
    const tag = m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag
    // 背叛記憶絕不與普通日常合併，避免跨角色污染
    if (tag === 'betrayal') return
    const bucket = Math.floor((m.time.day - 1) / spanDays)
    const partyKey = [...new Set(m.participants.filter((id) => id !== 'pc'))].sort().join(',')
    const key = `${bucket}|${partyKey}`
    const g = groups.get(key)
    if (g) g.items.push(m)
    else groups.set(key, { bucket, items: [m] })
  })
  const removed = new Set<string>()
  const merged: Memory[] = []
  for (const [, { bucket, items: ms }] of groups) {
    if (ms.length < 2) continue
    for (const m of ms) removed.add(m.id)
    const counts = new Map<string, number>()
    const tagCounts = new Map<BondMemoryTag, number>()
    for (const m of ms) {
      counts.set(m.location, (counts.get(m.location) ?? 0) + 1)
      const t = m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag
      if (t !== 'betrayal') tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
    }
    const location = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0]
    const dominantTag: BondMemoryTag =
      [...tagCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'meet'
    const days = spanDays === 1 ? `第 ${ms[0]!.time.day} 天` : `第 ${bucket * spanDays + 1}～${(bucket + 1) * spanDays} 天`
    let summary = `${days}的日常：${ms.map((m) => m.summary.replace(/。$/, '')).join('；')}。`
    if (summary.length > MERGED_SUMMARY_CHARS) summary = `${summary.slice(0, MERGED_SUMMARY_CHARS - 1)}…`
    merged.push({
      id: `m-merged-${spanDays}-${bucket}-${ms[0]!.id}`,
      time: { ...ms[0]!.time },
      location,
      participants: [...new Set(ms.flatMap((m) => m.participants))],
      summary,
      importance: 1,
      bondTag: dominantTag,
      merged: ms.reduce((n, m) => n + (m.merged ?? 1), 0),
    })
  }
  if (!merged.length) return
  const kept = list.filter((m) => !removed.has(m.id))
  state.memories = [...kept, ...merged].sort((a, b) => a.time.day - b.time.day || (a.time.hour ?? 0) - (b.time.hour ?? 0) || (a.time.minute ?? 0) - (b.time.minute ?? 0))
}

// ---- AI 提議的人際關係文字 ----

/** 接受提議：寫入「與主角的關係」 */
export function acceptSuggestion(state: GameState, id: string, text?: string) {
  const s = state.suggestions?.find((x) => x.id === id)
  if (!s) throw new Error('沒有這個提議')
  const rel = relationsOf(state)[s.npc]
  if (rel) rel.toPlayer = (text ?? s.text).trim() || rel.toPlayer
  state.suggestions = (state.suggestions ?? []).filter((x) => x.id !== id)
}

export function rejectSuggestion(state: GameState, id: string) {
  state.suggestions = (state.suggestions ?? []).filter((x) => x.id !== id)
}

/** 加入提議（只接受已有條目的角色，同一角色只保留最新一筆） */
export function addSuggestions(state: GameState, updates: { id: string; to_player: string }[], report?: string) {
  for (const u of updates) {
    const rel = relationsOf(state)[u.id]
    const text = u.to_player.trim().slice(0, 120)
    if (!rel || !text || text === rel.toPlayer) continue
    state.suggestions = (state.suggestions ?? []).filter((x) => x.npc !== u.id)
    state.suggestions.push({ id: `s-${report ?? 'x'}-${u.id}`, npc: u.id, text, ...(report ? { report } : {}) })
  }
}

// ---- 檢索 ----

function dayDistance(a: GameTime, b: GameTime): number {
  return Math.abs(a.day - b.day)
}

/**
 * 依參與人、地點、時間挑出相關條目：
 * - 人際關係：查詢的參與人（主角除外）。
 * - 記憶：分數 = 3 × 共同參與人數 + 2 × 同一地點 + 重要程度 + 時間接近度，釘選的記憶優先；
 *   取前幾名後依時間排序。
 */
export function selectContext(state: GameState, q: ContextQuery): ContextResult {
  const rels = relationsOf(state)
  const people = q.participants.filter((id) => id !== 'pc')
  const relationships = people.map((id) => rels[id]).filter((r): r is Relationship => !!r)

  const now = q.time ?? state.time
  const scored = (state.memories ?? [])
    .filter((m) => !m.faded && (m.report === undefined || m.report !== q.excludeReport))
    .map((m) => {
      const shared = m.participants.filter((p) => p !== 'pc' && people.includes(p)).length
      const sameLocation = q.location !== undefined && m.location === q.location
      const days = dayDistance(m.time, now)
      const recency = days <= 3 ? 1.5 : days <= 10 ? 0.75 : 0
      const score = (m.pinned ? 10 : 0) + 3 * shared + (sameLocation ? 2 : 0) + m.importance + recency
      return { m, score, relevant: m.pinned || shared > 0 || sameLocation }
    })
    .filter((x) => x.relevant)
    .sort((a, b) => b.score - a.score)
    .slice(0, q.maxMemories ?? MAX_MEMORIES)
    .map((x) => x.m)
    .sort((a, b) => a.time.day - b.time.day || (a.time.hour ?? 0) - (b.time.hour ?? 0))

  return { relationships, memories: scored }
}

/** 報告對應的檢索條件 */
export function queryForReport(state: GameState, report: Report): ContextQuery {
  return {
    participants: participantsOf(state, report),
    location: report.location.at,
    time: report.time.start,
    excludeReport: report.report_id,
  }
}

// ---- 給 AI 的文字 ----

/** 人的名字：主角、認識的人、隊員、存檔裡的 NPC、固定 NPC，都找不到就回傳 id */
export function nameOf(state: GameState, id: string): string {
  if (id === 'pc') return state.party.find((m) => m.isPlayer)?.name ?? '主角'
  return relationsOf(state)[id]?.name ?? state.party.find((m) => m.id === id)?.name
    ?? state.npcs?.[id]?.name ?? npcs.find((n) => n.id === id)?.name ?? id
}

function timeText(t: GameTime): string {
  return `第 ${t.day} 天 ${String(t.hour ?? 0).padStart(2, '0')}:${String(t.minute ?? 0).padStart(2, '0')}`
}

/** 不在隊伍裡的 NPC 的身分（類型、職業、標籤） */
function identityOf(state: GameState, id: string): string {
  if (state.party.some((m) => m.id === id)) return ''
  const rec = state.npcs?.[id] ?? npcs.find((n) => n.id === id)
  return rec ? npcIdentity(rec) : ''
}

function genderOf(state: GameState, id: string): string {
  const g = state.npcs?.[id]?.gender ?? npcs.find((n) => n.id === id)?.gender
  if (!g) return ''
  // 歡愉的惡作劇改過性別：以前的記憶照新的性別理解
  return state.npcs?.[id]?.genderSwap ? `${genderName(g)}；性別因為歡愉的惡作劇改過，以前的記憶以這個為準` : genderName(g)
}

/** 上次見面之後的近況（npcLife.ts，最近兩則；重逢時 AI 會知道他這段時間做了什麼） */
function recentNews(state: GameState, r: Relationship): string {
  const seen = r.lastSeen?.time.day ?? 0
  const list = newsOf(state, r.id).filter((n) => n.day >= seen).slice(-2)
  return list.length ? `  近況（上次見面之後）：${list.map((n) => `第 ${n.day} 天 ${newsText(n)}`).join('；')}` : ''
}

export function formatContext(state: GameState, ctx: ContextResult, includeWorldNews = true): string {
  const parts: string[] = []
  const nobilityLine = formatNobilityPromptContext(state)
  if (nobilityLine && (state.nobility?.byFaction && Object.keys(state.nobility.byFaction).length > 0 || (state.worldFame?.score ?? 0) >= 15)) {
    parts.push(`<reputation_and_nobility>\n${nobilityLine}\n</reputation_and_nobility>`)
  }
  if (includeWorldNews) {
    const worldNewsLine = formatWorldNewsPromptContext(state, { locationId: state.location, maxChars: 120 })
    if (worldNewsLine) {
      parts.push(`<world_news>\n${worldNewsLine}\n</world_news>`)
    }
  }
  if (ctx.relationships.length) {
    const lines = ctx.relationships.map((r) => {
      const others = Object.entries(r.toOthers).map(([id, text]) => `${nameOf(state, id)}：${text}`)
      const bond = ensureBondState(state, r.id) ?? r.bond
      const meta = bond ? BOND_TYPE_META[bond.type] : undefined
      const pastLine =
        bond && bond.pastBonds.length
          ? `  過往淵源：曾為${bond.pastBonds.map((b) => BOND_TYPE_META[b].label).join('、')}`
          : ''
      const transitionLine = bond?.transition
        ? (() => {
            const fromLabel = BOND_TYPE_META[bond.transition.from].label
            const toLabel = BOND_TYPE_META[bond.transition.to].label
            const pct = Math.min(100, Math.round((bond.transition.progress / Math.max(1, bond.transition.required)) * 100))
            const ceremony = bond.transition.awaitingCeremony ? '；情意已滿，待長休夜話或當面表白定情' : ''
            return `  關係轉變中：正從「${fromLabel}」走向「${toLabel}」（進度 ${pct}%${ceremony}）`
          })()
        : ''
      return [
        `- ${r.name}${genderOf(state, r.id) ? `（${genderOf(state, r.id)}）` : ''}｜親密度 ${r.affinity}（${affinityStage(r.affinity)}）｜id: ${r.id}`,
        identityOf(state, r.id) && `  身分：${identityOf(state, r.id)}`,
        appearanceOf(r.id, r.appearance) && `  外貌：${appearanceOf(r.id, r.appearance)}`,
        r.personality && `  性格：${r.personality}`,
        `  與主角：${r.toPlayer}`,
        bond && meta && `  對方眼中關係：${meta.label}（穩固度 ${bond.solidity}/100，成因：${bond.causeTag}）`,
        pastLine,
        transitionLine,
        bond?.innerView && `  內心看法：${bond.innerView}`,
        // 主僕關係（bondStyle.ts）：名義上的主僕實際上怎麼相處
        bondPromptLine(state, r.id) && `  ${bondPromptLine(state, r.id)}`,
        others.length ? `  與他人：${others.join('；')}` : '',
        recentNews(state, r),
      ].filter(Boolean).join('\n')
    })
    // 有不是名實相符的主僕關係時，提醒關係不會改變性格
    const bond = ctx.relationships.some((r) => bondPromptLine(state, r.id)) ? `\n${bondPersonalityRule()}` : ''
    parts.push(`<relationships>\n${lines.join('\n')}${bond}\n</relationships>`)
  }
  if (ctx.memories.length) {
    const lines = ctx.memories.map((m) => {
      const where = m.scene ?? locationById(m.location).name
      const who = m.participants.map((id) => nameOf(state, id)).join('、')
      return `- ${timeText(m.time)}｜${where}｜${who}｜${m.summary}`
    })
    parts.push(`<memories>\n${lines.join('\n')}\n</memories>`)
  }
  return parts.join('\n\n')
}

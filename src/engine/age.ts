// 主角與 NPC 動態年齡成長系統（與 120 天/年 正式曆法連動）：
// - 普通主角與隨機 NPC：每滿 120 天（1 年）自動長 1 歲。
// - 特殊角色（具名 NPC，data/world/npcs.json）：
//   1. 未接觸／未結識主角前：年齡完全凍結於初始年齡（防止遊戲後期初次見面年齡過大）。
//   2. 結識主角後：
//      - 若該角色沒有專屬特殊任務：自結識當日起，每滿 120 天正常長 1 歲；
//      - 若該角色有專屬特殊任務：需完成該角色的專屬特殊任務後，才自完成當日起開始隨時間長歲。

import { yearLengthOf } from './calendar'
import { contentRevision, namedNpcById, stories, type NpcDef } from './data'
import type { Character, GameState, NpcRecord } from './types'

export type AgingStatus = 'aging' | 'locked_unmet' | 'locked_quest' | 'paused'

export interface AgeEvaluation {
  age: number
  baseAge: number
  status: AgingStatus
  ageStartDay?: number
  pendingStories: string[]
  yearLengthDays: number
}

/** 當前存檔是否開啟「人物隨時間增長年齡」（預設開啟；設定中關閉時全員年齡保持不變） */
export function isCharacterAgingEnabled(state: Pick<GameState, 'options'> | undefined | null): boolean {
  return state?.options?.characterAging !== false
}

const EXCLUDED_GLOBAL_STORIES = new Set(['deprived_prologue'])

let storyMapRev = -1
let storyByNpcCache = new Map<string, string[]>()

/** 建立「特殊角色 id → 該角色專屬特殊任務 id 清單」快取 */
function npcStoryMap(): Map<string, string[]> {
  if (storyMapRev === contentRevision) return storyByNpcCache
  const map = new Map<string, Set<string>>()
  const link = (npcId: string | undefined, storyId: string) => {
    if (!npcId || !namedNpcById(npcId)) return
    let set = map.get(npcId)
    if (!set) {
      set = new Set()
      map.set(npcId, set)
    }
    set.add(storyId)
  }
  for (const st of stories) {
    if (!st?.id || EXCLUDED_GLOBAL_STORIES.has(st.id)) continue
    if (st.start?.kind === 'npc' && st.start.npc) link(st.start.npc, st.id)
    for (const node of st.nodes ?? []) {
      if (node.at?.where === 'npc' && node.at.npc) link(node.at.npc, st.id)
      if (node.success?.join) link(node.success.join, st.id)
    }
  }
  storyByNpcCache = new Map([...map.entries()].map(([k, s]) => [k, [...s]]))
  storyMapRev = contentRevision
  return storyByNpcCache
}

/** 查詢某位特殊角色是否綁定了角色專屬特殊任務 */
export function specialStoriesForNpc(npcId: string): string[] {
  return npcStoryMap().get(npcId) ?? []
}

/** 是否屬於「特殊角色」（具名 NPC，非程式隨機生成） */
export function isSpecialNpc(npcId: string, rec?: Pick<NpcRecord, 'generated'>): boolean {
  if (rec?.generated) return false
  return !!namedNpcById(npcId)
}

/** 穩定字串雜湊（供無明確年齡文本的 NPC 推導一致的初始年齡） */
function stableHash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const CN_NUM: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}

function parseChineseAge(raw: string): number | undefined {
  const digits = raw.match(/\d{1,3}/)
  if (digits) {
    const n = Number(digits[0])
    if (n >= 5 && n <= 900) return n
  }
  const m = raw.match(/([一二兩三四五六七八九])?十([一二兩三四五六七八九])?/)
  if (m) {
    const tens = m[1] ? (CN_NUM[m[1]] ?? 1) : 1
    const ones = m[2] ? (CN_NUM[m[2]] ?? 0) : 0
    const n = tens * 10 + ones
    if (n >= 5 && n <= 99) return n
  }
  return undefined
}

/** 從外貌描述、標籤與職業穩定推導角色初始年齡（baseAge） */
export function inferBaseAge(info: {
  id: string
  baseAge?: number
  age?: number
  appearance?: string
  tags?: string[]
  profession?: string
  isPlayer?: boolean
}): number {
  if (typeof info.baseAge === 'number' && Number.isFinite(info.baseAge) && info.baseAge >= 1) {
    return Math.floor(info.baseAge)
  }
  if (typeof info.age === 'number' && Number.isFinite(info.age) && info.age >= 1) {
    return Math.floor(info.age)
  }
  if (info.isPlayer) return 20

  const app = info.appearance ?? ''
  // 1) 明確寫出年齡數字或中文歲數（如「二十歲」「十八歲」「二十出頭」「三十多歲」「十六、七歲」）
  const explicit = app.match(/([一二兩三四五六七八九十\d]{1,4})\s*(?:多|餘|幾|出頭|上下|來|左右)?\s*歲/)
    ?? app.match(/([一二兩三四五六七八九]?十)\s*(?:出頭|上下|來歲|餘歲|多歲)/)
  if (explicit) {
    const parsed = parseChineseAge(explicit[1]!)
    if (parsed !== undefined) {
      if (/出頭/.test(explicit[0])) return parsed + 2
      if (/多/.test(explicit[0])) return parsed + 3
      return parsed
    }
  }

  const tags = info.tags ?? []
  const h = stableHash(info.id)
  if (tags.includes('child') || /孩童|幼童|小女孩|小男孩|稚童/.test(app)) return 8 + (h % 5)
  if (/少女|少年|稚氣/.test(app)) return 16 + (h % 4)
  if (/年邁|白髮蒼蒼|老者|老婦|老農|花甲|古稀/.test(app)) return 52 + (h % 14)
  if (/中年|蓄鬚|鬢角微霜|沉穩大叔/.test(app)) return 36 + (h % 10)
  if (info.profession === 'farmer' || info.profession === 'blacksmith' || info.profession === 'innkeeper') {
    return 26 + (h % 18)
  }
  return 19 + (h % 12)
}

/** 判斷特殊角色是否已經接觸過主角 */
export function hasMetPlayer(state: GameState, npcId: string, rec?: NpcRecord): boolean {
  if (rec?.metPlayerDay) return true
  if (state.relationships?.[npcId]) return true
  if (state.party.some((m) => m.id === npcId)) return true
  if ((state.campReserve ?? []).some((m) => m.id === npcId)) return true
  return false
}

/** 計算主角當前動態年齡 */
export function evaluatePlayerAge(state: GameState, pc: Character): AgeEvaluation {
  const baseAge = inferBaseAge({ id: pc.id, baseAge: pc.baseAge, age: pc.age, isPlayer: true })
  const startDay = pc.ageStartDay ?? 1
  const yearDays = yearLengthOf(state)
  if (!isCharacterAgingEnabled(state)) {
    return { age: baseAge, baseAge, status: 'paused', ageStartDay: startDay, pendingStories: [], yearLengthDays: yearDays }
  }
  const yearsPassed = Math.floor(Math.max(0, (state.time?.day ?? 1) - startDay) / yearDays)
  return {
    age: baseAge + yearsPassed,
    baseAge,
    status: 'aging',
    ageStartDay: startDay,
    pendingStories: [],
    yearLengthDays: yearDays,
  }
}

/** 評估任意 NPC（普通 NPC 或特殊角色）的當前動態年齡與鎖定狀態 */
export function evaluateNpcAge(state: GameState, npcId: string, rec?: NpcRecord | NpcDef): AgeEvaluation {
  const liveRec = (rec ?? state.npcs?.[npcId] ?? namedNpcById(npcId)) as NpcRecord | undefined
  const baseAge = inferBaseAge({
    id: npcId,
    baseAge: liveRec?.baseAge ?? liveRec?.character?.baseAge,
    age: liveRec?.age ?? liveRec?.character?.age,
    appearance: liveRec?.appearance,
    tags: liveRec?.tags,
    profession: liveRec?.profession,
  })
  const curDay = Math.max(1, state.time?.day ?? 1)
  const yearDays = yearLengthOf(state)

  if (!isCharacterAgingEnabled(state)) {
    return { age: baseAge, baseAge, status: 'paused', pendingStories: [], yearLengthDays: yearDays }
  }

  // 普通隨機生成 NPC：自起始日（預設第 1 天）起每滿 1 年自動長 1 歲
  if (!isSpecialNpc(npcId, liveRec)) {
    const startDay = liveRec?.ageStartDay ?? 1
    const yearsPassed = Math.floor(Math.max(0, curDay - startDay) / yearDays)
    return { age: baseAge + yearsPassed, baseAge, status: 'aging', ageStartDay: startDay, pendingStories: [], yearLengthDays: yearDays }
  }

  // 特殊角色規則 1：接觸主角前年齡完全不變
  const met = hasMetPlayer(state, npcId, liveRec)
  if (!met) {
    return { age: baseAge, baseAge, status: 'locked_unmet', pendingStories: specialStoriesForNpc(npcId), yearLengthDays: yearDays }
  }

  // 特殊角色規則 2：接觸主角後，若有專屬特殊任務，須全部完成後才開始長歲
  const boundStories = specialStoriesForNpc(npcId)
  const pendingStories = boundStories.filter((sid) => state.stories?.[sid]?.status !== 'completed')
  if (pendingStories.length > 0) {
    return { age: baseAge, baseAge, status: 'locked_quest', pendingStories, yearLengthDays: yearDays }
  }

  // 已接觸主角且無未完成的專屬特殊任務：自解鎖起始日（ageStartDay）起每滿 1 年正常長歲
  const startDay = liveRec?.ageStartDay ?? liveRec?.metPlayerDay ?? curDay
  const yearsPassed = Math.floor(Math.max(0, curDay - startDay) / yearDays)
  return {
    age: baseAge + yearsPassed,
    baseAge,
    status: 'aging',
    ageStartDay: startDay,
    pendingStories: [],
    yearLengthDays: yearDays,
  }
}

/** 供介面懸停提示的年齡成長狀態說明 */
export function npcAgeTooltip(ev: AgeEvaluation): string {
  if (ev.status === 'paused') return `年齡 ${ev.age} 歲（已在設定中關閉人物年齡增長）`
  if (ev.status === 'locked_unmet') return `年齡 ${ev.age} 歲（特殊角色：認識主角前年齡固定）`
  if (ev.status === 'locked_quest') return `年齡 ${ev.age} 歲（特殊角色：完成專屬特殊任務後開始隨時間長歲）`
  return `年齡 ${ev.age} 歲（每滿 ${ev.yearLengthDays} 天成長 1 歲）`
}

/** 記錄某位 NPC 初次接觸主角（在建立關係、對話、入隊時呼叫） */
export function markNpcMetPlayer(state: GameState, npcId: string): void {
  const rec = state.npcs?.[npcId]
  if (!rec) return
  const day = Math.max(1, state.time?.day ?? 1)
  if (!rec.baseAge) {
    rec.baseAge = inferBaseAge({
      id: npcId,
      baseAge: rec.baseAge ?? rec.character?.baseAge,
      age: rec.age ?? rec.character?.age,
      appearance: rec.appearance,
      tags: rec.tags,
      profession: rec.profession,
    })
  }
  if (!rec.metPlayerDay) rec.metPlayerDay = day
  syncSingleNpcAge(state, rec)
}

function syncSingleNpcAge(state: GameState, rec: NpcRecord): void {
  const curDay = Math.max(1, state.time?.day ?? 1)
  if (!rec.baseAge) {
    rec.baseAge = inferBaseAge({
      id: rec.id,
      baseAge: rec.baseAge ?? rec.character?.baseAge,
      age: rec.age ?? rec.character?.age,
      appearance: rec.appearance,
      tags: rec.tags,
      profession: rec.profession,
    })
  }
  if (!isSpecialNpc(rec.id, rec)) {
    if (!rec.ageStartDay) rec.ageStartDay = 1
  } else {
    const met = hasMetPlayer(state, rec.id, rec)
    if (met && !rec.metPlayerDay) rec.metPlayerDay = curDay
    const boundStories = specialStoriesForNpc(rec.id)
    const allStoriesDone = boundStories.every((sid) => state.stories?.[sid]?.status === 'completed')
    if (met && allStoriesDone) {
      // 首次解鎖年齡成長：以當下天數作為成長起點，確保解鎖瞬間不會突然暴增好幾歲
      if (!rec.ageStartDay) rec.ageStartDay = curDay
    } else {
      // 尚未達標前保持鎖定
      delete rec.ageStartDay
    }
  }
  const ev = evaluateNpcAge(state, rec.id, rec)
  rec.age = ev.age
  if (rec.character) {
    rec.character.baseAge = ev.baseAge
    rec.character.age = ev.age
    if (ev.ageStartDay !== undefined) rec.character.ageStartDay = ev.ageStartDay
  }
}

/** 同步全存檔主角、隊伍成員與已註冊 NPC 的動態年齡與解鎖起點（於開局、讀檔遷移、跨日、任務結算時呼叫） */
export function syncWorldAges(state: GameState): void {
  const pc = state.party.find((m) => m.isPlayer)
  if (pc) {
    if (!pc.baseAge) pc.baseAge = inferBaseAge({ id: pc.id, baseAge: pc.baseAge, age: pc.age, isPlayer: true })
    if (!pc.ageStartDay) pc.ageStartDay = 1
    pc.age = evaluatePlayerAge(state, pc).age
  }
  for (const rec of Object.values(state.npcs ?? {})) {
    syncSingleNpcAge(state, rec)
  }
  const syncMember = (m: Character) => {
    if (m.isPlayer) return
    const rec = state.npcs?.[m.id]
    if (rec) {
      m.baseAge = rec.baseAge
      m.age = rec.age
      if (rec.ageStartDay !== undefined) m.ageStartDay = rec.ageStartDay
      return
    }
    const ev = evaluateNpcAge(state, m.id)
    m.baseAge = ev.baseAge
    m.age = ev.age
    if (ev.ageStartDay !== undefined) m.ageStartDay = ev.ageStartDay
  }
  for (const m of state.party) syncMember(m)
  for (const m of state.campReserve ?? []) syncMember(m)
}

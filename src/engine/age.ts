// 主角與 NPC 動態年齡成長系統（與 120 天/年 正式曆法連動）：
// - 普通主角與隨機 NPC：每滿 120 天（1 年）自動長 1 歲。
// - 特殊角色（具名 NPC，data/world/npcs.json）：
//   1. 未接觸／未結識主角前：年齡完全凍結於初始年齡（防止遊戲後期初次見面年齡過大）。
//   2. 結識主角後：
//      - 若該角色沒有專屬特殊任務：自結識當日起，每滿 120 天正常長 1 歲；
//      - 若該角色有專屬特殊任務：需完成該角色的專屬特殊任務後，才自完成當日起開始隨時間長歲。

import { yearLengthOf } from './calendar'
import { contentRevision, namedNpcById, stories, type NpcDef, type NpcKind } from './data'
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
  零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}

/** 解析中文或阿拉伯數字年齡（支援個位、十位、百位、千位，例如「七」「二十八」「一百五十」「三百」「兩百」「120」） */
export function parseChineseAge(raw: string): number | undefined {
  const s = raw.trim()
  if (!s) return undefined
  const digits = s.match(/\d{1,4}/)
  if (digits) {
    const n = Number(digits[0])
    if (n >= 1 && n <= 9999) return n
  }
  // 支援「一千兩百五十」「一百五十」「兩百」「三百」「二十八」「十五」「七」
  const clean = s.replace(/[^零〇一二兩两三四五六七八九十百千]/g, '')
  if (!clean) return undefined
  let total = 0
  let num = 0
  let seenUnit = false
  for (const ch of clean) {
    if (ch in CN_NUM) {
      num = CN_NUM[ch]!
    } else if (ch === '千') {
      total += (num || 1) * 1000
      num = 0
      seenUnit = true
    } else if (ch === '百') {
      total += (num || 1) * 100
      num = 0
      seenUnit = true
    } else if (ch === '十') {
      total += (num || 1) * 10
      num = 0
      seenUnit = true
    }
  }
  total += num
  // 若沒有任何單位字且長度 >= 2（例如「七八」「六七」連續兩位數字），取前者（或平均）而非只取末位
  if (!seenUnit && clean.length >= 2) {
    const first = CN_NUM[clean[0]!]
    const second = CN_NUM[clean[1]!]
    if (first !== undefined && second !== undefined && Math.abs(second - first) <= 2) {
      return first
    }
  }
  if (total >= 1 && total <= 9999) return total
  return undefined
}

/** 從一段文本中提取明確年齡（含「實際 X 歲」「二十八、九歲」「七八歲」「年近五十」「一百五十歲」等） */
function extractAgeFromText(text: string): number | undefined {
  if (!text) return undefined

  // A) 優先匹配「實際／真實」標記的真實年齡（如「外表二十多歲、實際一百五十歲」「實際上已經三十多歲」）
  const actualMatch = text.match(
    /(?:實際上?|实际上?|真實|真实)(?:已經|已经|年紀|年纪|年齡|年龄|約|约|大概|大約|大约|將近|将近|快|近|有|已|逾|超|超過|超过)?\s*([一二兩两三四五六七八九十百千\d]{1,6})(?:[、,，][一二兩两三四五六七八九])?\s*(多|餘|余|幾|几|出頭|出头|上下|來|来|左右)?\s*[歲岁]/,
  )
  if (actualMatch) {
    const parsed = parseChineseAge(actualMatch[1]!)
    if (parsed !== undefined) {
      const mod = actualMatch[2] ?? ''
      if (parsed >= 100 && /多|餘|余/.test(mod)) return parsed + 20
      if (/出頭|出头/.test(mod)) return parsed + 2
      if (/多|餘|余/.test(mod)) return parsed + 3
      if (/幾|几/.test(mod)) return parsed + 4
      return parsed
    }
  }

  // B) 匹配「年近五十」「快五十歲」「將近四十歲」「不到二十歲」
  const nearMatch = text.match(/(年近|將近|将近|快|近|不到)\s*([一二兩两三四五六七八九十百千\d]{1,5})\s*[歲岁]?/)
  if (nearMatch) {
    const parsed = parseChineseAge(nearMatch[2]!)
    if (parsed !== undefined && parsed >= 10) {
      return Math.max(1, parsed - 2)
    }
  }

  // C) 一般明確歲數（支援頓號區間「二十八、九歲」「十六、七歲」「七八歲」「六七歲」「一百二十歲」「二十出頭」）
  const explicit = text.match(
    /([一二兩两三四五六七八九十百千\d]{1,6})(?:[、,，][一二兩两三四五六七八九])?\s*(多|餘|余|幾|几|出頭|出头|上下|來|来|左右)?\s*[歲岁]/,
  )
    ?? text.match(/([一二兩两三四五六七八九]?十)\s*(出頭|出头|上下|來歲|来岁|餘歲|余岁|多歲|多岁)/)
  if (explicit) {
    const parsed = parseChineseAge(explicit[1]!)
    if (parsed !== undefined) {
      const mod = explicit[2] ?? ''
      if (parsed >= 100 && /多|餘|余/.test(mod)) return parsed + 20
      if (/出頭|出头/.test(mod)) return parsed + 2
      if (/多|餘|余/.test(mod)) return parsed + 3
      if (/幾|几/.test(mod)) return parsed + 4
      return parsed
    }
  }

  return undefined
}

interface RaceAgeProfile {
  /** 成年初期起點 */
  adultMin: number
  /** 成年常見浮動跨度 */
  adultSpan: number
  /** 每升 1 級帶來的歷練歲數加成 */
  perLevel: number
  /** 等級加成上限 */
  levelCap: number
  /** 中年起點 */
  middleMin: number
  /** 年邁／長者起點 */
  elderMin: number
  /** 老年跨度 */
  elderSpan: number
}

const DEFAULT_RACE_AGE: RaceAgeProfile = {
  adultMin: 18,
  adultSpan: 13,
  perLevel: 0.9,
  levelCap: 15,
  middleMin: 35,
  elderMin: 55,
  elderSpan: 16,
}

const RACE_AGE_PROFILES: Record<string, RaceAgeProfile> = {
  human: DEFAULT_RACE_AGE,
  catfolk: { adultMin: 17, adultSpan: 12, perLevel: 0.85, levelCap: 14, middleMin: 33, elderMin: 52, elderSpan: 15 },
  centaur: { adultMin: 18, adultSpan: 13, perLevel: 0.9, levelCap: 15, middleMin: 35, elderMin: 55, elderSpan: 15 },
  hualong: { adultMin: 20, adultSpan: 16, perLevel: 1.1, levelCap: 18, middleMin: 38, elderMin: 60, elderSpan: 18 },
  linghu: { adultMin: 20, adultSpan: 16, perLevel: 1.1, levelCap: 18, middleMin: 38, elderMin: 60, elderSpan: 18 },
  yulin: { adultMin: 20, adultSpan: 16, perLevel: 1.1, levelCap: 18, middleMin: 38, elderMin: 60, elderSpan: 18 },
  demon: { adultMin: 26, adultSpan: 34, perLevel: 2.2, levelCap: 35, middleMin: 65, elderMin: 120, elderSpan: 60 },
  dwarf: { adultMin: 36, adultSpan: 44, perLevel: 2.8, levelCap: 45, middleMin: 80, elderMin: 140, elderSpan: 70 },
  elf: { adultMin: 45, adultSpan: 90, perLevel: 4.5, levelCap: 75, middleMin: 140, elderMin: 280, elderSpan: 140 },
}

function raceAgeProfile(race?: string): RaceAgeProfile {
  return (race && RACE_AGE_PROFILES[race]) || DEFAULT_RACE_AGE
}

/** 從外貌描述、背景、種族、等級、標籤與職業穩定推導角色初始年齡（baseAge） */
export function inferBaseAge(info: {
  id: string
  name?: string
  baseAge?: number
  age?: number
  appearance?: string
  background?: string
  race?: string
  level?: number
  kind?: NpcKind
  tags?: string[]
  occupation?: string
  profession?: string
  generated?: boolean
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
  const bg = info.background ?? ''
  const name = info.name ?? ''
  const occ = info.occupation ?? ''
  const tags = info.tags ?? []
  const h = stableHash(info.id)
  const prof = raceAgeProfile(info.race)

  // 1) 若外貌或背景裡同時包含「實際／真實 X 歲」，優先採用真實年齡（例如「外表二十多歲、實際一百五十歲」）
  const actualInAll = /(?:實際上?|实际上?|真實|真实)/.test(app)
    ? extractAgeFromText(app)
    : /(?:實際上?|实际上?|真實|真实)/.test(bg)
      ? extractAgeFromText(bg)
      : undefined
  if (actualInAll !== undefined) return actualInAll

  // 2) 若外貌寫的是「外表約／看起來／外表像 X 歲」，代表僅為視覺外表年齡，優先採用背景中的真實年齡（如希爾薇「外表約二十歲」但背景「一百八十歲」）
  const appIsVisualOnly = /(?:外表|看起來|看起来|看似)[^，。；;\n]{0,8}[一二兩两三四五六七八九十百千\d]{1,6}[^，。；;\n]{0,4}(?:歲|岁|出頭|出头|上下)/.test(app)
  if (!info.generated && appIsVisualOnly) {
    const fromBg = extractAgeFromText(bg)
    if (fromBg !== undefined) return fromBg
  }

  // 3) 外貌文本中明確寫出歲數（非隨機生成 NPC 或外貌本身帶歲數時直接採用）
  const fromApp = extractAgeFromText(app)
  if (fromApp !== undefined) return fromApp

  // 4) 具名 NPC 的背景文本中若明確寫出歲數（如「一百八十歲」「三十八歲」）
  if (!info.generated) {
    const fromBg = extractAgeFromText(bg)
    if (fromBg !== undefined) return fromBg
  }

  // 4) 孩童標籤／描述
  if (tags.includes('child') || /孩童|幼童|小女孩|小男孩|稚童|男童|女童/.test(app)) {
    return 7 + (h % 5)
  }

  // 5) 少年／少女描述
  if (/少女|少年|稚氣/.test(app)) {
    if (info.race === 'elf') return 26 + (h % 14)
    if (info.race === 'dwarf') return 24 + (h % 12)
    return 16 + (h % 4)
  }

  // 6) 年邁／老人／長輩描述與稱謂
  const elderText = `${app} ${name} ${occ}`
  if (/年邁|白髮蒼蒼|老者|老婦|老農|花甲|古稀|老人|老婆婆|老爺爺|老頭|老翁|老將|年長|上了年紀|年紀很大|老矮人|老精靈|老玉璘|嬤嬤|婆婆|太爺|大主教|教宗/.test(elderText)) {
    return prof.elderMin + (h % prof.elderSpan)
  }

  // 7) 中年／壯年／資深首長描述與稱謂
  if (/中年|蓄鬚|鬢角微霜|沉穩大叔|壯年|大叔|大嬸|絡腮鬍|老江湖|執政|總匠|將軍|宰相|老鴇/.test(elderText)) {
    return prof.middleMin + (h % 12)
  }

  // 8) 隨機生成的普通冒險者與居民：依種族壽命、等級歷練、標籤與職業穩定推導
  if (info.generated) {
    const lv = Math.max(1, info.level ?? 1)
    const lvBonus = info.kind === 'adventurer'
      ? Math.min(prof.levelCap, Math.round((lv - 1) * prof.perLevel))
      : Math.min(Math.round(prof.levelCap * 0.4), Math.round((lv - 1) * prof.perLevel * 0.4))

    // 奴隸／娼館從業者偏年輕
    if (tags.includes('slave') || tags.includes('prostitute')) {
      const youngSpan = Math.max(8, Math.round(prof.adultSpan * 0.7))
      return Math.max(17, prof.adultMin - 1 + (h % youngSpan) + Math.round(lvBonus * 0.4))
    }

    // 資深駐守職業（掌櫃、鐵匠、農民、旅店、老鴇、貴族）偏成熟
    const matureProf = info.profession === 'farmer'
      || info.profession === 'blacksmith'
      || info.profession === 'innkeeper'
      || info.profession === 'madam'
      || info.profession === 'noble'
      || info.profession === 'keeper'
      || tags.includes('noble')
      || /掌櫃|老闆|店主|老鴇|鐵匠|藥劑師/.test(occ)
    if (matureProf) {
      const matOffset = Math.round((prof.middleMin - prof.adultMin) * 0.45)
      return prof.adultMin + matOffset + (h % Math.max(12, prof.adultSpan + 5)) + Math.round(lvBonus * 0.5)
    }

    // 守衛／士兵
    if (tags.includes('guard') || tags.includes('soldier') || info.profession === 'guard') {
      return prof.adultMin + 2 + (h % Math.max(14, prof.adultSpan + 4)) + Math.round(lvBonus * 0.6)
    }

    // 一般冒險者與普通居民
    return prof.adultMin + (h % prof.adultSpan) + lvBonus
  }

  // 9) 非隨機具名 NPC 的最後兜底（尊重種族壽命與職業）
  if (info.profession === 'farmer' || info.profession === 'blacksmith' || info.profession === 'innkeeper') {
    return prof.adultMin + 8 + (h % 18)
  }
  const lv = Math.max(1, info.level ?? 1)
  const lvBonus = Math.min(prof.levelCap, Math.round((lv - 1) * prof.perLevel * 0.5))
  return prof.adultMin + 1 + (h % prof.adultSpan) + lvBonus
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

/** 統一由 NpcRecord／NpcDef 推導角色初始年齡 */
function inferRecBaseAge(npcId: string, liveRec?: Partial<NpcRecord> | NpcDef): number {
  const rec = liveRec as Partial<NpcRecord> | undefined
  return inferBaseAge({
    id: npcId,
    name: rec?.name,
    baseAge: rec?.baseAge ?? rec?.character?.baseAge,
    age: rec?.age ?? rec?.character?.age,
    appearance: rec?.appearance,
    background: rec?.background,
    race: rec?.race,
    level: rec?.level,
    kind: rec?.kind,
    tags: rec?.tags,
    occupation: rec?.occupation,
    profession: rec?.profession,
    generated: rec?.generated,
  })
}

/** 評估任意 NPC（普通 NPC 或特殊角色）的當前動態年齡與鎖定狀態 */
export function evaluateNpcAge(state: GameState, npcId: string, rec?: NpcRecord | NpcDef): AgeEvaluation {
  const liveRec = (rec ?? state.npcs?.[npcId] ?? namedNpcById(npcId)) as NpcRecord | undefined
  const baseAge = inferRecBaseAge(npcId, liveRec)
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
    rec.baseAge = inferRecBaseAge(npcId, rec)
  }
  if (!rec.metPlayerDay) rec.metPlayerDay = day
  syncSingleNpcAge(state, rec)
}

function syncSingleNpcAge(state: GameState, rec: NpcRecord): void {
  const curDay = Math.max(1, state.time?.day ?? 1)
  if (!rec.baseAge) {
    rec.baseAge = inferRecBaseAge(rec.id, rec)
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

export const MIN_EDITABLE_AGE = 1
export const MAX_EDITABLE_AGE = 9999

/**
 * 玩家手動修改指定 NPC 的年齡（僅作用於當前存檔，絕不改動靜態 namedNpcs 定義）：
 * - 立即將當前顯示年齡更新為指定歲數；
 * - 若該 NPC 正處於隨時間長歲狀態，會將 baseAge 設為新歲數並以「當天」為新的長歲起點，
 *   之後每滿 1 年（120/240/360 天）繼續由新歲數自然長大；
 * - 若該 NPC 目前處於鎖定或暫停長歲狀態，則更新 baseAge，待日後解鎖時再由新歲數起算；
 * - 同步更新隊伍與營地後勤中的同角色實例。
 */
export function setNpcAge(state: GameState, npcId: string, newAge: number): AgeEvaluation {
  if (!Number.isFinite(newAge)) throw new Error('請輸入有效的年齡數字')
  const age = Math.max(MIN_EDITABLE_AGE, Math.min(MAX_EDITABLE_AGE, Math.round(newAge)))
  let rec = state.npcs?.[npcId]
  if (!rec) {
    const def = namedNpcById(npcId)
    if (!def) throw new Error('找不到該角色')
    rec = JSON.parse(JSON.stringify(def)) as NpcRecord
    ;(state.npcs ??= {})[npcId] = rec
  }
  const curDay = Math.max(1, state.time?.day ?? 1)
  rec.baseAge = age
  rec.age = age
  // 判定目前是否處於「隨時間長歲」狀態：若是，把起點重設為當日，避免立刻加上過去已流逝的年數
  const preEval = evaluateNpcAge(state, npcId, { ...rec, ageStartDay: curDay })
  if (preEval.status === 'aging') {
    rec.ageStartDay = curDay
  } else {
    delete rec.ageStartDay
  }
  const ev = evaluateNpcAge(state, npcId, rec)
  rec.age = ev.age
  if (rec.character) {
    rec.character.baseAge = ev.baseAge
    rec.character.age = ev.age
    if (ev.ageStartDay !== undefined) rec.character.ageStartDay = ev.ageStartDay
    else delete rec.character.ageStartDay
  }
  const syncMember = (m: Character) => {
    if (m.id !== npcId || m.isPlayer) return
    m.baseAge = ev.baseAge
    m.age = ev.age
    if (ev.ageStartDay !== undefined) m.ageStartDay = ev.ageStartDay
    else delete m.ageStartDay
  }
  for (const m of state.party) syncMember(m)
  for (const m of state.campReserve ?? []) syncMember(m)
  return ev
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

// NPC 登錄與生成。
//
// 遊戲中登場的 NPC 都放在 GameState.npcs：data/world/npcs.json 的具名角色第一次離隊時複製進來，
// 酒館候選人、其他隊伍、奴隸市場的角色則由程式生成（名字、外貌、性格可再交給 AI 潤飾）。
// NPC 不在隊伍時，角色資料（等級、經驗、能力）保存在 NpcRecord.character，再次入隊時沿用。

import { inferBaseAge } from './age'
import { npcPerksOf, perksOf } from './perks'
import { createNpc, lifeTier } from './character'
import { COSTUME_SHOPS,
  attributeRules, className, combatClasses, contentRevision, findLocation, NONCOMBAT_CLASS, npcClassIds, npcClassWeight, companionRules, GENDER_IDS, isCustomShopId, locationById, npcPool, namedNpcById, npcs as namedNpcs, npcTags, perkDef, progression, slaveryRules, tagDef,
  type Haunt, type NpcKind, type NpcStage,
} from './data'
import { Rng } from './rng'
import { rollLook } from './traits'
import { condMet } from './storyFlags'
import { isNight } from './light'
import type { Character, GameState, NpcRecord } from './types'

export interface NpcSpec {
  id?: string
  name?: string
  gender?: string
  race?: string
  class?: string
  level?: number
  personality?: string
  appearance?: string
  faction?: string
  background?: string
  location?: string
  /** 普通人沒有職業（class 為空字串），改用 occupation 描述 */
  kind?: NpcKind
  tags?: string[]
  occupation?: string
  haunts?: Haunt[]
  spot?: string
}

export function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** 輕量劇情旗標指紋：內聯 FNV-1a 避免對每個鍵值重複呼叫子函數與分配臨時字串 */
export function flagsSignature(flags: Record<string, unknown> | undefined): number {
  if (!flags) return 0
  let h = 2166136261
  for (const k in flags) {
    const v = flags[k]
    if (v === undefined || v === false || v === 0 || v === '') continue
    for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619)
    h = Math.imul(h ^ 61, 16777619)
    if (typeof v === 'number') {
      h = Math.imul(h ^ (v | 0), 16777619)
    } else if (typeof v === 'string') {
      for (let i = 0; i < v.length; i++) h = Math.imul(h ^ v.charCodeAt(i), 16777619)
    } else if (v === true) {
      h = Math.imul(h ^ 1, 16777619)
    }
  }
  return h >>> 0
}

interface PlacementSyncMemo {
  state: GameState
  def: NpcRecord
  flagsSig: number
  night: boolean
  rev: number
  stage: number | undefined
  fixed: NpcRecord['fixed']
  requires: NpcRecord['requires']
}
const placementSyncMemo = new WeakMap<NpcRecord, PlacementSyncMemo>()

/** 清除單一 NPC 殘留的城內移動與跨城旅程狀態（入隊、離隊、寄放、同居、死亡、劇情階段搬家時呼叫） */
export function clearNpcMotion(state: GameState, id: string): void {
  if (state.npcMovement && id in state.npcMovement) delete state.npcMovement[id]
  if (state.npcJourneys && id in state.npcJourneys) delete state.npcJourneys[id]
}

/** 批次熱路徑用：呼叫端已算好 flagsSig / night / rev，同一幀內查詢多個具名 NPC 零重複掃描 flags 與零 JSON.stringify */
export function npcRecordFast(
  state: GameState,
  id: string,
  flagsSig: number,
  night: boolean,
  rev: number,
): NpcRecord | undefined {
  let stored = state.npcs?.[id]
  const def = namedNpcById(id)
  if (!def) return stored
  if (stored) {
    const memo = placementSyncMemo.get(stored)
    if (
      memo
      && memo.state === state
      && memo.def === def
      && memo.flagsSig === flagsSig
      && memo.night === night
      && memo.rev === rev
      && stored.stage === memo.stage
      && stored.fixed === memo.fixed
      && stored.requires === memo.requires
    ) {
      return stored
    }
  }
  // 依劇情旗標改變出沒：有一組成立時，複製進存檔再改（同一個角色，關係與記憶延續）
  const stage = activeStage(state, def)
  if (!stored && stage !== undefined) stored = registerNpc(state, JSON.parse(JSON.stringify(def)) as NpcRecord)
  // 固定 NPC 登場後會複製進存檔；出現的條件與出沒的地方跟著內容頁籤的設定走
  if (stored) {
    syncPlacement(state, stored, def, stage)
    placementSyncMemo.set(stored, {
      state,
      def,
      flagsSig,
      night,
      rev,
      stage: stored.stage,
      fixed: stored.fixed,
      requires: stored.requires,
    })
  }
  return stored ?? def
}

export function npcRecord(state: GameState, id: string): NpcRecord | undefined {
  const def = namedNpcById(id)
  if (!def) return state.npcs?.[id]
  return npcRecordFast(state, id, flagsSignature(state.flags), isNight(state.time), contentRevision())
}

/** 只讀取得具名 NPC 套用當前階段後的有效紀錄（不把未登場角色寫入 state.npcs，供人際「所在」等純查詢使用） */
export function effectiveNpcRecord(state: GameState, id: string): NpcRecord | undefined {
  const stored = state.npcs?.[id]
  if (stored) return npcRecord(state, id)
  const def = namedNpcById(id)
  if (!def) return undefined
  const stage = activeStage(state, def)
  if (stage === undefined) return def
  const st = def.stages?.[stage]
  if (!st) return def
  const copy = clone(def)
  const pureTextStage = !st.fixed && !st.haunts?.length && st.location === def.location
  copy.location = st.location
  copy.fixed = pureTextStage ? def.fixed : st.fixed
  copy.haunts = pureTextStage ? (def.haunts?.length ? def.haunts : undefined) : (st.haunts?.length ? st.haunts : undefined)
  copy.stage = stage
  for (const k of IDENTITY) {
    if (st[k] !== undefined) (copy as unknown as Record<string, unknown>)[k] = clone(st[k])
  }
  return copy
}

/** 交給 AI 與形象圖的外貌：接上固定 NPC 的成人向外貌（跟著內容頁籤的設定走，不存進存檔） */
export function appearanceOf(id: string, appearance?: string): string {
  const extra = namedNpcById(id)?.adult_appearance
  return [appearance, extra].filter(Boolean).join('')
}

/** 第一組條件成立的「依劇情旗標改變出沒」 */
export function activeStage(state: GameState, def: Pick<NpcRecord, 'stages'>): number | undefined {
  const i = (def.stages ?? []).findIndex((st) => condMet(state, st.requires) && (!st.hours || (st.hours === 'night') === isNight(state.time)))
  return i >= 0 ? i : undefined
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

const IDENTITY = ['name', 'background', 'personality', 'tags'] as const

/** 階段的身分改變（名字、背景、性格、標籤）：有寫的用階段的，沒寫的用預設的；同步到人際關係與隊伍裡的角色 */
/**
 * 欄位真的變了才寫：存檔是畫面的反應式資料，每次都換成新的物件會讓讀它的畫面不停重算
 * （npcRecord 在畫面的 computed 裡也會呼叫）
 */
function put(obj: object, key: string, value: unknown) {
  const o = obj as Record<string, unknown>
  if (value === undefined) {
    if (key in o) delete o[key]
    return
  }
  const cur = o[key]
  if (cur === value) return
  if (typeof value !== 'object' || value === null) {
    o[key] = value
    return
  }
  if (typeof cur !== 'object' || cur === null || JSON.stringify(cur) !== JSON.stringify(value)) {
    o[key] = clone(value)
  }
}

function syncIdentity(state: GameState, rec: NpcRecord, def: NpcRecord, st: NpcStage | undefined) {
  const staged = !!st && IDENTITY.some((k) => st[k] !== undefined)
  if (!staged && !rec.stagedIdentity) return
  for (const k of IDENTITY) put(rec, k, (staged ? st![k] : undefined) ?? def[k])
  put(rec, 'stagedIdentity', staged ? true : undefined)
  const rel = state.relationships?.[rec.id]
  if (rel) {
    put(rel, 'name', rec.name)
    if (rec.personality) put(rel, 'personality', rec.personality)
  }
  for (const c of [state.party.find((m) => m.id === rec.id), rec.character]) {
    if (!c) continue
    put(c, 'name', rec.name)
    put(c, 'background', rec.background || undefined)
  }
}

function syncPlacement(state: GameState, rec: NpcRecord, def: NpcRecord, stage: number | undefined) {
  put(rec, 'requires', def.requires)
  put(rec, 'landmark', def.landmark)
  const prevStage = rec.stage
  const prevLocation = rec.location
  const prevFixed = JSON.stringify(rec.fixed)
  const st = stage !== undefined ? def.stages?.[stage] : undefined
  syncIdentity(state, rec, def, st)
  if (st) {
    // 純文案／身分階段（未指定新 fixed 與 haunts 且仍留原城）：保留原本的 fixed／haunts，不清空地標與日常出沒
    const pureTextStage = !st.fixed && !st.haunts?.length && st.location === def.location
    put(rec, 'location', st.location)
    put(rec, 'fixed', pureTextStage ? def.fixed : st.fixed)
    put(rec, 'haunts', pureTextStage ? (def.haunts?.length ? def.haunts : undefined) : (st.haunts?.length ? st.haunts : undefined))
    put(rec, 'stage', stage)
  } else {
    if (rec.stage !== undefined) {
      // 條件不再成立：回到原本的設定
      put(rec, 'location', def.location)
      put(rec, 'haunts', def.haunts?.length ? def.haunts : undefined)
      delete rec.stage
    }
    put(rec, 'fixed', def.fixed)
  }
  // 階段切換造成地點或固定站位改變時，清除舊城／舊時段殘留的 npcMovement 與 npcJourneys，避免角色鎖死舊城消失
  if (rec.stage !== prevStage || rec.location !== prevLocation || JSON.stringify(rec.fixed) !== prevFixed) {
    clearNpcMotion(state, rec.id)
  }
}

export function registerNpc(state: GameState, rec: NpcRecord): NpcRecord {
  ;(state.npcs ??= {})[rec.id] = rec
  return rec
}

/** 雇傭要價 = (a + b × 等級 + c × 等級²)，再乘上浮動 */
export function askingPrice(level: number, rng?: Rng): number {
  const { a, b, c } = companionRules.tavern.asking
  const base = a + b * level + c * level * level
  const v = companionRules.tavern.asking_variance
  const factor = rng ? 1 - v + rng.next() * 2 * v : 1
  return Math.max(10, Math.round((base * factor) / 5) * 5)
}

/** 奴隸價格：依世界書的層級與種族區間（見 data/rules/slavery.json）。 */
/** lewdMult：指標與色情技能讓身價變高（lewd.ts 的 slaveValueMult） */
export function slavePrice(c: { race: string; class: string; level: number }, marketMult = 1, rng?: Rng, lewdMult = 1): number {
  const p = slaveryRules.prices_cc
  const tier = lifeTier(c.level)
  const group = p.race_group[c.race] ?? 'human'
  const table = p[String(Math.min(tier, 3)) as '1' | '2' | '3'][group]
  const range = tierLevels(Math.min(tier, 3))
  const t = range[1] > range[0] ? (Math.min(c.level, range[1]) - range[0]) / (range[1] - range[0]) : 0
  let price = table[0] + (table[1] - table[0]) * t
  if (tier > 3) price *= p.beyond_tier3_mult ** (tier - 3)
  price *= (p.race_mult[c.race] ?? 1) * (p.class_mult[c.class] ?? 1) * marketMult
  if (rng) price *= 1 - p.variance + rng.next() * 2 * p.variance
  price *= lewdMult
  return Math.max(100, Math.round(price / 10) * 10)
}

function tierLevels(tier: number): [number, number] {
  const levels: Record<number, [number, number]> = { 1: [1, 4], 2: [5, 8], 3: [9, 12] }
  return levels[tier] ?? [1, 4]
}

/**
 * 隨機生成的 NPC 抽職業：照職業的 npc_weight（世界管理可以調，0 = 不會抽到）。
 * 權重都一樣時直接平均抽（和以前的結果一樣，不多擲骰）。
 */
/** 隨機生成的 NPC 抽職業：照出現權重，有給地區時再乘上職業的地區倍率 */
export function pickNpcClass(rng: Rng, region?: string): string {
  const ids = npcClassIds()
  if (!ids.length) return Object.keys(combatClasses)[0] ?? 'fighter'
  const ws = ids.map((id) => npcClassWeight(id, region))
  if (ws.every((w) => w <= 0)) return rng.pick(ids)
  if (ws.every((w) => w === ws[0])) return rng.pick(ids)
  return weightedPick(rng, Object.fromEntries(ids.map((k, i) => [k, ws[i]!])))
}

function weightedPick(rng: Rng, weights: Record<string, number>): string {
  const entries = Object.entries(weights).filter(([, w]) => w > 0)
  const total = entries.reduce((s, [, w]) => s + w, 0)
  let r = rng.next() * total
  for (const [k, w] of entries) {
    r -= w
    if (r < 0) return k
  }
  return entries[entries.length - 1]![0]
}

export { weightedPick }

/** 各地區生成 NPC 的種族比例 */
function raceWeights(location: string): Record<string, number> {
  const loc = locationById(location)
  if (loc.races) return Object.fromEntries(Object.entries(loc.races).filter(([r]) => attributeRules.races[r]))
  const region = loc.region
  const base: Record<string, number> = { human: 6, catfolk: 2, dwarf: 2, demon: 1, elf: 1, yulin: 1 }
  if (region === 'south') Object.assign(base, { demon: 6, human: 3 })
  if (region === 'north') Object.assign(base, { dwarf: 6 })
  if (region === 'forest') Object.assign(base, { elf: 5 })
  if (region === 'east_sea') Object.assign(base, { yulin: 4 })
  if (region === 'west') Object.assign(base, { catfolk: 5 })
  // 炎華之地（地點都寫了 races，這裡是沒寫的地方的預設）：南域是化龍族，西北的靈狐族已經大多融入大燁
  if (region === 'yanhua_south') Object.assign(base, { hualong: 30, linghu: 3, human: 2, catfolk: 0, dwarf: 0, demon: 0, elf: 0, yulin: 1 })
  // 炎華北原（媞丹）：人馬族
  if (region === 'yanhua_north') Object.assign(base, { centaur: 30, hualong: 2, linghu: 1, human: 1, catfolk: 0, dwarf: 0, demon: 0, elf: 0, yulin: 0 })
  return Object.fromEntries(Object.entries(base).filter(([r]) => attributeRules.races[r]))
}

/** 批次生成共用的已用名字集合與前綴編號計數器（讓萬人建世維持 O(N)）。 */
export interface NpcGenBatch {
  usedNames: Set<string>
  nextId: Map<string, number>
}

export function createNpcGenBatch(state: GameState): NpcGenBatch {
  return {
    usedNames: usedNames(state),
    nextId: new Map(),
  }
}

/** 已經用過的名字：登錄過的 NPC、具名 NPC、隊伍 */
function usedNames(state: GameState): Set<string> {
  const out = new Set<string>()
  for (const n of Object.values(state.npcs ?? {})) out.add(n.name)
  for (const n of namedNpcs) out.add(n.name)
  for (const m of state.party) out.add(m.name)
  return out
}

function newNpcId(state: GameState, prefix: string, batch?: NpcGenBatch): string {
  const taken = state.npcs ?? {}
  let n = batch?.nextId.get(prefix) ?? (Object.keys(taken).length + 1)
  while (taken[`${prefix}_${n}`]) n++
  batch?.nextId.set(prefix, n + 1)
  return `${prefix}_${n}`
}

/** 生成一位 NPC 並登錄。spec 沒指定的欄位隨機決定；普通人沒有職業。 */
/** 有性別的職業稱呼依性別換成對應的（公主／王子、修女／修士……；npc_tags.json 的 gendered_occupations） */
export function occupationFor(occupation: string, gender: string | undefined): string {
  const rows = npcTags.gendered_occupations ?? []
  const pick = (r: { female: string; male: string; neutral: string }) =>
    gender === 'female' || gender === 'ts' || gender === 'futa' ? r.female : gender === 'male' || gender === 'femboy' ? r.male : r.neutral
  const row = rows.find((r) => r.female === occupation || r.male === occupation || r.neutral === occupation)
  if (row) return pick(row)
  // 結尾是清單裡的稱呼（主人家的「某某的妻子」、「見習女僕」）：換掉結尾，比對最長的那個
  let best: { row: (typeof rows)[number]; end: string } | undefined
  for (const r of rows) {
    for (const end of [r.female, r.male, r.neutral]) {
      if (end && occupation.length > end.length && occupation.endsWith(end) && (!best || end.length > best.end.length)) best = { row: r, end }
    }
  }
  return best ? occupation.slice(0, -best.end.length) + pick(best.row) : occupation
}

export function generateNpc(state: GameState, rng: Rng, spec: NpcSpec = {}, prefix = 'gen', batch?: NpcGenBatch): NpcRecord {
  const location = spec.location ?? state.location
  const kind: NpcKind = spec.kind ?? 'adventurer'
  const race = spec.race && attributeRules.races[spec.race] ? spec.race : weightedPick(rng, raceWeights(location))
  const cls = kind === 'commoner' ? '' : spec.class && combatClasses[spec.class] ? spec.class : pickNpcClass(rng, findLocation(location)?.region)
  const level = Math.max(1, Math.min(progression.level.max, Math.round(spec.level ?? 1)))
  const gender = spec.gender && GENDER_IDS.includes(spec.gender)
    ? spec.gender
    : weightedPick(rng, Object.fromEntries(GENDER_IDS.map((g) => [g, npcPool.genders[g]!.weight])))
  const tags = spec.tags ?? []
  const outfits = kind === 'commoner'
    ? tags.map((t) => npcPool.commoner_outfits[t]).find(Boolean) ?? npcPool.commoner_outfits.default!
    : npcPool.outfits
  // 名字、外貌（多部位）、性格（多象限）：至少一項來自種族或血統，見 traits.ts
  const used = batch ? batch.usedNames : usedNames(state)
  const look = rollLook(rng, { race, gender, kind, location, used, outfit: rng.pick(outfits) })
  const finalName = spec.name?.trim() || look.name
  batch?.usedNames.add(finalName)
  const id = spec.id ?? newNpcId(state, prefix, batch)
  const finalAppearance = spec.appearance?.trim() || look.appearance
  const finalOccupation = spec.occupation ? occupationFor(spec.occupation, gender) : undefined
  const initAge = inferBaseAge({
    id,
    name: finalName,
    appearance: finalAppearance,
    background: spec.background,
    race,
    level,
    kind,
    tags,
    occupation: finalOccupation,
    generated: true,
  })
  const curDay = Math.max(1, state.time?.day ?? 1)
  const rec: NpcRecord = {
    id,
    name: finalName,
    gender,
    race,
    class: cls,
    level,
    location,
    hire_cc: kind === 'commoner' ? 0 : askingPrice(level, rng),
    personality: spec.personality?.trim() || look.personality,
    appearance: finalAppearance,
    baseAge: initAge,
    age: initAge,
    ageStartDay: curDay,
    ...(look.lineage ? { lineage: look.lineage } : {}),
    ...(spec.faction ? { faction: spec.faction } : {}),
    ...(spec.background ? { background: spec.background } : {}),
    kind,
    ...(tags.length ? { tags } : {}),
    ...(finalOccupation ? { occupation: finalOccupation } : {}),
    ...(spec.haunts?.length ? { haunts: spec.haunts } : {}),
    ...(spec.spot ? { spot: spec.spot } : {}),
    generated: true,
  }
  return registerNpc(state, rec)
}

/** 普通人或冒險者（舊資料沒寫時，有職業的算冒險者） */
export function npcKind(rec: Pick<NpcRecord, 'kind' | 'class'>): NpcKind {
  return rec.kind ?? (rec.class ? 'adventurer' : 'commoner')
}

/** 身分的簡稱：冒險者是職業，普通人是職業描述 */
export function npcTitle(rec: Pick<NpcRecord, 'kind' | 'class' | 'occupation' | 'tags'>): string {
  if (npcKind(rec) === 'adventurer') return className(rec.class)
  return rec.occupation ?? tagDef(rec.tags?.[0] ?? '')?.name ?? '平民'
}

/** 給 AI 的身分說明：類型、職業或職業描述、標籤 */
export function npcIdentity(rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'occupation' | 'tags' | 'lineage' | 'perks' | 'race' | 'character'>): string {
  const kind = npcKind(rec) === 'adventurer' ? '冒險者' : '普通人'
  const tags = (rec.tags ?? []).map((t) => tagDef(t)).filter(Boolean).map((t) => `${t!.name}（${t!.ai_hint}）`)
  // 特質：同行過的用角色資料（可能學了新的），否則依 NPC 資料
  const perks = (rec.character ? perksOf(rec.character) : perksOf({ perks: npcPerksOf(rec), race: rec.race })).map((p) => `${p.flaw ? '缺陷' : '特質'}【${p.name}】${p.desc}`)
  return [`${kind}・${npcTitle(rec)}`, ...(rec.lineage ? [`出身：${rec.lineage}`] : []), ...tags, ...perks].join('；')
}

/** 取得 NPC 的角色資料：之前同行過就沿用，否則依等級生成。 */
/** 這座城的公會職員（受訓的親密度門檻、公會的談判對象）的 id */
export function guildClerkId(location: string): string {
  return `clerk_${location}`
}

/** 只查既有公會職員；舊檔缺人不在遊戲中生成。 */
export function ensureGuildClerk(state: GameState, location = state.location): string | undefined {
  const id = guildClerkId(location)
  if (npcRecord(state, id)) return id
  const legacy = `clerk_${location}_guild`
  if (npcRecord(state, legacy)) return legacy
  return Object.values(state.npcs ?? {})
    .filter((r) => r.location === location && !r.dead && !state.party.some((p) => p.id === r.id) && (r.id.startsWith('clerk_') || r.spot === 'guild'))
    .sort((a, b) => a.id.localeCompare(b.id))[0]?.id
}

export function characterFor(state: GameState, rec: NpcRecord): Character {
  if (rec.character) return JSON.parse(JSON.stringify(rec.character)) as Character
  // 普通人沒有職業：入隊時用「無法戰鬥」
  return createNpc({ ...rec, class: rec.class || NONCOMBAT_CLASS }, new Rng(hashString(rec.id)))
}

/** 找出 NPC 的 id（依名字或別名比對），供 AI 回傳的名字對應 */
export function findNpcByName(state: GameState, name: string): string | undefined {
  const n = name.trim()
  for (const r of Object.values(state.relationships ?? {})) {
    if (r.name === n || r.aliases?.includes(n)) return r.id
  }
  return state.party.find((m) => m.name === n)?.id
}

const SHOP_SPOT: Record<string, string> = {
  general: 'shop',
  temple: 'temple',
  tavern: 'tavern',
  smithy: 'smithy',
  tailor: 'tailor',
  jeweler: 'jeweler',
  magic: 'magic',
  informant: 'informant',
  wanderer: 'merchant',
  adult_shop: 'adult_shop',
  inn: 'inn',
  brothel: 'brothel',
  bathhouse: 'bathhouse',
  bank: 'bank',
  stable: 'stable',
  tattoo: 'tattoo',
  carver: 'carver',
  apothecary: 'apothecary',
  bakery: 'bakery',
  butcher: 'butcher',
  cobbler: 'cobbler',
  stall: 'stall',
  ...Object.fromEntries(COSTUME_SHOPS.map((k) => [k, k])),
}

/** NPC 平常待的設施：店主在自己的店、公會職員在公會，冒險者與知情人在酒館。 */
export function npcSpot(rec: NpcRecord): string | undefined {
  if (rec.spot) return rec.spot
  // 擔任店主的固定 NPC：在自己的店
  if (rec.keeper) return SHOP_SPOT[rec.keeper] ?? (isCustomShopId(rec.keeper) ? rec.keeper : 'shop')
  // 生成的店主：keeper_<地點>_<店種>（自建的店種是 shop_xxx）
  const keeper = /^keeper_.+?_(shop_[a-z0-9]+|[a-z]+)$/.exec(rec.id)
  if (keeper) return SHOP_SPOT[keeper[1]!] ?? (isCustomShopId(keeper[1]!) ? keeper[1] : 'shop')
  if (rec.id.startsWith('clerk_')) return 'guild'
  if (/^(tav|pty|gen|inf)_/.test(rec.id) || !!namedNpcById(rec.id)) return 'tavern'
  return undefined
}

/**
 * 正在線索事件裡登場、等主角去的人（leadEvents.ts）：線索還有效時不在城裡、不擲近況，事件發生或過期之後才回來。
 */
export function inLeadEvent(state: GameState, id: string): boolean {
  const day = state.time.day
  for (const pool of Object.values(state.leadPools ?? {})) {
    for (const l of pool.leads) {
      if (l.status === 'active' && (l.until === undefined || day <= l.until) && l.cast?.includes(id)) return true
    }
  }
  return false
}

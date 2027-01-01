// 隨機人物生成引擎（Unified Persistent NPC Generator）
//
// 職責：
// 1. 供開局建世批次生成全大陸居民（O(N) 共享命名池與編號計數器）。
// 2. 供事件／劇情按需生成新角色時，補齊完整身分、標籤、活躍地點（haunts）與名冊歸屬，
//    使其一經誕生就納入真實世界的持久日程、出入口行走與跨城遷徙體系，不會成為憑空出現又消失的工具人。

import {
  findLocation, geography, locationById, npcClassWeight, npcTags, population, subclassRules, tagsExclusive,
  type Haunt, type Location, type NpcKind,
} from './data'
import { pickWeightedSubclass } from './subclasses'
import { zonesOf, type Zone } from './grid'
import {
  createNpcGenBatch, generateNpc, occupationFor, pickNpcClass, weightedPick,
  type NpcGenBatch, type NpcSpec,
} from './npcs'
import type { Rng } from './rng'
import { lineageJobs } from './traits'
import type { GameState, NpcRecord } from './types'

export { createNpcGenBatch, type NpcGenBatch }

const round = (n: number) => Math.round(n * 100) / 100

const neighborCache = new Map<string, string[]>()
function neighborsOf(locId: string): string[] {
  let list = neighborCache.get(locId)
  if (!list) {
    list = geography.routes.flatMap((r) => (r.a === locId ? [r.b] : r.b === locId ? [r.a] : []))
    neighborCache.set(locId, list)
  }
  return list
}

function isSettlementId(locId: string): boolean {
  const loc = findLocation(locId)
  return !!loc && loc.type !== 'dungeon'
}

/**
 * 查詢某個聚落周邊（優先 1 跳直連，其次 2–3 跳鄰近城鎮可達，最後同區域）可供冒險者前往的地下城清單。
 * 讓沒有 1 跳直連地下城的大城市（如王都索瑞爾、河谷鎮、灰燼港、熔爐城等）的冒險者也能穩定前往附近地下城探險。
 */
export function nearbyDungeonsFor(
  locId: string,
  allowed: (loc: Location) => boolean = (loc) => !loc.requires && !loc.park,
  maxHops = 3,
): string[] {
  const visited = new Set<string>([locId])
  let frontier: string[] = [locId]
  const found: string[] = []
  const seenFound = new Set<string>()
  for (let hop = 1; hop <= maxHops && frontier.length; hop++) {
    const nextFrontier: string[] = []
    for (const cur of frontier) {
      for (const nb of neighborsOf(cur)) {
        if (visited.has(nb)) continue
        visited.add(nb)
        const loc = findLocation(nb)
        if (!loc) continue
        if (loc.type === 'dungeon') {
          if (allowed(loc) && !seenFound.has(nb)) {
            seenFound.add(nb)
            found.push(nb)
          }
        } else {
          nextFrontier.push(nb)
        }
      }
    }
    // 只要在當前跳數找到最近的可達地下城就停手（不稀釋原本 1 跳已有地下城城鎮的活躍權重）
    if (found.length >= 1) break
    frontier = nextFrontier
  }
  if (!found.length) {
    const origin = findLocation(locId)
    if (origin) {
      for (const loc of geography.locations) {
        if (loc.type === 'dungeon' && loc.region === origin.region && allowed(loc)) found.push(loc.id)
      }
    }
  }
  return found
}

const dungeonSettlementCache = new Map<string, string[]>()

/**
 * 查詢會派遣冒險者前來探索這座地下城的周邊各大聚落（1 跳直連聚落優先，再補 2–3 跳鄰近大城）。
 */
export function nearbySettlementsForDungeon(dungeonId: string, maxSettlements = 4): string[] {
  const cached = dungeonSettlementCache.get(dungeonId)
  if (cached) return cached
  const visited = new Set<string>([dungeonId])
  let frontier: string[] = [dungeonId]
  const out: string[] = []
  const seen = new Set<string>()
  for (let hop = 1; hop <= 3 && frontier.length && out.length < maxSettlements; hop++) {
    const nextFrontier: string[] = []
    for (const cur of frontier) {
      for (const nb of neighborsOf(cur)) {
        if (visited.has(nb)) continue
        visited.add(nb)
        const loc = findLocation(nb)
        if (!loc) continue
        if (loc.type !== 'dungeon') {
          if (!seen.has(nb)) {
            seen.add(nb)
            out.push(nb)
          }
          nextFrontier.push(nb)
        } else {
          nextFrontier.push(nb)
        }
      }
    }
    frontier = nextFrontier
  }
  if (!out.length) {
    const dLoc = findLocation(dungeonId)
    if (dLoc) {
      for (const loc of geography.locations) {
        if (loc.type !== 'dungeon' && loc.region === dLoc.region) {
          out.push(loc.id)
          if (out.length >= maxSettlements) break
        }
      }
    }
  }
  const res = out.slice(0, maxSettlements)
  dungeonSettlementCache.set(dungeonId, res)
  return res
}

/**
 * 依聚落類型、可用區域與職業抽選標籤：
 * 普通人抽一個主要標籤；冒險者各標籤獨立擲機率（乘上職業倍率）；最後可疊加額外標籤（如旅人）。
 */
export function pickNpcTags(rng: Rng, kind: NpcKind, loc: Location, cls?: string): string[] {
  const locZones = zonesOf(loc)
  const usable = Object.entries(npcTags.tags)
    .filter(([, t]) => t.kinds.includes(kind) && (!t.location_types || t.location_types.includes(loc.type)))
    .filter(([, t]) => !t.requires_zone || locZones.includes(t.requires_zone as Zone))
  const tags: string[] = []
  if (kind === 'commoner') {
    const weights = Object.fromEntries(usable.map(([id, t]) => [id, t.commoner_weight ?? 0]))
    if (Object.keys(weights).length) tags.push(weightedPick(rng, weights))
  } else {
    for (const [id, t] of usable) {
      const chance = Math.min(1, (t.adventurer_chance ?? 0) * (cls ? t.class_mult?.[cls] ?? 1 : 1))
      if (chance && rng.next() < chance && !tags.some((x) => tagsExclusive(x, id))) tags.push(id)
    }
  }
  for (const [id, t] of usable) {
    if (tags.length && !tags.includes(id) && t.extra_chance && rng.next() < t.extra_chance && !tags.some((x) => tagsExclusive(x, id))) {
      tags.push(id)
    }
  }
  return tags
}

/** 依身分、標籤與聚落拓撲建立持久活躍地點（本城區域＋鄰近聚落＋冒險者鄰近地下城）。 */
export function buildNpcHaunts(rng: Rng, kind: NpcKind, tags: string[], loc: Location): Haunt[] {
  const kindDef = npcTags.kinds[kind]
  const weights: Record<string, number> = { ...kindDef.zone_weights }
  for (const t of tags) Object.assign(weights, npcTags.tags[t]?.zone_weights ?? {})

  const available = zonesOf(loc)
  const home: Record<string, number> = {}
  for (const [zone, w] of Object.entries(weights)) {
    if (zone === 'dungeon' || w <= 0) continue
    const z = available.includes(zone as Zone) ? zone : 'town'
    home[z] = (home[z] ?? 0) + w
  }
  const haunts: Haunt[] = Object.entries(home).map(([zone, weight]) => ({ location: loc.id, zone, weight: round(weight) }))

  const near = neighborsOf(loc.id).filter(isSettlementId)
  const twoSteps = [...new Set([...near, ...near.flatMap(neighborsOf)])].filter((id) => id !== loc.id && isSettlementId(id))
  const extra = tags.reduce((n, t) => {
    const r = npcTags.tags[t]?.haunt_extra
    return Math.max(n, r ? rng.int(r[0], r[1]) : 0)
  }, 0)
  if (extra > 0 && twoSteps.length) {
    const range = tags.map((t) => npcTags.tags[t]?.haunt_extra_weight).find(Boolean) ?? [0.3, 0.6]
    const pool = [...twoSteps]
    for (let i = 0; i < extra && pool.length; i++) {
      const id = pool.splice(rng.int(0, pool.length - 1), 1)[0]!
      haunts.push({ location: id, zone: 'town', weight: round(range[0] + rng.next() * (range[1] - range[0])) })
    }
  } else if (near.length) {
    haunts.push({ location: rng.pick(near), zone: 'town', weight: npcTags.neighbor_weight })
  }

  const dungeonWeight = weights.dungeon ?? 0
  const dungeons = nearbyDungeonsFor(loc.id)
  if (kind === 'adventurer' && dungeonWeight > 0 && dungeons.length) {
    const [lo, hi] = kindDef.dungeon_haunts ?? [1, 1]
    const pool = [...dungeons]
    for (let i = rng.int(lo, hi); i > 0 && pool.length; i--) {
      const id = pool.splice(rng.int(0, pool.length - 1), 1)[0]!
      haunts.push({ location: id, zone: 'dungeon', weight: dungeonWeight })
    }
  }
  return haunts
}

function applyLineageJobs(rng: Rng, rec: NpcRecord, loc: Location): void {
  const jobs = lineageJobs(rec.race, rec.lineage)
  if (!jobs || rng.next() >= jobs.chance) return
  if (rec.kind === 'adventurer') {
    const classes = (jobs.classes ?? []).filter((c) => npcClassWeight(c) > 0)
    if (classes.length) rec.class = rng.pick(classes)
    return
  }
  const locZones = zonesOf(loc)
  const usable = (jobs.tags ?? []).filter((t) => {
    const def = npcTags.tags[t]
    return def && def.kinds.includes('commoner') && (!def.location_types || def.location_types.includes(loc.type)) && (!def.requires_zone || locZones.includes(def.requires_zone as Zone))
  })
  if (usable.length) {
    rec.tags = [rng.pick(usable)]
    rec.haunts = buildNpcHaunts(rng, 'commoner', rec.tags, loc)
  }
  if (jobs.occupations?.length) rec.occupation = occupationFor(rng.pick(jobs.occupations), rec.gender)
}

export interface WorldNpcGenOptions extends Omit<NpcSpec, 'location'> {
  location?: string | Location
  levelCap?: number
  prefix?: string
  batch?: NpcGenBatch
  /** 是否納入該聚落名冊（預設 true；僅對已有 roster 的聚落追加，不重造整份名冊）。 */
  joinRoster?: boolean
  /** 娼館從業者專用預設 */
  brothelWorker?: boolean
}

function resolveSettlementLocation(state: GameState, loc?: string | Location): Location {
  if (loc && typeof loc !== 'string') return loc
  const id = loc ?? state.location
  const found = findLocation(id)
  if (found && found.type !== 'dungeon') return found
  // 地下城或未知地點：優先取鄰近聚落作為歸屬地
  const near = neighborsOf(id).find(isSettlementId)
  if (near) return locationById(near)
  const fallback = geography.locations.find((l) => l.type !== 'dungeon')
  if (!fallback) throw new Error(`no settlement location for ${id}`)
  return fallback
}

/**
 * 統一隨機人物生成入口：
 * 生成具備完整種族、姓名、性格外貌、標籤、職業與活躍地點（haunts）的持久 NPC。
 */
export function generateWorldNpc(state: GameState, rng: Rng, opts: WorldNpcGenOptions = {}): NpcRecord {
  const loc = resolveSettlementLocation(state, opts.location)
  const kind: NpcKind = opts.brothelWorker ? 'commoner' : (opts.kind ?? 'adventurer')

  let cls = opts.class
  if (kind === 'adventurer' && !cls) cls = pickNpcClass(rng, loc.region)

  const tags = opts.brothelWorker
    ? ['prostitute']
    : (opts.tags ? [...opts.tags] : pickNpcTags(rng, kind, loc, cls))

  let level = opts.level
  if (level === undefined) {
    if (kind === 'adventurer') {
      const [lo, hi] = population.adventurer_level[loc.type] ?? [1, 5]
      level = Math.min(rng.int(lo, hi), rng.int(lo, hi))
    } else {
      const [lo, hi] = npcTags.kinds.commoner.level ?? [1, 3]
      level = rng.int(lo, hi)
    }
  }
  if (opts.levelCap !== undefined) level = Math.min(level, Math.max(1, opts.levelCap))

  let occupation = opts.occupation
  if (kind === 'commoner' && !occupation) {
    if (opts.brothelWorker) {
      occupation = rng.pick(npcTags.tags.prostitute?.occupations ?? ['娼妓'])
    } else {
      const local = population.local_occupations?.[loc.id]
      const tagOccs = tags.flatMap((t) => npcTags.tags[t]?.occupations ?? [])
      occupation = local?.list.length && rng.next() < local.chance
        ? rng.pick(local.list)
        : tagOccs.length ? rng.pick(tagOccs) : undefined
    }
  }

  // 具明確固定職位（spot）的 NPC 不強加 haunts；一般居民與事件人物一律配齊 haunts 以接入日常行動
  const haunts = opts.haunts?.length
    ? opts.haunts
    : (opts.spot ? undefined : buildNpcHaunts(rng, kind, tags, loc))

  const prefix = opts.prefix ?? (kind === 'adventurer' ? 'adv' : 'cmn')
  const rec = generateNpc(state, rng, {
    ...(opts.id ? { id: opts.id } : {}),
    ...(opts.name ? { name: opts.name } : {}),
    ...(opts.race ? { race: opts.race } : {}),
    ...(opts.gender ? { gender: opts.gender } : {}),
    ...(cls ? { class: cls } : {}),
    ...(opts.personality ? { personality: opts.personality } : {}),
    ...(opts.appearance ? { appearance: opts.appearance } : {}),
    ...(opts.background ? { background: opts.background } : {}),
    ...(opts.spot ? { spot: opts.spot } : {}),
    kind,
    tags,
    level,
    location: loc.id,
    ...(haunts?.length ? { haunts } : {}),
    ...(kind === 'commoner' && occupation ? { occupation } : {}),
    ...(opts.faction ? { faction: opts.faction } : (loc.faction && (kind === 'commoner' || opts.brothelWorker) ? { faction: loc.faction } : {})),
  }, prefix, opts.batch)

  if (!opts.brothelWorker && !opts.tags && !opts.class && !opts.occupation) {
    applyLineageJobs(rng, rec, loc)
  }

  // Lv.3+ 戰鬥冒險者 NPC 於生成期即穩定配發 5E 衍生子職業（實體化 createNpc 時亦會同步授予里程碑技能）
  if (rec.kind === 'adventurer' && rec.class && rec.level >= subclassRules.unlock_level && !rec.subclass) {
    const picked = pickWeightedSubclass(rec.class, rng, rec.id)
    if (picked) rec.subclass = picked.id
  }

  if (opts.joinRoster !== false) {
    const roster = state.rosters?.[loc.id]
    if (roster && !roster.members.includes(rec.id)) roster.members.push(rec.id)
  }

  return rec
}

/**
 * 事件按需生成入口：
 * 當劇情／線索事件確實需要一名新人物時呼叫；生成後立即成為具備完整 haunts 與名冊歸屬的持久居民，
 * 事件結束後留在世界中照常依日程與實際出入口行動、跨城遷徙，不會被憑空刪除。
 */
export function generateEventNpc(state: GameState, rng: Rng, opts: WorldNpcGenOptions = {}): NpcRecord {
  return generateWorldNpc(state, rng, {
    prefix: opts.prefix ?? 'evt',
    joinRoster: true,
    ...opts,
  })
}

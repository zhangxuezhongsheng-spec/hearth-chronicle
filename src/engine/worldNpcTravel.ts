// 3D 大世界跨城旅行 NPC 視覺化與「官道偶遇」引擎：
// 1. worldNpcTravelers(state)：將 state.npcJourneys 轉為大世界 3D 地圖與 HUD 渲染用的即時旅人列表（精確對應官道起迄點與進度）。
// 2. seedWorldNpcJourneys(state)：大世界展開或玩家啟程時，讓「非玩家當前城鎮」中原本就有多城 haunts 的真實跨城角色自然踏上官道，讓整片大陸的道路都活起來。
// 3. rollWorldNpcMeeting(state, ...)：當玩家在大世界官道上與跨城旅行的 NPC 交會／同行時，按 25%~30% 機率觸發「官道偶遇」事件，可選擇上前攀談進入局部現場或揮手擦肩而過。

import { geography, isSettlement, locationById, npcs as namedNpcs } from './data'
import { resolveCharSpriteId } from '@/components/ui/charSprites'
import { advanceNpcJourney, npcJourneyPosition, startNpcJourney } from './npcJourney'
import { hashString, npcRecord, npcTitle } from './npcs'
import { Rng } from './rng'
import { locationOpen } from './storyFlags'
import type { GameState, NpcRecord, RoadNpcMeeting } from './types'

/** 大世界官道上遇見熟人時觸發偶遇事件的機率（30%） */
export const WORLD_NPC_KNOWN_CHANCE = 0.30
/** 大世界官道上遇見陌生跨城旅人時觸發偶遇事件的機率（25%） */
export const WORLD_NPC_STRANGER_CHANCE = 0.25
/** 同路段判定為「相遇／擦肩」的進度距離閾值 */
export const WORLD_NPC_MEET_RADIUS = 0.36
/** 3D 大世界地圖同屏最多渲染的跨城 NPC 旅人數量（兼顧熱鬧度與流暢度） */
export const MAX_WORLD_VISIBLE_TRAVELERS = 28

const NAMED_ID_SET = new Set(namedNpcs.map((n) => n.id))

export interface WorldNpcTraveler {
  id: string
  name: string
  title: string
  level: number
  known: boolean
  isNamed: boolean
  spriteId: string
  race: string
  classId: string
  gender?: string
  fromId: string
  toId: string
  mode: string
  /** 當前這一段路（fromId -> toId）上的進度 [0, 1] */
  progress: number
  originId: string
  originName: string
  destinationId: string
  destinationName: string
  remainingDays: number
  waitingAtGate: boolean
}

function locNameSafe(id: string): string {
  const found = geography.locations.find((l) => l.id === id)
  if (found) return found.name
  try {
    return locationById(id).name
  } catch {
    return id
  }
}

/** 該城鎮是否具備可通行的官道城門（用於非當前城的跨城起迄驗證） */
function defaultGateArea(locId: string): string {
  return `${locId}/gate`
}

/**
 * 讓非玩家當前城鎮中、原本就設定有多城 haunts 的真實角色自然踏上大世界官道（不干擾玩家當前城的實體步行與門檢）。
 * 僅在現有在途人數不足時補齊少量正在遠行的角色，保持大世界各條官道生機勃勃。
 */
export function seedWorldNpcJourneys(state: GameState, targetMin = 12): number {
  if (!state?.time) return 0
  const journeys = (state.npcJourneys ??= {})
  const existing = Object.keys(journeys).length
  if (existing >= targetMin) return 0

  const inParty = new Set(state.party.map((m) => m.id))
  const day = state.time.day
  const absDay = day + ((state.time.hour ?? 9) * 60 + (state.time.minute ?? 0)) / 1440
  let added = 0

  // 候選池：優先既有存檔中已註冊的非本城 NPC 與固定具名跨城 NPC
  const seen = new Set<string>()
  const candidates: NpcRecord[] = []
  for (const rec of Object.values(state.npcs ?? {})) {
    if (!rec || seen.has(rec.id)) continue
    seen.add(rec.id)
    candidates.push(rec)
  }
  for (const def of namedNpcs) {
    if (seen.has(def.id)) continue
    seen.add(def.id)
    candidates.push(def as NpcRecord)
  }

  for (const rec of candidates) {
    if (existing + added >= targetMin) break
    if (rec.dead || rec.hostile || inParty.has(rec.id)) continue
    if (rec.staying || rec.cohabit || rec.at || rec.keeper || rec.facilityStaff || rec.spot || rec.staff || /^(keeper|clerk|staff)_/.test(rec.id)) continue
    if (rec.tags?.includes('slave')) continue
    if (journeys[rec.id] || state.npcMovement?.[rec.id]) continue
    // 不動玩家當前所在城的居民（當前城嚴格由 syncTownNpcMovement 走到城門再出發）
    if (!rec.location || rec.location === state.location) continue
    const originLoc = geography.locations.find((l) => l.id === rec.location)
    if (!originLoc || !isSettlement(originLoc) || !locationOpen(state, originLoc.id)) continue

    // 找出他 haunts 中其他可官道直達／相連的開放城鎮
    const otherTowns = (rec.haunts ?? [])
      .map((h) => h.location)
      .filter((locId, idx, arr) =>
        locId !== rec.location
        && arr.indexOf(locId) === idx
        && locationOpen(state, locId)
        && geography.locations.some((l) => l.id === locId && isSettlement(l)),
      )
    if (!otherTowns.length) continue

    // 以角色 id＋日期確定性決定今天是否正好在跨城路上
    const roll = (hashString(`${state.seed}:${rec.id}@${day}:world_seed`) % 1000) / 1000
    if (roll > 0.42) continue
    const destId = otherTowns[hashString(`${rec.id}@${day}:world_dest`) % otherTowns.length]!
    const j = startNpcJourney({
      npcId: rec.id,
      origin: rec.location,
      destination: destId,
      atGate: { location: rec.location, gate: defaultGateArea(rec.location) },
      destinationGate: defaultGateArea(destId),
      day: absDay,
    })
    if (!j || !j.legs.length) continue

    // 賦予自然的已行進進度（15%~82%），避免大家全都剛出城門擠在起點
    const initProgress = 0.15 + ((hashString(`${rec.id}@${day}:world_prog`) % 670) / 1000)
    const legDays = Math.max(0.05, j.legs[0]!.days)
    j.remainingDays = Math.max(0.02, legDays * (1 - initProgress))
    journeys[rec.id] = j
    added++
  }

  return added
}

/**
 * 取得目前全大陸正在跨城旅行中的 NPC 列表（供 3D 大世界地圖與偶遇系統共用）。
 * @param extraDays 當前格／當前分鐘內的連續虛擬經過天數（純唯讀預測，不改動存檔），讓跨城 NPC 與主角 60fps 同頻連續行軍、徹底消除整天結算瞬移！
 */
export function worldNpcTravelers(state: GameState | null | undefined, extraDays = 0): WorldNpcTraveler[] {
  if (!state?.npcJourneys) return []
  const inParty = new Set(state.party.map((m) => m.id))
  const out: WorldNpcTraveler[] = []
  const deltaDays = Number.isFinite(extraDays) && extraDays > 0 ? extraDays : 0

  for (const [id, rawJourney] of Object.entries(state.npcJourneys)) {
    if (!rawJourney || !Array.isArray(rawJourney.legs) || rawJourney.legs.length === 0) continue
    if (inParty.has(id)) continue
    const rec = npcRecord(state, id)
    if (!rec || rec.dead) continue

    const journey = deltaDays > 0
      ? advanceNpcJourney(rawJourney, rawJourney.lastDay + deltaDays)
      : rawJourney
    const jp = npcJourneyPosition(journey)
    let fromId: string
    let toId: string
    let mode: string
    let progress: number
    let waitingAtGate = false

    if (jp.kind === 'gate') {
      const lastLeg = journey.legs[journey.legs.length - 1]!
      fromId = lastLeg.from
      toId = lastLeg.to
      mode = lastLeg.mode
      progress = 0.98
      waitingAtGate = true
    } else {
      const leg = journey.legs[journey.legIndex] ?? journey.legs[0]!
      fromId = jp.from
      toId = jp.to
      mode = jp.mode
      const totalDays = Math.max(0.001, leg.days)
      progress = Math.max(0.02, Math.min(0.98, 1 - jp.remainingDays / totalDays))
    }

    const spriteId = resolveCharSpriteId({
      id: rec.id,
      role: 'npc',
      classId: rec.character?.class ?? rec.class,
      gender: rec.character?.gender ?? rec.gender,
      kind: rec.kind,
      tags: rec.tags,
      keeper: rec.keeper,
      occupation: rec.occupation,
      outfitContext: { state, outskirts: true },
    })

    out.push({
      id: rec.id,
      name: rec.name,
      title: npcTitle(rec),
      level: rec.character?.level ?? rec.level ?? 1,
      known: !!state.relationships?.[rec.id],
      isNamed: NAMED_ID_SET.has(rec.id),
      spriteId,
      race: rec.character?.race ?? rec.race,
      classId: rec.character?.class ?? rec.class ?? 'commoner',
      gender: rec.character?.gender ?? rec.gender,
      fromId,
      toId,
      mode,
      progress,
      originId: journey.origin,
      originName: locNameSafe(journey.origin),
      destinationId: journey.destination,
      destinationName: locNameSafe(journey.destination),
      remainingDays: journey.remainingDays,
      waitingAtGate,
    })
  }

  // 熟人與固定具名角色排在前面，優先保留在同屏上限內
  out.sort((a, b) =>
    Number(b.known) - Number(a.known)
    || Number(b.isNamed) - Number(a.isNamed)
    || b.level - a.level
    || a.id.localeCompare(b.id),
  )

  return out.slice(0, MAX_WORLD_VISIBLE_TRAVELERS)
}

function buildMeetingHook(rng: Rng, t: WorldNpcTraveler, direction: 'same' | 'opposite'): string {
  if (t.known) {
    return direction === 'opposite'
      ? rng.pick([
          `迎面走在前往${t.destinationName}的官道上，遠遠認出你後揚手致意，看樣子正打算找處樹蔭歇腳。`,
          `正從${t.originName}趕往${t.destinationName}，與你迎面碰個正著，嘴角帶笑地放慢了腳步。`,
        ])
      : rng.pick([
          `與你同路前往${t.destinationName}，正在前方路旁調整行囊與水壺，恰好被你們追上。`,
          `同方向沿著官道往${t.destinationName}前行，回頭看見熟面孔便停在路邊等了一會兒。`,
        ])
  }
  return direction === 'opposite'
    ? rng.pick([
        `正從${t.originName}獨自趕往${t.destinationName}，在道旁石碑邊稍作喘息，似有旅途見聞想交流。`,
        `迎面沿官道走來，背著滿噹噹的旅途行囊，看起來剛從${t.originName}啟程不久。`,
      ])
    : rng.pick([
        `與你們同路朝${t.destinationName}前進，正在路邊整理裝備，回頭朝你們友善地點了點頭。`,
        `沿著同一條官道往${t.destinationName}趕路，不妨上前打個招呼結伴聊幾句。`,
      ])
}

/**
 * 檢查玩家在官道上移動到某一格時，是否與同路段正在跨城旅行的 NPC 交會並依 25%~30% 機率觸發「官道偶遇」事件。
 * 同一趟旅途對同一位 NPC 只判定一次（記在 road.checkedNpcMeetings），避免重複煩人彈窗。
 */
export function rollWorldNpcMeeting(
  state: GameState,
  params: {
    cellIndex: number
    legFromId: string
    legToId: string
    legProgress: number
    modeName: string
    /** 測試用覆寫機率；正式遊玩省略，依熟人 30% / 陌生旅人 25% 判定 */
    chanceOverride?: number
  },
): RoadNpcMeeting | null {
  const road = state.road
  if (!road) return null
  if (road.pendingNpcMeeting) return road.pendingNpcMeeting

  const checked = new Set(road.checkedNpcMeetings ?? [])
  const travelers = worldNpcTravelers(state)

  for (const t of travelers) {
    if (checked.has(t.id)) continue
    let direction: 'same' | 'opposite' | null = null
    let npcPosOnPlayerLeg = 0

    if (t.fromId === params.legFromId && t.toId === params.legToId) {
      direction = 'same'
      npcPosOnPlayerLeg = t.progress
    } else if (t.fromId === params.legToId && t.toId === params.legFromId) {
      direction = 'opposite'
      npcPosOnPlayerLeg = 1 - t.progress
    }
    if (!direction) continue

    const dist = Math.abs(npcPosOnPlayerLeg - params.legProgress)
    if (dist > WORLD_NPC_MEET_RADIUS) continue

    // 標記本次旅途已對這位 NPC 判定過（無論是否命中都不再重複觸發）
    ;(road.checkedNpcMeetings ??= []).push(t.id)
    checked.add(t.id)

    const rng = new Rng(hashString(`${state.seed}:road_npc_meet:${road.start.day}:${road.from}:${road.to}:${t.id}:${params.cellIndex}`))
    const chance = params.chanceOverride ?? (t.known ? WORLD_NPC_KNOWN_CHANCE : WORLD_NPC_STRANGER_CHANCE)
    if (!rng.chance(chance)) continue

    const meeting: RoadNpcMeeting = {
      cellIndex: params.cellIndex,
      npcId: t.id,
      npcName: t.name,
      title: t.title,
      level: t.level,
      known: t.known,
      originId: t.originId,
      originName: t.originName,
      destinationId: t.destinationId,
      destinationName: t.destinationName,
      direction,
      modeName: params.modeName,
      meetingHook: buildMeetingHook(rng, t, direction),
    }
    road.pendingNpcMeeting = meeting
    return meeting
  }

  return null
}

// 任務指針：把「追蹤中的委託／任務」換算成地圖上的一個位置。
// 目標就在這張圖上時給出那一格（地圖會在那格掛上黃寶石）；
// 若目標在迷霧未探索區、視口外或別張圖，同時或單獨給出方位箭頭，引導玩家走向目標／跨區入口／城門。
import { questPortalCoordsInArea } from './buildingLocator'
import { landmarkDef, npcs as namedNpcs, specialMaps } from './data'
import { currentArea, effectiveKind, isRevealed, position } from './grid'
import type { Area, Cell } from './grid'
import { getTrackedNewspaperArticle } from './newspaperActions'
import { npcRecord } from './npcs'
import { peopleHere, type PresentNpc } from './population'
import { activeNodes, landmarkForSpecialMap, placeText } from './story'
import { resolveTrackedTask } from './taskTracker'
import { questSpot } from './town'
import type { GameState, Quest } from './types'

export interface ObjectivePointer {
  /** 追蹤中的委託／任務標題 */
  title: string
  /** 目標就在這張圖的這一格 */
  cell?: { x: number; y: number }
  /** 目標不在這張圖或尚未揭露於迷霧中：箭頭角度（弧度，畫面座標：0 = 右、PI/2 = 下）與提示文字 */
  arrow?: { angle: number; text: string }
}

/** 特殊地圖與長休地圖是同一個地方的兩套地圖：值 = 長休地圖的 place */
const SPECIAL_TO_CAMP: Record<string, string> = {
  sm_deprived_barracks: 'barracks',
}

/** 可以走過去的出入口 */
const EXIT_KINDS = new Set(['exit', 'gate', 'stairs_up', 'stairs_down'])

function cellAt(area: Area, x: number, y: number): Cell | undefined {
  if (x < 0 || y < 0 || x >= area.width || y >= area.height) return undefined
  return area.cells[y * area.width + x]
}

function findCell(area: Area, pred: (c: Cell, i: number) => boolean): { x: number; y: number } | undefined {
  const i = area.cells.findIndex(pred)
  return i < 0 ? undefined : { x: i % area.width, y: Math.floor(i / area.width) }
}

/** 在本區尋找設施或室外門（優先精準 kind，其次非牆體的 effectiveKind／doorKind） */
function findSpotCell(area: Area, spot: string): { x: number; y: number } | undefined {
  return (
    findCell(area, (c) => c.kind === spot) ??
    findCell(area, (c) => c.kind !== 'bldg' && effectiveKind(c) === spot)
  )
}

/** 解析 questPortalCoordsInArea 回傳的 "x,y" 集合，取離玩家最近的一道跨區出入口 */
function nearestPortalCoord(coords: Set<string>, p: { x: number; y: number }): { x: number; y: number } | undefined {
  let best: { x: number; y: number; d: number } | undefined
  for (const key of coords) {
    const [xs, ys] = key.split(',')
    const x = Number(xs)
    const y = Number(ys)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const d = Math.abs(x - p.x) + Math.abs(y - p.y)
    if (!best || d < best.d) best = { x, y, d }
  }
  return best ? { x: best.x, y: best.y } : undefined
}

/** 長休地圖的 place（camp/barracks → barracks）；不是長休地圖時回 undefined */
function campPlaceOf(area: Area): string | undefined {
  if (!area.key.startsWith('camp/')) return undefined
  return area.key.slice('camp/'.length)
}

function nearestBed(area: Area): { x: number; y: number } | undefined {
  return findCell(area, (c) => c.kind === 'bed')
}

/** 這張圖最近的一個出入口（離玩家最近，同距離取左上的） */
function nearestExit(area: Area, p: { x: number; y: number }): { x: number; y: number } | undefined {
  let best: { x: number; y: number; d: number } | undefined
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const c = area.cells[y * area.width + x]
      if (!c || !EXIT_KINDS.has(c.kind)) continue
      const d = Math.abs(x - p.x) + Math.abs(y - p.y)
      if (!best || d < best.d) best = { x, y, d }
    }
  }
  return best ? { x: best.x, y: best.y } : undefined
}

function angleTo(p: { x: number; y: number }, t: { x: number; y: number }): number {
  return Math.atan2(t.y - p.y, t.x - p.x)
}

function shortArrowLabel(text: string): string {
  const clean = text.replace(/（⭐[^）]*）/g, '').trim()
  return clean.length > 14 ? `${clean.slice(0, 14)}…` : clean
}

/** 在本城聚落內找通往特定特殊地圖（地標入口或直連通道）的格或跨區出入口 */
function specialEntranceInTown(
  state: GameState,
  area: Area,
  p: { x: number; y: number },
  specialMapId: string,
  explicitLoc?: string,
): { x: number; y: number } | undefined {
  if (area.kind !== 'settlement') return undefined
  const sm = specialMaps[specialMapId]
  const smLoc = explicitLoc ?? sm?.location
  if (smLoc && smLoc !== state.location) return undefined
  const linkKey = `sm/${specialMapId}`
  const directLink = findCell(area, (c) => c.link?.area === linkKey)
  if (directLink) return directLink
  const door = landmarkForSpecialMap(specialMapId)
  if (door && door.location === state.location) {
    const spot = findSpotCell(area, door.id)
    if (spot) return spot
    const portal = nearestPortalCoord(questPortalCoordsInArea(state, new Set([door.id]), false), p)
    if (portal) return portal
  }
  const townAreas = new Set<string>()
  for (const conn of sm?.connections ?? []) {
    if (conn.to.area.startsWith(`${state.location}/`)) townAreas.add(conn.to.area)
  }
  if (townAreas.size || sm?.connections?.length) {
    const portal = nearestPortalCoord(
      questPortalCoordsInArea(state, new Set(), false, new Set([linkKey]), townAreas),
      p,
    )
    if (portal) return portal
  }
  return undefined
}

/** 城內委託的目標格：任務點、採集點、討伐怪、地標／建築門、跨區出入口 */
function questCell(state: GameState, area: Area, p: { x: number; y: number }, q: Quest): { x: number; y: number } | undefined {
  if (q.area === 'outskirts' || q.area === 'dungeon') {
    if (area.location === q.target && (area.kind === 'wild' || area.kind === 'dungeon')) {
      return findCell(area, (c) => {
        if (c.done) return false
        if (c.kind === 'quest' && c.questId === q.id) return true
        if (q.item && c.kind === 'resource' && c.item === q.item) return true
        if (q.monster && (c.kind === 'encounter' || c.kind === 'elite') && c.group?.some(([id]) => id === q.monster)) return true
        return false
      })
    }
    if (q.area === 'outskirts' && area.kind === 'settlement' && q.target === state.location) {
      return findSpotCell(area, 'gate') ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(), true), p)
    }
    return undefined
  }
  if (area.location !== q.target) return undefined
  const spot = questSpot(q)
  const lm = spot ? landmarkDef(spot) : undefined
  if (lm && lm.at.area === area.key) return { x: lm.at.x, y: lm.at.y }
  if (!spot) return undefined
  return findSpotCell(area, spot) ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set([spot]), false), p)
}

/** 在本區或同城其他街區尋找指定活人 NPC 所在位置（共用邏輯：劇情節點與月報活人委託指針） */
function findNpcCellInTown(
  state: GameState,
  area: Area,
  p: { x: number; y: number },
  npcId: string,
  people?: PresentNpc[],
): { x: number; y: number } | undefined {
  const list = people ?? peopleHere(state)
  const hit = list.find((item) => item.rec.id === npcId)
  if (hit) return { x: hit.x, y: hit.y }
  if (area.kind !== 'settlement') return undefined
  const rec = npcRecord(state, npcId)
  const npcAreas = new Set<string>()
  const addArea = (a?: string) => {
    if (a && a.startsWith(`${state.location}/`) && a !== area.key) npcAreas.add(a)
  }
  addArea(rec?.at?.area)
  addArea(rec?.fixed?.area)
  addArea(rec?.stationAnchor?.area)
  addArea(rec?.homeArea)
  const move = state.npcMovement?.[npcId]
  addArea(move?.position.area)
  const def = namedNpcs.find((x) => x.id === npcId)
  const npcSpots = new Set<string>()
  if (def?.landmark) npcSpots.add(def.landmark)
  if (rec?.spot) npcSpots.add(rec.spot)
  if (npcAreas.size || npcSpots.size) {
    return nearestPortalCoord(questPortalCoordsInArea(state, npcSpots, false, undefined, npcAreas), p)
  }
  return undefined
}

function storyNodeCell(
  state: GameState,
  area: Area,
  p: { x: number; y: number },
  active: ReturnType<typeof activeNodes>[number],
  people?: PresentNpc[],
): { x: number; y: number } | undefined {
  const at = active.node.at
  // 1. 這張圖上已經放好的任務點格（近郊／地下城／特殊地圖／臨時地圖）
  let cell = findCell(area, (c) => c.storyNode === active.ref)
  // 2. 固定特殊地圖寫死的座標
  if (!cell && at.where === 'special' && at.special_map && area.special === at.special_map && at.x !== undefined && at.y !== undefined) {
    cell = { x: at.x, y: at.y }
  }
  // 3. 長休地圖與特殊地圖是同一個地方：目標就是床
  if (!cell && at.where === 'special' && at.special_map) {
    const campPlace = SPECIAL_TO_CAMP[at.special_map]
    if (campPlace && campPlace === campPlaceOf(area)) cell = nearestBed(area)
  }
  // 4. 在本城內尋找特殊地圖的地標入口、直連通道格或跨區入口
  if (!cell && at.where === 'special' && at.special_map) {
    cell = specialEntranceInTown(state, area, p, at.special_map, at.location)
  }
  // 5. 城內的設施／地標任務點（支援室外門 doorKind、跨街區路標與地下街地標入口）
  if (!cell && at.where === 'cell' && at.cell) {
    const lmArea = landmarkDef(at.cell)?.at.area
    if (lmArea?.startsWith('sm/') && area.key !== lmArea) {
      cell = specialEntranceInTown(state, area, p, lmArea.slice(3), at.location)
    } else if (!at.location || at.location === state.location) {
      cell = findSpotCell(area, at.cell)
      if (!cell && area.kind === 'settlement') {
        cell = nearestPortalCoord(questPortalCoordsInArea(state, new Set([at.cell]), false), p)
      }
    }
  }
  // 6. 本城近郊任務：還在城裡時指向城門（非城門街區則指向往城門的跨區入口）
  if (!cell && at.where === 'outskirts' && area.kind === 'settlement' && at.location === state.location) {
    cell = findSpotCell(area, 'gate') ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(), true), p)
  }
  // 7. 找固定 NPC 的任務點：先在本區找人，不在本區則指向同城對應街區／地標入口
  if (!cell && at.where === 'npc' && at.npc && (!at.location || at.location === state.location)) {
    cell = findNpcCellInTown(state, area, p, at.npc, people)
  }
  return cell
}

/**
 * 目前追蹤中的委託／任務在地圖上該指哪裡。
 * 有 cell＝目標就在這張圖；若該格尚未揭露於迷霧，會同時附上 arrow 指向目標方位。
 * 只有 arrow＝目標在別處，照箭頭走到出口。
 */
export function objectivePointer(state: GameState, people?: PresentNpc[]): ObjectivePointer | null {
  const tracked = resolveTrackedTask(state)
  if (!tracked) return null
  const area = currentArea(state)
  const p = position(state)
  const title = tracked.title || tracked.progress

  let cell: { x: number; y: number } | undefined
  let where = tracked.where

  if (tracked.kind === 'story') {
    const candidates = activeNodes(state).filter((n) => n.def.id === tracked.ref.id)
    // 同故事若同時有多個並行活躍節點，優先命中目標就在當前圖／本城的節點
    for (const cand of candidates) {
      const hit = storyNodeCell(state, area, p, cand, people)
      if (hit) {
        cell = hit
        where = placeText(cand.node, state)
        break
      }
    }
    if (!cell && candidates[0]) {
      where = placeText(candidates[0].node, state)
    }
  } else if (tracked.kind === 'news') {
    const newsHit = getTrackedNewspaperArticle(state)
    const b = newsHit?.article.binding
    if (b) {
      const targetLoc = 'locationId' in b ? b.locationId : undefined
      if (targetLoc && targetLoc !== state.location) {
        // 異城目標：留空 cell，交由下方箭頭分支沿城門／出口指引前往目標城鎮
      } else if (b.kind === 'guild_quest') {
        const q = (state.quests ?? []).find((x) => x.id === b.questId)
        if (q && (q.status === 'accepted' || q.status === 'ready')) {
          cell = q.status === 'ready'
            ? (findSpotCell(area, 'guild') ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(['guild']), false), p))
            : questCell(state, area, p, q)
        } else if (area.kind === 'settlement') {
          cell = findSpotCell(area, 'guild') ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(['guild']), false), p)
        }
      } else if (b.kind === 'npc_commission') {
        cell = findNpcCellInTown(state, area, p, b.giverId, people)
      } else if (b.kind === 'intel_lead') {
        cell = findCell(area, (c) => !c.done && c.intel === b.leadId)
        if (!cell && area.kind === 'settlement') {
          cell = findSpotCell(area, 'gate') ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(), true), p)
        }
      } else if (b.kind === 'market_opportunity') {
        if (area.kind === 'settlement') {
          cell =
            findSpotCell(area, 'shop')
            ?? findSpotCell(area, 'general')
            ?? findSpotCell(area, 'plaza')
            ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(['shop', 'general', 'smithy', 'alchemy']), false), p)
        }
      } else if (b.kind === 'major_event') {
        if (b.npcId) cell = findNpcCellInTown(state, area, p, b.npcId, people)
        if (!cell && area.kind === 'settlement') {
          cell =
            findSpotCell(area, 'guild')
            ?? findSpotCell(area, 'plaza')
            ?? findSpotCell(area, 'tavern')
            ?? nearestPortalCoord(questPortalCoordsInArea(state, new Set(['guild', 'tavern', 'gate']), false), p)
        }
      }
    }
  } else {
    const quest = (state.quests ?? []).find((q) => q.id === tracked.ref.id)
    if (quest) cell = questCell(state, area, p, quest)
  }

  if (cell) {
    // 目標就在這張圖上但還藏在未探索迷霧中：除了格上信標，再給一支指向目標格的方位箭頭
    if (!isRevealed(area, cell.x, cell.y) && (cell.x !== p.x || cell.y !== p.y)) {
      return {
        title,
        cell,
        arrow: {
          angle: angleTo(p, cell),
          text: `往${shortArrowLabel(title || where || '任務點')}`,
        },
      }
    }
    return { title, cell }
  }
  if (where && !cell) {
    const exit = nearestExit(area, p)
    return {
      title,
      arrow: {
        angle: exit ? angleTo(p, exit) : Math.PI / 2,
        text: exit ? `往${shortArrowLabel(where)}` : `${shortArrowLabel(where)}（世界地圖）`,
      },
    }
  }
  return { title }
}

/** 某個格子是不是目前的任務指針對象（地圖上要掛黃寶石） */
export function isPointerCell(pointer: ObjectivePointer | null, x: number, y: number): boolean {
  return !!pointer?.cell && pointer.cell.x === x && pointer.cell.y === y
}

/** 給 UI 用的檢查：這個格子的座標是否合法（避免特殊地圖寫死的座標越界） */
export function pointerCellExists(area: Area, pointer: ObjectivePointer | null): boolean {
  return !!pointer?.cell && !!cellAt(area, pointer.cell.x, pointer.cell.y)
}

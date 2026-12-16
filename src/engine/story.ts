// 特殊任務：人工編寫的任務鏈（data/rules/stories.json，內容頁籤可以編輯；說明見 docs/STORY_QUESTS.md）。
//
// - 任務從公會、固定 NPC、旅途或情報商開始；開始時設定開頭的劇情旗標。
// - 任務點依劇情旗標解鎖、依序出現：在聚落裡、站在某種設施上、某位固定 NPC 在身邊，或是近郊、地下城某一層的任務點（⭐）。
// - 任務點是劇情（直接發生）、判定（擲骰，可以描述做法交給 AI 判定）、戰鬥或選擇；結果設定或清除旗標、給效果、
//   讓固定 NPC 以「任務同行」加入或離開，也可以完成或失敗整個任務。
// - 每次推進都產生一份報告（report.story），也記在任務的經過（冒險筆記）。

import { pcWords } from './pcWords'
import { affinityStage, attrOf, mod, snapshot } from './character'
import { endpointsIn, entryOf } from './specialMaps'
import { storySpotProblem } from './specialMapMods'
import { startCombat, type CombatState } from './combat'
import { playerRank, storyMerit } from './guild'
import { RANK_ORDER } from './materialQuests'
import {
  attrName, contentRevision, landmarkDef, landmarks, locationById, npcs as namedNpcs, regionById, specialMaps, stories, storyById, type Degree, type DungeonLayerId, type StoryAffinity, type StoryCheck, type StoryCombatSpec, type StoryDef, type StoryNode, type StoryOutcome, DUNGEON_LAYER_NAME,
} from './data'
import { applyEffects, type RewardEffect } from './effects'
import { blockKeys, cellName, currentArea, currentCell, DUNGEON_LAYERS, getArea, position, reachableCellIndices, walkable, type Area, type CellKind, currentFacilityKind, effectiveKind } from './grid'
import { wearNote, wearUnfit } from './gear'
import { wearLocks } from './inventory'
import { formatMoney } from './money'
import { npcRecord, registerNpc } from './npcs'
import { joinParty, leaveParty, pcOf } from './party'
import { nearbyPeople, presentHere, TALK_RANGE, type PresentNpc } from './population'
import { buildPresetChainRewards, evaluateChainTier, questChainRewardRules } from './questChain'
import type { Rng } from './rng'
import { changeStamina } from './stamina'
import { addHours, commitReport, newReportId, withRng } from './state'
import { applyTimeJump, dayPartOk, DAY_PART_NAME, hoursUntil } from './timeOfDay'
import { addCounters, afterFrom, clampCounters, condMet, flagKey, hasFlag } from './storyFlags'
import { pcBodyAllowed, tagsAllowed } from './content'
import { characterBody } from './look'
import { applyPendingMove, queueMove } from './road'
import { completeDeprivedPrologueExit, onDragonLegendLearned } from './deprivedPrologue'
import { restEventBlock } from './rest'
import { syncStoryLoversFromFlags } from './storyRomance'
import { underworldKnown } from './underworld'
import { syncWorldAges } from './age'
import type { DynamicStoryDef, GameState, GameTime, NpcRecord, Report, StoryChainStats, StoryProgress } from './types'

export function isDynamicStory(def: StoryDef | undefined): def is DynamicStoryDef {
  return !!def && 'dynamic' in def && !!(def as DynamicStoryDef).dynamic
}

function ensureChainStats(progress: StoryProgress): StoryChainStats {
  return (progress.chainStats ??= { checksTotal: 0, checksPassed: 0, checksFailed: 0, combatsWon: 0, combatsLost: 0 })
}

export function storyDef(id: string, state?: GameState): StoryDef | undefined {
  return state?.dynamicStories?.[id] ?? storyById(id)
}

export function storyProgress(state: GameState, id: string): StoryProgress | undefined {
  return state.stories?.[id]
}

/** 任務點的參照：任務 id:任務點 id */
export function nodeRef(story: string, node: string): string {
  return `${story}:${node}`
}

function parseRef(ref: string, state?: GameState): { def: StoryDef; node: StoryNode } {
  const i = ref.lastIndexOf(':')
  const def = storyDef(ref.slice(0, i), state)
  const node = def?.nodes.find((n) => n.id === ref.slice(i + 1))
  if (!def || !node) throw new Error('找不到這個任務點')
  return { def, node }
}

/** 將生成的動態任務鏈寫入當前存檔並立刻開始 */
export function registerAndStartDynamicStory(state: GameState, def: DynamicStoryDef): Report {
  ;(state.dynamicStories ??= {})[def.id] = def
  delete state.pendingChainOffer
  const report = startStory(state, def.id)
  const prog = state.stories?.[def.id]
  if (prog) ensureChainStats(prog)
  refreshStoryMarkers(state)
  // 若第 1 環落在當前所在的地下城／近郊區域，把 ⭐ 任務點直接挪到主角腳下，免去剛觸發完事件還要滿地圖找第 1 環
  const firstNode = def.nodes[0]
  if (firstNode && (firstNode.at.where === 'dungeon' || firstNode.at.where === 'outskirts')) {
    try {
      const area = currentArea(state)
      const firstRef = nodeRef(def.id, firstNode.id)
      const existingIdx = area.cells.findIndex((c) => c.storyNode === firstRef)
      const pos = position(state)
      const hereIdx = pos.y * area.width + pos.x
      const hereCell = area.cells[hereIdx]
      if (existingIdx >= 0 && existingIdx !== hereIdx && hereCell && hereCell.kind === 'floor') {
        area.cells[existingIdx] = { kind: 'floor' }
        area.cells[hereIdx] = { kind: 'quest' as CellKind, storyNode: firstRef }
      }
    } catch { /* ignore when not positioned yet */ }
  }
  return report
}

// ---- 開始 ----

/** 建議的公會階級：和公會委託一樣，同級或更低，組隊（2 人以上）時可以高一級；沒寫時不限 */
export function storyRankOk(state: GameState, def: Pick<StoryDef, 'rank'>): boolean {
  if (!def.rank) return true
  const mine = RANK_ORDER.indexOf(playerRank(state))
  const target = RANK_ORDER.indexOf(def.rank)
  return target <= mine || (state.party.length > 1 && target === mine + 1)
}

/** 還沒開始、條件也符合（建議階級、等級、劇情旗標）。公會、固定 NPC、情報商、旅途的開頭都用這個檢查 */
export function canStart(state: GameState, def: StoryDef): boolean {
  if (state.stories?.[def.id]) return false
  if (!tagsAllowed(def.tags)) return false
  if (!pcBodyAllowed(def.start.pc_body, characterBody(pcOf(state)))) return false
  // 限定穿著有主角的種族穿不了的（人馬族穿不了一般的鞋子、內褲）：接了也做不完，不發
  if (storyWearUnfit(state, def).length) return false
  if (!storyRankOk(state, def)) return false
  if (def.start.min_level && pcOf(state).level < def.start.min_level) return false
  if (def.start.kind === 'npc' && def.start.npc && def.start.min_affinity !== undefined
    && (state.relationships?.[def.start.npc]?.affinity ?? 0) < def.start.min_affinity) return false
  // 任務要找、要同行的人已經死了：接了也做不完
  if (neededNpcs(def, { done: [] }).some((id) => npcRecord(state, id)?.dead)) return false
  return condMet(state, def.start.requires)
}

/**
 * 這裡可以接的特殊任務：公會（站在這座城的公會）、固定 NPC（在身邊）。
 * people 是畫面已經算好的「這裡的人」（peopleHere；不給時自己算）。
 * 每走一步畫面都會問一次：只檢查可能在這裡開頭的任務（站在公會時的公會任務、身邊的人的任務），不逐一檢查全部任務
 */
export function storyOffersHere(state: GameState, people?: PresentNpc[]): StoryDef[] {
  const area = currentArea(state)
  const cell = currentCell(state)
  const present = presence(state, people)
  const { guild, byNpc } = storyStarts()
  const found: { def: StoryDef; i: number }[] = []
  if (area.kind === 'settlement' && effectiveKind(cell) === 'guild') {
    for (const x of guild) if (!x.def.start.location || x.def.start.location === area.location) found.push(x)
  }
  for (const [npc, list] of byNpc) {
    if (present(npc) && npcFree(state, npc) && !npcRecord(state, npc)!.hostile) found.push(...list)
  }
  // 和以前一樣照任務的順序
  return found.sort((a, b) => a.i - b.i).map((x) => x.def).filter((def) => canStart(state, def))
}

/**
 * 任務依開頭分類（公會、固定 NPC 各有哪些，記下在任務清單裡的位置）。
 * 內容改了（contentRevision）或任務清單換了任何一筆（測試會直接改清單）才重算；開頭的設定只會經過世界設定改
 */
type StartIndex = { rev: number; list: StoryDef[]; guild: { def: StoryDef; i: number }[]; byNpc: Map<string, { def: StoryDef; i: number }[]> }
let startIndex: StartIndex | undefined
function storyStarts(): StartIndex {
  const cur = startIndex
  if (cur && cur.rev === contentRevision() && cur.list.length === stories.length && cur.list.every((d, i) => stories[i] === d)) return cur
  const guild: { def: StoryDef; i: number }[] = []
  const byNpc = new Map<string, { def: StoryDef; i: number }[]>()
  stories.forEach((def, i) => {
    const st = def.start
    if (st.kind === 'guild') guild.push({ def, i })
    else if (st.kind === 'npc' && st.npc) byNpc.set(st.npc, [...(byNpc.get(st.npc) ?? []), { def, i }])
  })
  return (startIndex = { rev: contentRevision(), list: stories.slice(), guild, byNpc })
}

/**
 * 地圖上要標出來的任務（聚落地圖的格子與人）：
 * cells 是現在有任務點的設施種類（進行中、沒暫停、條件成立的任務點寫在這座城的設施或地標上；也包括接得到公會任務時的公會），
 * npcs 是和任務有關的人（任務點是「這個人在身邊」，或現在找他就能接任務）。people 是畫面算好的這一區的人
 */
/** 特殊地圖 → 以它為內部的城內入口地標（依內容版本快取） */
let specialDoorIndex: { rev: number; map: Map<string, (typeof landmarks)[string]> } | undefined
export function landmarkForSpecialMap(specialMapId: string): (typeof landmarks)[string] | undefined {
  if (specialDoorIndex?.rev !== contentRevision()) {
    const map = new Map<string, (typeof landmarks)[string]>()
    for (const lm of Object.values(landmarks)) {
      if (lm.interior) map.set(lm.interior, lm)
    }
    specialDoorIndex = { rev: contentRevision(), map }
  }
  return specialDoorIndex.map.get(specialMapId)
}

export function storyMarks(
  state: GameState,
  people: { rec: { id: string } }[] = [],
): { cells: Set<string>; npcs: Set<string>; locations: Set<string>; specialLinks: Set<string>; specialAreas: Set<string> } {
  const cells = new Set<string>()
  const npcs = new Set<string>()
  // 近郊、地下城、官道、臨時地圖、特殊地圖這些任務點沒有格子可以標，
  // 記在地點牌上（世界地圖的地點牌會亮 ★），否則玩家只看到筆記寫「★」卻找不到
  const locations = new Set<string>()
  // 城內直連特殊地圖的通道（c.link === 'sm/...'）與其所在本城街區 key（跨區亮起指引水晶）
  const specialLinks = new Set<string>()
  const specialAreas = new Set<string>()
  // 本城確實需要出城前往近郊／地下城時才亮城門
  let needGateHere = false
  const here = state.location
  const addSpecialHint = (specialMapId: string, explicitLoc?: string) => {
    const sm = specialMaps[specialMapId]
    const smLoc = explicitLoc ?? sm?.location
    if (smLoc) locations.add(smLoc)
    if (smLoc !== here) return
    const door = landmarkForSpecialMap(specialMapId)
    if (door && door.location === here) {
      cells.add(door.id)
      return
    }
    if (sm?.connections?.length) {
      specialLinks.add(`sm/${specialMapId}`)
      let hasTownConn = false
      for (const conn of sm.connections) {
        if (conn.to.area.startsWith(`${here}/`)) {
          specialAreas.add(conn.to.area)
          hasTownConn = true
        }
      }
      if (hasTownConn) return
    }
    needGateHere = true
  }
  for (const n of activeNodes(state)) {
    const at = n.node.at
    if (at.where === 'cell' && at.cell) {
      const lmArea = landmarkDef(at.cell)?.at.area
      if (lmArea?.startsWith('sm/')) {
        addSpecialHint(lmArea.slice(3), at.location)
      }
      if (!at.location || at.location === here) cells.add(at.cell)
      else locations.add(at.location)
    } else if (at.where === 'npc' && at.npc) {
      if (!at.location || at.location === here) npcs.add(at.npc)
      else locations.add(at.location)
    } else if (at.where === 'special' && at.special_map) {
      addSpecialHint(at.special_map, at.location)
    } else if (at.location && (at.where === 'outskirts' || at.where === 'dungeon' || at.where === 'road' || at.where === 'side' || at.where === 'settlement')) {
      locations.add(at.location)
      if (at.location === here && (at.where === 'outskirts' || at.where === 'dungeon')) needGateHere = true
    }
  }
  const area = currentArea(state)
  // 近郊／地下城／城外特殊地圖的任務點不在城裡：本城的城門也亮 ⭐，提示玩家「東西在城外」
  if (needGateHere) cells.add('gate')
  const { guild, byNpc } = storyStarts()
  if (area.kind === 'settlement' && guild.some((x) => (!x.def.start.location || x.def.start.location === here) && canStart(state, x.def))) cells.add('guild')
  for (const p of people) {
    const list = byNpc.get(p.rec.id)
    if (!list?.length) continue
    const hasOffer = list.some((x) => canStart(state, x.def))
    const hasOngoing = list.some((x) => {
      const prog = state.stories?.[x.def.id]
      return prog?.status === 'active' && !storyPaused(state, x.def)
    })
    if ((hasOffer && npcFree(state, p.rec.id)) || hasOngoing) npcs.add(p.rec.id)
  }
  return { cells, npcs, locations, specialLinks, specialAreas }
}

/**
 * 有沒有特殊任務要用到這個地標：進行中（沒暫停）的任務還沒做的任務點在這一格，或現在接得到的任務的任務點在這一格、委託人待在這個地標。
 * 只有場景的地標沒有場景可選時，靠這個決定要不要留在地圖上（例如打工線的委託人所在）
 */
export function storyNeedsLandmark(state: GameState, id: string): boolean {
  const atCell = (n: StoryNode) => n.at.where === 'cell' && n.at.cell === id
  // 只看用到這個地標的任務（每走一步、每個地標都會問一次，掃全部任務太慢）
  return storiesAtLandmark(id).some((def) => {
    const p = state.stories?.[def.id]
    if (p) return p.status === 'active' && !storyPaused(state, def) && def.nodes.some((n) => !p.done.includes(n.id) && atCell(n))
    return canStart(state, def)
  })
}

/** 地標 → 用到它的任務（任務點在這一格，或委託人待在這個地標）；內容改了（contentRevision）才重算 */
let landmarkStories: { rev: number; map: Map<string, StoryDef[]> } | undefined
function storiesAtLandmark(id: string): StoryDef[] {
  if (landmarkStories?.rev !== contentRevision()) {
    const npcLandmark = new Map(namedNpcs.filter((n) => n.landmark).map((n) => [n.id, n.landmark!]))
    const map = new Map<string, StoryDef[]>()
    for (const def of stories) {
      const ids = new Set(def.nodes.flatMap((n) => (n.at.where === 'cell' && n.at.cell ? [n.at.cell] : [])))
      const giver = def.start.kind === 'npc' && def.start.npc ? npcLandmark.get(def.start.npc) : undefined
      if (giver) ids.add(giver)
      for (const x of ids) map.set(x, [...(map.get(x) ?? []), def])
    }
    landmarkStories = { rev: contentRevision(), map }
  }
  return landmarkStories.map.get(id) ?? []
}

/** 被制伏、等你處置的人 */
export function isCaptive(state: GameState, id: string): boolean {
  return !!state.captives?.npcs.includes(id)
}

/** 這位角色還活著、沒有被制伏（任務可以找他、讓他加入、和他交手） */
export function npcFree(state: GameState, id: string): boolean {
  const rec = npcRecord(state, id)
  return !!rec && !rec.dead && !isCaptive(state, id)
}

function storyReport(state: GameState, def: StoryDef, status: NonNullable<Report['story']>['status'], hours: number, node?: StoryNode): Report {
  const start = { ...state.time }
  const area = currentArea(state)
  const loc = locationById(area.location)
  const pc = pcOf(state)
  const npcNames = [def.start.npc, node?.at.npc, ...(node?.foes ?? []), ...(node?.allies ?? [])].map((id) => (id ? npcRecord(state, id)?.name : undefined)).filter((n): n is string => !!n)
  const others = node ? presentOthers(state, node) : []
  return {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start, end: addHours(start, hours) },
    location: { at: area.location, region: loc.region, scene: area.name },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    ...(others.length ? { others } : {}),
    story: { id: def.id, title: def.title, ...(node ? { node: node.id } : {}), status },
    outcome: { result: 'neutral', tags: ['特殊任務'] },
    changes: {},
    narration: { pov: 'second_person', length: 'medium', focus: [`特殊任務「${def.title}」`] },
    lore_keys: [...new Set([loc.name, regionById(loc.region).name, ...npcNames])],
  }
}

/** 任務點在場的人（友方與身邊的固定 NPC）：記在報告的 others，AI 寫經過時會帶上他們的關係與記憶 */
function presentOthers(state: GameState, node: StoryNode): { id: string; name: string }[] {
  // 友方、身邊的固定 NPC、檢定參考好感的角色
  const affinityIds = [node.check?.affinity?.npc, ...(node.options ?? []).map((o) => o.check?.affinity?.npc)].filter((x): x is string => !!x)
  const ids = [...new Set([...(node.allies ?? []), ...(node.at.npc ? [node.at.npc] : []), ...affinityIds])]
  return ids
    .filter((id) => !state.party.some((m) => m.id === id))
    .map((id) => npcRecord(state, id))
    .filter((r): r is NonNullable<typeof r> => !!r && !r.dead)
    .map((r) => ({ id: r.id, name: r.name }))
}

/** 在場的友方的名字（判定的場景說明用） */
function allyNames(state: GameState, node: StoryNode): string {
  return (node.allies ?? []).map((id) => npcRecord(state, id)?.name).filter(Boolean).join('、')
}

/** 冒險筆記的經過：at 是這件事結束的時間（報告的結束時間，含結果推進的時間；沒有時是現在） */
function log(p: StoryProgress, state: GameState, text: string, node?: string, at?: GameTime) {
  p.log.push({ time: { ...(at ?? state.time) }, text: pcWords(state, text), ...(node ? { node } : {}) })
}

function setFlags(report: Report, names: string[] | undefined, value: boolean) {
  for (const f of names ?? []) (report.changes.flags ??= {})[flagKey(f)] = value
}

/** 開始任務：設定開頭的旗標，記下任務的經過。text 是開頭的事件描述（旅途、情報商）。 */
export function startStory(state: GameState, id: string, opts: { text?: string; report?: Report } = {}): Report {
  const def = storyDef(id, state)
  if (!def) throw new Error('找不到這個特殊任務')
  if (state.stories?.[id]) throw new Error('這個任務已經開始過了')
  const progress: StoryProgress = { id, status: 'active', started: { ...state.time }, done: [], log: [] }
  ;(state.stories ??= {})[id] = progress
  const report = opts.report ?? storyReport(state, def, 'started', 0.5)
  report.story = { id, title: def.title, status: 'started' }
  setFlags(report, def.start_flags, true)
  // 接下任務時拿到的物品（例如打工的制服）
  if (def.start.items?.length) applyEffects(state, report, def.start.items.map((name) => ({ type: 'item' as const, name, qty: 1 })))
  const text = pcWords(state, opts.text ?? def.start.text ?? def.summary)
  log(progress, state, text)
  const locks = storyWearLocks(state, def)
  report.outcome = { result: 'success', summary: `接下特殊任務「${def.title}」：${pcWords(state, def.summary)}${locks ? `（${locks}）` : ''}`, tags: [...new Set([...(report.outcome.tags ?? []), '特殊任務'])] }
  report.narration = { ...report.narration, focus: [...(report.narration?.focus ?? []), text] }
  if (def.start.pc_body?.length) report.narration = { ...report.narration, body_limited: true }
  if (opts.report) return report
  const committed = commitReport(state, report)
  refreshStoryMarkers(state)
  return committed
}

// ---- 任務點 ----

export interface ActiveNode { def: StoryDef; node: StoryNode; ref: string }

/** 若任務帶有等級解鎖門檻且主角尚未達標，回傳所需的目標等級；已達標或無門檻回傳 undefined */
export function storyUnlockLevel(state: GameState, def: Pick<StoryDef, 'unlock_level'>): number | undefined {
  if (!def.unlock_level) return undefined
  return pcOf(state).level < def.unlock_level ? def.unlock_level : undefined
}

/**
 * 任務暫停的原因：內容標籤在設定裡被關掉（成人向、NTR、男性對象……）、主角體型不符，或尚未達到等級解鎖門檻（如 Lv.10 尋找魯恩主線）。
 * 任務點不出現、不擋人，條件滿足後自動解鎖接著進行。
 */
export function storyPauseReason(state: GameState, def: Pick<StoryDef, 'tags' | 'start' | 'unlock_level'>): 'tags' | 'body' | 'level' | undefined {
  if (!tagsAllowed(def.tags)) return 'tags'
  if (!pcBodyAllowed(def.start.pc_body, characterBody(pcOf(state)))) return 'body'
  if (storyUnlockLevel(state, def) !== undefined) return 'level'
  return undefined
}

export function storyPaused(state: GameState, def: Pick<StoryDef, 'tags' | 'start' | 'unlock_level'>): boolean {
  return !!storyPauseReason(state, def)
}

// 新開局須完成營房教學；舊存檔沒有 required 旗標，不受新流程阻擋。
function tutorialNodeUnlocked(state: GameState, def: StoryDef, node: StoryNode): boolean {
  return def.id !== 'deprived_prologue' || node.id !== 'find_captain'
    || !hasFlag(state, 'deprived_tutorial_required') || hasFlag(state, 'deprived_tutorial_sleep_done')
}

/** 進行中的任務裡已經解鎖、還沒結束的任務點 */
export function activeNodes(state: GameState): ActiveNode[] {
  const out: ActiveNode[] = []
  for (const p of Object.values(state.stories ?? {})) {
    if (p.status !== 'active') continue
    const def = storyDef(p.id, state)
    if (!def || storyPaused(state, def)) continue
    for (const node of def.nodes) {
      if (p.done.includes(node.id) || !condMet(state, node.requires) || !tutorialNodeUnlocked(state, def, node)) continue
      out.push({ def, node, ref: nodeRef(def.id, node.id) })
    }
  }
  return out
}

/**
 * 只差「幾天之後」的任務點（其他條件都成立、時間還沒到）：冒險筆記寫「第幾天以後」，玩家知道什麼時候回來。
 * from 是開放的時間
 */
export function nodesWaitingForDays(state: GameState): (ActiveNode & { from: GameTime })[] {
  const out: (ActiveNode & { from: GameTime })[] = []
  for (const p of Object.values(state.stories ?? {})) {
    if (p.status !== 'active') continue
    const def = storyDef(p.id, state)
    if (!def || storyPaused(state, def)) continue
    for (const node of def.nodes) {
      const after = node.requires?.after
      if (!after || p.done.includes(node.id) || condMet(state, node.requires)) continue
      const { after: _, ...rest } = node.requires!
      const from = afterFrom(state, after)
      if (from && condMet(state, rest)) out.push({ def, node, ref: nodeRef(def.id, node.id), from })
    }
  }
  return out
}

/** 主角現在所在的地方有沒有這個任務點 */
export function nodeIsHere(state: GameState, n: ActiveNode, present: Presence = (id) => presentHere(state, id)): boolean {
  // 只在白天或夜裡的任務點：時段不對時不算在這裡（不跳出、不擋路），到了那個時段再來
  if (!dayPartOk(state.time, nodeHours(n.node))) return false
  return nodeIsHereAnyTime(state, n, present)
}

/** 某個角色在不在主角身邊 */
type Presence = (id: string) => boolean

/**
 * 一次查很多任務點時用：身邊的人只算一次（要用到時才算）。
 * 「這裡的人」每算一次要好幾毫秒，進行中的任務一多、每個「找某人」的任務點各算一次，走一步就會卡（docs/plan 的效能紀錄）
 */
function presence(state: GameState, people?: PresentNpc[]): Presence {
  if (people) {
    let near: Set<string> | undefined
    return (id) => {
      if (state.party.some((m) => m.id === id)) return true
      if (state.captives?.npcs.includes(id) && state.captives.area === currentArea(state).key) return true
      near ??= new Set(people.filter((p) => p.dist <= TALK_RANGE).map((p) => p.rec.id))
      return near.has(id)
    }
  }
  // 未傳入已算好的 people 時，按需只查這幾個任務 NPC（presentHere 為 O(1) 單人檢查），
  // 避免走一步為了檢查 1～2 個任務節點就重掃整城 170+ 人（peopleHere）！
  const memo = new Map<string, boolean>()
  return (id) => {
    const hit = memo.get(id)
    if (hit !== undefined) return hit
    const ok = presentHere(state, id)
    memo.set(id, ok)
    return ok
  }
}

/** 任務點的時段；旅途上與臨時地圖裡的任務點不看時段（旅途不能停下來等、離開臨時地圖等於放棄，限定時段可能永遠遇不到） */
export function nodeHours(node: Pick<StoryNode, 'hours' | 'at'>): StoryNode['hours'] {
  return node.at.where === 'road' || node.at.where === 'side' ? undefined : node.hours
}

/** 主角在不在任務點上（不看時段） */
function nodeIsHereAnyTime(state: GameState, n: ActiveNode, present: Presence = (id) => presentHere(state, id)): boolean {
  const at = n.node.at
  // 檢定參考好感的角色被制伏了：等處置完再說
  const ref = n.node.check?.affinity?.npc
  if (ref && isCaptive(state, ref)) return false
  const area = currentArea(state)
  if (at.location && at.where !== 'npc' && at.where !== 'road' && at.where !== 'side' && at.where !== 'special' && area.location !== at.location) return false
  switch (at.where) {
    case 'road': return area.kind === 'road'
    case 'side':
    case 'special': return currentCell(state).kind === 'quest' && currentCell(state).storyNode === n.ref
    case 'settlement': return area.kind === 'settlement'
    // 地標也可能擺在同一個聚落的特殊地圖裡（地下街的黑市、拍賣會……）：站在那張地圖的地標格上也算
    case 'cell': return currentFacilityKind(state) === at.cell && (area.kind === 'settlement' || (area.kind === 'special' && landmarkDef(at.cell ?? '')?.at.area === area.key))
    // 先看地點（便宜），再看身邊的人（要算「這裡的人」）
    case 'npc': return !!at.npc && (!at.location || area.location === at.location) && npcFree(state, at.npc) && present(at.npc)
    case 'outskirts':
    case 'dungeon': return currentCell(state).kind === 'quest' && currentCell(state).storyNode === n.ref
  }
  return false
}

/** 這裡的任務點。people、active 是畫面已經算好的「這裡的人」與進行中的任務點（不給時自己算） */
export function nodesHere(state: GameState, people?: PresentNpc[], active?: ActiveNode[]): ActiveNode[] {
  const present = presence(state, people)
  return (active ?? activeNodes(state)).filter((n) => nodeIsHere(state, n, present))
}

/** 站在任務點上、但時段不對的任務點（地點面板提醒要等到白天或夜裡） */
export function nodesWaitingForTime(state: GameState, people?: PresentNpc[], active?: ActiveNode[]): ActiveNode[] {
  const present = presence(state, people)
  return (active ?? activeNodes(state)).filter((n) => !dayPartOk(state.time, nodeHours(n.node)) && nodeIsHereAnyTime(state, n, present))
}

/** 在原地等到這個任務點的時段（白天是早上 8 點，夜裡是 20 點）：記一則簡短的日誌 */
export function waitForNode(state: GameState, ref: string): Report {
  const n = activeNodes(state).find((x) => x.ref === ref)
  const part = n && nodeHours(n.node)
  if (!n || !part) throw new Error('這個任務點不用等')
  if (dayPartOk(state.time, part)) throw new Error('現在就可以進行')
  if (!nodeIsHereAnyTime(state, n)) throw new Error('要在任務點才能等')
  if (state.road) throw new Error('旅途中沒辦法停下來等')
  // 和休息一樣：俘虜、對峙、事件……要先處理
  const blocked = restEventBlock(state)
  if (blocked) throw new Error(blocked)
  const hours = hoursUntil(state.time, part === 'night' ? 'night' : 'morning')
  const report = storyReport(state, n.def, 'progress', hours, n.node)
  const name = DAY_PART_NAME[part]
  report.outcome = { result: 'neutral', summary: `在${currentArea(state).name}等到${name}，準備「${n.def.title}」的${n.node.title}。`, tags: ['等待'] }
  report.narration = { pov: 'second_person', length: 'short', focus: [`為了特殊任務「${n.def.title}」等到${name}`] }
  return commitReport(state, report)
}

function active(state: GameState, ref: string): ActiveNode & { progress: StoryProgress } {
  const { def, node } = parseRef(ref, state)
  const progress = state.stories?.[def.id]
  if (!progress || progress.status !== 'active' || storyPaused(state, def) || progress.done.includes(node.id) || !condMet(state, node.requires) || !tutorialNodeUnlocked(state, def, node)) throw new Error('這個任務點現在沒辦法進行')
  return { def, node, ref, progress }
}

/** 地點的說明（冒險筆記用）；只在白天或夜裡的任務點加上時段 */
export function placeText(n: StoryNode, state?: GameState): string {
  const where = placeName(n, state)
  const part = nodeHours(n)
  return part ? `${where}・只在${DAY_PART_NAME[part]}` : where
}

function placeName(n: StoryNode, state?: GameState): string {
  const at = n.at
  const loc = at.location ? locationById(at.location).name : ''
  const LAYER = DUNGEON_LAYER_NAME
  switch (at.where) {
    case 'settlement': return loc
    case 'cell': {
      // 擺在地下街裡的地標：還不知道地下街時提醒先到酒館打聽
      const uw = at.cell ? landmarkDef(at.cell)?.at.area : undefined
      const map = uw?.startsWith('sm/') ? specialMaps[uw.slice(3)] : undefined
      const hint = map?.underworld && (!state || !underworldKnown(state, at.location)) ? `（在${map.name}裡，先到酒館打聽地下街）` : map ? `（在${map.name}裡）` : ''
      return `${loc}的${at.cell ? cellName(at.cell as CellKind) : '某處'}${hint}`
    }
    case 'npc': return `找${(at.npc && (state ? npcRecord(state, at.npc) : namedNpcs.find((x) => x.id === at.npc))?.name) || '某人'}${loc ? `（${loc}）` : ''}`
    case 'outskirts': return `${loc}近郊（⭐）`
    case 'dungeon': return `${loc}・${LAYER[at.layer ?? 'outskirts']}（⭐）`
    case 'road': return '旅途上'
    case 'side': return '臨時地圖裡（⭐）'
    case 'special': {
      // 地標的內部：寫出從哪裡進去（金帳的內帳 → 金帳王庭的金帳）
      const map = specialMaps[at.special_map ?? '']
      const door = Object.values(landmarks).find((l) => l.interior === at.special_map)
      return `${map?.name ?? '特殊地圖'}（⭐${door ? `，從${locationById(door.location).name}的${door.name}進去` : ''}）`
    }
  }
  return loc
}

/**
 * 進行沒有檢定的任務點：劇情直接發生，選擇的選項沒有檢定時也直接套用；戰鬥任務點開始戰鬥。
 * 有檢定的判定與選項要走主動行動 story（可以描述做法，交給 AI 判定）。
 */
export function playNode(state: GameState, ref: string, option?: number, intent?: string): Report | CombatState {
  const n = active(state, ref)
  if (!nodeIsHere(state, n)) {
    // 容錯：玩家緊鄰（切比雪夫距離 ≤ 1）可通行的特殊地圖／近郊／地下城任務點點擊時，自動踏上該格再觸發
    const w = n.node.at.where
    if (w === 'special' || w === 'outskirts' || w === 'dungeon' || w === 'side') {
      const area = currentArea(state)
      const p = state.position
      if (p && p.area === area.key) {
        const idx = area.cells.findIndex((c) => c.kind === 'quest' && c.storyNode === n.ref && !c.done)
        if (idx >= 0) {
          const qx = idx % area.width
          const qy = Math.floor(idx / area.width)
          if (Math.max(Math.abs(qx - p.x), Math.abs(qy - p.y)) <= 1 && walkable(area.cells[idx])) {
            state.position = { area: area.key, x: qx, y: qy, prev: { x: p.x, y: p.y } }
          }
        }
      }
    }
  }
  if (!nodeIsHere(state, n)) throw new Error('要在任務點才能進行')
  const { def, node } = n
  const dress = wearGate(state, node)
  if (dress) throw new Error(dress)
  if (node.kind === 'combat') {
    // 已經死了、被制伏的角色不上場；對手都不在了就直接算勝利
    const foes = (node.foes ?? []).filter((id) => npcFree(state, id))
    const allies = (node.allies ?? []).filter((id) => npcFree(state, id))
    if (!node.enemies?.length && !foes.length) {
      const report = storyReport(state, def, 'progress', 0.5, node)
      if (intent) report.narration = { ...report.narration, player_intent: intent }
      const gone = (node.foes ?? []).map((id) => npcRecord(state, id)?.name).filter(Boolean).join('、')
      const lines = resolveOutcome(state, report, n.progress, def, node, node.success, true, '')
      report.outcome = { ...report.outcome, result: 'success', summary: `${gone ? `${gone}已經不在了，` : ''}沒有交手。${lines.join('')}` }
      report.narration = { ...report.narration, focus: [...(report.narration?.focus ?? []), `${gone || '對手'}已經死了或被制伏，這場戰鬥沒有發生`] }
      const committed = commitReport(state, report)
      refreshStoryMarkers(state)
      applyPendingMove(state)
      return committed
    }
    return startCombat(state, node.enemies ?? [], {
      story: { id: def.id, node: node.id }, scene: `${currentArea(state).name}・${node.title}`,
      deploy: true,
      ...(node.scripted_defeat ? { scriptedDefeat: true } : {}),
      ...(node.rut ? { fieldRut: true } : {}),
      ...(foes.length ? { npcs: foes } : {}),
      ...(allies.length ? { allies } : {}),
      ...(intent ? { intent } : {}),
    })
  }
  let outcome: StoryOutcome | undefined
  let label = ''
  if (node.kind === 'choice') {
    const o = node.options?.[option ?? -1]
    if (!o) throw new Error('沒有這個選項')
    if (!optionOpen(state, node, option!)) throw new Error('這個選項現在不能選')
    if (o.check) throw new Error('這個選項要檢定')
    if (o.combat) {
      return launchStoryCombat(state, def, node, o.combat, { option, intent })
    }
    const gate = storyCostGate(state, node, option)
    if (gate) throw new Error(gate)
    outcome = o.success
    label = o.label
  } else if (node.kind === 'story') {
    const gate = storyCostGate(state, node)
    if (gate) throw new Error(gate)
    outcome = node.success
  } else {
    throw new Error('判定的任務點要擲骰')
  }
  const runeWasInParty = def.id === 'deprived_prologue' && node.id === 'cave_to_rivervale'
    ? state.party.some((m) => m.id === 'npc_rune')
    : false
  const report = storyReport(state, def, 'progress', 1, node)
  if (intent) report.narration = { ...report.narration, player_intent: intent }
  const lines = resolveOutcome(state, report, n.progress, def, node, outcome, true, label)
  report.outcome = { ...report.outcome, result: 'success', summary: lines.join('') }
  const committed = commitReport(state, report)
  if (def.id === 'deprived_prologue' && node.id === 'find_captain') {
    state.pendingCutscene = 'deprived_dragon_strike'
    const keepArea = state.areas?.['sm/sm_deprived_keep']
    if (keepArea) {
      for (let y = 1; y <= 3; y++) {
        for (let x = 10; x <= 14; x++) {
          const cell = keepArea.cells[y * keepArea.width + x]
          if (cell && (cell.kind === 'castle_floor' || cell.kind === 'floor' || cell.kind === 'quest')) {
            cell.kind = 'ash_ground'
            delete cell.storyNode
          }
        }
      }
    }
  }
  refreshStoryMarkers(state)
  applyPendingMove(state)
  if (def.id === 'deprived_prologue' && node.id === 'cave_to_rivervale') {
    completeDeprivedPrologueExit(state, runeWasInParty)
  }
  if (def.id === 'main_dragon_mystery' && node.id === 'investigate_rivervale_tavern') {
    onDragonLegendLearned(state)
  }
  refreshStoryMarkers(state)
  return committed
}

/**
 * 供地下城故事模式（dungeonStory.ts）直接結算非戰鬥型地下城特殊任務點（story / choice / check）：
 * 繞過格子座標檢查，套用對應結果（選項優先取第一個可選的非戰鬥項），寫入任務進度、獎勵與旗標。
 */
export function resolveDungeonStoryNode(
  state: GameState,
  ref: string,
  opts: { passed?: boolean; optionIndex?: number; intent?: string } = {},
): { report: Report; summary: string; completedStory: boolean } | undefined {
  const n = activeNodes(state).find((x) => x.ref === ref)
  if (!n) return undefined
  const { def, node } = n
  let outcome: StoryOutcome | undefined
  let label = ''
  const passed = opts.passed !== false
  if (node.kind === 'story') {
    outcome = node.success
  } else if (node.kind === 'check') {
    outcome = passed ? node.success : (node.failure ?? node.success)
  } else if (node.kind === 'choice') {
    const openList = (node.options ?? [])
      .map((o, i) => ({ o, i }))
      .filter(({ i }) => optionOpen(state, node, i))
    const picked = (opts.optionIndex !== undefined ? openList.find((x) => x.i === opts.optionIndex) : undefined)
      ?? openList.find((x) => !x.o.combat)
      ?? openList[0]
    if (picked) {
      label = picked.o.label
      outcome = passed ? (picked.o.success ?? picked.o.combat?.onWin) : (picked.o.failure ?? picked.o.success)
    } else {
      outcome = node.success
    }
  } else if (node.kind === 'combat') {
    outcome = passed ? node.success : (node.failure ?? node.success)
  }
  const report = storyReport(state, def, 'progress', 1, node)
  if (opts.intent) report.narration = { ...report.narration, player_intent: opts.intent }
  const lines = resolveOutcome(state, report, n.progress, def, node, outcome, passed, label)
  report.outcome = { ...report.outcome, result: passed ? 'success' : 'neutral', summary: lines.join('') || `完成「${node.title}」` }
  const committed = commitReport(state, report)
  refreshStoryMarkers(state)
  return {
    report: committed,
    summary: report.outcome.summary,
    completedStory: n.progress.status === 'completed',
  }
}

// ---- 判定（主動行動 story） ----

/** target：任務 id:任務點 id，選擇的選項再加 :選項序號 */
function parseTarget(target: string | undefined): { ref: string; option?: number } {
  const parts = (target ?? '').split(':')
  if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1]!)) return { ref: parts.slice(0, -1).join(':'), option: Number(parts[parts.length - 1]) }
  return { ref: target ?? '' }
}

/** 結果裡要付的錢（扣款加總，沒有時 0） */
function outcomeCost(o: StoryOutcome | undefined): number {
  return (o?.effects ?? []).reduce((sum, e) => sum + (e.type === 'money' && e.amount < 0 ? -e.amount : 0), 0)
}

/** 任務點（或選項）成功、失敗時要付的錢；戰鬥不算（打輸的代價不用事先準備） */
export function storyCosts(node: StoryNode, option?: number): { success: number; fail: number } {
  const src = option !== undefined ? node.options?.[option] : node.kind === 'combat' ? undefined : node
  return { success: outcomeCost(src?.success), fail: outcomeCost(src?.fail) }
}

/** 任務要穿的（各任務點的 wear）有被鎖住的欄位擋住時的提醒（接任務的時候顯示）；沒有時是 undefined */
export function storyWearLocks(state: GameState, def: StoryDef): string | undefined {
  const locks = wearLocks(pcOf(state), [...new Set(def.nodes.flatMap((n) => n.wear ?? []))])
  return locks.length ? `提醒：${locks.join('；')}，要先拿下來才能進行這個任務` : undefined
}

/** 任務要穿的（各任務點的 wear）裡主角的種族穿不了的 */
export function storyWearUnfit(state: GameState, def: StoryDef): string[] {
  return wearUnfit(pcOf(state).race, [...new Set(def.nodes.flatMap((n) => n.wear ?? []))])
}

/** 沒有穿上任務點的限定穿著（node.wear）時的說明；穿好了是 undefined */
export function wearGate(state: GameState, node: Pick<StoryNode, 'wear'>): string | undefined {
  return wearNote(pcOf(state), node.wear)
}

/** 錢不夠付這個任務點（或選項）可能要付的錢時的說明；付得起時是 undefined */
export function storyCostGate(state: GameState, node: StoryNode, option?: number): string | undefined {
  const c = storyCosts(node, option)
  const need = Math.max(c.success, c.fail)
  return need > state.money_cc ? `錢不夠：要準備 ${formatMoney(need)}，身上只有 ${formatMoney(state.money_cc)}` : undefined
}

/** 這條任務線途中最多一次要付多少錢（接任務前提醒；沒有要付錢的地方時 0） */
export function storyMaxCost(def: StoryDef): number {
  return Math.max(0, ...def.nodes.flatMap((n) => [storyCosts(n), ...(n.options ?? []).map((_, i) => storyCosts(n, i))]).map((c) => Math.max(c.success, c.fail)))
}

/** 這個選項現在能不能選（好感、旗標的條件） */
export function optionOpen(state: GameState, node: StoryNode, option: number): boolean {
  const o = node.options?.[option]
  if (o?.check?.affinity && isCaptive(state, o.check.affinity.npc)) return false
  return tagsAllowed(o?.tags) && condMet(state, o?.requires)
}

/** 檢定參考的好感：角色、目前的好感、加值（每 per 點 ±1，最多 ±max）、有沒有到門檻 */
export function storyAffinity(state: GameState, a: StoryAffinity): { name: string; affinity: number; bonus: number; blocked: boolean; min?: number } {
  const affinity = state.relationships?.[a.npc]?.affinity ?? 0
  const per = Math.max(1, a.per ?? 10)
  const max = Math.max(0, a.max ?? 5)
  const raw = Math.trunc(affinity / per)
  const bonus = Math.max(-max, Math.min(max, raw)) || 0
  const name = npcRecord(state, a.npc)?.name ?? a.npc
  return { name, affinity, bonus, blocked: a.min !== undefined && affinity < a.min, ...(a.min !== undefined ? { min: a.min } : {}) }
}

/** 檢定的好感門檻沒過時的說明（沒有門檻或過了是 undefined） */
export function storyCheckGate(state: GameState, target: string): string | undefined {
  const { ref, option } = parseTarget(target)
  const n = active(state, ref)
  const a = checkOf(n.node, option).check.affinity
  if (!a) return undefined
  const x = storyAffinity(state, a)
  return x.blocked ? `${x.name}的好感 ${x.affinity}，不到 ${x.min}` : undefined
}

function checkOf(node: StoryNode, option?: number): { check: StoryCheck; success?: StoryOutcome; fail?: StoryOutcome; label: string } {
  if (node.kind === 'choice') {
    const o = node.options?.[option ?? -1]
    if (!o?.check) throw new Error('這個選項不用檢定')
    return { check: o.check, success: o.success, fail: o.fail, label: o.label }
  }
  if (node.kind !== 'check' || !node.check) throw new Error('這個任務點不用檢定')
  return { check: node.check, success: node.success, fail: node.fail, label: node.title }
}

function launchStoryCombat(
  state: GameState,
  def: StoryDef,
  node: StoryNode,
  spec: StoryCombatSpec,
  opts: { option?: number; failCombat?: boolean; intent?: string } = {},
): CombatState {
  const foes = (spec.foes ?? []).filter((id) => npcFree(state, id))
  const allies = (spec.allies ?? node.allies ?? []).filter((id) => npcFree(state, id))
  return startCombat(state, spec.enemies ?? [], {
    story: {
      id: def.id,
      node: node.id,
      ...(opts.option !== undefined ? { option: opts.option } : {}),
      ...(opts.failCombat ? { failCombat: true } : {}),
    },
    scene: spec.scene ?? `${currentArea(state).name}・${node.title}`,
    deploy: true,
    ...(spec.subdue_foes ? { subdueFoes: true } : {}),
    ...(spec.safe_defeat ? { safeDefeat: true } : {}),
    ...(foes.length ? { npcs: foes } : {}),
    ...(allies.length ? { allies } : {}),
    ...(opts.intent ? { intent: opts.intent } : {}),
  })
}

export function setupStoryCheck(state: GameState, target?: string) {
  const { ref, option } = parseTarget(target)
  const n = active(state, ref)
  if (!nodeIsHere(state, n)) throw new Error('要在任務點才能進行')
  const c = checkOf(n.node, option)
  if (option !== undefined && !optionOpen(state, n.node, option)) throw new Error('這個選項現在不能選')
  const gate = storyCheckGate(state, target ?? '')
  if (gate) throw new Error(`${gate}：沒辦法檢定`)
  const cost = wearGate(state, n.node) ?? storyCostGate(state, n.node, option)
  if (cost) throw new Error(cost)
  const ok = pcWords(state, c.success?.text) ?? '成功'
  const bad = pcWords(state, c.fail?.text) ?? '沒有成功（之後可以再試一次）'
  // 參考好感：加值放進情境修正（骰子明細看得到），對方的關係寫進場景給 AI
  const a = c.check.affinity ? storyAffinity(state, c.check.affinity) : undefined
  const rel = c.check.affinity ? state.relationships?.[c.check.affinity.npc] : undefined
  const relText = a ? `${a.name}對主角的好感 ${a.affinity}（${affinityStage(a.affinity)}）${rel?.toPlayer ? `，${a.name}眼中的主角：${rel.toPlayer}` : ''}。` : ''
  const targetName = (n.node.at.npc && npcRecord(state, n.node.at.npc)?.name) || a?.name
  const situational: { label: string; value: number }[] = []
  // 複合雙屬性檢定（例如 魅力+智力）：取兩項屬性調整值的平均向上取整，以差值呈現於骰子拆解
  if (c.check.attrs && c.check.attrs.length >= 2) {
    const pc = pcOf(state)
    const [a1, a2] = c.check.attrs as [typeof c.check.attr, typeof c.check.attr]
    const m1 = mod(attrOf(pc, a1))
    const m2 = mod(attrOf(pc, a2))
    const avg = Math.ceil((m1 + m2) / 2)
    const diff = avg - m1
    if (diff !== 0) situational.push({ label: `${attrName(a1)}＋${attrName(a2)}複合平均`, value: diff })
  }
  if (a?.bonus) situational.push({ label: `${a.name}的好感（${a.affinity}）`, value: a.bonus })
  return {
    attr: c.check.attr, dc: c.check.dc, hours: 1, ...(c.check.skill ? { skill: c.check.skill } : {}),
    situational,
    ...(targetName ? { targetName } : {}),
    scene: `${currentArea(state).name}・特殊任務「${n.def.title}」：${n.node.title}（${pcWords(state, c.label)}）。${pcWords(state, n.node.text)}${allyNames(state, n.node) ? `在場的友方：${allyNames(state, n.node)}。` : ''}${relText}`,
    outcomes: { critical: ok, success: ok, partial: `勉強過關：${ok}`, fail: bad, fumble: bad } as Partial<Record<Degree, string>>,
  }
}

/** 結算判定：大成功、成功、部分成功算成功；動態任務鏈記錄檢定成敗、多次失手直接失敗、並支援失敗翻臉開戰 */
export function applyStoryCheck(state: GameState, report: Report, target: string, degree: Degree): string {
  const { ref, option } = parseTarget(target)
  const n = active(state, ref)
  const c = checkOf(n.node, option)
  const success = degree === 'critical' || degree === 'success' || degree === 'partial'
  report.story = { id: n.def.id, title: n.def.title, node: n.node.id, status: 'progress' }
  report.outcome.tags = [...new Set([...(report.outcome.tags ?? []), '特殊任務'])]
  report.lore_keys = [...new Set([...(report.lore_keys ?? []), n.def.title])]
  const present = presentOthers(state, n.node).filter((o) => !report.others?.some((x) => x.id === o.id))
  if (present.length) report.others = [...(report.others ?? []), ...present]

  // 動態任務鏈：追蹤檢定表現；累計失敗達上限直接走向失敗結局
  if (isDynamicStory(n.def)) {
    const stats = ensureChainStats(n.progress)
    stats.checksTotal += 1
    if (success) stats.checksPassed += 1
    else stats.checksFailed += 1

    if (!success && stats.checksFailed >= n.def.dynamic.maxFailures) {
      const failText = c.fail?.text ? `${pcWords(state, c.fail.text)}` : '關鍵檢定再次失手。'
      const collapseOutcome: StoryOutcome = {
        text: `${failText}（檢定累計失手 ${stats.checksFailed}/${n.def.dynamic.maxFailures} 次，線索徹底斷裂、局勢失控！）`,
        fail_quest: true,
      }
      return resolveOutcome(state, report, n.progress, n.def, n.node, collapseOutcome, false, n.node.kind === 'choice' ? c.label : '').join('')
    }
  }

  const chosenOutcome = success ? c.success : c.fail
  // 檢定失敗但設定了翻臉開戰（fail.combat）：保留節點未完成，立刻切入戰鬥由戰後結算
  if (!success && chosenOutcome?.combat) {
    const label = n.node.kind === 'choice' ? pcWords(state, c.label) : ''
    const text = chosenOutcome.text ? pcWords(state, chosenOutcome.text) : '談判徹底破裂，對方當場拔出武器！'
    log(n.progress, state, `${n.node.title}${label ? `（${label}）` : ''}：${text}`, n.node.id, report.time.end)
    launchStoryCombat(state, n.def, n.node, chosenOutcome.combat, { option, failCombat: true })
    return `「${n.def.title}」${n.node.title}${label ? `：${label}` : ''}。${text}（戰鬥一觸即發！）`
  }

  const lines = resolveOutcome(state, report, n.progress, n.def, n.node, chosenOutcome, success, n.node.kind === 'choice' ? c.label : '')
  return lines.join('')
}

/** 好感不到檢定的門檻：不擲骰，直接套用失敗的結果 */
export function failStoryCheck(state: GameState, target: string): Report {
  const gate = storyCheckGate(state, target)
  if (!gate) throw new Error('好感已經夠了，要擲骰')
  const { ref, option } = parseTarget(target)
  const n = active(state, ref)
  if (!nodeIsHere(state, n)) throw new Error('要在任務點才能進行')
  const c = checkOf(n.node, option)
  const report = storyReport(state, n.def, 'progress', 1, n.node)
  const lines = resolveOutcome(state, report, n.progress, n.def, n.node, c.fail, false, n.node.kind === 'choice' ? c.label : '')
  report.outcome = { ...report.outcome, result: 'failure', summary: `（${gate}，沒有擲骰）${lines.join('')}` }
  report.narration = { ...report.narration, focus: [...(report.narration?.focus ?? []), `${gate}：對方的態度不夠親近，這件事談不成`] }
  const committed = commitReport(state, report)
  refreshStoryMarkers(state)
  applyPendingMove(state)
  refreshStoryMarkers(state)
  return committed
}

/** 戰鬥任務點（或選項／失敗翻臉觸發的戰鬥）結束：勝利套用成功結果，落敗或撤退套用失敗結果 */
export function applyStoryCombat(state: GameState, report: Report, ref: { id: string; node: string; option?: number; failCombat?: boolean }, status: CombatState['status']) {
  const progress = state.stories?.[ref.id]
  const def = storyDef(ref.id, state)
  const node = def?.nodes.find((x) => x.id === ref.node)
  if (!progress || progress.status !== 'active' || !def || !node || progress.done.includes(node.id)) return
  const won = status === 'victory'
  if (isDynamicStory(def)) {
    const stats = ensureChainStats(progress)
    if (won) stats.combatsWon += 1
    else stats.combatsLost += 1
  }
  let winOut = node.success
  let loseOut = node.fail
  let label = ''
  if (ref.option !== undefined && node.options?.[ref.option]) {
    const opt = node.options[ref.option]!
    label = opt.label
    const spec = ref.failCombat ? opt.fail?.combat : opt.combat
    if (spec) {
      winOut = spec.onWin ?? opt.success
      loseOut = spec.onLose ?? { text: '這場惡戰沒佔到便宜，先撤回整補再來。', retry: true }
    }
  } else if (ref.failCombat && node.fail?.combat) {
    winOut = node.fail.combat.onWin ?? node.success
    loseOut = node.fail.combat.onLose ?? { text: '暫時不敵，先退開休整。', retry: true }
  }
  report.story = { id: def.id, title: def.title, node: node.id, status: 'progress' }
  report.outcome.tags = [...new Set([...(report.outcome.tags ?? []), '特殊任務'])]
  const lines = resolveOutcome(state, report, progress, def, node, won ? winOut : loseOut, won, label)
  report.outcome.summary = `${report.outcome.summary ?? ''}${lines.join('')}`
  if (def.id === 'deprived_prologue' && node.id === 'dragon_siege') {
    // 必敗抗龍戰後在瓦礫濃煙中勉強脫險喘息，讓主角與魯恩能以安全血量撤向東側守望塔並探索地牢
    for (const m of state.party) {
      const floorHp = Math.max(12, Math.ceil(m.maxHp * 0.65))
      if (m.hp < floorHp) m.hp = Math.min(m.maxHp, floorHp)
    }
  }
  if (def.id === 'deprived_prologue' && node.id === 'leia_blockade' && won) {
    // 擊敗女百夫長蕾婭後先進入 Galgame 風格立繪對峙過場，於過場內自由提問或決定綁架／放行
    state.pendingCutscene = 'deprived_leia_defeat'
  }
  refreshStoryMarkers(state)
}

/**
 * 套用任務點的結果。失敗而且沒有寫失敗的結果時，任務點保持開放（可以再試）。
 * 回傳摘要的文字。
 */
function resolveOutcome(
  state: GameState, report: Report, progress: StoryProgress, def: StoryDef, node: StoryNode, outcome: StoryOutcome | undefined, success: boolean, label: string,
): string[] {
  label = pcWords(state, label)
  const lines = [`「${def.title}」${node.title}${label ? `：${label}` : ''}。`]
  report.narration = { ...report.narration, focus: [...(report.narration?.focus ?? []), pcWords(state, node.text), ...(outcome?.text ? [pcWords(state, outcome.text)] : [])] }
  // 親密場景：依成人場景規則詳細描寫（交給成人場景正文）
  if (outcome?.scene) report.narration = { ...report.narration, length: report.narration?.length === 'long' ? 'long' : 'medium', adult_scene: pcWords(state, outcome.scene) }
  if (def.start.pc_body?.length) report.narration = { ...report.narration, body_limited: true }
  if (!outcome) {
    if (!success) {
      lines.push('這次沒有進展，之後可以再試一次。')
      log(progress, state, `${node.title}：沒有成功`, node.id)
      // 離開這裡之後再來才會再擋住你（不然一直被同一個任務點擋著）
      waitHere(state, nodeRef(def.id, node.id))
      return lines
    }
    outcome = {}
  }
  if (outcome.text) lines.push(pcWords(state, outcome.text))
  setFlags(report, outcome.set_flags, true)
  setFlags(report, outcome.clear_flags, false)
  addCounters(state, report.changes, outcome.counters)
  for (const id of outcome.deaths ?? []) storyDeath(state, report, def, id, lines)
  // 特質的機會：來源寫成這個特殊任務
  const sourced = (list: RewardEffect[]) => list.map((e) => (e.type === 'perk' && !e.source ? { ...e, source: `特殊任務「${def.title}」` } : e))
  const notes = outcome.effects?.length ? applyEffects(state, report, sourced(outcome.effects)) : []
  if (notes.length) lines.push(notes.join('，') + '。')
  // 若本節點設定了角色個人線的表白／定情旗標，立即正式更新個人關係為「戀人」
  if (outcome.set_flags?.length) {
    const promoted = syncStoryLoversFromFlags(state, outcome.set_flags)
    for (const p of promoted) lines.push(p.banner)
  }
  if (outcome.join) {
    const rec = npcRecord(state, outcome.join)
    if (rec && !npcFree(state, rec.id)) {
      lines.push(`（${rec.name}${rec.dead ? '已經不在人世' : '被制伏了'}，沒辦法同行）`)
    } else if (rec && !state.party.some((m) => m.id === rec.id)) {
      try {
        joinParty(state, rec, 'guest', report, { reason: `特殊任務「${def.title}」` })
        progress.guests = [...new Set([...(progress.guests ?? []), rec.id])]
        lines.push(`${rec.name}暫時和你們同行。`)
      } catch (e) {
        lines.push(`（${rec.name}沒辦法同行：${e instanceof Error ? e.message : String(e)}）`)
      }
    }
  }
  if (outcome.leave) leaveGuest(state, report, progress, outcome.leave, lines)
  // 結束時把時間往前推（推到夜裡、隔天早上）
  const later = applyTimeJump(state, report, outcome.time)
  if (later) lines.push(later)
  // 進入臨時地圖、改去別的地點：報告提交之後執行
  queueMove(state, outcome)
  if (state.pendingMove?.side_map) state.pendingMove.story = def.id
  if (!outcome.retry) progress.done = [...new Set([...progress.done, node.id])]
  else waitHere(state, nodeRef(def.id, node.id))
  log(progress, state, `${node.title}${label ? `（${label}）` : ''}：${outcome.text ?? (success ? '完成' : '失敗')}`, node.id, report.time.end)
  if (outcome.complete) finishStory(state, report, progress, def, 'completed', lines)
  else if (outcome.fail_quest) finishStory(state, report, progress, def, 'failed', lines)
  return lines
}

function leaveGuest(state: GameState, report: Report, progress: StoryProgress, id: string, lines: string[]) {
  const m = state.party.find((x) => x.id === id && x.bond === 'guest')
  if (!m) return
  leaveParty(state, id, report, '任務同行結束')
  progress.guests = (progress.guests ?? []).filter((g) => g !== id)
  lines.push(`${m.name}和你們分開了。`)
}

function finishStory(state: GameState, report: Report, progress: StoryProgress, def: StoryDef, status: 'completed' | 'failed', lines: string[]) {
  progress.status = status
  // 結束的時間是這份報告結束的時候（「結束後幾天」從這裡算）
  progress.ended = { ...report.time.end }
  report.story = { id: def.id, title: def.title, ...(report.story?.node ? { node: report.story.node } : {}), status }
  if (isDynamicStory(def)) {
    const stats = ensureChainStats(progress)
    if (status === 'completed') {
      const tier = evaluateChainTier(stats, def.dynamic.maxFailures)
      stats.tier = tier
      const bundle = buildPresetChainRewards(def.rank ?? playerRank(state), def.dynamic.nodeCount, def.dynamic.theme, tier, def.title)
      report.changes.merit = (report.changes.merit ?? 0) + bundle.merit
      const notes = applyEffects(state, report, bundle.effects)
      lines.push(`完成動態任務鏈「${def.title}」【${bundle.label}】（檢定 ${stats.checksPassed}/${stats.checksTotal} 成功）${notes.length ? `：${notes.join('，')}` : ''}。`)
    } else {
      stats.tier = 'failed'
      const pen = questChainRewardRules.failure_penalty
      const notes = applyEffects(state, report, [
        { type: 'reputation', faction: 'local', delta: pen.reputation_delta },
        { type: 'memory', summary: `在動態任務鏈「${def.title}」中多次失手，任務宣告失敗。`, importance: 2 },
      ])
      const pc = pcOf(state)
      const stChange = changeStamina(pc, pen.stamina_delta)
      if (stChange.after !== stChange.before) {
        ;(report.changes.stamina ??= []).push({ actor: pc.id, ...stChange, reason: `任務鏈「${def.title}」失敗受挫` })
      }
      lines.push(`動態任務鏈「${def.title}」宣告失敗${notes.length ? `（代價：${notes.join('，')}，體力 ${pen.stamina_delta}）` : ''}。`)
    }
  } else if (status === 'completed') {
    report.changes.merit = (report.changes.merit ?? 0) + (def.merit ?? storyMerit())
    if (def.rewards?.length) {
      const notes = applyEffects(state, report, def.rewards.map((e) => (e.type === 'perk' && !e.source ? { ...e, source: `完成特殊任務「${def.title}」` } : e)))
      const money = def.rewards.filter((r) => r.type === 'money').reduce((s, r) => s + (r as { amount: number }).amount, 0)
      lines.push(`完成特殊任務「${def.title}」${money ? `，得到 ${formatMoney(money)}` : ''}${notes.length ? `：${notes.join('，')}` : ''}。`)
    } else {
      lines.push(`完成特殊任務「${def.title}」。`)
    }
  } else {
    lines.push(`特殊任務「${def.title}」失敗了。`)
  }
  for (const g of [...(progress.guests ?? [])]) leaveGuest(state, report, progress, g, lines)
  log(progress, state, status === 'completed' ? '任務完成' : '任務失敗', undefined, report.time.end)
  report.outcome.tags = [...new Set([...(report.outcome.tags ?? []), status === 'completed' ? '任務完成' : '任務失敗'])]
  if (status === 'completed') syncWorldAges(state)
}

/**
 * 自訂內容刪掉的特殊任務：存檔裡進行中的算中斷，任務同行的夥伴離隊（不然會一直佔著同行的名額）。
 * 劇情計數器的上下限改了：夾回新的範圍。
 * 讀檔時與自訂內容改變之後呼叫。
 */
export function pruneStories(state: GameState) {
  clampCounters(state)
  for (const p of Object.values(state.stories ?? {})) {
    if (p.status !== 'active' || storyDef(p.id, state)) continue
    p.status = 'failed'
    p.ended = { ...state.time }
    for (const g of p.guests ?? []) if (state.party.some((m) => m.id === g && m.bond === 'guest')) leaveParty(state, g, undefined, '任務同行結束')
    p.guests = []
    p.log.push({ time: { ...state.time }, text: '這個特殊任務已經不存在，任務中斷' })
  }
  failStoriesOnDeath(state)
  // 舊存檔：臨時地圖裡的任務點，地圖已經不在了（以前離開就刪掉）
  for (const p of Object.values(state.stories ?? {})) {
    const def = p.status === 'active' ? storyDef(p.id, state) : undefined
    if (!def || state.side?.story === p.id) continue
    if (!sideNodesOpen(state, p.id)) continue
    endQuietly(state, p, '離開了任務的臨時地圖，任務中斷')
  }
}

/** 不經過日誌結束任務（讀檔時整理）：任務同行的夥伴離隊 */
function endQuietly(state: GameState, p: StoryProgress, text: string) {
  p.status = 'failed'
  p.ended = { ...state.time }
  for (const g of p.guests ?? []) if (state.party.some((m) => m.id === g && m.bond === 'guest')) leaveParty(state, g, undefined, '任務同行結束')
  p.guests = []
  p.log.push({ time: { ...state.time }, text })
}

// ---- 角色死亡 ----

/**
 * 任務需要的固定 NPC：開頭的角色、任務同行，還沒結束的任務點要找、要加入的人。
 * 敵對的角色除外（本來就可能被打倒），這個任務自己寫了會死去的角色也除外（故事裡的死亡，見 storyDeath）。
 */
export function neededNpcs(def: StoryDef, p: Pick<StoryProgress, 'done' | 'guests'>): string[] {
  const outcomes = (n: StoryNode) => [n.success, n.fail, ...(n.options ?? []).flatMap((o) => [o.success, o.fail])]
  const foes = new Set([...def.nodes.flatMap((n) => n.foes ?? []), ...def.nodes.flatMap((n) => outcomes(n).flatMap((o) => o?.deaths ?? []))])
  const ids: (string | undefined)[] = [def.start.kind === 'npc' ? def.start.npc : undefined, ...(p.guests ?? [])]
  for (const n of def.nodes) {
    if (p.done.includes(n.id)) continue
    const outs = outcomes(n)
    ids.push(n.at.npc, ...outs.map((o) => o?.join))
    for (const o of outs) for (const e of o?.effects ?? []) if (e.type === 'companion' && typeof e.npc === 'string') ids.push(e.npc)
  }
  return [...new Set(ids.filter((x): x is string => !!x))].filter((id) => !foes.has(id))
}

/** 故事裡的死亡（結果的 deaths）：標記死亡、離開隊伍與名單；需要他的「其他」任務失敗（這個任務自己照常進行） */
function storyDeath(state: GameState, report: Report, def: StoryDef, id: string, lines: string[]) {
  const rec = npcRecord(state, id)
  if (!rec || rec.dead) return
  const stored = state.npcs?.[rec.id] ?? registerNpc(state, JSON.parse(JSON.stringify(rec)) as NpcRecord)
  stored.dead = true
  delete stored.at
  for (const r of Object.values(state.rosters ?? {})) r.members = r.members.filter((x) => x !== rec.id)
  if (state.party.some((m) => m.id === rec.id && !m.isPlayer)) leaveParty(state, rec.id, report, '死去')
  state.party = state.party.filter((m) => m.id !== rec.id || m.isPlayer)
  for (const p of Object.values(state.stories ?? {})) {
    const other = p.status === 'active' && p.id !== def.id ? storyDef(p.id, state) : undefined
    if (!other || !neededNpcs(other, p).includes(rec.id)) continue
    log(p, state, `${rec.name}死了，特殊任務「${other.title}」沒辦法繼續`)
    finishStory(state, report, p, other, 'failed', lines)
  }
}

/** 任務需要的角色死了：任務失敗。有報告時寫進報告（處決、戰鬥），沒有時（讀檔）直接結束 */
export function failStoriesOnDeath(state: GameState, report?: Report) {
  for (const p of Object.values(state.stories ?? {})) {
    const def = p.status === 'active' ? storyDef(p.id, state) : undefined
    if (!def) continue
    const dead = neededNpcs(def, p).map((id) => npcRecord(state, id)).find((r) => r?.dead)
    if (!dead) continue
    const why = `${dead.name}死了，特殊任務「${def.title}」沒辦法繼續`
    if (!report) {
      endQuietly(state, p, why)
      continue
    }
    const lines: string[] = []
    log(p, state, why)
    finishStory(state, report, p, def, 'failed', lines)
    report.outcome.summary = `${report.outcome.summary ?? ''}${why}。${lines.join('')}`
  }
}

/** 這個任務還有沒完成的臨時地圖任務點 */
export function sideNodesOpen(state: GameState, id: string): boolean {
  return activeNodes(state).some((n) => n.def.id === id && n.node.at.where === 'side')
}

/** 放棄進行中的任務（why：不是玩家自己放棄時的原因，例如離開了任務的臨時地圖） */
export function abandonStory(state: GameState, id: string, why?: string): Report {
  const progress = state.stories?.[id]
  const def = storyDef(id, state)
  if (!progress || progress.status !== 'active' || !def) throw new Error('沒有進行中的這個任務')
  const report = storyReport(state, def, 'failed', 0)
  const lines: string[] = []
  if (why) log(progress, state, why)
  finishStory(state, report, progress, def, 'failed', lines)
  report.outcome = { ...report.outcome, result: 'neutral', summary: `${why ? `${why}，` : ''}放棄了特殊任務「${def.title}」。${lines.slice(1).join('')}` }
  report.narration = { length: 'short' }
  const committed = commitReport(state, report)
  refreshStoryMarkers(state)
  return committed
}

/** 過了期限（time_limit）的任務：失敗（deadlines.ts） */
export function expireStory(state: GameState, id: string): Report {
  const progress = state.stories?.[id]
  const def = storyDef(id, state)
  if (!progress || progress.status !== 'active' || !def) throw new Error('沒有進行中的這個任務')
  const report = storyReport(state, def, 'failed', 0)
  const lines: string[] = []
  finishStory(state, report, progress, def, 'failed', lines)
  log(progress, state, '過了期限')
  report.outcome = { ...report.outcome, result: 'failure', summary: `特殊任務「${def.title}」過了期限，失敗了。${lines.slice(1).join('')}`, tags: [...new Set([...(report.outcome.tags ?? []), '任務逾期'])] }
  report.narration = { length: 'short' }
  const committed = commitReport(state, report)
  refreshStoryMarkers(state)
  return committed
}

// ---- 走到任務點：先處理（稍候或放棄） ----

/** 任務點所在的「這裡」：按了稍候之後，離開這裡再回來才會再觸發 */
function placeKey(state: GameState, n: ActiveNode): string {
  const area = currentArea(state)
  const p = position(state)
  switch (n.node.at.where) {
    case 'road': return state.road ? `road:${state.road.from}>${state.road.to}@${state.road.start.day}:${state.road.start.hour ?? 0}` : 'road'
    case 'settlement': return `town:${area.location}`
    case 'npc': return `npc:${area.key}`
    default: return `${area.key}@${p.x},${p.y}`
  }
}

/** 這個任務點在這裡按過稍候（或剛試過沒有進展） */
export function waitingHere(state: GameState, n: ActiveNode): boolean {
  return state.storyWaits?.[n.ref] === placeKey(state, n)
}

function waitHere(state: GameState, ref: string) {
  const n = activeNodes(state).find((x) => x.ref === ref)
  if (!n || !nodeIsHere(state, n)) return
  const open = new Set(activeNodes(state).map((x) => x.ref))
  // 結束的任務點不用記
  state.storyWaits = Object.fromEntries(Object.entries(state.storyWaits ?? {}).filter(([k]) => open.has(k)))
  state.storyWaits[ref] = placeKey(state, n)
}

/** 離開了按過稍候的地方：忘掉那次稍候，之後再來會再觸發（每個動作之後呼叫） */
export function forgetStoryWaits(state: GameState) {
  if (!state.storyWaits) return
  const here = new Map(nodesHere(state).map((n) => [n.ref, placeKey(state, n)]))
  for (const [ref, key] of Object.entries(state.storyWaits)) if (here.get(ref) !== key) delete state.storyWaits[ref]
  if (!Object.keys(state.storyWaits).length) delete state.storyWaits
}

/** 擋住移動、休息的任務點：在這裡、還沒按稍候的第一個（可重用已算好的 people 避免重複掃描全圖 NPC） */
export function blockingNode(state: GameState, people?: PresentNpc[]): ActiveNode | undefined {
  if (state.combat || state.pendingAction) return undefined
  return nodesHere(state, people).find((n) => n.ref !== 'deprived_prologue:return_barracks' && !waitingHere(state, n))
}

/** 不緊急的任務點：這次先略過（不記事件），離開這裡之後再來還會觸發 */
export function waitStory(state: GameState, ref: string) {
  const n = active(state, ref)
  if (n.node.urgent) throw new Error('這個任務點很緊急，不能稍候，只能處理或放棄')
  if (!nodeIsHere(state, n)) throw new Error('要在任務點才能進行')
  waitHere(state, ref)
}

// ---- 近郊與地下城的任務點（⭐） ----

function layerId(area: Area): DungeonLayerId | undefined {
  return area.kind === 'dungeon' ? DUNGEON_LAYERS[area.layer ?? 0]?.id as DungeonLayerId : undefined
}

/** 這一區該有哪些任務點 */
function markersFor(state: GameState, area: Area): string[] {
  return activeNodes(state)
    .filter(({ def, node }) => (node.at.where === 'side' && area.kind === 'side' && state.side?.area === area.key && state.side.story === def.id && (!node.at.side_map || node.at.side_map === area.template))
      || (node.at.where === 'special' && area.kind === 'special' && node.at.special_map === area.special) || (node.at.location === area.location && (
      (node.at.where === 'outskirts' && area.kind === 'wild') ||
      (node.at.where === 'dungeon' && area.kind === 'dungeon' && (node.at.layer ?? 'outskirts') === layerId(area)))))
    .map((n) => n.ref)
}

/** 任務點可安全投放的開闊地面（涵蓋所有近郊手繪地形與城鎮／特殊地圖地板；採本地常量避免與 grid.ts 循環載入初始化順序問題） */
const STORY_GROUND_KINDS = new Set<string>([
  'floor', 'grass', 'tallgrass', 'trail', 'road', 'path', 'square', 'sand', 'snow', 'ruins',
  'grave_ground', 'castle_floor', 'ash_ground', 'swamp_ground',
])
/** 任務標題／正文指向河岸、河灘、渡口等水邊地貌時，近郊投放優先挑水邊可達格 */
const WATER_OUTSKIRTS_RE = /河灘|河岸|河灣|渡口|溪邊|河邊|海灘|岸邊|湖畔|碼頭|泉邊|水邊/

/** 取得這一區可供玩家進入的起點格索引集合（供 BFS 篩除孤島死角） */
function storyEntryIndices(area: Area): number[] {
  const starts: number[] = []
  if (area.kind === 'special' && area.special) {
    const def = specialMaps[area.special]
    if (def) {
      const ent = entryOf(area, def)
      starts.push(ent.y * area.width + ent.x)
    }
    for (const ep of endpointsIn(area.key)) starts.push(ep.y * area.width + ep.x)
  }
  area.cells.forEach((c, i) => {
    if (c.kind === 'exit' || c.kind === 'stairs_up') starts.push(i)
  })
  return starts
}

/** 篩選出靠近水格／橋樑（曼哈頓距離 <= maxDist）的候選格 */
function pickWatersideSpots(area: Area, candidates: number[]): number[] {
  const waters: { x: number; y: number }[] = []
  for (let i = 0; i < area.cells.length; i++) {
    const k = area.cells[i]?.kind
    if (k === 'water' || k === 'bridge') {
      waters.push({ x: i % area.width, y: Math.floor(i / area.width) })
    }
  }
  if (!waters.length) return []
  for (const maxDist of [2, 3]) {
    const near = candidates.filter((idx) => {
      const x = idx % area.width
      const y = Math.floor(idx / area.width)
      return waters.some((w) => Math.abs(w.x - x) + Math.abs(w.y - y) <= maxDist)
    })
    if (near.length) return near
  }
  return []
}

/** 在近郊或地下城的一層放上任務點（已經有的保留；保證所有手繪地形都放得進去且從入口可達） */
export function ensureStoryMarkers(state: GameState, area: Area, rng: Rng) {
  if (area.kind === 'settlement' || area.kind === 'home' || area.kind === 'road') return
  const have = new Set(area.cells.map((c) => c.storyNode).filter(Boolean))
  const entry = area.cells.findIndex((c) => c.kind === 'exit' || c.kind === 'stairs_up')
  // 特殊地圖：通道的端點（關著時是空地）不放任務點
  const avoid = new Set(area.kind === 'special' ? endpointsIn(area.key).map((e) => e.y * area.width + e.x) : [])
  const starts = storyEntryIndices(area)
  const reachable = starts.length ? reachableCellIndices(area, starts) : null
  const activeByRef = new Map(activeNodes(state).map((n) => [n.ref, n]))
  const isFreeSpot = (i: number) => i !== entry && i !== entry - area.width && !avoid.has(i)
  const isPlainWalkable = (c: Area['cells'][number]) =>
    walkable(c) &&
    !c.storyNode &&
    !c.questId &&
    c.kind !== 'exit' &&
    c.kind !== 'gate' &&
    c.kind !== 'stairs_up' &&
    c.kind !== 'stairs_down' &&
    c.kind !== 'link' &&
    c.kind !== 'quest'

  for (const ref of markersFor(state, area)) {
    if (have.has(ref)) continue
    const node = activeByRef.get(ref)?.node
    const at = node?.at
    // 固定地圖上指定了格子：放在那一格（不行的格子改成隨機）
    if (area.kind === 'special' && at?.x !== undefined && at.y !== undefined && !storySpotProblem(area.special ?? '', at.x, at.y)) {
      const i = at.y * area.width + at.x
      if (!area.cells[i]?.storyNode) {
        area.cells[i] = { kind: 'quest' as CellKind, storyNode: ref }
        have.add(ref)
        continue
      }
    }
    let free = area.cells
      .map((c, i) => (c.kind === 'floor' && isFreeSpot(i) && !c.storyNode && (!reachable || reachable.has(i)) ? i : -1))
      .filter((i) => i >= 0)
    if (!free.length) {
      free = area.cells
        .map((c, i) => (STORY_GROUND_KINDS.has(c.kind) && isFreeSpot(i) && !c.storyNode && (!reachable || reachable.has(i)) ? i : -1))
        .filter((i) => i >= 0)
    }
    if (!free.length) {
      free = area.cells
        .map((c, i) => (isPlainWalkable(c) && isFreeSpot(i) && (!reachable || reachable.has(i)) ? i : -1))
        .filter((i) => i >= 0)
    }
    if (!free.length) {
      free = area.cells
        .map((c, i) => (STORY_GROUND_KINDS.has(c.kind) && isFreeSpot(i) && !c.storyNode ? i : -1))
        .filter((i) => i >= 0)
    }
    if (!free.length) return
    // 近郊水邊主題任務（河岸／河灘／渡口／河灣等）：優先放在水邊可達空地
    if (area.kind === 'wild' && node && WATER_OUTSKIRTS_RE.test(`${node.title ?? ''} ${node.text ?? ''}`)) {
      const nearWater = pickWatersideSpots(area, free)
      if (nearWater.length) free = nearWater
    }
    const i = free[rng.int(0, free.length - 1)]!
    area.cells[i] = { kind: 'quest' as CellKind, storyNode: ref }
    have.add(ref)
  }
}

/**
 * 「條件成立時自動開始」的任務（start.kind = auto）：條件（等級、劇情旗標……，和其他開頭一樣用 canStart）成立就開始，
 * 各自寫一則日誌。整理任務點時（接任務、任務點結束、戰鬥結束）、每個動作之後與讀檔時（stores/game.ts）都會檢查。
 * 每個動作都會呼叫：只看 auto 開頭、還沒開始的任務（清單依內容版本快取），通常一個都不用檢查
 */
export function startAutoStories(state: GameState): Report[] {
  const out: Report[] = []
  for (const def of autoStories()) {
    if (!state.stories?.[def.id] && canStart(state, def)) out.push(startStory(state, def.id))
  }
  return out
}

let autoIndex: { rev: number; list: StoryDef[]; auto: StoryDef[] } | undefined
function autoStories(): StoryDef[] {
  const cur = autoIndex
  if (cur && cur.rev === contentRevision() && cur.list.length === stories.length && cur.list.every((d, i) => stories[i] === d)) return cur.auto
  return (autoIndex = { rev: contentRevision(), list: stories.slice(), auto: stories.filter((d) => d.start.kind === 'auto') }).auto
}

/** 冒險筆記上現在成立的提示（StoryDef.hints） */
export function storyHints(state: GameState, def: Pick<StoryDef, 'hints'>): string[] {
  return (def.hints ?? []).filter((h) => condMet(state, h.requires)).map((h) => pcWords(state, h.text))
}

/** 重新整理已經生成的區域：補上新解鎖的任務點、拿掉結束或舊存檔掉進孤島死角的任務點（先開始條件成立的自動任務） */
export function refreshStoryMarkers(state: GameState) {
  startAutoStories(state)
  const activeByRef = new Map(activeNodes(state).map((n) => [n.ref, n]))
  for (const area of Object.values(state.areas ?? {})) {
    const want = new Set(markersFor(state, area))
    const starts = area.kind === 'wild' || area.kind === 'dungeon' || area.kind === 'side' || area.kind === 'special'
      ? storyEntryIndices(area)
      : []
    const reachable = starts.length ? reachableCellIndices(area, starts) : null
    area.cells.forEach((c, i) => {
      if (!c.storyNode) return
      if (!want.has(c.storyNode)) {
        area.cells[i] = { kind: 'floor' }
        return
      }
      // 舊存檔若不慎把隨機任務點放到不可達孤島上，清掉交給 ensureStoryMarkers 重放到可達格
      if (reachable && !reachable.has(i)) {
        const at = activeByRef.get(c.storyNode)?.node.at
        const pinned = area.kind === 'special' && at?.x !== undefined && at.y !== undefined && i === at.y * area.width + at.x
        if (!pinned) area.cells[i] = { kind: 'floor' }
      }
    })
    withRng(state, (rng) => ensureStoryMarkers(state, area, rng))
  }
}

// ---- 在場的友方站在哪裡 ----

/** 任務定義裡列為友方的人（任務點的 allies 合起來；依定義物件記住，自訂內容換掉定義時自然重算） */
const storyAllyCache = new WeakMap<StoryDef, Set<string>>()
function storyAllies(def: StoryDef): Set<string> {
  let set = storyAllyCache.get(def)
  if (!set) {
    set = new Set(def.nodes.flatMap((n) => n.allies ?? []))
    storyAllyCache.set(def, set)
  }
  return set
}

export type AllyPlacements = Map<string, { area: string; x: number; y: number }>

/**
 * 所有任務點在場的友方固定 NPC 現在站在哪一格（npc id → 位置）：近郊、地下城、臨時地圖的 ⭐ 旁邊，聚落裡任務點的設施上（任何區塊）。
 * 任務點還沒解鎖、已經結束，或那一區還沒生成的不列（照平常的出沒）。一次算好給一整批 NPC 用（peopleHere），不要每個人各算一次
 */
export function allyPlacements(state: GameState): AllyPlacements {
  const out: AllyPlacements = new Map()
  // 先便宜地看有沒有進行中的任務有友方
  const any = Object.values(state.stories ?? {}).some((p) => {
    if (p.status !== 'active') return false
    const def = storyDef(p.id, state)
    return !!def && storyAllies(def).size > 0
  })
  if (!any) return out
  for (const n of activeNodes(state)) {
    const allies = n.node.allies?.filter((id) => !out.has(id))
    if (!allies?.length) continue
    const at = allyNodePlace(state, n)
    if (at) for (const id of allies) out.set(id, at)
  }
  return out
}

/** 這個任務點的友方站的地方（找不到時 undefined） */
function allyNodePlace(state: GameState, n: ActiveNode): { area: string; x: number; y: number } | undefined {
  const at = n.node.at
  if (at.where === 'outskirts' || at.where === 'dungeon' || at.where === 'side' || at.where === 'special') {
    for (const area of Object.values(state.areas ?? {})) {
      const i = area.cells.findIndex((c) => c.storyNode === n.ref)
      if (i >= 0) return { area: area.key, ...besideCell(area, i) }
    }
    return undefined
  }
  if ((at.where === 'cell' || at.where === 'settlement') && at.location) {
    const kind = (at.where === 'cell' ? at.cell : 'gate') as CellKind
    const keys = blockKeys(at.location)
    for (const key of keys) {
      const area = getArea(state, key)
      const i = area.cells.findIndex((c) => c.kind === kind)
      if (i >= 0) return { area: key, x: i % area.width, y: Math.floor(i / area.width) }
    }
    for (const key of keys) {
      const area = getArea(state, key)
      const i = area.cells.findIndex((c) => c.kind !== 'bldg' && effectiveKind(c) === kind)
      if (i >= 0) return { area: key, x: i % area.width, y: Math.floor(i / area.width) }
    }
  }
  return undefined
}

/**
 * 一位任務點在場的友方現在站在哪一格（見 allyPlacements）。allies：已經算好的整批（同一次查很多人時傳進來）
 */
export function allyPlacement(state: GameState, npcId: string, allies?: AllyPlacements): { area: string; x: number; y: number } | undefined {
  if (allies) return allies.get(npcId)
  // 單獨查一個人：先便宜地看有沒有進行中的任務把這個人列為友方
  const listed = Object.values(state.stories ?? {}).some((p) => {
    if (p.status !== 'active') return false
    const def = storyDef(p.id, state)
    return !!def && storyAllies(def).has(npcId)
  })
  return listed ? allyPlacements(state).get(npcId) : undefined
}

/** ⭐ 旁邊一格可以站的地方（沒有時就是 ⭐ 本身） */
function besideCell(area: Area, i: number): { x: number; y: number } {
  const x = i % area.width
  const y = Math.floor(i / area.width)
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1]] as const) {
    const nx = x + dx
    const ny = y + dy
    const c = nx >= 0 && ny >= 0 && nx < area.width && ny < area.height ? area.cells[ny * area.width + nx] : undefined
    if (c && c.kind !== 'wall' && c.kind !== 'water') return { x: nx, y: ny }
  }
  return { x, y }
}

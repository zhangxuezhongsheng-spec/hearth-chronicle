// 長休營地專屬特殊地圖（按地點差異化格局與家具飾品）：
// - 旅店客房（camp/inn）：暖木地板、壁爐、雙木床、圓桌與酒桶、書架、盆栽
// - 野外營地（camp/wild）：林間草地、四周古樹岩石、中心篝火（safe）、睡袋鋪蓋（bed）、補給貨車與木箱
// - 地下城安全房（camp/safe）：古堡石磚、火把石壁、中央火盆（safe）、行軍床鋪（bed）、武器架與木貨箱
// - 溫馨私宅（camp/home）：木地板與大片織毯、石砌壁爐、雕花大床、書架、餐桌與綠植
// 在長休特殊地圖中，所有隊友都會現身在營地各處，主角可自由走動並與每一位隊友對話聊天，或走到床鋪／點擊按鈕入睡迎接新的一天。

import { locationById } from './data'
import type { Area, Cell, CellKind } from './grid'
import { storeArea } from './grid'
import { npcKind, npcRecord } from './npcs'
import type { PresentNpc } from './population'
import type { RestPlace } from './rest'
import type { GameState, NpcRecord } from './types'

export const CAMP_AREA_PREFIX = 'camp/'

export function isCampAreaKey(key: string | undefined | null): boolean {
  return !!key && key.startsWith(CAMP_AREA_PREFIX)
}

export function isInCampMap(state: GameState | null | undefined): boolean {
  return !!state?.campSession && isCampAreaKey(state.position?.area)
}

interface CampTemplate {
  key: string
  name: string
  subtitle: string
  width: number
  height: number
  indoor: boolean
  entry: { x: number; y: number }
  bedSpots: { x: number; y: number }[]
  companionSpots: { x: number; y: number; activity: string }[]
  rows: string[]
  legend: Record<string, CellKind>
}

const CAMP_TEMPLATES: Record<'inn' | 'camp' | 'safe' | 'home', CampTemplate> = {
  inn: {
    key: 'camp/inn',
    name: '旅店客房・長休之夜',
    subtitle: '壁爐火光搖曳，暖茶與木桌讓疲憊的隊伍得以卸下盔甲促膝長談。',
    width: 13,
    height: 9,
    indoor: true,
    entry: { x: 6, y: 6 },
    bedSpots: [{ x: 2, y: 2 }, { x: 10, y: 2 }],
    companionSpots: [
      { x: 4, y: 4, activity: '坐在圓桌旁小口啜飲暖茶，輕輕晃著腳' },
      { x: 8, y: 4, activity: '靠在壁爐邊擦拭隨身武器，火光映在眉眼間' },
      { x: 6, y: 2, activity: '望著窗外灑進客房的月光，安靜整理行囊' },
      { x: 9, y: 6, activity: '倚在木書架旁翻看旅途札記' },
      { x: 3, y: 6, activity: '在床邊解開披風，舒展微酸的肩膀' },
    ],
    legend: {
      '#': 'wall',
      '.': 'floor',
      'c': 'carpet',
      'F': 'fireplace',
      'B': 'bed',
      'N': 'nightstand',
      'T': 'table',
      'K': 'barrel',
      'S': 'shelf',
      'P': 'plant',
      'E': 'exit',
    },
    rows: [
      '#####FFF#####',
      '#BN..ccc..NB#',
      '#B...ccc...B#',
      '#P..ccccc..S#',
      '#...ccTcc...#',
      '#K..ccccc..S#',
      '#P...ccc...K#',
      '#.....E.....#',
      '#############',
    ],
  },
  camp: {
    key: 'camp/wild',
    name: '星夜林間營地',
    subtitle: '篝火噼啪作響，火星隨夜風飄向星海，隊友圍坐營火各自歇息。',
    width: 15,
    height: 11,
    indoor: false,
    entry: { x: 7, y: 8 },
    bedSpots: [{ x: 4, y: 4 }, { x: 10, y: 4 }],
    companionSpots: [
      { x: 6, y: 5, activity: '蹲在篝火邊撥動柴火，烘暖微涼的雙手' },
      { x: 9, y: 5, activity: '靠著補給木箱仰望漫天繁星' },
      { x: 7, y: 3, activity: '在行軍鋪蓋旁替武器上油保養' },
      { x: 4, y: 7, activity: '守在營地外沿留意夜林動靜' },
      { x: 10, y: 7, activity: '分裝乾糧與清水，準備明日行囊' },
    ],
    legend: {
      'T': 'tree',
      'R': 'rock',
      'b': 'bush',
      ',': 'grass',
      '.': 'trail',
      'H': 'safe',
      'B': 'bed',
      'C': 'cart',
      'X': 'crate',
      'W': 'weapon_rack',
      'E': 'exit',
    },
    rows: [
      'TTTRTTTTTTTRTTT',
      'T,,b,,,,,,,b,,T',
      'T,R...,,,...R,T',
      'T,,..W...X..,,T',
      'T,,.B..H..B.,,T',
      'T,,...,,,...,,T',
      'T,,C.......X,,T',
      'T,,b..,,,..b,,T',
      'T,,...,,,...,,T',
      'TTR,,,.E.,,,RTT',
      'TTTTTTTTTTTTTTT',
    ],
  },
  safe: {
    key: 'camp/safe',
    name: '地下城安全房・火盆庇護所',
    subtitle: '厚重石門隔開幽暗走廊，中央火盆散發著令人安心的暖意。',
    width: 13,
    height: 9,
    indoor: true,
    entry: { x: 6, y: 6 },
    bedSpots: [{ x: 2, y: 2 }, { x: 10, y: 2 }],
    companionSpots: [
      { x: 5, y: 4, activity: '靠在火盆邊檢視護甲裂痕與傷口繃帶' },
      { x: 8, y: 4, activity: '倚著石柱凝神調息，耳聽門外微響' },
      { x: 4, y: 2, activity: '在武器架旁重新纏緊劍柄布條' },
      { x: 9, y: 6, activity: '清點從地下城搜刮來的物資箱' },
      { x: 3, y: 6, activity: '坐在行軍毯上靜靜平復呼吸' },
    ],
    legend: {
      '#': 'wall',
      'L': 'torch_wall',
      '.': 'castle_floor',
      'H': 'safe',
      'B': 'bed',
      'W': 'weapon_rack',
      'X': 'crate',
      'K': 'barrel',
      'E': 'exit',
    },
    rows: [
      '##L###L###L##',
      '#B.W.....X.B#',
      '#B.........B#',
      '#....,,,....#',
      '#.....H.....#',
      '#K.........X#',
      '#X.........K#',
      '#.....E.....#',
      '#############',
    ].map((r) => r.replace(/,/g, '.')),
  },
  home: {
    key: 'camp/home',
    name: '自家宅邸・暖爐居室',
    subtitle: '回到屬於自己的溫暖港灣，爐火融融，連空氣都透著安心的茶香。',
    width: 13,
    height: 9,
    indoor: true,
    entry: { x: 6, y: 6 },
    bedSpots: [{ x: 2, y: 2 }, { x: 3, y: 2 }],
    companionSpots: [
      { x: 5, y: 4, activity: '坐在織毯暖爐旁悠閒品茗，眉眼舒展' },
      { x: 8, y: 4, activity: '在木桌旁整理今天帶回家的戰利品' },
      { x: 9, y: 2, activity: '在書架前挑選睡前要看的藏書' },
      { x: 4, y: 6, activity: '替窗邊盆栽澆水，嘴角帶著淺笑' },
      { x: 9, y: 6, activity: '坐在桌旁翻閱手繪地圖，暢想明天的去處' },
    ],
    legend: {
      '#': 'wall',
      '.': 'floor',
      'c': 'carpet',
      'F': 'fireplace',
      'B': 'bed',
      'N': 'nightstand',
      'T': 'table',
      'S': 'shelf',
      'P': 'plant',
      'K': 'barrel',
      'E': 'exit',
    },
    rows: [
      '#####FFF#####',
      '#BBN.ccc.SSP#',
      '#BB..ccc...S#',
      '#P..ccccc..P#',
      '#...ccTcc...#',
      '#P..ccccc..K#',
      '#S...ccc...P#',
      '#.....E.....#',
      '#############',
    ],
  },
}

export function campTemplateFor(place: RestPlace): CampTemplate {
  if (place === 'camp') return CAMP_TEMPLATES.camp
  if (place === 'safe') return CAMP_TEMPLATES.safe
  if (place === 'barracks') return { ...CAMP_TEMPLATES.safe, key: 'camp/barracks', name: '奴隸營房・長休之夜', subtitle: '石牆環繞的簡陋營房裡，大家圍著床鋪休息。' }
  if (place === 'home') return CAMP_TEMPLATES.home
  return CAMP_TEMPLATES.inn
}

export function buildCampArea(state: GameState, place: RestPlace): Area {
  const tpl = campTemplateFor(place)
  const loc = locationById(state.location)
  const cells: Cell[] = []
  for (let y = 0; y < tpl.height; y++) {
    const row = tpl.rows[y] ?? ''
    for (let x = 0; x < tpl.width; x++) {
      const ch = row[x] ?? '#'
      const kind: CellKind = tpl.legend[ch] ?? 'floor'
      cells.push({ kind, seen: true })
    }
  }
  return {
    key: tpl.key,
    kind: 'special',
    location: state.location,
    name: `${loc.name}・${tpl.name}`,
    width: tpl.width,
    height: tpl.height,
    cells,
    revealed: Array.from({ length: tpl.width * tpl.height }, (_, i) => i),
    lighting: 'lit',
    indoor: tpl.indoor,
    day: state.time.day,
  }
}

/** 進入長休專屬特殊地圖（記錄原地點與原座標，結束長休時精確還原） */
export function enterCampMap(state: GameState, place: RestPlace, playedEventIds: string[] = []): Area {
  const tpl = campTemplateFor(place)
  const prev = state.campSession
  const alreadyInSameCamp = !!prev && isCampAreaKey(state.position?.area) && prev.campAreaKey === tpl.key
  const returnLocation = prev?.returnLocation ?? state.location
  // 防護：絕不把 returnPosition 誤記成 camp/*（避免退出重進或重複進入時 exitCampMap 還原回已被刪除的營地而報錯）
  const fallbackPos = { area: `${returnLocation}/gate`, x: 1, y: 1 }
  const rawPos = state.position && !isCampAreaKey(state.position.area)
    ? { area: state.position.area, x: state.position.x, y: state.position.y }
    : fallbackPos
  const returnPosition = prev?.returnPosition && !isCampAreaKey(prev.returnPosition.area)
    ? prev.returnPosition
    : rawPos
  const area = alreadyInSameCamp && state.areas?.[tpl.key] ? state.areas[tpl.key]! : buildCampArea(state, place)
  storeArea(state, area)
  const mergedPlayed = [...new Set([...(prev?.playedEventIds ?? []), ...playedEventIds])]
  state.campSession = {
    place,
    campAreaKey: area.key,
    returnLocation,
    returnPosition,
    enteredDay: prev?.enteredDay ?? state.time.day,
    playedEventIds: mergedPlayed,
    talkedNpcs: prev?.talkedNpcs ?? [],
    actionsLeft: prev?.actionsLeft ?? 2,
    doneActions: prev?.doneActions ?? [],
    pendingBuffs: prev?.pendingBuffs ?? [],
    watchMemberId: prev?.watchMemberId,
    diceGamesPlayed: prev?.diceGamesPlayed ?? 0,
    activityLog: prev?.activityLog ?? [],
  }
  if (!alreadyInSameCamp) {
    state.position = { area: area.key, x: tpl.entry.x, y: tpl.entry.y }
  }
  return area
}

/** 讀檔／退出重進防護：若存檔停在長休營地但 areas[campAreaKey] 缺失，即時重建該營地地圖；若位置已不在營地則清掉殘留 campSession */
export function ensureCampAreaPresent(state: GameState): void {
  const session = state.campSession
  if (!session) {
    if (isCampAreaKey(state.position?.area)) {
      delete state.position
    }
    return
  }
  if (isCampAreaKey(state.position?.area)) {
    const key = session.campAreaKey || state.position!.area
    if (!state.areas?.[key]) {
      const rebuilt = buildCampArea(state, session.place ?? 'inn')
      storeArea(state, rebuilt)
      session.campAreaKey = rebuilt.key
      state.position = { area: rebuilt.key, x: state.position!.x, y: state.position!.y }
    }
    if (!session.returnLocation) session.returnLocation = state.location
    if (!session.returnPosition || isCampAreaKey(session.returnPosition.area)) {
      session.returnPosition = { area: `${session.returnLocation}/gate`, x: 1, y: 1 }
    }
  } else {
    // 位置已不在營地卻還殘留舊 campSession（舊版壞檔）：安全清除避免後續長休異常
    if (session.campAreaKey && state.areas?.[session.campAreaKey]) {
      delete state.areas[session.campAreaKey]
    }
    state.campSession = null
  }
}

/** 離開長休專屬特殊地圖並無縫還原回長休前的原地點與原座標 */
export function exitCampMap(state: GameState): void {
  const session = state.campSession
  if (!session) return
  if (session.returnLocation) {
    state.location = session.returnLocation
  }
  if (session.returnPosition && !isCampAreaKey(session.returnPosition.area)) {
    state.position = { ...session.returnPosition }
  } else {
    delete state.position
  }
  if (state.areas?.[session.campAreaKey]) {
    delete state.areas[session.campAreaKey]
  }
  state.campSession = null
}

/** 在長休專屬地圖中，將所有非主角隊友實體化為可走近對話的 PresentNpc 清單 */
export function campPeopleHere(state: GameState, area: Area, playerPos: { x: number; y: number }): PresentNpc[] {
  const place = state.campSession?.place ?? 'inn'
  const tpl = campTemplateFor(place)
  const companions = state.party.filter((m) => !m.isPlayer)
  const out: PresentNpc[] = []

  companions.forEach((m, idx) => {
    const spot = tpl.companionSpots[idx % tpl.companionSpots.length]!
    const existing = npcRecord(state, m.id)
    const rec: NpcRecord = existing ?? {
      id: m.id,
      name: m.name,
      gender: m.gender,
      race: m.race,
      class: m.class,
      level: m.level,
      location: state.location,
      hire_cc: 0,
      personality: m.personality ?? '',
      appearance: m.appearance ?? '',
      character: m,
    }
    const x = Math.max(1, Math.min(area.width - 2, spot.x))
    const y = Math.max(1, Math.min(area.height - 2, spot.y))
    out.push({
      rec,
      kind: npcKind(rec),
      staff: false,
      x,
      y,
      dist: Math.max(Math.abs(x - playerPos.x), Math.abs(y - playerPos.y)),
      scheduleActivity: spot.activity,
    })
  })
  return out.sort((a, b) => a.dist - b.dist || a.rec.name.localeCompare(b.rec.name))
}

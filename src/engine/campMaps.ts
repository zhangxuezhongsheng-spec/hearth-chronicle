// 2.5D 沙盒長休營地系統（按地點提供 4 套寬敞精緻的專屬營地格局與實體設施互動）：
// - 旅店豪華套房（camp/inn，21×15）：暖木地板、紅金地毯、壁爐烹飪灶台、東側骰子棋盤桌、四柱大床區、營地編隊整備案
// - 星夜林間大營地（camp/wild，23×17）：開闊林間草地、四周古樹奇岩與補給篷車、中央篝火吊鍋灶、露天骰子棋盤台、四頂彩色帳篷、行軍編隊旗案
// - 自家宅邸暖爐大廳（camp/home，21×15）：挑高客廳與藍金織毯、自宅大磚灶廚房、紅木棋盤茶桌、雕花臥榻、家務編隊書案
// - 地下城火盆庇護大廳（camp/safe，21×15，含 camp/barracks 奴隸營房）：石磚拱廳、壁掛火炬、火盆野炊鍋、石桌骰盤、行軍床排、整備武器架
//
// 核心特色：
// 1. 設施實物互動：走近或點擊地圖上的棋盤桌（投骰子）、烹飪灶台（3D 平底鍋烹飪）、營地編隊案（8 人編隊換班）、床鋪／帳篷（就寢入睡）。
// 2. 每次長休 NPC 隨機站位：全部 7 名非主角同伴（3 戰鬥隊友 + 4 營地備戰／普通人夥伴）每次長休位置都不同，
//    高烹飪夥伴偏向灶台、必有一位同伴坐於棋盤桌旁作為本次預設對弈對手（可隨時切換）。

import { locationById } from './data'
import type { Area, Cell, CellKind } from './grid'
import { storeArea } from './grid'
import { hashString, npcKind, npcRecord } from './npcs'
import { campCompanions, primaryCampSkillOf } from './campRoster'
import type { PresentNpc } from './population'
import type { RestPlace } from './rest'
import { Rng } from './rng'
import type { GameState, NpcRecord } from './types'

export const CAMP_AREA_PREFIX = 'camp/'

export type CampStationKind = 'cook' | 'dice' | 'roster' | 'sleep'
export type CampSpotZone = 'dice' | 'cook' | 'fire' | 'bed' | 'roster' | 'lounge'

export interface CampStationPoint {
  kind: CampStationKind
  x: number
  y: number
  label: string
  hint: string
}

export interface CampCompanionSpot {
  x: number
  y: number
  zone: CampSpotZone
  activity: string
}

export interface CampTemplate {
  key: string
  theme: 'inn' | 'wild' | 'safe' | 'home' | 'barracks'
  name: string
  subtitle: string
  width: number
  height: number
  indoor: boolean
  entry: { x: number; y: number }
  stations: {
    cook: CampStationPoint
    dice: CampStationPoint
    roster: CampStationPoint
    sleep: CampStationPoint[]
  }
  companionSpots: CampCompanionSpot[]
  rows: string[]
  legend: Record<string, CellKind>
}

let campEnterSeq = 0

export function isCampAreaKey(key: string | undefined | null): boolean {
  return !!key && key.startsWith(CAMP_AREA_PREFIX)
}

export function isInCampMap(state: GameState | null | undefined): boolean {
  return !!state?.campSession && isCampAreaKey(state.position?.area)
}

const CAMP_TEMPLATES: Record<'inn' | 'camp' | 'safe' | 'home', CampTemplate> = {
  inn: {
    key: 'camp/inn',
    theme: 'inn',
    name: '旅店豪華套房・長休之夜',
    subtitle: '壁爐火光搖曳，暖灶飄香；東側木桌已擺好骰子棋盤，大家卸下盔甲在寬敞套房裡自在閒談。',
    width: 21,
    height: 15,
    indoor: true,
    entry: { x: 10, y: 12 },
    stations: {
      cook: { kind: 'cook', x: 10, y: 1, label: '🍳 旅店烹飪灶台', hint: '在暖爐鐵鍋旁開火烹飪料理' },
      dice: { kind: 'dice', x: 16, y: 7, label: '🎲 骰子棋盤桌', hint: '拉把椅子坐下玩一局營地快艇骰子' },
      roster: { kind: 'roster', x: 10, y: 10, label: '⚔️ 營地編隊案', hint: '檢視 8 人編隊、輪換出戰與營地後勤加成' },
      sleep: [
        { kind: 'sleep', x: 3, y: 4, label: '🌙 四柱木床・入睡', hint: '躺上暖被結束長休，迎接清晨' },
        { kind: 'sleep', x: 3, y: 9, label: '🌙 客房木床・入睡', hint: '躺上暖被結束長休，迎接清晨' },
      ],
    },
    companionSpots: [
      { x: 15, y: 7, zone: 'dice', activity: '靠在棋盤木桌旁把玩六面木骰，笑著邀人開局' },
      { x: 17, y: 7, zone: 'dice', activity: '趴在骰子棋盤旁研究點數走勢，興致勃勃' },
      { x: 9, y: 2, zone: 'cook', activity: '守在暖爐灶台旁照看燉湯火候，聞香試味' },
      { x: 11, y: 2, zone: 'cook', activity: '在灶台邊切備香料與蔬菜，手腳俐落' },
      { x: 10, y: 5, zone: 'fire', activity: '坐在中央紅金織毯旁烘暖雙手，輕聲閒聊' },
      { x: 7, y: 6, zone: 'lounge', activity: '捧著熱茶在暖燈下舒展肩背，回憶今日見聞' },
      { x: 13, y: 5, zone: 'lounge', activity: '倚在木柱邊哼著輕快小調，神態放鬆' },
      { x: 5, y: 4, zone: 'bed', activity: '坐在四柱木床邊整理斗篷與貼身行囊' },
      { x: 5, y: 9, zone: 'bed', activity: '在書架前翻閱旅途札記與星象手稿' },
      { x: 8, y: 10, zone: 'roster', activity: '俯身看著編隊行軍圖，盤算明天的路線' },
      { x: 14, y: 11, zone: 'lounge', activity: '靠在酒桶旁擦拭武器，酒香與火光相映' },
    ],
    legend: {
      '#': 'wall',
      '.': 'floor',
      'c': 'carpet',
      'F': 'fireplace',
      'C': 'fireplace',
      'D': 'table',
      'R': 'board',
      'B': 'bed',
      'N': 'nightstand',
      'T': 'table',
      'K': 'barrel',
      'S': 'shelf',
      'P': 'plant',
      'W': 'weapon_rack',
      'E': 'exit',
    },
    rows: [
      '#########FFF#########',
      '#SS..N....C....K..SS#',
      '#P........c........P#',
      '#N........c........K#',
      '#..B...ccccccc......#',
      '#..B...ccccccc......#',
      '#P.....cc...cc...P..#',
      '#......cc...cc..D...#',
      '#......cc...cc......#',
      '#..B...ccccccc......#',
      '#..B...cccRccc.....S#',
      '#W.......ccc......K.#',
      '#P........c........P#',
      '#.........E.........#',
      '#####################',
    ],
  },
  camp: {
    key: 'camp/wild',
    theme: 'wild',
    name: '星夜林間大營地',
    subtitle: '蒼穹星海鋪展在林梢之上，中央篝火與吊鍋咕嘟作響，四周帳篷錯落、木樁棋盤已點起提燈。',
    width: 23,
    height: 17,
    indoor: false,
    entry: { x: 11, y: 14 },
    stations: {
      cook: { kind: 'cook', x: 11, y: 8, label: '🍳 篝火吊鍋灶', hint: '在熊熊篝火吊鍋上開火烹飪料理' },
      dice: { kind: 'dice', x: 17, y: 9, label: '🎲 露天骰子棋盤', hint: '在林間提燈木桌旁來一局快艇骰子' },
      roster: { kind: 'roster', x: 11, y: 12, label: '⚔️ 行軍編隊案', hint: '檢視 8 人營地編隊、輪換出戰與後勤加成' },
      sleep: [
        { kind: 'sleep', x: 5, y: 4, label: '🌙 北側帳篷・入睡', hint: '鑽進溫暖帳篷睡袋，安然入睡至黎明' },
        { kind: 'sleep', x: 17, y: 4, label: '🌙 東側帳篷・入睡', hint: '鑽進溫暖帳篷睡袋，安然入睡至黎明' },
        { kind: 'sleep', x: 5, y: 11, label: '🌙 西側帳篷・入睡', hint: '鑽進溫暖帳篷睡袋，安然入睡至黎明' },
      ],
    },
    companionSpots: [
      { x: 16, y: 9, zone: 'dice', activity: '坐在露天木樁棋盤旁晃著骰杯，笑問誰來對弈' },
      { x: 18, y: 9, zone: 'dice', activity: '借著提燈暖光盯著骰盤，琢磨著下注策略' },
      { x: 10, y: 7, zone: 'cook', activity: '蹲在篝火吊鍋邊翻炒加料，鍋氣四溢' },
      { x: 12, y: 7, zone: 'cook', activity: '添了兩根松木柴進篝火，仔細照看湯鍋' },
      { x: 9, y: 9, zone: 'fire', activity: '圍著篝火烤手取暖，仰望夜空流星' },
      { x: 13, y: 9, zone: 'fire', activity: '靠著木頭哼唱輕柔民謠，火星隨歌聲升起' },
      { x: 7, y: 5, zone: 'bed', activity: '在北側帳篷口鋪平毛毯、檢查防潮繩結' },
      { x: 15, y: 5, zone: 'bed', activity: '倚在東側帳篷邊擦拭靴子與行軍皮帶' },
      { x: 7, y: 11, zone: 'lounge', activity: '守在補給篷車與木箱旁清點口糧清水' },
      { x: 9, y: 12, zone: 'roster', activity: '站在行軍編隊旗案前檢閱明日出陣陣容' },
      { x: 14, y: 12, zone: 'lounge', activity: '望著夜林邊緣側耳傾聽蟲鳴與風聲' },
    ],
    legend: {
      'T': 'tree',
      'R': 'rock',
      'b': 'bush',
      ',': 'grass',
      '.': 'trail',
      'C': 'safe',
      'D': 'table',
      'O': 'board',
      'B': 'bed',
      'V': 'cart',
      'X': 'crate',
      'W': 'weapon_rack',
      'K': 'barrel',
      'E': 'exit',
    },
    rows: [
      'TTTRTTTTTTTRTTTTTTTRTTT',
      'T,,b,,,b,,,,,,,b,,,b,,T',
      'T,R....,,,,,,,,,....R,T',
      'T,,..X...,,,,,...X..,,T',
      'T,,..B...,,,,,...B..,,T',
      'T,,......,,,,,......,,T',
      'T,b..W...,,,,,...K..b,T',
      'T,,......,,,,,......,,T',
      'T,,........C........,,T',
      'T,,..............D..,,T',
      'T,b..V..............b,T',
      'T,,..B...........X..,,T',
      'T,,........O........,,T',
      'T,,.......,,,.......,,T',
      'T,R,,.....,,,.....,,R,T',
      'TTTR,,,....E....,,,RTTT',
      'TTTTTTTTTTTTTTTTTTTTTTT',
    ],
  },
  home: {
    key: 'camp/home',
    theme: 'home',
    name: '自家宅邸・暖爐大廳',
    subtitle: '回到屬於自己的溫馨大宅：寬敞磚灶香氣撲鼻，紅木棋盤茶桌亮著暖燭，全隊都像回到家一般自在。',
    width: 21,
    height: 15,
    indoor: true,
    entry: { x: 10, y: 12 },
    stations: {
      cook: { kind: 'cook', x: 6, y: 1, label: '🍳 自宅磚灶廚房', hint: '在自家大磚灶與銅平底鍋前自由下廚' },
      dice: { kind: 'dice', x: 16, y: 6, label: '🎲 紅木棋盤茶桌', hint: '在窗邊紅木棋盤桌喝茶搖骰對弈' },
      roster: { kind: 'roster', x: 10, y: 10, label: '⚔️ 家務編隊書案', hint: '調整 8 人隊伍輪換與檢視營地後勤產出' },
      sleep: [
        { kind: 'sleep', x: 3, y: 6, label: '🌙 雕花主臥大床', hint: '回暖和的主臥大床入睡，迎接清晨' },
        { kind: 'sleep', x: 3, y: 9, label: '🌙 宅邸客房床榻', hint: '回客房軟榻入睡，迎接清晨' },
      ],
    },
    companionSpots: [
      { x: 15, y: 6, zone: 'dice', activity: '在紅木棋盤茶桌旁斟好暖茶，笑迎對手開局' },
      { x: 17, y: 6, zone: 'dice', activity: '靠著軟墊椅撥弄象牙木骰，神采飛揚' },
      { x: 5, y: 2, zone: 'cook', activity: '在自家大磚灶旁翻鍋試味，笑得眼睛彎彎' },
      { x: 7, y: 2, zone: 'cook', activity: '替廚房木桶補滿新鮮蔬果與香料罐' },
      { x: 10, y: 5, zone: 'fire', activity: '盤腿坐在藍金織毯中央與大家聊起家常' },
      { x: 12, y: 3, zone: 'lounge', activity: '站在北牆藏書閣前挑選睡前要看的書卷' },
      { x: 8, y: 6, zone: 'lounge', activity: '替客廳盆栽細心修剪枝葉，滿屋花香' },
      { x: 5, y: 7, zone: 'bed', activity: '替雕花大床拍鬆羽毛枕頭，哼著小曲' },
      { x: 14, y: 10, zone: 'lounge', activity: '在酒桶邊挑選今晚佐餐的陳釀果酒' },
      { x: 8, y: 10, zone: 'roster', activity: '在書案旁核對全隊 8 人行囊與明天行程' },
      { x: 12, y: 11, zone: 'lounge', activity: '抱著靠枕靠在椅背上，享受難得的寧靜夜晚' },
    ],
    legend: {
      '#': 'wall',
      '.': 'floor',
      'c': 'carpet',
      'F': 'fireplace',
      'C': 'fireplace',
      'D': 'table',
      'R': 'board',
      'B': 'bed',
      'N': 'nightstand',
      'K': 'barrel',
      'S': 'shelf',
      'P': 'plant',
      'E': 'exit',
    },
    rows: [
      '#####F###FFF#########',
      '#K..N.C...c....SS..P#',
      '#P........c........S#',
      '#.........c........P#',
      '#.....ccccccccc.....#',
      '#N....ccccccccc.....#',
      '#..B..cc.....cc.D...#',
      '#..B..cc.....cc.....#',
      '#P....ccccccccc....P#',
      '#..B..ccccccccc.....#',
      '#..B.....cRc.......K#',
      '#S.......ccc.......K#',
      '#P........c........P#',
      '#.........E.........#',
      '#####################',
    ],
  },
  safe: {
    key: 'camp/safe',
    theme: 'safe',
    name: '地下城安全房・火盆庇護大廳',
    subtitle: '厚重石門隔絕了迷宮暗影，中央大鐵盆燃起驅散寒意的暖火，石桌骰盤與行軍鋪蓋一應俱全。',
    width: 21,
    height: 15,
    indoor: true,
    entry: { x: 10, y: 12 },
    stations: {
      cook: { kind: 'cook', x: 10, y: 6, label: '🍳 火盆野炊鍋', hint: '借著安全房大鐵盆火光架鍋烹飪熱食' },
      dice: { kind: 'dice', x: 16, y: 7, label: '🎲 石桌骰盤', hint: '在火把光照下跟隊友搖兩把壓壓驚' },
      roster: { kind: 'roster', x: 10, y: 10, label: '⚔️ 行軍整備案', hint: '調整出戰陣容與檢視後勤補給' },
      sleep: [
        { kind: 'sleep', x: 3, y: 4, label: '🌙 行軍床鋪・入睡', hint: '在安全房輪班守夜中安穩入睡' },
        { kind: 'sleep', x: 3, y: 9, label: '🌙 行軍床鋪・入睡', hint: '在安全房輪班守夜中安穩入睡' },
      ],
    },
    companionSpots: [
      { x: 15, y: 7, zone: 'dice', activity: '坐在石桌骰盤邊搖響木骰，借賭局放鬆神經' },
      { x: 17, y: 7, zone: 'dice', activity: '靠著石桌數著銅幣，笑著催人快點下注' },
      { x: 9, y: 5, zone: 'cook', activity: '蹲在中央大鐵盆旁翻動行軍鐵鍋，香氣四散' },
      { x: 11, y: 5, zone: 'cook', activity: '往火盆裡添了幾塊炭火，烘熱乾糧與湯水' },
      { x: 10, y: 8, zone: 'fire', activity: '靠在暖火邊檢查護甲扣帶與繃帶' },
      { x: 6, y: 6, zone: 'lounge', activity: '在武器架前仔細磨礪刀鋒、擦淨血跡' },
      { x: 13, y: 4, zone: 'lounge', activity: '倚著石牆耳聽門外走廊動靜，保持警覺' },
      { x: 5, y: 4, zone: 'bed', activity: '坐在行軍床鋪邊脫下戰靴舒緩雙腳' },
      { x: 5, y: 9, zone: 'bed', activity: '靠在物資木箱上靜靜平復魔力與呼吸' },
      { x: 8, y: 10, zone: 'roster', activity: '檢視整備案上的地下城層圖與隊伍編組' },
      { x: 14, y: 11, zone: 'lounge', activity: '清點從迷宮深處搜刮回來的戰利品木箱' },
    ],
    legend: {
      '#': 'wall',
      'L': 'torch_wall',
      '.': 'castle_floor',
      'C': 'safe',
      'D': 'table',
      'R': 'board',
      'B': 'bed',
      'W': 'weapon_rack',
      'X': 'crate',
      'K': 'barrel',
      'E': 'exit',
    },
    rows: [
      '###L###L#####L###L###',
      '#W..X...........X..K#',
      '#...................#',
      '#...................#',
      '#..B.............X..#',
      '#..B................#',
      '#.........C.........#',
      '#...............D...#',
      '#...................#',
      '#..B.............K..#',
      '#..B......R.........#',
      '#W.................X#',
      '#...................#',
      '#.........E.........#',
      '#####################',
    ],
  },
}

export function campTemplateFor(place: RestPlace): CampTemplate {
  if (place === 'camp') return CAMP_TEMPLATES.camp
  if (place === 'safe') return CAMP_TEMPLATES.safe
  if (place === 'barracks') {
    return {
      ...CAMP_TEMPLATES.safe,
      key: 'camp/barracks',
      theme: 'barracks',
      name: '奴隸營房・長休之夜',
      subtitle: '粗石壘砌的寬敞營房裡火盆微明，木桌骰盤已經擺開，同伴們圍在一起低聲交談。',
    }
  }
  if (place === 'home') return CAMP_TEMPLATES.home
  return CAMP_TEMPLATES.inn
}

export function campStationsFor(place: RestPlace): CampTemplate['stations'] {
  return campTemplateFor(place).stations
}

/** 檢查座標是否命中營地四大實體設施之一 */
export function campStationAt(place: RestPlace, x: number, y: number): CampStationPoint | null {
  const st = campTemplateFor(place).stations
  if (st.cook.x === x && st.cook.y === y) return st.cook
  if (st.dice.x === x && st.dice.y === y) return st.dice
  if (st.roster.x === x && st.roster.y === y) return st.roster
  for (const b of st.sleep) {
    if (b.x === x && b.y === y) return b
  }
  return null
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
      const station = campStationAt(place, x, y)
      cells.push({
        kind,
        seen: true,
        ...(station ? { name: station.label } : {}),
      })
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

/**
 * 為本次長休的所有營地同伴（戰鬥隊友 + 營地備戰／普通人夥伴）生成「每次皆不同」的隨機站位：
 * - 高烹飪夥伴優先分配到灶台旁；
 * - 必抽選 1 位有緣夥伴落座於棋盤桌旁（成為本次投骰子預設對手，亦可隨時切換）；
 * - 其餘夥伴隨機錯落分布在營火、軟榻、書架、編隊案等各區域。
 */
function rollCampPlacements(state: GameState, place: RestPlace, layoutSeed: number) {
  const tpl = campTemplateFor(place)
  const companions = campCompanions(state)
  const rng = new Rng(layoutSeed)
  const placements: Record<string, { x: number; y: number; zone: CampSpotZone; activity: string }> = {}
  const usedIdx = new Set<number>()

  const pickSpot = (preferZones: CampSpotZone[]): CampCompanionSpot => {
    const availPrefer = tpl.companionSpots
      .map((s, idx) => ({ s, idx }))
      .filter(({ s, idx }) => !usedIdx.has(idx) && preferZones.includes(s.zone))
    if (availPrefer.length > 0) {
      const chosen = availPrefer[rng.int(0, availPrefer.length - 1)]!
      usedIdx.add(chosen.idx)
      return chosen.s
    }
    const availAny = tpl.companionSpots
      .map((s, idx) => ({ s, idx }))
      .filter(({ idx }) => !usedIdx.has(idx))
    if (availAny.length > 0) {
      const chosen = availAny[rng.int(0, availAny.length - 1)]!
      usedIdx.add(chosen.idx)
      return chosen.s
    }
    return tpl.companionSpots[0]!
  }

  // 隨機打散同伴順序，確保每次長休誰坐棋盤、誰守爐火都不一樣
  const shuffled = [...companions]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    const tmp = shuffled[i]!
    shuffled[i] = shuffled[j]!
    shuffled[j] = tmp
  }

  let diceHostNpcId: string | undefined
  let cookHelperNpcId: string | undefined

  // 1) 若隊裡有高烹飪夥伴（如普通人廚師），優先安排 1 位站在烹飪灶台旁幫忙掌勺
  const cookIdx = shuffled.findIndex((m) => primaryCampSkillOf(m).skillId === 'cooking' || m.campProfession === 'cook')
  if (cookIdx >= 0) {
    const chef = shuffled.splice(cookIdx, 1)[0]!
    const sp = pickSpot(['cook'])
    placements[chef.id] = { x: sp.x, y: sp.y, zone: sp.zone, activity: sp.activity }
    cookHelperNpcId = chef.id
  }

  // 2) 必選 1 位隨機同伴坐在骰子棋盤桌旁（奴隸序章優先選魯恩）
  if (shuffled.length > 0) {
    const runeIdx = place === 'barracks' ? shuffled.findIndex((m) => m.id === 'npc_rune') : -1
    const host = shuffled.splice(runeIdx >= 0 ? runeIdx : 0, 1)[0]!
    const sp = pickSpot(['dice'])
    placements[host.id] = { x: sp.x, y: sp.y, zone: sp.zone, activity: sp.activity }
    diceHostNpcId = host.id
  }

  // 3) 其餘所有同伴（戰鬥隊友＋營地備戰／普通人夥伴）隨機分派至不同興趣點
  for (const member of shuffled) {
    const skill = primaryCampSkillOf(member).skillId
    const prefer: CampSpotZone[] =
      skill === 'camp_minstrel'
        ? ['fire', 'lounge']
        : skill === 'forging' || skill === 'tailoring_jewel'
          ? ['roster', 'lounge', 'fire']
          : skill === 'stewardship'
            ? ['bed', 'roster', 'lounge']
            : ['fire', 'lounge', 'cook', 'bed', 'roster', 'dice']
    const sp = pickSpot(prefer)
    placements[member.id] = { x: sp.x, y: sp.y, zone: sp.zone, activity: sp.activity }
    if (!cookHelperNpcId && sp.zone === 'cook') cookHelperNpcId = member.id
  }

  return { placements, diceHostNpcId, cookHelperNpcId }
}

/** 進入長休專屬 2.5D 營地（記錄原地點與原座標，每次生成全新 NPC 隨機站位與預設棋盤對手） */
export function enterCampMap(state: GameState, place: RestPlace, playedEventIds: string[] = []): Area {
  const tpl = campTemplateFor(place)
  const prev = state.campSession
  const alreadyInSameCamp = !!prev && isCampAreaKey(state.position?.area) && prev.campAreaKey === tpl.key
  const returnLocation = prev?.returnLocation ?? state.location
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

  const layoutSeed = alreadyInSameCamp && typeof prev?.layoutSeed === 'number'
    ? prev.layoutSeed
    : hashString(`${state.seed}:camp:${place}:d${state.time.day}:h${state.time.hour}:seq${++campEnterSeq}:${Date.now()}`)

  const rolled = alreadyInSameCamp && prev?.companionPlacements
    ? {
      placements: prev.companionPlacements,
      diceHostNpcId: prev.diceHostNpcId,
      cookHelperNpcId: prev.cookHelperNpcId,
    }
    : rollCampPlacements(state, place, layoutSeed)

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
    layoutSeed,
    diceHostNpcId: rolled.diceHostNpcId,
    cookHelperNpcId: rolled.cookHelperNpcId,
    companionPlacements: rolled.placements,
  }
  if (!alreadyInSameCamp) {
    state.position = { area: area.key, x: tpl.entry.x, y: tpl.entry.y }
  }
  return area
}

/** 讀檔／退出重進防護：若存檔停在長休營地但 areas[campAreaKey] 缺失或舊版小圖尺寸過時，即時重建 */
export function ensureCampAreaPresent(state: GameState): void {
  const session = state.campSession
  if (!session) {
    if (isCampAreaKey(state.position?.area)) {
      delete state.position
    }
    return
  }
  if (isCampAreaKey(state.position?.area)) {
    const place = session.place ?? 'inn'
    const tpl = campTemplateFor(place)
    const key = session.campAreaKey || state.position!.area
    const existing = state.areas?.[key]
    if (!existing || existing.width !== tpl.width || existing.height !== tpl.height) {
      const rebuilt = buildCampArea(state, place)
      storeArea(state, rebuilt)
      session.campAreaKey = rebuilt.key
      state.position = { area: rebuilt.key, x: tpl.entry.x, y: tpl.entry.y }
    }
    if (!session.companionPlacements) {
      const seed = session.layoutSeed ?? hashString(`${state.seed}:camp_recover:${place}:${state.time.day}`)
      const rolled = rollCampPlacements(state, place, seed)
      session.layoutSeed = seed
      session.companionPlacements = rolled.placements
      session.diceHostNpcId = rolled.diceHostNpcId
      session.cookHelperNpcId = rolled.cookHelperNpcId
    }
    if (!session.returnLocation) session.returnLocation = state.location
    if (!session.returnPosition || isCampAreaKey(session.returnPosition.area)) {
      session.returnPosition = { area: `${session.returnLocation}/gate`, x: 1, y: 1 }
    }
  } else {
    if (session.campAreaKey && state.areas?.[session.campAreaKey]) {
      delete state.areas[session.campAreaKey]
    }
    state.campSession = null
  }
}

/** 離開長休專屬營地並無縫還原回長休前的原地點與原座標 */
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

/**
 * 決定玩家走到棋盤桌時預設對弈的營地 NPC：
 * 1) 優先選此刻實時位置離棋盤桌最近（<= 3.5 格）的營地同伴；
 * 2) 否則選本次長休分派在棋盤桌旁的預設東道主（diceHostNpcId）；
 * 3) 若均不在，選第一位營地同伴。
 */
export function resolveCampDiceDefaultOpponent(
  state: GameState,
  livePositions?: Map<string, { fx: number; fy: number }> | null,
): string | null {
  const session = state.campSession
  if (!session) return null
  const companions = campCompanions(state)
  if (!companions.length) return null
  const dice = campTemplateFor(session.place ?? 'inn').stations.dice

  if (livePositions && livePositions.size > 0) {
    let bestId: string | null = null
    let bestDist = 3.6
    for (const m of companions) {
      const pos = livePositions.get(m.id)
      if (!pos) continue
      const d = Math.hypot(pos.fx - (dice.x + 0.5), pos.fy - (dice.y + 0.5))
      if (d < bestDist) {
        bestDist = d
        bestId = m.id
      }
    }
    if (bestId) return bestId
  }

  if (session.diceHostNpcId && companions.some((m) => m.id === session.diceHostNpcId)) {
    return session.diceHostNpcId
  }
  return companions[0]?.id ?? null
}

/** 在長休營地中，將全部非主角同伴（戰鬥隊友 + 營地備戰／普通人夥伴，最多 7 人）實體化為可自由互動走動的 PresentNpc */
export function campPeopleHere(state: GameState, area: Area, playerPos: { x: number; y: number }): PresentNpc[] {
  const place = state.campSession?.place ?? 'inn'
  const tpl = campTemplateFor(place)
  const companions = campCompanions(state)
  const placements = state.campSession?.companionPlacements ?? {}
  const out: PresentNpc[] = []

  companions.forEach((m, idx) => {
    const placed = placements[m.id]
    const fallbackSpot = tpl.companionSpots[idx % tpl.companionSpots.length]!
    const spot = placed ?? fallbackSpot
    const existing = npcRecord(state, m.id)
    const rec: NpcRecord = existing
      ? {
        ...existing,
        character: m,
        ...(m.campOccupation ? { occupation: m.campOccupation } : {}),
        ...(m.campProfession ? { profession: m.campProfession as NpcRecord['profession'] } : {}),
      }
      : {
        id: m.id,
        name: m.name,
        gender: m.gender,
        race: m.race,
        class: m.class,
        level: m.level,
        kind: m.campOnly ? 'commoner' : 'adventurer',
        occupation: m.campOccupation,
        profession: m.campProfession as NpcRecord['profession'],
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

// 「一無所有者」長線故事序章初始化與劇情場景演變：
// 1. initDeprivedPrologue：零金幣、空手無武器、落地灰石堡校場、先播囚車互動過場
// 2. triggerDeprivedDragonStrike：北側點將台焦土化 + 天降黑龍火焰特效
// 3. 灰石堡外幽暗洞窟支線 Boss（晶甲洞窟巨魔・碎骨者）：
//    - 靠近中央溪島 (11, 5) 2 格內自動觸發 Galgame 遇襲過場（魯恩提示可悄悄躲開）
//    - 擊敗後在沙盒地圖原地掉落「遇難冒險者的寶箱」，內含符合主角職業的藍色精良武器與藥水
// 4. 離開幽暗洞窟至河谷鎮郊外：
//    - 洞窟入口坍塌封死，永不可再進入
//    - 魯恩離隊並觸發 Galgame 離別過場（約定在晨曦王國北方「白銀堡」再見；蕾婭在隊時會震驚失聲被魯恩打斷）
//    - 序章結束，同時開啟兩條主線：
//      * 「灰石堡災變：追查黑龍之謎」（立即可做）
//      * 「北方之約：尋找魯恩」（灰色鎖定，需 10 級解鎖；解鎖前無法前往白銀堡）

import { snapshot } from './character'
import { computeDegree, naturalCritOnly } from './checks'
import { startCombat, type CombatState } from './combat'
import { className, locationById, regionById } from './data'
import { checkModifiers } from './perks'
import { roll } from './rng'
import { attrParts, rollBreakdown, sumParts } from './rollParts'
import { gearRules, registerGear, syncGear } from './gear'
import { cellAt, reveal, sight, type Area } from './grid'
import { joinParty, leaveParty, pcOf } from './party'
import { npcRecord } from './npcs'
import { enterSpecial } from './specialMaps'
import { addHours, addItem, commitReport, newReportId, withRng } from './state'
import { refreshStoryMarkers, startStory } from './story'
import { clearFlag, hasFlag, setFlag } from './storyFlags'
import type { GameState, GearSpec, Report } from './types'

export const DEPRIVED_BARRACKS_MAP_ID = 'sm_deprived_barracks'
export const DEPRIVED_KEEP_MAP_ID = 'sm_deprived_keep'
export const DEPRIVED_DUNGEON_MAP_ID = 'sm_deprived_dungeon'
export const DEPRIVED_CAVE_MAP_ID = 'sm_deprived_cave'
export const DEPRIVED_PROLOGUE_STORY_ID = 'deprived_prologue'
export const DEPRIVED_WEAPON_RACK_POS = { x: 18, y: 10 } as const
export const DEPRIVED_DUNGEON_ENTRY_POS = { x: 2, y: 2 } as const

export const DEPRIVED_CAVE_BOSS_ID = 'cave_bonebreaker_troll'
export const DEPRIVED_CAVE_BOSS_NAME = '晶甲洞窟巨魔・碎骨者'
export const DEPRIVED_CAVE_BOSS_POS = { x: 11, y: 5 } as const
export const DEPRIVED_CAVE_BOSS_CHEST_LOOT = 'deprived_cave_boss_chest' as const

export const MAIN_DRAGON_MYSTERY_ID = 'main_dragon_mystery'
export const MAIN_SIX_DRAGONS_ID = 'main_six_dragons'
export const MAIN_FIND_RUNE_ID = 'main_find_rune'
export const SILVERKEEP_ID = 'silverkeep'
export const FIND_RUNE_UNLOCK_LEVEL = 10
export const SIX_DRAGONS_UNLOCK_LEVEL = 12

export function initDeprivedPrologue(state: GameState): void {
  state.origin = 'deprived'
  // 只給新開局標記教程；舊存檔沒有此旗標，原任務保持可用。
  setFlag(state, 'deprived_tutorial_required', true)
  state.pendingCutscene = 'deprived_cart'
  state.money_cc = 0
  state.inventory = []

  const pc = state.party.find((m) => m.isPlayer) ?? state.party[0]
  if (pc) {
    // 真正一無所有者：開局空手沒有武器，等進入灰石堡校場經歷災變後再由魯恩引導拾起第一把武器
    if (pc.gear) {
      delete pc.gear.main_hand
      delete pc.gear.off_hand
      delete pc.gear.body
      delete pc.gear.head
      delete pc.gear.hands
      delete pc.gear.feet
      delete pc.gear.cloak
    }
    syncGear(pc, 'unarmed')
  }

  enterSpecial(state, DEPRIVED_KEEP_MAP_ID)
  if (!state.stories?.[DEPRIVED_PROLOGUE_STORY_ID]) {
    startStory(state, DEPRIVED_PROLOGUE_STORY_ID)
  }
  refreshStoryMarkers(state)
}

/** 集合引路士兵的位置是可存檔的劇情演出，不佔地圖碰撞格。 */
export function deprivedAssemblyGuide(state: GameState): { x: number; y: number } | null {
  if (state.position?.area !== `sm/${DEPRIVED_KEEP_MAP_ID}` || !hasFlag(state, 'deprived_tutorial_required') || hasFlag(state, 'deprived_tutorial_camp_started') || state.pendingCutscene === 'deprived_assembly') return null
  const raw = Number(state.flags['story:deprived_guide_step'] ?? 0)
  const step = Number.isFinite(raw) ? Math.max(0, Math.min(2, Math.floor(raw))) : 0
  return { x: 12, y: 12 - step }
}

/** 主角跟上士兵時讓他向前走；不會因主角往回走而倒退。 */
export function advanceDeprivedAssemblyGuide(state: GameState, x: number, y: number): void {
  const guide = deprivedAssemblyGuide(state)
  if (!guide || Math.abs(x - 12) > 1) return
  const current = 12 - guide.y
  const next = y <= 11 ? 2 : y <= 12 ? 1 : 0
  if (next > current) setFlag(state, 'deprived_guide_step', next)
}

/** 踏入校場集合點自動開始訓話；舊存檔及已完成的教程不觸發。 */
export function maybeTriggerDeprivedAssembly(state: GameState, area: Area, x: number, y: number): boolean {
  if (area.key !== `sm/${DEPRIVED_KEEP_MAP_ID}` || x !== 12 || y !== 10) return false
  if (!hasFlag(state, 'deprived_tutorial_required') || hasFlag(state, 'deprived_tutorial_camp_started')) return false
  if (state.pendingCutscene || state.combat) return false
  state.time = { ...state.time, hour: 20, minute: 0 }
  state.pendingCutscene = 'deprived_assembly'
  return true
}

/** 訓話結束才讓魯恩隨行，並將時間推至當晚。可重入以支援存檔恢復。 */
export function finishDeprivedAssembly(state: GameState): void {
  if (hasFlag(state, 'deprived_tutorial_camp_started')) return
  if (state.pendingCutscene !== 'deprived_assembly') return
  if (!state.party.some((m) => m.id === 'npc_rune')) {
    const rune = npcRecord(state, 'npc_rune')
    if (!rune) throw new Error('找不到魯恩，無法完成集合訓話')
    joinParty(state, rune, 'guest', undefined, { reason: '奴隸集合後同行' })
    const progress = state.stories?.[DEPRIVED_PROLOGUE_STORY_ID]
    if (progress) progress.guests = [...new Set([...(progress.guests ?? []), rune.id])]
  }
  state.time = { ...state.time, hour: 20, minute: 0 }
  setFlag(state, 'deprived_tutorial_camp_started', true)
  const progress = state.stories?.[DEPRIVED_PROLOGUE_STORY_ID]
  if (progress) progress.done = [...new Set([...progress.done, 'slave_assembly'])]
  refreshStoryMarkers(state)
}

// ── 蕾婭點名問話：玩家自由回答，魅力檢定決定她的態度，最壞會叫衛兵動手 ──

export const ASSEMBLY_ADDRESS_BASE_DC = 12
export const ASSEMBLY_BRAWL_ENEMY_ID = 'greyrock_soldier'
/** 回答被點名的三種下場：暫時放過／當眾羞辱／衛兵動手 */
export type AssemblyAddressTone = 'cold' | 'snub' | 'hostile'

export interface AssemblyAddressRoll {
  natural: number
  modifier: number
  total: number
  dc: number
  baseDc: number
  dcDelta: number
  degree: string
  tone: AssemblyAddressTone
  attacked: boolean
  report: Report
}

/** 蕾婭已經點名問過話了沒有 */
export function deprivedAssemblyAddressed(state: GameState): boolean {
  return hasFlag(state, 'deprived_assembly_addressed')
}

/**
 * 主角回答「你是誰」之後的魅力檢定。
 * DC 由敘事模型或規則依回答態度調整（見 leiaAssemblyChat.ts 的 evaluateAssemblyAddress）；
 * 失敗會被當眾羞辱，大失敗（或挑釁過頭又失敗）蕾婭會下令衛兵動手。
 */
export function judgeDeprivedAssemblyAddress(state: GameState, answer: string, dcDelta: number): AssemblyAddressRoll {
  const pc = pcOf(state)
  const loc = locationById(state.location)
  const start = { ...state.time }
  const delta = Math.max(-3, Math.min(5, Math.round(Number(dcDelta) || 0)))
  const baseDc = ASSEMBLY_ADDRESS_BASE_DC
  const dc = Math.max(9, Math.min(25, baseDc + delta))
  const natural = withRng(state, (rng) => roll(rng, '1d20').total)
  const extra = checkModifiers(pc, { context: 'action', skill: 'persuade', attr: 'cha' })
  const parts = [...attrParts(pc, 'cha'), ...extra]
  const modifier = sumParts(parts)
  const total = natural + modifier
  const degree = computeDegree(natural, total, dc, naturalCritOnly(state))
  const tone: AssemblyAddressTone =
    degree === 'critical' || degree === 'success' ? 'cold' : degree === 'fumble' ? 'hostile' : 'snub'
  // 挑釁過頭（DC 被推高）又失敗，蕾婭的耐性直接見底
  const attacked = tone === 'hostile' || (degree === 'fail' && delta >= 4)
  const finalTone: AssemblyAddressTone = attacked ? 'hostile' : tone

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start, end: addHours(start, 3 / 60) },
    location: { at: state.location, region: loc.region, scene: '灰石堡校場・奴隸集合' },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    others: [{ id: 'npc_leia', name: '蕾婭', level: 6 }],
    outcome: {
      result: finalTone === 'cold' ? 'success' : finalTone === 'snub' ? 'failure' : 'failure',
      summary:
        finalTone === 'cold'
          ? `你報上名字與來歷，蕾婭盯了你半晌，暫且把你歸回隊列：「記住，別讓我抓到你在偷懶。」（魅力檢定：d20(${natural}) ${modifier >= 0 ? '+' : ''}${modifier} = ${total} 對 DC ${dc}）`
          : finalTone === 'snub'
            ? `你的回答沒能讓蕾婭滿意，她當眾羞辱了你一頓，還罰你今晚最後一個進營房。（魅力檢定：d20(${natural}) ${modifier >= 0 ? '+' : ''}${modifier} = ${total} 對 DC ${dc}）`
            : `你的回答徹底激怒了蕾婭，她抬手召來兩名衛兵，事情變成了拳腳。（魅力檢定：d20(${natural}) ${modifier >= 0 ? '+' : ''}${modifier} = ${total} 對 DC ${dc}）`,
      tags: ['序章', '奴隸集合', '魅力檢定', finalTone],
    },
    check: { action: '在奴隸集合時向蕾婭報上名號', attr: 'cha', skill: 'persuade', base_dc: baseDc, dc, natural, modifier, total, degree, source: 'rules' },
    changes: {},
    narration: {
      pov: 'second_person',
      length: 'short',
      player_intent: `回答蕾婭的質問：「${answer.trim().slice(0, 60)}」`,
    },
    lore_keys: [loc.name, '蕾婭', '灰石堡'],
  }
  commitReport(state, report)
  setFlag(state, 'deprived_assembly_addressed', true)
  setFlag(state, 'deprived_assembly_tone', finalTone)
  if (attacked) setFlag(state, 'deprived_assembly_attacked', true)

  return {
    natural,
    modifier,
    total,
    dc,
    baseDc,
    dcDelta: delta,
    degree,
    tone: finalTone,
    attacked,
    report,
  }
}

/**
 * 蕾婭下令衛兵「教訓」主角：兩名灰石堡士兵上前，屬劇情必敗（第 3 回合就會被制伏，不會滅團）。
 * 打完由 afterDeprivedAssemblyBrawl 把過場接回校場。
 */
export function startDeprivedAssemblyBrawl(state: GameState): CombatState {
  setFlag(state, 'deprived_assembly_brawl', true)
  return startCombat(state, [[ASSEMBLY_BRAWL_ENEMY_ID, 2]], {
    scene: '灰石堡校場・奴隸集合',
    deploy: true,
    scriptedDefeat: true,
  })
}

/** 衛兵那場打完：記下勝負並把鏡頭帶回訓話過場（戰鬥進行時過場會被清掉） */
export function afterDeprivedAssemblyBrawl(state: GameState, report: Report): boolean {
  if (!hasFlag(state, 'deprived_assembly_brawl')) return false
  if (hasFlag(state, 'deprived_assembly_brawl_done')) return false
  setFlag(state, 'deprived_assembly_brawl_done', true)
  const won = report.outcome.result === 'victory'
  setFlag(state, 'deprived_assembly_brawl_won', won)
  clearFlag(state, 'deprived_assembly_brawl')
  state.pendingCutscene = 'deprived_assembly'
  refreshStoryMarkers(state)
  return true
}

/** 灰石堡隊長被天降龍焰噴死時觸發：拉起全螢幕火焰與黑龍降臨特效，並將北側點將台燒為焦土 */
export function triggerDeprivedDragonStrike(state: GameState): void {
  state.pendingCutscene = 'deprived_dragon_strike'
  const area = state.areas?.[`sm/${DEPRIVED_KEEP_MAP_ID}`]
  if (!area) return
  for (let y = 1; y <= 3; y++) {
    for (let x = 10; x <= 14; x++) {
      if (x < 0 || y < 0 || x >= area.width || y >= area.height) continue
      const cell = area.cells[y * area.width + x]
      if (!cell) continue
      if (cell.kind === 'castle_floor' || cell.kind === 'floor' || cell.kind === 'quest') {
        cell.kind = 'ash_ground'
        delete cell.storyNode
      }
    }
  }
}

/** 同步灰石堡外幽暗洞窟中央溪島 (11, 5) 的支線 Boss 或擊敗後掉落的遇難冒險者寶箱（僅在實際狀態不一致時寫入，避免在 Vue computed 讀取時觸發無限重渲染卡死） */
export function ensureCaveBossCell(state: GameState, area: Area): void {
  if (area.key !== `sm/${DEPRIVED_CAVE_MAP_ID}`) return
  const idx = DEPRIVED_CAVE_BOSS_POS.y * area.width + DEPRIVED_CAVE_BOSS_POS.x
  if (idx < 0 || idx >= area.cells.length) return
  const cur = area.cells[idx]
  if (hasFlag(state, 'deprived_cave_boss_defeated')) {
    const opened = hasFlag(state, 'deprived_cave_boss_chest_opened')
    if (cur?.kind === 'chest' && cur.specialLoot === DEPRIVED_CAVE_BOSS_CHEST_LOOT && cur.level === 3 && !!cur.done === opened) {
      return
    }
    area.cells[idx] = {
      kind: 'chest',
      level: 3,
      specialLoot: DEPRIVED_CAVE_BOSS_CHEST_LOOT,
      done: opened,
    }
  } else {
    if (
      cur?.kind === 'boss'
      && cur.name === DEPRIVED_CAVE_BOSS_NAME
      && cur.done === false
      && cur.group?.length === 1
      && cur.group[0]?.[0] === DEPRIVED_CAVE_BOSS_ID
      && cur.group[0]?.[1] === 1
    ) {
      return
    }
    area.cells[idx] = {
      kind: 'boss',
      name: DEPRIVED_CAVE_BOSS_NAME,
      group: [[DEPRIVED_CAVE_BOSS_ID, 1]],
      done: false,
    }
  }
}

/** 首次踏入奴隸營房準備長休時：觸發蕾婭踹門查房＋魯恩安撫引導長休過場 */
export function maybeTriggerBarracksVisitCutscene(state: GameState, areaKey: string): boolean {
  if (areaKey !== `sm/${DEPRIVED_BARRACKS_MAP_ID}`) return false
  if (state.combat || state.pendingCutscene) return false
  if (!hasFlag(state, 'deprived_tutorial_camp_started')) return false
  if (hasFlag(state, 'deprived_tutorial_sleep_done') || hasFlag(state, 'deprived_barracks_visit_done')) return false
  setFlag(state, 'deprived_barracks_visit_done', true)
  state.pendingCutscene = 'deprived_barracks_visit'
  return true
}

/** 黑龍降臨後靠近東側武器架 (18, 10) 周圍 1 格內時：自動拉起魯恩緊急武裝全屏過場 */
export function maybeTriggerWeaponRackCutscene(state: GameState, area: Area, x: number, y: number): boolean {
  if (area.key !== `sm/${DEPRIVED_KEEP_MAP_ID}`) return false
  if (state.combat || state.pendingCutscene) return false
  if (!hasFlag(state, 'deprived_dragon_arrived') || hasFlag(state, 'deprived_armed')) return false
  const dist = Math.max(Math.abs(x - DEPRIVED_WEAPON_RACK_POS.x), Math.abs(y - DEPRIVED_WEAPON_RACK_POS.y))
  if (dist > 1) return false
  state.pendingCutscene = 'deprived_grab_weapon'
  return true
}

/** 剛進入全黑的灰石堡地下地牢並走出第一步時：觸發魯恩點亮並遞交火把的短過場 */
export function maybeTriggerDungeonTorchCutscene(state: GameState, area: Area, x: number, y: number): boolean {
  if (area.key !== `sm/${DEPRIVED_DUNGEON_MAP_ID}`) return false
  if (state.combat || state.pendingCutscene) return false
  if (hasFlag(state, 'deprived_dungeon_torch_given')) return false
  if (x === DEPRIVED_DUNGEON_ENTRY_POS.x && y === DEPRIVED_DUNGEON_ENTRY_POS.y) return false
  state.pendingCutscene = 'deprived_dungeon_torch'
  return true
}

/** 魯恩在地下地牢把火把點亮遞給主角：給予火把並立即照亮腳下四周 */
export function grantDeprivedDungeonTorch(state: GameState): void {
  if (hasFlag(state, 'deprived_dungeon_torch_given')) return
  setFlag(state, 'deprived_dungeon_torch_given', true)
  addItem(state.inventory, '火把（10 根）', 1)
  const area = state.areas?.[`sm/${DEPRIVED_DUNGEON_MAP_ID}`]
  const p = state.position
  if (area && p?.area === area.key) {
    reveal(area, p.x, p.y, Math.max(2, sight(state, area)))
  }
}

/** 在幽暗洞窟靠近支線 Boss（2 格內）時觸發 Galgame 遇襲過場（魯恩會提醒可悄悄繞開） */
export function maybeTriggerCaveBossCutscene(state: GameState, area: Area, x: number, y: number): boolean {
  if (area.key !== `sm/${DEPRIVED_CAVE_MAP_ID}`) return false
  if (state.combat || state.pendingCutscene) return false
  if (hasFlag(state, 'deprived_cave_boss_defeated')) return false
  if (hasFlag(state, 'deprived_cave_boss_avoided')) return false
  const dist = Math.max(Math.abs(x - DEPRIVED_CAVE_BOSS_POS.x), Math.abs(y - DEPRIVED_CAVE_BOSS_POS.y))
  if (dist > 2) return false
  state.pendingCutscene = 'deprived_cave_boss_intro'
  return true
}

/** 在 Galgame 洞窟 Boss 過場選擇「迎戰洞窟霸主」：立刻開打 3D 洞窟 Boss 戰 */
export function startCaveBossCombat(state: GameState): CombatState {
  state.pendingCutscene = null
  setFlag(state, 'deprived_cave_boss_avoided', true)
  return startCombat(state, [[DEPRIVED_CAVE_BOSS_ID, 1]], {
    scene: `灰石堡外幽暗洞窟・${DEPRIVED_CAVE_BOSS_NAME}巢穴`,
    cell: { area: `sm/${DEPRIVED_CAVE_MAP_ID}`, x: DEPRIVED_CAVE_BOSS_POS.x, y: DEPRIVED_CAVE_BOSS_POS.y },
    deploy: true,
  })
}

/** 在 Galgame 洞窟 Boss 過場選擇「聽魯恩的，悄悄躲開它」：安全退出過場，之後仍可主動回頭挑戰 */
export function avoidCaveBoss(state: GameState): void {
  state.pendingCutscene = null
  setFlag(state, 'deprived_cave_boss_avoided', true)
  if (
    state.position?.area === `sm/${DEPRIVED_CAVE_MAP_ID}`
    && state.position.x === DEPRIVED_CAVE_BOSS_POS.x
    && state.position.y === DEPRIVED_CAVE_BOSS_POS.y
  ) {
    state.position = { area: `sm/${DEPRIVED_CAVE_MAP_ID}`, x: 9, y: 7 }
  }
}

/** 擊敗幽暗洞窟支線 Boss 後：在沙盒地圖 (11, 5) 掉落「遇難冒險者的遺物寶箱」 */
export function onCaveBossDefeated(state: GameState, report: Report): boolean {
  const inCave = state.position?.area === `sm/${DEPRIVED_CAVE_MAP_ID}`
  const clearedBossKey = `cleared:sm/${DEPRIVED_CAVE_MAP_ID}:${DEPRIVED_CAVE_BOSS_POS.x},${DEPRIVED_CAVE_BOSS_POS.y}`
  const matched =
    !!report.changes.flags?.[clearedBossKey]
    || (inCave && (report.location.scene?.includes(DEPRIVED_CAVE_BOSS_NAME) || report.outcome.summary?.includes(DEPRIVED_CAVE_BOSS_NAME)))
  if (!matched || hasFlag(state, 'deprived_cave_boss_defeated')) return false

  setFlag(state, 'deprived_cave_boss_defeated', true)
  const cave = state.areas?.[`sm/${DEPRIVED_CAVE_MAP_ID}`]
  if (cave) {
    ensureCaveBossCell(state, cave)
  }
  const dropNote = ' 晶甲巨魔轟然倒地後，巢穴石堆旁露出了一隻遇難冒險者遺留的寶箱（已掉落在沙盒地圖上，前往開啟可取得符合主角職業的藍色精良武器與藥水）！'
  report.outcome.summary = `${report.outcome.summary ?? ''}${dropNote}`
  report.outcome.tags = [...new Set([...(report.outcome.tags ?? []), '支線首領', '掉落寶箱'])]
  return true
}

const CLASS_BLUE_WEAPON_TEMPLATE: Record<
  string,
  { base: string; material: string; title: string; enchants: NonNullable<GearSpec['enchants']> }
> = {
  fighter: { base: 'longsword', material: 'steel', title: '遇難冒險者的精鋼長劍', enchants: { mods: { hit: 1, damage: 2 } } },
  paladin: { base: 'longsword', material: 'steel', title: '遇難冒險者的誓約長劍', enchants: { mods: { hit: 1, damage: 2 }, offense: { radiant: 0.25 } } },
  barbarian: { base: 'greataxe', material: 'steel', title: '遇難冒險者的裂骨巨斧', enchants: { mods: { hit: 1, damage: 2 } } },
  ranger: { base: 'longbow', material: 'yew', title: '遇難冒險者的紫杉長弓', enchants: { mods: { hit: 1, damage: 2 } } },
  rogue: { base: 'dagger', material: 'steel', title: '遇難冒險者的暗影短刃', enchants: { mods: { hit: 1, damage: 2, crit: 1 } } },
  bard: { base: 'rapier', material: 'steel', title: '遇難冒險者的銀紋細劍', enchants: { mods: { hit: 1, damage: 2 } } },
  cleric: { base: 'mace', material: 'steel', title: '遇難冒險者的祈光戰錘', enchants: { mods: { hit: 1, damage: 2 }, offense: { radiant: 0.25 } } },
  druid: { base: 'quarterstaff', material: 'yew', title: '遇難冒險者的古木長杖', enchants: { mods: { hit: 1, damage: 1 }, offense: { cold: 0.25 } } },
  wizard: { base: 'spellstaff', material: 'yew', title: '遇難冒險者的藍晶法杖', enchants: { mods: { hit: 1, damage: 1 }, offense: { force: 0.25 } } },
  wufu: { base: 'podao', material: 'steel', title: '遇難冒險者的百煉朴刀', enchants: { mods: { hit: 1, damage: 2 } } },
  xianshi: { base: 'spellstaff', material: 'yew', title: '遇難冒險者的青靈法杖', enchants: { mods: { hit: 1, damage: 1 }, offense: { lightning: 0.25 } } },
  monk: { base: 'quarterstaff', material: 'yew', title: '遇難冒險者的沉木武棍', enchants: { mods: { hit: 1, damage: 2 } } },
}

/** 依主角職業打造一把藍色（rare 精良）武器並登錄進 customItems */
export function buildFallenAdventurerBlueWeapon(state: GameState): { name: string; spec: GearSpec } {
  const pc = pcOf(state)
  const tpl = CLASS_BLUE_WEAPON_TEMPLATE[pc.class] ?? CLASS_BLUE_WEAPON_TEMPLATE.fighter!
  const base = gearRules.bases[tpl.base] ? tpl.base : 'longsword'
  const material = gearRules.materials[tpl.material] ? tpl.material : 'steel'
  const spec: GearSpec = {
    base,
    material,
    rarity: 'rare',
    enchants: tpl.enchants,
  }
  const desc = `前一位葬身在灰石堡外幽暗洞窟、死於${DEPRIVED_CAVE_BOSS_NAME}利爪下的冒險者所遺留的精良藍色武器，正好契合${className(pc.class)}的戰鬥風格。`
  const name = registerGear(state, spec, tpl.title, desc)
  return { name, spec }
}

/** 開啟洞窟 Boss 掉落的遇難冒險者寶箱：獲得符合主角職業的藍色武器與多瓶藥水 */
export function openCaveBossChest(state: GameState, area: Area): Report {
  const pc = pcOf(state)
  const loc = locationById(area.location)
  const start = { ...state.time }
  const { name: weaponName } = buildFallenAdventurerBlueWeapon(state)
  const potions: { name: string; qty: number }[] = [
    { name: '治療藥水', qty: 2 },
    { name: '小型治療藥水', qty: 3 },
    { name: '解毒劑', qty: 1 },
  ]
  const gained: { name: string; qty: number; owner: 'pc' }[] = [
    { name: weaponName, qty: 1, owner: 'pc' },
    ...potions.map((p) => ({ ...p, owner: 'pc' as const })),
  ]
  for (const item of gained) {
    addItem(state.inventory, item.name, item.qty)
  }
  setFlag(state, 'deprived_cave_boss_chest_opened', true)
  const cell = cellAt(area, DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)
  if (cell) cell.done = true

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start, end: addHours(start, 5 / 60) },
    location: { at: area.location, region: loc.region, scene: `${area.name}・遇難冒險者的遺物寶箱` },
    party: state.party.map((m) => snapshot(m, undefined, pc)),
    outcome: {
      result: 'success',
      summary: `你打開了${DEPRIVED_CAVE_BOSS_NAME}巢穴旁留下的染血木箱——那是先前葬身此地的某位冒險者死後遺留的裝備與補給。箱內躺著一把泛著幽藍微光、極為趁手的精良武器【${weaponName}】，以及 治療藥水 ×2、小型治療藥水 ×3、解毒劑 ×1。`,
      tags: ['寶箱', '藍色武器', '冒險者遺物'],
    },
    changes: {
      items_gained: gained,
    },
    narration: {
      pov: 'second_person',
      length: 'medium',
      focus: [`在洞窟霸主巢穴中開啟遇難冒險者遺留的寶箱，獲得適合${className(pc.class)}的精良藍色武器「${weaponName}」與數瓶治療藥水`],
    },
    lore_keys: [loc.name, regionById(loc.region).name, DEPRIVED_CAVE_BOSS_NAME],
  }
  return commitReport(state, report)
}

/**
 * 穿出灰石堡外幽暗洞窟抵達河谷鎮郊外時執行：
 * 1. 永久封鎖幽暗洞窟（無法再次進入）
 * 2. 魯恩若仍在隊中則暫別離隊（前往晨曦王國北方「白銀堡」），並記下離隊情境供過場動畫演出
 * 3. 自動啟動兩條後續主線：
 *    - main_dragon_mystery（探索黑翼災龍為何襲擊灰石堡，立即可進行）
 *    - main_find_rune（前往白銀堡尋找魯恩，10 級前灰色鎖定，白銀堡同步鎖閉）
 * 4. 觸發洞窟外離別 Galgame 過場動畫（deprived_cave_exit_farewell）
 */
export function completeDeprivedPrologueExit(state: GameState, runeWasInParty?: boolean): void {
  setFlag(state, 'deprived_cave_sealed', true)
  setFlag(state, 'deprived_reached_rivervale', true)
  setFlag(state, 'deprived_escaped_keep', true)
  setFlag(state, 'deprived_dragon_mystery_started', true)
  setFlag(state, 'deprived_find_rune_started', true)

  const hadRune = runeWasInParty ?? (state.party.some((m) => m.id === 'npc_rune') || !hasFlag(state, 'deprived_rune_covered'))
  if (hadRune) {
    setFlag(state, 'deprived_rune_departed_at_cave', true)
    if (state.party.some((m) => m.id === 'npc_rune')) {
      leaveParty(state, 'npc_rune')
    }
  }
  // 魯恩暫赴北方白銀堡辦事，不會出現在原來的地牢／洞窟裡
  if (state.npcs?.npc_rune) {
    delete state.npcs.npc_rune.at
  }
  // 確保洞窟不再殘留在玩家可折返的特殊地圖狀態中
  delete state.special

  // 啟動兩條後續主線：追查黑龍（立即可進行）與尋找魯恩（10 級前灰色鎖定）
  if (!state.stories?.[MAIN_DRAGON_MYSTERY_ID]) {
    startStory(state, MAIN_DRAGON_MYSTERY_ID)
  }
  if (!state.stories?.[MAIN_FIND_RUNE_ID]) {
    startStory(state, MAIN_FIND_RUNE_ID)
  }

  state.pendingCutscene = 'deprived_cave_exit_farewell'
  refreshStoryMarkers(state)
}

/**
 * 在河谷鎮酒館聽聞「六大巨龍傳說」（夢境、戰爭〔灰石堡黑龍〕、黑暗、虛空、毀滅、生命）後執行：
 * 自動掛上中期長線主線 main_six_dragons（Lv.12 前灰色鎖定，不干擾前期自由探索）。
 */
export function onDragonLegendLearned(state: GameState): void {
  setFlag(state, 'six_dragons_legend_learned', true)
  if (!state.stories?.[MAIN_SIX_DRAGONS_ID]) {
    startStory(state, MAIN_SIX_DRAGONS_ID)
  }
  refreshStoryMarkers(state)
}

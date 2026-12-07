/**
 * 生成「灰石堡外幽暗洞窟・魯恩與俘虜蕾婭同行」真實引擎存檔：
 * - 完整走過序章真實流程：囚車 -> 灰石堡 -> 霍克隊長陣亡 -> 拿武器魯恩入隊 -> 黑龍必敗墜入地牢 -> 擊敗蕾婭並綁走為俘虜 -> 踏入幽暗洞窟 (sm_deprived_cave)
 * - 主角為 Lv.2 戰士（林恩，裝備守軍長劍與備用治療藥水），正好能體驗：
 *   1) 2 人（主角 + 魯恩，俘虜蕾婭不參戰）挑戰洞窟 Boss「晶甲洞窟巨魔・碎骨者」的勉強險勝平衡與藍武寶箱掉落
 *   2) 穿過洞窟出口 (20, 7) 後洞窟永久封死、魯恩離別 + 蕾婭震驚被打斷的 Galgame 過場
 *   3) 河谷鎮開啟兩條主線（「尋找魯恩」呈現 Lv.10 灰色鎖定，白銀堡同步鎖閉）
 * - 輸出至：C:\Users\ASUS\Desktop\埃隆迪亚大陆\幽暗洞窟-鲁恩与俘虏蕾娅存档.json
 */

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { newGame, addItem } from '../src/engine/state'
import { afterCombat, cellAt, currentArea, enterLocation } from '../src/engine/grid'
import { act, finishCombat } from '../src/engine/combat'
import { resolveCaptive } from '../src/engine/captives'
import { playNode } from '../src/engine/story'
import {
  DEPRIVED_CAVE_BOSS_POS,
  DEPRIVED_CAVE_MAP_ID,
  DEPRIVED_PROLOGUE_STORY_ID,
  initDeprivedPrologue,
} from '../src/engine/deprivedPrologue'
import { parseSaveFile } from '../src/stores/saves'

export function generateCaveRuneLeiaSave() {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    birthplace: 'dawnlight',
    origin: 'deprived',
    seed: 20261206,
  })
  enterLocation(state)
  initDeprivedPrologue(state)
  state.pendingCutscene = null

  // 1. 灰石堡校場：找霍克隊長 -> 黑龍天降
  const keep = currentArea(state)
  state.position = { area: keep.key, x: 12, y: 3 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:find_captain`)
  state.pendingCutscene = null

  // 2. 武器架拿守軍長劍 + 魯恩入隊
  state.position = { area: keep.key, x: 18, y: 10 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:grab_weapon`, 0)

  // 3. 迎戰黑翼災龍（劇情必敗 -> 轉入地下地牢）
  state.position = { area: keep.key, x: 12, y: 4 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:dragon_siege`)
  if (state.combat?.phase === 'deploy') act(state, { type: 'deploy_confirm' })
  for (let i = 0; i < 30 && state.combat?.status === 'ongoing'; i++) {
    act(state, { type: 'end_turn' })
  }
  const dragonRep = finishCombat(state)
  afterCombat(state, dragonRep)

  // 3.5 衝入右側東塔進入地下地牢
  const keepAfterSiege = currentArea(state)
  state.position = { area: keepAfterSiege.key, x: 21, y: 7 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:escape_to_tower`)

  // 4. 地牢出口擊敗蕾婭 + 4 士兵 -> 戰後處置選「綁走」成為俘虜隨行（不參戰）
  const dungeon = currentArea(state)
  state.position = { area: dungeon.key, x: 22, y: 16 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade`, 1)
  for (const c of state.combat!.combatants) {
    if (c.side === 'enemy') c.hp = 0
  }
  state.combat!.status = 'victory'
  const leiaRep = finishCombat(state)
  afterCombat(state, leiaRep)
  state.pendingCutscene = null
  resolveCaptive(state, 'npc_leia', 'abduct')

  // 5. 離開地牢，踏入灰石堡外幽暗洞窟 (sm_deprived_cave)
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:enter_cave_after_leia`)
  const cave = currentArea(state)
  if (cave.key !== `sm/${DEPRIVED_CAVE_MAP_ID}`) {
    throw new Error(`Expected to be in sm/${DEPRIVED_CAVE_MAP_ID}, got ${cave.key}`)
  }

  // 6. 將主角調整至合理的 Lv.2 狀態、全隊回滿血量與體力、附帶 3 瓶小型治療藥水方便老大實測 Boss 戰
  const pc = state.party.find((m) => m.isPlayer)!
  if (pc.level < 2) {
    pc.level = 2
    pc.maxHp += 6
  }
  for (const m of state.party) {
    m.hp = m.maxHp
    m.status = m.status.filter((s) => s !== 'heavy_injury' && s !== 'downed')
  }
  addItem(state.inventory, '小型治療藥水', 3)
  state.pendingCutscene = null

  // 驗證存檔核心狀態無誤
  const hasRune = state.party.some((m) => m.id === 'npc_rune')
  const hasCaptiveLeia = state.party.some((m) => m.id === 'npc_leia' && m.bond === 'captive' && m.nonCombatant)
  const bossCell = cellAt(cave, DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)
  const exitCell = cellAt(cave, 20, 7)
  if (!hasRune || !hasCaptiveLeia || bossCell?.kind !== 'boss' || exitCell?.storyNode !== `${DEPRIVED_PROLOGUE_STORY_ID}:cave_to_rivervale`) {
    throw new Error(`Save state sanity check failed: hasRune=${hasRune}, hasCaptiveLeia=${hasCaptiveLeia}, boss=${bossCell?.kind}, exit=${exitCell?.storyNode}`)
  }

  const payload = {
    state,
    narrations: {},
    usage: {},
  }
  const raw = JSON.stringify(payload, null, 2)
  // 驗證可被遊戲匯入系統 100% 正常解析
  const parsed = parseSaveFile(raw)
  if (!parsed?.state?.party?.length) {
    throw new Error('parseSaveFile validation failed')
  }

  const outPath = resolve('C:\\Users\\ASUS\\Desktop\\埃隆迪亚大陆\\幽暗洞窟-鲁恩与俘虏蕾娅存档.json')
  writeFileSync(outPath, raw, 'utf8')
  console.log(`Saved -> ${outPath}`)
  console.log(`Area: ${state.position?.area} (${state.position?.x}, ${state.position?.y})`)
  console.log(
    'Party:',
    state.party.map((m) => `${m.name}(Lv.${m.level}, bond=${m.bond ?? 'pc'}, nonCombatant=${!!m.nonCombatant}, hp=${m.hp}/${m.maxHp})`).join(' | '),
  )
  return { outPath, state }
}

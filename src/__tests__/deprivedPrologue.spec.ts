import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commitReport, newGame } from '@/engine/state'
import { applyPendingMove, startJourney } from '@/engine/road'
import { afterCombat, afterDefeat, cellAt, currentArea, enterLocation, move, openNearbyChest, placeAt, sight, stepFreeCell, tavernSpot, walkable } from '@/engine/grid'
import { resolvePrologueHint } from '@/engine/prologueGuide'
import { inDarkness } from '@/engine/light'
import { findSmoothPath } from '@/engine/freeMove'
import {
  avoidCaveBoss,
  DEPRIVED_CAVE_BOSS_ID,
  DEPRIVED_CAVE_BOSS_POS,
  DEPRIVED_CAVE_MAP_ID,
  DEPRIVED_DUNGEON_MAP_ID,
  DEPRIVED_KEEP_MAP_ID,
  DEPRIVED_PROLOGUE_STORY_ID,
  FIND_RUNE_UNLOCK_LEVEL,
  grantDeprivedDungeonTorch,
  initDeprivedPrologue,
  maybeTriggerBarracksVisitCutscene,
  MAIN_DRAGON_MYSTERY_ID,
  MAIN_FIND_RUNE_ID,
  MAIN_SIX_DRAGONS_ID,
  SILVERKEEP_ID,
  SIX_DRAGONS_UNLOCK_LEVEL,
  startCaveBossCombat,
} from '@/engine/deprivedPrologue'
import { resolveTrackedTask } from '@/engine/taskTracker'
import { enterSpecial } from '@/engine/specialMaps'
import { joinParty } from '@/engine/party'
import { locationLockReason, locationOpen, setFlag } from '@/engine/storyFlags'
import { refreshStoryMarkers, storyDef, storyPauseReason, storyUnlockLevel } from '@/engine/story'
import { syncGear } from '@/engine/gear'
import { npcRecord } from '@/engine/npcs'
import { storySpotProblem } from '@/engine/specialMapMods'
import { act, actorReachable, finishCombat, footprintCells, isInRange, startCombat } from '@/engine/combat'
import { VALID_BATTLE_THEMES, normalizeBattleTheme } from '@/engine/combatGrid'
import { computeBattleTileSpecs } from '@/components/tabletop/battleDiorama3D'
import { resolveCaptive } from '@/engine/captives'
import { isNoncombatant } from '@/engine/party'
import { peopleHere } from '@/engine/population'
import { applyStoryCheck, playNode, setupStoryCheck } from '@/engine/story'
import { builtinMonsterIcon } from '@/engine/builtinIcons'
import { hasCustomCharSprite, resolveCharSpriteId } from '@/components/ui/charSprites'
import { enemies, npcs as namedNpcs, specialMaps } from '@/engine/data'
import worldbook from '../../data/worldbook/elondia.worldbook.json'
import {
  askRuneOnCart,
  buildRuneCartPrompt,
  RUNE_CART_PRESETS,
  runeWorldbookLore,
} from '@/engine/runeCartChat'
import {
  ALL_LEIA_MOODS,
  LEIA_PRESET_OUTCOMES,
  askLeiaAfterDefeat,
  buildLeiaDefeatPrompt,
  evaluateLeiaPersuasionFallback,
  parseLeiaMoodReply,
  parseLeiaPersuasionJson,
} from '@/engine/leiaDefeatChat'
import { pendingEvents } from '@/components/events/eventQueue'

describe('deprived prologue: Rune worldbook & cart AI chat, expanded 25x18 Greyrock Keep, dragon fire strike & weapon pickup', () => {
  it('stores Rune slave-adventurer lore in worldbook #63 and wires presets + AI prompt + fallback', async () => {
    const lore = runeWorldbookLore()
    expect(lore).toContain('鲁恩')
    expect(lore).toContain('冒险者')
    expect(lore).toContain('贵族')
    expect(lore).toContain('灰石堡')
    expect(lore).toContain('反抗军')
    expect(lore).toContain('晨曦王国')
    expect(lore).toContain('白银堡')
    expect(lore).toContain('争储')

    expect(RUNE_CART_PRESETS.map((p) => p.label)).toEqual(['你是誰？', '這是哪兒？'])
    for (const p of RUNE_CART_PRESETS) {
      expect(p.runeReply).toContain('魯恩')
      expect(p.runeReply).toContain('灰石堡')
    }

    const prompt = buildRuneCartPrompt('無名者', [], '這條鐵鏈怎麼解開？', 'zh-Hant')
    expect(prompt.system).toContain('<worldbook>')
    expect(prompt.system).toContain('灰石堡')
    expect(prompt.system).toContain('貴族')
    expect(prompt.user).toContain('這條鐵鏈怎麼解開？')

    const fallback = await askRuneOnCart({
      playerName: '無名者',
      history: [],
      message: '我頭好痛，這是要去哪？',
      ai: { ready: false, provider: 'openai', config: { apiKey: '', model: '' } },
    })
    expect(fallback.source).toBe('fallback')
    expect(fallback.text).toContain('魯恩')
    expect(fallback.text).toContain('灰石堡')
  })

  it('defines expanded 25x18 sm_deprived_keep with archery targets, scarecrows, weapon racks, carts, slaves & soldiers', () => {
    const def = specialMaps[DEPRIVED_KEEP_MAP_ID]
    expect(def).toBeDefined()
    expect(def?.name).toBe('灰石堡校場')
    expect(def?.grid?.length).toBe(18)
    expect(def?.grid?.[0]?.length).toBe(25)

    // 確認三個任務點皆合法且可站立
    expect(storySpotProblem(DEPRIVED_KEEP_MAP_ID, 12, 3)).toBeUndefined()
    expect(storySpotProblem(DEPRIVED_KEEP_MAP_ID, 18, 10)).toBeUndefined()
    expect(storySpotProblem(DEPRIVED_KEEP_MAP_ID, 12, 4)).toBeUndefined()

    // 確認校場包含箭靶、草人、武器架、囚車、木箱、木桶、火盆
    const joined = (def?.grid ?? []).join('')
    expect(joined).toContain('A')
    expect(joined).toContain('K')
    expect(joined).toContain('W')
    expect(joined).toContain('c')
    expect(joined).toContain('x')
    expect(joined).toContain('r')
    expect(joined).toContain('F')

    // 確認灰石堡固定 NPC 包含魯恩、隊長、多名士兵與多名奴隸
    const keepNpcs = namedNpcs.filter((n) => n.fixed?.area === `sm/${DEPRIVED_KEEP_MAP_ID}`)
    expect(keepNpcs.length).toBeGreaterThanOrEqual(11)
    expect(keepNpcs.filter((n) => n.id.startsWith('npc_keep_guard_')).length).toBeGreaterThanOrEqual(6)
    expect(keepNpcs.filter((n) => n.id.startsWith('npc_keep_slave_')).length).toBeGreaterThanOrEqual(4)
    expect(enemies.deprived_black_dragon?.name).toBe('黑翼災龍・沃爾卡斯')
    expect(enemies.deprived_black_dragon?.footprint).toEqual({ w: 3, h: 2 })
    expect(builtinMonsterIcon('deprived_black_dragon')).toContain('sprites/bosses/deprived_black_dragon/portrait.webp')
    expect(resolveCharSpriteId({ id: 'npc_rune', role: 'npc', classId: 'fighter', gender: 'male' })).toBe('npc_rune')
  })

  it('runs full flow: cart cutscene -> keep exploration -> find captain -> dragon fire kills captain -> grab weapon -> unwinnable dragon siege', () => {
    const state = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed: 99 })
    enterLocation(state)
    initDeprivedPrologue(state)

    // 1. 一無所有者開局：零金幣、空行囊、無武器、先播馬車互動過場、落地在南門囚車停靠區 (12, 13)
    expect(state.origin).toBe('deprived')
    expect(state.pendingCutscene).toBe('deprived_cart')
    expect(state.money_cc).toBe(0)
    expect(state.inventory).toHaveLength(0)
    expect(state.party[0]?.gear?.main_hand).toBeUndefined()
    expect(state.position).toEqual({ area: `sm/${DEPRIVED_KEEP_MAP_ID}`, x: 12, y: 13 })

    // 本用例聚焦既有黑龍主線：明確模擬已完成集合、骰局與營房長休，教學流程由專屬測試覆蓋。
    state.pendingCutscene = null
    setFlag(state, 'deprived_tutorial_camp_started')
    setFlag(state, 'deprived_tutorial_dice_done')
    setFlag(state, 'deprived_tutorial_sleep_done')
    refreshStoryMarkers(state)
    // 校場完好無損，次日可前往北側點將台找隊長。
    const area = currentArea(state)
    expect(walkable(cellAt(area, 12, 13))).toBe(true)
    expect(cellAt(area, 6, 5)?.kind).toBe('archery_target')
    expect(cellAt(area, 3, 7)?.kind).toBe('scarecrow')
    expect(cellAt(area, 18, 9)?.kind).toBe('weapon_rack')
    expect(cellAt(area, 7, 13)?.kind).toBe('cart')
    expect(cellAt(area, 12, 3)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:find_captain`)
    // 還沒找隊長前，選武器任務點尚未出現
    expect(cellAt(area, 18, 10)?.storyNode).toBeUndefined()

    // 2. 任務一：找到灰石堡隊長 (12, 3) -> 天降烈焰噴死霍克隊長 + 拉起火焰特效 + 北側燒為焦土 + 解鎖東側找武器任務點 (18, 10)
    state.position = { area: area.key, x: 12, y: 3 }
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:find_captain`)
    expect(state.pendingCutscene).toBe('deprived_dragon_strike')
    expect(state.flags['story:deprived_dragon_arrived']).toBe(true)
    expect(state.npcs?.npc_keep_guard_a?.dead).toBe(true)
    expect(cellAt(currentArea(state), 12, 3)?.kind).toBe('ash_ground')
    expect(cellAt(currentArea(state), 18, 10)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:grab_weapon`)
    state.pendingCutscene = null
    expect(resolvePrologueHint(state)?.step).toBe(5)

    // 3. 任務二：依魯恩指示奔向東側武器架，靠近 (18, 10) 時自動觸發全螢幕緊急武裝過場動畫，選擇武器後自動裝備、魯恩入隊、解鎖抗龍戰 (12, 4)
    state.position = { area: area.key, x: 16, y: 10 }
    stepFreeCell(state, 17, 10)
    expect(state.pendingCutscene).toBe('deprived_grab_weapon')
    expect(resolvePrologueHint(state)).toBeNull()
    state.pendingCutscene = null
    state.position = { area: area.key, x: 18, y: 10 }
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:grab_weapon`, 0)
    expect(state.party[0]?.gear?.main_hand?.name).toContain('守軍長劍')
    expect(state.party.some((m) => m.id === 'npc_rune')).toBe(true)
    expect(state.flags['story:deprived_armed']).toBe(true)
    expect(resolvePrologueHint(state)?.step).toBe(6)
    expect(cellAt(currentArea(state), 12, 4)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:dragon_siege`)

    // 4. 任務三：迎戰黑翼災龍（隊長霍克已死不會參戰，由魯恩與倖存守軍托馬斯、馬庫斯、巴倫並肩迎戰，且保證劇情必敗）
    state.position = { area: area.key, x: 12, y: 4 }
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:dragon_siege`)
    const combat = state.combat!
    expect(combat).toBeDefined()
    expect(combat.scriptedDefeat).toBe(true)
    const dragon = combat.combatants.find((c) => c.defId === 'deprived_black_dragon')!
    expect(dragon).toBeDefined()
    expect(dragon.footprint).toEqual({ w: 3, h: 2 })
    const dragonCells = footprintCells(dragon.pos!, dragon.footprint)
    expect(dragonCells).toHaveLength(6)
    // 確認玩家站在黑龍 6 格右下緣外 1 格即可近戰命中，且不可踩入黑龍佔據的 6 格
    const pcUnit = combat.combatants.find((c) => c.id === state.party[0]!.id)!
    const edgeSpot = { x: dragon.pos!.x + 2, y: dragon.pos!.y + 2 }
    const savedPcPos = { ...pcUnit.pos! }
    pcUnit.pos = edgeSpot
    expect(isInRange(combat, pcUnit, dragon, 1)).toBe(true)
    const reachFromEdge = actorReachable(combat, pcUnit)
    for (const dc of dragonCells) {
      expect(reachFromEdge.has(`${dc.x},${dc.y}`)).toBe(false)
    }
    pcUnit.pos = savedPcPos

    expect(combat.combatants.some((c) => c.id === 'npc_rune' && c.side === 'party')).toBe(true)
    expect(combat.combatants.some((c) => c.npcId === 'npc_keep_guard_a')).toBe(false)
    expect(combat.combatants.some((c) => c.npcId === 'npc_keep_guard_b' && c.side === 'party')).toBe(true)
    expect(combat.combatants.some((c) => c.npcId === 'npc_keep_guard_c' && c.side === 'party')).toBe(true)
    expect(combat.combatants.some((c) => c.npcId === 'npc_keep_guard_d' && c.side === 'party')).toBe(true)

    if (combat.phase === 'deploy') act(state, { type: 'deploy_confirm' })
    for (let guard = 0; guard < 24 && state.combat?.status === 'ongoing'; guard++) {
      act(state, { type: 'end_turn' })
    }
    expect(state.combat?.status).toBe('defeat')

    const report = finishCombat(state)
    afterCombat(state, report)
    expect(report.outcome.tags).toContain('劇情必敗')
    expect(state.pendingDefeat).toBeUndefined()
    expect(state.party[0]?.status).not.toContain('grievous_wound')
    expect(state.flags['story:deprived_dragon_fought']).toBe(true)
    expect(state.position?.area).toBe(`sm/${DEPRIVED_KEEP_MAP_ID}`)
    // 戰敗後主角與魯恩脫險喘息，保留安全血量準備進塔逃亡
    expect(state.party[0]!.hp).toBeGreaterThanOrEqual(12)

    // 5. 黑龍戰敗後城堡裡的人四散而逃（校場原守兵與奴隸全數消失），右側東塔門前 (21, 7) 亮起逃生任務點且塔內通道 (23, 7) 開啟
    const keepAfterSiege = currentArea(state)
    expect(peopleHere(state)).toHaveLength(0)
    expect(cellAt(keepAfterSiege, 22, 7)?.kind).toBe('tower_door')
    expect(cellAt(keepAfterSiege, 22, 5)?.kind).toBe('watch_tower')
    expect(cellAt(keepAfterSiege, 23, 7)?.kind).toBe('link')
    expect(cellAt(keepAfterSiege, 23, 7)?.link?.area).toBe(`sm/${DEPRIVED_DUNGEON_MAP_ID}`)
    expect(cellAt(keepAfterSiege, 21, 7)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:escape_to_tower`)
    // 確保從校場中央／入口能順暢走到東側守望塔門口 (21, 7) 與塔底通道 (23, 7)，絕不被裝飾格擋死
    expect(findSmoothPath(keepAfterSiege, { x: 12.5, y: 13.5 }, { x: 21.5, y: 7.5 })).toBeTruthy()
    expect(findSmoothPath(keepAfterSiege, { x: 21.5, y: 7.5 }, { x: 23.5, y: 7.5 })).toBeTruthy()

    // 6. 與魯恩衝進右側東塔 -> 進入全新線性地下地牢 sm_deprived_dungeon
    state.position = { area: keepAfterSiege.key, x: 21, y: 7 }
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:escape_to_tower`)
    expect(state.flags['story:deprived_entered_dungeon']).toBe(true)
    expect(state.position?.area).toBe(`sm/${DEPRIVED_DUNGEON_MAP_ID}`)

    const dungeon = currentArea(state)
    expect(dungeon.width).toBe(27)
    // 剛踏入地下地牢時一片漆黑（無火把），邁出第一步立刻觸發魯恩點亮並遞交火把的過場
    expect(dungeon.lighting).toBe('dark')
    expect(sight(state, dungeon)).toBe(0)
    expect(inDarkness(state, dungeon)).toBe(true)
    move(state, 1, 0)
    expect(state.pendingCutscene).toBe('deprived_dungeon_torch')
    grantDeprivedDungeonTorch(state)
    state.pendingCutscene = null
    expect(state.light?.item).toBe('火把（10 根）')
    expect(sight(state, dungeon)).toBeGreaterThanOrEqual(2)
    expect(inDarkness(state, dungeon)).toBe(false)
    // 驗證營房查房過場觸發與魯恩 6 種立繪差分資源就位
    const barracksState = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 11 })
    setFlag(barracksState, 'deprived_tutorial_camp_started', true)
    expect(maybeTriggerBarracksVisitCutscene(barracksState, 'sm/sm_deprived_barracks')).toBe(true)
    expect(barracksState.pendingCutscene).toBe('deprived_barracks_visit')
    for (const mood of ['neutral', 'serious', 'smile', 'shout', 'worried', 'smirk']) {
      expect(existsSync(resolve(process.cwd(), `public/portraits/rune/${mood}.webp`))).toBe(true)
    }
    expect(dungeon.height).toBe(19)
    expect(dungeon.cells.some((c) => c.kind === 'torch_wall')).toBe(true)
    expect(dungeon.cells.some((c) => c.kind === 'cell_bars')).toBe(true)
    expect(dungeon.cells.some((c) => c.kind === 'cell_gate')).toBe(true)

    const chests = dungeon.cells.filter((c) => c.kind === 'chest')
    expect(chests.length).toBeGreaterThanOrEqual(4)
    expect(chests.every((c) => !c.lock)).toBe(true)

    const soldierCells = dungeon.cells.filter((c) => (c.kind === 'encounter' || c.kind === 'elite') && c.group?.length)
    expect(soldierCells.length).toBeGreaterThanOrEqual(5)
    for (const sc of soldierCells) {
      expect(sc.group!.every(([id]) => id === 'greyrock_soldier')).toBe(true)
    }

    // 灰石堡士兵保守數值、專屬精靈與世界書 #64 驗證
    const soldier = enemies.greyrock_soldier!
    expect(soldier).toBeDefined()
    expect(soldier.level).toBe(1)
    expect(soldier.hp).toBeLessThanOrEqual(20)
    expect(soldier.ap).toBeLessThanOrEqual(3)
    expect(builtinMonsterIcon('greyrock_soldier')).toContain('sprites/chars/greyrock_soldier/portrait.webp')
    expect(hasCustomCharSprite('greyrock_soldier')).toBe(true)
    expect(resolveCharSpriteId({ id: 'npc_keep_guard_b', role: 'npc', classId: 'ranger', gender: 'male' })).toBe('greyrock_soldier')
    const wb64 = (worldbook as { entries: Record<string, { content: string }> }).entries['64']
    expect(wb64?.content).toContain('灰石堡士兵')
    expect(wb64?.content).toContain('红白四格方盾')

    // 7. 抵達地牢出口 (22, 16)：女百夫長蕾婭帶著 4 名灰石堡士兵堵門！
    expect(cellAt(dungeon, 22, 16)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade`)
    expect(peopleHere(state).some((p) => p.rec.id === 'npc_leia')).toBe(true)
    expect(hasCustomCharSprite('npc_leia')).toBe(true)
    expect(resolveCharSpriteId({ id: 'npc_leia', role: 'npc', classId: 'fighter', gender: 'female' })).toBe('npc_leia')
    const wb65 = (worldbook as { entries: Record<string, { content: string }> }).entries['65']
    expect(wb65?.content).toContain('蕾娅')

    // 7A. 驗證說服分支（魅力 DC 15）：用克隆快照測說服成功直接進洞窟
    const persuadeState = JSON.parse(JSON.stringify(state)) as typeof state
    persuadeState.position = { area: dungeon.key, x: 22, y: 16 }
    const checkInfo = setupStoryCheck(persuadeState, `${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade:0`)
    expect(checkInfo.attr).toBe('cha')
    expect(checkInfo.dc).toBe(15)
    const dummyReport = { schema_version: "0.1", report_id: "r_persuade", kind: "action", time: { start: { ...persuadeState.time }, end: { ...persuadeState.time } }, location: { at: persuadeState.location, region: "central", scene: "地牢" }, party: [], outcome: { result: "success", summary: "" }, changes: {} } as any
    applyStoryCheck(persuadeState, dummyReport, `${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade:0`, 'success')
    commitReport(persuadeState, dummyReport)
    expect(persuadeState.flags["story:deprived_leia_persuaded"]).toBe(true)
    expect(persuadeState.pendingMove?.special_map).toBe(DEPRIVED_CAVE_MAP_ID)
    applyPendingMove(persuadeState)
    expect(persuadeState.position?.area).toBe(`sm/${DEPRIVED_CAVE_MAP_ID}`)

    // 7A-2. 驗證說服失敗自動翻臉開戰（蕾婭 + 4 名灰石堡士兵）
    const failPersuadeState = JSON.parse(JSON.stringify(state)) as typeof state
    failPersuadeState.position = { area: dungeon.key, x: 22, y: 16 }
    const failDummy = JSON.parse(JSON.stringify(dummyReport))
    applyStoryCheck(failPersuadeState, failDummy, `${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade:0`, 'failure')
    expect(failPersuadeState.combat?.combatants.some((c) => c.npcId === 'npc_leia' && c.side === 'enemy')).toBe(true)
    expect(failPersuadeState.combat?.combatants.filter((c) => c.defId === 'greyrock_soldier' && c.side === 'enemy')).toHaveLength(4)
    expect(persuadeState.party.some((m) => m.id === 'npc_rune')).toBe(true)

    // 7B. 驗證戰敗分支（魯恩掩護斷後離隊但沒死，主角一人安全逃入洞窟）
    const loseState = JSON.parse(JSON.stringify(state)) as typeof state
    loseState.position = { area: dungeon.key, x: 22, y: 16 }
    playNode(loseState, `${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade`, 1)
    expect(loseState.combat?.safeDefeat).toBe(true)
    expect(loseState.combat?.subdueFoes).toBe(true)
    expect(loseState.combat?.combatants.some((c) => c.npcId === 'npc_leia' && c.side === 'enemy')).toBe(true)
    expect(loseState.combat?.combatants.filter((c) => c.defId === 'greyrock_soldier' && c.side === 'enemy')).toHaveLength(4)
    loseState.combat!.status = 'defeat'
    const loseRep = finishCombat(loseState)
    afterCombat(loseState, loseRep)
    expect(loseRep.outcome.tags).toContain('劇情撤退')
    expect(loseState.pendingDefeat).toBeUndefined()
    expect(loseState.party[0]!.hp).toBeGreaterThanOrEqual(12)
    expect(loseState.party.some((m) => m.id === 'npc_rune')).toBe(false)
    expect(loseState.npcs?.npc_rune?.dead).toBeFalsy()
    expect(loseState.flags['story:deprived_rune_covered']).toBe(true)
    expect(loseState.position?.area).toBe(`sm/${DEPRIVED_CAVE_MAP_ID}`)

    // 7C. 驗證勝利分支：打贏蕾婭 + 4 士兵 -> 蕾婭進入戰後處置 -> 選「綁走」進隊但不參戰 -> 進野怪洞窟 -> 直通河谷鎮郊外
    state.position = { area: dungeon.key, x: 22, y: 16 }
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:leia_blockade`, 1)
    for (const c of state.combat!.combatants) if (c.side === "enemy") c.hp = 0
    state.combat!.status = 'victory'
    const winRep = finishCombat(state)
    afterCombat(state, winRep)
    expect(state.flags['story:deprived_leia_defeated']).toBe(true)
    expect(state.pendingCutscene).toBe('deprived_leia_defeat')
    expect(state.captives?.npcs).toContain('npc_leia')
    // 播 Galgame 過場期間絕不可彈出舊「戰後處置」視窗
    expect(pendingEvents(state)).toEqual([])
    expect(state.npcs?.npc_leia?.dead).toBeFalsy()
    state.pendingCutscene = null

    // 在戰後處置選擇「綁走」：蕾婭加入隊伍但標記為俘虜／不參戰
    resolveCaptive(state, 'npc_leia', 'abduct')
    expect(state.captives).toBeUndefined()
    const leiaMember = state.party.find((m) => m.id === 'npc_leia')!
    expect(leiaMember).toBeDefined()
    expect(leiaMember.bond).toBe('captive')
    expect(leiaMember.nonCombatant).toBe(true)
    expect(isNoncombatant(leiaMember)).toBe(true)

    // 離開地牢進入野怪洞窟 sm_deprived_cave
    expect(cellAt(currentArea(state), 22, 16)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:enter_cave_after_leia`)
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:enter_cave_after_leia`)
    expect(state.position?.area).toBe(`sm/${DEPRIVED_CAVE_MAP_ID}`)
    const cave = currentArea(state)
    expect(cave.lighting).toBe('lit')
    const caveMonsters = cave.cells.filter((c) => (c.kind === 'encounter' || c.kind === 'elite') && c.group?.length)
    expect(caveMonsters.length).toBeGreaterThanOrEqual(4)
    expect(caveMonsters.every((m) => m.group!.every(([id]) => id === 'goblin' || id === 'giant_rat'))).toBe(true)

    // 驗證進洞窟打哥布林時，被綁走的蕾婭絕對不會上場參戰！
    const caveFight = startCombat(state, [['goblin', 1]], { deploy: true })
    expect(caveFight.combatants.some((c) => c.id === 'npc_leia')).toBe(false)
    expect(caveFight.combatants.some((c) => c.id === 'pc')).toBe(true)
    state.combat = undefined

    // 穿過幽暗洞窟出口 (20, 7) -> 直抵河谷鎮郊外 (rivervale/outskirts)
    // 離開洞窟後：洞窟永久封閉不可再入、魯恩離隊赴北方白銀堡、拉起離別 Galgame 過場、序章完結、開啟兩條主線（尋找魯恩 10 級前鎖定）
    expect(cellAt(cave, 20, 7)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:cave_to_rivervale`)
    state.position = { area: cave.key, x: 20, y: 7 }
    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:cave_to_rivervale`)
    expect(state.location).toBe('rivervale')
    expect(state.position?.area).toBe('rivervale/outskirts')
    expect(state.party.some((m) => m.id === 'npc_leia' && m.nonCombatant)).toBe(true)
    expect(state.party.some((m) => m.id === 'npc_rune')).toBe(false)
    expect(state.flags['story:deprived_cave_sealed']).toBe(true)
    expect(state.flags['story:deprived_rune_departed_at_cave']).toBe(true)
    expect(state.pendingCutscene).toBe('deprived_cave_exit_farewell')
    expect(state.stories?.[DEPRIVED_PROLOGUE_STORY_ID]?.status).toBe('completed')

    // 洞窟坍塌封死後不可再進入
    expect(() => enterSpecial(state, DEPRIVED_CAVE_MAP_ID)).toThrow(/坍塌|封死/)

    // 兩條後續主線：河谷鎮打聽巨龍傳說（立刻可做）與尋找魯恩（10 級前灰色鎖定）
    expect(state.stories?.[MAIN_DRAGON_MYSTERY_ID]?.status).toBe('active')
    expect(storyPauseReason(state, storyDef(MAIN_DRAGON_MYSTERY_ID, state)!)).toBeUndefined()
    expect(state.stories?.[MAIN_FIND_RUNE_ID]?.status).toBe('active')
    const findRuneDef = storyDef(MAIN_FIND_RUNE_ID, state)!
    expect(storyUnlockLevel(state, findRuneDef)).toBe(FIND_RUNE_UNLOCK_LEVEL)
    expect(storyPauseReason(state, findRuneDef)).toBe('level')

    // 進河谷鎮酒館打聽巨龍傳說：獲知「六大巨龍」（夢境、戰爭〔灰石堡黑龍〕、黑暗、虛空、毀滅、生命）後即完成引導，轉為中期鎖定主線並進入自由探索
    state.pendingCutscene = null
    enterLocation(state)
    const tavernPos = tavernSpot('rivervale')
    expect(tavernPos).toBeDefined()
    state.position = { area: tavernPos!.area, x: tavernPos!.x, y: tavernPos!.y }
    const legendReport = playNode(state, `${MAIN_DRAGON_MYSTERY_ID}:investigate_rivervale_tavern`)
    expect('outcome' in legendReport).toBe(true)
    if ('outcome' in legendReport) {
      for (const kw of ['夢境', '戰爭', '黑暗', '虛空', '毀滅', '生命', '灰石堡']) {
        expect(legendReport.outcome.summary).toContain(kw)
      }
    }
    expect(state.stories?.[MAIN_DRAGON_MYSTERY_ID]?.status).toBe('completed')
    expect(state.flags['story:six_dragons_legend_learned']).toBe(true)
    expect(state.stories?.[MAIN_SIX_DRAGONS_ID]?.status).toBe('active')
    const sixDragonsDef = storyDef(MAIN_SIX_DRAGONS_ID, state)!
    expect(storyUnlockLevel(state, sixDragonsDef)).toBe(SIX_DRAGONS_UNLOCK_LEVEL)
    expect(storyPauseReason(state, sixDragonsDef)).toBe('level')
    // 聽完酒館傳說後，兩條長線主線皆屬中後期鎖定，頂部追蹤器不搶焦，正式交由玩家自由探索！
    expect(resolveTrackedTask(state)).toBeNull()

    // 驗證世界書 #72 同步收錄六龍傳說
    const wbEntries = (worldbook as unknown as { entries: Record<string, { content?: string }> }).entries
    const sixDragonsLore = wbEntries['72']?.content ?? ''
    for (const kw of ['梦境', '战争', '黑暗', '虚空', '毁灭', '生命', '灰石堡']) {
      expect(sixDragonsLore).toContain(kw)
    }

    // 白銀堡在 10 級前完全無法前往
    expect(locationOpen(state, SILVERKEEP_ID)).toBe(false)
    expect(locationLockReason(state, SILVERKEEP_ID)).toContain('10 級')
    expect(() => startJourney(state, SILVERKEEP_ID)).toThrow(/10 級|Lv\.10|無法前往/)

    // 升至 10 級後，尋找魯恩與白銀堡雙雙解鎖（六龍主線仍維持 Lv.12 鎖定）
    state.party[0]!.level = 10
    expect(storyPauseReason(state, findRuneDef)).toBeUndefined()
    expect(storyPauseReason(state, sixDragonsDef)).toBe('level')
    expect(locationOpen(state, SILVERKEEP_ID)).toBe(true)
    expect(locationLockReason(state, SILVERKEEP_ID)).toBeNull()

    // 升至 12 級（中期）後，六龍主線同步解鎖！
    state.party[0]!.level = 12
    expect(storyPauseReason(state, sixDragonsDef)).toBeUndefined()
  })

  it('generates valid BattleTheme + 3-tier elevation tactical grids across all 3 Greyrock special maps (keep, dungeon, cave)', () => {
    const state = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed: 123 })
    enterLocation(state)
    initDeprivedPrologue(state)
    state.pendingCutscene = null

    const cases: Array<{ mapId: string; expectedTheme: string; enemies: [string, number][] }> = [
      { mapId: DEPRIVED_KEEP_MAP_ID, expectedTheme: 'castle', enemies: [['greyrock_soldier', 2]] },
      { mapId: DEPRIVED_DUNGEON_MAP_ID, expectedTheme: 'dungeon', enemies: [['greyrock_soldier', 2]] },
      { mapId: DEPRIVED_CAVE_MAP_ID, expectedTheme: 'dungeon', enemies: [['goblin', 2]] },
    ]

    for (const c of cases) {
      state.position = { area: `sm/${c.mapId}`, x: 5, y: 5 }
      const combat = startCombat(state, c.enemies, { deploy: true })
      const grid = combat.grid!
      expect(grid).toBeDefined()
      expect(grid.theme).toBe(c.expectedTheme)
      expect(VALID_BATTLE_THEMES.has(grid.theme)).toBe(true)
      expect(grid.elevations?.length).toBe(grid.width * grid.height)
      const uniqueElevs = new Set(grid.elevations)
      expect(uniqueElevs.size).toBeGreaterThanOrEqual(2)
      expect(grid.tiles.some((t) => t === 'stairs')).toBe(true)
      // 3D 立體戰盤規格計算不得因主題或高低差拋錯
      const specs = computeBattleTileSpecs({
        id: `test_${c.mapId}`,
        width: grid.width,
        height: grid.height,
        theme: grid.theme,
        tiles: grid.tiles,
        elevations: grid.elevations,
        cellPx: 129,
      })
      expect(specs).toHaveLength(grid.width * grid.height)
      state.combat = undefined
    }

    // 舊存檔若留下非法 'cave' 主題也能自動正規化為 'dungeon'
    expect(normalizeBattleTheme('cave')).toBe('dungeon')
    expect(specialMaps[DEPRIVED_CAVE_MAP_ID]?.biome).toBe('dungeon')
  })

  it('wires Leia post-battle Galgame cutscene: 6 half-body WebPs, bound CG, mood parsing, presets & AI fallback', async () => {
    const root = resolve(process.cwd(), 'public')
    for (const mood of ALL_LEIA_MOODS) {
      expect(existsSync(resolve(root, 'portraits/leia', `${mood}.webp`))).toBe(true)
    }
    expect(existsSync(resolve(root, 'cg/leia_captive.webp'))).toBe(true)

    expect(LEIA_PRESET_OUTCOMES.abduct.beats.length).toBeGreaterThanOrEqual(2)
    expect(LEIA_PRESET_OUTCOMES.release.beats.length).toBeGreaterThanOrEqual(2)

    expect(parseLeiaMoodReply('[mood:shy] 「……別靠那麼近。」')).toEqual({
      mood: 'shy',
      text: '「……別靠那麼近。」',
    })
    expect(parseLeiaMoodReply('「哼，手下敗將罷了。」')).toEqual({
      mood: 'angry',
      text: '「哼，手下敗將罷了。」',
    })

    const prompt = buildLeiaDefeatPrompt('無名者', [], '為什麼還死守這扇門？', null, 'zh-Hant')
    expect(prompt.system).toContain('<worldbook>')
    expect(prompt.system).toContain('蕾婭')
    expect(prompt.user).toContain('為什麼還死守這扇門？')

    const fallback = await askLeiaAfterDefeat({
      playerName: '無名者',
      history: [],
      message: '黑龍到底是什麼？',
      decision: null,
      ai: { ready: false, provider: 'openai', config: { apiKey: '', model: '' } },
    })
    expect(fallback.source).toBe('fallback')
    expect(ALL_LEIA_MOODS).toContain(fallback.mood)
    expect(fallback.text.length).toBeGreaterThan(10)

    // 驗證 DC 18 說服難度調整（切中黑龍與榮譽降低 DC、粗暴威脅提高 DC、JSON 解析安全限幅）
    const goodEval = evaluateLeiaPersuasionFallback('黑龍已經毀了灰石堡，霍克隊長也陣亡了，我敬重妳的騎士榮譽，跟我們並肩活下去查明真相！')
    expect(goodEval.baseDc).toBe(18)
    expect(goodEval.dc).toBeLessThan(18)
    const badEval = evaluateLeiaPersuasionFallback('別廢話，乖乖跪下當奴隸，不然我殺了妳！')
    expect(badEval.dc).toBeGreaterThan(18)
    const parsedAi = parseLeiaPersuasionJson('```json\n{"dcDelta": -99, "rationale": "極有說服力", "successMood": "smile", "successReply": "好，我跟你們走。", "failMood": "angry", "failReply": "休想。"}\n```', '說服')
    expect(parsedAi.dcDelta).toBe(-6)
    expect(parsedAi.dc).toBe(12)
    expect(parsedAi.source).toBe('ai')
  })

  it('wires cave optional boss proximity Galgame intro, boss chest class-matched blue weapon drop, and Rune/Boss WebPs', () => {
    const root = resolve(process.cwd(), 'public')
    expect(existsSync(resolve(root, 'portraits/rune/neutral.webp'))).toBe(true)
    expect(existsSync(resolve(root, 'portraits/rune/serious.webp'))).toBe(true)
    expect(existsSync(resolve(root, 'sprites/bosses/cave_bonebreaker_troll/portrait.webp'))).toBe(true)
    expect(builtinMonsterIcon(DEPRIVED_CAVE_BOSS_ID)).toContain('cave_bonebreaker_troll/portrait.webp')

    // 測試多個職業開啟遇難冒險者寶箱都能取得對應職業的藍色（rare）武器與藥水
    const classCases: Array<{ classId: string; expectedWeaponFragment: string }> = [
      { classId: 'fighter', expectedWeaponFragment: '精鋼長劍' },
      { classId: 'wizard', expectedWeaponFragment: '藍晶法杖' },
      { classId: 'ranger', expectedWeaponFragment: '紫杉長弓' },
    ]
    for (const tc of classCases) {
      const state = newGame({ name: '無名者', race: 'human', classId: tc.classId, birthplace: 'dawnlight', origin: 'deprived', seed: 77 })
      enterLocation(state)
      initDeprivedPrologue(state)
      state.pendingCutscene = null
      enterSpecial(state, DEPRIVED_CAVE_MAP_ID)
      const cave = currentArea(state)

      // 1. 中央溪島 (11, 5) 固定站著支線 Boss「晶甲洞窟巨魔・碎骨者」，且重複讀取 currentArea 不會覆寫新物件觸發 Vue 無限重渲染
      const bossCell = cellAt(cave, DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)
      expect(bossCell?.kind).toBe('boss')
      expect(bossCell?.group?.[0]?.[0]).toBe(DEPRIVED_CAVE_BOSS_ID)
      for (let i = 0; i < 5; i++) {
        expect(cellAt(currentArea(state), DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)).toBe(bossCell)
      }

      // 2. 從北岸 (8, 3)（距 Boss 3 格）往東跨一步到 (9, 3)（距 Boss 2 格內）自動觸發遇襲 Galgame 過場
      state.position = { area: cave.key, x: 8, y: 3 }
      move(state, 1, 0)
      expect(state.pendingCutscene).toBe('deprived_cave_boss_intro')

      // 3. 選擇「悄悄躲開」後清掉過場，再往東走到 (10, 3) 不會重複彈出過場也不會誤觸開戰，且 Boss 格引用仍穩定不變
      avoidCaveBoss(state)
      expect(state.pendingCutscene).toBeNull()
      move(state, 1, 0)
      expect(state.pendingCutscene).toBeNull()
      expect(state.combat).toBeUndefined()
      expect(cellAt(currentArea(state), DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)).toBe(bossCell)

      // 4. 透過過場或主動挑戰擊敗 Boss 後，沙盒地圖 (11, 5) 變成「遇難冒險者的寶箱」
      const combat = startCaveBossCombat(state)
      expect(combat.combatants.some((c) => c.defId === DEPRIVED_CAVE_BOSS_ID)).toBe(true)
      for (const c of combat.combatants) if (c.side === 'enemy') c.hp = 0
      combat.status = 'victory'
      const rep = finishCombat(state)
      afterCombat(state, rep)
      expect(state.flags['story:deprived_cave_boss_defeated']).toBe(true)
      const droppedChest = cellAt(cave, DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)
      expect(droppedChest?.kind).toBe('chest')
      expect(droppedChest?.specialLoot).toBe('deprived_cave_boss_chest')
      expect(droppedChest?.done).toBe(false)

      // 5. 靠近並開啟寶箱：拿到該職業專屬藍色精良武器 + 藥水
      state.position = { area: cave.key, x: 10, y: 5 }
      const chestRep = openNearbyChest(state, DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)
      expect(chestRep.outcome.summary).toContain(tc.expectedWeaponFragment)
      const weaponItem = state.inventory.find((i) => i.name.includes(tc.expectedWeaponFragment))
      expect(weaponItem).toBeDefined()
      expect(state.customItems?.[weaponItem!.name]?.gear?.rarity).toBe('rare')
      expect(state.inventory.find((i) => i.name === '治療藥水')?.qty).toBeGreaterThanOrEqual(2)
      expect(state.inventory.find((i) => i.name === '小型治療藥水')?.qty).toBeGreaterThanOrEqual(3)
      expect(state.inventory.find((i) => i.name === '解毒劑')?.qty).toBeGreaterThanOrEqual(1)
      expect(cellAt(cave, DEPRIVED_CAVE_BOSS_POS.x, DEPRIVED_CAVE_BOSS_POS.y)?.done).toBe(true)
    }
  })

  it('序章洞窟被巨魔打倒：在牠附近爬起來，不送回灰石堡；序章結束後照常滅團', () => {
    const state = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed: 314 })
    enterLocation(state)
    initDeprivedPrologue(state)
    state.pendingCutscene = null
    enterSpecial(state, DEPRIVED_CAVE_MAP_ID)
    const cave = currentArea(state)

    // 站在巨魔旁邊倒下
    placeAt(state, cave, DEPRIVED_CAVE_BOSS_POS.x - 1, DEPRIVED_CAVE_BOSS_POS.y)
    for (const m of state.party) m.hp = 0
    afterDefeat(state)

    // 沒有被送出洞窟，而是在巨魔附近（距離 2～3 格）爬起來
    expect(state.position?.area).toBe(cave.key)
    const manhattan = Math.abs(state.position!.x - DEPRIVED_CAVE_BOSS_POS.x) + Math.abs(state.position!.y - DEPRIVED_CAVE_BOSS_POS.y)
    expect(manhattan).toBeGreaterThanOrEqual(2)
    expect(manhattan).toBeLessThanOrEqual(3)
    expect(state.party.every((m) => m.hp > 0)).toBe(true)

    // 序章結束後：同樣情況照規矩走（會被送出這張特殊地圖）
    state.stories![DEPRIVED_PROLOGUE_STORY_ID]!.status = 'completed'
    placeAt(state, cave, DEPRIVED_CAVE_BOSS_POS.x - 1, DEPRIVED_CAVE_BOSS_POS.y)
    afterDefeat(state)
    expect(state.position?.area).not.toBe(cave.key)
  })

  it('balances cave_bonebreaker_troll: solo PC loses, PC+Rune barely wins, PC+Rune+Leia reliably wins', () => {
    function runSim(mode: '1p' | '2p' | '3p', trials = 24): { wins: number; avgRemHpPct: number } {
      let wins = 0
      let remHpSum = 0
      for (let t = 0; t < trials; t++) {
        const state = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed: 1000 + t * 37 })
        enterLocation(state)
        initDeprivedPrologue(state)
        state.pendingCutscene = null
        // 模擬主角在灰石堡拾起守軍長劍並略微升至 Lv.2 的進度
        const pc = state.party[0]!
        pc.gear = {
          ...(pc.gear ?? {}),
          main_hand: { name: '守軍長劍', spec: { base: 'longsword', material: 'iron', rarity: 'common' } },
        }
        syncGear(pc, 'longsword')
        if (t % 2 === 1) {
          pc.level = 2
          pc.maxHp += 6
          pc.hp = pc.maxHp
        }
        if (mode === '2p' || mode === '3p') {
          joinParty(state, npcRecord(state, 'npc_rune')!, 'companion')
        }
        if (mode === '3p') {
          joinParty(state, npcRecord(state, 'npc_leia')!, 'companion')
        }
        enterSpecial(state, DEPRIVED_CAVE_MAP_ID)
        const combat = startCaveBossCombat(state)
        for (const c of combat.combatants) {
          if (c.side === 'party') c.autoAlly = true
        }
        act(state, { type: 'deploy_confirm' })
        if (combat.status === 'victory') {
          wins += 1
          const partyUnits = combat.combatants.filter((c) => c.side === 'party')
          const cur = partyUnits.reduce((s, u) => s + Math.max(0, u.hp), 0)
          const mx = partyUnits.reduce((s, u) => s + u.maxHp, 0)
          remHpSum += mx > 0 ? cur / mx : 0
        }
      }
      return { wins, avgRemHpPct: wins > 0 ? Math.round((remHpSum / wins) * 100) : 0 }
    }

    const r1 = runSim('1p', 24)
    const r2 = runSim('2p', 24)
    const r3 = runSim('3p', 24)
    // 1人必輸 (0/24)、2人勉強能贏 (~50%)、3人（含蕾婭）穩贏 (100%)
    expect(r1.wins).toBe(0)
    expect(r2.wins).toBeGreaterThanOrEqual(8)
    expect(r2.wins).toBeLessThanOrEqual(17)
    expect(r3.wins).toBeGreaterThanOrEqual(22)
  })
})

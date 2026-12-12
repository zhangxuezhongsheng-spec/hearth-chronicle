import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import CombatGrid from '@/components/CombatGrid.vue'
import CombatView from '@/components/CombatView.vue'
import { useGame } from '@/stores/game'
import { dungeonDepth, dungeonFirstLayer, geography } from '@/engine/data'
import { finishCombat } from '@/engine/combat'
import { DEPRIVED_PROLOGUE_STORY_ID, initDeprivedPrologue } from '@/engine/deprivedPrologue'
import { afterCombat, cellAt, currentArea, enterLocation, layerKey } from '@/engine/grid'
import { createNpcGenBatch, generateWorldNpc, nearbyDungeonsFor } from '@/engine/npcGenerator'
import { resolveNpcSchedule } from '@/engine/npcSchedule'
import { areaOf, initializeWorldPopulation, peopleHere, syncWorldNpcMovement } from '@/engine/population'
import { Rng } from '@/engine/rng'
import { advanceTime, newGame } from '@/engine/state'
import { playNode, refreshStoryMarkers } from '@/engine/story'
import { setFlag } from '@/engine/storyFlags'
import type { NpcRecord, TimelineEntry } from '@/engine/types'

vi.mock('@/fx/combatSfx', () => ({
  playCombatSfx: vi.fn(),
  playDiceRoll: vi.fn(),
  playDiceStepLand: vi.fn(),
  playDiceLand: vi.fn(),
  sfxKindForElement: () => 'physical',
}))

let wrapper: VueWrapper | undefined

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function setupDragonSiegeState(seed: number, keepCutscene = false) {
  const state = newGame({ name: `序章測試${seed}`, race: 'human', classId: 'fighter', background: 'deprived', seed })
  initDeprivedPrologue(state)
  // 此輔助函式直接構造黑龍戰前狀態，不重複運行營房教學。
  setFlag(state, 'deprived_tutorial_camp_started')
  setFlag(state, 'deprived_tutorial_dice_done')
  setFlag(state, 'deprived_tutorial_sleep_done')
  refreshStoryMarkers(state)
  const area = currentArea(state)
  state.position = { area: area.key, x: 12, y: 3 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:find_captain`)
  expect(state.pendingCutscene).toBe('deprived_dragon_strike')
  if (!keepCutscene) state.pendingCutscene = null
  state.position = { area: area.key, x: 18, y: 10 }
  playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:grab_weapon`, 0)
  state.position = { area: area.key, x: 12, y: 4 }
  return state
}

describe('序章黑龍戰介面兜底與戰敗後續回歸', () => {
  it('開戰會自動清除殘留的全屏過場動畫，並讓 CombatGrid 在 3D 桌面與 2D 兜底模式都能正常算出棋盤尺寸', async () => {
    const state = setupDragonSiegeState(101, true)
    expect(state.pendingCutscene).toBe('deprived_dragon_strike')

    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:dragon_siege`)
    expect(state.combat).toBeDefined()
    expect(state.pendingCutscene).toBeUndefined()

    const game = useGame()
    game.state = state

    // 1) 2D 兜底模式（WebGL 遺失或未就緒時）：CombatView 必須完整渲染棋盤與操作欄
    wrapper = mount(CombatView, { props: { tabletopSurface: false } })
    await nextTick()
    expect(wrapper.find('.combat-desk').classes()).not.toContain('tabletop-hud')
    expect(wrapper.findComponent(CombatGrid).exists()).toBe(true)
    wrapper.unmount()

    // 2) 3D 桌面投影模式：即使尚未拿到 stageEl 尺寸，CombatGrid 仍用 1600×1000 算出有效 cellPx，絕不出現空白棋盤
    wrapper = mount(CombatGrid, {
      props: {
        combat: state.combat!,
        pending: null,
        targets: [],
        diceCue: null,
        shownHp: (c) => c.hp,
        shownDown: () => false,
        speed: 1,
        fit: true,
        tabletopSurface: true,
      },
    })
    await nextTick()
    const cellPx = (wrapper.vm as unknown as { $: { setupState: { cellPx: number | null } } }).$.setupState.cellPx
    expect(cellPx).not.toBeNull()
    expect(cellPx!).toBeGreaterThanOrEqual(40)
  })

  it('黑龍戰進入戰敗後即使仍在播放最後動畫或特效異常也絕不卡死，且點擊結束戰鬥能推進守望塔逃生後續', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const state = setupDragonSiegeState(102, false)

    playNode(state, `${DEPRIVED_PROLOGUE_STORY_ID}:dragon_siege`)
    const combat = state.combat!
    expect(combat.scriptedDefeat).toBe(true)

    const game = useGame()
    game.state = state
    wrapper = mount(CombatView, { props: { tabletopSurface: false } })
    await nextTick()

    // 透過 game.act（真實響應式路徑）完成戰前部署並推進黑龍觸發劇情必敗
    if (game.state.combat?.phase === 'deploy') game.act({ type: 'deploy_confirm' })
    for (let guard = 0; guard < 24 && game.state.combat?.status === 'ongoing'; guard++) {
      game.act({ type: 'end_turn' })
    }
    expect(game.state.combat?.status).toBe('defeat')

    // 模擬一條額外時間軸正在回放，確認操作區會露出兜底「跳過動畫 / 直接推進後續劇情」按鈕而不是空白卡死
    const extra: TimelineEntry = { seq: 9999, actor: 'pc', action: '龍息掃蕩', result: 'success' }
    game.state.combat!.timeline.push(extra)
    await nextTick()
    expect(wrapper.text()).toContain('跳過動畫')

    // 點擊跳過動畫後立刻進入結果顯示並出現推進後續按鈕
    const skipBtn = wrapper.findAll('button').find((b) => b.text().includes('跳過動畫'))
    expect(skipBtn).toBeDefined()
    await skipBtn!.trigger('click')
    await nextTick()
    expect(wrapper.text()).toContain('結束戰鬥・推進後續劇情')

    // 執行戰後結算（finishCombat + afterCombat），確認 state.combat 被清掉、CombatView 平滑收尾不報錯，且右側東塔門前 (21, 7) 逃往守望塔節點立即亮起
    const report = finishCombat(game.state)
    afterCombat(game.state, report)
    await nextTick()
    expect(game.state.combat).toBeUndefined()
    expect(game.state.flags['story:deprived_dragon_fought']).toBe(true)
    expect(cellAt(currentArea(game.state), 21, 7)?.storyNode).toBe(`${DEPRIVED_PROLOGUE_STORY_ID}:escape_to_tower`)
  })
})

describe('各大城市冒險者前往地下城活動回歸', () => {
  it('日程引擎在外出時段會為各大城市普通冒險者安排 dungeon 外出活動，且不影響吟遊詩人與非冒險者', () => {
    const makeAdv = (i: number): NpcRecord => ({
      id: `adv_dng_${i}`, name: `冒險者${i}`, race: 'human', gender: 'female',
      kind: 'adventurer', class: 'fighter', level: 4, location: 'soriel', haunts: [],
    })
    const makeBard = (i: number): NpcRecord => ({
      id: `bard_dng_${i}`, name: `詩人${i}`, race: 'human', gender: 'female',
      kind: 'adventurer', class: 'bard', level: 3, location: 'soriel', haunts: [],
    })
    let advDungeonCount = 0
    let bardDungeonCount = 0
    for (let i = 0; i < 300; i++) {
      if (resolveNpcSchedule(makeAdv(i), { day: 1, hour: 15, minute: 0 }).venue === 'dungeon') advDungeonCount++
      if (resolveNpcSchedule(makeBard(i), { day: 1, hour: 15, minute: 0 }).venue === 'dungeon') bardDungeonCount++
    }
    expect(advDungeonCount).toBeGreaterThanOrEqual(20)
    expect(bardDungeonCount).toBe(0)
  })

  it('沒有 1 跳直連地下城的大城市（王都索瑞爾、河谷鎮、灰燼港、熔爐城等）冒險者也會獲得鄰近地下城活躍地點', () => {
    const majorCities = ['soriel', 'rivervale', 'ashport', 'moltenhold', 'windspeak']
    const state = newGame({ name: '大城檢查', race: 'human', classId: 'fighter', seed: 77, birthplace: 'soriel' })
    const batch = createNpcGenBatch(state)
    const rng = new Rng(2026)

    for (const cityId of majorCities) {
      expect(nearbyDungeonsFor(cityId).length, `${cityId} should resolve nearby dungeons`).toBeGreaterThan(0)
      const adv = generateWorldNpc(state, rng, { location: cityId, kind: 'adventurer', batch, joinRoster: false })
      expect(
        adv.haunts.some((h) => h.zone === 'dungeon'),
        `${cityId} generated adventurer should have at least one dungeon haunt`,
      ).toBe(true)
    }
  })

  it('全大陸每一座已解鎖的地下城在白天外出時段都會出現來自周邊各大城市的真實冒險者，夜晚則收工離去', () => {
    const state = newGame({ name: '地下城巡檢', race: 'human', classId: 'fighter', seed: 303, birthplace: 'soriel' })
    initializeWorldPopulation(state)
    state.time = { day: 2, hour: 11, minute: 0 }

    const unlockedDungeons = geography.locations.filter((l) => l.type === 'dungeon' && !l.requires && !l.park)
    expect(unlockedDungeons.length).toBeGreaterThan(5)

    for (const dng of unlockedDungeons) {
      const first = dungeonFirstLayer(dng.id)
      const maxCheckLayer = Math.min(first + 3, dungeonDepth(dng.id) - 1)
      let totalAdvInDungeon = 0

      // 檢查白天時段各表層～深層（同時確認進入地下城第一層時 peopleHere 能直接看到冒險者）
      state.location = dng.id
      enterLocation(state)
      const firstLayerPeople = peopleHere(state)
      expect(firstLayerPeople.every((p) => p.kind === 'adventurer' && !p.staff)).toBe(true)

      for (const rec of Object.values(state.npcs ?? {})) {
        if (rec.dead || rec.kind !== 'adventurer') continue
        const a = areaOf(state, rec, state.time.day)
        if (!a || !a.startsWith(`${dng.id}/`)) continue
        for (let layer = first; layer <= maxCheckLayer; layer++) {
          if (a === layerKey(dng.id, layer)) totalAdvInDungeon++
        }
      }
      expect(totalAdvInDungeon, `dungeon ${dng.id} (${dng.name}) should have visiting adventurers during daytime`).toBeGreaterThan(0)
    }

    // 夜晚 23:30：冒險者收工回城歇息，不應滯留地下城
    state.time = { day: 2, hour: 23, minute: 30 }
    const sampleDng = unlockedDungeons[0]!
    state.location = sampleDng.id
    enterLocation(state)
    expect(peopleHere(state).filter((p) => p.kind === 'adventurer')).toHaveLength(0)
  })

  it('城內排班前往地下城的冒險者會真實走到城門離城，隨後在目標地下城現身', () => {
    const state = newGame({ name: '出城進本', race: 'human', classId: 'fighter', seed: 404, birthplace: 'soriel' })
    initializeWorldPopulation(state)
    enterLocation(state)
    state.time = { day: 1, hour: 9, minute: 0 }
    syncWorldNpcMovement(state)

    // 推進時間至中午 12:30，讓排班前往地下城的王都冒險者真實走向城門並離城
    for (let h = 0; h < 3; h++) advanceTime(state, 1)
    advanceTime(state, 0.5)

    const sorielRoster = state.rosters?.soriel?.members ?? []
    const inDungeonNow = sorielRoster
      .map((id) => state.npcs?.[id])
      .filter((rec): rec is NpcRecord => !!rec && rec.kind === 'adventurer' && !rec.dead)
      .filter((rec) => {
        const a = areaOf(state, rec, state.time.day)
        return !!a && geography.locations.some((l) => l.type === 'dungeon' && a.startsWith(`${l.id}/`))
      })

    expect(inDungeonNow.length).toBeGreaterThan(0)
    // 已出城赴地下城的冒險者，不應仍殘留城內 npcMovement 導致原地分身
    for (const rec of inDungeonNow) {
      expect(state.npcMovement?.[rec.id]).toBeUndefined()
    }
  })
})

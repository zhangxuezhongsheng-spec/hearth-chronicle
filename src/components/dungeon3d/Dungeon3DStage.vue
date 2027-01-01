<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useGame } from '@/stores/game'
import { orderPartyForMap, usePartyControl } from '@/stores/partyControl'
import { extractPartyVisualMembers } from '../worldmap/partyCartoonModels'
import { attrOf, mod } from '@/engine/character'
import { attrName, dungeonEncounters, dungeonFirstLayer, enemies, locationById, townQuestTemplates } from '@/engine/data'
import { eligible as storyEligible, chapterName } from '@/engine/dungeonStory'
import {
  formatDungeonHudHeader,
  pendingDungeonModeChoice,
} from '@/engine/dungeonMeta'
import {
  LOCK_METHODS,
  cellAt,
  isRevealed,
  lockPicker,
  openedChestFlag,
  position,
  walkable,
  type Cell,
  type LockMethod,
} from '@/engine/grid'
import { currentLight, inDarkness, isDark, lightSources, lightingRules } from '@/engine/light'
import { checkBonus } from '@/engine/perks'
import { bestTool } from '@/engine/tools'
import { retreatDc } from '@/engine/expedition'
import { formatMoney } from '@/engine/money'
import { isMobile, isTouchDevice } from '../mobile/mobile'
import { pixelMonsterFrameUrl, hasPixelMonsterSprite } from '../ui/monsterSprites'
import { resolveCharSpriteId } from '../ui/charSprites'
import { storyMarks } from '@/engine/story'
import { isHostile } from '@/engine/population'
import {
  mountDungeon3DScene,
  type DungeonFloatingTag,
  type DungeonFrameHudPayload,
  type DungeonNearAction,
  type DungeonNpcSpec,
} from './dungeonScene'

const props = withDefaults(
  defineProps<{
    blocked?: boolean
    mobileMode?: boolean
  }>(),
  {
    blocked: false,
    mobileMode: false,
  },
)

const emit = defineEmits<{
  flat: []
  leave: []
  openInventory: []
  openParty: []
  rest: []
  place: []
  talk: [npcId: string]
}>()

const game = useGame()
const partyControl = usePartyControl()
const stageRoot = ref<HTMLElement>()
const touchUi = computed(() => props.mobileMode || isMobile.value || isTouchDevice.value)

const s = computed(() => game.state!)
const area = computed(() => game.area)
const hudHeader = computed(() => formatDungeonHudHeader(s.value, area.value))
const modeGateOpen = computed(() => pendingDungeonModeChoice(s.value))
const canUseStoryMode = computed(() => storyEligible(s.value.location) && area.value.kind === 'dungeon')
const storyChapterPreview = computed(() => {
  if (s.value.dungeonStory) return `第 ${s.value.dungeonStory.chapter + 1} 章 · ${chapterName(s.value.dungeonStory)}`
  const ch = Math.min(3, s.value.storyClears?.[s.value.location] ?? 0)
  return `第 ${ch + 1} 章`
})

// 光源與探險狀態
const darkArea = computed(() => isDark(s.value, area.value))
const darkPenalty = computed(() => inDarkness(s.value, area.value))
const activeLight = computed(() => currentLight(s.value))
const spareLights = computed(() =>
  lightSources(s.value)
    .filter((x) => !x.permanent)
    .reduce((n, x) => n + x.spare, 0),
)

const expeditionLootCount = computed(() =>
  s.value.expedition?.location === s.value.location
    ? s.value.expedition.loot.reduce((n, l) => n + l.qty, 0)
    : 0,
)
const expeditionMoney = computed(() =>
  s.value.expedition?.location === s.value.location ? s.value.expedition.money_cc : 0,
)

// 最新事件／檢定快報浮條
const latestReport = computed(() => s.value.reports.at(-1))
const latestBanner = ref<{ id: string; summary: string; checkText?: string } | null>(null)
let bannerTimer = 0
watch(
  () => latestReport.value?.report_id,
  (id, prev) => {
    if (!id || id === prev) return
    const rep = latestReport.value
    if (!rep?.outcome?.summary) return
    const chk = rep.check
    const checkText = chk
      ? `${chk.attr ? attrName(chk.attr) : '檢定'} ${chk.total} / DC ${chk.dc}（${chk.degree === 'critical' ? '大成功' : chk.degree === 'success' ? '成功' : '失敗'}）`
      : undefined
    latestBanner.value = { id, summary: rep.outcome.summary, checkText }
    clearTimeout(bannerTimer)
    bannerTimer = window.setTimeout(() => {
      if (latestBanner.value?.id === id) latestBanner.value = null
    }, 6200)
  },
)

const propToast = ref('')
let propToastTimer = 0
function showPropToast(msg: string) {
  propToast.value = msg
  clearTimeout(propToastTimer)
  propToastTimer = window.setTimeout(() => {
    propToast.value = ''
  }, 2400)
}

// ── 角色精靈解析（3D 越肩地牢內始終顯示所有同行存活隊友緊隨身後） ──
const partySprites = computed(() => {
  const ordered = orderPartyForMap(s.value.party, partyControl.leaderId, true)
  const visuals = extractPartyVisualMembers(ordered, {
    leaderId: partyControl.leaderId,
    followEnabled: true,
    outfitContext: { state: s.value, area: area.value, outskirts: true },
  })
  return {
    leader: visuals[0]?.spriteId || 'hero',
    followers: visuals.slice(1, 6).map((m) => m.spriteId),
  }
})

// ── 斥候陷阱感知加值 ──
const scoutTrapBonus = computed(() => {
  const alive = s.value.party.filter((m) => m.hp > 0)
  const scout = [...alive].sort((a, b) => attrOf(b, 'dex') - attrOf(a, 'dex'))[0] ?? s.value.party[0]
  if (!scout) return 0
  const tool = bestTool(s.value, 'trap')
  return mod(attrOf(scout, 'dex')) + checkBonus(scout, { context: 'trap', attr: 'dex' }) + (tool?.bonus ?? 0)
})

const trapBaseDc = computed(() => {
  const layer = area.value.layer ?? 1
  const base = [10, 12, 13, 15, 17][Math.min(4, Math.max(0, layer))] ?? 12
  return base + (darkPenalty.value ? lightingRules.dark.trap_dc : 0)
})

// ── 互動彈窗狀態（戰前戰術面板／開鎖面板／安全房面板／出口面板／小地圖） ──
const minimapOpen = ref(true)
const controlsHintOpen = ref(true)
const hudTags = shallowRef<DungeonFloatingTag[]>([])
const nearAction = shallowRef<DungeonNearAction | null>(null)
const nearActions = shallowRef<DungeonNearAction[]>([])
const selectedActionId = ref<string | null>(null)
const spotPicker = ref<{ actions: DungeonNearAction[]; x: number; y: number } | null>(null)
const playerHeadingYaw = ref(0)
const currentZoom = ref(0.08)

const encounterModal = ref<{
  gx: number
  gy: number
  title: string
  tier: 'monster' | 'elite' | 'boss'
  leadId: string
  level: number
  count: number
} | null>(null)

const lockModal = ref<{
  gx: number
  gy: number
  dc: number
} | null>(null)

const safeModalOpen = ref(false)
const exitModalOpen = ref(false)

const anyModalOpen = computed(
  () =>
    props.blocked
    || modeGateOpen.value
    || !!spotPicker.value
    || !!encounterModal.value
    || !!lockModal.value
    || safeModalOpen.value
    || exitModalOpen.value
    || !!s.value.combat
    || !!s.value.standoff
    || !!s.value.pendingCutscene
    || !!s.value.pendingDefeat
    || !!s.value.dungeonEvent
    || !!s.value.trapLure
    || !!s.value.leadEvent
    || !!s.value.parasiteEvent
    || !!s.value.pregnancyEvent
    || !!s.value.pendingBirth
    || !!s.value.pendingBroodBirth
    || !!s.value.pendingMasterEvent
    || !!s.value.pendingMark
    || (s.value.pendingJoins?.length ?? 0) > 0
    || !!game.dialogueNpcId
    || !!game.activeDebate,
)

// 查詢戰前合流怪物與碾壓資格
const clusterExtras = computed(() => {
  const em = encounterModal.value
  if (!em || em.tier === 'boss') return []
  return game.inspectDungeonCluster(em.gx, em.gy)
})
const crushInfo = computed(() => {
  const em = encounterModal.value
  if (!em) return null
  return game.inspectPreCombatCrush(
    em.gx,
    em.gy,
    clusterExtras.value.map((c) => ({ x: c.x, y: c.y })),
  )
})

// 開鎖三法加值預覽
const lockTool = computed(() => bestTool(s.value, 'lockpick'))
function lockMethodMeta(method: LockMethod) {
  const picker = lockPicker(s.value, method)
  const bonus =
    mod(attrOf(picker, method))
    + (method === 'dex' ? lockTool.value?.bonus ?? 0 : 0)
    + checkBonus(picker, { context: 'lock', attr: method })
  const dc = lockModal.value?.dc ?? 12
  const chance = Math.max(5, Math.min(95, Math.round(((21 - Math.max(2, dc - bonus)) / 20) * 100)))
  return {
    pickerName: picker.name,
    bonus: bonus >= 0 ? `+${bonus}` : String(bonus),
    chance,
    label: LOCK_METHODS[method].name,
  }
}

// ── 3D 場景實例掛載與同步 ──
let sceneCtrl: ReturnType<typeof mountDungeon3DScene> | null = null
let mountedAreaKey = ''

function resolveQuestMonster(gx: number, gy: number, cell: Cell): { group: [string, number][]; title: string } | null {
  void gx
  void gy
  if (!cell.questId) return null
  const q = s.value.quests.find((it) => it.id === cell.questId && it.status === 'accepted')
  if (!q) return null
  if (cell.group?.length) return { group: cell.group, title: q.title }
  const tpl = q.template ? townQuestTemplates[q.template] : undefined
  if (tpl?.encounter?.length) {
    return {
      group: tpl.encounter.map(([id, n]) => [id, n] as [string, number]),
      title: q.title,
    }
  }
  if (q.monster && enemies[q.monster]) {
    return { group: [[q.monster, 1]], title: q.title }
  }
  const enc = dungeonEncounters[area.value.location]?.shallow
  if (enc?.length && q.kind === 'clear_dungeon') {
    return { group: enc[0]!, title: q.title }
  }
  return null
}

function openEncounterCard(gx: number, gy: number) {
  const c = cellAt(area.value, gx, gy)
  if (!c || c.done) return
  const qm = c.kind === 'quest' ? resolveQuestMonster(gx, gy, c) : null
  const grp = qm?.group ?? c.group
  const valid = grp?.filter(([id]) => !!enemies[id])
  if (!valid?.length) return
  const leadId = valid[0]![0]
  const def = enemies[leadId]
  const total = valid.reduce((acc, [, n]) => acc + n, 0)
  const tier: 'monster' | 'elite' | 'boss' =
    c.kind === 'boss' ? 'boss' : c.kind === 'elite' ? 'elite' : 'monster'
  encounterModal.value = {
    gx,
    gy,
    title: qm?.title ?? c.name ?? def?.name ?? '魔物',
    tier,
    leadId,
    level: def?.level ?? 1,
    count: total,
  }
}

function handleNearAction(act: DungeonNearAction) {
  if (anyModalOpen.value) return
  if (act.kind === 'breakable' && act.breakableId) {
    sceneCtrl?.smashBreakable(act.breakableId)
    return
  }
  const c = cellAt(area.value, act.gx, act.gy)
  if (!c) return

  if (act.kind === 'monster' || act.kind === 'elite' || act.kind === 'boss') {
    openEncounterCard(act.gx, act.gy)
    return
  }

  if (act.kind === 'chest') {
    if (c.done || s.value.flags?.[openedChestFlag(area.value.key, act.gx, act.gy)]) return
    if (c.lock) {
      lockModal.value = { gx: act.gx, gy: act.gy, dc: c.lock }
      return
    }
    if (c.mimic) {
      game.syncFreeCell(act.gx, act.gy)
      return
    }
    const p = position(s.value)
    if (Math.max(Math.abs(p.x - act.gx), Math.abs(p.y - act.gy)) > 2) {
      game.syncFreeCell(act.gx, act.gy)
    } else {
      game.openNearbyChest(act.gx, act.gy)
    }
    sceneCtrl?.syncArea(game.area)
    return
  }

  if (act.kind === 'resource') {
    game.syncFreeCell(act.gx, act.gy)
    sceneCtrl?.syncArea(game.area)
    return
  }

  if (act.kind === 'safe') {
    game.syncFreeCell(act.gx, act.gy)
    safeModalOpen.value = true
    return
  }

  if (act.kind === 'stairs_down') {
    const p = position(s.value)
    if (Math.max(Math.abs(p.x - act.gx), Math.abs(p.y - act.gy)) > 1) {
      game.syncFreeCell(act.gx, act.gy)
    }
    game.descend()
    return
  }

  if (act.kind === 'stairs_up') {
    const p = position(s.value)
    if (Math.max(Math.abs(p.x - act.gx), Math.abs(p.y - act.gy)) > 1) {
      game.syncFreeCell(act.gx, act.gy)
    }
    game.ascend()
    return
  }

  if (act.kind === 'exit') {
    game.syncFreeCell(act.gx, act.gy)
    if (area.value.kind === 'side') {
      game.leaveSide()
      return
    }
    if (area.value.kind === 'special') {
      game.leaveSpecial()
      return
    }
    exitModalOpen.value = true
    return
  }

  if (act.kind === 'quest') {
    game.syncFreeCell(act.gx, act.gy)
    if (c.storyNode && !c.done) {
      game.playStoryNode(c.storyNode)
    } else {
      emit('place')
    }
    return
  }

  if (act.kind === 'event') {
    game.syncFreeCell(act.gx, act.gy)
    sceneCtrl?.syncArea(game.area)
    return
  }

  if (act.kind === 'npc' && act.npcId) {
    if (props.mobileMode) emit('talk', act.npcId)
    else game.openNpcDialogue(act.npcId)
    return
  }

  if (act.kind === 'search_prop') {
    const p = position(s.value)
    if (Math.max(Math.abs(p.x - act.gx), Math.abs(p.y - act.gy)) > 2) {
      sceneCtrl?.walkToGrid(act.gx, act.gy, { solidMargin: 1.42 })
      return
    }
    game.searchProp(act.gx, act.gy)
    sceneCtrl?.syncArea(game.area)
    return
  }

  if (act.kind === 'link') {
    game.crossLink({ x: act.gx, y: act.gy })
    return
  }

  if (act.kind === 'story_node') {
    if (walkable(c)) game.syncFreeCell(act.gx, act.gy)
    if (act.storyNode && !c.done) game.playStoryNode(act.storyNode)
    return
  }

  if (act.kind === 'weapon_rack') {
    if (area.value.key === 'sm/sm_deprived_keep' && s.value.flags?.deprived_dragon_arrived && !s.value.flags?.deprived_armed) {
      game.playStoryNode('deprived_prologue:grab_weapon')
    } else {
      emit('place')
    }
  }
}

function pickSpotAction(act: DungeonNearAction) {
  spotPicker.value = null
  const isFoe = act.kind === 'monster' || act.kind === 'elite' || act.kind === 'boss'
  const p = position(s.value)
  if (Math.hypot(p.x - act.gx, p.y - act.gy) <= 1.5) {
    if (isFoe) triggerInstantCombat(act.gx, act.gy)
    else handleNearAction(act)
  } else {
    const needsMargin = act.kind === 'chest' || act.kind === 'npc' || act.kind === 'search_prop'
    sceneCtrl?.walkToGrid(act.gx, act.gy, {
      solidMargin: needsMargin ? 1.42 : 0,
      onArrive: () => (isFoe ? triggerInstantCombat(act.gx, act.gy) : handleNearAction(act)),
    })
  }
}

function tagPeers(tag: DungeonFloatingTag): DungeonFloatingTag[] {
  return hudTags.value.filter((t) => t.gx === tag.gx && t.gy === tag.gy)
}

function openTagSpotPicker(tag: DungeonFloatingTag) {
  const peers = tagPeers(tag)
  if (peers.length < 2) return
  spotPicker.value = {
    x: tag.screenX,
    y: tag.screenY,
    actions: peers.map((t) => ({
      id: t.id, kind: t.kind, title: t.title, hint: t.sub ?? '點擊前往互動', keyLabel: 'E',
      gx: t.gx, gy: t.gy, locked: t.locked, breakableId: t.breakableId, npcId: t.npcId, storyNode: t.storyNode,
    })),
  }
}

function onFloatingTagClick(tag: DungeonFloatingTag) {
  if (anyModalOpen.value) return
  const asAction: DungeonNearAction = {
    id: tag.id,
    kind: tag.kind,
    title: tag.title,
    hint: '',
    keyLabel: 'E',
    gx: tag.gx,
    gy: tag.gy,
    locked: tag.locked,
    breakableId: tag.breakableId,
    npcId: tag.npcId,
    storyNode: tag.storyNode,
  }
  pickSpotAction(asAction)
}

function startCombatChoice(mode: 'ambush' | 'direct') {
  const em = encounterModal.value
  if (!em) return
  const extras = mode === 'direct' ? clusterExtras.value.map((c) => ({ x: c.x, y: c.y })) : undefined
  encounterModal.value = null
  game.engageLiveMonster(em.gx, em.gy, undefined, undefined, { mode, extraCells: extras })
}

function startCrushChoice() {
  const em = encounterModal.value
  if (!em) return
  const extras = clusterExtras.value.map((c) => ({ x: c.x, y: c.y }))
  encounterModal.value = null
  game.crushLiveMonster(em.gx, em.gy, undefined, undefined, { mode: 'direct', extraCells: extras })
  sceneCtrl?.syncArea(game.area)
}

function attemptLockMethod(method: LockMethod) {
  const lm = lockModal.value
  if (!lm) return
  const p = position(s.value)
  if (p.x !== lm.gx || p.y !== lm.gy) {
    game.syncFreeCell(lm.gx, lm.gy)
  }
  game.pickLock(method)
  const afterCell = cellAt(game.area, lm.gx, lm.gy)
  sceneCtrl?.syncArea(game.area)
  if (!afterCell?.lock || afterCell.done) {
    lockModal.value = null
  }
}

function doSafeLongRest() {
  safeModalOpen.value = false
  game.restAtSafeRoom()
  sceneCtrl?.syncArea(game.area)
}

function doSafeShortRest() {
  safeModalOpen.value = false
  emit('rest')
}

function doRetreatPrompt(isSafe = false) {
  safeModalOpen.value = false
  exitModalOpen.value = false
  if (isSafe) {
    game.retreat()
    return
  }
  const dc = retreatDc(s.value, area.value)
  if (confirm(`撤出地下城？隊伍中靈巧最高的人帶路檢定（DC ${dc}），失敗會被魔物追上打一場。`)) {
    game.retreat()
  }
}

function pick3DMode() {
  game.chooseDungeonExploreMode()
}

function pickStoryMode() {
  exitModalOpen.value = false
  game.chooseDungeonStoryMode()
}

const dungeonNpcs = computed<DungeonNpcSpec[]>(() => {
  const marks = game.state ? storyMarks(game.state) : { npcs: new Set<string>() }
  const maxAmbientAdv = (area.value.layer ?? 0) <= 1 ? 1 : 0
  let advCount = 0
  const out: DungeonNpcSpec[] = []
  for (const p of game.hereBase) {
    const hasQuest = marks.npcs.has(p.rec.id)
    const isGenericAdv = p.kind === 'adventurer' && !hasQuest && !p.rec.fixed
    if (isGenericAdv) {
      if (advCount >= maxAmbientAdv) continue
      advCount++
    }
    out.push({
      id: p.rec.id,
      name: p.rec.name,
      spriteId: resolveCharSpriteId({ ...p.rec, role: 'npc', classId: p.rec.character?.class, kind: p.kind, staff: p.staff }),
      gx: Math.round(p.x),
      gy: Math.round(p.y),
      hasQuest,
      hostile: game.state ? isHostile(game.state, p.rec) : false,
      subTitle: p.rec.title || p.rec.occupation,
    })
  }
  return out
})

function triggerInstantCombat(gx: number, gy: number) {
  if (s.value.combat) return
  const c = cellAt(game.area, gx, gy)
  if (!c || c.done) return
  encounterModal.value = null
  const p = position(s.value)
  if (Math.max(Math.abs(p.x - gx), Math.abs(p.y - gy)) > 1 && walkable(c)) {
    game.syncFreeCell(gx, gy, 1)
  }
  const extras = c.kind === 'boss' ? undefined : game.inspectDungeonCluster(gx, gy).map((it) => ({ x: it.x, y: it.y }))
  game.engageLiveMonster(gx, gy, undefined, undefined, { mode: 'direct', extraCells: extras })
  sceneCtrl?.syncArea(game.area)
}

function buildScene() {
  sceneCtrl?.dispose()
  sceneCtrl = null
  if (!stageRoot.value) return
  const pos = position(s.value)
  mountedAreaKey = area.value.key
  sceneCtrl = mountDungeon3DScene({
    container: stageRoot.value,
    area: area.value,
    startGrid: { x: pos.x, y: pos.y },
    leaderSprite: partySprites.value.leader,
    followerSprites: partySprites.value.followers,
    mobileMode: touchUi.value,
    isCellRevealed: (gx, gy) => isRevealed(game.area, gx, gy),
    onTouchMonster: (gx, gy) => triggerInstantCombat(gx, gy),
    getFlags: () => s.value.flags,
    getNpcs: () => dungeonNpcs.value,
    inDarkness: () => darkPenalty.value,
    lightBonus: () => activeLight.value?.bonus ?? 0,
    scoutTrapBonus: () => scoutTrapBonus.value,
    trapBaseDc: () => trapBaseDc.value,
    isPaused: () => anyModalOpen.value,
    getPreferredActionId: () => selectedActionId.value,
    onSpotCandidates(actions, sx, sy) {
      spotPicker.value = { actions, x: sx, y: sy }
    },
    resolveQuestMonster,
    onStepGrid(gx, gy) {
      const target = cellAt(game.area, gx, gy)
      const qm = target?.kind === 'quest' && !target.done ? resolveQuestMonster(gx, gy, target) : null
      if (target && !target.done && (target.kind === 'encounter' || target.kind === 'elite' || target.kind === 'boss' || !!qm)) {
        triggerInstantCombat(gx, gy)
        return true
      }
      const stopped = game.syncFreeCell(gx, gy, 1)
      sceneCtrl?.syncArea(game.area)
      const after = cellAt(game.area, gx, gy)
      if (after?.kind === 'chest' && !after.done && after.lock) {
        lockModal.value = { gx, gy, dc: after.lock }
        return true
      }
      return stopped
    },
    onTriggerAction: handleNearAction,
    onBreakPropFeedback(kind) {
      const label = kind === 'urn' ? '古陶罐碎裂四散！' : kind === 'barrel' ? '橡木桶轟然炸裂！' : '陳舊木箱被擊得粉碎！'
      showPropToast(`💥 ${label}`)
    },
    onHudFrame(payload: DungeonFrameHudPayload) {
      hudTags.value = payload.tags
      nearAction.value = payload.nearAction
      nearActions.value = payload.nearActions
      if (!payload.nearActions.some((a) => a.id === selectedActionId.value)) {
        selectedActionId.value = payload.nearActions[0]?.id ?? null
      }
      playerHeadingYaw.value = payload.yaw
      currentZoom.value = payload.zoom
    },
  })
}

watch(
  () => partySprites.value.followers.join(','),
  () => {
    sceneCtrl?.setFollowers(partySprites.value.followers)
  },
)

watch(
  () => area.value.key,
  (nextKey) => {
    if (nextKey !== mountedAreaKey) {
      encounterModal.value = null
      lockModal.value = null
      safeModalOpen.value = false
      exitModalOpen.value = false
      void nextTick(buildScene)
    }
  },
)

watch(
  () => [
    s.value.position?.x,
    s.value.position?.y,
    game.stepTick,
    dungeonNpcs.value.map((n) => `${n.id}:${n.gx},${n.gy}`).join('|'),
  ] as const,
  () => {
    if (!sceneCtrl || area.value.key !== mountedAreaKey) return
    sceneCtrl.syncArea(area.value)
  },
)

function onStageHotkeys(e: KeyboardEvent) {
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (spotPicker.value) {
    if (e.code === 'Escape') {
      e.preventDefault()
      spotPicker.value = null
      return
    }
    const digit = e.code.startsWith('Digit') ? Number(e.code.slice(5)) - 1 : -1
    if (digit >= 0 && digit < spotPicker.value.actions.length) {
      e.preventDefault()
      pickSpotAction(spotPicker.value.actions[digit]!)
      return
    }
  }
  if (!anyModalOpen.value && nearActions.value.length > 1) {
    if (e.code === 'Tab' || e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      const list = nearActions.value
      const cur = Math.max(0, list.findIndex((a) => a.id === selectedActionId.value))
      const step = e.code === 'ArrowUp' || (e.code === 'Tab' && e.shiftKey) ? -1 : 1
      selectedActionId.value = list[(cur + step + list.length) % list.length]!.id
      return
    }
    const digit = e.code.startsWith('Digit') ? Number(e.code.slice(5)) - 1 : -1
    if (digit >= 0 && digit < nearActions.value.length) {
      e.preventDefault()
      handleNearAction(nearActions.value[digit]!)
      return
    }
  }
  if (e.code === 'KeyM' || e.code === 'Tab') {
    e.preventDefault()
    minimapOpen.value = !minimapOpen.value
  } else if (e.code === 'KeyH') {
    controlsHintOpen.value = !controlsHintOpen.value
  }
}

// ── 手機／觸控虛擬搖桿 ──
const joyActive = ref(false)
const joyKnob = ref({ x: 0, y: 0 })
let joyPointerId: number | null = null
let joyCenter = { x: 0, y: 0 }

function onJoyDown(e: PointerEvent) {
  joyPointerId = e.pointerId
  joyActive.value = true
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  joyCenter = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 }
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  updateJoy(e.clientX, e.clientY)
}
function onJoyMove(e: PointerEvent) {
  if (joyPointerId !== e.pointerId) return
  updateJoy(e.clientX, e.clientY)
}
function onJoyUp(e: PointerEvent) {
  if (joyPointerId !== e.pointerId) return
  joyPointerId = null
  joyActive.value = false
  joyKnob.value = { x: 0, y: 0 }
  sceneCtrl?.setTouchMove(0, 0)
}
function updateJoy(cx: number, cy: number) {
  const maxR = 42
  const dx = cx - joyCenter.x
  const dy = cy - joyCenter.y
  const d = Math.hypot(dx, dy) || 1
  const clamped = Math.min(maxR, d)
  const nx = (dx / d) * (clamped / maxR)
  const ny = (dy / d) * (clamped / maxR)
  joyKnob.value = { x: nx * maxR, y: ny * maxR }
  sceneCtrl?.setTouchMove(nx, -ny)
}

// 小地圖迷霧網格資料與自適應格尺（行動端最大寬度嚴格封頂 <= 128px，48×48 大迷宮亦絕不膨脹擋屏）
const minimapGapPx = computed(() => {
  if (!touchUi.value) return 2
  const span = Math.max(1, area.value.width, area.value.height)
  return span > 28 ? 0 : 1
})
const minimapTilePx = computed(() => {
  const span = Math.max(1, area.value.width, area.value.height)
  if (touchUi.value) {
    const gap = minimapGapPx.value
    const maxGridPx = 112
    const raw = (maxGridPx - (span - 1) * gap) / span
    return Math.max(2, Math.min(5, Math.floor(raw)))
  }
  return Math.max(6, Math.min(10, Math.floor(220 / span)))
})
const minimapCells = computed(() => {
  const a = area.value
  const p = position(s.value)
  const out: { x: number; y: number; cls: string }[] = []
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const c = a.cells[y * a.width + x]
      if (!c || !walkable(c) || !isRevealed(a, x, y)) continue
      let cls = 'tile'
      if (x === p.x && y === p.y) cls += ' hero'
      else if (c.kind === 'boss' && !c.done) cls += ' boss'
      else if ((c.kind === 'encounter' || c.kind === 'elite') && !c.done) cls += ' foe'
      else if (c.kind === 'chest' && !c.done) cls += ' chest'
      else if (c.kind === 'safe') cls += ' safe'
      else if (c.kind === 'stairs_down' || c.kind === 'stairs_up' || c.kind === 'exit') cls += ' stair'
      out.push({ x, y, cls })
    }
  }
  return out
})

onMounted(() => {
  window.addEventListener('keydown', onStageHotkeys)
  buildScene()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onStageHotkeys)
  clearTimeout(bannerTimer)
  clearTimeout(propToastTimer)
  sceneCtrl?.dispose()
  sceneCtrl = null
})
</script>

<template>
  <div class="d3d-root" :class="{ mobile: touchUi }">
    <!-- 底層全屏 Three.js + Rapier3D + HD-2D 越肩地下城渲染畫布 -->
    <div ref="stageRoot" class="d3d-canvas-host" />

    <!-- 3D 空間投影懸浮事件名牌（點擊可自動尋路或直接互動） -->
    <div v-if="!modeGateOpen" class="d3d-world-tags">
      <div
        v-for="tag in hudTags"
        :key="tag.id"
        class="d3d-tag"
        :class="[tag.kind, { close: tag.dist <= 2.15 }]"
        :style="{ left: `${tag.screenX}px`, top: `${tag.screenY}px`, opacity: tag.dist <= 2.15 ? 1 : (tag.opacity ?? 0.52) }"
        @click="onFloatingTagClick(tag)"
      >
        <div class="tag-main-row">
          <span class="tag-title">{{ tag.title }}</span>
          <button
            v-if="tagPeers(tag).length > 1"
            type="button"
            class="tag-peer-btn"
            title="同位置有多個目標，點擊展開選擇框"
            @click.stop="openTagSpotPicker(tag)"
          >
            ⇄{{ tagPeers(tag).length }}
          </button>
        </div>
        <small v-if="tag.sub" class="tag-sub">{{ tag.sub }}</small>
      </div>
    </div>

    <!-- 左上角概念圖同款極簡電影級地牢標題組（晨霧修道院 / I / 失聲迴廊 · 初探） -->
    <header class="d3d-hud-tl">
      <h1 class="d3d-title">{{ hudHeader.title }}</h1>
      <div class="d3d-subtitle">
        <span>{{ hudHeader.roman }} / {{ hudHeader.subTitle }}</span>
        <span class="dot">·</span>
        <span>{{ hudHeader.visitTag }}</span>
      </div>
    </header>

    <!-- 右上角概念圖同款層級進度與輕量化工具條（淺層 01 / 04） -->
    <aside class="d3d-hud-tr">
      <div class="d3d-layer-counter">
        <span class="layer-name">{{ hudHeader.layerLabel }}</span>
        <span class="layer-nums">{{ hudHeader.progressCurrent }} / {{ hudHeader.progressTotal }}</span>
      </div>

      <div v-if="!modeGateOpen" class="d3d-quick-strip">
        <span v-if="darkArea" class="torch-pill" :class="{ warn: darkPenalty }">
          <template v-if="activeLight">
            🔥 {{ activeLight.name }}<template v-if="activeLight.left !== undefined"> · {{ activeLight.left }}</template>
            <small v-if="!activeLight.permanent && spareLights > 0">(+{{ spareLights }})</small>
          </template>
          <template v-else>⚠️ 無光源（命中與察覺降低）</template>
        </span>
        <button type="button" class="pill-btn" title="行囊與戰利品" @click="emit('openInventory')">
          🎒 行囊<small v-if="expeditionLootCount"> +{{ expeditionLootCount }}</small>
        </button>
        <button type="button" class="pill-btn" title="隊伍狀態" @click="emit('openParty')">
          👥 隊伍
        </button>
        <button
          v-if="canUseStoryMode && (area.layer ?? 0) === dungeonFirstLayer(s.location)"
          type="button"
          class="pill-btn gold"
          title="切換至故事模式（地下城紀行書卷）"
          @click="pickStoryMode"
        >
          📖 故事模式
        </button>
        <button type="button" class="pill-btn" :class="{ on: minimapOpen }" title="迷霧雷達小地圖 (M)" @click="minimapOpen = !minimapOpen">
          🧭 雷達
        </button>
        <button type="button" class="pill-btn" title="切換為 2D 戰術平面地圖" @click="emit('flat')">
          🗺️ 2D 平面
        </button>
        <button
          v-if="area.kind === 'dungeon'"
          type="button"
          class="pill-btn danger"
          title="緊急撤回入口"
          @click="doRetreatPrompt(game.cell.kind === 'safe')"
        >
          🚪 撤退
        </button>
      </div>

      <!-- 半透明戰爭迷霧小地圖雷達 -->
      <div v-if="minimapOpen && !modeGateOpen" class="d3d-minimap">
        <div
          class="minimap-grid"
          :style="{
            '--tile-px': `${minimapTilePx}px`,
            gap: `${minimapGapPx}px`,
            gridTemplateColumns: `repeat(${area.width}, ${minimapTilePx}px)`,
            gridTemplateRows: `repeat(${area.height}, ${minimapTilePx}px)`,
          }"
        >
          <span
            v-for="mc in minimapCells"
            :key="`${mc.x},${mc.y}`"
            :class="mc.cls"
            :style="{ gridColumn: mc.x + 1, gridRow: mc.y + 1 }"
          />
        </div>
        <div class="minimap-foot">
          <span v-if="expeditionMoney > 0">💰 {{ formatMoney(expeditionMoney) }}</span>
          <span>視角 {{ currentZoom < 0.35 ? '越肩近景' : '戰術全景' }}</span>
        </div>
      </div>
    </aside>

    <!-- 事件結算／陷阱檢定／拾取快報浮條 -->
    <transition name="d3d-fade">
      <div v-if="latestBanner && !modeGateOpen" class="d3d-report-toast">
        <div v-if="latestBanner.checkText" class="toast-check">{{ latestBanner.checkText }}</div>
        <div class="toast-summary">{{ latestBanner.summary }}</div>
      </div>
    </transition>

    <!-- 物理擊碎反饋短提示 -->
    <transition name="d3d-fade">
      <div v-if="propToast" class="d3d-prop-toast">{{ propToast }}</div>
    </transition>

    <!-- 底部中央身臨其境互動提示與同格多目標選擇框（[E] 確認／點擊直接觸發／Tab 或 ↑↓ 切換／1-6 直選） -->
    <div v-if="nearActions.length > 0 && !anyModalOpen" class="d3d-interact-bar">
      <div v-if="nearActions.length > 1" class="interact-multi-box">
        <div class="multi-head">
          <span>✦ 此處有多個目標</span>
          <small>點擊選擇 · Tab/↑↓ 切換 · E 確認</small>
        </div>
        <button
          v-for="(item, idx) in nearActions"
          :key="item.id"
          type="button"
          class="multi-row"
          :class="{ active: item.id === (selectedActionId ?? nearActions[0]?.id) }"
          @mouseenter="selectedActionId = item.id"
          @click="handleNearAction(item)"
        >
          <kbd class="num-cap">{{ idx + 1 }}</kbd>
          <div class="interact-body">
            <strong>{{ item.title }}</strong>
            <small>{{ item.hint }}</small>
          </div>
          <kbd v-if="item.id === (selectedActionId ?? nearActions[0]?.id)" class="key-cap">{{ item.keyLabel }}</kbd>
        </button>
      </div>
      <button v-else-if="nearAction" type="button" class="interact-card" @click="handleNearAction(nearAction)">
        <kbd class="key-cap">{{ nearAction.keyLabel }}</kbd>
        <div class="interact-body">
          <strong>{{ nearAction.title }}</strong>
          <small>{{ nearAction.hint }}</small>
        </div>
      </button>
    </div>

    <!-- 點擊同格重疊 NPC／篝火／設施時彈出的多目標選擇框 -->
    <div v-if="spotPicker && !modeGateOpen" class="d3d-spot-backdrop" @click.self="spotPicker = null">
      <div class="d3d-spot-picker">
        <div class="multi-head">
          <span>✦ 選擇要互動的目標</span>
          <button type="button" class="spot-close" @click="spotPicker = null">✕</button>
        </div>
        <button
          v-for="(item, idx) in spotPicker.actions"
          :key="item.id"
          type="button"
          class="multi-row"
          @click="pickSpotAction(item)"
        >
          <kbd class="num-cap">{{ idx + 1 }}</kbd>
          <div class="interact-body">
            <strong>{{ item.title }}</strong>
            <small>{{ item.hint }}</small>
          </div>
        </button>
      </div>
    </div>

    <!-- 右下角精簡操控提示（可按 H 收起） -->
    <div v-if="!touchUi && controlsHintOpen && !modeGateOpen" class="d3d-controls-hint">
      <span><kbd>WASD</kbd> 移動</span>
      <span><kbd>Shift</kbd> 衝刺撞碎</span>
      <span><kbd>滑鼠拖拽</kbd> 越肩環視</span>
      <span><kbd>滾輪</kbd> 遠近景</span>
      <span><kbd>E</kbd> 互動 <kbd>F</kbd> 擊碎</span>
      <button type="button" class="hint-hide" title="隱藏提示 (H)" @click="controlsHintOpen = false">✕</button>
    </div>

    <!-- 觸控端虛擬搖桿與快捷互動鈕 -->
    <template v-if="touchUi && !anyModalOpen">
      <div
        class="d3d-joystick"
        @pointerdown="onJoyDown"
        @pointermove="onJoyMove"
        @pointerup="onJoyUp"
        @pointercancel="onJoyUp"
      >
        <div class="joy-ring">
          <div class="joy-knob" :style="{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }" />
        </div>
      </div>
      <div class="d3d-touch-btns">
        <button type="button" class="t-btn" @click="sceneCtrl?.setZoom(currentZoom < 0.4 ? 0.85 : 0.08)">
          🔍
        </button>
        <button type="button" class="t-btn" @click="sceneCtrl?.triggerHop()">⤴️</button>
      </div>
    </template>

    <!-- ══════════════════════════════════════════════════════════════════ -->
    <!-- 1. 首次進入及每次抵達地牢雙模式選擇門扉（不動故事模式，玩家自由二選一） -->
    <!-- ══════════════════════════════════════════════════════════════════ -->
    <div v-if="modeGateOpen" class="d3d-modal-backdrop gate-backdrop">
      <div class="d3d-gate-dialog">
        <div class="gate-eyebrow">✦ 地下城探索方式選擇 · {{ hudHeader.visitTag }} ✦</div>
        <h2 class="gate-title">{{ locationById(s.location).name }}</h2>
        <p class="gate-lead">
          燭火已在石拱長廊深處燃起。請選擇本次踏入這座地下城的遊玩模式：
        </p>

        <div class="gate-cards">
          <button type="button" class="gate-card primary" @click="pick3DMode">
            <span class="card-badge">NEW · HD-2D 越肩沙盒</span>
            <h3>🗡️ 3D 越肩實景探索</h3>
            <p>
              以自機越肩視角深入《八方旅人》風格光影石拱迴廊。自由操控走位、物理擊碎木箱陶罐、察覺壓力板陷阱、撬開上鎖寶箱、於安全房篝火休整，並對巡邏魔物發起背襲先手或正面合流決戰。
            </p>
            <span class="card-cta">踏入 3D 迴廊 ›</span>
          </button>

          <button type="button" class="gate-card folio" @click="pickStoryMode">
            <span class="card-badge">經典書卷跑團 · {{ storyChapterPreview }}</span>
            <h3>📖 故事模式（地下城紀行）</h3>
            <p>
              翻開羊皮紀行古卷，由 AI 主持章節奇遇、自由輸入行動落筆擲骰（1D20），依序推進地下城委託鏈與四大層主史詩決戰。
            </p>
            <span class="card-cta">翻開紀行書卷 ›</span>
          </button>
        </div>

        <div class="gate-foot">
          <button type="button" class="ghost-btn" @click="emit('leave')">暫不進入 · 返回世界地圖</button>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════ -->
    <!-- 2. 戰前 3D 角色扮演遭遇戰術面板（突襲先手 / 正面迎戰 / 等級碾壓）     -->
    <!-- ══════════════════════════════════════════════════════════════════ -->
    <div v-if="encounterModal" class="d3d-modal-backdrop" @click.self="encounterModal = null">
      <div class="d3d-event-card">
        <div class="ev-head">
          <img
            v-if="hasPixelMonsterSprite(encounterModal.leadId)"
            :src="pixelMonsterFrameUrl(encounterModal.leadId, 'idle_down')"
            :alt="encounterModal.title"
            class="ev-sprite"
          />
          <div>
            <span class="ev-tier" :class="encounterModal.tier">
              {{ encounterModal.tier === 'boss' ? '👑 層主聖殿決戰' : encounterModal.tier === 'elite' ? '💀 精英強敵攔路' : '⚔️ 秘境魔物遭遇' }}
            </span>
            <h3>{{ encounterModal.title }} <small>Lv.{{ encounterModal.level }} ×{{ encounterModal.count }}</small></h3>
          </div>
        </div>

        <p v-if="darkPenalty" class="ev-warn">
          🌑 目前身處無光黑暗中，我方戰鬥命中將承受黑暗減值！
        </p>
        <p v-if="clusterExtras.length > 0" class="ev-note">
          ⚠️ 周邊迴廊另有 <b>{{ clusterExtras.length }}</b> 組魔物游弋（{{ clusterExtras.map((c) => `${c.name}×${c.totalCount}`).join('、') }}）。選擇「突襲先手」可單獨切入並奪得奇襲回合；選擇「正面迎戰」將一併拉入合流清場！
        </p>

        <div class="ev-actions">
          <button v-if="encounterModal.tier !== 'boss'" type="button" class="ev-btn primary" @click="startCombatChoice('ambush')">
            <strong>⚡ 突襲先手</strong>
            <small>僅鎖定此組敵軍・我方獲得先手奇襲優勢</small>
          </button>
          <button type="button" class="ev-btn" :class="{ primary: encounterModal.tier === 'boss' }" @click="startCombatChoice('direct')">
            <strong>{{ encounterModal.tier === 'boss' ? '👑 拔刃迎戰層主' : `⚔️ 正面迎戰${clusterExtras.length ? `（合流 ${1 + clusterExtras.length} 組）` : ''}` }}</strong>
            <small>{{ encounterModal.tier === 'boss' ? '擊潰層主以解開通往更深處的封印石階' : '堂堂正正開戰，一次肅清周邊敵群' }}</small>
          </button>
          <button
            v-if="crushInfo?.canCrush"
            type="button"
            class="ev-btn gold"
            @click="startCrushChoice"
          >
            <strong>💥 等級碾壓（高出 {{ crushInfo.diff }} 級）</strong>
            <small>免進戰棋直接清場，全額領取經驗、白鸛幣與掉落戰利品</small>
          </button>
          <button type="button" class="ev-btn ghost" @click="encounterModal = null">
            悄然退開
          </button>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════ -->
    <!-- 3. 上鎖寶箱三法開鎖互動面板（靈巧開鎖 / 力量硬撬 / 智力研究機關）    -->
    <!-- ══════════════════════════════════════════════════════════════════ -->
    <div v-if="lockModal" class="d3d-modal-backdrop" @click.self="lockModal = null">
      <div class="d3d-event-card">
        <div class="ev-head">
          <div class="ev-icon-box">🔒</div>
          <div>
            <span class="ev-tier">秘境機關寶箱 · 開鎖難度 DC {{ lockModal.dc }}</span>
            <h3>沉重的鍛鐵上鎖寶箱</h3>
          </div>
        </div>
        <p class="ev-note">
          每次嘗試耗時 10 分鐘；失敗不會損毀寶箱，可隨時換人或換方式再試：
        </p>
        <div class="ev-actions">
          <button
            v-for="m in (['dex', 'str', 'int'] as LockMethod[])"
            :key="m"
            type="button"
            class="ev-btn"
            :class="{ primary: m === 'dex' }"
            @click="attemptLockMethod(m)"
          >
            <strong>
              {{ m === 'dex' ? '🗝️ 靈巧開鎖' : m === 'str' ? '💪 力量硬撬' : '🔮 研究機關' }}
              （{{ lockMethodMeta(m).pickerName }} {{ lockMethodMeta(m).bonus }}）
            </strong>
            <small>預估成功率 {{ lockMethodMeta(m).chance }}% · 1D20 對抗 DC {{ lockModal.dc }}</small>
          </button>
          <button type="button" class="ev-btn ghost" @click="lockModal = null">暫時不開</button>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════ -->
    <!-- 4. 安全房篝火聖龕休整與無檢定撤離面板                                -->
    <!-- ══════════════════════════════════════════════════════════════════ -->
    <div v-if="safeModalOpen" class="d3d-modal-backdrop" @click.self="safeModalOpen = false">
      <div class="d3d-event-card">
        <div class="ev-head">
          <div class="ev-icon-box">🔥</div>
          <div>
            <span class="ev-tier">庇護結界 · 安全房聖火</span>
            <h3>古老的修道院避風聖龕</h3>
          </div>
        </div>
        <p class="ev-note">
          聖火結界隔絕了迴廊裡的魔物氣息。在此短休不會遭遇偷襲，循原路撤退亦無須進行靈巧檢定。
        </p>
        <div class="ev-actions">
          <button type="button" class="ev-btn primary" @click="doSafeShortRest">
            <strong>🩹 短休與隊伍整備</strong>
            <small>消耗生命骰恢復生命值，絕不會被魔物襲擊</small>
          </button>
          <button
            type="button"
            class="ev-btn gold"
            :disabled="!!game.cell.done"
            @click="doSafeLongRest"
          >
            <strong>⛺ 安全房長休（{{ game.cell.done ? '本間已用過' : '消耗每人 1 份乾糧' }}）</strong>
            <small>睡滿 8 小時，全隊生命值與法術環完全恢復（每間限一次）</small>
          </button>
          <button type="button" class="ev-btn" @click="doRetreatPrompt(true)">
            <strong>🚪 帶著戰利品安全撤回入口</strong>
            <small>免檢定安全撤出本層</small>
          </button>
          <button type="button" class="ev-btn ghost" @click="safeModalOpen = false">繼續探索迴廊</button>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════════════ -->
    <!-- 5. 地下城入口門扉面板（離開回世界地圖 / 隨時切換故事模式）            -->
    <!-- ══════════════════════════════════════════════════════════════════ -->
    <div v-if="exitModalOpen" class="d3d-modal-backdrop" @click.self="exitModalOpen = false">
      <div class="d3d-event-card">
        <div class="ev-head">
          <div class="ev-icon-box">🚪</div>
          <div>
            <span class="ev-tier">天光門扉 · 地下城入口</span>
            <h3>{{ locationById(s.location).name }}入口</h3>
          </div>
        </div>
        <div class="ev-actions">
          <button type="button" class="ev-btn primary" @click="exitModalOpen = false; emit('leave')">
            <strong>🗺️ 離開地下城 · 開啟世界地圖</strong>
            <small>結算並帶走本趟探索獲得的全部戰利品</small>
          </button>
          <button v-if="canUseStoryMode" type="button" class="ev-btn gold" @click="pickStoryMode">
            <strong>📖 切換至故事模式（地下城紀行）</strong>
            <small>改以 AI 書卷跑團模式體驗 {{ storyChapterPreview }}</small>
          </button>
          <button type="button" class="ev-btn ghost" @click="exitModalOpen = false">留在迴廊繼續探索</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.d3d-root {
  position: fixed;
  inset: 0;
  z-index: 18;
  overflow: hidden;
  background: #0b0f17;
  color: #f3ece0;
  user-select: none;
  font-family: 'Noto Serif TC', 'Noto Serif SC', 'LXGW WenKai TC', serif;
}

.d3d-canvas-host {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.d3d-canvas-host :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
  image-rendering: pixelated;
}

/* 左上角：1:1 還原概念圖無底框極簡高雅排版 */
.d3d-hud-tl {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 26px);
  left: calc(env(safe-area-inset-left, 0px) + 36px);
  z-index: 5;
  pointer-events: none;
  text-shadow: 0 2px 12px rgba(0, 0, 0, 0.92), 0 1px 3px rgba(0, 0, 0, 0.95);
}

.d3d-title {
  margin: 0;
  font-size: 32px;
  font-weight: 500;
  letter-spacing: 0.06em;
  color: #f7f4ee;
  line-height: 1.2;
}

.d3d-subtitle {
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 16px;
  letter-spacing: 0.08em;
  color: rgba(236, 231, 221, 0.88);
}

.d3d-subtitle .dot {
  opacity: 0.65;
}

/* 右上角：淺層 01 / 04 + 半透明懸浮快捷條 */
.d3d-hud-tr {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 28px);
  right: calc(env(safe-area-inset-right, 0px) + 36px);
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 12px;
}

.d3d-layer-counter {
  display: flex;
  align-items: baseline;
  gap: 18px;
  font-size: 20px;
  letter-spacing: 0.08em;
  color: #f5f2eb;
  text-shadow: 0 2px 12px rgba(0, 0, 0, 0.92), 0 1px 3px rgba(0, 0, 0, 0.95);
  pointer-events: none;
}

.d3d-layer-counter .layer-nums {
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

.d3d-quick-strip {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  opacity: 0.82;
  transition: opacity 0.2s ease;
}

.d3d-quick-strip:hover {
  opacity: 1;
}

.torch-pill,
.pill-btn {
  background: rgba(14, 19, 29, 0.88);
  border: 1px solid rgba(217, 174, 84, 0.28);
  color: #efe5d4;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.torch-pill.warn {
  border-color: rgba(255, 96, 96, 0.68);
  color: #ffb4b4;
}

.pill-btn {
  cursor: pointer;
  transition: transform 0.14s ease, border-color 0.14s ease, background 0.14s ease;
}

.pill-btn:hover,
.pill-btn.on {
  background: rgba(34, 43, 62, 0.88);
  border-color: rgba(235, 191, 102, 0.72);
  transform: translateY(-1px);
}

.pill-btn.gold {
  border-color: rgba(242, 194, 97, 0.66);
  color: #ffe29e;
}

.pill-btn.danger:hover {
  border-color: rgba(240, 105, 95, 0.78);
  color: #ffc2bc;
}

/* 迷霧小地圖雷達 */
.d3d-minimap {
  background: rgba(11, 15, 24, 0.9);
  border: 1px solid rgba(212, 168, 79, 0.3);
  border-radius: 10px;
  padding: 10px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
}

.minimap-grid {
  display: grid;
  gap: 2px;
}

.minimap-grid .tile {
  width: var(--tile-px, 10px);
  height: var(--tile-px, 10px);
  border-radius: 2px;
  background: rgba(128, 144, 172, 0.36);
}

.minimap-grid .tile.hero {
  background: #5ef2d6;
  box-shadow: 0 0 8px #5ef2d6;
}

.minimap-grid .tile.boss {
  background: #ffbe3d;
  box-shadow: 0 0 7px #ff9e3d;
}

.minimap-grid .tile.foe {
  background: #ef5b5b;
}

.minimap-grid .tile.chest {
  background: #f5cd61;
}

.minimap-grid .tile.safe {
  background: #6ee787;
}

.minimap-grid .tile.stair {
  background: #89c4ff;
}

.minimap-foot {
  margin-top: 7px;
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
  color: rgba(226, 218, 204, 0.72);
}

/* 3D 世界空間懸浮名牌 */
.d3d-world-tags {
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
}

.d3d-tag {
  position: absolute;
  transform: translate(-50%, -100%) scale(0.92);
  pointer-events: auto;
  cursor: pointer;
  background: rgba(11, 15, 24, 0.82);
  border: 1px solid rgba(190, 178, 156, 0.28);
  border-radius: 8px;
  padding: 3px 9px;
  color: rgba(232, 224, 210, 0.86);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  transition: transform 0.16s ease, border-color 0.16s ease, background 0.16s ease, box-shadow 0.16s ease, color 0.16s ease;
  white-space: nowrap;
}

.d3d-tag:hover,
.d3d-tag.close {
  background: rgba(20, 26, 40, 0.94);
  border-color: rgba(255, 214, 122, 0.96);
  color: #fff8eb;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.65), 0 0 14px rgba(255, 196, 86, 0.36);
  transform: translate(-50%, -108%) scale(1.06);
}

.d3d-tag.boss.close {
  border-color: rgba(255, 190, 68, 0.98);
  background: rgba(46, 22, 16, 0.95);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.72), 0 0 18px rgba(255, 160, 48, 0.45);
}

.d3d-tag.elite.close {
  border-color: rgba(250, 102, 115, 0.95);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.68), 0 0 15px rgba(242, 92, 105, 0.38);
}

.d3d-tag.safe.close {
  border-color: rgba(118, 242, 170, 0.92);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.65), 0 0 14px rgba(115, 235, 165, 0.35);
}

.tag-title {
  font-size: 12px;
  font-weight: 600;
}

.d3d-tag.close .tag-title {
  font-size: 13px;
}

.tag-sub {
  font-size: 10px;
  color: rgba(245, 212, 138, 0.78);
}

.d3d-tag.close .tag-sub {
  color: #ffe094;
}

/* 底部互動提示卡 */
.d3d-interact-bar {
  position: absolute;
  left: 50%;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 30px);
  transform: translateX(-50%);
  z-index: 7;
}

.interact-card {
  display: flex;
  align-items: center;
  gap: 12px;
  background: linear-gradient(180deg, rgba(24, 30, 44, 0.9), rgba(13, 17, 26, 0.94));
  border: 1px solid rgba(232, 184, 92, 0.72);
  border-radius: 12px;
  padding: 10px 18px;
  color: #f8f0e2;
  cursor: pointer;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.68), 0 0 18px rgba(255, 168, 68, 0.18);
}

.key-cap {
  display: inline-grid;
  place-items: center;
  min-width: 30px;
  height: 30px;
  padding: 0 6px;
  border-radius: 7px;
  background: rgba(232, 184, 92, 0.22);
  border: 1px solid rgba(245, 204, 120, 0.8);
  color: #ffe39f;
  font-weight: 700;
  font-size: 14px;
}

.interact-body {
  display: flex;
  flex-direction: column;
  text-align: left;
}

.interact-body strong {
  font-size: 14.5px;
}

.interact-body small {
  font-size: 11.5px;
  color: rgba(235, 224, 205, 0.76);
}

.tag-main-row { display: flex; align-items: center; gap: 5px; }
.tag-peer-btn {
  background: rgba(232, 184, 92, 0.25); border: 1px solid rgba(245, 204, 120, 0.75);
  color: #ffe39f; border-radius: 5px; padding: 0 5px; font-size: 10.5px; cursor: pointer;
}
.tag-peer-btn:hover { background: rgba(232, 184, 92, 0.48); color: #fff; }
.interact-multi-box, .d3d-spot-picker {
  display: flex; flex-direction: column; gap: 5px; min-width: 280px; max-width: min(410px, 90vw);
  background: linear-gradient(180deg, rgba(20, 26, 40, 0.96), rgba(11, 15, 24, 0.98));
  border: 1px solid rgba(232, 184, 92, 0.78); border-radius: 13px; padding: 9px 11px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.75), 0 0 20px rgba(255, 168, 68, 0.22);
}
.multi-head {
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  padding: 2px 4px 5px; border-bottom: 1px solid rgba(232, 184, 92, 0.22);
  font-size: 12px; color: #ffd984; font-weight: 600;
}
.multi-head small { font-weight: 400; font-size: 11px; color: rgba(235, 224, 205, 0.72); }
.multi-row {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 10px;
  background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(215, 185, 128, 0.18);
  border-radius: 9px; color: #f5ecdc; cursor: pointer; transition: all 0.14s ease;
}
.multi-row .interact-body { flex: 1; }
.multi-row:hover, .multi-row.active {
  background: rgba(232, 184, 92, 0.18); border-color: rgba(248, 206, 118, 0.9);
  box-shadow: 0 0 12px rgba(255, 190, 76, 0.22);
}
.num-cap {
  display: inline-grid; place-items: center; min-width: 22px; height: 22px; border-radius: 6px;
  background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(235, 210, 155, 0.45);
  color: #ffe39f; font-size: 12px; font-weight: 700;
}
.d3d-spot-backdrop {
  position: absolute; inset: 0; z-index: 12; display: grid; place-items: center;
  background: rgba(5, 8, 14, 0.38);
}
.spot-close {
  background: transparent; border: none; color: rgba(240, 228, 206, 0.8); cursor: pointer; font-size: 14px;
}

/* 事件快報與擊碎提示 */
.d3d-report-toast {
  position: absolute;
  top: 96px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 8;
  max-width: min(560px, 88vw);
  background: rgba(15, 20, 31, 0.94);
  border: 1px solid rgba(226, 179, 89, 0.58);
  border-radius: 12px;
  padding: 10px 18px;
  text-align: center;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.6);
  pointer-events: none;
}

.toast-check {
  font-size: 12px;
  color: #ffd47e;
  margin-bottom: 3px;
  font-weight: 600;
}

.toast-summary {
  font-size: 13.5px;
  line-height: 1.5;
}

.d3d-prop-toast {
  position: absolute;
  bottom: 98px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 8;
  background: rgba(26, 19, 15, 0.85);
  border: 1px solid rgba(255, 168, 76, 0.55);
  color: #ffdca8;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 13px;
  pointer-events: none;
}

.d3d-controls-hint {
  position: absolute;
  right: 24px;
  bottom: 18px;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 10px;
  background: rgba(10, 14, 22, 0.66);
  border: 1px solid rgba(255, 255, 255, 0.12);
  padding: 5px 11px;
  border-radius: 8px;
  font-size: 11.5px;
  color: rgba(232, 226, 215, 0.78);
}

.d3d-controls-hint kbd {
  background: rgba(255, 255, 255, 0.12);
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 11px;
  color: #ffe2a4;
}

.hint-hide {
  background: transparent;
  border: 0;
  color: rgba(232, 226, 215, 0.6);
  cursor: pointer;
  padding: 0 2px;
}

/* 雙模式門扉與角色扮演事件彈窗 */
.d3d-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 20;
  background: rgba(7, 10, 16, 0.74);
  display: grid;
  place-items: center;
  padding: 20px;
}

.gate-backdrop {
  background: radial-gradient(circle at 50% 45%, rgba(14, 20, 32, 0.42), rgba(6, 9, 15, 0.82));
}

.d3d-gate-dialog {
  width: min(820px, 95vw);
  background: linear-gradient(180deg, rgba(22, 28, 42, 0.94), rgba(13, 17, 26, 0.97));
  border: 1px solid rgba(222, 176, 88, 0.58);
  border-radius: 18px;
  padding: 28px 32px 24px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.78);
  text-align: center;
}

.gate-eyebrow {
  font-size: 12.5px;
  letter-spacing: 0.18em;
  color: #eab964;
}

.gate-title {
  margin: 8px 0 6px;
  font-size: 30px;
  font-weight: 600;
  color: #fbf5ea;
}

.gate-lead {
  margin: 0 auto 22px;
  max-width: 540px;
  font-size: 14px;
  color: rgba(232, 223, 208, 0.82);
}

.gate-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  text-align: left;
}

.gate-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 20px;
  border-radius: 14px;
  background: rgba(25, 33, 49, 0.82);
  border: 1px solid rgba(170, 186, 214, 0.26);
  color: #f4ecdf;
  cursor: pointer;
  transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.gate-card.primary {
  background: linear-gradient(155deg, rgba(44, 32, 28, 0.9), rgba(22, 29, 44, 0.92));
  border-color: rgba(238, 184, 88, 0.68);
}

.gate-card:hover {
  transform: translateY(-3px);
  border-color: #ffd37a;
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.52);
}

.card-badge {
  align-self: flex-start;
  font-size: 11px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(235, 184, 90, 0.18);
  color: #ffd98e;
  letter-spacing: 0.05em;
}

.gate-card h3 {
  margin: 0;
  font-size: 20px;
  color: #fff7e8;
}

.gate-card p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.62;
  color: rgba(232, 224, 210, 0.84);
  flex: 1;
}

.card-cta {
  font-size: 13.5px;
  font-weight: 600;
  color: #ffd275;
}

.gate-foot {
  margin-top: 18px;
}

.ghost-btn {
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: rgba(235, 226, 212, 0.8);
  padding: 7px 18px;
  border-radius: 999px;
  cursor: pointer;
  font-size: 13px;
}

.ghost-btn:hover {
  border-color: rgba(255, 255, 255, 0.48);
  color: #fff;
}

/* 通用 3D 事件互動卡 */
.d3d-event-card {
  width: min(490px, 94vw);
  background: linear-gradient(180deg, rgba(23, 29, 43, 0.96), rgba(13, 17, 26, 0.98));
  border: 1px solid rgba(224, 178, 92, 0.62);
  border-radius: 16px;
  padding: 22px 24px;
  box-shadow: 0 22px 56px rgba(0, 0, 0, 0.78);
}

.ev-head {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 12px;
}

.ev-sprite {
  width: 68px;
  height: 68px;
  object-fit: contain;
  image-rendering: pixelated;
  background: rgba(0, 0, 0, 0.32);
  border-radius: 10px;
  border: 1px solid rgba(255, 206, 118, 0.32);
}

.ev-icon-box {
  width: 54px;
  height: 54px;
  display: grid;
  place-items: center;
  font-size: 26px;
  background: rgba(235, 184, 90, 0.14);
  border: 1px solid rgba(235, 184, 90, 0.4);
  border-radius: 12px;
}

.ev-tier {
  font-size: 12px;
  letter-spacing: 0.08em;
  color: #f0c26b;
}

.ev-tier.boss {
  color: #ffb84d;
}

.ev-tier.elite {
  color: #ff7b89;
}

.ev-head h3 {
  margin: 3px 0 0;
  font-size: 20px;
  color: #fff6e6;
}

.ev-head h3 small {
  font-size: 13.5px;
  color: rgba(236, 224, 202, 0.75);
  font-weight: 400;
}

.ev-warn {
  margin: 8px 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(145, 38, 38, 0.32);
  border: 1px solid rgba(242, 98, 98, 0.45);
  font-size: 12.5px;
  color: #ffc5c5;
}

.ev-note {
  margin: 8px 0 14px;
  font-size: 13px;
  line-height: 1.58;
  color: rgba(232, 223, 208, 0.84);
}

.ev-actions {
  display: grid;
  gap: 9px;
}

.ev-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 11px 15px;
  border-radius: 10px;
  background: rgba(31, 40, 58, 0.84);
  border: 1px solid rgba(182, 198, 226, 0.25);
  color: #f5ede0;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.ev-btn:hover:not(:disabled) {
  border-color: #ffd175;
  background: rgba(44, 56, 80, 0.92);
}

.ev-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.ev-btn.primary {
  background: linear-gradient(135deg, rgba(84, 48, 32, 0.88), rgba(38, 45, 66, 0.92));
  border-color: rgba(238, 184, 88, 0.72);
}

.ev-btn.gold {
  border-color: rgba(94, 242, 214, 0.62);
}

.ev-btn.ghost {
  align-items: center;
  background: transparent;
  border-color: rgba(255, 255, 255, 0.16);
  color: rgba(232, 224, 210, 0.75);
}

.ev-btn strong {
  font-size: 14.5px;
}

.ev-btn small {
  font-size: 11.5px;
  color: rgba(226, 215, 196, 0.74);
}

/* 觸控虛擬搖桿 */
.d3d-joystick {
  position: absolute;
  left: calc(env(safe-area-inset-left, 0px) + 24px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 28px);
  width: 116px;
  height: 116px;
  z-index: 9;
  touch-action: none;
}

.joy-ring {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: rgba(14, 20, 30, 0.46);
  border: 1.5px solid rgba(235, 190, 102, 0.42);
  display: grid;
  place-items: center;
}

.joy-knob {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #ffe09c, #b57e32);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.6);
}

.d3d-touch-btns {
  position: absolute;
  right: calc(env(safe-area-inset-right, 0px) + 22px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 36px);
  z-index: 9;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.t-btn {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  background: rgba(16, 22, 34, 0.78);
  border: 1px solid rgba(235, 190, 102, 0.55);
  color: #fff;
  font-size: 18px;
}

.d3d-fade-enter-active,
.d3d-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.d3d-fade-enter-from,
.d3d-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}

/* 行動端與平板（覆蓋 MOBILE_MEDIA_QUERY <= 768px 及橫屏觸控裝置）統一自適應佈局 */
.d3d-root.mobile .d3d-hud-tl {
  top: calc(env(safe-area-inset-top, 0px) + 10px);
  left: calc(env(safe-area-inset-left, 0px) + 12px);
  max-width: calc(100vw - 140px);
}
.d3d-root.mobile .d3d-title {
  font-size: 20px;
  line-height: 1.15;
}
.d3d-root.mobile .d3d-subtitle {
  margin-top: 3px;
  font-size: 11.5px;
  gap: 6px;
}
.d3d-root.mobile .d3d-hud-tr {
  top: calc(env(safe-area-inset-top, 0px) + 10px);
  right: calc(env(safe-area-inset-right, 0px) + 10px);
  max-width: calc(100vw - 20px);
  gap: 6px;
}
.d3d-root.mobile .d3d-quick-strip {
  gap: 4px;
}
.d3d-root.mobile .pill-btn,
.d3d-root.mobile .torch-pill {
  padding: 4px 8px;
  font-size: 11px;
}
.d3d-root.mobile .d3d-minimap {
  padding: 6px;
  border-radius: 8px;
  max-width: 128px;
  overflow: hidden;
  box-sizing: border-box;
}
.d3d-root.mobile .minimap-grid .tile {
  border-radius: 1px;
}
.d3d-root.mobile .minimap-foot {
  margin-top: 4px;
  gap: 4px;
  font-size: 9.5px;
  white-space: nowrap;
}
.d3d-root.mobile .d3d-layer-counter {
  font-size: 14px;
  gap: 8px;
}
.d3d-root.mobile .gate-cards {
  grid-template-columns: 1fr;
}
.d3d-root.mobile .d3d-gate-dialog {
  padding: 20px 18px;
}

/* 窄屏手機（375x667 / 390x844）：快捷功能條錯開至左上標題下方，徹底杜絕頂部碰撞重疊 */
@media (max-width: 560px) {
  .d3d-root.mobile .d3d-hud-tl {
    max-width: calc(100vw - 118px);
  }
  .d3d-root.mobile .d3d-hud-tr {
    gap: 8px;
  }
  .d3d-root.mobile .d3d-quick-strip {
    margin-top: 22px;
    max-width: calc(100vw - 20px);
  }
}

@media (max-width: 768px) {
  .gate-cards {
    grid-template-columns: 1fr;
  }
  .d3d-gate-dialog {
    padding: 20px 18px;
  }
}
</style>

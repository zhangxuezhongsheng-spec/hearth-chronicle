<script setup lang="ts">
import { isMobile } from './mobile/mobile'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'

const props = defineProps<{
  /** 手機端於地圖工具列（暫停／全景概覽同排）顯示「世界地圖」按鈕 */
  showWorldMapBtn?: boolean
}>()
const emit = defineEmits<{
  openWorldMap: []
}>()
import { cellAt, CELL_ICON, cellName, effectiveKind, findAdjacentTriggerCell, isRevealed, linkAreaShortName, linkEntryBlock, linkTargetName, position, questRunnableHere, SEARCHABLE_PROPS, sight, walkable, type Cell, type NearbyDungeonEncounter, type PreCombatCrushInfo } from '@/engine/grid'
import { questPortalCoordsInArea } from '@/engine/buildingLocator'
import AppDialog from './AppDialog.vue'
import { isCampAreaKey } from '@/engine/campMaps'
import { deprivedAssemblyGuide } from '@/engine/deprivedPrologue'
import { npcRecord } from '@/engine/npcs'
import { forCostumeShops, isCustomShopId, itemDef, landmarkDef, locationById, townQuestTemplates } from '@/engine/data'
import { questSpot } from '@/engine/town'
import { objectivePointer } from '@/engine/objectivePointer'
import { cropStatus } from '@/engine/garden'
import { storedItems, storedMoney } from '@/engine/storage'
import { agingStatus } from '@/engine/aging'
import { formatMoney } from '@/engine/money'
import { homeById, ownHomeOfArea } from '@/engine/homes'
import { furnitureFootprint, furnitureVisualScale, resolveFurnitureAnchor } from '@/engine/furnitureFootprint'
import { isHostile, skirmishHoursLeft, TALK_RANGE, type PresentNpc } from '@/engine/population'
import { commissionBadgeForNpc, type CommissionBadge } from '@/engine/commissions'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { usePartyControl } from '@/stores/partyControl'
import { extractPartyVisualMembers } from './worldmap/partyCartoonModels'
import {
  LOCAL_FOLLOWER_SPACING,
  MAX_LOCAL_FOLLOWERS,
  dirFromDelta,
  recordLeaderTrail,
  sampleTrailAtDistance,
  seedFollowerTrail,
  type PartyTrailSample,
} from './partyFollowTrain'
import { currentLight, isDark } from '@/engine/light'
import { resolveAtmosphere } from '@/engine/atmosphere'
import MapWeatherOverlay from './fx/MapWeatherOverlay.vue'
import { sceneSpots } from '@/engine/landmarks'
import { activeNodes, storyMarks } from '@/engine/story'
import { openEvents } from '@/components/events/eventQueue'
import { freshKeys, stateKey } from '@/fx/seen'
import GameIcon from './ui/GameIcon.vue'
import {
  hasPixelMonsterSprite,
  pixelMonsterMapUrl,
  preloadPixelMonsterSprites,
} from './ui/monsterSprites'
import {
  furnitureAllowedDirs,
  furnitureDirLabel,
  furnitureSpriteUrl,
  isFlatFurniture,
  nextFurnitureAllowedDir,
} from './ui/furnitureSprites'
import { homeTileUrl } from './ui/homeTileSprites'
import { indoorTileUrl, resolveIndoorPropSprite } from './ui/interiorTheme'
import type { IconName } from './ui/iconPaths'
import { CELL_GAME_ICON } from './ui/cellIcons'
import { buildingTileUrl, tileUrl, type TileKind, type TileTheme } from './ui/tiles'
import {
  DAWNLIGHT_BUILDING_SPRITES,
  DAWNLIGHT_LARGE_PROP_SPECS,
  dawnlightPropSpriteUrl,
  dawnlightSpriteDoorAnchor,
} from './ui/dawnlightBuildingSprites'
import {
  isRivervaleOutdoorArea,
  RIVERVALE_BUILDING_SPRITES,
  RIVERVALE_LARGE_PROP_SPECS,
  rivervalePropSpriteUrl,
  rivervaleSpriteDoorAnchor,
  rivervaleTerrainTileUrl,
} from './ui/rivervaleBuildingSprites'
import {
  isSorielOutdoorArea,
  SORIEL_BUILDING_SPRITES,
  SORIEL_LARGE_PROP_SPECS,
  sorielPropSpriteUrl,
  sorielSpriteDoorAnchor,
  sorielTerrainTileUrl,
} from './ui/sorielBuildingSprites'
import {
  isSilvermoonOutdoorArea,
  SILVERMOON_BUILDING_SPRITES,
  SILVERMOON_LARGE_PROP_SPECS,
  silvermoonPropSpriteUrl,
  silvermoonSpriteDoorAnchor,
  silvermoonTerrainTileUrl,
} from './ui/silvermoonBuildingSprites'
import {
  isAlbenaOutdoorArea,
  ALBENA_BUILDING_SPRITES,
  ALBENA_LARGE_PROP_SPECS,
  albenaPropSpriteUrl,
  albenaSpriteDoorAnchor,
  albenaTerrainTileUrl,
} from './ui/albenaBuildingSprites'
import {
  isTidehavenOutdoorArea,
  TIDEHAVEN_BUILDING_SPRITES,
  TIDEHAVEN_LARGE_PROP_SPECS,
  tidehavenPropSpriteUrl,
  tidehavenSpriteDoorAnchor,
  tidehavenTerrainTileUrl,
} from './ui/tidehavenBuildingSprites'
import {
  isCoastFerryOutdoorArea,
  COAST_FERRY_BUILDING_SPRITES,
  COAST_FERRY_LARGE_PROP_SPECS,
  coastFerryPropSpriteUrl,
  coastFerrySpriteDoorAnchor,
  coastFerryTerrainTileUrl,
} from './ui/coastFerryBuildingSprites'
import {
  isCoralBayOutdoorArea,
  CORAL_BAY_BUILDING_SPRITES,
  CORAL_BAY_LARGE_PROP_SPECS,
  coralBayPropSpriteUrl,
  coralBaySpriteDoorAnchor,
  coralBayTerrainTileUrl,
} from './ui/coralBayBuildingSprites'
import {
  isRhineburgOutdoorArea,
  RHINEBURG_BUILDING_SPRITES,
  RHINEBURG_LARGE_PROP_SPECS,
  rhineburgCustomMilitaryProps,
  rhineburgPropSpriteUrl,
  rhineburgSpriteDoorAnchor,
  rhineburgTerrainTileUrl,
} from './ui/rhineburgBuildingSprites'
import { alignSpriteToDoor } from './ui/dawnlightDoorAlignment'
import { classifyNpcSprite, npcCharSpriteUrl, npcSpriteUrl, SPRITE_LEGEND, type NpcSpriteInfo } from './ui/npcSprites'
import { heroMapPose, preloadHeroSprites, type HeroDirection } from './ui/heroSprites'
import { charSpriteUrl, hasCharExtraPose, preloadCharSpriteSet, resolveCharSpriteId } from './ui/charSprites'
import {
  dirFromVector,
  findSmoothPath,
  clearLiveNpcPurposes,
  evaluateSimFightAssist,
  hasClearLine,
  isPointWalkable,
  slideMove,
  syncMonsterAgents,
  syncNpcAgents,
  tickWorldEcosystem,
  type MonsterSimAgent,
  type MonsterTier,
  type NpcSimAgent,
  type NpcSimRole,
  type NpcSimSeed,
  type Vec2,
} from '@/engine/freeMove'
import type { NpcBubbleRole } from '@/engine/npcBubbles'
import { monsterDraw } from './icons/monsterArt'
import { builtinMonsterIcon } from '@/engine/builtinIcons'
import { dragonFrameUrl } from './ui/dragonSprites'
import { worldBossAt, worldBossById } from '@/engine/worldBoss'
import { enemies, outskirtsDef, specialMapOfKey } from '@/engine/data'
import { resolvePrologueHint } from '@/engine/prologueGuide'

const game = useGame()
const settings = useSettings()
const area = computed(() => game.area)
const pos = computed(() => position(game.state!))
/** 「一無所有者」序章即時任務提示氣泡：每推進一步自動展開，玩家也可隨時收合 */
const prologueHint = computed(() => resolvePrologueHint(game.state))
const prologueHintCollapsed = ref(false)
watch(() => prologueHint.value?.step, () => {
  prologueHintCollapsed.value = false
})
/** 追蹤中的委託／任務：在這張圖上就指出目標格，不在、在迷霧裡或超出當前視口就給方位箭頭 */
const pointer = computed(() => (game.state ? objectivePointer(game.state, game.hereBase) : null))
/** 僅暴露目標格座標字串供 rows 地形層使用：玩家移動改變方位箭頭角度時，只要目標格未變就不觸發整張 228 格地形重算 */
const pointerCellKey = computed(() => (pointer.value?.cell ? `${pointer.value.cell.x},${pointer.value.cell.y}` : ''))
const pointerArrow = computed(() => {
  const ptr = pointer.value
  if (!ptr) return null
  if (ptr.arrow) return ptr.arrow
  if (!ptr.cell || !scrolling.value) return null
  const v = view.value
  if (v.w <= 0 || v.h <= 0) return null
  const inView = ptr.cell.x >= v.x && ptr.cell.x < v.x + v.w && ptr.cell.y >= v.y && ptr.cell.y < v.y + v.h
  if (inView) return null
  const p = pos.value
  const label = ptr.title.length > 14 ? `${ptr.title.slice(0, 14)}…` : ptr.title
  return {
    angle: Math.atan2(ptr.cell.y - p.y, ptr.cell.x - p.x),
    text: `往${label || '目標點'}`,
  }
})
/** 任務不在這張圖／還在迷霧／在視口外時，箭頭在視口邊緣的位置（以視口中心為圓心、角度取玩家→目標／出口的方向） */
const pointerArrowStyle = computed(() => {
  const arrow = pointerArrow.value
  if (!arrow) return {}
  const radius = 38
  return {
    left: `${50 + radius * Math.cos(arrow.angle)}%`,
    top: `${50 + radius * Math.sin(arrow.angle)}%`,
    '--pointer-rot': `${arrow.angle}rad`,
  } as Record<string, string>
})
/** 當前區域的晝夜三段時辰（早上／傍晚／晚上）與動態天氣氛圍 */
const atmosphere = computed(() => resolveAtmosphere(game.state ?? undefined, area.value))

/** 傍晚與晚上自動點亮的暖黃燈火光暈（只在露天的地方：石燈籠、壁掛火把、建築大門等；亮度隨天色漸變） */
const WARM_LIGHT_FURN = new Set(['壁爐', '鍛造爐', '石砌大灶', '燻製架', '石燈籠'])
interface WarmLightOrb {
  key: string
  x: number
  y: number
  radius: number
  intensity: number
  delay: number
}
const warmLightOrbs = computed<WarmLightOrb[]>(() => {
  const atmo = atmosphere.value
  if (!atmo.outdoor) return []
  const a = area.value
  // 野外近郊與旅途沒有建築門扉與室外燈火，直接短路避免每揭一格迷霧都全圖掃描
  if (a.kind === 'wild' || a.kind === 'road') return []
  // 傍晚點亮六成、入夜全亮，中間跟著天色慢慢變亮
  const nightBoost = atmo.mix.dusk * atmo.mix.dusk * 0.62 + atmo.mix.night
  if (nightBoost < 0.03) return []
  const out: WarmLightOrb[] = []
  const MAX_ORBS = 52
  for (let y = 0; y < a.height && out.length < MAX_ORBS; y++) {
    for (let x = 0; x < a.width && out.length < MAX_ORBS; x++) {
      if (!isRevealed(a, x, y)) continue
      const c = a.cells[y * a.width + x]
      if (!c) continue
      const isHearth = c.kind === 'fireplace' || c.kind === 'torch_wall' || (!!c.furniture && WARM_LIGHT_FURN.has(c.furniture))
      const isOutdoorDoor = !a.indoor && (!!c.doorKind || c.bldg?.part === 'door')
      if (!isHearth && !isOutdoorDoor) continue
      out.push({
        key: `wl-${x}-${y}`,
        x: x + 0.5,
        y: y + 0.5,
        radius: isHearth ? 2.5 : 1.9,
        intensity: (isHearth ? 0.92 : 0.68) * nightBoost,
        delay: ((x * 7 + y * 13) % 10) * 0.28,
      })
    }
  }
  return out
})
/** 自身或周邊 1 格內有通往別區的出入口時：地圖角落提示按 E */
const linkTo = computed(() => (game.state!.combat ? null : linkTargetName(game.state!)))
const hereCell = computed(() => cellAt(area.value, pos.value.x, pos.value.y))
const nearbyLinkCell = computed(() => findAdjacentTriggerCell(game.state!, (c) => c.kind === 'link' && !!c.link)?.cell ?? null)
const linkVerb = computed(() => {
  const dir = nearbyLinkCell.value?.dir ?? hereCell.value?.dir
  if (dir === 'in') return '進入'
  if (dir === 'up') return '上樓前往'
  if (dir === 'down') return '下樓返回'
  if (dir === 'out') return '離開並返回'
  return '前往'
})

// ---- 大地圖攝像機跟隨視口（電腦端寬敞長方形 11×7 視野；手機豎屏依容器實測高度動態擴展垂直行數鋪滿下方空餘，可一鍵切換全圖概覽） ----
const VIEW_W = 11
const VIEW_H = 7
const mobileViewRows = ref(VIEW_H)
const activeViewH = computed(() => (isMobile.value ? mobileViewRows.value : VIEW_H))
const overview = ref(false)
/** 左側查找器「聚焦視角」時暫時把大地圖鏡頭移到指定 NPC 或功能建築位置；玩家走路／點地／點「回到主角」即切回主角視角 */
const cameraFocusNpcId = ref<string | null>(null)
const cameraFocusSpot = ref<{ x: number; y: number; label: string } | null>(null)
function resolveNpcCameraTarget(id: string): Vec2 | null {
  const agent = npcAgents.get(id)
  if (agent) return { x: agent.fx, y: agent.fy }
  const entry = npcMetaMap.value.get(id)
  if (entry) return { x: entry.p.x + 0.5, y: entry.p.y + 0.5 }
  return null
}
const cameraFocusNpcName = computed(() => {
  const id = cameraFocusNpcId.value
  if (!id) return ''
  return npcMetaMap.value.get(id)?.p.rec.name ?? game.state?.npcs?.[id]?.name ?? ''
})
const hasCameraFocus = computed(() => !!cameraFocusNpcId.value || !!cameraFocusSpot.value)
const cameraFocusLabel = computed(() => cameraFocusSpot.value?.label || cameraFocusNpcName.value || '目標位置')
function clearCameraFocus() {
  if (!cameraFocusNpcId.value && !cameraFocusSpot.value) return
  cameraFocusNpcId.value = null
  cameraFocusSpot.value = null
  applyCameraAndTokenDom(true)
}
watch(() => area.value.key, () => {
  overview.value = false
  cameraFocusNpcId.value = null
  cameraFocusSpot.value = null
})

/** 非跨城旅途（road）全面啟用無格線連續自由移動＋NPC 自主漫步生態 */
const isFreeWorld = computed(() => area.value.kind !== 'road')

/** 主角連續浮點世界座標（非響應式高頻狀態，由 60fps 幀循環直寫 GPU transform，徹底避免每幀觸發整張地圖 Vue 重繪！） */
const pcPos: { value: Vec2 } = { value: { x: pos.value.x + 0.5, y: pos.value.y + 0.5 } }

const canScroll = computed(() => area.value.kind !== 'road' && (area.value.width > 9 || area.value.height > 7))
const scrolling = computed(() => canScroll.value && !overview.value)

function computeCamRect(): { x: number; y: number; w: number; h: number } {
  const a = area.value
  if (!scrolling.value) return { x: 0, y: 0, w: a.width, h: a.height }
  const w = Math.min(VIEW_W, a.width)
  const h = Math.min(activeViewH.value, a.height)
  if (cameraFocusSpot.value) {
    const focusPt = cameraFocusSpot.value
    const x = Math.max(0, Math.min(a.width - w, focusPt.x - w / 2))
    const y = Math.max(0, Math.min(a.height - h, focusPt.y - h / 2))
    return { x, y, w, h }
  }
  if (cameraFocusNpcId.value) {
    const focusPt = resolveNpcCameraTarget(cameraFocusNpcId.value)
    if (focusPt) {
      const x = Math.max(0, Math.min(a.width - w, focusPt.x - w / 2))
      const y = Math.max(0, Math.min(a.height - h, focusPt.y - h / 2))
      return { x, y, w, h }
    }
  }
  if (isFreeWorld.value) {
    const x = Math.max(0, Math.min(a.width - w, pcPos.value.x - w / 2))
    const y = Math.max(0, Math.min(a.height - h, pcPos.value.y - h / 2))
    return { x, y, w, h }
  }
  const x = Math.max(0, Math.min(a.width - w, pos.value.x - Math.floor(w / 2)))
  const y = Math.max(0, Math.min(a.height - h, pos.value.y - Math.floor(h / 2)))
  return { x, y, w, h }
}

/** 當前鏡頭矩形（非高頻讀取用；真正 60fps 平移改由 applyCameraAndTokenDom 直寫 GPU transform） */
const camView = {
  get value() {
    return computeCamRect()
  },
}

function quantizeCamRect(c: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  return {
    x: Math.max(0, Math.floor(c.x)),
    y: Math.max(0, Math.floor(c.y)),
    w: Math.max(1, Math.ceil(c.w)),
    h: Math.max(1, Math.ceil(c.h)),
  }
}

/** 用於行緩衝切片的整數視口起點（採滯回更新，避免每跨一格就觸發整片地格與建築掛載卸載） */
const view = ref<{ x: number; y: number; w: number; h: number }>(quantizeCamRect(computeCamRect()))
const edges = ref<{ n: boolean; s: boolean; w: boolean; e: boolean }>({ n: false, s: false, w: false, e: false })
const wrapEl = ref<HTMLElement | null>(null)
const viewportEl = ref<HTMLElement | null>(null)
const pcTokenEl = ref<HTMLElement | null>(null)
/** 羊皮紙地圖板等定高外殼中留給 .map-viewport 的最大可用高度（px）；0 表示不限高 */
const mapMaxHeightPx = ref(0)
let lastAppliedMapTf = ''
let lastAppliedPcTf = ''
let lastAppliedPcZ = ''
/** 快取視口實測單格像素寬與矩形（ResizeObserver 更新）：60fps 直寫純像素 translate3d，避開 calc(var(--cell)) 與 getBoundingClientRect 回流 */
let cachedCellPx = 0
let cachedViewportRect: { left: number; top: number; width: number; height: number } | null = null
let viewportRo: ResizeObserver | null = null

function outerBoxHeight(el: HTMLElement | null): number {
  if (!el) return 0
  const cs = getComputedStyle(el)
  if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') return 0
  const mt = parseFloat(cs.marginTop) || 0
  const mb = parseFloat(cs.marginBottom) || 0
  return el.offsetHeight + mt + mb
}

function measureAvailableMapHeight(): boolean {
  const wrap = wrapEl.value
  if (!wrap) return false
  const stage = wrap.closest('.wc3-hoist-stage') as HTMLElement | null
  const board = wrap.closest('.parchment-board') as HTMLElement | null
  if (!stage || !board || stage.clientHeight <= 0) {
    // 手機端沙盒地圖：依外層 section.map 與 .panel 的實際剩餘高度動態擴展顯示行數，將下方空白完整鋪滿
    const mobileMapShell = isMobile.value ? (wrap.closest('section.map') as HTMLElement | null) : null
    if (mobileMapShell && mobileMapShell.clientHeight > 0 && wrap.clientWidth > 0) {
      const shellRect = mobileMapShell.getBoundingClientRect()
      const stageEl = wrap.querySelector('.stage') as HTMLElement | null
      const stageTop = stageEl ? stageEl.getBoundingClientRect().top : wrap.getBoundingClientRect().top
      const panel = wrap.closest('.panel') as HTMLElement | null
      const panelCs = panel ? getComputedStyle(panel) : null
      const panelPadB = panelCs ? (parseFloat(panelCs.paddingBottom) || 0) + (parseFloat(panelCs.borderBottomWidth) || 0) : 8
      // 若手機端同級掛載了 RoadPanel（旅途／旅途局部遭遇），扣除其實際高度以免擠出視口
      const roadSibling = mobileMapShell.querySelector('.road-panel') as HTMLElement | null
      const roadReserve = roadSibling ? outerBoxHeight(roadSibling) + 6 : 0
      const avail = Math.max(180, Math.floor(shellRect.bottom - stageTop - panelPadB - roadReserve - 10))
      const a = area.value
      const cols = scrolling.value ? Math.min(VIEW_W, a.width) : a.width
      const cellW = Math.min(64, wrap.clientWidth / Math.max(1, cols))
      const desiredRows = scrolling.value
        ? Math.max(VIEW_H, Math.min(a.height, Math.floor(avail / Math.max(20, cellW))))
        : VIEW_H
      let changed = false
      if (mobileViewRows.value !== desiredRows) {
        mobileViewRows.value = desiredRows
        changed = true
      }
      if (Math.abs(avail - mapMaxHeightPx.value) > 1) {
        mapMaxHeightPx.value = avail
        changed = true
      }
      return changed
    }
    let changed = false
    if (mobileViewRows.value !== VIEW_H) {
      mobileViewRows.value = VIEW_H
      changed = true
    }
    if (mapMaxHeightPx.value !== 0) {
      mapMaxHeightPx.value = 0
      changed = true
    }
    return changed
  }
  const stageCs = getComputedStyle(stage)
  const stagePadV = (parseFloat(stageCs.paddingTop) || 0) + (parseFloat(stageCs.paddingBottom) || 0)

  // 1. 精確扣除外層 .wc3-hoist-rig 中除地圖板以外的所有流內區塊（自動正確計入鐵鏈負 margin 與實際 gap）
  let rigUsed = 0
  const rig = board.closest('.wc3-hoist-rig') as HTMLElement | null
  const boardPersp = board.closest('.board-perspective') as HTMLElement | null
  if (rig) {
    const rigGap = parseFloat(getComputedStyle(rig).rowGap) || 0
    let flowCount = 0
    for (const child of Array.from(rig.children) as HTMLElement[]) {
      const cs = getComputedStyle(child)
      if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue
      flowCount++
      if (child === boardPersp || child.contains(board)) continue
      rigUsed += outerBoxHeight(child)
    }
    rigUsed += Math.max(0, flowCount - 1) * rigGap
  }

  // 2. 精確扣除羊皮紙板內除 .board-map-shell 以外的所有固定區塊（頂欄、營地快捷列、底部墨綠卡與 padding/border）
  const boardCs = getComputedStyle(board)
  const boardPadV = (parseFloat(boardCs.paddingTop) || 0) + (parseFloat(boardCs.paddingBottom) || 0)
  const boardBorderV = (parseFloat(boardCs.borderTopWidth) || 0) + (parseFloat(boardCs.borderBottomWidth) || 0)
  const boardGap = parseFloat(boardCs.rowGap) || 0
  const mapShell = wrap.closest('.board-map-shell') as HTMLElement | null
  let boardUsed = boardPadV + boardBorderV
  let boardFlowCount = 0
  for (const child of Array.from(board.children) as HTMLElement[]) {
    const cs = getComputedStyle(child)
    if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue
    boardFlowCount++
    if (child === mapShell || child.contains(wrap)) continue
    boardUsed += outerBoxHeight(child)
  }
  boardUsed += Math.max(0, boardFlowCount - 1) * boardGap

  // 3. 精確扣除 .map-wrap 內除 .stage 以外的元件（.cam-bar、.legend 與實際 rowGap）
  const wrapGap = parseFloat(getComputedStyle(wrap).rowGap) || 0
  let wrapUsed = 0
  let wrapFlowCount = 0
  for (const child of Array.from(wrap.children) as HTMLElement[]) {
    const cs = getComputedStyle(child)
    if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue
    wrapFlowCount++
    if (child.classList.contains('stage')) continue
    wrapUsed += outerBoxHeight(child)
  }
  wrapUsed += Math.max(0, wrapFlowCount - 1) * wrapGap

  // 僅預留 4px 給 .map-viewport 上下邊框，不多扣一分可用空間，既保沙盒地圖飽滿展開又防 9×9 地牢裁切
  const avail = Math.max(160, Math.floor(stage.clientHeight - stagePadV - rigUsed - boardUsed - wrapUsed - 4))
  if (Math.abs(avail - mapMaxHeightPx.value) > 1) {
    mapMaxHeightPx.value = avail
    return true
  }
  return false
}

function formatCellTranslate(cx: number, cy: number): string {
  if (cachedCellPx > 0) {
    return `translate3d(${(cx * cachedCellPx).toFixed(2)}px, ${(cy * cachedCellPx).toFixed(2)}px, 0)`
  }
  return `translate3d(calc(var(--cell) * ${cx.toFixed(4)}), calc(var(--cell) * ${cy.toFixed(4)}), 0)`
}

function measureViewportMetrics(): boolean {
  const vp = viewportEl.value
  if (!vp) {
    cachedViewportRect = null
    return false
  }
  const r = vp.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  cachedViewportRect = { left: r.left, top: r.top, width: r.width, height: r.height }
  const c = computeCamRect()
  // 跑團桌面（parchment-board）帶 3D 傾斜投影，getBoundingClientRect() 量到的是「投影後」寬度（會比排版寬度大），
  // 若拿它反推格寬，主角 60fps 直寫 transform 的步長就會與地格排版座標不一致，
  // 造成「點右上、人走到左下」這類隨距離累積的偏移。故優先量取不受 transform 影響的純排版像素寬（clientWidth / offsetWidth）。
  const layoutVpW = vp.clientWidth
  const cellEl = mapEl.value?.querySelector('.cell') as HTMLElement | null
  const layoutCellPx = layoutVpW > 0
    ? layoutVpW / Math.max(1, c.w)
    : (cellEl ? cellEl.offsetWidth : 0)
  const nextCellPx = layoutCellPx > 0 ? layoutCellPx : r.width / Math.max(1, c.w)
  if (Math.abs(nextCellPx - cachedCellPx) > 0.05) {
    cachedCellPx = nextCellPx
    return true
  }
  return false
}

function onViewportLayoutChange() {
  const heightChanged = measureAvailableMapHeight()
  const cellChanged = measureViewportMetrics()
  if (heightChanged) {
    view.value = quantizeCamRect(computeCamRect())
    void nextTick(() => {
      measureViewportMetrics()
      lastAppliedMapTf = ''
      lastAppliedPcTf = ''
      applyCameraAndTokenDom(true)
      applyFollowerDom()
      applyLiveEntityDom()
    })
  } else if (cellChanged) {
    lastAppliedMapTf = ''
    lastAppliedPcTf = ''
    applyCameraAndTokenDom(true)
    applyFollowerDom()
    applyLiveEntityDom()
  }
}

/** 60fps 原生 GPU 直寫：直接更新 .map 與主角 .token 的純像素 transform，零 Vue VNode diff、零 CSS 變數全樹重算！ */
function applyCameraAndTokenDom(force = false): boolean {
  if (force || cachedCellPx <= 0) measureViewportMetrics()
  const c = computeCamRect()
  const sx = scrolling.value ? c.x : 0
  const sy = scrolling.value ? c.y : 0

  if (mapEl.value) {
    const mapTf = formatCellTranslate(-sx, -sy)
    if (force || mapTf !== lastAppliedMapTf) {
      lastAppliedMapTf = mapTf
      mapEl.value.style.transform = mapTf
    }
  }

  if (pcTokenEl.value) {
    const tx = isFreeWorld.value
      ? pcPos.value.x - 0.5
      : (scrolling.value ? pos.value.x : pos.value.x - view.value.x)
    const ty = isFreeWorld.value
      ? pcPos.value.y - 0.5
      : (scrolling.value ? pos.value.y : pos.value.y - view.value.y)
    const pcTf = formatCellTranslate(tx, ty)
    if (force || pcTf !== lastAppliedPcTf) {
      lastAppliedPcTf = pcTf
      pcTokenEl.value.style.transform = pcTf
    }
    const z = isFreeWorld.value ? String(22 + Math.round(pcPos.value.y * 10)) : '3'
    if (force || z !== lastAppliedPcZ) {
      lastAppliedPcZ = z
      pcTokenEl.value.style.zIndex = z
    }
  }

  const vx = Math.floor(c.x)
  const vy = Math.floor(c.y)
  const curV = view.value
  let didShiftView = false
  // 自由漫遊滾屏模式配合 4 格預掛緩衝，加入 2 格滯回（Viewport Hysteresis），大幅削減步行時的地格／建築掛載卡頓
  const viewHysteresis = isFreeWorld.value && scrolling.value && !force ? 2 : 1
  if (
    curV.w !== c.w
    || curV.h !== c.h
    || Math.abs(vx - curV.x) >= viewHysteresis
    || Math.abs(vy - curV.y) >= viewHysteresis
  ) {
    view.value = { x: vx, y: vy, w: c.w, h: c.h }
    didShiftView = true
  }

  const n = scrolling.value && c.y > 0.08
  const s = scrolling.value && c.y + c.h < area.value.height - 0.08
  const w = scrolling.value && c.x > 0.08
  const e = scrolling.value && c.x + c.w < area.value.width - 0.08
  const curE = edges.value
  if (curE.n !== n || curE.s !== s || curE.w !== w || curE.e !== e) {
    edges.value = { n, s, w, e }
  }
  return didShiftView
}

/** 依目前座標顯示所處的細分街區／室內區域名稱 */
const subDistrict = computed(() => {
  const k = area.value.key
  const { x, y } = pos.value
  if (k === 'rhineburg/gate' && area.value.width >= 32) {
    if (y >= 22 && x >= 14 && x <= 23) return '南城門方形石砌甕城・檢閱防線'
    if (x >= 22 && x <= 33 && y >= 3 && y <= 13) return '騎士學院與露天演武大校場'
    if (x >= 10 && x <= 11) return '萊茵河水道與雙軌大石拱橋'
    if (x < 10) return '西岸龍息鐵匠與軍需工坊帶'
    if (y <= 14) return '帝國冒險者總會與衛戍北街'
    return '南翼鐵鷹酒館、金獅旅店與騎士營房區'
  }
  if (k === 'rhineburg/avenue' && area.value.width >= 32) {
    if (x >= 14 && x <= 25 && y >= 10 && y <= 17) return '帝國雙頭鷹凱旋檢閱廣場'
    if (x >= 30 && y <= 14) return '帝國軍械院・龍息鍛爐重工堡區'
    if (x <= 10 && y <= 14) return '帝國法師學院藍灰尖塔院落'
    if (x >= 17 && x <= 22) return '凱旋閱兵花崗岩主大道'
    return y < 14 ? '帝國聖輝大教堂與冠冕珠寶街' : '帝都商街・裁縫、刺青與灰鷹暗巷'
  }
  if (k === 'rhineburg/lower' && area.value.width >= 30) {
    if (x >= 8 && x <= 9) return y <= 5 ? '萊茵支渠・舊下水道暗渠鐵柵口' : '萊茵支渠與下城灰岩橋'
    if (x >= 15 && x <= 21 && y >= 11 && y <= 15) return '下城噴泉雜貨集市廣場'
    if (y >= 15 && x >= 10 && x <= 25) return '紅絨俱樂部與下城舒筋按摩街'
    return x < 8 ? '西岸河埠工坊與石木窄巷' : '下城鐵鷹酒館與市民連片老巷'
  }
  if (k === 'rhineburg/noble' && area.value.width >= 30) {
    if (x >= 12 && x <= 21 && y >= 11 && y <= 15) return '勛貴凱旋噴泉庭園廣場'
    if (x >= 15 && x <= 18) return '內城深藍儀禮御道'
    if (y <= 9) return x < 16 ? '伯爵夫人的沙龍雅邸北庭' : '帝國聖輝大教堂內城北庭'
    return '鐵血勛貴藍瓦莊園與將軍府邸帶'
  }
  if (k === 'rhineburg/palace' && area.value.width >= 30) {
    if (y <= 9 && x >= 13 && x <= 20) return '帝國議會與皇宮堡壘主殿高臺'
    if (x >= 9 && x <= 24 && y >= 10 && y <= 18) return '帝國大檢閱廣場・雙頭鷹檢閱台'
    if (y <= 12) return x < 16 ? '霜盾・第一軍團參謀偏殿' : '金獅・第二軍團參謀偏殿'
    if (y <= 19) return x < 16 ? '灰狼・第三軍團參謀偏殿' : '白棋・第四軍團參謀偏殿'
    return '皇宮星堡孤島・近衛軍營房與護城石橋'
  }
  if (k === 'soriel/pilgrim' && area.value.width >= 32) {
    if (x === 0 || x === area.value.width - 1 || y === 0 || y === area.value.height - 1) return '環城聖河護城橋'
    if (y <= 1 || y >= area.value.height - 2 || x <= 1 || x >= area.value.width - 2) return '聖環白石城牆與城門防區'
    if (x >= 14 && x <= 23 && y >= 11 && y <= 18) return '日輪朝聖大廣場'
    if (y <= 9) return x < 18 ? '西北朝聖旅舍坊' : '東北聖徒補給坊'
    if (y <= 16) return x < 14 ? '西街鐘樓耳目坊' : '東街聖泉酒館與刻印坊'
    if (y <= 22) return x < 19 ? '西南朝聖宿屋街' : '東南朝聖者澡堂坊'
    return '南城門林蔭住宅大道'
  }
  if (k === 'soriel/market' && area.value.width >= 32) {
    if (x === 0 || x === area.value.width - 1 || y === 0 || y === area.value.height - 1) return '環城聖河護城橋'
    if (y <= 1 || y >= area.value.height - 2 || x <= 1 || x >= area.value.width - 2) return '商業區白石城郭'
    if (x >= 12 && x <= 27 && y >= 13 && y <= 18) return '黃金露天大集市廣場'
    if (y <= 9) return x < 16 ? '聖袍裁縫與商宅北街' : x > 23 ? '光明奧術書齋北街' : '聖環冒險者分會中軸'
    if (y <= 17) return x < 12 ? '聖銀鍛造工匠大道' : '聖光珠寶與商街大道'
    if (y <= 23) return x < 19 ? '聖紋繪坊與待售商宅街' : '白蘭浴館與東商宅坊'
    return '南坊連排商旅住宅區'
  }
  if (k === 'soriel/sanctum' && area.value.width >= 32) {
    if (x === 0 || x === area.value.width - 1 || y === 0 || y === area.value.height - 1) return '內環護城聖河'
    if (y <= 1 || y >= area.value.height - 2 || x <= 1 || x >= area.value.width - 2) return '內環白石聖郭'
    if (y <= 9 && x >= 12 && x <= 23) return '聖環大聖堂・教廷聖殿高臺'
    if (x >= 12 && x <= 23 && y >= 10 && y <= 17) return '聖環日輪大廣場'
    if (y <= 16) return x < 12 ? '審判迴廊與教廷修院西翼' : '樞機大宅與貴賓館東翼'
    return '內環貴族莊園林蔭大道'
  }
  if (k === 'soriel/harbor' && area.value.width >= 32) {
    if (y >= 13 && y <= 15) return '聖河主航道與雙車道石拱橋'
    if (y <= 12) return x < 14 ? '北岸聖河驛站與碼頭' : x > 22 ? '北岸裁縫織坊與倉儲區' : '聖環河岸禮拜堂北庭'
    if (x >= 14 && x <= 21 && y >= 20 && y <= 23) return '渡口橋頭噴泉廣場'
    return '南岸商旅酒館與臨河住宅區'
  }
  if (k === 'silvermoon/gate' && area.value.width >= 32) {
    if (y >= 24 && x >= 15 && x <= 22) return '花藤迎賓林門與月泉廣場'
    if (y >= 15 && y <= 18) return '彎月螢光溪與三座精靈雕花木橋'
    if (y <= 9 && x >= 14 && x <= 23) return '森衛遊俠會堂聖坪'
    if (y <= 14) return x < 15 ? '西北銀葉林蔭斜道與靈草坊' : '東北秘銀工坊與紫藤斜道'
    return x < 18 ? '西南銀葉樹冠旅舍斜街' : '東南月露酒館與林蔭住宅帶'
  }
  if (k === 'silvermoon/market' && area.value.width >= 32) {
    if (x >= 13 && x <= 24 && y >= 10 && y <= 18) return '生命之泉聖島・月光中央市集'
    if (y <= 9) return x < 16 ? '西北花霧雅閣臨水星瓣' : '東北月輝神殿與奧術聖齋瓣'
    if (y <= 18) return x < 14 ? '西星環紫藤商道' : '東星環星露珠寶商道'
    return x < 18 ? '西南風葉耳目秘巷' : '東南星瓣精靈商宅坊'
  }
  if (k === 'silvermoon/noble' && area.value.width >= 32) {
    if (x >= 14 && x <= 21 && y >= 12 && y <= 17) return '月輝之母・古聖樹祭壇聖環'
    if (y <= 9 && x >= 13 && x <= 22) return '月輝自然神殿高臺'
    if (x <= 7 || x >= 28) return '月鏡彎池與紫藤長老別院'
    if (y <= 15) return x < 18 ? '西斜環光藤紋身與星冠宅邸' : '東斜環銀月刻印與詠唱大宅'
    return '南星環樹冠貴族莊園大道'
  }
  if (k === 'silvermoon/palace' && area.value.width >= 30) {
    if (y <= 8 && x >= 12 && x <= 21) return '月影聖樹王殿・女王聖座'
    if (y <= 10) return '王廷左右斜翼偏殿'
    if (x >= 15 && x <= 18 && y >= 9) return '翡翠金紋儀禮長毯大道'
    if (y >= 17 && y <= 22) return '護殿新月聖池與精靈花橋'
    return '聖蓮花瓣王庭・祭司與近衛樹閣'
  }
  if (k === 'albena/gate' && area.value.width >= 32) {
    if (y <= 9) return '第三階・聯邦冒險者公會山巔高臺'
    if (y === 10 || y === 11) return '之字形盤山石階與拱券擋土牆'
    if (y <= 19) return '第二階・丘陵工坊與山腰葡萄梯田臺'
    if (y === 20 || y === 21) return '迎賓三道石階與紫藤擋土牆'
    return '第一階・南城門迎賓酒坊與商旅大道'
  }
  if (k === 'albena/market' && area.value.width >= 32) {
    if (y <= 8) return '第三階・魔導商館與聯邦珠寶高臺'
    if (y === 9 || y === 10) return '雙翼盤山大石階'
    if (y <= 19) {
      if (x >= 12 && x <= 27 && y >= 15) return '第二階・自由集市雙色篷海露天廣場'
      if (x >= 16 && x <= 22 && y <= 14) return '黃金骰子賭場・寶藍穹頂主殿'
      return '第二階・白鸛幣釀酒交易所與商廊'
    }
    if (y === 20 || y === 21) return '集市南雙寬石階與拱券擋牆'
    return '第一階・下集市情報與風誓刺青商街'
  }
  if (k === 'albena/river' && area.value.width >= 32) {
    if (y <= 10) return '第三階・七議席風誓塔山巔聖壇'
    if (y === 11 || y === 12) return '四格白金儀式大石階'
    if (y <= 17) return '第二階・和風神殿與河景觀臺'
    if (y === 18 || y === 19) return '河岸雙石階與藝術漫步廊'
    if (y >= 23 && y <= 26) return '山谷碧藍河與雙暖金石拱橋'
    return '第一階・河畔畫室與渡口藝術街區'
  }
  if (k === 'tidehaven/docks' && area.value.width >= 36) {
    if (x <= 6 && y >= 18) return '西岬角巨岩・潮汐白石燈塔'
    if (y >= 17) return '半月深水巨港・五道原木長棧橋與遠洋商船群'
    if (x >= 18 && x <= 25 && y >= 13) return '深潮席主渡口廣場'
    if (y >= 12) return x < 21 ? '西港船塢與海盜朗姆酒街' : '東港風痕旅店與遠洋貨棧帶'
    return '半月環灣貝殼商貿大道'
  }
  if (k === 'tidehaven/market' && area.value.width >= 32) {
    if (y >= 21) return '內港潮汐運河灣與三座駁貨木棧橋'
    if (x >= 12 && x <= 27 && y >= 12 && y <= 17) return '七潮風向玫瑰・萬國露天大集市'
    if (y <= 7) return x < 20 ? '七潮航海者公會高地' : '風母與海神殿聖坪'
    return x < 20 ? '西星象魔具與異國絲綢商街' : '東珍珠珠寶與海紋刺青商街'
  }
  if (k === 'tidehaven/lower' && area.value.width >= 32) {
    if (y >= 17) return '東半月漁商副港・三棧橋與紅帆快船灣'
    if (x >= 15 && x <= 21 && y >= 7 && y <= 11) return '珍珠珊瑚澡堂・海風溫泉廣場'
    return '水手街狂歡酒館與海員宿屋巷'
  }
  if (k === 'tidehaven/noble' && area.value.width >= 32) {
    if (x <= 6 || x >= 29) return '海商私人月牙遊艇棧橋'
    if (x >= 14 && x <= 21 && y >= 11 && y <= 17) return '七潮議會廳前觀海大廣場'
    return '富商區珊瑚磚雙層海景別墅帶'
  }
  if (k === 'tidehaven/palace' && area.value.width >= 32) {
    if (y <= 10 && x >= 14 && x <= 21) return '七潮議會巨廳・七旗臨海聖殿'
    if (x >= 16 && x <= 19 && y >= 10) return '七潮寶藍金錨儀禮長毯'
    if (x <= 6 || x >= 29) return '半島臨海檢閱棧橋與七潮旗艦泊位'
    return '議會半島・潮席官邸與王廷偏殿'
  }
  if (k === 'coast_ferry/ferry' && area.value.width >= 30) {
    if (x >= 26 && y <= 9) return '東北孤礁小島・海倫婆婆老燈塔'
    if (x >= 20) return '東海霧岸・焦油舊木棧橋與跨海渡船泊位'
    if (x >= 16) return '東岸露天早市魚攤與曬網卵石灘'
    if (y <= 9) return '北渡口護航分會與船釘鐵匠巷'
    return '沿海渡口・海鹽酒館與水手市井老街'
  }
  if (k === 'coast_ferry/village' && area.value.width >= 28) {
    if (x >= 21) return '東岸內凹小漁澳與補網木棧橋'
    if (y <= 7) return '海風小禮拜堂與北坡漁民石屋'
    return '渡口聚落・古井廣場與海鷗歇腳巷'
  }
  if (k === 'coral_bay/docks' && area.value.width >= 32) {
    if (x >= 16 && x <= 20 && y >= 21) return '翡翠淺灣・白沙粉珊瑚小礁洲'
    if (y >= 17) return '南岸珊瑚淺海・雙採珠棧橋與水上賞珊廊'
    if (y >= 14) return '金白陽光沙灘・彩布珍珠海螺大市集'
    if (y <= 8) return '椰林海風道・遠海船隊互助站與貝殼海屋'
    return '珊瑚灣港街・漁夫酒館與彩布裁縫巷'
  }
  if (k === 'coral_bay/town' && area.value.width >= 28) {
    if (x >= 21 && y >= 14) return '東南翡翠祈福淺灣與放燈小棧橋'
    if (x >= 12 && x <= 19 && y >= 5 && y <= 14) return '鎮心白石聖坪・金頂海靈祠'
    return '珊瑚灣鎮上・椰林粉瓦民居與潮訊巷'
  }
  if (k === 'dawnlight/gate' && area.value.width >= 30) {
    if (x === 0 || x === area.value.width - 1 || y === 0 || y === area.value.height - 1) return '環城護城河吊橋'
    if (y <= 1 || y >= 30 || x <= 1 || x >= 30) return '城牆與城門防區'
    if (x >= 8 && x <= 23 && y >= 12 && y <= 16) return '中央露天集市廣場'
    if (y <= 11) {
      if (x >= 8 && x <= 13 && y >= 8) return '光明神殿聖庭'
      if (x >= 17 && x <= 23 && y >= 8) return '鑄幣所與冒險者公會坊'
      if (x <= 14) return '西北平民生活住宅巷'
      return '東北貴族園林住宅坊'
    }
    if (y <= 19) {
      if (x <= 7) return '城西魔法與刻印工坊'
      if (x >= 24) return '城東珠寶與藝坊街'
      if (x >= 20) return '集市東藥劑商巷'
      return '酒館與旅店商業主街'
    }
    if (y >= 26 && x >= 19 && x <= 24) return '南門城市馬廄'
    if (x <= 8) return '西南鍛造工匠區'
    if (x >= 21) return '東南裁縫與連排商宅'
    return '南門繁華商街（麵包／肉鋪／鞋匠／澡堂）'
  }
  if (k === 'sm/sm_dawnlight_forest') {
    if (y <= 6 && x >= 10 && x <= 23) return '朽冠古壇・世界 Boss 聖域'
    if (y <= 10) return '枯萎荊棘警戒帶'
    if (y <= 14) return '前線討伐營地（冒險者集結區）'
    if (y <= 19) return x <= 11 ? '翡翠林泉西谷' : x >= 22 ? '斷碑幽徑東林' : '迷霧幽林與雙溪古橋'
    return '林緣哨徑與獵人營地'
  }
  if (k === 'sm/sm_world_boss_gallery') {
    if (y <= 5) return x <= 8 ? '🌲 森林／沼澤 Boss 檢閱區' : x >= 17 ? '❄️ 雪原／冰原 Boss 檢閱區' : '🏰 古堡／王座 Boss 檢閱區'
    if (y <= 10) return x <= 8 ? '⛓️ 地牢／秘庫 Boss 檢閱區' : x >= 17 ? '🔥 熔岩／火山 Boss 檢閱區' : '✨ 中央萬象檢閱廣場'
    if (y <= 15) return x <= 8 ? '⚰️ 墓地／陵墓 Boss 檢閱區' : x >= 17 ? '🏜️ 沙漠／峽谷 Boss 檢閱區' : '✨ 中央萬象檢閱廣場'
    return '🌊 海域／礁窟與遠東 Boss 檢閱區'
  }
  const smDef = specialMapOfKey(k)
  if (smDef?.zone_names?.length) {
    const idx = Math.min(smDef.zone_names.length - 1, Math.floor((y / Math.max(1, area.value.height)) * smDef.zone_names.length))
    return smDef.zone_names[idx] ?? ''
  }
  if (k === 'sm/sm_deprived_keep') {
    if (y >= 15) return '護城河與南門吊橋'
    if (y >= 12) return '南門囚車停靠區'
    if (y <= 4) return '北側點將台與城垛'
    if (x >= 21 && y >= 5 && y <= 9) return '東側守望塔（通往地下地牢）'
    if (x <= 8) return '西側演武靶場'
    if (x >= 16) return '東側苦力工區與軍械架'
    return '灰石堡中央石板校場'
  }
  if (k === 'sm/sm_deprived_dungeon') {
    if (x <= 8 && y <= 6) return '塔底入口石廳'
    if (x <= 10 && y >= 7) return '西翼牢房長廊'
    if (x >= 11 && x <= 18 && y <= 8) return '中央拷問室與軍需暗室'
    if (x >= 11 && x <= 18) return '中段火把石道與營地'
    if (y >= 13 && x >= 19) return '地牢盡頭・逃生暗門'
    return '東翼深牢與守軍防線'
  }
  if (k === 'sm/sm_deprived_cave') {
    if (x <= 6) return '地牢外圍・潮濕洞口'
    if (x <= 14) return '地下暗溪與哥布林巢穴'
    return '通往河谷鎮郊外的山洞出口'
  }
  if (k === 'dawnlight/tavern_in') {
    if (y <= 3 && x >= 4 && x <= 10) return '實木吧台區'
    if (y <= 3 && x <= 3) return '壁爐暖角'
    if (y <= 3 && x >= 11) return '通往二樓樓梯'
    if (y >= 9) return '酒館正門前廳'
    return '酒館一樓大廳'
  }
  if (k === 'dawnlight/tavern_2f') {
    if (y === 5) return '二樓紅毯長廊'
    if (x >= 12 && y <= 4) return '下樓樓梯間'
    if (x <= 3 && y <= 3) return '西側壁爐豪華套房'
    return '獨立客房'
  }
  return ''
})

const ICON = CELL_ICON
const EVENT_ICON = { special: '⭐', master: '⛓️', slave: '💞', advanced: '✨' }

// 任務（engine/story.ts 的 storyMarks）：有任務點的設施、和任務有關的人。設施上同時有地標或場景時，任務的星號優先
// 內容相同時復用同一個物件引用，避免每走一步或每 0.5 秒時鐘推進觸發整張地圖數百格不必要的 DOM 重繪
function sameStringSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const v of a) if (!b.has(v)) return false
  return true
}
let cachedMarks: ReturnType<typeof storyMarks> | null = null
const marks = computed(() => {
  const next = storyMarks(game.state!, game.hereBase)
  if (
    cachedMarks &&
    sameStringSet(cachedMarks.cells, next.cells) &&
    sameStringSet(cachedMarks.npcs, next.npcs) &&
    sameStringSet(cachedMarks.locations, next.locations) &&
    sameStringSet(cachedMarks.specialLinks, next.specialLinks) &&
    sameStringSet(cachedMarks.specialAreas, next.specialAreas)
  ) {
    return cachedMarks
  }
  cachedMarks = next
  return next
})
const questHere = (cell: Cell) => {
  if (cell.storyNode || cell.kind === 'bldg') return false
  if (marks.value.cells.has(cell.kind)) return true
  const eff = effectiveKind(cell)
  if (eff && marks.value.cells.has(eff)) return true
  if (cell.link?.area && marks.value.specialLinks.has(cell.link.area)) return true
  return false
}

/** 當前區域所有進行中的委託目標（用於生成活體討伐怪、標記明黃色模擬人生菱形水晶） */
const activeQuestTargets = computed(() => {
  const s = game.state
  const a = area.value
  const huntEncounters = new Map<string, [string, number][]>()
  const questTitles = new Map<string, string>()
  const targetMonsters = new Set<string>()
  const targetSpots = new Set<string>()
  const targetItems = new Set<string>()
  let needOutskirtsGate = false
  if (!s) return { huntEncounters, questTitles, targetMonsters, targetSpots, targetItems, needOutskirtsGate, portalCoords: new Set<string>() }
  for (const q of s.quests) {
    if (q.status === 'ready') {
      if (q.giver === s.location && a.kind === 'settlement') targetSpots.add('guild')
      continue
    }
    if (q.status !== 'accepted') continue
    questTitles.set(q.id, q.title)
    if ((q.area === 'outskirts' || q.area === 'town') && (q.kind === 'hunt' || q.kind === 'pest')) {
      const tpl = q.template ? townQuestTemplates[q.template] : undefined
      if (tpl?.encounter?.length) {
        huntEncounters.set(q.id, tpl.encounter.map(([id, n]) => [id, n] as [string, number]))
      }
    }
    if (q.area === 'outskirts' && q.target === s.location && a.kind === 'settlement') {
      needOutskirtsGate = true
    }
    if (q.monster && q.target === a.location) {
      targetMonsters.add(q.monster)
    }
    if (q.item && q.target === a.location) {
      targetItems.add(q.item)
    }
    if (q.area === 'town' && q.giver === s.location && a.kind === 'settlement') {
      const hasLivePestHere = a.cells.some((c) => !c.done && c.kind === 'quest' && c.questId === q.id)
      if (!hasLivePestHere) {
        const sp = questSpot(q)
        if (sp) targetSpots.add(sp)
        if (q.landmark) targetSpots.add(q.landmark)
      }
    }
  }
  const combinedSpots = new Set<string>(targetSpots)
  for (const sp of marks.value.cells) combinedSpots.add(sp)
  const portalCoords = a.kind === 'settlement'
    ? questPortalCoordsInArea(
      toRaw(s),
      combinedSpots,
      needOutskirtsGate || marks.value.cells.has('gate'),
      marks.value.specialLinks,
      marks.value.specialAreas,
    )
    : new Set<string>()
  return { huntEncounters, questTitles, targetMonsters, targetSpots, targetItems, needOutskirtsGate, portalCoords }
})

function resolveHuntQuestGroup(questId: string): [string, number][] | undefined {
  return activeQuestTargets.value.huntEncounters.get(questId)
}

function cellHasQuestPlumbob(cell: Cell, x?: number, y?: number): boolean {
  if (cell.done) return false
  if (questHere(cell)) return true
  if (cell.kind === 'quest' && cell.storyNode) return true
  if (cell.kind === 'quest' && cell.questId) {
    // 若此格已有活體討伐怪，明黃水晶會直接掛在活體怪頭頂，格步或非戰鬥委託才掛在格子上
    const hasLiveMon = isFreeWorld.value && !overview.value && activeQuestTargets.value.huntEncounters.has(cell.questId)
    if (hasLiveMon) return false
    return activeQuestTargets.value.questTitles.has(cell.questId)
  }
  if (cell.kind === 'resource' && cell.item && activeQuestTargets.value.targetItems.has(cell.item)) return true
  if (area.value.kind === 'settlement') {
    const eff = effectiveKind(cell)
    if (eff && activeQuestTargets.value.targetSpots.has(eff)) {
      // 城內建築：優先掛在正門（doorKind）或室內對應功能格，避免重複掛滿牆體
      if (cell.kind !== 'bldg') return true
    }
    if (activeQuestTargets.value.needOutskirtsGate && eff === 'gate') return true
    if (x !== undefined && y !== undefined && activeQuestTargets.value.portalCoords.has(`${x},${y}`)) return true
  }
  return false
}

interface PortalBadge {
  tone: 'gate' | 'exit' | 'link' | 'stairs'
  arrow: string
  text: string
  edge: 'left' | 'right' | 'top' | 'bottom' | 'center'
}

/** 明顯化地圖上所有出城、入城、切區與進出入口標誌（帶方向箭頭與簡短中文路標） */
function portalBadgeForCell(cell: Cell, x: number, y: number): PortalBadge | null {
  const a = area.value
  const s = game.state
  if (!s) return null
  const edge: PortalBadge['edge'] = x >= a.width - 2 ? 'right'
    : x <= 1 ? 'left'
      : y <= 1 ? 'top'
        : y >= a.height - 2 ? 'bottom'
          : 'center'
  const edgeArrow = edge === 'right' ? '➜'
    : edge === 'left' ? '⬅'
      : edge === 'top' ? '⬆'
        : edge === 'bottom' ? '⬇'
          : '➜'

  if (cell.kind === 'gate') {
    return { tone: 'gate', arrow: edge === 'center' ? '⛩' : edgeArrow, text: '出城', edge }
  }
  if (cell.kind === 'exit') {
    const text = a.kind === 'wild' ? '回城' : a.kind === 'dungeon' ? '出地牢' : '離開'
    return { tone: 'exit', arrow: edge === 'center' ? '🚪' : edgeArrow, text, edge }
  }
  if (cell.kind === 'stairs_up') {
    return { tone: 'stairs', arrow: '▲', text: '上層', edge }
  }
  if (cell.kind === 'stairs_down') {
    return { tone: 'stairs', arrow: '▼', text: '下層', edge }
  }
  if (cell.kind === 'tower_door') {
    return { tone: 'stairs', arrow: '▼', text: '地牢', edge }
  }
  if (cell.kind === 'link' && cell.link && !cell.doorKind && !cell.home) {
    if (cell.dir === 'out') {
      return { tone: 'exit', arrow: '↩', text: '出門', edge }
    }
    if (cell.dir === 'up') {
      return { tone: 'stairs', arrow: '▲', text: '上樓', edge }
    }
    if (cell.dir === 'down') {
      return { tone: 'stairs', arrow: '▼', text: '下樓', edge }
    }
    const raw = linkAreaShortName(s, cell.link.area)
    const short = raw.length > 4 ? raw.slice(0, 4) : raw
    return { tone: 'link', arrow: edgeArrow, text: short || '前往', edge }
  }
  return null
}

// 已經有專屬 32×32 高精像素模型的格子，不需要再疊加額外文字圖示
const MODEL_ONLY = new Set([
  'rampart', 'alley', 'bridge', 'plaza', 'tree', 'fountain', 'house', 'bldg',
  'well', 'cart', 'fence', 'stall', 'stable', 'crate', 'plant', 'chest', 'board',
  'archery_target', 'scarecrow', 'weapon_rack',
  'watch_tower', 'tower_door', 'cell_bars', 'cell_gate', 'torch_wall',
  'carpet', 'counter', 'table', 'barrel', 'fireplace', 'shelf', 'bed', 'nightstand',
  'grass', 'tallgrass', 'bush', 'rock', 'trail',
  'sand', 'snow', 'snow_tree',
  'grave_ground', 'tombstone', 'dead_tree',
  'castle_floor', 'battlement',
  'ash_ground', 'lava_pool', 'obsidian_rock',
  'swamp_ground', 'bog_mire', 'rot_stump',
])

function icon(cell: Cell): string {
  if (questHere(cell)) return '⭐'
  if (cell.crop && game.state) return cropStatus(game.state, cell)?.ready ? '🌾' : '🌿'
  if (cell.aging && game.state) return agingStatus(game.state, cell)?.ready ? '🍶' : '⏳'
  if (cell.furniture) return itemDef(cell.furniture)?.furniture?.icon ?? '🪑'
  if (cell.doorKind) return ICON[cell.doorKind] ?? '🚪'
  if (cell.dir) return ({ up: '⬆️', down: '⬇️', out: '🚪', in: '🚪' } as Record<string, string>)[cell.dir] ?? '🚪'
  if (cell.home) return game.state && homeById(game.state, cell.home)?.master ? '🏚️' : '🏠'
  if (MODEL_ONLY.has(cell.kind)) return ''
  // 大世界已移除靜態紅劍（encounter）與紅骷髏（elite），改以活體怪物立繪卡牌實體呈現
  if (isFreeWorld.value && (cell.kind === 'encounter' || cell.kind === 'elite')) return ''
  if (cell.done && ['encounter', 'elite', 'boss', 'resource', 'trap', 'chest'].includes(cell.kind)) return ''
  if (cell.kind === 'trap') return ''
  if (cell.kind === 'resource' && cell.item && /礦|錢/.test(cell.item)) return '💎'
  if (cell.kind === 'event' && !cell.done) return (EVENT_ICON as Record<string, string>)[cell.event?.tier ?? ''] ?? '❔'
  if (cell.kind === 'event' || cell.kind === 'road') return ''
  if (cell.kind === 'quest' && cell.storyNode) return '⭐'
  if (cell.kind === 'quest' && !game.state?.quests.some((q) => q.id === cell.questId && q.status === 'accepted')) return ''
  return ICON[cell.kind] ?? ''
}

function furnitureSprite(cell: Cell): string | undefined {
  return furnitureSpriteUrl(cell.furniture, cell.furnitureDir)
}

function furnitureBadge(cell: Cell): { icon: string; ready: boolean } | undefined {
  if (!cell.furniture || !game.state) return undefined
  if (cell.crop) {
    const ready = !!cropStatus(game.state, cell)?.ready
    return { icon: ready ? '🌾' : '🌿', ready }
  }
  if (cell.aging) {
    const ready = !!agingStatus(game.state, cell)?.ready
    return { icon: ready ? '🍶' : '⏳', ready }
  }
  return undefined
}

interface PlacedFurnitureSprite {
  key: string
  x: number
  y: number
  w: number
  h: number
  name: string
  url: string
  scale: number
  flat: boolean
  badge?: { icon: string; ready: boolean }
}

const placedFurnitureSprites = computed<PlacedFurnitureSprite[]>(() => {
  const a = area.value
  // 僅玩家私宅與室內場所會有自訂家具／室內精裝道具；野外近郊與戶外城鎮直接短路，零掃描、不綁定迷霧依賴
  if (a.kind !== 'home' && !a.indoor) return []
  const out: PlacedFurnitureSprite[] = []
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const cell = a.cells[y * a.width + x]
      if (!cell) continue
      if (!isRevealed(a, x, y)) continue
      // 1. 玩家房屋自訂家具（支援 2×2 / 2×1 / 1×2 多格與四方向旋轉）
      if (cell.furniture) {
        const url = furnitureSpriteUrl(cell.furniture, cell.furnitureDir)
        if (!url) continue
        const { w, h } = furnitureFootprint(cell.furniture, cell.furnitureDir)
        out.push({
          key: `hf:${x},${y}:${cell.furniture}:${cell.furnitureDir ?? 'down'}`,
          x,
          y,
          w,
          h,
          name: cell.furniture,
          url,
          scale: furnitureVisualScale(cell.furniture),
          flat: isFlatFurniture(cell.furniture),
          badge: furnitureBadge(cell),
        })
        continue
      }
      // 2. 城鎮室內建築（酒館／公會／旅店／神殿／各職能商店）專屬星露谷精裝道具
      if (a.indoor && a.kind !== 'home') {
        const propVis = resolveIndoorPropSprite(a, cell, x, y)
        if (propVis) {
          out.push({
            key: `ip:${x},${y}:${cell.kind}`,
            x,
            y,
            w: 1,
            h: 1,
            name: cell.kind,
            url: propVis.url,
            scale: propVis.scale,
            flat: !!propVis.flat,
          })
        }
      }
    }
  }
  return out
})

function hasIndoorProp(cell: Cell, x: number, y: number): boolean {
  if (area.value.indoor && area.value.kind !== 'home' && cell.kind === 'water') return true
  return !!resolveIndoorPropSprite(area.value, cell, x, y)
}

const EVENT_GAME_ICON: Record<string, IconName> = { special: 'star', master: 'lock', advanced: 'sparkles' }
function gameIcon(cell: Cell): IconName | undefined {
  const e = icon(cell)
  if (!e || cell.crop || cell.furniture) return undefined
  if (questHere(cell)) return 'star'
  if (cell.doorKind) return CELL_GAME_ICON[cell.doorKind] ?? 'door'
  if (cell.dir) return ({ up: 'arrowUp', down: 'arrowDown', out: 'door', in: 'door' } as const)[cell.dir]
  if (cell.home) return 'home'
  if (cell.kind === 'quest' && cell.storyNode) return 'star'
  if (cell.kind === 'event') return EVENT_GAME_ICON[cell.event?.tier ?? ''] ?? 'question'
  if (cell.kind === 'resource' && e === '💎') return 'gem'
  return e === ICON[cell.kind] ? CELL_GAME_ICON[cell.kind] : undefined
}
const DANGER = new Set(['encounter', 'elite', 'boss'])
const BLOCKED = new Set([
  'wall', 'water', 'manor',
  'rampart', 'tree', 'fountain', 'house', 'bldg', 'well', 'cart', 'fence', 'crate', 'plant', 'board',
  'archery_target', 'scarecrow', 'weapon_rack',
  'watch_tower', 'cell_bars', 'torch_wall',
  'table', 'barrel', 'fireplace', 'shelf', 'nightstand',
  'bush', 'rock', 'snow_tree', 'tombstone', 'dead_tree', 'battlement', 'obsidian_rock', 'rot_stump',
  'lava_pool', 'bog_mire',
])
const DIRECT_TILES = new Set<TileKind>([
  'rampart', 'alley', 'bridge', 'plaza', 'tree', 'fountain', 'house',
  'well', 'cart', 'fence', 'stall', 'stable',
  'carpet', 'counter', 'table', 'barrel', 'fireplace', 'shelf', 'bed', 'nightstand',
  'grass', 'tallgrass', 'bush', 'rock', 'trail',
  'sand', 'snow', 'snow_tree',
  'grave_ground', 'tombstone', 'dead_tree',
  'castle_floor', 'battlement', 'watch_tower', 'tower_door', 'torch_wall',
  'ash_ground', 'lava_pool', 'obsidian_rock',
  'swamp_ground', 'bog_mire', 'rot_stump',
])
const OVERLAY_TILES = new Set<TileKind>(['crate', 'plant', 'chest', 'board', 'archery_target', 'scarecrow', 'weapon_rack', 'cell_bars', 'cell_gate'])

// 建築物的屋頂顏色
const ROOF: Record<string, TileKind> = {
  inn: 'roof_blue', guild: 'roof_gold', tavern: 'roof_red', shop: 'roof_brown', temple: 'roof_gold', brothel: 'roof_purple',
  smithy: 'roof_brown', tailor: 'roof_green', jeweler: 'roof_purple', magic: 'roof_purple', informant: 'roof_brown',
  tattoo: 'roof_green', carver: 'roof_red', manor: 'roof_brown', waypoint: 'roof_red', arrive: 'roof_red', adult_shop: 'roof_purple', ...forCostumeShops('roof_purple'),
}
function isBuilding(cell: Cell): boolean {
  if (area.value.indoor) return false
  if (cell.doorKind) return !!ROOF[cell.doorKind] || isCustomShopId(cell.doorKind)
  return !!ROOF[cell.kind] || isCustomShopId(cell.kind) || !!landmarkDef(cell.kind)
}
const STONE_CITIES = new Set(['ironforge', 'greyrock', 'snowridge', 'bloodplume', 'moltenhold', 'shadow_vale', 'silent_tomb', 'canglue'])
const GRASS_CITIES = new Set(['silvermoon', 'mosswhisper', 'windspeak', 'windhammer', 'qingqiu', 'jinzhang', 'yinghe'])
const DIRT_CITIES = new Set(['sandcastle', 'sunscorch', 'stilltide_oasis', 'bone_hills', 'rotmarsh'])

function areaBiome(): string | undefined {
  const sm = specialMapOfKey(area.value.key)
  if (sm?.biome) return sm.biome
  if (area.value.kind === 'wild') return outskirtsDef(area.value.location)?.biome
  return undefined
}

function biomeFloorTile(biome: string | undefined): TileKind | undefined {
  switch (biome) {
    case 'forest': return 'grass'
    case 'castle': return 'castle_floor'
    case 'dungeon':
    case 'cave':
      return 'stone'
    case 'graveyard': return 'grave_ground'
    case 'desert': return 'sand'
    case 'snow': return 'snow'
    case 'lava': return 'ash_ground'
    case 'swamp': return 'swamp_ground'
    case 'water': return 'cobble'
    default: return undefined
  }
}

function biomeWallTile(biome: string | undefined): TileKind | undefined {
  switch (biome) {
    case 'forest': return 'forest'
    case 'castle': return 'battlement'
    case 'dungeon':
    case 'cave':
      return 'wall_dungeon'
    case 'graveyard': return 'dead_tree'
    case 'desert': return 'rock'
    case 'snow': return 'snow_tree'
    case 'lava': return 'obsidian_rock'
    case 'swamp': return 'rot_stump'
    case 'water': return 'water'
    default: return undefined
  }
}

function baseFloorTile(): TileKind {
  const kind = area.value.kind
  const locId = area.value.location
  if (area.value.indoor) {
    if (STONE_CITIES.has(locId) || area.value.key.includes('temple') || area.value.key.includes('bathhouse') || area.value.key.includes('bank') || area.value.key.endsWith('_c_in')) return 'stone'
    return 'wood'
  }
  if (kind === 'settlement') {
    if (STONE_CITIES.has(locId)) return 'stone'
    if (GRASS_CITIES.has(locId)) return 'grass'
    if (DIRT_CITIES.has(locId)) return 'dirt'
    return 'cobble'
  }
  const bf = biomeFloorTile(areaBiome())
  if (bf) return bf
  if (area.value.key === 'sm/sm_dawnlight_forest') return 'grass'
  return kind === 'dungeon' ? 'stone' : kind === 'wild' ? 'grass' : kind === 'road' || kind === 'side' ? 'dirt' : kind === 'home' ? 'wood' : 'cobble'
}
function isDawnlightGarden(x: number, y: number): boolean {
  return (x >= 3 && x <= 5 && y >= 8 && y <= 10)
    || (x >= 25 && x <= 27 && y >= 3 && y <= 5)
    || (x >= 3 && x <= 6 && y >= 22 && y <= 23)
    || (x >= 25 && x <= 28 && y >= 25 && y <= 27)
}

function dawnlightGroundTile(x: number, y: number): TileKind {
  if (isDawnlightGarden(x, y)) return 'grass'
  return 'stone'
}

function tile(cell: Cell, seen: boolean, x: number, y: number): string {
  const kind = area.value.kind
  const isRivervale = isRivervaleOutdoorArea(area.value.key)
  const isSoriel = isSorielOutdoorArea(area.value.key)
  const isSilvermoon = isSilvermoonOutdoorArea(area.value.key)
  const isAlbena = isAlbenaOutdoorArea(area.value.key)
  const isTidehaven = isTidehavenOutdoorArea(area.value.key)
  const isCoastFerry = isCoastFerryOutdoorArea(area.value.key)
  const isCoralBay = isCoralBayOutdoorArea(area.value.key)
  const isRhineburg = isRhineburgOutdoorArea(area.value.key)
  const theme: TileTheme | undefined =
    area.value.key === 'dawnlight/gate' ? 'dawnlight'
      : isRivervale ? 'rivervale'
        : isSoriel ? 'soriel'
          : isSilvermoon ? 'silvermoon'
            : isAlbena ? 'albena'
              : isTidehaven ? 'tidehaven'
                : isCoastFerry ? 'coast_ferry'
                  : isCoralBay ? 'coral_bay'
                    : isRhineburg ? 'rhineburg'
                      : undefined
  const themedTile = (tileKind: TileKind) => tileUrl(tileKind, x, y, theme)
  if (!seen) return `url(${themedTile('void')})`
  // 玩家房屋：全套星露谷風格正交材質（蜂蜜橡木地板／護牆板立面牆／胡桃木牆頂／酒窖石板／陽光草坪與石板院道）
  if (area.value.kind === 'home') {
    const hUrl = homeTileUrl(area.value, x, y)
    if (hUrl) return `url("${hUrl}")`
  }
  // 城鎮室內建築（酒館／公會／旅店／神殿／各職能商店）：依 8 大文化風貌區套用星露谷正交材質
  if (area.value.indoor && area.value.kind !== 'home') {
    const inUrl = indoorTileUrl(area.value, x, y)
    if (inUrl) return `url("${inUrl}")`
  }
  // 沿海渡口（溫帶迷霧漁港）與珊瑚灣鎮（熱帶翡翠珊瑚淺灣）雙漁鎮差異化專屬地貌與棧橋
  if (theme === 'coast_ferry' || theme === 'coral_bay') {
    const a = area.value
    const isCF = theme === 'coast_ferry'
    const bldgTable = isCF ? COAST_FERRY_BUILDING_SPRITES : CORAL_BAY_BUILDING_SPRITES
    const largeSpecs = isCF ? COAST_FERRY_LARGE_PROP_SPECS : CORAL_BAY_LARGE_PROP_SPECS
    if (cell.kind === 'bridge') {
      const leftB = x > 0 && cellAt(a, x - 1, y)?.kind === 'bridge'
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const upB = y > 0 && cellAt(a, x, y - 1)?.kind === 'bridge'
      const downB = y + 1 < a.height && cellAt(a, x, y + 1)?.kind === 'bridge'
      let spanEW = 1
      for (let tx = x - 1; tx >= 0 && cellAt(a, tx, y)?.kind === 'bridge'; tx--) spanEW++
      for (let tx = x + 1; tx < a.width && cellAt(a, tx, y)?.kind === 'bridge'; tx++) spanEW++
      let spanNS = 1
      for (let ty = y - 1; ty >= 0 && cellAt(a, x, ty)?.kind === 'bridge'; ty--) spanNS++
      for (let ty = y + 1; ty < a.height && cellAt(a, x, ty)?.kind === 'bridge'; ty++) spanNS++
      const side = (leftB && rightB && upB && downB)
        ? 'mid'
        : spanEW > spanNS
          ? (downB && !upB ? 'ew_t' : upB && !downB ? 'ew_b' : 'mid')
          : (rightB && !leftB ? 'ns_l' : leftB && !rightB ? 'ns_r' : 'mid')
      const url = isCF ? coastFerryTerrainTileUrl('bridge', x, y, side) : coralBayTerrainTileUrl('bridge', x, y, side)
      if (url) return `url("${url}")`
    }
    if (cell.bldg && bldgTable[cell.bldg.id]) {
      if (cell.bldg.id.startsWith('b_ship_')) return `url(${themedTile('water')})`
      if (isCF && cell.bldg.id === 'b_ferry_lighthouse') return `url(${themedTile('sand')})`
      return `url(${themedTile('grass')})`
    }
    if (cell.kind === 'water') return `url(${themedTile('water')})`
    if (cell.kind === 'sand') return `url(${themedTile('sand')})`
    if (cell.kind === 'alley') return `url(${themedTile('alley')})`
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link' || cell.kind.startsWith('lm_')) {
      const isPlaza = cell.kind.startsWith('lm_') || (!isCF && a.key === 'coral_bay/town' && x >= 12 && x <= 19 && y >= 10 && y <= 14)
      return `url(${themedTile(isPlaza ? 'plaza' : 'stone')})`
    }
    if (largeSpecs[cell.kind]) {
      const ground: TileKind =
        cell.kind === 'stall'
          ? (!isCF && a.key === 'coral_bay/docks' && y >= 15 ? 'sand' : isCF ? 'stone' : 'plaza')
          : cell.kind === 'fountain' || cell.kind === 'board' || cell.kind === 'cart'
            ? 'plaza'
            : cell.kind === 'bush' && ((isCF && x >= 21) || (!isCF && a.key === 'coral_bay/docks' && y >= 21))
              ? 'sand'
              : 'grass'
      return `url(${themedTile(ground)})`
    }
    const localProp = isCF ? coastFerryPropSpriteUrl(cell.kind, x, y) : coralBayPropSpriteUrl(cell.kind, x, y)
    if (localProp && !cell.bldg) {
      const ground: TileKind = cell.kind === 'bush' && !isCF && a.key === 'coral_bay/docks' && y >= 21 ? 'sand' : cell.kind === 'crate' || cell.kind === 'barrel' ? 'alley' : 'grass'
      return `url("${localProp}"), url(${themedTile(ground)})`
    }
  }
  // 潮汐港半月深水巨港專屬湛藍海域、浸海長原木棧橋、27 艘海上泊船底水與貝殼石道
  if (theme === 'tidehaven') {
    const a = area.value
    if (cell.kind === 'bridge') {
      const leftB = x > 0 && cellAt(a, x - 1, y)?.kind === 'bridge'
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const upB = y > 0 && cellAt(a, x, y - 1)?.kind === 'bridge'
      const downB = y + 1 < a.height && cellAt(a, x, y + 1)?.kind === 'bridge'
      let spanEW = 1
      for (let tx = x - 1; tx >= 0 && cellAt(a, tx, y)?.kind === 'bridge'; tx--) spanEW++
      for (let tx = x + 1; tx < a.width && cellAt(a, tx, y)?.kind === 'bridge'; tx++) spanEW++
      let spanNS = 1
      for (let ty = y - 1; ty >= 0 && cellAt(a, x, ty)?.kind === 'bridge'; ty--) spanNS++
      for (let ty = y + 1; ty < a.height && cellAt(a, x, ty)?.kind === 'bridge'; ty++) spanNS++
      const side = (leftB && rightB && upB && downB)
        ? 'mid'
        : spanEW > spanNS
          ? (downB && !upB ? 'ew_t' : upB && !downB ? 'ew_b' : 'mid')
          : (rightB && !leftB ? 'ns_l' : leftB && !rightB ? 'ns_r' : 'mid')
      const url = tidehavenTerrainTileUrl('bridge', x, y, side)
      if (url) return `url("${url}")`
    }
    if (cell.bldg && TIDEHAVEN_BUILDING_SPRITES[cell.bldg.id]) {
      // ★ 泊港商船 (b_ship_*) 底下鋪湛藍深海 water，岸上建築鋪海島綠地／沙岸 ★
      if (cell.bldg.id.startsWith('b_ship_')) return `url(${themedTile('water')})`
      return `url(${themedTile('grass')})`
    }
    if (cell.kind === 'water') return `url(${themedTile('water')})`
    if (cell.kind === 'rampart') return `url(${themedTile('rampart')})`
    if (cell.kind === 'battlement') return `url(${themedTile('battlement')})`
    if (cell.kind === 'carpet') return `url(${themedTile('carpet')})`
    if (cell.kind === 'sand') return `url(${themedTile('sand')})`
    if (cell.kind === 'alley') return `url(${themedTile('alley')})`
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link' || cell.kind.startsWith('lm_')) {
      const isPlaza = cell.kind.startsWith('lm_')
        || (a.key === 'tidehaven/market' && x >= 12 && x <= 27 && y >= 12 && y <= 17)
        || ((a.key === 'tidehaven/noble' || a.key === 'tidehaven/palace') && x >= 12 && x <= 23 && y >= 11 && y <= 18)
      return `url(${themedTile(isPlaza ? 'plaza' : 'stone')})`
    }
    if (TIDEHAVEN_LARGE_PROP_SPECS[cell.kind]) {
      const ground: TileKind = cell.kind === 'fountain' || cell.kind === 'stall' || cell.kind === 'cart' || cell.kind === 'board' ? 'plaza' : 'grass'
      return `url(${themedTile(ground)})`
    }
    const thProp = tidehavenPropSpriteUrl(cell.kind, x, y)
    if (thProp && !cell.bldg) {
      const ground: TileKind = cell.kind === 'crate' || cell.kind === 'barrel' ? 'alley' : 'grass'
      return `url("${thProp}"), url(${themedTile(ground)})`
    }
  }
  // 阿爾貝納文藝復興階梯山城專屬紫藤拱券擋土牆、立體 7 級石階、臨水雙拱橋與自由集市廣場
  if (theme === 'albena') {
    const a = area.value
    if (cell.kind === 'bridge') {
      let nearWater = false
      for (let dy = -1; dy <= 1 && !nearWater; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (cellAt(a, x + dx, y + dy)?.kind === 'water') { nearWater = true; break }
        }
      }
      const leftB = x > 0 && cellAt(a, x - 1, y)?.kind === 'bridge'
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const mode = nearWater
        ? (rightB && !leftB ? 'bridge_l' : 'bridge_r')
        : (rightB && !leftB ? 'stairs_l' : leftB && !rightB ? 'stairs_r' : 'stairs_s')
      const url = albenaTerrainTileUrl('bridge', x, y, mode)
      if (url) return `url("${url}")`
    }
    if (cell.kind === 'rampart') return `url(${themedTile('rampart')})`
    if (cell.kind === 'battlement') return `url(${themedTile('battlement')})`
    if (cell.kind === 'carpet') return `url(${themedTile('carpet')})`
    if (cell.kind === 'water') return `url(${themedTile('water')})`
    if (cell.kind === 'alley') return `url(${themedTile('alley')})`
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link' || cell.kind.startsWith('lm_')) {
      const isPlaza = cell.kind.startsWith('lm_')
        || (a.key === 'albena/market' && x >= 12 && x <= 27 && y >= 15 && y <= 19)
        || (a.key === 'albena/river' && y <= 10)
      return `url(${themedTile(isPlaza ? 'plaza' : 'stone')})`
    }
    if (ALBENA_LARGE_PROP_SPECS[cell.kind]) {
      const ground: TileKind = cell.kind === 'fountain' || cell.kind === 'stall' || cell.kind === 'cart' || cell.kind === 'board' ? 'plaza' : 'grass'
      return `url(${themedTile(ground)})`
    }
    const alProp = albenaPropSpriteUrl(cell.kind, x, y)
    if (alProp && !cell.bldg) {
      const ground: TileKind = cell.kind === 'crate' || cell.kind === 'barrel' ? 'alley' : 'grass'
      return `url("${alProp}"), url(${themedTile(ground)})`
    }
    if (cell.bldg && ALBENA_BUILDING_SPRITES[cell.bldg.id]) {
      return `url(${themedTile('grass')})`
    }
  }
  // 銀月城林冠精靈主城專屬象牙石道、葉紋廣場、螢光月泉、翡翠長毯、雙向精靈木橋與古樹底座
  if (theme === 'silvermoon') {
    const a = area.value
    if (cell.kind === 'bridge') {
      let spanEW = 1
      for (let tx = x - 1; tx >= 0 && cellAt(a, tx, y)?.kind === 'bridge'; tx--) spanEW++
      for (let tx = x + 1; tx < a.width && cellAt(a, tx, y)?.kind === 'bridge'; tx++) spanEW++
      let spanNS = 1
      for (let ty = y - 1; ty >= 0 && cellAt(a, x, ty)?.kind === 'bridge'; ty--) spanNS++
      for (let ty = y + 1; ty < a.height && cellAt(a, x, ty)?.kind === 'bridge'; ty++) spanNS++
      const isEW = spanEW > spanNS
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const downB = y + 1 < a.height && cellAt(a, x, y + 1)?.kind === 'bridge'
      const side = isEW ? (downB ? 'top' : 'bottom') : (rightB ? 'left' : 'right')
      const bridgeUrl = silvermoonTerrainTileUrl('bridge', x, y, side)
      if (bridgeUrl) return `url("${bridgeUrl}")`
    }
    if (cell.kind === 'carpet') return `url(${themedTile('carpet')})`
    if (cell.kind === 'water') return `url(${themedTile('water')})`
    if (cell.kind === 'alley') return `url(${themedTile('alley')})`
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link' || cell.kind.startsWith('lm_')) {
      const cx = a.width / 2
      const cy = a.height / 2
      const isCentral = cell.kind.startsWith('lm_') || Math.hypot(x - cx, y - cy) < 5.0
      return `url(${themedTile(isCentral ? 'plaza' : 'stone')})`
    }
    if (SILVERMOON_LARGE_PROP_SPECS[cell.kind]) {
      const ground: TileKind = cell.kind === 'fountain' || cell.kind === 'stall' || cell.kind === 'board' ? 'plaza' : 'grass'
      return `url(${themedTile(ground)})`
    }
    const smProp = silvermoonPropSpriteUrl(cell.kind, x, y, a.key)
    if (smProp && !cell.bldg) {
      const ground: TileKind = cell.kind === 'crate' || cell.kind === 'barrel' ? 'alley' : 'grass'
      return `url("${smProp}"), url(${themedTile(ground)})`
    }
    if (cell.bldg && SILVERMOON_BUILDING_SPRITES[cell.bldg.id]) {
      return `url(${themedTile('grass')})`
    }
  }
  // 萊茵堡帝國軍事王都專屬冷青花崗岩大道、六角稜堡城牆、雙軌大石拱橋與演武校場地貌
  if (theme === 'rhineburg') {
    const a = area.value
    if (cell.kind === 'bridge') {
      const leftB = x > 0 && cellAt(a, x - 1, y)?.kind === 'bridge'
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const upB = y > 0 && cellAt(a, x, y - 1)?.kind === 'bridge'
      const downB = y + 1 < a.height && cellAt(a, x, y + 1)?.kind === 'bridge'
      const isEW = x === 0 || x === a.width - 1 || (leftB && rightB && !upB && !downB) || (a.key === 'rhineburg/gate' && (x === 10 || x === 11)) || (a.key === 'rhineburg/lower' && (x === 8 || x === 9))
      const side = isEW
        ? (downB && !upB ? 'top' : upB && !downB ? 'bottom' : 'ew')
        : (rightB && !leftB ? 'left' : leftB && !rightB ? 'right' : 'single')
      const bridgeUrl = rhineburgTerrainTileUrl('bridge', x, y, side)
      if (bridgeUrl) return `url("${bridgeUrl}")`
    }
    if (cell.kind === 'rampart') return `url(${themedTile('rampart')})`
    if (cell.kind === 'battlement') return `url(${themedTile('battlement')})`
    if (cell.kind === 'carpet') return `url(${themedTile('carpet')})`
    if (cell.kind === 'water') return `url(${themedTile('water')})`
    if (cell.kind === 'alley') return `url(${themedTile('alley')})`
    if (cell.kind === 'plaza') {
      // 騎士學院露天演武大校場鋪夯土演武砂地，其餘廣場鋪冷青藍金檢閱磚
      if (a.key === 'rhineburg/gate' && x >= 22 && x <= 33 && y >= 9 && y <= 13) {
        return `url(${themedTile('dirt')})`
      }
      return `url(${themedTile('plaza')})`
    }
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link' || cell.kind.startsWith('lm_')) {
      return `url(${themedTile('stone')})`
    }
    if (RHINEBURG_LARGE_PROP_SPECS[cell.kind]) {
      const ground: TileKind = cell.kind === 'fountain' || cell.kind === 'stall' || cell.kind === 'cart' || cell.kind === 'board' ? 'plaza' : 'grass'
      return `url(${themedTile(ground)})`
    }
    const rhProp = rhineburgPropSpriteUrl(cell.kind, x, y)
    if (rhProp && !cell.bldg) {
      const ground: TileKind = cell.kind === 'crate' || cell.kind === 'barrel' || cell.kind === 'fence' ? 'alley' : 'grass'
      return `url("${rhProp}"), url(${themedTile(ground)})`
    }
    if (cell.bldg && RHINEBURG_BUILDING_SPRITES[cell.bldg.id]) {
      const north = y > 0 ? cellAt(a, x, y - 1) : undefined
      const baseGround: TileKind = north && (north.kind === 'grass' || north.kind === 'tree' || north.kind === 'bush') ? 'grass' : 'stone'
      return `url(${themedTile(baseGround)})`
    }
  }
  // 索里耶爾王都專屬模組化白石大道、漢白玉城牆、雙向雙車道石拱橋與自然建築底座融合
  if (theme === 'soriel') {
    const a = area.value
    if (cell.kind === 'bridge') {
      const leftB = x > 0 && cellAt(a, x - 1, y)?.kind === 'bridge'
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const upB = y > 0 && cellAt(a, x, y - 1)?.kind === 'bridge'
      const downB = y + 1 < a.height && cellAt(a, x, y + 1)?.kind === 'bridge'
      const isEW = x === 0 || x === a.width - 1
      const side = isEW
        ? (downB && !upB ? 'top' : upB && !downB ? 'bottom' : 'ew')
        : (rightB && !leftB ? 'left' : leftB && !rightB ? 'right' : 'single')
      const bridgeUrl = sorielTerrainTileUrl('bridge', x, y, side)
      if (bridgeUrl) return `url("${bridgeUrl}")`
    }
    if (cell.kind === 'rampart') return `url(${themedTile('rampart')})`
    if (cell.kind === 'battlement') return `url(${themedTile('battlement')})`
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link') {
      return `url(${themedTile('stone')})`
    }
    if (SORIEL_LARGE_PROP_SPECS[cell.kind]) {
      const ground: TileKind = cell.kind === 'fountain' || cell.kind === 'stall' || cell.kind === 'cart' || cell.kind === 'board' ? 'plaza' : 'grass'
      return `url(${themedTile(ground)})`
    }
    const srProp = sorielPropSpriteUrl(cell.kind, x, y)
    if (srProp && !cell.bldg) {
      const nearPlaza = y > 0 && cellAt(a, x, y - 1)?.kind === 'plaza'
      const ground: TileKind = cell.kind === 'crate' || cell.kind === 'barrel' ? 'cobble' : (cell.kind === 'plant' && nearPlaza ? 'plaza' : 'grass')
      return `url("${srProp}"), url(${themedTile(ground)})`
    }
    if (cell.bldg && SORIEL_BUILDING_SPRITES[cell.bldg.id]) {
      const north = y > 0 ? cellAt(a, x, y - 1) : undefined
      const baseGround: TileKind = north && (north.kind === 'grass' || north.kind === 'tree' || north.kind === 'bush') ? 'grass' : 'stone'
      return `url(${themedTile(baseGround)})`
    }
  }
  // 河谷鎮專屬模組化地磚與無縫雙車道石拱橋渲染
  if (theme === 'rivervale') {
    if (cell.kind === 'bridge') {
      const a = area.value
      const leftB = x > 0 && cellAt(a, x - 1, y)?.kind === 'bridge'
      const rightB = x + 1 < a.width && cellAt(a, x + 1, y)?.kind === 'bridge'
      const side = rightB && !leftB ? 'left' : leftB && !rightB ? 'right' : 'single'
      const bridgeUrl = rivervaleTerrainTileUrl('bridge', x, y, side)
      if (bridgeUrl) return `url("${bridgeUrl}")`
    }
    if (cell.kind === 'floor' || cell.kind === 'gate' || cell.kind === 'link') {
      return `url(${themedTile('stone')})`
    }
    if (RIVERVALE_LARGE_PROP_SPECS[cell.kind]) {
      const ground: TileKind = cell.kind === 'fountain' || cell.kind === 'stall' || cell.kind === 'cart' || cell.kind === 'board' ? 'plaza' : 'grass'
      return `url(${themedTile(ground)})`
    }
    const rvProp = rivervalePropSpriteUrl(cell.kind, x, y)
    if (rvProp && !cell.bldg) {
      const ground: TileKind = cell.kind === 'crate' || cell.kind === 'barrel' ? 'cobble' : 'grass'
      return `url("${rvProp}"), url(${themedTile(ground)})`
    }
    if (cell.bldg && RIVERVALE_BUILDING_SPRITES[cell.bldg.id]) {
      return `url(${themedTile('cobble')})`
    }
  }
  // 晨光城主幹道（floor）鋪設明亮暖象牙白石大方磚，街坊小巷（alley）鋪設錯縫暖褐鵝卵石，四角庭園鋪設暖翠草坪。
  // 這些只是畫面材質，不改變該格可通行、互動或尋路屬性。
  if (theme === 'dawnlight' && cell.kind === 'floor') {
    return `url(${themedTile(dawnlightGroundTile(x, y))})`
  }
  if (theme === 'dawnlight' && cell.kind === 'alley' && isDawnlightGarden(x, y)) {
    return `url(${themedTile('grass')})`
  }
  // 晨光城大型室外景觀道具（噴泉、四季樹木、市集攤位、水井、篷車、馬廄）改由獨立 Y 軸景深浮層呈現，底格只鋪純淨地磚
  if (theme === 'dawnlight' && DAWNLIGHT_LARGE_PROP_SPECS[cell.kind]) {
    const inPlaza = x >= 8 && x <= 23 && y >= 12 && y <= 16
    const ground: TileKind = isDawnlightGarden(x, y) ? 'grass' : inPlaza ? 'plaza' : 'cobble'
    return `url(${themedTile(ground)})`
  }
  // 晨光城小型室外道具（木貨箱、酒桶、花壇盆栽、寶箱、鐵藝圍欄、木招牌）直接使用高清像素素材疊加於對應地磚上
  if (theme === 'dawnlight') {
    const hdProp = dawnlightPropSpriteUrl(cell.kind, x, y, !!cell.done)
    if (hdProp) {
      const inPlaza = x >= 8 && x <= 23 && y >= 12 && y <= 16
      const ground: TileKind = isDawnlightGarden(x, y) ? 'grass' : inPlaza ? 'plaza' : 'cobble'
      return `url("${hdProp}"), url(${themedTile(ground)})`
    }
  }
  // 檢閱聖域中每隻世界 Boss 格子自動襯上該 Boss 對應的地貌底磚，一眼看清地貌與 Boss 對應關係！
  if (area.value.key === 'sm/sm_world_boss_gallery' && cell.kind === 'boss') {
    const wb = worldBossById(cell.group?.[0]?.[0])
    const bf = biomeFloorTile(wb?.biome)
    if (bf) return `url(${tileUrl(bf, x, y)})`
  }
  // 透明底疊加物件（木貨箱、盆栽、未開啟的寶箱）：疊在對應室內木地板／室外石板地板上，無縫貼合背景
  if (OVERLAY_TILES.has(cell.kind as TileKind) && !(cell.kind === 'chest' && cell.done)) {
    return `url(${themedTile(cell.kind as TileKind)}), url(${themedTile(baseFloorTile())})`
  }
  if (cell.kind === 'snow_tree') {
    return `url(${themedTile('snow_tree')}), url(${themedTile('snow')})`
  }
  // 城市馬廄與露天攤位優先繪製專屬像素精靈，其餘連體建築用 9-slice 建築圖塊
  if (cell.kind === 'stable' || cell.kind === 'stall') return `url(${themedTile(cell.kind)})`
  if (cell.bldg) {
    // 晨光城建築改由獨立整棟高清像素建築浮層渲染，底格保留純淨石板以杜絕非矩形裁切缺角與拉伸變形
    if (theme === 'dawnlight' && DAWNLIGHT_BUILDING_SPRITES[cell.bldg.id]) {
      return `url(${themedTile('cobble')})`
    }
    const facade = buildingTileUrl(cell.bldg.roof, cell.bldg.part, x, y, theme, cell.bldg.id === 'b_temple', cell.bldg.id)
    return theme === 'dawnlight' ? `url(${facade}), url(${themedTile('cobble')})` : `url(${facade})`
  }
  let t: TileKind
  if (cell.kind === 'water') t = 'water'
  else if (DIRECT_TILES.has(cell.kind as TileKind)) t = cell.kind as TileKind
  else if (cell.kind === 'wall') t = biomeWallTile(areaBiome()) ?? (kind === 'dungeon' ? 'wall_dungeon' : kind === 'wild' || kind === 'road' ? 'forest' : 'wall_town')
  else if ((cell.home || cell.kind === 'lot') && kind !== 'home') t = 'roof_blue'
  else if (isBuilding(cell)) t = ROOF[cell.doorKind ?? cell.kind] ?? (landmarkDef(cell.kind) ? 'roof_purple' : 'roof_brown')
  else if (cell.kind === 'yard' || cell.crop) t = 'grass'
  else if (area.value.indoor) t = cell.kind === 'tavern' ? 'counter' : baseFloorTile()
  else t = baseFloorTile()
  return `url(${themedTile(t)})`
}

function label(cell: Cell): string {
  if (questHere(cell)) return `${baseLabel(cell)}（有特殊任務的任務點）`
  return baseLabel(cell)
}
function baseLabel(cell: Cell): string {
  const fCell = cell.furniture
    ? cell
    : cell.furnitureAnchor
      ? cellAt(area.value, cell.furnitureAnchor.x, cell.furnitureAnchor.y)
      : undefined
  const activeCell = fCell?.furniture ? fCell : cell
  if (activeCell.crop && game.state) {
    const c = cropStatus(game.state, activeCell)
    return `${activeCell.furniture}：種著${activeCell.crop.seed}${c?.ready ? '，可以收成了' : `，還要 ${c?.hoursLeft ?? 0} 小時`}`
  }
  if (activeCell.aging && game.state) {
    const a = agingStatus(game.state, activeCell)
    return `${activeCell.furniture}：${activeCell.aging.item}${a?.ready ? '熟成好了' : `，還要 ${a?.hoursLeft ?? 0} 小時`}`
  }
  if (activeCell.furniture && activeCell.storage) {
    const n = storedItems(activeCell).length
    return `${activeCell.furniture}：${n ? `放了 ${n} 種東西` : ''}${n && storedMoney(activeCell) ? '、' : ''}${storedMoney(activeCell) ? `存了 ${formatMoney(storedMoney(activeCell))}` : ''}`
  }
  if (activeCell.furniture) {
    const { w, h } = furnitureFootprint(activeCell.furniture, activeCell.furnitureDir)
    const sizeNote = w > 1 || h > 1 ? `${w}×${h}・` : ''
    const canRot = furnitureAllowedDirs(activeCell.furniture).length > 1
    const dirNote = canRot
      ? `（${sizeNote}${furnitureDirLabel(activeCell.furniture, activeCell.furnitureDir)}・右鍵旋轉方向）`
      : sizeNote ? `（${w}×${h}）` : ''
    return `家具：${activeCell.furniture}${dirNote}`
  }
  if (cell.kind === 'bldg' && cell.bldg) return `${cell.bldg.name}${cell.bldg.hasDoor ? '（建築主體，請從正門進入）' : '（城中民宅建築）'}`
  if (cell.kind === 'stall') return '街邊露天集市小攤（請與攤位前的綠寶石駐守攤主對話交易）'
  if (cell.kind === 'stable') return '城市馬廄（城市機能框架）'
  if (cell.kind === 'well') return '街角石砌水井（走近或點擊可翻找）'
  if (cell.kind === 'cart') return '裝滿貨袋的木貨車（走近或點擊可翻找）'
  if (cell.kind === 'fence') return '中世紀石砌院牆'
  if (cell.kind === 'crate') return '加固木貨箱（走近或點擊可翻找）'
  if (cell.kind === 'plant') return '陶盆綠植花壇'
  if (cell.kind === 'board') return '冒險者公會委託公告欄（走近或點擊查看並接取委託）'
  if (cell.kind === 'archery_target') return '演武箭靶（紅白靶面上插著幾支訓練羽箭，還留著守軍操練的痕跡）'
  if (cell.kind === 'scarecrow') return '練武稻草人（木樁綁著乾草與破舊圓盾，上面滿是刀劍劈砍痕）'
  if (cell.kind === 'weapon_rack') return '灰石堡守軍武器架（架上整齊插著制式長劍、長弓與導魔法杖）'
  if (cell.kind === 'watch_tower') return '灰石堡東側守望石塔（厚重石磚高塔，塔底藏著通往地下地牢的暗道）'
  if (cell.kind === 'tower_door') return '守望塔地下拱門（推開這扇鐵釘厚木門便可沿石階深入灰石堡地下地牢）'
  if (cell.kind === 'cell_bars') return '生鏽的地牢鐵柵欄（隔開陰冷牢房，透過柵欄可看到裡頭的陳設與寶箱）'
  if (cell.kind === 'cell_gate') return '半敞開的牢房鐵柵門（可直接穿過進入牢房搜查寶箱）'
  if (cell.kind === 'torch_wall') return '地牢火把石壁（壁托上的火把正噼啪燃燒，照亮潮濕的地下石道）'
  if (cell.kind === 'chest' && !cell.done) return '鑲金寶箱（走近或點擊開啟，打開後消失）'
  if (cell.doorKind) return `${cell.name ?? cellName(cell.doorKind)}（正門：可直接在此快捷辦事，或按 E／點擊進入室內探索）`
  if (cell.dir) return ({ up: cell.name ? `上樓前往${cell.name}` : '往樓上', down: cell.name ? `下樓返回${cell.name}` : '往樓下', out: cell.name ? `離開室內（返回${cell.name}）` : '出門', in: cell.name ? `進入${cell.name}` : '進入室內' } as Record<string, string>)[cell.dir] ?? '出入口'
  if (cell.kind === 'bed') return '客房木床（站上來可在下方「休息」長休過夜）'
  if (cell.kind === 'counter') return '實木吧台'
  if (cell.kind === 'table') return '橡木酒桌與長凳（走近或點擊可翻找）'
  if (cell.kind === 'barrel') return '橡木酒桶（走近或點擊可翻找）'
  if (cell.kind === 'fireplace') return '燃燒著暖火的石砌壁爐'
  if (cell.kind === 'shelf') return '擺滿酒瓶與物品的木架（走近或點擊可翻找）'
  if (cell.kind === 'nightstand') return '點著蠟燭的床頭櫃（走近或點擊可翻找）'
  if (cell.kind === 'carpet') return '暖紅長地毯'
  if (cell.kind === 'rampart') return '厚重的石砌城牆'
  if (cell.kind === 'alley') return '暖石鵝卵石小巷'
  if (cell.kind === 'bridge') return '跨過晨曦溪的石木拱橋'
  if (cell.kind === 'plaza') return '日輪廣場花磚道'
  if (cell.kind === 'tree') return '枝繁葉茂的城中綠樹'
  if (cell.kind === 'fountain') return '雕花白石日輪噴泉'
  if (cell.kind === 'house') return '城中民宅'
  if (area.value.indoor && cell.kind === 'floor') return '室內木地板'
  if (cell.home) {
    const h = game.state ? homeById(game.state, cell.home) : undefined
    return h?.master ? `主人的家：${h.name}` : `你的房子：${h?.name ?? ''}`
  }
  if (isFreeWorld.value && (cell.kind === 'encounter' || cell.kind === 'elite')) {
    return area.value.kind === 'dungeon' || area.value.kind === 'side' ? '地牢石地' : '野外空地'
  }
  if (cell.skirmish?.allies.length && !cell.done) {
    const names = cell.skirmish.allies
      .map((id) => game.state?.npcs?.[id]?.name)
      .filter(Boolean)
      .join('、')
    const left = game.state ? skirmishHoursLeft(game.state, cell.skirmish) : 0
    const leftTxt = left > 0 ? `・剩餘約 ${Math.max(1, Math.ceil(left))} 小時，逾期將自動結束` : ''
    return `⚔ 冒險者激戰中${names ? `（${names}）` : ''}${leftTxt} — 走過去支援可開啟合戰並獲得獎勵與好感度！`
  }
  if (cell.kind === 'boss' && cell.name) {
    const wb = worldBossAt(area.value.key, pos.value.x, pos.value.y)
    return cell.done ? `${cell.name}（已永久討伐）` : (wb ? `👑 世界 Boss：${wb.name}（高難度，建議與周邊冒險者聯手討伐）` : cell.name)
  }
  if (cell.kind === 'lot') return cell.bldg ? `待售的房子：${cell.bldg.name}（走上正門可查看售價並買下）` : '待售的房子（走上來可查看售價並買下）'
  if (cell.kind === 'manor') return '民宅（大門緊閉，不能進入）'
  if (cell.kind === 'trap' && !cell.done) return '道路'
  if (cell.kind === 'trap') return '已觸發的陷阱'
  if (cell.kind === 'quest' && cell.storyNode) return '特殊任務的任務點'
  if (cell.town) return `${cell.kind === 'arrive' ? '目的地' : cell.kind === 'waypoint' ? '途經' : '出發'}：${locationById(cell.town).name}`
  if (cell.kind === 'event') return cell.done ? '走過的路' : ({ special: '特殊事件', master: '主人的事件', advanced: '高階事件' } as Record<string, string>)[cell.event?.tier ?? ''] ?? '事件'
  if (cell.kind === 'road') return cell.road?.paid ? '走過的路' : '路'
  return cellName(cell.kind) + (cell.done ? '（已清除）' : '') + (cell.item && !cell.done ? `：${cell.item}` : '')
}

// ---- 居中像素小人：依性別、大人/小孩、特殊人物/商人/冒險者/普通人分組 ----
interface CellSprite {
  info: NpcSpriteInfo
  url: string
  count: number
  quest: boolean
  hostile: boolean
}

const assemblyGuide = computed(() => game.state ? deprivedAssemblyGuide(game.state) : null)
const assemblyGuard = computed(() => game.state ? npcRecord(game.state, 'npc_keep_guard_d') : undefined)
const assemblyGuardUrl = computed(() => assemblyGuard.value ? npcCharSpriteUrl(assemblyGuard.value, { outfitContext: { state: game.state, area: area.value } }, 'walk_up') : '')

const people = computed(() => {
  const map = new Map<string, PresentNpc[]>()
  for (const p of game.hereBase) {
    if (assemblyGuide.value && p.rec.id === 'npc_keep_guard_d') continue
    const k = `${p.x},${p.y}`
    const list = map.get(k)
    if (list) list.push(p)
    else map.set(k, [p])
  }
  return map
})

function spriteFor(p: PresentNpc): NpcSpriteInfo {
  return classifyNpcSprite(p.rec, {
    staff: p.staff,
    hasQuest: marks.value.npcs.has(p.rec.id),
    outfitContext: { state: game.state, area: area.value },
  })
}

function peopleTitle(list: PresentNpc[]): string {
  return list.map((p) => {
    const info = spriteFor(p)
    const quest = marks.value.npcs.has(p.rec.id) ? '・有任務' : ''
    return `${p.rec.name}（${info.label}${quest}）`
  }).join('、')
}

function cellSprite(list: PresentNpc[]): CellSprite | null {
  if (!list.length) return null
  const classified = list.map((p) => ({ p, info: spriteFor(p) }))
  classified.sort((a, b) => b.info.priority - a.info.priority || a.p.rec.name.localeCompare(b.p.rec.name))
  const lead = classified[0]!
  return {
    info: lead.info,
    url: npcCharSpriteUrl(
      lead.p.rec,
      { staff: lead.p.staff, hasQuest: marks.value.npcs.has(lead.p.rec.id), outfitContext: { state: game.state, area: area.value } },
      'idle_down',
    ),
    count: list.length,
    quest: list.some((p) => marks.value.npcs.has(p.rec.id)),
    hostile: list.some((p) => isHostile(game.state!, p.rec)),
  }
}

const partyCtrl = usePartyControl()
const inCampArea = computed(() => isCampAreaKey(area.value.key))
const mapPartyVisuals = computed(() =>
  extractPartyVisualMembers(game.state?.party, {
    leaderId: inCampArea.value ? null : partyCtrl.leaderId,
    followEnabled: inCampArea.value ? false : partyCtrl.followEnabled,
    outfitContext: { state: game.state, area: area.value },
  }),
)
const activeLeaderVisual = computed(() => mapPartyVisuals.value[0] ?? null)
const followerVisuals = computed(() =>
  !inCampArea.value && partyCtrl.followEnabled ? mapPartyVisuals.value.slice(1, 1 + MAX_LOCAL_FOLLOWERS) : [],
)
const pcFacing = ref<HeroDirection>('down')
const pcSpriteId = computed(() => activeLeaderVisual.value?.spriteId ?? 'hero')
watch(
  () => mapPartyVisuals.value.map((m) => m.spriteId).join(','),
  () => {
    for (const m of mapPartyVisuals.value) preloadCharSpriteSet(m.spriteId)
  },
  { immediate: true },
)
const pcUrl = computed(() => charSpriteUrl(pcSpriteId.value, heroMapPose(pcFacing.value, walking.value)))
const legendItems = computed(() => SPRITE_LEGEND.map((x) => ({ ...x, url: npcSpriteUrl(x.key) })))

// 地標內部有場景的格子（例如咖啡廳的小房間）：畫一顆心
const spots = computed(() => sceneSpots(game.state!))

interface DawnlightBuildingOverlay {
  id: string
  name: string
  src: string
  left: number
  top: number
  width: number
  height: number
  zIndex: number
  doorX?: number
  doorY?: number
  quest?: boolean
}

interface DawnlightPropOverlay {
  key: string
  src: string
  left: number
  top: number
  width: number
  height: number
  zIndex: number
}

/** 整棟高清像素建築全圖靜態浮層（僅在區域、迷霧或任務標記變動時重算一次，走路跨格零全圖掃描） */
const areaBuildingOverlaysAll = computed<DawnlightBuildingOverlay[]>(() => {
  const a = area.value
  const isDawn = a.key === 'dawnlight/gate'
  const isRiver = isRivervaleOutdoorArea(a.key)
  const isSoriel = isSorielOutdoorArea(a.key)
  const isSilvermoon = isSilvermoonOutdoorArea(a.key)
  const isAlbena = isAlbenaOutdoorArea(a.key)
  const isTidehaven = isTidehavenOutdoorArea(a.key)
  const isCoastFerry = isCoastFerryOutdoorArea(a.key)
  const isCoralBay = isCoralBayOutdoorArea(a.key)
  const isRhineburg = isRhineburgOutdoorArea(a.key)
  if (!isDawn && !isRiver && !isSoriel && !isSilvermoon && !isAlbena && !isTidehaven && !isCoastFerry && !isCoralBay && !isRhineburg) return []
  const spriteTable = isRhineburg
    ? RHINEBURG_BUILDING_SPRITES
    : isCoralBay
      ? CORAL_BAY_BUILDING_SPRITES
      : isCoastFerry
        ? COAST_FERRY_BUILDING_SPRITES
        : isTidehaven
          ? TIDEHAVEN_BUILDING_SPRITES
          : isAlbena ? ALBENA_BUILDING_SPRITES : isSilvermoon ? SILVERMOON_BUILDING_SPRITES : isSoriel ? SORIEL_BUILDING_SPRITES : isRiver ? RIVERVALE_BUILDING_SPRITES : DAWNLIGHT_BUILDING_SPRITES
  const anchorOf = isRhineburg
    ? rhineburgSpriteDoorAnchor
    : isCoralBay
      ? coralBaySpriteDoorAnchor
      : isCoastFerry
        ? coastFerrySpriteDoorAnchor
        : isTidehaven
          ? tidehavenSpriteDoorAnchor
          : isAlbena ? albenaSpriteDoorAnchor : isSilvermoon ? silvermoonSpriteDoorAnchor : isSoriel ? sorielSpriteDoorAnchor : isRiver ? rivervaleSpriteDoorAnchor : dawnlightSpriteDoorAnchor
  const map = new Map<string, {
    name: string
    minX: number; minY: number; maxX: number; maxY: number
    seen: boolean
    doorX?: number; doorY?: number
    quest: boolean
  }>()
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const cell = cellAt(a, x, y)
      const b = cell?.bldg
      if (!cell || !b || !spriteTable[b.id]) continue
      const revealed = isRevealed(a, x, y)
      const isDoor = !!cell.doorKind || cell.kind === 'lot' || !!cell.home || cell.kind === 'manor' || cell.kind === 'stable'
      const hasQ = questHere(cell)
      const cur = map.get(b.id)
      if (cur) {
        cur.minX = Math.min(cur.minX, x); cur.minY = Math.min(cur.minY, y)
        cur.maxX = Math.max(cur.maxX, x); cur.maxY = Math.max(cur.maxY, y)
        cur.seen ||= revealed
        cur.quest ||= hasQ
        if (isDoor) { cur.doorX = x; cur.doorY = y }
      } else {
        map.set(b.id, {
          name: b.name,
          minX: x, minY: y, maxX: x, maxY: y,
          seen: revealed,
          doorX: isDoor ? x : undefined,
          doorY: isDoor ? y : undefined,
          quest: hasQ,
        })
      }
    }
  }
  const out: DawnlightBuildingOverlay[] = []
  const free = isFreeWorld.value
  for (const [id, b] of map.entries()) {
    if (!b.seen) continue
    const w = b.maxX - b.minX + 1
    const h = b.maxY - b.minY + 1
    // 檢查北側緊鄰一列是否有其他建築或門格：若有則嚴控探出高度避免遮擋北鄰正門
    let blockedNorth = false
    if (b.minY > 0) {
      for (let x = b.minX; x <= b.maxX; x++) {
        const nc = cellAt(a, x, b.minY - 1)
        if (nc?.bldg || nc?.doorKind) { blockedNorth = true; break }
      }
    }
    let blockedWest = false
    let blockedEast = false
    for (let y = b.minY; y <= b.maxY; y++) {
      if (b.minX > 0 && cellAt(a, b.minX - 1, y)?.bldg) blockedWest = true
      if (b.maxX + 1 < a.width && cellAt(a, b.maxX + 1, y)?.bldg) blockedEast = true
    }
    const isShip = (isTidehaven || isCoastFerry || isCoralBay) && id.startsWith('b_ship_')
    const isCathedral = (isSoriel && id === 'b_sanctum_c')
      || (isSilvermoon && id === 'b_palace_main')
      || (isAlbena && (id === 'b_river_windoath' || id === 'b_market_dice'))
      || (isTidehaven && (id === 'b_docks_lighthouse' || id === 'b_palace_main' || id === 'b_lower_pearl_bath'))
      || (isCoastFerry && id === 'b_ferry_lighthouse')
      || (isCoralBay && id === 'b_town_c')
    const padL = isShip ? 0.36 : (blockedWest ? 0 : 0.08)
    const padR = isShip ? 0.36 : (blockedEast ? 0 : 0.08)
    const overhang = isShip
      ? (isTidehaven ? 1.15 : 0.85)
      : (blockedNorth ? 0.08 : (isCathedral ? 0.92 : (h <= 1 ? 0.72 : ((isSoriel || isSilvermoon || isAlbena || isTidehaven || isCoastFerry || isCoralBay) && h <= 2 ? 0.55 : 0.42))))
    const footDrop = 0.06
    const box = { left: b.minX - padL, top: b.minY - overhang, width: w + padL + padR, height: h + overhang + footDrop }
    const anchor = anchorOf(id)
    const aligned = anchor && b.doorX != null && b.doorY != null
      ? alignSpriteToDoor(box, b.doorX, b.doorY, anchor)
      : box
    out.push({
      id,
      name: b.name,
      src: spriteTable[id]!,
      ...aligned,
      zIndex: free ? 18 + b.maxY * 10 : 10,
      doorX: b.doorX,
      doorY: b.doorY,
      quest: b.quest,
    })
  }
  return out
})

/** 視口裁剪後的建築浮層：配合 2 格視口滯回採 ±5 格預掛緩衝，大城走路零黑邊、DOM 切換頻率驟降 */
const dawnlightBuildingOverlays = computed<DawnlightBuildingOverlay[]>(() => {
  const all = areaBuildingOverlaysAll.value
  if (!all.length || !scrolling.value) return all
  const v = view.value
  const pad = isFreeWorld.value ? 5 : 3
  const minX = v.x - pad
  const maxX = v.x + v.w + pad
  const minY = v.y - pad
  const maxY = v.y + v.h + pad
  return all.filter((b) => (b.left + b.width) >= minX && b.left <= maxX && (b.top + b.height) >= minY && b.top <= maxY)
})

/** 大型室外景觀道具全圖靜態浮層（切區時算一次，走路零重掃） */
const areaPropOverlaysAll = computed<DawnlightPropOverlay[]>(() => {
  const a = area.value
  const isDawn = a.key === 'dawnlight/gate'
  const isRiver = isRivervaleOutdoorArea(a.key)
  const isSoriel = isSorielOutdoorArea(a.key)
  const isSilvermoon = isSilvermoonOutdoorArea(a.key)
  const isAlbena = isAlbenaOutdoorArea(a.key)
  const isTidehaven = isTidehavenOutdoorArea(a.key)
  const isCoastFerry = isCoastFerryOutdoorArea(a.key)
  const isCoralBay = isCoralBayOutdoorArea(a.key)
  const isRhineburg = isRhineburgOutdoorArea(a.key)
  if (!isDawn && !isRiver && !isSoriel && !isSilvermoon && !isAlbena && !isTidehaven && !isCoastFerry && !isCoralBay && !isRhineburg) return []
  const largeSpecs = isRhineburg
    ? RHINEBURG_LARGE_PROP_SPECS
    : isCoralBay
      ? CORAL_BAY_LARGE_PROP_SPECS
      : isCoastFerry
        ? COAST_FERRY_LARGE_PROP_SPECS
        : isTidehaven
          ? TIDEHAVEN_LARGE_PROP_SPECS
          : isAlbena ? ALBENA_LARGE_PROP_SPECS : isSilvermoon ? SILVERMOON_LARGE_PROP_SPECS : isSoriel ? SORIEL_LARGE_PROP_SPECS : isRiver ? RIVERVALE_LARGE_PROP_SPECS : DAWNLIGHT_LARGE_PROP_SPECS
  const propUrlOf = (kind: string, x: number, y: number, done: boolean) =>
    isRhineburg
      ? rhineburgPropSpriteUrl(kind, x, y)
      : isCoralBay
        ? coralBayPropSpriteUrl(kind, x, y)
        : isCoastFerry
          ? coastFerryPropSpriteUrl(kind, x, y)
          : isTidehaven
            ? tidehavenPropSpriteUrl(kind, x, y)
            : isAlbena
              ? albenaPropSpriteUrl(kind, x, y)
              : isSilvermoon
                ? silvermoonPropSpriteUrl(kind, x, y, a.key)
                : isSoriel ? sorielPropSpriteUrl(kind, x, y) : isRiver ? rivervalePropSpriteUrl(kind, x, y) : dawnlightPropSpriteUrl(kind, x, y, done)
  const out: DawnlightPropOverlay[] = []
  const free = isFreeWorld.value
  const visitedFountain = new Set<string>()
  const visitedGate = new Set<string>()
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (!isRevealed(a, x, y)) continue
      const cell = cellAt(a, x, y)
      if (!cell || cell.bldg) continue
      // 連續相鄰的噴泉／月輝之母聖樹格合併成一座大景觀，避免雙格重影
      if (cell.kind === 'fountain') {
        const key = `${x},${y}`
        if (visitedFountain.has(key)) continue
        let spanW = 1
        while (x + spanW < a.width && cellAt(a, x + spanW, y)?.kind === 'fountain' && isRevealed(a, x + spanW, y)) {
          visitedFountain.add(`${x + spanW},${y}`)
          spanW++
        }
        visitedFountain.add(key)
        const src = propUrlOf('fountain', x, y, false)
        if (!src) continue
        const isMotherTree = a.key === 'silvermoon/noble' && spanW >= 2
        const wScale = isMotherTree ? 3.55 : (spanW >= 2 ? spanW + 0.28 : 1.48)
        const hScale = isMotherTree ? 3.55 : (spanW >= 2 ? 1.92 : 1.48)
        const footDrop = isMotherTree ? 0.34 : (spanW >= 2 ? 0.36 : 0.12)
        out.push({
          key: `dp-fountain-${x}-${y}`,
          src,
          left: x + (spanW - wScale) / 2,
          top: y + 1 + footDrop - hScale,
          width: wScale,
          height: hScale,
          zIndex: free ? 18 + y * 10 : 10,
        })
        continue
      }
      // 銀月城與阿爾貝納南門 E（雙格相鄰）合併成一座跨道大拱門，避免重影
      if ((isSilvermoon || isAlbena) && cell.kind === 'gate') {
        const key = `${x},${y}`
        if (visitedGate.has(key)) continue
        let spanW = 1
        while (x + spanW < a.width && cellAt(a, x + spanW, y)?.kind === 'gate' && isRevealed(a, x + spanW, y)) {
          visitedGate.add(`${x + spanW},${y}`)
          spanW++
        }
        visitedGate.add(key)
        const src = propUrlOf('gate', x, y, false)
        const spec = largeSpecs.gate
        if (!src || !spec) continue
        out.push({
          key: `dp-gate-${x}-${y}`,
          src,
          left: x + (spanW - spec.wScale) / 2,
          top: y + 1 + spec.footDrop - spec.hScale,
          width: spec.wScale,
          height: spec.hScale,
          zIndex: free ? 18 + y * 10 : 10,
        })
        continue
      }
      const spec = largeSpecs[cell.kind]
      if (!spec) continue
      // 萊茵堡：廣場中央檢閱台基座的 battlement 留給 parade_dais 大道具呈現，不疊畫稜堡箭塔
      if (isRhineburg && cell.kind === 'battlement') {
        const onPerimeter = x <= 2 || x >= a.width - 3 || y <= 2 || y >= a.height - 3
        const onBarbican = a.key === 'rhineburg/gate' && y >= 22
        if (!onPerimeter && !onBarbican) continue
      }
      const src = propUrlOf(cell.kind, x, y, !!cell.done)
      if (!src) continue
      // 索里耶爾南城門跨立在雙車道（x 與 x+1）正中央
      const centerOffset = isSoriel && cell.kind === 'gate' ? 1 : 0.5
      out.push({
        key: `dp-${x}-${y}`,
        src,
        left: x + centerOffset - spec.wScale / 2,
        top: y + 1 + spec.footDrop - spec.hScale,
        width: spec.wScale,
        height: spec.hScale,
        zIndex: free ? 18 + y * 10 : 10,
      })
    }
  }
  // 萊茵堡專屬軍事大型景物（甕城門樓、雙頭鷹檢閱台、演武木樁、箭靶、武器架、戰旗、烈焰火盆、暗渠鐵柵）
  if (isRhineburg) {
    for (const mp of rhineburgCustomMilitaryProps(a.key)) {
      const cx = Math.max(0, Math.min(a.width - 1, Math.floor(mp.left + mp.width / 2)))
      const cy = Math.max(0, Math.min(a.height - 1, Math.floor(mp.top + mp.height / 2)))
      if (!isRevealed(a, cx, cy)) continue
      const footY = mp.top + mp.height
      out.push({
        key: mp.key,
        src: mp.src,
        left: mp.left,
        top: mp.top,
        width: mp.width,
        height: mp.height,
        zIndex: free ? Math.round(18 + footY * 10 + mp.zBias) : 10,
      })
    }
  }
  return out
})

/** 視口裁剪後的大型景觀道具浮層：配合 2 格視口滯回預掛 ±4.5 格，大城走路順滑不閃現 */
const dawnlightPropOverlays = computed<DawnlightPropOverlay[]>(() => {
  const all = areaPropOverlaysAll.value
  if (!all.length || !scrolling.value) return all
  const v = view.value
  const pad = isFreeWorld.value ? 4.5 : 2.5
  const minX = v.x - pad
  const maxX = v.x + v.w + pad
  const minY = v.y - pad
  const maxY = v.y + v.h + pad
  return all.filter((p) => (p.left + p.width) >= minX && p.left <= maxX && (p.top + p.height) >= minY && p.top <= maxY)
})

function smallPropBackground(cell: Cell, x: number, y: number) {
  const isDawn = area.value.key === 'dawnlight/gate'
  const isRiver = isRivervaleOutdoorArea(area.value.key)
  const isSoriel = isSorielOutdoorArea(area.value.key)
  const isSilvermoon = isSilvermoonOutdoorArea(area.value.key)
  const isAlbena = isAlbenaOutdoorArea(area.value.key)
  const isTidehaven = isTidehavenOutdoorArea(area.value.key)
  const isCoastFerry = isCoastFerryOutdoorArea(area.value.key)
  const isCoralBay = isCoralBayOutdoorArea(area.value.key)
  const isRhineburg = isRhineburgOutdoorArea(area.value.key)
  if ((!isDawn && !isRiver && !isSoriel && !isSilvermoon && !isAlbena && !isTidehaven && !isCoastFerry && !isCoralBay && !isRhineburg) || cell.bldg) return undefined
  const largeSpecs = isRhineburg
    ? RHINEBURG_LARGE_PROP_SPECS
    : isCoralBay
      ? CORAL_BAY_LARGE_PROP_SPECS
      : isCoastFerry
        ? COAST_FERRY_LARGE_PROP_SPECS
        : isTidehaven
          ? TIDEHAVEN_LARGE_PROP_SPECS
          : isAlbena ? ALBENA_LARGE_PROP_SPECS : isSilvermoon ? SILVERMOON_LARGE_PROP_SPECS : isSoriel ? SORIEL_LARGE_PROP_SPECS : isRiver ? RIVERVALE_LARGE_PROP_SPECS : DAWNLIGHT_LARGE_PROP_SPECS
  if (largeSpecs[cell.kind]) return undefined
  const hdProp = isRhineburg
    ? rhineburgPropSpriteUrl(cell.kind, x, y)
    : isCoralBay
      ? coralBayPropSpriteUrl(cell.kind, x, y)
      : isCoastFerry
        ? coastFerryPropSpriteUrl(cell.kind, x, y)
        : isTidehaven
          ? tidehavenPropSpriteUrl(cell.kind, x, y)
          : isAlbena
            ? albenaPropSpriteUrl(cell.kind, x, y)
            : isSilvermoon
              ? silvermoonPropSpriteUrl(cell.kind, x, y, area.value.key)
              : isSoriel
                ? sorielPropSpriteUrl(cell.kind, x, y)
                : isRiver ? rivervalePropSpriteUrl(cell.kind, x, y) : dawnlightPropSpriteUrl(cell.kind, x, y, !!cell.done)
  if (!hdProp) return undefined
  const scale = cell.kind === 'fence' ? '100% 82%' : cell.kind === 'plant' ? '92% 76%' : '86% 86%'
  return {
    size: `${scale}, 100% 100%`,
    position: 'center 82%, center center',
    repeat: 'no-repeat, no-repeat',
  }
}

const rows = computed(() => {
  // Keep a small keyed tile buffer around the camera. World-space tile anchors let
  // existing cells glide with the map while keeping each walking update inexpensive.
  const a = area.value
  const v = scrolling.value ? view.value : { x: 0, y: 0, w: a.width, h: a.height }
  const margin = scrolling.value ? (isFreeWorld.value ? 4 : 2) : 0
  const startX = Math.max(0, Math.floor(v.x) - margin)
  const startY = Math.max(0, Math.floor(v.y) - margin)
  const endX = Math.min(a.width, Math.ceil(v.x + v.w) + margin)
  const endY = Math.min(a.height, Math.ceil(v.y + v.h) + margin)
  // 自由漫遊正常視口由 live-npc 浮動層渲染人物，地格層不必綁定 people.value，避免 NPC 一動就整張地形重繪
  const needCellPeople = !isFreeWorld.value || overview.value
  const peopleMap = needCellPeople ? people.value : null
  // 自由大世界（非 road）的格子模板不依賴 pos.value 畫 here/step/walk；避免主角每跨一格就重算整張 200 格地形陣列造成手機掉幀！
  const trackCellPos = !isFreeWorld.value || a.kind === 'road'
  const curPos = trackCellPos ? pos.value : { x: -999, y: -999 }
  const inCombat = !!game.state?.combat
  const flags = game.state?.flags
  const spotMap = spots.value
  const ptrKey = pointerCellKey.value
  return Array.from({ length: Math.max(0, endY - startY) }, (_, ry) => {
    const y = startY + ry
    return Array.from({ length: Math.max(0, endX - startX) }, (_, rx) => {
      const x = startX + rx
      const cell = cellAt(a, x, y) ?? ({ kind: 'floor' } as Cell)
      const seen = isRevealed(a, x, y)
      const here = trackCellPos && curPos.x === x && curPos.y === y
      const adjacent = trackCellPos && Math.abs(curPos.x - x) + Math.abs(curPos.y - y) === 1
      // 場所互動可及範圍：以主角所在格為中心外擴一圈（切比雪夫距離 2 格，含斜向），
      // 讓玩家不必貼著門板也能點告示板／寶箱／可搜索道具
      const near = trackCellPos ? Math.max(Math.abs(curPos.x - x), Math.abs(curPos.y - y)) <= 2 : true
      const blocked = BLOCKED.has(cell.kind)
      const who = seen && peopleMap ? peopleMap.get(`${x},${y}`) ?? [] : []
      const sprite = seen && who.length ? cellSprite(who) : null
      const canWalk = trackCellPos && !adjacent && !here && seen && !blocked && a.kind !== 'road'
      const adjOne = trackCellPos ? Math.max(Math.abs(curPos.x - x), Math.abs(curPos.y - y)) <= 1 : true
      const canEnter = adjOne && (cell.kind === 'link' || cell.kind === 'stairs_down' || cell.kind === 'stairs_up') && !inCombat
      const canOpenBoard = !inCombat && near && seen && cell.kind === 'board'
      const canOpenChest = !inCombat && near && seen && cell.kind === 'chest' && !cell.done && !cell.lock && !cell.mimic
      const propFlag = `searched:${a.key}:${x},${y}`
      const canSearchProp = !inCombat && near && seen && SEARCHABLE_PROPS.has(cell.kind) && !flags?.[propFlag]
      const canInteract = canOpenBoard || canOpenChest || canSearchProp
      const wb = cell.kind === 'boss'
        ? (worldBossAt(a.key, x, y) ?? worldBossById(cell.group?.[0]?.[0]))
        : undefined
      const wbIcon = wb && !cell.done ? builtinMonsterIcon(wb.id) : undefined
      const wbLv = wb ? (enemies[wb.id]?.level ?? 14) : 14
      const wbTip = wb
        ? (cell.done
          ? `👑 世界 Boss：${wb.name}（已永久討伐，不再刷新）`
          : `👑 世界 Boss：${wb.name}（Lv.${wbLv}・${wb.biomeLabel}・點擊或踏入直接檢閱戰場與開戰！）`)
        : undefined
      const bgKey = `${a.key}:${x},${y}:${cell.kind}:${cell.doorKind ?? ''}:${cell.bldg?.id ?? ''}:${cell.done ? 1 : 0}:${seen ? 1 : 0}:${cell.crop ? 1 : 0}:${cell.home ?? ''}`
      let cachedBg = tileVisualCache.get(bgKey)
      if (!cachedBg) {
        const bg = tile(cell, seen, x, y)
        const propBg = seen ? smallPropBackground(cell, x, y) : undefined
        cachedBg = { bg, size: propBg?.size, position: propBg?.position, repeat: propBg?.repeat }
        tileVisualCache.set(bgKey, cachedBg)
      }
      const hideDoorIcon = (
        (area.value.key === 'dawnlight/gate' && !!cell.bldg && !!DAWNLIGHT_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isRivervaleOutdoorArea(area.value.key) && !!cell.bldg && !!RIVERVALE_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isSorielOutdoorArea(area.value.key) && !!cell.bldg && !!SORIEL_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isSilvermoonOutdoorArea(area.value.key) && !!cell.bldg && !!SILVERMOON_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isAlbenaOutdoorArea(area.value.key) && !!cell.bldg && !!ALBENA_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isTidehavenOutdoorArea(area.value.key) && !!cell.bldg && !!TIDEHAVEN_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isCoastFerryOutdoorArea(area.value.key) && !!cell.bldg && !!COAST_FERRY_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isCoralBayOutdoorArea(area.value.key) && !!cell.bldg && !!CORAL_BAY_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
        || (isRhineburgOutdoorArea(area.value.key) && !!cell.bldg && !!RHINEBURG_BUILDING_SPRITES[cell.bldg.id] && cell.kind !== 'lot')
      ) && !questHere(cell)
      const portal = seen ? portalBadgeForCell(cell, x, y) : null
      // 野外／地下城／特殊地圖的特殊任務點即使尚未探索也透顯金色星標與菱形水晶，避免大圖迷霧中完全找不到目標
      const storyBeacon = !seen && !cell.done && cell.kind === 'quest' && !!cell.storyNode
      const questPlumbob = seen ? cellHasQuestPlumbob(cell, x, y) : storyBeacon
      // 追蹤中的委託／任務目標格：長休營房與迷霧中目標都在這裡補上黃寶石
      const pointerCell = !!ptrKey && ptrKey === `${x},${y}`
      const spot = spotMap.get(`${x},${y}`)
      const title = seen
        ? (wbTip ?? spot ?? label(cell)) + (who.length ? `\n人：${peopleTitle(who)}` : '')
        : (storyBeacon || pointerCell ? '特殊任務的任務點（未探索區域）' : '未探索')
      const style = { backgroundImage: cachedBg.bg, backgroundSize: cachedBg.size, backgroundPosition: cachedBg.position, backgroundRepeat: cachedBg.repeat, '--cell-x': x, '--cell-y': y }
      return { x, y, cell, seen, here, who, sprite, wbIcon, wbTip, portal, storyBeacon, questPlumbob, pointerCell, style, hideDoorIcon, spot, title, canStep: adjacent && (!seen || !blocked), canWalk, canEnter, canInteract, canOpenBoard, canOpenChest, canSearchProp }
    })
  })
})

const tileVisualCache = new Map<string, { bg: string; size?: string; position?: string; repeat?: string }>()
watch(() => area.value.key, () => { tileVisualCache.clear() })

/**
 * 建築名牌：多格連體建築只用一個標籤，掛在屋頂最上面那一行的正中，再往上抬一點；
 * 跟著地圖縮放（字級吃 --cell），關掉設定就不渲染。
 */
const buildingLabels = computed(() => {
  // 預設顯示：只有明確關掉才不掛（舊存檔沒有這個欄位）
  if (settings.buildingNames === false) return []
  const a = area.value
  const groups = new Map<string, { name: string; minY: number; xs: number[] }>()
  // rows 已經按鏡頭裁過（含 4 格緩衝）；這裡再切一次到視口內，
  // 否則緩衝區的建築名牌會被視口的 overflow:hidden 切掉半截字
  const v = scrolling.value ? view.value : null
  const inView = (x: number, y: number) => !v || v.w <= 0 || (x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h)
  for (const row of rows.value) {
    for (const c of row) {
      const b = c.cell?.bldg
      if (!b?.name || !c.seen || !inView(c.x, c.y)) continue
      let g = groups.get(b.id)
      if (!g) {
        g = { name: b.name, minY: c.y, xs: [c.x] }
        groups.set(b.id, g)
        continue
      }
      if (c.y < g.minY) {
        g.minY = c.y
        g.xs = [c.x]
      } else if (c.y === g.minY) {
        g.xs.push(c.x)
      }
    }
  }
  const labels: { id: string; name: string; align: 'left' | 'center' | 'right'; inTop: boolean; left: number; top: number }[] = []
  // 名牌最寬約 5 格：靠視口邊緣的改成左／右緣對齊，往內展開就不會被切掉半個字
  const halfW = 2.5
  for (const [id, g] of groups) {
    const cx = g.xs.reduce((s, v2) => s + v2, 0) / g.xs.length + 0.5
    const rel = cx / a.width
    const nearLeft = v && v.w > 0 ? cx - v.x < halfW : rel < 0.06
    const nearRight = v && v.w > 0 ? v.x + v.w - cx < halfW : rel > 0.94
    labels.push({
      id,
      name: g.name,
      align: nearLeft ? 'left' : nearRight ? 'right' : 'center',
      // 最上面那一行屋頂的，名牌往下擺，不然會飛出地圖上緣
      inTop: g.minY === 0,
      left: rel * 100,
      top: (g.minY / a.height) * 100,
    })
  }
  return labels
})

const mapViewStyle = computed(() => {
  const a = area.value
  const vw = scrolling.value ? Math.min(VIEW_W, a.width) : a.width
  const vh = scrolling.value ? Math.min(activeViewH.value, a.height) : a.height
  return {
    '--view-w': String(vw),
    '--view-h': String(vh),
    '--cols': String(a.width),
    '--map-rows': String(a.height),
    ...(mapMaxHeightPx.value > 0 ? { '--map-max-h': `${mapMaxHeightPx.value}px` } : {}),
  }
})
const walking = ref(false)
let walkTimer: ReturnType<typeof setTimeout> | undefined

// ---- 連續自由移動狀態（點擊直達平滑路徑＋按住 8 向鍵盤滑行＋NPC 自主漫步實時仿真） ----
const mapEl = ref<HTMLElement | null>(null)
const pcPath = ref<Vec2[]>([])
/** 點遠處可互動目標後記下的意圖：自動尋路停步時補做一次互動（開箱／告示板／搜物資） */
const pendingInteract = ref<{ x: number; y: number } | null>(null)
const clickBeacon = ref<{ x: number; y: number; key: number } | null>(null)
let beaconSeq = 0
let beaconTimer: ReturnType<typeof setTimeout> | undefined
let distAccum = 0
let freeSyncing = false
const PC_SPEED = 5.2 // 格／秒，手感輕快流暢

interface LiveNpcView {
  id: string
  name: string
  label: string
  fx: number
  fy: number
  url: string
  walking: boolean
  fighting: boolean
  fleeing: boolean
  inSquad: boolean
  quest: boolean
  commissionBadge: CommissionBadge
  stationed: boolean
  working: boolean
  hostile: boolean
  focused: boolean
  talking: boolean
  bubble: string | null
  zIndex: number
}

interface LiveMonsterView {
  id: string
  cellX: number
  cellY: number
  tier: MonsterTier
  name: string
  title: string
  count: number
  pixelSpriteUrl?: string
  img?: string
  svgPath?: string
  svgColor?: string
  fx: number
  fy: number
  facingLeft: boolean
  moving: boolean
  fighting: boolean
  canAssist: boolean
  maxLevel: number
  allyMaxLevel: number
  stationary: boolean
  engagedNames: string
  questTarget: boolean
  zIndex: number
}

interface OverviewMonsterPin {
  id: string
  x: number
  y: number
  tier: MonsterTier
  name: string
  questTarget: boolean
}

let npcAgents = new Map<string, NpcSimAgent>()
let monsterAgents = new Map<string, MonsterSimAgent>()
let lastAuthPos = new Map<string, string>()
let authGoals = new Map<string, { x: number; y: number; path: Vec2[]; arrivedAt?: number; paceSpeed?: number; curSpeed?: number }>()
let lastAuthRoutePoints = new Map<string, readonly Vec2[]>()
let lastAuthSyncClockKey = ''
let lastAuthSyncMs = 0
let authSyncIntervalSec = 1.0
let pendingAuthRepath = false
const npcEls = new Map<string, HTMLElement>()
const monsterEls = new Map<string, HTMLElement>()
const followerEls = new Map<string, HTMLElement>()
let lastNpcViewSig = ''
let lastMonsterViewSig = ''
const liveNpcs = ref<LiveNpcView[]>([])
const liveMonsters = ref<LiveMonsterView[]>([])
const overviewMonsters = ref<OverviewMonsterPin[]>([])

const elPosCache = new WeakMap<HTMLElement, { tf: string; z: string }>()

function writeCachedElPos(el: HTMLElement, tf: string, z: string) {
  const prev = elPosCache.get(el)
  if (prev && prev.tf === tf && prev.z === z) return
  if (!prev || prev.tf !== tf) el.style.transform = tf
  if (!prev || prev.z !== z) el.style.zIndex = z
  if (prev) {
    prev.tf = tf
    prev.z = z
  } else {
    elPosCache.set(el, { tf, z })
  }
}

function writeNpcElPos(el: HTMLElement, id: string, a: NpcSimAgent) {
  const tf = formatCellTranslate(a.fx - 0.5, a.fy - 0.5)
  const z = String(20 + Math.round(a.fy * 10) + (id === game.focusedNpcId || id === game.dialogueNpcId ? 400 : 0))
  writeCachedElPos(el, tf, z)
}

function writeMonsterElPos(el: HTMLElement, m: MonsterSimAgent) {
  const tf = formatCellTranslate(m.fx - 0.5, m.fy - 0.5)
  const z = String(20 + Math.round(m.fy * 10))
  writeCachedElPos(el, tf, z)
}

function writeFollowerElPos(el: HTMLElement, fx: number, fy: number) {
  const tf = formatCellTranslate(fx - 0.5, fy - 0.5)
  const z = String(20 + Math.round(fy * 10))
  writeCachedElPos(el, tf, z)
}

function bindNpcEl(id: string, el: HTMLElement | null) {
  if (el) {
    npcEls.set(id, el)
    const a = npcAgents.get(id)
    if (a) writeNpcElPos(el, id, a)
  } else {
    npcEls.delete(id)
  }
}

function bindMonsterEl(id: string, el: HTMLElement | null) {
  if (el) {
    monsterEls.set(id, el)
    const m = monsterAgents.get(id)
    if (m) writeMonsterElPos(el, m)
  } else {
    monsterEls.delete(id)
  }
}

function bindFollowerEl(id: string, el: HTMLElement | null) {
  if (el) {
    followerEls.set(id, el)
    if (isFreeWorld.value) {
      const sim = followerSims.get(id)
      writeFollowerElPos(el, sim ? sim.x : pcPos.value.x, sim ? sim.y : pcPos.value.y)
    }
  } else {
    followerEls.delete(id)
  }
}

/** 60fps 直寫原生 GPU transform 與景深（Vue 模板不再綁定動態座標，徹底杜絕重繪回退閃現與 CSS 變數繼承開銷） */
function applyLiveEntityDom() {
  for (const [id, el] of npcEls) {
    const a = npcAgents.get(id)
    if (!a) continue
    writeNpcElPos(el, id, a)
  }
  for (const [id, el] of monsterEls) {
    const m = monsterAgents.get(id)
    if (!m) continue
    writeMonsterElPos(el, m)
  }
}

function applyFollowerDom() {
  if (!isFreeWorld.value) return
  for (const [id, el] of followerEls) {
    const sim = followerSims.get(id)
    if (!sim) continue
    writeFollowerElPos(el, sim.x, sim.y)
  }
}
const pendingEngageMonsterId = ref<string | null>(null)
const pendingTalkNpcId = ref<string | null>(null)
let lastMonsterRepathTs = 0

/** 灰石堡序章：黑翼災龍降臨後，在北側焦土點將台 (12, 2.35) 穩穩盤踞一頭跨多格超巨型實心像素黑龍 */
const keepDragonVisible = computed(() =>
  area.value.key === 'sm/sm_deprived_keep' && !!game.state?.flags?.['story:deprived_dragon_arrived'],
)
const keepDragonView = computed(() => {
  if (!keepDragonVisible.value) return null
  return {
    fx: 12,
    fy: 2.35,
    sprite: dragonFrameUrl('idle', 0),
  }
})

// 依賴 game.hereBase（不隨主角步步重排順序），主角步行跨格時零重複分類全區 NPC 精靈
const npcMetaMap = computed(() => {
  const m = new Map<string, { p: PresentNpc; info: NpcSpriteInfo; quest: boolean; hostile: boolean }>()
  for (const p of game.hereBase) {
    if (assemblyGuide.value && p.rec.id === 'npc_keep_guard_d') continue
    const quest = marks.value.npcs.has(p.rec.id)
    const info = classifyNpcSprite(p.rec, { staff: p.staff, hasQuest: quest, outfitContext: { state: game.state, area: area.value } })
    m.set(p.rec.id, { p, info, quest, hostile: isHostile(game.state!, p.rec) })
  }
  return m
})

const PRIEST_BUBBLE_OCC = /(主教|大主教|樞機|神官|修女|修士|祭司|牧師|神殿)/

function mapSimRole(p: PresentNpc, info: NpcSpriteInfo): NpcSimRole {
  if (p.staff && !p.strollingOutdoors) return 'staff'
  if (info.age === 'child') return 'child'
  if (info.role === 'special') return 'special'
  if (info.role === 'merchant') return 'merchant'
  if (info.role === 'adventurer') return 'adventurer'
  return 'commoner'
}

function mapBubbleSubRole(p: PresentNpc, info: NpcSpriteInfo): NpcBubbleRole {
  if (info.age === 'child') return 'child'
  if (p.staff && !p.strollingOutdoors) return 'staff'
  const tags = p.rec.tags ?? []
  const occ = p.rec.occupation ?? ''
  if (tags.includes('royal')) return 'royal'
  if (tags.includes('noble')) return 'noble'
  if (tags.includes('bishop') || tags.includes('priest') || (occ && PRIEST_BUBBLE_OCC.test(occ))) return 'priest'
  if (info.role === 'merchant') return 'merchant'
  if (p.kind === 'adventurer' || info.role === 'adventurer') return 'adventurer'
  if (info.role === 'special') return 'special'
  return 'commoner'
}

function polylineDistance(fx: number, fy: number, pts: readonly Vec2[]): number {
  let sum = 0
  let px0 = fx
  let py0 = fy
  for (let i = 0; i < pts.length; i++) {
    const wp = pts[i]!
    sum += Math.hypot(wp.x - px0, wp.y - py0)
    px0 = wp.x
    py0 = wp.y
  }
  return sum
}

function pointSegDist(px0: number, py0: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-8) return Math.hypot(px0 - ax, py0 - ay)
  const t = Math.max(0, Math.min(1, ((px0 - ax) * dx + (py0 - ay) * dy) / lenSq))
  return Math.hypot(px0 - (ax + dx * t), py0 - (ay + dy * t))
}

function tryReuseAuthoritativeRoute(curArea: typeof area.value, agentPos: Vec2, target: Vec2, prevPts?: readonly Vec2[]): Vec2[] | null {
  if (!prevPts || !prevPts.length) return null
  let ax = agentPos.x
  let ay = agentPos.y
  const chain: Vec2[] = []
  for (let i = 0; i < prevPts.length && i < 10; i++) {
    const wp = prevPts[i]!
    if (pointSegDist(target.x, target.y, ax, ay, wp.x, wp.y) <= 0.22) {
      if (chain.length === 0) {
        return hasClearLine(curArea, agentPos, target, 0.22) ? [target] : null
      }
      const lastCorner = chain[chain.length - 1]!
      if (hasClearLine(curArea, lastCorner, target, 0.22)) {
        chain.push(target)
        return chain
      }
      return null
    }
    const prevRef = chain.length ? chain[chain.length - 1]! : agentPos
    if (!hasClearLine(curArea, prevRef, wp, 0.22)) return null
    if (Math.hypot(wp.x - prevRef.x, wp.y - prevRef.y) > 0.04) chain.push({ x: wp.x, y: wp.y })
    ax = wp.x
    ay = wp.y
  }
  return null
}

// 僅在世界時鐘實際推進了 npcMovement 座標時更新錨點／平滑追趕目標（絕不直接閃現瞬移）；
// 正在野外追擊、激戰或逃離精英怪的冒險者保留即時戰鬥狀態，不被靜態時鐘座標覆蓋。
function syncAuthoritativeNpcPositions(force = false, nowMs = 0, isDeferredRetry = false) {
  const movements = game.state?.npcMovement
  if (!movements) return
  if (force) {
    lastAuthSyncMs = 0
    authSyncIntervalSec = 1.0
    pendingAuthRepath = false
  } else if (!isDeferredRetry && nowMs > 0) {
    if (lastAuthSyncMs > 0) {
      const measured = (nowMs - lastAuthSyncMs) / 1000
      if (measured >= 0.25 && measured <= 2.5) {
        const clamped = Math.max(0.35, Math.min(1.5, measured))
        authSyncIntervalSec = authSyncIntervalSec * 0.65 + clamped * 0.35
      }
    }
    lastAuthSyncMs = nowMs
  }
  const meta = npcMetaMap.value
  const curArea = area.value
  const curKey = curArea.key
  let fallbackPathBudget = 2
  let deferredAny = false
  for (const [id, agent] of npcAgents) {
    const movement = movements[id]
    const present = meta.get(id)?.p
    if (!movement || !present || movement.position.area !== curKey) {
      authGoals.delete(id)
      lastAuthRoutePoints.delete(id)
      continue
    }
    if (Math.floor(movement.position.x) !== present.x || Math.floor(movement.position.y) !== present.y) continue
    const posKey = `${movement.position.x.toFixed(2)},${movement.position.y.toFixed(2)},${movement.status}`
    const prevKey = lastAuthPos.get(id)
    if (!force && prevKey === posKey) continue
    agent.homeX = movement.position.x
    agent.homeY = movement.position.y
    if (agent.state === 'fight' || agent.state === 'chase' || agent.state === 'flee' || id === game.focusedNpcId || id === game.dialogueNpcId) {
      authGoals.delete(id)
      continue
    }
    const dx = movement.position.x - agent.fx
    const dy = movement.position.y - agent.fy
    const dist = Math.hypot(dx, dy)
    // 僅初次進入區域／讀檔（force）或極大跨度跳時（如長休導致 dist > 28）才直接落位；
    // 已在場活動的 NPC 即使首次同步到 npcMovement（!prevKey）也絕不瞬移回原點，改為自然漫步或平滑走過去
    if (force || dist > 28) {
      lastAuthPos.set(id, posKey)
      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) agent.dir = dirFromVector(dx, dy, agent.dir)
      agent.fx = movement.position.x
      agent.fy = movement.position.y
      agent.walking = false
      agent.path = []
      authGoals.delete(id)
    } else if (!prevKey && movement.status !== 'moving' && dist <= 6) {
      // NPC 只是在 home 周圍自由閒逛，初次收到靜態錨點時保留當前位置不拉回
      lastAuthPos.set(id, posKey)
      authGoals.delete(id)
    } else if (dist > 0.03 && (movement.status === 'moving' || dist > 5.5)) {
      const target: Vec2 = { x: movement.position.x, y: movement.position.y }
      const agentPos: Vec2 = { x: agent.fx, y: agent.fy }
      const existing = authGoals.get(id)
      let path: Vec2[] | null = null
      if (hasClearLine(curArea, agentPos, target, 0.22)) {
        path = [target]
      } else if (existing && existing.path.length && hasClearLine(curArea, existing.path[existing.path.length - 1]!, target, 0.22)) {
        const tail = existing.path[existing.path.length - 1]!
        if (Math.hypot(tail.x - target.x, tail.y - target.y) > 0.02) existing.path.push(target)
        else existing.path[existing.path.length - 1] = target
        path = existing.path
      } else {
        path = tryReuseAuthoritativeRoute(curArea, agentPos, target, lastAuthRoutePoints.get(id))
        if (!path) {
          if (fallbackPathBudget <= 0) {
            deferredAny = true
            continue
          }
          fallbackPathBudget--
          path = findSmoothPath(curArea, agentPos, target, { radius: 0.22, maxNodes: 360 })
        }
      }
      lastAuthPos.set(id, posKey)
      if (path && path.length) {
        const pDist = polylineDistance(agent.fx, agent.fy, path)
        const paceSpeed = pDist / (Math.max(0.45, authSyncIntervalSec) * 1.03)
        if (existing) {
          // 無縫原地續接下一拍目標點，不重置走路狀態、不中斷步態
          existing.x = target.x
          existing.y = target.y
          existing.path = path
          existing.arrivedAt = undefined
          existing.paceSpeed = paceSpeed
        } else {
          authGoals.set(id, { x: target.x, y: target.y, path, paceSpeed, curSpeed: paceSpeed })
        }
        agent.path = []
        agent.state = 'walk'
        agent.walking = true
      } else {
        // 暫時無路可繞時停在原地等待下次規劃，絕不直線穿牆閃現
        authGoals.delete(id)
        continue
      }
    } else if (movement.status !== 'moving') {
      lastAuthPos.set(id, posKey)
      authGoals.delete(id)
    } else {
      lastAuthPos.set(id, posKey)
    }
    if (movement.pathCache?.points?.length && movement.position.area === curKey) {
      lastAuthRoutePoints.set(id, movement.pathCache.points)
    } else if (movement.status !== 'moving') {
      lastAuthRoutePoints.delete(id)
    }
  }
  pendingAuthRepath = deferredAny
}

/** 60fps 勻速平滑推進時鐘驅動 NPC 走向最新權威座標（實測同步間隔等速跟蹤＋指數阻尼平滑調速，1×～8× 全程絲滑不頓挫、不瞬移） */
function stepAuthGoalWalks(dt: number, nowMs: number) {
  if (!authGoals.size) return
  const curArea = area.value
  const movements = game.state?.npcMovement
  let rerouteBudget = 2
  const expectedInterval = Math.max(0.45, authSyncIntervalSec)
  const coastMs = Math.max(400, expectedInterval * 450)
  const dampK = 1 - Math.exp(-8.5 * dt)
  for (const [id, goal] of authGoals) {
    const agent = npcAgents.get(id)
    if (!agent || agent.state === 'fight' || agent.state === 'chase' || agent.state === 'flee' || id === game.focusedNpcId || id === game.dialogueNpcId) {
      authGoals.delete(id)
      continue
    }
    const isScheduleMoving = movements?.[id]?.status === 'moving'
    const totalDist = Math.hypot(goal.x - agent.fx, goal.y - agent.fy)
    if (totalDist <= 0.025) {
      agent.fx = goal.x
      agent.fy = goal.y
      if (isScheduleMoving) {
        if (goal.arrivedAt === undefined) goal.arrivedAt = nowMs
        if (nowMs - goal.arrivedAt < coastMs) {
          agent.walking = true
          agent.state = 'walk'
          continue
        }
      }
      agent.walking = false
      agent.state = 'idle'
      agent.timer = Math.min(agent.timer, 0.8)
      authGoals.delete(id)
      continue
    }
    goal.arrivedAt = undefined
    if (!goal.path.length) goal.path.push({ x: goal.x, y: goal.y })
    const pathDist = polylineDistance(agent.fx, agent.fy, goal.path)
    const maxCatchup = Math.max(5.5, pathDist * 2.2)
    let desiredSpeed: number
    if (isScheduleMoving) {
      const basePace = goal.paceSpeed ?? (pathDist / expectedInterval)
      const catchupPace = pathDist / expectedInterval
      desiredSpeed = Math.max(0.18, Math.min(maxCatchup, Math.max(basePace, catchupPace)))
    } else {
      desiredSpeed = Math.max(0.18, Math.min(maxCatchup, Math.max(agent.speed, Math.min(agent.speed * 1.25, pathDist / 0.55))))
    }
    if (goal.curSpeed === undefined) {
      goal.curSpeed = desiredSpeed
    } else {
      goal.curSpeed += (desiredSpeed - goal.curSpeed) * dampK
    }
    const speed = Math.max(0.18, Math.min(maxCatchup, goal.curSpeed))
    let remaining = speed * dt
    while (remaining > 1e-4 && goal.path.length) {
      const wp = goal.path[0]!
      const dx = wp.x - agent.fx
      const dy = wp.y - agent.fy
      const d = Math.hypot(dx, dy)
      if (d <= remaining + 0.01) {
        agent.fx = wp.x
        agent.fy = wp.y
        remaining = Math.max(0, remaining - d)
        goal.path.shift()
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) agent.dir = dirFromVector(dx, dy, agent.dir)
        if (!goal.path.length) {
          if (isScheduleMoving) {
            goal.arrivedAt = nowMs
            agent.walking = true
            agent.state = 'walk'
          } else {
            agent.walking = false
            agent.state = 'idle'
            agent.timer = Math.min(agent.timer, 0.8)
            authGoals.delete(id)
          }
          break
        }
      } else {
        const vx = (dx / d) * remaining
        const vy = (dy / d) * remaining
        const res = slideMove(curArea, { x: agent.fx, y: agent.fy }, vx, vy, 0.22)
        agent.fx = res.pos.x
        agent.fy = res.pos.y
        agent.dir = dirFromVector(vx, vy, agent.dir)
        agent.walking = !res.blocked
        agent.state = 'walk'
        if (res.blocked) {
          if (rerouteBudget > 0) {
            rerouteBudget--
            const reroute = findSmoothPath(curArea, { x: agent.fx, y: agent.fy }, { x: goal.x, y: goal.y }, { radius: 0.22, maxNodes: 240 })
            if (reroute && reroute.length) goal.path = reroute
            else {
              agent.walking = false
              agent.state = 'idle'
              authGoals.delete(id)
            }
          }
        }
        break
      }
    }
  }
}

function rebuildLiveNpcViews(force = false) {
  if (!isFreeWorld.value || overview.value) {
    if (liveNpcs.value.length) liveNpcs.value = []
    lastNpcViewSig = ''
    return
  }
  const meta = npcMetaMap.value
  const v = scrolling.value ? camView.value : { x: 0, y: 0, w: area.value.width, h: area.value.height }
  const pad = scrolling.value ? 2.5 : 0
  const minX = v.x - pad
  const maxX = v.x + v.w + pad
  const minY = v.y - pad
  const maxY = v.y + v.h + pad
  const out: LiveNpcView[] = []
  let sig = ''
  for (const a of npcAgents.values()) {
    if (a.fx < minX || a.fx > maxX || a.fy < minY || a.fy > maxY) continue
    const entry = meta.get(a.id)
    if (!entry) continue
    const gx = Math.floor(a.fx)
    const gy = Math.floor(a.fy)
    const focused = a.id === game.focusedNpcId || a.id === game.dialogueNpcId
    const talking = a.id === game.dialogueNpcId
    if (!focused && !talking && !isRevealed(area.value, gx, gy)) continue
    // 高頻浮點座標與景深已由 60fps applyLiveEntityDom() 直寫 GPU 合成層，
    // Vue 視圖簽章僅在進出視野／朝向／步態／工作幀／狀態／氣泡／選中態變動時才觸發重繪，杜絕 18fps 抖動與陣列重建開銷
    const spriteId = resolveCharSpriteId({
      ...entry.p.rec,
      role: 'npc',
      classId: entry.p.rec.character?.class,
      kind: entry.p.kind,
      staff: entry.p.staff,
    })
    const canWorkPose = !a.walking && a.state === 'work' && a.workAnimTimer > 0 && hasCharExtraPose(spriteId, 'work_1')
    const workPhase = canWorkPose ? a.workAnimFrame : -1
    const pose = canWorkPose
      ? (workPhase === 1 && hasCharExtraPose(spriteId, 'work_2') ? 'work_2' : 'work_1')
      : heroMapPose(a.dir, a.walking)
    const commBadge = commissionBadgeForNpc(game.state, a.id)
    sig += `${a.id}:${a.dir},${a.walking ? 1 : 0},${workPhase},${a.state},${focused ? 1 : 0},${talking ? 1 : 0},${entry.p.stationed ? 1 : 0},${commBadge ?? ''},${a.bubble ?? ''}|`
    const inSquad = !!(entry.p.squadSize && entry.p.squadSize >= 2)
    const squadTip = inSquad ? `・${entry.p.squadSize}人冒險者小隊` : ''
    const actTip = entry.p.scheduleActivity ? `・${entry.p.scheduleActivity}` : ''
    const stationedTip = entry.p.stationed ? '・固定駐守' : ''
    const commTip = commBadge === 'ready' ? '・臨時委託可交付' : commBadge === 'offer' ? '・有臨時委託' : ''
    out.push({
      id: a.id,
      name: entry.p.rec.name,
      label: `${entry.p.rec.name}（${entry.info.label}${stationedTip}${squadTip}${actTip}${entry.quest ? '・有任務' : ''}${commTip}）`,
      fx: a.fx - 0.5,
      fy: a.fy - 0.5,
      url: npcCharSpriteUrl(entry.p.rec, { staff: entry.p.staff, hasQuest: entry.quest, outfitContext: { state: game.state, area: area.value } }, pose),
      walking: a.walking,
      fighting: a.state === 'fight',
      fleeing: a.state === 'flee',
      inSquad,
      quest: entry.quest,
      commissionBadge: commBadge,
      stationed: !!entry.p.stationed,
      working: !!entry.p.working,
      hostile: entry.hostile,
      focused,
      talking,
      bubble: focused ? null : a.bubble,
      zIndex: 20 + Math.round(a.fy * 10) + (focused ? 400 : 0),
    })
  }
  if (!force && sig === lastNpcViewSig) return
  lastNpcViewSig = sig
  liveNpcs.value = out
}

function rebuildLiveMonsterViews(force = false) {
  const qTargets = activeQuestTargets.value
  if (!isFreeWorld.value) {
    if (liveMonsters.value.length) liveMonsters.value = []
    if (overviewMonsters.value.length) overviewMonsters.value = []
    lastMonsterViewSig = ''
    return
  }
  if (overview.value) {
    if (liveMonsters.value.length) liveMonsters.value = []
    const pins: OverviewMonsterPin[] = []
    let oSig = 'ov:'
    for (const m of monsterAgents.values()) {
      const gx = Math.floor(m.fx)
      const gy = Math.floor(m.fy)
      const isQuestTarget = !!m.questId || m.group.some(([id]) => qTargets.targetMonsters.has(id))
      if (!isQuestTarget && !isRevealed(area.value, gx, gy)) continue
      const def = enemies[m.leadEnemyId]
      const name = def?.name ?? m.leadEnemyId
      oSig += `${m.id}:${gx},${gy},${isQuestTarget ? 1 : 0}|`
      pins.push({ id: m.id, x: m.fx, y: m.fy, tier: m.tier, name, questTarget: isQuestTarget })
    }
    if (!force && oSig === lastMonsterViewSig) return
    lastMonsterViewSig = oSig
    overviewMonsters.value = pins
    return
  }
  if (overviewMonsters.value.length) overviewMonsters.value = []
  const meta = npcMetaMap.value
  const v = scrolling.value ? camView.value : { x: 0, y: 0, w: area.value.width, h: area.value.height }
  const pad = scrolling.value ? 3 : 0
  const minX = v.x - pad
  const maxX = v.x + v.w + pad
  const minY = v.y - pad
  const maxY = v.y + v.h + pad
  const out: LiveMonsterView[] = []
  let sig = ''
  for (const m of monsterAgents.values()) {
    const isQuestTarget = !!m.questId || m.group.some(([id]) => qTargets.targetMonsters.has(id))
    // 與 NPC 相同採視口裁剪：只掛載鏡頭附近的可見怪物，避免整張 40×30 野外圖 20+ 隻怪物常駐 DOM 吃滿手機合成層
    if (m.fx < minX || m.fx > maxX || m.fy < minY || m.fy > maxY) continue
    const gx = Math.floor(m.fx)
    const gy = Math.floor(m.fy)
    if (!isQuestTarget && !isRevealed(area.value, gx, gy)) continue
    // 怪物座標同樣由 60fps applyLiveEntityDom() 直寫 DOM，簽章只追蹤狀態／朝向／支援隊友與懸殊狀態變化
    sig += `${m.id}:${m.dir},${m.facingLeft ? 1 : 0},${m.state},${m.canAssist ? 1 : 0},${m.maxLevel},${isQuestTarget ? 1 : 0},${m.engagedAllyIds.join(',')}|`
    const def = enemies[m.leadEnemyId]
    const moving = m.state === 'walk' || m.state === 'chase'
    const fighting = m.state === 'fight' && m.engagedAllyIds.length > 0
    const canAssist = fighting && m.canAssist
    const hasPixel = hasPixelMonsterSprite(m.leadEnemyId)
    if (hasPixel) preloadPixelMonsterSprites(m.leadEnemyId, { mapOnly: true })
    const pixelSpriteUrl = hasPixel
      ? pixelMonsterMapUrl(m.leadEnemyId, { dir: m.dir, moving, fighting, facingLeft: m.facingLeft })
      : undefined
    const draw = !hasPixel && def
      ? monsterDraw({ id: m.leadEnemyId, kind: def.kind, level: def.level, icon: def.icon })
      : { path: '', color: '#c86050' }
    const totalCount = m.group.reduce((acc, [, n]) => acc + n, 0)
    const name = def?.name ?? m.leadEnemyId
    const engagedNames = m.engagedAllyIds
      .map((id) => meta.get(id)?.p.rec.name ?? game.state?.npcs?.[id]?.name)
      .filter(Boolean)
      .join('、')
    const questTitle = m.questId ? qTargets.questTitles.get(m.questId) : undefined
    const tierTag = isQuestTarget ? '◆委託目標' : (m.tier === 'elite' ? '★精英強敵' : '野外敵人')
    const modeNote = m.stationary ? '守衛原位（不會自動移動）' : (m.tier === 'elite' ? '隨機漫遊（不主動攻擊）' : '隨機漫遊（不主動追擊玩家）')
    const title = fighting
      ? (canAssist
        ? `🆘 實力懸殊！${engagedNames || '冒險者'}（Lv.${m.allyMaxLevel}）不敵 ${name}（Lv.${m.maxLevel}，${tierTag}）— 點擊「危急助戰」即可出手相助！`
        : `⚔ 交戰中：${engagedNames || '冒險者'}（Lv.${m.allyMaxLevel}）正與 ${name}（Lv.${m.maxLevel}）勢均力敵交鋒 — 常規交戰不可助戰，亦無其他路人干預`)
      : `${questTitle ? `【委託：${questTitle}】` : ''}${name} Lv.${m.maxLevel}${totalCount > 1 ? ` ×${totalCount}` : ''}（${tierTag}・${modeNote}・點擊或走近開戰）`
    out.push({
      id: m.id,
      cellX: m.cellX,
      cellY: m.cellY,
      tier: m.tier,
      name,
      title,
      count: totalCount,
      pixelSpriteUrl,
      ...(!pixelSpriteUrl ? ('img' in draw ? { img: draw.img } : { svgPath: draw.path, svgColor: draw.color }) : {}),
      fx: m.fx - 0.5,
      fy: m.fy - 0.5,
      facingLeft: m.facingLeft,
      moving,
      fighting,
      canAssist,
      maxLevel: m.maxLevel,
      allyMaxLevel: m.allyMaxLevel,
      stationary: m.stationary,
      engagedNames,
      questTarget: isQuestTarget,
      zIndex: 20 + Math.round(m.fy * 10) + (isQuestTarget ? 12 : 0),
    })
  }
  if (!force && sig === lastMonsterViewSig) return
  lastMonsterViewSig = sig
  liveMonsters.value = out
}

const activeMonsterSig = computed(() => {
  const a = area.value
  const qTargets = activeQuestTargets.value
  const parts: string[] = [a.key, `qm:${[...qTargets.targetMonsters].join(',')}`, `qh:${[...qTargets.huntEncounters.keys()].join(',')}`]
  for (let i = 0; i < a.cells.length; i++) {
    const c = a.cells[i]!
    if (!c.done && (c.kind === 'encounter' || c.kind === 'elite') && c.group?.length) {
      parts.push(`${i}:${c.kind}:${c.group[0]![0]}`)
    } else if (!c.done && c.kind === 'quest' && !c.storyNode && c.questId && qTargets.huntEncounters.has(c.questId)) {
      parts.push(`${i}:quest:${c.questId}`)
    }
  }
  return parts.join('|')
})

/** 將地圖格子上由引擎產生的限時懸殊激戰（cell.skirmish）立即同步到活體怪物與冒險者戰鬥狀態，進圖即見危急助戰 */
function hydrateCellSkirmishes() {
  const a = area.value
  if (!a || a.kind === 'settlement' || a.kind === 'home' || a.kind === 'road') return
  for (let i = 0; i < a.cells.length; i++) {
    const c = a.cells[i]
    if (!c || c.done || !c.skirmish?.allies?.length) continue
    const x = i % a.width
    const y = Math.floor(i / a.width)
    const mid = `${a.key}:${x},${y}`
    const m = monsterAgents.get(mid)
    if (!m || (m.state === 'fight' && m.engagedAllyIds.length > 0)) continue
    const allies = c.skirmish.allies
      .map((id) => npcAgents.get(id))
      .filter((n): n is NpcSimAgent => !!n)
    if (!allies.length) continue
    m.state = 'fight'
    m.path = []
    m.chaseTargetId = null
    m.fightTimer = Math.max(m.fightTimer, 36)
    m.engagedAllyIds = allies.map((n) => n.id)
    const evalRes = evaluateSimFightAssist(allies, m)
    m.canAssist = evalRes.canAssist
    m.allyMaxLevel = evalRes.allyMaxLevel
    m.maxLevel = evalRes.enemyMaxLevel
    allies.forEach((ally, idx) => {
      ally.state = 'fight'
      ally.walking = false
      ally.path = []
      ally.engageMonsterId = m.id
      ally.fleeFromId = null
      const offX = idx % 2 === 0 ? -0.58 : 0.58
      const offY = idx >= 2 ? 0.45 : 0
      const tx = m.fx + offX
      const ty = m.fy + offY
      if (isPointWalkable(a, tx, ty, 0.2)) {
        ally.fx = tx
        ally.fy = ty
      }
      ally.dir = dirFromVector(m.fx - ally.fx, m.fy - ally.fy, ally.dir)
      if (idx === 0 && m.canAssist && !ally.bubble) {
        ally.bubble = '頂不住了！求大佬助戰！'
        ally.bubbleTimer = 4.5
      }
    })
  }
}

watch(
  activeMonsterSig,
  (_, prev) => {
    const prevKey = prev?.split('|')[0]
    if (prevKey && prevKey !== area.value.key) {
      monsterAgents = new Map()
      pendingEngageMonsterId.value = null
    }
    monsterAgents = syncMonsterAgents(area.value, monsterAgents, resolveHuntQuestGroup)
    if (pendingEngageMonsterId.value && !monsterAgents.has(pendingEngageMonsterId.value)) {
      pendingEngageMonsterId.value = null
    }
    hydrateCellSkirmishes()
    rebuildLiveMonsterViews(true)
  },
  { immediate: true },
)

watch(
  () => [game.sessionRev, area.value.key, game.hereBase.map((p) => `${p.rec.id}:${p.squadKey ?? ''}:${p.followMasterId ?? ''}:${p.followLeaderId ?? ''}`).join('|')] as const,
  ([rev, areaKey], prev) => {
    const areaChanged = !prev || rev !== prev[0] || areaKey !== prev[1]
    if (areaChanged) {
      clearLiveNpcPurposes()
      npcAgents = new Map()
      lastAuthPos = new Map()
      authGoals = new Map()
      lastAuthRoutePoints = new Map()
      lastAuthSyncClockKey = ''
      lastAuthSyncMs = 0
      authSyncIntervalSec = 1.0
      pendingAuthRepath = false
      lastNpcViewSig = ''
    }
    const meta = npcMetaMap.value
    const seeds: NpcSimSeed[] = []
    for (const p of game.hereBase) {
      const entry = meta.get(p.rec.id)
      if (!entry) continue
      const cls = (p.rec.character?.class ?? (p.rec as { class?: string }).class)?.toLowerCase()
      seeds.push({
        id: p.rec.id,
        x: p.x,
        y: p.y,
        role: mapSimRole(p, entry.info),
        subRole: mapBubbleSubRole(p, entry.info),
        classId: cls,
        level: p.rec.level ?? 1,
        hostile: entry.hostile,
        isAdventurer: p.kind === 'adventurer',
        squadKey: p.squadKey,
        followMasterId: p.followMasterId,
        followLeaderId: p.followLeaderId,
        isBard: p.isBard || cls === 'bard',
        working: !!p.working || (!!p.rec.fixed && p.rec.profession === 'soldier'),
        anchored: (!!p.rec.fixed && p.rec.profession === 'soldier') || (!!p.stationed && !p.strollingOutdoors && !!p.working && (p.rec.profession === 'stall_vendor' || !!p.rec.stallKind || !!p.rec.stationAnchor || !!p.rec.fixed)),
      })
    }
    npcAgents = syncNpcAgents(npcAgents, seeds)
    syncAuthoritativeNpcPositions(areaChanged)
    hydrateCellSkirmishes()
    rebuildLiveNpcViews(areaChanged)
    rebuildLiveMonsterViews(areaChanged)
  },
  { immediate: true },
)

// ---- 小地圖小隊跟隨隊列（最多 3 名隊友沿領隊足跡成列跟隨，支援開關與任意切換主控領隊） ----
interface FollowerRenderView {
  id: string
  name: string
  url: string
  x: number
  y: number
  walking: boolean
  zIndex: number
}
interface FollowerSimState {
  id: string
  x: number
  y: number
  dir: HeroDirection
  walking: boolean
}

let leaderTrail: PartyTrailSample[] = []
const followerSims = new Map<string, FollowerSimState>()
const gridTrail = ref<{ x: number; y: number; dir: HeroDirection }[]>([])
const followerViews = ref<FollowerRenderView[]>([])
let lastFollowerSig = ''

function syncFollowerViews(force = false) {
  const list = followerVisuals.value
  if (!partyCtrl.followEnabled || list.length === 0) {
    if (followerViews.value.length || lastFollowerSig !== '') {
      followerViews.value = []
      lastFollowerSig = ''
    }
    return
  }
  const out: FollowerRenderView[] = []
  let sig = ''
  if (isFreeWorld.value) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i]!
      const sim = followerSims.get(m.id)
      const fx = sim ? sim.x : pcPos.value.x
      const fy = sim ? sim.y : pcPos.value.y
      const dir = sim ? sim.dir : pcFacing.value
      const isWalk = sim ? sim.walking : false
      // 自由大世界下高頻浮點座標改由 applyFollowerDom() 60fps 直寫 GPU transform，
      // 簽章僅追蹤隊員列表／朝向／步態切換，徹底消除帶隊走路時 60fps 整組件 Vue 重繪造成的手機頓挫與 NPC 閃現！
      sig += `${m.id}:${m.spriteId}:${dir}:${isWalk ? 1 : 0}|`
      out.push({
        id: m.id,
        name: m.name,
        url: charSpriteUrl(m.spriteId, heroMapPose(dir, isWalk)),
        x: fx - 0.5,
        y: fy - 0.5,
        walking: isWalk,
        zIndex: 20 + Math.round(fy * 10),
      })
    }
  } else {
    const trail = gridTrail.value
    for (let i = 0; i < list.length; i++) {
      const m = list[i]!
      const slot = trail[i]
      if (!slot) continue
      const gx = scrolling.value ? slot.x : slot.x - view.value.x
      const gy = scrolling.value ? slot.y : slot.y - view.value.y
      const isWalk = walking.value
      sig += `${m.id}:${m.spriteId}:${gx},${gy}:${slot.dir}:${isWalk ? 1 : 0}|`
      out.push({
        id: m.id,
        name: m.name,
        url: charSpriteUrl(m.spriteId, heroMapPose(slot.dir, isWalk)),
        x: gx,
        y: gy,
        walking: isWalk,
        zIndex: 2,
      })
    }
  }
  if (!force && sig === lastFollowerSig) return
  lastFollowerSig = sig
  followerViews.value = out
}

function resetFollowerFormation() {
  const list = followerVisuals.value
  followerSims.clear()
  if (!partyCtrl.followEnabled || list.length === 0) {
    leaderTrail = []
    gridTrail.value = []
    syncFollowerViews(true)
    return
  }
  if (isFreeWorld.value) {
    const a = area.value
    leaderTrail = seedFollowerTrail(
      pcPos.value.x,
      pcPos.value.y,
      pcFacing.value,
      list.length,
      (px, py) => isPointWalkable(a, px, py),
    )
    const fallback: PartyTrailSample = { x: pcPos.value.x, y: pcPos.value.y, dir: pcFacing.value }
    for (let i = 0; i < list.length; i++) {
      const m = list[i]!
      const slot = sampleTrailAtDistance(leaderTrail, (i + 1) * LOCAL_FOLLOWER_SPACING, fallback)
      followerSims.set(m.id, { id: m.id, x: slot.x, y: slot.y, dir: slot.dir, walking: false })
    }
  } else {
    gridTrail.value = []
  }
  syncFollowerViews(true)
  applyFollowerDom()
}

function updateFreeFollowers(dt: number, leaderMoved: boolean) {
  const list = followerVisuals.value
  if (!partyCtrl.followEnabled || list.length === 0) {
    if (followerViews.value.length) syncFollowerViews(true)
    return
  }
  if (leaderTrail.length === 0) {
    resetFollowerFormation()
    return
  }
  if (leaderMoved) {
    recordLeaderTrail(leaderTrail, pcPos.value.x, pcPos.value.y, pcFacing.value)
  } else if (leaderTrail[0]) {
    leaderTrail[0].dir = pcFacing.value
  }
  const fallback: PartyTrailSample = { x: pcPos.value.x, y: pcPos.value.y, dir: pcFacing.value }
  const alpha = 1 - Math.exp(-13 * Math.min(0.05, dt))
  const keepIds = new Set<string>()
  for (let i = 0; i < list.length; i++) {
    const m = list[i]!
    keepIds.add(m.id)
    const slot = sampleTrailAtDistance(leaderTrail, (i + 1) * LOCAL_FOLLOWER_SPACING, fallback)
    let sim = followerSims.get(m.id)
    if (!sim) {
      sim = { id: m.id, x: slot.x, y: slot.y, dir: slot.dir, walking: false }
      followerSims.set(m.id, sim)
    } else {
      const dx = slot.x - sim.x
      const dy = slot.y - sim.y
      const gap = Math.hypot(dx, dy)
      if (gap > 4.5) {
        sim.x = slot.x
        sim.y = slot.y
        sim.dir = slot.dir
        sim.walking = false
      } else if (gap > 0.004) {
        const stepX = dx * alpha
        const stepY = dy * alpha
        sim.x += stepX
        sim.y += stepY
        const stepDist = Math.hypot(stepX, stepY)
        sim.dir = dirFromDelta(dx, dy, slot.dir)
        sim.walking = stepDist > 0.0022 || (walking.value && gap > 0.03)
      } else {
        sim.x = slot.x
        sim.y = slot.y
        sim.dir = slot.dir
        sim.walking = false
      }
    }
  }
  for (const id of [...followerSims.keys()]) {
    if (!keepIds.has(id)) followerSims.delete(id)
  }
  applyFollowerDom()
  syncFollowerViews()
}

watch(
  () => [
    partyCtrl.followEnabled,
    partyCtrl.leaderId,
    followerVisuals.value.map((m) => `${m.id}:${m.spriteId}`).join(','),
    isFreeWorld.value,
  ] as const,
  () => {
    if (!partyCtrl.followEnabled || followerVisuals.value.length === 0) {
      followerSims.clear()
      leaderTrail = []
      gridTrail.value = []
      syncFollowerViews(true)
      return
    }
    if (isFreeWorld.value) {
      if (leaderTrail.length <= 1) {
        resetFollowerFormation()
      } else {
        const fallback: PartyTrailSample = { x: pcPos.value.x, y: pcPos.value.y, dir: pcFacing.value }
        const nextIds = new Set(followerVisuals.value.map((m) => m.id))
        for (const id of [...followerSims.keys()]) {
          if (!nextIds.has(id)) followerSims.delete(id)
        }
        followerVisuals.value.forEach((m, i) => {
          if (!followerSims.has(m.id)) {
            const slot = sampleTrailAtDistance(leaderTrail, (i + 1) * LOCAL_FOLLOWER_SPACING, fallback)
            followerSims.set(m.id, { id: m.id, x: slot.x, y: slot.y, dir: slot.dir, walking: false })
          }
        })
        syncFollowerViews(true)
      }
    } else {
      syncFollowerViews(true)
    }
  },
  { immediate: true },
)

watch(() => [walking.value, view.value.x, view.value.y] as const, () => {
  if (!isFreeWorld.value && partyCtrl.followEnabled && followerVisuals.value.length > 0) {
    syncFollowerViews()
  }
})

watch([pcTokenEl, mapEl, viewportEl], () => {
  // :key="area.key" 重建 DOM 或切換存檔後，重新綁定 ResizeObserver 並立即量測單格像素、刷新鏡頭與實體座標
  if (viewportRo) {
    viewportRo.disconnect()
    if (viewportEl.value) viewportRo.observe(viewportEl.value)
    const stage = wrapEl.value?.closest('.wc3-hoist-stage')
    if (stage) viewportRo.observe(stage)
    const rig = wrapEl.value?.closest('.wc3-hoist-rig')
    if (rig) {
      const roadFloat = rig.querySelector('.road-float')
      if (roadFloat) viewportRo.observe(roadFloat)
    }
    const mobileShell = wrapEl.value?.closest('section.map')
    if (mobileShell) {
      viewportRo.observe(mobileShell)
      const mobileRoad = mobileShell.querySelector('.road-panel')
      if (mobileRoad) viewportRo.observe(mobileRoad)
    }
    const board = wrapEl.value?.closest('.parchment-board')
    const boardHead = board?.querySelector('.board-head')
    if (boardHead) viewportRo.observe(boardHead)
    const boardSlate = board?.querySelector('.board-slate-card')
    if (boardSlate) viewportRo.observe(boardSlate)
  }
  const heightChanged = measureAvailableMapHeight()
  measureViewportMetrics()
  lastAppliedMapTf = ''
  lastAppliedPcTf = ''
  lastAppliedPcZ = ''
  applyCameraAndTokenDom(true)
  applyFollowerDom()
  applyLiveEntityDom()
  if (heightChanged) {
    void nextTick(() => {
      measureViewportMetrics()
      lastAppliedMapTf = ''
      lastAppliedPcTf = ''
      applyCameraAndTokenDom(true)
      applyFollowerDom()
      applyLiveEntityDom()
    })
  }
}, { flush: 'post' })

watch(() => [game.sessionRev, area.value.key, pos.value.x, pos.value.y] as const, (next, previous) => {
  clearTimeout(walkTimer)
  if (isFreeWorld.value) {
    // 切換存檔、切換區域或外部瞬移（非本循環同步）：立即重置主角浮點位置並清空路徑
    if (!previous || next[0] !== previous[0] || next[1] !== previous[1]) {
      pcPos.value = { x: next[2] + 0.5, y: next[3] + 0.5 }
      pcPath.value = []
      distAccum = 0
      walking.value = false
      pcFacing.value = 'down'
      resetFollowerFormation()
      lastAppliedMapTf = ''
      lastAppliedPcTf = ''
      lastAppliedPcZ = ''
      applyCameraAndTokenDom(true)
      rebuildLiveNpcViews(true)
      if (!previous || next[0] !== previous[0]) {
        game.cancelAutoRoute()
      } else if (game.activeAutoRoute) {
        void nextTick(() => startAutoRouteSegment())
      }
      return
    }
    if (!freeSyncing) {
      const d = Math.hypot(pcPos.value.x - (next[2] + 0.5), pcPos.value.y - (next[3] + 0.5))
      if (d > 1.35) {
        pcPos.value = { x: next[2] + 0.5, y: next[3] + 0.5 }
        pcPath.value = []
        distAccum = 0
        resetFollowerFormation()
        applyCameraAndTokenDom(true)
      }
    }
    return
  }
  applyCameraAndTokenDom(true)
  if (!previous || next[0] !== previous[0] || next[1] !== previous[1] || (next[2] === previous[2] && next[3] === previous[3])) {
    walking.value = false
    if (!previous || next[0] !== previous[0] || next[1] !== previous[1]) {
      pcFacing.value = 'down'
      gridTrail.value = []
      syncFollowerViews(true)
    }
    return
  }
  const dx = next[2] - previous[2]
  const dy = next[3] - previous[3]
  if (Math.abs(dx) >= Math.abs(dy)) pcFacing.value = dx < 0 ? 'left' : 'right'
  else pcFacing.value = dy < 0 ? 'up' : 'down'
  gridTrail.value = [
    { x: previous[1], y: previous[2], dir: pcFacing.value },
    ...gridTrail.value,
  ].slice(0, MAX_LOCAL_FOLLOWERS)
  walking.value = true
  syncFollowerViews(true)
  walkTimer = setTimeout(() => {
    walking.value = false
    syncFollowerViews()
  }, 240)
})
preloadHeroSprites()

// 撞牆或規則不讓走：主角那一格晃一下，地圖角落淡淡提示
const bumping = ref(false)
let bumpTimer: ReturnType<typeof setTimeout> | undefined
watch(() => game.bump, () => {
  bumping.value = false
  clearTimeout(bumpTimer)
  requestAnimationFrame(() => {
    bumping.value = true
    bumpTimer = setTimeout(() => (bumping.value = false), Math.max(900, game.bumpText.length * 110))
  })
})
onBeforeUnmount(() => clearTimeout(bumpTimer))
onBeforeUnmount(() => clearTimeout(walkTimer))
onBeforeUnmount(() => clearTimeout(beaconTimer))

const dark = computed(() => sight(game.state!, area.value) <= 0)
const glow = computed(() => (isDark(game.state!, area.value) ? (currentLight(game.state!) ? 'torch' : 'dim') : ''))

const fresh = ref(new Set<string>())
let freshTimer: ReturnType<typeof setTimeout> | undefined
watch(rows, (list) => {
  const a = area.value
  // 聚落、私宅、室內全圖常明無迷霧；手機端亦略過逐格揭霧 filter:brightness 動畫，避免野外每步 20 格同時離屏濾鏡掉幀
  if (isMobile.value || a.kind === 'settlement' || a.kind === 'home' || a.indoor) return
  const scope = `${stateKey(game.state)}:${a.key}`
  const seen = list.flat().filter((c) => c.seen).map((c) => `${c.x},${c.y}`)
  const trail = a.kind === 'road' ? list.flat().filter((c) => c.x < pos.value.x).map((c) => `t${c.x},${c.y}`) : []
  const add = new Set([...freshKeys(`fog:${scope}`, seen), ...freshKeys(`trail:${scope}`, trail)])
  if (!add.size) return
  fresh.value = add
  clearTimeout(freshTimer)
  freshTimer = setTimeout(() => (fresh.value = new Set()), 700)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(freshTimer))

function showClickBeacon(x: number, y: number) {
  clickBeacon.value = { x, y, key: ++beaconSeq }
  clearTimeout(beaconTimer)
  beaconTimer = setTimeout(() => { clickBeacon.value = null }, 700)
}

let lastBoardOpenAt = 0

function handleNearbyCellInteraction(x: number, y: number): boolean {
  const cell = cellAt(area.value, x, y)
  // 可互動距離外擴一圈（切比雪夫 2 格）：站在街道上也能直接操作門口的告示板／寶箱／可搜物件
  const near = Math.max(Math.abs(x - pos.value.x), Math.abs(y - pos.value.y)) <= 2
  if (near && cell?.kind === 'board' && !game.state?.combat) {
    pcPath.value = []
    walking.value = false
    const now = performance.now()
    if (game.guildDialog === 'board' || now - lastBoardOpenAt < 350) return true
    lastBoardOpenAt = now
    // 延後至當前 pointerdown/click 事件結尾再開啟原生 <dialog>，徹底避免連點公告欄競態或被後續 click 誤關
    window.setTimeout(() => {
      if (!game.state?.combat && game.guildDialog !== 'board') {
        game.guildDialog = 'board'
      }
    }, 0)
    return true
  }
  if (near && cell?.kind === 'chest' && !cell.done && !cell.lock && !cell.mimic) {
    pcPath.value = []
    walking.value = false
    pcFacing.value = dirFromVector(x + 0.5 - pcPos.value.x, y + 0.5 - pcPos.value.y, pcFacing.value)
    game.openNearbyChest(x, y)
    return true
  }
  if (near && cell && SEARCHABLE_PROPS.has(cell.kind)) {
    const flag = `searched:${area.value.key}:${x},${y}`
    if (!game.state?.flags?.[flag]) {
      pcPath.value = []
      walking.value = false
      pcFacing.value = dirFromVector(x + 0.5 - pcPos.value.x, y + 0.5 - pcPos.value.y, pcFacing.value)
      game.searchProp(x, y)
      return true
    }
  }
  const adjOne = Math.max(Math.abs(x - pos.value.x), Math.abs(y - pos.value.y)) <= 1
  if (adjOne && cell?.kind === 'link' && !game.state?.combat) {
    pcPath.value = []
    walking.value = false
    game.crossLink({ x, y })
    return true
  }
  if (adjOne && cell?.kind === 'stairs_down' && !game.state?.combat) {
    pcPath.value = []
    walking.value = false
    game.descend()
    return true
  }
  if (adjOne && cell?.kind === 'stairs_up' && !game.state?.combat) {
    pcPath.value = []
    walking.value = false
    game.ascend()
    return true
  }
  if (adjOne && cell?.storyNode && !cell.done && !game.state?.combat) {
    pcPath.value = []
    walking.value = false
    const ref = cell.storyNode
    if ((pos.value.x !== x || pos.value.y !== y) && walkable(cell)) {
      pcPos.value = { x: x + 0.5, y: y + 0.5 }
      freeSyncing = true
      game.syncFreeCell(x, y, 0.25)
      freeSyncing = false
    }
    const stillActive = game.state ? activeNodes(game.state).find((n) => n.ref === ref) : undefined
    if (stillActive && !game.state?.combat && !game.state?.pendingCutscene) {
      if (stillActive.node.kind === 'story' || stillActive.node.kind === 'combat') {
        game.playStoryNode(ref)
      } else {
        openEvents()
      }
    }
    return true
  }
  if (
    near
    && cell?.kind === 'weapon_rack'
    && area.value.key === 'sm/sm_deprived_keep'
    && game.state?.flags?.deprived_dragon_arrived
    && !game.state?.flags?.deprived_armed
    && !game.state?.combat
  ) {
    pcPath.value = []
    walking.value = false
    game.playStoryNode('deprived_prologue:grab_weapon')
    return true
  }
  const tq = adjOne && !game.state?.combat ? townQuestForCell(cell) : undefined
  if (tq) {
    pcPath.value = []
    walking.value = false
    pcFacing.value = dirFromVector(x + 0.5 - pcPos.value.x, y + 0.5 - pcPos.value.y, pcFacing.value)
    freeSyncing = true
    game.syncFreeCell(Math.round(pcPos.value.x - 0.5), Math.round(pcPos.value.y - 0.5), 0.25)
    freeSyncing = false
    game.doTownQuest(tq.id)
    return true
  }
  return false
}

/** 判定某格是否為當前進行中、且無獨立活體怪的城內委託目標設施／地標格（排除建築大門 link） */
function townQuestForCell(cell: Cell | undefined) {
  const s = game.state
  if (!s || !cell || cell.kind === 'link' || cell.kind === 'bldg') return undefined
  const ek = effectiveKind(cell)
  return (s.quests ?? []).find((q) => {
    if (q.status !== 'accepted' || q.area !== 'town' || q.giver !== s.location) return false
    if (area.value.cells.some((c) => !c.done && c.kind === 'quest' && c.questId === q.id)) return false
    return questSpot(q) === ek || q.landmark === ek
  })
}

function step(x: number, y: number) {
  // 跨城旅途（road）維持原本一格一天機制不動
  if (!isFreeWorld.value) {
    if (handleNearbyCellInteraction(x, y)) return
    if (Math.abs(x - pos.value.x) + Math.abs(y - pos.value.y) === 1) game.move(x - pos.value.x, y - pos.value.y)
    else {
      // 點的是遠方寶箱／告示板／可搜物件：記下意圖，等自動尋路停下來再補一次互動
      const target = cellAt(area.value, x, y)
      const wanted = !!target && (target.kind === 'chest' || target.kind === 'board' || SEARCHABLE_PROPS.has(target.kind))
      pendingInteract.value = wanted ? { x, y } : null
      // 目標格本身站不上去（寶箱、公告欄…）：改走它旁邊最近的可站格，別讓尋路直接判定「到不了」
      if (wanted && !walkable(target) && walkToNearby(x, y)) return
      if (wanted && !walkable(target)) pendingInteract.value = null
      game.walkTo(x, y)
    }
  }
}

/** 目標格站不上去時，挑它八個鄰居裡最近、而且真的走得到的那一格過去 */
function walkToNearby(x: number, y: number): boolean {
  const cur = pos.value
  const candidates = ([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const)
    .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
    .filter((p) => walkable(cellAt(area.value, p.x, p.y)))
    .sort((a, b) => Math.abs(a.x - cur.x) + Math.abs(a.y - cur.y) - (Math.abs(b.x - cur.x) + Math.abs(b.y - cur.y)))
  for (const c of candidates) {
    game.walkTo(c.x, c.y)
    if (game.walkTarget) return true
  }
  return false
}

/**
 * 自動尋路停步後補做玩家原本想做的互動。
 * 以前點遠處的寶箱只會走過去、還要再點一次才會開；任務／安全點／物資同理。
 */
watch(
  () => game.walkTarget,
  (target) => {
    const want = pendingInteract.value
    if (target) {
      // 尋路目標被換掉（玩家改點別處）就作廢
      if (want && (target.x !== want.x || target.y !== want.y)) pendingInteract.value = null
      return
    }
    if (!want) return
    pendingInteract.value = null
    const pc = pos.value
    const reach = Math.max(Math.abs(want.x - pc.x), Math.abs(want.y - pc.y))
    if (reach > 2) return
    if (!handleNearbyCellInteraction(want.x, want.y)) {
      // 不是寶箱／板子／可搜物件（例如劇情格、任務格、安全點）：站上去的那一刻已經由 move 觸發，
      // 停在兩格外才補走最後一格
      if (Math.max(Math.abs(want.x - pc.x), Math.abs(want.y - pc.y)) === 2) {
        if (want.x !== pc.x) game.move(Math.sign(want.x - pc.x), 0)
        else if (want.y !== pc.y) game.move(0, Math.sign(want.y - pc.y))
      }
    }
  },
)

/**
 * 平滑尋路剛停下（pcPath 走完）：若玩家原本點的是遠處寶箱／告示板／可搜物件，
 * 就直接補一次互動，不必再點第二次。
 */
function runPendingInteract() {
  const want = pendingInteract.value
  if (!want) return
  pendingInteract.value = null
  const pc = pos.value
  if (Math.max(Math.abs(want.x - pc.x), Math.abs(want.y - pc.y)) > 2) return
  handleNearbyCellInteraction(want.x, want.y)
}

/**
 * 解析滑鼠點擊某個地格時的精確浮點世界座標 (wx, wy)。
 * 直接讀取被點中的單格 <button class="cell"> 的本地 offsetX/offsetY，
 * 讓瀏覽器原生 3D CSS Raycast 處理外層 perspective/rotateX 透視變換，
 * 徹底消除立體跑團視角下 mapEl.getBoundingClientRect() 造成的偏移。
 */
function resolveCellClickPos(e: MouseEvent, cx: number, cy: number): Vec2 {
  const cellEl = e.currentTarget as HTMLElement | null
  let fracX = 0.5
  let fracY = 0.5
  if (cellEl) {
    const cw = cellEl.clientWidth
    const ch = cellEl.clientHeight
    if (e.target === cellEl && cw > 0 && ch > 0 && Number.isFinite(e.offsetX) && Number.isFinite(e.offsetY)) {
      fracX = Math.max(0.02, Math.min(0.98, e.offsetX / cw))
      fracY = Math.max(0.02, Math.min(0.98, e.offsetY / ch))
    } else {
      const r = cellEl.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        fracX = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width))
        fracY = Math.max(0.02, Math.min(0.98, (e.clientY - r.top) / r.height))
      }
    }
  }
  return { x: cx + fracX, y: cy + fracY }
}

let lastPointerMoveAt = 0

interface PendingDungeonEngage {
  cellX: number
  cellY: number
  allies: string[]
  support: boolean
  targetName: string
  targetCount: number
  targetIsElite: boolean
  nearby: NearbyDungeonEncounter[]
  singleCrush: PreCombatCrushInfo
  groupCrush: PreCombatCrushInfo | null
}

const pendingDungeonEngage = ref<PendingDungeonEngage | null>(null)
let dismissedDungeonEngageUntil = 0

function requestEngageMonster(
  m: { cellX: number; cellY: number; engagedAllyIds: string[]; state?: string; canAssist?: boolean; maxLevel?: number; allyMaxLevel?: number; leadEnemyId?: string; name?: string; kind?: string; count?: number },
) {
  const allies = [...m.engagedAllyIds]
  const fightingWithNpc = allies.length > 0 && m.state === 'fight'
  if (fightingWithNpc && !m.canAssist) {
    const names = allies.map((id) => game.state?.npcs?.[id]?.name ?? '冒險者').join('、')
    const enemyName = m.name || (m.leadEnemyId ? enemies[m.leadEnemyId]?.name : undefined) || '魔物'
    game.blockedOnMap(`${names}（Lv.${m.allyMaxLevel ?? 1}）正與 ${enemyName}（Lv.${m.maxLevel ?? 1}）勢均力敵交戰中，常規交戰不可助戰（僅實力懸殊巨大時才可支援）`)
    return
  }
  const support = allies.length > 0 && !!m.canAssist
  const nearby = area.value.kind === 'dungeon' ? game.inspectDungeonCluster(m.cellX, m.cellY) : []
  const singleCrush = game.inspectPreCombatCrush(m.cellX, m.cellY)
  const groupCrush = nearby.length > 0
    ? game.inspectPreCombatCrush(m.cellX, m.cellY, nearby.map((n) => ({ x: n.x, y: n.y })))
    : null

  if (nearby.length > 0 || singleCrush.canCrush) {
    const cell = cellAt(area.value, m.cellX, m.cellY)
    const countFromCell = cell?.group?.reduce((s, [, n]) => s + n, 0) ?? m.count ?? 1
    pendingDungeonEngage.value = {
      cellX: m.cellX,
      cellY: m.cellY,
      allies,
      support,
      targetName: m.name || cell?.name || singleCrush.targetName || '目標怪物',
      targetCount: countFromCell,
      targetIsElite: cell?.kind === 'elite' || m.kind === 'elite',
      nearby,
      singleCrush,
      groupCrush,
    }
    return
  }
  game.engageLiveMonster(m.cellX, m.cellY, allies, support)
}

function confirmDungeonEngage(mode?: 'ambush' | 'direct') {
  const req = pendingDungeonEngage.value
  if (!req) return
  pendingDungeonEngage.value = null
  const extraCells = mode === 'direct' ? req.nearby.map((n) => ({ x: n.x, y: n.y })) : undefined
  game.engageLiveMonster(req.cellX, req.cellY, req.allies, req.support, mode ? { mode, extraCells } : undefined)
}

function confirmPreCombatCrush(scope: 'single' | 'all') {
  const req = pendingDungeonEngage.value
  if (!req) return
  pendingDungeonEngage.value = null
  if (scope === 'all' && req.nearby.length > 0) {
    const extraCells = req.nearby.map((n) => ({ x: n.x, y: n.y }))
    game.crushLiveMonster(req.cellX, req.cellY, req.allies, req.support, { mode: 'direct', extraCells })
    return
  }
  game.crushLiveMonster(req.cellX, req.cellY, req.allies, req.support, req.nearby.length > 0 ? { mode: 'ambush' } : undefined)
}

function cancelDungeonEngage() {
  pendingDungeonEngage.value = null
  dismissedDungeonEngageUntil = performance.now() + 1400
}

/** 玩家主動點擊活體怪物立繪卡牌、像素精靈、委託水晶或「⚔ 支援」標籤：近距離立刻開戰，遠處則平滑走過去接戰 */
function engageMonsterById(id: string) {
  if (!isFreeWorld.value) return
  if (game.worldPaused) game.setWorldPaused(false)
  if (!game.canFreeMove()) {
    const s = game.state
    if (s?.townEvent && area.value.kind !== 'settlement') delete s.townEvent
    if (!game.canFreeMove()) {
      game.blockedOnMap('目前有待處理事件或對話未完成，請先處理後再開戰')
      return
    }
  }
  const m = monsterAgents.get(id)
  if (!m) return
  if (m.state === 'fight' && m.engagedAllyIds.length > 0 && !m.canAssist) {
    const names = m.engagedAllyIds.map((aid) => game.state?.npcs?.[aid]?.name ?? '冒險者').join('、')
    const enemyName = enemies[m.leadEnemyId]?.name ?? m.leadEnemyId
    game.blockedOnMap(`${names}（Lv.${m.allyMaxLevel}）正與 ${enemyName}（Lv.${m.maxLevel}）勢均力敵交戰中，常規交戰不可助戰（僅實力懸殊巨大時才可支援）`)
    return
  }
  if (hasCameraFocus.value) clearCameraFocus()
  if (game.activeAutoRoute) game.cancelAutoRoute()
  const dLive = Math.hypot(m.fx - pcPos.value.x, m.fy - pcPos.value.y)
  const dCell = Math.hypot((m.cellX + 0.5) - pcPos.value.x, (m.cellY + 0.5) - pcPos.value.y)
  if (Math.min(dLive, dCell) <= 1.75) {
    pendingEngageMonsterId.value = null
    pcPath.value = []
    walking.value = false
    const s = game.state
    if (s?.townEvent && area.value.kind !== 'settlement') delete s.townEvent
    requestEngageMonster(m)
    // 若非聚集／碾壓彈窗且未進戰鬥，且目標是近郊委託格，改走 doTownQuest 兜底開戰，避免靜默點擊無效
    if (!pendingDungeonEngage.value && !game.state?.combat && m.questId && game.state) {
      freeSyncing = true
      game.syncFreeCell(m.cellX, m.cellY, 0.25)
      freeSyncing = false
      const q = game.state.quests.find((x) => x.id === m.questId && x.status === 'accepted')
      if (q) {
        game.doTownQuest(q.id)
      }
    }
    return
  }
  pendingEngageMonsterId.value = m.id
  lastMonsterRepathTs = performance.now()
  const path = findSmoothPath(area.value, pcPos.value, { x: m.fx, y: m.fy })
    ?? findApproachPathToNpc(area.value, pcPos.value, { x: m.fx, y: m.fy })
  if (path && path.length) {
    pcPath.value = path
    showClickBeacon(m.fx, m.fy)
  } else {
    game.blockedOnMap('暫時找不到走向該怪物的可行道路')
  }
}

function onMonsterPointerDown(id: string) {
  lastPointerMoveAt = performance.now()
  engageMonsterById(id)
}

/** 走到目標 NPC 互動範圍內（2 格內，含隔著吧台／櫃檯或 NPC 貼牆站立時自動尋找周邊可達落點） */
function findApproachPathToNpc(a: typeof area.value, from: Vec2, npcPt: Vec2): Vec2[] | null {
  const distToNpc = Math.hypot(npcPt.x - from.x, npcPt.y - from.y)
  const ux = (from.x - npcPt.x) / Math.max(0.01, distToNpc)
  const uy = (from.y - npcPt.y) / Math.max(0.01, distToNpc)
  const standGoal = { x: npcPt.x + ux * 0.9, y: npcPt.y + uy * 0.9 }
  const direct = findSmoothPath(a, from, standGoal)
  if (direct && direct.length) return direct

  const directCenter = findSmoothPath(a, from, npcPt)
  if (directCenter && directCenter.length) return directCenter

  // 若 NPC 貼在牆邊、櫃檯後或家具旁導致正對面落點不可走，自動掃描周邊 1～2 格內最近的可走互動格
  const cx = Math.floor(npcPt.x)
  const cy = Math.floor(npcPt.y)
  const candidates: { pt: Vec2; distToFrom: number; distToNpc: number }[] = []
  for (let r = 1; r <= TALK_RANGE; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= a.width || ny >= a.height) continue
        if (!walkable(cellAt(a, nx, ny))) continue
        const pt = { x: nx + 0.5, y: ny + 0.5 }
        candidates.push({
          pt,
          distToFrom: Math.hypot(pt.x - from.x, pt.y - from.y),
          distToNpc: Math.hypot(pt.x - npcPt.x, pt.y - npcPt.y),
        })
      }
    }
  }
  candidates.sort((x, y) => x.distToNpc - y.distToNpc || x.distToFrom - y.distToFrom)
  for (const cand of candidates.slice(0, 10)) {
    const p = findSmoothPath(a, from, cand.pt)
    if (p && p.length) return p
  }
  return null
}

/** 點擊選中 NPC 頭頂的「對話」氣泡：直接展開魔獸3風格對話行動面板，無需再貼臉靠近 */
function onTalkBubbleClick(npcId: string) {
  const agent = npcAgents.get(npcId)
  if (!agent) {
    game.openNpcDialogue(npcId)
    return
  }
  const entry = npcMetaMap.value.get(npcId)
  if (agent.state !== 'fight') {
    agent.walking = false
    agent.path = []
    authGoals.delete(npcId)
    agent.dir = dirFromVector(pcPos.value.x - agent.fx, pcPos.value.y - agent.fy, agent.dir)
  }
  if (entry && !entry.p.staff) {
    game.pinNpcPosition(npcId, area.value.key, agent.fx, agent.fy, true)
  }
  pendingTalkNpcId.value = null
  pcFacing.value = dirFromVector(agent.fx - pcPos.value.x, agent.fy - pcPos.value.y, pcFacing.value)
  pcPath.value = []
  walking.value = false
  game.openNpcDialogue(npcId)
  rebuildLiveNpcViews(true)
}

/** 統一地格點擊入口：road 走原本格步，大世界走無縫精確點選移動 */
function handleFreeCellPoint(e: MouseEvent, cx: number, cy: number) {
  if (!isFreeWorld.value) return
  if (hasCameraFocus.value) clearCameraFocus()
  if (game.activeAutoRoute) game.cancelAutoRoute()
  const { x: wx, y: wy } = resolveCellClickPos(e, cx, cy)
  const gx = Math.max(0, Math.min(area.value.width - 1, cx))
  const gy = Math.max(0, Math.min(area.value.height - 1, cy))

  // 0. 優先判定是否點擊中地圖上某位 NPC（即使暫停也能點選顯示姓名與「對話」氣泡）
  let hitNpc: NpcSimAgent | undefined
  let bestD = 0.72
  for (const a of npcAgents.values()) {
    if (!isRevealed(area.value, Math.floor(a.fx), Math.floor(a.fy))) continue
    const d = Math.hypot(a.fx - wx, a.fy - wy)
    if (d < bestD) {
      bestD = d
      hitNpc = a
    }
  }
  if (hitNpc) {
    pendingEngageMonsterId.value = null
    pendingTalkNpcId.value = null
    const entry = npcMetaMap.value.get(hitNpc.id)
    if (hitNpc.state !== 'fight') {
      hitNpc.walking = false
      hitNpc.path = []
      hitNpc.bubble = null
      authGoals.delete(hitNpc.id)
      hitNpc.dir = dirFromVector(pcPos.value.x - hitNpc.fx, pcPos.value.y - hitNpc.fy, hitNpc.dir)
    }
    const distToNpc = Math.hypot(hitNpc.fx - pcPos.value.x, hitNpc.fy - pcPos.value.y)
    if (entry && !entry.p.staff) {
      game.pinNpcPosition(hitNpc.id, area.value.key, hitNpc.fx, hitNpc.fy, distToNpc <= TALK_RANGE + 0.65)
    }
    game.focusNpc(hitNpc.id)
    rebuildLiveNpcViews(true)

    if (!game.canFreeMove()) return
    if (distToNpc <= 1.35) {
      pcFacing.value = dirFromVector(hitNpc.fx - pcPos.value.x, hitNpc.fy - pcPos.value.y, pcFacing.value)
      pcPath.value = []
      showClickBeacon(hitNpc.fx, hitNpc.fy)
      return
    }
    // 走到 NPC 面前（或貼牆／隔櫃檯最近可達格），方便點擊頭頂「對話」氣泡立即交談
    const path = findApproachPathToNpc(area.value, pcPos.value, { x: hitNpc.fx, y: hitNpc.fy })
    if (path && path.length) {
      pcPath.value = path
      const goal = path[path.length - 1]!
      showClickBeacon(goal.x, goal.y)
    }
    return
  }

  // 點中其他位置時，若原本有選中／對話中的 NPC 則收起並讓她恢復自由行動
  pendingTalkNpcId.value = null
  if (game.focusedNpcId || game.dialogueNpcId) {
    game.closeNpcDialogue()
    rebuildLiveNpcViews(true)
  }

  if (!game.canFreeMove()) return

  // 1. 若點中近處可互動設施或腳下傳送門，直接觸發互動
  if (handleNearbyCellInteraction(gx, gy)) return

  // 2. 若點中地圖上正在漫遊／守位的活體怪物立繪卡牌（含精靈向上延伸的身軀與委託水晶區，或直接點到該怪物所在格）：走向該怪物並開戰
  // 若玩家明確點中特殊任務目標格（如序章洞窟出口任務點），優先走向任務點不被附近怪物大碰撞盒攔截
  const clickedStoryCell = cellAt(area.value, gx, gy)
  const clickedDirectStoryNode = !!clickedStoryCell?.storyNode && !clickedStoryCell.done
  let hitMonster: MonsterSimAgent | undefined
  let bestMonD = Infinity
  if (!clickedDirectStoryNode) {
    for (const m of monsterAgents.values()) {
      if (!isRevealed(area.value, Math.floor(m.fx), Math.floor(m.fy))) continue
      const sameCell = m.cellX === gx && m.cellY === gy
      const dx = Math.abs(m.fx - wx)
      const inBodyBox = dx <= 0.78 && wy >= m.fy - 1.35 && wy <= m.fy + 0.55
      const d = Math.hypot(m.fx - wx, m.fy - wy)
      if (sameCell || inBodyBox || d < 0.78) {
        const score = sameCell ? d * 0.5 : d
        if (score < bestMonD) {
          bestMonD = score
          hitMonster = m
        }
      }
    }
  }
  if (hitMonster) {
    engageMonsterById(hitMonster.id)
    return
  }

  pendingEngageMonsterId.value = null

  // 4. 一般點擊：算平滑直線／拉直 A* 路線直接滑行過去；若點中遠處不可通行互動點（寶箱／可翻找物件／委託板），自動走到其旁最近可達格
  const clickedCell = cellAt(area.value, gx, gy)
  const isRemoteInteractable = !!clickedCell && (
    clickedCell.kind === 'board'
    || (clickedCell.kind === 'chest' && !clickedCell.done && !clickedCell.lock && !clickedCell.mimic)
    || SEARCHABLE_PROPS.has(clickedCell.kind)
    || clickedCell.kind === 'link'
    || clickedCell.kind === 'stairs_down'
    || clickedCell.kind === 'stairs_up'
    || (!!clickedCell.storyNode && !clickedCell.done)
    || (
      clickedCell.kind === 'weapon_rack'
      && area.value.key === 'sm/sm_deprived_keep'
      && !!game.state?.flags?.deprived_dragon_arrived
      && !game.state?.flags?.deprived_armed
    )
    || !!townQuestForCell(clickedCell)
  )
  const path = findSmoothPath(area.value, pcPos.value, { x: wx, y: wy })
    ?? (isRemoteInteractable ? findApproachPathToNpc(area.value, pcPos.value, { x: gx + 0.5, y: gy + 0.5 }) : null)
  if (!path) {
    bumping.value = false
    requestAnimationFrame(() => {
      bumping.value = true
      clearTimeout(bumpTimer)
      bumpTimer = setTimeout(() => (bumping.value = false), 900)
    })
    return
  }
  if (path.length) {
    pcPath.value = path
    // 點的是遠處寶箱／告示板／可搜物件：走到旁邊停下來後自動補一次互動
    pendingInteract.value = isRemoteInteractable ? { x: gx, y: gy } : null
    const finalPt = path[path.length - 1]!
    showClickBeacon(finalPt.x, finalPt.y)
  }
}

/** 滑鼠左鍵與手機觸控按下瞬間即精確取點（零延遲、不被鏡頭移動吞掉點擊） */
function onCellPointerDown(e: PointerEvent, cx: number, cy: number) {
  if (!isFreeWorld.value) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  if (e.pointerType !== 'mouse' && e.pointerType !== 'touch') return
  lastPointerMoveAt = performance.now()
  handleFreeCellPoint(e, cx, cy)
}

/** 手機單指按住地圖任意方向連續牽引滑行（短按立即尋路、按住超過 150ms 或滑動即進入 60fps 連續方向滑行，鬆手即停） */
const touchHold = {
  active: false,
  pointerId: -1,
  startX: 0,
  startY: 0,
  curX: 0,
  curY: 0,
  startAt: 0,
  steering: false,
}

function resolveViewportTouchDir(): { dx: number; dy: number } | null {
  if (!touchHold.active) return null
  if (!cachedViewportRect) measureViewportMetrics()
  const r = cachedViewportRect
  if (!r || r.width <= 0 || r.height <= 0) return null
  // 直接使用快取視口矩形換算世界座標，避免 60fps 幀循環內 getBoundingClientRect() 觸發強制同步回流
  const c = computeCamRect()
  const sx = scrolling.value ? c.x : 0
  const sy = scrolling.value ? c.y : 0
  const wx = sx + ((touchHold.curX - r.left) / r.width) * c.w
  const wy = sy + ((touchHold.curY - r.top) / r.height) * c.h
  const dx = wx - pcPos.value.x
  const dy = wy - pcPos.value.y
  const d = Math.hypot(dx, dy)
  if (d < 0.35) return null
  return { dx: dx / d, dy: dy / d }
}

function onViewportPointerDown(e: PointerEvent) {
  if (!isFreeWorld.value || e.pointerType !== 'touch' || !e.isPrimary) return
  measureViewportMetrics()
  touchHold.active = true
  touchHold.pointerId = e.pointerId
  touchHold.startX = e.clientX
  touchHold.startY = e.clientY
  touchHold.curX = e.clientX
  touchHold.curY = e.clientY
  touchHold.startAt = performance.now()
  touchHold.steering = false
}

function onViewportPointerMove(e: PointerEvent) {
  if (!touchHold.active || e.pointerId !== touchHold.pointerId) return
  touchHold.curX = e.clientX
  touchHold.curY = e.clientY
  if (!touchHold.steering && Math.hypot(e.clientX - touchHold.startX, e.clientY - touchHold.startY) >= 10) {
    touchHold.steering = true
    pcPath.value = []
    pendingEngageMonsterId.value = null
    pendingTalkNpcId.value = null
    if (game.activeAutoRoute) game.cancelAutoRoute()
    if (game.focusedNpcId || game.dialogueNpcId) game.closeNpcDialogue()
  }
}

function clearTouchHold(e?: PointerEvent) {
  if (e && touchHold.active && e.pointerId !== touchHold.pointerId) return
  if (touchHold.steering) {
    pcPath.value = []
    walking.value = false
  }
  touchHold.active = false
  touchHold.pointerId = -1
  touchHold.steering = false
}

function onCellContextMenu(e: MouseEvent, cx: number, cy: number) {
  if (!game.state || !ownHomeOfArea(game.state, area.value)) return
  const resolved = resolveFurnitureAnchor(area.value, cx, cy)
  if (!resolved?.cell.furniture || furnitureAllowedDirs(resolved.cell.furniture).length <= 1) return
  e.preventDefault()
  const next = nextFurnitureAllowedDir(resolved.cell.furniture, resolved.cell.furnitureDir)
  game.rotateFurnitureAt(resolved.x, resolved.y, next)
}

function onCellClick(e: MouseEvent, cx: number, cy: number) {
  if (!isFreeWorld.value) {
    step(cx, cy)
    return
  }
  // 滑鼠左鍵已在 pointerdown 處理過，避免同一點擊重複觸發；保留觸控與鍵盤觸發
  if (performance.now() - lastPointerMoveAt < 380) return
  handleFreeCellPoint(e, cx, cy)
}

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
}
const pressedKeys = new Set<string>()

function isTypingTarget(target: HTMLElement | null): boolean {
  if (!target) return false
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  return !!target.closest?.('dialog') || !!document.querySelector('dialog[open]')
}

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  if (isTypingTarget(target)) {
    pressedKeys.clear()
    return
  }
  if (game.state?.combat) return
  if ((e.code === 'Space' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (!isFreeWorld.value) return
    e.preventDefault()
    if (e.repeat) return
    game.toggleWorldPause()
    if (game.worldPaused) {
      pressedKeys.clear()
      pcPath.value = []
      pendingEngageMonsterId.value = null
      walking.value = false
    }
    return
  }
  if (isFreeWorld.value && game.worldPaused) {
    if (KEYS[e.key] || e.key === 'e' || e.key === 'E') e.preventDefault()
    return
  }
  if ((e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (cellAt(area.value, pos.value.x, pos.value.y)?.kind !== 'link') return
    e.preventDefault()
    pcPath.value = []
    game.crossLink()
    return
  }
  const dir = KEYS[e.key]
  if (!dir) return
  e.preventDefault()
  if (!isFreeWorld.value) {
    game.move(dir[0], dir[1])
    return
  }
  pressedKeys.add(e.key)
  pcPath.value = []
  if (game.activeAutoRoute) game.cancelAutoRoute()
  pendingEngageMonsterId.value = null
  pendingTalkNpcId.value = null
}

function onKeyUp(e: KeyboardEvent) {
  if (KEYS[e.key]) pressedKeys.delete(e.key)
}

function onWindowBlur() {
  pressedKeys.clear()
}

// ---- 60fps 連續自由移動＋實時世界時鐘（每現實 1 秒 = +2 遊戲分鐘）＋NPC 獨立自主漫步主循環 ----
// 即時時鐘：基礎每秒跳動一次（1s = +1 分鐘），點擊加速後每秒推進 game.timeSpeed 分鐘（1×／2×／4×／8×）
const REALTIME_MIN_INTERVAL_SEC = 1.0
const MOBILE_WALK_CLOCK_INTERVAL_SEC = 2.4
let simRaf: number | undefined
let lastFrameTs = 0
let lastNpcSyncTs = 0
let lastDialogCheckTs = 0
let cachedDialogOpen = false
let cachedViewportHidden = false
let clockAccumSec = 0
const movingClockIds = new Set<string>()

watch(() => [game.focusedNpcId, game.dialogueNpcId] as const, () => {
  rebuildLiveNpcViews(true)
})

watch(() => game.npcMapCommand, (cmd) => {
  if (!cmd) return
  const entry = npcMetaMap.value.get(cmd.npcId)
  const agent = npcAgents.get(cmd.npcId)
  const targetPt = agent
    ? { x: agent.fx, y: agent.fy }
    : entry
      ? { x: entry.p.x + 0.5, y: entry.p.y + 0.5 }
      : null
  if (!targetPt) return

  if (cmd.kind === 'pan') {
    overview.value = false
    cameraFocusSpot.value = null
    cameraFocusNpcId.value = cmd.npcId
    game.focusNpc(cmd.npcId)
    applyCameraAndTokenDom(true)
    rebuildLiveNpcViews(true)
    showClickBeacon(targetPt.x, targetPt.y)
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => applyCameraAndTokenDom(true))
    }
    return
  }

  // kind === 'walk'：切回主角視角，沿大世界連續平滑路徑正常步行過去（絕不逐格瞬移）
  cameraFocusNpcId.value = null
  cameraFocusSpot.value = null
  game.cancelAutoRoute()
  overview.value = false
  pendingEngageMonsterId.value = null
  pendingTalkNpcId.value = null
  if (agent && agent.state !== 'fight') {
    agent.walking = false
    agent.path = []
    agent.bubble = null
    authGoals.delete(cmd.npcId)
    agent.dir = dirFromVector(pcPos.value.x - agent.fx, pcPos.value.y - agent.fy, agent.dir)
  }
  const distToNpc = Math.hypot(targetPt.x - pcPos.value.x, targetPt.y - pcPos.value.y)
  if (entry && !entry.p.staff) {
    game.pinNpcPosition(cmd.npcId, area.value.key, targetPt.x, targetPt.y, distToNpc <= TALK_RANGE + 0.65)
  }
  game.focusNpc(cmd.npcId)
  applyCameraAndTokenDom(true)
  rebuildLiveNpcViews(true)

  if (!isFreeWorld.value) {
    if (entry) game.walkTo(entry.p.x, entry.p.y)
    return
  }
  if (game.worldPaused) game.setWorldPaused(false)
  if (!game.canFreeMove()) return
  if (distToNpc <= TALK_RANGE + 0.55) {
    pcFacing.value = dirFromVector(targetPt.x - pcPos.value.x, targetPt.y - pcPos.value.y, pcFacing.value)
    pcPath.value = []
    showClickBeacon(targetPt.x, targetPt.y)
    game.openNpcDialogue(cmd.npcId)
    return
  }
  pendingTalkNpcId.value = cmd.npcId
  const path = findApproachPathToNpc(area.value, pcPos.value, targetPt)
  if (path && path.length) {
    pcPath.value = path
    showClickBeacon(path[path.length - 1]!.x, path[path.length - 1]!.y)
  }
})

function findBestGoalPoint(a: typeof area.value, gx: number, gy: number): Vec2 {
  const c = cellAt(a, gx, gy)
  if (walkable(c)) return { x: gx + 0.5, y: gy + 0.5 }
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const
  let best: { pt: Vec2; dist: number } | null = null
  for (const [dx, dy] of dirs) {
    const nx = gx + dx
    const ny = gy + dy
    if (nx < 0 || ny < 0 || nx >= a.width || ny >= a.height) continue
    if (!walkable(cellAt(a, nx, ny))) continue
    const pt = { x: nx + 0.5, y: ny + 0.5 }
    const d = Math.hypot(pt.x - pcPos.value.x, pt.y - pcPos.value.y)
    if (!best || d < best.dist) best = { pt, dist: d }
  }
  return best ? best.pt : { x: gx + 0.5, y: gy + 0.5 }
}

function onAutoRouteSegmentReached() {
  const route = game.activeAutoRoute
  if (!route) return
  const step = route.steps[route.index]
  if (!step || step.areaKey !== area.value.key) {
    game.cancelAutoRoute()
    return
  }
  // 先把主角邏輯格對齊到目標格，確保門與建築互動按鈕立刻生效
  freeSyncing = true
  const stopped = game.syncFreeCell(step.x, step.y, 0.25)
  freeSyncing = false
  if (stopped) {
    game.cancelAutoRoute()
    return
  }
  if (step.crossAfter) {
    const blocked = game.state ? linkEntryBlock(game.state) : null
    if (blocked) {
      game.cancelAutoRoute()
      game.blockedOnMap(blocked.reason)
      return
    }
    const nextIdx = route.index + 1
    if (nextIdx >= route.steps.length) {
      game.cancelAutoRoute()
      return
    }
    route.index = nextIdx
    const prevKey = area.value.key
    game.crossLink()
    // 若跨門未成功換區，避免卡死循環
    if (area.value.key === prevKey) {
      game.cancelAutoRoute()
    }
    return
  }
  const destLabel = route.label
  game.cancelAutoRoute()
  showClickBeacon(step.x + 0.5, step.y + 0.5)
  const s = game.state
  const runnable = s
    ? s.quests.find((q) => q.status === 'accepted' && q.area !== 'dungeon' && questRunnableHere(s, { ...q, spot: questSpot(q) }))
    : undefined
  if (runnable) {
    game.flash(`🧭 已抵達：${destLabel}（可打開「場所」或點擊執行委託「${runnable.title}」）`, 3600)
  } else {
    game.flash(`🧭 已抵達：${destLabel}`, 2200)
  }
}

function startAutoRouteSegment() {
  const route = game.activeAutoRoute
  if (!route) return
  const step = route.steps[route.index]
  if (!step || step.areaKey !== area.value.key) {
    game.cancelAutoRoute()
    return
  }
  if (!isFreeWorld.value) {
    game.walkTo(step.x, step.y)
    game.cancelAutoRoute()
    return
  }
  if (game.worldPaused) game.setWorldPaused(false)
  if (!game.canFreeMove()) {
    game.cancelAutoRoute()
    return
  }
  const goalPt = findBestGoalPoint(area.value, step.x, step.y)
  const dist = Math.hypot(goalPt.x - pcPos.value.x, goalPt.y - pcPos.value.y)
  if (dist <= 0.48) {
    pcPath.value = []
    onAutoRouteSegmentReached()
    return
  }
  const path = findSmoothPath(area.value, pcPos.value, goalPt)
  if (path && path.length) {
    pcPath.value = path
    showClickBeacon(path[path.length - 1]!.x, path[path.length - 1]!.y)
    return
  }
  game.cancelAutoRoute()
  game.blockedOnMap(`暫時找不到前往「${route.label}」的可行道路`)
}

watch(() => game.placeMapCommand, (cmd) => {
  if (!cmd) return
  if (cmd.kind === 'pan') {
    overview.value = false
    cameraFocusNpcId.value = null
    cameraFocusSpot.value = { x: cmd.x + 0.5, y: cmd.y + 0.5, label: cmd.label }
    applyCameraAndTokenDom(true)
    showClickBeacon(cmd.x + 0.5, cmd.y + 0.5)
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => applyCameraAndTokenDom(true))
    }
    return
  }
  // kind === 'walk'：切回主角視角，啟動建築平滑步行自動尋路（支援同城跨門連續步行）
  cameraFocusNpcId.value = null
  cameraFocusSpot.value = null
  overview.value = false
  pendingEngageMonsterId.value = null
  pendingTalkNpcId.value = null
  game.focusNpc(null)
  applyCameraAndTokenDom(true)
  startAutoRouteSegment()
})

watch(() => [game.inCampMap, Boolean(game.campTheatre), Boolean(game.state?.road), area.value.kind] as const, () => {
  void nextTick(() => {
    if (viewportRo) {
      const roadFloat = wrapEl.value?.closest('.wc3-hoist-rig')?.querySelector('.road-float')
      if (roadFloat) viewportRo.observe(roadFloat)
      const mobileRoad = wrapEl.value?.closest('section.map')?.querySelector('.road-panel')
      if (mobileRoad) viewportRo.observe(mobileRoad)
    }
    onViewportLayoutChange()
    window.setTimeout(() => onViewportLayoutChange(), 80)
  })
})

watch(() => game.worldPaused, (paused) => {
  if (paused) {
    pressedKeys.clear()
    pcPath.value = []
    game.cancelAutoRoute()
    pendingEngageMonsterId.value = null
    if (walking.value) walking.value = false
    clockAccumSec = 0
  }
})

watch([() => area.value.key, scrolling, overview], () => {
  clockAccumSec = 0
  rebuildLiveNpcViews(true)
  rebuildLiveMonsterViews(true)
  requestAnimationFrame(() => {
    measureAvailableMapHeight()
    measureViewportMetrics()
    lastAppliedMapTf = ''
    lastAppliedPcTf = ''
    applyCameraAndTokenDom(true)
    applyFollowerDom()
    applyLiveEntityDom()
  })
})

function runSimFrame(ts: number) {
  simRaf = requestAnimationFrame(runSimFrame)
  if (typeof document !== 'undefined' && document.hidden) return
  if (typeof document !== 'undefined' && ts - lastDialogCheckTs >= 220) {
    lastDialogCheckTs = ts
    cachedDialogOpen = !!document.querySelector('dialog[open]')
    cachedViewportHidden = !!viewportEl.value && viewportEl.value.offsetParent === null
  }
  // 全屏過場動畫播映或 2D 地圖板被新手村 3D 街道／收起賞桌遮擋隱藏時，暫停底層物理與 NPC 模擬（以 220ms 快取避開 60fps 強制回流）
  if (game.state?.pendingCutscene || cachedViewportHidden) {
    lastFrameTs = ts
    clockAccumSec = 0
    return
  }
  const rawDt = lastFrameTs ? Math.min(1, Math.max(0, (ts - lastFrameTs) / 1000)) : 0.016
  const dt = Math.min(0.05, rawDt)
  lastFrameTs = ts

  if (!isFreeWorld.value || !game.state || game.state.combat) {
    clockAccumSec = 0
    return
  }
  if (game.worldPaused || cachedDialogOpen || !game.canFreeMove()) {
    pressedKeys.clear()
    clearTouchHold()
    if (walking.value) walking.value = false
    if (pcPath.value.length) pcPath.value = []
    clockAccumSec = 0
    return
  }

  // 1) 主角連續移動（按住鍵盤 8 向滑行／手機按住牽引滑行優先，否則跟隨點擊平滑路徑）
  let moved = 0
  let moveDx = 0
  let moveDy = 0
  let didCrossCell = false
  let didShiftView = false

  let kx = 0
  let ky = 0
  for (const k of pressedKeys) {
    const v = KEYS[k]
    if (v) {
      kx += v[0]
      ky += v[1]
    }
  }
  if (kx === 0 && ky === 0 && touchHold.active) {
    if (!touchHold.steering && ts - touchHold.startAt >= 150) {
      touchHold.steering = true
      pcPath.value = []
      pendingEngageMonsterId.value = null
      pendingTalkNpcId.value = null
      if (game.activeAutoRoute) game.cancelAutoRoute()
    }
    if (touchHold.steering) {
      const tdir = resolveViewportTouchDir()
      if (tdir) {
        kx = tdir.dx
        ky = tdir.dy
      }
    }
  }

  if (kx !== 0 || ky !== 0) {
    if (cameraFocusNpcId.value || cameraFocusSpot.value) {
      cameraFocusNpcId.value = null
      cameraFocusSpot.value = null
    }
    const len = Math.hypot(kx, ky)
    const step = PC_SPEED * dt
    const res = slideMove(area.value, pcPos.value, (kx / len) * step, (ky / len) * step)
    moveDx = res.pos.x - pcPos.value.x
    moveDy = res.pos.y - pcPos.value.y
    pcPos.value = res.pos
    moved = res.moved
    pcFacing.value = dirFromVector(kx, ky, pcFacing.value)
  } else if (pcPath.value.length) {
    // 恆速多路點推進：同一幀抵達拐點後把剩餘步長無縫接續到下一段，徹底消除每個拐點的降速微頓
    const path = pcPath.value
    let idx = 0
    let remaining = PC_SPEED * dt
    let blocked = false
    while (remaining > 1e-4 && idx < path.length) {
      const target = path[idx]!
      const dx = target.x - pcPos.value.x
      const dy = target.y - pcPos.value.y
      const dist = Math.hypot(dx, dy)
      if (dist <= remaining + 0.015) {
        const res = slideMove(area.value, pcPos.value, dx, dy)
        const sdx = res.pos.x - pcPos.value.x
        const sdy = res.pos.y - pcPos.value.y
        moveDx += sdx
        moveDy += sdy
        moved += res.moved
        pcPos.value = res.pos
        remaining = Math.max(0, remaining - Math.max(dist, res.moved))
        idx++
        if (res.blocked && res.moved < 1e-4) {
          blocked = true
          break
        }
      } else {
        const res = slideMove(area.value, pcPos.value, (dx / dist) * remaining, (dy / dist) * remaining)
        const sdx = res.pos.x - pcPos.value.x
        const sdy = res.pos.y - pcPos.value.y
        moveDx += sdx
        moveDy += sdy
        moved += res.moved
        pcPos.value = res.pos
        if (res.blocked) blocked = true
        break
      }
    }
    if (blocked) {
      pcPath.value = []
      pendingInteract.value = null
      game.cancelAutoRoute()
    } else if (idx > 0) {
      pcPath.value = idx >= path.length ? [] : path.slice(idx)
      if (!pcPath.value.length && game.activeAutoRoute) {
        onAutoRouteSegmentReached()
      }
      if (!pcPath.value.length) runPendingInteract()
    }
    if (moved > 1e-4) pcFacing.value = dirFromVector(moveDx, moveDy, pcFacing.value)
  }

  if (moved > 1e-4) {
    didShiftView = applyCameraAndTokenDom()
    walking.value = true
    distAccum += moved
    const gx = Math.max(0, Math.min(area.value.width - 1, Math.floor(pcPos.value.x)))
    const gy = Math.max(0, Math.min(area.value.height - 1, Math.floor(pcPos.value.y)))
    if (gx !== pos.value.x || gy !== pos.value.y || distAccum >= 1.0) {
      didCrossCell = true
      const d = distAccum
      distAccum = 0
      freeSyncing = true
      const stopped = game.syncFreeCell(gx, gy, Math.max(0.25, d))
      freeSyncing = false
      if (stopped) {
        pcPath.value = []
        pressedKeys.clear()
        clearTouchHold()
        walking.value = false
        pendingEngageMonsterId.value = null
        game.cancelAutoRoute()
      }
    }
  } else if (walking.value) {
    walking.value = false
  }

  // 1.2) 實時世界時鐘（每秒固定跳動一次，基礎 +1 分鐘，加速倍率 1×／2×／4×／8× 直接放大每次跳幅）
  // 絕不因持續捲動視口（didShiftView）或連續跨格餓死時鐘；僅在跨格當幀短暫延讓最多 100ms 避免同幀雙重開銷
  if (game.dialogueNpcId) {
    clockAccumSec = 0
  } else {
    clockAccumSec += rawDt
    const clockReady = clockAccumSec >= REALTIME_MIN_INTERVAL_SEC && (!didCrossCell || clockAccumSec >= REALTIME_MIN_INTERVAL_SEC + 0.1)
    if (clockReady) {
      const ticks = Math.min(3, Math.floor(clockAccumSec / REALTIME_MIN_INTERVAL_SEC))
      if (ticks > 0) {
        clockAccumSec -= ticks * REALTIME_MIN_INTERVAL_SEC
        const speed = Math.max(1, game.timeSpeed ?? 1)
        game.tickRealtimeClock(ticks * speed)
      }
    }
  }

  // 1.5) 更新領隊身後最多 3 名跟隨隊友的平滑軌跡與四方向步行姿態
  updateFreeFollowers(dt, moved > 1e-4)

  // 2) 活體怪物與冒險者／NPC 完整生態推進（地下城守位不動、野外漫遊、2格偵測交戰彈支援、絕不主動追擊玩家）
  if ((npcAgents.size > 0 || monsterAgents.size > 0) && !overview.value) {
    const t = game.state.time
    const curKey = area.value.key
    const clockKey = `${curKey}|${t.day}:${t.hour ?? 0}:${t.minute ?? 0}`
    if (clockKey !== lastAuthSyncClockKey) {
      lastAuthSyncClockKey = clockKey
      syncAuthoritativeNpcPositions(false, ts, false)
    } else if (pendingAuthRepath) {
      syncAuthoritativeNpcPositions(false, ts, true)
    }
    stepAuthGoalWalks(dt, ts)
    // 僅鎖定此刻正在沿 authGoals 追趕新時鐘座標的 NPC，以及正在被玩家選中／對話中的 NPC（停步面向主角不動）
    movingClockIds.clear()
    for (const id of authGoals.keys()) movingClockIds.add(id)
    const lockedNpcId = game.dialogueNpcId ?? game.focusedNpcId
    if (lockedNpcId) {
      const locked = npcAgents.get(lockedNpcId)
      if (!locked) {
        game.closeNpcDialogue()
        pendingTalkNpcId.value = null
      } else {
        movingClockIds.add(lockedNpcId)
        authGoals.delete(lockedNpcId)
        if (locked.state !== 'fight') {
          locked.walking = false
          locked.path = []
          locked.bubble = null
          locked.dir = dirFromVector(pcPos.value.x - locked.fx, pcPos.value.y - locked.fy, locked.dir)
        }
        const distLocked = Math.hypot(locked.fx - pcPos.value.x, locked.fy - pcPos.value.y)
        // 若剛點擊了遠處 NPC 的「對話」氣泡且已自動走到互動範圍內（含隔著吧台／櫃檯），立即面對面展開頂部對話行動框
        const talkReady = distLocked <= TALK_RANGE + 0.25 || (!pcPath.value.length && distLocked <= TALK_RANGE + 0.65)
        if (pendingTalkNpcId.value === lockedNpcId && talkReady) {
          pendingTalkNpcId.value = null
          pcPath.value = []
          walking.value = false
          pcFacing.value = dirFromVector(locked.fx - pcPos.value.x, locked.fy - pcPos.value.y, pcFacing.value)
          const entry = npcMetaMap.value.get(lockedNpcId)
          if (entry && !entry.p.staff) {
            game.pinNpcPosition(lockedNpcId, area.value.key, locked.fx, locked.fy, true)
          }
          game.openNpcDialogue(lockedNpcId)
        } else if (pendingTalkNpcId.value === lockedNpcId && !pcPath.value.length && !walking.value && distLocked > TALK_RANGE + 0.55) {
          pendingTalkNpcId.value = null
        } else if (pressedKeys.size > 0 && distLocked > 3.6 && pendingTalkNpcId.value !== lockedNpcId) {
          // 玩家主動用方向鍵／WASD 走遠時自動解除對話鎖定
          game.closeNpcDialogue()
        }
      }
    }
    tickWorldEcosystem(
      area.value,
      npcAgents,
      monsterAgents,
      dt,
      pcPos.value,
      walking.value,
      movingClockIds,
      lockedNpcId,
      isMobile.value ? { maxPathfinds: 2, simRadius: 15 } : { maxPathfinds: 6 },
    )
    // 滿幀 60fps+ 直寫所有 NPC 與怪物 GPU 座標，徹底消除 18fps 跳格卡頓感
    applyLiveEntityDom()
    if (cameraFocusNpcId.value) {
      if (!resolveNpcCameraTarget(cameraFocusNpcId.value)) {
        cameraFocusNpcId.value = null
      }
      applyCameraAndTokenDom()
    }
    // 僅當朝向／步態／氣泡／進出視野改變時才更新 Vue 視圖列表（絕大多數幀 0 DOM 修補；手機步行時溫和拉寬檢查間隔）
    const npcViewInterval = isMobile.value && (moved > 1e-4 || walking.value) ? 110 : 55
    if (ts - lastNpcSyncTs >= npcViewInterval) {
      lastNpcSyncTs = ts
      rebuildLiveNpcViews()
      rebuildLiveMonsterViews()
    }
  }

  // 3) 玩家主動靠近目標怪物或主動移動碰撞活體怪物時開戰（原地不動絕不會被路過怪物強拉開戰）
  if (monsterAgents.size > 0 && game.canFreeMove()) {
    if (pendingEngageMonsterId.value) {
      const targetMon = monsterAgents.get(pendingEngageMonsterId.value)
      if (!targetMon) {
        pendingEngageMonsterId.value = null
      } else {
        const d = Math.hypot(targetMon.fx - pcPos.value.x, targetMon.fy - pcPos.value.y)
        if (d <= 1.15) {
          pendingEngageMonsterId.value = null
          pcPath.value = []
          walking.value = false
          requestEngageMonster(targetMon)
          return
        }
        // 若目標活體怪物在漫遊中，每 280ms 追蹤刷新一次最新位置
        if (!targetMon.stationary && ts - lastMonsterRepathTs >= 280) {
          lastMonsterRepathTs = ts
          const p = findSmoothPath(area.value, pcPos.value, { x: targetMon.fx, y: targetMon.fy })
          if (p && p.length) pcPath.value = p
        }
      }
    } else if (moved > 1e-4 && ts >= dismissedDungeonEngageUntil) {
      for (const m of monsterAgents.values()) {
        if (!isRevealed(area.value, Math.floor(m.fx), Math.floor(m.fy))) continue
        // NPC 常規勢均力敵交戰中的怪物不可助戰，玩家經過時不強行碰撞卡停
        if (m.state === 'fight' && m.engagedAllyIds.length > 0 && !m.canAssist) continue
        if (Math.hypot(m.fx - pcPos.value.x, m.fy - pcPos.value.y) <= 0.62) {
          pcPath.value = []
          pressedKeys.clear()
          walking.value = false
          requestEngageMonster(m)
          return
        }
      }
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('pointerup', clearTouchHold)
  window.addEventListener('pointercancel', clearTouchHold)
  window.addEventListener('resize', onViewportLayoutChange, { passive: true })
  window.addEventListener('scroll', onViewportLayoutChange, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    viewportRo = new ResizeObserver(onViewportLayoutChange)
    if (viewportEl.value) viewportRo.observe(viewportEl.value)
    const stage = wrapEl.value?.closest('.wc3-hoist-stage')
    if (stage) viewportRo.observe(stage)
    const rig = wrapEl.value?.closest('.wc3-hoist-rig')
    if (rig) {
      const roadFloat = rig.querySelector('.road-float')
      if (roadFloat) viewportRo.observe(roadFloat)
    }
    const mobileShell = wrapEl.value?.closest('section.map')
    if (mobileShell) {
      viewportRo.observe(mobileShell)
      const mobileRoad = mobileShell.querySelector('.road-panel')
      if (mobileRoad) viewportRo.observe(mobileRoad)
    }
    const board = wrapEl.value?.closest('.parchment-board')
    const boardHead = board?.querySelector('.board-head')
    if (boardHead) viewportRo.observe(boardHead)
    const boardSlate = board?.querySelector('.board-slate-card')
    if (boardSlate) viewportRo.observe(boardSlate)
  }
  const heightChanged = measureAvailableMapHeight()
  measureViewportMetrics()
  applyCameraAndTokenDom(true)
  applyFollowerDom()
  applyLiveEntityDom()
  if (heightChanged) {
    void nextTick(() => {
      measureViewportMetrics()
      lastAppliedMapTf = ''
      lastAppliedPcTf = ''
      applyCameraAndTokenDom(true)
      applyFollowerDom()
      applyLiveEntityDom()
    })
  }
  if (typeof requestAnimationFrame !== 'undefined') {
    simRaf = requestAnimationFrame(runSimFrame)
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('pointerup', clearTouchHold)
  window.removeEventListener('pointercancel', clearTouchHold)
  window.removeEventListener('resize', onViewportLayoutChange)
  window.removeEventListener('scroll', onViewportLayoutChange)
  viewportRo?.disconnect()
  viewportRo = null
  clearTouchHold()
  if (simRaf !== undefined) cancelAnimationFrame(simRaf)
})
</script>

<template>
  <div ref="wrapEl" class="map-wrap">
    <div v-if="canScroll || (isMobile && props.showWorldMapBtn)" class="cam-bar small">
      <span class="cam-info">
        <strong v-if="subDistrict" class="cam-district" :title="subDistrict">{{ subDistrict }}</strong>
        <span
          v-if="atmosphere.outdoor"
          class="atmo-pill"
          :class="`phase-${atmosphere.phase}`"
          :title="`目前時段：${atmosphere.phaseLabel}・${atmosphere.weatherLabel}`"
        >
          {{ atmosphere.phaseIcon }} {{ atmosphere.phaseLabel }}・{{ atmosphere.weatherLabel }}
        </span>
        <span class="muted cam-coords">（{{ pos.x }}, {{ pos.y }} / {{ area.width }}×{{ area.height }}・此區 {{ game.hereBase.length }} 人）</span>
      </span>
      <span class="cam-actions">
        <button
          v-if="isFreeWorld && !game.state?.combat"
          type="button"
          class="small ghost cam-toggle cam-pause"
          :class="{ active: game.worldPaused }"
          :aria-pressed="game.worldPaused"
          :title="game.worldPaused ? '繼續世界時間與行動（空白鍵 Space）' : '暫停世界時間與所有人移動（空白鍵 Space）'"
          @click="game.toggleWorldPause()"
        >
          {{ game.worldPaused ? '▶ 繼續' : '⏸ 暫停' }}
        </button>
        <button v-if="canScroll" class="small ghost cam-toggle" :title="overview ? '切換回跟隨主角的 11×7 視野' : '切換查看完整地圖全貌'" @click="overview = !overview">
          <GameIcon :name="overview ? 'search' : 'map'" :size="12" />{{ overview ? '跟隨視角' : '全景概覽' }}
        </button>
        <button
          v-if="isMobile && props.showWorldMapBtn"
          type="button"
          class="small ghost cam-toggle cam-world-map"
          title="打開世界地圖"
          @click="emit('openWorldMap')"
        >
          <GameIcon name="world" :size="12" />世界地圖
        </button>
      </span>
    </div>

    <div class="stage">
      <button
        v-if="isFreeWorld && game.worldPaused"
        type="button"
        class="pause-banner small"
        title="點擊或按空白鍵（Space）繼續"
        @click="game.setWorldPaused(false)"
      >
        ⏸ 時間已暫停（按空白鍵繼續）
      </button>
      <button
        v-if="hasCameraFocus && scrolling"
        type="button"
        class="focus-cam-banner small"
        :class="{ 'below-pause': isFreeWorld && game.worldPaused }"
        title="點擊將大地圖鏡頭切回主角身邊"
        @click="clearCameraFocus()"
      >
        👁 正在聚焦：{{ cameraFocusLabel }} · 回到主角
      </button>
      <button
        v-else-if="game.activeAutoRoute && isFreeWorld && !game.worldPaused"
        type="button"
        class="autoroute-banner small"
        title="點擊立即停止自動尋路"
        @click="pcPath = []; game.cancelAutoRoute()"
      >
        🧭 正在前往：{{ game.activeAutoRoute.label }} · 點擊取消
      </button>
      <Transition name="bump-tip" mode="out-in">
        <span v-if="bumping" key="bumping" class="bump-tip small">{{ game.bumpText || '那邊走不過去' }}</span>
        <button v-else-if="linkTo && !game.worldPaused" key="link" class="bump-tip go small" :title="`${linkVerb}${linkTo}（E）`" @click="game.crossLink()">{{ isMobile ? '點這裡' : '按 E 或點這裡' }}{{ linkVerb }}{{ linkTo }}</button>
        <span v-else-if="dark" key="dark" class="bump-tip small">一片漆黑：看不見遠處，但走過的路照樣記得——點過去就會邊走邊揭開腳下</span>
      </Transition>
      <Teleport to="body">
        <Transition name="prologue-hint" mode="out-in">
          <div
            v-if="prologueHint && !prologueHintCollapsed"
            :key="`hint-${prologueHint.step}-${prologueHint.title}`"
            class="prologue-hint-bubble"
            role="status"
            aria-live="polite"
          >
            <div class="ph-top">
              <span class="ph-beacon" aria-hidden="true">✦</span>
              <span class="ph-badge">序章指引 {{ prologueHint.step }}/{{ prologueHint.total }}</span>
              <button
                type="button"
                class="ph-collapse"
                title="暫時收起指引氣泡（下一步會自動展開）"
                @click.stop="prologueHintCollapsed = true"
              >
                收起
              </button>
            </div>
            <strong class="ph-title">{{ prologueHint.title }}</strong>
            <p class="ph-detail">{{ prologueHint.detail }}</p>
            <p v-if="prologueHint.tip" class="ph-tip">💡 {{ prologueHint.tip }}</p>
          </div>
          <button
            v-else-if="prologueHint && prologueHintCollapsed"
            key="hint-pill"
            type="button"
            class="prologue-hint-pill"
            :title="`展開序章指引：${prologueHint.title}`"
            @click.stop="prologueHintCollapsed = false"
          >
            <span class="ph-pill-star" aria-hidden="true">✦</span>
            <span>序章指引 {{ prologueHint.step }}/{{ prologueHint.total }} · {{ prologueHint.title }}</span>
          </button>
        </Transition>
      </Teleport>
      <div
        :key="area.key"
        ref="viewportEl"
        class="map-viewport"
        :class="{ zoomed: scrolling, compact: overview, 'free-world': isFreeWorld, 'world-paused': game.worldPaused }"
        :style="mapViewStyle"
        @pointerdown="onViewportPointerDown"
        @pointermove="onViewportPointerMove"
        @pointerup="clearTouchHold"
        @pointercancel="clearTouchHold"
      >
        <!-- 視口邊緣探索提示箭頭 -->
        <span v-if="edges.n" class="edge n" aria-hidden="true">▲</span>
        <span v-if="edges.s" class="edge s" aria-hidden="true">▼</span>
        <span v-if="edges.w" class="edge w" aria-hidden="true">◀</span>
        <span v-if="edges.e" class="edge e" aria-hidden="true">▶</span>
        <!-- 追蹤中的委託／任務不在這張圖、在迷霧裡或在視口外：邊緣箭頭指著該走的方位 -->
        <span v-if="pointerArrow" class="quest-pointer" :style="pointerArrowStyle" :title="pointerArrow.text">
          <span class="qp-arrow" aria-hidden="true">➤</span>
          <span class="qp-text">{{ pointerArrow.text }}</span>
        </span>
        <div ref="mapEl" class="map">
        <!-- 建築名牌：每棟只在屋頂最上面那一行掛一個，不吃點擊（放在 .map 直屬層，不被內層遮罩裁掉） -->
        <template v-if="buildingLabels.length">
          <span
            v-for="b in buildingLabels"
            :key="b.id"
            class="bldg-name"
            :class="[`al-${b.align}`, { 'al-in': b.inTop }]"
            :style="{ left: `${b.left}%`, top: `${b.top}%` }"
            aria-hidden="true"
          >{{ b.name }}</span>
        </template>
        <!-- 無縫點擊目標地面漣漪 -->
        <span
          v-if="isFreeWorld && clickBeacon"
          :key="clickBeacon.key"
          class="click-beacon"
          :style="{ '--bx': clickBeacon.x, '--by': clickBeacon.y }"
          aria-hidden="true"
        />
        <!-- 晨光城整棟高清像素建築浮層（依底邊 Y 軸與人物自然前後遮擋，不攔截點擊） -->
        <template v-if="dawnlightBuildingOverlays.length">
          <span
            v-for="b in dawnlightBuildingOverlays"
            :key="b.id"
            class="dawnlight-bldg"
            :style="{
              '--bx': b.left,
              '--by': b.top,
              '--bw': b.width,
              '--bh': b.height,
              zIndex: b.zIndex,
            }"
            aria-hidden="true"
          >
            <img :src="b.src" :alt="b.name" loading="lazy" decoding="async" />
          </span>
          <template v-for="b in dawnlightBuildingOverlays" :key="`${b.id}-pin`">
            <span
              v-if="b.doorX != null && b.doorY != null"
              class="dawnlight-door-pin"
              :class="{ quest: b.quest }"
              :style="{ '--dx': b.doorX, '--dy': b.doorY, zIndex: b.zIndex + 1 }"
              aria-hidden="true"
            >{{ b.quest ? '★' : '' }}</span>
          </template>
        </template>
        <!-- 晨光城大型室外景觀道具浮層（噴泉、四季樹木、市集棚攤、水井、篷車） -->
        <template v-if="dawnlightPropOverlays.length">
          <span
            v-for="p in dawnlightPropOverlays"
            :key="p.key"
            class="dawnlight-prop"
            :style="{
              '--px': p.left,
              '--py': p.top,
              '--pw': p.width,
              '--ph': p.height,
              zIndex: p.zIndex,
            }"
            aria-hidden="true"
          >
            <img :src="p.src" alt="" loading="lazy" decoding="async" />
          </span>
        </template>
        <!-- 跟隨隊友精靈層（自由模式由 applyFollowerDom 60fps 獨佔 transform，絕不觸發 Vue 整組件重繪） -->
        <span
          v-for="f in followerViews"
          :key="f.id"
          :ref="(el) => bindFollowerEl(f.id, el as HTMLElement | null)"
          class="token follower-token"
          :class="{ walking: f.walking, free: isFreeWorld }"
          :style="isFreeWorld ? undefined : { '--x': f.x, '--y': f.y, zIndex: f.zIndex }"
          :title="`${f.name}（跟隨中）`"
        >
          <img class="pc-sprite follower-sprite" :src="f.url" :alt="f.name" />
        </span>
        <!-- 劇情引路士兵：僅為不阻擋走格的演出，座標進度隨存檔保留 -->
        <span
          v-if="assemblyGuide && assemblyGuardUrl"
          class="token assembly-guide"
          :style="{ '--x': scrolling ? assemblyGuide.x : assemblyGuide.x - view.x, '--y': scrolling ? assemblyGuide.y : assemblyGuide.y - view.y }"
          title="押解士兵巴倫：跟我到集合點"
          aria-label="押解士兵巴倫正帶路前往集合點"
        >
          <span class="assembly-guide-label">跟我來！</span>
          <img class="pc-sprite follower-sprite" :src="assemblyGuardUrl" alt="押解士兵巴倫" />
        </span>
        <!-- 主控領隊：在地圖坐標中自由漫步，由 60fps 幀循環直寫 GPU transform 零重繪 -->
        <span
          ref="pcTokenEl"
          class="token"
          :class="[glow, { bump: bumping, walking, free: isFreeWorld }]"
          :style="isFreeWorld ? undefined : { '--x': scrolling ? pos.x : pos.x - view.x, '--y': scrolling ? pos.y : pos.y - view.y }"
          :title="activeLeaderVisual ? `${activeLeaderVisual.name}（主控）` : '主角'"
        >
          <img v-if="pcUrl" class="pc-sprite" :src="pcUrl" :alt="activeLeaderVisual?.name ?? '主角'" />
          <span v-else class="me"><GameIcon name="user" /></span>
        </span>
        <!-- 自主漫遊 NPC 浮動精靈層（座標與景深完全由 bindNpcEl + applyLiveEntityDom 獨佔，徹底根除 Vue 重繪回退閃現！） -->
        <template v-if="isFreeWorld && !overview">
          <span
            v-for="npc in liveNpcs"
            :key="npc.id"
            :ref="(el) => bindNpcEl(npc.id, el as HTMLElement | null)"
            class="live-npc"
            :class="{ walking: npc.walking, fighting: npc.fighting, fleeing: npc.fleeing, 'in-squad': npc.inSquad, hostile: npc.hostile, quest: npc.quest, focused: npc.focused, talking: npc.talking }"
            :title="npc.label"
          >
            <span v-if="npc.focused" class="npc-focus-stack">
              <button
                type="button"
                class="npc-talk-bubble"
                :class="{ active: npc.talking }"
                :title="npc.talking ? `正在與 ${npc.name} 對話` : `與 ${npc.name} 對話`"
                @pointerdown.stop
                @click.stop="onTalkBubbleClick(npc.id)"
              >
                <GameIcon name="message" :size="11" class="talk-ico" />
                <span>{{ npc.talking ? '對話中' : '對話' }}</span>
              </button>
              <span class="npc-nameplate">{{ npc.name }}</span>
            </span>
            <span v-else-if="npc.bubble" class="npc-bubble">{{ npc.bubble }}</span>
            <span v-if="npc.quest" class="sims-plumbob npc-plumbob" :class="{ 'with-emerald': npc.stationed }" title="委託／任務目標" aria-label="委託目標">
              <svg class="sims-plumbob-svg" viewBox="0 0 24 34" aria-hidden="true">
                <polygon points="12,1 22,17 12,33 2,17" fill="#ffd92e" stroke="#6b3e00" stroke-width="1.6" stroke-linejoin="round" />
                <polygon points="12,1 22,17 12,17" fill="#fff7a8" />
                <polygon points="12,1 12,17 2,17" fill="#ffe14d" />
                <polygon points="12,17 22,17 12,33" fill="#e69b00" />
                <polygon points="12,17 2,17 12,33" fill="#f7be16" />
                <polygon points="12,5 16,17 12,28 8,17" fill="rgba(255,255,235,0.45)" />
              </svg>
            </span>
            <span v-if="npc.stationed" class="sims-plumbob npc-plumbob emerald" :class="{ 'with-quest': npc.quest }" title="固定駐守 NPC" aria-label="固定駐守 NPC">
              <svg class="sims-plumbob-svg" viewBox="0 0 24 34" aria-hidden="true">
                <polygon points="12,1 22,17 12,33 2,17" fill="#22d36b" stroke="#0b4f2a" stroke-width="1.6" stroke-linejoin="round" />
                <polygon points="12,1 22,17 12,17" fill="#a7f3c8" />
                <polygon points="12,1 12,17 2,17" fill="#4ade80" />
                <polygon points="12,17 22,17 12,33" fill="#0f9f52" />
                <polygon points="12,17 2,17 12,33" fill="#16b863" />
                <polygon points="12,5 16,17 12,28 8,17" fill="rgba(235,255,244,0.48)" />
              </svg>
            </span>
            <span
              v-if="npc.commissionBadge === 'offer' || npc.commissionBadge === 'ready'"
              class="npc-comm-bubble"
              :class="npc.commissionBadge"
              :title="npc.commissionBadge === 'ready' ? '臨時委託可交付' : '有臨時委託'"
              :aria-label="npc.commissionBadge === 'ready' ? '臨時委託可交付' : '有臨時委託'"
            >{{ npc.commissionBadge === 'ready' ? '?' : '!' }}</span>
            <i v-if="npc.inSquad" class="squad-pip" title="冒險者小隊成員" aria-hidden="true" />
            <img class="npc-sprite" :src="npc.url" :alt="npc.name" />
          </span>

          <!-- 灰石堡北側點將台盤踞的巨型實心像素黑翼災龍（跨多格、無卡片框） -->
          <span
            v-if="keepDragonView"
            class="keep-dragon-entity"
            :style="{ '--dx': keepDragonView.fx, '--dy': keepDragonView.fy }"
            title="黑翼災龍・沃爾卡斯（盤踞於焦黑的北側點將台）"
          >
            <img class="keep-dragon-sprite" :src="keepDragonView.sprite" alt="黑翼災龍・沃爾卡斯" draggable="false" />
            <span class="keep-dragon-label">黑翼災龍・沃爾卡斯</span>
          </span>

          <!-- 活體怪物層（座標與景深完全由 bindMonsterEl + applyLiveEntityDom 獨佔，絕不回退閃現） -->
          <span
            v-for="m in liveMonsters"
            :key="m.id"
            :ref="(el) => bindMonsterEl(m.id, el as HTMLElement | null)"
            class="live-monster"
            :class="[m.tier, { moving: m.moving, fighting: m.fighting, stationary: m.stationary, flip: !m.pixelSpriteUrl && m.facingLeft, pixel: !!m.pixelSpriteUrl, 'quest-target': m.questTarget }]"
            :title="m.title"
          >
            <span
              v-if="m.questTarget"
              class="sims-plumbob monster-plumbob"
              title="委託討伐目標（點擊前往開戰）"
              aria-label="委託討伐目標"
              @pointerdown.stop.prevent="onMonsterPointerDown(m.id)"
              @click.stop="engageMonsterById(m.id)"
            >
              <svg class="sims-plumbob-svg" viewBox="0 0 24 34" aria-hidden="true">
                <polygon points="12,1 22,17 12,33 2,17" fill="#ffd92e" stroke="#6b3e00" stroke-width="1.6" stroke-linejoin="round" />
                <polygon points="12,1 22,17 12,17" fill="#fff7a8" />
                <polygon points="12,1 12,17 2,17" fill="#ffe14d" />
                <polygon points="12,17 22,17 12,33" fill="#e69b00" />
                <polygon points="12,17 2,17 12,33" fill="#f7be16" />
                <polygon points="12,5 16,17 12,28 8,17" fill="rgba(255,255,235,0.45)" />
              </svg>
            </span>
            <button
              v-if="m.fighting && m.canAssist"
              type="button"
              class="support-tag"
              :class="{ elite: m.tier === 'elite' }"
              :title="m.title"
              @pointerdown.stop
              @click.stop="engageMonsterById(m.id)"
            >
              🆘 危急助戰{{ m.tier === 'elite' ? '・精英' : '' }} Lv.{{ m.allyMaxLevel }}→{{ m.maxLevel }}
            </button>
            <button
              v-else-if="m.fighting"
              type="button"
              class="support-tag locked"
              :title="m.title"
              @pointerdown.stop
              @click.stop="engageMonsterById(m.id)"
            >
              ⚔ 交戰中・不可助戰
            </button>
            <span
              v-if="m.pixelSpriteUrl"
              class="m-pixel-wrap"
              :class="[m.tier, { 'quest-target': m.questTarget }]"
              @pointerdown.stop.prevent="onMonsterPointerDown(m.id)"
              @click.stop="engageMonsterById(m.id)"
            >
              <b v-if="m.questTarget" class="quest-target-badge">◆ 委託</b>
              <b v-else-if="m.tier === 'elite'" class="elite-badge">★ 精英</b>
              <img class="m-pixel-sprite" :src="m.pixelSpriteUrl" :alt="m.name" draggable="false" />
              <span class="m-pixel-tag" :class="[m.tier, { 'quest-target': m.questTarget }]">{{ m.name }}<i class="m-lv">Lv.{{ m.maxLevel }}</i><em v-if="m.count > 1">×{{ m.count }}</em></span>
            </span>
            <span
              v-else
              class="m-card"
              :class="[m.tier, { 'quest-target': m.questTarget }]"
              @pointerdown.stop.prevent="onMonsterPointerDown(m.id)"
              @click.stop="engageMonsterById(m.id)"
            >
              <b v-if="m.questTarget" class="quest-target-badge">◆ 委託</b>
              <b v-else-if="m.tier === 'elite'" class="elite-badge">★ 精英</b>
              <img v-if="m.img" class="m-art" :src="m.img" :alt="m.name" />
              <svg v-else class="m-svg" viewBox="0 0 24 24" aria-hidden="true">
                <path :d="m.svgPath" :fill="m.svgColor" />
              </svg>
              <span class="m-name">{{ m.name }}<i class="m-lv">Lv.{{ m.maxLevel }}</i><em v-if="m.count > 1">×{{ m.count }}</em></span>
            </span>
          </span>
        </template>
        <!-- 全景概覽模式下的怪物與委託目標明黃菱形水晶標記層 -->
        <template v-if="isFreeWorld && overview && overviewMonsters.length">
          <span
            v-for="om in overviewMonsters"
            :key="om.id"
            class="overview-monster-pin"
            :class="[om.tier, { 'quest-target': om.questTarget }]"
            :style="{ left: `${(om.x / area.width) * 100}%`, top: `${(om.y / area.height) * 100}%` }"
            :title="om.questTarget ? `◆ 委託目標：${om.name}` : `${om.name}`"
          >
            <svg v-if="om.questTarget" class="sims-plumbob-svg overview-plumbob-svg" viewBox="0 0 24 34" aria-hidden="true">
              <polygon points="12,1 22,17 12,33 2,17" fill="#ffd92e" stroke="#5c3300" stroke-width="2" stroke-linejoin="round" />
              <polygon points="12,1 22,17 12,17" fill="#fff7a8" />
              <polygon points="12,17 22,17 12,33" fill="#e69b00" />
            </svg>
          </span>
        </template>
        <template v-for="row in rows" :key="row[0]!.y">
          <button
            v-for="c in row"
            :key="`${c.x},${c.y}`"
            class="cell"
            :class="[c.seen ? c.cell.kind : 'fog', { here: !isFreeWorld && c.here, step: !isFreeWorld && (c.canStep || c.canEnter), interact: c.canInteract, walk: !isFreeWorld && c.canWalk, door: !!c.cell.doorKind, indoor: !!area.indoor, target: !isFreeWorld && game.walkTarget?.x === c.x && game.walkTarget?.y === c.y, done: c.cell.done, bump: c.here && bumping, reveal: fresh.has(`${c.x},${c.y}`), trail: area.kind === 'road' && c.x < pos.x, draw: fresh.has(`t${c.x},${c.y}`), 'has-portal': !!c.portal }]"
            :disabled="!isFreeWorld && !c.canStep && !c.canWalk && !c.canEnter && !c.canInteract"
            :title="c.title"
            :style="c.style"
            @pointerdown="onCellPointerDown($event, c.x, c.y)"
            @click="onCellClick($event, c.x, c.y)"
            @contextmenu="onCellContextMenu($event, c.x, c.y)"
          >
            <!-- 有居中 NPC 像素小人且處於正常視口時，隱藏室內櫃台重疊符號讓人物清晰呈現 -->
            <template v-if="c.seen && !c.here && !(c.sprite && !overview && area.indoor && !c.cell.dir && !questHere(c.cell))">
              <!-- 醒目出城／入城／跨區／上下樓入口路標 -->
              <span v-if="c.portal" class="portal-beacon" :class="[c.portal.tone, `edge-${c.portal.edge}`, { mini: overview }]" aria-hidden="true">
                <span class="portal-arrow">{{ c.portal.arrow }}</span>
                <span v-if="!overview" class="portal-text">{{ c.portal.text }}</span>
              </span>
              <!-- 世界 Boss 專屬立繪標誌 -->
              <span v-else-if="c.wbIcon && !c.cell.done" class="wb-marker" :class="{ mini: overview }" aria-label="世界 Boss">
                <img :src="c.wbIcon" alt="世界 Boss" />
                <b v-if="!overview" class="wb-crown">BOSS</b>
              </span>
              <span v-else-if="!isFreeWorld && c.cell.skirmish?.allies.length && !c.cell.done" class="skirmish-swords" aria-label="冒險者激戰中">
                <svg viewBox="0 0 36 36" class="sw-svg" aria-hidden="true">
                  <circle class="sw-pulse" cx="18" cy="18" r="14" />
                  <g class="sw-blade left">
                    <line x1="7" y1="28" x2="27" y2="8" stroke="#f5f8ff" stroke-width="2.8" stroke-linecap="round" />
                    <line x1="8" y1="21" x2="14" y2="27" stroke="#f0c048" stroke-width="2.6" stroke-linecap="round" />
                    <circle cx="7" cy="28" r="1.8" fill="#d99b26" />
                  </g>
                  <g class="sw-blade right">
                    <line x1="29" y1="28" x2="9" y2="8" stroke="#ffe5a3" stroke-width="2.8" stroke-linecap="round" />
                    <line x1="28" y1="21" x2="22" y2="27" stroke="#f0c048" stroke-width="2.6" stroke-linecap="round" />
                    <circle cx="29" cy="28" r="1.8" fill="#d99b26" />
                  </g>
                  <circle class="sw-spark" cx="18" cy="17" r="3" />
                </svg>
              </span>
              <GameIcon v-else-if="c.spot && !questHere(c.cell)" class="glyph spot" name="heart" />
              <GameIcon v-else-if="!c.hideDoorIcon && !(hasIndoorProp(c.cell, c.x, c.y) && !questHere(c.cell)) && gameIcon(c.cell)" class="glyph" :class="{ danger: DANGER.has(c.cell.kind) }" :name="gameIcon(c.cell)!" />
              <span v-else-if="!c.hideDoorIcon && !furnitureSprite(c.cell) && !(hasIndoorProp(c.cell, c.x, c.y) && !questHere(c.cell)) && icon(c.cell)" class="emoji">{{ icon(c.cell) }}</span>
            </template>
            <!-- 未探索迷霧中的特殊任務目標點：透顯星標信標，讓玩家能直觀定位方向與位置 -->
            <GameIcon v-if="c.storyBeacon" class="glyph story-fog-beacon" name="star" />
            <!-- 委託／任務目標格頭頂明黃色模擬人生菱形水晶（點擊菱形本身亦可直接命中下方任務點） -->
            <span
              v-if="c.questPlumbob || c.pointerCell"
              class="sims-plumbob cell-plumbob"
              :class="{ mini: overview, 'clickable-plumbob': !!c.cell.storyNode && !c.cell.done }"
              title="委託目標地點"
              :aria-hidden="!(c.cell.storyNode && !c.cell.done)"
              @pointerdown.stop="c.cell.storyNode && !c.cell.done ? onCellPointerDown($event, c.x, c.y) : undefined"
              @click.stop="c.cell.storyNode && !c.cell.done ? onCellClick($event, c.x, c.y) : undefined"
            >
              <svg class="sims-plumbob-svg" viewBox="0 0 24 34">
                <polygon points="12,1 22,17 12,33 2,17" fill="#ffd92e" stroke="#6b3e00" stroke-width="1.6" stroke-linejoin="round" />
                <polygon points="12,1 22,17 12,17" fill="#fff7a8" />
                <polygon points="12,1 12,17 2,17" fill="#ffe14d" />
                <polygon points="12,17 22,17 12,33" fill="#e69b00" />
                <polygon points="12,17 2,17 12,33" fill="#f7be16" />
                <polygon points="12,5 16,17 12,28 8,17" fill="rgba(255,255,235,0.45)" />
              </svg>
            </span>
            <!-- 方塊居中像素小人精靈（僅在 road 等格步模式渲染；自由探索模式改由 live-npc 浮動層呈現） -->
            <span v-if="c.sprite && !overview && !isFreeWorld" class="sprite-slot" :class="{ aside: c.here, hostile: c.sprite.hostile, quest: c.sprite.quest }">
              <img class="npc-sprite" :src="c.sprite.url" :alt="c.sprite.info.label" />
              <span v-if="c.sprite.quest" class="sims-plumbob npc-plumbob" aria-hidden="true">
                <svg class="sims-plumbob-svg" viewBox="0 0 24 34">
                  <polygon points="12,1 22,17 12,33 2,17" fill="#ffd92e" stroke="#6b3e00" stroke-width="1.6" stroke-linejoin="round" />
                  <polygon points="12,1 22,17 12,17" fill="#fff7a8" />
                  <polygon points="12,17 22,17 12,33" fill="#e69b00" />
                </svg>
              </span>
              <span v-if="c.sprite.count > 1" class="npc-count">×{{ c.sprite.count }}</span>
            </span>
            <span v-else-if="c.sprite && overview" class="npc-dot" :class="c.sprite.info.role" />
          </button>
        </template>
        <!-- 多格與單格房屋家具獨立精靈層（支援 2×2 大床噴泉、2×1 長桌工坊、1×2 豎床與精緻小件比例層次） -->
        <span
          v-for="f in placedFurnitureSprites"
          :key="f.key"
          class="furniture-prop"
          :class="{ flat: f.flat, mini: overview, multi: f.w > 1 || f.h > 1 }"
          :style="{ '--fx': f.x, '--fy': f.y, '--fw': f.w, '--fh': f.h, '--fscale': f.scale }"
        >
          <img class="furniture-sprite" :src="f.url" :alt="f.name" draggable="false" />
          <span v-if="f.badge" class="furn-badge" :class="{ ready: f.badge.ready }">{{ f.badge.icon }}</span>
        </span>
        <!-- 傍晚／晚上暖色燈火光暈層（壁爐、燈籠、室外門扉在暮色與夜色下自動點亮） -->
        <template v-if="warmLightOrbs.length">
          <span
            v-for="orb in warmLightOrbs"
            :key="orb.key"
            class="warm-light-orb"
            :style="{
              '--wx': orb.x,
              '--wy': orb.y,
              '--wr': orb.radius,
              '--wi': orb.intensity,
              animationDelay: `${orb.delay}s`,
            }"
            aria-hidden="true"
          />
        </template>
        <!-- 建築名牌：每棟只在屋頂最上面那一行掛一個，不吃點擊 -->
        </div>
        <!-- 晝夜光影與天氣：只在露天的地方表現，室內、自己的房子、地牢內一律不掛 -->
        <MapWeatherOverlay v-if="atmosphere.outdoor" :atmosphere="atmosphere" />
      </div>
    </div>

    <details v-if="game.hereBase.length && !isMobile" class="legend small">
      <summary class="muted">人物圖例（10 種像素小人分組）</summary>
      <div class="legend-grid">
        <span v-for="item in legendItems" :key="item.key" class="legend-item">
          <img :src="item.url" :alt="item.label" />
          <span>{{ item.label }}</span>
        </span>
      </div>
    </details>

    <AppDialog
      :open="!!pendingDungeonEngage"
      :title="pendingDungeonEngage?.nearby.length ? '周邊怪物聚集・選擇開戰方式' : '等級碾壓・是否直接領獎？'"
      :icon="pendingDungeonEngage?.nearby.length ? '⚔️' : '⚡'"
      width="520px"
      @close="cancelDungeonEngage"
    >
      <div v-if="pendingDungeonEngage" class="dungeon-engage-modal">
        <p class="dem-lead">
          你鎖定了
          <strong class="dem-target">
            <span v-if="pendingDungeonEngage.targetIsElite" class="dem-elite">★精英</span>
            {{ pendingDungeonEngage.targetName }} ×{{ pendingDungeonEngage.targetCount }}
          </strong><template v-if="pendingDungeonEngage.nearby.length">，周圍還有 <b>{{ pendingDungeonEngage.nearby.length }}</b> 組怪物聚集在附近：</template><template v-else>。</template>
        </p>
        <div v-if="pendingDungeonEngage.nearby.length" class="dem-cluster-list">
          <span
            v-for="(nb, idx) in pendingDungeonEngage.nearby"
            :key="`${nb.x},${nb.y}-${idx}`"
            class="dem-chip"
            :class="{ elite: nb.isElite }"
          >
            <span v-if="nb.isElite" class="dem-elite">★精英</span>
            {{ nb.name }} ×{{ nb.totalCount }}
          </span>
        </div>
        <p v-if="pendingDungeonEngage.singleCrush.canCrush" class="dem-crush-note">
          ⚡ 我方最高 <b>Lv.{{ pendingDungeonEngage.singleCrush.partyMax }}</b>，高於敵方最高 <b>Lv.{{ pendingDungeonEngage.singleCrush.enemyMax }}</b> 達 <b>{{ pendingDungeonEngage.singleCrush.diff }} 級</b>，可直接碾壓領取全部獎勵！
        </p>
        <div class="dem-choices">
          <template v-if="pendingDungeonEngage.nearby.length">
            <button
              v-if="pendingDungeonEngage.groupCrush?.canCrush"
              class="dem-choice crush"
              @click="confirmPreCombatCrush('all')"
            >
              <span class="dem-choice-title">⚡ 全部碾壓清場（直接領獎）</span>
              <span class="dem-choice-desc">不進戰場，直接碾壓目標與周圍 {{ pendingDungeonEngage.nearby.length }} 組敵軍（最高 Lv.{{ pendingDungeonEngage.groupCrush.enemyMax }}），一次拿滿全部獎勵。</span>
            </button>
            <button
              v-else-if="pendingDungeonEngage.singleCrush.canCrush"
              class="dem-choice crush"
              @click="confirmPreCombatCrush('single')"
            >
              <span class="dem-choice-title">⚡ 突襲碾壓此怪物（直接領獎）</span>
              <span class="dem-choice-desc">不進戰場，直接碾壓目標單組怪物並領取全部獎勵，不驚動周邊其餘怪物。</span>
            </button>
            <button class="dem-choice ambush" @click="confirmDungeonEngage('ambush')">
              <span class="dem-choice-title">🗡 突襲（僅攻擊這一個怪物）</span>
              <span class="dem-choice-desc">搶占先手，只與目標單組怪物開戰，不驚動周邊其餘怪物。</span>
            </button>
            <button class="dem-choice direct" @click="confirmDungeonEngage('direct')">
              <span class="dem-choice-title">⚔ 直接開戰（周邊怪物全部加入）</span>
              <span class="dem-choice-desc">正面迎戰，將周圍 {{ pendingDungeonEngage.nearby.length }} 組聚集怪物一併拉入戰場（共 {{ 1 + pendingDungeonEngage.nearby.length }} 組敵軍），獲勝後一次清場。</span>
            </button>
          </template>
          <template v-else>
            <button class="dem-choice crush" @click="confirmPreCombatCrush('single')">
              <span class="dem-choice-title">⚡ 直接碾壓（不進戰場直接領獎）</span>
              <span class="dem-choice-desc">立即擊敗敵軍並領取全部經驗、金幣與戰利品，同時清除該怪物格。</span>
            </button>
            <button class="dem-choice ambush" @click="confirmDungeonEngage()">
              <span class="dem-choice-title">⚔ 進入戰鬥</span>
              <span class="dem-choice-desc">正常進入戰棋戰場，可手動操作或開啟自動戰鬥。</span>
            </button>
          </template>
        </div>
        <div class="dem-foot">
          <button class="ghost small" @click="cancelDungeonEngage">暫不開戰</button>
        </div>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
.map-wrap { container-type: inline-size; margin-top: 8px; position: relative; display: grid; grid-template-columns: minmax(0, 1fr); width: 100%; min-width: 0; gap: 6px; }
.cam-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: nowrap;
  width: 100%; max-width: 100%; min-width: 0; overflow: hidden;
  padding: 4px 8px; border-radius: 6px; background: rgba(20, 17, 13, 0.72); border: 1px solid var(--border);
  min-height: 30px; box-sizing: border-box;
}
.cam-info {
  display: flex; align-items: center; gap: 5px; flex-wrap: nowrap;
  flex: 1 1 auto; min-width: 0; overflow: hidden;
}
.cam-district {
  flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cam-coords {
  flex: 0 2 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.atmo-pill {
  display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0; white-space: nowrap;
  padding: 1px 7px; border-radius: 999px; font-size: 0.72rem; font-weight: 700;
  border: 1px solid rgba(212, 174, 102, 0.45);
  background: rgba(34, 28, 22, 0.85); color: #f3e4bf;
  line-height: 1.4;
}
.atmo-pill.phase-morning {
  border-color: rgba(242, 206, 118, 0.65);
  background: rgba(62, 52, 24, 0.68);
  color: #fff2c4;
}
.atmo-pill.phase-dusk {
  border-color: rgba(244, 146, 86, 0.72);
  background: rgba(84, 38, 22, 0.78);
  color: #ffd8b4;
}
.atmo-pill.phase-night {
  border-color: rgba(124, 158, 232, 0.68);
  background: rgba(20, 28, 62, 0.82);
  color: #cfe0ff;
}
.warm-light-orb {
  position: absolute;
  left: calc(var(--cell) * var(--wx));
  top: calc(var(--cell) * var(--wy));
  width: calc(var(--cell) * var(--wr) * 2);
  height: calc(var(--cell) * var(--wr) * 2);
  transform: translate(-50%, -50%);
  border-radius: 50%;
  pointer-events: none;
  z-index: 480;
  opacity: var(--wi, 0.75);
  transition: opacity 4s linear;
  mix-blend-mode: screen;
  background: radial-gradient(
    circle at 50% 50%,
    rgba(255, 214, 132, 0.62) 0%,
    rgba(255, 162, 74, 0.34) 36%,
    rgba(255, 128, 42, 0.12) 66%,
    rgba(255, 110, 30, 0) 100%
  );
  animation: warm-orb-flicker 3.4s ease-in-out infinite;
}
@keyframes warm-orb-flicker {
  0%, 100% { transform: translate(-50%, -50%) scale(0.97); }
  50% { transform: translate(-50%, -50%) scale(1.04); }
}
.cam-actions { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; white-space: nowrap; }
.cam-toggle { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; min-height: 0; border: 1px solid var(--gold-lo); color: var(--accent); }
.cam-pause.active { border-color: rgba(240, 198, 102, 0.9); background: rgba(112, 74, 24, 0.55); color: #ffe7a8; }
.pause-banner {
  position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 9;
  padding: 4px 12px; min-height: 0; border-radius: 999px; cursor: pointer;
  background: rgba(28, 20, 12, 0.92); color: #ffe29a;
  border: 1px solid rgba(235, 192, 92, 0.85);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.65);
  font-weight: 700; letter-spacing: 0.04em;
}
.pause-banner:hover { background: rgba(46, 33, 18, 0.96); }
.focus-cam-banner {
  position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 9;
  padding: 4px 12px; min-height: 0; border-radius: 999px; cursor: pointer;
  background: rgba(18, 34, 26, 0.92); color: #bff6cf;
  border: 1px solid rgba(108, 212, 138, 0.85);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.65);
  font-weight: 700; letter-spacing: 0.03em;
}
.focus-cam-banner.below-pause { top: 40px; }
.focus-cam-banner:hover { background: rgba(26, 52, 38, 0.96); color: #fff; }
.autoroute-banner {
  position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 9;
  padding: 4px 12px; min-height: 0; border-radius: 999px; cursor: pointer;
  background: rgba(34, 24, 12, 0.92); color: #fce19c;
  border: 1px solid rgba(228, 184, 92, 0.85);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.65);
  font-weight: 700; letter-spacing: 0.03em;
}
.autoroute-banner:hover { background: rgba(56, 38, 18, 0.96); color: #fff6dc; }
.map-viewport.world-paused .live-npc *,
.map-viewport.world-paused .live-monster *,
.map-viewport.world-paused .token *,
.map-viewport.world-paused .click-beacon,
.map-viewport.world-paused .support-tag {
  animation-play-state: paused !important;
}
.stage { position: relative; }
.bump-tip {
  position: absolute; top: 6px; right: 6px; z-index: 4; pointer-events: none;
  max-width: calc(100% - 12px); padding: 2px 8px; border-radius: 10px; background: rgba(20, 17, 13, 0.92); color: var(--muted); border: 1px solid var(--border);
}
button.bump-tip.go { pointer-events: auto; cursor: pointer; color: var(--accent); border-color: var(--accent); font: inherit; line-height: 1.6; }
.bump-tip-enter-active, .bump-tip-leave-active { transition: opacity 0.25s; }
.bump-tip-enter-from, .bump-tip-leave-to { opacity: 0; }
.cell.bump { animation: bump 0.3s ease; }
@keyframes bump {
  20% { transform: translateX(-3px); }
  40% { transform: translateX(3px); }
  60% { transform: translateX(-2px); }
  80% { transform: translateX(1px); }
}
.map-viewport {
  --cell: min(64px, calc((100vw - 24px) / var(--view-w)), calc(var(--map-max-h, 10000px) / var(--view-h)));
  --cell: min(64px, calc(100cqw / var(--view-w)), calc(var(--map-max-h, 10000px) / var(--view-h)));
  position: relative; width: calc(var(--cell) * var(--view-w)); height: calc(var(--cell) * var(--view-h)); max-width: 100%;
  margin: 0 auto;
  overflow: hidden; border: 1px solid #000; box-shadow: 0 0 0 1px var(--gold-lo), 0 0 0 4px #0008; background: #000;
  touch-action: manipulation;
}
.map-viewport.free-world {
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.map-viewport.zoomed {
  --cell: min(76px, calc((100vw - 24px) / var(--view-w)), calc(var(--map-max-h, 10000px) / var(--view-h)));
  --cell: min(76px, calc(100cqw / var(--view-w)), calc(var(--map-max-h, 10000px) / var(--view-h)));
}
.map-viewport.compact {
  --cell: min(40px, calc((100vw - 24px) / var(--view-w)), calc(var(--map-max-h, 10000px) / var(--view-h)));
  --cell: min(40px, calc(100cqw / var(--view-w)), calc(var(--map-max-h, 10000px) / var(--view-h)));
}
.map {
  position: absolute; left: 0; top: 0; animation: map-in 0.35s ease-out;
  display: block; width: calc(var(--cell) * var(--cols)); height: calc(var(--cell) * var(--map-rows)); max-width: none;
  background: #000; transform: translate3d(0, 0, 0);
  transition: transform 0.18s cubic-bezier(.22, .72, .28, 1); will-change: transform;
}
/* 建築名牌：掛在屋頂上方的一小片深色貼紙，金邊、不擋操作，字級跟著格子縮放 */
.bldg-name {
  position: absolute;
  z-index: 5;
  transform: translate(-50%, -30%);
  margin-top: -2px;
  pointer-events: none;
  white-space: nowrap;
  max-width: calc(var(--cell) * 8);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: clamp(9px, calc(var(--cell) * 0.24), 12px);
  line-height: 1.1;
  padding: 2px 6px 3px;
  border-radius: 5px;
  color: #ffeccb;
  letter-spacing: 0.04em;
  background: linear-gradient(180deg, rgba(38, 29, 20, 0.86), rgba(20, 15, 11, 0.9));
  border: 1px solid rgba(216, 176, 104, 0.62);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 226, 170, 0.16);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  user-select: none;
}
/* 全景概覽與縮小視圖：格子太小，名牌會糊成一團 */
.map-viewport.compact .bldg-name { display: none; }
/* 貼邊的建築：名牌改成對齊那一側，不會被視口裁掉；最上排改掛在屋頂內側 */
.bldg-name.al-left { transform: translate(0, -30%); }
.bldg-name.al-right { transform: translate(-100%, -30%); }
.bldg-name.al-in { transform: translate(-50%, 0); margin-top: 3px; }
.bldg-name.al-in.al-left { transform: translate(0, 0); }
.bldg-name.al-in.al-right { transform: translate(-100%, 0); }
.edge {
  position: absolute; z-index: 4; pointer-events: none; color: #f0d083cc; font-size: 10px; line-height: 1;
  text-shadow: 0 1px 2px #000, 0 0 4px #000;
}
.edge.n { top: 2px; left: 50%; transform: translateX(-50%); }
.edge.s { bottom: 2px; left: 50%; transform: translateX(-50%); }
.edge.w { left: 3px; top: 50%; transform: translateY(-50%); }
.edge.e { right: 3px; top: 50%; transform: translateY(-50%); }
/* 追蹤中的委託／任務不在這張圖：順著方位浮在視口邊緣，走到出口就接上目標 */
.quest-pointer {
  position: absolute; z-index: 6; transform: translate(-50%, -50%); pointer-events: none;
  display: flex; align-items: center; gap: 4px; padding: 2px 6px 2px 4px; border-radius: 999px;
  background: linear-gradient(180deg, rgba(24, 18, 10, 0.92), rgba(12, 9, 6, 0.92));
  border: 1px solid #d8b46e88; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.6), 0 0 10px rgba(232, 190, 96, 0.18);
  animation: pointer-breathe 2.4s ease-in-out infinite;
}
.quest-pointer .qp-arrow {
  display: inline-block; font-size: 13px; line-height: 1; color: #ffd92e;
  text-shadow: 0 0 6px rgba(255, 217, 46, 0.75);
  transform: rotate(var(--pointer-rot, 0rad));
}
.quest-pointer .qp-text {
  font-size: 0.62rem; color: #f2e2bb; letter-spacing: 0.02em; white-space: nowrap;
  text-shadow: 0 1px 2px #000;
}
.story-fog-beacon {
  color: #ffd92e;
  filter: drop-shadow(0 0 6px rgba(255, 217, 46, 0.85));
  opacity: 0.92;
  pointer-events: none;
}
@keyframes pointer-breathe {
  0%, 100% { box-shadow: 0 2px 8px rgba(0, 0, 0, 0.6), 0 0 8px rgba(232, 190, 96, 0.16); }
  50% { box-shadow: 0 2px 10px rgba(0, 0, 0, 0.65), 0 0 16px rgba(255, 217, 46, 0.34); }
}
@media (prefers-reduced-motion: reduce) {
  .quest-pointer { animation: none; }
}
.cell {
  position: absolute; left: calc(var(--cell) * var(--cell-x)); top: calc(var(--cell) * var(--cell-y));
  width: var(--cell); height: var(--cell); padding: 0; border: none; border-radius: 0; min-width: 0;
  display: flex; align-items: center; justify-content: center;
  background-color: #0b0907; background-size: cover; image-rendering: pixelated; cursor: default;
  z-index: 0;
  contain: layout style paint;
}
.cell:disabled { opacity: 1; cursor: default; }
.cell.done { filter: saturate(0.6); }
.cell.step { cursor: pointer; }
.cell.step::after { content: ''; position: absolute; inset: 0; background: #f0d08322; box-shadow: inset 0 0 0 1px #f0d08366; pointer-events: none; }
.cell.step:hover::after { background: #f0d08344; }
.cell.walk { cursor: pointer; }
.cell.walk:hover::after { content: ''; position: absolute; inset: 0; background: #f0d08322; pointer-events: none; }
.cell.target::before { content: ''; position: absolute; inset: 2px; border: 2px dashed var(--accent); border-radius: 3px; pointer-events: none; z-index: 1; }
.cell.here { box-shadow: inset 0 0 0 2px var(--gold-hi), 0 0 10px #f0d08388; z-index: 1; }
.glyph { width: calc(var(--cell) * 0.52); height: calc(var(--cell) * 0.52); color: var(--gold-hi); filter: drop-shadow(0 1px 0 #000) drop-shadow(0 0 2px #000); }
.glyph.danger { color: #ff8a70; }
.glyph.spot { color: #ff9ec4; }
.emoji { font-size: calc(var(--cell) * 0.48); filter: drop-shadow(0 1px 1px #000); }
.furniture-prop {
  position: absolute;
  left: calc(var(--cell) * var(--fx));
  top: calc(var(--cell) * var(--fy));
  width: calc(var(--cell) * var(--fw));
  height: calc(var(--cell) * var(--fh));
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 8;
}
.furniture-prop.flat { z-index: 4; }
.furniture-sprite {
  width: calc(100% * var(--fscale, 0.96));
  height: calc(100% * var(--fscale, 0.96));
  object-fit: contain;
  image-rendering: auto;
  pointer-events: none;
  filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.46));
}
.furniture-prop.flat .furniture-sprite,
.furniture-prop.mini .furniture-sprite { filter: none; }
.furn-badge {
  position: absolute; top: 2px; right: 2px; z-index: 3;
  font-size: calc(var(--cell) * 0.27); line-height: 1;
  padding: 1px 2px; border-radius: 4px; pointer-events: none;
  background: rgba(16, 12, 9, 0.84);
  border: 1px solid rgba(220, 185, 110, 0.48);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
}
.furn-badge.ready {
  border-color: #f6d575;
  box-shadow: 0 0 6px rgba(246, 213, 117, 0.82);
  animation: furn-ready-pulse 1.5s ease-in-out infinite;
}
@keyframes furn-ready-pulse {
  0%, 100% { transform: scale(1); filter: brightness(1); }
  50% { transform: scale(1.08); filter: brightness(1.18); }
}
@keyframes map-in { from { opacity: 0; filter: brightness(0.3); } }
.token {
  position: absolute; left: 0; top: 0; z-index: 3; width: var(--cell); height: var(--cell); display: grid; place-items: center; pointer-events: none;
  transform: translate3d(calc(var(--cell) * var(--x)), calc(var(--cell) * var(--y)), 0); transition: transform 0.18s cubic-bezier(.22, .72, .28, 1); will-change: transform;
}
.assembly-guide { z-index: 5; transition: transform .5s ease; }
.assembly-guide-label { position: absolute; bottom: 100%; white-space: nowrap; font-size: 10px; padding: 2px 5px; border-radius: 4px; background: #2b201a; color: #ffdfa0; border: 1px solid #b18d58; }
.token.bump .pc-sprite, .token.bump .me { animation: bump 0.3s ease; }
.pc-sprite {
  width: 112%; height: 112%; object-fit: contain; image-rendering: pixelated;
  /* 腳踩在這一格的底邊：點哪格，腳就落在哪格，不會看起來浮在格線上 */
  align-self: end;
  filter: drop-shadow(0 0 4px rgba(245, 208, 97, 0.9)) drop-shadow(0 1px 1px #000);
}
.follower-sprite {
  width: 106%; height: 106%;
  align-self: end;
  filter: drop-shadow(0 0 2px rgba(245, 208, 97, 0.45)) drop-shadow(0 1px 1px #000);
}
.token.walking .pc-sprite, .token.walking .me { animation: world-walk 0.18s ease-in-out infinite; }
@keyframes world-walk {
  0%, 100% { transform: translateY(0) rotate(0); }
  50% { transform: translateY(-2px) rotate(-2deg); }
}
@media (prefers-reduced-motion: reduce) {
  .map { transition: none; animation: none; }
  .token { transition: none; }
  .token.walking .pc-sprite, .token.walking .me { animation: none; }
}
.token.torch::before, .token.dim::before {
  content: ''; position: absolute; left: 50%; top: 50%; width: calc(var(--cell) * 4.5); height: calc(var(--cell) * 4.5); transform: translate(-50%, -50%);
  border-radius: 50%; background: radial-gradient(circle, #ffb45a40 0%, #ff8a3a22 40%, transparent 70%); mix-blend-mode: screen;
  animation: torch 1.8s ease-in-out infinite;
}
.token.dim::before { width: calc(var(--cell) * 2); height: calc(var(--cell) * 2); background: radial-gradient(circle, #ffb45a26, transparent 70%); }
@keyframes torch { 30% { transform: translate(-50%, -50%) scale(1.06); opacity: 0.85; } 60% { transform: translate(-50%, -50%) scale(0.96); opacity: 1; } 80% { transform: translate(-50%, -50%) scale(1.03); opacity: 0.9; } }
:global(html[data-fx='lite']) .token::before { animation: none; }
.cell.reveal { animation: reveal 0.45s steps(5, end); }
@keyframes reveal { from { filter: brightness(0); } }
.cell.reveal .glyph, .cell.reveal .emoji { animation: glyph-pop 0.5s steps(5, end) 0.15s both; }
@keyframes glyph-pop { from { transform: scale(0.2); } 60% { transform: scale(1.35); filter: drop-shadow(0 0 6px #f0d083); } }
.cell.trail::before {
  content: ''; position: absolute; left: 0; right: 0; top: calc(50% - 1px); height: 2px; pointer-events: none;
  background: repeating-linear-gradient(90deg, var(--gold-hi) 0 4px, transparent 4px 8px); opacity: 0.8; transform-origin: left center;
}
.cell.trail.draw::before { animation: draw 0.3s steps(4, end); }
@keyframes draw { from { transform: scaleX(0); } }
.me { display: grid; place-items: center; width: calc(var(--cell) * 0.68); height: calc(var(--cell) * 0.68); border-radius: 50%; background: radial-gradient(circle, #f0d083, #b8862a); color: #2a1a08; box-shadow: 0 0 8px #f0d083; }
.me :deep(.game-icon) { width: 70%; height: 70%; }

/* 居中像素小人精靈 */
.sprite-slot {
  position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; pointer-events: none;
}
.sprite-slot.aside {
  transform: translate(18%, -16%) scale(0.68);
  opacity: 0.92;
}
.npc-sprite {
  width: 108%; height: 108%; object-fit: contain; image-rendering: pixelated;
}
.sprite-slot.hostile .npc-sprite {
  filter: drop-shadow(0 0 4px #ff4d4d) drop-shadow(0 1px 1px #000);
}
.sprite-slot.quest .npc-sprite {
  filter: drop-shadow(0 0 4px #f5d061) drop-shadow(0 1px 1px #000);
}
.quest-mark {
  position: absolute; top: 0; left: 50%; transform: translateX(-50%);
  padding: 0 3px; border-radius: 3px; background: #f5d061; color: #2b1804;
  font: 900 10px/12px system-ui, sans-serif; box-shadow: 0 0 0 1px #000, 0 0 5px #f5d061;
}
.npc-count {
  position: absolute; right: 1px; bottom: 1px; padding: 0 3px; border-radius: 3px;
  background: rgba(18, 14, 10, 0.88); color: #f5deb3; border: 1px solid #c99a45;
  font: 700 9px/11px system-ui, sans-serif;
}

/* 全景縮略模式的小圓點 */
.npc-dot {
  position: absolute; right: 2px; top: 2px; width: 5px; height: 5px; border-radius: 50%; pointer-events: none;
  background: var(--accent-2); box-shadow: 0 0 0 1px #000;
}
.npc-dot.adventurer { background: #6f9fd8; }
.npc-dot.merchant { background: #e8b84c; width: 6px; height: 6px; }
.npc-dot.special { background: #d46cff; width: 6px; height: 6px; box-shadow: 0 0 0 1px #000, 0 0 4px #f5d061; }

.cell.door::before { content: ''; position: absolute; right: 2px; bottom: 2px; width: 6px; height: 6px; border-radius: 50%; background: #f0d083; box-shadow: 0 0 0 1px #000, 0 0 4px #f0d083; pointer-events: none; z-index: 1; }

/* 晨光城整棟高清像素建築與室外景觀道具浮層 */
.dawnlight-bldg {
  position: absolute;
  left: calc(var(--cell) * var(--bx));
  top: calc(var(--cell) * var(--by));
  width: calc(var(--cell) * var(--bw));
  height: calc(var(--cell) * var(--bh));
  pointer-events: none;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  contain: layout style;
}
.dawnlight-bldg img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: bottom center;
  image-rendering: auto;
  display: block;
}
.map-viewport.compact .dawnlight-bldg img,
.map-viewport.compact .dawnlight-prop img,
.map-viewport.compact .npc-sprite,
:global(html[data-fx='lite']) .dawnlight-bldg img {
  filter: none;
}
.dawnlight-door-pin {
  position: absolute;
  left: calc(var(--cell) * (var(--dx) + 1) - 10px);
  top: calc(var(--cell) * (var(--dy) + 1) - 10px);
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f5d37a;
  box-shadow: 0 0 0 1px rgba(24, 16, 10, 0.9), 0 0 6px rgba(245, 211, 122, 0.9);
  pointer-events: none;
}
.dawnlight-door-pin.quest {
  left: calc(var(--cell) * var(--dx) + var(--cell) * 0.5 - 9px);
  top: calc(var(--cell) * var(--dy) + 2px);
  width: 18px;
  height: 18px;
  background: transparent;
  box-shadow: none;
  color: #ffe26a;
  font-size: 14px;
  line-height: 18px;
  text-align: center;
  text-shadow: 0 1px 2px #000, 0 0 6px #ffae24;
}
.dawnlight-prop {
  position: absolute;
  left: calc(var(--cell) * var(--px));
  top: calc(var(--cell) * var(--py));
  width: calc(var(--cell) * var(--pw));
  height: calc(var(--cell) * var(--ph));
  pointer-events: none;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  contain: layout style;
}
.dawnlight-prop img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: bottom center;
  display: block;
}
.cell.interact { cursor: pointer; box-shadow: inset 0 0 0 1.5px rgba(245, 208, 97, 0.78); }
.cell.interact:hover { box-shadow: inset 0 0 0 2px #ffe27a, 0 0 6px rgba(255, 226, 122, 0.55); filter: brightness(1.08); }

/* 冒險者激戰中：動態交叉雙劍支援標記 */
.wb-marker {
  position: relative;
  display: grid;
  place-items: center;
  width: 88%;
  height: 88%;
  border-radius: 6px;
  border: 2px solid #f2b84b;
  box-shadow: 0 0 12px rgba(235, 72, 48, 0.85), inset 0 0 6px rgba(255, 224, 138, 0.45);
  overflow: hidden;
  z-index: 2;
  animation: wb-pulse 1.8s ease-in-out infinite;
}
.wb-marker img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.wb-marker .wb-crown {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  font-size: 8px;
  line-height: 1.25;
  text-align: center;
  letter-spacing: 0.05em;
  background: linear-gradient(180deg, rgba(140, 22, 16, 0.82), rgba(70, 10, 10, 0.96));
  color: #ffe394;
}
.wb-marker.mini {
  width: 100%;
  height: 100%;
  border-width: 1.5px;
  border-radius: 3px;
}
@keyframes wb-pulse {
  0%, 100% { box-shadow: 0 0 8px rgba(235, 72, 48, 0.7), inset 0 0 4px rgba(255, 224, 138, 0.35); }
  50% { box-shadow: 0 0 16px rgba(255, 198, 72, 0.95), inset 0 0 8px rgba(255, 120, 72, 0.65); }
}
.skirmish-swords {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  z-index: 4;
  pointer-events: none;
}
.skirmish-swords .sw-svg {
  width: 88%;
  height: 88%;
  overflow: visible;
  filter: drop-shadow(0 1px 3px #000) drop-shadow(0 0 6px rgba(255, 118, 66, 0.78));
}
.skirmish-swords .sw-pulse {
  fill: rgba(235, 76, 46, 0.24);
  stroke: #ff9c47;
  stroke-width: 1.4;
  transform-origin: 18px 18px;
  animation: sw-ring 1.3s ease-in-out infinite;
}
.skirmish-swords .sw-blade.left {
  transform-origin: 18px 18px;
  animation: sw-clash-l 0.95s ease-in-out infinite;
}
.skirmish-swords .sw-blade.right {
  transform-origin: 18px 18px;
  animation: sw-clash-r 0.95s ease-in-out infinite;
}
.skirmish-swords .sw-spark {
  fill: #fff3a1;
  transform-origin: 18px 17px;
  animation: sw-spark 0.95s ease-in-out infinite;
}
@keyframes sw-clash-l {
  0%, 100% { transform: rotate(-10deg) translate(-1px, 1px); }
  45% { transform: rotate(7deg) translate(1px, -1px); }
}
@keyframes sw-clash-r {
  0%, 100% { transform: rotate(10deg) translate(1px, 1px); }
  45% { transform: rotate(-7deg) translate(-1px, -1px); }
}
@keyframes sw-spark {
  0%, 35%, 100% { opacity: 0; transform: scale(0.2); }
  50% { opacity: 1; transform: scale(1.25); }
}
@keyframes sw-ring {
  0%, 100% { opacity: 0.55; transform: scale(0.92); }
  50% { opacity: 1; transform: scale(1.06); }
}

.legend {
  padding: 4px 8px; border-radius: 6px; background: rgba(20, 17, 13, 0.62); border: 1px solid var(--border);
}
.legend > summary { cursor: pointer; user-select: none; }
.legend-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 8px; margin-top: 6px;
}
.legend-item {
  display: inline-flex; align-items: center; gap: 5px; min-width: 0; font-size: var(--fs-xs);
}
.legend-item img {
  width: 24px; height: 24px; flex: none; image-rendering: pixelated;
  background: rgba(120, 96, 68, 0.25); border-radius: 3px; border: 1px solid var(--border);
}

/* ===== 無縫自由漫遊大世界（非 road 區域） ===== */
.map-viewport.free-world .map {
  transition: none;
  cursor: pointer;
}
.map-viewport.free-world .cell {
  cursor: pointer;
  outline: none;
}
.map-viewport.free-world .cell > * {
  pointer-events: none;
}
.map-viewport.free-world .cell:focus-visible {
  outline: none;
}
.map-viewport.free-world .token.free {
  transition: none;
}
.map-viewport.free-world .token.free::after,
.map-viewport.free-world .live-npc::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 5%;
  width: 58%;
  height: 18%;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.45), transparent 72%);
  pointer-events: none;
  z-index: -1;
}

/* 點擊目標地面漣漪 */
.click-beacon {
  position: absolute;
  left: calc(var(--cell) * var(--bx));
  top: calc(var(--cell) * var(--by));
  width: calc(var(--cell) * 0.64);
  height: calc(var(--cell) * 0.36);
  transform: translate(-50%, -50%);
  border-radius: 50%;
  border: 2px solid rgba(248, 215, 118, 0.92);
  box-shadow: 0 0 8px rgba(248, 215, 118, 0.72), inset 0 0 6px rgba(255, 236, 170, 0.45);
  pointer-events: none;
  z-index: 15;
  animation: click-ripple 0.68s cubic-bezier(.16, .84, .32, 1) forwards;
}
@keyframes click-ripple {
  0% { opacity: 0.95; transform: translate(-50%, -50%) scale(0.32); }
  65% { opacity: 0.7; transform: translate(-50%, -50%) scale(1.12); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1.42); }
}

/* 灰石堡北側點將台盤踞的巨型像素黑翼災龍（跨多格、無卡片底框、高威懾力） */
.keep-dragon-entity {
  position: absolute;
  left: 0;
  top: 0;
  width: calc(var(--cell) * 3.6);
  height: calc(var(--cell) * 2.5);
  z-index: 48;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  pointer-events: none;
  transform: translate3d(
    calc(var(--cell) * var(--dx) - var(--cell) * 1.3),
    calc(var(--cell) * var(--dy) - var(--cell) * 1.45),
    0
  );
  will-change: transform;
}
.keep-dragon-crack {
  position: absolute;
  left: 50%;
  bottom: -6%;
  width: 92%;
  height: auto;
  transform: translateX(-50%);
  opacity: 0.78;
  filter: drop-shadow(0 0 12px rgba(255, 86, 20, 0.7));
  z-index: 1;
}
.keep-dragon-sprite {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
  filter: drop-shadow(0 4px 5px rgba(0, 0, 0, 0.65));
}
.keep-dragon-label {
  position: absolute;
  top: -8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 4;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(28, 10, 8, 0.92);
  border: 1px solid rgba(255, 142, 62, 0.8);
  color: #ffe2ac;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.65);
}

/* 自主漫遊 NPC 浮動精靈 */
.live-npc {
  position: absolute;
  left: 0;
  top: 0;
  width: var(--cell);
  height: var(--cell);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transform: translate3d(0, 0, 0);
  will-change: transform;
}
.live-npc .npc-sprite {
  width: 108%;
  height: 108%;
  object-fit: contain;
  image-rendering: pixelated;
}
.live-npc.walking .npc-sprite {
  animation: npc-walk-bob 0.24s ease-in-out infinite;
}
@keyframes npc-walk-bob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-2px); }
}
.live-npc.hostile .npc-sprite {
  filter: drop-shadow(0 0 4px #ff4d4d) drop-shadow(0 1px 1px #000);
}
.live-npc.quest .npc-sprite {
  filter: drop-shadow(0 0 4px #f5d061) drop-shadow(0 1px 1px #000);
}
.live-npc.focused .npc-sprite {
  filter: drop-shadow(0 0 6px rgba(246, 206, 108, 0.96)) drop-shadow(0 1px 2px #000);
}
.npc-focus-stack {
  position: absolute;
  bottom: 98%;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  pointer-events: none;
  z-index: 12;
  animation: focus-pop 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes focus-pop {
  from { opacity: 0; transform: translate(-50%, 5px) scale(0.9); }
  to { opacity: 1; transform: translate(-50%, 0) scale(1); }
}
.npc-nameplate {
  white-space: nowrap;
  padding: 1px 7px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(46, 24, 15, 0.94), rgba(24, 13, 8, 0.94));
  color: #ffe39b;
  border: 1px solid rgba(214, 169, 82, 0.85);
  font-size: 10.5px;
  font-weight: 800;
  line-height: 1.35;
  letter-spacing: 0.04em;
  text-shadow: 0 1px 2px #000;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.72);
  pointer-events: none;
}
.npc-talk-bubble {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
  padding: 3px 10px;
  min-height: 0;
  border-radius: 12px;
  background: linear-gradient(180deg, #fbf1d6 0%, #e7cfa0 100%);
  color: #3b1e0c;
  border: 1.5px solid #b88435;
  font: 800 11px/1.3 system-ui, sans-serif;
  letter-spacing: 0.05em;
  box-shadow:
    0 3px 10px rgba(0, 0, 0, 0.65),
    inset 0 1px 0 rgba(255, 255, 255, 0.82);
  pointer-events: auto;
  cursor: pointer;
  transition: transform 0.14s ease, filter 0.14s ease, border-color 0.14s ease;
  animation: talk-float 1.9s ease-in-out infinite;
}
.npc-talk-bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -5px;
  width: 7px;
  height: 7px;
  background: #e7cfa0;
  border-right: 1.5px solid #b88435;
  border-bottom: 1.5px solid #b88435;
  transform: translateX(-50%) rotate(45deg);
}
.npc-talk-bubble:hover {
  filter: brightness(1.07);
  border-color: #d99f3c;
  transform: translateY(-1px) scale(1.05);
}
.npc-talk-bubble:active {
  transform: translateY(0) scale(0.98);
}
.npc-talk-bubble.active {
  background: linear-gradient(180deg, #6b241c 0%, #3d120d 100%);
  color: #ffe299;
  border-color: #e4b65c;
}
.npc-talk-bubble.active::after {
  background: #3d120d;
  border-right-color: #e4b65c;
  border-bottom-color: #e4b65c;
}
.npc-talk-bubble .talk-ico {
  flex: none;
  color: #7c3818;
}
.npc-talk-bubble.active .talk-ico {
  color: #ffe299;
}
@keyframes talk-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-2px); }
}
.npc-bubble {
  position: absolute;
  bottom: 94%;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  padding: 1px 6px;
  border-radius: 9px;
  background: rgba(18, 14, 10, 0.86);
  color: #f6e7c5;
  border: 1px solid rgba(226, 187, 104, 0.58);
  font-size: 10px;
  line-height: 1.35;
  letter-spacing: 0.02em;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55);
  pointer-events: none;
  animation: bubble-in 0.2s ease-out;
}
@keyframes bubble-in {
  from { opacity: 0; transform: translate(-50%, 4px) scale(0.92); }
  to { opacity: 1; transform: translate(-50%, 0) scale(1); }
}

/* 冒險者小隊成員標記、逃跑與交戰狀態 */
.live-npc.fleeing .npc-sprite {
  animation: npc-walk-bob 0.14s ease-in-out infinite;
}
.live-npc.fighting .npc-sprite {
  animation: skirmish-clash 0.36s ease-in-out infinite;
  filter: drop-shadow(0 0 4px rgba(255, 196, 82, 0.9)) drop-shadow(0 1px 1px #000);
}
.squad-pip {
  position: absolute;
  left: 8%;
  bottom: 8%;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #5cb8ff;
  border: 1.5px solid #102032;
  box-shadow: 0 0 4px rgba(92, 184, 255, 0.9);
  pointer-events: none;
  z-index: 3;
}

/* ===== 活體怪物立繪卡牌（普通怪 + 帶特殊標記的精英怪 + 交戰支援標籤） ===== */
.live-monster {
  position: absolute;
  left: 0;
  top: 0;
  width: var(--cell);
  height: var(--cell);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transform: translate3d(0, 0, 0);
  will-change: transform;
}
.live-monster::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 2%;
  width: 68%;
  height: 16%;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.52), transparent 72%);
  pointer-events: none;
  z-index: -1;
}
.m-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 86%;
  height: 102%;
  border-radius: 5px;
  background: linear-gradient(180deg, #2b1a16 0%, #170e0c 100%);
  border: 1.5px solid #c25747;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.72), inset 0 0 0 1px rgba(255, 200, 175, 0.16);
  overflow: visible;
  pointer-events: auto;
  cursor: pointer;
}
.m-card:hover {
  filter: brightness(1.12);
}
.live-monster.moving .m-card {
  animation: monster-bob 0.34s ease-in-out infinite;
}
.live-monster.fighting .m-card {
  animation: skirmish-clash 0.36s ease-in-out infinite;
  box-shadow: 0 0 10px rgba(255, 118, 64, 0.9), 0 2px 6px rgba(0, 0, 0, 0.8);
}
.m-card.elite {
  width: 94%;
  height: 110%;
  background: linear-gradient(180deg, #2d1438 0%, #17091e 100%);
  border: 2px solid #f4c44e;
  box-shadow:
    0 0 0 1.5px #a83ef2,
    0 0 11px rgba(196, 86, 255, 0.82),
    0 2px 7px rgba(0, 0, 0, 0.85);
  animation: elite-aura 2s ease-in-out infinite;
}
.elite-badge {
  position: absolute;
  top: -8px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 4px;
  border-radius: 7px;
  background: linear-gradient(90deg, #6e1ca8, #c4314b 60%, #e09622);
  color: #fff3bf;
  border: 1px solid #ffd86b;
  font: 900 8px/12px system-ui, sans-serif;
  white-space: nowrap;
  letter-spacing: 0.03em;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
  z-index: 4;
}
.m-art {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 4px;
  display: block;
}
.live-monster.flip .m-art,
.live-monster.flip .m-svg {
  transform: scaleX(-1);
}
.m-svg {
  width: 78%;
  height: 78%;
  margin-bottom: 6px;
  filter: drop-shadow(0 1px 1px #000);
}
.m-name {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 0 2px;
  border-radius: 0 0 4px 4px;
  background: linear-gradient(180deg, rgba(16, 10, 10, 0.25), rgba(12, 8, 8, 0.92));
  color: #f6e1c8;
  font-size: 8px;
  line-height: 1.3;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.m-card.elite .m-name {
  color: #ffe89e;
  background: linear-gradient(180deg, rgba(38, 12, 52, 0.35), rgba(24, 8, 34, 0.94));
}
.m-name em {
  font-style: normal;
  color: #ffd37a;
  margin-left: 1px;
}

/* 一級怪物無卡框 2D 像素精靈呈現（四向漫步＋交戰出招＋腳下柔影，不套用 CSS 翻轉） */
.m-pixel-wrap {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 118%;
  height: 118%;
  transform: translateY(-6%);
  overflow: visible;
  pointer-events: auto;
  cursor: pointer;
}
.m-pixel-wrap:hover .m-pixel-sprite {
  filter: drop-shadow(0 0 5px rgba(255, 214, 92, 0.9)) drop-shadow(0 2px 2px rgba(0, 0, 0, 0.75));
}
.monster-plumbob {
  pointer-events: auto;
  cursor: pointer;
}
.m-pixel-wrap.elite {
  width: 130%;
  height: 130%;
}
.m-pixel-sprite {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
  display: block;
  filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.72));
}
.m-pixel-wrap.elite .m-pixel-sprite {
  filter:
    drop-shadow(0 0 4px rgba(208, 108, 255, 0.9))
    drop-shadow(0 0 8px rgba(255, 212, 92, 0.55))
    drop-shadow(0 2px 3px rgba(0, 0, 0, 0.85));
}
.live-monster.pixel.moving .m-pixel-sprite {
  animation: monster-bob 0.3s ease-in-out infinite;
}
.live-monster.pixel.fighting .m-pixel-sprite {
  animation: skirmish-clash 0.36s ease-in-out infinite;
  filter: drop-shadow(0 0 5px rgba(255, 118, 64, 0.92)) drop-shadow(0 2px 2px rgba(0, 0, 0, 0.8));
}
.m-pixel-tag {
  position: absolute;
  left: 50%;
  bottom: -6px;
  transform: translateX(-50%);
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(16, 10, 10, 0.82);
  border: 1px solid rgba(212, 104, 86, 0.62);
  color: #f8e4cc;
  font-size: 8.5px;
  line-height: 1.35;
  white-space: nowrap;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.78);
  pointer-events: none;
  z-index: 4;
}
.m-pixel-tag.elite {
  background: rgba(28, 10, 38, 0.88);
  border-color: rgba(244, 196, 78, 0.82);
  color: #ffe89e;
}
.m-pixel-tag em {
  font-style: normal;
  color: #ffd37a;
  margin-left: 1px;
}

/* 怪物與冒險者交戰時彈出的「⚔ 支援」互動標籤 */
.support-tag {
  position: absolute;
  bottom: 106%;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  cursor: pointer;
  white-space: nowrap;
  padding: 2px 7px;
  min-height: 0;
  border-radius: 999px;
  border: 1.5px solid #ffe07d;
  background: linear-gradient(180deg, #d94626 0%, #8f1d14 100%);
  color: #fff6d1;
  font: 800 10px/1.3 system-ui, sans-serif;
  letter-spacing: 0.03em;
  box-shadow: 0 0 10px rgba(255, 120, 56, 0.85), 0 2px 6px rgba(0, 0, 0, 0.8);
  z-index: 8;
  animation: support-pop 1.15s ease-in-out infinite;
}
.support-tag.elite {
  background: linear-gradient(180deg, #8b2cc9 0%, #5c1378 100%);
  border-color: #ffe58a;
  box-shadow: 0 0 12px rgba(204, 96, 255, 0.9), 0 2px 6px rgba(0, 0, 0, 0.85);
}
.support-tag.locked {
  background: linear-gradient(180deg, rgba(64, 58, 52, 0.94) 0%, rgba(36, 32, 29, 0.96) 100%);
  border-color: rgba(188, 174, 152, 0.62);
  color: rgba(236, 226, 206, 0.88);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.72);
  animation: none;
  cursor: not-allowed;
}
.support-tag.locked:hover {
  filter: none;
  transform: translateX(-50%);
}
.m-lv {
  font-style: normal;
  font-weight: 700;
  margin-left: 3px;
  font-size: 0.86em;
  color: #ffd87a;
}
.support-tag:hover {
  filter: brightness(1.14);
  transform: translateX(-50%) scale(1.06);
}
@keyframes monster-bob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-2px); }
}
@keyframes skirmish-clash {
  0%, 100% { transform: translate(0, 0) rotate(0deg); }
  25% { transform: translate(-2px, -1px) rotate(-3deg); }
  75% { transform: translate(2px, -1px) rotate(3deg); }
}
@keyframes elite-aura {
  0%, 100% { box-shadow: 0 0 0 1.5px #a83ef2, 0 0 9px rgba(196, 86, 255, 0.72), 0 2px 7px rgba(0, 0, 0, 0.85); }
  50% { box-shadow: 0 0 0 2px #ffd86b, 0 0 15px rgba(226, 124, 255, 0.95), 0 2px 7px rgba(0, 0, 0, 0.85); }
}
@keyframes support-pop {
  0%, 100% { transform: translateX(-50%) translateY(0); }
  50% { transform: translateX(-50%) translateY(-2.5px); }
}
@media (prefers-reduced-motion: reduce) {
  .live-npc.walking .npc-sprite,
  .live-npc.fleeing .npc-sprite,
  .live-npc.fighting .npc-sprite,
  .live-monster.moving .m-card,
  .live-monster.fighting .m-card,
  .live-monster.pixel.moving .m-pixel-sprite,
  .live-monster.pixel.fighting .m-pixel-sprite,
  .m-card.elite,
  .support-tag { animation: none; }
  .click-beacon { animation: none; opacity: 0.65; }
}
/* 手機端 GPU 合成減負：關閉大量高清建築／精靈／精英怪的離屏 drop-shadow、揭霧濾鏡與燈火混合模式，確保城內與郊外皆 60fps 絲滑捲動 */
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .cam-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
  }
  .cam-actions {
    justify-content: flex-start;
    flex-wrap: nowrap;
  }
  .map-viewport {
    contain: layout style paint;
  }
  .dawnlight-bldg img,
  .dawnlight-prop img,
  .furniture-sprite,
  .pc-sprite,
  .follower-sprite,
  .live-npc .npc-sprite,
  .live-npc.hostile .npc-sprite,
  .live-npc.quest .npc-sprite,
  .live-npc.focused .npc-sprite,
  .m-pixel-sprite,
  .m-pixel-wrap.elite .m-pixel-sprite,
  .live-monster.pixel.fighting .m-pixel-sprite,
  .m-svg,
  .cell.done,
  .glyph,
  .emoji {
    filter: none;
  }
  .cell.reveal,
  .cell.reveal .glyph,
  .cell.reveal .emoji,
  .m-card.elite,
  .support-tag,
  .wb-marker {
    animation: none;
  }
  .warm-light-orb {
    mix-blend-mode: normal;
    animation: none;
  }
}

/* ==================== 醒目出城／入城／跨區／上下樓入口路標 ==================== */
.cell.has-portal {
  overflow: visible;
  z-index: 6;
}
.portal-beacon {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1.5px solid #ffd866;
  background: rgba(24, 15, 8, 0.92);
  color: #fff6d6;
  font-size: 10px;
  font-weight: 800;
  line-height: 1.1;
  white-space: nowrap;
  letter-spacing: 0.02em;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.9),
    0 0 10px rgba(255, 212, 82, 0.78),
    0 2px 6px rgba(0, 0, 0, 0.85);
  pointer-events: none;
  z-index: 8;
  animation: portal-pulse 2s ease-in-out infinite;
}
.portal-beacon.edge-right {
  left: auto;
  right: 2px;
  transform: translateY(-50%);
}
.portal-beacon.edge-left {
  left: 2px;
  transform: translateY(-50%);
}
.portal-beacon.edge-top {
  top: 2px;
  transform: translateX(-50%);
}
.portal-beacon.edge-bottom {
  top: auto;
  bottom: 2px;
  transform: translateX(-50%);
}
.portal-beacon.gate {
  border-color: #ffd452;
  background: linear-gradient(180deg, rgba(112, 58, 12, 0.95), rgba(54, 24, 6, 0.96));
  color: #fff3bf;
  box-shadow: 0 0 0 1px #000, 0 0 12px rgba(255, 210, 68, 0.88), 0 2px 6px rgba(0, 0, 0, 0.85);
}
.portal-beacon.exit {
  border-color: #5cf2a8;
  background: linear-gradient(180deg, rgba(14, 78, 52, 0.95), rgba(8, 42, 28, 0.96));
  color: #dcffec;
  box-shadow: 0 0 0 1px #000, 0 0 12px rgba(84, 240, 160, 0.82), 0 2px 6px rgba(0, 0, 0, 0.85);
}
.portal-beacon.link {
  border-color: #66e6ff;
  background: linear-gradient(180deg, rgba(16, 62, 88, 0.95), rgba(10, 32, 48, 0.96));
  color: #defaff;
  box-shadow: 0 0 0 1px #000, 0 0 12px rgba(96, 224, 255, 0.85), 0 2px 6px rgba(0, 0, 0, 0.85);
}
.portal-beacon.stairs {
  border-color: #dda6ff;
  background: linear-gradient(180deg, rgba(68, 28, 96, 0.95), rgba(34, 14, 52, 0.96));
  color: #f4e2ff;
  box-shadow: 0 0 0 1px #000, 0 0 12px rgba(212, 148, 255, 0.85), 0 2px 6px rgba(0, 0, 0, 0.85);
}
.portal-arrow {
  font-size: 11px;
  line-height: 1;
}
.portal-text {
  text-shadow: 0 1px 2px #000;
}
.portal-beacon.mini {
  padding: 0;
  width: 16px;
  height: 16px;
  justify-content: center;
  border-width: 1.5px;
  left: 50%;
  top: 50%;
  right: auto;
  bottom: auto;
  transform: translate(-50%, -50%);
}
.portal-beacon.mini .portal-arrow {
  font-size: 10px;
}
@keyframes portal-pulse {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.24); }
}

/* ==================== 明黃色《模擬人生》頭頂懸浮菱形水晶（委託目標重點標記） ==================== */
.sims-plumbob {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: 18px;
  height: 26px;
  pointer-events: none;
  z-index: 26;
  filter: drop-shadow(0 0 6px rgba(255, 224, 48, 0.98)) drop-shadow(0 2px 3px rgba(0, 0, 0, 0.85));
  animation: plumbob-bob 1.55s ease-in-out infinite;
}
.sims-plumbob-svg {
  display: block;
  width: 100%;
  height: 100%;
}
.sims-plumbob.monster-plumbob {
  top: -30px;
  width: 20px;
  height: 28px;
}
.sims-plumbob.npc-plumbob {
  top: -31px;
  width: 19px;
  height: 27px;
  filter: drop-shadow(0 0 8px rgba(255, 218, 46, 1)) drop-shadow(0 0 14px rgba(255, 180, 0, 0.72)) drop-shadow(0 2px 3px rgba(0, 0, 0, 0.92));
  transition: top 0.18s ease;
}
.sims-plumbob.npc-plumbob.emerald {
  filter: drop-shadow(0 0 8px rgba(46, 232, 126, 0.98)) drop-shadow(0 0 14px rgba(16, 185, 95, 0.72)) drop-shadow(0 2px 3px rgba(0, 0, 0, 0.92));
}
.sims-plumbob.npc-plumbob.with-emerald {
  left: calc(50% - 10px);
}
.sims-plumbob.npc-plumbob.emerald.with-quest {
  left: calc(50% + 10px);
}
.live-npc.focused .sims-plumbob.npc-plumbob {
  top: -66px;
}
.npc-comm-bubble {
  position: absolute;
  top: -12px;
  right: -8px;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: 9px 9px 9px 2px;
  background: #ffffff;
  border: 1.5px solid #2b2118;
  color: #1a120a;
  font-size: 11px;
  font-weight: 900;
  line-height: 15px;
  text-align: center;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  z-index: 16;
  pointer-events: none;
}
.npc-comm-bubble.ready {
  background: linear-gradient(180deg, #fff4be 0%, #f5c84b 100%);
  border-color: #5b3608;
  color: #3a1f00;
  box-shadow: 0 0 8px rgba(255, 206, 72, 0.72), 0 2px 6px rgba(0, 0, 0, 0.42);
}
.sims-plumbob.cell-plumbob {
  top: -14px;
  width: 17px;
  height: 24px;
  z-index: 12;
}
.sims-plumbob.cell-plumbob.clickable-plumbob {
  pointer-events: auto;
  cursor: pointer;
}
.sims-plumbob.cell-plumbob.mini {
  top: 50%;
  transform: translate(-50%, -50%);
  width: 13px;
  height: 19px;
}
@keyframes plumbob-bob {
  0%, 100% { transform: translateX(-50%) translateY(0) scale(1); }
  50% { transform: translateX(-50%) translateY(-5px) scale(1.07); }
}
.sims-plumbob.cell-plumbob.mini {
  animation: plumbob-bob-mini 1.55s ease-in-out infinite;
}
@keyframes plumbob-bob-mini {
  0%, 100% { transform: translate(-50%, -50%) scale(1); }
  50% { transform: translate(-50%, -62%) scale(1.1); }
}

.quest-target-badge {
  position: absolute;
  top: -7px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 5px;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffe55c, #d99700);
  border: 1px solid #4d2a00;
  color: #241300;
  font-size: 9px;
  font-weight: 800;
  line-height: 1.35;
  white-space: nowrap;
  box-shadow: 0 0 8px rgba(255, 224, 52, 0.85), 0 1px 2px rgba(0, 0, 0, 0.8);
  z-index: 6;
}
.m-pixel-wrap.quest-target .m-pixel-sprite {
  filter: drop-shadow(0 0 6px rgba(255, 222, 46, 0.92)) drop-shadow(0 2px 3px rgba(0, 0, 0, 0.85));
}
.m-pixel-tag.quest-target {
  border-color: #ffde45;
  background: linear-gradient(180deg, rgba(64, 44, 6, 0.95), rgba(32, 20, 3, 0.96));
  color: #fff3b0;
  box-shadow: 0 0 8px rgba(255, 220, 56, 0.72);
}
.m-card.quest-target {
  border-color: #ffde45;
  box-shadow: 0 0 0 1px #4d2a00, 0 0 12px rgba(255, 220, 56, 0.85);
}

/* 全景概覽模式下的怪物點與委託目標明黃水晶 */
.overview-monster-pin {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #e84b3c;
  border: 1px solid #1a0604;
  box-shadow: 0 0 4px rgba(232, 75, 60, 0.85);
  pointer-events: none;
  z-index: 18;
}
.overview-monster-pin.elite {
  width: 9px;
  height: 9px;
  background: #ff4b4b;
  border: 1.5px solid #ffd859;
  box-shadow: 0 0 6px rgba(255, 190, 60, 0.9);
}
.overview-monster-pin.quest-target {
  width: 16px;
  height: 22px;
  border-radius: 0;
  background: transparent;
  border: none;
  box-shadow: none;
  z-index: 24;
  filter: drop-shadow(0 0 6px rgba(255, 228, 52, 1)) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.95));
  animation: plumbob-bob-mini 1.5s ease-in-out infinite;
}
.overview-plumbob-svg {
  width: 100%;
  height: 100%;
}
.dungeon-engage-modal {
  display: grid;
  gap: 12px;
  padding: 4px 2px;
}
.dem-lead {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
}
.dem-target {
  color: #7c3f00;
}
.dem-elite {
  display: inline-block;
  margin-right: 4px;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 800;
  background: rgba(147, 51, 234, 0.15);
  border: 1px solid rgba(147, 51, 234, 0.55);
  color: #6b21a8;
}
.dem-cluster-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dem-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 5px;
  font-size: 12.5px;
  font-weight: 700;
  color: #3a2412;
  background: rgba(128, 86, 40, 0.14);
  border: 1px solid rgba(138, 94, 44, 0.42);
}
.dem-chip.elite {
  border-color: rgba(147, 51, 234, 0.55);
}
.dem-choices {
  display: grid;
  gap: 8px;
}
.dem-choice {
  display: grid;
  gap: 4px;
  text-align: left;
  padding: 10px 12px;
  border-radius: 7px;
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}
.dem-choice:hover {
  transform: translateY(-1px);
}
.dem-crush-note {
  margin: 0;
  padding: 6px 10px;
  border-radius: 5px;
  font-size: 12.5px;
  color: #5c3800;
  background: rgba(236, 178, 52, 0.22);
  border: 1px solid rgba(196, 134, 24, 0.5);
}
.dem-choice.crush {
  background: linear-gradient(180deg, rgba(132, 86, 16, 0.94), rgba(86, 52, 10, 0.97));
  border: 1.5px solid rgba(250, 208, 92, 0.85);
  color: #fff6dc;
}
.dem-choice.crush:hover {
  border-color: #ffe388;
  box-shadow: 0 4px 14px rgba(232, 174, 48, 0.42);
}
.dem-choice.ambush {
  background: linear-gradient(180deg, rgba(24, 66, 42, 0.9), rgba(14, 42, 26, 0.94));
  border: 1.5px solid rgba(108, 224, 148, 0.72);
  color: #e9ffef;
}
.dem-choice.ambush:hover {
  border-color: #9cffbd;
  box-shadow: 0 4px 14px rgba(52, 188, 98, 0.35);
}
.dem-choice.direct {
  background: linear-gradient(180deg, rgba(94, 28, 24, 0.92), rgba(58, 16, 14, 0.96));
  border: 1.5px solid rgba(242, 112, 92, 0.75);
  color: #fff0ec;
}
.dem-choice.direct:hover {
  border-color: #ff9c8a;
  box-shadow: 0 4px 14px rgba(226, 78, 56, 0.38);
}
.dem-choice-title {
  font-size: 14px;
  font-weight: 800;
}
.dem-choice-desc {
  font-size: 12px;
  opacity: 0.88;
  line-height: 1.45;
}
.dem-foot {
  display: flex;
  justify-content: flex-end;
}

/* 「一無所有者」序章即時任務提示氣泡（固定在桌面左側空白處，不遮擋地圖與角色卡） */
:global(.prologue-hint-bubble) {
  position: fixed;
  left: 14px;
  top: 252px;
  z-index: 42;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 226px;
  padding: 10px 12px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(32, 23, 14, 0.95), rgba(18, 13, 8, 0.97));
  border: 1.5px solid rgba(235, 190, 96, 0.85);
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.72),
    0 0 0 1px rgba(255, 228, 152, 0.16) inset,
    0 0 18px rgba(235, 186, 84, 0.24);
  color: #f6ead2;
  backdrop-filter: blur(6px);
  pointer-events: auto;
  font-family: inherit;
}
:global(.prologue-hint-bubble::after) {
  content: '';
  position: absolute;
  right: -6px;
  top: 26px;
  width: 10px;
  height: 10px;
  background: rgba(24, 17, 10, 0.96);
  border-top: 1.5px solid rgba(235, 190, 96, 0.85);
  border-right: 1.5px solid rgba(235, 190, 96, 0.85);
  transform: rotate(45deg);
  pointer-events: none;
}
:global(.prologue-hint-bubble .ph-top) {
  display: flex;
  align-items: center;
  gap: 6px;
}
:global(.prologue-hint-bubble .ph-beacon) {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: radial-gradient(circle, rgba(255, 214, 114, 0.36), rgba(180, 122, 34, 0.18));
  border: 1px solid rgba(246, 206, 118, 0.78);
  color: #ffe394;
  font-size: 11px;
  animation: ph-pulse 2.2s ease-in-out infinite;
}
@keyframes ph-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(246, 206, 118, 0.45); transform: scale(1); }
  50% { box-shadow: 0 0 10px 2px rgba(246, 206, 118, 0.25); transform: scale(1.06); }
}
:global(.prologue-hint-bubble .ph-badge) {
  flex: 1 1 auto;
  min-width: 0;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(214, 158, 56, 0.24);
  border: 1px solid rgba(240, 196, 102, 0.65);
  color: #ffe39a;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-align: center;
  white-space: nowrap;
}
:global(.prologue-hint-bubble .ph-title) {
  color: #fff3d2;
  font-size: 13.5px;
  line-height: 1.35;
  letter-spacing: 0.02em;
}
:global(.prologue-hint-bubble .ph-detail) {
  margin: 0;
  color: #e6d7bb;
  font-size: 12px;
  line-height: 1.5;
}
:global(.prologue-hint-bubble .ph-tip) {
  margin: 0;
  padding-top: 4px;
  border-top: 1px dashed rgba(235, 190, 96, 0.28);
  color: #f0ca7a;
  font-size: 11.5px;
  line-height: 1.45;
}
:global(.prologue-hint-bubble .ph-collapse) {
  flex: 0 0 auto;
  padding: 2px 7px;
  min-height: 0;
  border-radius: 6px;
  border: 1px solid rgba(214, 174, 100, 0.42);
  background: rgba(58, 42, 22, 0.68);
  color: #e4cfa2;
  font-size: 11px;
  cursor: pointer;
}
:global(.prologue-hint-bubble .ph-collapse:hover) {
  background: rgba(92, 66, 32, 0.88);
  border-color: rgba(244, 204, 118, 0.85);
  color: #fff6dc;
}
:global(.prologue-hint-pill) {
  position: fixed;
  left: 14px;
  top: 252px;
  z-index: 42;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 226px;
  padding: 6px 11px;
  min-height: 0;
  border-radius: 999px;
  background: rgba(26, 19, 11, 0.94);
  border: 1.5px solid rgba(235, 190, 96, 0.82);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.65);
  color: #ffe8ad;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:global(.prologue-hint-pill:hover) {
  background: rgba(46, 34, 18, 0.96);
  border-color: #ffe298;
  color: #fff8e2;
}
:global(.prologue-hint-pill .ph-pill-star) {
  color: #ffd978;
}
:global(.prologue-hint-enter-active),
:global(.prologue-hint-leave-active) {
  transition: opacity 0.22s ease, transform 0.22s ease;
}
:global(.prologue-hint-enter-from),
:global(.prologue-hint-leave-to) {
  opacity: 0;
  transform: translateX(-10px);
}
@media (max-width: 1024px) {
  :global(.prologue-hint-bubble) {
    left: 50%;
    top: auto;
    bottom: 66px;
    transform: translateX(-50%);
    width: min(460px, calc(100vw - 20px));
    padding: 8px 11px;
    gap: 4px;
  }
  :global(.prologue-hint-bubble::after) { display: none; }
  :global(.prologue-hint-pill) {
    left: 10px;
    top: auto;
    bottom: 66px;
    max-width: calc(100vw - 20px);
  }
  :global(.prologue-hint-enter-from),
  :global(.prologue-hint-leave-to) {
    transform: translateX(-50%) translateY(8px);
  }
}
</style>

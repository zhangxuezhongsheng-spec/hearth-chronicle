<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BoardStandee from './tabletop/BoardStandee.vue'
import { combatProjectionKey } from './tabletop/combatProjection'
import {
  computeBattleTileSpecs,
  SURFACE_SCALE,
  type BattleDioramaConfig,
  type BattleHighlightKind,
  type BattleTileHighlight,
} from './tabletop/battleDiorama3D'
import {
  abilityNeedsTile, abilityRangeOf, actorReachable, canMeleeAcrossElevation, chargeReachableLineCells, currentActor,
  elevationAt, elevationTier, elevationTierName, ensureCombatGrid, FACING_NAME,
  footprintCells, gridDist, isActive, isDying, isFriendlyFireAoe, isPassableTile, isThreatened, moveProvokesOpportunity, moveRangeFor, previewAoeCells,
  rampDirAt, validCastTiles, weaponRangeOf,
  type BattlePos, type CombatAction, type Combatant, type CombatState, type Facing, type ReachableCell,
} from '@/engine/combat'
import {
  dragonFrameUrl,
  hasPixelDragonSprite,
  preloadDragonSprites,
  type DragonAnimKind,
} from './ui/dragonSprites'
import {
  hasPixelMonsterSprite,
  pixelMonsterCombatUrl,
  preloadPixelMonsterSprites,
} from './ui/monsterSprites'
import { posKey } from '@/engine/combatGrid'
import { abilityAffinityAgainst, previewMoveOutcome, previewTargetOutcome, whyTargetBlocked, type AffinityBadge } from '@/engine/combatPreview'
import { enemies, type AbilityDef } from '@/engine/data'
import { npcKind } from '@/engine/npcs'
import type { TimelineEntry } from '@/engine/types'
import { fxOn } from '@/fx/fx'
import { elementColor } from '@/fx/combatFx'
import { playCombatSfx, sfxKindForElement, type SfxKind } from '@/fx/combatSfx'
import { resolveSpellVfx } from '@/fx/spellVfxCatalog'
import { resolveMartialVfx, resolveMoveVfx, type CombatVfxSpec } from '@/fx/martialVfxCatalog'
import { resolveSubclassVfx } from '@/fx/subclassVfxCatalog'
import SpellVfxLayer from './fx/SpellVfxLayer.vue'
import DamagePopBadge, { type DamagePopData, type DamagePopKind } from './fx/DamagePopBadge.vue'
import { useGame } from '@/stores/game'
import { monsterDraw } from './icons/monsterArt'
import { classifyNpcSprite } from './ui/npcSprites'
import { heroCombatPose4, heroDirFromFacing, preloadHeroSprites, type HeroDirection } from './ui/heroSprites'
import {
  charCombatActionUrl,
  charSpriteUrl,
  combatPresentationMode,
  hasCharExtraPose,
  hasCustomCharSprite,
  pickSkillActionPlan,
  preloadCharSpriteSet,
  resolveCharSpriteId,
  type SpriteResolveInput,
} from './ui/charSprites'
import { tileUrl, type TileKind } from './ui/tiles'
import CombatHoverTip, { type HoverTipData } from './CombatHoverTip.vue'
import D20Overlay, { type DiceRollCue } from './D20Overlay.vue'
import TurnOrderBar from './TurnOrderBar.vue'
import GameIcon from './ui/GameIcon.vue'
import { PSEUDO_3D_TILT_DEG, pseudo3dCellSize } from './combatPresentation'
import { moveStepMs } from './combatPlayback'

export type GridPending =
  | { kind: 'attack' }
  | { kind: 'shove' }
  | { kind: 'struggle' }
  | { kind: 'ability'; ability: AbilityDef; circle?: number }
  | { kind: 'item'; item: string }
  | null

interface VisualFx {
  id: number
  kind: SfxKind
  /** 百分比座標 (0..100) */
  fromX: number
  fromY: number
  toX: number
  toY: number
  ranged: boolean
  crit: boolean
}

interface MovingToken {
  id: number
  unit: Combatant
  xPct: number
  yPct: number
  hopPx: number
  dir: HeroDirection
}

const props = withDefaults(defineProps<{
  combat: CombatState
  pending: GridPending
  targets: Combatant[]
  shownHp: (c: Combatant) => number
  shownDown: (c: Combatant) => boolean
  shownPos?: (c: Combatant) => BattlePos | undefined
  replaying?: boolean
  playingActorId?: string | null
  diceCue: DiceRollCue | null
  speed?: 1 | 2
  /** 桌面一屏全覽模式：依容器剩餘高度自動縮放 7×12 正方形格，絕不裁切捲動 */
  tabletopSurface?: boolean
  fit?: boolean
}>(), { speed: 1, fit: false, replaying: false, playingActorId: null })

const emit = defineEmits<{
  act: [action: CombatAction]
  chooseTarget: [id: string]
  chooseTile: [tile: BattlePos]
  cancel: []
  diceLanded: [id: number]
  diceDone: [id: number]
}>()

const game = useGame()
const projection = inject(combatProjectionKey, ref(null))
const boardTarget = computed(() => props.tabletopSurface ? projection.value?.surface ?? null : null)
const grid = computed(() => ensureCombatGrid(props.combat))
const isDeploy = computed(() => props.combat.phase === 'deploy')
const actor = computed(() => (isDeploy.value ? null : currentActor(props.combat)))
const isPartyTurn = computed(() =>
  !isDeploy.value
  && props.combat.status === 'ongoing'
  && !!actor.value
  && actor.value.side === 'party'
  && !actor.value.autoAlly
  && isActive(actor.value)
  && !isDying(actor.value),
)
const FACING_DIRS: { dir: Facing; sym: string; label: string }[] = [
  { dir: 'N', sym: '▲', label: '朝北' },
  { dir: 'S', sym: '▼', label: '朝南' },
  { dir: 'W', sym: '◀', label: '朝西' },
  { dir: 'E', sym: '▶', label: '朝東' },
]

// 滑鼠螢幕座標（給 BG3 跟隨浮窗使用）
const mouseX = ref(0)
const mouseY = ref(0)
function onBoardMove(e: MouseEvent) {
  mouseX.value = e.clientX
  mouseY.value = e.clientY
}

// 戰前部署選中的我方隊員與拖動擺放狀態
const deployPick = ref<string | null>(null)
const dragId = ref<string | null>(null)
const dragging = ref(false)
const dragPos = ref({ x: 0, y: 0 })
const dragOverCell = ref<BattlePos | null>(null)
const dragOverKey = computed(() => (dragOverCell.value ? posKey(dragOverCell.value.x, dragOverCell.value.y) : null))
const dragUnit = computed(() => (dragId.value ? props.combat.combatants.find((c) => c.id === dragId.value) ?? null : null))
const dragOverSwap = computed(() => {
  if (!dragging.value || !dragOverKey.value || !dragId.value) return false
  const occupant = unitAtMap.value.get(dragOverKey.value)
  return !!occupant && occupant.side === 'party' && occupant.id !== dragId.value
})
let dragStart = { x: 0, y: 0 }
let dragOrigin: BattlePos | null = null
let suppressClick = false

watch(
  () => [props.combat.id, props.combat.phase] as const,
  () => {
    deployPick.value = isDeploy.value ? (props.combat.combatants.find((c) => c.side === 'party')?.id ?? null) : null
    cleanupDrag()
  },
  { immediate: true },
)

const hover = ref<BattlePos | null>(null)

// 一屏自適應 7×12 正方形戰棋尺寸（ResizeObserver 追蹤 .board-stage 可用空間）
const stageEl = ref<HTMLElement | null>(null)
const cellPx = ref<number | null>(null)
let stageRo: ResizeObserver | null = null

function recalcCellSize() {
  if (!props.fit) {
    cellPx.value = null
    return
  }
  if (!props.tabletopSurface && !stageEl.value) {
    cellPx.value = null
    return
  }
  const w = props.tabletopSurface ? 1600 : stageEl.value!.clientWidth
  const h = props.tabletopSurface ? 1000 : stageEl.value!.clientHeight
  if (w < 80 || h < 80) return
  const cols = grid.value.width
  const rowsN = grid.value.height
  cellPx.value = props.tabletopSurface
    ? Math.max(28, Math.floor(Math.min((w - 30 - (cols - 1)) / cols, (h - 28 - (rowsN - 1)) / rowsN)))
    : pseudo3dCellSize(w, h, cols, rowsN) ?? 28
}

const boardFrameStyle = computed(() => {
  if (!props.fit || !cellPx.value) return undefined
  const s = cellPx.value
  const cols = grid.value.width
  const rowsN = grid.value.height
  return {
    width: `${cols * s + (cols - 1) + 8}px`,
    height: `${rowsN * s + (rowsN - 1) + 8}px`,
    '--cell-px': `${s}px`,
    '--board-tilt': `${props.tabletopSurface ? 0 : PSEUDO_3D_TILT_DEG}deg`,
    '--board-counter-tilt': `${props.tabletopSurface ? 0 : -PSEUDO_3D_TILT_DEG}deg`,
  }
})

// Same unprojected pixel geometry drives the floor and independent upright objects.
function standeeAnchor(x: number, y: number, hop = 0, unit?: Combatant) {
  const s = cellPx.value ?? 128
  const w = grid.value.width * s + grid.value.width - 1 + 8
  const h = grid.value.height * s + grid.value.height - 1 + 8
  const fpW = Math.max(1, unit?.footprint?.w ?? 1)
  const fpH = Math.max(1, unit?.footprint?.h ?? 1)
  if (fpW > 1 || fpH > 1) {
    const cx = x + (fpW - 1) / 2
    return {
      x: (1600 - w) / 2 + 4 + cx * (s + 1) + s / 2,
      y: (1000 - h) / 2 + 4 + (y + fpH - 1) * (s + 1) + s * .92,
      width: s * (fpW * 1.16),
      height: s * (fpH * 1.24) + hop,
    }
  }
  return {
    x: (1600 - w) / 2 + 4 + x * (s + 1) + s / 2,
    y: (1000 - h) / 2 + 4 + y * (s + 1) + s * .90,
    width: s * .76,
    height: s * 1.18 + hop,
  }
}

/** 3D 賞桌側置傷害跳字直立錨點：緊貼怪物卡牌正身旁浮空面向鏡頭，絕不糊臉也不被遮擋！ */
function popStandeeAnchor(p: DamagePopData) {
  const s = cellPx.value ?? 128
  const w = grid.value.width * s + grid.value.width - 1 + 8
  const h = grid.value.height * s + grid.value.height - 1 + 8
  const sidePx = p.sideDir * s * (p.crit ? 0.72 : 0.64) + p.jitterX
  return {
    x: (1600 - w) / 2 + 4 + p.gridX * (s + 1) + s / 2 + sidePx,
    y: (1000 - h) / 2 + 4 + p.gridY * (s + 1) + s * 1.04 + p.jitterY * 0.45,
    width: s * (p.crit ? 2.55 : 1.85),
    height: s * (p.crit ? 2.25 : 1.78),
  }
}
watch(boardTarget, () => nextTick(recalcCellSize))
watch(stageEl, (el) => {
  stageRo?.disconnect()
  stageRo = null
  if (typeof ResizeObserver !== 'undefined' && el) {
    stageRo = new ResizeObserver(() => recalcCellSize())
    stageRo.observe(el)
  }
  recalcCellSize()
})
watch(() => [props.fit, props.tabletopSurface, grid.value.width, grid.value.height], () => recalcCellSize(), { immediate: true })

onMounted(() => {
  recalcCellSize()
  if (typeof ResizeObserver !== 'undefined' && stageEl.value) {
    stageRo = new ResizeObserver(() => recalcCellSize())
    stageRo.observe(stageEl.value)
  }
  window.addEventListener('resize', recalcCellSize)
  if (import.meta.env.DEV) {
    ;(window as unknown as Record<string, unknown>).__devPreviewCombatVfx = (opts: {
      action: string
      from: BattlePos
      targets: BattlePos[]
      moveKind?: 'charge' | 'leap' | 'retreat' | 'dash' | 'disengage' | 'knockback' | 'pull' | 'shove' | 'teleport'
      collided?: boolean
      crit?: boolean
      ranged?: boolean
      isBuff?: boolean
      isMiss?: boolean
      speedScale?: number
    }) => {
      const fromPct = cellCenterPct(opts.from)
      const targetPcts = opts.targets.map((p) => cellCenterPct(p))
      const spec = opts.moveKind
        ? resolveMoveVfx({ action: opts.action, moveKind: opts.moveKind, collided: opts.collided, isTeleport: opts.moveKind === 'teleport' })
        : resolveMartialVfx({
            action: opts.action,
            sfxKind: sfxKindForElement(undefined, opts.action),
            hasDamage: !opts.isBuff && !opts.isMiss,
            hasHeal: false,
            isBuff: !!opts.isBuff,
            isMiss: !!opts.isMiss,
            ranged: !!opts.ranged,
            hitCount: targetPcts.length,
          })
      if (!spec || !spellVfxRef.value) return null
      spellVfxRef.value.spawnSpell({
        id: fxSeq++,
        spec,
        fromX: fromPct.x,
        fromY: fromPct.y,
        targets: targetPcts.length ? targetPcts : [fromPct],
        crit: !!opts.crit,
        speedScale: opts.speedScale ?? 1.4,
        actionName: opts.action,
      })
      return spec.preset
    }
  }
})

onBeforeUnmount(() => {
  cleanupDrag()
  cancelAllMoveAnims()
  if (props.tabletopSurface) projection.value?.syncBattleGrid?.(null)
  stageRo?.disconnect()
  stageRo = null
  window.removeEventListener('resize', recalcCellSize)
  if (import.meta.env.DEV) {
    delete (window as unknown as Record<string, unknown>).__devPreviewCombatVfx
  }
})

function findDeployDropCell(clientX: number, clientY: number): BattlePos | null {
  if (typeof document === 'undefined' || !document.elementsFromPoint) return null
  const els = document.elementsFromPoint(clientX, clientY)
  for (const el of els) {
    if (!(el instanceof HTMLElement)) continue
    const btn = el.closest?.('[data-cell-x]') as HTMLElement | null
    if (!btn || (!stageEl.value?.contains(btn) && !(props.tabletopSurface && btn.dataset.combatId === props.combat.id))) continue
    const x = Number(btn.dataset.cellX)
    const y = Number(btn.dataset.cellY)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const g = grid.value
    if (x < 0 || x >= g.deployCols || y < 0 || y >= g.height) return null
    const tile = g.tiles[y * g.width + x]
    if (!tile || !isPassableTile(tile)) return null
    return { x, y }
  }
  return null
}

function onWindowPointerMove(e: PointerEvent) {
  if (!dragId.value) return
  if (!dragging.value) {
    if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 5) return
    dragging.value = true
  }
  dragPos.value = { x: e.clientX, y: e.clientY }
  dragOverCell.value = findDeployDropCell(e.clientX, e.clientY)
}

function onWindowPointerUp() {
  const id = dragId.value
  const wasDragging = dragging.value
  const target = dragOverCell.value
  const origin = dragOrigin
  cleanupDrag()
  if (wasDragging) {
    suppressClick = true
    window.setTimeout(() => { suppressClick = false }, 40)
    if (id && target && (!origin || target.x !== origin.x || target.y !== origin.y)) {
      emit('act', { type: 'deploy_move', id, x: target.x, y: target.y })
      deployPick.value = id
    }
  }
}

function cleanupDrag() {
  dragId.value = null
  dragging.value = false
  dragOverCell.value = null
  dragOrigin = null
  if (typeof window !== 'undefined') {
    window.removeEventListener('pointermove', onWindowPointerMove)
    window.removeEventListener('pointerup', onWindowPointerUp)
    window.removeEventListener('pointercancel', cleanupDrag)
  }
}

function onCellPointerDown(e: PointerEvent, c: (typeof rows.value)[number][number]) {
  if (!isDeploy.value || e.button !== 0 || !c.unit || c.unit.side !== 'party' || c.unit.autoAlly) return
  e.preventDefault()
  dragId.value = c.unit.id
  deployPick.value = c.unit.id
  dragOrigin = { x: c.x, y: c.y }
  dragStart = { x: e.clientX, y: e.clientY }
  dragPos.value = { x: e.clientX, y: e.clientY }
  dragOverCell.value = { x: c.x, y: c.y }
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', cleanupDrag)
}

// 單位棋子 DOM 引用（用於《爐石傳說》式卡牌傾斜衝撞與受擊抖動）
const tokenEls = new Map<string, HTMLElement>()
const cellTokenEls = new Map<string, { id: string; el: HTMLElement }>()
function setTokenEl(id: string, el: unknown, cellKey: string) {
  // A move may mount the destination before unmounting the source. Only the
  // owning cell may remove its ref; the old cell must not delete the new one.
  const previous = cellTokenEls.get(cellKey)
  if (previous && tokenEls.get(previous.id) === previous.el) tokenEls.delete(previous.id)
  if (el instanceof HTMLElement) {
    cellTokenEls.set(cellKey, { id, el })
    tokenEls.set(id, el)
  } else {
    cellTokenEls.delete(cellKey)
  }
}

// 戰棋疊層特效、跳字與流暢逐格移動動畫
const activeFx = ref<VisualFx[]>([])
const activePops = ref<DamagePopData[]>([])
const movingGhosts = ref<MovingToken[]>([])
const movingUnitIds = computed(() => new Set(movingGhosts.value.map((m) => m.unit.id)))
const moveRafs = new Map<string, number>()
let fxSeq = 1

function cancelAllMoveAnims() {
  for (const raf of moveRafs.values()) cancelAnimationFrame(raf)
  moveRafs.clear()
  movingGhosts.value = []
}

function dirFromDelta(dx: number, dy: number, fallback: HeroDirection): HeroDirection {
  if (dx === 0 && dy === 0) return fallback
  if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? 'up' : 'down'
  return dx < 0 ? 'left' : 'right'
}

type MoveAnimStyle = 'walk' | 'charge' | 'leap' | 'retreat' | 'knockback'

function playMoveAlongPath(unit: Combatant, path: BattlePos[], style: MoveAnimStyle = 'walk') {
  if (path.length < 2 || typeof requestAnimationFrame === 'undefined') return
  const prevRaf = moveRafs.get(unit.id)
  if (prevRaf !== undefined) cancelAnimationFrame(prevRaf)

  const id = fxSeq++
  const stepMs = moveStepMs(props.speed)
  const totalSteps = path.length - 1
  const spanDist = gridDist(path[0]!, path[path.length - 1]!)
  const totalMs = style === 'charge'
    ? Math.max(210, Math.round(totalSteps * stepMs * 0.56))
    : style === 'leap'
      ? Math.max(360, Math.round(stepMs * (1.85 + Math.min(1.1, spanDist * 0.16))))
      : style === 'retreat'
        ? Math.max(240, Math.round(totalSteps * stepMs * 0.72))
        : style === 'knockback'
          ? Math.max(200, Math.round(totalSteps * stepMs * 0.65))
          : totalSteps * stepMs
  const startPct = cellCenterPct(path[0]!)
  const defaultFacing: Facing = unit.side === 'enemy' ? 'W' : 'E'
  const initDir: HeroDirection = path[1]
    ? dirFromDelta(path[1].x - path[0]!.x, path[1].y - path[0]!.y, heroDirFromFacing(unit.facing, defaultFacing))
    : heroDirFromFacing(unit.facing, defaultFacing)
  const ghost: MovingToken = { id, unit, xPct: startPct.x, yPct: startPct.y, hopPx: 0, dir: initDir }
  movingGhosts.value = [...movingGhosts.value.filter((g) => g.unit.id !== unit.id), ghost]

  const startedAt = performance.now()
  const maxMs = Math.max(totalMs + 450, 1400)
  const finish = () => {
    const raf = moveRafs.get(unit.id)
    if (raf !== undefined) cancelAnimationFrame(raf)
    moveRafs.delete(unit.id)
    movingGhosts.value = movingGhosts.value.filter((g) => g.id !== id)
  }
  const tick = (now: number) => {
    // rAF uses the frame timestamp, which can precede performance.now() when
    // playback starts partway through that same frame.
    const elapsed = Math.max(0, now - startedAt)
    const progress = Math.min(1, elapsed / totalMs)
    const scaled = progress * totalSteps
    const segIdx = Math.min(totalSteps - 1, Math.floor(scaled))
    const segRaw = Math.min(1, scaled - segIdx)
    const segEase = style === 'charge'
      ? 1 - Math.pow(1 - segRaw, 2)
      : style === 'knockback'
        ? 1 - Math.pow(1 - segRaw, 3)
        : (segRaw < 0.5 ? 2 * segRaw * segRaw : 1 - Math.pow(-2 * segRaw + 2, 2) / 2)
    const p0 = cellCenterPct(path[segIdx]!)
    const p1 = cellCenterPct(path[segIdx + 1]!)
    const xPct = p0.x + (p1.x - p0.x) * segEase
    const yPct = p0.y + (p1.y - p0.y) * segEase
    // 依位移類型區分彈跳弧高：飛躍高拋物線騰空、後撤靈巧小跳、衝鋒低伏破風、擊退擦地掀飛
    const hopPx = style === 'leap'
      ? Math.sin(progress * Math.PI) * Math.min(54, Math.max(34, spanDist * 13))
      : style === 'retreat'
        ? Math.sin(progress * Math.PI) * 20
        : style === 'charge'
          ? Math.sin(segRaw * Math.PI) * 3.5
          : style === 'knockback'
            ? Math.sin(progress * Math.PI) * 5
            : Math.sin(segRaw * Math.PI) * 7

    const g0 = path[segIdx]!
    const g1 = path[segIdx + 1]!
    const segDir = style === 'retreat' || style === 'knockback'
      ? initDir
      : dirFromDelta(g1.x - g0.x, g1.y - g0.y, initDir)
    movingGhosts.value = movingGhosts.value.map((g) => (g.id === id ? { ...g, xPct, yPct, hopPx, dir: segDir } : g))

    if (progress < 1 && elapsed < maxMs) {
      moveRafs.set(unit.id, requestAnimationFrame(tick))
    } else {
      finish()
    }
  }
  moveRafs.set(unit.id, requestAnimationFrame(tick))
  // 保底清理：背景分頁 rAF 暫停時也不會讓棋子永遠停在 is-moving 隱藏態
  setTimeout(() => {
    if (movingGhosts.value.some((g) => g.id === id)) finish()
  }, maxMs)
}

watch(() => props.combat, () => {
  cancelAllMoveAnims()
})

function posOf(c: Combatant): BattlePos | undefined {
  return props.shownPos ? props.shownPos(c) : c.pos
}

const unitAtMap = computed(() => {
  const m = new Map<string, Combatant>()
  for (const c of props.combat.combatants) {
    const p = posOf(c)
    if (!p || props.shownDown(c) || c.fled) continue
    for (const cell of footprintCells(p, c.footprint)) {
      m.set(posKey(cell.x, cell.y), c)
    }
  }
  return m
})

/** 已倒地／死亡且未逃離戰場的單位（無論我方角色、NPC 或怪物，死亡後身體一律留在原格不消失，且不阻擋活人通行或選取） */
const corpsesAtMap = computed(() => {
  const m = new Map<string, Combatant[]>()
  for (const c of props.combat.combatants) {
    const p = posOf(c)
    if (!p || !props.shownDown(c) || c.fled) continue
    const k = posKey(p.x, p.y)
    const list = m.get(k)
    if (list) list.push(c)
    else m.set(k, [c])
  }
  return m
})

/**
 * 當前待選技能能不能把倒地單位救起來（復活 revive／治療 heal／ally_or_downed 目標）。
 * 只有在這種「救治模式」下，屍體才會升到可點擊層並亮起綠框；平常一律當地上殘留物，絕不擋選格。
 */
const healableCorpseIds = computed(() => {
  const out = new Set<string>()
  const p = props.pending
  if (!p || p.kind !== 'ability') return out
  const a = p.ability
  const canHeal = !!(a.revive || a.heal || a.target === 'ally_or_downed' || a.target === 'all_allies')
  if (!canHeal) return out
  for (const c of props.combat.combatants) {
    if (c.side === 'party' && props.shownDown(c) && !c.fled) out.add(c.id)
  }
  return out
})

function isUnitAnchorCell(c: Combatant, x: number, y: number): boolean {
  const p = posOf(c)
  return !!p && p.x === x && p.y === y
}

const reachable = computed<Map<string, ReachableCell>>(() => {
  if (props.replaying || movingGhosts.value.length > 0 || !isPartyTurn.value || !actor.value || props.pending) return new Map()
  return actorReachable(props.combat, actor.value)
})

const targetIds = computed(() => new Set(props.targets.map((t) => t.id)))

const tileModeAbility = computed<AbilityDef | null>(() => {
  if (props.pending?.kind === 'ability' && abilityNeedsTile(props.pending.ability)) return props.pending.ability
  return null
})

const castTileSet = computed(() => {
  const s = new Set<string>()
  if (!actor.value || !tileModeAbility.value) return s
  for (const p of validCastTiles(props.combat, actor.value, tileModeAbility.value)) s.add(posKey(p.x, p.y))
  return s
})

const rangeRingSet = computed(() => {
  const s = new Set<string>()
  if (!actor.value?.pos || !props.pending || tileModeAbility.value) return s
  if (props.pending.kind === 'item' || props.pending.kind === 'struggle') return s
  // 衝鋒／衝撞技能：僅高亮四向正交直線衝鋒軌道（同行或同列、遇障礙自動截斷）！
  if (props.pending.kind === 'ability' && props.pending.ability.move?.kind === 'charge') {
    const allOcc = new Set<string>()
    const foeOcc = new Set<string>()
    for (const c of props.combat.combatants) {
      if (c.id === actor.value.id || !c.pos || props.shownDown(c) || c.fled) continue
      const k = posKey(c.pos.x, c.pos.y)
      allOcc.add(k)
      if (c.side !== actor.value.side) foeOcc.add(k)
    }
    for (const p of chargeReachableLineCells(grid.value, actor.value.pos, props.pending.ability.move.dist, allOcc, foeOcc)) {
      s.add(posKey(p.x, p.y))
    }
    return s
  }
  const r = props.pending.kind === 'shove'
    ? 1
    : props.pending.kind === 'attack'
      ? weaponRangeOf(actor.value)
      : abilityRangeOf(actor.value, props.pending.ability)
  const restrictMeleeElev = r >= 1 && r <= 2 && (props.pending.kind !== 'ability' || props.pending.ability.target === 'enemy')
  for (let y = 0; y < grid.value.height; y++) {
    for (let x = 0; x < grid.value.width; x++) {
      const tile = grid.value.tiles[y * grid.value.width + x]
      if (tile === 'obstacle' || tile === 'void') continue
      if (gridDist(actor.value.pos, { x, y }) > r) continue
      if (restrictMeleeElev && !canMeleeAcrossElevation(grid.value, actor.value.pos, { x, y }, actor.value.footprint, undefined, r)) continue
      s.add(posKey(x, y))
    }
  }
  return s
})

const aoePreview = computed(() => {
  const empty = { cells: new Set<string>(), targets: new Set<string>(), friendlyTargets: new Set<string>() }
  if (!actor.value || !tileModeAbility.value || !hover.value) return empty
  const a = tileModeAbility.value
  if (!a.aoe) return empty
  if (!castTileSet.value.has(posKey(hover.value.x, hover.value.y))) return empty
  const res = previewAoeCells(props.combat, actor.value, a, hover.value)
  const friendlyTargets = new Set<string>()
  if (isFriendlyFireAoe(a)) {
    for (const t of res.targets) {
      if (t.side === actor.value.side && t.id !== actor.value.id) friendlyTargets.add(t.id)
    }
  }
  return {
    cells: new Set(res.cells.map((p) => posKey(p.x, p.y))),
    targets: new Set(res.targets.map((t) => t.id)),
    friendlyTargets,
  }
})

/** 玩家施放 AOE 技能／法術瞄準時，在每個敵方怪物頭頂顯示對此技能的弱點／抗性／免疫標記 */
const aoeAffinityMap = computed(() => {
  const map = new Map<string, AffinityBadge & { inScope: boolean }>()
  if (!isPartyTurn.value || !actor.value || props.pending?.kind !== 'ability') return map
  const a = props.pending.ability
  const isAoeSkill = !!a.aoe || a.target === 'all_enemies' || a.target === 'random_enemies'
  if (!isAoeSkill || !a.damage?.length) return map
  const hasHoveredTile = !!tileModeAbility.value?.aoe && aoePreview.value.cells.size > 0
  for (const u of props.combat.combatants) {
    if (!isActive(u) || u.side === actor.value.side) continue
    const aff = abilityAffinityAgainst(actor.value, u, a)
    if (!aff) continue
    const inScope = hasHoveredTile ? aoePreview.value.targets.has(u.id) : true
    map.set(u.id, { ...aff, inScope })
  }
  return map
})

const hoverMoveInfo = computed(() => {
  if (!actor.value?.pos || !hover.value || props.pending || isDeploy.value) return null
  const cell = reachable.value.get(posKey(hover.value.x, hover.value.y))
  if (!cell) return null
  const provokers = moveProvokesOpportunity(props.combat, actor.value, cell.path)
  const fullPath = [actor.value.pos, ...cell.path]
  const pts = fullPath.map((p) => ({
    x: ((p.x + 0.5) / grid.value.width) * 100,
    y: ((p.y + 0.5) / grid.value.height) * 100,
  }))
  const pointsStr = pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')
  return {
    cost: cell.cost,
    pathSet: new Set(cell.path.map((p) => posKey(p.x, p.y))),
    fullPath,
    provokers,
    pointsStr,
    steps: pts.slice(1),
    destPct: pts[pts.length - 1]!,
  }
})

/** BG3 風格滑鼠跟隨戰術預判浮窗資料（含：移到棋子上才彈出的單位狀態卡！） */
const hoverTip = computed<HoverTipData | null>(() => {
  if (!hover.value || props.diceCue || dragging.value) return null
  const h = hover.value
  const hk = posKey(h.x, h.y)
  const unit = unitAtMap.value.get(hk) ?? null

  // 部署階段或非我方操作時：滑鼠移到任一棋子上顯示其詳細狀態卡
  if (!isPartyTurn.value || !actor.value) {
    if (unit) {
      return { mode: 'unit', unit, shownHp: props.shownHp(unit), threatened: isThreatened(props.combat, unit) }
    }
    return null
  }
  const actUnit = actor.value

  // 1) 地格 AOE 技能懸停預覽
  if (tileModeAbility.value) {
    const a = tileModeAbility.value
    if (!castTileSet.value.has(hk)) return unit ? { mode: 'unit', unit, shownHp: props.shownHp(unit), threatened: isThreatened(props.combat, unit) } : null
    if (a.aoe) {
      const res = previewAoeCells(props.combat, actUnit, a, h)
      const circle = props.pending?.kind === 'ability' ? props.pending.circle : undefined
      const previews = res.targets.map((t) => previewTargetOutcome(props.combat, actUnit, t, { kind: 'ability', ability: a, circle }))
      return {
        mode: 'aoe',
        title: a.name,
        subtitle: `覆蓋 ${res.cells.length} 格・命中 ${previews.length} 個目標`,
        previews,
      }
    }
    return null
  }

  // 2) 單體瞄準（武器攻擊／技能／推擠）懸停在目標或射程外敵人上
  if (props.pending && (props.pending.kind === 'attack' || props.pending.kind === 'shove' || props.pending.kind === 'ability')) {
    if (!unit) return null
    const p = props.pending
    const title = p.kind === 'attack' ? `${actUnit.weapon.name}攻擊` : p.kind === 'shove' ? '推擠' : p.ability.name
    if (targetIds.value.has(unit.id)) {
      const preview = previewTargetOutcome(props.combat, actUnit, unit, {
        kind: p.kind,
        ...(p.kind === 'ability' ? { ability: p.ability, circle: p.circle } : {}),
      })
      const sub = p.kind === 'ability' && p.ability.type === 'spell' && p.circle ? `${p.circle} 環施放` : undefined
      return { mode: 'target', title, subtitle: sub, preview }
    }
    // 滑鼠停在不能打的敵人上：明確告知超距或視線被擋！
    const wantsFoe = p.kind === 'attack' || p.kind === 'shove' || p.ability.target === 'enemy'
    if (wantsFoe && unit.side !== actUnit.side) {
      const blocked = whyTargetBlocked(props.combat, actUnit, unit, {
        kind: p.kind,
        ...(p.kind === 'ability' ? { ability: p.ability } : {}),
      })
      if (blocked) return { mode: 'blocked', title, targetName: unit.name, blocked }
    }
    return { mode: 'unit', unit, shownHp: props.shownHp(unit), threatened: isThreatened(props.combat, unit) }
  }

  // 3) 空閒模式：滑鼠移到任一單位棋子上立刻彈出狀態浮窗；移到可達綠格顯示移動與借機預判！
  if (!props.pending) {
    if (unit) {
      return { mode: 'unit', unit, shownHp: props.shownHp(unit), threatened: isThreatened(props.combat, unit) }
    }
    const dest = reachable.value.get(hk)
    if (dest) {
      return { mode: 'move', preview: previewMoveOutcome(props.combat, actUnit, dest) }
    }
  }
  return null
})

// ---- 高精像素圖塊背景（複用並擴展大世界地圖 tiles.ts） ----

function baseThemeTile(theme: string): TileKind {
  switch (theme) {
    case 'forest': return 'grass'
    case 'dungeon': return 'stone'
    case 'town': return 'cobble'
    case 'indoor': return 'wood'
    case 'desert': return 'sand'
    case 'snow': return 'snow'
    case 'water': return 'cobble'
    case 'arena': return 'sand'
    case 'graveyard': return 'grave_ground'
    case 'castle': return 'castle_floor'
    case 'lava': return 'ash_ground'
    case 'swamp': return 'swamp_ground'
    default: return 'grass'
  }
}

function cellTileStyle(tile: string, theme: string, x: number, y: number): Record<string, string> {
  if (tile === 'void') return {}
  const base = baseThemeTile(theme)
  const baseUrl = tileUrl(base, x, y)
  if (!baseUrl) return {}

  if (tile === 'ground' || tile === 'stairs' || tile === 'ramp') {
    return { backgroundImage: `url(${baseUrl})` }
  }
  if (tile === 'obstacle') {
    if (theme === 'forest') return { backgroundImage: `url(${tileUrl('tree', x, y)})` }
    if (theme === 'snow') return { backgroundImage: `url(${tileUrl('snow_tree', x, y)}), url(${baseUrl})` }
    if (theme === 'graveyard') return { backgroundImage: `url(${tileUrl('dead_tree', x, y)})` }
    if (theme === 'castle') return { backgroundImage: `url(${tileUrl('battlement', x, y)})` }
    if (theme === 'lava') return { backgroundImage: `url(${tileUrl('obsidian_rock', x, y)})` }
    if (theme === 'swamp') return { backgroundImage: `url(${tileUrl((x + y) % 2 === 0 ? 'dead_tree' : 'rot_stump', x, y)})` }
    if (theme === 'desert' || theme === 'water') return { backgroundImage: `url(${tileUrl('rock', x, y)})` }
    return { backgroundImage: `url(${tileUrl('pillar', x, y)}), url(${baseUrl})` }
  }
  if (tile === 'cover') {
    if (theme === 'forest') return { backgroundImage: `url(${tileUrl((x + y) % 2 === 0 ? 'bush' : 'rock', x, y)})` }
    if (theme === 'graveyard') return { backgroundImage: `url(${tileUrl('tombstone', x, y)})` }
    if (theme === 'castle') return { backgroundImage: `url(${tileUrl((x + y) % 2 === 0 ? 'pillar' : 'crate', x, y)}), url(${baseUrl})` }
    if (theme === 'lava') return { backgroundImage: `url(${tileUrl('obsidian_rock', x, y)})` }
    if (theme === 'swamp') return { backgroundImage: `url(${tileUrl('rot_stump', x, y)})` }
    if (theme === 'indoor') return { backgroundImage: `url(${tileUrl((x + y) % 2 === 0 ? 'table' : 'barrel', x, y)})` }
    if (theme === 'town' || theme === 'water' || theme === 'arena') return { backgroundImage: `url(${tileUrl('crate', x, y)}), url(${baseUrl})` }
    return { backgroundImage: `url(${tileUrl('rock', x, y)})` }
  }
  // difficult 困難地形
  if (theme === 'forest') return { backgroundImage: `url(${tileUrl((x + y) % 2 === 0 ? 'puddle' : 'tallgrass', x, y)}), url(${baseUrl})` }
  if (theme === 'lava') return { backgroundImage: `url(${tileUrl('lava_pool', x, y)})` }
  if (theme === 'swamp') return { backgroundImage: `url(${tileUrl('bog_mire', x, y)})` }
  if (theme === 'graveyard') return { backgroundImage: `url(${tileUrl('puddle', x, y)}), url(${baseUrl})` }
  if (theme === 'water' || theme === 'snow') return { backgroundImage: `url(${tileUrl('water', x, y)})` }
  return { backgroundImage: `url(${tileUrl('puddle', x, y)}), url(${baseUrl})` }
}

// ---- 角色像素小人（全職業／全身分 21 幀差分）& 敵人滿格立繪／圖示 ----

preloadHeroSprites()
type CombatPoseKind = string
const unitPoses = ref<Record<string, { pose: CombatPoseKind; dir: HeroDirection | null }>>({})
const unitPoseTimers = new Map<string, ReturnType<typeof setTimeout>[]>()

function clearUnitPoseTimers(unitId: string) {
  const prev = unitPoseTimers.get(unitId)
  if (prev) {
    for (const t of prev) clearTimeout(t)
    unitPoseTimers.delete(unitId)
  }
}

function triggerUnitPose(unitId: string, pose: CombatPoseKind, ms: number, dir?: HeroDirection) {
  clearUnitPoseTimers(unitId)
  unitPoses.value = { ...unitPoses.value, [unitId]: { pose, dir: dir ?? null } }
  const timer = setTimeout(() => {
    const next = { ...unitPoses.value }
    delete next[unitId]
    unitPoses.value = next
    unitPoseTimers.delete(unitId)
  }, ms)
  unitPoseTimers.set(unitId, [timer])
}

/** 依序排程單一角色的多段實戰動作幀（支援基礎動作與特殊角色專屬技能連段） */
function triggerUnitPoseSequence(
  unitId: string,
  steps: { delay: number; pose: CombatPoseKind; dir?: HeroDirection }[],
  endMs: number,
) {
  clearUnitPoseTimers(unitId)
  const timers: ReturnType<typeof setTimeout>[] = []
  for (const s of steps) {
    if (s.delay <= 0) {
      unitPoses.value = { ...unitPoses.value, [unitId]: { pose: s.pose, dir: s.dir ?? null } }
    } else {
      timers.push(setTimeout(() => {
        unitPoses.value = { ...unitPoses.value, [unitId]: { pose: s.pose, dir: s.dir ?? null } }
      }, s.delay))
    }
  }
  timers.push(setTimeout(() => {
    const next = { ...unitPoses.value }
    delete next[unitId]
    unitPoses.value = next
    unitPoseTimers.delete(unitId)
  }, endMs))
  unitPoseTimers.set(unitId, timers)
}

const hasAnyPixelDragon = computed(() => props.combat.combatants.some((c) => hasPixelDragonSprite(c.defId)))
watch(
  hasAnyPixelDragon,
  (active) => {
    if (active) preloadDragonSprites()
  },
  { immediate: true },
)

function isPixelDragon(c: Combatant | null | undefined): boolean {
  return !!c && hasPixelDragonSprite(c.defId)
}

/** 27 種一級怪物專屬 2D 像素精靈（去卡牌化，支援四向待機／移動／左右攻擊／受擊／倒地） */
function isPixelMonster(c: Combatant | null | undefined): boolean {
  return !!c && !isPixelDragon(c) && !!c.defId && hasPixelMonsterSprite(c.defId)
}

function dragonFacesLeft(c: Combatant, overrideDir?: HeroDirection): boolean {
  const dir = overrideDir ?? unitPoses.value[c.id]?.dir
  if (dir === 'left') return true
  if (dir === 'right') return false
  return (c.facing ?? (c.side === 'enemy' ? 'W' : 'E')) !== 'E'
}

/** 穩重實心黑龍靜態精靈：平常固定最威武的待機立姿，攻擊／吐息／受擊時才切清楚定格幀 */
function dragonSpriteUrl(c: Combatant, overrideState?: 'walk'): string {
  if (props.shownDown(c) || isDying(c)) return dragonFrameUrl('down', 2)
  if (overrideState === 'walk') return dragonFrameUrl('move', 1)
  const pose = unitPoses.value[c.id]?.pose
  if (pose && pose.startsWith('dragon_')) {
    const parts = pose.split('_')
    const anim = parts[1] as DragonAnimKind
    const idx = Number(parts[2] ?? 0)
    if (anim) return dragonFrameUrl(anim, idx)
  }
  if (pose === 'hurt') return dragonFrameUrl('hit', 1)
  return dragonFrameUrl('idle', 0)
}

function isDragonBreathing(c: Combatant): boolean {
  return !!unitPoses.value[c.id]?.pose?.startsWith('dragon_breath_')
}

onBeforeUnmount(() => {
  for (const arr of unitPoseTimers.values()) for (const t of arr) clearTimeout(t)
  unitPoseTimers.clear()
})

function isUnitDefending(c: Combatant): boolean {
  return !!c.statuses?.some((st) => st.id === 'defending' || st.id === 'guard' || st.id === 'shield')
}

function resolveCombatantSpriteInput(c: Combatant): SpriteResolveInput | undefined {
  const st = game.state
  const outfitContext = st ? { state: st, area: game.area } : undefined
  if (c.defId && enemies[c.defId]) {
    if (hasCustomCharSprite(c.defId)) {
      return { id: c.defId, role: 'npc', classId: 'fighter', gender: 'male', outfitContext }
    }
    return undefined
  }
  if (c.id === 'pc') {
    const pc = st?.party.find((m) => m.id === 'pc') ?? st?.party?.[0]
    return { role: 'pc', classId: pc?.class, gender: pc?.gender, tags: pc?.tags }
  }
  const member = st?.party.find((m) => m.id === c.id)
  if (member) {
    return { id: c.npcId ?? member.id, role: 'party', classId: member.class, gender: member.gender, tags: member.tags, outfitContext }
  }
  const npc = c.npcId ? st?.npcs?.[c.npcId] : undefined
  if (npc) {
    return {
      id: npc.id,
      role: 'npc',
      classId: npc.character?.class ?? npc.class,
      gender: npc.gender,
      kind: npcKind(npc),
      tags: npc.tags,
      keeper: npc.keeper,
      occupation: npc.occupation,
      outfitContext,
    }
  }
  if (c.npcId) return { id: c.npcId, role: 'npc', kind: 'adventurer', outfitContext }
  return undefined
}

/** 凡採用高清像素立繪差分的角色（主角、隊友、自動盟友、人形 NPC）與具備專屬 2D 像素精靈的怪物一律走無卡牌框實戰對戰形式；其餘未繪製像素精靈的怪物維持原本卡牌形式不動 */
function isCharBattler(c: Combatant | null | undefined): boolean {
  if (!c) return false
  if (isPixelMonster(c)) return true
  const isMonster = !!(c.defId && enemies[c.defId])
  if (isMonster) return false
  const spriteInput = resolveCombatantSpriteInput(c)
  return combatPresentationMode({
    isMonster: false,
    spriteInput,
    hasPixelSprite: c.side === 'party' || !!c.npcId,
  }) === 'character'
}

function resolveCombatantSpriteId(c: Combatant): string {
  const input = resolveCombatantSpriteInput(c)
  if (input) return resolveCharSpriteId(input)
  const st = game.state
  const npc = c.npcId ? st?.npcs?.[c.npcId] : undefined
  if (npc) return classifyNpcSprite(npc, { outfitContext: st ? { state: st, area: game.area } : undefined }).spriteId
  return resolveCharSpriteId({ role: 'npc', kind: 'adventurer', classId: 'fighter', gender: 'male' })
}

watch(
  () => props.combat.combatants.map((c) => `${c.id}:${c.npcId ?? ''}:${c.defId ?? ''}:${resolveCombatantSpriteId(c)}`).join(','),
  () => {
    for (const c of props.combat.combatants) {
      if (isPixelMonster(c)) {
        preloadPixelMonsterSprites(c.defId)
      } else if (c.side === 'party' || !(c.defId && enemies[c.defId])) {
        preloadCharSpriteSet(resolveCombatantSpriteId(c))
      }
    }
  },
  { immediate: true },
)

function unitDynamicSpriteUrl(c: Combatant, overrideState?: 'walk', overrideDir?: HeroDirection): string {
  const sid = resolveCombatantSpriteId(c)
  const active = unitPoses.value[c.id]
  const defaultFacing: Facing = c.side === 'enemy' ? 'W' : 'E'
  const fallbackSide: 'left' | 'right' = c.side === 'enemy' ? 'left' : 'right'
  const dir: HeroDirection = overrideDir ?? active?.dir ?? heroDirFromFacing(c.facing, defaultFacing)
  if (props.shownDown(c) || isDying(c)) return charCombatActionUrl(sid, 'down', dir, fallbackSide)
  if (overrideState === 'walk') return charCombatActionUrl(sid, 'walk', dir, fallbackSide)
  if (active) return charCombatActionUrl(sid, active.pose, dir, fallbackSide)
  if (isUnitDefending(c)) {
    // 朝向北／南時保留上下正面與背影朝向（搭配護盾光環指示防禦），朝左／右顯示舉盾防禦幀
    if (dir === 'up' || dir === 'down') return charCombatActionUrl(sid, 'idle', dir, fallbackSide)
    return charCombatActionUrl(sid, 'defend', dir, fallbackSide)
  }
  return charCombatActionUrl(sid, 'idle', dir, fallbackSide)
}

function partySpriteUrl(c: Combatant, overrideState?: 'walk', overrideDir?: HeroDirection): string {
  if (isPixelMonster(c)) return pixelMonsterDynamicUrl(c, overrideState, overrideDir)
  return unitDynamicSpriteUrl(c, overrideState, overrideDir)
}

function pixelMonsterDynamicUrl(c: Combatant, overrideState?: 'walk', overrideDir?: HeroDirection): string {
  const defId = c.defId!
  const active = unitPoses.value[c.id]
  const defaultFacing: Facing = c.side === 'enemy' ? 'W' : 'E'
  const fallbackSide: 'left' | 'right' = c.side === 'enemy' ? 'left' : 'right'
  const dir: HeroDirection = overrideDir ?? active?.dir ?? heroDirFromFacing(c.facing, defaultFacing)
  if (props.shownDown(c) || isDying(c)) {
    return pixelMonsterCombatUrl(defId, 'down', dir, fallbackSide)
  }
  if (overrideState === 'walk') {
    return pixelMonsterCombatUrl(defId, 'walk', dir, fallbackSide)
  }
  if (active) {
    return pixelMonsterCombatUrl(defId, active.pose, dir, fallbackSide)
  }
  return pixelMonsterCombatUrl(defId, 'idle', dir, fallbackSide)
}

function enemyVisual(
  c: Combatant,
  overrideState?: 'walk',
  overrideDir?: HeroDirection,
): { kind: 'img'; src: string; smooth?: boolean } | { kind: 'svg'; path: string; color: string } | { kind: 'sprite'; src: string } {
  if (isPixelMonster(c)) {
    return { kind: 'sprite', src: pixelMonsterDynamicUrl(c, overrideState, overrideDir) }
  }
  if (c.defId && enemies[c.defId]) {
    const d = monsterDraw({ ...enemies[c.defId]!, id: c.defId })
    if ('img' in d) return { kind: 'img', src: d.img, smooth: d.smooth }
    return { kind: 'svg', path: d.path, color: d.color }
  }
  return { kind: 'sprite', src: unitDynamicSpriteUrl(c, overrideState, overrideDir) }
}

const dioramaConfig = computed<BattleDioramaConfig | null>(() => {
  if (!props.tabletopSurface || !cellPx.value) return null
  const g = grid.value
  return {
    id: props.combat.id,
    width: g.width,
    height: g.height,
    theme: g.theme,
    tiles: g.tiles,
    elevations: g.elevations,
    rampDirs: g.rampDirs,
    cellPx: cellPx.value,
  }
})

const dioramaElevationPx = computed<number[]>(() => {
  if (!dioramaConfig.value) return []
  return computeBattleTileSpecs(dioramaConfig.value).map((s) => Math.round(s.targetHeight / SURFACE_SCALE))
})

watch([projection, dioramaConfig], ([proj, cfg]) => {
  if (!props.tabletopSurface) return
  proj?.syncBattleGrid?.(cfg)
}, { immediate: true })

const rows = computed(() => {
  const g = grid.value
  const elevs = dioramaElevationPx.value
  return Array.from({ length: g.height }, (_, y) =>
    Array.from({ length: g.width }, (_, x) => {
      const k = posKey(x, y)
      const idx = y * g.width + x
      const tile = g.tiles[idx]!
      const isVoid = tile === 'void'
      const elevation = elevationAt(g, x, y)
      const rampDir = rampDirAt(g, x, y)
      const unit = unitAtMap.value.get(k) ?? null
      const corpses = corpsesAtMap.value.get(k) ?? []
      const reachCell = reachable.value.get(k)
      const canDeployHere = !isVoid && isDeploy.value && x < g.deployCols && isPassableTile(tile)
      const inCast = !isVoid && castTileSet.value.has(k)
      const inAoe = !isVoid && aoePreview.value.cells.has(k)
      const inRangeRing = !isVoid && rangeRingSet.value.has(k)
      const isTargetUnit = !!unit && targetIds.value.has(unit.id)
      const inHoverPath = !!hoverMoveInfo.value?.pathSet.has(k)
      const provokes = !!reachCell && !!actor.value && moveProvokesOpportunity(props.combat, actor.value, reachCell.path).length > 0
      const zPx = elevs[idx] ?? 0
      const isUnitAnchor = !!unit && isUnitAnchorCell(unit, x, y)
      const isBossFootprint = !!unit && ((unit.footprint?.w ?? 1) > 1 || (unit.footprint?.h ?? 1) > 1)
      return {
        x, y, k, tile, isVoid, elevation, rampDir, unit, corpses, isUnitAnchor, isBossFootprint, reachCell, canDeployHere, inCast, inAoe, inRangeRing, isTargetUnit, inHoverPath, provokes,
        bgStyle: isVoid
          ? undefined
          : props.tabletopSurface
            ? { transform: `translateZ(${zPx}px)` }
            : cellTileStyle(tile, g.theme, x, y),
        standeeStyle: isVoid ? {} : cellTileStyle(tile, g.theme, x, y),
      }
    }),
  )
})

watch([projection, rows, hover, isDeploy, actor, tileModeAbility, dioramaConfig], () => {
  if (!props.tabletopSurface || !projection.value?.syncBattleHighlights) return
  const list: BattleTileHighlight[] = []
  const isTp = tileModeAbility.value?.move?.kind === 'teleport' || tileModeAbility.value?.move?.kind === 'leap'
  for (const row of rows.value) {
    for (const c of row) {
      if (c.isVoid) continue
      let kind: BattleHighlightKind = 'none'
      if (c.inAoe) kind = 'aoe'
      else if (c.isTargetUnit) kind = 'target'
      else if (c.inHoverPath) kind = 'hover-path'
      else if (c.provokes) kind = 'provoke'
      else if (c.inCast) kind = isTp ? 'cast-tp' : 'cast-ok'
      else if (c.reachCell) kind = 'reachable'
      else if (isDeploy.value && c.canDeployHere) kind = 'deploy-ok'
      else if (isDeploy.value && c.x < grid.value.deployCols) kind = 'deploy'
      else if (c.inRangeRing) kind = 'in-range'
      else if (!isDeploy.value && c.unit && c.unit.id === actor.value?.id) kind = 'active'

      const hovered = !!hover.value && hover.value.x === c.x && hover.value.y === c.y
      if (kind !== 'none' || hovered) {
        list.push({ x: c.x, y: c.y, kind, hovered })
      }
    }
  }
  projection.value.syncBattleHighlights(list)
}, { immediate: true })

watch([projection, hoverMoveInfo, dioramaConfig], () => {
  if (!props.tabletopSurface || !projection.value?.syncBattlePath) return
  const info = hoverMoveInfo.value
  projection.value.syncBattlePath(info ? info.fullPath : [], (info?.provokers.length ?? 0) > 0)
}, { immediate: true })

function tileTip(c: (typeof rows.value)[number][number]): string {
  if (c.isVoid) return ''
  const tier = elevationTier(c.elevation)
  const tierName = elevationTierName(c.elevation)
  const elevTag = tier === 'high' ? '・高地' : tier === 'low' ? '・低地' : '・平地'
  const dirLabel = c.rampDir ? FACING_NAME[c.rampDir] : ''
  const lowTierName = elevationTierName(Math.floor(c.elevation))
  const highTierName = elevationTierName(Math.ceil(c.elevation))
  const base = c.tile === 'obstacle'
    ? `高障礙物${elevTag}（不可通行・阻擋遠程視線）`
    : c.tile === 'cover'
      ? `半掩體${elevTag}（不可通行・遠程躲於後方迴避 +2）`
      : c.tile === 'difficult'
        ? `困難地形${elevTag}（消耗 2 點移動力）`
        : c.tile === 'stairs'
          ? `石階樓梯（朝${dirLabel}連接 ${lowTierName} ↔ ${highTierName}）`
          : c.tile === 'ramp'
            ? `斜坡通道（朝${dirLabel}連接 ${lowTierName} ↔ ${highTierName}）`
            : `${tierName} (${c.x + 1}, ${c.y + 1})`
  if (c.unit) {
    const u = c.unit
    const range = weaponRangeOf(u)
    const mr = u.moveMax ?? moveRangeFor(u.attrs.dex)
    const extras = [
      ...(isDying(u) ? ['瀕死・需治療至 1 HP 以上'] : []),
      `地形 ${tierName}`,
      `HP ${props.shownHp(u)}/${u.maxHp}`,
      `先攻 ${u.initiative}`,
      `移動力 ${u.moveLeft ?? mr}/${mr}`,
      `射程 ${range}`,
    ]
    if (isThreatened(props.combat, u)) extras.push('被近戰牽制')
    if (c.isTargetUnit) extras.push('點擊發動攻擊')
    return `${u.name}（${extras.join('・')}）`
  }
  const corpseNote = c.corpses.length ? `・倒地：${c.corpses.map((x) => x.name).join('、')}` : ''
  if (isDeploy.value && c.canDeployHere) return `${base}${corpseNote} — 點此將選中隊員部署至此`
  if (c.inCast && tileModeAbility.value) {
    const a = tileModeAbility.value
    const label = a.move?.kind === 'teleport' ? '瞬移至此' : a.move?.kind === 'leap' ? '躍至此格' : `以此格為中心施放 ${a.name}`
    return `${base}${corpseNote} — ${label}`
  }
  if (c.reachCell) {
    return `${base}${corpseNote} — 點此移動（耗 ${c.reachCell.cost} 移動力${c.provokes ? '・⚠ 會觸發借機攻擊' : ''}）`
  }
  return `${base}${corpseNote}`
}

function onCellClick(c: (typeof rows.value)[number][number]) {
  if (c.isVoid) return
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (isDeploy.value) {
    if (c.unit && c.unit.side === 'party') {
      if (deployPick.value && deployPick.value !== c.unit.id && c.x < grid.value.deployCols) {
        emit('act', { type: 'deploy_move', id: deployPick.value, x: c.x, y: c.y })
        deployPick.value = c.unit.id
      } else {
        deployPick.value = c.unit.id
      }
      return
    }
    if (c.canDeployHere && deployPick.value) {
      emit('act', { type: 'deploy_move', id: deployPick.value, x: c.x, y: c.y })
    }
    return
  }

  if (!isPartyTurn.value || !actor.value) return

  if (tileModeAbility.value) {
    if (c.inCast) emit('chooseTile', { x: c.x, y: c.y })
    return
  }

  if (props.pending) {
    if (c.unit && c.isTargetUnit) emit('chooseTarget', c.unit.id)
    return
  }

  if (c.reachCell) {
    emit('act', { type: 'move', x: c.x, y: c.y })
  }
}

// ---- 《爐石傳說》式卡牌傾斜衝撞 + 全技能戰棋特效 + 音效 ----

function cellCenterPct(p: BattlePos): { x: number; y: number } {
  return {
    x: ((p.x + 0.5) / grid.value.width) * 100,
    y: ((p.y + 0.5) / grid.value.height) * 100,
  }
}

const spellVfxRef = ref<InstanceType<typeof SpellVfxLayer> | null>(null)

function onSpellShake(intensity: number) {
  const el = stageEl.value
  if (!el || typeof el.animate !== 'function' || intensity <= 0.5) return
  const px = Math.min(11, intensity)
  el.animate(
    [
      { transform: 'translate3d(0, 0, 0)' },
      { transform: `translate3d(${-px}px, ${px * 0.5}px, 0)`, offset: 0.2 },
      { transform: `translate3d(${px * 0.85}px, ${-px * 0.6}px, 0)`, offset: 0.42 },
      { transform: `translate3d(${-px * 0.5}px, ${-px * 0.3}px, 0)`, offset: 0.68 },
      { transform: `translate3d(${px * 0.25}px, ${px * 0.2}px, 0)`, offset: 0.85 },
      { transform: 'translate3d(0, 0, 0)' },
    ],
    { duration: Math.round(220 + px * 16), easing: 'ease-out' },
  )
}

function spawnFx(fx: Omit<VisualFx, 'id'>, duration = 560) {
  const id = fxSeq++
  activeFx.value = [...activeFx.value, { ...fx, id }]
  setTimeout(() => {
    activeFx.value = activeFx.value.filter((f) => f.id !== id)
  }, duration)
}

function spawnPop(
  pos: BattlePos,
  value: string,
  color: string,
  opts: {
    kind?: DamagePopKind
    badge?: string
    crit?: boolean
    delayMs?: number
    sideDir?: 1 | -1
    footprintW?: number
  } = {},
) {
  const id = fxSeq++
  const fpW = Math.max(1, opts.footprintW ?? 1)
  const centerGridX = pos.x + (fpW - 1) / 2
  const c = cellCenterPct({ x: centerGridX, y: pos.y })
  // 預設放在怪物右側；若靠棋盤最右側則自動改放左側，確保絕不裁切飛出畫面
  const autoDir: 1 | -1 = pos.x + fpW >= grid.value.width - 1 ? -1 : 1
  const sideDir = opts.sideDir ?? autoDir
  const crit = !!opts.crit
  const kind: DamagePopKind = opts.kind ?? (crit ? 'crit' : 'damage')
  const dur = crit ? 1420 : 1120

  const fire = () => {
    const sameCellCount = activePops.value.filter(
      (p) => Math.abs(p.gridX - centerGridX) < 0.8 && Math.abs(p.gridY - pos.y) < 0.8,
    ).length
    const pop: DamagePopData = {
      id,
      x: c.x,
      y: c.y,
      gridX: centerGridX,
      gridY: pos.y,
      sideDir,
      jitterX: sameCellCount * sideDir * 8,
      jitterY: -sameCellCount * 22,
      value,
      badge: opts.badge,
      kind,
      color,
      crit,
      standee: !!props.tabletopSurface,
    }
    activePops.value = [...activePops.value, pop]
    setTimeout(() => {
      activePops.value = activePops.value.filter((p) => p.id !== id)
    }, dur)
  }

  const delay = Math.max(0, opts.delayMs ?? 0)
  if (delay > 0) setTimeout(fire, delay)
  else fire()
}

/** 正常 RPG 角色對戰動作演出（支援上下左右 4 向突進與特殊角色專屬技能連段，無卡牌歪頭碰撞！） */
function playCharacterAction(
  actorUnit: Combatant,
  targetUnit: Combatant | undefined,
  ranged: boolean,
  crit: boolean,
  actionKind: 'attack' | 'defend' | 'buff',
  dir: HeroDirection,
  actionName?: string,
  isMiss = false,
) {
  const aEl = tokenEls.get(actorUnit.id)
  const tEl = targetUnit ? tokenEls.get(targetUnit.id) : undefined
  const slow = props.speed === 1 ? 1.28 : 1
  const monsterSprite = isPixelMonster(actorUnit)
  const plan = monsterSprite
    ? (actionKind === 'defend'
      ? { steps: [{ delay: 0, pose: 'idle' }], endMs: 420, motion: 'stationary' as const }
      : actionKind === 'buff'
        ? { steps: [{ delay: 0, pose: 'attack' }], endMs: 460, motion: 'stationary' as const }
        : ranged
          ? { steps: [{ delay: 0, pose: 'attack' }], endMs: 520, motion: 'ranged' as const }
          : { steps: [{ delay: 0, pose: 'walk' }, { delay: 115, pose: 'attack' }], endMs: 520, motion: 'melee' as const })
    : pickSkillActionPlan(resolveCombatantSpriteId(actorUnit), { actionName, crit, ranged, actionKind })
  const scaledSteps = plan.steps.map((s) => ({ delay: Math.round(s.delay * slow), pose: s.pose, dir }))
  const endMs = Math.round(plan.endMs * slow)

  // 1) 防禦動作：原地穩步沉肩切舉盾／雙匕招架幀
  if (actionKind === 'defend') {
    triggerUnitPoseSequence(actorUnit.id, scaledSteps, endMs)
    if (aEl && typeof aEl.animate === 'function') {
      aEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: 'translate(0, 2px) scale(1.04, 0.96)', filter: 'brightness(1.22) drop-shadow(0 0 8px rgba(130, 210, 255, 0.8))', offset: 0.32 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: Math.round(420 * slow), easing: 'ease-out' },
      )
    }
    return
  }

  // 2) 翻滾脫離／位移特技（例如琥珀的脫離、影步、移花接木：起跳 → 空中前滾翻 → 落地）
  if (plan.motion === 'roll_evade') {
    triggerUnitPoseSequence(actorUnit.id, scaledSteps, endMs)
    if (aEl && typeof aEl.animate === 'function') {
      const hopX = dir === 'left' ? -14 : (dir === 'right' ? 14 : 0)
      aEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: `translate(${hopX * 0.5}px, -10px) scale(1.06)`, filter: 'brightness(1.18)', offset: 0.45 },
          { transform: `translate(${hopX}px, 1px) scale(1.02, 0.96)`, filter: 'brightness(1.08)', offset: 0.78 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: Math.round(480 * slow), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
    }
    return
  }

  // 3) 增益／潛行蓄勢／對自己或友軍施放
  if (plan.motion === 'stationary' || !targetUnit || targetUnit.id === actorUnit.id) {
    triggerUnitPoseSequence(actorUnit.id, scaledSteps, endMs)
    if (aEl && typeof aEl.animate === 'function') {
      aEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: 'translate(0, -4px) scale(1.06)', filter: 'brightness(1.25)', offset: 0.42 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: Math.round(420 * slow), easing: 'ease-out' },
      )
    }
    return
  }

  // 計算至目標的位移向量（相容 3D 桌遊地板座標與 2D 畫面座標）
  let dx = dir === 'left' ? -32 : (dir === 'right' ? 32 : 0)
  let dy = dir === 'up' ? -32 : (dir === 'down' ? 32 : 0)
  if (aEl && tEl && tEl !== aEl) {
    const ap = posOf(actorUnit)
    const tp = posOf(targetUnit)
    if (props.tabletopSurface && ap && tp && cellPx.value) {
      dx = (tp.x - ap.x) * (cellPx.value + 1)
      dy = (tp.y - ap.y) * (cellPx.value + 1)
    } else {
      const ar = aEl.getBoundingClientRect()
      const tr = tEl.getBoundingClientRect()
      dx = tr.left + tr.width / 2 - (ar.left + ar.width / 2)
      dy = tr.top + tr.height / 2 - (ar.top + ar.height / 2)
    }
  }

  triggerUnitPoseSequence(actorUnit.id, scaledSteps, endMs)

  if (plan.motion === 'ranged') {
    // 4) 遠程／法術攻擊：穩立原地朝目標方向微步前踏施放，絕不撞過去！
    const stepX = dir === 'left' ? -7 : (dir === 'right' ? 7 : 0)
    const stepY = dir === 'up' ? -6 : (dir === 'down' ? 6 : -2)
    const dur = Math.round(520 * slow)
    if (aEl && typeof aEl.animate === 'function') {
      aEl.style.zIndex = '20'
      const anim = aEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: `translate(${stepX}px, ${stepY}px) scale(${crit ? 1.12 : 1.06})`, filter: `brightness(${crit ? 1.32 : 1.16})`, offset: 0.36 },
          { transform: `translate(${stepX * 0.6}px, ${stepY * 0.5}px) scale(1.03)`, filter: 'brightness(1.08)', offset: 0.68 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
      anim.onfinish = () => { aEl.style.zIndex = '' }
      anim.oncancel = () => { aEl.style.zIndex = '' }
    }
  } else {
    // 5) 近戰突進／翻滾切入連斬：按四向直立疾步或前滾翻逼近敵前 → 依技能連段揮斬／疾刺／三連刃閃 → 收招回位
    const reach = plan.motion === 'roll_in' ? 0.66 : 0.62
    const dur = Math.round((plan.steps.length >= 4 ? 640 : 560) * slow)
    const hopPeak = plan.motion === 'roll_in' ? -10 : -3
    if (aEl && typeof aEl.animate === 'function') {
      const groundDash = props.tabletopSurface && projection?.value?.lunge(aEl, dx, dy, dur, reach, 0)
      const localDx = groundDash ? 0 : dx
      const localDy = groundDash ? 0 : dy
      aEl.style.zIndex = '20'
      const anim = aEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: `translate(${localDx * reach}px, ${localDy * reach + hopPeak}px) scale(${crit ? 1.14 : 1.07})`, filter: `brightness(${crit ? 1.36 : 1.16})`, offset: 0.32 },
          { transform: `translate(${localDx * reach}px, ${localDy * reach}px) scale(${crit ? 1.16 : 1.09})`, filter: `brightness(${crit ? 1.42 : 1.2})`, offset: 0.68 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
      anim.onfinish = () => { aEl.style.zIndex = '' }
      anim.oncancel = () => { aEl.style.zIndex = '' }
    }
  }

  // 6) 目標受擊震退（若為失手 Miss 則交由目標閃避動畫處理，不誤播受擊閃紅）
  if (!isMiss && tEl && tEl !== aEl && typeof tEl.animate === 'function') {
    const len = Math.max(1, Math.hypot(dx, dy))
    const kx = (dx / len) * (crit ? 10 : 6)
    const ky = (dy / len) * (crit ? 10 : 6)
    const targetIsChar = isCharBattler(targetUnit)
    const tilt = targetIsChar ? 0 : (dx >= 0 ? (crit ? 10 : 7) : (crit ? -10 : -7))
    setTimeout(() => {
      tEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: `translate(${kx}px, ${ky}px) scale(${targetIsChar ? 0.96 : 0.92}) rotate(${tilt}deg)`, filter: 'brightness(1.75) saturate(1.4)', offset: 0.28 },
          { transform: `translate(${-kx * 0.3}px, ${-ky * 0.3}px) scale(1.02)`, filter: 'brightness(1.2)', offset: 0.62 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: Math.round(280 * slow), easing: 'ease-out' },
      )
    }, Math.round((ranged ? 190 : 185) * slow))
  }
}

/** 爐石傳說式攻擊衝撞（僅供怪物與尚未繪製立繪的卡牌單位使用，維持原樣不動） */
function playHearthstoneLunge(actorId: string, targetId: string | undefined, ranged: boolean, crit: boolean) {
  const aEl = tokenEls.get(actorId)
  if (!aEl || typeof aEl.animate !== 'function') return
  const tEl = targetId ? tokenEls.get(targetId) : undefined
  let dx = 28
  let dy = 0
  if (tEl && tEl !== aEl) {
    const aUnit = props.combat.combatants.find((c) => c.id === actorId)
    const tUnit = props.combat.combatants.find((c) => c.id === targetId)
    const ap = aUnit ? posOf(aUnit) : undefined
    const tp = tUnit ? posOf(tUnit) : undefined
    if (props.tabletopSurface && ap && tp && cellPx.value) {
      dx = (tp.x - ap.x) * (cellPx.value + 1)
      dy = (tp.y - ap.y) * (cellPx.value + 1)
    } else {
      const ar = aEl.getBoundingClientRect()
      const tr = tEl.getBoundingClientRect()
      dx = tr.left + tr.width / 2 - (ar.left + ar.width / 2)
      dy = tr.top + tr.height / 2 - (ar.top + ar.height / 2)
    }
  } else {
    const actUnit = props.combat.combatants.find((c) => c.id === actorId)
    dx = actUnit?.side === 'enemy' ? -32 : 32
  }

  const tilt = dx >= 0 ? (crit ? 18 : 13) : (crit ? -18 : -13)
  const reach = ranged ? 0.22 : 0.72
  const pullBack = ranged ? -0.1 : -0.16

  const slow = props.speed === 1 ? 1.32 : 1
  const duration = Math.round((ranged ? 380 : 440) * slow)
  // 立卡的局部 Y 是高度；衝撞必須沿棋盤 X/Z 移動，而非把棋子甩向空中。
  const groundLunge = props.tabletopSurface && projection?.value?.lunge(aEl, dx, dy, duration, reach, pullBack)
  const localDx = groundLunge ? 0 : dx
  const localDy = groundLunge ? 0 : dy
  // 讓攻擊棋子臨時浮在最頂層
  aEl.style.zIndex = '20'
  const anim = aEl.animate(
    [
      { transform: 'translate(0, 0) scale(1) rotate(0deg)', filter: 'brightness(1)' },
      { transform: `translate(${localDx * pullBack}px, ${localDy * pullBack - 6}px) scale(1.16) rotate(${-tilt * 0.45}deg)`, filter: 'brightness(1.2)', offset: 0.28 },
      { transform: `translate(${localDx * reach}px, ${localDy * reach - 3}px) scale(${crit ? 1.28 : 1.2}) rotate(${tilt}deg)`, filter: `brightness(${crit ? 1.45 : 1.25})`, offset: 0.56 },
      { transform: `translate(${localDx * reach * 0.85}px, ${localDy * reach * 0.85}px) scale(1.12) rotate(${tilt * 0.7}deg)`, offset: 0.68 },
      { transform: 'translate(0, 0) scale(1) rotate(0deg)', filter: 'brightness(1)' },
    ],
    { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  )
  anim.onfinish = () => { aEl.style.zIndex = '' }
  anim.oncancel = () => { aEl.style.zIndex = '' }

  // 受擊棋子在撞擊瞬間後仰抖動 + 閃光
  if (tEl && tEl !== aEl && typeof tEl.animate === 'function') {
    const len = Math.max(1, Math.hypot(dx, dy))
    const kx = (dx / len) * (crit ? 11 : 7)
    const ky = (dy / len) * (crit ? 11 : 7)
    setTimeout(() => {
      tEl.animate(
        [
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
          { transform: `translate(${kx}px, ${ky}px) scale(0.92) rotate(${tilt * 0.55}deg)`, filter: 'brightness(1.9) saturate(1.6)', offset: 0.25 },
          { transform: `translate(${-kx * 0.4}px, ${-ky * 0.4}px) scale(1.03)`, filter: 'brightness(1.3)', offset: 0.6 },
          { transform: 'translate(0, 0) scale(1)', filter: 'brightness(1)' },
        ],
        { duration: Math.round(280 * slow), easing: 'ease-out' },
      )
    }, Math.round((ranged ? 180 : 210) * slow))
  }
}

/** 播放一筆戰鬥紀錄對應的完整戰棋動畫與音效（使用時間軸當前幀座標，絕不提前瞬移或重複播放） */
function playEntryFx(t: TimelineEntry) {
  if (!fxOn()) return
  if (t.staminaLog || t.joinAlly) return
  const actorUnit = props.combat.combatants.find((c) => c.id === t.actor)
  const targetUnit = t.target ? props.combat.combatants.find((c) => c.id === t.target) : undefined
  const effects = t.effects ?? []
  const crit = t.result === 'critical'
  const vfxSpeedScale = props.speed === 1 ? 1.12 : 0.76

  // 0) 動態召喚增援特效：於每個召喚落點播放專屬召喚法陣與導能光束！
  if (t.summons && t.summons.length > 0) {
    const casterPos = actorUnit ? posOf(actorUnit) : t.summons[0]!.pos
    const fromC = cellCenterPct(casterPos)
    const targetC = t.summons.map((s) => cellCenterPct(s.pos))
    playCombatSfx('teleport', false)
    const summonSpec = resolveSpellVfx({
      action: t.action.includes('召喚') ? t.action : `${t.action}・召喚增援`,
      sfxKind: 'force',
      hasDamage: false,
      hasHeal: false,
      isBuff: true,
      hitCount: targetC.length,
    })
    if (summonSpec && spellVfxRef.value) {
      spellVfxRef.value.spawnSpell({
        id: fxSeq++,
        spec: summonSpec,
        fromX: fromC.x,
        fromY: fromC.y,
        targets: targetC,
        crit: false,
        speedScale: vfxSpeedScale,
        actionName: t.action,
      })
    }
    return
  }

  // 1) 統一播放本條紀錄包含的所有棋子位移（移動／衝鋒／飛躍／後撤／推擠／擊退／拉近／瞬移）
  const moveList = t.moves?.length
    ? t.moves
    : (t.movePath && t.movePath.length >= 2 && actorUnit ? [{ id: actorUnit.id, path: t.movePath }] : [])
  const isChargeMove = /衝鋒至|直線衝鋒/.test(t.action)
  const isLeapMove = /飛躍至|飛躍/.test(t.action)
  const isRetreatMove = /後撤至/.test(t.action)
  const isDashMove = t.action.startsWith('疾跑')
  const isDisengageMove = t.action.startsWith('脫離')
  const effTextAll = effects.map((e) => e.text ?? '').join(' ')
  const hasPullMove = /被拉近/.test(effTextAll)
  const hasWallCollided = /撞上障礙物/.test(effTextAll)

  let anyTeleport = false
  let playedMoveCanvasVfx = false
  let playedShoveCanvasVfx = false
  let playedSubclassTeleportVfx = false
  const hasAnyDamageEffect = effects.some((e) => (e.damage ?? 0) > 0)
  for (const mv of moveList) {
    const mover = props.combat.combatants.find((c) => c.id === mv.id)
    if (!mover || mv.path.length < 2) continue
    const fromC = cellCenterPct(mv.path[0]!)
    const toC = cellCenterPct(mv.path[mv.path.length - 1]!)
    const pathPcts = mv.path.map((p) => cellCenterPct(p))

    if (mv.teleport) {
      anyTeleport = true
      // 純自身位移型子職業技（暗幕遁步／影步瞬閃／御劍凌虛陣）直接以起迄點演出專屬子職業特效，避免重複疊加
      const scTpSpec = !hasAnyDamageEffect ? resolveSubclassVfx({ action: t.action }) : null
      // 影步等非魔法暗影位移優先走專屬暗影瞬閃，其餘法術維持奧術傳送陣
      const tpSpec: CombatVfxSpec | null =
        scTpSpec ??
        resolveMoveVfx({ action: t.action, isTeleport: true, moveKind: 'teleport' }) ??
        resolveSpellVfx({
          action: t.action,
          sfxKind: 'teleport',
          hasDamage: false,
          hasHeal: false,
          isBuff: false,
          isTeleport: true,
          hitCount: 1,
        })
      if (tpSpec && spellVfxRef.value) {
        playedMoveCanvasVfx = true
        if (scTpSpec) playedSubclassTeleportVfx = true
        spellVfxRef.value.spawnSpell({
          id: fxSeq++,
          spec: tpSpec,
          fromX: fromC.x,
          fromY: fromC.y,
          targets: [toC],
          crit: false,
          speedScale: props.speed === 1 ? 1.15 : 0.78,
          actionName: t.action,
          pathPcts,
        })
      } else {
        spawnFx({ kind: 'teleport', fromX: fromC.x, fromY: fromC.y, toX: fromC.x, toY: fromC.y, ranged: false, crit: false }, 460)
        spawnFx({ kind: 'teleport', fromX: fromC.x, fromY: fromC.y, toX: toC.x, toY: toC.y, ranged: false, crit: false }, 560)
      }
    } else {
      const isSelfMove = mover.id === actorUnit?.id
      const moveStyle: MoveAnimStyle = !isSelfMove
        ? 'knockback'
        : isChargeMove
          ? 'charge'
          : isLeapMove
            ? 'leap'
            : isRetreatMove
              ? 'retreat'
              : 'walk'
      playMoveAlongPath(mover, mv.path, moveStyle)

      // 替衝鋒／飛躍／後撤／擊退／拉近／撞牆補齊專屬 60fps Canvas 軌跡與衝擊特效！
      const moveVfxSpec = !isSelfMove
        ? resolveMoveVfx({
            action: t.action,
            moveKind: hasPullMove ? 'pull' : 'knockback',
            collided: hasWallCollided,
          })
        : isChargeMove
          ? resolveMoveVfx({ action: t.action, moveKind: 'charge' })
          : isLeapMove
            ? resolveMoveVfx({ action: t.action, moveKind: 'leap' })
            : isRetreatMove
              ? resolveMoveVfx({ action: t.action, moveKind: 'retreat' })
              : null

      if (moveVfxSpec && spellVfxRef.value) {
        playedMoveCanvasVfx = true
        if (!isSelfMove) playedShoveCanvasVfx = true
        spellVfxRef.value.spawnSpell({
          id: fxSeq++,
          spec: moveVfxSpec,
          fromX: fromC.x,
          fromY: fromC.y,
          targets: [toC],
          crit: false,
          speedScale: vfxSpeedScale,
          actionName: t.action,
          pathPcts,
        })
      }
    }
  }

  if (t.action.startsWith('移動至') || isDashMove || isDisengageMove || isChargeMove || isRetreatMove) {
    playCombatSfx(isChargeMove ? 'charge' : 'move')
    const ap = actorUnit ? posOf(actorUnit) : undefined
    if (ap && (isDashMove || isDisengageMove)) {
      const c = cellCenterPct(ap)
      const dashSpec = resolveMoveVfx({ action: t.action, moveKind: isDashMove ? 'dash' : 'disengage' })
      if (dashSpec && spellVfxRef.value) {
        spellVfxRef.value.spawnSpell({
          id: fxSeq++,
          spec: dashSpec,
          fromX: c.x,
          fromY: c.y,
          targets: [c],
          crit: false,
          speedScale: vfxSpeedScale,
          actionName: t.action,
        })
      } else {
        spawnFx({ kind: 'buff', fromX: c.x, fromY: c.y, toX: c.x, toY: c.y, ranged: false, crit: false }, 460)
      }
    }
    return
  }

  // 2) 純瞬移／飛躍位移紀錄
  if (/瞬移|飛躍/.test(t.action)) {
    const isWindLeap = isLeapMove && /疾步|輕功|踏風/.test(t.action)
    playCombatSfx(isLeapMove ? (isWindLeap ? 'move' : 'leap') : 'teleport')
    const ap = actorUnit ? posOf(actorUnit) : undefined
    if (!anyTeleport && !playedMoveCanvasVfx && ap) {
      const c = cellCenterPct(ap)
      const fallbackSpec = resolveMoveVfx({ action: t.action, moveKind: isLeapMove ? 'leap' : 'teleport' })
      if (fallbackSpec && spellVfxRef.value) {
        spellVfxRef.value.spawnSpell({
          id: fxSeq++,
          spec: fallbackSpec,
          fromX: c.x,
          fromY: c.y,
          targets: [c],
          crit: false,
          speedScale: vfxSpeedScale,
          actionName: t.action,
        })
      } else {
        spawnFx({ kind: 'teleport', fromX: c.x, fromY: c.y, toX: c.x, toY: c.y, ranged: false, crit: false }, 560)
      }
    }
    return
  }

  // 3) 計算傷害／治療／狀態彙總
  const dmgEffs = effects.filter((e) => e.type === 'damage' && e.target)
  const healEffs = effects.filter((e) => e.type === 'heal' && e.target && (e.amount ?? 0) > 0)
  const statusEffs = effects.filter((e) => e.type === 'status_add' && e.target)

  const topDmg = dmgEffs.reduce<{ amount: number; element?: string }>((acc, e) => ((e.amount ?? 0) > acc.amount ? { amount: e.amount ?? 0, element: e.element } : acc), { amount: 0 })
  const hasHeal = healEffs.length > 0 && dmgEffs.length === 0
  const isMiss = !!targetUnit && targetUnit.id !== t.actor && dmgEffs.length === 0 && healEffs.length === 0 && statusEffs.length === 0 && (t.result === 'fail' || t.result === 'fumble')
  const isBuff = !dmgEffs.length && !isMiss && (hasHeal || statusEffs.length > 0 || t.action === '防禦' || /護盾|臨時生命/.test(effects.map((e) => e.text ?? '').join('')))

  const kind: SfxKind = isMiss
    ? 'miss'
    : hasHeal
      ? 'heal'
      : isBuff
        ? 'buff'
        : t.action === '推擠'
          ? 'shove'
          : sfxKindForElement(topDmg.element, t.action)

  const aPos = actorUnit ? posOf(actorUnit) : undefined
  const tPos = targetUnit ? posOf(targetUnit) : undefined
  const dist = aPos && tPos ? gridDist(aPos, tPos) : 1
  const ranged = dist >= 2 || ['fire', 'cold', 'lightning', 'force', 'radiant', 'necrotic', 'piercing'].includes(kind) && dist >= 2

  // 4) 播放音效 + 動作演出（有立繪角色走正常 RPG 角色對戰動作；怪物與無立繪單位維持原本爐石卡牌撞擊不動）
  const actorIsChar = !!actorUnit && isCharBattler(actorUnit)
  const hurtUnitIds = new Set(dmgEffs.map((e) => e.target).filter((x): x is string => !!x))
  const slowFactor = props.speed === 1 ? 1.28 : 1
  const hurtDelay = actorIsChar ? Math.round((ranged ? 170 : 155) * slowFactor) : 0
  for (const hid of hurtUnitIds) {
    if (hid === actorUnit?.id) continue
    const hu = props.combat.combatants.find((c) => c.id === hid)
    if (!hu || isUnitDefending(hu)) continue
    if (hu.side !== 'party' && hu.defId && enemies[hu.defId] && !hasPixelDragonSprite(hu.defId) && !hasPixelMonsterSprite(hu.defId)) continue
    const hPos = posOf(hu)
    const hDefaultFacing: Facing = hu.side === 'enemy' ? 'W' : 'E'
    const hDir: HeroDirection = aPos && hPos
      ? dirFromDelta(aPos.x - hPos.x, aPos.y - hPos.y, heroDirFromFacing(hu.facing, hDefaultFacing))
      : heroDirFromFacing(hu.facing, hDefaultFacing)
    if (hurtDelay > 0) {
      triggerUnitPoseSequence(hu.id, [{ delay: hurtDelay, pose: 'hurt', dir: hDir }], hurtDelay + Math.round(480 * slowFactor))
    } else {
      triggerUnitPose(hu.id, 'hurt', 500, hDir)
    }
  }
  const isArrowAction = !isMiss && (
    /弓|箭|弩|射擊|連射|速射|齊射|釘射|絆足箭|爆裂秘矢|天穹之矢/.test(t.action) ||
    (ranged && kind === 'piercing')
  )
  playCombatSfx(isArrowAction ? 'arrow' : kind, crit)
  // 若敵方攻擊失手（Miss），具備專屬翻滾動作的角色（例如琥珀）原地演出靈巧前滾翻閃避！
  if (isMiss && targetUnit && targetUnit.id !== actorUnit?.id && isCharBattler(targetUnit) && !isPixelMonster(targetUnit)) {
    const tSid = resolveCombatantSpriteId(targetUnit)
    if (hasCharExtraPose(tSid, 'roll_air_right')) {
      const tDefaultFacing: Facing = targetUnit.side === 'enemy' ? 'W' : 'E'
      const dodgeDir: HeroDirection = aPos && tPos
        ? dirFromDelta(tPos.x - aPos.x, tPos.y - aPos.y, heroDirFromFacing(targetUnit.facing, tDefaultFacing))
        : heroDirFromFacing(targetUnit.facing, tDefaultFacing)
      const dodgePlan = pickSkillActionPlan(tSid, { actionKind: 'defend', isDodge: true })
      const dDelay = Math.round(110 * slowFactor)
      triggerUnitPoseSequence(
        targetUnit.id,
        dodgePlan.steps.map((s) => ({ delay: dDelay + Math.round(s.delay * slowFactor), pose: s.pose, dir: dodgeDir })),
        dDelay + Math.round(dodgePlan.endMs * slowFactor),
      )
      const tEl = tokenEls.get(targetUnit.id)
      if (tEl && typeof tEl.animate === 'function') {
        const dodgeX = dodgeDir === 'left' ? -14 : (dodgeDir === 'right' ? 14 : 0)
        setTimeout(() => {
          tEl.animate(
            [
              { transform: 'translate(0, 0) scale(1)' },
              { transform: `translate(${dodgeX}px, -8px) scale(1.04)`, offset: 0.45 },
              { transform: 'translate(0, 0) scale(1)' },
            ],
            { duration: Math.round(360 * slowFactor), easing: 'ease-out' },
          )
        }, dDelay)
      }
    }
  }
  if (actorUnit && actorIsChar) {
    const aDefaultFacing: Facing = actorUnit.side === 'enemy' ? 'W' : 'E'
    const dir: HeroDirection = tPos && aPos
      ? dirFromDelta(tPos.x - aPos.x, tPos.y - aPos.y, heroDirFromFacing(actorUnit.facing, aDefaultFacing))
      : heroDirFromFacing(actorUnit.facing, aDefaultFacing)
    const primaryTargetUnit = targetUnit ?? (dmgEffs[0]?.target ? props.combat.combatants.find((c) => c.id === dmgEffs[0]!.target) : undefined)
    const actionKind: 'attack' | 'defend' | 'buff' = t.action === '防禦'
      ? 'defend'
      : (dmgEffs.length > 0 || !isBuff ? 'attack' : 'buff')
    playCharacterAction(actorUnit, primaryTargetUnit, ranged, crit, actionKind, dir, t.action, isMiss)
  } else if (actorUnit && isPixelDragon(actorUnit)) {
    const aDefaultFacing: Facing = actorUnit.side === 'enemy' ? 'W' : 'E'
    const dir: HeroDirection = tPos && aPos
      ? dirFromDelta(tPos.x - aPos.x, tPos.y - aPos.y, heroDirFromFacing(actorUnit.facing, aDefaultFacing))
      : heroDirFromFacing(actorUnit.facing, aDefaultFacing)
    const isBreath = kind === 'fire' || /龍息|吐息|炎|焰|嘯|吼|焚|滅世/.test(t.action)
    const anim = isBreath ? 'breath' : 'attack'
    const stepMs = Math.round((isBreath ? 150 : 120) * slowFactor)
    triggerUnitPoseSequence(
      actorUnit.id,
      [
        { delay: 0, pose: `dragon_${anim}_0`, dir },
        { delay: stepMs, pose: `dragon_${anim}_1`, dir },
        { delay: stepMs * 2, pose: `dragon_${anim}_2`, dir },
        { delay: stepMs * 3, pose: `dragon_${anim}_3`, dir },
      ],
      stepMs * 3 + Math.round((isBreath ? 460 : 260) * slowFactor),
    )
  } else if (actorUnit && (targetUnit || dmgEffs.length > 0)) {
    const primaryTarget = targetUnit?.id ?? dmgEffs[0]?.target
    if (primaryTarget && primaryTarget !== actorUnit.id) {
      playHearthstoneLunge(actorUnit.id, primaryTarget, ranged, crit)
    }
  }

  // 5) 在目標格上繪製技能特效（使用時間軸當前幀座標！）
  const fromPos = aPos ?? { x: 2, y: 3 }
  const fromPct = cellCenterPct(fromPos)
  const hitTargets = new Set<string>()
  for (const e of [...dmgEffs, ...healEffs, ...statusEffs]) if (e.target) hitTargets.add(e.target)
  if (hitTargets.size === 0 && targetUnit) hitTargets.add(targetUnit.id)
  if (hitTargets.size === 0 && actorUnit) hitTargets.add(actorUnit.id)

  const targetPcts: { x: number; y: number }[] = []
  for (const tid of hitTargets) {
    const unit = props.combat.combatants.find((c) => c.id === tid)
    const up = unit ? posOf(unit) : undefined
    if (!up) continue
    targetPcts.push(cellCenterPct(up))
  }

  // 優先檢查 5E 衍生子職業 72 技能專屬 VFX（確保全部 72 招各自演出專屬高訂動畫，不降級為通用關鍵字特效）
  const subclassSpec = (!isMiss && !playedSubclassTeleportVfx)
    ? resolveSubclassVfx({ action: t.action })
    : null

  const spellSpec = (!isMiss && !subclassSpec && !playedSubclassTeleportVfx)
    ? resolveSpellVfx({
        action: t.action,
        sfxKind: kind,
        element: topDmg.element,
        hasDamage: dmgEffs.length > 0,
        hasHeal,
        isBuff,
        hitCount: targetPcts.length,
      })
    : null

  // 若非子職業專屬技與純法術，全面交給 60fps 非魔法武技／弓箭／戰嚎／防禦／招架特效管線（推擠已於位移段播放則不重複疊加）
  const skipDuplicateShove = t.action === '推擠' && playedShoveCanvasVfx && !isMiss
  const activeVfxSpec: CombatVfxSpec | null = playedSubclassTeleportVfx
    ? null
    : (subclassSpec ?? spellSpec ?? (
        skipDuplicateShove
          ? null
          : resolveMartialVfx({
              action: t.action,
              sfxKind: kind,
              element: topDmg.element,
              hasDamage: dmgEffs.length > 0,
              hasHeal,
              isBuff,
              isMiss,
              ranged,
              hitCount: targetPcts.length,
            })
      ))

  if (activeVfxSpec && spellVfxRef.value) {
    spellVfxRef.value.spawnSpell({
      id: fxSeq++,
      spec: activeVfxSpec,
      fromX: fromPct.x,
      fromY: fromPct.y,
      targets: targetPcts.length ? targetPcts : [fromPct],
      crit,
      speedScale: vfxSpeedScale,
      actionName: t.action,
    })
  } else if (!skipDuplicateShove) {
    for (const tid of hitTargets) {
      const unit = props.combat.combatants.find((c) => c.id === tid)
      const up = unit ? posOf(unit) : undefined
      if (!up) continue
      const toPct = cellCenterPct(up)
      spawnFx({ kind, fromX: fromPct.x, fromY: fromPct.y, toX: toPct.x, toY: toPct.y, ranged: ranged && tid !== actorUnit?.id, crit }, 620)
    }
  }

  // 6) 在受擊單位「身旁側上方」精準同步彈出高衝擊力扣血數字與幸運一擊暴擊星爆！
  const speedMul = props.speed === 1 ? 1 : 0.72
  const preset = activeVfxSpec?.preset
  const hitPopDelay = Math.round(
    (preset
      ? (preset === 'fireball' || preset === 'meteor_swarm'
          ? 320
          : preset === 'magic_missile' || preset === 'scorching_ray' || preset === 'fire_bolt' || preset === 'ice_knife'
            ? 260
            : preset === 'blizzard_storm' || preset === 'cone_of_cold' || preset === 'astral_cataclysm' || preset === 'arrow_rain' || preset === 'blood_moon_nova' || preset === 'abyssal_vortex' || preset === 'emerald_thorn_eruption' || preset === 'solar_eclipse_cleave' || preset === 'draconic_cataclysm'
              ? 245
              : preset === 'ranged_arrow'
                ? 195
                : preset === 'melee_heavy_cleave' || preset === 'melee_whirlwind' || preset === 'melee_flurry'
                  ? 145
                  : preset === 'melee_slash' || preset === 'melee_thrust' || preset === 'melee_bludgeon' || preset === 'shadow_backstab' || preset === 'knockback_shove'
                    ? 115
                    : 150)
      : ranged
        ? 180
        : 105) * speedMul,
  )

  const dmgByTarget = new Map<string, { amount: number; top: number; element?: string }>()
  for (const e of dmgEffs) {
    if (!e.target) continue
    const amt = e.amount ?? 0
    const cur = dmgByTarget.get(e.target) ?? { amount: 0, top: -1 }
    cur.amount += amt
    if (amt > cur.top) {
      cur.top = amt
      cur.element = e.element
    }
    dmgByTarget.set(e.target, cur)
  }

  // 純物理幸運一擊暴擊也附帶清脆震屏，讓一刀暴擊爽感拉滿！
  if (crit && dmgByTarget.size > 0 && !activeVfxSpec) {
    setTimeout(() => onSpellShake(5.5), hitPopDelay)
  }

  for (const [tid, info] of dmgByTarget) {
    const u = props.combat.combatants.find((c) => c.id === tid)
    const up = u ? posOf(u) : undefined
    if (!up) continue
    const elemCol = info.element ? elementColor(info.element) : '#ff5e4d'
    const fpW = u?.footprint?.w ?? 1
    if (t.friendlyFire) {
      spawnPop(up, `-${info.amount}!`, '#ff9c42', { kind: 'ff', badge: '⚠ 友傷', crit: false, delayMs: hitPopDelay, footprintW: fpW })
    } else if (crit) {
      const badge = t.flank === 'back' ? '背襲暴擊' : t.flank === 'side' ? '側襲暴擊' : '幸運一擊'
      spawnPop(up, `-${info.amount}!`, '#ffd84d', { kind: 'crit', badge, crit: true, delayMs: hitPopDelay, footprintW: fpW })
    } else if (t.flank === 'back') {
      spawnPop(up, `-${info.amount}!`, '#ffd24d', { kind: 'flank', badge: '背襲', delayMs: hitPopDelay, footprintW: fpW })
    } else if (t.flank === 'side') {
      spawnPop(up, `-${info.amount}`, '#ffb65c', { kind: 'flank', badge: '側襲', delayMs: hitPopDelay, footprintW: fpW })
    } else {
      spawnPop(up, `-${info.amount}`, elemCol, { kind: 'damage', badge: info.element, delayMs: hitPopDelay, footprintW: fpW })
    }
  }
  for (const e of healEffs) {
    const u = props.combat.combatants.find((c) => c.id === e.target)
    const up = u ? posOf(u) : undefined
    if (up) spawnPop(up, `+${e.amount}`, '#7af298', { kind: 'heal', badge: '治療', delayMs: Math.round(140 * speedMul), footprintW: u?.footprint?.w })
  }
  if (t.friendlyFire && dmgByTarget.size === 0 && tPos) {
    spawnPop(tPos, '閃避誤傷', '#8ef5a8', { kind: 'miss', delayMs: hitPopDelay })
  } else if (isMiss && tPos) {
    spawnPop(tPos, '閃避', '#d8cfbe', { kind: 'miss', delayMs: hitPopDelay })
  }
}

defineExpose({ playEntryFx })
</script>

<template>
  <div
    class="tactical-wrap"
    :class="[`theme-${grid.theme}`, { deploy: isDeploy, fit, dragging, 'pseudo-3d': fit, 'tabletop-surface': tabletopSurface }]"
    :data-renderer="tabletopSurface ? 'tabletop-surface' : fit ? 'pseudo-3d' : 'flat'"
  >
    <!-- 動態滾動式行動順序軸（含回合分隔牌 + 先攻 Buff 即時插隊動畫 + 同步演出焦點） -->
    <TurnOrderBar :combat="combat" :deploy-pick="deployPick" :playing-actor-id="playingActorId" @pick="(id) => (deployPick = id)" />

    <!-- 戰前部署橫幅 -->
    <div v-if="isDeploy" class="deploy-banner">
      <div class="deploy-text">
        <strong>戰前部署（左側前三列）</strong>
        <span class="small muted">
          按住拖動我方隊員自由擺放站位（拖到隊友上直接互換），也可點選（目前：<b>{{ combat.combatants.find((c) => c.id === deployPick)?.name ?? '未選取' }}</b>）再點藍色格部署。
        </span>
      </div>
      <div class="row" style="gap: 6px;">
        <button class="primary start-btn" @click="emit('act', { type: 'deploy_confirm' })">
          <GameIcon name="sword" :size="15" /> 開始戰鬥
        </button>
      </div>
    </div>

    <!-- 戰棋狀態小提示條（含 4 向免費調整朝向按鈕） -->
    <div v-else-if="isPartyTurn && actor" class="tac-status small">
      <span class="pill move">移動力 <strong>{{ actor.moveLeft ?? 0 }}</strong> / {{ actor.moveMax ?? moveRangeFor(actor.attrs.dex) }} 格</span>
      <span class="pill range">武器射程 <strong>{{ weaponRangeOf(actor) }}</strong> 格</span>
      <span
        v-if="actor.pos"
        class="pill"
        :class="elevationTier(elevationAt(grid, actor.pos.x, actor.pos.y)) === 'high' ? 'good' : elevationTier(elevationAt(grid, actor.pos.x, actor.pos.y)) === 'low' ? 'warn' : 'muted'"
        title="高打低優勢（命中 +1，高地打低地命中 +2）、低打高劣勢；近戰技能無法跨高度攻擊"
      >⛰ {{ elevationTierName(elevationAt(grid, actor.pos.x, actor.pos.y)) }}</span>
      <span class="face-ctrl" role="group" aria-label="免費調整朝向" title="免費調整面向方向（敵人從側翼攻擊 +30%、背後攻擊 +50%）">
        <span class="muted">面朝{{ FACING_NAME[actor.facing ?? 'E'] }}</span>
        <button
          v-for="fd in FACING_DIRS"
          :key="fd.dir"
          type="button"
          class="fbtn"
          :class="{ on: (actor.facing ?? 'E') === fd.dir }"
          :title="`${fd.label}（免費）`"
          @click="emit('act', { type: 'face', dir: fd.dir })"
        >{{ fd.sym }}</button>
      </span>
      <span v-if="actor.disengaged" class="pill good">已脫離（免疫借機）</span>
      <span v-if="isThreatened(combat, actor)" class="pill warn" title="1 格內有敵人：使用遠程攻擊將受劣勢，離開相鄰格可能觸發借機攻擊">⚠ 近戰威脅中</span>
      <span v-if="tileModeAbility" class="pill aim">
        {{ tileModeAbility.move?.kind === 'teleport' ? '點選紫色發亮空地瞬移' : tileModeAbility.move?.kind === 'leap' ? '點選發亮空地飛躍' : `點選藍色射程格施放【${tileModeAbility.name}】` }}
        <template v-if="aoePreview.targets.size">（覆蓋 {{ aoePreview.targets.size }} 個目標）</template>
      </span>
      <span v-else-if="pending" class="pill aim">請點擊地圖上發亮的紅金目標進行攻擊（Esc / 右鍵取消）</span>
      <span v-else-if="hoverMoveInfo" class="pill muted">
        移動消耗 {{ hoverMoveInfo.cost }} 格<template v-if="hoverMoveInfo.provokers.length">・<b class="warn-txt">⚠ 將觸發 {{ hoverMoveInfo.provokers.map((p) => p.name).join('、') }} 的借機攻擊！</b></template>
      </span>
      <span v-else class="muted">
        <template v-if="grid.layoutName">⛰ {{ grid.width }}×{{ grid.height }} {{ grid.layoutName }}・</template>點擊青藍格移動・經樓梯／斜坡登高
      </span>
    </div>

    <!-- 7×12 高精像素戰場 + 特效層 + D20 投擲疊層（右鍵可取消瞄準） -->
    <Teleport :to="boardTarget ?? 'body'" :disabled="!boardTarget">
    <div :class="tabletopSurface ? 'projected-ground tactical-wrap fit pseudo-3d tabletop-surface' : ''" :style="!tabletopSurface ? { display: 'contents' } : undefined">
    <div ref="stageEl" class="board-stage" @mousemove="onBoardMove" @contextmenu.prevent="pending && emit('cancel')">
      <div class="board-frame" :style="boardFrameStyle">
        <span class="board-front-edge" aria-hidden="true" />
        <div
          class="bgrid"
          :style="{ '--cols': grid.width, '--rows': grid.height }"
          @mouseleave="hover = null"
        >
          <template v-for="row in rows" :key="row[0]!.y">
            <button
              v-for="c in row"
              :key="c.k"
              type="button"
              class="bcell"
              :data-cell-x="c.x"
              :data-cell-y="c.y"
              :style="c.bgStyle"
              :class="[
                `t-${c.tile}`,
                c.rampDir ? `ramp-dir-${c.rampDir}` : '',
                !c.isVoid && c.elevation >= 0.75 ? 'elev-high' : !c.isVoid && c.elevation <= -0.75 ? 'elev-low' : '',
                {
                  'deploy-zone': !c.isVoid && isDeploy && c.x < grid.deployCols,
                  'deploy-ok': c.canDeployHere,
                  'draggable-unit': isDeploy && !!c.unit && c.unit.side === 'party' && !c.unit.autoAlly,
                  'dragging-src': dragging && !!c.unit && c.unit.id === dragId,
                  'drop-target': dragging && dragOverKey === c.k,
                  reachable: !!c.reachCell,
                  'hover-path': c.inHoverPath,
                  provoke: c.provokes,
                  'in-range': c.inRangeRing,
                  'cast-ok': c.inCast,
                  'cast-tp': c.inCast && (tileModeAbility?.move?.kind === 'teleport' || tileModeAbility?.move?.kind === 'leap'),
                  'aoe-hit': c.inAoe,
                  'aoe-ally-hit': !!c.unit && aoePreview.friendlyTargets.has(c.unit.id),
                  'target-cell': c.isTargetUnit,
                  'boss-footprint': c.isBossFootprint,
                  'deploy-picked': isDeploy && !!c.unit && c.unit.id === deployPick,
                  'active-cell': !isDeploy && !!c.unit && c.unit.id === actor?.id,
                },
              ]"
              :title="tileTip(c)"
              @mouseenter="!c.isVoid && (hover = { x: c.x, y: c.y })"
              @pointerdown="!c.isVoid && onCellPointerDown($event, c)"
              @click="onCellClick(c)"
            >
              <!-- 半透明互動遮罩（讓像素底圖清晰透出） -->
              <span v-if="!c.isVoid" class="tint" aria-hidden="true" />
              <span v-if="!tabletopSurface && !c.isVoid && c.tile !== 'stairs' && c.tile !== 'ramp' && c.elevation >= 0.75" class="elev-badge is-high">高地</span>
              <span v-if="!tabletopSurface && !c.isVoid && c.tile !== 'stairs' && c.tile !== 'ramp' && c.elevation <= -0.75" class="elev-badge is-low">低地</span>
              <span v-if="!tabletopSurface && (c.tile === 'stairs' || c.tile === 'ramp')" class="slope-glyph" aria-hidden="true">
                {{ c.rampDir === 'E' ? '▶' : c.rampDir === 'W' ? '◀' : c.rampDir === 'N' ? '▲' : '▼' }}
              </span>
              <span v-if="c.reachCell && !c.unit" class="step-cost">{{ c.reachCell.cost }}</span>
              <span v-if="c.provokes && !c.unit" class="oa-mark" title="會觸發借機攻擊">!</span>
              <span v-if="c.isTargetUnit" class="reticle" aria-hidden="true" />
              <span v-if="dragging && dragOverKey === c.k && dragOverSwap" class="swap-badge">⇄ 互換</span>
              <span v-if="c.unit && aoePreview.friendlyTargets.has(c.unit.id)" class="ff-badge">⚠ 友傷</span>

              <!-- 倒地／陣亡殘留層：所有單位（NPC／隊友／主角／一級怪／高階怪／巨龍）死亡後身體不消失，穩留原地且不阻擋活人通行 -->
              <BoardStandee
                v-for="(corpse, ci) in c.corpses"
                :key="`corpse-${corpse.id}`"
                :enabled="tabletopSurface"
                kind="unit"
                :pass-through="!healableCorpseIds.has(corpse.id)"
                v-bind="standeeAnchor(c.x, c.y, 0, corpse)"
              >
                <span
                  class="standee-skin corpse-skin"
                  :class="{ 'pseudo-3d upright-skin': tabletopSurface, 'giant-dragon-skin': isPixelDragon(corpse), 'under-living': !!c.unit, healable: healableCorpseIds.has(corpse.id) }"
                  :style="{
                    ...(tabletopSurface ? { '--cell-px': `${cellPx}px` } : {}),
                    ...(isPixelDragon(corpse) ? { '--fp-w': corpse.footprint?.w ?? 3, '--fp-h': corpse.footprint?.h ?? 2 } : {}),
                    '--corpse-ox': `${(ci % 3) * 6 - (c.corpses.length > 1 ? 4 : 0)}px`,
                    '--corpse-oy': `${Math.floor(ci / 3) * 4}px`,
                  }"
                >
                  <span
                    class="token-rig is-corpse"
                    :class="[corpse.side, { upright: tabletopSurface, 'giant-dragon-rig': isPixelDragon(corpse), 'ally-auto': !!corpse.autoAlly, 'char-battler': isCharBattler(corpse), healable: healableCorpseIds.has(corpse.id) }]"
                    :data-corpse-id="corpse.id"
                    @click.stop="healableCorpseIds.has(corpse.id) && emit('chooseTarget', corpse.id)"
                  >
                    <span
                      class="token is-corpse"
                      :class="[corpse.side, { 'giant-dragon-token': isPixelDragon(corpse), 'char-battler': isCharBattler(corpse), 'ally-auto': !!corpse.autoAlly }]"
                    >
                      <template v-if="isPixelDragon(corpse)">
                        <img
                          class="dragon-pixel-sprite corpse-sprite"
                          :class="{ 'face-left': dragonFacesLeft(corpse) }"
                          :src="dragonSpriteUrl(corpse)"
                          :alt="`${corpse.name}（陣亡）`"
                          draggable="false"
                        />
                      </template>
                      <template v-else-if="corpse.side === 'party'">
                        <img class="pc-pixel corpse-sprite" :src="partySpriteUrl(corpse)" :alt="`${corpse.name}（倒地）`" draggable="false" />
                        <span v-if="!c.unit" class="t-name corpse-name">✕ {{ corpse.name.slice(0, 3) }}</span>
                      </template>
                      <template v-else>
                        <template v-for="vis in [enemyVisual(corpse)]" :key="corpse.id">
                          <img v-if="vis.kind === 'img'" class="foe-art corpse-art" :class="{ smooth: vis.smooth }" :src="vis.src" :alt="`${corpse.name}（倒地）`" draggable="false" />
                          <svg v-else-if="vis.kind === 'svg'" class="foe-svg corpse-art" viewBox="0 0 24 24" aria-hidden="true">
                            <path :d="vis.path" :style="{ fill: vis.color }" />
                          </svg>
                          <img v-else class="pc-pixel foe-pixel corpse-sprite" :src="vis.src" :alt="`${corpse.name}（倒地）`" draggable="false" />
                        </template>
                        <span v-if="!c.unit" class="t-name enemy-name corpse-name">✕ {{ corpse.name }}</span>
                      </template>
                    </span>
                  </span>
                </span>
              </BoardStandee>

              <!-- 卡片棋子：3D 桌面模式下地形與樹木已由 BattleDiorama3D 真 3D 建模承載，此處保留單位立牌並隨方塊高低自動貼合 -->
              <BoardStandee v-if="c.unit && c.isUnitAnchor" :enabled="tabletopSurface" kind="unit" v-bind="standeeAnchor(c.x, c.y, 0, c.unit)">
              <span
                class="standee-skin"
                :class="{ 'pseudo-3d upright-skin': tabletopSurface, 'giant-dragon-skin': isPixelDragon(c.unit) }"
                :style="{
                  ...(tabletopSurface ? { '--cell-px': `${cellPx}px` } : {}),
                  ...(isPixelDragon(c.unit) ? { '--fp-w': c.unit.footprint?.w ?? 3, '--fp-h': c.unit.footprint?.h ?? 2 } : {}),
                }"
              >
              <span
                class="token-rig"
                :class="[c.unit.side, { upright: tabletopSurface, 'giant-dragon-rig': isPixelDragon(c.unit), 'ally-auto': !!c.unit.autoAlly, 'char-battler': isCharBattler(c.unit), 'is-acting': !!unitPoses[c.unit.id], 'is-defending': isUnitDefending(c.unit) || unitPoses[c.unit.id]?.pose === 'defend', selected: c.isTargetUnit, active: c.unit.id === actor?.id }]"
                :data-cell-x="tabletopSurface ? c.x : undefined" :data-cell-y="tabletopSurface ? c.y : undefined"
                :data-combat-id="tabletopSurface ? combat.id : undefined"
                :data-unit-id="c.unit.id"
                @mousemove="onBoardMove"
                @mouseenter="tabletopSurface && (hover = { x: c.x, y: c.y })"
                @mouseleave="tabletopSurface && (hover = null)"
                @pointerdown="tabletopSurface && onCellPointerDown($event, c)"
                @click="tabletopSurface && onCellClick(c)"
                @contextmenu.prevent="tabletopSurface && pending && emit('cancel')">
                <span
                  v-if="aoeAffinityMap.get(c.unit.id)"
                  class="aoe-affinity-badge"
                  :class="[`k-${aoeAffinityMap.get(c.unit.id)!.kind}`, { dim: !aoeAffinityMap.get(c.unit.id)!.inScope, 'dragon-aff': isPixelDragon(c.unit) }]"
                  aria-hidden="true"
                >
                  {{ aoeAffinityMap.get(c.unit.id)!.kind === 'weak' ? '🔥 ' : aoeAffinityMap.get(c.unit.id)!.kind === 'immune' ? '⛔ ' : '🛡 ' }}{{ aoeAffinityMap.get(c.unit.id)!.label }}
                </span>
                <span v-if="!isPixelDragon(c.unit)" class="token-base" aria-hidden="true" />
                <span
                  :ref="(el) => setTokenEl(c.unit!.id, el, c.k)"
                  class="token"
                  :class="[c.unit.side, { 'giant-dragon-token': isPixelDragon(c.unit), 'dragon-breathing': isPixelDragon(c.unit) && isDragonBreathing(c.unit), 'char-battler': isCharBattler(c.unit), 'is-dying': isDying(c.unit), 'is-acting': !!unitPoses[c.unit.id], 'is-defending': isUnitDefending(c.unit) || unitPoses[c.unit.id]?.pose === 'defend', 'ally-auto': !!c.unit.autoAlly, headliner: c.unit.headliner, 'aoe-target': aoePreview.targets.has(c.unit.id), 'aoe-ff': aoePreview.friendlyTargets.has(c.unit.id), targeted: c.isTargetUnit, 'is-moving': movingUnitIds.has(c.unit.id) }]"
                >
                  <template v-if="isPixelDragon(c.unit)">
                    <img
                      class="dragon-pixel-sprite"
                      :class="{ 'face-left': dragonFacesLeft(c.unit), 'is-breath': isDragonBreathing(c.unit) }"
                      :src="dragonSpriteUrl(c.unit)"
                      :alt="c.unit.name"
                      draggable="false"
                    />
                    <span class="dragon-boss-hud">
                      <span class="dragon-boss-name">{{ c.unit.name }}</span>
                      <span class="dragon-boss-hp"><i :style="{ width: `${Math.max(0, Math.min(100, (shownHp(c.unit) / Math.max(1, c.unit.maxHp)) * 100))}%` }" /></span>
                    </span>
                  </template>
                  <template v-else>
                    <span v-if="isDying(c.unit)" class="vital-dying-badge" aria-label="瀕死">瀕死</span>
                    <span
                      class="face-arrow"
                      :class="`dir-${c.unit.facing ?? (c.unit.side === 'party' ? 'E' : 'W')}`"
                      aria-hidden="true"
                    >
                      <svg viewBox="0 0 24 24" class="face-arrow-svg">
                        <path d="M5 4.2 L20.5 12 L5 19.8 L8.8 12 Z" />
                      </svg>
                    </span>
                    <template v-if="c.unit.side === 'party'">
                      <img class="pc-pixel" :src="partySpriteUrl(c.unit)" :alt="c.unit.name" draggable="false" />
                      <span class="t-name">{{ c.unit.name.slice(0, 3) }}</span>
                    </template>
                    <template v-else>
                      <template v-for="vis in [enemyVisual(c.unit)]" :key="c.unit.id">
                        <img v-if="vis.kind === 'img'" class="foe-art" :class="{ smooth: vis.smooth }" :src="vis.src" :alt="c.unit.name" draggable="false" />
                        <svg v-else-if="vis.kind === 'svg'" class="foe-svg" viewBox="0 0 24 24" aria-hidden="true">
                          <path :d="vis.path" :style="{ fill: vis.color }" />
                        </svg>
                        <img v-else class="pc-pixel foe-pixel" :src="vis.src" :alt="c.unit.name" draggable="false" />
                      </template>
                      <span class="t-name enemy-name">{{ c.unit.name }}</span>
                    </template>
                    <span class="t-hp"><i :style="{ width: `${Math.max(0, Math.min(100, (shownHp(c.unit) / Math.max(1, c.unit.maxHp)) * 100))}%` }" /></span>
                  </template>
                </span>
              </span>
              </span>
              </BoardStandee>
            </button>
          </template>
        </div>

        <!-- 滑鼠懸停高亮移動軌跡疊層（流光虛線路徑 + 沿途拐點 + 終點定位圈） -->
        <svg
          v-if="!tabletopSurface && hoverMoveInfo && hoverMoveInfo.steps.length"
          class="move-path-svg"
          :class="{ danger: hoverMoveInfo.provokers.length > 0 }"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline class="mp-glow" :points="hoverMoveInfo.pointsStr" />
          <polyline class="mp-dash" :points="hoverMoveInfo.pointsStr" />
          <circle
            v-for="(pt, idx) in hoverMoveInfo.steps"
            :key="idx"
            class="mp-dot"
            :cx="pt.x"
            :cy="pt.y"
            :r="idx === hoverMoveInfo.steps.length - 1 ? 1.55 : 0.85"
          />
          <circle
            class="mp-ring"
            :cx="hoverMoveInfo.destPct.x"
            :cy="hoverMoveInfo.destPct.y"
            r="2.4"
          />
        </svg>

        <!-- 流暢逐格移動動畫棋子疊層 -->
        <div v-if="movingGhosts.length" class="move-anim-layer" aria-hidden="true">
          <div
            v-for="m in movingGhosts"
            :key="m.id"
            class="moving-actor"
            :style="{
              left: `${m.xPct}%`,
              top: `${m.yPct}%`,
              width: `${100 / grid.width}%`,
              height: `${100 / grid.height}%`,
              transform: `translate(-50%, calc(-50% - ${m.hopPx.toFixed(1)}px))`,
            }"
          >
            <BoardStandee :enabled="tabletopSurface" kind="unit" v-bind="standeeAnchor(m.xPct * grid.width / 100 - .5, m.yPct * grid.height / 100 - .5, 0, m.unit)">
            <span class="standee-skin" :class="{ 'pseudo-3d upright-skin moving-standee': tabletopSurface, 'giant-dragon-skin': isPixelDragon(m.unit) }" :style="{ ...(tabletopSurface ? { '--cell-px': `${cellPx}px` } : {}), ...(isPixelDragon(m.unit) ? { '--fp-w': m.unit.footprint?.w ?? 3, '--fp-h': m.unit.footprint?.h ?? 2 } : {}) }">
            <span class="token-rig" :class="[m.unit.side, { upright: tabletopSurface, 'giant-dragon-rig': isPixelDragon(m.unit), 'ally-auto': !!m.unit.autoAlly, 'char-battler': isCharBattler(m.unit), 'is-acting': true }]" :style="tabletopSurface ? { transform: `translateY(${-m.hopPx}px)` } : undefined">
              <span v-if="!isPixelDragon(m.unit)" class="token-base" aria-hidden="true" />
              <span class="token" :class="[m.unit.side, { 'giant-dragon-token': isPixelDragon(m.unit), 'ally-auto': !!m.unit.autoAlly, 'char-battler': isCharBattler(m.unit), 'is-acting': true, headliner: m.unit.headliner }]">
                <template v-if="isPixelDragon(m.unit)">
                  <img
                    class="dragon-pixel-sprite"
                    :class="{ 'face-left': dragonFacesLeft(m.unit, m.dir) }"
                    :src="dragonSpriteUrl(m.unit, 'walk')"
                    :alt="m.unit.name"
                    draggable="false"
                  />
                </template>
                <template v-else-if="m.unit.side === 'party'">
                  <img class="pc-pixel" :src="partySpriteUrl(m.unit, 'walk', m.dir)" :alt="m.unit.name" draggable="false" />
                  <span class="t-name">{{ m.unit.name.slice(0, 3) }}</span>
                </template>
                <template v-else>
                  <template v-for="vis in [enemyVisual(m.unit, 'walk', m.dir)]" :key="m.unit.id">
                    <img v-if="vis.kind === 'img'" class="foe-art" :class="{ smooth: vis.smooth }" :src="vis.src" :alt="m.unit.name" draggable="false" />
                    <svg v-else-if="vis.kind === 'svg'" class="foe-svg" viewBox="0 0 24 24" aria-hidden="true">
                      <path :d="vis.path" :style="{ fill: vis.color }" />
                    </svg>
                    <img v-else class="pc-pixel foe-pixel" :src="vis.src" :alt="m.unit.name" draggable="false" />
                  </template>
                  <span class="t-name enemy-name">{{ m.unit.name }}</span>
                </template>
                <span v-if="!isPixelDragon(m.unit)" class="t-hp"><i :style="{ width: `${Math.max(0, Math.min(100, (shownHp(m.unit) / Math.max(1, m.unit.maxHp)) * 100))}%` }" /></span>
              </span>
            </span>
            </span>
            </BoardStandee>
          </div>
        </div>

        <!-- 全技能戰棋動畫特效疊層（高幀率 Canvas 像素法陣與粒子法術引擎＋SVG 斬擊＋跳字） -->
        <div class="fx-overlay" aria-hidden="true">
          <SpellVfxLayer ref="spellVfxRef" @shake="onSpellShake" />
          <svg class="fx-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
            <template v-for="fx in activeFx" :key="fx.id">
              <!-- 遠程彈道／閃電連線 -->
              <line
                v-if="fx.ranged && (fx.fromX !== fx.toX || fx.fromY !== fx.toY)"
                class="fx-beam"
                :class="`k-${fx.kind}`"
                :x1="fx.fromX" :y1="fx.fromY" :x2="fx.toX" :y2="fx.toY"
              />
            </template>
          </svg>
          <div
            v-for="fx in activeFx"
            :key="`b-${fx.id}`"
            class="fx-burst"
            :class="[`k-${fx.kind}`, { crit: fx.crit }]"
            :style="{ left: `${fx.toX}%`, top: `${fx.toY}%` }"
          >
            <span class="fx-ring" />
            <span class="fx-core" />
            <span v-if="fx.kind === 'slashing' || fx.kind === 'piercing'" class="fx-slash" />
            <span v-if="fx.kind === 'lightning' || fx.kind === 'thunder'" class="fx-bolt" />
            <span v-if="fx.kind === 'radiant' || fx.kind === 'heal'" class="fx-pillar" />
          </div>
          <template v-if="!tabletopSurface">
            <DamagePopBadge v-for="p in activePops" :key="p.id" :pop="p" />
          </template>
        </div>

        <!-- 3D 賞桌側置直立傷害數字與幸運一擊暴擊星爆層（透過 BoardStandee 垂直立於怪物正身旁！） -->
        <template v-if="tabletopSurface">
          <BoardStandee
            v-for="p in activePops"
            :key="`spop-${p.id}`"
            :enabled="true"
            kind="unit"
            v-bind="popStandeeAnchor(p)"
          >
            <DamagePopBadge :pop="p" />
          </BoardStandee>
        </template>

      </div>

      <!-- D20 always stays screen-facing, even when the floor is teleported. -->
      <Teleport to="body" :disabled="!tabletopSurface">
      <div :class="{ 'screen-space-dice': tabletopSurface }">
      <D20Overlay
        :cue="diceCue"
        :speed="speed"
        @landed="(id) => emit('diceLanded', id)"
        @done="(id) => emit('diceDone', id)"
      />
      </div>
      </Teleport>
    </div>
    </div>
    </Teleport>

    <!-- Screen-space drag feedback must escape the transformed physical board. -->
    <Teleport to="body">
    <div
      v-if="dragging && dragUnit"
      class="drag-ghost"
      :class="{ 'char-battler': isCharBattler(dragUnit) }"
      :style="{ left: `${dragPos.x}px`, top: `${dragPos.y}px` }"
      aria-hidden="true"
    >
      <img class="pc-pixel" :src="partySpriteUrl(dragUnit)" alt="" draggable="false" />
      <span class="ghost-name">{{ dragUnit.name }}</span>
    </div>

    </Teleport>

    <!-- BG3 風格滑鼠跟隨預判浮窗（血條／傷害／優劣勢／借機警報） -->
    <CombatHoverTip :tip="hoverTip" :x="mouseX" :y="mouseY" />

    <!-- 圖例 -->
    <div class="legend small muted">
      <span><i class="sw reach" />可移動</span>
      <span><i class="sw target" />可攻擊目標</span>
      <span><i class="sw aoe" />範圍預覽</span>
      <span>・高障礙（大樹/石柱）擋視線・半掩體（灌木/木箱/岩石）遠程迴避 +2・泥沼/水窪耗 2 移</span>
    </div>
  </div>
</template>

<style scoped>
.tactical-wrap {
  display: grid;
  gap: 6px;
  margin: 4px 0 8px;
}
.tactical-wrap.fit {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 5px;
  margin: 0;
}
.tactical-wrap.dragging {
  cursor: grabbing;
  user-select: none;
}

.deploy-banner {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border-radius: 4px;
  border: 1px solid #66b8ff88;
  background: linear-gradient(90deg, #162a3fcc, #221c14cc);
}
.deploy-text { display: grid; gap: 1px; }
.start-btn { display: inline-flex; align-items: center; gap: 6px; padding: 5px 14px; font-weight: 700; }

.tac-status { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 5px; line-height: 1.25; }
.pill { padding: 1px 7px; border-radius: 3px; border: 1px solid #ffffff1f; background: #0004; }
.pill.move { border-color: #4db87488; color: #9cf2b8; }
.pill.range { border-color: #66a3e077; color: #b5dbff; }
.pill.good { border-color: #6bd48a88; color: #9af5b3; }
.pill.warn { border-color: #e6a23c99; color: #ffd27d; background: #3b280a99; }
.pill.aim { border-color: #f3c86baa; color: #ffe49e; background: #33270d99; }
.warn-txt { color: #ffbe66; }

/* 棋盤舞臺（承載 7×12 像素網格 + 特效疊層 + D20 骰子） */
.board-stage {
  position: relative;
  border-radius: 6px;
  border: 1px solid #c9a25e55;
  background: radial-gradient(ellipse at center, #1b1713 0%, #100d0a 100%);
  overflow: hidden;
  box-shadow: inset 0 0 18px #000a;
}
.tactical-wrap.fit .board-stage {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
}

.board-frame {
  position: relative;
  width: 100%;
  box-sizing: border-box;
}

.bgrid {
  display: grid;
  grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
  gap: 1px;
  padding: 4px;
  user-select: none;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
}

.bcell {
  position: relative;
  aspect-ratio: 1 / 1;
  min-height: 28px;
  padding: 0;
  border-radius: 2px;
  border: 1px solid #00000044;
  background-color: #262e20;
  background-size: 100% 100%;
  background-repeat: no-repeat;
  image-rendering: pixelated;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: default;
  overflow: visible;
  transition: border-color 0.1s, box-shadow 0.1s;
}
.tactical-wrap.fit .bcell {
  width: var(--cell-px, auto);
  height: var(--cell-px, auto);
  min-height: 0;
}
.bcell:hover { border-color: #ffffff66; }

.tint {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: 2px;
  transition: background-color 0.12s, box-shadow 0.12s;
}

/* 部署區半透明高亮（保持像素底紋清晰可見） */
.bcell.deploy-zone { border-color: #66b8ff66; }
.bcell.deploy-ok { cursor: pointer; }
.bcell.deploy-ok .tint { background: rgba(45, 130, 230, 0.26); box-shadow: inset 0 0 0 1px rgba(125, 200, 255, 0.45); }
.bcell.deploy-ok:hover .tint { background: rgba(70, 165, 255, 0.42); }
.bcell.deploy-picked { border-color: #78e0ff; box-shadow: 0 0 0 1.5px #78e0ff; }
.bcell.draggable-unit { cursor: grab; touch-action: none; }
.bcell.dragging-src .token { opacity: 0.34; transform: scale(0.88); }
.bcell.drop-target {
  border-color: #ffe070;
  box-shadow: 0 0 0 2px #ffe070, 0 0 14px #ffd04f99;
  z-index: 6;
}
.bcell.drop-target .tint {
  background: rgba(255, 214, 92, 0.34);
  box-shadow: inset 0 0 0 2px #ffe891;
}
.swap-badge {
  position: absolute;
  top: -10px;
  left: 50%;
  transform: translateX(-50%);
  padding: 1px 5px;
  border-radius: 3px;
  background: #23190ae8;
  border: 1px solid #ffd56b;
  color: #ffe89e;
  font-size: 10px;
  font-weight: 800;
  white-space: nowrap;
  pointer-events: none;
  z-index: 12;
  box-shadow: 0 2px 6px #000b;
}

/* 拖動部署跟隨游標殘影 */
.drag-ghost {
  position: fixed;
  transform: translate(-50%, -58%) scale(1.08);
  width: 56px;
  height: 56px;
  border-radius: 6px;
  border: 2px solid #78e0ff;
  background: radial-gradient(circle at 50% 55%, rgba(36, 94, 168, 0.85), rgba(14, 28, 48, 0.72));
  box-shadow: 0 10px 24px #000c, 0 0 14px #78e0ff88;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 130;
}
.drag-ghost .pc-pixel {
  width: 42px;
  height: 42px;
  transform: none;
}
.drag-ghost .ghost-name {
  position: absolute;
  bottom: -14px;
  padding: 0 5px;
  border-radius: 3px;
  background: #101925e6;
  border: 1px solid #78e0ff99;
  color: #e6f6ff;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

/* 可移動綠格 */
.bcell.reachable { cursor: pointer; }
.bcell.reachable .tint { background: rgba(18, 174, 210, 0.34); box-shadow: inset 0 0 0 1.5px rgba(74, 228, 252, 0.82); }
.bcell.reachable:hover .tint { background: rgba(246, 190, 56, 0.42); box-shadow: inset 0 0 0 2px rgba(255, 224, 118, 0.96); }
.bcell.hover-path .tint { background: rgba(246, 190, 56, 0.36); box-shadow: inset 0 0 0 2px #ffe072; }
.bcell.reachable.provoke .tint { background: rgba(255, 115, 48, 0.34); box-shadow: inset 0 0 0 2px #ff8547; }

/* 射程圈 */
.bcell.in-range .tint { box-shadow: inset 0 0 0 1px rgba(110, 190, 255, 0.45); background: rgba(75, 150, 255, 0.12); }

/* 地格施法／瞬移 */
.bcell.cast-ok { cursor: pointer; }
.bcell.cast-ok .tint { background: rgba(58, 136, 235, 0.34); box-shadow: inset 0 0 0 1.5px rgba(135, 205, 255, 0.72); }
.bcell.cast-tp .tint { background: rgba(145, 86, 235, 0.36); box-shadow: inset 0 0 0 1.5px rgba(205, 165, 255, 0.8); }

/* AOE 預覽紅光 */
.bcell.aoe-hit .tint {
  background: rgba(235, 58, 52, 0.52) !important;
  box-shadow: inset 0 0 0 2px #ff9b9b, inset 0 0 12px rgba(255, 65, 65, 0.65) !important;
}

/* 合法可攻擊目標格：紅金脈衝靶框 */
.bcell.target-cell {
  cursor: pointer;
  z-index: 3;
  border-color: #ffcf54;
  box-shadow: 0 0 12px #ffcf54cc;
}
.bcell.target-cell .tint {
  background: rgba(255, 190, 50, 0.24);
  box-shadow: inset 0 0 0 2px #ffe070;
}
.reticle {
  position: absolute;
  inset: -2px;
  border: 2px dashed #ffe066;
  border-radius: 4px;
  pointer-events: none;
  z-index: 6;
  animation: reticle-pulse 1.1s ease-in-out infinite;
}
@keyframes reticle-pulse {
  0%, 100% { transform: scale(1); opacity: 0.95; }
  50% { transform: scale(1.06); opacity: 0.55; }
}

.bcell.active-cell {
  border-color: #ffd875;
  box-shadow: 0 0 0 1.5px #ffd875, 0 0 10px #ffd87566;
  z-index: 2;
}

.step-cost {
  position: absolute;
  bottom: 1px;
  right: 3px;
  font-size: 10px;
  font-weight: 700;
  color: #e6ffef;
  text-shadow: 0 1px 2px #000;
  pointer-events: none;
  z-index: 2;
}
.oa-mark {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #f59b23;
  color: #1a1004;
  font-size: 10px;
  font-weight: 800;
  line-height: 13px;
  text-align: center;
  pointer-events: none;
  z-index: 3;
}

/* 手機與低動態模式維持原平面棋子；桌面 fit 模式才啟用站立卡片。 */
.token-rig { display: contents; }
.token-base { display: none; }

/* 棋子：我方＝像素小人；敵人＝全格滿鋪大圖！ */
.token {
  position: relative;
  width: 96%;
  height: 96%;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  z-index: 4;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}
.token.party {
  background: radial-gradient(circle at 50% 60%, rgba(36, 86, 148, 0.55), rgba(14, 30, 52, 0.25) 75%);
  border: 2px solid #6ab8ff;
  box-shadow: 0 2px 6px #000a;
}
.token.party.ally-auto {
  background: radial-gradient(circle at 50% 60%, rgba(30, 128, 66, 0.58), rgba(12, 46, 26, 0.28) 75%);
  border: 2px solid #52e07d;
  box-shadow: 0 2px 6px #000a, 0 0 8px #42d97055;
}
/* 單位作戰朝向箭頭指示器（高對比深色粗描邊＋明亮箭頭＋光暈，清晰標出面朝北/南/東/西，方便找側翼與背後！） */
.face-arrow {
  position: absolute;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 14;
  --fa-fill: #ffe45e;
  --fa-stroke: #1b1104;
  --fa-glow: rgba(255, 224, 84, 0.85);
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.92)) drop-shadow(0 0 5px var(--fa-glow));
}
.face-arrow-svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.face-arrow-svg path {
  fill: var(--fa-fill);
  stroke: var(--fa-stroke);
  stroke-width: 2.8;
  stroke-linejoin: round;
  paint-order: stroke fill;
}
.face-arrow.dir-E {
  right: 1px; top: 50%; transform: translateY(-50%);
}
.face-arrow.dir-W {
  left: 1px; top: 50%; transform: translateY(-50%) rotate(180deg);
}
.face-arrow.dir-N {
  top: 1px; left: 50%; transform: translateX(-50%) rotate(-90deg);
}
.face-arrow.dir-S {
  bottom: 6px; left: 50%; transform: translateX(-50%) rotate(90deg);
}
.token.char-battler .face-arrow {
  width: 20px;
  height: 20px;
}
.token.char-battler .face-arrow.dir-E { right: -7px; }
.token.char-battler .face-arrow.dir-W { left: -7px; }
.token.char-battler .face-arrow.dir-N { top: -8px; }
.token.char-battler .face-arrow.dir-S { bottom: 2px; }

.token.enemy .face-arrow {
  --fa-fill: #ff6242;
  --fa-stroke: #240704;
  --fa-glow: rgba(255, 98, 66, 0.88);
}
.token.party.ally-auto .face-arrow {
  --fa-fill: #5dff97;
  --fa-stroke: #072212;
  --fa-glow: rgba(93, 255, 151, 0.88);
}
.token.is-actor .face-arrow {
  width: 21px;
  height: 21px;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.95)) drop-shadow(0 0 8px var(--fa-glow));
  animation: face-arrow-pulse 1.3s ease-in-out infinite;
}
@keyframes face-arrow-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.72; }
}

.face-ctrl {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  border: 1px solid #d4a65644;
  background: #14100c;
}
.fbtn {
  padding: 0 4px;
  min-width: 18px;
  height: 18px;
  line-height: 16px;
  font-size: 9px;
  border-radius: 2px;
  border: 1px solid #ffffff1a;
  background: #1e1915;
  color: #b5a690;
}
.fbtn.on {
  border-color: #ffd56b;
  background: #3d2f16;
  color: #ffe58a;
}
.skip-btn {
  padding: 5px 12px;
  border-radius: 4px;
  border: 1px solid #ffd45e;
  background: linear-gradient(180deg, #523b12, #33240a);
  color: #ffe899;
  font-weight: 800;
  box-shadow: 0 0 10px #f0b84044;
}
.skip-btn:hover { background: linear-gradient(180deg, #694c18, #44300e); }
.token.enemy {
  background: #281210;
  border: 2px solid #e66155;
  box-shadow: 0 2px 6px #000c;
}
.token.headliner {
  border: 2px solid #ffd059;
  box-shadow: 0 0 9px #ffca47aa;
}
.token.targeted {
  border-color: #ffe478;
  box-shadow: 0 0 10px #ffd854dd;
}
.token.aoe-target {
  outline: 2px solid #ffea7a;
}

/* 我方像素小人清晰撐滿棋子 */
.pc-pixel {
  width: 90%;
  height: 90%;
  object-fit: contain;
  image-rendering: pixelated;
  filter: drop-shadow(0 2px 2px #000b);
  transform: translateY(-2px);
}
.t-name {
  position: absolute;
  top: 1px;
  left: 2px;
  right: 2px;
  font-size: 9px;
  line-height: 1.1;
  text-align: center;
  color: #eef7ff;
  text-shadow: 0 1px 2px #000, 0 0 3px #000;
  pointer-events: none;
  white-space: nowrap;
  overflow: hidden;
}

/* 敵人立繪／圖示：完整放大裝滿整個格子！ */
.foe-art {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  image-rendering: pixelated;
}
.foe-art.smooth { image-rendering: auto; }
.foe-svg {
  width: 92%;
  height: 92%;
  shape-rendering: crispEdges;
  filter: drop-shadow(0 1px 2px #000);
}

.t-hp {
  position: absolute;
  left: 2px;
  right: 2px;
  bottom: 2px;
  height: 4px;
  background: rgba(0, 0, 0, 0.78);
  border-radius: 1px;
  overflow: hidden;
  z-index: 5;
}
.t-hp i { display: block; height: 100%; background: #5ee678; transition: width 0.25s ease; }
.token.enemy .t-hp i { background: #ff5d52; }

.bcell.aoe-ally-hit {
  border-color: #ff8c38;
  box-shadow: 0 0 0 2px #ff7426, 0 0 14px #ff5a1f99;
  z-index: 7;
}
.ff-badge {
  position: absolute;
  top: -10px;
  left: 50%;
  transform: translateX(-50%);
  padding: 1px 5px;
  border-radius: 3px;
  background: #5a150ce8;
  border: 1px solid #ff8c42;
  color: #ffe399;
  font-size: 9.5px;
  font-weight: 800;
  white-space: nowrap;
  pointer-events: none;
  z-index: 13;
  box-shadow: 0 2px 6px #000c;
}
.token.is-moving {
  opacity: 0;
}
.token.aoe-ff {
  outline: 2px solid #ff7d38;
  box-shadow: 0 0 12px #ff5522cc;
}

/* 滑鼠懸停高亮移動軌跡（SVG 流光虛線＋沿途節點） */
.move-path-svg {
  position: absolute;
  inset: 4px;
  width: calc(100% - 8px);
  height: calc(100% - 8px);
  pointer-events: none;
  z-index: 11;
  overflow: visible;
}
.move-path-svg .mp-glow {
  fill: none;
  stroke: rgba(8, 42, 58, 0.78);
  stroke-width: 3.1;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
.move-path-svg .mp-dash {
  fill: none;
  stroke: #38ecff;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 2.4 1.6;
  animation: mp-flow 0.7s linear infinite;
}
.move-path-svg .mp-dot {
  fill: #e8fcff;
  stroke: #0b3c4e;
  stroke-width: 0.48;
}
.move-path-svg .mp-ring {
  fill: none;
  stroke: #32e8ff;
  stroke-width: 0.9;
  opacity: 0.96;
}
.move-path-svg.danger .mp-glow { stroke: rgba(94, 22, 12, 0.82); }
.move-path-svg.danger .mp-dash { stroke: #ff8c42; }
.move-path-svg.danger .mp-dot { fill: #ffe399; stroke: #6e1508; }
.move-path-svg.danger .mp-ring { stroke: #ff6b35; }
@keyframes mp-flow {
  from { stroke-dashoffset: 8; }
  to { stroke-dashoffset: 0; }
}

/* 棋子流暢移動疊層 */
.move-anim-layer {
  position: absolute;
  inset: 4px;
  pointer-events: none;
  z-index: 14;
}
.moving-actor {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1px;
  box-sizing: border-box;
  will-change: left, top, transform;
  filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.58));
}

/* ---- 戰棋技能特效疊層 ---- */
.fx-overlay {
  position: absolute;
  inset: 4px;
  pointer-events: none;
  z-index: 15;
  overflow: visible;
}
.fx-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.fx-beam {
  stroke-width: 1.2;
  stroke-linecap: round;
  stroke-dasharray: 100;
  stroke-dashoffset: 100;
  animation: beam-shoot 0.34s ease-out forwards;
}
.fx-beam.k-fire { stroke: #ff8e30; stroke-width: 1.8; filter: drop-shadow(0 0 3px #ff5500); }
.fx-beam.k-cold { stroke: #8ce2ff; stroke-width: 1.5; }
.fx-beam.k-lightning, .fx-beam.k-thunder { stroke: #fff066; stroke-width: 1.9; }
.fx-beam.k-radiant, .fx-beam.k-heal { stroke: #ffe87a; stroke-width: 1.5; }
.fx-beam.k-necrotic, .fx-beam.k-debuff { stroke: #b86bff; stroke-width: 1.5; }
.fx-beam.k-poison, .fx-beam.k-acid { stroke: #84eb54; stroke-width: 1.5; }
.fx-beam.k-force, .fx-beam.k-psychic { stroke: #d685ff; stroke-width: 1.6; }
.fx-beam.k-piercing, .fx-beam.k-slashing, .fx-beam.k-bludgeoning, .fx-beam.k-miss { stroke: #fff3d6; stroke-width: 1.1; }
@keyframes beam-shoot {
  0% { stroke-dashoffset: 100; opacity: 1; }
  65% { stroke-dashoffset: 0; opacity: 1; }
  100% { stroke-dashoffset: -40; opacity: 0; }
}

.fx-burst {
  position: absolute;
  width: 68px;
  height: 68px;
  transform: translate(-50%, -50%);
  display: grid;
  place-items: center;
}
.fx-burst.crit { width: 92px; height: 92px; }

.fx-ring {
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  border: 3px solid var(--fx-c, #fff);
  box-shadow: 0 0 14px var(--fx-c, #fff);
  animation: fx-ring-pop 0.52s ease-out forwards;
}
.fx-core {
  position: absolute;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: radial-gradient(circle, #fff, var(--fx-c, #ffd36b) 55%, transparent 75%);
  animation: fx-core-pop 0.46s ease-out forwards;
}
.fx-slash {
  position: absolute;
  width: 66px;
  height: 8px;
  border-radius: 99px;
  background: linear-gradient(90deg, transparent, #fff, var(--fx-c, #ffe394), transparent);
  box-shadow: 0 0 12px var(--fx-c, #fff);
  transform: rotate(-38deg);
  animation: fx-slash-cut 0.34s ease-out forwards;
}
.fx-bolt {
  position: absolute;
  width: 14px;
  height: 82px;
  bottom: 50%;
  background: linear-gradient(180deg, transparent, #fff, #ffe84d);
  clip-path: polygon(55% 0%, 100% 35%, 52% 45%, 88% 100%, 10% 55%, 48% 45%, 18% 0%);
  filter: drop-shadow(0 0 8px #ffe44d);
  animation: fx-bolt-hit 0.38s steps(3, end) forwards;
}
.fx-pillar {
  position: absolute;
  width: 34px;
  height: 96px;
  bottom: 20%;
  background: linear-gradient(180deg, transparent, var(--fx-c, #9cf5a4), #fff);
  opacity: 0.85;
  animation: fx-pillar-rise 0.56s ease-out forwards;
}

.fx-burst.k-slashing, .fx-burst.k-piercing { --fx-c: #ffe4a3; }
.fx-burst.k-bludgeoning, .fx-burst.k-shove { --fx-c: #ffb85c; }
.fx-burst.k-fire { --fx-c: #ff6a26; }
.fx-burst.k-cold { --fx-c: #7cd8ff; }
.fx-burst.k-lightning, .fx-burst.k-thunder { --fx-c: #ffe94d; }
.fx-burst.k-radiant { --fx-c: #ffe066; }
.fx-burst.k-heal { --fx-c: #69f08a; }
.fx-burst.k-necrotic, .fx-burst.k-debuff { --fx-c: #b56bff; }
.fx-burst.k-poison, .fx-burst.k-acid { --fx-c: #84eb4e; }
.fx-burst.k-force, .fx-burst.k-psychic { --fx-c: #d68aff; }
.fx-burst.k-buff { --fx-c: #73c5ff; }
.fx-burst.k-teleport { --fx-c: #c280ff; }
.fx-burst.k-miss { --fx-c: #bdb09b; }

@keyframes fx-ring-pop {
  0% { transform: scale(0.25); opacity: 1; }
  100% { transform: scale(1.45); opacity: 0; }
}
@keyframes fx-core-pop {
  0% { transform: scale(0.35); opacity: 1; }
  45% { transform: scale(1.25); opacity: 0.95; }
  100% { transform: scale(0.1); opacity: 0; }
}
@keyframes fx-slash-cut {
  0% { transform: rotate(-38deg) scaleX(0.1); opacity: 1; }
  45% { transform: rotate(-38deg) scaleX(1.18); opacity: 1; }
  100% { transform: rotate(-38deg) scaleX(1.3); opacity: 0; }
}
@keyframes fx-bolt-hit {
  0% { opacity: 0; transform: translateY(-22px) scaleY(0.5); }
  30% { opacity: 1; transform: translateY(0) scaleY(1.1); }
  100% { opacity: 0; transform: translateY(4px) scaleY(1); }
}
@keyframes fx-pillar-rise {
  0% { opacity: 0; transform: scaleX(0.4) translateY(14px); }
  35% { opacity: 0.9; transform: scaleX(1.1) translateY(0); }
  100% { opacity: 0; transform: scaleX(1.3) translateY(-16px); }
}

/* 戰棋格上方飄字 */
.fx-pop {
  position: absolute;
  transform: translate(-50%, -50%);
  font-size: 16px;
  font-weight: 800;
  white-space: nowrap;
  text-shadow: 0 2px 4px #000, 0 0 6px #000;
  animation: fx-pop-up 0.85s cubic-bezier(0.2, 0.9, 0.3, 1) forwards;
  z-index: 18;
}
.fx-pop.big {
  font-size: 21px;
  animation-duration: 1.05s;
}
@keyframes fx-pop-up {
  0% { transform: translate(-50%, -10%) scale(0.6); opacity: 0; }
  20% { transform: translate(-50%, -70%) scale(1.2); opacity: 1; }
  75% { transform: translate(-50%, -125%) scale(1); opacity: 1; }
  100% { transform: translate(-50%, -175%) scale(0.95); opacity: 0; }
}

/* ── 桌面偽 3D：3D 立體戰棋台座 + 直立實體卡牌棋子；邏輯格與事件層完全不變 ── */
.board-front-edge {
  display: none;
}
.pseudo-3d .board-stage {
  padding: 18px 20px 14px;
  perspective: 1150px;
  perspective-origin: 50% 38%;
  background:
    radial-gradient(ellipse 72% 48% at 50% 62%, rgba(168, 124, 66, 0.19), transparent 72%),
    radial-gradient(circle at 50% 18%, rgba(72, 102, 148, 0.12), transparent 56%),
    linear-gradient(180deg, #090c12 0%, #16130e 56%, #0a0806 100%);
}
.pseudo-3d .board-frame {
  transform: translateY(4%) rotateX(var(--board-tilt, 44deg));
  transform-style: preserve-3d;
  border: 2px solid #a6895a;
  border-radius: 6px;
  background: #171410;
  box-shadow:
    inset 0 0 0 1px rgba(255, 232, 184, 0.22),
    0 24px 44px rgba(0, 0, 0, 0.82),
    0 8px 18px rgba(0, 0, 0, 0.65);
}
/* 3D 棋盤下方實心台座底影與外框厚度 */
.pseudo-3d .board-frame::before {
  content: '';
  position: absolute;
  inset: -5px;
  border: 1px solid #594730;
  border-radius: 9px;
  background: linear-gradient(180deg, #1b150f 0%, #0d0a07 100%);
  transform: translateZ(-18px);
  box-shadow: 0 22px 36px rgba(0, 0, 0, 0.85);
  pointer-events: none;
}
/* 棋盤頂面細金內框高光 */
.pseudo-3d .board-frame::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 1px solid rgba(255, 234, 189, 0.24);
  border-radius: 4px;
  transform: translateZ(1px);
  pointer-events: none;
}
/* 3D 棋盤正前方垂直厚立面（雕花木石台座側壁） */
.pseudo-3d .board-front-edge {
  display: block;
  position: absolute;
  left: -2px;
  right: -2px;
  top: calc(100% + 1px);
  height: 18px;
  transform-origin: 50% 0%;
  transform: rotateX(-90deg);
  border-radius: 0 0 5px 5px;
  border: 1px solid #6e5738;
  border-top: 1px solid #c9a86e;
  background:
    repeating-linear-gradient(
      90deg,
      rgba(255, 224, 165, 0.08) 0 12px,
      rgba(0, 0, 0, 0.16) 12px 24px
    ),
    linear-gradient(180deg, #4b3924 0%, #2a1f14 55%, #16100a 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 232, 180, 0.35),
    inset 0 -2px 4px rgba(0, 0, 0, 0.65);
  pointer-events: none;
}
.pseudo-3d.theme-dungeon .board-front-edge,
.pseudo-3d.theme-ruin .board-front-edge {
  border-color: #5b606e;
  border-top-color: #9ba3b4;
  background:
    repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.06) 0 16px, rgba(0, 0, 0, 0.18) 16px 32px),
    linear-gradient(180deg, #3e424d 0%, #23262e 58%, #12141a 100%);
}
.pseudo-3d.theme-lava .board-front-edge {
  border-color: #6b3526;
  border-top-color: #d66f3e;
  background:
    repeating-linear-gradient(90deg, rgba(255, 128, 64, 0.12) 0 14px, rgba(0, 0, 0, 0.22) 14px 28px),
    linear-gradient(180deg, #3a1d17 0%, #1e100d 60%, #100807 100%);
}
.pseudo-3d .bgrid,
.pseudo-3d .bcell,
.pseudo-3d .move-anim-layer,
.pseudo-3d .moving-actor,
.pseudo-3d .fx-overlay {
  transform-style: preserve-3d;
}
.pseudo-3d .bcell {
  box-shadow:
    inset 0 1px 0 rgba(255, 245, 220, 0.1),
    inset 0 -1px 0 rgba(0, 0, 0, 0.42);
}
/* 地形 3D 凸起：高障礙 / 半掩體 */
.pseudo-3d .bcell.t-obstacle::before,
.pseudo-3d .bcell.t-cover::before {
  content: '';
  position: absolute;
  inset: 7%;
  border-radius: 4px;
  background: inherit;
  transform: translateZ(9px);
  filter: brightness(1.1) contrast(1.04);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.24),
    4px 7px 0 rgba(0, 0, 0, 0.42),
    0 10px 10px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}
.pseudo-3d .bcell.t-cover::before {
  transform: translateZ(5px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    3px 4px 0 rgba(0, 0, 0, 0.34);
}

/* 非長方形不規則輪廓的懸崖空缺格 */
.bcell.t-void {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  outline: none !important;
  pointer-events: none !important;
  cursor: default !important;
}

/* 2D 模式下的三層高度（低地 / 平地 / 高地）與樓梯／斜坡視覺辨識 */
.tactical-wrap:not(.tabletop-surface) .bcell.elev-low {
  box-shadow:
    inset 0 3px 6px rgba(6, 10, 18, 0.72),
    inset 0 0 0 1px rgba(108, 154, 212, 0.42);
  filter: brightness(0.84) saturate(0.92);
}
.tactical-wrap:not(.tabletop-surface) .bcell.elev-high {
  box-shadow:
    inset 0 0 0 2px rgba(255, 224, 146, 0.78),
    0 7px 0 rgba(24, 16, 10, 0.82);
  filter: brightness(1.13);
}
.elev-badge {
  position: absolute;
  top: 2px;
  right: 3px;
  z-index: 4;
  padding: 0 3px;
  border-radius: 3px;
  font-size: 9px;
  font-weight: 700;
  line-height: 1.3;
  color: #fff3c4;
  background: rgba(34, 24, 14, 0.82);
  border: 1px solid rgba(246, 206, 122, 0.62);
  pointer-events: none;
}
.elev-badge.is-low {
  color: #cfe6ff;
  background: rgba(14, 24, 40, 0.84);
  border-color: rgba(112, 168, 228, 0.56);
}
.tactical-wrap:not(.tabletop-surface) .bcell.t-stairs::after,
.tactical-wrap:not(.tabletop-surface) .bcell.t-ramp::after {
  content: '';
  position: absolute;
  inset: 10%;
  border-radius: 3px;
  pointer-events: none;
  z-index: 2;
}
.tactical-wrap:not(.tabletop-surface) .bcell.t-stairs.ramp-dir-E::after,
.tactical-wrap:not(.tabletop-surface) .bcell.t-stairs.ramp-dir-W::after {
  background: repeating-linear-gradient(90deg, rgba(240, 224, 186, 0.65) 0 4px, rgba(58, 44, 30, 0.65) 4px 8px);
}
.tactical-wrap:not(.tabletop-surface) .bcell.t-stairs.ramp-dir-N::after,
.tactical-wrap:not(.tabletop-surface) .bcell.t-stairs.ramp-dir-S::after {
  background: repeating-linear-gradient(0deg, rgba(240, 224, 186, 0.65) 0 4px, rgba(58, 44, 30, 0.65) 4px 8px);
}
.tactical-wrap:not(.tabletop-surface) .bcell.t-ramp::after {
  background: linear-gradient(135deg, rgba(214, 178, 118, 0.45), rgba(112, 82, 46, 0.52));
  border: 1px dashed rgba(248, 224, 166, 0.65);
}
.slope-glyph {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  z-index: 3;
  font-size: 13px;
  font-weight: 800;
  color: #fff6cf;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  pointer-events: none;
}

/* 直立卡牌棋子容器：不攔截滑鼠，避免遮擋後排格子點擊 */
.pseudo-3d .bcell .token-rig,
.pseudo-3d .moving-actor .token-rig {
  display: block;
  position: absolute;
  left: 6%;
  bottom: 4%;
  width: 88%;
  height: 152%;
  transform-origin: 50% 100%;
  transform: translateZ(3px) rotateX(var(--board-counter-tilt, -44deg));
  transform-style: preserve-3d;
  pointer-events: none;
  z-index: 6;
  transition: transform 0.16s ease, filter 0.16s ease;
}
/* 懸停或當前行動單位：卡牌微微浮起，有明確桌遊立牌手感 */
.pseudo-3d .bcell:hover .token-rig {
  transform: translateZ(7px) rotateX(var(--board-counter-tilt, -44deg)) translateY(-3px);
  z-index: 9;
}
.pseudo-3d .bcell.active-cell .token-rig {
  transform: translateZ(8px) rotateX(var(--board-counter-tilt, -44deg)) translateY(-4px);
  z-index: 10;
}
/* 卡牌背面厚度 + 地面投射陰影 */
.pseudo-3d .token-rig::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 6px;
  background: linear-gradient(180deg, #272017 0%, #120e0a 100%);
  transform: translateZ(-4px) translateY(3px);
  box-shadow: 0 10px 14px rgba(0, 0, 0, 0.72);
  pointer-events: none;
}
/* 實體桌遊卡座底座（貼合在棋盤地板上，托住直立卡片） */
.pseudo-3d .token-rig .token-base {
  display: block;
  position: absolute;
  left: -8%;
  right: -8%;
  bottom: -5px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(226, 190, 122, 0.55);
  background: radial-gradient(ellipse at 50% 45%, #3c3224 0%, #1d1710 62%, rgba(0, 0, 0, 0.88) 100%);
  box-shadow:
    0 4px 8px rgba(0, 0, 0, 0.78),
    inset 0 1px 1px rgba(255, 236, 190, 0.35);
  transform-origin: 50% 100%;
  transform: rotateX(var(--board-tilt, 44deg)) translateZ(-2px);
  pointer-events: none;
}
.pseudo-3d .token-rig.party .token-base {
  border-color: rgba(118, 212, 255, 0.65);
  background: radial-gradient(ellipse at 50% 45%, #1d3c4d 0%, #101e29 64%, rgba(0, 0, 0, 0.88) 100%);
}
.pseudo-3d .token-rig.enemy .token-base {
  border-color: rgba(235, 118, 98, 0.62);
  background: radial-gradient(ellipse at 50% 45%, #4a201c 0%, #24100e 64%, rgba(0, 0, 0, 0.88) 100%);
}
.pseudo-3d .bcell.active-cell .token-rig .token-base {
  border-color: #ffe07d;
  box-shadow:
    0 0 12px rgba(255, 215, 102, 0.85),
    0 4px 8px rgba(0, 0, 0, 0.75);
}

/* 卡片本體：統一由底層 .bcell 接收點擊與拖拽，絕不擋後排 */
.pseudo-3d .token-rig .token {
  width: 100%;
  height: 100%;
  border-radius: 6px;
  pointer-events: none;
  backface-visibility: hidden;
  overflow: hidden;
  border-width: 1.5px;
}
/* 友方典藏卡牌底紋：星輝深靛羊皮底，讓像素角色穩穩立在卡面中央 */
.pseudo-3d .token-rig .token.party {
  border-color: #84c9f5;
  background:
    radial-gradient(circle at 50% 44%, rgba(128, 208, 255, 0.32), rgba(22, 42, 62, 0.92) 66%),
    linear-gradient(180deg, #1b2e44 0%, #101c2b 62%, #0a111b 100%);
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.72),
    inset 0 0 0 1px rgba(210, 240, 255, 0.25);
}
.pseudo-3d .token-rig .token.party.ally-auto {
  border-color: #7ee2a8;
  background:
    radial-gradient(circle at 50% 44%, rgba(114, 230, 162, 0.28), rgba(20, 48, 36, 0.92) 66%),
    linear-gradient(180deg, #19382b 0%, #0f241b 62%, #091510 100%);
}
/* 敵方赤銅黑曜卡牌底紋 */
.pseudo-3d .token-rig .token.enemy {
  border-color: #d67a63;
  background:
    radial-gradient(circle at 50% 42%, rgba(214, 86, 62, 0.26), rgba(34, 15, 15, 0.94) 68%),
    linear-gradient(180deg, #2b1414 0%, #180b0b 65%, #0e0707 100%);
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.75),
    inset 0 0 0 1px rgba(255, 198, 174, 0.2);
}
.pseudo-3d .token-rig .token.headliner {
  border-color: #f3c86a;
  box-shadow:
    0 0 12px rgba(245, 196, 88, 0.52),
    0 4px 12px rgba(0, 0, 0, 0.8),
    inset 0 0 0 1px rgba(255, 240, 190, 0.45);
}
.pseudo-3d .token-rig .token.targeted {
  border-color: #ffde70;
  box-shadow:
    0 0 14px rgba(255, 210, 82, 0.82),
    0 4px 10px rgba(0, 0, 0, 0.78);
}
/* 卡牌表面微弱高光掃光與雙層內框 */
.pseudo-3d .token-rig .token::after {
  content: '';
  position: absolute;
  inset: 2px;
  border: 1px solid rgba(255, 240, 208, 0.24);
  border-radius: 4px;
  background: linear-gradient(120deg, rgba(255, 255, 255, 0.16) 0%, transparent 28%, transparent 72%, rgba(255, 255, 255, 0.06) 100%);
  pointer-events: none;
  z-index: 10;
}
.pseudo-3d .token-rig .pc-pixel {
  width: 92%;
  height: 86%;
  padding: 13px 2px 9px;
  box-sizing: border-box;
  filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.7));
}
.pseudo-3d .token-rig .foe-art {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 26%;
}
.pseudo-3d .token-rig .t-name {
  left: 0;
  right: 0;
  top: 0;
  width: auto;
  padding: 2px 3px 3px;
  overflow: hidden;
  text-align: center;
  text-overflow: ellipsis;
  font-size: clamp(7px, calc(var(--cell-px, 46px) * 0.19), 10.5px);
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1.15;
  background: linear-gradient(180deg, rgba(8, 10, 14, 0.94) 0%, rgba(8, 10, 14, 0.68) 78%, transparent 100%);
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  text-shadow: 0 1px 2px #000;
  z-index: 11;
}
.pseudo-3d .token-rig.party .t-name { color: #e2f4ff; }
.pseudo-3d .token-rig.enemy .t-name { color: #ffe3db; }
.pseudo-3d .token-rig .t-hp {
  left: 4px;
  right: 4px;
  bottom: 4px;
  width: auto;
  height: 5px;
  border-radius: 2px;
  border: 1px solid rgba(0, 0, 0, 0.85);
  background: rgba(8, 8, 10, 0.82);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
  z-index: 12;
}
.pseudo-3d .fx-pop {
  animation-name: fx-pop-up-3d;
  transform-style: preserve-3d;
}
@keyframes fx-pop-up-3d {
  0% { transform: translate(-50%, -10%) rotateX(var(--board-counter-tilt, -44deg)) scale(0.6); opacity: 0; }
  20% { transform: translate(-50%, -70%) rotateX(var(--board-counter-tilt, -44deg)) scale(1.2); opacity: 1; }
  75% { transform: translate(-50%, -125%) rotateX(var(--board-counter-tilt, -44deg)) scale(1); opacity: 1; }
  100% { transform: translate(-50%, -175%) rotateX(var(--board-counter-tilt, -44deg)) scale(0.95); opacity: 0; }
}

.legend { flex: none; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; line-height: 1.25; }
.tactical-wrap.fit .legend { font-size: 11px; opacity: 0.82; }
.legend span { display: inline-flex; align-items: center; gap: 4px; }
.sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; border: 1px solid #fff3; }
.sw.reach { background: #2ecc71; }
.sw.target { background: #ffcf54; }
.sw.aoe { background: #eb3a34; }

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .board-stage { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .bcell { min-height: 30px; }
  .t-name { display: none; }
}
/* Screen HUD and independent true-3D card layers do not inherit floor projection. */
.standee-skin { display: contents; }
.upright-skin { display: block; width: 100%; height: 100%; }
.upright-skin .token-rig.upright {
  display: block;
  position: relative;
  width: 100%; height: 100%; left: auto; bottom: auto;
  transform: none;
  pointer-events: auto;
}
.upright-skin .token-rig.upright .token { width: 100%; height: 100%; box-sizing: border-box; }
.upright-skin .token-rig.upright .t-name { font-size: clamp(15px, calc(var(--cell-px) * .17), 23px); padding: 5px 2px; }
.upright-skin .token-rig.upright .pc-pixel { padding-top: 28px; padding-bottom: 13px; }
.upright-skin .token-rig.upright .t-hp { height: 7px; bottom: 5px; }
.upright-skin .token-rig.active .token { border-color: #ffe18c; box-shadow: 0 0 0 3px #e5bd68, 0 0 20px #ffd86b66; }
.upright-skin .token-rig.selected .token { border-color: #ffdc60; box-shadow: 0 0 18px #ffcb61aa; }
.upright-skin.moving-standee, .upright-skin.moving-standee .token-rig { pointer-events: none; }
.upright-skin .token-rig::before { display: none; }
.upright-skin .token-rig .token-base { transform: none; height: 7px; bottom: -4px; }
.terrain-standee {
  display: block; width: 100%; height: 100%; position: relative;
  border: 3px solid #795d31; border-radius: 7px 7px 3px 3px;
  box-sizing: border-box; overflow: visible;
  background: linear-gradient(#16271a, #283821);
  box-shadow: inset 0 0 0 2px #e3cc9055, 3px 4px 5px #0009;
  pointer-events: none;
}
.terrain-art { position: absolute; inset: 3px; border-radius: 4px; background-size: 100% 100%; background-repeat: no-repeat; image-rendering: pixelated; }
.terrain-foot { position: absolute; width: 110%; left: -5%; bottom: -5px; height: 8px; border-radius: 3px; background: #392916; border: 2px solid #ad8a4b; }
.projected-ground.tactical-wrap {
  width: 1600px; height: 1000px; margin: 0; padding: 0; gap: 0;
  background: transparent !important; border: none !important; box-shadow: none !important;
  transform-style: preserve-3d;
}
.projected-ground.tabletop-surface .board-stage {
  width: 1600px; height: 1000px; padding: 0; border: 0; border-radius: 0;
  box-shadow: none; perspective: none;
  background: transparent;
  overflow: visible !important;
  transform-style: preserve-3d;
}
.projected-ground.tabletop-surface .board-frame {
  position: relative;
  border: 4px solid transparent;
  border-radius: 4px;
  background: transparent !important;
  box-shadow: none !important;
  overflow: visible !important;
  transform-style: preserve-3d;
}
.projected-ground.tabletop-surface .board-frame::after {
  display: none;
}
.projected-ground.tabletop-surface .bgrid {
  background: transparent !important;
  box-shadow: none !important;
  overflow: visible !important;
  transform-style: preserve-3d;
}
.projected-ground.tabletop-surface .fx-overlay {
  transform: translateZ(34px);
}
.projected-ground.tabletop-surface .bcell {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  outline: none !important;
  transform-style: preserve-3d;
}
.projected-ground.tabletop-surface .bcell .tint {
  display: none !important;
}
.projected-ground.tabletop-surface .bcell .step-cost {
  background: rgba(16, 26, 20, 0.82);
  border: 1px solid rgba(132, 238, 172, 0.8);
  color: #e8fff0;
  text-shadow: 0 1px 3px #000;
}
.projected-ground .bcell.t-obstacle::before, .projected-ground .bcell.t-cover::before { display: none; }
.tactical-wrap.tabletop-surface:not(.projected-ground) { flex: none; }
.tactical-wrap.tabletop-surface:not(.projected-ground) .legend { display: none; }
.screen-space-dice { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
/* Projection comes from the shared Three.js camera, not a second fake board tilt. */
.tabletop-surface .board-stage { perspective: none; background: transparent; }
.tabletop-surface .board-frame { transform: none; }
.tabletop-surface .board-front-edge { display: none; }
.tabletop-surface .board-frame::before { display: none; }
.tabletop-surface .bcell .token-rig,
.tabletop-surface .moving-actor .token-rig { transform: none; }
.tabletop-surface .bcell:hover .token-rig,
.tabletop-surface .bcell.active-cell .token-rig { transform: none; }
.tabletop-surface .token-rig { height: 120%; }

/* ======================== 有立繪角色的 HD-2D RPG 實戰對戰樣式（去卡牌化，不影響怪物與無立繪單位） ======================== */
.token.char-battler,
.pseudo-3d .token-rig.char-battler .token,
.upright-skin .token-rig.char-battler .token {
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  outline: none !important;
  border-radius: 0 !important;
  overflow: visible !important;
}
.pseudo-3d .token-rig.char-battler::before,
.pseudo-3d .token-rig.char-battler .token::after {
  display: none !important;
}

/* 2D 模式下的戰棋地面陣營光環（替代卡片底板） */
.token.char-battler::before {
  content: '';
  position: absolute;
  left: 10%;
  right: 10%;
  bottom: 2px;
  height: 26%;
  border-radius: 50%;
  pointer-events: none;
  z-index: 1;
  background: radial-gradient(ellipse at 50% 50%, rgba(16, 26, 38, 0.58) 0%, rgba(92, 186, 255, 0.34) 68%, transparent 100%);
  border: 1.5px solid rgba(128, 212, 255, 0.72);
  box-shadow: 0 0 8px rgba(100, 192, 255, 0.38);
}
.token.char-battler.ally-auto::before {
  background: radial-gradient(ellipse at 50% 50%, rgba(14, 34, 22, 0.58) 0%, rgba(82, 224, 125, 0.34) 68%, transparent 100%);
  border-color: rgba(114, 238, 152, 0.75);
  box-shadow: 0 0 8px rgba(82, 224, 125, 0.4);
}
.token.char-battler.enemy::before {
  background: radial-gradient(ellipse at 50% 50%, rgba(36, 14, 12, 0.62) 0%, rgba(235, 92, 78, 0.36) 68%, transparent 100%);
  border-color: rgba(245, 118, 102, 0.78);
  box-shadow: 0 0 8px rgba(235, 92, 78, 0.42);
}
.token.char-battler.targeted::before,
.token.char-battler.aoe-target::before {
  border-color: #ffe270;
  box-shadow: 0 0 12px rgba(255, 216, 84, 0.85);
}
.token.char-battler.aoe-ff::before {
  border-color: #ff8c38;
  box-shadow: 0 0 12px rgba(255, 120, 42, 0.85);
}
.token.char-battler.is-defending::before {
  border-color: #a6e3ff;
  box-shadow: 0 0 12px rgba(130, 218, 255, 0.85);
}

/* 3D 桌遊模式下隱藏 2D 偽元素光環，直接使用 3D 地面腳環 .token-base */
.pseudo-3d .token-rig.char-battler .token::before,
.upright-skin .token-rig.char-battler .token::before {
  display: none !important;
}
.pseudo-3d .token-rig.char-battler .token-base,
.upright-skin .token-rig.char-battler .token-base {
  left: 6%;
  right: 6%;
  bottom: -2px;
  height: 12px;
  border-radius: 50%;
  border-width: 1.5px;
  background: radial-gradient(ellipse at 50% 50%, rgba(12, 20, 28, 0.62) 0%, rgba(102, 198, 255, 0.28) 68%, transparent 100%);
  border-color: rgba(130, 214, 255, 0.78);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55), 0 0 10px rgba(104, 196, 255, 0.42);
}
.pseudo-3d .token-rig.char-battler.ally-auto .token-base,
.upright-skin .token-rig.char-battler.ally-auto .token-base {
  background: radial-gradient(ellipse at 50% 50%, rgba(12, 30, 20, 0.62) 0%, rgba(82, 224, 125, 0.3) 68%, transparent 100%);
  border-color: rgba(114, 238, 152, 0.82);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55), 0 0 10px rgba(82, 224, 125, 0.46);
}
.pseudo-3d .token-rig.char-battler.enemy .token-base,
.upright-skin .token-rig.char-battler.enemy .token-base {
  background: radial-gradient(ellipse at 50% 50%, rgba(30, 12, 10, 0.66) 0%, rgba(235, 96, 80, 0.3) 68%, transparent 100%);
  border-color: rgba(246, 120, 104, 0.82);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55), 0 0 10px rgba(235, 96, 80, 0.46);
}
.upright-skin .token-rig.char-battler.active .token-base,
.pseudo-3d .bcell.active-cell .token-rig.char-battler .token-base {
  border-color: #ffe484;
  background: radial-gradient(ellipse at 50% 50%, rgba(28, 22, 10, 0.52) 0%, rgba(255, 214, 102, 0.36) 68%, transparent 100%);
  box-shadow: 0 0 14px rgba(255, 216, 98, 0.9), 0 2px 6px rgba(0, 0, 0, 0.55);
  animation: char-ring-pulse 1.6s ease-in-out infinite;
}
.upright-skin .token-rig.char-battler.selected .token-base {
  border-color: #ffde68;
  box-shadow: 0 0 16px rgba(255, 210, 74, 0.95);
}
.upright-skin .token-rig.char-battler.is-defending .token-base {
  border-color: #aee4ff;
  box-shadow: 0 0 14px rgba(132, 220, 255, 0.9);
}

/* 有立繪角色本體：卸下卡片邊距，雙腳穩立戰場地面＋輕柔呼吸待戰 */
.token.char-battler .pc-pixel {
  --char-y: -2px;
  position: relative;
  z-index: 3;
  width: 116%;
  height: 116%;
  padding: 0;
  object-fit: contain;
  transform: translateY(var(--char-y));
  transform-origin: 50% 88%;
  filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.78));
}
.pseudo-3d .token-rig.char-battler .pc-pixel,
.upright-skin .token-rig.char-battler .pc-pixel {
  --char-y: 4px;
  width: 122%;
  height: 114%;
  padding: 0 !important;
  transform: translateY(var(--char-y));
  transform-origin: 50% 88%;
  filter: drop-shadow(0 4px 4px rgba(0, 0, 0, 0.75));
}
.token.char-battler:not(.is-acting):not(.is-moving) .pc-pixel {
  animation: char-idle-breathe 2.4s ease-in-out infinite;
}
.token.char-battler.targeted .pc-pixel {
  filter: drop-shadow(0 0 6px rgba(255, 222, 102, 0.95)) drop-shadow(0 3px 3px rgba(0, 0, 0, 0.8));
}
.token.char-battler.is-defending .pc-pixel {
  filter: drop-shadow(0 0 6px rgba(142, 224, 255, 0.85)) drop-shadow(0 3px 3px rgba(0, 0, 0, 0.78));
}

/* 懸浮在角色頭頂上方的精巧膠囊名牌（不壓頭、不佔卡片頂條） */
.token.char-battler .t-name,
.pseudo-3d .token-rig.char-battler .t-name,
.upright-skin .token-rig.char-battler .t-name {
  left: 50%;
  right: auto;
  top: -11px;
  transform: translateX(-50%);
  width: auto;
  max-width: 145%;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(14, 12, 10, 0.82);
  border: 1px solid rgba(212, 182, 118, 0.52);
  border-bottom: 1px solid rgba(212, 182, 118, 0.52);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.65);
  font-size: 9px;
  line-height: 1.25;
  z-index: 12;
}
.upright-skin .token-rig.char-battler .t-name {
  top: -18px;
  padding: 2px 9px;
  font-size: clamp(13px, calc(var(--cell-px) * 0.15), 19px);
}
.token.char-battler.ally-auto .t-name,
.pseudo-3d .token-rig.char-battler.ally-auto .t-name,
.upright-skin .token-rig.char-battler.ally-auto .t-name {
  border-color: rgba(108, 232, 148, 0.68);
  color: #dcffe8;
}
.token.char-battler.enemy .t-name,
.pseudo-3d .token-rig.char-battler.enemy .t-name,
.upright-skin .token-rig.char-battler.enemy .t-name {
  border-color: rgba(235, 112, 92, 0.68);
  color: #ffe3db;
}

/* 緊貼角色腳底的纖細 RPG 血條 */
.token.char-battler .t-hp,
.pseudo-3d .token-rig.char-battler .t-hp,
.upright-skin .token-rig.char-battler .t-hp {
  left: 14%;
  right: 14%;
  bottom: -2px;
  height: 5px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, 0.88);
  background: rgba(10, 10, 12, 0.84);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  z-index: 13;
}
.upright-skin .token-rig.char-battler .t-hp {
  left: 12%;
  right: 12%;
  bottom: -4px;
  height: 7px;
}

/* 拖拽角色預覽也去掉卡框，直接拖像素本體 */
.drag-ghost.char-battler {
  background: transparent;
  border: none;
  box-shadow: none;
}

/* 瀕死角色視覺提示（無需專用倒地立繪，直接於角色上方顯示醒目「瀕死」文字標記） */
.token.is-dying {
  border-color: #ff4747;
  box-shadow: 0 0 0 2px rgba(255, 68, 68, 0.7), 0 0 14px rgba(220, 28, 28, 0.65);
}
.token.is-dying .pc-pixel,
.token.is-dying .foe-art {
  filter: saturate(0.5) brightness(0.82) drop-shadow(0 0 5px rgba(255, 52, 52, 0.85));
}
.token.is-dying .t-hp i {
  background: #d92626;
}
.vital-dying-badge {
  position: absolute;
  left: 50%;
  top: 46%;
  transform: translate(-50%, -50%);
  z-index: 25;
  padding: 2px 7px;
  border-radius: 4px;
  border: 1.5px solid #ff9494;
  background: linear-gradient(180deg, rgba(176, 20, 24, 0.96), rgba(108, 10, 14, 0.96));
  color: #fff6e0;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.1em;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.85), 0 0 10px rgba(255, 56, 56, 0.72);
  animation: dying-badge-pulse 1.25s ease-in-out infinite;
}
.upright-skin .token-rig.upright .vital-dying-badge {
  font-size: clamp(14px, calc(var(--cell-px) * .18), 22px);
  padding: 3px 10px;
}
.aoe-affinity-badge {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 4px);
  transform: translateX(-50%);
  z-index: 30;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.03em;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.96);
  box-shadow: 0 2px 9px rgba(0, 0, 0, 0.85);
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.aoe-affinity-badge.dragon-aff {
  bottom: auto;
  top: -22px;
}
.aoe-affinity-badge.k-weak {
  border: 1.5px solid #88ff9e;
  background: linear-gradient(180deg, rgba(22, 108, 44, 0.96), rgba(11, 62, 24, 0.96));
  color: #e4ffe8;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.85), 0 0 10px rgba(96, 240, 128, 0.72);
}
.aoe-affinity-badge.k-resist {
  border: 1.5px solid #96c2ff;
  background: linear-gradient(180deg, rgba(28, 56, 98, 0.96), rgba(16, 33, 62, 0.96));
  color: #dcecff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.85), 0 0 8px rgba(120, 174, 255, 0.55);
}
.aoe-affinity-badge.k-immune {
  border: 1.5px solid #ff8c82;
  background: linear-gradient(180deg, rgba(154, 24, 24, 0.96), rgba(92, 12, 12, 0.96));
  color: #ffe6e2;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.85), 0 0 10px rgba(255, 84, 72, 0.72);
}
.aoe-affinity-badge.dim {
  opacity: 0.42;
}
.upright-skin .token-rig.upright .aoe-affinity-badge {
  bottom: calc(100% + 6px);
  font-size: clamp(13px, calc(var(--cell-px) * .17), 20px);
  padding: 3px 10px;
}
@keyframes dying-badge-pulse {
  0%, 100% { transform: translate(-50%, -50%) scale(1); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.85), 0 0 8px rgba(255, 56, 56, 0.65); }
  50% { transform: translate(-50%, -50%) scale(1.07); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.9), 0 0 16px rgba(255, 86, 86, 0.95); }
}

@keyframes char-idle-breathe {
  0%, 100% { transform: translateY(var(--char-y, -2px)) scale(1, 1); }
  50% { transform: translateY(calc(var(--char-y, -2px) - 1.5px)) scale(0.99, 1.032); }
}
@keyframes char-ring-pulse {
  0%, 100% { opacity: 0.92; filter: brightness(1); }
  50% { opacity: 1; filter: brightness(1.24); }
}
/* ---- 巨型多格像素黑龍（跨 3×2 共 6 格、完全移除卡片底框，強化霸主威懾力！） ---- */
.cell.boss-footprint {
  box-shadow: inset 0 0 0 1.5px rgba(255, 102, 42, 0.58), inset 0 0 16px rgba(214, 42, 16, 0.34);
  overflow: visible !important;
}
.cell.boss-footprint .tint {
  background: radial-gradient(circle at center, rgba(255, 92, 32, 0.16), rgba(140, 22, 12, 0.24));
}
.giant-dragon-skin.upright-skin {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  overflow: visible;
}
.giant-dragon-skin.upright-skin .dragon-pixel-sprite {
  width: 112%;
  max-height: 112%;
}
.giant-dragon-skin:not(.upright-skin) {
  position: absolute;
  left: 0;
  top: 0;
  width: calc(var(--fp-w, 3) * 100% + (var(--fp-w, 3) - 1) * 1px);
  height: calc(var(--fp-h, 2) * 100% + (var(--fp-h, 2) - 1) * 1px);
  z-index: 22;
  pointer-events: none;
  overflow: visible;
}
.giant-dragon-rig {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  overflow: visible;
}
.token.giant-dragon-token {
  position: relative;
  width: 100%;
  height: 100%;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  border-radius: 0 !important;
  overflow: visible !important;
  padding: 0 !important;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.token.giant-dragon-token::before,
.token.giant-dragon-token::after {
  display: none !important;
}
.dragon-ground-crack {
  position: absolute;
  left: 50%;
  bottom: -4%;
  width: 96%;
  max-width: none;
  height: auto;
  transform: translateX(-50%);
  opacity: 0.72;
  pointer-events: none;
  filter: drop-shadow(0 0 14px rgba(255, 86, 22, 0.65));
  z-index: 1;
}
.dragon-pixel-sprite {
  position: relative;
  z-index: 3;
  width: 118%;
  height: auto;
  max-height: 142%;
  object-fit: contain;
  image-rendering: pixelated;
  pointer-events: none;
  transform-origin: center bottom;
  filter: drop-shadow(0 10px 14px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 18px rgba(255, 92, 26, 0.42));
  transition: filter 0.16s ease;
}
.dragon-pixel-sprite.face-left {
  transform: scaleX(-1);
}
.dragon-pixel-sprite.is-breath {
  width: 175%;
  max-height: 150%;
  transform-origin: 76% bottom;
  filter: drop-shadow(0 0 24px rgba(255, 138, 36, 0.88));
}
.dragon-pixel-sprite.is-breath.face-left {
  transform: scaleX(-1);
  transform-origin: 24% bottom;
}
.token.giant-dragon-token.targeted .dragon-pixel-sprite {
  filter: drop-shadow(0 0 16px rgba(255, 224, 118, 0.95)) drop-shadow(0 0 28px rgba(255, 74, 24, 0.8));
}
.dragon-boss-hud {
  position: absolute;
  left: 50%;
  top: -16%;
  transform: translateX(-50%);
  z-index: 12;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 128px;
  pointer-events: none;
}
.dragon-boss-name {
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(24, 10, 8, 0.9);
  border: 1px solid rgba(255, 148, 66, 0.78);
  color: #ffe3b0;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.05em;
  white-space: nowrap;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.65);
}
.dragon-boss-hp {
  width: 124px;
  height: 6px;
  border-radius: 999px;
  background: rgba(20, 8, 8, 0.88);
  border: 1px solid rgba(255, 132, 62, 0.6);
  overflow: hidden;
  display: block;
}
.dragon-boss-hp i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #b81d18, #ff6224, #ffba42);
  transition: width 0.25s ease;
}

/* ======================== 陣亡／倒地單位殘留樣式（所有單位死亡後身體留在原格不消失，不擋點擊與移動） ======================== */
.corpse-skin,
.token-rig.is-corpse,
.token.is-corpse {
  pointer-events: none !important;
}
.token-rig.is-corpse {
  z-index: 1;
  transform: translate(var(--corpse-ox, 0px), var(--corpse-oy, 0px));
}
.corpse-skin.under-living {
  opacity: 0.4;
}
/* 救治模式（復活／治療／ally_or_downed）：只有這時屍體才升到可點擊層並亮綠框，其餘時候一律不擋選格 */
.corpse-skin.healable .token-rig.is-corpse {
  pointer-events: auto !important;
  cursor: pointer;
  z-index: 4;
}
.corpse-skin.healable .token-rig.is-corpse .token {
  outline: 2px solid rgba(124, 235, 140, 0.92);
  outline-offset: 2px;
  border-radius: 7px;
  filter: drop-shadow(0 0 8px rgba(124, 235, 140, 0.65));
  animation: corpse-heal-pulse 1.5s ease-in-out infinite;
}
.corpse-skin.healable .token-rig.is-corpse .t-name.corpse-name {
  color: #b7f5c2;
  border-color: rgba(124, 235, 140, 0.55);
}
@keyframes corpse-heal-pulse {
  0%, 100% { opacity: 0.85; }
  50% { opacity: 1; }
}
.token.is-corpse.char-battler::before {
  opacity: 0.35;
  filter: saturate(0.25);
}
.token.is-corpse .pc-pixel,
.token.is-corpse .corpse-sprite,
.pseudo-3d .token-rig.is-corpse .pc-pixel,
.upright-skin .token-rig.is-corpse .pc-pixel {
  animation: none !important;
  filter: saturate(0.72) brightness(0.86) drop-shadow(0 2px 3px rgba(0, 0, 0, 0.72));
  transform: translateY(8px);
}
.token.is-corpse:not(.char-battler):not(.giant-dragon-token),
.pseudo-3d .token-rig.is-corpse:not(.char-battler):not(.giant-dragon-rig) .token,
.upright-skin .token-rig.is-corpse:not(.char-battler):not(.giant-dragon-rig) .token {
  filter: grayscale(0.72) brightness(0.68);
  opacity: 0.6;
  transform: translateY(16%) scale(0.86, 0.62) rotate(-9deg);
  border-color: rgba(168, 128, 120, 0.45) !important;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.55) !important;
}
.token.is-corpse .t-name.corpse-name,
.pseudo-3d .token-rig.is-corpse .t-name.corpse-name,
.upright-skin .token-rig.is-corpse .t-name.corpse-name {
  top: auto;
  bottom: -6px;
  background: rgba(14, 12, 12, 0.72);
  border-color: rgba(165, 148, 140, 0.42);
  color: #bfb5ae;
  opacity: 0.85;
}

@media (prefers-reduced-motion: reduce) {
  .token.char-battler .pc-pixel,
  .upright-skin .token-rig.char-battler.active .token-base { animation: none; }
}
:global(html[data-fx='lite']) .token.char-battler .pc-pixel,
:global(html[data-fx='lite']) .upright-skin .token-rig.char-battler.active .token-base { animation: none; }
</style>

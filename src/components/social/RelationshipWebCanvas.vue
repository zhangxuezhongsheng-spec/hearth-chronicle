<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  BOND_TYPE_META,
  solidityTier,
  type BondSolidityTier,
  type BondType,
  type BondTypeMeta,
  type RelationshipBondState,
} from '@/engine/bondWeb'
import {
  playBondHover,
  playBondSelect,
  playBondSever,
  playBondTransitionChime,
} from '@/fx/bondWebSfx'
import { useSettings } from '@/stores/settings'

export type BondWebGroup =
  | 'all'
  | 'intimate'
  | 'comrade'
  | 'noble'
  | 'commerce'
  | 'hostile'
  | 'transitioning'

export interface WebNodeInput {
  id: string
  name: string
  title: string
  where: string
  avatarUrl?: string
  initial: string
  bond: RelationshipBondState
  inParty: boolean
  isNoble?: boolean
  nobleLabel?: string
  hasAiSuggestion?: boolean
  memoryCount: number
  indelibleCount: number
}

export interface WebPeerEdgeInput {
  from: string
  to: string
  label: string
}

const props = withDefaults(
  defineProps<{
    pcName: string
    pcAvatarUrl?: string
    nodes: WebNodeInput[]
    peerEdges: WebPeerEdgeInput[]
    selectedId: string | null
    activeGroup: BondWebGroup
    showPeerEdges?: boolean
  }>(),
  {
    showPeerEdges: true,
  },
)

const emit = defineEmits<{
  select: [id: string | null]
  doubleClickNode: [id: string]
}>()

const settings = useSettings()
const fxEnabled = computed(() => {
  try {
    return settings.effectsLevel() !== 'off'
  } catch {
    return true
  }
})
const fxFull = computed(() => {
  try {
    return settings.effectsLevel() === 'full'
  } catch {
    return true
  }
})

// ---- 唯一 SVG defs 前綴（避免多實例 ID 衝突） ----
const uid = `bweb-${Math.random().toString(36).slice(2, 8)}`

function hashStr(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function hash01(seed: string): number {
  return (hashStr(seed) % 10000) / 10000
}

function safeId(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9_-]/g, '_')
  return `${clean}_${hashStr(raw).toString(36)}`
}

// ---- 同圈同類聚合排序（14 種關係完整涵蓋） ----
const CLUSTER_ORDER: Record<BondType, number> = {
  spouse: 1,
  kin: 2,
  lover: 3,
  confidant: 4,
  benefactor: 5,
  friend: 9,
  comrade: 10,
  mentor: 11,
  patron: 12,
  business: 13,
  household: 14,
  acquaintance: 20,
  rival: 21,
  enemy: 22,
}

type EdgeStyleKind = 'acquaintance' | 'romantic' | 'textured' | 'hostile' | 'standard'

function edgeStyleKindOf(type: BondType): EdgeStyleKind {
  if (type === 'lover' || type === 'spouse' || type === 'kin') return 'romantic'
  if (type === 'rival' || type === 'enemy') return 'hostile'
  if (type === 'comrade' || type === 'patron' || type === 'benefactor') return 'textured'
  if (type === 'acquaintance') return 'acquaintance'
  return 'standard'
}

interface ParsedTransition {
  fromMeta: BondTypeMeta
  toMeta: BondTypeMeta
  pct: number
  awaitingCeremony: boolean
}

function parseTransition(bond: RelationshipBondState): ParsedTransition | null {
  const tr = bond.transition
  if (!tr) return null
  const fromMeta = BOND_TYPE_META[tr.from] ?? BOND_TYPE_META[bond.type] ?? BOND_TYPE_META.acquaintance
  const toMeta = BOND_TYPE_META[tr.to] ?? BOND_TYPE_META.acquaintance
  const awaitingCeremony = tr.awaitingCeremony === true
  const rawPct = tr.required > 0 ? Math.round((tr.progress / tr.required) * 100) : 0
  const pct = awaitingCeremony ? 100 : Math.max(0, Math.min(100, rawPct))
  return {
    fromMeta,
    toMeta,
    pct,
    awaitingCeremony,
  }
}

function matchesGroup(node: WebNodeInput, group: BondWebGroup): boolean {
  if (group === 'all') return true
  if (group === 'transitioning') return !!node.bond.transition
  const meta = BOND_TYPE_META[node.bond.type] ?? BOND_TYPE_META.acquaintance
  if (group === 'noble') return meta.group === 'noble' || !!node.isNoble
  return meta.group === group
}

// ---- 畫布視口尺寸、平移與縮放狀態 ----
const stageRef = ref<HTMLElement | null>(null)
const viewW = ref(920)
const viewH = ref(640)
const panX = ref(0)
const panY = ref(0)
const scale = ref(0.86)

const MIN_SCALE = 0.45
const MAX_SCALE = 2.2

// 二手人脈本地開關（預設同步 props.showPeerEdges）
const localShowPeerEdges = ref(props.showPeerEdges)
watch(
  () => props.showPeerEdges,
  (v) => {
    localShowPeerEdges.value = v
  },
)

// 節點自訂拖曳偏移（放開保留，點「整理星圖」彈性歸位）
const customOffsets = reactive<Record<string, { dx: number; dy: number }>>({})
const hasCustomOffsets = computed(() =>
  Object.values(customOffsets).some((o) => Math.abs(o.dx) > 0.5 || Math.abs(o.dy) > 0.5),
)

// 懸停與拖曳互動狀態
const hoveredNodeId = ref<string | null>(null)
const hoveredEdgeId = ref<string | null>(null)
const draggingNodeId = ref<string | null>(null)
const isPanning = ref(false)

const activeFocusId = computed(() => hoveredNodeId.value ?? hoveredEdgeId.value ?? props.selectedId)

// ---- 環帶極座標無重疊智慧佈局 ----
interface PlacedNode {
  node: WebNodeInput
  ring: 1 | 2 | 3
  baseX: number
  baseY: number
  x: number
  y: number
  angle: number
  radius: number
  nodeR: number
  meta: BondTypeMeta
  tier: BondSolidityTier
  cause: string
  innerView: string
  pastBondMetas: BondTypeMeta[]
  transition: ParsedTransition | null
  styleKind: EdgeStyleKind
  matched: boolean
}

const layoutData = computed(() => {
  const buckets: Record<1 | 2 | 3, WebNodeInput[]> = { 1: [], 2: [], 3: [] }
  for (const node of props.nodes) {
    const ring = (BOND_TYPE_META[node.bond.type] ?? BOND_TYPE_META.acquaintance).ring
    buckets[ring].push(node)
  }

  const sortBucket = (list: WebNodeInput[]) =>
    [...list].sort((a, b) => {
      const ca = CLUSTER_ORDER[a.bond.type]
      const cb = CLUSTER_ORDER[b.bond.type]
      if (ca !== cb) return ca - cb
      if (a.bond.solidity !== b.bond.solidity) return b.bond.solidity - a.bond.solidity
      return a.id.localeCompare(b.id)
    })

  const r1Nodes = sortBucket(buckets[1])
  const r2Nodes = sortBucket(buckets[2])
  const r3Nodes = sortBucket(buckets[3])

  // 依據每圈人數動態計算軌道半徑，防止節點與成因銘牌擠撞
  const ring1R = Math.max(182, r1Nodes.length > 6 ? 182 + (r1Nodes.length - 6) * 14 : 182)
  const ring2R = Math.max(ring1R + 154, 338, r2Nodes.length > 10 ? 338 + (r2Nodes.length - 10) * 11 : 338)
  const ring3R = Math.max(ring2R + 158, 496, r3Nodes.length > 12 ? 496 + (r3Nodes.length - 12) * 10 : 496)

  const ringRadii: Record<1 | 2 | 3, number> = { 1: ring1R, 2: ring2R, 3: ring3R }
  const startAngles: Record<1 | 2 | 3, number> = {
    1: -Math.PI / 2,
    2: -Math.PI / 2 + Math.PI / 7,
    3: -Math.PI / 2 - Math.PI / 11,
  }
  const staggerThresholds: Record<1 | 2 | 3, number> = { 1: 7, 2: 9, 3: 11 }
  const staggerDeltas: Record<1 | 2 | 3, number> = { 1: 30, 2: 38, 3: 42 }
  const nodeRadii: Record<1 | 2 | 3, number> = { 1: 28, 2: 24, 3: 22 }

  const rawPoints: Array<{
    node: WebNodeInput
    ring: 1 | 2 | 3
    x: number
    y: number
    angle: number
    radius: number
    nodeR: number
  }> = []

  const placeRing = (ring: 1 | 2 | 3, list: WebNodeInput[]) => {
    const n = list.length
    if (n === 0) return
    const baseR = ringRadii[ring]
    const dual = n > staggerThresholds[ring]
    const stagger = staggerDeltas[ring]
    const phase = startAngles[ring]

    for (let i = 0; i < n; i++) {
      const node = list[i]
      if (!node) continue
      const angle =
        n === 1
          ? phase + (ring === 2 ? 0.45 : ring === 3 ? -0.55 : 0)
          : phase + (i / n) * Math.PI * 2
      const jitterR = (hash01(`${node.id}-r`) - 0.5) * 18
      const subRingShift = dual ? (i % 2 === 0 ? -stagger : stagger) : 0
      const radius = Math.max(122, baseR + subRingShift + jitterR)
      rawPoints.push({
        node,
        ring,
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        angle,
        radius,
        nodeR: nodeRadii[ring],
      })
    }
  }

  placeRing(1, r1Nodes)
  placeRing(2, r2Nodes)
  placeRing(3, r3Nodes)

  // 輕量柔彈碰撞微調（3 輪排斥，確保節點與銘牌絕不互相壓疊）
  const minDist = 104
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < rawPoints.length; i++) {
      const a = rawPoints[i]
      if (!a) continue
      for (let j = i + 1; j < rawPoints.length; j++) {
        const b = rawPoints[j]
        if (!b) continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy)
        if (d > 0.01 && d < minDist) {
          const push = (minDist - d) * 0.45
          const ux = dx / d
          const uy = dy / d
          a.x -= ux * push
          a.y -= uy * push
          b.x += ux * push
          b.y += uy * push
        }
      }
    }
  }

  const placed: PlacedNode[] = rawPoints.map((p) => {
    const off = customOffsets[p.node.id]
    const x = p.x + (off?.dx ?? 0)
    const y = p.y + (off?.dy ?? 0)
    const meta = BOND_TYPE_META[p.node.bond.type] ?? BOND_TYPE_META.acquaintance
    const tier = solidityTier(p.node.bond.solidity)
    const cause = (p.node.bond.causeTag ?? '').trim()
    const innerView = (p.node.bond.innerView ?? '').trim()
    const pastBondMetas = (p.node.bond.pastBonds ?? [])
      .filter((bt) => bt !== p.node.bond.type)
      .slice(-3)
      .map((bt) => BOND_TYPE_META[bt])
      .filter((m): m is NonNullable<typeof m> => !!m)
    const transition = parseTransition(p.node.bond)
    const styleKind = edgeStyleKindOf(p.node.bond.type)
    const matched = matchesGroup(p.node, props.activeGroup)
    return {
      node: p.node,
      ring: p.ring,
      baseX: p.x,
      baseY: p.y,
      x,
      y,
      angle: Math.atan2(y, x),
      radius: Math.hypot(x, y),
      nodeR: p.nodeR,
      meta,
      tier,
      cause,
      innerView,
      pastBondMetas,
      transition,
      styleKind,
      matched,
    }
  })

  return {
    ringRadii,
    outerEclipticR: ring3R + 68,
    placed,
  }
})

const placedById = computed(() => {
  const m = new Map<string, PlacedNode>()
  for (const p of layoutData.value.placed) m.set(p.node.id, p)
  return m
})

const spotlightStats = computed(() => {
  const total = layoutData.value.placed.length
  const matched = layoutData.value.placed.filter((p) => p.matched).length
  return { total, matched }
})

// ---- 背景星塵粒子（確定性分佈，絕不閃爍跳位） ----
const bgStars = computed(() => {
  const maxR = layoutData.value.outerEclipticR + 120
  const list: Array<{ x: number; y: number; r: number; opacity: number; delay: string }> = []
  for (let i = 0; i < 64; i++) {
    const ang = hash01(`star-a-${i}`) * Math.PI * 2
    const rad = 85 + Math.sqrt(hash01(`star-r-${i}`)) * maxR
    const r = 0.7 + hash01(`star-s-${i}`) * 1.65
    const opacity = 0.16 + hash01(`star-o-${i}`) * 0.42
    const delay = `${(hash01(`star-d-${i}`) * 4.5).toFixed(2)}s`
    list.push({
      x: Math.cos(ang) * rad,
      y: Math.sin(ang) * rad,
      r,
      opacity,
      delay,
    })
  }
  return list
})

// ---- 外圈羅盤刻度（每 5° 細刻、每 15° 中刻、每 45° 菱形金標） ----
const eclipticTicks = computed(() => {
  const R = layoutData.value.outerEclipticR
  const ticks: Array<{
    x1: number
    y1: number
    x2: number
    y2: number
    major: boolean
    cardinal: boolean
  }> = []
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180
    const cardinal = deg % 45 === 0
    const major = deg % 15 === 0
    const inner = cardinal ? R - 13 : major ? R - 8 : R - 4
    const outer = cardinal ? R + 5 : R
    ticks.push({
      x1: Math.cos(rad) * inner,
      y1: Math.sin(rad) * inner,
      x2: Math.cos(rad) * outer,
      y2: Math.sin(rad) * outer,
      major,
      cardinal,
    })
  }
  return ticks
})

// ---- 曲線演算法：二次貝茲、雙股銘刻、血紅鋸齒裂紋 ----
const PC_RADIUS = 40

interface Point {
  x: number
  y: number
}

function quadPoint(p0: Point, c: Point, p1: Point, t: number): Point {
  const mt = 1 - t
  return {
    x: mt * mt * p0.x + 2 * mt * t * c.x + t * t * p1.x,
    y: mt * mt * p0.y + 2 * mt * t * c.y + t * t * p1.y,
  }
}

function quadTangent(p0: Point, c: Point, p1: Point, t: number): Point {
  const tx = 2 * (1 - t) * (c.x - p0.x) + 2 * t * (p1.x - c.x)
  const ty = 2 * (1 - t) * (c.y - p0.y) + 2 * t * (p1.y - c.y)
  const len = Math.hypot(tx, ty) || 1
  return { x: tx / len, y: ty / len }
}

/** 仇敵／嫌隙專用：演算法生成血紅鋸齒裂紋折線與微碎裂側棘 */
function buildJaggedCrackPath(
  p0: Point,
  c: Point,
  p1: Point,
  seed: string,
): { main: string; splinters: string[] } {
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y)
  const steps = Math.max(8, Math.min(24, Math.round(dist / 19)))
  const pts: Point[] = [p0]
  const splinters: string[] = []

  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const base = quadPoint(p0, c, p1, t)
    const tang = quadTangent(p0, c, p1, t)
    const nx = -tang.y
    const ny = tang.x
    const envelope = Math.sin(Math.PI * t)
    const sign = i % 2 === 0 ? 1 : -1
    const amp = (4.2 + hash01(`${seed}-jag-${i}`) * 6.4) * (0.35 + 0.65 * envelope)
    const vx = base.x + nx * sign * amp
    const vy = base.y + ny * sign * amp
    pts.push({ x: vx, y: vy })

    if ((i === Math.floor(steps * 0.36) || i === Math.floor(steps * 0.66)) && dist > 130) {
      const bLen = 8 + hash01(`${seed}-sp-${i}`) * 7
      const bx = vx + (nx * sign * 0.8 + tang.x * 0.45) * bLen
      const by = vy + (ny * sign * 0.8 + tang.y * 0.45) * bLen
      splinters.push(`M ${vx.toFixed(1)} ${vy.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`)
    }
  }
  pts.push(p1)

  const main = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')
  return { main, splinters }
}

/** 估算中英混排銘牌膠囊寬度 */
function estimateTextWidth(text: string, fontSize: number): number {
  let w = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code > 0x1f000) {
      w += fontSize * 1.24
    } else if (code >= 0x2e80) {
      w += fontSize * 1.02
    } else if (ch === '·' || ch === ' ' || ch === '!' || ch === '！') {
      w += fontSize * 0.48
    } else {
      w += fontSize * 0.62
    }
  }
  return w
}

function truncateText(text: string, maxChars: number): string {
  const chars = [...text]
  if (chars.length <= maxChars) return text
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`
}

interface ComputedBondEdge {
  id: string
  placed: PlacedNode
  start: Point
  ctrl: Point
  end: Point
  path: string
  strandA: string
  strandB: string
  jaggedMain: string
  jaggedSplinters: string[]
  mid: Point
  quarter1: Point
  quarter3: Point
  gradId: string
  color: string
  glowColor: string
  toColor: string
  strokeWidth: number
  hasGlow: boolean
  isDoubleStrand: boolean
  isCompactPill: boolean
  pillText: string
  pillWidth: number
  pillHeight: number
  isCeremony: boolean
  transitionPct: number | null
  isFocused: boolean
  isDimmed: boolean
}

const computedEdges = computed<ComputedBondEdge[]>(() => {
  const manyNodes = layoutData.value.placed.length > 12
  const zoomedIn = scale.value >= 1.15
  const focusId = activeFocusId.value

  return layoutData.value.placed.map((placed, idx) => {
    const { node, x, y, nodeR, meta, tier, cause, transition, styleKind, matched } = placed
    const dist = Math.hypot(x, y) || 1
    const ux = x / dist
    const uy = y / dist
    const nx = -uy
    const ny = ux

    const startR = Math.min(PC_RADIUS + 3, dist * 0.35)
    const endR = Math.min(nodeR + 4, dist * 0.35)
    const start: Point = { x: ux * startR, y: uy * startR }
    const end: Point = { x: x - ux * endR, y: y - uy * endR }

    // 優雅天體弧度偏移
    const curveSign = hash01(`${node.id}-cs`) > 0.5 ? 1 : -1
    const curveMag = Math.max(20, Math.min(64, dist * (0.11 + hash01(`${node.id}-cm`) * 0.05)))
    const ctrl: Point = {
      x: (start.x + end.x) / 2 + nx * curveSign * curveMag,
      y: (start.y + end.y) / 2 + ny * curveSign * curveMag,
    }
    const path = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`

    const strokeWidth = Math.max(1.4, Math.min(5.8, tier.strokeWidth))
    // 堅硬程度 >= 85：雙股金絲銘刻紋；>= 65 自動加外層柔和光暈
    const isDoubleStrand = node.bond.solidity >= 85 && styleKind !== 'hostile'
    const hasGlow = node.bond.solidity >= 65 || styleKind === 'romantic' || meta.lineStyle === 'glow' || !!transition
    let strandA = ''
    let strandB = ''
    if (isDoubleStrand) {
      const off = Math.max(2.1, strokeWidth * 0.42)
      const sA = { x: start.x + nx * off, y: start.y + ny * off }
      const cA = { x: ctrl.x + nx * off * 1.15, y: ctrl.y + ny * off * 1.15 }
      const eA = { x: end.x + nx * off, y: end.y + ny * off }
      const sB = { x: start.x - nx * off, y: start.y - ny * off }
      const cB = { x: ctrl.x - nx * off * 1.15, y: ctrl.y - ny * off * 1.15 }
      const eB = { x: end.x - nx * off, y: end.y - ny * off }
      strandA = `M ${sA.x.toFixed(1)} ${sA.y.toFixed(1)} Q ${cA.x.toFixed(1)} ${cA.y.toFixed(1)} ${eA.x.toFixed(1)} ${eA.y.toFixed(1)}`
      strandB = `M ${sB.x.toFixed(1)} ${sB.y.toFixed(1)} Q ${cB.x.toFixed(1)} ${cB.y.toFixed(1)} ${eB.x.toFixed(1)} ${eB.y.toFixed(1)}`
    }

    // 敵對／嫌隙：血紅鋸齒裂紋折線
    let jaggedMain = ''
    let jaggedSplinters: string[] = []
    if (styleKind === 'hostile') {
      const jag = buildJaggedCrackPath(start, ctrl, end, node.id)
      jaggedMain = jag.main
      jaggedSplinters = jag.splinters
    }

    // 銘牌中點（依圈層微錯 t 值降低相鄰膠囊碰撞）
    const midT =
      placed.ring === 1 ? 0.54 : placed.ring === 2 ? (idx % 2 === 0 ? 0.58 : 0.48) : idx % 2 === 0 ? 0.62 : 0.52
    const mid = quadPoint(start, ctrl, end, midT)
    const quarter1 = quadPoint(start, ctrl, end, 0.28)
    const quarter3 = quadPoint(start, ctrl, end, 0.76)

    const isSelected = props.selectedId === node.id
    const isHovered = hoveredNodeId.value === node.id || hoveredEdgeId.value === node.id
    const isFocused = isSelected || isHovered
    const isDimmed =
      !matched || (focusId !== null && focusId !== node.id && !isConnectedPeer(focusId, node.id))

    const isCeremony = !!transition?.awaitingCeremony
    const showFullPill = isFocused || !!transition || placed.ring === 1 || !manyNodes || zoomedIn
    const isCompactPill = !showFullPill

    let pillText = ''
    if (isCeremony) {
      pillText = '🌙 長休定情！'
    } else if (transition) {
      const fromText = isFocused ? transition.fromMeta.label : transition.fromMeta.shortLabel
      const toText = isFocused ? transition.toMeta.label : transition.toMeta.shortLabel
      pillText = `🔄 ${fromText}→${toText} · ${transition.pct}% 🔒`
    } else if (showFullPill && cause) {
      const maxLen = isFocused ? 18 : 11
      pillText = `${meta.icon} ${meta.label} · ${truncateText(cause, maxLen)}`
    } else {
      pillText = `${meta.icon} ${manyNodes && !isFocused ? meta.shortLabel : meta.label}`
    }

    const fontSize = isFocused || isCeremony ? 11.4 : 10.5
    const pillHeight = transition && !isCeremony ? 25 : isCeremony ? 24 : 21
    const pillWidth = Math.max(58, Math.ceil(estimateTextWidth(pillText, fontSize) + 18))

    return {
      id: node.id,
      placed,
      start,
      ctrl,
      end,
      path,
      strandA,
      strandB,
      jaggedMain,
      jaggedSplinters,
      mid,
      quarter1,
      quarter3,
      gradId: `${uid}-tr-${safeId(node.id)}`,
      color: meta.color,
      glowColor: meta.glowColor,
      toColor: transition?.toMeta.color ?? meta.color,
      strokeWidth,
      hasGlow,
      isDoubleStrand,
      isCompactPill,
      pillText,
      pillWidth,
      pillHeight,
      isCeremony,
      transitionPct: transition ? transition.pct : null,
      isFocused,
      isDimmed,
    }
  })
})

// ---- NPC 二手人脈鄰接表與古銅弧線 ----
const peerAdjacency = computed(() => {
  const map = new Map<string, Set<string>>()
  for (const e of props.peerEdges) {
    if (e.from === e.to) continue
    let s1 = map.get(e.from)
    if (!s1) {
      s1 = new Set()
      map.set(e.from, s1)
    }
    s1.add(e.to)
    let s2 = map.get(e.to)
    if (!s2) {
      s2 = new Set()
      map.set(e.to, s2)
    }
    s2.add(e.from)
  }
  return map
})

function isConnectedPeer(focusId: string, candidateId: string): boolean {
  if (!localShowPeerEdges.value) return false
  return peerAdjacency.value.get(focusId)?.has(candidateId) ?? false
}

interface ComputedPeerEdge {
  key: string
  from: string
  to: string
  label: string
  path: string
  mid: Point
  pillWidth: number
  highlighted: boolean
  dimmed: boolean
}

const computedPeerEdges = computed<ComputedPeerEdge[]>(() => {
  if (!localShowPeerEdges.value) return []
  const byId = placedById.value
  const focusId = activeFocusId.value
  const seen = new Set<string>()
  const out: ComputedPeerEdge[] = []

  for (let i = 0; i < props.peerEdges.length; i++) {
    const e = props.peerEdges[i]
    if (!e || e.from === e.to) continue
    const a = byId.get(e.from)
    const b = byId.get(e.to)
    if (!a || !b) continue

    const pairKey = a.node.id < b.node.id ? `${a.node.id}::${b.node.id}` : `${b.node.id}::${a.node.id}`
    if (seen.has(pairKey)) continue
    seen.add(pairKey)

    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.hypot(dx, dy) || 1
    const mLen = Math.hypot(mx, my)
    const bow = Math.min(72, Math.max(24, dist * 0.22))
    // 兩節點關於原點對稱時，中點落在 (0,0) 會穿過主角中央徽章；改沿邊法向量彎曲以避開中心遮擋
    const ctrl: Point = mLen < 12
      ? { x: mx + (-dy / dist) * Math.max(bow, 68), y: my + (dx / dist) * Math.max(bow, 68) }
      : { x: mx + (mx / mLen) * bow, y: my + (my / mLen) * bow }
    const p0: Point = { x: a.x, y: a.y }
    const p1: Point = { x: b.x, y: b.y }
    const path = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
    const mid = quadPoint(p0, ctrl, p1, 0.5)

    const highlighted = focusId !== null && (focusId === a.node.id || focusId === b.node.id)
    const dimmed =
      (focusId !== null && !highlighted) ||
      (props.activeGroup !== 'all' && !a.matched && !b.matched)

    const shortLabel = truncateText(e.label || '相識', 12)
    const pillWidth = Math.max(42, Math.ceil(estimateTextWidth(shortLabel, 10) + 14))

    out.push({
      key: `${pairKey}-${i}`,
      from: a.node.id,
      to: b.node.id,
      label: shortLabel,
      path,
      mid,
      pillWidth,
      highlighted,
      dimmed,
    })
  }
  return out
})

// 焦點與選中的元素置頂繪製，永不被遮擋
const orderedEdges = computed(() =>
  [...computedEdges.value].sort((a, b) => Number(a.isFocused) - Number(b.isFocused)),
)

const orderedNodes = computed(() =>
  [...layoutData.value.placed].sort((a, b) => {
    const fa =
      a.node.id === draggingNodeId.value
        ? 3
        : a.node.id === hoveredNodeId.value
          ? 2
          : a.node.id === props.selectedId
            ? 1
            : 0
    const fb =
      b.node.id === draggingNodeId.value
        ? 3
        : b.node.id === hoveredNodeId.value
          ? 2
          : b.node.id === props.selectedId
            ? 1
            : 0
    return fa - fb
  }),
)

const inspectorItem = computed(() => {
  const id = hoveredNodeId.value ?? hoveredEdgeId.value ?? props.selectedId
  if (!id) return null
  return placedById.value.get(id) ?? null
})

// ---- 立體聲聲像定位與音效派發 ----
function panForWorldX(worldX: number): number {
  const screenX = viewW.value / 2 + panX.value + worldX * scale.value
  const norm = (screenX / Math.max(1, viewW.value)) * 2 - 1
  return Math.max(-0.62, Math.min(0.62, norm * 0.65))
}

function playSelectSoundFor(placed: PlacedNode): void {
  const pan = panForWorldX(placed.x)
  if (placed.transition) {
    playBondTransitionChime(pan)
  } else if (placed.styleKind === 'hostile') {
    playBondSever(pan)
  } else {
    playBondSelect(pan)
  }
}

// ---- 鏡頭平滑動畫與「整理星圖」柔彈復原 ----
let cameraAnimRaf: number | null = null
let resetOffsetsRaf: number | null = null

function cancelCameraAnim(): void {
  if (cameraAnimRaf !== null) {
    cancelAnimationFrame(cameraAnimRaf)
    cameraAnimRaf = null
  }
}

function animateCameraTo(targetPanX: number, targetPanY: number, targetScale: number, dur = 360): void {
  cancelCameraAnim()
  const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale))
  if (!fxEnabled.value || dur <= 0) {
    panX.value = targetPanX
    panY.value = targetPanY
    scale.value = clampedScale
    return
  }
  const sPanX = panX.value
  const sPanY = panY.value
  const sScale = scale.value
  const t0 = performance.now()

  const step = (now: number) => {
    const raw = Math.min(1, (now - t0) / dur)
    const ease = 1 - Math.pow(1 - raw, 3)
    panX.value = sPanX + (targetPanX - sPanX) * ease
    panY.value = sPanY + (targetPanY - sPanY) * ease
    scale.value = sScale + (clampedScale - sScale) * ease
    if (raw < 1) {
      cameraAnimRaf = requestAnimationFrame(step)
    } else {
      cameraAnimRaf = null
    }
  }
  cameraAnimRaf = requestAnimationFrame(step)
}

function fitView(animate = true): void {
  const placed = layoutData.value.placed
  let minX = -220
  let maxX = 220
  let minY = -220
  let maxY = 220

  for (const p of placed) {
    const pad = p.nodeR + 82
    if (p.x - pad < minX) minX = p.x - pad
    if (p.x + pad > maxX) maxX = p.x + pad
    if (p.y - pad < minY) minY = p.y - pad
    if (p.y + pad > maxY) maxY = p.y + pad
  }

  const boxW = Math.max(440, maxX - minX)
  const boxH = Math.max(440, maxY - minY)
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2

  const fitScale = Math.max(
    MIN_SCALE,
    Math.min(1.12, Math.min((viewW.value - 36) / boxW, (viewH.value - 44) / boxH)),
  )
  animateCameraTo(-cx * fitScale, -cy * fitScale, fitScale, animate ? 380 : 0)
}

function zoomAroundCenter(factor: number): void {
  const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale.value * factor))
  const ratio = nextScale / scale.value
  animateCameraTo(panX.value * ratio, panY.value * ratio, nextScale, 200)
}

function resetStarChart(): void {
  if (resetOffsetsRaf !== null) {
    cancelAnimationFrame(resetOffsetsRaf)
    resetOffsetsRaf = null
  }
  playBondSelect(0)

  const entries = Object.entries(customOffsets).filter(
    ([, off]) => Math.abs(off.dx) > 0.5 || Math.abs(off.dy) > 0.5,
  )

  if (entries.length === 0 || !fxEnabled.value) {
    for (const key of Object.keys(customOffsets)) delete customOffsets[key]
    fitView(true)
    return
  }

  const snapshot = entries.map(([id, off]) => ({ id, dx: off.dx, dy: off.dy }))
  const t0 = performance.now()
  const dur = 460

  const step = (now: number) => {
    const raw = Math.min(1, (now - t0) / dur)
    const ease = 1 - Math.pow(1 - raw, 3) * Math.cos(raw * Math.PI * 0.45)
    const remain = 1 - ease
    for (const s of snapshot) {
      customOffsets[s.id] = { dx: s.dx * remain, dy: s.dy * remain }
    }
    if (raw < 1) {
      resetOffsetsRaf = requestAnimationFrame(step)
    } else {
      for (const s of snapshot) delete customOffsets[s.id]
      resetOffsetsRaf = null
      fitView(true)
    }
  }
  resetOffsetsRaf = requestAnimationFrame(step)
}

watch(
  () => props.selectedId,
  (id) => {
    if (!id) return
    const p = placedById.value.get(id)
    if (!p) return
    const sx = viewW.value / 2 + panX.value + p.x * scale.value
    const sy = viewH.value / 2 + panY.value + p.y * scale.value
    const margin = 68
    if (sx < margin || sx > viewW.value - margin || sy < margin || sy > viewH.value - margin) {
      animateCameraTo(-p.x * scale.value, -p.y * scale.value, scale.value, 360)
    }
  },
)

watch(
  () => props.nodes.length,
  (nextLen, prevLen) => {
    if ((prevLen === 0 && nextLen > 0) || Math.abs(nextLen - prevLen) >= 5) {
      void nextTick(() => fitView(true))
    }
  },
)

// ---- 指標互動：空白平移、雙指縮放、單節點拖曳微調、滾輪游標定點縮放 ----
const activePointers = new Map<number, Point>()
let pinchStartDist = 0
let pinchStartScale = 1
let pinchMidWorld: Point = { x: 0, y: 0 }

let panPointerId: number | null = null
let panStartClient: Point = { x: 0, y: 0 }
let panOrigin: Point = { x: 0, y: 0 }
let panMoved = false

let dragPointerId: number | null = null
let dragNodeId: string | null = null
let dragStartClient: Point = { x: 0, y: 0 }
let dragStartOffset: Point = { x: 0, y: 0 }
let dragMoved = false

function onWheel(e: WheelEvent): void {
  e.preventDefault()
  cancelCameraAnim()
  const rect = stageRef.value?.getBoundingClientRect()
  if (!rect) return
  const cx = e.clientX - rect.left
  const cy = e.clientY - rect.top
  const factor = Math.exp(-e.deltaY * 0.00135)
  const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale.value * factor))
  if (Math.abs(nextScale - scale.value) < 0.0001) return

  const wx = (cx - viewW.value / 2 - panX.value) / scale.value
  const wy = (cy - viewH.value / 2 - panY.value) / scale.value
  scale.value = nextScale
  panX.value = cx - viewW.value / 2 - wx * nextScale
  panY.value = cy - viewH.value / 2 - wy * nextScale
}

function onStagePointerDown(e: PointerEvent): void {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  cancelCameraAnim()
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()]
    const pA = pts[0]
    const pB = pts[1]
    if (pA && pB) {
      pinchStartDist = Math.max(10, Math.hypot(pB.x - pA.x, pB.y - pA.y))
      pinchStartScale = scale.value
      const rect = stageRef.value?.getBoundingClientRect()
      if (rect) {
        const midX = (pA.x + pB.x) / 2 - rect.left
        const midY = (pA.y + pB.y) / 2 - rect.top
        pinchMidWorld = {
          x: (midX - viewW.value / 2 - panX.value) / scale.value,
          y: (midY - viewH.value / 2 - panY.value) / scale.value,
        }
      }
    }
    panPointerId = null
    isPanning.value = false
    return
  }

  if (dragPointerId !== null) return

  panPointerId = e.pointerId
  panStartClient = { x: e.clientX, y: e.clientY }
  panOrigin = { x: panX.value, y: panY.value }
  panMoved = false
  isPanning.value = true
  try {
    ;(e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId)
  } catch {
    // 忽略不支援捕獲的合成事件
  }
}

function onNodePointerDown(e: PointerEvent, placed: PlacedNode): void {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  e.stopPropagation()
  cancelCameraAnim()
  if (resetOffsetsRaf !== null) {
    cancelAnimationFrame(resetOffsetsRaf)
    resetOffsetsRaf = null
  }
  dragPointerId = e.pointerId
  dragNodeId = placed.node.id
  dragStartClient = { x: e.clientX, y: e.clientY }
  const cur = customOffsets[placed.node.id]
  dragStartOffset = { x: cur?.dx ?? 0, y: cur?.dy ?? 0 }
  dragMoved = false
  try {
    // 綁定捕獲在穩定的舞台容器上，避免拖曳觸發 orderedNodes DOM 重排時失去 pointer capture 造成節點黏在游標上
    stageRef.value?.setPointerCapture?.(e.pointerId)
  } catch {
    // 靜默略過
  }
}

function onStagePointerMove(e: PointerEvent): void {
  // 滑鼠按鍵已在視窗外放開時自動收尾拖曳／平移狀態
  if (e.pointerType === 'mouse' && e.buttons === 0 && (dragPointerId !== null || panPointerId !== null)) {
    onStagePointerUp(e)
    return
  }
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()]
    const pA = pts[0]
    const pB = pts[1]
    const rect = stageRef.value?.getBoundingClientRect()
    if (pA && pB && rect && pinchStartDist > 0) {
      const dist = Math.hypot(pB.x - pA.x, pB.y - pA.y)
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, pinchStartScale * (dist / pinchStartDist)))
      const midX = (pA.x + pB.x) / 2 - rect.left
      const midY = (pA.y + pB.y) / 2 - rect.top
      scale.value = nextScale
      panX.value = midX - viewW.value / 2 - pinchMidWorld.x * nextScale
      panY.value = midY - viewH.value / 2 - pinchMidWorld.y * nextScale
    }
    return
  }

  if (dragPointerId === e.pointerId && dragNodeId) {
    const dxScreen = e.clientX - dragStartClient.x
    const dyScreen = e.clientY - dragStartClient.y
    if (!dragMoved && Math.hypot(dxScreen, dyScreen) >= 5) {
      dragMoved = true
      draggingNodeId.value = dragNodeId
    }
    if (dragMoved) {
      customOffsets[dragNodeId] = {
        dx: dragStartOffset.x + dxScreen / scale.value,
        dy: dragStartOffset.y + dyScreen / scale.value,
      }
    }
    return
  }

  if (panPointerId === e.pointerId) {
    const dx = e.clientX - panStartClient.x
    const dy = e.clientY - panStartClient.y
    if (!panMoved && Math.hypot(dx, dy) >= 5) panMoved = true
    if (panMoved) {
      panX.value = panOrigin.x + dx
      panY.value = panOrigin.y + dy
    }
  }
}

function onStagePointerUp(e: PointerEvent): void {
  activePointers.delete(e.pointerId)

  if (dragPointerId === e.pointerId && dragNodeId) {
    const id = dragNodeId
    const wasDragged = dragMoved
    dragPointerId = null
    dragNodeId = null
    draggingNodeId.value = null
    dragMoved = false
    if (!wasDragged) {
      const placed = placedById.value.get(id)
      if (placed) playSelectSoundFor(placed)
      emit('select', id)
    }
    return
  }

  if (panPointerId === e.pointerId) {
    const wasMoved = panMoved
    panPointerId = null
    isPanning.value = false
    panMoved = false
    if (!wasMoved && props.selectedId !== null) {
      emit('select', null)
    }
  }
}

function onNodeDoubleClick(placed: PlacedNode): void {
  playSelectSoundFor(placed)
  emit('doubleClickNode', placed.node.id)
}

function onEdgeClick(edge: ComputedBondEdge): void {
  playSelectSoundFor(edge.placed)
  emit('select', edge.id)
}

function onNodeHover(placed: PlacedNode): void {
  if (draggingNodeId.value) return
  if (hoveredNodeId.value !== placed.node.id) {
    hoveredNodeId.value = placed.node.id
    playBondHover(panForWorldX(placed.x))
  }
}

function onNodeLeave(id: string): void {
  if (hoveredNodeId.value === id) hoveredNodeId.value = null
}

function onEdgeHover(edge: ComputedBondEdge): void {
  if (draggingNodeId.value) return
  if (hoveredEdgeId.value !== edge.id) {
    hoveredEdgeId.value = edge.id
    playBondHover(panForWorldX(edge.placed.x))
  }
}

function onEdgeLeave(id: string): void {
  if (hoveredEdgeId.value === id) hoveredEdgeId.value = null
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === '+' || e.key === '=') {
    e.preventDefault()
    zoomAroundCenter(1.18)
  } else if (e.key === '-' || e.key === '_') {
    e.preventDefault()
    zoomAroundCenter(1 / 1.18)
  } else if (e.key === '0') {
    e.preventDefault()
    fitView(true)
  } else if (e.key === 'Escape' && props.selectedId !== null) {
    e.preventDefault()
    emit('select', null)
  }
}

let resizeObs: ResizeObserver | null = null
let didInitialFit = false

onMounted(() => {
  const el = stageRef.value
  if (!el) return
  const syncSize = () => {
    const rect = el.getBoundingClientRect()
    if (rect.width > 40 && rect.height > 40) {
      viewW.value = Math.round(rect.width)
      viewH.value = Math.round(rect.height)
      if (!didInitialFit) {
        didInitialFit = true
        fitView(false)
      }
    }
  }
  syncSize()
  if (typeof ResizeObserver !== 'undefined') {
    resizeObs = new ResizeObserver(syncSize)
    resizeObs.observe(el)
  }
})

onBeforeUnmount(() => {
  resizeObs?.disconnect()
  cancelCameraAnim()
  if (resetOffsetsRaf !== null) cancelAnimationFrame(resetOffsetsRaf)
})

const zoomPct = computed(() => `${Math.round(scale.value * 100)}%`)
const pcInitial = computed(() => [...(props.pcName || '主')][0] ?? '主')
const ringLabelPaths = computed(() => {
  const r = layoutData.value.ringRadii
  return [
    { id: `${uid}-arc-1`, r: r[1] - 12, text: '✦  摯愛與生死  ✦' },
    { id: `${uid}-arc-2`, r: r[2] - 12, text: '✧  羈絆與同行  ✧' },
    { id: `${uid}-arc-3`, r: r[3] - 12, text: '·  萍水與敵意  ·' },
  ]
})
</script>

<template>
  <div
    ref="stageRef"
    class="bond-web-stage"
    :class="{ panning: isPanning, dragging: !!draggingNodeId, 'no-fx': !fxEnabled }"
    tabindex="0"
    role="region"
    aria-label="羊皮紙星軌人際關係網"
    @wheel="onWheel"
    @pointerdown="onStagePointerDown"
    @pointermove="onStagePointerMove"
    @pointerup="onStagePointerUp"
    @pointercancel="onStagePointerUp"
    @lostpointercapture="onStagePointerUp"
    @keydown="onKeyDown"
  >
    <!-- 古卷四角燙金紋飾 -->
    <span class="corner tl" aria-hidden="true" />
    <span class="corner tr" aria-hidden="true" />
    <span class="corner bl" aria-hidden="true" />
    <span class="corner br" aria-hidden="true" />

    <!-- 主互動 SVG 星盤 -->
    <svg
      class="bond-svg"
      :width="viewW"
      :height="viewH"
      :viewBox="`0 0 ${viewW} ${viewH}`"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <!-- 暖古卷星圖底色放射漸層 -->
        <radialGradient :id="`${uid}-bg-glow`" cx="50%" cy="48%" r="65%">
          <stop offset="0%" stop-color="#3b2a1b" stop-opacity="0.72" />
          <stop offset="46%" stop-color="#22170f" stop-opacity="0.88" />
          <stop offset="100%" stop-color="#120c08" stop-opacity="0.98" />
        </radialGradient>

        <!-- 中央主角鎏金光環漸層 -->
        <radialGradient :id="`${uid}-pc-aura`" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f3cf7a" stop-opacity="0.34" />
          <stop offset="55%" stop-color="#c9933c" stop-opacity="0.12" />
          <stop offset="100%" stop-color="#c9933c" stop-opacity="0" />
        </radialGradient>

        <linearGradient :id="`${uid}-gold-bezel`" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fae1a0" />
          <stop offset="48%" stop-color="#cf9b42" />
          <stop offset="100%" stop-color="#7c5620" />
        </linearGradient>

        <linearGradient :id="`${uid}-rose-gold`" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffd0dc" />
          <stop offset="50%" stop-color="#f46386" />
          <stop offset="100%" stop-color="#f2c46d" />
        </linearGradient>

        <!-- 柔光濾鏡（僅用於圓形徽章與流動星粒） -->
        <filter :id="`${uid}-soft-glow`" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <!-- 內／中／外三層星環頂部弧形文字路徑 -->
        <path
          v-for="arc in ringLabelPaths"
          :id="arc.id"
          :key="arc.id"
          :d="`M ${-arc.r} 0 A ${arc.r} ${arc.r} 0 0 1 ${arc.r} 0`"
        />

        <!-- 主角頭像圓形裁切 -->
        <clipPath :id="`${uid}-pc-clip`">
          <circle cx="0" cy="0" :r="PC_RADIUS - 4" />
        </clipPath>

        <!-- NPC 頭像圓形裁切 -->
        <clipPath
          v-for="p in layoutData.placed"
          :id="`${uid}-clip-${safeId(p.node.id)}`"
          :key="`clip-${p.node.id}`"
        >
          <circle cx="0" cy="0" :r="p.nodeR - 3" />
        </clipPath>

        <!-- 轉變鎖定連線：原色 → 目標色漸層 -->
        <linearGradient
          v-for="edge in computedEdges.filter((e) => e.transitionPct !== null)"
          :id="edge.gradId"
          :key="`grad-${edge.id}`"
          gradientUnits="userSpaceOnUse"
          :x1="edge.start.x"
          :y1="edge.start.y"
          :x2="edge.end.x"
          :y2="edge.end.y"
        >
          <stop offset="0%" :stop-color="edge.color" />
          <stop offset="52%" :stop-color="edge.isCeremony ? '#f5b3c4' : '#f2cf84'" />
          <stop offset="100%" :stop-color="edge.toColor" />
        </linearGradient>
      </defs>

      <!-- 全畫面暖羊皮星圖底層 -->
      <rect x="0" y="0" :width="viewW" :height="viewH" :fill="`url(#${uid}-bg-glow)`" />

      <!-- 世界座標變換群組（支援平移＋以游標為中心縮放） -->
      <g
        :transform="`translate(${(viewW / 2 + panX).toFixed(2)} ${(viewH / 2 + panY).toFixed(2)}) scale(${scale.toFixed(4)})`"
      >
        <!-- 層 1：星塵微光、羅盤底紋與三層星軌同心環 -->
        <g class="astrolabe-backdrop" pointer-events="none">
          <circle
            v-for="(st, i) in bgStars"
            :key="`st-${i}`"
            class="bg-star"
            :cx="st.x.toFixed(1)"
            :cy="st.y.toFixed(1)"
            :r="st.r.toFixed(2)"
            :fill="i % 5 === 0 ? '#f4d998' : '#cfb07a'"
            :opacity="st.opacity.toFixed(2)"
            :style="fxFull ? { animationDelay: st.delay } : undefined"
          />

          <!-- 八向古卷指南針羅盤底紋 -->
          <g class="compass-rose" opacity="0.24">
            <line
              v-for="deg in [0, 45, 90, 135]"
              :key="`axis-${deg}`"
              :x1="(-Math.cos((deg * Math.PI) / 180) * (layoutData.outerEclipticR + 14)).toFixed(1)"
              :y1="(-Math.sin((deg * Math.PI) / 180) * (layoutData.outerEclipticR + 14)).toFixed(1)"
              :x2="(Math.cos((deg * Math.PI) / 180) * (layoutData.outerEclipticR + 14)).toFixed(1)"
              :y2="(Math.sin((deg * Math.PI) / 180) * (layoutData.outerEclipticR + 14)).toFixed(1)"
              stroke="#c99a45"
              :stroke-width="deg % 90 === 0 ? 0.9 : 0.55"
              :stroke-dasharray="deg % 90 === 0 ? '4 7' : '2 9'"
            />
            <polygon
              points="0,-96 9,-16 96,0 9,16 0,96 -9,16 -96,0 -9,-16"
              fill="#d9a54a"
              fill-opacity="0.1"
              stroke="#d9a54a"
              stroke-opacity="0.45"
              stroke-width="0.9"
            />
            <polygon
              points="0,-64 11,-11 64,0 11,11 0,64 -11,11 -64,0 -11,-11"
              transform="rotate(45)"
              fill="#a87c38"
              fill-opacity="0.08"
              stroke="#c99a45"
              stroke-opacity="0.34"
              stroke-width="0.7"
            />
          </g>

          <!-- 三層星軌柔和環帶與鎏金軌道線 -->
          <circle
            cx="0"
            cy="0"
            :r="layoutData.ringRadii[1]"
            fill="#e8a484"
            fill-opacity="0.032"
            stroke="#e8b878"
            stroke-opacity="0.34"
            stroke-width="1.15"
            stroke-dasharray="6 5"
          />
          <circle
            cx="0"
            cy="0"
            :r="layoutData.ringRadii[2]"
            fill="none"
            stroke="#c99a45"
            stroke-opacity="0.26"
            stroke-width="1"
            stroke-dasharray="9 6"
          />
          <circle
            cx="0"
            cy="0"
            :r="layoutData.ringRadii[3]"
            fill="none"
            stroke="#a07b47"
            stroke-opacity="0.22"
            stroke-width="0.95"
            stroke-dasharray="3 7"
          />

          <!-- 最外圈星盤黃道刻度環 -->
          <circle
            cx="0"
            cy="0"
            :r="layoutData.outerEclipticR"
            fill="none"
            stroke="#b68a46"
            stroke-opacity="0.3"
            stroke-width="1.1"
          />
          <circle
            cx="0"
            cy="0"
            :r="layoutData.outerEclipticR - 14"
            fill="none"
            stroke="#8e6a35"
            stroke-opacity="0.18"
            stroke-width="0.7"
          />
          <line
            v-for="(tk, i) in eclipticTicks"
            :key="`tk-${i}`"
            :x1="tk.x1.toFixed(1)"
            :y1="tk.y1.toFixed(1)"
            :x2="tk.x2.toFixed(1)"
            :y2="tk.y2.toFixed(1)"
            :stroke="tk.cardinal ? '#e5bc6e' : '#b88d48'"
            :stroke-opacity="tk.cardinal ? 0.56 : tk.major ? 0.34 : 0.18"
            :stroke-width="tk.cardinal ? 1.4 : tk.major ? 1 : 0.7"
          />

          <!-- 內／中／外三層圈層燙金弧形題記 -->
          <text
            v-for="(arc, idx) in ringLabelPaths"
            :key="`lbl-${arc.id}`"
            class="ring-arc-label"
            :fill="idx === 0 ? '#f0c58c' : idx === 1 ? '#d2aa68' : '#a88c63'"
            :opacity="idx === 0 ? 0.68 : idx === 1 ? 0.54 : 0.44"
          >
            <textPath :href="`#${arc.id}`" startOffset="50%" text-anchor="middle">
              {{ arc.text }}
            </textPath>
          </text>
        </g>

        <!-- 層 2：NPC 之間的二手人脈弧線（懸停相關人物時高亮並浮現關係詞） -->
        <g v-if="localShowPeerEdges && computedPeerEdges.length > 0" class="peer-edges-layer">
          <g
            v-for="pe in computedPeerEdges"
            :key="pe.key"
            class="peer-edge-group"
            :class="{ highlighted: pe.highlighted, dimmed: pe.dimmed }"
          >
            <path
              v-if="pe.highlighted"
              :d="pe.path"
              fill="none"
              stroke="#dfb162"
              stroke-width="6"
              stroke-opacity="0.2"
              stroke-linecap="round"
            />
            <path
              :d="pe.path"
              fill="none"
              :stroke="pe.highlighted ? '#f0ca7d' : '#b8945e'"
              :stroke-width="pe.highlighted ? 1.85 : 1.15"
              :stroke-opacity="pe.highlighted ? 0.92 : pe.dimmed ? 0.06 : 0.25"
              :stroke-dasharray="pe.highlighted ? '4 4' : '2.2 5.5'"
              stroke-linecap="round"
            />
            <g v-if="pe.highlighted" :transform="`translate(${pe.mid.x.toFixed(1)} ${pe.mid.y.toFixed(1)})`">
              <rect
                :x="(-pe.pillWidth / 2).toFixed(1)"
                y="-10"
                :width="pe.pillWidth"
                height="20"
                rx="10"
                fill="#22170e"
                fill-opacity="0.93"
                stroke="#d6a553"
                stroke-width="1"
              />
              <text x="0" y="3.5" text-anchor="middle" class="peer-label-text">
                {{ pe.label }}
              </text>
            </g>
          </g>
        </g>

        <!-- 層 3：主角 → NPC 的故事性羈絆曲線 -->
        <g class="bond-edges-layer">
          <g
            v-for="edge in orderedEdges"
            :key="`edge-${edge.id}`"
            class="bond-edge-group"
            :class="{
              focused: edge.isFocused,
              dimmed: edge.isDimmed,
              transitioning: edge.transitionPct !== null,
              ceremony: edge.isCeremony,
            }"
            @pointerdown.stop
            @pointerenter="onEdgeHover(edge)"
            @pointerleave="onEdgeLeave(edge.id)"
            @click.stop="onEdgeClick(edge)"
          >
            <!-- 加寬透明點擊熱區 -->
            <path
              :d="edge.placed.styleKind === 'hostile' ? edge.jaggedMain : edge.path"
              fill="none"
              stroke="transparent"
              stroke-width="18"
              class="edge-hit-area"
            />

            <!-- 1) 堅硬程度 >= 65、浪漫、發光或轉變／焦點：外層柔和光暈 -->
            <path
              v-if="edge.hasGlow || edge.isFocused"
              :d="edge.placed.styleKind === 'hostile' ? edge.jaggedMain : edge.path"
              fill="none"
              :stroke="edge.transitionPct !== null ? `url(#${edge.gradId})` : edge.glowColor"
              :stroke-width="(edge.strokeWidth + (edge.isFocused ? 8.5 : 6)).toFixed(1)"
              :stroke-opacity="edge.transitionPct !== null ? (edge.isCeremony ? 0.36 : 0.28) : edge.isFocused ? 0.85 : 0.62"
              stroke-linecap="round"
              stroke-linejoin="round"
              :class="{ 'ceremony-pulse-stroke': edge.isCeremony && fxEnabled }"
            />

            <!-- 2) 轉變鎖定線：原色 → 目標色漸層流動虛線 -->
            <template v-if="edge.transitionPct !== null">
              <path
                :d="edge.placed.styleKind === 'hostile' ? edge.jaggedMain : edge.path"
                fill="none"
                :stroke="`url(#${edge.gradId})`"
                :stroke-width="Math.max(1.6, edge.strokeWidth * 0.72).toFixed(2)"
                stroke-opacity="0.34"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                class="transition-flow-line"
                :d="edge.placed.styleKind === 'hostile' ? edge.jaggedMain : edge.path"
                fill="none"
                :stroke="`url(#${edge.gradId})`"
                :stroke-width="Math.max(2.2, edge.strokeWidth).toFixed(2)"
                stroke-dasharray="10 7"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <template v-if="edge.isCeremony && fxEnabled">
                <circle r="3" fill="#ffd8e4" :filter="`url(#${uid}-soft-glow)`">
                  <animateMotion dur="2.8s" begin="0s" repeatCount="indefinite" :path="edge.path" />
                </circle>
                <circle r="2.2" fill="#f7c87c">
                  <animateMotion dur="2.8s" begin="-1.4s" repeatCount="indefinite" :path="edge.path" />
                </circle>
              </template>
            </template>

            <!-- 3) 仇敵／嫌隙：血紅鋸齒裂紋折線 -->
            <template v-else-if="edge.placed.styleKind === 'hostile'">
              <path
                :d="edge.jaggedMain"
                fill="none"
                stroke="#3b0c09"
                :stroke-width="(edge.strokeWidth + 2.4).toFixed(2)"
                stroke-opacity="0.72"
                stroke-linejoin="miter"
                stroke-linecap="round"
              />
              <path
                :d="edge.jaggedMain"
                fill="none"
                :stroke="edge.color"
                :stroke-width="edge.strokeWidth.toFixed(2)"
                stroke-linejoin="miter"
                stroke-linecap="round"
              />
              <path
                :d="edge.jaggedMain"
                fill="none"
                stroke="#ff9e8e"
                :stroke-width="Math.max(0.75, edge.strokeWidth * 0.28).toFixed(2)"
                stroke-opacity="0.6"
                stroke-dasharray="6 10"
                stroke-linejoin="miter"
              />
              <path
                v-for="(sp, si) in edge.jaggedSplinters"
                :key="`sp-${edge.id}-${si}`"
                :d="sp"
                fill="none"
                :stroke="edge.color"
                :stroke-width="Math.max(1, edge.strokeWidth * 0.55).toFixed(2)"
                stroke-opacity="0.82"
                stroke-linecap="round"
              />
            </template>

            <!-- 4) 堅硬程度 >= 85：雙股金絲銘刻紋 -->
            <template v-else-if="edge.isDoubleStrand">
              <path
                :d="edge.strandA"
                fill="none"
                :stroke="edge.color"
                :stroke-width="Math.max(1.5, edge.strokeWidth * 0.48).toFixed(2)"
                stroke-opacity="0.92"
                stroke-linecap="round"
              />
              <path
                :d="edge.strandB"
                fill="none"
                :stroke="edge.color"
                :stroke-width="Math.max(1.5, edge.strokeWidth * 0.48).toFixed(2)"
                stroke-opacity="0.84"
                stroke-linecap="round"
              />
              <path
                :d="edge.path"
                fill="none"
                stroke="#fae2a8"
                :stroke-width="Math.max(1, edge.strokeWidth * 0.26).toFixed(2)"
                stroke-opacity="0.78"
                stroke-dasharray="10 4 2 4"
                stroke-linecap="round"
              />
              <template v-if="edge.placed.styleKind === 'romantic' && fxEnabled">
                <circle r="2.7" fill="#ffd9e6" :filter="`url(#${uid}-soft-glow)`">
                  <animateMotion dur="3.4s" begin="0s" repeatCount="indefinite" :path="edge.path" />
                </circle>
                <circle r="2.1" fill="#f7cf86">
                  <animateMotion dur="3.4s" begin="-1.7s" repeatCount="indefinite" :path="edge.path" />
                </circle>
              </template>
            </template>

            <!-- 5) 戀人／結髮眷侶：玫瑰粉金外發光曲線＋微光流動粒子 -->
            <template v-else-if="edge.placed.styleKind === 'romantic'">
              <path
                :d="edge.path"
                fill="none"
                :stroke="`url(#${uid}-rose-gold)`"
                :stroke-width="edge.strokeWidth.toFixed(2)"
                stroke-linecap="round"
              />
              <path
                :d="edge.path"
                fill="none"
                stroke="#ffe1eb"
                :stroke-width="Math.max(0.8, edge.strokeWidth * 0.3).toFixed(2)"
                stroke-opacity="0.7"
                stroke-linecap="round"
              />
              <template v-if="fxEnabled">
                <circle r="2.6" fill="#ffd6e5" :filter="`url(#${uid}-soft-glow)`">
                  <animateMotion dur="3.6s" begin="0s" repeatCount="indefinite" :path="edge.path" />
                </circle>
                <circle r="2" fill="#f6cf8a">
                  <animateMotion dur="3.6s" begin="-1.2s" repeatCount="indefinite" :path="edge.path" />
                </circle>
                <circle r="1.6" fill="#ffb8cf">
                  <animateMotion dur="3.6s" begin="-2.4s" repeatCount="indefinite" :path="edge.path" />
                </circle>
              </template>
            </template>

            <!-- 6) 並肩戰友／賞識引薦／恩情守護：雙層質感主線＋四分點金菱節 -->
            <template v-else-if="edge.placed.styleKind === 'textured'">
              <path
                :d="edge.path"
                fill="none"
                stroke="#2c1d10"
                :stroke-width="(edge.strokeWidth + 2.2).toFixed(2)"
                stroke-opacity="0.72"
                stroke-linecap="round"
              />
              <path
                :d="edge.path"
                fill="none"
                :stroke="edge.color"
                :stroke-width="edge.strokeWidth.toFixed(2)"
                stroke-linecap="round"
              />
              <path
                :d="edge.path"
                fill="none"
                stroke="#f5dda0"
                :stroke-width="Math.max(0.75, edge.strokeWidth * 0.3).toFixed(2)"
                stroke-opacity="0.58"
                stroke-linecap="round"
              />
              <rect
                :x="(edge.quarter1.x - 2.3).toFixed(1)"
                :y="(edge.quarter1.y - 2.3).toFixed(1)"
                width="4.6"
                height="4.6"
                :transform="`rotate(45 ${edge.quarter1.x.toFixed(1)} ${edge.quarter1.y.toFixed(1)})`"
                fill="#f2d28a"
                :stroke="edge.color"
                stroke-width="0.8"
                opacity="0.82"
              />
              <rect
                :x="(edge.quarter3.x - 2.3).toFixed(1)"
                :y="(edge.quarter3.y - 2.3).toFixed(1)"
                width="4.6"
                height="4.6"
                :transform="`rotate(45 ${edge.quarter3.x.toFixed(1)} ${edge.quarter3.y.toFixed(1)})`"
                fill="#f2d28a"
                :stroke="edge.color"
                stroke-width="0.8"
                opacity="0.82"
              />
            </template>

            <!-- 7) 萍水相逢：輕柔細虛線 -->
            <template v-else-if="edge.placed.styleKind === 'acquaintance'">
              <path
                :d="edge.path"
                fill="none"
                :stroke="edge.color"
                :stroke-width="edge.strokeWidth.toFixed(2)"
                stroke-dasharray="4 6"
                stroke-opacity="0.72"
                stroke-linecap="round"
              />
            </template>

            <!-- 8) 其餘正式羈絆（摯友／生意夥伴／師徒／家僕）：典雅實弧線 -->
            <template v-else>
              <path
                :d="edge.path"
                fill="none"
                :stroke="edge.color"
                :stroke-width="edge.strokeWidth.toFixed(2)"
                stroke-opacity="0.88"
                stroke-linecap="round"
              />
            </template>
          </g>
        </g>

        <!-- 層 4：連線上中點「成因銘牌」膠囊 -->
        <g class="edge-pills-layer">
          <g
            v-for="edge in orderedEdges"
            :key="`pill-${edge.id}`"
            class="bond-pill"
            :class="{
              focused: edge.isFocused,
              dimmed: edge.isDimmed,
              compact: edge.isCompactPill,
              ceremony: edge.isCeremony,
            }"
            :transform="`translate(${edge.mid.x.toFixed(1)} ${edge.mid.y.toFixed(1)})`"
            @pointerdown.stop
            @pointerenter="onEdgeHover(edge)"
            @pointerleave="onEdgeLeave(edge.id)"
            @click.stop="onEdgeClick(edge)"
          >
            <rect
              v-if="edge.isCeremony"
              class="ceremony-pill-halo"
              :x="(-edge.pillWidth / 2 - 3).toFixed(1)"
              :y="(-edge.pillHeight / 2 - 3).toFixed(1)"
              :width="edge.pillWidth + 6"
              :height="edge.pillHeight + 6"
              :rx="(edge.pillHeight + 6) / 2"
              fill="none"
              stroke="#f6a0b9"
              stroke-width="1.4"
              stroke-opacity="0.72"
            />

            <rect
              :x="(-edge.pillWidth / 2).toFixed(1)"
              :y="(-edge.pillHeight / 2).toFixed(1)"
              :width="edge.pillWidth"
              :height="edge.pillHeight"
              :rx="edge.pillHeight / 2"
              :fill="edge.isCeremony ? '#3a1a27' : edge.isFocused ? '#2c1e12' : '#1d140d'"
              :fill-opacity="edge.isFocused || edge.isCeremony ? 0.96 : 0.88"
              :stroke="edge.isCeremony ? '#f5a5be' : edge.transitionPct !== null ? edge.toColor : edge.color"
              :stroke-width="edge.isFocused || edge.isCeremony ? 1.35 : 0.95"
              :stroke-opacity="edge.isFocused || edge.isCeremony ? 0.95 : 0.68"
            />

            <text
              x="0"
              :y="edge.transitionPct !== null && !edge.isCeremony ? 1.5 : 3.6"
              text-anchor="middle"
              class="pill-text"
              :class="{ 'ceremony-text': edge.isCeremony, 'focused-text': edge.isFocused }"
            >
              {{ edge.pillText }}
            </text>

            <!-- 轉變鎖定迷你進度條 -->
            <g v-if="edge.transitionPct !== null && !edge.isCeremony">
              <rect
                :x="(-edge.pillWidth / 2 + 12).toFixed(1)"
                :y="(edge.pillHeight / 2 - 5.2).toFixed(1)"
                :width="Math.max(20, edge.pillWidth - 24)"
                height="2.4"
                rx="1.2"
                fill="#ffffff"
                fill-opacity="0.14"
              />
              <rect
                :x="(-edge.pillWidth / 2 + 12).toFixed(1)"
                :y="(edge.pillHeight / 2 - 5.2).toFixed(1)"
                :width="(Math.max(20, edge.pillWidth - 24) * (edge.transitionPct / 100)).toFixed(1)"
                height="2.4"
                rx="1.2"
                :fill="edge.toColor"
              />
            </g>
          </g>
        </g>

        <!-- 層 5：主角鎏金大徽章（穩居星圖中央 0, 0） -->
        <g class="pc-center-medallion" @pointerdown.stop @click.stop="emit('select', null)">
          <circle cx="0" cy="0" :r="PC_RADIUS + 26" :fill="`url(#${uid}-pc-aura)`" pointer-events="none" />
          <circle
            class="pc-orbit-ring"
            cx="0"
            cy="0"
            :r="PC_RADIUS + 8"
            fill="none"
            stroke="#e4b761"
            stroke-opacity="0.52"
            stroke-width="1.2"
            stroke-dasharray="5 5"
            pointer-events="none"
          />
          <g fill="#f4d58d" opacity="0.86" pointer-events="none">
            <polygon points="0,-51 3,-45 0,-41 -3,-45" />
            <polygon points="0,51 3,45 0,41 -3,45" />
            <polygon points="-51,0 -45,3 -41,0 -45,-3" />
            <polygon points="51,0 45,3 41,0 45,-3" />
          </g>
          <circle
            cx="0"
            cy="0"
            :r="PC_RADIUS"
            fill="#23180f"
            :stroke="`url(#${uid}-gold-bezel)`"
            stroke-width="3.6"
          />
          <circle
            cx="0"
            cy="0"
            :r="PC_RADIUS - 3.6"
            fill="#1a120b"
            stroke="#f5da98"
            stroke-opacity="0.45"
            stroke-width="0.9"
          />
          <image
            v-if="pcAvatarUrl"
            :href="pcAvatarUrl"
            :x="-(PC_RADIUS - 4)"
            :y="-(PC_RADIUS - 4)"
            :width="(PC_RADIUS - 4) * 2"
            :height="(PC_RADIUS - 4) * 2"
            preserveAspectRatio="xMidYMin slice"
            :clip-path="`url(#${uid}-pc-clip)`"
          />
          <text v-else x="0" y="9" text-anchor="middle" class="pc-initial-glyph">
            {{ pcInitial }}
          </text>
          <g :transform="`translate(0 ${PC_RADIUS + 18})`">
            <rect
              :x="(-Math.max(44, estimateTextWidth(pcName, 12.5) / 2 + 12)).toFixed(1)"
              y="-10"
              :width="Math.max(88, Math.ceil(estimateTextWidth(pcName, 12.5) + 24))"
              height="21"
              rx="10.5"
              fill="#24180e"
              fill-opacity="0.95"
              stroke="#dfae55"
              stroke-width="1.2"
            />
            <text x="0" y="4" text-anchor="middle" class="pc-name-text">{{ pcName }}</text>
          </g>
        </g>

        <!-- 層 6：NPC 星辰節點徽章（支援選中、雙擊開檔、自由拖曳微調） -->
        <g class="npc-nodes-layer">
          <g
            v-for="p in orderedNodes"
            :key="`node-${p.node.id}`"
            class="npc-node"
            :class="{
              selected: props.selectedId === p.node.id,
              hovered: hoveredNodeId === p.node.id || hoveredEdgeId === p.node.id,
              dragging: draggingNodeId === p.node.id,
              dimmed:
                !p.matched ||
                (activeFocusId !== null &&
                  activeFocusId !== p.node.id &&
                  !isConnectedPeer(activeFocusId, p.node.id)),
              'peer-linked': activeFocusId !== null && isConnectedPeer(activeFocusId, p.node.id),
              ceremony: !!p.transition?.awaitingCeremony,
            }"
            :transform="`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`"
            role="button"
            :aria-label="`${p.node.name}，${p.meta.label}`"
            @pointerdown="onNodePointerDown($event, p)"
            @pointerenter="onNodeHover(p)"
            @pointerleave="onNodeLeave(p.node.id)"
            @dblclick.stop="onNodeDoubleClick(p)"
          >
            <!-- 長休定情：浪漫玫瑰心跳雙光環 -->
            <template v-if="p.transition?.awaitingCeremony">
              <circle
                class="heartbeat-ring outer"
                cx="0"
                cy="0"
                :r="p.nodeR + 13"
                fill="none"
                stroke="#f598b4"
                stroke-width="1.6"
              />
              <circle
                class="heartbeat-ring inner"
                cx="0"
                cy="0"
                :r="p.nodeR + 7"
                fill="#f27d9f"
                fill-opacity="0.16"
                stroke="#ffd0de"
                stroke-width="1.2"
              />
            </template>

            <!-- 選中／懸停焦點星環 -->
            <circle
              v-if="props.selectedId === p.node.id || hoveredNodeId === p.node.id || hoveredEdgeId === p.node.id"
              class="node-focus-ring"
              cx="0"
              cy="0"
              :r="p.nodeR + 8"
              fill="none"
              :stroke="p.transition?.awaitingCeremony ? '#f5a5be' : p.meta.color"
              stroke-width="1.6"
              stroke-dasharray="4 4"
            />

            <!-- 關聯二手人脈的古銅外環 -->
            <circle
              v-else-if="activeFocusId !== null && isConnectedPeer(activeFocusId, p.node.id)"
              cx="0"
              cy="0"
              :r="p.nodeR + 6"
              fill="none"
              stroke="#e5bc6e"
              stroke-opacity="0.72"
              stroke-width="1.35"
              stroke-dasharray="3 3"
            />

            <!-- 堅硬程度 >= 85：雙層鎏金星紋外圈 -->
            <circle
              v-if="p.node.bond.solidity >= 85"
              cx="0"
              cy="0"
              :r="p.nodeR + 3.5"
              fill="none"
              stroke="#f2d085"
              stroke-opacity="0.65"
              stroke-width="1.15"
            />

            <!-- 隊伍同行者：翡翠金弧底襯 -->
            <circle
              v-if="p.node.inParty"
              cx="0"
              cy="0"
              :r="p.nodeR + 2.2"
              fill="none"
              stroke="#8bc97c"
              stroke-opacity="0.82"
              stroke-width="1.8"
            />

            <!-- 徽章主圓框 -->
            <circle
              cx="0"
              cy="0"
              :r="p.nodeR"
              fill="#22170e"
              :stroke="p.transition?.awaitingCeremony ? '#f5a0ba' : p.meta.color"
              :stroke-width="props.selectedId === p.node.id ? 3.2 : p.node.bond.solidity >= 65 ? 2.6 : 2"
            />

            <!-- 頭像或印章首字 -->
            <image
              v-if="p.node.avatarUrl"
              :href="p.node.avatarUrl"
              :x="-(p.nodeR - 3)"
              :y="-(p.nodeR - 3)"
              :width="(p.nodeR - 3) * 2"
              :height="(p.nodeR - 3) * 2"
              preserveAspectRatio="xMidYMin slice"
              :clip-path="`url(#${uid}-clip-${safeId(p.node.id)})`"
            />
            <text
              v-else
              x="0"
              :y="(p.nodeR * 0.28).toFixed(1)"
              text-anchor="middle"
              class="npc-initial-glyph"
              :style="{ fontSize: `${Math.round(p.nodeR * 0.72)}px`, fill: p.meta.color }"
            >
              {{ p.node.initial }}
            </text>

            <!-- 貴族王冠角標（右上） -->
            <g
              v-if="p.node.isNoble"
              :transform="`translate(${(p.nodeR * 0.74).toFixed(1)} ${(-p.nodeR * 0.74).toFixed(1)})`"
              pointer-events="none"
            >
              <circle cx="0" cy="0" r="8.5" fill="#2a1b0e" stroke="#e4b85f" stroke-width="1" />
              <text x="0" y="3.5" text-anchor="middle" font-size="9.5">👑</text>
            </g>

            <!-- AI 提議閃光角標（左上） -->
            <g
              v-if="p.node.hasAiSuggestion"
              class="ai-spark-pip"
              :transform="`translate(${(-p.nodeR * 0.74).toFixed(1)} ${(-p.nodeR * 0.74).toFixed(1)})`"
              pointer-events="none"
            >
              <circle cx="0" cy="0" r="7.8" fill="#2d1f0d" stroke="#f6d57d" stroke-width="1.1" />
              <text x="0" y="3.4" text-anchor="middle" font-size="9" fill="#fae29f">✦</text>
            </g>

            <!-- 隊伍同行小徽標（右下） -->
            <g
              v-if="p.node.inParty"
              :transform="`translate(${(p.nodeR * 0.74).toFixed(1)} ${(p.nodeR * 0.72).toFixed(1)})`"
              pointer-events="none"
            >
              <circle cx="0" cy="0" r="6.8" fill="#1b301a" stroke="#92d482" stroke-width="1.1" />
              <circle cx="0" cy="0" r="2.5" fill="#c7f2b8" />
            </g>

            <!-- 刻骨記憶星印（左下） -->
            <g
              v-if="p.node.indelibleCount > 0"
              :transform="`translate(${(-p.nodeR * 0.74).toFixed(1)} ${(p.nodeR * 0.72).toFixed(1)})`"
              pointer-events="none"
            >
              <circle cx="0" cy="0" r="7" fill="#2c1d11" stroke="#e6b75e" stroke-width="1" />
              <text x="0" y="3" text-anchor="middle" font-size="8.5" fill="#f7da8c">★</text>
            </g>

            <!-- 人物姓名與身分副標 -->
            <g :transform="`translate(0 ${(p.nodeR + 14).toFixed(1)})`" pointer-events="none">
              <rect
                :x="(-Math.max(32, estimateTextWidth(p.node.name, 11.5) / 2 + 9)).toFixed(1)"
                y="-9"
                :width="Math.max(64, Math.ceil(estimateTextWidth(p.node.name, 11.5) + 18))"
                height="18"
                rx="9"
                fill="#19110a"
                fill-opacity="0.88"
                :stroke="props.selectedId === p.node.id ? p.meta.color : '#684e2d'"
                :stroke-width="props.selectedId === p.node.id ? 1.15 : 0.75"
              />
              <text x="0" y="3.5" text-anchor="middle" class="npc-name-text">
                {{ p.node.name }}
              </text>
              <text
                v-if="p.node.nobleLabel || p.node.title"
                x="0"
                y="19"
                text-anchor="middle"
                class="npc-sub-text"
              >
                {{ truncateText(p.node.nobleLabel || p.node.title, 12) }}
              </text>
            </g>
          </g>
        </g>
      </g>
    </svg>

    <!-- 空狀態引導 -->
    <div v-if="nodes.length === 0" class="empty-overlay" aria-live="polite">
      <div class="empty-card">
        <span class="empty-star">✦</span>
        <p class="empty-title">羊皮紙星盤尚待落筆</p>
        <p class="empty-desc">隨著旅途結識同行者、貴人與宿敵，屬於 {{ pcName }} 的羈絆星軌將在此一一綻放。</p>
      </div>
    </div>

    <!-- 左上角輕量星象狀態條 -->
    <div class="top-hud" aria-hidden="true">
      <span class="hud-chip zoom-chip">✦ 星圖 {{ zoomPct }}</span>
      <span v-if="activeGroup !== 'all'" class="hud-chip spotlight-chip">
        聚光 {{ spotlightStats.matched }} / {{ spotlightStats.total }}
      </span>
      <span v-if="hasCustomOffsets" class="hud-chip moved-chip">已微調星位</span>
    </div>

    <!-- 左下角浮動古卷操控列 -->
    <div class="control-dock" role="toolbar" aria-label="星圖視角控制" @pointerdown.stop>
      <button type="button" class="dock-btn icon-only" title="放大星圖（+）" @click="zoomAroundCenter(1.22)">
        ＋
      </button>
      <button type="button" class="dock-btn icon-only" title="縮小星圖（-）" @click="zoomAroundCenter(1 / 1.22)">
        －
      </button>
      <button type="button" class="dock-btn" title="居中並自適應完整星圖（0）" @click="fitView(true)">
        ◎ 居中
      </button>
      <button
        type="button"
        class="dock-btn"
        :class="{ highlight: hasCustomOffsets }"
        title="一鍵彈性復原已拖曳微調的人物星位並居中"
        @click="resetStarChart"
      >
        🔄 整理星圖
      </button>
      <button
        type="button"
        class="dock-btn"
        :class="{ active: localShowPeerEdges }"
        :aria-pressed="localShowPeerEdges"
        title="顯示或隱藏 NPC 彼此之間的二手人脈弧線"
        @click="localShowPeerEdges = !localShowPeerEdges"
      >
        🕸️ 二手人脈
      </button>
    </div>

    <!-- 右下角古卷星象微訊條（純粹呈現關係類型、堅硬檔位、成因、內心獨白、轉變與記憶刻痕，完全零好感數字） -->
    <transition name="whisper-fade">
      <div v-if="inspectorItem" class="whisper-card" aria-live="polite">
        <div class="whisper-head">
          <span class="whisper-name">{{ inspectorItem.node.name }}</span>
          <span v-if="inspectorItem.node.nobleLabel" class="whisper-noble">
            👑 {{ inspectorItem.node.nobleLabel }}
          </span>
          <span v-else-if="inspectorItem.node.title" class="whisper-title">
            {{ inspectorItem.node.title }}
          </span>
          <span v-if="inspectorItem.node.inParty" class="whisper-party">同行中</span>
        </div>

        <div class="whisper-bond">
          <span
            class="bond-badge"
            :style="{ borderColor: inspectorItem.meta.color, color: inspectorItem.meta.color }"
          >
            {{ inspectorItem.meta.icon }} {{ inspectorItem.meta.label }}
          </span>
          <span class="solidity-badge">
            {{ inspectorItem.tier.label }}
            <span class="solidity-pips" aria-hidden="true">
              <i
                v-for="lv in 5"
                :key="lv"
                class="pip"
                :class="{ on: lv <= inspectorItem.tier.level }"
              />
            </span>
          </span>
          <span v-if="inspectorItem.transition?.awaitingCeremony" class="ceremony-badge">
            🌙 長休定情！
          </span>
          <span v-else-if="inspectorItem.transition" class="transition-badge">
            🔄 →{{ inspectorItem.transition.toMeta.shortLabel }} {{ inspectorItem.transition.pct }}% 🔒
          </span>
        </div>

        <p v-if="inspectorItem.cause" class="whisper-cause">「{{ inspectorItem.cause }}」</p>
        <p v-if="inspectorItem.innerView" class="whisper-inner">
          {{ truncateText(inspectorItem.innerView, 52) }}
        </p>

        <div v-if="inspectorItem.pastBondMetas.length > 0" class="whisper-past">
          <span>過往淵源：</span>
          <span v-for="pm in inspectorItem.pastBondMetas" :key="pm.id" class="past-chip">
            {{ pm.icon }} {{ pm.shortLabel }}
          </span>
        </div>

        <div class="whisper-meta">
          <span v-if="inspectorItem.node.where">📍 {{ inspectorItem.node.where }}</span>
          <span v-if="inspectorItem.node.memoryCount > 0">
            📜 {{ inspectorItem.node.memoryCount }} 段共同記憶
          </span>
          <span v-if="inspectorItem.node.indelibleCount > 0" class="indelible-tag">
            ★ {{ inspectorItem.node.indelibleCount }} 刻骨銘心
          </span>
        </div>
        <p class="whisper-hint">單擊選中・雙擊開啟完整人物檔案・可拖曳微調星位</p>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.bond-web-stage {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 460px;
  overflow: hidden;
  border-radius: 6px;
  border: 1px solid #6b4e26;
  background-color: #16100a;
  background-image:
    radial-gradient(ellipse at 50% 45%, rgba(201, 154, 69, 0.12) 0%, transparent 62%),
    var(--noise, none);
  box-shadow:
    inset 0 0 42px rgba(0, 0, 0, 0.72),
    inset 0 0 0 1px rgba(240, 208, 131, 0.14);
  cursor: grab;
  user-select: none;
  touch-action: none;
  font-family: var(--font-ui, system-ui, sans-serif);
  color: #efe2c6;
}

.bond-web-stage:focus {
  outline: none;
}
.bond-web-stage:focus-visible {
  box-shadow:
    inset 0 0 42px rgba(0, 0, 0, 0.72),
    0 0 0 2px #d9a54a;
}

.bond-web-stage.panning,
.bond-web-stage.dragging {
  cursor: grabbing;
}

.bond-svg {
  display: block;
  width: 100%;
  height: 100%;
}

/* 古卷四角燙金紋飾 */
.corner {
  position: absolute;
  width: 16px;
  height: 16px;
  pointer-events: none;
  z-index: 3;
  opacity: 0.85;
}
.corner.tl {
  top: 6px;
  left: 6px;
  border-top: 2px solid #cfa04c;
  border-left: 2px solid #cfa04c;
}
.corner.tr {
  top: 6px;
  right: 6px;
  border-top: 2px solid #cfa04c;
  border-right: 2px solid #cfa04c;
}
.corner.bl {
  bottom: 6px;
  left: 6px;
  border-bottom: 2px solid #cfa04c;
  border-left: 2px solid #cfa04c;
}
.corner.br {
  bottom: 6px;
  right: 6px;
  border-bottom: 2px solid #cfa04c;
  border-right: 2px solid #cfa04c;
}

.ring-arc-label {
  font-family: var(--font-body, serif);
  font-size: 11px;
  letter-spacing: 0.24em;
  font-weight: 600;
  paint-order: stroke;
  stroke: #16100a;
  stroke-width: 3px;
  stroke-linejoin: round;
}

.bg-star {
  animation: starTwinkle 4.8s ease-in-out infinite;
}

.pc-orbit-ring {
  transform-origin: 0 0;
  animation: slowSpin 42s linear infinite;
}

.pc-center-medallion {
  cursor: pointer;
}

.pc-initial-glyph {
  font-family: var(--font-body, serif);
  font-size: 26px;
  font-weight: 800;
  fill: #f6dc9c;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
}

.pc-name-text {
  font-family: var(--font-body, serif);
  font-size: 12px;
  font-weight: 700;
  fill: #f5db9c;
  letter-spacing: 0.06em;
}

.bond-edge-group {
  cursor: pointer;
  transition: opacity 0.24s ease;
}
.bond-edge-group.dimmed {
  opacity: 0.15;
}
.bond-edge-group.focused {
  opacity: 1;
}

.bond-pill {
  cursor: pointer;
  transition: opacity 0.24s ease, filter 0.2s ease;
}
.bond-pill.dimmed {
  opacity: 0.14;
}
.bond-pill.compact {
  opacity: 0.78;
}
.bond-pill.focused,
.bond-pill.ceremony {
  opacity: 1;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.75));
}

.pill-text {
  font-size: 10.5px;
  font-weight: 600;
  fill: #ecdcc0;
  letter-spacing: 0.02em;
  pointer-events: none;
}
.pill-text.focused-text {
  font-size: 11.2px;
  fill: #fff3d6;
}
.pill-text.ceremony-text {
  font-size: 11.4px;
  font-weight: 700;
  fill: #ffdbe7;
}

.transition-flow-line {
  animation: dashFlow 1.5s linear infinite;
}

.ceremony-pulse-stroke {
  animation: ceremonyGlow 2.1s ease-in-out infinite;
}

.ceremony-pill-halo {
  animation: ceremonyGlow 1.9s ease-in-out infinite;
}

.peer-edge-group {
  pointer-events: none;
  transition: opacity 0.24s ease;
}
.peer-label-text {
  font-size: 10px;
  font-weight: 600;
  fill: #f2d594;
  letter-spacing: 0.04em;
}

.npc-node {
  cursor: grab;
  transition: opacity 0.24s ease, filter 0.2s ease;
}
.npc-node.dragging {
  cursor: grabbing;
  filter: drop-shadow(0 8px 14px rgba(0, 0, 0, 0.78));
}
.npc-node.dimmed {
  opacity: 0.17;
}
.npc-node.peer-linked {
  opacity: 0.92;
}
.npc-node.hovered,
.npc-node.selected {
  opacity: 1;
  filter: drop-shadow(0 3px 10px rgba(0, 0, 0, 0.72));
}

.node-focus-ring {
  transform-origin: 0 0;
  animation: slowSpin 18s linear infinite;
}

.heartbeat-ring {
  transform-origin: 0 0;
  animation: heartPulse 2s ease-out infinite;
}
.heartbeat-ring.inner {
  animation-delay: 0.45s;
}

.ai-spark-pip {
  animation: aiPipPulse 2.4s ease-in-out infinite;
}

.npc-initial-glyph {
  font-family: var(--font-body, serif);
  font-weight: 800;
}

.npc-name-text {
  font-size: 11.5px;
  font-weight: 700;
  fill: #f3e4c7;
  letter-spacing: 0.03em;
}

.npc-sub-text {
  font-size: 9.5px;
  fill: #bba47e;
  paint-order: stroke;
  stroke: #140e09;
  stroke-width: 2.5px;
  stroke-linejoin: round;
}

/* 空狀態卡片 */
.empty-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
  z-index: 4;
}
.empty-card {
  max-width: 340px;
  padding: 20px 24px;
  text-align: center;
  border-radius: 8px;
  background: rgba(24, 17, 11, 0.88);
  border: 1px solid rgba(209, 162, 78, 0.42);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
}
.empty-star {
  display: inline-block;
  font-size: 24px;
  color: #e4b761;
  margin-bottom: 6px;
}
.empty-title {
  margin: 0 0 6px;
  font-family: var(--font-body, serif);
  font-size: 15px;
  font-weight: 700;
  color: #f3d99d;
}
.empty-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: #b59d7a;
}

/* 左上角輕量狀態列 */
.top-hud {
  position: absolute;
  top: 12px;
  left: 14px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  pointer-events: none;
  z-index: 5;
}
.hud-chip {
  font-size: 11px;
  line-height: 1;
  padding: 5px 9px;
  border-radius: 999px;
  background: rgba(22, 15, 10, 0.82);
  border: 1px solid rgba(196, 152, 74, 0.34);
  color: #d6bc8e;
  backdrop-filter: blur(4px);
}
.spotlight-chip {
  border-color: rgba(235, 189, 98, 0.68);
  color: #f6dc9c;
}
.moved-chip {
  border-color: rgba(154, 198, 134, 0.55);
  color: #c2e5b2;
}

/* 左下角浮控按鈕列 */
.control-dock {
  position: absolute;
  left: 14px;
  bottom: 14px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 5px 6px;
  border-radius: 8px;
  background: rgba(23, 16, 10, 0.88);
  border: 1px solid rgba(196, 152, 74, 0.42);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.52);
  backdrop-filter: blur(6px);
  z-index: 6;
}
.dock-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 28px;
  padding: 4px 10px;
  border-radius: 5px;
  border: 1px solid rgba(182, 138, 66, 0.38);
  background: linear-gradient(180deg, #342517, #23180f);
  color: #ead8b7;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
}
.dock-btn.icon-only {
  width: 28px;
  padding: 0;
  font-size: 14px;
}
.dock-btn:hover {
  border-color: #f0cf82;
  color: #fff2cf;
}
.dock-btn.active {
  border-color: #e4b65e;
  background: linear-gradient(180deg, #4b351d, #312212);
  color: #fae1a4;
  box-shadow: inset 0 0 0 1px rgba(244, 211, 132, 0.25);
}
.dock-btn.highlight {
  border-color: #f0c975;
  color: #ffebba;
  box-shadow: 0 0 10px rgba(232, 181, 84, 0.32);
}

/* 右下角古卷星象微訊條 */
.whisper-card {
  position: absolute;
  right: 14px;
  bottom: 14px;
  max-width: 325px;
  padding: 10px 13px;
  border-radius: 8px;
  background: rgba(24, 17, 11, 0.92);
  border: 1px solid rgba(209, 162, 78, 0.48);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(6px);
  pointer-events: none;
  z-index: 5;
}
.whisper-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.whisper-name {
  font-family: var(--font-body, serif);
  font-size: 14px;
  font-weight: 800;
  color: #f7df9f;
}
.whisper-noble {
  font-size: 11px;
  color: #ecc676;
}
.whisper-title {
  font-size: 11px;
  color: #b89f78;
}
.whisper-party {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(94, 158, 78, 0.22);
  border: 1px solid rgba(139, 201, 124, 0.55);
  color: #bde8ae;
}
.whisper-bond {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 5px;
}
.bond-badge {
  font-size: 11.5px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid currentColor;
  background: rgba(0, 0, 0, 0.28);
}
.solidity-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(217, 165, 74, 0.14);
  border: 1px solid rgba(217, 165, 74, 0.36);
  color: #e6cb96;
}
.solidity-pips {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
}
.solidity-pips .pip {
  width: 4.5px;
  height: 4.5px;
  transform: rotate(45deg);
  background: rgba(230, 203, 150, 0.22);
  border: 0.5px solid rgba(230, 203, 150, 0.45);
}
.solidity-pips .pip.on {
  background: #f0c975;
  border-color: #ffe8ad;
}
.transition-badge {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(238, 193, 102, 0.16);
  border: 1px solid rgba(238, 193, 102, 0.5);
  color: #f7da94;
}
.ceremony-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(238, 128, 162, 0.22);
  border: 1px solid rgba(246, 162, 188, 0.72);
  color: #ffdbe7;
}
.whisper-cause {
  margin: 0 0 4px;
  font-family: var(--font-story, serif);
  font-size: 12.5px;
  line-height: 1.45;
  color: #f4e6c9;
}
.whisper-inner {
  margin: 0 0 5px;
  font-size: 11.5px;
  line-height: 1.45;
  color: #c8b28e;
  font-style: italic;
}
.whisper-past {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: #a8906e;
  margin-bottom: 5px;
}
.past-chip {
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(196, 152, 74, 0.25);
  color: #d6bc8e;
}
.whisper-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11px;
  color: #b49c79;
  margin-bottom: 4px;
}
.indelible-tag {
  color: #f0c975;
}
.whisper-hint {
  margin: 0;
  font-size: 10.5px;
  color: #8f7a5b;
}

.whisper-fade-enter-active,
.whisper-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.whisper-fade-enter-from,
.whisper-fade-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

/* 動效關鍵幀 */
@keyframes dashFlow {
  from {
    stroke-dashoffset: 34;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes slowSpin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes starTwinkle {
  0%,
  100% {
    opacity: 0.2;
  }
  50% {
    opacity: 0.65;
  }
}

@keyframes ceremonyGlow {
  0%,
  100% {
    opacity: 0.34;
  }
  50% {
    opacity: 0.88;
  }
}

@keyframes heartPulse {
  0% {
    transform: scale(0.96);
    opacity: 0.82;
  }
  60% {
    transform: scale(1.16);
    opacity: 0.25;
  }
  100% {
    transform: scale(1.24);
    opacity: 0;
  }
}

@keyframes aiPipPulse {
  0%,
  100% {
    opacity: 0.82;
  }
  50% {
    opacity: 1;
  }
}

/* 關閉特效或減少動態時靜止所有裝飾動畫 */
.bond-web-stage.no-fx .bg-star,
.bond-web-stage.no-fx .pc-orbit-ring,
.bond-web-stage.no-fx .transition-flow-line,
.bond-web-stage.no-fx .ceremony-pulse-stroke,
.bond-web-stage.no-fx .ceremony-pill-halo,
.bond-web-stage.no-fx .node-focus-ring,
.bond-web-stage.no-fx .heartbeat-ring,
.bond-web-stage.no-fx .ai-spark-pip {
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .bg-star,
  .pc-orbit-ring,
  .transition-flow-line,
  .ceremony-pulse-stroke,
  .ceremony-pill-halo,
  .node-focus-ring,
  .heartbeat-ring,
  .ai-spark-pip {
    animation: none;
  }
}

@media (max-width: 720px) {
  .whisper-card {
    display: none;
  }
  .control-dock {
    left: 10px;
    bottom: 10px;
    gap: 4px;
    padding: 4px;
  }
  .dock-btn {
    padding: 4px 8px;
    font-size: 11px;
  }
}
</style>

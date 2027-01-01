// 3D 越肩地下城實景舞台核心渲染與互動控制器（Three.js v0.187 + Rapier3D v0.12 + 八方旅人 HD-2D 管線）。

import * as THREE from 'three'
import {
  DUNGEON_CELL_SIZE,
  DUNGEON_WALL_HEIGHT,
  analyzeDungeonTopology,
  gridToWorld,
  hashCoord,
  resolveDungeonBiome,
  worldToGrid,
  type DungeonBiomePalette,
  type DungeonTopology,
} from '@/engine/dungeonMeta'
import { SEARCHABLE_PROPS, cellName, searchedPropFlag, walkable, type Area, type Cell } from '@/engine/grid'
import { enemies } from '@/engine/data'
import type { HeroDirection } from '../ui/heroSprites'
import { charSpriteUrl, hasCustomCharSprite } from '../ui/charSprites'
import { hasPixelMonsterSprite, pixelMonsterMapUrl, preloadPixelMonsterSprites } from '../ui/monsterSprites'
import { createBiomeMaterialSuite, type DungeonMaterialSuite } from './dungeonTextures'
import {
  DungeonParticleSystem,
  createDungeonPostPipeline,
  createGodRayMaterial,
  type DungeonPostPipeline,
} from './dungeonShaders'
import { DungeonPhysicsWorld, createOtsCameraRig, type OtsCameraRigState } from './dungeonPhysics'
import { disposeObject3D, disposeRenderer } from '../worldmap/threeDispose'

export type SpriteDir = HeroDirection

/** 具備 ±10° 遲滯死區的四向精靈選擇器，徹底杜絕 45° 臨界角閃爍，且怪物絕不翻轉負 X 縮放 */
export function selectSpriteDirection(
  entityFacingX: number,
  entityFacingZ: number,
  camToEntityX: number,
  camToEntityZ: number,
  prevDir: SpriteDir | null,
  deadzoneDeg = 10,
): SpriteDir {
  const cLen = Math.hypot(camToEntityX, camToEntityZ) || 1
  const fLen = Math.hypot(entityFacingX, entityFacingZ) || 1
  const cx = camToEntityX / cLen
  const cz = camToEntityZ / cLen
  const fx = entityFacingX / fLen
  const fz = entityFacingZ / fLen

  const dot = cx * fx + cz * fz
  const cross = cx * fz - cz * fx
  const deg = (Math.atan2(cross, dot) * 180) / Math.PI
  const abs = Math.abs(deg)

  if (prevDir === 'up' && abs <= 45 + deadzoneDeg) return 'up'
  if (prevDir === 'down' && abs >= 135 - deadzoneDeg) return 'down'
  if (prevDir === 'right' && deg >= 45 - deadzoneDeg && deg <= 135 + deadzoneDeg) return 'right'
  if (prevDir === 'left' && deg >= -135 - deadzoneDeg && deg <= -45 + deadzoneDeg) return 'left'

  if (abs <= 45) return 'up'
  if (abs >= 135) return 'down'
  return deg > 0 ? 'right' : 'left'
}

export type DungeonInteractKind =
  | 'monster'
  | 'elite'
  | 'boss'
  | 'chest'
  | 'safe'
  | 'stairs_down'
  | 'stairs_up'
  | 'exit'
  | 'resource'
  | 'quest'
  | 'event'
  | 'trap'
  | 'breakable'
  | 'npc'
  | 'search_prop'
  | 'link'
  | 'story_node'
  | 'weapon_rack'

export interface DungeonNpcSpec {
  id: string
  name: string
  spriteId: string
  gx: number
  gy: number
  hasQuest?: boolean
  hostile?: boolean
  subTitle?: string
}

/** 多轉角 BFS 地下城自動尋路器（支援 L/U 型迴廊繞牆與實體碰撞提前停步） */
export function computeDungeonWalkPath(
  area: Area,
  startGx: number,
  startGy: number,
  goalGx: number,
  goalGy: number,
  solidMargin = 0,
): { wx: number; wz: number }[] {
  const { width, height, cells } = area
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height
  const isWalk = (x: number, y: number) => inBounds(x, y) && walkable(cells[y * width + x])

  let targetGx = goalGx
  let targetGy = goalGy
  if (!isWalk(targetGx, targetGy)) {
    let best: { x: number; y: number; d: number } | null = null
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const nx = goalGx + dx
      const ny = goalGy + dy
      if (!isWalk(nx, ny)) continue
      const d = Math.hypot(nx - startGx, ny - startGy)
      if (!best || d < best.d) best = { x: nx, y: ny, d }
    }
    if (!best) return []
    targetGx = best.x
    targetGy = best.y
  }

  if (startGx === targetGx && startGy === targetGy) {
    const w = gridToWorld(targetGx, targetGy)
    return [{ wx: w.wx, wz: w.wz }]
  }

  const keyOf = (x: number, y: number) => `${x},${y}`
  const visited = new Set<string>([keyOf(startGx, startGy)])
  const parent = new Map<string, { x: number; y: number }>()
  const queue: { x: number; y: number }[] = [{ x: startGx, y: startGy }]
  let found = false

  while (queue.length > 0) {
    const cur = queue.shift()!
    if (cur.x === targetGx && cur.y === targetGy) {
      found = true
      break
    }
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const k = keyOf(nx, ny)
      if (!isWalk(nx, ny) || visited.has(k)) continue
      visited.add(k)
      parent.set(k, cur)
      queue.push({ x: nx, y: ny })
    }
  }

  if (!found) return []

  const gridPath: { x: number; y: number }[] = []
  let cur: { x: number; y: number } | undefined = { x: targetGx, y: targetGy }
  while (cur) {
    gridPath.unshift(cur)
    if (cur.x === startGx && cur.y === startGy) break
    cur = parent.get(keyOf(cur.x, cur.y))
  }

  const simplified: { x: number; y: number }[] = []
  for (let i = 1; i < gridPath.length; i++) {
    const prev = gridPath[i - 1]!
    const pt = gridPath[i]!
    const next = gridPath[i + 1]
    if (!next || pt.x - prev.x !== next.x - pt.x || pt.y - prev.y !== next.y - pt.y) {
      simplified.push(pt)
    }
  }

  const waypoints = simplified.map((p) => gridToWorld(p.x, p.y))
  if (solidMargin > 0 && waypoints.length > 0) {
    const last = waypoints[waypoints.length - 1]!
    const prevW = waypoints.length >= 2 ? waypoints[waypoints.length - 2]! : gridToWorld(startGx, startGy)
    const dx = last.wx - prevW.wx
    const dz = last.wz - prevW.wz
    const segLen = Math.hypot(dx, dz)
    if (segLen > solidMargin + 0.25) {
      last.wx -= (dx / segLen) * solidMargin
      last.wz -= (dz / segLen) * solidMargin
    } else if (waypoints.length >= 2) {
      waypoints.pop()
    }
  }
  return waypoints
}

export interface DungeonFloatingTag {
  id: string
  kind: DungeonInteractKind
  title: string
  sub?: string
  gx: number
  gy: number
  screenX: number
  screenY: number
  dist: number
  opacity?: number
  locked?: boolean
  breakableId?: string
  npcId?: string
  storyNode?: string
}

export interface DungeonNearAction {
  id: string
  kind: DungeonInteractKind
  title: string
  hint: string
  keyLabel: string
  gx: number
  gy: number
  locked?: boolean
  breakableId?: string
  npcId?: string
  storyNode?: string
}

export interface DungeonFrameHudPayload {
  gx: number
  gy: number
  wx: number
  wz: number
  yaw: number
  zoom: number
  tags: DungeonFloatingTag[]
  nearAction: DungeonNearAction | null
  nearActions: DungeonNearAction[]
}

export const DUNGEON_MOUSE_YAW_SENS = 0.0046
export const DUNGEON_MOUSE_PITCH_SENS = 0.0028
export const DUNGEON_TOUCH_YAW_SENS = 0.0115
export const DUNGEON_TOUCH_PITCH_SENS = 0.0062

export interface MountDungeon3DOptions {
  container: HTMLElement
  area: Area
  startGrid: { x: number; y: number }
  leaderSprite: string
  followerSprites: string[]
  mobileMode?: boolean
  isCellRevealed?: (gx: number, gy: number) => boolean
  onTouchMonster?: (gx: number, gy: number, tier: 'monster' | 'elite' | 'boss') => void
  getFlags?: () => Record<string, unknown> | undefined
  getNpcs?: () => DungeonNpcSpec[]
  resolveLinkLabel?: (gx: number, gy: number, cell: Cell) => string
  inDarkness: () => boolean
  lightBonus: () => number
  scoutTrapBonus: () => number
  trapBaseDc: () => number
  isPaused: () => boolean
  getPreferredActionId?: () => string | null
  onSpotCandidates?: (actions: DungeonNearAction[], screenX: number, screenY: number) => void
  resolveQuestMonster: (gx: number, gy: number, cell: Cell) => { group: [string, number][]; title: string } | null
  onStepGrid: (gx: number, gy: number) => boolean
  onTriggerAction: (action: DungeonNearAction) => void
  onBreakPropFeedback?: (kind: 'crate' | 'barrel' | 'urn') => void
  onHudFrame: (payload: DungeonFrameHudPayload) => void
}

const MAX_DYNAMIC_LIGHTS = 10

class SconceLightPool {
  readonly lights: THREE.PointLight[] = []
  private readonly anchors: { pos: THREE.Vector3; phase: number; base: number }[] = []

  constructor(scene: THREE.Scene, colorHex: string) {
    for (let i = 0; i < MAX_DYNAMIC_LIGHTS; i++) {
      const l = new THREE.PointLight(colorHex, 0, 19.5, 1.35)
      scene.add(l)
      this.lights.push(l)
    }
  }

  addAnchor(x: number, y: number, z: number, base = 4.35) {
    this.anchors.push({ pos: new THREE.Vector3(x, y, z), phase: Math.random() * Math.PI * 2, base })
  }

  update(heroPos: THREE.Vector3, elapsed: number, _darkPenalty: boolean) {
    const mult = 1.25
    const ranked = this.anchors
      .map((a) => ({ a, d2: a.pos.distanceToSquared(heroPos) }))
      .sort((u, v) => u.d2 - v.d2)

    for (let i = 0; i < this.lights.length; i++) {
      const light = this.lights[i]!
      const hit = ranked[i]
      if (!hit || hit.d2 > 32 * 32) {
        light.intensity = 0
        continue
      }
      const dist = Math.sqrt(hit.d2)
      const fade = THREE.MathUtils.clamp(1 - (dist - 12) / 13, 0, 1)
      const flicker =
        1 +
        0.13 * Math.sin(elapsed * 7.6 + hit.a.phase) +
        0.07 * Math.sin(elapsed * 18.4 + hit.a.phase * 1.9)
      light.position.copy(hit.a.pos)
      light.intensity = hit.a.base * flicker * fade * mult
    }
  }

  dispose(scene: THREE.Scene) {
    for (const l of this.lights) scene.remove(l)
    this.lights.length = 0
    this.anchors.length = 0
  }
}

/** 紋理快取（強制 NearestFilter 像素銳利度，避免重複解碼 WebP） */
class PixelSpriteCache {
  private loader = new THREE.TextureLoader()
  private map = new Map<string, THREE.Texture>()

  get(url: string): THREE.Texture {
    const existing = this.map.get(url)
    if (existing) return existing
    const tex = this.loader.load(url)
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.generateMipmaps = false
    tex.colorSpace = THREE.SRGBColorSpace
    this.map.set(url, tex)
    return tex
  }

  dispose() {
    for (const tex of this.map.values()) tex.dispose()
    this.map.clear()
  }
}

/** 高處拱頂石肋（自兩側壁柱柱頭 y = h*0.64 起拱銜接至拱頂天花板 y = h*1.18，絕不落地擋路或形成突兀地面圓環） */
function createRibbedArchGeo(palette: DungeonBiomePalette): THREE.BufferGeometry {
  const w = DUNGEON_CELL_SIZE
  const h = DUNGEON_WALL_HEIGHT
  const half = w * 0.5
  const inner = half - 0.30
  const yBase = h * 0.64
  const shape = new THREE.Shape()
  shape.moveTo(-half, yBase)
  shape.lineTo(-half, h * 1.18)
  shape.lineTo(half, h * 1.18)
  shape.lineTo(half, yBase)
  shape.lineTo(inner, yBase)
  if (palette.vaultProfile === 'sandstone_lintel') {
    shape.lineTo(inner * 0.72, h * 1.02)
    shape.lineTo(-inner * 0.72, h * 1.02)
  } else {
    shape.quadraticCurveTo(inner * 0.56, h * 1.05, 0, h * 1.11)
    shape.quadraticCurveTo(-inner * 0.56, h * 1.05, -inner, yBase)
  }
  shape.closePath()

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelSize: 0.03,
    bevelThickness: 0.03,
    bevelSegments: 1,
    curveSegments: 12,
  })
  geo.translate(0, 0, -0.16)
  return geo
}

interface ChestVisualEntry {
  key: string
  gx: number
  gy: number
  wx: number
  wz: number
  group: THREE.Group
  lidPivot: THREE.Group
  lockMesh: THREE.Mesh
  opened: boolean
  lidAngle: number
  isMimic: boolean
}

interface TrapVisualEntry {
  key: string
  gx: number
  gy: number
  wx: number
  wz: number
  plate: THREE.Mesh
  warningRing: THREE.Mesh
  sprung: boolean
  depressY: number
}

interface ResourceVisualEntry {
  key: string
  gx: number
  gy: number
  wx: number
  wz: number
  item: string
  group: THREE.Group
  depleted: boolean
}

interface MonsterVisualEntry {
  key: string
  gx: number
  gy: number
  baseWx: number
  baseWz: number
  wx: number
  wz: number
  leadId: string
  name: string
  level: number
  count: number
  tier: 'monster' | 'elite' | 'boss'
  hasSkirmish: boolean
  group: THREE.Group
  spriteMesh: THREE.Mesh
  spriteMat: THREE.MeshStandardMaterial
  ringMat: THREE.MeshBasicMaterial
  dir: SpriteDir
  phase: number
  facingX: number
  facingZ: number
}

interface SearchPropVisualEntry {
  key: string
  gx: number
  gy: number
  wx: number
  wz: number
  propName: string
  group: THREE.Group
  searched: boolean
}

interface NpcVisualEntry {
  id: string
  name: string
  spriteId: string
  gx: number
  gy: number
  wx: number
  wz: number
  hasQuest: boolean
  hostile: boolean
  subTitle?: string
  group: THREE.Group
  spriteMat: THREE.MeshStandardMaterial
  badgeMat: THREE.MeshBasicMaterial
  dir: SpriteDir
  currentUrl: string
}

interface SetpieceMarkerEntry {
  key: string
  kind: 'safe' | 'stairs_down' | 'stairs_up' | 'exit' | 'quest' | 'event' | 'link' | 'story_node' | 'weapon_rack'
  gx: number
  gy: number
  wx: number
  wz: number
  title: string
  storyNode?: string
  group: THREE.Group
  animMesh?: THREE.Object3D
}

function resolveMonsterBillboardUrl(leadId: string, dir: SpriteDir, moving: boolean, fighting: boolean): string {
  if (hasPixelMonsterSprite(leadId)) {
    return pixelMonsterMapUrl(leadId, { dir, moving, fighting, facingLeft: dir !== 'right' })
  }
  if (hasCustomCharSprite(leadId)) {
    return charSpriteUrl(leadId, `${moving ? 'walk' : 'idle'}_${dir}`)
  }
  return charSpriteUrl('fighter_m', 'battle_left')
}

function buildBiomeSignatureDecor(
  scene: THREE.Scene,
  topo: DungeonTopology,
  palette: DungeonBiomePalette,
  mats: DungeonMaterialSuite,
  disposables: { dispose: () => void }[],
  animHalos: THREE.Object3D[],
) {
  const selected = topo.walls.filter((w, i) => !w.hasAlcoveArch && !w.hasWindow && !w.hasSconce && hashCoord(palette.id, w.gx + i, w.gy, 211) < 0.28)
  if (selected.length === 0) return
  void animHalos
  const dummy = new THREE.Object3D()
  // 僅在無窗且無燭台的空白高牆懸掛修道院垂幅掛毯與鍛鐵橫桿，零地面雜物、零突兀圓環或錐體
  const rodGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.96, 6)
  rodGeo.rotateZ(Math.PI * 0.5)
  const bannerGeo = new THREE.BoxGeometry(0.76, 1.56, 0.04)
  const rodInst = new THREE.InstancedMesh(rodGeo, mats.woodIronMat, selected.length)
  const bannerInst = new THREE.InstancedMesh(bannerGeo, mats.carpetMat, selected.length)
  disposables.push(rodGeo, bannerGeo, rodInst, bannerInst)

  selected.forEach((w, idx) => {
    const nx = Math.sin(w.rotY)
    const nz = Math.cos(w.rotY)
    dummy.position.set(w.wx + nx * 0.22, 3.68, w.wz + nz * 0.22)
    dummy.rotation.set(0, w.rotY, 0)
    dummy.updateMatrix()
    rodInst.setMatrixAt(idx, dummy.matrix)

    dummy.position.set(w.wx + nx * 0.22, 2.88, w.wz + nz * 0.22)
    dummy.updateMatrix()
    bannerInst.setMatrixAt(idx, dummy.matrix)
  })
  rodInst.instanceMatrix.needsUpdate = true
  bannerInst.instanceMatrix.needsUpdate = true
  scene.add(rodInst, bannerInst)
}

export function mountDungeon3DScene(opts: MountDungeon3DOptions) {
  const { container } = opts
  const palette = resolveDungeonBiome(opts.area.location)
  const topo: DungeonTopology = analyzeDungeonTopology(opts.area)
  const disposables: { dispose: () => void }[] = []

  const initW = Math.max(2, container.clientWidth || window.innerWidth || 1280)
  const initH = Math.max(2, container.clientHeight || window.innerHeight || 720)
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75)

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(dpr)
  renderer.setSize(initW, initH)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.46
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(palette.fog)
  scene.fog = new THREE.FogExp2(palette.fog, 0.0082)

  const camera = new THREE.PerspectiveCamera(54, initW / initH, 0.12, 130)
  const post: DungeonPostPipeline = createDungeonPostPipeline(renderer, scene, camera, initW, initH)
  post.setSize(initW, initH, dpr)

  const mats: DungeonMaterialSuite = createBiomeMaterialSuite(palette)
  disposables.push(mats)
  const spriteCache = new PixelSpriteCache()
  disposables.push(spriteCache)

  // 高通透環境光 + 頂部天光／拱頂冷藍輪廓光 + 斜向立體主光源（強化法線凹凸明暗對比，路面清晰可見）
  const ambientLight = new THREE.AmbientLight(palette.ambient, topo.openSky ? palette.ambientIntensity * 1.25 : palette.ambientIntensity)
  scene.add(ambientLight)
  const hemiLight = new THREE.HemisphereLight(
    topo.openSky ? 0xb8d4ff : 0x9cb4db,
    palette.stoneAlt,
    topo.openSky ? 1.35 : 1.15,
  )
  scene.add(hemiLight)
  const keyDirLight = new THREE.DirectionalLight(0xeef4ff, topo.openSky ? 1.55 : 1.32)
  keyDirLight.position.set(14, 28, 18)
  scene.add(keyDirLight)

  const sconcePool = new SconceLightPool(scene, palette.sconceLight)
  const playerTorchLight = new THREE.PointLight(0xffbe6b, 3.85, 18.5, 1.35)
  scene.add(playerTorchLight)

  // ── 1. 構建靜態高精度模組化 3D 拱廊建築（InstancedMesh 極低 Draw Call） ──
  const dummy = new THREE.Object3D()
  const cellSize = DUNGEON_CELL_SIZE
  const wallH = DUNGEON_WALL_HEIGHT

  // 1a. 青石地磚地板
  const floorGeo = new THREE.BoxGeometry(cellSize, 0.24, cellSize)
  disposables.push(floorGeo)
  const floorInst = new THREE.InstancedMesh(floorGeo, mats.floorMat, Math.max(1, topo.walkableCells.length))
  topo.walkableCells.forEach((c, idx) => {
    dummy.position.set(c.wx, -0.12, c.wz)
    dummy.rotation.set(0, ((c.gx + c.gy) % 4) * (Math.PI * 0.5), 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    floorInst.setMatrixAt(idx, dummy.matrix)
  })
  floorInst.instanceMatrix.needsUpdate = true
  scene.add(floorInst)

  // 1b. 全樓層封閉哥德藻井石拱頂天花板（厚石頂板 + 十字石樑藻井 + 拱心石雕，絕不露天懸空）
  {
    const nCells = Math.max(1, topo.walkableCells.length)
    const ceilInst = new THREE.InstancedMesh(floorGeo, mats.ceilMat, nCells)
    const ribBeamNSGeo = new THREE.BoxGeometry(0.28, 0.24, cellSize + 0.04)
    const ribBeamEWGeo = new THREE.BoxGeometry(cellSize + 0.04, 0.24, 0.28)
    const keystoneGeo = new THREE.CylinderGeometry(0.32, 0.26, 0.30, 8)
    const ribNSInst = new THREE.InstancedMesh(ribBeamNSGeo, mats.trimMat, nCells)
    const ribEWInst = new THREE.InstancedMesh(ribBeamEWGeo, mats.trimMat, nCells)
    const keyInst = new THREE.InstancedMesh(keystoneGeo, mats.trimMat, nCells)
    disposables.push(ceilInst, ribBeamNSGeo, ribBeamEWGeo, keystoneGeo, ribNSInst, ribEWInst, keyInst)

    topo.walkableCells.forEach((c, idx) => {
      dummy.position.set(c.wx, wallH * 1.18, c.wz)
      dummy.rotation.set(0, ((c.gx + c.gy) % 2) * (Math.PI * 0.5), 0)
      dummy.scale.set(1.03, 1, 1.03)
      dummy.updateMatrix()
      ceilInst.setMatrixAt(idx, dummy.matrix)

      dummy.position.set(c.wx, wallH * 1.13, c.wz)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      ribNSInst.setMatrixAt(idx, dummy.matrix)
      ribEWInst.setMatrixAt(idx, dummy.matrix)
      keyInst.setMatrixAt(idx, dummy.matrix)
    })
    ceilInst.instanceMatrix.needsUpdate = true
    ribNSInst.instanceMatrix.needsUpdate = true
    ribEWInst.instanceMatrix.needsUpdate = true
    keyInst.instanceMatrix.needsUpdate = true
    scene.add(ceilInst, ribNSInst, ribEWInst, keyInst)
  }

  // 1c. 主軸紅金雙滾邊刺繡禮拜堂長毯（自動對齊走廊走向與轉角無縫拼接）
  if (topo.carpets.length > 0) {
    const carpetW = cellSize * 0.48
    const carpetSegs: { x: number; z: number; sx: number; sz: number; rotY: number }[] = []
    const halfSpan = (cellSize - carpetW) * 0.25 + 0.02
    const armLen = (cellSize - carpetW) * 0.5 + 0.04
    for (const cp of topo.carpets) {
      // 中心方墊
      carpetSegs.push({ x: cp.wx, z: cp.wz, sx: carpetW, sz: carpetW, rotY: 0 })
      if (cp.connectN) carpetSegs.push({ x: cp.wx, z: cp.wz - carpetW * 0.5 - armLen * 0.5 + 0.02, sx: carpetW, sz: armLen, rotY: 0 })
      if (cp.connectS) carpetSegs.push({ x: cp.wx, z: cp.wz + carpetW * 0.5 + armLen * 0.5 - 0.02, sx: carpetW, sz: armLen, rotY: 0 })
      if (cp.connectW) carpetSegs.push({ x: cp.wx - carpetW * 0.5 - armLen * 0.5 + 0.02, z: cp.wz, sx: carpetW, sz: armLen, rotY: Math.PI * 0.5 })
      if (cp.connectE) carpetSegs.push({ x: cp.wx + carpetW * 0.5 + armLen * 0.5 - 0.02, z: cp.wz, sx: carpetW, sz: armLen, rotY: Math.PI * 0.5 })
      void halfSpan
    }
    const unitCarpetGeo = new THREE.BoxGeometry(1, 0.026, 1)
    disposables.push(unitCarpetGeo)
    const carpetInst = new THREE.InstancedMesh(unitCarpetGeo, mats.carpetMat, carpetSegs.length)
    carpetSegs.forEach((seg, idx) => {
      dummy.position.set(seg.x, 0.014, seg.z)
      dummy.rotation.set(0, seg.rotY, 0)
      dummy.scale.set(seg.sx, 1, seg.sz)
      dummy.updateMatrix()
      carpetInst.setMatrixAt(idx, dummy.matrix)
    })
    carpetInst.instanceMatrix.needsUpdate = true
    scene.add(carpetInst)
  }

  // 1d. 精雕石牆、壁柱與側向深青幽光盲拱門（模仿概念圖右側側門階梯與青霧）
  const solidWalls = topo.walls.filter((w) => !w.hasAlcoveArch)
  const alcoveWalls = topo.walls.filter((w) => w.hasAlcoveArch)

  const wallGeo = new THREE.BoxGeometry(cellSize + 0.04, wallH * 1.18, 0.34)
  disposables.push(wallGeo)
  if (solidWalls.length > 0) {
    const wallInst = new THREE.InstancedMesh(wallGeo, mats.wallMat, solidWalls.length)
    solidWalls.forEach((w, idx) => {
      dummy.position.set(w.wx, wallH * 0.59, w.wz)
      dummy.rotation.set(0, w.rotY, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      wallInst.setMatrixAt(idx, dummy.matrix)
    })
    wallInst.instanceMatrix.needsUpdate = true
    scene.add(wallInst)
  }

  // 1d-2. 哥德尖拱彩繪玻璃高側花窗（雕花石窗台、雙側細石柱、哥德尖拱窗楣與鉛條彩繪玻璃）
  const windowWalls = topo.walls.filter((w) => w.hasWindow)
  void alcoveWalls
  if (windowWalls.length > 0) {
    const sillGeo = new THREE.BoxGeometry(1.58, 0.14, 0.24)
    const jambColGeo = new THREE.CylinderGeometry(0.08, 0.09, 1.82, 8)
    const gableBarGeo = new THREE.BoxGeometry(0.92, 0.12, 0.22)
    const glassPaneGeo = new THREE.PlaneGeometry(1.36, 2.52)
    const sillInst = new THREE.InstancedMesh(sillGeo, mats.trimMat, windowWalls.length)
    const jambInst = new THREE.InstancedMesh(jambColGeo, mats.trimMat, windowWalls.length * 2)
    const gableInst = new THREE.InstancedMesh(gableBarGeo, mats.trimMat, windowWalls.length * 2)
    const glassInst = new THREE.InstancedMesh(glassPaneGeo, mats.lancetGlassMat, windowWalls.length)
    disposables.push(sillGeo, jambColGeo, gableBarGeo, glassPaneGeo, sillInst, jambInst, gableInst, glassInst)

    windowWalls.forEach((ww, idx) => {
      const nx = Math.sin(ww.rotY)
      const nz = Math.cos(ww.rotY)
      const tx = Math.cos(ww.rotY)
      const tz = -Math.sin(ww.rotY)

      dummy.position.set(ww.wx + nx * 0.22, 1.62, ww.wz + nz * 0.22)
      dummy.rotation.set(0, ww.rotY, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      sillInst.setMatrixAt(idx, dummy.matrix)

      for (const side of [-1, 1]) {
        dummy.position.set(ww.wx + nx * 0.22 + tx * side * 0.66, 2.56, ww.wz + nz * 0.22 + tz * side * 0.66)
        dummy.rotation.set(0, ww.rotY, 0)
        dummy.updateMatrix()
        jambInst.setMatrixAt(idx * 2 + (side < 0 ? 0 : 1), dummy.matrix)

        dummy.position.set(ww.wx + nx * 0.22 + tx * side * 0.34, 3.74, ww.wz + nz * 0.22 + tz * side * 0.34)
        dummy.rotation.set(0, ww.rotY, -side * 0.62)
        dummy.updateMatrix()
        gableInst.setMatrixAt(idx * 2 + (side < 0 ? 0 : 1), dummy.matrix)
      }

      dummy.position.set(ww.wx + nx * 0.20, 2.86, ww.wz + nz * 0.20)
      dummy.rotation.set(0, ww.rotY, 0)
      dummy.updateMatrix()
      glassInst.setMatrixAt(idx, dummy.matrix)

      sconcePool.addAnchor(ww.wx + nx * 0.75, 2.95, ww.wz + nz * 0.75, 2.9)
    })
    sillInst.instanceMatrix.needsUpdate = true
    jambInst.instanceMatrix.needsUpdate = true
    gableInst.instanceMatrix.needsUpdate = true
    glassInst.instanceMatrix.needsUpdate = true
    scene.add(sillInst, jambInst, gableInst, glassInst)
  }

  // 壁柱與柱頭柱礎（Pilasters）
  const pilasterGeo = new THREE.BoxGeometry(0.46, wallH * 1.12, 0.48)
  const capitalGeo = new THREE.BoxGeometry(0.64, 0.24, 0.64)
  disposables.push(pilasterGeo, capitalGeo)
  if (topo.walls.length > 0) {
    const pilInst = new THREE.InstancedMesh(pilasterGeo, mats.trimMat, topo.walls.length)
    const capInst = new THREE.InstancedMesh(capitalGeo, mats.trimMat, topo.walls.length * 2)
    topo.walls.forEach((w, idx) => {
      const isNS = w.dir === 'N' || w.dir === 'S'
      const px = isNS ? w.wx - cellSize * 0.5 : w.wx
      const pz = isNS ? w.wz : w.wz - cellSize * 0.5
      dummy.position.set(px, wallH * 0.56, pz)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      pilInst.setMatrixAt(idx, dummy.matrix)

      // 柱礎
      dummy.position.set(px, 0.14, pz)
      dummy.updateMatrix()
      capInst.setMatrixAt(idx * 2, dummy.matrix)
      // 柱頭
      dummy.position.set(px, wallH * 0.64, pz)
      dummy.updateMatrix()
      capInst.setMatrixAt(idx * 2 + 1, dummy.matrix)
    })
    pilInst.instanceMatrix.needsUpdate = true
    capInst.instanceMatrix.needsUpdate = true
    scene.add(pilInst, capInst)
  }

  // 1e. 哥德／生態石拱券肋架（Ribbed Barrel Arches）與八大生態專屬 3D 雕塑
  if (topo.arches.length > 0) {
    const archGeo = createRibbedArchGeo(palette)
    const archInst = new THREE.InstancedMesh(archGeo, mats.trimMat, topo.arches.length)
    disposables.push(archGeo, archInst)
    topo.arches.forEach((a, idx) => {
      dummy.position.set(a.wx, 0, a.wz)
      dummy.rotation.set(0, a.axis === 'EW' ? Math.PI * 0.5 : 0, 0)
      dummy.scale.set(1, topo.openSky && idx % 2 === 1 ? 0.88 : 1, 1)
      dummy.updateMatrix()
      archInst.setMatrixAt(idx, dummy.matrix)
    })
    archInst.instanceMatrix.needsUpdate = true
    scene.add(archInst)
  }
  const animHalos: THREE.Object3D[] = []
  buildBiomeSignatureDecor(scene, topo, palette, mats, disposables, animHalos)

  // 1f. 壁掛鐵藝燭台、象牙蠟燭與跳動像素火苗（Sconces + Animated Flames）
  const flameBillboards: { mesh: THREE.Mesh; baseY: number; phase: number }[] = []
  if (topo.sconces.length > 0) {
    const bracketGeo = new THREE.BoxGeometry(0.14, 0.18, 0.32)
    const candleGeo = new THREE.CylinderGeometry(0.075, 0.088, 0.42, 8)
    const waxMat = new THREE.MeshStandardMaterial({
      color: 0xf5e2bc,
      emissive: new THREE.Color(palette.sconceLight),
      emissiveIntensity: 0.38,
      roughness: 0.6,
    })
    const flameGeo = new THREE.PlaneGeometry(0.36, 0.52)
    disposables.push(bracketGeo, candleGeo, waxMat, flameGeo)

    const bracketInst = new THREE.InstancedMesh(bracketGeo, mats.woodIronMat, topo.sconces.length)
    const candleInst = new THREE.InstancedMesh(candleGeo, waxMat, topo.sconces.length)

    topo.sconces.forEach((sc, idx) => {
      const rotY = Math.atan2(sc.normalX, sc.normalZ)
      dummy.position.set(sc.wx - sc.normalX * 0.12, sc.wy - 0.18, sc.wz - sc.normalZ * 0.12)
      dummy.rotation.set(0, rotY, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      bracketInst.setMatrixAt(idx, dummy.matrix)

      dummy.position.set(sc.wx, sc.wy + 0.04, sc.wz)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      candleInst.setMatrixAt(idx, dummy.matrix)

      const fm = new THREE.Mesh(flameGeo, mats.flameMat)
      fm.position.set(sc.wx, sc.wy + 0.42, sc.wz)
      scene.add(fm)
      flameBillboards.push({ mesh: fm, baseY: sc.wy + 0.42, phase: idx * 1.37 })

      sconcePool.addAnchor(sc.wx + sc.normalX * 0.18, sc.wy + 0.35, sc.wz + sc.normalZ * 0.18, 3.1)
    })
    bracketInst.instanceMatrix.needsUpdate = true
    candleInst.instanceMatrix.needsUpdate = true
    scene.add(bracketInst, candleInst)
  }

  // 1g. 哥德側高窗斜射天光光束 + 聖殿終點玫瑰花窗與四級石祭壇
  const godRayMats: THREE.ShaderMaterial[] = []
  if (windowWalls.length > 0) {
    const winRayMat = createGodRayMaterial(palette.roseGlow, 0.14)
    const winBeamGeo = new THREE.CylinderGeometry(0.52, 1.35, 3.85, 12, 1, true)
    godRayMats.push(winRayMat)
    disposables.push(winRayMat, winBeamGeo)
    for (const ww of windowWalls) {
      const beamPivot = new THREE.Group()
      beamPivot.position.set(ww.wx, 2.85, ww.wz)
      beamPivot.rotation.y = ww.rotY
      const beamMesh = new THREE.Mesh(winBeamGeo, winRayMat)
      beamMesh.position.set(0, -1.25, 1.38)
      beamMesh.rotation.x = -0.68
      beamPivot.add(beamMesh)
      scene.add(beamPivot)
    }
  }
  if (topo.roseWindow) {
    const rw = topo.roseWindow
    const rwGroup = new THREE.Group()
    rwGroup.position.set(rw.wx, rw.wy, rw.wz)
    rwGroup.rotation.y = rw.rotY

    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.13, 8, 20), mats.trimMat)
    const discMesh = new THREE.Mesh(new THREE.CircleGeometry(0.98, 20), mats.roseGlassMat)
    disposables.push(ringMesh.geometry, discMesh.geometry)
    discMesh.position.z = 0.2
    ringMesh.position.z = 0.22
    rwGroup.add(discMesh, ringMesh)

    // 體積光束斜射入長毯終點
    const rayMat = createGodRayMaterial(palette.roseGlow, 0.25)
    godRayMats.push(rayMat)
    disposables.push(rayMat)
    const coneGeo = new THREE.CylinderGeometry(0.92, 2.35, 6.2, 16, 1, true)
    disposables.push(coneGeo)
    const rayCone = new THREE.Mesh(coneGeo, rayMat)
    rayCone.position.set(0, -1.65, 2.35)
    rayCone.rotation.x = -0.78
    rwGroup.add(rayCone)

    // 玫瑰花窗下方的四級石階基座
    for (let st = 0; st < 4; st++) {
      const stepW = cellSize * 0.86 - st * 0.22
      const stepD = 1.45 - st * 0.28
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(stepW, 0.16, stepD), mats.trimMat)
      disposables.push(stepMesh.geometry)
      stepMesh.position.set(0, -rw.wy + 0.08 + st * 0.16, 0.72)
      rwGroup.add(stepMesh)
    }

    sconcePool.addAnchor(rw.wx + Math.sin(rw.rotY) * 1.1, rw.wy - 0.6, rw.wz + Math.cos(rw.rotY) * 1.1, 4.2)
    scene.add(rwGroup)
  }

  // ── 2. 物理引擎初始化 + 吊燈單擺 + 可擊碎木箱／酒桶／陶罐 ──
  const startW = gridToWorld(opts.startGrid.x, opts.startGrid.y)
  const physics = new DungeonPhysicsWorld(scene, new THREE.Vector3(startW.wx, 0, startW.wz))
  void physics.init(topo)
  const rig: OtsCameraRigState = createOtsCameraRig(topo.initialYaw)

  // 懸掛擺動鐵藝吊燈
  for (const ch of topo.chandeliers) {
    const pivot = new THREE.Group()
    pivot.position.set(ch.wx, ch.wy, ch.wz)
    const chainMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.55, 6), mats.woodIronMat)
    chainMesh.position.y = -0.78
    const wheelMesh = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.06, 6, 12), mats.woodIronMat)
    wheelMesh.rotation.x = Math.PI * 0.5
    wheelMesh.position.y = -1.56
    disposables.push(chainMesh.geometry, wheelMesh.geometry)
    pivot.add(chainMesh, wheelMesh)
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2
      const fm = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.36), mats.flameMat)
      disposables.push(fm.geometry)
      fm.position.set(Math.cos(a) * 0.48, -1.36, Math.sin(a) * 0.48)
      pivot.add(fm)
      flameBillboards.push({ mesh: fm, baseY: -1.36, phase: k * 1.7 + ch.gx })
    }
    scene.add(pivot)
    physics.registerChandelier(ch.id, pivot, ch.wx, ch.wy, ch.wz)
  }

  // 牆邊可物理擊碎的木箱、酒桶與古陶罐
  const activeBreakables = new Map<string, { spec: (typeof topo.breakables)[number]; mesh: THREE.Object3D }>()
  const crateGeo = new THREE.BoxGeometry(0.64, 0.64, 0.64)
  const barrelGeo = new THREE.CylinderGeometry(0.32, 0.35, 0.76, 10)
  const urnBodyGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.66, 10)
  const urnNeckGeo = new THREE.CylinderGeometry(0.18, 0.13, 0.2, 10)
  const urnMat = new THREE.MeshStandardMaterial({ color: 0xa86448, roughness: 0.72 })
  disposables.push(crateGeo, barrelGeo, urnBodyGeo, urnNeckGeo, urnMat)

  for (const brk of topo.breakables) {
    let obj: THREE.Object3D
    if (brk.kind === 'crate') {
      const m = new THREE.Mesh(crateGeo, mats.woodIronMat)
      m.position.set(brk.wx, 0.32, brk.wz)
      m.rotation.y = brk.rotY
      obj = m
    } else if (brk.kind === 'barrel') {
      const m = new THREE.Mesh(barrelGeo, mats.woodIronMat)
      m.position.set(brk.wx, 0.38, brk.wz)
      m.rotation.y = brk.rotY
      obj = m
    } else {
      const g = new THREE.Group()
      g.position.set(brk.wx, 0, brk.wz)
      const b1 = new THREE.Mesh(urnBodyGeo, urnMat)
      b1.position.y = 0.33
      const b2 = new THREE.Mesh(urnNeckGeo, urnMat)
      b2.position.y = 0.72
      g.add(b1, b2)
      obj = g
    }
    scene.add(obj)
    activeBreakables.set(brk.id, { spec: brk, mesh: obj })
  }

  function smashBreakable(id: string) {
    const entry = activeBreakables.get(id)
    if (!entry) return
    scene.remove(entry.mesh)
    activeBreakables.delete(id)
    physics.shatterProp(id, entry.spec.wx, entry.spec.wz, entry.spec.kind)
    rig.shakeMag = Math.max(rig.shakeMag, 0.045)
    opts.onBreakPropFeedback?.(entry.spec.kind)
  }

  // ── 3. 主角與隨行隊友 2.5D 高清像素精靈（越肩左下前景對齊 + 腳底接觸陰影） ──
  const spritePlaneGeo = new THREE.PlaneGeometry(1.56, 1.56)
  const shadowDiscGeo = new THREE.CircleGeometry(0.46, 16)
  const shadowDiscMat = new THREE.MeshBasicMaterial({
    color: 0x05070c,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  })
  disposables.push(spritePlaneGeo, shadowDiscGeo, shadowDiscMat)

  function createCharacterBillboard(spriteId: string) {
    const group = new THREE.Group()
    const initTex = spriteCache.get(charSpriteUrl(spriteId, 'idle_up'))
    const mat = new THREE.MeshStandardMaterial({
      map: initTex,
      alphaTest: 0.45,
      transparent: false,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.02,
    })
    const mesh = new THREE.Mesh(spritePlaneGeo, mat)
    mesh.position.y = 0.78
    const shadow = new THREE.Mesh(shadowDiscGeo, shadowDiscMat)
    shadow.rotation.x = -Math.PI * 0.5
    shadow.position.y = 0.02
    group.add(shadow, mesh)
    scene.add(group)
    disposables.push(mat)
    return {
      group,
      mesh,
      mat,
      spriteId,
      dir: 'up' as SpriteDir,
      facingX: -Math.sin(topo.initialYaw),
      facingZ: -Math.cos(topo.initialYaw),
      currentUrl: '',
    }
  }

  const heroActor = createCharacterBillboard(opts.leaderSprite)
  heroActor.group.position.copy(physics.heroPos)

  // 專用 3D 世界空間（公尺制）同行隊伍麵包屑跟隨佇列（支援最多 5 名同行隊友緊隨主角身後）
  const FOLLOWER_GAP_M = 1.38
  let followerActors: ReturnType<typeof createCharacterBillboard>[] = []
  let worldTrail: { wx: number; wz: number }[] = []

  function isCellWalkable(gx: number, gy: number): boolean {
    if (gx < 0 || gy < 0 || gx >= opts.area.width || gy >= opts.area.height) return false
    return walkable(opts.area.cells[gy * opts.area.width + gx])
  }

  function isWorldPosWalkable(wx: number, wz: number): boolean {
    const g = worldToGrid(wx, wz)
    return isCellWalkable(g.gx, g.gy)
  }

  function seedWorldFollowerTrail(hx: number, hz: number, fx: number, fz: number) {
    worldTrail = [{ wx: hx, wz: hz }]
    const bx = -fx
    const bz = -fz
    const rx = -fz
    const rz = fx
    // 優先沿主角正後方排開，若正後方貼牆則自動沿走廊左右/前方可通行方向展開，絕不卡入牆外 (0,0)
    const dirs: [number, number][] = [
      [bx, bz],
      [bx * 0.7 + rx * 0.7, bz * 0.7 + rz * 0.7],
      [bx * 0.7 - rx * 0.7, bz * 0.7 - rz * 0.7],
      [rx, rz],
      [-rx, -rz],
      [fx, fz],
    ]
    let chosen: [number, number] = [bx, bz]
    for (const [dx, dz] of dirs) {
      if (isWorldPosWalkable(hx + dx * 1.3, hz + dz * 1.3)) {
        chosen = [dx, dz]
        break
      }
    }
    let cx = hx
    let cz = hz
    const stepM = 0.35
    for (let i = 1; i <= 26; i++) {
      const nx = cx + chosen[0] * stepM
      const nz = cz + chosen[1] * stepM
      if (isWorldPosWalkable(nx, nz)) {
        cx = nx
        cz = nz
      }
      worldTrail.push({ wx: cx, wz: cz })
    }
    followerActors.forEach((fa, idx) => {
      const pt = sampleWorldTrail(FOLLOWER_GAP_M * (idx + 1))
      const sideJitter = ((idx % 2 === 0 ? 1 : -1) * 0.32)
      const px = pt.wx + rx * sideJitter
      const pz = pt.wz + rz * sideJitter
      fa.group.position.set(isWorldPosWalkable(px, pz) ? px : pt.wx, 0, isWorldPosWalkable(px, pz) ? pz : pt.wz)
      fa.facingX = fx
      fa.facingZ = fz
    })
  }

  function pushWorldTrail(hx: number, hz: number) {
    const head = worldTrail[0]
    if (!head) {
      worldTrail.unshift({ wx: hx, wz: hz })
      return
    }
    if (Math.hypot(hx - head.wx, hz - head.wz) < 0.08) return
    worldTrail.unshift({ wx: hx, wz: hz })
    if (worldTrail.length > 90) worldTrail.length = 90
  }

  function sampleWorldTrail(distMeters: number): { wx: number; wz: number } {
    if (worldTrail.length === 0) return { wx: physics.heroPos.x, wz: physics.heroPos.z }
    let acc = 0
    for (let i = 1; i < worldTrail.length; i++) {
      const a = worldTrail[i - 1]!
      const b = worldTrail[i]!
      const seg = Math.hypot(b.wx - a.wx, b.wz - a.wz)
      if (acc + seg >= distMeters && seg > 1e-4) {
        const t = (distMeters - acc) / seg
        return { wx: a.wx + (b.wx - a.wx) * t, wz: a.wz + (b.wz - a.wz) * t }
      }
      acc += seg
    }
    return worldTrail[worldTrail.length - 1]!
  }

  function rebuildFollowers(sprites: string[]) {
    for (const old of followerActors) {
      scene.remove(old.group)
    }
    followerActors = sprites.slice(0, 5).map((sid) => createCharacterBillboard(sid))
    seedWorldFollowerTrail(physics.heroPos.x, physics.heroPos.z, heroActor.facingX, heroActor.facingZ)
  }

  rebuildFollowers(opts.followerSprites)

  // ── 4. 動態地牢事件與活體魔物實體池（寶箱／陷阱／採集／安全房／樓梯／劇情祭壇／怪物與層主） ──
  const dynamicRoot = new THREE.Group()
  scene.add(dynamicRoot)

  const chests = new Map<string, ChestVisualEntry>()
  const traps = new Map<string, TrapVisualEntry>()
  const resources = new Map<string, ResourceVisualEntry>()
  const searchProps = new Map<string, SearchPropVisualEntry>()
  const npcs = new Map<string, NpcVisualEntry>()
  const monsters = new Map<string, MonsterVisualEntry>()
  const markers = new Map<string, SetpieceMarkerEntry>()

  function syncDynamicWorld(liveArea: Area) {
    const flags = opts.getFlags?.()
    const seenMonsters = new Set<string>()
    const seenMarkers = new Set<string>()
    const seenSearchProps = new Set<string>()
    const seenNpcs = new Set<string>()

    for (let gy = 0; gy < liveArea.height; gy++) {
      for (let gx = 0; gx < liveArea.width; gx++) {
        const c = liveArea.cells[gy * liveArea.width + gx]
        if (!c) continue
        const isWalkCell = walkable(c)
        const isWeaponRack = c.kind === 'weapon_rack'
        const isSearchPropCell = SEARCHABLE_PROPS.has(c.kind)
        if (!isWalkCell && !isWeaponRack && !isSearchPropCell) continue
        const { wx, wz } = gridToWorld(gx, gy)
        const cKey = `${gx},${gy}`

      // (A) 寶箱（含上鎖寶箱與擬態寶箱）：開啟後播放開蓋動畫與物理金幣噴泉！
      if (c.kind === 'chest' || chests.has(cKey)) {
        let ch = chests.get(cKey)
        if (!ch && c.kind === 'chest') {
          const group = new THREE.Group()
          group.position.set(wx, 0, wz)
          // 石台基座
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.22, 0.86), mats.trimMat)
          plinth.position.y = 0.11
          // 箱體
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.44, 0.58), mats.woodIronMat)
          box.position.y = 0.44
          // 鉸鏈箱蓋樞軸
          const lidPivot = new THREE.Group()
          lidPivot.position.set(0, 0.66, -0.28)
          const lid = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.22, 0.6), mats.woodIronMat)
          lid.position.set(0, 0.11, 0.28)
          lidPivot.add(lid)
          // 金屬鎖頭
          const lockMat = new THREE.MeshStandardMaterial({
            color: c.lock ? 0xffc845 : 0x9aa5b4,
            emissive: c.lock ? 0x6b4c08 : 0x000000,
            metalness: 0.85,
            roughness: 0.25,
          })
          const lockMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.08), lockMat)
          lockMesh.position.set(0, 0.58, 0.31)
          disposables.push(plinth.geometry, box.geometry, lid.geometry, lockMesh.geometry, lockMat)
          group.add(plinth, box, lidPivot, lockMesh)
          dynamicRoot.add(group)
          physics.registerChestCollider(cKey, wx, wz)
          ch = {
            key: cKey,
            gx,
            gy,
            wx,
            wz,
            group,
            lidPivot,
            lockMesh,
            opened: !!c.done,
            lidAngle: c.done ? -1.85 : 0,
            isMimic: !!c.mimic,
          }
          lidPivot.rotation.x = ch.lidAngle
          chests.set(cKey, ch)
        }
        if (ch) {
          ch.lockMesh.visible = !!c.lock && !c.done
          const nowOpened = !!c.done || c.kind !== 'chest'
          if (nowOpened && !ch.opened) {
            ch.opened = true
            physics.removeChestCollider(cKey)
            if (c.kind === 'chest') {
              physics.spawnLootFountain(wx, wz, 16)
              rig.shakeMag = Math.max(rig.shakeMag, 0.035)
            }
          }
        }
      }

      // (B) 壓力板陷阱（隊伍最高靈巧斥候靠近時被動高亮琥珀色警示邊框；踩中時下沉並爆出暗箭！）
      if (c.kind === 'trap' || traps.has(cKey)) {
        let tr = traps.get(cKey)
        if (!tr && c.kind === 'trap') {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.05, 1.18), mats.trimMat)
          plate.position.set(wx, c.done ? -0.035 : 0.022, wz)
          const warnMat = new THREE.MeshBasicMaterial({
            color: 0xffa62b,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
          const warningRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.76, 4), warnMat)
          warningRing.rotation.x = -Math.PI * 0.5
          warningRing.rotation.z = Math.PI * 0.25
          warningRing.position.set(wx, 0.04, wz)
          disposables.push(plate.geometry, warningRing.geometry, warnMat)
          dynamicRoot.add(plate, warningRing)
          tr = {
            key: cKey,
            gx,
            gy,
            wx,
            wz,
            plate,
            warningRing,
            sprung: !!c.done,
            depressY: c.done ? -0.035 : 0.022,
          }
          traps.set(cKey, tr)
        }
        if (tr && c.done && !tr.sprung) {
          tr.sprung = true
          tr.depressY = -0.042
          physics.spawnTrapBurst(wx, wz)
          rig.shakeMag = Math.max(rig.shakeMag, 0.095)
        }
      }

      // (C) 採集點（晶礦簇／夜光蘑菇／螢光苔蘚／古錢堆）
      if (c.kind === 'resource' || resources.has(cKey)) {
        let rs = resources.get(cKey)
        if (!rs && c.kind === 'resource') {
          const group = new THREE.Group()
          group.position.set(wx + 0.52, 0, wz + 0.36)
          const item = c.item ?? '晶礦'
          const isCoin = item.includes('錢') || item.includes('幣')
          const isShroom = item.includes('菇') || item.includes('草') || item.includes('花')
          const col = isCoin ? 0xffcf4d : isShroom ? 0x62f5c8 : palette.sporeColor
          const nodeMat = new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.72,
            roughness: 0.28,
            metalness: isCoin ? 0.8 : 0.15,
          })
          disposables.push(nodeMat)
          for (let k = 0; k < 4; k++) {
            const h = 0.28 + (k % 3) * 0.16
            const crystal = new THREE.Mesh(
              isCoin ? new THREE.CylinderGeometry(0.16, 0.18, 0.09, 10) : new THREE.ConeGeometry(0.14, h, 6),
              nodeMat,
            )
            disposables.push(crystal.geometry)
            crystal.position.set((k - 1.5) * 0.2, h * 0.5, ((k * 7) % 3 - 1) * 0.16)
            crystal.rotation.z = (k - 1.5) * 0.18
            group.add(crystal)
          }
          dynamicRoot.add(group)
          rs = { key: cKey, gx, gy, wx: wx + 0.52, wz: wz + 0.36, item, group, depleted: !!c.done }
          group.visible = !rs.depleted
          resources.set(cKey, rs)
        }
        if (rs && c.done && !rs.depleted) {
          rs.depleted = true
          rs.group.visible = false
          physics.spawnLootFountain(rs.wx, rs.wz, 7)
        }
      }

      // (D) 活體魔物、精英強敵、層主 Boss 與委託目標怪
      const questMon = c.kind === 'quest' && !c.done ? opts.resolveQuestMonster(gx, gy, c) : null
      const rawGroup = questMon?.group ?? (!c.done && (c.kind === 'encounter' || c.kind === 'elite' || c.kind === 'boss') ? c.group : undefined)
      const validGroup = rawGroup?.filter(([id]) => !!enemies[id])
      if (validGroup && validGroup.length > 0 && !c.done) {
        seenMonsters.add(cKey)
        const leadId = validGroup[0]![0]
        const def = enemies[leadId]
        const total = validGroup.reduce((s, [, n]) => s + n, 0)
        const tier: 'monster' | 'elite' | 'boss' =
          c.kind === 'boss' ? 'boss' : c.kind === 'elite' ? 'elite' : 'monster'
        let mv = monsters.get(cKey)
        if (!mv) {
          if (hasPixelMonsterSprite(leadId)) preloadPixelMonsterSprites(leadId, { mapOnly: true })
          const group = new THREE.Group()
          group.position.set(wx, tier === 'boss' ? 0.55 : 0, wz)
          const scale = tier === 'boss' ? 3.95 : tier === 'elite' ? 3.05 : 2.45
          const mGeo = new THREE.PlaneGeometry(scale, scale)
          const url = resolveMonsterBillboardUrl(leadId, 'down', false, !!c.skirmish)
          const initMonTex = spriteCache.get(url)
          const spriteMat = new THREE.MeshStandardMaterial({
            map: initMonTex,
            emissive: 0xffffff,
            emissiveMap: initMonTex,
            emissiveIntensity: 0.65,
            alphaTest: 0.35,
            side: THREE.DoubleSide,
            roughness: 0.78,
          })
          const spriteMesh = new THREE.Mesh(mGeo, spriteMat)
          spriteMesh.frustumCulled = false
          spriteMesh.position.y = scale * 0.5
          const ringColor = tier === 'boss' ? 0xffbf3c : tier === 'elite' ? 0xff495c : 0xe07a5f
          const ringMat = new THREE.MeshBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: 0.58,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
          const ringMesh = new THREE.Mesh(
            new THREE.RingGeometry(scale * 0.34, scale * 0.42, 24),
            ringMat,
          )
          ringMesh.rotation.x = -Math.PI * 0.5
          ringMesh.position.y = 0.03
          disposables.push(mGeo, spriteMat, ringMesh.geometry, ringMat)
          group.add(ringMesh, spriteMesh)
          dynamicRoot.add(group)
          mv = {
            key: cKey,
            gx,
            gy,
            baseWx: wx,
            baseWz: wz,
            wx,
            wz,
            leadId,
            name: questMon?.title ?? c.name ?? def?.name ?? '魔物',
            level: def?.level ?? 1,
            count: total,
            tier,
            hasSkirmish: !!c.skirmish?.allies?.length,
            group,
            spriteMesh,
            spriteMat,
            ringMat,
            dir: 'down',
            phase: (gx * 3.1 + gy * 1.7) % (Math.PI * 2),
            facingX: 0,
            facingZ: 1,
          }
          monsters.set(cKey, mv)
        } else {
          mv.count = total
          mv.hasSkirmish = !!c.skirmish?.allies?.length
        }
      }

      if (isSearchPropCell) {
        seenSearchProps.add(cKey)
        const alreadySearched = !!c.done || !!flags?.[searchedPropFlag(liveArea.key, gx, gy)]
        let sp = searchProps.get(cKey)
        if (!sp) {
          const group = new THREE.Group()
          group.position.set(wx, 0, wz)
          const propMesh = new THREE.Mesh(
            c.kind === 'barrel' || c.kind === 'well'
              ? new THREE.CylinderGeometry(0.38, 0.42, 0.8, 10)
              : new THREE.BoxGeometry(0.82, 0.76, 0.78),
            mats.woodIronMat,
          )
          propMesh.position.y = 0.39
          disposables.push(propMesh.geometry)
          group.add(propMesh)
          dynamicRoot.add(group)
          sp = { key: cKey, gx, gy, wx, wz, propName: c.name || cellName(c.kind), group, searched: alreadySearched }
          searchProps.set(cKey, sp)
        } else {
          sp.searched = alreadySearched
        }
      }

      // (E) 安全房篝火聖龕、出入口天光拱門、上下行旋轉石梯、跨區通道、武器架、劇情符文祭壇
      const hasStandaloneStoryNode = !!c.storyNode && !c.done && c.kind !== 'quest'
      const isStoryQuest = c.kind === 'quest' && !c.done && !questMon
      const markerKind: SetpieceMarkerEntry['kind'] | null =
        c.kind === 'safe'
          ? 'safe'
          : c.kind === 'stairs_down'
            ? 'stairs_down'
            : c.kind === 'stairs_up'
              ? 'stairs_up'
              : c.kind === 'exit'
                ? 'exit'
                : c.kind === 'link'
                  ? 'link'
                  : isWeaponRack
                    ? 'weapon_rack'
                    : isStoryQuest
                      ? 'quest'
                      : hasStandaloneStoryNode
                        ? 'story_node'
                        : c.kind === 'event' && !c.done
                          ? 'event'
                          : null

      if (markerKind) {
        const mKey = `${markerKind}:${cKey}`
        seenMarkers.add(mKey)
        if (!markers.has(mKey)) {
          const group = new THREE.Group()
          group.position.set(wx, 0, wz)
          let animMesh: THREE.Object3D | undefined
          let title = ''

          if (markerKind === 'safe') {
            title = c.done ? '安全房（已長休）' : '安全房聖火'
            const brazierBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.54, 0.34, 8), mats.trimMat)
            brazierBase.position.y = 0.17
            const brazierBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.36, 0.22, 8), mats.woodIronMat)
            brazierBowl.position.y = 0.42
            const fire = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.05), mats.flameMat)
            fire.position.y = 0.92
            disposables.push(brazierBase.geometry, brazierBowl.geometry, fire.geometry)
            group.add(brazierBase, brazierBowl, fire)
            flameBillboards.push({ mesh: fire, baseY: 0.92, phase: gx + gy })
            sconcePool.addAnchor(wx, 1.25, wz, 4.2)
          } else if (markerKind === 'stairs_down' || markerKind === 'stairs_up') {
            const down = markerKind === 'stairs_down'
            title = down ? '下行石階（深入下一層）' : '上行石階（返回上一層）'
            const curbL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 1.42), mats.trimMat)
            curbL.position.set(-0.72, 0.31, 0)
            const curbR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 1.42), mats.trimMat)
            curbR.position.set(0.72, 0.31, 0)
            group.add(curbL, curbR)
            disposables.push(curbL.geometry, curbR.geometry)
            for (let sIdx = 0; sIdx < 4; sIdx++) {
              const stMesh = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.16, 0.34), mats.trimMat)
              disposables.push(stMesh.geometry)
              stMesh.position.set(0, down ? 0.08 + (3 - sIdx) * 0.12 : 0.12 + sIdx * 0.18, -0.45 + sIdx * 0.3)
              group.add(stMesh)
            }
            const beaconMat = createGodRayMaterial(down ? palette.sconceLight : '#9ec5ff', 0.22)
            godRayMats.push(beaconMat)
            disposables.push(beaconMat)
            const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 2.8, 14, 1, true), beaconMat)
            disposables.push(beacon.geometry)
            beacon.position.y = 1.4
            group.add(beacon)
            animMesh = beacon
          } else if (markerKind === 'exit' || markerKind === 'link') {
            title = markerKind === 'link' ? opts.resolveLinkLabel?.(gx, gy, c) || c.name || '區域通道門扉' : '地下城入口門扉'
            const rayMat = createGodRayMaterial(markerKind === 'link' ? '#ffdca2' : '#cfe6ff', 0.2)
            godRayMats.push(rayMat)
            disposables.push(rayMat)
            const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.35, 4.2, 16, 1, true), rayMat)
            disposables.push(shaft.geometry)
            shaft.position.y = 2.1
            group.add(shaft)
            animMesh = shaft
          } else if (markerKind === 'weapon_rack') {
            title = c.name || '守軍武器架'
            const stand = new THREE.Mesh(new THREE.BoxGeometry(1.24, 1.35, 0.38), mats.woodIronMat)
            stand.position.y = 0.68
            disposables.push(stand.geometry)
            group.add(stand)
          } else {
            title = c.name || (markerKind === 'quest' || markerKind === 'story_node' ? '劇情任務節點' : '秘境線索異象')
            const altar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 0.78, 8), mats.trimMat)
            altar.position.y = 0.39
            const crystalMat = new THREE.MeshStandardMaterial({
              color: 0x67f5dc,
              emissive: 0x3adbb8,
              emissiveIntensity: 0.9,
              roughness: 0.2,
            })
            const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), crystalMat)
            crystal.position.y = 1.15
            disposables.push(altar.geometry, crystal.geometry, crystalMat)
            group.add(altar, crystal)
            animMesh = crystal
          }

          dynamicRoot.add(group)
          markers.set(mKey, { key: mKey, kind: markerKind, gx, gy, wx, wz, title, storyNode: c.storyNode, group, animMesh })
        }
      }
      }
    }

    let npcIdx = 0
    for (const spec of opts.getNpcs?.() ?? []) {
      seenNpcs.add(spec.id)
      const baseW = gridToWorld(spec.gx, spec.gy)
      const hostCell = liveArea.cells[spec.gy * liveArea.width + spec.gx]
      const busyTile = hostCell && hostCell.kind !== 'floor'
      const sideSign = npcIdx % 2 === 0 ? 1 : -1
      const wx = busyTile ? baseW.wx + 0.86 * sideSign : baseW.wx
      const wz = busyTile ? baseW.wz + 0.46 : baseW.wz
      npcIdx++
      let nv = npcs.get(spec.id)
      if (!nv) {
        const group = new THREE.Group()
        group.position.set(wx, 0, wz)
        const initUrl = charSpriteUrl(spec.spriteId, 'idle_down')
        const initNpcTex = spriteCache.get(initUrl)
        const spriteMat = new THREE.MeshStandardMaterial({
          map: initNpcTex,
          emissive: 0xffffff,
          emissiveMap: initNpcTex,
          emissiveIntensity: 0.62,
          alphaTest: 0.35,
          side: THREE.DoubleSide,
          roughness: 0.8,
        })
        const spriteMesh = new THREE.Mesh(spritePlaneGeo, spriteMat)
        spriteMesh.frustumCulled = false
        spriteMesh.position.y = 0.78
        const shadow = new THREE.Mesh(shadowDiscGeo, shadowDiscMat)
        shadow.rotation.x = -Math.PI * 0.5
        shadow.position.y = 0.02
        const badgeMat = new THREE.MeshBasicMaterial({
          color: spec.hostile ? 0xff4d5a : spec.hasQuest ? 0xffcf4a : 0x67e8f9,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 20), badgeMat)
        ring.rotation.x = -Math.PI * 0.5
        ring.position.y = 0.028
        disposables.push(spriteMat, badgeMat, ring.geometry)
        group.add(shadow, ring, spriteMesh)
        dynamicRoot.add(group)
        nv = {
          id: spec.id, name: spec.name, spriteId: spec.spriteId,
          gx: spec.gx, gy: spec.gy, wx, wz,
          hasQuest: !!spec.hasQuest, hostile: !!spec.hostile, subTitle: spec.subTitle,
          group, spriteMat, badgeMat, dir: 'down', currentUrl: initUrl,
        }
        npcs.set(spec.id, nv)
      } else {
        nv.gx = spec.gx; nv.gy = spec.gy; nv.wx = wx; nv.wz = wz
        nv.hasQuest = !!spec.hasQuest; nv.hostile = !!spec.hostile; nv.subTitle = spec.subTitle
        nv.group.position.set(wx, 0, wz)
      }
    }

    for (const [k, mv] of monsters) {
      if (!seenMonsters.has(k)) { dynamicRoot.remove(mv.group); monsters.delete(k) }
    }
    for (const [k, mk] of markers) {
      if (!seenMarkers.has(k)) { dynamicRoot.remove(mk.group); markers.delete(k) }
    }
    for (const [k, sp] of searchProps) {
      if (!seenSearchProps.has(k)) { dynamicRoot.remove(sp.group); searchProps.delete(k) }
    }
    for (const [id, nv] of npcs) {
      if (!seenNpcs.has(id)) { dynamicRoot.remove(nv.group); npcs.delete(id) }
    }
  }

  syncDynamicWorld(opts.area)

  // 3 层 GPU 像素粒子
  const xs = topo.walkableCells.map((c) => c.wx)
  const zs = topo.walkableCells.map((c) => c.wz)
  const bounds = {
    minX: (xs.length ? Math.min(...xs) : 0) - 2,
    maxX: (xs.length ? Math.max(...xs) : 0) + 2,
    minZ: (zs.length ? Math.min(...zs) : 0) - 2,
    maxZ: (zs.length ? Math.max(...zs) : 0) + 2,
  }
  const particles = new DungeonParticleSystem(palette, bounds, topo.sconces)
  scene.add(particles.group)
  disposables.push(particles)

  // ── 5. 鍵鼠與觸控狀態機（含多轉角 BFS 自動尋路與抵達自動互動） ──
  const keys = new Set<string>()
  const touchMove = { x: 0, y: 0 }
  let walkWaypoints: { wx: number; wz: number }[] = []
  let walkArriveCb: (() => void) | null = null
  let walkStuckTimer = 0
  let walkRefX = physics.heroPos.x
  let walkRefZ = physics.heroPos.z
  let dragPointerId: number | null = null
  let dragIsTouch = false
  let dragLastX = 0
  let dragLastY = 0
  let dragMoved = 0

  function cancelAutoWalk() {
    walkWaypoints = []
    walkArriveCb = null
    walkStuckTimer = 0
  }

  function startAutoWalk(gx: number, gy: number, walkOpts?: { solidMargin?: number; onArrive?: () => void }) {
    const curG = worldToGrid(physics.heroPos.x, physics.heroPos.z)
    const pts = computeDungeonWalkPath(opts.area, curG.gx, curG.gy, gx, gy, walkOpts?.solidMargin ?? 0)
    if (pts.length === 0) return
    walkWaypoints = pts
    walkArriveCb = walkOpts?.onArrive ?? null
    walkStuckTimer = 0
    walkRefX = physics.heroPos.x
    walkRefZ = physics.heroPos.z
  }

  const raycaster = new THREE.Raycaster()
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

  function onKeyDown(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    const code = e.code
    keys.add(code)
    if (code === 'Space' && !opts.isPaused()) {
      e.preventDefault()
      physics.triggerHop()
    } else if ((code === 'KeyE' || code === 'Enter') && !opts.isPaused() && currentNearAction) {
      e.preventDefault()
      cancelAutoWalk()
      opts.onTriggerAction(currentNearAction)
    } else if (code === 'KeyF' && !opts.isPaused()) {
      let bestId: string | null = null
      let bestD = 2.6
      for (const [id, b] of activeBreakables) {
        const d = Math.hypot(b.spec.wx - physics.heroPos.x, b.spec.wz - physics.heroPos.z)
        if (d < bestD) {
          bestD = d
          bestId = id
        }
      }
      if (bestId) {
        e.preventDefault()
        smashBreakable(bestId)
      } else if (currentNearAction?.kind === 'breakable' && currentNearAction.breakableId) {
        e.preventDefault()
        smashBreakable(currentNearAction.breakableId)
      }
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    keys.delete(e.code)
  }

  function onPointerDown(e: PointerEvent) {
    if (e.target !== renderer.domElement) return
    dragPointerId = e.pointerId
    dragIsTouch = e.pointerType === 'touch' || e.pointerType === 'pen' || !!opts.mobileMode
    dragLastX = e.clientX
    dragLastY = e.clientY
    dragMoved = 0
    try {
      renderer.domElement.setPointerCapture?.(e.pointerId)
    } catch {
      // 忽略部分行動端瀏覽器不支援 pointer capture 時的例外
    }
  }

  function onPointerMove(e: PointerEvent) {
    if (dragPointerId !== e.pointerId) return
    const dx = e.clientX - dragLastX
    const dy = e.clientY - dragLastY
    dragLastX = e.clientX
    dragLastY = e.clientY
    dragMoved += Math.hypot(dx, dy)
    if (dragMoved > 3) {
      const yawSens = dragIsTouch ? DUNGEON_TOUCH_YAW_SENS : DUNGEON_MOUSE_YAW_SENS
      const pitchSens = dragIsTouch ? DUNGEON_TOUCH_PITCH_SENS : DUNGEON_MOUSE_PITCH_SENS
      rig.targetYaw -= dx * yawSens
      rig.targetPitch = THREE.MathUtils.clamp(rig.targetPitch - dy * pitchSens, -0.36, 0.28)
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (dragPointerId !== e.pointerId) return
    try {
      renderer.domElement.releasePointerCapture?.(e.pointerId)
    } catch {
      // 忽略已遺失的 pointer capture
    }
    const isCancel = e.type === 'pointercancel'
    const tapSlop = dragIsTouch ? 10 : 6
    const wasClick = !isCancel && dragMoved <= tapSlop && (e.button === 0 || dragIsTouch)
    dragPointerId = null
    dragIsTouch = false
    if (!wasClick || opts.isPaused()) return

    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    raycaster.setFromCamera(ndc, camera)
    const collectCellActions = (cgx: number, cgy: number): DungeonNearAction[] => {
      const list: DungeonNearAction[] = []
      for (const mk of markers.values()) {
        if (mk.gx !== cgx || mk.gy !== cgy) continue
        list.push({
          id: mk.key, kind: mk.kind, title: mk.title, keyLabel: 'E', gx: mk.gx, gy: mk.gy, storyNode: mk.storyNode,
          hint: mk.kind === 'safe' ? '短休／安全房長休／無檢定撤離' : mk.kind === 'stairs_down' ? '踏入下一層深處' : mk.kind === 'stairs_up' ? '返回上一層' : mk.kind === 'exit' ? '離開地牢或切換故事模式' : '調查符文祭壇',
        })
      }
      for (const ch of chests.values()) {
        if (ch.opened || ch.gx !== cgx || ch.gy !== cgy) continue
        const cell = opts.area.cells[ch.gy * opts.area.width + ch.gx]
        const locked = !!cell?.lock
        list.push({
          id: `chest:${ch.key}`, kind: 'chest', gx: ch.gx, gy: ch.gy, keyLabel: 'E', locked,
          title: locked ? `上鎖寶箱（DC ${cell?.lock}）` : '開啟秘境寶箱',
          hint: locked ? '選擇開鎖／硬撬／研究機關' : '掀開箱蓋搜刮戰利品',
        })
      }
      for (const sp of searchProps.values()) {
        if (sp.searched || sp.gx !== cgx || sp.gy !== cgy) continue
        list.push({ id: `prop:${sp.key}`, kind: 'search_prop', title: `翻找【${sp.propName}】`, hint: '搜查陳設尋找物資', keyLabel: 'E', gx: sp.gx, gy: sp.gy })
      }
      for (const rs of resources.values()) {
        if (rs.depleted || rs.gx !== cgx || rs.gy !== cgy) continue
        list.push({ id: `res:${rs.key}`, kind: 'resource', title: `採集【${rs.item}】`, hint: '採集秘境素材', keyLabel: 'E', gx: rs.gx, gy: rs.gy })
      }
      for (const nv of npcs.values()) {
        if (nv.gx !== cgx || nv.gy !== cgy) continue
        list.push({
          id: `npc:${nv.id}`, kind: 'npc', title: `與【${nv.name}】交談`,
          hint: nv.hasQuest ? '推進重要劇情或委託對話' : '上前攀談互動',
          keyLabel: 'E', gx: nv.gx, gy: nv.gy, npcId: nv.id,
        })
      }
      return list
    }

    const rayPt = new THREE.Vector3()
    let hitCell: { gx: number; gy: number } | null = null
    let bestCamDist = Infinity
    const testBodyHit = (wx: number, wy: number, wz: number, radius: number, gx: number, gy: number) => {
      rayPt.set(wx, wy, wz)
      const camD = rayPt.distanceTo(camera.position)
      if (camD > 38 || camD >= bestCamDist) return
      if (raycaster.ray.distanceToPoint(rayPt) <= radius) {
        bestCamDist = camD
        hitCell = { gx, gy }
      }
    }
    for (const nv of npcs.values()) testBodyHit(nv.wx, 0.92, nv.wz, 0.88, nv.gx, nv.gy)
    for (const mk of markers.values()) testBodyHit(mk.wx, 0.65, mk.wz, 0.95, mk.gx, mk.gy)
    for (const ch of chests.values()) if (!ch.opened) testBodyHit(ch.wx, 0.55, ch.wz, 0.85, ch.gx, ch.gy)
    for (const sp of searchProps.values()) if (!sp.searched) testBodyHit(sp.wx, 0.6, sp.wz, 0.8, sp.gx, sp.gy)

    const hitPoint = new THREE.Vector3()
    const hitFloor = raycaster.ray.intersectPlane(floorPlane, hitPoint)
    if (!hitCell && hitFloor) {
      for (const [id, b] of activeBreakables) {
        if (
          Math.hypot(hitPoint.x - b.spec.wx, hitPoint.z - b.spec.wz) < 0.85
          && Math.hypot(physics.heroPos.x - b.spec.wx, physics.heroPos.z - b.spec.wz) < 2.9
        ) {
          smashBreakable(id)
          return
        }
      }
    }

    const targetCell = hitCell ?? (hitFloor ? worldToGrid(hitPoint.x, hitPoint.z) : null)
    if (targetCell) {
      const spotActs = collectCellActions(targetCell.gx, targetCell.gy)
      if (spotActs.length >= 2 && opts.onSpotCandidates) {
        opts.onSpotCandidates(spotActs, e.clientX - rect.left, e.clientY - rect.top)
        return
      }
      if (spotActs.length === 1 && hitCell) {
        const only = spotActs[0]!
        const w = gridToWorld(only.gx, only.gy)
        if (Math.hypot(w.wx - physics.heroPos.x, w.wz - physics.heroPos.z) <= 2.35) {
          opts.onTriggerAction(only)
        } else {
          const margin = only.kind === 'chest' || only.kind === 'npc' || only.kind === 'search_prop' ? 1.42 : 0
          startAutoWalk(only.gx, only.gy, { solidMargin: margin, onArrive: () => opts.onTriggerAction(only) })
        }
        return
      }
    }

    if (hitFloor) {
      const g = worldToGrid(hitPoint.x, hitPoint.z)
      if (walkableAtGrid(g.gx, g.gy)) {
        startAutoWalk(g.gx, g.gy)
        if (walkWaypoints.length > 0) {
          walkWaypoints[walkWaypoints.length - 1] = { wx: hitPoint.x, wz: hitPoint.z }
        }
      }
    }
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault()
    rig.targetZoom = THREE.MathUtils.clamp(rig.targetZoom + Math.sign(e.deltaY) * 0.11, 0, 1)
  }

  function onContextMenu(e: MouseEvent) {
    e.preventDefault()
  }

  function onBlur() {
    keys.clear()
    dragPointerId = null
    dragIsTouch = false
    dragMoved = 0
    touchMove.x = 0
    touchMove.y = 0
  }

  function onVisibilityChange() {
    if (document.hidden) onBlur()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false })
  renderer.domElement.addEventListener('contextmenu', onContextMenu)

  // ResizeObserver（具備 0×0 防 NaN 保護）
  let viewW = initW
  let viewH = initH
  let curDpr = dpr
  const ro = new ResizeObserver(() => {
    const w = container.clientWidth
    const h = container.clientHeight
    if (w < 2 || h < 2) return
    viewW = w
    viewH = h
    curDpr = Math.min(window.devicePixelRatio || 1, 1.75)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(curDpr)
    renderer.setSize(w, h)
    post.setSize(w, h, curDpr)
  })
  ro.observe(container)

  function walkableAtGrid(gx: number, gy: number): boolean {
    if (gx < 0 || gy < 0 || gx >= opts.area.width || gy >= opts.area.height) return false
    return walkable(opts.area.cells[gy * opts.area.width + gx])
  }

  function walkableAtWorld(wx: number, wz: number): boolean {
    const { gx, gy } = worldToGrid(wx, wz)
    return walkableAtGrid(gx, gy)
  }

  // ── 6. 主循環：物理推進、越肩鏡頭、精靈動畫、邏輯格同步與螢幕互動錨點投影 ──
  let raf = 0
  let disposed = false
  let lastTime = performance.now()
  let elapsed = 0
  let walkCycle = 0
  let lastLogicalGx = opts.startGrid.x
  let lastLogicalGy = opts.startGrid.y
  let currentNearAction: DungeonNearAction | null = null
  const projVec = new THREE.Vector3()

  function animate(now: number) {
    if (disposed) return
    raf = requestAnimationFrame(animate)
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
    lastTime = now
    const paused = opts.isPaused()
    if (!paused) elapsed += rawDt

    // Q / E 平滑旋轉鏡頭
    if (!paused) {
      if (keys.has('KeyQ')) rig.targetYaw += 1.85 * rawDt
      if (keys.has('KeyE') && !currentNearAction) {
        // E 鍵以互動優先，無互動目標時不誤轉鏡頭
      }
      if (keys.has('BracketLeft')) rig.targetYaw += 1.85 * rawDt
      if (keys.has('BracketRight')) rig.targetYaw -= 1.85 * rawDt
    }

    // 計算相對越肩鏡頭方向的移動向量
    let inFwd = 0
    let inStrafe = 0
    if (!paused) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) inFwd += 1
      if (keys.has('KeyS') || keys.has('ArrowDown')) inFwd -= 1
      if (keys.has('KeyD') || keys.has('ArrowRight')) inStrafe += 1
      if (keys.has('KeyA') || keys.has('ArrowLeft')) inStrafe -= 1
      inFwd += touchMove.y
      inStrafe += touchMove.x
    }

    if (Math.hypot(inFwd, inStrafe) > 0.05) {
      cancelAutoWalk()
    }

    const fwdX = -Math.sin(rig.yaw)
    const fwdZ = -Math.cos(rig.yaw)
    const rgtX = Math.cos(rig.yaw)
    const rgtZ = -Math.sin(rig.yaw)

    let moveX = fwdX * inFwd + rgtX * inStrafe
    let moveZ = fwdZ * inFwd + rgtZ * inStrafe

    if (walkWaypoints.length > 0 && !paused) {
      const wp = walkWaypoints[0]!
      const dx = wp.wx - physics.heroPos.x
      const dz = wp.wz - physics.heroPos.z
      const dist = Math.hypot(dx, dz)
      const threshold = walkWaypoints.length === 1 ? 0.28 : 0.45
      if (dist <= threshold) {
        walkWaypoints.shift()
        walkStuckTimer = 0
        walkRefX = physics.heroPos.x
        walkRefZ = physics.heroPos.z
        if (walkWaypoints.length === 0 && walkArriveCb) {
          const cb = walkArriveCb
          walkArriveCb = null
          cb()
        }
      } else {
        moveX = dx / dist
        moveZ = dz / dist
        walkStuckTimer += rawDt
        if (walkStuckTimer >= 0.45) {
          const moved = Math.hypot(physics.heroPos.x - walkRefX, physics.heroPos.z - walkRefZ)
          walkStuckTimer = 0
          walkRefX = physics.heroPos.x
          walkRefZ = physics.heroPos.z
          if (moved < 0.08) {
            if (walkWaypoints.length === 1) {
              const cb = walkArriveCb
              cancelAutoWalk()
              cb?.()
            } else {
              walkWaypoints.shift()
            }
          }
        }
      }
    }

    const moveLen = Math.hypot(moveX, moveZ)
    const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight')
    const maxSpeed = sprinting ? 6.4 : 4.35
    let vx = 0
    let vz = 0
    if (moveLen > 0.02 && !paused) {
      const norm = Math.min(1, moveLen)
      vx = (moveX / moveLen) * maxSpeed * norm
      vz = (moveZ / moveLen) * maxSpeed * norm
      heroActor.facingX = moveX / moveLen
      heroActor.facingZ = moveZ / moveLen

      if (sprinting) {
        for (const [id, b] of activeBreakables) {
          if (Math.hypot(b.spec.wx - physics.heroPos.x, b.spec.wz - physics.heroPos.z) < 0.92) {
            smashBreakable(id)
            break
          }
        }
      }
    }

    physics.step(paused ? 0 : rawDt, { vx, vz }, walkableAtWorld)
    physics.updateOtsCamera(camera, rig, rawDt)

    // 貼牆越肩鏡頭半透明防遮擋（0.85m -> 0.34m）
    const camHeroDist = Math.hypot(camera.position.x - physics.heroPos.x, camera.position.z - physics.heroPos.z)
    if (camHeroDist >= 0.88) {
      if (heroActor.mat.transparent) {
        heroActor.mat.transparent = false
        heroActor.mat.opacity = 1
        heroActor.mat.needsUpdate = true
      }
    } else {
      const t = THREE.MathUtils.clamp((camHeroDist - 0.34) / (0.85 - 0.34), 0, 1)
      if (!heroActor.mat.transparent) {
        heroActor.mat.transparent = true
        heroActor.mat.needsUpdate = true
      }
      heroActor.mat.opacity = t * t * (3 - 2 * t)
    }

    const curGrid = worldToGrid(physics.heroPos.x, physics.heroPos.z)
    if (
      (curGrid.gx !== lastLogicalGx || curGrid.gy !== lastLogicalGy)
      && walkableAtGrid(curGrid.gx, curGrid.gy)
    ) {
      lastLogicalGx = curGrid.gx
      lastLogicalGy = curGrid.gy
      const stopped = opts.onStepGrid(curGrid.gx, curGrid.gy)
      if (stopped) {
        cancelAutoWalk()
      }
    }

    // 主角與隨行隊友 2.5D Y 軸圓柱看板與四向像素差分更新
    const isMoving = Math.hypot(vx, vz) > 0.22
    if (isMoving) walkCycle += rawDt * (sprinting ? 14 : 9.5)
    else walkCycle = 0

    heroActor.group.position.copy(physics.heroPos)
    heroActor.group.rotation.y = rig.yaw
    heroActor.dir = selectSpriteDirection(
      heroActor.facingX,
      heroActor.facingZ,
      physics.heroPos.x - camera.position.x,
      physics.heroPos.z - camera.position.z,
      heroActor.dir,
    )
    const heroPose = `${isMoving && Math.sin(walkCycle * 1.4) > -0.2 ? 'walk' : 'idle'}_${heroActor.dir}`
    const heroUrl = charSpriteUrl(heroActor.spriteId, heroPose)
    if (heroUrl !== heroActor.currentUrl) {
      heroActor.currentUrl = heroUrl
      heroActor.mat.map = spriteCache.get(heroUrl)
      heroActor.mat.needsUpdate = true
    }
    heroActor.mesh.position.y = 0.78 + (isMoving ? Math.abs(Math.sin(walkCycle)) * 0.065 : 0)

    // 同行隊伍麵包屑跟隨更新（公尺制 worldTrail，確保每位隊友清晰跟在主角身後不重疊）
    if (followerActors.length > 0) {
      if (isMoving) {
        pushWorldTrail(physics.heroPos.x, physics.heroPos.z)
      }
      followerActors.forEach((fa, idx) => {
        const pt = sampleWorldTrail(FOLLOWER_GAP_M * (idx + 1))
        const sideJitter = ((idx % 2 === 0 ? 1 : -1) * 0.34)
        const targetX = pt.wx - heroActor.facingZ * sideJitter
        const targetZ = pt.wz + heroActor.facingX * sideJitter
        const destX = isWorldPosWalkable(targetX, targetZ) ? targetX : pt.wx
        const destZ = isWorldPosWalkable(targetX, targetZ) ? targetZ : pt.wz
        const curX = fa.group.position.x
        const curZ = fa.group.position.z
        const dx = destX - curX
        const dz = destZ - curZ
        const d = Math.hypot(dx, dz)
        const fMoving = d > 0.05
        if (d > 5.5) {
          fa.group.position.set(destX, 0, destZ)
        } else if (fMoving) {
          const stepLerp = 1 - Math.exp(-10 * rawDt)
          fa.group.position.x += dx * stepLerp
          fa.group.position.z += dz * stepLerp
          fa.facingX = dx / d
          fa.facingZ = dz / d
        }
        fa.group.rotation.y = rig.yaw
        fa.dir = selectSpriteDirection(
          fa.facingX,
          fa.facingZ,
          fa.group.position.x - camera.position.x,
          fa.group.position.z - camera.position.z,
          fa.dir,
        )
        const fPose = `${fMoving && Math.sin(walkCycle * 1.4 - (idx + 1) * 0.8) > -0.2 ? 'walk' : 'idle'}_${fa.dir}`
        const fUrl = charSpriteUrl(fa.spriteId, fPose)
        if (fUrl !== fa.currentUrl) {
          fa.currentUrl = fUrl
          fa.mat.map = spriteCache.get(fUrl)
          fa.mat.needsUpdate = true
        }
        fa.mesh.position.y = 0.78 + (fMoving ? Math.abs(Math.sin(walkCycle - (idx + 1) * 0.9)) * 0.055 : 0)
      })
    }

    // 光照、燭火搖曳、開箱動畫、陷阱斥候感知與怪物巡邏呼吸更新（無火把亦保留充足隨身照明）
    const darkNow = opts.inDarkness()
    const bonus = opts.lightBonus()
    post.setDarkness(darkNow ? 1.0 : 0.0)
    playerTorchLight.position.set(
      physics.heroPos.x - rgtX * 0.28,
      physics.heroPos.y + 1.65,
      physics.heroPos.z - rgtZ * 0.28,
    )
    playerTorchLight.intensity = (darkNow ? 2.65 : 3.95 + bonus * 0.65) * (1 + 0.06 * Math.sin(elapsed * 11.3))
    playerTorchLight.distance = darkNow ? 14.5 : 19.0 + bonus * 2.5

    sconcePool.update(physics.heroPos, elapsed, darkNow)
    particles.update(elapsed, curDpr)
    for (const gm of godRayMats) gm.uniforms.uTime!.value = elapsed

    for (const fb of flameBillboards) {
      fb.mesh.rotation.y = rig.yaw
      const s = 0.92 + 0.14 * Math.sin(elapsed * 13.5 + fb.phase)
      fb.mesh.scale.set(s, 0.9 + 0.18 * Math.cos(elapsed * 17.1 + fb.phase), 1)
    }

    for (const ch of chests.values()) {
      const targetAngle = ch.opened ? -1.88 : 0
      ch.lidAngle += (targetAngle - ch.lidAngle) * (1 - Math.exp(-10 * rawDt))
      ch.lidPivot.rotation.x = ch.lidAngle
      if (ch.isMimic && !ch.opened) {
        ch.group.scale.y = 1 + 0.035 * Math.sin(elapsed * 4.5)
      }
    }

    const scoutBonus = opts.scoutTrapBonus()
    const trapDc = opts.trapBaseDc()
    for (const tr of traps.values()) {
      tr.plate.position.y += (tr.depressY - tr.plate.position.y) * (1 - Math.exp(-16 * rawDt))
      const dist = Math.hypot(tr.wx - physics.heroPos.x, tr.wz - physics.heroPos.z)
      // 隊伍斥候靠近 5.2m 內且被動感知（11 + 靈巧工具加值 >= DC）時浮現琥珀警示框
      const spotted = !tr.sprung && dist < 5.4 && 11 + scoutBonus >= trapDc
      const warnMat = tr.warningRing.material as THREE.MeshBasicMaterial
      warnMat.opacity = spotted ? 0.45 + 0.35 * Math.sin(elapsed * 6.0) : 0
    }

    for (const halo of animHalos) {
      halo.rotation.x = Math.sin(elapsed * 0.9) * 0.35
      halo.rotation.y = elapsed * 0.75
    }

    for (const mk of markers.values()) {
      if (mk.animMesh) {
        mk.animMesh.rotation.y = elapsed * 0.85
        if (mk.kind === 'quest' || mk.kind === 'event' || mk.kind === 'story_node') {
          mk.animMesh.position.y = 1.15 + Math.sin(elapsed * 2.4) * 0.12
        }
      }
    }

    for (const nv of npcs.values()) {
      nv.group.rotation.y = rig.yaw
      nv.dir = selectSpriteDirection(
        physics.heroPos.x - nv.wx || 0,
        physics.heroPos.z - nv.wz || 1,
        nv.wx - camera.position.x,
        nv.wz - camera.position.z,
        nv.dir,
      )
      const nUrl = charSpriteUrl(nv.spriteId, `idle_${nv.dir}`)
      if (nUrl !== nv.currentUrl) {
        nv.currentUrl = nUrl
        const nTex = spriteCache.get(nUrl)
        nv.spriteMat.map = nTex
        nv.spriteMat.emissiveMap = nTex
        nv.spriteMat.needsUpdate = true
      }
      nv.badgeMat.opacity = 0.45 + 0.25 * Math.sin(elapsed * 3.4)
    }

    for (const mv of monsters.values()) {
      if (mv.tier !== 'boss' && !paused) {
        const roamR = 0.42
        const nx = mv.baseWx + Math.sin(elapsed * 0.85 + mv.phase) * roamR
        const nz = mv.baseWz + Math.cos(elapsed * 0.65 + mv.phase) * roamR
        mv.facingX = nx - mv.wx
        mv.facingZ = nz - mv.wz
        mv.wx = nx
        mv.wz = nz
        mv.group.position.x = nx
        mv.group.position.z = nz
      } else {
        mv.facingX = physics.heroPos.x - mv.wx
        mv.facingZ = physics.heroPos.z - mv.wz
      }
      mv.group.rotation.y = rig.yaw
      mv.dir = selectSpriteDirection(
        mv.facingX || 0,
        mv.facingZ || 1,
        mv.wx - camera.position.x,
        mv.wz - camera.position.z,
        mv.dir,
      )
      const url = resolveMonsterBillboardUrl(mv.leadId, mv.dir, mv.tier !== 'boss', mv.hasSkirmish)
      const nextTex = spriteCache.get(url)
      if (mv.spriteMat.map !== nextTex) {
        mv.spriteMat.map = nextTex
        mv.spriteMat.emissiveMap = nextTex
        mv.spriteMat.needsUpdate = true
      }
      mv.ringMat.opacity = 0.42 + 0.24 * Math.sin(elapsed * 3.8 + mv.phase)
    }

    const tags: DungeonFloatingTag[] = []
    let bestAction: { act: DungeonNearAction; dist: number } | null = null
    const canSeeCell = (gx: number, gy: number, dist: number) =>
      dist <= 4.2 || (opts.isCellRevealed ? opts.isCellRevealed(gx, gy) : true)
    // 視線暢通判定：只要主角（或相機）與遠處 NPC／魔物之間沒有實牆阻擋，即使相隔 38m 遠亦直接顯示，絕不等走近才突然冒出！
    const hasCorridorSight = (tx: number, tz: number): boolean => {
      const ox = physics.heroPos.x
      const oz = physics.heroPos.z
      const steps = Math.max(2, Math.ceil(Math.hypot(tx - ox, tz - oz) / 1.4))
      for (let i = 1; i < steps; i++) {
        const t = i / steps
        if (!walkableAtWorld(ox + (tx - ox) * t, oz + (tz - oz) * t)) return false
      }
      return true
    }
    const tagAlpha = (dist: number, maxD: number) =>
      THREE.MathUtils.clamp(1 - (dist - 2.3) / Math.max(1.2, maxD - 2.3), 0.48, 1)

    const projectToScreen = (wx: number, wy: number, wz: number): { sx: number; sy: number; visible: boolean } => {
      projVec.set(wx, wy, wz).project(camera)
      if (projVec.z > 1 || projVec.z < -1) return { sx: 0, sy: 0, visible: false }
      return {
        sx: (projVec.x * 0.5 + 0.5) * viewW,
        sy: (-projVec.y * 0.5 + 0.5) * viewH,
        visible: projVec.x >= -1.15 && projVec.x <= 1.15 && projVec.y >= -1.15 && projVec.y <= 1.15,
      }
    }

    const nearCandidates: { act: DungeonNearAction; dist: number }[] = []
    const considerAction = (dist: number, maxRange: number, act: DungeonNearAction) => {
      if (dist <= maxRange + 1.45) {
        nearCandidates.push({ act, dist })
      }
      if (dist <= maxRange && (!bestAction || dist < bestAction.dist)) {
        bestAction = { act, dist }
      }
    }

    for (const nv of npcs.values()) {
      const dist = Math.hypot(nv.wx - physics.heroPos.x, nv.wz - physics.heroPos.z)
      if (dist > 38 || (dist > 5.5 && !hasCorridorSight(nv.wx, nv.wz))) continue
      const p = projectToScreen(nv.wx, 1.78, nv.wz)
      if (p.visible) {
        tags.push({
          id: `npc:${nv.id}`, kind: 'npc', title: `${nv.hasQuest ? '❗ ' : '💬 '}${nv.name}`,
          sub: nv.subTitle || (nv.hasQuest ? '劇情／任務相關' : undefined),
          gx: nv.gx, gy: nv.gy, screenX: p.sx, screenY: p.sy, dist,
          opacity: dist <= 2.15 ? 1 : 0.78, npcId: nv.id,
        })
      }
      considerAction(dist, 2.15, {
        id: `npc:${nv.id}`, kind: 'npc', title: `與【${nv.name}】交談`,
        hint: nv.hasQuest ? '推進重要劇情或委託對話' : '上前攀談互動',
        keyLabel: 'E', gx: nv.gx, gy: nv.gy, npcId: nv.id,
      })
    }

    for (const sp of searchProps.values()) {
      if (sp.searched) continue
      const dist = Math.hypot(sp.wx - physics.heroPos.x, sp.wz - physics.heroPos.z)
      if (dist > 5.4 || !canSeeCell(sp.gx, sp.gy, dist)) continue
      const p = projectToScreen(sp.wx, 1.1, sp.wz)
      if (p.visible) {
        tags.push({
          id: `prop:${sp.key}`, kind: 'search_prop', title: `🔍 ${sp.propName}`,
          gx: sp.gx, gy: sp.gy, screenX: p.sx, screenY: p.sy, dist,
          opacity: tagAlpha(dist, 5.4),
        })
      }
      considerAction(dist, 2.05, {
        id: `prop:${sp.key}`, kind: 'search_prop', title: `翻找【${sp.propName}】`,
        hint: '仔細翻看是否有遺落的銅幣或補給', keyLabel: 'E', gx: sp.gx, gy: sp.gy,
      })
    }

    let touchedMonsterThisFrame = false
    for (const mv of monsters.values()) {
      const dist = Math.hypot(mv.wx - physics.heroPos.x, mv.wz - physics.heroPos.z)
      // 實體碰撞即刻開戰：主角走近觸碰到魔物立繪（普通/精英 <= 1.55m，層主 Boss <= 2.05m）直接進入戰鬥！
      const touchRadius = mv.tier === 'boss' ? 2.05 : 1.55
      if (!paused && !touchedMonsterThisFrame && dist <= touchRadius) {
        touchedMonsterThisFrame = true
        cancelAutoWalk()
        opts.onTouchMonster?.(mv.gx, mv.gy, mv.tier)
        break
      }
      const maxTagDist = mv.tier === 'boss' ? 46 : 38
      if (dist > maxTagDist || (dist > 5.5 && !hasCorridorSight(mv.wx, mv.wz))) continue
      const headY = mv.tier === 'boss' ? 4.25 : mv.tier === 'elite' ? 3.2 : 2.6
      const p = projectToScreen(mv.wx, headY, mv.wz)
      const sub = `${mv.tier === 'boss' ? '👑 層主' : mv.tier === 'elite' ? '💀 精英' : '⚔️'} Lv.${mv.level}${mv.count > 1 ? ` ×${mv.count}` : ''}${mv.hasSkirmish ? '・激戰中' : ''}`
      if (p.visible) {
        tags.push({
          id: `mon:${mv.key}`,
          kind: mv.tier,
          title: mv.name,
          sub,
          gx: mv.gx,
          gy: mv.gy,
          screenX: p.sx,
          screenY: p.sy,
          dist,
          opacity: dist <= 2.15 ? 1 : 0.78,
        })
      }
      considerAction(dist, mv.tier === 'boss' ? 2.75 : 2.35, {
        id: `mon:${mv.key}`,
        kind: mv.tier,
        title: mv.name,
        hint: mv.tier === 'boss' ? '迎戰層主聖殿' : '突襲先手／戰術交戰（直接撞上即刻開戰）',
        keyLabel: 'E',
        gx: mv.gx,
        gy: mv.gy,
      })
    }

    for (const ch of chests.values()) {
      if (ch.opened) continue
      const dist = Math.hypot(ch.wx - physics.heroPos.x, ch.wz - physics.heroPos.z)
      if (dist > 24 || (dist > 6.0 && !hasCorridorSight(ch.wx, ch.wz))) continue
      const cell = opts.area.cells[ch.gy * opts.area.width + ch.gx]
      const locked = !!cell?.lock
      const p = projectToScreen(ch.wx, 1.15, ch.wz)
      if (p.visible) {
        tags.push({
          id: `chest:${ch.key}`,
          kind: 'chest',
          title: locked ? `🔒 上鎖寶箱 (DC ${cell?.lock})` : '📦 秘境寶箱',
          gx: ch.gx,
          gy: ch.gy,
          screenX: p.sx,
          screenY: p.sy,
          dist,
          opacity: dist <= 2.15 ? 1 : 0.76,
          locked,
        })
      }
      considerAction(dist, 2.15, {
        id: `chest:${ch.key}`,
        kind: 'chest',
        title: locked ? `上鎖寶箱（DC ${cell?.lock}）` : '開啟秘境寶箱',
        hint: locked ? '選擇開鎖／硬撬／研究機關' : '掀開箱蓋搜刮戰利品',
        keyLabel: 'E',
        gx: ch.gx,
        gy: ch.gy,
        locked,
      })
    }

    for (const rs of resources.values()) {
      if (rs.depleted) continue
      const dist = Math.hypot(rs.wx - physics.heroPos.x, rs.wz - physics.heroPos.z)
      if (dist > 5.4 || !canSeeCell(rs.gx, rs.gy, dist)) continue
      const p = projectToScreen(rs.wx, 0.95, rs.wz)
      if (p.visible) {
        tags.push({
          id: `res:${rs.key}`,
          kind: 'resource',
          title: `✦ ${rs.item}`,
          gx: rs.gx,
          gy: rs.gy,
          screenX: p.sx,
          screenY: p.sy,
          dist,
          opacity: tagAlpha(dist, 5.4),
        })
      }
      considerAction(dist, 2.05, {
        id: `res:${rs.key}`,
        kind: 'resource',
        title: `採集【${rs.item}】`,
        hint: '採集秘境素材',
        keyLabel: 'E',
        gx: rs.gx,
        gy: rs.gy,
      })
    }

    for (const mk of markers.values()) {
      const dist = Math.hypot(mk.wx - physics.heroPos.x, mk.wz - physics.heroPos.z)
      if (dist > 28 || (dist > 7.2 && !hasCorridorSight(mk.wx, mk.wz))) continue
      const p = projectToScreen(mk.wx, 1.55, mk.wz)
      if (p.visible) {
        tags.push({
          id: mk.key,
          kind: mk.kind,
          title: mk.title,
          gx: mk.gx,
          gy: mk.gy,
          screenX: p.sx,
          screenY: p.sy,
          dist,
          opacity: dist <= 2.25 ? 1 : 0.78,
        })
      }
      considerAction(dist, 2.25, {
        id: mk.key,
        kind: mk.kind,
        title: mk.title,
        hint:
          mk.kind === 'safe'
            ? '短休／安全房長休／無檢定撤離'
            : mk.kind === 'stairs_down'
              ? '踏入下一層深處'
              : mk.kind === 'stairs_up'
                ? '返回上一層'
                : mk.kind === 'exit'
                  ? '離開地牢或切換故事模式'
                  : '調查符文祭壇',
        keyLabel: 'E',
        gx: mk.gx,
        gy: mk.gy,
      })
    }

    // 身邊可物理擊碎物提示（[F]）
    if (!bestAction) {
      for (const [id, b] of activeBreakables) {
        const dist = Math.hypot(b.spec.wx - physics.heroPos.x, b.spec.wz - physics.heroPos.z)
        if (dist <= 1.85) {
          const name = b.spec.kind === 'crate' ? '陳舊木箱' : b.spec.kind === 'barrel' ? '橡木桶' : '古陶罐'
          considerAction(dist, 1.85, {
            id,
            kind: 'breakable',
            title: `擊碎${name}`,
            hint: '物理擊碎看看裡面有沒有零碎收穫',
            keyLabel: 'F',
            gx: b.spec.gx,
            gy: b.spec.gy,
            breakableId: id,
          })
        }
      }
    }

    const nearActions: DungeonNearAction[] = []
    if (bestAction) {
      nearCandidates.sort((a, b) => a.dist - b.dist)
      for (const c of nearCandidates) {
        if (!nearActions.some((x) => x.id === c.act.id) && nearActions.length < 6) nearActions.push(c.act)
      }
    }
    const pref = opts.getPreferredActionId?.()
    currentNearAction = (pref ? nearActions.find((a) => a.id === pref) : undefined) ?? nearActions[0] ?? null
    tags.sort((a, b) => a.dist - b.dist)
    const placed: DungeonFloatingTag[] = []
    for (const t of tags.slice(0, 12)) {
      for (let g = 0; g < 5 && placed.some((p) => Math.abs(t.screenX - p.screenX) < 114 && Math.abs(t.screenY - p.screenY) < 35); g++) t.screenY -= 36
      placed.push(t)
    }
    placed.reverse()

    opts.onHudFrame({
      gx: lastLogicalGx,
      gy: lastLogicalGy,
      wx: physics.heroPos.x,
      wz: physics.heroPos.z,
      yaw: rig.yaw,
      zoom: rig.zoom,
      tags: placed,
      nearAction: currentNearAction,
      nearActions,
    })

    post.render()
  }

  raf = requestAnimationFrame(animate)

  return {
    syncArea(liveArea: Area, heroGrid?: { x: number; y: number }) {
      opts.area = liveArea
      syncDynamicWorld(liveArea)
      if (heroGrid && (heroGrid.x !== lastLogicalGx || heroGrid.y !== lastLogicalGy)) {
        lastLogicalGx = heroGrid.x
        lastLogicalGy = heroGrid.y
        const w = gridToWorld(heroGrid.x, heroGrid.y)
        const jumpDist = Math.hypot(w.wx - physics.heroPos.x, w.wz - physics.heroPos.z)
        physics.teleportHero(w.wx, w.wz)
        cancelAutoWalk()
        if (jumpDist > 4.5) {
          seedWorldFollowerTrail(w.wx, w.wz, heroActor.facingX, heroActor.facingZ)
        }
      }
    },
    setFollowers(sprites: string[]) {
      rebuildFollowers(sprites)
    },
    setTouchMove(x: number, y: number) {
      touchMove.x = THREE.MathUtils.clamp(x, -1, 1)
      touchMove.y = THREE.MathUtils.clamp(y, -1, 1)
    },
    rotateCamera(deltaYaw: number, deltaPitch = 0) {
      rig.targetYaw += deltaYaw
      rig.targetPitch = THREE.MathUtils.clamp(rig.targetPitch + deltaPitch, -0.36, 0.28)
    },
    setZoom(z: number) {
      rig.targetZoom = THREE.MathUtils.clamp(z, 0, 1)
    },
    walkToGrid(gx: number, gy: number, walkOpts?: { solidMargin?: number; onArrive?: () => void }) {
      startAutoWalk(gx, gy, walkOpts)
    },
    smashBreakable,
    triggerHop: () => physics.triggerHop(),
    dispose() {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      renderer.domElement.removeEventListener('wheel', onWheel)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      sconcePool.dispose(scene)
      physics.dispose()
      post.dispose()
      disposeObject3D(scene)
      for (const d of disposables) d.dispose()
      disposeRenderer(renderer)
    },
  }
}
